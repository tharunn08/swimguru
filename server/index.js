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
app.use(express.json({ limit: '10mb' }));
app.use(sessionMiddleware);

const modules = ['auth', 'swimmers', 'competitions', 'entries', 'meet', 'certificates', 'imports', 'officials'];
for (const m of modules) app.use('/api', require(`./modules/${m}`));

// Setup check: open /api/health to confirm the version and that the director login is configured.
app.get('/api/health', (_req, res) => {
  const { get } = require('./db');
  const email = String(process.env.ADMIN_EMAIL || '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  const mask = (e) => e.replace(/^(.).*(@.*)$/, '$1***$2');
  res.json({
    app: 'swim-meet-manager', version: require('../package.json').version, node: process.version,
    env: process.env.NODE_ENV || 'development',
    admin_email_set: !!email, admin_email: email ? mask(email) : null,
    admin_password_set: !!process.env.ADMIN_PASSWORD,
    director_login_exists: email ? !!get(`SELECT id FROM users WHERE email = ? AND role = 'admin'`, email) : false,
    demo_logins: !!get(`SELECT id FROM users WHERE email LIKE '%@swimmeet.local' LIMIT 1`),
    users: get('SELECT COUNT(*) AS n FROM users').n,
    db_file_set: !!process.env.DB_FILE,
  });
});
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

app.use((err, _req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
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
  if (!get('SELECT id FROM users LIMIT 1') && (!adminEmail || !adminPw || process.env.SEED_DEMO === '1')) {
    require('./seed').seed(); // local trial: demo competition and demo logins
  }
  // Make sure the Meet Director login from ADMIN_EMAIL / ADMIN_PASSWORD always exists.
  // Set RESET_ADMIN_PASSWORD=1 for one restart to reset a forgotten password.
  if (adminEmail && adminPw) {
    const u = get('SELECT id FROM users WHERE email = ?', adminEmail);
    if (!u) {
      run(`INSERT INTO users (name, email, password_hash, role) VALUES ('Meet Director', ?, ?, 'admin')`, adminEmail, hashPassword(adminPw));
      console.log(`Created the Meet Director login ${adminEmail}`);
    } else if (process.env.RESET_ADMIN_PASSWORD === '1') {
      run(`UPDATE users SET password_hash = ?, role = 'admin' WHERE id = ?`, hashPassword(adminPw), u.id);
      console.log(`Reset the password and Meet Director role for ${adminEmail}`);
    }
  }
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Swim Meet Manager running on http://localhost:${port}`));
}
module.exports = app;
