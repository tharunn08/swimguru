// Module: academies & pools (organizations), branches, programmes, batches, coaches, students,
// memberships & fees, attendance, and enquiries (free trial, contact, academy listing).
const express = require('express');
const { all, get, run, tx } = require('../db');
const {
  requireAuth, requireRole, h, bad, notFound, forbidden, nz, hashPassword, uniqueSlug, audit, ageOn, inr,
} = require('../core');
const { sendMail, esc } = require('../lib/mailer');

const r = express.Router();
const LEVELS = ['toddler', 'learn', 'beginner', 'intermediate', 'advanced', 'competitive', 'adult', 'fitness'];
const PERIODS = ['month', 'quarter', 'term', 'year', 'once'];
const PERIOD_MONTHS = { month: 1, quarter: 3, term: 4, year: 12, once: 0 };
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
const int = (v, d = null) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? d : Math.round(Number(v)));
const bool = (v) => (v === true || v === 1 || v === '1' || v === 'on' || v === 'true' ? 1 : 0);

// Who may manage an organization: the Super Admin, or that organization's own Academy Admin.
function canManageOrg(user, orgId) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return user.role === 'academy' && Number(user.org_id) === Number(orgId);
}
function assertOrg(req, orgId) {
  if (!get('SELECT id FROM organizations WHERE id = ?', orgId)) throw notFound('Academy not found.');
  if (!canManageOrg(req.user, orgId)) throw forbidden();
}
const orgOfProgram = (id) => get('SELECT org_id FROM programs WHERE id = ?', id)?.org_id;
const orgOfBatch = (id) => get('SELECT p.org_id FROM batches b JOIN programs p ON p.id = b.program_id WHERE b.id = ?', id)?.org_id;
function addMonths(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
const today = () => new Date().toISOString().slice(0, 10);
const nextDay = (d) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };

// ---------- Public: discovery ----------
function listAcademies({ city, level, q } = {}) {
  const where = [`o.status = 'active'`];
  const p = [];
  if (city) { where.push('(o.city = ? COLLATE NOCASE OR EXISTS (SELECT 1 FROM branches b WHERE b.org_id = o.id AND b.city = ? COLLATE NOCASE))'); p.push(city, city); }
  if (level && LEVELS.includes(level)) { where.push(`EXISTS (SELECT 1 FROM programs pr WHERE pr.org_id = o.id AND pr.active = 1 AND pr.level = ?)`); p.push(level); }
  if (q) { where.push('(o.name LIKE ? OR o.tagline LIKE ? OR EXISTS (SELECT 1 FROM branches b WHERE b.org_id = o.id AND (b.area LIKE ? OR b.name LIKE ?)))'); const like = `%${q}%`; p.push(like, like, like, like); }
  return all(`SELECT o.*,
      (SELECT COUNT(*) FROM branches b WHERE b.org_id = o.id AND b.active = 1) AS branches,
      (SELECT MIN(fee) FROM programs pr WHERE pr.org_id = o.id AND pr.active = 1 AND pr.fee > 0 AND pr.fee_period = 'month') AS from_fee,
      (SELECT GROUP_CONCAT(DISTINCT b.area) FROM branches b WHERE b.org_id = o.id AND b.active = 1) AS areas,
      (SELECT GROUP_CONCAT(DISTINCT pr.level) FROM programs pr WHERE pr.org_id = o.id AND pr.active = 1) AS levels
    FROM organizations o WHERE ${where.join(' AND ')} ORDER BY o.featured DESC, o.name`, ...p);
}
function academyDetail(slugOrId) {
  const o = get(`SELECT * FROM organizations WHERE (slug = ? OR id = ?)`, String(slugOrId), Number(slugOrId) || -1);
  if (!o) return null;
  o.branches = all('SELECT * FROM branches WHERE org_id = ? AND active = 1 ORDER BY name', o.id);
  o.programs = all('SELECT * FROM programs WHERE org_id = ? AND active = 1 ORDER BY age_min, fee', o.id);
  const batches = all(`SELECT b.*, br.name AS branch_name, u.name AS coach_name,
      (SELECT COUNT(*) FROM memberships m WHERE m.batch_id = b.id AND m.status IN ('active','pending')) AS enrolled
    FROM batches b JOIN programs p ON p.id = b.program_id LEFT JOIN branches br ON br.id = b.branch_id LEFT JOIN users u ON u.id = b.coach_id
    WHERE p.org_id = ? AND b.active = 1 ORDER BY b.start_time`, o.id);
  for (const p of o.programs) p.batches = batches.filter((b) => b.program_id === p.id);
  o.coaches = all(`SELECT id, name FROM users WHERE role = 'coach' AND org_id = ? ORDER BY name`, o.id);
  return o;
}

r.get('/academies', h((req, res) => res.json(listAcademies(req.query))));
r.get('/academies/:slug', h((req, res) => {
  const o = academyDetail(req.params.slug);
  if (!o || (o.status !== 'active' && !canManageOrg(req.user, o.id))) throw notFound('Academy not found.');
  res.json(o);
}));
r.get('/programs', h((req, res) => {
  res.json(all(`SELECT p.*, o.name AS org_name, o.slug AS org_slug, o.city FROM programs p JOIN organizations o ON o.id = p.org_id
                WHERE p.active = 1 AND o.status = 'active' ORDER BY p.level, p.fee`));
}));

// One batch with its programme, pool and academy (the online enrolment form).
r.get('/batches/:id/public', h((req, res) => {
  const b = get(`SELECT b.id, b.name, b.days, b.start_time, b.end_time, b.capacity, b.active, p.id AS program_id, p.name AS program_name, p.level, p.age_min, p.age_max,
      p.fee, p.fee_period, p.sessions_per_week, p.session_minutes, o.id AS org_id, o.name AS org_name, o.slug AS org_slug, o.status AS org_status, br.name AS branch_name, br.area, br.city,
      (SELECT COUNT(*) FROM memberships m WHERE m.batch_id = b.id AND m.status IN ('active','pending')) AS enrolled
    FROM batches b JOIN programs p ON p.id = b.program_id JOIN organizations o ON o.id = p.org_id LEFT JOIN branches br ON br.id = b.branch_id WHERE b.id = ?`, req.params.id);
  if (!b || !b.active || b.org_status !== 'active') throw notFound('This batch is not taking enrolments.');
  res.json({ ...b, seats_left: Math.max(0, b.capacity - b.enrolled) });
}));

// ---------- Public: enquiries (free trial, contact, list your academy) ----------
const recent = new Map(); // simple flood guard: 5 enquiries per IP per 10 minutes
function rateLimit(ip) {
  const now = Date.now();
  const list = (recent.get(ip) || []).filter((t) => now - t < 600000);
  if (list.length >= 5) throw bad('Too many messages from this connection. Please try again in a few minutes.');
  list.push(now); recent.set(ip, list);
}
function createEnquiry(req, b) {
  const kind = ['contact', 'trial', 'listing', 'support'].includes(b.kind) ? b.kind : 'contact';
  const errors = {};
  if (!String(b.name || '').trim()) errors.name = 'Enter your name.';
  if (!validEmail(b.email) && !String(b.phone || '').trim()) errors.email = 'Enter an email or a phone number so we can reply.';
  if (b.email && !validEmail(b.email)) errors.email = 'This email address does not look right.';
  if (kind !== 'trial' && String(b.message || '').trim().length < 5) errors.message = 'Write a short message.';
  if (Object.keys(errors).length) { const e = bad('Please check the highlighted fields.'); e.fields = errors; throw e; }
  if (b.website_url) return null; // honeypot field: bots fill it, people never see it
  rateLimit(req.ip || 'x');
  const orgId = nz(b.org_id) && get(`SELECT id FROM organizations WHERE id = ?`, b.org_id) ? Number(b.org_id) : null;
  const progId = nz(b.program_id) && get('SELECT id FROM programs WHERE id = ?', b.program_id) ? Number(b.program_id) : null;
  const id = Number(run('INSERT INTO enquiries (kind, name, email, phone, org_id, program_id, message) VALUES (?,?,?,?,?,?,?)',
    kind, String(b.name).trim().slice(0, 120), nz(String(b.email || '').trim()), nz(String(b.phone || '').trim().slice(0, 30)),
    orgId, progId, nz(String(b.message || '').trim().slice(0, 3000))).lastInsertRowid);
  const org = orgId && get('SELECT name, email FROM organizations WHERE id = ?', orgId);
  const prog = progId && get('SELECT name FROM programs WHERE id = ?', progId);
  const label = { contact: 'New message', trial: 'Free trial request', listing: 'Academy listing request', support: 'Support request' }[kind];
  const html = `<p><b>${esc(b.name)}</b> · ${esc(b.email || '')} · ${esc(b.phone || '')}</p>
    ${org ? `<p>Academy: ${esc(org.name)}${prog ? ` · Programme: ${esc(prog.name)}` : ''}</p>` : ''}<p>${esc(b.message || '').replace(/\n/g, '<br>')}</p>`;
  const { setting } = require('../core');
  sendMail({ to: (org && org.email) || setting('support_email'), subject: `${label} · Swim Guru`, html, replyTo: b.email || undefined });
  if (validEmail(b.email)) sendMail({ to: b.email, subject: 'We have your message', html: `<p>Hi ${esc(String(b.name).split(' ')[0])},</p><p>Thanks for writing to ${esc(org ? org.name : 'Swim Guru')}. We reply within one working day.</p>` });
  return id;
}
r.post('/enquiries', h((req, res) => {
  try { res.json({ ok: true, id: createEnquiry(req, req.body || {}) }); }
  catch (e) { if (e.fields) return res.status(400).json({ error: e.message, fields: e.fields }); throw e; }
}));
r.get('/enquiries', requireRole('admin', 'academy'), h((req, res) => {
  const scope = req.user.role === 'academy' ? 'WHERE e.org_id = ?' : '';
  res.json(all(`SELECT e.*, o.name AS org_name, p.name AS program_name FROM enquiries e
    LEFT JOIN organizations o ON o.id = e.org_id LEFT JOIN programs p ON p.id = e.program_id ${scope} ORDER BY e.id DESC LIMIT 500`,
  ...(scope ? [req.user.org_id ?? -1] : [])));
}));
r.put('/enquiries/:id', requireRole('admin', 'academy'), h((req, res) => {
  const e = get('SELECT * FROM enquiries WHERE id = ?', req.params.id);
  if (!e) throw notFound();
  if (req.user.role === 'academy' && e.org_id !== req.user.org_id) throw forbidden();
  if (!['new', 'contacted', 'closed'].includes(req.body?.status)) throw bad('Unknown status.');
  run('UPDATE enquiries SET status = ? WHERE id = ?', req.body.status, e.id);
  audit(req, 'enquiry.status', 'enquiry', e.id, req.body.status);
  res.json({ ok: true });
}));

// ---------- Organizations (Super Admin) ----------
r.get('/organizations', requireRole('admin'), h((req, res) => {
  res.json(all(`SELECT o.*, (SELECT COUNT(*) FROM branches b WHERE b.org_id = o.id) AS branches,
      (SELECT COUNT(*) FROM programs p WHERE p.org_id = o.id) AS programs,
      (SELECT COUNT(DISTINCT m.swimmer_id) FROM memberships m JOIN batches b ON b.id = m.batch_id JOIN programs p ON p.id = b.program_id WHERE p.org_id = o.id AND m.status = 'active') AS students,
      (SELECT email FROM users u WHERE u.org_id = o.id AND u.role = 'academy' LIMIT 1) AS admin_email
    FROM organizations o ORDER BY o.status = 'pending' DESC, o.name`));
}));
function orgFields(b, o = {}) {
  return {
    name: String(b.name ?? o.name ?? '').trim(), kind: ['academy', 'club', 'school', 'federation'].includes(b.kind) ? b.kind : (o.kind || 'academy'),
    tagline: nz(b.tagline ?? o.tagline), about: nz(b.about ?? o.about), city: nz(b.city ?? o.city), email: nz(b.email ?? o.email),
    phone: nz(b.phone ?? o.phone), website: nz(b.website ?? o.website), founded: int(b.founded ?? o.founded),
    cover_url: nz(b.cover_url ?? o.cover_url), logo_url: nz(b.logo_url ?? o.logo_url),
  };
}
r.post('/organizations', requireRole('admin'), h((req, res) => {
  const b = req.body || {};
  const f = orgFields(b);
  if (!f.name) throw bad('Academy name is required.');
  if (b.admin_email && (!validEmail(b.admin_email) || String(b.admin_password || '').length < 8)) throw bad('Academy admin login needs a valid email and a password of at least 8 characters.');
  if (b.admin_email && get('SELECT id FROM users WHERE email = ?', b.admin_email.trim())) throw bad('That admin email already has a login.');
  const id = tx(() => {
    const oid = Number(run(`INSERT INTO organizations (name, slug, kind, tagline, about, city, email, phone, website, founded, cover_url, logo_url, status, featured)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, f.name, uniqueSlug('organizations', f.name), f.kind, f.tagline, f.about, f.city, f.email, f.phone, f.website, f.founded,
    f.cover_url, f.logo_url, b.status === 'pending' ? 'pending' : 'active', bool(b.featured)).lastInsertRowid);
    if (b.admin_email) run(`INSERT INTO users (name, email, password_hash, role, org_id) VALUES (?,?,?, 'academy', ?)`,
      String(b.admin_name || `${f.name} Admin`).trim(), b.admin_email.trim(), hashPassword(String(b.admin_password)), oid);
    return oid;
  });
  audit(req, 'organization.create', 'organization', id, f.name);
  res.json({ id });
}));
r.put('/organizations/:id', requireAuth, h((req, res) => {
  const o = get('SELECT * FROM organizations WHERE id = ?', req.params.id);
  if (!o) throw notFound();
  assertOrg(req, o.id);
  const b = req.body || {};
  const f = orgFields(b, o);
  if (!f.name) throw bad('Academy name is required.');
  const status = req.user.role === 'admin' && ['pending', 'active', 'suspended'].includes(b.status) ? b.status : o.status;
  const featured = req.user.role === 'admin' && b.featured !== undefined ? bool(b.featured) : o.featured;
  run(`UPDATE organizations SET name=?, kind=?, tagline=?, about=?, city=?, email=?, phone=?, website=?, founded=?, cover_url=?, logo_url=?, status=?, featured=? WHERE id=?`,
    f.name, f.kind, f.tagline, f.about, f.city, f.email, f.phone, f.website, f.founded, f.cover_url, f.logo_url, status, featured, o.id);
  audit(req, 'organization.update', 'organization', o.id, { status });
  res.json({ ok: true });
}));
r.delete('/organizations/:id', requireRole('admin'), h((req, res) => {
  const o = get('SELECT * FROM organizations WHERE id = ?', req.params.id);
  if (!o) throw notFound();
  run('DELETE FROM organizations WHERE id = ?', o.id);
  audit(req, 'organization.delete', 'organization', o.id, o.name);
  res.json({ ok: true });
}));

// ---------- My academy (Academy Admin; Super Admin passes ?org=) ----------
function myOrgId(req) {
  if (req.user.role === 'academy') { if (!req.user.org_id) throw forbidden('Your login is not linked to an academy.'); return req.user.org_id; }
  if (req.user.role === 'admin') { const id = Number(req.query.org || req.body?.org_id); if (!id) throw bad('Choose an academy.'); return id; }
  if (req.user.role === 'coach' && req.user.org_id) return req.user.org_id;
  throw forbidden();
}
r.get('/org', requireRole('admin', 'academy', 'coach'), h((req, res) => {
  const id = myOrgId(req);
  const o = academyDetail(id);
  if (!o) throw notFound('Academy not found.');
  o.branches = all('SELECT * FROM branches WHERE org_id = ? ORDER BY active DESC, name', id);
  o.programs = all('SELECT * FROM programs WHERE org_id = ? ORDER BY active DESC, name', id);
  o.batches = all(`SELECT b.*, p.name AS program_name, br.name AS branch_name, u.name AS coach_name,
      (SELECT COUNT(*) FROM memberships m WHERE m.batch_id = b.id AND m.status = 'active') AS enrolled
    FROM batches b JOIN programs p ON p.id = b.program_id LEFT JOIN branches br ON br.id = b.branch_id LEFT JOIN users u ON u.id = b.coach_id
    WHERE p.org_id = ? ${req.user.role === 'coach' ? 'AND b.coach_id = ' + Number(req.user.id) : ''} ORDER BY b.active DESC, b.start_time`, id);
  o.coaches = all(`SELECT id, name, email, phone FROM users WHERE role = 'coach' AND org_id = ? ORDER BY name`, id);
  const m = get(`SELECT COUNT(DISTINCT m.swimmer_id) AS students,
      SUM(CASE WHEN m.status = 'pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN m.status = 'active' AND m.end_date IS NOT NULL AND m.end_date <= date('now', '+7 day') THEN 1 ELSE 0 END) AS renewals_due,
      SUM(CASE WHEN m.paid = 1 AND substr(m.created_at,1,7) = strftime('%Y-%m','now') THEN m.amount ELSE 0 END) AS collected_month,
      SUM(CASE WHEN m.paid = 0 AND m.status IN ('active','pending') THEN m.amount ELSE 0 END) AS outstanding
    FROM memberships m JOIN batches b ON b.id = m.batch_id JOIN programs p ON p.id = b.program_id WHERE p.org_id = ?`, id);
  if (req.user.role === 'coach') return res.json({ ...o, stats: null });
  o.stats = { ...m, enquiries_new: get(`SELECT COUNT(*) AS n FROM enquiries WHERE org_id = ? AND status = 'new'`, id).n };
  res.json(o);
}));

// Branches / pools
function branchFields(b) {
  if (!String(b.name || '').trim()) throw bad('Pool name is required.');
  return [String(b.name).trim(), nz(b.area), nz(b.city), nz(b.address), Number(b.pool_length) || 25, int(b.lanes, 6), bool(b.indoor), bool(b.heated),
    nz(b.facilities), nz(b.hours), nz(b.phone), nz(b.image_url), b.active === undefined ? 1 : bool(b.active)];
}
r.post('/orgs/:id/branches', requireAuth, h((req, res) => {
  assertOrg(req, req.params.id);
  const id = Number(run(`INSERT INTO branches (name, area, city, address, pool_length, lanes, indoor, heated, facilities, hours, phone, image_url, active, org_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, ...branchFields(req.body || {}), req.params.id).lastInsertRowid);
  audit(req, 'branch.create', 'branch', id);
  res.json({ id });
}));
r.put('/branches/:id', requireAuth, h((req, res) => {
  const b = get('SELECT * FROM branches WHERE id = ?', req.params.id);
  if (!b) throw notFound();
  assertOrg(req, b.org_id);
  run(`UPDATE branches SET name=?, area=?, city=?, address=?, pool_length=?, lanes=?, indoor=?, heated=?, facilities=?, hours=?, phone=?, image_url=?, active=? WHERE id=?`,
    ...branchFields({ ...b, ...req.body }), b.id);
  audit(req, 'branch.update', 'branch', b.id);
  res.json({ ok: true });
}));
r.delete('/branches/:id', requireAuth, h((req, res) => {
  const b = get('SELECT * FROM branches WHERE id = ?', req.params.id);
  if (!b) throw notFound();
  assertOrg(req, b.org_id);
  run('DELETE FROM branches WHERE id = ?', b.id);
  audit(req, 'branch.delete', 'branch', b.id, b.name);
  res.json({ ok: true });
}));

// Programmes
function programFields(b) {
  if (!String(b.name || '').trim()) throw bad('Programme name is required.');
  if (!LEVELS.includes(b.level)) throw bad('Choose a level.');
  if (!PERIODS.includes(b.fee_period)) throw bad('Choose how often the fee is charged.');
  return [String(b.name).trim(), b.level, int(b.age_min), int(b.age_max), nz(b.description), int(b.sessions_per_week, 3), int(b.session_minutes, 45),
    Math.max(0, int(b.fee, 0)), b.fee_period, b.active === undefined ? 1 : bool(b.active)];
}
r.post('/orgs/:id/programs', requireAuth, h((req, res) => {
  assertOrg(req, req.params.id);
  const id = Number(run(`INSERT INTO programs (name, level, age_min, age_max, description, sessions_per_week, session_minutes, fee, fee_period, active, org_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, ...programFields(req.body || {}), req.params.id).lastInsertRowid);
  audit(req, 'program.create', 'program', id);
  res.json({ id });
}));
r.put('/programs/:id', requireAuth, h((req, res) => {
  const p = get('SELECT * FROM programs WHERE id = ?', req.params.id);
  if (!p) throw notFound();
  assertOrg(req, p.org_id);
  run(`UPDATE programs SET name=?, level=?, age_min=?, age_max=?, description=?, sessions_per_week=?, session_minutes=?, fee=?, fee_period=?, active=? WHERE id=?`,
    ...programFields({ ...p, ...req.body }), p.id);
  audit(req, 'program.update', 'program', p.id);
  res.json({ ok: true });
}));
r.delete('/programs/:id', requireAuth, h((req, res) => {
  const p = get('SELECT * FROM programs WHERE id = ?', req.params.id);
  if (!p) throw notFound();
  assertOrg(req, p.org_id);
  if (get(`SELECT m.id FROM memberships m JOIN batches b ON b.id = m.batch_id WHERE b.program_id = ? AND m.status = 'active' LIMIT 1`, p.id))
    throw bad('This programme has active members. Mark it inactive instead.');
  run('DELETE FROM programs WHERE id = ?', p.id);
  audit(req, 'program.delete', 'program', p.id, p.name);
  res.json({ ok: true });
}));

// Batches (a programme at a pool, on set days and times, with a coach)
function batchFields(b, orgId) {
  if (!String(b.name || '').trim()) throw bad('Batch name is required.');
  if (orgOfProgram(b.program_id) !== Number(orgId)) throw bad('Choose a programme of this academy.');
  if (nz(b.branch_id) && get('SELECT org_id FROM branches WHERE id = ?', b.branch_id)?.org_id !== Number(orgId)) throw bad('Choose a pool of this academy.');
  if (nz(b.coach_id) && !get(`SELECT id FROM users WHERE id = ? AND role = 'coach' AND org_id = ?`, b.coach_id, orgId)) throw bad('Choose a coach of this academy.');
  const days = Array.isArray(b.days) ? b.days.join(',') : String(b.days || '');
  if (!days) throw bad('Pick at least one training day.');
  return [Number(b.program_id), nz(b.branch_id), nz(b.coach_id), String(b.name).trim(), days, nz(b.start_time), nz(b.end_time), int(b.capacity, 12), b.active === undefined ? 1 : bool(b.active)];
}
r.post('/orgs/:id/batches', requireAuth, h((req, res) => {
  assertOrg(req, req.params.id);
  const id = Number(run(`INSERT INTO batches (program_id, branch_id, coach_id, name, days, start_time, end_time, capacity, active) VALUES (?,?,?,?,?,?,?,?,?)`,
    ...batchFields(req.body || {}, req.params.id)).lastInsertRowid);
  audit(req, 'batch.create', 'batch', id);
  res.json({ id });
}));
r.put('/batches/:id', requireAuth, h((req, res) => {
  const b = get('SELECT * FROM batches WHERE id = ?', req.params.id);
  if (!b) throw notFound();
  const orgId = orgOfBatch(b.id);
  assertOrg(req, orgId);
  run(`UPDATE batches SET program_id=?, branch_id=?, coach_id=?, name=?, days=?, start_time=?, end_time=?, capacity=?, active=? WHERE id=?`,
    ...batchFields({ ...b, ...req.body }, orgId), b.id);
  audit(req, 'batch.update', 'batch', b.id);
  res.json({ ok: true });
}));
r.delete('/batches/:id', requireAuth, h((req, res) => {
  const b = get('SELECT * FROM batches WHERE id = ?', req.params.id);
  if (!b) throw notFound();
  assertOrg(req, orgOfBatch(b.id));
  if (get(`SELECT id FROM memberships WHERE batch_id = ? AND status = 'active' LIMIT 1`, b.id)) throw bad('This batch has active members. Move them or mark the batch inactive.');
  run('DELETE FROM batches WHERE id = ?', b.id);
  audit(req, 'batch.delete', 'batch', b.id, b.name);
  res.json({ ok: true });
}));

// Coaches of an academy (logins with role coach, linked to the academy)
r.post('/orgs/:id/coaches', requireAuth, h((req, res) => {
  assertOrg(req, req.params.id);
  const b = req.body || {};
  if (!String(b.name || '').trim() || !validEmail(b.email) || String(b.password || '').length < 8)
    throw bad('Coach name, a valid email and a password of at least 8 characters are required.');
  if (get('SELECT id FROM users WHERE email = ?', b.email.trim())) throw bad('That email already has a login.');
  const id = Number(run(`INSERT INTO users (name, email, password_hash, role, org_id, phone) VALUES (?,?,?, 'coach', ?, ?)`,
    b.name.trim(), b.email.trim(), hashPassword(String(b.password)), req.params.id, nz(b.phone)).lastInsertRowid);
  audit(req, 'coach.create', 'user', id, b.email);
  res.json({ id });
}));
r.delete('/orgs/:id/coaches/:uid', requireAuth, h((req, res) => {
  assertOrg(req, req.params.id);
  const u = get(`SELECT * FROM users WHERE id = ? AND role = 'coach' AND org_id = ?`, req.params.uid, req.params.id);
  if (!u) throw notFound();
  run('UPDATE batches SET coach_id = NULL WHERE coach_id = ?', u.id);
  run('DELETE FROM users WHERE id = ?', u.id);
  audit(req, 'coach.delete', 'user', u.id, u.email);
  res.json({ ok: true });
}));

// ---------- Students & memberships ----------
// Students of an academy = swimmers with a membership in one of its batches.
r.get('/org/students', requireRole('admin', 'academy', 'coach'), h((req, res) => {
  const orgId = myOrgId(req);
  const coachOnly = req.user.role === 'coach' ? 'AND b.coach_id = ' + Number(req.user.id) : '';
  const rows = all(`SELECT s.id, s.first_name, s.last_name, s.dob, s.gender, s.phone, s.medical_notes, pu.name AS parent_name, pu.email AS parent_email,
      m.id AS membership_id, m.status AS m_status, m.start_date, m.end_date, m.amount, m.paid, b.id AS batch_id, b.name AS batch_name, p.name AS program_name
    FROM memberships m JOIN swimmers s ON s.id = m.swimmer_id JOIN batches b ON b.id = m.batch_id JOIN programs p ON p.id = b.program_id
    LEFT JOIN users pu ON pu.id = s.parent_user_id
    WHERE p.org_id = ? ${coachOnly} ORDER BY m.status = 'pending' DESC, s.first_name, s.last_name`, orgId);
  res.json(rows.map((x) => ({ ...x, age: ageOn(x.dob) })));
}));

function membershipEnd(start, period) {
  const n = PERIOD_MONTHS[period];
  return n ? addMonths(start, n) : null;
}
// Academy adds a student: creates the swimmer (and a parent login when an email is given) and enrols them in a batch.
r.post('/org/students', requireRole('admin', 'academy'), h((req, res) => {
  const orgId = myOrgId(req);
  const b = req.body || {};
  if (!b.first_name || !b.last_name || !b.dob || !['M', 'F'].includes(b.gender)) throw bad('First name, last name, date of birth and gender are required.');
  const batch = get(`SELECT b.*, p.fee, p.fee_period, p.org_id FROM batches b JOIN programs p ON p.id = b.program_id WHERE b.id = ?`, b.batch_id);
  if (!batch || batch.org_id !== Number(orgId)) throw bad('Choose a batch of this academy.');
  if (b.parent_email && !validEmail(b.parent_email)) throw bad('Parent email does not look right.');
  let tempPassword = null;
  const out = tx(() => {
    let parentId = null;
    if (b.parent_email) {
      const ex = get('SELECT id, role FROM users WHERE email = ?', b.parent_email.trim());
      if (ex) parentId = ex.id;
      else {
        tempPassword = require('crypto').randomBytes(5).toString('hex');
        parentId = Number(run(`INSERT INTO users (name, email, password_hash, role, phone) VALUES (?,?,?, 'parent', ?)`,
          String(b.parent_name || 'Parent').trim(), b.parent_email.trim(), hashPassword(tempPassword), nz(b.phone)).lastInsertRowid);
      }
    }
    const sid = Number(run(`INSERT INTO swimmers (first_name, last_name, dob, gender, parent_user_id, phone, medical_notes, status) VALUES (?,?,?,?,?,?,?, 'active')`,
      b.first_name.trim(), b.last_name.trim(), b.dob, b.gender, parentId, nz(b.phone), nz(b.medical_notes)).lastInsertRowid);
    const start = b.start_date || today();
    const mid = Number(run(`INSERT INTO memberships (swimmer_id, batch_id, start_date, end_date, amount, status, paid, pay_method, created_by) VALUES (?,?,?,?,?, 'active', ?, ?, ?)`,
      sid, batch.id, start, membershipEnd(start, batch.fee_period), batch.fee, bool(b.paid), b.paid ? (b.pay_method || 'cash') : null, req.user.id).lastInsertRowid);
    return { swimmer_id: sid, membership_id: mid };
  });
  audit(req, 'student.create', 'swimmer', out.swimmer_id, `${b.first_name} ${b.last_name}`);
  res.json({ ...out, parent_login: tempPassword ? { email: b.parent_email.trim(), temporary_password: tempPassword } : null });
}));

// Memberships visible to the logged-in user.
r.get('/memberships', requireAuth, h((req, res) => {
  const u = req.user;
  const base = `SELECT m.*, s.first_name, s.last_name, b.name AS batch_name, b.days, b.start_time, b.end_time, p.name AS program_name, p.fee_period,
      o.name AS org_name, o.slug AS org_slug, br.name AS branch_name, br.area
    FROM memberships m JOIN swimmers s ON s.id = m.swimmer_id JOIN batches b ON b.id = m.batch_id JOIN programs p ON p.id = b.program_id
    JOIN organizations o ON o.id = p.org_id LEFT JOIN branches br ON br.id = b.branch_id`;
  if (u.role === 'admin') return res.json(all(`${base} ORDER BY m.id DESC LIMIT 1000`));
  if (u.role === 'academy') return res.json(all(`${base} WHERE p.org_id = ? ORDER BY m.id DESC`, u.org_id ?? -1));
  if (u.role === 'coach') return res.json(all(`${base} WHERE b.coach_id = ? ORDER BY m.id DESC`, u.id));
  res.json(all(`${base} WHERE s.user_id = ? OR s.parent_user_id = ? ORDER BY m.id DESC`, u.id, u.id));
}));

// A parent or swimmer asks to join a batch (status pending until the academy confirms or payment arrives).
r.post('/memberships', requireAuth, h((req, res) => {
  const u = req.user;
  const b = req.body || {};
  const s = get('SELECT * FROM swimmers WHERE id = ?', b.swimmer_id);
  if (!s) throw bad('Choose a swimmer.');
  const own = s.user_id === u.id || s.parent_user_id === u.id;
  const batch = get(`SELECT b.*, p.fee, p.fee_period, p.org_id, p.age_min, p.age_max, p.name AS program_name,
      (SELECT COUNT(*) FROM memberships m WHERE m.batch_id = b.id AND m.status IN ('active','pending')) AS enrolled
    FROM batches b JOIN programs p ON p.id = b.program_id WHERE b.id = ? AND b.active = 1`, b.batch_id);
  if (!batch) throw bad('Choose a batch.');
  if (!own && !canManageOrg(u, batch.org_id)) throw forbidden();
  if (batch.enrolled >= batch.capacity) throw bad('This batch is full. Choose another time.');
  const age = ageOn(s.dob);
  if ((batch.age_min != null && age < batch.age_min) || (batch.age_max != null && age > batch.age_max))
    throw bad(`${batch.program_name} is for ages ${batch.age_min ?? 0}–${batch.age_max ?? '99'}. ${s.first_name} is ${age}.`);
  if (get(`SELECT id FROM memberships WHERE swimmer_id = ? AND batch_id = ? AND status IN ('active','pending')`, s.id, batch.id)) throw bad(`${s.first_name} is already in this batch.`);
  const start = b.start_date && b.start_date >= today() ? b.start_date : today();
  const staff = canManageOrg(u, batch.org_id);
  const id = Number(run(`INSERT INTO memberships (swimmer_id, batch_id, start_date, end_date, amount, status, paid, pay_method, created_by) VALUES (?,?,?,?,?,?,?,?,?)`,
    s.id, batch.id, start, membershipEnd(start, batch.fee_period), batch.fee, staff ? 'active' : 'pending', staff ? bool(b.paid) : 0,
    b.pay_method === 'razorpay' ? 'razorpay' : (staff && b.paid ? (b.pay_method || 'cash') : 'at_academy'), u.id).lastInsertRowid);
  audit(req, 'membership.create', 'membership', id);
  const org = get('SELECT name, email FROM organizations WHERE id = ?', batch.org_id);
  if (!staff) sendMail({ to: org.email, subject: 'New enrolment request', html: `<p>${esc(s.first_name)} ${esc(s.last_name)} asked to join <b>${esc(batch.program_name)} · ${esc(batch.name)}</b> from ${esc(start)}. Confirm it in the academy portal.</p>` });
  res.json({ id, amount: batch.fee });
}));

r.put('/memberships/:id', requireAuth, h((req, res) => {
  const m = get('SELECT m.*, p.org_id, p.fee_period FROM memberships m JOIN batches b ON b.id = m.batch_id JOIN programs p ON p.id = b.program_id WHERE m.id = ?', req.params.id);
  if (!m) throw notFound();
  const b = req.body || {};
  const staff = canManageOrg(req.user, m.org_id);
  const s = get('SELECT user_id, parent_user_id FROM swimmers WHERE id = ?', m.swimmer_id);
  const own = s && (s.user_id === req.user.id || s.parent_user_id === req.user.id);
  if (!staff) {
    // Families may only cancel their own pending request.
    if (!own || b.status !== 'cancelled' || m.status !== 'pending') throw forbidden();
    run(`UPDATE memberships SET status = 'cancelled' WHERE id = ?`, m.id);
    return res.json({ ok: true });
  }
  if (b.action === 'renew') {
    // Renewal starts the day after the current period ends (or today, if it has already lapsed).
    const start = m.end_date && m.end_date >= today() ? nextDay(m.end_date) : today();
    const id = Number(run(`INSERT INTO memberships (swimmer_id, batch_id, start_date, end_date, amount, status, paid, pay_method, created_by) VALUES (?,?,?,?,?, 'active', ?, ?, ?)`,
      m.swimmer_id, m.batch_id, start, membershipEnd(start, m.fee_period), int(b.amount, m.amount), bool(b.paid), b.paid ? (b.pay_method || 'cash') : null, req.user.id).lastInsertRowid);
    if (m.status === 'active' && m.end_date && m.end_date < today()) run(`UPDATE memberships SET status = 'expired' WHERE id = ?`, m.id);
    audit(req, 'membership.renew', 'membership', id);
    return res.json({ id });
  }
  const status = ['pending', 'active', 'expired', 'cancelled'].includes(b.status) ? b.status : m.status;
  const paid = b.paid === undefined ? m.paid : bool(b.paid);
  run('UPDATE memberships SET status = ?, paid = ?, pay_method = ?, end_date = ?, amount = ? WHERE id = ?',
    status, paid, paid ? (b.pay_method || m.pay_method || 'cash') : m.pay_method, b.end_date === undefined ? m.end_date : nz(b.end_date), int(b.amount, m.amount), m.id);
  audit(req, 'membership.update', 'membership', m.id, { status, paid });
  res.json({ ok: true });
}));

// Fee records for an academy (memberships with payment state), with totals.
r.get('/org/fees', requireRole('admin', 'academy'), h((req, res) => {
  const orgId = myOrgId(req);
  const from = req.query.from || '0000-01-01', to = req.query.to || '9999-12-31';
  const rows = all(`SELECT m.id, m.start_date, m.end_date, m.amount, m.paid, m.pay_method, m.status, s.first_name, s.last_name, b.name AS batch_name, p.name AS program_name
    FROM memberships m JOIN swimmers s ON s.id = m.swimmer_id JOIN batches b ON b.id = m.batch_id JOIN programs p ON p.id = b.program_id
    WHERE p.org_id = ? AND m.status != 'cancelled' AND m.start_date BETWEEN ? AND ? ORDER BY m.start_date DESC`, orgId, from, to);
  const sum = (f) => rows.filter(f).reduce((a, x) => a + x.amount, 0);
  res.json({ rows, totals: { billed: sum(() => true), collected: sum((x) => x.paid), outstanding: sum((x) => !x.paid) } });
}));

// ---------- Attendance ----------
function canMarkBatch(user, batch) {
  if (canManageOrg(user, orgOfBatch(batch.id))) return true;
  return user.role === 'coach' && batch.coach_id === user.id;
}
r.get('/batches/:id/attendance', requireAuth, h((req, res) => {
  const batch = get('SELECT * FROM batches WHERE id = ?', req.params.id);
  if (!batch) throw notFound();
  if (!canMarkBatch(req.user, batch)) throw forbidden();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : today();
  const roster = all(`SELECT s.id, s.first_name, s.last_name, s.dob, a.status
    FROM memberships m JOIN swimmers s ON s.id = m.swimmer_id LEFT JOIN attendance a ON a.swimmer_id = s.id AND a.batch_id = m.batch_id AND a.date = ?
    WHERE m.batch_id = ? AND m.status = 'active' AND m.start_date <= ? AND (m.end_date IS NULL OR m.end_date >= ?) ORDER BY s.first_name`, date, batch.id, date, date);
  const history = all(`SELECT date, SUM(status = 'P') AS present, COUNT(*) AS marked FROM attendance WHERE batch_id = ? GROUP BY date ORDER BY date DESC LIMIT 12`, batch.id);
  res.json({ batch, date, roster, history });
}));
r.put('/batches/:id/attendance', requireAuth, h((req, res) => {
  const batch = get('SELECT * FROM batches WHERE id = ?', req.params.id);
  if (!batch) throw notFound();
  if (!canMarkBatch(req.user, batch)) throw forbidden();
  const { date, marks } = req.body || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw bad('Pick a date.');
  if (date > today()) throw bad('Attendance cannot be marked for a future date.');
  tx(() => {
    for (const [sid, st] of Object.entries(marks || {})) {
      if (!['P', 'A', 'L'].includes(st)) continue;
      run(`INSERT INTO attendance (batch_id, swimmer_id, date, status, marked_by) VALUES (?,?,?,?,?)
           ON CONFLICT (batch_id, swimmer_id, date) DO UPDATE SET status = excluded.status, marked_by = excluded.marked_by`, batch.id, Number(sid), date, st, req.user.id);
    }
  });
  audit(req, 'attendance.mark', 'batch', batch.id, date);
  res.json({ ok: true });
}));
// A swimmer's own attendance (parent, swimmer, or staff).
r.get('/swimmers/:id/attendance', requireAuth, h((req, res) => {
  const s = get('SELECT * FROM swimmers WHERE id = ?', req.params.id);
  if (!s) throw notFound();
  const own = s.user_id === req.user.id || s.parent_user_id === req.user.id;
  const staff = ['admin', 'operator'].includes(req.user.role) || (['academy', 'coach'].includes(req.user.role)
    && get(`SELECT 1 FROM memberships m JOIN batches b ON b.id = m.batch_id JOIN programs p ON p.id = b.program_id WHERE m.swimmer_id = ? AND p.org_id = ?`, s.id, req.user.org_id ?? -1));
  if (!own && !staff) throw forbidden();
  const rows = all(`SELECT a.date, a.status, b.name AS batch_name FROM attendance a JOIN batches b ON b.id = a.batch_id WHERE a.swimmer_id = ? ORDER BY a.date DESC LIMIT 120`, s.id);
  const p = rows.filter((x) => x.status === 'P').length;
  res.json({ rows, rate: rows.length ? Math.round((p * 100) / rows.length) : null });
}));

module.exports = r;
module.exports.listAcademies = listAcademies;
module.exports.academyDetail = academyDetail;
module.exports.createEnquiry = createEnquiry;
module.exports.LEVELS = LEVELS;
module.exports.inr = inr;
