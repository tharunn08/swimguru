// Public pages: competitions, competition detail, results (live), rankings.
const { all, get } = require('../db');
const { formatTime } = require('../core');
const { loadComp, listEvents } = require('../modules/competitions');
const { heatSheet, teamStandings } = require('../modules/meet');
const { rankings, rankingFilters } = require('../modules/platform');
const { esc, page, photo, icon, fmtDate, dateRange, crumbs } = require('./ui');

const TYPE = { inhouse: 'In-house meet', club: 'Club meet', state: 'State meet', invitation: 'Invitation meet' };
const STATUS = { entries_open: ['Entries open', 'ok'], entries_closed: ['Entries closed', 'warn'], running: ['Racing now', 'live'], finished: ['Finished', 'done'], draft: ['Draft', 'done'] };
const badge = (s) => `<span class="badge badge-${STATUS[s]?.[1] || 'done'}">${esc(STATUS[s]?.[0] || s)}</span>`;
const parse = (s, d) => { try { return JSON.parse(s || ''); } catch { return d; } };

function dateBlock(c) {
  if (!c.start_date) return '<div class="meet-date"><span>Date</span><b>TBA</b></div>';
  const a = new Date(c.start_date + 'T00:00:00Z'), b = c.end_date ? new Date(c.end_date + 'T00:00:00Z') : a;
  return `<div class="meet-date"><span>${esc(fmtDate(c.start_date, { month: 'short' }))}</span><b>${a.getUTCDate()}${+b !== +a ? '–' + b.getUTCDate() : ''}</b><span>${a.getUTCFullYear()}</span></div>`;
}
function compCard(c) {
  return `<a class="meet-card" href="/competitions/${c.id}">${dateBlock(c)}
    <div class="meet-info"><div class="meet-top">${badge(c.status)}<span class="muted">${esc(TYPE[c.type] || '')}</span></div><h3>${esc(c.name)}</h3>
      <p>${icon('pin')}${esc(c.venue || 'Venue to be announced')}</p><p>${esc(c.pool_length)}${esc(c.pool_unit)} pool · ${c.lanes} lanes · ${c.events} events</p>
      ${c.status === 'entries_open' && c.entry_close ? `<p class="meet-close">Entries close ${esc(fmtDate(c.entry_close, { day: 'numeric', month: 'long' }))}</p>` : ''}</div></a>`;
}

function competitions(req, res) {
  const rows = all(`SELECT c.*, (SELECT COUNT(*) FROM events e WHERE e.competition_id = c.id) AS events FROM competitions c WHERE c.status != 'draft' ORDER BY c.start_date`);
  const upcoming = rows.filter((c) => c.status !== 'finished');
  const past = rows.filter((c) => c.status === 'finished').reverse();
  const body = `
<section class="hero hero-short" data-enter>
  ${photo('flags', { w: 2000, eager: true, cls: 'hero-img' })}
  <div class="hero-shade"></div>
  <div class="wrap hero-inner">
    ${crumbs([['/', 'Home'], ['/competitions', 'Competitions']])}
    <h1>Swimming competitions and meets</h1>
    <p class="lead">${upcoming.length ? `${upcoming.length} meet${upcoming.length === 1 ? '' : 's'} coming up. Clubs, academies and unattached swimmers enter online; heat sheets and results publish here.` : 'New meets are published here as organisers open entries.'}</p>
  </div>
</section>
<section class="sec">
  <div class="wrap">
    <h2>Coming up</h2>
    ${upcoming.length ? `<div class="grid-2">${upcoming.map(compCard).join('')}</div>` : '<p class="muted">No meets scheduled right now.</p>'}
    ${past.length ? `<h2 class="mt-xl">Past meets</h2><div class="grid-2">${past.map(compCard).join('')}</div>` : ''}
  </div>
</section>`;
  res.send(page(req, { title: 'Swimming competitions', description: 'Upcoming swimming meets with dates, venues, events and entry deadlines. Enter online and follow results live.', body, image: 'photo:flags' }));
}

function competition(req, res, next) {
  const c = get(`SELECT * FROM competitions WHERE id = ? AND status != 'draft'`, Number(req.params.id) || -1);
  if (!c) return next();
  const events = listEvents(c.id);
  const ages = all('SELECT * FROM age_groups WHERE competition_id = ? ORDER BY min_age', c.id);
  const rules = parse(c.rules, {});
  const days = [...new Set(events.map((e) => e.session_day))];
  const entries = events.reduce((a, e) => a + e.entry_count, 0);
  const results = events.some((e) => ['in_progress', 'official'].includes(e.status));
  const rulesList = [
    rules.max_events_per_swimmer && `Up to ${rules.max_events_per_swimmer} individual events per swimmer`,
    rules.max_events_per_day && `Up to ${rules.max_events_per_day} events per day`,
    rules.enforce_age_group && 'Swimmers enter their own age group only',
    rules.enforce_gender && 'Swimmers enter events of their own gender',
    rules.require_seed_time && 'A seed time is required for every entry',
    rules.enforce_qualifying_time && 'Qualifying times are enforced',
    rules.allow_self_entry && 'Parents and swimmers can enter themselves; clubs can enter their squad',
    c.age_ref_date && `Age is taken on ${fmtDate(c.age_ref_date)}`,
  ].filter(Boolean);
  const body = `
<section class="hero hero-short" data-enter>
  ${photo('dive', { w: 2000, eager: true, cls: 'hero-img' })}
  <div class="hero-shade"></div>
  <div class="wrap hero-inner">
    ${crumbs([['/', 'Home'], ['/competitions', 'Competitions'], [`/competitions/${c.id}`, c.name]])}
    <p class="eyebrow">${esc(TYPE[c.type] || '')} · ${badge(c.status)}</p>
    <h1>${esc(c.name)}</h1>
    <p class="lead">${icon('cal')}${esc(dateRange(c.start_date, c.end_date))} &nbsp; ${icon('pin')}${esc(c.venue || 'Venue to be announced')}</p>
    <div class="hero-cta">
      ${c.status === 'entries_open' ? `<a class="btn btn-primary btn-lg" href="/app#/entries?c=${c.id}">Enter swimmers</a>` : ''}
      ${results ? `<a class="btn ${c.status === 'entries_open' ? 'btn-ghost-light' : 'btn-primary'} btn-lg" href="/results/${c.id}">${c.status === 'running' ? 'Live results' : 'Results'}</a>` : ''}
      <a class="btn btn-ghost-light btn-lg" href="/app#/reports?c=${c.id}">Heat sheets</a>
    </div>
  </div>
</section>
<section class="facts-bar"><div class="wrap facts">
  <div><span>Pool</span><b>${esc(c.pool_length)} ${esc(c.pool_unit)} · ${c.lanes} lanes</b></div>
  <div><span>Events</span><b>${events.length}</b></div>
  <div><span>Entries so far</span><b>${entries}</b></div>
  <div><span>Entry window</span><b>${c.entry_open ? esc(fmtDate(c.entry_open, { day: 'numeric', month: 'short' })) : '–'} – ${c.entry_close ? esc(fmtDate(c.entry_close, { day: 'numeric', month: 'short' })) : '–'}</b></div>
</div></section>
<section class="sec">
  <div class="wrap split split-top split-wide">
    <div>
      <h2>Order of events</h2>
      ${days.map((d) => `<h3 class="h-sm">Day ${d}${c.start_date ? ` · ${esc(fmtDate(new Date(Date.parse(c.start_date) + (d - 1) * 864e5).toISOString().slice(0, 10), { weekday: 'long', day: 'numeric', month: 'short' }))}` : ''}</h3>
        <table class="tbl"><thead><tr><th class="num">#</th><th>Event</th><th>Age group</th><th class="num">Entries</th><th>Status</th></tr></thead><tbody>
        ${events.filter((e) => e.session_day === d).map((e) => `<tr><td class="num">${e.number}</td><td data-l="Event">${esc(e.name)}${e.qualifying_time ? `<small class="muted"> QT ${esc(e.qualifying_time)}</small>` : ''}</td>
          <td data-l="Age group">${esc(e.age_group_name || 'Open')}</td><td data-l="Entries" class="num">${e.entry_count}</td>
          <td data-l="Status">${e.status === 'official' ? `<a href="/results/${c.id}#ev-${e.id}">Official</a>` : e.status === 'in_progress' ? '<span class="badge badge-live">Racing</span>' : e.status === 'seeded' ? 'Heats set' : 'Scheduled'}</td></tr>`).join('')}
        </tbody></table>`).join('') || '<p class="muted">The organiser has not published events yet.</p>'}
    </div>
    <aside class="side-card">
      <h2 class="h-sm">Entry rules</h2>
      <ul class="ticks">${rulesList.map((x) => `<li>${icon('check')}${esc(x)}</li>`).join('') || '<li>Ask the organiser for entry rules.</li>'}</ul>
      ${ages.length ? `<h2 class="h-sm">Age groups</h2><ul class="chips">${ages.map((a) => `<li>${esc(a.name)}</li>`).join('')}</ul>` : ''}
      <h2 class="h-sm">How to enter</h2>
      <p>Clubs and academies enter their squad from their login. Unattached swimmers and parents create an account, add the swimmer and choose events.</p>
      ${c.status === 'entries_open' ? `<a class="btn btn-dark btn-block" href="/app#/entries?c=${c.id}">Enter swimmers</a>` : '<p class="muted">Entries are closed for this meet.</p>'}
    </aside>
  </div>
</section>`;
  res.send(page(req, {
    title: c.name, image: 'photo:dive', description: `${c.name}: ${dateRange(c.start_date, c.end_date)} at ${c.venue || 'venue TBA'}. ${events.length} events, ${c.pool_length}${c.pool_unit} pool.`, body,
    jsonld: { '@context': 'https://schema.org', '@type': 'SportsEvent', name: c.name, startDate: c.start_date, endDate: c.end_date || c.start_date, sport: 'Swimming',
      location: { '@type': 'Place', name: c.venue || 'TBA', address: c.venue || 'TBA' }, eventStatus: 'https://schema.org/EventScheduled' },
  }));
}

function resultsIndex(req, res) {
  const comps = all(`SELECT c.*, (SELECT COUNT(*) FROM events e WHERE e.competition_id = c.id AND e.status = 'official') AS official,
      (SELECT COUNT(*) FROM events e WHERE e.competition_id = c.id) AS events
    FROM competitions c WHERE c.status != 'draft' ORDER BY c.start_date DESC`);
  const body = `
<section class="page-head"><div class="wrap">
  ${crumbs([['/', 'Home'], ['/results', 'Results']])}
  <h1>Swimming results</h1>
  <p class="lead">Official results by meet and event, live while racing is on. Times are minutes:seconds.hundredths.</p>
  <nav class="tabs"><a href="/results" aria-current="page">By meet</a><a href="/rankings">Rankings</a></nav>
</div></section>
<section class="sec sec-tight"><div class="wrap">
  <table class="tbl"><thead><tr><th>Meet</th><th>Dates</th><th>Venue</th><th class="num">Events official</th><th>Status</th></tr></thead><tbody>
  ${comps.map((c) => `<tr><td data-l="Meet"><a href="/results/${c.id}"><b>${esc(c.name)}</b></a></td><td data-l="Dates">${esc(dateRange(c.start_date, c.end_date))}</td>
    <td data-l="Venue">${esc(c.venue || '')}</td><td data-l="Official" class="num">${c.official} / ${c.events}</td><td data-l="Status">${badge(c.status)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No meets yet.</td></tr>'}
  </tbody></table>
</div></section>`;
  res.send(page(req, { title: 'Swimming results', description: 'Swimming meet results by event, with places, times and team points.', body }));
}

function resultsMeet(req, res, next) {
  const c = get(`SELECT * FROM competitions WHERE id = ? AND status != 'draft'`, Number(req.params.id) || -1);
  if (!c) return next();
  loadComp(c.id);
  const evs = heatSheet(c.id).filter((e) => e.results.length && ['in_progress', 'official'].includes(e.status));
  const teams = teamStandings(c.id).filter((t) => t.points > 0 || t.gold);
  const ages = [...new Set(evs.map((e) => e.age_group_name || 'Open'))];
  const strokes = [...new Set(evs.map((e) => e.stroke))];
  const medal = (p) => (p >= 1 && p <= 3 ? `<span class="pl pl-${p}">${p}</span>` : `<span class="pl">${p ?? ''}</span>`);
  const body = `
<section class="page-head"><div class="wrap">
  ${crumbs([['/', 'Home'], ['/results', 'Results'], [`/results/${c.id}`, c.name]])}
  <div class="row-between"><div><h1>${esc(c.name)} results</h1>
    <p class="lead">${esc(dateRange(c.start_date, c.end_date))} · ${esc(c.venue || '')} · ${evs.length} event${evs.length === 1 ? '' : 's'} with results ${c.status === 'running' ? '<span class="badge badge-live" data-live-badge>Live</span>' : ''}</p></div>
    <button class="btn btn-quiet no-print" type="button" data-print>${icon('print')} Print results</button></div>
  ${evs.length ? `<div class="filter-chips no-print" data-filter-group>
    <span class="muted">Show:</span><button type="button" class="chip-btn" aria-pressed="true" data-filter="*">All</button>
    ${ages.map((a) => `<button type="button" class="chip-btn" aria-pressed="false" data-filter="age:${esc(a)}">${esc(a)}</button>`).join('')}
    ${strokes.map((s) => `<button type="button" class="chip-btn" aria-pressed="false" data-filter="stroke:${esc(s)}">${esc(s)}</button>`).join('')}
  </div>` : ''}
</div></section>
<section class="sec sec-tight" data-live-comp="${c.status === 'running' ? c.id : ''}"><div class="wrap split split-top split-wide">
  <div class="results">
  ${evs.map((e) => `<article class="res-event" id="ev-${e.id}" data-age="${esc(e.age_group_name || 'Open')}" data-stroke="${esc(e.stroke)}">
    <header><h2 class="h-sm"><span class="ev-no">Event ${e.number}</span> ${esc(e.name)}</h2>${e.status === 'official' ? '<span class="badge badge-done">Official</span>' : '<span class="badge badge-live">Provisional</span>'}</header>
    <table class="tbl tbl-results"><thead><tr><th class="num">Place</th><th>Swimmer</th><th>Club</th><th class="num">Time</th><th class="num">Pts</th></tr></thead><tbody>
    ${e.results.map((x) => `<tr class="${x.place && x.place <= 3 ? 'podium-row' : ''}"><td class="num">${x.result_status === 'OK' ? medal(x.place) : `<span class="pl">${esc(x.result_status)}</span>`}</td>
      <td data-l="Swimmer">${esc(x.name)}${x.legs ? `<small class="muted"> ${esc(x.legs.join(', '))}</small>` : ''}</td><td data-l="Club">${esc(x.team || 'Unattached')}</td>
      <td data-l="Time" class="num time">${x.result_status === 'OK' ? esc(x.result) : '–'}</td><td data-l="Pts" class="num">${x.points ? esc(x.points) : ''}</td></tr>`).join('')}
    </tbody></table></article>`).join('') || '<div class="empty-state"><h2>No results yet</h2><p>Results appear here event by event as the timekeepers submit them.</p></div>'}
  </div>
  <aside class="side-card sticky">
    <h2 class="h-sm">Team points</h2>
    ${teams.length ? `<table class="tbl tbl-compact"><thead><tr><th>#</th><th>Team</th><th class="num">Pts</th><th class="num" title="Gold, silver, bronze">G·S·B</th></tr></thead><tbody>
      ${teams.map((t, i) => `<tr><td>${i + 1}</td><td>${esc(t.name)}</td><td class="num"><b>${esc(t.points)}</b></td><td class="num">${t.gold}·${t.silver}·${t.bronze}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Points appear once results are in.</p>'}
    <a class="link-arrow" href="/competitions/${c.id}">Meet details ${icon('arrow')}</a>
  </aside>
</div></section>`;
  res.send(page(req, { title: `${c.name} results`, description: `Event-by-event results for ${c.name}: places, times and team points.`, body }));
}

function rankingsPage(req, res) {
  const filters = rankingFilters();
  const pick = String(req.query.event || (filters[0] ? `${filters[0].distance}-${filters[0].stroke}` : ''));
  const [distance, ...st] = pick.split('-');
  const stroke = st.join('-');
  const gender = ['M', 'F'].includes(req.query.gender) ? req.query.gender : '';
  const AGE = { '': ['All ages', null, null], u10: ['10 & under', 0, 10], '11-12': ['11–12', 11, 12], '13-14': ['13–14', 13, 14], '15o': ['15 & over', 15, 99] };
  const age = AGE[req.query.age] ? req.query.age : '';
  const rows = pick ? rankings({ distance, stroke, gender, min_age: AGE[age][1], max_age: AGE[age][2], limit: 100 }) : [];
  const body = `
<section class="page-head"><div class="wrap">
  ${crumbs([['/', 'Home'], ['/results', 'Results'], ['/rankings', 'Rankings']])}
  <h1>Swimming rankings</h1>
  <p class="lead">Each swimmer’s best official time per event across every Swim Guru meet. Age is today’s age.</p>
  <nav class="tabs"><a href="/results">By meet</a><a href="/rankings" aria-current="page">Rankings</a></nav>
  <form class="filter-row" method="get" action="/rankings">
    <div class="fld"><label for="r-ev">Event</label><select id="r-ev" name="event">${filters.map((f) => `<option value="${f.distance}-${esc(f.stroke)}" ${`${f.distance}-${f.stroke}` === pick ? 'selected' : ''}>${f.distance}m ${esc(f.stroke)}</option>`).join('')}</select></div>
    <div class="fld"><label for="r-g">Gender</label><select id="r-g" name="gender"><option value="">Girls and boys</option><option value="F" ${gender === 'F' ? 'selected' : ''}>Girls / women</option><option value="M" ${gender === 'M' ? 'selected' : ''}>Boys / men</option></select></div>
    <div class="fld"><label for="r-a">Age</label><select id="r-a" name="age">${Object.entries(AGE).map(([k, [l]]) => `<option value="${k}" ${k === age ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <button class="btn btn-dark" type="submit">Show rankings</button>
  </form>
</div></section>
<section class="sec sec-tight"><div class="wrap">
  ${rows.length ? `<table class="tbl tbl-results"><thead><tr><th class="num">Rank</th><th>Swimmer</th><th>Club</th><th class="num">Age</th><th class="num">Best time</th><th>Swum at</th></tr></thead><tbody>
    ${rows.map((x) => `<tr class="${x.rank <= 3 ? 'podium-row' : ''}"><td class="num"><span class="pl ${x.rank <= 3 ? 'pl-' + x.rank : ''}">${x.rank}</span></td><td data-l="Swimmer">${esc(x.first_name)} ${esc(x.last_name)}</td>
      <td data-l="Club">${esc(x.team_name || 'Unattached')}</td><td data-l="Age" class="num">${x.age}</td><td data-l="Time" class="num time">${esc(x.best)}</td>
      <td data-l="Meet">${esc(x.competition)}<small class="muted"> ${esc(fmtDate(x.start_date))}</small></td></tr>`).join('')}</tbody></table>`
    : '<div class="empty-state"><h2>No official times for this choice yet</h2><p>Rankings fill in as meets publish official results.</p></div>'}
</div></section>`;
  res.send(page(req, { title: 'Swimming rankings', description: 'Rankings of best official swimming times by event, gender and age group.', body }));
}

module.exports = { competitions, competition, resultsIndex, resultsMeet, rankingsPage, compCard };
