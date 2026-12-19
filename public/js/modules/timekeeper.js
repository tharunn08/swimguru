// Timekeeper (mobile-first): one lane, one watch.
// The meet director assigns each timekeeper a lane; before the race the timekeeper picks event and heat,
// and the screen shows the swimmer in their lane.
// Start on the starting signal, Stop when the swimmer touches, check or edit the time, then Save.
import { api, esc, $, $$, toast, empty, STATUS_LABEL } from '../ui.js';

const KEY = 'tk_state';      // chosen competition / event / heat / lane
const WATCH = 'tk_watch';    // running watch, kept so a refresh or screen lock doesn't lose it
const load = (k) => JSON.parse(localStorage.getItem(k) || '{}');
const store = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const saved = () => load(KEY);
const save = (s) => store(KEY, { ...saved(), ...s });
const watch = () => ({ start: null, stoppedAt: null, ...load(WATCH) });
const elapsed = (w) => (w.start ? (w.stoppedAt ?? Date.now()) - w.start : 0);

export const fmtMs = (ms) => {
  const cs = Math.floor(ms / 10);
  return `${String(Math.floor(cs / 6000)).padStart(2, '0')}:${String(Math.floor((cs % 6000) / 100)).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};
const splitTime = (t) => { const m = String(t || '').match(/^(\d+):(\d{2})\.(\d{2})$/); return m ? [m[1], m[2], m[3]] : ['00', '00', '00']; };

export async function render(view) {
  const comps = (await api('/competitions')).filter((c) => ['running', 'entries_closed', 'entries_open'].includes(c.status));
  if (!comps.length) { view.innerHTML = `<div class="page narrow"><h1>Timekeeper</h1>${empty('No competition is running yet. The meet manager sets the competition to "Meet in progress".')}</div>`; return; }
  const st = saved();
  const comp = comps.find((c) => c.id === st.c) || comps.find((c) => c.status === 'running') || comps[0];
  const myLane = (await api(`/competitions/${comp.id}/my-lane`)).lane;
  view.innerHTML = `<div class="page narrow tk"><h1>⏱️ Lane ${myLane ?? '?'} timekeeper</h1><div id="tkbody"></div></div>`;
  const body = $('#tkbody', view);
  let sheet = [];
  let editing = false; // timekeeper chose to edit a time that's already saved
  const refresh = async () => { sheet = await api(`/competitions/${comp.id}/heats`); draw(); };

  const draw = () => {
    const s = saved();
    const w = watch();
    const evs = sheet.filter((e) => e.entry_count);
    const ev = evs.find((e) => e.id === s.e) || evs.find((e) => e.status !== 'official') || evs[0];
    if (!ev) { body.innerHTML = empty('No entries yet.'); return; }
    const heats = ev.heats.length ? ev.heats : [{ heat: 1, lanes: [] }];
    const heat = heats.find((x) => x.heat === s.h) || heats.find((x) => x.lanes.some((l) => !l.result_status)) || heats[0];
    const lane = myLane;
    let entry = lane ? heat.lanes.find((x) => x.lane === lane) : null;
    if (!entry && lane && s.u) entry = ev.unseeded.find((x) => x.id === s.u); // swimmer chosen for an unseeded lane
    const running = w.start && !w.stoppedAt;
    const stopped = w.start && w.stoppedAt;
    const official = ev.status === 'official';
    const hasSaved = entry?.result_status;
    const showEdit = entry && !official && !entry.scratched && (stopped || editing);
    const [mm, ss, hh] = stopped ? splitTime(fmtMs(elapsed(w))) : splitTime(entry?.result);

    body.innerHTML = `
      <section class="card setup ${running ? 'locked' : ''}">
        <h2>1. Your lane</h2>
        <div class="grid2">
          <label class="field"><span>Competition</span><select id="tkc" ${running ? 'disabled' : ''}>${comps.map((c) => `<option value="${c.id}" ${c.id === comp.id ? 'selected' : ''}>${esc(c.name)} · ${esc(STATUS_LABEL[c.status])}</option>`).join('')}</select></label>
          <label class="field"><span>Event</span><select id="tke" ${running ? 'disabled' : ''}>${evs.map((e) => `<option value="${e.id}" ${e.id === ev.id ? 'selected' : ''}>#${e.number} ${esc(e.name)}${e.status === 'official' ? ' ✔' : ''}</option>`).join('')}</select></label>
          <label class="field"><span>Heat</span><select id="tkh" ${running ? 'disabled' : ''}>${heats.map((x) => `<option value="${x.heat}" ${x.heat === heat.heat ? 'selected' : ''}>Heat ${x.heat} of ${heats.length}</option>`).join('')}</select></label>
          <div class="field"><span>Lane</span><div class="lock-note">${lane ? `Lane ${lane} (assigned by the meet director)` : 'Not assigned yet'}</div></div>
        </div>
        ${lane && !heat.lanes.find((x) => x.lane === lane) && ev.unseeded.length ? `<label class="field"><span>Swimmer in lane ${lane}</span><select id="tku" ${running ? 'disabled' : ''}><option value="">Choose the swimmer…</option>
          ${ev.unseeded.map((x) => `<option value="${x.id}" ${x.id === entry?.id ? 'selected' : ''}>${esc(x.name)}${x.team ? ' · ' + esc(x.team) : ''}</option>`).join('')}</select></label>` : ''}
        <div class="swimmer-box">${!lane ? '<span class="muted">You have not been given a lane for this competition. Ask the meet director to assign you one.</span>'
          : entry ? `<span class="ln-big">${lane}</span><div><b>${esc(entry.name)}</b><br><small class="muted">${esc(entry.team || '')} · seed ${esc(entry.seed_time)}</small></div>`
          : '<span class="muted">No swimmer in this lane for this heat.</span>'}</div>
      </section>

      <section class="card stopwatch ${running ? 'running' : ''}">
        <h2>2. Time the race</h2>
        ${official ? '<div class="notice">Results for this event are official. Only the meet manager can change them now.</div>' : ''}
        <div class="sw-display" id="swd">${fmtMs(elapsed(w))}</div>
        ${running ? '<button class="btn big block sw-stop" id="swStop">■ STOP</button>'
          : stopped ? '<button class="btn big block ghost" id="swReset">↺ Reset watch</button>'
          : `<button class="btn big block sw-start" id="swStart" ${entry && !official && !entry.scratched ? '' : 'disabled'}>▶ START</button>`}
        ${entry?.scratched ? '<p class="saved-line">This swimmer was scratched by the clerk of course.</p>' : ''}
        ${hasSaved && !stopped && !editing ? `<p class="saved-line">Saved: <b>${esc(entry.result_status === 'OK' ? entry.result : entry.result_status)}</b>
          ${official || (entry.result_status !== 'OK' && entry.result_status !== 'DNF') ? '' : '<button class="link" id="editSaved">Edit</button>'}</p>` : ''}
      </section>

      ${showEdit ? `<section class="card edit-time">
        <h2>3. Check and save</h2>
        <p class="muted small">Edit the time if needed (minutes : seconds . hundredths). Mark DNF if the swimmer did not finish.</p>
        <div class="time-edit">
          <label><input id="tmm" inputmode="numeric" maxlength="2" value="${mm}" aria-label="Minutes"><small>min</small></label><span>:</span>
          <label><input id="tss" inputmode="numeric" maxlength="2" value="${ss}" aria-label="Seconds"><small>sec</small></label><span>.</span>
          <label><input id="thh" inputmode="numeric" maxlength="2" value="${hh}" aria-label="Hundredths"><small>1/100</small></label>
        </div>
        <div class="seg status-seg">${['OK', 'DNF'].map((x) => `<label><input type="radio" name="rs" value="${x}" ${(stopped ? 'OK' : entry.result_status === 'DNF' ? 'DNF' : 'OK') === x ? 'checked' : ''}> ${x === 'OK' ? 'Finished' : x}</label>`).join('')}</div>
        <button class="btn primary big block" id="saveTime">💾 Save time</button>
        ${editing ? '<button class="btn ghost block" id="cancelEdit">Cancel</button>' : ''}
      </section>` : ''}

      ${hasSaved && !stopped && !editing ? '<button class="btn big block" id="nextRace">Next race, same lane →</button>' : ''}

      <details class="card others"><summary>All lanes in this heat</summary>
        <ul class="plain">${heat.lanes.map((x) => `<li>Lane ${x.lane}: ${esc(x.name)} ${x.result_status ? `· <b>${esc(x.result_status === 'OK' ? x.result : x.result_status)}</b>` : ''}</li>`).join('') || '<li class="muted">Heats not allocated yet.</li>'}</ul></details>`;

    const reset = () => { store(WATCH, {}); editing = false; };
    $('#tkc', body).addEventListener('change', (e) => { save({ c: Number(e.target.value), e: null, h: null, u: null }); render(view); });
    $('#tke', body).addEventListener('change', (e) => { save({ e: Number(e.target.value), h: null, u: null }); reset(); draw(); });
    $('#tkh', body).addEventListener('change', (e) => { save({ e: ev.id, h: Number(e.target.value), u: null }); reset(); draw(); });
    $('#tku', body)?.addEventListener('change', (e) => { save({ u: Number(e.target.value) || null }); draw(); });
    $('#swStart', body)?.addEventListener('click', () => {
      save({ e: ev.id, h: heat.heat });
      store(WATCH, { start: Date.now(), stoppedAt: null }); editing = false;
      if (navigator.vibrate) navigator.vibrate(60); draw();
    });
    $('#swStop', body)?.addEventListener('click', () => {
      const x = watch(); x.stoppedAt = Date.now(); store(WATCH, x);
      if (navigator.vibrate) navigator.vibrate([40, 40, 40]); draw();
    });
    $('#swReset', body)?.addEventListener('click', () => {
      if (!confirm('Reset the watch? The stopped time has not been saved.')) return;
      reset(); draw();
    });
    $('#editSaved', body)?.addEventListener('click', () => { editing = true; draw(); });
    $('#cancelEdit', body)?.addEventListener('click', () => { editing = false; draw(); });
    // Keep the fields to two digits and move to the next one automatically.
    $$('.time-edit input', body).forEach((inp, i, all) => inp.addEventListener('input', () => {
      inp.value = inp.value.replace(/\D/g, '').slice(0, 2);
      if (inp.value.length === 2 && all[i + 1]) all[i + 1].focus();
    }));
    $('#saveTime', body)?.addEventListener('click', async () => {
      const status = $('input[name=rs]:checked', body).value;
      const p2 = (v) => String(v || '0').padStart(2, '0');
      const m = p2($('#tmm', body).value), sec = $('#tss', body).value, h2 = p2($('#thh', body).value);
      if (status === 'OK' && Number(sec) > 59) return toast('Seconds must be 59 or less.', 'err');
      const time = `${m}:${p2(sec)}.${h2}`;
      if (status === 'OK' && time === '00:00.00') return toast('Enter the time first.', 'err');
      try {
        await api(`/entries/${entry.id}/result`, { method: 'PUT', body: { status, time: status === 'OK' ? time : '', lane: entry.lane ? undefined : lane, heat: heat.heat } });
        toast(status === 'OK' ? `Saved ${time} for ${entry.name}` : `${entry.name}: ${status}`);
        reset(); await refresh();
      } catch (err) { toast(err.message, 'err'); }
    });
    $('#nextRace', body)?.addEventListener('click', () => {
      const hi = heats.findIndex((x) => x.heat === heat.heat);
      if (heats[hi + 1]) save({ e: ev.id, h: heats[hi + 1].heat, u: null });
      else {
        const ei = evs.findIndex((e) => e.id === ev.id);
        if (!evs[ei + 1]) return toast('That was the last race.');
        save({ e: evs[ei + 1].id, h: null, u: null });
      }
      reset(); draw(); window.scrollTo(0, 0);
    });
  };

  await refresh();
  let raf;
  const tick = () => { const d = document.getElementById('swd'); if (d && watch().start && !watch().stoppedAt) d.textContent = fmtMs(elapsed(watch())); raf = requestAnimationFrame(tick); };
  raf = requestAnimationFrame(tick);
  const es = new EventSource(`/api/live?competition=${comp.id}`);
  let t;
  // Refresh lane data from other timekeepers, but never while this watch is running or a time is being edited.
  const soon = () => { clearTimeout(t); t = setTimeout(() => { if (!watch().start && !editing) refresh(); }, 600); };
  ['result', 'heats', 'entries'].forEach((k) => es.addEventListener(k, soon));
  return () => { es.close(); cancelAnimationFrame(raf); };
}
