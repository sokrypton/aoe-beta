// The Monastery (3x3): a small abbey — a round roof between stone ribs that run down to the ground, behind a tall front wall
// with a bell swinging in it. Its layout (both views: pov3d's MODELS.MONASTERY) and its 2D drawing. Viewer-only.
// Tiles, from the footprint's corner: x right-down, z left-down (the front faces +z), up. A half-profile is [out from the
// middle, height], foot to top: its height never falls, so it can be cut at any level.
const MON_LAY = (() => {
  const W = 0.83, eave = 0.88, rise = 0.84, t = 0.045, N = 12, arc = (w, h, y0, n) => Array.from({ length: n + 1 }, (_, i) => { const a = i / n * Math.PI / 2; return [i === n ? 0 : w * Math.cos(a), y0 + h * Math.sin(a)]; });
  const vault = arc(W, rise, eave, N), ribs = [0.29, 1.047, 1.793], ribW = 0.055, front = [2.54, 2.74], neck = 0.56, foot = 0.98;   // (vault: the roof's under side; ribs: their middles; ribW: half as wide)
  const ribO = [[W + 0.15, 0], [W + 0.15, 0.36], [W + 0.05, 0.5], ...arc(W + 0.05, rise + 0.05, eave + t, N)], ribI = [[0.75, 0], [0.75, 0.86], ...vault.map(([x, y]) => [x, y + t - 0.01])];
  const yAt = x => eave + rise * Math.sqrt(Math.max(0, 1 - (x / W) ** 2)), shoulder = [[foot, 0.9], ...[0.93, 0.86, 0.78, 0.7, 0.63, neck].map(x => [x, yAt(x * W / foot) + 0.1])], top = arc(neck, 0.54, 2.16, 9);
  const ends = [...ribs.map(z => z + ribW), front[0]], bays = ribs.map((z, i) => [ends[i], i < 2 ? ribs[i + 1] - ribW : front[0]]);
  return { hall: [0.74, 0.3, 2.26, front[0]], H: 0.92, W, t, vault, ribs, ribW, ribO, ribI, bays, front, side: [[foot, 0], ...shoulder, ...top], caps: [shoulder, top], capT: 0.07, capO: 0.04, H1: 2.77,
    door: { w: 0.5, h: 0.86, y: 0 }, bell: { w: 0.62, h: 0.74, y: 1.7, at: 2.325, k: 2.0 }, rose: [1.32, 0.21], win: { w: 0.2, h: 0.44, y: 0.22 }, box: [0.52, 0.235, 2.48, 2.74] };
})();
// Both views' order of work: its walls and ribs go up together, the roof drops in between the ribs, the bell is let down between its
// arch's sides before they close in over it (by the work done, not the clock: at any speed), the
// scaffold is struck tier by tier, the door let down (shares of the build).
const MON_WHEN = { bays: [0.59, 0.63, 0.67], bell: [0.63, 0.69], orb: 0.88, strike: [0.89, 0.995], door: [0.955, 0.99] };
// The bell, both views: its side [radius, down from where it hangs], and its swing at the animation clock — bouts of a few
// swings, a rest between
const MON_BELL = [[0.001, 0], [0.035, 0.004], [0.052, 0.03], [0.058, 0.09], [0.07, 0.145], [0.1, 0.19], [0.1, 0.205]];
// Its headstock, turning with it about the axle through it (tiles from the axle): half its length, its foot, top and half its thickness; its straps, middle and half
// width; the neck the bell hangs by, half its width; and how far the axle runs each way, into the wall
const MON_YOKE = { w: 0.18, lo: -0.035, hi: 0.055, t: 0.06, strap: 0.105, sw: 0.022, neck: 0.055, axle: 0.27 }, MON_HANG = 0.03;   // (MON_HANG: the bell's crown below the axle, in its own measure)
// …drawn: its curve smoothed, [from the axis, down, and which way it faces there: out, up]; the light on it, and its glint
// (x right, y up, z out of the front)
const MON_BELL_LIT = (() => { const P = MON_BELL, at = (i, u) => { const q = j => P[Math.max(0, Math.min(P.length - 1, j))]; return [0, 1].map(n => { const [a, b, c, d] = [q(i - 1)[n], q(i)[n], q(i + 1)[n], q(i + 2)[n]]; return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a))); }); };
  const C = []; for (let i = 0; i < P.length - 1; i++) for (let u = 0; u < 1; u += 0.125) C.push(at(i, u)); C.push(P[P.length - 1]);
  return C.map((p, i) => { const a = C[Math.max(0, i - 5)], b = C[Math.min(C.length - 1, i + 5)], dr = b[0] - a[0], dd = b[1] - a[1], l = Math.hypot(dr, dd); return [p[0], p[1], dd / l, dr / l]; }); })();
const MON_SUN = [-0.1, 0.7, 0.707], MON_GLINT = [0.1, 0.24, 0.965];
const bellSwing = clk => { const c = Math.max(0, clk) % 620 / 620, k = c < 0.62 ? Math.sin(Math.PI * c / 0.62) ** 0.6 : 0; return 0.37 * k * Math.sin(clk * 0.115); };
// A run of an outline's points moved d outward (its foot at the right, up and over)
const outsetRun = (P, d) => P.map((p, i) => { const u = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / l, (a[0] - b[0]) / l]; }, m = i ? u(P[i - 1], p) : u(p, P[i + 1]), n = i < P.length - 1 ? u(p, P[i + 1]) : m, x = m[0] + n[0], y = m[1] + n[1], k = 2 / (x * x + y * y); return [p[0] + x * k * d, p[1] + y * k * d]; });
// the front wall's stone edges' outer sides (a shoulder's run on into the bell's part of the wall)
const MON_EDGES = MON_LAY.caps.map((P, i) => { const O = outsetRun(P, MON_LAY.capT), [x, y] = O[O.length - 1], n = P[P.length - 1][0]; return i ? O : [...O, [n, y + (x - n) * 0.7]]; });
const mirrorRun = P => P.map(([x, y]) => [-x, y]).reverse();
const MON = { L: '#ddd5c3', R: '#bfb6a2', trim: '#efe8d8', trimR: '#d3cab6', top: '#f3ecdc', gold: '#e8b93c', door: '#7a4a2a', glass: '#3b4a63' };
const MON_H = 62;   // its height on screen (its bar and its picture's room)
function drawMonastery2D(e, sx, sy, tc, darken, swings = liveGap){
  const G = MON_LAY, { hall: [x0, z0, x1, z1], H, H1 } = G, HP = SITE_HPX, U = 35.8, M = 1.5, dk = c => darken ? darkenColor(c) : c, S = (u, v, h = 0) => [sx + (u - v) * 32, sy + (u + v) * 16 - h * HP];
  const st = siteStage(e), ruin = st && st.ruin, jag = st && st.jag, y = st ? H1 * st.rise : 1e3, whole = !st || (ruin ? !jag : y >= H1);
  const sc = st ? siteScaffold(st, (u, v, h) => S(u, v, h / HP), G.box, H1 * HP, MON_WHEN.strike, darken) : null; if (sc) sc(true); if (st && !ruin && y <= 0) { sc(false); return MON_H; }
  const roofed = i => !st || (!st.bare(MON_WHEN.bays[i]) && (ruin || st.p >= MON_WHEN.bays[i])), left = ruin ? st.ruin.left : 1;
  // (how high what's to be h tall stands at (u, v): up to the build line, or its broken top)
  const J = jag ? Math.min(y, 0.05 + 0.4 * H1 * (1 - jag.k)) : 0, stand = (u, v, h) => !st || (ruin && !jag) ? h : jag ? Math.max(0.03, Math.min(h, y - J * (0.7 * ruinNoise(u * 2.6, v * 2.6, jag.seed) + 0.3 * ruinNoise(u * 8, v * 8, jag.seed + 7)))) : Math.min(h, y);
  const cut = (P, h, from = -1) => { const r = []; for (let i = 0; i < P.length; i++) { const [d, q] = P[i], [a, b] = P[i - 1] || P[i], at = k => a + (d - a) * (k - b) / (q - b || 1); if (q <= from) continue; if (i && b < from) r.push([at(from), from]); if (q > h) { if (!i || b < h) r.push([at(h), h]); break; } r.push([d, q]); } return r; };
  const ink = (pts, w = 1.3, close = true) => { X.save(); X.strokeStyle = '#000'; X.lineWidth = w; X.lineJoin = X.lineCap = 'round'; X.beginPath(); pts.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); if (close) X.closePath(); X.stroke(); X.restore(); };
  // The faces a run of points sweeps from F (its near edge) back to B, those turned to the view: [the four corners, how far each looks up 0..1]
  const sweep = (path, F, B, s = 1, skip = null) => path.slice(1).flatMap((q, i) => { const p = path[i]; if (skip && skip((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)) return []; const a = F(...p), b = F(...q), c = B(...q), d = B(...p), n = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); return n * s > 1e-6 ? [[[a, b, c, d], Math.max(0, Math.min(1, Math.abs(q[0] - p[0]) / (Math.hypot(q[0] - p[0], q[1] - p[1]) || 1)))]] : []; });
  // Shapes as one solid thing: bold round the outside, no lines between its faces ([points, colour, shade])
  const mass = faces => { for (const [p] of faces) ink(p, 2.4); for (const [p, c, k = 0] of faces) { const col = dk(shadeHex(c, 1 - k * 0.8)); bpoly(p, col); if (!shapeOnly()) { X.save(); X.strokeStyle = col; X.lineWidth = 0.6; bpath(p); X.stroke(); X.restore(); } } };
  const lit = (qs, side, up) => qs.map(([p, k]) => [p, k > 0.5 ? up : side, k > 0.5 ? (1 - k) * 0.3 : k * 0.04]);
  // …a wall's face as F(a, b), a left→right, b up: its stones, openings (round-headed, c their middle, w wide, s their straight part), its door and rose
  const fv = (v, u0, u1, h) => ({ P: (a, b) => S(u0 + (u1 - u0) * a, v, h * b), W: (u1 - u0) * U, H: h * HP, lit: true }), fu = (u, v0, v1, h) => ({ P: (a, b) => S(u, v1 + (v0 - v1) * a, h * b), W: (v1 - v0) * U, H: h * HP });
  const stone = (w, seed) => { faceStones(w.P, w.W, w.H, w.lit ? MON.L : MON.R, e.id + seed, darken, 8, 13); bpoly(facePatch(w.P, 0, 1, 0, 3 / w.H), bsh(0.13)); }, trim = w => dk(w.lit ? MON.trim : MON.trimR);
  const round = (w, c, wd, y, s, g = 0) => { const q = (a, b) => w.P((c + a) / w.W, (y + b) / w.H), r = wd / 2 + g; return [q(-r, y ? -g * 0.6 : 0), ...Array.from({ length: 13 }, (_, i) => q(-r * Math.cos(Math.PI * i / 12), s + r * Math.sin(Math.PI * i / 12))), q(r, y ? -g * 0.6 : 0)]; };
  const portal = w => { const c = w.W / 2, d = G.door.w * U, s = (G.door.h - G.door.w / 2) * HP; bpoly(round(w, c, d, 0, s, 4.4), trim(w)); bpoly(round(w, c, d, 0, s, 3.1), dk('#8d8472')); bpoly(round(w, c, d, 0, s, 1.6), dk('#e0d8c6')); return round(w, c, d, 0, s); };
  const leaves = (w, h) => { bpoly(h, dk(MON.door)); X.save(); bpath(h); X.clip(); X.strokeStyle = bsh(0.45); X.lineWidth = 1; X.beginPath(); X.moveTo(...w.P(0.5, 0)); X.lineTo(...w.P(0.5, 1)); X.stroke(); X.restore(); ink(h, 0.9); };
  const rose = (w, y, r) => { const p = w.P(0.5, y / w.H); X.save(); X.transform(1, 0.5, 0, 1, ...p); const disc = (R, col) => { X.beginPath(); X.ellipse(0, 0, R * 0.9, R, 0, 0, 7); X.fillStyle = col; X.fill(); }; disc(r + 1.9, trim(w)); disc(r, dk('#2b3550')); for (let i = 0; i < 8; i++) { const t = i * Math.PI / 4; X.beginPath(); X.arc(Math.cos(t) * r * 0.6, Math.sin(t) * r * 0.66, r * 0.24, 0, 7); X.fillStyle = dk(i % 2 ? '#d9604f' : '#6fa8dc'); X.fill(); } disc(r * 0.27, dk(MON.gold)); X.beginPath(); X.ellipse(0, 0, (r + 1.9) * 0.9, r + 1.9, 0, 0, 7); X.strokeStyle = '#000'; X.lineWidth = 0.9; X.stroke(); X.restore(); };
  // A wall: its outline as [along, height] (traced so what it shows of its thickness turns to the view), F its face, B its back
  const plate = (path, F, B, art, L, skip) => { const face = path.map(q => F(...q)); mass([...lit(sweep(path, F, B, 1, skip), L ? MON.R : MON.L, '#ece4d2'), [face, L ? MON.L : MON.R]]); X.save(); bpath(face); X.clip(); art(); X.restore(); siteSoft(face.slice(1, -1)); };
  const along = (a0, a1, h, at) => { const n = jag ? 26 : 1; return [[a0, 0], ...Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [a, at(a, h)]; }), [a1, 0]]; };
  // (a half-profile's outline, both its halves, at depth z; gap: the way through at that height)
  const tall = (P, x) => { let h = 0; for (let i = 1; i < P.length; i++) { const [a, b] = P[i - 1], [d, q] = P[i]; if (a >= x - 1e-9 && d <= x + 1e-9) h = a === d ? q : b + (q - b) * (a - x) / (a - d); } return h; };
  const arch = o => { const r = o.w / 2, s = o.y + o.h - r; return [[r, o.y], ...Array.from({ length: 9 }, (_, i) => [i === 8 ? 0 : r * Math.cos(i * Math.PI / 16), s + r * Math.sin(i * Math.PI / 16)])]; };
  const wide = (o, h) => h < o.y || h >= o.y + o.h ? 0 : h < o.y + o.h - o.w / 2 ? o.w / 2 : Math.sqrt(Math.max(0, (o.w / 2) ** 2 - (h - o.y - o.h + o.w / 2) ** 2));   // (half its width at a height)
  const without = (...Ps) => { for (const P of Ps) { X.beginPath(); X.rect(-1e4, -1e4, 2e4, 2e4); P.forEach((p, i) => i ? X.lineTo(...p) : X.moveTo(...p)); X.closePath(); X.clip('evenodd'); } };
  // (an opening's thickness, its far edge B showing within its near one F: its side, and its sill)
  const reveal = (F, B, sill) => { X.save(); bpath(F); X.clip(); without(B); bpoly(F, dk('#a89d88')); if (sill) bpoly(sill, dk('#ece4d2')); X.restore(); };
  // A long wall, its near face at u: its windows open right through till the roof's on, then dark glass
  const wins = st && !ruin && !roofed(2) ? G.bays.map(([a, b]) => ({ c: (a + b) / 2, P: cut(arch(G.win), y) })).filter(q => q.P.length > 1) : [];
  const sideWall = (u, art) => { const F = (v, h) => S(u, v, h), B = (v, h) => S(u - IN, v, h), path = along(z0, z1, H, (v, h) => stand(u, v, h)), low = y < G.win.y + G.win.h;
    const hole = (q, at) => [...q.P, ...mirrorRun(q.P)].map(([d, h]) => at(q.c + d, h)); if (low) path.splice(2, 0, ...wins.flatMap(q => [...mirrorRun(q.P), ...q.P].map(([d, h]) => [q.c + d, h])));
    X.save(); if (!shapeOnly()) without(...wins.map(q => hole(q, F))); plate(path, F, B, art, false, (v, h) => wide(G.win, h) > 0 && wins.some(q => Math.abs(v - q.c) <= wide(G.win, h) + 1e-6)); X.restore();
    if (!shapeOnly()) for (const q of wins) { const f = hole(q, F), r = G.win.w / 2, n = q.P.length; reveal(f, hole(q, B), [F(q.c - r, G.win.y), F(q.c + r, G.win.y), B(q.c + r, G.win.y), B(q.c - r, G.win.y)]); ink(low ? [...f.slice(n), ...f.slice(0, n)] : f, 0.9, !low); } };
  const outline = (P, z, gap = 0) => { if (jag) { const n = 44, d = P[0][0]; return [[d, 0], ...Array.from({ length: n + 1 }, (_, i) => { const x = d - 2 * d * i / n; return [x, stand(M + x, z, tall(P, Math.abs(x)))]; }), [-d, 0]]; } const r = cut(P, y); return [...r, ...(gap ? (q => [...q.slice().reverse(), ...q.map(([x, h]) => [-x, h])])(cut(ways.find(q => q.wide(y)).P, y)) : []), ...mirrorRun(r)]; };

  // The far side: out of sight behind the finished one, seen while it goes up or stands broken
  const levels = G.ribs.map(z => [1, -1].map(s => stand(M + s * 0.85, z, 9))), at = (s, z) => (d, h) => S(M + s * d, z, h), IN = 0.07;
  const halfRib = (i, s, from) => { const zf = G.ribs[i] + G.ribW, zb = G.ribs[i] - G.ribW, h = levels[i][s > 0 ? 0 : 1]; if (h <= from) return []; const O = cut(G.ribO, h, from), I = cut(G.ribI, h, from); if (O.length < 2 || I.length < 2) return []; const F = at(s, zf), B = at(s, zb), o = O[O.length - 1], q = I[I.length - 1];
    return [...lit(sweep(O, F, B, s), MON.trimR, MON.top), ...lit(sweep(I, F, B, -s), '#a89d88', '#968c78'), ...(o[0] > 0.01 ? [[[F(...o), F(...q), B(...q), B(...o)], '#ece4d2']] : []), [[...O.map(p => F(...p)), ...I.map(p => F(...p)).reverse()], MON.trim]]; };
  // (while it's built its far half stands behind the far wall, drawn first; its upper part again over the roof behind it,
  // joined where nothing's between: no line across)
  const JOIN = 1.35, rib = i => { X.save(); if (st) { const z = G.ribs[i] + G.ribW, a = S(M - 1.2, z, JOIN), b = S(M - 0.3, z, JOIN); X.beginPath(); X.rect(-1e4, -1e4, 2e4, 2e4); [a, b, boff(b, 0, 16), boff(a, 0, 16)].forEach((q, k) => k ? X.lineTo(...q) : X.moveTo(...q)); X.closePath(); X.clip('evenodd'); }
    mass([...halfRib(i, -1, st ? JOIN - 0.1 : 0.9), ...halfRib(i, 1, -1)]); X.restore(); const zf = G.ribs[i] + G.ribW, h = levels[i][0]; const r = cut(G.ribO, h); siteSoft([...r, ...(r[r.length - 1][0] ? [] : mirrorRun(r).filter(q => q[0] > -0.55))].map(q => S(M + q[0], zf, q[1]))); };
  if (st) { for (const i of [0, 1, 2]) mass(halfRib(i, -1, -1)); const w = fu(x0 + IN, z0, z1, H); sideWall(x0 + IN, () => stone(w, 3)); }
  rib(0);
  if (st) { const P = [[0.76, 0], ...cut(G.vault, 9).filter(q => q[0] < 0.76)]; P.splice(1, 0, [0.76, tall(G.vault, 0.76)]); const w = fv(z0 + IN, x0, x1, 1.72); plate(outline(P, z0), (x, h) => S(M + x, z0 + IN, h), (x, h) => S(M + x, z0, h), () => stone(w, 5), true); }
  // the near side's wall, its windows
  { const w = fu(x1, z0, z1, H); sideWall(x1, () => { stone(w, 1); for (const [a, b] of G.bays) { const c = (z1 - (a + b) / 2) * U, wd = G.win.w * U, s = (G.win.h - G.win.w / 2) * HP; bpoly(round(w, c, wd, G.win.y * HP, s, 1.6), trim(w)); if (!wins.length) bpoly(round(w, c, wd, G.win.y * HP, s), dk(MON.glass)); }
      if (roofed(2)) bpoly([S(x1, z0, H), S(x1, z1, H), S(x1, z1, H - 0.14), S(x1, z0, H - 0.14)], bsh(0.3)); }); }
  // the roof between its ribs, a bay at a time: round, so it turns from the light as it comes down
  const turn = (k, z) => { const a = -0.684 + (Math.PI / 2 + 0.684) * k; return S(M + G.W * Math.sin(a), z, 0.88 + G.t + 0.84 * Math.cos(a)); };   // (from where it goes out of sight, over its far side)
  const bay = i => { const [b, f] = G.bays[i], n = 11, K = Array.from({ length: 2 * n + 1 }, (_, j) => j / (2 * n)), F = K.map(k => turn(k, f)), B = K.map(k => turn(k, b)), lip = [S(M + G.W, f, 0.88), S(M + G.W, b, 0.88)], all = [...F, ...lip, ...B.slice().reverse()];
    bpoly(all, dk(tc)); if (!shapeOnly()) { K.slice(1).forEach((k, j) => { const c = k - 0.02, q = [F[j], F[j + 1], B[j + 1], B[j]]; bpoly(q, c < 0.42 ? blt(0.12 * (1 - c / 0.42)) : bsh(0.24 * (c - 0.42) / 0.58)); });
      X.save(); X.strokeStyle = 'rgba(0,0,0,0.2)'; X.lineWidth = 0.9; X.beginPath(); const m = Math.max(2, Math.round((f - b) * U / 6)); for (let j = 0; j < n; j++) { if (j) { X.moveTo(...F[2 * j]); X.lineTo(...B[2 * j]); } for (let g = 0; g < m; g++) { const t = (g + (j % 2 ? 0.75 : 0.25)) / m; X.moveTo(...bmix(F[2 * j], B[2 * j], t)); X.lineTo(...bmix(F[2 * j + 1], B[2 * j + 1], t)); X.lineTo(...bmix(F[2 * j + 2], B[2 * j + 2], t)); } } X.stroke(); X.restore();
      bpoly([F[2 * n], B[2 * n], lip[1], lip[0]], bsh(0.35)); } ink(all); };
  G.bays.forEach((_, i) => { if (i) rib(i); sitePiece(st, MON_WHEN.bays[i], () => bay(i)); });

  // The front wall: its doorway open while it's built — what's behind seen through it — till its door is let down in it; the
  // bell's arch open for good
  const [zb, zf] = G.front, w = fv(zf, M - 0.98, M + 0.98, H1), shut = !st || ruin ? 1 : Math.max(0, Math.min(1, (st.p - MON_WHEN.door[0]) / (MON_WHEN.door[1] - MON_WHEN.door[0])));
  const ways = [G.bell, ...(shut < 1 ? [G.door] : [])].map(o => { const P = arch(o), r = cut(P, jag ? stand(M, zf, 9) : y); return { o, P, on: z => [...r, ...mirrorRun(r)].map(([x, h]) => S(M + x, z, h)), open: r.length > 1, wide: h => wide(o, h) }; });
  const gap = h => Math.max(0, ...ways.map(q => q.wide(h))), way = ways.filter(q => q.open);
  if (st && shut < 1 && way[way.length - 1] && way[way.length - 1].o === G.door && roofed(2)) bpoly(way[way.length - 1].on(zf), bsh(0.5));   // (dark in there once it's roofed)
  // (its outline's shape is solid: a selection's ring doesn't show through the openings)
  X.save(); for (const q of shapeOnly() ? [] : way) { X.beginPath(); X.rect(-1e4, -1e4, 2e4, 2e4); q.on(zf).forEach((p, i) => i ? X.lineTo(...p) : X.moveTo(...p)); X.closePath(); X.clip('evenodd'); }
  plate(outline(G.side, zf, gap(y)), (x, h) => S(M + x, zf, h), (x, h) => S(M + x, zb, h), () => { stone(w, 9); const d = portal(w); if (shut === 1) leaves(w, d); rose(w, G.rose[0] * HP, G.rose[1] * HP); }, true, (x, h) => gap(h) > 0 && Math.abs(x) <= gap(h) + 1e-6); X.restore();
  // (each opening's thickness: its side and its sill, then its edge)
  for (const q of way) { const F = q.on(zf), B = q.on(zb), o = q.o, r = o.w / 2; X.save(); bpath(F); X.clip(); X.save(); X.beginPath(); X.rect(-1e4, -1e4, 2e4, 2e4); B.forEach((p, i) => i ? X.lineTo(...p) : X.moveTo(...p)); X.closePath(); X.clip('evenodd'); bpoly(F, dk('#a89d88')); if (o.y) bpoly([S(M - r, zf, o.y), S(M + r, zf, o.y), S(M + r, zb, o.y), S(M - r, zb, o.y)], dk('#ece4d2')); X.restore(); siteSoft([...B, ...(o.y ? [B[0]] : [])]);
    if (o === G.door && shut > 0) { X.translate(0, -(1 - shut) * o.h * HP); leaves(w, round(w, w.W / 2, o.w * U, 0, (o.h - r) * HP)); } X.restore();
    const n = F.length / 2, low = q.P[q.P.length - 1][1] > y + 1e-6; if (low) { ink([...(o.y ? [F[F.length - 1]] : []), ...F.slice(0, n)], 0.9, false); ink(F.slice(n), 0.9, false); } else ink(F, 0.9, !!o.y); }
  // the stone edges over it, out past its faces
  { const f = zf + G.capO, b = zb - G.capO, out = MON_EDGES, half = (i, s) => { const h = stand(M + s * (i ? 0.3 : 0.8), zf, 9), P = cut(G.caps[i], h), O = cut(out[i], h), F = at(s, f), B = at(s, b); if (P.length < 2 || O.length < 2) return []; const o = O[O.length - 1], q = P[P.length - 1], end = O.length < out[i].length || h < G.caps[i][G.caps[i].length - 1][1];
      return [...lit(sweep(O, F, B, s), MON.trimR, MON.top), ...(end ? [[[F(...o), F(...q), B(...q), B(...o)], MON.top]] : []), [[...O.map(p => F(...p)), ...P.map(p => F(...p)).reverse()], MON.trim]]; };
    for (const q of [[[0, -1]], [[0, 1]], [[1, -1], [1, 1]]]) { const m = q.flatMap(p => half(...p)), n = G.side[8][0]; X.save(); if (q[0][0] === 0 && q[0][1] < 0) { X.beginPath(); X.rect(-1e4, -1e4, 2e4, 2e4); [[-n, 0], [n, 0], [n, 3], [-n, 3]].forEach(([x, h], i) => { const p = S(M + x, zf, h); i ? X.lineTo(...p) : X.moveTo(...p); }); X.closePath(); X.clip('evenodd'); } if (m.length) mass(m); X.restore();   // (the left one runs in behind the bell's part of the wall)
      for (const [i, s] of q) siteSoft(cut(out[i], stand(M + s * (i ? 0.3 : 0.8), zf, 9)).map(p => S(M + s * p[0], f, p[1]))); } }

  // the bell on its beam: seen in its arch, and past the wall's face as far as it hangs or swings out of it
  const thing = (when, draw) => { if (ruin) { if (left > 0) draw(); } else sitePiece(st, when, draw, true); }, zm = (zf + zb) / 2;
  const [b0, b1] = MON_WHEN.bell, drop = st && !ruin ? 0.62 * HP * Math.max(0, 1 - (st.p - b0) / (b1 - b0)) : 0;
  const bell = draw => { if (!st) { swings(draw); return; } if (ruin ? left <= 0 : st && st.p < b0) return; X.save(); X.translate(0, -drop); if (drop) bareWalls(true, draw); else draw(); X.restore(); };
  bell(() => { const { k, at: hy } = G.bell, a = e.complete && !st ? bellSwing(animTick) : 0, c = Math.cos(a), s = Math.sin(a), n = 18, put = (x, d, z) => [x, -d * c - z * s, -d * s + z * c], P = q => S(M + q[0], zm + q[2], hy + q[1]);
    const rings = MON_BELL.map(([r, d]) => Array.from({ length: n }, (_, i) => put(r * k * Math.cos(i * 2 * Math.PI / n), (d + MON_HANG) * k, r * k * Math.sin(i * 2 * Math.PI / n)))), near = zf - zm, past = R => R.flatMap((p, i) => { const q = R[(i + 1) % n], o = p[2] >= near ? [p] : []; if ((p[2] >= near) !== (q[2] >= near)) { const t = (near - p[2]) / (q[2] - p[2]); o.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, near]); } return o; });
    const body = Rs => { const hs = Rs.slice(1).map((R, i) => R.length + Rs[i].length > 2 ? artHull([...R, ...Rs[i]].map(P)) : null).filter(h => h && h.length > 2); if (!hs.length) return; for (const h of hs) ink(h, 2.2); for (const h of hs) bpoly(h, dk('#e0a92f'));
      if (!shapeOnly()) { X.save(); X.beginPath(); for (const h of hs) { h.forEach((p, i) => i ? X.lineTo(...p) : X.moveTo(...p)); X.closePath(); } X.clip();
        // Lit from where the light is, not where the bell is: each level's bearings that face it more than so much, so the
        // bands slide over the metal as it tilts under them (the light and the glint turned into the bell's own frame)
        const on = (r, d, b) => P(put(r * k * Math.cos(b), (d + MON_HANG) * k, r * k * Math.sin(b))), LO = -Math.PI / 4, HI = Math.PI * 3 / 4;   // (its right and left edge on screen)
        const lit = ([x, y, z], over, col, turn = 1) => { const c = Math.cos(a * turn), s = Math.sin(a * turn), ly = y * c + z * s, lz = z * c - y * s, A = Math.hypot(x, lz), b0 = Math.atan2(lz, x), R = [], L = [];
          for (const [r, d, nr, ny] of MON_BELL_LIT) { const q = (over - ny * ly) / Math.max(1e-6, nr * A), w = q >= 1 ? 0 : q <= -1 ? Math.PI : Math.acos(q), lo = b0 - w, hi = b0 + w;
            R.push(w && lo <= LO ? boff(on(r, d, LO), 9, 0) : on(r, d, Math.min(lo, HI))); L.push(w && hi >= HI ? boff(on(r, d, HI), -9, 0) : on(r, d, Math.max(hi, LO))); }
          bpoly([...R, ...R.slice(-1).map(q => boff(q, 0, 4)), ...L.slice(-1).map(q => boff(q, 0, 4)), ...L.reverse()], col); };
        for (const h of hs) bpoly(h, dk('#a5761d')); { const cap = MON_BELL.slice(1, 3).flatMap(([r, d]) => Array.from({ length: n }, (_, i) => on(r, d, i * 2 * Math.PI / n))); bpoly(artHull(cap), dk('#ecc053')); }   // (its crown's far side, turned up to the sky)
        lit(MON_SUN, -9, dk('#a5761d')); lit(MON_SUN, 0, dk('#c48f26')); lit(MON_SUN, 0.3, dk('#e0a92f')); lit(MON_SUN, 0.69, dk('#ecc053')); lit(MON_GLINT, 0.95, dk('#fbe6a4'), 0.5);   // (it slides half as far: whole at either end of the swing)
        X.strokeStyle = bsh(0.3); X.lineWidth = 0.7; X.beginPath(); for (let i = 0; i <= 16; i++) X.lineTo(...on(0.1, 0.188, LO + (HI - LO) * i / 16)); X.stroke(); X.restore(); } };
    // (its headstock over it: above its crown, so nearer the eye)
    const hung = () => { const { w, lo, hi, t, strap, sw, neck, axle } = MON_YOKE, Q = (x, y, z) => P(put(x, -y, z)), wood = dk('#7a5232'), iron = dk('#4b4a50');
      const face = (x0, x1, o = 0) => [[Q(x0, hi + o, -t - o), Q(x1, hi + o, -t - o), Q(x1, hi + o, t + o), Q(x0, hi + o, t + o)], [Q(x0, hi + o, t + o), Q(x1, hi + o, t + o), Q(x1, lo - o, t + o), Q(x0, lo - o, t + o)], [Q(x1, hi + o, t + o), Q(x1, hi + o, -t - o), Q(x1, lo - o, -t - o), Q(x1, lo - o, t + o)]];
      { const y0 = -MON_HANG * k - 0.02, q = artHull([[-1, 0], [1, 0], [0, 1], [0, -1]].flatMap(([x, z]) => [Q(x * neck, lo, z * neck), Q(x * neck, y0, z * neck)])); bpoly(q, dk('#b9851f')); }
      { const a0 = Q(-axle, 0, 0), a1 = Q(axle, 0, 0); X.save(); X.lineCap = 'butt'; for (const [col, lw] of [['#000', 3.4], [iron, 2]]) { X.strokeStyle = col; X.lineWidth = lw; X.beginPath(); X.moveTo(...a0); X.lineTo(...a1); X.stroke(); } X.restore(); }
      const F = face(-w, w); for (const q of F) ink(q, 2); F.forEach((q, i) => { bpoly(q, wood); bpoly(q, [blt(0.2), blt(0), bsh(0.28)][i]); });
      if (!shapeOnly()) for (const x of [-strap, strap]) face(x - sw, x + sw, 0.004).slice(0, 2).forEach((q, i) => { bpoly(q, iron); if (!i) bpoly(q, blt(0.22)); }); };
    // (seen within its arch — over the wall too, as it's let down into the still open top)
    const q0 = way[0], over = q0 && y < q0.o.y + q0.o.h ? gap(y) : 0, F = q0 ? q0.on(zf) : [[0, 0]], n2 = F.length / 2;
    const seen = (q0 && (over || drop) ? [...F.slice(0, n2), S(M + over + 2, zf, y), S(M + over + 2, zf, y + 5), S(M - over - 2, zf, y + 5), S(M - over - 2, zf, y), ...F.slice(n2)] : F).map(q => boff(q, 0, drop));
    const clap = P(put(0, 0.25 * k, 0));
    X.save(); bpath(seen); X.clip(); gPart(() => { X.beginPath(); X.arc(...clap, 2.6, 0, 7); }, '#6d4a1c', darken); body(rings); hung(); X.restore();
    X.save(); if (q0) without(seen); body(rings.map(past)); X.restore(); });
  thing(MON_WHEN.orb, () => { const p = S(M, zm, 2.75); gRods([[p, boff(p, 0, -5)]], 1, '#b98a2a', darken); gPart(() => { X.beginPath(); X.arc(p[0], p[1] - 6, 1.9, 0, 7); }, MON.gold, darken, null, 0.9); });
  if (sc) sc(false);
  return MON_H;
}
