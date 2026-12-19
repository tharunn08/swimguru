// Swim Meet Manager - server entry. Each feature lives in its own module under ./modules.
// Hostinger starts the entry file directly (no --no-warnings flag), so hide only the SQLite experimental notice.
const emitWarning = process.emitWarning;
process.emitWarning = (w, ...a) => (/SQLite is an experimental/.test(String(w && w.message || w)) ? undefined : emitWarning.call(process, w, ...a));

const path = require('path');
const express = require('express');
const { sessionMiddleware, HttpError } = require('./core');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // behind Hostinger's HTTPS proxy: correct req.secure / req.ip
// Security headers for every response. Razorpay checkout runs in its own frame.
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(self "https://api.razorpay.com")',
    'Content-Security-Policy': [
      "default-src 'self'", "img-src 'self' data: blob: https:", "font-src 'self' data:", "style-src 'self' 'unsafe-inline'",
      "script-src 'self' https://checkout.razorpay.com", "frame-src https://api.razorpay.com https://checkout.razorpay.com",
      "connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
    ].join('; '),
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
  next();
});
// The Razorpay webhook needs the raw body to check its signature, so it is registered before the JSON parser.
app.post('/api/payments/webhook', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => require('./modules/platform').webhook(req, res));
app.use(express.json({ limit: '10mb' }));
app.use(sessionMiddleware);

const modules = ['auth', 'swimmers', 'competitions', 'entries', 'meet', 'certificates', 'imports', 'officials', 'academies', 'store', 'platform'];
for (const m of modules) app.use('/api', require(`./modules/${m}`));

// Setup check: open /api/health to confirm the version and that the director login is configured.
app.get('/api/health', (_req, res) => {
  const { get } = require('./db');
  const email = String(process.env.ADMIN_EMAIL || '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  const mask = (e) => e.replace(/^(.).*(@.*)$/, '$1***$2');
  res.json({
    app: 'swimguru', version: require('../package.json').version, node: process.version,
    env: process.env.NODE_ENV || 'development',
    admin_email_set: !!email, admin_email: email ? mask(email) : null,
    admin_password_set: !!process.env.ADMIN_PASSWORD,
    director_login_exists: email ? !!get(`SELECT id FROM users WHERE email = ? AND role = 'admin'`, email) : false,
    demo_logins: !!get(`SELECT id FROM users WHERE email LIKE '%@swimmeet.local' LIMIT 1`),
    users: get('SELECT COUNT(*) AS n FROM users').n,
    db_file_set: !!process.env.DB_FILE,
    site_url: process.env.SITE_URL || null,
    razorpay: require('./lib/razorpay').enabled(),
    smtp: !!process.env.SMTP_HOST,
    academies: get(`SELECT COUNT(*) AS n FROM organizations`).n,
    products: get(`SELECT COUNT(*) AS n FROM products`).n,
  });
});
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
const PUBLIC = path.join(__dirname, '..', 'public');
// Fonts and images are cached for a week; code and styles are revalidated on every load so a deploy shows at once.
app.use(express.static(PUBLIC, {
  index: false,
  setHeaders: (res, file) => res.set('Cache-Control', /\.(woff2|svg|png|jpe?g|webp)$/.test(file) ? 'public, max-age=604800' : 'no-cache'),
}));
app.use('/uploads', express.static(require('./modules/store').UPLOAD_DIR, { maxAge: '30d', fallthrough: false }));
// Management portals (single-page app with hash routes: /app#/login, /app#/meet, ...).
app.get(['/app', '/app/'], (_req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(path.join(PUBLIC, 'app.html')); });
const site = require('./site');
app.use(site.router);
app.use((req, res, next) => (req.method === 'GET' ? site.notFoundPage(req, res) : next()));

app.use((err, req, res, _next) => {
  // Website pages get an HTML error page; API calls get JSON.
  if (req.method === 'GET' && !req.path.startsWith('/api/') && !(err instanceof HttpError && err.status < 500)) {
    console.error(err);
    return res.status(500).send('<!doctype html><meta charset="utf-8"><title>Swim Guru</title><body style="font-family:sans-serif;padding:40px"><h1>Something went wrong</h1><p>Please try again in a moment. <a href="/">Home</a></p>');
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.fields ? { fields: err.fields } : {}) });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That upload is too large.' });
  if (/UNIQUE constraint/.test(err.message)) return res.status(400).json({ error: 'That record already exists.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

// Startup: demo data / director login. Runs on every load, not only `node server/index.js`:
// Hostinger loads the entry file through its own wrapper, so require.main is not this module there.
// Skipped under `node --test` (tests create their own users).
if (!process.env.NODE_TEST_CONTEXT) {
  const { get } = require('./db');
  const { run } = require('./db');
  const { hashPassword } = require('./core');
  // Tolerate values pasted with quotes or stray spaces, e.g. ADMIN_PASSWORD="secret ".
  const clean = (v) => String(v || '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  const adminEmail = clean(process.env.ADMIN_EMAIL);
  const adminPw = clean(process.env.ADMIN_PASSWORD);
  try {
    if (!get('SELECT id FROM users LIMIT 1') && (!adminEmail || !adminPw || process.env.SEED_DEMO === '1')) {
      require('./seed').seed(); // local trial: demo content and demo logins
    } else if (process.env.SEED_CONTENT !== '0') {
      require('./seed').seedShowcase(); // live site: demo academies, store and meets once, never demo logins
    }
  } catch (e) { console.error('Could not load the demo content:', e.message); }
  // Make sure the Meet Director login from ADMIN_EMAIL / ADMIN_PASSWORD always exists.
  // Set RESET_ADMIN_PASSWORD=1 for one restart to reset a forgotten password.
  if (adminEmail && adminPw) {
    const u = get('SELECT id FROM users WHERE email = ?', adminEmail);
    if (!u) {
      run(`INSERT INTO users (name, email, password_hash, role) VALUES ('Super Admin', ?, ?, 'admin')`, adminEmail, hashPassword(adminPw));
      console.log(`Created the Meet Director login ${adminEmail}`);
    } else if (process.env.RESET_ADMIN_PASSWORD === '1') {
      run(`UPDATE users SET password_hash = ?, role = 'admin' WHERE id = ?`, hashPassword(adminPw), u.id);
      console.log(`Reset the password and Meet Director role for ${adminEmail}`);
    }
  }
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Swim Guru running on http://localhost:${port}`));
}
module.exports = app;
