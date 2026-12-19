// Families: classes & fees (memberships, online payment, attendance), online enrolment into a batch, and store orders.
import { api, esc, $, $$, toast, modal, confirmBox, field, input, select, badge, empty, inr, fmtDate, fmtDateTime, today, loadScript } from '../ui.js';
import { state } from '../app.js';

const t12 = (t) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const MSTATUS = { active: ['Active', 'active'], pending: ['Waiting for the academy', 'pending'], expired: ['Ended', ''], cancelled: ['Cancelled', 'rejected'] };

export async function render(view, { pattern, query }) {
  if (pattern === '/enrol') return enrol(view, query);
  if (pattern === '/orders') return orders(view);
  return memberships(view);
}

// Opens Razorpay for a membership fee and confirms it on the server.
async function payMembership(m, done) {
  try {
    const order = await api(`/payments/membership/${m.id}`, { method: 'POST' });
    await loadScript('https://checkout.razorpay.com/v1/checkout.js');
    const rz = new window.Razorpay({
      key: order.key, order_id: order.order_id, amount: order.amount, currency: 'INR', name: 'Swim Guru', description: order.description, prefill: order.prefill, theme: { color: '#0e5a6b' },
      handler: async (resp) => {
        try { await api(`/payments/membership/${m.id}/verify`, { method: 'POST', body: resp }); toast('Payment received. Thank you.'); done(); }
        catch (e) { toast(e.message, 'err'); }
      },
    });
    rz.on('payment.failed', (r) => toast(r?.error?.description || 'The payment failed. You were not charged.', 'err'));
    rz.open();
  } catch (e) { toast(e.message, 'err'); }
}

async function memberships(view) {
  const [list, swimmers, cfg] = await Promise.all([api('/memberships'), api('/swimmers'), api('/public/config')]);
  const att = {};
  await Promise.all(swimmers.map(async (s) => { att[s.id] = await api(`/swimmers/${s.id}/attendance`).catch(() => null); }));
  const current = list.filter((m) => ['active', 'pending'].includes(m.status));
  const past = list.filter((m) => !['active', 'pending'].includes(m.status));
  const card = (m) => `<div class="card"><div class="row between wrap"><h3>${esc(m.first_name)} · ${esc(m.program_name)}</h3>${badge(...MSTATUS[m.status])}</div>
    <p class="muted">${esc(m.org_name)} · ${esc(m.branch_name || '')}${m.area ? ', ' + esc(m.area) : ''}<br>${esc(m.batch_name)} · ${esc(m.days.replace(/,/g, ', '))} · ${esc(t12(m.start_time))}–${esc(t12(m.end_time))}</p>
    <p>${esc(fmtDate(m.start_date))}${m.end_date ? ' to ' + esc(fmtDate(m.end_date)) : ''} · <b>${inr(m.amount)}</b> ${m.paid ? badge('Paid', 'active') : badge('Fee due', 'pending')}</p>
    <div class="row gap wrap">${!m.paid && m.amount && cfg.razorpay && m.status !== 'cancelled' ? `<button class="btn primary" data-pay="${m.id}">Pay ${inr(m.amount)} online</button>` : ''}
      ${!m.paid && !cfg.razorpay ? '<span class="muted">Pay the fee at the academy front desk.</span>' : ''}
      ${m.status === 'pending' ? `<button class="btn ghost danger" data-cancel="${m.id}">Withdraw request</button>` : ''}
      <a class="btn ghost" href="/academies/${esc(m.org_slug)}" target="_blank" rel="noopener">Academy page</a></div></div>`;
  view.innerHTML = `<div class="page"><div class="row between wrap"><h1>Classes & fees</h1><a class="btn primary" href="/academies">Find a class</a></div>
    ${current.length ? `<div class="cards">${current.map(card).join('')}</div>` : `<div class="card center"><h2>No classes yet</h2><p>Find an academy near you, pick a batch and enrol online. Most academies offer a free trial first.</p><a class="btn primary" href="/academies">Browse academies</a></div>`}
    ${swimmers.length ? `<h2>Attendance</h2><div class="cards">${swimmers.map((s) => { const a = att[s.id]; return `<div class="card"><div class="row between"><h3>${esc(s.first_name)} ${esc(s.last_name)}</h3>${a?.rate != null ? `<b>${a.rate}%</b>` : ''}</div>
      ${a?.rows?.length ? `<table class="table small">${a.rows.slice(0, 8).map((r) => `<tr><td>${esc(fmtDate(r.date))}</td><td>${esc(r.batch_name)}</td><td class="right">${badge({ P: 'Present', A: 'Absent', L: 'Late' }[r.status], { P: 'active', A: 'rejected', L: 'pending' }[r.status])}</td></tr>`).join('')}</table>` : '<p class="muted">No sessions marked yet.</p>'}</div>`; }).join('')}</div>` : ''}
    ${past.length ? `<h2>Earlier classes</h2><div class="cards">${past.map(card).join('')}</div>` : ''}</div>`;
  $$('[data-pay]', view).forEach((b) => b.addEventListener('click', () => payMembership(list.find((m) => m.id === Number(b.dataset.pay)), () => memberships(view))));
  $$('[data-cancel]', view).forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('Withdraw this enrolment request?', 'Withdraw'))) return;
    await api(`/memberships/${b.dataset.cancel}`, { method: 'PUT', body: { status: 'cancelled' } }); toast('Request withdrawn'); memberships(view);
  }));
}

async function enrol(view, query) {
  const id = Number(query.get('batch'));
  if (!id) { location.hash = '#/memberships'; return; }
  let b;
  try { b = await api(`/batches/${id}/public`); } catch (e) { view.innerHTML = `<div class="page narrow"><div class="card"><h1>Batch not available</h1><p>${esc(e.message)}</p><a class="btn" href="/academies">Find another class</a></div></div>`; return; }
  const [swimmers, cfg] = await Promise.all([api('/swimmers'), api('/public/config')]);
  const isFamily = ['parent', 'swimmer'].includes(state.user.role);
  view.innerHTML = `<div class="page narrow"><a class="back" href="/academies/${esc(b.org_slug)}">← ${esc(b.org_name)}</a>
    <div class="card"><h1>Enrol in ${esc(b.program_name)}</h1>
      <p class="muted">${esc(b.org_name)} · ${esc(b.branch_name || '')}${b.area ? ', ' + esc(b.area) : ''}<br>${esc(b.name)} · ${esc(b.days.replace(/,/g, ', '))} · ${esc(t12(b.start_time))}–${esc(t12(b.end_time))}<br>
      Ages ${b.age_min ?? 0}${b.age_max ? '–' + b.age_max : '+'} · ${b.sessions_per_week} sessions a week · <b>${inr(b.fee)}</b> ${{ month: 'a month', quarter: 'a quarter', term: 'a term', year: 'a year', once: 'one-time' }[b.fee_period]}</p>
      ${b.seats_left ? `<p>${b.seats_left} seat${b.seats_left === 1 ? '' : 's'} left.</p>` : '<p class="notice">This batch is full. Choose another time on the academy page.</p>'}
      ${!isFamily ? '<p class="notice">Enrolment is done from a parent or swimmer login. Staff add students in the academy portal.</p>' : b.seats_left ? `
      <form id="ef">
        ${swimmers.length ? field('Swimmer', select('swimmer_id', swimmers.map((s) => [s.id, `${s.first_name} ${s.last_name} (age ${s.age})`]), swimmers[0].id)) : '<p class="notice">Add the swimmer first.</p>'}
        ${state.user.role === 'parent' ? '<p><button type="button" class="btn small ghost" id="addsw">Add another child</button></p>' : ''}
        ${field('First class on or after', input('start_date', today(), `type="date" min="${today()}"`))}
        <fieldset><legend>Payment</legend><div class="seg">
          ${cfg.razorpay && b.fee ? '<label><input type="radio" name="pay_method" value="razorpay" checked> Pay online now (UPI, card, netbanking)</label>' : ''}
          <label><input type="radio" name="pay_method" value="at_academy" ${cfg.razorpay && b.fee ? '' : 'checked'}> Pay at the academy</label></div></fieldset>
        <button class="btn primary block big" ${swimmers.length ? '' : 'disabled'}>Enrol</button>
        <p class="muted small">The academy confirms your place within one working day. You can withdraw the request before then.</p>
      </form>` : ''}</div></div>`;
  $('#addsw', view)?.addEventListener('click', () => modal('Add a child', `<div class="grid2">${field('First name', input('first_name', '', 'required'))}${field('Last name', input('last_name', '', 'required'))}
    ${field('Date of birth', input('dob', '', 'type="date" required'))}${field('Gender', select('gender', [['F', 'Girl'], ['M', 'Boy']], 'F'))}</div>
    ${field('Medical notes', '<textarea name="medical_notes" rows="2" placeholder="Asthma, allergies, anything the coach should know"></textarea>')}`, {
    submitLabel: 'Add child', onSubmit: async (d) => { await api('/swimmers', { method: 'POST', body: d }); toast('Child added'); enrol(view, query); },
  }));
  $('#ef', view)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const pay = f.querySelector('[name=pay_method]:checked')?.value;
    const btn = f.querySelector('button.primary'); btn.disabled = true;
    try {
      const r = await api('/memberships', { method: 'POST', body: { batch_id: b.id, swimmer_id: f.swimmer_id.value, start_date: f.start_date.value, pay_method: pay } });
      if (pay === 'razorpay') {
        await payMembership({ id: r.id }, () => { location.hash = '#/memberships'; });
        btn.disabled = false;
        toast('Request sent. Complete the payment to confirm your place.');
      } else { toast('Request sent to the academy'); location.hash = '#/memberships'; }
    } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
  });
}

async function orders(view) {
  const list = await api('/store/my-orders');
  const email = encodeURIComponent(state.user.email);
  view.innerHTML = `<div class="page"><div class="row between wrap"><h1>My orders</h1><a class="btn" href="/store">Shop swim gear</a></div>
    ${list.length ? `<div class="card"><table class="table responsive"><thead><tr><th>Order</th><th>Placed</th><th>Status</th><th class="right">Total</th><th></th></tr></thead><tbody>
    ${list.map((o) => `<tr><td data-l="Order"><b>${esc(o.number)}</b></td><td data-l="Placed">${esc(fmtDateTime(o.created_at))}</td><td data-l="Status">${esc(o.status_label)}</td><td data-l="Total" class="right">${inr(o.total)}</td>
      <td class="right"><a class="btn small" href="/track?order=${encodeURIComponent(o.number)}&email=${email}">Track</a></td></tr>`).join('')}</tbody></table></div>` : empty('No orders on this email yet.')}</div>`;
}
