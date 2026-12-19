// Module: competition configuration (type, pool, lanes, age groups, events, entry rules, team points).
const express = require('express');
const { all, get, run, tx } = require('../db');
const { requireRole, h, bad, notFound, nz, parseTime, formatTime, broadcast } = require('../core');

const r = express.Router();

const TYPES = ['inhouse', 'club', 'state', 'invitation'];
const STATUSES = ['draft', 'entries_open', 'entries_closed', 'running', 'finished'];
const STROKES = ['Freestyle', 'Backstroke', 'Breaststroke', 'Butterfly', 'Individual Medley', 'Freestyle Relay', 'Medley Relay'];

const DEFAULT_RULES = {
  max_events_per_swimmer: 4,     // individual events
  max_events_per_day: 3,
  max_entries_per_team_per_event: 0, // 0 = unlimited
  enforce_age_group: true,
  enforce_gender: true,
  enforce_qualifying_time: false,
  require_seed_time: false,
  allow_self_entry: true,         // swimmers/parents may subscribe themselves
  min_age: 0,
  max_age: 0,                     // 0 = no limit
};
const DEFAULT_POINTS = {
  individual: [9, 7, 6, 5, 4, 3, 2, 1],
  relay: [18, 14, 12, 10, 8, 6, 4, 2],
  score_by: 'team',               // team points awarded per event & age group
};

function parseComp(c) {
  if (!c) return c;
  return {
    ...c,
    rules: { ...DEFAULT_RULES, ...JSON.parse(c.rules || '{}') },
    points: { ...DEFAULT_POINTS, ...JSON.parse(c.points || '{}') },
  };
}
function loadComp(id) {
  const c = parseComp(get('SELECT * FROM competitions WHERE id = ?', id));
  if (!c) throw notFound('Competition not found.');
  return c;
}

function eventName(e, unit = 'm') {
  const g = e.gender === 'M' ? 'Boys' : e.gender === 'F' ? 'Girls' : 'Mixed';
  const ag = e.age_group_name ? ` ${e.age_group_name}` : '';
  return `${g}${ag} ${e.distance}${unit} ${e.stroke}`;
}
function listEvents(compId) {
  const c = get('SELECT pool_unit FROM competitions WHERE id = ?', compId);
  return all(`SELECT e.*, ag.name AS age_group_name, ag.min_age, ag.max_age,
                (SELECT COUNT(*) FROM entries en WHERE en.event_id = e.id AND en.scratched = 0) AS entry_count,
                (SELECT COUNT(*) FROM dq_reports d JOIN entries en ON en.id = d.entry_id WHERE en.event_id = e.id AND d.status = 'pending') AS pending_dq
              FROM events e LEFT JOIN age_groups ag ON ag.id = e.age_group_id
              WHERE e.competition_id = ? ORDER BY e.session_day, e.number`, compId)
    .map((e) => ({ ...e, name: eventName(e, c?.pool_unit), qualifying_time: formatTime(e.qualifying_time_ms) }));
}

function cleanRules(input = {}) {
  const out = { ...DEFAULT_RULES };
  for (const k of Object.keys(DEFAULT_RULES)) {
    if (input[k] === undefined) continue;
    out[k] = typeof DEFAULT_RULES[k] === 'boolean' ? !!input[k] : Math.max(0, parseInt(input[k], 10) || 0);
  }
  return out;
}
function cleanPoints(input = {}) {
  const nums = (a, d) => (Array.isArray(a) ? a : String(a ?? '').split(/[ ,]+/))
    .map(Number).filter((n) => !Number.isNaN(n) && n >= 0).slice(0, 20) || d;
  return {
    individual: input.individual !== undefined ? nums(input.individual) : DEFAULT_POINTS.individual,
    relay: input.relay !== undefined ? nums(input.relay) : DEFAULT_POINTS.relay,
    score_by: 'team',
  };
}

function validateComp(b) {
  if (!b.name) throw bad('Competition name is required.');
  if (!TYPES.includes(b.type)) throw bad('Competition type must be in-house, club, state or invitation.');
  const lanes = parseInt(b.lanes, 10);
  if (!(lanes >= 1 && lanes <= 12)) throw bad('Number of lanes must be between 1 and 12.');
  const len = parseFloat(b.pool_length);
  if (!(len > 0)) throw bad('Pool length is required.');
  if (b.status && !STATUSES.includes(b.status)) throw bad('Unknown status.');
}

// Public list so the live results page can show competitions without login.
r.get('/competitions', h((req, res) => {
  res.json(all(`SELECT c.*, (SELECT COUNT(*) FROM events e WHERE e.competition_id = c.id) AS event_count
                FROM competitions c ORDER BY COALESCE(c.start_date, c.created_at) DESC`).map(parseComp));
}));

r.get('/competitions/meta', h((req, res) => {
  res.json({ types: TYPES, statuses: STATUSES, strokes: STROKES, default_rules: DEFAULT_RULES, default_points: DEFAULT_POINTS });
}));

r.get('/competitions/:id', h((req, res) => {
  const c = loadComp(req.params.id);
  const age_groups = all('SELECT * FROM age_groups WHERE competition_id = ? ORDER BY min_age', c.id);
  res.json({ ...c, age_groups, events: listEvents(c.id) });
}));

r.post('/competitions', requireRole('admin'), h((req, res) => {
  const b = req.body || {};
  validateComp(b);
  const id = tx(() => {
    const info = run(`INSERT INTO competitions (name, type, venue, start_date, end_date, pool_length, pool_unit, pool_width, pool_depth,
                        lanes, age_ref_date, status, entry_open, entry_close, rules, points)
                      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      b.name.trim(), b.type, nz(b.venue), nz(b.start_date), nz(b.end_date), parseFloat(b.pool_length),
      b.pool_unit === 'yd' ? 'yd' : 'm', nz(b.pool_width), nz(b.pool_depth), parseInt(b.lanes, 10),
      nz(b.age_ref_date) ?? nz(b.start_date), b.status || 'draft', nz(b.entry_open), nz(b.entry_close),
      JSON.stringify(cleanRules(b.rules)), JSON.stringify(cleanPoints(b.points)));
    const cid = Number(info.lastInsertRowid);
    // Sensible starter age groups; editable afterwards.
    if (b.default_age_groups !== false) {
      [['8 & Under', 0, 8], ['9-10', 9, 10], ['11-12', 11, 12], ['13-14', 13, 14], ['15 & Over', 15, 99]]
        .forEach(([n, a, z]) => run('INSERT INTO age_groups (competition_id, name, min_age, max_age) VALUES (?,?,?,?)', cid, n, a, z));
    }
    return cid;
  });
  res.json({ id });
}));

r.put('/competitions/:id', requireRole('admin'), h((req, res) => {
  const c = loadComp(req.params.id);
  const b = { ...c, ...req.body };
  validateComp(b);
  run(`UPDATE competitions SET name=?, type=?, venue=?, start_date=?, end_date=?, pool_length=?, pool_unit=?, pool_width=?,
       pool_depth=?, lanes=?, age_ref_date=?, status=?, entry_open=?, entry_close=?, rules=?, points=? WHERE id=?`,
    b.name.trim(), b.type, nz(b.venue), nz(b.start_date), nz(b.end_date), parseFloat(b.pool_length),
    b.pool_unit === 'yd' ? 'yd' : 'm', nz(b.pool_width), nz(b.pool_depth), parseInt(b.lanes, 10),
    nz(b.age_ref_date), b.status, nz(b.entry_open), nz(b.entry_close),
    JSON.stringify(cleanRules(req.body.rules ?? c.rules)), JSON.stringify(cleanPoints(req.body.points ?? c.points)), c.id);
  broadcast(c.id, 'competition');
  res.json({ ok: true });
}));

r.delete('/competitions/:id', requireRole('admin'), h((req, res) => {
  run('DELETE FROM competitions WHERE id = ?', req.params.id);
  res.json({ ok: true });
}));

// --- Age groups ---
r.post('/competitions/:id/age-groups', requireRole('admin'), h((req, res) => {
  const c = loadComp(req.params.id);
  const { name, min_age, max_age } = req.body || {};
  const a = parseInt(min_age, 10), z = parseInt(max_age, 10);
  if (!name || Number.isNaN(a) || Number.isNaN(z) || a > z) throw bad('Name and a valid age range are required.');
  const info = run('INSERT INTO age_groups (competition_id, name, min_age, max_age) VALUES (?,?,?,?)', c.id, name.trim(), a, z);
  res.json({ id: Number(info.lastInsertRowid) });
}));
r.put('/age-groups/:id', requireRole('admin'), h((req, res) => {
  const { name, min_age, max_age } = req.body || {};
  const a = parseInt(min_age, 10), z = parseInt(max_age, 10);
  if (!name || Number.isNaN(a) || Number.isNaN(z) || a > z) throw bad('Name and a valid age range are required.');
  run('UPDATE age_groups SET name=?, min_age=?, max_age=? WHERE id=?', name.trim(), a, z, req.params.id);
  res.json({ ok: true });
}));
r.delete('/age-groups/:id', requireRole('admin'), h((req, res) => {
  run('DELETE FROM age_groups WHERE id = ?', req.params.id);
  res.json({ ok: true });
}));

// --- Events ---
function eventValues(b, c) {
  const distance = parseInt(b.distance, 10);
  if (!(distance > 0)) throw bad('Distance is required.');
  if (!b.stroke) throw bad('Stroke is required.');
  if (!['M', 'F', 'X'].includes(b.gender)) throw bad('Gender must be Boys, Girls or Mixed.');
  if (distance % c.pool_length !== 0) throw bad(`Distance must be a multiple of the pool length (${c.pool_length}${c.pool_unit}).`);
  return [distance, b.stroke, b.gender, nz(b.age_group_id), b.is_relay || /relay/i.test(b.stroke) ? 1 : 0,
    parseInt(b.session_day, 10) || 1, parseTime(b.qualifying_time)];
}
r.post('/competitions/:id/events', requireRole('admin'), h((req, res) => {
  const c = loadComp(req.params.id);
  const b = req.body || {};
  const number = parseInt(b.number, 10) ||
    ((get('SELECT MAX(number) AS m FROM events WHERE competition_id = ?', c.id).m || 0) + 1);
  const info = run(`INSERT INTO events (competition_id, number, distance, stroke, gender, age_group_id, is_relay, session_day, qualifying_time_ms)
                    VALUES (?,?,?,?,?,?,?,?,?)`, c.id, number, ...eventValues(b, c));
  broadcast(c.id, 'events');
  res.json({ id: Number(info.lastInsertRowid) });
}));
// Bulk-create one event per selected age group & gender.
r.post('/competitions/:id/events/bulk', requireRole('admin'), h((req, res) => {
  const c = loadComp(req.params.id);
  const b = req.body || {};
  const groups = (b.age_group_ids || []).length ? b.age_group_ids : [null];
  const genders = (b.genders || []).length ? b.genders : ['F', 'M'];
  let n = get('SELECT MAX(number) AS m FROM events WHERE competition_id = ?', c.id).m || 0;
  const ids = tx(() => groups.flatMap((g) => genders.map((gender) => {
    const vals = eventValues({ ...b, gender, age_group_id: g }, c);
    return Number(run(`INSERT INTO events (competition_id, number, distance, stroke, gender, age_group_id, is_relay, session_day, qualifying_time_ms)
                       VALUES (?,?,?,?,?,?,?,?,?)`, c.id, ++n, ...vals).lastInsertRowid);
  })));
  broadcast(c.id, 'events');
  res.json({ ids });
}));
r.put('/events/:id', requireRole('admin'), h((req, res) => {
  const e = get('SELECT * FROM events WHERE id = ?', req.params.id);
  if (!e) throw notFound();
  const c = loadComp(e.competition_id);
  const b = { ...e, qualifying_time: formatTime(e.qualifying_time_ms), ...req.body };
  run(`UPDATE events SET number=?, distance=?, stroke=?, gender=?, age_group_id=?, is_relay=?, session_day=?, qualifying_time_ms=? WHERE id=?`,
    parseInt(b.number, 10) || e.number, ...eventValues(b, c), e.id);
  broadcast(c.id, 'events');
  res.json({ ok: true });
}));
r.delete('/events/:id', requireRole('admin'), h((req, res) => {
  const e = get('SELECT * FROM events WHERE id = ?', req.params.id);
  if (e) { run('DELETE FROM events WHERE id = ?', e.id); broadcast(e.competition_id, 'events'); }
  res.json({ ok: true });
}));

module.exports = r;
module.exports.loadComp = loadComp;
module.exports.listEvents = listEvents;
module.exports.eventName = eventName;
