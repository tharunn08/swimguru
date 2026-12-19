// My club (Club Admin, coaches): approval status, club details, coaches, Excel upload of swimmers and quick links.
import { api, esc, $, $$, toast, modal, confirmBox, field, input, badge, empty, importDialog } from '../ui.js';
import { state, refreshUser } from '../app.js';

const STATUS = { pending: 'Waiting for approval', active: 'Approved', rejected: 'Not approved' };

export const swimmerUpload = (onDone) => importDialog({
  title: 'Upload club swimmers from Excel', endpoint: '/import/swimmers', templateUrl: '/api/import/swimmers/template.xlsx',
  intro: state.user.role === 'club'
    ? 'Download the template, fill the "Swimmers" sheet (one swimmer per row) and optionally the "Club" sheet with your club details, then upload it. Swimmers are added to your club as active; existing swimmers (same name and date of birth) are updated.'
    : 'Upload a sheet with one swimmer per row. Swimmers are added to your club as active.',
  columns: [['first_name', 'First'], ['last_name', 'Last'], ['dob', 'DOB'], ['gender', 'Gender'], ['parent_email', 'Parent email']],
  onDone,
});

export async function render(view) {
  await refreshUser();
  const { club, counts, staff } = await api('/club');
  const isAdmin = state.user.role === 'club';
  const active = club.status === 'active';
  view.innerHTML = `<div class="page">
    <div class="row between wrap"><h1>${esc(club.name)}</h1>${badge(STATUS[club.status], club.status === 'active' ? 'active' : club.status === 'pending' ? 'pending' : 'inactive')}</div>
    <p class="muted">${[club.code, club.city].filter(Boolean).map(esc).join(' · ') || 'Club'}</p>
    ${club.status === 'pending' ? `<div class="notice">Your club is waiting for approval by the Meet Director. You can fill in your club details now; adding swimmers, uploading Excel sheets and entering events open once the club is approved.</div>` : ''}
    ${club.status === 'rejected' ? `<div class="notice">The Meet Director has not approved this club. Contact the meet organisers if this is a mistake.</div>` : ''}
    <div class="stats">
      <a class="stat" href="#/swimmers"><b>${counts.active}</b><span>Active swimmers</span></a>
      <a class="stat ${counts.pending ? 'warn' : ''}" href="#/swimmers?status=pending"><b>${counts.pending}</b><span>Awaiting your approval</span></a>
      <a class="stat" href="#/entries"><b>${counts.entries}</b><span>Event entries</span></a>
    </div>
    ${active ? `<div class="row gap wrap quick">
      <button class="btn primary" id="upload">⬆ Upload swimmers (Excel)</button>
      <a class="btn" href="#/swimmers">🏊 Swimmers</a>
      <a class="btn" href="#/entries">📝 Enter events</a>
      <a class="btn ghost" href="/api/import/swimmers/template.xlsx" download>⬇ Excel template</a></div>` : ''}
    <div class="grid-main">
      <section class="card"><h2>Club details</h2>
        ${isAdmin ? `<form id="cf"><div class="grid2">
          ${field('Club name', input('name', club.name, 'required minlength="3"'))}
          ${field('Short code', input('code', club.code, 'maxlength="6"'))}
          ${field('City', input('city', club.city))}
          ${field('Contact person', input('contact_name', club.contact_name))}
          ${field('Club email', input('email', club.email, 'type="email"'))}
          ${field('Club phone', input('phone', club.phone, 'type="tel"'))}
        </div><button class="btn primary">Save club details</button></form>`
        : `<p>${esc(club.contact_name || '')}<br>${esc(club.email || '')}<br>${esc(club.phone || '')}</p>`}
      </section>
      <aside class="card"><div class="row between"><h2>Club admins & coaches</h2>${isAdmin ? '<button class="btn small primary" id="addc">+ Coach</button>' : ''}</div>
        ${staff.length ? `<table class="table small">${staff.map((u) => `<tr><td><b>${esc(u.name)}</b><br><small class="muted">${esc(u.email)}</small></td>
          <td>${badge(u.role === 'club' ? 'Club Admin' : 'Coach', u.role)}</td>
          <td class="right">${isAdmin && u.role === 'coach' ? `<button class="btn small ghost danger" data-dc="${u.id}">✕</button>` : ''}</td></tr>`).join('')}</table>` : empty('No coaches yet.')}
        <p class="muted">Coaches see and manage your club's swimmers and can enter them in events.</p>
      </aside>
    </div></div>`;

  $('#upload', view)?.addEventListener('click', () => swimmerUpload(() => render(view)));
  $('#cf', view)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    try { await api('/club', { method: 'PUT', body: d }); toast('Club details saved'); render(view); }
    catch (err) { toast(err.message, 'err'); }
  });
  $('#addc', view)?.addEventListener('click', () => modal('New coach login', `<div class="grid2">
      ${field('Name', input('name', '', 'required'))}${field('Email', input('email', '', 'type="email" required'))}
      ${field('Password', input('password', '', 'type="text" minlength="6" required autocomplete="off"'), 'Share it with the coach; they can change it under My account')}</div>`, {
    onSubmit: async (d) => { await api('/club/coaches', { method: 'POST', body: d }); toast('Coach login created'); render(view); },
  }));
  $$('[data-dc]', view).forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('Remove this coach login? Swimmers stay in the club.'))) return;
    await api(`/club/coaches/${b.dataset.dc}`, { method: 'DELETE' }); toast('Coach removed'); render(view);
  }));
}
