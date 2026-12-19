// Module: swimmer registration, profiles, and coach-recorded progress.
const express = require('express');
const { all, get, run } = require('../db');
const { requireAuth, requireRole, h, bad, notFound, forbidden, nz, parseTime, formatTime, ageOn, requireActiveClub } = require('../core');

const r = express.Router();

// SQL filter of swimmers a user may see.
function scope(user) {
  switch (user.role) {
    case 'admin': case 'operator': return { where: '1=1', params: [] };
    case 'coach': return { where: '(s.team_id = ? OR s.coach_id = ?)', params: [user.team_id ?? -1, user.id] };
    case 'club': return { where: 's.team_id = ?', params: [user.team_id ?? -1] };
    case 'swimmer': return { where: 's.user_id = ?', params: [user.id] };
    case 'parent': return { where: 's.parent_user_id = ?', params: [user.id] };
  }
  return { where: '0', params: [] };
}

function canSee(user, s) {
  if (!s) return false;
  if (user.role === 'admin' || user.role === 'operator') return true;
  if (user.role === 'coach') return (user.team_id && s.team_id === user.team_id) || s.coach_id === user.id;
  if (user.role === 'club') return !!user.team_id && s.team_id === user.team_id;
  if (user.role === 'swimmer') return s.user_id === user.id;
  if (user.role === 'parent') return s.parent_user_id === user.id;
  return false;
}
const canManage = (user, s) => ['admin', 'coach', 'club'].includes(user.role) && canSee(user, s);
// Results operators can see every swimmer (to make entries) but don't edit profiles or progress.

function decorate(s) {
  return { ...s, age: ageOn(s.dob) };
}

const SELECT = `SELECT s.*, t.name AS team_name, c.name AS coach_name
                FROM swimmers s LEFT JOIN teams t ON t.id = s.team_id LEFT JOIN users c ON c.id = s.coach_id`;

r.get('/swimmers', requireAuth, h((req, res) => {
  const { where, params } = scope(req.user);
  let sql = `${SELECT} WHERE ${where}`;
  const p = [...params];
  if (req.query.status) { sql += ' AND s.status = ?'; p.push(req.query.status); }
  if (req.query.team_id) { sql += ' AND s.team_id = ?'; p.push(req.query.team_id); }
  if (req.query.q) { sql += ` AND (s.first_name || ' ' || s.last_name) LIKE ?`; p.push(`%${req.query.q}%`); }
  sql += ' ORDER BY s.last_name, s.first_name';
  res.json(all(sql, ...p).map(decorate));
}));

r.get('/swimmers/:id', requireAuth, h((req, res) => {
  const s = get(`${SELECT} WHERE s.id = ?`, req.params.id);
  if (!canSee(req.user, s)) throw notFound('Swimmer not found.');
  const progress = all(`SELECT p.*, u.name AS coach_name FROM progress p LEFT JOIN users u ON u.id = p.coach_id
                        WHERE p.swimmer_id = ? ORDER BY p.date DESC, p.id DESC`, s.id)
    .map((p) => ({ ...p, time: formatTime(p.time_ms) }));
  const results = all(`SELECT e.number, e.distance, e.stroke, e.gender, c.name AS competition, c.start_date,
                              en.result_ms, en.result_status, en.place, en.points, c.pool_unit
                       FROM entries en JOIN events e ON e.id = en.event_id JOIN competitions c ON c.id = e.competition_id
                       WHERE en.swimmer_id = ? ORDER BY c.start_date DESC, e.number`, s.id)
    .map((x) => ({ ...x, time: formatTime(x.result_ms) }));
  // Personal bests from meet results and coach-recorded times.
  const pb = {};
  const consider = (stroke, distance, ms, source, date) => {
    if (!ms || !stroke || !distance) return;
    const k = `${distance} ${stroke}`;
    if (!pb[k] || ms < pb[k].time_ms) pb[k] = { event: k, time_ms: ms, time: formatTime(ms), source, date };
  };
  progress.forEach((p) => consider(p.stroke, p.distance, p.time_ms, 'Training', p.date));
  results.forEach((x) => x.result_status === 'OK' && consider(x.stroke, x.distance, x.result_ms, x.competition, x.start_date));
  res.json({ swimmer: decorate(s), progress, results, personal_bests: Object.values(pb), can_manage: canManage(req.user, s) });
}));

// Coaches/club admins/managers add a swimmer directly (active). Parents add another child (pending).
r.post('/swimmers', requireRole('admin', 'coach', 'club', 'parent'), h((req, res) => {
  const b = req.body || {};
  if (!b.first_name || !b.last_name || !b.dob || !['M', 'F'].includes(b.gender))
    throw bad('First name, last name, date of birth and gender are required.');
  requireActiveClub(req.user);
  const isStaff = req.user.role !== 'parent';
  // Club admins always add to their own club.
  const team = req.user.role === 'club' ? req.user.team_id
    : isStaff ? (nz(b.team_id) ?? req.user.team_id ?? null) : nz(b.team_id);
  if (req.user.role === 'parent' && team && !get(`SELECT id FROM teams WHERE id = ? AND status = 'active'`, team)) throw bad('Choose a club from the list.');
  const info = run(`INSERT INTO swimmers (first_name, last_name, dob, gender, team_id, coach_id, parent_user_id, phone, medical_notes, status)
                    VALUES (?,?,?,?,?,?,?,?,?,?)`,
    b.first_name.trim(), b.last_name.trim(), b.dob, b.gender, team,
    isStaff ? (nz(b.coach_id) ?? (req.user.role === 'coach' ? req.user.id : null)) : null,
    req.user.role === 'parent' ? req.user.id : null,
    nz(b.phone), nz(b.medical_notes), isStaff ? 'active' : 'pending');
  res.json({ id: Number(info.lastInsertRowid) });
}));

r.put('/swimmers/:id', requireAuth, h((req, res) => {
  const s = get('SELECT * FROM swimmers WHERE id = ?', req.params.id);
  if (!canSee(req.user, s)) throw notFound('Swimmer not found.');
  const b = req.body || {};
  const staff = canManage(req.user, s);
  if (staff && req.user.role === 'club' && b.status && b.status !== s.status) requireActiveClub(req.user);
  const v = (k) => (b[k] === undefined ? s[k] : nz(b[k]));
  const teamEditable = staff && req.user.role !== 'club'; // club admins can't move swimmers to another club
  run(`UPDATE swimmers SET first_name = ?, last_name = ?, dob = ?, gender = ?, phone = ?, medical_notes = ?,
       team_id = ?, coach_id = ?, status = ? WHERE id = ?`,
    v('first_name'), v('last_name'), v('dob'), v('gender'), v('phone'), v('medical_notes'),
    teamEditable ? v('team_id') : s.team_id, staff ? v('coach_id') : s.coach_id,
    staff && ['pending', 'active', 'inactive'].includes(b.status) ? b.status : s.status, s.id);
  res.json({ ok: true });
}));

r.delete('/swimmers/:id', requireRole('admin'), h((req, res) => {
  run('DELETE FROM swimmers WHERE id = ?', req.params.id);
  res.json({ ok: true });
}));

// --- Progress (written by coaches, read by swimmer/parent) ---
r.post('/swimmers/:id/progress', requireRole('admin', 'coach', 'club'), h((req, res) => {
  const s = get('SELECT * FROM swimmers WHERE id = ?', req.params.id);
  if (!canManage(req.user, s)) throw forbidden('You can only update progress for your own swimmers.');
  const b = req.body || {};
  if (!b.date) throw bad('Date is required.');
  if (!b.notes && !b.time) throw bad('Add a time or a note.');
  const rating = b.rating ? Math.max(1, Math.min(5, parseInt(b.rating, 10))) : null;
  const info = run(`INSERT INTO progress (swimmer_id, coach_id, date, stroke, distance, time_ms, rating, notes)
                    VALUES (?,?,?,?,?,?,?,?)`,
    s.id, req.user.id, b.date, nz(b.stroke), b.distance ? parseInt(b.distance, 10) : null,
    parseTime(b.time), rating, nz(b.notes));
  res.json({ id: Number(info.lastInsertRowid) });
}));

r.delete('/progress/:id', requireRole('admin', 'coach', 'club'), h((req, res) => {
  const p = get('SELECT * FROM progress WHERE id = ?', req.params.id);
  if (!p) throw notFound();
  const s = get('SELECT * FROM swimmers WHERE id = ?', p.swimmer_id);
  if (!canManage(req.user, s)) throw forbidden();
  run('DELETE FROM progress WHERE id = ?', p.id);
  res.json({ ok: true });
}));

module.exports = r;
module.exports.canSee = canSee;
module.exports.canManage = canManage;
