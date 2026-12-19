// Users & teams (management only): create coach, timekeeper, management, swimmer and parent logins; manage clubs.
import { api, esc, $, $$, toast, modal, confirmBox, field, input, select, badge, empty, ROLE_LABEL } from '../ui.js';
import { state } from '../app.js';

export async function render(view, params = {}) {
  const [users, teams] = await Promise.all([api('/users'), api('/teams')]);
  const teamOpts = [['', 'None'], ...teams.map((t) => [t.id, t.name])];
  const roleOpts = Object.entries(ROLE_LABEL);
  view.innerHTML = `<div class="page">
    <h1>Users & teams</h1>
    <div class="grid-main">
      <section class="card"><div class="row between wrap"><h2>Logins (${users.length})</h2><button class="btn primary" id="addu">+ Create login (choose role)</button></div>
        <div class="seg small" id="rf"><a href="#" data-r="" class="on">All</a>${roleOpts.map(([k, l]) => `<a href="#" data-r="${k}">${l}</a>`).join('')}</div>
        <div class="table-wrap"><table class="table responsive"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Team</th><th></th></tr></thead><tbody id="ub"></tbody></table></div>
      </section>
      <aside class="card"><div class="row between"><h2>Teams / clubs</h2><button class="btn small primary" id="addt">+ Team</button></div>
        ${teams.length ? `<table class="table small">${teams.map((t) => `<tr><td>${esc(t.name)}</td><td>${esc(t.code || '')}</td>
          <td class="right nowrap"><button class="btn small ghost" data-et="${t.id}">Edit</button><button class="btn small ghost danger" data-dt="${t.id}">✕</button></td></tr>`).join('')}</table>` : empty('No teams yet.')}
      </aside></div></div>`;
  const drawUsers = (role = '') => {
    $('#ub', view).innerHTML = users.filter((u) => !role || u.role === role).map((u) => `<tr><td data-l="Name">${esc(u.name)}</td><td data-l="Email">${esc(u.email)}</td>
      <td data-l="Role">${badge(ROLE_LABEL[u.role], u.role)}</td><td data-l="Team">${esc(u.team_name || '–')}</td>
      <td class="right nowrap"><button class="btn small ghost" data-eu="${u.id}">Edit</button>${u.id !== state.user.id ? `<button class="btn small ghost danger" data-du="${u.id}">✕</button>` : ''}</td></tr>`).join('');
    $$('[data-eu]', view).forEach((b) => b.addEventListener('click', () => {
      const u = users.find((x) => x.id === Number(b.dataset.eu));
      modal(`Edit ${u.name}`, `<div class="grid2">${field('Name', input('name', u.name, 'required'))}${field('Role', select('role', roleOpts, u.role))}
        ${field('Team', select('team_id', teamOpts, u.team_id ?? ''))}${field('New password', input('password', '', 'type="password" minlength="6" autocomplete="new-password"'), 'Leave empty to keep the current one')}</div>`, {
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
      ${field('Role', select('role', roleOpts, 'timekeeper'))}${field('Team', select('team_id', teamOpts, ''), 'Coaches see the swimmers of their team')}
      ${field('Password', input('password', '', 'type="text" minlength="6" required autocomplete="off"'), 'Share it with the person; they can change it later')}</div>`, {
    onSubmit: async (d) => { await api('/users', { method: 'POST', body: d }); toast('Login created'); location.hash = '#/users'; render(view); },
  }));
  if (params.query?.get('new')) $('#addu', view).click();
  const teamForm = (t = {}) => `${field('Team name', input('name', t.name, 'required'))}${field('Short code', input('code', t.code, 'maxlength="6" placeholder="e.g. BSC"'))}`;
  $('#addt', view).addEventListener('click', () => modal('New team', teamForm(), {
    onSubmit: async (d) => { await api('/teams', { method: 'POST', body: d }); toast('Team added'); render(view); },
  }));
  $$('[data-et]', view).forEach((b) => b.addEventListener('click', () => {
    const t = teams.find((x) => x.id === Number(b.dataset.et));
    modal('Edit team', teamForm(t), { onSubmit: async (d) => { await api(`/teams/${t.id}`, { method: 'PUT', body: d }); toast('Saved'); render(view); } });
  }));
  $$('[data-dt]', view).forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('Delete this team? Swimmers stay, but become unattached.'))) return;
    await api(`/teams/${b.dataset.dt}`, { method: 'DELETE' }); render(view);
  }));
}
