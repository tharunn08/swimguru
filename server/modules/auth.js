// Module: accounts, login, roles, teams.
const express = require('express');
const { all, get, run, tx } = require('../db');
const {
  hashPassword, verifyPassword, createSession, destroySession,
  requireAuth, requireRole, h, bad, notFound, nz,
} = require('../core');

const r = express.Router();
const ROLES = ['admin', 'operator', 'referee', 'clerk', 'timekeeper', 'judge', 'coach', 'swimmer', 'parent'];

function validEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '')); }

r.post('/auth/login', h((req, res) => {
  const { email, password } = req.body || {};
  const u = get('SELECT * FROM users WHERE email = ?', String(email || '').trim());
  if (!u || !verifyPassword(String(password || ''), u.password_hash)) throw bad('Email or password is incorrect.');
  createSession(res, u.id);
  res.json({ user: { id: u.id, name: u.name, email: u.email, role: u.role, team_id: u.team_id } });
}));

r.post('/auth/logout', h((req, res) => { destroySession(req, res); res.json({ ok: true }); }));

r.get('/auth/me', h((req, res) => res.json({
  user: req.user || null,
  // The login page lists the demo accounts only while they exist.
  demo: !!get(`SELECT id FROM users WHERE email LIKE '%@swimmeet.local' LIMIT 1`),
})));

// Public self-registration for swimmers and parents. Creates the login and the swimmer
// profile (status "pending" until a coach or manager approves it).
r.post('/auth/register', h((req, res) => {
  const b = req.body || {};
  const role = b.role === 'parent' ? 'parent' : 'swimmer';
  if (!b.name || !validEmail(b.email) || !b.password || String(b.password).length < 6)
    throw bad('Name, a valid email and a password of at least 6 characters are required.');
  const s = b.swimmer || {};
  if (!s.first_name || !s.last_name || !s.dob || !['M', 'F'].includes(s.gender))
    throw bad('Swimmer first name, last name, date of birth and gender are required.');
  if (get('SELECT id FROM users WHERE email = ?', b.email.trim())) throw bad('That email is already registered.');

  const user = tx(() => {
    const u = run('INSERT INTO users (name, email, password_hash, role, team_id) VALUES (?,?,?,?,?)',
      b.name.trim(), b.email.trim(), hashPassword(b.password), role, nz(s.team_id));
    const uid = Number(u.lastInsertRowid);
    run(`INSERT INTO swimmers (first_name, last_name, dob, gender, team_id, user_id, parent_user_id, phone, medical_notes, status)
         VALUES (?,?,?,?,?,?,?,?,?, 'pending')`,
      s.first_name.trim(), s.last_name.trim(), s.dob, s.gender, nz(s.team_id),
      role === 'swimmer' ? uid : null, role === 'parent' ? uid : null, nz(s.phone), nz(s.medical_notes));
    return { id: uid, name: b.name.trim(), email: b.email.trim(), role, team_id: nz(s.team_id) };
  });
  createSession(res, user.id);
  res.json({ user });
}));

r.post('/auth/password', requireAuth, h((req, res) => {
  const { current, next } = req.body || {};
  const u = get('SELECT * FROM users WHERE id = ?', req.user.id);
  if (!verifyPassword(String(current || ''), u.password_hash)) throw bad('Current password is incorrect.');
  if (!next || String(next).length < 6) throw bad('New password must be at least 6 characters.');
  run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(next), u.id);
  res.json({ ok: true });
}));

// --- User management (management login only) ---
r.get('/users', requireRole('admin'), h((req, res) => {
  res.json(all(`SELECT u.id, u.name, u.email, u.role, u.team_id, t.name AS team_name, u.created_at
                FROM users u LEFT JOIN teams t ON t.id = u.team_id ORDER BY u.role, u.name`));
}));

r.post('/users', requireRole('admin'), h((req, res) => {
  const b = req.body || {};
  if (!b.name || !validEmail(b.email) || !ROLES.includes(b.role) || !b.password || String(b.password).length < 6)
    throw bad('Name, valid email, role and a password of at least 6 characters are required.');
  if (get('SELECT id FROM users WHERE email = ?', b.email.trim())) throw bad('That email is already registered.');
  const u = run('INSERT INTO users (name, email, password_hash, role, team_id) VALUES (?,?,?,?,?)',
    b.name.trim(), b.email.trim(), hashPassword(b.password), b.role, nz(b.team_id));
  res.json({ id: Number(u.lastInsertRowid) });
}));

r.put('/users/:id', requireRole('admin'), h((req, res) => {
  const b = req.body || {};
  const u = get('SELECT * FROM users WHERE id = ?', req.params.id);
  if (!u) throw notFound();
  if (b.role && !ROLES.includes(b.role)) throw bad('Unknown role.');
  run('UPDATE users SET name = ?, role = ?, team_id = ? WHERE id = ?',
    b.name || u.name, b.role || u.role, b.team_id === undefined ? u.team_id : nz(b.team_id), u.id);
  if (b.password) run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(b.password), u.id);
  res.json({ ok: true });
}));

r.delete('/users/:id', requireRole('admin'), h((req, res) => {
  if (Number(req.params.id) === req.user.id) throw bad('You cannot delete your own account.');
  run('DELETE FROM users WHERE id = ?', req.params.id);
  res.json({ ok: true });
}));

r.get('/coaches', requireAuth, h((req, res) => {
  res.json(all(`SELECT id, name, team_id FROM users WHERE role = 'coach' ORDER BY name`));
}));

// --- Teams / clubs ---
r.get('/teams', h((req, res) => res.json(all('SELECT * FROM teams ORDER BY name'))));

r.post('/teams', requireRole('admin'), h((req, res) => {
  const { name, code } = req.body || {};
  if (!name) throw bad('Team name is required.');
  if (get('SELECT id FROM teams WHERE name = ?', name.trim())) throw bad('A team with that name exists.');
  const t = run('INSERT INTO teams (name, code) VALUES (?,?)', name.trim(), nz(code));
  res.json({ id: Number(t.lastInsertRowid) });
}));

r.put('/teams/:id', requireRole('admin'), h((req, res) => {
  const { name, code } = req.body || {};
  if (!name) throw bad('Team name is required.');
  run('UPDATE teams SET name = ?, code = ? WHERE id = ?', name.trim(), nz(code), req.params.id);
  res.json({ ok: true });
}));

r.delete('/teams/:id', requireRole('admin'), h((req, res) => {
  run('DELETE FROM teams WHERE id = ?', req.params.id);
  res.json({ ok: true });
}));

module.exports = r;
