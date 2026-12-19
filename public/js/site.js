// Swim Guru website: menu, cart, checkout, forms, live results. No framework, no build step.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function api(path, body, method) {
    const res = await fetch('/api' + path, { method: method || (body ? 'POST' : 'GET'), headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || 'Something went wrong. Please try again.'); e.data = data; e.status = res.status; throw e; }
    return data;
  }
  let toastTimer;
  function toast(html, ms = 3500) {
    const t = $('[data-toast]');
    if (!t) return;
    t.innerHTML = html; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }

  // ---------- Mobile menu ----------
  const toggle = $('[data-nav-toggle]'), mnav = $('#mobile-nav');
  toggle?.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    mnav.hidden = !open;
    document.body.style.overflow = open ? 'hidden' : '';
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && toggle?.getAttribute('aria-expanded') === 'true') toggle.click(); });

  // ---------- Cart (kept in this browser) ----------
  const KEY = 'sg_cart_v1';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((x) => x && x.variant_id); } catch { return []; } };
  const write = (c) => { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {} count(); };
  function count() {
    const n = read().reduce((a, x) => a + (x.qty || 0), 0);
    $$('[data-cart-count]').forEach((el) => { el.textContent = n; el.hidden = !n; });
  }
  count();
  addEventListener('storage', count);

  // Product page: variant, quantity, add to cart.
  const buy = $('[data-add-to-cart]');
  if (buy) {
    const qty = $('[name=qty]', buy), note = $('[data-stock-note]');
    const current = () => $('[name=variant_id]:checked', buy) || $('input[type=hidden][name=variant_id]', buy);
    const sync = () => {
      const v = current();
      const stock = Number(v?.dataset.stock ?? 99);
      qty.max = Math.max(1, Math.min(10, stock));
      if (Number(qty.value) > Number(qty.max)) qty.value = qty.max;
      if (note && v?.dataset.stock !== undefined) note.textContent = stock <= 0 ? 'Sold out' : stock <= 3 ? `Only ${stock} left` : 'In stock, ships in 1 working day';
    };
    $$('[name=variant_id]', buy).forEach((r) => r.addEventListener('change', sync));
    $$('[data-step]', buy).forEach((b) => b.addEventListener('click', () => { qty.value = Math.max(1, Math.min(Number(qty.max) || 10, Number(qty.value || 1) + Number(b.dataset.step))); }));
    sync();
    buy.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = current();
      if (!v || !v.value) return toast('Choose an option first.');
      const cart = read();
      const line = cart.find((x) => String(x.variant_id) === v.value);
      const add = Math.max(1, Number(qty.value) || 1);
      if (line) line.qty = Math.min(20, line.qty + add); else cart.push({ variant_id: Number(v.value), qty: add });
      write(cart);
      const label = v.type === 'radio' ? ` (${v.nextElementSibling?.textContent})` : '';
      toast(`<span>${esc($('[name=name]', buy).value)}${esc(label)} added to your cart</span><a href="/cart">View cart</a>`);
    });
  }
  // Gallery thumbnails
  $$('[data-gallery]').forEach((g) => $$('.pdp-thumbs button', g).forEach((b) => b.addEventListener('click', () => {
    const main = $('.pdp-main img', g), thumb = $('img', b);
    main.src = thumb.src.replace(/w=\d+/, 'w=1200').replace(/h=\d+/, 'h=1200'); main.removeAttribute('srcset');
    $$('.pdp-thumbs button', g).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  })));

  // Cart page
  async function quote() { return api('/store/quote', { items: read() }); }
  function summary(q, root = document) {
    const set = (k, v) => $$(`[data-sum="${k}"]`, root).forEach((el) => { el.textContent = v; });
    set('subtotal', inr(q.subtotal)); set('shipping', q.shipping ? inr(q.shipping) : 'Free'); set('total', inr(q.total));
    const free = $('[data-free-note]', root);
    if (free) free.textContent = q.free_shipping_over && q.subtotal < q.free_shipping_over ? `Add ${inr(q.free_shipping_over - q.subtotal)} more for free shipping.` : q.subtotal ? 'Your order ships free.' : '';
  }
  async function renderCart() {
    const box = $('[data-cart-lines]'), side = $('[data-cart-summary]');
    if (!box) return;
    if (!read().length) {
      box.innerHTML = '<div class="empty-state"><h2>Your cart is empty</h2><p>Goggles, caps, towels and kit bags are waiting.</p><div class="hero-cta"><a class="btn btn-dark" href="/store">Shop swim gear</a></div></div>';
      side.hidden = true; return;
    }
    try {
      const q = await quote();
      // Drop lines that no longer exist.
      const known = new Set(q.lines.map((l) => l.variant_id));
      const cart = read().filter((x) => known.has(Number(x.variant_id)));
      if (cart.length !== read().length) write(cart);
      const err = Object.fromEntries(q.problems.map((p) => [p.variant_id, p.error]));
      box.innerHTML = q.lines.map((l) => `<article class="cart-line" data-v="${l.variant_id}">
        ${l.image ? `<img src="${esc(l.image)}" alt="" loading="lazy" width="96" height="96">` : '<span></span>'}
        <div><h3><a href="/store/${esc(l.slug)}">${esc(l.name)}</a></h3><p>${esc(l.variant)} · ${inr(l.price)} each</p>${err[l.variant_id] ? `<p class="line-err">${esc(err[l.variant_id])}</p>` : ''}</div>
        <div class="line-right"><div class="qty"><button type="button" data-q="-1" aria-label="One less">−</button><input value="${l.qty}" inputmode="numeric" aria-label="Quantity" data-qin><button type="button" data-q="1" aria-label="One more">+</button></div>
          <span class="price">${inr(l.line_total)}</span><button type="button" class="link-btn" data-remove>Remove</button></div></article>`).join('');
      summary(q); side.hidden = false;
      const btn = $('[data-checkout-btn]');
      if (btn) { btn.classList.toggle('is-disabled', !!q.problems.length); btn.setAttribute('aria-disabled', String(!!q.problems.length)); }
    } catch (e) { box.innerHTML = `<p class="form-error">${esc(e.message)}</p>`; }
  }
  const cartPage = $('[data-cart-page]');
  if (cartPage) {
    renderCart();
    cartPage.addEventListener('click', (e) => {
      const line = e.target.closest('[data-v]');
      if (!line) return;
      const cart = read(), item = cart.find((x) => String(x.variant_id) === line.dataset.v);
      if (!item) return;
      if (e.target.closest('[data-remove]')) { write(cart.filter((x) => x !== item)); renderCart(); }
      const step = e.target.closest('[data-q]');
      if (step) { item.qty = Math.max(1, Math.min(20, item.qty + Number(step.dataset.q))); write(cart); renderCart(); }
    });
    cartPage.addEventListener('change', (e) => {
      if (!e.target.matches('[data-qin]')) return;
      const cart = read(), item = cart.find((x) => String(x.variant_id) === e.target.closest('[data-v]').dataset.v);
      item.qty = Math.max(1, Math.min(20, Number(e.target.value) || 1)); write(cart); renderCart();
    });
    $('[data-checkout-btn]')?.addEventListener('click', (e) => { if (e.currentTarget.getAttribute('aria-disabled') === 'true') { e.preventDefault(); toast('Fix the items marked in red first.'); } });
  }

  // ---------- Form helpers ----------
  function clearErrors(form) {
    $$('.is-invalid', form).forEach((x) => x.classList.remove('is-invalid'));
    $$('[data-err]', form).forEach((x) => { x.textContent = ''; });
  }
  function showErrors(form, fields) {
    let first = null;
    for (const [k, msg] of Object.entries(fields || {})) {
      const input = form.elements[k];
      const box = $(`[data-err="${k}"]`, form);
      if (input && input.classList) { input.classList.add('is-invalid'); input.setAttribute('aria-invalid', 'true'); first ||= input; }
      if (box) box.textContent = msg;
    }
    first?.focus();
  }
  const values = (form) => Object.fromEntries([...new FormData(form).entries()].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));

  // Enquiry forms (trial, contact, listing)
  $$('[data-api-form]').forEach((form) => form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    const btn = $('[type=submit]', form);
    btn.disabled = true;
    try {
      await api(form.dataset.apiForm, values(form));
      form.outerHTML = `<p class="form-ok" role="status">${esc(form.dataset.success || 'Thanks, we have your message.')}</p>`;
    } catch (err) {
      if (err.data?.fields) showErrors(form, err.data.fields); else toast(esc(err.message), 6000);
      btn.disabled = false;
    }
  }));
  // "Try a class" links preselect the programme in the trial form.
  $$('[data-pick-program]').forEach((a) => a.addEventListener('click', () => { const s = $('#f-program_id'); if (s) s.value = a.dataset.pickProgram; }));
  // Selects that submit their filter form.
  $$('[data-autosubmit]').forEach((s) => s.addEventListener('change', () => s.form.submit()));

  // ---------- Checkout ----------
  const co = $('[data-checkout]');
  let razorpayLoading = null;
  const loadRazorpay = () => (razorpayLoading ||= new Promise((ok, fail) => {
    const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = ok; s.onerror = () => fail(new Error('The payment window could not load. Check your connection or choose cash on delivery.'));
    document.head.append(s);
  }));
  if (co) {
    const saved = (() => { try { return JSON.parse(localStorage.getItem('sg_addr') || '{}'); } catch { return {}; } })();
    for (const [k, v] of Object.entries(saved)) if (co.elements[k] && !co.elements[k].value && v) co.elements[k].value = v;
    (async () => {
      if (!read().length) { location.href = '/cart'; return; }
      try {
        const q = await quote();
        $('[data-mini-lines]').innerHTML = q.lines.map((l) => `<li><span>${esc(l.name)}<small>${esc(l.variant)} × ${l.qty}</small></span><b>${inr(l.line_total)}</b></li>`).join('');
        summary(q, co);
        if (q.problems.length) { const fe = $('[data-form-error]'); fe.textContent = q.problems[0].error + ' Update your cart first.'; fe.hidden = false; $('[data-place]').disabled = true; }
      } catch (e) { toast(esc(e.message)); }
    })();
    if ('onpointerdown' in window) document.addEventListener('pointerdown', () => { if ($('[name=pay_method][value=razorpay]:checked', co)) loadRazorpay().catch(() => {}); }, { once: true });
    co.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErrors(co);
      const fe = $('[data-form-error]'); fe.hidden = true;
      const d = values(co);
      const local = {};
      if (!d.name) local.name = 'Enter your full name.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email || '')) local.email = 'Enter a valid email for the order updates.';
      if (!/^[6-9]\d{9}$/.test((d.phone || '').replace(/\D/g, '').slice(-10))) local.phone = 'Enter a 10-digit mobile number.';
      if (!d.address1) local.address1 = 'Enter the house and street.';
      if (!d.city) local.city = 'Enter the city.';
      if (!d.state) local.state = 'Choose the state.';
      if (!/^\d{6}$/.test(d.pincode || '')) local.pincode = 'Enter the 6-digit PIN code.';
      if (!d.pay_method) local.pay_method = 'Choose how you want to pay.';
      if (Object.keys(local).length) return showErrors(co, local);
      const btn = $('[data-place]'); btn.disabled = true; btn.textContent = 'Placing your order…';
      const customer = { name: d.name, email: d.email, phone: d.phone, address1: d.address1, address2: d.address2, city: d.city, state: d.state, pincode: d.pincode };
      try { localStorage.setItem('sg_addr', JSON.stringify(customer)); } catch {}
      const done = (number) => { location.href = `/order/${encodeURIComponent(number)}?email=${encodeURIComponent(d.email)}`; };
      const reset = () => { btn.disabled = false; btn.textContent = 'Place order'; };
      try {
        const r = await api('/store/orders', { items: read(), customer, pay_method: d.pay_method, notes: d.notes });
        if (!r.razorpay) { write([]); return done(r.number); }
        await loadRazorpay();
        const rz = new window.Razorpay({
          key: r.razorpay.key, order_id: r.razorpay.order_id, amount: r.razorpay.amount, currency: 'INR', name: r.razorpay.name || 'Swim Guru',
          description: `Order ${r.number}`, prefill: r.razorpay.prefill, theme: { color: '#0e5a6b' },
          handler: async (resp) => {
            btn.textContent = 'Confirming payment…';
            try { await api(`/store/orders/${encodeURIComponent(r.number)}/verify`, resp); write([]); done(r.number); }
            catch (err) { fe.textContent = err.message; fe.hidden = false; reset(); }
          },
          modal: { ondismiss: async () => {
            await api(`/store/orders/${encodeURIComponent(r.number)}/abandon`, { email: d.email }).catch(() => {});
            fe.textContent = 'Payment was not completed, so the order was not placed. You can try again or choose cash on delivery.'; fe.hidden = false; reset();
          } },
        });
        rz.on('payment.failed', (resp) => { fe.textContent = resp?.error?.description || 'The payment failed. You were not charged.'; fe.hidden = false; });
        rz.open();
      } catch (err) {
        if (err.data?.fields) showErrors(co, err.data.fields);
        fe.textContent = err.message; fe.hidden = false; reset();
      }
    });
  }
  if ($('[data-clear-cart="1"]')) write([]);

  // Return request on the tracking page
  const ret = $('[data-return-form]');
  ret?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(ret);
    try { await api(`/store/orders/${encodeURIComponent(ret.dataset.number)}/return`, { email: ret.dataset.email, reason: ret.elements.reason.value }); location.reload(); }
    catch (err) { showErrors(ret, { reason: err.message }); }
  });

  // ---------- Results: filter, print, live updates ----------
  const chips = $('[data-filter-group]');
  chips?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    $$('[data-filter]', chips).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    const [kind, val] = b.dataset.filter.split(':');
    $$('.res-event').forEach((ev) => { ev.hidden = kind !== '*' && ev.dataset[kind] !== val; });
  });
  $$('[data-print]').forEach((b) => b.addEventListener('click', () => print()));
  const live = $('[data-live-comp]');
  if (live && live.dataset.liveComp && 'EventSource' in window) {
    const src = new EventSource(`/api/live?competition=${live.dataset.liveComp}`);
    let t;
    src.addEventListener('result', () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        const html = await (await fetch(location.pathname, { credentials: 'same-origin' })).text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const fresh = $('[data-live-comp]', doc);
        if (fresh) { live.innerHTML = fresh.innerHTML; toast('Results updated', 2000); }
      }, 800);
    });
  }
})();
