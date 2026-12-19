// Club registration, approval, club admin Excel upload and event entries. Run with: npm test
process.env.DB_FILE = ':memory:';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const ExcelJS = require('exceljs');
const app = require('../server/index.js');
const { run } = require('../server/db');
const { hashPassword } = require('../server/core');

let server, base;
before(async () => {
  run(`INSERT INTO users (name, email, password_hash, role) VALUES ('Director', 'director@example.com', ?, 'admin')`, hashPassword('secret123'));
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// Minimal cookie-keeping client per login.
function client() {
  let cookie = '';
  return async (path, { method = 'GET', body } = {}) => {
    const res = await fetch(base + '/api' + path, {
      method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
    return { status: res.status, data };
  };
}

async function workbook(sheets) {
  const wb = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(sheets)) wb.addWorksheet(name).addRows(rows);
  return { filename: 'club.xlsx', data: Buffer.from(await wb.xlsx.writeBuffer()).toString('base64') };
}

const director = client(), clubAdmin = client(), swimmer = client();
const ctx = {};

test('club registers and waits for approval', async () => {
  const r = await clubAdmin('/auth/register-club', { method: 'POST', body: {
    club_name: 'Blue Sharks SC', club_code: 'bsc', city: 'Bengaluru', name: 'Priya Rao', email: 'priya@sharks.example', password: 'sharks123' } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  assert.strictEqual(r.data.user.role, 'club');
  assert.strictEqual(r.data.club.status, 'pending');
  ctx.teamId = r.data.club.id;

  const dup = await client()('/auth/register-club', { method: 'POST', body: {
    club_name: 'blue sharks sc', name: 'X', email: 'x@example.com', password: 'xxxxxx' } });
  assert.strictEqual(dup.status, 400);

  // Pending clubs are hidden from the public list and can't add swimmers.
  assert.ok(!(await client()('/teams')).data.some((t) => t.id === ctx.teamId));
  const add = await clubAdmin('/swimmers', { method: 'POST', body: { first_name: 'A', last_name: 'B', dob: '2012-01-01', gender: 'F' } });
  assert.strictEqual(add.status, 403);
  assert.match(add.data.error, /waiting for approval/);
});

test('director approves the club; it appears in the public list', async () => {
  assert.strictEqual((await director('/auth/login', { method: 'POST', body: { email: 'director@example.com', password: 'secret123' } })).status, 200);
  const list = (await director('/teams')).data;
  assert.strictEqual(list[0].status, 'pending');
  assert.strictEqual(list[0].admin_email, 'priya@sharks.example');
  assert.strictEqual((await director(`/teams/${ctx.teamId}`, { method: 'PUT', body: { status: 'active' } })).status, 200);
  assert.ok((await client()('/teams')).data.some((t) => t.id === ctx.teamId));
  assert.strictEqual((await clubAdmin('/auth/me')).data.club.status, 'active');
});

test('swimmer self-registers for the club; club admin approves', async () => {
  const bad = await client()('/auth/register', { method: 'POST', body: {
    role: 'swimmer', name: 'Z', email: 'z@example.com', password: 'zzzzzz',
    swimmer: { first_name: 'Z', last_name: 'Z', dob: '2012-01-01', gender: 'M', team_id: 999 } } });
  assert.strictEqual(bad.status, 400);

  const r = await swimmer('/auth/register', { method: 'POST', body: {
    role: 'swimmer', name: 'Asha Kumar', email: 'asha@example.com', password: 'asha123',
    swimmer: { first_name: 'Asha', last_name: 'Kumar', dob: '2013-04-21', gender: 'F', team_id: ctx.teamId } } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  const pending = (await clubAdmin('/swimmers?status=pending')).data;
  assert.strictEqual(pending.length, 1);
  ctx.asha = pending[0].id;
  assert.strictEqual((await clubAdmin(`/swimmers/${ctx.asha}`, { method: 'PUT', body: { status: 'active', team_id: 12345 } })).status, 200);
  const s = (await clubAdmin(`/swimmers/${ctx.asha}`)).data.swimmer;
  assert.strictEqual(s.status, 'active');
  assert.strictEqual(s.team_id, ctx.teamId, 'club admin cannot move a swimmer to another club');
});

test('club admin uploads swimmers and club details from Excel', async () => {
  const file = await workbook({
    Swimmers: [['First Name', 'Last Name', 'Date of Birth', 'Gender', 'Team', 'Parent Email'],
      ['Rohan', 'Das', '2012-07-02', 'M', 'Some Other Club', 'das.parent@example.com'],
      ['Meera', 'Iyer', '15/03/2014', 'F', '', ''],
      ['Bad', 'Row', 'not a date', 'X', '', '']],
    Club: [['Club Name', 'Club Code', 'City', 'Contact Name', 'Club Email', 'Club Phone'],
      ['Ignored Name', 'BSC', 'Mysuru', 'Priya Rao', 'info@sharks.example', '9876500000']],
  });
  const preview = await clubAdmin('/import/swimmers', { method: 'POST', body: file });
  assert.strictEqual(preview.status, 200, JSON.stringify(preview.data));
  assert.deepStrictEqual([preview.data.summary.valid, preview.data.summary.invalid], [2, 1]);
  assert.strictEqual(preview.data.club.name, 'Blue Sharks SC');
  const done = await clubAdmin('/import/swimmers', { method: 'POST', body: { ...file, commit: true } });
  assert.strictEqual(done.status, 200);
  assert.strictEqual(done.data.logins.length, 1);
  const mine = (await clubAdmin('/swimmers')).data;
  assert.strictEqual(mine.length, 3);
  assert.ok(mine.every((s) => s.team_id === ctx.teamId));
  assert.strictEqual((await clubAdmin('/club')).data.club.city, 'Mysuru');
  ctx.rohan = mine.find((s) => s.first_name === 'Rohan').id;
});

test('director uploads a new club with its admin login and swimmers', async () => {
  const file = await workbook({
    Swimmers: [['First Name', 'Last Name', 'Date of Birth', 'Gender', 'Team'], ['Kiran', 'Rao', '2011-01-09', 'M', '']],
    Club: [['Club Name', 'Club Code', 'City', 'Contact Name', 'Club Email', 'Club Phone', 'Club Admin Email'],
      ['Orca Aquatics', 'ORC', 'Chennai', 'Vik', 'orca@example.com', '9000000000', 'vik@orca.example']],
  });
  const done = await director('/import/swimmers', { method: 'POST', body: { ...file, commit: true } });
  assert.strictEqual(done.status, 200, JSON.stringify(done.data));
  assert.strictEqual(done.data.club.action, 'new');
  assert.ok(done.data.logins.some((l) => l.role === 'club' && l.email === 'vik@orca.example'));
  const orca = (await director('/teams')).data.find((t) => t.name === 'Orca Aquatics');
  assert.strictEqual(orca.status, 'active');
  assert.strictEqual(orca.swimmers, 1);
});

test('events: swimmer enters themselves, club admin enters a club swimmer', async () => {
  const comp = await director('/competitions', { method: 'POST', body: {
    name: 'Winter Meet', type: 'club', start_date: '2027-01-20', pool_length: 25, lanes: 8, status: 'entries_open' } });
  assert.strictEqual(comp.status, 200, JSON.stringify(comp.data));
  const ev = await director(`/competitions/${comp.data.id}/events`, { method: 'POST', body: { distance: 50, stroke: 'Freestyle', gender: 'X' } });
  assert.strictEqual(ev.status, 200, JSON.stringify(ev.data));
  const self = await swimmer(`/competitions/${comp.data.id}/entries`, { method: 'POST', body: { swimmer_id: ctx.asha, event_id: ev.data.id } });
  assert.strictEqual(self.status, 200, JSON.stringify(self.data));
  const byClub = await clubAdmin(`/competitions/${comp.data.id}/entries`, { method: 'POST', body: { swimmer_id: ctx.rohan, event_id: ev.data.id, seed_time: '00:32.10' } });
  assert.strictEqual(byClub.status, 200, JSON.stringify(byClub.data));
  const list = (await clubAdmin(`/competitions/${comp.data.id}/entries`)).data;
  assert.strictEqual(list.length, 2);
});

test('club admin adds a coach for the club', async () => {
  assert.strictEqual((await clubAdmin('/club/coaches', { method: 'POST', body: { name: 'Coach Ravi', email: 'ravi@sharks.example', password: 'coach123' } })).status, 200);
  const coach = client();
  await coach('/auth/login', { method: 'POST', body: { email: 'ravi@sharks.example', password: 'coach123' } });
  assert.strictEqual((await coach('/swimmers')).data.length, 3);
});
