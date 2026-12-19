// Swimmers module: list, approval, add/edit, Excel upload, and progress (coach/club updates, swimmer/parent view).
import { api, esc, $, $$, toast, modal, confirmBox, field, input, select, badge, empty, fmtDate, today, importDialog } from '../ui.js';
import { state } from '../app.js';
import { swimmerUpload } from './club.js';

const STROKES = ['Freestyle', 'Backstroke', 'Breaststroke', 'Butterfly', 'Individual Medley'];
const isStaff = () => ['admin', 'coach', 'club'].includes(state.user.role);
const clubPending = () => state.user.role === 'club' && state.club?.status !== 'active';

export async function render(view, params) {
  if (params.id) return detail(view, params.id);
  return list(view, params.query);
}

async function swimmerForm(s = {}) {
  const [teams, coaches] = await Promise.all([api('/teams'), isStaff() ? api('/coaches') : []]);
  return `<div class="grid2">
    ${field('First name', input('first_name', s.first_name, 'required'))}
    ${field('Last name', input('last_name', s.last_name, 'required'))}
    ${field('Date of birth', input('dob', s.dob, 'type="date" required'))}
    ${field('Gender', select('gender', [['F', 'Female'], ['M', 'Male']], s.gender || 'F'))}
    ${state.user.role === 'admin' || (state.user.role === 'parent' && !s.id) ? field('Team / club', select('team_id', [['', 'Unattached'], ...teams.map((t) => [t.id, t.name])], s.team_id ?? state.user.team_id ?? '')) : ''}
    ${isStaff() && (state.user.role !== 'club' || coaches.length) ? field('Coach', select('coach_id', [['', 'None'], ...coaches.map((c) => [c.id, c.name])], s.coach_id ?? (state.user.role === 'coach' ? state.user.id : ''))) : ''}
    ${field('Phone', input('phone', s.phone, 'type="tel"'))}
    ${isStaff() && s.id ? field('Status', select('status', [['pending', 'Pending approval'], ['active', 'Active'], ['inactive', 'Inactive']], s.status)) : ''}
  </div>${field('Medical notes', `<textarea name="medical_notes" rows="2">${esc(s.medical_notes)}</textarea>`)}`;
}

async function list(view, query) {
  const status = query.get('status') || '';
  const rows = await api('/swimmers' + (status ? `?status=${status}` : ''));
  const staff = isStaff();
  view.innerHTML = `<div class="page">
    <div class="row between wrap"><h1>${staff ? 'Swimmers' : state.user.role === 'parent' ? 'My swimmers' : 'My profile'}</h1>
      <div class="row gap wrap">
        ${staff && !clubPending() ? '<button class="btn" id="upload">⬆ Upload Excel</button>' : ''}
        ${(staff && !clubPending()) || state.user.role === 'parent' ? `<button class="btn primary" id="add">+ ${staff ? 'Add swimmer' : 'Register another child'}</button>` : ''}
      </div></div>
    ${clubPending() ? '<div class="notice">Your club is waiting for approval by the Meet Director. You can add swimmers once it is approved.</div>' : ''}
    ${staff ? `<div class="filters row gap wrap">
      <input type="search" id="q" placeholder="Search by name…" aria-label="Search swimmers">
      <div class="seg small">${[['', 'All'], ['pending', 'Pending'], ['active', 'Active'], ['inactive', 'Inactive']].map(([v, l]) =>
        `<a href="#/swimmers${v ? '?status=' + v : ''}" class="${status === v ? 'on' : ''}">${l}</a>`).join('')}</div></div>` : ''}
    <div id="list"></div></div>`;
  const draw = (filter = '') => {
    const f = rows.filter((s) => `${s.first_name} ${s.last_name}`.toLowerCase().includes(filter.toLowerCase()));
    $('#list', view).innerHTML = f.length ? `<div class="table-wrap"><table class="table responsive"><thead><tr><th>Name</th><th>Age</th><th>Gender</th><th>Team</th><th>Coach</th><th>Status</th>${staff ? '<th></th>' : ''}</tr></thead><tbody>
      ${f.map((s) => `<tr><td data-l="Name"><a href="#/swimmers/${s.id}"><b>${esc(s.first_name)} ${esc(s.last_name)}</b></a></td><td data-l="Age">${s.age}</td><td data-l="Gender">${s.gender === 'M' ? 'Male' : 'Female'}</td>
        <td data-l="Team">${esc(s.team_name || '–')}</td><td data-l="Coach">${esc(s.coach_name || '–')}</td><td data-l="Status">${badge(s.status, s.status)}</td>
        ${staff ? `<td class="right">${s.status === 'pending' && !clubPending() ? `<button class="btn small primary" data-approve="${s.id}">Approve</button>` : ''}</td>` : ''}</tr>`).join('')}
    </tbody></table></div><p class="muted">${f.length} swimmer${f.length === 1 ? '' : 's'}</p>` : empty(status === 'pending' ? 'No registrations waiting for approval.' : 'No swimmers found.');
    $$('[data-approve]', view).forEach((b) => b.addEventListener('click', async () => {
      await api(`/swimmers/${b.dataset.approve}`, { method: 'PUT', body: { status: 'active' } }); toast('Swimmer approved'); render(view, { query });
    }));
  };
  draw();
  $('#q', view)?.addEventListener('input', (e) => draw(e.target.value));
  $('#add', view)?.addEventListener('click', async () => modal(staff ? 'Add swimmer' : 'Register a swimmer', await swimmerForm(), {
    wide: true, onSubmit: async (d) => { await api('/swimmers', { method: 'POST', body: d }); toast(staff ? 'Swimmer added' : 'Registration sent for approval'); render(view, { query }); },
  }));
  if (query.get('new') && $('#add', view)) $('#add', view).click();
  $('#upload', view)?.addEventListener('click', () => (state.user.role !== 'admin' ? swimmerUpload(() => render(view, { query })) : importDialog({
    title: 'Upload swimmers from Excel', endpoint: '/import/swimmers', templateUrl: '/api/import/swimmers/template.xlsx',
    intro: 'Fill the "Swimmers" sheet (one swimmer per row). Optionally fill the "Club" sheet to create or update a club with its details and a Club Admin login; swimmers with an empty Team column join that club. Missing teams are created, and existing swimmers (same name and date of birth) are updated.',
    columns: [['first_name', 'First'], ['last_name', 'Last'], ['dob', 'DOB'], ['gender', 'Gender'], ['team', 'Team'], ['parent_email', 'Parent email']],
    onDone: () => render(view, { query }),
  })));
}

// Simple SVG line chart of times for one event (lower is better).
function chart(points) {
  if (points.length < 2) return '';
  const W = 560, H = 180, P = 32;
  const xs = points.map((p) => new Date(p.date).getTime()), ys = points.map((p) => p.time_ms);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)], [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const sx = (x) => P + ((x - x0) / (x1 - x0 || 1)) * (W - 2 * P);
  const sy = (y) => P / 2 + ((y - y0) / (y1 - y0 || 1)) * (H - 1.5 * P);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${sx(xs[i]).toFixed(1)},${sy(ys[i]).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Times over time">
    <path d="${d}" fill="none" stroke="currentColor" stroke-width="2.5"/>
    ${points.map((p, i) => `<g><circle cx="${sx(xs[i])}" cy="${sy(ys[i])}" r="4.5"/><text x="${sx(xs[i])}" y="${sy(ys[i]) - 9}" text-anchor="middle">${esc(p.time)}</text>
      <text x="${sx(xs[i])}" y="${H - 6}" text-anchor="middle" class="axis">${esc(fmtDate(p.date).replace(/, \d{4}$/, ''))}</text></g>`).join('')}</svg>`;
}

async function detail(view, id) {
  const { swimmer: s, progress, results, personal_bests: pbs, can_manage } = await api(`/swimmers/${id}`);
  const byEvent = {};
  progress.filter((p) => p.time_ms).forEach((p) => (byEvent[`${p.distance} ${p.stroke}`] ||= []).push(p));
  const events = Object.keys(byEvent);
  const canEdit = can_manage || state.user.role === 'parent' || state.user.role === 'swimmer';
  view.innerHTML = `<div class="page">
    ${isStaff() ? '<a href="#/swimmers" class="back">← All swimmers</a>' : ''}
    <div class="row between wrap"><h1>${esc(s.first_name)} ${esc(s.last_name)}</h1>
      <div class="row gap">${badge(s.status, s.status)}${canEdit ? '<button class="btn small" id="edit">Edit details</button>' : ''}</div></div>
    <p class="muted">Age ${s.age} · ${s.gender === 'M' ? 'Male' : 'Female'} · Born ${fmtDate(s.dob)} · ${esc(s.team_name || 'Unattached')}${s.coach_name ? ' · Coach: ' + esc(s.coach_name) : ''}</p>
    ${s.status === 'pending' ? '<div class="notice">This registration is waiting for approval by a coach or the meet manager.</div>' : ''}
    <div class="grid-main">
      <section class="card"><div class="row between"><h2>Progress</h2>${can_manage ? '<button class="btn small primary" id="addp">+ Add progress update</button>' : ''}</div>
        ${events.length ? `<div class="row gap wrap">${select('ev', events.map((e) => [e, e]), events[0], 'id="ev" aria-label="Event"')}</div><div id="chart" class="chart-box"></div>` : ''}
        ${progress.length ? `<ul class="timeline">${progress.map((p) => `<li><div class="row between"><b>${fmtDate(p.date)}</b>
          <span>${p.time ? `${esc(p.distance)} ${esc(p.stroke)} · <b>${esc(p.time)}</b>` : ''} ${p.rating ? `<span class="stars" title="${p.rating} of 5">${'★'.repeat(p.rating)}${'☆'.repeat(5 - p.rating)}</span>` : ''}</span></div>
          ${p.notes ? `<p>${esc(p.notes)}</p>` : ''}<small class="muted">${esc(p.coach_name || '')}</small>
          ${can_manage ? `<button class="link danger" data-delp="${p.id}">Remove</button>` : ''}</li>`).join('')}</ul>` : empty('No progress updates from the coach yet.')}
      </section>
      <aside>
        <section class="card"><h2>Personal bests</h2>${pbs.length ? `<table class="table small">${pbs.map((p) => `<tr><td>${esc(p.event)}</td><td class="right"><b>${esc(p.time)}</b><br><small class="muted">${esc(p.source)}</small></td></tr>`).join('')}</table>` : empty('No times yet.')}</section>
        <section class="card"><h2>Meet results</h2>${results.length ? `<table class="table small">${results.map((x) => `<tr><td>${esc(x.competition)}<br><small>#${x.number} ${x.distance}${esc(x.pool_unit)} ${esc(x.stroke)}</small></td>
          <td class="right">${x.result_status === 'OK' ? `<b>${esc(x.time)}</b>${x.place ? `<br><small>${x.place}${['st', 'nd', 'rd'][x.place - 1] || 'th'} place</small>` : ''}` : esc(x.result_status || 'Entered')}</td></tr>`).join('')}</table>` : empty('No meet entries yet.')}
          ${s.status === 'active' && state.user.role !== 'timekeeper' ? `<a class="btn small" href="#/entries?s=${s.id}">Enter events</a>` : ''}</section>
      </aside></div></div>`;
  const drawChart = () => { const ev = $('#ev', view)?.value; if (ev) $('#chart', view).innerHTML = chart([...byEvent[ev]].reverse()) || '<p class="muted">Add another time for this event to see a trend.</p>'; };
  $('#ev', view)?.addEventListener('change', drawChart); drawChart();
  $('#edit', view)?.addEventListener('click', async () => modal('Edit swimmer', await swimmerForm(s), {
    wide: true, onSubmit: async (d) => { await api(`/swimmers/${s.id}`, { method: 'PUT', body: d }); toast('Saved'); detail(view, id); },
  }));
  $('#addp', view)?.addEventListener('click', () => modal('Progress update', `<div class="grid3">
      ${field('Date', input('date', today(), 'type="date" required'))}
      ${field('Stroke', select('stroke', [['', '—'], ...STROKES.map((x) => [x, x])], 'Freestyle'))}
      ${field('Distance', input('distance', 50, 'type="number" min="0" step="25"'))}
      ${field('Time', input('time', '', 'placeholder="mm:ss.hh, e.g. 00:34.52" inputmode="decimal"'))}
      ${field('Rating (1-5)', select('rating', [['', '—'], [1, '★'], [2, '★★'], [3, '★★★'], [4, '★★★★'], [5, '★★★★★']], ''))}
    </div>${field('Coach notes', '<textarea name="notes" rows="3" placeholder="Technique, attendance, goals…"></textarea>')}`, {
    wide: true, onSubmit: async (d) => {
      if (!d.time) { d.stroke = d.stroke || null; }
      await api(`/swimmers/${s.id}/progress`, { method: 'POST', body: d }); toast('Progress saved'); detail(view, id);
    },
  }));
  $$('[data-delp]', view).forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('Remove this progress update?', 'Remove'))) return;
    await api(`/progress/${b.dataset.delp}`, { method: 'DELETE' }); detail(view, id);
  }));
}
