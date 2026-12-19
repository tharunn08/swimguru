// Login, self-registration (swimmer, parent or club) and account settings.
import { api, esc, $, toast, formData, field, input, select, ROLE_LABEL } from '../ui.js';
import { state, refreshUser } from '../app.js';

export async function render(view, { pattern }) {
  if (pattern === '/register') return register(view);
  if (pattern === '/register-club') return registerClub(view);
  if (pattern === '/account') return account(view);
  return login(view, (await api('/auth/me')).demo);
}

function goAfterLogin() {
  const next = sessionStorage.getItem('after_login');
  sessionStorage.removeItem('after_login');
  const home = { admin: '#/platform', academy: '#/academy', store: '#/store-admin', timekeeper: '#/timer', referee: '#/referee', clerk: '#/clerk', judge: '#/judge',
    coach: state.user.org_id ? '#/attendance' : '#/swimmers', club: '#/club', parent: '#/memberships', swimmer: '#/memberships' }[state.user.role] || '#/';
  location.hash = next && next !== '#/login' ? next : home;
}

function login(view, demo) {
  view.innerHTML = `<div class="page narrow">
    <div class="card auth-card">
      <h1>Log in</h1>
      <p class="muted">One login for academy staff, coaches, meet officials, store staff, swimmers and parents. You see the screens for your role.</p>
      <form id="f">
        ${field('Email', input('email', '', 'type="email" required autocomplete="username"'))}
        ${field('Password', input('password', '', 'type="password" required autocomplete="current-password"'))}
        <button class="btn primary block">Log in</button>
      </form>
      <p class="center">New swimmer? <a href="#/register">Register here</a> · New club? <a href="#/register-club">Register your club</a></p>
      ${demo ? `<details class="demo"><summary>Demo accounts</summary>
        <p class="muted">All use the password <code>password</code>. Tap one to fill it in.</p>
        <div class="chips">${['admin', 'academy', 'coach3', 'store', 'operator', 'referee', 'clerk', 'timer', 'judge', 'coach', 'parent', 'swimmer'].map((r) =>
          `<button type="button" class="chip" data-email="${r}@swimmeet.local">${r}@swimmeet.local</button>`).join('')}</div>
      </details>` : ''}
    </div></div>`;
  view.querySelectorAll('[data-email]').forEach((b) => b.addEventListener('click', () => {
    $('[name=email]', view).value = b.dataset.email; $('[name=password]', view).value = 'password';
  }));
  $('#f', view).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { user } = await api('/auth/login', { method: 'POST', body: formData(e.target) });
      state.user = user; await refreshUser(); toast(`Welcome, ${user.name}`); goAfterLogin();
    } catch (err) { toast(err.message, 'err'); }
  });
}

async function register(view) {
  const teams = await api('/teams');
  view.innerHTML = `<div class="page narrow"><div class="card">
    <h1>Swimmer registration</h1>
    <p class="muted">Create a login and register the swimmer. Your club admin, coach or the meet director approves new swimmers before they can enter events.</p>
    <div class="notice">Registering a whole club? <a href="#/register-club">Register your club</a> instead. Officials don't register here: the Meet Director creates their logins.</div>
    <form id="f">
      <fieldset><legend>Who is registering?</legend>
        <div class="seg">
          <label><input type="radio" name="role" value="swimmer" checked> I am the swimmer</label>
          <label><input type="radio" name="role" value="parent"> I am a parent / guardian</label>
        </div>
      </fieldset>
      <fieldset><legend>Login details</legend>
        ${field('Your full name', input('name', '', 'required autocomplete="name"'))}
        ${field('Email', input('email', '', 'type="email" required autocomplete="email"'))}
        ${field('Password', input('password', '', 'type="password" minlength="6" required autocomplete="new-password"'), 'At least 6 characters')}
      </fieldset>
      <fieldset><legend>Swimmer details</legend>
        <div class="grid2">
          ${field('First name', input('first_name', '', 'required'))}
          ${field('Last name', input('last_name', '', 'required'))}
          ${field('Date of birth', input('dob', '', 'type="date" required'))}
          ${field('Gender', select('gender', [['', 'Choose…'], ['F', 'Female'], ['M', 'Male']], '', 'required'))}
          ${field('Club you represent', select('team_id', [['', 'No club / unattached'], ...teams.map((t) => [t.id, t.name + (t.city ? ` (${t.city})` : '')])], ''), 'Your club admin approves your registration')}
          ${field('Phone', input('phone', '', 'type="tel" autocomplete="tel"'))}
        </div>
        ${field('Medical notes (optional)', '<textarea name="medical_notes" rows="2"></textarea>')}
      </fieldset>
      <button class="btn primary block">Register</button>
    </form>
    <p class="center">Already registered? <a href="#/login">Log in</a></p>
  </div></div>`;
  $('#f', view).addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    try {
      const { user } = await api('/auth/register', { method: 'POST', body: {
        role: d.role, name: d.name, email: d.email, password: d.password,
        swimmer: { first_name: d.first_name, last_name: d.last_name, dob: d.dob, gender: d.gender, team_id: d.team_id, phone: d.phone, medical_notes: d.medical_notes },
      } });
      state.user = user; await refreshUser();
      toast(d.team_id ? 'Registration received. Your club will approve it shortly.' : 'Registration received. The meet director will approve it shortly.');
      location.hash = '#/swimmers';
    } catch (err) { toast(err.message, 'err'); }
  });
}

function registerClub(view) {
  view.innerHTML = `<div class="page narrow"><div class="card">
    <h1>Club registration</h1>
    <p class="muted">Register your swimming club and create the club admin login. The Meet Director approves new clubs. Once approved you can add swimmers (one by one or from an Excel sheet), add coaches and enter events for your swimmers.</p>
    <form id="f">
      <fieldset><legend>Club details</legend>
        <div class="grid2">
          ${field('Club name', input('club_name', '', 'required minlength="3" autocomplete="organization"'))}
          ${field('Short code', input('club_code', '', 'maxlength="6" placeholder="e.g. BSC"'), 'Shown on heat sheets and results')}
          ${field('City', input('city', '', 'autocomplete="address-level2"'))}
          ${field('Club phone', input('phone', '', 'type="tel" autocomplete="tel"'))}
        </div>
      </fieldset>
      <fieldset><legend>Club admin login</legend>
        ${field('Your full name', input('name', '', 'required autocomplete="name"'))}
        ${field('Email', input('email', '', 'type="email" required autocomplete="email"'))}
        ${field('Password', input('password', '', 'type="password" minlength="6" required autocomplete="new-password"'), 'At least 6 characters')}
      </fieldset>
      <button class="btn primary block">Register club</button>
    </form>
    <p class="center">Already registered? <a href="#/login">Log in</a> · Registering a single swimmer? <a href="#/register">Swimmer registration</a></p>
  </div></div>`;
  $('#f', view).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('/auth/register-club', { method: 'POST', body: formData(e.target) });
      state.user = r.user; state.club = r.club;
      toast('Club registered. The Meet Director will approve it shortly.');
      location.hash = '#/club';
    } catch (err) { toast(err.message, 'err'); }
  });
}

async function account(view) {
  await refreshUser();
  const u = state.user;
  view.innerHTML = `<div class="page narrow">
    <h1>My account</h1>
    <div class="card"><p><b>${esc(u.name)}</b><br>${esc(u.email)}<br><span class="muted">${esc(ROLE_LABEL[u.role])} login${state.club ? ' · ' + esc(state.club.name) : ''}</span></p></div>
    <div class="card"><h2>Change password</h2>
      <form id="f">
        ${field('Current password', input('current', '', 'type="password" required autocomplete="current-password"'))}
        ${field('New password', input('next', '', 'type="password" minlength="6" required autocomplete="new-password"'))}
        <button class="btn primary">Update password</button>
      </form></div></div>`;
  $('#f', view).addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('/auth/password', { method: 'POST', body: formData(e.target) }); toast('Password updated'); e.target.reset(); }
    catch (err) { toast(err.message, 'err'); }
  });
}
