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
import * as platform from './modules/platform.js';
import * as academy from './modules/academy.js';
import * as storeAdmin from './modules/store-admin.js';
import * as family from './modules/family.js';

export const state = { user: null, club: null, org: null };

const ALL = ['admin', 'operator', 'referee', 'clerk', 'timekeeper', 'judge', 'coach', 'club', 'swimmer', 'parent', 'academy', 'store'];
const TEAM = ['coach', 'club'];
const FAMILY = ['swimmer', 'parent'];
// path pattern, module, roles allowed (null = public), nav label, nav group
const routes = [
  ['/', dashboard, null, 'Home', ''],
  ['/platform', platform, ['admin'], 'Platform overview', 'Platform'],
  ['/platform/:tab', platform, ['admin']],
  ['/users', users, ['admin'], 'Users & clubs', 'Platform'],
  ['/academy', academy, ['admin', 'academy'], 'Academies', 'Academy'],
  ['/academy/:tab', academy, ['admin', 'academy']],
  ['/attendance', academy, ['coach'], 'Attendance', 'Academy'],
  ['/store-admin', storeAdmin, ['admin', 'store'], 'Store', 'Store'],
  ['/store-admin/:tab', storeAdmin, ['admin', 'store']],
  ['/memberships', family, FAMILY, 'Classes & fees', 'Swimmers'],
  ['/enrol', family, ALL],
  ['/live', live, null, 'Live results', 'Competitions'],
  ['/live/:id', live, null],
  ['/login', auth, null],
  ['/register', auth, null],
  ['/register-club', auth, null],
  ['/club', club, TEAM, 'My club', 'Swimmers'],
  ['/competitions', config, ['admin'], 'Competition setup', 'Competitions'],
  ['/competitions/:id', config, ['admin']],
  ['/meet', meet, ['admin', 'operator'], 'Meet manager', 'Competitions'],
  ['/meet/:id', meet, ['admin', 'operator']],
  ['/timer', timer, ['timekeeper'], 'My lane', 'Competitions'],
  ['/referee', referee, ['admin', 'referee'], 'Referee', 'Competitions'],
  ['/clerk', clerk, ['admin', 'operator', 'clerk'], 'Clerk of course', 'Competitions'],
  ['/judge', judge, ['judge', 'referee'], 'Stroke judge', 'Competitions'],
  ['/entries', entries, ['admin', 'operator', ...TEAM, ...FAMILY], 'Event entries', 'Competitions'],
  ['/reports', reports, null, 'Reports & heat sheets', 'Competitions'],
  ['/certificates', certs, ['admin', 'operator', ...TEAM, ...FAMILY], 'Certificates', 'Competitions'],
  ['/swimmers', swimmers, ['admin', 'operator', ...TEAM, ...FAMILY], 'Swimmers', 'Swimmers'],
  ['/swimmers/:id', swimmers, ['admin', 'operator', ...TEAM, ...FAMILY]],
  ['/orders', family, ALL, 'My orders', 'Account'],
  ['/account', auth, ALL, 'My account', 'Account'],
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
    ? `<a href="#/account" class="user-chip" title="My account"><span class="avatar">${esc(u.name[0] || '?')}</span><span class="who"><b>${esc(u.name)}</b><small>${esc(ROLE_LABEL[u.role])}${state.club && ['club', 'coach'].includes(u.role) ? ' · ' + esc(state.club.name) : ''}${state.org && ['academy', 'coach'].includes(u.role) ? ' · ' + esc(state.org.name) : ''}</small></span></a>`
    : `<a class="btn small" href="#/login">Log in</a>`;
  const cur = (location.hash.slice(1) || '/').split('?')[0];
  let group = null;
  const ORDER = ['', 'Platform', 'Academy', 'Store', 'Swimmers', 'Competitions', 'Account'];
  $('#sidenav').innerHTML = routes
    .filter(([, , roles, label]) => label && (!roles || (u && roles.includes(u.role))))
    .filter(([p]) => p !== '/club' || !(u?.role === 'coach' && !u.team_id))
    .sort((a, b) => ORDER.indexOf(a[4]) - ORDER.indexOf(b[4]))
    // Academy coaches mark attendance; club coaches do not have an academy.
    .filter(([p]) => p !== '/attendance' || (u && u.org_id))
    .filter(([p]) => p !== '/' || !u || !['admin', 'academy', 'store', 'parent', 'swimmer'].includes(u.role))
    .map(([p, , , label, g]) => {
      const head = g && g !== group ? `<div class="nav-group">${esc(g)}</div>` : '';
      group = g || group;
      const text = p === '/academy' && u?.role === 'academy' ? 'My academy' : label;
      return `${head}<a href="#${p}" class="${cur === p || (p !== '/' && cur.startsWith(p + '/')) ? 'active' : ''}">${esc(text)}</a>`;
    })
    .join('') + (u ? `<button class="navlink" id="logoutBtn">Log out</button>`
    : `<div class="nav-group">Account</div><a href="#/login">Log in</a><a href="#/register">Register a swimmer</a><a href="#/register-club">Register a club</a>`);
  $('#logoutBtn')?.addEventListener('click', async () => {
    await api('/auth/logout', { method: 'POST' });
    state.user = null; state.club = null; state.org = null; location.href = '/'; 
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

export async function refreshUser() { const me = await api('/auth/me'); state.user = me.user; state.club = me.club; state.org = me.org; }

$('#menuBtn').addEventListener('click', () => document.body.classList.toggle('nav-open'));
$('#scrim').addEventListener('click', () => document.body.classList.remove('nav-open'));
window.addEventListener('hashchange', route);
refreshUser().catch(() => {}).finally(route);
