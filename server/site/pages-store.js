// Public pages: store, product, cart, checkout, order confirmation, order tracking.
const { all } = require('../db');
const { setting } = require('../core');
const { listProducts, categories, productBySlug, orderFor, STATUS_LABEL } = require('../modules/store');
const rzp = require('../lib/razorpay');
const { productCard } = require('./pages-main');
const { esc, page, img, icon, fmtDate, crumbs, price, field, STATES, inr } = require('./ui');

const SORTS = [['', 'Featured'], ['new', 'Newest'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low']];

function store(req, res) {
  const cats = categories().filter((c) => c.n);
  const cat = cats.find((c) => c.slug === req.query.category);
  const sort = SORTS.some(([k]) => k === req.query.sort) ? req.query.sort : '';
  const q = String(req.query.q || '').slice(0, 60);
  const list = listProducts({ category: cat?.slug, sort, q });
  const qs = (o) => { const p = new URLSearchParams({ ...(cat ? { category: cat.slug } : {}), ...(sort ? { sort } : {}), ...(q ? { q } : {}), ...o }); [...p.keys()].forEach((k) => !p.get(k) && p.delete(k)); const s = p.toString(); return s ? '?' + s : ''; };
  const free = Number(setting('free_shipping_over'));
  const body = `
<section class="page-head"><div class="wrap">
  ${crumbs([['/', 'Home'], ['/store', 'Store'], ...(cat ? [[`/store?category=${cat.slug}`, cat.name]] : [])])}
  <h1>${cat ? esc(cat.name) : 'Swim gear for training and race day'}</h1>
  <p class="lead">Goggles, caps, towels and bags tested in the pool by our coaches. ${free ? `Free shipping over ${inr(free)}, ` : ''}7-day returns${setting('cod_enabled') === '1' ? ', cash on delivery' : ''}.</p>
  <nav class="tabs" aria-label="Categories"><a href="/store${qs({ category: '' })}" ${cat ? '' : 'aria-current="page"'}>All</a>${cats.map((c) => `<a href="/store${qs({ category: c.slug })}" ${cat?.slug === c.slug ? 'aria-current="page"' : ''}>${esc(c.name)}</a>`).join('')}</nav>
</div></section>
<section class="sec sec-tight"><div class="wrap">
  <form class="store-tools" method="get" action="/store">
    ${cat ? `<input type="hidden" name="category" value="${esc(cat.slug)}">` : ''}
    <div class="fld"><label for="st-q">Search</label><input id="st-q" name="q" value="${esc(q)}" placeholder="Goggles, towel…"></div>
    <div class="fld"><label for="st-sort">Sort</label><select id="st-sort" name="sort" data-autosubmit>${SORTS.map(([k, l]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <button class="btn btn-quiet" type="submit">Apply</button>
    <p class="muted store-count">${list.length} item${list.length === 1 ? '' : 's'}</p>
  </form>
  ${list.length ? `<div class="grid-4">${list.map(productCard).join('')}</div>` : `<div class="empty-state"><h2>Nothing matches that</h2><p><a href="/store">See all gear</a></p></div>`}
</div></section>
<section class="sec sec-tint sec-tight"><div class="wrap promise">
  <div>${icon('truck')}<p><b>Ships in 1 working day</b>Tracked delivery across India</p></div>
  <div>${icon('swap')}<p><b>7-day returns</b>Unused, in the original packaging</p></div>
  <div>${icon('shield')}<p><b>Secure payment</b>UPI, cards and netbanking by Razorpay</p></div>
</div></section>`;
  res.send(page(req, { title: cat ? cat.name : 'Swim store', description: 'Buy swimming goggles, caps, towels, kit bags and training gear. Tracked delivery across India and 7-day returns.', body }));
}

function product(req, res, next) {
  const p = productBySlug(req.params.slug);
  if (!p || !p.active) return next();
  const sameCat = listProducts({ category: p.category_slug }).filter((x) => x.id !== p.id);
  const related = [...sameCat, ...listProducts({ featured: 1 }).filter((x) => x.id !== p.id && !sameCat.some((y) => y.id === x.id))].slice(0, 4);
  const inStock = p.variants.filter((v) => v.stock > 0);
  const many = p.variants.length > 1 || (p.variants[0] && p.variants[0].label !== 'Standard');
  const images = p.images.length ? p.images : [];
  const body = `
<section class="sec sec-tight"><div class="wrap">
  ${crumbs([['/', 'Home'], ['/store', 'Store'], ...(p.category_slug ? [[`/store?category=${p.category_slug}`, p.category_name]] : []), [`/store/${p.slug}`, p.name]])}
  <div class="pdp">
    <div class="pdp-gallery" data-gallery>
      <div class="pdp-main">${img(images[0], p.name, { w: 1200, ratio: 1, eager: true, sizes: '(min-width: 900px) 55vw, 100vw' })}</div>
      ${images.length > 1 ? `<div class="pdp-thumbs">${images.map((src, i) => `<button type="button" aria-label="Photo ${i + 1}" aria-pressed="${i === 0}" data-src="${esc(src)}">${img(src, '', { w: 200, ratio: 1 })}</button>`).join('')}</div>` : ''}
    </div>
    <div class="pdp-info">
      ${p.brand ? `<p class="eyebrow-dark">${esc(p.brand)}</p>` : ''}
      <h1>${esc(p.name)}</h1>
      <p class="pdp-price">${price(p.price, p.mrp)}<small>Inclusive of GST</small></p>
      ${p.description ? `<p class="pdp-desc">${esc(p.description)}</p>` : ''}
      <form class="buy-box" data-add-to-cart>
        ${many ? `<fieldset class="variant-pick"><legend>${esc(p.variants.length > 1 ? 'Choose size or colour' : 'Option')}</legend>
          ${p.variants.map((v, i) => `<label class="${v.stock <= 0 ? 'is-out' : ''}"><input type="radio" name="variant_id" value="${v.id}" ${v.stock <= 0 ? 'disabled' : ''} ${v.id === inStock[0]?.id ? 'checked' : ''} data-stock="${v.stock}" data-price="${v.price ?? p.price}"><span>${esc(v.label)}</span></label>`).join('')}</fieldset>`
    : `<input type="hidden" name="variant_id" value="${p.variants[0]?.id ?? ''}">`}
        <div class="qty-row">
          <div class="fld fld-qty"><label for="qty">Quantity</label><div class="qty"><button type="button" data-step="-1" aria-label="One less">−</button><input id="qty" name="qty" type="number" min="1" max="10" value="1" inputmode="numeric"><button type="button" data-step="1" aria-label="One more">+</button></div></div>
          <p class="stock-note" data-stock-note>${inStock.length ? (inStock[0].stock <= 3 ? `Only ${inStock[0].stock} left` : 'In stock, ships in 1 working day') : 'Sold out'}</p>
        </div>
        <button class="btn btn-primary btn-lg btn-block" type="submit" ${inStock.length ? '' : 'disabled'}>${icon('cart')} ${inStock.length ? 'Add to cart' : 'Sold out'}</button>
        <input type="hidden" name="name" value="${esc(p.name)}">
      </form>
      <ul class="pdp-promise">
        <li>${icon('truck')}${Number(setting('free_shipping_over')) ? `Free shipping on orders over ${inr(setting('free_shipping_over'))}` : 'Tracked shipping across India'}</li>
        <li>${icon('swap')}7-day returns on unused items</li>
        ${setting('cod_enabled') === '1' ? `<li>${icon('shield')}Cash on delivery available</li>` : ''}
      </ul>
      ${p.details ? `<details class="pdp-details" open><summary>Details and care</summary><ul>${String(p.details).split('\n').filter(Boolean).map((l) => `<li>${esc(l)}</li>`).join('')}</ul></details>` : ''}
    </div>
  </div>
</div></section>
${related.length ? `<section class="sec sec-tint"><div class="wrap"><h2>${sameCat.length >= 4 ? `More in ${esc(p.category_name)}` : 'Also in the pool bag'}</h2><div class="grid-4">${related.map(productCard).join('')}</div></div></section>` : ''}`;
  res.send(page(req, {
    title: p.name, description: (p.description || `${p.name} from the Swim Guru store.`).slice(0, 155), image: images[0], body,
    jsonld: { '@context': 'https://schema.org', '@type': 'Product', name: p.name, brand: p.brand ? { '@type': 'Brand', name: p.brand } : undefined, description: p.description || undefined,
      offers: { '@type': 'Offer', priceCurrency: 'INR', price: p.price, availability: inStock.length ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock' } },
  }));
}

function cart(req, res) {
  const body = `
<section class="page-head page-head-tight"><div class="wrap">${crumbs([['/', 'Home'], ['/store', 'Store'], ['/cart', 'Cart']])}<h1>Your cart</h1></div></section>
<section class="sec sec-tight"><div class="wrap">
  <div class="cart-layout" data-cart-page>
    <div class="cart-lines" data-cart-lines><p class="muted">Loading your cart…</p></div>
    <aside class="side-card summary" data-cart-summary hidden>
      <h2 class="h-sm">Order summary</h2>
      <dl class="sum"><div><dt>Items</dt><dd data-sum="subtotal"></dd></div><div><dt>Shipping</dt><dd data-sum="shipping"></dd></div><div class="sum-total"><dt>Total</dt><dd data-sum="total"></dd></div></dl>
      <p class="muted small" data-free-note></p>
      <a class="btn btn-primary btn-lg btn-block" href="/checkout" data-checkout-btn>Go to checkout</a>
      <a class="link-arrow" href="/store">Keep shopping ${icon('arrow')}</a>
    </aside>
  </div>
  <noscript><p>Your cart needs JavaScript switched on.</p></noscript>
</div></section>`;
  res.send(page(req, { title: 'Cart', body, noindex: true }));
}

function checkout(req, res) {
  const cod = setting('cod_enabled') === '1';
  const online = rzp.enabled();
  const body = `
<section class="page-head page-head-tight"><div class="wrap">${crumbs([['/', 'Home'], ['/cart', 'Cart'], ['/checkout', 'Checkout']])}<h1>Checkout</h1></div></section>
<section class="sec sec-tight"><div class="wrap">
  <form class="cart-layout" data-checkout novalidate>
    <div>
      <fieldset class="form-card">
        <legend class="h-sm">Contact</legend>
        ${field('Full name', 'name', 'required autocomplete="name"')}
        <div class="fld-2">${field('Email', 'email', 'type="email" required autocomplete="email"', 'Order updates go here')}${field('Mobile number', 'phone', 'type="tel" required inputmode="numeric" autocomplete="tel-national" maxlength="14"', 'For the courier')}</div>
      </fieldset>
      <fieldset class="form-card">
        <legend class="h-sm">Delivery address</legend>
        ${field('House, building and street', 'address1', 'required autocomplete="address-line1"')}
        ${field('Area and landmark', 'address2', 'autocomplete="address-line2"', 'Optional')}
        <div class="fld-3">${field('City', 'city', 'required autocomplete="address-level2"')}
          ${field('State', 'state', '', '', `<select id="f-state" name="state" required autocomplete="address-level1"><option value="">Choose</option>${STATES.map((s) => `<option ${s === 'Karnataka' ? 'selected' : ''}>${s}</option>`).join('')}</select>`)}
          ${field('PIN code', 'pincode', 'required inputmode="numeric" maxlength="6" autocomplete="postal-code"')}</div>
      </fieldset>
      <fieldset class="form-card">
        <legend class="h-sm">Payment</legend>
        <div class="pay-opts">
          ${online ? `<label class="pay-opt"><input type="radio" name="pay_method" value="razorpay" checked><span><b>Pay online</b>UPI, cards, netbanking and wallets through Razorpay</span></label>` : ''}
          ${cod ? `<label class="pay-opt"><input type="radio" name="pay_method" value="cod" ${online ? '' : 'checked'}><span><b>Cash on delivery</b>Pay the courier in cash or UPI when it arrives</span></label>` : ''}
          ${!online && !cod ? '<p class="notice">The store is not taking payments right now. Please try again later.</p>' : ''}
        </div>
        <p class="fld-err" data-err="pay_method"></p>
        ${field('Note for the store', 'notes', '', 'Optional', '<textarea id="f-notes" name="notes" rows="2" maxlength="500"></textarea>')}
      </fieldset>
    </div>
    <aside class="side-card summary sticky" data-cart-summary>
      <h2 class="h-sm">Your order</h2>
      <ul class="mini-lines" data-mini-lines></ul>
      <dl class="sum"><div><dt>Items</dt><dd data-sum="subtotal"></dd></div><div><dt>Shipping</dt><dd data-sum="shipping"></dd></div><div class="sum-total"><dt>Total</dt><dd data-sum="total"></dd></div></dl>
      <p class="form-error" data-form-error role="alert" hidden></p>
      <button class="btn btn-primary btn-lg btn-block" type="submit" ${!online && !cod ? 'disabled' : ''} data-place>Place order</button>
      <p class="muted small">By placing the order you agree to our <a href="/policies/terms">terms</a> and <a href="/policies/returns">returns policy</a>.</p>
    </aside>
  </form>
</div></section>`;
  res.send(page(req, { title: 'Checkout', body, noindex: true }));
}

function timeline(o) {
  const steps = ['placed', 'packed', 'shipped', 'delivered'];
  const reached = new Set(o.events.map((e) => e.status));
  if (['cancelled', 'return_requested', 'returned', 'refunded'].includes(o.status)) {
    return `<ol class="track-log">${o.events.map((e) => `<li><b>${esc(STATUS_LABEL[e.status] || e.status)}</b><span>${esc(fmtDate(e.created_at, { day: 'numeric', month: 'short', year: 'numeric' }))}${e.note ? ' · ' + esc(e.note) : ''}</span></li>`).join('')}</ol>`;
  }
  return `<ol class="track-steps">${steps.map((s) => {
    const ev = [...o.events].reverse().find((e) => e.status === s);
    return `<li class="${reached.has(s) || steps.indexOf(s) < steps.indexOf(o.status) ? 'done' : ''} ${o.status === s ? 'now' : ''}"><b>${esc(STATUS_LABEL[s])}</b><span>${ev ? esc(fmtDate(ev.created_at, { day: 'numeric', month: 'short' })) : ''}${ev?.note && s === 'shipped' ? ' · ' + esc(ev.note) : ''}</span></li>`;
  }).join('')}</ol>`;
}
function orderView(o, { confirm = false } = {}) {
  return `<div class="cart-layout">
    <div>
      <div class="form-card">
        <div class="row-between"><div><p class="eyebrow-dark">Order ${esc(o.number)}</p><h2>${esc(o.status_label)}</h2></div><p class="muted">Placed ${esc(fmtDate(o.created_at))}</p></div>
        ${o.status === 'pending_payment' ? '<p class="notice">We are waiting for the payment confirmation. This page updates once the bank confirms.</p>' : ''}
        ${timeline(o)}
        ${o.tracking_no ? `<p class="track-no">${icon('truck')} ${esc(o.carrier || 'Courier')} · tracking number <b>${esc(o.tracking_no)}</b></p>` : ''}
      </div>
      ${o.status === 'delivered' && !confirm ? `<details class="form-card"><summary class="h-sm">Request a return</summary>
        <form data-return-form data-number="${esc(o.number)}" data-email="${esc(o.email)}" novalidate>
          ${field('What is wrong with it?', 'reason', '', 'Returns are accepted within 7 days of delivery', '<textarea id="f-reason" name="reason" rows="3" required></textarea>')}
          <button class="btn btn-dark" type="submit">Request return</button></form></details>` : ''}
    </div>
    <aside class="side-card summary">
      <h2 class="h-sm">Items</h2>
      <ul class="mini-lines">${o.items.map((i) => `<li><span>${esc(i.name)}<small>${esc(i.variant || '')} × ${i.qty}</small></span><b>${inr(i.price * i.qty)}</b></li>`).join('')}</ul>
      <dl class="sum"><div><dt>Items</dt><dd>${inr(o.subtotal)}</dd></div><div><dt>Shipping</dt><dd>${o.shipping ? inr(o.shipping) : 'Free'}</dd></div><div class="sum-total"><dt>Total</dt><dd>${inr(o.total)}</dd></div></dl>
      <p class="muted small">${o.pay_method === 'cod' ? 'Cash on delivery' : 'Paid online'} · ${o.pay_status === 'paid' ? 'payment received' : o.pay_status === 'refunded' ? 'refunded' : 'payment due'}</p>
      <h2 class="h-sm">Delivering to</h2>
      <p class="small">${esc(o.name)}<br>${esc(o.address1)}${o.address2 ? '<br>' + esc(o.address2) : ''}<br>${esc(o.city)}, ${esc(o.state)} ${esc(o.pincode)}</p>
    </aside></div>`;
}

function orderConfirm(req, res, next) {
  const o = orderFor(req.params.number, req.query.email);
  if (!o) return next();
  const body = `
<section class="page-head page-head-tight"><div class="wrap">
  <p class="confirm-tick">${icon('check')}</p>
  <h1>${o.status === 'pending_payment' ? 'Almost there' : 'Thank you, your order is in'}</h1>
  <p class="lead">We sent the details to ${esc(o.email)}. Keep your order number <b>${esc(o.number)}</b> to track it.</p>
</div></section>
<section class="sec sec-tight"><div class="wrap" data-clear-cart="${o.status === 'pending_payment' ? '' : '1'}">${orderView(o, { confirm: true })}</div></section>`;
  res.send(page(req, { title: `Order ${o.number}`, body, noindex: true }));
}

function track(req, res) {
  const number = String(req.query.order || '').trim(), email = String(req.query.email || '').trim();
  const o = number && email ? orderFor(number, email) : null;
  const body = `
<section class="page-head page-head-tight"><div class="wrap">
  ${crumbs([['/', 'Home'], ['/track', 'Track an order']])}
  <h1>Track an order</h1>
  <p class="lead">Enter the order number from your confirmation email and the email you ordered with.</p>
  <form class="filter-row" method="get" action="/track">
    <div class="fld"><label for="t-o">Order number</label><input id="t-o" name="order" value="${esc(number)}" placeholder="SG2612-1A2B3C" required></div>
    <div class="fld"><label for="t-e">Email</label><input id="t-e" name="email" type="email" value="${esc(email)}" required autocomplete="email"></div>
    <button class="btn btn-dark" type="submit">Find my order</button>
  </form>
  ${number && email && !o ? '<p class="form-error" role="alert">No order matches that number and email. Check both and try again.</p>' : ''}
</div></section>
${o ? `<section class="sec sec-tight"><div class="wrap">${orderView(o)}</div></section>` : ''}`;
  res.send(page(req, { title: 'Track an order', body, noindex: !!number }));
}

module.exports = { store, product, cart, checkout, orderConfirm, track };
