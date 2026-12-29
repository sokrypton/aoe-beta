// The Lumber Camp and the Mining Camp: two leg-frames under a beam, a tool at work on it, its goods stacked in front. Each
// look's shapes (campThings), what moves and when (campPose) and the 2D drawing; pov3d's camp3 builds the same shapes.
// Tiles, from the camp's corner: x right-down, z left-down, y up. Viewer-only.
// The looks: 'axe' — with Bow Saw researched, 'saw' — and 'gold' or 'stone', whichever ore lies nearest. In the Dark Age
// neither works yet: a little shed over its goods, 'shedwood', 'shedgold' or 'shedstone' (SHED).
const CAMP = { cycle: 250, hy: 1.12, hz: 0.5, wood: { xs: [0.13, 0.835], ax: 0.4825, gx: 0.445 }, mine: { xs: [0.035, 0.635], ax: 0.335 }, frame: '#6e5138', rail: '#8a6a48', iron: '#4d5257', steel: '#d5dade', haft: '#b58a5a', molten: '#ffb52e', slope: 0.402 };   // (slope: how far in a frame's legs lean, a tile up — the beam lies in the fork over where they cross)
const CAMP_WHEN = { far: SITE_OPEN, near: 0.14, cross: 0.34, beam: 0.48, floor: 0.6, tool: 0.76, goods: 0.9 };
const CAMP_ORE_R = 7;
const _campLooks = new WeakMap();
const isShed = look => look.startsWith('shed');
function campLook(e){
  const shed = ageBonus(e.team) < 1 ? 'shed' : '';
  if (e.btype === 'LCAMP') return shed ? 'shedwood' : hasUpgrade(e.team, 'bow_saw') ? 'saw' : 'axe';
  const { x, y } = e.at || e, now = artNow(), had = _campLooks.get(e); if (had && had.x === x && had.y === y && now - had.t < 1000) return shed + had.look;
  let best = Infinity, look = had && had.x === x && had.y === y ? had.look : 'gold';   // (worked out all round: as it was)
  for (let v = Math.max(0, y - CAMP_ORE_R); v <= Math.min(MAP - 1, y + CAMP_ORE_R); v++) for (let u = Math.max(0, x - CAMP_ORE_R); u <= Math.min(MAP - 1, x + CAMP_ORE_R); u++) {
    const t = map[v] && map[v][u]; if (!t || !(t.res > 0) || (t.t !== TERRAIN.GOLD && t.t !== TERRAIN.STONE)) continue;
    const d = (u - x) ** 2 + (v - y) ** 2; if (d < best || (d === best && t.t === TERRAIN.GOLD)) { best = d; look = t.t === TERRAIN.GOLD ? 'gold' : 'stone'; } }
  _campLooks.set(e, { x, y, t: now, look }); return shed + look;
}
// A camp works when a load comes in (lastDropTick): the whole job once — the log (the stone) comes in, is cut, the pieces
// go to the pile — and it stands empty again, its tool ready. What comes in meanwhile starts nothing. CAMP_SPAN: a job from
// its first moment to its last, on the tool's own count (0: the first blow; before it the log comes in).
const CAMP_SPAN = { axe: [-0.14, 0.97], saw: [-0.14, 0.98], gold: [0.26, 1], stone: [-0.12, 0.975] };
const _campWork = new Map();
// → { clk: where in its two alternating jobs it is, on: whether it is at work }
function campWork(e, look){
  const now = simClock() * 30, C = CAMP.cycle;
  if (e.labDrops) { const q = now / (C + 45), n = Math.floor(q), t = (q - n) * (C + 45) - 45; return { clk: n % 2 * C + Math.max(0, t), on: t > 0 }; }   // (the lab: a load a second and a half after each job)
  let W = _campWork.get(e.id); if (!W || W.x !== e.x || W.y !== e.y || W.look !== look) _campWork.set(e.id, W = { x: e.x, y: e.y, look, n: 0, t0: null, drop: W && W.x === e.x && W.y === e.y ? W.drop : undefined });
  if (W.t0 !== null && (now - W.t0 >= C || now < W.t0)) { W.n++; W.t0 = null; }
  if (e.lastDropTick !== undefined && e.lastDropTick !== W.drop) { if (W.t0 === null && Math.abs(tick - e.lastDropTick) < T30(60)) W.t0 = now; W.drop = e.lastDropTick; }
  return { clk: W.n % 2 * C + (W.t0 === null ? 0 : now - W.t0), on: W.t0 !== null };
}

// ---- Shapes. A mesh is a list of faces { p: its corners, seen anticlockwise from outside, col, round: lit as a curve about x }
const campArc = (a0, a1, n, r, o = 0) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [r * Math.sin(a), r * Math.cos(a) + o]; });
// A section [y, z] swept along xs, its last side (back to its first point) a cut face; its ends cut faces too
function campSweep(xs, sec, cutCol = TREE_CUT){
  const R = xs.map(sec), n = R[0].length, P = (i, j) => [xs[i], ...R[i][j]], f = [];
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j < n; j++) { const k = (j + 1) % n, last = k === 0; f.push({ p: [P(i, j), P(i + 1, j), P(i + 1, k), P(i, k)], col: last ? cutCol : TREE_BARK, round: !last }); }
  f.push({ p: R[0].map((_, j) => P(0, j)), col: cutCol }, { p: R[0].map((_, j) => P(xs.length - 1, j)).reverse(), col: cutCol });
  return f;
}
// A log lying along x, notched D deep and w to each side of x = 0 in its upper front
function campNotched(x0, x1, r, D, w, from = null, n = 16){
  const xs = [x0, -w, -w * 0.5, 0, w * 0.5, w, x1].filter(x => !from || (from < 0 ? x < 0 : x > 0)); if (from) from < 0 ? xs.push(-0.006) : xs.unshift(0.006);
  return campSweep(xs, x => { const d = Math.max(0, D * (1 - Math.abs(x) / w)), b = d > 0 ? Math.acos(Math.max(-1, 1 - d / r)) : 0, a = Math.PI / 6; return campArc(a + b, a + 2 * Math.PI - b, n, r); });
}
// Half a log cut upright along its length (s: its front or back half), opening past x = bx, the far end out by `open`
const campHalf = (s, x0, x1, r, bx, open, n = 8) => campSweep(bx > x0 + 1e-3 && bx < x1 - 1e-3 ? [x0, bx, x1] : [x0, x1], x => campArc(...(s > 0 ? [-0.5, 0.5] : [0.5, 1.5]).map(k => k * Math.PI), n, r, s * (0.004 + open * Math.max(0, x - bx))));
// A flat outline [z, y] (clockwise seen from +x) given a thickness along x
const campPlate = (P, x0, x1, col) => { const at = (x, [z, y]) => [x, y, z], n = P.length; return [{ p: P.map(q => at(x1, q)).reverse(), col }, { p: P.map(q => at(x0, q)), col }, ...P.map((q, i) => ({ p: [at(x0, P[(i + 1) % n]), at(x0, q), at(x1, q), at(x1, P[(i + 1) % n])], col }))]; };
// A long block along x, its foot and top half-widths w0 and w1
const campBar = (w0, w1, h, l, col) => { const a = l / 2, q = [[-w0, 0], [w0, 0], [w1, h], [-w1, h]], at = (x, i) => [x, q[i][1], q[i][0]]; return [...[0, 1, 2, 3].map(i => ({ p: [at(-a, i), at(-a, (i + 1) % 4), at(a, (i + 1) % 4), at(a, i)].reverse(), col })), { p: [0, 1, 2, 3].map(i => at(a, i)).reverse(), col }, { p: [0, 1, 2, 3].map(i => at(-a, i)), col }]; };
// A convex stone from its planes [nx, ny, nz, how far out, colour]
function campStone(P){
  const D = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], C = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], n = P.length, by = P.map(() => []);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const ij = C(P[i], P[j]); for (let m = j + 1; m < n; m++) { const d = D(ij, P[m]); if (Math.abs(d) < 1e-5) continue;
    const a = C(P[j], P[m]), b = C(P[m], P[i]), p = [0, 1, 2].map(q => (a[q] * P[i][3] + b[q] * P[j][3] + ij[q] * P[m][3]) / d);
    if (P.every(q => D(q, p) <= q[3] + 1e-6)) for (const q of [i, j, m]) if (!by[q].some(o => Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]) < 1e-5)) by[q].push(p); } }
  return by.flatMap((V, i) => { if (V.length < 3) return []; const c = [0, 1, 2].map(q => V.reduce((s, p) => s + p[q], 0) / V.length), e = V[0].map((w, q) => w - c[q]), f = C(P[i], e), ang = p => { const w = p.map((s, q) => s - c[q]); return Math.atan2(D(w, f), D(w, e)); };
    return [{ p: V.slice().sort((a, b) => ang(a) - ang(b)), col: P[i][4], edge: true }]; });
}

// What's drawn on a log's bark and ends (2D): streaks along it, clear of a notch w to each side of 0, and rings; s: only its
// front or back half, moved out by off(x). A line { p: its points, n: the way its face looks }
function campGrain(x0, x1, r, { w = 0, s = 0, off = () => 0, ends = 3 } = {}){
  const at = (x, a, k = 1.004) => [x, r * k * Math.sin(a), r * k * Math.cos(a) + off(x)], out = [], l = x1 - x0;
  for (const [a0, u, v] of [[1.3, 0.05, 0.26], [1.12, 0.66, 0.9], [0.62, 0.3, 0.52], [0.34, 0.06, 0.24], [0.2, 0.7, 0.93], [-0.12, 0.36, 0.6], [1.62, 0.36, 0.6]]) { const a = s < 0 ? Math.PI - a0 : a0, xa = x0 + l * u, xb = x0 + l * v; if ((w && xb > -w - 0.02 && xa < w + 0.02) || (s && a0 > 1.5)) continue; out.push({ p: [at(xa, a), at(xb, a)], n: [0, Math.sin(a), Math.cos(a)] }); }
  const rings = [], from = s ? (s > 0 ? -Math.PI / 2 : Math.PI / 2) : 0, sweep = s ? Math.PI : 2 * Math.PI;
  for (const [x, n, on] of [[x0 - 0.002, -1, ends & 1], [x1 + 0.002, 1, ends & 2]]) if (on) for (const k of [0.68, 0.36]) rings.push({ p: Array.from({ length: 13 }, (_, i) => at(x, from + sweep * i / 12, k)), n: [n, 0, 0] });
  return [{ k: 'lines', L: out, col: 'rgba(30,14,8,0.5)', w: 1 }, { k: 'lines', L: rings, col: 'rgba(120,75,35,0.6)', w: 0.8 }];
}
// …and on a long block (campBar): 'plank' grain, a gold bar's stamp and shine, a dressed stone's edge and tool marks
function campMarks(kind, w, h, l){
  const up = [0, 1, 0], fr = [0, 0, 1], a = l / 2, T = (x, z) => [x, h + 0.001, z], F = (x, y) => [x, y, w + 0.001], L = (p, n) => ({ p, n });
  if (kind === 'plank') return [{ k: 'lines', col: 'rgba(120,76,34,0.5)', w: 0.8, L: [L([T(-a * 0.9, -w * 0.5), T(a * 0.25, -w * 0.42)], up), L([T(-a * 0.45, w * 0.05), T(a * 0.92, w * 0.02)], up), L([T(-a * 0.92, w * 0.55), T(-a * 0.1, w * 0.6)], up), L([T(a * 0.2, w * 0.58), T(a * 0.8, w * 0.55)], up), L([F(-a * 0.7, h * 0.5), F(a * 0.2, h * 0.45)], fr)] }];
  if (kind === 'gold') { const q = w * 0.5, b = a * 0.62; return [{ k: 'lines', col: 'rgba(130,84,0,0.6)', w: 0.8, L: [L([T(-b, -q), T(b, -q), T(b, q), T(-b, q), T(-b, -q)], up)] }, { k: 'lines', col: 'rgba(255,250,205,0.9)', w: 1.1, L: [L([T(-a * 0.92, w * 0.96), T(a * 0.92, w * 0.96)], up)] }]; }
  return [{ k: 'lines', col: 'rgba(255,255,255,0.75)', w: 1, L: [L([T(-a * 0.92, w * 0.95), T(a * 0.92, w * 0.95)], up)] }, { k: 'lines', col: 'rgba(50,58,64,0.4)', w: 0.8, L: [L([F(-a * 0.55, h * 0.7), F(-a * 0.35, h * 0.48)], fr), L([F(a * 0.1, h * 0.45), F(a * 0.32, h * 0.22)], fr), L([T(-a * 0.3, -w * 0.4), T(0, -w * 0.25)], up)] }];
}
// A gold bar or a dressed block of stone, i its shade; at: its foot's middle; next: it lies against another behind it (gap:
// the dark between two bars). ink, mark, gap: the 3D's, the 2D inks each by itself
function campIngot(kind, i, at = [0, 0, 0], next = false){
  const [w0, w1, h, l, cols] = kind === 'gold' ? [0.11, 0.074, 0.14, 0.3, ['#f2b51c', '#f7c02c', '#ffd23f']] : [0.115, 0.115, 0.17, 0.25, ['#b3b9bd', '#c3c9cc', '#d2d7d9']], put = q => q.map((v, k) => v + at[k]);
  return [{ k: 'mesh', f: campBar(w0, w1, h, l, cols[i % 3]).map(q => ({ ...q, p: q.p.map(put) })), edge: true, ink: kind === 'gold' ? '#3d2600' : '#2b3034' }, ...(next && w0 > w1 ? [{ k: 'gap', p: [[-w0, 0], [-w1, h - 0.002], [w1 - 2 * w0, h - 0.002]], at, l: l - 0.012 }] : []), ...campMarks(kind, w1, h, l).map(m => ({ ...m, mark: kind === 'gold', L: m.L.map(q => ({ ...q, p: q.p.map(put) })) }))];
}
// The bow saw's blade: a flat bar toothed down both its edges
function campBlade(w, y0, y1, t, col, n = 13){
  const q = (x, y, z) => [x, y, z], f = [{ p: [q(-w, y0, t), q(w, y0, t), q(w, y1, t), q(-w, y1, t)], col }, { p: [q(-w, y1, -t), q(w, y1, -t), q(w, y0, -t), q(-w, y0, -t)], col }, { p: [q(w, y0, t), q(w, y0, -t), q(w, y1, -t), q(w, y1, t)], col }, { p: [q(-w, y0, -t), q(-w, y0, t), q(-w, y1, t), q(-w, y1, -t)], col }, { p: [q(-w, y1, t), q(w, y1, t), q(w, y1, -t), q(-w, y1, -t)], col }, { p: [q(-w, y0, -t), q(w, y0, -t), q(w, y0, t), q(-w, y0, t)], col }];
  const d = (y1 - y0 - 0.12) / n; for (let i = 0; i < n; i++) { const a = y0 + 0.03 + i * d, b = a + d * 0.92, m = (a + b) / 2; for (const s of [-1, 1]) { const T = z => s > 0 ? [q(w, a, z), q(w + 0.02, m, z), q(w, b, z)] : [q(-w, b, z), q(-w - 0.02, m, z), q(-w, a, z)]; f.push({ p: T(t), col }, { p: T(-t).reverse(), col }); } }
  return f;
}
// A leg-frame at x: its back and front leg, the bar across them, the ropes they are tied with; k: how far up a leg goes
const campLeg = (x, front, k = 1, extra) => { const y = 1.27 * k, z = CAMP.slope * y; return { k: 'rod', a: [x, 0, front ? 0.86 : 0.14], b: [x, y, front ? 0.86 - z : 0.14 + z], r: 0.036, col: CAMP.frame, cut: 'top', ...extra }; };
// (lash: a band of cloth in its team's colour, close about a pole. The bar runs from leg to leg, its ends in their bands)
// (CAMP_LOG: half the length of the log at work, out through both frames; CAMP_LIES: how high it lies on their bars; CAMP_SAW: how far the saw goes each way; CAMP_GUIDE: half the height of the block it runs through)
const CAMP_BAR = 0.3, CAMP_LOG = 0.53, CAMP_LOG_R = 0.108, CAMP_LIES = CAMP_BAR + 0.03 + CAMP_LOG_R, CAMP_SAW = 0.225, CAMP_GUIDE = 0.07, campCross = x => { const zs = [0.14 + CAMP.slope * CAMP_BAR, 0.86 - CAMP.slope * CAMP_BAR]; return [{ k: 'rod', a: [x, CAMP_BAR, zs[0]], b: [x, CAMP_BAR, zs[1]], r: 0.032, col: CAMP.frame, foot: false }, ...zs.map((z, i) => { const h = 0.062, s = (i ? -1 : 1) * CAMP.slope * h; return { k: 'lash', a: [x, CAMP_BAR - h, z - s], b: [x, CAMP_BAR + h, z + s], r: 0.047 }; })]; };
const campTie = x => { const y = 0.36 / CAMP.slope; return [{ k: 'lash', a: [x, y - 0.075, 0.5], b: [x, y + 0.075, 0.5], r: 0.066 }]; };

// ---- The Dark Age shed: boards behind and on its left, its right end open, its goods out of it a little, under the Dark Age
// house's own roof (roof: a part of houseForm's, heights in art px)
const SHED = { roof: { b: [0.05, 0.08, 0.86, 0.92], y: 0, H: 18, R: 17, end: 'a' }, cols: ['#a9825a', '#9c764f', '#b08a60', '#a07a52'] };
// A wall of boards lying one on another, along x at z = c (or along z at x = c), h high in n boards; gable: a peak that much over it; from, to: only
// those of its boards (the peak comes after the last)
function shedWall(ax, c, a0, a1, h, n, gable = 0, from = 0, to = n + 1, th = 0.045){
  const f = [], q = (a, y, d) => ax === 'x' ? [a, y, d] : [d, y, a], F = (P, col) => f.push({ p: ax === 'x' ? P : P.slice().reverse(), col });
  for (let i = from; i < Math.min(n, to); i++) { const y0 = h * i / n, y1 = h * (i + 1) / n, col = SHED.cols[i * 3 % 4];
    F([q(a0, y0, c + th), q(a1, y0, c + th), q(a1, y1, c + th), q(a0, y1, c + th)], col); F([q(a1, y0, c), q(a0, y0, c), q(a0, y1, c), q(a1, y1, c)], col); F([q(a1, y0, c + th), q(a1, y0, c), q(a1, y1, c), q(a1, y1, c + th)], col); F([q(a0, y0, c), q(a0, y0, c + th), q(a0, y1, c + th), q(a0, y1, c)], col); }
  const m = (a0 + a1) / 2, col = SHED.cols[2], y = h * Math.min(n, to) / n, y1 = h + gable * th / (m - a0 + th); if (gable && to > n) { const G = d => [[a0, h], [a1, h], [a1, y1], [m, h + gable], [a0, y1]].map(([a, y]) => q(a, y, d)); F(G(c + th), col); F(G(c).reverse(), col); } else F([q(a0, y, c + th), q(a1, y, c + th), q(a1, y, c), q(a0, y, c)], col);
  return { k: 'mesh', f, edge: true };
}
// (the back wall stands between the two side ones: no two in one place, to flicker in the 3D)
// (built from the ground up: its posts, its boards one by one round the three walls, its goods stacked in it, its roof last.
// boards: a wall's, each { when, s }, and upto: the wall with its first k on)
function shedThings(look){
  const { roof, roof: { b: [a0, b0, a1, b1] } } = SHED, h = roof.H / TREE_HPX, N = 4, still = [], add = (l, when, s, part, grow = false) => still.push({ l, when, s, grow, part });
  const post = z => add(z < 0.5 ? 2.5 : 25, SITE_OPEN, [{ k: 'rod', a: [a1 - 0.03, 0, z], b: [a1 - 0.03, h, z], r: 0.036, col: CAMP.frame }], 'post', true); post(b0 + 0.03); post(b1 - 0.03);
  [[1, 'back', 'z', a0, b0 + 0.045, b1 - 0.045, roof.R / TREE_HPX - 0.05], [2, 'far', 'x', b0, a0, a1 - 0.03, 0], [24, 'near', 'x', b1 - 0.045, a0, a1 - 0.03, 0]].forEach(([l, part, ax, c, p0, p1, gable], w) => {
    const wall = (from, to) => [shedWall(ax, c, p0, p1, h, N, gable, from, to)], n = gable ? N + 1 : N;
    still.push({ l, part, s: wall(), upto: Array.from({ length: n + 1 }, (_, k) => k ? wall(0, k) : []), boards: Array.from({ length: n }, (_, i) => ({ when: 0.07 + 0.5 * (i * 3 + w) / (N * 3 + 1), s: wall(i, i + 1) })) }); });
  add(30, 0.92, [{ k: 'thatch', p: roof }], 'roof');
  const goods = (rows, put) => { const n = rows.flat().length; let i = 0; rows.forEach((zs, y) => { for (const z of zs) { put(z, y, i, 0.6 + 0.26 * i / (n - 1)); i++; } }); };   // (lowest and farthest first)
  if (look === 'shedwood') goods([[0.31, 0.5, 0.69], [0.405, 0.595]], (z, y, i, when) => add(6 + i, when, [{ k: 'log', x0: 0.3, x1: 1.0, y: 0.09 + 0.155 * y, z, r: 0.09, col: ['#84503d', '#6f4336', '#94604a'][i % 3] }], 'goods'));
  else { const kind = look.slice(4), gold = kind === 'gold';
    goods((gold ? [[0.28, 0.5, 0.72], [0.39, 0.61], [0.5]] : [[0.27, 0.5, 0.73], [0.385, 0.615]]), (z, y, i, when) => (gold ? [0.55, 0.85] : [0.6, 0.85]).forEach((x, k) => add(6 + y * 3 + k + z, when, campIngot(kind, i, [x, y * (gold ? 0.142 : 0.172), z], z > [0.28, 0.39, 1][y]), 'goods'))); }
  return { look, still, live: {} };
}
// …broken: its posts snap and its roof comes down on its goods at that end; then right down, its boards with it
function shedWreck(look, stage, f){
  const W = [], low = stage === 2, k = f * f, { roof: { b: [, b0, a1, b1] } } = SHED;
  for (const q of campThings(look).still) if (q.part === 'goods' || (!low && q.part === 'back')) W.push({ l: q.l, s: q.s, m: {}, part: q.part });
    else if (q.part === 'roof') W.push({ l: q.l, s: q.s, m: low ? { x: -0.02, y: -0.36, rz: -0.06 } : { x: -0.075 * k, rz: -0.17 * k } });
  if (!low) for (const [l, z] of [[2, b0], [24, b1 - 0.045]]) W.push({ l, s: [shedWall('x', z, SHED.roof.b[0], a1 - 0.03, SHED.roof.H / TREE_HPX * 0.75, 3)], m: {} });   // (their top boards gone under it)
  if (low) W.push({ l: 1, s: [shedWall('z', SHED.roof.b[0], b0, b0 + 0.45, 0.34, 3)], m: {} });
  for (const [l, z, h] of [[2.5, b0 + 0.03, 0.2], [25, b1 - 0.03, 0.14]]) W.push({ l, s: [{ k: 'rod', a: [a1 - 0.03, 0, z], b: [a1 - 0.03, h, z], r: 0.036, col: CAMP.frame, snap: true }], m: {} });
  return W;
}

// ---- Each look's things → { still: [{ when, grow, l, s: shapes }], live: { name: { l, v: [shapes, a variant each] } } }. l: its
// place in the 2D's back-to-front order. A shape: rod { a, b, r }, box { b: [x0, y0, z0, x1, y1, z1] }, log { x0, x1, r }
// about its axis, turn { p: [[radius, height]] } about y, star, puff, mesh { f }.
const CAMP_WHEEL = { r: 0.18, x: 0.105 }, POT_PIN = 0.12, _campThings = new Map();
function campThings(look){
  let T = _campThings.get(look); if (T) return T;
  if (isShed(look)) { _campThings.set(look, T = shedThings(look)); return T; }
  const { hy, hz, frame: F, rail: L, iron: IR, steel: ST, haft: HA } = CAMP, wood = look === 'axe' || look === 'saw', { xs: [xa, xb], ax } = wood ? CAMP.wood : CAMP.mine;
  const rod = (a, b, r, col) => ({ k: 'rod', a, b, r, col }), box = (x0, y0, z0, x1, y1, z1, col, ink = true) => ({ k: 'box', b: [x0, y0, z0, x1, y1, z1], col, ink }), mesh = (f, edge) => ({ k: 'mesh', f, edge });
  const T0 = {}, still = [], live = {}, add = (l, when, s, grow = false) => still.push({ l, when, s, grow }), thing = (name, l, ...v) => { live[name] = { l, v }; };
  // (over: a stretch of a pole drawn again past `from`, over what it passes in front of — 2D only)
  const over = (l, when, s, from) => still.push({ l, when, over: true, s: [{ ...s, from }] }), beam = { ...rod([xa - 0.06, hy, hz], [xb + 0.07, hy, hz], 0.042, F), cut: 'end' };
  const up = (x, front, y) => [x, y, front ? 0.86 - CAMP.slope * y : 0.14 + CAMP.slope * y];
  for (const [side, x, l, when] of [[0, xa, 1, CAMP_WHEN.far], [1, xb, 30, CAMP_WHEN.near]]) {
    const n = still.length, [bar, b0, b1] = campCross(x), thru = wood && side ? 4 : l + 0.2;   // (the log goes through a frame: over its back leg and bar, under its front leg)
    add(l, when, [campLeg(x, true)], true); add(thru, when, [campLeg(x, false)], true); add(thru + 0.1, CAMP_WHEN.cross, [bar, b0]); add(l + 0.3, CAMP_WHEN.cross, [b1, ...campTie(x)]);
    if (wood && side) over(l + 0.2, when, campLeg(x, false), up(x, false, 0.7));
    if (wood && !side) { const g = campLeg(x, true); still.push({ l: 8, when: CAMP_WHEN.cross, over: true, s: [{ ...g, a: g.b, b: g.a, cut: null, from: up(x, true, 0.85) }, b1, ...campTie(x)] }); }
    for (const q of still.slice(n)) q.side = side; }
  add(1.1, CAMP_WHEN.beam, [beam]); over(30.1, CAMP_WHEN.beam, beam, [xb - 0.1, hy, hz]);   // (up in the fork the back leg is the nearer: the beam goes between the two)
  if (wood) {
    const saw = look === 'saw', X = [-CAMP_LOG, CAMP_LOG];   // (it lies on the frames' bars, through between their legs)
    if (saw) {
      const r = CAMP_LOG_R;
      add(0.5, CAMP_WHEN.floor, [{ k: 'turn', p: [[0.2, 0], [0.13, 0.03], [0.03, 0.05]], at: [ax, 0, hz], col: '#ecd2a0' }, { k: 'lines', col: 'rgba(150,100,45,0.6)', w: 1, L: [[-0.1, 0.06], [0.02, 0.11], [0.09, 0.03], [-0.02, 0.02], [0.13, -0.04], [-0.05, 0.13]].map(([x, z]) => ({ p: [[ax + x, 0.03, hz + z], [ax + x + 0.018, 0.03, hz + z]], n: [0, 1, 0] })) }]);
      const N = 12, step = i => [CAMP_SAW - 2 * CAMP_SAW * i / N, 0.035 * i / N];   // (the blade's place and how wide it stands open, a step of the cut each)
      const half = (s, i) => { const [bx, op] = step(i), off = x => s * (0.004 + op * Math.max(0, x - bx)); return [mesh(campHalf(s, ...X, r, bx, op)), ...campGrain(...X, r, { s, off }), ...(i > 2 ? [{ k: 'lines', col: 'rgba(140,90,45,0.5)', w: 0.8, L: [[0.05, 0.95], [-0.04, 0.6]].map(([y, u]) => ({ p: [bx + (X[1] - bx) * (1 - u), X[1] - 0.02].map(x => [x, y, off(x)]), n: [0, 0, -s] })) }] : [])]; };
      thing('back', 5, ...Array.from({ length: N + 1 }, (_, i) => half(-1, i))); thing('front', 7, ...Array.from({ length: N + 1 }, (_, i) => half(1, i)));
      thing('blade', 6, [mesh(campBlade(0.05, 0.22, 0.95, 0.008, ST)), rod([0, 0.88, 0], [0, 1.35, 0], 0.026, HA), { k: 'lines', col: '#3c4247', w: 1.5, L: [0.9, 0.95].map(y => ({ p: [[0.02, y, 0.026], [0.021, y, 0.026]], n: [0, 0, 1] })) }, rod([-0.1, 1.35, 0], [0.1, 1.35, 0], 0.026, HA)]);
      thing('new', 5, [mesh(campNotched(...X, r, 0, 0.09).filter(f => f.round || f.p.length > 4)), ...campGrain(...X, r)]);
      thing('collar', 13, [box(-0.087, -CAMP_GUIDE, -0.072, 0.087, CAMP_GUIDE, 0.072, '#6b747b'), box(-0.074, CAMP_GUIDE, -0.024, 0.074, CAMP_GUIDE + 0.002, 0.024, '#17191b', false)]);   // (a block that slides on the beam, the saw up and down through its slot)
      ['#dcb27a', '#e8c48c', '#f4d8a4'].forEach((c, i) => thing('g' + i, 15 + i, [mesh(campBar(0.135, 0.135, 0.09, 0.54, c), true), ...campMarks('plank', 0.135, 0.09, 0.54)]));
    } else {
      const r = CAMP_LOG_R, [x0, x1] = X;
      thing('log', 5, ...[[0.08, 0.09], [0.14, 0.12], [0.19, 0.145]].map(([d, w]) => [mesh(campNotched(x0, x1, r, d, w)), ...campGrain(x0, x1, r, { w })]));
      T0.near = [[0.08, 0.09], [0.14, 0.12], [0.19, 0.145]].map(([d, w]) => [mesh(campNotched(x0, x1, r, d, w, 1)), ...campGrain(x0, x1, r, { w, ends: 2 }).map(g => ({ ...g, L: g.L.filter(q => q.p[0][0] > 0) }))]);   // (its near end alone: over an axe sunk in the cut)
      thing('half0', 5, [mesh(campNotched(x0, x1, r, 0.206, 0.15, -1)), ...campGrain(x0, x1, r, { w: 0.15, ends: 1 }).map(g => ({ ...g, L: g.L.filter(q => q.p[0][0] < 0) }))]); thing('half1', 5.5, [mesh(campNotched(x0, x1, r, 0.206, 0.15, 1)), ...campGrain(x0, x1, r, { w: 0.15, ends: 2 }).map(g => ({ ...g, L: g.L.filter(q => q.p[0][0] > 0) }))]);
      thing('new', 5, [mesh(campNotched(x0, x1, r, 0, 0.09).filter(f => f.round || f.p.length > 4)), ...campGrain(x0, x1, r)]);
      const k = 1.45, head = [[0.045, -0.03], [0.045, 0.035], [-0.03, 0.035], [-0.13, 0.09], [-0.15, 0], [-0.13, -0.075], [-0.03, -0.03]].map(([z, d]) => [z * k, -0.6 - d * k]).reverse();
      thing('axe', 20, [rod([0, 0, 0], [0, -0.68, 0], 0.026, HA), { k: 'eye', w: 0.045, r: 0.06, h: 0.19, sr: 0.038, col: '#5b636a' }, mesh(campPlate(head, -0.028, 0.028, '#ccd2d6')), { k: 'lines', col: 'rgba(255,255,255,0.9)', w: 1.2, L: [{ p: [[0.029, -0.6 - 0.066 * k, -0.105 * k], [0.029, -0.6, -0.12 * k], [0.029, -0.6 + 0.056 * k, -0.105 * k]], n: [1, 0, 0] }] }]);
      ['#84503d', '#6f4336', '#94604a'].forEach((c, i) => thing('g' + i, 15 + i, [{ k: 'log', x0: -0.265, x1: 0.265, r: 0.088, col: c }]));
    }
  } else {
    // (its goods on a pallet beside the frames)
    const px0 = 0.715, px1 = 1.02; add(40, CAMP_WHEN.floor, [box(px0, 0, 0.26, px1, 0.035, 0.34, L), box(px0, 0, 0.86, px1, 0.035, 0.94, L), box(px0, 0.035, 0.24, px1, 0.06, 0.96, '#c39a68'), { k: 'lines', col: 'rgba(95,60,28,0.55)', w: 0.9, L: [0.42, 0.6, 0.78].map(z => ({ p: [[px0 + 0.01, 0.061, z], [px1 - 0.01, 0.061, z]], n: [0, 1, 0] })) }]);
    const rim = { k: 'wheel', r: CAMP_WHEEL.r, t: 0.038, h: 0.022, col: '#96703f' }, wheel = [[rim, { k: 'lash', a: [-0.02, 0, 0], b: [0.05, 0, 0], r: 0.054, col: IR }], [rim, { ...rod([-0.03, 0, 0], [0.03, 0, 0], 0.045, IR), cut: 'end' }]], RO = '#d8c49a', rope = [rod([0, 0, 0], [0, -1, 0], 0.012, RO)], knot = y => ({ k: 'lash', a: [0, y, 0], b: [0, y + 0.045, 0], r: 0.024, col: RO, turns: 2 });
    add(13, CAMP_WHEN.tool, [{ k: 'lash', a: [ax - 0.055, hy, hz], b: [ax + 0.055, hy, hz], r: 0.056, col: RO, turns: 3 }]);   // (the rope winds on the beam, against the hub of the wheel that turns it; the wheel's second look: fallen off)
    if (look === 'gold') {
      add(2, CAMP_WHEN.floor, [{ k: 'ring', r: 0.235, t: 0.07, h: 0.2, at: [ax, 0, hz], col: '#cfc8b6', in: '#7a2410' }]);
      add(9, CAMP_WHEN.floor, [{ k: 'ringFront', r: 0.235, t: 0.07, h: 0.2, at: [ax, 0, hz], col: '#cfc8b6' }]);
      const mz = 0.86; add(14, CAMP_WHEN.floor, [box(ax - 0.2, 0, mz - 0.12, ax + 0.2, 0.1, mz + 0.12, '#6d6a66'), box(ax - 0.165, 0.1, mz - 0.085, ax + 0.165, 0.103, mz + 0.085, '#3d3a37', false)]);
      for (const [i, [dx, dz, w, h, c]] of [[-0.08, -0.07, 0.085, 0.36, '#e2531a'], [0.08, -0.08, 0.085, 0.33, '#e2531a'], [0, 0.03, 0.09, 0.3, '#f07a1e'], [0.09, 0.05, 0.07, 0.24, '#f58f22'], [-0.08, 0.06, 0.07, 0.23, '#f58f22']].entries()) thing('fire' + i, i < 2 ? 5 : 8, [{ k: 'flame', at: [ax + dx, 0.05, hz + dz], w, h, col: c }]);
      thing('pot', 6, [{ k: 'turn', p: [[0.08, 0], [0.125, 0.09], [0.118, 0.16]], col: IR, top: CAMP.molten }]);   // (it hangs, and tips, on a pin each side: POT_PIN up)
const arm = s => [rod([0, 0.37, 0], [s * 0.142, POT_PIN, 0], 0.011, '#8b949b'), rod([s * 0.118, POT_PIN, 0], [s * 0.148, POT_PIN, 0], 0.017, '#8b949b')];
      thing('arm', 5.9, arm(-1)); thing('bail', 7, [...arm(1), knot(0.355)]);
      thing('rope', 6.9, rope); thing('wheel', 1.5, ...wheel);
      const pour = Array.from({ length: 6 }, (_, i) => { const u = i / 5; return [0, 0.5 + (0.1 - 0.5) * u * u, 0.085 + (mz - hz - 0.085) * u]; });
      thing('pour', 14.5, [{ k: 'stream', p: pour, r: 0.022, col: CAMP.molten }]);
      thing('fill', 14.2, [box(0, 0, -0.085, 0.33, 0.004, 0.085, '#ffd24a', false)]);
      for (let i = 0; i < 3; i++) thing('g' + i, 41 + i, campIngot('gold', i, [0, 0, 0], i === 1));
    } else {
      const FC = '#cfd4d7', rough = Array.from({ length: 19 }, (_, i) => { const y = 1 - 2 * (i + 0.5) / 19, s = Math.sqrt(1 - y * y), a = i * 2.39996 + 0.5, q = [s * Math.cos(a), y, s * Math.sin(a)]; return [...q, Math.hypot(0.225 * q[0], 0.2 * q[1], 0.2 * q[2]) * (0.99 + 0.06 * ((i * 7) % 5) / 4), ['#8b9196', '#969ca1', '#7f858a'][i % 3]]; }); rough.push([0, -1, 0, 0.135, '#7f858a']);
      const cut = [[[0, 0, 1, 0.115, FC]], [[1, 0, 0, 0.135, FC]], [[0, 1, 0, 0.085, FC]], [[-1, 0, 0, 0.135, FC], [0, 0, -1, 0.115, FC], [0, -1, 0, 0.085, FC]]], st = P => [mesh(campStone(P), true)];
      thing('stone', 5, ...[0, 1, 2].map(k => st([...rough, ...cut.slice(0, k + 1).flat()])), st(cut.flat()), st(rough));
      let P = rough, i = 0; for (const C of cut.flat()) { thing('chip' + i, i ? 8 : 9, st([...P, [-C[0], -C[1], -C[2], -C[3], FC]])); P = [...P, C]; i++; }   // (what each blow knocks off)
      const sp = '#c3cdd4', q = [[-0.074, -0.074], [0.074, -0.074], [0.074, 0.074], [-0.074, 0.074]];
      thing('spike', 10, [mesh(q.map((a, j) => { const b = q[(j + 1) % 4]; return { p: [[0, 0, 0], [a[0], 0.22, a[1]], [b[0], 0.22, b[1]]], col: sp }; }).concat([{ p: q.map(([x, z]) => [x, 0.22, z]).reverse(), col: sp }]), true), box(-0.085, 0.21, -0.085, 0.085, 0.25, 0.085, '#6d777f'), box(-0.075, 0.25, -0.075, 0.075, 0.34, 0.075, '#8a6440'), rod([0, 0.345, 0], [0, 0.375, 0], 0.02, '#8b949b'), knot(0.375)]);
      thing('rope', 9.9, rope); thing('wheel', 1.5, ...wheel);
      for (let j = 0; j < 3; j++) thing('g' + j, 41 + j, campIngot('stone', j));
    }
  }
  // (bits thrown up: a frame of the burst a variant)
  const bits = CAMP_BITS[look]; if (bits) thing('bits', 21, ...Array.from({ length: bits.n }, (_, i) => campBits(look, (i + 0.5) / bits.n)));
  thing('star', 50, [{ k: 'star' }]); thing('dust', 49, [{ k: 'puff' }]);
  _campThings.set(look, T = { look, still, live, near: T0.near }); return T;
}
// Splinters, sawdust, grit: q 0..1 of their flight, about where they start
const CAMP_BITS = { axe: { n: 8, k: 6, R: 0.46, up: 1.2, g: 1.8, s: 0.02, cols: ['#a8683c', '#f0cf94', '#f0cf94'], ink: true }, saw: { n: 6, k: 14, fall: true, s: 0.013, cols: ['#d9ac6c', '#f0cf94', '#f0cf94'] }, stone: { n: 8, k: 7, R: 0.38, up: 1, g: 1.45, s: 0.016, cols: ['#8c9296', '#e2e6e8', '#e2e6e8'] } };
function campBits(look, q){
  const B = CAMP_BITS[look], out = [];
  for (let i = 0; i < B.k; i++) { const w = B.fall ? (q + i / B.k) % 1 : 0.22 + 0.78 * q,   // (never all in one lump)
       a = i * 2.4, v = 0.6 + 0.2 * (i % 3), R = B.fall ? 0.04 + 0.12 * w : B.R * v * w, y0 = B.fall ? 0.32 * (1 - w * w) : B.up * (0.7 + 0.15 * (i % 3)) * w - B.g * w * w, s = B.s * (1 + 0.35 * (i % 3)) * (B.fall ? 1 : 1 - 0.5 * w), x = R * Math.cos(a), z = R * Math.sin(a) * 0.8, y = Math.max(y0, s - (look === 'axe' ? 0.47 : look === 'stone' ? 0.3 : 0));   // (to the ground, no lower)
    out.push({ k: 'box', b: look === 'axe' ? i % 2 ? [x - s * 2, y - s * 0.45, z - s * 0.8, x + s * 2, y + s * 0.45, z + s * 0.8] : [x - s * 0.8, y - s * 0.45, z - s * 2, x + s * 0.8, y + s * 0.45, z + s * 2] : [x - s, y - s, z - s, x + s, y + s, z + s], col: B.cols[i % 3], ink: !!B.ink, fine: true }); }
  return out;
}

// ---- Where each live thing is at clock clk → { name: { v: variant, x, y, z, rx, ry, rz, s, sx, sy, l } }; one left out is not there
const campEase = q => (q = Math.max(0, Math.min(1, q)), q * q * (3 - 2 * q));
// The tool's stroke, four a job, let go at `drop` of each: [how far it's drawn back 0..1, how far through the stroke]. Before
// the first blow it waits raised for the log to come in; after the last it is raised again, and stays
function campStroke(ph, drop = 0.8){
  if (ph < 0) { const u = 1 + ph * 4; return [u < 0.9 ? 1 : 1 - ((u - 0.9) / 0.1) ** 2, u]; }
  if (ph >= 0.75) { const u = (ph - 0.75) * 4; return [campEase((u - 0.08) / 0.32), u]; }
  const u = ph * 4 % 1; return [u < drop ? campEase((u - 0.18) / 0.54) : 1 - ((u - drop) / (1 - drop)) ** 2, u];
}
function campPose(look, clk, fire = clk){
  if (isShed(look)) return {};   // (fire: the clock its flames burn by, at work or not)
  const T = (clk / CAMP.cycle % 2 + 2) % 2, cy = T < 1 ? 0 : 1, [p0, p1] = CAMP_SPAN[look], ph = p0 + (p1 - p0) * (T - cy), L = (a, b) => Math.max(0, Math.min(1, (ph - a) / (b - a))), sg = (a, b) => campEase(L(a, b)), { hy, hz } = CAMP, P = {}, coming = ph < 0 && ph > p0;   // (coming: the log, the stone, on its way in)
  const { ax, gx } = look === 'axe' || look === 'saw' ? CAMP.wood : CAMP.mine;
  // The goods: n lie there; each of `fly` { from, t0, t1, arc, out } goes to the next place, lands with a glint; a full stack
  // goes in a puff of dust
  const goods = (slots, two, fly) => {
    const n = (two || !cy) ? ph < 0.3 ? 3 : 1 : 2, put = (i, [x, y, z], l) => { P['g' + i] = { v: 0, x, y, z, l }; };
    for (let i = 0; i < n; i++) put(i, slots[i]);
    fly.forEach(({ from, t0, t1, arc, out = 0 }, j) => { const q = L(t0, t1), i = (two ? 1 : cy + 1) + j, to = slots[i]; if (!q) return; const e = campEase(q), x = from[0] + (to[0] - from[0]) * e; if (q < 1 || ph > 0.3) put(i, [x, from[1] + (to[1] - from[1]) * e + arc * 2 * q * (1 - q), from[2] + (to[2] - from[2]) * e + out * Math.sin(Math.PI * q)], q < 1 ? (two ? 18 : q < 0.26 ? 14.8 : 45) + j : undefined);   // (out past the near frame's left leg, then in front of it)
      const g = (ph - t1) / 0.05; if (g > 0 && g < 1) P.star = { v: 0, x: to[0] + 0.12, y: to[1] + 0.2, z: to[2] + 0.06, s: 0.15 * Math.sin(Math.PI * g), l: two ? 19.6 : undefined }; });
    const d = (ph - 0.28) / 0.1; if ((two || !cy) && d > 0 && d < 1) P.dust = { v: 0, x: slots[2][0], y: 0.1, z: (slots[0][2] + slots[1][2]) / 2, s: 0.5 + 0.75 * d, a: Math.min(1, d * 6) * (1 - d) ** 0.7, l: two ? 19.5 : undefined }; };
  const enter = (z, q) => ({ v: 0, x: ax - 1 + campEase(q), y: CAMP_LIES, z, s: 0.5 + 0.5 * Math.min(1, q * 5), a: Math.min(1, q * 6) });   // (the next log, slid in through the frames from the far end)
  if (look === 'axe') {
    const [c, u] = campStroke(ph), k = Math.floor(ph * 4 + 4) % 4, LY = CAMP_LIES, LZ = 0.485, A0 = [0.39, 0.28, 0.18, 0.08][(u > 0.76 ? k + 1 : k) % 4];
    P.axe = { v: 0, x: ax, y: hy, z: hz, rx: -(A0 + (1.16 - A0) * c) }; P.axe.l = P.axe.rx < -0.45 ? 20 : 5.2;   // (low: in the cut, behind the log's near end and the stack)
    if (ph < 0) { if (coming) P.new = enter(LZ, L(p0, -0.035)); } else if (k < 3) P.log = { v: k, x: ax, y: LY, z: LZ }; else { const o = 0.03 * L(0.75, 0.77); if (ph < 0.83) P.half0 = { v: 0, x: ax - o, y: LY, z: LZ }; if (ph < 0.87) P.half1 = { v: 0, x: ax + o, y: LY, z: LZ }; }
    if (ph >= 0 && u < 0.5) P.bits = { v: Math.min(7, u * 16 | 0), q: u / 0.5, x: ax, y: 0.47, z: 0.54, l: u < 0.16 ? 21 : 14.9 };   // (they fall behind the stack)
    goods([[gx, 0.088, 0.79], [gx, 0.088, 0.965], [gx, 0.24, 0.878]], true, [{ from: [ax, LY, LZ + 0.05], t0: 0.83, t1: 0.9, arc: 0.35 }, { from: [ax, LY, LZ + 0.05], t0: 0.86, t1: 0.915, arc: 0.5 }]);
  } else if (look === 'saw') {
    const LY = CAMP_LIES, run = L(0.07, 0.69), dir = cy ? 1 : -1, bx = dir * CAMP_SAW * (2 * run - 1), sawing = run > 0 && run < 1, v = Math.round(run * 12), ry = cy ? Math.PI : 0, lift = Math.max(1 - sg(0, 0.06), sg(0.7, 0.77)) * 0.4;   // (drawn up out of the way of the next log, let down at its end)
    // (every other log it works back the other way: the same cut, turned about)
    const near = ph >= 0 && ph < 0.78, far = ph >= 0 && ph < 0.84, back = { v, x: ax, y: LY, z: hz, ry }; if (cy ? near : far) P.back = cy ? { ...back, l: 7 } : back; if (cy ? far : near) P.front = cy ? { ...back, l: 5 } : { ...back };
    P.blade = { v: 0, x: ax + bx, y: lift + (sawing ? 0.07 * Math.sin(run * 11 * 2 * Math.PI) : 0), z: hz }; P.collar = { v: 0, x: ax + bx, y: hy, z: hz };
    if (coming) P.new = enter(hz, L(p0, -0.02));
    if (sawing) { const q = ph * 9 % 1; P.bits = { v: q * 6 | 0, q, x: ax + bx, y: 0, z: hz, l: 6.6 }; }
    goods([[gx, 0, 0.88], [gx, 0.095, 0.88], [gx, 0.19, 0.88]], true, [{ from: [ax, LY, hz + 0.05], t0: 0.78, t1: 0.87, arc: 0.35 }, { from: [ax, LY, hz], t0: 0.84, t1: 0.925, arc: 0.5 }]);
  } else if (look === 'gold') {
    const up = sg(0.28, 0.46) * (1 - sg(0.8, 1)), py = 0.11 + 0.36 * up, tip = sg(0.46, 0.55) * (1 - sg(0.74, 0.8)), fill = L(0.56, 0.74);
    for (let i = 0; i < 5; i++) P['fire' + i] = { v: 0, sy: 0.8 + 0.16 * Math.sin(fire * 0.21 + i * 2) + 0.09 * Math.sin(fire * 0.47 + i * 3.7) };
    const ti = 1.15 * tip; P.pot = { v: 0, x: ax, y: py + POT_PIN * (1 - Math.cos(ti)), z: hz - POT_PIN * Math.sin(ti), rx: ti }; P.arm = P.bail = { v: 0, x: ax, y: py, z: hz }; P.rope = { v: 0, x: ax, y: hy, z: hz, sy: hy - py - 0.385 }; P.wheel = { v: 0, x: ax - CAMP_WHEEL.x, y: hy, z: hz, rx: py / 0.056 };
    if (ph > 0.54 && ph < 0.75) P.pour = { v: 0, x: ax, y: 0, z: hz };
    if (ph > 0.56 && ph < 0.86) P.fill = { v: 0, x: ax - 0.165, y: 0.104, z: 0.86, sx: Math.max(0.05, fill) };
    goods([[0.865, 0.06, 0.49], [0.865, 0.06, 0.71], [0.865, 0.202, 0.6]], false, [{ from: [ax, 0.06, 0.86], t0: 0.84, t1: 0.95, arc: 0.8, out: 0.17 }]);
  } else {
    const [c, u] = campStroke(ph, 0.86), k = Math.floor(ph * 4 + 4) % 4, cz = 0.52, cy0 = 0.135, foot = [0.325, 0.325, 0.22, 0.22][(u > 0.8 ? k + 1 : k) % 4], ty = foot + (0.625 - foot) * c;   // (always wound right up to the wheel: the longest drop there is room for)
    P.spike = { v: 0, x: ax, y: ty, z: hz }; P.rope = { v: 0, x: ax, y: hy, z: hz, sy: hy - ty - 0.4 }; P.wheel = { v: 0, x: ax - CAMP_WHEEL.x, y: hy, z: hz, rx: ty / 0.056 };
    if (ph < 0) { if (coming) { const q = L(p0, -0.035); P.stone = { v: 4, x: ax, y: 0.14 + (cy0 - 0.14) * q + 0.8 * q * (1 - q), z: -0.4 + (cz + 0.4) * q, s: 0.6 + 0.4 * Math.min(1, q * 6), a: Math.min(1, q * 7), l: q < 0.5 ? 1.05 : 3 }; } }
    else if (k < 3) P.stone = { v: k, x: ax, y: cy0, z: cz }; else if (ph < 0.845) P.stone = { v: 3, x: ax, y: cy0 - 0.05 * Math.min(1, (u / 0.12) ** 2), z: cz };
    const q = u / 0.42; if (ph >= 0 && q < 1) [[[-0.08, 0.5, 0.24, 1]], [[0.1, 0.3, 0.28, -1]], [[-0.3, 1, -0.12, 2]], [[-0.24, 0.5, 0.1, 2], [0.05, 0.5, -0.24, -1], [0.05, 0, 0.05, 0]]][k].forEach(([a, b, d, w], i) => { P['chip' + (k + i)] = { v: 0, x: ax + a * q, y: Math.max(0.06, cy0 + b * 0.42 * q - (0.35 + b * 0.55) * q * q), z: cz + d * q, rz: w * 0.5 * q, l: k === 3 && i ? 4 : undefined }; });
    if (ph >= 0 && u < 0.36) P.bits = { v: Math.min(7, u / 0.36 * 8 | 0), q: u / 0.36, x: ax, y: 0.3, z: cz + 0.05 };
    goods([[0.865, 0.06, 0.485], [0.865, 0.06, 0.715], [0.865, 0.232, 0.6]], false, [{ from: [ax, 0, cz], t0: 0.845, t1: 0.92, arc: 0.55, out: 0.45 }]);
    if (ph >= 0 && u < 0.12) P.star = { v: 0, x: ax, y: k < 2 ? 0.35 : 0.24, z: cz + 0.12, s: 0.2 * (1 - u / 0.12) };
  }
  return P;
}
// Its pose now, in the world: what falls and flies only while it moves
function campPoseOf(e, look){ const { clk, on } = campWork(e, look), P = campPose(look, clk, simClock() * 30); if (!on) delete P.bits; return P; }
const campMid = look => { const [a, b] = CAMP_SPAN[look]; return ({ axe: 0.55, saw: 0.36, gold: 0.3, stone: 0.4 }[look] - a) / (b - a) * CAMP.cycle; };   // (at work, its log half cut: a broken one's)

// ---- A camp broken by its foes: at work till a third of its health is gone, then its beam snaps and its tool drops; below
// a third its near frame is down too. → its things as campThings' and campPose's, each { l, s: shapes, m: place }; f: how far
// the beam has come down
const campBroke = share => share >= 0.66 ? 0 : share >= 0.33 ? 1 : 2;
function campWreck(look, stage, f = 1){
  if (isShed(look)) return shedWreck(look, stage, f);
  const T = campThings(look), wood = look === 'axe' || look === 'saw', { xs: [xa, xb], ax } = wood ? CAMP.wood : CAMP.mine, { hy, hz } = CAMP, P = campPose(look, campMid(look)), W = [], put = (l, s, m = {}) => W.push({ l, s, m }), low = stage === 2, down = f * f, mid = (xa + xb) / 2;
  for (const q of T.still) if (q.when === CAMP_WHEN.floor || (q.side !== undefined && !(low && q.side))) put(q.l, q.s);
  const beam = (x0, x1, y1, z1) => ({ k: 'rod', a: [x0, hy, hz], b: [x1, hy - (hy - y1) * down, hz + z1 * down], r: 0.042, col: CAMP.frame, snap: true }), far = beam(xa - 0.06, mid - 0.06, 0.86, 0.03);
  put(1.1, [far]);
  if (!low) put(30.1, [{ ...beam(xb + 0.07, mid + 0.05, 0.8, -0.02), capA: true }]);
  else { put(0.2, [{ k: 'rod', a: [0.2, 0.036, -0.02], b: [0.98, 0.036, 0.12], r: 0.036, col: CAMP.frame, cut: 'end', foot: false }]); put(wood ? 4 : 30, [campLeg(xb, false, 0.34, { snap: true, cut: null })]); put(30.2, [campLeg(xb, true, 0.24, { snap: true, cut: null })]); }
  const at = (name, l, m) => put(l, T.live[name].v[(m && m.v) ?? (P[name] ? P[name].v : 0)], { ...P[name], ...m });
  if (look === 'axe') { const y = low ? CAMP_LOG_R : CAMP_LIES, d = y - CAMP_LIES; at('log', 5, { v: 2, y }); at('axe', 5.2, { x: ax, y: 1.02 + d, z: 0.86, rx: 0.62 }); const [log, axe] = W.slice(-2); W.push({ l: 5.5, s: T.near[2], m: log.m, clip: axe }); }
  else if (look === 'saw') { const y = low ? CAMP_LOG_R : CAMP_LIES; at('back', 5, { y, ry: 0 }); if (!low) at('blade', 6, { rz: 0.16, x: P.blade.x + 0.1, y: 0 }); at('front', 7, { y, ry: 0 }); }
  else if (look === 'gold') { at('pot', 6, { y: 0.1, rx: 0.35 }); at('wheel', 14.6, { v: 1, x: ax + 0.02, y: 0.33, z: 0.62, rz: 0.3 }); }
  else { at('stone', 5, { v: 1 }); at('spike', 10, { y: 0.3, rz: 0.24, x: ax + 0.03 }); at('wheel', 14.6, { v: 1, x: ax - 0.02, y: 0.125, z: 0.84, rz: 0.32 }); }
  for (const n of low ? ['g0'] : ['g0', 'g1']) if (P[n]) at(n, T.live[n].l);
  return W;
}

// ---- The 2D drawing
const CAMP_H = 54, campBakes = new Map(), campRest = new WeakMap();   // (campRest: its pose last frame)
// (a shed: one picture, painted again only as a piece of it comes to rest — nothing in it moves by itself)
function drawCamp2D(e, sx, sy, tc, darken, live){
  const look = campLook(e), st = isShed(look) && !shapeOnly() && !window._maskDraw && !window._ghostDraw && e.id != null ? siteStage(e) : undefined;
  if (st === undefined && !isShed(look) && e.complete && !siteStage(e)) {   // (a working one: kept while it rests)
    const art = () => paintCamp2D(e, sx, sy, tc, darken, live), pose = live ? JSON.stringify(campPoseOf(e, look)) : '', rests = pose === campRest.get(e); campRest.set(e, pose);
    if (rests) stillArt(e, look + tc + (darken ? 'd' : '') + pose, sx, sy, -52, -80, 104, 124, art); else movingArt(e, sx, sy, -52, -80, 104, 124, art); return CAMP_H; }
  if (st === undefined || st && st.ruin) return paintCamp2D(e, sx, sy, tc, darken, live);
  let on = 0; if (st) for (const q of campThings(look).still) for (const b of q.boards || [q]) { const up = st.up(b.when, !!q.grow && 'grow'); if (up) return paintCamp2D(e, sx, sy, tc, darken, live); if (up === 0) on++; }
  drawBaked(e, look + (st ? on : '') + tc + (darken ? 'd' : ''), sx, sy, -48, -64, 96, 104, (x, y) => paintCamp2D(e, x, y, tc, darken, live));
  return 44;
}
function paintCamp2D(e, sx, sy, tc, darken, live){
  const look = campLook(e), T = campThings(look), st0 = siteStage(e), ruin = st0 && st0.ruin, broke = ruin ? campBroke(ruin.S.shown) : 0, st = ruin ? null : st0, PX = HALF_TW * Math.SQRT2, HP = TREE_HPX, dk = c => darken ? darkenColor(c) : c;
  const S = ([x, y, z]) => [sx + (x - z) * HALF_TW, sy + (x + z) * HALF_TH - y * HP], id = q => q;
  const P = live && !st && !broke && e.complete ? campPoseOf(e, look) : campPose(look, 0);
  const poly = (p, col, w = 0) => { bpath(p); X.fillStyle = col; X.fill(); if (w) { X.strokeStyle = '#000'; X.lineWidth = w; X.lineJoin = 'round'; X.stroke(); } };
  const front = p => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a < -0.02; };
  // (a mesh: outlined round the whole, its faces turned to the view over that, lit by the way they face)
  const mesh = (f, M, edge) => { const V = []; for (const q of f) { const w = q.p.map(M), p = w.map(S); if (!front(p)) continue; let nx = 0, ny = 0, nz = 0; for (let i = 0; i < w.length; i++) { const a = w[i], b = w[(i + 1) % w.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); } const l = Math.hypot(nx, ny, nz) || 1; V.push([p, q.round ? 0.8 + 0.4 * ny / l + 0.1 * nz / l : q.col === TREE_CUT ? 0.97 + 0.05 * ny / l - 0.04 * nx / l : 0.8 + 0.2 * ny / l + 0.12 * nz / l - 0.06 * nx / l, q.col, (w[0][0] + w[0][2]) + (w[Math.min(2, w.length - 1)][0] + w[Math.min(2, w.length - 1)][2])]); }
    V.sort((a, b) => a[3] - b[3]); X.save(); X.lineJoin = 'round'; X.strokeStyle = '#000'; X.lineWidth = 2.2; X.beginPath(); for (const [p] of V) { p.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.closePath(); } X.stroke();
    for (const [p, k, c] of V) { const col = dk(shadeHex(c, Math.min(1.24, k))); bpath(p); X.fillStyle = col; X.fill(); X.strokeStyle = edge ? 'rgba(38,22,20,0.35)' : col; X.lineWidth = 0.6; X.stroke(); } X.restore(); };
  const ring = ([x, y, z], r, a0 = 0, a1 = 7) => { const c = S([x, y, z]); X.ellipse(c[0], c[1], r * PX, r * PX / 2, 0, a0, a1); };
  const shape = (s, M, m) => {
    if (s.k === 'rod') { const a = S(M(s.a)), b = S(M(s.b)), r = s.r * PX, W = Math.max(1, 2 * r); X.save();
      if (s.from) { const c = S(M(s.from)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], q = (i, j) => [c[0] + u[0] * i - u[1] * j, c[1] + u[1] * i + u[0] * j]; bpath([q(0, -9), q(99, -9), q(99, 9), q(0, 9)]); X.clip(); }
      if (s.cut === 'top' || s.snap && s.a[1] === 0) if (!shapeOnly() && !s.from) { X.fillStyle = bsh(0.26); X.beginPath(); X.ellipse(a[0] + 1, a[1] + r * 0.6, r * 1.7, r * 0.8, 0, 0, 7); X.fill(); }   // (it stands on the ground)
      gRods([[a, b]], W, s.col, darken); const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], q = (i, j) => [b[0] + (u[0] * i - u[1] * j) * r, b[1] + (u[1] * i + u[0] * j) * r];
      if (s.snap) { const p = [q(-0.7, -1), q(1.5, -0.95), q(0.75, -0.35), q(2.3, 0.05), q(0.9, 0.45), q(1.7, 0.95), q(-0.7, 1)]; X.lineJoin = 'round'; bpath(p); X.strokeStyle = '#000'; X.lineWidth = 2; X.stroke(); X.fillStyle = dk(TREE_CUT); X.fill(); }
      else if (s.cut && !shapeOnly()) { X.fillStyle = dk(shadeHex(TREE_CUT, 0.92)); X.strokeStyle = 'rgba(38,22,20,0.7)'; X.lineWidth = 0.7; X.beginPath(); if (s.cut === 'top') X.ellipse(b[0], b[1] - r * 0.42, r * 0.82, r * 0.5, 0, 0, 7); else X.ellipse(b[0] + u[0] * r * 0.2, b[1] + u[1] * r * 0.2, r * 0.72, r * 0.86, 0, 0, 7); X.fill(); X.stroke(); }
      if (s.capA && !shapeOnly()) { X.fillStyle = dk(shadeHex(TREE_CUT, 0.92)); X.strokeStyle = 'rgba(38,22,20,0.7)'; X.lineWidth = 0.7; X.beginPath(); X.ellipse(a[0] - u[0] * r * 0.2, a[1] - u[1] * r * 0.2, r * 0.72, r * 0.86, 0, 0, 7); X.fill(); X.stroke(); }
      X.restore(); }
    else if (s.k === 'lash') { const a = S(M(s.a)), b = S(M(s.b)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], w = s.r * PX, q = (i, j) => [a[0] + u[0] * i - u[1] * j, a[1] + u[1] * i + u[0] * j], bow = -w * 0.34;   // (bowed, as it goes round)
      const band = (j0, j1) => { X.beginPath(); X.moveTo(...q(0, j0)); X.quadraticCurveTo(...q(bow * (1 - ((j0 + j1) / 2 / w) ** 2) * 2, (j0 + j1) / 2), ...q(0, j1)); X.lineTo(...q(l, j1)); X.quadraticCurveTo(...q(l + bow * (1 - ((j0 + j1) / 2 / w) ** 2) * 2, (j0 + j1) / 2), ...q(l, j0)); X.closePath(); };
      X.save(); X.lineJoin = 'round'; band(-w, w); X.strokeStyle = '#000'; X.lineWidth = 2; X.stroke(); X.fillStyle = dk(s.col || tc); X.fill(); if (!shapeOnly()) { X.clip(); X.fillStyle = s.col ? bsh(0.2) : dk(teamColorDark(e.team)); const d = (q(0, w)[0] - q(0, -w)[0]) + (q(0, w)[1] - q(0, -w)[1]) >= 0 ? 1 : -1; bpath([q(-l, d * w * 0.3), q(2 * l, d * w * 0.3), q(2 * l, d * 2 * w), q(-l, d * 2 * w)]); X.fill();
        if (s.turns) { X.strokeStyle = 'rgba(95,65,28,0.75)'; X.lineWidth = 0.6; X.beginPath(); for (let i = 1; i < s.turns; i++) { X.moveTo(...q(l * i / s.turns, -w)); X.quadraticCurveTo(...q(l * i / s.turns + bow * 2, 0), ...q(l * i / s.turns, w)); } X.stroke(); } } X.restore(); }
    else if (s.k === 'eye') { const limb = (A, B, w, bow) => { const a = S(M(A)), b = S(M(B)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], q = (i, j) => [a[0] + u[0] * i - u[1] * j, a[1] + u[1] * i + u[0] * j], d = u[0] - u[1] >= 0 ? 1 : -1;
        return (j0 = -w, j1 = w) => { if (d < 0) [j0, j1] = [-j1, -j0]; const m = (j0 + j1) / 2, c = bow * 2 * (1 - (m / w) ** 2); X.beginPath(); X.moveTo(...q(0, j0)); X.quadraticCurveTo(...q(c, m), ...q(0, j1)); X.lineTo(...q(l, j1)); X.quadraticCurveTo(...q(l + c, m), ...q(l, j0)); X.closePath(); }; };
      // (an iron ring round the beam and the socket it runs out into: inked round the two as one)
      const R = s.r * PX, W = s.sr * PX, P2 = [limb([-s.w, 0, 0], [s.w, 0, 0], R, -R * 0.34), limb([0, -s.r * 0.75, 0], [0, -s.h, 0], W, 0)];
      X.save(); X.lineJoin = 'round'; X.strokeStyle = '#000'; X.lineWidth = 2; for (const f of P2) { f(); X.stroke(); } for (const [i, f] of P2.entries()) { f(); X.fillStyle = dk(s.col); X.fill(); if (i && !shapeOnly()) { f(W * 0.3, W); X.fillStyle = bsh(0.24); X.fill(); } } X.restore(); }
    else if (s.k === 'lines') { if (shapeOnly()) return; const o = M([0, 0, 0]); X.save(); X.lineCap = X.lineJoin = 'round'; X.strokeStyle = s.col; X.lineWidth = s.w; X.beginPath();
      for (const { p, n } of s.L) { const v = M(n); if ((v[0] - o[0]) + 0.82 * (v[1] - o[1]) + (v[2] - o[2]) < 0.05) continue; p.forEach((c, i) => X[i ? 'lineTo' : 'moveTo'](...S(M(c)))); } X.stroke(); X.restore(); }
    else if (s.k === 'thatch') houseRoof(s.p, (a, b, h) => S(M([a, h / HP, b])), 0, e.id, tc, darken);
    else if (s.k === 'log') gLog(S(M([s.x0, s.y || 0, s.z || 0])), S(M([s.x1, s.y || 0, s.z || 0])), s.r * PX, darken, s.col);
    else if (s.k === 'mesh') mesh(s.f, M, s.edge);
    else if (s.k === 'box') { const [x0, y0, z0, x1, y1, z1] = s.b, q = (x, y, z) => S(M([x, y, z])), a = q(x0, y1, z0), b = q(x1, y1, z0), c = q(x1, y1, z1), d = q(x0, y1, z1), b0 = q(x1, y0, z0), c0 = q(x1, y0, z1), d0 = q(x0, y0, z1);
      if (s.ink) { bpath([a, b, b0, c0, d0, d]); X.strokeStyle = '#000'; X.lineWidth = s.fine ? 1.3 : 2; X.lineJoin = 'round'; X.stroke(); } poly([d0, c0, c, d], dk(shadeHex(s.col, 0.94))); poly([c0, b0, b, c], dk(shadeHex(s.col, 0.76))); poly([a, b, c, d], dk(s.col)); }
    else if (s.k === 'turn') { const o = s.at || [0, 0, 0], R = s.p.map(([r, y]) => Array.from({ length: 16 }, (_, i) => S(M([o[0] + r * Math.cos(i * Math.PI / 8), o[1] + y, o[2] + r * Math.sin(i * Math.PI / 8)])))), H = R.slice(1).map((q, i) => artHull([...q, ...R[i]]));
      X.save(); X.lineJoin = 'round'; X.strokeStyle = '#000'; X.lineWidth = s.top ? 2.4 : 1.6; for (const h of H) { bpath(h); X.stroke(); } H.forEach((h, i) => poly(h, dk(shadeHex(s.col, s.top ? 1 + 0.12 * i : 1)))); if (s.top) { const t = R[R.length - 1], c = t.reduce((a, p) => [a[0] + p[0] / 16, a[1] + p[1] / 16], [0, 0]); poly(t, dk(s.col)); poly(t.map(p => bmix(c, p, 0.8)), dk(s.top)); }
      if (!shapeOnly()) { const all = R.flat(), q = Math.max(...all.map(p => p[0])), lo = Math.min(...all.map(p => p[0])), y0 = Math.min(...all.map(p => p[1])), y1 = Math.max(...all.map(p => p[1])), W = q - lo; X.beginPath(); for (const h of s.top ? H.slice(0, 1) : H) { h.forEach((p, i) => X[i ? 'lineTo' : 'moveTo'](...p)); X.closePath(); } X.clip(); X.fillStyle = bsh(s.top ? 0.28 : 0.13); X.beginPath(); X.moveTo(lo + W * 0.74, y0 - 1); X.quadraticCurveTo(lo + W * 0.8, (y0 + y1) / 2, lo + W * 0.5, y1 + 1); X.lineTo(q + 1, y1 + 1); X.lineTo(q + 1, y0 - 1); X.fill(); } X.restore(); }
    else if (s.k === 'ring') { const [x, , z] = s.at, t = [x, s.h, z], b = [x, 0, z]; X.save(); X.lineJoin = 'round'; X.beginPath(); ring(b, s.r, 0, Math.PI); ring(t, s.r, Math.PI, 2 * Math.PI); X.closePath(); X.fillStyle = dk(s.col); X.fill(); X.strokeStyle = '#000'; X.lineWidth = 1.3; X.stroke(); X.beginPath(); ring(t, s.r - s.t); X.fillStyle = dk(s.in); X.fill(); if (!broke) { X.fillStyle = dk('#c43c14'); X.beginPath(); ring([x, s.h * 0.55, z], (s.r - s.t) * 0.72); X.fill(); X.fillStyle = dk('#ee8a2a'); X.beginPath(); ring([x, s.h * 0.45, z], (s.r - s.t) * 0.42); X.fill(); } X.restore(); }
    else if (s.k === 'ringFront') { const [x, , z] = s.at, t = [x, s.h, z], b = [x, 0, z], N = Math.PI, body = () => { X.beginPath(); ring(b, s.r, 0, N); { const c = S(t); X.ellipse(c[0], c[1], (s.r - s.t) * PX, (s.r - s.t) * PX / 2, 0, N, 0, true); } X.closePath(); };   // (its near half, over the fire and what's sunk in it)
      X.save(); X.lineJoin = 'round'; body(); X.fillStyle = dk(shadeHex(s.col, 0.86)); X.fill(); X.clip(); X.beginPath(); ring(t, s.r); X.fillStyle = dk(shadeHex(s.col, 1.05)); X.fill(); X.strokeStyle = bsh(0.35); X.lineWidth = 0.8; X.beginPath(); ring(t, s.r, 0, N); const m = S([x, s.h * 0.5, z]); X.moveTo(m[0] + s.r * PX, m[1]); X.ellipse(m[0], m[1], s.r * PX, s.r * PX / 2, 0, 0, N); for (let i = 1; i < 6; i++) for (const [h0, o] of [[0.5, 0], [0, 0.5]]) { const a = N * (i + o) / 6, p = S([x, s.h * h0, z]), q = S([x, s.h * (h0 + 0.5), z]), c = Math.cos(a) * s.r * PX, d = Math.sin(a) * s.r * PX / 2; X.moveTo(p[0] + c, p[1] + d); X.lineTo(q[0] + c, q[1] + d); } X.stroke(); X.restore();
      X.save(); X.strokeStyle = '#000'; X.lineWidth = 1.3; X.beginPath(); ring(b, s.r, 0, N); { const c = S(t); X.lineTo(c[0] - s.r * PX, c[1]); X.moveTo(c[0] + s.r * PX, c[1]); X.lineTo(S(b)[0] + s.r * PX, S(b)[1]); } X.stroke(); X.lineWidth = 0.9; X.beginPath(); ring(t, s.r - s.t, 0, N); X.stroke(); X.restore(); }
    else if (s.k === 'flame') { const c = S(s.at), k = m.sy || 1, w = s.w * PX, h = s.h * HP * k, lean = (k - 1) * w * 1.6; for (const [q, col] of [[1, s.col], [0.56, s.col === '#e2531a' ? '#f7912a' : '#ffd95e']]) { const W = w * q, H = h * q; X.fillStyle = dk(col); X.beginPath(); X.moveTo(c[0] + lean * q, c[1] - H); X.bezierCurveTo(c[0] + lean * q * 0.2, c[1] - H * 0.62, c[0] + W * 1.15, c[1] - H * 0.5, c[0] + W * 0.8, c[1] - H * 0.12); X.quadraticCurveTo(c[0], c[1] + W * 0.35, c[0] - W * 0.8, c[1] - H * 0.12); X.bezierCurveTo(c[0] - W * 1.05, c[1] - H * 0.42, c[0] - W * 0.2, c[1] - H * 0.55, c[0] + lean * q, c[1] - H); X.fill(); } }
    else if (s.k === 'wheel') { const N = 40, C = (x, r) => Array.from({ length: N }, (_, i) => S(M([x, r * Math.sin(i * 2 * Math.PI / N), r * Math.cos(i * 2 * Math.PI / N)]))), pt = (a, r) => S(M([0, r * Math.sin(a), r * Math.cos(a)])), add = p => { p.forEach((q, i) => X[i ? 'lineTo' : 'moveTo'](...q)); X.closePath(); }, R = s.r, q = R - s.t, out = artHull([...C(-s.h, R), ...C(s.h, R)]), face = C(s.h, R), hole = C(s.h, q);
      // (its rim's thickness, then its spokes, then its near face over their ends)
      X.save(); X.lineCap = 'round'; X.lineJoin = 'round'; bpath(out); X.strokeStyle = '#000'; X.lineWidth = 2.2; X.stroke(); X.fillStyle = dk(shadeHex(s.col, 0.66)); for (const h of [C(-s.h, q), hole]) { X.beginPath(); add(out); add(h); X.fill('evenodd'); }   // (open only where both its faces are)
      X.save(); bpath(hole); X.clip();
      for (const [c, w] of [['#24160c', 2.9], [dk(shadeHex(s.col, 0.95)), 1.7]]) { X.strokeStyle = c; X.lineWidth = w; X.beginPath(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; X.moveTo(...pt(a, 0)); X.lineTo(...pt(a, q)); } X.stroke(); } X.restore();
      X.beginPath(); add(face); add(hole); X.fillStyle = dk(shadeHex(s.col, 1.08)); X.fill('evenodd'); X.strokeStyle = '#24160c'; X.lineWidth = 0.8; bpath(hole); X.stroke(); X.restore(); }
    else if (s.k === 'stream') { const p = s.p.map(q => S(M(q))); X.save(); X.lineCap = X.lineJoin = 'round'; for (const [c, w] of [['#c9721a', 3.2], [dk('#ffd65a'), 1.8]]) { X.strokeStyle = c; X.lineWidth = w; X.beginPath(); p.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.stroke(); } X.restore(); }
    else if (s.k === 'star') { const c = S(M([0, 0, 0])), r = m.s * PX; X.fillStyle = '#fffbe0'; X.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, q = i % 2 ? 0.2 * r : r; X[i ? 'lineTo' : 'moveTo'](c[0] + q * Math.cos(a), c[1] + q * Math.sin(a)); } X.closePath(); X.fill(); }
    else if (s.k === 'puff') { X.save(); X.globalAlpha *= 0.9 * (m.a ?? 1); for (const [col, dy, k] of [['#c9b389', 1.4, 1.05], ['#ecdcb8', 0, 1], ['#f8eed4', -1.2, 0.6]]) { X.fillStyle = dk(col); X.beginPath(); for (const [x, y, z, r] of CAMP_PUFF) { const c = S(M([x, y, z])), q = r * m.s * PX * k; X.moveTo(c[0] + q, c[1] + dy); X.arc(c[0], c[1] + dy, q, 0, 7); } X.fill(); } X.restore(); } };
  const beamOn = (m, x, C) => ({ k: 'rod', a: [x, 0, 0], b: [C.xs[1] + 0.07 - m.x, 0, 0], r: 0.042, col: CAMP.frame });
  const things = T.still.map(q => ({ l: q.l, still: q }));
  for (const name in P) { const m = P[name], t = T.live[name]; if (!t || (shapeOnly() && (name === 'bits' || name === 'star' || name === 'dust'))) continue; things.push({ l: m.l ?? t.l, m, name, s: name === 'bits' ? campBits(look, m.q) : name === 'wheel' ? [t.v[0][0], beamOn(m, 0.03, CAMP.mine), t.v[0][1]] : name === 'collar' ? [...t.v[0], beamOn(m, 0.132, CAMP.wood)] : t.v[m.v] }); }   // (the beam's near half, out through what's on it)
  if (P.log && P.axe && P.axe.l < 6) things.push({ l: 5.5, m: P.log, name: 'near', s: T.near[P.log.v], clip: things.find(q => q.name === 'axe') });
  if (P.collar && P.blade) things.push({ l: 13.5, m: P.blade, name: 'blade', s: T.live.blade.v[0], over: P.collar });   // (the saw again, as much of it as stands up out of the block)
  if (broke) { const S0 = ruin.S, now = artNow(); if (S0.broke !== broke) { S0.brokeAt = S0.broke === undefined ? -1e9 : broke > S0.broke ? now : -1e9; S0.broke = broke; } things.length = 0; for (const q of campWreck(look, broke, broke === 1 ? Math.min(1, Math.max(0, (now - S0.brokeAt) / 260)) : 1)) things.push({ ...q, name: '' }); }
  else if (ruin) ruin.S.broke = 0;
  things.sort((a, b) => a.l - b.l);
  const place = m => { const cs = v => [Math.cos(v || 0), Math.sin(v || 0)], [cx, qx] = cs(m.rx), [cy, qy] = cs(m.ry), [cz, qz] = cs(m.rz), k = m.s || 1, kx = k * (m.sx || 1), ky = k * (m.sy || 1), X0 = m.x || 0, Y0 = m.y || 0, Z0 = m.z || 0;
    return m.rx || m.ry || m.rz ? ([x, y, z]) => { x *= kx; y *= ky; z *= k; [x, y] = [x * cz - y * qz, x * qz + y * cz]; [x, z] = [x * cy + z * qy, z * cy - x * qy]; [y, z] = [y * cx - z * qx, y * qx + z * cx]; return [X0 + x, Y0 + y, Z0 + z]; } : ([x, y, z]) => [X0 + x * kx, Y0 + y * ky, Z0 + z * k]; };
  const paint = t => { if (t.still) { for (const s of t.still.s) shape(s, id, {}); return; }
    const m = t.m, M = place(m); if (t.over) { const o = t.over, a = S([o.x - 0.3, o.y + CAMP_GUIDE, o.z + 0.018]), b = S([o.x + 0.3, o.y + CAMP_GUIDE, o.z + 0.018]); X.save(); bpath([a, b, [b[0], b[1] - 99], [a[0], a[1] - 99]]); X.clip(); }
    if (t.clip) { const Q = place(t.clip.m); X.save(); X.beginPath(); for (const s of t.clip.s) if (s.k === 'mesh') for (const f of s.f) { const p = f.p.map(Q).map(S); if (front(p)) { p.forEach((c, i) => X[i ? 'lineTo' : 'moveTo'](...c)); X.closePath(); } } X.clip(); }
    const a = m.a !== undefined && t.name !== 'dust' ? m.a : 1; if (a < 1) { X.save(); X.globalAlpha *= a; } for (const s of t.s) shape(s, M, m); if (a < 1) X.restore(); if (t.clip || t.over) X.restore(); };
  const good = t => !!t.name && t.name[0] === 'g', legs = t => sitePost(st, t.still.when, S(t.still.s[0].a)[1] + 2, t.still.s[0].b[1] * HP + 4, () => paint(t));
  const fade = e.fell && ruin ? Math.min(1, ruin.S.shown / 0.3) : 1; if (fade < 1) { X.save(); X.globalAlpha *= fade; }   // (razed: the last of it goes in the dust)
  // (a wall of boards: those on it as one, the next coming down onto them)
  const wall = q => { let k = 0, next = null; for (const b of q.boards) { const up = st.up(b.when); if (up === 0) k++; else if (up != null && !next) next = b; } for (const s of q.upto[k]) shape(s, id, {}); if (next) sitePiece(st, next.when, () => next.s.forEach(s => shape(s, id, {}))); };
  // (what stands still between two moving things: one picture, every such camp's)
  const keep = !st && !broke && fade === 1 && !shapeOnly() && !window._ghostDraw && !window._povDraw;
  if (keep) for (let i = 0; i < things.length; i++) { if (!things[i].still) { paint(things[i]); continue; }
    const a = i; let k = look + tc + (darken ? 'd' : ''); while (i < things.length && things[i].still) k += '|' + T.still.indexOf(things[i++].still); const b = i--;
    let o = campBakes.get(k); if (!o) campBakes.set(k, o = {});
    drawBaked(o, k, sx, sy, -52, -80, 104, 124, (x, y) => { X.save(); X.translate(x - sx, y - sy); for (let j = a; j < b; j++) paint(things[j]); X.restore(); }); }
  else for (const t of things) {
    if (!st) paint(t); else if (t.still && t.still.boards) wall(t.still); else if (t.still && t.still.over) { if (st.up(t.still.when) === 0) paint(t); } else if (t.still) t.still.grow ? legs(t) : sitePiece(st, t.still.when, () => paint(t), !isShed(look));
    else if ((!good(t) || t.name === 'g0') && !t.clip) sitePiece(st, good(t) ? CAMP_WHEN.goods : CAMP_WHEN.tool, () => paint(t), true);   // (a new one: the first piece of its stack alone)
  }
  if (fade < 1) X.restore();
  return isShed(look) ? 44 : CAMP_H;
}
const CAMP_PUFF = [[-0.2, 0, 0, 0.13], [0.2, 0.02, 0.05, 0.14], [0, 0.03, 0.12, 0.15], [0, 0.1, -0.05, 0.16], [-0.12, 0.08, 0.08, 0.12], [0.13, 0.11, 0, 0.11]];
// A shed's shade, about its corner: each thing on it (the same for every one as far on), its goods as one
function shedShade(L){
  const out = [], down = ([x, y, z]) => [x + SHADOW_CAST[0] * y, z + SHADOW_CAST[1] * y], wide = (p, w) => p.flatMap(([x, y, z]) => [[-w, -w], [w, -w], [w, w], [-w, w]].map(([a, b]) => [x + a, y, z + b])), goods = [];
  for (const { s: [s], m = {}, part } of L) { const c = Math.cos(m.rz || 0), n = Math.sin(m.rz || 0), at = p => p.map(([x, y, z]) => [x * c - y * n + (m.x || 0), Math.max(0, x * n + y * c + (m.y || 0)), z]);
    if (s.k === 'thatch') { const { b: [a0, b0, a1, b1], H, R } = s.p, h = H / TREE_HPX, y = h + R / TREE_HPX, z = (b0 + b1) / 2; out.push(at([[a0 - 0.1, h, b0 - 0.05], [a1 + 0.13, h, b0 - 0.05], [a0 - 0.1, h, b1 + 0.05], [a1 + 0.13, h, b1 + 0.05], [a0 - 0.1, y, z], [a1 + 0.13, y, z]])); continue; }
    const p = s.k === 'mesh' ? at(s.f.flatMap(q => q.p)) : s.k === 'rod' ? wide([s.a, s.b], s.r) : wide([[s.x0, s.y, s.z], [s.x1, s.y, s.z]], s.r * 0.8);
    if (part === 'goods') goods.push(...p); else out.push(p); }
  if (goods.length) out.push(goods); return out.map(p => convexHull(p.map(down)));
}
// The ground its shade falls on: each of its frames' timbers, its goods (tiles); a shed going up: of what is on it yet
function campShadowPolys(e){
  const T = campThings(campLook(e)), out = [], cast = (pts, w) => convexHull(pts.flatMap(([x, y, z]) => [[-w, -w], [w, -w], [w, w], [-w, w]].map(([a, b]) => [e.x + x + a + SHADOW_CAST[0] * y, e.y + z + b + SHADOW_CAST[1] * y])));
  if (isShed(T.look)) { const W = isHurt2D(e) ? campBroke(e.hp / e.maxHp) : 0, p = e.complete === false ? (e.buildProgress || 0) / (e.buildTime || 1) : 1, on = p < 1 ? T.still.flatMap(q => q.boards || [q]).filter(q => p >= q.when) : T.still;
    const k = W ? -W : on.length + (p < 1 ? 0 : 1e3), C = T.shade || (T.shade = new Map()); let L = C.get(k); if (!L) C.set(k, L = shedShade(W ? campWreck(T.look, W) : on));
    return L.map(P => P.map(([x, z]) => [e.x + x, e.y + z])); }
  const W = isHurt2D(e) ? campBroke(e.hp / e.maxHp) : 0, all = W ? campWreck(campLook(e), W).filter(q => !q.s[0].from && q.s[0].k !== 'mesh' && q.l !== 10 && q.l !== 14.6 && q.l !== 20) : T.still.filter(q => !q.over);
  for (const q of all) if (q.l !== 0.5) for (const s of q.s) if (s.k === 'rod') out.push(cast([s.a, s.b], s.r)); else if (s.k === 'ring') out.push(cast([[s.at[0], 0, s.at[2]], [s.at[0], s.h, s.at[2]]], s.r * 0.8)); else if (s.k === 'box' && s.ink) { const [x0, , z0, x1, y1, z1] = s.b; out.push(cast([[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], 0)); }
  if (e.btype === 'LCAMP') { const { gx } = CAMP.wood; out.push(cast([[gx - 0.26, 0, 0.8], [gx + 0.26, 0, 0.8], [gx + 0.26, 0, 0.96], [gx - 0.26, 0, 0.96], [gx - 0.26, 0.16, 0.8], [gx + 0.26, 0.16, 0.8], [gx + 0.26, 0.16, 0.96], [gx - 0.26, 0.16, 0.96]], 0)); }
  return out;
}
