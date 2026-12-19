// Public website routes. The management portals live at /app (single-page app in public/app.html).
const express = require('express');
const { all } = require('../db');
const main = require('./pages-main');
const meets = require('./pages-meets');
const shop = require('./pages-store');
const { page, esc, SITE_URL, icon } = require('./ui');
const { h } = require('../core');

const r = express.Router();
// Every public page is HTML; never cache personal pages (cart, checkout, orders) in shared caches.
r.use((req, res, next) => { res.set('Cache-Control', 'no-cache'); next(); });

r.get('/', h(main.home));
r.get('/academies', h(main.academies));
r.get('/academies/:slug', h(main.academy));
r.get('/programmes', h(main.programmes));
r.get('/programs', (req, res) => res.redirect(301, '/programmes'));
r.get('/competitions', h(meets.competitions));
r.get('/competitions/:id', h(meets.competition));
r.get('/results', h(meets.resultsIndex));
r.get('/results/:id', h(meets.resultsMeet));
r.get('/rankings', h(meets.rankingsPage));
r.get('/store', h(shop.store));
r.get('/store/:slug', h(shop.product));
r.get('/cart', h(shop.cart));
r.get('/checkout', h(shop.checkout));
r.get('/order/:number', h(shop.orderConfirm));
r.get('/track', h(shop.track));
r.get('/for-academies', h(main.forAcademies));
r.get('/about', h(main.about));
r.get('/contact', h(main.contact));
r.get('/policies/:slug', h(main.policy));
r.get('/login', (req, res) => res.redirect(req.user ? '/app#/' : '/app#/login'));
r.get('/register', (req, res) => res.redirect('/app#/register'));

r.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /app\nDisallow: /api/\nDisallow: /cart\nDisallow: /checkout\nDisallow: /order/\nSitemap: ${SITE_URL()}/sitemap.xml\n`));
r.get('/sitemap.xml', h((req, res) => {
  const base = SITE_URL();
  const urls = ['/', '/academies', '/programmes', '/competitions', '/results', '/rankings', '/store', '/for-academies', '/about', '/contact',
    ...Object.keys(main.POLICIES).map((p) => `/policies/${p}`),
    ...all(`SELECT slug FROM organizations WHERE status = 'active'`).map((o) => `/academies/${o.slug}`),
    ...all(`SELECT id FROM competitions WHERE status != 'draft'`).flatMap((c) => [`/competitions/${c.id}`, `/results/${c.id}`]),
    ...all('SELECT slug FROM products WHERE active = 1').map((p) => `/store/${p.slug}`)];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${esc(base + u)}</loc></url>`).join('')}</urlset>`);
}));

// 404 for any other GET that is not an API call or a static file.
function notFoundPage(req, res) {
  res.status(404).send(page(req, { title: 'Page not found', noindex: true, body: `
<section class="page-head"><div class="wrap narrow">
  <p class="eyebrow-dark">Error 404</p><h1>That page is not in the pool</h1>
  <p class="lead">The link may be old, or the page has moved.</p>
  <div class="hero-cta"><a class="btn btn-dark" href="/">Go to the home page</a><a class="btn btn-quiet" href="/academies">Find an academy ${icon('arrow')}</a></div>
</div></section>` }));
}
module.exports = { router: r, notFoundPage };
