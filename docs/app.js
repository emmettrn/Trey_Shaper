import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { railTuckFromOld, deckFlatFromOld, armsToAuto, buildBoard, curves, sliceInfo, sectionAt, sectionBase, specSheet, toSTL, toOBJ, zipOne, NULLABLE, BOTTOM_LABELS, posToX, FROM, TOOL_SHAPES, DECK_SHAPES, toolOutline, toolCenterLine, customSlopes, DECK_TYPES, fitOutlinePts, fitProfilePts, fitSectionPts, secCoupleAt, secLine, secCompact, secShapeAt, wingXs, wingList, wingCut, fitPts, fairOutline, ptsPolyline, secBlend, secWeight, secApexArms } from './geometry.js?v=70';
import { DEFAULTS, PRESETS, GROUPS, STATION_TABLE, TAIL_TYPES, NOSE_TYPES } from './data.js?v=70';
import { importS3dx, setSectionAt } from './s3dx.js?v=70';
import { exportS3dx } from './s3dxout.js?v=70';
import { traceFrame, traceHalf, tracePoints, fitOutline, pchip, traceCurve } from './trace.js?v=70';
import { fitBlanks, blankInBoard } from './blanks.js?v=70';
import { FIN_SETUPS, cleanFins, finBases, bottomZ } from './fins.js?v=70';
import { BLANKS, BLANKS_SOURCE } from './blankdata.js?v=70';

const $ = (s) => document.querySelector(s);
const state = {
  schema: null, params: {}, board: null, fieldEls: {}, cellEls: {}, mirrors: [],
  dirty: false, busy: false, wire: false, stringer: true, fitted: false,
  sel: null,      // id of the cross-section slice being edited, or null while rolling through the board
  tool: null,     // id of the concave tool being shaped on the Plan graph, or null
  toolPt: null,   // the point of that tool's edge whose arms are showing
  scrub: null,    // where the Sections view is looking, inches from the tail (null = the wide point)
  pt: null,       // the anchor point whose handle arms are showing
  flip: false,    // 3D view: board turned bottom up
  focus: null,    // which view is expanded: 'view' | 'plan' | 'profile' | 'sections' | null
};
const TAIL_CLOSES = Object.keys(TAIL_TYPES).filter((k) => TAIL_TYPES[k].closes);

// Viewer preferences (not part of the design): kept per browser
const LIGHT_HOME = [-0.79, 0.59];     // fixed light: left and up, low and raking (about 10 degrees), so slight contours show
const prefs = { fix: true, vexProfile: 1, vexSections: 1, bay: true, bayGain: 0.3, blueBg: false, fixedLight: true, edit: false, lightDir: LIGHT_HOME, layout: {} };
try { Object.assign(prefs, JSON.parse(localStorage.getItem('surfboard.ui') || '{}')); } catch {}
const savePrefs = () => { try { localStorage.setItem('surfboard.ui', JSON.stringify(prefs)); } catch {} };
const COARSE = matchMedia('(pointer: coarse)').matches;      // fingers rather than a mouse: bigger targets, share sheet
const COLORS = { foam: '#f3efe6', accent: '#3cc8b4', warm: '#ff8a5b', sand: '#e8c872', muted: '#84949f', line: '#24313b', wood: '#9a7650' };

/* =========================================================================
   Number formatting: shapers think in feet-inches and sixteenths
   ========================================================================= */
function fracIn(v, den = 16) {
  const neg = v < 0; v = Math.abs(v);
  let whole = Math.floor(v), n = Math.round((v - whole) * den), d = den;
  if (n === den) { whole++; n = 0; }
  while (n && n % 2 === 0) { n /= 2; d /= 2; }
  const s = n ? (whole ? `${whole} ${n}/${d}` : `${n}/${d}`) : `${whole}`;
  return (neg && (whole || n) ? '−' : '') + s;
}
const ftin = (v) => { const ft = Math.floor(v / 12 + 1e-9); return `${ft}'${fracIn(v - ft * 12)}"`; };
function fmt(v, unit) {
  switch (unit) {
    case 'in': return fracIn(v) + '″';
    case 'ftin': return ftin(v);
    case 'L': return v.toFixed(1) + ' L';
    case 'n': return String(Math.round(v));
    default: return (+v).toFixed(2);
  }
}
// Same notation as surfboard/units.py: 19.5, 19 1/2, 19-1/2, 6'0", 6' 2 1/2", 6 ft 2 in, -1/2, 29.6 L
function parseVal(str) {
  let s = str.trim().toLowerCase().replace(/[″”“]/g, '"').replace(/[′’‘]/g, "'").replace(/−/g, '-').replace(/\s*l$/, '');
  const sign = s.startsWith('-') ? -1 : 1;
  if (sign < 0) s = s.slice(1);
  s = s.replace(/\b(feet|foot|ft)\b/g, "'").replace(/\b(inches|inch|in)\b/g, '"');
  let feet = 0;
  if (s.includes("'")) { const [f, rest] = s.split(/'(.*)/s); feet = Number(f.trim() || 0); s = rest; }
  const tokens = s.replace(/"/g, ' ').replace(/-/g, ' ').replace(/\s*\/\s*/g, '/').split(/\s+/).filter(Boolean);
  let inches = 0;
  for (const tok of tokens) {
    const m = tok.match(/^(\d+)\/(\d+)$/);
    inches += m ? (+m[2] ? m[1] / m[2] : NaN) : Number(tok);
  }
  if (!tokens.length && !str.includes("'")) return NaN;
  return sign * (feet * 12 + inches);
}

/* =========================================================================
   Controls, generated from data.js (built from the Python schema)
   ========================================================================= */
function buildControls() {
  const root = $('#controls');
  root.innerHTML = '';
  root.appendChild(buildStationTable());
  root.appendChild(buildSectionGroup());
  state.schema.groups.forEach((g, gi) => {
    const det = document.createElement('details');
    det.className = 'group';
    det.open = gi < 2;
    det.innerHTML = `<summary>${g.name}</summary><div class="fields"></div>`;
    g.fields.forEach((f) => det.querySelector('.fields').appendChild(makeField(f)));
    if (g.name === 'Bottom') {
      const note = document.createElement('div');
      note.className = 'bottom-note';
      note.innerHTML = 'Two ways to shape the bottom: the <b>contours</b> below (blended from spot to spot) and the <b>concave tools</b> (hard-edged concaves and channels you lay out on the Plan graph). To fine-tune one spot, edit its cross section by hand in the <b>cross section editor</b> (Sections graph, <i>Edit here</i>).';
      det.querySelector('.fields').prepend(note);
      det.querySelector('.fields').appendChild(buildBottomBox());
      det.querySelector('.fields').appendChild(buildToolsBox());
    }
    if (g.name === 'Foil') det.querySelector('.fields').appendChild(buildDeckBox());
    root.appendChild(det);
    if (g.name === 'Bottom') { root.appendChild(buildBlankGroup()); root.appendChild(buildFinGroup()); }
  });
}

/* =========================================================================
   Blank: which catalog blanks this board can be cut out of (blanks.js does the fitting)
   ========================================================================= */
function buildBlankGroup() {
  const det = document.createElement('details');
  det.className = 'group'; det.id = 'blank-group';
  det.innerHTML = `<summary>Blank</summary><div class="fields">
    <div class="help">The board is laid in each blank with its deck as close to the blank's deck as it goes (1/8″ under it),
      slid and tipped to leave the most foam under the bottom. It needs at least 1/8″ of foam all round: deck, bottom,
      rails and both ends. Blanks it fits come first, the closest fit (least foam to spare) at the top.
      From the ${BLANKS_SOURCE}, natural rockers.</div>
    <label class="blank-foam">Foam <select id="blank-foam"><option value="all">All</option><option value="PU">PU</option><option value="EPS">EPS</option></select></label>
    <div id="blank-out" class="blank-out"></div></div>`;
  det.querySelector('#blank-foam').value = prefs.blankFoam || 'all';
  det.querySelector('#blank-foam').addEventListener('change', (e) => { prefs.blankFoam = e.target.value; savePrefs(); updateBlanks(true); });
  det.addEventListener('toggle', () => { if (!det.open) { state.blankShow = null; drawPanels(); } updateBlanks(true); });
  det.querySelector('#blank-out').addEventListener('click', (e) => {
    const r = e.target.closest('[data-blank]'); if (!r) return;
    state.blankPick = decodeURIComponent(r.dataset.blank); updateBlanks(true);
  });
  return det;
}
/* ---- fins: pencil marks for the fin setup (on the bottom in 3D, and in plan) ---- */
function buildFinGroup() {
  const det = document.createElement('details');
  det.className = 'group'; det.id = 'fin-group';
  det.innerHTML = `<summary>Fins</summary><div class="fields">
    <div class="help">Marks where the fins go, as pencil lines on the bottom (and in plan), to see the setup. Pick a setup
      or add fins one by one. Each is placed by the rear of its base: inches up from the tail and inches in from the rail
      (a pair sits on both rails; a centre fin on the stringer). Toe: how much closer to the stringer the front of the
      fin sits than its rear, in inches. Base: the fin's base length.</div>
    <label class="fin-setup">Setup <select id="fin-setup"><option value="none">None</option>${Object.entries(FIN_SETUPS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}<option value="custom">Custom</option></select></label>
    <div class="fin-head"><span>Fin</span><span>Rear from tail</span><span>Rear from rail</span><span>Toe</span><span>Base</span><span></span></div>
    <div id="fin-rows" class="fin-rows"></div>
    <button type="button" class="ghost" id="fin-add">+ Add a fin</button></div>`;
  const P = () => state.params;
  const commit = () => { saveLocal(); histCommit(); drawPanels(); updateFins3D(state.board); };
  det.querySelector('#fin-setup').addEventListener('change', (e) => {
    const k = e.target.value;
    if (k === 'custom') { P().fins = { ...cleanFins(P().fins, P().length), setup: 'custom' }; }
    else P().fins = k === 'none' ? { setup: 'none', list: [], v: 2 } : { setup: k, list: structuredClone(FIN_SETUPS[k].fins), v: 2 };
    renderFinRows(); commit();
  });
  det.querySelector('#fin-add').addEventListener('click', () => {
    const f = cleanFins(P().fins, P().length);
    f.list.push({ side: 'pair', x: 7, rail: 1.125, toe: 0.25, len: 4.375 }); f.setup = 'custom';
    P().fins = f; renderFinRows(); commit();
  });
  const rows = det.querySelector('#fin-rows');
  rows.addEventListener('change', (e) => {
    const r = e.target.closest('[data-fin]'); if (!r) return;
    const f = cleanFins(P().fins, P().length), q = f.list[+r.dataset.fin], k = e.target.dataset.k;
    if (!q) return;
    if (k === 'side') q.side = e.target.value;
    else { const v = parseVal(e.target.value); if (!Number.isFinite(v)) { toast(`Could not read "${e.target.value}".`); renderFinRows(); return; } q[k] = v; }
    f.setup = 'custom'; P().fins = cleanFins(f, P().length); renderFinRows(); commit();
  });
  rows.addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const f = cleanFins(P().fins, P().length); f.list.splice(+b.dataset.del, 1); f.setup = 'custom';
    P().fins = f; renderFinRows(); commit();
  });
  return det;
}
function renderFinRows() {
  const det = $('#fin-group'); if (!det) return;
  const f = cleanFins(state.params.fins, state.params.length);
  det.querySelector('#fin-setup').value = f.list.length ? f.setup : 'none';
  const inp = (i, k, v, dis) => `<input data-k="${k}" inputmode="decimal" value="${fracIn(v)}"${dis ? ' disabled' : ''} aria-label="${k}">`;
  det.querySelector('#fin-rows').innerHTML = f.list.map((q, i) => `<div class="fin-row" data-fin="${i}">
      <select data-k="side" aria-label="Pair or centre"><option value="pair"${q.side === 'pair' ? ' selected' : ''}>Pair</option><option value="center"${q.side === 'center' ? ' selected' : ''}>Centre</option></select>
      ${inp(i, 'x', q.x)}${inp(i, 'rail', q.rail, q.side === 'center')}${inp(i, 'toe', q.toe, q.side === 'center')}${inp(i, 'len', q.len)}
      <button type="button" class="ghost" data-del="${i}" title="Remove this fin" aria-label="Remove this fin">×</button></div>`).join('');
}
const FIN_COLOR = 'rgba(40,40,44,0.9)';
const finGroup = new THREE.Group();
const finMat = new THREE.MeshBasicMaterial({ color: 0x2c2c30, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
/** The fin marks on the 3D board: a thin pencil strip (about 3/32" wide) lying on the bottom along each fin's base. */
function updateFins3D(data) {
  finGroup.children.forEach((c) => c.geometry.dispose()); finGroup.clear();
  if (!data || !data._profiles) return;
  const bases = finBases(data, state.params.fins), L = data.params.length, N = 12;
  for (const [[xa, ya], [xb, yb]] of bases) {
    const onStr = Math.abs(ya) < 0.2 && Math.abs(yb) < 0.2, w = onStr ? 0.11 : 0.06, dz = onStr ? 0.06 : 0.03;   // on the stringer: wider than the wood strip and under it
    const dx = xb - xa, dy = yb - ya, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, pos = [], idx = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N, x0 = xa + dx * t, y0 = ya + dy * t;
      for (const s of [-1, 1]) { const xq = x0 + s * w * nx, yq = y0 + s * w * ny; pos.push(xq - L / 2, bottomZ(data, xq, yq) - dz, -yq); }   // just under the bottom (and the stringer strip)
      if (k) { const a = 2 * (k - 1); idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    finGroup.add(new THREE.Mesh(g, finMat));
  }
}
let blankKey = '';
function updateBlanks(force = false) {
  const det = $('#blank-group'); if (!det || !det.open || !state.board) return;
  const key = `${state.board.volume_l}|${state.board.params.length}|${prefs.blankFoam || 'all'}|${state.blankPick || ''}`;
  if (!force && key === blankKey) return;
  blankKey = key;
  const res = fitBlanks(state.board, BLANKS, { foam: prefs.blankFoam || 'all' }), L = state.board.params.length;
  const fits = res.filter((r) => r.fits), show = fits.length ? fits.slice(0, 8) : res.slice(0, 5);
  let pick = res.find((r) => r.blank.name + r.blank.foam === state.blankPick) || show[0];
  state.blankShow = pick ? { ...pick, line: blankInBoard(pick.blank, pick, L) } : null;
  const fromNose = (v) => `${fracIn(Math.max(0, v))}″ from the nose`;
  const row = (r) => {
    const b = r.blank, on = pick && r === pick;
    const M = r.margin ?? 0.125, tight = (g) => (g < 0 ? `comes through by ${fracIn(-g)}″` : `has only ${fracIn(g)}″`);
    const why = r.why === 'length' ? `${fracIn(r.short)}″ too short (with ${fracIn(M)}″ at each end)`
      : r.fits ? `${r.spare != null ? r.spare.toFixed(1) + ' L to spare · ' : ''}${fracIn(r.under)}″ under the bottom at its tightest (${fromNose(r.underAt)}), ${fracIn(r.side)}″ at the rail`
      : r.under < r.side ? `bottom ${tight(r.under)} ${fromNose(r.underAt)} (needs ${fracIn(M)}″)` : `outline ${tight(r.side)} to the blank's edge ${fromNose(r.sideAt)} (needs ${fracIn(M)}″)`;
    const place = r.why === 'length' ? '' : ` · nose ${fracIn(r.s)}″ in from the blank's nose${Math.abs(r.tilt) > 1e-6 ? `, ${r.tilt > 0 ? 'nose' : 'tail'} tipped down ${Math.abs(r.tilt * 180 / Math.PI).toFixed(2)}°` : ''}`;
    return `<button type="button" class="blank-row${on ? ' on' : ''}${r.fits ? '' : ' miss'}" data-blank="${encodeURIComponent(b.name + b.foam)}">
      <b>${b.name}</b> <span class="kind">${b.kind} · ${b.foam}</span><small>${ftin(b.len)} × ${fracIn(b.width)}″ × ${fracIn(b.thick)}″${b.litres ? ' · ' + b.litres + ' L' : ''}</small>
      <span class="why">${why}${place}</span></button>`;
  };
  $('#blank-out').innerHTML = (fits.length ? `<div class="blank-head">Fits in ${fits.length} blank${fits.length > 1 ? 's' : ''}:</div>` : `<div class="blank-head miss">No blank in the catalog fits as it is. The nearest:</div>`)
    + show.map(row).join('') + `<div class="help">The picked blank is drawn dashed on the Plan and Profile graphs.</div>`;
  drawPanels();
}

/* Measurement table: stations x width / rocker / thickness. Its cells edit the same
   parameters as the sliders below: type exact numbers here, drag a slider to explore. */
function buildStationTable() {
  const t = state.schema.station_table;
  const det = document.createElement('details');
  det.className = 'group';
  det.open = true;
  det.innerHTML = `<summary>Measurements</summary>
    <div class="fields">
      <table class="stations">
        <thead><tr><th></th>${t.columns.map((c) => `<th>${c}</th>`).join('')}</tr></thead>
        <tbody></tbody>
      </table>
      <div class="wp-row"><span>Wide point</span><input class="cell" id="wp-offset" type="text" spellcheck="false" aria-label="Wide point from center"><span class="unit">from center (+ = nose)</span></div>
      <div class="bottom-actions"><button class="ghost" id="mark-add" title="Add a row to the table: hold the width, rocker and / or thickness at any other spot along the board">+ Add a measurement</button></div>
      <label class="toggle fix"><input type="checkbox" id="fix-dims"><span>Fix dimensions <small>the measured points stay put on the graphs (control points: only their arms turn)</small></span></label>
      <div class="help">Inches, fractions OK: 19 3/4. Leave a box blank and it is worked out from the rest of the board (shown as ~). Rocker is bottom height above a flat table.</div>
    </div>`;
  bindCell(det.querySelector('#wp-offset'), 'wide_point_offset', 0.25);
  det.querySelector('#mark-add').addEventListener('click', addMark);
  const fix = det.querySelector('#fix-dims');
  fix.checked = prefs.fix;
  fix.addEventListener('change', () => { prefs.fix = fix.checked; savePrefs(); drawPanels(); });
  const body = det.querySelector('tbody');
  marksUI.body = body;
  for (const [ri, row] of t.rows.entries()) {
    const tr = document.createElement('tr');
    tr.dataset.std = ri;                                 // a standard station: nose tip, 12" from nose, wide point, 12" from tail, tail end
    tr.innerHTML = `<th>${row.label}</th>`;
    for (let spec of row.cells) {
      if (typeof spec === 'string') spec = { key: spec };
      const td = document.createElement('td');
      let inp = null;
      if (spec.key) {
        const key = spec.key;
        inp = document.createElement('input');
        Object.assign(inp, { type: 'text', spellcheck: false, className: 'cell' });
        inp.setAttribute('aria-label', `${row.label} ${key.replace(/_/g, ' ')}`);
        bindCell(inp, key, 0.0625);
        td.appendChild(inp);
      }
      if (spec.mirror || spec.text !== undefined) {
        const span = document.createElement('span');
        span.className = 'fixed';
        span.textContent = spec.text ?? '';
        td.appendChild(span);
        if (spec.mirror) state.mirrors.push({ span, inp, key: spec.key, mirror: spec.mirror });
      }
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
  return det;
}

/* Added measurements: width, rocker and / or thickness at any other spot along the board,
   typed like the table above. A blank box is not held there (it shows what the board has). */
const marksUI = { els: [] };
const markX = (r, L) => posToX(r, L);
/* "From" boxes: the nose, the tail, or the center. From the center the number is kept signed
   (+ toward the nose, - toward the tail) but shown as two choices, ahead of / behind center. */
const fromOf = (f) => (FROM.includes(f) ? f : 'tail');
const fromKey = (r) => (r.from === 'center' ? (r.pos < 0 ? 'back' : 'fwd') : r.from);
const showPos = (r) => Math.abs(r.pos);
/** Set from a "from" box: keep the spot's number, flip its sign for behind center. */
function setFrom(r, key) {
  const v = Math.abs(r.pos);
  if (key === 'fwd' || key === 'back') { r.from = 'center'; r.pos = key === 'back' ? -v : v; } else { r.from = key; r.pos = v; }
}
function setPos(r, v) { r.pos = r.from === 'center' && fromKey(r) === 'back' ? -Math.abs(v) : Math.abs(v); }
const FROM_SHORT = '<option value="nose">nose</option><option value="tail">tail</option><option value="fwd" title="ahead of center (toward the nose)">ctr ▲</option><option value="back" title="behind center (toward the tail)">ctr ▼</option>';
const FROM_LONG = '<option value="nose">from the nose</option><option value="tail">from the tail</option><option value="fwd">ahead of center</option><option value="back">behind center</option>';

function marksChanged(rebuild) {
  if (rebuild) renderMarks();
  saveLocal();
  schedule();
}

function addMark() {
  const P = state.params, L = have('length');
  const xs = [0, 12, L / 2, L - 12, L, ...P.marks.map((r) => markX(r, L))].sort((p, q) => p - q);
  let best = xs.length - 2;                             // the widest gap between the measurements there are, nose side first
  for (let i = xs.length - 2; i >= 0; i--) if (xs[i + 1] - xs[i] > xs[best + 1] - xs[best] + 1e-9) best = i;
  const x = clip(snap((xs[best] + xs[best + 1]) / 2, 1), 2, L - 2);
  P.marks.push({ pos: x > L / 2 ? L - x : x, from: x > L / 2 ? 'nose' : 'tail', width: null, rocker: null, thickness: null });
  marksChanged(true);
}

/** Rebuild the rows (nose first). Only on structural changes, so typing never loses focus. */
function renderMarks() {
  const P = state.params, body = marksUI.body;
  if (!body) return;
  body.querySelectorAll('tr.mark').forEach((tr) => tr.remove());
  marksUI.els = [];
  for (const r of P.marks) {
    const el = document.createElement('tr');
    el.className = 'mark';
    el.innerHTML = `<th><div class="mlabel"><input class="cell pos" type="text" spellcheck="false" aria-label="Position in inches"><select class="from" aria-label="Measured from" title="from the nose, the tail, or ahead of (▲) / behind (▼) center">${FROM_SHORT}</select><button class="x" title="Remove this measurement" aria-label="Remove">×</button></div></th>
      <td><input class="cell" data-k="width" type="text" spellcheck="false" aria-label="Width"></td>
      <td><input class="cell" data-k="rocker" type="text" spellcheck="false" aria-label="Rocker"></td>
      <td><input class="cell" data-k="thickness" type="text" spellcheck="false" aria-label="Thickness"></td>`;
    const pos = el.querySelector('.pos'), from = el.querySelector('.from');
    from.value = fromKey(r);
    const cells = {};
    for (const inp of el.querySelectorAll('input')) {
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    }
    pos.addEventListener('change', () => { const v = parseVal(pos.value); if (Number.isFinite(v)) setPos(r, clip(Math.abs(v), 0, 143)); marksChanged(false); orderTable(); });
    from.addEventListener('change', () => { setFrom(r, from.value); marksChanged(false); orderTable(); });
    for (const inp of el.querySelectorAll('[data-k]')) {
      const key = inp.dataset.k;
      cells[key] = inp;
      inp.addEventListener('change', () => {
        const v = inp.value.trim() === '' ? null : parseVal(inp.value);
        if (v === null || Number.isFinite(v)) { r[key] = v; if (v === null) delete r[{ width: 'hw', rocker: 'hr', thickness: 'ht' }[key]]; }
        marksChanged(false);
      });
    }
    el.querySelector('.x').addEventListener('click', () => { dropFrom(P.marks, r); state.pt = null; marksChanged(true); });
    body.appendChild(el);
    marksUI.els.push({ r, el, pos, cells });
  }
  orderTable();
}

/** Keep the table in order nose to tail: the added rows sit between the standard stations where they belong. */
function orderTable() {
  const body = marksUI.body; if (!body) return;
  const L = have('length'), xw = L / 2 + (have('wide_point_offset') || 0);
  const stdX = [L, L - 12, xw, 12, 0];
  const rows = [...body.children].map((tr) => ({ tr, x: tr.dataset.std !== undefined ? stdX[+tr.dataset.std] ?? 0 : markX(marksUI.els.find((m) => m.el === tr)?.r ?? { pos: 0, from: 'tail' }, L), std: tr.dataset.std !== undefined }));
  const want = [...rows].sort((a, b) => b.x - a.x || (a.std ? -1 : 1));
  if (want.some((q, i) => q.tr !== body.children[i])) for (const q of want) body.appendChild(q.tr);
}

/** Show each row's numbers, and in the blank boxes what the board measures there. */
function syncMarks(data) {
  const pr = data._profiles, L = data.params.length;
  for (const { r, el, pos, cells } of marksUI.els) {
    const x = markX(r, L), live = (inp) => document.activeElement === inp;
    if (!live(pos)) pos.value = fracIn(showPos(r));
    const now = { width: 2 * lerpAt(pr.x, pr.h, x), rocker: lerpAt(pr.x, pr.zb, x), thickness: lerpAt(pr.x, pr.t, x) };
    for (const [key, inp] of Object.entries(cells)) {
      if (!live(inp)) inp.value = r[key] === null || r[key] === undefined ? '' : fracIn(r[key]);
      inp.placeholder = `~${fracIn(now[key])}`;
    }
    const used = data.params.marks.some((m) => m.pos === r.pos && m.from === r.from);
    el.classList.toggle('off', !used);
    el.title = used ? '' : 'Not used: too close to the tip or to another measurement';
  }
  orderTable();
}

/* Bottom contours along the board: a short list of stations ("1/16 concave 12 from the nose,
   1/4 at 36 from the tail, vee 4 from the tail"). The geometry blends between them. */
const BOTTOM_OPTIONS = [['flat', 'Flat'], ['concave', 'Single concave'], ['double', 'Double concave'], ['concave_double', 'Single with double inside'],
  ['vee', 'Vee'], ['vee_double', 'Vee with double concave (spiral vee)'], ['roll', 'Roll / convex']];
const BOTTOM_DEPTHS = { flat: [], concave: ['depth'], roll: ['depth'], double: ['depth'], vee: ['depth'], concave_double: ['single', 'double'], vee_double: ['vee', 'double'] };
const bottomUI = {};

function buildBottomBox() {
  const box = document.createElement('div');
  box.className = 'bottom-box';
  box.innerHTML = `<div class="bottom-head">Contours along the board</div>
    <div class="bottom-rows"></div>
    <div class="bottom-actions"><button class="ghost" data-add>+ Add a station</button><button class="ghost" data-example title="Flat entry, single concave through the middle, double concave off the back foot, vee out the tail">Example</button></div>
    <div class="help" id="bottom-help"></div>`;
  bottomUI.rows = box.querySelector('.bottom-rows');
  bottomUI.help = box.querySelector('#bottom-help');
  box.querySelector('[data-add]').addEventListener('click', () => {
    const P = state.params, L = have('length');
    const xs = [0, ...P.bottom.flatMap((r) => [posToX(r, L), ...(r.to ? [posToX(r.to, L)] : [])]).sort((p, q) => p - q), L];
    let best = 0;
    for (let i = 1; i < xs.length - 1; i++) if (xs[i + 1] - xs[i] > xs[best + 1] - xs[best]) best = i;
    const x = snap((xs[best] + xs[best + 1]) / 2, 1);
    P.bottom.push({ pos: x > L / 2 ? L - x : x, from: x > L / 2 ? 'nose' : 'tail', type: 'concave', depth: 0.125, depth2: 0.0625 });
    bottomChanged(true);
  });
  box.querySelector('[data-example]').addEventListener('click', () => {
    const L = have('length');
    state.params.bottom = [
      { pos: 12, from: 'nose', type: 'concave', depth: 0.0625, depth2: 0.0625 },
      { pos: snap(L / 2, 1), from: 'tail', type: 'concave', depth: 0.25, depth2: 0.0625 },
      { pos: 12, from: 'tail', type: 'double', depth: 0.125, depth2: 0.0625 },
      { pos: 4, from: 'tail', type: 'vee', depth: 0.0625, depth2: 0.0625 },
    ];
    bottomChanged(true);
  });
  return box;
}

function bottomChanged(rebuild) {
  if (rebuild) renderBottomTable();
  updateVisibility();
  saveLocal();
  schedule();
}

/** Rebuild the station rows (nose first). Only on structural changes, so typing never loses focus. */
const WIDTH_TIP = 'how the depth carries out toward the rails: high = deep most of the way out, middle = an even dish, low = deep only near the stringer; all the way left the concave narrows and leaves flat panels out to the rails (the rails keep their whole tuck)';
function renderBottomTable() {
  const P = state.params, L = P.length, box = bottomUI.rows;
  if (!box) return;
  const xn = (r) => L - posToX(r, L);
  P.bottom.sort((p, q) => xn(p) - xn(q));
  box.innerHTML = '';
  for (const r of P.bottom) {
    const el = document.createElement('div');
    el.className = 'brow';
    el.innerHTML = `<input class="cell pos" type="text" spellcheck="false" aria-label="Position in inches">
      <span>″</span>
      <select class="from" aria-label="Measured from">${FROM_LONG}</select>
      <button class="x" title="Remove this station" aria-label="Remove">×</button>
      <div class="line3"><span>until</span><input class="cell pos2" type="text" spellcheck="false" aria-label="Until, inches"><span>″</span>
        <select class="from2" aria-label="Until, measured from">${FROM_LONG}</select><button class="x x2" title="Just this spot, not a stretch" aria-label="Remove until">×</button></div>
      <div class="line4"><div class="trow where"><span>deepest</span><input class="cell p3" spellcheck="false" aria-label="Deepest at, inches"><span>″</span><select class="f3" aria-label="Measured from">${FROM_LONG}</select></div>
        <div class="trow blends">${BLEND_ROW}</div></div>
      <div class="line2"><select class="type" aria-label="Contour">${BOTTOM_OPTIONS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
        <input class="cell d1" type="text" spellcheck="false"><input class="cell d2" type="text" spellcheck="false">
        <button class="ghost until" title="Make this a stretch: the same contour from here until another spot">until…</button></div>
      <div class="trow cw" title="how the depth carries out toward the rails: high = deep most of the way out, middle = an even dish, low = deep only near the stringer; all the way left the concave narrows and leaves flat panels out to the rails (the rails keep their whole tuck)"><span>width</span><input type="range" class="cwr" min="-1" max="1" step="0.01" aria-label="Concave width"><span class="cwv"></span></div>`;
    const q = (s) => el.querySelector(s);
    // a roll's slider is its curve (flatter to more belly, -1..1, an even roll in the middle), kept in the same w the
    // concave's width uses (0.5 = the even roll)
    const rollC = (w) => (w < 0.5 ? (w - 0.5) / 1.5 : (w - 0.5) / 0.5), rollW = (c) => (c < 0 ? 0.5 + 1.5 * c : 0.5 + 0.5 * c);
    el.querySelector('.cwr').addEventListener('input', (e) => { r.w = r.type === 'roll' ? rollW(+e.target.value) : +e.target.value; paint(); schedule(); });
    el.querySelector('.cwr').addEventListener('change', () => saveLocal());
    const paint = () => {
      const names = BOTTOM_DEPTHS[r.type];
      q('.line2').className = `line2 ${['none', 'one', ''][names.length]}`;
      q('.d1').hidden = names.length < 1; q('.d2').hidden = names.length < 2;
      q('.d1').value = fracIn(r.depth, 32); q('.d2').value = fracIn(r.depth2, 32);
      q('.d1').title = `${names[0] || ''} depth, inches`; q('.d2').title = `${names[1] || ''} depth, inches`;
      q('.d1').setAttribute('aria-label', q('.d1').title); q('.d2').setAttribute('aria-label', q('.d2').title);
      q('.pos').value = fracIn(showPos(r));
      q('.line3').hidden = !r.to; q('.until').hidden = !!r.to; q('.line4').hidden = !r.to;
      q('.cw').hidden = !['concave', 'roll', 'concave_double'].includes(r.type);
      const wv = r.w !== undefined && r.w !== null && Number.isFinite(+r.w) ? +r.w : 0.5, roll = r.type === 'roll', sv = roll ? rollC(wv) : wv;
      q('.cwr').value = sv; q('.cwr').style.setProperty('--pct', `${((sv + 1) / 2) * 100}%`);
      q('.cw > span').textContent = roll ? 'curve' : 'width';
      q('.cw').title = roll ? 'how curved the roll is, stringer to rail: left = a flatter roll that lifts mostly out near the rails, middle = an even roll, right = more belly, rounding right off the stringer' : WIDTH_TIP;
      q('.cwr').setAttribute('aria-label', roll ? 'Roll curve' : 'Concave width');
      q('.cwv').textContent = roll ? (sv < -0.33 ? 'flatter' : sv > 0.33 ? 'belly' : 'even') : wv < -0.05 ? 'panels' : wv < 0.34 ? 'narrow' : wv > 0.66 ? 'wide' : 'medium';
      if (r.to) paintDeep(q, r, state.board?.params.bottom?.stretches?.find((S) => S.pos === r.pos && S.from === fromOf(r.from) && S.to.pos === r.to.pos), L);
      if (r.to) { q('.pos2').value = fracIn(showPos(r.to)); q('.from2').value = fromKey(r.to); }
    };
    q('.from').value = fromKey(r); q('.type').value = r.type;
    paint();
    el._paint = paint;
    const numeric = (sel, key, lo, hi) => {
      const inp = q(sel);
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
      inp.addEventListener('change', () => {
        const v = parseVal(inp.value);
        if (Number.isFinite(v)) r[key] = clip(v, lo, hi);
        paint(); bottomChanged(false);
      });
    };
    numeric('.d1', 'depth', 0, 0.75); numeric('.d2', 'depth2', 0, 0.75);
    for (const [sel, get] of [['.pos', () => r], ['.pos2', () => r.to]]) {
      const inp = q(sel);
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
      inp.addEventListener('change', () => { const v = parseVal(inp.value), t = get(); if (t && Number.isFinite(v)) setPos(t, clip(Math.abs(v), 0, 240)); paint(); bottomChanged(false); });
    }
    q('.from').addEventListener('change', () => { setFrom(r, q('.from').value); bottomChanged(false); });
    q('.from2').addEventListener('change', () => { if (r.to) setFrom(r.to, q('.from2').value); bottomChanged(false); });
    q('.until').addEventListener('click', () => {      // start the stretch a foot toward the tail (or the nose, near the tail)
      const x = posToX(r, L), x2 = x - 12 >= 2 ? x - 12 : Math.min(L - 2, x + 12);
      r.to = x2 > L / 2 ? { pos: snap(L - x2, 1), from: 'nose' } : { pos: snap(x2, 1), from: 'tail' };
      r.blendNose = 0.5; r.blendTail = 0.5;             // a new stretch starts blended in and out at both ends, not as a hard-ended block
      paint(); bottomChanged(false);
    });
    q('.x2').addEventListener('click', () => { delete r.to; delete r.deep; delete r.blendNose; delete r.blendTail; paint(); bottomChanged(false); });
    wireDeep(q, r, paint, () => bottomChanged(false));
    q('.type').addEventListener('change', () => { r.type = q('.type').value; paint(); bottomChanged(false); });
    q('.x').addEventListener('click', () => { dropFrom(P.bottom, r); bottomChanged(true); });
    box.appendChild(el);
  }
  bottomUI.help.textContent = P.bottom.length
    ? 'Blended smoothly from station to station; a stretch (until…) holds its contour all the way through. The nose tip is flat and the station nearest the tail carries out the tail. Depths in inches, fractions OK: 1/16, 3/32, 1/4.'
    : 'Say what the bottom does at a few spots (for example 1/16″ concave 12″ from the nose, 1/4″ at center, vee 4″ from the tail) and it is blended in between. A station can be a stretch: until… holds the same contour from one spot to another. With no stations, the two sliders above are used.';
}



/* "Deepest at" and the two blend sliders, shared by the concave tools and the contour stretches. */
const BLEND_ROW = `<label title="How the depth eases out toward the nose: left = holds full depth to the end, right = eases all the way from the deepest spot">blend → nose<input type="range" class="bn" min="0" max="1" step="0.05"></label>
  <label title="How the depth eases out toward the tail: left = holds full depth to the end, right = eases all the way from the deepest spot">blend → tail<input type="range" class="bt" min="0" max="1" step="0.05"></label>`;
function paintDeep(q, r, made, L) {
  const live = (el) => document.activeElement === el;
  if (!live(q('.p3'))) q('.p3').value = r.deep ? fracIn(showPos(r.deep)) : '';
  q('.f3').value = r.deep ? fromKey(r.deep) : 'nose';
  if (made && L && !r.deep) {                            // worked out: show where it is, from the nose
    const xd = made.xd ?? (made.x0 + made.x1) / 2;
    q('.p3').placeholder = `~${fracIn(L - xd)}`; q('.f3').value = 'nose';
  } else q('.p3').placeholder = 'auto';
  for (const [cls, key, def] of [['.bn', 'blendNose', made?.blendNose ?? made?.bn ?? 0], ['.bt', 'blendTail', made?.blendTail ?? made?.bt ?? 0]]) {
    const el = q(cls), v = Number.isFinite(r[key]) ? r[key] : def;
    if (!live(el)) el.value = v;
    el.style.setProperty('--pct', `${v * 100}%`);
  }
}
function wireDeep(q, r, paint, changed) {
  const set = () => {
    const v = parseVal(q('.p3').value);
    if (q('.p3').value.trim() === '') delete r.deep;
    else if (Number.isFinite(v)) { r.deep = { pos: Math.abs(v), from: 'tail' }; setFrom(r.deep, q('.f3').value); }
    paint(); changed();
  };
  q('.p3').addEventListener('change', set);
  q('.p3').addEventListener('focus', () => q('.p3').select());
  q('.f3').addEventListener('change', () => { if (r.deep) setFrom(r.deep, q('.f3').value); else if (q('.p3').placeholder.startsWith('~')) { r.deep = { pos: parseVal(q('.p3').placeholder.slice(1)), from: 'nose' }; setFrom(r.deep, q('.f3').value); } paint(); changed(); });
  for (const [cls, key] of [['.bn', 'blendNose'], ['.bt', 'blendTail']])
    q(cls).addEventListener('input', () => { r[key] = +q(cls).value; q(cls).style.setProperty('--pct', `${r[key] * 100}%`); changed(); });
}

/* Deck contours (Foil section): deck concave, deck vee and channels, laid out like the bottom
   contours (from / until, deepest spot, blends). Below them, deck tools: step deck, step tail and
   pockets, shaped on the Plan graph like the concave tools. */
const deckUI = {};
const DECK_DEFAULTS = {
  concave: { start: { pos: 0, from: 'center' }, end: { pos: 14, from: 'nose' }, depth: 0.125, blendNose: 0.5, blendTail: 0.5 },
  vee: { start: { pos: 0, from: 'tail' }, end: { pos: 18, from: 'tail' }, depth: 0.125, blendNose: 0.8, blendTail: 0 },
  channels: { start: { pos: 2, from: 'tail' }, end: { pos: 16, from: 'tail' }, depth: 0.125, blendNose: 0.4, blendTail: 0.1, count: 2, pos: 3, gap: 2, width: 0.75, soft: 0 },
};
const DECK_HELP = {
  concave: 'the deck rises toward the rails out to its width; the stringer stays on your thickness',
  vee: 'a ridge on the stringer, the deck falling away toward the rails out to its width',
  channels: 'grooves cut into the deck, one or two a side',
};
function deckChanged(rebuild) { if (rebuild) renderDeck(); saveLocal(); schedule(); }
function buildDeckBox() {
  const box = document.createElement('div');
  box.className = 'tools-box deck-box';
  box.innerHTML = `<div class="bottom-head">Deck contours</div><div class="tool-cards dc-cards"></div>
    <div class="bottom-actions">${Object.entries(DECK_TYPES).map(([k, l]) => `<button class="ghost" data-type="${k}" title="${DECK_HELP[k]}">+ ${l.replace('Deck ', '')}</button>`).join('')}</div>
    <div class="bottom-head">Deck tools <small>step decks, channels</small></div><div class="tool-cards dt-cards"></div>
    <div class="bottom-actions"><button class="ghost" data-dt="nose" title="A step deck at the nose: a tear drop pocket with a hard edge, for noseriding">+ Step deck (nose)</button><button class="ghost" data-dt="tail" title="A step deck at the tail: a tear drop pocket with a hard edge, round end toward the nose">+ Step deck (tail)</button><button class="ghost" data-dt="channel" title="A deck channel each side (up to 2): shape its line on the Plan graph">+ Channel</button></div>
    <div class="help">Deck tools are shaped on the Plan graph like the concave tools: diamonds move the ends, dots move the edge (or a channel's line). The blends ease each one in and out along the board.</div>`;
  deckUI.cards = box.querySelector('.dc-cards');
  deckUI.tools = box.querySelector('.dt-cards');
  box.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => {
    const P = state.params, id = 1 + Math.max(0, ...(P.deck_contours || []).map((c) => c.id || 0));
    (P.deck_contours ||= []).push({ id, type: b.dataset.type, ...structuredClone(DECK_DEFAULTS[b.dataset.type]) });
    deckChanged(true);
  }));
  const W = () => have('width'), r16 = (v) => Math.round(v * 16) / 16;
  box.querySelectorAll('[data-dt]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.dt;
    if (k === 'channel') newTool('channel', { depth: 0.125, start: { pos: 18, from: 'tail' }, end: { pos: 2, from: 'tail' }, blendNose: 0.4, blendTail: 0.1 });
    else if (k === 'nose') newTool('teardrop', { start: { pos: 3, from: 'nose' }, end: { pos: 20, from: 'nose' }, depth: 0.25, width: r16(0.45 * W()), round: 'nose', blendNose: 0.3, blendTail: 0.6 });
    else newTool('teardrop', { start: { pos: 14, from: 'tail' }, end: { pos: 1, from: 'tail' }, depth: 0.1875, width: r16(0.45 * W()), round: 'tail', blendNose: 0.6, blendTail: 0.3 });
  }));
  return box;
}
function renderDeck() {
  const P = state.params, box = deckUI.cards;
  if (!box) return;
  box.innerHTML = '';
  const opt = (o) => Object.entries(o).map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  for (const c of P.deck_contours || []) {
    const el = document.createElement('div');
    el.className = 'tcard dcard';
    const ch = c.type === 'channels';
    el.innerHTML = `<div class="trow top"><select class="type" aria-label="Kind">${opt(DECK_TYPES)}</select><button class="x" title="Remove" aria-label="Remove">×</button></div>
      <div class="trow where"><span>from</span><input class="cell p1" spellcheck="false" aria-label="Starts, inches"><span>″</span><select class="f1" aria-label="Measured from">${FROM_LONG}</select></div>
      <div class="trow where"><span>until</span><input class="cell p2" spellcheck="false" aria-label="Ends, inches"><span>″</span><select class="f2" aria-label="Measured from">${FROM_LONG}</select></div>
      <div class="trow where"><span>deepest</span><input class="cell p3" spellcheck="false" aria-label="Deepest at, inches"><span>″</span><select class="f3" aria-label="Measured from">${FROM_LONG}</select></div>
      <div class="trow blends">${BLEND_ROW}</div>
      <div class="trow nums">
        <label>${c.type === 'concave' ? 'rise' : 'deep'}<input class="cell n" data-k="depth" spellcheck="false"></label>
        <label title="${ch ? 'each channel, inches' : 'how far across it reaches (blank = follows the outline)'}">wide<input class="cell n" data-k="width" spellcheck="false" placeholder="${ch ? '3/4' : 'auto'}"></label>
        ${ch ? `<label>how many<select class="count">${opt({ 1: '1 a side', 2: '2 a side' })}</select></label>
        <label title="from the stringer to the (first) channel, inches">from stringer<input class="cell n" data-k="pos" spellcheck="false"></label>
        <label data-two title="between the two channels, inches">apart<input class="cell n" data-k="gap" spellcheck="false"></label>` : ''}
      </div>
      ${ch ? `<div class="trow blends"><label title="0 = a groove with two walls; 1 = the stringer side blends all the way out to the stringer">blend → stringer<input type="range" class="soft" min="0" max="1" step="0.05"></label></div>` : ''}
      <div class="help">${DECK_HELP[c.type]}</div>`;
    const q = (sel) => el.querySelector(sel);
    const paint = () => {
      const made = state.board?.params.deck_contours?.find((m) => m.id === c.id);
      q('.type').value = c.type;
      paintDeep(q, c, made, state.board?.params.length);
      q('.p1').value = fracIn(showPos(c.start)); q('.f1').value = fromKey(c.start);
      q('.p2').value = fracIn(showPos(c.end)); q('.f2').value = fromKey(c.end);
      for (const inp of el.querySelectorAll('.n')) { const v = c[inp.dataset.k]; if (document.activeElement !== inp) inp.value = Number.isFinite(v) && v > 0 ? fracIn(v, inp.dataset.k === 'depth' ? 32 : 16) : ''; }
      if (ch) {
        q('.count').value = String(c.count === 1 ? 1 : 2);
        el.querySelector('[data-two]').hidden = c.count === 1;
        const v = Number.isFinite(c.soft) ? c.soft : 0; q('.soft').value = v; q('.soft').style.setProperty('--pct', `${v * 100}%`);
      }
    };
    paint();
    for (const inp of el.querySelectorAll('input')) {
      inp.addEventListener('focus', () => inp.select?.());
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    }
    const posBox = (sel, end) => q(sel).addEventListener('change', () => { const v = parseVal(q(sel).value); if (Number.isFinite(v)) setPos(c[end], clip(Math.abs(v), 0, 240)); paint(); deckChanged(false); });
    posBox('.p1', 'start'); posBox('.p2', 'end');
    q('.f1').addEventListener('change', () => { setFrom(c.start, q('.f1').value); paint(); deckChanged(false); });
    q('.f2').addEventListener('change', () => { setFrom(c.end, q('.f2').value); paint(); deckChanged(false); });
    wireDeep(q, c, paint, () => deckChanged(false));
    const LIM = { depth: 0.75, width: 40, pos: 14, gap: 8 };
    for (const inp of el.querySelectorAll('.n')) inp.addEventListener('change', () => {
      const v = parseVal(inp.value), k = inp.dataset.k;
      if (inp.value.trim() === '' && k === 'width') delete c.width;
      else if (Number.isFinite(v)) c[k] = clip(Math.abs(v), 0, LIM[k]);
      paint(); deckChanged(false);
    });
    if (ch) {
      q('.count').addEventListener('change', () => { c.count = +q('.count').value; paint(); deckChanged(false); });
      q('.soft').addEventListener('input', () => { c.soft = +q('.soft').value; q('.soft').style.setProperty('--pct', `${c.soft * 100}%`); deckChanged(false); });
    }
    q('.type').addEventListener('change', () => {
      const t = q('.type').value, d = DECK_DEFAULTS[t];
      for (const k of ['count', 'pos', 'gap', 'soft', 'width']) delete c[k];
      Object.assign(c, { type: t, depth: d.depth }, t === 'channels' ? { count: d.count, pos: d.pos, gap: d.gap, width: d.width, soft: d.soft } : {});
      deckChanged(true);
    });
    q('.x').addEventListener('click', () => { dropFrom(P.deck_contours, c); deckChanged(true); });
    box.appendChild(el);
  }
}
/* Concave tools: hard-edged concaves (tear drop, straight edges, venturi), single or double,
   between two spots on the board. Each has a box here with its numbers; "Shape it" puts it
   on the Plan graph to drag its ends and edges. */
const TOOL_COL = '#7ec8ff', TOOL_COL2 = '#b7e0ff';
const toolsUI = {};
const rawTool = (id) => state.params.tools?.find((t) => t.id === id);
function toolsChanged(rebuild) { if (rebuild) renderTools(); saveLocal(); schedule(); }
function newTool(shape, deck = null) {
  const P = state.params, L = have('length'), W = have('width');
  const id = 1 + Math.max(0, ...(P.tools || []).map((t) => t.id || 0));
  const r16 = (v) => Math.round(v * 16) / 16;
  const chN = (P.tools || []).filter((q) => q.shape === 'channel' && (q.surface === 'deck') === !!deck).length;
  const t = shape === 'channel'
    ? { id, shape, kind: 'single', edge: 'hard', start: { pos: 22, from: 'tail' }, end: { pos: 0, from: 'tail' }, depth: 0.1875, gw: 0.75,
      outer: [[0, 2 * (2 + 1.5 * chN), 0, null, null], [1, 2 * (2.5 + 1.5 * chN), null, null, null]], blendNose: 0.3, blendTail: 0 }
    : shape === 'teardrop'
    ? { id, shape, kind: 'single', edge: 'hard', start: { pos: 1, from: 'nose' }, end: { pos: snap(L * 0.33, 1), from: 'nose' }, depth: 0.1875, width: r16(0.62 * W), round: 'nose' }
    : shape === 'straight'
      ? { id, shape, kind: 'double', edge: 'hard', start: { pos: 0, from: 'center' }, end: { pos: 0, from: 'tail' }, depth: 0.125, w1: r16(0.55 * W), w2: r16(0.45 * W), ridge: 2 }
      : { id, shape, kind: 'double', edge: 'rail', start: { pos: snap(L * 0.38, 1), from: 'tail' }, end: { pos: 0, from: 'tail' }, depth: 0.1875,
        outer: [[0, r16(0.5 * W)], [0.55, r16(0.4 * W)], [1, r16(0.62 * W)]], inner: [[0, 2.5], [1, 3.5]] };
  if (deck) Object.assign(t, { surface: 'deck', kind: 'single', edge: 'hard' }, deck);   // a deck tool: step deck or channel
  (P.tools ||= []).push(t);
  state.tool = id;
  if (!prefs.edit) { prefs.edit = true; savePrefs(); syncPanelTools(); }
  toolsChanged(true);
}
function buildToolsBox() {
  const box = document.createElement('div');
  box.className = 'tools-box';
  box.innerHTML = `<div class="bottom-head">Concave tools <small>hard edges</small></div>
    <div class="tool-cards"></div>
    <div class="bottom-actions"><button class="ghost" data-shape="teardrop" title="A nose concave for noseriding: round at the nose, tapering toward the tail">+ Tear drop</button><button class="ghost" data-shape="straight" title="Straight hard edges, parallel or converging">+ Straight edges</button><button class="ghost" data-shape="venturi" title="Curved hard edges you shape with points, like a Bonzer's double concaves">+ Venturi</button><button class="ghost" data-shape="channel" title="A channel each side of the stringer (up to 4 a side): shape its line on the Plan graph, angle it, curve it, run it off the rail">+ Channel</button></div>
    <div class="help">A tool lays a concave with hard edges over the bottom contours. Shape it on the Plan graph: drag the diamonds to move its ends and the dots to move its edges. A channel's dots are its line; run it past the outline to step the rail's hard edge.</div>`;
  toolsUI.cards = box.querySelector('.tool-cards');
  box.querySelectorAll('[data-shape]').forEach((b) => b.addEventListener('click', () => newTool(b.dataset.shape)));
  return box;
}
function renderTools() {
  const P = state.params;
  if (!toolsUI.cards) return;
  toolsUI.cards.innerHTML = '';
  if (deckUI.tools) deckUI.tools.innerHTML = '';
  for (const t of P.tools || []) {
    const onDeck = t.surface === 'deck', box = onDeck ? deckUI.tools : toolsUI.cards;
    if (!box) continue;
    const el = document.createElement('div');
    el.className = 'tcard' + (onDeck ? ' dtool' : '') + (state.tool === t.id ? ' on' : '');
    const opt = (o) => Object.entries(o).map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
    const ch = t.shape === 'channel';
    el.innerHTML = `<div class="trow top"><select class="shape" aria-label="Shape">${opt(onDeck ? DECK_SHAPES : TOOL_SHAPES)}</select><select class="kind" aria-label="Single or double">${opt({ single: 'Single', double: 'Double' })}</select><button class="x" title="Remove this concave" aria-label="Remove">×</button></div>
      <div class="trow where"><span>from</span><input class="cell p1" spellcheck="false" aria-label="Starts, inches"><span>″</span><select class="f1" aria-label="Measured from">${FROM_LONG}</select></div>
      <div class="trow where"><span>until</span><input class="cell p2" spellcheck="false" aria-label="Ends, inches"><span>″</span><select class="f2" aria-label="Measured from">${FROM_LONG}</select></div>
      <div class="trow nums">
        <label>deep<input class="cell n" data-k="depth" spellcheck="false"></label>
        <label data-for="teardrop">widest<input class="cell n" data-k="width" spellcheck="false"></label>
        <label data-for="teardrop">round end<select class="round">${opt({ nose: 'nose', tail: 'tail' })}</select></label>
        <label data-for="channel" title="how wide each channel is">wide<input class="cell n" data-k="gw" spellcheck="false"></label>
        <label data-for="channel" title="moves the whole channel line in or out (or drag its dots on the Plan graph)">from stringer<input class="cell shift" spellcheck="false"></label>
        <label data-for="straight">nose end<input class="cell n" data-k="w1" spellcheck="false"></label>
        <label data-for="straight">tail end<input class="cell n" data-k="w2" spellcheck="false"></label>
        <label data-for="ridge">ridge<input class="cell n" data-k="ridge" spellcheck="false"></label>
        <label data-for="double">edges<select class="edge">${opt({ hard: 'hard both sides', rail: 'hard on the rail side' })}</select></label>
      </div>
      ${ch ? `<div class="trow blends"><label title="0 = a groove with two walls; 1 = the stringer side blends all the way out to the stringer">blend → stringer<input type="range" class="soft" min="0" max="1" step="0.05"></label></div>` : ''}
      <div class="trow where bottomonly"><span>center</span><select class="center" aria-label="Center line" title="How deep the concave is along the stringer">${opt({ blend: 'blended: deepest spot + blends', flat: 'flat: straight from end to end', custom: 'custom: points on the Profile graph' })}</select></div>
      <div class="trow where blendonly"><span>deepest</span><input class="cell p3" spellcheck="false" aria-label="Deepest at, inches"><span>″</span><select class="f3" aria-label="Measured from">${FROM_LONG}</select></div>
      <div class="trow blends blendonly">${BLEND_ROW}</div>
      <div class="trow foot"><button class="ghost edit"></button><span class="angle"></span></div>`;
    const q = (sel) => el.querySelector(sel);
    const paint = () => {
      const made = state.board?.params.tools?.find((m) => m.id === t.id);      // as the board has it (worked-out values)
      q('.shape').value = t.shape; q('.kind').value = t.kind; q('.round').value = t.round || 'nose'; q('.edge').value = t.edge || 'hard';
      paintDeep(q, t, made, state.board?.params.length);
      q('.center').value = t.center || 'blend';
      for (const el2 of el.querySelectorAll('.blendonly')) el2.hidden = !onDeck && (t.center || 'blend') !== 'blend';
      for (const el2 of el.querySelectorAll('.bottomonly')) el2.hidden = onDeck || ch;
      q('.kind').hidden = onDeck || ch;
      if (ch) {
        const made2 = state.board?.params.tools?.find((m) => m.id === t.id);
        if (made2?.outer && document.activeElement !== q('.shift')) q('.shift').value = fracIn(made2.outer.Y[0]);
        if (q('.soft')) { const v = Number.isFinite(t.soft) ? t.soft : 0; q('.soft').value = v; q('.soft').style.setProperty('--pct', `${v * 100}%`); }
      }
      q('.p1').value = fracIn(showPos(t.start)); q('.f1').value = fromKey(t.start);
      q('.p2').value = fracIn(showPos(t.end)); q('.f2').value = fromKey(t.end);
      for (const inp of el.querySelectorAll('.n')) inp.value = Number.isFinite(t[inp.dataset.k]) ? fracIn(t[inp.dataset.k], inp.dataset.k === 'depth' ? 32 : 16) : '';
      if (t.shape !== 'straight' && !ch && made?.outer && document.activeElement !== q('[data-k="width"]')) q('[data-k="width"]').value = fracIn(2 * Math.max(...made.outer.Y));
      const dbl = t.kind === 'double';
      for (const lab of el.querySelectorAll('[data-for]')) {
        const f = lab.dataset.for;
        lab.hidden = f === 'double' ? !dbl || onDeck : f === 'ridge' ? !(dbl && t.shape === 'straight') || onDeck : f !== t.shape;
      }
      q('.edit').textContent = state.tool === t.id ? 'Done shaping' : 'Shape it on the Plan graph';
      let ang = '';
      if (t.shape === 'straight' && state.board) {
        const L = state.board.params.length, len = Math.abs(posToX(t.start, L) - posToX(t.end, L)) || 1;
        const a1 = posToX(t.start, L) >= posToX(t.end, L), w1 = a1 ? t.w1 : t.w2, w2 = a1 ? t.w2 : t.w1;
        const deg = (Math.atan(Math.abs(w1 - w2) / 2 / len) * 180) / Math.PI;
        ang = deg < 0.2 ? 'edges parallel' : `edges ${w1 > w2 ? 'converge' : 'spread'} ${deg.toFixed(1)}° each side toward the tail`;
      } else if (t.shape === 'venturi') ang = 'curved edges: shape them on the Plan graph';
      else if (ch) ang = 'its line: dots and arms on the Plan graph';
      q('.angle').textContent = ang;
    };
    paint();
    for (const inp of el.querySelectorAll('input')) {
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    }
    const posBox = (sel, end) => q(sel).addEventListener('change', () => { const v = parseVal(q(sel).value); if (Number.isFinite(v)) setPos(t[end], clip(Math.abs(v), 0, 240)); paint(); toolsChanged(false); });
    posBox('.p1', 'start'); posBox('.p2', 'end');
    q('.f1').addEventListener('change', () => { setFrom(t.start, q('.f1').value); paint(); toolsChanged(false); });
    q('.f2').addEventListener('change', () => { setFrom(t.end, q('.f2').value); paint(); toolsChanged(false); });
    for (const inp of el.querySelectorAll('.n')) inp.addEventListener('change', () => {
      const v = parseVal(inp.value), k = inp.dataset.k;
      const made = state.board?.params.tools?.find((m) => m.id === t.id);
      if (Number.isFinite(v) && k === 'width' && made?.outer) {              // the widest: scale the whole edge to it
        const now = 2 * Math.max(...made.outer.Y), f = now > 0 ? Math.abs(v) / now : 1;
        if (!Array.isArray(t.outer)) t.outer = made.outer.pts.map((pq) => [...pq]);
        for (const pq of t.outer) { pq[1] *= f; if (Number.isFinite(pq[3])) pq[3] *= f; if (Number.isFinite(pq[4])) pq[4] *= f; }
        t.width = Math.abs(v);
      } else if (Number.isFinite(v)) t[k] = clip(Math.abs(v), 0, k === 'depth' ? 0.75 : 40);
      paint(); toolsChanged(false);
    });
    wireDeep(q, t, paint, () => toolsChanged(false));
    if (ch) {
      q('.shift').addEventListener('change', () => {               // move the whole line in or out so its nose end sits here
        const v = parseVal(q('.shift').value), made2 = state.board?.params.tools?.find((m) => m.id === t.id);
        if (Number.isFinite(v) && made2?.outer) {
          if (!Array.isArray(t.outer)) t.outer = made2.outer.pts.map((pq) => [...pq]);
          const d = 2 * (Math.abs(v) - made2.outer.Y[0]);
          for (const pq of t.outer) pq[1] = Math.max(0.2, pq[1] + d);
        }
        paint(); toolsChanged(false);
      });
      q('.soft')?.addEventListener('input', () => { t.soft = +q('.soft').value; q('.soft').style.setProperty('--pct', `${t.soft * 100}%`); toolsChanged(false); });
    }
    q('.round').addEventListener('change', () => { t.round = q('.round').value; delete t.outer; paint(); toolsChanged(false); });   // the tear drop starts again, round at that end
    q('.shape').addEventListener('change', () => {               // a new shape starts from that shape's own defaults, at the same spot
      const keep = { id: t.id, kind: t.kind, start: t.start, end: t.end, depth: t.depth, edge: t.edge, surface: t.surface };
      const W = have('width'), r16 = (v) => Math.round(v * 16) / 16, sh = q('.shape').value;
      for (const k of Object.keys(t)) delete t[k];
      Object.assign(t, keep, { shape: sh }, sh === 'channel' ? { kind: 'single', gw: 0.75, outer: [[0, 4, 0, null, null], [1, 5, null, null, null]] } : sh === 'teardrop' ? { width: r16(0.62 * W), round: 'nose' } : sh === 'straight' ? { w1: r16(0.55 * W), w2: r16(0.45 * W), ridge: 2 }
        : { outer: [[0, r16(0.5 * W)], [0.55, r16(0.4 * W)], [1, r16(0.62 * W)]], inner: [[0, 2.5], [1, 3.5]] });
      state.toolPt = null;
      paint(); toolsChanged(false);
    });
    q('.kind').addEventListener('change', () => { t.kind = q('.kind').value; paint(); toolsChanged(false); });
    q('.center').addEventListener('change', () => {
      const c = q('.center').value, k = state.board?.params.tools.findIndex((m) => m.id === t.id);
      if (c === 'custom' && !(Array.isArray(t.cpts) && t.cpts.length >= 2) && k >= 0) {      // start from the line it has now
        const cl = toolCenterLine(state.board, k, 4);
        t.cpts = cl.pts.map((pt) => [+((cl.tool.x1 - pt.x) / cl.tool.len).toFixed(4), +pt.depth.toFixed(4)]);
      }
      t.center = c;
      if (c === 'custom') { state.tool = t.id; if (!prefs.edit) { prefs.edit = true; savePrefs(); syncPanelTools(); } }
      paint(); toolsChanged(true);
    });
    q('.round').addEventListener('change', () => {                // a fresh tear drop turned the other way, the same width
      const made = state.board?.params.tools?.find((m) => m.id === t.id);
      if (made?.outer) t.width = 2 * Math.max(...made.outer.Y);
      t.round = q('.round').value; delete t.outer; delete t.inner; delete t.deep; state.toolPt = null;
      toolsChanged(false);
    });
    q('.edge').addEventListener('change', () => { t.edge = q('.edge').value; toolsChanged(false); });
    q('.x').addEventListener('click', () => { dropFrom(P.tools, t); if (state.tool === t.id) state.tool = null; toolsChanged(true); });
    q('.edit').addEventListener('click', () => {
      state.tool = state.tool === t.id ? null : t.id;
      if (state.tool && !prefs.edit) { prefs.edit = true; savePrefs(); syncPanelTools(); }
      renderTools(); drawPanels();
    });
    el._paint = paint;
    box.appendChild(el);
  }
}
/** Keep the boxes' numbers current while shapes are dragged on the graph (without rebuilding them). */
function syncTools() { toolsUI.cards?.querySelectorAll('.tcard').forEach((c) => { if (!c.contains(document.activeElement)) c._paint?.(); }); }

/** The concave tools on the Plan graph (seen through the board from above). The one being shaped gets handles. */
function drawTools(v, ctx, data) {
  const P = state.params, tools = data.params.tools || [], L = data.params.length, W = data.params.width;
  let editing = null;
  for (let k = 0; k < tools.length; k++) {
    const o = toolOutline(data, k); if (!o) continue;
    const sel = state.tool !== null && o.tool.id === state.tool, pts = o.pts.filter((q) => q.e > 0.05);
    if (!pts.length) continue;
    ctx.save();
    const deckT = o.tool.surface === 'deck';                // deck tools in sand, bottom tools in blue
    ctx.strokeStyle = deckT ? '#e4bf86' : TOOL_COL; ctx.lineWidth = sel ? 1.6 : 1; ctx.globalAlpha = state.tool !== null && !sel ? 0.4 : 0.9;
    if (!sel) ctx.setLineDash([4, 3]);
    const fill = deckT ? 'rgba(228,191,134,0.10)' : 'rgba(126,200,255,0.10)', xs = [...pts.map((q) => q.x), ...[...pts].reverse().map((q) => q.x)];
    if (o.tool.shape === 'channel') {                      // a channel: its groove each side (a band gw wide), its line dashed down the middle
      const hw = o.tool.gw / 2;
      for (const sgn of [1, -1]) {
        v.path(ctx, xs, [...pts.map((q) => sgn * (q.e + hw)), ...[...pts].reverse().map((q) => sgn * Math.max(q.e - hw, 0))], true);
        ctx.fillStyle = fill.replace('0.10', '0.28'); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
      if (sel) editing = o;
      continue;
    }
    for (const sgn of [1, -1]) {
      v.path(ctx, pts.map((q) => q.x), pts.map((q) => sgn * q.e)); ctx.stroke();
      if (o.tool.kind === 'double') { v.path(ctx, pts.map((q) => q.x), pts.map((q) => sgn * q.r)); ctx.stroke(); }
    }
    v.path(ctx, xs, [...pts.map((q) => q.e), ...[...pts].reverse().map((q) => (o.tool.kind === 'double' ? q.r : -q.e))], true);
    ctx.fillStyle = fill; ctx.fill();
    if (o.tool.kind === 'double') { v.path(ctx, xs, [...pts.map((q) => -q.e), ...[...pts].reverse().map((q) => -q.r)], true); ctx.fill(); }
    ctx.restore();
    if (sel) editing = o;
  }
  if (!editing || !prefs.edit) return false;
  const tool = editing.tool, raw = rawTool(tool.id);
  if (!raw) return false;
  const frontIsStart = posToX(raw.start, L) >= posToX(raw.end, L);
  const setX = (end, wx) => { const x = clip(snap(wx, 0.25), -24, L + 24), r = raw[end]; r.pos = r.from === 'nose' ? L - x : r.from === 'center' ? x - L / 2 : x; };
  const H = [];                                          // this tool's handles
  const pt = (h) => { v.point(ctx, { ...h, tool: true }); };
  pt({ x: tool.x1, y: 0, kind: 'slice', color: TOOL_COL, drag: (wx) => setX(frontIsStart ? 'start' : 'end', wx) });
  pt({ x: tool.x0, y: 0, kind: 'slice', color: TOOL_COL, drag: (wx) => setX(frontIsStart ? 'end' : 'start', wx) });
  const yOf = (wy) => Math.abs(wy);
  // the deepest spot: a small triangle on the stringer, dragged along the board
  pt({ x: tool.xd, y: 0, kind: 'scrub', color: COLORS.sand, drag: (wx) => {
    const x = clip(snap(wx, 0.25), tool.x0, tool.x1);
    raw.deep = x > L / 2 ? { pos: L - x, from: 'nose' } : { pos: x, from: 'tail' };
  } });
  if (tool.shape === 'straight') {
    const [kf, kb] = frontIsStart ? ['w1', 'w2'] : ['w2', 'w1'];
    pt({ x: tool.x1, y: tool[frontIsStart ? 'w1' : 'w2'] / 2, kind: 'anchor', color: TOOL_COL, drag: (wx, wy) => { raw[kf] = clip(2 * yOf(wy), 0.5, 2 * W); } });
    pt({ x: tool.x0, y: tool[frontIsStart ? 'w2' : 'w1'] / 2, kind: 'anchor', color: TOOL_COL, drag: (wx, wy) => { raw[kb] = clip(2 * yOf(wy), 0.5, 2 * W); } });
    if (tool.kind === 'double') pt({ x: (tool.x0 + tool.x1) / 2, y: tool.ridge / 2, kind: 'anchor', color: TOOL_COL2, drag: (wx, wy) => { raw.ridge = clip(2 * yOf(wy), 0, W); } });
  } else {
    // tear drop and venturi: points along each edge, with arms like the outline's. A point is
    // [t, width, angle, left arm, right arm]; t runs 0 at the nose end to 1 at the tail end.
    const edges = [['outer', TOOL_COL, tool.outer]];
    if (tool.kind === 'double' && (tool.inner || tool.shape === 'venturi')) edges.push(['inner', TOOL_COL2, tool.inner]);
    else if (tool.kind === 'double' && tool.shape === 'teardrop')
      v.text(ctx, 'the ridge of a double tear drop follows its edge', v.X((tool.x0 + tool.x1) / 2), v.Y(0) + 14, TOOL_COL2);
    const len = tool.len, X = (q) => tool.x1 - q[0] * len;
    for (const [key, col, tab] of edges) {
      if (!tab) continue;
      if (!Array.isArray(raw[key]) || raw[key].some((q) => q.length < 2)) raw[key] = tab.pts.map((q) => [...q]);
      const arr = raw[key].sort((a, b) => a[0] - b[0]);
      arr.forEach((a, i) => {
        const end = i === 0 || i === arr.length - 1, lo = i > 0 ? arr[i - 1][0] + 0.02 : 0, hi = i < arr.length - 1 ? arr[i + 1][0] - 0.02 : 1;
        pt({ x: X(a), y: a[1] / 2, kind: 'anchor', color: col, on: state.toolPt === a, select: () => { state.toolPt = a; },
          drag: (wx, wy) => { if (!end) a[0] = clip((tool.x1 - wx) / len, lo, hi); a[1] = clip(2 * yOf(wy), 0, 2 * W); },
          remove: end || arr.length <= 2 ? null : () => dropFrom(arr, a) });
        if (state.toolPt !== a) return;
        // its arms: one direction (so the edge stays smooth), each side its own length
        const tabPt = tab.pts.find((q) => Math.abs(q[0] - a[0]) < 1e-6) || a;
        const gapL = i > 0 ? (a[0] - arr[i - 1][0]) * len : 0, gapR = i < arr.length - 1 ? (arr[i + 1][0] - a[0]) * len : 0;
        const ang = Number.isFinite(a[2]) ? a[2] : (() => {           // automatic: along the curve there
          const k = tab.X.findIndex((xx) => xx >= a[0] * len), j = clip(k, 1, tab.X.length - 1);
          return Math.atan2(tab.Y[j] - tab.Y[j - 1], Math.max(tab.X[j] - tab.X[j - 1], 1e-6)) * 180 / Math.PI;
        })();
        const th = (ang * Math.PI) / 180, px = X(a), py = a[1] / 2;
        for (const side of [-1, 1]) {
          const gap = side < 0 ? gapL : gapR;
          if (!(gap > 0)) continue;
          const len0 = Number.isFinite(a[side < 0 ? 3 : 4]) ? a[side < 0 ? 3 : 4] : gap / 3;
          const ex = px - side * len0 * Math.cos(th), ey = py + side * len0 * Math.sin(th);
          v.point(ctx, { x: ex, y: ey, kind: 'arm', color: col, ax: px, ay: py, tool: true,
            drag: (wx, wy) => {
              const dX = -(wx - px) * side, dY = (yOf(wy) - py) * side;          // back along the tool's own direction
              if (Math.hypot(dX, dY) < 0.05) return;
              while (a.length < 5) a.push(null);
              a[2] = clip(Math.atan2(dY, Math.max(dX, 0)) * 180 / Math.PI, -90, 90);
              a[side < 0 ? 3 : 4] = clip(Math.hypot(wx - px, yOf(wy) - py), 0.05, 0.98 * gap);
            },
            remove: () => { a.length = 2; } });
        }
        void tabPt;
      });
      const ys = editing.pts.map((q) => (key === 'outer' ? q.e : q.r)), xs2 = editing.pts.map((q) => q.x);
      H.push({
        dist: (wx, wy) => { let best = Infinity; for (let i = 0; i < xs2.length; i++) best = Math.min(best, Math.hypot(v.X(xs2[i]) - v.X(wx), v.Y(ys[i]) - v.Y(Math.abs(wy)))); return best; },
        add: (wx, wy) => {
          const a = [clip((tool.x1 - wx) / len, 0.02, 0.98), clip(2 * yOf(wy), 0, 2 * W)];
          arr.push(a); state.toolPt = a;
          return { fn: (x, y) => { a[0] = clip((tool.x1 - x) / len, 0.02, 0.98); a[1] = clip(2 * yOf(y), 0, 2 * W); }, undo: () => dropFrom(arr, a) };
        },
      });
    }
  }
  v.handles = v.handles.filter((h) => h.tool);           // while a tool is being shaped, only its own handles answer
  v.curves = H;
  return true;
}

/** Concave tools on the Profile graph: each one's center line (the stringer, lifted by the concave).
 *  A custom one being shaped gets points: drag them up or down (deeper or shallower) and along;
 *  the line runs straight between points, so each point is a kink. Returns true while shaping it. */
function drawToolCenters(v, ctx, data) {
  const tools = data.params.tools || [];
  let shaping = null;
  for (let k = 0; k < tools.length; k++) {
    if (tools[k].surface === 'deck') continue;              // deck tools have no center line on the rocker
    const cl = toolCenterLine(data, k); if (!cl || !cl.pts.length) continue;
    const sel = state.tool !== null && cl.tool.id === state.tool;
    ctx.save(); ctx.strokeStyle = TOOL_COL; ctx.lineWidth = sel ? 1.6 : 1; ctx.globalAlpha = sel ? 1 : 0.6;
    if (!sel) ctx.setLineDash([4, 3]);
    v.path(ctx, cl.pts.map((q) => q.x), cl.pts.map((q) => q.zb + q.depth)); ctx.stroke(); ctx.restore();
    if (sel && cl.tool.center === 'custom' && prefs.edit) shaping = cl;
  }
  if (!shaping) return false;
  const tool = shaping.tool, raw = rawTool(tool.id), pr = data._profiles;
  if (!raw) return false;
  const zbAt = (xq) => lerpAt(pr.x, pr.zb, xq), X = (t) => tool.x1 - t * tool.len;
  if (!Array.isArray(raw.cpts) || raw.cpts.length < 2) raw.cpts = tool.cpts.map((q) => [...q]);
  const arr = raw.cpts.sort((a, b) => a[0] - b[0]);
  arr.forEach((a, i) => {
    const lo = i > 0 ? arr[i - 1][0] + 0.01 : 0, hi = i < arr.length - 1 ? arr[i + 1][0] - 0.01 : 1, end = i === 0 || i === arr.length - 1;
    const x = clip(X(a[0]), 0, data.params.length);
    v.point(ctx, { x, y: zbAt(x) + a[1], kind: 'anchor', color: TOOL_COL, tool: true,
      drag: (wx, wy) => { if (!end) a[0] = clip((tool.x1 - wx) / tool.len, lo, hi); const xx = clip(X(a[0]), 0, data.params.length); a[1] = clip(+(wy - zbAt(xx)).toFixed(4), 0, 0.75); },
      remove: end || arr.length <= 2 ? null : () => dropFrom(arr, a) });
    // its arms: the line's slope through the point (drag to smooth the blend)
    const m = customSlopes(arr)[i], du = 0.06 * Math.min((hi - lo) || 0.1, 0.3) / 0.1 * 0.1 + 0.03;
    for (const sd of [-1, 1]) {
      if ((sd < 0 && i === 0) || (sd > 0 && i === arr.length - 1)) continue;
      const uq = a[0] + sd * du, xa = clip(X(uq), 0, data.params.length);
      v.point(ctx, { x: xa, y: zbAt(x) + a[1] + sd * m * du, kind: 'arm', color: 'rgba(126,200,255,.7)', ax: x, ay: zbAt(x) + a[1], tool: true,
        drag: (wx, wy) => { const uu = (tool.x1 - wx) / tool.len - a[0]; if (Math.abs(uu) > 1e-4) a[2] = +((wy - zbAt(x) - a[1]) / uu).toFixed(4); } });
    }
  });
  const cx = shaping.pts.map((q) => q.x), cy = shaping.pts.map((q) => q.zb + q.depth);
  v.handles = v.handles.filter((h) => h.tool);           // only this line's points answer while shaping it
  v.curves = [{
    dist: (wx, wy) => { let best = Infinity; for (let i = 0; i < cx.length; i++) best = Math.min(best, Math.hypot(v.X(cx[i]) - v.X(wx), v.Y(cy[i]) - v.Y(wy))); return best; },
    add: (wx, wy) => {
      const a = [clip((tool.x1 - wx) / tool.len, 0.01, 0.99), clip(wy - zbAt(wx), 0, 0.75)];
      arr.push(a);
      return { fn: (x2, y2) => { a[0] = clip((tool.x1 - x2) / tool.len, 0.01, 0.99); a[1] = clip(y2 - zbAt(clip(x2, 0, data.params.length)), 0, 0.75); }, undo: () => dropFrom(arr, a) };
    },
  }];
  v.text(ctx, 'concave center line: drag points up (deeper) or down, their arms to smooth the blend · click the line to add a point', v.X(data.params.length / 2), v.Y(Math.max(...cy)) - 18, TOOL_COL);
  return true;
}
/* Sliders for the cross section picked in the Sections graph. They show that section's own
   deck dome, rails and bottom; moving one changes the board there and blends out toward
   the neighbouring sections and the tips. The board-wide Rails and Bottom sliders still
   set the starting point for every section. */
const SECTION_SLIDERS = [
  ['deck_dome', 'Deck dome', 0, 1, 0.01, 'frac', '0 = flat deck, 1 = strongly domed'],
  ['rail_fullness', 'Rail fullness', 0, 1, 0.01, 'frac', 'how much foam the rail carries'],
  ['rail_apex_in', 'Rail apex height', 0.125, 2, 0.0625, 'in', 'up from the flat bottom line'],
  ['rail_tuck_in', 'Rail tuck', 0, 4, 0.0625, 'in', 'inches in from the apex to the flat bottom (or drag the edge point)'],
  ['edge', 'Edge', 0, 1, 0.01, 'frac', '0 = soft (meets the bottom smoothly), 1 = hard corner'],
  ['concave', 'Single concave', -0.5, 0.5, 0.01, 'in', 'below zero = roll (convex)'],
  ['double', 'Double concave', 0, 0.5, 0.01, 'in', ''],
  ['vee', 'Vee', 0, 0.5, 0.01, 'in', ''],
];
const sectionUI = { rows: {} };
const rawSlice = () => state.params.slices.find((q) => q.id === state.sel);

function sliderRow(label, min, max, step, unit, help, onInput) {
  const el = document.createElement('div');
  el.className = 'field';
  el.innerHTML = `<div class="row"><label>${label}</label><input class="val" type="text" spellcheck="false"></div>
    <input type="range" min="${min}" max="${max}" step="${step}">${help ? `<div class="help">${help}</div>` : ''}`;
  const r = el.querySelector('input[type=range]'), t = el.querySelector('.val');
  const set = (v) => { r.value = v; t.value = fmt(v, unit); r.style.setProperty('--pct', `${((v - r.min) / (r.max - r.min)) * 100}%`); };
  const fire = (v) => { v = Math.min(Math.max(v, +r.min), +r.max); set(v); onInput(v); saveLocal(); schedule(); };
  r.addEventListener('input', () => fire(parseFloat(r.value)));
  t.addEventListener('focus', () => t.select());
  t.addEventListener('change', () => { const v = parseVal(t.value); if (Number.isFinite(v)) fire(v); else set(parseFloat(r.value)); });
  t.addEventListener('keydown', (e) => { if (e.key === 'Enter') t.blur(); });
  return { el, set, range: r };
}

function buildSectionGroup() {
  const det = document.createElement('details');
  det.className = 'group section-group';
  det.id = 'section-group';
  det.hidden = true;
  det.open = true;
  det.innerHTML = `<summary>Cross section</summary><div class="fields"><div class="help" id="sec-title"></div></div>`;
  const body = det.querySelector('.fields');
  const done = document.createElement('button');
  done.className = 'primary';
  done.textContent = 'Done with this section';
  done.addEventListener('click', () => exitSection());
  body.appendChild(done);
  sectionUI.pos = sliderRow('Position from tail', 2, 70, 0.25, 'in', 'or click along the mini map in the expanded Sections graph', (v) => { const s = rawSlice(); if (s) s.x = v; });
  body.appendChild(sectionUI.pos.el);
  for (const [key, label, min, max, step, unit, help] of SECTION_SLIDERS) {
    const row = sliderRow(label, min, max, step, unit, help, (v) => {
      const s = rawSlice(); if (!s) return;
      s.adj[key] = v - sectionBase(state.board.params, s.x)[key];      // stored as a change from the board-wide value
    });
    sectionUI.rows[key] = row;
    body.appendChild(row.el);
  }
  const reset = document.createElement('button');
  reset.className = 'ghost';
  reset.textContent = 'Reset this section to the board settings';
  reset.addEventListener('click', () => { const s = rawSlice(); if (s) { s.adj = {}; saveLocal(); schedule(); } });
  body.appendChild(reset);
  sectionUI.el = det;
  return det;
}

function refreshSectionGroup(data) {
  const k = sliceIndex(data), det = sectionUI.el;
  det.hidden = k < 0;
  if (k < 0) { sectionUI.shown = null; return; }
  const s = sliceInfo(data, k), L = data.params.length;
  $('#sec-title').textContent = `${s.x > L / 2 ? `${fracIn(L - s.x)}″ from the nose` : `${fracIn(s.x)}″ from the tail`}: ${fracIn(2 * s.h)}″ wide, ${fracIn(s.t)}″ thick. Settings you change here (marked orange) lead: the board runs smoothly through them to your other edited sections and eases out toward the tips. The rest follow.`;
  sectionUI.pos.range.max = L - 2;
  sectionUI.pos.set(s.x);
  for (const [key, , min, max] of SECTION_SLIDERS) {
    sectionUI.rows[key].set(Math.min(Math.max(s.base[key] + s.adj[key], min), max));
    sectionUI.rows[key].el.classList.toggle('pinned', s.set.includes(key));   // set here (leads); the rest follow the sections around it
  }
  if (sectionUI.shown !== s.id) { sectionUI.shown = s.id; det.open = true; det.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}

/** Wire a text box to a parameter. Blank means "work it out for me" where that is allowed. */
function bindCell(inp, key, step) {
  const nullable = NULLABLE.includes(key);
  const set = (v) => { inp.value = v === null || v === undefined ? '' : fracIn(v); };
  const commit = (v) => { set(v); setParam(key, v, 'cell'); };
  const current = () => state.params[key] ?? state.board?.params[key];
  inp.addEventListener('focus', () => inp.select());
  inp.addEventListener('change', () => {
    const raw = inp.value.trim().toLowerCase();
    if (raw === '' || raw === 'auto') {
      if (nullable) commit(null);
      else { set(state.params[key]); toast('That measurement is needed to build the board.'); }
      return;
    }
    const v = parseVal(raw);
    if (Number.isFinite(v)) commit(v); else set(state.params[key]);
  });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') inp.blur();
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      commit(+(current() + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 8 : 1)).toFixed(5));
    }
  });
  state.cellEls[key] = { set, auto: (resolved) => { inp.placeholder = nullable ? `~${fracIn(resolved)}` : ''; } };
}

function makeField(f) {
  const el = document.createElement('div');
  el.className = 'field';
  const type = f.type || 'range';

  if (type === 'bool') {
    el.innerHTML = `<label class="toggle"><input type="checkbox"><span>${f.label}</span></label>`;
    const cb = el.querySelector('input');
    cb.addEventListener('change', () => setParam(f.key, cb.checked, 'field'));
    state.fieldEls[f.key] = { f, el, set: (v) => (cb.checked = !!v) };
  } else if (type === 'select') {
    el.innerHTML = `<div class="row"><label>${f.label}</label></div>
      <select>${f.options.map((o) => `<option value="${o.value}">${o.label}</option>`).join('')}</select>`;
    const sel = el.querySelector('select');
    sel.addEventListener('change', () => setParam(f.key, sel.value, 'field'));
    state.fieldEls[f.key] = { f, el, set: (v) => (sel.value = v) };
  } else {
    el.innerHTML = `<div class="row"><label>${f.label}</label><input class="val" type="text" spellcheck="false"></div>
      <input type="range" min="${f.min}" max="${f.max}" step="${f.step}">
      ${f.help ? `<div class="help">${f.help}</div>` : ''}<div class="note" hidden></div>`;
    const r = el.querySelector('input[type=range]');
    const t = el.querySelector('.val');
    const paint = (v) => r.style.setProperty('--pct', `${((v - f.min) / (f.max - f.min)) * 100}%`);
    const nullable = NULLABLE.includes(f.key);
    const current = () => state.params[f.key] ?? state.board?.params[f.key];
    const set = (v) => {
      el.classList.toggle('is-auto', v === null || v === undefined);
      if (v === null || v === undefined) { t.value = 'auto'; return; }
      r.value = v; t.value = fmt(v, f.unit); paint(v);
    };
    const auto = (resolved) => { if (state.params[f.key] === null) { r.value = resolved; paint(resolved); t.title = `worked out: ${fmt(resolved, f.unit)}`; } else t.title = ''; };
    r.addEventListener('input', () => { const v = parseFloat(r.value); set(v); setParam(f.key, v, 'slider'); });
    t.addEventListener('focus', () => t.select());
    t.addEventListener('change', () => {
      const raw = t.value.trim().toLowerCase();
      if (nullable && (raw === '' || raw === 'auto')) { set(null); setParam(f.key, null, 'field'); return; }
      const v = parseVal(raw);
      if (Number.isFinite(v)) { set(v); setParam(f.key, v, 'field'); } else set(state.params[f.key]);
    });
    t.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') t.blur();
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const v = +(current() + (e.key === 'ArrowUp' ? 1 : -1) * f.step * (e.shiftKey ? 8 : 1)).toFixed(5);
        set(v); setParam(f.key, v, 'field');
      }
    });
    state.fieldEls[f.key] = { f, el, set, auto, note: el.querySelector('.note') };
  }
  return el;
}

const isShown = (f) => !f.show_if || Object.entries(f.show_if).every(([k, cond]) =>
  Array.isArray(cond) ? cond.includes(state.params[k]) : state.params[k] === cond);

function updateVisibility() {
  for (const { f, el } of Object.values(state.fieldEls)) el.classList.toggle('hidden', !isShown(f));
  for (const k of ['concave_depth', 'vee_depth']) state.fieldEls[k]?.el.classList.toggle('hidden', !!state.params.bottom?.length);   // contour stations take over
  // table cells whose value is set by the nose / tail type show that type instead of a number
  for (const m of state.mirrors) {
    const editable = !!m.key && isShown(state.fieldEls[m.key].f);
    if (m.inp) m.inp.hidden = !editable;
    m.span.hidden = editable;
    m.span.textContent = String(state.params[m.mirror]).replace(/_/g, ' ');
  }
}

// Dragging a slider keeps a curve's shape: the 12" station follows the end it belongs to.
// Typing a number (in the table or next to a slider) is literal and moves nothing else.
// A blank 12" value follows on its own, so only explicit ones are moved.
const have = (k) => state.params[k] ?? state.board?.params[k];
const foil12 = (side, T0, e0, T1, e1) => {
  const k = `${side}_thickness_12`, v = state.params[k];
  return v !== null && T0 - e0 > 1e-6 ? { [k]: e1 + ((v - e0) / (T0 - e0)) * (T1 - e1) } : {};
};
const rocker12 = (side, o, n) => {
  const k = `${side}_rocker_12`, v = state.params[k];
  return v === null ? {} : { [k]: o > 1e-6 ? (v * n) / o : 0.42 * n };
};
const LINKS = {
  nose_rocker: (o, n) => rocker12('nose', o, n),
  tail_rocker: (o, n) => rocker12('tail', o, n),
  thickness: (o, n) => ({ ...foil12('nose', o, have('nose_thickness'), n, have('nose_thickness')), ...foil12('tail', o, have('tail_thickness'), n, have('tail_thickness')) }),
  nose_thickness: (o, n) => foil12('nose', have('thickness'), o, have('thickness'), n),
  tail_thickness: (o, n) => foil12('tail', have('thickness'), o, have('thickness'), n),
};

function showValue(key, v, except) {
  if (except !== 'cell') state.cellEls[key]?.set(v);
  if (except !== 'field') state.fieldEls[key]?.set(v);
}

function setParam(key, v, src) {
  if (((state.params.outline_pts && PTS_KEYS.includes(key)) || (state.params.rocker_pts && PROFILE_KEYS.includes(key))) && Number.isFinite(v) && Number.isFinite(state.params[key])) {
    ptsSetMeasure(state.params, key, v);                // control points: the typed measurement moves the points
    state.params[key] = v; showValue(key, v, src === 'slider' ? 'field' : src);
    saveLocal(); schedule(); return;
  }
  const linked = src === 'slider' && LINKS[key] && state.board ? LINKS[key](have(key), v) : {};
  state.params[key] = v;
  showValue(key, v, src === 'slider' ? 'field' : src);
  for (const [k, lv] of Object.entries(linked)) { state.params[k] = lv; showValue(k, lv); }
  if (key === 'lock_volume' && v && state.board) {   // start the lock from the current volume
    state.params.target_volume = +state.board.stats.volume_l.toFixed(1);
    state.fieldEls.target_volume.set(state.params.target_volume);
  }
  // a new nose or tail (or its cut): the outline's control points are drawn again from the measurements with it
  if (key === 'wing_depth' && Array.isArray(state.params.wing_list)) for (const o of state.params.wing_list) if (o) { delete o.d; }   // the slider sets every wing
  if (key === 'wings' && v && state.params.wing_list?.length === 0) state.params.wing_list = [];
  if (state.params.outline_pts && OUTLINE_TYPE_KEYS.includes(key)) { refitEnd(state.params, key === 'nose_type' ? 'nose' : 'tail'); state.pt = null; }
  updateVisibility();
  saveLocal();
  schedule();
}
/** A new nose or tail: only that end of the outline is drawn again (its last 12"), from the measurements with the new
 *  shape; the 12" point and everything past it stay as they were (the widths, the wide point, the points you set). */
function refitEnd(P, end) {
  try {
    const old = P.outline_pts, L = P.length, q = { ...P, outline_pts: null, wings: false }, b = buildBoard(q), pr = b._profiles, p = b.params;
    const nose = end === 'nose', xa = nose ? L - 12 : 0, xb = nose ? L : 12, X = [], H = [];
    const pointed = nose && NOSE_TYPES[p.nose_type] < 1.9;      // leave out the small round on a pointed nose's very point
    for (let i = 0; i < pr.x.length; i++) if (pr.x[i] >= xa - 1e-9 && pr.x[i] <= xb + 1e-9 && !(pointed && pr.x[i] > L - 0.3 && i < pr.x.length - 1)) { X.push(pr.x[i]); H.push(pr.h[i]); }
    // just the tip and the 12" point (a diamond tail's corner too): more can be added by clicking the line
    const cn = !nose && p.tail_type === 'diamond' ? [p.diamond_depth] : [];
    const fit = fitPts(X, H, L, { corners: cn, tol: Infinity, max: 2 + cn.length });
    // a point right at 12" (split in, so the outline doesn't change) to join the new end onto
    const x12 = nose ? L - 12 : 12;
    let k12 = old.find((o) => Math.abs(o.x - x12) < 0.05);
    if (!k12) {
      let i = 0; while (i < old.length - 2 && old[i + 1].x < x12) i++;
      const a = old[i], b2 = old[i + 1], P0 = [a.x, a.y], P1 = armEnd(a, 1), P2 = armEnd(b2, -1), P3 = [b2.x, b2.y];
      const Xt = (t) => { const u = 1 - t; return u * u * u * P0[0] + 3 * u * u * t * P1[0] + 3 * u * t * t * P2[0] + t * t * t * P3[0]; };
      let lo = 0, hi = 1; for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (Xt(m) < x12) lo = m; else hi = m; }
      const t = (lo + hi) / 2, mix = (p1, q1) => [p1[0] + t * (q1[0] - p1[0]), p1[1] + t * (q1[1] - p1[1])];
      const A = mix(P0, P1), B = mix(P1, P2), C = mix(P2, P3), D2 = mix(A, B), E = mix(B, C), F = mix(D2, E);
      a.lR = Math.hypot(A[0] - P0[0], A[1] - P0[1]); b2.lL = Math.hypot(P3[0] - C[0], P3[1] - C[1]);
      const ang = Math.atan2(E[1] - D2[1], E[0] - D2[0]);
      k12 = { x: F[0], y: F[1], aL: ang, lL: Math.hypot(F[0] - D2[0], F[1] - D2[1]), aR: ang, lR: Math.hypot(E[0] - F[0], E[1] - F[1]), c: false, m: nose ? 'n12' : 't12' };
      old.splice(i + 1, 0, k12);
    }
    // the new end meets the 12" point along its arm: the end's own point there is replaced by the old one
    const keep = old.filter((o) => (nose ? o.x <= k12.x : o.x >= k12.x));
    const ends = fit.filter((o) => (nose ? o.x > k12.x + 0.25 : o.x < k12.x - 0.25));
    const j = nose ? fit[0] : fit[fit.length - 1];
    if (nose) k12.lR = j.lR; else k12.lL = j.lL;
    P.outline_pts = nose ? [...keep, ...ends] : [...ends, ...keep];
  } catch (e) { console.error(e); }
}
// (not swallow_round: it only thins the swallow's tips, so it must leave the outline alone)
const OUTLINE_TYPE_KEYS = ['nose_type', 'tail_type', 'swallow_depth', 'swallow_tip', 'swallow_width', 'diamond_depth'];

/** Load a whole design (preset, file, saved copy, undo step). Tidies older files as it goes. */
function applyParams(p, keepSel = null) {
  state.params = structuredClone({ ...state.schema.defaults, ...p });
  const P = state.params, a = P.anchors && typeof P.anchors === 'object' ? P.anchors : {};
  railTuckFromOld(P);                                    // designs from before rail tucks (Rail edge 0..1) get tucks in inches
  if (P.curve_v !== 2) armsToAuto(P);
  deckFlatFromOld(P);                                    // the flat deck corner, once a fraction across, is now inches in from the rail
  if (!Number.isFinite(P.nose_beak_pos)) P.nose_beak_pos = 2;
  // the old single concave / tail vee sliders are gone: their shape becomes two bottom contours you can edit
  // (they only shaped the bottom when there were no contours, so with contours they are simply dropped)
  if (!(Array.isArray(P.bottom) && P.bottom.length) && (P.concave_depth > 0 || P.vee_depth > 0)) {
    const L = P.length || 72, r = (v) => Math.round(v * 4) / 4;
    P.bottom = [];
    if (P.concave_depth > 0) P.bottom.push({ pos: 0, from: 'tail', type: 'concave', to: { pos: r(0.2 * L), from: 'nose' }, deep: { pos: r(0.3 * L), from: 'tail' },
      blendNose: 0.5, blendTail: +Math.min(1, 3 / (0.3 * L)).toFixed(2), depth: +P.concave_depth.toFixed(4), depth2: 0.0625 });
    if (P.vee_depth > 0) P.bottom.push({ pos: 0, from: 'tail', type: 'vee', to: { pos: r(0.35 * L), from: 'tail' }, deep: { pos: r(0.05 * L), from: 'tail' },
      blendNose: 1, blendTail: 0, depth: +P.vee_depth.toFixed(4), depth2: 0.0625 });
  }
  P.concave_depth = 0; P.vee_depth = 0;                    // designs from before arms meant fullness: arm lengths back to automatic
  const num = (v) => (Number.isFinite(v) ? v : null);
  // an anchor is [position, offset] plus, once its handle has been moved, [slope, left arm, right arm]
  const pts = (l) => (Array.isArray(l) ? l : []).filter((q) => Array.isArray(q) && Number.isFinite(+q[0]) && Number.isFinite(+q[1]))
    .map((q) => (q.slice(2, 5).some(Number.isFinite) ? [+q[0], +q[1], num(q[2]), num(q[3]), num(q[4])] : [+q[0], +q[1]]));
  P.anchors = { outline: pts(a.outline), rocker: pts(a.rocker), thickness: pts(a.thickness), swallow: pts(a.swallow) };
  const hd3 = (q) => (Array.isArray(q) && q.slice(0, 3).some(Number.isFinite) ? [num(q[0]), num(q[1]), num(q[2])] : null);
  const hs = P.handles && typeof P.handles === 'object' ? P.handles : {};
  P.handles = {};
  for (const name of ['outline', 'rocker', 'thickness']) {            // handles on the 12" and center markers
    P.handles[name] = {};
    for (const key of ['tail', 'tail12', 'origin', 'nose12', 'nose']) { const q = hd3(hs[name]?.[key]); if (q) P.handles[name][key] = q; }
  }
  { const q = hd3(hs.swallow?.tail); P.handles.swallow = q ? { tail: q } : {};
  }
  P.marks = (Array.isArray(P.marks) ? P.marks : []).filter((r) => r && Number.isFinite(+r.pos)).map((r) => {      // added measurements
    const m = { pos: +r.pos, from: FROM.includes(r.from) ? r.from : 'tail', width: num(r.width), rocker: num(r.rocker), thickness: num(r.thickness) };
    for (const f of ['hw', 'hr', 'ht']) { const q = hd3(r[f]); if (q) m[f] = q; }
    return m;
  });
  const T = Number.isFinite(P.thickness) ? P.thickness : 2.5;
  if (!Number.isFinite(P.rail_apex_in))        // older designs gave the rail apex as a fraction of thickness
    P.rail_apex_in = clip(snap((Number.isFinite(P.rail_apex) ? P.rail_apex : 0.35) * T, 0.0625), 0.125, 2);
  const seen = new Set();
  P.slices = (Array.isArray(P.slices) ? P.slices : []).filter((s) => s && Number.isFinite(s.x)).map((s) => {
    let id = Number.isInteger(s.id) && !seen.has(s.id) ? s.id : 1;
    while (seen.has(id)) id++;
    seen.add(id);
    const adj = { ...(s.adj && typeof s.adj === 'object' ? s.adj : {}) };
    if (Number.isFinite(adj.rail_apex) && adj.rail_apex) { adj.rail_apex_in = (adj.rail_apex_in || 0) + adj.rail_apex * T; }
    delete adj.rail_apex;
    if (Number.isFinite(adj.rail_hardness)) { if (adj.rail_hardness) adj.edge = adj.rail_hardness; delete adj.rail_hardness; }   // older sections
    delete adj.rail_tuck;
    return { id, x: s.x, adj, deck: pts(s.deck), bottom: pts(s.bottom), v: s.v === 2 ? 2 : 1 };
  });
  P.bottom = (Array.isArray(P.bottom) ? P.bottom : []).filter((r) => r && Number.isFinite(+r.pos)).map((r) => ({
    pos: +r.pos, from: FROM.includes(r.from) ? r.from : 'tail', type: BOTTOM_LABELS[r.type] ? r.type : 'flat',
    ...(r.to && Number.isFinite(+r.to.pos) ? { to: { pos: +r.to.pos, from: FROM.includes(r.to.from) ? r.to.from : 'tail' } } : {}),
    ...(r.deep && Number.isFinite(+r.deep.pos) ? { deep: { pos: +r.deep.pos, from: FROM.includes(r.deep.from) ? r.deep.from : 'tail' } } : {}),
    ...(Number.isFinite(+r.blendNose) ? { blendNose: clip(+r.blendNose, 0, 1) } : {}), ...(Number.isFinite(+r.blendTail) ? { blendTail: clip(+r.blendTail, 0, 1) } : {}),
    depth: clip(+r.depth || 0, 0, 0.75), depth2: clip(+r.depth2 || 0, 0, 0.75) }));
  const tseen = new Set();
  P.tools = (Array.isArray(P.tools) ? P.tools : []).filter((t) => t && TOOL_SHAPES[t.shape] && t.start && t.end).map((t) => {
    let id = Number.isInteger(t.id) && !tseen.has(t.id) ? t.id : 1;
    while (tseen.has(id)) id++;
    tseen.add(id);
    const at = (r) => ({ pos: Number.isFinite(+r.pos) ? +r.pos : 0, from: FROM.includes(r.from) ? r.from : 'tail' });
    return { ...structuredClone(t), id, start: at(t.start), end: at(t.end) };
  });
  if (!P.tools.some((t) => t.id === state.tool)) state.tool = null;
  const dseen = new Set();
  // deck channels used to be a deck contour: each becomes a channel tool on the deck (one per channel a side)
  for (const c of Array.isArray(P.deck_contours) ? P.deck_contours : []) {
    if (!c || c.type !== 'channels' || !c.start || !c.end) continue;
    const n = c.count === 1 ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const y = (Number.isFinite(c.pos) ? c.pos : 3) + i * (Number.isFinite(c.gap) ? c.gap : 2);
      P.tools.push({ id: 1 + Math.max(0, ...P.tools.map((t) => t.id || 0)), surface: 'deck', shape: 'channel', kind: 'single', edge: 'hard',
        start: structuredClone(c.start), end: structuredClone(c.end), deep: c.deep ? structuredClone(c.deep) : undefined, blendNose: c.blendNose, blendTail: c.blendTail,
        depth: Number.isFinite(c.depth) ? c.depth : 0.125, gw: Number.isFinite(c.width) ? c.width : 0.75, soft: c.soft || 0, outer: [[0, 2 * y, 0, null, null], [1, 2 * y, 0, null, null]] });
    }
  }
  P.tools = P.tools.filter((t) => !(t.surface === 'deck' && (t.step === 'out' || !DECK_SHAPES[t.shape])));   // the old step deck and step tail are gone
  P.deck_contours = (Array.isArray(P.deck_contours) ? P.deck_contours : []).filter((c) => c && DECK_TYPES[c.type] && c.start && c.end).map((c) => {
    let id = Number.isInteger(c.id) && !dseen.has(c.id) ? c.id : 1;
    while (dseen.has(id)) id++;
    dseen.add(id);
    const at = (r) => ({ pos: Number.isFinite(+r.pos) ? +r.pos : 0, from: FROM.includes(r.from) ? r.from : 'tail' });
    return { ...structuredClone(c), id, start: at(c.start), end: at(c.end) };
  });
  state.sel = P.slices.some((s) => s.id === keepSel) ? keepSel : null;
  state.pt = null;
  for (const [k, fe] of Object.entries(state.fieldEls)) fe.set(state.params[k]);
  for (const [k, ce] of Object.entries(state.cellEls)) ce.set(state.params[k]);
  if (!hist.restoring) autoPts(P);
  // older cross-section slices could pinch the rail apex (its arms angled in). With sections as control points those
  // slices can't be seen or edited any more, so a pinch left in one held the rail to a point with a lip that no edit
  // could round off: it is taken out (the sections take the change like any other rail setting)
  if (!hist.restoring && Array.isArray(P.section_pts)) {
    let had = false;
    // (and with them every other change an old slice made: its tuck, apex height and so on held invisibly along the
    // board, bending the tuck line and the apex where nothing on screen said so; the settings and sections now say it all)
    if ((P.slices || []).some((sl) => sl.adj && Object.keys(sl.adj).length)) { had = true; P.slices = []; }
    // the shaped sections remembered that pinch as the little bit their points couldn't follow: let it go too
    if (had) for (const c of P.section_pts) delete c.s;
  }
  // a pointed nose saved while its point was drawn as a knob (round 30 to 39): a point within an inch of the tip with
  // the outline arriving almost square on. That end is drawn again (the 12" point and everything past it stay)
  if (!hist.restoring && P.outline_pts && NOSE_TYPES[P.nose_type] < 1.9) {
    const o = P.outline_pts, L = P.length, tip = o[o.length - 1];
    if (o.some((q) => !q.m && q !== tip && q.x > L - 1.2) && Math.abs(tip.aL) > 1.25) refitEnd(P, 'nose');
  }
  if (!hist.restoring && P.section_pts && ![6, 7, 8, 9, 10, 11].includes(P.sec_v)) migrateSecs(P);
  if (!hist.restoring && P.section_pts && P.sec_v === 6) rebaseSecs(P);
  if (!hist.restoring && P.section_pts && [7, 8, 9, 10].includes(P.sec_v)) rebaseRails(P, ['_railV1', '_railV2', '_railV3', '_railV4'][P.sec_v - 7]);
  state.secSigV = undefined; state.secSel = null;
  if (P.section_pts) P.section_pts = P.section_pts.filter((c) => !(c.n && !c.e));   // a section opened and never shaped                       // control points unless they were switched off
  renderBottomTable();
  renderTools();
  renderDeck();
  renderMarks();
  updateVisibility();
  saveLocal();
  schedule();
}

/**
 * Sections saved before anchor points could go around the rail stored a point's position as a
 * fraction of the half width. They now run by arc length along the line, so move each point
 * to the same place on the board (its handle, if any, goes back to automatic).
 */
function upgradeSlices(data) {
  let changed = false;
  for (const s of state.params.slices) {
    if (s.v === 2) continue;
    if (s.deck.length || s.bottom.length) {
      const sec = sectionAt(data, s.x), w = Math.max(sec.h - sec.yin, 1e-6);
      for (const which of ['deck', 'bottom']) {
        const ln = sec[which];
        for (const q of s[which]) {
          const y = sec.yin + q[0] * w;
          let i = 0;
          while (i < ln.y0.length - 1 && ln.y0[i] < y) i++;
          q[0] = ln.rho[i]; q.length = 2;
        }
      }
      changed = true;
    }
    s.v = 2;
  }
  return changed;
}

/* Undo / redo: a stack of whole designs. Every edit ends in saveLocal(), so that is where a
   step is recorded, a moment after the edit settles (one drag or one slider sweep = one step). */
const hist = { stack: [], i: -1, timer: 0, restoring: false };
function histCommit() {
  clearTimeout(hist.timer); hist.timer = 0;
  const s = JSON.stringify(state.params);
  if (s === hist.stack[hist.i]) return;
  hist.stack.length = hist.i + 1;
  hist.stack.push(s);
  if (hist.stack.length > 150) hist.stack.shift();
  hist.i = hist.stack.length - 1;
  syncHistory();
}
function histGo(dir) {
  if (hist.timer) histCommit();
  const j = hist.i + dir;
  if (j < 0 || j >= hist.stack.length) return;
  hist.i = j;
  hist.restoring = true;
  applyParams(JSON.parse(hist.stack[j]), state.sel);
  hist.restoring = false;
  $('#preset').value = '';
  syncHistory();
}
function syncHistory() {
  $('#btn-undo').disabled = hist.i <= 0;
  $('#btn-redo').disabled = hist.i >= hist.stack.length - 1;
}

const saveLocal = () => {
  try { localStorage.setItem('surfboard.params', JSON.stringify(state.params)); localStorage.setItem('surfboard.name', state.boardName || ''); } catch {}
  if (!hist.restoring) { clearTimeout(hist.timer); hist.timer = setTimeout(histCommit, 350); }
};
const loadLocal = () => { try { return JSON.parse(localStorage.getItem('surfboard.params')); } catch { return null; } };

/* =========================================================================
   Rebuild: the geometry runs right here in the browser (docs/geometry.js).
   Changes are coalesced to one rebuild per animation frame so sliders stay smooth.
   ========================================================================= */
function schedule() {
  if (state.busy) return;
  state.busy = true;
  requestAnimationFrame(() => {
    state.busy = false;
    try {
      const board = buildBoard(state.params);
      board.curves = curves(board);
      state.board = board;
      const read = [...(state.params.outline_pts ? PTS_KEYS : []), ...(state.params.rocker_pts ? PROFILE_KEYS : [])];
      for (const k of read) {                                    // read off the control points
        const v = board.params[k];
        if (k !== 'length' && Number.isFinite(v) && !(Math.abs(v - state.params[k]) <= 1e-6)) { state.params[k] = v; showValue(k, v); }
      }
      render(board);
    } catch (e) {
      console.error(e);
      $('#warnings').innerHTML = `<span>could not build this board: ${e.message}</span>`;
    }
  });
}

/* =========================================================================
   three.js viewer
   ========================================================================= */
const viewport = $('#viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.prepend(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 2000);
camera.position.set(50, 45, 70);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
const UP = new THREE.Vector3(0, 1, 0), UP_LONG = new THREE.Vector3(1, 0, 0);
/** A phone held upright: an expanded view stands the board on its nose (long way up the screen), so it is bigger. */
const phoneTall = () => matchMedia('(max-width: 820px) and (orientation: portrait)').matches;
// (the 3D board stays the right way up when expanded: turning it with a finger works the same as anywhere else)
const upNow = () => UP;
/** Turning the board with a finger goes round the camera's up: standing on its nose, a swipe across spins it about
 *  its stringer (turning it over), a swipe up and down tips it toward you, as it would in your hands. */
function syncOrbitUp() {
  if (!controls._quat) return;
  controls._quat.setFromUnitVectors(camera.up, UP);
  controls._quatInverse.copy(controls._quat).invert();
}

// Studio lighting: soft key + fill, glossy glassed board.
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(30, 80, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 40, bottom: -40, near: 1, far: 250 });
sun.shadow.radius = 6;
const fill = new THREE.DirectionalLight(0xcfe6ff, 0.7);
fill.position.set(-40, -60, -30);
const studioLights = new THREE.Group().add(sun, fill, new THREE.HemisphereLight(0xdfefff, 0x1a2228, 0.5));

// Shaping-bay lighting: a row of light along each side of the board, level with the rails,
// on a matte blank. The light only grazes the surface, so flat foam stays dim and anything
// that tilts toward either side (deck dome, a concave, a bump in the foil) picks up light
// from the side it faces and falls into shadow from the other, the same on both rails.
// One side is slightly warm and the other slightly cool, so which way a surface tilts
// (concave or vee) can be told apart. The lamps turn over with the board, so the bottom
// keeps its own, lower pair: its contours are a degree or two, far subtler than the deck's.
const bayLights = new THREE.Group();
const bayDeck = [], bayBottom = [];
const bayLamp = (color, x, y, z, set) => {
  const lamp = new THREE.DirectionalLight(color, 1);
  lamp.position.set(x, y, z);
  bayLights.add(lamp, lamp.target);                    // target in the same group: the direction turns with the board
  set?.push(lamp);
  return lamp;
};
// warm on one rail, cool on the other: a concave's halves face across (the colours cross over at the stringer),
// a vee's or a roll's face their own side, and flat foam takes neither
for (const [side, color] of [[1, 0xffd6ad], [-1, 0xb9d3ff]]) {   // tints mixed toward white: still tell-apart, less theatrical
  bayLamp(color, 0, 2.6, 60 * side, bayDeck);          // deck: about 2.5 degrees above level
  bayLamp(color, 0, -0.75, 60 * side, bayBottom);      // bottom: under 1 degree
}
for (const end of [1, -1]) for (const up of [1, -1]) bayLamp(0xf2f6ff, 60 * end, 14 * up, 0).intensity = 0.3;   // a little down the length, for rocker and foil
// organic shading: a soft overhead lamp a little off to one end (like the bay's ceiling light), and a
// sky / floor fill that is brighter from above than below, so the deck rolls off into the rails
// and the bottom sits in its own soft shadow instead of every flat face reading the same
const bayTop = bayLamp(0xfff6ea, 25, 60, 12);
const bayFill = new THREE.HemisphereLight(0xfff8ee, 0x4a5058, 0.05);
bayLights.add(bayFill);
/**
 * How hard the bay lights work. The side lamps make brightness follow the tilt of the
 * surface, which is what shows a contour; the even fill light shows nothing. Low strength =
 * mostly fill, so a mellow contour looks mellow; high = mostly side lamps, which exaggerates
 * every tilt (and the bottom more than the deck, because its contours are slighter).
 */
function setBayGain() {
  const g = clip(prefs.bayGain ?? 0.3, 0, 1);
  for (const lamp of bayDeck) lamp.intensity = 0.5 + 2.9 * g;
  for (const lamp of bayBottom) lamp.intensity = 0.5 + 7.8 * g * g;
  bayTop.intensity = 0.55 - 0.25 * g;
  bayFill.intensity = 0.75 - 0.55 * g;
  viewKey.intensity = 1.4 + 3.2 * g;
  viewFill.intensity = 0.58 - 0.46 * g;
}

// Fixed light: one raking lamp that stays where it is relative to the viewer (up and to the left,
// almost side-on), so the board moves through the light as it is turned, and every contour
// shows as the shading sweeps across it. This is how Shape3D lights a board.
const viewLights = new THREE.Group();
const viewKey = new THREE.DirectionalLight(0xffffff, 2);
viewKey.position.set(-75, 55, 35);                     // in the camera's own frame: left, up, a little toward the viewer (moved with the light pad)
const viewFill = new THREE.HemisphereLight(0xffffff, 0xffffff, 0.6);
viewLights.add(viewKey, viewKey.target, viewFill);
camera.add(viewLights);
scene.add(camera);
scene.add(studioLights);
const envMap = scene.environment;

const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.ShadowMaterial({ opacity: 0.28 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const boardMat = new THREE.MeshPhysicalMaterial({
  color: '#ece6d8', roughness: 0.45, metalness: 0, clearcoat: 0.9, clearcoatRoughness: 0.12, envMapIntensity: 0.75,
});
const boardMesh = new THREE.Mesh(new THREE.BufferGeometry(), boardMat);
boardMesh.castShadow = true;
const wireMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());   // only kept for its bounding box
wireMesh.visible = false;
// Skeleton view: the board as ribs (a cross section every 6") on its stringer and rail lines, like a boat frame
const ribs = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x7fe6d6, transparent: true, opacity: 0.95 }));
ribs.visible = false;
const editedRibs = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffb347 }));
ribs.add(editedRibs);                                   // the sections the shaper changed, in their own colour

function buildRibs(data) {
  const { x, h, Y, Z, M } = data._profiles, L = data.params.length, seg = [];
  const P3 = (i, m, side) => [x[i] - L / 2, Z[i * M + m], -side * Y[i * M + m]];
  const line = (p, q) => seg.push(...p, ...q);
  const rows = new Set();
  for (let s = 0; s <= L + 5.999; s += 6) {             // the station nearest every 6" from the tail, and the nose
    const want = Math.min(s, L);
    let b = 0;
    for (let i = 1; i < x.length; i++) if (Math.abs(x[i] - want) < Math.abs(x[b] - want)) b = i;
    rows.add(b);
  }
  for (const i of rows) for (const side of [1, -1]) for (let m = 0; m < M - 1; m++) line(P3(i, m, side), P3(i, m + 1, side));
  const rail = [];                                      // the rail line: the widest part of each section
  for (let i = 0; i < x.length; i++) {
    let top = -Infinity, n = 0, z = 0;
    for (let m = 0; m < M; m++) top = Math.max(top, Y[i * M + m]);
    for (let m = 0; m < M; m++) if (Y[i * M + m] >= top - 0.01) { z += Z[i * M + m]; n++; }
    rail.push([x[i] - L / 2, z / n, h[i] < 1e-6 ? 0 : top]);
  }
  for (let i = 0; i < x.length - 1; i++) for (const side of [1, -1]) {
    for (const m of [0, M - 1]) line(P3(i, m, side), P3(i + 1, m, side));           // stringer, deck and bottom (the cut's edges on a swallow)
    line([rail[i][0], rail[i][1], -side * rail[i][2]], [rail[i + 1][0], rail[i + 1][1], -side * rail[i + 1][2]]);
  }
  ribs.geometry.dispose();
  ribs.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(seg), 3));
  const ed = [];
  for (const sl of [...data.params.slices, ...edSecs(data.params)]) {
    if (!sl.edited) continue;
    const q = sectionAt(data, sl.x), X0 = sl.x - L / 2, z0 = lerpAt(x, data._profiles.zb, sl.x);   // the section sits on the rocker there
    for (const part of [q.deck, q.bottom]) for (const side of [1, -1])
      for (let j = 0; j < part.y.length - 1; j++) ed.push(X0, z0 + part.z[j], -side * part.y[j], X0, z0 + part.z[j + 1], -side * part.y[j + 1]);
  }
  editedRibs.geometry.dispose();
  editedRibs.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(ed), 3));
}

function setWire() {
  ribs.visible = state.wire;
  boardMat.transparent = state.wire; boardMat.opacity = state.wire ? 0.13 : 1; boardMat.depthWrite = !state.wire;
  boardMat.needsUpdate = true;
  $('#t-wire').classList.toggle('on', state.wire);
}
const stringerMat = new THREE.MeshStandardMaterial({ color: COLORS.wood, roughness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const stringerGroup = new THREE.Group();
// outline of the cross section the Sections view is looking at
const ring = new THREE.LineLoop(new THREE.BufferGeometry(),
  new THREE.LineBasicMaterial({ color: 0xb48cff, transparent: true, opacity: 0.95, depthTest: false }));
ring.renderOrder = 5;
ring.visible = false;
const boardGroup = new THREE.Group().add(boardMesh, wireMesh, ribs, stringerGroup, ring, bayLights, finGroup);   // turns over as one for the Bottom view
scene.add(boardGroup);
let flipNow = 0;                                        // current turn-over angle, eased toward 0 or pi

function placeBoard() {
  const bb = wireMesh.geometry.boundingBox, cy = bb ? (bb.min.y + bb.max.y) / 2 : 0;
  boardGroup.rotation.x = flipNow;                      // turn about the board's own centre line
  boardGroup.position.set(0, cy * (1 - Math.cos(flipNow)), -cy * Math.sin(flipNow));
}

let ringTimer = 0;
/** Show the section outline on the 3D board: while a section is being edited, or briefly while rolling through. */
function showRing(data = state.board, linger = true) {
  if (!data) return;
  const L = data.params.length, pr = data._profiles, k = sliceIndex(data);
  const x = k >= 0 ? data.params.slices[k].x : scrubX(data);
  const s = sectionAt(data, x), o = sectionOutline(s, true, 5), zb = lerpAt(pr.x, pr.zb, x);
  const P = new Float32Array(o.X.length * 3);
  for (let i = 0; i < o.X.length; i++) { P[3 * i] = x - L / 2; P[3 * i + 1] = zb + o.Z[i]; P[3 * i + 2] = -o.X[i]; }
  ring.geometry.dispose();
  ring.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(P, 3));
  if (k >= 0) { clearTimeout(ringTimer); ringTimer = 0; ring.visible = true; return; }
  if (linger) { clearTimeout(ringTimer); ring.visible = true; ringTimer = setTimeout(() => { ringTimer = 0; ring.visible = false; }, 2500); }
  else if (!ringTimer) ring.visible = false;
}

/**
 * The light pad: a disc that stands for the half of the world facing the viewer. The dot is
 * where the fixed light is (centre = straight from behind the viewer, rim = side-on, raking).
 * The ball under it is shaded by that light, so it is easy to see where it falls.
 */
function setLightDir() {
  let [u, w] = Array.isArray(prefs.lightDir) && prefs.lightDir.every(Number.isFinite) ? prefs.lightDir : LIGHT_HOME;
  const r = Math.hypot(u, w);
  if (r > 0.995) { u *= 0.995 / r; w *= 0.995 / r; }
  const z = Math.sqrt(Math.max(0, 1 - u * u - w * w));
  viewKey.position.set(100 * u, 100 * w, 100 * z);
  const pad = $('#lightpad'), lamp = $('#lamp'), ball = $('#lightball');
  lamp.style.left = `${50 + 50 * u}%`; lamp.style.top = `${50 - 50 * w}%`;
  ball.style.background = `radial-gradient(circle at ${50 + 42 * u}% ${50 - 42 * w}%, #fbf7ee 0%, #9aa3a8 ${18 + 30 * z}%, #20272c 78%)`;
  pad.dataset.u = u; pad.dataset.w = w;
}
function wireLightPad() {
  const pad = $('#lightpad');
  let dragging = false;
  const at = (e) => {
    const r = pad.querySelector('.ball').getBoundingClientRect();
    let u = ((e.clientX - r.left) / r.width) * 2 - 1, w = 1 - ((e.clientY - r.top) / r.height) * 2;
    const m = Math.hypot(u, w); if (m > 0.995) { u *= 0.995 / m; w *= 0.995 / m; }
    prefs.lightDir = [+u.toFixed(3), +w.toFixed(3)];
    setLightDir();
  };
  pad.addEventListener('pointerdown', (e) => { dragging = true; try { pad.setPointerCapture(e.pointerId); } catch {} at(e); e.preventDefault(); e.stopPropagation(); });
  pad.addEventListener('pointermove', (e) => { if (dragging) at(e); });
  const end = () => { if (dragging) { dragging = false; savePrefs(); } };
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  pad.addEventListener('dblclick', () => { prefs.lightDir = LIGHT_HOME; savePrefs(); setLightDir(); });
}

function setLighting() {
  const bay = prefs.bay;
  const fixed = prefs.fixedLight !== false;
  bayLights.visible = bay && !fixed; viewLights.visible = bay && fixed; studioLights.visible = !bay; ground.visible = !bay;
  scene.environment = bay ? null : envMap;
  Object.assign(boardMat, bay
    ? { roughness: fixed ? 0.7 : 0.95, clearcoat: 0, envMapIntensity: 0 }
    : { roughness: 0.45, clearcoat: 0.9, envMapIntensity: 0.75 });
  boardMat.color.set(bay ? '#f4f1ea' : '#ece6d8');
  boardMat.needsUpdate = true;
  renderer.toneMappingExposure = bay ? 1.0 : 0.92;
  setBayGain();
  $('#bay-gain').hidden = !bay;
  $('#bay-gain').value = prefs.bayGain ?? 0.3;
  $('#t-fixed').hidden = !bay;
  $('#t-fixed').classList.toggle('on', fixed);
  $('#lightpad').hidden = !(bay && fixed);
  setLightDir();
  viewport.classList.toggle('bay', bay);
  viewport.classList.toggle('blue', !!prefs.blueBg);
  ribs.material.color.set(prefs.blueBg ? 0x000000 : 0x7fe6d6);   // the skeleton in black against the blue walls
  editedRibs.material.color.set(prefs.blueBg ? 0xc4501a : 0xffb347);
  $('#t-bg').classList.toggle('on', !!prefs.blueBg);
  $('#t-light').classList.toggle('on', bay);
}

// board space (x along, y across, z up) -> three space (X along, Y up, Z across), centered on length
const toThree = (x, y, z, L) => [x - L / 2, z, -y];

/**
 * Smooth shading within each patch of the board's surface (deck, rail below the apex, flat
 * bottom, notch walls, end caps), creased exactly where two patches meet. A soft rail's patches
 * meet smoothly, so no line shows; a hard edge stays crisp the whole length. (An angle test
 * would switch the crease on and off along the board as the edge softens, drawing a false line.)
 */
function patchNormals(P, idx, patches) {
  const nv = P.length / 3, K5 = 5, acc = new Float32Array(nv * K5 * 3);
  const nf = idx.length / 3, fn = new Float32Array(nf * 3);
  for (let f = 0; f < nf; f++) {
    const a = idx[3 * f] * 3, b = idx[3 * f + 1] * 3, c = idx[3 * f + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;     // area weighted
    fn[3 * f] = nx; fn[3 * f + 1] = ny; fn[3 * f + 2] = nz;
    const k = patches[f];
    for (let j = 0; j < 3; j++) { const o = (idx[3 * f + j] * K5 + k) * 3; acc[o] += nx; acc[o + 1] += ny; acc[o + 2] += nz; }
  }
  const pos = new Float32Array(nf * 9), nor = new Float32Array(nf * 9);
  for (let f = 0; f < nf; f++) for (let j = 0; j < 3; j++) {
    const v = idx[3 * f + j], o = (v * K5 + patches[f]) * 3, q = 9 * f + 3 * j;
    pos[q] = P[3 * v]; pos[q + 1] = P[3 * v + 1]; pos[q + 2] = P[3 * v + 2];
    let nx = acc[o], ny = acc[o + 1], nz = acc[o + 2];
    const l = Math.hypot(nx, ny, nz) || 1;
    nor[q] = nx / l; nor[q + 1] = ny / l; nor[q + 2] = nz / l;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

function updateMesh(data) {
  const L = data.params.length;
  const pos = data.vertices;
  const idx = data.faces;
  const P = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    P[i] = pos[i] - L / 2; P[i + 1] = pos[i + 2]; P[i + 2] = -pos[i + 1];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingBox();

  boardMesh.geometry.dispose();
  boardMesh.geometry = data.patches ? patchNormals(P, idx, data.patches) : toCreasedNormals(g, THREE.MathUtils.degToRad(40));
  wireMesh.geometry.dispose();
  wireMesh.geometry = g;
  buildRibs(data);
  updateFins3D(data);
  ground.position.y = g.boundingBox.min.y - 0.02;

  // wood stringer on deck and bottom
  stringerGroup.children.forEach((c) => c.geometry.dispose());
  stringerGroup.clear();
  const s = data.curves.stringer;
  // a flat strip of wood 1/8" wide lying on the deck and on the bottom (not a tube: a tube stood out past the
  // board as a little block wherever the board got thinner than it, like right at a pointed nose)
  for (const [key, up] of [['deck', 1], ['bottom', -1]]) {
    if (s.x.length < 4) break;
    const n = s.x.length, pos = new Float32Array(n * 6), idx = [];
    for (let i = 0; i < n; i++) {
      const z = s[key][i] + up * 0.012;
      pos.set(toThree(s.x[i], -0.0625, z, L), 6 * i); pos.set(toThree(s.x[i], 0.0625, z, L), 6 * i + 3);
      if (i) { const a = 2 * (i - 1), b = 2 * i; up > 0 ? idx.push(a, b, a + 1, a + 1, b, b + 1) : idx.push(a, a + 1, b, a + 1, b + 1, b); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    stringerGroup.add(new THREE.Mesh(geo, stringerMat));
  }
  stringerGroup.visible = state.stringer;
  placeBoard();

  if (!state.fitted) { setView('threeq', false); state.fitted = true; }
}

/* camera views */
let tween = null;
function setView(name, animate = true) {
  const L = state.board?.params.length ?? 72;
  const d = upNow() !== UP && name !== 'tail' ? L * 2.7 : L * 1.55 * Math.max(1, 1.6 / camera.aspect);   // scales with board length; back off on tall, narrow screens (unless it stands up)
  const bb = wireMesh.geometry.boundingBox;
  const cy = bb ? (bb.min.y + bb.max.y) / 2 : 2;
  const views = {
    threeq: [0.30 * d, 0.42 * d, 0.62 * d],
    deck: [0, 0.85 * d, 0.001],
    side: [0, 0.04 * d, 0.8 * d],
    tail: [-0.95 * d, 0.07 * d, 0.0],
    nose: [0.95 * d, 0.07 * d, 0.0],
  };
  views.bottom = views.deck;                           // the board is turned over (state.flip): its bottom faces up
  const target = new THREE.Vector3(0, cy, 0);
  if (!views[name]) name = 'threeq';
  const to = new THREE.Vector3(...views[name]).add(target);
  state.view = name;
  document.querySelectorAll('#views button[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === name));
  if (!animate) { camera.position.copy(to); camera.up.copy(upNow()); syncOrbitUp(); controls.target.copy(target); controls.update(); return; }
  tween = { t0: performance.now(), dur: 550, fromP: camera.position.clone(), toP: to, fromT: controls.target.clone(), toT: target, fromU: camera.up.clone() };
}

function animate(now) {
  requestAnimationFrame(animate);
  if (tween) {
    const k = Math.min(1, (now - tween.t0) / tween.dur);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.position.lerpVectors(tween.fromP, tween.toP, e);
    controls.target.lerpVectors(tween.fromT, tween.toT, e);
    camera.up.lerpVectors(tween.fromU, upNow(), e).normalize();     // a view puts the board upright again (on a phone, expanded: on its nose)
    if (k === 1) { tween = null; camera.up.copy(upNow()); syncOrbitUp(); }
  }
  const want = state.flip ? Math.PI : 0;
  if (flipNow !== want) {
    flipNow += (want - flipNow) * 0.2;
    if (Math.abs(want - flipNow) < 0.004) flipNow = want;
    placeBoard();
  }
  controls.update();
  renderer.render(scene, camera);
}
requestAnimationFrame(animate);

function resize() {
  const r = viewport.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return;            // hidden while a graph is expanded
  renderer.setSize(r.width, r.height);
  camera.aspect = r.width / Math.max(r.height, 1);
  camera.updateProjectionMatrix();
  if (state.board && !state.userMoved && !tween) setView(state.view || 'threeq', false);   // keep the board framed until they grab it
}
controls.addEventListener('start', () => (state.userMoved = true));

new ResizeObserver(resize).observe(viewport);
renderer.domElement.addEventListener('pointerdown', () => $('#hint').classList.add('gone'), { once: true });
setTimeout(() => $('#hint').classList.add('gone'), 12000);
if (COARSE) $('#hint').textContent = 'Drag to rotate · pinch to zoom · on the graphs, turn on Edit points to reshape a curve';

/* =========================================================================
   2D views: plan, profile, sections. Each is a zoomable canvas you edit on.
   "Edit points" off: look only. Scroll or pinch to zoom, drag to pan.
   "Edit points" on:
     round dot  = anchor point: click a curve to add one, drag to shape,
                  double-click (or right-click) to remove
     small ring = a handle arm of the selected anchor point: drag it to set the
                  direction the curve passes through the point and how far it
                  holds that direction (double-click = back to automatic)
     square     = a measurement; draggable when "Fix dimensions" is off
     diamond    = a cross-section slice; drag it along the board
   ========================================================================= */
const snap = (v, step) => Math.round(v / step) * step;
const clip = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
function lerpAt(xs, ys, xq) {
  const n = xs.length;
  if (xq <= xs[0]) return ys[0];
  if (xq >= xs[n - 1]) return ys[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= xq) lo = mid; else hi = mid; }
  return ys[lo] + ((xq - xs[lo]) / (xs[hi] - xs[lo])) * (ys[hi] - ys[lo]);
}

class View2D {
  constructor(canvas, drawFn) {
    Object.assign(this, { c: canvas, drawFn, zoom: 1, mx: 0, my: 0, s: 1, s0: 1, vex: 1, w: 1, h: 1, handles: [], curves: [], drag: null,
      ptrs: new Map(), pinch: null, touch: COARSE, lastTap: null });
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    canvas.addEventListener('dblclick', (e) => { if (!this.touch) this.removeAt(e); });
    canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); this.removeAt(e); });
    canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    new ResizeObserver(() => this.redraw()).observe(canvas);
  }
  redraw() { if (state.board && this.c.clientWidth > 4) this.drawFn(this, state.board); }
  /** Points can be edited: Edit points is on, or this view is always for editing (the photo trace). */
  get editing() { return this.alwaysEdit || prefs.edit; }
  /** After a change: a view of its own (self) just redraws; the panels rebuild the board. */
  changed(light) { if (this.self) this.redraw(); else if (light) scrubChanged(); else schedule(); }

  /** Size the canvas, set the world -> pixel transform for extent [x0, x1, y0, y1], return the context. */
  begin([x0, x1, y0, y1], vex = 1, pad = 22) {
    const rr = this.c.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    this.c.width = Math.max(1, Math.round(rr.width * dpr));
    this.c.height = Math.max(1, Math.round(rr.height * dpr));
    const ctx = this.c.getContext('2d');
    // the Plan and Profile graphs expanded on a phone held upright are drawn turned a quarter, nose up, so the board
    // runs the long way of the screen; everything below works in the turned frame (pos() turns touches the same way)
    const pn = this.c.closest('[data-panel]')?.dataset.panel;
    this.rot = !this.self && (pn === 'plan' || pn === 'profile') && state.focus === pn && phoneTall();
    const r = this.rot ? { width: rr.height, height: rr.width } : rr;
    if (this.rot) ctx.setTransform(0, -dpr, dpr, 0, 0, rr.height * dpr); else ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.lineJoin = 'round';
    this.w = r.width; this.h = r.height; this.vex = vex;
    this.s0 = Math.max(1e-6, Math.min((r.width - 2 * pad) / (x1 - x0), (r.height - 2 * pad) / ((y1 - y0) * vex)));
    if (!(this.zoom > 0)) this.zoom = 1;
    if (this.zoom <= 1) { this.mx = (x0 + x1) / 2; this.my = (y0 + y1) / 2; }   // zoomed out (down to half the fit): kept centred
    // while a point is being dragged the view holds still (refitting to the changing board would move the point away
    // from the pointer and run off)
    if (this.hold && this.hold.w === r.width && this.hold.h === r.height) { this.s0 = this.hold.s0; this.zoom = this.hold.zoom; this.mx = this.hold.mx; this.my = this.hold.my; }
    this.s = this.s0 * this.zoom;
    this.handles = []; this.curves = []; this.onPress = null;
    return ctx;
  }
  X(x) { return this.w / 2 + (x - this.mx) * this.s; }
  Y(y) { return this.h / 2 - (y - this.my) * this.vex * this.s; }
  wx(px) { return this.mx + (px - this.w / 2) / this.s; }
  wy(py) { return this.my - (py - this.h / 2) / (this.vex * this.s); }
  pos(e) { const r = this.c.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top; return this.rot ? [r.height - sy, sx] : [sx, sy]; }

  path(ctx, xs, ys, close = false) {
    ctx.beginPath();
    for (let i = 0; i < xs.length; i++) (i ? ctx.lineTo(this.X(xs[i]), this.Y(ys[i])) : ctx.moveTo(this.X(xs[i]), this.Y(ys[i])));
    if (close) ctx.closePath();
  }
  text(ctx, str, px, py, color = COLORS.muted, align = 'center') {
    ctx.fillStyle = color; ctx.textAlign = align;
    if (!this.rot) { ctx.fillText(str, px, py); return; }
    ctx.save(); ctx.translate(px, py); ctx.rotate(Math.PI / 2); ctx.fillText(str, 0, 0); ctx.restore();   // labels read upright on the turned graph
  }

  /** Draw a point and remember it for hit-testing.
      h = { x, y, kind, color, locked, drag, remove, select, ghost, on, view (usable with Edit points off), light (drag needs no rebuild) } */
  point(ctx, h) {
    const px = this.X(h.x), py = this.Y(h.y);
    if (!h.ghost) this.handles.push({ ...h, px, py });
    ctx.save();
    ctx.lineWidth = 1.5; ctx.strokeStyle = h.color; ctx.fillStyle = h.ghost ? 'transparent' : h.color;
    if (h.ghost) ctx.globalAlpha = 0.45;
    else if (!this.editing && !h.view) ctx.globalAlpha = 0.5;      // looking, not editing
    ctx.beginPath();
    const big = COARSE ? 1.45 : 1;
    if (h.kind === 'arm') {                               // handle arm: a line from its anchor to a small ring
      ctx.lineWidth = 1; ctx.globalAlpha = 0.9;
      ctx.moveTo(this.X(h.ax), this.Y(h.ay)); ctx.lineTo(px, py); ctx.stroke();
      ctx.beginPath(); ctx.arc(px, py, 3.6 * big, 0, 7); ctx.fillStyle = '#0e1317'; ctx.fill(); ctx.lineWidth = 1.5; ctx.stroke();
    } else if (h.kind === 'scrub') {                      // where the Sections view is looking: a marker under the line
      ctx.moveTo(px - 6 * big, py + 9 * big); ctx.lineTo(px + 6 * big, py + 9 * big); ctx.lineTo(px, py + 1); ctx.closePath(); ctx.fill();
    } else if (h.kind === 'anchor') {
      ctx.arc(px, py, 4.5 * big, 0, 7); ctx.fill(); ctx.strokeStyle = '#0e1317'; ctx.stroke();
      if (h.on && this.editing) { ctx.beginPath(); ctx.arc(px, py, 8 * big, 0, 7); ctx.strokeStyle = h.color; ctx.lineWidth = 1; ctx.stroke(); }
    }
    else if (h.kind === 'apex') {                         // rail apex: a ring with up / down ticks, it only moves up and down
      ctx.arc(px, py, 5.5 * big, 0, 7); ctx.fillStyle = '#0e1317'; ctx.fill(); ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.arc(px, py, 2 * big, 0, 7); ctx.fillStyle = h.color; ctx.fill();
      ctx.beginPath(); ctx.lineWidth = 1.5;
      for (const d of [-1, 1]) { ctx.moveTo(px - 3 * big, py + d * 9 * big); ctx.lineTo(px, py + d * 12 * big); ctx.lineTo(px + 3 * big, py + d * 9 * big); }
      ctx.stroke();
    }
    else if (h.kind === 'slice') { ctx.moveTo(px, py - 6); ctx.lineTo(px + 6, py); ctx.lineTo(px, py + 6); ctx.lineTo(px - 6, py); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#0e1317'; ctx.stroke(); }
    else {
      ctx.rect(px - 3.5 * big, py - 3.5 * big, 7 * big, 7 * big); if (h.locked) { ctx.fillStyle = '#141b21'; } ctx.fill(); ctx.stroke();
      if (h.on && this.editing) { ctx.beginPath(); ctx.arc(px, py, 8.5 * big, 0, 7); ctx.lineWidth = 1; ctx.stroke(); }
    }
    ctx.restore();
  }

  hit(px, py, all = this.editing) {
    let best = null, bd = this.touch ? 24 : 13;
    for (const h of this.handles) {
      if (!all && !h.view) continue;
      const d = Math.hypot(h.px - px, h.py - py) - (h.kind === 'anchor' || h.kind === 'apex' ? 2 : 0) - (h.kind === 'scrub' ? -6 : 0);   // anchors win ties
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }
  curveHit(px, py) {
    let best = null, bd = this.touch ? 18 : 9;
    const wx = this.wx(px), wy = this.wy(py);
    for (const c of this.curves) {
      let d;
      if (c.dist) d = c.dist(wx, wy);                     // a line that is not a function of x (a cross section): its own distance, in pixels
      else {
        const y = c.at(wx, wy);
        if (y === null || !Number.isFinite(y)) continue;
        d = Math.abs(this.Y(y) - py);
      }
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const [px, py] = this.pos(e);
    if (this.onPress && this.onPress(px, py)) { e.preventDefault(); return; }   // something drawn in screen space (the mini map) took it
    this.touch = e.pointerType !== 'mouse';
    this.ptrs.set(e.pointerId, [px, py]);
    if (this.ptrs.size === 2) {                         // second finger: pinch to zoom, drag to pan
      if (this.drag?.undo) { this.drag.undo(); this.changed(); }   // the first finger was not adding a point after all
      this.drag = null;
      const [a, b] = [...this.ptrs.values()], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      this.pinch = { d: Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), 1), zoom: this.zoom, wx: this.wx(mx), wy: this.wy(my) };
      return;
    }
    const h = this.hit(px, py);
    if (!this.editing) {                                // looking only: pan, and the few things that are not edits
      if (h) { h.select?.(); if (h.drag) this.drag = { fn: h.drag, light: h.light }; }
      else {
        if (this.hit(px, py, true)) hintEdit();
        if (this.zoom > 1) this.drag = { pan: [px, py, this.mx, this.my] };
      }
      if (this.drag) { try { this.c.setPointerCapture(e.pointerId); } catch {} e.preventDefault(); }
      if (h) this.changed(h.light);
      return;
    }
    if (h && h.locked) {                                // a fixed measurement: it cannot move, but its handle arms can
      if (h.select) { const was = state.pt; h.select(); if (was !== state.pt) drawPanels(); }
      else toast('Measurements are fixed. Untick "Fix dimensions" to drag them.');
      return;
    }
    if (h && h.remove && this.touch) {                  // double-tap a point to remove it
      const now = performance.now(), t = this.lastTap;
      if (t && now - t.t < 420 && Math.hypot(t.px - px, t.py - py) < 30) { this.lastTap = null; h.remove(); if (!this.self) saveLocal(); this.changed(); return; }
      this.lastTap = { t: now, px, py };
    }
    const had = state.pt;
    if (h) { h.select?.(); if (h.drag) this.drag = { fn: h.drag, light: h.light }; }
    else {
      const c = this.curveHit(px, py);
      if (c) this.drag = c.add(this.wx(px), this.wy(py));
      else {
        state.pt = null;                                // clicked empty space: put the handle arms away
        if (this.zoom > 1) this.drag = { pan: [px, py, this.mx, this.my] };
      }
    }
    if (this.drag) { try { this.c.setPointerCapture(e.pointerId); } catch {} e.preventDefault(); if (!this.drag.pan) this.hold = { s0: this.s0, zoom: this.zoom, mx: this.mx, my: this.my, w: this.w, h: this.h }; }
    if (this.self) this.redraw();
    else if (h?.light) scrubChanged();
    else if (this.drag?.fn || h) schedule();
    else if (had !== state.pt) drawPanels();
  }
  move(e) {
    const [px, py] = this.pos(e);
    if (this.ptrs.has(e.pointerId)) this.ptrs.set(e.pointerId, [px, py]);
    if (this.pinch && this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      this.zoom = clip((this.pinch.zoom * Math.hypot(a[0] - b[0], a[1] - b[1])) / this.pinch.d, 0.5, 40);
      this.s = this.s0 * this.zoom;
      this.mx = this.pinch.wx - (mx - this.w / 2) / this.s; this.my = this.pinch.wy + (my - this.h / 2) / (this.vex * this.s);
      this.redraw();
      return;
    }
    if (!this.drag) {
      if (e.pointerType !== 'mouse') return;
      this.touch = false;
      const h = this.hit(px, py);
      this.c.style.cursor = h ? (h.locked ? 'not-allowed' : h.kind === 'apex' ? 'ns-resize' : 'grab') : this.editing && this.curveHit(px, py) ? (this.addCursor || 'copy') : this.zoom > 1 ? 'move' : 'default';
      return;
    }
    if (this.drag.pan) {
      const [sx, sy, mx, my] = this.drag.pan;
      this.mx = mx - (px - sx) / this.s; this.my = my + (py - sy) / (this.vex * this.s);
      this.redraw();
      return;
    }
    this.drag.undo = null;                              // it moved: this really is an edit
    this.drag.fn(this.wx(px), this.wy(py));
    this.changed(this.drag.light);
  }
  up(e) {
    if (e) this.ptrs.delete(e.pointerId); else this.ptrs.clear();
    if (this.ptrs.size < 2) this.pinch = null;
    if (this.drag) { const edit = !this.drag.light && !this.drag.pan && !this.self; this.drag = null; if (edit) saveLocal(); }
    if (this.hold) { this.hold = null; this.redraw(); }
  }
  removeAt(e) {
    const h = this.hit(...this.pos(e));
    if (h?.remove) { h.remove(); if (!this.self) saveLocal(); this.changed(); }
  }
  wheel(e) {
    e.preventDefault();
    const [px, py] = this.pos(e), wx = this.wx(px), wy = this.wy(py);
    this.zoom = clip(this.zoom * Math.exp(-e.deltaY * 0.0015), 0.5, 40);
    this.s = this.s0 * this.zoom;
    this.mx = wx - (px - this.w / 2) / this.s; this.my = wy + (py - this.h / 2) / (this.vex * this.s);
    this.redraw();
  }
  zoomBy(f) { this.zoom = clip(this.zoom * f, 0.5, 40); this.redraw(); }
  fit() { this.zoom = 1; this.redraw(); }
}

/* ---- shared helpers for the three panels -------------------------------- */
const SLICE_COLOR = '#b48cff', EDITED_COLOR = '#ffb347';   // a section the shaper has changed leads the shape around it
const dropFrom = (list, item) => { const i = list.indexOf(item); if (i >= 0) list.splice(i, 1); };
const sliceIndex = (board) => (state.sel === null ? -1 : board.params.slices.findIndex((s) => s.id === state.sel));
const tip = (v, ctx, msg) => {
  if (!prefs.edit) msg = 'looking · turn on Edit points to reshape';
  if (v.w > 300 && v.h > 220 && !v.rot) v.text(ctx, COARSE ? msg.replace(/click/g, 'tap') : msg, v.w / 2, v.h - 6, 'rgba(132,148,159,.8)', 'center');
};
let hinted = 0;
function hintEdit() {
  if (performance.now() - hinted < 15000) return;
  hinted = performance.now();
  toast('Turn on "Edit points" (top of the graph) to move points.');
}
const rev = (arr) => [...arr].reverse();
const slopeAt = (xs, ys, xq, e = 0.4) => (lerpAt(xs, ys, xq + e) - lerpAt(xs, ys, xq - e)) / (2 * e);
const scrubX = (board) => clip(state.scrub ?? board.params.length / 2 + board.params.wide_point_offset, 0.5, board.params.length - 0.5);
const whereText = (x, L) => (x > L / 2 ? `${fracIn(L - x)}″ from nose` : `${fracIn(x)}″ from tail`);

/** Full outline of a section (from sectionAt): right deck, right bottom, then the left half. `step` thins the points. */
function sectionOutline(s, anchors = true, step = 1) {
  const pick = (arr) => arr.filter((_, i) => i % step === 0 || i === arr.length - 1);
  const dy = pick(anchors ? s.deck.y : s.deck.y0), dz = pick(anchors ? s.deck.z : s.deck.z0);
  const by = pick(anchors ? s.bottom.y : s.bottom.y0), bz = pick(anchors ? s.bottom.z : s.bottom.z0);
  const X = [...dy, ...rev(by)], Z = [...dz, ...rev(bz)];     // stringer on the deck -> rail apex -> stringer on the bottom
  return { X: [...X, ...rev(X).map((q) => -q)], Z: [...Z, ...rev(Z)], d: dz, b: bz };
}

/* A handle = slope + two arm lengths, wherever it is kept: on an anchor point [x, offset, slope, left, right],
   on an added measurement (hw / hr / ht = [slope, left, right]) or on a 12" / center marker (params.handles). */
const anchorHandle = (a) => ({
  id: a,
  set: (m, side, d) => { while (a.length < 5) a.push(null); if (m !== null) a[2] = m; a[side < 0 ? 3 : 4] = d; },
  reset: () => { a.length = 2; },
});
const tripleHandle = (id, get, put) => ({
  id,
  set: (m, side, d) => { let hd = get(); if (!hd) put(hd = [null, null, null]); if (m !== null) hd[0] = m; hd[side < 0 ? 1 : 2] = d; },
  reset: () => put(null),
});
const pinHandle = (name, key) => tripleHandle(`p|${name}|${key}`, () => state.params.handles[name][key],
  (hd) => { if (hd) state.params.handles[name][key] = hd; else delete state.params.handles[name][key]; });
const MARK_HANDLE = { outline: 'hw', rocker: 'hr', thickness: 'ht' };
const markHandle = (raw, name) => tripleHandle(`m|${state.params.marks.indexOf(raw)}|${name}`, () => raw[MARK_HANDLE[name]],
  (hd) => { if (hd) raw[MARK_HANDLE[name]] = hd; else delete raw[MARK_HANDLE[name]]; });

/**
 * The two handle arms of the selected point. (x0, y0) is the point on the graph; `res` the handle the
 * geometry is using now; H where a change is kept. Along the unit direction T a step of 1 in position
 * is `kx` graph units; across it (N) the drawn curve is base + k * offset, the base sloping S0.
 * `level` = the point must stay level (a wide / low / thick point), so only the arm lengths change.
 */
function drawArms(v, ctx, H, x0, y0, res, { S0, k, kx = 1, color, mMax = 3, aMin = 0.5, aMax = 60, level = false, T = [1, 0], N = [0, 1] }) {
  if (!prefs.edit || state.pt !== H.id || !res) return;
  const S = S0 + k * res.m;                             // graph height per unit of position
  for (const side of [-1, 1]) {
    const len0 = side < 0 ? res.aL : res.aR;
    if (!Number.isFinite(len0)) continue;
    // a short arm is drawn at least 16 px out, so it can be grabbed (dragging sets its real length)
    const dir = [kx * T[0] + S * N[0], kx * T[1] + S * N[1]], px = Math.hypot(dir[0] * v.s, dir[1] * v.s * (v.vex || 1));
    const len = px > 0 ? Math.max(len0, 16 / px) : len0;
    v.point(ctx, {
      x: x0 + side * len * dir[0], y: y0 + side * len * dir[1], kind: 'arm', color, ax: x0, ay: y0,
      drag: (wx, wy) => {
        const along = (wx - x0) * T[0] + (wy - y0) * T[1], across = (wx - x0) * N[0] + (wy - y0) * N[1];
        const d = Math.max((side * along) / kx, aMin);
        const dS = Math.max(d, 48 / (v.s * Math.max(kx, 1e-6)));      // the angle is read at least ~48 px out, so a short arm is not touchy
        H.set(level ? null : clip(((side * across) / dS - S0) / k, -mMax, mMax), side, clip(d, aMin, aMax));
      },
      remove: () => H.reset(),                          // double-click: back to the automatic handle
    });
  }
}
const armOf = (list, a) => list.find((r) => Math.abs(r.x - a[0]) < 1e-6);
/** A measurement square. `apply(wx, wy)` receives the pointer in board inches. */
const station = (v, ctx, x, y, color, apply, id = null) =>
  v.point(ctx, { x, y, kind: 'station', color, locked: prefs.fix, drag: prefs.fix ? null : apply,
    on: id !== null && state.pt === id, select: id === null ? null : () => { state.pt = id; } });
const rawMark = (r) => state.params.marks.find((q) => q.pos === r.pos && q.from === r.from);
const markPos = (raw, wx) => { const L = state.board.params.length, x = clip(snap(wx, 0.25), 1.25, L - 1.25); raw.pos = raw.from === 'nose' ? L - x : raw.from === 'center' ? x - L / 2 : x; };

/* ---- control points (Shape3D style): the outline, the rocker and the deck ---- */
const PTS_KEYS = ['length', 'width', 'nose_width_12', 'tail_width_12', 'tail_block_width', 'wide_point_offset'];
const ROCKER_KEYS = ['tail_rocker', 'nose_rocker', 'tail_rocker_12', 'nose_rocker_12', 'rocker_low_point'];
const DECK_KEYS = ['thickness', 'tail_thickness', 'nose_thickness', 'tail_thickness_12', 'nose_thickness_12', 'thickness_point_offset'];
const PROFILE_KEYS = [...ROCKER_KEYS, ...DECK_KEYS];
const armEnd = (o, side) => (side > 0 ? [o.x + o.lR * Math.cos(o.aR), o.y + o.lR * Math.sin(o.aR)] : [o.x - o.lL * Math.cos(o.aL), o.y - o.lL * Math.sin(o.aL)]);
/** Move every point and both its arm ends through f([x, y]) -> [x, y]; smooth points stay smooth, the wide (or low)
 *  point stays level. */
function warpPts(pts, f, outline = true) {
  for (const o of pts) {
    const P0 = f([o.x, o.y]), A = f(armEnd(o, -1)), B = f(armEnd(o, 1));
    o.x = P0[0]; o.y = outline ? Math.max(P0[1], 0) : P0[1];
    o.lL = Math.hypot(o.x - A[0], o.y - A[1]); o.lR = Math.hypot(B[0] - o.x, B[1] - o.y);
    if (o.lL > 1e-9) o.aL = Math.atan2(o.y - A[1], o.x - A[0]);
    if (o.lR > 1e-9) o.aR = Math.atan2(B[1] - o.y, B[0] - o.x);
    if (!o.c) { const a = o.lL > 1e-9 && o.lR > 1e-9 ? Math.atan2(Math.sin(o.aL) + Math.sin(o.aR), Math.cos(o.aL) + Math.cos(o.aR)) : o.lR > 1e-9 ? o.aR : o.aL; o.aL = o.aR = a; }
    if (o.m === 'w') o.aL = o.aR = 0;
  }
  pts[0].x = 0; if (outline) pts[pts.length - 1].y = 0;
}
const ptsY = (pts, xq) => { const [X, Y] = ptsPolyline(pts, 200); return lerpAt(X, Y, xq); };
const ptsHalf = (P, xq) => ptsY(P.outline_pts, xq);
function ptsExt(pts, sgn = 1) { const [X, Y] = ptsPolyline(pts, 200); let i = 0; for (let j = 1; j < Y.length; j++) if (sgn * Y[j] > sgn * Y[i]) i = j; return [X[i], Y[i]]; }
const ptsWidest = (P) => ptsExt(P.outline_pts, 1);
/** Older control points (and ones just made) get their measured points marked: the wide (or low) point, and the
 *  points 12" from each end. */
function tagPts(pts, L, sgn) {
  const inner = pts.slice(1, -1);
  if (sgn && inner.length && !pts.some((o) => o.m === 'w')) {
    let b = inner[0]; for (const o of inner) if (sgn * o.y > sgn * b.y) b = o;
    if (!b.m) b.m = 'w';
  }
  for (const [m, xq] of [['t12', 12], ['n12', L - 12]]) if (!pts.some((o) => o.m === m)) { const b = inner.find((o) => !o.m && Math.abs(o.x - xq) < 0.3); if (b) b.m = m; }
}
const bell = (xq, xc, R) => { const u = Math.abs(xq - xc) / Math.max(R, 1e-6); return u >= 1 ? 0 : (1 - u * u) ** 2; };
/** A measurement typed in while a curve is control points: the points move to give it (like Shape3D's scale and move
 *  commands). Width and length scale the whole outline; a 12" width, the tail block, a rocker or a thickness move the
 *  points near it, easing out over a foot or so. Rocker moves the deck with it, so the thickness stays. */
function ptsSetMeasure(P, key, v) {
  const L = P.length;
  if (PTS_KEYS.includes(key)) {
    const pts = P.outline_pts;
    if (key === 'width') { const [, hw] = ptsWidest(P), k = v / 2 / Math.max(hw, 1e-6); warpPts(pts, ([x, y]) => [x, y * k]); return; }
    if (key === 'length') { const k = v / L; warpPts(pts, ([x, y]) => [x * k, y]); if (P.rocker_pts) { warpPts(P.rocker_pts, ([x, y]) => [x * k, y], false); warpPts(P.deck_pts, ([x, y]) => [x * k, y], false); } return; }
    if (key === 'tail_block_width') { const d = v / 2 - pts[0].y; warpPts(pts, ([x, y]) => [x, y + d * bell(x, 0, 12)]); return; }
    if (key === 'nose_width_12' || key === 'tail_width_12') {
      const xc = key === 'nose_width_12' ? L - 12 : 12;
      for (let it = 0; it < 4; it++) { const d = v / 2 - ptsHalf(P, xc); if (Math.abs(d) < 1e-4) break; warpPts(pts, ([x, y]) => [x, y + d * bell(x, xc, 12)]); }
      return;
    }
    if (key === 'wide_point_offset') xWarp(pts, 1, L / 2 + v, L, true);
    return;
  }
  const R = P.rocker_pts, D = P.deck_pts, zb = (xq) => ptsY(R, xq), th = (xq) => ptsY(D, xq) - zb(xq);
  const lift = (both, xc, rad, d) => { const f = ([x, y]) => [x, y + d * bell(x, xc, rad)]; if (both) warpPts(R, f, false); warpPts(D, f, false); };
  const ends = { tail_rocker: [0, true], nose_rocker: [L, true], tail_rocker_12: [12, true], nose_rocker_12: [L - 12, true],
    tail_thickness: [0, false], nose_thickness: [L, false], tail_thickness_12: [12, false], nose_thickness_12: [L - 12, false] };
  if (ends[key]) {
    const [xc, rock] = ends[key];
    for (let it = 0; it < 4; it++) { const d = v - (rock ? zb(xc) : th(xc)); if (Math.abs(d) < 1e-4) break; lift(rock, xc, 12, d); }
    return;
  }
  if (key === 'rocker_low_point') { xWarp(R, -1, L / 2 + v, L, false); return; }
  if (key === 'thickness_point_offset') { thickWarp(D, R, L / 2 + v, L); return; }
  if (key === 'thickness') {
    for (let it = 0; it < 6; it++) {
      const xt = thickAt(D, R, L), d = v - th(xt); if (Math.abs(d) < 1e-4) break;
      warpPts(D, ([x, y]) => [x, y + d * bell(x, xt, x < xt ? Math.max(xt - 12, 2) : Math.max(L - 12 - xt, 2))], false);
    }
  }
}
/** Slide the points along the board so the wide (sgn 1) or low (sgn -1) point lands at xt; the ends stay put. */
function xWarp(pts, sgn, xt, L, outline) {
  for (let it = 0; it < 4; it++) {
    const [xw] = ptsExt(pts, sgn), d = xt - xw; if (Math.abs(d) < 0.02) break;
    warpPts(pts, ([x, y]) => [x + d * (x <= xw ? x / Math.max(xw, 1e-6) : (L - x) / Math.max(L - xw, 1e-6)) ** 1.5, y], outline);
  }
}
function thickAt(D, R, L) { let b = 0, bt = -Infinity; for (let i = 0; i <= 200; i++) { const xq = (L * i) / 200, t = ptsY(D, xq) - ptsY(R, xq); if (t > bt) { bt = t; b = xq; } } return b; }
function thickWarp(D, R, xt, L) {
  for (let it = 0; it < 4; it++) {
    const xw = thickAt(D, R, L), d = xt - xw; if (Math.abs(d) < 0.05) break;
    const zb = (xq) => ptsY(R, xq);           // move the deck's thickness, not its height, along the board
    warpPts(D, ([x, y]) => { const nx = x + d * (x <= xw ? x / Math.max(xw, 1e-6) : (L - x) / Math.max(L - xw, 1e-6)) ** 1.5; return [nx, y - zb(x) + zb(nx)]; }, false);
  }
}
/** Fit control points to the board as it is now: the outline ('plan') and / or the rocker and deck ('profile'). */
function fitPtsNow(P, b, which) {
  const p = b.params;
  // the outline's points are the outline without wings (the wings go on top of them)
  const pr = which.includes('plan') && !P.outline_pts && P.wings ? buildBoard({ ...P, wings: false })._profiles : b._profiles;
  if (which.includes('plan') && !P.outline_pts) {
    // fitted, then faired: the bend changes evenly along the board and the outline only ever curves one way
    P.outline_pts = fitOutlinePts(pr.x, pr.h, p.length, { corners: p.tail_type === 'diamond' ? [p.diamond_depth] : [], pointed: NOSE_TYPES[p.nose_type] < 1.9 });
    // a new board: faired (even bend, curving one way); 12" widths nobody typed move with it, and are read back off
    // the faired outline
    if (state.fairNext) P.outline_pts = fairOutline(P.outline_pts, 1e-3, { freeY: state.fairFree || [], iters: 120 });
    P.anchors.outline = []; P.handles.outline = {};
    for (const r of P.marks || []) if (r.width !== undefined) r.width = null;
  }
  if (which.includes('sections') && !P.section_pts) {
    // sections are built from the settings; shaping one with control points (Edit here) adds its change on top
    P.section_pts = []; P.sec_v = 11;
  }
  if (which.includes('profile') && !P.rocker_pts) {
    const f = fitProfilePts(pr.x, pr.zb, pr.traw, p.length);
    P.rocker_pts = f.rocker; P.deck_pts = f.deck;
    P.anchors.rocker = []; P.anchors.thickness = []; P.handles.rocker = {}; P.handles.thickness = {};
    for (const r of P.marks || []) { if (r.rocker !== undefined) r.rocker = null; if (r.thickness !== undefined) r.thickness = null; }
  }
}
/** New boards, loaded designs, traces and imports start as control points, unless they were switched off. */
function autoPts(P) {
  const off = {}, which = [];                        // control points always (pts_off from round 25 / 26 is no longer used)
  if (!P.outline_pts && !off.plan) which.push('plan');
  if (!P.rocker_pts && !off.profile) which.push('profile');
  try {
    if (which.length) fitPtsNow(P, buildBoard(P), which);
    if (!P.section_pts) fitPtsNow(P, buildBoard(P), ['sections']);
  } catch (e) { console.error(e); }
}
function togglePts(name) {
  const P = state.params, b = state.board, prof = name === 'profile';
  P.pts_off = { ...(P.pts_off || {}) };
  if (name === 'sections') {
    if (P.section_pts) { delete P.section_pts; P.pts_off.sections = true; toast('The sections are built from the rail and bottom settings again (undo brings the control points back).'); }
    else { delete P.pts_off.sections; fitPtsNow(P, b, ['sections']); if (!prefs.edit) { prefs.edit = true; savePrefs(); syncPanelTools(); } toast(`The sections are ${P.section_pts.length} sections of ${P.section_pts[0].pts.length} control points, blended along the board. Pick one under the Sections graph.`); }
    state.pt = null; syncPtsButtons(); saveLocal(); schedule(); return;
  }
  if (prof ? P.rocker_pts : P.outline_pts) {        // back to measurements: the readouts become the typed numbers
    if (prof) { delete P.rocker_pts; delete P.deck_pts; P.anchors.rocker = []; P.anchors.thickness = []; P.handles.rocker = {}; P.handles.thickness = {}; }
    else { delete P.outline_pts; P.anchors.outline = []; P.handles.outline = {}; }
    P.pts_off[name] = true;
    toast(`The ${prof ? 'rocker and foil are' : 'outline is'} built from the measurements again (undo brings the control points back).`);
  } else {
    delete P.pts_off[name];
    fitPtsNow(P, b, [name]);
    if (!prefs.edit) { prefs.edit = true; savePrefs(); syncPanelTools(); }
    toast(prof ? `The rocker is ${P.rocker_pts.length} control points and the deck ${P.deck_pts.length}.` : `The outline is ${P.outline_pts.length} control points.`);
  }
  state.pt = null;
  syncPtsButtons();
  saveLocal(); schedule();
}
const ptsLists = () => [state.params.outline_pts, state.params.rocker_pts, state.params.deck_pts, ...(state.params.section_pts || []).map((c) => c.pts)].filter(Boolean);
function toggleCorner() {
  const o = state.pt, pts = ptsLists().find((l) => l.includes(o));
  if (!pts || o === pts[0] || o === pts[pts.length - 1] || ['w', 'ds', 'bs', 'apex'].includes(o.m)) return;
  o.c = !o.c;
  if (!o.c) { const a = Math.atan2(Math.sin(o.aL) + Math.sin(o.aR), Math.cos(o.aL) + Math.cos(o.aR)); o.aL = o.aR = a; }
  syncPtsButtons(); saveLocal(); schedule();
}
function syncPtsButtons() {
  const P = state.params;
  for (const [name, on] of [['plan', !!P.outline_pts], ['profile', !!P.rocker_pts], ['sections', !!P.section_pts]]) {
    const panel = document.querySelector(`.panel[data-panel="${name}"]`);
    const b = panel.querySelector('[data-act="pts"]'), c = panel.querySelector('[data-act="corner"]');
    if (b) b.classList.toggle('on', on);
    if (b) b.title = on ? 'On: control points with arms, like Shape3D. Click to go back to building the curves from the measurements.' : 'Edit as control points with arms, like Shape3D (the measurements become readouts)';
    const o = state.pt, pts = (name === 'plan' ? [P.outline_pts] : name === 'profile' ? [P.rocker_pts, P.deck_pts] : (P.section_pts || []).map((c) => c.pts)).find((l) => l && l.includes(o));
    const sel = pts && o !== pts[0] && o !== pts[pts.length - 1] && !['w', 'ds', 'bs', 'apex'].includes(o.m);
    if (c) { c.hidden = !sel; if (sel) c.textContent = o.c ? 'Make smooth' : 'Make corner'; }
  }
}
/** Draw and edit one curve of control points.
 *  cfg: L, sgn (1: no point goes wider than the wide point, -1: none lower than the low point, 0: no such point),
 *  mirror (the outline: shown on both rails), outline (the nose end sits at 0), tf / inv (raw <-> drawn, for a deck
 *  shown with the volume lock's scaling), main (colour of a free point). With Fix dimensions on, the measured points
 *  (the wide or low point, 12" points, thickest point and the ends) can't be moved, only their arms turned. */
function drawPts(v, ctx, pts, cfg) {
  if (!prefs.edit) return;                          // looking, not editing: just the curves
  const { L, sgn = 0, mirror = false, outline = false } = cfg, n = pts.length, fix = prefs.fix;
  const tf = cfg.tf || ((x, y) => [x, y]), inv = cfg.inv || ((x, y) => [x, y]);
  tagPts(pts, L, sgn);
  const W = sgn ? pts.find((o) => o.m === 'w') : null;
  const redo = () => syncPtsButtons();
  const ends = (o) => [armEnd(o, -1), armEnd(o, 1)];
  // nothing but the wide (low) point gets past it: the curve stays inside its points and arm ends, so the widest spot
  // stays at that point
  const EPS = 0.02, lim = () => W.y - sgn * EPS;          // a hair inside, so there is never a tie for the widest spot
  const bound0 = (y) => (!W ? y : sgn > 0 ? Math.min(y, lim()) : Math.max(y, lim()));
  const bound = (y, x) => { let q = bound0(y); if (cfg.ceil) q = Math.min(q, cfg.ceil(x)); if (cfg.floor) q = Math.max(q, cfg.floor(x)); return q; };
  const fitArms = (o) => {
    if (!W || o === W) return;
    for (const side of [-1, 1]) {
      const a = side < 0 ? o.aL : o.aR, s = side * Math.sin(a) * sgn, len = side < 0 ? o.lL : o.lR;
      if (s > 1e-6) { const m = Math.max((sgn * (lim() - o.y)) / s, 0); if (len > m) { if (side < 0) o.lL = m; else o.lR = m; } }
    }
  };
  const lockedPt = (o, i) => (outline && i === n - 1) || (fix && (i === 0 || i === n - 1 || !!o.m));
  const colorOf = (o, i) => (o.m === 'w' || o.m === 'thick' ? COLORS.accent : i === 0 || o.m === 't12' ? COLORS.warm : i === n - 1 || o.m === 'n12' ? COLORS.sand : o.c ? COLORS.warm : cfg.main || COLORS.foam);
  for (const o of pts) {
    const i = pts.indexOf(o);
    for (const side of [-1, 1]) {
      if ((side < 0 && i === 0) || (side > 0 && i === n - 1)) continue;
      const len = side < 0 ? o.lL : o.lR, a = side < 0 ? o.aL : o.aR;
      const raw = [o.x + side * len * Math.cos(a), o.y + side * len * Math.sin(a)], q = tf(...raw), c0 = tf(o.x, o.y);
      // a very short arm is drawn a little way out so it can be caught
      const px = Math.hypot((q[0] - c0[0]) * v.s, (q[1] - c0[1]) * v.s * (v.vex || 1)), k = px < 14 && px > 1e-9 ? 14 / px : 1;
      const ex = px > 1e-9 ? c0[0] + (q[0] - c0[0]) * k : c0[0] + (side * 14) / v.s, ey = px > 1e-9 ? c0[1] + (q[1] - c0[1]) * k : c0[1];
      v.point(ctx, { x: ex, y: ey, kind: 'arm', color: o === state.pt ? COLORS.accent : 'rgba(223,231,236,.55)', ax: c0[0], ay: c0[1],
        select: () => { state.pt = o; redo(); },
        drag: (wx, wy) => {
          const [rx, ry0] = inv(wx, mirror ? Math.abs(wy) : wy), ry = o === W ? o.y : bound(ry0, rx);
          // arms point along the board (never back on themselves) and reach most of the way to the next point at most
          const dx = Math.max(side * (rx - o.x), 0), dy = side * (ry - o.y), ang = o === W ? 0 : Math.atan2(dy, dx);
          const nb = pts[i + side], gap = nb ? Math.abs(nb.x - o.x) : Infinity, c = Math.cos(ang);
          const d = Math.min(Math.hypot(dx, dy), c > 1e-6 ? (0.95 * gap) / c : Infinity);
          if (side < 0) { o.aL = ang; o.lL = d; } else { o.aR = ang; o.lR = d; }
          if (!o.c) { o.aL = o.aR = ang; fitArms(o); }
        } });
    }
  }
  pts.forEach((o, i) => {
    const end = i === 0 || i === n - 1, locked = lockedPt(o, i), [dx, dy] = tf(o.x, o.y);
    v.point(ctx, { x: dx, y: dy, kind: end || o.m ? 'station' : 'anchor', color: colorOf(o, i), locked,
      on: state.pt === o, select: () => { state.pt = o; redo(); },
      drag: locked ? null : (wx, wy) => {
        const [rx, ry] = inv(wx, mirror ? Math.abs(wy) : wy);
        // the 12" points stay 12" from the ends (they are the 12" measurements)
        if (i > 0 && i < n - 1 && o.m !== 't12' && o.m !== 'n12') o.x = clip(rx, pts[i - 1].x + 0.25, pts[i + 1].x - 0.25);
        let y = outline ? Math.max(ry, 0) : ry;
        if (o === W) {                                    // the wide point stays the widest: it can't go inside another point
          for (const q of pts) if (q !== W) for (const e of [[q.x, q.y], ...ends(q)]) y = sgn > 0 ? Math.max(y, e[1] + EPS) : Math.min(y, e[1] - EPS);
        } else y = bound(y, o.x);
        o.y = y; fitArms(o);
      },
      remove: end || o.m ? null : () => { dropFrom(pts, o); if (state.pt === o) state.pt = null; redo(); } });
    if (mirror) v.point(ctx, { x: dx, y: -dy, kind: 'anchor', color: COLORS.foam, ghost: true });
  });
  // click the line to add a point there: the Bezier is split at that spot, so the shape doesn't change
  v.curves.push({
    at: (wx, wy) => (wx < 0.3 || wx > L - 0.3 ? null : (mirror && wy < 0 ? -1 : 1) * tf(wx, ptsY(pts, wx))[1]),
    add: (wx) => {
      let i = 0; while (i < n - 2 && pts[i + 1].x < wx) i++;
      const a = pts[i], b = pts[i + 1], P0 = [a.x, a.y], P1 = armEnd(a, 1), P2 = armEnd(b, -1), P3 = [b.x, b.y];
      const X = (t) => { const u = 1 - t; return u * u * u * P0[0] + 3 * u * u * t * P1[0] + 3 * u * t * t * P2[0] + t * t * t * P3[0]; };
      let lo = 0, hi = 1; for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (X(m) < wx) lo = m; else hi = m; }
      const t = (lo + hi) / 2, mix = (p, q) => [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
      const A = mix(P0, P1), B = mix(P1, P2), C = mix(P2, P3), D = mix(A, B), E = mix(B, C), F = mix(D, E);
      a.lR = Math.hypot(A[0] - P0[0], A[1] - P0[1]); b.lL = Math.hypot(P3[0] - C[0], P3[1] - C[1]);
      const ang = Math.atan2(E[1] - D[1], E[0] - D[0]);
      const o = { x: F[0], y: F[1], aL: ang, lL: Math.hypot(F[0] - D[0], F[1] - D[1]), aR: ang, lR: Math.hypot(E[0] - F[0], E[1] - F[1]), c: false };
      pts.splice(i + 1, 0, o);
      state.pt = o; redo();
      return { fn: (wx2, wy2) => { const [rx, ry] = inv(wx2, mirror ? Math.abs(wy2) : wy2); o.x = clip(rx, pts[i].x + 0.25, pts[i + 2].x - 0.25); o.y = bound(outline ? Math.max(ry, 0) : ry, o.x); fitArms(o); }, undo: () => dropFrom(pts, o) };
    },
  });
}
function drawPlanPts(v, ctx, data) {
  drawPts(v, ctx, state.params.outline_pts, { L: data.params.length, sgn: 1, mirror: true, outline: true });
  if (!prefs.edit || !data.params.wings) return;
  // each wing's two corners and their arms: the outer corner slides the wing up and down the rail, the inner one sets
  // its depth and how long the cut is, the arms curve the cut
  const P = state.params, { x, h } = data.curves.outline, hAt = (q) => lerpAt(x, h, q);
  const wl = (P.wing_list = Array.isArray(P.wing_list) ? P.wing_list : []);
  const own = (i) => (wl[i] = wl[i] || {});
  const redo = () => syncPtsButtons();
  const done = () => { saveLocal(); schedule(); };
  for (const w of wingList(data.params)) {
    const P0 = [w.xi, hAt(w.xi)], P3 = [w.xo, hAt(w.xo)], B = wingCut(w, P0, P3);
    // each corner works like any other control point: click to pick it (its arm lights up), drag it, drag its arm
    // (a very short arm is drawn a little way out so it can be caught), double-click to put the wing back to the sliders
    const idO = `wing${w.i}o`, idI = `wing${w.i}i`, reset = () => { wl[w.i] = {}; if (state.pt === idO || state.pt === idI) state.pt = null; redo(); done(); };
    const corners = [
      [idO, P3, (wx) => { const o = own(w.i), base = data.params.wing_pos + w.i * data.params.wing_spacing; o.dp = clip(wx, 2, data.params.length / 2) - base; }],
      [idI, P0, (wx, wy) => { const o = own(w.i), base = ptsY(P.outline_pts, clip(wx, 0, w.xo)); o.len = clip(w.xo - wx, 0.125, w.xo - 0.5); o.d = clip(base - Math.abs(wy), 0.0625, 2); }],
    ];
    for (const sg of [1, -1]) {
      const g = sg < 0;
      for (const [id, c] of corners.map(([id2, c2]) => [id2, c2])) v.point(ctx, { x: c[0], y: sg * c[1], kind: g ? 'anchor' : 'station', color: g ? COLORS.foam : COLORS.warm, ghost: g, ...(g ? {} : {
        on: state.pt === id, select: () => { state.pt = id; redo(); },
        drag: (wx, wy) => { corners.find((q) => q[0] === id)[2](wx, wy); state.pt = id; done(); }, remove: reset }) });
    }
    // arms: the inner corner's toward the cut, the outer corner's back down it; they never point back past their corner
    for (const [k, id, corner, endP, dir] of [['i', idI, P0, B[1], 1], ['o', idO, P3, B[2], -1]]) {
      const c0 = corner, px = Math.hypot((endP[0] - c0[0]) * v.s, (endP[1] - c0[1]) * v.s * (v.vex || 1)), m = px < 14 && px > 1e-9 ? 14 / px : 1;
      const ex = px > 1e-9 ? c0[0] + (endP[0] - c0[0]) * m : c0[0] + (dir * 14) / v.s, ey = px > 1e-9 ? c0[1] + (endP[1] - c0[1]) * m : c0[1];
      v.point(ctx, { x: ex, y: ey, kind: 'arm', color: state.pt === id ? COLORS.accent : 'rgba(223,231,236,.55)', ax: c0[0], ay: c0[1],
        select: () => { state.pt = id; redo(); },
        drag: (wx, wy) => {
          const o = own(w.i), gap = Math.abs(P3[0] - P0[0]);
          const dx = Math.max(dir * (wx - c0[0]), 0), dy = Math.abs(wy) - c0[1], ang = Math.atan2(dy, dx), cs = Math.cos(ang);
          o['a' + k] = dir > 0 ? ang : Math.PI - ang; o['l' + k] = Math.min(Math.hypot(dx, dy), cs > 1e-6 ? (0.95 * gap) / cs : Infinity);
          state.pt = id; done();
        } });
    }
  }
}
/** The rocker (bottom) and the deck as control points. The deck points are where the deck is before the volume lock
 *  scales the thickness; they are drawn scaled, on the deck line. */
function drawProfilePts(v, ctx, data) {
  const P = state.params, L = data.params.length, sc = data.thickness_scale || 1, R = P.rocker_pts;
  const zb = (xq) => ptsY(R, clip(xq, 0, L)), dk = (xq) => ptsY(P.deck_pts, clip(xq, 0, L));
  drawPts(v, ctx, R, { L, sgn: -1, main: COLORS.accent, ceil: (xq) => dk(xq) - 0.25 });
  drawPts(v, ctx, P.deck_pts, { L, sgn: 0, main: COLORS.foam, floor: (xq) => zb(xq) + 0.25,
    tf: sc === 1 ? null : (x, y) => [x, zb(x) + sc * (y - zb(x))], inv: sc === 1 ? null : (x, y) => [x, zb(x) + (y - zb(x)) / sc] });
}

/* ---- sections as control points (Shape3D's couples) ---------------------- */
const secPts = () => state.params.section_pts;
/** Edited sections of control points, drawn like edited slices (highlighted in the graphs and the skeleton). */
const edSecs = (p) => (p.section_pts || []).filter((c) => c.e).map((c) => ({ x: c.x, edited: true }));
/** Open an edited section from its orange line (Plan or Profile): its points come up in Sections, where Restore
 *  takes back what was changed there. */
function openEditedSec(x) {
  const c = (state.params.section_pts || []).find((q) => Math.abs(q.x - x) < 1e-6);
  if (!c) return;
  secDone(); state.secSel = c.x; state.scrub = c.x; state.pt = null;
  if (!prefs.edit) { prefs.edit = true; savePrefs(); syncPanelTools(); }
  saveLocal(); schedule();
}
/** A grab handle on an edited section's orange line: click it to open that section. */
function edSecHandle(v, ctx, x, y) {
  v.point(ctx, { x, y, kind: 'slice', color: EDITED_COLOR, view: true, light: true, on: state.secSel != null && Math.abs(x - state.secSel) < 1e-6, select: () => openEditedSec(x) });
}
/** The section of control points at the scrub position, if there is one there. */
const secAtScrub = (data) => { const sp = secPts(), x = scrubX(data); return sp ? sp.findIndex((c) => Math.abs(c.x - x) < 0.13) : -1; };
const unwrapNear = (a, ref) => { while (a - ref > Math.PI) a -= 2 * Math.PI; while (a - ref < -Math.PI) a += 2 * Math.PI; return a; };
/** Split segment i of every section at t (the de Casteljau split, so no section changes shape): the sections keep
 *  the same points, as Shape3D's couples do. Returns the new point of section ci. */
function secSplit(i, t, ci) {
  let mine = null;
  secPts().forEach((c, k) => {
    if (k !== ci) return;                                // sections can have their own points now
    const a = c.pts[i], b = c.pts[i + 1], P0 = [a.x, a.y], P1 = armEnd(a, 1), P2 = armEnd(b, -1), P3 = [b.x, b.y];
    const mix = (p, q) => [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
    const A = mix(P0, P1), B = mix(P1, P2), C = mix(P2, P3), D = mix(A, B), E = mix(B, C), F = mix(D, E);
    a.lR = Math.hypot(A[0] - P0[0], A[1] - P0[1]); b.lL = Math.hypot(P3[0] - C[0], P3[1] - C[1]);
    const ang = unwrapNear(Math.atan2(E[1] - D[1], E[0] - D[0]), a.aR);
    const o = { x: F[0], y: F[1], aL: ang, lL: Math.hypot(F[0] - D[0], F[1] - D[1]), aR: ang, lR: Math.hypot(E[0] - F[0], E[1] - F[1]), c: false };
    c.pts.splice(i + 1, 0, o);
    if (k === ci) mine = o;
  });
  return mine;
}
function drawSecPts(v, ctx, data, s) {
  const sp = secPts(), cur = secSel(), ci = sp.indexOf(cur);
  if (ci < 0 || !prefs.edit) return false;
  const mark = () => { cur.e = true; };
  const pts = sp[ci].pts, n = pts.length, yi = Math.max(s.yin || 0, 0), w = Math.max(s.h - yi, 1e-6), t = Math.max(s.t, 1e-6);
  const tf = (u, q) => [yi + u * w, q * t], inv = (X, Z) => [(Math.abs(X) - yi) / w, Z / t];
  const redo = () => syncPtsButtons();
  const fixedDir = (o) => (o.m === 'ds' ? 0 : o.m === 'bs' ? Math.PI : o.m === 'apex' ? -Math.PI / 2 : null);
  // a soft rail here (Hard edge unticked for this end): the tuck point is a smooth point like any other, never a corner
  if ((s.shape?.hard ?? 0) <= 0.5) for (const o of pts) if (o.m === 'edge' && o.c) {
    const a = Math.atan2(Math.sin(o.aL) + Math.sin(o.aR), Math.cos(o.aL) + Math.cos(o.aR));
    o.aL = unwrapNear(a, o.aL); o.aR = o.aL; o.c = false; cur.e = true;
  }
  // an arm never reaches past the next point along the line, nor out past the outline: longer arms make the line loop
  // back on itself (the wrinkles at the tuck and apex)
  const chord = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const armCap = (o, side) => {
    const i = pts.indexOf(o), nb = pts[i + side]; if (!nb) return Infinity;
    const a = side < 0 ? o.aL : o.aR, dx = side * Math.cos(a);
    let cap = 0.9 * chord(o, nb);
    if (dx > 1e-6) cap = Math.min(cap, Math.max((1 - o.x) / dx, 0));      // stays inside the outline
    return cap;
  };
  const capArms = (o) => { o.lL = Math.min(o.lL, armCap(o, -1)); o.lR = Math.min(o.lR, armCap(o, 1)); };
  pts.forEach((o, i) => {
    for (const side of [-1, 1]) {
      if ((side < 0 && i === 0) || (side > 0 && i === n - 1)) continue;
      const c0 = tf(o.x, o.y), q = tf(...armEnd(o, side));
      const px = Math.hypot((q[0] - c0[0]) * v.s, (q[1] - c0[1]) * v.s * (v.vex || 1)), k = px < 14 && px > 1e-9 ? 14 / px : 1;
      v.point(ctx, { x: c0[0] + (q[0] - c0[0]) * k, y: c0[1] + (q[1] - c0[1]) * k, kind: 'arm', color: o === state.pt ? COLORS.accent : 'rgba(223,231,236,.55)', ax: c0[0], ay: c0[1],
        select: () => { state.pt = o; redo(); },
        drag: (wx, wz) => {
          const E = inv(wx, wz), dx = side * (E[0] - o.x), dy = side * (E[1] - o.y), f = fixedDir(o);
          const old = side < 0 ? o.aL : o.aR;
          let ang = f !== null ? old : unwrapNear(Math.atan2(dy, dx), old);
          const len = f !== null ? Math.max(dx * Math.cos(ang) + dy * Math.sin(ang), 0) : Math.hypot(dx, dy);
          if (side < 0) { o.aL = ang; o.lL = len; } else { o.aR = ang; o.lR = len; }
          if (!o.c) { o.aL = o.aR = ang; }
          capArms(o);
          mark();
        } });
    }
  });
  pts.forEach((o, i) => {
    const [X, Z] = tf(o.x, o.y), tagged = !!o.m;
    v.point(ctx, { x: X, y: Z, kind: tagged ? 'station' : 'anchor', color: o.m === 'apex' ? COLORS.accent : o.m === 'edge' ? COLORS.warm : o.m ? COLORS.sand : o.c ? COLORS.warm : COLORS.foam,
      locked: o.m === 'ds', on: state.pt === o, select: () => { state.pt = o; redo(); },
      drag: o.m === 'ds' ? null : (wx, wz) => {
        const [u, q] = inv(wx, wz), pv = pts[i - 1], nx = pts[i + 1];
        const c0 = [pv ? chord(o, pv) : 0, nx ? chord(o, nx) : 0], gy0 = [pv ? pv.y - o.y : 0, nx ? o.y - nx.y : 0];
        if (o.m !== 'bs' && o.m !== 'apex') o.x = clip(u, 0, o.m === 'edge' ? 0.995 : 1);   // the apex stays on the outline, the stringer on the stringer
        let lo = -0.4, hi = o.m === 'bs' ? 0.6 : o.m === 'apex' ? 0.98 : 1.4;
        // the tuck (edge) stays below the apex and the apex above it, so the rail can't fold over itself
        const ap = pts.find((q2) => q2.m === 'apex'), ed = pts.find((q2) => q2.m === 'edge');
        if (o.m === 'edge' && ap) hi = Math.min(hi, ap.y - 0.01);
        if (o.m === 'apex' && ed) lo = Math.max(lo, ed.y + 0.01);
        o.y = clip(q, lo, Math.max(hi, lo));
        // the arms on either side stretch and shrink with the distance to the next points, so moving a point never
        // leaves an arm longer than its stretch of line
        const c1 = [pv ? chord(o, pv) : 0, nx ? chord(o, nx) : 0], k = (j) => (c0[j] > 1e-6 ? c1[j] / c0[j] : 1);
        // the apex's own arms run straight up and down, so they go with the height to the points either side (a chord,
        // mostly across, hardly changes as the apex moves, and a long arm left on a short drop stands the rail up
        // straight through the apex), held to about half that height so the rail rolls round the apex
        const gy1 = [pv ? pv.y - o.y : 0, nx ? o.y - nx.y : 0], apexK = [0, 1].map((j) => (gy0[j] > 1e-6 && gy1[j] > 0 ? gy1[j] / gy0[j] : 1));
        if (pv) { o.lL *= o.m === 'apex' ? apexK[0] : k(0); pv.lR *= k(0); capArms(pv); }
        if (nx) { o.lR *= o.m === 'apex' ? apexK[1] : k(1); nx.lL *= k(1); capArms(nx); }
        capArms(o);
        if (o.m === 'apex') secApexArms(pts);
        mark();
      },
      remove: tagged ? null : () => { pts.splice(i, 1); mark(); if (state.pt === o) state.pt = null; redo(); } });
    v.point(ctx, { x: -X, y: Z, kind: 'anchor', color: COLORS.foam, ghost: true });
  });
  // click the line to add a point: it goes into every section, at the same spot along its line
  const dense = () => { const out = []; for (let i = 0; i < n - 1; i++) for (let k = 0; k <= 24; k++) { const P0 = [pts[i].x, pts[i].y], P1 = armEnd(pts[i], 1), P2 = armEnd(pts[i + 1], -1), P3 = [pts[i + 1].x, pts[i + 1].y], tt = k / 24, uu = 1 - tt;
    const u = uu * uu * uu * P0[0] + 3 * uu * uu * tt * P1[0] + 3 * uu * tt * tt * P2[0] + tt * tt * tt * P3[0], q = uu * uu * uu * P0[1] + 3 * uu * uu * tt * P1[1] + 3 * uu * tt * tt * P2[1] + tt * tt * tt * P3[1];
    out.push([i, tt, ...tf(u, q)]); } return out; };
  const nearest = (wx, wz) => { let b = null, bd = Infinity; for (const d of dense()) { const dd = Math.hypot((d[2] - Math.abs(wx)) * v.s, (d[3] - wz) * v.s * (v.vex || 1)); if (dd < bd) { bd = dd; b = d; } } return [b, bd]; };
  v.curves.push({
    dist: (wx, wz) => nearest(wx, wz)[1],
    add: (wx, wz) => {
      const [b] = nearest(wx, wz); if (!b || b[1] < 0.02 || b[1] > 0.98) return null;
      const o = secSplit(b[0], b[1], ci); state.pt = o; mark(); redo();
      return { fn: (wx2, wz2) => { const [u, q] = inv(wx2, wz2); o.x = clip(u, 0, 1); o.y = clip(q, -0.4, 1.4); },
        undo: () => { const j = sp[ci].pts.indexOf(o); if (j > 0) sp[ci].pts.splice(j, 1); } };
    },
  });
  return true;
}

/* ---- plan: the outline --------------------------------------------------- */
/** Expanded, a graph says which end is which, small at its edges (the tail on the left, or at the bottom when the
 *  graph stands on its nose on a phone), so the rocker reads the right way round. */
function endLabels(v, ctx, name) {
  if (state.focus !== name) return;
  ctx.save(); ctx.font = '10px "IBM Plex Mono", monospace';
  const y = v.rot ? v.h - 8 : v.h / 2;
  v.text(ctx, 'TAIL', v.rot ? 6 : 4, y, COLORS.muted, 'left');
  v.text(ctx, 'NOSE', v.w - (v.rot ? 6 : 4), y, COLORS.muted, 'right');
  ctx.restore();
}
function drawPlan(v, data) {
  const { x, h, yin } = data.curves.outline, p = data.params, P = state.params;
  const L = p.length, W = data.stats.width_in;
  const bl = state.blankShow?.line, bw = bl ? Math.max(...bl.half) : 0;
  const ctx = v.begin([Math.min(0, ...(bl ? bl.x : [0])), Math.max(L, ...(bl ? bl.x : [L])), -Math.max(W / 2, bw) - 1.5, Math.max(W / 2, bw) + 1.5]);
  endLabels(v, ctx, 'plan');
  if (state.photo && state.photoOn) drawPhoto(v, ctx, state.photo, 0.32);
  if (bl) {                                               // the picked blank's outline, where the board sits in it
    ctx.save(); ctx.setLineDash([6, 4]); ctx.strokeStyle = 'rgba(232,196,104,0.85)'; ctx.lineWidth = 1.3;
    v.path(ctx, [...bl.x, ...[...bl.x].reverse()], [...bl.half, ...[...bl.half].reverse().map((q) => -q)], true); ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = COLORS.line; ctx.lineWidth = 1;
  for (let gx = 0; gx <= L; gx += 12) { ctx.beginPath(); ctx.moveTo(v.X(gx), v.Y(-W / 2)); ctx.lineTo(v.X(gx), v.Y(W / 2)); ctx.stroke(); }

  const notch = [];
  for (let i = 0; i < x.length; i++) if (yin[i] > 0) notch.push(i);
  const rev = (a) => [...a].reverse();
  v.path(ctx, [...x, ...rev(x), ...notch.map((i) => x[i]), ...rev(notch).map((i) => x[i])],
    [...h, ...rev(h).map((q) => -q), ...notch.map((i) => -yin[i]), ...rev(notch).map((i) => yin[i])], true);
  ctx.fillStyle = 'rgba(243,239,230,0.08)'; ctx.fill();
  ctx.strokeStyle = COLORS.foam; ctx.lineWidth = 1.6; ctx.stroke();

  const s = data.curves.stringer;
  ctx.setLineDash([4, 4]); ctx.strokeStyle = COLORS.wood; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(v.X(s.x[0]), v.Y(0)); ctx.lineTo(v.X(s.x[s.x.length - 1]), v.Y(0)); ctx.stroke();
  // fin marks (pencil lines along each fin's base)
  ctx.setLineDash([]);
  if (state.board) {
    ctx.save(); ctx.strokeStyle = 'rgba(205,205,212,0.95)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    for (const [[xa, ya], [xb, yb]] of finBases(state.board, state.params.fins)) { ctx.beginPath(); ctx.moveTo(v.X(xa), v.Y(ya)); ctx.lineTo(v.X(xb), v.Y(yb)); ctx.stroke(); }
    ctx.restore();
  }

  // 12" stations and wide point
  const xw = L / 2 + p.wide_point_offset;
  const marks = [
    [12, `T12 ${fracIn(data.stats.tail_width_12_in)}″`, COLORS.warm],
    [L - 12, `N12 ${fracIn(data.stats.nose_width_12_in)}″`, COLORS.sand],
    [xw, `WP ${fracIn(W)}″`, COLORS.accent],
  ];
  for (const [mx, txt, col] of marks) {
    const half = lerpAt(x, h, mx);
    ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(v.X(mx), v.Y(-half)); ctx.lineTo(v.X(mx), v.Y(half)); ctx.stroke();
    v.text(ctx, txt, v.X(mx), v.Y(W / 2 + 0.6) - 3, col);
  }

  // bottom contour stations
  const SHORT = { flat: 'flat', concave: 'conc', roll: 'roll', double: 'dbl', concave_double: 'conc+dbl', vee: 'vee', vee_double: 'vee+dbl' };
  ctx.strokeStyle = COLORS.muted; ctx.lineWidth = 1;
  for (const r of p.bottom) {
    ctx.beginPath(); ctx.moveTo(v.X(r.x), v.Y(-W / 2 - 0.2)); ctx.lineTo(v.X(r.x), v.Y(-W / 2 - 0.2) + 5); ctx.stroke();
    if (v.s * 12 > 70) v.text(ctx, SHORT[r.type], v.X(r.x), v.Y(-W / 2 - 0.2) + 15, COLORS.muted);
  }

  // edited sections: an orange line across the board, click its handle to open that section
  for (const sl of edSecs(p)) {
    const half = lerpAt(x, h, sl.x), on = state.secSel != null && Math.abs(sl.x - state.secSel) < 1e-6;
    ctx.strokeStyle = EDITED_COLOR; ctx.globalAlpha = on ? 1 : 0.6; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(v.X(sl.x), v.Y(-half)); ctx.lineTo(v.X(sl.x), v.Y(half)); ctx.stroke(); ctx.globalAlpha = 1; ctx.lineWidth = 1;
    edSecHandle(v, ctx, sl.x, half);
  }

  // where the Sections view is looking
  if (state.sel === null) {
    const sx = scrubX(data), half = lerpAt(x, h, sx);
    ctx.strokeStyle = SLICE_COLOR; ctx.globalAlpha = 0.9; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(v.X(sx), v.Y(-half)); ctx.lineTo(v.X(sx), v.Y(half)); ctx.stroke(); ctx.globalAlpha = 1;
    v.point(ctx, { x: sx, y: -half, kind: 'scrub', color: SLICE_COLOR, view: true, light: true,
      drag: (wx) => { state.scrub = clip(snap(wx, 0.25), 0.5, state.board.params.length - 0.5); } });
  }

  // deck contours: a light band where each one is, its channels or step line drawn in
  for (const c of p.deck_contours || []) {
    const xs = [], hs = [];
    for (let i = 0; i <= 40; i++) { const xx = c.x0 + ((c.x1 - c.x0) * i) / 40; xs.push(xx); hs.push(lerpAt(x, h, xx)); }
    ctx.save(); ctx.fillStyle = 'rgba(201,163,106,0.10)'; ctx.strokeStyle = 'rgba(201,163,106,0.75)'; ctx.lineWidth = 1;
    v.path(ctx, [...xs, ...[...xs].reverse()], [...hs, ...[...hs].reverse().map((q) => -q)], true); ctx.fill();
    ctx.setLineDash([3, 3]);
    const lines = c.type === 'channels' ? Array.from({ length: c.count }, (_, i) => (q) => Math.min(c.pos + i * c.gap, 0.95 * q))
      : c.width ? [(q) => Math.min(c.width / 2, 0.95 * q)] : [];
    for (const f of lines) for (const sg of [1, -1]) { v.path(ctx, xs, hs.map((q) => sg * f(q))); ctx.stroke(); }
    ctx.restore();
  }

  // (cross sections are not drawn here: the Sections graph has its own mini map of them)
  ctx.setLineDash([]);

  if (P.outline_pts) {
    // concave and deck tools first: shaping one takes over the graph (its diamonds and dots), otherwise its outline shows
    if (drawTools(v, ctx, data)) { tip(v, ctx, 'shaping a tool: drag the diamonds to move its ends, the dots to move its edges · Esc when done'); return; }
    drawPlanPts(v, ctx, data);
    if (prefs.edit) tip(v, ctx, 'drag a point or the end of an arm · click the line to add a point · double-click a point to remove it');
    return;
  }
  // measurements
  const pq = data._profiles;
  const pinArms = (key, px, py, color) => {
    let res = pq.arms.outline.pins[key];
    if (res && key === 'tail') res = { ...res, aL: NaN };   // the tips only have an arm on the board's side
    if (res && key === 'nose') res = { ...res, aR: NaN };
    drawArms(v, ctx, pinHandle('outline', key), px, py, res, { S0: slopeAt(pq.x, pq.h0, px), k: 1, color, level: key === 'origin' });
  };
  station(v, ctx, 12, lerpAt(x, h, 12), COLORS.warm, (wx, wy) => setParam('tail_width_12', snap(2 * Math.abs(wy), 0.0625), 'graph'), 'p|outline|tail12');
  pinArms('tail12', 12, lerpAt(x, h, 12), COLORS.warm);
  station(v, ctx, L - 12, lerpAt(x, h, L - 12), COLORS.sand, (wx, wy) => setParam('nose_width_12', snap(2 * Math.abs(wy), 0.0625), 'graph'), 'p|outline|nose12');
  pinArms('nose12', L - 12, lerpAt(x, h, L - 12), COLORS.sand);
  station(v, ctx, xw, W / 2, COLORS.accent, (wx, wy) => {
    setParam('wide_point_offset', snap(wx - state.board.params.length / 2, 0.25), 'graph');
    setParam('width', snap(2 * Math.abs(wy), 0.125), 'graph');
  }, 'p|outline|origin');
  pinArms('origin', xw, W / 2, COLORS.accent);
  for (const r of p.marks) {                            // added width measurements
    const raw = rawMark(r);
    if (!raw || r.width === null || !armOf(pq.arms.outline, [r.x])) continue;
    const y = lerpAt(x, h, r.x), H = markHandle(raw, 'outline');
    station(v, ctx, r.x, y, COLORS.sand, (wx, wy) => { markPos(raw, wx); raw.width = snap(clip(2 * Math.abs(wy), 0.5, 30), 0.0625); }, H.id);
    v.text(ctx, `${fracIn(2 * y)}″`, v.X(r.x), v.Y(y) - 9, COLORS.sand);
    drawArms(v, ctx, H, r.x, y, armOf(pq.arms.outline, [r.x]), { S0: slopeAt(pq.x, pq.h0, r.x), k: 1, color: COLORS.sand });
  }
  // the tail end and the nose tip: their arms set how the outline leaves them (blunter or more pointed)
  const yTail = lerpAt(x, h, 0);
  station(v, ctx, 0, yTail, COLORS.warm, TAIL_CLOSES.includes(p.tail_type) ? null : (wx, wy) => setParam('tail_block_width', snap(2 * Math.abs(wy), 0.125), 'graph'), 'p|outline|tail');
  pinArms('tail', 0, yTail, COLORS.warm);
  station(v, ctx, L, 0, COLORS.sand, null, 'p|outline|nose');
  pinArms('nose', L, 0, COLORS.sand);

  // anchor points on the outline (shown on both rails, they are one point)
  const dragFn = (a) => (wx, wy) => {
    const q = state.board._profiles, LL = state.board.params.length;
    a[0] = clip(wx, 0.8, LL - 0.8);
    a[1] = clip(Math.abs(wy) - lerpAt(q.x, q.h0, a[0]), -6, 6);
  };
  for (const a of P.anchors.outline) {
    const y = lerpAt(x, h, a[0]);
    v.point(ctx, { x: a[0], y, kind: 'anchor', color: COLORS.foam, on: state.pt === a, select: () => { state.pt = a; }, drag: dragFn(a), remove: () => dropFrom(P.anchors.outline, a) });
    v.point(ctx, { x: a[0], y: -y, kind: 'anchor', color: COLORS.foam, ghost: true });
    drawArms(v, ctx, anchorHandle(a), a[0], y, armOf(pq.arms.outline, a), { S0: slopeAt(pq.x, pq.h0, a[0]), k: 1, color: COLORS.foam });
  }

  // the cut of a swallow tail: its own anchor points, so it can be curved
  if (p.tail_type === 'swallow') {
    const D = p.swallow_depth, yn = (xq) => lerpAt(x, yin, xq), S0 = -p.swallow_width / 2 / D;
    const cutDrag = (a) => (wx, wy) => {
      const b = state.board.params;
      a[0] = clip(wx, 0.35, b.swallow_depth - 0.35);
      a[1] = clip(Math.abs(wy) - (b.swallow_width / 2) * (1 - a[0] / b.swallow_depth), -3, 3);
    };
    for (const a of P.anchors.swallow) {
      const y = yn(a[0]);
      v.point(ctx, { x: a[0], y, kind: 'anchor', color: COLORS.warm, on: state.pt === a, select: () => { state.pt = a; }, drag: cutDrag(a), remove: () => dropFrom(P.anchors.swallow, a) });
      v.point(ctx, { x: a[0], y: -y, kind: 'anchor', color: COLORS.warm, ghost: true });
      drawArms(v, ctx, anchorHandle(a), a[0], y, armOf(pq.arms.swallow, a), { S0, k: 1, color: COLORS.warm, aMin: 0.2 });
    }
    // the swallow tip's second arm: how the cut leaves the tail end (shown with the tail end's own arm)
    const cutTip = tripleHandle('p|outline|tail', () => state.params.handles.swallow?.tail,
      (hd) => { state.params.handles.swallow ||= {}; if (hd) state.params.handles.swallow.tail = [hd[0], null, hd[2]]; else delete state.params.handles.swallow.tail; });
    drawArms(v, ctx, cutTip, 0, yn(0), pq.arms.swallow?.tip && { ...pq.arms.swallow.tip, aL: NaN }, { S0, k: 1, color: COLORS.warm, aMin: 0.2 });
    v.curves.push({
      at: (wx, wy) => (wx < 0.35 || wx > D - 0.35 ? null : (wy < 0 ? -1 : 1) * yn(wx)),
      add: (wx) => {
        const a = [wx, yn(wx) - (p.swallow_width / 2) * (1 - wx / D)];
        P.anchors.swallow.push(a);
        state.pt = a;
        return { fn: cutDrag(a), undo: () => dropFrom(P.anchors.swallow, a) };
      },
    });
  }
  v.curves.push({
    at: (wx, wy) => (wx < 0.8 || wx > L - 0.8 ? null : (wy < 0 ? -1 : 1) * lerpAt(x, h, wx)),
    add: (wx) => {
      const q = data._profiles, a = [wx, lerpAt(q.x, q.h, wx) - lerpAt(q.x, q.h0, wx)];
      P.anchors.outline.push(a);
      state.pt = a;
      return { fn: dragFn(a), undo: () => dropFrom(P.anchors.outline, a) };
    },
  });

  v.text(ctx, 'tail', v.X(0), v.h - 6, COLORS.muted, 'left');
  v.text(ctx, 'nose', v.X(L), v.h - 6, COLORS.muted, 'right');
  if (drawTools(v, ctx, data)) {
    const long = v.w > 760;
    tip(v, ctx, long ? 'shaping a concave: drag the diamonds to move its ends, the dots to move its edges' + (rawTool(state.tool)?.shape === 'venturi' ? ' · click an edge to add a point' : '') + ' · Esc when done'
      : 'diamonds = ends · dots = edges · Esc when done');
    return;
  }
  tip(v, ctx, P.anchors.outline.length + P.anchors.swallow.length ? 'drag a point · drag its arms to blend · double-click removes'
    : p.tail_type === 'swallow' ? 'click the outline or the swallow cut to add a point · click a square for its arms' : 'click the outline to add a point · click a square for its arms');
}

/* ---- profile: rocker (bottom line) and foil (deck line) ------------------ */
function drawProfile(v, data) {
  const { x, bottom, deck } = data.curves.rocker, p = data.params, P = state.params, sc = data.thickness_scale;
  const L = p.length;
  const bl = state.blankShow?.line;
  const ext = [0, L, Math.min(0, ...bottom, ...(bl ? bl.bottom : [])) - 0.5, Math.max(...deck, ...(bl ? bl.deck : [])) + 0.7];
  const ctx = v.begin(ext, profileVex(v, ext));
  endLabels(v, ctx, 'profile');
  if (bl) {                                               // the picked blank, where the board sits in it
    ctx.save(); ctx.setLineDash([6, 4]); ctx.strokeStyle = 'rgba(232,196,104,0.85)'; ctx.lineWidth = 1.3;
    v.path(ctx, bl.x, bl.deck); ctx.stroke(); v.path(ctx, bl.x, bl.bottom); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(v.X(bl.x[0]), v.Y(bl.bottom[0])); ctx.lineTo(v.X(bl.x[0]), v.Y(bl.deck[0]));
    ctx.moveTo(v.X(bl.x[bl.x.length - 1]), v.Y(bl.bottom[bl.x.length - 1])); ctx.lineTo(v.X(bl.x[bl.x.length - 1]), v.Y(bl.deck[bl.x.length - 1])); ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = COLORS.line; ctx.setLineDash([3, 4]);
  ctx.beginPath(); ctx.moveTo(v.X(0), v.Y(0)); ctx.lineTo(v.X(L), v.Y(0)); ctx.stroke(); ctx.setLineDash([]);

  v.path(ctx, [...x, ...[...x].reverse()], [...deck, ...[...bottom].reverse()], true);
  ctx.fillStyle = 'rgba(243,239,230,0.08)'; ctx.fill();
  v.path(ctx, x, deck); ctx.strokeStyle = COLORS.foam; ctx.lineWidth = 1.5; ctx.stroke();
  v.path(ctx, x, bottom); ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 1.8; ctx.stroke();

  const zb = (xq) => lerpAt(x, bottom, xq), dk = (xq) => lerpAt(x, deck, xq);
  const xl = L / 2 + p.rocker_low_point, xt = L / 2 + p.thickness_point_offset;
  const [, n12, , t12] = data.stats.stations;
  for (const [sx, col] of [[12, COLORS.warm], [L - 12, COLORS.sand]]) {
    ctx.strokeStyle = col; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(v.X(sx), v.Y(zb(sx))); ctx.lineTo(v.X(sx), v.Y(dk(sx))); ctx.stroke(); ctx.setLineDash([]);
  }
  for (const sl of [...p.slices, ...edSecs(p)]) {          // shaped sections (edited control-point sections highlighted)
    ctx.strokeStyle = sl.edited && !sl.id ? EDITED_COLOR : SLICE_COLOR; ctx.globalAlpha = sl.id === state.sel || (state.secSel != null && Math.abs(sl.x - state.secSel) < 1e-6) ? 1 : 0.6;
    ctx.beginPath(); ctx.moveTo(v.X(sl.x), v.Y(zb(sl.x))); ctx.lineTo(v.X(sl.x), v.Y(dk(sl.x))); ctx.stroke(); ctx.globalAlpha = 1;
    if (sl.edited && !sl.id) edSecHandle(v, ctx, sl.x, dk(sl.x));
  }
  if (state.sel === null) {                             // where the Sections view is looking
    const sx = scrubX(data);
    ctx.strokeStyle = SLICE_COLOR; ctx.globalAlpha = 0.9; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(v.X(sx), v.Y(zb(sx))); ctx.lineTo(v.X(sx), v.Y(dk(sx))); ctx.stroke(); ctx.globalAlpha = 1;
    v.point(ctx, { x: sx, y: zb(sx), kind: 'scrub', color: SLICE_COLOR, view: true, light: true,
      drag: (wx) => { state.scrub = clip(snap(wx, 0.25), 0.5, state.board.params.length - 0.5); } });
  }

  if (drawToolCenters(v, ctx, data)) return;
  if (P.rocker_pts) { drawProfilePts(v, ctx, data); tip(v, ctx, 'drag a point or the end of an arm · click a line to add a point · double-click a point to remove it'); return; }

  // measurements: rocker on the bottom line, thickness on the deck line
  const now = () => state.board, bz = (xq) => lerpAt(now()._profiles.x, now()._profiles.zb, xq);
  station(v, ctx, 0, bottom[0], COLORS.warm, (wx, wy) => setParam('tail_rocker', snap(Math.max(wy, 0), 0.0625), 'graph'));
  const q = data._profiles, inside = (wx) => wx > 0.8 && wx < L - 0.8;
  const deckS0 = (xq) => slopeAt(q.x, q.zb, xq) + sc * slopeAt(q.x, q.foil0, xq);
  const pinArms = (name, key, px, py, color) => drawArms(v, ctx, pinHandle(name, key), px, py, q.arms[name].pins[key],
    name === 'rocker' ? { S0: slopeAt(q.x, q.zb0, px), k: 1, color, level: key === 'origin' } : { S0: deckS0(px), k: sc, color, level: key === 'origin' });
  station(v, ctx, 12, zb(12), COLORS.warm, (wx, wy) => setParam('tail_rocker_12', snap(Math.max(wy, 0), 0.0625), 'graph'), 'p|rocker|tail12');
  pinArms('rocker', 'tail12', 12, zb(12), COLORS.warm);
  station(v, ctx, L - 12, zb(L - 12), COLORS.sand, (wx, wy) => setParam('nose_rocker_12', snap(Math.max(wy, 0), 0.0625), 'graph'), 'p|rocker|nose12');
  pinArms('rocker', 'nose12', L - 12, zb(L - 12), COLORS.sand);
  station(v, ctx, L, bottom[bottom.length - 1], COLORS.sand, (wx, wy) => setParam('nose_rocker', snap(Math.max(wy, 0), 0.0625), 'graph'));
  station(v, ctx, xl, 0, COLORS.accent, (wx) => setParam('rocker_low_point', snap(wx - now().params.length / 2, 0.25), 'graph'), 'p|rocker|origin');
  pinArms('rocker', 'origin', xl, zb(xl), COLORS.accent);
  station(v, ctx, 12, dk(12), COLORS.warm, (wx, wy) => setParam('tail_thickness_12', snap(Math.max(wy - bz(12), 0.3) / now().thickness_scale, 0.0625), 'graph'), 'p|thickness|tail12');
  pinArms('thickness', 'tail12', 12, dk(12), COLORS.warm);
  station(v, ctx, L - 12, dk(L - 12), COLORS.sand, (wx, wy) => setParam('nose_thickness_12', snap(Math.max(wy - bz(now().params.length - 12), 0.3) / now().thickness_scale, 0.0625), 'graph'), 'p|thickness|nose12');
  pinArms('thickness', 'nose12', L - 12, dk(L - 12), COLORS.sand);
  station(v, ctx, xt, dk(xt), COLORS.foam, (wx, wy) => {
    const LL = now().params.length;
    setParam('thickness_point_offset', snap(wx - LL / 2, 0.25), 'graph');
    setParam('thickness', snap(Math.max(wy - bz(clip(wx, 0, LL)), 1.5) / now().thickness_scale, 0.0625), 'graph');
  }, 'p|thickness|origin');
  pinArms('thickness', 'origin', xt, dk(xt), COLORS.foam);
  for (const r of p.marks) {                            // added rocker and thickness measurements
    const raw = rawMark(r);
    if (!raw) continue;
    if (r.rocker !== null && armOf(q.arms.rocker, [r.x])) {
      const H = markHandle(raw, 'rocker'), y = zb(r.x);
      station(v, ctx, r.x, y, COLORS.accent, (wx, wy) => { markPos(raw, wx); raw.rocker = snap(clip(wy, -2, 16), 0.0625); }, H.id);
      v.text(ctx, `${fracIn(y)}″`, v.X(r.x), v.Y(y) + 15, COLORS.accent);
      drawArms(v, ctx, H, r.x, y, armOf(q.arms.rocker, [r.x]), { S0: slopeAt(q.x, q.zb0, r.x), k: 1, color: COLORS.accent });
    }
    if (r.thickness !== null && armOf(q.arms.thickness, [r.x])) {
      const H = markHandle(raw, 'thickness'), y = dk(r.x);
      station(v, ctx, r.x, y, COLORS.foam, (wx, wy) => { markPos(raw, wx); raw.thickness = snap(clip((wy - bz(markX(raw, now().params.length))) / now().thickness_scale, 0.2, 6), 0.0625); }, H.id);
      v.text(ctx, `${fracIn(y - zb(r.x))}″`, v.X(r.x), v.Y(y) - 9, COLORS.foam);
      drawArms(v, ctx, H, r.x, y, armOf(q.arms.thickness, [r.x]), { S0: deckS0(r.x), k: sc, color: COLORS.foam });
    }
  }

  // anchor points
  const rockerDrag = (a) => (wx, wy) => {
    const q = now()._profiles, LL = now().params.length;
    a[0] = clip(wx, 0.8, LL - 0.8);
    a[1] = clip(wy - lerpAt(q.x, q.zb0, a[0]), -4, 4);
  };
  const deckDrag = (a) => (wx, wy) => {
    const q = now()._profiles, LL = now().params.length;
    a[0] = clip(wx, 0.8, LL - 0.8);
    a[1] = clip((wy - lerpAt(q.x, q.zb, a[0])) / now().thickness_scale - lerpAt(q.x, q.foil0, a[0]), -2, 2);
  };
  for (const a of P.anchors.rocker) {
    v.point(ctx, { x: a[0], y: zb(a[0]), kind: 'anchor', color: COLORS.accent, on: state.pt === a, select: () => { state.pt = a; }, drag: rockerDrag(a), remove: () => dropFrom(P.anchors.rocker, a) });
    drawArms(v, ctx, anchorHandle(a), a[0], zb(a[0]), armOf(q.arms.rocker, a), { S0: slopeAt(q.x, q.zb0, a[0]), k: 1, color: COLORS.accent });
  }
  for (const a of P.anchors.thickness) {
    v.point(ctx, { x: a[0], y: dk(a[0]), kind: 'anchor', color: COLORS.foam, on: state.pt === a, select: () => { state.pt = a; }, drag: deckDrag(a), remove: () => dropFrom(P.anchors.thickness, a) });
    drawArms(v, ctx, anchorHandle(a), a[0], dk(a[0]), armOf(q.arms.thickness, a), { S0: deckS0(a[0]), k: sc, color: COLORS.foam });
  }
  v.curves.push({
    at: (wx) => (inside(wx) ? zb(wx) : null),
    add: (wx) => { const a = [wx, lerpAt(q.x, q.zb, wx) - lerpAt(q.x, q.zb0, wx)]; P.anchors.rocker.push(a); state.pt = a; return { fn: rockerDrag(a), undo: () => dropFrom(P.anchors.rocker, a) }; },
  }, {
    at: (wx) => (inside(wx) ? dk(wx) : null),
    add: (wx) => { const a = [wx, lerpAt(q.x, q.t, wx) / sc - lerpAt(q.x, q.foil0, wx)]; P.anchors.thickness.push(a); state.pt = a; return { fn: deckDrag(a), undo: () => dropFrom(P.anchors.thickness, a) }; },
  });

  const wide = v.w > 430;                              // narrow panels only have room for the tip rocker
  v.text(ctx, `tail ${fracIn(bottom[0])}″${wide ? ` · ${fracIn(t12.rocker_in)}″ at 12″` : ''}`, 4, 12, COLORS.warm, 'left');
  v.text(ctx, `nose ${fracIn(bottom[bottom.length - 1])}″${wide ? ` · ${fracIn(n12.rocker_in)}″ at 12″` : ''}`, v.w - 4, 12, COLORS.sand, 'right');
  v.text(ctx, `${fracIn(data.stats.thickness_in)}″ thick`, v.X(xt), v.Y(dk(xt)) - 9, COLORS.foam);
  v.text(ctx, `low pt ${p.rocker_low_point > 0 ? '+' : ''}${fracIn(p.rocker_low_point)}″`, v.X(xl), v.Y(0) + 15, COLORS.accent);
  tip(v, ctx, P.anchors.rocker.length || P.anchors.thickness.length ? 'drag a point · drag its arms to blend · double-click removes' : 'click the bottom or deck line to add a point');
}

/* ---- sections: roll through the board, or shape one section ---------------- */
const fine = (v) => fracIn(v, 32);
function shapeText(sh) {
  const parts = [];
  if (sh.con > 1 / 64) parts.push(`concave ${fine(sh.con)}″`);
  if (sh.con < -1 / 64) parts.push(`roll ${fine(-sh.con)}″`);
  if (sh.dbl > 1 / 64) parts.push(`double ${fine(sh.dbl)}″`);
  if (sh.vee > 1 / 64) parts.push(`vee ${fine(sh.vee)}″`);
  return parts.length ? parts.join(' + ') : 'flat bottom';
}

/** The flat bottom line every depth is measured from, and the rail apex height above it. */
function sectionGuides(v, ctx, s, color) {
  ctx.save();
  ctx.setLineDash([2, 4]); ctx.strokeStyle = COLORS.muted; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(v.X(-s.h - 0.4), v.Y(0)); ctx.lineTo(v.X(s.h + 0.4), v.Y(0)); ctx.stroke();
  ctx.setLineDash([]); ctx.strokeStyle = color;
  for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(v.X(side * s.h), v.Y(s.apex_in)); ctx.lineTo(v.X(side * s.h) + side * 7, v.Y(s.apex_in)); ctx.stroke(); }
  ctx.restore();
}

function sectionCaption(v, ctx, data, s, color) {
  const L = data.params.length;
  v.text(ctx, `${whereText(s.x, L)} · ${fracIn(2 * s.h)}″ wide · ${fracIn(s.t)}″ thick`, 4, 12, color, 'left');
  const here = (data.params.tools || []).filter((t) => s.x >= t.x0 && s.x <= t.x1).map((t) => (t.surface === 'deck' ? (t.step === 'out' ? 'step deck' : 'deck step / pocket') : `${TOOL_SHAPES[t.shape].toLowerCase()}${t.kind === 'double' ? ' double' : ''} concave`));
  v.text(ctx, `${data.params.section_pts ? (secSel() ? 'shaping this section' : 'section') : shapeText(s.shape)}${here.length ? ' + ' + here.join(' + ') : ''} · rail apex ${fracIn(s.apex_in)}″ up`, 4, 25, COLORS.sand, 'left');
}

/** A point of a section line at arc-length position rho: where it is, where it was before anchor points, and the frame there. */
function lineAt(ln, rho) {
  let lo = 0, hi = ln.rho.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ln.rho[mid] <= rho) lo = mid; else hi = mid; }
  const span = ln.rho[hi] - ln.rho[lo], f = span > 0 ? clip((rho - ln.rho[lo]) / span, 0, 1) : 0;
  const mix = (arr) => arr[lo] + f * (arr[hi] - arr[lo]);
  return { y: mix(ln.y), z: mix(ln.z), y0: mix(ln.y0), z0: mix(ln.z0), ny: mix(ln.ny), nz: mix(ln.nz) };
}
/** The spot on a section line (before anchor points) nearest to (wy, wz): its rho, and how far along the normal the pointer is. */
function nearestOnLine(ln, wy, wz) {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < ln.y0.length; i++) { const d = (ln.y0[i] - wy) ** 2 + (ln.z0[i] - wz) ** 2; if (d < bd) { bd = d; bi = i; } }
  return { rho: ln.rho[bi], off: (wy - ln.y0[bi]) * ln.ny[bi] + (wz - ln.z0[bi]) * ln.nz[bi] };
}

/**
 * The mini outline map in the top right of the Sections graph: the board from above, the
 * sections you have changed in orange (the others faint), and where this section is. While
 * rolling through the board, click or drag along it to move there.
 */
function miniMap(v, ctx, data, xNow, live) {
  if (state.focus !== 'sections') return;                 // only in the expanded Sections graph
  const { x, h } = data.curves.outline, L = data.params.length, W = data.stats.width_in;
  const mw = Math.min(290, Math.max(120, 0.42 * v.w)), sc = (mw - 12) / L, mh = W * sc + 10;   // to scale: one scale both ways
  const x0 = v.w - mw - 8, y0 = 34, X = (q) => x0 + 6 + q * sc, Y = (q) => y0 + mh / 2 - q * sc;   // tail on the left, like the Plan graph
  ctx.save();
  ctx.fillStyle = 'rgba(14,19,23,0.82)'; ctx.strokeStyle = COLORS.line; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect?.(x0, y0, mw, mh, 5) ?? ctx.rect(x0, y0, mw, mh); ctx.fill(); ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < x.length; i++) (i ? ctx.lineTo(X(x[i]), Y(h[i])) : ctx.moveTo(X(x[i]), Y(h[i])));
  for (let i = x.length - 1; i >= 0; i--) ctx.lineTo(X(x[i]), Y(-h[i]));
  ctx.closePath(); ctx.fillStyle = 'rgba(243,239,230,0.07)'; ctx.fill(); ctx.strokeStyle = 'rgba(243,239,230,0.55)'; ctx.stroke();
  for (const sl of [...data.params.slices, ...edSecs(data.params)]) {
    const q = lerpAt(x, h, sl.x);
    ctx.strokeStyle = sl.edited ? EDITED_COLOR : 'rgba(180,140,255,0.45)'; ctx.lineWidth = sl.edited ? 1.6 : 1;
    ctx.beginPath(); ctx.moveTo(X(sl.x), Y(-q)); ctx.lineTo(X(sl.x), Y(q)); ctx.stroke();
  }
  v._mm = { x0, y0, mw, mh };
  const cs = secSel();
  if (cs && cs.e && data.params.section_pts) {        // how far the section being shaped blends along the board
    const sp = data.params.section_pts.find((c) => Math.abs(c.x - cs.x) < 1e-6) || cs;
    for (let i = 0; i < x.length; i += 2) {
      const w = secWeight(data.params, sp, x[i]); if (w < 0.02) continue;
      ctx.strokeStyle = `rgba(240,160,80,${(0.45 * w).toFixed(3)})`; ctx.lineWidth = Math.max(1, 2 * sc);
      ctx.beginPath(); ctx.moveTo(X(x[i]), Y(-h[i])); ctx.lineTo(X(x[i]), Y(h[i])); ctx.stroke();
    }
  }
  const q = lerpAt(x, h, xNow);
  ctx.strokeStyle = SLICE_COLOR; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(X(xNow), Y(-q) + 3); ctx.lineTo(X(xNow), Y(q) - 3); ctx.stroke();
  ctx.fillStyle = SLICE_COLOR; ctx.beginPath(); ctx.moveTo(X(xNow) - 4, y0 + mh + 6); ctx.lineTo(X(xNow) + 4, y0 + mh + 6); ctx.lineTo(X(xNow), y0 + mh); ctx.closePath(); ctx.fill();
  ctx.font = '9px "IBM Plex Mono", monospace'; ctx.fillStyle = COLORS.muted; ctx.textAlign = 'left'; ctx.fillText('tail', x0 + 4, y0 + mh + 11);
  ctx.textAlign = 'right'; ctx.fillText('nose', x0 + mw - 4, y0 + mh + 11);
  if ([...data.params.slices, ...edSecs(data.params)].some((sl) => sl.edited)) { ctx.fillStyle = EDITED_COLOR; ctx.textAlign = 'center'; ctx.fillText('edited', x0 + mw / 2, y0 + mh + 11); }
  ctx.restore();
  if (!live) return;
  const toX = (px) => clip(snap(((px - x0 - 6) / (mw - 12)) * L, 0.25), 0.5, L - 0.5);
  v.onPress = (px, py) => {
    if (px < x0 || px > x0 + mw || py < y0 || py > y0 + mh + 8) return false;
    state.scrub = toX(px); scrubChanged();
    const mv = (e) => { const [qx] = v.pos(e); state.scrub = toX(qx); scrubChanged(); };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
    return true;
  };
}

/** The blend sliders of the section being shaped: under the mini map (or at the top right when not expanded). */
function syncSecBlend(v, data) {
  // on a phone the graph tab is too short for them over the section: they show with Sections expanded
  const box = $('#sec-blend'), c = secSel(), on = !!(c && c.e && state.params.section_pts) && !(NARROW.matches && state.focus !== 'sections');
  box.hidden = !on;
  if (!on) return;
  const cv = $('#c-sections'), mm = state.focus === 'sections' ? v._mm : null;
  box.style.top = `${cv.offsetTop + (mm ? mm.y0 + mm.mh + 16 : 30)}px`;
  box.style.right = `${cv.offsetParent === box.offsetParent ? (cv.offsetParent.clientWidth - cv.offsetLeft - cv.clientWidth) + 8 : 8}px`;
  box.style.width = `${Math.max(mm ? mm.mw : 0, 230)}px`;
  for (const [k, id] of [['bn', 'nose'], ['bt', 'tail']]) {
    const r = $(`#blend-${id}`), b = secBlend(data.params, c, k);
    if (document.activeElement !== r) r.value = b;
    r.style.setProperty('--pct', `${b * 100}%`);
    $(`#blend-${id}-v`).textContent = b < 0.01 ? 'short' : b > 0.99 ? 'holds' : Math.abs(b - 0.5) < 0.01 ? 'to end' : `${Math.round(b * 100)}%`;
  }
}
/** Room round a section: on a short graph (a phone's tab) enough at the top that its two lines of text sit clear of it. */
const secPad = (v, base = 16) => (v.c.getBoundingClientRect().height < 320 ? 34 : base);
function drawSections(v, data) {
  queueMicrotask(() => syncSecBlend(v, data));
  const k = sliceIndex(data), P = state.params;
  const W = data.stats.width_in, T = data.stats.thickness_in;
  if (k < 0) {                                         // rolling through: the section at the scrub position, on fixed axes
    const s = sectionAt(data, scrubX(data));
    const ctx = v.begin([-W / 2 - 0.6, W / 2 + 0.6, -0.75, T + 0.45], prefs.vexSections, secPad(v));
    ctx.strokeStyle = COLORS.line; ctx.beginPath(); ctx.moveTo(v.X(0), v.Y(-0.6)); ctx.lineTo(v.X(0), v.Y(T + 0.3)); ctx.stroke();
    const ref = sectionOutline(sectionAt(data, data.params.length / 2 + data.params.wide_point_offset), true, 4);   // the wide point, for scale
    v.path(ctx, ref.X, ref.Z, true); ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(132,148,159,.45)'; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
    sectionGuides(v, ctx, s, COLORS.sand);
    const o = sectionOutline(s);
    v.path(ctx, o.X, o.Z, true);
    ctx.fillStyle = 'rgba(180,140,255,0.08)'; ctx.fill();
    ctx.strokeStyle = SLICE_COLOR; ctx.lineWidth = 1.8; ctx.stroke();
    sectionCaption(v, ctx, data, s, SLICE_COLOR);
    miniMap(v, ctx, data, s.x, true);
    if (P.section_pts && secSel()) {
      drawSecPts(v, ctx, data, s);
      if (v.w > 300 && v.h > 220) v.text(ctx, 'drag a point or an arm · click the line to add a point · double-click a point to remove it', v.w / 2, v.h - 6, 'rgba(132,148,159,.8)', 'center');
      return;
    }
    if (v.w > 300 && v.h > 220) v.text(ctx, 'slide to roll through the board · Edit here to shape this section', v.w / 2, v.h - 6, 'rgba(132,148,159,.8)', 'center');
    return;
  }

  const s = sliceInfo(data, k), raw = P.slices.find((q) => q.id === s.id);
  const cur = sectionOutline(s);
  const lowest = Math.min(...cur.b, 0), highest = Math.max(...cur.d);
  const ctx = v.begin([-s.h - 0.6, s.h + 0.6, lowest - 0.3, highest + 0.4], prefs.vexSections, secPad(v, 18));
  ctx.strokeStyle = COLORS.line; ctx.beginPath(); ctx.moveTo(v.X(0), v.Y(lowest - 0.2)); ctx.lineTo(v.X(0), v.Y(highest + 0.2)); ctx.stroke();
  sectionGuides(v, ctx, s, COLORS.sand);
  if (raw.deck.length || raw.bottom.length) {          // the shape without this slice's anchor points
    const o0 = sectionOutline(s, false);
    v.path(ctx, o0.X, o0.Z, true); ctx.setLineDash([3, 3]); ctx.strokeStyle = COLORS.muted; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
  }
  v.path(ctx, cur.X, cur.Z, true);
  ctx.fillStyle = 'rgba(180,140,255,0.08)'; ctx.fill();
  ctx.strokeStyle = SLICE_COLOR; ctx.lineWidth = 1.8; ctx.stroke();
  miniMap(v, ctx, data, s.x, false);

  // Anchor points sit anywhere along the deck or bottom line, right around the rail. A point is kept as
  // [how far along the line, how far the surface is moved along its normal there (fraction of thickness)].
  const info = () => { const b = state.board, i = sliceIndex(b); return i < 0 ? null : sliceInfo(b, i); };
  for (const which of ['deck', 'bottom']) {
    const list = raw[which], col = which === 'deck' ? COLORS.foam : COLORS.accent, ln = s[which], G = Math.max(s.girth[which], 1e-6);
    const dragFn = (a) => (wx, wz) => {
      const si = info(); if (!si) return;
      const hit = nearestOnLine(si[which], Math.abs(wx), wz);
      a[0] = clip(hit.rho, 0.02, 0.995);
      a[1] = clip(hit.off / si.t, -0.6, 0.6);
    };
    for (const a of list) {
      const q = lineAt(ln, a[0]);
      v.point(ctx, { x: q.y, y: q.z, kind: 'anchor', color: col, on: state.pt === a, select: () => { state.pt = a; }, drag: dragFn(a), remove: () => dropFrom(list, a) });
      v.point(ctx, { x: -q.y, y: q.z, kind: 'anchor', color: col, ghost: true });
      drawArms(v, ctx, anchorHandle(a), q.y, q.z, s.arms[which].find((r) => Math.abs(r.x - a[0]) < 1e-9),
        { S0: 0, k: s.t, kx: G, color: col, mMax: 12, aMin: 0.008, aMax: 1, T: [q.nz, -q.ny], N: [q.ny, q.nz] });
    }
    v.curves.push({
      dist: (wx, wz) => {                               // pixels from the pointer to this line, on either half of the board
        let best = Infinity;
        for (let i = 0; i < ln.y.length; i += 2) best = Math.min(best, Math.hypot(v.X(ln.y[i]) - v.X(Math.abs(wx)), v.Y(ln.z[i]) - v.Y(wz)));
        return best;
      },
      add: (wx, wz) => {
        const base = nearestOnLine(ln, Math.abs(wx), wz), rho = clip(base.rho, 0.02, 0.995), q = lineAt(ln, rho);
        const a = [rho, ((q.y - q.y0) * q.ny + (q.z - q.z0) * q.nz) / s.t];        // starts on the line as it is now
        list.push(a); state.pt = a;
        return { fn: dragFn(a), undo: () => dropFrom(list, a) };
      },
    });
  }
  // The rail apex: a point of its own. Drag it up or down to set the apex height of this section
  // (a change from the board-wide value, like the slider). It cannot move in or out: the width is the outline's.
  const apexDrag = (wx, wz) => {
    const sl = rawSlice(); if (!sl || !state.board) return;
    const base = sectionBase(state.board.params, sl.x).rail_apex_in, hi = 0.6 * s.t;
    // the geometry eases the apex into 60% of the thickness; ask for the height that lands where the pointer is
    const want = clip(snap(wz, 1 / 32), 0.125, 0.97 * hi), ask = (want ** -6 - hi ** -6) ** (-1 / 6);
    sl.adj.rail_apex_in = clip(clip(ask, 0.125, 2) - base, -1.5, 1.5);
  };
  // Click the apex to show its two arms: one toward the deck, one toward the bottom. Each arm has its own
  // angle (in from upright) and length, so the two sides can meet at a point for a pinched rail.
  // Upright arms = a round rail. Double-click an arm to put that side back.
  const APEX_ID = 'apex', MIN_PX = 16;
  const sides = { deck: [Math.max(s.t - s.apex_in, 0.05), 1, s.shape.pd, s.shape.ld], bottom: [Math.max(s.apex_in, 0.05), -1, s.shape.pb, s.shape.lb] };
  const armDrag = (which, rail) => (wx, wz) => {
    const sl = rawSlice(); if (!sl) return;
    const [span, up] = sides[which];
    const inward = -rail * (wx - rail * s.h), along = up * (wz - s.apex_in);      // board inches, from the apex
    const deg = clip((Math.atan2(Math.max(inward, 0), Math.max(along, 1e-6)) * 180) / Math.PI, 0, 80);
    sl.adj[`apex_${which}_angle`] = +deg.toFixed(1);
    sl.adj[`apex_${which}_arm`] = +clip(Math.hypot(Math.max(inward, 0), Math.max(along, 0)) / span, 0.01, 0.5).toFixed(4);
  };
  const armReset = (which) => () => { const sl = rawSlice(); if (sl) { delete sl.adj[`apex_${which}_angle`]; delete sl.adj[`apex_${which}_arm`]; } };
  // the edge: where the rail's tuck meets the flat bottom. Drag it in or out (the tuck, in inches).
  if (prefs.edit) {
    const ey = s.h - Math.min(s.shape.tuck, 0.97 * s.h);
    let ez = 0, bd = Infinity;
    s.bottom.y.forEach((yy, i) => { const d0 = Math.abs(yy - ey); if (d0 < bd) { bd = d0; ez = s.bottom.z[i]; } });
    // its arms (click the edge to show them): the rail arm sets the angle the rail meets the bottom at
    // (along the bottom = a soft edge, tilted up = a hard corner) and how full the tuck is near the edge;
    // the bottom arm, along the bottom, sets how far the edge's roundness runs in (its radius).
    // Double-click an arm to go back to the usual tuck.
    const EDGE_ID = 'edge', sh = s.shape, tbE = Math.max(s.apex_in - ez, 0.05), wE = Math.max(s.h - ey, 0.02), dAE = Math.hypot(wE, tbE);
    const on = sh.ew > 1e-3, angNow = on ? sh.ea : (sh.hard * Math.atan2(tbE, 2 * wE) * 180) / Math.PI, railNow = on ? sh.er : 0.35, flatNow = on ? sh.ef : 0;
    const seed = (sl) => { if (!(sl.adj.edge_arms > 0)) Object.assign(sl.adj, { edge_arms: 1, edge_arm_angle: +angNow.toFixed(1), edge_arm_rail: railNow, edge_arm_flat: flatNow }); };
    const edgeReset = () => { const sl = rawSlice(); if (sl) for (const k of ['edge_arms', 'edge_arm_angle', 'edge_arm_rail', 'edge_arm_flat']) delete sl.adj[k]; };
    for (const rail of [1, -1]) {
      if (state.pt === EDGE_ID && rail === 1) {
        const ar = (angNow * Math.PI) / 180, lr = railNow * dAE, lf = Math.max(flatNow, 0.3);   // (a radius of 0 still shows a grabbable arm)
        const tip = { x: ey + lr * Math.cos(ar), y: ez + lr * Math.sin(ar) };
        v.point(ctx, { x: tip.x, y: tip.y, kind: 'arm', color: COLORS.warm, ax: ey, ay: ez,
          drag: (wx, wz) => {
            const sl = rawSlice(); if (!sl) return; seed(sl);
            const dx = Math.abs(wx) - ey, dz = wz - ez;
            sl.adj.edge_arm_angle = +clip((Math.atan2(Math.max(dz, 0), Math.max(dx, 1e-6)) * 180) / Math.PI, 0, 90).toFixed(1);
            sl.adj.edge_arm_rail = +clip(Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) / dAE, 0.02, 1).toFixed(4);
          }, remove: edgeReset });
        v.point(ctx, { x: ey - lf, y: ez, kind: 'arm', color: COLORS.warm, ax: ey, ay: ez,
          drag: (wx) => { const sl = rawSlice(); if (!sl) return; seed(sl); sl.adj.edge_arm_flat = +clip(snap(ey - Math.abs(wx), 1 / 32), 0, 3).toFixed(4); },
          remove: edgeReset });
      }
      v.point(ctx, { x: rail * ey, y: ez, kind: 'anchor', color: COLORS.warm, on: state.pt === EDGE_ID, select: () => { state.pt = EDGE_ID; },
        drag: (wx) => {
          const sl = rawSlice(); if (!sl || !state.board) return;
          const w = clip(snap(s.h - Math.abs(wx), 1 / 16), 0, 4);
          sl.adj.rail_tuck_in = clip(+(w - sectionBase(state.board.params, sl.x).rail_tuck_in).toFixed(4), -4, 4);
        },
        remove: () => { const sl = rawSlice(); if (sl) delete sl.adj.rail_tuck_in; } });
      if (rail < 0 && v.w > 300) v.text(ctx, `edge · tuck ${fracIn(s.shape.tuck)}″${on ? ` · ${Math.round(sh.ea)}° · radius ${fracIn(sh.ef, 32)}″` : ''}`, v.X(-ey) + 8, v.Y(ez) + 13, COLORS.warm, 'left');
    }
  }
  for (const rail of [1, -1]) {
    const ax = rail * s.h;
    v.point(ctx, { x: ax, y: s.apex_in, kind: 'apex', color: COLORS.sand, drag: apexDrag, on: state.pt === APEX_ID,
      select: () => { state.pt = APEX_ID; },
      remove: () => { const sl = rawSlice(); if (sl) delete sl.adj.rail_apex_in; } });   // double-click: back to the board-wide height
    if (!prefs.edit || state.pt !== APEX_ID) continue;
    for (const [which, [span, up, deg, frac]] of Object.entries(sides)) {
      const a = (deg * Math.PI) / 180, len = (frac > 0 ? frac : 0.3) * span;          // not set yet: show it upright, ready to grab
      const dx = -rail * Math.sin(a), dz = up * Math.cos(a);
      const px = Math.hypot(dx * len * v.s, dz * len * v.s * v.vex), k = px < MIN_PX ? MIN_PX / Math.max(px, 1e-6) : 1;
      const ex = ax + dx * len * k, ez = s.apex_in + dz * len * k;
      v.point(ctx, { x: ex, y: ez, kind: 'arm', color: COLORS.sand, ax, ay: s.apex_in, drag: armDrag(which, rail), remove: armReset(which) });
      if (rail < 0 && v.w > 300) v.text(ctx, `${which} ${frac > 0 ? `${Math.round(deg)}°` : 'round'}`, v.X(ex) + 8, v.Y(ez) + (up > 0 ? -4 : 12), COLORS.sand, 'left');
    }
  }
  sectionCaption(v, ctx, data, s, SLICE_COLOR);
  tip(v, ctx, raw.deck.length || raw.bottom.length ? 'drag a point · drag its arms to blend · double-click removes' : 'rail apex: drag up or down, click it for its arms (angle them in to pinch the rail) · click a line to add a point');
}

const views2d = {
  plan: new View2D($('#c-plan'), drawPlan),
  profile: new View2D($('#c-rocker'), drawProfile),
  sections: new View2D($('#c-sections'), drawSections),
};
function drawPanels() { for (const v of Object.values(views2d)) v.redraw(); }

/* ---- slice bar, panel tools, expand / collapse ---------------------------- */
function sliceLabel(s, L) { return s.x > L / 2 ? `N ${fracIn(L - s.x)}″` : `T ${fracIn(s.x)}″`; }

/** Under the Sections title: a slider to roll through the board, or the controls of the section being shaped. */
function renderSliceBar(data) {
  const bar = $('#slicebar'), L = data.params.length, x = scrubX(data);
  if (state.params.section_pts) {                     // sections of control points: roll to a spot, Edit here opens its points
    const ed = state.params.section_pts.filter((c) => c.e), cur = secSel();
    const near = cur ? null : ed.find((c) => Math.abs(c.x - x) < 0.4);
    const sig = JSON.stringify(['pts', L, state.secSel, near?.x ?? null, ed.map((c) => c.x)]);
    if (bar.dataset.sig !== sig) {
      bar.dataset.sig = sig;
      const chips = ed.filter((c) => c !== cur).map((c) => `<button data-cx="${c.x}" title="Edited section: open it">${sliceLabel(c, L)}</button>`).join('');
      bar.innerHTML = cur
        ? `<span class="editing">Shaping ${sliceLabel(cur, L)}</span><button data-done title="Finish and go back to rolling through the board (Esc)">Done</button>
          <button data-del title="Undo what you changed in this section: back to the board's own shape here">Restore</button>${chips}`
        : `<input type="range" id="scrub" min="0.5" max="${L - 0.5}" step="0.25" aria-label="Position along the board"><span class="where" id="scrub-where"></span>
          <button data-edit title="Shape the section at this spot with control points">${near ? 'Edit this one' : 'Edit here'}</button>${chips}`;
    }
  } else {
  const list = data.params.slices;
  const near = state.sel === null ? list.find((s) => Math.abs(s.x - x) < 0.4) : null;
  const sig = JSON.stringify([state.sel, L, near?.id ?? null, list.map((s) => [s.id, sliceLabel(s, L)])]);
  if (bar.dataset.sig !== sig) {
    bar.dataset.sig = sig;
    const chips = list.filter((s) => s.id !== state.sel)
      .map((s) => `<button data-id="${s.id}" title="Shaped section ${s.x > L / 2 ? 'from the nose' : 'from the tail'}: open it">${sliceLabel(s, L)}</button>`).join('');
    if (state.sel === null) {
      bar.innerHTML = `<input type="range" id="scrub" min="0.5" max="${L - 0.5}" step="0.25" aria-label="Position along the board"><span class="where" id="scrub-where"></span>
        <button data-edit title="Shape the section at this spot with sliders and points">${near ? 'Edit this one' : 'Edit here'}</button>${chips}`;
    } else {
      const s = list.find((q) => q.id === state.sel);
      bar.innerHTML = `<span class="editing">Shaping ${s ? sliceLabel(s, L) : ''}</span><button data-done title="Finish and go back to rolling through the board (Esc)">Done</button>
        <button data-del title="Remove this shaped section">Remove</button>${chips}`;
    }
  }
  }
  const r = $('#scrub');
  if (r) {
    if (document.activeElement !== r || Math.abs(+r.value - x) > 0.13) r.value = x;
    r.style.setProperty('--pct', `${((x - 0.5) / (L - 1)) * 100}%`);
    $('#scrub-where').textContent = x > L / 2 ? `N ${fracIn(L - x)}″` : `T ${fracIn(x)}″`;
  }
}
function secBarClick(b) {
  const P = state.params, sp = P.section_pts, L = state.board.params.length;
  const open = (c) => { state.secSel = c.x; state.scrub = c.x; state.pt = null; if (!prefs.edit) { prefs.edit = true; savePrefs(); syncPanelTools(); } };
  if ('cx' in b.dataset) { const c = sp.find((q) => Math.abs(q.x - +b.dataset.cx) < 1e-6); if (c) { secDone(); open(c); } saveLocal(); schedule(); return true; }
  if ('edit' in b.dataset) {
    const x = scrubX(state.board);
    // an edited section close by, or one of the board's own sections right here; otherwise a new one (the blend, so
    // nothing changes until it is shaped)
    // a shaped section within 4" opens that one (two shaped sections closer than that act as one anyway)
    let c = sp.find((q) => Math.abs(q.x - x) < 0.4) || sp.filter((q) => q.e && Math.abs(q.x - x) < 4).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
    if (!c) {
      // its points: the section as it is here now (other shaped sections' changes carried along included); what it
      // is measured against: the section the settings alone make here, so nothing moves until it is shaped
      const xs = clip(snap(x, 0.25), 0.5, L - 0.5), q = { ...P, section_pts: null };
      // reference r = its points' own line - (the section shown - the settings-only section): opening it changes nothing,
      // and from then on the board shows exactly what its points draw
      const now = fitSectionPts(state.board, P, [xs])[0].pts, f = secCompact(now), k = secShapeAt(state.board, xs), o = secShapeAt(buildBoard(q), xs);
      c = { x: xs, pts: now, r: { u: f.u.map((v, i) => v - k.u[i] + o.u[i]), v: f.v.map((v, i) => v - k.v[i] + o.v[i]) },
        s: { u: k.u.map((v, i) => +(v - f.u[i]).toFixed(5)), v: k.v.map((v, i) => +(v - f.v[i]).toFixed(5)) }, n: true };
      sp.push(c); sp.sort((a, q2) => a.x - q2.x);
    }
    open(c); schedule(); return true;
  }
  if ('done' in b.dataset) { secDone(); saveLocal(); schedule(); return true; }
  if ('del' in b.dataset) {
    const c = secSel();
    if (c) sp.splice(sp.indexOf(c), 1);
    state.secSel = null; state.pt = null; saveLocal(); schedule(); return true;
  }
  return false;
}
const secSel = () => (state.secSel == null ? null : (state.params.section_pts || []).find((c) => Math.abs(c.x - state.secSel) < 1e-6) || null);
/** Leave the section being shaped: one opened with Edit here and never changed goes away again. */
function secDone() {
  const c = secSel(), sp = state.params.section_pts;
  if (c && c.n && !c.e) sp.splice(sp.indexOf(c), 1);
  if (c) delete c.n;
  state.secSel = null; state.pt = null;
}
/** A rail or bottom setting changed: every section takes the change, edited ones too (the change is added on top of
 *  how it was shaped), so the sections never fight each other and the most recent edit, slider or point, wins.
 *  base = the design before the change. */
function refitAuto(now = false) {
  clearTimeout(state.refitT);
  const go = () => {
    const P = state.params, sp = P.section_pts, base = state.secBase;
    if (!sp) return;
    try {
      const xs = sp.map((c) => c.x), fitAt = (inp) => { const q = { ...inp, section_pts: null }; return fitSectionPts(buildBoard(q), q, xs); };
      const nf = fitAt(P), of = base ? fitAt(base) : null;
      sp.forEach((c, i) => {
        if (!c.e && c.pts.length === SEC_N) c.pts = nf[i].pts;        // a section of the board's own: simply the new fit
        else if (of) secDelta(c.pts, of[i].pts, nf[i].pts);           // shaped (or with added points): the change on top
      });
    } catch (e) { console.error(e); return; }
    state.secBase = structuredClone(P); state.secSigV = secSig(P);
    saveLocal(); schedule();
  };
  if (now) go(); else state.refitT = setTimeout(go, 300);
}
/** Add the change from section o to section n (both SEC_N points) onto the points of a shaped section. */
function secDelta(pts, o, n) {
  const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  if (pts.length === o.length && o.length === n.length) {
    pts.forEach((q, j) => {
      q.x += n[j].x - o[j].x; q.y += n[j].y - o[j].y;
      q.lL = Math.max(q.lL + n[j].lL - o[j].lL, 0); q.lR = Math.max(q.lR + n[j].lR - o[j].lR, 0);
      q.aL += wrap(n[j].aL - o[j].aL); q.aR += wrap(n[j].aR - o[j].aR);
    });
  } else {
    // different points: each point moves (and turns) with the spot of the line nearest it (the two lines sampled the
    // same way, so sample k of one is sample k of the other)
    const [ou, ov] = secLine(o), [nu, nv] = secLine(n), Kn = ou.length;
    const dir = (u, v, k) => { const a = Math.max(k - 4, 0), b = Math.min(k + 4, Kn - 1); return Math.atan2(v[b] - v[a], u[b] - u[a]); };
    for (const q of pts) {
      let bk = 0, bd = Infinity;
      for (let k = 0; k < Kn; k += 2) { const d = Math.hypot(ou[k] - q.x, ov[k] - q.y); if (d < bd) { bd = d; bk = k; } }
      const da = wrap(dir(nu, nv, bk) - dir(ou, ov, bk));
      q.x += nu[bk] - ou[bk]; q.y += nv[bk] - ov[bk]; q.aL += da; q.aR += da;
    }
  }
  const ds = pts[0], ap = pts.find((q) => q.m === 'apex'), bs = pts[pts.length - 1];
  ds.x = 0; ds.y = 1; ds.aL = ds.aR = 0; bs.x = 0; bs.aL = bs.aR = Math.PI;
  if (ap) { ap.x = 1; ap.aL = ap.aR = -Math.PI / 2; }
  for (const q of pts) q.x = clip(q.x, 0, 1);
}
/** A point of a section segment and its direction: [x, y, dx, dy]. */
function secBz(a, b, t) {
  const P1 = armEnd(a, 1), P2 = armEnd(b, -1), s = 1 - t;
  return [s * s * s * a.x + 3 * s * s * t * P1[0] + 3 * s * t * t * P2[0] + t * t * t * b.x, s * s * s * a.y + 3 * s * s * t * P1[1] + 3 * s * t * t * P2[1] + t * t * t * b.y,
    3 * (s * s * (P1[0] - a.x) + 2 * s * t * (P2[0] - P1[0]) + t * t * (b.x - P2[0])), 3 * (s * s * (P1[1] - a.y) + 2 * s * t * (P2[1] - P1[1]) + t * t * (b.y - P2[1]))];
}
const SEC_N = 7;                                       // points in a fitted section
/** Sections fitted before round 28 (a crease where a soft tuck met a roll or vee, and too few sections in the tail):
 *  the board's own sections are fitted again from scratch; a shaped one takes the change the sections around it took. */
function migrateSecs(P) {
  // round 31: a shaped section keeps a compact reference line r; older ones get it from what they started as
  try {
    P.section_pts = (P.section_pts || []).filter((c) => c.e && (c.r || Array.isArray(c.o))).map((c) => ({ x: c.x, pts: c.pts, r: c.r || secCompact(c.o), e: true }));
  } catch (e) { console.error(e); P.section_pts = []; }
  P.sec_v = 6;
}
/** Round 44: how the settings make a section changed (round soft tucks, a roll keeping the stringer on the rocker),
 *  so what each shaped section was measured against is made again from the settings as they now draw it. The board
 *  at a shaped section is then exactly what its points draw (nothing left over from the old way to put a kink in it). */
function rebaseSecs(P) {
  try {
    const q = { ...P, section_pts: null }, b = buildBoard(q);
    for (const c of P.section_pts) { const o = secShapeAt(b, c.x); c.r = { u: o.u.map((v) => +v.toFixed(5)), v: o.v.map((v) => +v.toFixed(5)) }; delete c.s; }
  } catch (e) { console.error(e); }
  P.sec_v = 11;
}
/** Round 49: hard rails' apex comes down toward thin ends and their upper rail rolls rounder; round 51: rail fullness
 *  works on the rail itself; round 55: the rail is always round at the apex; round 57: the rail band keeps the deck's bend,
 *  a tuck always rolls under, swallow tips stay thicker, contours fade out at a tip without reverse rocker. Each shaped section's
 *  reference moves by just what that changed the settings' section there, so its change is the same as before and the
 *  board at a shaped section is still exactly what it was (tools and all). */
function rebaseRails(P, flag = '_railV1') {
  try {
    const q = { ...P, section_pts: null }, bNew = buildBoard(q), bOld = buildBoard({ ...q, [flag]: true });
    for (const c of P.section_pts) {
      if (!c.r) continue;
      const a = secShapeAt(bNew, c.x), o = secShapeAt(bOld, c.x);
      c.r = { u: c.r.u.map((v, i) => +(v + a.u[i] - o.u[i]).toFixed(5)), v: c.r.v.map((v, i) => +(v + a.v[i] - o.v[i]).toFixed(5)) };
    }
  } catch (e) { console.error(e); }
  P.sec_v = 11;
}
const SEC_SKIP = new Set(['outline_pts', 'rocker_pts', 'deck_pts', 'section_pts', 'pts_off', 'tools', 'deck_contours', 'swallow_rail', 'marks', 'anchors', 'handles', 'slices', 'target_volume', 'lock_volume']);
const secSig = (P) => JSON.stringify(Object.keys(P).sort().filter((k) => !SEC_SKIP.has(k) && !PTS_KEYS.includes(k) && !PROFILE_KEYS.includes(k)).map((k) => [k, P[k]]));

/** The scrub position moved: nothing about the board changed, so just redraw. */
function scrubChanged() {
  if (!state.board) return;
  drawPanels();
  renderSliceBar(state.board);
  showRing(state.board);
}

function exitSection() {
  const s = state.params.slices.find((q) => q.id === state.sel);
  if (s) state.scrub = s.x;
  state.sel = null; state.pt = null;
  views2d.sections.zoom = 1;
  schedule();
}

function addSlice(x) {
  const P = state.params;
  const id = 1 + Math.max(0, ...P.slices.map((s) => s.id || 0));
  P.slices.push({ id, x, adj: {}, deck: [], bottom: [], v: 2 });
  state.sel = id;
}

function setFocus(name) {
  const was = state.focus;
  state.focus = state.focus === name ? null : name;
  $('.stage').dataset.focus = state.focus || '';
  if (phoneTall() && (was === 'view' || state.focus === 'view')) requestAnimationFrame(() => setView(state.view || 'threeq'));   // stand the board up, or lay it back down
  document.querySelectorAll('[data-act="max"]').forEach((b) => {
    const mine = (b.closest('[data-panel]')?.dataset.panel || 'view') === state.focus;
    b.textContent = mine ? '⤡' : '⤢';
    b.title = mine ? 'Back to all views (Esc)' : 'Expand';
  });
  syncPanelTools();
}

function wirePanels() {
  // phones: the three graphs are tabs (one at a time, full width); the choice is remembered
  const setTab = (t) => {
    $('.panels').dataset.tab = t; prefs.mtab = t; savePrefs();
    document.querySelectorAll('#mtabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    requestAnimationFrame(drawPanels);
  };
  $('#mtabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]'); if (!b) return;
    if (prefs.mfold) { prefs.mfold = false; savePrefs(); applyMobileFold(); }   // folded into the tabs: a tap opens it again
    setTab(b.dataset.tab);
  });
  if (prefs.mtab) setTab(prefs.mtab);
  for (const [k, id] of [['bn', 'nose'], ['bt', 'tail']]) {
    const r = $(`#blend-${id}`);
    r.addEventListener('input', () => { const c = secSel(); if (!c) return; c[k] = +r.value; schedule(); });
    r.addEventListener('change', () => saveLocal());
  }
  $('#slicebar').addEventListener('input', (e) => {
    if (e.target.id !== 'scrub') return;
    state.scrub = +e.target.value;
    scrubChanged();
  });
  $('#slicebar').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (state.params.section_pts && secBarClick(b)) return;
    const P = state.params;
    if ('edit' in b.dataset) {                          // shape the section at the scrub position (reuse one that is already there)
      const x = scrubX(state.board), near = P.slices.find((s) => Math.abs(s.x - x) < 0.4);
      if (near) state.sel = near.id; else addSlice(clip(snap(x, 0.25), 2, state.board.params.length - 2));
      if (!prefs.edit) { prefs.edit = true; savePrefs(); syncPanelTools(); }
    } else if ('done' in b.dataset) { exitSection(); return; }
    else if ('del' in b.dataset) { const s = P.slices.find((q) => q.id === state.sel); if (s) state.scrub = s.x; P.slices = P.slices.filter((q) => q.id !== state.sel); state.sel = null; }
    else state.sel = Number(b.dataset.id);
    state.pt = null;
    views2d.sections.zoom = 1;
    saveLocal(); schedule();
  });
  document.querySelectorAll('.panel').forEach((panel) => {
    const name = panel.dataset.panel, v = views2d[name];
    panel.querySelector('.tools').addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act; if (!act) return;
      if (act === 'max') setFocus(name);
      if (act === 'trace') openTrace();
      if (act === 'pts') togglePts(name);
      if (act === 'corner') toggleCorner();
      if (act === 'photo') { state.photoOn = !state.photoOn; syncPhotoButton(); v.redraw(); }
      if (act === 'edit') { prefs.edit = !prefs.edit; if (!prefs.edit) state.pt = null; savePrefs(); syncPanelTools(); drawPanels(); }
      if (act === 'fit') v.fit();
      if (act === 'in') v.zoomBy(1.6);
      if (act === 'vex') {
        const key = name === 'profile' ? 'vexProfile' : 'vexSections';
        prefs[key] = prefs[key] === 1 ? 3 : 1; savePrefs(); v.zoom = 1; syncPanelTools(); v.redraw();
      }
      if (act === 'clear') {
        const P = state.params;
        // clears the anchor points and every handle the curve's measured points were given (angles and arms), so a
        // curve that has got tangled goes back to the smooth one its measurements make
        if (name === 'plan') { P.anchors.outline = []; P.anchors.swallow = []; P.handles.outline = {}; P.handles.swallow = {}; }
        if (name === 'profile') { P.anchors.rocker = []; P.anchors.thickness = []; P.handles.rocker = {}; P.handles.thickness = {}; }
        if (name === 'sections') { const s = P.slices.find((q) => q.id === state.sel); if (s) { s.deck = []; s.bottom = []; } }
        state.pt = null;
        saveLocal(); schedule();
      }
    });
  });
  $('#t-max').addEventListener('click', () => setFocus('view'));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !$('#feedback').hidden || !$('#trace').hidden) return;
    if (state.tool != null) { state.tool = null; renderTools(); drawPanels(); }
    else if (state.secSel != null) { secDone(); saveLocal(); schedule(); }
    else if (state.sel !== null) exitSection();              // Esc leaves the section being shaped first, then an expanded view
    else if (state.focus) setFocus(state.focus);
  });
  syncPanelTools();
}

/** The Profile graph's height exaggeration. On a phone true scale leaves a 3" thick board a few pixels across (in the
 *  graph tab and stood on its nose expanded alike), so there the height is stretched to fill the graph, up to 10
 *  times (the true scale button is hidden on a phone). */
const profileTab = () => NARROW.matches;
function profileVex(v, [x0, x1, y0, y1], pad = 22) {
  if (!profileTab()) return prefs.vexProfile;
  if (v.hold && v.vex) return v.vex;                    // held still while a point is dragged
  const rr = v.c.getBoundingClientRect(), rot = state.focus === 'profile' && phoneTall();
  const W = rot ? rr.height : rr.width, H = rot ? rr.width : rr.height;
  return clip(((H - 2 * pad) / (y1 - y0)) / ((W - 2 * pad) / (x1 - x0)), 1, 10);
}
function syncPanelTools() {
  document.querySelectorAll('.tools [data-act="edit"]').forEach((b) => {
    b.classList.toggle('on', prefs.edit);
    const short = b.closest('[data-panel]').dataset.panel === 'sections';
    b.textContent = prefs.edit ? (short ? 'Editing' : 'Editing points') : (short ? 'Edit' : 'Edit points');
  });
  for (const [name, key] of [['profile', 'vexProfile'], ['sections', 'vexSections']]) {
    const b = document.querySelector(`.panel[data-panel="${name}"] [data-act="vex"]`);
    b.textContent = prefs[key] === 1 ? 'true scale' : 'height ×3';
    b.classList.toggle('on', prefs[key] !== 1);
    b.hidden = name === 'profile' && profileTab();
  }
}

function syncClearButtons() {
  syncPtsButtons();
  const P = state.params, sl = P.slices.find((q) => q.id === state.sel);
  const hk = (n) => Object.keys((P.handles && P.handles[n]) || {}).length;
  const has = { plan: P.anchors.outline.length + P.anchors.swallow.length + hk('outline') + hk('swallow'), profile: P.anchors.rocker.length + P.anchors.thickness.length + hk('rocker') + hk('thickness'), sections: sl ? sl.deck.length + sl.bottom.length : 0 };
  if (P.outline_pts) has.plan = 0;
  if (P.rocker_pts) has.profile = 0;
  if (P.section_pts) has.sections = 0;
  for (const [name, n] of Object.entries(has)) document.querySelector(`.panel[data-panel="${name}"] [data-act="clear"]`).hidden = !n;
}

/* =========================================================================
   Stats and render
   ========================================================================= */
function render(data) {
  updateMesh(data);
  caliperUpdate();                                       // the caliper reads the same spot on the board as it changes
  drawPanels();
  renderSliceBar(data);
  if (upgradeSlices(data)) { saveLocal(); schedule(); }
  refreshSectionGroup(data);
  syncMarks(data);
  syncTools();
  bottomUI.rows?.querySelectorAll('.brow').forEach((el) => { if (!el.contains(document.activeElement)) el._paint?.(); });
  syncClearButtons();
  updateBlanks();
  if (!$('#fin-group')?.contains(document.activeElement)) renderFinRows();
  showRing(data, false);
  const s = data.stats;
  $('#s-vol').textContent = s.volume_l.toFixed(2);
  $('#s-dims').textContent = `${ftin(s.length_in)} × ${fracIn(s.width_in)}″ × ${fracIn(s.thickness_in)}″`;
  $('#s-name').textContent = state.boardName || '';     // the board's name, when it has one
  $('#stats').title = `nose 12″ ${fracIn(s.nose_width_12_in)}″ · tail 12″ ${fracIn(s.tail_width_12_in)}″ · plan area ${s.plan_area_in2.toFixed(0)} sq in · ${(s.triangles / 1000).toFixed(1)}k triangles · ${data.build_ms} ms`;
  $('#warnings').innerHTML = data.warnings.map((w) => `<span>${w}</span>`).join('');

  for (const k of NULLABLE) {                          // blank measurements: show what was worked out
    state.cellEls[k]?.auto(data.params[k]);
    state.fieldEls[k]?.auto?.(data.params[k]);
  }
  const th = state.fieldEls.thickness;
  if (th) {
    const locked = data.params.lock_volume;
    th.el.classList.toggle('auto', locked);
    th.note.hidden = !locked;
    if (locked) th.note.textContent = `foil scaled ×${s.thickness_scale.toFixed(3)} → ${fracIn(s.thickness_in)}″ actual`;
  }
}

/* =========================================================================
   Toolbar, presets, save/load, export
   ========================================================================= */

/* =========================================================================
   Photo trace: a photo of a board -> the outline.
   1. choose a photo   2. tap the nose tip and the tail end, type the length
   3. the edge is found on one side (the board is symmetric, so the other side is its mirror)
   4. "Does this look good?"  yes -> use it, no -> fix the line with points, then use it
   The straightened photo stays behind the Plan graph (Photo button) until the page is reloaded.
   ========================================================================= */
const TR = { step: 'pick', img: null, mark: { nose: null, tail: null }, L: 72, side: 1, frame: null, rect: null, traces: {}, pts: null, auto: null, arms: { tail: null, nose: null }, cut: null };
const traceView = new View2D($('#c-trace'), (v) => drawTrace(v));
Object.assign(traceView, { alwaysEdit: true, self: true });
const TRACE_COL = '#e8c872';

function openTrace() {
  TR.step = TR.img ? 'mark' : 'pick';
  TR.L = state.board?.params.length ?? 72;
  $('#trace').hidden = false;
  traceStep(TR.step);
}
function closeTrace() { $('#trace').hidden = true; }

function traceStep(step) {
  TR.step = step;
  traceView.zoom = 1;
  $('#tr-pick').hidden = step !== 'pick';
  const msg = $('#tr-msg'), act = $('#tr-actions');
  const btn = (label, fn, cls = 'ghost', title = '') => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label; if (title) b.title = title; b.addEventListener('click', fn); return b; };
  act.replaceChildren();
  if (step === 'pick') {
    msg.textContent = 'Pick a photo of the board. It stays on this device.';
    act.append(btn('Cancel', closeTrace));
  } else if (step === 'mark') {
    const next = !TR.mark.nose ? 'the <b>nose tip</b>' : !TR.mark.tail ? 'the <b>tail end</b> (middle of the tail)' : null;
    msg.innerHTML = next ? `Tap ${next} on the photo.` : 'Drag the marks to fine-tune, check the length, then trace.';
    const lab = document.createElement('label');
    lab.innerHTML = 'Board length <input class="cell" id="tr-len" spellcheck="false">';
    const len = lab.querySelector('input');
    len.value = ftin(TR.L);
    len.addEventListener('change', () => { const v = parseVal(len.value); if (Number.isFinite(v) && v >= 40 && v <= 144) TR.L = v; len.value = ftin(TR.L); });
    const go = btn('Trace', () => runTrace(), 'primary');
    go.disabled = !(TR.mark.nose && TR.mark.tail);
    act.append(btn('Another photo', () => $('#tr-file').click()), btn('Clear marks', () => { TR.mark = { nose: null, tail: null }; traceStep('mark'); }),
      document.createElement('span'), lab, btn('Cancel', closeTrace), go);
    act.children[2].className = 'spacer';
  } else if (step === 'review') {
    msg.innerHTML = `Does this look good? The <b>yellow line</b> is the edge it found; the dashed line is its mirror on the other side.${TR.cut ? ' It found a <b>swallow</b> cut (the V at the tail).' : ''}`;
    act.append(btn('Back', () => traceStep('mark')), btn('Trace the other side', () => { TR.side = -TR.side; useTrace(); traceStep('review'); }, 'ghost', 'Use the other edge of the board in the photo'),
      Object.assign(document.createElement('span'), { className: 'spacer' }), btn('No, fix it', () => traceStep('fix')), btn('Yes, use it', applyTrace, 'primary'));
  } else if (step === 'fix') {
    msg.innerHTML = `Drag a point onto the edge of the board, click the line to add a point, double-click a point to remove it. The <b>end points</b> move too (the length follows: <b id="tr-L">${ftin(traceLen())}</b>), and their <b>arms</b> set how the line leaves the tips.${TR.cut ? ' The dashed V is the swallow cut: drag its two points.' : ''}`;
    act.append(btn('Start over', () => { TR.pts = TR.auto.map((p) => [...p]); TR.arms = { tail: null, nose: null }; TR.cut = TR.autoCut && { ...TR.autoCut }; traceView.redraw(); }, 'ghost', 'Go back to the line it found'),
      btn(TR.cut ? 'No swallow cut' : 'Add a swallow cut', () => { TR.cut = TR.cut ? null : { depth: 4, half: 2.5 }; traceStep('fix'); }, 'ghost', 'The tail has a swallow cut (or does not)'),
      Object.assign(document.createElement('span'), { className: 'spacer' }), btn('Cancel', closeTrace), btn('Use this outline', applyTrace, 'primary'));
  }
  requestAnimationFrame(() => traceView.redraw());
}

function loadTracePhoto(file) {
  if (!file) return;
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => {
    const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));      // plenty for a trace, and quick
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    TR.img = c; TR.mark = { nose: null, tail: null }; TR.traces = {};
    traceStep('mark');
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast('That file could not be opened as a picture.'); };
  img.src = url;
}

/** Straighten the photo onto the stringer (tail on the left, nose on the right) and find the edge on both sides. */
function runTrace() {
  const [tx, ty] = TR.mark.tail, [nx, ny] = TR.mark.nose, L = TR.L;
  const dpx = Math.hypot(nx - tx, ny - ty);
  if (dpx < 20) { toast('The nose and tail marks are too close together.'); return; }
  const ppi = Math.min(24, Math.max(6, 1800 / (L + 4)));
  const f = traceFrame(L, ppi, Math.max(15, 0.2 * L), 6);       // room past each end to move the nose and tail points
  const e1 = [(nx - tx) / dpx, (ny - ty) / dpx], e2 = [e1[1], -e1[0]], k = (L / dpx) * ppi;    // e2: up in the photo when the nose points right
  const c = document.createElement('canvas');
  c.width = f.width; c.height = f.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  // photo pixel P -> frame: u = (pad + k/ppi (P - T).e1) ppi,  v = (ymax - k/ppi (P - T).e2) ppi
  g.setTransform(k * e1[0], -k * e2[0], k * e1[1], -k * e2[1],
    f.pad * ppi - k * (e1[0] * tx + e1[1] * ty), f.ymax * ppi + k * (e2[0] * tx + e2[1] * ty));
  g.drawImage(TR.img, 0, 0);
  g.setTransform(1, 0, 0, 1, 0, 0);
  const data = g.getImageData(0, 0, f.width, f.height);
  TR.frame = f; TR.rect = c;
  TR.traces = { 1: traceHalf(data, f, 1), '-1': traceHalf(data, f, -1) };
  const peak = (t) => Math.max(...t.hw);
  // start with the side that found a board and stands out more from the floor
  // (the side whose edge was seen more clearly along its length; then the one that stands out more from the floor)
  const better = (a, b) => (Math.abs(a.quality - b.quality) > 0.03 ? a.quality > b.quality : a.contrast >= b.contrast);
  TR.side = peak(TR.traces[1]) < 2 ? -1 : peak(TR.traces[-1]) < 2 ? 1 : better(TR.traces[1], TR.traces[-1]) ? 1 : -1;
  useTrace();
  if (peak(TR.traces[TR.side]) < 2) {
    toast('Could not find the edge of the board. Check the nose and tail marks, or try a photo on a floor that contrasts more.');
    return;
  }
  traceStep('review');
  if (TR.traces[TR.side].contrast < 45) toast('The board and the floor are close in colour, so check the line carefully.');
}
function useTrace() {
  const tr = TR.traces[TR.side];
  TR.auto = tracePoints(tr, TR.L);
  TR.pts = TR.auto.map((p) => [...p]);
  TR.arms = { tail: null, nose: null };
  TR.cut = tr.notch ? { depth: tr.notch.depth, half: tr.notch.half } : null;
  TR.autoCut = TR.cut && { ...TR.cut };
}
/** The traced line's length now (its tail end and nose tip can be moved while fixing it). */
const traceLen = () => { const p = [...TR.pts].sort((a, b) => a[0] - b[0]); return p[p.length - 1][0] - p[0][0]; };

function applyTrace() {
  if (!TR.pts) return;
  const sorted = [...TR.pts].sort((a, b) => a[0] - b[0]), x0 = sorted[0][0];
  const L = sorted[sorted.length - 1][0] - x0, pts = sorted.map(([x, y]) => [x - x0, y]);      // tail end at 0
  const cut = TR.cut && TR.cut.depth >= 0.75 ? TR.cut : null;
  const base = { ...state.params, outline_pts: null, pts_off: { ...(state.params.pts_off || {}), plan: false } };
  const fit = fitOutline(pts, L, base, buildBoard, { NOSE_TYPES, TAIL_TYPES }, cut, traceCurve(pts, TR.arms));
  applyParams(fit.params);
  $('#preset').value = '';
  state.photo = { canvas: TR.rect, ...TR.frame, flip: TR.side < 0, shift: x0 };
  state.photoOn = true;
  syncPhotoButton();
  closeTrace();
  TR.pts = null; TR.arms = { tail: null, nose: null };                          // the trace's own points are done with: the outline has its few anchor points now
  const nice = (t) => t.replace(/_/g, ' ');
  toast(`Outline traced: ${nice(fit.nose)} nose, ${nice(fit.tail)} tail, within ${fracIn(Math.max(fit.error, 1 / 32), 32)}″ of the line. Fine-tune it with Edit points.`);
}
function syncPhotoButton() {
  const b = document.querySelector('.panel[data-panel="plan"] [data-act="photo"]');
  b.hidden = !state.photo;
  b.classList.toggle('on', !!state.photoOn);
}
/** The straightened photo, faint, behind the Plan graph (world = board inches). */
function drawPhoto(v, ctx, ph, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const x0 = v.X(-ph.pad - (ph.shift || 0)), w = (ph.L + 2 * ph.pad) * v.s, h = 2 * ph.ymax * v.s * v.vex;
  if (ph.flip) { ctx.translate(0, v.Y(0)); ctx.scale(1, -1); ctx.translate(0, -v.Y(0)); }    // the traced side drawn on top, like the graph
  ctx.drawImage(ph.canvas, x0, v.Y(ph.ymax), w, h);
  ctx.restore();
}

function drawTrace(v) {
  if (TR.step === 'pick' || !TR.img) { const ctx = v.begin([0, 1, 0, 1]); return ctx; }
  if (TR.step === 'mark') {
    const iw = TR.img.width, ih = TR.img.height;
    const ctx = v.begin([0, iw, -ih, 0], 1, 12);
    ctx.drawImage(TR.img, v.X(0), v.Y(0), iw * v.s, ih * v.s);
    const { nose, tail } = TR.mark;
    if (nose && tail) {
      ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = TRACE_COL; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(v.X(tail[0]), v.Y(-tail[1])); ctx.lineTo(v.X(nose[0]), v.Y(-nose[1])); ctx.stroke(); ctx.restore();
    }
    for (const key of ['tail', 'nose']) {
      const m = TR.mark[key]; if (!m) continue;
      v.point(ctx, { x: m[0], y: -m[1], kind: 'anchor', color: TRACE_COL, drag: (wx, wy) => { TR.mark[key] = [clip(wx, 0, iw), clip(-wy, 0, ih)]; } });
      ctx.save(); ctx.font = '600 12px "IBM Plex Sans", sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = '#0e1317';
      ctx.strokeText(key, v.X(m[0]) + 10, v.Y(-m[1]) - 8); ctx.fillStyle = TRACE_COL; ctx.fillText(key, v.X(m[0]) + 10, v.Y(-m[1]) - 8); ctx.restore();
    }
    v.curves.push({                                     // tapping anywhere places the next mark
      dist: () => (!TR.mark.nose || !TR.mark.tail ? 0 : Infinity),
      add: (wx, wy) => {
        const key = !TR.mark.nose ? 'nose' : 'tail';
        TR.mark[key] = [clip(wx, 0, iw), clip(-wy, 0, ih)];
        setTimeout(() => traceStep('mark'));
        return { fn: (x, y) => { TR.mark[key] = [clip(x, 0, iw), clip(-y, 0, ih)]; } };
      },
    });
    return ctx;
  }
  // review / fix: the straightened photo in board inches, the traced edge and its mirror
  const f = TR.frame, L = TR.L, sd = TR.side;
  const ctx = v.begin([-f.pad, L + f.pad, -f.ymax * 0.8, f.ymax * 0.8], 1, 14);
  drawPhoto(v, ctx, { canvas: TR.rect, ...f, flip: sd < 0 }, 0.9);
  const pts = [...TR.pts].sort((a, b) => a[0] - b[0]), fn = traceCurve(pts, TR.arms), n = pts.length;
  const xa = pts[0][0], xb = pts[n - 1][0];
  const xs = []; for (let x = xa; x < xb; x += 0.25) xs.push(x); xs.push(xb);
  ctx.save(); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(14,19,23,.7)';
  v.path(ctx, xs, xs.map((x) => fn(x))); ctx.stroke();
  ctx.lineWidth = 1.8; ctx.strokeStyle = TRACE_COL; v.path(ctx, xs, xs.map((x) => fn(x))); ctx.stroke();
  ctx.setLineDash([5, 5]); ctx.lineWidth = 1.2; v.path(ctx, xs, xs.map((x) => -fn(x))); ctx.stroke();
  if (TR.cut) {                                           // the swallow cut: a V from the tail end to its point
    ctx.beginPath(); ctx.moveTo(v.X(xa), v.Y(TR.cut.half)); ctx.lineTo(v.X(xa + TR.cut.depth), v.Y(0)); ctx.lineTo(v.X(xa), v.Y(-TR.cut.half)); ctx.stroke();
  }
  ctx.setLineDash([]); ctx.strokeStyle = 'rgba(232,200,114,.5)'; ctx.beginPath(); ctx.moveTo(v.X(xa), v.Y(0)); ctx.lineTo(v.X(xb), v.Y(0)); ctx.stroke();
  ctx.restore();
  if (TR.step !== 'fix') return ctx;
  const sayLen = () => { const el = $('#tr-L'); if (el) el.textContent = ftin(traceLen()); };
  for (const p of TR.pts) {
    const i = pts.indexOf(p), tail = i === 0, nose = i === n - 1;
    // the tail end and nose tip slide freely along the stringer (points they pass are dropped); the others stay
    // between their neighbours
    const lo = tail ? -f.pad : nose ? pts[0][0] + 12 : pts[i - 1][0] + 0.25, hi = nose ? L + f.pad : tail ? pts[n - 1][0] - 12 : pts[i + 1][0] - 0.25;
    v.point(ctx, { x: p[0], y: p[1], kind: 'anchor', color: TRACE_COL,
      drag: (wx, wy) => {
        p[0] = clip(wx, lo, hi); if (!nose) p[1] = clip(wy, 0, f.ymax);
        if (tail || nose) {
          for (const q of [...TR.pts]) if (q !== p && (nose ? q[0] > p[0] - 0.25 : q[0] < p[0] + 0.25) && q !== pts[nose ? 0 : n - 1]) dropFrom(TR.pts, q);
          sayLen();
        }
      },
      remove: tail || nose ? null : () => dropFrom(TR.pts, p) });
  }
  // arms at the two ends: the direction the line leaves the tip, and how far it holds it
  for (const [key, A, B, dir] of [['tail', pts[0], pts[1], 1], ['nose', pts[n - 1], pts[n - 2], -1]]) {
    const g = Math.abs(B[0] - A[0]), auto = Math.atan(dir * fn.slopes[key === 'tail' ? 0 : n - 1]) * 180 / Math.PI;
    const [deg, len] = TR.arms[key] || [key === 'nose' ? Math.max(auto, 0) : auto, g / 3];
    const a = (deg * Math.PI) / 180, px = Math.max(len * v.s, 18) / v.s;      // at least 18 px out, so it can be grabbed
    v.point(ctx, { x: A[0] + dir * px * Math.cos(a), y: A[1] + px * Math.sin(a), kind: 'arm', color: TRACE_COL, ax: A[0], ay: A[1],
      drag: (wx, wy) => {
        const dx = dir * (wx - A[0]), dy = wy - A[1];
        TR.arms[key] = [clip(Math.atan2(dy, Math.max(dx, 1e-3)) * 180 / Math.PI, key === 'nose' ? 0 : -80, 89), clip(Math.hypot(dx, dy), 0.1, 0.95 * g)];
      },
      remove: () => { TR.arms[key] = null; } });
  }
  if (TR.cut) {
    const c = TR.cut;
    v.point(ctx, { x: xa, y: c.half, kind: 'anchor', color: TRACE_COL, drag: (wx, wy) => { c.half = clip(wy, 0.25, fn(xa) + 0.01); } });
    v.point(ctx, { x: xa + c.depth, y: 0, kind: 'slice', color: TRACE_COL, drag: (wx) => { c.depth = clip(wx - xa, 0.75, 12); } });
  }
  v.curves.push({
    dist: (wx, wy) => { if (wx < xa || wx > xb) return Infinity; return Math.abs(v.Y(fn(wx)) - v.Y(wy)); },
    add: (wx, wy) => {
      const p = [clip(wx, xa + 0.3, xb - 0.3), clip(wy, 0, f.ymax)];
      TR.pts.push(p);
      return { fn: (x, y) => { p[0] = clip(x, xa + 0.3, xb - 0.3); p[1] = clip(y, 0, f.ymax); }, undo: () => dropFrom(TR.pts, p) };
    },
  });
  return ctx;
}

function wireTrace() {
  $('#tr-file').addEventListener('change', (e) => { loadTracePhoto(e.target.files[0]); e.target.value = ''; });
  $('#tr-close').addEventListener('click', closeTrace);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#trace').hidden) { e.stopPropagation(); closeTrace(); } }, true);
}

/* =========================================================================
   Resizable layout: drag the dividers between the sidebar and the views, between the 3D
   view and the graphs, and between the graphs. Double-click a divider to put it back.
   Kept in prefs.layout: side (px), panels (px), cols (three widths, as fr).
   ========================================================================= */
const NARROW = matchMedia('(max-width: 820px)');
function applyLayout() {
  const L = prefs.layout || (prefs.layout = {}), root = document.documentElement.style, stage = $('.stage').style, panels = $('.panels').style;
  if (Number.isFinite(L.side)) root.setProperty('--side-w', `${L.side}px`); else root.removeProperty('--side-w');
  if (Number.isFinite(L.panels)) stage.setProperty('--panels-h', `${L.panels}px`); else stage.removeProperty('--panels-h');
  if (Array.isArray(L.cols) && L.cols.length === 3 && L.cols.every((c) => c > 0)) panels.setProperty('--panel-cols', L.cols.map((c) => `${c.toFixed(3)}fr`).join(' '));
  else panels.removeProperty('--panel-cols');
}
function placeSplitters() {
  const narrow = NARROW.matches;
  for (const el of document.querySelectorAll('.splitter')) {
    const a = el._a, host = el.parentElement, hr = host.getBoundingClientRect(), ar = a.getBoundingClientRect();
    // the splitter between two graphs goes while either is folded; the one between the 3D view and the graphs only
    // while the 3D view or every graph is folded (one graph folded away still leaves graphs to make room for). On a
    // phone only that one stays (the graphs are tabs there), so the 3D view and the graphs can still share the screen
    const panelsIn = [...document.querySelectorAll('.panel')];
    const folded = el.parentElement.classList.contains('panels') ? !!(prefs.fold?.view || [el._a, el._b].some((p) => p && prefs.fold?.[p.dataset.panel]))
      : el._dir === 'row' && !!(prefs.fold?.view || panelsIn.every((p) => prefs.fold?.[p.dataset.panel]) || $('.stage').dataset.gfold === '1');
    const off = (narrow && el._dir !== 'row') || folded || ar.width < 4 || ar.height < 4 || (el._b && el._b.getBoundingClientRect().width < 4 && el._b.getBoundingClientRect().height < 4);
    el.hidden = off;
    if (off) continue;
    if (el._dir === 'col') el.style.left = `${ar.right - hr.left}px`; else el.style.top = `${ar.bottom - hr.top}px`;
  }
}
function wireSplitters() {
  const layout = $('.layout'), stage = $('.stage'), panelsEl = $('.panels'), side = $('.sidebar');
  const panels = [...document.querySelectorAll('.panel')];
  const make = (host, dir, a, b, title, drag, reset) => {
    const el = document.createElement('div');
    el.className = `splitter ${dir}`; el.title = title; el.setAttribute('role', 'separator');
    Object.assign(el, { _a: a, _b: b, _dir: dir });
    host.appendChild(el);
    let on = false;
    el.addEventListener('pointerdown', (e) => { on = true; el.classList.add('on'); try { el.setPointerCapture(e.pointerId); } catch {} e.preventDefault(); });
    el.addEventListener('pointermove', (e) => { if (!on) return; drag(e); applyLayout(); placeSplitters(); });
    const end = () => { if (!on) return; on = false; el.classList.remove('on'); savePrefs(); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('dblclick', () => { reset(); applyLayout(); savePrefs(); requestAnimationFrame(placeSplitters); });
  };
  make(layout, 'col', side, null, 'Drag to make the sidebar wider or narrower · double-click to reset', (e) => {
    const r = layout.getBoundingClientRect();
    prefs.layout.side = Math.round(clip(e.clientX - r.left, 240, Math.max(260, Math.min(720, r.width - 420))));
  }, () => delete prefs.layout.side);
  make(stage, 'row', $('#viewport'), panelsEl, 'Drag to share the space between the 3D view and the graphs · double-click to reset', (e) => {
    const r = stage.getBoundingClientRect();
    prefs.layout.panels = Math.round(clip(r.bottom - e.clientY, 120, Math.max(130, r.height - 120)));
  }, () => delete prefs.layout.panels);
  for (let i = 0; i < 2; i++) {
    make(panelsEl, 'col', panels[i], panels[i + 1], 'Drag to make these graphs wider or narrower · double-click to reset', (e) => {
      const w = panels.map((p) => p.getBoundingClientRect().width), left = panels[i].getBoundingClientRect().left;
      const pair = w[i] + w[i + 1], min = Math.min(150, pair / 2 - 1);
      w[i] = clip(e.clientX - left, min, pair - min); w[i + 1] = pair - w[i];
      const tot = w[0] + w[1] + w[2];
      prefs.layout.cols = w.map((x) => (3 * x) / tot);
    }, () => delete prefs.layout.cols);
  }
  const ro = new ResizeObserver(() => placeSplitters());
  for (const el of [layout, stage, panelsEl, side, $('#viewport'), ...panels]) ro.observe(el);
  NARROW.addEventListener?.('change', placeSplitters);
  applyLayout();
  placeSplitters();
}

function wireUI() {
  wireTrace();
  wireStart();
  wireFold();
  wireSplitters();
  wireLightPad();
  // Bottom turns the board over and looks down on it; every other view puts it deck up again
  document.querySelectorAll('#views button[data-view]').forEach((b) => b.addEventListener('click', () => { state.flip = b.dataset.view === 'bottom'; setView(b.dataset.view); }));
  $('#t-wire').addEventListener('click', (e) => {
    state.wire = !state.wire; setWire();
  });
  $('#bay-gain').addEventListener('input', (e) => { prefs.bayGain = +e.target.value; savePrefs(); setBayGain(); });
  $('#t-light').addEventListener('click', () => { prefs.bay = !prefs.bay; savePrefs(); setLighting(); });
  $('#t-bg').addEventListener('click', () => { prefs.blueBg = !prefs.blueBg; savePrefs(); setLighting(); });
  $('#t-fixed').addEventListener('click', () => { prefs.fixedLight = prefs.fixedLight === false; savePrefs(); setLighting(); });
  $('#btn-undo').addEventListener('click', () => histGo(-1));
  $('#btn-redo').addEventListener('click', () => histGo(1));
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase(), el = document.activeElement;
    if (key !== 'z' && key !== 'y') return;
    if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type === 'text'))) return;   // typing has its own undo
    e.preventDefault();
    histGo(key === 'y' || e.shiftKey ? 1 : -1);
  });
  setLighting();
  wirePanels();
  $('#t-stringer').addEventListener('click', (e) => {
    state.stringer = !state.stringer; stringerGroup.visible = state.stringer; e.currentTarget.classList.toggle('on', state.stringer);
  });

  const sel = $('#preset');
  sel.innerHTML = `<option value="">Custom</option>` +
    Object.keys(state.schema.presets).map((k) => `<option>${k.replace(/"/g, '&quot;')}</option>`).join('');
  sel.addEventListener('change', () => {
    if (!sel.value) return;
    state.fitted = false;
    state.boardName = sel.value;                        // a stock board goes by its name
    applyParams(state.schema.presets[sel.value]);
    saveLocal();
  });

  wireBoards();
  $('#file-load').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    e.target.value = '';
    if (/\.s3dx$/i.test(f.name)) {                       // a Shape3D design: fit a Trey Shaper design to its curves
      const text = await f.text();
      toast('Reading the Shape3D file…');
      setTimeout(() => {
        try {
          setSectionAt(sectionAt);
          const { params, report: r } = importS3dx(text, buildBoard, sectionBase, { NOSE_TYPES, TAIL_TYPES }, { ...state.params, outline_pts: null, rocker_pts: null, deck_pts: null, pts_off: null });
          state.boardName = r.name || f.name.replace(/\.s3dx$/i, ''); applyParams(params); sel.value = ''; state.fitted = false; saveLocal();
          toast(`Shape3D design${r.name ? ` "${r.name}"` : ''}: ${r.nose.replace(/_/g, ' ')} nose, ${r.tail.replace(/_/g, ' ')} tail, ${r.sections} cross sections, ${r.volume.toFixed(1)} L (the file says ${r.fileVolume.toFixed(1)} L). Fins are left out.`);
        } catch (err) { toast(`Could not read that Shape3D file (${err.message}).`); }
      }, 30);
      return;
    }
    try { state.boardName = f.name.replace(/\.json$/i, ''); applyParams(JSON.parse(await f.text())); sel.value = ''; state.fitted = false; saveLocal(); } catch (err) { toast('Could not read that design file.'); }
  });

  const menu = $('#export-menu');
  $('#btn-export').addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
  document.addEventListener('click', () => (menu.hidden = true));
  menu.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    const { fmt, units } = b.dataset;
    const board = fmt === 'txt' ? state.board : buildBoard({ ...state.params, stations: 321, section_points: 160 });
    const name = `surfboard_${ftin(board.params.length).replace(/'/g, 'ft').replace(/"/g, 'in')}_${board.volume_l.toFixed(1)}L`;
    if (fmt === 'stl') saveFile(`${name}.stl`, toSTL(board, units));
    if (fmt === 'obj') saveFile(`${name}.obj`, toOBJ(board, units));
    if (fmt === 's3dx') saveFile(`${name}.s3dx`, exportS3dx(board, name));
    if (fmt === 'txt') saveFile(`${name}_spec.txt`, specSheet(board));
  }));

  wireFeedback();
}

/* =========================================================================
   Saving files. On a normal website this is a plain download. Inside a
   claude.ai page, downloads go through the host, which only accepts some
   file types, so STL / OBJ are wrapped in a .zip there.
   ========================================================================= */
async function saveFile(name, data) {
  const host = typeof window.claude?.use === 'function' ? window.claude : null;
  if (host) {
    let hostDownloads = null;
    try { hostDownloads = await host.use('downloads'); } catch {}
    if (!hostDownloads) { toast('Saving files is not available in this view.'); return; }
    let filename = name, payload = data;
    if (/\.(stl|obj|s3dx)$/i.test(name)) {
      payload = zipOne(name, typeof data === 'string' ? new TextEncoder().encode(data) : data);
      filename = `${name}.zip`;
    }
    try { await hostDownloads.save({ filename, data: payload }); toast(`Saved ${filename}`); }
    catch (e) { if (e?.code !== 'declined') toast(`Could not save: ${e?.message || e?.code || e}`); }
    return;
  }
  if (COARSE && navigator.canShare) {                    // iPhone / iPad: hand the file to the share sheet (Save to Files, AirDrop, Messages)
    const type = { json: 'application/json', txt: 'text/plain', obj: 'text/plain', stl: 'model/stl' }[name.split('.').pop()] || 'application/octet-stream';
    const file = new File([data], name, { type });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; }
      catch (e) { if (e?.name === 'AbortError') return; }   // anything else: fall through to a plain download
    }
  }
  const blob = data instanceof Blob ? data : new Blob([data]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const download = (blob, name) => saveFile(name, blob);

let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3500);
}

/* =========================================================================
   Feedback: a short form whose answers (plus the open design) are copied
   so the tester can paste them into a text or email.
   ========================================================================= */
function feedbackText() {
  const f = $('#feedback-form');
  const q = [['tried', 'Trying to design'], ['worked', 'Worked well'], ['confusing', 'Confusing / wrong'], ['wanted', 'Want next']];
  const lines = ['Surfboard Designer feedback', ''];
  for (const [k, label] of q) { const v = f.elements[k].value.trim(); if (v) lines.push(`${label}: ${v}`, ''); }
  if (f.elements.design.checked && state.board) {
    const s = state.board.stats;
    lines.push(`Board: ${ftin(s.length_in)} x ${fracIn(s.width_in)}" x ${fracIn(s.thickness_in)}", ${s.volume_l.toFixed(1)} L`,
      `Design: ${JSON.stringify(state.params)}`);
  }
  return lines.join('\n');
}

function wireFeedback() {
  const modal = $('#feedback'), form = $('#feedback-form');
  const close = () => (modal.hidden = true);
  $('#btn-feedback').addEventListener('click', () => { modal.hidden = false; form.elements.tried.focus(); });
  $('#fb-cancel').addEventListener('click', close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
  $('#fb-save').addEventListener('click', () => saveFile('surfboard_feedback.txt', feedbackText()));
  const canShareText = COARSE && typeof navigator.share === 'function';
  if (canShareText) $('#fb-send').textContent = 'Send feedback';
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (canShareText) {                                  // straight into Messages / Mail
      try { await navigator.share({ title: 'Surfboard Designer feedback', text: feedbackText() }); return; }
      catch (err) { if (err?.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(feedbackText());
      toast('Copied. Paste it into a text or email.');
    } catch {
      toast('Copy was blocked here. Use "Save as file" instead.');
    }
  });
}

/* =========================================================================
   Boards kept in the app: Save puts the design in this browser's library (Download file still gives a
   .json); Load opens a saved board, a sample board, or a file. Library: localStorage 'surfboard.library',
   { name: { params, saved } }.
   ========================================================================= */
const LIB_KEY = 'surfboard.library';
const libRead = () => { try { const v = JSON.parse(localStorage.getItem(LIB_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const libWrite = (v) => { try { localStorage.setItem(LIB_KEY, JSON.stringify(v)); return true; } catch { return false; } };
const boardFileName = () => (state.boardName || `board_${ftin(state.params.length)}`).replace(/'/g, 'ft').replace(/"/g, 'in').replace(/[^\w.-]+/g, '_');
function defaultBoardName() {
  if (state.boardName) return state.boardName;
  const P = state.params, tail = (P.tail_type || '').replace(/_/g, ' ');
  return `${ftin(P.length)} ${tail}`.trim();
}
function openSave() {
  $('#save-name').value = defaultBoardName();
  const n = Object.keys(libRead()).length;
  $('#save-note').textContent = `Saved boards stay in this browser on this device (${n} saved so far). Use Download file to keep a copy elsewhere or to send it to someone.`;
  $('#savebox').hidden = false;
  setTimeout(() => $('#save-name').select(), 30);
}
function renderLibrary() {
  const lib = libRead(), names = Object.keys(lib).sort((a, b) => String(lib[b].saved).localeCompare(String(lib[a].saved)));
  const mine = $('#lib-mine');
  mine.innerHTML = names.length ? '' : '<div class="empty">Nothing saved yet. Use Save to keep a board here.</div>';
  for (const name of names) {
    const r = document.createElement('div'), when = lib[name].saved ? new Date(lib[name].saved) : null, P = lib[name].params || {};
    r.className = 'row';
    r.innerHTML = `<b></b><small>${P.length ? ftin(P.length) : ''}${when ? ' · ' + when.toLocaleDateString() : ''}</small><button data-a="open">Open</button><button data-a="del" title="Delete this saved board">✕</button>`;
    r.querySelector('b').textContent = name;
    r.querySelector('[data-a="open"]').addEventListener('click', () => { loadBoard(P, name); closeLibrary(); });
    r.querySelector('[data-a="del"]').addEventListener('click', () => {
      if (!confirmDelete(name)) return;
      const v = libRead(); delete v[name]; libWrite(v); renderLibrary();
    });
    mine.appendChild(r);
  }
  const sam = $('#lib-samples');
  sam.innerHTML = '';
  for (const name of Object.keys(state.schema.presets)) {
    const r = document.createElement('div');
    r.className = 'row';
    r.innerHTML = '<b></b><button>Open</button>';
    r.querySelector('b').textContent = name;
    r.querySelector('button').addEventListener('click', () => { loadBoard(state.schema.presets[name], name, name); closeLibrary(); });
    sam.appendChild(r);
  }
}
// deleting asks twice in a row on the same button instead of a browser dialog (dialogs are blocked in some views)
let delArm = null;
function confirmDelete(name) {
  if (delArm === name) { delArm = null; return true; }
  delArm = name; toast(`Press ✕ again to delete "${name}".`); setTimeout(() => { if (delArm === name) delArm = null; }, 4000);
  return false;
}
function loadBoard(params, name, preset = null) {
  state.fitted = false;
  applyParams(params);
  state.boardName = name || null;
  $('#preset').value = preset || '';
  saveLocal(); histCommit();
  closeStart();
}
const openLibrary = () => { renderLibrary(); $('#library').hidden = false; };
const closeLibrary = () => { $('#library').hidden = true; };
function wireBoards() {
  $('#btn-save').addEventListener('click', openSave);
  $('#btn-load').addEventListener('click', openLibrary);
  $('#lib-close').addEventListener('click', closeLibrary);
  $('#lib-file').addEventListener('click', () => { closeLibrary(); closeStart(); $('#file-load').click(); });
  $('#save-cancel').addEventListener('click', () => { $('#savebox').hidden = true; });
  $('#save-file').addEventListener('click', () => {
    const name = $('#save-name').value.trim();
    if (name) state.boardName = name;
    download(new Blob([JSON.stringify(state.params, null, 2)], { type: 'application/json' }), `${boardFileName()}.json`);
  });
  $('#save-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#save-name').value.trim() || defaultBoardName();
    const lib = libRead(), had = name in lib;
    lib[name] = { params: structuredClone(state.params), saved: new Date().toISOString() };
    if (!libWrite(lib)) { toast('Could not save here (the browser storage is full or blocked). Use Download file instead.'); return; }
    state.boardName = name;
    $('#savebox').hidden = true;
    toast(had ? `Saved over "${name}".` : `Saved "${name}". Find it under Load.`);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#library').hidden) closeLibrary();
    if (!$('#savebox').hidden) $('#savebox').hidden = true;
  });
}

/* =========================================================================
   Start screen: New board (type in the measurements, pick the board type, nose and tail, then
   Generate) or Load board. Anything left blank comes from that type's sample board.
   ========================================================================= */
const BOARD_TYPES = [['shortboard', 'Shortboard', "Shortboard 6'0¾\""], ['fish', 'Fish', "Fish 5'6\""], ['midlength', 'Mid-length', "Mid-length 7'6\""], ['longboard', 'Longboard', "Longboard 9'6\""]];
const NEW_FIELDS = [
  ['Size', [['length', 'Length', 'ftin'], ['width', 'Width', 'in'], ['thickness', 'Thickness', 'in']]],
  ['Outline', [['nose_width_12', 'Nose width 12″ in', 'in'], ['tail_width_12', 'Tail width 12″ in', 'in'], ['tail_block_width', 'Tail block width', 'in'], ['wide_point_offset', 'Wide point from center (+ toward nose)', 'in']]],
  ['Rocker', [['nose_rocker', 'Nose rocker', 'in'], ['nose_rocker_12', 'Nose rocker 12″ in', 'in'], ['tail_rocker_12', 'Tail rocker 12″ in', 'in'], ['tail_rocker', 'Tail rocker', 'in']]],
  ['Foil', [['nose_thickness', 'Nose thickness', 'in'], ['nose_thickness_12', 'Thickness 12″ from nose', 'in'], ['tail_thickness_12', 'Thickness 12″ from tail', 'in'], ['tail_thickness', 'Tail thickness', 'in']]],
];
const NOSE_LABELS = { pointed: 'Pointed', semi_pointed: 'Semi-pointed', round: 'Round', blunt: 'Blunt' };
const TAIL_LABELS = { squash: 'Squash', square: 'Square', swallow: 'Swallow', diamond: 'Diamond', round: 'Round', rounded_pin: 'Rounded pin', pin: 'Pin' };
const startPick = { type: 'shortboard', nose: null, tail: null };
const typeBase = () => state.schema.presets[BOARD_TYPES.find((t) => t[0] === startPick.type)[2]];
function openStart(hasSaved) {
  $('#st-home').hidden = false; $('#st-form').hidden = true;
  $('#st-continue').hidden = !hasSaved;
  $('#start').hidden = false;
}
const closeStart = () => { $('#start').hidden = true; };
function renderNewForm() {
  const f = $('#st-form'), base = typeBase();
  const nose = startPick.nose || base.nose_type, tail = startPick.tail || base.tail_type;
  const chips = (key, opts, cur) => `<div class="choice" data-k="${key}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${v === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    f.innerHTML = `<p>Type in what you know. Leave the rest blank: those are worked out from what you typed and the board type, as smooth as possible.</p>
    <h3>Board type</h3>${chips('type', BOARD_TYPES.map((t) => [t[0], t[1]]), startPick.type)}
    <h3>Nose</h3>${chips('nose', Object.keys(NOSE_TYPES).map((k) => [k, NOSE_LABELS[k] || k]), nose)}
    <h3>Tail</h3>${chips('tail', Object.keys(TAIL_TYPES).map((k) => [k, TAIL_LABELS[k] || k]), tail)}
    ${NEW_FIELDS.map(([g, fl]) => `<h3>${g}</h3><div class="start-grid">${fl.map(([k, l, u]) => `<label>${l}<input data-k="${k}" data-u="${u}" inputmode="decimal" placeholder="" value="${(startPick.vals || {})[k] ?? ''}"></label>`).join('')}</div>`).join('')}
    <div class="sheet-actions">
      <button type="button" class="ghost" id="st-back">Back</button>
      <button type="button" class="ghost" id="st-trace" title="Generate, then trace the outline from a photo of a board or template">Generate &amp; trace photo</button>
      <button type="submit" class="primary">Generate</button>
    </div>`;
  f.querySelectorAll('.choice').forEach((c) => c.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    keepVals();
    const k = c.dataset.k;
    if (k === 'type') { startPick.type = b.dataset.v; startPick.nose = null; startPick.tail = null; }
    else startPick[k] = b.dataset.v;
    renderNewForm();
  }));
  f.querySelector('#st-back').addEventListener('click', () => { keepVals(); $('#st-form').hidden = true; $('#st-home').hidden = false; });
  f.querySelector('#st-trace').addEventListener('click', () => { if (generate()) openTrace(); });
}
function keepVals() {
  startPick.vals = {};
  $('#st-form').querySelectorAll('input[data-k]').forEach((i) => { if (i.value.trim()) startPick.vals[i.dataset.k] = i.value.trim(); });
}
function generate() {
  keepVals();
  const base = structuredClone(typeBase()), vals = {};
  for (const [k, v] of Object.entries(startPick.vals || {})) {
    const n = parseVal(v);
    if (!Number.isFinite(n)) { toast(`Could not read "${v}". Use inches, like 19 1/2, or feet and inches, like 6'2".`); return false; }
    vals[k] = n;
  }
  const P = base;
  P.nose_type = startPick.nose || P.nose_type; P.tail_type = startPick.tail || P.tail_type;
  // a new board starts from clean curves (no anchors, handles or edited sections from the sample)
  P.anchors = { outline: [], rocker: [], thickness: [], swallow: [] }; P.handles = { outline: {}, rocker: {}, thickness: {}, swallow: {} };
  P.marks = []; P.slices = [];
  // anything left blank: the length, width and thickness come from the board type; every in-between measurement
  // (12" widths and rockers, foil) is left automatic, so the curves are the smoothest the typed numbers allow
  for (const k of ['nose_width_12', 'tail_width_12', 'nose_rocker_12', 'tail_rocker_12', 'nose_thickness_12', 'tail_thickness_12']) if (!(k in vals)) P[k] = null;
  const kW = Number.isFinite(vals.width) ? vals.width / P.width : 1, kL = Number.isFinite(vals.length) ? vals.length / P.length : 1;
  for (const k of ['tail_block_width', 'swallow_width']) if (Number.isFinite(P[k]) && !(k in vals)) P[k] = Math.round(P[k] * kW * 16) / 16;
  if (!('wide_point_offset' in vals) && Number.isFinite(P.wide_point_offset)) P.wide_point_offset = Math.round(P.wide_point_offset * kL * 4) / 4;
  for (const [k, n] of Object.entries(vals)) P[k] = n;
  // stretches of bottom contour placed from the nose or tail stay where they were; tools from the sample are dropped
  P.tools = [];
  P.lock_volume = false;
  state.fitted = false;
  state.fairFree = ['t12', 'n12'].filter((m) => !((m === 't12' ? 'tail_width_12' : 'nose_width_12') in vals));
  state.fairNext = true; applyParams(P); state.fairNext = false; state.fairFree = null;   // a new board gets a faired outline
  const L = state.params.length;
  state.boardName = `${ftin(L)} ${(TAIL_LABELS[state.params.tail_type] || '').toLowerCase()} ${BOARD_TYPES.find((t) => t[0] === startPick.type)[1].toLowerCase()}`.replace(/\s+/g, ' ').trim();
  $('#preset').value = '';
  histCommit();
  closeStart();
  toast(`Generated: ${ftin(L)} × ${fracIn(state.params.width)}″ × ${fracIn(state.params.thickness)}″. Shape it from here.`);
  return true;
}
function wireStart() {
  $('#st-new').addEventListener('click', () => { $('#st-home').hidden = true; $('#st-form').hidden = false; renderNewForm(); });
  // New board in the top bar: straight to the form (Back goes to the start screen, where Continue returns to this board)
  $('#btn-new').addEventListener('click', () => { $('#st-continue').hidden = false; $('#start').hidden = false; $('#st-home').hidden = true; $('#st-form').hidden = false; renderNewForm(); });
  $('#st-load').addEventListener('click', () => { openLibrary(); });
  $('#st-continue').addEventListener('click', closeStart);
  $('#st-form').addEventListener('submit', (e) => { e.preventDefault(); generate(); });
}

/* =========================================================================
   Collapsing: the 3D view and each graph fold away. With the 3D view folded, the graphs stack up the
   screen, outline on top, then the cross section, then the rocker, each taking an even share.
   prefs.fold = { view, plan, profile, sections }.
   ========================================================================= */
function applyFold() {
  const F = prefs.fold || (prefs.fold = {}), stage = $('.stage'), panels = [...document.querySelectorAll('.panel')];
  stage.dataset.fold3d = F.view ? '1' : '';
  $('#foldbar').hidden = !F.view;
  $('#t-fold').textContent = '▴ 3D';
  for (const p of panels) {
    const f = !!F[p.dataset.panel];
    p.classList.toggle('folded', f);
    const b = p.querySelector('.fold'); if (b) { b.textContent = f ? '▸' : '▾'; b.title = f ? 'Show this graph' : 'Collapse this graph'; }
  }
  const order = ['plan', 'sections', 'profile'], ps = $('.panels').style;
  if (F.view) { ps.setProperty('--panel-rows', order.map((k) => (F[k] ? 'auto' : '1fr')).join(' ')); }
  else ps.removeProperty('--panel-rows');
  // side by side: a folded graph keeps only its title
  if (!F.view && panels.some((p) => F[p.dataset.panel])) {
    const L = prefs.layout?.cols, base = Array.isArray(L) && L.length === 3 ? L : [1.25, 1.25, 1];
    ps.setProperty('--panel-cols', panels.map((p, i) => (F[p.dataset.panel] ? 'auto' : `${base[i].toFixed(3)}fr`)).join(' '));
  } else applyLayout();
  if (panels.every((p) => F[p.dataset.panel]) && F.view) { F.plan = false; applyFold(); return; }   // always keep something to look at
  requestAnimationFrame(() => { placeSplitters(); resize(); drawPanels?.(); });
}
function applyMobileFold() {
  $('.stage').dataset.gfold = prefs.mfold ? '1' : '';
  requestAnimationFrame(() => { resize(); drawPanels?.(); });
}
function wireFold() {
  for (const p of document.querySelectorAll('.panel')) {
    const b = document.createElement('button');
    b.className = 'fold'; b.type = 'button';
    p.querySelector('figcaption').prepend(b);
    b.addEventListener('click', () => {
      // on a phone the graphs are tabs: folding one folds them all down into the tab strip (tap a tab to open again)
      if (matchMedia('(max-width: 820px)').matches) { prefs.mfold = !prefs.mfold; savePrefs(); applyMobileFold(); return; }
      const F = prefs.fold || (prefs.fold = {}); F[p.dataset.panel] = !F[p.dataset.panel]; savePrefs(); applyFold();
    });
  }
  $('#t-fold').addEventListener('click', () => { (prefs.fold || (prefs.fold = {})).view = true; savePrefs(); applyFold(); });
  $('#t-unfold').addEventListener('click', () => { prefs.fold.view = false; savePrefs(); applyFold(); });
  // ✥ move: a drag (or one finger) slides the board instead of turning it; pinch / scroll still zooms
  $('#t-pan').addEventListener('click', () => {
    const on = !$('#t-pan').classList.contains('on');
    $('#t-pan').classList.toggle('on', on);
    controls.mouseButtons.LEFT = on ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.touches.ONE = on ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  });
  wireCaliper();
  $('#t-more').addEventListener('click', () => { $('.viewbar').classList.toggle('open'); $('#t-more').classList.toggle('on', $('.viewbar').classList.contains('open')); });
  $('#t-max2').addEventListener('click', () => $('#t-max').click());
  applyMobileFold();
}

/* ---------- caliper: click a spot on the board, read where it is and how thick the board is there ---------- */
const calMark = new THREE.Group();
{
  const m = new THREE.MeshBasicMaterial({ color: 0x5fd3bc, depthTest: false, transparent: true });
  calMark.add(new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), m));
  const lm = new THREE.LineBasicMaterial({ color: 0x5fd3bc, depthTest: false, transparent: true });
  const thick = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]), lm);
  thick.name = 'thick'; calMark.add(thick);
  calMark.renderOrder = 9; calMark.traverse((o) => { o.renderOrder = 9; });
  calMark.visible = false;
  boardGroup.add(calMark);
}
/** The deck and bottom heights at y out from the stringer on the section at x (null outside the board there). */
function calHeights(board, x, y) {
  const s = sectionAt(board, x);
  const at = (ln) => {
    const Y = ln.y, Z = ln.z, lo = Math.min(...Y);
    if (y <= lo + 1e-6) return Z[Y.indexOf(lo)];          // on the stringer (or the inside edge of a swallow)
    for (let k = 0; k + 1 < Y.length; k++) {
      const a = Y[k], b = Y[k + 1];
      if ((a - y) * (b - y) <= 0 && Math.abs(b - a) > 1e-9) return Z[k] + ((Z[k + 1] - Z[k]) * (y - a)) / (b - a);
    }
    return null;
  };
  const zd = at(s.deck), zb = at(s.bottom);
  return zd === null || zb === null ? null : { zd, zb, h: s.h };
}
function caliperUpdate() {
  const c = state.cal, box = $('#caliper');
  if (!c || !state.board) { calMark.visible = false; box.hidden = true; return; }
  const b = state.board, L = b.params.length, x = clip(c.x, 0, L), H = calHeights(b, x, c.y);
  if (!H) { calMark.visible = false; box.innerHTML = '<span class="muted">That spot is off the board now</span>'; box.hidden = false; return; }
  const z = c.top ? H.zd : H.zb, t = H.zd - H.zb;
  calMark.position.set(x - L / 2, z, -c.side * c.y);
  const ln = calMark.getObjectByName('thick');
  ln.position.set(0, H.zb - z, 0); ln.scale.set(1, Math.max(t, 1e-3), 1);
  calMark.visible = true;
  const ftIn = (v) => `${fracIn(v)}″`;
  box.innerHTML = `<span><b>${ftIn(t)}</b> thick</span><span>${ftIn(x)} from the tail</span><span>${ftIn(L - x)} from the nose</span>`
    + `<span>${ftIn(c.y)} off the stringer</span><span>${ftIn(Math.max(H.h - c.y, 0))} in from the rail</span>`
    + `<span class="muted">${c.top ? 'deck' : 'bottom'} ${ftIn(z)} off a flat table</span>`;
  box.hidden = false;
}
function wireCaliper() {
  const btn = $('#t-cal'), el = renderer.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const setOn = (on) => {
    btn.classList.toggle('on', on); viewport.classList.toggle('caliper-on', on);
    if (!on) { state.cal = null; caliperUpdate(); }
  };
  btn.addEventListener('click', () => setOn(!btn.classList.contains('on')));
  let down = null;
  el.addEventListener('pointerdown', (e) => { down = btn.classList.contains('on') ? [e.clientX, e.clientY] : null; });
  el.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5 || !state.board) return;   // a drag still turns the board
    const r = el.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(boardMesh, false)[0];
    if (!hit) { state.cal = null; caliperUpdate(); return; }
    const q = boardGroup.worldToLocal(hit.point.clone()), L = state.board.params.length;
    // which face: the hit's normal, turned into the board's own frame, points up on the deck
    const nrm = hit.face ? hit.face.normal : new THREE.Vector3(0, 1, 0);   // (the board's mesh sits in the group unmoved)
    state.cal = { x: q.x + L / 2, y: Math.abs(q.z), side: q.z <= 0 ? 1 : -1, top: nrm.y >= 0 };
    caliperUpdate();
  });
}

/* ========================================================================= */
function init() {
  state.schema = { groups: GROUPS, station_table: STATION_TABLE, defaults: DEFAULTS, presets: PRESETS };
  buildControls();
  wireUI();
  const saved = loadLocal();
  const first = Object.keys(state.schema.presets)[0];
  if (!saved) $('#preset').value = first;
  try { state.boardName = saved ? localStorage.getItem('surfboard.name') || null : first; } catch { state.boardName = saved ? null : first; }
  applyParams(saved || state.schema.presets[first]);
  histCommit();                                         // the starting point for undo
  resize();
  applyFold();
  openStart(!!saved);
}
init();

/* Installable app: offline copy via the service worker, and a one-time tip on iPhone / iPad
   (Safari has no install button of its own; it lives under Share). */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  try { navigator.serviceWorker.register('./sw.js').catch(() => {}); } catch {}
}
(() => {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  let seen = false;
  try { seen = localStorage.getItem('surfboard.installTip') === '1'; } catch {}
  const native = !!window.Capacitor?.isNativePlatform?.();      // already the App Store app
  if (!ios || installed || native || seen || window.self !== window.top) return;
  $('#install').hidden = false;
  $('#install-x').addEventListener('click', () => { $('#install').hidden = true; try { localStorage.setItem('surfboard.installTip', '1'); } catch {} });
})();
