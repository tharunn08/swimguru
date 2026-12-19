// App shell: session, role-based navigation and hash routing. Feature screens live in ./modules.
import { api, esc, $, toast, ROLE_LABEL } from './ui.js';
import * as auth from './modules/auth.js';
import * as dashboard from './modules/dashboard.js';
import * as config from './modules/config.js';
import * as swimmers from './modules/swimmers.js';
import * as entries from './modules/entries.js';
import * as meet from './modules/meet.js';
import * as timer from './modules/timekeeper.js';
import * as live from './modules/live.js';
import * as certs from './modules/certificates.js';
import * as users from './modules/users.js';
import * as reports from './modules/reports.js';
import * as referee from './modules/referee.js';
import * as clerk from './modules/clerk.js';
import * as judge from './modules/judge.js';
import * as club from './modules/club.js';

export const state = { user: null, club: null };

const ALL = ['admin', 'operator', 'referee', 'clerk', 'timekeeper', 'judge', 'coach', 'club', 'swimmer', 'parent'];
const TEAM = ['coach', 'club'];
// path pattern, module, roles allowed (null = public), nav label
const routes = [
  ['/', dashboard, null, 'Home', '🏠'],
  ['/live', live, null, 'Live results', '📡'],
  ['/live/:id', live, null],
  ['/login', auth, null],
  ['/register', auth, null],
  ['/register-club', auth, null],
  ['/club', club, TEAM, 'My club', '🏢'],
  ['/competitions', config, ['admin'], 'Competition setup', '⚙️'],
  ['/competitions/:id', config, ['admin']],
  ['/meet', meet, ['admin', 'operator'], 'Meet manager', '🏁'],
  ['/meet/:id', meet, ['admin', 'operator']],
  ['/timer', timer, ['timekeeper'], 'My lane', '⏱️'],
  ['/referee', referee, ['admin', 'referee'], 'Referee', '⚖️'],
  ['/clerk', clerk, ['admin', 'operator', 'clerk'], 'Clerk of course', '📋'],
  ['/judge', judge, ['judge', 'referee'], 'Stroke judge', '👁️'],
  ['/swimmers', swimmers, ['admin', 'operator', ...TEAM, 'parent', 'swimmer'], 'Swimmers', '🏊'],
  ['/swimmers/:id', swimmers, ['admin', 'operator', ...TEAM, 'parent', 'swimmer']],
  ['/entries', entries, ['admin', 'operator', ...TEAM, 'parent', 'swimmer'], 'Event entries', '📝'],
  ['/reports', reports, null, 'Reports', '🖨️'],
  ['/certificates', certs, ['admin', 'operator', ...TEAM, 'swimmer', 'parent'], 'Certificates', '🏅'],
  ['/users', users, ['admin'], 'Users & teams', '👥'],
  ['/account', auth, ALL],
];

function match(path) {
  for (const [pattern, mod, roles] of routes) {
    const pp = pattern.split('/'), xp = path.split('/');
    if (pp.length !== xp.length) continue;
    const params = {};
    if (pp.every((p, i) => (p.startsWith(':') ? ((params[p.slice(1)] = decodeURIComponent(xp[i])), true) : p === xp[i])))
      return { pattern, mod, roles, params };
  }
  return null;
}

function renderChrome() {
  const u = state.user;
  $('#userBox').innerHTML = u
    ? `<a href="#/account" class="user-chip" title="My account"><span class="avatar">${esc(u.name[0] || '?')}</span><span class="who"><b>${esc(u.name)}</b><small>${esc(ROLE_LABEL[u.role])}${state.club && ['club', 'coach'].includes(u.role) ? ' · ' + esc(state.club.name) : ''}</small></span></a>`
    : `<a class="btn small" href="#/login">Log in</a>`;
  const cur = location.hash.slice(1) || '/';
  $('#sidenav').innerHTML = routes
    .filter(([, , roles, label]) => label && (!roles || (u && roles.includes(u.role))))
    .map(([p, , , label, icon]) => `<a href="#${p}" class="${cur === p || (p !== '/' && cur.startsWith(p + '/')) ? 'active' : ''}"><span>${icon}</span>${esc(label)}</a>`)
    .join('') + (u ? `<button class="navlink" id="logoutBtn"><span>🚪</span>Log out</button>`
    : `<a href="#/login"><span>🔑</span>Log in</a><a href="#/register"><span>✍️</span>Register a swimmer</a><a href="#/register-club"><span>🏢</span>Register a club</a>`);
  $('#logoutBtn')?.addEventListener('click', async () => {
    await api('/auth/logout', { method: 'POST' });
    state.user = null; state.club = null; location.hash = '#/'; toast('Logged out');
  });
}

let cleanup = null;
export async function route() {
  const path = (location.hash.slice(1) || '/').split('?')[0];
  document.body.classList.remove('nav-open');
  if (typeof cleanup === 'function') { cleanup(); cleanup = null; }
  renderChrome();
  const view = $('#view');
  const m = match(path);
  if (!m) { view.innerHTML = '<div class="page"><h1>Page not found</h1><a href="#/">Go home</a></div>'; return; }
  if (m.roles && !state.user) { sessionStorage.setItem('after_login', location.hash); location.hash = '#/login'; return; }
  if (m.roles && !m.roles.includes(state.user.role)) { view.innerHTML = '<div class="page"><h1>No access</h1><p>Your login does not include this area.</p></div>'; return; }
  view.innerHTML = '<div class="page"><div class="loading">Loading…</div></div>';
  try { cleanup = await m.mod.render(view, { ...m.params, path, pattern: m.pattern, query: new URLSearchParams(location.hash.split('?')[1] || '') }); }
  catch (e) { view.innerHTML = `<div class="page"><h1>Something went wrong</h1><p>${esc(e.message)}</p></div>`; }
  view.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

export async function refreshUser() { const me = await api('/auth/me'); state.user = me.user; state.club = me.club; }

$('#menuBtn').addEventListener('click', () => document.body.classList.toggle('nav-open'));
$('#scrim').addEventListener('click', () => document.body.classList.remove('nav-open'));
window.addEventListener('hashchange', route);
refreshUser().catch(() => {}).finally(route);
