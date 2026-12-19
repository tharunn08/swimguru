// Module: certificate designs and the data to print them.
const express = require('express');
const { all, get, run } = require('../db');
const { requireAuth, requireRole, h, bad, notFound, formatTime } = require('../core');
const { canSee } = require('./swimmers');
const { loadComp, listEvents } = require('./competitions');
const { heatSheet } = require('./meet');

const r = express.Router();

const LAYOUTS = ['classic', 'gold', 'wave', 'modern', 'ribbon', 'minimal', 'preprinted'];
const DEFAULT_FIELDS = {
  name: { x: 148, y: 95, size: 30, show: true },
  event: { x: 148, y: 115, size: 16, show: true },
  place: { x: 148, y: 128, size: 16, show: true },
  time: { x: 148, y: 140, size: 14, show: true },
  competition: { x: 148, y: 152, size: 12, show: false },
  date: { x: 60, y: 185, size: 11, show: false },
};
const DEFAULT_DESIGN = {
  layout: 'classic',
  orientation: 'landscape',
  paper: 'A4',
  winner_choice: true,          // swimmers/parents may pick this design for their own certificates
  fields: DEFAULT_FIELDS,       // pre-printed mode: positions in mm from the top-left of the page (x = centre of text)
  preview_image: '',            // scan of the blank pre-printed certificate, shown only on screen to line fields up
  font_color: '#111111',
  title: 'Certificate of Achievement',
  subtitle: 'This certificate is proudly presented to',
  body: 'for securing {place_text} place in {event} with a time of {time} at {competition}, {venue}.',
  footer_left: 'Meet Director',
  footer_right: 'Head Coach',
  primary: '#0b4f8a',
  accent: '#f2b705',
  background: '#ffffff',
  border: 'double',
  font: 'serif',
  logo: '',
  show_medal: true,
};

function parse(t) { return t && { ...t, design: { ...DEFAULT_DESIGN, ...JSON.parse(t.design || '{}') } }; }

r.get('/certificate-templates', requireAuth, h((req, res) => {
  let list = all('SELECT * FROM certificate_templates ORDER BY id').map(parse);
  if (!['admin', 'operator', 'coach', 'club'].includes(req.user.role)) list = list.filter((t) => t.design.winner_choice && t.design.layout !== 'preprinted');
  res.json({ default_design: DEFAULT_DESIGN, layouts: LAYOUTS, templates: list });
}));

function cleanDesign(d = {}) {
  const out = { ...DEFAULT_DESIGN };
  for (const k of Object.keys(DEFAULT_DESIGN)) if (d[k] !== undefined) out[k] = d[k];
  if (out.logo && !/^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(out.logo)) out.logo = '';
  if (out.logo.length > 700000) throw bad('Logo image is too large; use one under 500 KB.');
  if (!LAYOUTS.includes(out.layout)) out.layout = 'classic';
  if (!['A4', 'Letter'].includes(out.paper)) out.paper = 'A4';
  if (!['landscape', 'portrait'].includes(out.orientation)) out.orientation = 'landscape';
  if (out.preview_image && !/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(out.preview_image)) out.preview_image = '';
  if (out.preview_image.length > 2800000) throw bad('Scan image is too large; use one under 2 MB.');
  const f = {};
  for (const [k, dv] of Object.entries(DEFAULT_FIELDS)) {
    const v = (d.fields || {})[k] || {};
    const num = (x, def, lo, hi) => { const n = Number(x); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };
    f[k] = { x: num(v.x, dv.x, 0, 432), y: num(v.y, dv.y, 0, 432), size: num(v.size, dv.size, 6, 96), show: v.show === undefined ? dv.show : !!v.show };
  }
  out.fields = f;
  out.winner_choice = !!out.winner_choice;
  for (const k of ['title', 'subtitle', 'body', 'footer_left', 'footer_right']) out[k] = String(out[k] ?? '').slice(0, 500);
  for (const k of ['primary', 'accent', 'background', 'font_color']) if (!/^#[0-9a-f]{6}$/i.test(out[k])) out[k] = DEFAULT_DESIGN[k];
  out.show_medal = !!out.show_medal;
  return out;
}

r.post('/certificate-templates', requireRole('admin'), h((req, res) => {
  const { name, design } = req.body || {};
  if (!name) throw bad('Template name is required.');
  const info = run('INSERT INTO certificate_templates (name, design) VALUES (?,?)', name.trim(), JSON.stringify(cleanDesign(design)));
  res.json({ id: Number(info.lastInsertRowid) });
}));
r.put('/certificate-templates/:id', requireRole('admin'), h((req, res) => {
  const t = get('SELECT * FROM certificate_templates WHERE id = ?', req.params.id);
  if (!t) throw notFound();
  const { name, design } = req.body || {};
  run('UPDATE certificate_templates SET name = ?, design = ? WHERE id = ?', (name || t.name).trim(), JSON.stringify(cleanDesign(design)), t.id);
  res.json({ ok: true });
}));
r.delete('/certificate-templates/:id', requireRole('admin'), h((req, res) => {
  run('DELETE FROM certificate_templates WHERE id = ?', req.params.id);
  res.json({ ok: true });
}));

const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

// Recipients: placed swimmers (top N) or every finisher (participation).
r.get('/competitions/:id/certificates', requireRole('admin', 'operator', 'coach', 'club'), h((req, res) => {
  const comp = loadComp(req.params.id);
  const top = Math.max(0, parseInt(req.query.top, 10) || 3);
  const mode = req.query.mode === 'participation' ? 'participation' : 'placed';
  const out = [];
  for (const ev of heatSheet(comp.id, req.query.event_id || undefined)) {
    for (const x of ev.results) {
      if (x.result_status !== 'OK') continue;
      if (mode === 'placed' && !(x.place && x.place <= top)) continue;
      if ((req.user.role === 'coach' || req.user.role === 'club') && x.team_id !== req.user.team_id) continue;
      out.push({
        name: x.name, team: x.team || '', event: ev.name, event_number: ev.number, place: x.place,
        place_text: x.place ? ordinal(x.place) : '', time: x.result, competition: comp.name, venue: comp.venue || '',
        date: comp.start_date || '',
      });
    }
  }
  res.json(out);
}));

// Winners (swimmer / parent logins) see their own placed results and can print a certificate in a design they pick.
r.get('/my-certificates', requireAuth, h((req, res) => {
  const rows = all(`SELECT en.place, en.result_ms, en.result_status, e.id AS event_id, e.competition_id, s.id AS swimmer_id,
                      s.first_name, s.last_name, s.team_id, s.user_id, s.parent_user_id, s.coach_id, t.name AS team, c.name AS competition,
                      c.venue, c.start_date, e.status AS ev_status
                    FROM entries en JOIN swimmers s ON s.id = en.swimmer_id JOIN events e ON e.id = en.event_id
                    JOIN competitions c ON c.id = e.competition_id LEFT JOIN teams t ON t.id = s.team_id
                    WHERE en.result_status = 'OK' AND en.place IS NOT NULL ORDER BY c.start_date DESC, e.number`);
  const out = [];
  const names = new Map();
  for (const x of rows) {
    if (!canSee(req.user, x)) continue;
    if (!names.has(x.competition_id)) {
      names.set(x.competition_id, new Map(listEvents(x.competition_id).map((e) => [e.id, e])));
    }
    const ev = names.get(x.competition_id).get(x.event_id);
    out.push({ name: `${x.first_name} ${x.last_name}`, team: x.team || '', event: ev.name, event_number: ev.number,
      place: x.place, place_text: ordinal(x.place), time: formatTime(x.result_ms), competition: x.competition,
      venue: x.venue || '', date: x.start_date || '', official: x.ev_status === 'official' });
  }
  res.json(out);
}));

module.exports = r;
module.exports.DEFAULT_DESIGN = DEFAULT_DESIGN;
