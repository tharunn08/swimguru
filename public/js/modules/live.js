// Public live results: updates instantly over Server-Sent Events whenever a result is saved.
import { api, esc, $, $$, badge, empty, fmtDate, STATUS_LABEL, EV_STATUS, TYPE_LABEL } from '../ui.js';
import { standings } from './meet.js';

export async function render(view, { id }) {
  if (!id) {
    const comps = await api('/competitions');
    view.innerHTML = `<div class="page"><h1>Live results</h1>${comps.length ? `<div class="cards">${comps.map((c) => `
      <a class="card link" href="#/live/${c.id}"><div class="row between"><h3>${esc(c.name)}</h3>${badge(STATUS_LABEL[c.status], c.status)}</div>
      <p class="muted">${esc(TYPE_LABEL[c.type])} · ${esc(c.venue || '')} · ${fmtDate(c.start_date)}</p><span class="more">Follow →</span></a>`).join('')}</div>` : empty('No competitions yet.')}</div>`;
    return;
  }
  let filter = 'all';
  let data;
  const draw = () => {
    const c = data.competition;
    const live = data.events.filter((e) => e.status === 'in_progress');
    const shown = data.events.filter((e) => (filter === 'all' ? e.results.length || e.heats.length
      : filter === 'done' ? e.status === 'official' : String(e.id) === filter));
    view.innerHTML = `<div class="page live">
      <div class="row between wrap"><div><h1>${esc(c.name)}</h1><p class="muted">${esc(c.venue || '')} · ${fmtDate(c.start_date)} · ${esc(c.pool_length)}${esc(c.pool_unit)} · ${c.lanes} lanes</p></div>
        <span class="live-dot" id="dot" title="Connected for live updates">● LIVE</span></div>
      ${live.length ? `<div class="now">Now: ${live.map((e) => `<a href="#" data-ev="${e.id}">#${e.number} ${esc(e.name)}</a>`).join(', ')}</div>` : ''}
      <div class="live-grid">
        <section>
          <div class="row gap wrap filters"><select id="flt" aria-label="Choose event"><option value="all">All events</option><option value="done" ${filter === 'done' ? 'selected' : ''}>Official results only</option>
            ${data.events.map((e) => `<option value="${e.id}" ${String(e.id) === filter ? 'selected' : ''}>#${e.number} ${esc(e.name)}</option>`).join('')}</select></div>
          ${shown.length ? shown.map(eventCard).join('') : empty('No results yet. This page updates by itself as soon as times are entered.')}
        </section>
        <aside class="card sticky"><h2>Team points</h2>${standings(data.teams)}<p class="muted small">Updated ${new Date(data.updated_at).toLocaleTimeString()}</p></aside>
      </div></div>`;
    $('#flt', view).addEventListener('change', (e) => { filter = e.target.value; draw(); });
    $$('[data-ev]', view).forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); filter = a.dataset.ev; draw(); }));
  };
  const load = async () => { data = await api(`/competitions/${id}/results`); draw(); };
  await load();
  const es = new EventSource(`/api/live?competition=${id}`);
  let t;
  const soon = () => { clearTimeout(t); t = setTimeout(load, 400); };
  ['result', 'heats', 'events', 'competition'].forEach((k) => es.addEventListener(k, soon));
  es.onerror = () => $('#dot', view)?.classList.add('off');
  // Safety net in case a host's proxy buffers the live stream: refresh every 20 seconds anyway.
  const poll = setInterval(load, 20000);
  es.onopen = () => $('#dot', view)?.classList.remove('off');
  return () => { es.close(); clearInterval(poll); };
}

const medal = (p) => ({ 1: '🥇', 2: '🥈', 3: '🥉' }[p] || p || '');

function eventCard(e) {
  const res = e.results;
  return `<article class="card ev-card"><div class="row between wrap"><h3>#${e.number} ${esc(e.name)}</h3>${badge(EV_STATUS[e.status], e.status)}</div>
    ${res.length ? `<table class="table results"><thead><tr><th>Pl</th><th>Swimmer</th><th>Team</th><th class="right">Time</th><th class="right">Pts</th></tr></thead><tbody>
      ${res.map((x) => `<tr class="${x.place && x.place <= 3 ? 'podium' : ''}"><td>${medal(x.place)}</td><td>${esc(x.name)}</td><td>${esc(x.team_code || x.team || '')}</td>
        <td class="right"><b>${x.result_status === 'OK' ? esc(x.result) : esc(x.result_status)}</b></td><td class="right">${x.points || ''}</td></tr>`).join('')}</tbody></table>`
    : `<details><summary>Heat list (${e.heats.length} heat${e.heats.length === 1 ? '' : 's'})</summary>${e.heats.map((h) => `<p><b>Heat ${h.heat}</b></p><ol class="lanes-list">${h.lanes.map((l) => `<li><span>Lane ${l.lane}</span> ${esc(l.name)} <small>${esc(l.team_code || '')} ${esc(l.seed_time)}</small></li>`).join('')}</ol>`).join('')}</details>`}
  </article>`;
}
