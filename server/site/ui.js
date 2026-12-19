// Public website: page shell (head, header, footer) and small HTML helpers. Pages are rendered on the server
// so they load fast, work without JavaScript and are indexed by search engines.
const { env, setting, inr } = require('../core');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SITE_URL = () => env('SITE_URL', 'https://swimguru.in').replace(/\/$/, '');
const ASSET_V = require('../../package.json').version;

// Stand-in photographs (Unsplash licence) until the academies and the store upload their own.
const PHOTOS = {
  dive: ['1490084993229-bd7bd7959894', 'Marco Sartori', 'Swimmer diving from the starting block into an indoor racing pool'],
  flags: ['1461567797193-e5b489ac026a', 'Artem Verbo', 'Backstroke flags strung over the lanes of an indoor competition pool'],
  stroke: ['1579001843537-d7e69769feda', 'Keith Hardy', 'Swimmer breathing to the side during freestyle in a pool lane'],
  squad: ['1723467731757-8f48ade6bb9a', 'Renaldo Kodra', 'Swimmers training together across a pool'],
  outdoor: ['1563131934-4e62c674f28e', 'Megan Bucknall', 'Lap swimmers in an outdoor pool on a sunny day'],
  open: ['1547157016-918eb8cb3677', 'Alejandra Ezquerro', 'Swimmer in a cap and goggles in open water'],
  open2: ['1547156911-67588f943043', 'Alejandra Ezquerro', 'Swimmer turning to breathe in open water'],
  float: ['1620279205610-6d0482b372bf', 'Anna Tarazevich', 'Swimmer resting at the surface of a pool'],
  water: ['1743207086624-02a3f97b0247', 'Rosemary Media', 'Turquoise pool water seen from above'],
  towels: ['1523471826770-c437b4636fe6', 'Denny Müller', 'Four green towels folded on a stool'],
  towel: ['1638232928539-6e91c47ddec5', 'MADEINEGYPT.CA', 'A folded grey towel'],
  towelsWhite: ['1527986654082-0b5b3fef2632', 'Jon Tyson', 'White towels stacked on a wooden stool'],
  bagRed: ['1599868082389-59b00bb8760d', 'Kawica Stewart', 'Red and black backpack on a white table'],
  bagBlack: ['1614096602561-7394f4d5dc82', 'Ezequiel Garrido', 'Black backpack standing on grey concrete'],
  bottle: ['1775654792279-71c826b52995', 'Beta Boulders', 'Water bottle beside training gear on a mat'],
  goggles: ['1596126753106-42021b7903cb', 'Tim Durgan', 'Swimmer wearing green goggles'],
};
const CREDITS = [...new Set(Object.values(PHOTOS).map((p) => p[1]))];

// "unsplash:<id>", "photo:<key>", "/uploads/..." or a full URL -> an <img> URL at the given width.
function imgUrl(src, w = 1200, h = null) {
  if (!src) return '';
  const key = String(src);
  if (key.startsWith('photo:') && PHOTOS[key.slice(6)]) return imgUrl('unsplash:' + PHOTOS[key.slice(6)][0], w, h);
  if (key.startsWith('unsplash:')) return `https://images.unsplash.com/photo-${key.slice(9)}?auto=format&fit=crop&w=${w}${h ? `&h=${h}` : ''}&q=70`;
  return key;
}
function img(src, alt, { w = 1200, ratio = null, cls = '', eager = false, sizes = '100vw' } = {}) {
  if (!src) return '';
  const isRemote = String(src).startsWith('unsplash:') || String(src).startsWith('photo:');
  const h = (x) => (ratio ? Math.round(x / ratio) : null);
  const srcset = isRemote ? ` srcset="${[480, 800, 1200, 1800].filter((x) => x <= w * 1.6).map((x) => `${esc(imgUrl(src, x, h(x)))} ${x}w`).join(', ')}" sizes="${esc(sizes)}"` : '';
  return `<img class="${cls}" src="${esc(imgUrl(src, w, h(w)))}"${srcset} alt="${esc(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"${ratio ? ` width="${w}" height="${h(w)}"` : ''}>`;
}
const photo = (key, opts) => img('photo:' + key, PHOTOS[key][2], opts);

// Small inline icons (one stroke family, drawn for this site).
const ICONS = {
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="1.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  cart: '<path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2"/><circle cx="9.5" cy="20" r="1.3"/><circle cx="17.5" cy="20" r="1.3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.4-4 4.4-6 8-6s6.6 2 8 6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  lanes: '<path d="M3 6h18M3 12h18M3 18h18"/><path d="M7 4v4M12 10v4M17 16v4" />',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  truck: '<path d="M2.5 6.5h11v9h-11zM13.5 9.5h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
  phone: '<path d="M6.5 3.5h3l1.5 4-2 1.2a11 11 0 0 0 6.3 6.3l1.2-2 4 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2z"/>',
  mail: '<rect x="3" y="5.5" width="18" height="13" rx="1.5"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/>',
  medal: '<circle cx="12" cy="15" r="5"/><path d="M8.5 3.5L12 10l3.5-6.5M12 13v4"/>',
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M10 2.5h4M18.5 6l1.5-1.5"/>',
  sheet: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M4 9h16M4 15h16M10 3v18"/>',
  print: '<path d="M7 8V3.5h10V8M7 17H4.5V9.5a1.5 1.5 0 0 1 1.5-1.5h12a1.5 1.5 0 0 1 1.5 1.5V17H17"/><rect x="7" y="14" width="10" height="6.5"/>',
};
const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;

const LEVEL = {
  toddler: ['Parent & toddler', '2–4'], learn: ['Learn to swim', '5–8'], beginner: ['Beginner', '6–12'], intermediate: ['Stroke development', '8–14'],
  advanced: ['Advanced technique', '10–17'], competitive: ['Competitive squad', '9–18'], adult: ['Adult lessons', '18+'], fitness: ['Lap & fitness', '16+'],
};
const PERIOD = { month: '/month', quarter: '/quarter', term: '/term', year: '/year', once: ' one-time' };
const fmtDate = (d, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => (d ? new Date(String(d).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-IN', { ...opts, timeZone: 'UTC' }) : '');
const dateRange = (a, b) => {
  if (!a) return 'Dates to be announced';
  if (!b || b === a) return fmtDate(a);
  const A = new Date(a + 'T00:00:00Z'), B = new Date(b + 'T00:00:00Z');
  if (A.getUTCMonth() === B.getUTCMonth()) return `${A.getUTCDate()}–${fmtDate(b)}`;
  return `${fmtDate(a, { day: 'numeric', month: 'short' })} – ${fmtDate(b)}`;
};
const time12 = (t) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

const NAV = [
  ['/academies', 'Academies'], ['/programmes', 'Programmes'], ['/competitions', 'Competitions'], ['/results', 'Results'], ['/store', 'Store'],
];

function header(current, user) {
  const link = ([href, label]) => `<a href="${href}" ${current.startsWith(href) ? 'aria-current="page"' : ''}>${label}</a>`;
  const account = user
    ? `<a class="nav-account" href="/app#/">${icon('user')}<span>${esc(user.name.split(' ')[0])}</span></a>`
    : `<a class="nav-account" href="/login">${icon('user')}<span>Log in</span></a>`;
  return `<a class="skip" href="#main">Skip to content</a>
<header class="site-head" data-head>
  <div class="wrap head-row">
    <a class="brand" href="/" aria-label="Swim Guru home"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span><span class="brand-word">Swim<b>Guru</b></span></a>
    <nav class="nav-main" aria-label="Main">${NAV.map(link).join('')}</nav>
    <div class="head-actions">
      ${account}
      <a class="nav-cart" href="/cart" aria-label="Cart">${icon('cart')}<span class="cart-count" data-cart-count hidden>0</span></a>
      <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="mobile-nav" data-nav-toggle><span class="sr">Menu</span>${icon('menu', 'open')}${icon('close', 'shut')}</button>
    </div>
  </div>
  <div class="lane-rope" aria-hidden="true"></div>
  <nav class="nav-mobile" id="mobile-nav" aria-label="Main" hidden>
    ${NAV.map(link).join('')}
    <a href="/track">Track an order</a><a href="/contact">Contact</a>
    ${user ? '<a href="/app#/">My account</a>' : '<a href="/login">Log in</a><a href="/register">Create an account</a>'}
  </nav>
</header>`;
}

function footer() {
  const email = setting('support_email');
  const phone = setting('support_phone');
  const y = new Date().getFullYear();
  return `<footer class="site-foot">
  <div class="lane-rope" aria-hidden="true"></div>
  <div class="wrap foot-grid">
    <div class="foot-brand">
      <a class="brand" href="/"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span><span class="brand-word">Swim<b>Guru</b></span></a>
      <p>Academies, pools, meets and gear for swimmers and their families. Bengaluru first, more cities as academies join.</p>
      <p class="foot-contact"><a href="mailto:${esc(email)}">${icon('mail')}${esc(email)}</a>${phone ? `<a href="tel:${esc(phone.replace(/\s/g, ''))}">${icon('phone')}${esc(phone)}</a>` : ''}</p>
    </div>
    <div><h2>Swim</h2><a href="/academies">Find an academy</a><a href="/programmes">Programmes by age</a><a href="/competitions">Competitions</a><a href="/results">Results</a><a href="/rankings">Rankings</a></div>
    <div><h2>Shop</h2><a href="/store">All gear</a><a href="/cart">Cart</a><a href="/track">Track an order</a><a href="/policies/shipping">Shipping</a><a href="/policies/returns">Returns & refunds</a></div>
    <div><h2>Academies</h2><a href="/for-academies">Run your academy here</a><a href="/for-academies#list">List your academy</a><a href="/login">Staff login</a><a href="/app#/timer">Timekeeper login</a></div>
    <div><h2>Help</h2><a href="/about">About</a><a href="/contact">Contact</a><a href="/policies/privacy">Privacy</a><a href="/policies/terms">Terms</a></div>
  </div>
  <div class="wrap foot-base">
    <span>© ${y} Swim Guru</span>
    <span class="credits">Photographs: ${CREDITS.map(esc).join(', ')} on Unsplash.</span>
  </div>
</footer>`;
}

function page(req, { title, description = '', body, path = req.path, image = null, jsonld = null, bodyClass = '', noindex = false }) {
  const site = SITE_URL();
  const full = title ? `${title} · Swim Guru` : 'Swim Guru · Swimming academies, meets and results';
  const desc = description || 'Find a swimming academy or pool near you, book a free trial, enter competitions, follow results and buy swim gear.';
  const og = image ? imgUrl(image, 1200, 630) : imgUrl('photo:dive', 1200, 630);
  return `<!DOCTYPE html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(full)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(site + path)}">
${noindex ? '<meta name="robots" content="noindex">' : ''}
<meta property="og:type" content="website"><meta property="og:site_name" content="Swim Guru">
<meta property="og:title" content="${esc(title || 'Swim Guru')}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(site + path)}"><meta property="og:image" content="${esc(og)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0c1f2c">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/barlow-condensed-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/schibsted-grotesk-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preconnect" href="https://images.unsplash.com">
<link rel="stylesheet" href="/css/site.css?v=${ASSET_V}">
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
</head>
<body class="${esc(bodyClass)}">
${header(path, req.user)}
<main id="main" tabindex="-1">${body}</main>
${footer()}
<div class="toast" role="status" aria-live="polite" data-toast hidden></div>
<script src="/js/site.js?v=${ASSET_V}" defer></script>
</body>
</html>`;
}

// Small blocks reused across pages.
const crumbs = (items) => `<nav class="crumbs" aria-label="Breadcrumb">${items.map(([href, label], i) => (i < items.length - 1 ? `<a href="${href}">${esc(label)}</a><span aria-hidden="true">/</span>` : `<span aria-current="page">${esc(label)}</span>`)).join('')}</nav>`;
const price = (p, mrp) => `<span class="price">${inr(p)}${mrp && mrp > p ? ` <s>${inr(mrp)}</s> <em>${Math.round((1 - p / mrp) * 100)}% off</em>` : ''}</span>`;
const field = (label, name, attrs = '', hint = '', control = null) => `<div class="fld"><label for="f-${name}">${esc(label)}</label>${control || `<input id="f-${name}" name="${name}" ${attrs}>`}${hint ? `<small>${esc(hint)}</small>` : ''}<p class="fld-err" data-err="${name}"></p></div>`;
const STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];

module.exports = { esc, page, img, imgUrl, photo, PHOTOS, icon, LEVEL, PERIOD, fmtDate, dateRange, time12, crumbs, price, field, STATES, inr, SITE_URL };
