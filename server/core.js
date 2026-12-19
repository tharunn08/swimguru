// Shared helpers: password hashing, sessions, role guards, time formatting, live-update hub.
const crypto = require('crypto');
const { get, run } = require('./db');

const SESSION_DAYS = 14;
const COOKIE = 'sm_session';

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  const known = Buffer.from(hash, 'hex');
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_DAYS * 864e5;
  run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)', token, userId, expires);
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_DAYS * 864e5,
  });
}
function destroySession(req, res) {
  const t = readCookie(req);
  if (t) run('DELETE FROM sessions WHERE token = ?', t);
  res.clearCookie(COOKIE);
}
function readCookie(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}

// Attaches req.user when a valid session cookie is present.
function sessionMiddleware(req, _res, next) {
  const t = readCookie(req);
  if (t) {
    const row = get(`SELECT u.id, u.name, u.email, u.role, u.team_id, u.org_id, s.expires_at
                     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`, t);
    if (row && row.expires_at > Date.now()) {
      req.user = { id: row.id, name: row.name, email: row.email, role: row.role, team_id: row.team_id, org_id: row.org_id };
    } else if (row) run('DELETE FROM sessions WHERE token = ?', t);
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  next();
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please log in.' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'You do not have access to this.' });
    next();
  };
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => new HttpError(400, msg);
const notFound = (msg = 'Not found') => new HttpError(404, msg);
const forbidden = (msg = 'You do not have access to this.') => new HttpError(403, msg);

// Wrap async/sync handlers so thrown errors become JSON responses.
const h = (fn) => (req, res, next) => {
  try {
    const out = fn(req, res, next);
    if (out && typeof out.then === 'function') out.catch(next);
  } catch (e) { next(e); }
};

// "1:02.34" | "62.34" | "62" -> 62340 ms. Empty -> null.
function parseTime(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Math.round(v);
  // Also accept mm:ss:hh (colon before hundredths).
  const s = String(v).trim().replace(/^(\d+):(\d{1,2}):(\d{1,2})$/, '$1:$2.$3');
  const m = s.match(/^(?:(\d+):)?(\d{1,2}(?:\.\d{1,3})?|\d+(?:\.\d{1,3})?)$/);
  if (!m) throw bad(`"${s}" is not a valid time. Use mm:ss.hh, for example 01:05.32`);
  const min = m[1] ? parseInt(m[1], 10) : 0;
  return Math.round((min * 60 + parseFloat(m[2])) * 1000);
}
// Swim times are always shown as mm:ss.hh, e.g. 00:34.56 or 01:05.32.
function formatTime(ms) {
  if (ms === null || ms === undefined) return '';
  const totalCs = Math.round(ms / 10);
  const min = Math.floor(totalCs / 6000);
  const sec = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}
function ageOn(dob, refDate) {
  const d = new Date(dob + 'T00:00:00Z');
  const r = refDate ? new Date(refDate + 'T00:00:00Z') : new Date();
  let age = r.getUTCFullYear() - d.getUTCFullYear();
  const m = r.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && r.getUTCDate() < d.getUTCDate())) age--;
  return age;
}

// Role groups (see README "Roles"). 'admin' is the Meet Director.
const ROLES = {
  director: ['admin'],
  results: ['admin', 'operator'],                 // entries, heats, final results
  officials: ['admin', 'operator', 'referee', 'clerk', 'timekeeper', 'judge'],
};

const nz = (v) => (v === undefined || v === '' ? null : v);

// Coaches and club admins manage their own club's swimmers, entries and relays.
const isTeamRole = (u) => !!u && (u.role === 'coach' || u.role === 'club');
// A self-registered club must be approved by the Meet Director before its admin can add swimmers or enter events.
function requireActiveClub(user) {
  if (user.role !== 'club') return;
  const t = user.team_id && get('SELECT status FROM teams WHERE id = ?', user.team_id);
  if (!t) throw new HttpError(403, 'Your login is not linked to a club.');
  if (t.status !== 'active') throw new HttpError(403, 'Your club is waiting for approval by the Meet Director.');
}

// --- Live updates (Server-Sent Events) ---
const clients = new Set();
function sseHandler(req, res) {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  const client = { res, competitionId: Number(req.query.competition) || null };
  clients.add(client);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); clients.delete(client); });
}
function broadcast(competitionId, type, data = {}) {
  const msg = `event: ${type}\ndata: ${JSON.stringify({ competitionId, ...data })}\n\n`;
  for (const c of clients) {
    if (!c.competitionId || c.competitionId === Number(competitionId)) c.res.write(msg);
  }
}

// --- Platform helpers ---
// Amounts are stored in whole rupees (integers). Shown as ₹1,499.
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'item';
function uniqueSlug(table, base, exceptId = null) {
  let slug = slugify(base), n = 1;
  while (get(`SELECT id FROM ${table} WHERE slug = ? AND id IS NOT ?`, slug, exceptId)) slug = `${slugify(base)}-${++n}`;
  return slug;
}
// Every change made in a management portal is written to the audit log (Super Admin -> Audit log).
function audit(req, action, entity = null, entityId = null, detail = null) {
  try {
    run('INSERT INTO audit_log (user_id, action, entity, entity_id, detail, ip) VALUES (?,?,?,?,?,?)',
      req?.user?.id ?? null, action, entity, entityId, detail == null ? null : (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 2000), req?.ip ?? null);
  } catch (e) { console.error('audit', e.message); }
}
const SETTING_DEFAULTS = {
  site_name: 'Swim Guru', support_email: 'support@swimguru.in', support_phone: '', city_list: 'Bengaluru,Mysuru,Chennai,Hyderabad',
  shipping_fee: '79', free_shipping_over: '1499', cod_enabled: '1', store_open: '1',
};
function setting(key) {
  const r = get('SELECT value FROM settings WHERE key = ?', key);
  return r ? r.value : (SETTING_DEFAULTS[key] ?? null);
}
function allSettings() {
  const out = { ...SETTING_DEFAULTS };
  for (const r of require('./db').all('SELECT key, value FROM settings')) out[r.key] = r.value;
  return out;
}
const clean = (v) => String(v ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
const env = (k, d = '') => clean(process.env[k]) || d;

module.exports = {
  inr, slugify, uniqueSlug, audit, setting, allSettings, SETTING_DEFAULTS, env,
  hashPassword, verifyPassword, createSession, destroySession, sessionMiddleware,
  requireAuth, requireRole, HttpError, bad, notFound, forbidden, h,
  parseTime, formatTime, ageOn, nz, ROLES, sseHandler, broadcast, isTeamRole, requireActiveClub,
};
