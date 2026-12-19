// Shared by the officials' mobile screens (referee, clerk of course, stroke judge):
// pick competition -> event -> heat, then render that heat. Refreshes live as results change.
import { api, esc, $, empty, STATUS_LABEL, EV_STATUS, badge } from '../ui.js';

export async function racePicker(view, { key, title, intro, body, liveEvents = ['result', 'heats', 'entries', 'dq'] }) {
  const comps = (await api('/competitions')).filter((c) => c.status !== 'draft');
  view.innerHTML = `<div class="page narrow tk"><h1>${title}</h1>${intro ? `<p class="muted">${esc(intro)}</p>` : ''}<div id="rp"></div><div id="rpbody"></div></div>`;
  if (!comps.length) { $('#rp', view).innerHTML = empty('No competitions yet.'); return; }
  const st = () => JSON.parse(localStorage.getItem(key) || '{}');
  const save = (v) => localStorage.setItem(key, JSON.stringify({ ...st(), ...v }));
  const comp = comps.find((c) => c.id === st().c) || comps.find((c) => c.status === 'running') || comps[0];
  let sheet = [];
  let busy = false; // pause live refresh while a form is open
  const draw = () => {
    const s = st();
    const evs = sheet.filter((e) => e.entry_count);
    const ev = evs.find((e) => e.id === s.e) || evs.find((e) => e.status !== 'official') || evs[0];
    if (!ev) { $('#rp', view).innerHTML = empty('No entries yet.'); $('#rpbody', view).innerHTML = ''; return; }
    const heats = ev.heats.length ? ev.heats : [{ heat: 1, lanes: [] }];
    const heat = heats.find((x) => x.heat === s.h) || heats.find((x) => x.lanes.some((l) => !l.result_status && !l.scratched)) || heats[0];
    $('#rp', view).innerHTML = `<div class="card"><div class="grid2">
      <label class="field"><span>Competition</span><select id="rpc">${comps.map((c) => `<option value="${c.id}" ${c.id === comp.id ? 'selected' : ''}>${esc(c.name)} · ${esc(STATUS_LABEL[c.status])}</option>`).join('')}</select></label>
      <label class="field"><span>Event</span><select id="rpe">${evs.map((e) => `<option value="${e.id}" ${e.id === ev.id ? 'selected' : ''}>#${e.number} ${esc(e.name)}${e.status === 'official' ? ' ✔' : ''}</option>`).join('')}</select></label>
      </div><div class="heat-pills">${heats.map((x) => `<button class="pill-btn ${x.heat === heat.heat ? 'on' : ''}" data-h="${x.heat}">Heat ${x.heat}</button>`).join('')}
      <span class="spacer"></span>${badge(EV_STATUS[ev.status], ev.status)}</div></div>`;
    $('#rpc', view).addEventListener('change', (e) => { save({ c: Number(e.target.value), e: null, h: null }); racePicker(view, { key, title, intro, body, liveEvents }); });
    $('#rpe', view).addEventListener('change', (e) => { save({ e: Number(e.target.value), h: null }); draw(); });
    view.querySelectorAll('[data-h]').forEach((b) => b.addEventListener('click', () => { save({ e: ev.id, h: Number(b.dataset.h) }); draw(); }));
    body($('#rpbody', view), { comp, ev, heat, reload, setBusy: (v) => { busy = v; } });
  };
  const reload = async () => { sheet = await api(`/competitions/${comp.id}/heats`); draw(); };
  await reload();
  const es = new EventSource(`/api/live?competition=${comp.id}`);
  let t;
  const soon = () => { clearTimeout(t); t = setTimeout(() => { if (!busy && !document.querySelector('.modal-wrap')) reload(); }, 600); };
  liveEvents.forEach((k) => es.addEventListener(k, soon));
  return () => es.close();
}

export const resultText = (x) => (x.scratched ? 'Scratched' : x.result_status === 'OK' ? x.result : x.result_status || '');
