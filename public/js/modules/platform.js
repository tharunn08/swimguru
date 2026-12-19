// Super Admin: platform overview, academies (approve, feature, create with admin login), enquiries, payments, audit log, settings.
import { api, esc, $, $$, toast, modal, confirmBox, field, input, select, check, badge, empty, inr, fmtDate, fmtDateTime, tabs, ROLE_LABEL } from '../ui.js';

const TABS = [['', 'Overview'], ['academies', 'Academies'], ['enquiries', 'Enquiries'], ['payments', 'Payments'], ['audit', 'Audit log'], ['settings', 'Settings']];
const ORG_STATUS = { active: ['Active', 'active'], pending: ['Waiting for approval', 'pending'], suspended: ['Suspended', 'rejected'] };

export async function render(view, { tab = '', query }) {
  view.innerHTML = `<div class="page wide"><h1>Platform</h1>${tabs('/platform', TABS, tab)}<div id="pv"></div></div>`;
  const box = $('#pv', view);
  const go = { '': overview, academies, enquiries, payments, audit, settings }[tab] || overview;
  await go(box, query, () => render(view, { tab, query }));
}

async function overview(box) {
  const s = await api('/platform/stats');
  const stat = (n, label, href, warn) => `<a class="stat ${warn ? 'warn' : ''}" href="${href}"><b>${n ?? 0}</b><span>${label}</span></a>`;
  box.innerHTML = `
    ${s.organizations.pending ? `<div class="notice">${s.organizations.pending} academ${s.organizations.pending === 1 ? 'y is' : 'ies are'} waiting for approval. <a href="#/platform/academies">Review</a></div>` : ''}
    <div class="kpi">
      ${stat(s.organizations.active, 'Active academies', '#/platform/academies')}
      ${stat(s.branches, 'Pools', '#/platform/academies')}
      ${stat(s.swimmers, 'Active swimmers', '#/swimmers')}
      ${stat(s.coaches, 'Coaches', '#/users')}
      ${stat(s.memberships.active, 'Active memberships', '#/academy')}
      ${stat(inr(s.memberships.collected), 'Fees collected (active)', '#/platform/payments')}
      ${stat(s.competitions.live, 'Meets open or racing', '#/competitions')}
      ${stat(inr(s.orders.revenue), 'Store revenue (paid)', '#/store-admin/report')}
      ${stat(s.orders.to_ship, 'Orders to ship', '#/store-admin/orders', s.orders.to_ship)}
      ${stat(s.enquiries_new, 'New enquiries', '#/platform/enquiries', s.enquiries_new)}
    </div>
    <div class="grid-main">
      <section class="card"><div class="row between"><h2>Recent activity</h2><a href="#/platform/audit">Full audit log</a></div>
        ${s.recent_audit.length ? `<table class="table small">${s.recent_audit.map((a) => `<tr><td class="nowrap">${esc(fmtDateTime(a.created_at))}</td><td>${esc(a.user_name || 'System')}</td><td><code>${esc(a.action)}</code></td><td class="muted">${esc(a.detail || '')}</td></tr>`).join('')}</table>` : empty('Nothing yet.')}
      </section>
      <aside class="card"><h2>Logins by role</h2>
        <table class="table small">${s.users_by_role.map((r) => `<tr><td>${esc(ROLE_LABEL[r.role] || r.role)}</td><td class="right"><b>${r.n}</b></td></tr>`).join('')}</table>
        <div class="row gap wrap" style="margin-top:12px"><a class="btn small primary" href="#/users?new=1">Create a login</a><a class="btn small" href="#/competitions">Set up a meet</a></div>
      </aside>
    </div>`;
}

const orgForm = (o = {}, isNew = false) => `<div class="grid2">
  ${field('Academy name', input('name', o.name, 'required'))}${field('Type', select('kind', [['academy', 'Academy'], ['club', 'Club'], ['school', 'School'], ['federation', 'Federation / association']], o.kind || 'academy'))}
  ${field('City', input('city', o.city))}${field('Teaching since (year)', input('founded', o.founded, 'type="number" min="1950" max="2100"'))}
  ${field('Public email', input('email', o.email, 'type="email"'), 'Trial requests and enrolment emails go here')}${field('Phone', input('phone', o.phone, 'type="tel"'))}
  ${field('Website', input('website', o.website, 'type="url" placeholder="https://"'))}${field('Cover photo URL', input('cover_url', o.cover_url, 'placeholder="/uploads/... or https://..."'))}</div>
  ${field('One-line description', input('tagline', o.tagline, 'maxlength="140"'))}
  ${field('About the academy', `<textarea name="about" rows="5">${esc(o.about || '')}</textarea>`, 'Shown on the public academy page. Leave a blank line between paragraphs.')}
  ${isNew ? `<fieldset><legend>Academy admin login (optional)</legend><div class="grid3">${field('Name', input('admin_name', ''))}${field('Email', input('admin_email', '', 'type="email"'))}${field('Password', input('admin_password', '', 'minlength="8" autocomplete="off"'), 'At least 8 characters')}</div></fieldset>` : ''}
  <div class="row gap wrap">${check('featured', 'Feature on the home page', o.featured)}${isNew ? check('pending', 'Keep hidden until approved', false) : ''}</div>`;

async function academies(box, _q, reload) {
  const orgs = await api('/organizations');
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Academies (${orgs.length})</h2><button class="btn primary" id="add">Add an academy</button></div>
    ${orgs.length ? `<div class="table-wrap"><table class="table responsive"><thead><tr><th>Academy</th><th>City</th><th>Status</th><th>Pools</th><th>Programmes</th><th>Students</th><th>Admin login</th><th></th></tr></thead><tbody>
    ${orgs.map((o) => `<tr><td data-l="Academy"><b>${esc(o.name)}</b>${o.featured ? ' ' + badge('Featured', 'active') : ''}</td><td data-l="City">${esc(o.city || '')}</td>
      <td data-l="Status">${badge(...ORG_STATUS[o.status])}</td><td data-l="Pools">${o.branches}</td><td data-l="Programmes">${o.programs}</td><td data-l="Students">${o.students}</td>
      <td data-l="Admin">${esc(o.admin_email || '–')}</td>
      <td class="right nowrap">${o.status !== 'active' ? `<button class="btn small primary" data-st="${o.id}" data-to="active">Approve</button>` : `<button class="btn small ghost" data-st="${o.id}" data-to="suspended">Suspend</button>`}
        <a class="btn small" href="#/academy?org=${o.id}">Manage</a><a class="btn small ghost" href="/academies/${esc(o.slug)}" target="_blank" rel="noopener">View page</a>
        <button class="btn small ghost" data-ed="${o.id}">Edit</button><button class="btn small ghost danger" data-del="${o.id}">Delete</button></td></tr>`).join('')}
    </tbody></table></div>` : empty('No academies yet. Add the first one.')}</section>`;
  $('#add', box).addEventListener('click', () => modal('Add an academy', orgForm({}, true), {
    wide: true, submitLabel: 'Create academy',
    onSubmit: async (d) => { await api('/organizations', { method: 'POST', body: { ...d, status: d.pending ? 'pending' : 'active' } }); toast('Academy created'); reload(); },
  }));
  $$('[data-st]', box).forEach((b) => b.addEventListener('click', async () => {
    await api(`/organizations/${b.dataset.st}`, { method: 'PUT', body: { status: b.dataset.to } });
    toast(b.dataset.to === 'active' ? 'Academy approved and visible' : 'Academy suspended and hidden'); reload();
  }));
  $$('[data-ed]', box).forEach((b) => b.addEventListener('click', () => {
    const o = orgs.find((x) => x.id === Number(b.dataset.ed));
    modal(`Edit ${o.name}`, orgForm(o), { wide: true, onSubmit: async (d) => { await api(`/organizations/${o.id}`, { method: 'PUT', body: d }); toast('Saved'); reload(); } });
  }));
  $$('[data-del]', box).forEach((b) => b.addEventListener('click', async () => {
    const o = orgs.find((x) => x.id === Number(b.dataset.del));
    if (!(await confirmBox(`Delete ${o.name} with all its pools, programmes, batches and memberships? This cannot be undone.`))) return;
    await api(`/organizations/${o.id}`, { method: 'DELETE' }); toast('Academy deleted'); reload();
  }));
}

export function enquiryTable(list, reload) {
  const KIND = { trial: 'Free trial', contact: 'Contact', listing: 'Academy listing', support: 'Support' };
  const html = list.length ? `<div class="table-wrap"><table class="table responsive"><thead><tr><th>Received</th><th>Type</th><th>Name</th><th>Contact</th><th>About</th><th>Message</th><th>Status</th></tr></thead><tbody>
    ${list.map((e) => `<tr><td data-l="Received" class="nowrap">${esc(fmtDateTime(e.created_at))}</td><td data-l="Type">${esc(KIND[e.kind])}</td><td data-l="Name"><b>${esc(e.name)}</b></td>
      <td data-l="Contact">${e.phone ? `<a href="tel:${esc(e.phone)}">${esc(e.phone)}</a><br>` : ''}${e.email ? `<a href="mailto:${esc(e.email)}">${esc(e.email)}</a>` : ''}</td>
      <td data-l="About">${esc([e.org_name, e.program_name].filter(Boolean).join(' · ') || '–')}</td><td data-l="Message">${esc(e.message || '')}</td>
      <td data-l="Status">${select('st', [['new', 'New'], ['contacted', 'Contacted'], ['closed', 'Closed']], e.status, `data-enq="${e.id}"`)}</td></tr>`).join('')}
    </tbody></table></div>` : empty('No enquiries yet.');
  return { html, bind: (root) => $$('[data-enq]', root).forEach((s) => s.addEventListener('change', async () => {
    await api(`/enquiries/${s.dataset.enq}`, { method: 'PUT', body: { status: s.value } }); toast('Updated'); reload?.();
  })) };
}
async function enquiries(box, _q, reload) {
  const t = enquiryTable(await api('/enquiries'), reload);
  box.innerHTML = `<section class="card"><h2>Enquiries</h2><p class="muted">Free-trial requests, contact messages and academy listing requests from the website. Trial requests are also emailed to the academy.</p>${t.html}</section>`;
  t.bind(box);
}

async function payments(box) {
  const rows = await api('/platform/payments');
  const PUR = { order: 'Store order', membership: 'Membership fee', competition: 'Meet entry' };
  const total = rows.filter((r) => r.status === 'paid').reduce((a, r) => a + r.amount, 0);
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Payments</h2><span class="muted">Received: <b>${inr(total)}</b></span></div>
    <p class="muted">Online payments through Razorpay, cash-on-delivery orders and fees recorded by academies at the front desk.</p>
    ${rows.length ? `<div class="table-wrap"><table class="table responsive"><thead><tr><th>Date</th><th>For</th><th>Reference</th><th>Method</th><th>Status</th><th class="right">Amount</th></tr></thead><tbody>
    ${rows.map((p) => `<tr><td data-l="Date" class="nowrap">${esc(fmtDateTime(p.created_at))}</td><td data-l="For">${esc(PUR[p.purpose] || p.purpose)}</td><td data-l="Reference">${esc(p.ref_label || '#' + p.ref_id)}${p.gateway_payment_id ? `<br><small class="muted">${esc(p.gateway_payment_id)}</small>` : ''}</td>
      <td data-l="Method">${esc({ razorpay: 'Razorpay', cod: 'Cash on delivery', cash: 'Cash', upi: 'UPI', card: 'Card', bank: 'Bank transfer' }[p.method] || p.method)}</td>
      <td data-l="Status">${badge({ paid: 'Paid', created: 'Pending', failed: 'Failed', refunded: 'Refunded' }[p.status], { paid: 'active', created: 'pending', failed: 'rejected', refunded: '' }[p.status])}</td>
      <td data-l="Amount" class="right"><b>${inr(p.amount)}</b></td></tr>`).join('')}</tbody></table></div>` : empty('No payments yet.')}</section>`;
}

async function audit(box, query) {
  const q = query?.get('q') || '';
  const rows = await api('/platform/audit' + (q ? `?q=${encodeURIComponent(q)}` : ''));
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Audit log</h2>
    <form id="af" class="row gap"><input name="q" value="${esc(q)}" placeholder="Search action, person or detail" style="min-width:260px"><button class="btn">Search</button></form></div>
    <p class="muted">Every change made in the portals: who, what and when. Race time changes are also in each meet's change log.</p>
    ${rows.length ? `<div class="table-wrap"><table class="table responsive small"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Detail</th><th>IP</th></tr></thead><tbody>
    ${rows.map((a) => `<tr><td data-l="When" class="nowrap">${esc(fmtDateTime(a.created_at))}</td><td data-l="Who">${esc(a.user_name || 'System')}<br><small class="muted">${esc(a.user_email || '')}</small></td>
      <td data-l="Action"><code>${esc(a.action)}</code></td><td data-l="Record">${esc(a.entity || '')}${a.entity_id ? ' #' + a.entity_id : ''}</td><td data-l="Detail">${esc(a.detail || '')}</td><td data-l="IP"><small>${esc(a.ip || '')}</small></td></tr>`).join('')}
    </tbody></table></div>` : empty('No matching entries.')}</section>`;
  $('#af', box).addEventListener('submit', (e) => { e.preventDefault(); location.hash = `#/platform/audit?q=${encodeURIComponent(e.target.q.value)}`; });
}

async function settings(box, _q, reload) {
  const { settings: s, razorpay, smtp, webhook } = await api('/platform/settings');
  const status = (ok, on, off) => `<li>${ok ? badge('Connected', 'active') : badge('Not set', 'pending')} ${ok ? on : off}</li>`;
  box.innerHTML = `<div class="grid-main"><section class="card"><h2>Site settings</h2>
    <form id="sf">
      <div class="grid2">${field('Site name', input('site_name', s.site_name, 'required'))}${field('Support email', input('support_email', s.support_email, 'type="email" required'), 'Shown in the footer; new orders and enquiries are sent here')}
      ${field('Support phone', input('support_phone', s.support_phone, 'type="tel"'), 'Leave empty to hide it')}${field('Cities', input('city_list', s.city_list), 'Comma separated')}
      ${field('Shipping fee (₹)', input('shipping_fee', s.shipping_fee, 'inputmode="numeric" required'))}${field('Free shipping from (₹)', input('free_shipping_over', s.free_shipping_over, 'inputmode="numeric"'), '0 = never free')}</div>
      <div class="row gap wrap">${check('cod_enabled', 'Offer cash on delivery', s.cod_enabled === '1')}${check('store_open', 'Store accepts orders', s.store_open === '1')}</div>
      <button class="btn primary" style="margin-top:12px">Save settings</button>
    </form></section>
    <aside class="card"><h2>Connections</h2><ul class="plain">
      ${status(razorpay, 'Razorpay online payments', 'Razorpay: set <code>RAZORPAY_KEY_ID</code> and <code>RAZORPAY_KEY_SECRET</code> in the hosting environment')}
      ${status(webhook, 'Razorpay webhook', 'Webhook: add <code>https://swimguru.in/api/payments/webhook</code> in Razorpay and set <code>RAZORPAY_WEBHOOK_SECRET</code>')}
      ${status(smtp, 'Email (SMTP)', 'Email: set <code>SMTP_HOST</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code>, <code>MAIL_FROM</code>')}
    </ul><p class="muted">Keys live in the hosting environment variables, never in this screen, so they cannot leak through the browser.</p></aside></div>`;
  $('#sf', box).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const d = Object.fromEntries(['site_name', 'support_email', 'support_phone', 'city_list', 'shipping_fee', 'free_shipping_over'].map((k) => [k, f[k].value]));
    d.cod_enabled = f.cod_enabled.checked; d.store_open = f.store_open.checked;
    try { await api('/platform/settings', { method: 'PUT', body: d }); toast('Settings saved'); reload(); } catch (err) { toast(err.message, 'err'); }
  });
}
