// The Sea Dragon in 2D (viewer-only: the sim knows its head alone — where it is, where it faces, its jet: js/wildlife.js).
// Its body is a chain its head pulls through the sea (chain: simulated, not posed), low in the water and up through
// humps that stay where they are in the sea; asleep, a coil. Built in the sea dragon's own units (SEADRAGON_SIZE tiles
// each), x and y along the map and h up, about the sim's head; painted far to near, cut at the waterline.
const SEADRAGON_SIZE = 0.7, seadragon2D = new Map();
// Rings spreading on the sea where its water lands (the 2D map: painted on the sea, under every boat — drawSeaRings).
// Sim ticks to a second of the art's clock (artNow: the game's own speed, 2x) — its attacks' timings are read in these.
const ATPS = TPS * ART_SPEED;
const seaRings = [];
function drawSeaRings(){ if (!seaRings.length) return; const now = artNow(); X.save(); X.lineWidth = 1.4;
  for (let i = seaRings.length - 1; i >= 0; i--) { const o = seaRings[i], age = (now - o.t) / 1000; if (age > 1.1 || age < 0) { seaRings.splice(i, 1); continue; }
    const q = mapToScreen(o.x, o.y), r = (0.3 + 1.7 * age) * HALF_TW * (o.k || 1); X.beginPath(); X.ellipse(q.sx, q.sy + HALF_TH, r, r / 2, 0, 0, Math.PI * 2); X.strokeStyle = `rgba(255,255,255,${(0.7 * (1 - age / 1.1)).toFixed(2)})`; X.stroke(); }
  X.restore(); }
// A boat under its jet rocks (viewer-only): its heel now, sprung back upright — set going where the water lands (pose).
const seadragonRock = new Map();
function boatRock(e){ const r = seadragonRock.get(e.id); if (!r) return 0;
  const now = artNow(), dt = Math.min(0.1, Math.max(0, now - r.last) / 1000), n = Math.max(1, Math.ceil(dt * 120)), h = dt / n; r.last = now;
  for (let q = 0; q < n; q++) { r.hv += (-60 * r.heel - 3 * r.hv) * h; r.heel = Math.max(-0.42, Math.min(0.42, r.heel + r.hv * h)); }
  if (Math.abs(r.heel) < 0.004 && Math.abs(r.hv) < 0.03) seadragonRock.delete(e.id);
  return r.heel; }
const SEADRAGON = (() => {
const S = SEADRAGON_SIZE;
const TAU = Math.PI * 2, RR = 32 * Math.SQRT2, OUT = 3.2, KH = 32 * Math.SQRT2 * Math.sqrt(3) / 2;
const pj = p => [(p[0] - p[1]) * 32, (p[0] + p[1]) * 16 - p[2] * KH], dep = p => p[0] + p[1] + p[2] * 0.8165;
const C30 = Math.cos(Math.PI / 6), VIEW = [C30 / Math.SQRT2, C30 / Math.SQRT2, 0.5];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1), mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]), norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a, b, t) => a + (b - a) * t, mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const sm = u => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
const COL = { body: '#2f9e78', shadeC: '#1f7758', lit: '#4dba8e', dark: '#1f775c', belly: '#ecdfa4', fin: '#d9442f', finDark: '#a82f23', bone: '#f1e7c9', eye: '#ffd23a', whisk: '#e9b84c', ink: '#0b1510' };
let parts, under, shade, foam;
const polyP = pts => { let a2 = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a2 += p[0] * q[1] - q[0] * p[1]; }
  const o = a2 < 0 ? pts.slice().reverse() : pts; X.moveTo(o[0][0], o[0][1]); for (let i = 1; i < o.length; i++) X.lineTo(o[i][0], o[i][1]); X.closePath(); };
// a polygon cut at the waterline (h ≥ 0 kept): its part above, and the cut's two ends
function clip(pts){ const out = [], cut = [];
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length], ia = a[2] >= 0, ib = b[2] >= 0;
    if (ia) out.push(a); if (ia !== ib) { const m = mix3(a, b, a[2] / (a[2] - b[2])); m[2] = 0; out.push(m); cut.push(m); } }
  return { pts: out, cut }; }
// a flat outlined shape (a fin, a spike), cut at the waterline
// (cull 'skip': a lining, one-faced — from behind it is not there; its face the way its points wind, first to second to last)
function flat(col, pts, bias = 0, cull = false, at = null){ if (cull === 'skip' && dot(cross(sub(pts[1], pts[0]), sub(pts[pts.length - 1], pts[0])), VIEW) <= 0) return;
  const c = clip(pts); if (c.pts.length < 3) return; shape(col, c.pts.map(pj), at == null ? pts.reduce((a, p) => a + dep(p), 0) / pts.length + bias : at, cull); }
function shape(col, s, d, cull){ let a2 = 0; for (let i = 0; i < s.length; i++) { const p = s[i], q = s[(i + 1) % s.length]; a2 += p[0] * q[1] - q[0] * p[1]; } if (cull) { let per = 0; for (let i = 0; i < s.length; i++) { const p = s[i], q = s[(i + 1) % s.length]; per += Math.hypot(p[0] - q[0], p[1] - q[1]); } if (Math.abs(a2) < 0.05 * per * per) { if (cull === 'skip') return;   // (a lining, not a fin: seen edge-on it is not there — a line of it read as a stray stroke)
    // (seen edge-on a fin is still there: a blade with its own thickness, not a sliver and not nothing)
    parts.push({ d, draw(){ X.lineJoin = X.lineCap = 'round'; X.beginPath(); polyP(s); X.closePath(); X.strokeStyle = COL.ink; X.lineWidth = 3 + OUT; X.stroke(); X.strokeStyle = col; X.lineWidth = 3; X.stroke(); X.fillStyle = col; X.fill(); } }); return; } }
  parts.push({ d, draw(){ X.beginPath(); polyP(s); X.lineJoin = 'round'; X.strokeStyle = COL.ink; X.lineWidth = OUT; X.stroke(); X.fillStyle = col; X.fill(); } }); }
const hull2 = pts => { pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const q of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let n = pts.length - 1; n >= 0; n--) { const q = pts[n]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); } return lo.slice(0, -1).concat(up.slice(0, -1)); };
// a spike with some thickness (a blade and a cross-piece at its foot): it has a shape from every side, end-on too
function spike(col, a, b, apex, z, w, bias){ const m = mix3(a, b, 0.5); 
  const pts = clip([a, apex, b]).pts.concat(clip([add(m, z, w), apex, add(m, z, -w)]).pts); if (pts.length < 3) return;
  const h = hull2(pts.map(pj)); if (h.length > 2) shape(col, h, (dep(a) + dep(b) + dep(apex)) / 3 + bias, false); }
// a round cord (antler, whisker): a stroked line through points
function cord(col, pts, w0, w1, bias = 0, lv = 0){ 
  // (only what stands out of the water is drawn: cut where it goes under, each stretch above it a cord of its own)
  const runs = []; let run = null, wAt = i => mix(w0, w1, i / (pts.length - 1)); const cut = (a, b) => mix3(a, b, (a[2] - lv) / (a[2] - b[2]));
  pts.forEach((q, i) => { const up = q[2] >= lv, pu = i && pts[i - 1][2] >= lv; if (i && up !== pu) { const c = cut(pts[i - 1], q), wc = mix(wAt(i - 1), wAt(i), (pts[i - 1][2] - lv) / (pts[i - 1][2] - q[2])); if (up) run = { p: [c], w: [wc] }; else { run.p.push(c); run.w.push(wc); runs.push(run); run = null; } }
    if (up) { if (!run) run = { p: [], w: [] }; run.p.push(q); run.w.push(wAt(i)); } }); if (run) runs.push(run);
  for (const r of runs) if (r.p.length > 1) cordUp(col, r.p, r.w, bias); }
function cordUp(col, pts, wd, bias){
  const s = pts.map(pj), n = s.length - 1, seg = (i, c, e) => { if (i < 0 || i >= n) return; X.beginPath(); X.moveTo(s[i][0], s[i][1]); X.lineTo(s[i + 1][0], s[i + 1][1]); X.strokeStyle = c; X.lineWidth = (wd[i] + wd[i + 1]) / 2 + e; X.stroke(); };
  for (let i = 0; i < n; i++) parts.push({ d: (dep(pts[i]) + dep(pts[i + 1])) / 2 + bias, draw(){ X.lineCap = 'round'; seg(i, COL.ink, OUT); seg(i - 1, col, 0); seg(i + 1, col, 0); seg(i, col, 0); } }); }
// A skin: one surface round a line of stations { c, n (up), z (across), ry, rz, arc (how far round its pale underside
// reaches) }. Its facets that face the view are painted in four tones; its outline is the edges where it turns away.
const LIGHT = norm([-0.42, 0.42, 0.8]), wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
// the part of a station's near side whose slope to the light is under (g -1) or over (g 1) t: m + 1 points across it
function band(q, g, t, m = 4){ const A = v => [dot(q.n, v) / q.ry, dot(q.z, v) / q.rz], [a, b] = A(VIEW), [c, d] = A(LIGHT), psi = Math.atan2(b, a), M = Math.hypot(c, d) * Math.min(q.ry, q.rz) || 1e-6;
  const mid = wrapA(Math.atan2(d, c) + (g < 0 ? Math.PI : 0) - psi), w = Math.acos(Math.max(-1, Math.min(1, g * t / M))), lim = x => Math.max(-Math.PI / 2, Math.min(Math.PI / 2, x)), lo = lim(mid - w), hi = lim(mid + w);
  return Array.from({ length: m + 1 }, (_, i) => { const th = psi + lo + (hi - lo) * i / m; return add(add(q.c, q.n, Math.cos(th) * q.ry), q.z, Math.sin(th) * q.rz); }); }
function skin(st, bias = 0, at = null){ const R = 12;
  const bands = [[COL.shadeC, st.map(q => band(q, -1, 0.3))], [COL.lit, st.map(q => band(q, 1, 0.8))]];
  const rings = st.map(q => Array.from({ length: R }, (_, k) => { const a = k / R * TAU; return add(add(q.c, q.n, Math.cos(a) * q.ry), q.z, Math.sin(a) * q.rz); }));
  // the outline: where each station's round section turns away from the view — its true edge, not a facet's, so the
  // line runs unbroken from station to station (a facet's edge steps sideways between stretches, and shows as ticks)
  const SIL = st.map(q => { const a = Math.atan2(-q.rz * dot(q.n, VIEW), q.ry * dot(q.z, VIEW)); return [1, -1].map(g => add(add(q.c, q.n, g * Math.cos(a) * q.ry), q.z, g * Math.sin(a) * q.rz)); });
  for (let i = 0; i < st.length - 1; i++) { const A = st[i], B = st[i + 1], rA = rings[i], rB = rings[i + 1], cz = (A.c[2] + B.c[2]) / 2, r = (A.ry + B.ry) / 2;
    if (cz - r < 0 && cz > -2) (cz > -0.75 ? under[0] : under[1]).push(...rA.map((p, k) => [rA[k], rA[(k + 1) % R], rB[(k + 1) % R], rB[k]].map(pj)));
    if (cz - r > 0.08) shade.push([pj([(A.c[0] + B.c[0]) / 2 + cz * 0.3, (A.c[1] + B.c[1]) / 2, 0]), (A.rz + B.rz) / 2 * RR]);
    if (cz + r <= 0) continue;
    const fill = [[COL.body, []], [COL.lit, []], [COL.dark, []], [COL.belly, []]], edges = [], cuts = [], vis = [], arc = Math.min(A.arc, B.arc);
    for (let k = 0; k < R; k++) { const a = (k + 0.5) / R * TAU, co = Math.cos(a), si = Math.sin(a), o = norm(add(mul(add(A.n, B.n), co), add(A.z, B.z), si));
      vis[k] = dot(o, VIEW) > 0; if (!vis[k]) continue;
      const c = clip([rA[k], rA[(k + 1) % R], rB[(k + 1) % R], rB[k]]); if (c.pts.length < 3) continue; if (c.cut.length === 2) cuts.push(c.cut.map(pj));
      fill[arc > 0 && -co > Math.cos(arc) ? 3 : o[2] < -0.35 ? 2 : 0][1].push(c.pts.map(pj)); }
    { const own = fill.splice(1, 2); for (const [col, bs] of bands) { const l = []; for (let k = 0; k < 4; k++) { const c = clip([bs[i][k], bs[i][k + 1], bs[i + 1][k + 1], bs[i + 1][k]]); if (c.pts.length > 2) l.push(c.pts.map(pj)); } fill.splice(fill.length - 1, 0, [col, l]); } fill.splice(1, 0, own[1]); }
    for (const g of [0, 1]) { let a = SIL[i][g], b = SIL[i + 1][g]; if (a[2] < 0 && b[2] < 0) continue;
      if (a[2] < 0) a = mix3(a, b, a[2] / (a[2] - b[2])); else if (b[2] < 0) b = mix3(b, a, b[2] / (b[2] - a[2])); edges.push([pj(a), pj(b)]); }
    parts.push({ d: at == null ? (dep(A.c) + dep(B.c)) / 2 + bias : at + 0.001 * (dep(A.c) + dep(B.c)), draw(){
      // (square ends: a rounded one reaches past the station onto the stretch painted before this one, and shows there as a tick)
      X.lineCap = 'butt'; X.beginPath(); for (const [a, b] of edges) { X.moveTo(a[0], a[1]); X.lineTo(b[0], b[1]); } X.strokeStyle = COL.ink; X.lineWidth = OUT; X.stroke();

      X.lineWidth = 0.9; for (const [col, Lq] of fill) if (Lq.length) { X.beginPath(); for (const q of Lq) polyP(q); X.fillStyle = X.strokeStyle = col; X.fill(); X.stroke(); }
      if (cuts.length) { X.lineCap = 'round'; X.beginPath(); for (const [a, b] of cuts) { X.moveTo(a[0], a[1]); X.lineTo(b[0], b[1]); } X.strokeStyle = 'rgba(255,255,255,.9)'; X.lineWidth = 2.6; X.stroke(); } } });
    if (cuts.length) for (const [a, b] of cuts) foam.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); } }


// ---- its shape ----
const LEN = 14.9, NS = 50, R0 = 0.42, radius = s => R0 * (0.1 + 0.9 * Math.pow(Math.min(1, s / 0.4), 0.7)) * (s > 0.86 ? 1 - 0.16 * (s - 0.86) / 0.14 : 1);
// The coil it sleeps in, head first: [x, y, h] about the head, the head looking along +x. It lies IN the sea — stretches
// of it under, arcs of its back out, the head resting on the surface just outside its own ring; the tail's tip under.
const COIL = (() => { const THM = 8.9, at = u => { const th = THM * (1 - u), up = 1 - sm((2.3 * th - 0.0775 * th * th) / 2.6), r = 2.3 - 0.155 * th + 0.45 * up, a = -th;
    return [Math.cos(a) * r, Math.sin(a) * r, mix(-0.24 + 0.34 * Math.sin(1.7 * th + 0.6), 0.19, up) - 0.6 * (1 - sm(u / 0.12))]; };
  const raw = Array.from({ length: 241 }, (_, i) => at(1 - i / 240)), e = raw[0], d = sub(raw[0], raw[2]), ang = Math.atan2(d[1], d[0]), c = Math.cos(-ang), s = Math.sin(-ang);
  const P = raw.map(q => { const x = q[0] - e[0], y = q[1] - e[1]; return [x * c - y * s, x * s + y * c, q[2]]; }), cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  // (evenly along its length: NS points, the head's first)
  return Array.from({ length: NS }, (_, k) => { const want = cum[cum.length - 1] * k / (NS - 1); let i = 1; while (i < P.length - 1 && cum[i] < want) i++; return mix3(P[i - 1], P[i], (want - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1)); }); })();
// the coil about a head at (0, 0) facing `ang`
const coilAt = ang => { const c = Math.cos(ang), s = Math.sin(ang); return COIL.map(q => [q[0] * c - q[1] * s, q[0] * s + q[1] * c, q[2]]); };

// ---- the 2D painters of its inner lines (the skin's outline can't give them), its eyes and its jet ----
// (a nostril only: the mouth is the pale jaw under the lip — a line along the lip as well read as a stray stroke)
function lip2D(lip, no, nb){ const nq = pj(no), nr = pj(nb);
  parts.push({ d: dep(lip[1]) + 0.7, draw(){ X.lineCap = 'round'; X.strokeStyle = COL.ink; X.beginPath(); X.moveTo(nq[0], nq[1]); X.lineTo(nr[0], nr[1]); X.lineWidth = 1.6; X.stroke(); } }); }
// (drawn when that side of the skull faces the view, foreshortened as it turns)
function eye2D(ec, ne, ax, ay, sd, blink){ if (dot(ne, VIEW) <= 0.08) return;
  const ring = (ra, rb) => Array.from({ length: 14 }, (_, k) => pj(add(add(ec, ax, Math.cos(k / 14 * TAU) * ra), ay, Math.sin(k / 14 * TAU) * rb))), lid = ring(0.1, 0.075), pup = ring(0.028, 0.062), brow = [pj(add(add(ec, ax, -0.13), ay, -sd * 0.07)), pj(add(add(ec, ax, 0.02), ay, -sd * 0.1)), pj(add(add(ec, ax, 0.14), ay, -sd * 0.035))];
  parts.push({ d: dep(ec) + 0.7, draw(){ X.lineJoin = X.lineCap = 'round'; X.strokeStyle = COL.ink;
    if (blink) { X.beginPath(); X.moveTo(lid[7][0], lid[7][1]); X.lineTo(lid[0][0], lid[0][1]); X.lineWidth = 1.5; X.stroke(); }
    else { X.beginPath(); polyP(lid); X.fillStyle = COL.eye; X.lineWidth = 1.1; X.fill(); X.stroke(); X.beginPath(); polyP(pup); X.fillStyle = COL.ink; X.fill();
      X.beginPath(); X.moveTo(brow[0][0], brow[0][1]); X.lineTo(brow[1][0], brow[1][1]); X.lineTo(brow[2][0], brow[2][1]); X.lineWidth = 1.6; X.stroke(); } } }); }
// The middle of its open mouth, x along its head: how far under the head's line (between its lip and its lower jaw, hinged
// at 0.32 — the wider it gapes the lower).
const gapeY = (x, jaw) => (-0.16 - 0.2 - Math.max(0, x - 0.32) * Math.tan(Math.min(1.2, jaw))) / 2;
function jet2D(q3, T, at, cut){ const pts = q3.slice(cut).map(pj), n = pts.length - 1, wd = i => 6 + 9 * Math.min(1, i / 9), ph = Math.floor(T * 14);
  parts.push({ d: at, draw(){ X.lineCap = X.lineJoin = 'round';
    for (const [col, w, dash] of [['rgba(24,74,130,.9)', 3, 0], ['#bfe6ff', 0, 0], ['#ffffff', -4.5, 1]]) for (let i = 0; i < n; i++) { const k = wd(i) + w; if (k <= 0 || (dash && (i - ph) % 6 > 2)) continue;
      X.beginPath(); X.moveTo(pts[i][0], pts[i][1]); X.lineTo(pts[i + 1][0], pts[i + 1][1]); X.strokeStyle = col; X.lineWidth = k; X.stroke(); } } }); }
const B2D = { skin, flat, spike, cord, lip: lip2D, eye: eye2D, jet: jet2D };
// The sea thrown up at (x, y): n drops of the game's own particles (over everything, in both views), `pow` how hard.
function splash(x, y, n, pow){ if (window.__headlessSim || typeof particles === 'undefined' || particles.length > 900) return;
  for (let i = 0; i < n; i++) { const an = Math.random() * TAU, sp = (0.01 + Math.random() * 0.035) * pow, life = 26 + Math.floor(Math.random() * 16);
    particles.push({ x: x + (Math.random() - 0.5) * 0.5, y: y + (Math.random() - 0.5) * 0.5, z: 0.05, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp, vz: (0.045 + Math.random() * 0.06) * pow, gravity: 0.005, drag: 0.97,
      life, maxLife: life, color: Math.random() < 0.6 ? '#ffffff' : '#cfeaff', type: 'dust', size: 2 + Math.random() * 2.4 }); } }

// ---- its body: a chain its head pulls ----
// NS points a fixed length apart (a.p; a.q where each was a step ago), in the sea dragon's units on the map (x, y) and up
// (z). Nothing of it is posed: the head is drawn after the sim's head by a sprung pull, each point behind by the one
// ahead. The sea holds a point to its own line (it slides along itself, never sideways) and at its rest height; out of
// the sea it has weight, and the body its stiffness — a neck held up by the head hangs from it in an arch. Through a
// leap the whole of it holds its line (fly), sea or air: the arc stands over the water while the length of it runs through.
const SEG = LEN / (NS - 1), GRAV = 12, HOLD = 300, WZ = 10, ALOFT = 3.4;
function chain(a, dt, A, O, om, ze, fly, zs, hf){
  const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n, p = a.p, q = a.q, Av = a.Av, H = a.H, Hv = a.Hv, nk = norm([hf[0], hf[1], 0.35 * hf[2]]), vs = Math.hypot(Av[0], Av[1]), vs3 = Math.hypot(Av[0], Av[1], Av[2]), im = [0];
  // (a.hs: the step its points' last moves were made over — a frame's steps are not all one length)
  for (let s = 0; s < n; s++) { const back = dt - (s + 1) * h, hq = a.hs || h; a.hs = h;
    // (its neck's length is its body's: as its head draws off from where its neck leaves the sea its length runs up after
    // it, and as it comes back runs down again along its own line — given no way back, it knotted under the water)
    let feed = 0; if (fly < 1 && H[2] > 0.5) { let b = 1; while (b < NS - 1 && p[b][2] > 0.15) b++; const dx = H[0] - p[b][0], dy = H[1] - p[b][1], dz = H[2] - p[b][2], l = Math.hypot(dx, dy, dz) || 1;
      feed = Math.max(-8, Math.min(8, ((Hv[0] - Av[0]) * dx + (Hv[1] - Av[1]) * dy + (Hv[2] - Av[2]) * dz) / l)) * sm((H[2] - 0.5) / 0.8) * (1 - fly); }
    // the head: pulled to where it would be (the sim's head, gone on at its pace, and how it carries itself there)
    for (let c = 0; c < 3; c++) Hv[c] += (om * om * (A[c] - Av[c] * back + O[c] - H[c]) + 2 * ze * om * (Av[c] - Hv[c])) * h;
    for (let c = 0; c < 3; c++) H[c] += Hv[c] * h;
    q[0] = p[0]; p[0] = H.slice();
    for (let i = 1; i < NS; i++) { const P = p[i], Q = q[i], F = p[i - 1], B = p[Math.min(NS - 1, i + 1)];
      let tx = F[0] - B[0], ty = F[1] - B[1], tz = F[2] - B[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      let vx = (P[0] - Q[0]) / hq, vy = (P[1] - Q[1]) / hq, vz = (P[2] - Q[2]) / hq; const w = 1 - sm((P[2] - 0.15) / 0.6);
      // (up and down: in the sea it keeps its rest height; out of it, it falls)
      vz += (1 - fly) * (w * (WZ * WZ * (zs(i) - P[2]) - 2 * WZ * vz) - (1 - w) * GRAV) * h;
      // (across its own line: held by the sea — in a leap, every way and by itself)
      { const hl = Math.hypot(tx, ty); if (hl > 1e-3) { const nx = -ty / hl, ny = tx / hl, vl = vx * nx + vy * ny, k = 1 - Math.exp(-mix(1.2, HOLD, w) * h); vx -= nx * vl * k; vy -= ny * vl * k; } }
      if (fly > 0) { const vt = vx * tx + vy * ty + vz * tz, k = 1 - Math.exp(-HOLD * fly * h); vx -= (vx - tx * vt) * k; vy -= (vy - ty * vt) * k; vz -= (vz - tz * vt) * k; }
      // (along its line it swims: in the sea at the pace of the sim's head, in a leap at its arc's — each part of it goes
      // by itself, none is towed; so a pull on it draws its neck out, and does not reel its length in through the water)
      { const vt = vx * tx + vy * ty + vz * tz - mix(w * (vs + feed), vs3, fly), k = 1 - Math.exp(-mix(mix(0.3, 15, w), 20, fly) * h); vx -= tx * vt * k; vy -= ty * vt * k; vz -= tz * vt * k; }
      { const k = Math.exp(-1.5 * (1 - w) * (1 - fly) * h); vx *= k; vy *= k; vz *= k; }
      q[i] = P; p[i] = [P[0] + vx * h, P[1] + vy * h, P[2] + vz * h]; im[i] = mix(1, 0.2, w); }
    // (what is in the sea is heavy to move, what is out of it light: its neck gives before its length does)
    for (let it = 0; it < 8; it++) {
      // (the neck leaves the skull behind it — nearer level than the skull looks: it nods on its neck)
      for (const [i, k] of NECK) for (let c = 0; c < 3; c++) p[i][c] += (p[0][c] - nk[c] * SEG * i - p[i][c]) * k;
      for (let i = 1; i < NS; i++) { const F = p[i - 1], B = p[i], dx = B[0] - F[0], dy = B[1] - F[1], dz = B[2] - F[2], l = Math.hypot(dx, dy, dz) || 1e-9, e = (l - SEG) / l, wf = im[i - 1] / (im[i - 1] + im[i]), wb = 1 - wf;
        F[0] += dx * e * wf; F[1] += dy * e * wf; F[2] += dz * e * wf; B[0] -= dx * e * wb; B[1] -= dy * e * wb; B[2] -= dz * e * wb; }
      // (its stiffness: each point drawn toward the middle of its neighbours — in the sea, sideways only: up and down it
      // lies as the sea has it, in its humps; with none sideways it folded on itself in corners, each a jerk as it ran out)
      for (let i = 1; i < NS - 1; i++) { const F = p[i - 1], M = p[i], B = p[i + 1]; const wet = 1 - sm((M[2] - 0.15) / 0.6), kh = STIFF * mix(1, WSTIFF, wet) / 6, kz = STIFF * mix(1, 0.06, wet) / 6; for (let c = 0; c < 3; c++) { const d = (F[c] + B[c] - 2 * M[c]) * (c < 2 ? kh : kz); if (i > 1) F[c] -= d; M[c] += 2 * d; B[c] -= d; } }
      // (and its spine: it bends so far in a length and no further — led round a corner it takes it wide, it does not fold)
      for (let i = 1; i < NS - 1; i++) { const F = p[i - 1], B = p[i + 1], dx = B[0] - F[0], dy = B[1] - F[1], dz = B[2] - F[2], l = Math.hypot(dx, dy, dz) || 1e-9; if (l >= BEND) continue;
        const e = (BEND - l) / l * 0.5, wf = i > 1 ? im[i - 1] / (im[i - 1] + im[i + 1]) : 0, wb = 1 - wf; F[0] -= dx * e * wf; F[1] -= dy * e * wf; F[2] -= dz * e * wf; B[0] += dx * e * wb; B[1] += dy * e * wb; B[2] += dz * e * wb; } } } }
const NECK = [[1, 0.8], [2, 0.5], [3, 0.25], [4, 0.1]], STIFF = 0.15, WSTIFF = 0.7, YAW = 1.5;
// (the least two points next but one lie apart: its sharpest bend, 30° from one stretch of it to the next)
const BEND = 2 * SEG * Math.cos(Math.PI / 12);
// Its body laid afresh about a head at (ex, ey): asleep in its coil; awake, straight out behind it.
function lay(a, e, ex, ey){ const X0 = ex / S, Y0 = ey / S, f = e.faceAng || 0, C = coilAt(f), c = Math.cos(f), s = Math.sin(f);
  a.p = Array.from({ length: NS }, (_, k) => e.awake ? [X0 - c * k * SEG, Y0 - s * k * SEG, k < 2 ? 0.25 : -0.3] : [X0 + C[k][0], Y0 + C[k][1], C[k][2]]);
  a.q = a.p.map(p => p.slice()); a.H = a.p[0].slice(); a.Hv = [0, 0, 0]; a.A = [X0, Y0, 0]; a.Av = [0, 0, 0]; a.D = LEN; a.px = ex; a.py = ey; a.whisk = null; a.fly = 0; a.om = 7; a.hs = 0; }
// How far round from the way it swims (a.bh: the sim's heading — its own length, led by its neck, is no steady mark) its
// head may be turned toward `v` (level): to either side as far as its neck lets it (YAW) and no further; what is behind
// it, it looks at over the shoulder it is already turned to.
function reach(a, v){ let r = Math.atan2(v[1], v[0]) - a.bh; r -= TAU * Math.round(r / TAU);
  return Math.abs(r) <= YAW ? r : (Math.abs(a.twr) > 0.3 ? Math.sign(a.twr) : Math.sign(r) || 1) * YAW; }
// (a lab steps its stand-in back along its way, unseen: its body with it)
function shift(a, dx, dy){ for (const L of [a.p, a.q, [a.H, a.A]]) for (const p of L) { p[0] += dx / S; p[1] += dy / S; } a.px += dx; a.py += dy; }
// Its pose now (both views: the 2D map, and the 3D model of js/pov3d.js): the animation state of sea dragon `e`, advanced to
// this frame — a.st the body's sections head first, a.HF the head's frame, a.o its small motions. (ex, ey): where the view
// draws its head now (the 3D view glides it between ticks itself); now: the art's clock (a lab's own, where no sim runs).
// What it does is the sim's; how it moves is its own: the sim's state only sets where its head would be (O, about the
// sim's head A) and where it would look (gaze) — its head goes there by a spring, its body after its head (chain).
function pose(e, ex = e.x, ey = e.y, now = artNow()){
  let a = seadragon2D.get(e.id);
  if (!a) { seadragon2D.set(e.id, a = { last: 0, tw: 0, rear: 0, coil: e.awake ? 0 : 1, v: 0, hd: null, rdy: 0 }); lay(a, e, ex, ey); }
  if (window._maskDraw && a.st) return a;                                                // (the outline pass: the pose just drawn)
  // (above the game's own speed the art's clock runs fast, and its leap and jet do not — seadragonStep, js/wildlife.js:
  // its motion goes by their pace, on a clock of its own)
  const pace = typeof GAME_SPEED !== 'undefined' ? Math.max(1, GAME_SPEED / ART_SPEED) : 1;
  const dt = (a.last ? Math.min(0.1, Math.max(0, now - a.last) / 1000) : 1 / 60) / pace, T = a.T = (a.T === undefined ? now / 1000 : a.T + dt); a.last = now;
  if (dt <= 0 && a.st) { a.dt = 0; return a; }                                                         // (no time gone by — the game paused: the pose it has; a step of no length divides by it)
  let mx = ex - a.px, my = ey - a.py, moved = Math.hypot(mx, my);
  if (moved > 3) { lay(a, e, ex, ey); a.rt = null; a.tws = 0; a.oh = a.twr = undefined; mx = my = moved = 0; }                             // (carried off: a load, a rewind far back)
  a.px = ex; a.py = ey; a.D += moved / S;
  if (a.whisk && moved > 0) for (const w of a.whisk) if (w) for (const q of w) { q[0] -= mx / S; q[1] -= my / S; }
  a.v += ((dt > 0 ? moved / S / dt : 0) - a.v) * Math.min(1, dt * 4); const sf0 = Math.min(1, a.v / 2.5); a.tw += sf0 * dt;
  // (its winding comes on and dies away over a second)
  a.sf = (a.sf || 0) + (sf0 - (a.sf || 0)) * Math.min(1, dt * 1.6); const sf = a.sf;
  // ---- what the sim has it doing ----
  // Its leap: an arc from the sea to the sea, by where along it the sim's head is drawn now.
  const leaping = e.leap > 0, lx = leaping ? e.leapX - e.leapX0 : 0, ly = leaping ? e.leapY - e.leapY0 : 0, ll = Math.hypot(lx, ly) || 1;
  const lu = leaping ? Math.max(0, Math.min(1, ((ex - e.leapX0) * lx + (ey - e.leapY0) * ly) / (ll * ll))) : 0, air = leaping && lu > 0;
  if (leaping) { a.lv = ll / S / ((SEADRAGON_LEAP - SEADRAGON_CROUCH) / ATPS) / (1 - SEADRAGON_LEAP_RUNUP / 2); a.ld = [lx / ll, ly / ll]; }
  // (the sim counts its jet and its leap in ticks: the art runs on between them — in steps, all that goes by them juddered)
  const smooth = (k, on, r) => a[k] = !on ? -1 : a[k] >= 0 ? Math.max(r, Math.min(r + 1 / ATPS, a[k] + dt)) : r;
  const jetting = e.jet > 0, run = smooth('jr', jetting, (SEADRAGON_JET - e.jet) / ATPS), firing = jetting && SEADRAGON_JET - e.jet >= SEADRAGON_WIND;
  const lr = smooth('lr', leaping, (SEADRAGON_LEAP - e.leap) / ATPS), cr = leaping && !air ? sm(lr * ATPS / SEADRAGON_CROUCH) : 0;
  const tw = SEADRAGON_WIND / ATPS, tj = SEADRAGON_JET / ATPS;
  a.rear += Math.max(-dt / 0.9, Math.min(dt / 0.5, (jetting ? 1 : 0) - a.rear));
  a.air = Math.max(0, Math.min(1, (a.air || 0) + (air ? dt / 0.15 : -dt / 0.5)));
  a.post = jetting ? 0 : Math.min(9, (a.post ?? 9) + dt); a.dive = leaping ? 9 : Math.min(9, (a.dive ?? 9) + dt);
  // (out of the sea, and down into it: the water thrown up, the boats round it rocked; its length takes a while to follow it through)
  if (air && !a.wasAir) { splash(ex, ey, 30, 1.7); if (seaRings.length < 40) seaRings.push({ x: ex, y: ey, t: now, k: 1.6 }); }
  if (a.wasLeap && !leaping) { a.dive = 0; a.flyT = 3;
    splash(ex, ey, 46, 2.1); if (seaRings.length < 40) seaRings.push({ x: ex, y: ey, t: now, k: 2.2 });
    for (const b of entities) if (b.type === 'unit' && isNavalUnit(b) && Math.hypot(b.x - ex, b.y - ey) < 4) { const r = seadragonRock.get(b.id) || seadragonRock.set(b.id, { heel: 0, hv: 0, last: now }).get(b.id); r.hv += (b.x - b.y > ex - ey ? 1 : -1) * 3.2; } }
  // (it holds its line till the length of it has come down over the arc into the sea)
  a.flyT = !leaping && !a.p.some((p, k) => k > 17 && p[2] > 0.5) ? 0 : Math.max(0, (a.flyT || 0) - dt);
  // Aloft (ridden, or bound home after: dragonAloft, js/wildlife.js): it rises out of the sea to ALOFT and flies — its
  // length after its head along the way its head went, as in a leap, and winding as it goes.
  const aloft = typeof dragonAloft === 'function' && dragonAloft(e); a.alo = Math.max(0, Math.min(1, (a.alo || 0) + (aloft ? dt / 1.8 : -dt / 1.4))); const alo = sm(a.alo);
  const flying = air || a.flyT > 0 || aloft;
  a.fly = Math.max(0, Math.min(1, a.fly + (flying ? dt / 0.1 : -dt / 0.6)));
  a.wasLeap = leaping; a.wasAir = air; a.wet = leaping || a.fly > 0.3 ? 0.6 : Math.max(0, (a.wet || 0) - dt);
  // (the further round it has to wind (a.cd, in turns of its line), the longer it takes over it: its tail is not whipped round)
  if (e.awake) a.cd = 0; a.coil = Math.max(0, Math.min(1, a.coil + (e.awake ? -dt / 0.4 : dt / (3 * Math.max(1, (a.cd || 0) / 6))))); if (a.coil >= 1 && !a.asleep) lay(a, e, ex, ey); a.asleep = a.coil >= 1;
  const sl = sm(a.coil), ro = sm(a.rear), wind = jetting ? sm(run / 0.45) * (1 - sm((run - (tj - 0.5)) / 0.45)) : 0;
  // ---- where its head would be, and where it would look ----
  const A = [ex / S, ey / S, air ? 4 * 0.17 * ll * lu * (1 - lu) / S : ALOFT * alo], H = a.H, heading = [Math.cos(e.faceAng || 0), Math.sin(e.faceAng || 0), 0];
  for (let c = 0; c < 3; c++) { const raw = dt > 0 ? Math.max(-25, Math.min(25, (A[c] - a.A[c]) / dt)) : 0; a.Av[c] += (raw - a.Av[c]) * Math.min(1, dt * 30); } a.A = A;
  const prey = e.awake ? e.__prey || (e.target && typeof entitiesById !== 'undefined' && entitiesById.get(e.target)) || null : null;
  // (its blow coming due, it rises to it)
  a.rdy += ((prey && !jetting && !leaping ? 1 - Math.min(1, (e.atkCooldown || 0) / (1.5 * ATPS)) : 0) - a.rdy) * Math.min(1, dt * 3);
  a.hunt = Math.max(0, Math.min(1, (a.hunt || 0) + (prey && !jetting && !leaping ? dt / 0.6 : -dt / 0.6)));
  // (never quite still: two slow wanderings, no beat to them)
  const n1 = (Math.sin(T * 0.23 + e.id) + Math.sin(T * 0.61 + 2.1) + Math.sin(T * 1.07 + 4.4 * e.id)) / 3, n2 = (Math.sin(T * 0.31 + 1.3) + Math.sin(T * 0.83 + 2.7 * e.id) + Math.sin(T * 1.37 + 0.4)) / 3;
  // (the way it leans out over its prey: toward it as far round as its neck reaches (reach), come round to that in its own
  // time and by the front of it — a.oh, how far round it leans now)
  a.bh = e.faceAng || 0;
  let leant = false; const over = g => { const r = reach(a, g); a.oh = a.oh === undefined ? r : a.oh + Math.max(-2.5 * dt, Math.min(2.5 * dt, r - a.oh)); leant = true; return [Math.cos(a.bh + a.oh), Math.sin(a.bh + a.oh)]; };
  let O, om, ze = 1, gaze, Wn = 6.5;
  if (leaping && !air) {                                                                // gathering itself: head and neck sunk (not drawn back: slack in its neck is a jerk on its length as it goes)
    O = a.cO = [0, 0, 0.25 - 1.2 * cr]; om = 10; gaze = norm([a.ld[0], a.ld[1], 0.35 * cr]); Wn = 12;
  } else if (air) {                                                                     // on its arc, looking along it: up out of where it had gathered
    O = mul(a.cO || [0, 0, 0], 1 - sm(lu / 0.3)); om = 14; gaze = len(a.Av) > 1 ? norm(a.Av) : heading; Wn = 20;
  } else if (jetting) {
    // Its jet: drawn up and back as it fills; thrown forward and down over its prey as it blows, and held there against
    // its own water; let down as the water ends.
    const g = [e.jetX / S - A[0], e.jetY / S - A[1]], gl = Math.hypot(g[0], g[1]) || 1, d = over(g), far = Math.max(0, Math.min(2.6, gl - 1.3));
    let f, z, chin = 0;
    if (run < tw - 0.08) { const u = sm(run / (tw - 0.08)); f = 0.3 * far - 0.8 * u; z = mix(2.4, 3.7, u); om = 6.5; chin = 0.45 * u; }
    else if (run < tj - 0.45) { const hard = run < tw + 0.25; f = far - 0.25 - 0.08 * Math.sin(T * 5.5); z = 3.3 + 0.1 * Math.sin(T * 4.1); om = hard ? 9 : 7; ze = hard ? 0.7 : 1; }
    else { f = 0.4 * far; z = 2.4; om = 3.5; }
    O = [d[0] * f, d[1] * f, z * (1 - 0.6 * alo)]; gaze = norm([e.jetX / S - H[0], e.jetY / S - H[1], 0.2 - H[2] + chin * 3]); a.jd = gaze; Wn = 9;
  } else if (prey) {
    // Hunting: head and neck carried up out of the sea, its eye on its prey as it rounds it — higher as its blow comes due.
    const g = [prey.x / S - H[0], prey.y / S - H[1]], gl = Math.hypot(g[0], g[1]) || 1, k = 0.5 * a.rdy;
    { const d = over(g); O = [d[0] * k, d[1] * k, 0.9 + 1.5 * a.rdy + 0.08 * n1]; } om = mix(1.6, 5, sm(a.post / 2.5)); gaze = norm([g[0], g[1], 0.4 - H[2]]); Wn = mix(2.6, 7, sm(a.post / 2));
  } else {
    // Nothing to hunt: it swims with its head on the water, and now and then lifts it to look about.
    const up = sm((n1 - 0.25) / 0.5) * (1 - sl); O = [0, 0, 0.25 + 0.7 * up]; om = mix(1.6, 7, sm(a.post / 2.5));
    gaze = norm(add(heading, [-heading[1], heading[0], 0.15 * up], 0.7 * n2 * (0.3 + 0.7 * up))); Wn = mix(2.6, 6.5, sm(a.post / 2));
  }
  if (!leant) a.oh = undefined;
  // (come down from its leap: under by its own way on it, and up again)
  if (a.dive < 1.2 && !jetting) { const u = sm(a.dive / 1.2); O = mix3([0, 0, -0.9], O, u); om = mix(3, om, u); if (len(a.Hv) > 1) gaze = norm(mix3(norm(a.Hv), gaze, u)); Wn = mix(20, Wn, u); }
  a.om += (om - a.om) * Math.min(1, dt * (om > a.om ? 30 : 6));
  // (struck: it starts back)
  if (a.hp !== undefined && e.hp < a.hp && e.awake && !(a.flinch > 0.3) && !air) { a.flinch = 1; a.Hv = add(a.Hv, [-heading[0] * 1.6, -heading[1] * 1.6, 1.3]); }
  a.hp = e.hp; a.flinch = Math.max(0, (a.flinch || 0) - dt / 0.5);
  // ---- its body ----
  // (the sea's rest heights: its head on the water, its back in low humps that stay where they are in the sea as it runs through them)
  const zs = i => { const s = i * SEG; return 0.25 + sm(s / 2.2) * (-0.55 + 0.64 * Math.sin(TAU * (a.D - s) / 6.4)); };
  if (a.asleep) { const C = coilAt(e.faceAng || 0); for (let k = 0; k < NS; k++) { a.p[k] = [A[0] + C[k][0], A[1] + C[k][1], C[k][2]]; a.q[k] = a.p[k].slice(); } a.H = a.p[0].slice(); a.Hv = [0, 0, 0]; }
  else chain(a, dt, A, O, a.om, ze, a.fly, zs, a.hd || heading);
  const P = a.p.map(p => [p[0] - A[0], p[1] - A[1], p[2]]);
  // (swimming it winds side to side, by its pace: still, it lies still — each part of it as it is in the sea (a.und), come
  // on and gone off slowly: its winding cut off as a part left the water was a jerk sideways in it)
  if (!a.und) a.und = new Array(NS).fill(0);
  for (let k = 1; k < NS - 1; k++) { const s = k * SEG, tx = P[k - 1][0] - P[k + 1][0], ty = P[k - 1][1] - P[k + 1][1], l = Math.hypot(tx, ty) || 1;
    a.und[k] += ((1 - sm((P[k][2] - 0.15) / 0.6)) * (1 - a.fly) - a.und[k]) * Math.min(1, dt * 2.5);
    // (in the air it winds too, side to side and up and down, slower — and hung still, still does)
    const body = 0.35 + 0.65 * Math.min(1, s / 5), lat = a.und[k] * sf * 0.4 * body * Math.sin(2 * a.tw - 0.9 * s) + alo * 0.3 * body * Math.sin(1.7 * T - 0.55 * s);
    P[k] = [P[k][0] - ty / l * lat, P[k][1] + tx / l * lat, P[k][2] + alo * 0.28 * body * Math.sin(1.3 * T - 0.7 * s + 1)]; }
  // Asleep it is never quite still: a slow swell runs down its back (the arcs of it rise and sink in the sea), its
  // head nods with its breath, the end of its tail sways and now and then flicks.
  // (it comes to its coil by curling: from its head back, each stretch of it turned from the way it lies to the way it
  // lies in its coil — its bends eased, never its places: eased place by place its line crossed itself and kinked, and its
  // top spun round at the kinks)
  if (sl > 0) { const C = coilAt(e.faceAng || 0), flick = Math.pow(Math.max(0, Math.sin(T * 0.37 + e.id)), 24), wrap = x => x - TAU * Math.round(x / TAU);
    const Q = C.map((c, k) => { const s = k * SEG, b = C[Math.min(NS - 1, k + 1)], f = C[Math.max(0, k - 1)], tx = f[0] - b[0], ty = f[1] - b[1], l = Math.hypot(tx, ty) || 1;
      const tail = sm((s - (LEN - 4.5)) / 4.5), lat = tail * (0.22 * Math.sin(T * 0.8 - s * 0.6) + 0.5 * flick * Math.sin(T * 9 - s * 1.4));
      return [c[0] - ty / l * lat, c[1] + tx / l * lat, c[2] + 0.07 * Math.sin(T * 0.9 - s * 0.55) * sm(s / 1.2) + 0.05 * Math.sin(T * 1.3) * (1 - sm(s / 1.6))]; });
    let pb = 0, pc = 0, ab = 0, ac = 0, cd = 0, prev = P[0]; P[0] = mix3(P[0], Q[0], sl);
    for (let k = 1; k < NS; k++) { const bx = P[k][0] - prev[0], by = P[k][1] - prev[1], cx = Q[k][0] - Q[k - 1][0], cy = Q[k][1] - Q[k - 1][1], b = Math.atan2(by, bx), c = Math.atan2(cy, cx);
      // (each way it runs counted on from the stretch before: its coil's turns are whole turns, not the same way again)
      ab = k === 1 ? b : ab + wrap(b - pb); ac = k === 1 ? ab + wrap(c - ab) : ac + wrap(c - pc); pb = b; pc = c; cd = Math.max(cd, Math.abs(ac - ab));
      const an = mix(ab, ac, sl), l = mix(Math.hypot(bx, by), Math.hypot(cx, cy), sl); prev = P[k]; P[k] = [P[k - 1][0] + Math.cos(an) * l, P[k - 1][1] + Math.sin(an) * l, mix(P[k][2], Q[k][2], sl)]; }
    if (!e.awake) a.cd = Math.max(a.cd || 0, cd); }
  // (where its length runs out of the sea and back into it, the water thrown up)
  if (a.wet > 0) for (let k = 1; k < NS; k++) if ((P[k - 1][2] > 0) !== (P[k][2] > 0) && Math.abs(P[k - 1][2] - P[k][2]) > 0.12 && Math.random() < dt * 22) splash(ex + P[k][0] * S, ey + P[k][1] * S, 1, 0.9);
  for (let pass = 0; pass < 2; pass++) { let prev = P[0]; for (let k = 1; k < NS - 1; k++) { const cur = P[k]; P[k] = [0, 1, 2].map(i => (2 * cur[i] + prev[i] + P[k + 1][i]) / 4); prev = cur; } }
  // sections along it: t toward the head, n its top, z across
  // Its top: up, wherever it lies level; and where it stands or dives sheer (up says nothing there), what its skin makes of
  // it between — a neck stood up with its head turned aside over its length is twisted by as much, and that twist is shared
  // out evenly up the neck. Reckoned so: R, a top carried along it from its tail with no twist at all (the tail's own kept
  // from frame to frame, a.rt); each section's turn from that to up, the shorter way round from the level length behind
  // it; and those turns eased along it, weighed by how level each lies. At half a turn the two ways round meet, and its neck
  // flipped over from one to the other at a nod: so its head is held short of that (YAW, in pose), and a neck twisted one
  // way already is reckoned that way on a while past the half turn (a.tws: which way, from the frame before).
  const tans = P.map((c, k) => norm(sub(P[Math.max(0, k - 1)], P[Math.min(NS - 1, k + 1)]))), flatTo = (v, t) => sub(v, mul(t, dot(v, t)));
  const tgt = new Array(NS);
  { const R = new Array(NS), ph = new Array(NS), wt = new Array(NS), lean = a.tws || 0; let pn = null, ref = 0, big = 0;
    for (let k = NS - 1; k >= 0; k--) { const t = tans[k], u = flatTo([0, 0, 1], t), lv = 1 - t[2] * t[2], w = wt[k] = lv * lv; let r = flatTo(pn || a.rt || [0, 0, 1], t); r = R[k] = len(r) > 1e-3 ? norm(r) : pn || [1, 0, 0];
      const th = len(u) > 1e-3 ? Math.atan2(dot(cross(r, u), t), dot(r, u)) : ref; if (!pn) { ref = th; a.rt = r; }
      let d = th - ref - lean; d -= TAU * Math.round(d / TAU); d += lean; if (k < 34 && w * Math.abs(d) > Math.abs(big)) big = w * d; ph[k] = ref + d; ref += w * d; pn = r; }
    a.tws = Math.abs(big) > 0.5 ? Math.sign(big) : 0;
    // (eased: each turn held to its own by its weight, to its neighbours' by 1 — solved along the line in one pass and back)
    const cp = new Array(NS), dp = new Array(NS);
    for (let k = 0; k < NS; k++) { const lo = k > 0 ? 1 : 0, hi = k < NS - 1 ? 1 : 0, b = wt[k] + 1e-3 + lo + hi, m = b - (lo ? cp[k - 1] : 0); cp[k] = hi / m; dp[k] = (wt[k] * ph[k] + (lo ? dp[k - 1] : 0)) / m; }
    for (let k = NS - 1, x = 0; k >= 0; k--) { x = dp[k] + (k < NS - 1 ? cp[k] * x : 0); const c = Math.cos(x), sn = Math.sin(x); tgt[k] = norm(add(mul(R[k], c), cross(tans[k], R[k]), sn)); } }
  const tops = tgt;
  const st = P.map((c, k) => { const t = tans[k], n = tops[k];
    const r = radius(1 - k / (NS - 1)) * (1 + 0.035 * Math.sin(T * 1.3) * sl); return { c, t, n, z: cross(t, n), ry: r * 1.08, rz: r * 0.92, arc: 1.05 }; });
  // ---- its head: turned to where it looks, as far as its neck lets it — heavy, it swings past and settles ----
  let want = sl > 0 ? norm(mix3(gaze, st[0].t, sl)) : gaze;
  // (and its head turned to it the way its neck lets it — round the front of it, never across its own back: reach; a.twr:
  // how far round it is turned now, counted on from frame to frame)
  { const cur = a.hd || want, wrap = x => x - TAU * Math.round(x / TAU);
    if (sl > 0 || Math.hypot(cur[0], cur[1]) < 0.2) a.twr = undefined; else { const rel = wrap(Math.atan2(cur[1], cur[0]) - a.bh); a.twr = a.twr === undefined ? rel : a.twr + wrap(rel - a.twr); if (Math.abs(a.twr) > 4) a.twr = rel; }
    if (a.twr !== undefined && Math.hypot(want[0], want[1]) > 0.2) { const wl = Math.hypot(want[0], want[1]), an = a.bh + a.twr + Math.max(-1.7, Math.min(1.7, reach(a, want) - a.twr)); want = norm([Math.cos(an) * wl, Math.sin(an) * wl, want[2]]); } }
  { const c = dot(want, st[0].t); if (c < 0.2) want = norm(add(want, st[0].t, 0.2 - c)); }
  a.fire = (a.fire || 0) + ((firing ? 1 : 0) - (a.fire || 0)) * Math.min(1, dt * 5);
  if (!a.hd) { a.hd = want; a.hdv = [0, 0, 0]; } else { const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (let q = 0; q < n; q++) { a.hdv = mul(add(a.hdv || [0, 0, 0], sub(want, a.hd), Wn * Wn * h), Math.max(0, 1 - 2 * 0.55 * Wn * h)); a.hd = norm(add(a.hd, a.hdv, h)); } }
  const hf = norm(add(a.hd, [0, 0, 1], a.fire * 0.016 * Math.sin(T * 14))); let hu = sub(st[0].n, mul(hf, dot(st[0].n, hf))); hu = len(hu) < 0.1 ? [0, 0, 1] : norm(hu);
  a.ex = ex; a.ey = ey; a.st = st; a.HF = { c: P[0], f: hf, u: hu, s: cross(hf, hu) }; a.dt = dt; a.firing = firing; a.run = run;
  a.o = { jaw: 0.03 + 0.1 * (1 - sl) + 0.3 * ro + 0.42 * sm(a.air) + 0.35 * a.flinch + (a.hunt || 0) * (0.1 + 0.14 * Math.pow(Math.max(0, Math.sin(T * 1.7 + e.id)), 6)) + 0.05 * Math.sin(T * 1.4) * (1 - sl) * (1 - ro) + 0.05 * sl * Math.max(0, Math.sin(T * 1.3)) + 0.34 * wind,
    blink: (sl > 0.55 && (T * 0.61 + e.id) % 9 > 0.5) || (T + e.id * 0.7) % 4.3 < 0.13 || a.flinch > 0.6 ? 1 : 0, F: sl, flare: 0.7 * wind + 0.3 * a.fire + 0.8 * sm(a.air) + 0.3 * (a.hunt || 0) + 0.6 * a.flinch,
    fin: Math.sin(T * 1.6) * 0.3 * (1 - sl), A: a.air, breath: Math.sin(T * 1.3) * sl, twitch: sl * Math.pow(Math.max(0, Math.sin(T * 0.53 + e.id * 2)), 16) };
  // (each breath out, a little spray at its nose)
  { const br = Math.floor((T * 1.3 - 0.4) / TAU); if (sl >= 1 && a.br !== undefined && br !== a.br) spawnParticles(ex + (P[0][0] + hf[0] * 1.3) * S, ey + (P[0][1] + hf[1] * 1.3) * S, '#e4f4ff', 3, 0.02, 0.9); a.br = br; }
  // Its water: blown from the mouth along the mouth's own line and bent over to fall where the sim's jet lands (each drop's
  // way one curve: from the mouth a, drawn toward c ahead of it, down to b) — a hose, bending as its head turns; where it
  // comes down, the sea thrown up, rings spreading, and a boat there rocked hard.
  { const mp = x => add(add(P[0], hf, x), hu, gapeY(x, a.o.jaw)), m = mp(1.1), md = norm(sub(m, mp(0.45))), mw = [ex + m[0] * S, ey + m[1] * S, Math.max(0.05, m[2] * S)]; a.stream = a.stream || [];
    // (c never under the sea: aimed short of its mark, the water still comes down on it from above)
    if (firing) { a.sAcc = Math.min(0.1, (a.sAcc || 0) + dt); while (a.sAcc > 0) { const b = [e.jetX, e.jetY, 0], L = len(sub(b, mw)), k = Math.min(L / 2, md[2] < -1e-3 ? mw[2] / -md[2] : 1e9);
        a.stream.push({ a: mw.slice(), c: add(mw, md, k), b, p: mw.slice(), t: a.sAcc - dt, T: 0.38 + 0.06 * Math.hypot(b[0] - mw[0], b[1] - mw[1]) }); a.sAcc -= 1 / 45; } }
    else if (jetting && run > 0.25 && Math.random() < dt * 14) splash(mw[0], mw[1], 1, 0.4);                                   // (filling: water running from its jaws)
    a.ripT = (a.ripT || 0) - dt; a.rockT = (a.rockT || 0) - dt;
    a.stream = a.stream.filter(o => { o.t += dt; const u = o.t / o.T; if (u < 1) { o.p = mix3(mix3(o.a, o.c, u), mix3(o.c, o.b, u), u); return true; }
      o.p = o.b; splash(o.p[0], o.p[1], 2, 1); if (a.ripT <= 0) { if (seaRings.length < 40) seaRings.push({ x: o.p[0], y: o.p[1], t: now }); a.ripT = 0.16; }
      if (a.rockT <= 0) { a.rockT = 0.1; for (const b of entities) if (b.type === 'unit' && isNavalUnit(b) && Math.hypot(b.x - o.p[0], b.y - o.p[1]) < SEADRAGON_SPLASH + 0.3) { const r = seadragonRock.get(b.id) || seadragonRock.set(b.id, { heel: 0, hv: 0, last: now }).get(b.id); r.hv += (r.hv < 0 ? -1 : 1) * 1.7 + (o.b[0] - o.a[0] - o.b[1] + o.a[1] > 0 ? 0.6 : -0.6); } }
      return false; });
    // (rearing: the sea runs off its neck as it comes up out of it)
    if (jetting && run < 0.7 && Math.random() < dt * 40) { const k = 4 + Math.floor(Math.random() * 10); if (P[k][2] > 0.3) splash(ex + P[k][0] * S, ey + P[k][1] * S, 1, 0.6); } }
  return a;
}
// A lab's portrait of it (no sim there): head and neck stood up out of the sea, as it fills for its jet.
function stand(e){ e.awake = true; e.jet = Math.round(SEADRAGON_JET - SEADRAGON_WIND * 0.8); e.jetX = e.x + 3; e.jetY = e.y; seadragon2D.delete(e.id);
  let a; for (let i = 0; i < 90; i++) a = pose(e, e.x, e.y, 1000 + i * 33); e.jet = 0; return a; }
// Its parts, handed to a view's painters V (skin, flat, spike, cord, eye, jet; lip if it draws inner lines): points
// [x, y, h] in the sea dragon's own units about its head.
function build(e, a, V, dt){
  const st = a.st, HF = a.HF, o = a.o, T = a.T, F = o.F, fl = o.flare; let whisk = a.whisk;
  const h0 = HF, f = HF.f, u = HF.u, sdv = HF.s, hp = (x, y, z) => add(add(add(h0.c, f, x), u, y), sdv, z);
  const HEAD = [[1.34, 0.04, 0.06, -0.03], [1.26, 0.12, 0.19, -0.02], [1.0, 0.165, 0.25, 0], [0.66, 0.23, 0.32, 0.04], [0.4, 0.3, 0.4, 0.06], [0.16, 0.33, 0.42, 0.04], [0, 0.31, 0.36, 0.01]];
  const all = HEAD.map(([x, ry, rz, y]) => ({ c: hp(x, y, 0), t: f, n: u, z: sdv, ry, rz, arc: 0.8 })).concat(st.slice(1));
  V.skin(all);
  // the lower jaw, hinged under the cheek
  // (it hangs under the skull: seen from above it is painted before the whole skull, from below after it — its own
  // distance would put it over the cheek whenever the head faces the view)
  const hd = HEAD.map(([x, , , y]) => dep(hp(x, y, 0))), jtop = dot(u, VIEW) > 0, jd = jtop ? Math.min(...hd) - 0.4 : Math.max(...hd) + 0.4;
  let jsee = true;
  { const j = o.jaw, jx = Math.cos(j), jy = -Math.sin(j), jp = (x, y, z) => hp(0.32 + x * jx - y * jy, -0.2 + x * jy + y * jx, z), jn = norm(sub(jp(0, 1, 0), jp(0, 0, 0))), jt = norm(sub(jp(1, 0, 0), jp(0, 0, 0)));
    V.skin([[0.9, 0.02, 0.04], [0.8, 0.06, 0.15], [0.55, 0.085, 0.22], [0.25, 0.1, 0.28], [-0.05, 0.1, 0.3]].map(([x, ry, rz]) => ({ c: jp(x, 0, 0), t: jt, n: jn, z: sdv, ry, rz, arc: 1.3 })), 0, jd);
    jsee = dot(jn, VIEW) > 0;
    // (the inside of its mouth: the red of its lower jaw's top, riding the jaw — nothing stretched between the two)
    if (j > 0.1) V.flat('#8a2a2c', [jp(0.02, 0.1, 0.2), jp(0.4, 0.092, 0.17), jp(0.72, 0.066, 0.09), jp(0.72, 0.066, -0.09), jp(0.4, 0.092, -0.17), jp(0.02, 0.1, -0.2)], 0, 'skip', jd + 0.05); }
  for (const sd of [1, -1]) {
    // antlers: a main beam swept back, one tine
    const a0 = hp(0.3, 0.3, sd * 0.2), a1 = hp(-0.05, 0.62, sd * 0.36), a2 = hp(-0.55, 0.82, sd * 0.5), a3 = hp(-1.0, 0.86, sd * 0.56);
    // (a head gone under takes its antlers with it at once: tips left standing out of the water read as flotsam)
    const alv = Math.max(0, -4 * a0[2]);
    V.cord(COL.bone, [a0, a1, a2, a3], 6, 2.4, 0.03, alv); V.cord(COL.bone, [a1, hp(-0.12, 0.98, sd * 0.5), hp(-0.3, 1.2, sd * 0.56)], 4.4, 2, 0.03, alv);
    // the mouth's line along the upper lip, and a nostril: inner lines the skin's outline can't give
    if (V.lip && dot(sdv, VIEW) * sd > 0.05) { const lip = [[1.3, -0.05, 0.07], [1.0, -0.1, 0.235], [0.66, -0.13, 0.3], [0.38, -0.17, 0.37]].map(([x, y, z]) => hp(x, y, sd * z));
      if (lip.every(q => q[2] > 0)) V.lip(lip, hp(1.2, 0.07, sd * 0.17), hp(1.13, 0.1, sd * 0.19)); }
    // the eye: a disc lying on the skull
    { const ne = norm(add(add(mul(sdv, sd * 0.75), u, 0.6), f, 0.25)), ec = add(hp(0.64, 0.175, sd * 0.265), ne, 0.012), ax = norm(sub(f, mul(ne, dot(f, ne))));
      if (ec[2] > 0) V.eye(ec, ne, ax, cross(ne, ax), sd, o.blink); }
    // the mane: flames swept back from behind the skull
    for (const [a, l] of [[0.35, 0.95], [1.05, 0.8], [1.75, 0.62]]) { const co = Math.cos(a), si = Math.sin(a) * sd, w = 0.2, rim = (x, da, k) => hp(x, Math.cos(a + da) * 0.33 * k, Math.sin(a + da) * sd * 0.42 * k);
      V.flat(COL.fin, [rim(0.22, -w, 0.9), rim(0.22, w, 0.9), hp(-l * mix(1, 0.55, F), co * mix(0.62 + 0.3 * fl, 0.4, F) + 0.1 * Math.sin(T * 2 + a) * (1 - 0.7 * F), si * mix(0.74 + 0.4 * fl, 0.5, F))], -0.02, true); }
    // a breast fin each side, folded asleep
    { const q = st[5], ph = mix(0.15 + o.fin * sd * mix(0.4, 1, o.A) + o.A * o.fin + 0.45 * fl, -0.7, F) + (sd > 0 ? 0.8 * o.twitch : 0), k = mix(mix(0.9 + 0.2 * fl, 1.15, o.A), 0.5, F), out = add(mul(q.z, sd * Math.cos(ph)), q.n, Math.sin(ph)), base = add(q.c, q.z, sd * q.rz * 0.85);
      V.flat(COL.fin, [add(base, q.t, 0.28), add(add(base, out, 0.95 * k), q.t, -0.75 * k), add(add(base, out, 0.5 * k), q.t, -0.62 * k), add(base, q.t, -0.3)], 0.02, true); }
    // a whisker: a cord from the lip whose middle and tip trail behind where the head has been
    { const root = hp(1.02, -0.06, sd * 0.23), rest = [hp(0.55, -0.3 - 0.05 * o.breath, sd * mix(0.85, 0.6, F)), hp(mix(-0.45, 0, F), mix(-0.55, -0.3, F), sd * mix(1.0, 0.75, F))], i = sd > 0 ? 0 : 1;
      if (!whisk) whisk = [0, 1].map(() => null); if (!whisk[i]) whisk[i] = rest.map(p => p.slice());
      // (trailing by the tour's own clock, and never further than a whisker can stretch)
      const w = whisk[i], wd = dt, near = (p, r, k, most) => { const q = mix3(p, r, Math.min(1, wd * k)), d = sub(q, r), l = len(d); return l > most ? add(r, d, most / l) : q; };
      w[0] = near(w[0], rest[0], 14, 0.3); w[1] = near(w[1], rest[1], 6, 0.6);
      const wave = Math.sin(T * 2.4 + sd) * 0.06, m = add(w[0], u, wave), e = add(w[1], u, -wave), pts = [];
      for (let n = 0; n <= 10; n++) { const v = n / 10, p = add(add(mul(root, (1 - v) * (1 - v)), m, 2 * v * (1 - v)), e, v * v); p[2] = Math.max(Math.min(0.02, root[2]), p[2]); pts.push(p); }
      // (it lies on the water while the lip is above it, and goes under with the head — never left floating where the head dived)
      // (the near side's hangs in front of the mouth's line)
      if (root[2] > 0) V.cord(COL.whisk, pts, 3, 1.2, dot(sdv, VIEW) * sd > 0.05 ? 0.75 : 0.02); } }
  // the crest: a row of red flames down the back, each swept toward the tail
  for (let i = 3; i < st.length - 9; i += 2) { const A = st[i - 1], B = st[i + 1], q = st[i], hh = 0.06 + 0.5 * q.ry, top = (s, k) => add(s.c, s.n, s.ry * k);
    // (only off a back that is out of the water: a tip standing alone out of the sea reads as flotsam)
    if (top(A, 0.9)[2] > 0 || top(B, 0.9)[2] > 0) V.spike(COL.fin, top(A, 0.9), top(B, 0.9), add(add(top(B, 0.9), B.n, hh), B.t, -0.12), q.z, q.ry * 0.3, 0.04); }
  // the tail's fan
  { const q = st[st.length - 2], tip = q.c; for (const [z, l] of [[0.55, 0.8], [0, 1.05], [-0.55, 0.8]]) V.flat(COL.fin, [add(tip, q.z, 0.09), add(add(tip, q.t, -l), q.z, z), add(tip, q.z, -0.09)], 0.01 - Math.abs(z) * 0.01); }
  a.whisk = whisk;
  // the water in flight, from its mouth out through each drop thrown
  { const loc = q => [(q[0] - a.ex) / S, (q[1] - a.ey) / S, q[2] / S], pts = (a.firing ? [0.45, 0.8, 1.1].map(x => hp(x, gapeY(x, o.jaw), 0)) : []).concat((a.stream || []).slice().reverse().map(o => loc(o.p)));
    // (it runs out over its jaw's top: painted over the jaw where that top is seen, under it where its underside is)
    // (from behind its throat is not seen into: a 2D view leaves the water's first reach, in there, unpainted)
    if (pts.length > 3) V.jet(pts, T, jd + (jsee ? 0.1 : -0.1), a.firing && dot(f, VIEW) < 0 ? 1 : 0); }
}
function draw(e){
  const a = pose(e);
  parts = []; under = [[], []]; shade = []; foam = [];
  X.save(); if (e.facing === -1) X.scale(-1, 1);                                          // (it draws its own heading: undo drawUnit's mirror)
  { const k = S * HALF_TW / 32 / UNIT_SCALE; X.scale(k, k); }
  build(e, a, B2D, window._maskDraw ? 0 : a.dt);
  // ---- paint: what lies under the water as one dark shape, the shadow of what stands out of it, then the parts far to near ----
  if (!window._maskDraw) {
    for (const [Lq, al] of [[under[1], 0.14], [under[0], 0.3]]) if (Lq.length) { X.beginPath(); for (const q of Lq) polyP(q); X.fillStyle = `rgba(9,36,78,${al})`; X.fill(); }
    if (shade.length) { X.beginPath(); for (const [c, r] of shade) { X.moveTo(c[0] + r, c[1]); X.ellipse(c[0], c[1], r, r / 2, 0, 0, TAU); } X.fillStyle = 'rgba(8,28,60,.26)'; X.fill(); } }
  parts.sort((p, q) => p.d - q.d);
  // (selected: a white rim round what of it is out of the sea — its own shape thrown a little every way, under it. Its body
  // runs ten tiles: no box holds it for the other units' outline, render-outlines.js)
  if (!window._maskDraw && typeof selected !== 'undefined' && selected.includes(e)) { const w = 2 * (window.devicePixelRatio || 1); X.save(); X.shadowColor = '#ffffff'; X.shadowBlur = 0;
    for (let k = 0; k < 8; k++) { X.shadowOffsetX = Math.cos(k * TAU / 8) * w; X.shadowOffsetY = Math.sin(k * TAU / 8) * w; for (const p of parts) p.draw(); } X.restore(); }
  for (const p of parts) p.draw();
  X.restore();
}
// A lab's loop of its attack (no sim there): stand-in `e` driven through phase t (0–1 of the loop) about (hx, hy), heading
// h0, as the sim would drive it (gathering and losing its pace as seadragonSwim does) — its leap and its run on from it,
// round and (jet) in on its prey (e.__prey) to rear over it and blow, then the lap back to where it began.
function labPlan(jet){ const lt = SEADRAGON_LEAP / ATPS, V = SEADRAGON_SWIM * ATPS, acc = SEADRAGON_ACC * ATPS * ATPS, v0 = 1;
  const td = V / acc, dd = V * td / 2, tr = (v0 - 1) * V / acc, da = V * tr * (v0 + 1) / 2, rd = 2.8, L1 = 2 * rd + 2 * Math.PI, L2 = 8 + 2 * Math.PI - dd;
  const c1 = (L1 - da - dd) / V, c2 = (L2 - dd) / V;
  return { V, v0, rd, td, dd, tr, da, c1, c2, L2, seg: [lt, tr + c1 + td, jet ? 0.5 + SEADRAGON_JET / ATPS + 0.3 : 0, td + c2] }; }
const labPer = jet => labPlan(jet).seg.reduce((x, y) => x + y, 0);
function labLeap(e, t, hx, hy, h0, jet){ const { V, v0, rd, td, dd, tr, da, c1, c2, L2, seg } = labPlan(jet), jt = SEADRAGON_JET / ATPS;
  const dx = Math.cos(h0), dy = Math.sin(h0), at = (f, n) => [hx + f * dx - n * dy, hy + f * dy + n * dx], A = at(-4, 0), B = at(4, 0), W = at(1.8, 2.2);
  let sec = t * labPer(jet), i = 0; while (i < seg.length - 1 && sec >= seg[i]) sec -= seg[i++];
  let q, ang = h0; const slow = u => V * (u - u * u / (2 * td));                             // (way run off over td)
  e.awake = true; e.leapX0 = A[0]; e.leapY0 = A[1]; e.leapX = B[0]; e.leapY = B[1]; e.leap = 0; e.jet = 0; e.jetX = W[0]; e.jetY = W[1]; e.__prey = jet ? { x: W[0], y: W[1] } : null; e.atkCooldown = 1e4;
  if (i === 0) { e.leap = Math.max(1, SEADRAGON_LEAP - Math.floor(sec * ATPS)); const u = Math.max(0, (sec * ATPS - SEADRAGON_CROUCH) / (SEADRAGON_LEAP - SEADRAGON_CROUCH));
    q = at(-4 - dd + slow(Math.min(td, sec)) + 8 * seadragonLeapAlong(u), 0); }
  else if (i === 1) { const s = sec < tr ? V * (v0 * sec + (1 - v0) * sec * sec / (2 * tr)) : sec < tr + c1 ? da + V * (sec - tr) : da + V * c1 + slow(sec - tr - c1);
    if (s < rd) q = at(4 + s, 0); else if (s < rd + 2 * Math.PI) { const th = (s - rd) / 2; q = at(4 + rd + 2 * Math.sin(th), 2 - 2 * Math.cos(th)); ang = h0 + th; } else { q = at(4 + rd - (s - rd - 2 * Math.PI), 4); ang = h0 + Math.PI; }
    e.atkCooldown = (seg[1] - sec + 0.5) * ATPS; }
  else if (i === 2) { q = at(4, 4); const js = sec - 0.5; ang = h0 + Math.PI + 0.69 * (sm(sec / 0.5) - sm((js - jt) / 0.3));
    if (js < 0) e.atkCooldown = -js * ATPS; else if (js < jt) e.jet = Math.max(1, SEADRAGON_JET - Math.floor(js * ATPS)); }
  else { const s = sec < td ? V * sec * sec / (2 * td) : dd + V * (sec - td);
    if (s < 8) { q = at(4 - s, 4); ang = h0 + Math.PI; } else { const th = (s - 8) / 2; q = at(-4 - 2 * Math.sin(th), 2 + 2 * Math.cos(th)); ang = h0 + Math.PI + th; } }
  e.x = q[0]; e.y = q[1]; e.faceAng = ang; }
// Is the point (dx, dy: px from its anchor, at no zoom) on its body as last drawn — its head or any stretch of it, the
// dark shape of what is under the sea too — within `slack` px? (a click's test: it runs ten tiles from its head, no box holds it)
function hit(e, dx, dy, slack){ const a = seadragon2D.get(e.id); if (!a || !a.st) return null;
  const on = (c, r) => { const q = pj(c); return Math.hypot(q[0] * S - dx, q[1] * S - dy) <= r * 32 * S + slack; };
  return on(add(a.HF.c, a.HF.f, 0.7), 0.55) || a.st.some(s => on(s.c, s.ry)); }
return { pose, build, draw, hit, COL, labLeap, shift, stand, get LAB_LEAP(){ return labPer(false); }, get LAB_ATTACK(){ return labPer(true); }, seaRings };
})();
const drawSeaDragonBody = SEADRAGON.draw;
