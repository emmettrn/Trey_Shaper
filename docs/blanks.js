/**
 * Blank fitting: which catalog blanks the board can be cut out of, and where it sits in each.
 *
 * A blank is its catalog chart: rocker (bottom height), thickness and width at stations measured from the nose
 * (tip, 6", 12", 18", 24", ... center ... 24", 18", 12", 6", tail). Between stations the curves are read smoothly
 * (monotone cubic), so a blank's bottom, deck and outline are what its chart says and nothing more.
 *
 * The board is laid in the blank as a shaper would: its deck as close to the blank's deck as it will go (the
 * skin side, the best foam), slid along the blank and tipped a little nose or tail down to find the place with
 * the most foam to spare under the bottom. It fits when, at every station, the bottom stays above the blank's
 * bottom and the outline inside the blank's. Of the blanks it fits, the closest-fitting comes first (least foam
 * to spare). No DOM: runs in the browser and in Node.
 */

/** Monotone cubic (Fritsch-Carlson) through xs, ys: a reader for any x (held level past the ends). */
function pchip(xs, ys) {
  const n = xs.length, d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i] || 1e-9));
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else { const w1 = 2 * (xs[i + 1] - xs[i]) + (xs[i] - xs[i - 1]), w2 = (xs[i + 1] - xs[i]) + 2 * (xs[i] - xs[i - 1]); m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
  }
  m[0] = d[0] ?? 0; m[n - 1] = d[n - 2] ?? 0;
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

/** A blank's bottom, deck and half width as functions of u (inches from the blank's nose). */
export function blankShape(b) {
  const col = (k) => { const r = b.st.filter((q) => q[k] !== null && Number.isFinite(q[k])); return pchip(r.map((q) => q[0]), r.map((q) => q[k])); };
  const bot = col(1), th = col(2), wd = col(3);
  // a round nose: the chart gives no width at the tip; the outline rounds from the first charted width to the tip
  const w0 = b.st.find((q) => q[3] !== null && Number.isFinite(q[3])), round = b.st[0][3] == null && w0;
  const half = (x) => (round && x < w0[0] ? (w0[3] / 2) * Math.sqrt(Math.max(0, 1 - (1 - x / w0[0]) ** 2)) : wd(x) / 2);
  return { L: b.len, bottom: bot, deck: (x) => bot(x) + th(x), half, thick: th };
}

/** The board as the fit needs it, every station from the tail: its lowest bottom, its highest deck, its half width. */
function boardRows(board) {
  const pr = board._profiles, M = pr.M, n = pr.x.length, rows = [];
  for (let i = 0; i < n; i++) {
    let lo = Infinity, hi = -Infinity;
    for (let m = 0; m < M; m++) { const z = pr.Z[i * M + m]; if (z < lo) lo = z; if (z > hi) hi = z; }
    rows.push({ x: pr.x[i], lo, hi, h: pr.h[i] });
  }
  return { L: board.params.length, rows };
}

/** Lay the board in one blank. Returns the best place (or the nearest miss): s (inches from the blank's nose to the
 *  board's nose), tilt (radians, nose down positive), dz, and the smallest clearances under the bottom and at the
 *  outline, with where each is tightest (inches from the board's nose). */
/** The least foam left all round the board in the blank: deck, bottom, rails and both ends (inches). */
export const BLANK_MARGIN = 1 / 8;
export function fitInBlank(B, rows, L, opts = {}) {
  const M = opts.margin ?? BLANK_MARGIN, S = blankShape(B), c = S.L / 2, deckGap = opts.deckGap ?? M;
  if (L + 2 * M > S.L + 1e-6) return { fits: false, why: 'length', short: L + 2 * M - S.L, margin: M };
  const sMin = M, sMax = S.L - L - M, sStep = Math.max(0.25, (sMax - sMin) / 24), tilts = [];
  for (let d = -1.5; d <= 1.5001; d += 0.25) tilts.push((d * Math.PI) / 180);
  // the outline only depends on where the board sits along the blank
  let best = null;
  for (let s = sMin; s <= sMax + 1e-9; s += sStep) {
    let side = Infinity, sideAt = 0;
    const U = rows.rows.map((r) => s + (L - r.x));
    const blk = U.map((u) => ({ bot: S.bottom(u), deck: S.deck(u), half: S.half(u) }));
    rows.rows.forEach((r, i) => { const g = blk[i].half - r.h; if (g < side) { side = g; sideAt = L - r.x; } });
    for (const t of tilts) {
      // deck: as high as it will go (touching the blank's deck where it is tightest)
      let dz = Infinity;
      rows.rows.forEach((r, i) => { const v = blk[i].deck - deckGap - (r.hi + t * (U[i] - c)); if (v < dz) dz = v; });
      let under = Infinity, underAt = 0;
      rows.rows.forEach((r, i) => { const g = r.lo + t * (U[i] - c) + dz - blk[i].bot; if (g < under) { under = g; underAt = L - r.x; } });
      const score = Math.min(under, side) - M;
      if (!best || score > best.score) best = { s, tilt: t, dz, under, underAt, side, sideAt, score };
    }
  }
  return { ...best, margin: M, fits: best.under >= M - 1e-9 && best.side >= M - 1e-9 };
}

/** Every blank in the list, fitted: those the board fits in first, closest fit (least foam to spare) first; then
 *  the near misses, nearest first. */
export function fitBlanks(board, blanks, { foam = 'all' } = {}) {
  const rows = boardRows(board), L = rows.L, vol = board.volume_l;
  const res = [];
  for (const B of blanks) {
    if (foam !== 'all' && B.foam !== foam) continue;
    const f = fitInBlank(B, rows, L);
    res.push({ blank: B, ...f, spare: B.litres ? B.litres - vol : null });
  }
  res.sort((a, b) => (a.fits !== b.fits ? (a.fits ? -1 : 1) : a.fits ? (a.spare ?? 1e9) - (b.spare ?? 1e9) : (b.score ?? -1e9) - (a.score ?? -1e9)));
  return res;
}

/** The blank's bottom and deck lines and its outline, placed as fitted, in the board's own frame (x from the tail,
 *  heights as the board's): for drawing it behind the board on the Profile and Plan graphs. */
export function blankInBoard(B, f, L) {
  const S = blankShape(B), c = S.L / 2, out = { x: [], bottom: [], deck: [], half: [] };
  for (let k = 0; k <= 200; k++) {
    const u = (S.L * k) / 200, x = L - (u - f.s);
    out.x.push(x); out.bottom.push(S.bottom(u) - f.tilt * (u - c) - f.dz); out.deck.push(S.deck(u) - f.tilt * (u - c) - f.dz); out.half.push(S.half(u));
  }
  return out;
}
