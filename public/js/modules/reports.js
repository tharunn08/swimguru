// Printable reports: event-wise results, heat sheets (start lists), team points, and medal tally.
import { api, esc, $, empty, fmtDate, TYPE_LABEL } from '../ui.js';

const TYPES = [['results', 'Event-wise results'], ['heats', 'Heat sheets (start lists)'], ['teams', 'Team points & medal tally']];
const ord = (n) => (n ? n + (['st', 'nd', 'rd'][((n + 90) % 100 - 10) % 10 - 1] || 'th') : '');

export async function render(view, { query }) {
  const comps = await api('/competitions');
  if (!comps.length) { view.innerHTML = `<div class="page"><h1>Reports</h1>${empty('No competitions yet.')}</div>`; return; }
  const cid = Number(query.get('c')) || comps[0].id;
  const type = query.get('t') || 'results';
  const evSel = query.get('e') || '';
  const data = await api(`/competitions/${cid}/results`);
  const c = data.competition;
  const nav = (k, v) => { const q = new URLSearchParams({ c: cid, t: type, e: evSel, [k]: v }); if (k === 'c') q.set('e', ''); location.hash = `#/reports?${q}`; };
  view.innerHTML = `<div class="page">
    <div class="no-print"><h1>Reports</h1>
      <div class="card row gap wrap pickers">
        <label class="field"><span>Competition</span><select id="rc">${comps.map((x) => `<option value="${x.id}" ${x.id === cid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Report</span><select id="rt">${TYPES.map(([k, l]) => `<option value="${k}" ${k === type ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${type !== 'teams' ? `<label class="field"><span>Event</span><select id="re"><option value="">All events</option>${data.events.map((e) => `<option value="${e.id}" ${String(e.id) === evSel ? 'selected' : ''}>#${e.number} ${esc(e.name)}</option>`).join('')}</select></label>` : ''}
        <button class="btn primary" id="print">🖨️ Print / Save as PDF</button>
      </div></div>
    <div class="report" id="report">
      <header class="report-head"><h1>${esc(c.name)}</h1>
        <p>${esc(TYPE_LABEL[c.type])} meet · ${esc(c.venue || '')} · ${fmtDate(c.start_date)}${c.end_date && c.end_date !== c.start_date ? ' – ' + fmtDate(c.end_date) : ''} · ${esc(c.pool_length)}${esc(c.pool_unit)} pool</p>
        <h2>${esc(TYPES.find(([k]) => k === type)[1])}</h2></header>
      ${body(type, data, evSel)}
      <footer class="report-foot">Printed ${new Date().toLocaleString()}</footer>
    </div></div>`;
  $('#rc', view).addEventListener('change', (e) => nav('c', e.target.value));
  $('#rt', view).addEventListener('change', (e) => nav('t', e.target.value));
  $('#re', view)?.addEventListener('change', (e) => nav('e', e.target.value));
  $('#print', view).addEventListener('click', () => window.print());
}

function body(type, data, evSel) {
  const evs = data.events.filter((e) => !evSel || String(e.id) === evSel);
  if (type === 'teams') {
    return `<table class="table report-table"><thead><tr><th>Rank</th><th>Team</th><th>Gold</th><th>Silver</th><th>Bronze</th><th class="right">Points</th></tr></thead><tbody>
      ${data.teams.map((t, i) => `<tr><td>${i + 1}</td><td>${esc(t.name)}</td><td>${t.gold}</td><td>${t.silver}</td><td>${t.bronze}</td><td class="right"><b>${t.points}</b></td></tr>`).join('') || '<tr><td colspan="6">No points yet.</td></tr>'}</tbody></table>`;
  }
  if (type === 'heats') {
    return evs.map((e) => `<section class="report-event"><h3>Event ${e.number} · ${esc(e.name)}</h3>
      ${e.heats.length ? e.heats.map((h) => `<h4>Heat ${h.heat} of ${e.heats.length}</h4><table class="table report-table"><thead><tr><th>Lane</th><th>Name</th><th>Team</th><th class="right">Seed time</th><th class="right">Final time</th></tr></thead><tbody>
        ${h.lanes.map((l) => `<tr><td>${l.lane}</td><td>${esc(l.name)}</td><td>${esc(l.team || '')}</td><td class="right">${esc(l.seed_time)}</td><td class="right write-in">&nbsp;</td></tr>`).join('')}</tbody></table>`).join('')
        : '<p class="muted">Heats not allocated yet.</p>'}</section>`).join('') || empty('No events.');
  }
  return evs.map((e) => `<section class="report-event"><h3>Event ${e.number} · ${esc(e.name)} ${e.status === 'official' ? '<small>(Official)</small>' : '<small>(Provisional)</small>'}</h3>
    ${e.results.length ? `<table class="table report-table"><thead><tr><th>Place</th><th>Name</th><th>Team</th><th class="right">Seed</th><th class="right">Time</th><th class="right">Points</th></tr></thead><tbody>
      ${e.results.map((x) => `<tr><td>${x.result_status === 'OK' ? ord(x.place) : ''}</td><td>${esc(x.name)}</td><td>${esc(x.team || '')}</td><td class="right">${esc(x.seed_time)}</td>
        <td class="right"><b>${x.result_status === 'OK' ? esc(x.result) : esc(x.result_status)}</b></td><td class="right">${x.points || ''}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">No results yet.</p>'}</section>`).join('') || empty('No events.');
}
