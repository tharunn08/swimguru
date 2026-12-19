// Public pages: home, academies, programmes, for academies, about, contact, policies.
const { all, get } = require('../db');
const { setting } = require('../core');
const { listAcademies, academyDetail } = require('../modules/academies');
const { listProducts } = require('../modules/store');
const ui = require('./ui');
const { esc, page, img, photo, icon, LEVEL, PERIOD, fmtDate, dateRange, time12, crumbs, price, field, inr } = ui;

const COVER_ROTATION = ['photo:squad', 'photo:outdoor', 'photo:stroke', 'photo:water', 'photo:float'];
const coverOf = (o, i = 0) => o.cover_url || COVER_ROTATION[(o.id + i) % COVER_ROTATION.length];
const levelChips = (levels) => String(levels || '').split(',').filter(Boolean)
  .sort((a, b) => Object.keys(LEVEL).indexOf(a) - Object.keys(LEVEL).indexOf(b)).slice(0, 4)
  .map((l) => `<li>${esc(LEVEL[l]?.[0] || l)}</li>`).join('');
const today = () => new Date().toISOString().slice(0, 10);

function academyCard(o, i = 0) {
  const areas = String(o.areas || '').split(',').filter(Boolean);
  return `<a class="ac-card" href="/academies/${esc(o.slug)}">
    <div class="ac-photo">${img(coverOf(o, i), o.name + ' pool', { w: 800, ratio: 4 / 3, sizes: '(min-width: 1000px) 33vw, (min-width: 640px) 50vw, 100vw' })}</div>
    <div class="ac-body">
      <h3>${esc(o.name)}</h3>
      <p class="ac-where">${icon('pin')}${esc(areas.slice(0, 3).join(', ') || o.city || '')}${areas.length > 3 ? ` +${areas.length - 3}` : ''}</p>
      <ul class="chips">${levelChips(o.levels)}</ul>
      <p class="ac-meta"><span>${o.branches} pool${o.branches === 1 ? '' : 's'}</span>${o.from_fee ? `<span>from <b>${inr(o.from_fee)}</b>/month</span>` : ''}</p>
    </div></a>`;
}

// ---------- Home ----------
function home(req, res) {
  const academies = listAcademies();
  const pools = get(`SELECT COUNT(*) AS n FROM branches b JOIN organizations o ON o.id = b.org_id WHERE b.active = 1 AND o.status = 'active'`).n;
  const next = get(`SELECT c.*, (SELECT COUNT(*) FROM events e WHERE e.competition_id = c.id) AS events
    FROM competitions c WHERE c.status IN ('entries_open','entries_closed','running') ORDER BY c.start_date LIMIT 1`);
  const levels = all(`SELECT p.level, MIN(CASE WHEN p.fee_period = 'month' THEN p.fee END) AS from_fee, COUNT(DISTINCT p.org_id) AS academies
    FROM programs p JOIN organizations o ON o.id = p.org_id WHERE p.active = 1 AND o.status = 'active' GROUP BY p.level`);
  const latest = get(`SELECT e.id, c.id AS comp_id, c.name AS comp_name, c.pool_unit FROM events e JOIN competitions c ON c.id = e.competition_id
    WHERE e.status = 'official' AND e.is_relay = 0 ORDER BY c.start_date DESC, e.number DESC LIMIT 1`);
  let podium = [];
  let latestName = '';
  if (latest) {
    const ev = require('../modules/competitions').listEvents(latest.comp_id).find((e) => e.id === latest.id);
    latestName = ev?.name || '';
    podium = all(`SELECT en.place, en.result_ms, s.first_name, s.last_name, t.name AS team FROM entries en JOIN swimmers s ON s.id = en.swimmer_id
      LEFT JOIN teams t ON t.id = en.team_id WHERE en.event_id = ? AND en.place BETWEEN 1 AND 3 ORDER BY en.place LIMIT 3`, latest.id);
  }
  const products = listProducts({ featured: 1 }).slice(0, 4);
  const cities = [...new Set(academies.map((a) => a.city).filter(Boolean))];
  const { formatTime } = require('../core');

  const body = `
<section class="hero hero-photo" data-enter>
  ${photo('dive', { w: 2000, eager: true, cls: 'hero-img' })}
  <div class="hero-shade"></div>
  <div class="wrap hero-inner">
    <p class="eyebrow">Bengaluru · Mysuru · more cities soon</p>
    <h1>Swimming lessons, pools and meets for your family, in one place</h1>
    <p class="lead">Compare academies near you, book a free trial class, enter competitions and follow every result, heat by heat.</p>
    <div class="hero-cta">
      <a class="btn btn-primary btn-lg" href="/academies">Find an academy ${icon('arrow')}</a>
      <a class="btn btn-ghost-light btn-lg" href="/competitions">See upcoming meets</a>
    </div>
    <dl class="hero-facts">
      <div><dt>Academies</dt><dd>${academies.length}</dd></div>
      <div><dt>Pools listed</dt><dd>${pools}</dd></div>
      <div><dt>Next meet</dt><dd>${next ? esc(fmtDate(next.start_date, { day: 'numeric', month: 'short' })) : 'TBA'}</dd></div>
    </dl>
  </div>
</section>

<section class="band band-search" aria-labelledby="find-h">
  <div class="wrap">
    <h2 id="find-h" class="h-sm">Find a pool near you</h2>
    <form class="search-row" action="/academies" method="get" role="search">
      <div class="fld"><label for="s-q">Area or academy</label><input id="s-q" name="q" placeholder="HSR Layout, Indiranagar…" autocomplete="off"></div>
      <div class="fld"><label for="s-city">City</label><select id="s-city" name="city"><option value="">Any city</option>${cities.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
      <div class="fld"><label for="s-level">For</label><select id="s-level" name="level"><option value="">Any level</option>${Object.entries(LEVEL).map(([k, [l, a]]) => `<option value="${k}">${esc(l)} (${a})</option>`).join('')}</select></div>
      <button class="btn btn-primary" type="submit">${icon('search')} Search pools</button>
    </form>
  </div>
</section>

<section class="sec" aria-labelledby="acad-h">
  <div class="wrap">
    <div class="sec-head"><h2 id="acad-h">Academies taking new swimmers</h2><a class="link-arrow" href="/academies">All ${academies.length} academies ${icon('arrow')}</a></div>
    <div class="grid-3">${academies.slice(0, 3).map(academyCard).join('') || '<p class="muted">Academies are being added. <a href="/for-academies#list">List yours</a>.</p>'}</div>
  </div>
</section>

<section class="sec sec-tint" aria-labelledby="lvl-h">
  <div class="wrap split">
    <div class="split-text">
      <h2 id="lvl-h">Programmes by age and level</h2>
      <p>Every academy files its programmes under the same eight levels, so you can compare a learn-to-swim batch in Jayanagar with one in Whitefield, fee for fee.</p>
      <a class="btn btn-dark" href="/programmes">Compare programmes</a>
    </div>
    <ol class="lane-list">
      ${Object.entries(LEVEL).map(([k, [label, ages]], i) => {
    const l = levels.find((x) => x.level === k);
    return `<li><a href="/programmes?level=${k}"><span class="lane-no">${i + 1}</span><span class="lane-name">${esc(label)}<small>Ages ${esc(ages)}</small></span>
        <span class="lane-fee">${l?.from_fee ? `from ${inr(l.from_fee)}<small>/month</small>` : `<small>${l ? l.academies + ' academies' : 'Coming soon'}</small>`}</span></a></li>`;
  }).join('')}
    </ol>
  </div>
</section>

<section class="sec" aria-labelledby="meet-h">
  <div class="wrap meet-split">
    <div>
      <h2 id="meet-h">Next meet on the calendar</h2>
      ${next ? `<a class="meet-card" href="/competitions/${next.id}">
        <div class="meet-date"><span>${esc(fmtDate(next.start_date, { month: 'short' }))}</span><b>${new Date(next.start_date + 'T00:00:00Z').getUTCDate()}${next.end_date && next.end_date !== next.start_date ? '–' + new Date(next.end_date + 'T00:00:00Z').getUTCDate() : ''}</b></div>
        <div class="meet-info"><h3>${esc(next.name)}</h3><p>${icon('pin')}${esc(next.venue || 'Venue to be announced')}</p>
          <p>${esc(next.pool_length)}${esc(next.pool_unit)} pool · ${next.lanes} lanes · ${next.events} events</p>
          ${next.status === 'entries_open' && next.entry_close ? `<p class="meet-close">Entries close ${esc(fmtDate(next.entry_close, { day: 'numeric', month: 'long' }))}</p>` : ''}
          <span class="link-arrow">Events and entry rules ${icon('arrow')}</span></div></a>` : '<p class="muted">No meet scheduled yet.</p>'}
    </div>
    <div class="podium-card">
      <h3>Latest official result</h3>
      ${podium.length ? `<p class="podium-ev">${esc(latestName)}<small>${esc(latest.comp_name)}</small></p>
        <ol class="podium">${podium.map((p) => `<li><span class="pl pl-${p.place}">${p.place}</span><span class="pn">${esc(p.first_name)} ${esc(p.last_name)}<small>${esc(p.team || 'Unattached')}</small></span><span class="pt">${esc(formatTime(p.result_ms))}</span></li>`).join('')}</ol>
        <a class="link-arrow" href="/results/${latest.comp_id}">Full results ${icon('arrow')}</a>` : '<p class="muted">Results appear here once an event is official.</p>'}
    </div>
  </div>
</section>

${products.length ? `<section class="sec sec-tint" aria-labelledby="gear-h">
  <div class="wrap">
    <div class="sec-head"><h2 id="gear-h">Kit for the pool bag</h2><a class="link-arrow" href="/store">Shop all gear ${icon('arrow')}</a></div>
    <div class="grid-4">${products.map(productCard).join('')}</div>
  </div>
</section>` : ''}

<section class="sec sec-dark" aria-labelledby="run-h">
  <div class="wrap split">
    <div class="split-text">
      <p class="eyebrow">For academies and clubs</p>
      <h2 id="run-h">Run batches, fees and meets from one login</h2>
      <p>Attendance on the pool deck, fee reminders, Excel upload of your swimmers, heat sheets and timekeeping on a phone. Your academy page on Swim Guru fills itself from the same data.</p>
      <div class="hero-cta"><a class="btn btn-primary" href="/for-academies">How it works for academies</a><a class="btn btn-ghost-light" href="/for-academies#list">List your academy</a></div>
    </div>
    <div class="split-photo">${photo('flags', { w: 1200, ratio: 4 / 3, sizes: '(min-width: 900px) 50vw, 100vw' })}</div>
  </div>
</section>`;
  res.send(page(req, { title: '', body, path: '/', jsonld: { '@context': 'https://schema.org', '@type': 'Organization', name: 'Swim Guru', url: ui.SITE_URL(), email: setting('support_email') } }));
}

function productCard(p) {
  const out = p.stock <= 0;
  return `<a class="pr-card" href="/store/${esc(p.slug)}">
    <div class="pr-photo">${img(p.images[0], p.name, { w: 600, ratio: 1, sizes: '(min-width: 1000px) 25vw, 50vw' })}${out ? '<span class="tag">Sold out</span>' : p.mrp && p.mrp > p.price ? '<span class="tag tag-sale">Sale</span>' : ''}</div>
    <div class="pr-body"><p class="pr-cat">${esc(p.category_name || '')}</p><h3>${esc(p.name)}</h3>${price(p.price, p.mrp)}</div></a>`;
}

// ---------- Academies ----------
function academies(req, res) {
  const q = { city: String(req.query.city || ''), level: String(req.query.level || ''), q: String(req.query.q || '').slice(0, 60) };
  const list = listAcademies(q);
  const cities = all(`SELECT DISTINCT city FROM organizations WHERE status = 'active' AND city IS NOT NULL UNION SELECT DISTINCT b.city FROM branches b JOIN organizations o ON o.id = b.org_id WHERE o.status = 'active' AND b.city IS NOT NULL ORDER BY 1`).map((r) => r.city);
  const filtered = q.city || q.level || q.q;
  const body = `
<section class="page-head">
  <div class="wrap">
    ${crumbs([['/', 'Home'], ['/academies', 'Academies']])}
    <h1>Swimming academies and pools</h1>
    <p class="lead">${list.length} academ${list.length === 1 ? 'y' : 'ies'}${q.city ? ` in ${esc(q.city)}` : ''}${q.level ? ` with ${esc(LEVEL[q.level]?.[0] || '')} batches` : ''}${q.q ? ` matching “${esc(q.q)}”` : ''}. Every one offers a free trial class.</p>
    <form class="filter-row" method="get" action="/academies">
      <div class="fld"><label for="a-q">Area or name</label><input id="a-q" name="q" value="${esc(q.q)}" placeholder="Koramangala, Jayanagar…"></div>
      <div class="fld"><label for="a-city">City</label><select id="a-city" name="city"><option value="">Any city</option>${cities.map((c) => `<option ${c === q.city ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
      <div class="fld"><label for="a-level">Level</label><select id="a-level" name="level"><option value="">Any level</option>${Object.entries(LEVEL).map(([k, [l]]) => `<option value="${k}" ${k === q.level ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
      <button class="btn btn-dark" type="submit">Show academies</button>
      ${filtered ? '<a class="btn btn-quiet" href="/academies">Clear</a>' : ''}
    </form>
  </div>
</section>
<section class="sec sec-tight">
  <div class="wrap">
    ${list.length ? `<div class="grid-3">${list.map(academyCard).join('')}</div>`
    : `<div class="empty-state"><h2>No academy matches that yet</h2><p>Try another area or level, or tell us where you swim and we will ask the academies there to join.</p>
        <div class="hero-cta"><a class="btn btn-dark" href="/academies">Show all academies</a><a class="btn btn-quiet" href="/contact">Suggest an academy</a></div></div>`}
  </div>
</section>`;
  res.send(page(req, { title: 'Swimming academies and pools', description: 'Compare swimming academies and pools by area, level and monthly fee. Book a free trial class.', body }));
}

function academy(req, res, next) {
  const o = academyDetail(req.params.slug);
  if (!o || o.status !== 'active') return next();
  const facilities = (b) => String(b.facilities || '').split(',').map((x) => x.trim()).filter(Boolean);
  const seatsLeft = (b) => Math.max(0, b.capacity - b.enrolled);
  const minFee = o.programs.filter((p) => p.fee_period === 'month' && p.fee).reduce((m, p) => Math.min(m, p.fee), Infinity);
  const body = `
<section class="hero hero-short" data-enter>
  ${img(coverOf(o), o.name + ' pool', { w: 2000, eager: true, cls: 'hero-img' })}
  <div class="hero-shade"></div>
  <div class="wrap hero-inner">
    ${crumbs([['/', 'Home'], ['/academies', 'Academies'], [`/academies/${o.slug}`, o.name]])}
    <h1>${esc(o.name)}</h1>
    ${o.tagline ? `<p class="lead">${esc(o.tagline)}</p>` : ''}
    <div class="hero-cta"><a class="btn btn-primary btn-lg" href="#trial">Book a free trial class</a><a class="btn btn-ghost-light btn-lg" href="#programmes">Programmes and fees</a></div>
  </div>
</section>
<section class="facts-bar">
  <div class="wrap facts">
    <div><span>Pools</span><b>${o.branches.length}</b></div>
    <div><span>Programmes</span><b>${o.programs.length}</b></div>
    <div><span>Coaches</span><b>${o.coaches.length || '–'}</b></div>
    <div><span>Monthly fee from</span><b>${Number.isFinite(minFee) ? inr(minFee) : '–'}</b></div>
    ${o.founded ? `<div><span>Teaching since</span><b>${o.founded}</b></div>` : ''}
  </div>
</section>

<section class="sec" id="programmes" aria-labelledby="pg-h">
  <div class="wrap">
    <h2 id="pg-h">Programmes and fees</h2>
    <div class="prog-list">
    ${o.programs.map((p) => `<article class="prog">
      <header class="prog-head">
        <div><p class="eyebrow-dark">${esc(LEVEL[p.level]?.[0] || p.level)}</p><h3>${esc(p.name)}</h3>
          <p class="muted">Ages ${p.age_min ?? 0}${p.age_max ? '–' + p.age_max : '+'} · ${p.sessions_per_week} sessions a week · ${p.session_minutes} min each</p></div>
        <div class="prog-fee">${p.fee ? `${inr(p.fee)}<small>${PERIOD[p.fee_period]}</small>` : 'Free'}</div>
      </header>
      ${p.description ? `<p>${esc(p.description)}</p>` : ''}
      ${p.batches.length ? `<table class="tbl batch-tbl"><thead><tr><th>Batch</th><th>Days</th><th>Time</th><th>Pool</th><th>Seats</th><th><span class="sr">Action</span></th></tr></thead><tbody>
        ${p.batches.map((b) => `<tr><td data-l="Batch">${esc(b.name)}</td><td data-l="Days">${esc(b.days.replace(/,/g, ', '))}</td><td data-l="Time">${esc(time12(b.start_time))}–${esc(time12(b.end_time))}</td>
          <td data-l="Pool">${esc(b.branch_name || '')}</td><td data-l="Seats">${seatsLeft(b) ? `${seatsLeft(b)} left` : '<span class="muted">Full</span>'}</td>
          <td class="t-act">${seatsLeft(b) ? `<a class="btn btn-sm btn-dark" href="/app#/enrol?batch=${b.id}">Enrol</a>` : `<a class="btn btn-sm btn-quiet" href="#trial" data-pick-program="${p.id}">Join waitlist</a>`}</td></tr>`).join('')}
        </tbody></table>` : '<p class="muted">Batches for this programme are being scheduled. Book a trial and the academy will call you with times.</p>'}
      <p class="prog-foot"><a class="link-arrow" href="#trial" data-pick-program="${p.id}">Try a class first ${icon('arrow')}</a></p>
    </article>`).join('') || '<p class="muted">This academy has not published its programmes yet.</p>'}
    </div>
  </div>
</section>

<section class="sec sec-tint" aria-labelledby="pools-h">
  <div class="wrap">
    <h2 id="pools-h">Where you swim</h2>
    <div class="grid-${Math.min(3, Math.max(1, o.branches.length))} pools">
    ${o.branches.map((b, i) => `<article class="pool-card">
      <div class="pool-photo">${img(b.image_url || COVER_ROTATION[(b.id + 2 + i) % COVER_ROTATION.length], b.name, { w: 800, ratio: 3 / 2, sizes: '(min-width: 900px) 33vw, 100vw' })}</div>
      <div class="pool-body"><h3>${esc(b.name)}</h3><p class="ac-where">${icon('pin')}${esc([b.area, b.city].filter(Boolean).join(', '))}</p>
        <dl class="spec"><div><dt>Pool</dt><dd>${esc(b.pool_length)} m · ${b.lanes} lanes</dd></div><div><dt>Type</dt><dd>${b.indoor ? 'Indoor' : 'Outdoor'}${b.heated ? ', heated' : ''}</dd></div>${b.hours ? `<div><dt>Hours</dt><dd>${esc(b.hours)}</dd></div>` : ''}</dl>
        ${facilities(b).length ? `<ul class="chips">${facilities(b).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}</div></article>`).join('')}
    </div>
  </div>
</section>

<section class="sec" aria-labelledby="about-h">
  <div class="wrap split split-top">
    <div class="split-text">
      <h2 id="about-h">About ${esc(o.name)}</h2>
      ${String(o.about || '').split(/\n\n+/).map((x) => `<p>${esc(x)}</p>`).join('') || '<p class="muted">The academy has not written its introduction yet.</p>'}
      ${o.coaches.length ? `<h3 class="h-sm">Coaches</h3><ul class="coach-list">${o.coaches.map((c) => `<li>${esc(c.name)}</li>`).join('')}</ul>` : ''}
    </div>
    <div class="form-card" id="trial">
      <h2 class="h-sm">Book a free trial class</h2>
      <p class="muted">The academy calls you within one working day to fix a time.</p>
      <form data-api-form="/api/enquiries" data-success="Thanks. ${esc(o.name)} will call you within one working day." novalidate>
        <input type="hidden" name="kind" value="trial"><input type="hidden" name="org_id" value="${o.id}">
        <div class="hp" aria-hidden="true"><label>Website<input name="website_url" tabindex="-1" autocomplete="off"></label></div>
        ${field('Parent or swimmer name', 'name', 'required autocomplete="name"')}
        <div class="fld-2">${field('Mobile number', 'phone', 'type="tel" inputmode="tel" autocomplete="tel"')}${field('Email', 'email', 'type="email" autocomplete="email"')}</div>
        ${field('Programme', 'program_id', '', '', `<select id="f-program_id" name="program_id"><option value="">Not sure yet</option>${o.programs.map((p) => `<option value="${p.id}">${esc(p.name)} (ages ${p.age_min ?? 0}${p.age_max ? '–' + p.age_max : '+'})</option>`).join('')}</select>`)}
        ${field('Swimmer’s age and anything we should know', 'message', '', '', '<textarea id="f-message" name="message" rows="3" placeholder="Age 7, can float, scared of deep water"></textarea>')}
        <button class="btn btn-primary btn-block" type="submit">Request a trial class</button>
      </form>
    </div>
  </div>
</section>`;
  res.send(page(req, {
    title: `${o.name}: swimming classes${o.city ? ' in ' + o.city : ''}`, image: coverOf(o),
    description: `${o.name}${o.tagline ? ': ' + o.tagline : ''}. ${o.programs.length} programmes at ${o.branches.length} pools${Number.isFinite(minFee) ? `, from ${inr(minFee)} a month` : ''}. Book a free trial class.`,
    body, jsonld: { '@context': 'https://schema.org', '@type': 'SportsActivityLocation', name: o.name, description: o.tagline || undefined,
      address: o.city ? { '@type': 'PostalAddress', addressLocality: o.city, addressCountry: 'IN' } : undefined, url: `${ui.SITE_URL()}/academies/${o.slug}` },
  }));
}

// ---------- Programmes ----------
function programmes(req, res) {
  const level = Object.keys(LEVEL).includes(req.query.level) ? req.query.level : '';
  const rows = all(`SELECT p.*, o.name AS org_name, o.slug AS org_slug, o.city,
      (SELECT GROUP_CONCAT(DISTINCT br.area) FROM batches b JOIN branches br ON br.id = b.branch_id WHERE b.program_id = p.id AND b.active = 1) AS areas,
      (SELECT COUNT(*) FROM batches b WHERE b.program_id = p.id AND b.active = 1) AS batches
    FROM programs p JOIN organizations o ON o.id = p.org_id WHERE p.active = 1 AND o.status = 'active' ${level ? 'AND p.level = ?' : ''}
    ORDER BY p.fee`, ...(level ? [level] : []));
  const groups = Object.keys(LEVEL).filter((k) => !level || k === level).map((k) => [k, rows.filter((r) => r.level === k)]).filter(([, l]) => l.length);
  const body = `
<section class="page-head">
  <div class="wrap">
    ${crumbs([['/', 'Home'], ['/programmes', 'Programmes']])}
    <h1>${level ? esc(LEVEL[level][0]) + ' programmes' : 'Swimming programmes by age and level'}</h1>
    <p class="lead">${rows.length} programme${rows.length === 1 ? '' : 's'} across Swim Guru academies, cheapest first.</p>
    <nav class="tabs" aria-label="Levels"><a href="/programmes" ${level ? '' : 'aria-current="page"'}>All levels</a>${Object.entries(LEVEL).map(([k, [l]]) => `<a href="/programmes?level=${k}" ${k === level ? 'aria-current="page"' : ''}>${esc(l)}</a>`).join('')}</nav>
  </div>
</section>
<section class="sec sec-tight">
  <div class="wrap">
  ${groups.map(([k, list]) => `<div class="lvl-group"><h2 class="h-sm">${esc(LEVEL[k][0])} <small class="muted">ages ${esc(LEVEL[k][1])}</small></h2>
    <table class="tbl"><thead><tr><th>Programme</th><th>Academy</th><th>Where</th><th>Ages</th><th>Sessions</th><th class="num">Fee</th></tr></thead><tbody>
    ${list.map((p) => `<tr><td data-l="Programme"><a href="/academies/${esc(p.org_slug)}#programmes">${esc(p.name)}</a></td><td data-l="Academy">${esc(p.org_name)}</td>
      <td data-l="Where">${esc(String(p.areas || p.city || '').split(',').join(', '))}</td><td data-l="Ages">${p.age_min ?? 0}${p.age_max ? '–' + p.age_max : '+'}</td>
      <td data-l="Sessions">${p.sessions_per_week}/week · ${p.session_minutes} min</td><td data-l="Fee" class="num"><b>${p.fee ? inr(p.fee) : 'Free'}</b><small>${p.fee ? PERIOD[p.fee_period] : ''}</small></td></tr>`).join('')}
    </tbody></table></div>`).join('') || '<div class="empty-state"><h2>No programmes at this level yet</h2><p><a href="/programmes">See every level</a></p></div>'}
  </div>
</section>`;
  res.send(page(req, { title: level ? `${LEVEL[level][0]} swimming programmes` : 'Swimming programmes and fees', description: 'Compare swimming programmes by age, level, sessions per week and monthly fee across academies.', body }));
}

// ---------- For academies ----------
function forAcademies(req, res) {
  const features = [
    ['sheet', 'Batches and attendance', 'Set programmes, batches, pools and coaches. Coaches mark attendance on a phone at the poolside; parents see it the same evening.'],
    ['shield', 'Fees and renewals', 'Membership plans by month, quarter or term. Online payment by UPI or card through Razorpay, cash entries for the front desk, renewal lists every week.'],
    ['swap', 'Excel upload', 'Bring your existing swimmer list across in one upload. The preview flags missing dates of birth and duplicates before anything is saved.'],
    ['timer', 'Meets and timekeeping', 'Events, age groups, entries and heats allocated automatically or uploaded from a sheet. Each lane timekeeper logs in on a phone, picks lane and swimmer and types the time.'],
    ['print', 'Results and certificates', 'Event-wise result reports and heat sheets ready to print. Certificates in six designs, or printed onto your own pre-printed stock.'],
    ['medal', 'Your public page', 'Programmes, fees, pools and open seats appear on your Swim Guru page and update as you change them. Trial requests arrive by email.'],
  ];
  const body = `
<section class="hero hero-short" data-enter>
  ${photo('squad', { w: 2000, eager: true, cls: 'hero-img' })}
  <div class="hero-shade"></div>
  <div class="wrap hero-inner">
    ${crumbs([['/', 'Home'], ['/for-academies', 'For academies']])}
    <h1>Software for swimming academies, clubs and meet organisers</h1>
    <p class="lead">One login for batches, fees, attendance and competitions. Free to list your academy; we only charge the payment gateway fee on online payments.</p>
    <div class="hero-cta"><a class="btn btn-primary btn-lg" href="#list">List your academy</a><a class="btn btn-ghost-light btn-lg" href="/login">Staff login</a></div>
  </div>
</section>
<section class="sec">
  <div class="wrap">
    <h2>What your staff get</h2>
    <div class="feat-grid">${features.map(([i, t, d]) => `<article class="feat"><span class="feat-ic">${icon(i)}</span><h3>${esc(t)}</h3><p>${esc(d)}</p></article>`).join('')}</div>
  </div>
</section>
<section class="sec sec-tint" id="list">
  <div class="wrap split split-top">
    <div class="split-text">
      <h2>List your academy</h2>
      <p>Tell us about your academy and pools. We set up your account, import your swimmers from Excel and walk your front desk and coaches through it in one call.</p>
      <ul class="ticks">
        <li>${icon('check')}Your page goes live within two working days</li>
        <li>${icon('check')}Coaches and timekeepers get their own logins</li>
        <li>${icon('check')}Your swimmer data stays yours: export it any time</li>
      </ul>
    </div>
    <div class="form-card">
      <form data-api-form="/api/enquiries" data-success="Thanks. We will call you within one working day to set up your academy." novalidate>
        <input type="hidden" name="kind" value="listing">
        <div class="hp" aria-hidden="true"><label>Website<input name="website_url" tabindex="-1" autocomplete="off"></label></div>
        ${field('Your name', 'name', 'required autocomplete="name"')}
        <div class="fld-2">${field('Mobile number', 'phone', 'type="tel" autocomplete="tel"')}${field('Email', 'email', 'type="email" autocomplete="email"')}</div>
        ${field('Academy, pools and how many swimmers', 'message', '', '', '<textarea id="f-message" name="message" rows="4" placeholder="Academy name, the areas of your pools, about how many swimmers you coach"></textarea>')}
        <button class="btn btn-primary btn-block" type="submit">Send listing request</button>
      </form>
    </div>
  </div>
</section>`;
  res.send(page(req, { title: 'For swimming academies and clubs', description: 'Batches, attendance, fees, Excel upload, meet management and timekeeping for swimming academies.', body }));
}

// ---------- About, contact, policies ----------
function about(req, res) {
  const body = `
<section class="page-head"><div class="wrap narrow">
  ${crumbs([['/', 'Home'], ['/about', 'About']])}
  <h1>About Swim Guru</h1>
  <p class="lead">Swim Guru brings swimming academies, pools, competitions and swim gear onto one site, so a family can go from “where can my child learn?” to a first race result without a stack of WhatsApp groups and paper forms.</p>
</div></section>
<section class="sec sec-tight"><div class="wrap split">
  <div class="split-text prose">
    <h2>What we do</h2>
    <p>Families compare academies by area, level and fee, book a free trial and pay fees online. Academies run batches, attendance and renewals. Meet organisers set events and age groups, take entries, allocate heats, time races from the pool deck and publish results the same hour.</p>
    <p>Everything runs on the same records: a swimmer’s attendance, their race times and their certificates sit on one profile their parents can see.</p>
    <h2>Where we are</h2>
    <p>We started with academies in Bengaluru and Mysuru. New cities open as academies join. If you run an academy, <a href="/for-academies">see how it works for you</a>.</p>
  </div>
  <div class="split-photo">${photo('outdoor', { w: 1200, ratio: 4 / 5, sizes: '(min-width: 900px) 45vw, 100vw' })}</div>
</div></section>`;
  res.send(page(req, { title: 'About', body }));
}

function contact(req, res) {
  const email = setting('support_email'), phone = setting('support_phone');
  const body = `
<section class="page-head"><div class="wrap">
  ${crumbs([['/', 'Home'], ['/contact', 'Contact']])}
  <h1>Contact Swim Guru</h1>
  <p class="lead">Questions about an order, an academy or a meet. We reply within one working day, Monday to Saturday.</p>
</div></section>
<section class="sec sec-tight"><div class="wrap split split-top">
  <div class="split-text">
    <h2 class="h-sm">Write to us</h2>
    <p class="contact-line">${icon('mail')}<a href="mailto:${esc(email)}">${esc(email)}</a></p>
    ${phone ? `<p class="contact-line">${icon('phone')}<a href="tel:${esc(phone.replace(/\s/g, ''))}">${esc(phone)}</a></p>` : ''}
    <h2 class="h-sm">Quicker answers</h2>
    <ul class="link-list"><li><a href="/track">Where is my order?</a></li><li><a href="/policies/returns">Returning an item</a></li><li><a href="/competitions">Meet dates and entry rules</a></li><li><a href="/for-academies#list">Listing an academy</a></li></ul>
  </div>
  <div class="form-card">
    <form data-api-form="/api/enquiries" data-success="Thanks. We reply within one working day." novalidate>
      <input type="hidden" name="kind" value="contact">
      <div class="hp" aria-hidden="true"><label>Website<input name="website_url" tabindex="-1" autocomplete="off"></label></div>
      ${field('Name', 'name', 'required autocomplete="name"')}
      <div class="fld-2">${field('Email', 'email', 'type="email" autocomplete="email"')}${field('Mobile number', 'phone', 'type="tel" autocomplete="tel"')}</div>
      ${field('Message', 'message', '', '', '<textarea id="f-message" name="message" rows="5" required></textarea>')}
      <button class="btn btn-primary btn-block" type="submit">Send message</button>
    </form>
  </div>
</div></section>`;
  res.send(page(req, { title: 'Contact', description: 'Contact Swim Guru about orders, academies, memberships or competitions.', body }));
}

const POLICIES = {
  shipping: ['Shipping policy', () => `<p>We ship across India. Orders are packed within one working day and handed to our courier partner. Most metro addresses receive their parcel in 2–5 working days; other areas take 4–8 working days.</p>
    <p>Shipping costs ${inr(setting('shipping_fee'))} per order and is free on orders of ${inr(setting('free_shipping_over'))} or more. The amount is shown before you pay.</p>
    <p>When your order ships, you receive the courier name and tracking number by email, and the same details appear on the <a href="/track">order tracking page</a>.</p>
    <p>Cash on delivery is available on most PIN codes. If a cash-on-delivery parcel is refused at the door, we may ask for online payment on your next order.</p>`],
  returns: ['Returns and refunds', () => `<p>You can return unused items in their original packaging within 7 days of delivery. Swimwear and caps can be returned only with the hygiene liner and tags in place.</p>
    <p>To start a return, open the <a href="/track">order tracking page</a>, enter your order number and email, and choose “Request a return”. We arrange a pickup or share the return address within one working day.</p>
    <p>Once the item reaches us and passes inspection, we refund the item price to the original payment method within 5–7 working days. Cash-on-delivery orders are refunded by bank transfer to an account you name. Shipping charges are refunded only when the item was faulty or wrong.</p>
    <p>Membership and competition entry fees are paid to the academy or meet organiser; ask them about refunds before the start date. Fees for sessions already held are not refunded.</p>`],
  privacy: ['Privacy policy', () => `<p>Swim Guru collects the details you give us: your name, email, mobile number and address for orders; swimmer details (name, date of birth, gender, club, medical notes you choose to share) for academy membership and competitions; and race results recorded at meets.</p>
    <p>We use these details to run your orders, memberships and competition entries, to send you updates about them, and to publish competition results. Results show a swimmer’s name, club, age group and time. Ask us at <a href="mailto:${esc(setting('support_email'))}">${esc(setting('support_email'))}</a> to remove a swimmer from public results.</p>
    <p>Academies see the details of swimmers enrolled with them. Meet organisers see entries for their meets. We never sell personal data. Online payments are handled by Razorpay; we never see or store your card or UPI details.</p>
    <p>We keep order records for the period required by Indian tax law, and delete other personal data on request when there is no legal reason to keep it.</p>
    <p>We use a single cookie to keep you logged in, and your browser’s storage to keep your cart. We use no advertising trackers.</p>`],
  terms: ['Terms of use', () => `<p>These terms cover your use of swimguru.in. By placing an order, enrolling a swimmer or entering a competition you agree to them.</p>
    <p><b>Accounts.</b> Keep your password private. Parents and guardians manage accounts for swimmers under 18 and confirm that the details they enter are correct.</p>
    <p><b>Academies and meets.</b> Programmes, batches and fees are set by each academy, and competitions by their organisers. Swim Guru lists them and processes payments on their behalf. Swimming carries risk: follow the coaches’ and lifeguards’ instructions and share relevant medical information with the academy.</p>
    <p><b>Store.</b> Prices include GST. We may cancel an order if an item turns out to be out of stock or wrongly priced, and refund any payment in full.</p>
    <p><b>Results.</b> Official results are those marked official by the meet referee. Times may be corrected by the referee after review.</p>
    <p>These terms are governed by the laws of India, with courts in Bengaluru having jurisdiction.</p>`],
};
function policy(req, res, next) {
  const p = POLICIES[req.params.slug];
  if (!p) return next();
  const body = `<section class="page-head"><div class="wrap narrow">${crumbs([['/', 'Home'], [`/policies/${req.params.slug}`, p[0]]])}<h1>${esc(p[0])}</h1></div></section>
    <section class="sec sec-tight"><div class="wrap narrow prose">${p[1]()}<p class="muted">Last updated ${esc(fmtDate('2026-12-19'))}.</p></div></section>`;
  res.send(page(req, { title: p[0], body }));
}

module.exports = { home, academies, academy, programmes, forAcademies, about, contact, policy, productCard, academyCard, POLICIES };
