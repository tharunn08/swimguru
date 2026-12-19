// Module: Excel/CSV upload of swimmer details and heat lists, plus downloadable templates.
const crypto = require('crypto');
const express = require('express');
const ExcelJS = require('exceljs');
const { all, get, run, tx } = require('../db');
const { requireRole, h, bad, hashPassword, broadcast } = require('../core');
const { loadComp } = require('./competitions');

const r = express.Router();
const MAX_ROWS = 5000;

// ---------- reading ----------
function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if (v.text !== undefined) return String(v.text);
    if (v.result !== undefined) return cellText(v.result);
    if (v.hyperlink) return String(v.hyperlink).replace(/^mailto:/, '');
  }
  return String(v).trim();
}
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur.trim()); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur.trim()); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur.trim()); rows.push(row); }
  return rows;
}
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

// Returns [{ __row, <normalised header>: value }]
async function readSheet(body) {
  const { data, filename = '' } = body || {};
  if (!data) throw bad('Choose a file to upload.');
  const buf = Buffer.from(String(data).replace(/^data:[^,]*,/, ''), 'base64');
  if (buf.length > 5 * 1024 * 1024) throw bad('File is larger than 5 MB.');
  let grid;
  if (/\.csv$/i.test(filename)) grid = parseCsv(buf.toString('utf8').replace(/^\uFEFF/, ''));
  else {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf); } catch { throw bad('Could not read the file. Upload an .xlsx Excel file or a .csv file.'); }
    const ws = wb.worksheets[0];
    if (!ws) throw bad('The workbook has no sheets.');
    grid = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals = [];
      for (let c = 1; c <= ws.columnCount; c++) vals.push(cellText(row.getCell(c).value));
      grid.push(vals);
    });
  }
  grid = grid.filter((r0) => r0.some((v) => v !== ''));
  if (grid.length < 2) throw bad('The sheet needs a header row and at least one data row.');
  if (grid.length > MAX_ROWS + 1) throw bad(`At most ${MAX_ROWS} rows per upload.`);
  const headers = grid[0].map(norm);
  return grid.slice(1).map((vals, i) => {
    const o = { __row: i + 2 };
    headers.forEach((hd, j) => { if (hd) o[hd] = vals[j] ?? ''; });
    return o;
  });
}
const pick = (row, ...keys) => { for (const k of keys) if (row[norm(k)]) return row[norm(k)]; return ''; };

function toDate(v) {
  if (!v) return null;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // DD/MM/YYYY
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^\d{5}$/.test(s)) { // Excel serial date
    const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 864e5);
    return d.toISOString().slice(0, 10);
  }
  return null;
}
function toGender(v) {
  const s = norm(v);
  if (['m', 'male', 'boy', 'boys'].includes(s)) return 'M';
  if (['f', 'female', 'girl', 'girls'].includes(s)) return 'F';
  return null;
}
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

async function sendWorkbook(res, name, sheets) {
  const wb = new ExcelJS.Workbook();
  for (const { title, columns, rows, notes } of sheets) {
    const ws = wb.addWorksheet(title);
    ws.columns = columns.map((c) => ({ header: c, key: c, width: Math.max(14, c.length + 4) }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B4F8A' } };
    rows.forEach((row) => ws.addRow(row));
    if (notes) { const n = wb.addWorksheet('Instructions'); notes.forEach((t) => n.addRow([t])); n.getColumn(1).width = 110; }
  }
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', `attachment; filename="${name}"`);
  await wb.xlsx.write(res);
  res.end();
}

// ---------- swimmers ----------
const SWIMMER_COLS = ['First Name', 'Last Name', 'Date of Birth', 'Gender', 'Team', 'Coach Email', 'Swimmer Email',
  'Parent Name', 'Parent Email', 'Phone', 'Medical Notes'];

r.get('/import/swimmers/template.xlsx', requireRole('admin', 'coach'), h(async (req, res) => {
  const team = req.user.team_id ? get('SELECT name FROM teams WHERE id = ?', req.user.team_id)?.name : 'Blue Sharks SC';
  await sendWorkbook(res, 'swimmers-template.xlsx', [{
    title: 'Swimmers', columns: SWIMMER_COLS,
    rows: [['Asha', 'Kumar', '2013-04-21', 'F', team, '', '', 'Ravi Kumar', 'ravi.parent@example.com', '9876543210', '']],
    notes: [
      'One swimmer per row. Required: First Name, Last Name, Date of Birth (YYYY-MM-DD or DD/MM/YYYY), Gender (M/F).',
      'Team: club name. Management uploads create missing teams; coach uploads always go to the coach\'s own team.',
      'Coach Email: assigns an existing coach login (optional).',
      'Swimmer Email / Parent Email: optional. A login is created if one does not exist yet, with a temporary password shown after upload.',
      'Swimmers already registered with the same name and date of birth are updated instead of duplicated.',
      'Delete the example row before uploading.',
    ],
  }]);
}));

r.post('/import/swimmers', requireRole('admin', 'coach'), h(async (req, res) => {
  const rows = await readSheet(req.body);
  const commit = !!req.body.commit;
  const isCoach = req.user.role === 'coach';
  const teams = new Map(all('SELECT * FROM teams').map((t) => [norm(t.name), t]));
  const coaches = new Map(all(`SELECT id, email FROM users WHERE role = 'coach'`).map((u) => [u.email.toLowerCase(), u.id]));
  const report = rows.map((row) => {
    const errors = [];
    const s = {
      row: row.__row,
      first_name: pick(row, 'First Name', 'First', 'Given Name'),
      last_name: pick(row, 'Last Name', 'Surname', 'Family Name'),
      dob: toDate(pick(row, 'Date of Birth', 'DOB', 'Birth Date')),
      gender: toGender(pick(row, 'Gender', 'Sex')),
      team: isCoach ? null : pick(row, 'Team', 'Club', 'Team Name'),
      coach_email: pick(row, 'Coach Email').toLowerCase(),
      swimmer_email: pick(row, 'Swimmer Email', 'Email').toLowerCase(),
      parent_name: pick(row, 'Parent Name', 'Guardian Name'),
      parent_email: pick(row, 'Parent Email', 'Guardian Email').toLowerCase(),
      phone: pick(row, 'Phone', 'Mobile', 'Contact'),
      medical_notes: pick(row, 'Medical Notes', 'Medical'),
    };
    if (!s.first_name) errors.push('First name missing');
    if (!s.last_name) errors.push('Last name missing');
    if (!s.dob) errors.push('Date of birth missing or not a date');
    if (!s.gender) errors.push('Gender must be M or F');
    if (s.coach_email && !coaches.has(s.coach_email)) errors.push(`No coach login for ${s.coach_email}`);
    if (s.swimmer_email && !emailOk(s.swimmer_email)) errors.push('Swimmer email is not valid');
    if (s.parent_email && !emailOk(s.parent_email)) errors.push('Parent email is not valid');
    const existing = s.dob && get(`SELECT id FROM swimmers WHERE lower(first_name) = lower(?) AND lower(last_name) = lower(?) AND dob = ?`,
      s.first_name, s.last_name, s.dob);
    if (existing && isCoach) {
      const ex = get('SELECT team_id FROM swimmers WHERE id = ?', existing.id);
      if (ex.team_id && ex.team_id !== req.user.team_id) errors.push('Swimmer is registered with another team');
    }
    return { ...s, action: existing ? 'update' : 'new', existing_id: existing?.id || null, errors };
  });
  const valid = report.filter((x) => !x.errors.length);
  const summary = { total: report.length, valid: valid.length, invalid: report.length - valid.length,
    new: valid.filter((x) => x.action === 'new').length, update: valid.filter((x) => x.action === 'update').length };
  if (!commit) return res.json({ summary, rows: report });

  const logins = [];
  const loginFor = (email, name, role, teamId) => {
    if (!email) return null;
    const u = get('SELECT id, role FROM users WHERE email = ?', email);
    if (u) return u.id;
    const temp = crypto.randomBytes(4).toString('hex');
    const id = Number(run('INSERT INTO users (name, email, password_hash, role, team_id) VALUES (?,?,?,?,?)',
      name, email, hashPassword(temp), role, teamId).lastInsertRowid);
    logins.push({ name, email, role, temporary_password: temp });
    return id;
  };
  tx(() => {
    for (const s of valid) {
      let teamId = isCoach ? req.user.team_id : null;
      if (!isCoach && s.team) {
        let t = teams.get(norm(s.team));
        if (!t) {
          const id = Number(run('INSERT INTO teams (name) VALUES (?)', s.team.trim()).lastInsertRowid);
          t = { id, name: s.team.trim() }; teams.set(norm(s.team), t);
        }
        teamId = t.id;
      }
      const coachId = s.coach_email ? coaches.get(s.coach_email) : (isCoach ? req.user.id : null);
      const swimmerUser = loginFor(s.swimmer_email, `${s.first_name} ${s.last_name}`, 'swimmer', teamId);
      const parentUser = loginFor(s.parent_email, s.parent_name || `Parent of ${s.first_name}`, 'parent', teamId);
      if (s.existing_id) {
        run(`UPDATE swimmers SET gender = ?, team_id = COALESCE(?, team_id), coach_id = COALESCE(?, coach_id),
             user_id = COALESCE(?, user_id), parent_user_id = COALESCE(?, parent_user_id),
             phone = COALESCE(?, phone), medical_notes = COALESCE(?, medical_notes), status = 'active' WHERE id = ?`,
          s.gender, teamId, coachId, swimmerUser, parentUser, s.phone || null, s.medical_notes || null, s.existing_id);
      } else {
        run(`INSERT INTO swimmers (first_name, last_name, dob, gender, team_id, coach_id, user_id, parent_user_id, phone, medical_notes, status)
             VALUES (?,?,?,?,?,?,?,?,?,?, 'active')`,
          s.first_name, s.last_name, s.dob, s.gender, teamId, coachId, swimmerUser, parentUser, s.phone || null, s.medical_notes || null);
      }
    }
  });
  res.json({ summary, rows: report.filter((x) => x.errors.length), logins });
}));

// ---------- heat lists ----------
const HEAT_COLS = ['Entry ID', 'Event #', 'Event', 'Heat', 'Lane', 'Swimmer', 'Team', 'Seed Time'];

r.get('/import/heats/:id/template.xlsx', requireRole('admin', 'operator'), h(async (req, res) => {
  const comp = loadComp(req.params.id);
  const { heatSheet } = require('./meet');
  const rows = [];
  for (const ev of heatSheet(comp.id)) {
    const list = [...ev.heats.flatMap((x) => x.lanes), ...ev.unseeded];
    for (const x of list) rows.push([x.id, ev.number, ev.name, x.heat || '', x.lane || '', x.name, x.team || '', x.seed_time === 'NT' ? '' : x.seed_time]);
  }
  await sendWorkbook(res, `heat-list-${comp.id}.xlsx`, [{
    title: 'Heat list', columns: HEAT_COLS, rows,
    notes: [
      'Fill in Heat and Lane for each entry, then upload this sheet in Meet manager > Upload heat list.',
      'Keep the Entry ID column to match rows exactly. Without it, rows are matched by Event # and Swimmer name (First Last).',
      'A swimmer listed for an event they have not entered is added to that event (management upload).',
      `Lanes must be between 1 and ${comp.lanes}. Two swimmers cannot share a heat and lane.`,
      'Events in the sheet are fully replaced: entries of those events not in the sheet keep no heat/lane.',
    ],
  }]);
}));

r.post('/import/heats/:id', requireRole('admin', 'operator'), h(async (req, res) => {
  const comp = loadComp(req.params.id);
  const rows = await readSheet(req.body);
  const commit = !!req.body.commit;
  const events = new Map(all('SELECT * FROM events WHERE competition_id = ?', comp.id).map((e) => [e.number, e]));
  const swimmers = all('SELECT id, first_name, last_name, team_id FROM swimmers');
  const byName = new Map();
  swimmers.forEach((s) => { const k = norm(`${s.first_name}${s.last_name}`); (byName.get(k) || byName.set(k, []).get(k)).push(s); });
  const slots = new Map();
  const report = rows.map((row) => {
    const errors = [];
    const entryId = parseInt(pick(row, 'Entry ID', 'ID'), 10) || null;
    const heat = parseInt(pick(row, 'Heat'), 10);
    const lane = parseInt(pick(row, 'Lane'), 10);
    const name = pick(row, 'Swimmer', 'Swimmer Name', 'Name');
    let entry = null, ev = null, swimmer = null;
    if (entryId) {
      entry = get(`SELECT en.* FROM entries en JOIN events e ON e.id = en.event_id WHERE en.id = ? AND e.competition_id = ?`, entryId, comp.id);
      if (!entry) errors.push(`Entry ID ${entryId} is not in this competition`);
      else ev = [...events.values()].find((e) => e.id === entry.event_id);
    } else {
      ev = events.get(parseInt(pick(row, 'Event #', 'Event Number', 'Event No'), 10));
      if (!ev) errors.push('Event # not found');
      const matches = byName.get(norm(name)) || [];
      if (!name) errors.push('Swimmer name missing');
      else if (!matches.length) errors.push(`No swimmer named "${name}"`);
      else if (matches.length > 1) errors.push(`More than one swimmer named "${name}"; use Entry ID`);
      else swimmer = matches[0];
      if (ev && swimmer) entry = get('SELECT * FROM entries WHERE event_id = ? AND swimmer_id = ?', ev.id, swimmer.id);
    }
    if (!(heat >= 1)) errors.push('Heat must be a number from 1');
    if (!(lane >= 1 && lane <= comp.lanes)) errors.push(`Lane must be 1 to ${comp.lanes}`);
    if (ev && heat >= 1 && lane >= 1) {
      const key = `${ev.id}:${heat}:${lane}`;
      if (slots.has(key)) errors.push(`Heat ${heat} lane ${lane} is also given to row ${slots.get(key)}`);
      else slots.set(key, row.__row);
    }
    return { row: row.__row, event_number: ev?.number, name: name || '', heat, lane, entry_id: entry?.id || null,
      swimmer_id: swimmer?.id || null, event_id: ev?.id || null, action: entry ? 'place' : 'add entry', errors };
  });
  const valid = report.filter((x) => !x.errors.length);
  const summary = { total: report.length, valid: valid.length, invalid: report.length - valid.length,
    added: valid.filter((x) => !x.entry_id).length, events: new Set(valid.map((x) => x.event_id)).size };
  if (!commit) return res.json({ summary, rows: report });
  tx(() => {
    const evIds = [...new Set(valid.map((x) => x.event_id))];
    evIds.forEach((id) => run('UPDATE entries SET heat = NULL, lane = NULL WHERE event_id = ?', id));
    for (const x of valid) {
      if (x.entry_id) run('UPDATE entries SET heat = ?, lane = ? WHERE id = ?', x.heat, x.lane, x.entry_id);
      else {
        const s = swimmers.find((y) => y.id === x.swimmer_id);
        run('INSERT INTO entries (event_id, swimmer_id, team_id, heat, lane, created_by) VALUES (?,?,?,?,?,?)',
          x.event_id, s.id, s.team_id, x.heat, x.lane, req.user.id);
      }
    }
    evIds.forEach((id) => run(`UPDATE events SET status = CASE WHEN status = 'scheduled' THEN 'seeded' ELSE status END WHERE id = ?`, id));
  });
  broadcast(comp.id, 'heats');
  res.json({ summary, rows: report.filter((x) => x.errors.length) });
}));

module.exports = r;
module.exports._test = { parseCsv, toDate, toGender };
