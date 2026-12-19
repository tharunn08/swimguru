// Clerk of course (tablet / mobile): check swimmers in before each heat; scratch or mark DNS.
import { api, esc, $$, toast } from '../ui.js';
import { racePicker, resultText } from './race-picker.js';

export function render(view) {
  return racePicker(view, {
    key: 'clerk_state', title: '📋 Clerk of course',
    intro: 'Check swimmers in for each heat. Scratch a swimmer withdrawn before the race, or mark DNS if they did not start.',
    body: (box, { ev, heat, reload }) => {
      const official = ev.status === 'official';
      const row = (x) => {
        const st = resultText(x);
        const canAct = !official && !(x.result_status && x.result_status !== 'DNS');
        return `<div class="clerk-row ${x.scratched ? 'scr' : x.result_status === 'DNS' ? 'dns' : ''}">
          <span class="ln-big">${x.lane ?? '–'}</span>
          <div class="cw"><b>${esc(x.name)}</b><br><small class="muted">${esc(x.team || '')} · seed ${esc(x.seed_time)}</small>${st ? `<br><span class="state">${esc(st)}</span>` : ''}</div>
          ${canAct ? `<div class="acts">${x.scratched ? `<button class="btn small" data-unscr="${x.id}">Undo scratch</button>`
            : x.result_status === 'DNS' ? `<button class="btn small" data-undns="${x.id}">Undo DNS</button>`
            : `<button class="btn small" data-scr="${x.id}">Scratch</button><button class="btn small danger" data-dns="${x.id}">DNS</button>`}</div>` : ''}
        </div>`;
      };
      box.innerHTML = `<div class="card">${official ? '<div class="notice">Results for this event are official.</div>' : ''}
        ${heat.lanes.map(row).join('') || '<p class="muted">Heats are not allocated yet. Swimmers entered in this event:</p>'}
        ${!heat.lanes.length ? ev.unseeded.map(row).join('') : ''}
        ${ev.scratched.length ? `<h3>Scratched</h3>${ev.scratched.filter((x) => !x.heat || x.heat !== heat.heat).map(row).join('')}` : ''}</div>`;
      const act = (sel, fn) => $$(sel, box).forEach((b) => b.addEventListener('click', async () => {
        try { await fn(b.dataset[Object.keys(b.dataset)[0]]); await reload(); } catch (e) { toast(e.message, 'err'); }
      }));
      act('[data-scr]', (id) => api(`/entries/${id}/scratch`, { method: 'PUT', body: { scratched: true } }).then(() => toast('Scratched')));
      act('[data-unscr]', (id) => api(`/entries/${id}/scratch`, { method: 'PUT', body: { scratched: false } }).then(() => toast('Scratch undone')));
      act('[data-dns]', (id) => api(`/entries/${id}/result`, { method: 'PUT', body: { status: 'DNS' } }).then(() => toast('Marked DNS')));
      act('[data-undns]', (id) => api(`/entries/${id}/result`, { method: 'PUT', body: { status: null, time: '' } }).then(() => toast('DNS removed')));
    },
  });
}
