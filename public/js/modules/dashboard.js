// Home: public landing, or a role-specific dashboard after login.
import { api, esc, badge, empty, fmtDate, TYPE_LABEL, STATUS_LABEL } from '../ui.js';
import { state } from '../app.js';

const compCard = (c, extra = '') => `<div class="card comp-card">
  <div class="row between"><h3>${esc(c.name)}</h3>${badge(STATUS_LABEL[c.status], c.status)}</div>
  <p class="muted">${esc(TYPE_LABEL[c.type])} meet · ${esc(c.venue || 'Venue TBA')}<br>${fmtDate(c.start_date)}${c.end_date && c.end_date !== c.start_date ? ' – ' + fmtDate(c.end_date) : ''}
  · ${esc(c.pool_length)}${esc(c.pool_unit)} pool · ${esc(c.lanes)} lanes</p>
  <div class="row gap"><a class="btn small" href="#/live/${c.id}">Live results</a><a class="btn small ghost" href="#/reports?c=${c.id}">Reports</a>${extra}</div></div>`;

const OFFICIAL = {
  timekeeper: ['', 'Lane timekeeper', '#/timer', 'Your lane is set by the meet director. Pick the event and heat, START on the signal, STOP at the touch, then save.'],
  referee: ['', 'Meet referee', '#/referee', 'Approve or reject DQs from the stroke judges, override times with a reason, and sign off results.'],
  clerk: ['', 'Clerk of course', '#/clerk', 'Check swimmers in for each heat. Scratch withdrawn swimmers or mark DNS.'],
  judge: ['', 'Stroke judge', '#/judge', 'Report infractions by lane. The referee approves or rejects each one.'],
};

export async function render(view) {
  const u = state.user;
  if (!u) { location.hash = '#/login'; return; }
  const redirect = { admin: '#/platform', academy: '#/academy', store: '#/store-admin', parent: '#/memberships', swimmer: '#/memberships' }[u.role];
  if (redirect) { location.hash = redirect; return; }
  const comps = await api('/competitions');
  if (!u) {
    view.innerHTML = `<div class="page">
      <section class="hero"><h1>Swim meets, run simply.</h1>
        <p>Register swimmers, enter events, run the meet from the pool deck and follow results live on any phone.</p>
        <div class="row gap"><a class="btn primary" href="#/live">Follow live results</a><a class="btn light" href="#/register">Register a swimmer</a><a class="btn light" href="#/register-club">Register a club</a><a class="btn light" href="#/login">Log in</a></div></section>
      <h2>Competitions</h2>${comps.length ? `<div class="cards">${comps.map((c) => compCard(c)).join('')}</div>` : empty('No competitions yet.')}</div>`;
    return;
  }
  let top = '';
  if (['admin', 'operator', 'coach', 'club'].includes(u.role)) {
    const [all, pending] = await Promise.all([api('/swimmers'), api('/swimmers?status=pending')]);
    top = `<div class="stats">
      <a class="stat" href="#/swimmers"><b>${all.filter((s) => s.status === 'active').length}</b><span>Active swimmers</span></a>
      <a class="stat ${pending.length ? 'warn' : ''}" href="#/swimmers?status=pending"><b>${pending.length}</b><span>Awaiting approval</span></a>
      <a class="stat" href="${u.role === 'admin' ? '#/competitions' : u.role === 'operator' ? '#/meet' : '#/entries'}"><b>${comps.length}</b><span>Competitions</span></a>
      <a class="stat" href="#/entries"><b>${comps.filter((c) => c.status === 'entries_open').length}</b><span>Open for entries</span></a></div>`;
    if (u.role === 'operator') top += `<div class="row gap wrap quick"><a class="btn primary" href="#/meet">Meet manager</a><a class="btn" href="#/entries">Entries</a><a class="btn" href="#/clerk">Clerk of course</a><a class="btn" href="#/reports">Reports</a></div>`;
    if (u.role === 'club' || u.role === 'coach') {
      const c = state.club;
      if (c && c.status !== 'active') top = `<div class="notice">${esc(c.name)} is waiting for approval by the Meet Director. <a href="#/club">My club</a></div>` + top;
      top += `<div class="row gap wrap quick"><a class="btn primary" href="#/club">My club</a><a class="btn" href="#/swimmers">Swimmers</a><a class="btn" href="#/entries">Enter events</a></div>`;
    }
    if (u.role === 'admin') {
      const pendingClubs = (await api('/teams')).filter((t) => t.status === 'pending');
      if (pendingClubs.length) top = `<div class="notice">${pendingClubs.length} club registration${pendingClubs.length === 1 ? '' : 's'} waiting for approval: ${pendingClubs.map((t) => esc(t.name)).join(', ')}. <a href="#/users">Review in Users & teams</a></div>` + top;
    }
    if (u.role === 'admin') top += `<div class="row gap wrap quick"><a class="btn primary" href="#/users?new=1">Create a login (referee, timekeeper, coach…)</a><a class="btn primary" href="#/competitions">Set up a competition</a><a class="btn" href="#/meet">Meet manager</a><a class="btn" href="#/users">Users & teams</a><a class="btn" href="#/certificates">Certificates</a></div>`;
  } else if (OFFICIAL[u.role]) {
    const [icon, label, href, text] = OFFICIAL[u.role];
    top = `<div class="card center"><h2>${label}</h2><p>${text}</p><a class="btn primary big" href="${href}">Open</a></div>`;
  } else {
    const mine = await api('/swimmers');
    top = `<h2>${u.role === 'parent' ? 'My swimmers' : 'My profile'}</h2>${mine.length ? `<div class="cards">${mine.map((s) => `
      <a class="card link" href="#/swimmers/${s.id}"><div class="row between"><h3>${esc(s.first_name)} ${esc(s.last_name)}</h3>${badge(s.status, s.status)}</div>
      <p class="muted">Age ${esc(s.age)} · ${esc(s.team_name || 'Unattached')}${s.coach_name ? ' · ' + esc(s.coach_name) : ''}</p><span class="more">See progress →</span></a>`).join('')}</div>` : empty('No swimmer profile yet.')}`;
  }
  const open = comps.filter((c) => c.status === 'entries_open');
  view.innerHTML = `<div class="page"><h1>Hello, ${esc(u.name.split(' ')[0])}</h1>${top}
    <h2>Competitions</h2>${comps.length ? `<div class="cards">${comps.map((c) => compCard(c,
      c.status === 'entries_open' && ['admin', 'operator', 'coach', 'club', 'swimmer', 'parent'].includes(u.role) ? `<a class="btn small primary" href="#/entries?c=${c.id}">Enter events</a>` : '')).join('')}</div>` : empty('No competitions yet.')}
    ${open.length && (u.role === 'swimmer' || u.role === 'parent') ? '' : ''}</div>`;
}
