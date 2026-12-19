// Academy portal: overview, pools, programmes, batches, coaches, students & memberships, attendance, fees, enquiries, public profile.
// Academy Admins see their own academy; the Super Admin picks one (?org=ID). Academy coaches use the attendance screen.
import { api, esc, $, $$, toast, modal, confirmBox, field, input, select, check, badge, empty, inr, fmtDate, today, fileToBase64 } from '../ui.js';
import { state } from '../app.js';
import { enquiryTable } from './platform.js';

const LEVELS = [['toddler', 'Parent & toddler'], ['learn', 'Learn to swim'], ['beginner', 'Beginner'], ['intermediate', 'Stroke development'], ['advanced', 'Advanced technique'], ['competitive', 'Competitive squad'], ['adult', 'Adult lessons'], ['fitness', 'Lap & fitness']];
const PERIODS = [['month', 'Every month'], ['quarter', 'Every 3 months'], ['term', 'Every term (4 months)'], ['year', 'Every year'], ['once', 'One-time']];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TABS = [['', 'Overview'], ['students', 'Students'], ['attendance', 'Attendance'], ['batches', 'Batches'], ['programmes', 'Programmes'], ['pools', 'Pools'], ['coaches', 'Coaches'], ['fees', 'Fees'], ['enquiries', 'Enquiries'], ['profile', 'Public page']];
const MSTATUS = { active: ['Active', 'active'], pending: ['To confirm', 'pending'], expired: ['Expired', ''], cancelled: ['Cancelled', 'rejected'] };
const PAY = [['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card'], ['bank', 'Bank transfer'], ['razorpay', 'Online (Razorpay)']];
const t12 = (t) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const lvl = (k) => LEVELS.find((x) => x[0] === k)?.[1] || k;

export async function render(view, { tab = '', query, pattern }) {
  const u = state.user;
  if (pattern === '/attendance') tab = 'attendance';
  const orgParam = u.role === 'admin' ? query.get('org') : null;
  if (u.role === 'admin' && !orgParam) return pickAcademy(view);
  const q = orgParam ? `?org=${orgParam}` : '';
  const org = await api('/org' + q);
  const tabsHtml = u.role === 'coach' ? '' : `<nav class="seg small tabsbar" aria-label="Sections">${TABS.map(([k, l]) => `<a href="#/academy${k ? '/' + k : ''}${q}" class="${tab === k ? 'on' : ''}">${l}</a>`).join('')}</nav>`;
  view.innerHTML = `<div class="page wide"><div class="row between wrap"><h1>${esc(org.name)}</h1>
    <div class="row gap">${org.status !== 'active' ? badge(org.status === 'pending' ? 'Waiting for approval' : 'Suspended', 'pending') : ''}<a class="btn small ghost" href="/academies/${esc(org.slug)}" target="_blank" rel="noopener">View public page</a>
    ${u.role === 'admin' ? '<a class="btn small ghost" href="#/academy">Switch academy</a>' : ''}</div></div>${tabsHtml}<div id="av"></div></div>`;
  const ctx = { org, q, box: $('#av', view), reload: () => render(view, { tab, query, pattern }) };
  const fn = { '': overview, students, attendance, batches, programmes, pools, coaches, fees, enquiries, profile }[tab] || overview;
  await fn(ctx);
}

async function pickAcademy(view) {
  const orgs = await api('/organizations');
  view.innerHTML = `<div class="page"><h1>Academies</h1><p class="muted">Choose an academy to manage its pools, programmes, batches, students and fees.</p>
    <div class="cards">${orgs.map((o) => `<a class="card link" href="#/academy?org=${o.id}"><div class="row between"><h3>${esc(o.name)}</h3>${o.status === 'active' ? '' : badge(o.status, 'pending')}</div>
      <p class="muted">${esc(o.city || '')} · ${o.branches} pools · ${o.programs} programmes · ${o.students} students</p><span class="more">Manage</span></a>`).join('') || empty('No academies yet.')}</div>
    <p><a class="btn primary" href="#/platform/academies">Add an academy</a></p></div>`;
}

async function overview({ org, q, box }) {
  const s = org.stats;
  const dn = DAYS[(new Date().getDay() + 6) % 7];
  const todays = org.batches.filter((b) => b.active && b.days.split(',').includes(dn));
  box.innerHTML = `
    ${s.pending ? `<div class="notice">${s.pending} enrolment request${s.pending === 1 ? '' : 's'} to confirm. <a href="#/academy/students${q}">Open students</a></div>` : ''}
    <div class="kpi">
      <a class="stat" href="#/academy/students${q}"><b>${s.students || 0}</b><span>Students</span></a>
      <a class="stat ${s.pending ? 'warn' : ''}" href="#/academy/students${q}"><b>${s.pending || 0}</b><span>To confirm</span></a>
      <a class="stat ${s.renewals_due ? 'warn' : ''}" href="#/academy/students${q}"><b>${s.renewals_due || 0}</b><span>Renewals due in 7 days</span></a>
      <a class="stat" href="#/academy/fees${q}"><b>${inr(s.collected_month)}</b><span>Collected this month</span></a>
      <a class="stat ${s.outstanding ? 'warn' : ''}" href="#/academy/fees${q}"><b>${inr(s.outstanding)}</b><span>Fees due</span></a>
      <a class="stat ${s.enquiries_new ? 'warn' : ''}" href="#/academy/enquiries${q}"><b>${s.enquiries_new}</b><span>New trial requests</span></a>
    </div>
    <div class="grid-main">
      <section class="card"><h2>Today's batches (${esc(dn)})</h2>
        ${todays.length ? `<table class="table">${todays.map((b) => `<tr><td><b>${esc(t12(b.start_time))}</b></td><td>${esc(b.program_name)} · ${esc(b.name)}<br><small class="muted">${esc(b.branch_name || '')} · ${esc(b.coach_name || 'No coach yet')}</small></td>
          <td>${b.enrolled}/${b.capacity}</td><td class="right"><a class="btn small" href="#/academy/attendance${q}${q ? '&' : '?'}batch=${b.id}">Attendance</a></td></tr>`).join('')}</table>` : empty('No batches today.')}
      </section>
      <aside class="card"><h2>Set up</h2><ul class="plain">
        <li>${org.branches.length} pool${org.branches.length === 1 ? '' : 's'} · <a href="#/academy/pools${q}">Edit</a></li>
        <li>${org.programs.length} programmes · <a href="#/academy/programmes${q}">Edit</a></li>
        <li>${org.batches.length} batches · <a href="#/academy/batches${q}">Edit</a></li>
        <li>${org.coaches.length} coaches · <a href="#/academy/coaches${q}">Edit</a></li></ul>
        <p class="muted">Programmes, fees, pools and open seats show on your public page as soon as you save them.</p></aside>
    </div>`;
}

// ---------- Students & memberships ----------
async function students({ org, q, box, reload }) {
  const rows = await api('/org/students' + q);
  const f = { status: 'all' };
  const draw = () => {
    const list = rows.filter((r) => f.status === 'all' || (f.status === 'due' ? !r.paid && r.m_status !== 'cancelled' : r.m_status === f.status));
    $('#st-body', box).innerHTML = list.map((r) => `<tr>
      <td data-l="Swimmer"><a href="#/swimmers/${r.id}"><b>${esc(r.first_name)} ${esc(r.last_name)}</b></a><br><small class="muted">Age ${r.age}${r.parent_name ? ' · ' + esc(r.parent_name) : ''}${r.parent_email ? ' · ' + esc(r.parent_email) : ''}</small></td>
      <td data-l="Batch">${esc(r.program_name)}<br><small class="muted">${esc(r.batch_name)}</small></td>
      <td data-l="Period">${esc(fmtDate(r.start_date))}${r.end_date ? ' – ' + esc(fmtDate(r.end_date)) : ''}</td>
      <td data-l="Status">${badge(...MSTATUS[r.m_status])}</td>
      <td data-l="Fee">${inr(r.amount)} ${r.paid ? badge('Paid', 'active') : badge('Due', 'pending')}</td>
      <td class="right nowrap">${r.m_status === 'pending' ? `<button class="btn small primary" data-act="confirm" data-m="${r.membership_id}">Confirm</button>` : ''}
        ${!r.paid && r.m_status !== 'cancelled' ? `<button class="btn small" data-act="paid" data-m="${r.membership_id}">Record payment</button>` : ''}
        ${r.m_status === 'active' ? `<button class="btn small ghost" data-act="renew" data-m="${r.membership_id}">Renew</button>` : ''}
        ${['active', 'pending'].includes(r.m_status) ? `<button class="btn small ghost danger" data-act="cancel" data-m="${r.membership_id}">Cancel</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="6">${empty('No students match.')}</td></tr>`;
  };
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Students (${new Set(rows.map((r) => r.id)).size})</h2>
    <div class="row gap wrap"><button class="btn ghost small" id="csv">Download CSV</button><button class="btn primary" id="add">Add a student</button></div></div>
    <div class="seg small" id="sf">${[['all', 'All'], ['pending', 'To confirm'], ['active', 'Active'], ['due', 'Fee due'], ['expired', 'Expired']].map(([k, l]) => `<a href="#" data-f="${k}" class="${k === 'all' ? 'on' : ''}">${l}</a>`).join('')}</div>
    <div class="table-wrap"><table class="table responsive"><thead><tr><th>Swimmer</th><th>Batch</th><th>Period</th><th>Status</th><th>Fee</th><th></th></tr></thead><tbody id="st-body"></tbody></table></div>
    <p class="muted">Bringing a whole list across? Use <a href="#/swimmers">Swimmers → Excel upload</a>, then add each swimmer to a batch here.</p></section>`;
  draw();
  $$('#sf a', box).forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); f.status = a.dataset.f; $$('#sf a', box).forEach((x) => x.classList.toggle('on', x === a)); draw(); }));
  $('#csv', box).addEventListener('click', () => {
    const head = ['First name', 'Last name', 'Age', 'Programme', 'Batch', 'Start', 'End', 'Status', 'Fee', 'Paid', 'Parent', 'Parent email'];
    const lines = rows.map((r) => [r.first_name, r.last_name, r.age, r.program_name, r.batch_name, r.start_date, r.end_date || '', r.m_status, r.amount, r.paid ? 'Yes' : 'No', r.parent_name || '', r.parent_email || '']);
    const csv = [head, ...lines].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `${org.slug}-students-${today()}.csv`; a.click();
  });
  const batchOpts = org.batches.filter((b) => b.active).map((b) => [b.id, `${b.program_name} · ${b.name} (${b.days.replace(/,/g, '/')} ${t12(b.start_time)})`]);
  $('#add', box).addEventListener('click', () => {
    if (!batchOpts.length) return toast('Create a programme and a batch first.', 'err');
    const m = modal('Add a student', `<div class="grid2">${field('First name', input('first_name', '', 'required'))}${field('Last name', input('last_name', '', 'required'))}
      ${field('Date of birth', input('dob', '', 'type="date" required'))}${field('Gender', select('gender', [['F', 'Girl / woman'], ['M', 'Boy / man']], 'F'))}
      ${field('Parent name', input('parent_name', ''))}${field('Parent email', input('parent_email', '', 'type="email"'), 'Creates a parent login so they can see attendance and pay fees')}
      ${field('Phone', input('phone', '', 'type="tel"'))}${field('Start date', input('start_date', today(), 'type="date"'))}</div>
      ${field('Batch', select('batch_id', batchOpts, batchOpts[0][0]))}
      ${field('Medical notes', '<textarea name="medical_notes" rows="2" placeholder="Asthma, allergies, anything the coach should know"></textarea>')}
      <div class="row gap wrap">${check('paid', 'First fee paid', false)}${select('pay_method', PAY.slice(0, 4), 'cash', 'style="max-width:200px"')}</div>`, {
      wide: true, submitLabel: 'Add student',
      onSubmit: async (d) => {
        const r = await api('/org/students' + q, { method: 'POST', body: d });
        toast('Student added');
        if (r.parent_login) modal('Parent login created', `<p>Share these details with the parent. They can change the password under My account.</p><p>Email: <b>${esc(r.parent_login.email)}</b><br>Temporary password: <code>${esc(r.parent_login.temporary_password)}</code></p>`);
        reload();
      },
    });
    return m;
  });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.m, r = rows.find((x) => String(x.membership_id) === id);
    try {
      if (b.dataset.act === 'confirm') { await api(`/memberships/${id}`, { method: 'PUT', body: { status: 'active' } }); toast('Enrolment confirmed'); return reload(); }
      if (b.dataset.act === 'cancel') { if (!(await confirmBox(`Cancel ${r.first_name}'s membership of ${r.batch_name}?`, 'Cancel membership'))) return; await api(`/memberships/${id}`, { method: 'PUT', body: { status: 'cancelled' } }); toast('Cancelled'); return reload(); }
      if (b.dataset.act === 'paid') {
        return modal(`Record payment · ${r.first_name} ${r.last_name}`, `<div class="grid2">${field('Amount (₹)', input('amount', r.amount, 'type="number" min="0" required'))}${field('Paid by', select('pay_method', PAY.slice(0, 4), 'cash'))}</div>`, {
          submitLabel: 'Mark as paid', onSubmit: async (d) => { await api(`/memberships/${id}`, { method: 'PUT', body: { paid: true, amount: d.amount, pay_method: d.pay_method, status: r.m_status === 'pending' ? 'active' : r.m_status } }); toast('Payment recorded'); reload(); },
        });
      }
      if (b.dataset.act === 'renew') {
        return modal(`Renew · ${r.first_name} ${r.last_name}`, `<p class="muted">Starts the day after the current period ends (${esc(fmtDate(r.end_date))}).</p><div class="grid2">${field('Fee (₹)', input('amount', r.amount, 'type="number" min="0"'))}${field('Paid by', select('pay_method', [['', 'Not paid yet'], ...PAY.slice(0, 4)], ''))}</div>`, {
          submitLabel: 'Renew', onSubmit: async (d) => { await api(`/memberships/${id}`, { method: 'PUT', body: { action: 'renew', amount: d.amount, paid: !!d.pay_method, pay_method: d.pay_method } }); toast('Renewed'); reload(); },
        });
      }
    } catch (err) { toast(err.message, 'err'); }
  });
}

// ---------- Attendance (coaches on a phone at the poolside) ----------
async function attendance({ org, q, box }) {
  const batches = org.batches.filter((b) => b.active);
  if (!batches.length) { box.innerHTML = empty(state.user.role === 'coach' ? 'No batches are assigned to you yet. Ask your academy admin.' : 'Create a batch first.'); return; }
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const dn = DAYS[(new Date().getDay() + 6) % 7];
  const best = batches.find((b) => b.enrolled && b.days.split(',').includes(dn)) || batches.find((b) => b.enrolled) || batches[0];
  let batchId = Number(params.get('batch')) || best.id, date = today();
  box.innerHTML = `<section class="card"><div class="grid2">${field('Batch', select('batch', batches.map((b) => [b.id, `${b.program_name} · ${b.name} · ${t12(b.start_time)}`]), batchId, 'id="ab"'))}
    ${field('Date', input('date', date, `type="date" max="${today()}" id="ad"`))}</div><div id="roster"></div></section>`;
  async function load() {
    const d = await api(`/batches/${batchId}/attendance?date=${date}`);
    const marks = Object.fromEntries(d.roster.map((r) => [r.id, r.status || '']));
    const pctDone = () => Object.values(marks).filter(Boolean).length;
    $('#roster', box).innerHTML = d.roster.length ? `<div class="row between wrap"><p class="muted" id="cnt"></p><div class="row gap"><button class="btn small ghost" id="allp">Everyone present</button></div></div>
      <div>${d.roster.map((r) => `<div class="att-row"><span><b>${esc(r.first_name)} ${esc(r.last_name)}</b></span>
        <span class="att-seg" role="group" aria-label="${esc(r.first_name)}">${[['P', 'Present'], ['L', 'Late'], ['A', 'Absent']].map(([k, l]) => `<button type="button" data-s="${k}" data-id="${r.id}" class="${marks[r.id] === k ? 'on' : ''}" aria-pressed="${marks[r.id] === k}" title="${l}">${k}</button>`).join('')}</span></div>`).join('')}</div>
      <button class="btn primary block big" id="save" style="margin-top:16px">Save attendance</button>
      ${d.history.length ? `<h3>Recent sessions</h3><table class="table small">${d.history.map((h) => `<tr><td>${esc(fmtDate(h.date))}</td><td class="right">${h.present} of ${h.marked} present</td></tr>`).join('')}</table>` : ''}`
      : empty('No active members in this batch on that date.');
    const count = () => { const c = $('#cnt', box); if (c) c.textContent = `${pctDone()} of ${d.roster.length} marked`; };
    count();
    $$('[data-s]', box).forEach((b) => b.addEventListener('click', () => {
      marks[b.dataset.id] = b.dataset.s;
      $$(`[data-id="${b.dataset.id}"]`, box).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
      count();
    }));
    $('#allp', box)?.addEventListener('click', () => { d.roster.forEach((r) => { marks[r.id] = 'P'; }); $$('[data-s]', box).forEach((x) => x.classList.toggle('on', x.dataset.s === 'P')); count(); });
    $('#save', box)?.addEventListener('click', async () => {
      try { await api(`/batches/${batchId}/attendance`, { method: 'PUT', body: { date, marks } }); toast('Attendance saved'); load(); } catch (e) { toast(e.message, 'err'); }
    });
  }
  $('#ab', box).addEventListener('change', (e) => { batchId = Number(e.target.value); load(); });
  $('#ad', box).addEventListener('change', (e) => { date = e.target.value; load(); });
  load();
}

// ---------- Batches, programmes, pools, coaches ----------
async function batches({ org, box, reload }) {
  const progOpts = org.programs.map((p) => [p.id, p.name]);
  const poolOpts = [['', 'Not set'], ...org.branches.map((b) => [b.id, b.name])];
  const coachOpts = [['', 'Not assigned'], ...org.coaches.map((c) => [c.id, c.name])];
  const form = (b = {}) => `<div class="grid2">${field('Programme', select('program_id', progOpts, b.program_id))}${field('Batch name', input('name', b.name, 'required placeholder="Evening A"'))}
    ${field('Pool', select('branch_id', poolOpts, b.branch_id ?? ''))}${field('Coach', select('coach_id', coachOpts, b.coach_id ?? ''))}
    ${field('Starts', input('start_time', b.start_time || '17:00', 'type="time" required'))}${field('Ends', input('end_time', b.end_time || '17:45', 'type="time" required'))}
    ${field('Seats', input('capacity', b.capacity ?? 12, 'type="number" min="1" max="200"'))}</div>
    <fieldset><legend>Training days</legend><div class="row gap wrap">${DAYS.map((d) => check('days', d, (b.days || 'Mon,Wed,Fri').split(',').includes(d), `value="${d}" data-multi="1"`)).join('')}</div></fieldset>
    ${check('active', 'Open (shown on the public page)', b.active ?? 1)}`;
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Batches</h2><button class="btn primary" id="add" ${progOpts.length ? '' : 'disabled'}>Add a batch</button></div>
    ${progOpts.length ? '' : '<p class="notice">Create a programme first.</p>'}
    ${org.batches.length ? `<div class="table-wrap"><table class="table responsive"><thead><tr><th>Batch</th><th>Days & time</th><th>Pool</th><th>Coach</th><th>Seats</th><th></th></tr></thead><tbody>
    ${org.batches.map((b) => `<tr class="${b.active ? '' : 'muted'}"><td data-l="Batch"><b>${esc(b.program_name)}</b> · ${esc(b.name)}${b.active ? '' : ' ' + badge('Closed')}</td>
      <td data-l="When">${esc(b.days.replace(/,/g, ', '))}<br><small>${esc(t12(b.start_time))}–${esc(t12(b.end_time))}</small></td><td data-l="Pool">${esc(b.branch_name || '–')}</td><td data-l="Coach">${esc(b.coach_name || '–')}</td>
      <td data-l="Seats">${b.enrolled}/${b.capacity}</td><td class="right nowrap"><button class="btn small ghost" data-ed="${b.id}">Edit</button><button class="btn small ghost danger" data-del="${b.id}">Delete</button></td></tr>`).join('')}</tbody></table></div>` : empty('No batches yet.')}</section>`;
  $('#add', box).addEventListener('click', () => modal('Add a batch', form(), { wide: true, onSubmit: async (d) => { await api(`/orgs/${org.id}/batches`, { method: 'POST', body: d }); toast('Batch added'); reload(); } }));
  $$('[data-ed]', box).forEach((x) => x.addEventListener('click', () => { const b = org.batches.find((y) => y.id === Number(x.dataset.ed)); modal('Edit batch', form(b), { wide: true, onSubmit: async (d) => { await api(`/batches/${b.id}`, { method: 'PUT', body: d }); toast('Saved'); reload(); } }); }));
  $$('[data-del]', box).forEach((x) => x.addEventListener('click', async () => { if (!(await confirmBox('Delete this batch?'))) return; try { await api(`/batches/${x.dataset.del}`, { method: 'DELETE' }); toast('Deleted'); reload(); } catch (e) { toast(e.message, 'err'); } }));
}

async function programmes({ org, box, reload }) {
  const form = (p = {}) => `<div class="grid2">${field('Programme name', input('name', p.name, 'required'))}${field('Level', select('level', LEVELS, p.level || 'learn'))}
    ${field('Youngest age', input('age_min', p.age_min ?? '', 'type="number" min="0" max="99"'))}${field('Oldest age', input('age_max', p.age_max ?? '', 'type="number" min="0" max="99"'), 'Leave empty for no upper limit')}
    ${field('Sessions per week', input('sessions_per_week', p.sessions_per_week ?? 3, 'type="number" min="1" max="14"'))}${field('Minutes per session', input('session_minutes', p.session_minutes ?? 45, 'type="number" min="10" max="240"'))}
    ${field('Fee (₹)', input('fee', p.fee ?? '', 'type="number" min="0" required'))}${field('Charged', select('fee_period', PERIODS, p.fee_period || 'month'))}</div>
    ${field('What swimmers learn', `<textarea name="description" rows="3">${esc(p.description || '')}</textarea>`)}${check('active', 'Open for new swimmers', p.active ?? 1)}`;
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Programmes</h2><button class="btn primary" id="add">Add a programme</button></div>
    ${org.programs.length ? `<div class="table-wrap"><table class="table responsive"><thead><tr><th>Programme</th><th>Level</th><th>Ages</th><th>Sessions</th><th>Fee</th><th></th></tr></thead><tbody>
    ${org.programs.map((p) => `<tr><td data-l="Programme"><b>${esc(p.name)}</b>${p.active ? '' : ' ' + badge('Closed')}</td><td data-l="Level">${esc(lvl(p.level))}</td><td data-l="Ages">${p.age_min ?? 0}${p.age_max ? '–' + p.age_max : '+'}</td>
      <td data-l="Sessions">${p.sessions_per_week}/week · ${p.session_minutes} min</td><td data-l="Fee">${inr(p.fee)} <small class="muted">${esc(PERIODS.find((x) => x[0] === p.fee_period)?.[1] || '')}</small></td>
      <td class="right nowrap"><button class="btn small ghost" data-ed="${p.id}">Edit</button><button class="btn small ghost danger" data-del="${p.id}">Delete</button></td></tr>`).join('')}</tbody></table></div>` : empty('No programmes yet.')}</section>`;
  $('#add', box).addEventListener('click', () => modal('Add a programme', form(), { wide: true, onSubmit: async (d) => { await api(`/orgs/${org.id}/programs`, { method: 'POST', body: d }); toast('Programme added'); reload(); } }));
  $$('[data-ed]', box).forEach((x) => x.addEventListener('click', () => { const p = org.programs.find((y) => y.id === Number(x.dataset.ed)); modal('Edit programme', form(p), { wide: true, onSubmit: async (d) => { await api(`/programs/${p.id}`, { method: 'PUT', body: d }); toast('Saved'); reload(); } }); }));
  $$('[data-del]', box).forEach((x) => x.addEventListener('click', async () => { if (!(await confirmBox('Delete this programme and its batches?'))) return; try { await api(`/programs/${x.dataset.del}`, { method: 'DELETE' }); toast('Deleted'); reload(); } catch (e) { toast(e.message, 'err'); } }));
}

async function uploadInto(inputEl) {
  const f = inputEl.files[0];
  if (!f) return null;
  if (f.size > 4 * 1024 * 1024) { toast('Images must be 4 MB or smaller.', 'err'); return null; }
  const r = await api('/store/admin/upload', { method: 'POST', body: { data: await fileToBase64(f) } });
  return r.url;
}

async function pools({ org, box, reload }) {
  const form = (b = {}) => `<div class="grid2">${field('Pool name', input('name', b.name, 'required placeholder="Jayanagar pool"'))}${field('Area', input('area', b.area, 'placeholder="Jayanagar 4th Block"'))}
    ${field('City', input('city', b.city || org.city || ''))}${field('Phone', input('phone', b.phone, 'type="tel"'))}
    ${field('Pool length (m)', input('pool_length', b.pool_length ?? 25, 'type="number" min="5" max="60" step="0.5"'))}${field('Lanes', input('lanes', b.lanes ?? 6, 'type="number" min="1" max="12"'))}
    ${field('Opening hours', input('hours', b.hours, 'placeholder="Mon–Sat 6 am–8 pm"'))}${field('Photo', '<input type="file" name="photo_file" accept="image/jpeg,image/png,image/webp">', b.image_url ? 'A photo is set. Choose a file to replace it.' : 'JPEG, PNG or WebP up to 4 MB')}</div>
    ${field('Facilities', input('facilities', b.facilities, 'placeholder="Changing rooms, Hot showers, Parking"'), 'Comma separated')}${field('Street address', input('address', b.address), 'Used by staff only')}
    <div class="row gap wrap">${check('indoor', 'Indoor', b.indoor ?? 1)}${check('heated', 'Heated', b.heated)}${check('active', 'Open', b.active ?? 1)}</div>
    <input type="hidden" name="image_url" value="${esc(b.image_url || '')}">`;
  const save = (url, method) => async (d, formEl) => {
    const up = await uploadInto(formEl.photo_file);
    if (up) d.image_url = up;
    delete d.photo_file;
    await api(url, { method, body: d }); toast('Saved'); reload();
  };
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Pools</h2><button class="btn primary" id="add">Add a pool</button></div>
    ${org.branches.length ? `<div class="table-wrap"><table class="table responsive"><thead><tr><th>Pool</th><th>Spec</th><th>Hours</th><th>Facilities</th><th></th></tr></thead><tbody>
    ${org.branches.map((b) => `<tr><td data-l="Pool"><b>${esc(b.name)}</b>${b.active ? '' : ' ' + badge('Closed')}<br><small class="muted">${esc([b.area, b.city].filter(Boolean).join(', '))}</small></td>
      <td data-l="Spec">${esc(b.pool_length)} m · ${b.lanes} lanes · ${b.indoor ? 'Indoor' : 'Outdoor'}${b.heated ? ', heated' : ''}</td><td data-l="Hours">${esc(b.hours || '')}</td><td data-l="Facilities"><small>${esc(b.facilities || '')}</small></td>
      <td class="right nowrap"><button class="btn small ghost" data-ed="${b.id}">Edit</button><button class="btn small ghost danger" data-del="${b.id}">Delete</button></td></tr>`).join('')}</tbody></table></div>` : empty('No pools yet.')}</section>`;
  $('#add', box).addEventListener('click', () => modal('Add a pool', form(), { wide: true, onSubmit: save(`/orgs/${org.id}/branches`, 'POST') }));
  $$('[data-ed]', box).forEach((x) => x.addEventListener('click', () => { const b = org.branches.find((y) => y.id === Number(x.dataset.ed)); modal('Edit pool', form(b), { wide: true, onSubmit: save(`/branches/${b.id}`, 'PUT') }); }));
  $$('[data-del]', box).forEach((x) => x.addEventListener('click', async () => { if (!(await confirmBox('Delete this pool? Batches there lose their pool.'))) return; await api(`/branches/${x.dataset.del}`, { method: 'DELETE' }); toast('Deleted'); reload(); }));
}

async function coaches({ org, box, reload }) {
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Coaches</h2><button class="btn primary" id="add">Add a coach</button></div>
    <p class="muted">Coaches log in on their phone to mark attendance for the batches assigned to them.</p>
    ${org.coaches.length ? `<table class="table">${org.coaches.map((c) => `<tr><td><b>${esc(c.name)}</b><br><small class="muted">${esc(c.email)}${c.phone ? ' · ' + esc(c.phone) : ''}</small></td>
      <td>${org.batches.filter((b) => b.coach_id === c.id).map((b) => esc(b.name)).join(', ') || '<span class="muted">No batches</span>'}</td>
      <td class="right"><button class="btn small ghost danger" data-del="${c.id}">Remove</button></td></tr>`).join('')}</table>` : empty('No coaches yet.')}</section>`;
  $('#add', box).addEventListener('click', () => modal('Add a coach', `<div class="grid2">${field('Name', input('name', '', 'required'))}${field('Email', input('email', '', 'type="email" required'))}
    ${field('Phone', input('phone', '', 'type="tel"'))}${field('Password', input('password', '', 'minlength="8" required autocomplete="off"'), 'Share it with the coach; they can change it later')}</div>`, {
    onSubmit: async (d) => { await api(`/orgs/${org.id}/coaches`, { method: 'POST', body: d }); toast('Coach added'); reload(); },
  }));
  $$('[data-del]', box).forEach((x) => x.addEventListener('click', async () => { if (!(await confirmBox('Remove this coach and their login?'))) return; await api(`/orgs/${org.id}/coaches/${x.dataset.del}`, { method: 'DELETE' }); toast('Removed'); reload(); }));
}

async function fees({ org, q, box }) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const from = params.get('from') || new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
  const to = params.get('to') || today();
  const d = await api(`/org/fees${q || '?'}${q ? '&' : ''}from=${from}&to=${to}`);
  box.innerHTML = `<section class="card"><div class="row between wrap"><h2>Fees</h2>
    <form id="ff" class="row gap wrap"><input type="date" name="from" value="${from}"><input type="date" name="to" value="${to}"><button class="btn">Show</button><button type="button" class="btn ghost" id="csv">Download CSV</button></form></div>
    <div class="kpi"><div class="stat"><b>${inr(d.totals.billed)}</b><span>Billed</span></div><div class="stat"><b>${inr(d.totals.collected)}</b><span>Collected</span></div><div class="stat warn"><b>${inr(d.totals.outstanding)}</b><span>Due</span></div></div>
    ${d.rows.length ? `<div class="table-wrap"><table class="table responsive"><thead><tr><th>Swimmer</th><th>Programme</th><th>Period</th><th>Status</th><th>Paid by</th><th class="right">Amount</th></tr></thead><tbody>
    ${d.rows.map((r) => `<tr><td data-l="Swimmer">${esc(r.first_name)} ${esc(r.last_name)}</td><td data-l="Programme">${esc(r.program_name)} · ${esc(r.batch_name)}</td><td data-l="Period">${esc(fmtDate(r.start_date))}${r.end_date ? ' – ' + esc(fmtDate(r.end_date)) : ''}</td>
      <td data-l="Status">${r.paid ? badge('Paid', 'active') : badge('Due', 'pending')}</td><td data-l="Paid by">${esc(r.paid ? (PAY.find((p) => p[0] === r.pay_method)?.[1] || r.pay_method || '') : '')}</td><td data-l="Amount" class="right">${inr(r.amount)}</td></tr>`).join('')}</tbody></table></div>` : empty('No fees in this period.')}</section>`;
  $('#ff', box).addEventListener('submit', (e) => { e.preventDefault(); const p = new URLSearchParams(q.slice(1)); p.set('from', e.target.from.value); p.set('to', e.target.to.value); location.hash = `#/academy/fees?${p}`; });
  $('#csv', box).addEventListener('click', () => {
    const csv = [['Swimmer', 'Programme', 'Batch', 'Start', 'End', 'Amount', 'Paid', 'Method'], ...d.rows.map((r) => [`${r.first_name} ${r.last_name}`, r.program_name, r.batch_name, r.start_date, r.end_date || '', r.amount, r.paid ? 'Yes' : 'No', r.pay_method || ''])]
      .map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `${org.slug}-fees-${from}-to-${to}.csv`; a.click();
  });
}

async function enquiries({ org, box, reload }) {
  const list = (await api('/enquiries')).filter((e) => e.org_id === org.id);
  const t = enquiryTable(list, reload);
  box.innerHTML = `<section class="card"><h2>Trial requests and messages</h2><p class="muted">Sent from your public page. Call within one working day; mark each one when you have.</p>${t.html}</section>`;
  t.bind(box);
}

async function profile({ org, box, reload }) {
  box.innerHTML = `<section class="card"><h2>Public page</h2><p class="muted">What families see on <a href="/academies/${esc(org.slug)}" target="_blank" rel="noopener">your academy page</a>. Programmes, batches and pools are edited in their own sections.</p>
    <form id="pf"><div class="grid2">${field('Academy name', input('name', org.name, 'required'))}${field('City', input('city', org.city))}
      ${field('Public email', input('email', org.email, 'type="email"'), 'Trial requests are emailed here')}${field('Phone', input('phone', org.phone, 'type="tel"'))}
      ${field('Website', input('website', org.website, 'type="url"'))}${field('Teaching since (year)', input('founded', org.founded, 'type="number"'))}</div>
      ${field('One-line description', input('tagline', org.tagline, 'maxlength="140"'))}
      ${field('About the academy', `<textarea name="about" rows="6">${esc(org.about || '')}</textarea>`, 'Leave a blank line between paragraphs.')}
      ${field('Cover photo', '<input type="file" name="cover_file" accept="image/jpeg,image/png,image/webp">', 'A wide photo of your pool or swimmers, at least 1600 px wide')}
      <input type="hidden" name="cover_url" value="${esc(org.cover_url || '')}">
      <button class="btn primary">Save page</button></form></section>`;
  $('#pf', box).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const d = Object.fromEntries(['name', 'city', 'email', 'phone', 'website', 'founded', 'tagline', 'about', 'cover_url'].map((k) => [k, f[k].value]));
      const up = await uploadInto(f.cover_file);
      if (up) d.cover_url = up;
      await api(`/organizations/${org.id}`, { method: 'PUT', body: d }); toast('Page saved'); reload();
    } catch (err) { toast(err.message, 'err'); }
  });
}
