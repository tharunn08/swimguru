// Module: event subscriptions (entries) with the competition's entry conditions enforced.
const express = require('express');
const { all, get, run } = require('../db');
const { requireAuth, requireRole, h, bad, notFound, forbidden, nz, parseTime, formatTime, ageOn, broadcast, isTeamRole, requireActiveClub } = require('../core');
const { loadComp, listEvents, eventName } = require('./competitions');
const { canSee, canManage } = require('./swimmers');

const r = express.Router();
const isStaff = (u) => ['admin', 'operator', 'coach', 'club'].includes(u.role);
const isResults = (u) => u.role === 'admin' || u.role === 'operator';

// Returns null if the swimmer may enter the event, otherwise the reason they can't.
function entryProblem(comp, ev, swimmer, seedMs, user, { ignoreExisting = false } = {}) {
  const rules = comp.rules;
  const today = new Date().toISOString().slice(0, 10);
  if (!isResults(user)) {
    if (comp.status !== 'entries_open') return 'Entries are not open for this competition.';
    if (comp.entry_open && today < comp.entry_open) return `Entries open on ${comp.entry_open}.`;
    if (comp.entry_close && today > comp.entry_close) return `Entries closed on ${comp.entry_close}.`;
    if (!isStaff(user) && !rules.allow_self_entry) return 'Entries for this competition are made by your coach or club admin.';
  }
  if (ev.is_relay) return 'Relay entries are made by coaches for a team.';
  if (swimmer.status !== 'active') return 'Swimmer registration is not approved yet.';
  if (rules.enforce_gender && ev.gender !== 'X' && ev.gender !== swimmer.gender)
    return `This event is for ${ev.gender === 'M' ? 'boys' : 'girls'} only.`;
  const age = ageOn(swimmer.dob, comp.age_ref_date || comp.start_date);
  if (rules.min_age && age < rules.min_age) return `Minimum age for this competition is ${rules.min_age}.`;
  if (rules.max_age && age > rules.max_age) return `Maximum age for this competition is ${rules.max_age}.`;
  if (rules.enforce_age_group && ev.age_group_id) {
    const ag = get('SELECT * FROM age_groups WHERE id = ?', ev.age_group_id);
    if (ag && (age < ag.min_age || age > ag.max_age)) return `Swimmer is ${age}; this event is for age group ${ag.name}.`;
  }
  if (rules.require_seed_time && !seedMs) return 'A seed (entry) time is required.';
  if (rules.enforce_qualifying_time && ev.qualifying_time_ms && (!seedMs || seedMs > ev.qualifying_time_ms))
    return `Entry time must be ${formatTime(ev.qualifying_time_ms)} or faster.`;
  if (!ignoreExisting && get('SELECT id FROM entries WHERE event_id = ? AND swimmer_id = ?', ev.id, swimmer.id))
    return 'Already entered.';

  const mine = all(`SELECT e.session_day FROM entries en JOIN events e ON e.id = en.event_id
                    WHERE e.competition_id = ? AND en.swimmer_id = ? AND e.is_relay = 0 AND e.id <> ?`, comp.id, swimmer.id, ev.id);
  if (rules.max_events_per_swimmer && mine.length >= rules.max_events_per_swimmer)
    return `Maximum of ${rules.max_events_per_swimmer} individual events per swimmer reached.`;
  if (rules.max_events_per_day && mine.filter((m) => m.session_day === ev.session_day).length >= rules.max_events_per_day)
    return `Maximum of ${rules.max_events_per_day} events on day ${ev.session_day} reached.`;
  if (rules.max_entries_per_team_per_event && swimmer.team_id) {
    const n = get('SELECT COUNT(*) AS n FROM entries WHERE event_id = ? AND team_id = ? AND swimmer_id <> ?', ev.id, swimmer.team_id, swimmer.id).n;
    if (n >= rules.max_entries_per_team_per_event) return `Team already has ${n} swimmers in this event (limit ${rules.max_entries_per_team_per_event}).`;
  }
  return null;
}

function loadSwimmerFor(user, id) {
  const s = get('SELECT * FROM swimmers WHERE id = ?', id);
  if (!canSee(user, s)) throw notFound('Swimmer not found.');
  return s;
}

// Events with eligibility for one swimmer: drives the "subscribe to events" screen.
r.get('/competitions/:id/eligible-events', requireAuth, h((req, res) => {
  const comp = loadComp(req.params.id);
  const s = loadSwimmerFor(req.user, req.query.swimmer_id);
  const entered = new Map(all(`SELECT en.* FROM entries en JOIN events e ON e.id = en.event_id
                               WHERE e.competition_id = ? AND en.swimmer_id = ?`, comp.id, s.id).map((x) => [x.event_id, x]));
  const events = listEvents(comp.id).filter((e) => !e.is_relay).map((e) => {
    const en = entered.get(e.id);
    return {
      ...e,
      entry_id: en?.id || null,
      seed_time: en ? formatTime(en.seed_time_ms) : '',
      problem: en ? null : entryProblem(comp, e, s, null, req.user, { ignoreExisting: true }),
    };
  });
  const age = ageOn(s.dob, comp.age_ref_date || comp.start_date);
  res.json({ competition: { id: comp.id, name: comp.name, rules: comp.rules, status: comp.status }, swimmer: { ...s, age }, events });
}));

r.get('/competitions/:id/entries', requireAuth, h((req, res) => {
  const comp = loadComp(req.params.id);
  let rows = all(`SELECT en.*, s.first_name, s.last_name, s.gender, s.dob, s.user_id, s.parent_user_id, s.coach_id, s.team_id AS s_team,
                    t.name AS team_name, e.number, e.distance, e.stroke, e.gender AS ev_gender, e.is_relay, ag.name AS age_group_name
                  FROM entries en JOIN events e ON e.id = en.event_id
                  LEFT JOIN swimmers s ON s.id = en.swimmer_id LEFT JOIN teams t ON t.id = en.team_id
                  LEFT JOIN age_groups ag ON ag.id = e.age_group_id
                  WHERE e.competition_id = ? ORDER BY e.number, s.last_name`, comp.id);
  const u = req.user;
  if (!['admin', 'operator', 'referee', 'clerk', 'timekeeper', 'judge'].includes(u.role)) {
    rows = rows.filter((x) => (x.swimmer_id
      ? canSee(u, { team_id: x.s_team, coach_id: x.coach_id, user_id: x.user_id, parent_user_id: x.parent_user_id })
      : isTeamRole(u) && x.team_id === u.team_id));
  }
  res.json(rows.map((x) => ({
    id: x.id, event_id: x.event_id, swimmer_id: x.swimmer_id, team_id: x.team_id, team_name: x.team_name,
    name: x.swimmer_id ? `${x.first_name} ${x.last_name}` : `${x.team_name || ''} ${x.relay_name || 'Relay'}`.trim(),
    event: `#${x.number} ${eventName({ gender: x.ev_gender, distance: x.distance, stroke: x.stroke, age_group_name: x.age_group_name }, comp.pool_unit)}`,
    seed_time: formatTime(x.seed_time_ms), heat: x.heat, lane: x.lane,
    result: formatTime(x.result_ms), result_status: x.result_status, place: x.place, points: x.points,
  })));
}));

r.post('/competitions/:id/entries', requireAuth, h((req, res) => {
  const comp = loadComp(req.params.id);
  const b = req.body || {};
  const s = loadSwimmerFor(req.user, b.swimmer_id);
  if (!['admin', 'operator', 'coach', 'club', 'swimmer', 'parent'].includes(req.user.role)) throw forbidden();
  if (isTeamRole(req.user) && !canManage(req.user, s)) throw forbidden();
  requireActiveClub(req.user);
  const ev = get('SELECT * FROM events WHERE id = ? AND competition_id = ?', b.event_id, comp.id);
  if (!ev) throw notFound('Event not found.');
  const seed = parseTime(b.seed_time);
  const problem = entryProblem(comp, ev, s, seed, req.user);
  if (problem) throw bad(problem);
  const info = run('INSERT INTO entries (event_id, swimmer_id, team_id, seed_time_ms, created_by) VALUES (?,?,?,?,?)',
    ev.id, s.id, s.team_id, seed, req.user.id);
  broadcast(comp.id, 'entries');
  res.json({ id: Number(info.lastInsertRowid) });
}));

r.post('/competitions/:id/relay-entries', requireRole('admin', 'operator', 'coach', 'club'), h((req, res) => {
  requireActiveClub(req.user);
  const comp = loadComp(req.params.id);
  const b = req.body || {};
  const ev = get('SELECT * FROM events WHERE id = ? AND competition_id = ?', b.event_id, comp.id);
  if (!ev || !ev.is_relay) throw bad('Choose a relay event.');
  const team = isTeamRole(req.user) ? req.user.team_id : nz(b.team_id);
  if (!team) throw bad('Choose a team.');
  if (!isResults(req.user) && comp.status !== 'entries_open') throw bad('Entries are not open for this competition.');
  const info = run('INSERT INTO entries (event_id, team_id, relay_name, seed_time_ms, created_by) VALUES (?,?,?,?,?)',
    ev.id, team, nz(b.relay_name) || 'A', parseTime(b.seed_time), req.user.id);
  broadcast(comp.id, 'entries');
  res.json({ id: Number(info.lastInsertRowid) });
}));

r.delete('/entries/:id', requireAuth, h((req, res) => {
  const en = get(`SELECT en.*, e.competition_id FROM entries en JOIN events e ON e.id = en.event_id WHERE en.id = ?`, req.params.id);
  if (!en) throw notFound();
  const comp = loadComp(en.competition_id);
  if (!isResults(req.user)) {
    if (comp.status !== 'entries_open') throw bad('Entries are closed; ask the meet manager to withdraw.');
    if (en.swimmer_id) {
      const s = get('SELECT * FROM swimmers WHERE id = ?', en.swimmer_id);
      if (!canSee(req.user, s) || !['coach', 'club', 'swimmer', 'parent'].includes(req.user.role)) throw forbidden();
    } else if (!(isTeamRole(req.user) && req.user.team_id === en.team_id)) throw forbidden();
  }
  run('DELETE FROM entries WHERE id = ?', en.id);
  broadcast(comp.id, 'entries');
  res.json({ ok: true });
}));

module.exports = r;
module.exports.entryProblem = entryProblem;
