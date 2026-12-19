// Store Manager portal: overview, products (photos, sizes, stock), inventory, orders & shipping, returns & refunds, sales report, categories.
import { api, esc, $, $$, toast, modal, confirmBox, field, input, select, check, badge, empty, inr, fmtDateTime, today, tabs, fileToBase64 } from '../ui.js';

const TABS = [['', 'Overview'], ['orders', 'Orders'], ['products', 'Products'], ['inventory', 'Inventory'], ['returns', 'Returns'], ['report', 'Sales report'], ['categories', 'Categories']];
const OSTATUS = { pending_payment: ['Awaiting payment', 'pending'], placed: ['New', 'pending'], packed: ['Packed', ''], shipped: ['Shipped', ''], delivered: ['Delivered', 'active'],
  cancelled: ['Cancelled', 'rejected'], return_requested: ['Return requested', 'pending'], returned: ['Returned', ''], refunded: ['Refunded', ''] };
const NEXT = { pending_payment: ['cancelled'], placed: ['packed', 'cancelled'], packed: ['shipped', 'cancelled'], shipped: ['delivered'], delivered: [], return_requested: [], returned: [], cancelled: [], refunded: [] };
const ACTION = { packed: 'Mark packed', shipped: 'Mark shipped', delivered: 'Mark delivered', cancelled: 'Cancel order' };
// Product photos are stored as "/uploads/..", full URLs, or "photo:<key>" stand-ins shown through the website.
const thumb = (src) => (String(src).startsWith('photo:') || String(src).startsWith('unsplash:') ? `/api/store/image?src=${encodeURIComponent(src)}&w=200` : src);

export async function render(view, { tab = '', query }) {
  view.innerHTML = `<div class="page wide"><div class="row between wrap"><h1>Store</h1><a class="btn small ghost" href="/store" target="_blank" rel="noopener">Open the shop</a></div>${tabs('/store-admin', TABS, tab)}<div id="sv"></div></div>`;
  const box = $('#sv', view);
  const fn = { '': overview, orders, products, inventory, returns, report, categories }[tab] || overview;
  await fn(box, query, () => render(view, { tab, query }));
}

const ostat = (s) => badge(...(OSTATUS[s] || [s, '']));

async function overview(box) {
  const s = await api('/store/admin/summary');
  box.innerHTML = `<div class="kpi">
      <a class="stat" href="#/store-admin/orders"><b>${s.orders || 0}</b><span>Orders</span></a>
      <a class="stat" href="#/store-admin/report"><b>${inr(s.revenue)}</b><span>Revenue received</span></a>
      <a class="stat ${s.to_ship ? 'warn' : ''}" href="#/store-admin/orders?status=placed"><b>${s.to_ship || 0}</b><span>To pack or ship</span></a>
      <a class="stat ${s.returns ? 'warn' : ''}" href="#/store-admin/returns"><b>${s.returns || 0}</b><span>Return requests</span></a></div>
    <div class="grid-main"><section class="card"><div class="row between"><h2>Latest orders</h2><a href="#/store-admin/orders">All orders</a></div>
      ${s.recent.length ? `<table class="table responsive">${s.recent.map((o) => `<tr class="clickable" data-o="${o.id}"><td data-l="Order"><b>${esc(o.number)}</b><br><small class="muted">${esc(fmtDateTime(o.created_at))}</small></td><td data-l="Customer">${esc(o.name)}</td>
        <td data-l="Status">${ostat(o.status)}</td><td data-l="Paid">${o.pay_method === 'cod' ? 'Cash on delivery' : o.pay_status === 'paid' ? 'Paid online' : 'Unpaid'}</td><td data-l="Total" class="right"><b>${inr(o.total)}</b></td></tr>`).join('')}</table>` : empty('No orders yet.')}</section>
    <aside class="card"><h2>Low stock</h2>${s.low_stock.length ? `<table class="table small">${s.low_stock.map((v) => `<tr><td>${esc(v.name)}<br><small class="muted">${esc(v.label)}</small></td><td class="right">${v.stock ? `<b>${v.stock}</b> left` : badge('Sold out', 'rejected')}</td></tr>`).join('')}</table>
      <a class="btn small" href="#/store-admin/inventory">Update stock</a>` : '<p class="muted">Everything has more than 3 in stock.</p>'}</aside></div>`;
  $$('[data-o]', box).forEach((r) => r.addEventListener('click', () => openOrder(r.dataset.o, () => overview(box))));
}

// ---------- Orders ----------
async function orders(box, query, reload) {
  const status = query?.get('status') || '';
  const qtxt = query?.get('q') || '';
  const list = await api(`/store/admin/orders?status=${encodeURIComponent(status)}&q=${encodeURIComponent(qtxt)}`);
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Orders</h2>
    <form id="of" class="row gap"><input name="q" value="${esc(qtxt)}" placeholder="Order number, name, email or phone" style="min-width:260px"><button class="btn">Search</button></form></div>
    <div class="seg small">${[['', 'All'], ['placed', 'New'], ['packed', 'Packed'], ['shipped', 'Shipped'], ['delivered', 'Delivered'], ['return_requested', 'Returns'], ['cancelled', 'Cancelled'], ['pending_payment', 'Awaiting payment']]
    .map(([k, l]) => `<a href="#/store-admin/orders${k ? '?status=' + k : ''}" class="${status === k ? 'on' : ''}">${l}</a>`).join('')}</div>
    ${list.length ? `<div class="table-wrap"><table class="table responsive"><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Payment</th><th>Status</th><th class="right">Total</th></tr></thead><tbody>
    ${list.map((o) => `<tr class="clickable" data-o="${o.id}"><td data-l="Order"><b>${esc(o.number)}</b><br><small class="muted">${esc(fmtDateTime(o.created_at))}</small></td>
      <td data-l="Customer">${esc(o.name)}<br><small class="muted">${esc(o.city)} · ${esc(o.phone)}</small></td><td data-l="Items">${o.items}</td>
      <td data-l="Payment">${o.pay_method === 'cod' ? 'Cash on delivery' : 'Online'} · ${esc({ paid: 'paid', unpaid: 'unpaid', refunded: 'refunded', failed: 'failed' }[o.pay_status])}</td>
      <td data-l="Status">${ostat(o.status)}</td><td data-l="Total" class="right"><b>${inr(o.total)}</b></td></tr>`).join('')}</tbody></table></div>` : empty('No orders match.')}</section>`;
  $('#of', box).addEventListener('submit', (e) => { e.preventDefault(); location.hash = `#/store-admin/orders?${new URLSearchParams({ ...(status ? { status } : {}), q: e.target.q.value })}`; });
  $$('[data-o]', box).forEach((r) => r.addEventListener('click', () => openOrder(r.dataset.o, reload)));
}

async function openOrder(id, reload) {
  const o = await api(`/store/admin/orders/${id}`);
  const next = NEXT[o.status] || [];
  const m = modal(`Order ${o.number}`, `
    <div class="row between wrap"><div>${ostat(o.status)} <span class="muted">${o.pay_method === 'cod' ? 'Cash on delivery' : 'Paid online'} · payment ${esc(o.pay_status)}</span></div><span class="muted">${esc(fmtDateTime(o.created_at))}</span></div>
    <div class="grid2"><div><h3>Items</h3><table class="table small">${o.items.map((i) => `<tr><td>${esc(i.name)}<br><small class="muted">${esc(i.variant || '')}</small></td><td>× ${i.qty}</td><td class="right">${inr(i.price * i.qty)}</td></tr>`).join('')}
      <tr><td colspan="2">Shipping</td><td class="right">${inr(o.shipping)}</td></tr><tr><td colspan="2"><b>Total</b></td><td class="right"><b>${inr(o.total)}</b></td></tr></table></div>
    <div><h3>Ship to</h3><p>${esc(o.name)}<br>${esc(o.address1)}${o.address2 ? '<br>' + esc(o.address2) : ''}<br>${esc(o.city)}, ${esc(o.state)} ${esc(o.pincode)}<br><a href="tel:${esc(o.phone)}">${esc(o.phone)}</a> · <a href="mailto:${esc(o.email)}">${esc(o.email)}</a></p>
      ${o.notes ? `<p class="notice">${esc(o.notes)}</p>` : ''}${o.gateway_payment_id ? `<p class="muted small">Razorpay payment ${esc(o.gateway_payment_id)}</p>` : ''}</div></div>
    <h3>History</h3><ul class="plain">${o.events.map((e) => `<li><b>${esc(OSTATUS[e.status]?.[0] || e.status)}</b> · <small class="muted">${esc(fmtDateTime(e.created_at))}${e.note ? ' · ' + esc(e.note) : ''}</small></li>`).join('')}</ul>
    ${next.length ? `<h3>Update</h3><div class="grid2">${field('Courier', input('carrier', o.carrier || '', 'placeholder="Delhivery, Blue Dart, India Post…"'))}${field('Tracking number', input('tracking_no', o.tracking_no || ''))}</div>
      ${field('Note for the customer', input('note', '', 'placeholder="Optional"'))}
      <div class="row gap wrap">${next.map((s) => `<button type="button" class="btn ${s === 'cancelled' ? 'ghost danger' : 'primary'}" data-next="${s}">${ACTION[s]}</button>`).join('')}</div>` : ''}
    ${o.status === 'return_requested' ? '<p class="notice">This customer asked to return the order. Decide in <a href="#/store-admin/returns">Returns</a>.</p>' : ''}
    <p style="margin-top:16px"><button type="button" class="btn small ghost" data-slip>Print packing slip</button></p>`, { wide: true });
  $$('[data-next]', m.el).forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.next === 'cancelled' && !(await confirmBox('Cancel this order? Stock goes back on sale and the customer is emailed.', 'Cancel order'))) return;
    try {
      await api(`/store/admin/orders/${o.id}`, { method: 'PUT', body: { status: b.dataset.next, carrier: $('[name=carrier]', m.el).value, tracking_no: $('[name=tracking_no]', m.el).value, note: $('[name=note]', m.el).value } });
      toast(`Order ${OSTATUS[b.dataset.next][0].toLowerCase()}. The customer was emailed.`); m.close(); reload?.();
    } catch (e) { toast(e.message, 'err'); }
  }));
  $('[data-slip]', m.el).addEventListener('click', () => {
    const w = window.open('', '_blank', 'width=720,height=900');
    if (!w) return toast('Allow pop-ups to print the slip.', 'err');
    w.document.write(`<!doctype html><title>Packing slip ${esc(o.number)}</title><style>body{font:14px system-ui;padding:32px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ccc;padding:8px;text-align:left}h1{margin:0 0 4px}</style>
      <h1>Swim Guru · Packing slip</h1><p>Order <b>${esc(o.number)}</b> · ${esc(fmtDateTime(o.created_at))} · ${o.pay_method === 'cod' ? `<b>Collect ${inr(o.total)} on delivery</b>` : 'Prepaid'}</p>
      <p><b>${esc(o.name)}</b><br>${esc(o.address1)}${o.address2 ? '<br>' + esc(o.address2) : ''}<br>${esc(o.city)}, ${esc(o.state)} ${esc(o.pincode)}<br>${esc(o.phone)}</p>
      <table><tr><th>Item</th><th>Option</th><th>Qty</th></tr>${o.items.map((i) => `<tr><td>${esc(i.name)}</td><td>${esc(i.variant || '')}</td><td>${i.qty}</td></tr>`).join('')}</table>`);
    w.document.close(); w.focus(); w.print();
  });
}

// ---------- Products ----------
async function products(box, _q, reload) {
  const [list, cats] = await Promise.all([api('/store/admin/products'), api('/store/admin/categories')]);
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Products (${list.length})</h2><button class="btn primary" id="add">Add a product</button></div>
    ${list.length ? `<div class="table-wrap"><table class="table responsive"><thead><tr><th></th><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map((p) => `<tr><td>${p.images[0] ? `<img src="${esc(thumb(p.images[0]))}" alt="" width="48" height="48" style="object-fit:cover;border-radius:4px">` : ''}</td>
      <td data-l="Product"><b>${esc(p.name)}</b><br><small class="muted">${p.variants.length} option${p.variants.length === 1 ? '' : 's'}</small></td><td data-l="Category">${esc(p.category_name || '–')}</td>
      <td data-l="Price">${inr(p.price)}${p.mrp ? ` <s class="muted">${inr(p.mrp)}</s>` : ''}</td><td data-l="Stock">${p.stock > 0 ? p.stock : badge('Sold out', 'rejected')}</td>
      <td data-l="Status">${p.active ? badge('On sale', 'active') : badge('Hidden')}${p.featured ? ' ' + badge('Featured', '') : ''}</td>
      <td class="right nowrap"><a class="btn small ghost" href="/store/${esc(p.slug)}" target="_blank" rel="noopener">View</a><button class="btn small ghost" data-ed="${p.id}">Edit</button><button class="btn small ghost danger" data-del="${p.id}">Delete</button></td></tr>`).join('')}
    </tbody></table></div>` : empty('No products yet.')}</section>`;
  $('#add', box).addEventListener('click', () => productForm({}, cats, reload));
  $$('[data-ed]', box).forEach((b) => b.addEventListener('click', () => productForm(list.find((p) => p.id === Number(b.dataset.ed)), cats, reload)));
  $$('[data-del]', box).forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('Delete this product? Products that were ordered before are hidden instead, so order history stays intact.'))) return;
    await api(`/store/admin/products/${b.dataset.del}`, { method: 'DELETE' }); toast('Deleted'); reload();
  }));
}

function productForm(p, cats, reload) {
  let images = [...(p.images || [])];
  let variants = (p.variants && p.variants.length ? p.variants : [{ label: 'Standard', stock: 0 }]).map((v) => ({ ...v }));
  const m = modal(p.id ? `Edit ${p.name}` : 'Add a product', `
    <div class="grid2">${field('Product name', input('name', p.name, 'required'))}${field('Category', select('category_id', [['', 'None'], ...cats.map((c) => [c.id, c.name])], p.category_id ?? ''))}
    ${field('Selling price (₹, incl. GST)', input('price', p.price ?? '', 'type="number" min="1" required'))}${field('MRP (₹)', input('mrp', p.mrp ?? '', 'type="number" min="0"'), 'Shows a strike-through price and the discount')}
    ${field('Brand', input('brand', p.brand ?? ''))}</div>
    ${field('Short description', `<textarea name="description" rows="2">${esc(p.description || '')}</textarea>`)}
    ${field('Details and care', `<textarea name="details" rows="4" placeholder="One point per line">${esc(p.details || '')}</textarea>`, 'One point per line')}
    <fieldset><legend>Photos</legend><div class="thumbs" id="thumbs"></div>
      <div class="row gap wrap" style="margin-top:8px"><label class="btn small"><input type="file" id="pf" accept="image/jpeg,image/png,image/webp" multiple hidden>Upload photos</label>
      <small class="muted">Square photos on a plain background work best. The first photo is the main one.</small></div></fieldset>
    <fieldset><legend>Sizes, colours and stock</legend><div class="table-wrap"><table class="table small"><thead><tr><th>Option</th><th>SKU</th><th>Stock</th><th>Price if different (₹)</th><th></th></tr></thead><tbody id="vb"></tbody></table></div>
      <button type="button" class="btn small" id="addv">Add an option</button></fieldset>
    <div class="row gap wrap">${check('active', 'On sale', p.active ?? 1)}${check('featured', 'Feature on the home page', p.featured)}</div>`, {
    wide: true, submitLabel: p.id ? 'Save product' : 'Create product',
    onSubmit: async (d) => {
      syncVariants();
      const body = { name: d.name, category_id: d.category_id, price: d.price, mrp: d.mrp, brand: d.brand, description: d.description, details: d.details, active: d.active, featured: d.featured, images, variants };
      if (p.id) await api(`/store/admin/products/${p.id}`, { method: 'PUT', body }); else await api('/store/admin/products', { method: 'POST', body });
      toast('Product saved'); reload();
    },
  });
  const drawThumbs = () => {
    $('#thumbs', m.el).innerHTML = images.map((src, i) => `<figure><img src="${esc(thumb(src))}" alt=""><button type="button" data-rm="${i}" aria-label="Remove photo">✕</button></figure>`).join('') || '<p class="muted">No photos yet.</p>';
    $$('[data-rm]', m.el).forEach((b) => b.addEventListener('click', () => { images.splice(Number(b.dataset.rm), 1); drawThumbs(); }));
  };
  const drawVariants = () => {
    $('#vb', m.el).innerHTML = variants.map((v, i) => `<tr data-i="${i}"><td><input data-k="label" value="${esc(v.label || '')}" placeholder="Medium / Blue"></td><td><input data-k="sku" value="${esc(v.sku || '')}"></td>
      <td><input data-k="stock" type="number" min="0" value="${v.stock ?? 0}" style="max-width:90px"></td><td><input data-k="price" type="number" min="0" value="${v.price ?? ''}" style="max-width:120px"></td>
      <td>${variants.length > 1 ? `<button type="button" class="btn small ghost danger" data-rv="${i}">✕</button>` : ''}</td></tr>`).join('');
    $$('[data-rv]', m.el).forEach((b) => b.addEventListener('click', () => { syncVariants(); variants.splice(Number(b.dataset.rv), 1); drawVariants(); }));
  };
  function syncVariants() {
    $$('#vb tr', m.el).forEach((tr) => { const v = variants[Number(tr.dataset.i)]; $$('[data-k]', tr).forEach((inp) => { v[inp.dataset.k] = inp.value; }); });
  }
  $('#addv', m.el).addEventListener('click', () => { syncVariants(); variants.push({ label: '', stock: 0 }); drawVariants(); });
  $('#pf', m.el).addEventListener('change', async (e) => {
    for (const f of e.target.files) {
      if (f.size > 4 * 1024 * 1024) { toast(`${f.name} is larger than 4 MB.`, 'err'); continue; }
      try { const r = await api('/store/admin/upload', { method: 'POST', body: { data: await fileToBase64(f) } }); images.push(r.url); drawThumbs(); }
      catch (err) { toast(err.message, 'err'); }
    }
    e.target.value = '';
  });
  drawThumbs(); drawVariants();
}

// ---------- Inventory ----------
async function inventory(box, _q, reload) {
  const rows = await api('/store/admin/inventory');
  box.innerHTML = `<section class="card"><h2>Inventory</h2><p class="muted">Type the stock you counted, or add a delivery with +. Orders take stock automatically; cancellations and returns put it back.</p>
    <div class="table-wrap"><table class="table responsive"><thead><tr><th>Product</th><th>Option</th><th>SKU</th><th>Sold</th><th>In stock</th><th></th></tr></thead><tbody>
    ${rows.map((v) => `<tr class="${v.active ? '' : 'muted'}"><td data-l="Product">${esc(v.name)}</td><td data-l="Option">${esc(v.label)}</td><td data-l="SKU"><small>${esc(v.sku || '')}</small></td><td data-l="Sold">${v.sold}</td>
      <td data-l="In stock"><input type="number" min="0" value="${v.stock}" data-v="${v.id}" style="max-width:100px" aria-label="Stock for ${esc(v.name)} ${esc(v.label)}"> ${v.stock <= 3 ? badge(v.stock ? 'Low' : 'Out', v.stock ? 'pending' : 'rejected') : ''}</td>
      <td class="right"><button class="btn small" data-save="${v.id}">Save</button></td></tr>`).join('')}</tbody></table></div></section>`;
  $$('[data-save]', box).forEach((b) => b.addEventListener('click', async () => {
    const inp = $(`[data-v="${b.dataset.save}"]`, box);
    try { await api(`/store/admin/variants/${b.dataset.save}/stock`, { method: 'PUT', body: { stock: inp.value } }); toast('Stock updated'); reload(); } catch (e) { toast(e.message, 'err'); }
  }));
}

// ---------- Returns ----------
async function returns(box, _q, reload) {
  const rows = await api('/store/admin/returns');
  const RS = { requested: ['New request', 'pending'], approved: ['Approved, awaiting refund', ''], rejected: ['Declined', 'rejected'], refunded: ['Refunded', 'active'] };
  box.innerHTML = `<section class="card"><h2>Returns and refunds</h2><p class="muted">Approve when the item comes back in good condition (stock is put back), then record the refund. Online payments are refunded from the Razorpay dashboard; cash-on-delivery orders by bank transfer.</p>
    ${rows.length ? `<div class="table-wrap"><table class="table responsive"><thead><tr><th>Order</th><th>Customer</th><th>Reason</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td data-l="Order"><b>${esc(r.number)}</b><br><small class="muted">${esc(fmtDateTime(r.created_at))}</small></td><td data-l="Customer">${esc(r.name)}<br><small class="muted">${esc(r.email)}</small></td>
      <td data-l="Reason">${esc(r.reason)}${r.note ? `<br><small class="muted">${esc(r.note)}</small>` : ''}</td><td data-l="Status">${badge(...RS[r.status])}${r.refund_amount && r.status === 'refunded' ? ' ' + inr(r.refund_amount) : ''}</td>
      <td class="right nowrap">${r.status === 'requested' ? `<button class="btn small primary" data-rt="${r.id}" data-to="approved">Approve</button><button class="btn small ghost" data-rt="${r.id}" data-to="rejected">Decline</button>` : ''}
        ${r.status === 'approved' ? `<button class="btn small primary" data-rt="${r.id}" data-to="refunded" data-amt="${r.total}">Record refund</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : empty('No return requests.')}</section>`;
  $$('[data-rt]', box).forEach((b) => b.addEventListener('click', () => {
    const to = b.dataset.to;
    modal({ approved: 'Approve return', rejected: 'Decline return', refunded: 'Record refund' }[to], `${to === 'refunded' ? field('Refund amount (₹)', input('refund_amount', b.dataset.amt, 'type="number" min="0" required')) : ''}${field('Note for the record', input('note', ''))}`, {
      submitLabel: 'Confirm', onSubmit: async (d) => { await api(`/store/admin/returns/${b.dataset.rt}`, { method: 'PUT', body: { status: to, ...d } }); toast('Updated'); reload(); },
    });
  }));
}

// ---------- Report ----------
async function report(box, query) {
  const from = query?.get('from') || new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10), to = query?.get('to') || today();
  const r = await api(`/store/admin/report?from=${from}&to=${to}`);
  const max = Math.max(1, ...r.by_day.map((d) => d.revenue));
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Sales report</h2>
    <form id="rf" class="row gap wrap"><input type="date" name="from" value="${r.from}"><input type="date" name="to" value="${r.to}"><button class="btn">Show</button><button type="button" class="btn ghost" id="csv">Download CSV</button></form></div>
    <div class="kpi"><div class="stat"><b>${inr(r.revenue)}</b><span>Revenue</span></div><div class="stat"><b>${r.orders}</b><span>Orders</span></div><div class="stat"><b>${inr(r.aov)}</b><span>Average order</span></div><div class="stat"><b>${inr(r.shipping)}</b><span>Shipping charged</span></div></div>
    <h3>Revenue by day</h3>${r.by_day.length ? `<div class="bar-chart" role="img" aria-label="Revenue by day">${r.by_day.map((d) => `<div style="height:${Math.round((d.revenue / max) * 100)}%" data-tip="${esc(d.day)}: ${inr(d.revenue)}"></div>`).join('')}</div>` : empty('No sales in this period.')}
    <div class="grid2"><div><h3>Best sellers</h3><table class="table small">${r.by_product.map((p) => `<tr><td>${esc(p.name)}</td><td class="right">${p.qty} sold</td><td class="right"><b>${inr(p.revenue)}</b></td></tr>`).join('') || '<tr><td>None</td></tr>'}</table></div>
    <div><h3>By payment</h3><table class="table small">${r.by_method.map((m) => `<tr><td>${m.pay_method === 'cod' ? 'Cash on delivery' : 'Online'}</td><td class="right">${m.orders} orders</td><td class="right"><b>${inr(m.revenue)}</b></td></tr>`).join('') || '<tr><td>None</td></tr>'}</table></div></div></section>`;
  $('#rf', box).addEventListener('submit', (e) => { e.preventDefault(); location.hash = `#/store-admin/report?from=${e.target.from.value}&to=${e.target.to.value}`; });
  $('#csv', box).addEventListener('click', () => {
    const csv = [['Day', 'Orders', 'Revenue'], ...r.by_day.map((d) => [d.day, d.orders, d.revenue])].map((l) => l.join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `sales-${r.from}-to-${r.to}.csv`; a.click();
  });
}

// ---------- Categories ----------
async function categories(box, _q, reload) {
  const cats = await api('/store/admin/categories');
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Categories</h2><button class="btn primary" id="add">Add a category</button></div>
    <table class="table">${cats.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td>${c.n} product${c.n === 1 ? '' : 's'}</td><td>Order ${c.sort}</td>
      <td class="right nowrap"><button class="btn small ghost" data-ed="${c.id}">Edit</button><button class="btn small ghost danger" data-del="${c.id}">Delete</button></td></tr>`).join('')}</table></section>`;
  const form = (c = {}) => `<div class="grid2">${field('Name', input('name', c.name, 'required'))}${field('Order in the menu', input('sort', c.sort ?? 0, 'type="number"'))}</div>`;
  $('#add', box).addEventListener('click', () => modal('Add a category', form(), { onSubmit: async (d) => { await api('/store/admin/categories', { method: 'POST', body: d }); toast('Added'); reload(); } }));
  $$('[data-ed]', box).forEach((b) => b.addEventListener('click', () => { const c = cats.find((x) => x.id === Number(b.dataset.ed)); modal('Edit category', form(c), { onSubmit: async (d) => { await api(`/store/admin/categories/${c.id}`, { method: 'PUT', body: d }); toast('Saved'); reload(); } }); }));
  $$('[data-del]', box).forEach((b) => b.addEventListener('click', async () => { if (!(await confirmBox('Delete this category? Its products stay, without a category.'))) return; await api(`/store/admin/categories/${b.dataset.del}`, { method: 'DELETE' }); reload(); }));
}
