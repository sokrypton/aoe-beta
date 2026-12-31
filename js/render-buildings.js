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
  // The brass scales on the back corner tile, a stall on each side one,
  // open wares on the front one; the middle stays open to walk through.
  scales:  [0.5, 0.5],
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
function drawTCAnnexRoof(sx, sy, side, tc, tcD, darken, { hK = 28, hO = 18, soft = 1, out = [0, 0], wind = 0 } = {}){   // hK, hO: its height at the keep edge / outer eave; soft: its sag and drape ×; out: its keep edge moved out (px)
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
  const at = (u, t) => { const p = L(L(K1r, K2r, u), L(O1r, O2r, u), t), c = (u * n) % 1; return { x: p.x, y: p.y + C.sag * soft * 4 * t * (1 - t) + C.fold * t * (2 - t) * Math.sin(Math.PI * c) + C.drape * soft * 4 * u * (1 - u) * t * t - clothWind(u, t, wind) }; };   // (straight along its batten at the keep, the folds deepening to the eave)
  const M = 8, run = (u, t0, t1) => { for (let j = 0; j <= M; j++) { const q = at(u, t0 + (t1 - t0) * j / M); X.lineTo(q.x, q.y); } };
  X.lineJoin = 'round';
  for (let i = 0; i < n; i++) for (let h = 0; h < 2; h++) {
    // each half-stripe; the half turned from the light a shade darker
    const u0 = (i + h / 2) / n, u1 = (i + (h + 1) / 2) / n;
    X.fillStyle = cols[i % 2]; X.beginPath(); const p0 = at(u0, 0); X.moveTo(p0.x, p0.y); run(u0, 0, 1); run(u1, 1, 0); X.closePath(); X.fill();
    if (h === (lit ? 1 : 0)) { X.fillStyle = 'rgba(0,0,0,0.1)'; X.fill(); }
  }
  // the beam's shade across the cloth: its lower edge the cloth's own sag, not its folds (scallops read as blots)
  { const m = n * 8, T = 0.14, flat = u => { const p = L(L(K1r, K2r, u), L(O1r, O2r, u), T); return { x: p.x, y: p.y + C.sag * soft * 4 * T * (1 - T) + C.fold * 0.6 * T * (2 - T) + C.drape * soft * 4 * u * (1 - u) * T * T - clothWind(u, T, wind) }; };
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
// (in steps, so each is one picture for every cloth alike: stillArt; ph: rad, set by where it stands in the world)
const CLOTH_STEPS = 16, clothStep = ph => (Math.round((animTick * TC_CANVAS.windRate + ph) / (2 * Math.PI) * CLOTH_STEPS) % CLOTH_STEPS + CLOTH_STEPS) % CLOTH_STEPS;
function clothWind(u, t, step, ph = 0){ return TC_CANVAS.wind * t * t * Math.sin(Math.PI * u) * Math.sin(step * 2 * Math.PI / CLOTH_STEPS + ph - 1.2 * u); }
// The Market's brass scales, both views: tiles before k, up from the ground, x along the beam (which lies across the screen).
// H: the beam's pivot, Feudal and Castle (on a stone drum); base: turned pieces [colour, [radius, height]...]; a bowl hangs
// from its beam's end by two taut ropes, clear of its goods (its measures before `bowl`). Viewer-only.
const smoothRun = (P, k = 4) => { const at = (i, u) => P[0].map((_, n) => { const [a, b, c, d] = [-1, 0, 1, 2].map(j => P[Math.max(0, Math.min(P.length - 1, i + j))][n]); return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a))); }), C = [];
  for (let i = 0; i < P.length - 1; i++) for (let j = 0; j < k; j++) C.push(at(i, j / k)); C.push(P[P.length - 1]); return C; };
const SCALES = (() => { const W = 0.56, end = -0.035, R = 0.235, rim = -0.545, stone = '#d8d1c0';
  const column = (y0, y1) => { const r = 0.055, h = y1 - y0; return smoothRun([[r * 2.6, y0], [r * 2.5, y0 + 0.03], [r * 1.2, y0 + 0.08], [r * 1.9, y0 + 0.15 * h + 0.05], [r * 1.15, y0 + h * 0.36], [r, y0 + h * 0.6], [r * 0.85, y1]]); };
  const H = [1.34, 1.5], disc = (r, y, h) => [[r, y], [r, y + h * 0.75], [r - 0.018, y + h]];
  return { at: [0.52, 0.52], k: 0.64, H, W, end, R, rim, bowl: 1.35, deep: 0.15, floor: rim - 0.06, brass: '#daa520', dark: '#b9831c', inside: '#8a5a1e', sack: '#d9c08c', apple: ['#b02a28', '#bd302b', '#cf3b32', '#e2503c'],
    beam: smoothRun([[-W, end], [-0.4, 0.045], [-0.2, 0.05], [0, 0.012], [0.2, 0.05], [0.4, 0.045], [W, end]]), thick: u => 0.026 + 0.026 * Math.sin(Math.PI * u) ** 1.5,
    ropeTop: rim + 0.5, ropeR: 0.013, rope: '#ead9ac', lip: '#f0c23c', ring: { r: 0.034, w: 0.011, up: 0.052 },   // (two ropes, taut, from the holes of the rings on the rim to the one at the top)
    apples: [[-0.088, 0.055, -0.03], [0.088, 0.055, -0.03], [0, 0.055, 0.085], [0, 0.195, 0.01]], appleR: 0.096,   // (their middles, over the bowl's floor; back to front)
    base: [[[stone, disc(0.28, 0, 0.055)], ['#b9831c', disc(0.2, 0.055, 0.055)]], [[stone, [[0.29, 0], [0.29, 0.06], [0.24, 0.09]]], [stone, [[0.24, 0.09], [0.24, 0.29]]], ['team', [[0.247, 0.145], [0.247, 0.235]]], [stone, [[0.24, 0.27], [0.28, 0.3], [0.28, 0.36]]]]],
    column: [column(0.11, H[0] - 0.02), column(0.36, H[1] - 0.02)], when: { base: 0.06, column: 0.14, beam: 0.6 } }; })();
// …its sway at the animation clock, a few swings now and then, dying away: [the beam's tilt, each bowl's own swing]
const scalesSway = clk => { const s = Math.max(0, clk) % 560, u = s / 300; if (u >= 1) return [0, 0, 0]; const q = Math.min(1, u / 0.15), k = q * q * (3 - 2 * q) * (1 - u) ** 1.4;
  return [0.17 * k * Math.sin(s * 0.105), 0.13 * k * Math.sin(s * 0.105 - 1.2), 0.13 * k * Math.sin(s * 0.105 - 1.5)]; };
// …where its bowls hang (left, right) from the pivot, the beam tilted th
const scalesHang = th => [-1, 1].map(s => { const { W, end } = SCALES, c = Math.cos(th), n = Math.sin(th); return [s * W * c - end * n, s * W * n + end * c]; });
function drawScales2D(e, sx, sy, st, age, tc, d, gap = liveGap){
  const S = SCALES, U = TREE_PX * S.k, V = TREE_HPX * S.k, i = age > 1 ? 1 : 0, cx = sx + (S.at[0] - S.at[1]) * HALF_TW, cy = sy + (S.at[0] + S.at[1]) * HALF_TH, H = S.H[i];
  const smooth = P => P.forEach(q => X.lineTo(...q));
  // a turned piece: down its left side, round its foot, up its right, round its top
  const turned = (col, P) => { const L = P.map(([r, h]) => [r * U, cy - h * V]), [r0, y0] = L[0], [r1, y1] = L[L.length - 1], top = col === 'team' ? null : col;
    (top ? gPart : (path, c) => { path(); X.fillStyle = gdk(c, d); X.fill(); })(() => { X.beginPath(); for (const [r, y] of L.slice().reverse()) X.lineTo(cx - r, y); X.ellipse(cx, y0, r0, r0 / 2, 0, Math.PI, 0, true); for (const [r, y] of L) X.lineTo(cx + r, y); X.ellipse(cx, y1, r1, r1 / 2, 0, 0, Math.PI, !!top); X.closePath(); }, col === 'team' ? tc : col, d, () => {
      X.fillStyle = bsh(0.2); X.beginPath(); for (const [r, y] of L) X.lineTo(cx + r * 0.3, y + r * 0.5); for (const [r, y] of L.slice().reverse()) X.lineTo(cx + r * 1.1, y + r * 0.5); X.fill();
      if (top) { X.beginPath(); X.ellipse(cx, y1, r1, r1 / 2, 0, 0, 7); X.fillStyle = gdk(col, d); X.fill(); X.fillStyle = blt(0.22); X.fill(); } }, 1); };
  sitePiece(st, S.when.base, () => { for (const [col, P] of S.base[i]) turned(col, P); }, true);
  sitePost(st, S.when.column, cy - S.column[i][0][1] * V + 3, (H - S.column[i][0][1]) * V, () => turned(S.brass, S.column[i]));
  if (st && st.ruin) return;
  gap(() => sitePiece(st, S.when.beam, () => {
    const [th, ...swing] = e.complete && !st ? scalesSway(animTick) : [0, 0, 0], py = cy - H * V, c = Math.cos(th), n = Math.sin(th), hang = scalesHang(th);
    hang.forEach(([hx, hy], s) => { X.save(); X.translate(cx + hx * U, py - hy * V); X.rotate(-swing[s]);
      const u = U * S.bowl, v = V * S.bowl, y = h => -h * v, R = S.R * u, ry = y(S.rim), f = y(S.floor), D = (R / 2 + S.deep * v + 0.8) * 4 / 3, line = (P, col, w) => { X.strokeStyle = col; X.lineWidth = w; X.beginPath(); smooth(P); X.stroke(); };
      X.lineCap = X.lineJoin = 'round'; const T = y(S.ropeTop), eye = ry - S.ring.up * v, ropes = [[-R, eye], [0, T], [R, eye]], hook = [[0, 0], [0, T]]; line(hook, '#000', 2.9); line(hook, gdk(S.dark, d), 1.2);
      gPart(() => { X.beginPath(); X.ellipse(0, ry, R, R / 2, 0, 0, 7); }, S.inside, d, null, 1);
      if (s) gSack(0, f + 1, 0.19 * u, 0.28 * v, S.sack, d);
      else for (const [j, [x, h, z]] of S.apples.entries()) { const q = S.appleR * u, ax = x * u, ay = f - h * v + z * u / 2; gPart(() => { X.beginPath(); X.arc(ax, ay, q, 0, 7); }, S.apple[j], d, () => { X.fillStyle = bsh(0.2); X.beginPath(); X.arc(ax + q * 0.6, ay + q * 0.6, q * 0.8, 0, 7); X.fill(); X.fillStyle = blt(0.45); X.beginPath(); X.arc(ax - q * 0.33, ay - q * 0.36, q * 0.28, 0, 7); X.fill(); }, 0.9); }
      // (the bowl's near side, over the foot of its goods)
      gPart(() => { X.beginPath(); X.ellipse(0, ry, R, R / 2, 0, Math.PI, 0, true); X.bezierCurveTo(R * 0.9, ry + D, -R * 0.9, ry + D, -R, ry); X.closePath(); }, S.brass, d, () => { X.fillStyle = bsh(0.2); X.beginPath(); X.ellipse(R * 0.9, ry + R * 0.5, R, R * 0.8, 0, 0, 7); X.fill(); }, 1);
      // its lip, and what holds it: rings on their studs, the ropes through them
      const lip = Array.from({ length: 17 }, (_, i) => { const a = Math.PI * i / 16; return [-R * Math.cos(a), ry + R / 2 * Math.sin(a)]; }); line(lip, '#000', 2.7); line(lip, gdk(S.lip, d), 1.3);
      const ring = (a, b) => { for (const [c, w] of [['#000', S.ring.w * u + 1.8], [gdk(S.brass, d), S.ring.w * u + 0.4]]) { X.strokeStyle = c; X.lineWidth = w; X.beginPath(); X.arc(a, b, S.ring.r * u, 0, 7); X.stroke(); } };
      for (const s of [-1, 1]) { gPart(() => { X.beginPath(); X.arc(s * R, ry - 0.1, 1.2, 0, 7); }, S.brass, d, null, 0.8); ring(s * R, eye); }
      ring(0, T); line(ropes, '#000', 2.7); line(ropes, gdk(S.rope, d), 1.2);
      X.restore(); });
    const B = S.beam, m = B.length - 1, at = (x, y) => [cx + (x * c - y * n) * U, py - (x * n + y * c) * V], side = k => B.map(([x, y], j) => { const p = B[Math.max(0, j - 1)], q = B[Math.min(m, j + 1)], l = Math.hypot(q[0] - p[0], q[1] - p[1]), w = Math.max(0.032, S.thick(j / m)) * k; return at(x - (q[1] - p[1]) / l * w, y + (q[0] - p[0]) / l * w); });
    const up = side(1), lo = side(-1); gPart(() => bpath([...up, ...lo.slice().reverse()]), S.brass, d, () => bpoly([...B.map(([x, y]) => at(x, y - 0.004)), ...lo.slice().reverse()], bsh(0.18)), 1);
    gPart(() => { X.beginPath(); X.arc(cx, py, 2.1, 0, 7); }, tc, d, null, 1); }, true), true);
}
const MARKET_TENT = { n: 3, rise: 9, sag: 1.5, fold: 1, drape: 3, thick: 2 };
// ---- A building going up in 2D (the 3D's siteDrive): its walls rise inside a scaffold over the first SITE_WALLS of the
// work; its pieces (a roof, a chimney) come down onto them and its objects fall into place, each at its own point of it.
const SITE_2D = new Set(['HOUSE', 'LCAMP', 'MCAMP', 'MILL', 'DOCK', 'BARRACKS', 'MARKET', 'TC', 'CASTLE', 'TOWER', 'PTOWER', 'MONASTERY']);   // (palisades: paleStage; stone walls: wallPiece; a Stone Gate: siteStage too)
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
  drawBaked(owner, step + '|' + (teamAge && isPlayerTeam(e.team) ? teamAge[e.team] : 0) + '|' + e.team + '|' + buildingFogLevel(e) + houseKey(e), ax, ay, -hw, -up, hw * 2, up + dn, () => {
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
const sinkBy = (v, H) => Math.min(H - 1, (1 - v) * H * 0.8 + Math.min(4.5, (1 - v) * 14) * 0.5);   // (how far down it comes, its ragged edge evened out)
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
  const gate = e.btype === 'SGATE'; if (e.complete || window._ghostDraw || !(gate || SITE_2D.has(e.btype))) return null;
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
  return { p, up, struck, bare: when => up(when) !== 0, rise: gate ? Math.min(1, p / SITE_WALLS) : siteRise(p), open: gate };   // (open: no scaffold)
}
// (its outline's cache key: the walls' height in steps, how many pieces are on — not the scaffold's: it has no part in it)
const siteKey = e => { if (isHurt2D(e)) { const S = _ruins2D.get(e); return '|r' + Math.round((S ? S.shown : e.hp / e.maxHp) * 16); } if (e.complete || !SITE_2D.has(e.btype)) return ''; const S = _sites2D.get(e); return '|' + Math.ceil(siteRise((e.buildProgress || 0) / (e.buildTime || 1)) * 12) + ',' + (S ? S.n : ''); };
// When a post goes in, both views: the Town Center's awnings' (x, z: tiles from its corner), a Market stall's (stall 0..2,
// corner 0..3), a Dock's pile (u, v: its frame)
const tcPostWhen = (x, z) => 0.08 + (x < z ? 0.08 : 0) + (Math.min(x, z) > 1 ? 0.04 : 0), marketPostWhen = (stall, corner) => corner ? 0.06 + 0.03 * (stall * 4 + corner) : SITE_OPEN, dockPileWhen = (u, v) => (v < 0.1 || v > 2.85) && (u < 0.3 || u > 1.7) ? SITE_OPEN : 0.035 * v + 0.008 * u;   // (a Dock's four corners from the first)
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
// gap: [g0, g1] along its near long wall with no wall; open: no wall at the end away from the one shown (a wing's, into such a gap: 'flush' with the end wall there or 'in' from it).
// skin: what the inner faces show ('wood', 'stone' or art(P, W px, H px); none: plain plaster); th: the walls' thickness, tiles; wins: openings through the far walls,
// [u0, u1, v0, v1] of a face.
function siteShell(P, [x0, z0, x1, z1], y, { H, R = 0, end = 'x1', L, Rt, cap, skin, wins = [], bare, th = SITE_TH, jag = null, gap = null, open = false, upper = false }, darken, art){
  const dk = c => darken ? darkenColor(c) : c, ex = end === 'x1', G = ex ? (a, b, h) => P(x0 + (x1 - x0) * a, z0 + (z1 - z0) * b, h) : (a, b, h) => P(x0 + (x1 - x0) * b, z0 + (z1 - z0) * a, h);   // (a: along the ridge, toward the end shown; b: across it)
  const la = ex ? x1 - x0 : z1 - z0, lb = ex ? z1 - z0 : x1 - x0, A = th / la, B = th / lb, A0 = open ? 0 : A, long = ex ? L : Rt, gab = ex ? Rt : L; y = Math.max(1.6, y);
  const low = Math.min(y, H), top = b => R ? Math.min(y, H + R * (1 - Math.abs(2 * b - 1))) : low;       // (a gable end's height across it)
  const c = R ? Math.max(0, Math.min(0.5, 0.5 * (y - H) / R)) : 0, turned = c > 0 && (() => { const o = G(0, 0, H), u = G(1, 0, H), v = G(0, 0.5, H + R); return ((u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0])) * (ex ? 1 : -1) < 0; })();   // (c: where a gable's slope stops; turned: its far slope's top faces away from the view)
  const bs = (b0, b1) => [b0, ...(c < 0.5 ? [c, 1 - c] : [c]).filter(b => b > b0 + 1e-6 && b < b1 - 1e-6), b1];   // (the bends between b0 and b1)
  if (shapeOnly()) bpoly([G(0, 0, 0), G(1, 0, 0), G(1, 1, 0), G(0, 1, 0)], '#000');
  // (gap: its near long wall left out from g0 to g1 along it, top and all: near() draws round it, then the end of the wall seen there)
  const near = (draw, T = () => low) => { if (!gap) { draw(); return; } const [g0, g1] = gap, b = 1 - B - 0.02;
    X.save(); X.beginPath(); X.rect(-1e5, -1e5, 2e5, 2e5); [G(g0, b, low + 1), G(g1, b, low + 1), G(g1, 1, low + 1), G(g1, 1.03, -1), G(g0, 1.03, -1), G(g0, 1, low + 1)].forEach((p, i) => i ? X.lineTo(...p) : X.moveTo(...p)); X.closePath(); X.clip('evenodd'); draw(); X.restore();
    if (g0 <= 0) return; const e = [G(g0, 1 - B, 0), G(g0, 1 - B, T(g0, 1 - B)), G(g0, 1, T(g0, 1)), G(g0, 1, 0)]; bpoly(e, dk(gab)); if (jag) siteSoft(e.slice(0, 3)); };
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
    const wall = (f, long) => { const n = Math.max(4, Math.ceil((long ? la : lb) / 0.09)), O = [], I = []; for (let i = 0; i <= n; i++) { const t = i / n, ti = (k, k0 = k) => k0 + (1 - k - k0) * t; O.push(at(...f(t, 0), long)); I.push(at(...f(long ? ti(A, A0) : ti(B), 1), long)); } return { O, I }; };
    const bk = wall((t, i) => [t, i ? B : 0], true), en = wall((t, i) => [i ? A : 0, t]), fr = wall((t, i) => [t, i ? 1 - B : 1], true), nr = wall((t, i) => [i ? 1 - A : 1, t]);
    const top = w => bpoly(w.O.concat(w.I.slice().reverse()), dk(cap));
    top(bk); if (!open) top(en); siteInk(open ? bk.O : [...en.O.slice().reverse(), ...bk.O]);
    inner([G(A0, B, 0), ...bk.I, G(1 - A, B, 0)], (u, v) => G(u, B, v * H), la, long, out2(G(0, 0, 0), G(0, B, 0)));
    if (!open) inner([G(A, B, 0), at(A, 0), ...en.I, at(A, 1), G(A, 1, 0)], (u, v) => G(A, u, v * H), lb, gab, out2(G(0, 0, 0), G(A, 0, 0)), R);
    siteSoft(bk.I); if (!open) { siteSoft(en.I); siteSoft([G(A, B, 0), bk.I[0]]); }
    const join = (o, p, q) => bpoly([o, p, q], dk(cap)), end = w => w.I[w.I.length - 1];   // (a gable's top stands over the long wall's at each corner)
    if (!open) { join(at(0, 0), bk.I[0], en.I[0]); join(at(0, 1), end(en), fr.I[0]); }
    near(() => { top(nr); top(fr); join(at(1, 0), nr.I[0], end(bk)); join(at(1, 1), end(fr), end(nr)); siteInk(fr.I, 0.9); siteInk(nr.I, 0.9);
    const f = [G(0, 1, 0), ...fr.O, ...nr.O.slice().reverse().slice(1), G(1, 0, 0), G(1, 1, 0)];
    X.save(); bpath(f); X.clip(); bareWalls(!!bare, art); X.restore(); siteInk(f.concat([f[0]])); }, (a, b) => Math.max(1.2, Math.min(H, y - J * (0.7 * ruinNoise(a * la * 2.6, b * lb * 2.6, jag.seed) + 0.3 * ruinNoise(a * la * 8, b * lb * 8, jag.seed + 7))))); return; }
  const back = [G(A0, B, 0), G(1, B, 0), G(1, B, low), G(A0, B, low)];
  inner(back, (u, v) => G(u, B, v * H), la, long, out2(G(0, 0, 0), G(0, B, 0))); bpoly([G(0, 0, low), G(1, 0, low), G(1, B, low), G(0, B, low)], dk(cap));
  if (open) siteInk([G(0, 0, low), G(1, 0, low), G(1, 0, 0)]);
  else { const q = [G(A, B, 0), G(A, B, low), ...bs(0, 1).map(b => G(A, b, top(b))), G(A, 1, 0)],   // (its slope over the back wall's top too)
      rim = bs(0, 1).map(b => G(0, b, top(b))); inner(q, (u, v) => G(A, u, v * H), lb, gab, out2(G(0, 0, 0), G(A, 0, 0)), R); tops(0, A);
    siteInk(turned ? [G(0, 1, low), G(0, 1, 0)] : [...rim, G(0, 1, 0)]); siteInk(turned ? [G(1, 0, low), G(1, 0, 0)] : [G(0, 0, low), G(1, 0, low), G(1, 0, 0)]); siteSoft([G(A, B, 0), G(A, B, low), ...(c > 0 && turned ? [G(A, 0, low)] : [])]); }
  if (upper) siteSoft([G(A, 1 - B, 0), G(A, B, 0), G(1 - A, B, 0)]);   // (where its walls stand on the ledge of those below)
  const past = 0.03 / lb;   // (as far as a gap is cut wide of the walls that run into it)
  const bend = c > 0 && c < B ? 1 - c : 1 - B;   // (where a gable's inner edge turns down its slope: low yet, out past the inner corner)
  let early = false;   // (its slope just begun: that edge still met on its flat, short of the bend)
  const line = (a, b0, b1) => bs(b0, b1).map(b => G(a, b, top(b))), meet = (a, b) => {   // (where a gable's inner edge, seen, runs into the inner edge of the long wall at b)
    const s = G(0, b, low), t = G(1, b, low), e = [t[0] - s[0], t[1] - s[1]], cut = (p, q) => { const d = [q[0] - p[0], q[1] - p[1]], k = ((s[0] - p[0]) * e[1] - (s[1] - p[1]) * e[0]) / (d[0] * e[1] - d[1] * e[0]); return { k, at: [p[0] + d[0] * k, p[1] + d[1] * k] }; };
    const p = G(a, bend, top(bend)), m = cut(p, G(a, Math.round(b), low)); if (m.k >= 0 || bend <= 1 - B) return m.at;
    early = a > 0.5; return cut(G(a, 0.5, top(bend)), p).at; }, sill = [open ? G(-A, 1 - B + past, low) : meet(A, 1 - B), meet(1 - A, 1 - B)];
  // the far walls' edges, then the near walls' tops over them, then the near ones' own
  if (!open) { siteInk(turned ? [...line(A, 0, c).reverse(), G(1, 0, low)] : [G(1, 0, low), ...line(0, 0, 0.5)]); siteSoft(gap && gap[0] <= 0 ? line(A, turned ? c : B, 1) : [...line(A, turned ? c : B, bend), sill[0]]); } if (!open) siteSoft([G(A, B, low), G(1, B, low)]);
  if (!open) siteInk(turned ? [G(A, c, top(c)), ...line(0, c, 1)] : line(0, 0.5, 1));
  // (open: its walls' tops run on into those it is built against, up to their inner edge; one flush with the end wall there is its line already)
  if (open && !shapeOnly()) [[0, open === 'flush' ? 0 : A - 0.02 / la, 0.05, B], [1 - B, A - 0.02 / la, 0, B - 0.05]].forEach(([b, a, u, v]) => bpoly([G(-a, b + u, low), G(0.1, b + u, low), G(0.1, b + v, low), G(-a, b + v, low)], dk(cap)));
  if (open === 'flush') siteSoft([G(0, B, low), G(1, B, low)]); else if (open) { siteSoft([G(-A, B - past, low), G(-A, B, low), G(1, B, low)]); siteSoft([G(-A, B, low), G(-A, B, 0)]); }
  near(() => { bpoly([G(0, 1 - B, low), G(1, 1 - B, low), G(1, 1, low), G(0, 1, low)], dk(cap)); if (!open) siteInk(line(0, Math.max(1 - B, turned ? c : 0), 1)); tops(1 - A, 1);
  siteInk([G(1 - A, turned ? c : 0, top(turned ? c : 0)), G(1, turned ? c : 0, top(turned ? c : 0))], turned ? 0.9 : 1.2);
  siteSoft([sill[0], ...(open ? [G(-A, 1 - B, low)] : []), sill[1], ...line(1 - A, turned ? c : B, bend).reverse().slice(bend > 1 - B && !early ? 0 : 1)]);
  const face = [G(0, 1, 0), G(0, 1, low), G(1, 1, low), ...bs(0, 1).reverse().map(b => G(1, b, top(b))), G(1, 0, 0), G(1, 1, 0)];
  X.save(); bpath(face); X.clip(); bareWalls(!!bare, art); X.restore(); siteInk(face.concat([face[0]])); });
}
// …with its scaffold: base: px the walls stand off the ground
function siteWalls(st, P, box, o, till, darken, art){
  const { base = 0, H, R = 0 } = o, all = base + H + R, sc = siteScaffold(st, P, box, all, till, darken), y = all * st.rise - base;
  sc(true); if (y > 0) siteShell(base ? (x, z, h) => P(x, z, h + base) : P, box, y, { ...o, bare: st.bare(till), jag: st.jag }, darken, art); sc(false);
}
// One part of a house (houseForm). Drawn as if its ridge ran along x; a turned one's caller mirrors it (lit: the light
// then falls on the other face). P(a, b, h) → screen.
function houseFrame(p, P){
  const A = p.end === 'a', [a0, b0, a1, b1] = p.b, [s0, s1, t0, t1] = A ? [a0, a1, b0, b1] : [b0, b1, a0, a1], Q = (s, t, h) => A ? P(s, t, p.y + h) : P(t, s, p.y + h);   // (s: along its ridge; t: across)
  // its long face and its gable's, u left to right as seen, v up the wall (past 1: on up the gable)
  const long = (u, v) => Q(s0 + (s1 - s0) * (A ? u : 1 - u), t1, v * p.H), gable = (u, v) => Q(s1, t0 + (t1 - t0) * (A ? 1 - u : u), v * p.H);
  return { A, s0, s1, t0, t1, m: (t0 + t1) / 2, Q, long, gable, Ll: (s1 - s0) * 35.8, Lg: (t1 - t0) * 35.8 };
}
const HOUSE_SKIN = { wood: () => [WOOD.plankL, WOOD.plankR], stone: () => ['#d9d1be', '#bdb49f'], plaster: () => ['#f0e0c4', '#d9c6a6'] };
const HOUSE_OVER = { thatch: { back: 0.1, front: 0.13, side: 0.05 }, tiles: { back: 0.06, front: 0.06, side: 0.08 } };   // (its roof past its walls, tiles)
function houseWalls(p, P, lit, age, seed, darken){
  const dk = c => darken ? darkenColor(c) : c, F = houseFrame(p, P), { A, s0, s1, t0, t1, m, Q } = F, S = HOUSE_SKIN[p.skin](), beam = dk(age >= 2 ? '#57432e' : WOOD.beam), wood = p.skin === 'wood', { H, R } = p;
  const L0 = Q(s0, t1, 0), L1 = Q(s0, t1, H), C0 = Q(s1, t1, 0), C1 = Q(s1, t1, H), G0 = Q(s1, t0, 0), G1 = Q(s1, t0, H), T = R ? Q(s1, m, H + R) : null, hull = [L1, L0, C0, G0, G1];
  if (shapeOnly()) { bpoly([...hull, ...(T ? [T] : []), C1], '#000'); return; }
  const line = (a, b, w) => { X.save(); X.strokeStyle = beam; X.lineWidth = w; X.lineCap = 'butt'; X.beginPath(); X.moveTo(...a); X.lineTo(...b); X.stroke(); X.restore(); };
  for (const [f, len, z, s] of [[F.long, F.Ll, A === lit ? 0 : 1, 1], [F.gable, F.Lg, A === lit ? 1 : 0, 2]]) {
    if (wood) faceBoards(s === 2 ? (u, v) => f(1 - u, v) : f, len, H, S[z], seed + s, darken, BPOST[z]);
    else if (p.skin === 'stone') faceStones(f, len, H, S[z], seed + s, darken, 5.4, 8);
    else { facePlaster(f, S[z], darken); const w = 2.4 / len, h = 1.8 / H; for (const q of [[0, w, 0, 1], [1 - w, 1, 0, 1], [0, 1, 0, h], [0, 1, 1 - h, 1]]) bpoly(facePatch(f, ...q), beam);
      if (p.rail) bpoly(facePatch(f, 0, 1, p.rail[0] / H, p.rail[1] / H), beam); }
    if (!p.y) bpoly(facePatch(f, 0, 1, 0, 3 / H), bsh(0.12)); }
  // the gable over its wall
  if (T) { const z = A === lit ? 1 : 0, tri = [C1, G1, T]; bpoly(tri, dk(S[z]));
    if (wood) { X.save(); bpath(tri); X.clip(); faceBoards((u, v) => F.gable(1 - u, 1 + v * R / H), F.Lg, R, S[z], seed + 3, darken, null); X.restore(); } else line(C1, G1, 1.8);
    line(bmix(C1, G1, 0.5), T, 1.6); }
  for (const [face, u, w, y0, y1] of p.win) { const f = F[face], g = w * 0.16, v = y => y / H, fr = dk(age >= 2 ? '#efe8d8' : WOOD.beam);
    bpoly(facePatch(f, u - w / 2 - g, u + w / 2 + g, v(y0 - 1), v(y1 + 1)), fr); bpoly(facePatch(f, u - w / 2, u + w / 2, v(y0), v(y1)), dk('#2f2620'));
    X.save(); X.strokeStyle = age >= 2 ? fr : dk('#a5794a'); X.lineWidth = 0.9; X.beginPath(); X.moveTo(...f(u, v(y0))); X.lineTo(...f(u, v(y1))); X.stroke(); X.restore(); }
  // what hangs over it: its roof's eave and verge, or the floor above
  const O = age ? HOUSE_OVER.tiles : HOUSE_OVER.thatch, d = R ? 6.6 : 4; { bpoly([L1, C1, boff(C1, 0, d), boff(L1, 0, d)], eaveShade(0.3)); if (!R) bpoly([C1, G1, boff(G1, 0, d), boff(C1, 0, d)], eaveShade(0.3)); }
  if (T) { const k = A ? 1 : -1, e = Q(s1 + O.front, m, H + R), b = Q(s1 + O.front, t1 + O.side, H - R / (t1 - m) * O.side); X.save(); bpath([C0, G0, G1, T, C1]); X.clip(); bpoly([e, b, boff(b, 2.8 * k, 1.2), boff(e, 2.6 * k, 3.6), boff(G1, 0, 2.6), G1, T], eaveShade(0.26)); X.restore(); }
  softEdge(C1, C0); bink(p.back != null ? hull.slice(1) : hull); if (!R || p.y) bink([L1, C1, G1], 1); if (p.y) bink([L0, C0, G0], 1.2);
}
// A part's roof: S its near slope's corners (ridge back, ridge front, eave front, eave back), far its far eave's front end
function houseSlope(p, P, age){
  const { s0, s1, t0, t1, m, Q } = houseFrame(p, P), O = age ? HOUSE_OVER.tiles : HOUSE_OVER.thatch, top = p.H + p.R, dr = p.R / (t1 - m) * O.side, low = p.H - dr;
  const f = s1 + O.front, r0 = p.back != null ? p.back : s0 - O.back, e0 = p.back != null ? p.b[1] + dr * p.run : r0;   // (a wing's: run into the main slope)
  const S = [Q(r0, m, top), Q(f, m, top), Q(f, t1 + O.side, low), Q(e0, t1 + O.side, low)], far = Q(f, t0 - O.side, low); return { S, far, xs: [Q(s1, t1, 0)[0], Q(s1, t0, 0)[0]] };
}
function houseRoof(p, P, age, seed, tc, darken, next){
  const { S, far, xs } = houseSlope(p, P, age);
  if (!age) { const o = q => ({ x: q[0], y: q[1] }); thatchVerge(o(S[2]), o(S[1]), o(far), seed, darken, ...xs); drawThatch2D(...S.map(o), seed, tc, darken, true, { cut: 'b' }); return; }
  if (!next) { X.save(); X.lineCap = 'round'; for (const [w, c] of [[4.4, '#000'], [2.2, shadeHex(tc, 0.7)]]) { X.strokeStyle = darken ? darkenColor(c) : c; X.lineWidth = w; X.beginPath(); X.moveTo(...S[1]); X.lineTo(...far); X.stroke(); } X.restore(); }
  bpoly(S, darken ? darkenColor(tc) : tc); if (!shapeOnly()) { broof(...S); drawShingles2D(...S); } bink([...S, S[0]], 1.3);
}
// Its brick chimney, up through slope S at k along the ridge → its smoke's foot. lit: as houseWalls'.
function houseChimney(S, k, lit, darken){
  const dk = c => darken ? darkenColor(c) : c, [RB, RF, EF, EB] = S, [bx, by] = bmix(bmix(RB, RF, k), bmix(EB, EF, k), 0.3), topY = by - 16, w = 5, h = 2.5;
  const up = (RF[1] - EF[1]) / (RF[0] - EF[0]) * w, A = [bx - w, by + h], B = [bx, by + h * 2], C = [bx + w, B[1] + up], v = [(EF[0] - EB[0]) * 0.17, (EF[1] - EB[1]) * 0.17];   // (up: how far the slope climbs across its side)
  bpoly([B, C, boff(C, ...v), boff(B, ...v)], eaveShade(0.3), S);
  const L = [A, B, [bx, topY + h * 2], [bx - w, topY + h]], R = [B, C, [bx + w, topY + h], [bx, topY + h * 2]], brick = ['#9a4a34', '#7c3826']; bpoly(L, dk(brick[lit ? 0 : 1])); bpoly(R, dk(brick[lit ? 1 : 0]));
  X.save(); bpath([A, B, C, R[2], R[3], L[3]]); X.clip(); X.strokeStyle = 'rgba(30,10,5,0.3)'; X.lineWidth = 0.8; X.beginPath();
  for (let i = 1; i < 4; i++) { const y = topY + 1 + i * 5; X.moveTo(bx - w, y + h); X.lineTo(bx, y + h * 2); X.lineTo(bx + w, y + h); } X.stroke(); X.restore();
  bpoly([boff(A, 0, -1.6), boff(B, 0, -1.6), B, A], bsh(0.22)); softEdge(B, [bx, topY + h * 2]); bink([L[3], A, B, C, R[2]], 1.2);
  bpoly([[bx - w, topY + h], [bx, topY + h * 2], [bx + w, topY + h], [bx + w, topY + h + 4], [bx, topY + h * 2 + 4], [bx - w, topY + h + 4]], bsh(0.3));
  const cw = w + 2, ch = h + 1, y = topY - 3, cap = [[bx - cw, y + ch], [bx, y + ch * 2], [bx + cw, y + ch], [bx + cw, y + ch + 3], [bx, y + ch * 2 + 3], [bx - cw, y + ch + 3]], lid = [[bx, y], [bx + cw, y + ch], [bx, y + ch * 2], [bx - cw, y + ch]], flue = [[bx, y + ch - 1.6], [bx + 3, y + ch], [bx, y + ch + 1.6], [bx - 3, y + ch]];
  for (const [q, c] of [[cap, '#6f675c'], [lid, '#8d857a'], [flue, '#1c1208']]) { bpoly(q, dk(c)); bink([...q, q[0]], 1.2); }
  return [bx, topY - 7];
}

// A house, the same in 2D and 3D (viewer-only, from its tile and the houses against it). Laid out along its ridge: a
// (0..1, 1 the end that shows), b across it (1 the side that shows), heights in art px; turn: the ridge along the map's y,
// not its x — a row's houses all lie along the row, one alone as it falls. parts, back to front: { b: [a0, b0, a1, b1],
// y: its foot, H: its walls, R: its gable (0: none), end: the way its gable faces, skin, win: [[face, u, u-width, y0, y1]] }.
// Dark: one room. Feudal: a wing out in front, unless a house stands there. Castle: a plaster floor over a stone one.
const houseAt = (x, y) => { const n = getConnectedBuilding(x, y); return !!n && n.btype === 'HOUSE' && n.hp > 0; };
const houseTurn = e => !houseAt(e.x - 1, e.y) && !houseAt(e.x + 1, e.y) && (houseAt(e.x, e.y - 1) || houseAt(e.x, e.y + 1) || tileHash(e.x, e.y, 11) >= 0.5);
const houseWing = (e, turn) => !houseAt(e.x + (turn ? 1 : 0), e.y + (turn ? 0 : 1));
const houseNext = (e, turn) => houseAt(e.x + (turn ? 0 : 1), e.y + (turn ? 1 : 0));   // (one hard against its gable: no verge there)
const houseKey = e => { if (e.btype !== 'HOUSE') return ''; const t = houseTurn(e); return '|h' + (t ? 1 : 0) + (houseWing(e, t) ? 1 : 0) + (houseNext(e, t) ? 1 : 0); };
// (a wing of rise R out of the main part's side, its walls as high: where its ridge runs into the main roof's slope, and tiles that slope runs out a px down)
const wingBack = (m, R) => { const run = (m.b[3] - m.b[1]) / 2 / m.R; return { back: m.b[3] - run * R, run }; };
// The Barracks' hall from the Feudal Age, laid out as a house's parts (tiles from its corner; pov3d's MODELS.BARRACKS too):
// a gable midway toward the yard; Castle: that floor out over a plain stone one. rail: a timber round it besides
// the frame's, [y0, y1]; shields: [u along its long face, y].
function barracksForm(age){
  const Z0 = 0.14, Z1 = 2.953, D = 1.219, mid = (Z0 + Z1) / 2, cr = age >= 2, y = cr ? 22 : 0, H = cr ? 18 : 34, [w0, w1] = cr ? [5.5, 13] : [20, 27];
  const m = { b: [Z0, 0, Z1, D], y, H, R: cr ? 21 : 22, end: 'a', skin: 'plaster', win: [...[0.18, 0.82].map(u => ['long', u, 0.07, w0, w1]), ['gable', 0.5, 0.15, w0, w1 + (cr ? 0 : 1)]], rail: cr ? null : [14.3, 17] };
  const G = cr ? 17 : 18, wing = { b: [mid - 0.43, D, mid + 0.43, D + 0.1], y, H, R: G, end: 'b', skin: 'plaster', win: [['gable', 0.5, 0.2, cr ? 5 : 19, cr ? 14 : 28]], ...wingBack(m, G) };
  const shields = cr ? [[0.18, 11], [0.82, 11]] : [[0.18, 7.8], [0.82, 7.8]];
  if (!cr) return { turn: true, parts: [{ ...m, shields }, wing], roof: 0 };
  return { turn: true, parts: [{ b: [Z0 + 0.075, 0.02, Z1 - 0.075, D - 0.075], y: 0, H: y, R: 0, end: 'a', skin: 'stone', win: [], shields }, m, wing], roof: 1 };
}
function houseForm(e, age){
  e = e.at || e;   // (the 3D ghost, built at the origin: its spot)
  const turn = houseTurn(e), wing = age === 1 && houseWing(e, turn), chimney = 0.25 + tileHash(e.x, e.y, 13) * 0.5;
  if (age < 1) return { turn, parts: [{ b: [0, 0, 1, 1], y: 0, H: 16, R: 20, end: 'a', skin: 'wood', win: [] }], roof: 0 };
  if (age > 1) return { turn, chimney, roof: 1, parts: [{ b: [0.105, 0.105, 0.895, 0.895], y: 0, H: 15, R: 0, end: 'a', skin: 'stone', win: [['long', 0.5, 0.19, 4.5, 10.5]] },
    { b: [0.04, 0.04, 0.96, 0.96], y: 15, H: 14, R: 19, end: 'a', skin: 'plaster', win: [['gable', 0.5, 0.17, 4, 10.5]] }] };
  const main = { b: [0.01, 0.01, 0.99, wing ? 0.67 : 0.99], y: 0, H: 21, R: 26, end: 'a', skin: 'plaster', win: [['gable', 0.5, wing ? 0.26 : 0.17, 8, 16]] };
  if (!wing) return { turn, chimney, parts: [main], roof: 0 };
  const [a0, a1, R] = turn ? [0.4, 0.9, 17.5] : [0.01, 0.6, 20];   // (its eaves within the main gables, or they poke out through them; flush with one: none there)
  return { turn, chimney: turn ? 0.23 : 0.78, parts: [main, { b: [a0, 0.67, a1, 1], y: 0, H: 21, R, end: 'b', skin: 'plaster', win: [], ...wingBack(main, R) }], roof: 0 };
}

// A house's parts (houseForm, barracksForm), walls then roofs, on their tiles P(a, b, h px); turned ones mirrored about the
// screen's x = sx, each piece within its own bake. box: what its scaffold stands round; next: no verge on its gable
const houseFlip = (F, sx, f) => { if (!F.turn) return f(); X.save(); X.translate(sx * 2, 0); X.scale(-1, 1); f(); X.restore(); };
function drawHouseParts(F, e, P, sx, st, box, roofAt, age, tc, darken, next){
  const flip = f => houseFlip(F, sx, f), M = F.parts[F.roof], total = M.y + M.H + M.R;
  const wall = (p, i) => { houseWalls(p, P, !F.turn, age, e.id + i * 5, darken); if (!st || st.ruin) for (const [u, y] of p.shields || []) houseShield(houseFrame(p, P).long, u, y / p.H, tc, darken); };
  const wing = F.parts.find(p => p.back != null), at = a => (a - M.b[0]) / (M.b[2] - M.b[0]);   // (a wing: one room with the main one, no wall between)
  const shell = (p, i) => { const y = total * st.rise - p.y, [l, r] = HOUSE_SKIN[p.skin](); if (y <= (st.ruin ? 4 : 0)) return;
    siteShell((x, z, h) => P(x, z, h + p.y), p.b, y, { upper: p.y > 0, gap: wing && p === M ? [wing.b[0] > M.b[0] ? at(wing.b[0] + SITE_TH - 0.02) : -0.03, at(wing.b[2] - SITE_TH + 0.02)] : null, open: p === wing && (p.b[0] > M.b[0] ? 'in' : 'flush'), H: p.H, R: p.R, end: p.end === 'a' ? 'x1' : 'z1', L: F.turn ? r : l, Rt: F.turn ? l : r, cap: age ? '#efe2c8' : '#c9a26c', skin: p.skin === 'plaster' ? null : p.skin,
      bare: p.R ? st.bare(roofAt) : !(y > p.H), jag: st.jag }, darken, () => wall(p, i)); };
  flip(() => { if (!st) { F.parts.slice(0, F.roof + 1).forEach(wall); return; } const sc = siteScaffold(st, P, box, total, roofAt, darken); sc(true); F.parts.forEach(shell); sc(false); });
  // its roofs, set in one go, back to front (a wing's walls stand before the main one's)
  F.parts.slice(F.roof).forEach((p, i) => { if (i && (!st || st.struck(roofAt))) flip(() => st ? shell(p, F.roof + i) : wall(p, F.roof + i));
    sitePiece(st, roofAt + i * 1e-7, () => flip(() => houseRoof(p, P, age, e.id, tc, darken, !i && next))); });   // (1e-7: each its own drop and its own ruin's bake)
}
// A heater shield hung on a wall's face f, at u along it, v up it
function houseShield(f, u, v, tc, darken){
  if (shapeOnly()) return; const o = f(u, v), q = f(u + 0.01, v), s = 1 / (Math.abs(q[0] - o[0]) || 1), R = BARRACKS_ART.shieldR * 1.5, S = BARRACKS_SHIELD.map(([x, y]) => [x * R, y * R]);
  X.save(); X.translate(...o); X.transform(1, (q[1] - o[1]) * s * Math.sign(q[0] - o[0]), 0, 1, 0, 0); X.scale(1, -1);
  bpoly(S.map(([x, y]) => [x - 1.4, y - 1.6]), bsh(0.26)); bpoly(S, darken ? darkenColor(shadeHex(tc, 0.8)) : shadeHex(tc, 0.8)); bpoly([[0, -2 * R], [-2 * R, -2 * R], [-2 * R, 2 * R], [0, 2 * R]], bsh(0.18), S); bink([...S, S[0]], 1); X.restore();
}

// Dark Age thatch (every first-age roof, as the 3D's THATCH): the straw colours, then strands down a slope (ridge
// a→b, eaves c→d, clipped to it) and the owner's ridge roll along a→b (ridge: false for a cone or a pyramid's faces)
const THATCH_2D = '#d2ac58', THATCH_2D_DARK = '#a8873e';
function drawThatch2D(a, b, c, d, seed, tc, darken, ridge = true, o){
  return thatchArt(a, b, c, d, seed, tc, darken, ridge, o);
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
// as 'stonef' (the tech's visual tell: a taller wall — stoneLay).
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
// THE LAYOUT — which pieces join — goes by every piece there, finished or going up: founding a piece changes the wall
// at once (the end it runs on from opens, the new part starts from the ground), and
// nothing changes when it is done. Only the new part's HEIGHT follows its construction (wlRise).
// A wall section rises with the pieces it joins: the fraction of its height it stands at between (x, y) and
// (x2, y2) — the less built of the two (in sixteenths: a finished neighbour's art is baked on it), from a board on the
// ground the moment the piece is founded: the section is laid with it, not added when it is done.
function wlRise(x, y, x2, y2){
  const pr = b => !b || b.complete || window._ghostDraw ? 1 : Math.max(2, Math.ceil(Math.max(0, Math.min(1, (b.buildProgress || 0) / (b.buildTime || 1))) * 16)) / 16;
  return Math.min(pr(getConnectedBuilding(x, y)), pr(getConnectedBuilding(x2, y2)));
}
// (stone still being laid is bare: its owner's colour goes on when it's done)
const wlBareTop = b => !!b && !b.complete && !window._ghostDraw && b.btype !== 'WALL' && b.btype !== 'GATE' && b.btype !== 'PTOWER';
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
// …into a house, whose eave hangs over the wall's end (drawBuilding draws it again over it).
const WALL_STOP_BARE = new Set(['HOUSE']);
function wallStopBare(like, at, x, y, dx, dy){ if (wallOffMap(x, y, dx, dy)) return false; const n = at(x + dx, y + dy);
  return !!n && WALL_STOP_BARE.has(n.btype) && wallStop(like, at, x, y, dx, dy) >= 0; }
// A wall piece's way (dx, dy) off the map.
function wallOffMap(x, y, dx, dy){ const ox = x + dx, oy = y + dy; return ox < 0 || oy < 0 || ox >= MAP || oy >= MAP; }
// How far inside its footprint building b's face stands where a wall piece on (x, y) meets it, heading (dx, dy): the
// nearest of its solid parts (buildingSolidBlocks) the wall's width touches; -1 if none (a court, a yard, a farm) or
// that stands deeper than WALL_FACE_MAX.
const WALL_HALF_T = 0.25;   // (a stone wall's half thickness, in tiles)
function bldFaceIn(b, x, y, dx, dy){
  const c = dx ? y + 0.5 : x + 0.5; let d = 0.5, hit = false;
  for (const [P, , canopy] of buildingSolidBlocks(b)) { if (canopy) continue;
    const us = P.map(q => q[0]), vs = P.map(q => q[1]), u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
    if ((dx ? v1 : u1) <= c - WALL_HALF_T || (dx ? v0 : u0) >= c + WALL_HALF_T) continue;
    hit = true; d = Math.min(d, Math.max(0, dx > 0 ? u0 - x - 1 : dx < 0 ? x - u1 : dy > 0 ? v0 - y - 1 : y - v1)); }
  return hit && d <= (b.btype === 'CASTLE' ? 0.3 : WALL_FACE_MAX) ? d : -1;   // (a Castle's walls run down the middle of its edge tiles)
}
// The palisade: like logs on one even step (N to a tile, side by side or corner to corner), in art px and tiles.
const PALE = { line: '#3b2413', r: 4, h: 15.5, tip: 5.6, band: [7, 10.4], N: 6, Nd: 8, end: 1.12, endH: 3, post: { r: 11.2, h: 24, tip: 9, band: [14, 19] } };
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
    const room = !nb ? far * gl - paleR * 0.6 : wood ? gl / 2 + (fwd ? 0.01 : -0.01) : isWallBtype(nb.btype) ? gl * 0.499 : roundFoot(nb) && !isDiagGate(nb) ? gl - roundFoot(nb).r + paleR - 0.01 : (isDiagGate(nb) ? gl * (1 - DIAG_POST) : gl) - (roundFoot(nb) || WOOD_FOOT).r - paleR + 0.01;   // (a tower, a stone gate: on at the same step till one is lost in its shaft)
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
const WALL_SLANTS = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
function _wlStop(x, y, dx, dy){ return wallStop(_wlLike, getConnectedBuilding, x, y, dx, dy); }
// A gate on a slanted run (one tile: gateDiagRun, js/core.js) at (x, y): its run, 1 or 2 — else 0.
// A slanted gate's posts stand this far (tiles, each way) from its tile's centre, over the next pieces' near ends: about
// as far apart as a straight one's, and just touching the next piece's centre log — no log is cut by a post.
const DIAG_POST = 1 - (palePostR + paleR) / Math.SQRT2;
const isDiagGate = b => !!b && isGateBtype(b.btype) && (b.w || 1) === 1 && (b.h || 1) === 1;
function diagGateAt(x, y){ const b = getConnectedBuilding(x, y); return isDiagGate(b) ? b.gateRun || gateDiagRun(x, y, _wlLike) || 1 : 0; }
function wallSouthRung(x, y){ return wallRung(_wlLike, x, y, 0, 1); } // vertical link (x,y) -> (x,y+1)
function wallEastRung(x, y){ return wallRung(_wlLike, x, y, 1, 0); }  // horizontal link (x,y) -> (x+1,y)
// On hills, a wall piece drawn about tile (x, y)'s centre: px the ground at a level-ground screen offset from that centre
// stands above it (drawStoneWall's lift, drawWallLink's). null on flat ground.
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
// A course of the walls', posts' and towers' masonry, art px.
const WALL_COURSE = 14 / 3;
const FORT = { stone: ['#cfc8b6', '#aca392', '#e0d8c6'] };
// ---- The Watch Towers and the Stone Gate's two posts: one round, open-topped shape, both views from these measures
// (the 3D: roundPost, js/pov3d.js). Radii in tiles, heights in art px, all on n sides (a flat one to each way a wall
// comes). wall: its shaft; lip: the parapet flaring out on it, [r, foot, flare, top], th thick, round a floor sunk in it;
// Castle: it rises into a merlon at every other side (merlon: their top). A gate's, where nobody stands, has a curved
// cone roof in its owner's colour ([r, foot, height]): on the bare shaft in the Feudal Age (as high as a tower's parapet), inside the merlons from the Castle.
const ROUND_POST = { r: 0.385, n: 16, boards: '#a47c4c' };
// The palisade tower: the same shape in the palisade's timber (wood), its shaft widening to its foot, with its owner's band;
// as wide as the palisade's even steps leave room for (paleLogs), straight and slanted.
const WOOD_LAY = { wood: true, r: 0.27, foot: 0.29, wall: 31, lip: [0.43, 31, 32, 41], th: 0.12, floor: 36, merlon: 0, cone: null, band: [15, 20.5], bark: ['#a87a49', '#6f4a29', '#e2c48e'] };
const roundLay = (btype, age) => { if (btype === 'PTOWER') return WOOD_LAY; const gate = btype === 'SGATE', cr = age >= 2, H = gate && !cr ? 45 : 36; return { wall: H, lip: gate && !cr ? null : [0.43, H - 0.5, H + 2.5, H + 9], th: 0.12, floor: H + 4, merlon: cr ? H + 15 : 0, cone: !gate ? null : cr ? [0.3, H + 5, 28] : [0.4, H - 1, 33] }; };
// how far a gate's door slides up, art px: a stone one's stops under what overhangs on its posts
const gateRise = btype => btype === 'SGATE' ? 19 : 26;
// …that roof's sides, curved in toward its tip: rings [r, height], its eaves up
const coneRings = ([r, h, H], n = 8) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [r * (1 - t) * (1 - 0.9 * t * (1 - t)), h + H * t]; });
// The Castle keep's windows: an arch on each of its two seen sides (CASTLE_WIN)
const castleBakes = new WeakMap();   // Castle → its parts' bakes
function castleWindows(cx, cy, r, darken){
  if (shapeOnly()) return; const dk = c => darken ? darkenColor(c) : c, w = CASTLE_WIN.w * HALF_TW / 2, up = CASTLE_WIN.tall;
  for (const s of [-1, 1]) { X.save(); X.translate(cx + s * r * HALF_TW, cy + r * HALF_TH - CASTLE_WIN.h); X.transform(1, -s * 0.5, 0, 1, 0, 0);
    const arch = (w, b) => { X.beginPath(); X.moveTo(-w, b); X.lineTo(-w, -up); X.arc(0, -up, w, Math.PI, 0); X.lineTo(w, b); X.closePath(); };
    arch(w + 1.5, 1.4); X.fillStyle = dk('#efe8d8'); X.fill(); X.strokeStyle = 'rgba(60,45,30,0.35)'; X.lineWidth = 0.8; X.stroke(); arch(w, 0); X.fillStyle = darken ? '#0c0c0c' : '#2a211c'; X.fill(); X.restore(); }
}
function drawPostCone(sx, cy, cone, tc, darken){
  const R = coneRings(cone), K = HALF_TW * Math.SQRT2, at = ([r, h], a) => [sx + r * K * Math.cos(a), cy - h + r * K / 2 * Math.sin(a)], c = darken ? darkenColor(tc) : tc, top = cy - cone[1] - cone[2] - 1;
  const bands = R.slice(1).map((q, i) => loadHull([R[i], q].flatMap(p => p[0] ? Array.from({ length: 24 }, (_, k) => at(p, k / 12 * Math.PI)) : [at(p, 0)])));
  if (shapeOnly()) { for (const b of bands) bpoly(b, '#000'); X.beginPath(); X.arc(sx, top, 2.4, 0, Math.PI * 2); X.fill(); return; }
  for (const b of bands) bink([...b, b[0]], 2.6);   // (one line round the whole: each band's own is painted over)
  for (const b of bands) { bpoly(b, c); X.strokeStyle = c; X.lineWidth = 0.6; bpath(b); X.stroke(); }
  const slice = (a0, a1, col) => { const as = [0, 1, 2, 3, 4].map(k => (a0 + (a1 - a0) * k / 4) * Math.PI); bpoly([...R.map(q => at(q, as[0])).reverse(), ...as.map(a => at(R[0], a)), ...R.map(q => at(q, as[4]))], col); };
  slice(-0.02, 0.26, bsh(0.2)); slice(0.26, 0.42, bsh(0.09)); slice(0.64, 0.8, blt(0.14));
  X.beginPath(); X.arc(sx, top, 1.8, 0, Math.PI * 2); X.fillStyle = darken ? darkenColor('#e8c84a') : '#e8c84a'; X.fill(); X.strokeStyle = '#000'; X.lineWidth = 1; X.stroke();
}
const isRoundPost = b => !!b && (b.btype === 'TOWER' || b.btype === 'SGATE');
// how high a tower's floor is, art px: its flag and its lookout stand there
const towerFloor = e => roundLay(e.btype, isPlayerTeam(e.team) ? teamAge[e.team] || 0 : 0).floor;
// a tower's flag, on its floor at the back
const TOWER_FLAG = { at: -0.17, tall: 36 };
// its foot, tiles off its centre: what a wall runs up against (r: how far out)
const footRing = (r, n = ROUND_POST.n) => Object.assign(Array.from({ length: n }, (_, k) => { const a = (k - 0.5) / n * 2 * Math.PI; return [r * Math.cos(a), r * Math.sin(a)]; }), { r });
const ROUND_FOOT = footRing(ROUND_POST.r), WOOD_TOWER_FOOT = footRing(WOOD_LAY.foot), WOOD_FOOT = footRing(palePostR);   // (WOOD_FOOT: a wooden gate's post)
// the round foot a wall runs up against (null: a square post's)
const roundFoot = b => isRoundPost(b) ? ROUND_FOOT : b && b.btype === 'PTOWER' ? WOOD_TOWER_FOOT : null;
const mixAt = (a, b, t) => { const n = c => parseInt(c.slice(1), 16), x = n(a), y = n(b); return '#' + [16, 8, 0].map(s => Math.round((x >> s & 255) * (1 - t) + (y >> s & 255) * t).toString(16).padStart(2, '0')).join(''); };
// It stands on (sx, cy). st: siteStage's; on: draws what stands on its floor; bare: broken down, its shaft alone (sinkArt's)
// Whole, it is the same picture for every post of its make: baked once, in two halves with what stands on it between.
const postBakes = new Map();
function drawRoundPost(sx, cy, L, darken, st = null, on = null, bare = false, tc = null){
  if (st || bare || window._ghostDraw) return paintRoundPost(sx, cy, L, darken, st, on, bare, tc);
  const rad = Math.max(L.r || ROUND_POST.r, L.lip ? L.lip[0] : 0, L.cone ? L.cone[0] : 0) * HALF_TW * Math.SQRT2 + 5, up = Math.max(L.wall, L.lip ? L.lip[3] : 0, L.merlon || 0, L.cone ? L.cone[1] + L.cone[2] : 0) + rad / 2 + 6;
  const sc = Math.max(1, Math.ceil(Math.abs(X.getTransform().a) - 1e-3));   // (the outlines' passes have a scale of their own)
  const make = [L.r, L.wall, L.lip, L.th, L.floor, L.merlon, L.cone, shapeOnly() ? 'm' : darken ? 1 : 0, L.cone || L.band ? tc : '', sc].join('|'), x = Math.round(sx), y = Math.round(cy);
  while (postBakes.size > 240) postBakes.delete(postBakes.keys().next().value);
  const half = h => { const k = make + h; let o = postBakes.get(k); if (!o) postBakes.set(k, o = {}); drawBaked(o, k, x, y, -rad, -up, rad * 2, up + rad / 2 + 6, (ax, ay) => paintRoundPost(ax, ay, L, darken, null, null, false, tc, h), sc); };
  if (L.cone || !L.lip || !on) { half('all'); return; }
  half('far'); parapetClip(x, y, L, on); half('near');
}
function paintRoundPost(sx, cy, L, darken, st = null, on = null, bare = false, tc = null, half = 'all'){
  // (going up: its parapet and merlons grow out of its shaft, the last of the wall — y: as high as it stands)
  const going = st && !st.ruin, y = !st ? 0 : going && L.lip ? (L.merlon || L.lip[3]) * st.rise : L.wall * st.rise, grown = going && L.lip && y > L.wall + 0.5;
  if (grown) { const [q, l0, l1, l2] = L.lip, r = L.r || ROUND_POST.r, h2 = Math.min(l2, y), h1 = Math.min(l1, y); L = { ...L, lip: [r + (q - r) * (h1 - l0) / (l1 - l0), l0, h1, h2], floor: Math.min(L.floor, h2 - 0.5), merlon: L.merlon && y > l2 + 0.5 ? y : 0 }; }
  const { n } = ROUND_POST, r = L.r || ROUND_POST.r, foot = L.foot || r, wide = h => r + (foot - r) * (1 - Math.min(1, h / L.wall)), C = L.bark || FORT.stone, dk = c => darken ? darkenColor(c) : c, TAU = 2 * Math.PI, P = (u, v, h) => [sx + (u - v) * HALF_TW, cy + (u + v) * HALF_TH - h];
  const pt = (k, q, h) => { const a = (k - 0.5) / n * TAU; return P(q * Math.cos(a), q * Math.sin(a), h); }, ring = (q, h) => Array.from({ length: n }, (_, k) => pt(k, q, h)), sides = Array.from({ length: n }, (_, k) => k);
  const near = k => Math.cos(k / n * TAU) + Math.sin(k / n * TAU), tone0 = (k, a = C[0], b = C[1]) => mixAt(a, b, (Math.cos(k / n * TAU) - Math.sin(k / n * TAU)) / Math.SQRT2 / 2 + 0.5), tone = (k, a, b) => dk(tone0(k, a, b));   // (lit from the upper left, as every block)
  const seen = q => { let A = 0; q.forEach((p, i) => { const o = q[(i + 1) % q.length]; A += p[0] * o[1] - o[0] * p[1]; }); return A > 1e-6; };
  // a stretch of it between two rings: its shape in one, its seen sides over that (→ its outline)
  const band = (q0, h0, q1, h1, a, b) => { const o = loadHull([...ring(q0, h0), ...ring(q1, h1)]); bpoly(o, dk(mixAt(a, b, 0.5))); if (shapeOnly()) return o;
    X.save(); bpath(o); X.clip(); for (const k of sides) { const f = [pt(k, q0, h0), pt(k + 1, q0, h0), pt(k + 1, q1, h1), pt(k, q1, h1)]; if (seen(f)) { bpoly(f, tone(k, a, b)); X.strokeStyle = tone(k, a, b); X.lineWidth = 0.5; bpath(f); X.stroke(); } } X.restore(); return o; };
  const front = sides.filter(k => near(k) > 1e-6).sort((a, b) => ((a - 2 + n + n / 2) % n) - ((b - 2 + n + n / 2) % n)), arc = (q, h) => [...front.map(k => pt(k, q, h)), pt(front[front.length - 1] + 1, q, h)];   // (its near half, right to left)
  const strip = (q, h0, h1, c) => bpoly([...arc(q, h0), ...arc(q, h1).reverse()], c), ink = (o, w) => bink([...o, o[0]], w);
  const wline = (ps, c = PALE.line, w = 1) => { X.strokeStyle = dk(c); X.lineWidth = w; X.lineCap = 'round'; X.beginPath(); ps.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.stroke(); };
  // a log's: its cracks, a knot, its owner's band
  const grain = () => { if (shapeOnly()) return; const [b0, b1] = L.band, up = (k, h) => pt(k, wide(h), h); X.save(); X.globalAlpha = 0.5; front.slice(1).forEach((k, i) => { for (const [a, b] of [[[1.5, 9], [4, 13]][i % 2], [b1 + 1 + i % 3, L.wall - 2 - i % 2]]) wline([up(k, a), up(k, b)]); }); X.globalAlpha = 1;
    const [x, y] = pt(front[3] + 0.45, foot, 6.5); X.beginPath(); X.ellipse(x, y, 1.5, 2, 0, 0, Math.PI * 2); X.fillStyle = dk(C[1]); X.fill(); X.strokeStyle = dk(PALE.line); X.lineWidth = 0.8; X.stroke();
    X.save(); bpath([...arc(wide(b0) + 0.008, b0), ...arc(wide(b1) + 0.008, b1).reverse()]); X.clip(); band(wide(b0) + 0.008, b0, wide(b1) + 0.008, b1, mixAt(tc, '#ffffff', 0.12), mixAt(tc, '#000000', 0.3)); X.restore(); for (const h of [b0, b1]) wline(arc(wide(h) + 0.008, h), PALE.line, 1.1); X.restore(); };
  const shaft = () => { const o = band(foot, 0, r, L.wall, C[0], C[1]); strip(foot, 0, 2.6, bsh(0.12)); strip(r, L.wall - 6, L.wall, eaveShade(0.26));
    if (L.wood) grain(); else if (!shapeOnly()) { X.save(); X.strokeStyle = 'rgba(0,0,0,0.13)'; X.lineWidth = 1; const line = ps => { X.beginPath(); ps.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.stroke(); };   // (its courses the walls' own)
      for (let c = 1; (c - 1) * WALL_COURSE < L.wall; c++) { const h0 = (c - 1) * WALL_COURSE, h1 = Math.min(L.wall, c * WALL_COURSE); line(arc(r, h1)); for (const k of front.slice(0, -1)) if ((k + c) % 2) line([pt(k, r, h0), pt(k, r, h1)]); } X.restore(); }
    ink(o); };
  // the lip: flared out on the shaft; its top, and (Castle) its merlons, the far ones and the near ones either side of the turret
  const dk2 = mixAt(C[1], '#000000', 0.28);   // (the lip's underside, in its own shade)
  // the parapet: the whole of it, its far side's inside and its floor; what stands there; then its near side over that
  const [lr, l0, l1, l2] = L.lip || [r, L.wall, L.wall, L.wall], inR = lr - L.th, back = sides.filter(k => near(k) <= 1e-6).sort((a, b) => a - b);
  const rear = (q, h) => [...back, back[back.length - 1] + 1].map(k => pt(k, q, h));   // (its far half, on from the near one's end)
  const merlons = far => { if (!L.merlon) return; for (const k of sides.filter(k => k % 2 === 0 && (near(k) <= 1e-6) === far).sort((a, b) => near(a) - near(b))) {
    const H = L.merlon, W = [pt(k, lr, l2), pt(k + 1, lr, l2)], T = [pt(k, lr, H), pt(k + 1, lr, H)], I = [pt(k, inR, l2), pt(k + 1, inR, l2)], J = [pt(k, inR, H), pt(k + 1, inR, H)], o = loadHull([...W, ...T, ...I, ...J]);
    bpoly(o, tone(k));
    for (const [f, c] of [[[I[1], I[0], J[0], J[1]], tone(k + n / 2)], [[I[0], J[0], T[0], W[0]], tone(k - n / 4)], [[W[1], T[1], J[1], I[1]], tone(k + n / 4)], [[W[0], W[1], T[1], T[0]], tone(k)]]) if (seen(f)) bpoly(f, c);
    bpoly([T[0], T[1], J[1], J[0]], dk(C[2]));
    const foot = [...W, ...I], at = q => foot.some(p => p[0] === q[0] && p[1] === q[1]); o.forEach((q, i) => { const s = o[(i + 1) % o.length]; if (!(at(q) && at(s))) bink([q, s], 1); });   // (no line at its foot: one piece with the parapet)
    siteSoft([T[0], J[0], J[1], T[1], T[0]]); } };
  const rimInk = (a, b) => { for (const k of a) if (!L.merlon || k % 2) { bink([pt(k, lr, l2), pt(k + 1, lr, l2)], 1.2); bink([pt(k, inR, l2), pt(k + 1, inR, l2)], 0.8); } };
  const lipFar = () => { band(r, l0, lr, l1, dk2, dk2); const o = band(lr, l1, lr, l2, C[0], C[1]); ink(o); if (shapeOnly()) { bpoly(ring(lr, l2), '#000'); merlons(true); return; }
    bpoly(ring(lr, l2), dk(C[2])); const hole = ring(inR, l2); bpoly(hole, dk(mixAt(C[1], '#000000', 0.12)));
    X.save(); bpath(hole); X.clip(); for (const k of back) bpoly([pt(k, inR, L.floor), pt(k + 1, inR, L.floor), pt(k + 1, inR, l2), pt(k, inR, l2)], dk(mixAt(tone0(k + n / 2), '#000000', 0.1)));
    bpoly(ring(inR, L.floor), dk(ROUND_POST.boards)); X.strokeStyle = 'rgba(0,0,0,0.25)'; X.lineWidth = 0.9; for (let i = -3; i <= 3; i++) { const u = i * 0.09, v = Math.sqrt(inR * inR - u * u) * 0.98, a = P(u, -v, L.floor), b = P(u, v, L.floor); X.beginPath(); X.moveTo(...a); X.lineTo(...b); X.stroke(); }   // (its boards)
    siteSoft(rear(inR, L.floor)); X.restore(); rimInk(back); merlons(true); };
  const lipNear = () => { if (!shapeOnly()) { X.save(); bpath([...arc(lr, l1), ...arc(lr, l2).reverse()]); X.clip(); band(lr, l1, lr, l2, C[0], C[1]); X.restore(); bpoly([...arc(lr, l2), ...arc(inR, l2).reverse()], dk(C[2])); if (L.wood) { X.save(); X.globalAlpha = 0.55; for (const k of front.slice(1)) if (k % 2) wline([pt(k, lr, l1 + 0.6), pt(k, lr, l2 - 0.6)]); X.restore(); } bink([pt(front[0], lr, l2), ...arc(lr, l1), pt(back[0], lr, l2)], 1.3); }
    rimInk(front); merlons(false); };
  if (half === 'near') { lipNear(); return; }
  if (bare === true) { shaft(); bpoly(ring(r, L.wall), dk(C[2])); bink([...ring(r, L.wall), pt(0, r, L.wall)], 1.2); return; }
  const lipAt = siteWhen(0, 1) + (st && st.part || 0) * 1e-3, roof = () => sitePiece(st, lipAt + 2e-4, () => drawPostCone(sx, cy, L.cone, tc, darken)); if (L.cone && L.lip) on = roof;
  if (bare === 'top') ; else if (!st) shaft(); else {   // (a site's: open at the top, the far side's inside seen over the near side's top)
    const sc = st.open ? () => {} : siteScaffold(st, P, [-foot, -foot, foot, foot], L.wall, lipAt, darken), hy = Math.min(L.wall, y), ir = r - SITE_TH * 0.8; sc(true);
    if (hy > 0) { const J = st.jag ? Math.min(hy, 2 + 0.4 * L.wall * (1 - st.jag.k)) : 0, N = 48, top = a => J ? Math.max(1.2, hy - J * (0.7 * ruinNoise(Math.cos(a) * 0.9 + 3, Math.sin(a) * 0.9 + 3, st.jag.seed) + 0.3 * ruinNoise(Math.cos(a) * 2.8 + 9, Math.sin(a) * 2.8 + 9, st.jag.seed + 7))) : Math.max(1.6, hy);
      const at = (i, q, h) => { const a = (i / N + 0.375) * TAU; const y = h ?? top(a), w = q + wide(y) - r; return P(w * Math.cos(a), w * Math.sin(a), y); }, run = (i0, i1, q, h) => Array.from({ length: i1 - i0 + 1 }, (_, i) => at(i0 + i, q, h));   // (from its left edge: the far half, then the near)
      const O = run(0, N, r), I = run(0, N, ir), rim = (a, b) => bpoly([...O.slice(a, b + 1), ...I.slice(a, b + 1).reverse()], dk(C[2]));
      if (shapeOnly()) bpoly(loadHull([...O, ...run(0, N, r, 0)]), '#000'); else {
        const hole = [...I.slice(0, N / 2 + 1), ...run(0, N / 2, ir, 0).reverse()]; bpoly(run(0, N, ir, 0), dk(L.wood ? '#6b4a2b' : '#8d8677')); bpoly(hole, dk(shadeHex2(C[1], 0.86))); X.save(); bpath(hole); X.clip(); X.strokeStyle = 'rgba(0,0,0,0.13)'; X.lineWidth = 1; if (!L.wood) for (let h = WALL_COURSE; h < hy; h += WALL_COURSE) { X.beginPath(); run(0, N / 2, ir, h).forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.stroke(); } X.restore();
        rim(0, N / 2); siteInk(O.slice(0, N / 2 + 1)); siteSoft(I.slice(0, N / 2 + 1)); rim(N / 2, N); siteInk(I.slice(N / 2), 0.9); }
      const f = [...O.slice(N / 2), ...run(N / 2, N, r, 0).reverse()]; X.save(); bpath(f); X.clip(); bareWalls(going && L.lip ? !grown : !!st.bare(lipAt), shaft); X.restore(); siteInk([...f, f[0]]); }
    sc(false); }
  if (!L.lip) { if (!st && !bare && !shapeOnly()) strip(r, L.wall - 5, L.wall, bsh(0.14)); roof(); return; }
  const crown = (when, f) => going ? grown && f() : sitePiece(st, when, f);
  crown(lipAt, lipFar);
  if (half === 'far') return;
  if (on) parapetClip(sx, cy, L, on);
  crown(lipAt + 1e-4, lipNear);
}
// (what stands on its floor: nothing of it below the parapet's near half)
function parapetClip(sx, cy, L, on){
  const { n } = ROUND_POST, q = [], [r, , h] = L.lip; for (let k = 0; k < n; k++) { const a = (k - 0.5) / n * 2 * Math.PI, b = a + 2 * Math.PI / n, m = (a + b) / 2; if (Math.cos(m) + Math.sin(m) > 1e-6) for (const t of [a, b]) q.push([sx + r * (Math.cos(t) - Math.sin(t)) * HALF_TW, cy + r * (Math.cos(t) + Math.sin(t)) * HALF_TH - h]); }
  q.sort((a, b) => b[0] - a[0]); const [x0, y0] = q[q.length - 1], [x1, y1] = q[0];
  X.save(); bpath([...q, [x0 - 80, y0], [x0 - 80, y0 - 200], [x1 + 80, y1 - 200], [x1 + 80, y1]]); X.clip(); on(); X.restore();
}
const shadeHex2 = (c, k) => { const n = parseInt(c.slice(1), 16); return '#' + [16, 8, 0].map(s => Math.round((n >> s & 255) * k).toString(16).padStart(2, '0')).join(''); };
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
// A palisade piece: its logs (paleLogs), as far as they stand (paleStage). As wallPiece.
function palePiece(self){
  const { out, theirs } = paleLogs(self, _wlLike, getConnectedBuilding), steps = [self, ...theirs.map(l => l[3])].map(paleStep).join();
  const art = (sx, sy, tc, darken, lift, pillar = true, links = true) => { const y0 = sy + 15.5, mine = paleStage(self), o = { dk: c => darken ? darkenColor(c) : c, tc, band: PALE.band };
    const place = ([u, v, end, nb, dx, dy]) => { const a = (u - v) * 32, c = (u + v) * 16, l = nb ? paleLogAt(nb, paleStage(nb), u - dx, v - dy, PALE.h, PALE.tip) : paleLogAt(self, mine, u, v, PALE.h + (end ? PALE.endH : 0), PALE.tip);
      return { at: [sx + a, y0 + c - (lift ? lift(a, c) : 0), PALE.r * (end ? PALE.end : 1), l.h, l.tip], broken: l.broken }; };
    if (!shapeOnly()) o.ink = o.dk(PALE.line);   // (black round the row, brown between its logs)
    const L = out.filter(l => l[0] || l[1] ? links : pillar).map(place).sort((p, q) => p.at[1] - q.at[1] || p.at[0] - q.at[0]), up = L.filter(l => l.at[3]), log = (l, x) => drawPaleLog(...l.at, { ...o, ...x, broken: l.broken });
    for (const l of L) if (!l.at[3]) drawPaleHole(l.at[0], l.at[1], l.at[2], o.dk);
    X.save(); for (const l of theirs.map(place)) if (l.at[3]) log(l, { cut: true });   // (a neighbour's logs: no outline across the join)
    for (const l of up) log(l, { hull: true, ink: '#000' }); X.restore(); for (const l of up) log(l); };
  const ways = L => { let k = ''; for (const l of L) k += Math.round(l[0] * 48) + ',' + Math.round(l[1] * 48) + ';'; return k; };
  const wide = out.some(([u, v]) => u && v && Math.abs(u) > 0.5 + 1e-6);   // (on to a gate's post or a tower, corner to corner)
  return { art, box: wide ? [80, 48, 114] : [48, 24, 66], key: ways(out) + '|' + ways(theirs) + '|' + steps };
}
// ---- Stone walls, both views from one shape: tiles off the piece's centre, heights in art px. t: half its thickness;
// rim: the edges each side of its path; blocks (from the Castle Age; taller fortified), mw long, one every step.
const STONE_WALL = { t: 0.25, h: [17, 22], rim: 0.12, mw: 0.37, step: 0.5, stepD: Math.SQRT2 / 3, merlon: 4 };
// How high a team's stone wall stands, art px: h (taller once fortified), its blocks on it (from the Castle Age)
const stoneLay = team => ({ h: STONE_WALL.h[hasUpgrade(team, 'fortified_wall') ? 1 : 0], mh: (isPlayerTeam(team) ? teamAge[team] || 0 : 0) < 2 ? 0 : STONE_WALL.merlon });
// How far along the way u (unit) a wall stops that meets the round foot `foot`, its centre D off: into a stone one, which
// its end is lost in; up to a slim log, its end closed.
const stoneMeets = (foot, D) => foot !== WOOD_FOOT ? { L: D - foot.r + 0.085, open: true, foot, D, r: foot.r } : { L: D - palePostR + 0.03 };
// Whether what a stone wall runs into (a round post, a Castle) stands as high as the wall — not still going up, nor broken
// down: only then does it hide the wall's end, which else is closed, up against it (stoneButt).
function postStands(n, lay){
  if (window._ghostDraw) return true; const castle = n.btype === 'CASTLE', gate = n.btype === 'SGATE', L = castle ? CASTLE_TOWER : roundLay(n.btype, isPlayerTeam(n.team) ? teamAge[n.team] || 0 : 0), need = lay.h + lay.mh;
  if (!n.complete) { const p = Math.max(0, Math.min(1, (n.buildProgress || 0) / (n.buildTime || 1))); return (castle ? CASTLE_KEEP.merlon : L.merlon || (L.lip ? L.lip[3] : L.wall)) * (gate ? Math.min(1, p / SITE_WALLS) : siteRise(p)) >= need; }
  const k = n.maxHp ? n.hp / n.maxHp / (gate ? RUIN_FROM : RUIN_WALLS) : 1; return k >= 1 || L.wall * k - 2 - 0.4 * L.wall * (1 - k) >= need;   // (its broken top ragged: siteShell's)
}
const stoneButt = m => m.open ? { L: m.D - m.r * Math.cos(Math.PI / ROUND_POST.n) } : m;
// The ways a stone piece runs: { d, L: how far, open: on into what stands there (no end of its own), foot + D: up against
// that round foot, D off; low: how high (px) a lower piece stands against its end }. level(n): true — the next piece stands
// as high as this one, or higher; else how high it stands.
function stoneArms(b, like, at, level){
  const out = [], lay = stoneLay(b.team), meets = (n, m) => m.open && !postStands(n, lay) ? stoneButt(m) : m;
  for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1], ...WALL_SLANTS]) { const sl = dx && dy, l = sl ? Math.SQRT2 : 1;
    if (sl ? !wallDiag(like, b.x, b.y, dx, dy) : !like(b.x + dx, b.y + dy)) { const st = sl ? -1 : wallStop(like, at, b.x, b.y, dx, dy), n = st >= 0 && at(b.x + dx, b.y + dy), end = i => i === 0 || i === 3;
      if (st >= 0) out.push({ d: [dx, dy], ...(n && n.btype === 'CASTLE' ? meets(n, castleMeets(end(b.x + dx - n.x) && end(b.y + dy - n.y), 1, dx)) : { L: 0.5 + st }) }); continue; }
    const n = at(b.x + dx, b.y + dy), foot = roundFoot(n) || WOOD_FOOT;
    if (n.btype === 'WALL') out.push({ d: [dx, dy], L: paleFace(!!sl) * l });
    else if (isWallBtype(n.btype)) { const h = level(n); out.push(h === true ? { d: [dx, dy], L: l / 2, open: true } : { d: [dx, dy], L: l / 2, low: h || 0 }); }
    else { const len = Math.max(n.w || 1, n.h || 1), i = Math.max(b.x + dx - n.x, b.y + dy - n.y);   // (a gate's middle tile has no post)
      out.push({ d: [dx, dy], ...(isGateBtype(n.btype) && i && i !== len - 1 ? { L: l / 2 } : meets(n, stoneMeets(foot, l * (isDiagGate(n) ? 1 - DIAG_POST : 1)))) }); } }
  return out;
}
// A stretch between two posts (towers, gates), tiles (dx, dy) apart, drawn about its middle
const stoneLinkArms = (a, b, dx, dy) => { const D = Math.hypot(dx, dy) / 2; return [{ d: [-dx, -dy], ...stoneMeets(a, D) }, { d: [dx, dy], ...stoneMeets(b, D) }]; };
// The shape of a piece running those ways: wall and deck (its path) — { p, e: each edge's way along a stretch }, blocks.
// lap: how far an open end runs on into the next piece, closing the seam.
function stoneShape(arms, { h, mh }, lap){
  const S = STONE_WALL, T = S.t, half = S.mw / 2, q0 = T - S.rim, key = h + ',' + mh + '|' + arms.map(a => [a.d, a.L.toFixed(3), a.open ? 1 : 0, a.foot ? 1 : 0, a.low ? a.low.toFixed(1) : ''].join()).join(';');
  const A = arms.map(a => { const l = Math.hypot(...a.d); return { ...a, u: [a.d[0] / l, a.d[1] / l], slant: !!(a.d[0] && a.d[1]) }; });
  // (a loose end: as far past the centre as the wall is wide)
  const loose = u => ({ u, L: T, end: true, slant: !!(u[0] && u[1]) }); if (!A.length) A.push(loose([1, 0])); if (A.length === 1) A.push(loose(A[0].u.map(v => -v)));
  A.sort((a, b) => Math.atan2(a.u[1], a.u[0]) - Math.atan2(b.u[1], b.u[0]));
  const pt = (a, s, q) => [a.u[0] * s - a.u[1] * q, a.u[1] * s + a.u[0] * q];   // (s along it, q to its side)
  // its sides, from one stretch round to the next: w the turn between, c(q) how far out their edges, q off the middle, meet
  const sides = A.map((a, i) => { const b = A[(i + 1) % A.length]; let w = Math.atan2(b.u[1], b.u[0]) - Math.atan2(a.u[1], a.u[0]); while (w <= 1e-9) w += 2 * Math.PI; const flat = Math.abs(w - Math.PI) < 1e-6; return { a, b, w, flat, c: q => flat ? 0 : q / Math.tan(w / 2) }; });
  const outline = (q, trim, on) => { const p = [], e = [], L = a => a.L - (a.end ? trim : 0) + (a.open ? on : 0);
    for (const { a, b, flat, c } of sides) { p.push(pt(a, L(a), q), pt(a, c(q), q), pt(b, L(b), -q));
      e.push({ a, g: 1, s0: L(a), s1: c(q), up: [!a.open, !flat] }, { a: b, g: -1, s0: c(q), s1: L(b), up: [false, !b.open] }, { a: b, cap: true, cut: !!b.open, up: [false, false] }); }
    return { p, e }; };
  // Its blocks, along each side: one on the middle of a straight side, a bent one round the outside of a turn, then one
  // every step, halves at the tile's edge. face: its edges in one plane with the wall's side.
  const blocks = []; if (mh) for (const s of sides) { const { a, b, flat } = s, deg = s.w * 180 / Math.PI, cO = s.c(T), cI = s.c(q0);
    if (flat) { const A0 = a.end ? T : half, B0 = b.end ? T : half; blocks.push({ p: [pt(a, A0, q0), pt(b, B0, -q0), pt(b, B0, -T), pt(a, A0, T)], face: [2] }); }
    else if (deg > 100) { const r = deg > 250 ? 0.02 : deg > 181 ? half * 0.75 : cO + half * 0.75; blocks.push({ p: [pt(a, r, T), pt(a, cO, T), pt(b, r, -T), pt(b, r, -q0), pt(a, cI, q0), pt(a, r, q0)], face: [0, 1] }); }
    for (const [x, g] of [[a, 1], [b, -1]]) { if (x.end) continue;
      for (let k = x.slant ? S.stepD : S.step; k - half < x.L - 0.04; k += x.slant ? S.stepD : S.step) { const s0 = k - half, over = k + half > x.L - (x.foot ? 0.1 : 1e-6); if (!flat && s0 < Math.max(cO, cI) + 0.02) continue;
        if (x.foot && s0 > x.D - (x.r || ROUND_POST.r) - 0.04) break;   // (the last one runs on into what it meets)
        const s1 = over ? x.L + (x.open ? lap : 0) : k + half; blocks.push({ p: [pt(x, s0, g * q0), pt(x, s1, g * q0), pt(x, s1, g * T), pt(x, s0, g * T)], face: [2], cut: over && x.open ? 1 : null, low: over && !x.foot ? x.low : 0 }); } } }
  return { key, h, mh, A, sides, pt, wall: outline(T, 0, lap), deck: outline(q0, S.rim, lap), rim: outline(T, 0, 0).p, blocks };   // (rim: the wall's edge up to the seam)
}
const polyTurn = p => p.reduce((A, a, i) => { const b = p[(i + 1) % p.length]; return A + a[0] * b[1] - b[0] * a[1]; }, 0) > 0 ? 1 : -1;
const polyOut = (p, i, turn = polyTurn(p)) => { const a = p[i], b = p[(i + 1) % p.length], x = (b[1] - a[1]) * turn, y = (a[0] - b[0]) * turn, l = Math.hypot(x, y) || 1; return [x / l, y / l]; };   // (its edge i's way out)
// How high a piece k built stands: its wall, then its blocks
const stoneUp = (k, { h, mh }) => mh ? { h: h * Math.min(1, k / 0.8), mh: mh * Math.max(0, k / 0.2 - 4) } : { h: h * k, mh: 0 };
// It, drawn about its centre on the ground (sx, cy); (wx, wy): its place on the map; k: how far built.
function drawStoneWall(S, sx, cy, tc, { darken = false, lift = null, k = 1, bare = false, wx = 0, wy = 0 } = {}){
  const { h: H, mh } = stoneUp(k, S), C = FORT.stone, dk = c => darken ? darkenColor(c) : c, T = STONE_WALL.t, sum = p => p[0] + p[1], { pt } = S;
  const P = (p, h) => { const ox = (p[0] - p[1]) * 32, oy = (p[0] + p[1]) * 16; return [sx + ox, cy + oy - h - (lift ? lift(ox, oy) : 0)]; };
  const tone = n => dk(mixAt(C[0], C[1], (n[0] - n[1]) / Math.SQRT2 / 2 + 0.5)), blocks = mh > 0.3 ? S.blocks : [];   // (lit from the upper left, as every block)
  const line = (a, b, col = dk('#7d7164'), w = 0.9) => { X.strokeStyle = col; X.lineWidth = w; X.beginPath(); X.moveTo(...a); X.lineTo(...b); X.stroke(); };
  X.save(); X.lineCap = 'round'; X.lineJoin = 'round';
  // (what stands behind a round post it meets is cut away; its path's end there is drawn over, last)
  const behind = S.A.filter(a => a.foot && sum(a.u) <= 1e-6), mask = q => { X.beginPath(); X.rect(sx - 300, cy - 300, 600, 600); q.forEach((p, i) => i ? X.lineTo(...p) : X.moveTo(...p)); X.closePath(); X.clip('evenodd'); };
  const clear = h => { for (const a of behind) mask(loadHull(a.foot.flatMap(([u, v]) => { const p = P([a.u[0] * a.D + u, a.u[1] * a.D + v], h); return [p, [p[0], p[1] - 80]]; }))); };
  clear(H);
  // Its outline first, black, under it all: one round the wall and its blocks together — none where it runs on into the next piece
  X.save();
  const beside = (a, top) => { const ends = [a.L, a.L + 0.5].flatMap(s => [pt(a, s, T), pt(a, s, -T)]); mask(loadHull(ends.flatMap(p => [P(p, 0), P(p, top)]))); };
  for (const a of S.A) if (a.open || a.low) beside(a, a.open ? H : Math.min(H, a.low));   // (beside a lower one, only what stands up over it is lined)
  for (const b of blocks) if (b.cut != null || b.low + mh > H + 0.5) { const [, p1, p2] = b.p, [ux, uy] = [b.p[1][0] - b.p[0][0], b.p[1][1] - b.p[0][1]], f = 0.15 / Math.hypot(ux, uy), on = p => [p[0] + ux * f, p[1] + uy * f]; const top = b.cut != null ? H + mh : Math.min(H, b.low) + mh; mask(loadHull([p1, p2, on(p1), on(p2)].flatMap(p => [P(p, H - 1), P(p, top)]))); }
  X.strokeStyle = X.fillStyle = '#000'; X.lineWidth = 2.7;
  const rim = (p, cut, h0, h1) => p.forEach((a, i) => { const n = p.length, b = p[(i + 1) % n]; if (cut(i)) return; for (const [q, r] of [[P(a, h0), P(b, h0)], [P(a, h1), P(b, h1)], ...(cut((i + n - 1) % n) ? [] : [[P(a, h0), P(a, h1)]])]) line(q, r, '#000', 2.7); });
  rim(S.wall.p, i => S.wall.e[i].cut, 0, H); for (const b of blocks) rim(b.p, i => i === b.cut, H, H + mh); X.restore();
  // its seen sides, back to front, their courses by the tile so they run on from piece to piece
  const turn = polyTurn(S.wall.p), F = S.wall.e.map((e, i) => ({ e, a: S.wall.p[i], b: S.wall.p[(i + 1) % S.wall.p.length], n: polyOut(S.wall.p, i, turn) })).filter(f => !f.e.cut && sum(f.n) > 1e-6 && Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]) > 1e-5).sort((f, g) => sum(f.a) + sum(f.b) - sum(g.a) - sum(g.b));
  for (const { e, a, b, n } of F) { bpoly([P(a, 0), P(b, 0), P(b, H), P(a, H)], tone(n)); if (shapeOnly()) continue;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), s0 = e.cap ? -len / 2 : Math.min(e.s0, e.s1), s1 = s0 + len, nb = e.a.slant ? 4 / Math.SQRT2 : 3, back = !e.cap && e.s0 > e.s1;
    const at = (s, h) => { const f = (s - s0) / len, t = back ? 1 - f : f; return P([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], h); }, J = 'rgba(0,0,0,0.13)';
    bpoly([P(a, 0), P(b, 0), P(b, Math.min(H, 2.6)), P(a, Math.min(H, 2.6))], bsh(0.12)); X.lineCap = 'butt';
    for (let c = 0; c * WALL_COURSE < H - 0.8; c++) { const y0 = c * WALL_COURSE, y1 = Math.min(H, y0 + WALL_COURSE); if (y1 < H - 0.5) line(at(s0, y1), at(s1, y1), J, 1);
      for (let j = Math.ceil(s0 * nb - 1); j <= s1 * nb; j++) { const s = (j + (c % 2 ? 0.5 : 0)) / nb; if (s > s0 + 0.02 && s < s1 - (e.cap || !e.a.open ? 0.02 : 0)) line(at(s, y0), at(s, y1), J, 1); } }
    X.lineCap = 'round'; e.up.forEach((u, i) => { const q = i ? b : a; const lo = i === (e.g > 0 ? 0 : 1) ? Math.min(H, e.a.low || 0) : 0; if (u && lo < H) line(P(q, lo), P(q, H), '#000', 1.1); }); }
  // its top: the edges, and between them the path — its owner's stones, laid along each stretch and mitred where they meet
  bpoly(S.wall.p.map(p => P(p, H)), dk(C[2]));
  if (!shapeOnly()) { const L = (blocks.length ? S.rim : S.wall.p).map(p => P(p, H)); X.lineCap = 'butt';   // (blocked, only up to the seam: past it, it would show on the next one's block)
    L.forEach((a, i) => { if (!S.wall.e[i].cut) line(a, L[(i + 1) % L.length]); }); X.lineCap = 'round';
    const D = S.deck.p.map(p => P(p, H)), q = T - STONE_WALL.rim, w = 0.25; bpoly(D, dk(bare ? '#c9c1af' : tc)); X.save(); bpath(D); X.clip(); X.lineCap = 'butt';
    for (const s of S.sides) for (const [a, g] of [[s.a, 1], [s.b, -1]]) { const row = (g > 0) === (sum(a.u) > 1e-6 || (Math.abs(sum(a.u)) < 1e-6 && a.u[0] > 0)), z = (d, v) => P(pt(a, d, g * q * v), H), half = [z(0, 0), z(a.L + 0.1, 0), z(a.L + 0.1, 1), z(s.c(q), 1)], O = row ? 0 : w / 2;   // (the two rows half a stone apart, on the same sides of a run in every piece)
      X.save(); bpath(half); X.clip();
      for (let d = O - w; d < a.L + 0.1; d += w) { const c = d + w / 2, m = v => Math.round(v * 8), r = tileHash(m(wx + a.u[0] * c), m(wy + a.u[1] * c), row ? 3 : 4); if (r < 0.35 || r > 0.65) bpoly([z(d, 0), z(d + w, 0), z(d + w, 1), z(d, 1)], r < 0.35 ? bsh(0.05) : blt(0.05)); line(z(d, 0), z(d, 1), 'rgba(0,0,0,0.18)', 0.8); }
      line(z(0, 0), z(a.L + 0.1, 0), 'rgba(0,0,0,0.18)', 0.8); X.restore(); }
    X.restore(); X.lineCap = 'butt'; D.forEach((a, i) => { if (!S.deck.e[i].cut) line(a, D[(i + 1) % D.length], undefined, 0.8); }); X.lineCap = 'round'; }
  // its blocks, back to front, their outer faces run on from the wall's side: no line between. Lined as the Castle's
  // merlons: black where one stands against what is behind it, its own faces told apart by their shade alone
  X.restore(); X.save(); X.lineCap = X.lineJoin = 'round'; clear(H + mh);   // (they reach up a round post behind them by their own height)
  const mean = b => b.p.reduce((t, p) => t + sum(p), 0) / b.p.length;
  for (const b of blocks.slice().sort((p, q) => mean(p) - mean(q))) { const n = b.p.length, tn = polyTurn(b.p);
    b.p.map((a, i) => ({ a, i, b: b.p[(i + 1) % n], o: polyOut(b.p, i, tn) })).filter(f => f.i !== b.cut && sum(f.o) > 1e-6).sort((f, g) => sum(f.a) + sum(f.b) - sum(g.a) - sum(g.b)).forEach(f => { const lo = b.face.includes(f.i) ? H - 1.2 : H; bpoly([P(f.a, lo), P(f.b, lo), P(f.b, H + mh), P(f.a, H + mh)], tone(f.o)); });
    bpoly(b.p.map(p => P(p, H + mh)), dk(C[2])); if (shapeOnly()) continue;
    const seen = b.p.map((a, i) => sum(polyOut(b.p, i, tn)) > 1e-6);
    b.p.forEach((a, i) => { const j = (i + n - 1) % n; if (i !== b.cut && !seen[i]) line(P(a, H + mh), P(b.p[(i + 1) % n], H + mh), '#000', b.face.includes(i) ? 0.6 : 1.1);   // (thin along the outline)
      if (i !== b.cut && j !== b.cut && seen[i] !== seen[j]) line(P(a, b.low && (i === 1 || j === 1) ? Math.max(H, Math.min(H, b.low) + mh) : H), P(a, H + mh), '#000', 1.1); }); }
  X.restore();
  // (the line where it meets a round post behind it: along its path, up and over its blocks; none where the near ones hide it)
  if (!shapeOnly()) for (const a of behind) { const n = a.u[1] - a.u[0], g = n < 0 ? -1 : 1, q0 = T - STONE_WALL.rim, top = blocks.length ? mh : 0, hid = top && Math.abs(n) > 0.1 ? Math.max(-q0, q0 - top / (16 * Math.abs(n))) : q0;
    const at = (v, h) => { const lat = g * v, r = polyReach(a.foot, -a.u[0], -a.u[1], lat); return P([a.u[0] * (a.D - r) + a.u[1] * lat, a.u[1] * (a.D - r) - a.u[0] * lat], h); }, faces = v => v * Math.abs(n) - sum(a.u) * polyReach(a.foot, -a.u[0], -a.u[1], g * v) > 0.02, run = (v0, v1, h) => Array.from({ length: 13 }, (_, i) => v0 + (v1 - v0) * i / 12).filter(faces).map(v => at(v, h));   // (faces: on its near side)
    X.save(); X.strokeStyle = '#000'; X.lineWidth = 1.1; X.lineJoin = X.lineCap = 'round';
    for (const p of top ? [[...run(-T, -q0, H + top), ...run(-q0, hid, H)], [...(hid === q0 && faces(q0) ? [at(q0, H)] : []), ...run(q0, T, H + top)]] : [run(-T, T, H)]) { X.beginPath(); p.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.stroke(); } X.restore(); }
}
// ONE wall piece's art, TILE BY TILE: everything a piece draws stands on its own tile, out to the tile's edge on each side
// a wall-like neighbour stands. So a piece is what you click and what its outline shows, and it rises and falls alone (its
// own height: wlRise). One exception: toward a tower or a gate's post it runs ON to that post (they draw no wall of
// their own toward a wall piece). The placed piece, its bake and its ghost all draw through this. Returns { key (what
// the art depends on), art(sx, sy, tc, darken, lift, pillar) } — (sx, sy): the piece's anchor as drawBuilding has it.
function wallPiece(x, y, mat, self = getConnectedBuilding(x, y)){   // (self: a falling piece is off the map already)
  if (mat === 'wood') return palePiece(self);
  const rise = wlRise(x, y, x, y), bare = wlBareTop(self), lay = stoneLay(self.team), hurt = b => !window._ghostDraw && isHurtWall(b);
  // (it runs on into a neighbour that stands as high, or higher; a lower one — still going up, broken down — hides its end that far. A sunk piece has an end
  // always, unlined: sinkArt lets it down within its own shape)
  const sunk = b => hurt(b) ? sinkBy(wallLeft(b), stoneLay(b.team).h) : 0, stands = (b, k) => { const u = stoneUp(k, stoneLay(b.team)), d = sunk(b); return [u.h - d, u.h + u.mh - d]; }, me = stands(self, rise), down = sunk(self);
  const S = stoneShape(stoneArms({ x, y, team: self.team }, _wlLike, getConnectedBuilding, n => { const o = stands(n, wlRise(n.x, n.y, n.x, n.y)); const up = o[0] > me[0] - 0.3 && o[1] > me[1] - 0.3; return up ? !down || 999 : Math.max(1, o[0] + down); }), lay, 0.05);
  // (pillar: a click's 'body' pass — a stone piece is all of a piece, with no 'link' of its own)
  const art = (sx, sy, tc, darken, lift, pillar = true) => { if (pillar) drawStoneWall(S, sx, sy + 15.5, tc, { darken, lift, k: rise, bare, wx: x, wy: y }); };
  return { art, box: S.A.some(a => a.slant && a.L > 0.75) ? [80, 48, 114] : [48, 32, 76], key: S.key + '|' + rise + (bare ? 'o' : '') };
}
// A stretch of stone between two posts, a tower's or a gate's: from the one on tile (x, y), its foot's centre at (sx, cy)
// on screen, toward the one (dx, dy) tiles off.
function drawStoneLink(x, y, dx, dy, sx, cy, team, tc, darken){
  const a = getConnectedBuilding(x, y), b = getConnectedBuilding(x + dx, y + dy), L = wallLift(x, y), ox = (dx - dy) * 16, oy = (dx + dy) * 8;
  drawStoneWall(stoneShape(stoneLinkArms(roundFoot(a) || WOOD_FOOT, roundFoot(b) || WOOD_FOOT, dx, dy), stoneLay(team), 0), sx + ox, cy + oy, tc,
    { darken, lift: L && ((u, v) => L(u + ox, v + oy)), k: wlRise(x, y, x + dx, y + dy), bare: wlBareTop(a) || wlBareTop(b), wx: x + dx / 2, wy: y + dy / 2 });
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
// The Castle, both views and its shadow: a courtyard ringed by stone walls — the wall pieces' own (stoneShape), taller,
// their blocks along the outside alone — between four round towers, a slim round keep in the middle under its owner's
// roof. In the 2D's paint order. at: a part's middle, tiles from the footprint's corner (4×4); b: the ground it takes;
// L: a round one's lay (roundLay's); S: a wall's shape.
const roundTop = (r, H, o) => ({ r, wall: H, lip: [r + o, H - 0.5, H + 2.5, H + 9], th: 0.13, floor: H + 4, merlon: H + 15, cone: null });
const CASTLE_TOWER = roundTop(0.47, 44, 0.055), CASTLE_KEEP = { ...roundTop(0.5, 62, 0.07), cone: [0.42, 68, 38] }, CASTLE_WALL_H = 28;
const castleFoot = ROUND_FOOT.map(p => p.map(v => v * CASTLE_TOWER.r / ROUND_POST.r));
// How a stretch of wall meets it, D from its own centre to the middle of the Castle's tile there: a tower, or its wall's face
const castleMeets = (tower, D, alongU) => { const T = STONE_WALL.t; return tower ? { L: D - 0.38, open: true, foot: castleFoot, D, r: CASTLE_TOWER.r }
  : { L: D - T, open: true, foot: alongU ? [[-T, -0.5], [T, -0.5], [T, 0.5], [-T, 0.5]] : [[-0.5, -T], [0.5, -T], [0.5, T], [-0.5, T]], D, r: T }; };
const CASTLE_PARTS = (() => {
  const round = (kind, L) => (u, v) => ({ kind, at: [u, v], b: [u - L.r, v - L.r, u + L.r, v + L.r], L }), tower = round('tower', CASTLE_TOWER), T = STONE_WALL.t;
  const wall = (u, v) => { const alongU = u === 2, out = (alongU ? v : u) > 2, S = stoneShape([-1, 1].map(s => ({ d: alongU ? [s, 0] : [0, s], ...castleMeets(true, 1.5) })), { h: CASTLE_WALL_H, mh: STONE_WALL.merlon }, 0);
    return { kind: 'wall', at: [u, v], b: alongU ? [0.9, v - T, 3.1, v + T] : [u - T, 0.9, u + T, 3.1], S: { ...S, blocks: S.blocks.filter(b => b.p.reduce((s, p) => s + p[alongU ? 1 : 0], 0) > 0 === out) } }; };
  return [tower(0.5, 0.5), wall(0.5, 2), wall(2, 0.5), round('keep', CASTLE_KEEP)(2, 2), tower(0.5, 3.5), tower(3.5, 0.5), wall(3.5, 2), wall(2, 3.5), tower(3.5, 3.5)];
})();
const CASTLE_WIN = { h: 36, w: 0.15, tall: 9 };   // (the keep's arched windows, one to each side: sill and height art px, width tiles)
// The Barracks, both views: on its compound grid (a along the hall, b across: hall walls b = ±13, a = ±30; the yard to
// b = 51), heights as fractions of the hall wall.
// The hall's here are the Dark Age's: planks under thatch, a stake stockade; from Feudal barracksForm lays it out.
// (going up, both views: when its fence's post at (a, b) goes in — round the yard from the hall's near end; hard
// by the hall, once the scaffold is out of its way — and its rail i, far: the far end's)
const fenceRailWhen = (i, far) => 0.98 + 0.006 * i + (far ? 0.003 : 0);
const fenceWhen = (a, b) => b < 20 ? 0.974 : 0.06 + 0.4 / 136 * (a === -30 ? b - 13 : a === 30 ? 149 - b : 68 + a);
const BARRACKS_ART = {
  windows: [-20, 0, 20], winW: 4.8,
  shieldR: 3,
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
function buildingShadowPolys(e){
  const camp = e.btype === 'LCAMP' || e.btype === 'MCAMP', shed = camp && isShed(campLook(e));
  if (siteBare(e) && !shed) { const b = BLDGS[e.btype], w = e.w || b.w, h = e.h || b.h; return [[[e.x, e.y], [e.x + w, e.y], [e.x + w, e.y + h], [e.x, e.y + h]]]; }   // (its plot, tile for tile: something is going up here)
  if (dockBare(e)) return [];
  if (camp && (e.complete !== false || shed)) return campShadowPolys(e);
  return buildingSolidBlocks(e).filter(q => e.complete !== false || !q[2]).map(([P, H]) => { const k = e.complete === false && !paleStage(e) ? 0 : H; return k ? convexHull(P.concat(P.map(q => [q[0] + SHADOW_CAST[0] * k, q[1] + SHADOW_CAST[1] * k]))) : P; });
}
// A building's solid parts: [ground polygon (tiles), height (tiles), canopy] — its shadow's casters (buildingShadowPolys)
// and the faces a wall stops against (bldFaceIn: never a canopy — cloth on posts, open below).
function buildingSolidBlocks(e){
  if (e.btype === 'FARM') return [];
  const b = BLDGS[e.btype], w = e.w !== undefined ? e.w : b.w, h = e.h !== undefined ? e.h : b.h, x = e.x, y = e.y;   // (a gate is 1×3 or 3×1 as placed)
  const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], bt = e.btype;
  let blocks;
  if (bt === 'MARKET') { const r = 21 / 64 + 0.045;   // its two stall tents (pov3d's MARKET: on the corner tiles, eaves 20px up) and its scales' foot
    blocks = [[0, w - 1], [w - 1, 0]].map(([tx, ty]) => [rect(x + tx + 0.5 - r, y + ty + 0.5 - r, x + tx + 0.5 + r, y + ty + 0.5 + r), 20 / ART_HPX, true]).concat([[rect(x + 0.34, y + 0.34, x + 0.7, y + 0.7), 0.25, true]]); }
  else if (bt === 'TC') blocks = [[rect(x, y, x + w / 2, y + h / 2), 1.6],   // (the keep)
     [rect(x + w / 2, y, x + w, y + h / 2), 0.6, true], [rect(x, y + h / 2, x + w / 2, y + h), 0.6, true]];   // (its awnings: canopies)
  else if (bt === 'BARRACKS') { const k = w / 3; blocks = [[rect(x, y + 0.14 * k, x + 1.22 * k, y + 2.95 * k), 0.75 + 0.05 * (teamAge && isPlayerTeam(e.team) ? teamAge[e.team] || 0 : 0)]];   // (pov3d's hall, BP(±30, ∓13))
    // …and what stands in its yard (never a wall's stop: the third field): the fence round it — Dark: the taller
    // stockade — the dummies, and from Feudal the target, the spear rack, the horse and its hay. On the yard's own grid.
    if (e.complete !== false) { const age = teamAge && isPlayerTeam(e.team) ? teamAge[e.team] : 0, t = 0.03 * k, fh = age ? 0.2 : 0.3;
      const at = (A, B) => { const q = barracksYardAt(e, A, B); return [q.x + 0.5, q.y + 0.5]; };
      const box = (A, B, r, H) => { const [cx, cy] = at(A, B); return [rect(cx - r * k, cy - r * k, cx + r * k, cy + r * k), H, true]; };
      const run = (A0, B0, A1, B1) => { const p = at(A0, B0), q = at(A1, B1); return [rect(Math.min(p[0], q[0]) - t, Math.min(p[1], q[1]) - t, Math.max(p[0], q[0]) + t, Math.max(p[1], q[1]) + t), fh, true]; };
      blocks.push(run(-30, 13, -30, 51), run(-30, 51, 30, 51), run(30, 13, 30, 51));
      for (const [A, B] of barracksDummies(age)) blocks.push(box(A, B, 0.07, 0.33));
      if (age >= 1) blocks.push(box(-15, 40, 0.09, 0.3), box(-15, 26, 0.1, 0.2), box(16, 37, 0.16, 0.36), box(19, 43, 0.08, 0.13)); } }
  else if (bt === 'LCAMP' || bt === 'MCAMP') blocks = [[rect(x + 0.06, y + 0.14, x + (bt === 'LCAMP' ? 0.94 : 0.67), y + 0.86), 0.5]];   // (within its frames; its shade: campShadowPolys)
  else if (bt === 'MILL') { const r = 0.36 * w; blocks = [[Array.from({ length: 12 }, (_, i) => [x + w / 2 + r * Math.cos(i * Math.PI / 6), y + h / 2 + r * Math.sin(i * Math.PI / 6)]), 1]]; }
  else if (bt === 'CASTLE') { const ring = ([u, v], k) => ROUND_FOOT.map(p => [x + u + p[0] * k / ROUND_POST.r, y + v + p[1] * k / ROUND_POST.r]);
    blocks = CASTLE_PARTS.map(q => q.S ? [rect(x + q.b[0], y + q.b[1], x + q.b[2], y + q.b[3]), CASTLE_WALL_H / ART_HPX] : [ring(q.at, q.L.r), (q.L.wall + 9) / ART_HPX]);
    const [a, h0, H] = CASTLE_KEEP.cone; blocks.push([ring([2, 2], a), (h0 + H * 0.6) / ART_HPX]); }
  else if (bt === 'DOCK') { const F = dockFrame(e), L = DOCK_LAY, R = r => { const q = F.R(r); return rect(x + q[0], y + q[1], x + q[2], y + q[3]); };   // (its decks, low; the hut on them)
    blocks = L.decks.map(d => [R(d.r), L.y]).concat(e.complete === false ? [] : [[R(L.house), L.y + L.wallH + L.rise * 0.6]]); }
  else if (isTowerBtype(bt)) blocks = [[roundFoot(e).map(([u, v]) => [x + 0.5 + u, y + 0.5 + v]), bt === 'TOWER' ? 1.35 : 1.2]];   // (its shaft: narrower than its tile)
  else if (isWallBtype(bt)) blocks = wallShadowBlocks(e);
  else if (bt === 'GATE') {   // (log posts, as far as they stand; the door between)
    const dg = isDiagGate(e) ? diagGateAt(x, y) : 0, s = dg === 1 ? -1 : 1, st = paleStage(e), PO = PALE.post, d = 2 / 32;
    const a = dg ? [[x + 0.5 - DIAG_POST, y + 0.5 - s * DIAG_POST], [x + 0.5 + DIAG_POST, y + 0.5 + s * DIAG_POST]] : [[x + 0.5, y + 0.5], [x + w - 0.5, y + h - 0.5]];
    blocks = a.map((q, i) => [q, paleLogAt(e, st, i, 0, PO.h, PO.tip, i)]).filter(q => q[1].h).map(([q, l]) => paleRound(...q, palePostR, l.h + l.tip / 2));
    if (!e.fell && (!st || st.left != null || st.up > 0.84)) { const l = Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1]), nx = (a[0][1] - a[1][1]) / l * d, ny = (a[1][0] - a[0][0]) / l * d; blocks.push([[[a[0][0] + nx, a[0][1] + ny], [a[1][0] + nx, a[1][1] + ny], [a[1][0] - nx, a[1][1] - ny], [a[0][0] - nx, a[0][1] - ny]], 16 / ART_HPX]); } }
  else if (isDiagGate(e)) {   // (on a slant: its posts turned, on the tile's corners)
    const s = diagGateAt(x, y) === 1 ? -1 : 1, a0 = [x + 0.5 - DIAG_POST, y + 0.5 - s * DIAG_POST], a1 = [x + 0.5 + DIAG_POST, y + 0.5 + s * DIAG_POST], d = 2 / 32 * Math.SQRT1_2;
    blocks = [stonePostBlock(a0), stonePostBlock(a1), [[[a0[0] - s * d, a0[1] + d], [a0[0] + s * d, a0[1] - d], [a1[0] + s * d, a1[1] - d], [a1[0] - s * d, a1[1] + d]], 16 / ART_HPX]]; }
  else if (isGateBtype(bt)) {   // its two end posts, the door between (pov3d's wallModel; door 16px)
    const along = w >= h, n = Math.max(w, h), d = 2 / 32, a0 = [x + 0.5, y + 0.5], a1 = along ? [x + n - 0.5, y + 0.5] : [x + 0.5, y + n - 0.5];
    blocks = [stonePostBlock(a0), stonePostBlock(a1),
      [along ? rect(a0[0], a0[1] - d, a1[0], a1[1] + d) : rect(a0[0] - d, a0[1], a1[0] + d, a1[1]), 16 / ART_HPX]]; }
  else if (bt === 'MONASTERY') { const [a, b, c, d] = MON_LAY.box, f = MON_LAY.front; blocks = [[rect(x + a, y + b, x + c, y + d), 1.1], [rect(x + 0.94, y + f[0], x + 2.06, y + f[1]), 2.6]]; }   // (its hall, its front wall's middle)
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
// A wall piece's solid parts, as its model draws them: its stretches out from its centre (stoneShape), or its logs.
const ART_HPX = HALF_TW * Math.SQRT2 * Math.sqrt(3) / 2;   // (the art's vertical px per tile: pov3d's HPX)
const paleRound = (cx, cy, r, h) => [Array.from({ length: 8 }, (_, i) => [cx + r * Math.cos(i * Math.PI / 4), cy + r * Math.sin(i * Math.PI / 4)]), h / ART_HPX];
const stonePostBlock = q => [ROUND_FOOT.map(([u, v]) => [q[0] + u, q[1] + v]), 1.35];   // (a round tower's or a stone gate post's shaft)
function wallShadowBlocks(e){
  if (e.btype === 'WALL') { const st = paleStage(e), L = paleLogs(e, _wlLike, getConnectedBuilding).out;   // (a palisade: its logs — whole, one strip a way out)
    if (st) return L.map(([u, v]) => [u, v, paleLogAt(e, st, u, v, PALE.h, PALE.tip)]).filter(q => q[2].h).map(([u, v, l]) => paleRound(e.x + 0.5 + u, e.y + 0.5 + v, paleR, l.h + l.tip / 2));
    const far = new Map(), r = paleR; for (const [u, v] of L) far.set(Math.sign(u) * 3 + Math.sign(v), [u, v]);
    return [...far.values()].map(([u, v]) => { const l = Math.hypot(u, v), a = l ? u / l * r : r, b = l ? v / l * r : 0, x = e.x + 0.5, y = e.y + 0.5;
      return [[[x - a - b, y - b + a], [x - a + b, y - b - a], [x + u + a + b, y + v + b - a], [x + u + a - b, y + v + b + a]], (PALE.h + PALE.tip / 2) / ART_HPX]; }); }
  const S = stoneShape(stoneArms(e, _wlLike, getConnectedBuilding, () => true), stoneLay(e.team), 0), x = e.x + 0.5, y = e.y + 0.5, T = STONE_WALL.t;
  return S.A.map(a => [[[0, T], [0, -T], [a.L, -T], [a.L, T]].map(([s, q]) => { const p = S.pt(a, s, q); return [x + p[0], y + p[1]]; }), S.h / ART_HPX]);
}
// The convex hull of points [x, y] (monotone chain), in order round it.
function convexHull(pts){
  const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of P) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  lo.pop(); up.pop(); return lo.concat(up);
}
// (kept a while: what stands, the walls beside it and its age change seldom; a site's grows with it)
const _shadowKept = new WeakMap(), SHADOW_KEEP_MS = 250;
function shadowPolysOf(e){
  if (e.complete === false || e.ghost || !(e.id >= 0)) return buildingShadowPolys(e);
  const now = performance.now(); let q = _shadowKept.get(e);
  if (!q || now - q.at > SHADOW_KEEP_MS || q.x !== e.x || q.y !== e.y) _shadowKept.set(e, q = { at: now - e.id % 8 * 15, x: e.x, y: e.y, polys: buildingShadowPolys(e) });
  return q.polys;
}
function buildingShadowPath(e){
  const b = BLDGS[e.btype], fw = e.w !== undefined ? e.w : b.w, fh = e.h !== undefined ? e.h : b.h;
  const c = groundToScreen(e.x + fw / 2, e.y + fh / 2); if (isOffscreen(c.sx, c.sy, buildingCullMargin(fw, fh))) return;
  for (const poly of shadowPolysOf(e)) { poly.forEach(([u, v], i) => { const q = groundToScreen(u, v); i ? X.lineTo(q.sx, q.sy) : X.moveTo(q.sx, q.sy); }); X.closePath(); }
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
function drawTC2D(e, sx, sy, tcS, part, a, tc, tcD, darken, still = (id, key, paint) => paint(liveGap)){   // still: stillArt, in this frame (drawBuilding)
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
  if (part !== 'front') still('k', a + tc + (darken ? 'd' : '') + (e.complete && e.garrison && e.garrison.length ? 'g' : ''), gap => {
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
      if (e.complete && e.garrison && e.garrison.length) gap(crew);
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
  });
  if (part !== 'back') {
    for (const o of [-1, 1]) { const wind = clothStep(o + (e.x - e.y) * 0.32), look = a + tc + (darken ? 'd' : '');
      sitePiece(st, 0.47 + (o > 0 ? 0.03 : 0), () => still(o < 0 ? 'cl' : 'cr', look, () => drawTCAnnexRoof(sx, sy, o, tc, tcD, darken, { hK, hO, soft: 0.45, out: [o * s * cOut, s * cOut / 2], wind }), wind)); }
    if (e.complete && flagStands(st)) drawWavingFlag(sx, sy, F - 26, dk(tc), dk(tcD), a >= 2 ? keepH + 28 - F : 42);
  }
}
// A TC's garrisoned villagers up on its keep (render-units' roofCrew: where each stands, walking, aiming), as
// drawPerson2D figures — each villager's own look with a bow — in the keep's authored frame (sx, sy: its top corner;
// tcS: its scale), the front parapet hiding their legs. Viewer-only.
const roofFigs2D = new WeakMap();
function drawRoofArchers2D(e, sx, sy, tcS, deck = { top: 60, inset: 38 / 48, depth: 5, hp: 5 }){   // deck: the keep top's height, the floor's inset and drop, the parapet over it (art px)
  const R = roofCrew(e);
  if (R.down) return;   // (inside the keep: the 2D's keep stands whole, so out of sight)
  // the keep floor's diamond (the recess: inset 38/48, dropped 5), u along world x, v along world y
  const rcx = sx, rcy = sy + 24 - deck.top, ins = ([x, y]) => [rcx + (x - rcx) * deck.inset, rcy + (y - rcy) * deck.inset + deck.depth];
  const N = ins([sx, rcy - 24]), E = ins([sx + 48, rcy]), S = ins([sx, rcy + 24]), W = ins([sx - 48, rcy]);
  const at = (u, v) => [N[0] + u * (E[0] - N[0]) + v * (W[0] - N[0]), N[1] + u * (E[1] - N[1]) + v * (W[1] - N[1])];
  X.save();
  const hp = deck.hp;   // the parapet's top over the floor: what stands behind it below that line is hidden
  X.beginPath(); X.moveTo(W[0], W[1] - hp); X.lineTo(S[0], S[1] - hp); X.lineTo(E[0], E[1] - hp); X.lineTo(E[0], E[1] - 200); X.lineTo(W[0], W[1] - 200); X.closePath(); X.clip();
  roofFigures2D(e, R, f => at(f.u, f.v), UNIT_SCALE / tcS);
  X.restore();
}
// …the figures themselves, back to front: at(f) → where one stands on the screen
function roofFigures2D(e, R, at, k){
  if (R.down) return;
  const cd = e.atkCooldown || 0; let figs = roofFigs2D.get(e); if (!figs) roofFigs2D.set(e, figs = []);
  for (const i of R.figs.map((f, i) => i).sort((a, b) => (R.figs[a].u + R.figs[a].v) - (R.figs[b].u + R.figs[b].v))) {
    const c = R.figs[i], vil = entitiesById.get(e.garrison[i]);
    let f = figs[i]; if (!f) figs[i] = f = { id: -1e6 - e.id * 16 - i, type: 'unit', utype: 'archer', __civ: true, path: [], facing: 1, hp: 1 };
    Object.assign(f, { lookId: vil ? vil.id : f.id, team: e.team, female: !!(vil && vil.female), x: c.x, y: c.y, dir: c.hd / (Math.PI / 4), atkCooldown: R.firing && !c.moving ? cd : 0, target: R.firing && !c.moving ? e.id : null });
    f.path = c.moving ? [{ x: c.x, y: c.y }] : [];   // (walking along the parapet)
    const [px, py] = at(c);
    X.save(); X.translate(px, py); X.scale(k, k); drawPerson2D(f); X.restore();
  }
}
// A Castle's garrison figure (render-units' castleYard) for drawPerson2D, its look the garrisoned villager's: up a
// tower, with a bow (drawRoofArchers2D's), loosing with the volleys
const yardFigs2D = new WeakMap();
// A barracks' yard spearman (barracksCrew, render-units) drawn by the 2D person rig: a stand-in unit at his spot, on his
// clock — walking, thrusting (his reload set so the swing lands on his t), or falling (his age as a corpse's)
const yardSpear2D = new WeakMap();
function drawYardSpear2D(c, f, dx = 0, dy = 0){
  let o = yardSpear2D.get(f); if (!o) yardSpear2D.set(f, o = { id: -3e7 - c.e.id * 4 - f.i, type: 'unit', utype: 'spearman', path: [], facing: 1, hp: 1, carrying: 0 });
  Object.assign(o, { team: c.team, x: f.x - 0.5, y: f.z - 0.5, dir: f.hd / (Math.PI / 4), __deathAge: f.kind === 'die' ? f.t : undefined, path: [] });
  o.__act = f.kind === 'die' ? null : { kind: f.kind, t: f.t, opt: { unit: 'spearman', eq: soldierGear(o) } };
  const p = mapToScreen(o.x, o.y), px = Math.round(p.sx) - dx, py = Math.round(p.sy + HALF_TH) - dy;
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
// Who stands among a farm's wheat (render.js, before drawing): walkers, their feet by farm — the stalks part round them —
// and where each farm was drawn. Places on the picture being drawn: a strip drawn meanwhile has its own (sceneStrip)
let _wheat = { walkers: new Map(), at: new Map() };
// the farms whose sheaves might stand about a foot: its tile's, and the ones beside it (sheaves reach a tile edge)
function farmsAboutFoot(f, out){ const rx = Math.round(f.wx), ry = Math.round(f.wy); out.length = 0;
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]]) { const fm = buildingAtTile(rx + dx, ry + dy, b => b.btype === 'FARM'); if (fm && !out.includes(fm)) out.push(fm); } return out; }
function wheatWalkersFrame(list){
  const walkers = new Map(), near = []; _wheat = { walkers, at: new Map() };
  for (const e of list) { if (e.type !== 'unit' || e.garrisonedIn || e.hp <= 0 || dragonAloft(e)) continue;
    const f = unitFootScreen(e); for (const fm of farmsAboutFoot(f, near)) { let a = walkers.get(fm); if (!a) walkers.set(fm, a = []); a.push(f); } }
}
// After a unit is drawn: the sheaves standing just in front of its feet, again, over its legs (as it wades through)
function wheatOverUnit(e){
  if (window._maskDraw || !_wheat.walkers.size) return;
  const f = unitFootScreen(e), near = farmsAboutFoot(f, []);
  for (const fm of near) { const at = _wheat.at.get(fm); if (at) drawFarmWheat(fm, at.sx, at.sy, at.darken, f); }
}
function drawFarmWheat(e, sx, sy, darken, over){
  const L = _farmWheat.get(e); if (!L || !L.length) return;
  if (!over) _wheat.at.set(e, { sx, sy, darken });
  const walkers = _wheat.walkers.get(e), R = 14.5;   // (R: 0.32 tile, the 3D's push reach, in px with the iso squash undone)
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
// Pictures of what stands still, reused till it changes: painted live the first time a look is seen (so what's in motion
// never is), then kept. gap(f, last) in paint: a part that moves — f draws it live, over what's painted before it and under the rest;
// f(dx, dy): how far the canvas is moved for it since the picture was made — what it places by the view takes that off.
const stills = new Map(), STILL_AREA = isMobile ? 12e6 : 32e6;   // (canvas pixels kept, all told)
let stillArea = 0, stillFrame = 0, stillBudget = Infinity;   // (pictures made a frame: render)
const liveGap = f => f();
function dropStill(id, s){ stills.delete(id); if (s.L) for (const q of s.L) if (q.c) stillArea -= q.c.width * q.c.height; }
// → its picture's layers, or null: paint it live. (l, t, w, h): its box about (0, 0), px; sc: the canvas's scale
function stillOf(id, key, l, t, w, h, sc, paint, now = false){
  let s = stills.get(id); if (s && s.key !== key) { dropStill(id, s); s = null; }
  if (!s) { stills.set(id, s = { key, L: null, at: stillFrame }); if (stills.size > 1500) { const [k, o] = stills.entries().next().value; dropStill(k, o); } if (!now) return null; }
  if (s.at !== stillFrame) { s.at = stillFrame; stills.delete(id); stills.set(id, s); }   // (the oldest first)
  if (s.L) return s.L;
  const cw = Math.ceil(w * sc), ch = Math.ceil(h * sc);
  while (stillArea + cw * ch > STILL_AREA) { const [k, o] = stills.entries().next().value; if (o.at >= stillFrame - 1) return null; dropStill(k, o); }
  if (stillBudget <= 0) return null; stillBudget--;
  const L = [], sv = X, page = () => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; const x = c.getContext('2d'); x.setTransform(sc, 0, 0, sc, -l * sc, -t * sc); x.lineJoin = 'round'; L.push({ c }); X = x; };
  try { page(); paint((f, last) => { L.push({ f }); if (!last) page(); }); } finally { X = sv; }
  for (const q of L) if (q.c) stillArea += cw * ch;
  s.L = L; return L;
}
// A building's art about its spot (ax, ay), painted there by paint(gap)
function stillArt(e, key, ax, ay, l, t, w, h, paint, id = e.id, now = false){   // (id: a part's own, or one many share; now: a picture at first sight)
  if (window._maskDraw || window._ghostDraw || window._povDraw || window.LabShell || e.ghost || !(e.id >= 0)) return paint(liveGap);   // (the lab: each look as it is painted)
  const sc = Math.ceil(ZOOM * (window.devicePixelRatio || 1)), L = stillOf(id, e.btype + '|' + key + '|' + sc, l, t, w, h, sc, gap => { X.translate(-ax, -ay); paint((f, last) => { gap({ f, ax, ay }, last); if (!last) X.translate(-ax, -ay); }); }, now);
  if (!L) return paint(liveGap);
  for (const q of L) if (q.c) X.drawImage(q.c, ax + l, ay + t, q.c.width / sc, q.c.height / sc); else { X.save(); X.translate(ax - q.f.ax, ay - q.f.ay); q.f.f(ax - q.f.ax, ay - q.f.ay); X.restore(); }
}
// What never rests and costs much to paint (a dragon, a camp at work): while poses are coarse its picture is painted every
// second or third frame — not one the sim ran in — and slid between. (Its box and place as stillArt's.)
const _moving = new WeakMap();
function movingArt(e, ax, ay, l, t, w, h, paint){
  if (!poseCoarse || window._maskDraw || window._ghostDraw || window._povDraw || window.LabShell) { paint(); return; }
  const sc = ZOOM * dpr, cw = Math.ceil(w * sc), ch = Math.ceil(h * sc); let q = _moving.get(e);
  if (!q) { const c = document.createElement('canvas'); _moving.set(e, q = { c, x: c.getContext('2d'), sc: 0, n: 0, at: 0 }); }
  if (q.sc !== sc || q.at !== stillFrame - 1 || ++q.n > (frameTicked ? 2 : 1)) {   // (out of sight a while: anew)
    if (q.c.width !== cw || q.c.height !== ch) { q.c.width = cw; q.c.height = ch; }
    q.sc = sc; q.n = 0; const sv = X; X = q.x; X.setTransform(1, 0, 0, 1, 0, 0); X.clearRect(0, 0, cw, ch); X.setTransform(sc, 0, 0, sc, -(l + ax) * sc, -(t + ay) * sc);
    try { paint(); } finally { X = sv; } }
  q.at = stillFrame; X.drawImage(q.c, ax + l, ay + t, cw / sc, ch / sc);
}
function drawBaked(owner, key, ax, ay, l, t, w, h, draw, sc = Math.ceil(ZOOM * (window.devicePixelRatio || 1))){
  const k = key + '|' + sc;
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
    const inFrame = () => { X.save(); X.translate(tcCx, tcCy); X.scale(tcS, tcS); X.translate(-tcCx, -tcCy); };
    // (a still is made outside the scaled frame, at the screen's own scale; the cloths' are every Town Center's of that look)
    const still = (id, key, paint, wind) => { const cloth = wind !== undefined, o = id === 'cl' ? -bw - 6 : -8;
      X.restore(); stillArt(e, key, tcCx, tcCy, ...(cloth ? [o, -bhh - 30, bw + 14, bhh * 2 + 24] : [-bw - 10, -bhh - 118, bw * 2 + 20, bhh * 2 + 128]),
        gap => { inFrame(); paint(f => { X.restore(); gap(() => { inFrame(); f(); X.restore(); }); inFrame(); }); X.restore(); }, cloth ? id + b.w + key + wind : e.id + id); inFrame(); };
    inFrame();
    bh = 74 * tcS; // scaled keep height, for overlays drawn after restore()
    // Depth split (see the TC proxy branch in render.js): 'back' = the keep, its paving and posts (sorts a tile behind
    // centre), 'front' = the cloths, posts and goods under them, the flag (a tile ahead). null draws the whole building
    // (selection outline, placement ghost, minimap).
    if (siteStage(e)) drawTC2D(e, sx, sy, tcS, part, ownerAge, tc, tcD, darken); else drawTC2D(e, sx, sy, tcS, part, ownerAge, tc, tcD, darken, still);
    X.restore();
    // The keep part paints first and must not run the shared overlays (HP
    // bar, garrison flag, progress) — those belong to the front pass / the
    // whole-building null pass, same as the gate's back post.
    if(part === 'back'){ X.globalAlpha = 1; return; }
  }
  else if(e.btype==='HOUSE'){
    // (houseForm: its shape, the 3D's too. Its art runs its ridge along x; a turned one is mirrored about its tile's middle,
    // each piece within its own bake)
    const F = houseForm(e, ownerAge), st = siteStage(e), n = ownerAge ? 2 : 1, roofAt = siteWhen(0, n), y0 = sy + bhh - 16;
    bh = ownerAge === 0 ? 32 : ownerAge === 1 ? 43 : 45;
    const P = (a, b, h) => [sx + (a - b) * HALF_TW, y0 + (a + b) * HALF_TH - h];
    const art = gap => { drawHouseParts(F, e, P, sx, st, [0, 0, 1, 1], roofAt, ownerAge, tc, darken, houseNext(e, F.turn));
      let top; if (ownerAge) sitePiece(st, siteWhen(1, n), () => houseFlip(F, sx, () => { top = houseChimney(houseSlope(F.parts[F.roof], P, 1).S, F.chimney, !F.turn, darken); }));
      if (top && !st && e.complete && visible) gap(() => houseFlip(F, sx, () => drawChimneySmoke(...top)), true); };
    if (st || window._roofRedraw) art(liveGap); else stillArt(e, ownerAge + tc + (darken ? 'd' : visible ? 'v' : '') + houseKey(e), sx, sy, -bw - 14, -64, bw * 2 + 28, bhh * 2 + 76, art);
    if (st) houseRoof2D.delete(e);
    else if (!window._maskDraw && !window._ghostDraw) houseRoof2D.set(e, F.parts.slice(F.roof).map(p => { const { S } = houseSlope(p, P, ownerAge); return p.end === 'a' ? S : S.reverse(); }).map(S => S.map(([x, y]) => ({ x: F.turn ? sx * 2 - x : x, y }))));   // (one way round, all; a wall run into it redraws these over its end)
  }
  else if(e.btype==='MONASTERY') { const abbey = gap => { bh = drawMonastery2D(e, sx, sy, tc, darken, gap); }; bh = MON_H;
    if (siteStage(e)) abbey(liveGap); else stillArt(e, tc + (darken ? 'd' : ''), sx, sy, -bw - 14, -110, bw * 2 + 28, bhh * 2 + 122, abbey); }
  else if(e.btype==='BARRACKS'){
    // Drawn at the screen's own scale. The compound is laid out on a grid authored in units of a 2×2 footprint
    // (BARRACKS_ART, the 3D's BP too): k = its footprint over that — grid points and the art's sizes are ×k (and the
    // widths of strokes that ARE a body: a post, a rail, a spear); ink outlines stay their own width.
    const k = b.w / 2, bkCx = sx, bkCy = sy + bhh;   // (the footprint's centre)
    bh = (ownerAge === 0 ? 32 : ownerAge === 1 ? 33 : 37) * k;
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

    const yard = gap => {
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

    // 1. The hall, on the yard grid: its NW back wall lies on the plot's back-left edge, its SE wall on the yard's back
    // edge. From Feudal a house's parts (barracksForm); Dark: planks under thatch (BARRACKS_ART, as the 3D), half-length L
    // along the NE axis, half-depth D across; roofH > D/2 keeps the back slope's eave hidden.
    let ridge;
    if(ownerAge){
      const F=barracksForm(ownerAge), M=F.parts[F.roof], y0=sy+bhh-HALF_TH*b.w, P=(a,q,h)=>[sx+(a-q)*HALF_TW, y0+(a+q)*HALF_TH-h], st=siteStage(e);
      drawHouseParts(F, e, P, sx, st, M.b, siteWhen(0,1), ownerAge, tc, darken);
      const q=P(M.b[0]+0.03, (M.b[1]+M.b[3])/2, M.y+M.H+M.R); ridge={x:sx*2-q[0], y:q[1]};
    } else {
      // g=0: a ridge overhang past the gable planes projects to a ~1px black
      // sliver, so the roof ends exactly at the gable faces.
      const L=30, D=13, wallH=24*k, roofH=12*k, g=0, BA=BARRACKS_ART;
      const P=BP;
      const up=(p,h)=>({x:p.x, y:p.y-h});
      const dk=c=>darken?darkenColor(c):c;
      let Wc=P(-L,-D), Sc=P(-L,D), Ec=P(L,D);
      let R1=up(P(-L,0),wallH+roofH), R1e=up(P(-L-g,0),wallH+roofH), R2e=up(P(L+g,0),wallH+roofH);
      const wl=dk(WOOD.plankL), wr=dk(WOOD.plankR);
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
        X.fillStyle=dk('#b8964a');X.beginPath();
        X.moveTo(R1e.x,R1e.y);X.lineTo(R2e.x,R2e.y);
        X.lineTo(R2e.x+bo.x,R2e.y+bo.y);X.lineTo(R1e.x+bo.x,R1e.y+bo.y);
        X.closePath();X.fill();X.beginPath();X.moveTo(R1e.x+bo.x,R1e.y+bo.y);X.lineTo(R2e.x+bo.x,R2e.y+bo.y);X.lineTo(R2e.x,R2e.y);X.stroke();
      };
      if(!st) backRoof();
      // the two faces, each with its wall's own texture clipped to it
      const gablePath=()=>{X.beginPath();X.moveTo(Wc.x,Wc.y);X.lineTo(Sc.x,Sc.y);X.lineTo(Sc.x,Sc.y-wallH);X.lineTo(R1.x,R1.y);X.lineTo(Wc.x,Wc.y-wallH);X.closePath();};
      const longPath=()=>{X.beginPath();X.moveTo(Sc.x,Sc.y);X.lineTo(Ec.x,Ec.y);X.lineTo(Ec.x,Ec.y-wallH);X.lineTo(Sc.x,Sc.y-wallH);X.closePath();};
      const faceTex=(path,F,u0,u1)=>{
        X.save();path();X.clip();
        const g=F===GF, vh=g?1.5:1, len=Math.hypot(F(u1,0).x-F(u0,0).x,F(u1,0).y-F(u0,0).y);
        faceBoards((u,v)=>{const q=F(u0+(u1-u0)*u,v*vh);return [q.x,q.y];},len,wallH*vh,g?WOOD.plankL:WOOD.plankR,e.id+(g?1:2),darken,BPOST[g?0:1]);
        X.restore();
      };
      const hall=()=>{
      X.fillStyle=wl;gablePath();X.fill();faceTex(gablePath,GF,-D,D);X.strokeStyle='#000';X.lineWidth=1.3;
      X.fillStyle=wr;longPath();X.fill();faceTex(longPath,LF,-L,L);X.strokeStyle='#000';X.lineWidth=1.3;
      quad(LF,-L,L,0,0.12,bsh(0.12)); quad(GF,-D,D,0,0.12,bsh(0.12));
      { quad(LF,-L,L,0.71,1,eaveShade(0.3)); const S1=[Sc.x,Sc.y-wallH],W1=[Wc.x,Wc.y-wallH],h=2.6*k; bpoly([W1,R1,S1,boff(S1,0,h),boff(R1,0,h*1.25),boff(W1,0,h)],eaveShade(0.24),[Wc,Sc,S1,R1,W1]);
        X.strokeStyle='#000';X.lineWidth=1.3; }
      softEdge([Sc.x,Sc.y-wallH],[Sc.x,Sc.y]); bink([[Wc.x,Wc.y-wallH],[Wc.x,Wc.y],[Sc.x,Sc.y],[Ec.x,Ec.y],[Ec.x,Ec.y-wallH]]);
      // Windows facing the yard (the hall sleeps the garrison)
      for(const a of BA.windows){ const o=LF(a,0.675), kx=LF(a+1,0.675).x-o.x; gWin((i,j)=>{ const q=LF(a+i/kx,0.675); return [q.x,q.y-j]; }, BA.winW*Math.abs(kx)*1.05, wallH*0.15, '#7d5a38', 1, darken); }
      };
      if(st) siteWalls(st, (x,z,h)=>[bkCx-20*k+(x-z)*HALF_TW, bkCy-9*k+(x+z)*HALF_TH-h], [-D*k/32,-L*k/32,D*k/32,L*k/32], {H:wallH, R:roofH, end:'z1', L:WOOD.plankL, Rt:WOOD.plankR, cap:'#c9a26c', skin:'wood'}, roofAt, darken, hall); else hall();
      sitePiece(st, roofAt, ()=>{ if(st) backRoof();
      thatchVerge(up(P(-L-g,D+2), wallH-1.2*k), R1e, [R1e.x-(D+2)*k, R1e.y+(D+2)*(12/D-0.5)*k], e.id+3, darken, Wc.x, Sc.x, true);
      // Roof: the visible front slope, eaves overhanging
      drawThatch2D(R1e, R2e, up(P(L+g,D+2), wallH-1.2*k), up(P(-L-g,D+2), wallH-1.2*k), e.id, tc, darken, true, {cut:'a'});
      });
      ridge=R2e;
    }
    // the team flag on the ridge's far end
    if(e.complete && visible && flagStands(siteStage(e))) gap(() => drawWavingFlag(ridge.x, ridge.y+28, 26, tc, tcD, 22*k));   // (its pole's foot there)

    // Right-end fence edge FIRST so the yard props (horse especially)
    // stand in front of its rails
    // (Dark: a stockade of sharpened stakes; from Feudal the post-and-rail fence)
    const FP=(a,b)=>({...BP(a,b),when:fenceWhen(a,b)}), st=siteStage(e);   // (going up: its fence, its gear at the end, the horse with the finished yard)
    const yardFence=(far)=>{
      if(ownerAge>0){
        if(far) drawBarracksFence([FP(bL,bD),FP(bL,26),FP(bL,38.5)],[[BP(bL,bD),BP(bL,bYF)]],darken,k,st);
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
      if(!st) gap(() => drawYardHorse(hp0.x, hp0.y, ownerAge >= 2, true)); // grazing at the haystack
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
    if (e.complete && !e.fell && !darken && !window._ghostDraw && !window._maskDraw) gap((dx, dy) => { const c = barracksCrew(e);
      for (const f of c.figs.filter(f => !f.out).sort((a, b) => (a.x + a.z) - (b.x + b.z))) drawYardSpear2D(c, f, dx, dy); });
    yardFence(false);
    };
    if (siteStage(e)) yard(liveGap); else stillArt(e, ownerAge + tc + (darken ? 'd' : visible ? 'v' : ''), sx, sy, -bw - 14, -90, bw * 2 + 28, bhh * 2 + 104, yard);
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
    const look = ownerAge + tc + (darken ? 'd' : ''), still = (id, ax, ay, box, paint, key = look, own = true) => st ? paint(liveGap) : stillArt(e, key, ax, ay, ...box, paint, own ? e.id + id : id);
    const swings = e.complete && scalesSway(animTick).some(v => v);   // (the scales: a moving part of its pictures only then)
    if(only('ground')) still('g', sx, sy, [-bw - 4, -4, bw * 2 + 8, bhh * 2 + 8], gap => {
      if(!st || st.rise>0) drawMarketPlaza(sx, sy, bw, bhh, e.id, darken);
      // Soft prop shadows on the pavement, in the ground layer so plaza
      // walkers draw over them. Shadow, not shape — skip in the mask pass
      // (the union building-shadow pass skips MARKET entirely).
      if(!window._maskDraw && !st) (swings ? f => gap(f, true) : liveGap)(() => {
        X.fillStyle=SHADOW_FILL;
        { const [ox,oz]=SHADOW_CAST, W=(x,z)=>[sx+(x-z)*HALF_TW, sy+(x+z)*HALF_TH]; X.save(); bpath([W(0,0),W(3,0),W(3,3),W(0,3)]); X.clip(); X.beginPath();   // (on the paving: the grass beside it has the plaza's own)
          // a box's shade: its foot and its top's, h tiles up, joined
          const cast=(x,z,a,b,h,h0=0)=>{ const P=[]; for(const y of [h0,h]) for(const [i,j] of [[-1,-1],[1,-1],[1,1],[-1,1]]) P.push(W(x+i*a+ox*y,z+j*b+oz*y)); const q=convexHull(P); q.forEach((s,i)=>i?X.lineTo(...s):X.moveTo(...s)); X.closePath(); };
          for(const [x,z] of [[0.5,2.5],[2.5,0.5]]){ cast(x,z,0.33,0.33,0.6,0.52); cast(x,z,0.25,0.25,0.12); for(const [i,j] of [[1,-1],[1,1],[-1,1]]) cast(x+i*0.28,z+j*0.28,0.03,0.03,0.6); }
          { const { at:[x,z], k, H, base }=SCALES, R=SCALES.R*SCALES.bowl, rim=SCALES.rim*SCALES.bowl, i=ownerAge>1?1:0, h=H[i]*k, b=base[i]; cast(x,z,0.15,0.15,b[b.length-1][1].slice(-1)[0][1]*k); cast(x,z,0.03,0.03,h);
            // (as it sways: a point of it, u along the beam and v up from its pivot, on the ground)
            const [th,...sw]=e.complete?scalesSway(animTick):[0,0,0], G=(u,v,m=0,n=0)=>W(x+u*k/Math.SQRT2+m*k+ox*(h+v*k),z-u*k/Math.SQRT2+n*k+oz*(h+v*k)), blot=P=>{ convexHull(P).forEach((p,j)=>j?X.lineTo(...p):X.moveTo(...p)); X.closePath(); }, hang=scalesHang(th);
            hang.forEach(([u,v],s)=>blot(Array.from({length:12},(_,j)=>G(u-Math.sin(sw[s])*rim,v+Math.cos(sw[s])*rim,Math.cos(j*Math.PI/6)*R,Math.sin(j*Math.PI/6)*R))));
            blot(hang.flatMap(([u,v])=>[-0.02,0.02].map(m=>G(u,v,m,m)))); }
          cast(2.5,2.2,0.23,0.21,0.33); cast(2.52,2.68,0.29,0.21,0.2); X.fill(); X.restore(); }
      });
    }, look + (swings ? 's' : ''));
    if(part==='ground'){ X.globalAlpha=1; return; }

    let canvasL = darken?darkenColor('#efe7d2'):'#efe7d2';
    let canvasR = darken?darkenColor('#d6ccb2'):'#d6ccb2';
    let postC   = darken?darkenColor(WOOD.post):WOOD.post;
    let tccF    = darken?darkenColor(tc):tc;    // lit (front-left) faces
    let tccR    = darken?darkenColor(tcD):tcD;  // shaded (front-right) faces

    // The goods at (cx,cy): 'crate'|'gold'|'stone'|'logs'.
    let drawGood=(cx,cy,type)=>{
      X.strokeStyle='#000';X.lineWidth=1.1;X.lineJoin='round';
      {   // set out on the ground: (u, v) in tiles from the spot, h px up
        const at=(u,v,h=0)=>[cx+(u-v)*HALF_TW, cy+(u+v)*HALF_TH-h];
        if(type==='crate') gCrate(...at(0,0),8.2,7.4,13,darken);
        else if(type==='gold'){ const G=['#ffe27a','#f3bb34','#cf9320'], b=(v,h)=>gBlock(...at(0,v,h),7.4,3.7,4.8,G,darken,null,0.16); b(-0.125,0); b(0.125,0); b(0,4.8); }
        else if(type==='stone'){ const S=['#b9bdbb','#959b99','#717876'], b=(u,h)=>gBlock(...at(u,0,h),4.5,4.8,6.4,S,darken); b(-0.14,0); b(0.14,0); b(0,6.4); }
        else { const r=4.4, R=r/TREE_HPX; for(const [v,h] of [[-R,r],[R,r],[0,r*(1+Math.sqrt(3))]]) gLog(at(-0.27,v,h),at(0.29,v,h),r,darken); } }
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
      still('s'+i, cx, cyc, [-32, -46, 64, 66], ()=>{
      stand(corners.T,0);stand(corners.L,2);stand(corners.R,1);
      sitePiece(st, 0.55+0.1*i, ()=>drawGood(cx,cyc,good), true);
      stand(corners.B,3); });
      const wind=clothStep((e.x-e.y)*2.2+i*4.5);
      sitePiece(st, siteWhen(i,3), ()=>still('tent'+look+wind, cx, cyc, [-26, -40, 52, 40], ()=>{
      const up=p=>[p[0],p[1]-H], apex=[cx,cyc-H-T.rise], L2=(p,q,t)=>[p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t];
      // a face from eave corner a to b (u 0..1), t from the peak (0) down to the eave (1)
      const face=(a,b,lit)=>{
        const A=up(a),B=up(b),cols=[lit?tccF:tccR, darken?darkenColor(lit?TC_CANVAS.tan:TC_CANVAS.tanD):(lit?TC_CANVAS.tan:TC_CANVAS.tanD)];
        const at=(u,t)=>{ const e=L2(A,B,u),p=L2(apex,e,t),c=(u*n)%1; return [p[0],p[1]+T.sag*4*t*(1-t)+T.fold*t*(2-t)*Math.sin(Math.PI*c)+T.drape*4*u*(1-u)*t*t-0.6*clothWind(u,t,wind,(a[0]-cx)*0.03)]; };
        const M=6, run=(u,t0,t1)=>{ for(let j=0;j<=M;j++){ const q=at(u,t0+(t1-t0)*j/M); X.lineTo(q[0],q[1]); } };
        for(let i=0;i<n;i++) for(let hh=0;hh<2;hh++){ const u0=(i+hh/2)/n,u1=(i+(hh+1)/2)/n;
          X.fillStyle=cols[i%2]; X.beginPath(); X.moveTo(apex[0],apex[1]); run(u0,0,1); run(u1,1,0); X.closePath(); X.fill();
          if(hh===(lit?1:0)){ X.fillStyle='rgba(0,0,0,0.1)'; X.fill(); } }
        { const flat=(u,t)=>{ const e=L2(A,B,u),p=L2(apex,e,t); return [p[0],p[1]+T.sag*4*t*(1-t)+T.fold*0.6*t*(2-t)+T.drape*4*u*(1-u)*t*t-0.6*clothWind(u,t,wind,(a[0]-cx)*0.03)]; }, m=n*6;
          X.beginPath(); for(let j=0;j<=m;j++) X.lineTo(...flat(j/m,0.74)); for(let j=m;j>=0;j--) X.lineTo(...at(j/m,1)); X.closePath(); X.fillStyle=bsh(0.15); X.fill(); }
        X.strokeStyle='#000'; X.lineWidth=1.3; X.lineJoin='round'; X.beginPath(); X.moveTo(apex[0],apex[1]); run(0,0,1);
        for(let j=0;j<=n*6;j++){ const q=at(j/(n*6),1); X.lineTo(q[0],q[1]); } run(1,1,0); X.stroke();
      };
      // back faces first, then the front two (lit: those turned to the upper-left light)
      face(corners.T,corners.L,true); face(corners.R,corners.T,false);
      face(corners.L,corners.B,true); face(corners.B,corners.R,false); }, look, false));
    };

    // Parts painted back → front (in the proxy path each `only()` hits one).
    // Screen offsets here must stay in step with MARKET_PART_ANCHORS:
    // the scales on the back corner TILE, a stall on each side one (gold,
    // stone), wood pile + crate on the front corner. Corner tile
    // centers: (±64, bhh) sides, (0, bhh/3) back, (0, bhh*5/3) front.
    if(only('scales')) still('c', sx, sy, [-60, -72, 120, 120], gap => drawScales2D(e, sx, sy, st, ownerAge, tc, darken, swings ? gap : liveGap), look + (swings ? 's' : ''));   // back corner
    if(only('stall_l')) stall(sx-64, sy+bhh,     'gold', 1);  // left corner: gold
    if(only('stall_r')) stall(sx+64, sy+bhh,     'stone', 2); // right corner: stone
    if(only('wares')){ // open-ground wares on the front corner: crate
      // tucked BEHIND the log pile (drawn first, logs lap over it)
      still('w', sx, sy, [-44, 40, 70, 60], () => { const at=(x,z)=>[sx+(x-z)*HALF_TW, sy+(x+z)*HALF_TH]; sitePiece(st, 0.8, ()=>drawGood(...at(2.5,2.2),'crate'), true); sitePiece(st, 0.88, ()=>drawGood(...at(2.52,2.68),'logs'), true); });
    }
    // Only the last-sorted part (wares) falls through to the shared tail
    // (HP/progress bars), so those draw once per market, on top.
    if(part !== null && part !== 'wares'){ X.globalAlpha=1; return; }
  }
  else if(e.btype==='DOCK'){ bh=34; drawDock2D(e, sx, sy, darken, tc, ownerAge); }
  else if(e.btype==='LCAMP'||e.btype==='MCAMP'){
    if(!inWorld) drawCampClearing(sx, sy, bw, bhh, darken);   // (in the game: the ground's own worn earth)
    bh=drawCamp2D(e, sx, sy, tc, darken, visible);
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
    const top = (live, sails) => millTop(e, sx, by, ty, millAt, ownerAge, W1, dip(1), tc, darken, live, sails);
    if (!st) { stillArt(e, ownerAge + tc + (darken ? 'd' : ''), sx, sy, -bw - 14, -80, bw * 2 + 28, bhh * 2 + 90, () => { body(); top(false); }); if (e.complete) top(visible, true); }
    else { if (!st.bare(capAt)) body(); sitePiece(st, capAt, () => top(e.complete && visible)); }   // (its cap down, the wall under it is the finished one)
    if (st) sitePiece(st, siteWhen(1, 2), () => millTop(e, sx, by, ty, millAt, ownerAge, W1, dip(1), tc, darken, visible, true));
  }
  else if(e.btype==='CASTLE'){
    // CASTLE_PARTS, back to front: its walls drawn as the wall pieces are, its towers and keep as the Watch Tower.
    const at = (u, v) => [sx + (u - v) * HALF_TW, sy + (u + v) * HALF_TH];
    // the garrison (render-units' castleYard): in the yard, each drawn before the first part standing in front of it;
    // up a tower, on its floor
    const Y = e.complete && visible && !e.fell ? castleYard(e) : null, fig = (f, h = 0) => { const [px, py] = at(f.u, f.v); X.save(); X.translate(px, py - h); X.scale(UNIT_SCALE, UNIT_SCALE); drawPerson2D(castleYardFig2D(e, f, Y)); X.restore(); }, inOrder = (a, b) => a.u + a.v - b.u - b.v;
    let yard = Y ? Y.list.filter(f => !f.top).sort(inOrder) : [];
    const yardBefore = b => { const now = yard.filter(f => (b[0] >= f.u && b[3] > f.v) || (b[1] >= f.v && b[2] > f.u)); now.forEach(f => fig(f)); if (now.length) yard = yard.filter(f => !now.includes(f)); };
    // (going up: every part rises together, in one scaffold; its roof last)
    const st = siteStage(e), H = CASTLE_KEEP.merlon, up = st ? H * st.rise : 1e3, sc = st ? siteScaffold(st, (x, z, h) => { const [X0, Y0] = at(x, z); return [X0, Y0 - h]; }, [0, 0, 4, 4], CASTLE_KEEP.wall, siteWhen(0, 1), darken) : null;
    const left = st && st.ruin ? st.ruin.left : 1, own = shapeOnly() || window._ghostDraw || st ? null : castleBakes.get(e) || castleBakes.set(e, CASTLE_PARTS.map(() => ({}))).get(e), look = tc + (darken ? 1 : 0);
    if (sc) sc(true);
    CASTLE_PARTS.forEach((q, i) => { yardBefore(q.b); const [cx, cy] = at(...q.at), crew = Y && q.kind === 'tower' ? Y.list.filter(f => f.top && Math.abs(f.u - q.at[0]) < 0.5 && Math.abs(f.v - q.at[1]) < 0.5).sort(inOrder) : [];
      const art = (x, y) => {
        if (q.S) { const wall = k => drawStoneWall(left < 1 ? { ...q.S, blocks: q.S.blocks.filter((b, j) => tileHash(i, j, 5) * 0.98 < left) } : q.S, x, y, tc, { darken, k, bare: !!st && !st.ruin, wx: e.x + q.at[0], wy: e.y + q.at[1] });   // (a damaged one's blocks fall one by one)
          if (st && st.jag) siteShell((u, v, h) => { const [px, py] = at(u, v); return [px, py - h]; }, q.b, CASTLE_WALL_H * st.rise, { H: CASTLE_WALL_H, L: FORT.stone[0], Rt: FORT.stone[1], cap: FORT.stone[2], skin: 'stone', bare: true, jag: st.jag, th: STONE_WALL.t }, darken, () => wall(1));
          else wall(st && !st.ruin ? 0.8 * Math.min(1, up / CASTLE_WALL_H) + 0.2 * Math.max(0, Math.min(1, (up - CASTLE_WALL_H) / STONE_WALL.merlon)) : 1); return; }
        paintRoundPost(x, y, q.L, darken, st && { ...st, part: i, open: true, rise: st.ruin ? st.rise : Math.min(1, up / q.L.merlon) }, crew.length ? () => crew.forEach(f => fig(f, CASTLE_TOP)) : null, false, tc);
        if (q.kind === 'keep' && !(st && st.jag) && up > CASTLE_WIN.h + 18) castleWindows(x, y, q.L.r, darken); };
      if (own && !crew.length) drawBaked(own[i], look, Math.round(cx), Math.round(cy), -84, -116, 168, 160, art); else art(cx, cy); });
    yardBefore([99, 99, 99, 99]);   // (the rest: out in front)
    if (sc) sc(false);
    const [kx, ky] = at(2, 2), [, h0, rise] = CASTLE_KEEP.cone; bh = 92;
    if (e.complete && visible && flagStands(st)) drawWavingFlag(kx, ky - h0 - rise, 0, tc, tcD, 22);
  }
  else if(isTowerBtype(e.btype)){
    // TOWER: the round stone one; PTOWER, its wooden kin, the same at every age (drawRoundPost, roundLay) — upgrading
    // swaps btype to TOWER outright (execUpgradeWalls). A flag and the garrison's lookout on their floors. Their foot is
    // centred on linkY, a wall post's line; drawn before the links, which run on toward the viewer over it.
    let isP = e.btype === 'PTOWER', TL = roundLay(e.btype, ownerAge);
    bh = isP ? 41 : 45;   // (its bars clear of the lookout)
    let linkY = sy + 16;
    let wallH = 14;
    { const st = siteStage(e), top = !st || !!st.ruin && st.ruin.left > 0.5, floor = towerFloor(e), F = TOWER_FLAG;
      const on = () => { if (!e.complete || !visible || !top || e.fell) return;
        drawWavingFlag(sx, linkY + 2 * F.at * HALF_TH - floor + 2, 0, tc, tcD, F.tall);
        if (!window._maskDraw && e.garrison && e.garrison.length) roofFigures2D(e, roofCrew(e), f => [sx + (f.x - e.x - f.y + e.y) * HALF_TW, linkY + (f.x - e.x + f.y - e.y) * HALF_TH - floor], UNIT_SCALE); };
      drawRoundPost(sx, linkY, TL, darken, st, on, false, tc); }

    // South and East links can both originate from this same corner
    // point, same as GATE's front post (which also has two links
    // diverging from one vertex) — use d1=8 there too so the two stubs
    // clear each other instead of clipping at the shared vertex.
    // South neighbor (y+1) — towers join runs of EITHER material; the link
    // stub takes the neighbor's material so it reads as that run continuing.
    if (drawsWallStubs(e)) {
    const off = isP ? 10 : 12;   // (px along the stretch to the shaft's face)
    const wood = (dx, dy, d1, d2, k) => drawWallLink(sx, linkY - 0.5, (dx - dy) * 32, (dx + dy) * 16, wallH * k, darken, d1, d2, null, tc, 3.5, false, wallLift(e.x, e.y));
    const stub = (dx, dy, ...ds) => { if (towerLinkMat(e, getConnectedBuilding(e.x + dx, e.y + dy)) !== 'wood') drawStoneLink(e.x, e.y, dx, dy, sx, linkY - 0.5, e.team, tc, darken); else wood(dx, dy, ...ds, wlRise(e.x, e.y, e.x + dx, e.y + dy)); };
    for (const [dx, dy] of [[0, 1], [1, 0]]) if (_wlStub(e.x + dx, e.y + dy)) stub(dx, dy, off, 3.5 * Math.sqrt(5) / 2);
    for (const [dx, dy] of [[1, -1], [1, 1]]) if (_wlStub(e.x + dx, e.y + dy) && !diagGateAt(e.x + dx, e.y + dy) && wallDiag(_wlLike, e.x, e.y, dx, dy)) { const ac = dx !== dy; stub(dx, dy, isP ? (ac ? 11.4 : 5.7) : ac ? 13.5 : 6.8, ac ? 8 : 4); }
    }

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
        sinkArt(bw * 2, bh2 + 2 * slack, ax, ay, v, () => stoneLay(e.team).h, (e.x - e.y) * 32, 77, (ox, oy) => W.art(ox, oy, FORT.stone[2], darken, lift))); }
    else if (part === null && !window._ghostDraw && !window._maskDraw && !window._selOutline)
      drawBaked(e, mat + '|' + tc + '|' + (darken ? 1 : 0) + '|' + W.key + '|' + lay, sx, sy + sub, -bw, -bt - slack, bw * 2, bh2 + 2 * slack, (ax, ay) => W.art(ax, ay, tc, darken, lift));
    else W.art(sx, sy, tc, darken, lift, part !== 'link', part !== 'body');
    if (part === 'body') { X.globalAlpha = 1; return; }
    // A house it runs into behind it (wallStopBare): the house's eave hangs over the wall's end — the house again, over
    // it, clipped to its roof's near slope (houseRoof2D, each of its roofs grown a pixel: its outline — more takes in the house's wall under the eave)
    if (part === null && !window._maskDraw && !window._ghostDraw && !window._selOutline) for (const [dx, dy] of [[0, -1], [-1, 0]]) {
      if (!wallStopBare(_wlLike, getConnectedBuilding, e.x, e.y, dx, dy)) continue;
      const hb = getConnectedBuilding(e.x + dx, e.y + dy), roofs = houseRoof2D.get(hb); if (!roofs) continue;
      const a = X.globalAlpha; X.save(); X.beginPath();
      for (const R of roofs) { const mx = R.reduce((t, q) => t + q.x, 0) / R.length, my = R.reduce((t, q) => t + q.y, 0) / R.length;
        R.forEach((q, i) => { const d = Math.hypot(q.x - mx, q.y - my) || 1, k = (d + 1) / d, px = mx + (q.x - mx) * k, py = my + (q.y - my) * k; i ? X.lineTo(px, py) : X.moveTo(px, py); }); X.closePath(); }
      X.clip(); X.globalAlpha = 1; window._roofRedraw = true; drawBuilding(hb); window._roofRedraw = false; X.restore(); X.globalAlpha = a; }
  }

  else if(isGateBtype(e.btype)){
    let mat = wallMatOf(e);
    // (stone: the walls' own two greys — the gate's posts and its wall run are one piece of masonry)
    // Its stubs toward a tower or another gate, in the run's own make: from its post on tile (x, y)
    const stub = (x, y, dx, dy, px, py, d1) => { if (mat !== 'wood') drawStoneLink(x, y, dx, dy, px, py - 0.5, e.team, tc, darken);
      else drawWallLink(px, py - 0.5, (dx - dy) * 32, (dx + dy) * 16, 14 * wlRise(x, y, x + dx, y + dy), darken, d1, 3.5 * Math.sqrt(5) / 2, null, tc, 3.5, false, wallLift(x, y)); };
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
    let slideY = gp * gateRise(e.btype);
    // (damaged: its posts let down as the walls are, their tops bare; the door stands)
    const hurtV = !window._maskDraw && !window._selOutline && isHurtWall(e) ? wallLeft(e) : 1;
    const GL = roundLay('SGATE', ownerAge), gatePost = (k, px, py, draw) => { if (hurtV >= 1) { draw(px, py); return; } const S = _ruins2D.get(e); let o = S.bakes.get(k); if (!o) S.bakes.set(k, o = {});
      drawBaked(o, hurtV + '|' + ownerAge + '|' + (darken ? 1 : 0), Math.round(px), Math.round(py), -20, -58, 40, 72, (ax, ay) => sinkArt(40, 72, ax, ay, hurtV, () => GL.wall, k * 40, 77, draw)); };

    const paleGate = mat === 'wood', PO = PALE.post, po = { dk: c => darken ? darkenColor(c) : c, tc, band: PO.band, ink: shapeOnly() ? '#000' : darken ? darkenColor(PALE.line) : PALE.line };
    const gStage = paleGate ? paleStage(e) : null; if (gStage && gStage.left != null) wallLeft(e);
    const palePost = (px, py, k) => { const l = paleLogAt(e, gStage, k, 0, PO.h, PO.tip, k), a = [px, py, PO.r, l.h, l.tip], q = { ...po, broken: l.broken };
      if (!l.h) { drawPaleHole(px, py, PO.r, po.dk); return; } drawPaleLog(...a, { ...q, hull: true, ink: '#000' }); drawPaleLog(...a, q); };
    const sStage = paleGate ? null : siteStage(e);   // (a site's: both posts rising with the door between, their parapets on last)
    const topOn = hurtV > 0.7;   // (lightly hurt: its top still on, let down with the shaft)
    const stonePost = (k, px, py) => { gatePost(k, px, py, (qx, qy) => drawRoundPost(qx, qy, GL, darken, sStage, null, hurtV < 1, tc)); if (hurtV < 1 && topOn) drawRoundPost(px, py + (1 - hurtV) * GL.wall * 0.8 + 2, GL, darken, null, null, 'top', tc); };

    // The door. Across the screen it stands behind both posts (drawn first); on any other run, between the back and the front one.
    const doorArt = () => {
      if (e.complete ? !e.fell : sStage || gStage && gStage.up > 0.84) {
        let Lg = Math.hypot(dx, dy), ux = dx / Lg, uy = dy / Lg;
        const trim = paleGate ? PO.r * (dg === 1 ? 1 : dg === 2 ? 0.5 : Math.sqrt(5) / Math.SQRT2 / 2) : ROUND_POST.r * (dg === 1 ? 64 * Math.SQRT1_2 : dg === 2 ? 32 * Math.SQRT1_2 : Math.hypot(32, 16));   // (across the screen: its end lines under the posts' own)
        const GT = 1; // ground-plane shift away from the viewer, in px
        drawWallLink(t1sx + (dg ? 0 : ux * GT), t1sy - slideY - (dg ? 0 : uy * GT), dx, dy,
                     sStage ? Math.max(1.5, 16 * sStage.rise) : 16, darken, trim, trim, '#8b5a2b', '#a5723a', 2, true);
      }
    };
    if (dg === 1 && (part === null || part === 'body')) doorArt();

    // part 'body' (hit test, input.js): the posts + door WITHOUT the wall
    // stubs, which visually belong to the adjoining run — so a click on a stub
    // doesn't select the gate. Enters both post blocks; stubs are skipped below.
    if (part === 'back' || part === null || part === 'body') {
      // 1. Draw back post (Tower 1 - larger bastion centered at t1sy-7)
      if (paleGate) palePost(t1sx, t1sy, 0);
      else stonePost(1, t1sx, t1sy);

      // 1. Draw connection links for Post 1 (back post centered at t1sy).
      // Skipped for 'body' (hit test), the selection outline, and gate ghosts:
      // the stubs belong to the adjoining run, not the gate (drawsWallStubs).
      if (part !== 'body' && !dg && drawsWallStubs(e)) {
      if (wallLineNS) {
        // N-S Gate: Post 1 is at (e.x, e.y). Perpendicular connection goes East (x+1).
        if (_wlStub(e.x + 1, e.y)) {
          stub(e.x, e.y, 1, 0, t1sx, t1sy, 5);
        }
      } else {
        // E-W Gate: Post 1 is at (e.x, e.y). Perpendicular connection goes South (y+1).
        if (_wlStub(e.x, e.y + 1)) {
          stub(e.x, e.y, 0, 1, t1sx, t1sy, 5);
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
      if (paleGate) palePost(t2sx, t2sy, 1);
      else stonePost(2, t2sx, t2sy);

      // Draw connection links for Post 2 (front post centered at t2sy).
      // Skipped for 'body' (hit test), the selection outline, and gate ghosts
      // (drawsWallStubs) — the stubs belong to the adjoining run, not the gate.
      if (part !== 'body' && !dg && drawsWallStubs(e)) {
      if (wallLineNS) {
        // N-S Gate: Post 2 is the far post at (e.x, e.y+n-1). Parallel goes
        // South (y+n), Perpendicular goes East (x+1, y+n-1).
        if (_wlStub(e.x, e.y + n)) {
          stub(e.x, e.y + n - 1, 0, 1, t2sx, t2sy, 8);
        }
        if (_wlStub(e.x + 1, e.y + n - 1)) {
          stub(e.x, e.y + n - 1, 1, 0, t2sx, t2sy, 8);
        }
      } else {
        // E-W Gate: Post 2 is the far post at (e.x+n-1, e.y). Parallel goes
        // East (x+n, y), Perpendicular goes South (x+n-1, y+1).
        if (_wlStub(e.x + n, e.y)) {
          stub(e.x + n - 1, e.y, 1, 0, t2sx, t2sy, 8);
        }
        if (_wlStub(e.x + n - 1, e.y + 1)) {
          stub(e.x + n - 1, e.y, 0, 1, t2sx, t2sy, 8);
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
    // (a flat field: baked — drawBaked — keyed by the sheaves it has standing (field's thresholds), exhaustion and fog)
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
    const crop=farmCropShown(e), stand=Math.ceil(crop*FARM_CROP_ROWS.length*FARM_CROP_COLS-0.5)+(crop<0.6?'s':'');
    if(window._ghostDraw||window._maskDraw) field(sx,sy);
    else { drawBaked(e, stand+'|'+(e.exhausted?1:0)+'|'+(darken?1:0)+(typeof groundShowsField!=='function'||groundShowsField(e)?'':'|own')+(e.complete?'':'|s'+Math.floor(crop*FARM_CROP_ROWS.length*FARM_CROP_COLS*5)), sx, sy, -bw-6, -18, 2*bw+12, 2*bhh+24, (x,y)=>{ const L=[]; field(x,y,L); _farmWheat.set(e,L); });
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
    else if(isTowerBtype(e.btype)) flagY=sy-towerFloor(e)-24;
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
