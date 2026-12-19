// Module: meet manager (seeding heats & lanes, results, team points), timekeeper entry, public live results.
const express = require('express');
const { all, get, run, tx } = require('../db');
const { requireRole, h, bad, notFound, forbidden, parseTime, formatTime, broadcast, sseHandler } = require('../core');
const { loadComp, listEvents } = require('./competitions');

const r = express.Router();

// Center-out lane order, e.g. 8 lanes -> 4,5,3,6,2,7,1,8.
function laneOrder(n) {
  const center = Math.ceil(n / 2);
  const out = [center];
  for (let i = 1; out.length < n; i++) {
    if (center + i <= n) out.push(center + i);
    if (center - i >= 1 && out.length < n) out.push(center - i);
  }
  return out;
}

// Seeds one event: fastest swimmers in the last heat, fastest in centre lanes; no-time entries swim first.
function seedEvent(ev, lanes) {
  run('UPDATE entries SET heat = NULL, lane = NULL WHERE event_id = ? AND scratched = 1', ev.id);
  const entries = all('SELECT * FROM entries WHERE event_id = ? AND scratched = 0', ev.id);
  if (!entries.length) return 0;
  const sorted = [...entries].sort((a, b) => (a.seed_time_ms ?? Infinity) - (b.seed_time_ms ?? Infinity) || a.id - b.id);
  const heats = Math.ceil(sorted.length / lanes);
  const buckets = Array.from({ length: heats }, () => []);
  sorted.forEach((en, i) => buckets[heats - 1 - Math.floor(i / lanes)].push(en));
  // Keep at least 3 swimmers in the first heat where possible.
  while (heats > 1 && buckets[0].length < 3 && buckets[1].length > 3) buckets[0].unshift(buckets[1].pop());
  const order = laneOrder(lanes);
  tx(() => {
    buckets.forEach((b, hi) => b.forEach((en, li) =>
      run('UPDATE entries SET heat = ?, lane = ? WHERE id = ?', hi + 1, order[li], en.id)));
    run(`UPDATE events SET status = CASE WHEN status = 'scheduled' THEN 'seeded' ELSE status END WHERE id = ?`, ev.id);
  });
  return entries.length;
}

// Places and points for one event. Ties share the place and split the points.
function scoreEvent(eventId) {
  const ev = get('SELECT * FROM events WHERE id = ?', eventId);
  const comp = loadComp(ev.competition_id);
  const table = ev.is_relay ? comp.points.relay : comp.points.individual;
  const rows = all('SELECT * FROM entries WHERE event_id = ?', ev.id);
  const ok = rows.filter((x) => x.result_status === 'OK' && x.result_ms).sort((a, b) => a.result_ms - b.result_ms);
  tx(() => {
    run('UPDATE entries SET place = NULL, points = 0 WHERE event_id = ?', ev.id);
    let i = 0;
    while (i < ok.length) {
      let j = i;
      while (j + 1 < ok.length && ok[j + 1].result_ms === ok[i].result_ms) j++;
      const place = i + 1;
      let sum = 0;
      for (let k = i; k <= j; k++) sum += table[k] || 0;
      const pts = Math.round((sum / (j - i + 1)) * 100) / 100;
      for (let k = i; k <= j; k++) run('UPDATE entries SET place = ?, points = ? WHERE id = ?', place, pts, ok[k].id);
      i = j + 1;
    }
    if (rows.some((x) => x.result_status) && ev.status !== 'official')
      run(`UPDATE events SET status = 'in_progress' WHERE id = ?`, ev.id);
  });
}

function heatSheet(compId, eventId) {
  const comp = loadComp(compId);
  const events = listEvents(comp.id).filter((e) => !eventId || e.id === Number(eventId));
  const rows = all(`SELECT en.*, s.first_name, s.last_name, s.dob, t.name AS team_name, t.code AS team_code
                    FROM entries en JOIN events e ON e.id = en.event_id
                    LEFT JOIN swimmers s ON s.id = en.swimmer_id LEFT JOIN teams t ON t.id = en.team_id
                    WHERE e.competition_id = ?`, comp.id);
  const legs = {};
  all(`SELECT rl.entry_id, rl.leg, s.first_name, s.last_name FROM relay_legs rl JOIN swimmers s ON s.id = rl.swimmer_id
       JOIN entries en ON en.id = rl.entry_id JOIN events e ON e.id = en.event_id WHERE e.competition_id = ? ORDER BY rl.leg`, comp.id)
    .forEach((l) => (legs[l.entry_id] ||= []).push(`${l.first_name} ${l.last_name}`));
  return events.map((e) => {
    const list = rows.filter((x) => x.event_id === e.id).map((x) => ({
      id: x.id, heat: x.heat, lane: x.lane, team_id: x.team_id, team: x.team_name, team_code: x.team_code,
      swimmer_id: x.swimmer_id,
      name: x.swimmer_id ? `${x.first_name} ${x.last_name}` : `${x.team_name || ''} ${x.relay_name || ''}`.trim(),
      seed_time: formatTime(x.seed_time_ms) || 'NT', result: formatTime(x.result_ms), result_ms: x.result_ms,
      result_status: x.result_status, place: x.place, points: x.points, timed_at: x.timed_at,
      scratched: !!x.scratched, legs: legs[x.id] || null,
    }));
    const heats = {};
    list.filter((x) => x.heat).forEach((x) => (heats[x.heat] ||= []).push(x));
    Object.values(heats).forEach((hs) => hs.sort((a, b) => a.lane - b.lane));
    return {
      ...e,
      heats: Object.keys(heats).sort((a, b) => a - b).map((n) => ({ heat: Number(n), lanes: heats[n] })),
      unseeded: list.filter((x) => !x.heat && !x.scratched),
      scratched: list.filter((x) => x.scratched),
      results: list.filter((x) => x.result_status).sort((a, b) =>
        (a.place ?? 999) - (b.place ?? 999) || (a.result_ms ?? Infinity) - (b.result_ms ?? Infinity)),
    };
  });
}

function teamStandings(compId) {
  return all(`SELECT t.id, t.name, t.code, COALESCE(SUM(en.points), 0) AS points,
                SUM(CASE WHEN en.place = 1 THEN 1 ELSE 0 END) AS gold,
                SUM(CASE WHEN en.place = 2 THEN 1 ELSE 0 END) AS silver,
                SUM(CASE WHEN en.place = 3 THEN 1 ELSE 0 END) AS bronze
              FROM entries en JOIN events e ON e.id = en.event_id JOIN teams t ON t.id = en.team_id
              WHERE e.competition_id = ? GROUP BY t.id ORDER BY points DESC, gold DESC, t.name`, compId);
}

// --- Meet manager (management login) ---
r.post('/competitions/:id/seed', requireRole('admin', 'operator'), h((req, res) => {
  const comp = loadComp(req.params.id);
  const evs = all('SELECT * FROM events WHERE competition_id = ?', comp.id)
    .filter((e) => (req.body?.event_id ? e.id === Number(req.body.event_id) : e.status === 'scheduled' || req.body?.reseed));
  let n = 0;
  evs.forEach((e) => { n += seedEvent(e, comp.lanes); });
  broadcast(comp.id, 'heats');
  res.json({ events: evs.length, entries: n });
}));

r.put('/entries/:id/lane', requireRole('admin', 'operator'), h((req, res) => {
  const en = get('SELECT en.*, e.competition_id FROM entries en JOIN events e ON e.id = en.event_id WHERE en.id = ?', req.params.id);
  if (!en) throw notFound();
  const comp = loadComp(en.competition_id);
  const heat = parseInt(req.body.heat, 10), lane = parseInt(req.body.lane, 10);
  if (!(heat >= 1) || !(lane >= 1 && lane <= comp.lanes)) throw bad(`Lane must be between 1 and ${comp.lanes}.`);
  const clash = get('SELECT id FROM entries WHERE event_id = ? AND heat = ? AND lane = ? AND id <> ?', en.event_id, heat, lane, en.id);
  if (clash) run('UPDATE entries SET heat = ?, lane = ? WHERE id = ?', en.heat, en.lane, clash.id); // swap
  run('UPDATE entries SET heat = ?, lane = ? WHERE id = ?', heat, lane, en.id);
  broadcast(comp.id, 'heats');
  res.json({ ok: true });
}));

r.get('/competitions/:id/heats', h((req, res) => {
  res.json(heatSheet(req.params.id, req.query.event_id));
}));

function describe(en) {
  if (!en.result_status) return null;
  return en.result_status === 'OK' ? formatTime(en.result_ms) : en.result_status;
}
function logResult(entryId, userId, action, oldV, newV, reason) {
  run('INSERT INTO result_log (entry_id, user_id, action, old_value, new_value, reason) VALUES (?,?,?,?,?,?)',
    entryId, userId, action, oldV, newV, reason || null);
}

// Result entry. Who may do what:
//  - Lane timekeeper: submit the time for their assigned lane only, until the event is official.
//  - Clerk of course: mark DNS (or clear it) before results are in.
//  - Referee: override any time or status, with a reason.
//  - Results operator / meet director: enter and correct final results.
r.put('/entries/:id/result', requireRole('admin', 'operator', 'referee', 'timekeeper', 'clerk'), h((req, res) => {
  const en = get(`SELECT en.*, e.competition_id, e.status AS ev_status FROM entries en JOIN events e ON e.id = en.event_id WHERE en.id = ?`, req.params.id);
  if (!en) throw notFound();
  const comp = loadComp(en.competition_id);
  const role = req.user.role;
  const b = req.body || {};
  const status = b.status || (b.time === '' || b.time === null || b.time === undefined ? null : 'OK');
  if (status && !['OK', 'DQ', 'DNS', 'DNF'].includes(status)) throw bad('Unknown result status.');
  const ms = status === 'OK' ? parseTime(b.time) : null;
  if (status === 'OK' && !ms) throw bad('Enter the time from the stopwatch.');
  if (en.scratched && status) throw bad('This swimmer was scratched by the clerk of course.');
  const official = en.ev_status === 'official';
  let lane = en.lane, heat = en.heat;

  if (role === 'timekeeper') {
    if (official) throw bad('Results for this event are official. Ask the referee to change them.');
    const a = get('SELECT lane FROM lane_assignments WHERE competition_id = ? AND user_id = ?', comp.id, req.user.id);
    if (!a) throw forbidden('You have not been assigned a lane yet. Ask the meet director.');
    if (en.lane && en.lane !== a.lane) throw forbidden(`You can only submit times for lane ${a.lane}.`);
    if (!['OK', 'DNF'].includes(status)) throw bad('Timekeepers submit a time (or DNF). DQ and DNS come from the referee and clerk.');
    if (en.result_status && en.timed_by && en.timed_by !== req.user.id) throw forbidden('A time is already saved for this swimmer. Ask the referee to change it.');
    lane = a.lane; heat = parseInt(b.heat, 10) || heat || 1;
  } else if (role === 'clerk') {
    if (official) throw bad('Results for this event are official.');
    if (status !== 'DNS' && !(status === null && en.result_status === 'DNS')) throw forbidden('The clerk of course can only mark DNS or scratch a swimmer.');
  } else {
    if (role === 'referee' && en.result_status && !String(b.reason || '').trim())
      throw bad('Give a reason for the time override.');
    if (b.lane) {
      lane = parseInt(b.lane, 10);
      if (!(lane >= 1 && lane <= comp.lanes)) throw bad(`Lane must be between 1 and ${comp.lanes}.`);
      heat = parseInt(b.heat, 10) || heat || 1;
    }
  }
  const before = describe(en);
  run(`UPDATE entries SET result_ms = ?, result_status = ?, lane = ?, heat = ?, timed_by = ?, timed_at = datetime('now') WHERE id = ?`,
    ms, status, lane, heat, req.user.id, en.id);
  const after = status === 'OK' ? formatTime(ms) : status;
  if (before !== after) logResult(en.id, req.user.id, before ? (role === 'referee' ? 'override' : 'change') : 'submit', before, after, b.reason);
  scoreEvent(en.event_id);
  broadcast(comp.id, 'result', { event_id: en.event_id });
  res.json({ ok: true, time: formatTime(ms) });
}));

r.put('/events/:id/status', requireRole('admin', 'operator', 'referee'), h((req, res) => {
  const ev = get('SELECT * FROM events WHERE id = ?', req.params.id);
  if (!ev) throw notFound();
  if (!['scheduled', 'seeded', 'in_progress', 'official'].includes(req.body.status)) throw bad('Unknown status.');
  run('UPDATE events SET status = ? WHERE id = ?', req.body.status, ev.id);
  scoreEvent(ev.id);
  broadcast(ev.competition_id, 'result', { event_id: ev.id });
  res.json({ ok: true });
}));

// --- Public results & live stream (no login needed) ---
r.get('/competitions/:id/results', h((req, res) => {
  const comp = loadComp(req.params.id);
  res.json({
    competition: { id: comp.id, name: comp.name, type: comp.type, venue: comp.venue, start_date: comp.start_date,
      end_date: comp.end_date, status: comp.status, pool_length: comp.pool_length, pool_unit: comp.pool_unit, lanes: comp.lanes },
    events: heatSheet(comp.id),
    teams: teamStandings(comp.id),
    updated_at: new Date().toISOString(),
  });
}));

r.get('/live', sseHandler);

module.exports = r;
module.exports.heatSheet = heatSheet;
module.exports.scoreEvent = scoreEvent;
module.exports.teamStandings = teamStandings;
module.exports.laneOrder = laneOrder;
