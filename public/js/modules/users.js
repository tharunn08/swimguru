// Users & teams (management only): create logins for every role; manage clubs and approve club registrations.
import { api, esc, $, $$, toast, modal, confirmBox, field, input, select, badge, empty, ROLE_LABEL } from '../ui.js';
import { state } from '../app.js';

export async function render(view, params = {}) {
  const [users, teams, orgs] = await Promise.all([api('/users'), api('/teams'), api('/organizations')]);
  const teamOpts = [['', 'None'], ...teams.map((t) => [t.id, t.name])];
  const orgOpts = [['', 'None'], ...orgs.map((o) => [o.id, o.name])];
  const roleOpts = Object.entries(ROLE_LABEL);
  view.innerHTML = `<div class="page">
    <h1>Users & teams</h1>
    <div class="grid-main">
      <section class="card"><div class="row between wrap"><h2>Logins (${users.length})</h2><button class="btn primary" id="addu">+ Create login (choose role)</button></div>
        <div class="seg small" id="rf"><a href="#" data-r="" class="on">All</a>${roleOpts.map(([k, l]) => `<a href="#" data-r="${k}">${l}</a>`).join('')}</div>
        <div class="table-wrap"><table class="table responsive"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Club / academy</th><th></th></tr></thead><tbody id="ub"></tbody></table></div>
      </section>
      <aside class="card"><div class="row between"><h2>Clubs (${teams.length})</h2><button class="btn small primary" id="addt">+ Club</button></div>
        ${teams.some((t) => t.status === 'pending') ? '<p class="notice">New club registrations wait for your approval. Approved clubs appear in the swimmer registration form, and their club admins can add swimmers and enter events.</p>' : ''}
        ${teams.length ? `<table class="table small">${teams.map((t) => `<tr><td><b>${esc(t.name)}</b>${t.code ? ` <small class="muted">${esc(t.code)}</small>` : ''}
            <br><small class="muted">${[t.city, t.contact_name, t.admin_email || t.email, t.phone].filter(Boolean).map(esc).join(' · ')}${t.city || t.contact_name || t.email || t.admin_email ? ' · ' : ''}${t.swimmers} swimmer${t.swimmers === 1 ? '' : 's'}</small></td>
          <td>${t.status === 'active' ? '' : badge(t.status === 'pending' ? 'Pending' : 'Rejected', t.status)}</td>
          <td class="right nowrap">${t.status !== 'active' ? `<button class="btn small primary" data-st="${t.id}" data-to="active">Approve</button>` : ''}${t.status === 'pending' ? `<button class="btn small ghost" data-st="${t.id}" data-to="rejected">Reject</button>` : ''}
            <button class="btn small ghost" data-et="${t.id}">Edit</button><button class="btn small ghost danger" data-dt="${t.id}">✕</button></td></tr>`).join('')}</table>` : empty('No clubs yet.')}
      </aside></div></div>`;
  const drawUsers = (role = '') => {
    $('#ub', view).innerHTML = users.filter((u) => !role || u.role === role).map((u) => `<tr><td data-l="Name">${esc(u.name)}</td><td data-l="Email">${esc(u.email)}</td>
      <td data-l="Role">${badge(ROLE_LABEL[u.role], u.role)}</td><td data-l="Club / academy">${esc(u.org_name || u.team_name || '–')}</td>
      <td class="right nowrap"><button class="btn small ghost" data-eu="${u.id}">Edit</button>${u.id !== state.user.id ? `<button class="btn small ghost danger" data-du="${u.id}">✕</button>` : ''}</td></tr>`).join('');
    $$('[data-eu]', view).forEach((b) => b.addEventListener('click', () => {
      const u = users.find((x) => x.id === Number(b.dataset.eu));
      modal(`Edit ${u.name}`, `<div class="grid2">${field('Name', input('name', u.name, 'required'))}${field('Role', select('role', roleOpts, u.role))}
        ${field('Club', select('team_id', teamOpts, u.team_id ?? ''))}${field('Academy', select('org_id', orgOpts, u.org_id ?? ''), 'For academy admins and academy coaches')}${field('New password', input('password', '', 'type="password" minlength="6" autocomplete="new-password"'), 'Leave empty to keep the current one')}</div>`, {
        onSubmit: async (d) => { await api(`/users/${u.id}`, { method: 'PUT', body: d }); toast('Saved'); render(view); },
      });
    }));
    $$('[data-du]', view).forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmBox('Delete this login? Swimmer profiles stay.'))) return;
      await api(`/users/${b.dataset.du}`, { method: 'DELETE' }); toast('Deleted'); render(view);
    }));
  };
  drawUsers();
  $$('#rf a', view).forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault(); $$('#rf a', view).forEach((x) => x.classList.toggle('on', x === a)); drawUsers(a.dataset.r);
  }));
  $('#addu', view).addEventListener('click', () => modal('New login', `<div class="grid2">
      ${field('Name', input('name', '', 'required'))}${field('Email', input('email', '', 'type="email" required'))}
      ${field('Role', select('role', roleOpts, 'timekeeper'))}${field('Club', select('team_id', teamOpts, ''), 'Coaches and club admins see the swimmers of their club')}${field('Academy', select('org_id', orgOpts, ''), 'Required for academy admins; academy coaches mark attendance for their batches')}
      ${field('Password', input('password', '', 'type="text" minlength="6" required autocomplete="off"'), 'Share it with the person; they can change it later')}</div>`, {
    onSubmit: async (d) => { await api('/users', { method: 'POST', body: d }); toast('Login created'); location.hash = '#/users'; render(view); },
  }));
  if (params.query?.get('new')) $('#addu', view).click();
  const teamForm = (t = {}) => `<div class="grid2">${field('Club name', input('name', t.name, 'required'))}${field('Short code', input('code', t.code, 'maxlength="6" placeholder="e.g. BSC"'))}
    ${field('City', input('city', t.city))}${field('Contact person', input('contact_name', t.contact_name))}
    ${field('Club email', input('email', t.email, 'type="email"'))}${field('Club phone', input('phone', t.phone, 'type="tel"'))}
    ${t.id ? field('Status', select('status', [['active', 'Approved'], ['pending', 'Waiting for approval'], ['rejected', 'Rejected']], t.status)) : ''}</div>`;
  $('#addt', view).addEventListener('click', () => modal('New club', teamForm(), {
    wide: true, onSubmit: async (d) => { await api('/teams', { method: 'POST', body: d }); toast('Club added'); render(view); },
  }));
  $$('[data-st]', view).forEach((b) => b.addEventListener('click', async () => {
    await api(`/teams/${b.dataset.st}`, { method: 'PUT', body: { status: b.dataset.to } });
    toast(b.dataset.to === 'active' ? 'Club approved' : 'Club rejected'); render(view);
  }));
  $$('[data-et]', view).forEach((b) => b.addEventListener('click', () => {
    const t = teams.find((x) => x.id === Number(b.dataset.et));
    modal('Edit club', teamForm(t), { wide: true, onSubmit: async (d) => { await api(`/teams/${t.id}`, { method: 'PUT', body: d }); toast('Saved'); render(view); } });
  }));
  $$('[data-dt]', view).forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('Delete this club? Swimmers stay, but become unattached.'))) return;
    await api(`/teams/${b.dataset.dt}`, { method: 'DELETE' }); render(view);
  }));
}
