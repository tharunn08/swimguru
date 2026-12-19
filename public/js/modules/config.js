// Configuration module: competition type, pool, lanes, age groups, events, entry conditions, team points.
import { api, esc, $, $$, toast, modal, confirmBox, formData, field, input, select, check, badge, empty, fmtDate,
  TYPE_LABEL, STATUS_LABEL, EV_STATUS } from '../ui.js';

let meta = null;
const typeOpts = () => meta.types.map((t) => [t, TYPE_LABEL[t]]);
const statusOpts = () => meta.statuses.map((s) => [s, STATUS_LABEL[s]]);
const GENDER = { M: 'Boys', F: 'Girls', X: 'Mixed' };

export async function render(view, params) {
  meta ||= await api('/competitions/meta');
  if (params.id) return detail(view, params.id, params.query.get('tab') || 'general');
  return list(view);
}

function generalFields(c = {}) {
  return `<div class="grid2">
    ${field('Competition name', input('name', c.name, 'required'))}
    ${field('Competition type', select('type', typeOpts(), c.type || 'club'))}
    ${field('Venue', input('venue', c.venue))}
    ${field('Status', select('status', statusOpts(), c.status || 'draft'))}
    ${field('Start date', input('start_date', c.start_date, 'type="date"'))}
    ${field('End date', input('end_date', c.end_date, 'type="date"'))}
    ${field('Entries open', input('entry_open', c.entry_open, 'type="date"'))}
    ${field('Entries close', input('entry_close', c.entry_close, 'type="date"'))}
    ${field('Age calculated on', input('age_ref_date', c.age_ref_date, 'type="date"'), 'Swimmer ages for age groups are taken on this date (defaults to start date)')}
  </div>
  <h3>Pool</h3>
  <div class="grid4">
    ${field('Length', input('pool_length', c.pool_length ?? 25, 'type="number" step="0.01" min="1" required'))}
    ${field('Unit', select('pool_unit', [['m', 'Metres'], ['yd', 'Yards']], c.pool_unit || 'm'))}
    ${field('Width (m)', input('pool_width', c.pool_width ?? '', 'type="number" step="0.1" min="0"'))}
    ${field('Depth (m)', input('pool_depth', c.pool_depth ?? '', 'type="number" step="0.1" min="0"'))}
    ${field('Number of lanes', input('lanes', c.lanes ?? 8, 'type="number" min="1" max="12" required'))}
  </div>`;
}

async function list(view) {
  const comps = await api('/competitions');
  view.innerHTML = `<div class="page">
    <div class="row between wrap"><h1>Competition setup</h1><button class="btn primary" id="new">+ New competition</button></div>
    ${comps.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>Type</th><th>Date</th><th>Pool</th><th>Events</th><th>Status</th></tr></thead><tbody>
      ${comps.map((c) => `<tr class="clickable" data-href="#/competitions/${c.id}"><td><a href="#/competitions/${c.id}">${esc(c.name)}</a></td><td>${esc(TYPE_LABEL[c.type])}</td>
      <td>${fmtDate(c.start_date)}</td><td>${esc(c.pool_length)}${esc(c.pool_unit)} · ${esc(c.lanes)} lanes</td><td>${c.event_count}</td><td>${badge(STATUS_LABEL[c.status], c.status)}</td></tr>`).join('')}
    </tbody></table></div>` : empty('No competitions yet. Create the first one.')}</div>`;
  $$('[data-href]', view).forEach((tr) => tr.addEventListener('click', () => { location.hash = tr.dataset.href; }));
  $('#new', view).addEventListener('click', () => modal('New competition', generalFields() +
    check('default_age_groups', 'Start with standard age groups (8&U, 9-10, 11-12, 13-14, 15&O)', true), {
    wide: true, submitLabel: 'Create',
    onSubmit: async (d) => {
      const { id } = await api('/competitions', { method: 'POST', body: d });
      toast('Competition created'); location.hash = `#/competitions/${id}?tab=events`;
    },
  }));
}

async function detail(view, id, tab) {
  const c = await api(`/competitions/${id}`);
  const tabs = [['general', 'General & pool'], ['agegroups', 'Age groups'], ['events', 'Events'], ['rules', 'Entry conditions'], ['points', 'Team points']];
  view.innerHTML = `<div class="page">
    <a href="#/competitions" class="back">← All competitions</a>
    <div class="row between wrap"><h1>${esc(c.name)}</h1><div class="row gap">${badge(TYPE_LABEL[c.type])}${badge(STATUS_LABEL[c.status], c.status)}</div></div>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<a role="tab" href="#/competitions/${id}?tab=${k}" class="${k === tab ? 'active' : ''}">${l}</a>`).join('')}</div>
    <div id="tab"></div>
    <div class="row gap wrap danger-zone"><a class="btn" href="#/meet/${id}">🏁 Open in meet manager</a><button class="btn danger ghost" id="del">Delete competition</button></div></div>`;
  $('#del', view).addEventListener('click', async () => {
    if (!(await confirmBox(`Delete "${c.name}" with all its events, entries and results?`))) return;
    await api(`/competitions/${id}`, { method: 'DELETE' }); toast('Deleted'); location.hash = '#/competitions';
  });
  const box = $('#tab', view);
  const reload = () => detail(view, id, tab);
  const save = async (body, msg = 'Saved') => {
    try { await api(`/competitions/${id}`, { method: 'PUT', body }); toast(msg); reload(); } catch (e) { toast(e.message, 'err'); }
  };
  ({ general, agegroups, events, rules, points })[tab](box, c, save, reload);
}

function general(box, c, save) {
  box.innerHTML = `<form class="card" id="f">${generalFields(c)}<button class="btn primary">Save changes</button></form>`;
  $('#f', box).addEventListener('submit', (e) => { e.preventDefault(); save(formData(e.target)); });
}

function agegroups(box, c, _save, reload) {
  box.innerHTML = `<div class="card"><p class="muted">Swimmers are grouped by their age on <b>${fmtDate(c.age_ref_date || c.start_date) || 'the meet start date'}</b>. Events can be tied to an age group.</p>
    ${c.age_groups.length ? `<table class="table"><thead><tr><th>Name</th><th>Ages</th><th></th></tr></thead><tbody>${c.age_groups.map((g) =>
      `<tr><td>${esc(g.name)}</td><td>${g.min_age} – ${g.max_age >= 99 ? 'and over' : g.max_age}</td>
       <td class="right"><button class="btn small ghost" data-edit="${g.id}">Edit</button><button class="btn small ghost danger" data-del="${g.id}">Delete</button></td></tr>`).join('')}</tbody></table>` : empty('No age groups. Events will be open to all ages.')}
    <button class="btn primary" id="add">+ Add age group</button></div>`;
  const form = (g = {}) => `<div class="grid3">${field('Name', input('name', g.name, 'required placeholder="e.g. 11-12"'))}
    ${field('Minimum age', input('min_age', g.min_age ?? '', 'type="number" min="0" required'))}
    ${field('Maximum age', input('max_age', g.max_age ?? '', 'type="number" min="0" required'), 'Use 99 for "and over"')}</div>`;
  $('#add', box).addEventListener('click', () => modal('Add age group', form(), {
    onSubmit: async (d) => { await api(`/competitions/${c.id}/age-groups`, { method: 'POST', body: d }); toast('Added'); reload(); },
  }));
  $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => {
    const g = c.age_groups.find((x) => x.id === Number(b.dataset.edit));
    modal('Edit age group', form(g), { onSubmit: async (d) => { await api(`/age-groups/${g.id}`, { method: 'PUT', body: d }); toast('Saved'); reload(); } });
  }));
  $$('[data-del]', box).forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('Delete this age group? Events using it become open to all ages.'))) return;
    await api(`/age-groups/${b.dataset.del}`, { method: 'DELETE' }); reload();
  }));
}

function eventForm(c, e = {}, bulk = false) {
  const agOpts = [['', 'All ages (open)'], ...c.age_groups.map((g) => [g.id, g.name])];
  return `<div class="grid3">
    ${bulk ? '' : field('Event #', input('number', e.number ?? '', 'type="number" min="1" placeholder="auto"'))}
    ${field(`Distance (${c.pool_unit})`, input('distance', e.distance ?? 50, `type="number" min="${c.pool_length}" step="${c.pool_length}" required`))}
    ${field('Stroke', select('stroke', meta.strokes.map((s) => [s, s]), e.stroke || 'Freestyle'))}
    ${bulk ? '' : field('Gender', select('gender', [['F', 'Girls'], ['M', 'Boys'], ['X', 'Mixed']], e.gender || 'F'))}
    ${bulk ? '' : field('Age group', select('age_group_id', agOpts, e.age_group_id ?? ''))}
    ${field('Day / session', input('session_day', e.session_day ?? 1, 'type="number" min="1"'))}
    ${field('Qualifying time', input('qualifying_time', e.qualifying_time || '', 'placeholder="mm:ss.hh, e.g. 01:05.00" inputmode="decimal"'), 'Optional; used if the qualifying-time rule is on')}
  </div>
  ${bulk ? `<fieldset><legend>Create for genders</legend><div class="row gap wrap">${check('genders', 'Girls', true, 'value="F" data-multi="1"')}${check('genders', 'Boys', true, 'value="M" data-multi="1"')}${check('genders', 'Mixed', false, 'value="X" data-multi="1"')}</div></fieldset>
    <fieldset><legend>Create for age groups</legend><div class="row gap wrap">${c.age_groups.map((g) => check('age_group_ids', g.name, true, `value="${g.id}" data-multi="1"`)).join('') || '<span class="muted">No age groups – one open event per gender will be created.</span>'}</div></fieldset>` : ''}`;
}

function events(box, c, _save, reload) {
  box.innerHTML = `<div class="card">
    <div class="row gap wrap"><button class="btn primary" id="add">+ Add event</button><button class="btn" id="bulk">+ Add event for several age groups</button></div>
    ${c.events.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>#</th><th>Event</th><th>Day</th><th>QT</th><th>Entries</th><th>Status</th><th></th></tr></thead><tbody>
      ${c.events.map((e) => `<tr><td>${e.number}</td><td>${esc(e.name)}</td><td>${e.session_day}</td><td>${esc(e.qualifying_time || '–')}</td><td>${e.entry_count}</td>
      <td>${badge(EV_STATUS[e.status], e.status)}</td><td class="right nowrap"><button class="btn small ghost" data-edit="${e.id}">Edit</button><button class="btn small ghost danger" data-del="${e.id}">Delete</button></td></tr>`).join('')}
    </tbody></table></div>` : empty('No events yet.')}</div>`;
  $('#add', box).addEventListener('click', () => modal('Add event', eventForm(c), {
    wide: true, onSubmit: async (d) => { await api(`/competitions/${c.id}/events`, { method: 'POST', body: d }); toast('Event added'); reload(); },
  }));
  $('#bulk', box).addEventListener('click', () => modal('Add event for several age groups', eventForm(c, {}, true), {
    wide: true, submitLabel: 'Create events',
    onSubmit: async (d) => { const r = await api(`/competitions/${c.id}/events/bulk`, { method: 'POST', body: d }); toast(`${r.ids.length} events added`); reload(); },
  }));
  $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => {
    const e = c.events.find((x) => x.id === Number(b.dataset.edit));
    modal(`Edit event #${e.number}`, eventForm(c, e), { wide: true, onSubmit: async (d) => { await api(`/events/${e.id}`, { method: 'PUT', body: d }); toast('Saved'); reload(); } });
  }));
  $$('[data-del]', box).forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('Delete this event and all its entries and results?'))) return;
    await api(`/events/${b.dataset.del}`, { method: 'DELETE' }); reload();
  }));
}

function rules(box, c, save) {
  const r = c.rules;
  const num = (k, label, hint) => field(label, input(k, r[k], 'type="number" min="0"'), hint);
  box.innerHTML = `<form class="card" id="f">
    <p class="muted">These conditions are checked every time a swimmer, parent or coach subscribes to an event. Use 0 for no limit.</p>
    <div class="grid3">
      ${num('max_events_per_swimmer', 'Max individual events per swimmer', 'For the whole competition')}
      ${num('max_events_per_day', 'Max events per day / session')}
      ${num('max_entries_per_team_per_event', 'Max swimmers per team in one event')}
      ${num('min_age', 'Minimum age for the meet')}
      ${num('max_age', 'Maximum age for the meet')}
    </div>
    <div class="checks">
      ${check('enforce_age_group', 'Swimmers can only enter events for their own age group', r.enforce_age_group)}
      ${check('enforce_gender', 'Swimmers can only enter events for their gender (mixed events open to all)', r.enforce_gender)}
      ${check('require_seed_time', 'A seed (entry) time is required for every entry', r.require_seed_time)}
      ${check('enforce_qualifying_time', 'Seed time must meet the event qualifying time', r.enforce_qualifying_time)}
      ${check('allow_self_entry', 'Swimmers and parents may subscribe to events themselves (otherwise coaches enter them)', r.allow_self_entry)}
    </div>
    <button class="btn primary">Save conditions</button></form>`;
  $('#f', box).addEventListener('submit', (e) => { e.preventDefault(); save({ rules: formData(e.target) }, 'Entry conditions saved'); });
}

function points(box, c, save) {
  const p = c.points;
  box.innerHTML = `<form class="card" id="f">
    <p class="muted">Points each team earns for 1st, 2nd, 3rd… place in every event. Separate the numbers with commas. Ties share the points.</p>
    ${field('Individual events', input('individual', p.individual.join(', ')), 'e.g. 9, 7, 6, 5, 4, 3, 2, 1')}
    ${field('Relay events', input('relay', p.relay.join(', ')), 'e.g. 18, 14, 12, 10, 8, 6, 4, 2')}
    <div class="preview" id="pv"></div>
    <button class="btn primary">Save points</button></form>`;
  const pv = () => {
    const d = formData($('#f', box));
    const row = (label, s) => `<tr><th>${label}</th>${s.split(/[ ,]+/).filter(Boolean).map((n, i) => `<td><small>${i + 1}${['st', 'nd', 'rd'][i] || 'th'}</small><br>${esc(n)}</td>`).join('')}</tr>`;
    $('#pv', box).innerHTML = `<table class="table points-table">${row('Individual', d.individual)}${row('Relay', d.relay)}</table>`;
  };
  $('#f', box).addEventListener('input', pv); pv();
  $('#f', box).addEventListener('submit', (e) => { e.preventDefault(); save({ points: formData(e.target) }, 'Points saved'); });
}

export { GENDER };
