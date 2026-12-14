/**
 * Fin marks: where the fins go, drawn as pencil lines on the bottom (and in plan) to see the setup. Not fins
 * themselves: no fin boxes or plugs, no foil, no cant. A fin is placed by the front of its base: inches up from the
 * tail, inches in from the rail (a side fin; a centre fin sits on the stringer), its toe in degrees (the front turned
 * in toward the stringer) and its base length. A side fin comes as a pair, mirrored on both rails.
 * No DOM: runs in the browser and in Node.
 */

export const FIN_SETUPS = {
  single: { label: 'Single', fins: [{ side: 'center', x: 11, rail: 0, toe: 0, len: 6 }] },
  twin: { label: 'Twin', fins: [{ side: 'pair', x: 10.5, rail: 1.25, toe: 3, len: 5 }] },
  thruster: { label: 'Thruster', fins: [{ side: 'pair', x: 11.125, rail: 1.25, toe: 3, len: 4.375 }, { side: 'center', x: 8, rail: 0, toe: 0, len: 4.5 }] },
  quad: { label: 'Quad', fins: [{ side: 'pair', x: 11, rail: 1.25, toe: 3, len: 4.375 }, { side: 'pair', x: 5.5, rail: 1.5, toe: 1.5, len: 4 }] },
  twinzer: { label: 'Twinzer', fins: [{ side: 'pair', x: 9.5, rail: 1, toe: 3, len: 4.25 }, { side: 'pair', x: 13, rail: 0.875, toe: 3, len: 2.5 }] },
  bonzer: { label: 'Bonzer', fins: [{ side: 'center', x: 9, rail: 0, toe: 0, len: 4.5 }, { side: 'pair', x: 12, rail: 1.5, toe: 6, len: 6 }] },
  two_plus_one: { label: '2+1', fins: [{ side: 'center', x: 10.5, rail: 0, toe: 0, len: 5 }, { side: 'pair', x: 11, rail: 1, toe: 3, len: 3 }] },
};

const num = (v, d, lo, hi) => (Number.isFinite(+v) && v !== null ? Math.min(Math.max(+v, lo), hi) : d);
/** The fins as saved (P.fins = { setup, list }), checked: unknown values fall back, numbers kept in range. */
export function cleanFins(f, L = 96) {
  const list = Array.isArray(f?.list) ? f.list : [];
  return {
    setup: typeof f?.setup === 'string' ? f.setup : 'none',
    list: list.slice(0, 12).map((q) => ({
      side: q?.side === 'center' ? 'center' : 'pair',
      x: num(q?.x, 10, 0.5, L - 1), rail: num(q?.rail, 1, 0, 12), toe: num(q?.toe, 0, -15, 15), len: num(q?.len, 4.5, 0.5, 14),
    })),
  };
}

/** Each fin's base in plan, [[x, y] front, [x, y] back] (inches; x from the tail, y across, + on one rail). */
export function finBases(board, fins) {
  const pr = board._profiles, L = board.params.length, out = [];
  const half = (xq) => {
    const xs = pr.x; let i = 0; while (i < xs.length - 2 && xs[i + 1] < xq) i++;
    const f = Math.min(Math.max((xq - xs[i]) / Math.max(xs[i + 1] - xs[i], 1e-9), 0), 1); return pr.h[i] + f * (pr.h[i + 1] - pr.h[i]);
  };
  for (const q of cleanFins(fins, L).list) {
    const th = (q.toe * Math.PI) / 180, dx = q.len * Math.cos(th), dy = q.len * Math.sin(th);
    if (q.side === 'center') { out.push([[q.x, 0], [q.x - q.len, 0]]); continue; }
    const yf = Math.max(half(q.x) - q.rail, 0);
    for (const s of [1, -1]) out.push([[q.x, s * yf], [q.x - dx, s * (yf + dy)]]);   // toe in: the front sits nearer the stringer
  }
  return out;
}

/** The bottom's height at (x, y) (inches, the board's own frame: z up), from the built sections. */
export function bottomZ(board, xq, yq) {
  const { x, Y, Z, M } = board._profiles;
  let i = 0; while (i < x.length - 2 && x[i + 1] < xq) i++;
  const at = (k) => {
    let km = 0; for (let m = 0; m < M; m++) if (Y[k * M + m] > Y[k * M + km]) km = m;     // the widest row: the bottom runs on from there to the stringer
    const ya = Math.abs(yq);
    for (let m = km; m < M - 1; m++) {
      const y0 = Y[k * M + m], y1 = Y[k * M + m + 1];
      if ((y0 - ya) * (y1 - ya) <= 0 && y0 !== y1) { const f = (ya - y0) / (y1 - y0); return Z[k * M + m] + f * (Z[k * M + m + 1] - Z[k * M + m]); }
    }
    return Z[k * M + M - 1];
  };
  const f = Math.min(Math.max((xq - x[i]) / Math.max(x[i + 1] - x[i], 1e-9), 0), 1);
  return at(i) + f * (at(i + 1) - at(i));
}
