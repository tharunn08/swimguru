// API smoke tests. Run with: npm test
process.env.DB_FILE = ':memory:';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const app = require('../server/index.js');
const { run } = require('../server/db');
const { hashPassword } = require('../server/core');

let server, base;
before(async () => {
  run(`INSERT INTO users (name, email, password_hash, role) VALUES ('Test Director', 'test@example.com', ?, 'admin')`, hashPassword('secret123'));
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('health endpoint responds', async () => {
  const res = await fetch(`${base}/api/health`);
  assert.strictEqual(res.status, 200);
  const body = await res.json();
  assert.strictEqual(body.app, 'swim-meet-manager');
});

test('serves the single-page app', async () => {
  const res = await fetch(`${base}/`);
  assert.strictEqual(res.status, 200);
  assert.match(await res.text(), /<html/i);
});

test('unknown API route returns JSON 404', async () => {
  const res = await fetch(`${base}/api/nope`);
  assert.strictEqual(res.status, 404);
});

test('login rejects a wrong password and accepts the right one', async () => {
  const post = (password) => fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'test@example.com', password }),
  });
  assert.strictEqual((await post('wrong')).status, 400);
  const ok = await post('secret123');
  assert.strictEqual(ok.status, 200);
  assert.match(ok.headers.get('set-cookie') || '', /sm_session=/);
});
