// Module: platform administration (Super Admin dashboard, settings, payments, audit log),
// online payment of membership fees, the Razorpay webhook, and public rankings.
const express = require('express');
const { all, get, run, tx } = require('../db');
const { requireAuth, requireRole, h, bad, notFound, forbidden, audit, allSettings, SETTING_DEFAULTS, formatTime, inr } = require('../core');
const rzp = require('../lib/razorpay');
const { sendMail, esc } = require('../lib/mailer');

const r = express.Router();

// Public configuration the website and portal need (never secrets).
r.get('/public/config', h((req, res) => {
  const s = allSettings();
  res.json({ site_name: s.site_name, support_email: s.support_email, support_phone: s.support_phone, razorpay: rzp.enabled(),
    razorpay_key: rzp.enabled() ? rzp.keyId() : null, cod: s.cod_enabled === '1', store_open: s.store_open === '1',
    shipping_fee: Number(s.shipping_fee), free_shipping_over: Number(s.free_shipping_over) });
}));

// ---------- Super Admin ----------
r.get('/platform/stats', requireRole('admin'), h((req, res) => {
  const one = (sql, ...p) => get(sql, ...p);
  res.json({
    organizations: one(`SELECT COUNT(*) AS total, SUM(status = 'active') AS active, SUM(status = 'pending') AS pending FROM organizations`),
    branches: one('SELECT COUNT(*) AS n FROM branches WHERE active = 1').n,
    swimmers: one(`SELECT COUNT(*) AS n FROM swimmers WHERE status = 'active'`).n,
    coaches: one(`SELECT COUNT(*) AS n FROM users WHERE role = 'coach'`).n,
    memberships: one(`SELECT COUNT(*) AS active, COALESCE(SUM(CASE WHEN paid = 1 THEN amount END),0) AS collected FROM memberships WHERE status = 'active'`),
    competitions: one(`SELECT COUNT(*) AS total, SUM(status IN ('entries_open','running')) AS live FROM competitions`),
    orders: one(`SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN pay_status = 'paid' THEN total END),0) AS revenue, SUM(status IN ('placed','packed')) AS to_ship
                 FROM orders WHERE status NOT IN ('cancelled','pending_payment')`),
    enquiries_new: one(`SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new'`).n,
    users_by_role: all('SELECT role, COUNT(*) AS n FROM users GROUP BY role ORDER BY n DESC'),
    recent_audit: all(`SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 10`),
  });
}));
r.get('/platform/audit', requireRole('admin'), h((req, res) => {
  const q = req.query.q ? `%${req.query.q}%` : null;
  res.json(all(`SELECT a.*, u.name AS user_name, u.email AS user_email FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
    ${q ? 'WHERE a.action LIKE ? OR a.entity LIKE ? OR a.detail LIKE ? OR u.name LIKE ?' : ''} ORDER BY a.id DESC LIMIT 500`, ...(q ? [q, q, q, q] : [])));
}));
r.get('/platform/settings', requireRole('admin'), h((req, res) => res.json({ settings: allSettings(), razorpay: rzp.enabled(),
  smtp: !!process.env.SMTP_HOST, webhook: !!process.env.RAZORPAY_WEBHOOK_SECRET })));
r.put('/platform/settings', requireRole('admin'), h((req, res) => {
  const b = req.body || {};
  tx(() => {
    for (const k of Object.keys(SETTING_DEFAULTS)) {
      if (b[k] === undefined) continue;
      let v = String(b[k]).trim().slice(0, 500);
      if (['shipping_fee', 'free_shipping_over'].includes(k) && !/^\d+$/.test(v)) throw bad('Shipping amounts must be whole rupees.');
      if (['cod_enabled', 'store_open'].includes(k)) v = b[k] === true || b[k] === '1' || b[k] === 'on' ? '1' : '0';
      run('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', k, v);
    }
  });
  audit(req, 'settings.update', 'settings', null, Object.keys(b).join(','));
  res.json({ ok: true });
}));
r.get('/platform/payments', requireRole('admin'), h((req, res) => {
  // Online payments, plus cash/offline fee collections, in one list.
  const online = all(`SELECT p.*, CASE p.purpose WHEN 'order' THEN (SELECT number FROM orders WHERE id = p.ref_id)
      WHEN 'membership' THEN (SELECT s.first_name || ' ' || s.last_name FROM memberships m JOIN swimmers s ON s.id = m.swimmer_id WHERE m.id = p.ref_id) END AS ref_label
    FROM payments p ORDER BY p.id DESC LIMIT 300`);
  const cod = all(`SELECT 'order' AS purpose, id AS ref_id, total AS amount, 'cod' AS method, CASE WHEN pay_status = 'paid' THEN 'paid' ELSE 'created' END AS status,
      created_at, number AS ref_label FROM orders WHERE pay_method = 'cod' AND status != 'cancelled' ORDER BY id DESC LIMIT 300`);
  const fees = all(`SELECT 'membership' AS purpose, m.id AS ref_id, m.amount, COALESCE(m.pay_method,'cash') AS method, 'paid' AS status, m.created_at,
      s.first_name || ' ' || s.last_name AS ref_label FROM memberships m JOIN swimmers s ON s.id = m.swimmer_id
      WHERE m.paid = 1 AND COALESCE(m.pay_method,'') != 'razorpay' ORDER BY m.id DESC LIMIT 300`);
  res.json([...online, ...cod, ...fees].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))));
}));

// ---------- Membership fee online payment ----------
r.post('/payments/membership/:id', requireAuth, h(async (req, res) => {
  const m = get(`SELECT m.*, s.first_name, s.last_name, s.user_id, s.parent_user_id, p.name AS program_name FROM memberships m
    JOIN swimmers s ON s.id = m.swimmer_id JOIN batches b ON b.id = m.batch_id JOIN programs p ON p.id = b.program_id WHERE m.id = ?`, req.params.id);
  if (!m) throw notFound();
  if (m.user_id !== req.user.id && m.parent_user_id !== req.user.id) throw forbidden();
  if (m.paid) throw bad('This fee is already paid.');
  if (!['pending', 'active'].includes(m.status)) throw bad('This membership is not open for payment.');
  if (!m.amount) throw bad('There is no fee to pay for this programme.');
  const g = await rzp.createOrder(m.amount, `MEM-${m.id}`, { membership: String(m.id) });
  run(`INSERT INTO payments (purpose, ref_id, amount, method, status, gateway_order_id, user_id) VALUES ('membership', ?, ?, 'razorpay', 'created', ?, ?)`, m.id, m.amount, g.id, req.user.id);
  const u = get('SELECT name, email, phone FROM users WHERE id = ?', req.user.id);
  res.json({ key: rzp.keyId(), order_id: g.id, amount: g.amount, currency: 'INR', description: `${m.program_name} · ${m.first_name} ${m.last_name}`,
    prefill: { name: u.name, email: u.email, contact: u.phone || '' } });
}));
function markMembershipPaid(payment, paymentId) {
  if (payment.status === 'paid') return;
  tx(() => {
    run(`UPDATE payments SET status = 'paid', gateway_payment_id = ? WHERE id = ?`, paymentId, payment.id);
    run(`UPDATE memberships SET paid = 1, pay_method = 'razorpay', status = CASE WHEN status = 'pending' THEN 'active' ELSE status END WHERE id = ?`, payment.ref_id);
  });
  const m = get(`SELECT m.*, s.first_name, u.email FROM memberships m JOIN swimmers s ON s.id = m.swimmer_id LEFT JOIN users u ON u.id = ? WHERE m.id = ?`, payment.user_id, payment.ref_id);
  if (m?.email) sendMail({ to: m.email, subject: 'Fee received', html: `<p>We received ${inr(m.amount)} for ${esc(m.first_name)}'s membership. See the schedule in your Swim Guru account.</p>` });
}
r.post('/payments/membership/:id/verify', requireAuth, h((req, res) => {
  const b = req.body || {};
  const p = get(`SELECT * FROM payments WHERE purpose = 'membership' AND ref_id = ? AND gateway_order_id = ?`, req.params.id, b.razorpay_order_id);
  if (!p || p.user_id !== req.user.id) throw notFound();
  if (!rzp.verifyPayment(b)) { run(`UPDATE payments SET status = 'failed' WHERE id = ? AND status = 'created'`, p.id); throw bad('We could not confirm this payment.'); }
  markMembershipPaid(p, b.razorpay_payment_id);
  res.json({ ok: true });
}));

// Razorpay webhook (Dashboard -> Webhooks -> https://swimguru.in/api/payments/webhook, event payment.captured).
// It confirms payments even when the customer closes the browser before returning to the site.
function webhook(req, res) {
  const raw = req.body instanceof Buffer ? req.body : Buffer.from('');
  if (!rzp.verifyWebhook(raw, req.headers['x-razorpay-signature'])) return res.status(400).json({ error: 'Bad signature' });
  let evt;
  try { evt = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).json({ error: 'Bad JSON' }); }
  const pay = evt?.payload?.payment?.entity;
  if (evt.event === 'payment.captured' || evt.event === 'order.paid') {
    const orderId = pay?.order_id || evt?.payload?.order?.entity?.id;
    const p = orderId && get('SELECT * FROM payments WHERE gateway_order_id = ?', orderId);
    if (p && p.purpose === 'membership') markMembershipPaid(p, pay?.id);
    if (p && p.purpose === 'order') {
      const o = get('SELECT * FROM orders WHERE id = ?', p.ref_id);
      if (o && o.status !== 'cancelled') require('./store').markOrderPaid(o, pay?.id, 'webhook');
    }
  } else if (evt.event === 'payment.failed' && pay?.order_id) {
    run(`UPDATE payments SET status = 'failed' WHERE gateway_order_id = ? AND status = 'created'`, pay.order_id);
  }
  res.json({ ok: true });
}

// ---------- Rankings & personal bests (official results only) ----------
function rankings({ distance, stroke, gender, min_age, max_age, competition, limit = 50 } = {}) {
  const where = [`e.status = 'official'`, `en.result_status = 'OK'`, 'en.result_ms IS NOT NULL', 'ev.is_relay = 0'];
  const p = [];
  if (distance) { where.push('ev.distance = ?'); p.push(Number(distance)); }
  if (stroke) { where.push('ev.stroke = ?'); p.push(stroke); }
  if (['M', 'F'].includes(gender)) { where.push('s.gender = ?'); p.push(gender); }
  if (competition) { where.push('c.id = ?'); p.push(Number(competition)); }
  const rows = all(`SELECT s.id AS swimmer_id, s.first_name, s.last_name, s.gender, s.dob, t.name AS team_name, ev.distance, ev.stroke,
      MIN(en.result_ms) AS best_ms, c.name AS competition, c.start_date, c.pool_length, c.pool_unit
    FROM entries en JOIN events ev ON ev.id = en.event_id JOIN events e ON e.id = ev.id JOIN competitions c ON c.id = ev.competition_id
    JOIN swimmers s ON s.id = en.swimmer_id LEFT JOIN teams t ON t.id = s.team_id
    WHERE ${where.join(' AND ')} GROUP BY s.id, ev.distance, ev.stroke ORDER BY best_ms ASC`, ...p);
  const { ageOn } = require('../core');
  return rows.map((x) => ({ ...x, age: ageOn(x.dob), best: formatTime(x.best_ms) }))
    .filter((x) => (!min_age || x.age >= Number(min_age)) && (!max_age || x.age <= Number(max_age)))
    .slice(0, Math.min(Number(limit) || 50, 200))
    .map((x, i) => ({ rank: i + 1, ...x, dob: undefined }));
}
function rankingFilters() {
  return all(`SELECT DISTINCT ev.distance, ev.stroke FROM events ev JOIN entries en ON en.event_id = ev.id
    WHERE ev.status = 'official' AND ev.is_relay = 0 AND en.result_status = 'OK' ORDER BY ev.stroke, ev.distance`);
}
r.get('/rankings', h((req, res) => res.json({ filters: rankingFilters(), rows: rankings(req.query) })));

module.exports = r;
Object.assign(module.exports, { webhook, rankings, rankingFilters });
