// Event entries: swimmers/parents/coaches subscribe to events; the competition's conditions are checked live.
import { api, esc, $, $$, toast, modal, field, input, select, badge, empty, STATUS_LABEL } from '../ui.js';
import { state } from '../app.js';

export async function render(view, { query }) {
  const [comps, swimmers] = await Promise.all([api('/competitions'), api('/swimmers?status=active')]);
  const open = comps.filter((c) => c.status !== 'draft');
  const cid = Number(query.get('c')) || open.find((c) => c.status === 'entries_open')?.id || open[0]?.id;
  const sid = Number(query.get('s')) || swimmers[0]?.id;
  const staff = ['admin', 'operator', 'coach', 'club'].includes(state.user.role);
  view.innerHTML = `<div class="page"><h1>Event entries</h1>
    ${!open.length ? empty('No competitions are open yet.') : !swimmers.length ? empty('No approved swimmers yet. Entries are possible once your club admin, coach or the meet director approves the registration.') : `
    <div class="card row gap wrap pickers">
      ${field('Competition', select('c', open.map((c) => [c.id, `${c.name} (${STATUS_LABEL[c.status]})`]), cid, 'id="pc"'))}
      ${field('Swimmer', select('s', swimmers.map((s) => [s.id, `${s.first_name} ${s.last_name} (${s.age})`]), sid, 'id="ps"'))}
    </div>
    <div id="box"></div>
    ${staff ? '<div id="team"></div>' : ''}`}</div>`;
  if (!open.length || !swimmers.length) return;
  const go = () => { location.hash = `#/entries?c=${$('#pc', view).value}&s=${$('#ps', view).value}`; };
  $('#pc', view).addEventListener('change', go);
  $('#ps', view).addEventListener('change', go);
  await drawSwimmer($('#box', view), cid, sid);
  if (staff) await drawTeam($('#team', view), cid);
}

let showAll = false;
async function drawSwimmer(box, cid, sid) {
  const d = await api(`/competitions/${cid}/eligible-events?swimmer_id=${sid}`);
  const r = d.competition.rules;
  const entered = d.events.filter((e) => e.entry_id);
  const rulesText = [
    r.max_events_per_swimmer && `up to ${r.max_events_per_swimmer} events`,
    r.max_events_per_day && `${r.max_events_per_day} per day`,
    r.enforce_age_group && 'own age group only',
    r.require_seed_time && 'seed time required',
    r.enforce_qualifying_time && 'must meet qualifying time',
  ].filter(Boolean).join(' · ');
  const days = [...new Set(d.events.map((e) => e.session_day))];
  box.innerHTML = `<div class="card">
    <div class="row between wrap"><h2>${esc(d.swimmer.first_name)} ${esc(d.swimmer.last_name)} · age ${d.swimmer.age} at the meet</h2>
      <span class="pill">${entered.length}${r.max_events_per_swimmer ? ' / ' + r.max_events_per_swimmer : ''} entered</span></div>
    ${rulesText ? `<p class="muted">Rules: ${esc(rulesText)}</p>` : ''}
    <label class="check"><input type="checkbox" id="showAll" ${showAll ? 'checked' : ''}> <span>Show events this swimmer can't enter (${d.events.filter((e) => e.problem).length})</span></label>
    ${days.map((day) => `<h3>Day ${day}</h3><div class="event-list">${d.events.filter((e) => e.session_day === day && (showAll || !e.problem || e.entry_id)).map((e) => `
      <div class="event-row ${e.entry_id ? 'entered' : e.problem ? 'blocked' : ''}">
        <div><b>#${e.number} ${esc(e.name)}</b>${e.qualifying_time ? `<small class="muted"> QT ${esc(e.qualifying_time)}</small>` : ''}
          ${e.entry_id ? `<br><small>Entered${e.seed_time ? ' · seed ' + esc(e.seed_time) : ''}</small>` : e.problem ? `<br><small class="why">${esc(e.problem)}</small>` : ''}</div>
        ${e.entry_id ? `<button class="btn small ghost danger" data-del="${e.entry_id}">Withdraw</button>`
          : e.problem ? '' : `<button class="btn small primary" data-enter="${e.id}" data-name="${esc(e.name)}">Enter</button>`}
      </div>`).join('')}</div>`).join('') || empty('No events in this competition yet.')}</div>`;
  $('#showAll', box).addEventListener('change', (e) => { showAll = e.target.checked; drawSwimmer(box, cid, sid); });
  $$('[data-enter]', box).forEach((b) => b.addEventListener('click', () => modal(`Enter ${b.dataset.name}`,
    field('Seed (entry) time', input('seed_time', '', `placeholder="mm:ss.hh, e.g. 00:32.45" inputmode="decimal" ${r.require_seed_time ? 'required' : ''}`), 'Best recent time for this event. Leave empty for no time (NT).'), {
    submitLabel: 'Enter event',
    onSubmit: async (f) => {
      await api(`/competitions/${cid}/entries`, { method: 'POST', body: { swimmer_id: sid, event_id: Number(b.dataset.enter), seed_time: f.seed_time } });
      toast('Entered'); drawSwimmer(box, cid, sid);
    },
  })));
  $$('[data-del]', box).forEach((b) => b.addEventListener('click', async () => {
    try { await api(`/entries/${b.dataset.del}`, { method: 'DELETE' }); toast('Withdrawn'); drawSwimmer(box, cid, sid); } catch (e) { toast(e.message, 'err'); }
  }));
}

async function drawTeam(box, cid) {
  const [rows, comp, teams] = await Promise.all([api(`/competitions/${cid}/entries`), api(`/competitions/${cid}`), api('/teams')]);
  const relays = comp.events.filter((e) => e.is_relay);
  box.innerHTML = `<div class="card"><div class="row between wrap"><h2>${['coach', 'club'].includes(state.user.role) ? 'My club\'s entries' : 'All entries'} (${rows.length})</h2>
    ${relays.length ? '<button class="btn small" id="relay">+ Relay team entry</button>' : ''}</div>
    ${rows.length ? `<div class="table-wrap short"><table class="table small"><thead><tr><th>Event</th><th>Swimmer / team</th><th>Team</th><th>Seed</th></tr></thead><tbody>
      ${rows.map((x) => `<tr><td>${esc(x.event)}</td><td>${esc(x.name)}${!x.swimmer_id ? ` <button class="btn small ghost" data-order="${x.id}" data-team="${x.team_id}" data-name="${esc(x.name)}">Relay order</button>` : ''}</td><td>${esc(x.team_name || '')}</td><td>${esc(x.seed_time || 'NT')}</td></tr>`).join('')}</tbody></table></div>` : empty('No entries yet.')}</div>`;
  box.querySelectorAll('[data-order]').forEach((b) => b.addEventListener('click', async () => {
    const [legs, team] = await Promise.all([api(`/entries/${b.dataset.order}/relay-order`), api(`/swimmers?status=active&team_id=${b.dataset.team}`)]);
    const opts = [['', 'Choose swimmer…'], ...team.map((s) => [s.id, `${s.first_name} ${s.last_name} (${s.age}, ${s.gender})`])];
    modal(`Relay order: ${b.dataset.name}`, `<p class="muted">Pick the four swimmers in the order they swim.</p>
      ${[1, 2, 3, 4].map((n) => field(`Leg ${n}${n === 1 ? ' (starts)' : n === 4 ? ' (anchor)' : ''}`, select(`leg${n}`, opts, legs.find((l) => l.leg === n)?.id ?? ''))).join('')}`, {
      submitLabel: 'Save relay order',
      onSubmit: async (f) => {
        await api(`/entries/${b.dataset.order}/relay-order`, { method: 'PUT', body: { swimmers: [f.leg1, f.leg2, f.leg3, f.leg4] } });
        toast('Relay order saved');
      },
    });
  }));
  $('#relay', box)?.addEventListener('click', () => modal('Relay team entry', `<div class="grid2">
      ${field('Relay event', select('event_id', relays.map((e) => [e.id, `#${e.number} ${e.name}`]), relays[0].id))}
      ${!['coach', 'club'].includes(state.user.role) ? field('Team', select('team_id', teams.map((t) => [t.id, t.name]), '')) : ''}
      ${field('Relay name', select('relay_name', [['A', 'A team'], ['B', 'B team'], ['C', 'C team']], 'A'))}
      ${field('Seed time', input('seed_time', '', 'placeholder="mm:ss.hh, e.g. 02:05.40" inputmode="decimal"'))}</div>`, {
    onSubmit: async (f) => { await api(`/competitions/${cid}/relay-entries`, { method: 'POST', body: f }); toast('Relay entered'); drawTeam(box, cid); },
  }));
}
