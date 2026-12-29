// crisp shades in one warm dark (a cool one turned pale plaster and stone lavender), lit from the upper left; points: [x, y] or {x, y}
const bsh = a => `rgba(38,22,20,${a})`, blt = a => `rgba(255,250,235,${a})`;
// (a silhouette pass reads coverage alone: a see-through shade over a solid face adds none)
const shapeOnly = () => window._maskDraw && !window._povDraw;
function bpath(pts){ X.beginPath(); for (let i = 0; i < pts.length; i++) { const p = pts[i], a = Array.isArray(p), x = a ? p[0] : p.x, y = a ? p[1] : p.y; if (i) X.lineTo(x, y); else X.moveTo(x, y); } X.closePath(); }
function bpoly(pts, col, clip = null){ if (typeof col === 'string' && col.startsWith('rgba') && shapeOnly()) return; X.save(); if (clip) { bpath(clip); X.clip(); } bpath(pts); X.fillStyle = col; X.fill(); X.restore(); }
const bmix = (p, q, t) => { const a = Array.isArray(p) ? p : [p.x, p.y], b = Array.isArray(q) ? q : [q.x, q.y]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
const boff = (p, x, y) => bmix(p, p, 0).map((v, i) => v + (i ? y : x));
// a roof face (a→b its ridge, c below b, d below a): a lighter top course, the lowest ones a step darker
function broof(a, b, c, d, n = 5){  const band = (t0, t1, col) => bpoly([bmix(a, d, t0), bmix(b, c, t0), bmix(b, c, t1), bmix(a, d, t1)], col);
  band(0, 1 / n, blt(0.08)); band(1 - 2 / n, 1, bsh(0.1)); band(1 - 1 / n, 1, bsh(0.1)); }
// a round thing's shaded side: the part of its ellipse outside the same ellipse moved up toward the light
// A straw roof face: ridge a→b, eave d→c. Courses of straw laid one over the next, each with an uneven hem
// and its shade on the one below. o: lit (the face
// toward the light), eave(u): a curved eave, open: no ink down b→c (a cone's two halves meet there), cut: 'a' or 'b', the end whose cut edge (thatchVerge) joins on: a soft line there, no ink, far: the slope turned away — its tufts hang on along it, up the screen
function thatchArt(a, b, c, d, seed, tc, darken, ridge, o = {}){
  const P = q => Array.isArray(q) ? q : [q.x, q.y], L = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; a = P(a); b = P(b); c = P(c); d = P(d);
  const lit = o.lit !== false, dk = k => darken ? darkenColor(k) : k, E = o.eave || (u => L(d, c, u)), S = (u, v) => L(L(a, b, u), E(u), v), rnd = (i, j) => tileHash(seed, i, 60 + j);
  const drop = Math.hypot(d[0] - a[0], d[1] - a[1]), COL = (lit ? ['#e0be6c', '#d2ac58', '#c79e4a'] : ['#b8964a', '#a8873e', '#9b7a35']).map(dk), LINE = dk(lit ? '#a47a30' : '#7c5d22');
  const dir = o.far ? [(d[0] - a[0]) / drop, (d[1] - a[1]) / drop] : [0, 1], hang = (q, w) => boff(q, dir[0] * w, dir[1] * w);
  const low = 1 + 0.6 / drop, corner = thatchCorner;
  // a hem along v: shallow tufts of uneven widths, each hanging a little lower off its middle, no two alike → screen points
  const hem = (v, row) => { const p = S(0, v), q = S(1, v), n = Math.max(2, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 6)), pts = [], cut = i => i <= 0 ? 0 : i >= n ? 1 : (i + (rnd(i, row) - 0.5) * 0.4) / n;
    for (let i = 0; i < n; i++) { const w = 0.7 + rnd(i, row + 20) * 1.3, u0 = cut(i), u1 = cut(i + 1), m = 0.3 + rnd(i, row + 30) * 0.4; pts.push(hang(S(u0, v), i ? 0.55 : 0), hang(S(u0 + (u1 - u0) * m * 0.5, v), w * 0.8), hang(S(u0 + (u1 - u0) * m, v), w), hang(S(u0 + (u1 - u0) * (0.5 + m / 2), v), w * 0.8)); }
    pts.push(S(1, v)); if (v === low && !o.far) { if (o.cut === 'a') pts[0] = corner(a, d); if (o.cut === 'b') pts[pts.length - 1] = corner(b, c); } return { pts, n, cut }; };
  // loose straws, n of them scattered over v0..v1, all in one stroke
  const straws = (n, v0, v1, row, col) => { X.strokeStyle = col; X.lineWidth = 0.7; X.beginPath(); for (let j = 0; j < n; j++) { const u = (j + 0.2 + rnd(j, row) * 0.6) / n, h = (v1 - v0) * (0.3 + rnd(j, row + 1) * 0.35), s = v0 + (v1 - v0 - h) * rnd(j, row + 2); X.moveTo(...S(u, s)); X.lineTo(...S(u, s + h)); } X.stroke(); };
  const course = (v0, v1, row, col) => { const h = hem(v1, row); bpoly([S(0, v0), S(1, v0), ...h.pts.slice().reverse()], col); return h; };
  const shade = h => bpoly([...h.pts, ...h.pts.map(q => boff(q, 0, 2)).reverse()], bsh(0.26));
  const n = Math.max(o.far ? 1 : 3, Math.round(drop / 9.5)); let eave;
  X.save(); X.lineCap = 'round'; X.lineJoin = 'round';
  for (let i = n - 1; i >= 0; i--) { const v0 = i / n, v1 = i === n - 1 ? low : (i + 1) / n, h = hem(v1, i);
      if (i < n - 1) shade(h); course(v0, v1, i, COL[i === 0 ? 0 : i === n - 1 ? 2 : 1]); if (i === n - 1) eave = h;
      straws(h.n * 2, v0 + (v1 - v0) * 0.12, v1, i * 3 + 40, LINE); }
  const e = eave.pts;   // (the soft line stops short of the corner: the ink closes round it)
  if (o.cut) { const top = o.cut === 'a' ? a : b, foot = o.cut === 'a' ? e[0] : e[e.length - 1], l = Math.hypot(foot[0] - top[0], foot[1] - top[1]); X.strokeStyle = LINE; X.lineWidth = 0.8; X.beginPath(); X.moveTo(...top); X.lineTo(...bmix(top, foot, 1 - 1.3 / l)); X.stroke(); }
  X.strokeStyle = '#000'; X.lineWidth = 1.3; X.beginPath(); if (o.open || o.cut === 'b') { X.moveTo(...e[e.length - 1]); } else { X.moveTo(...b); X.lineTo(...e[e.length - 1]); }
  for (let i = e.length - 2; i >= 0; i--) X.lineTo(...e[i]); if (o.cut !== 'a') X.lineTo(...a); X.stroke();
  if (ridge) { X.strokeStyle = '#000'; X.lineWidth = 5; X.beginPath(); X.moveTo(...a); X.lineTo(...b); X.stroke(); X.strokeStyle = dk(tc); X.lineWidth = 2.8; X.stroke();
    X.strokeStyle = blt(0.28); X.lineWidth = 0.9; X.beginPath(); X.moveTo(a[0], a[1] - 0.7); X.lineTo(b[0], b[1] - 0.7); X.stroke(); }
  X.restore();
}
// where a near eave and its cut edge meet: a little past the slope's own corner, down the rake p→q
function thatchCorner(p, q){ const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return bmix(p, q, 1 + 1.7 / l); }
// the roof's cut end over a gable, one piece: from the near eave f up to the ridge r and down to the far eave b, as thick as
// the straw is laid, uneven below, its shade on the wall under it (x0..x1 on screen). seen: the far slope shows above it
function thatchVerge(f, r, b, seed, darken, x0, x1, seen){ const P = o => Array.isArray(o) ? o : [o.x, o.y], rnd = (i, j) => tileHash(seed, i, 90 + j), dk = c => darken ? darkenColor(c) : c, T = 2.7; r = P(r); f = thatchCorner(r, P(f)); b = P(b);
  const nrm = (p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), s = q[0] > p[0] ? 1 : -1; return [-(q[1] - p[1]) / l * s, (q[0] - p[0]) / l * s, l]; };   // (the normal pointing down the screen)
  const n1 = nrm(f, r), n2 = nrm(r, b), m = T / (1 + n1[0] * n2[0] + n1[1] * n2[1]), mid = boff(r, (n1[0] + n2[0]) * m, (n1[1] + n2[1]) * m), low = [], ticks = [];
  const side = (p, q, n, k) => { const c = Math.max(3, Math.round(n[2] / 6)); for (let i = 0; i < c; i++) { const w = 0.5 + rnd(i, k) * 0.9; for (const [g, h] of [[0, i ? 0.3 : 0], [0.25, 0.8], [0.55, 1], [0.85, 0.75]]) low.push(boff(bmix(p, q, (i + g) / c), n[0] * w * h, n[1] * w * h)); }
    for (let i = 1; i < c * 2; i++) { const s = bmix(p, q, (i + rnd(i, k + 1) * 0.4) / (c * 2)), l = 1 + rnd(i, k + 2) * 0.7; ticks.push([boff(s, -n[0] * l, -n[1] * l), s]); } };
  side(boff(f, n1[0] * T, n1[1] * T), mid, n1, 1); side(mid, boff(b, n2[0] * T, n2[1] * T), n2, 5); low.push(boff(b, n2[0] * T, n2[1] * T));
  X.save(); X.beginPath(); X.rect(x0, -1e4, x1 - x0, 2e4); X.clip(); bpoly([...low, ...low.map(s => boff(s, 0, 2.8)).reverse()], bsh(0.26)); X.restore();
  X.save(); X.lineJoin = X.lineCap = 'round'; bpath([f, r, b, ...low.slice().reverse()]); X.fillStyle = dk('#a5803a'); X.fill();
  X.strokeStyle = dk('#7c5d22'); X.lineWidth = 0.7; X.beginPath(); for (const [p, q] of ticks) { X.moveTo(...p); X.lineTo(...q); } if (seen) { X.moveTo(...r); X.lineTo(...bmix(r, b, 0.93)); } X.stroke();
  X.strokeStyle = '#000'; X.lineWidth = 1.3; X.beginPath(); X.moveTo(...f); for (const q of low) X.lineTo(...q); X.lineTo(...b); if (!seen) X.lineTo(...r); X.stroke(); X.restore(); }
// A roof drawn as one skin round its building (a camp's hipped straw, the mill's caps): the apex, and its eave E(u) from
// the left corner (0) round the front to the right (1); bulge: how far its sides swell. → the skin's point at (u, v)
const skin = (ap, E, bulge) => (u, v) => { const e = E(u), k = v + bulge * Math.sin(Math.PI * v); return [ap[0] + (e[0] - ap[0]) * k, ap[1] + (e[1] - ap[1]) * v]; };
const skinEdge = (S, u, v0, v1) => Array.from({ length: 7 }, (_, i) => S(u, v0 + (v1 - v0) * i / 6)), skinRow = (S, u0, u1, v, n = 16) => Array.from({ length: n + 1 }, (_, i) => S(u0 + (u1 - u0) * i / n, v));
const skinPatch = (S, u0, u1, v0, v1) => [...skinRow(S, u0, u1, v0), ...skinRow(S, u0, u1, v1).reverse()];
// …of straw: courses with uneven hems laid one over the next, shaded round it (bands: [u0, u1, fill]), tied at the top in
// the owner's colour; wall: the walls under it, for its shade
function thatchSkin(ap, E, seed, tc, darken, o){
  const dk = c => darken ? darkenColor(c) : c, rnd = (i, j) => tileHash(seed, i, 120 + j), S = skin(ap, E, o.bulge), row = skinRow(S, 0, 1, 1), LINE = dk('#98702b'), n = o.courses;
  let len = 0; for (let i = 1; i < row.length; i++) len += Math.hypot(row[i][0] - row[i - 1][0], row[i][1] - row[i - 1][1]);
  const hem = (v, k) => { const c = Math.max(4, Math.round(len * v / 6)), pts = [], cut = i => i <= 0 ? 0 : i >= c ? 1 : (i + (rnd(i, k) - 0.5) * 0.4) / c;
    for (let i = 0; i < c; i++) { const w = 0.7 + rnd(i, k + 20) * 1.2, u0 = cut(i), u1 = cut(i + 1), m = 0.3 + rnd(i, k + 30) * 0.4; for (const [f, h] of [[0, i ? 0.35 : 0], [m * 0.5, 0.8], [m, 1], [0.5 + m / 2, 0.8]]) pts.push(boff(S(u0 + (u1 - u0) * f, v), 0, w * h)); }
    pts.push(S(1, v)); return { pts, c }; };
  X.save(); X.lineCap = X.lineJoin = 'round'; let eave;
  for (let i = n - 1; i >= 0; i--) { const v0 = i / n, v1 = (i + 1) / n, h = hem(v1, i); if (i === n - 1) { eave = h.pts; if (o.wall) bpoly([...eave, ...eave.map(q => boff(q, 0, 4)).reverse()], eaveShade(0.3), o.wall); } else bpoly([...h.pts, ...h.pts.map(q => boff(q, 0, 2)).reverse()], bsh(0.26));
    bpoly([...skinEdge(S, 0, v0, v1), ...h.pts, ...skinEdge(S, 1, v1, v0)], dk(i === 0 ? '#e0be6c' : i === n - 1 ? '#c79e4a' : '#d2ac58'));
    X.strokeStyle = LINE; X.lineWidth = 0.7; X.beginPath(); const m = Math.round(h.c * 1.7); for (let j = 0; j < m; j++) { const u = (j + 0.2 + rnd(j, i + 40) * 0.6) / m, l = (v1 - v0) * (0.28 + rnd(j, i + 50) * 0.3), s = v0 + (v1 - v0) * 0.15 + ((v1 - v0) * 0.85 - l) * rnd(j, i + 60); if (s < 0.2) continue; X.moveTo(...S(u, s)); X.lineTo(...S(u, s + l)); } X.stroke(); }
  const body = [...skinEdge(S, 0, 0, 1), ...eave, ...skinEdge(S, 1, 1, 0)];
  for (const [u0, u1, col] of o.bands) bpoly(skinPatch(S, u0, u1, 0, 1.12), col, body);
  X.strokeStyle = '#000'; X.lineWidth = 1.3; bpath(body); X.stroke();
  // the knot: the straw's ends in a tuft over their tie
  const kn = o.knot; if (kn) { const [x, y] = ap; X.beginPath(); X.moveTo(x - kn * 0.6, y); X.quadraticCurveTo(x - kn * 1.15, y - kn * 1.25, x - kn * 0.15, y - kn * 1.6); X.quadraticCurveTo(x + kn * 1.25, y - kn * 1.35, x + kn * 0.6, y); X.closePath(); X.fillStyle = dk('#d2ac58'); X.fill(); X.lineWidth = 1.1; X.stroke();
    X.beginPath(); X.roundRect(x - kn, y - kn * 0.3, kn * 2, kn * 1.2, kn * 0.4); X.fillStyle = dk(tc); X.fill(); X.stroke(); }
  X.restore();
}
// …of shingles or tiles: courses round it, their joints staggered, its thick eave
function tileSkin(ap, E, col, darken, o){
  const dk = c => darken ? darkenColor(c) : c, S = skin(ap, E, 0), rows = [0, 0.3, 0.49, 0.67, 0.84, 1], drop = (q, i) => boff(q, 0, 2.4 * Math.sqrt(Math.max(0, 1 - (i / 8 - 1) ** 2)));
  X.save(); X.lineCap = X.lineJoin = 'round'; const eave = skinRow(S, 0, 1, 1), body = [ap, ...eave];
  bpath([...eave, ...eave.map(drop).reverse()]); X.fillStyle = dk(shadeHex(col, 0.62)); X.fill();
  bpoly(body, dk(col)); bpoly(skinPatch(S, 0, 1, 0, rows[1]), blt(0.1)); bpoly(skinPatch(S, 0, 1, rows[4], 1), bsh(0.12));
  for (const [u0, u1, c] of o.bands) bpoly([ap, ...skinRow(S, u0, u1, 1)], c);
  X.strokeStyle = 'rgba(0,0,0,0.2)'; X.lineWidth = 0.9; X.beginPath(); for (let i = 1; i < 5; i++) skinRow(S, 0, 1, rows[i]).forEach((q, j) => j ? X.lineTo(...q) : X.moveTo(...q));
  for (let i = 1; i < 5; i++) { const m = 5 + i; for (let j = 0; j < m; j++) { const u = (j + (i % 2 ? 0.5 : 0.95)) / m; if (u < 0.97) { X.moveTo(...S(u, rows[i])); X.lineTo(...S(u, rows[i + 1])); } } } X.stroke();
  X.strokeStyle = 'rgba(0,0,0,0.45)'; X.lineWidth = 0.8; X.beginPath(); eave.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.stroke();
  X.strokeStyle = '#000'; X.lineWidth = 1.3; bpath([ap, ...eave.map(drop)]); X.stroke(); X.restore();
}
// The mill's sails: each a striped cloth on its stock, their shade on the mill behind (over: what they may shade)
function millSails(hx, hy, id, L, tc, over){
  const rot = animTick * 0.012 + id * 0.5, arms = [0, 1, 2, 3].map(i => { const a = rot + i * Math.PI / 2, d = [Math.cos(a), Math.sin(a) * 0.95], p = [-Math.sin(a), Math.cos(a) * 0.95]; return (r, w) => [hx + d[0] * r + p[0] * w, hy + d[1] * r + p[1] * w]; });
  const W0 = L * 0.19, W1 = L * 0.3, R0 = L * 0.27, wAt = r => W0 + (W1 - W0) * (r - R0) / (L - R0), sheet = P => [P(R0, 0), P(L, 0), P(L, W1), P(R0, W0)];
  X.save(); X.lineJoin = X.lineCap = 'round';
  if (over) { X.save(); X.beginPath(); for (const q of over) { q.forEach((s, i) => i ? X.lineTo(...s) : X.moveTo(...s)); X.closePath(); } X.clip(); X.beginPath(); for (const P of arms) { sheet(P).forEach((q, i) => i ? X.lineTo(q[0] + 3, q[1] + 4.5) : X.moveTo(q[0] + 3, q[1] + 4.5)); X.closePath(); } X.fillStyle = bsh(0.2); X.fill(); X.restore(); }
  for (const P of arms) { const T = [R0, R0 + (L - R0) * 0.27, R0 + (L - R0) * 0.52, R0 + (L - R0) * 0.77, L];
    for (let k = 0; k < 4; k++) bpoly([P(T[k], 0), P(T[k + 1], 0), P(T[k + 1], wAt(T[k + 1])), P(T[k], wAt(T[k]))], k % 2 ? tc : '#f0ead8');
    bpoly([P(R0, 0), P(L, 0), P(L, W1 * 0.3), P(R0, W0 * 0.34)], bsh(0.15));   // (the cloth dips behind its stock)
    X.strokeStyle = '#000'; X.lineWidth = 1.2; bpath(sheet(P)); X.stroke();
    X.lineWidth = 3.4; X.beginPath(); X.moveTo(hx, hy); X.lineTo(...P(L + 1.6, 0)); X.stroke(); X.strokeStyle = '#8f6239'; X.lineWidth = 1.5; X.stroke(); }
  // the hub: an iron-bound boss on the shaft's end
  const disc = (rad, col, x = hx, y = hy) => { X.beginPath(); X.arc(x, y, rad, 0, 7); X.fillStyle = col; X.fill(); };
  disc(5.6, '#000'); disc(4.5, '#6e5138'); X.save(); X.beginPath(); X.arc(hx, hy, 4.5, 0, 7); X.clip(); disc(4.6, '#8f6b4a', hx - 1.1, hy - 1.2); X.restore(); disc(2.1, '#000'); disc(1.2, '#b9b2a4'); X.restore();
}
// The mill's body (at(u, t): a point round its front, u −1..1, t up it 0..1), by age: Dark — a six-sided timber smock,
// boarded, posts at its corners; Feudal — plaster and timber, as the House; Castle — all
// dressed stone. Black only round the outside; inside, soft lines.
function millBody(at, age, seed, darken){
  const dk = c => darken ? darkenColor(c) : c, rnd = (i, j) => tileHash(seed, i, 160 + j), hex = age === 0;
  const row = (u0, u1, t) => { const us = hex ? [-1, -0.4, 0.4, 1].filter(u => u > u0 && u < u1) : Array.from({ length: Math.max(0, Math.round((u1 - u0) * 8) - 1) }, (_, i, n = Math.round((u1 - u0) * 8)) => u0 + (u1 - u0) * (i + 1) / n); return [u0, ...us, u1].map(u => at(u, t)); };
  const patch = (u0, u1, t0, t1) => [...row(u0, u1, t0), ...row(u0, u1, t1).reverse()], all = patch(-1, 1, 0, 1);
  const line = pts => pts.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)), rows = (ts, col, w) => { X.strokeStyle = col; X.lineWidth = w; X.beginPath(); for (const t of ts) line(row(-1, 1, t)); X.stroke(); };
  const post = (u, w, t0, t1, col) => bpoly([at(u - w, t0), at(u, t0), at(u + w, t0), at(u + w, t1), at(u, t1), at(u - w, t1)], dk(col));
  const round = () => { for (const [u0, u1, c] of [[-1, -0.37, blt(0.22)], [-0.37, -0.1, blt(0.1)], [0.13, 0.33, bsh(0.09)], [0.33, 0.57, bsh(0.17)], [0.57, 1, bsh(0.27)]]) bpoly(patch(u0, u1, 0, 1), c); };
  // stones in courses ts, their joints staggered, a few a shade off
  const stones = ts => { for (let i = 0; i + 1 < ts.length; i++) for (let j = 0; j < 7; j++) { const k = rnd(i * 7 + j, 1); if (k < 0.3) { const u = (j + (i % 2) * 0.5) / 7 * 2 - 1; bpoly(patch(Math.max(-1, u), Math.min(1, u + 2 / 7), ts[i], ts[i + 1]), k < 0.15 ? bsh(0.08) : blt(0.16)); } }
    rows(ts.slice(1, -1), 'rgba(60,45,30,0.2)', 0.9); X.beginPath(); for (let i = 0; i + 1 < ts.length; i++) for (let j = 0; j < 8; j++) { const u = (j + (i % 2) * 0.5) / 7 * 2 - 1; if (u > -0.97 && u < 0.97) line([at(u, ts[i]), at(u, ts[i + 1])]); } X.stroke(); };
  X.save(); X.lineJoin = X.lineCap = 'round';
  if (hex) { const T = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
    for (const [u0, u1, c] of [[-1, -0.4, '#bf9d6c'], [-0.4, 0.4, '#ab875b'], [0.4, 1, '#937246']]) bpoly(patch(u0, u1, 0, 1), dk(c));
    for (let i = 0; i + 1 < T.length; i++) for (const [u0, u1] of [[-1, -0.4], [-0.4, 0.4], [0.4, 1]]) { const k = rnd(i * 3 + Math.round(u0 * 5), 2); if (k < 0.34) bpoly(patch(u0, u1, T[i], T[i + 1]), k < 0.17 ? bsh(0.07) : blt(0.1)); }
    for (const q of T.slice(1, -1)) bpoly(patch(-1, 1, q, q + 0.028), bsh(0.2));   // (each board laps the one below)
    for (const u of [-0.4, 0.4]) post(u, 0.055, 0, 1, '#7d5a38'); }
  else if (age === 1) { const M = 0.42; bpoly(all, dk('#e2c8a4')); round();
    for (const u of [-0.7, -0.235, 0.235, 0.7]) post(u, 0.034, 0, 1, WOOD.beam);
    bpoly(patch(-1, 1, M, M + 0.075), dk(WOOD.beam)); bpoly(patch(0.33, 1, M, M + 0.075), bsh(0.18)); bpoly(patch(-1, 1, M - 0.05, M), bsh(0.2)); }
  else { bpoly(all, dk('#d6cdb9')); stones([0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84, 1]); round(); }
  X.strokeStyle = '#000'; X.lineWidth = 1.3; bpath(all); X.stroke(); X.restore();
}
// The mill above its body, by age: Dark — a straw cap; Feudal — wooden shingles; Castle — the owner's
// tiles and a finial
function millTop(e, sx, by, ty, at, age, W1, dip1, tc, darken, live, sailsOnly = false){
  const dk = c => darken ? darkenColor(c) : c, ow = age === 0 ? 5 : 3.4, capW = W1 + ow, sag = age === 0 ? dip1 + 2 : capW * 0.5, rise = age === 0 ? 27 : 25, ap = [sx, ty - rise], E = u => { const x = u * 2 - 1, a = x * Math.PI / 2; return age === 0 ? [sx + x * capW, ty + 1 + sag * (1 - x * x)] : [sx + Math.sin(a) * capW, ty + 1 + sag * Math.cos(a)]; };
  if (!sailsOnly) {
  X.save(); X.lineJoin = X.lineCap = 'round'; X.strokeStyle = '#000';
  const bands = age === 0 ? [[0, 0.26, blt(0.12)], [0.55, 0.8, bsh(0.13)], [0.8, 1, bsh(0.25)]] : [[0, 0.34, blt(0.12)], [0.53, 0.7, bsh(0.13)], [0.7, 1, bsh(0.25)]];
  if (age === 0) thatchSkin(ap, E, e.id, tc, darken, { bulge: 0.09, courses: 4, bands, knot: 3 });
  else { tileSkin(ap, E, age >= 2 ? tc : '#a8744a', darken, { bands });
    X.strokeStyle = '#000'; X.lineWidth = 1.1; if (age >= 2) { bpath([[sx - 0.9, ap[1] - 8.5], [sx + 0.9, ap[1] - 8.5], [sx + 1.3, ap[1] + 1], [sx - 1.3, ap[1] + 1]]); X.fillStyle = dk('#d9b04a'); X.fill(); X.stroke(); X.beginPath(); X.arc(sx, ap[1] - 3, 2.2, 0, 7); X.fill(); X.stroke(); }
    else { X.beginPath(); X.arc(sx, ap[1], 1.9, 0, 7); X.fillStyle = dk('#8a5c38'); X.fill(); X.stroke(); } }
  X.restore(); }
  if (!live) return;
  const S = skin(ap, E, 0), side = Array.from({ length: 13 }, (_, i) => at(i / 6 - 1, 0, 1)); millSails(sx, ty + W1 * 0.55, e.id, 47, dk(tc), [[at(-1, 0.98, 1), ...side, at(1, 0.98, 1)], [ap, ...skinRow(S, 0, 1, 1)]]);
}
// A flat wall face in the mill's look. P(u, v): a point on it, u 0..1 across, v 0..1 up; W, H: its size, px. Soft lines
// only: the black goes round the building's outside.
const facePatch = (P, u0, u1, v0, v1) => [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
// overlapping boards, a few a shade off, a post at each end (post: its colour; ends: which, 0 and 1)
function faceBoards(P, W, H, col, seed, darken, post, ends = [0, 1]){
  const dk = c => darken ? darkenColor(c) : c, n = Math.max(2, Math.round(H / 5.6)), lap = 1.3 / H;
  bpoly(facePatch(P, 0, 1, 0, 1), dk(col));
  for (let i = 0; i < n; i++) { const k = tileHash(seed, i, 201), m = 0.3 + tileHash(seed, i, 202) * 0.4; if (k < 0.55) bpoly(k < 0.28 ? facePatch(P, 0, m, i / n, (i + 1) / n) : facePatch(P, m, 1, i / n, (i + 1) / n), k < 0.14 || k > 0.42 ? bsh(0.07) : blt(0.12)); }
  for (let i = 1; i < n; i++) bpoly(facePatch(P, 0, 1, i / n, i / n + lap), bsh(0.2));
  const w = 1.8 / W; if (post) for (const u of ends) bpoly(facePatch(P, u ? 1 - w : 0, u ? 1 : w, 0, 1), dk(post));
}
// dressed stone in courses, the joints staggered, some stones a shade off
function faceStones(P, W, H, col, seed, darken, ch = 6.2, cw = 9){
  if (shapeOnly()) { if (col) bpoly(facePatch(P, 0, 1, 0, 1), col); return; }
  // (a pillar, too narrow for joints: big plain blocks, one on another)
  if (W < 14) { if (col) bpoly(facePatch(P, 0, 1, 0, 1), darken ? darkenColor(col) : col); const n = Math.round(H / 15); X.save(); X.strokeStyle = 'rgba(60,45,30,0.2)'; X.lineWidth = 0.9; X.beginPath(); for (let i = 1; i < n; i++) { X.moveTo(...P(0, i / n)); X.lineTo(...P(1, i / n)); } X.stroke(); X.restore(); return; }
  const n = Math.max(1, Math.round(H / ch)), m = Math.max(2, Math.round(W / cw)); if (col) bpoly(facePatch(P, 0, 1, 0, 1), darken ? darkenColor(col) : col);
  for (let i = 0; i < n; i++) for (let j = -1; j < m; j++) { const k = tileHash(seed, i * 31 + j, 203); if (k > 0.34) continue; const u = (j + (i % 2 ? 0.5 : 0)) / m, a = Math.max(0, u), b = Math.min(1, u + 1 / m); if (b > a) bpoly(facePatch(P, a, b, i / n, (i + 1) / n), k < 0.17 ? bsh(0.08) : blt(0.18)); }
  X.save(); X.strokeStyle = 'rgba(60,45,30,0.2)'; X.lineWidth = 0.9; X.beginPath();
  for (let i = 0; i < n; i++) { if (i) { X.moveTo(...P(0, i / n)); X.lineTo(...P(1, i / n)); } for (let j = 0; j < m; j++) { const u = (j + (i % 2 ? 0.5 : 0)) / m; if (u > 0.01) { X.moveTo(...P(u, i / n)); X.lineTo(...P(u, (i + 1) / n)); } } } X.stroke(); X.restore();
}
// limewashed plaster, brighter to the light; its timbers go on after
function facePlaster(P, col, darken){ bpoly(facePatch(P, 0, 1, 0, 1), darken ? darkenColor(col) : col); bpoly([P(0, 0), P(0.4, 0), P(0.22, 1), P(0, 1)], blt(0.14)); bpoly([P(0.78, 0), P(1, 0), P(1, 1), P(0.66, 1)], bsh(0.05)); }
const BPOST = ['#7d5a38', '#6a4a2e'];   // (a post on the lit face, on the shaded one)
function softEdge(a, b){ X.save(); X.strokeStyle = 'rgba(38,22,20,0.38)'; X.lineWidth = 1.1; X.beginPath(); X.moveTo(...a); X.lineTo(...b); X.stroke(); X.restore(); }
function bink(pts, w = 1.3){ X.save(); X.strokeStyle = '#000'; X.lineWidth = w; X.lineJoin = X.lineCap = 'round'; X.beginPath(); pts.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.stroke(); X.restore(); }
function bround(x, y, rx, ry, a = 0.18, k = 0.38){ if (shapeOnly()) return; X.save(); X.beginPath(); X.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); X.clip();
  X.beginPath(); X.rect(x - 3 * rx, y - 3 * ry, 6 * rx, 6 * ry); X.ellipse(x - rx * k, y - ry * k, rx, ry, 0, 0, Math.PI * 2, true); X.fillStyle = bsh(a); X.fill('evenodd'); X.restore(); }
// Shared wood palette — one brown per ROLE, used by every building so
// timber reads as the same material everywhere:
//   L/R/top:      structural timber (palisade walls/gates, dark-age tower)
//   plankL/R:     plank walls (barracks, mill huts, dark-age TC keep)
//   beam:         half-timber framing beams
//   post:         poles and posts (camps, TC courtyard, fences)
const WOOD = {
  L: '#bd8850', R: '#a06f3d', top: '#b07c46',
  plankL: '#b89868', plankR: '#987848',
  beam: '#6e5138', post: '#8a6a4a'
};

// Draws a 3D isometric building block with Left/Right walls and Flat or Peaked roof.
// topLight: soften the FRONT rim edges (where the top face meets the walls)
// to the light course-line stroke — used on blocks that carry merlons so
// the battlement reads as continuous masonry instead of stacked boxes.
// Back (silhouette) edges and wall sides/bottoms stay hard black.
// plain: no material pass (course lines, base shade, roofline light) — a wall's or a gate's stone post, whose masonry
// is the wall's own, run on round it (drawPostMasonry).
// Shingles on a 2D roof face (screen points, [x, y] or {x, y}): a→b its ridge (a = b: an apex), d below a and c below b
// its eave — n courses parallel to the eave, their joints staggered course to course about every `step` px (as the 3D's
// '|shingles' texture). Viewer-only.
function drawShingles2D(a, b, c, d, n = 5, step = 5){
  const P = o => Array.isArray(o) ? o : [o.x, o.y], L = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  a = P(a); b = P(b); c = P(c); d = P(d);
  X.save(); X.strokeStyle = 'rgba(0,0,0,0.2)'; X.lineWidth = 0.9; X.beginPath();
  for (let i = 1; i < n; i++) { const f = i / n; X.moveTo(...L(a, d, f)); X.lineTo(...L(b, c, f)); }
  for (let i = 0; i < n; i++) { const p0 = L(a, d, i / n), q0 = L(b, c, i / n), p1 = L(a, d, (i + 1) / n), q1 = L(b, c, (i + 1) / n);
    const k = Math.max(1, Math.round(Math.hypot(q1[0] - p1[0], q1[1] - p1[1]) / step));
    for (let j = 0; j < k; j++) { const g = (j + (i % 2 ? 0.75 : 0.25)) / k; X.moveTo(...L(p0, q0, g)); X.lineTo(...L(p1, q1, g)); } }
  X.stroke(); X.restore();
}
function drawBuildingBlock(sx,sy,bw,bhh,bh,wallL,wallR,roofType,roofH,roofL,roofR,darken=false,topLight=false,plain=false){
  let strokeColor = '#000000';
  X.strokeStyle = strokeColor;
  X.lineWidth = 1.3;
  X.lineJoin = 'round';

  if (darken) {
    wallL = darkenColor(wallL);
    wallR = darkenColor(wallR);
    roofL = darkenColor(roofL);
    roofR = darkenColor(roofR);
  }

  // 1+2. Wall Faces (skewed 2:1)
  X.fillStyle=wallL;X.beginPath();
  X.moveTo(sx-bw,sy+bhh-bh);X.lineTo(sx,sy+bhh*2-bh);
  X.lineTo(sx,sy+bhh*2);X.lineTo(sx-bw,sy+bhh);X.closePath();X.fill();
  if(!topLight)X.stroke();
  X.fillStyle=wallR;X.beginPath();
  X.moveTo(sx,sy+bhh*2-bh);X.lineTo(sx+bw,sy+bhh-bh);
  X.lineTo(sx+bw,sy+bhh);X.lineTo(sx,sy+bhh*2);X.closePath();X.fill();
  if(!topLight)X.stroke();
  if(topLight){
    // hard outline: wall sides, bottoms, center seam — skip the top edges
    X.beginPath();
    X.moveTo(sx-bw,sy+bhh-bh);X.lineTo(sx-bw,sy+bhh);X.lineTo(sx,sy+bhh*2);
    X.lineTo(sx+bw,sy+bhh);X.lineTo(sx+bw,sy+bhh-bh);
    X.moveTo(sx,sy+bhh*2);X.lineTo(sx,sy+bhh*2-bh);
    X.stroke();
  }

  if (roofType === 'peaked' && bh > 8) bpoly([[sx-bw,sy+bhh-bh],[sx,sy+bhh*2-bh],[sx+bw,sy+bhh-bh],[sx+bw,sy+bhh-bh+4],[sx,sy+bhh*2-bh+4],[sx-bw,sy+bhh-bh+4]], bsh(0.3));
  // 3. Roof (Flat top face or Peaked gable slopes)
  if(roofType==='flat'){
    // Fill left half facet
    X.fillStyle=roofL;X.beginPath();
    X.moveTo(sx-bw,sy+bhh-bh);X.lineTo(sx,sy-bh);
    X.lineTo(sx,sy+bhh*2-bh);X.closePath();X.fill();
    // Fill right half facet
    X.fillStyle=roofR;X.beginPath();
    X.moveTo(sx,sy-bh);X.lineTo(sx+bw,sy+bhh-bh);
    X.lineTo(sx,sy+bhh*2-bh);X.closePath();X.fill();
    if(topLight){
      // back (silhouette) edges hard, front rim edges light
      X.beginPath();
      X.moveTo(sx-bw,sy+bhh-bh);X.lineTo(sx,sy-bh);X.lineTo(sx+bw,sy+bhh-bh);X.stroke();
      X.save();
      X.strokeStyle='rgba(0,0,0,0.13)';X.lineWidth=1;
      X.beginPath();
      X.moveTo(sx-bw,sy+bhh-bh);X.lineTo(sx,sy+bhh*2-bh);X.lineTo(sx+bw,sy+bhh-bh);X.stroke();
      X.restore();
    } else {
      // Stroke outer boundary only
      X.beginPath();
      X.moveTo(sx,sy-bh);X.lineTo(sx+bw,sy+bhh-bh);
      X.lineTo(sx,sy+bhh*2-bh);X.lineTo(sx-bw,sy+bhh-bh);X.closePath();X.stroke();
    }
  } else if(roofType==='peaked'){
    // Left roof slope
    X.fillStyle=roofL;X.beginPath();
    X.moveTo(sx,sy-bh-roofH);X.lineTo(sx,sy+bhh*2-bh-roofH);
    X.lineTo(sx,sy+bhh*2-bh);X.lineTo(sx-bw,sy+bhh-bh);X.closePath();X.fill();{const q=[[sx,sy-bh-roofH],[sx,sy-bh-roofH],[sx,sy+bhh*2-bh],[sx-bw,sy+bhh-bh]];broof(...q,4);bpath(q);}X.stroke();
    // Right roof slope
    X.fillStyle=roofR;X.beginPath();
    X.moveTo(sx,sy-bh-roofH);X.lineTo(sx,sy+bhh*2-bh-roofH);
    X.lineTo(sx,sy+bhh*2-bh);X.lineTo(sx+bw,sy+bhh-bh);X.closePath();X.fill();{const q=[[sx,sy-bh-roofH],[sx,sy-bh-roofH],[sx,sy+bhh*2-bh],[sx+bw,sy+bhh-bh]];broof(...q,4);bpath(q);}X.stroke();
    if(!plain) for(const E of [[sx-bw,sy+bhh-bh],[sx+bw,sy+bhh-bh]]) drawShingles2D([sx,sy-bh-roofH],[sx,sy-bh-roofH],[sx,sy+bhh*2-bh],E,4);   // (a face: the apex down to its two eave corners; a thatch is laid over them)
  } else if(roofType==='conical'){
    // Left conical slope
    X.fillStyle=roofL;X.beginPath();
    X.moveTo(sx,sy-bh-roofH);X.lineTo(sx-bw,sy+bhh-bh);
    X.lineTo(sx,sy+bhh*2-bh);X.closePath();X.fill();{const q=[[sx,sy-bh-roofH],[sx,sy-bh-roofH],[sx,sy+bhh*2-bh],[sx-bw,sy+bhh-bh]];broof(...q);bpath(q);}X.stroke();
    // Right conical slope
    X.fillStyle=roofR;X.beginPath();
    X.moveTo(sx,sy-bh-roofH);X.lineTo(sx+bw,sy+bhh-bh);
    X.lineTo(sx,sy+bhh*2-bh);X.closePath();X.fill();{const q=[[sx,sy-bh-roofH],[sx,sy-bh-roofH],[sx,sy+bhh*2-bh],[sx+bw,sy+bhh-bh]];broof(...q);bpath(q);}X.stroke();
    if(!plain) for(const E of [[sx-bw,sy+bhh-bh],[sx+bw,sy+bhh-bh]]) drawShingles2D([sx,sy-bh-roofH],[sx,sy-bh-roofH],[sx,sy+bhh*2-bh],E,5);
  }

  if (plain && bh > 8 && roofType === 'flat') bpoly([[sx-bw,sy+bhh-2.6],[sx,sy+bhh*2-2.6],[sx+bw,sy+bhh-2.6],[sx+bw,sy+bhh],[sx,sy+bhh*2],[sx-bw,sy+bhh]], bsh(0.12));
  if (plain) return;
  // Material pass: translucent overlays that work with any wall/roof color —
  // horizontal course lines (stone courses / plank rows), a shadow band at
  // the wall base, a highlight under the roofline, and a ridge highlight on
  // peaked roofs.
  X.save();
  X.lineWidth = 1;
  X.strokeStyle = 'rgba(0,0,0,0.13)';
  for (let t of [0.3, 0.55, 0.8]) {
    X.beginPath();
    X.moveTo(sx - bw, sy + bhh - bh + bh * t);
    X.lineTo(sx, sy + bhh * 2 - bh + bh * t);
    X.lineTo(sx + bw, sy + bhh - bh + bh * t);
    X.stroke();
  }
  X.fillStyle = 'rgba(0,0,0,0.10)';
  X.beginPath();
  X.moveTo(sx - bw, sy + bhh - bh + bh * 0.8); X.lineTo(sx, sy + bhh * 2 - bh + bh * 0.8);
  X.lineTo(sx, sy + bhh * 2); X.lineTo(sx - bw, sy + bhh); X.closePath(); X.fill();
  X.beginPath();
  X.moveTo(sx, sy + bhh * 2 - bh + bh * 0.8); X.lineTo(sx + bw, sy + bhh - bh + bh * 0.8);
  X.lineTo(sx + bw, sy + bhh); X.lineTo(sx, sy + bhh * 2); X.closePath(); X.fill();
  X.strokeStyle = roofType === 'peaked' ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,0.18)';
  X.beginPath();
  X.moveTo(sx - bw, sy + bhh - bh + 1.5); X.lineTo(sx, sy + bhh * 2 - bh + 1.5);
  X.lineTo(sx + bw, sy + bhh - bh + 1.5);
  X.stroke();
  // (no white "ridge highlight" down peaked roofs' front edge — at the
  // small scale every peaked roof is drawn at, it reads as a stray gray
  // line rather than a specular edge)
  X.restore();
}

// A camp's shed (drawBuildingBlock's pyramid roof), as the 3D's: plank walls, rows of shingles across both roof faces;
// thatch (the Dark Age): a straw pyramid, taller, strands down both faces
function drawCampShed(sx,sy,bw,bhh,bh,roofH,wallL,wallR,roofL,roofR,darken,thatch=false,seed=0,tc=null,part=null){   // (part: 'walls' or 'roof' alone, a thatched one's)
  if(thatch){ if(part!=='roof'){ const pl=wallL==='#b89868', len=Math.hypot(bw,bhh); faceBoards((u,v)=>[sx-bw+bw*u,sy+bhh+bhh*u-bh*v],len,bh,wallL,seed+1,darken,pl?BPOST[0]:'#574a3b'); faceBoards((u,v)=>[sx+bw*u,sy+bhh*2-bhh*u-bh*v],len,bh,wallR,seed+2,darken,pl?BPOST[1]:'#483d30'); bink([[sx-bw,sy+bhh-bh],[sx-bw,sy+bhh],[sx,sy+bhh*2],[sx+bw,sy+bhh],[sx+bw,sy+bhh-bh]]); }
    if(part==='walls') return;
    const L=[sx-bw-3,sy+bhh-bh+0.5], C=[sx,sy+bhh*2-bh+2.5], R=[sx+bw+3,sy+bhh-bh+0.5], E=u=>{ const x=Math.abs(u*2-1), k=x<0.24?(x*x/0.48+0.12):x; return bmix(C,u<0.5?L:R,k); };
    thatchSkin([sx,sy-bh-roofH-5],E,seed,tc,darken,{bulge:0.08,courses:3,bands:[[0,0.2,blt(0.1)],[0.5,1,bsh(0.17)]],knot:2.4,wall:[[sx-bw,sy+bhh-bh-3],[sx,sy+bhh*2-bh-3],[sx+bw,sy+bhh-bh-3],[sx+bw,sy+bhh],[sx,sy+bhh*2],[sx-bw,sy+bhh]]}); return; }
  if(thatch){ roofH+=4; roofL=darken?darkenColor(THATCH_2D):THATCH_2D; roofR=darken?darkenColor(THATCH_2D_DARK):THATCH_2D_DARK; }
  drawBuildingBlock(sx,sy,bw,bhh,bh,wallL,wallR,'peaked',roofH,roofL,roofR,darken);
  const apex=[sx,sy-bh-roofH], C=[sx,sy+bhh*2-bh], L=[sx-bw,sy+bhh-bh], R=[sx+bw,sy+bhh-bh], at=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  if(thatch){ const pt=q=>({x:q[0],y:q[1]}); for(const E of [L,R]) drawThatch2D(pt(apex),pt(apex),pt(C),pt(E),seed+(E===L?0:7),null,darken,false,{lit:E===L}); return; }
}

// …and a Dark camp's whole: the shed (sx, sy: its own top corner), going up or done, and its pennant
function darkCampShed(st, sx, sy, bh, roofH, cols, flagY, e, tc, darken){
  const shed = part => drawCampShed(sx, sy, 20, 10, bh, roofH, ...cols, darken, true, e.id, tc, part), at = siteWhen(0, 1);
  if (st) siteWalls(st, (x, z, h) => [sx + (x - z) * HALF_TW, sy + (x + z) * HALF_TH - h], [0, 0, 0.625, 0.625], { H: bh, L: cols[0], Rt: cols[1], cap: shadeHex(cols[0], 1.12), skin: 'wood' }, at, darken, () => shed('walls'));
  sitePiece(st, at, () => { shed(st ? 'roof' : null); drawPennant(sx, flagY, tc, darken); });
}
// Worn dirt clearing a camp's footprint sits on, so an open-sided shelter
// (no walls of its own to ground it) doesn't look like it's floating on
// untouched grass.
function drawCampClearing(sx,sy,bw,bhh,darken=false){
  X.fillStyle = darken ? darkenColor('#8a7252') : '#8a7252';
  X.strokeStyle = 'rgba(0,0,0,0.25)';
  X.lineWidth = 1;
  // The full tile diamond — (sx,sy)/(sx+bw,sy+bhh)/(sx,sy+bhh*2)/(sx-bw,sy+bhh)
  // are exactly the building's footprint tile corners (the same diamonds drawGround
  // uses for terrain), not a smaller inset shape. In iso view the building's
  // base should cover its whole ground tile, not float as a patch within it.
  X.beginPath();
  X.moveTo(sx,sy);X.lineTo(sx+bw,sy+bhh);X.lineTo(sx,sy+bhh*2);X.lineTo(sx-bw,sy+bhh);X.closePath();
  X.fill();X.stroke();
}

// Sortable market parts: tile-space anchors (offsets from e.x/e.y) for the
// per-part draw proxies render.js emits for a complete market, back→front.
// Each anchor is the tile under that prop's screen position in the MARKET
// branch of drawBuilding — keep the two in step. 'ground' (the plaza) is
// implicit and sorts under everything on the footprint.
const MARKET_PART_ANCHORS = {
  // Symmetric layout: one stall on each of the three back/side corner
  // tiles, open wares on the front corner tile. No central banner — the
  // striped canopies alone carry the team read.
  stall_b: [0.5, 0.5],
  stall_l: [0.5, 2.5],
  stall_r: [2.5, 0.5],
  wares:   [2.5, 2.5],
};

// Farm crop grid in field-space (0..1 across the full 2x2 field): rows are
// parallel to the top-right edge, sheaf columns along each row. The whole
// field draws FLAT in the ground layer (see the FARM branch + render.js),
// so this is pure layout, not a depth-sorting contract.
const FARM_CROP_ROWS = [0.14, 0.32, 0.5, 0.68, 0.86];   // (centred on the field: as far in from its front as its back)
// A sheaf of ripe wheat, both views' (render-buildings' field, pov3d's cropGeo): WHEAT_STALKS stalks from one foot, each a
// long grain ear at its top. Art px: x across the screen from the foot (bx at the foot, tx at the top), h up, z into it
// (3D only: the clump's depth), tone 0/1: the ear's gold. Per farm only the seed mod 5 and mod 3 enter (lean, height) —
// pov3d shares a field geometry among farms by that.
const WHEAT_STALKS = 7, WHEAT_EAR = [1.15, 2.4];   // (the ear's half-width and half-length, art px)
// its two golds, stalk by stalk (a stalk's tone): a deep one and a bright one, ear and stalk alike, so the fan reads strand by strand
const WHEAT_GOLD = { stalk: ['#9a7426', '#c4a23e'], ear: ['#cf9322', '#f4d354'] };
function wheatClump(n, fseed){
  const lean = (((n * 13 + fseed) % 5) - 2) * 0.55, H = 7.5 + (((n * 3 + fseed) % 3) - 1) * 0.8, out = [];
  for (let k = 0; k < WHEAT_STALKS; k++) { const c = k - (WHEAT_STALKS - 1) / 2, v = ((n * 7 + k * 5) % 7) / 6;
    out.push({ bx: c * 0.35, tx: c * 1.25 + lean, h: H * (1 - Math.abs(c) * 0.07) * (0.92 + 0.14 * v), z: ((k * 2 + n) % 3 - 1) * 0.9, tone: (k + n) % 2 }); }
  return out;
}
const FARM_CROP_COLS = 6;
// How much of a farm's crop stands, both views': its food left — or, being built, how far along it is, the sheaves
// coming up one by one in the order the harvest takes them (each sheaf n stands while this is past its threshold).
function farmCropShown(e){
  if (window._ghostDraw) return 1;   // (a placement preview: the field it will be)
  // (sown: sheaf k comes up over the build's k-th 1/N and stands from its end — half a step behind the harvest's thresholds)
  if (!e.complete) return e.buildTime ? Math.min(1, (e.buildProgress || 0) / e.buildTime) - 0.5 / (FARM_CROP_ROWS.length * FARM_CROP_COLS) : 0;
  const t = map[e.y] && map[e.y][e.x]; return (t ? t.res : 0) / (e.farmMax || farmFoodFor(e.team) || 300);   // (farmMax: a planted farm's full food — nobody's, so no team's cards to ask)
}
// A field being sown: the sheaf coming up now — its rank in that order ((n·7 + seed) mod N) and how far up, 0–1 — or null
function farmSprout(e){
  if (e.complete) return null;
  const N = FARM_CROP_ROWS.length * FARM_CROP_COLS, f = farmCropShown(e) * N, k = Math.floor(f + 0.5);
  return k < N ? { k, g: f + 0.5 - k } : null;
}
function farmSheafU(ri, i){
  // per-row ±0.02 stagger keeps the planting from reading as a rigid grid
  return (i + 1) / (FARM_CROP_COLS + 1) + ((ri % 2) ? 0.02 : -0.02);
}

// Stone-paved plaza the market sits on — same footprint diamond as
// drawCampClearing. Cartoon-flat: big one-tile slabs (3x3), a couple of
// seeded lighter slabs for variety, no running-bond micro-joints and no
// clip pass (both dissolved into noise zoomed out).
function drawMarketPlaza(sx,sy,bw,bhh,seed,darken=false){
  // pt(a,b): bilinear point in the footprint diamond, a along N→E (tile x),
  // b along N→W (tile y); the diamond is an affine cell so this is exact.
  const pt=(a,b)=>({x:sx+(a-b)*bw, y:sy+(a+b)*bhh});
  X.fillStyle = darken ? darkenColor('#b7b2a6') : '#b7b2a6';
  X.strokeStyle = 'rgba(0,0,0,0.25)';
  X.lineWidth = 1;
  X.beginPath();
  X.moveTo(sx,sy);X.lineTo(sx+bw,sy+bhh);X.lineTo(sx,sy+bhh*2);X.lineTo(sx-bw,sy+bhh);X.closePath();
  X.fill();X.stroke();
  const N=3; // one big slab per tile
  // lighter slabs first, so joints stroke over them
  X.fillStyle='rgba(255,255,255,0.06)';
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    if((i*3+j*5+seed)%4) continue;
    let p0=pt(i/N,j/N),p1=pt((i+1)/N,j/N),p2=pt((i+1)/N,(j+1)/N),p3=pt(i/N,(j+1)/N);
    X.beginPath();X.moveTo(p0.x,p0.y);X.lineTo(p1.x,p1.y);X.lineTo(p2.x,p2.y);X.lineTo(p3.x,p3.y);X.closePath();X.fill();
  }
  // joints: two bold lines each way along the tile seams
  X.strokeStyle='rgba(0,0,0,0.13)';X.lineWidth=1;
  for(let j=1;j<N;j++){
    let a=pt(0,j/N),b=pt(1,j/N);
    X.beginPath();X.moveTo(a.x,a.y);X.lineTo(b.x,b.y);X.stroke();
    let c=pt(j/N,0),d=pt(j/N,1);
    X.beginPath();X.moveTo(c.x,c.y);X.lineTo(d.x,d.y);X.stroke();
  }
  // (No inset seat-shadow band: the offset line read as a drawing mistake,
  // not shading — the outlined slab plus the prop shadows ground it fine.)
}

// Open-sided "camp" shelter: a peaked roof on visible corner posts with no
// wall faces, so the prop pile underneath reads through — distinguishes
// resource camps from solid buildings (TC/Barracks/etc.) in silhouette.
//
// Draws only the roof + pennant — NOT any of the 3 support posts. All posts
// sit at the same ground level as (or in front of) the prop pile placed
// between them, so they must be painted *after* the props or the pile's
// fills (e.g. a log's end-cap) paint over them. Call drawCampPosts() once
// the props are drawn to finish the shelter.
function drawCampShelter(sx,sy,bw,bhh,postH,roofH,postColor,roofL,roofR,teamColor,teamColorDark,darken=false){
  if (darken) { roofL = darkenColor(roofL); roofR = darkenColor(roofR); }
  X.lineJoin='round';

  // Peaked roof sitting atop the posts (same math as drawBuildingBlock's
  // peaked roof, anchored at eave height postH instead of a solid wall's bh)
  let bh=postH;
  X.strokeStyle='#000000';X.lineWidth=1.3;
  X.fillStyle=roofL;X.beginPath();
  X.moveTo(sx,sy-bh-roofH);X.lineTo(sx,sy+bhh*2-bh-roofH);
  X.lineTo(sx,sy+bhh*2-bh);X.lineTo(sx-bw,sy+bhh-bh);X.closePath();X.fill();X.stroke();
  X.fillStyle=roofR;X.beginPath();
  X.moveTo(sx,sy-bh-roofH);X.lineTo(sx,sy+bhh*2-bh-roofH);
  X.lineTo(sx,sy+bhh*2-bh);X.lineTo(sx+bw,sy+bhh-bh);X.closePath();X.fill();X.stroke();

  // Small team-colored pennant at the ridge apex so the camp's owner reads
  // at a glance, same as every other building's team trim/flag.
  let tcc = darken ? darkenColor(teamColor) : teamColor;
  let tccD = darken ? darkenColor(teamColorDark) : teamColorDark;
  let apexX=sx, apexY=sy-bh-roofH;
  X.strokeStyle='#000000';X.lineWidth=1.3;
  X.beginPath();X.moveTo(apexX,apexY);X.lineTo(apexX,apexY-10);X.stroke();
  X.fillStyle=tcc;X.beginPath();
  X.moveTo(apexX,apexY-10);X.lineTo(apexX+9,apexY-7);X.lineTo(apexX,apexY-4);X.closePath();
  X.fill();X.stroke();
  X.fillStyle=tccD;X.beginPath();
  X.moveTo(apexX,apexY-9);X.lineTo(apexX+6,apexY-7);X.lineTo(apexX,apexY-5);X.closePath();
  X.fill();
}

// Draws all 3 of the camp shelter's support posts (left, right, front-center).
// Must be called AFTER any props placed under the canopy, not as part of
// drawCampShelter() — every post shares ground level with (or is nearer the
// camera than) the prop pile between them, so drawing posts first let a
// prop's fill (e.g. a log's end-cap) paint right over a post.
function drawCampPosts(sx,sy,bw,bhh,postH,postColor,darken=false){
  let pc = darken ? darkenColor(postColor) : postColor;
  X.lineJoin='round';
  [[sx-bw,sy+bhh],[sx+bw,sy+bhh],[sx,sy+bhh*2]].forEach(([gx,gy])=>{
    X.strokeStyle=pc;X.lineWidth=4;
    X.beginPath();X.moveTo(gx,gy);X.lineTo(gx,gy-postH);X.stroke();
    X.strokeStyle='#000000';X.lineWidth=1;
    X.beginPath();X.moveTo(gx,gy);X.lineTo(gx,gy-postH);X.stroke();
  });
}

// Draws a skewed wooden door sits flat against the Left Wall
function drawDoorLeft(sx,sy,bw,bhh,color,darken=false){
  let c = darken ? darkenColor(color) : color;
  X.fillStyle=c;X.beginPath();
  X.moveTo(sx-bw*0.625,sy+bhh*1.375);X.lineTo(sx-bw*0.375,sy+bhh*1.625);
  X.lineTo(sx-bw*0.375,sy+bhh*1.625-8);X.lineTo(sx-bw*0.625,sy+bhh*1.375-8);X.closePath();
  X.fill();
  X.strokeStyle='#000000';X.lineWidth=1;X.stroke();
}

// Post-and-rail fence for the barracks yard: round-capped posts plus two
// rails strung along each polyline (drawn in two passes so props can
// stand in front of the back edge but behind the front edges).
function drawBarracksFence(posts, railPaths, darken, k = 1, st = null){ return gFence(posts, railPaths, [3.4 * k, 7 * k], 9.6 * k, 1.15 * k, k, darken, false, st);
}

// The Dark barracks' stockade: sharpened stakes (back to front), one lashing rail across them.
function drawBarracksStakes(pts, railPaths, h, railH, darken, k = 1, st = null){ return gFence(pts, railPaths, [railH], h, 1.35 * k, k, darken, true, st);
}


// Draws a flagpole and team-colored waving flag on top of a keep
function drawWavingFlag(sx,sy,bh,color,colorDark,poleLen=22){
  // Pole base sits at sy-bh-2; poleLen lets tall buildings (TC) plant the
  // base on an actual surface and still fly the flag clear of the roofline.
  let top=sy-bh-2-poleLen;
  X.strokeStyle='#000000';X.lineWidth=1.5;
  X.beginPath();X.moveTo(sx,sy-bh-2);X.lineTo(sx,top);X.stroke(); // pole
  X.fillStyle='#000000';X.beginPath();X.arc(sx,top-1.5,1.6,0,Math.PI*2);X.fill(); // finial
  // Cloth: sampled ribbon flying left off the pole. A wave travels along
  // the fabric (phase advances with distance from the hoist); amplitude is
  // zero at the pole (it's pinned there) and grows toward the free end,
  // plus a slight quadratic sag. Two superposed sines keep the motion from
  // looking metronomic.
  const L=17, H=8.5, N=8;
  let t=animTick*0.13;
  let lift=(u)=>Math.sin(t-u*4.2)*3.0*u + Math.sin(t*0.63-u*7.0)*0.9*u + 2.4*u*u;
  let pts=[];
  for(let i=0;i<=N;i++){
    let u=i/N;
    pts.push({x:sx-L*u, y:top+1+lift(u), u});
  }
  X.fillStyle=color;X.lineWidth=1.3;X.lineJoin='round';
  X.beginPath();
  X.moveTo(pts[0].x,pts[0].y);
  for(let p of pts)X.lineTo(p.x,p.y);
  for(let i=N;i>=0;i--)X.lineTo(pts[i].x,pts[i].y+H);
  X.closePath();X.fill();
  // Fold shading: segments where the cloth surface tips away from the
  // upper-left light (top edge descending toward the pole) read darker.
  X.fillStyle=colorDark;
  for(let i=0;i<N;i++){
    if(pts[i+1].y-pts[i].y>0.6){
      X.beginPath();
      X.moveTo(pts[i].x,pts[i].y+0.65);X.lineTo(pts[i+1].x,pts[i+1].y+0.65);
      X.lineTo(pts[i+1].x,pts[i+1].y+H-0.65);X.lineTo(pts[i].x,pts[i].y+H-0.65);
      X.closePath();X.fill();
    }
  }
  // outline over the shading so the silhouette stays crisp
  X.strokeStyle='#000000';
  X.beginPath();
  X.moveTo(pts[0].x,pts[0].y);
  for(let p of pts)X.lineTo(p.x,p.y);
  for(let i=N;i>=0;i--)X.lineTo(pts[i].x,pts[i].y+H);
  X.closePath();X.stroke();
}

// Timber building under a gable roof: the ridge runs back-left to
// front-right, showing one roof slope to the camera and a triangular
// gable end above the front-right wall. Overhangs are pure translations
// along the ridge / down-slope directions so all edges stay iso-parallel.
// Returns key anchor points so callers can place props.
// One open-sided tent-annex roof for the TC courtyard: two identical
// quad faces meeting at an apex line (left face toward ax-48, right toward
// ax+48). The TC draws this twice, at the left and right quadrant.
// Open-sided canvas awning over one courtyard quadrant (the TC sprite's): striped fabric leaning from the keep wall (high)
// down to the outer posts (low). side: -1 = left quadrant, +1 = right quadrant. TC_CANVAS (both views): stripes, the
// sag between keep and eave, the fold across each stripe, the drape between the corner posts (art px), the tan lit and
// shaded.
// thick: the 3D cloth's thickness (art px), its edge showing along the open sides, the posts ending inside it (the 2D's a sheet).
// wind: how far the cloth lifts and settles in the wind (art px; still where it's tied: the keep, a peak, each post),
// windRate its pace on the flags' clock (animTick).
const TC_CANVAS = { n: 6, sag: 4, fold: 1.6, drape: 6, wind: 0.8, windRate: 0.035, thick: 2.5, tan: '#e3c991', tanD: '#c9ad73' };
function drawTCAnnexRoof(sx, sy, side, tc, tcD, darken, { hK = 28, hO = 18, soft = 1, out = [0, 0] } = {}){   // hK, hO: its height at the keep edge / outer eave; soft: its sag and drape ×; out: its keep edge moved out (px)
  let s = side;
  // ground corners of the quadrant diamond
  let K1 = { x: sx + 48*s + out[0], y: sy + 24 + out[1] }; // keep side corner
  let K2 = { x: sx + out[0],        y: sy + 48 + out[1] }; // keep front corner
  let O1 = { x: sx + 96*s, y: sy + 48 }; // outer side corner
  let O2 = { x: sx + 48*s, y: sy + 72 }; // outer front corner
  let up = (p, h) => ({ x: p.x, y: p.y - h });
  let K1r = up(K1,hK), K2r = up(K2,hK), O1r = up(O1,hO), O2r = up(O2,hO);
  // the canvas at (u across, 0..1; t down the slope, 0..1): sagging between keep and eave, each stripe's middle sunk
  // between its seams (the 3D's canvasAwning); stripes team and tan by turns, lit by its side
  const C = TC_CANVAS, n = C.n, lit = s < 0, dk = c => darken ? darkenColor(c) : c, L = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  const cols = [dk(lit ? tc : tcD), dk(lit ? C.tan : C.tanD)];
  const at = (u, t) => { const p = L(L(K1r, K2r, u), L(O1r, O2r, u), t), c = (u * n) % 1; return { x: p.x, y: p.y + C.sag * soft * 4 * t * (1 - t) + C.fold * t * (2 - t) * Math.sin(Math.PI * c) + C.drape * soft * 4 * u * (1 - u) * t * t - clothWind(u, t, s + sx * 0.01) }; };   // (straight along its batten at the keep, the folds deepening to the eave)
  const M = 8, run = (u, t0, t1) => { for (let j = 0; j <= M; j++) { const q = at(u, t0 + (t1 - t0) * j / M); X.lineTo(q.x, q.y); } };
  X.lineJoin = 'round';
  for (let i = 0; i < n; i++) for (let h = 0; h < 2; h++) {
    // each half-stripe; the half turned from the light a shade darker
    const u0 = (i + h / 2) / n, u1 = (i + (h + 1) / 2) / n;
    X.fillStyle = cols[i % 2]; X.beginPath(); const p0 = at(u0, 0); X.moveTo(p0.x, p0.y); run(u0, 0, 1); run(u1, 1, 0); X.closePath(); X.fill();
    if (h === (lit ? 1 : 0)) { X.fillStyle = 'rgba(0,0,0,0.1)'; X.fill(); }
  }
  // the beam's shade across the cloth: its lower edge the cloth's own sag, not its folds (scallops read as blots)
  { const m = n * 8, T = 0.14, flat = u => { const p = L(L(K1r, K2r, u), L(O1r, O2r, u), T); return { x: p.x, y: p.y + C.sag * soft * 4 * T * (1 - T) + C.fold * 0.6 * T * (2 - T) + C.drape * soft * 4 * u * (1 - u) * T * T - clothWind(u, T, s + sx * 0.01) }; };
    X.fillStyle = bsh(0.26); X.beginPath();
    for (let j = 0; j <= m; j++) { const q = at(j / m, 0); j ? X.lineTo(q.x, q.y) : X.moveTo(q.x, q.y); } for (let j = m; j >= 0; j--) { const q = flat(j / m); X.lineTo(q.x, q.y); } X.closePath(); X.fill(); }
  X.strokeStyle = '#000'; X.lineWidth = 1.3; X.beginPath();
  for (let j = 0; j <= 12; j++) { const q = at(j / 12, 0); j ? X.lineTo(q.x, q.y) : X.moveTo(q.x, q.y); }
  for (let j = 0; j <= M; j++) { const q = at(0, j / M); X.lineTo(q.x, q.y); }
  for (let j = 0; j <= n * 8; j++) { const q = at(j / (n * 8), 1); X.lineTo(q.x, q.y); }   // (the eave as the cloth hangs: its folds)
  for (let j = M; j >= 0; j--) { const q = at(1, j / M); X.lineTo(q.x, q.y); }
  X.stroke();
}

// The Market's stall tents (both views; the TC's canvas, TC_CANVAS's stripes): n stripes a face, the peak's rise, the
// sag, fold and drape (art px), the 3D cloth's thickness.
// The wind on a canvas at (u across 0..1, t down from its tied edge 0..1), art px: one slow, gentle swell across it,
// nothing where it's tied (t 0, and each post at u 0 and 1), most at the eave between the posts. ph: this cloth's own
// phase, so neighbours don't move as one. Viewer-only (animTick).
function clothWind(u, t, ph){ const C = TC_CANVAS, a = animTick * C.windRate + ph; return C.wind * t * t * Math.sin(Math.PI * u) * Math.sin(a - 1.2 * u); }
const MARKET_TENT = { n: 3, rise: 9, sag: 1.5, fold: 1, drape: 3, thick: 2 };
// ---- A building going up in 2D (the 3D's siteDrive): its walls rise inside a scaffold over the first SITE_WALLS of the
// work; its pieces (a roof, a chimney) come down onto them and its objects fall into place, each at its own point of it.
const SITE_2D = new Set(['HOUSE', 'LCAMP', 'MCAMP', 'MILL', 'DOCK', 'BARRACKS', 'MARKET', 'TC', 'CASTLE', 'TOWER', 'PTOWER', 'MONASTERY']);   // (the rest fade in)
const SITE_WALLS = 0.85, SITE_DROP_MS = 260, SITE_FALL_MS = 320, SITE_GROW_MS = 450, SITE_HPX = HALF_TW * Math.sqrt(1.5), SITE_DROP = 0.22 * SITE_HPX, SITE_FALL = 0.55 * SITE_HPX, SITE_TH = 0.09;   // (SITE_HPX: a tile's height in the 2D's px, as TREE_HPX)
const _sites2D = new WeakMap();
// The shade a roof throws on the walls under it: none on a site's walls until it's on (bareWalls)
let _bare = false;
const eaveShade = k => _bare ? 'rgba(0,0,0,0)' : bsh(k);
function bareWalls(bare, draw){ const was = _bare; _bare = bare; draw(); _bare = was; }
const flagStands = st => !st || !!(st.ruin && st.ruin.left > 0.6);
const siteWhen = (i, n) => SITE_WALLS + 0.12 * (i + 1) / n;
// A site opens as bare ground with its scaffold's corner poles in; the rest of the bottom ones go in by SITE_POSTS, then
// its walls start (both views), back in step with the work by SITE_EVEN. → 0..1 of the walls at p of the work
const SITE_POSTS = 0.06, SITE_EVEN = 0.2, SITE_OPEN = 1e-6;   // (SITE_OPEN: when a post there from the first is due — never 0, which is no time at all)
const siteRise = p => p >= SITE_EVEN ? Math.min(1, p / SITE_WALLS) : Math.max(0, p - SITE_POSTS) / (SITE_EVEN - SITE_POSTS) * SITE_EVEN / SITE_WALLS;
// (a Dock with only its piles in: nothing on it yet to cast a shade)
const dockDeckAt = () => DOCK_LAY.y / (DOCK_LAY.y + DOCK_LAY.wallH + DOCK_LAY.rise) * SITE_WALLS;
// (only its poles in yet: its plot marked, buildingShadowPolys)
const siteBare = e => e.complete === false && SITE_2D.has(e.btype) && (e.buildProgress || 0) / (e.buildTime || 1) <= SITE_POSTS;
const dockBare = e => e.btype === 'DOCK' && e.complete === false && (e.buildProgress || 0) / (e.buildTime || 1) < dockDeckAt();
// A site's scaffold, one shape for both views, in tiles: poles round the walls (x0, z0)–(x1, z1), H high, one board all round at
// each working height, a guard rail on the far sides (a near one crossed the walls) → its stages, bottom up, each { y: the
// wall height that calls for it, parts, post: a pole (it grows; the rest drops on) }. A part is a pole { a, b, r } or a board all round { o: its outer edge, i: its inner, y0, y1 }; far: on a
// side away from the 2D view; col: its SCAFFOLD colour.
const SCAFFOLD = { out: 0.15, gap: 0.02, rail: 0.24, pole: '#a9753f', deck: '#d2a463' };
// (struck to height h: how far a stage's board or rail sinks with it, null once it lies on the one below; a pole's share left)
const struckStage = (q, h) => h <= q.lo + 1e-4 ? null : { dy: Math.min(0, h - q.deck), k: q.post ? (Math.min(q.deck, h) - q.deck + q.parts[0].b[1] - q.parts[0].a[1]) / (q.parts[0].b[1] - q.parts[0].a[1]) : 1 };
function scaffoldShape(x0, z0, x1, z1, H){
  const small = Math.max(0.72, Math.min(1, x1 - x0, z1 - z0)), { gap, rail } = SCAFFOLD, o = SCAFFOLD.out * small, n = Math.max(1, Math.round(H / 0.55) - 1), s = H / (n + 1), X0 = x0 - o, Z0 = z0 - o, X1 = x1 + o, Z1 = z1 + o, R = 0.026 * small, stages = [];
  const along = (a, b) => { const k = Math.max(1, Math.round((b - a) / 1.3)); return Array.from({ length: k + 1 }, (_, i) => a + (b - a) * i / k); }, xs = along(X0, X1), zs = along(Z0, Z1);
  const posts = [...xs.flatMap(x => [[x, Z0, true], [x, Z1, false]]), ...zs.slice(1, -1).flatMap(z => [[X0, z, true], [X1, z, false]])];
  const mx = (X0 + X1) / 2, mz = (Z0 + Z1) / 2, turn = ([x, z]) => (Math.atan2(z - mz, x - mx) + Math.PI * 2.75) % (Math.PI * 2);   // (round it from the back corner)
  posts.sort((a, b) => turn(a) - turn(b));
  for (let i = 1; i <= n; i++) { const y0 = (i - 1) * s, y = i * s, stage = (k, q, post = false, at) => stages.push({ y: y0 + s * k, parts: [q], post, deck: y, lo: y0, at });   // (pole by pole, the board on them, its rails)
    posts.forEach(([x, z, far], j) => { const top = far || x === X0 ? rail : 0.03;   // (up past the deck only where the rail needs it)
      stage(0.4 * j / posts.length, { a: [x, i > 1 ? y0 + top : 0, z], b: [x, y + top, z], r: R, far, col: 'pole' }, true, i > 1 ? null : (x === X0 || x === X1) && (z === Z0 || z === Z1) ? 0 : SITE_POSTS * j / posts.length); });   // (at: a bottom one's point of the work)
    stage(0.5, { o: [X0, Z0, X1, Z1], i: [x0 - gap, z0 - gap, x1 + gap, z1 + gap], y0: y - 0.035, y1: y });
    [[X1, Z0], [X0, Z1]].forEach(([x, z], j) => stage(0.6 + 0.06 * j, { a: [X0, y + rail * 0.72, Z0], b: [x, y + rail * 0.72, z], r: R * 0.7, far: true, col: 'pole' })); }
  return { stages, posts };
}
const _scaffolds = new Map();   // (kept by the walls' size, H in tiles)
function scaffoldOf([x0, z0, x1, z1], H){ const k = [x0, z0, x1, z1, H].map(v => v.toFixed(3)).join(); let v = _scaffolds.get(k); if (!v) _scaffolds.set(k, v = scaffoldShape(x0, z0, x1, z1, H)); return v; }
// ---- A damaged building in 2D (the 3D's buildingDamage): construction run backward. From RUIN_FROM of its health its
// pieces (a roof, a cap, awnings) crumble, gone at RUIN_WALLS; then its walls break down to a jagged top; destroyed, the
// last of it comes down (falls2D). Viewer-only: it reads hp, nothing more.
const RUIN_FROM = 0.95, RUIN_WALLS = 0.55, RUIN_RATE = 0.5, RUIN_FALL = 1.4;   // (rates: shares of its health a second)
const isHurt2D = e => !!(e.complete && !window._ghostDraw && SITE_2D.has(e.btype) && e.maxHp && (e.fell || e.hp < e.maxHp * RUIN_FROM));
const _ruins2D = new WeakMap(), falls2D = [];
function ruinStage(e){
  const now = artNow(), target = e.fell ? 0 : e.hp / e.maxHp; let S = _ruins2D.get(e);
  if (!S) { S = { shown: target, last: target, t: now, bakes: new Map() }; if (!window._maskDraw) _ruins2D.set(e, S); }
  if (!window._maskDraw) { const d = Math.max(0, Math.min(200, now - S.t)) / 1000 * (e.fell ? RUIN_FALL : RUIN_RATE); S.t = now;
    S.shown = target < S.shown ? Math.max(target, S.shown - d) : Math.min(target, S.shown + d);
    if (S.shown > S.last) S.last = S.shown;
    else if (S.shown < S.last - 0.04) { S.last = S.shown; if (buildingFogLevel(e) === 2) for (const c of ['#b8a27a', '#8d8172']) spawnParticles(e.x - 0.5 + cosmeticRandom() * e.w, e.y - 0.5 + cosmeticRandom() * e.h, c, 2, 0.025, 2); } }
  const left = Math.max(0, Math.min(1, (S.shown - RUIN_WALLS) / (RUIN_FROM - RUIN_WALLS))), rise = Math.min(1, S.shown / RUIN_WALLS);   // (left: the share of its pieces still up)
  return { p: left >= 1 ? 1 : SITE_WALLS, rise, up: () => 0, struck: () => true, bare: () => left < 1, ruin: { e, S, left }, jag: rise < 1 ? { k: rise, seed: (e.id | 0) % 997 } : null };
}
// smooth noise 0..1 over the plane
function ruinNoise(x, y, seed){ const ix = Math.floor(x), iy = Math.floor(y), s = t => t * t * (3 - 2 * t), u = s(x - ix), v = s(y - iy), h = (i, j) => tileHash(ix + i + 500, iy + j + 500, seed); return (h(0, 0) * (1 - u) + h(1, 0) * u) * (1 - v) + (h(0, 1) * (1 - u) + h(1, 1) * u) * v; }
// A piece crumbling: drawn, then holes eaten out of it, spreading till nothing's left, their edges inked. Baked a step at a time.
function crumblePiece({ e, S, left }, when, draw){
  const step = Math.ceil(left * 14); if (!step) return;
  if (window._maskDraw) { if (left > 0.5) draw(); return; }
  const w = e.w, h = e.h, c = groundToScreen(e.x + w / 2, e.y + h / 2), ax = Math.round(c.sx), ay = Math.round(c.sy), hw = (w + h) / 2 * HALF_TW + 24, up = (w + h) / 2 * HALF_TH + 110, dn = (w + h) / 2 * HALF_TH + 24, keep = step / 14;
  let owner = S.bakes.get(when); if (!owner) S.bakes.set(when, owner = {});
  drawBaked(owner, step + '|' + (teamAge && isPlayerTeam(e.team) ? teamAge[e.team] : 0) + '|' + e.team + '|' + buildingFogLevel(e), ax, ay, -hw, -up, hw * 2, up + dn, () => {
    X.save(); X.translate(hw - ax, up - ay); draw(); X.restore();
    const C = 7, sd = (e.id | 0) % 991 + Math.round(when * 100); X.save(); X.lineJoin = 'round'; X.beginPath();
    for (let y = 0, j = 0; y < up + dn + C; y += C, j++) for (let x = 0, i = 0; x < hw * 2 + C; x += C, i++) {
      const n = 1 / (1 + Math.exp(9 * (0.5 - ruinNoise(x / 34, y / 26, sd)))), q = 1 - keep - n * 0.93; if (q <= 0) continue;
      const R = C * (0.55 + 0.6 * Math.min(1, q * 7)), cx = x + (tileHash(i, j, sd) - 0.5) * 4, cy = y + (tileHash(i, j, sd + 1) - 0.5) * 4;
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3, d = R * (0.8 + 0.45 * tileHash(i * 6 + k, j, sd + 2)); k ? X.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d) : X.moveTo(cx + d, cy); } X.closePath(); }
    // (the edge: ink on what's left, a stroke's width out from the holes, then the holes cut)
    X.globalCompositeOperation = 'source-atop'; X.strokeStyle = '#000'; X.lineWidth = 2.6; X.stroke();
    X.globalCompositeOperation = 'destination-out'; X.fillStyle = '#000'; X.fill(); X.restore(); });
}
// A damaged wall piece or gate (no roof to lose): the art let down into its own foot, a ragged top all along, the share v
// of it left. draw(ox, oy): it, its anchor there; H(x): how tall it stands x px off the anchor; col: its place along the
// run, so neighbours' tops meet.
const isHurtWall = e => !!(e.complete && !window._ghostDraw && (isWallBtype(e.btype) || isGateBtype(e.btype)) && e.maxHp && (e.fell || e.hp < e.maxHp * RUIN_FROM));
const wallLeft = e => { ruinStage(e); return Math.ceil(Math.max(0, _ruins2D.get(e) ? _ruins2D.get(e).shown : e.hp / e.maxHp) / RUIN_FROM * 12) / 12; };
function sinkArt(w, h, ax, ay, v, H, col, seed, draw){
  const sc = X.getTransform().a, mk = () => { const c = document.createElement('canvas'); c.width = Math.ceil(w * sc); c.height = Math.ceil(h * sc); const x = c.getContext('2d', { willReadFrequently: true }); x.scale(sc, sc); return x; };
  const whole = mk(), low = mk(), foot = mk(), loose = mk(), sv = X; X = whole; try { draw(ax, ay); } finally { X = sv; }
  const cw = whole.canvas.width, ch = whole.canvas.height, px = whole.getImageData(0, 0, cw, ch).data, S = 1.5, put = (x, c, dy = 0) => x.drawImage(c.canvas, 0, dy, w, h);
  const cols = [];
  for (let x = 0; x < w; x += S) { const T = H(x - ax), k = Math.min(T - 1, (1 - v) * T * 0.8 + Math.min(4.5, (1 - v) * 14) * (0.65 * ruinNoise((x + col) / 13, 3, seed) + 0.35 * ruinNoise((x + col) / 4, 9, seed)));
    const sx = Math.round(x * sc), sw = Math.max(1, Math.round((x + S) * sc) - sx), mx = Math.min(cw - 1, sx + (sw >> 1)); let n = 0, bot = 0; for (let y = 0; y < ch; y++) if (px[(y * cw + mx) * 4 + 3] > 128) { n++; bot = y + 1; }
    cols.push({ sx, sw, k: k * sc, bot, full: n >= T * 0.9 * sc }); }
  // (a column not its full height: past the piece's end — cut at the ground line run on from the nearest whole ones)
  const F = cols.map((c, i) => i).filter(i => cols[i].full);
  cols.forEach((c, i) => { if (c.full || !F.length) { low.drawImage(whole.canvas, c.sx, 0, c.sw, ch, c.sx / sc, c.k / sc, c.sw / sc, h); return; }
    const a = F.reduce((p, q) => Math.abs(q - i) < Math.abs(p - i) ? q : p), d = Math.sign(a - i), b = a + 4 * d, m = cols[b] && cols[b].full ? (cols[a].bot - cols[b].bot) / 4 : 0;
    const rows = Math.min(ch, Math.floor(cols[a].bot + m * Math.abs(a - i) - c.k)); if (rows > 0) loose.drawImage(whole.canvas, c.sx, 0, c.sw, rows, c.sx / sc, c.k / sc, c.sw / sc, rows / sc); });
  low.globalCompositeOperation = 'destination-in'; put(low, whole);
  put(foot, whole); foot.globalCompositeOperation = 'destination-out'; put(foot, whole, -1.3);   // (its foot's own line)
  low.globalCompositeOperation = 'source-atop'; put(low, foot); put(X, loose); put(X, low);
}
// Destroyed (logic.js calls onBuildingFell): one seen falling comes down from where it stood — a stand-in the renderer
// draws till it's gone
function buildingFell2D(e){
  if (!(SITE_2D.has(e.btype) || isWallBtype(e.btype) || isGateBtype(e.btype)) || buildingFogLevel(e) !== 2) return;
  const c = { ...e, fell: true, hp: 0, garrison: [], queue: [], research: null }, S = _ruins2D.get(e) || { shown: RUIN_FROM, last: RUIN_FROM, bakes: new Map() };
  S.t = artNow(); _ruins2D.set(c, S); falls2D.push(c);
}
window.onBuildingFell = buildingFell2D;
const fallsStanding = () => { for (let i = falls2D.length - 1; i >= 0; i--) { const S = _ruins2D.get(falls2D[i]); if (S.shown <= 0 || artNow() - S.t > 3000 || artNow() < S.t - 1000) falls2D.splice(i, 1); } return falls2D; };
// Where a site stands → { p: 0..1 of the work, rise: 0..1 of its walls, up(when, fall): px a piece due at that point still
// hangs (null: not there yet; fall 'grow': the share of a post still in the ground) }, or null for a building to draw whole. What's there when a site is first seen just stands.
function siteStage(e){
  if (isHurt2D(e)) return ruinStage(e);
  if (e.complete || window._ghostDraw || !SITE_2D.has(e.btype)) return null;
  const p = Math.max(0, Math.min(1, (e.buildProgress || 0) / (e.buildTime || 1))), now = artNow(), mask = window._maskDraw;
  let S = _sites2D.get(e); const fresh = !S; if (fresh) { S = { at: new Map(), n: 0 }; if (!mask) _sites2D.set(e, S); }
  const up = (when, fall = false, on = p >= when - 1e-6, key = when) => {
    if (!on) { if (!mask && S.at.delete(key) && key === when) S.n--; return null; }
    if (mask) return 0;
    if (!S.at.has(key)) { S.at.set(key, fresh ? -Infinity : now); if (key === when) S.n++; }
    const k = Math.min(1, Math.max(0, (now - S.at.get(key)) / (fall === 'grow' ? SITE_GROW_MS : fall ? SITE_FALL_MS : SITE_DROP_MS))); return fall === 'grow' ? (1 - k) * (1 - k) : fall ? (1 - k * k) * SITE_FALL : (1 - k) * (1 - k) * SITE_DROP; };
  // (dust as the scaffold comes down, at the first of the pieces crowning the walls)
  const struck = when => { if (p < when) return false; if (!S.struck && !mask) { S.struck = true; if (!fresh && buildingFogLevel(e) === 2) for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) spawnParticles(e.x - 0.5 + x * e.w, e.y - 0.5 + y * e.h, '#b8a27a', 2, 0.02, 1.5); } return true; };
  // (bare: the roof due then isn't down on its walls yet: they have no shade of it)
  return { p, up, struck, bare: when => up(when) !== 0, rise: siteRise(p) };
}
// (its outline's cache key: the walls' height in steps, how many pieces are on — not the scaffold's: it has no part in it)
const siteKey = e => { if (isHurt2D(e)) { const S = _ruins2D.get(e); return '|r' + Math.round((S ? S.shown : e.hp / e.maxHp) * 16); } if (e.complete || !SITE_2D.has(e.btype)) return ''; const S = _sites2D.get(e); return '|' + Math.ceil(siteRise((e.buildProgress || 0) / (e.buildTime || 1)) * 12) + ',' + (S ? S.n : ''); };
// When a post goes in, both views: the Town Center's awnings' (x, z: tiles from its corner), a Market stall's (stall 0..2,
// corner 0..3), a Dock's pile (u, v: its frame)
const tcPostWhen = (x, z) => 0.08 + (x < z ? 0.08 : 0) + (Math.min(x, z) > 1 ? 0.04 : 0), marketPostWhen = (stall, corner) => corner ? 0.06 + 0.03 * (stall * 4 + corner) : SITE_OPEN, dockPileWhen = (u, v) => (v < 0.1 || v > 2.85) && (u < 0.3 || u > 1.7) ? SITE_OPEN : 0.035 * v + 0.008 * u;   // (a Dock's four corners from the first)
// The shaft house's two parts, both views: the house, its posts then its roof; the winding tower, whole, on top
const SHAFT_WHEN = { post: () => SITE_OPEN, roof: 0.5, tower: 0.8 };
// A piece (or, fall: an object) of a building, due at `when` of the work: drawn in place on a finished one (st null)
function sitePiece(st, when, draw, fall = false){ if (st && st.ruin) { if (fall || st.ruin.left >= 1) draw(); else crumblePiece(st.ruin, when, draw); return; } const up = st ? st.up(when, fall) : 0; if (up == null) return; if (!up) { draw(); return; } X.save(); X.translate(0, -up); bareWalls(true, draw); X.restore(); }   // (no shade on the walls till it's down)
// …a post, h px tall, growing out of the ground at screen height foot
function sitePost(st, when, foot, h, draw){ const left = st ? st.ruin ? 1 - st.rise : st.up(when, 'grow') : 0; if (left == null) return; if (!left) { draw(); return; } X.save(); X.beginPath(); X.rect(-1e5, -1e5, 2e5, 1e5 + foot); X.clip(); X.translate(0, left * h); draw(); X.restore(); }
const siteInk = (pts, w = 1.2) => { if (!shapeOnly()) bink(pts, w); };
const siteSoft = pts => { if (shapeOnly()) return; X.save(); X.strokeStyle = 'rgba(38,22,20,0.55)'; X.lineWidth = 0.8; X.lineJoin = 'round'; X.beginPath(); pts.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.stroke(); X.restore(); };
// The scaffold round a site's walls: P(x, z, h px) → screen; box: the walls, tiles; H: their height, px; till: the point of
// the work it comes down at. → draw(far): its far sides (before the walls), its near ones (after them).
function siteScaffold(st, P, box, H, till, darken, hp = SITE_HPX){
  const strike = Array.isArray(till) ? till : null, left = strike ? H / hp * Math.min(1, (strike[1] - st.p) / (strike[1] - strike[0])) : 1e3; if (st.struck(strike ? strike[1] : till) || window._maskDraw) return () => {};
  const dk = c => darken ? darkenColor(c) : c, y = H * st.rise, scaf = scaffoldOf(box, H / hp).stages.map((q, i) => ({ ...q, up: st.up(0, q.post ? 'grow' : false, q.at != null ? st.p >= q.at : y / hp >= q.y, 's' + i) })).filter(q => q.up != null).flatMap(q => { const z = left < H / hp ? struckStage(q, left) : { dy: 0, k: 1 }; return z ? [{ ...q, up: q.post ? q.up : q.up + z.dy * hp, cut: Math.max(0, z.k) }] : []; });
  return far => {   // (its poles stand outside its decks: behind them all on a far side, before them all on a near one)
    const mine = scaf.map(({ parts, up, post, cut }) => ({ up: post ? 0 : up, tall: post ? Math.min(cut, 1 - up) : 1, parts: parts.filter(q => q.far === far) })), decks = scaf.flatMap(({ parts, up }) => parts.filter(q => q.o).map(deck => ({ deck, up })));
    // (the board: its two far sides or its two near ones, their ends left uninked where they meet the others)
    const boards = () => { for (const { deck, up } of decks) { const h1 = deck.y1 * hp + up, h0 = deck.y0 * hp + up, L = ([a, b, c, d], h) => (far ? [[c, b], [a, b], [a, d]] : [[c, b], [c, d], [a, d]]).map(([x, z]) => P(x, z, h));
      const O = L(deck.o, h1), I = L(deck.i, h1), F = far ? I : O, G = L(far ? deck.i : deck.o, h0);   // (F, G: the edge that shows its thickness)
      bpoly(F.concat(G.reverse()), dk('#8a6236')); G.reverse(); bpoly(O.concat(I.reverse()), dk(SCAFFOLD.deck)); I.reverse(); siteInk(far ? O : I, 1); siteInk(far ? I : [O[0], G[0], G[1], G[2], O[2]], 1); siteInk(far ? G : O, far ? 1 : 0.7); } };
    const poles = () => { X.save(); X.lineCap = 'round'; for (const pass of [0, 1]) for (const { parts, up, tall } of mine) for (const q of parts) if (q.a) { const w = 2 * q.r * hp; X.strokeStyle = pass ? dk(SCAFFOLD[q.col]) : '#000'; X.lineWidth = Math.max(0.9, w) + (pass ? 0 : 1.2); X.beginPath(); X.moveTo(...P(q.a[0], q.a[2], q.a[1] * hp + up)); X.lineTo(...P(q.b[0], q.b[2], (q.a[1] + (q.b[1] - q.a[1]) * tall) * hp + up)); X.stroke(); } X.restore(); };
    if (far) { poles(); boards(); } else { boards(); poles(); } };
}
// Four walls built up to y px, open at the top (no roof, so no shade inside): the far walls' inner faces, the wall tops,
// the near walls (art(): the finished ones, cut at the build line). box: tiles; H: their height, R: the gable's over it (0: none),
// end: the face the gable shows on ('x1' the right, 'z1' the left); L, Rt: the left and right faces' colours; cap: a wall top's.
// skin: what the inner faces show ('wood', 'stone' or art(P, W px, H px); none: plain plaster); th: the walls' thickness, tiles; wins: openings through the far walls,
// [u0, u1, v0, v1] of a face.
function siteShell(P, [x0, z0, x1, z1], y, { H, R = 0, end = 'x1', L, Rt, cap, skin, wins = [], bare, th = SITE_TH, jag = null }, darken, art){
  const dk = c => darken ? darkenColor(c) : c, ex = end === 'x1', G = ex ? (a, b, h) => P(x0 + (x1 - x0) * a, z0 + (z1 - z0) * b, h) : (a, b, h) => P(x0 + (x1 - x0) * b, z0 + (z1 - z0) * a, h);   // (a: along the ridge, toward the end shown; b: across it)
  const la = ex ? x1 - x0 : z1 - z0, lb = ex ? z1 - z0 : x1 - x0, A = th / la, B = th / lb, long = ex ? L : Rt, gab = ex ? Rt : L; y = Math.max(1.6, y);
  const low = Math.min(y, H), top = b => R ? Math.min(y, H + R * (1 - Math.abs(2 * b - 1))) : low;       // (a gable end's height across it)
  const c = R ? Math.max(0, Math.min(0.5, 0.5 * (y - H) / R)) : 0, turned = c > 0 && (() => { const o = G(0, 0, H), u = G(1, 0, H), v = G(0, 0.5, H + R); return ((u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0])) * (ex ? 1 : -1) < 0; })();   // (c: where a gable's slope stops; turned: its far slope's top faces away from the view)
  const bs = (b0, b1) => [b0, ...(c < 0.5 ? [c, 1 - c] : [c]).filter(b => b > b0 + 1e-6 && b < b1 - 1e-6), b1];   // (the bends between b0 and b1)
  if (shapeOnly()) bpoly([G(0, 0, 0), G(1, 0, 0), G(1, 1, 0), G(0, 1, 0)], '#000');
  // the far walls: inside, and their tops
  const tops = (a0, a1) => { const q = bs(0, 1); for (let i = q.length - 2; i >= 0; i--) if (!turned || q[i + 1] > c + 1e-6) bpoly([G(a0, q[i], top(q[i])), G(a1, q[i], top(q[i])), G(a1, q[i + 1], top(q[i + 1])), G(a0, q[i + 1], top(q[i + 1]))], dk(cap)); };
  // (d: the wall's thickness on screen, from its inner face out: an opening shows its sill and one side, and through the rest)
  const inner = (q, F, len, col, d, rise = 0) => { if (shapeOnly()) { bpoly(q, '#000'); return; }
    X.save(); bpath(q); X.clip(); const holes = wins.filter(w => w[2] * H < low).map(([u0, u1, v0, v1]) => { const o = F(0, 0), e = F(1, 0), t = d[0] / (e[0] - o[0]), k = (d[1] - t * (e[1] - o[1])) / (F(0, 1)[1] - o[1]);
      return { all: facePatch(F, u0, u1, v0, v1), out: facePatch(F, u0 + t, u1 + t, v0 + k, v1 + k), thru: facePatch(F, Math.min(u1, u0 + t), u1, Math.min(v1, v0 + k), v1) }; });
    if (holes.length) { X.beginPath(); X.rect(-1e5, -1e5, 2e5, 2e5); for (const { thru: h } of holes) { h.forEach((p, i) => i ? X.lineTo(...p) : X.moveTo(...p)); X.closePath(); } X.clip('evenodd'); }
    bpoly(q, dk(col)); const W = len * HALF_TW * 1.12, tall = ch => { const n = Math.max(1, Math.round(H / ch)), k = Math.ceil((H + rise) * n / H - 1e-6) / n; return [(u, v) => F(u, v * k), H * k]; };   // (rows ch high on up a gable, in line with the long walls')
    if (skin === 'stone') { const [G2, h2] = tall(8); faceStones(G2, W, h2, null, len * 10 | 0, darken, 8, 13); } else if (skin === 'wood') { const n = Math.max(2, Math.round(H / 7)); for (let i = 1; i < n * (H + rise) / H; i++) bpoly(facePatch(F, 0, 1, i / n, i / n + 1.1 / H), bsh(0.2)); } else if (skin) skin(F, W, H, tall);
    for (const { all: a, out: b, thru: h } of holes) { bpoly([a[0], a[1], b[1], b[0]], dk(cap), a); bpoly([a[0], a[3], b[3], b[0]], dk(shadeHex(col, 0.8)), a); siteSoft([a[0], b[0]]); siteSoft([...h, h[0]]); siteSoft([...a, a[0]]); } X.restore(); };
  const out2 = (p, q2) => [p[0] - q2[0], p[1] - q2[1]];
  if (jag) {   // (broken down: each wall's top a ragged line, one noise over the plan so they meet at the corners)
    const J = Math.min(y, 2 + 0.4 * (H + R) * (1 - jag.k)), at = (a, b, long) => G(a, b, Math.max(1.2, Math.min(long || !R ? H : H + R * (1 - Math.abs(2 * b - 1)), y - J * (0.7 * ruinNoise(a * la * 2.6, b * lb * 2.6, jag.seed) + 0.3 * ruinNoise(a * la * 8, b * lb * 8, jag.seed + 7)))));
    const wall = (f, long) => { const n = Math.max(4, Math.ceil((long ? la : lb) / 0.09)), O = [], I = []; for (let i = 0; i <= n; i++) { const t = i / n, ti = k => k + (1 - 2 * k) * t; O.push(at(...f(t, 0), long)); I.push(at(...f(ti(long ? A : B), 1), long)); } return { O, I }; };
    const bk = wall((t, i) => [t, i ? B : 0], true), en = wall((t, i) => [i ? A : 0, t]), fr = wall((t, i) => [t, i ? 1 - B : 1], true), nr = wall((t, i) => [i ? 1 - A : 1, t]);
    const top = w => bpoly(w.O.concat(w.I.slice().reverse()), dk(cap));
    top(bk); top(en); siteInk([...en.O.slice().reverse(), ...bk.O]);
    inner([G(A, B, 0), ...bk.I, G(1 - A, B, 0)], (u, v) => G(u, B, v * H), la, long, out2(G(0, 0, 0), G(0, B, 0)));
    inner([G(A, B, 0), at(A, 0), ...en.I, at(A, 1), G(A, 1, 0)], (u, v) => G(A, u, v * H), lb, gab, out2(G(0, 0, 0), G(A, 0, 0)), R);
    siteSoft(bk.I); siteSoft(en.I); siteSoft([G(A, B, 0), bk.I[0]]);
    const join = (o, p, q) => bpoly([o, p, q], dk(cap)), end = w => w.I[w.I.length - 1];   // (a gable's top stands over the long wall's at each corner)
    join(at(0, 0), bk.I[0], en.I[0]); join(at(0, 1), end(en), fr.I[0]);
    top(nr); top(fr); join(at(1, 0), nr.I[0], end(bk)); join(at(1, 1), end(fr), end(nr)); siteInk(fr.I, 0.9); siteInk(nr.I, 0.9);
    const f = [G(0, 1, 0), ...fr.O, ...nr.O.slice().reverse().slice(1), G(1, 0, 0), G(1, 1, 0)];
    X.save(); bpath(f); X.clip(); bareWalls(!!bare, art); X.restore(); siteInk(f.concat([f[0]])); return; }
  const back = [G(A, B, 0), G(1, B, 0), G(1, B, low), G(A, B, low)];
  inner(back, (u, v) => G(u, B, v * H), la, long, out2(G(0, 0, 0), G(0, B, 0))); bpoly([G(0, 0, low), G(1, 0, low), G(1, B, low), G(0, B, low)], dk(cap));
  { const q = [G(A, B, 0), G(A, B, low), ...bs(0, 1).map(b => G(A, b, top(b))), G(A, 1, 0)],   // (its slope over the back wall's top too)
      rim = bs(0, 1).map(b => G(0, b, top(b))); inner(q, (u, v) => G(A, u, v * H), lb, gab, out2(G(0, 0, 0), G(A, 0, 0)), R); tops(0, A);
    siteInk(turned ? [G(0, 1, low), G(0, 1, 0)] : [...rim, G(0, 1, 0)]); siteInk(turned ? [G(1, 0, low), G(1, 0, 0)] : [G(0, 0, low), G(1, 0, low), G(1, 0, 0)]); siteSoft([G(A, B, 0), G(A, B, low), ...(c > 0 && turned ? [G(A, 0, low)] : [])]); }
  const line = (a, b0, b1) => bs(b0, b1).map(b => G(a, b, top(b))), meet = (a, b) => {   // (where a gable's inner edge, seen, runs into the inner edge of the long wall at b)
    const p = G(a, b, top(b)), q = G(a, Math.round(b), low), s = G(0, b, low), t = G(1, b, low), d = [q[0] - p[0], q[1] - p[1]], e = [t[0] - s[0], t[1] - s[1]], k = ((s[0] - p[0]) * e[1] - (s[1] - p[1]) * e[0]) / (d[0] * e[1] - d[1] * e[0]);
    return [p[0] + d[0] * k, p[1] + d[1] * k]; }, sill = [meet(A, 1 - B), meet(1 - A, 1 - B)];
  // the far walls' edges, then the near walls' tops over them, then the near ones' own
  siteInk(turned ? [...line(A, 0, c).reverse(), G(1, 0, low)] : [G(1, 0, low), ...line(0, 0, 0.5)]); siteSoft([...line(A, turned ? c : B, 1 - B), sill[0]]); siteSoft([G(A, B, low), G(1, B, low)]);
  bpoly([G(0, 1 - B, low), G(1, 1 - B, low), G(1, 1, low), G(0, 1, low)], dk(cap)); tops(1 - A, 1);
  siteInk(turned ? [G(A, c, top(c)), ...line(0, c, 1)] : line(0, 0.5, 1)); siteInk([G(1 - A, turned ? c : 0, top(turned ? c : 0)), G(1, turned ? c : 0, top(turned ? c : 0))], turned ? 0.9 : 1.2);
  siteSoft([...sill, ...line(1 - A, turned ? c : B, 1 - B).reverse().slice(1)]);
  const face = [G(0, 1, 0), G(0, 1, low), G(1, 1, low), ...bs(0, 1).reverse().map(b => G(1, b, top(b))), G(1, 0, 0), G(1, 1, 0)];
  X.save(); bpath(face); X.clip(); bareWalls(!!bare, art); X.restore(); siteInk(face.concat([face[0]]));
}
// …with its scaffold: base: px the walls stand off the ground
function siteWalls(st, P, box, o, till, darken, art){
  const { base = 0, H, R = 0 } = o, all = base + H + R, sc = siteScaffold(st, P, box, all, till, darken), y = all * st.rise - base;
  sc(true); if (y > 0) siteShell(base ? (x, z, h) => P(x, z, h + base) : P, box, y, { ...o, bare: st.bare(till), jag: st.jag }, darken, art); sc(false);
}
// Its walls, then its roof (gableRoof: → the roof's corners): a site puts up the one and drops the other on.
function gableWalls(sx, sy0, W, hh, wallH, roofH, wallL, wallR, beamC, darken, afterWalls){
  let wl=darken?darkenColor(wallL):wallL;
  let wr=darken?darkenColor(wallR):wallR;
  let beam=darken?darkenColor(beamC):beamC;
  X.strokeStyle='#000';X.lineWidth=1.3;X.lineJoin='round';
  // Walls
  X.fillStyle=wl;X.beginPath();
  X.moveTo(sx-W,sy0+hh-wallH);X.lineTo(sx,sy0+hh*2-wallH);X.lineTo(sx,sy0+hh*2);X.lineTo(sx-W,sy0+hh);X.closePath();X.fill();X.stroke();
  X.fillStyle=wr;X.beginPath();
  X.moveTo(sx,sy0+hh*2-wallH);X.lineTo(sx+W,sy0+hh-wallH);X.lineTo(sx+W,sy0+hh);X.lineTo(sx,sy0+hh*2);X.closePath();X.fill();X.stroke();
  // Corner post
  X.strokeStyle=beam;X.lineWidth=1.6;X.moveTo(sx,sy0+hh*2-wallH);X.lineTo(sx,sy0+hh*2);X.stroke();
  // Caller-specific wall detailing (e.g. the house's half-timber studs),
  // painted between the walls and the roof so the eave overhang still
  // covers the stud tops exactly as before the refactor.
  if(afterWalls) afterWalls();
  const body = afterWalls;
  if (body) bink([[sx-W,sy0+hh-wallH],[sx-W,sy0+hh],[sx,sy0+hh*2],[sx+W,sy0+hh],[sx+W,sy0+hh-wallH]]);
  { const GL=[sx-W,sy0+hh], GB=[sx,sy0+hh*2], GR=[sx+W,sy0+hh];
    bpoly([boff(GL,0,-3),boff(GB,0,-3),GB,GL],bsh(0.12)); bpoly([boff(GB,0,-3),boff(GR,0,-3),GR,GB],bsh(0.12)); }
  const Rp={x:sx+W,y:sy0+hh-wallH}, Bp={x:sx,y:sy0+hh*2-wallH}, M1={x:sx+W*0.5,y:sy0+hh*1.5-wallH-roofH};
  // Gable-end triangle above the front-right wall, with a center stud
  X.fillStyle=wr;X.strokeStyle='#000';X.lineWidth=1.3;
  X.beginPath();X.moveTo(Bp.x,Bp.y);X.lineTo(Rp.x,Rp.y);X.lineTo(M1.x,M1.y);X.closePath();X.fill();if(body){X.save();X.clip();afterWalls(true);X.restore();}else X.stroke();
  X.strokeStyle=beam;X.lineWidth=1.6;
  X.beginPath();X.moveTo((Bp.x+Rp.x)/2,(Bp.y+Rp.y)/2);X.lineTo(M1.x,M1.y);X.stroke();
}
function gableRoof(sx, sy0, W, hh, wallH, roofH, roofC, darken, noBackEave, seed = 0){
  let rl=darken?darkenColor(roofC):roofC;
  // Roof anchor geometry (needed before the back panel below)
  let Rp={x:sx+W,y:sy0+hh-wallH}, Bp={x:sx,y:sy0+hh*2-wallH}, Lp={x:sx-W,y:sy0+hh-wallH};
  let M1={x:sx+W*0.5,y:sy0+hh*1.5-wallH-roofH};
  let M2={x:sx-W*0.5,y:sy0+hh*0.5-wallH-roofH};
  let vR={x:(M2.x-M1.x)*0.10, y:(M2.y-M1.y)*0.10};
  let vF={x:(M1.x-M2.x)*0.13, y:(M1.y-M2.y)*0.13}; // front eave projects past the gable face
  let vS={x:(Lp.x-M2.x)*0.10, y:(Lp.y-M2.y)*0.10};
  let M2e={x:M2.x+vR.x, y:M2.y+vR.y};
  let M1e={x:M1.x+vF.x, y:M1.y+vF.y};
  let EL={x:Lp.x+vR.x+vS.x, y:Lp.y+vR.y+vS.y};
  let EB={x:Bp.x+vF.x+vS.x, y:Bp.y+vF.y+vS.y};
  bpoly([Lp,Bp,boff(Bp,0,6.6),boff(Lp,0,6.6)],eaveShade(0.3));   // (the long eave's shade down the lit wall)
  // the gable under its overhanging roof edges: a band down each
  { const F=[[sx,sy0+hh*2],[sx+W,sy0+hh],Rp,M1,Bp]; bpath(F); X.save(); X.clip(); bpath([M1e,EB,boff(EB,2.8,1.2),boff(M1e,2.6,3.6),boff(Rp,0,2.6),Rp,M1]); X.fillStyle=eaveShade(0.26); X.fill(); X.restore(); }
  // BACK slope's overhanging eave: the strip of the far roof panel that
  // projects past the gable face, running down the gable's right edge
  // from the peak — darker team color (it faces away from the light).
  if(roofC===THATCH_2D) thatchVerge(EB, M1e, {x:Rp.x+(Rp.x-M1.x)*0.10+vF.x, y:Rp.y+(Rp.y-M1.y)*0.10+vF.y}, seed, darken, sx, sx+W);
  else if(!noBackEave){
    let dn={x:(Rp.x-M1.x)*0.10, y:(Rp.y-M1.y)*0.10}; // down-slope overhang
    X.fillStyle=rl;X.strokeStyle='#000';X.lineWidth=1.3;
    X.beginPath();
    X.moveTo(M1.x, M1.y); X.lineTo(M1e.x, M1e.y);
    X.lineTo(Rp.x+dn.x+vF.x, Rp.y+dn.y+vF.y);
    X.lineTo(Rp.x+dn.x, Rp.y+dn.y);
    X.closePath();X.fill();X.stroke();
    X.fillStyle='rgba(0,0,0,0.3)';
    X.fill();
  }
  // Front roof slope with iso-parallel overhangs
  if(!(roofC===THATCH_2D)){ X.fillStyle=rl;X.strokeStyle='#000';X.lineWidth=1.3;
  X.beginPath();X.moveTo(M2e.x,M2e.y);X.lineTo(M1e.x,M1e.y);X.lineTo(EB.x,EB.y);X.lineTo(EL.x,EL.y);X.closePath();X.fill();broof(M2e,M1e,EB,EL);bpath([M2e,M1e,EB,EL]);X.strokeStyle='#000';X.stroke();
  drawShingles2D(M2e, M1e, EB, EL); }   // (a thatch is laid over them)
  return {M1,M2,Rp,Bp,Lp,M1e,M2e,EL,EB};
}

// A house's own layout, the same in 2D and 3D (viewer-only, from its tile): one brace per face, in one of the outer bays
// (between a corner post and a stud), and the chimney along the ridge.
const HOUSE_BRACE = [[0.055, 0.3325], [0.3875, 0.6125], [0.945, 0.6675]];                 // a bay's brace: bottom u → top u
function houseLayout(e){
  const h = n => tileHash(e.x, e.y, n);
  return { chimney: 0.25 + h(13) * 0.5, braceBay: f => h(14 + f.charCodeAt(0) + +f[1]) < 0.5 ? 0 : 2 };
}

// Dark Age thatch (every first-age roof, as the 3D's THATCH): the straw colours, then strands down a slope (ridge
// a→b, eaves c→d, clipped to it) and the owner's ridge roll along a→b (ridge: false for a cone or a pyramid's faces)
const THATCH_2D = '#d2ac58', THATCH_2D_DARK = '#a8873e';
function drawThatch2D(a, b, c, d, seed, tc, darken, ridge = true, o){
  return thatchArt(a, b, c, d, seed, tc, darken, ridge, o);
}

// Small team pennant on a short pole (for houses/small buildings)
function drawPennant(px,py,color,darken){
  let c = darken ? darkenColor(color) : color;
  X.strokeStyle='#000';X.lineWidth=1.2;
  X.beginPath();X.moveTo(px,py);X.lineTo(px,py-8);X.stroke();
  X.fillStyle=c;X.beginPath();
  X.moveTo(px,py-8);X.lineTo(px+7,py-6);X.lineTo(px,py-4);X.closePath();X.fill();X.stroke();
}

// ---- The Dock (both views: pov3d's MODELS.DOCK lays out the same) ----
// A fishing stage. Laid out in its own frame: u along the shore (0..3), v out to sea (0: the shore edge); dockFrame turns
// that to the footprint's tile-local (x, z) by which side has the land. A hut on stilts at the shore; a narrow walk of
// planks out to a T-shaped head; on the head two racks of fish hung to dry, a couple of barrels. Every deck in planks
// (gapped, their ends uneven) on pilings under its corners. Viewer-only.
const DOCK_LAY = { y: 0.15, t: 0.035,
  decks: [{ r: [0.15, 0, 1.22, 0.95], w: 0.16, rag: 0.05 }, { r: [1.22, 0, 1.78, 2.3], w: 0.14, rag: 0.01 }, { r: [0.25, 2.3, 2.75, 2.92], w: 0.16, rag: 0.04 }],
  house: [0.2, 0.08, 1.05, 0.85], wallH: 0.34, rise: 0.24,
  piles: [[0.15, 0.05], [1.22, 0.05], [1.78, 0.05], [0.15, 0.9], [1.22, 0.9], [1.22, 1.6], [1.78, 1.6], [0.25, 2.35], [2.75, 2.35], [0.25, 2.88], [2.75, 2.88]],
  racks: [[0.45, 2.62, 0.95], [2.0, 2.62, 2.5]], rackH: 0.55, fish: 4, fishLen: 0.32, barrels: [[1.0, 2.5, 0.07], [1.9, 2.75, 0.06]] };
const DOCK_PILE = '#5c4330', DOCK_ROPE = '#c9ad78';
// What a walker stands on over a finished Dock's deck (pathfinding lets it walk there): the deck's top, in tiles; 0 off
// it (a berth, the sea, the land). Sim coords (integer = tile centre); viewer-only.
function dockDeckH(x, y){
  const tx = Math.round(x), ty = Math.round(y), t = map[ty] && map[ty][tx]; if (!t || !t.occupied || !isSeaTile(t)) return 0;
  const d = entitiesById.get(t.occupied); return d && d.btype === 'DOCK' && d.complete && !isDockBerth(d, tx, ty) ? DOCK_LAY.y : 0;
}
function dockFrame(e){
  const o = e.at || e, side = dockSide(o.x, o.y), T = dockFrameT(side);   // (the sim's frame: core.js)
  // a rect in the frame → [x0, z0, x1, z1] tile-local; sea: the face (and the axis) the sea side of a rect looks on
  const R = ([u0, v0, u1, v1]) => { const a = T(u0, v0), b = T(u1, v1); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; };
  const sea = { z0: 'z1', z1: 'z0', x0: 'x1', x1: 'x0' }[side], ridgeX = side === 'x0' || side === 'x1';
  return { side, T, R, sea, ridgeX };
}
function drawDock2D(e, sx, sy, darken, tc, age = 1){
  const st = siteStage(e), roofAt = siteWhen(0, 1), full = (DOCK_LAY.y + DOCK_LAY.wallH + DOCK_LAY.rise), yUp = st ? full * st.rise : 9;   // (going up: the piles, the decks on them, the hut's walls, the racks and casks, its roof)
  const F = dockFrame(e), L = DOCK_LAY, HP = TREE_HPX, dk = c => darken ? darkenColor(c) : c, Y = L.y;
  const W = (x, y, z) => [sx + (x - z) * HALF_TW, sy + (x + z) * HALF_TH - y * HP];
  const poly = (pts, col, line = true) => { X.fillStyle = dk(col); X.beginPath(); X.moveTo(...pts[0]); for (const q of pts.slice(1)) X.lineTo(...q); X.closePath(); X.fill(); if (line) X.stroke(); };
  // a box: its top, and the two faces the view sees (+z on the left, +x on the right: top > left > right)
  const box = ([x0, z0, x1, z1], y0, y1, top, left, right) => {
    poly([W(x0, y0, z1), W(x1, y0, z1), W(x1, y1, z1), W(x0, y1, z1)], left);
    poly([W(x1, y0, z0), W(x1, y0, z1), W(x1, y1, z1), W(x1, y1, z0)], right);
    poly([W(x0, y1, z0), W(x1, y1, z0), W(x1, y1, z1), W(x0, y1, z1)], top); };
  const post = (u, v, y0, y1, r, col, rope) => { const [x, z] = F.T(u, v), a = W(x, y0, z), b = W(x, y1, z), w = r * HALF_TW * 1.2;
    X.fillStyle = dk(col); X.beginPath(); X.moveTo(a[0] - w, b[1]); X.lineTo(a[0] - w, a[1]); X.ellipse(a[0], a[1], w, w * 0.5, 0, Math.PI, 0, true); X.lineTo(a[0] + w, b[1]); X.closePath(); X.fill(); X.stroke();
    if (rope) { const q = W(x, y1 - 0.055, z); X.fillStyle = dk(DOCK_ROPE); X.fillRect(q[0] - w, q[1] - 2, 2 * w, 3); }
    X.beginPath(); X.ellipse(b[0], b[1], w, w * 0.5, 0, 0, Math.PI * 2); X.fillStyle = dk('#a8845a'); X.fill(); X.stroke(); };
  X.strokeStyle = '#000'; X.lineWidth = 1.1; X.lineJoin = 'round';
  // back to front: the pilings under the decks, the planks, the hut, the racks, the barrels
  const depth = (u, v) => { const [x, z] = F.T(u, v); return x + z; };
  const piles = L.piles.slice().sort((a, b) => depth(...a) - depth(...b));
  const pile = (u, v, y1, r, rope) => { const [x, z] = F.T(u, v), a = W(x, 0, z), w = r * HALF_TW * 1.2, when = dockPileWhen(u, v); if (!st || st.p >= when) { X.save(); X.strokeStyle = 'rgba(225,240,250,0.5)'; X.lineWidth = 1; X.beginPath(); X.ellipse(a[0], a[1] + 0.6, w + 2.6, w * 0.5 + 1.5, 0, 0, Math.PI * 2); X.stroke(); X.restore(); }
    sitePost(st, when, a[1] + w * 0.6, (y1 + 0.05) * HP, () => {
    post(u, v, -0.02, y1, r, '#7a5838', false); bpoly([[a[0] + w * 0.2, a[1] + w * 0.4], [a[0] + w * 0.8, a[1] + w * 0.2], [a[0] + w * 0.8, W(x, y1, z)[1] + w * 0.45], [a[0] + w * 0.2, W(x, y1, z)[1] + w * 0.6]], bsh(0.25));
    if (rope) { const q = W(x, y1 - 0.075, z); bpoly([[q[0] - w, q[1] - 1.2], [q[0], q[1] - 0.6], [q[0] + w, q[1] - 1.2], [q[0] + w, q[1] + 1.4], [q[0], q[1] + 2.1], [q[0] - w, q[1] + 1.4]], dk('#dcc28c')); } }); };
  // the head's corner piles stand up past the deck to moor at: the far one behind it, the others in front
  const head = L.decks[2].r, moor = [[head[0], head[1]], [head[2], head[1]], [head[0], head[3]], [head[2], head[3]]].map(([u, v]) => [u + (u < 1.5 ? -0.02 : 0.02), v + (v < 2.6 ? -0.02 : 0.02)]).sort((a, b) => depth(...a) - depth(...b)), MH = Y + 0.17;
  { const T = 0.075, D = L.decks.map(d => ({ d, b: F.R(d.r) }));
    for (const [u, v] of piles) if (v < 2.3) pile(u, v, Y - T, 0.05); pile(...moor[0], MH, 0.052, true);
    sitePiece(st && st.ruin ? { ruin: { ...st.ruin, left: st.rise } } : st, dockDeckAt(), () => {
    const hull = ([a, b, c, g]) => [W(a, Y, b), W(c, Y, b), W(c, Y - T, b), W(c, Y - T, g), W(a, Y - T, g), W(a, Y, g)];
    X.save(); X.lineWidth = 2.6; X.strokeStyle = '#000'; for (const q of D) { bpath(hull(q.b)); X.stroke(); } X.restore();
    for (const { b: [a, b, c, g] } of D) { bpoly([W(a, Y, g), W(c, Y, g), W(c, Y - T, g), W(a, Y - T, g)], dk('#8f6a43')); bpoly([W(c, Y, b), W(c, Y, g), W(c, Y - T, g), W(c, Y - T, b)], dk('#73522f')); }
    for (const { d, b } of D) { const [u0, v0, u1, v1] = d.r, n = Math.round((u1 - u0) / d.w), P = (u, v) => { const [x, z] = F.T(u, v); return W(x, Y, z); };
      bpoly([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)], dk('#b48e5c'));
      for (let i = 0; i < n; i++) { const k = tileHash(e.id, i, 210 + n), a = u0 + (u1 - u0) * i / n, c = u0 + (u1 - u0) * (i + 1) / n; if (k < 0.6) bpoly([P(a, v0), P(c, v0), P(c, v1), P(a, v1)], k < 0.3 ? bsh(0.09) : blt(0.13)); }
      X.save(); X.strokeStyle = 'rgba(60,35,15,0.34)'; X.lineWidth = 0.9; X.beginPath(); for (let i = 1; i < n; i++) { const a = u0 + (u1 - u0) * i / n; X.moveTo(...P(a, v0)); X.lineTo(...P(a, v1)); } X.stroke(); X.restore(); } }); }
  // the hut on its stilts: walls, the roof (far slope, the gable the view sees, the near slope), the door to the sea
  const hb = F.R(L.house), H = L.wallH, [hx0, hz0, hx1, hz1] = hb, top = Y + H, R = top + L.rise, ov = 0.06;
  // its walls (no top face or top edge: ink there showed under the gable), horizontal boards as the 3D's '|planks', in light seams
  const hutUp = () => {
  X.save(); X.beginPath(); for (const d of L.decks) { const [a, b, c, g] = F.R(d.r); [W(a, Y, b), W(c, Y, b), W(c, Y, g), W(a, Y, g)].forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.closePath(); }
    X.clip(); bpoly([W(hx1, Y, hz1), W(hx1 + 0.2, Y, hz1 - 0.05), W(hx1 + 0.2, Y, hz0 - 0.05), W(hx1, Y, hz0)], bsh(0.26)); X.restore();
  walls(); };
  const faceL = [W(hx0, Y, hz1), W(hx1, Y, hz1), W(hx1, top, hz1), W(hx0, top, hz1)], faceR = [W(hx1, Y, hz0), W(hx1, Y, hz1), W(hx1, top, hz1), W(hx1, top, hz0)];
  const walls = () => { if (age >= 2) { const beam = '#57432e', PL = (u, v) => W(hx0 + (hx1 - hx0) * u, Y + H * v, hz1), PR = (u, v) => W(hx1, Y + H * v, hz1 - (hz1 - hz0) * u);
    for (const [P, col] of [[PL, AGE_WALLS[2].gl], [PR, AGE_WALLS[2].gr]]) { facePlaster(P, col, darken); for (const u of [0, 0.31, 0.62, 0.93]) bpoly(facePatch(P, u, u + 0.07, 0, 1), dk(beam)); bpoly(facePatch(P, 0, 1, 0, 0.1), dk(beam)); bpoly(facePatch(P, 0, 1, 0.9, 1), dk(beam)); }
    bink([faceL[3], faceL[0], faceL[1], faceR[0], faceR[3]], 1.1); }
  else { faceBoards((u, v) => W(hx0 + (hx1 - hx0) * u, Y + H * v, hz1), (hx1 - hx0) * HALF_TW * 1.12, H * HP, WOOD.plankL, e.id + 1, darken, BPOST[0]); faceBoards((u, v) => W(hx1, Y + H * v, hz1 - (hz1 - hz0) * u), (hz1 - hz0) * HALF_TW * 1.12, H * HP, WOOD.plankR, e.id + 2, darken, BPOST[1]); bink([faceL[3], faceL[0], faceL[1], faceR[0], faceR[3]], 1.1); }
  for (const f of [faceL, faceR]) bpoly([f[0], f[1], boff(f[1], 0, -2.6), boff(f[0], 0, -2.6)], bsh(0.12));
  { const f = F.ridgeX ? faceL : faceR; bpoly([f[3], f[2], boff(f[2], 0, 5), boff(f[3], 0, 5)], eaveShade(0.3)); } };
  // a gable end: the boards run on up it; inked only along its slopes (its foot is the wall's top, no seam there)
  const bh = H / 5 * HP, gable = ([p, q, r], col) => { if (age >= 2) { bpoly([p, q, r], dk(AGE_WALLS[2][col === WOOD.plankL ? 'gl' : 'gr'])); const m = bmix(p, r, 0.5); bpoly([boff(m, -1.2, 0), boff(m, 1.2, 0), boff(q, 1.2, 0), boff(q, -1.2, 0)], dk('#57432e')); bpoly([p, q, r, boff(r, 0, 3.4), boff(q, 0, 4.6), boff(p, 0, 3.4)], eaveShade(0.28)); return; }
    poly([p, q, r], col, false);
    { const k = L.rise * HP, n = Math.max(2, Math.round(k * 1.3 / 5.6)); X.save(); X.beginPath(); X.moveTo(...p); X.lineTo(...q); X.lineTo(...r); X.closePath(); X.clip(); faceBoards((u, v) => [p[0] + (r[0] - p[0]) * u, p[1] + (r[1] - p[1]) * u - v * n * 5.6], Math.abs(r[0] - p[0]) * 1.12, n * 5.6, col, e.id + 4, darken, null); X.restore(); bpoly([p, q, r, boff(r, 0, 3.4), boff(q, 0, 4.6), boff(p, 0, 3.4)], eaveShade(0.28)); return; }
    X.save(); X.beginPath(); X.moveTo(...p); X.lineTo(...q); X.lineTo(...r); X.closePath(); X.clip(); X.strokeStyle = 'rgba(0,0,0,0.2)'; X.lineWidth = 0.8; X.beginPath();
    for (let y = p[1] - bh; y > q[1] - 2 * bh; y -= bh) { X.moveTo(p[0], y); X.lineTo(r[0], y + (r[1] - p[1])); }
    X.stroke(); X.restore(); bpoly([p, q, r, boff(r, 0, 3.4), boff(q, 0, 4.6), boff(p, 0, 3.4)], bsh(0.28)); X.beginPath(); X.moveTo(...p); X.lineTo(...q); X.lineTo(...r); X.stroke(); };
  const plL = age >= 2 ? AGE_WALLS[2].gl : WOOD.plankL, plR = age >= 2 ? AGE_WALLS[2].gr : WOOD.plankR;
  if (!st) hutUp(); else if (yUp > Y) siteShell((x, z, h) => W(x, Y + h / HP, z), hb, (yUp - Y) * HP, { H: H * HP, R: L.rise * HP, end: F.ridgeX ? 'x1' : 'z1', L: plL, Rt: plR, cap: age >= 2 ? '#efe6d4' : '#c9a26c', skin: age >= 2 ? null : 'wood', bare: st.bare(roofAt), jag: st.jag }, darken,
    () => { walls(); if (F.ridgeX) gable([W(hx1, top, hz0), W(hx1, R, (hz0 + hz1) / 2), W(hx1, top, hz1)], WOOD.plankR); else gable([W(hx0, top, hz1), W((hx0 + hx1) / 2, R, hz1), W(hx1, top, hz1)], WOOD.plankL); });
  const thatch = age === 0, far = thatch ? THATCH_2D_DARK : shadeHex(tc, 0.72), pt = q => ({ x: q[0], y: q[1] });
  const near = (r0, r1, e1, e0, col) => { if (!(thatch)) poly([e0, e1, r1, r0], thatch ? THATCH_2D : col); if (!(thatch)) { broof(r0, r1, e1, e0); bpath([e0, e1, r1, r0]); X.stroke(); }
    if (thatch) { drawThatch2D(pt(r0), pt(r1), pt(e1), pt(e0), e.id, tc, darken, true, {cut:'b'}); X.strokeStyle = '#000'; X.lineWidth = 1.1; } else drawShingles2D(r0, r1, e1, e0); };   // (the ridge roll leaves its colour on the pen)
  const drop = f => sitePiece(st, roofAt, f);   // (going up, only its slopes come down: the gable is the wall's, and stands)
  if (F.ridgeX) { const zm = (hz0 + hz1) / 2, a = hx0 - ov, b = hx1 + ov;
    const back = thatch; drop(() => { if (!back) poly([W(a, top, hz0 - ov), W(b, top, hz0 - ov), W(b, R, zm), W(a, R, zm)], far); });
    if (!st || st.p >= roofAt) {   // (over the far slope)
      X.strokeStyle = '#000'; X.lineWidth = 1.1; bareWalls(!!st && st.bare(roofAt), () => gable([W(hx1, top, hz0), W(hx1, R, zm), W(hx1, top, hz1)], WOOD.plankR)); }
    drop(() => { if (back) thatchArt(W(a, R, zm), W(b, R, zm), W(b, top, hz0 - ov), W(a, top, hz0 - ov), e.id + 5, tc, darken, false, { lit: false, far: true, cut: 'b' }); if (back) thatchVerge(W(b, top, hz1 + ov), W(b, R, zm), W(b, top, hz0 - ov), e.id + 6, darken, W(hx1, Y, hz1)[0], W(hx1, Y, hz0)[0], true);
    near(W(a, R, zm), W(b, R, zm), W(b, top, hz1 + ov), W(a, top, hz1 + ov), tc); });
  } else { const xm = (hx0 + hx1) / 2, a = hz0 - ov, b = hz1 + ov;
    const back = thatch; drop(() => { if (!back) poly([W(hx0 - ov, top, a), W(hx0 - ov, top, b), W(xm, R, b), W(xm, R, a)], far); });
    if (!st || st.p >= roofAt) {   // (over the far slope)
      X.strokeStyle = '#000'; X.lineWidth = 1.1; bareWalls(!!st && st.bare(roofAt), () => gable([W(hx0, top, hz1), W(xm, R, hz1), W(hx1, top, hz1)], WOOD.plankL)); }
    drop(() => { if (back) thatchArt(W(xm, R, a), W(xm, R, b), W(hx0 - ov, top, b), W(hx0 - ov, top, a), e.id + 5, tc, darken, false, { lit: false, far: true, cut: 'b' }); if (back) thatchVerge(W(hx1 + ov, top, b), W(xm, R, b), W(hx0 - ov, top, b), e.id + 6, darken, W(hx0, Y, hz1)[0], W(hx1, Y, hz1)[0], true);
    near(W(xm, R, a), W(xm, R, b), W(hx1 + ov, top, b), W(hx1 + ov, top, a), shadeHex(tc, 0.85)); }); }
  // the drying racks: two posts and a bar, the fish hung from it head down, each on its string
  const rack = ([u0, v, u1]) => {
    // back to front: the far post, the bar, the fish far to near, the near post
    const nearU1 = depth(u1, v) > depth(u0, v), farU = nearU1 ? u0 : u1, nearU = nearU1 ? u1 : u0;
    post(farU, v, Y, Y + L.rackH, 0.02, DOCK_PILE, false);
    const a = F.T(u0, v), b = F.T(u1, v), A = W(a[0], Y + L.rackH - 0.02, a[1]), B = W(b[0], Y + L.rackH - 0.02, b[1]);
    X.save(); X.strokeStyle = dk(DOCK_PILE); X.lineWidth = 2; X.beginPath(); X.moveTo(...A); X.lineTo(...B); X.stroke(); X.restore();
    for (let j = 0; j < L.fish; j++) { const i = nearU1 ? j : L.fish - 1 - j; const k = (i + 0.5) / L.fish, x = a[0] + (b[0] - a[0]) * k, z = a[1] + (b[1] - a[1]) * k, tp = W(x, Y + L.rackH - 0.02, z), fp = W(x, Y + L.rackH - 0.06 - L.fishLen / 2, z);
      X.save(); X.strokeStyle = dk(DOCK_ROPE); X.lineWidth = 0.8; X.beginPath(); X.moveTo(...tp); X.lineTo(fp[0], fp[1] - L.fishLen * HP * 0.5); X.stroke();
      X.translate(fp[0], fp[1]); X.rotate(Math.PI / 2 + (i % 2 ? 0.08 : -0.06)); if (darken) X.globalAlpha *= 0.7; drawFishSide(L.fishLen * HP * 1.15); X.restore(); }
    post(nearU, v, Y, Y + L.rackH, 0.02, DOCK_PILE, false); };
  const barrel = ([u, v, r]) => { const [x, z] = F.T(u, v), c = W(x, Y, z), w = r * HALF_TW * 1.3, hh = r * HP * 2.2;
    X.fillStyle = dk('#8a6440'); X.beginPath(); X.moveTo(c[0] - w, c[1] - hh); X.lineTo(c[0] - w * 0.9, c[1]); X.ellipse(c[0], c[1], w * 0.9, w * 0.45, 0, Math.PI, 0, true); X.lineTo(c[0] + w, c[1] - hh); X.closePath(); X.fill(); X.save(); X.clip(); X.fillStyle = bsh(0.2); X.fillRect(c[0] + w * 0.25, c[1] - hh - w, w * 2, hh + 2 * w); X.restore(); X.beginPath(); X.moveTo(c[0] - w, c[1] - hh); X.lineTo(c[0] - w * 0.9, c[1]); X.ellipse(c[0], c[1], w * 0.9, w * 0.45, 0, Math.PI, 0, true); X.lineTo(c[0] + w, c[1] - hh); X.closePath(); X.stroke();
    X.beginPath(); X.ellipse(c[0], c[1] - hh, w, w * 0.5, 0, 0, Math.PI * 2); X.fillStyle = dk('#a8845a'); X.fill(); X.stroke(); };
  // the racks and barrels in one back-to-front order (a rack by its middle)
  // a fish hung by its tail, its back in shade
  const hung = (x, y) => { const s = 1.05, B = () => { X.beginPath(); X.moveTo(x - 0.7 * s, y + 3.2 * s); X.bezierCurveTo(x - 3.4 * s, y + 6 * s, x - 3.2 * s, y + 10.5 * s, x, y + 13 * s); X.bezierCurveTo(x + 3.2 * s, y + 10.5 * s, x + 3.4 * s, y + 6 * s, x + 0.7 * s, y + 3.2 * s); X.lineTo(x + 2.4 * s, y + 0.4 * s); X.lineTo(x, y + 1.4 * s); X.lineTo(x - 2.4 * s, y + 0.4 * s); X.closePath(); };
    X.save(); X.lineJoin = 'round'; B(); X.fillStyle = dk('#dfe7ea'); X.fill(); X.save(); X.clip(); X.fillStyle = dk('#9db3be'); X.fillRect(x + 0.5 * s, y - 1, 5, 16); X.restore(); X.strokeStyle = '#000'; X.lineWidth = 0.9; B(); X.stroke(); X.fillStyle = '#000'; X.beginPath(); X.arc(x - 0.9 * s, y + 10.2 * s, 0.6, 0, 7); X.fill(); X.restore(); };
  const rack2 = ([u0, v, u1]) => { const nearU1 = depth(u1, v) > depth(u0, v), [f, n] = nearU1 ? [u0, u1] : [u1, u0], h = Y + L.rackH, tip = u => { const [x, z] = F.T(u, v); return W(x, h - 0.05, z); }, A = tip(f), B = tip(n);
    { const q = (u, k) => { const [x, z] = F.T(u, v); return W(x + 0.1 * k, Y, z - 0.025 * k); }; bpoly([q(f, 0), q(n, 0), q(n, 1.4), q(f, 1.4)], bsh(0.16)); }   // (its shade on the deck)
    post(f, v, Y, h, 0.036, '#8a6440', false); X.save(); X.lineCap = 'round'; X.strokeStyle = '#000'; X.lineWidth = 3.6; X.beginPath(); X.moveTo(...A); X.lineTo(...B); X.stroke(); X.strokeStyle = dk('#a07a4e'); X.lineWidth = 1.6; X.stroke(); X.restore();
    for (const k of [0.23, 0.5, 0.77]) { const q = bmix(A, B, k); hung(q[0], q[1] + 0.8); } post(n, v, Y, h, 0.036, '#8a6440', false); };
  const cask = ([u, v, r]) => { const [x, z] = F.T(u, v), c = W(x, Y, z), w = r * HALF_TW * 1.6, h = r * HP * 2.5, B = () => { X.beginPath(); X.moveTo(c[0] - w * 0.86, c[1] - h); X.quadraticCurveTo(c[0] - w * 1.16, c[1] - h * 0.5, c[0] - w * 0.86, c[1]); X.ellipse(c[0], c[1], w * 0.86, w * 0.43, 0, Math.PI, 0, true); X.quadraticCurveTo(c[0] + w * 1.16, c[1] - h * 0.5, c[0] + w * 0.86, c[1] - h); X.closePath(); };
    X.save(); X.fillStyle = bsh(0.2); X.beginPath(); X.ellipse(c[0] + w * 0.8, c[1] + 0.3, w * 1.1, w * 0.5, 0, 0, 7); X.fill(); B(); X.fillStyle = dk('#9a7045'); X.fill(); X.save(); X.clip(); X.fillStyle = bsh(0.22); X.fillRect(c[0] + w * 0.3, c[1] - h - w, w * 2, h + 2 * w); X.strokeStyle = dk('#4d4238'); X.lineWidth = 1.2; for (const k of [0.26, 0.74]) { X.beginPath(); X.ellipse(c[0], c[1] - h * k, w * 1.02, w * 0.48, 0, 0, Math.PI); X.stroke(); } X.restore();
    X.strokeStyle = '#000'; X.lineWidth = 1.1; B(); X.stroke(); X.beginPath(); X.ellipse(c[0], c[1] - h, w * 0.86, w * 0.43, 0, 0, Math.PI * 2); X.fillStyle = dk('#bd9562'); X.fill(); X.stroke(); X.restore(); };
  { X.strokeStyle = '#000'; X.lineWidth = 1.1; const q = L.racks.map(r => ({ d: depth((r[0] + r[2]) / 2, r[1]), draw: () => sitePiece(st, 0.5 + 0.1 * (r[0] > 1.5), () => rack2(r), true) })).concat([[1.12, 2.62, 0.075], [1.34, 2.52, 0.06]].map(b => ({ d: depth(b[0], b[1]), draw: () => sitePiece(st, 0.7 + (b[0] - 1.12) * 0.3, () => cask(b), true) })), moor.slice(1).map(m => ({ d: depth(...m), draw: () => pile(...m, MH, 0.052, true) })));
    for (const s of q.sort((a, b) => a.d - b.d)) s.draw(); return; }
  const props = L.racks.map(r => ({ d: depth((r[0] + r[2]) / 2, r[1]), draw: () => rack(r) })).concat(L.barrels.map(b => ({ d: depth(b[0], b[1]), draw: () => barrel(b) })));
  for (const q of props.sort((a, b) => a.d - b.d)) q.draw();
}

// Draws animated chimney smoke puffs
// The near roof slope of each house as last drawn (screen points) — a wall run into it redraws the roof over its end.
const houseRoof2D = new WeakMap();
function drawChimneySmoke(cx,cy){
  if (window._roofRedraw) return;   // (the roof redrawn over a wall: its smoke once is enough)
  X.fillStyle='rgba(180,180,180,0.4)';
  let smokeOffset = (animTick % 60) / 60;
  let syy = cy - smokeOffset * 18;
  let sxx = cx + Math.sin(animTick*0.08)*2;
  X.beginPath();X.arc(sxx,syy,2.5+smokeOffset*4,0,Math.PI*2);X.fill();
}

// Main function to draw building entities
// Shared by TOWER/WALL/GATE for locating an adjacent building to link to.
function getConnectedBuilding(tx, ty){
  // O(1) via the tile occupancy grid — every building footprint tile holds
  // the owner's id (see placement in js/logic.js). The old full entities
  // scan ran 1-4× per WALL/TOWER/GATE per frame: ~10-60k entity checks a
  // frame for a decent wall ring.
  // A placement ghost that ISN'T a valid placement must not sprout wall-link
  // stubs toward nearby walls (a gate/tower merely hovering near a wall looked
  // connected). Suppress all connection lookups for an invalid ghost; a valid
  // ghost (a gate snapped onto a wall) still previews its joins.
  if(window._ghostDraw && !window._ghostValid) return undefined;
  if(ty<0||ty>=MAP||tx<0||tx>=MAP)return undefined;
  // Placement ghosts (esp. a multi-tile wall drag) overlay their own not-yet-
  // placed tiles here, so the SAME WALL rendering links them to each other and
  // to existing walls — without ever touching the sim occupancy grid.
  if(window._ghostTiles){ let g=window._ghostTiles.get(ty*MAP+tx); if(g) return g; }
  let id=map[ty][tx].occupied;
  if(!id)return undefined;
  let en=entitiesById.get(id);
  return en&&en.type==='building'?en:undefined;
}
// 'wood' (palisade), 'stone', or null (TOWER/PTOWER — connect to both).
// A gate's door as drawn: eased toward the sim's gateProgress, which swings in a few big steps (a quarter of the way a
// step) — drawn straight, the door jumped. On the art's clock; the 3D eases its own the same way.
const _gateDrawn = new Map();
function gateDrawn(e){
  const want = e.gateProgress || 0, now = artNow(); let g = _gateDrawn.get(e.id);
  if (!g) _gateDrawn.set(e.id, g = { v: want, at: now });
  const dt = Math.min(0.25, Math.max(0, now - g.at) / 1000); g.at = now;
  g.v += (want - g.v) * Math.min(1, dt * GATE_EASE); return g.v;
}
const GATE_EASE = 9;   // (1/s: most of the way in a third of a second)
function wallMat(bt){
  if (bt === 'WALL' || bt === 'GATE') return 'wood';
  if (bt === 'SWALL' || bt === 'SGATE') return 'stone';
  return null;
}
// Entity-aware material: stone walls owned by a Fortified Wall team render
// as 'stonef' (the tech's visual tell: a post on every piece — wallPostless).
function wallMatOf(b){
  let m = wallMat(b.btype);
  return m === 'stone' && hasUpgrade(b.team, 'fortified_wall') ? 'stonef' : m;
}
// A tower's stub toward a neighbour: that run's material; to another tower, stone only between two stone towers (a tower
// has no wall material of its own). The 3D's tower links (towerLink, js/pov3d.js) use the same.
function towerLinkMat(e, n){
  if (!isTowerBtype(n.btype)) return wallMatOf(n) || 'wood';
  return e.btype === 'TOWER' && n.btype === 'TOWER' ? wallMatOf({ btype: 'SWALL', team: e.team }) : 'wood';
}
// mat: restrict to one material family (towers always connect). Omitted =>
// any wall-like neighbor.
function isWallLike(b, mat){
  if (!b) return false;
  if (isTowerBtype(b.btype)) return true;
  let m = wallMat(b.btype);
  if (!m) return false;
  return !mat || m === mat;
}
// Wall-like tiles link only S and E to ANY wall-like neighbour, so two runs a
// tile apart would rung together into a ladder. A link is a "rung" — a cross
// perpendicular to the run its tiles belong to — when both ends sit on a rail
// crossing it AND it isn't itself continuing a run along its own axis; drop
// those to keep side-by-side parallels separate. (A nested-ring corner still
// meets: a local rule can't unpick a tile boxed in on all four sides, and a
// joined double-wall corner reads better than a broken ring.) Shared by WALL,
// TOWER, PTOWER and GATE — every structure that draws these link stubs.
function _wlLike(tx, ty){ return isWallLike(getConnectedBuilding(tx, ty)); }
// A tower or a gate there — what a tower or a gate draws a wall stub toward (a WALL piece runs to them itself: wallPiece).
function _wlStub(tx, ty){ const b = getConnectedBuilding(tx, ty); return isWallLike(b) && !isWallBtype(b.btype); }
// THE LAYOUT — which pieces join, which have a post — goes by every piece there, finished or going up: founding a
// piece changes the wall at once (the end post it will replace comes down, the new part starts from the ground), and
// nothing changes when it is done. Only the new part's HEIGHT follows its construction (wlRise).
// A wall section rises with the pieces it joins: the fraction of its height it stands at between (x, y) and
// (x2, y2) — the less built of the two (in eighths: a finished neighbour's art is baked on it), from a board on the
// ground the moment the piece is founded: the section is laid with it, not added when it is done.
function wlRise(x, y, x2, y2){
  const pr = b => !b || b.complete || window._ghostDraw ? 1 : Math.max(1, Math.ceil(Math.max(0, Math.min(1, (b.buildProgress || 0) / (b.buildTime || 1))) * 8)) / 8;
  return Math.min(pr(getConnectedBuilding(x, y)), pr(getConnectedBuilding(x2, y2)));
}
// Whether to draw a piece's link stubs toward its neighbours this pass.
// In a SELECTION OUTLINE, only a WALL keeps its stubs: they're part of the wall
// (clicking a stub selects that wall, so the highlight must match what you
// clicked). A TOWER or GATE is a discrete structure whose stubs belong to the
// adjoining wall run, not the piece — its outline is just its own body. A GATE
// placement ghost also drops them (a hovering gate shouldn't sprout wall stubs;
// the transient neighbour lookup flashed a mismatched-material link). Normal
// render always draws them.
function drawsWallStubs(e){
  if (window._selOutline && !isWallBtype(e.btype)) return false;
  if (window._ghostDraw && isGateBtype(e.btype) && !window._ghostTiles) return false;   // (one that FITS is on the overlay: it joins as it will)
  return true;
}
// THE wall-linking rules, for the 2D here and the 3D (wallArms, js/pov3d.js). like(x, y): a wall-like piece stands there.
// Side by side, (x,y) -> (x+dx,y+dy): joined, but for a RUNG — a cross-link INSIDE a doubled wall: the edge two full
// squares of pieces share (one on each side of it). So a doubled wall is two rails closed at its ends (one thick
// wall, not a ladder), a ring inside a ring stays two rings, and a staircase, a corner, a T and a 2x2 block keep
// every join.
// OFF (WALL_RUNGS): every side-by-side pair joins. Dropping rungs made the joins depend on pieces two tiles away, so a
// wall going up or coming down re-linked the walls round it; joined to everything, a join changes only with its own
// two pieces.
const WALL_RUNGS = false;
function wallRung(like, x, y, dx, dy){
  if (!WALL_RUNGS) return false;
  const px = dy, py = dx;   // across the link: along the rails
  return like(x-px, y-py) && like(x+px, y+py) && like(x+dx-px, y+dy-py) && like(x+dx+px, y+dy+py);
}
// Corner to corner, (x,y) -> (x+dx,y+dy): joined unless a piece stands on either tile between them (the wall turns
// through that one) — or it is a rung, as above, inside a doubled SLANTED wall (its rails run the other diagonal).
// Units never cut a corner (findPath), so a diagonal run is as closed as a straight one.
function wallDiag(like, x, y, dx, dy){
  if (!like(x+dx, y+dy) || like(x+dx, y) || like(x, y+dy)) return false;
  return !(like(x-dx, y+dy) && like(x+dx, y-dy) && like(x, y+2*dy) && like(x+2*dx, y));
}
// A WALL piece joined only corner to corner stands TURNED, square to its run (a post in a diagonal fence).
function wallTurned(like, x, y){
  if (!like(x, y)) return false;
  for (const [dx, dy] of [[1, 0], [0, 1]]) { if (like(x+dx, y+dy) && !wallRung(like, x, y, dx, dy)) return false; if (like(x-dx, y-dy) && !wallRung(like, x-dx, y-dy, dx, dy)) return false; }
  return wallDiag(like, x, y, 1, -1) || wallDiag(like, x, y, 1, 1) || wallDiag(like, x, y, -1, 1) || wallDiag(like, x, y, -1, -1);
}
// A wall piece's run STOPS against what stands its way (dx, dy) — the map's edge, or a building that isn't a wall-like
// neighbour — met head on: straight on into it, or a run's last piece; never by a run passing alongside (it would stub
// into every tile it passes). at(x, y): what stands there. Both views: how far past the tile's edge the stretch runs on
// to the face there (bldFaceIn; 0 at the edge), else -1 — and -1 where the building has no face near its edge to meet.
function wallStop(like, at, x, y, dx, dy){
  const off = wallOffMap(x, y, dx, dy), n = off ? null : at(x + dx, y + dy);
  if (!off && (!n || like(x + dx, y + dy))) return -1;
  if (!like(x - dx, y - dy) && (like(x + dy, y + dx) || like(x - dy, y - dx) || WALL_SLANTS.some(([u, v]) => wallDiag(like, x, y, u, v)))) return -1;
  return n ? bldFaceIn(n, x, y, dx, dy) : 0;
}
const WALL_FACE_MAX = 0.15;   // (deeper in — a camp's shed or shaft, the mill's tower — it would cross the building's open ground)
// A straight run's last piece stopping that way has its end post out at the face, flush against it: { dx, dy, o } — o
// the post's centre off the piece's (tiles), t its half width. (Not at a corner or a junction: its post holds those.)
function wallStopShift(like, at, x, y, t){
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const d = wallStop(like, at, x, y, dx, dy); if (d < 0) continue;
    if (wallStopBare(like, at, x, y, dx, dy)) return null;
    if (like(x + dy, y + dx) || like(x - dy, y - dx) || wallStop(like, at, x, y, -dx, -dy) >= 0) return null;
    return { dx, dy, o: 0.5 + d - t }; }
  return null;
}
// …but into a house, no post: the run goes on into its wall (a post against so small a building is clutter) — that
// stop counts as a join (wallBare's cj).
const WALL_STOP_BARE = new Set(['HOUSE']);
function wallStopBare(like, at, x, y, dx, dy){ if (wallOffMap(x, y, dx, dy)) return false; const n = at(x + dx, y + dy);
  return !!n && WALL_STOP_BARE.has(n.btype) && wallStop(like, at, x, y, dx, dy) >= 0; }
// A wall piece's way (dx, dy) off the map.
function wallOffMap(x, y, dx, dy){ const ox = x + dx, oy = y + dy; return ox < 0 || oy < 0 || ox >= MAP || oy >= MAP; }
// How far inside its footprint building b's face stands where a wall piece on (x, y) meets it, heading (dx, dy): the
// nearest of its solid parts (buildingSolidBlocks) the wall's width touches; -1 if none (a court, a yard, a farm) or
// that stands deeper than WALL_FACE_MAX.
const WALL_HALF_T = 0.14;   // (a stone wall's half thickness, in tiles)
function bldFaceIn(b, x, y, dx, dy){
  const c = dx ? y + 0.5 : x + 0.5; let d = 0.5, hit = false;
  for (const [P, , canopy] of buildingSolidBlocks(b)) { if (canopy) continue;
    const us = P.map(q => q[0]), vs = P.map(q => q[1]), u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
    if ((dx ? v1 : u1) <= c - WALL_HALF_T || (dx ? v0 : u0) >= c + WALL_HALF_T) continue;
    hit = true; d = Math.min(d, Math.max(0, dx > 0 ? u0 - x - 1 : dx < 0 ? x - u1 : dy > 0 ? v0 - y - 1 : y - v1)); }
  return hit && d <= WALL_FACE_MAX ? d : -1;
}
// A WALL piece in the middle of a straight run — two joins, opposite each other — has no post: the wall runs through.
// Posts stand at a run's ends, its corners and its junctions — and, on a FORTIFIED stone wall (the Fortified Wall
// tech: 'stonef'), on every piece: a run of bastions is part of that tech's look (wallPostless).
function wallBare(like, x, y, cj){
  if (!like(x, y)) return false;
  let n = 0, sx = 0, sy = 0;
  for (const [dx, dy] of [[1, 0], [0, 1]]) for (const s of [1, -1]) if ((like(x + s*dx, y + s*dy) && !(s > 0 ? wallRung(like, x, y, dx, dy) : wallRung(like, x - dx, y - dy, dx, dy))) || (cj && cj(s*dx, s*dy))) { n++; sx += s*dx; sy += s*dy; }
  for (const [dx, dy] of [[1, -1], [1, 1], [-1, 1], [-1, -1]]) if (wallDiag(like, x, y, dx, dy)) { n++; sx += dx; sy += dy; }
  return n === 2 && sx === 0 && sy === 0;
}
// (a tower's and a gate's own slabs run on to the centre of a post-less piece beside them: their end trim is 0 there)
// The ways (dx, dy) a wall piece joins its neighbours.
function wallJoins(like, x, y){ return [[0, -1], [-1, 0], [1, 0], [0, 1]].filter(([dx, dy]) => like(x + dx, y + dy)).concat(WALL_SLANTS.filter(([dx, dy]) => wallDiag(like, x, y, dx, dy))); }
// A plain stone piece at a corner or a junction has no post: its stretches meet in a mitre. Their ways, else null.
function wallBend(b, like){
  if (!b || b.btype !== 'SWALL' || wallMatOf(b) === 'stonef') return null;
  const J = wallJoins(like, b.x, b.y); return J.length < 2 || (J.length === 2 && J[0][0] === -J[1][0] && J[0][1] === -J[1][1]) ? null : J; }
// A stretch's setback (tiles) at such a corner, on its side n (a unit way across d): where its edge meets the next wall's
function wallSetback(J, d, n, half){ let th = 2 * Math.PI; const u = Math.hypot(d[0], d[1]);
  for (const o of J) { if (o[0] === d[0] && o[1] === d[1]) continue; let a = Math.atan2(o[0] * n[0] + o[1] * n[1], (o[0] * d[0] + o[1] * d[1]) / u); if (a < 0) a += 2 * Math.PI; th = Math.min(th, a); }
  return { th, s: Math.abs(th - Math.PI) < 1e-6 ? 0 : half / Math.tan(th / 2) }; }
// A stone post's footprint about its centre, in tiles
function wallPostPoly(turned){ const H = 9 / 64, q = H * Math.SQRT2; return turned ? [[q, 0], [0, q], [-q, 0], [0, -q]] : [[H, -H], [H, H], [-H, H], [-H, -H]]; }
const TOWER_FOOT = [[14, -14], [14, 14], [-14, 14], [-14, -14]].map(q => [q[0] / 64, q[1] / 64]);
// The palisade: like logs on one even step (N to a tile, side by side or corner to corner), in art px and tiles.
const PALE = { r: 4, h: 15.5, tip: 5.6, band: [7, 10.4], N: 6, Nd: 8, end: 1.12, endH: 3, post: { r: 10.5, h: 24, tip: 9, band: [14, 19] } };
const paleR = PALE.r / (32 * Math.SQRT2), palePostR = PALE.post.r / (32 * Math.SQRT2);
// The logs of the wood wall piece b: [x, y (tiles off its centre), a run's loose end]. One on its centre, one shared at
// each edge with the next piece (the one further on draws none there); whole logs only up to a post, a tower, a stone wall.
// theirs: the next pieces' nearest logs (no outline is drawn across them).
function paleLogs(b, like, at){
  const J = [[0, -1], [-1, 0], [1, 0], [0, 1], ...WALL_SLANTS], out = [], theirs = []; let n = 0;
  for (const [dx, dy] of J) { const sl = dx && dy, N = sl ? PALE.Nd : PALE.N, gl = sl ? Math.SQRT2 : 1;
    let nb = null, far = 0;
    if (sl ? wallDiag(like, b.x, b.y, dx, dy) : like(b.x + dx, b.y + dy)) nb = at(b.x + dx, b.y + dy);
    else if (!sl) { const st = wallStop(like, at, b.x, b.y, dx, dy); if (st < 0) continue; far = 0.5 + st; }
    else continue;
    n++; const wood = nb && nb.btype === 'WALL', fwd = dx + dy > 0 || (dx + dy === 0 && dx > 0);
    const room = !nb ? far * gl - paleR * 0.6 : wood ? gl / 2 + (fwd ? 0.01 : -0.01) : isWallBtype(nb.btype) ? gl * 0.499 : isGateBtype(nb.btype) ? (isDiagGate(nb) ? gl * (1 - DIAG_POST) : gl) - palePostR - paleR + 0.01 : gl - (sl ? 0.33 : 0.3);
    for (let k = 1; k / N * gl <= room; k++) out.push([dx * k / N, dy * k / N, false]);
    if (wood) for (let k = N / 2 + (fwd ? 1 : 0), i = 0; k <= N && i < 3; k++, i++) theirs.push([dx * k / N, dy * k / N, false, nb, dx, dy]); }
  out.push([0, 0, n < 2]); return { out, theirs };
}
// How a palisade piece or a wooden gate stands, both views: null whole; { up: share of the work done }; { left: share of
// its health }, in steps (a drawing each).
function paleStage(b){
  if (!b || window._ghostDraw || (b.btype !== 'WALL' && b.btype !== 'GATE')) return null;
  if (!b.complete) return { up: Math.floor((b.buildProgress || 0) / (b.buildTime || 1) * 60) / 60 };
  return isHurtWall(b) ? { left: b.fell ? Math.max(0, _ruins2D.get(b) ? _ruins2D.get(b).shown : 0) : Math.ceil(b.hp / b.maxHp / RUIN_FROM * 20) / 20 } : null;
}
const paleStep = b => { const s = paleStage(b); return s ? (s.left == null ? 'u' + s.up.toFixed(3) : 'l' + s.left.toFixed(3)) : ''; };
// One log of it at (u, v) off its tile's centre: h tall, its point tip. Going up, they are set one after another along the
// piece, each rising whole out of its hole (h 0: the hole); hurt, one after another snaps to a splintered stump, then a
// lower one. (slot: a gate's post, 0 or 1) → { h, tip, broken }
function paleLogAt(b, st, u, v, h, tip, slot = null){
  if (!st) return { h, tip };
  if (st.left == null) { const d = Math.abs(u - v) < 1e-6 && u ? 2 : 1, t = Math.max(0, Math.min(1, 0.5 + (Math.abs(u + v) > 1e-6 ? (u + v) / d : u))), k = Math.max(0, Math.min(1, slot == null ? (st.up - t * 0.8) / 0.18 : (st.up - slot * 0.4) / 0.4));
    if (!k) return { h: 0, tip: 0 }; const a = (h + tip) * (1 - (1 - k) * (1 - k)), c = Math.min(tip, a - 0.5); return { h: Math.max(0.5, a - c), tip: Math.max(0.1, c) }; }
  const X = Math.round((b.x + u) * 48), Y = Math.round((b.y + v) * 48), at = tileHash(X, Y, 5) * (slot == null ? 0.8 : 0.35), r = tileHash(X, Y, 11), loss = 1 - st.left;
  if (loss <= at) return { h, tip };
  return { h: Math.max(0.6, h * (slot == null ? (loss > at + 0.45 ? 0.14 + 0.12 * r : 0.4 + 0.42 * r) : 0.95 - loss * (0.55 + 0.25 * r)) * Math.min(1, st.left / 0.12)), tip: 0, broken: r };
}
// how far (tile steps) a stone wall runs on toward a palisade: to its last whole log
const paleFace = sl => sl ? 1 - (PALE.Nd / 2 - 1) / PALE.Nd - paleR / Math.SQRT2 : 1 - (PALE.N / 2 - 1) / PALE.N - paleR;
// how far along (dx, dy) (unit) the footprint reaches, lat off the line
function polyReach(poly, dx, dy, lat){ const px = -dy * lat, py = dx * lat; let s = 9;
  poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], nx = b[1] - a[1], ny = a[0] - b[0], d = nx * dx + ny * dy; if (d > 1e-9) s = Math.min(s, (nx * (a[0] - px) + ny * (a[1] - py)) / d); }); return s; }
// A stone wall's post, on footprint poly about (sx, cy).
function drawWallPost(sx, cy, poly, ph, tc, darken, lift){
  const dk = c => darken ? darkenColor(c) : c, P = ([u, v], h) => { const ox = (u - v) * 32, oy = (u + v) * 16; return [sx + ox, cy + oy - h - (lift ? lift(ox, oy) : 0)]; };
  const C = FORT.stone, n = poly.length, mid = mixHex(C[0], C[1]), front = [];
  poly.forEach((a, i) => { const b = poly[(i + 1) % n], nx = b[1] - a[1], ny = a[0] - b[0]; if (nx + ny > 1e-6) front.push([b, a, nx - ny]); });   // (left to right on screen)
  front.sort((p, q) => (p[0][0] - p[0][1]) - (q[0][0] - q[0][1]));
  front.forEach(([a, b, k], j) => { const F = (u, v) => P([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], ph * v);
    bpoly(facePatch(F, 0, 1, 0, 1), dk(Math.abs(k) < 1e-6 ? mid : k < 0 ? C[0] : C[1])); bpoly(facePatch(F, 0, 1, 0, 2.6 / ph), bsh(0.12));
    X.save(); X.strokeStyle = 'rgba(0,0,0,0.13)'; X.lineWidth = 1; const ln = (p, q) => { X.beginPath(); X.moveTo(p[0], p[1]); X.lineTo(q[0], q[1]); X.stroke(); };
      for (let c = 1; c * WALL_COURSE < ph + 0.5; c++) { const h = Math.min(1, c * WALL_COURSE / ph); if (h < 0.96) ln(F(0, h), F(1, h)); if (front.length < 3 || c % 2 === j % 2) ln(F(c % 2 ? 0.35 : 0.65, (c - 1) * WALL_COURSE / ph), F(c % 2 ? 0.35 : 0.65, h)); } X.restore();
  });
  const top = poly.map(q => P(q, ph)); bpoly(top, dk(tc));
  const ch = [front[0][0], ...front.map(f => f[1])];
  bink([P(ch[0], ph), ...ch.map(q => P(q, 0)), P(ch[ch.length - 1], ph)]); bink([...top, top[0]]);
  for (const q of ch.slice(1, -1)) bink([P(q, 0), P(q, ph)]);
}
function wallPostless(b, like, cj){ return !!b && isWallBtype(b.btype) && wallMatOf(b) !== 'stonef' && (wallBare(like, b.x, b.y, cj) || !!wallBend(b, like)); }
const WALL_SLANTS = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
function _wlStop(x, y, dx, dy){ return wallStop(_wlLike, getConnectedBuilding, x, y, dx, dy); }
function _wlBare(x, y){ return wallPostless(getConnectedBuilding(x, y), _wlLike, (dx, dy) => wallStopBare(_wlLike, getConnectedBuilding, x, y, dx, dy)); }
// A gate on a slanted run (one tile: gateDiagRun, js/core.js) at (x, y): its run, 1 or 2 — else 0.
// A slanted gate's posts stand this far (tiles, each way) from its tile's centre, over the next pieces' near ends: about
// as far apart as a straight one's, and just touching the next piece's centre log — no log is cut by a post.
const DIAG_POST = 1 - (palePostR + paleR) / Math.SQRT2;
const isDiagGate = b => !!b && isGateBtype(b.btype) && (b.w || 1) === 1 && (b.h || 1) === 1;
function diagGateAt(x, y){ const b = getConnectedBuilding(x, y); return isDiagGate(b) ? b.gateRun || gateDiagRun(x, y, _wlLike) || 1 : 0; }
function _wlTurned(x, y){ const b = getConnectedBuilding(x, y); return !!b && isWallBtype(b.btype) && wallTurned(_wlLike, x, y); }
function wallSouthRung(x, y){ return wallRung(_wlLike, x, y, 0, 1); } // vertical link (x,y) -> (x,y+1)
function wallEastRung(x, y){ return wallRung(_wlLike, x, y, 1, 0); }  // horizontal link (x,y) -> (x+1,y)
// On hills, a wall piece drawn about tile (x, y)'s centre: px the ground at a level-ground screen offset from that centre
// stands above it (drawWallLink's lift, drawWallPost). null on flat ground.
function wallLift(x, y){
  if (!elevAny) return null;
  const cx = x + 0.5, cy = y + 0.5, h0 = groundH(cx, cy);
  return (ox, oy) => (groundH(cx + (ox / HALF_TW + oy / HALF_TH) / 2, cy + (oy / HALF_TH - ox / HALF_TW) / 2) - h0) * ELEV_PX;
}
// A wall's post, its foot on the sloping ground and its cap parallel to it (drawBuildingBlock's flat block on the level).
// A locked gate's padlock, centred a little above (mx, my) — the 2D map's, and the 3D view's overlay (js/pov3d.js).
function drawPadlock(c, mx, my){
  c.save();
  c.lineWidth = 1.3; c.strokeStyle = '#2a2a2a';
  c.beginPath(); c.arc(mx, my - 3, 4, Math.PI, 0); c.stroke(); // shackle
  c.fillStyle = '#e8c84a';
  c.beginPath(); c.rect(mx - 5, my - 2, 10, 9); c.fill(); c.stroke(); // body
  c.fillStyle = '#2a2a2a';
  c.fillRect(mx - 0.9, my + 1.5, 1.8, 3.6); // keyhole
  c.restore();
}
// A stone post's masonry, as its wall's (drawWallLink): the same courses, a third of the wall's height each, on up
// the post, and one joint to a brick on each face, a course about — the bond turns the corner with the wall. (sx, cy):
// the post's centre on the ground; hw: half its width on screen; lift: on a hill, as drawWallPost.
const WALL_COURSE = 14 / 3;
const FORT = { stone: ['#cfc8b6', '#aca392', '#e0d8c6'], boards: ['#b89868', '#987848'] };
// a post or a tower, square on its tile: (sx, cy) the middle of its foot, hw half its width; mat: stone or boards
function fortBlock(sx, cy, hw, ph, mat, cap, darken, seed, lift = null, crown = false){
  const P = (ox, oy, h) => [sx + ox, cy + oy - h - (lift ? lift(ox, oy) : 0)], hd = hw / 2, dk = c => darken ? darkenColor(c) : c;
  const F = [(u, v) => P(-hw + hw * u, hd * u, ph * v), (u, v) => P(hw * u, hd - hd * u, ph * v)], C = FORT[mat];
  F.forEach((f, i) => {
    if (mat === 'boards') faceBoards(f, hw * 1.12, ph, C[i], seed + i, darken, BPOST[i]);
    else bpoly(facePatch(f, 0, 1, 0, 1), dk(C[i]));
    bpoly(facePatch(f, 0, 1, 0, 2.6 / ph), bsh(0.12)); });
  if (mat === 'stone') drawPostMasonry(sx, cy, hw, ph, lift);
  const l = P(-hw, 0, ph), b = P(0, hd, ph), r = P(hw, 0, ph), k = P(0, -hd, ph);
  bpoly([k, r, b, l], dk(cap));
  bink([P(-hw, 0, 0), P(0, hd, 0), P(hw, 0, 0), r, k, l, P(-hw, 0, 0)]); bink([l, b, r]); bink([b, P(0, hd, 0)]);
}
// …its battlements: a merlon on each corner, cut from the same wall
function fortCrown(sx, cy, hw, ph, darken){ const w = 4.4, d = hw - w; for (const [ox, oy] of [[0, -d / 2], [-d, 0], [d, 0], [0, d / 2]]) drawMerlonBlock(sx + ox, cy + oy - ph - w / 2, w, w / 2, 6, FORT.stone[0], FORT.stone[1], FORT.stone[2], FORT.stone[2], darken, true); }
// …or its roof: four tiled slopes out over the walls, a lip along the eave, their shade on the walls
function fortRoof(sx, cy, hw, ph, rise, tc, tcD, darken){ const dk = c => darken ? darkenColor(c) : c, o = hw + 3, y = cy - ph + 1.5, A = [sx, y - rise], L = [sx - o, y], B = [sx, y + o / 2], R = [sx + o, y], lip = q => [q[0], q[1] + 1.8], hd = hw / 2;
  bpoly([[sx - hw, cy - ph], [sx, cy + hd - ph], [sx + hw, cy - ph], [sx + hw, cy - ph + 7], [sx, cy + hd - ph + 7], [sx - hw, cy - ph + 7]], eaveShade(0.28));
  bpoly([L, B, lip(B), lip(L)], dk(shadeHex2(tc, 0.72))); bpoly([B, R, lip(R), lip(B)], dk(shadeHex2(tcD, 0.72)));
  for (const [c, E] of [[tc, L], [tcD, R]]) { bpoly([A, B, E], dk(c)); broof(A, A, B, E, 4); drawShingles2D(A, A, B, E, 4); }
  softEdge(A, B); bink([A, L, lip(L), lip(B), lip(R), R, A]); }
const shadeHex2 = (c, k) => { const n = parseInt(c.slice(1), 16); return '#' + [16, 8, 0].map(s => Math.round((n >> s & 255) * k).toString(16).padStart(2, '0')).join(''); };
// an arrow slit on a face: m its slope; the wall's thickness shows down its right side
function fortSlit(x, y, m, w, h, darken){ X.save(); X.translate(x, y); X.transform(1, m, 0, 1, 0, 0); X.fillStyle = darken ? '#0c0c0c' : '#2a211c'; X.fillRect(-w / 2, -h / 2, w, h); X.fillStyle = blt(darken ? 0.12 : 0.45); X.fillRect(w / 2, -h / 2, 0.9, h + 0.8); X.fillRect(-w / 2, h / 2, w, 0.8); X.restore(); }
function drawPostMasonry(sx, cy, hw, ph, lift){
  const P = (ox, oy, h) => [sx + ox, cy + oy - h - (lift ? lift(ox, oy) : 0)];
  X.save(); X.strokeStyle = 'rgba(0,0,0,0.13)'; X.lineWidth = 1;
  for (let k = 1; k * WALL_COURSE < ph + 0.5; k++) {
    const h = k * WALL_COURSE, a = P(-hw, 0, Math.min(h, ph)), b = P(0, hw / 2, Math.min(h, ph)), c = P(hw, 0, Math.min(h, ph));
    if (h < ph - 1) { X.beginPath(); X.moveTo(a[0], a[1]); X.lineTo(b[0], b[1]); X.lineTo(c[0], c[1]); X.stroke(); }
    const side = k % 2 ? -1 : 1, j0 = P(side * hw / 2, hw / 4, h - WALL_COURSE), j1 = P(side * hw / 2, hw / 4, Math.min(h, ph));   // (this course's joint: the left face, then the right)
    X.beginPath(); X.moveTo(j0[0], j0[1]); X.lineTo(j1[0], j1[1]); X.stroke();
  }
  X.restore();
}
// A stone gate's post on a slanted run: square to the screen — its front face and its cap. hw, hd: half its width, half its depth
// (px).
function drawWallPostTurned(sx, cy, hw, hd, ph, front, cap, darken, lift, stone = false){
  const dk = c => darken ? darkenColor(c) : c, P = (ox, oy, h) => [sx + ox, cy + oy - h - (lift ? lift(ox, oy) : 0)], F = (u, v) => P(-hw + 2 * hw * u, hd, ph * v);
  const line = (a, b) => { X.beginPath(); X.moveTo(a[0], a[1]); X.lineTo(b[0], b[1]); X.stroke(); };
  bpoly(facePatch(F, 0, 1, 0, 1), dk(front)); bpoly(facePatch(F, 0, 1, 0, 2.6 / ph), bsh(0.12));
  bpoly([P(-hw, -hd, ph), P(hw, -hd, ph), P(hw, hd, ph), P(-hw, hd, ph)], dk(cap));
  if (stone) { X.save(); X.strokeStyle = 'rgba(0,0,0,0.13)'; X.lineWidth = 1;
    for (let k = 1; k * WALL_COURSE < ph + 0.5; k++) { const h = Math.min(ph, k * WALL_COURSE) / ph, u = k % 2 ? 0.3 : 0.7; if (h < 0.97) line(F(0, h), F(1, h)); line(F(u, (k - 1) * WALL_COURSE / ph), F(u, h)); }
    X.restore(); }
  const l = P(-hw, hd, ph), r = P(hw, hd, ph);
  bink([P(-hw, hd, 0), l, P(-hw, -hd, ph), P(hw, -hd, ph), r, P(hw, hd, 0)]); bink([l, r]); bink([P(-hw, hd, 0), P(hw, hd, 0)]);
}
// …its battlements: fortCrown's, square to the screen
function turnedCrown(sx, cy, hw, hd, ph, darken){ const w = 4.4 * Math.SQRT1_2, d = w / 2; for (const oy of [-hd + d, hd - d]) for (const ox of [-hw + w, hw - w]) drawWallPostTurned(sx + ox, cy + oy - ph, w, d, 6, mixHex(FORT.stone[0], FORT.stone[1]), FORT.stone[2], darken, null); }
// A palisade piece: its logs (paleLogs), as far as they stand (paleStage). As wallPiece.
function palePiece(self){
  const { out, theirs } = paleLogs(self, _wlLike, getConnectedBuilding), steps = [self, ...theirs.map(l => l[3])].map(paleStep).join();
  const art = (sx, sy, tc, darken, lift, pillar = true, links = true) => { const y0 = sy + 15.5, mine = paleStage(self), o = { dk: c => darken ? darkenColor(c) : c, tc, band: PALE.band };
    const place = ([u, v, end, nb, dx, dy]) => { const a = (u - v) * 32, c = (u + v) * 16, l = nb ? paleLogAt(nb, paleStage(nb), u - dx, v - dy, PALE.h, PALE.tip) : paleLogAt(self, mine, u, v, PALE.h + (end ? PALE.endH : 0), PALE.tip);
      return { at: [sx + a, y0 + c - (lift ? lift(a, c) : 0), PALE.r * (end ? PALE.end : 1), l.h, l.tip], broken: l.broken }; };
    const L = out.filter(l => l[0] || l[1] ? links : pillar).map(place).sort((p, q) => p.at[1] - q.at[1] || p.at[0] - q.at[0]), up = L.filter(l => l.at[3]), log = (l, x) => drawPaleLog(...l.at, { ...o, ...x, broken: l.broken });
    for (const l of L) if (!l.at[3]) drawPaleHole(l.at[0], l.at[1], l.at[2], o.dk);
    X.save(); for (const l of theirs.map(place)) if (l.at[3]) log(l, { cut: true });   // (a neighbour's logs: no outline across the join)
    for (const l of up) log(l, { hull: true }); X.restore(); for (const l of up) log(l); };
  const ways = L => { let k = ''; for (const l of L) k += Math.round(l[0] * 48) + ',' + Math.round(l[1] * 48) + ';'; return k; };
  const wide = out.some(([u, v]) => u && v && Math.abs(u) > 0.5 + 1e-6);   // (on to a gate's post or a tower, corner to corner)
  return { art, box: wide ? [80, 48, 114] : [48, 24, 66], key: ways(out) + '|' + ways(theirs) + '|' + steps };
}
// ONE wall piece's art, TILE BY TILE: everything a piece draws stands on its own tile — its post, and a stretch of wall
// out to the tile's edge on each side a wall-like neighbour stands (two opposite neighbours and no post: one stretch,
// edge to edge). So a piece is what you click and what its outline shows, it rises and falls alone (its own height:
// wlRise), and a neighbour's coming or going changes nothing here but the post. One exception: toward a tower or a
// gate's post it runs ON to that post (they draw no wall of their own toward a wall piece).
// The placed piece, its bake and its ghost all draw through this. Returns { key (what the art depends on),
// art(sx, sy, tc, darken, lift, pillar, links) } — (sx, sy): the piece's anchor as drawBuilding has it.
function wallPiece(x, y, mat, self = getConnectedBuilding(x, y)){   // (self: a falling piece is off the map already)
  if (mat === 'wood') return palePiece(self);
  const pillarH = 22, pw = 9, lthick = pw / 2, half = pw / 64;
  // An end's trim, px along the stretch: at a tower's or a gate's post, from its centre; FLUSH: cut there, its end drawn.
  const POST_AT = 8, FLUSH = 0.01;
  const rise = wlRise(x, y, x, y), wallH = 14 * rise;
  // How the piece ends toward (dx, dy): 0 — no neighbour; 1 — at the tile's edge; 2 — at the neighbour's post; 3 — at
  // what it stops against (wallStop: a building's face, the map's edge).
  const end = (dx, dy) => { const n = getConnectedBuilding(x + dx, y + dy); if (!isWallLike(n)) return _wlStop(x, y, dx, dy) >= 0 ? 3 : 0;
    if (isWallBtype(n.btype)) return 1; if (!isGateBtype(n.btype)) return 2;
    const len = Math.max(n.w || 1, n.h || 1), i = (n.w || 1) >= (n.h || 1) ? x + dx - n.x : y + dy - n.y; return i === 0 || i === len - 1 ? 2 : 1; };
  // (standing as high as this piece: as far built, and neither broken down)
  const hurt = b => !!b && !window._ghostDraw && isHurtWall(b), level = (tx, ty) => (getConnectedBuilding(tx, ty) || {}).btype === self.btype && wlRise(tx, ty, tx, ty) === rise && !hurt(self) && !hurt(getConnectedBuilding(tx, ty));
  // …and its trim there: at an edge it runs on into the neighbour's stretch (0: lapped, no end line) when that stands
  // as high as this; else it ends flush, its end drawn (a piece going up beside a finished one).
  const trim = (dx, dy, k) => k === 2 ? POST_AT : k === 1 && isWallBtype(getConnectedBuilding(x + dx, y + dy).btype) && level(x + dx, y + dy) ? 0 : FLUSH;
  // A run's last piece stopping against something: its post out at the face (wallStopShift) — drawn about there, the
  // stretch behind it run on by as much, none past it.
  const sh = wallStopShift(_wlLike, getConnectedBuilding, x, y, half), shk = sh ? sh.dx + ',' + sh.dy + ',' + sh.o.toFixed(3) : '';
  const end1 = (dx, dy) => sh && dx === sh.dx && dy === sh.dy ? 0 : end(dx, dy);
  const N = end1(0, -1), S = end1(0, 1), W = end1(-1, 0), E = end1(1, 0), bare = _wlBare(x, y), plain = !bare;
  const tN = trim(0, -1, N), tS = trim(0, 1, S), tW = trim(-1, 0, W), tE = trim(1, 0, E);
  // Corner to corner (wallDiag): a stretch to the tile's corner that way — across the screen (L, R) or straight up and
  // down it (U, D) — ending as the straight ones do.
  const S2 = Math.SQRT1_2, hw = lthick * Math.SQRT2, turned = plain && _wlTurned(x, y);
  const slant = (dx, dy) => { if (!wallDiag(_wlLike, x, y, dx, dy)) return null;
    const n = getConnectedBuilding(x + dx, y + dy), across = dx !== dy, d2 = across ? 1 : 0.5;   // (d2: a depth on the screen is half a width)
    if (n.btype === 'WALL') return { far: 0.5, t: FLUSH };
    if (isWallBtype(n.btype)) return { far: 0.5, t: level(x + dx, y + dy) ? 0 : FLUSH };
    if (isDiagGate(n)) return { far: 1 - DIAG_POST, t: 14 * S2 * d2 };
    return { far: 1, t: (14 - hw) * d2, tower: true }; };
  const R = slant(1, -1), L = slant(-1, 1), D = slant(1, 1), U = slant(-1, -1);
  const bend = bare && wallBend(self, _wlLike), through = bare && !bend, poly = plain && wallPostPoly(turned);
  // Its stretches: the way, how far, the trim there, back to front (behind: those before the post).
  const G = [], add = (dx, dy, far, t, tower) => G.push({ dx, dy, far, t, tower });
  const straight = (k, dx, dy, t) => { if (k) add(dx, dy, (getConnectedBuilding(x + dx, y + dy) || {}).btype === 'WALL' ? paleFace(false) : (k === 2 ? 1 : k === 3 ? 0.5 + _wlStop(x, y, dx, dy) : 0.5) + (sh && dx === -sh.dx && dy === -sh.dy ? sh.o : 0), t); };
  const slanted = (q, dx, dy) => { if (q) add(dx, dy, getConnectedBuilding(x + dx, y + dy).btype === 'WALL' ? paleFace(true) : q.far, q.t, q.tower); };   // (at a palisade: on to its last whole log)
  slanted(U, -1, -1); straight(N, 0, -1, tN); straight(W, -1, 0, tW); const behind = G.length; slanted(L, -1, 1); slanted(R, 1, -1); straight(S, 0, 1, tS); straight(E, 1, 0, tE); slanted(D, 1, 1);
  const art = (sx, sy, tc, darken, lift, pillar = true, links = true) => {
    if (sh) { const ox = (sh.dx - sh.dy) * 32 * sh.o, oy = (sh.dx + sh.dy) * 16 * sh.o, L = lift; sx += ox; sy += oy; if (L) lift = (px, py) => L(px + ox, py + oy); }
    const pcy = sy + 20 - pw / 2, ly = sy + (19.5 - lthick * 2 / Math.sqrt(5));   // the post's centre on the ground; the straight stretches' line
    // from s0 on by len along the way (vx, vy), in tiles off the piece's centre
    // (closed where it stops at a tower's or a gate's post: one being placed is seen through, a broken one stands lower)
    const slab = (g, vx, vy, s0, len, dA, dB, mitre) => { const y0 = g.dx && g.dy ? pcy : ly; drawWallLink(sx + vx * s0, y0 + vy * s0, vx * len, vy * len, wallH, darken, dA, dB, null, tc, lthick, !(g.dx && g.dy) && s0 + len === 1, mat, lift ? (ox, oy) => lift(ox + vx * s0, oy + vy * s0) : null, mitre, false, false, [s0 + 0.5, len]); };
    // What of a stretch lies behind a post (its foot q, on the ground (cu, cv) tiles off) is cut away…
    const at = (u, v, z) => { const a = (u - v) * 32, b = (u + v) * 16; return [sx + a, pcy + b - z - (lift ? lift(a, b) : 0)]; };
    const cutPost = (q, cu, cv) => { const xs = q.map(p => p[0] - p[1]), lo = Math.min(...xs) + 1e-6, hi = Math.max(...xs) - 1e-6, front = [];
      for (const p of q.filter(p => p[0] + p[1] > -1e-6 || p[0] - p[1] <= lo || p[0] - p[1] >= hi).sort((a, b) => (a[0] - a[1]) - (b[0] - b[1]))) { const l = front[front.length - 1];
        if (l && Math.abs((l[0] - l[1]) - (p[0] - p[1])) < 1e-6) { if (p[0] + p[1] > l[0] + l[1]) front[front.length - 1] = p; } else front.push(p); }
      const F = front.map(p => at(cu + p[0], cv + p[1], wallH)); X.beginPath(); X.rect(sx - 300, sy - 300, 600, 600);
      [...F, [F[F.length - 1][0], pcy - 200], [F[0][0], pcy - 200]].forEach((c, i) => i ? X.lineTo(c[0], c[1]) : X.moveTo(c[0], c[1])); X.closePath(); X.clip('evenodd'); };
    // …and its walkway's end against the post's faces, a line the cut leaves out, drawn. (ex, ey): the stretch's way from it.
    const seam = (q, cu, cv, ex, ey, dy) => { const pts = []; for (let k = -8; k <= 8; k++) { const lat = half * k / 8, r = polyReach(q, ex, ey, lat), u = ex * r - ey * lat, v = ey * r + ex * lat; if (u + v < -0.004) continue; const p = at(cu + u, cv + v, wallH); pts.push([p[0], p[1] + dy]); } if (pts.length > 1) bink(pts); };
    const towers = (gs, draw) => { const T = gs.filter(g => g.tower && g.dx + g.dy <= 0); X.save(); for (const g of T) cutPost(TOWER_FOOT, g.dx, g.dy); draw(); X.restore(); for (const g of T) seam(TOWER_FOOT, g.dx, g.dy, -g.dx * S2, -g.dy * S2, 0); };
    if (through) { if (links) { const [a, b] = G; towers(G, () => slab(b, (b.dx - b.dy) * 32, (b.dx + b.dy) * 16, -a.far, a.far + b.far, a.t, b.t, null)); } return; }
    const node = [];   // (where a junction's edges meet: its walkway's middle)
    const go = g => { const slantd = g.dx && g.dy, gl = slantd ? Math.SQRT2 : 1, ux = g.dx / gl, uy = g.dy / gl, near = slantd ? g.dx > 0 : g.dx + g.dy > 0, sg = near ? 1 : -1;
      const vx = (g.dx - g.dy) * 32 * sg, vy = (g.dx + g.dy) * 16 * sg, SL = Math.hypot(vx, vy); let own = 0, m = null;
      if (bend) { const wx = vx / 64 + vy / 32, wy = vy / 32 - vx / 64, wl = Math.hypot(wx, wy); let a = -wy / wl, b = wx / wl; if (a + b < -1e-6 || (Math.abs(a + b) < 1e-6 && a - b < 0)) { a = -a; b = -b; }
        const J = G.map(q => [q.dx, q.dy]), k = gl * g.far, A = wallSetback(J, [g.dx, g.dy], [a, b], half), Z = wallSetback(J, [g.dx, g.dy], [-a, -b], half);
        m = { n: A.s / k, f: Z.s / k, line: Math.abs(A.th - Math.PI) > 1e-6 }; node.push([ux * A.s + a * half, uy * A.s + b * half], [ux * Z.s - a * half, uy * Z.s - b * half]); }
      else own = polyReach(poly, ux, uy, half * 0.999) / gl * SL;
      const front = !bare && g.dx + g.dy >= 0;
      towers([g], () => { if (front) cutPost(poly, 0, 0); slab(g, vx, vy, near ? 0 : -g.far, g.far, near ? own : g.t, near ? g.t : own, m && (near ? [m, null] : [null, m])); });
      if (front) seam(poly, 0, 0, ux, uy, slantd ? 0 : ly - pcy); };
    if (links) G.slice(0, behind).forEach(go);
    if (pillar && !bare) drawWallPost(sx, pcy, poly, pillarH, tc, darken, lift);
    if (links) G.slice(behind).forEach(go);
    if (links && bend && G.length > 2) { const ang = p => Math.atan2(p[1], p[0]);
      bpoly(node.sort((p, q) => ang(p) - ang(q)).map(([u, v]) => { const a = (u - v) * 32 * 0.97, b = (u + v) * 16 * 0.97; return [sx + a, pcy + b - wallH - (lift ? lift(a, b) : 0)]; }), darken ? darkenColor(tc) : tc); }
  };
  return { art, box: [R, L, D, U].some(q => q && q.far > 0.5) ? [80, 48, 114] : [48, 24, 66],
    key: G.map(g => [g.dx, g.dy, g.far.toFixed(3), g.t.toFixed(2)].join()).join(';') + '|' + (turned ? 't' : '') + (bare ? 1 : 0) + shk + '|' + rise };
}
// A stone block on any rectangle of ground (drawBuildingBlock's look — its light, its outline, its courses — which only
// takes a square): at(u, v) → screen; its two seen faces, the left (along u at v1) and the right (along v at u1), and
// its flat top, from y0 up to y1 (art px). under: px of shade at its top (an overhang above throws it).
function drawIsoBox(at, u0, v0, u1, v1, y0, y1, cL, cR, cT, darken, under = 0){
  if (darken) { cL = darkenColor(cL); cR = darkenColor(cR); cT = darkenColor(cT); }
  const P = (u, v, y) => { const [x, yy] = at(u, v); return [x, yy - y]; }, h = y1 - y0;
  const W0 = P(u0, v1, y0), S0 = P(u1, v1, y0), E0 = P(u1, v0, y0), W1 = P(u0, v1, y1), S1 = P(u1, v1, y1), E1 = P(u1, v0, y1), N1 = P(u0, v0, y1);
  const poly = (pts, fill) => { X.fillStyle = fill; X.beginPath(); X.moveTo(...pts[0]); for (const q of pts.slice(1)) X.lineTo(...q); X.closePath(); X.fill(); };
  poly([W1, S1, S0, W0], cL); poly([S1, E1, E0, S0], cR); poly([N1, E1, S1, W1], cT);
  X.save(); X.lineWidth = 1; X.strokeStyle = 'rgba(0,0,0,0.13)';   // (the courses, and the top's front rim: light seams)
  { const sd = Math.round(u0 * 13 + v0 * 29 + y0); if (h > 5) { faceStones((u, v) => P(u0 + (u1 - u0) * u, v1, y0 + h * v), (u1 - u0) * HALF_TW * 1.12, h, null, sd + 1, darken, 7, 11); faceStones((u, v) => P(u1, v1 - (v1 - v0) * u, y0 + h * v), (v1 - v0) * HALF_TW * 1.12, h, null, sd + 2, darken, 7, 11); } }
  X.beginPath(); X.moveTo(...W1); X.lineTo(...S1); X.lineTo(...E1); X.stroke();
  const band = (ya, yb, fill) => { X.fillStyle = fill; X.beginPath(); X.moveTo(...P(u0, v1, yb)); X.lineTo(...P(u1, v1, yb)); X.lineTo(...P(u1, v0, yb)); X.lineTo(...P(u1, v0, ya)); X.lineTo(...P(u1, v1, ya)); X.lineTo(...P(u0, v1, ya)); X.closePath(); X.fill(); };
  if (h > 10) band(y0, y0 + h * 0.2, 'rgba(0,0,0,0.10)');   // (drawBuildingBlock's: the foot of the wall a little darker)
  if (under) band(y1 - under, y1, eaveShade(0.3));
  else { X.strokeStyle = 'rgba(255,255,255,0.18)'; X.beginPath(); X.moveTo(...P(u0, v1, y1 - 1.5)); X.lineTo(...P(u1, v1, y1 - 1.5)); X.lineTo(...P(u1, v0, y1 - 1.5)); X.stroke(); }
  X.restore();
  X.strokeStyle = '#000'; X.lineWidth = 1.3; X.lineJoin = 'round';   // (the hard outline: the silhouette and the near corner)
  X.beginPath(); X.moveTo(...W1); X.lineTo(...N1); X.lineTo(...E1); X.lineTo(...E0); X.lineTo(...S0); X.lineTo(...W0); X.closePath();
   X.stroke(); softEdge(S0, S1);
}
// A crenellated top (the Castle's parts): merlons the TC's size (0.2 tile, 7px), one every ~half tile along each edge,
// flush with it, corners shared; drawn back to front. Shared with pov3d (castleMerlonSpots).
function castleMerlonSpots(q){
  const [u0, v0, u1, v1] = q.b, s = CASTLE_MERLON / 2, out = [], seen = new Set();
  const add = (u, v) => { const k = u.toFixed(3) + ',' + v.toFixed(3); if (!seen.has(k)) { seen.add(k); out.push([u, v]); } };
  const nu = Math.max(1, Math.round((u1 - u0) / 0.5)), nv = Math.max(1, Math.round((v1 - v0) / 0.5)), on = ed => !q.edge || q.edge === ed;   // (each side its own count; a curtain: its outer edge alone)
  for (let i = 0; i <= nu; i++) { const uu = u0 + s + (u1 - u0 - 2 * s) * i / nu; if (on('v0')) add(uu, v0 + s); if (on('v1')) add(uu, v1 - s); }
  for (let i = 0; i <= nv; i++) { const vv = v0 + s + (v1 - v0 - 2 * s) * i / nv; if (on('u0')) add(u0 + s, vv); if (on('u1')) add(u1 - s, vv); }
  return out.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
}
const CASTLE_MERLON = 0.2, CASTLE_SUNK = 2;
// A tower's floor, CASTLE_SUNK px down inside its battlements: the far walls' inner faces, the floor
function castleFloor(q, at, cL, cR, darken){
  const m = CASTLE_MERLON + 0.02, [u0, v0, u1, v1] = [q.b[0] + m, q.b[1] + m, q.b[2] - m, q.b[3] - m], dk = c => darken ? darkenColor(c) : c, P = (u, v, h = 0) => { const [x, y] = at(u, v); return [x, y - q.y1 + h]; }, D = CASTLE_SUNK;
  X.save(); bpath([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)]); X.clip();
  bpoly([P(u0, v0, D), P(u1, v0, D), P(u1, v1, D), P(u0, v1, D)], dk('#e0d7c4'));
  bpoly([P(u0, v0), P(u1, v0), P(u1, v0, D), P(u0, v0, D)], dk(shadeHex(cL, 0.88))); bpoly([P(u0, v0), P(u0, v1), P(u0, v1, D), P(u0, v0, D)], dk(shadeHex(cR, 0.88)));
  X.restore();
}
// The shadows its merlons throw across the top, away from the light (along +u, as the chimneys'), in one tone where they meet
const castleMerlonsLeft = (q, left) => left >= 1 ? castleMerlonSpots(q) : castleMerlonSpots(q).filter(([u, v]) => tileHash(Math.round(u * 20), Math.round(v * 20), 5) * 0.98 < left);   // (a damaged Castle's fall one by one)
function castleMerlonShade(q, at, left = 1, tall = 7){
  if (shapeOnly()) return;
  const [u0, v0, u1, v1] = q.b, s = CASTLE_MERLON / 2, L = 0.3 * tall / 7, P = (u, v) => { const [x, y] = at(u, v); return [x, y - q.y1]; };
  X.save(); bpath([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)]); X.clip(); X.beginPath();
  for (const [u, v] of castleMerlonsLeft(q, left)) { [P(u - s, v - s), P(u + s + L, v - s), P(u + s + L, v + s), P(u - s, v + s)].forEach((p, i) => i ? X.lineTo(...p) : X.moveTo(...p)); X.closePath(); }
  X.fillStyle = bsh(0.28); X.fill(); X.restore();
}
// near: null all of them, false only the far half (behind its middle), true only the near half; crew: who stands among
// them ([u, v, draw]), each drawn in its place back to front
function castleMerlons(q, at, cL, cR, cT, darken, near = null, crew = [], left = 1, tall = 7){   // (tall: px, 7 full grown)
  const w = CASTLE_MERLON * HALF_TW, mid = (q.b[0] + q.b[1] + q.b[2] + q.b[3]) / 2;   // (a square s tiles across: s × HALF_TW either side on screen)
  const items = castleMerlonsLeft(q, left).filter(([u, v]) => near === null || (u + v >= mid) === near).concat(crew).sort((a, b) => a[0] + a[1] - b[0] - b[1]);
  for (const [u, v, draw] of items) { if (draw) { draw(); continue; } const [mx, my] = at(u, v); drawMerlonBlock(mx, my - q.y1 - w / 2, w, w / 2, tall, cL, cR, cT, cT, darken); }
}
// One merlon block: two wall faces + a two-tone cap. Hard-outlined on
// sides and tops, but the BOTTOM seam gets the light course-line stroke
// (matching the material pass) so the merlon reads as continuous with the
// masonry it stands on rather than a loose block. Shared by the TC's big
// merlons and every bastion cap (tower, gate posts, barracks).
function drawMerlonBlock(mx, my, bw, bhh, bh, wl, wr, cl, cr, darken, hard = false){
  if (darken) { wl=darkenColor(wl); wr=darkenColor(wr); cl=darkenColor(cl); cr=darkenColor(cr); }
  { const l = my + bhh, b = my + bhh * 2, p = 0.9; bpoly([[mx - bw, l - bh], [mx, b - bh], [mx, b + p], [mx - bw, l + p]], wl); bpoly([[mx, b - bh], [mx + bw, l - bh], [mx + bw, l + p], [mx, b + p]], wr);
    bpoly([[mx, my - bh], [mx + bw, l - bh], [mx, b - bh], [mx - bw, l - bh]], cl); softEdge([mx, b], [mx, b - bh]); X.save(); X.strokeStyle = 'rgba(60,45,30,0.3)'; X.lineWidth = 0.9; X.beginPath(); X.moveTo(mx - bw, l - bh); X.lineTo(mx, b - bh); X.lineTo(mx + bw, l - bh); X.stroke(); X.restore();
    if (hard) { bink([[mx - bw, l - bh], [mx, b - bh], [mx + bw, l - bh]], 1.1); bink([[mx, b - bh], [mx, b]], 1.1); }
    bink([[mx - bw, l + p], [mx - bw, l - bh], [mx, my - bh], [mx + bw, l - bh], [mx + bw, l + p]], 1.2); return; }
  X.strokeStyle = '#000000'; X.lineWidth = 1.3; X.lineJoin = 'round';
  let bL=[mx-bw,my+bhh], bB=[mx,my+bhh*2], bR=[mx+bw,my+bhh];           // base corners
  let tL=[mx-bw,my+bhh-bh], tB=[mx,my+bhh*2-bh], tR=[mx+bw,my+bhh-bh];  // wall tops
  let tT=[mx,my-bh];                                                    // cap back vertex
  X.fillStyle = wl; X.beginPath();
  X.moveTo(...tL); X.lineTo(...tB); X.lineTo(...bB); X.lineTo(...bL); X.closePath(); X.fill();
  X.fillStyle = wr; X.beginPath();
  X.moveTo(...tB); X.lineTo(...tR); X.lineTo(...bR); X.lineTo(...bB); X.closePath(); X.fill();
  // cap: two-tone fills, but outline the diamond PERIMETER only — a
  // stroked center seam read as an extra line across the top
  X.fillStyle = cl; X.beginPath();
  X.moveTo(...tT); X.lineTo(...tB); X.lineTo(...tL); X.closePath(); X.fill();
  X.fillStyle = cr; X.beginPath();
  X.moveTo(...tT); X.lineTo(...tR); X.lineTo(...tB); X.closePath(); X.fill();
  X.beginPath();
  X.moveTo(...tT); X.lineTo(...tR); X.lineTo(...tB); X.lineTo(...tL); X.closePath(); X.stroke();
  // hard outline: sides, wall-top edges, center seam — no bottom
  X.beginPath();
  X.moveTo(...bL); X.lineTo(...tL); X.lineTo(...tB); X.lineTo(...tR); X.lineTo(...bR);
  X.moveTo(...tB); X.lineTo(...bB);
  X.stroke();
  // light bottom seam
  X.save();
  X.strokeStyle = 'rgba(0,0,0,0.13)'; X.lineWidth = 1;
  X.beginPath(); X.moveTo(...bL); X.lineTo(...bB); X.lineTo(...bR); X.stroke();
  X.restore();
}


// Per-age look tables (owner's teamAge). Restraint by design: only the
// NON-team wood/plaster fills shift — team-color roofs/trim stay untouched
// so team identity always wins. One accessory change max per building
// (TC merlons+flag are Castle-only; see below).
const AGE_WALLS = [
  { gl: '#e0c294', gr: '#c2a06e' },  // dark: rough wattle/daub
  { gl: '#ebd2b0', gr: '#d2b48c' },  // feudal: today's plastered look
  { gl: '#e8dcc8', gr: '#cfc0a4' }   // castle: whitewashed/limewashed
];
// Adds one building's ground-shadow diamond to the CURRENT canvas path
// (no fill here). All shadows are accumulated and filled ONCE per frame in
// render.js before any building paints — a union fill means overlapping
// shadows of adjacent wall segments don't double-darken, and no shadow can
// land on top of an already-drawn neighbor. Footprint grown slightly and
// nudged toward the lower-right (away from the upper-left light); FARM is
// a flat field — nothing to cast.
// The shadow a building casts on the ground, both views: each solid block of it — its base outline (tile-corner
// coordinates) and its height (tiles) — throws its outline along the light (from the upper left of the screen: SHADOW_CAST
// tiles a tile of height), and the shadow is all the ground between: the hull of the base and the thrown outline. A list
// of convex outlines, each a fan from its first point; where they overlap they darken once (one fill; one stencil bit).
// The Town Center: its keep, and its two decks (lower; the yard in front is open). The barracks: its hall, not the
// yard. A camp: its hut. None for a farm, or the market (open paving: its stalls cast their own). A site: its base only.
const SHADOW_CAST = [0.5, -0.12];
// The Castle, both views and its shadow: a courtyard ringed by curtain walls between four corner towers, the keep
// standing free in the middle. Groups in the 2D's paint order (back to front: each
// before anything whose footprint lies past it in u or v), each of parts — b: [u0, v0, u1, v1] (tiles from the
// footprint's corner, 4×4), y0..y1 (art px), and kind: 'shaft' (a tower: slits), 'crown' (its overhanging top), 'wall'
// (a curtain: a wall walk behind merlons on its `edge` — the outside), 'keep'
// (windows), 'roof' (a team spire rising `rise` from y0). Crenellated: crown, wall (one edge).
const CASTLE_WALL_H = 28;
// (a tower's arrow slits face the field only: its outward faces, by which corner it stands in)
const CASTLE_TOWER = (u, v) => [{ b: [u + 0.04, v + 0.04, u + 0.96, v + 0.96], y0: 0, y1: 44, kind: 'shaft', out: [u ? 'x1' : 'x0', v ? 'z1' : 'z0'] }, { b: [u, v, u + 1, v + 1], y0: 44, y1: 51, kind: 'crown' }];
const CASTLE_WALL = (b, edge) => [{ b, y0: 0, y1: CASTLE_WALL_H, kind: 'wall', edge }];
const CASTLE_PARTS = [
  CASTLE_TOWER(0, 0),
  CASTLE_WALL([0.08, 0.96, 0.5, 3.04], 'u0'), CASTLE_WALL([0.96, 0.08, 3.04, 0.5], 'v0'),
  [{ b: [1.35, 1.35, 2.65, 2.65], y0: 0, y1: 60, kind: 'keep' }, { b: [1.29, 1.29, 2.71, 2.71], y0: 60, y1: 67, kind: 'crown' }, { b: [1.45, 1.45, 2.55, 2.55], y0: 67, rise: 30, kind: 'roof' }],
  CASTLE_TOWER(0, 3), CASTLE_TOWER(3, 0),
  CASTLE_WALL([3.5, 0.96, 3.92, 3.04], 'u1'),
  CASTLE_WALL([0.96, 3.5, 3.04, 3.92], 'v1'),
  CASTLE_TOWER(3, 3),
];
// The Barracks, both views: on its compound grid (a along the hall, b across: hall walls b = ±13, a = ±30; the yard to
// b = 51), heights as fractions of the hall wall. Two storeys split by a timber rail (railV): windows in the upper one,
// the shields hung low on the studs between them.
// Dark: planks under thatch, a stake stockade; Feudal: plaster and half-timber; Castle: the lower storey stone, flush.
// (going up, both views: when its fence's post at (a, b) goes in — round the yard from the hall's near end; hard
// by the hall, once the scaffold is out of its way — and its rail i, far: the far end's)
const fenceRailWhen = (i, far) => 0.98 + 0.006 * i + (far ? 0.003 : 0);
const fenceWhen = (a, b) => b < 20 ? 0.974 : 0.06 + 0.4 / 136 * (a === -30 ? b - 13 : a === 30 ? 149 - b : 68 + a);
const BARRACKS_ART = {
  windows: [-20, 0, 20], winV: [0.62, 0.18], winW: 4.8,
  shields: [-10, 10], shieldV: 0.27, shieldR: 3,
  studs: [-10, 10], railV: [0.5, 0.56],
  // the Dark stockade's stakes: the near end, the front, the far end (from a stake's width off the hall)
  stakes: [].concat(
    Array.from({ length: 8 }, (_, i) => [-30, 16 + 35 * i / 7]),
    Array.from({ length: 11 }, (_, i) => [-30 + 60 * (i + 1) / 12, 51]),
    Array.from({ length: 8 }, (_, i) => [30, 16 + 35 * i / 7])),
  stakeH: 11, stakeRail: 5,
};
// A heater shield's outline in shield radii (x across, y up): a flat top, the sides curving in to the point.
const BARRACKS_SHIELD = [[-1, 0.9], [1, 0.9]].concat(
  Array.from({ length: 6 }, (_, i) => { const t = (i + 1) / 6; return [Math.cos(t * Math.PI / 2), 0.9 - 2.2 * Math.sin(t * Math.PI / 2) ** 1.4]; }),
  Array.from({ length: 5 }, (_, i) => { const t = (5 - i) / 6; return [-Math.cos(t * Math.PI / 2), 0.9 - 2.2 * Math.sin(t * Math.PI / 2) ** 1.4]; }));
// The lumber camp's hoist (Feudal on), both views: its rope's length at the animation clock (authored ticks: animTick, pov3d's
// aTick) — the log hauled up from lo to hi, a pause at the loft, let down, a pause on the ground. Viewer-only.
function hoistLength({ lo, hi, phase }, clk){ const u = ((clk / 520 + phase) % 1 + 1) % 1, e = v => v * v * (3 - 2 * v);
  const k = u < 0.4 ? e(u / 0.4) : u < 0.5 ? 1 : u < 0.9 ? 1 - e((u - 0.5) / 0.4) : 0; return lo + (hi - lo) * k; }
// The mining camp's shaft house (Feudal on), tile-local, shared by drawBuilding MCAMP and pov3d's shaftHouse: an open
// shed on four posts round a fire pit, its hipped roof (ov: the eaves past the posts) closing in a collar (rc; its
// opening ho) under a head-frame (cap at H) whose wheel (wr, axle at wy) winds a bucket between lo and hi.
const SHAFT = (() => { const b0 = 0.05, wH = b0 + 0.34, Yr = wH + 0.2, H = 1.12, wr = 0.13;
  return { cx: 0.6, cz: 0.38, hw: 0.29, ov: 0.064, b0, wH, Yr, Yc: Yr + 0.06, rc: 0.13, ho: 0.095, H, wr, wy: H + 0.035 + wr + 0.015, po: 0.15, lo: b0 - 0.1, hi: H - 0.13, cyc: 320 }; })();
function shaftLift(clk){ const u = ((clk / SHAFT.cyc) % 1 + 1) % 1, e = v => v * v * (3 - 2 * v);   // the bucket's height 0..1: up, a pause, down, a pause
  return u < 0.42 ? e(u / 0.42) : u < 0.55 ? 1 : u < 0.95 ? 1 - e((u - 0.55) / 0.4) : 0; }
function buildingShadowPolys(e){
  if (siteBare(e)) { const b = BLDGS[e.btype], w = e.w || b.w, h = e.h || b.h; return [[[e.x, e.y], [e.x + w, e.y], [e.x + w, e.y + h], [e.x, e.y + h]]]; }   // (its plot, tile for tile: something is going up here)
  if (dockBare(e)) return [];
  if (e.btype === 'MONASTERY' && e.complete === false) return [[[0.17, 0.3], [2.83, 0.3], [2.83, 3.78], [0.17, 3.78]].map(([u, v]) => [e.x + u, e.y + v])];   // (a site's shade: inside its scaffold)
  return buildingSolidBlocks(e).filter(q => e.complete !== false || !q[2]).map(([P, H]) => { const k = e.complete === false && !paleStage(e) ? 0 : H; return k ? convexHull(P.concat(P.map(q => [q[0] + SHADOW_CAST[0] * k, q[1] + SHADOW_CAST[1] * k]))) : P; });
}
// A building's solid parts: [ground polygon (tiles), height (tiles), canopy] — its shadow's casters (buildingShadowPolys)
// and the faces a wall stops against (bldFaceIn: never a canopy — cloth on posts, open below).
function buildingSolidBlocks(e){
  if (e.btype === 'FARM') return [];
  const b = BLDGS[e.btype], w = e.w !== undefined ? e.w : b.w, h = e.h !== undefined ? e.h : b.h, x = e.x, y = e.y;   // (a gate is 1×3 or 3×1 as placed)
  const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], bt = e.btype;
  let blocks;
  if (bt === 'MARKET') { const r = 21 / 64 + 0.045;   // its three stall tents (pov3d's MARKET: on the corner tiles, eaves 20px up)
    blocks = [[0, 0], [0, w - 1], [w - 1, 0]].map(([tx, ty]) => [rect(x + tx + 0.5 - r, y + ty + 0.5 - r, x + tx + 0.5 + r, y + ty + 0.5 + r), 20 / ART_HPX, true]); }
  else if (bt === 'TC') blocks = [[rect(x, y, x + w / 2, y + h / 2), 1.6],   // (the keep)
     [rect(x + w / 2, y, x + w, y + h / 2), 0.6, true], [rect(x, y + h / 2, x + w / 2, y + h), 0.6, true]];   // (its awnings: canopies)
  else if (bt === 'BARRACKS') { const k = w / 3; blocks = [[rect(x, y + 0.14 * k, x + 1.22 * k, y + 2.95 * k), 0.75]];   // (pov3d's hall, BP(±30, ∓13))
    // …and what stands in its yard (never a wall's stop: the third field): the fence round it — Dark: the taller
    // stockade — the dummies, and from Feudal the target, the spear rack, the horse and its hay. On the yard's own grid.
    if (e.complete !== false) { const age = teamAge && isPlayerTeam(e.team) ? teamAge[e.team] : 0, t = 0.03 * k, fh = age ? 0.2 : 0.3;
      const at = (A, B) => { const q = barracksYardAt(e, A, B); return [q.x + 0.5, q.y + 0.5]; };
      const box = (A, B, r, H) => { const [cx, cy] = at(A, B); return [rect(cx - r * k, cy - r * k, cx + r * k, cy + r * k), H, true]; };
      const run = (A0, B0, A1, B1) => { const p = at(A0, B0), q = at(A1, B1); return [rect(Math.min(p[0], q[0]) - t, Math.min(p[1], q[1]) - t, Math.max(p[0], q[0]) + t, Math.max(p[1], q[1]) + t), fh, true]; };
      blocks.push(run(-30, 13, -30, 51), run(-30, 51, 30, 51), run(30, 13, 30, 51));
      for (const [A, B] of barracksDummies(age)) blocks.push(box(A, B, 0.07, 0.33));
      if (age >= 1) blocks.push(box(-15, 40, 0.09, 0.3), box(-15, 26, 0.1, 0.2), box(16, 37, 0.16, 0.36), box(19, 43, 0.08, 0.13)); } }
  else if (bt === 'LCAMP' && teamAge && isPlayerTeam(e.team) && teamAge[e.team] >= 1) blocks = [[rect(x + 0.36, y + 0.1, x + 0.94, y + 0.6), 0.75]];   // (its Feudal+ two-storey shed)
  else if (bt === 'MCAMP' && teamAge && isPlayerTeam(e.team) && teamAge[e.team] >= 1) { const S = SHAFT, R = S.hw + S.ov, cx = x + S.cx, cz = y + S.cz;   // (its shaft house: the roof, the head-frame)
    blocks = [[rect(cx - R, cz - R, cx + R, cz + R), S.Yr], [rect(cx - 0.1, cz - 0.1, cx + 0.1, cz + 0.1), S.wy + S.wr]]; }
  else if (bt === 'LCAMP' || bt === 'MCAMP') blocks = [[rect(x + 1 - 0.625, y, x + 1, y + 0.625), 0.5]];                  // (campHut's box)
  else if (bt === 'MILL') { const r = 0.36 * w; blocks = [[Array.from({ length: 12 }, (_, i) => [x + w / 2 + r * Math.cos(i * Math.PI / 6), y + h / 2 + r * Math.sin(i * Math.PI / 6)]), 1]]; }
  else if (bt === 'CASTLE') blocks = CASTLE_PARTS.flat().filter(q => q.kind !== 'crown').map(q => [rect(x + q.b[0], y + q.b[1], x + q.b[2], y + q.b[3]), (q.kind === 'roof' ? q.y0 + q.rise * 0.6 : q.y1) / ART_HPX]);
  else if (bt === 'DOCK') { const F = dockFrame(e), L = DOCK_LAY, R = r => { const q = F.R(r); return rect(x + q[0], y + q[1], x + q[2], y + q[3]); };   // (its decks, low; the hut on them)
    blocks = L.decks.map(d => [R(d.r), L.y]).concat(e.complete === false ? [] : [[R(L.house), L.y + L.wallH + L.rise * 0.6]]); }
  else if (isTowerBtype(bt)) blocks = [[rect(x + 0.5 - 0.27, y + 0.5 - 0.27, x + 0.5 + 0.27, y + 0.5 + 0.27), 1.1]];   // (its shaft: narrower than its tile)
  else if (isWallBtype(bt)) blocks = wallShadowBlocks(e);
  else if (bt === 'GATE') {   // (log posts, as far as they stand; the door between)
    const dg = isDiagGate(e) ? diagGateAt(x, y) : 0, s = dg === 1 ? -1 : 1, st = paleStage(e), PO = PALE.post, d = 2 / 32;
    const a = dg ? [[x + 0.5 - DIAG_POST, y + 0.5 - s * DIAG_POST], [x + 0.5 + DIAG_POST, y + 0.5 + s * DIAG_POST]] : [[x + 0.5, y + 0.5], [x + w - 0.5, y + h - 0.5]];
    blocks = a.map((q, i) => [q, paleLogAt(e, st, i, 0, PO.h, PO.tip, i)]).filter(q => q[1].h).map(([q, l]) => paleRound(...q, palePostR, l.h + l.tip / 2));
    if (!e.fell && (!st || st.left != null || st.up > 0.84)) { const l = Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1]), nx = (a[0][1] - a[1][1]) / l * d, ny = (a[1][0] - a[0][0]) / l * d; blocks.push([[[a[0][0] + nx, a[0][1] + ny], [a[1][0] + nx, a[1][1] + ny], [a[1][0] - nx, a[1][1] - ny], [a[0][0] - nx, a[0][1] - ny]], 16 / ART_HPX]); } }
  else if (isDiagGate(e)) {   // (on a slant: its posts turned, on the tile's corners)
    const s = diagGateAt(x, y) === 1 ? -1 : 1, a0 = [x + 0.5 - DIAG_POST, y + 0.5 - s * DIAG_POST], a1 = [x + 0.5 + DIAG_POST, y + 0.5 + s * DIAG_POST], q = 7 / 32 * Math.SQRT2, d = 2 / 32 * Math.SQRT1_2, post = ([u, v]) => [[[u - q, v], [u, v - q], [u + q, v], [u, v + q]], 28 / ART_HPX];
    blocks = [post(a0), post(a1), [[[a0[0] - s * d, a0[1] + d], [a0[0] + s * d, a0[1] - d], [a1[0] + s * d, a1[1] - d], [a1[0] - s * d, a1[1] + d]], 16 / ART_HPX]]; }
  else if (isGateBtype(bt)) {   // its two end posts, the door between (pov3d's wallModel: posts 14/32 wide, 28px tall; door 16px)
    const along = w >= h, n = Math.max(w, h), P = 7 / 32, d = 2 / 32, a0 = [x + 0.5, y + 0.5], a1 = along ? [x + n - 0.5, y + 0.5] : [x + 0.5, y + n - 0.5];
    blocks = [[rect(a0[0] - P, a0[1] - P, a0[0] + P, a0[1] + P), 28 / ART_HPX], [rect(a1[0] - P, a1[1] - P, a1[0] + P, a1[1] + P), 28 / ART_HPX],
      [along ? rect(a0[0], a0[1] - d, a1[0], a1[1] + d) : rect(a0[0] - d, a0[1], a1[0] + d, a1[1]), 16 / ART_HPX]]; }
  else blocks = [[rect(x, y, x + w, y + h), 0.6]];
  return blocks;
}
// A building's footprint as its selection takes it (both views' outline and click area), in tiles from its corner: the
// whole, but a Town Center's open front court — under neither awning — is the ground's, a Dock's berths the sea's, and a
// tower takes none (its shape).
function footParts(e, w, h){ if (isTowerBtype(e.btype)) return [];   // (a tower: its own shape alone, as a wall's)
  if (e.btype === 'DOCK' && e.complete) { const B = dockBerthTiles(e).map(([x, y]) => (x - e.x) + ',' + (y - e.y)), out = [];   // (its berths: the sea's)
    for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) if (!B.includes(x + ',' + z)) out.push([x, z, x + 1, z + 1]);
    return out; }
  if (e.btype !== 'TC') return [[0, 0, w, h]]; const m = w / 2;
  return [[0, 0, m, m], [m, 0, w, m], [0, m, m, h]]; }
// A wall piece's solid parts, as its model draws them (tile-centric: wallPiece, pov3d's wallArms): a stretch from its
// centre to each edge a wall-like neighbour stands at — on into a tower's or a gate's tile, to its post — and its post
// (none where a run passes straight through, bare). Heights from the art: a stretch 14px, a post 22px.
const ART_HPX = HALF_TW * Math.SQRT2 * Math.sqrt(3) / 2;   // (the art's vertical px per tile: pov3d's HPX)
const paleRound = (cx, cy, r, h) => [Array.from({ length: 8 }, (_, i) => [cx + r * Math.cos(i * Math.PI / 4), cy + r * Math.sin(i * Math.PI / 4)]), h / ART_HPX];
function wallShadowBlocks(e){
  if (e.btype === 'WALL') { const st = paleStage(e), L = paleLogs(e, _wlLike, getConnectedBuilding).out;   // (a palisade: its logs — whole, one strip a way out)
    if (st) return L.map(([u, v]) => [u, v, paleLogAt(e, st, u, v, PALE.h, PALE.tip)]).filter(q => q[2].h).map(([u, v, l]) => paleRound(e.x + 0.5 + u, e.y + 0.5 + v, paleR, l.h + l.tip / 2));
    const far = new Map(), r = paleR; for (const [u, v] of L) far.set(Math.sign(u) * 3 + Math.sign(v), [u, v]);
    return [...far.values()].map(([u, v]) => { const l = Math.hypot(u, v), a = l ? u / l * r : r, b = l ? v / l * r : 0, x = e.x + 0.5, y = e.y + 0.5;
      return [[[x - a - b, y - b + a], [x - a + b, y - b - a], [x + u + a + b, y + v + b - a], [x + u + a - b, y + v + b + a]], (PALE.h + PALE.tip / 2) / ART_HPX]; }); }
  const x = e.x, y = e.y, t = 9 / 64, out = [], sh = wallStopShift(_wlLike, getConnectedBuilding, x, y, t);
  const cx = x + 0.5 + (sh ? sh.dx * sh.o : 0), cy = y + 0.5 + (sh ? sh.dy * sh.o : 0);   // (the post's centre; the stretches from there)
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = getConnectedBuilding(x + dx, y + dy), like = isWallLike(n);
    // (a tower's or a gate's: on to its post; what it stops against: to that face — or, its post out there, none)
    if (sh && dx === sh.dx && dy === sh.dy) continue;
    const st = like ? -1 : _wlStop(x, y, dx, dy), r = like ? (n.btype === 'WALL' ? paleFace(false) : isWallBtype(n.btype) ? 0.5 : 0.75) : st >= 0 ? 0.5 + st : 0;
    if (!r) continue;
    const ex = cx + dx * r, ey = cy + dy * r;
    out.push([[[Math.min(cx, ex) - (dy ? t : 0), Math.min(cy, ey) - (dx ? t : 0)], [Math.max(cx, ex) + (dy ? t : 0), Math.min(cy, ey) - (dx ? t : 0)],
      [Math.max(cx, ex) + (dy ? t : 0), Math.max(cy, ey) + (dx ? t : 0)], [Math.min(cx, ex) - (dy ? t : 0), Math.max(cy, ey) + (dx ? t : 0)]], 14 / ART_HPX]); }
  for (const [dx, dy] of WALL_SLANTS) { if (!wallDiag(_wlLike, x, y, dx, dy)) continue;   // (corner to corner: to the tile's corner, or on to a tower's or a stone wall's post)
    const n = getConnectedBuilding(x + dx, y + dy), r = n.btype === 'WALL' ? paleFace(true) : isWallBtype(n.btype) ? 0.5 : isDiagGate(n) ? 1 - DIAG_POST : 0.8, q = t * Math.SQRT1_2; const ax = -dy * q, ay = dx * q, ex = cx + dx * r, ey = cy + dy * r; out.push([[[cx + ax, cy + ay], [cx - ax, cy - ay], [ex - ax, ey - ay], [ex + ax, ey + ay]], 14 / ART_HPX]); }
  if (_wlTurned(x, y) && !_wlBare(x, y)) { const q = t * Math.SQRT2; out.push([[[cx - q, cy], [cx, cy - q], [cx + q, cy], [cx, cy + q]], 22 / ART_HPX]); }
  else if (!_wlBare(x, y)) out.push([[[cx - t, cy - t], [cx + t, cy - t], [cx + t, cy + t], [cx - t, cy + t]], 22 / ART_HPX]);
  return out.length ? out : [[[[cx - t, cy - t], [cx + t, cy - t], [cx + t, cy + t], [cx - t, cy + t]], 22 / ART_HPX]];
}
// The convex hull of points [x, y] (monotone chain), in order round it.
function convexHull(pts){
  const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of P) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  lo.pop(); up.pop(); return lo.concat(up);
}
function buildingShadowPath(e){
  const b = BLDGS[e.btype], fw = e.w !== undefined ? e.w : b.w, fh = e.h !== undefined ? e.h : b.h;
  const c = groundToScreen(e.x + fw / 2, e.y + fh / 2); if (isOffscreen(c.sx, c.sy, buildingCullMargin(fw, fh))) return;
  for (const poly of buildingShadowPolys(e)) { poly.forEach(([u, v], i) => { const q = groundToScreen(u, v); i ? X.lineTo(q.sx, q.sy) : X.moveTo(q.sx, q.sy); }); X.closePath(); }
}

// Art that only changes with a few known inputs (a farm's standing crop, a camp's ore heap) baked once into an offscreen
// canvas at the device scale and blitted after — the trees' approach (_treeArt). One bake per owner (a WeakMap: never
// a field on a sim object), redone when its key changes. (l, t, w, h): the art's box about its anchor (ax, ay), logical
// px; draw(ox, oy) paints it anchored there. Not for the ghost/mask passes (no owner state, silhouettes).
const _bakes = new WeakMap();
// The Town Center, drawn from pov3d's MODELS.TC geometry — world tiles across, art px up — projected into the keep's
// authored frame (sx, sy: its top corner; tcS: its scale). Dark a plank keep, Feudal plaster over stone between two timber
// rings, Castle stone with lighter corner stones, shields and merlons. part: 'back' (keep, the frame and goods
// under the cloth) / 'front' (the awnings, the flag) / null (both).
function drawTC2D(e, sx, sy, tcS, part, a, tc, tcD, darken){
  const W = e.w || 4, mid = W / 2, s = HALF_TW / tcS, U = HALF_TW * Math.SQRT2 * Math.sqrt(3) / 2 / tcS;   // px a tile across, px a world unit up
  const Q = (x, h, z) => [sx + (x - z) * s, sy + (x + z) * s / 2 - h];
  const dk = c => darken ? darkenColor(c) : c, wood = a === 0;
  const cOut = a >= 1 ? 0.1 : 0;   // (the cloths hang from under the beam round the keep: from its outer face, Feudal on)
  const st = siteStage(e), keepH = 74, hK = a === 1 ? 40 : 36, hO = 30, rimW = mid * 10 / 96 * (a === 1 ? 0.6 : 1), rimD = 5, F = keepH - rimD;
  const path = (pts, closed = true) => { X.beginPath(); pts.forEach((p, i) => i ? X.lineTo(p[0], p[1]) : X.moveTo(p[0], p[1])); if (closed) X.closePath(); };
  const fill = (pts, c) => { path(pts); X.fillStyle = c; X.fill(); };
  const ink = (pts, closed = true, c = '#000', w = 1.3) => { path(pts, closed); X.strokeStyle = c; X.lineWidth = w; X.lineJoin = 'round'; X.stroke(); };
  const SEAM = 'rgba(0,0,0,0.13)', WIN_H = [54, 57, 58];   // (each age's windows: the middle of the wall that shows)
  // the two front faces: 'L' (z = mid, u along x; lit) and 'R' (x = mid, u along z); o: proud of the face (tiles)
  const onF = (f, u, h, o = 0) => f === 'L' ? Q(u, h, mid + o) : Q(mid + o, h, u);
  const quad = (f, u0, u1, h0, h1, o = 0) => [onF(f, u0, h0, o), onF(f, u1, h0, o), onF(f, u1, h1, o), onF(f, u0, h1, o)];
  // an axis box's three seen faces (+z cL, +x cR, top cT); line 'hull' (its silhouette), 'ink' (every edge) or null
  const box = (x0, z0, x1, z1, h0, h1, cL, cR, cT, line = 'hull') => {
    const a0 = Q(x0, h0, z1), b0 = Q(x1, h0, z1), c0 = Q(x1, h0, z0), a1 = Q(x0, h1, z1), b1 = Q(x1, h1, z1), c1 = Q(x1, h1, z0), d1 = Q(x0, h1, z0);
    fill([a0, b0, b1, a1], dk(cL)); fill([b0, c0, c1, b1], dk(cR)); fill([a1, b1, c1, d1], dk(cT || cL));
    if (line) ink([a0, b0, c0, c1, d1, a1], true, '#000', 1.1);
    if (line === 'ink') { ink([a1, b1, c1], false, '#000', 1.1); ink([b0, b1], false, '#000', 1.1); }
  };
  // a ring band round the keep, 0.1 proud (the 3D's ringBeam: the cloths' beam, the Feudal top plate): its two front sides
  // (the back ones hide behind the keep); topAll: its whole top shows (at the keep's top, seen from above), else the near one
  const ringBand = (y0, y1, [cL, cR, cT], topAll) => { const o = 0.1;
    const outer = [Q(-o, y1, -o), Q(mid + o, y1, -o), Q(mid + o, y1, mid + o), Q(-o, y1, mid + o)];
    // its outline as ONE closed stroke — foot, ends, the back edge round the corners — so its corners join evenly
    const sil = [Q(-o, y0, mid + o), Q(mid + o, y0, mid + o), Q(mid + o, y0, -o), Q(mid + o, y1, -o), Q(-o, y1, -o), Q(-o, y1, mid + o)];
    // (its top round the back corners too, but behind the keep above it — none at the keep's top: all of it shows)
    const clipKeep = () => { if (topAll) return; const d = a >= 2 ? 0.03 : 0, H = keepH + 8;   // (Castle: its corner piers, a hair proud, up past the merlons)
      X.beginPath(); X.rect(-1e4, -1e4, 2e4, 2e4); const k = [Q(-d, y1, mid + d), Q(mid + d, y1, mid + d), Q(mid + d, y1, -d), Q(mid + d, H, -d), Q(-d, H, -d), Q(-d, H, mid + d)];
      X.moveTo(...k[0]); for (const q of k.slice(1)) X.lineTo(...q); X.closePath(); X.clip('evenodd'); };
    X.save(); clipKeep(); fill(outer, dk(cT)); X.restore();
    box(mid, -o, mid + o, mid, y0, y1, cL, cR, cT, null); box(-o, mid, mid + o, mid + o, y0, y1, cL, cR, cT, null);   // its two front sides
    ink([Q(-o, y1, mid + o), Q(mid + o, y1, mid + o), Q(mid + o, y1, -o)], false); ink([Q(mid + o, y0, mid + o), Q(mid + o, y1, mid + o)], false);   // (its creases)
    X.save(); clipKeep(); ink(sil, true); X.restore();
  };


  // a standing round (a post, a barrel, a sack: r1 its top's radius), lit from the left, its silhouette inked; top: its
  // lid's colour (null: hidden, under the cloth)
  const round = (cx, cz, r0, r1, h0, h1, col, top) => {
    const B = Q(cx, h0, cz), T = Q(cx, h1, cz), w0 = r0 * s * Math.SQRT2, w1 = r1 * s * Math.SQRT2, c = dk(col);
    const g = X.createLinearGradient(B[0] - w0, 0, B[0] + w0, 0); g.addColorStop(0, shadeHex(c, 1.12)); g.addColorStop(0.45, c); g.addColorStop(1, shadeHex(c, 0.72));
    X.beginPath(); X.moveTo(B[0] - w0, B[1]); X.ellipse(B[0], B[1], w0, w0 / 2, 0, Math.PI, 0, true); X.lineTo(T[0] + w1, T[1]); X.ellipse(T[0], T[1], w1, w1 / 2, 0, 0, Math.PI, true); X.closePath();
    X.fillStyle = g; X.fill(); X.strokeStyle = '#000'; X.lineWidth = 1.1; X.stroke();
    if (top) { X.beginPath(); X.ellipse(T[0], T[1], w1, w1 / 2, 0, 0, Math.PI * 2); X.fillStyle = dk(top); X.fill(); X.beginPath(); X.ellipse(T[0], T[1], w1, w1 / 2, 0, Math.PI, Math.PI * 2); X.strokeStyle = '#000'; X.stroke(); }
  };
  // a log (or a round beam) from p0 to p1 (world [x, y, z]), radius r: rounded by its light, its ends' outer halves inked.
  // o.cap: the end face's colour at the end turned to the camera; o.top/o.bot: ink that long edge (else a seam);
  // o.black: [t0, t1] stretches (0..1 along it) inked on both edges — where it runs out past a corner
  const rod = (p0, p1, r, col, o = {}) => {
    const A = Q(p0[0], p0[1] * U, p0[2]), B = Q(p1[0], p1[1] * U, p1[2]), L = Math.hypot(B[0] - A[0], B[1] - A[1]), d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L];
    let n = [-d[1], d[0]]; if (n[1] > 0) n = [-n[0], -n[1]];   // (the side toward the sky)
    const alongX = Math.abs(p1[0] - p0[0]) >= Math.abs(p1[2] - p0[2]), va = [0, -U * r], vb = alongX ? [-s * r, s * r / 2] : [s * r, s * r / 2];
    const ext = Math.hypot(va[0] * n[0] + va[1] * n[1], vb[0] * n[0] + vb[1] * n[1]), c = dk(col);
    const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], g = X.createLinearGradient(M[0] - n[0] * ext, M[1] - n[1] * ext, M[0] + n[0] * ext, M[1] + n[1] * ext);
    g.addColorStop(0, shadeHex(c, 0.68)); g.addColorStop(0.5, c); g.addColorStop(0.85, shadeHex(c, 1.13)); g.addColorStop(1, shadeHex(c, 1.05));
    const ell = (P, k) => { X.save(); X.transform(va[0] * k, va[1] * k, vb[0] * k, vb[1] * k, P[0], P[1]); X.moveTo(1, 0); X.arc(0, 0, 1, 0, Math.PI * 2); X.restore(); };
    X.beginPath(); ell(A, 1); X.fillStyle = g; X.fill(); X.strokeStyle = '#000'; X.lineWidth = 1.1; X.stroke();
    X.beginPath(); ell(B, 1); X.fill(); X.stroke();
    const up = (P, k) => [P[0] + n[0] * ext * k, P[1] + n[1] * ext * k], at = t => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
    fill([up(A, 1), up(B, 1), up(B, -1), up(A, -1)], g);
    ink([up(A, -1), up(B, -1)], false, o.bot ? '#000' : 'rgba(40,24,10,0.45)', o.bot ? 1.1 : 1);
    if (o.top) ink([up(A, 1), up(B, 1)], false, '#000', 1.1);
    for (const [t0, t1] of o.black || []) { ink([up(at(t0), 1), up(at(t1), 1)], false, '#000', 1.1); ink([up(at(t0), -1), up(at(t1), -1)], false, '#000', 1.1); }
    if (o.cap) { const P = p1[0] + p1[2] > p0[0] + p0[2] ? B : A; X.beginPath(); ell(P, 0.8); X.fillStyle = dk(o.cap); X.fill(); }
  };
  // a window in a front face: a dark opening, its sill and the jamb turned to the light seen inside, an inked frame
  const win = (f, uc, hc, w, h) => { return gWin((i, j) => onF(f, uc + (f === 'L' ? i : -i) / s, WIN_H[a] + j), w * s, 12, a >= 2 ? '#e4ddcc' : '#7d5a38', f === 'L' ? -1 : 1, darken);
  };
  // the keep's flat top: the rim round a recessed team deck (F), the far inner walls of the recess; rimC its colour
  const deckTop = (rimC, wallL, wallR) => {
    const R = [Q(0, keepH, 0), Q(mid, keepH, 0), Q(mid, keepH, mid), Q(0, keepH, mid)];
    fill(R, dk(rimC));
    const i0 = rimW, i1 = mid - rimW, O = [Q(i0, keepH, i0), Q(i1, keepH, i0), Q(i1, keepH, i1), Q(i0, keepH, i1)];
    X.save(); path(O); X.clip();
    fill([Q(i0, keepH, i0), Q(i1, keepH, i0), Q(i1, F, i0), Q(i0, F, i0)], dk(shadeHex(wallL, 0.78)));   // the far inner walls (z = i0 looks +z,
    fill([Q(i0, keepH, i0), Q(i0, keepH, i1), Q(i0, F, i1), Q(i0, F, i0)], dk(shadeHex(wallR, 0.78)));   // x = i0 looks +x), in the recess's shade
    const D = [Q(i0, F, i0), Q(i1, F, i0), Q(i1, F, i1), Q(i0, F, i1)], deck = dk(shadeHex(tc, 0.85));
    fill(D, deck); X.strokeStyle = 'rgba(0,0,0,0.16)'; X.lineWidth = 1; X.beginPath();
    for (let i = 1; i < 6; i++) { const t = i0 + (i1 - i0) * i / 6, p = Q(i0, F, t), q = Q(i1, F, t); X.moveTo(p[0], p[1]); X.lineTo(q[0], q[1]); }   // (boards along x)
    X.stroke();
    if (rimD > 1) fill([Q(i0, F, i0), Q(i1, F, i0), Q(i1, F, i0 + 0.22), Q(i0 + 0.22, F, i0 + 0.22), Q(i0 + 0.22, F, i1), Q(i0, F, i1)], 'rgba(0,0,0,0.13)');   // the far walls' shadow
    X.restore();
    ink([O[3], O[0], O[1]], false, SEAM, 1);   // (the far edges, where the rim drops to the walls: the near ones show no step)
  };
  // stone courses on a front face: light mortar seams, the joints staggered course to course
  const stone = (f, u0, u1, h0, h1, ch = 7, bw = 0.42, o = 0) => {
    { const L = f === 'L'; faceStones((u, v) => onF(f, L ? u0 + (u1 - u0) * u : u1 - (u1 - u0) * u, h0 + (h1 - h0) * v, o), (u1 - u0) * s * 1.12, h1 - h0, null, e.id + (L ? 1 : 2) + h0, darken, 8, 13); return; }
    X.save(); path(quad(f, u0, u1, h0, h1, o)); X.clip(); X.strokeStyle = SEAM; X.lineWidth = 1; X.beginPath();
    for (let h = h0, j = 0; h < h1; h += ch, j++) { const p = onF(f, u0, h, o), q = onF(f, u1, h, o); if (h > h0) { X.moveTo(p[0], p[1]); X.lineTo(q[0], q[1]); }
      for (let u = u0 + (j % 2 ? bw / 2 : 0) + bw * 0.5; u < u1; u += bw) { const m = onF(f, u, h, o), m2 = onF(f, u, Math.min(h + ch, h1), o); X.moveTo(m[0], m[1]); X.lineTo(m2[0], m2[1]); } }
    X.stroke(); X.restore();
  };

  // the garrison up on the deck: drawn after it, before the near parapet (logs, merlons) that stands in front of them
  const crew = () => { if (e.complete && e.garrison && e.garrison.length) drawRoofArchers2D(e, sx, sy, tcS, { top: keepH, inset: (mid - 2 * rimW) / mid, depth: rimD, hp: 5 }); };
  if (part !== 'front') {
    if (!st) { fill([Q(0, 0, 0), Q(mid, 0, 0), Q(mid, 0, mid), Q(0, 0, mid)], dk('#b7ad97')); ink([Q(0, 0, 0), Q(mid, 0, 0), Q(mid, 0, mid), Q(0, 0, mid)]); }   // the keep's paving

    { // (going up: its walls in a scaffold at their full thickness, their deck in them at the top — nothing dropped on — the cloths once they reach the beam)
      const sc = st ? siteScaffold(st, (x, z, h) => Q(x, h, z), [0, 0, mid, mid], keepH, SITE_WALLS, darken, U) : null, yT = (keepH + (a >= 2 ? 7 : 0)) * (st ? st.rise : 1), y = Math.min(keepH, yT), up = y >= keepH && !(st && st.ruin);   // (yT: with the Castle's merlons)
      const sY = hK - 0.02 * U, stoneAge = a >= 2;
      const wL = wood ? WOOD.plankL : stoneAge ? '#c7bea9' : '#f0e4c6', wR = wood ? WOOD.plankR : stoneAge ? '#a9a18f' : '#d6c9a8';
      const winU = wood ? [0.5] : stoneAge ? [0.27, 0.73] : [0.28, 0.72], winV = a === 1 ? 0.75 : 0.68, winW = (wood ? 8 : 6) / 32 * W / 3;
      const walls = () => {
      fill(quad('L', 0, mid, 0, keepH), dk(wL)); fill(quad('R', 0, mid, 0, keepH), dk(wR));
      if (!stoneAge) for (const f of ['L', 'R']) { const L = f === 'L', P = (u, v) => onF(f, L ? mid * u : mid - mid * u, keepH * v);
        if (wood) {   // (a big wall, kept plain: a few wide even boards, a post at each end)
          for (let i = 1; i < 7; i++) bpoly(facePatch(P, 0, 1, i / 7, i / 7 + 1.2 / keepH), bsh(0.13));
          for (const u of [0, 0.96]) bpoly(facePatch(P, u, u + 0.04, 0, 1), dk(BPOST[L ? 0 : 1])); }
        else { facePlaster(P, L ? AGE_WALLS[1].gl : AGE_WALLS[1].gr, darken); const y0 = sY, y1 = keepH - 5; for (const [u0, u1] of [[0, 0.05], [0.475, 0.525], [0.95, 1]]) fill(quad(f, mid * u0, mid * u1, y0, y1), dk(L ? WOOD.beam : shadeHex(WOOD.beam, 0.88))); } }
      if (stoneAge) { stone('L', 0, mid, 0, keepH); stone('R', 0, mid, 0, keepH); }
      
      { const s0 = eaveShade(0.26), pq = rimW;
        if (a === 1) for (const f of ['L', 'R']) fill(quad(f, 0, mid, keepH - 11.5, keepH - 6), s0);   // (under the top plate)
        if (a >= 2) { fill(quad('L', pq, pq + 0.1, hK + 6, keepH), s0); fill(quad('R', mid - pq - 0.1, mid - pq, hK + 6, keepH), s0); } }
      if (a === 1) {   // the stone ground storey, a hair proud, up to where the cloths meet the keep
        const d = 0.012; fill(quad('L', -d, mid + d, 0, sY, d), dk('#cfc6b3')); fill(quad('R', -d, mid + d, 0, sY, d), dk('#b2aa98'));   // (its top: a hair's lip under the storey above)
        ink([Q(-d, sY, mid + d), Q(-d, 0, mid + d), Q(mid + d, 0, mid + d), Q(mid + d, 0, -d), Q(mid + d, sY, -d)], false); ink([Q(-d, sY, mid + d), Q(mid + d, sY, mid + d), Q(mid + d, sY, -d)], false);   // (its back edges hide behind the storey above)
        stone('L', -d, mid + d, 0, sY, 7, 0.42, d); stone('R', -d, mid + d, 0, sY, 7, 0.42, d);
      }
      // the windows: two a face (Dark: one, between its studs)
      for (const f of ['L', 'R']) for (const u of winU) win(f, mid * u, keepH * winV, winW, 14);
      // the outline of the walls (the box's silhouette and its front corner)
      ink([Q(0, 0, mid), Q(mid, 0, mid), Q(mid, 0, 0), Q(mid, keepH, 0), Q(0, keepH, 0), Q(0, keepH, mid)]);
      softEdge(Q(mid, 0, mid), Q(mid, keepH, mid));
      if (stoneAge) {   // a team shield centred on each face: the team's colour, gold quarters
        const w = 8 / U, h = 10, y0 = (WIN_H[2]) - h / 2;
        for (const f of ['L', 'R']) { const c = mid / 2, o = 0.012;
          fill(quad(f, c - w / 2, c + w / 2, y0, y0 + h, o), dk(f === 'L' ? tc : tcD));
          fill(quad(f, c, c + w / 2, y0 + h / 2, y0 + h, o), dk(f === 'L' ? '#e6c34a' : '#c9a838')); fill(quad(f, c - w / 2, c, y0, y0 + h / 2, o), dk(f === 'L' ? '#e6c34a' : '#c9a838')); }
      }
      };
      if (sc) sc(true);
      if (y > 0) {
      if (!up) siteShell((x, z, h) => Q(x, h, z), [0, 0, mid, mid], y, { H: keepH, th: rimW, L: wL, Rt: wR, cap: wood ? '#c8a878' : stoneAge ? '#cdc4b0' : '#e6dcc6',
        skin: wood ? 'wood' : stoneAge ? 'stone' : (P, W, H) => { const k = sY / H, S = (u, v) => P(u, v * k); bpoly(facePatch(S, 0, 1, 0, 1), dk('#c4bba8')); faceStones(S, W, sY, null, 5, darken, 8, 13); bpoly(facePatch(P, 0, 1, k, 1), dk('#6e5040')); for (let i = 1; i < 4; i++) bpoly(facePatch(P, 0, 1, k + (1 - k) * i / 4, k + (1 - k) * i / 4 + 1.1 / H), bsh(0.2)); },
        wins: winU.map(u => { const w = winW / mid / 2, h = keepH * winV; return [u - w, u + w, (h - 7) / keepH, (h + 7) / keepH]; }), bare: true, jag: st.jag }, darken, walls); else walls();
      // the top: a plate round it (Feudal), the rim round the recessed deck (Castle plain stone)
      const mH = yT - keepH, q = rimW - 0.03, pd = 0.025, foot = Math.min(keepH, yT);
      const pier = (cx, cz) => { const ux = cx ? -1 : 1, uz = cz ? -1 : 1;   // a corner pier, a little proud of both walls, up through the corner merlon
        const x0 = Math.min(cx - ux * pd, cx + ux * q), x1 = Math.max(cx - ux * pd, cx + ux * q), z0 = Math.min(cz - uz * pd, cz + uz * q), z1 = Math.max(cz - uz * pd, cz + uz * q);
        // its faces as far as they show: a side face turned inward runs inside the keep below the rim, so only its
        // proud sliver shows there (above the rim, beside the merlons, all of it)
        const top = yT, inX = x1 < mid - 1e-6, inZ = z1 < mid - 1e-6, cL = '#e4ddcc', cR = '#c6bfae';
        const back = inX && inZ, h0 = back ? foot : 0;   // (the far pier: only its top, above the rim)
        const fL = inZ && !back ? [Q(mid, 0, z1), Q(x1, 0, z1), Q(x1, top, z1), Q(x0, top, z1), Q(x0, foot, z1), Q(mid, foot, z1)] : [Q(x0, h0, z1), Q(x1, h0, z1), Q(x1, top, z1), Q(x0, top, z1)];
        const fR = inX && !back ? [Q(x1, 0, mid), Q(x1, 0, z1), Q(x1, top, z1), Q(x1, top, z0), Q(x1, foot, z0), Q(x1, foot, mid)] : [Q(x1, h0, z1), Q(x1, h0, z0), Q(x1, top, z0), Q(x1, top, z1)];
        const sil = back ? [Q(x0, h0, z1), Q(x1, h0, z1), Q(x1, h0, z0), Q(x1, top, z0), Q(x0, top, z0), Q(x0, top, z1)]
          : inX ? [Q(x0, 0, z1), Q(x1, 0, z1), Q(x1, 0, mid), Q(x1, foot, mid), Q(x1, foot, z0), Q(x1, top, z0), Q(x0, top, z0), Q(x0, top, z1)]
          : inZ ? [Q(mid, 0, z1), Q(x1, 0, z1), Q(x1, 0, z0), Q(x1, top, z0), Q(x0, top, z0), Q(x0, top, z1), Q(x0, foot, z1), Q(mid, foot, z1)]
          : [Q(x0, 0, z1), Q(x1, 0, z1), Q(x1, 0, z0), Q(x1, top, z0), Q(x0, top, z0), Q(x0, top, z1)];
        return { k: x0 + z0 + q, f: () => { fill(fL, dk(cL)); fill(fR, dk(cR)); fill([Q(x0, top, z1), Q(x1, top, z1), Q(x1, top, z0), Q(x0, top, z0)], dk('#ece6d8'));
          if (!inZ) { X.save(); path(fL); X.clip(); stone('L', x0, x1, 0, top, 9, 0.3, z1 - mid); X.restore(); }
          if (!inX) { X.save(); path(fR); X.clip(); stone('R', z0, z1, 0, top, 9, 0.3, x1 - mid); X.restore(); }
          ink(sil, true, '#000', 1.1); } }; };
      const crown = () => {
      if (a === 1) ringBand(keepH - 6, keepH, ['#5e4330', '#4d3727', '#7a5a40'], true);   // (its top the rim's planks: one band round the deck)   // Feudal: the storey framed by a plate round its top (the 3D's)
      if (stoneAge) pier(0, 0).f();   // (the far one: the deck hides all but its top)
      if (stoneAge) deckTop('#cdc4b0', '#cdc4b0', '#b3ab98'); else if (wood) deckTop('#c8a878', WOOD.plankL, WOOD.plankR); else deckTop('#7a5a40', '#7a5a40', '#664a34');
      crew();
      if (a !== 1) ink([Q(0, keepH, mid), Q(mid, keepH, mid), Q(mid, keepH, 0)], false);   // (Feudal: the top plate covers this edge)
      if (stoneAge) {   // merlons on the rim, one piece with the walls (no seam at their foot), and the corner piers rising through
        // the corner ones; drawn back to front
        const parts = [];
        if (mH > 0.5) for (const m of [1, 2]) { const t = (mid - rimW) * m / 3; parts.push([t, 0], [0, t], [t, mid - rimW], [mid - rimW, t]); }
        const all = parts.map(([x0, z0]) => ({ k: x0 + z0 + rimW, f: () => {
          const x1 = x0 + rimW, z1 = z0 + rimW, a0 = Q(x0, keepH, z1), b0 = Q(x1, keepH, z1), c0 = Q(x1, keepH, z0), a1 = Q(x0, keepH + mH, z1), b1 = Q(x1, keepH + mH, z1), c1 = Q(x1, keepH + mH, z0), d1 = Q(x0, keepH + mH, z0);
          const lC = z1 >= mid - 1e-6 ? wL : '#cdc4b0', rC = x1 >= mid - 1e-6 ? wR : '#b3ab98';   // (an outer face is the wall's own)
          fill([a0, b0, b1, a1], dk(lC)); fill([b0, c0, c1, b1], dk(rC)); fill([a1, b1, c1, d1], dk('#d9d1bf'));
          ink([a0, a1, d1, c1, c0], false); ink([a1, b1, c1], false); ink([b0, b1], false); } }));
        for (const [cx, cz] of [[mid, 0], [0, mid], [mid, mid]]) all.push(pier(cx, cz));
        all.sort((p, q2) => p.k - q2.k).forEach(p => p.f());
      } };
      if (up) crown(); else if (st.ruin) crumblePiece(st.ruin, 0.99, crown); else if (stoneAge) for (const [cx, cz] of [[0, 0], [mid, 0], [0, mid], [mid, mid]]) pier(cx, cz).f();
      { const d = a >= 2 ? 0.025 : a === 1 ? 0.012 : 0, front = h => [Q(-d, 0, mid + d), Q(mid + d, 0, mid + d), Q(mid + d, 0, -d), Q(mid + d, h, -d), Q(mid + d, h, mid + d), Q(-d, h, mid + d)];
        if (!st || (wood ? !st.bare(0.47) : y >= hK + 6)) fill(front(hK - 1.75), bsh(0.24));   // (under the cloths, or the beam they hang from)
         if (y >= 6) fill(front(6), bsh(0.12)); }
      }
      // the beam each cloth hangs from, along the wall (Feudal a timber, Castle a stone ledge)
      if (!wood && y >= hK + 6) {
      ringBand(hK, hK + 6, a === 1 ? ['#5e4330', '#4d3727', '#6e5040'] : ['#d8d0bd', '#bab29f', '#e2dbca'], false);
      }
      if (sc) sc(false);
    }

    // Under each cloth: posts at its eave corners (its frame taken to run just under the cloth), the goods
    // lined along the eave (the ground under the cloth stays free to walk); back to front
    const C = TC_CANVAS, soft = 0.45, run = W - mid - cOut;
    const under = (dd, uu) => { const t = (dd - cOut) / run, u = uu / mid, c = (u * C.n) % 1; return hK + (hO - hK) * t - (C.sag * soft * 4 * t * (1 - t) + C.fold * t * (2 - t) * Math.sin(Math.PI * c) + C.drape * soft * 4 * u * (1 - u) * t * t) - C.thick * 0.6; };
    const pi = 0.09, ps = 0.045, postC = '#5e4632';
    const items = [];
    for (const side of [0, 1]) {   // 0: the right cloth (x past the keep), 1: the left (z past it); P(along the eave, out from the keep)
      const P = (v, w2) => side ? [v, w2] : [w2, v], L = mid - 2 * pi - 0.5, G = t => P(pi + 0.25 + L * t, W - 0.32);
      const add = (xz, f) => items.push({ k: xz[0] + xz[1], f }), stand = (xz, h, f) => add(xz, () => sitePost(st, tcPostWhen(...xz), Q(xz[0], 0, xz[1])[1] + 4, h, f));   // (stand: a post, h px tall)
      if (a >= 2) for (const v of [pi, mid - pi]) { const [px, pz] = P(v, W - pi); stand([px, pz - 0.01], hO, () => box(px - 0.08, pz - 0.08, px + 0.08, pz + 0.08, 0, 0.16 * U, '#d6cdbb', '#b8b0a0', '#e0d8c8', 'hull')); }
      for (const v of [pi, mid - pi]) { const [px, pz] = P(v, W - pi); stand([px, pz], hO, () => round(px, pz, ps, ps, a >= 2 ? 0.16 * U : 0, under(W - mid - pi, v) + 1, postC, null)); }   // (each up into the cloth where it stands; Castle: from its plinth's top)
      // the goods
      const barrel = t => { const [x, z] = G(t); add([x, z], () => round(x, z, 0.13, 0.13, 0, 0.31 * U, '#a9804e', '#c9a273')); };
      const sack = (t, col) => { const [x, z] = G(t); add([x, z], () => round(x, z, 0.14, 0.075, 0, 0.24 * U, col, shadeHex(col, 1.05))); };
      const crate = (t, h = 0.27) => { const [x, z] = G(t); add([x, z], () => box(x - h / 2, z - h / 2, x + h / 2, z + h / 2, 0, h * U, '#c9a26e', '#a8834f', '#dbb987', 'hull')); };
      { const put = (v, f) => { const [x, z] = P(v, W - 0.4); add([x, z], () => sitePiece(st, 0.22 + v * 0.17, () => f(...Q(x, 0, z), x, z), true)); };
        if (!side) { put(0.34, (x, y) => gCask(x, y, 7, 14.5, darken)); put(0.76, (x, y) => gCask(x, y, 7, 14.5, darken)); put(1.18, (x, y) => wood ? gSack(x, y, 7, 11, '#e3d3a8', darken) : gAnvil(x, y, darken)); }
        else { if (wood) put(0.44, (X0, Y0, x, z) => { const r = 4.2, R = r / U; for (const [dz, h] of [[-R, r], [R, r], [0, r * (1 + Math.sqrt(3))]]) gLog(Q(x - 0.27, h, z + dz), Q(x + 0.27, h, z + dz), r, darken, '#8a5a3a'); });
          else { put(0.38, (x, y) => gCrate(x, y, 5.8, 5.8, 11, darken)); put(0.82, (x, y) => gCrate(x, y, 4.6, 4.6, 8.6, darken)); }
          put(1.19, (x, y) => gSack(x, y, 7, 11, '#c9a46a', darken)); }
        continue; }
      if (!side) { barrel(0); barrel(0.3); sack(0.62, '#e3d3a8');
        if (a >= 1) { const [x, z] = G(1); add([x, z], () => { round(x, z, 0.09, 0.09, 0, 0.14 * U, '#7a5a3a', '#94714c'); box(x - 0.05, z - 0.11, x + 0.05, z + 0.11, 0.14 * U, 0.21 * U, '#4d5257', '#3b3f43', '#61676d', 'hull'); }); }
        else barrel(1); }
      else { if (wood) { const [x, z] = G(0.2); add([x, z], () => { for (const [dy, dz] of [[0.06, -0.1], [0.06, 0.01], [0.06, 0.12], [0.15, -0.045], [0.15, 0.065]]) rod([x - 0.24, dy, z + dz], [x + 0.24, dy, z + dz], 0.055, '#9c7046', { cap: '#d9b98a', top: true, bot: true }); }); }
        else { crate(0); crate(0.3, 0.22); }
        sack(0.65, '#c9a46a'); sack(1, '#e3d3a8'); }
    }
    items.sort((p, q2) => p.k - q2.k).forEach(it => it.f());
  }
  if (part !== 'back') {
    for (const o of [-1, 1]) sitePiece(st, 0.47 + (o > 0 ? 0.03 : 0), () => drawTCAnnexRoof(sx, sy, o, tc, tcD, darken, { hK, hO, soft: 0.45, out: [o * s * cOut, s * cOut / 2] }));
    if (e.complete && flagStands(st)) drawWavingFlag(sx, sy, F - 26, dk(tc), dk(tcD), a >= 2 ? keepH + 28 - F : 42);
  }
}
// A TC's garrisoned villagers up on its keep (render-units' roofCrew: where each stands, walking, aiming), as
// drawPerson2D figures — each villager's own look with a bow — in the keep's authored frame (sx, sy: its top corner;
// tcS: its scale), the front parapet hiding their legs. Viewer-only.
const roofFigs2D = new WeakMap();
function drawRoofArchers2D(e, sx, sy, tcS, deck = { top: 60, inset: 38 / 48, depth: 5, hp: 5 }){   // deck: the keep top's height, the floor's inset and drop, the parapet over it (art px)
  const R = roofCrew(e), cd = e.atkCooldown || 0;
  if (R.down) return;   // (inside the keep: the 2D's keep stands whole, so out of sight)
  let figs = roofFigs2D.get(e); if (!figs) roofFigs2D.set(e, figs = []);
  // the keep floor's diamond (the recess: inset 38/48, dropped 5), u along world x, v along world y
  const rcx = sx, rcy = sy + 24 - deck.top, ins = ([x, y]) => [rcx + (x - rcx) * deck.inset, rcy + (y - rcy) * deck.inset + deck.depth];
  const N = ins([sx, rcy - 24]), E = ins([sx + 48, rcy]), S = ins([sx, rcy + 24]), W = ins([sx - 48, rcy]);
  const at = (u, v) => [N[0] + u * (E[0] - N[0]) + v * (W[0] - N[0]), N[1] + u * (E[1] - N[1]) + v * (W[1] - N[1])];
  const order = R.figs.map((f, i) => i).sort((a, b) => (R.figs[a].u + R.figs[a].v) - (R.figs[b].u + R.figs[b].v));   // back to front
  X.save();
  const hp = deck.hp;   // the parapet's top over the floor: what stands behind it below that line is hidden
  X.beginPath(); X.moveTo(W[0], W[1] - hp); X.lineTo(S[0], S[1] - hp); X.lineTo(E[0], E[1] - hp); X.lineTo(E[0], E[1] - 200); X.lineTo(W[0], W[1] - 200); X.closePath(); X.clip();
  for (const i of order) {
    const c = R.figs[i], vil = entitiesById.get(e.garrison[i]);
    let f = figs[i]; if (!f) figs[i] = f = { id: -1e6 - e.id * 16 - i, type: 'unit', utype: 'archer', __civ: true, path: [], facing: 1, hp: 1 };
    Object.assign(f, { lookId: vil ? vil.id : f.id, team: e.team, female: !!(vil && vil.female), x: c.x, y: c.y, dir: c.hd / (Math.PI / 4), atkCooldown: R.firing && !c.moving ? cd : 0, target: R.firing && !c.moving ? e.id : null });
    f.path = c.moving ? [{ x: c.x, y: c.y }] : [];   // (walking along the parapet)
    const [px, py] = at(c.u, c.v);
    X.save(); X.translate(px, py); X.scale(UNIT_SCALE / tcS, UNIT_SCALE / tcS); drawPerson2D(f); X.restore();
  }
  X.restore();
}
// A Castle's garrison figure (render-units' castleYard) for drawPerson2D, its look the garrisoned villager's: up a
// tower, with a bow (drawRoofArchers2D's), loosing with the volleys
const yardFigs2D = new WeakMap();
// A barracks' yard spearman (barracksCrew, render-units) drawn by the 2D person rig: a stand-in unit at his spot, on his
// clock — walking, thrusting (his reload set so the swing lands on his t), or falling (his age as a corpse's)
const yardSpear2D = new WeakMap();
function drawYardSpear2D(c, f){
  let o = yardSpear2D.get(f); if (!o) yardSpear2D.set(f, o = { id: -3e7 - c.e.id * 4 - f.i, type: 'unit', utype: 'spearman', path: [], facing: 1, hp: 1, carrying: 0 });
  Object.assign(o, { team: c.team, x: f.x - 0.5, y: f.z - 0.5, dir: f.hd / (Math.PI / 4), __deathAge: f.kind === 'die' ? f.t : undefined, path: [] });
  o.__act = f.kind === 'die' ? null : { kind: f.kind, t: f.t, opt: { unit: 'spearman', eq: soldierGear(o) } };
  const p = mapToScreen(o.x, o.y), px = Math.round(p.sx), py = Math.round(p.sy + HALF_TH);
  if (f.kind !== 'die') drawUnitShadow(o, px, py);   // (a unit's own shadow, where he is drawn: no group spread, unitFootScreen's)
  X.save(); X.translate(px, py); X.scale(UNIT_SCALE, UNIT_SCALE); drawPerson2D(o); X.restore();   // (a unit's size, where he stands)
}
function castleYardFig2D(e, f, Y){
  let figs = yardFigs2D.get(e); if (!figs) yardFigs2D.set(e, figs = new Map());
  let o = figs.get(f.id); if (!o) figs.set(f.id, o = { id: -1e7 - f.id, type: 'unit', path: [], facing: 1, hp: 1, carrying: 0 });   // (its own drawn state: not the parked villager's)
  const shoot = f.top && Y.firing;
  Object.assign(o, { lookId: f.id, utype: f.top ? 'archer' : 'villager', __civ: f.top, team: e.team, female: f.female, x: e.x - 0.5 + f.u, y: e.y - 0.5 + f.v, dir: f.hd / (Math.PI / 4),
    atkCooldown: shoot ? e.atkCooldown || 0 : 0, target: shoot ? e.id : null });
  o.path = f.moving ? [{ x: o.x, y: o.y }] : [];
  return o;
}
// A farm's standing wheat, in the wind (its field baked without it: drawBaked). The 3D's sway (pov3d's wheat shader):
// a stalk's own plus a gust rolling over the field, by its spot in the world, on the animation clock — its top led
// 0.29·wave·height px aside. Each sheaf a cached sprite (by tone and height: all the clump's shape), sheared for its
// lean and the wind; the sheaf coming up on a field being sown also scaled from its foot.
const _farmWheat = new WeakMap(), _wheatSprites = new Map(); let _wheatSc = 0;
const WHEAT_SPR = { w: 26, h: 22, ox: 13, oy: 19 };   // (art px; the foot at ox, oy)
function wheatSprite(n, fseed, darken, sc){
  const k = (n % 2) + '|' + ((n * 3 + fseed) % 3) + '|' + (darken ? 1 : 0); let c = _wheatSprites.get(k); if (c) return c;
  c = document.createElement('canvas'); c.width = Math.ceil(WHEAT_SPR.w * sc); c.height = Math.ceil(WHEAT_SPR.h * sc);
  const x = c.getContext('2d'); x.scale(sc, sc);
  const gold = col => darken ? darkenColor(col) : col, lean = (((n * 13 + fseed) % 5) - 2) * 0.55, px = WHEAT_SPR.ox, py = WHEAT_SPR.oy;
  const clump = wheatClump(n, fseed).sort((a, b) => b.z - a.z).map(s => ({ ...s, tx: s.tx - lean })), [E0, E1] = WHEAT_EAR;
  x.lineWidth = 1; x.lineCap = 'round';
  for (const t of [0, 1]) { x.strokeStyle = gold(WHEAT_GOLD.stalk[t]); x.beginPath(); for (const s of clump) if (s.tone === t) { x.moveTo(px + s.bx, py); x.lineTo(px + s.tx, py - s.h); } x.stroke(); }
  for (const s of clump) { const a = Math.atan2(s.tx - s.bx, s.h);
    x.fillStyle = gold(WHEAT_GOLD.ear[s.tone]); x.beginPath(); x.ellipse(px + s.tx + Math.sin(a) * E1 * 0.8, py - s.h - Math.cos(a) * E1 * 0.8, E0, E1, a, 0, Math.PI * 2); x.fill(); }
  _wheatSprites.set(k, c); return c;
}
// Who stands among a farm's wheat this frame (render.js, before drawing): their feet, by farm — the stalks part round them
const _wheatWalkers = new Map(), _farmWheatAt = new WeakMap(); let _wheatFrame = 0;
// the farms whose sheaves might stand about a foot: its tile's, and the ones beside it (sheaves reach a tile edge)
function farmsAboutFoot(f, out){ const rx = Math.round(f.wx), ry = Math.round(f.wy); out.length = 0;
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]]) { const fm = buildingAtTile(rx + dx, ry + dy, b => b.btype === 'FARM'); if (fm && !out.includes(fm)) out.push(fm); } return out; }
function wheatWalkersFrame(list){
  _wheatWalkers.clear(); _wheatFrame++; const near = [];
  for (const e of list) { if (e.type !== 'unit' || e.garrisonedIn || e.hp <= 0 || dragonAloft(e)) continue;
    const f = unitFootScreen(e); for (const fm of farmsAboutFoot(f, near)) { let a = _wheatWalkers.get(fm); if (!a) _wheatWalkers.set(fm, a = []); a.push(f); } }
}
// After a unit is drawn: the sheaves standing just in front of its feet, again, over its legs (as it wades through)
function wheatOverUnit(e){
  if (window._maskDraw || !_wheatWalkers.size) return;
  const f = unitFootScreen(e), near = farmsAboutFoot(f, []);
  for (const fm of near) { const at = _farmWheatAt.get(fm); if (at && at.frame === _wheatFrame) drawFarmWheat(fm, at.sx, at.sy, at.darken, f); }
}
function drawFarmWheat(e, sx, sy, darken, over){
  const L = _farmWheat.get(e); if (!L || !L.length) return;
  if (!over) _farmWheatAt.set(e, { sx, sy, darken, frame: _wheatFrame });
  const walkers = _wheatWalkers.get(e), R = 14.5;   // (R: 0.32 tile, the 3D's push reach, in px with the iso squash undone)
  const sc = Math.ceil(ZOOM * (window.devicePixelRatio || 1)); if (sc !== _wheatSc) { _wheatSprites.clear(); _wheatSc = sc; }
  const M = X.getTransform(), fseed = e.x * 7 + e.y * 13, N = FARM_CROP_ROWS.length * FARM_CROP_COLS, sp = farmSprout(e), at = animTick, w = e.w || 2, h = e.h || 2;
  for (const q of L) {
    const g = sp && (q.n * 7 + fseed) % N === sp.k ? sp.g : 1; if (g < 0.03) continue;
    const bx = sx + q.dx, by = sy + q.dy;
    if (over && !(by > over.y && by - over.y < 13 && Math.abs(bx - over.x) < 12)) continue;   // (over a unit: only the sheaves before its legs)
    const H = 7.5 + (((q.n * 3 + fseed) % 3) - 1) * 0.8, lean = (((q.n * 13 + fseed) % 5) - 2) * 0.55;
    const wx = e.x + w * farmSheafU(q.ri, q.i), wz = e.y + h * FARM_CROP_ROWS[q.ri];
    const wave = Math.sin(at * 0.05 + wx * 2.3 + wz * 1.7) * 0.35 + Math.max(0, Math.sin(at * 0.03 - (wx - wz) * 1.6)) * 0.9;
    let push = 0;   // a unit among the stalks: they lean away from it (as the 3D's), never folding flat
    if (walkers) for (const f of walkers) { const ddx = bx - f.x, ddy = (by - f.y) * 2, d = Math.hypot(ddx, ddy); if (d < R && d > 0.01) push += ddx / d * Math.min((1 - d / R) * 1.6, 0.55) * H; }
    const k = -(lean + 0.294 * wave * H + push) / H, px = bx, py = by;   // (the shear: its top led lean + sway + push aside)
    X.setTransform(M.a * g, M.b * g, (M.a * k + M.c) * g, (M.b * k + M.d) * g, M.a * px + M.c * py + M.e, M.b * px + M.d * py + M.f);
    X.drawImage(wheatSprite(q.n, fseed, darken, sc), -WHEAT_SPR.ox, -WHEAT_SPR.oy, WHEAT_SPR.w, WHEAT_SPR.h);
  }
  X.setTransform(M);
}
function drawBaked(owner, key, ax, ay, l, t, w, h, draw){
  const sc = Math.ceil(ZOOM * (window.devicePixelRatio || 1)), k = key + '|' + sc;
  let bk = _bakes.get(owner);
  if (!bk || bk.k !== k) {
    const c = document.createElement('canvas'); c.width = Math.ceil(w * sc); c.height = Math.ceil(h * sc);
    const cx = c.getContext('2d'); cx.scale(sc, sc);
    const sv = X; X = cx; try { draw(-l, -t); } finally { X = sv; }
    _bakes.set(owner, bk = { k, c });
  }
  X.drawImage(bk.c, ax + l, ay + t, w, h);
}

// How far past the screen edge a building's footprint centre may sit and still show: half its diamond's width plus its
// art's height (the conservative pad the outline boxes use) — a flat 100px culled a 4x4 Town Center half in view.
function buildingCullMargin(fw, fh){ return (fw + fh) / 2 * HALF_TW + 60 + 18 * Math.max(fw, fh) + 16; }

// pov3d's shaftHouse, projected (tile-local → screen; SHAFT), back to front: the floor, the pit and its fire, the far
// post, the bucket below the eaves, the other posts, the beam ring, the roof, the collar, the head-frame (far legs, the
// bucket in it, near legs, braces), its cap, the wheel between its bearing blocks. A site: the frame, no fire or wheel.
function drawShaftHouse2D(sx, sy, e, tc, darken, st = null){   // (st: siteStage, going up: SHAFT_WHEN)
  const S=SHAFT, W=(x,y,z)=>[sx+(x-z)*HALF_TW, sy+(x+z)*HALF_TH-y*TREE_HPX], dk=c=>darken?darkenColor(c):c, done=e.complete;
  const poly=(pts,col,line=true)=>{X.fillStyle=col;X.beginPath();X.moveTo(...pts[0]);for(const q of pts.slice(1))X.lineTo(...q);X.closePath();X.fill();if(line)X.stroke();};
  // a box: its three faces filled, one outline round the silhouette (per-face strokes swamp thin posts in black)
  const box=(x0,z0,x1,z1,y0,y1,top,left,right,lw=1.2)=>{ poly([W(x0,y0,z1),W(x1,y0,z1),W(x1,y1,z1),W(x0,y1,z1)],left,false); poly([W(x1,y0,z0),W(x1,y0,z1),W(x1,y1,z1),W(x1,y1,z0)],right,false);
    poly([W(x0,y1,z0),W(x1,y1,z0),W(x1,y1,z1),W(x0,y1,z1)],top,false); poly([W(x0,y1,z0),W(x1,y1,z0),W(x1,y0,z0),W(x1,y0,z1),W(x0,y0,z1),W(x0,y1,z1)],'rgba(0,0,0,0)',false); X.lineWidth=lw; X.stroke(); X.lineWidth=1.2; };
  const {cx,cz,hw,b0,wH,Yr,Yc,rc,ho,H,wr,wy,po}=S, X0=cx-hw, X1=cx+hw, Z0=cz-hw, Z1=cz+hw, TW=dk('#8a6a44'), TL=dk('#a5835a'), TD=dk('#6e5138');
  const seam=dk('#2e2216'), up=shaftLift(animTick), by=S.lo+up*(S.hi-S.lo);
  X.strokeStyle='#000';X.lineWidth=1.2;X.lineJoin='round';
  if(!st || st.rise>0) box(X0-0.03,Z0-0.03,X1+0.03,Z1+0.03,0,b0,dk('#b3ab9b'),dk('#a39a89'),dk('#8f8778'));                        // the stone floor
  const N=SHAFT_WHEN, roofed=!st||st.p>=N.roof;   // (its shade on what stands under it)
  if(roofed) bpoly([W(X0-0.03,b0,Z0-0.03),W(X1+0.03,b0,Z0-0.03),W(X1+0.03,b0,Z1+0.03),W(X0-0.03,b0,Z1+0.03)],bsh(0.24));
  if(done){ poly([W(cx-po,b0,cz-po),W(cx+po,b0,cz-po),W(cx+po,b0,cz+po),W(cx-po,b0,cz+po)],'#14110e',false);            // the pit, its glow and flames
    const k=0.6+0.4*Math.sin(animTick*0.08)*Math.sin(animTick*0.031), g=po*0.6;
    poly([W(cx-g,b0,cz-g),W(cx+g,b0,cz-g),W(cx+g,b0,cz+g),W(cx-g,b0,cz+g)],dk(`rgb(255,${Math.round(77+77*k)},${Math.round(15*k)})`),false); }
  const flames=()=>{
    for(const [dx,dz,fh,col,ph] of [[-0.05,-0.03,0.09,'#ff7a1a',0],[0.05,0.04,0.11,'#ffb02e',2],[0,0,0.15,'#ffd44a',4],[-0.03,0.05,0.08,'#ff7a1a',1],[0.05,-0.05,0.08,'#ff7a1a',3]]){
      const h=fh*(0.75+0.25*Math.sin(animTick*0.21+ph)+0.12*Math.sin(animTick*0.47+ph*2)), [fx,fy]=W(cx+dx,b0,cz+dz), [,ty]=W(cx+dx,b0+h,cz+dz);
      X.fillStyle=dk(col);X.beginPath();X.moveTo(fx-2.6,fy);X.lineTo(fx+2.6,fy);X.lineTo(fx,ty);X.closePath();X.fill(); } };
  const pr=0.022, post=(px,pz)=>sitePost(st,N.post(+(px>cx),+(pz>cz)),W(px+pr,b0,pz+pr)[1],(wH-b0)*SITE_HPX,()=>{ box(px-pr,pz-pr,px+pr,pz+pr,b0,wH-0.04,TL,TW,TD,0.9); if(roofed) bpoly([W(px-pr,wH-0.12,pz+pr),W(px+pr,wH-0.12,pz+pr),W(px+pr,wH-0.12,pz-pr),W(px+pr,wH-0.04,pz-pr),W(px+pr,wH-0.04,pz+pr),W(px-pr,wH-0.04,pz+pr)],bsh(0.3)); });
  const bucket=()=>{ const [rx,ry]=W(cx,by+0.1,cz), [,ty]=W(cx,wy-wr,cz); X.strokeStyle=dk('#3a3027');X.lineWidth=1;X.beginPath();X.moveTo(rx,ry);X.lineTo(rx,ty);X.stroke();
    const r0=0.055, r1=0.062, [bx,b1]=W(cx,by,cz), [,b2]=W(cx,by+0.1,cz), e0=r0*HALF_TW*Math.SQRT2, e1=r1*HALF_TW*Math.SQRT2;
    X.strokeStyle='#000';X.lineWidth=1.2;X.fillStyle=dk('#5c4430');X.beginPath();X.moveTo(bx-e1,b2);X.lineTo(bx-e0,b1);X.ellipse(bx,b1,e0,e0/2,0,Math.PI,0,true);X.lineTo(bx+e1,b2);X.closePath();X.fill();X.stroke();
    X.fillStyle=dk('#e8b90f');X.beginPath();X.ellipse(bx,b2,e1,e1/2,0,0,Math.PI*2);X.fill();X.stroke(); };
  post(X0+pr,Z0+pr);
  // the bucket down the pit: seen only through its mouth (above the floor, or within the opening), the fire over it
  if(done&&!st){ const sunk=by<b0;
    if(sunk){ const [,fy]=W(cx,b0,cz), m=[W(cx-po,b0,cz-po),W(cx+po,b0,cz-po),W(cx+po,b0,cz+po),W(cx-po,b0,cz+po)];
      X.save();X.beginPath();X.moveTo(-1e5,-1e5);X.lineTo(1e5,-1e5);X.lineTo(1e5,fy);X.lineTo(-1e5,fy);X.closePath();   // (both clockwise: their union)
      X.moveTo(...m[0]);for(const q of m.slice(1))X.lineTo(...q);X.closePath();X.clip(); }
    bucket(); if(sunk) X.restore(); flames(); }                                                                 // (the roof hides it up there)
  post(X1-pr,Z0+pr); post(X0+pr,Z1-pr); post(X1-pr,Z1-pr);
  const mouth=(y,dp)=>{   // the shaft's way out, at height y
    const hole=[W(cx-ho,y,cz-ho),W(cx+ho,y,cz-ho),W(cx+ho,y,cz+ho),W(cx-ho,y,cz+ho)];   // the opening: dark, its far inner walls
    X.save(); poly(hole,'#14110e',false); X.clip();
    poly([W(cx-ho,y,cz-ho),W(cx+ho,y,cz-ho),W(cx+ho,y-dp,cz-ho),W(cx-ho,y-dp,cz-ho)],TD,false); poly([W(cx-ho,y,cz-ho),W(cx-ho,y,cz+ho),W(cx-ho,y-dp,cz+ho),W(cx-ho,y-dp,cz-ho)],TW,false);
    X.restore(); X.beginPath();X.moveTo(...hole[0]);for(const q of hole.slice(1))X.lineTo(...q);X.closePath();X.strokeStyle=seam;X.lineWidth=0.7;X.stroke();X.strokeStyle='#000';X.lineWidth=1.2; };
  sitePiece(st, N.roof, ()=>{
  const bt=0.044, y0=wH-0.04;   // the beam ring under it: the far beams' inner faces, the near beams' outer
  poly([W(X0+bt,y0,Z0+bt),W(X1,y0,Z0+bt),W(X1,wH,Z0+bt),W(X0+bt,wH,Z0+bt)],TD); poly([W(X0+bt,y0,Z0+bt),W(X0+bt,y0,Z1),W(X0+bt,wH,Z1),W(X0+bt,wH,Z0+bt)],TW);
  poly([W(X0,y0,Z1),W(X1,y0,Z1),W(X1,wH,Z1),W(X0,wH,Z1)],TW); poly([W(X1,y0,Z0),W(X1,y0,Z1),W(X1,wH,Z1),W(X1,wH,Z0)],TD);
  // the roof: four hipped faces, the far two first — lit from the upper left (top > left > right)
  const R=hw+S.ov, base=[[cx-R,cz-R],[cx+R,cz-R],[cx+R,cz+R],[cx-R,cz+R]], tip=[[cx-rc,cz-rc],[cx+rc,cz-rc],[cx+rc,cz+rc],[cx-rc,cz+rc]], rl=dk(tc);
  for(const [i,shade] of [[0,0.1],[3,0],[1,0.28],[2,0.14]]){ const j=(i+1)%4, q=[W(base[i][0],wH,base[i][1]),W(base[j][0],wH,base[j][1]),W(tip[j][0],Yr,tip[j][1]),W(tip[i][0],Yr,tip[i][1])];
    poly(q,rl); if(shade){X.fillStyle=`rgba(0,0,0,${shade})`;X.beginPath();X.moveTo(...q[0]);for(const p of q.slice(1))X.lineTo(...p);X.closePath();X.fill();}
    broof(q[3],q[2],q[1],q[0],3); drawShingles2D(q[3],q[2],q[1],q[0],3); X.strokeStyle='#000';X.lineWidth=1.2;X.beginPath();X.moveTo(...q[0]);for(const p of q.slice(1))X.lineTo(...p);X.closePath();X.stroke(); }
  }, !(st&&st.ruin));   // (its top left open, till the tower stands over it)
  sitePiece(st, N.tower, ()=>{
  // the collar: a box round the shaft, open on top
  box(cx-rc,cz-rc,cx+rc,cz+rc,Yr-0.03,Yc,TL,TW,TD,0.9);
  mouth(Yc,0.08);
  // the head-frame: legs from the collar's corners, tapering to the cap
  const lb=0.105, lt=0.07, leg=(sx_,sz_,y)=>{ const r=lb+(lt-lb)*(y-Yc)/(H-Yc); return W(cx+sx_*r,y,cz+sz_*r); }, ym=(Yc+H)/2;
  // the timbers at the 3D's own girth (poles 0.022, braces 0.014 — a hair's breadth of black each), so the tower stays
  // open between its legs as in 3D; fatter 2D legs close it into a dark column
  const beam=(a,b,wa,wb,col)=>{ const dx=b[0]-a[0], dy=b[1]-a[1], l=Math.hypot(dx,dy)||1, nx=-dy/l/2, ny=dx/l/2;
    const q=[[a[0]+nx*wa,a[1]+ny*wa],[b[0]+nx*wb,b[1]+ny*wb],[b[0]-nx*wb,b[1]-ny*wb],[a[0]-nx*wa,a[1]-ny*wa]]; poly(q,col,false);
    X.lineWidth=0.9;X.beginPath();X.moveTo(...q[0]);X.lineTo(...q[1]);X.moveTo(...q[2]);X.lineTo(...q[3]);X.stroke();X.lineWidth=1.2; };   // (its ends butt into other timber: un-inked)
  const gw=HALF_TW*Math.SQRT2*2, Leg=(i,j)=>beam(leg(i,j,Yc),leg(i,j,H),0.022*gw,0.022*gw,TW), brace=(a,b)=>beam(leg(...a,ym),leg(...b,ym),0.014*gw,0.014*gw,TL);
  Leg(-1,-1); brace([-1,-1],[1,-1]); brace([-1,-1],[-1,1]);                                                      // back to front: the far leg and its braces,
  if(done&&!st&&by+0.1>Yc-0.1){ const A=W(cx-rc,Yc,cz+rc), B=W(cx+rc,Yc,cz+rc), C=W(cx+rc,Yc,cz-rc);   // the bucket up in it: only above the collar's near rim
    X.save();X.beginPath();X.moveTo(...A);X.lineTo(...B);X.lineTo(...C);X.lineTo(C[0],C[1]-400);X.lineTo(A[0],A[1]-400);X.closePath();X.clip(); bucket(); X.restore(); }
  brace([1,-1],[1,1]); brace([-1,1],[1,1]); Leg(1,-1); Leg(-1,1); Leg(1,1);                                     // the near braces, the legs over their ends
  box(cx-0.1,cz-0.1,cx+0.1,cz+0.1,H,H+0.035,TL,TW,TD,0.9);                                                          // the cap
  const blk=s_=>box(cx-0.025,cz+s_*0.035-(s_<0?0.03:0),cx+0.025,cz+s_*0.035+(s_>0?0.03:0),H+0.035,wy+0.02,TL,TW,TD,0.9);
  blk(-1);                                                                                                      // the far bearing block, the wheel, the near one
  { const ang=done?-up*(S.hi-S.lo)/wr:0, ring=Array.from({length:28},(_,i)=>{const a=i/28*Math.PI*2;return W(cx+Math.cos(a)*wr,wy+Math.sin(a)*wr,cz);});
    X.lineCap='round';X.beginPath();
    for(const a of [ang,ang+Math.PI/2]){X.moveTo(...W(cx-Math.cos(a)*wr,wy-Math.sin(a)*wr,cz));X.lineTo(...W(cx+Math.cos(a)*wr,wy+Math.sin(a)*wr,cz));}
    X.strokeStyle='#000';X.lineWidth=2.8;X.stroke();X.strokeStyle=dk('#a5835a');X.lineWidth=1.5;X.stroke();
    X.strokeStyle='#000';X.lineWidth=3.2;X.beginPath();ring.forEach((q,i)=>i?X.lineTo(...q):X.moveTo(...q));X.closePath();X.stroke();X.strokeStyle=dk('#86643f');X.lineWidth=1.9;X.stroke();X.lineCap='butt'; }
  X.strokeStyle='#000';X.lineWidth=1.2; blk(1);
  X.fillStyle=dk('#3a3027');X.beginPath();X.arc(...W(cx,wy,cz+0.065),1,0,Math.PI*2);X.fill(); }, !(st&&st.ruin));                 // the axle's end
  if(done&&!st){ const [mx,my]=W(cx-0.1,wy+wr,cz+0.1); drawChimneySmoke(mx,my-4); }                              // smoke risen through the tower, clear of the wheel
}
const yardHorseCache = new Map();
function drawBuilding(e, part = null){
  let b=BLDGS[e.btype];
  if(!b)return; // unknown btype: skip this entity instead of crashing the whole frame on b.w
  // A wall standing where a gate, a tower or a stone piece is being placed (ghostOverlay): it will be gone — not drawn.
  if (window._ghostTiles && !window._ghostDraw && !window._maskDraw && !e.ghost && isWallBtype(e.btype)) { const g = window._ghostTiles.get(e.y * MAP + e.x); if (g && g.btype !== e.btype) return; }

  // (standing in the world, on the ground's own picture — not a ghost, a silhouette or the gallery: there a yard or a
  // camp keeps its painted pad)
  const inWorld = !window._ghostDraw && !window._maskDraw && !e.ghost && e.id >= 0 && typeof groundArt === 'function';
  let ownerAge = (teamAge && isPlayerTeam(e.team)) ? teamAge[e.team] : 0;
  let aw = AGE_WALLS[ownerAge] || AGE_WALLS[1];
  let cx=e.x+b.w/2,cy=e.y+b.h/2;
  let p=groundToScreen(cx,cy);
  let sx=Math.round(p.sx), sy=Math.round(p.sy);
  if(isOffscreen(sx,sy,buildingCullMargin(e.w||b.w, e.h||b.h)))return;
  let bw=b.w*HALF_TW, bhh=b.h*HALF_TH;
  sy-=bhh;
  // A selection outline / a click test (_footDraw): the building's whole footprint is part of it — a farm between its
  // rows, a yard, the ground under an awning — so the outline goes round the whole, not round each post and prop.
  if (window._footDraw && !isWallBtype(e.btype) && !isGateBtype(e.btype)) { X.fillStyle = '#000'; X.beginPath();
    const P = (u, v) => [sx + (u - v) * HALF_TW, sy + (u + v) * HALF_TH];   // (footprint tiles from its back corner)
    for (const [u0, v0, u1, v1] of footParts(e, b.w, b.h)) { X.moveTo(...P(u0, v0)); X.lineTo(...P(u1, v0)); X.lineTo(...P(u1, v1)); X.lineTo(...P(u0, v1)); X.closePath(); }
    X.fill(); }
  // Compute fog level once for the full footprint; used to gate animations and overlay
  let f = window._ghostDraw ? 2 : buildingFogLevel(e);
  let visible = f === 2; // actively in sight — show live animations
  let darken = !window._ghostDraw && f === 1;
  // Foundation scaffold fade — skipped in the occluder-mask pass (_maskDraw):
  // the behind-building outline needs FULL footprint coverage to clip a crisp
  // ring, even while the building itself renders translucent under construction.
  // (a wall's or gate's site fades in as it's built; SITE_2D's rise in stages — a farm: its field is the finished one's, its sheaves coming up show the progress)
  if(!e.complete && e.btype!=='FARM' && !SITE_2D.has(e.btype) && !paleStage(e) && !window._ghostDraw && !window._maskDraw) X.globalAlpha=0.5+e.buildProgress/e.buildTime*0.5;
  let tc=teamColor(e.team);
  let tcD=teamColorDark(e.team);
  let bh=10;

  let strokeColor = '#000000';
  X.strokeStyle = strokeColor;
  X.lineWidth = 1.3;
  X.lineJoin = 'round';

  if(e.btype==='TC'){
    // The keep art below is authored for the original 3x3 footprint: sx is
    // the footprint's top screen corner and every offset is measured from
    // there (48px = 3*HALF_TH is that corner's height above the footprint
    // centre). For a larger footprint (now 4x4) scale the entire drawing up
    // about the footprint centre so it fills the bigger diamond
    // proportionally, then run the authored art unchanged against its 3x3
    // reference corner. Keeps one source of truth for the keep geometry.
    let tcS = b.w / 3;
    let tcCx = sx, tcCy = sy + bhh; // footprint centre in screen space
    sy = tcCy - 48;                 // authored 3x3 top corner
    X.save();
    X.translate(tcCx, tcCy); X.scale(tcS, tcS); X.translate(-tcCx, -tcCy);
    bh = 74 * tcS; // scaled keep height, for overlays drawn after restore()
    // Depth split (see the TC proxy branch in render.js): 'back' = the keep, its paving and posts (sorts a tile behind
    // centre), 'front' = the cloths, posts and goods under them, the flag (a tile ahead). null draws the whole building
    // (selection outline, placement ghost, minimap).
    drawTC2D(e, sx, sy, tcS, part, ownerAge, tc, tcD, darken);
    X.restore();
    // The keep part paints first and must not run the shared overlays (HP
    // bar, garrison flag, progress) — those belong to the front pass / the
    // whole-building null pass, same as the gate's back post.
    if(part === 'back'){ X.globalAlpha = 1; return; }
  }
  else if(e.btype==='HOUSE'){
    // Cottage: Dark planks under thatch, Feudal+ timber-framed under shingles; its brace and chimney per house (houseLayout).
    // Base spans the full tile diamond (W/hh = HALF_TW/HALF_TH), so all
    // four wall corners land exactly on the tile's edges.
    // Shared gable geometry (walls, gable end, team-colored roof slope,
    // course lines) via drawGableBlock. House-only detailing: half-timber
    // studs and mid-rails (painted via the afterWalls hook, i.e. between
    // the walls and the roof), then a pennant and the chimney below.
    let W=32, hh=16, wallH=16, roofH=20;
    bh=32;
    let sy0=sy+bhh-hh; // center on tile
    // Per-age wall texture:
    //  DARK   — bare plank walls: vertical board seams in the light
    //           interior-seam stroke (framing beams over brown planks had
    //           too little contrast and read as mud)
    //  FEUDAL — plaster with half-timber framing in the shared beam brown
    //  CASTLE — whitewash with darker oak framing so the timber still
    //           reads against the paler wall
    let hwL = ownerAge === 0 ? WOOD.plankL : aw.gl;
    let hwR = ownerAge === 0 ? WOOD.plankR : aw.gr;
    let beamCol = ownerAge >= 2 ? '#57432e' : WOOD.beam;
    let beam=darken?darkenColor(beamCol):beamCol;
    // its layout (houseLayout, as the 3D): the door's face and bay, a brace per face, the chimney along the ridge.
    // A face point (u along it as the 3D's, v up the wall): z1 is the left face, x1 the right (its u runs right → left).
    const HL = houseLayout(e), thatch = ownerAge === 0;   // (every Dark building is thatched, as the 3D)
    const FP = { z1: (u, v) => [sx - W + W * u, sy0 + hh + hh * u - wallH * v], x1: (u, v) => [sx + W * (1 - u), sy0 + hh * 2 - hh * (1 - u) - wallH * v] };
    const quad = (f, u0, u1, v0, v1, col) => { const P = FP[f]; X.fillStyle = col; X.beginPath(); X.moveTo(...P(u0, v0)); X.lineTo(...P(u1, v0)); X.lineTo(...P(u1, v1)); X.lineTo(...P(u0, v1)); X.closePath(); X.fill(); };
    const st = siteStage(e), roofAt = siteWhen(0, thatch ? 1 : 2);
    const walls = () => gableWalls(sx, sy0, W, hh, wallH, roofH, hwL, hwR, beamCol, darken, gable=>{
        { const L = Math.hypot(W, hh), G = (u, v) => FP.x1(u, 1 + v * roofH / wallH);
          if (gable) { if (thatch) faceBoards(G, L, roofH, hwR, e.id + 3, darken, null); else { bpoly(facePatch(G, 0, 1, 0, 0.07), beam); bpoly(facePatch(G, 0, 1, -0.06, 0), bsh(0.2)); } return; }
          for (const f of ['z1', 'x1']) { const s = e.id + (f === 'z1' ? 1 : 2), z = f === 'z1' ? 0 : 1;
            if (thatch) faceBoards(FP[f], L, wallH, z ? hwR : hwL, s, darken, BPOST[z]);
            else if (ownerAge >= 2) faceStones(z ? (u, v) => FP.x1(1 - u, v) : FP.z1, L, wallH, z ? '#bdb49f' : '#d9d1be', s, darken, 5.4, 8);
            else facePlaster(z ? (u, v) => FP.x1(1 - u, v) : FP.z1, z ? hwR : hwL, darken); }
          if (ownerAge >= 2) softEdge([sx, sy0 + hh * 2 - wallH], [sx, sy0 + hh * 2 - 0.6]);
          if (ownerAge !== 1) return; }
        for (const f of ['z1', 'x1']) {
          if (ownerAge === 0) { // plank seams: vertical board joints
            X.strokeStyle='rgba(0,0,0,0.22)';X.lineWidth=1;
            for (const t of [0.25,0.5,0.75]) { X.beginPath(); X.moveTo(...FP[f](t, 0)); X.lineTo(...FP[f](t, 1)); X.stroke(); }
          } else { // half-timbering (the 3D's timberFrame): sill, plate, corner posts, two studs, one brace — filled beams, no ink
            quad(f, 0, 1, 0, 0.09, beam); quad(f, 0, 1, 0.91, 1, beam); quad(f, 0, 0.055, 0, 1, beam); quad(f, 0.945, 1, 0, 1, beam);
            for (const t of [0.36, 0.64]) quad(f, t - 0.0275, t + 0.0275, 0.09, 0.91, beam);
            const [ua, ub] = HOUSE_BRACE[HL.braceBay(f)]; X.strokeStyle = beam; X.lineWidth = 2;
            X.beginPath(); X.moveTo(...FP[f](ua, 0.09)); X.lineTo(...FP[f](ub, 0.91)); X.stroke();
          }
        }
      });
    if (st) siteWalls(st, (x, z, h) => [sx + (x - z) * W, sy0 + (x + z) * hh - h], [0, 0, 1, 1], { H: wallH, R: roofH, L: hwL, Rt: hwR, cap: ownerAge ? '#efe2c8' : '#c9a26c', skin: ownerAge ? null : 'wood' }, roofAt, darken, walls); else walls();
    if (st) houseRoof2D.delete(e);
    if (!st || st.ruin || st.p >= roofAt) { let M1, M2, M1e, M2e, EL, EB; sitePiece(st, roofAt, () => { ({ M1, M2, M1e, M2e, EL, EB } = gableRoof(sx, sy0, W, hh, wallH, roofH, thatch ? THATCH_2D : tc, darken, false, e.id));
    if (thatch) drawThatch2D(M2e, M1e, EB, EL, e.id, tc, darken, true, {cut:'b'}); });
    if (!st && !window._maskDraw && !window._ghostDraw) houseRoof2D.set(e, [M2e, M1e, EB, EL]);   // (a wall run into it redraws this over its end)
    // (no pennant — the house stays clean)
    // Big 3D brick chimney poking through the roof slope: an iso block
    // with two shaded faces, a wider cap slab, and a dark flue opening.
    // FEUDAL+ only — the Dark-age cottage has a bare roof (a brick
    // chimney is part of the town growing up).
    if (ownerAge >= 1) sitePiece(st, siteWhen(1, 2), () => {
      let cru={x:M2.x+(M1.x-M2.x)*HL.chimney, y:M2.y+(M1.y-M2.y)*HL.chimney};
      let cre={x:EL.x+(EB.x-EL.x)*HL.chimney, y:EL.y+(EB.y-EL.y)*HL.chimney};
      let bx=cru.x+(cre.x-cru.x)*0.3, by=cru.y+(cre.y-cru.y)*0.3;
      let topY=by-16, w=5, hh2=2.5;
      let brickL=darken?darkenColor('#9a4a34'):'#9a4a34';
      let brickR=darken?darkenColor('#7c3826'):'#7c3826';
      let capL=darken?darkenColor('#8d857a'):'#8d857a';
      let capR=darken?darkenColor('#6f675c'):'#6f675c';
      X.strokeStyle='#000';X.lineWidth=1.2;X.lineJoin='round';
      { const up = (M1e.y - EB.y) / (M1e.x - EB.x) * w, A = [bx - w, by + hh2], B = [bx, by + hh2 * 2], C = [bx + w, B[1] + up], v = [(EB.x - EL.x) * 0.17, (EB.y - EL.y) * 0.17];   // (up: how far the slope climbs across its side)
        bpoly([B, C, boff(C, ...v), boff(B, ...v)], eaveShade(0.3), [M2e, M1e, EB, EL]);
        const Lf = [A, B, [bx, topY + hh2 * 2], [bx - w, topY + hh2]], Rf = [B, C, [bx + w, topY + hh2], [bx, topY + hh2 * 2]]; bpoly(Lf, brickL); bpoly(Rf, brickR);
        X.save(); bpath([A, B, C, Rf[2], Rf[3], Lf[3]]); X.clip(); X.strokeStyle = 'rgba(30,10,5,0.3)'; X.lineWidth = 0.8; X.beginPath();
        for (let i = 1; i < 4; i++) { const y = topY + 1 + i * 5; X.moveTo(bx - w, y + hh2); X.lineTo(bx, y + hh2 * 2); X.lineTo(bx + w, y + hh2); }
        X.stroke(); X.restore(); bpoly([boff(A, 0, -1.6), boff(B, 0, -1.6), B, A], bsh(0.22)); softEdge(B, [bx, topY + hh2 * 2]); bink([Lf[3], A, B, C, Rf[2]], 1.2); }
      bpoly([[bx-w,topY+hh2],[bx,topY+hh2*2],[bx+w,topY+hh2],[bx+w,topY+hh2+4],[bx,topY+hh2*2+4],[bx-w,topY+hh2+4]],bsh(0.3));
      // Cap slab: a wider stone diamond with visible thickness
      let cw=w+2, chh=hh2+1, capY=topY-3;
      X.strokeStyle='#000';X.lineWidth=1.2;
      X.fillStyle=capR;X.beginPath(); // slab side skirts
      X.moveTo(bx-cw,capY+chh);X.lineTo(bx,capY+chh*2);X.lineTo(bx+cw,capY+chh);
      X.lineTo(bx+cw,capY+chh+3);X.lineTo(bx,capY+chh*2+3);X.lineTo(bx-cw,capY+chh+3);
      X.closePath();X.fill();X.stroke();
      X.fillStyle=capL;X.beginPath(); // slab top face
      X.moveTo(bx,capY);X.lineTo(bx+cw,capY+chh);X.lineTo(bx,capY+chh*2);X.lineTo(bx-cw,capY+chh);X.closePath();X.fill();X.stroke();
      // Dark flue opening in the middle of the cap
      X.fillStyle=darken?darkenColor('#1c1208'):'#1c1208';X.beginPath();
      X.moveTo(bx,capY+chh-1.6);X.lineTo(bx+3,capY+chh);X.lineTo(bx,capY+chh+1.6);X.lineTo(bx-3,capY+chh);X.closePath();X.fill();X.stroke();
      if(e.complete && visible && !st) drawChimneySmoke(bx,capY-4);
    }); }
  }
  else if(e.btype==='MONASTERY') bh=drawMonastery2D(e, sx, sy, tc, darken);
  else if(e.btype==='BARRACKS'){
    // Drawn at the screen's own scale. The compound is laid out on a grid authored in units of a 2×2 footprint
    // (BARRACKS_ART, the 3D's BP too): k = its footprint over that — grid points and the art's sizes are ×k (and the
    // widths of strokes that ARE a body: a post, a rail, a spear); ink outlines stay their own width.
    const k = b.w / 2, bkCx = sx, bkCy = sy + bhh;   // (the footprint's centre)
    bh = 32 * k;
    // The cavalry's horse (horseRig2D, the unit renderer's rig) standing three-quarter toward the yard's front (its head
    // and ears read; in profile the lowered white head ran into its neck), riderless, grazing on the
    // shared cycle (horseGrazePose, as the 3D yard); drawn a little smaller than a mount, as the yard's props are.
    let drawYardHorse=(hx,hy,knight,graze=false)=>{
      const P0=HORSE_PAL[knight?'knight':'scout'], C=darken?Object.fromEntries(Object.entries(P0).map(([k,v])=>[k,darkenColor(v)])):P0;
      const gp=graze&&visible?horseGrazePose(animTick/30,e.id*0.37%1):{neck:0,head:0,tail:0};
      // (kept by pose, in steps too small to see, as horse2D's)
      const q=(v,s)=>Math.round(v/s)*s, neck=q(gp.neck,0.02), head=q(gp.head,0.04), tail=q(gp.tail*0.5,0.025), key=[knight?1:0,darken?1:0,tc,k,neck.toFixed(2),head.toFixed(2),tail.toFixed(3)].join('|');
      let rig=lruGet(yardHorseCache,key);
      if(!rig){ rig=horseRig2D(0,{legs:[[0,0],[0,0],[0,0],[0,0]],bob:0,nod:0,tail},C,darken?darkenColor(tc):tc,{neck,head},1.25/k);   // (its ink at its own width)
        lruSet(yardHorseCache,key,rig,300); }
      X.save();X.translate(hx,hy);X.scale(k*1.05/1.35,k*1.05/1.35);rig.back();if(rig.front)rig.front();X.restore();
    };
    // Shared compound geometry: everything (hall, yard, fence, props)
    // lives on one parallelogram grid. BP(a,b) maps a (along the NE long
    // axis, ±bL) and b (across, hall wall at b=bD, yard front at b=bYF)
    // to screen.
    // bYF=51 pushes the yard's front to the plot boundary: the left end
    // edge is parallel to the plot's front-left edge (1 unit inside), and
    // at b=51 the right front corner just meets the front-right edge.
    const bL=30, bD=13, bYF=51;
    const BP=(a,b)=>({x:bkCx+(a+b-20)*k, y:bkCy+(-a/2+b/2-9)*k});

    // 0. Training-yard pad FIRST (ground layer): a full-length
    // parallelogram running the hall's entire front, wall line to fence.
    let Y1=BP(-bL,bD), Y2=BP(bL,bD), Y3=BP(bL,bYF), Y4=BP(-bL,bYF);
    // (in the game the yard is the ground's own worn earth — groundArt; the pad is kept where there is no such
    // ground: a ghost, a silhouette, the gallery)
    if(!inWorld){
    X.fillStyle=darken ? darkenColor('#bfa38a') : '#bfa38a';X.beginPath();
    X.moveTo(Y1.x,Y1.y);X.lineTo(Y2.x,Y2.y);X.lineTo(Y3.x,Y3.y);X.lineTo(Y4.x,Y4.y);
    X.closePath();X.fill();
    X.strokeStyle='#000000';X.lineWidth=1.2;X.stroke();
    }
    // rake marks: light lines parallel to the hall
    X.save();X.strokeStyle='rgba(0,0,0,0.08)';X.lineWidth=1;
    [22.5,32,41.5].forEach(b=>{
      let p1=BP(-bL,b), p2=BP(bL,b);
      X.beginPath();X.moveTo(p1.x,p1.y);X.lineTo(p2.x,p2.y);X.stroke();
    });
    X.restore();

    // 1. The hall: half-length L along the NE axis, half-depth D across (on the
    // yard grid: its NW back wall lies on the plot's back-left edge, its SE
    // wall on the yard's back edge). roofH > D/2 keeps the back slope's eave
    // hidden. Per age (BARRACKS_ART, as the 3D): Dark planks under thatch;
    // Feudal plaster and half-timber with shields; Castle a stone
    // ground storey under whitewash and oak.
    {
      // g=0: a ridge overhang past the gable planes projects to a ~1px black
      // sliver, so the roof ends exactly at the gable faces.
      const L=30, D=13, wallH=24*k, roofH=12*k, g=0, BA=BARRACKS_ART;
      const P=BP;
      const up=(p,h)=>({x:p.x, y:p.y-h});
      const dk=c=>darken?darkenColor(c):c;
      let Wc=P(-L,-D), Sc=P(-L,D), Ec=P(L,D);
      let R1=up(P(-L,0),wallH+roofH), R1e=up(P(-L-g,0),wallH+roofH), R2e=up(P(L+g,0),wallH+roofH);
      const wood=ownerAge===0, stone=ownerAge>=2;
      let wl=dk(wood?WOOD.plankL:aw.gl), wr=dk(wood?WOOD.plankR:aw.gr);
      const beam=dk(stone?'#57432e':WOOD.beam);
      const thatchB = ownerAge === 0;   // (Dark: thatch, as every first-age roof)
      let rl=dk(thatchB ? THATCH_2D : tc);
      // a point on the lit gable end (b across it) or the yard wall (a along it), v up the wall in wall heights;
      // o: out from the wall (the stone storey stands proud)
      const GF=(b,v,o=0)=>up(P(-L-o,b),v*wallH), LF=(a,v,o=0)=>up(P(a,D+o),v*wallH);
      const quad=(F,u0,u1,v0,v1,col,o=0)=>{X.fillStyle=col;X.beginPath();
        let p=F(u0,v0,o);X.moveTo(p.x,p.y);p=F(u1,v0,o);X.lineTo(p.x,p.y);p=F(u1,v1,o);X.lineTo(p.x,p.y);p=F(u0,v1,o);X.lineTo(p.x,p.y);X.closePath();X.fill();};
      X.strokeStyle='#000';X.lineWidth=1.3;X.lineJoin='round';
      // BACK roof slope first: it recedes NW at screen slope 0.19/unit
      // while the ridge climbs 0.5/unit, so it shows as a strip above the
      // ridge. Eave at v=-(D+2).
      const st=siteStage(e), roofAt=siteWhen(0,1), backRoof=()=>{
        let bo={x:-(D+2)*k, y:(D+2)*(12/D-0.5)*k};
        let rd=dk(thatchB ? THATCH_2D_DARK : tcD);
        X.fillStyle=rd;X.beginPath();
        X.moveTo(R1e.x,R1e.y);X.lineTo(R2e.x,R2e.y);
        X.lineTo(R2e.x+bo.x,R2e.y+bo.y);X.lineTo(R1e.x+bo.x,R1e.y+bo.y);
        X.closePath();if(thatchB){X.fillStyle=dk('#b8964a');X.fill();X.beginPath();X.moveTo(R1e.x+bo.x,R1e.y+bo.y);X.lineTo(R2e.x+bo.x,R2e.y+bo.y);X.lineTo(R2e.x,R2e.y);X.stroke();}else{X.fill();X.stroke();}
      };
      if(!st) backRoof();
      // the two faces, each with its wall's own texture clipped to it
      const gablePath=()=>{X.beginPath();X.moveTo(Wc.x,Wc.y);X.lineTo(Sc.x,Sc.y);X.lineTo(Sc.x,Sc.y-wallH);X.lineTo(R1.x,R1.y);X.lineTo(Wc.x,Wc.y-wallH);X.closePath();};
      const longPath=()=>{X.beginPath();X.moveTo(Sc.x,Sc.y);X.lineTo(Ec.x,Ec.y);X.lineTo(Ec.x,Ec.y-wallH);X.lineTo(Sc.x,Sc.y-wallH);X.closePath();};
      // each face: its wall, then (Castle) the stone lower storey flush in it, then its beams over both
      const [rv0,rv1]=BA.railV;
      const faceTex=(path,F,u0,u1,studs,stoneCol)=>{
        X.save();path();X.clip();
        const g=F===GF, PF=vh=>(u,v)=>{const q=F(u0+(u1-u0)*u,v*vh);return [q.x,q.y];}, len=Math.hypot(F(u1,0).x-F(u0,0).x,F(u1,0).y-F(u0,0).y);
        if(!wood) facePlaster(PF(1),g?aw.gl:aw.gr,darken);
        if(wood){ const vh=g?1.5:1; faceBoards(PF(vh),len,wallH*vh,g?WOOD.plankL:WOOD.plankR,e.id+(g?1:2),darken,BPOST[g?0:1]); } else
        if(wood){ // plank seams: vertical board joints in the light interior-seam stroke
          X.strokeStyle='rgba(0,0,0,0.22)';X.lineWidth=1;
          const n=Math.round(Math.abs(u1-u0)/5.5);
          for(let i=1;i<n;i++){const u=u0+(u1-u0)*i/n,p=F(u,0),q=F(u,1.5);X.beginPath();X.moveTo(p.x,p.y);X.lineTo(q.x,q.y);X.stroke();}
        } else {
          if(stone){ // the stone storey: two courses, its joints staggered (the Castle's masonry), up to the rail
            quad(F,u0,u1,0,rv0,stoneCol);
            faceStones(PF(rv0),len,wallH*rv0,null,e.id+(g?3:4),darken,5.4,9);
          }
          // half-timbering (the 3D's): sill (Feudal), the storey rail, plate, corner posts, studs — filled beams, no ink
          const B=1.6, lo=stone?rv1:0.09;
          if(!stone)quad(F,u0,u1,0,0.09,beam);
          quad(F,u0,u1,rv0,rv1,beam);quad(F,u0,u1,0.91,1,beam);
          quad(F,u0,u0+B*Math.sign(u1-u0),stone?rv0:0,1,beam);quad(F,u1-B*Math.sign(u1-u0),u1,stone?rv0:0,1,beam);
          for(const t of studs)quad(F,t-B/2,t+B/2,lo,0.91,beam);
        }
        X.restore();
      };
      const hall=()=>{
      X.fillStyle=wl;gablePath();X.fill();faceTex(gablePath,GF,-D,D,[],dk('#ded5c2'));X.strokeStyle='#000';X.lineWidth=1.3;
      X.fillStyle=wr;longPath();X.fill();faceTex(longPath,LF,-L,L,BA.studs,dk('#bcb29b'));X.strokeStyle='#000';X.lineWidth=1.3;
      quad(LF,-L,L,0,0.12,bsh(0.12)); quad(GF,-D,D,0,0.12,bsh(0.12));
      { quad(LF,-L,L,0.71,1,eaveShade(0.3)); const S1=[Sc.x,Sc.y-wallH],W1=[Wc.x,Wc.y-wallH],h=2.6*k; bpoly([W1,R1,S1,boff(S1,0,h),boff(R1,0,h*1.25),boff(W1,0,h)],eaveShade(0.24),[Wc,Sc,S1,R1,W1]);
        X.strokeStyle='#000';X.lineWidth=1.3; }
      softEdge([Sc.x,Sc.y-(stone?wallH*rv0:wallH)],[Sc.x,Sc.y]); if(!wood) quad(LF,-L,L,rv0-0.05,rv0,bsh(0.2)); bink([[Wc.x,Wc.y-wallH],[Wc.x,Wc.y],[Sc.x,Sc.y],[Ec.x,Ec.y],[Ec.x,Ec.y-wallH]]);
      // Windows facing the yard (the hall sleeps the garrison)
      X.fillStyle=dk('#2a2a2a');X.strokeStyle='#000';X.lineWidth=0.9;
      for(const a of BA.windows){
        { const o=LF(a,0.675), kx=LF(a+1,0.675).x-o.x; gWin((i,j)=>{ const q=LF(a+i/kx,0.675); return [q.x,q.y-j]; }, BA.winW*Math.abs(kx)*1.05, wallH*0.15, wood?'#7d5a38':'#6e5138', 1, darken); continue; }
        const w2=BA.winW/2, p0=LF(a-w2,BA.winV[0]), p1=LF(a+w2,BA.winV[0]), p2=LF(a+w2,BA.winV[0]+BA.winV[1]), p3=LF(a-w2,BA.winV[0]+BA.winV[1]);
        X.beginPath();X.moveTo(p0.x,p0.y);X.lineTo(p1.x,p1.y);X.lineTo(p2.x,p2.y);X.lineTo(p3.x,p3.y);X.closePath();X.fill();X.stroke();
      }
      if(!wood){
        // Heater shields hung on the studs between the windows, in team colour (the wall's shaded side)
        for(const a of BA.shields){
          const c=LF(a,BA.shieldV);
          X.save();X.translate(c.x,c.y);X.transform(1,-0.5,0,1,0,0);X.scale(1,-1);
          X.fillStyle=dk(tcD);X.strokeStyle='#000';X.lineWidth=1;
          const sR=BA.shieldR*k;bpoly(BARRACKS_SHIELD.map(([u,w])=>[u*sR+1.6,w*sR-1.8]),bsh(0.28));
          bpath(BARRACKS_SHIELD.map(([u,w])=>[u*sR,w*sR]));X.fillStyle=dk(tcD);X.fill();bpoly([[0,-2*sR],[2*sR,-2*sR],[2*sR,2*sR],[0,2*sR]],bsh(0.2),BARRACKS_SHIELD.map(([u,w])=>[u*sR,w*sR]));bpath(BARRACKS_SHIELD.map(([u,w])=>[u*sR,w*sR]));X.stroke();
          X.restore();
        }
      }
      };
      if(st) siteWalls(st, (x,z,h)=>[bkCx-20*k+(x-z)*HALF_TW, bkCy-9*k+(x+z)*HALF_TH-h], [-D*k/32,-L*k/32,D*k/32,L*k/32], {H:wallH, R:roofH, end:'z1', L:wood?WOOD.plankL:aw.gl, Rt:wood?WOOD.plankR:aw.gr, cap:wood?'#c9a26c':'#efe2c8', skin:wood?'wood':null}, roofAt, darken, hall); else hall();
      sitePiece(st, roofAt, ()=>{ if(st) backRoof();
      if(thatchB) thatchVerge(up(P(-L-g,D+2), wallH-1.2*k), R1e, [R1e.x-(D+2)*k, R1e.y+(D+2)*(12/D-0.5)*k], e.id+3, darken, Wc.x, Sc.x, true);
      // Roof: the visible front slope, eaves overhanging
      let Se=up(P(-L-g,D+2), wallH-1.2*k), Ee=up(P(L+g,D+2), wallH-1.2*k);
      if(!(thatchB)){ X.fillStyle=rl;X.strokeStyle='#000';X.lineWidth=1.3;
      X.beginPath();X.moveTo(R1e.x,R1e.y);X.lineTo(R2e.x,R2e.y);
      X.lineTo(Ee.x,Ee.y);X.lineTo(Se.x,Se.y);X.closePath();X.fill();broof(R1e,R2e,Ee,Se);bpath([R1e,R2e,Ee,Se]);X.strokeStyle='#000';X.stroke();
      drawShingles2D(R1e, R2e, Ee, Se); }   // (a thatch is laid over them)
      if (thatchB) drawThatch2D(R1e, R2e, Ee, Se, e.id, tc, darken, true, {cut:'a'});
      });
      // the team flag on the ridge's far end
      if(e.complete && visible && flagStands(st)) drawWavingFlag(R2e.x, bkCy-60*k+28, 26, tc, tcD, 22*k);   // (its pole's foot at the ridge's far end)
    }

    // Right-end fence edge FIRST so the yard props (horse especially)
    // stand in front of its rails
    // (Dark: a stockade of sharpened stakes; from Feudal the post-and-rail fence)
    const FP=(a,b)=>({...BP(a,b),when:fenceWhen(a,b)}), st=siteStage(e);   // (going up: its fence, its gear at the end, the horse with the finished yard)
    const yardFence=(far)=>{
      if(ownerAge>0){
        if(far) drawBarracksFence([FP(bL,26),FP(bL,38.5)],[[BP(bL,bD),BP(bL,bYF)]],darken,k,st);
        else drawBarracksFence([FP(-bL,bD),FP(-bL,26),FP(-bL,38.5),FP(-bL,bYF),FP(-15,bYF),FP(0,bYF),FP(15,bYF),FP(bL,bYF)],[[BP(-bL,bD),BP(-bL,bYF),BP(bL,bYF)]],darken,k,st);
        return;
      }
      const BA=BARRACKS_ART, pts=BA.stakes.filter(([A])=>(A===bL)===far).map(([A,B])=>FP(A,B)).sort((p,q)=>p.y-q.y||p.x-q.x);
      drawBarracksStakes(pts, far?[[BP(bL,bD),BP(bL,bYF)]]:[[BP(-bL,bD),BP(-bL,bYF),BP(bL,bYF)]], BA.stakeH*k, BA.stakeRail*k, darken, k, st);
    };
    yardFence(true);

    // Cavalry spot at the FAR end of the yard (right corner): one horse
    // with a haystack — a bay when scouts unlock at Feudal, swapped for
    // the knight's white charger at Castle.
    if(ownerAge >= 1){
      let hp0=BP(14,33);
      // the haystack under its muzzle (drawn first: the horse's lowered head is over it, eating), its near rails over it
      let hpH=BP(18,42);
      let hx2=hpH.x, hy2=hpH.y;
      sitePiece(st, 0.95, ()=>gHay(hx2, hy2, k, darken), true);
      if(!st) drawYardHorse(hp0.x, hp0.y, ownerAge >= 2, true); // grazing at the haystack
    }

    // Straw training dummies. Dark age (militia only) drills at TWO
    // dummies, mirrored around the yard center; from Feudal the left one
    // is replaced by the archery target / spear rack / horse gear.
    let drawDummy=(pt)=>{
      return gDummy(pt.x, pt.y, k, darken);
    };
    for(const [A,B] of barracksDummies(ownerAge)) sitePiece(st, 0.86, ()=>drawDummy(BP(A,B)), true);

    // Archery target: round straw butt on an A-frame stand — the ARCHER
    // tell, so it only appears once archers unlock at Feudal
    if(ownerAge >= 1){ const p=BP(-15,26), q=BP(-15,40); sitePiece(st, 0.92, ()=>gRack(p.x, p.y, k, darken), true); sitePiece(st, 0.89, ()=>gTarget(q.x, q.y, k, darken), true); }
    else if(ownerAge >= 1){
      let tp0=BP(-15,40); // open front-left ground, nothing crowding it
      let tgx=tp0.x, tgy=tp0.y;
      const legs=()=>{X.beginPath();X.moveTo(tgx-3.2*k,tgy);X.lineTo(tgx,tgy-7*k);X.moveTo(tgx+3.2*k,tgy);X.lineTo(tgx,tgy-7*k);X.stroke();};
      X.strokeStyle='#000000';X.lineWidth=k+0.8;X.lineCap='round';legs();
      X.strokeStyle=darken ? darkenColor(WOOD.post) : WOOD.post;X.lineWidth=k;legs();
      X.lineCap='butt';
      X.strokeStyle='#000000';X.lineWidth=1;
      X.fillStyle=darken ? darkenColor('#e8c04a') : '#e8c04a'; // straw butt
      X.beginPath();X.arc(tgx,tgy-9*k,4.4*k,0,Math.PI*2);X.fill();X.stroke();
      X.fillStyle=darken ? darkenColor('#f5f2e9') : '#f5f2e9';
      X.beginPath();X.arc(tgx,tgy-9*k,2.8*k,0,Math.PI*2);X.fill();X.stroke();
      X.fillStyle=darken ? darkenColor('#c03a2b') : '#c03a2b';
      X.beginPath();X.arc(tgx,tgy-9*k,1.3*k,0,Math.PI*2);X.fill();X.stroke();bround(tgx,tgy-9*k,4.4*k,4.4*k,0.18,0.28);

      // Spear rack (the SPEARMAN tell, also Feudal): two spears leaning
      // on a low rail at the front-left fence
      let rp0=BP(-15,26); // open ground, 10 units clear of the left fence
      let rx=rp0.x, ry=rp0.y;
      const frame=()=>{X.beginPath();X.moveTo(rx-4*k,ry);X.lineTo(rx-4*k,ry-6*k);X.moveTo(rx+4*k,ry);X.lineTo(rx+4*k,ry-6*k);X.moveTo(rx-5*k,ry-5.5*k);X.lineTo(rx+5*k,ry-5.5*k);X.stroke();};
      X.strokeStyle='#000';X.lineWidth=0.9*k+1.1;X.lineCap='round';frame();
      X.strokeStyle=darken ? darkenColor(WOOD.post) : WOOD.post;X.lineWidth=0.9*k;frame();
      X.lineCap='butt';
      let shaft=darken ? darkenColor('#8a5a2b') : '#8a5a2b';
      [[-2,1],[1.5,2.5]].forEach(([ox,ox2])=>{
        const sh=()=>{X.beginPath();X.moveTo(rx+ox*k,ry+k);X.lineTo(rx+ox2*k,ry-13*k);X.stroke();};
        X.strokeStyle='#000';X.lineWidth=0.9*k+1;sh();
        X.strokeStyle=shaft;X.lineWidth=0.9*k;sh();
        X.fillStyle=darken ? darkenColor('#c8c8c8') : '#c8c8c8';X.strokeStyle='#000';X.lineWidth=0.8;
        X.beginPath();X.moveTo(rx+(ox2-1)*k,ry-13*k);X.lineTo(rx+(ox2+1)*k,ry-13*k);X.lineTo(rx+ox2*k,ry-16*k);X.closePath();X.fill();X.stroke();
      });
    }

    // 3D post-and-rail fence along the LEFT END and the long FRONT edge
    // (the right end was drawn earlier, behind the props): posts at
    // corners and evenly along the run, two rails between.
    // its yard's spearmen (barracksCrew: drilling, or out at a foe), before the front fence
    if (e.complete && !e.fell && !darken && !window._ghostDraw && !window._maskDraw) { const c = barracksCrew(e);
      for (const f of c.figs.filter(f => !f.out).sort((a, b) => (a.x + a.z) - (b.x + b.z))) drawYardSpear2D(c, f); }
    yardFence(false);
  }
  else if(e.btype==='MARKET'){
    // Open-air bazaar on a flagstone plaza: striped-awning stalls on posts,
    // goods under each, a freestanding wares cluster, and a central team
    // banner. No enclosed hall (deliberate — see the market plan). 3x3
    // footprint, so bw=96/bhh=48; stalls are small props across the tile.
    //
    // The plaza is WALKABLE (see walkable() in pathfinding.js), so when the
    // market is complete render.js pushes one sortable proxy per part
    // (MARKET_PART_ANCHORS) instead of a single drawable — units then paint
    // between the stalls correctly. `part` selects one piece; part===null
    // (outlines, pixel-hit, construction site) draws everything back→front.
    bh=44;
    const st = siteStage(e);   // (going up: the paving, each stall's posts, the goods, then the tents)
    let only = p => part === null || part === p;
    if(only('ground')){
      if(!st || st.rise>0) drawMarketPlaza(sx, sy, bw, bhh, e.id, darken);
      // Soft prop shadows on the pavement, in the ground layer so plaza
      // walkers draw over them. Shadow, not shape — skip in the mask pass
      // (the union building-shadow pass skips MARKET entirely).
      if(!window._maskDraw && !st){
        X.fillStyle=SHADOW_FILL;
        { const [ox,oz]=SHADOW_CAST, W=(x,z)=>[sx+(x-z)*HALF_TW, sy+(x+z)*HALF_TH]; X.save(); bpath([W(0,0),W(3,0),W(3,3),W(0,3)]); X.clip(); X.beginPath();   // (on the paving: the grass beside it has the plaza's own)
          // a box's shade: its foot and its top's, h tiles up, joined
          const cast=(x,z,a,b,h,h0=0)=>{ const P=[]; for(const y of [h0,h]) for(const [i,j] of [[-1,-1],[1,-1],[1,1],[-1,1]]) P.push(W(x+i*a+ox*y,z+j*b+oz*y)); const q=convexHull(P); q.forEach((s,i)=>i?X.lineTo(...s):X.moveTo(...s)); X.closePath(); };
          for(const [x,z] of [[0.5,0.5],[0.5,2.5],[2.5,0.5]]){ cast(x,z,0.33,0.33,0.6,0.52); cast(x,z,0.25,0.25,0.12); for(const [i,j] of [[1,-1],[1,1],[-1,1]]) cast(x+i*0.28,z+j*0.28,0.03,0.03,0.6); }
          cast(2.5,2.2,0.23,0.21,0.33); cast(2.52,2.68,0.29,0.21,0.2); X.fill(); X.restore(); }
      }
      if(part){ X.globalAlpha=1; return; }
    }

    let canvasL = darken?darkenColor('#efe7d2'):'#efe7d2';
    let canvasR = darken?darkenColor('#d6ccb2'):'#d6ccb2';
    let postC   = darken?darkenColor(WOOD.post):WOOD.post;
    let tccF    = darken?darkenColor(tc):tc;    // lit (front-left) faces
    let tccR    = darken?darkenColor(tcD):tcD;  // shaded (front-right) faces

    // Goods pile centered on (cx,cy): 'crate'|'sacks'|'basket'|'amphorae'.
    let drawGood=(cx,cy,type)=>{
      X.strokeStyle='#000';X.lineWidth=1.1;X.lineJoin='round';
      {   // set out on the ground: (u, v) in tiles from the spot, h px up
        const at=(u,v,h=0)=>[cx+(u-v)*HALF_TW, cy+(u+v)*HALF_TH-h];
        if(type==='crate') gCrate(...at(0,0),8.2,7.4,13,darken);
        else if(type==='sacks'){ gSack(...at(-0.13,-0.13),6.4,11.5,'#bfa36c',darken); gSack(...at(0.17,-0.13),6.4,11.5,'#cdb27a',darken); gSack(...at(-0.13,0.17),6.4,11.5,'#d9c08c',darken); }
        else if(type==='gold'){ const G=['#ffe27a','#f3bb34','#cf9320'], b=(v,h)=>gBlock(...at(0,v,h),7.4,3.7,4.8,G,darken,null,0.16); b(-0.125,0); b(0.125,0); b(0,4.8); }
        else if(type==='stone'){ const S=['#b9bdbb','#959b99','#717876'], b=(u,h)=>gBlock(...at(u,0,h),4.5,4.8,6.4,S,darken); b(-0.14,0); b(0.14,0); b(0,6.4); }
        else { const r=4.4, R=r/TREE_HPX; for(const [v,h] of [[-R,r],[R,r],[0,r*(1+Math.sqrt(3))]]) gLog(at(-0.27,v,h),at(0.29,v,h),r,darken); }
        return; }
      if(type==='crate'){
        const a=9,b=5.2,hh=12, UX=0.894,UY=0.447, VX=-0.894,VY=0.447;
        let A=[cx-a*UX-b*VX, cy-a*UY-b*VY]; // back
        let B=[cx+a*UX-b*VX, cy+a*UY-b*VY]; // right
        let C=[cx+a*UX+b*VX, cy+a*UY+b*VY]; // front (near)
        let D=[cx-a*UX+b*VX, cy-a*UY+b*VY]; // left
        let wR=darken?darkenColor('#87673c'):'#87673c';
        let wL=darken?darkenColor('#a07a48'):'#a07a48';
        let wT=darken?darkenColor('#b58a52'):'#b58a52';
        X.fillStyle=wR;X.beginPath();X.moveTo(B[0],B[1]-hh);X.lineTo(C[0],C[1]-hh);X.lineTo(C[0],C[1]);X.lineTo(B[0],B[1]);X.closePath();X.fill();X.stroke();
        X.fillStyle=wL;X.beginPath();X.moveTo(C[0],C[1]-hh);X.lineTo(D[0],D[1]-hh);X.lineTo(D[0],D[1]);X.lineTo(C[0],C[1]);X.closePath();X.fill();X.stroke();
        X.fillStyle=wT;X.beginPath();X.moveTo(A[0],A[1]-hh);X.lineTo(B[0],B[1]-hh);X.lineTo(C[0],C[1]-hh);X.lineTo(D[0],D[1]-hh);X.closePath();X.fill();X.stroke();
        X.save();X.strokeStyle='rgba(0,0,0,0.28)';X.lineWidth=0.8;
        X.beginPath();X.moveTo(C[0],C[1]-hh*0.5);X.lineTo(D[0],D[1]-hh*0.5);X.stroke();X.restore();
      } else if(type==='sacks'){
        // The SAME plump tied-neck grain sack the trade cart hauls
        // (cartRig2D, js/render-units.js) — stall goods and cart cargo
        // read as one and the same trade. One big + one smaller behind.
        let sc =darken?darkenColor('#cdb98c'):'#cdb98c';
        let sc2=darken?darkenColor('#b6a074'):'#b6a074';
        let tie=darken?darkenColor(WOOD.beam):WOOD.beam;
        let sack=(ax,ay,s)=>{
          X.fillStyle=sc;X.beginPath();X.ellipse(ax,ay,5.2*s,5.6*s,0,0,Math.PI*2);X.fill();bround(ax,ay,5.2*s,5.6*s);X.beginPath();X.ellipse(ax,ay,5.2*s,5.6*s,0,0,Math.PI*2);X.stroke();
          X.beginPath();X.ellipse(ax+1.6*s,ay-6.3*s,1.9*s,1.3*s,0.5,0,Math.PI*2);X.fill();X.stroke();
          X.strokeStyle=tie;X.lineWidth=1.2;
          X.beginPath();X.moveTo(ax-0.6*s,ay-5.1*s);X.lineTo(ax+2.4*s,ay-4.5*s);X.stroke();
          X.strokeStyle='#000';X.lineWidth=1.1;
          X.fillStyle=sc2;X.beginPath();X.ellipse(ax+1.1*s,ay+1.9*s,2.2*s,2.5*s,0,0,Math.PI*2);X.fill();
        };
        sack(cx-6.5,cy+0.5,1.0);
        sack(cx+3.5,cy+1,1.65);
      } else if(type==='gold'){
        // Gold for sale: a stack of INGOT BARS — long, low iso bricks in a
        // 2+1 pyramid, the unmistakable "pile of gold bars" read.
        let gT=darken?darkenColor('#ffd95e'):'#ffd95e';
        let gL=darken?darkenColor('#f0b429'):'#f0b429';
        let gR=darken?darkenColor('#c98b1d'):'#c98b1d';
        let bar=(bx,by)=>{
          const a=8,b=3.2,hh=4.4, UX=0.894,UY=0.447, VX=-0.894,VY=0.447;
          let A=[bx-a*UX-b*VX, by-a*UY-b*VY], B=[bx+a*UX-b*VX, by+a*UY-b*VY];
          let C=[bx+a*UX+b*VX, by+a*UY+b*VY], D=[bx-a*UX+b*VX, by-a*UY+b*VY];
          X.fillStyle=gR;X.beginPath();X.moveTo(B[0],B[1]-hh);X.lineTo(C[0],C[1]-hh);X.lineTo(C[0],C[1]);X.lineTo(B[0],B[1]);X.closePath();X.fill();X.stroke();
          X.fillStyle=gL;X.beginPath();X.moveTo(C[0],C[1]-hh);X.lineTo(D[0],D[1]-hh);X.lineTo(D[0],D[1]);X.lineTo(C[0],C[1]);X.closePath();X.fill();X.stroke();
          X.fillStyle=gT;X.beginPath();X.moveTo(A[0],A[1]-hh);X.lineTo(B[0],B[1]-hh);X.lineTo(C[0],C[1]-hh);X.lineTo(D[0],D[1]-hh);X.closePath();X.fill();X.stroke();
        };
        bar(cx-3.8,cy+3.2);
        bar(cx+5.5,cy+4.2);
        bar(cx+1,cy-2.2); // top bar bridging the two
      } else if(type==='stone'){
        // Stone for sale: two chunky iso blocks + one on top, grey triple
        // (top brightest, left lit, right shaded).
        let sT=darken?darkenColor('#9aa09e'):'#9aa09e';
        let sL=darken?darkenColor('#7e8583'):'#7e8583';
        let sR=darken?darkenColor('#5f6664'):'#5f6664';
        let block=(bx,by,a,b,hh)=>{
          const UX=0.894,UY=0.447, VX=-0.894,VY=0.447;
          let A=[bx-a*UX-b*VX, by-a*UY-b*VY], B=[bx+a*UX-b*VX, by+a*UY-b*VY];
          let C=[bx+a*UX+b*VX, by+a*UY+b*VY], D=[bx-a*UX+b*VX, by-a*UY+b*VY];
          X.fillStyle=sR;X.beginPath();X.moveTo(B[0],B[1]-hh);X.lineTo(C[0],C[1]-hh);X.lineTo(C[0],C[1]);X.lineTo(B[0],B[1]);X.closePath();X.fill();X.stroke();
          X.fillStyle=sL;X.beginPath();X.moveTo(C[0],C[1]-hh);X.lineTo(D[0],D[1]-hh);X.lineTo(D[0],D[1]);X.lineTo(C[0],C[1]);X.closePath();X.fill();X.stroke();
          X.fillStyle=sT;X.beginPath();X.moveTo(A[0],A[1]-hh);X.lineTo(B[0],B[1]-hh);X.lineTo(C[0],C[1]-hh);X.lineTo(D[0],D[1]-hh);X.closePath();X.fill();X.stroke();
        };
        block(cx-4.8,cy+4,6,3.9,7);
        block(cx+5.8,cy+4.8,5.3,3.5,6);
        block(cx+0.8,cy-3.4,5,3.4,6);
      } else { // logs — the LUMBER CAMP's iso log pile (same recipe: round-
        // capped stroke along the SE axis, lit top edge, pale cut end with
        // a growth ring), so market timber matches camp timber.
        // Lighter warm brown than the camp's — matches the crate's wood
        // palette so the wares corner reads as one set.
        let logCol=darken?darkenColor(TREE_BARK):TREE_BARK;
        let endCol=darken?darkenColor(TREE_CUT):TREE_CUT;
        const UX=0.894, UY=0.447;   // SE ground direction
        const VX=-0.894, VY=0.447;  // SW ground direction
        let isoLog=(lx,ly,L,r)=>{
          let x1=lx-L*UX, y1=ly-L*UY, x2=lx+L*UX, y2=ly+L*UY;
          X.lineCap='round';
          X.strokeStyle='#000000';X.lineWidth=r*2+2.4;
          X.beginPath();X.moveTo(x1,y1);X.lineTo(x2,y2);X.stroke();
          X.strokeStyle=logCol;X.lineWidth=r*2;
          X.beginPath();X.moveTo(x1,y1);X.lineTo(x2,y2);X.stroke();
          X.lineCap='butt';
          { const th=Math.atan2(UY,UX), o=r*0.3; X.save();X.beginPath();X.arc(x1,y1,r,th+Math.PI/2,th+Math.PI*1.5);X.arc(x2,y2,r,th-Math.PI/2,th+Math.PI/2);X.closePath();X.clip(); bpoly([[x1-3*r*UX,y1-3*r*UY+o],[x2+3*r*UX,y2+3*r*UY+o],[x2+3*r*UX,y2+3*r*UY+o+4*r],[x1-3*r*UX,y1-3*r*UY+o+4*r]],bsh(0.22)); X.restore(); }
          X.save();X.strokeStyle='rgba(255,255,255,0.25)';X.lineWidth=1;
          X.beginPath();X.moveTo(x1,y1-r+1.2);X.lineTo(x2,y2-r+1.2);X.stroke();
          X.restore();
          X.strokeStyle='#000000';X.lineWidth=1.2;
          X.fillStyle=endCol;
          X.beginPath();X.ellipse(x2,y2,r*0.88,r,0,0,Math.PI*2);X.fill();X.stroke();
          X.save();X.strokeStyle='rgba(0,0,0,0.35)';X.lineWidth=0.8;
          X.beginPath();X.ellipse(x2,y2,r*0.45,r*0.52,0,0,Math.PI*2);X.stroke();X.restore();
          X.strokeStyle='#000';X.lineWidth=1.1;
        };
        // painter's order: farther ground log, nearer one, stacked on top
        isoLog(cx-VX*5.5,cy-VY*5.5+2,10,4);
        isoLog(cx+VX*5.5,cy+VY*5.5+2,10,4);
        isoLog(cx,cy-4.5,10,4);
      }
    };

    // One market stall: a little peaked tent (MARKET_TENT — the TC's canvas): four striped faces from a centre peak down to
    // the eaves, sagging and folded, draped between the four round posts; its goods underneath.
    let stall=(cx,cyc,good,i)=>{
      const w=21,h=10.5,H=24,T=MARKET_TENT,n=T.n,pin=q=>[cx+(q[0]-cx)*0.86,cyc+(q[1]-cyc)*0.86];
      let corners={T:[cx,cyc-h],R:[cx+w,cyc],B:[cx,cyc+h],L:[cx-w,cyc]};
      // a round post (the TC's), up to just under the eave corner
      let post=(g)=>{ const r=1.6, top=g[1]-H+1;
        X.fillStyle=postC; X.fillRect(g[0]-r,top,r,g[1]-top); X.fillStyle=darken?darkenColor('#7c5f40'):'#7c5f40'; X.fillRect(g[0],top,r,g[1]-top); const under=!st||st.p>=siteWhen(i,3); if(under){ X.fillStyle=bsh(0.3); X.fillRect(g[0]-r,top,2*r,5); }   // (the tent's shade)
        X.strokeStyle='#000'; X.lineWidth=1; X.beginPath(); X.moveTo(g[0]-r,top); X.lineTo(g[0]-r,g[1]); X.ellipse(g[0],g[1],r,r/2,0,Math.PI,0,true); X.lineTo(g[0]+r,top); X.stroke();
        if(!under){ X.beginPath(); X.ellipse(g[0],top,r,r/2,0,0,7); X.fillStyle=darken?darkenColor('#b08a5c'):'#b08a5c'; X.fill(); X.stroke(); } };
      // back + side posts, then goods, then the near (front) post over them; the tent over all
      const stand=(p,j)=>sitePost(st, marketPostWhen(i,j), pin(p)[1]+1, H, ()=>post(pin(p)));
      stand(corners.T,0);stand(corners.L,2);stand(corners.R,1);
      sitePiece(st, 0.55+0.1*i, ()=>drawGood(cx,cyc,good), true);
      stand(corners.B,3);
      sitePiece(st, siteWhen(i,3), ()=>{
      const up=p=>[p[0],p[1]-H], apex=[cx,cyc-H-T.rise], L2=(p,q,t)=>[p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t];
      // a face from eave corner a to b (u 0..1), t from the peak (0) down to the eave (1)
      const face=(a,b,lit)=>{
        const A=up(a),B=up(b),cols=[lit?tccF:tccR, darken?darkenColor(lit?TC_CANVAS.tan:TC_CANVAS.tanD):(lit?TC_CANVAS.tan:TC_CANVAS.tanD)];
        const at=(u,t)=>{ const e=L2(A,B,u),p=L2(apex,e,t),c=(u*n)%1; return [p[0],p[1]+T.sag*4*t*(1-t)+T.fold*t*(2-t)*Math.sin(Math.PI*c)+T.drape*4*u*(1-u)*t*t-0.6*clothWind(u,t,cx*0.07+a[0]*0.03)]; };
        const M=6, run=(u,t0,t1)=>{ for(let j=0;j<=M;j++){ const q=at(u,t0+(t1-t0)*j/M); X.lineTo(q[0],q[1]); } };
        for(let i=0;i<n;i++) for(let hh=0;hh<2;hh++){ const u0=(i+hh/2)/n,u1=(i+(hh+1)/2)/n;
          X.fillStyle=cols[i%2]; X.beginPath(); X.moveTo(apex[0],apex[1]); run(u0,0,1); run(u1,1,0); X.closePath(); X.fill();
          if(hh===(lit?1:0)){ X.fillStyle='rgba(0,0,0,0.1)'; X.fill(); } }
        { const flat=(u,t)=>{ const e=L2(A,B,u),p=L2(apex,e,t); return [p[0],p[1]+T.sag*4*t*(1-t)+T.fold*0.6*t*(2-t)+T.drape*4*u*(1-u)*t*t-0.6*clothWind(u,t,cx*0.07+a[0]*0.03)]; }, m=n*6;
          X.beginPath(); for(let j=0;j<=m;j++) X.lineTo(...flat(j/m,0.74)); for(let j=m;j>=0;j--) X.lineTo(...at(j/m,1)); X.closePath(); X.fillStyle=bsh(0.15); X.fill(); }
        X.strokeStyle='#000'; X.lineWidth=1.3; X.lineJoin='round'; X.beginPath(); X.moveTo(apex[0],apex[1]); run(0,0,1);
        for(let j=0;j<=n*6;j++){ const q=at(j/(n*6),1); X.lineTo(q[0],q[1]); } run(1,1,0); X.stroke();
      };
      // back faces first, then the front two (lit: those turned to the upper-left light)
      face(corners.T,corners.L,true); face(corners.R,corners.T,false);
      face(corners.L,corners.B,true); face(corners.B,corners.R,false); });
    };

    // Parts painted back → front (in the proxy path each `only()` hits one).
    // Screen offsets here must stay in step with MARKET_PART_ANCHORS:
    // one stall per back/side corner TILE (the market's trade goods — grain,
    // gold, stone), wood pile + crate on the front corner. Corner tile
    // centers: (±64, bhh) sides, (0, bhh/3) back, (0, bhh*5/3) front.
    if(only('stall_b')) stall(sx,    sy+bhh/3,   'sacks', 0); // back corner: grain
    if(only('stall_l')) stall(sx-64, sy+bhh,     'gold', 1);  // left corner: gold
    if(only('stall_r')) stall(sx+64, sy+bhh,     'stone', 2); // right corner: stone
    if(only('wares')){ // open-ground wares on the front corner: crate
      // tucked BEHIND the log pile (drawn first, logs lap over it)
      { const at=(x,z)=>[sx+(x-z)*HALF_TW, sy+(x+z)*HALF_TH]; sitePiece(st, 0.8, ()=>drawGood(...at(2.5,2.2),'crate'), true); sitePiece(st, 0.88, ()=>drawGood(...at(2.52,2.68),'logs'), true); }
    }
    // Only the last-sorted part (wares) falls through to the shared tail
    // (HP/progress bars), so those draw once per market, on top.
    if(part !== null && part !== 'wares'){ X.globalAlpha=1; return; }
  }
  else if(e.btype==='DOCK'){ bh=34; drawDock2D(e, sx, sy, darken, tc, ownerAge); }
  else if(e.btype==='LCAMP'){
    bh=30;
    // Worn dirt clearing, enlarged past the tile so the oversized props
    // (log pile / ore cart) still sit on worked ground
    if(!inWorld) drawCampClearing(sx, sy, bw, bhh, darken);   // (in the game: the ground's own worn earth)
    // pov3d's LCAMP, projected (tile-local tiles → screen). Dark: a small plank shack in the back-right quadrant, a log pile.
    // Feudal on: a two-storey shed, its gable to the view — a loft door high in it, a hoist beam out
    // over it hauling a log up and down (hoistLength); sawn planks stacked beside it; Castle on a plinth.
    // Drawn back to front: planks, plinth, walls, the beam (under the roof's overhang), roof, the hanging log.
    const W=(x,y,z)=>[sx+(x-z)*HALF_TW, sy+(x+z)*HALF_TH-y*TREE_HPX], dk=c=>darken?darkenColor(c):c, N=28;
    const poly=(pts,col,line=true)=>{X.fillStyle=col;X.beginPath();X.moveTo(...pts[0]);for(const q of pts.slice(1))X.lineTo(...q);X.closePath();X.fill();if(line)X.stroke();};
    const path=pts=>{X.beginPath();X.moveTo(...pts[0]);for(const q of pts.slice(1))X.lineTo(...q);X.closePath();};
    const hull=pts=>{ pts=pts.slice().sort((p,q)=>p[0]-q[0]||p[1]-q[1]); const cr=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]), lo=[], hi=[];
      for(const p of pts){while(lo.length>1&&cr(lo[lo.length-2],lo[lo.length-1],p)<=0)lo.pop();lo.push(p);}
      for(const p of pts.slice().reverse()){while(hi.length>1&&cr(hi[hi.length-2],hi[hi.length-1],p)<=0)hi.pop();hi.push(p);}
      return lo.slice(0,-1).concat(hi.slice(0,-1)); };
    const bark=dk(TREE_BARK), cut=dk(TREE_CUT);
    const log=(cx,y,cz,len,r)=>{ return gLog(W(cx-len/2+r*0.4,y,cz), W(cx+len/2,y,cz), r*TREE_HPX*1.06, darken); };
    X.strokeStyle='#000';X.lineWidth=1.2;X.lineJoin='round';
    const st=siteStage(e), roofAt=siteWhen(0,1);
    if(ownerAge===0){
      darkCampShed(st, sx+14, sy+8, 14, 8, ['#b89868','#987848','#8a6a48','#715539'], sy-21, e, tc, darken);
      {
        const rr=0.075*1.3, ll=0.5*1.3, lz=0.81;                                                       // (1.3× the 3D's: a pile to read at the 2D's scale)
        for(const [y,z,at] of [[rr,lz-rr,0.87],[rr,lz+rr,0.9],[rr*(1+Math.sqrt(3)),lz,0.93]]) sitePiece(st, at, ()=>log(0.29,y,z,ll,rr), true);    // far ground log, near one, the one in their groove
      }
    } else {
      const b0=ownerAge>=2?0.12:0, x0=0.36, z0=0.1, x1=0.94, z1=0.6, wallH=0.58, rise=0.28, xm=(x0+x1)/2, wt=b0+wallH, R=b0+wallH+rise;
      const top=R-0.05, bz=z1+0.17, lr=0.07;
      sitePiece(st, 0.92, ()=>{   // the sawn planks stacked beside it
        const a=0.06,b=0.28,c=0.1,d=0.56,h=0.14;
        poly([W(a,0,d),W(b,0,d),W(b,h,d),W(a,h,d)],dk('#d6b588')); poly([W(b,0,c),W(b,0,d),W(b,h,d),W(b,h,c)],dk('#b8956a')); poly([W(a,h,c),W(b,h,c),W(b,h,d),W(a,h,d)],dk('#e2c49a'));
        X.save();X.strokeStyle='rgba(0,0,0,0.25)';X.lineWidth=0.8;X.beginPath();for(let j=1;j<4;j++){const y=h*j/4;X.moveTo(...W(a,y,d));X.lineTo(...W(b,y,d));X.lineTo(...W(b,y,c));}X.stroke();X.restore(); }, true);
      if(b0 && !(st && st.rise<=0)){ const a=x0-0.02,b=x1+0.02,c=z0-0.02,d=z1+0.02;   // the stone plinth
        poly([W(a,0,d),W(b,0,d),W(b,b0,d),W(a,b0,d)],dk('#c9c1af')); poly([W(b,0,c),W(b,0,d),W(b,b0,d),W(b,b0,c)],dk('#a9a190')); if(st) poly([W(a,b0,c),W(b,b0,c),W(b,b0,d),W(a,b0,d)],dk('#d8d0bd')); }
      const walls=()=>{ { const PX=TREE_HPX, G=[W(x0,b0,z1),W(x1,b0,z1),W(x1,wt,z1),W(xm,R,z1),W(x0,wt,z1)], gH=R-b0;
        X.save(); path(G); X.clip(); faceBoards((u,v)=>W(x0+(x1-x0)*u,b0+gH*v,z1),(x1-x0)*HALF_TW*1.12,gH*PX,'#b89868',e.id+1,darken,BPOST[0]); X.restore();
        faceBoards((u,v)=>W(x1,b0+wallH*v,z1-(z1-z0)*u),(z1-z0)*HALF_TW*1.12,wallH*PX,'#987848',e.id+2,darken,BPOST[1]);
        bink([W(x0,wt,z1),W(x0,b0,z1),W(x1,b0,z1),W(x1,b0,z0),W(x1,wt,z0)],1.2); X.strokeStyle='#000'; X.lineWidth=1.2; }
      bpoly([W(x0,b0,z1),W(x1,b0,z1),W(x1,b0+0.05,z1),W(x0,b0+0.05,z1)],bsh(0.12)); bpoly([W(x1,b0,z0),W(x1,b0,z1),W(x1,b0+0.05,z1),W(x1,b0+0.05,z0)],bsh(0.12));
      bpoly([W(x1,wt,z0),W(x1,wt,z1),W(x1,wt-0.12,z1),W(x1,wt-0.12,z0)],eaveShade(0.3));
        bpoly([W(x0,wt,z1),W(xm,R,z1),W(x1,wt,z1),W(x1,wt-0.09,z1),W(xm,R-0.13,z1),W(x0,wt-0.09,z1)],eaveShade(0.28));
         // the loft door
      { const c=(z0+z1)/2, w=0.09, y=b0+0.26, h=0.09; poly([W(x1,y,c-w/2),W(x1,y,c+w/2),W(x1,y+h,c+w/2),W(x1,y+h,c-w/2)],dk('#3e2a1a')); } };   // a window
      if(st) siteWalls(st, (x,z,h)=>[sx+(x-z)*HALF_TW, sy+(x+z)*HALF_TH-h], [x0,z0,x1,z1], { base:b0*TREE_HPX, H:wallH*TREE_HPX, R:rise*TREE_HPX, end:'z1', L:'#b89868', Rt:'#987848', cap:'#c9a26c', skin:'wood' }, roofAt, darken, walls); else walls();
      sitePiece(st, roofAt, ()=>{
      { const [a1,b1]=W(xm,top,z1-0.05), [a2,b2]=W(xm,top,bz); X.lineCap='round';   // the hoist beam (under the roof's overhang: drawn before it)
        X.strokeStyle='#000';X.lineWidth=4.2;X.beginPath();X.moveTo(a1,b1);X.lineTo(a2,b2);X.stroke();X.strokeStyle=dk('#6e5138');X.lineWidth=2.2;X.stroke();X.lineCap='butt';X.lineWidth=1.2; }
      // the roof (pov3d's roofOn): eaves 0.05 out past the side walls, 0.08 past each gable — its two slopes, inked once at each
      // edge (no drawn thickness: as the house's, drawGableBlock — a thickness strip doubled the line)
      const t=0.035, se=0.05, ov=0.08, slope=rise/((x1-x0)/2), ev=wt+t-slope*se, za=z0-ov, zb=z1+ov;
      X.strokeStyle='#000';X.lineWidth=1.2;
      for(const [xe,shade] of [[x0-se,0],[x1+se,0.14]]){ const q=[W(xe,ev,za),W(xe,ev,zb),W(xm,R+t,zb),W(xm,R+t,za)];   // team shingles, the right slope shaded
        poly(q,dk(tc),false); if(shade){path(q);X.fillStyle=`rgba(0,0,0,${shade})`;X.fill();}
        broof(W(xm,R+t,za),W(xm,R+t,zb),W(xe,ev,zb),W(xe,ev,za)); drawShingles2D(W(xm,R+t,za),W(xm,R+t,zb),W(xe,ev,zb),W(xe,ev,za)); X.strokeStyle='#000';X.lineWidth=1.2; path(q); X.stroke(); } });
      if(e.complete && !st){   // the rope from the beam's end and the log on it, hauled up and down (hoistLength, as the 3D's)
        const hy=top-0.02, L=hoistLength({lo:hy-(b0+lr+0.02), hi:0.12, phase:(e.x*3.1+e.y*1.7)%1}, animTick);
        X.strokeStyle=dk('#3a3027');X.lineWidth=1;X.beginPath();X.moveTo(...W(xm,hy,bz-0.02));X.lineTo(...W(xm,hy-L,bz-0.02));X.stroke();
        log(xm,hy-L,bz-0.02,0.4,lr);
        const [a1,b1]=W(xm,top,z1+0.08), [a2,b2]=W(xm,top,bz); X.lineCap='round';   // the beam's end past the roof, over the log (it hangs from under it)
        X.strokeStyle='#000';X.lineWidth=4.2;X.beginPath();X.moveTo(a1,b1);X.lineTo(a2,b2);X.stroke();X.strokeStyle=dk('#6e5138');X.lineWidth=2.2;X.stroke();X.lineCap='butt';X.lineWidth=1.2; }
    }
  }
  else if(e.btype==='MCAMP'){
    bh=ownerAge===0?30:58;
    // Worn dirt clearing, enlarged past the tile so the oversized props
    // (log pile / ore heaps) still sit on worked ground
    if(!inWorld) drawCampClearing(sx, sy, bw, bhh, darken);   // (in the game: the ground's own worn earth)
    const st=siteStage(e);
    if(ownerAge===0){   // Dark timber mine shed in the back-right quadrant
      darkCampShed(st, sx+14, sy+8, 12, 7, ['#7a6a55','#635546','#55483a','#463b2f'], sy-18, e, tc, darken);
    } else drawShaftHouse2D(sx, sy, e, tc, darken, st);
    {
      const W=(x,y,z)=>[sx+(x-z)*HALF_TW, sy+(x+z)*HALF_TH-y*TREE_HPX], dk=c=>darken?darkenColor(c):c;
      sitePiece(st, 0.3, ()=>{ for (const [x,z,r,y,col] of [[0.24,0.78,0.06,0,'#d1a017'],[0.34,0.72,0.055,0,'#c99815'],[0.3,0.88,0.065,0,'#e8b90f'],[0.4,0.84,0.05,0,'#d1a017'],[0.32,0.8,0.05,0.07,'#e8b90f']].sort((p,q)=>(p[0]+p[1])-(q[0]+q[1]))) {   // the gold heap (pov3d's)
        X.save();X.translate(...W(x,y,z));oreBoulder({bx:0,bz:0,ax:r,ay:r*1.4,az:r,rot:(e.x+x)*5.3+(e.y+z)*2.9,col:dk(col)},2);X.restore(); } }, true);
      sitePiece(st, 0.4, ()=>{ if(ownerAge===0) for (const [x,z,r,col] of [[0.6,0.96,0.07,'#8c8c8c'],[0.8,0.8,0.15,'#9d9d9d']]) {      // the boulders, far to near
        X.save();X.translate(...W(x,0,z));oreBoulder({bx:0,bz:0,ax:r,ay:r*1.7,az:r,rot:(e.x+x)*7.1+(e.y+z)*3.3,col:dk(col)},2.4);X.restore(); }
      else for (const [x,z,r,y] of [[0.84,0.9,0.06,0],[0.9,0.76,0.055,0],[0.73,0.88,0.045,0],[0.8,0.8,0.07,0],[0.85,0.82,0.05,0.07]].sort((p,q)=>(p[0]+p[1])-(q[0]+q[1]))) {   // the stone heap (pov3d's)
        X.save();X.translate(...W(x,y,z));oreBoulder({bx:0,bz:0,ax:r,ay:r*1.4,az:r,rot:(e.x+x)*7.1+(e.y+z)*3.3,col:dk('#9d9d9d')},2);X.restore(); } }, true);
      X.strokeStyle='#000000';X.lineWidth=1.2;
    }
  }
  else if(e.btype==='MILL'){
    // Age-progressed mill body under a tall pointed cone cap:
    //  DARK    — hexagonal timber smock: three visible plank facets
    //  FEUDAL+ — round stone tower mill: curved silhouette, cylindrical
    //            shading bands, masonry courses
    bh=72;
    let by = sy + bhh;                 // tower centered on the 2x2 footprint
    // Dark's hex smock tapers hard; the stone tower keeps a gentler taper
    // so it reads as a CYLINDER with a slight batter, not a cone
    let W0=ownerAge===0 ? bw*0.52 : bw*0.46, W1=ownerAge===0 ? bw*0.27 : bw*0.4;
    let H=48, ty=by-H;
    const lerp=(a,b,t)=>a+(b-a)*t;
    const wAt=t=>lerp(W0,W1,t);        // half-width at height-fraction t (0=base,1=top)
    const yAt=t=>lerp(by,ty,t);
    const dip=t=>wAt(t)*(ownerAge===0 ? 0.40 : 0.5);   // how far the front of the ring bulges below the side corners (a circle's, seen: half its width)
    X.lineJoin='round';
    // a point on the wall: u -1..1 round its front (Dark: across its three facets; else by angle), q up it
    const millAt = (u, q) => ownerAge === 0 ? [sx + u * wAt(q), yAt(q) + dip(q) * Math.min(1, (1 - Math.abs(u)) / 0.6)] : [sx + Math.sin(u * Math.PI / 2) * wAt(q), yAt(q) + Math.cos(u * Math.PI / 2) * dip(q)];
    const st = siteStage(e), us = ownerAge === 0 && !(st && st.jag) ? [-1, -0.4, 0.4, 1] : Array.from({ length: 25 }, (_, i) => i / 12 - 1), wallK = t => 1 - (ownerAge ? SITE_TH : 0.12) * HALF_TW * Math.SQRT2 / wAt(t),   // (wallK: how far in the inner face stands, as the 3D's)
      near = (t, k = 1, far = false) => us.map((u, i) => { const s = typeof t === 'function' ? t(u, far) : t, K = typeof k === 'function' ? k(s) : k, p = millAt(u, s); return [sx + (p[0] - sx) * K, yAt(s) + (far ? -1 : 1) * (p[1] - yAt(s)) * K]; });
    const capAt = siteWhen(0, 2);
    const body = () => { millBody(millAt, ownerAge, e.id, darken);
      const ringBand = (t0, t1, a) => bpoly(near(t0).concat(near(t1).reverse()), a);
      ringBand(0.8, 1, eaveShade(0.3)); ringBand(0, 0.08, bsh(0.12)); };
    if (st && st.bare(capAt)) { // open at the top till its cap is down: its wall's rim, the far side's inner face, then the near side, cut at the build line
      const q = st.jag ? (u, far) => { const a = u * Math.PI / 2; return Math.max(0.03, st.rise - Math.min(st.rise, 0.03 + 0.4 * (1 - st.rise)) * ruinNoise(3 + 2.4 * Math.sin(a), 3 + (far ? -2.4 : 2.4) * Math.cos(a), st.jag.seed)); } : Math.max(0.03, st.rise), r = W0 / (HALF_TW * Math.SQRT2), cols = [['#ab875b', '#d0ac76'], ['#d9c3a0', '#f0e2c6'], ['#c9c0ab', '#e8e0cf']][ownerAge], sc = siteScaffold(st, (x, z, h) => [sx + (x - z) * HALF_TW, sy + (x + z) * HALF_TH - h], [1 - r, 1 - r, 1 + r, 1 + r], H, capAt, darken);
      const far = (t, k = 1) => near(t, k, true), ring = (t, k) => near(t, k).concat(far(t, k).reverse());
      const dk = c => darken ? darkenColor(c) : c, rim = ring(q, 1), hole = ring(q, wallK), sub = pts => { pts.forEach((p, i) => i ? X.lineTo(...p) : X.moveTo(...p)); X.closePath(); };
      sc(true); if (st.rise > 0) { siteInk([...far(q)]);
      if (shapeOnly()) bpoly(rim, '#000'); else {   // (the far wall inside, the ground left clear in the middle; then the wall's top)
        X.save(); bpath(hole); X.clip(); X.beginPath(); X.rect(-1e5, -1e5, 2e5, 2e5); sub(ring(0, wallK(0))); X.clip('evenodd'); bpoly(hole, dk(cols[0]));
        const back = far(0, wallK(0)), up2 = far(1, wallK(1)), P = (u, v) => { const i = u * (back.length - 1), a = Math.floor(i), k = i - a, n = Math.min(a + 1, back.length - 1), at = R => bmix(R[a], R[n], k); return bmix(at(back), at(up2), v); };
        if (ownerAge === 1) { for (const u of [0.18, 0.5, 0.82]) bpoly(facePatch(P, u - 0.025, u + 0.025, 0, 1), dk(WOOD.beam)); for (let i = 0; i < 24; i++) bpoly(facePatch(P, i / 24, (i + 1) / 24 + 0.004, 0.42, 0.495), dk(WOOD.beam)); }
        else { const n = 8; X.strokeStyle = 'rgba(60,45,30,0.25)'; X.lineWidth = 0.9; X.beginPath(); for (let i = 1; i < n; i++) { for (let j = 0; j <= 24; j++) j ? X.lineTo(...P(j / 24, i / n)) : X.moveTo(...P(0, i / n)); } if (ownerAge) for (let i = 0; i < n; i++) for (let j = 1; j < 7; j++) { const u = (j + (i % 2) * 0.5) / 7; X.moveTo(...P(u, i / n)); X.lineTo(...P(u, (i + 1) / n)); } X.stroke(); }
        X.restore();
        X.beginPath(); sub(rim); sub(hole); X.fillStyle = dk(cols[1]); X.fill('evenodd'); siteSoft(hole.concat([hole[0]])); }
      const cut = near(0).concat(near(q).reverse()); X.save(); bpath(cut); X.clip(); bareWalls(true, body); X.restore(); siteInk(cut.concat([cut[0]])); } sc(false); }
    else body();
    sitePiece(st, capAt, () => millTop(e, sx, by, ty, millAt, ownerAge, W1, dip(1), tc, darken, e.complete && visible));
    if (st) sitePiece(st, siteWhen(1, 2), () => millTop(e, sx, by, ty, millAt, ownerAge, W1, dip(1), tc, darken, visible, true));
  }
  else if(e.btype==='CASTLE'){
    // CASTLE_PARTS, back to front: stone blocks (the TC keep's masonry, lit the same), merlons the TC's size round every
    // crenellated top, arrow slits in the towers, windows in the keep, the gate's arch, the keep's team spire and flag.
    const at = (u, v) => [sx + (u - v) * HALF_TW, sy + (u + v) * HALF_TH];
    const cL = '#ded5c2', cR = '#bcb29b', cT = '#ece4d2', ink = darken ? darkenColor('#1c1c1c') : '#1c1c1c';
    const onFace = (u, v, m, fn) => { const [fx, fy] = at(u, v); X.save(); X.translate(fx, fy); X.transform(1, m, 0, 1, 0, 0); fn(); X.restore(); };
    const slit = (h0, h, w) => { return fortSlit(0, -h0 - h / 2, 0, w, h, darken); };
    let front = null;   // (a crown under a spire: its far merlons go before the spire, its near ones after)
    // the garrison in its yard (render-units' castleYard), each drawn before the first part standing in front of it;
    // round the back, out of sight
    const Y = e.complete && visible && !e.fell ? castleYard(e) : null;
    // (going up: every part rises together, in one scaffold, the towers and the keep open at the top; the spire last)
    const st = siteStage(e), top = CASTLE_PARTS[3][1].y1 + 7, up = st ? top * st.rise : 1e3, roofAt = siteWhen(0, 1), sc = st ? siteScaffold(st, (x, z, h) => { const [X0, Y0] = at(x, z); return [X0, Y0 - h]; }, [0, 0, 4, 4], top, roofAt, darken) : null;
    if (sc) sc(true);
    const hidden = f => f.u < 0.08 || (f.v < 0.08 && f.u < 3.92);
    let yard = Y ? Y.list.filter(f => !f.top && !hidden(f)) : [];
    // a tower's crew, among its crown's merlons ([u, v, draw] for castleMerlons)
    const towerCrew = q => Y ? Y.list.filter(f => { const T = f.top && CASTLE_TOWERS[CASTLE_POSTS[f.post].t]; return T && T.tu === Math.round(q.b[0]) && T.tv === Math.round(q.b[1]); })
      .map(f => [f.u, f.v, () => { const [px, py] = at(f.u, f.v); X.save(); X.translate(px, py - CASTLE_TOP + CASTLE_SUNK); X.scale(UNIT_SCALE, UNIT_SCALE); drawPerson2D(castleYardFig2D(e, f, Y)); X.restore(); }]) : [];
    const yardFig = f => { const [px, py] = at(f.u, f.v); X.save(); X.translate(px, py); X.scale(UNIT_SCALE, UNIT_SCALE); drawPerson2D(castleYardFig2D(e, f, Y)); X.restore(); };
    const yardBefore = grp => { const now = yard.filter(f => grp.some(q => (q.b[0] >= f.u && q.b[3] > f.v) || (q.b[1] >= f.v && q.b[2] > f.u)));
      if (now.length) { now.sort((a, b) => a.u + a.v - b.u - b.v).forEach(yardFig); yard = yard.filter(f => !now.includes(f)); } };
    for (const grp of CASTLE_PARTS) { yardBefore(grp); for (const q of grp) {
      const [u0, v0, u1, v1] = q.b, n = u1 - u0, [tx, ty] = at(u0, v0), um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
      if (up <= q.y0 + 1 || (st && st.jag && q.kind === 'crown')) continue;
      if (q.kind === 'roof') { sitePiece(st, roofAt, () => { const w = n * HALF_TW, y = ty - q.y0 + w / 2, A = [tx, y - w / 2 - q.rise + n * HALF_TH], B = [tx, y + w / 2]; for (const [c, E] of [[tc, [tx - w, y]], [tcD, [tx + w, y]]]) { bpoly([A, B, E], darken ? darkenColor(c) : c); broof(A, A, B, E); drawShingles2D(A, A, B, E, 7); } softEdge(A, B); bink([A, [tx - w, y], B, [tx + w, y], A]); });
        if (front) { castleMerlons(front, at, cL, cR, cT, darken, true, [], st && st.ruin ? st.ruin.left : 1); front = null; } continue; }
      const over = grp[grp.indexOf(q) + 1];   // (a crown overhanging it: its shade along the top)
      const y1 = st && st.ruin ? q.y1 * st.rise : Math.min(q.y1, up), art = () => {
      drawIsoBox(at, u0, v0, u1, v1, q.y0, q.kind === 'shaft' || q.kind === 'keep' ? q.y1 : y1, cL, cR, cT, darken, over && over.kind === 'crown' ? 6 : 0);
      if (q.kind === 'wall') { const up = (u, v, h) => { const [x, y] = at(u, v); return [x, y - h]; }, H = y1;
        if (q.edge === 'v1') bpoly([up(u0, v1, 0), up(u0 + 0.13, v1, 0), up(u0 + 0.13, v1, H), up(u0, v1, H)], bsh(0.26));
        if (q.edge === 'u1') bpoly([up(u1, v1, 0), up(u1, v1 - 0.13, 0), up(u1, v1 - 0.13, H), up(u1, v1, H)], bsh(0.26)); }
      // (its two seen faces: the left, along u at v1 — slope +½ — and the right, along v at u1 — slope −½)
      if (q.kind === 'shaft') { if (q.out.includes('z1')) onFace(um, v1, 0.5, () => slit(20, 10, 2.6)); if (q.out.includes('x1')) onFace(u1, vm, -0.5, () => slit(20, 10, 2.6)); }
      if (q.kind === 'keep') for (const [fu, fv, m] of [[um, v1, 0.5], [u1, vm, -0.5]]) onFace(fu, fv, m, () => { { const A = (w, h, b) => { X.beginPath(); X.moveTo(-w, -36 + b); X.lineTo(-w, -44); X.arc(0, -44, w, Math.PI, 0); X.lineTo(w, -36 + b); X.closePath(); }; A(5.1, 0, 1.6); X.fillStyle = darken ? darkenColor('#efe8d8') : '#efe8d8'; X.fill(); X.strokeStyle = 'rgba(60,45,30,0.35)'; X.lineWidth = 0.8; X.stroke(); A(3.4, 0, 0); X.fillStyle = darken ? '#0c0c0c' : '#2a211c'; X.fill(); return; } X.fillStyle = ink; X.beginPath(); X.moveTo(-3.5, -36); X.lineTo(-3.5, -44); X.arc(0, -44, 3.5, Math.PI, 0); X.lineTo(3.5, -36); X.closePath(); X.fill(); });
      };
      if (y1 < q.y1 && (q.kind === 'shaft' || q.kind === 'keep' || st.ruin)) siteShell((x, z, h) => { const [px, py] = at(x, z); return [px, py - h]; }, q.b, y1, { H: q.y1, L: cL, Rt: cR, cap: cT, skin: 'stone', bare: true, jag: st.jag, th: q.kind === 'wall' ? 0.21 : SITE_TH }, darken, art); else art();
      if (up < q.y1 + (st && !st.ruin ? 0.5 : 3) || (st && st.jag)) continue;
      const tall = st && !st.ruin ? Math.min(7, up - q.y1) : 7;   // (its merlons grow out of it, the last of the wall)
      if (q.kind === 'wall' || q.kind === 'crown') { const up = (u, v) => { const [x, y] = at(u, v); return [x, y - q.y1]; }; bink(q.edge === 'u1' ? [up(u1, v0), up(u1, v1)] : q.edge === 'v1' ? [up(u0, v1), up(u1, v1)] : q.edge ? [up(u0, v1), up(u1, v1), up(u1, v0)] : [up(u0, v1), up(u1, v1), up(u1, v0)]); }
      const spired = q.kind === 'crown' && grp[grp.indexOf(q) + 1] && grp[grp.indexOf(q) + 1].kind === 'roof';
      if (q.kind === 'crown' && !spired) castleFloor(q, at, cL, cR, darken);
      if (q.kind === 'wall' || q.kind === 'crown') castleMerlonShade(q, at, st && st.ruin ? st.ruin.left : 1, tall);
      if (q.kind === 'wall' || q.kind === 'crown') castleMerlons(q, at, cL, cR, cT, darken, spired ? false : null, grp[0].kind === 'shaft' ? towerCrew(q) : [], st && st.ruin ? st.ruin.left : 1, tall);
      if (spired) front = q;
    } }
    yardBefore([{ b: [99, 99, 99, 99] }]);   // (the rest: out in front)
    if (sc) sc(false);
    const [kx, ky] = at(2, 2); bh = 92;
    if (e.complete && visible && flagStands(st)) drawWavingFlag(kx, ky - 95, 0, tc, tcD, 30);   // (flying clear over the keep's merlons)
  }
  else if(isTowerBtype(e.btype)){
    // TOWER and its dark-age wooden kin PTOWER share one body: PTOWER is a
    // shorter timber shaft that ALWAYS wears the peaked cap (no stone/merlon
    // age progression — upgrading swaps btype to TOWER outright, see
    // execUpgradeWalls). Base block, arrow slits, wall-link stubs and flag are
    // otherwise identical; only material/height/slit-size/cap/flag differ.
    let isP = e.btype === 'PTOWER';
    bh = isP ? 30 : 36;
    let linkY = sy + 16;
    let wallH = 14;

    // Watch Tower — 3 stacked blocks. Base is shifted so its
    // front-bottom vertex lands on linkY (sy+16), same as wall pillars,
    // so the wall link's near edge meets the tower with no gap. Drawn
    // before the links (like WALL's pillar) since the links extend
    // toward the viewer and should overlap the tower's base, not be
    // hidden behind it.
    // Age look (tower unlocks at Feudal): FEUDAL keeps the peaked
    // team-color cap; CASTLE swaps it for a crenellated flat top —
    // same wood→stone→merlons progression as the TC and barracks tower.
    // The tower IS a gate bastion, just taller — same 14x7 footprint,
    // same stone-wall palette (GATE/WALL pf stone), same merlon cap —
    // so a tower embedded in a wall run reads as kin to the gate posts.
    // Feudal wears a peaked team-color roof; Castle swaps it for merlons.
    let towerH = isP ? 32 : 40; // gate posts use pillarH 22
    // topLight at every age: the crown's front rim edges take the light
    // seam stroke — a hard black diamond outline showed as a dark ring
    // around the base of the Feudal peaked cap (which is 12 wide vs 14).
    { const cren = !isP && ownerAge >= 2, sd = e.x * 7 + e.y * 13, st = siteStage(e), topAt = siteWhen(0, 1), h = 14 / HALF_TW / 2, F = FORT[isP ? 'boards' : 'stone'];
      const shaft = () => fortBlock(sx, linkY, 14, towerH, isP ? 'boards' : 'stone', isP ? '#c8a878' : FORT.stone[2], darken, sd, null, cren);
      if (st) siteWalls(st, (x, z, y) => [sx + (x - z) * HALF_TW, linkY + (x + z) * HALF_TH - y], [-h, -h, h, h], { H: towerH, L: F[0], Rt: F[1], cap: isP ? '#c8a878' : FORT.stone[2], skin: isP ? 'wood' : 'stone' }, topAt, darken, shaft); if (!st || (cren && st.p >= topAt)) shaft();   // (its top closed over as the merlons go on)
      sitePiece(st, topAt, () => { if (cren) fortCrown(sx, linkY, 14, towerH, darken); else fortRoof(sx, linkY, 14, towerH, isP ? 16 : 18, tc, tcD, darken); }); }

    // South and East links can both originate from this same corner
    // point, same as GATE's front post (which also has two links
    // diverging from one vertex) — use d1=8 there too so the two stubs
    // clear each other instead of clipping at the shared vertex.
    // South neighbor (y+1) — towers join runs of EITHER material; the link
    // stub takes the neighbor's material so it reads as that run continuing.
    if (drawsWallStubs(e)) {
    let sN = getConnectedBuilding(e.x, e.y + 1);
    if (isWallLike(sN) && !isWallBtype(sN.btype)) {
      let m2 = towerLinkMat(e, sN), lt2 = m2!=='wood'?4.5:3.5;
      drawWallLink(sx, linkY - 0.5, -32, 16, wallH * wlRise(e.x, e.y, e.x, e.y + 1), darken, 8, _wlBare(e.x, e.y + 1) ? 0 : m2!=='wood'?5:lt2*Math.sqrt(5)/2, null, tc, lt2, false, m2, wallLift(e.x, e.y));
    }

    // East neighbor (x+1)
    let eN = getConnectedBuilding(e.x + 1, e.y);
    if (isWallLike(eN) && !isWallBtype(eN.btype)) {
      let m3 = towerLinkMat(e, eN), lt3 = m3!=='wood'?4.5:3.5;
      drawWallLink(sx, linkY - 0.5, 32, 16, wallH * wlRise(e.x, e.y, e.x + 1, e.y), darken, 8, _wlBare(e.x + 1, e.y) ? 0 : m3!=='wood'?5:lt3*Math.sqrt(5)/2, null, tc, lt3, false, m3, wallLift(e.x, e.y));
    }
    for (const [ddx, ddy, ox, oy] of [[1, -1, 64, 0], [1, 1, 0, 32]]) if (_wlStub(e.x + ddx, e.y + ddy) && !diagGateAt(e.x + ddx, e.y + ddy) && wallDiag(_wlLike, e.x, e.y, ddx, ddy)) {
      let m4 = towerLinkMat(e, getConnectedBuilding(e.x + ddx, e.y + ddy)), lt4 = m4!=='wood'?4.5:3.5;
      drawWallLink(sx, linkY - 0.5, ox, oy, wallH, darken, ox ? 8 : 4, ox ? 8 : 4, null, tc, lt4, false, m4, wallLift(e.x, e.y));
    }
    }

    // Castle: pole planted on the back merlon's cap (sy-40), matching the
    // TC. Feudal / palisade: pole rises from the peaked cap's apex (sy-42).
    if (e.complete && visible && flagStands(siteStage(e))) drawWavingFlag(sx, sy, ((!isP && ownerAge < 2) ? 40 : 32) - (isP ? 4 : ownerAge < 2 ? 2 : 0), tc, tcD);
  }
  else if(isWallBtype(e.btype)){
    bh=14;
    // The piece's art — its post, and the slabs to its forward neighbours, in its own material — is wallPiece's (shared
    // with its ghost). part 'body' = the post only, 'link' = the slabs only: the hit test (input.js wallGateHitPart)
    // renders each in isolation to tag a click as pillar vs walkway. A finished tile in the plain pass is the same art
    // until something wallPiece reads changes: baked (drawBaked). Sites, ghosts, the hit-test parts and the silhouette
    // passes draw live.
    let mat = wallMatOf(e);
    if (mat === 'wood' && part === null && !window._maskDraw && !window._selOutline && isHurtWall(e)) wallLeft(e);   // (how far down it is moves on: paleStage)
    const W = wallPiece(e.x, e.y, mat, e), [bw, bt, bh2] = W.box;   // (its art's box: half its width, up, height)
    // (on hills the bake is keyed on the ground it stands on: its own tile's corners)
    const lift = wallLift(e.x, e.y), slack = lift ? 32 : 0; let lay = '';
    if (lift) { const n = MAP + 1; for (let j = 0; j <= 1; j++) for (let i = 0; i <= 1; i++) lay += Math.round(elev[Math.min(MAP, e.y + j) * n + Math.min(MAP, e.x + i)] * ELEV_PX * 2) + ','; }
    // (on a hill the bake sits at its exact height, not the nearest pixel: neighbours rounded apart leave a step where
    // a run passes from one to the next)
    const lh = lift ? groundH(e.x + 0.5, e.y + 0.5) * ELEV_PX : 0, sub = lift ? Math.round(p.sy + lh) - lh - Math.round(p.sy) : 0;
    // (a silhouette pass — outlines behind trees and buildings, the selection ring — needs only the piece's shape:
    // the image the frame's own draw baked)
    const sil = window._maskDraw && part === null && !window._ghostDraw ? _bakes.get(e) : null;
    if (sil) X.drawImage(sil.c, sx - bw, sy + sub - bt - slack, bw * 2, bh2 + 2 * slack);
    else if (part === null && !window._maskDraw && !window._selOutline && mat !== 'wood' && isHurtWall(e)) { const v = wallLeft(e);   // (broken: its top bare)
      drawBaked(e, mat + '|r' + v + '|' + tc + '|' + (darken ? 1 : 0) + '|' + W.key + '|' + lay, sx, sy + sub, -bw, -bt - slack, bw * 2, bh2 + 2 * slack, (ax, ay) =>
        sinkArt(bw * 2, bh2 + 2 * slack, ax, ay, v, x => Math.abs(x) <= 10 && !_wlBare(e.x, e.y) ? 22 : 14, (e.x - e.y) * 32, 77, (ox, oy) => W.art(ox, oy, FORT.stone[2], darken, lift))); }
    else if (part === null && !window._ghostDraw && !window._maskDraw && !window._selOutline)
      drawBaked(e, mat + '|' + tc + '|' + (darken ? 1 : 0) + '|' + W.key + '|' + lay, sx, sy + sub, -bw, -bt - slack, bw * 2, bh2 + 2 * slack, (ax, ay) => W.art(ax, ay, tc, darken, lift));
    else W.art(sx, sy, tc, darken, lift, part !== 'link', part !== 'body');
    if (part === 'body') { X.globalAlpha = 1; return; }
    // A house it runs into behind it (wallStopBare): the house's eave hangs over the wall's end — the house again, over
    // it, clipped to its roof's near slope (houseRoof2D, grown a pixel: its outline — more takes in the house's wall under the eave)
    if (part === null && !window._maskDraw && !window._ghostDraw && !window._selOutline) for (const [dx, dy] of [[0, -1], [-1, 0]]) {
      if (!wallStopBare(_wlLike, getConnectedBuilding, e.x, e.y, dx, dy)) continue;
      const hb = getConnectedBuilding(e.x + dx, e.y + dy), R = houseRoof2D.get(hb); if (!R) continue;
      const mx = R.reduce((t, q) => t + q.x, 0) / R.length, my = R.reduce((t, q) => t + q.y, 0) / R.length, a = X.globalAlpha;
      X.save(); X.beginPath();
      R.forEach((q, i) => { const d = Math.hypot(q.x - mx, q.y - my) || 1, k = (d + 1) / d, px = mx + (q.x - mx) * k, py = my + (q.y - my) * k; i ? X.lineTo(px, py) : X.moveTo(px, py); });
      X.closePath(); X.clip(); X.globalAlpha = 1; window._roofRedraw = true; drawBuilding(hb); window._roofRedraw = false; X.restore(); X.globalAlpha = a; }
  }

  else if(isGateBtype(e.btype)){
    let mat = wallMatOf(e);
    // (stone: the walls' own two greys — the gate's posts and its wall run are one piece of masonry)
    let pf = mat !== 'wood' ? ['#cfc8b6', '#aca392', '#b0b0a4'] : [WOOD.L, WOOD.R, WOOD.top];
    // Link stubs must match the wall runs they join: the palisade is
    // skinnier (3.5 half-thickness) than stone (4.5), and the far-end
    // trim is the matching pillar-face distance so no gap opens.
    let lth = mat !== 'wood' ? 4.5 : 3.5;   // (the walls' own half-thickness: a stub runs on into a post-less piece)
    let dEnd = mat !== 'wood' ? 5 : lth * Math.sqrt(5) / 2;
    let pillarH = 28;
    bh = pillarH;
    let t1sx, t1sy, t2sx, t2sy;
    let wallLineNS = e.h > e.w;
    // Gate length in tiles (2 or 3). The two bastion posts sit at the two
    // ENDS of the run and the sliding door spans between them, so the far
    // post is (n-1) tile-steps from the near one. One +x tile step is
    // (+32,+16) on screen; one +y step is (-32,+16).
    let n = Math.max(e.w, e.h);
    if (wallLineNS) {
      // N-S Gate (footprint 1xN) - NE-SW direction
      t1sx = sx;                 t1sy = sy + 16;
      t2sx = sx - 32 * (n - 1);  t2sy = sy + 16 + 16 * (n - 1);
    } else {
      // E-W Gate (footprint Nx1) - NW-SE direction
      t1sx = sx;                 t1sy = sy + 16;
      t2sx = sx + 32 * (n - 1);  t2sy = sy + 16 + 16 * (n - 1);
    }

    // On a slanted run (one tile: diagGateAt): its posts along it, DIAG_POST off its centre.
    const dg = diagGateAt(e.x, e.y);
    if (dg === 1) { t1sx = sx - 64 * DIAG_POST; t2sx = sx + 64 * DIAG_POST; t1sy = t2sy = sy + 16; }
    else if (dg === 2) { t1sx = t2sx = sx; t1sy = sy + 16 - 32 * DIAG_POST; t2sy = sy + 16 + 32 * DIAG_POST; }
    let dx = t2sx - t1sx, dy = t2sy - t1sy;
    let gp = visible ? gateDrawn(e) : 0; // frozen closed in shroud
    let slideY = gp * 26;
    // (damaged: its posts let down as the walls are, their tops bare; the door stands)
    const hurtV = !window._maskDraw && !window._selOutline && isHurtWall(e) ? wallLeft(e) : 1, topC = hurtV < 1 ? FORT.stone[2] : tc;
    const gatePost = (k, px, py, draw) => { if (hurtV >= 1) { draw(px, py); return; } const S = _ruins2D.get(e); let o = S.bakes.get(k); if (!o) S.bakes.set(k, o = {});
      drawBaked(o, hurtV + '|' + ownerAge + '|' + (darken ? 1 : 0), Math.round(px), Math.round(py), -20, -48, 40, 62, (ax, ay) => sinkArt(40, 62, ax, ay, hurtV, () => pillarH, k * 40, 77, draw)); };

    const paleGate = mat === 'wood', PO = PALE.post, po = { dk: c => darken ? darkenColor(c) : c, tc, band: PO.band };
    const gStage = paleGate ? paleStage(e) : null; if (gStage && gStage.left != null) wallLeft(e);
    const palePost = (px, py, k) => { const l = paleLogAt(e, gStage, k, 0, PO.h, PO.tip, k), a = [px, py, PO.r, l.h, l.tip], q = { ...po, broken: l.broken };
      if (!l.h) { drawPaleHole(px, py, PO.r, po.dk); return; } drawPaleLog(...a, { ...q, hull: true }); drawPaleLog(...a, q); };
    const turnedPost = (px, py) => { const cr = ownerAge >= 2 && hurtV >= 1, w = 14 * Math.SQRT1_2, F = FORT.stone;   // (square to its run)
      drawWallPostTurned(px, py, w, w / 2, pillarH, mixHex(F[0], F[1]), cr ? FORT.stone[2] : topC, darken, null, true); if (cr) turnedCrown(px, py, w, w / 2, pillarH, darken); };

    // The door. Across the screen it stands behind both posts (drawn first); on any other run, between the back and the front one.
    const doorArt = () => {
      if (e.complete ? !e.fell : gStage && gStage.up > 0.84) {
        let Lg = Math.hypot(dx, dy), ux = dx / Lg, uy = dy / Lg;
        const trim = paleGate ? PO.r * (dg === 1 ? 1 : dg === 2 ? 0.5 : Math.sqrt(5) / Math.SQRT2 / 2) : dg === 1 ? 14 * Math.SQRT1_2 : dg === 2 ? 7 * Math.SQRT1_2 : 9;   // (across the screen: its end lines under the posts' own)
        const GT = 1; // ground-plane shift away from the viewer, in px
        drawWallLink(t1sx + (dg ? 0 : ux * GT), t1sy - slideY - (dg ? 0 : uy * GT), dx, dy,
                     16, darken, trim, trim, '#8b5a2b', '#a5723a', 2, true);
      }
    };
    if (dg === 1 && (part === null || part === 'body')) doorArt();

    // part 'body' (hit test, input.js): the posts + door WITHOUT the wall
    // stubs, which visually belong to the adjoining run — so a click on a stub
    // doesn't select the gate. Enters both post blocks; stubs are skipped below.
    if (part === 'back' || part === null || part === 'body') {
      // 1. Draw back post (Tower 1 - larger bastion centered at t1sy-7)
      // Pre-Castle the post top is team-colored like the wall walkways
      // (single flat color); at Castle the merlons take over the cap.
      let postTop = ownerAge >= 2 ? pf[2] : tc;
      // (stone on a diagonal run: the posts stand turned, square to it)
      if (paleGate) palePost(t1sx, t1sy, 0);
      else if (dg) gatePost(1, t1sx, t1sy, turnedPost);
      else { const cr = ownerAge >= 2 && hurtV >= 1; gatePost(1, t1sx, t1sy, (px, py) => { fortBlock(px, py, 14, pillarH, 'stone', cr ? FORT.stone[2] : topC, darken, e.x * 7 + e.y * 13 + 1, null, cr); if (cr) fortCrown(px, py, 14, pillarH, darken); }); }

      // Battlements only on the STONE gate — a timber palisade gate has
      // plain post tops; the merlons are part of the Feudal upgrade look.
      

      // 1. Draw connection links for Post 1 (back post centered at t1sy).
      // Skipped for 'body' (hit test), the selection outline, and gate ghosts:
      // the stubs belong to the adjoining run, not the gate (drawsWallStubs).
      let wallH = 14;
      if (part !== 'body' && !dg && drawsWallStubs(e)) {
      if (wallLineNS) {
        // N-S Gate: Post 1 is at (e.x, e.y). Perpendicular connection goes East (x+1).
        if (_wlStub(e.x + 1, e.y)) {
          drawWallLink(t1sx, t1sy - 0.5, 32, 16, wallH * wlRise(e.x, e.y, e.x + 1, e.y), darken, 5, _wlBare(e.x + 1, e.y) ? 0 : dEnd, null, tc, lth, false, mat, wallLift(e.x, e.y));
        }
      } else {
        // E-W Gate: Post 1 is at (e.x, e.y). Perpendicular connection goes South (y+1).
        if (_wlStub(e.x, e.y + 1)) {
          drawWallLink(t1sx, t1sy - 0.5, -32, 16, wallH * wlRise(e.x, e.y, e.x, e.y + 1), darken, 5, _wlBare(e.x, e.y + 1) ? 0 : dEnd, null, tc, lth, false, mat, wallLift(e.x, e.y));
        }
      }
      }

      if (part === 'back') {
        X.globalAlpha = 1;
        return;
      }
    }

    // Sliding solid wood gate door — its OWN depth layer (gate_door proxy)
    // anchored at the archway centre, so a unit on the far side sorts BEHIND
    // it (occluded/silhouetted) instead of drawing in front of an origin-
    // anchored slab. Same style/placement as a wall extension (drawWallLink),
    // wood-brown, sliding up into the bastions as gateProgress 0->1. Stays
    // exactly PARALLEL to the run (any per-end twist read as the whole gate
    // rotating) and is TRANSLATED in the GROUND PLANE — the ground-plane
    // perpendicular in iso is the run mirrored (ux,-uy); a screen-space
    // perpendicular dipped the door below the ground line. null draws it here
    // in back->door->front order; 'body' (hit test) includes it.
    if (part === null || part === 'door' || part === 'body') {
      if (dg !== 1 || part === 'door') doorArt();
      if (part === 'door') { X.globalAlpha = 1; return; }
    }

    if (part === 'front' || part === null || part === 'body') {
      // 2. Draw front post (Tower 2 - larger bastion centered at t2sy-7)
      let postTop2 = ownerAge >= 2 ? pf[2] : tc;
      if (paleGate) palePost(t2sx, t2sy, 1);
      else if (dg) gatePost(2, t2sx, t2sy, turnedPost);
      else { const cr = ownerAge >= 2 && hurtV >= 1; gatePost(2, t2sx, t2sy, (px, py) => { fortBlock(px, py, 14, pillarH, 'stone', cr ? FORT.stone[2] : topC, darken, e.x * 7 + e.y * 13 + 2, null, cr); if (cr) fortCrown(px, py, 14, pillarH, darken); }); }

      // Battlements only on the STONE gate (see back post above).
      

      // Draw connection links for Post 2 (front post centered at t2sy).
      // Skipped for 'body' (hit test), the selection outline, and gate ghosts
      // (drawsWallStubs) — the stubs belong to the adjoining run, not the gate.
      let wallH = 14;
      if (part !== 'body' && !dg && drawsWallStubs(e)) {
      if (wallLineNS) {
        // N-S Gate: Post 2 is the far post at (e.x, e.y+n-1). Parallel goes
        // South (y+n), Perpendicular goes East (x+1, y+n-1).
        if (_wlStub(e.x, e.y + n)) {
          drawWallLink(t2sx, t2sy - 0.5, -32, 16, wallH * wlRise(e.x, e.y + n - 1, e.x, e.y + n - 1 + 1), darken, 8, _wlBare(e.x, e.y + n - 1 + 1) ? 0 : dEnd, null, tc, lth, false, mat, wallLift(e.x, e.y + n - 1));
        }
        if (_wlStub(e.x + 1, e.y + n - 1)) {
          drawWallLink(t2sx, t2sy - 0.5, 32, 16, wallH * wlRise(e.x, e.y + n - 1, e.x + 1, e.y + n - 1), darken, 8, _wlBare(e.x + 1, e.y + n - 1) ? 0 : dEnd, null, tc, lth, false, mat, wallLift(e.x, e.y + n - 1));
        }
      } else {
        // E-W Gate: Post 2 is the far post at (e.x+n-1, e.y). Parallel goes
        // East (x+n, y), Perpendicular goes South (x+n-1, y+1).
        if (_wlStub(e.x + n, e.y)) {
          drawWallLink(t2sx, t2sy - 0.5, 32, 16, wallH * wlRise(e.x + n - 1, e.y, e.x + n - 1 + 1, e.y), darken, 8, _wlBare(e.x + n - 1 + 1, e.y) ? 0 : dEnd, null, tc, lth, false, mat, wallLift(e.x + n - 1, e.y));
        }
        if (_wlStub(e.x + n - 1, e.y + 1)) {
          drawWallLink(t2sx, t2sy - 0.5, -32, 16, wallH * wlRise(e.x + n - 1, e.y, e.x + n - 1, e.y + 1), darken, 8, _wlBare(e.x + n - 1, e.y + 1) ? 0 : dEnd, null, tc, lth, false, mat, wallLift(e.x + n - 1, e.y));
        }
      }
      } // end stubs (skipped for 'body')
      // Locked-gate indicator: a small padlock floating over the sealed door,
      // so a locked gate reads differently from one that's merely swung shut.
      // Only when in view (never leak a lock state through the shroud).
      if (e.locked && visible) {
        drawPadlock(X, (t1sx + t2sx) / 2, (t1sy + t2sy) / 2 - 22);
      }
    }
  }
  else if(e.btype==='FARM'){
    bh=0;
    // (a flat field, unchanged between bites: baked — drawBaked — keyed by its food, cap, exhaustion and fog)
    const field=(sx,sy,live)=>{
      // AoE2-style FLAT farm: bed, furrows and wheat all draw in one pass in
      // the ground layer (render.js emits a single ground-layer proxy far
      // below the depth contest), so units and buildings always draw over
      // the field. part is 'ground' (in-game) or null (gallery/ghost/mask) —
      // both mean "draw everything".
      // Fraction of food LEFT — drives how much wheat still stands (below). Divide
      // by the farm's CURRENT capacity (farmFoodFor, incl. horse-collar/heavy-plow
      // bonuses the tile was seeded with); e.maxFood is only the un-upgraded base,
      // so an upgraded farm would read >1.0 and sit visually full until its bonus
      // food is gone. Each gather cycle drops tile.res by 1, so the field thins
      // sheaf-by-sheaf as it's worked — roughly one per villager carry-trip.
      let growth=farmCropShown(e);
      // Ground-level footprint corners and the raised bed (tilled soil sits
      // a few px proud of the grass, with visible dirt sides on the two
      // camera-facing edges — that lift is what makes the field read 3D).
      // (in the game the soil is the ground's own — tilled earth with a ragged edge, groundArt: no raised bed, no outline;
      // the bed is kept where there is no such ground: a ghost, a silhouette, the gallery)
      // (a preview or a silhouette: flat, as the field will lie — only the gallery, with no ground art, raises a bed)
      const inGround=part==='ground', flat=inGround||window._ghostDraw||window._maskDraw, bedH=flat?0:2.5;
      let cT={x:sx,y:sy}, cR={x:sx+bw,y:sy+bhh}, cB={x:sx,y:sy+bhh*2}, cL={x:sx-bw,y:sy+bhh};
      let up=c=>({x:c.x,y:c.y-bedH});
      let rT=up(cT), rR=up(cR), rB=up(cB), rL=up(cL);
      // exhausted soil is paler and greyer — worked-out dirt
      let dead=e.exhausted;
      let soil    = dead ? '#7d6a52' : '#7a5a38';
      let ridgeDk = dead ? '#6f5d47' : '#6b4d2e'; // furrow strip
      let sideSW  = dead ? '#5f5040' : '#5e4527'; // bed side, SW-facing (lit side)
      let sideSE  = dead ? '#4f4234' : '#4b371f'; // bed side, SE-facing (shaded)
      if(darken){ soil=darkenColor(soil); ridgeDk=darkenColor(ridgeDk); sideSW=darkenColor(sideSW); sideSE=darkenColor(sideSE); }
      // Furrow/crop-row geometry
      let rowEnds=t=>[
        {x:rT.x+(rL.x-rT.x)*t, y:rT.y+(rL.y-rT.y)*t},
        {x:rR.x+(rB.x-rR.x)*t, y:rR.y+(rB.y-rR.y)*t}
      ];
      X.lineWidth=1.2;X.lineJoin='round';X.strokeStyle='#000';
      if(flat&&(!inGround||!groundShowsField(e))){   // the tilled earth the ground paints (or will: a preview, a field just placed), its rim a step of trodden earth
        X.fillStyle=soil;X.beginPath();X.moveTo(rT.x,rT.y);X.lineTo(rR.x,rR.y);X.lineTo(rB.x,rB.y);X.lineTo(rL.x,rL.y);X.closePath();X.fill();
        X.strokeStyle=darken?darkenColor('#b28e5a'):'#b28e5a';X.lineWidth=2;X.stroke();X.lineWidth=1.2;X.strokeStyle='#000';
      }
      if(!flat){
      // bed side faces (front-left and front-right edges, extruded to ground)
      X.fillStyle=sideSW;X.beginPath();
      X.moveTo(rL.x,rL.y);X.lineTo(rB.x,rB.y);X.lineTo(cB.x,cB.y);X.lineTo(cL.x,cL.y);X.closePath();X.fill();X.stroke();
      X.fillStyle=sideSE;X.beginPath();
      X.moveTo(rB.x,rB.y);X.lineTo(rR.x,rR.y);X.lineTo(cR.x,cR.y);X.lineTo(cB.x,cB.y);X.closePath();X.fill();X.stroke();
      // bed top
      X.fillStyle=soil;X.beginPath();
      X.moveTo(rT.x,rT.y);X.lineTo(rR.x,rR.y);X.lineTo(rB.x,rB.y);X.lineTo(rL.x,rL.y);X.closePath();X.fill();
      X.strokeStyle='rgba(0,0,0,0.35)';X.stroke();
      }
      // Furrows, cartoon-flat: the soil top IS the lit surface; one bold
      // dark strip under each crop row suggests the ploughing — no per-ridge
      // lit/trough shading (that read as botanical realism and dissolved
      // into noise zoomed out).
      for(const t of FARM_CROP_ROWS){
        let [a0,b0]=rowEnds(t+0.02), [a1,b1]=rowEnds(t+0.07);
        X.fillStyle=ridgeDk;X.beginPath();
        X.moveTo(a0.x,a0.y);X.lineTo(b0.x,b0.y);X.lineTo(b1.x,b1.y);X.lineTo(a1.x,a1.y);X.closePath();X.fill();
      }
      let rows=FARM_CROP_ROWS;
      const COLS=FARM_CROP_COLS;
      // Sheaf base position, shared by the crop and stubble passes so the
      // harvested field lines up with where the wheat stood.
      let tuftAt=(t,ri,i)=>{
        let [a,b2]=rowEnds(t);
        let u=farmSheafU(ri,i);
        return {x:a.x+(b2.x-a.x)*u, y:a.y+(b2.y-a.y)*u};
      };
      // AoE2-style HARVEST-DOWN: a farm is a full RIPE (golden) crop when fresh
      // and is progressively CUT as its food is eaten — each sheaf stands at full
      // height with grain heads until the food fraction drops past its own harvest
      // threshold, then it becomes a stubble stump. Fresh = dense gold, worked =
      // thinning to stubble, exhausted = all stubble on pale dirt. The crop never
      // "un-grows" (no green stage): less food simply means less standing crop.
      // Sheaf read matches the gathering villager's shoulder sheaf (render-units).
      const NSHEAF=rows.length*COLS;
      // Per-FARM seed (anchor tile — same scheme as the berry bushes) so adjacent
      // farms aren't identical clones: it varies each field's sheaf jitter, lean,
      // height and the ORDER sheaves are cut as the field is worked down.
      let fseed=e.x*7+e.y*13, sprout=farmSprout(e);
      const gold = c => darken ? darkenColor(c) : c, stalkCols = WHEAT_GOLD.stalk.map(gold), earCols = WHEAT_GOLD.ear.map(gold);
      let stub     = darken ? darkenColor('#9a7f4a') : '#9a7f4a';
      rows.forEach((t,ri)=>{
        for(let i=0;i<COLS;i++){
          let n=ri*COLS+i;
          let p=tuftAt(t,ri,i);
          // Subtle off-grid jitter so sheaves look hand-sown, not stamped — small
          // enough that the planted-in-rows read holds (the furrows stay straight).
          p={x:p.x+(((n*5+fseed)%5)-2)*0.5, y:p.y+(((n*11+fseed)%3)-1)*0.5};
          // Scattered harvest order: a coprime multiplier permutes the sheaves
          // (gcd(7,NSHEAF)=1); +fseed rotates it per farm so each field thins in
          // its own patchy pattern rather than every farm alike.
          let thresh=(((n*7+fseed)%NSHEAF + 0.5)/NSHEAF), gk=sprout&&(n*7+fseed)%NSHEAF===sprout.k?sprout.g:1;
          if(!dead && (growth>thresh || gk<1) && live) live.push({n, ri, i, dx:p.x-sx, dy:p.y-sy});   // (in the world: swaying, drawn each frame)
          else if(!dead && (growth>thresh || (gk<1 && gk>0.03))){
            // standing ripe sheaf: the 3D's (wheatClump) — its stalks fanned from one foot, a plump grain ear on each in two
            // golds, back to front, no ink (as the 3D's wheat)
            // (the sheaf coming up — farmSprout — drawn as far up as it's got: its stalks and ears scaled from the foot)
            const clump=wheatClump(n,fseed).sort((a,b)=>b.z-a.z).map(s=>gk<1?{...s,tx:s.bx+(s.tx-s.bx)*gk,h:s.h*gk}:s), E0=WHEAT_EAR[0]*gk, E1=WHEAT_EAR[1]*gk;
            X.lineWidth=1;X.lineCap='round';
            for(const t of [0,1]){ X.strokeStyle=stalkCols[t];X.beginPath(); for(const s of clump) if(s.tone===t){ X.moveTo(p.x+s.bx,p.y); X.lineTo(p.x+s.tx,p.y-s.h); } X.stroke(); }
            X.lineCap='butt';
            for(const s of clump){ const a=Math.atan2(s.tx-s.bx,s.h);
              X.fillStyle=earCols[s.tone]; X.beginPath(); X.ellipse(p.x+s.tx+Math.sin(a)*E1*0.8,p.y-s.h-Math.cos(a)*E1*0.8,E0,E1,a,0,Math.PI*2); X.fill(); }
          } else if(e.complete){
            // cut stubble stump where the sheaf stood (a field being sown: bare soil, the sheaf still to come)
            X.strokeStyle=stub;X.lineWidth=1.6;
            X.beginPath();X.moveTo(p.x,p.y);X.lineTo(p.x-0.5,p.y-2.5);X.stroke();
          }
        }
      });
      // a fallen straw or two once the field has been worked down
      if(!dead && e.complete && growth<0.6){
        X.strokeStyle=stub;X.lineWidth=1.6;
        let s=tuftAt(rows[1],1,0);
        X.beginPath();X.moveTo(s.x+2,s.y+2);X.lineTo(s.x+7.5,s.y+3.5);X.stroke();
      }
      X.lineWidth=1.1;
      // (No corner fence posts — the raised bed alone frames the field.)
    };
    const farmCap=e.farmMax||farmFoodFor(e.team)||300, farmRes=map[e.y]&&map[e.y][e.x]?map[e.y][e.x].res:0;
    if(window._ghostDraw||window._maskDraw) field(sx,sy);
    else { drawBaked(e, farmRes+'|'+farmCap+'|'+(e.exhausted?1:0)+'|'+(darken?1:0)+(typeof groundShowsField!=='function'||groundShowsField(e)?'':'|own')+(e.complete?'':'|s'+Math.floor(farmCropShown(e)*FARM_CROP_ROWS.length*FARM_CROP_COLS*5)), sx, sy, -bw-6, -18, 2*bw+12, 2*bhh+24, (x,y)=>{ const L=[]; field(x,y,L); _farmWheat.set(e,L); });
      drawFarmWheat(e, sx, sy, darken); }
  }

  X.globalAlpha=1;

  // Progress bars, HP, selection — only when actively visible (not in fog).
  // Skipped in the mask pass (_maskDraw): these float ABOVE the roof and are
  // UI, not body — a silhouette/occluder clip (and the baked-building cache)
  // must not include them, and their per-frame values would freeze if baked.
  if (!window._ghostDraw && !window._maskDraw && (f === 2 || sameSide(e.team, myTeam))) {
  // ONE bar per building: HP grows with construction (AoE2, logic.js), so
  // the HP bar doubles as the progress bar while incomplete — cyan fill to
  // read as "under construction" (the low fill would otherwise look like
  // damage), and damage taken mid-build shows as the fill lagging the
  // scaffold. Green/red is reserved for a completed, damaged building.
  if(e.hp<e.maxHp&&bh>0&&!e.fell){
    let bww=b.w*24;
    let hpY=sy-bh-11;
    X.fillStyle='#000000';X.fillRect(sx-bww/2-1,hpY,bww+2,6); // black border box
    X.fillStyle=!e.complete?'#012c33':'#300';X.fillRect(sx-bww/2,hpY+1,bww,4);
    X.fillStyle=!e.complete?'#00ffff':(e.hp/e.maxHp>0.5?'#0c0':'#c00');
    X.fillRect(sx-bww/2,hpY+1,bww*e.hp/e.maxHp,4);
  }
  // Garrison count — just the number, planted beside this building's own
  // team flag (only the TC and towers can ever hold a garrison, and all
  // fly their flag at the very top of the structure using this same sx/sy).
  if(e.team===myTeam&&e.garrison&&e.garrison.length>0){
    let flagX=sx, flagY;
    if(e.btype==='TC') flagY=sy-bh-28; // tracks the (age/size-scaled) keep top; sy-88 at 3x3
    else if(e.btype==='TOWER') flagY=sy-54;
    else if(e.btype==='PTOWER') flagY=sy-46;
    else flagY=sy-bh-11; // fallback, shouldn't normally trigger
    let label=String(e.garrison.length);
    X.font='bold 12px sans-serif';X.textAlign='left';
    let tw2=X.measureText(label).width+9;
    X.fillStyle='rgba(0,0,0,0.6)';
    X.fillRect(flagX+3,flagY-9,tw2,15);
    X.fillStyle='#ffd700';
    X.fillText(label,flagX+7,flagY+2);
    X.textAlign='left';
  }
  // Train / research progress — stacked with the HP bar ABOVE the roof
  // (below the footprint they'd eat map space under every producing
  // building). When the HP bar is showing (hp<max), the progress
  // bar tucks in just beneath it; otherwise it takes the HP bar's spot.
  let progY = (e.hp < e.maxHp && bh > 0) ? sy - bh - 4 : sy - bh - 11;
  if(e.queue&&e.queue.length>0){
    let pct=e.trainTick/trainDurationFor(e.team,e.queue[0]);
    let bww=b.w*24;
    X.fillStyle='#000000';X.fillRect(sx-bww/2-1,progY,bww+2,5); // black border box
    X.fillStyle='#003';X.fillRect(sx-bww/2,progY+1,bww,3);
    X.fillStyle='#0af';X.fillRect(sx-bww/2,progY+1,bww*pct,3);
  }
  // Research (age-up or tech) — same bar, gold fill, updates every frame
  // (smooth, unlike the throttled panel text). target is a numeric age index
  // OR a string tech key (js/commands.js execResearch).
  if(e.research){
    let rt=researchDurationFor(e.team, e.research.target);
    let pct=e.research.tick/rt;
    let bww=b.w*24;
    X.fillStyle='#000000';X.fillRect(sx-bww/2-1,progY,bww+2,5);
    X.fillStyle='#330';X.fillRect(sx-bww/2,progY+1,bww,3);
    X.fillStyle='#fc0';X.fillRect(sx-bww/2,progY+1,bww*pct,3);
  }
  } // end fog-aware UI
}




const gdk = (c, d) => d ? darkenColor(c) : c;
// what's inside an outline, then the outline: shape() makes the path
function gPart(shape, col, d, inside, lw = 1.1){ X.save(); X.lineJoin = X.lineCap = 'round'; shape(); X.fillStyle = gdk(col, d); X.fill(); if (inside) { X.save(); X.clip(); inside(); X.restore(); } shape(); X.strokeStyle = '#000'; X.lineWidth = lw; X.stroke(); X.restore(); }
// round timber(s) from a to b, w thick: their outlines first, then the wood, so what joins shows no line between
function gRods(L, w, col, d){ X.save(); X.lineCap = 'round'; const run = (o, c, lw) => { X.strokeStyle = c; X.lineWidth = lw; X.beginPath(); for (const [a, b] of L) { X.moveTo(a[0] + o[0], a[1] + o[1]); X.lineTo(b[0] + o[0], b[1] + o[1]); } X.stroke(); };
  run([0, 0], '#000', w + 2); run([0, 0], gdk(col, d), w); X.lineCap = 'butt'; for (const [a, b] of L) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; if (n[0] + n[1] < 0) n = n.map(v => -v); X.strokeStyle = bsh(0.24); X.lineWidth = w * 0.4; X.beginPath(); X.moveTo(a[0] + n[0] * w * 0.3, a[1] + n[1] * w * 0.3); X.lineTo(b[0] + n[0] * w * 0.3, b[1] + n[1] * w * 0.3); X.stroke(); } X.restore(); }
// a window: P(i, j) → screen, i px along the wall and j px up from its middle; side: which jamb the eye sees into (-1 its left, 1 its right)
function gWin(P, w, h, col, side, d){ const a = w / 2, b = h / 2, f = 1.3, q = (x0, x1, y0, y1) => [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];
  X.save(); X.lineJoin = 'round'; bpath(q(-a - f, a + f, -b - f, b + f)); X.fillStyle = gdk(col, d); X.fill();
  bpoly(q(-a, a, -b, b), gdk('#241a14', d)); const r = Math.min(1.5, w * 0.22), x = side * a;
  bpoly([P(x, -b), P(x - side * r, -b + r * 0.9), P(x - side * r, b), P(x, b)], gdk(shadeHex(col, 0.5), d)); bpoly([P(-a, -b), P(a, -b), P(a - (side > 0 ? r : 0), -b + r * 0.9), P(-a + (side < 0 ? r : 0), -b + r * 0.9)], gdk(shadeHex(col, 0.78), d));   // (the jamb and the sill inside)
  X.restore(); }
// a smith's anvil on its block
function gAnvil(x, y, d){ gPart(() => { X.beginPath(); X.moveTo(x - 4.6, y - 6); X.lineTo(x - 5, y); X.ellipse(x, y, 5, 2.5, 0, Math.PI, 0, true); X.lineTo(x + 4.6, y - 6); X.ellipse(x, y - 6, 4.6, 2.3, 0, 0, Math.PI, true); X.closePath(); }, '#8a6440', d, () => bpoly([[x + 1.5, y - 9], [x + 6, y - 9], [x + 6, y + 4], [x + 1.5, y + 4]], bsh(0.22)));
  const c = ['#7b838a', '#5b6268', '#42484d']; gBlock(x, y - 6, 2.6, 2, 2.6, c, d); gBlock(x, y - 8.4, 6.2, 2.5, 3, c, d); }
function gCask(x, y, w, h, d, col = '#a37748'){ const top = y - h, B = () => { X.beginPath(); X.moveTo(x - w * 0.86, top); X.quadraticCurveTo(x - w * 1.16, y - h * 0.5, x - w * 0.86, y); X.ellipse(x, y, w * 0.86, w * 0.43, 0, Math.PI, 0, true); X.quadraticCurveTo(x + w * 1.16, y - h * 0.5, x + w * 0.86, top); X.ellipse(x, top, w * 0.86, w * 0.43, 0, 0, Math.PI, true); X.closePath(); };
  gPart(B, col, d, () => { X.fillStyle = bsh(0.22); X.fillRect(x + w * 0.3, top - w, w * 2, h + 2 * w); X.fillStyle = blt(0.14); X.fillRect(x - w * 0.75, top - w, w * 0.45, h + 2 * w); X.strokeStyle = gdk('#4d4238', d); X.lineWidth = 1.3; for (const k of [0.24, 0.72]) { X.beginPath(); X.ellipse(x, y - h * k, w * 1.02, w * 0.48, 0, 0, Math.PI); X.stroke(); } });
  gPart(() => { X.beginPath(); X.ellipse(x, top, w * 0.86, w * 0.43, 0, 0, 7); }, '#c69c68', d, () => { X.strokeStyle = 'rgba(60,35,15,0.35)'; X.lineWidth = 0.8; X.beginPath(); for (const k of [-0.3, 0.3]) { X.moveTo(x + w * k - w * 0.4, top - w * 0.4); X.lineTo(x + w * k + w * 0.4, top + w * 0.4); } X.stroke(); }, 1); }
// a full sack, w wide and h tall to its tie: a slumped foot, its neck gathered and flared over the cord
function gSack(x, y, w, h, col, d){ const n = w * 0.24, ty = y - h, B = () => { X.beginPath(); X.moveTo(x - n, ty); X.bezierCurveTo(x - w * 0.62, ty + h * 0.2, x - w * 1.12, y - h * 0.28, x - w * 0.86, y - h * 0.04); X.quadraticCurveTo(x, y + h * 0.14, x + w * 0.86, y - h * 0.04); X.bezierCurveTo(x + w * 1.12, y - h * 0.28, x + w * 0.62, ty + h * 0.2, x + n, ty); X.lineTo(x + n * 1.9, ty - h * 0.2); X.quadraticCurveTo(x, ty - h * 0.12, x - n * 1.9, ty - h * 0.2); X.closePath(); };
  gPart(B, col, d, () => { X.fillStyle = bsh(0.17); X.beginPath(); X.moveTo(x + n * 0.4, ty - h); X.lineTo(x + n * 0.4, ty); X.quadraticCurveTo(x + w * 0.62, y - h * 0.4, x + w * 0.1, y + h * 0.2); X.lineTo(x + w * 2, y + h * 0.2); X.lineTo(x + w * 2, ty - h); X.closePath(); X.fill();
    X.strokeStyle = 'rgba(70,45,20,0.32)'; X.lineWidth = 0.8; X.beginPath(); for (const k of [-0.5, 0.05, 0.5]) { X.moveTo(x + n * k, ty + 0.5); X.quadraticCurveTo(x + w * k * 0.6, ty + h * 0.14, x + w * k * 0.9, ty + h * 0.32); } X.stroke();
    X.strokeStyle = gdk('#6e4c2c', d); X.lineWidth = 1.5; X.beginPath(); X.moveTo(x - n * 1.4, ty - 0.2); X.lineTo(x + n * 1.4, ty - 0.2); X.stroke(); }); }
// a block on the ground, a and b its half-lengths down-right and down-left, h tall: cols [top, left, right], its top
// drawn in by `taper`; inside(P): what is on it, P(face, u, v)
function gBlock(x, y, a, b, h, cols, d, inside, taper = 0){ const U = [0.894, 0.447], V = [-0.894, 0.447], at = (i, j, z) => { const k = z ? 1 - taper : 1; return [x + (i * a * U[0] + j * b * V[0]) * k, y + (i * a * U[1] + j * b * V[1]) * k - z * h]; };
  const F = [[[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[-1, 1, 0], [1, 1, 0], [1, 1, 1], [-1, 1, 1]], [[1, 1, 0], [1, -1, 0], [1, -1, 1], [1, 1, 1]]].map(f => f.map(q => at(...q))), P = (f, u, v) => bmix(bmix(F[f][0], F[f][1], u), bmix(F[f][3], F[f][2], u), v);
  gPart(() => bpath([at(-1, 1, 0), at(1, 1, 0), at(1, -1, 0), at(1, -1, 1), at(-1, -1, 1), at(-1, 1, 1)]), cols[1], d, () => { F.forEach((f, i) => bpoly(f, gdk(cols[i], d))); if (inside) inside(P); X.strokeStyle = blt(0.4); X.lineWidth = 0.9; X.beginPath(); X.moveTo(...at(-1, 1, 1)); X.lineTo(...at(1, 1, 1)); X.lineTo(...at(1, -1, 1)); X.stroke(); X.strokeStyle = bsh(0.35); X.beginPath(); X.moveTo(...at(1, 1, 0)); X.lineTo(...at(1, 1, 1)); X.stroke(); }); }
// a crate: boards within a frame
function gCrate(x, y, a, b, h, d){ gBlock(x, y, a, b, h, ['#d3a870', '#c0935a', '#9c7443'], d, P => { const q = (f, u0, u1, v0, v1, c) => bpoly([P(f, u0, v0), P(f, u1, v0), P(f, u1, v1), P(f, u0, v1)], c);
  for (const f of [1, 2]) { for (const v of [0.4, 0.66]) q(f, 0, 1, v, v + 0.05, bsh(0.22)); const c = gdk(f === 1 ? '#a87c48' : '#866038', d); q(f, 0, 1, 0, 0.17, c); q(f, 0, 1, 0.83, 1, c); q(f, 0, 0.14, 0, 1, c); q(f, 0.86, 1, 0, 1, c); }
  for (const u of [0.32, 0.66]) q(0, 0, 1, u, u + 0.05, bsh(0.18)); }); }
// a felled log from its far end to its cut one
function gLog(a, b, r, d, bark = TREE_BARK){ const th = Math.atan2(b[1] - a[1], b[0] - a[0]), u = [Math.cos(th), Math.sin(th)], n = [-u[1], u[0]], along = (o, s0, s1) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); X.moveTo(a[0] + u[0] * l * s0 + n[0] * o * r, a[1] + u[1] * l * s0 + n[1] * o * r); X.lineTo(a[0] + u[0] * l * s1 + n[0] * o * r, a[1] + u[1] * l * s1 + n[1] * o * r); };
  gPart(() => { X.beginPath(); X.arc(...a, r, th + Math.PI / 2, th + Math.PI * 1.5); X.arc(...b, r, th - Math.PI / 2, th + Math.PI / 2); X.closePath(); }, bark, d, () => { X.lineCap = 'butt'; X.strokeStyle = blt(0.2); X.lineWidth = r * 0.42; X.beginPath(); along(-0.6, -0.2, 1.2); X.stroke(); X.strokeStyle = bsh(0.26); X.lineWidth = r * 0.8; X.beginPath(); along(0.68, -0.3, 1.3); X.stroke();
    X.strokeStyle = bsh(0.4); X.lineWidth = 0.9; X.lineCap = 'round'; X.beginPath(); along(-0.22, 0.08, 0.36); along(-0.1, 0.5, 0.72); along(0.2, 0.22, 0.55); X.stroke(); });
  gPart(() => { X.beginPath(); X.ellipse(...b, r * 0.84, r, 0, 0, 7); }, TREE_CUT, d, () => { X.strokeStyle = 'rgba(120,75,35,0.6)'; X.lineWidth = 0.9; for (const k of [0.66, 0.3]) { X.beginPath(); X.ellipse(...b, r * 0.84 * k, r * k, 0, 0, 7); X.stroke(); } }, 1); }
// a tuft of straw at p, pointing along `an`
function gTuft(p, an, l, w, d){ const c = Math.cos(an), s = Math.sin(an), q = (u, v) => [p[0] + c * u - s * v, p[1] + s * u + c * v]; gPart(() => bpath([q(-1, -w * 0.5), q(l * 0.8, -w), q(l * 0.75, -w * 0.45), q(l * 1.1, -w * 0.1), q(l * 0.8, w * 0.35), q(l * 0.95, w * 0.95), q(-1, w * 0.5)]), '#e3bd55', d, () => { X.strokeStyle = 'rgba(130,90,25,0.55)'; X.lineWidth = 0.7; X.beginPath(); for (const v of [-0.3, 0.25]) { X.moveTo(...q(0, w * v)); X.lineTo(...q(l * 0.7, w * v * 1.7)); } X.stroke(); }, 1); }
// a drill dummy: a stuffed sackcloth coat on a cross, straw at its cuffs and hem, a sack for a head
function gDummy(x, y, k, d){ const Y = v => y - v * k, Xx = v => x + v * k, arm = 10.2;
  gRods([[[x, y], [x, Y(7)]]], 1.7 * k, '#8a6440', d); gTuft([x, Y(3.4)], Math.PI / 2, 2 * k, 2.3 * k, d);
  for (const s of [-1, 1]) gTuft([Xx(s * 5.6), Y(arm)], s > 0 ? 0 : Math.PI, 2 * k, 1.35 * k, d);
  gPart(() => { X.beginPath(); X.moveTo(Xx(-5.9), Y(arm + 1.35)); X.quadraticCurveTo(Xx(-2.4), Y(12), Xx(-1.4), Y(12)); X.lineTo(Xx(1.4), Y(12)); X.quadraticCurveTo(Xx(2.4), Y(12), Xx(5.9), Y(arm + 1.35)); X.lineTo(Xx(5.9), Y(arm - 1.35)); X.lineTo(Xx(2.9), Y(arm - 1.7)); X.quadraticCurveTo(Xx(3.3), Y(5), Xx(3), Y(3)); X.quadraticCurveTo(x, Y(2.2), Xx(-3), Y(3)); X.quadraticCurveTo(Xx(-3.3), Y(5), Xx(-2.9), Y(arm - 1.7)); X.lineTo(Xx(-5.9), Y(arm - 1.35)); X.closePath(); }, '#cbae7d', d, () => { bpoly([[Xx(1), Y(14)], [Xx(1.3), Y(2)], [Xx(8), Y(2)], [Xx(8), Y(14)]], bsh(0.18)); bpoly([[Xx(-8), Y(arm - 0.5)], [Xx(1), Y(arm - 0.5)], [Xx(1), Y(arm - 3)], [Xx(-8), Y(arm - 3)]], bsh(0.1));
    X.strokeStyle = 'rgba(90,60,25,0.5)'; X.lineWidth = 0.9; X.beginPath(); X.moveTo(Xx(-0.3), Y(11.4)); X.lineTo(Xx(-0.3), Y(3)); for (const v of [9.4, 7.2, 5]) { X.moveTo(Xx(-1.2), Y(v)); X.lineTo(Xx(0.6), Y(v)); } X.stroke(); });
  gPart(() => { X.beginPath(); X.moveTo(Xx(-1.1), Y(12)); X.bezierCurveTo(Xx(-4), Y(13.4), Xx(-3.2), Y(18), x, Y(18)); X.bezierCurveTo(Xx(3.2), Y(18), Xx(4), Y(13.4), Xx(1.1), Y(12)); X.closePath(); }, '#e0c48f', d, () => { X.fillStyle = bsh(0.16); X.beginPath(); X.ellipse(Xx(3.2), Y(14.4), 2.6 * k, 4 * k, 0.3, 0, 7); X.fill(); });
  X.save(); X.lineCap = 'round'; X.strokeStyle = gdk('#7a4f2a', d); X.lineWidth = 1.5; X.beginPath(); X.moveTo(Xx(-1.4), Y(12.3)); X.lineTo(Xx(1.4), Y(12.3)); X.stroke(); X.restore(); }
// an archers' butt: a thick round of bound straw on its easel
function gTarget(x, y, k, d){ const c = [x, y - 9.4 * k], R = 5 * k, e = 1.5 * k; gRods([[[x + 1.4 * k, y - 11 * k], [x + 3.4 * k, y - 2.2 * k]]], 1.1 * k, '#7a5838', d); gRods([[[x - 1.4 * k, y - 12 * k], [x - 4 * k, y]], [[x + 1.4 * k, y - 12 * k], [x + 4 * k, y]]], 1.2 * k, '#8a6440', d);
  gPart(() => { X.beginPath(); X.ellipse(c[0] + e, c[1], R * 0.94, R, 0, -Math.PI / 2, Math.PI / 2); X.ellipse(c[0], c[1], R * 0.94, R, 0, Math.PI / 2, Math.PI * 1.5); X.closePath(); }, '#b98f38', d);
  gPart(() => { X.beginPath(); X.ellipse(...c, R * 0.94, R, 0, 0, 7); }, '#e6c25a', d, () => { for (const [q, col] of [[0.74, '#f5f0e2'], [0.5, '#c8402f'], [0.24, '#f5f0e2']]) { X.beginPath(); X.ellipse(...c, R * 0.94 * q, R * q, 0, 0, 7); X.fillStyle = gdk(col, d); X.fill(); } }); bround(...c, R * 0.94, R, 0.16, 0.24); }
// spears stood in a rack, points up
function gRack(x, y, k, d){ const U = [0.894, 0.447], at = (u, h) => [x + U[0] * u * k, y + U[1] * u * k - h * k]; gRods([[at(-6, 0), at(-6, 8)]], 1.2 * k, '#7a5838', d);
  for (const u of [-3.6, 0, 3.6]) { const a = at(u, 1.4), b = at(u, 13.4), T = at(u, 17.6); gRods([[a, b]], 0.8 * k, '#b07a42', d); gPart(() => bpath([[b[0] - 0.5 * k, b[1] + 0.4], [b[0] - 1.35 * k, b[1] - 1.5 * k], T, [b[0] + 1.35 * k, b[1] - 1.5 * k], [b[0] + 0.5 * k, b[1] + 0.4]]), '#d5dade', d, () => bpoly([[T[0], T[1] - 1], [b[0] + 4 * k, b[1]], [b[0], b[1] + 2]], gdk('#97a0a6', d)), 1); }
  gRods([[at(6, 0), at(6, 8)], [at(-6, 7.2), at(6, 7.2)]], 1.1 * k, '#8a6440', d); }
// a heap of hay
function gHay(x, y, k, d){ const w = 5.6 * k, h = 6.4 * k; gPart(() => { X.beginPath(); X.moveTo(x - w, y + 0.4 * k); X.quadraticCurveTo(x - w * 0.9, y - h * 0.55, x - w * 0.35, y - h * 0.9); X.quadraticCurveTo(x, y - h * 1.12, x + w * 0.35, y - h * 0.9); X.quadraticCurveTo(x + w * 0.9, y - h * 0.55, x + w, y + 0.4 * k); for (let i = 0; i <= 8; i++) { const u = 1 - i / 4; X.lineTo(x + w * u, y + (1 - u * u) * 1.7 * k + (i % 2 ? 0.9 : 0) * k); } X.closePath(); }, '#dfb84e', d, () => { X.fillStyle = bsh(0.17); X.beginPath(); X.moveTo(x + w * 0.15, y - h * 1.2); X.quadraticCurveTo(x + w * 0.45, y - h * 0.3, x - w * 0.5, y + 3 * k); X.lineTo(x + w * 2, y + 3 * k); X.lineTo(x + w * 2, y - h * 1.2); X.closePath(); X.fill();
  X.strokeStyle = 'rgba(130,90,25,0.55)'; X.lineWidth = 0.9; X.lineCap = 'round'; X.beginPath(); for (const [u, v, l] of [[-0.62, 0.12, 0.2], [-0.34, 0.5, 0.2], [-0.12, 0.2, 0.24], [0.14, 0.62, 0.2], [0.34, 0.22, 0.24], [0.62, 0.1, 0.18], [-0.05, 0.86, 0.12]]) { X.moveTo(x + w * u, y - h * v); X.lineTo(x + w * u * 0.86, y - h * (v + l)); } X.stroke(); }); }
// a run of fence: round posts with pale sawn tops, the rails behind them one with their run
function gFence(posts, rails, hs, h, w, k, d, sharp, st = null){   // (st: going up, post by post — each its own `when` — then rail by rail)
  hs.forEach((y, i) => rails.forEach(r => sitePiece(st, fenceRailWhen(i, r.length < 3), () => { const q = r.map(p => [p.x, p.y - y]), L = q.slice(1).map((b, i) => [q[i], b]); gRods(L, 1.05 * k, '#8a6440', d); }, true)));
  for (const p of posts.slice().sort((a, b) => a.y - b.y || a.x - b.x)) sitePost(st, p.when, p.y + w * 0.55, h + w, () => { const T = p.y - h, r = w; if (sharp) { gPart(() => { X.beginPath(); X.moveTo(p.x - r, p.y); X.quadraticCurveTo(p.x, p.y + r * 1.1, p.x + r, p.y); X.lineTo(p.x + r, T + 2.5 * k); X.lineTo(p.x, T); X.lineTo(p.x - r, T + 2.5 * k); X.closePath(); }, '#94693f', d, () => { bpoly([[p.x - r, T + 2.5 * k], [p.x, T - 1], [p.x + r, T + 2.5 * k], [p.x, T + 3.4 * k]], gdk('#cfa873', d)); X.fillStyle = bsh(0.24); X.fillRect(p.x + r * 0.2, T, r * 2, h + r); }, 1); return; }
    gPart(() => { X.beginPath(); X.moveTo(p.x - r, T); X.lineTo(p.x - r, p.y); X.ellipse(p.x, p.y, r, r * 0.5, 0, Math.PI, 0, true); X.lineTo(p.x + r, T); X.ellipse(p.x, T, r, r * 0.5, 0, 0, Math.PI, true); X.closePath(); }, '#8a6440', d, () => { X.fillStyle = bsh(0.24); X.fillRect(p.x + r * 0.2, T, r * 2, h + r); X.beginPath(); X.ellipse(p.x, T, r, r * 0.5, 0, 0, 7); X.fillStyle = gdk('#c9a172', d); X.fill(); }, 1); }); }
