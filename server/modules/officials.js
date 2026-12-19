// Module: meet officials — lane assignments for timekeepers, clerk of course (scratch / DNS),
// stroke judge DQ reports with referee sign-off, relay orders, and the result change log.
const express = require('express');
const { all, get, run, tx } = require('../db');
const { requireAuth, requireRole, h, bad, notFound, forbidden, nz, formatTime, broadcast } = require('../core');
const { loadComp, eventName } = require('./competitions');

const r = express.Router();

const DQ_CODES = [
  ['SW-START', 'False start'],
  ['FR-WALK', 'Walking on the pool bottom / pulling on lane rope'],
  ['BK-TURN', 'Backstroke: off the back at the turn'],
  ['BK-FINISH', 'Backstroke: not on the back at the finish'],
  ['BR-KICK', 'Breaststroke: alternating or flutter kick'],
  ['BR-TOUCH', 'Breaststroke: one-hand touch'],
  ['BR-PULL', 'Breaststroke: more than one arm pull underwater'],
  ['FL-KICK', 'Butterfly: alternating kick'],
  ['FL-TOUCH', 'Butterfly: one-hand touch'],
  ['FL-ARMS', 'Butterfly: arms not brought forward together'],
  ['IM-ORDER', 'Medley: strokes out of order'],
  ['RL-TAKEOFF', 'Relay: early take-off'],
  ['TURN', 'Did not touch the wall at the turn'],
  ['15M', 'Surfaced past 15 m'],
  ['LANE', 'Changed lanes / interfered with another swimmer'],
  ['OTHER', 'Other (describe)'],
];

function entryWithEvent(id) {
  const en = get(`SELECT en.*, e.competition_id, e.status AS ev_status, e.is_relay, e.number, e.distance, e.stroke, e.gender, ag.name AS age_group_name
                  FROM entries en JOIN events e ON e.id = en.event_id LEFT JOIN age_groups ag ON ag.id = e.age_group_id WHERE en.id = ?`, id);
  if (!en) throw notFound('Entry not found.');
  return en;
}
function rescore(en) {
  require('./meet').scoreEvent(en.event_id);
  broadcast(en.competition_id, 'result', { event_id: en.event_id });
}
function log(entryId, userId, action, oldV, newV, reason) {
  run('INSERT INTO result_log (entry_id, user_id, action, old_value, new_value, reason) VALUES (?,?,?,?,?,?)', entryId, userId, action, oldV, newV, reason || null);
}

// ---------- Lane timekeeper assignments ----------
r.get('/competitions/:id/lane-assignments', requireRole('admin', 'operator', 'referee'), h((req, res) => {
  const comp = loadComp(req.params.id);
  res.json({
    lanes: comp.lanes,
    timekeepers: all(`SELECT u.id, u.name, u.email, la.lane FROM users u
                      LEFT JOIN lane_assignments la ON la.user_id = u.id AND la.competition_id = ?
                      WHERE u.role = 'timekeeper' ORDER BY la.lane IS NULL, la.lane, u.name`, comp.id),
  });
}));
r.put('/competitions/:id/lane-assignments', requireRole('admin', 'operator'), h((req, res) => {
  const comp = loadComp(req.params.id);
  const list = Array.isArray(req.body?.assignments) ? req.body.assignments : [];
  tx(() => {
    for (const { user_id, lane } of list) {
      const u = get(`SELECT id FROM users WHERE id = ? AND role = 'timekeeper'`, user_id);
      if (!u) throw bad('Only lane timekeeper logins can be assigned a lane.');
      run('DELETE FROM lane_assignments WHERE competition_id = ? AND user_id = ?', comp.id, u.id);
      const n = parseInt(lane, 10);
      if (n) {
        if (!(n >= 1 && n <= comp.lanes)) throw bad(`Lane must be between 1 and ${comp.lanes}.`);
        run('INSERT INTO lane_assignments (competition_id, user_id, lane) VALUES (?,?,?)', comp.id, u.id, n);
      }
    }
  });
  broadcast(comp.id, 'assignments');
  res.json({ ok: true });
}));
r.get('/competitions/:id/my-lane', requireRole('timekeeper'), h((req, res) => {
  const a = get('SELECT lane FROM lane_assignments WHERE competition_id = ? AND user_id = ?', req.params.id, req.user.id);
  res.json({ lane: a?.lane || null });
}));

// ---------- Clerk of course: scratch ----------
r.put('/entries/:id/scratch', requireRole('admin', 'operator', 'clerk'), h((req, res) => {
  const en = entryWithEvent(req.params.id);
  if (en.ev_status === 'official') throw bad('Results for this event are official.');
  const scratched = req.body?.scratched ? 1 : 0;
  if (scratched && en.result_status && en.result_status !== 'DNS') throw bad('This swimmer already has a result.');
  run('UPDATE entries SET scratched = ?, result_status = CASE WHEN ? = 1 THEN NULL ELSE result_status END WHERE id = ?', scratched, scratched, en.id);
  log(en.id, req.user.id, scratched ? 'scratch' : 'unscratch', null, null, nz(req.body?.reason));
  rescore(en);
  res.json({ ok: true });
}));

// ---------- Stroke judge DQ reports -> referee ----------
r.get('/dq-codes', requireAuth, h((req, res) => res.json(DQ_CODES.map(([code, label]) => ({ code, label })))));

r.post('/entries/:id/dq', requireRole('judge', 'referee', 'admin'), h((req, res) => {
  const en = entryWithEvent(req.params.id);
  const { code, reason } = req.body || {};
  const label = DQ_CODES.find(([c]) => c === code)?.[1];
  if (!label) throw bad('Choose the infraction.');
  if (code === 'OTHER' && !String(reason || '').trim()) throw bad('Describe the infraction.');
  if (en.ev_status === 'official' && req.user.role === 'judge') throw bad('Results for this event are already official.');
  const text = [label, String(reason || '').trim()].filter(Boolean).join(' — ');
  // A referee (or the director) reporting a DQ decides it at the same time.
  const direct = req.user.role !== 'judge';
  const id = Number(run(`INSERT INTO dq_reports (entry_id, judge_id, code, reason, status, referee_id, decided_at)
                         VALUES (?,?,?,?,?,?, CASE WHEN ? THEN datetime('now') END)`,
    en.id, req.user.id, code, text, direct ? 'approved' : 'pending', direct ? req.user.id : null, direct ? 1 : 0).lastInsertRowid);
  if (direct) applyDq(en, req.user.id, text);
  broadcast(en.competition_id, 'dq', { entry_id: en.id });
  res.json({ id, status: direct ? 'approved' : 'pending' });
}));

function applyDq(en, userId, text) {
  const before = en.result_status === 'OK' ? formatTime(en.result_ms) : en.result_status;
  run(`UPDATE entries SET result_status = 'DQ' WHERE id = ?`, en.id); // keep the time on record, but no place
  log(en.id, userId, 'dq', before, 'DQ', text);
  rescore(en);
}

r.get('/competitions/:id/dq-reports', requireRole('judge', 'referee', 'admin', 'operator'), h((req, res) => {
  const comp = loadComp(req.params.id);
  let rows = all(`SELECT d.*, en.heat, en.lane, en.event_id, en.result_ms, en.result_status, e.number, e.distance, e.stroke, e.gender, ag.name AS age_group_name,
                    COALESCE(s.first_name || ' ' || s.last_name, t.name || ' ' || COALESCE(en.relay_name, '')) AS swimmer,
                    j.name AS judge_name, rf.name AS referee_name
                  FROM dq_reports d JOIN entries en ON en.id = d.entry_id JOIN events e ON e.id = en.event_id
                  LEFT JOIN age_groups ag ON ag.id = e.age_group_id LEFT JOIN swimmers s ON s.id = en.swimmer_id LEFT JOIN teams t ON t.id = en.team_id
                  LEFT JOIN users j ON j.id = d.judge_id LEFT JOIN users rf ON rf.id = d.referee_id
                  WHERE e.competition_id = ? ORDER BY d.status = 'pending' DESC, d.created_at DESC`, comp.id);
  if (req.user.role === 'judge') rows = rows.filter((x) => x.judge_id === req.user.id);
  res.json(rows.map((x) => ({ ...x, event: `#${x.number} ${eventName(x, comp.pool_unit)}`, time: formatTime(x.result_ms) })));
}));

r.put('/dq-reports/:id', requireRole('referee', 'admin'), h((req, res) => {
  const d = get('SELECT * FROM dq_reports WHERE id = ?', req.params.id);
  if (!d) throw notFound();
  const decision = req.body?.decision;
  if (!['approved', 'rejected'].includes(decision)) throw bad('Approve or reject the DQ.');
  const en = entryWithEvent(d.entry_id);
  run(`UPDATE dq_reports SET status = ?, referee_id = ?, referee_note = ?, decided_at = datetime('now') WHERE id = ?`,
    decision, req.user.id, nz(req.body?.note), d.id);
  if (decision === 'approved' && en.result_status !== 'DQ') applyDq(en, req.user.id, d.reason);
  if (decision === 'rejected' && en.result_status === 'DQ' && d.status === 'approved') {
    // Reversing an earlier approval restores the swimmer's time.
    run(`UPDATE entries SET result_status = CASE WHEN result_ms IS NOT NULL THEN 'OK' ELSE NULL END WHERE id = ?`, en.id);
    log(en.id, req.user.id, 'dq reversed', 'DQ', en.result_ms ? formatTime(en.result_ms) : null, nz(req.body?.note));
    rescore(en);
  }
  broadcast(en.competition_id, 'dq', { entry_id: en.id });
  res.json({ ok: true });
}));

// ---------- Relay orders (coach / team admin) ----------
r.put('/entries/:id/relay-order', requireRole('admin', 'operator', 'coach', 'club'), h((req, res) => {
  const en = entryWithEvent(req.params.id);
  if (!en.is_relay) throw bad('This is not a relay entry.');
  if ((req.user.role === 'coach' || req.user.role === 'club') && en.team_id !== req.user.team_id) throw forbidden('You can only set relay orders for your own team.');
  if (en.result_status) throw bad('This relay has already swum.');
  const ids = (req.body?.swimmers || []).map(Number);
  if (ids.length !== 4 || ids.some((x) => !x) || new Set(ids).size !== 4) throw bad('Choose four different swimmers, one per leg.');
  for (const sid of ids) {
    const s = get('SELECT * FROM swimmers WHERE id = ?', sid);
    if (!s || s.team_id !== en.team_id) throw bad('All relay swimmers must be from the relay team.');
    if (s.status !== 'active') throw bad(`${s.first_name} ${s.last_name} is not an approved swimmer.`);
    if (en.gender !== 'X' && s.gender !== en.gender) throw bad(`${s.first_name} ${s.last_name} cannot swim in this ${en.gender === 'M' ? 'boys' : 'girls'} relay.`);
    const other = get(`SELECT 1 FROM relay_legs rl JOIN entries x ON x.id = rl.entry_id WHERE x.event_id = ? AND x.id <> ? AND rl.swimmer_id = ?`, en.event_id, en.id, sid);
    if (other) throw bad(`${s.first_name} ${s.last_name} is already in another relay team in this event.`);
  }
  tx(() => {
    run('DELETE FROM relay_legs WHERE entry_id = ?', en.id);
    ids.forEach((sid, i) => run('INSERT INTO relay_legs (entry_id, leg, swimmer_id) VALUES (?,?,?)', en.id, i + 1, sid));
  });
  broadcast(en.competition_id, 'heats');
  res.json({ ok: true });
}));
r.get('/entries/:id/relay-order', requireAuth, h((req, res) => {
  res.json(all(`SELECT rl.leg, s.id, s.first_name, s.last_name FROM relay_legs rl JOIN swimmers s ON s.id = rl.swimmer_id WHERE rl.entry_id = ? ORDER BY rl.leg`, req.params.id));
}));

// ---------- Result change log ----------
r.get('/competitions/:id/result-log', requireRole('admin', 'operator', 'referee'), h((req, res) => {
  const comp = loadComp(req.params.id);
  const params = [comp.id];
  let extra = '';
  if (req.query.event_id) { extra = ' AND e.id = ?'; params.push(req.query.event_id); }
  res.json(all(`SELECT l.*, u.name AS user_name, u.role, e.number, en.heat, en.lane,
                  COALESCE(s.first_name || ' ' || s.last_name, t.name || ' ' || COALESCE(en.relay_name, '')) AS swimmer
                FROM result_log l JOIN entries en ON en.id = l.entry_id JOIN events e ON e.id = en.event_id
                LEFT JOIN users u ON u.id = l.user_id LEFT JOIN swimmers s ON s.id = en.swimmer_id LEFT JOIN teams t ON t.id = en.team_id
                WHERE e.competition_id = ?${extra} ORDER BY l.id DESC LIMIT 500`, ...params));
}));

module.exports = r;
