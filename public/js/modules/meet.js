// Meet manager: auto heat allocation, heat list upload, manual lane changes, result entry, official results, team points.
import { api, esc, $, $$, toast, modal, confirmBox, field, input, select, badge, empty, importDialog, fmtDate,
  STATUS_LABEL, EV_STATUS, TYPE_LABEL } from '../ui.js';

export async function render(view, { id, query }) {
  if (!id) return pick(view);
  return manage(view, id, Number(query.get('e')) || null);
}

async function pick(view) {
  const comps = await api('/competitions');
  view.innerHTML = `<div class="page"><h1>Meet manager</h1>${comps.length ? `<div class="cards">${comps.map((c) => `
    <a class="card link" href="#/meet/${c.id}"><div class="row between"><h3>${esc(c.name)}</h3>${badge(STATUS_LABEL[c.status], c.status)}</div>
    <p class="muted">${esc(TYPE_LABEL[c.type])} · ${fmtDate(c.start_date)} · ${c.event_count} events</p><span class="more">Open →</span></a>`).join('')}</div>`
    : empty('Set up a competition first.')}</div>`;
}

async function manage(view, id, eventId) {
  const [comp, sheet, results] = await Promise.all([api(`/competitions/${id}`), api(`/competitions/${id}/heats`), api(`/competitions/${id}/results`)]);
  const ev = sheet.find((e) => e.id === eventId) || sheet.find((e) => e.status !== 'official' && e.entry_count) || sheet[0];
  view.innerHTML = `<div class="page wide">
    <a href="#/meet" class="back">← Meet manager</a>
    <div class="row between wrap"><h1>${esc(comp.name)}</h1>
      <div class="row gap wrap">${select('status', Object.entries(STATUS_LABEL), comp.status, 'id="cstatus" aria-label="Competition status"')}
        <a class="btn small ghost" href="#/live/${id}" target="_blank">📡 Live page</a><a class="btn small ghost" href="#/reports?c=${id}">🖨️ Reports</a></div></div>
    <div class="card toolbar row gap wrap">
      <button class="btn primary" id="seedAll">⚡ Auto-allocate heats (unseeded events)</button>
      <button class="btn" id="reseedAll">Re-allocate all events</button>
      <button class="btn" id="upload">⬆ Upload heat list (Excel)</button>
      <a class="btn ghost" href="/api/import/heats/${id}/template.xlsx" download>⬇ Download heat list</a>
      <button class="btn" id="lanesBtn">⏱️ Timekeeper lanes</button>
    </div>
    <div class="meet-grid">
      <nav class="card event-nav" aria-label="Events">${sheet.length ? sheet.map((e) => `<a href="#/meet/${id}?e=${e.id}" class="${ev && e.id === ev.id ? 'active' : ''}">
        <span>#${e.number} ${esc(e.name)}</span><small>${e.entry_count} · ${badge(EV_STATUS[e.status], e.status)}</small></a>`).join('') : empty('No events')}</nav>
      <section id="ev">${ev ? eventPanel(comp, ev) : empty('No events in this competition.')}</section>
      <aside class="card"><h2>Team points</h2>${standings(results.teams)}</aside>
    </div></div>`;
  const reload = () => manage(view, id, ev?.id);
  $('#cstatus', view).addEventListener('change', async (e) => {
    await api(`/competitions/${id}`, { method: 'PUT', body: { status: e.target.value } }); toast('Competition status updated');
  });
  const seed = async (body, msg) => { const r = await api(`/competitions/${id}/seed`, { method: 'POST', body }); toast(`${msg}: ${r.events} events, ${r.entries} swimmers`); reload(); };
  $('#seedAll', view).addEventListener('click', () => seed({}, 'Heats allocated'));
  $('#reseedAll', view).addEventListener('click', async () => {
    if (await confirmBox('Re-allocate heats and lanes for every event? Manual lane changes will be replaced.', 'Re-allocate')) seed({ reseed: true }, 'Heats re-allocated');
  });
  $('#upload', view).addEventListener('click', () => importDialog({
    title: 'Upload heat list', endpoint: `/import/heats/${id}`, templateUrl: `/api/import/heats/${id}/template.xlsx`,
    intro: 'Download the heat list, fill in Heat and Lane for each swimmer (or build your own sheet with Event #, Heat, Lane, Swimmer), then upload it here. Events in the sheet are replaced by what the sheet says.',
    columns: [['event_number', 'Event #'], ['name', 'Swimmer'], ['heat', 'Heat'], ['lane', 'Lane']],
    onDone: reload,
  }));
  if (ev) wireEvent($('#ev', view), comp, ev, reload);
  $('#lanesBtn', view).addEventListener('click', async () => {
    const d = await api(`/competitions/${id}/lane-assignments`);
    const opts = [['', 'Not assigned'], ...Array.from({ length: d.lanes }, (_, i) => [i + 1, `Lane ${i + 1}`])];
    modal('Timekeeper lanes', d.timekeepers.length ? `<p class="muted">Each lane timekeeper can submit times only for the lane given here. Add more timekeeper logins under Users & teams.</p>
      <table class="table small">${d.timekeepers.map((t) => `<tr><td>${esc(t.name)}<br><small class="muted">${esc(t.email)}</small></td>
        <td>${select(`lane_${t.id}`, opts, t.lane ?? '')}</td></tr>`).join('')}</table>` : '<p>No lane timekeeper logins yet. Create them under Users & teams.</p>', {
      submitLabel: 'Save lanes',
      onSubmit: async (f) => {
        const assignments = d.timekeepers.map((t) => ({ user_id: t.id, lane: f[`lane_${t.id}`] || null }));
        const used = assignments.filter((a) => a.lane).map((a) => a.lane);
        if (new Set(used).size !== used.length && !confirm('Two timekeepers share a lane. Keep it that way?')) return false;
        await api(`/competitions/${id}/lane-assignments`, { method: 'PUT', body: { assignments } }); toast('Lanes assigned');
      },
    });
  });
  const es = new EventSource(`/api/live?competition=${id}`);
  let t;
  const soon = () => { clearTimeout(t); t = setTimeout(() => { if (!document.querySelector('.modal-wrap') && !view.contains(document.activeElement?.closest('.res-form'))) reload(); }, 800); };
  es.addEventListener('result', soon);
  return () => es.close();
}

export function standings(teams) {
  if (!teams.length) return empty('No points yet.');
  return `<table class="table small standings"><thead><tr><th>#</th><th>Team</th><th title="Gold / silver / bronze">🥇🥈🥉</th><th class="right">Pts</th></tr></thead><tbody>
    ${teams.map((t, i) => `<tr><td>${i + 1}</td><td>${esc(t.name)}</td><td class="nowrap">${t.gold}/${t.silver}/${t.bronze}</td><td class="right"><b>${t.points}</b></td></tr>`).join('')}</tbody></table>`;
}

function resultCell(x) {
  if (x.scratched) return '<span class="badge inactive">Scratched</span>';
  return `<form class="res-form" data-id="${x.id}">
    <input name="time" value="${esc(x.result_status === 'OK' ? x.result : '')}" placeholder="mm:ss.hh" inputmode="decimal" aria-label="Time for ${esc(x.name)}">
    <select name="status" aria-label="Result status">${[['OK', 'OK'], ['DQ', 'DQ'], ['DNS', 'DNS'], ['DNF', 'DNF']].map(([v, l]) => `<option ${x.result_status === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <button class="btn small" aria-label="Save result">✓</button></form>`;
}

function eventPanel(comp, ev) {
  return `<div class="card">
    <div class="row between wrap"><h2>#${ev.number} ${esc(ev.name)}</h2>${badge(EV_STATUS[ev.status], ev.status)}</div>
    <div class="row gap wrap"><button class="btn small" data-seed>⚡ Auto-allocate this event</button>
      ${ev.status !== 'official' ? '<button class="btn small primary" data-official>✔ Mark results official</button>' : '<button class="btn small ghost" data-unofficial>Re-open results</button>'}</div>
    <div class="row gap wrap"><button class="btn small ghost" data-log>📜 Change log</button>${ev.pending_dq ? `<a class="btn small" href="#/referee">⚖️ ${ev.pending_dq} DQ waiting for the referee</a>` : ''}</div>
    <p class="muted small">Times saved by timekeepers appear here. Change any time or status and press ✓ to save it; places and team points are recalculated straight away.</p>
    ${ev.heats.map((ht) => `<h3>Heat ${ht.heat} of ${ev.heats.length}</h3>
      <div class="table-wrap"><table class="table heat"><thead><tr><th>Lane</th><th>Swimmer</th><th>Team</th><th>Seed</th><th>Result</th><th>Place</th><th></th></tr></thead><tbody>
      ${ht.lanes.map((x) => `<tr class="${x.scratched ? 'scr-row' : ''}"><td class="lane">${x.lane}</td><td>${esc(x.name)}${x.legs ? `<br><small class="muted">${x.legs.map(esc).join(', ')}</small>` : ''}</td><td>${esc(x.team_code || x.team || '')}</td><td>${esc(x.seed_time)}</td>
        <td>${resultCell(x)}</td><td>${x.place ? `<b>${x.place}</b>` : ''}</td><td><button class="btn small ghost" data-move="${x.id}" data-heat="${x.heat}" data-lane="${x.lane}" title="Change heat or lane">⇄</button></td></tr>`).join('')}
      </tbody></table></div>`).join('')}
    ${ev.unseeded.length ? `<h3>Not yet in a heat (${ev.unseeded.length})</h3><ul class="plain">${ev.unseeded.map((x) => `<li>${esc(x.name)} · ${esc(x.team || '')} · ${esc(x.seed_time)}
      <button class="btn small ghost" data-move="${x.id}" data-heat="1" data-lane="">Assign lane</button></li>`).join('')}</ul>` : ''}
    ${!ev.heats.length && !ev.unseeded.length ? empty('No entries in this event.') : ''}
  </div>`;
}

function wireEvent(box, comp, ev, reload) {
  $('[data-log]', box)?.addEventListener('click', async () => {
    const log = await api(`/competitions/${comp.id}/result-log?event_id=${ev.id}`);
    modal(`Change log · #${ev.number} ${ev.name}`, log.length ? `<div class="table-wrap"><table class="table small"><thead><tr><th>When</th><th>Who</th><th>Swimmer</th><th>Change</th><th>Reason</th></tr></thead><tbody>
      ${log.map((l) => `<tr><td class="nowrap">${esc(l.created_at)}</td><td>${esc(l.user_name || '')}</td><td>${esc(l.swimmer)} <small>H${l.heat ?? '–'} L${l.lane ?? '–'}</small></td>
        <td>${esc(l.action)}: ${esc(l.old_value || '—')} → ${esc(l.new_value || '—')}</td><td>${esc(l.reason || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No changes recorded yet.</p>', { wide: true });
  });
  $('[data-seed]', box)?.addEventListener('click', async () => {
    const r = await api(`/competitions/${comp.id}/seed`, { method: 'POST', body: { event_id: ev.id } }); toast(`Allocated ${r.entries} swimmers`); reload();
  });
  const setStatus = async (status) => { await api(`/events/${ev.id}/status`, { method: 'PUT', body: { status } }); toast(status === 'official' ? 'Results are official' : 'Results re-opened'); reload(); };
  $('[data-official]', box)?.addEventListener('click', () => setStatus('official'));
  $('[data-unofficial]', box)?.addEventListener('click', () => setStatus('in_progress'));
  $$('.res-form', box).forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = f.status.value;
    try {
      await api(`/entries/${f.dataset.id}/result`, { method: 'PUT', body: { time: f.time.value, status } });
      toast('Result saved'); reload();
    } catch (err) { toast(err.message, 'err'); }
  }));
  $$('[data-move]', box).forEach((b) => b.addEventListener('click', () => modal('Change heat / lane', `<div class="grid2">
      ${field('Heat', input('heat', b.dataset.heat, 'type="number" min="1" required'))}
      ${field('Lane', input('lane', b.dataset.lane, `type="number" min="1" max="${comp.lanes}" required`), 'If the lane is taken, the two swimmers swap.')}</div>`, {
    onSubmit: async (d) => { await api(`/entries/${b.dataset.move}/lane`, { method: 'PUT', body: d }); toast('Lane updated'); reload(); },
  })));
}
