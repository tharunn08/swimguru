// Meet referee (tablet / mobile): approve or reject stroke judges' DQs, override times with a reason,
// sign off an event's results, and see every change made to them.
import { api, esc, $, $$, toast, modal, field, input, select, badge, empty } from '../ui.js';
import { racePicker, resultText } from './race-picker.js';

export function render(view) {
  return racePicker(view, {
    key: 'ref_state', title: '⚖️ Referee',
    body: async (box, { comp, ev, heat, reload, setBusy }) => {
      const [reports, log] = await Promise.all([api(`/competitions/${comp.id}/dq-reports`), api(`/competitions/${comp.id}/result-log?event_id=${ev.id}`)]);
      const pending = reports.filter((d) => d.status === 'pending');
      box.innerHTML = `
        <section class="card ${pending.length ? 'attention' : ''}"><h2>DQs waiting for you (${pending.length})</h2>
          ${pending.length ? pending.map((d) => `<div class="dq-item">
            <div><b>${esc(d.swimmer)}</b> · ${esc(d.event)} · heat ${d.heat ?? '–'} lane ${d.lane ?? '–'}<br>
              <span>${esc(d.reason)}</span><br><small class="muted">Reported by ${esc(d.judge_name || '')} · time ${esc(d.time || '–')}</small></div>
            <div class="row gap"><button class="btn small primary" data-ok="${d.id}">Approve DQ</button><button class="btn small" data-no="${d.id}">Reject</button></div></div>`).join('')
            : '<p class="muted">No DQ reports waiting.</p>'}
        </section>
        <section class="card"><div class="row between wrap"><h2>Heat ${heat.heat} results</h2>
            ${ev.status === 'official' ? badge('Official', 'official') : '<button class="btn small primary" id="signoff">✔ Sign off event as official</button>'}</div>
          <p class="muted small">Tap Override to change a time or status. A reason is required and is kept in the change log.</p>
          ${heat.lanes.map((x) => `<div class="clerk-row"><span class="ln-big">${x.lane}</span>
            <div class="cw"><b>${esc(x.name)}</b><br><small class="muted">${esc(x.team || '')}</small></div>
            <div class="acts"><b class="tm">${esc(resultText(x)) || '—'}</b>${x.scratched ? '' : `<button class="btn small" data-ovr="${x.id}">Override</button>`}</div></div>`).join('') || empty('Heats are not allocated yet.')}
        </section>
        <section class="card"><h2>Change log for this event</h2>${log.length ? `<div class="table-wrap short"><table class="table small responsive"><thead><tr><th>When</th><th>Who</th><th>Swimmer</th><th>Change</th><th>Reason</th></tr></thead><tbody>
          ${log.map((l) => `<tr><td data-l="When" class="nowrap">${esc(l.created_at.slice(11, 16))}</td><td data-l="Who">${esc(l.user_name || '')}</td><td data-l="Swimmer">${esc(l.swimmer)} <small>H${l.heat ?? '–'} L${l.lane ?? '–'}</small></td>
            <td data-l="Change">${esc(l.action)}: ${esc(l.old_value || '—')} → ${esc(l.new_value || '—')}</td><td data-l="Reason">${esc(l.reason || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No changes yet.</p>'}</section>`;
      const decide = (id, decision) => {
        setBusy(true);
        const m = modal(decision === 'approved' ? 'Approve DQ' : 'Reject DQ', field('Note (optional)', input('note', '', 'placeholder="e.g. confirmed with chief judge"')), {
          submitLabel: decision === 'approved' ? 'Disqualify' : 'Reject',
          onSubmit: async (d) => { await api(`/dq-reports/${id}`, { method: 'PUT', body: { decision, note: d.note } }); toast(decision === 'approved' ? 'DQ approved' : 'DQ rejected'); setBusy(false); reload(); },
        });
        m.el.addEventListener('click', (e) => { if (e.target === m.el || e.target.closest('[data-close]')) setBusy(false); });
      };
      $$('[data-ok]', box).forEach((b) => b.addEventListener('click', () => decide(b.dataset.ok, 'approved')));
      $$('[data-no]', box).forEach((b) => b.addEventListener('click', () => decide(b.dataset.no, 'rejected')));
      $('#signoff', box)?.addEventListener('click', async () => {
        if (pending.some((d) => d.event_id === ev.id)) return toast('Decide the DQs for this event first.', 'err');
        await api(`/events/${ev.id}/status`, { method: 'PUT', body: { status: 'official' } }); toast('Event signed off'); reload();
      });
      $$('[data-ovr]', box).forEach((b) => b.addEventListener('click', () => {
        const x = heat.lanes.find((l) => l.id === Number(b.dataset.ovr));
        setBusy(true);
        const m = modal(`Override lane ${x.lane}: ${x.name}`, `<div class="grid2">
          ${field('Time (mm:ss.hh)', input('time', x.result_status === 'OK' ? x.result : '', 'inputmode="decimal" placeholder="00:00.00"'))}
          ${field('Status', select('status', [['OK', 'Finished'], ['DQ', 'DQ'], ['DNS', 'DNS'], ['DNF', 'DNF']], x.result_status || 'OK'))}</div>
          ${field('Reason', input('reason', '', 'required placeholder="e.g. backup watch used, touchpad failed"'))}`, {
          submitLabel: 'Save override',
          onSubmit: async (d) => { await api(`/entries/${x.id}/result`, { method: 'PUT', body: d }); toast('Override saved'); setBusy(false); reload(); },
        });
        m.el.addEventListener('click', (e) => { if (e.target === m.el || e.target.closest('[data-close]')) setBusy(false); });
      }));
    },
  });
}
