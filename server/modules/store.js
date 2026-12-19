// Module: swimming store — catalogue, cart pricing, checkout (Razorpay or cash on delivery), order tracking,
// returns, and the Store Manager portal (products, variants, inventory, orders, shipping, returns, sales report).
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { all, get, run, tx } = require('../db');
const { requireAuth, requireRole, h, bad, notFound, nz, uniqueSlug, audit, setting, inr, env } = require('../core');
const rzp = require('../lib/razorpay');
const { sendMail, esc } = require('../lib/mailer');

const r = express.Router();
const STAFF = ['admin', 'store'];
const STATUSES = ['pending_payment', 'placed', 'packed', 'shipped', 'delivered', 'cancelled', 'return_requested', 'returned', 'refunded'];
const STATUS_LABEL = {
  pending_payment: 'Awaiting payment', placed: 'Order placed', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered',
  cancelled: 'Cancelled', return_requested: 'Return requested', returned: 'Returned', refunded: 'Refunded',
};
const UPLOAD_DIR = env('UPLOAD_DIR', path.join(path.dirname(env('DB_FILE', path.join(__dirname, '..', '..', 'data', 'x.db'))), 'uploads'));
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
const int = (v, d = null) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? d : Math.round(Number(v)));

const parseImages = (p) => { try { return JSON.parse(p.images || '[]'); } catch { return []; } };
function productOut(p, withVariants = true) {
  const out = { ...p, images: parseImages(p) };
  if (withVariants) out.variants = all('SELECT id, label, sku, stock, price FROM product_variants WHERE product_id = ? ORDER BY id', p.id);
  return out;
}

// ---------- Catalogue (public) ----------
function listProducts({ category, q, sort, featured } = {}, { includeInactive = false } = {}) {
  const where = includeInactive ? [] : ['p.active = 1'];
  const prm = [];
  if (category) { where.push('c.slug = ?'); prm.push(category); }
  if (q) { where.push('(p.name LIKE ? OR p.brand LIKE ? OR p.description LIKE ?)'); prm.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (featured) where.push('p.featured = 1');
  const order = { price_asc: 'p.price ASC', price_desc: 'p.price DESC', new: 'p.id DESC' }[sort] || 'p.featured DESC, p.id DESC';
  return all(`SELECT p.*, c.name AS category_name, c.slug AS category_slug,
      (SELECT COALESCE(SUM(stock),0) FROM product_variants v WHERE v.product_id = p.id) AS stock
    FROM products p LEFT JOIN product_categories c ON c.id = p.category_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order}`, ...prm).map((p) => productOut(p, false));
}
const categories = () => all(`SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.active = 1) AS n
  FROM product_categories c ORDER BY c.sort, c.name`);
function productBySlug(slug) {
  const p = get(`SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p LEFT JOIN product_categories c ON c.id = p.category_id WHERE p.slug = ?`, slug);
  return p ? productOut(p) : null;
}
// Stand-in catalogue photos ("photo:key" / "unsplash:id") resolved to an image URL, for portal thumbnails.
r.get('/store/image', (req, res) => {
  const src = String(req.query.src || '');
  if (!/^(photo|unsplash):[\w-]+$/.test(src)) return res.status(404).end();
  const w = Math.min(1600, Math.max(64, Number(req.query.w) || 400));
  res.redirect(302, require('../site/ui').imgUrl(src, w, w));
});
r.get('/store/categories', h((req, res) => res.json(categories())));
r.get('/store/products', h((req, res) => res.json(listProducts(req.query))));
r.get('/store/products/:slug', h((req, res) => {
  const p = productBySlug(req.params.slug);
  if (!p || !p.active) throw notFound('Product not found.');
  res.json(p);
}));

// ---------- Cart pricing (prices always come from the database, never the browser) ----------
function shippingFor(subtotal) {
  const fee = int(setting('shipping_fee'), 0), free = int(setting('free_shipping_over'), 0);
  return subtotal === 0 || (free && subtotal >= free) ? 0 : fee;
}
function quote(items) {
  if (!Array.isArray(items)) throw bad('Your cart is empty.');
  const lines = [], problems = [];
  for (const it of items.slice(0, 50)) {
    const qty = Math.max(1, Math.min(20, int(it.qty, 1)));
    const v = get(`SELECT v.*, p.name, p.slug, p.price AS base_price, p.images, p.active FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`, it.variant_id);
    if (!v || !v.active) { problems.push({ variant_id: it.variant_id, error: 'This item is no longer available.' }); continue; }
    const price = v.price ?? v.base_price;
    if (v.stock < qty) problems.push({ variant_id: v.id, error: v.stock ? `Only ${v.stock} left in ${v.label}.` : `${v.label} is out of stock.` });
    lines.push({ variant_id: v.id, product_id: v.product_id, name: v.name, slug: v.slug, variant: v.label, price, qty, stock: v.stock,
      image: require('../site/ui').imgUrl(parseImages(v)[0], 200, 200) || null, line_total: price * qty });
  }
  const subtotal = lines.reduce((a, l) => a + l.line_total, 0);
  const shipping = shippingFor(subtotal);
  return { lines, problems, subtotal, shipping, total: subtotal + shipping, free_shipping_over: int(setting('free_shipping_over'), 0) };
}
r.post('/store/quote', h((req, res) => res.json(quote(req.body?.items || []))));

// ---------- Checkout ----------
function orderNumber() {
  const d = new Date();
  const ym = `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  let n;
  do n = `SG${ym}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`; while (get('SELECT id FROM orders WHERE number = ?', n));
  return n;
}
function addEvent(orderId, status, note = null) { run('INSERT INTO order_events (order_id, status, note) VALUES (?,?,?)', orderId, status, note); }
function orderEmail(o, heading, intro) {
  const items = all('SELECT * FROM order_items WHERE order_id = ?', o.id);
  const site = env('SITE_URL', 'https://swimguru.in');
  sendMail({
    to: o.email, subject: `${heading} · ${o.number}`,
    html: `<p>Hi ${esc(o.name.split(' ')[0])},</p><p>${intro}</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px">${items.map((i) => `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${esc(i.name)} <span style="color:#667">${esc(i.variant || '')}</span> × ${i.qty}</td><td style="text-align:right;border-bottom:1px solid #eee">${inr(i.price * i.qty)}</td></tr>`).join('')}
      <tr><td style="padding:6px 0">Shipping</td><td style="text-align:right">${inr(o.shipping)}</td></tr><tr><td style="padding:6px 0"><b>Total</b></td><td style="text-align:right"><b>${inr(o.total)}</b></td></tr></table>
      <p><a href="${site}/track?order=${encodeURIComponent(o.number)}&email=${encodeURIComponent(o.email)}" style="color:#0f5e6f">Track this order</a></p>`,
  });
}
function restock(orderId) {
  for (const i of all('SELECT * FROM order_items WHERE order_id = ?', orderId)) if (i.variant_id) run('UPDATE product_variants SET stock = stock + ? WHERE id = ?', i.qty, i.variant_id);
}

r.post('/store/orders', h(async (req, res) => {
  if (setting('store_open') !== '1') throw bad('The store is closed for orders right now.');
  const b = req.body || {};
  const c = b.customer || {};
  const fields = {};
  if (!String(c.name || '').trim()) fields.name = 'Enter your full name.';
  if (!validEmail(c.email)) fields.email = 'Enter a valid email for the order updates.';
  if (!/^[6-9]\d{9}$/.test(String(c.phone || '').replace(/\D/g, '').slice(-10))) fields.phone = 'Enter a 10-digit mobile number.';
  if (!String(c.address1 || '').trim()) fields.address1 = 'Enter the house and street.';
  if (!String(c.city || '').trim()) fields.city = 'Enter the city.';
  if (!String(c.state || '').trim()) fields.state = 'Choose the state.';
  if (!/^\d{6}$/.test(String(c.pincode || '').trim())) fields.pincode = 'Enter the 6-digit PIN code.';
  if (Object.keys(fields).length) return res.status(400).json({ error: 'Please check the highlighted fields.', fields });
  const method = b.pay_method === 'razorpay' ? 'razorpay' : 'cod';
  if (method === 'cod' && setting('cod_enabled') !== '1') throw bad('Cash on delivery is not available. Pay online instead.');
  if (method === 'razorpay' && !rzp.enabled()) throw bad('Online payment is not set up yet. Choose cash on delivery.');
  const q = quote(b.items || []);
  if (!q.lines.length) throw bad('Your cart is empty.');
  if (q.problems.length) return res.status(409).json({ error: q.problems[0].error, problems: q.problems });

  const order = tx(() => {
    for (const l of q.lines) {
      const ok = run('UPDATE product_variants SET stock = stock - ? WHERE id = ? AND stock >= ?', l.qty, l.variant_id, l.qty);
      if (!ok.changes) throw bad(`${l.name} (${l.variant}) just sold out. Update your cart.`);
    }
    const number = orderNumber();
    const id = Number(run(`INSERT INTO orders (number, user_id, name, email, phone, address1, address2, city, state, pincode, subtotal, shipping, total, status, pay_method, pay_status, notes)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'unpaid', ?)`, number, req.user?.id ?? null, c.name.trim(), c.email.trim().toLowerCase(),
    String(c.phone).replace(/\D/g, '').slice(-10), c.address1.trim(), nz(c.address2), c.city.trim(), c.state.trim(), String(c.pincode).trim(),
    q.subtotal, q.shipping, q.total, method === 'cod' ? 'placed' : 'pending_payment', method, nz(String(b.notes || '').slice(0, 500))).lastInsertRowid);
    for (const l of q.lines) run('INSERT INTO order_items (order_id, product_id, variant_id, name, variant, price, qty) VALUES (?,?,?,?,?,?,?)',
      id, l.product_id, l.variant_id, l.name, l.variant, l.price, l.qty);
    addEvent(id, method === 'cod' ? 'placed' : 'pending_payment', method === 'cod' ? 'Cash on delivery' : null);
    return get('SELECT * FROM orders WHERE id = ?', id);
  });

  if (method === 'cod') {
    orderEmail(order, 'Order confirmed', `Thanks for your order. We will pack it within one working day and pay on delivery: ${inr(order.total)}.`);
    sendMail({ to: setting('support_email'), subject: `New order ${order.number}`, html: `<p>${esc(order.name)} · ${inr(order.total)} · cash on delivery</p>` });
    return res.json({ number: order.number, status: order.status });
  }
  try {
    const g = await rzp.createOrder(order.total, order.number, { order: order.number });
    run('UPDATE orders SET gateway_order_id = ? WHERE id = ?', g.id, order.id);
    run(`INSERT INTO payments (purpose, ref_id, amount, method, status, gateway_order_id, user_id) VALUES ('order', ?, ?, 'razorpay', 'created', ?, ?)`, order.id, order.total, g.id, req.user?.id ?? null);
    res.json({ number: order.number, status: order.status, razorpay: { key: rzp.keyId(), order_id: g.id, amount: g.amount, currency: 'INR', name: setting('site_name'),
      prefill: { name: order.name, email: order.email, contact: order.phone } } });
  } catch (e) {
    // Gateway down: release the stock so the customer can retry or choose cash on delivery.
    tx(() => { restock(order.id); run(`UPDATE orders SET status = 'cancelled' WHERE id = ?`, order.id); addEvent(order.id, 'cancelled', 'Payment gateway unavailable'); });
    throw e;
  }
}));

function markOrderPaid(order, paymentId, via) {
  if (order.pay_status === 'paid') return;
  tx(() => {
    run(`UPDATE orders SET pay_status = 'paid', gateway_payment_id = ?, status = CASE WHEN status = 'pending_payment' THEN 'placed' ELSE status END, updated_at = datetime('now') WHERE id = ?`, paymentId, order.id);
    run(`UPDATE payments SET status = 'paid', gateway_payment_id = ? WHERE purpose = 'order' AND ref_id = ? AND gateway_order_id = ?`, paymentId, order.id, order.gateway_order_id);
    addEvent(order.id, 'placed', `Paid online (${via})`);
  });
  const o = get('SELECT * FROM orders WHERE id = ?', order.id);
  orderEmail(o, 'Payment received', `We have your payment of ${inr(o.total)}. Your order will be packed within one working day.`);
  sendMail({ to: setting('support_email'), subject: `New paid order ${o.number}`, html: `<p>${esc(o.name)} · ${inr(o.total)} · paid online</p>` });
}
r.post('/store/orders/:number/verify', h((req, res) => {
  const o = get('SELECT * FROM orders WHERE number = ?', req.params.number);
  if (!o) throw notFound('Order not found.');
  const b = req.body || {};
  if (b.razorpay_order_id !== o.gateway_order_id || !rzp.verifyPayment(b)) {
    run(`UPDATE payments SET status = 'failed' WHERE purpose = 'order' AND ref_id = ? AND status = 'created'`, o.id);
    throw bad('We could not confirm this payment. If money was taken, it is refunded automatically by the bank within 5–7 days.');
  }
  markOrderPaid(o, b.razorpay_payment_id, 'checkout');
  res.json({ ok: true, number: o.number });
}));
// The customer closed the payment window: free the stock again.
r.post('/store/orders/:number/abandon', h((req, res) => {
  const o = get('SELECT * FROM orders WHERE number = ?', req.params.number);
  if (o && o.status === 'pending_payment' && o.pay_status !== 'paid' && String(req.body?.email || '').toLowerCase() === o.email) {
    tx(() => { restock(o.id); run(`UPDATE orders SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?`, o.id); addEvent(o.id, 'cancelled', 'Payment not completed'); });
  }
  res.json({ ok: true });
}));

// ---------- Tracking & returns (public: order number + email) ----------
function orderFor(number, email) {
  const o = get('SELECT * FROM orders WHERE number = ? COLLATE NOCASE', String(number || '').trim());
  if (!o || o.email !== String(email || '').trim().toLowerCase()) return null;
  return {
    ...o, status_label: STATUS_LABEL[o.status],
    items: all('SELECT * FROM order_items WHERE order_id = ?', o.id),
    events: all('SELECT * FROM order_events WHERE order_id = ? ORDER BY id', o.id),
    returns: all('SELECT * FROM returns WHERE order_id = ? ORDER BY id DESC', o.id),
  };
}
r.get('/store/track', h((req, res) => {
  const o = orderFor(req.query.number, req.query.email);
  if (!o) throw notFound('No order matches that number and email.');
  res.json(o);
}));
r.post('/store/orders/:number/return', h((req, res) => {
  const o = orderFor(req.params.number, req.body?.email);
  if (!o) throw notFound('No order matches that number and email.');
  if (o.status !== 'delivered') throw bad('Returns can be requested once the order is delivered.');
  const days = (Date.now() - new Date(o.events.filter((e) => e.status === 'delivered').pop()?.created_at + 'Z').getTime()) / 864e5;
  if (days > 7) throw bad('The 7-day return window for this order has closed.');
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 5) throw bad('Tell us briefly why you are returning it.');
  tx(() => {
    run('INSERT INTO returns (order_id, reason) VALUES (?,?)', o.id, reason.slice(0, 1000));
    run(`UPDATE orders SET status = 'return_requested', updated_at = datetime('now') WHERE id = ?`, o.id);
    addEvent(o.id, 'return_requested', reason.slice(0, 200));
  });
  sendMail({ to: setting('support_email'), subject: `Return requested ${o.number}`, html: `<p>${esc(o.name)}: ${esc(reason)}</p>` });
  res.json({ ok: true });
}));
r.get('/store/my-orders', requireAuth, h((req, res) => {
  const u = get('SELECT email FROM users WHERE id = ?', req.user.id);
  res.json(all(`SELECT id, number, total, status, pay_status, created_at FROM orders WHERE user_id = ? OR email = ? ORDER BY id DESC`, req.user.id, u.email.toLowerCase())
    .map((o) => ({ ...o, status_label: STATUS_LABEL[o.status] })));
}));

// ---------- Store Manager portal ----------
const staff = requireRole(...STAFF);
r.get('/store/admin/summary', staff, h((req, res) => {
  const t = get(`SELECT COUNT(*) AS orders, COALESCE(SUM(CASE WHEN pay_status = 'paid' OR (pay_method = 'cod' AND status = 'delivered') THEN total END),0) AS revenue,
    SUM(status IN ('placed','packed')) AS to_ship, SUM(status = 'return_requested') AS returns FROM orders WHERE status NOT IN ('cancelled','pending_payment')`);
  const low = all(`SELECT v.id, v.label, v.stock, p.name FROM product_variants v JOIN products p ON p.id = v.product_id WHERE p.active = 1 AND v.stock <= 3 ORDER BY v.stock, p.name LIMIT 20`);
  const recent = all(`SELECT id, number, name, total, status, pay_method, pay_status, created_at FROM orders ORDER BY id DESC LIMIT 8`).map((o) => ({ ...o, status_label: STATUS_LABEL[o.status] }));
  res.json({ ...t, low_stock: low, recent });
}));
r.get('/store/admin/products', staff, h((req, res) => res.json(listProducts(req.query, { includeInactive: true }).map((p) => productOut(p)))));
function saveVariants(productId, variants) {
  const keep = [];
  for (const v of Array.isArray(variants) ? variants : []) {
    const label = String(v.label || '').trim();
    if (!label) continue;
    if (v.id && get('SELECT id FROM product_variants WHERE id = ? AND product_id = ?', v.id, productId)) {
      run('UPDATE product_variants SET label = ?, sku = ?, stock = ?, price = ? WHERE id = ?', label, nz(v.sku), Math.max(0, int(v.stock, 0)), int(v.price), v.id);
      keep.push(Number(v.id));
    } else {
      keep.push(Number(run('INSERT INTO product_variants (product_id, label, sku, stock, price) VALUES (?,?,?,?,?)', productId, label, nz(v.sku), Math.max(0, int(v.stock, 0)), int(v.price)).lastInsertRowid));
    }
  }
  if (!keep.length) keep.push(Number(run(`INSERT INTO product_variants (product_id, label, stock) VALUES (?, 'Standard', 0)`, productId).lastInsertRowid));
  run(`DELETE FROM product_variants WHERE product_id = ? AND id NOT IN (${keep.join(',')})
       AND id NOT IN (SELECT variant_id FROM order_items WHERE variant_id IS NOT NULL)`, productId);
}
function productFields(b) {
  if (!String(b.name || '').trim()) throw bad('Product name is required.');
  const price = int(b.price);
  if (!price || price < 1) throw bad('Enter a selling price in rupees.');
  const mrp = int(b.mrp);
  if (mrp && mrp < price) throw bad('MRP cannot be lower than the selling price.');
  const images = (Array.isArray(b.images) ? b.images : String(b.images || '').split('\n')).map((x) => String(x).trim()).filter(Boolean).slice(0, 8);
  return { name: String(b.name).trim(), category_id: nz(b.category_id), brand: nz(b.brand), description: nz(b.description), details: nz(b.details),
    price, mrp: mrp || null, images: JSON.stringify(images), active: b.active === undefined ? 1 : (b.active ? 1 : 0), featured: b.featured ? 1 : 0 };
}
r.post('/store/admin/products', staff, h((req, res) => {
  const f = productFields(req.body || {});
  const id = tx(() => {
    const pid = Number(run(`INSERT INTO products (name, slug, category_id, brand, description, details, price, mrp, images, active, featured) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      f.name, uniqueSlug('products', f.name), f.category_id, f.brand, f.description, f.details, f.price, f.mrp, f.images, f.active, f.featured).lastInsertRowid);
    saveVariants(pid, req.body.variants);
    return pid;
  });
  audit(req, 'product.create', 'product', id, f.name);
  res.json({ id });
}));
r.put('/store/admin/products/:id', staff, h((req, res) => {
  const p = get('SELECT * FROM products WHERE id = ?', req.params.id);
  if (!p) throw notFound();
  const f = productFields({ ...productOut(p, false), ...req.body });
  tx(() => {
    run(`UPDATE products SET name=?, category_id=?, brand=?, description=?, details=?, price=?, mrp=?, images=?, active=?, featured=? WHERE id=?`,
      f.name, f.category_id, f.brand, f.description, f.details, f.price, f.mrp, f.images, f.active, f.featured, p.id);
    if (req.body.variants) saveVariants(p.id, req.body.variants);
  });
  audit(req, 'product.update', 'product', p.id, f.name);
  res.json({ ok: true });
}));
r.delete('/store/admin/products/:id', staff, h((req, res) => {
  const p = get('SELECT * FROM products WHERE id = ?', req.params.id);
  if (!p) throw notFound();
  if (get('SELECT id FROM order_items WHERE product_id = ? LIMIT 1', p.id)) {
    run('UPDATE products SET active = 0 WHERE id = ?', p.id); // keep order history intact
  } else run('DELETE FROM products WHERE id = ?', p.id);
  audit(req, 'product.delete', 'product', p.id, p.name);
  res.json({ ok: true });
}));
// Product photo upload: JPEG, PNG or WebP up to 4 MB, stored next to the database so redeploys keep them.
r.post('/store/admin/upload', requireRole('admin', 'store', 'academy'), h((req, res) => {
  const m = String(req.body?.data || '').match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/);
  if (!m) throw bad('Upload a JPEG, PNG or WebP image.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 4 * 1024 * 1024) throw bad('Images must be 4 MB or smaller.');
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  audit(req, 'upload', 'file', null, name);
  res.json({ url: `/uploads/${name}` });
}));

r.get('/store/admin/categories', staff, h((req, res) => res.json(categories())));
r.post('/store/admin/categories', staff, h((req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) throw bad('Category name is required.');
  const id = Number(run('INSERT INTO product_categories (name, slug, sort) VALUES (?,?,?)', name, uniqueSlug('product_categories', name), int(req.body.sort, 0)).lastInsertRowid);
  audit(req, 'category.create', 'category', id, name);
  res.json({ id });
}));
r.put('/store/admin/categories/:id', staff, h((req, res) => {
  const c = get('SELECT * FROM product_categories WHERE id = ?', req.params.id);
  if (!c) throw notFound();
  run('UPDATE product_categories SET name = ?, sort = ? WHERE id = ?', String(req.body?.name || c.name).trim(), int(req.body?.sort, c.sort), c.id);
  res.json({ ok: true });
}));
r.delete('/store/admin/categories/:id', staff, h((req, res) => {
  run('DELETE FROM product_categories WHERE id = ?', req.params.id);
  audit(req, 'category.delete', 'category', Number(req.params.id));
  res.json({ ok: true });
}));

r.get('/store/admin/inventory', staff, h((req, res) => {
  res.json(all(`SELECT v.*, p.name, p.slug, p.active, (SELECT COALESCE(SUM(oi.qty),0) FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE oi.variant_id = v.id AND o.status NOT IN ('cancelled','refunded','returned')) AS sold
    FROM product_variants v JOIN products p ON p.id = v.product_id ORDER BY p.active DESC, v.stock, p.name`));
}));
r.put('/store/admin/variants/:id/stock', staff, h((req, res) => {
  const v = get('SELECT * FROM product_variants WHERE id = ?', req.params.id);
  if (!v) throw notFound();
  const next = req.body?.delta !== undefined ? v.stock + int(req.body.delta, 0) : int(req.body?.stock, v.stock);
  if (next < 0) throw bad('Stock cannot go below zero.');
  run('UPDATE product_variants SET stock = ? WHERE id = ?', next, v.id);
  audit(req, 'stock.update', 'variant', v.id, `${v.stock} -> ${next}`);
  res.json({ ok: true, stock: next });
}));

r.get('/store/admin/orders', staff, h((req, res) => {
  const where = [], p = [];
  if (STATUSES.includes(req.query.status)) { where.push('status = ?'); p.push(req.query.status); }
  if (req.query.q) { where.push('(number LIKE ? OR name LIKE ? OR email LIKE ? OR phone LIKE ?)'); const l = `%${req.query.q}%`; p.push(l, l, l, l); }
  res.json(all(`SELECT o.*, (SELECT SUM(qty) FROM order_items i WHERE i.order_id = o.id) AS items FROM orders o
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.id DESC LIMIT 500`, ...p).map((o) => ({ ...o, status_label: STATUS_LABEL[o.status] })));
}));
r.get('/store/admin/orders/:id', staff, h((req, res) => {
  const o = get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!o) throw notFound();
  res.json({ ...o, status_label: STATUS_LABEL[o.status], items: all('SELECT * FROM order_items WHERE order_id = ?', o.id),
    events: all('SELECT * FROM order_events WHERE order_id = ? ORDER BY id', o.id), returns: all('SELECT * FROM returns WHERE order_id = ? ORDER BY id DESC', o.id) });
}));
const NEXT = {
  pending_payment: ['cancelled'], placed: ['packed', 'cancelled'], packed: ['shipped', 'cancelled'], shipped: ['delivered'],
  delivered: ['return_requested'], return_requested: ['returned', 'delivered'], returned: ['refunded'], cancelled: [], refunded: [],
};
r.put('/store/admin/orders/:id', staff, h((req, res) => {
  const o = get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!o) throw notFound();
  const b = req.body || {};
  const status = b.status || o.status;
  if (status !== o.status && !NEXT[o.status].includes(status)) throw bad(`An order that is "${STATUS_LABEL[o.status]}" cannot move to "${STATUS_LABEL[status] || status}".`);
  if (status === 'shipped' && !(b.tracking_no || o.tracking_no)) throw bad('Add the courier and tracking number before marking it shipped.');
  tx(() => {
    run(`UPDATE orders SET status = ?, carrier = ?, tracking_no = ?, pay_status = ?, updated_at = datetime('now') WHERE id = ?`,
      status, nz(b.carrier ?? o.carrier), nz(b.tracking_no ?? o.tracking_no),
      ['unpaid', 'paid', 'refunded', 'failed'].includes(b.pay_status) ? b.pay_status : (status === 'delivered' && o.pay_method === 'cod' ? 'paid' : status === 'refunded' ? 'refunded' : o.pay_status), o.id);
    if (status !== o.status) {
      addEvent(o.id, status, nz(b.note) || (status === 'shipped' ? `${b.carrier || o.carrier || 'Courier'} ${b.tracking_no || o.tracking_no}` : null));
      if (status === 'cancelled' || status === 'returned') restock(o.id);
    }
  });
  audit(req, 'order.update', 'order', o.id, { from: o.status, to: status });
  if (status !== o.status && ['packed', 'shipped', 'delivered', 'cancelled', 'refunded'].includes(status)) {
    const fresh = get('SELECT * FROM orders WHERE id = ?', o.id);
    const msg = { packed: 'Your order is packed and will be handed to the courier shortly.',
      shipped: `Your order is on its way with ${esc(fresh.carrier || 'our courier')}. Tracking number: <b>${esc(fresh.tracking_no)}</b>.`,
      delivered: 'Your order was delivered. You can request a return within 7 days from the tracking page.',
      cancelled: 'Your order was cancelled. If you paid online, the refund reaches your account in 5–7 working days.',
      refunded: `We have refunded ${inr(fresh.total)}. It reaches your account in 5–7 working days.` }[status];
    orderEmail(fresh, STATUS_LABEL[status], msg);
  }
  res.json({ ok: true });
}));
r.get('/store/admin/returns', staff, h((req, res) => {
  res.json(all(`SELECT r.*, o.number, o.name, o.email, o.total, o.pay_method FROM returns r JOIN orders o ON o.id = r.order_id ORDER BY r.status = 'requested' DESC, r.id DESC`));
}));
r.put('/store/admin/returns/:id', staff, h((req, res) => {
  const rt = get('SELECT * FROM returns WHERE id = ?', req.params.id);
  if (!rt) throw notFound();
  const b = req.body || {};
  if (!['requested', 'approved', 'rejected', 'refunded'].includes(b.status)) throw bad('Unknown status.');
  const o = get('SELECT * FROM orders WHERE id = ?', rt.order_id);
  tx(() => {
    run('UPDATE returns SET status = ?, refund_amount = ?, note = ? WHERE id = ?', b.status, int(b.refund_amount, rt.refund_amount ?? o.total), nz(b.note), rt.id);
    if (b.status === 'approved' && o.status === 'return_requested') { run(`UPDATE orders SET status = 'returned', updated_at = datetime('now') WHERE id = ?`, o.id); addEvent(o.id, 'returned', 'Return approved'); restock(o.id); }
    if (b.status === 'rejected' && o.status === 'return_requested') { run(`UPDATE orders SET status = 'delivered', updated_at = datetime('now') WHERE id = ?`, o.id); addEvent(o.id, 'delivered', `Return declined${b.note ? ': ' + b.note : ''}`); }
    if (b.status === 'refunded') { run(`UPDATE orders SET status = 'refunded', pay_status = 'refunded', updated_at = datetime('now') WHERE id = ?`, o.id); addEvent(o.id, 'refunded', inr(int(b.refund_amount, o.total))); }
  });
  audit(req, 'return.update', 'return', rt.id, b.status);
  res.json({ ok: true });
}));
r.get('/store/admin/report', staff, h((req, res) => {
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : new Date().toISOString().slice(0, 10);
  const valid = `o.status NOT IN ('cancelled','pending_payment','refunded','returned') AND date(o.created_at) BETWEEN ? AND ?`;
  const totals = get(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue, COALESCE(SUM(shipping),0) AS shipping FROM orders o WHERE ${valid}`, from, to);
  const byDay = all(`SELECT date(created_at) AS day, COUNT(*) AS orders, SUM(total) AS revenue FROM orders o WHERE ${valid} GROUP BY day ORDER BY day`, from, to);
  const byProduct = all(`SELECT i.name, SUM(i.qty) AS qty, SUM(i.qty * i.price) AS revenue FROM order_items i JOIN orders o ON o.id = i.order_id WHERE ${valid} GROUP BY i.name ORDER BY revenue DESC LIMIT 20`, from, to);
  const byMethod = all(`SELECT pay_method, COUNT(*) AS orders, SUM(total) AS revenue FROM orders o WHERE ${valid} GROUP BY pay_method`, from, to);
  res.json({ from, to, ...totals, aov: totals.orders ? Math.round(totals.revenue / totals.orders) : 0, by_day: byDay, by_product: byProduct, by_method: byMethod });
}));

module.exports = r;
Object.assign(module.exports, { listProducts, categories, productBySlug, quote, orderFor, markOrderPaid, STATUS_LABEL, UPLOAD_DIR });
