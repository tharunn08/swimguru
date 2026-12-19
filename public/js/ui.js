// Small UI toolkit shared by all modules: API calls, escaping, toasts, modals, forms, time helpers.
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function toast(msg, kind = 'ok') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, kind === 'err' ? 5000 : 2500);
}

// Run an async action and report errors as toasts.
export async function attempt(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
  catch (e) { toast(e.message, 'err'); throw e; }
}

export function formData(form) {
  const out = {};
  for (const elx of form.elements) {
    if (!elx.name) continue;
    if (elx.type === 'checkbox') {
      if (elx.dataset.multi) { (out[elx.name] ||= []); if (elx.checked) out[elx.name].push(elx.value); }
      else out[elx.name] = elx.checked;
    } else if (elx.type === 'radio') { if (elx.checked) out[elx.name] = elx.value; }
    else out[elx.name] = elx.value;
  }
  return out;
}

export function modal(title, bodyHtml, { onSubmit, submitLabel = 'Save', wide = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <form class="modal-form">
        <div class="modal-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Close">✕</button></div>
        <div class="modal-body">${bodyHtml}</div>
        ${onSubmit ? `<div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary" type="submit">${esc(submitLabel)}</button></div>` : ''}
      </form></div>`;
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
  const form = $('form', wrap);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onSubmit) return;
    const btn = $('button[type=submit]', form);
    btn.disabled = true;
    try { if ((await onSubmit(formData(form), form)) !== false) close(); }
    catch (err) { toast(err.message, 'err'); }
    finally { btn.disabled = false; }
  });
  document.body.append(wrap);
  setTimeout(() => ($('input,select,textarea', wrap) || $('button', wrap))?.focus(), 30);
  return { el: wrap, close };
}

export function confirmBox(message, label = 'Delete') {
  return new Promise((resolve) => {
    const m = modal('Please confirm', `<p>${esc(message)}</p>`, { onSubmit: () => { resolve(true); }, submitLabel: label });
    m.el.addEventListener('click', (e) => { if (e.target === m.el || e.target.closest('[data-close]')) resolve(false); });
  });
}

export const field = (label, input, hint = '') =>
  `<label class="field"><span>${esc(label)}</span>${input}${hint ? `<small>${esc(hint)}</small>` : ''}</label>`;
export const input = (name, value = '', attrs = '') => `<input name="${name}" value="${esc(value)}" ${attrs}>`;
export const select = (name, options, value, attrs = '') =>
  `<select name="${name}" ${attrs}>${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
export const check = (name, label, checked, attrs = '') =>
  `<label class="check"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''} ${attrs}> <span>${esc(label)}</span></label>`;

export const TYPE_LABEL = { inhouse: 'In-house', club: 'Club', state: 'State', invitation: 'Invitation' };
export const STATUS_LABEL = { draft: 'Draft', entries_open: 'Entries open', entries_closed: 'Entries closed', running: 'Meet in progress', finished: 'Finished' };
export const EV_STATUS = { scheduled: 'Scheduled', seeded: 'Seeded', in_progress: 'In progress', official: 'Official' };
export const ROLE_LABEL = { admin: 'Super Admin', academy: 'Academy Admin', store: 'Store Manager', operator: 'Results Operator', referee: 'Meet Referee', clerk: 'Clerk of Course', timekeeper: 'Lane Timekeeper', judge: 'Stroke Judge', coach: 'Coach', club: 'Club Admin', swimmer: 'Swimmer', parent: 'Parent' };
export const badge = (text, kind = '') => `<span class="badge ${kind}">${esc(text)}</span>`;
export const empty = (msg) => `<div class="empty">${esc(msg)}</div>`;
export const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
export const fmtDateTime = (d) => (d ? new Date(String(d).replace(' ', 'T') + (String(d).includes('Z') ? '' : 'Z')).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
export function tabs(base, items, current) {
  return `<nav class="seg small tabsbar" aria-label="Sections">${items.map(([k, l]) => `<a href="#${base}${k ? '/' + k : ''}" class="${(current || '') === k ? 'on' : ''}">${l}</a>`).join('')}</nav>`;
}
export function loadScript(src) {
  return new Promise((ok, fail) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => fail(new Error('Could not load the payment window. Check your connection.')); document.head.append(s); });
}
export const fmtDate = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const today = () => new Date().toISOString().slice(0, 10);

export const fileToBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(new Error('Could not read the file.'));
  r.readAsDataURL(file);
});

// Two-step spreadsheet upload: pick file -> preview with row errors -> confirm import.
export function importDialog({ title, endpoint, templateUrl, intro, columns, onDone }) {
  const m = modal(title, `
    <p class="muted">${esc(intro)}</p>
    <p><a class="btn small ghost" href="${esc(templateUrl)}" download>⬇ Download Excel template</a></p>
    <label class="field"><span>Excel (.xlsx) or CSV file</span><input type="file" name="file" accept=".xlsx,.csv" required></label>
    <div id="imp-preview"></div>
    <div class="modal-foot inline"><button type="button" class="btn ghost" data-close>Cancel</button>
      <button type="button" class="btn" id="imp-check">Check file</button>
      <button type="button" class="btn primary" id="imp-go" disabled>Import</button></div>`, { wide: true });
  let payload = null;
  const pv = $('#imp-preview', m.el);
  const send = async (commit) => api(endpoint, { method: 'POST', body: { ...payload, commit } });
  $('[name=file]', m.el).addEventListener('change', () => { payload = null; $('#imp-go', m.el).disabled = true; pv.innerHTML = ''; });
  $('#imp-check', m.el).addEventListener('click', async () => {
    const f = $('[name=file]', m.el).files[0];
    if (!f) return toast('Choose a file first.', 'err');
    try {
      payload = { filename: f.name, data: await fileToBase64(f) };
      const r = await send(false);
      const s = r.summary;
      const c = r.club;
      const clubLine = c ? `<div class="import-summary">Club sheet: <b>${esc(c.name || '–')}</b> · ${c.errors?.length ? `<b class="err">${esc(c.errors.join('; '))}</b>` : esc(c.action === 'new' ? 'new club' : 'club details updated')}
        ${[c.code, c.city, c.contact_name, c.email, c.phone].filter(Boolean).map(esc).join(' · ')}${c.admin_email ? ` · club admin login: ${esc(c.admin_email)}` : ''}</div>` : '';
      pv.innerHTML = `${clubLine}<div class="import-summary"><b>${s.total}</b> rows · <b class="ok">${s.valid}</b> ready · <b class="${s.invalid ? 'err' : ''}">${s.invalid}</b> with problems</div>
        <div class="table-wrap short"><table class="table small"><thead><tr><th>Row</th>${columns.map(([, l]) => `<th>${esc(l)}</th>`).join('')}<th>Status</th></tr></thead><tbody>
        ${r.rows.map((x) => `<tr class="${x.errors.length ? 'row-err' : ''}"><td>${x.row}</td>${columns.map(([k]) => `<td>${esc(x[k] ?? '')}</td>`).join('')}
          <td>${x.errors.length ? esc(x.errors.join('; ')) : esc(x.action)}</td></tr>`).join('')}</tbody></table></div>
        ${s.invalid ? '<p class="muted">Rows with problems are skipped. Fix them in the sheet and upload again, or import the rest now.</p>' : ''}`;
      $('#imp-go', m.el).disabled = !s.valid;
    } catch (e) { toast(e.message, 'err'); }
  });
  $('#imp-go', m.el).addEventListener('click', async () => {
    $('#imp-go', m.el).disabled = true;
    try {
      const r = await send(true);
      toast(`Imported ${r.summary.valid} rows`);
      m.close();
      if (r.logins?.length) {
        modal('New logins created', `<p>Share these temporary passwords with the families. They can change them under My account.</p>
          <div class="table-wrap"><table class="table small"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Temporary password</th></tr></thead><tbody>
          ${r.logins.map((l) => `<tr><td>${esc(l.name)}</td><td>${esc(l.email)}</td><td>${esc(l.role)}</td><td><code>${esc(l.temporary_password)}</code></td></tr>`).join('')}
          </tbody></table></div>`, { wide: true });
      }
      onDone?.(r);
    } catch (e) { toast(e.message, 'err'); $('#imp-go', m.el).disabled = false; }
  });
  return m;
}
