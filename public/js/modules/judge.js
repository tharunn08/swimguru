// Stroke judge (mobile): report a suspected infraction for a lane; it goes to the referee as a draft DQ.
import { api, esc, $, $$, toast, modal, field, select, badge } from '../ui.js';
import { state } from '../app.js';
import { racePicker, resultText } from './race-picker.js';

let codes = null;
export async function render(view) {
  codes ||= await api('/dq-codes');
  const isRef = state.user.role === 'referee';
  return racePicker(view, {
    key: 'judge_state', title: '👁️ Stroke judge',
    intro: isRef ? 'As referee, a DQ you report here takes effect straight away.' : 'Tap a lane to report an infraction. The referee approves or rejects it before it affects results.',
    body: async (box, { comp, ev, heat, reload, setBusy }) => {
      const mine = (await api(`/competitions/${comp.id}/dq-reports`)).filter((d) => d.event_id === ev.id);
      const byEntry = {};
      mine.forEach((d) => (byEntry[d.entry_id] ||= []).push(d));
      box.innerHTML = `<div class="lanes">${heat.lanes.filter((x) => !x.scratched).map((x) => `
        <button class="lane-card ${byEntry[x.id] ? 'captured' : ''}" data-id="${x.id}"><span class="ln">${x.lane}</span>
          <span class="nm">${esc(x.name)}${byEntry[x.id] ? `<small>DQ reported: ${esc(byEntry[x.id][0].status)}</small>` : ''}</span><span class="tm">${esc(resultText(x))}</span></button>`).join('') || '<p class="muted">Heats are not allocated yet.</p>'}</div>
        <div class="card"><h2>My reports in this event</h2>${mine.length ? `<ul class="plain">${mine.map((d) => `<li>Heat ${d.heat ?? '–'} lane ${d.lane ?? '–'} · ${esc(d.swimmer)}: ${esc(d.reason)} ${badge(d.status, d.status === 'approved' ? 'official' : d.status === 'pending' ? 'pending' : 'inactive')}${d.referee_note ? `<br><small class="muted">Referee: ${esc(d.referee_note)}</small>` : ''}</li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}</div>`;
      $$('[data-id]', box).forEach((b) => b.addEventListener('click', () => {
        const x = heat.lanes.find((l) => l.id === Number(b.dataset.id));
        setBusy(true);
        const m = modal(`Lane ${x.lane}: ${x.name}`, `<p class="muted">#${ev.number} ${esc(ev.name)} · Heat ${heat.heat}</p>
          ${field('Infraction', select('code', [['', 'Choose…'], ...codes.map((c) => [c.code, c.label])], '', 'required'))}
          ${field('Details (where / what you saw)', '<textarea name="reason" rows="3" placeholder="e.g. alternating kick on the second length"></textarea>')}`, {
          submitLabel: isRef ? 'Disqualify' : 'Send to referee',
          onSubmit: async (d) => {
            const r = await api(`/entries/${x.id}/dq`, { method: 'POST', body: d });
            toast(r.status === 'pending' ? 'Sent to the referee' : 'Swimmer disqualified'); setBusy(false); reload();
          },
        });
        m.el.addEventListener('click', (e) => { if (e.target === m.el || e.target.closest('[data-close]')) setBusy(false); });
      }));
    },
  });
}
