// Certificates: a gallery of designs, a designer (incl. pre-printed stock positions), batch printing for
// management/coaches, and "My certificates" where winners pick a design and print their own.
import { api, esc, $, $$, toast, modal, confirmBox, field, input, select, check, empty, fmtDate, fileToBase64 } from '../ui.js';
import { state } from '../app.js';

const LAYOUT_LABEL = { classic: 'Classic', gold: 'Gold medal', wave: 'Ocean wave', modern: 'Modern bold', ribbon: 'Champion ribbon', minimal: 'Simple & clean', preprinted: 'Pre-printed stock' };
const FIELD_LABEL = { name: 'Swimmer name', event: 'Event', place: 'Place', time: 'Time', competition: 'Competition', date: 'Date' };
const PAPER = { A4: [297, 210], Letter: [279.4, 215.9] }; // landscape mm
const SAMPLE = { name: 'Ananya Sharma', team: 'Blue Sharks SC', event: 'Girls 11-12 50m Freestyle', event_number: 3, place: 1, place_text: '1st',
  time: '00:31.84', competition: 'Winter Invitational 2026', venue: 'City Aquatic Centre', date: '2026-12-27' };

const fill = (tpl, r) => esc(tpl).replace(/\{(\w+)\}/g, (m, k) => (k === 'date' ? esc(fmtDate(r.date)) : r[k] !== undefined ? `<b>${esc(r[k])}</b>` : m));
const pageSize = (d) => { const [w, h] = PAPER[d.paper] || PAPER.A4; return d.orientation === 'portrait' ? [h, w] : [w, h]; };
const medalFor = (p) => ({ 1: ['🥇', 'gold'], 2: ['🥈', 'silver'], 3: ['🥉', 'bronze'] }[p] || ['🏅', 'other']);

// One certificate page. `screen` adds the scanned background for pre-printed layouts (never printed).
export function certHtml(d, r, { screen = false } = {}) {
  const [w, h] = pageSize(d);
  const style = `--p:${d.primary};--a:${d.accent};--bg:${d.background};--fc:${d.font_color || '#111'};width:${w}mm;height:${h}mm;`;
  if (d.layout === 'preprinted') {
    const val = { name: esc(r.name), event: esc(r.event), place: esc(r.place_text ? `${r.place_text} place` : ''), time: esc(r.time), competition: esc(r.competition), date: esc(fmtDate(r.date)) };
    return `<div class="cert preprinted" style="${style}${screen && d.preview_image ? `background-image:url('${d.preview_image}');` : ''}">
      ${Object.entries(d.fields).filter(([, f]) => f.show).map(([k, f]) => `<span class="pf" style="left:${f.x}mm;top:${f.y}mm;font-size:${f.size}pt">${val[k]}</span>`).join('')}</div>`;
  }
  const [emoji, mclass] = medalFor(r.place);
  return `<div class="cert layout-${esc(d.layout)} font-${d.font === 'sans' ? 'sans' : 'serif'} ${d.orientation}" style="${style}">
    <div class="cert-frame">
      <div class="cert-deco"></div>
      ${d.logo ? `<img class="cert-logo" src="${d.logo}" alt="">` : ''}
      ${d.show_medal ? `<div class="cert-medal ${mclass}">${emoji}</div>` : ''}
      <h1 class="cert-title">${esc(d.title)}</h1>
      <p class="cert-sub">${esc(d.subtitle)}</p>
      <div class="cert-name">${esc(r.name)}</div>
      ${r.team ? `<div class="cert-team">${esc(r.team)}</div>` : ''}
      <p class="cert-body">${fill(d.body, r)}</p>
      <div class="cert-sign"><div><span></span>${esc(d.footer_left)}</div><div class="cert-date">${esc(fmtDate(r.date))}</div><div><span></span>${esc(d.footer_right)}</div></div>
    </div></div>`;
}

// Print a list of [design, record] pairs, one per page.
export function printCerts(pages, { test = false } = {}) {
  if (!pages.length) return toast('Nothing to print.', 'err');
  const d0 = pages[0][0];
  const [w, h] = pageSize(d0);
  let area = $('#print-area');
  area?.remove();
  area = document.createElement('div');
  area.id = 'print-area';
  area.innerHTML = `<style>@page{size:${w}mm ${h}mm;margin:0}</style>` +
    pages.map(([d, r]) => `<div class="print-page">${certHtml(d, r)}${test ? '<div class="test-marks"></div>' : ''}</div>`).join('');
  document.body.append(area);
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); area.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 300);
}

function thumb(t, r = SAMPLE) {
  const [w] = pageSize(t.design);
  return `<div class="thumb" style="--scale:${(230 / (w * 3.78)).toFixed(4)}"><div class="thumb-inner">${certHtml(t.design, r, { screen: true })}</div></div>`;
}

export async function render(view, { query }) {
  const role = state.user.role;
  const { templates, default_design } = await api('/certificate-templates');
  if (role === 'swimmer' || role === 'parent') return mine(view, templates);
  const tab = query.get('tab') || 'print';
  view.innerHTML = `<div class="page"><h1>Certificates</h1>
    <div class="tabs">${[['print', 'Print for winners'], ['designs', 'Designs'], ['mine', 'Preview as a winner']].map(([k, l]) => `<a href="#/certificates?tab=${k}" class="${k === tab ? 'active' : ''}">${l}</a>`).join('')}</div>
    <div id="tab"></div></div>`;
  const box = $('#tab', view);
  if (tab === 'designs') return designs(box, templates, default_design, () => render(view, { query }));
  if (tab === 'mine') return mine(box, templates.filter((t) => t.design.winner_choice && t.design.layout !== 'preprinted'), true);
  return printTab(box, templates);
}

async function printTab(box, templates) {
  const comps = await api('/competitions');
  if (!templates.length) { box.innerHTML = empty('Create a certificate design first.'); return; }
  if (!comps.length) { box.innerHTML = empty('No competitions yet.'); return; }
  const tOpts = templates.map((t) => [t.id, `${t.name} (${LAYOUT_LABEL[t.design.layout]})`]);
  box.innerHTML = `<div class="card"><form id="pf"><div class="grid3">
      ${field('Competition', select('c', comps.map((c) => [c.id, c.name]), comps[0].id, 'id="pc"'))}
      ${field('Event', '<select name="event_id" id="pe"><option value="">All events</option></select>')}
      ${field('Who gets a certificate', select('mode', [['placed', 'Top finishers (winners)'], ['participation', 'Everyone who finished']], 'placed'))}
      ${field('Top how many places', input('top', 3, 'type="number" min="1" max="20"'))}
    </div>
    <fieldset><legend>Design for each place</legend><div class="grid4">
      ${field('1st place', select('t1', tOpts, templates.find((t) => t.design.layout === 'gold')?.id || templates[0].id))}
      ${field('2nd place', select('t2', tOpts, templates[0].id))}
      ${field('3rd place', select('t3', tOpts, templates[0].id))}
      ${field('Other places / participation', select('t0', tOpts, templates[0].id))}
    </div><p class="muted">Choose a "Pre-printed stock" design to print only the names, events, places and times onto certificates you already have printed.</p></fieldset>
    <div class="row gap wrap"><button type="button" class="btn" id="load">Show recipients</button><button class="btn primary" id="go">🖨️ Print certificates</button></div></form>
    <div id="recips"></div></div>`;
  const pc = $('#pc', box), pe = $('#pe', box);
  const loadEvents = async () => {
    const c = await api(`/competitions/${pc.value}`);
    pe.innerHTML = '<option value="">All events</option>' + c.events.filter((e) => e.entry_count).map((e) => `<option value="${e.id}">#${e.number} ${esc(e.name)}</option>`).join('');
  };
  pc.addEventListener('change', loadEvents); await loadEvents();
  let recips = [];
  const fetchR = async () => {
    const f = new FormData($('#pf', box));
    recips = await api(`/competitions/${f.get('c')}/certificates?mode=${f.get('mode')}&top=${f.get('top')}&event_id=${f.get('event_id')}`);
    $('#recips', box).innerHTML = recips.length ? `<h3>${recips.length} certificate${recips.length === 1 ? '' : 's'}</h3><div class="table-wrap short"><table class="table small"><thead><tr><th>Event</th><th>Place</th><th>Name</th><th>Team</th><th>Time</th></tr></thead><tbody>
      ${recips.map((x) => `<tr><td>#${x.event_number} ${esc(x.event)}</td><td>${esc(x.place_text)}</td><td>${esc(x.name)}</td><td>${esc(x.team)}</td><td>${esc(x.time)}</td></tr>`).join('')}</tbody></table></div>`
      : empty('No finishers yet for this selection.');
    return recips;
  };
  $('#load', box).addEventListener('click', fetchR);
  $('#pf', box).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const byId = (id) => templates.find((t) => t.id === Number(id)).design;
    const pick = (p) => byId(f.get(p === 1 ? 't1' : p === 2 ? 't2' : p === 3 ? 't3' : 't0'));
    const list = await fetchR();
    const pages = list.map((r) => [pick(r.place), r]);
    const sizes = new Set(pages.map(([d]) => pageSize(d).join('x')));
    if (sizes.size > 1) return toast('The chosen designs use different paper sizes or orientations. Pick designs with the same page setup.', 'err');
    printCerts(pages);
  });
}

function designs(box, templates, def, reload) {
  const admin = state.user.role === 'admin';
  box.innerHTML = `${admin ? '<div class="row gap wrap"><button class="btn primary" id="new">+ New design</button><button class="btn" id="newpp">+ New pre-printed layout</button></div>' : ''}
    <div class="gallery">${templates.map((t) => `<div class="card design-card">${thumb(t)}
      <div class="row between"><div><b>${esc(t.name)}</b><br><small class="muted">${esc(LAYOUT_LABEL[t.design.layout])} · ${t.design.paper} ${t.design.orientation}${t.design.winner_choice && t.design.layout !== 'preprinted' ? ' · winners can choose' : ''}</small></div>
      ${admin ? `<div class="row gap"><button class="btn small" data-edit="${t.id}">Edit</button><button class="btn small ghost danger" data-del="${t.id}">✕</button></div>` : ''}</div></div>`).join('')}</div>`;
  $('#new', box)?.addEventListener('click', () => editor({ name: 'New design', design: { ...def } }, reload));
  $('#newpp', box)?.addEventListener('click', () => editor({ name: 'Pre-printed stock', design: { ...def, layout: 'preprinted', winner_choice: false } }, reload));
  $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => editor(templates.find((t) => t.id === Number(b.dataset.edit)), reload)));
  $$('[data-del]', box).forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('Delete this certificate design?'))) return;
    await api(`/certificate-templates/${b.dataset.del}`, { method: 'DELETE' }); reload();
  }));
}

function editor(t, reload) {
  const d = JSON.parse(JSON.stringify(t.design));
  const pp = () => d.layout === 'preprinted';
  const m = modal(t.id ? `Edit "${t.name}"` : 'New certificate design', `<div class="designer">
    <div class="designer-form" id="dform"></div>
    <div class="designer-preview"><div id="dprev"></div><p class="muted small">Preview with sample data.</p></div></div>`, {
    wide: true, submitLabel: 'Save design',
    onSubmit: async (f) => {
      const body = { name: f.tname, design: d };
      if (t.id) await api(`/certificate-templates/${t.id}`, { method: 'PUT', body });
      else await api('/certificate-templates', { method: 'POST', body });
      toast('Design saved'); reload();
    },
  });
  m.el.querySelector('.modal').classList.add('xwide');
  const form = $('#dform', m.el);
  const prev = () => { $('#dprev', m.el).innerHTML = thumb({ design: d }); };
  const drawForm = () => {
    form.innerHTML = `${field('Design name', input('tname', t.name, 'required'))}
      <div class="grid2">
        ${field('Style', select('layout', Object.entries(LAYOUT_LABEL), d.layout))}
        ${field('Paper', select('paper', [['A4', 'A4'], ['Letter', 'US Letter']], d.paper))}
        ${field('Orientation', select('orientation', [['landscape', 'Landscape'], ['portrait', 'Portrait']], d.orientation))}
        ${pp() ? field('Text colour', input('font_color', d.font_color, 'type="color"')) : field('Font', select('font', [['serif', 'Elegant (serif)'], ['sans', 'Modern (sans-serif)']], d.font))}
      </div>
      ${pp() ? `<p class="muted">Only the fields below are printed, at the positions you set (millimetres from the top-left of the paper; X is the centre of the text). Upload a scan or photo of your blank certificate to line them up on screen. The scan is never printed.</p>
        ${field('Scan of blank certificate (optional)', '<input type="file" accept="image/png,image/jpeg,image/webp" id="scan">')}
        ${d.preview_image ? '<button type="button" class="link" id="rmscan">Remove scan</button>' : ''}
        <table class="table small fields-table"><thead><tr><th>Print</th><th>Field</th><th>X mm</th><th>Y mm</th><th>Size pt</th></tr></thead><tbody>
        ${Object.entries(d.fields).map(([k, f]) => `<tr><td><input type="checkbox" data-f="${k}" data-p="show" ${f.show ? 'checked' : ''} aria-label="Print ${FIELD_LABEL[k]}"></td><td>${FIELD_LABEL[k]}</td>
          ${['x', 'y', 'size'].map((p) => `<td><input type="number" step="0.5" data-f="${k}" data-p="${p}" value="${f[p]}" aria-label="${FIELD_LABEL[k]} ${p}"></td>`).join('')}</tr>`).join('')}</tbody></table>
        <button type="button" class="btn small" id="testp">🖨️ Print alignment test on plain paper</button>`
      : `<div class="grid3">${field('Main colour', input('primary', d.primary, 'type="color"'))}${field('Accent', input('accent', d.accent, 'type="color"'))}${field('Background', input('background', d.background, 'type="color"'))}</div>
        ${field('Title', input('title', d.title))}${field('Line above name', input('subtitle', d.subtitle))}
        ${field('Main text', `<textarea name="body" rows="3">${esc(d.body)}</textarea>`, 'Placeholders: {name} {event} {place_text} {time} {competition} {venue} {date} {team}')}
        <div class="grid2">${field('Signature left', input('footer_left', d.footer_left))}${field('Signature right', input('footer_right', d.footer_right))}</div>
        ${field('Logo (optional)', '<input type="file" accept="image/*" id="logo">')}${d.logo ? '<button type="button" class="link" id="rmlogo">Remove logo</button>' : ''}
        <div class="checks">${check('show_medal', 'Show medal', d.show_medal)}${check('winner_choice', 'Winners can choose this design for their own certificate', d.winner_choice)}</div>`}`;
    prev();
  };
  form.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.f) { d.fields[el.dataset.f][el.dataset.p] = el.type === 'checkbox' ? el.checked : Number(el.value); }
    else if (el.name && el.name !== 'tname' && el.type !== 'file') d[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    if (el.name === 'layout') return drawForm();
    prev();
  });
  form.addEventListener('change', async (e) => {
    const el = e.target;
    if (el.name === 'layout') return; // handled on input
    if (el.id === 'logo' || el.id === 'scan') {
      const file = el.files[0]; if (!file) return;
      if (file.size > (el.id === 'logo' ? 500e3 : 2e6)) return toast(`Image is too large (max ${el.id === 'logo' ? '500 KB' : '2 MB'}).`, 'err');
      d[el.id === 'logo' ? 'logo' : 'preview_image'] = await fileToBase64(file); drawForm();
    }
  });
  form.addEventListener('click', (e) => {
    if (e.target.id === 'rmlogo') { d.logo = ''; drawForm(); }
    if (e.target.id === 'rmscan') { d.preview_image = ''; drawForm(); }
    if (e.target.id === 'testp') printCerts([[d, SAMPLE]], { test: true });
  });
  drawForm();
}

async function mine(box, templates, staffPreview = false) {
  const list = staffPreview ? [SAMPLE] : await api('/my-certificates');
  const choices = templates.filter((t) => t.design.layout !== 'preprinted');
  if (!choices.length) { box.innerHTML = `<div class="page">${empty('No certificate designs are available yet.')}</div>`; return; }
  let chosen = choices[0];
  let rec = list[0];
  const draw = () => {
    box.innerHTML = `<div class="${staffPreview ? '' : 'page'}">${staffPreview ? '<p class="muted">This is what swimmers and parents see for their own placings (shown with sample data).</p>' : '<h1>My certificates</h1>'}
      ${!list.length ? empty('Certificates appear here when you finish in a placing position at a meet.') : `
      <div class="card"><label class="field"><span>Result</span><select id="mr">${list.map((r, i) => `<option value="${i}" ${r === rec ? 'selected' : ''}>${esc(r.name)} · ${esc(r.place_text)} · ${esc(r.event)} · ${esc(r.competition)}${r.official === false ? ' (provisional)' : ''}</option>`).join('')}</select></label>
      <h3>Choose a design</h3><div class="gallery choose">${choices.map((t) => `<button class="design-pick ${t === chosen ? 'on' : ''}" data-t="${t.id}" aria-pressed="${t === chosen}">${thumb(t, rec)}<span>${esc(t.name)}</span></button>`).join('')}</div>
      <button class="btn primary big" id="pr">🖨️ Print or save as PDF</button></div>`}</div>`;
    $('#mr', box)?.addEventListener('change', (e) => { rec = list[Number(e.target.value)]; draw(); });
    $$('[data-t]', box).forEach((b) => b.addEventListener('click', () => { chosen = choices.find((t) => t.id === Number(b.dataset.t)); draw(); }));
    $('#pr', box)?.addEventListener('click', () => printCerts([[chosen.design, rec]]));
  };
  draw();
}
