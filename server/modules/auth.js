// Module: accounts, login, roles, teams.
const express = require('express');
const { all, get, run, tx } = require('../db');
const {
  hashPassword, verifyPassword, createSession, destroySession,
  requireAuth, requireRole, h, bad, notFound, forbidden, nz,
} = require('../core');

const r = express.Router();
const ROLES = ['admin', 'operator', 'referee', 'clerk', 'timekeeper', 'judge', 'coach', 'club', 'swimmer', 'parent', 'academy', 'store'];

function validEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '')); }

// Slow down password guessing: 10 failed attempts per email + IP in 15 minutes.
const failed = new Map();
r.post('/auth/login', h((req, res) => {
  const { email, password } = req.body || {};
  const key = `${req.ip}|${String(email || '').toLowerCase()}`;
  const now = Date.now();
  const recent = (failed.get(key) || []).filter((t) => now - t < 15 * 60000);
  if (recent.length >= 10) throw bad('Too many attempts. Wait 15 minutes and try again.');
  const known = get('SELECT * FROM users WHERE email = ?', String(email || '').trim());
  if (!known || !verifyPassword(String(password || ''), known.password_hash)) { recent.push(now); failed.set(key, recent); }
  else failed.delete(key);
  const u = get('SELECT * FROM users WHERE email = ?', String(email || '').trim());
  if (!u || !verifyPassword(String(password || ''), u.password_hash)) throw bad('Email or password is incorrect.');
  createSession(res, u.id);
  require('../core').audit({ user: u, ip: req.ip }, 'auth.login', 'user', u.id);
  res.json({ user: { id: u.id, name: u.name, email: u.email, role: u.role, team_id: u.team_id, org_id: u.org_id } });
}));

r.post('/auth/logout', h((req, res) => { destroySession(req, res); res.json({ ok: true }); }));

// The club a logged-in user belongs to (name and approval status), shown in the app header and club screens.
const clubOf = (user) => (user && user.team_id
  ? get('SELECT id, name, code, status FROM teams WHERE id = ?', user.team_id) || null : null);

r.get('/auth/me', h((req, res) => res.json({
  user: req.user || null,
  club: clubOf(req.user),
  org: req.user && req.user.org_id ? get('SELECT id, name, slug, status FROM organizations WHERE id = ?', req.user.org_id) || null : null,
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
  if (nz(s.team_id) && !get(`SELECT id FROM teams WHERE id = ? AND status = 'active'`, s.team_id))
    throw bad('Choose a club from the list, or "No club / unattached".');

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

// Public club registration: creates the club (pending approval) and its Club Admin login.
r.post('/auth/register-club', h((req, res) => {
  const b = req.body || {};
  const clubName = String(b.club_name || '').trim().replace(/\s+/g, ' ');
  if (clubName.length < 3) throw bad('Club name is required (at least 3 characters).');
  if (!b.name || !validEmail(b.email) || !b.password || String(b.password).length < 6)
    throw bad('Your name, a valid email and a password of at least 6 characters are required.');
  if (get('SELECT id FROM teams WHERE lower(name) = lower(?)', clubName))
    throw bad('A club with that name is already registered. Ask its club admin or the Meet Director for a login.');
  if (get('SELECT id FROM users WHERE email = ?', b.email.trim())) throw bad('That email is already registered.');
  const user = tx(() => {
    const teamId = Number(run(`INSERT INTO teams (name, code, status, contact_name, email, phone, city, created_at)
                               VALUES (?,?, 'pending', ?,?,?,?, datetime('now'))`,
      clubName, nz(String(b.club_code || '').trim().toUpperCase().slice(0, 6)), b.name.trim(), b.email.trim(),
      nz(b.phone), nz(b.city)).lastInsertRowid);
    const u = run(`INSERT INTO users (name, email, password_hash, role, team_id) VALUES (?,?,?, 'club', ?)`,
      b.name.trim(), b.email.trim(), hashPassword(b.password), teamId);
    return { id: Number(u.lastInsertRowid), name: b.name.trim(), email: b.email.trim(), role: 'club', team_id: teamId };
  });
  createSession(res, user.id);
  res.json({ user, club: clubOf(user) });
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
  res.json(all(`SELECT u.id, u.name, u.email, u.role, u.team_id, t.name AS team_name, u.org_id, o.name AS org_name, u.created_at
                FROM users u LEFT JOIN teams t ON t.id = u.team_id LEFT JOIN organizations o ON o.id = u.org_id ORDER BY u.role, u.name`));
}));

r.post('/users', requireRole('admin'), h((req, res) => {
  const b = req.body || {};
  if (!b.name || !validEmail(b.email) || !ROLES.includes(b.role) || !b.password || String(b.password).length < 6)
    throw bad('Name, valid email, role and a password of at least 6 characters are required.');
  if (get('SELECT id FROM users WHERE email = ?', b.email.trim())) throw bad('That email is already registered.');
  if (b.role === 'academy' && !nz(b.org_id)) throw bad('Choose the academy this admin manages.');
  const u = run('INSERT INTO users (name, email, password_hash, role, team_id, org_id) VALUES (?,?,?,?,?,?)',
    b.name.trim(), b.email.trim(), hashPassword(b.password), b.role, nz(b.team_id), nz(b.org_id));
  require('../core').audit(req, 'user.create', 'user', Number(u.lastInsertRowid), `${b.email} (${b.role})`);
  res.json({ id: Number(u.lastInsertRowid) });
}));

r.put('/users/:id', requireRole('admin'), h((req, res) => {
  const b = req.body || {};
  const u = get('SELECT * FROM users WHERE id = ?', req.params.id);
  if (!u) throw notFound();
  if (b.role && !ROLES.includes(b.role)) throw bad('Unknown role.');
  run('UPDATE users SET name = ?, role = ?, team_id = ?, org_id = ? WHERE id = ?',
    b.name || u.name, b.role || u.role, b.team_id === undefined ? u.team_id : nz(b.team_id), b.org_id === undefined ? u.org_id : nz(b.org_id), u.id);
  if (b.password) run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(b.password), u.id);
  require('../core').audit(req, 'user.update', 'user', u.id, { role: b.role || u.role, password_reset: !!b.password });
  res.json({ ok: true });
}));

r.delete('/users/:id', requireRole('admin'), h((req, res) => {
  if (Number(req.params.id) === req.user.id) throw bad('You cannot delete your own account.');
  run('DELETE FROM users WHERE id = ?', req.params.id);
  require('../core').audit(req, 'user.delete', 'user', Number(req.params.id));
  res.json({ ok: true });
}));

r.get('/coaches', requireAuth, h((req, res) => {
  if (req.user.role === 'club' || req.user.role === 'coach')
    return res.json(all(`SELECT id, name, team_id FROM users WHERE role = 'coach' AND team_id = ? ORDER BY name`, req.user.team_id ?? -1));
  res.json(all(`SELECT id, name, team_id FROM users WHERE role = 'coach' ORDER BY name`));
}));

// --- My club (Club Admin) ---
r.get('/club', requireRole('club', 'coach'), h((req, res) => {
  const club = req.user.team_id && get('SELECT * FROM teams WHERE id = ?', req.user.team_id);
  if (!club) throw notFound('Your login is not linked to a club.');
  const n = (sql) => get(sql, club.id).n;
  res.json({
    club,
    counts: {
      active: n(`SELECT COUNT(*) AS n FROM swimmers WHERE team_id = ? AND status = 'active'`),
      pending: n(`SELECT COUNT(*) AS n FROM swimmers WHERE team_id = ? AND status = 'pending'`),
      entries: n('SELECT COUNT(*) AS n FROM entries WHERE team_id = ?'),
    },
    staff: all(`SELECT id, name, email, role FROM users WHERE team_id = ? AND role IN ('club','coach') ORDER BY role DESC, name`, club.id),
  });
}));

r.put('/club', requireRole('club'), h((req, res) => {
  const b = req.body || {};
  const club = get('SELECT * FROM teams WHERE id = ?', req.user.team_id ?? -1);
  if (!club) throw notFound('Your login is not linked to a club.');
  const name = String(b.name || club.name).trim().replace(/\s+/g, ' ');
  if (name.length < 3) throw bad('Club name is required.');
  if (get('SELECT id FROM teams WHERE lower(name) = lower(?) AND id <> ?', name, club.id)) throw bad('Another club has that name.');
  if (b.email && !validEmail(b.email)) throw bad('Club email is not valid.');
  run('UPDATE teams SET name = ?, code = ?, contact_name = ?, email = ?, phone = ?, city = ? WHERE id = ?',
    name, nz(String(b.code ?? club.code ?? '').trim().toUpperCase().slice(0, 6)),
    nz(b.contact_name ?? club.contact_name), nz(b.email ?? club.email), nz(b.phone ?? club.phone), nz(b.city ?? club.city), club.id);
  res.json({ ok: true });
}));

// Club admins create coach logins for their own club.
r.post('/club/coaches', requireRole('club'), h((req, res) => {
  const b = req.body || {};
  if (!b.name || !validEmail(b.email) || !b.password || String(b.password).length < 6)
    throw bad('Name, valid email and a password of at least 6 characters are required.');
  if (get('SELECT id FROM users WHERE email = ?', b.email.trim())) throw bad('That email is already registered.');
  const u = run(`INSERT INTO users (name, email, password_hash, role, team_id) VALUES (?,?,?, 'coach', ?)`,
    b.name.trim(), b.email.trim(), hashPassword(b.password), req.user.team_id);
  res.json({ id: Number(u.lastInsertRowid) });
}));

r.delete('/club/coaches/:id', requireRole('club'), h((req, res) => {
  const u = get(`SELECT * FROM users WHERE id = ? AND role = 'coach'`, req.params.id);
  if (!u || u.team_id !== req.user.team_id) throw forbidden('You can only remove coaches of your own club.');
  run('DELETE FROM users WHERE id = ?', u.id);
  res.json({ ok: true });
}));

// --- Teams / clubs ---
// Public list (registration forms, filters): approved clubs only. Management also sees pending clubs and contact details.
r.get('/teams', h((req, res) => {
  if (req.user?.role === 'admin') {
    return res.json(all(`SELECT t.*, (SELECT COUNT(*) FROM swimmers s WHERE s.team_id = t.id) AS swimmers,
                           (SELECT email FROM users u WHERE u.team_id = t.id AND u.role = 'club' ORDER BY u.id LIMIT 1) AS admin_email
                         FROM teams t ORDER BY (t.status = 'pending') DESC, t.name`));
  }
  res.json(all(`SELECT id, name, code, city FROM teams WHERE status = 'active' ORDER BY name`));
}));

const TEAM_STATUSES = ['pending', 'active', 'rejected'];
r.post('/teams', requireRole('admin'), h((req, res) => {
  const b = req.body || {};
  if (!b.name) throw bad('Team name is required.');
  if (get('SELECT id FROM teams WHERE lower(name) = lower(?)', b.name.trim())) throw bad('A team with that name exists.');
  const t = run(`INSERT INTO teams (name, code, contact_name, email, phone, city, status, created_at) VALUES (?,?,?,?,?,?, 'active', datetime('now'))`,
    b.name.trim(), nz(b.code), nz(b.contact_name), nz(b.email), nz(b.phone), nz(b.city));
  res.json({ id: Number(t.lastInsertRowid) });
}));

r.put('/teams/:id', requireRole('admin'), h((req, res) => {
  const b = req.body || {};
  const t = get('SELECT * FROM teams WHERE id = ?', req.params.id);
  if (!t) throw notFound();
  const v = (k) => (b[k] === undefined ? t[k] : nz(b[k]));
  const name = String(v('name') || '').trim();
  if (!name) throw bad('Team name is required.');
  if (get('SELECT id FROM teams WHERE lower(name) = lower(?) AND id <> ?', name, t.id)) throw bad('A team with that name exists.');
  const status = TEAM_STATUSES.includes(b.status) ? b.status : t.status;
  run('UPDATE teams SET name = ?, code = ?, contact_name = ?, email = ?, phone = ?, city = ?, status = ? WHERE id = ?',
    name, v('code'), v('contact_name'), v('email'), v('phone'), v('city'), status, t.id);
  res.json({ ok: true });
}));

r.delete('/teams/:id', requireRole('admin'), h((req, res) => {
  run('DELETE FROM teams WHERE id = ?', req.params.id);
  res.json({ ok: true });
}));

module.exports = r;
