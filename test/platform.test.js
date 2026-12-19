// Platform tests: website pages, academies & memberships, attendance, store checkout, order lifecycle, returns, settings.
process.env.DB_FILE = ':memory:';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const app = require('../server/index.js');
const { run, get } = require('../server/db');
const { hashPassword } = require('../server/core');
const { seed } = require('../server/seed');

let server, base;
const jar = {};
async function call(who, method, path, body) {
  const res = await fetch(base + path, {
    method, headers: { 'content-type': 'application/json', ...(jar[who] ? { cookie: jar[who] } : {}) },
    body: body ? JSON.stringify(body) : undefined, redirect: 'manual',
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}
async function login(who, email, password = 'password') {
  const res = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  assert.strictEqual(res.status, 200, `login ${email}`);
  jar[who] = res.headers.get('set-cookie').split(';')[0];
}
before(async () => {
  seed({ logins: true });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  await login('admin', 'admin@swimmeet.local');
  await login('academy', 'academy@swimmeet.local');
  await login('store', 'store@swimmeet.local');
  await login('parent', 'parent@swimmeet.local');
  await login('coach', 'coach3@swimmeet.local');
});
after(() => server.close());

test('every public page renders', async () => {
  for (const p of ['/', '/academies', '/academies/lanefour-aquatics', '/programmes', '/competitions', '/competitions/1', '/results', '/results/1', '/rankings',
    '/store', '/store/racing-mirror-goggles', '/cart', '/checkout', '/track', '/contact', '/for-academies', '/about', '/policies/privacy', '/sitemap.xml', '/robots.txt', '/app']) {
    const res = await fetch(base + p);
    assert.strictEqual(res.status, 200, p);
  }
  assert.strictEqual((await fetch(base + '/no-such-page')).status, 404);
  assert.strictEqual((await fetch(base + '/academies/no-such-academy')).status, 404);
});

test('rankings list official times fastest first', async () => {
  const { data } = await call('anon', 'GET', '/api/rankings?distance=50&stroke=Freestyle&gender=F');
  assert.ok(data.rows.length > 3);
  for (let i = 1; i < data.rows.length; i++) assert.ok(data.rows[i].best_ms >= data.rows[i - 1].best_ms);
});

test('enquiry form validates and saves', async () => {
  const bad = await call('anon', 'POST', '/api/enquiries', { kind: 'contact', name: '', email: 'nope' });
  assert.strictEqual(bad.status, 400);
  assert.ok(bad.data.fields.name);
  const ok = await call('anon', 'POST', '/api/enquiries', { kind: 'trial', name: 'Asha', phone: '9800000000', org_id: 1 });
  assert.strictEqual(ok.status, 200);
  const list = await call('academy', 'GET', '/api/enquiries');
  assert.ok(list.data.some((e) => e.name === 'Asha'));
});

test('academy admin manages only its own academy', async () => {
  const other = get(`SELECT id FROM organizations WHERE id != (SELECT org_id FROM users WHERE email = 'academy@swimmeet.local')`).id;
  assert.strictEqual((await call('academy', 'POST', `/api/orgs/${other}/programs`, { name: 'X', level: 'learn', fee_period: 'month', fee: 1 })).status, 403);
  const p = await call('academy', 'POST', '/api/orgs/1/programs', { name: 'Holiday camp', level: 'beginner', fee: 4000, fee_period: 'once', age_min: 6, age_max: 12 });
  assert.strictEqual(p.status, 200);
  const b = await call('academy', 'POST', '/api/orgs/1/batches', { program_id: p.data.id, name: 'Camp A', days: ['Mon', 'Tue'], start_time: '09:00', end_time: '10:00', capacity: 1 });
  assert.strictEqual(b.status, 200);
  // Parent enrols a child; the batch then reports full.
  const kid = get(`SELECT id FROM swimmers WHERE parent_user_id = (SELECT id FROM users WHERE email = 'parent@swimmeet.local') LIMIT 1`);
  run(`UPDATE swimmers SET dob = '2017-03-01' WHERE id = ?`, kid.id);
  const m = await call('parent', 'POST', '/api/memberships', { batch_id: b.data.id, swimmer_id: kid.id, pay_method: 'at_academy' });
  assert.strictEqual(m.status, 200, JSON.stringify(m.data));
  assert.strictEqual(get('SELECT status FROM memberships WHERE id = ?', m.data.id).status, 'pending');
  const again = await call('parent', 'POST', '/api/memberships', { batch_id: b.data.id, swimmer_id: kid.id });
  assert.strictEqual(again.status, 400);
  // Academy confirms and records the fee.
  assert.strictEqual((await call('academy', 'PUT', `/api/memberships/${m.data.id}`, { status: 'active', paid: true, pay_method: 'upi' })).status, 200);
  const fees = await call('academy', 'GET', '/api/org/fees?from=2000-01-01');
  assert.ok(fees.data.totals.collected >= 4000);
});

test('attendance: academy marks, family sees it, future dates refused', async () => {
  const batch = get(`SELECT m.batch_id, m.swimmer_id FROM memberships m JOIN batches b ON b.id = m.batch_id JOIN programs p ON p.id = b.program_id WHERE p.org_id = 1 AND m.status = 'active' LIMIT 1`);
  const today = new Date().toISOString().slice(0, 10);
  const r = await call('academy', 'PUT', `/api/batches/${batch.batch_id}/attendance`, { date: today, marks: { [batch.swimmer_id]: 'P' } });
  assert.strictEqual(r.status, 200);
  const fut = await call('academy', 'PUT', `/api/batches/${batch.batch_id}/attendance`, { date: '2099-01-01', marks: {} });
  assert.strictEqual(fut.status, 400);
  const roster = await call('academy', 'GET', `/api/batches/${batch.batch_id}/attendance?date=${today}`);
  assert.ok(roster.data.roster.find((x) => x.id === batch.swimmer_id && x.status === 'P'));
});

test('store: quote uses server prices, COD order takes stock, tracking and lifecycle work', async () => {
  const v = get(`SELECT v.id, v.stock, p.price FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.stock >= 5 LIMIT 1`);
  const q = await call('anon', 'POST', '/api/store/quote', { items: [{ variant_id: v.id, qty: 2, price: 1 }] });
  assert.strictEqual(q.data.subtotal, v.price * 2);
  const badOrder = await call('anon', 'POST', '/api/store/orders', { items: [{ variant_id: v.id, qty: 1 }], customer: { name: 'A' }, pay_method: 'cod' });
  assert.strictEqual(badOrder.status, 400);
  assert.ok(badOrder.data.fields.pincode);
  const customer = { name: 'Test Buyer', email: 'Buyer@Example.com', phone: '9876543210', address1: '1 Main Rd', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
  const o = await call('anon', 'POST', '/api/store/orders', { items: [{ variant_id: v.id, qty: 2 }], customer, pay_method: 'cod' });
  assert.strictEqual(o.status, 200, JSON.stringify(o.data));
  assert.strictEqual(get('SELECT stock FROM product_variants WHERE id = ?', v.id).stock, v.stock - 2);
  const online = await call('anon', 'POST', '/api/store/orders', { items: [{ variant_id: v.id, qty: 1 }], customer, pay_method: 'razorpay' });
  assert.strictEqual(online.status, 400); // Razorpay keys not set in tests
  const tr = await call('anon', 'GET', `/api/store/track?number=${o.data.number}&email=buyer@example.com`);
  assert.strictEqual(tr.status, 200);
  assert.strictEqual((await call('anon', 'GET', `/api/store/track?number=${o.data.number}&email=other@example.com`)).status, 404);
  const id = get('SELECT id FROM orders WHERE number = ?', o.data.number).id;
  assert.strictEqual((await call('parent', 'PUT', `/api/store/admin/orders/${id}`, { status: 'packed' })).status, 403);
  assert.strictEqual((await call('store', 'PUT', `/api/store/admin/orders/${id}`, { status: 'delivered' })).status, 400); // must go placed -> packed -> shipped
  assert.strictEqual((await call('store', 'PUT', `/api/store/admin/orders/${id}`, { status: 'packed' })).status, 200);
  assert.strictEqual((await call('store', 'PUT', `/api/store/admin/orders/${id}`, { status: 'shipped' })).status, 400); // tracking number required
  assert.strictEqual((await call('store', 'PUT', `/api/store/admin/orders/${id}`, { status: 'shipped', carrier: 'Delhivery', tracking_no: 'DL1' })).status, 200);
  assert.strictEqual((await call('store', 'PUT', `/api/store/admin/orders/${id}`, { status: 'delivered' })).status, 200);
  assert.strictEqual(get('SELECT pay_status FROM orders WHERE id = ?', id).pay_status, 'paid'); // COD collected on delivery
  // Return: requested by the customer, approved by the store (stock back), refunded.
  assert.strictEqual((await call('anon', 'POST', `/api/store/orders/${o.data.number}/return`, { email: 'buyer@example.com', reason: 'Wrong size' })).status, 200);
  const ret = get('SELECT id FROM returns WHERE order_id = ?', id);
  assert.strictEqual((await call('store', 'PUT', `/api/store/admin/returns/${ret.id}`, { status: 'approved' })).status, 200);
  assert.strictEqual(get('SELECT stock FROM product_variants WHERE id = ?', v.id).stock, v.stock);
  assert.strictEqual((await call('store', 'PUT', `/api/store/admin/returns/${ret.id}`, { status: 'refunded', refund_amount: 100 })).status, 200);
  assert.strictEqual(get('SELECT status FROM orders WHERE id = ?', id).status, 'refunded');
});

test('store manager edits products with variants; sold-out variant blocks checkout', async () => {
  const p = await call('store', 'POST', '/api/store/admin/products', { name: 'Test fins', price: 999, mrp: 1299, images: ['/uploads/x.jpg'], variants: [{ label: 'S', stock: 1 }, { label: 'M', stock: 0 }] });
  assert.strictEqual(p.status, 200);
  const m = get(`SELECT id FROM product_variants WHERE product_id = ? AND label = 'M'`, p.data.id);
  const q = await call('anon', 'POST', '/api/store/quote', { items: [{ variant_id: m.id, qty: 1 }] });
  assert.strictEqual(q.data.problems.length, 1);
  assert.strictEqual((await call('store', 'POST', '/api/store/admin/products', { name: 'Bad', price: 500, mrp: 100 })).status, 400);
  assert.strictEqual((await call('academy', 'POST', '/api/store/admin/products', { name: 'X', price: 5 })).status, 403);
});

test('super admin: stats, settings, audit log', async () => {
  assert.strictEqual((await call('admin', 'GET', '/api/platform/stats')).status, 200);
  assert.strictEqual((await call('store', 'GET', '/api/platform/stats')).status, 403);
  assert.strictEqual((await call('admin', 'PUT', '/api/platform/settings', { shipping_fee: 'abc' })).status, 400);
  assert.strictEqual((await call('admin', 'PUT', '/api/platform/settings', { shipping_fee: '50', cod_enabled: false })).status, 200);
  const cfg = await call('anon', 'GET', '/api/public/config');
  assert.strictEqual(cfg.data.cod, false);
  assert.strictEqual(cfg.data.shipping_fee, 50);
  const log = await call('admin', 'GET', '/api/platform/audit?q=settings');
  assert.ok(log.data.length >= 1);
  const org = await call('admin', 'POST', '/api/organizations', { name: 'New Pool Co', city: 'Hubballi', admin_email: 'np@example.com', admin_password: 'longpassword', status: 'pending' });
  assert.strictEqual(org.status, 200);
  assert.strictEqual((await fetch(`${base}/academies/new-pool-co`)).status, 404); // pending academies stay hidden
});

test('webhook rejects unsigned calls', async () => {
  const res = await fetch(base + '/api/payments/webhook', { method: 'POST', body: '{"event":"payment.captured"}', headers: { 'content-type': 'application/json' } });
  assert.strictEqual(res.status, 400);
});
