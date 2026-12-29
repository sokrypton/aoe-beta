// The Monastery (3x4): a Gothic church — twin towers either side of a rose window, arches flying over its side aisle — on the
// 3D model's own measures (pov3d's MODELS.MONASTERY). Viewer-only.
const MON = { L: '#ddd5c3', R: '#bfb6a2', trim: '#efe8d8', trimR: '#d3cab6', gold: '#e8b93c', door: '#7a4a2a', glass: '#3b4a63' };
// Both views' order of work: when each roof drops in, the corner stones grow, the door is let down, its scaffold is struck
// tier by tier (shares of the build).
const CATH_LAY = { aisle: 0.4, pins: 0.855, caps: [0.88, 0.905], nave: 0.93, strike: [0.89, 0.995], door: [0.955, 0.99] };
const MON_H = 152;   // its height on screen (its bar and its picture's room)
function drawMonastery2D(e, sx, sy, tc, darken){
  // (drawn on a 3-wide plan of its own, set CK larger on the plot)
  const dk = c => darken ? darkenColor(c) : c, CK = 1.45, S0 = (u, v, h = 0) => [sx + (u - v) * 32, sy + (u + v) * 16 - h], S = (u, v, h = 0) => S0(u * CK - 0.675, v * CK - 0.26, h * CK), U = 35.8;
  const ink = (pts, w = 1.3, close = true) => { X.save(); X.strokeStyle = '#000'; X.lineWidth = w; X.lineJoin = X.lineCap = 'round'; X.beginPath(); pts.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); if (close) X.closePath(); X.stroke(); X.restore(); };
  // a wall as P(a, b): a left→right on screen, b up. 'v': the lit face at v; 'u': the shaded one at u
  const fv = (v, u0, u1, h0, h1) => (a, b) => S(u0 + (u1 - u0) * a, v, h0 + (h1 - h0) * b), fu = (u, v0, v1, h0, h1) => (a, b) => S(u, v1 + (v0 - v1) * a, h0 + (h1 - h0) * b);
  const stone = (P, W, H, lit, seed) => faceStones(P, W, H, lit ? MON.L : MON.R, e.id + seed, darken, 6.4 / CK, 10 / CK);
  const box = (u0, v0, u1, v1, h0, h1, seed, foot = true) => { const A = fv(v1, u0, u1, h0, h1), B = fu(u1, v0, v1, h0, h1); stone(A, (u1 - u0) * U, h1 - h0, true, seed); stone(B, (v1 - v0) * U, h1 - h0, false, seed + 1);
    if (foot) { bpoly(facePatch(A, 0, 1, 0, 3 / (h1 - h0)), bsh(0.13)); bpoly(facePatch(B, 0, 1, 0, 3 / (h1 - h0)), bsh(0.13)); } softEdge(S(u1, v1, h0), S(u1, v1, h1)); ink([S(u0, v1, h1), S(u0, v1, h0), S(u1, v1, h0), S(u1, v0, h0), S(u1, v0, h1), S(u1, v1, h1)]); };
  const slope = (a, b, c, d, col, shade, n = 5) => { bpoly([a, b, c, d], dk(col)); if (shade) bpoly([a, b, c, d], bsh(shade)); if (!shapeOnly()) { broof(a, b, c, d, n); drawShingles2D(a, b, c, d, n); } ink([a, b, c, d]); };
  const finial2 = p => { gRods([[p, boff(p, 0, -5)]], 1, '#b98a2a', darken); gPart(() => { X.beginPath(); X.arc(p[0], p[1] - 6, 1.9, 0, 7); }, MON.gold, darken, null, 0.9); };
  // the front (v) stands toward the light, the long side (u) in shade
  const wallOf = (ax, a, b0, b1, h0, h1) => ({ P: ax === 'v' ? fv(a, b0, b1, h0, h1) : fu(a, b0, b1, h0, h1), W: (b1 - b0) * U, H: h1 - h0, lit: ax === 'v' });
  const trim = w => dk(w.lit ? MON.trim : MON.trimR);
  // an opening, c its middle, w wide, foot y, its straight part s; pointed or round
  const open = (w, c, wd, y, s, col, { pt = true, frame = 1.6, mull = false } = {}) => { const q = (x, z) => w.P((c + x) / w.W, (y + z) / w.H), run = g => { const a = wd / 2 + g, r = [q(-a, g && y ? -g * 0.6 : 0), q(-a, s)]; for (let i = 1; i < 8; i++) { const t = i / 8; if (pt) { const R = 2 * a, th = t * 2 * Math.PI / 3, k = th < Math.PI / 3 ? [a - R * Math.cos(th), R * Math.sin(th)] : [-a + R * Math.cos(2 * Math.PI / 3 - th), R * Math.sin(2 * Math.PI / 3 - th)]; r.push(q(k[0], s + k[1])); } else r.push(q(-a * Math.cos(Math.PI * t), s + a * Math.sin(Math.PI * t))); if (pt && i === 4) r.push(q(0, s + 2 * a * 0.866)); } r.push(q(a, s), q(a, g && y ? -g * 0.6 : 0)); return r; };
    if (frame) bpoly(run(frame), trim(w)); const h = run(0); bpoly(h, dk(col)); if (mull) { X.save(); bpath(h); X.clip(); X.strokeStyle = trim(w); X.lineWidth = 0.9; X.beginPath(); X.moveTo(...q(0, -1)); X.lineTo(...q(0, s + wd)); X.stroke(); X.restore(); } return h; };
  // a doorway stepped back into the wall, its two leaves
  const portal = (w, c, wd, s, pt = true) => { open(w, c, wd + 6.4, 0, s, '#8d8472', { pt, frame: 1.3 }); open(w, c, wd + 3, 0, s, '#e0d8c6', { pt, frame: 0 }); const h = open(w, c, wd, 0, s, MON.door, { pt, frame: 0 }); X.save(); bpath(h); X.clip(); X.strokeStyle = bsh(0.45); X.lineWidth = 1; X.beginPath(); X.moveTo(...w.P(c / w.W, 0)); X.lineTo(...w.P(c / w.W, 1)); X.stroke(); X.restore(); ink(h, 0.9); };
  // a rose window: a stone ring, coloured petals round a gold eye
  const rose = (w, c, y, r) => { const p = w.P(c / w.W, y / w.H); X.save(); X.transform(1, w.lit ? 0.5 : -0.5, 0, 1, ...p); const disc = (R, col) => { X.beginPath(); X.ellipse(0, 0, R * 0.9, R, 0, 0, 7); X.fillStyle = col; X.fill(); }; disc(r + 1.9, trim(w)); disc(r, dk('#2b3550')); for (let i = 0; i < 8; i++) { const t = i * Math.PI / 4; X.beginPath(); X.arc(Math.cos(t) * r * 0.6, Math.sin(t) * r * 0.66, r * 0.24, 0, 7); X.fillStyle = dk(i % 2 ? '#d9604f' : '#6fa8dc'); X.fill(); } disc(r * 0.27, dk(MON.gold)); X.beginPath(); X.ellipse(0, 0, (r + 1.9) * 0.9, r + 1.9, 0, 0, 7); X.strokeStyle = '#000'; X.lineWidth = 0.9; X.stroke(); X.restore(); };
  const band = (w, y, h = 2.2) => { bpoly(facePatch(w.P, 0, 1, y / w.H, (y + h) / w.H), trim(w)); bpoly(facePatch(w.P, 0, 1, (y - 1.4) / w.H, y / w.H), bsh(0.2)); };
  const pinnacle = (u, v, h, H = 7, w = 0.075, R = 9) => { box(u - w, v - w, u + w, v + w, h, h + H, 77, false); const a = S(u, v, h + H + R), l = S(u - w * 1.3, v + w * 1.3, h + H), f = S(u + w * 1.3, v + w * 1.3, h + H), r = S(u + w * 1.3, v - w * 1.3, h + H); bpoly([a, f, l], dk(MON.trim)); bpoly([a, r, f], dk('#a89f8b')); ink([a, r, f, l], 1.1); };
  // the gable over a front at v; the roof's shaded slope behind it, its far slope's edge
  const roofV = (u0, u1, vb, v1, H, R, col, back = vb, cope = true, o = 0.09) => { const m = (u0 + u1) / 2, dr = R * o / ((u1 - u0) / 2); slope(S(m, back, H + R), S(m, v1, H + R), S(u1 + o, v1, H - dr), S(u1 + o, vb, H - dr), col, 0.2);
    const T = [S(u0, v1, H), S(m, v1, H + R), S(u1, v1, H)]; if (cope) { const C = [S(u0 - 0.05, v1, H - 1), S(m, v1, H + R + 3.4), S(u1 + 0.05, v1, H - 1)]; bpoly([...C, T[2], T[1], T[0]], dk(MON.trim)); ink([...C, T[2], T[1], T[0]], 1.1); } };
  const oct = (c, r, h) => Array.from({ length: 8 }, (_, i) => { const t = Math.PI / 8 + i * Math.PI / 4; return S(c[0] + r * Math.cos(t), c[1] + r * Math.sin(t), h); });
  const facets = [3, 4, 2, 5, 1, 6, 0, 7].map(i => [i, (i + 1) % 8, Math.cos((i + 1) * Math.PI / 4), Math.sin((i + 1) * Math.PI / 4)]);   // (back to front; each its two corners and the way it faces)
  const K = 39.2, H = 1.12 * K, R = 0.56 * K, xn = 1.1, xN = 1.9, xb = 2.26, zb = 0.39, zf = 2.71, zt = 2.24, Ha = 0.54 * K, Hi = 0.77 * K;
  const TI = xn + SITE_TH / CK, TO = 3 - TI, TF = 1.5 - TI;   // (the towers' inner sides: in line with the nave walls' inner faces; the front between them)
  const T = 1.74 * K, st = siteStage(e), ruin = st && st.ruin, y = st ? T * st.rise : 1e3, up = h => !st ? h : ruin ? h * st.rise : Math.min(h, y), whole = h => !st || (ruin ? !st.jag : y >= h), { aisle: AISLE, nave: NAVE, caps } = CATH_LAY, CAP = k => caps[k];
  const sc = st ? siteScaffold(st, S0, [0.17, 0.3, 2.83, 3.78], T * CK, CATH_LAY.strike, darken) : null; if (sc) sc(true); if (st && !ruin && y <= 0) { sc(false); return MON_H; }
  const roofed = when => !st || (!st.bare(when) && (ruin || st.p >= when));
  // (a roof, dropped in whole; key: a broken one's picture is kept by it, one each)
  const roof = (when, draw, key = when) => sitePiece(st, ruin ? key : when, draw);
  // a part of it: the finished art, or its walls as far as they stand
  const part = (b, h, art, o = {}) => { const R = o.R || 0, on = !o.roof || roofed(o.roof); if (whole(h + R) && on) art(); else if (up(h + R) > 1) siteShell(S, b, up(h + R), { H: h, L: MON.L, Rt: MON.R, cap: '#ece4d2', skin: (F, W, H, tall) => { const [G, h] = tall(8 / CK); faceStones(G, W, h, null, W | 0, darken, 8 / CK, 13 / CK); }, bare: true, jag: st.jag, th: SITE_TH / CK, ...o }, darken, art); };
  // its buttresses, at the near side (s 1) and the far one (-1): a stepped post, a pinnacle on it once it's up, and a
  // straight-topped arch flying over the aisle's roof to the nave
  const BAYS = [0.44, 0.88, 1.325, 1.77], flying = !st || (ruin ? !st.jag : y > 27.5), arching = !st || (ruin ? !st.jag : y > 21.6), arched = !st || ruin ? 40.5 : Math.min(y, 40.5), tip = arched >= 40.5 ? 1 : Math.max(0, (arched - 27.5) / 13), near = (u, s) => s > 0 ? u : 3 - u;
  const arch3 = (v, s) => { const k = s < 0 ? 0.052 : 0.036, a = xb + 0.03, n = 8, far = arched >= 36.6 ? 1 : Math.asin((arched - 21) / 15.6) * 2 / Math.PI, q0 = s < 0 ? 0.105 : 0, ts = Array.from({ length: n + 1 }, (_, i) => q0 + (far - q0) * i / n),   // (far: how far over it's built — past that it would be all outline; q0: a far one from its post's near face)
    X0 = q => near(a + (xN - a) * q, s), hi = q => Math.min(arched, 26.2 + 14.2 * q), lo = q => Math.min(arched, 21 + 15.6 * Math.sin(q * Math.PI / 2)), side = [...ts.map(q => S(X0(q), v + k, hi(q))), ...ts.slice().reverse().map(q => S(X0(q), v + k, lo(q)))];
    if (far < q0 + 0.12) return;
    // (a far one, three faces: its underside in shade, the level top it's built up to, its side)
    if (s < 0) { const F = ts.map(q => S(X0(q), v + k, lo(q))), B = ts.map(q => S(X0(q), v - k, lo(q))); let m = 1; while (m <= n && (F[m][0] - F[m - 1][0]) * (B[m][1] - F[m][1]) - (F[m][1] - F[m - 1][1]) * (B[m][0] - F[m][0]) > 0) m++;   // (m: where it turns out of sight)
      const q = Math.max(q0, (arched - 26.2) / 14.2), faces3 = [[[...F.slice(0, m), ...B.slice(0, m).reverse()], '#968c78'], ...(arched < 40.5 ? [[[S(X0(q), v + k, arched), S(X0(far), v + k, arched), S(X0(far), v - k, arched), S(X0(q), v - k, arched)], '#f3ecdc']] : []), [side, MON.L]];
      for (const [p] of faces3) ink(p, 2.2); for (const [p, c] of faces3) bpoly(p, dk(c)); return; }   // (bold round the outside, no lines between its faces)
    bpoly(side, dk(MON.L));   // (the far one's top: edge-on)
    const at = [0, ...(arched < 40.5 ? [Math.min(far, Math.max(0, (arched - 26.2) / 14.2))] : []), far], up2 = [...at.map(q => S(X0(q), v + k, hi(q))), ...at.slice().reverse().map(q => S(X0(q), v - k, hi(q)))], m = at.length; bpoly(up2, dk('#f3ecdc')); ink([...up2.slice(m).reverse(), ...side.slice(n, 2 * n + 2)], 1.1, false); };
  const post = (v, s) => { const w = 0.062, x0 = xb - 0.01, xo = xb + 0.19, xm = xb + 0.11, h1 = 11.5, h2 = 15.5, top = 27.5, F = (x, h) => S(near(x, s), v + w, h), B = (x, h) => S(near(x, s), v - w, h);
    const h = flying ? top : ruin ? top * st.rise * (0.55 + 0.6 * tileHash(v * 100 | 0, 3 + s, e.id | 0)) : Math.min(top, y); if (h < 1.5) return;
    const pr = h <= h1 ? [[xo, 0], [xo, h]] : [[xo, 0], [xo, h1], ...(h <= h2 ? [[xo + (xm - xo) * (h - h1) / (h2 - h1), h]] : [[xm, h2], [xm, h]])], e1 = pr[pr.length - 1];
    bpoly([F(x0, 0), ...pr.map(q => F(...q)), F(x0, h)], dk(MON.L));
    if (s > 0) { for (let i = 0; i + 1 < pr.length; i++) bpoly([F(...pr[i]), F(...pr[i + 1]), B(...pr[i + 1]), B(...pr[i])], dk(i === 1 ? MON.trim : MON.R)); siteSoft(pr.map(q => F(...q))); if (h > h1) siteSoft([F(...pr[1]), B(...pr[1])]); }
    else { bpoly([F(x0, 0), F(x0, h), B(x0, h), B(x0, 0)], dk(MON.R)); siteSoft([F(x0, 0), F(x0, h)]); }
    bpoly([F(x0, h), F(...e1), B(...e1), B(x0, h)], dk('#ece4d2')); if (!flying) siteInk(s > 0 ? [F(x0, h), F(...e1), B(...e1)] : [F(...e1), F(x0, h), B(x0, h)], 0.9);
    ink(s > 0 ? [F(x0, 0), F(xo, 0), ...pr.map(q => B(...q)), B(x0, h), F(x0, h)] : [F(xo, 0), F(x0, 0), B(x0, 0), B(x0, h), B(...e1), ...pr.slice().reverse().map(q => F(...q))], 1.2);
    if (flying) { const p = 0.082, cx = near((x0 + xm) / 2, s), A = S(cx, v, top + 9 * tip), l = S(cx - p, v + p, top), f = S(cx + p, v + p, top), r = S(cx + p, v - p, top), all = artHull([A, l, f, r, S(cx - p, v - p, top)]); bpoly(all, dk('#ece4d2')); bpoly([A, f, l], dk(MON.trim)); bpoly([A, r, f], dk('#a89f8b')); ink(all, 1.2);   // (all: low yet, its foot's far corner shows behind it)
     } };
  // the far side: out of sight behind the finished church, seen while it goes up or stands broken
  if (st) { const xf = 3 - xb, r = [zb - 0.02, zt]; for (const v of BAYS) post(v, -1); part([xf, zb, xn, zt], Ha, () => box(xf, zb, xn, zt, 0, Ha, 3), { roof: AISLE });
    { const q = [S(xn, r[0], Hi + 1.6), S(xn, r[1], Hi + 1.6), S(xf - 0.045, r[1], Ha + 0.6), S(xf - 0.045, r[0], Ha + 0.6)]; roof(AISLE, () => slope(...q, tc, 0, 2)); } if (arching) for (const v of BAYS) arch3(v, -1); }
  // the towers; the far one first: the whole church stands in front of it
  const tw = (cx, k) => { const cz = 2.5, r = 0.29, u0 = cx - r, u1 = cx + r, v0 = cz - r, v1 = cz + r; part([u0, v0, u1, v1], T, () => { box(u0, v0, u1, v1, 0, T, 7); for (const w of [wallOf('v', v1, u0, u1, 0, T), wallOf('u', u1, v0, v1, 0, T)]) { band(w, 18, 2); band(w, 39.2, 2); if (!w.lit && cx < 1.5) continue; open(w, w.W / 2, 7, 47.8, 9.2, '#2a211c'); open(w, w.W / 2, 4, 26, 7.4, '#2a211c'); if (w.lit) open(w, w.W / 2, 4.3, 4.6, 7.2, '#2a211c'); } }, { roof: CAP(k) });
    if (!whole(T)) return;
    { const o = 0.028, a = [S(u0 - o, v1 + o, T - 2.4), S(u1 + o, v1 + o, T - 2.4), S(u1 + o, v0 - o, T - 2.4)], O = [S(u0 - o, v0 - o, T), S(u1 + o, v0 - o, T), S(u1 + o, v1 + o, T), S(u0 - o, v1 + o, T)], n = 0.09, I = [S(u0 + n, v0 + n, T), S(u1 - n, v0 + n, T), S(u1 - n, v1 - n, T), S(u0 + n, v1 - n, T)];
      bpoly([a[0], a[1], O[2], O[3]], dk(MON.trim)); bpoly([a[1], a[2], O[1], O[2]], dk(MON.trimR)); if (roofed(CAP(k))) bpoly(O, dk('#c9c0ac')); else { for (let i = 0; i < 4; i++) bpoly([O[i], O[(i + 1) % 4], I[(i + 1) % 4], I[i]], dk('#ece4d2')); siteSoft([...I, I[0]]); ink(O, 1.1); } ink([...a, O[1], O[0], O[3]], 1.1); }
    // (the corner stones grow up first, the spire then drops in between them; broken, they go together)
    const left = st && !ruin ? st.up(CATH_LAY.pins, 'grow') : 0, pn = (a, b) => { const k = r - 0.03, g = left == null ? 0 : 1 - left; if (g > 0.03) pinnacle(cx + a * k, cz + b * k, T, 2.7 * g, 0.05, 7.8 * g); }, back = () => { pn(-1, -1); pn(1, -1); pn(-1, 1); }; if (!ruin) back();
    sitePiece(st, CAP(k), () => { if (ruin) back();
    { const A = S(cx, cz, T + 0.86 * K), B = oct([cx, cz], 0.285, T); for (const [i, j, x, y] of facets) { if (x + y < -0.8) continue; const q = [A, B[i], B[j]], s = (x - y) * 0.707; bpoly(q, dk(tc)); bpoly(q, s < -0.3 ? blt(0.1) : bsh(0.04 + Math.max(0, s + 0.3) * 0.2)); if (x + y > 0 && !shapeOnly()) { X.save(); X.strokeStyle = 'rgba(0,0,0,0.22)'; X.lineWidth = 0.9; X.beginPath(); for (let n = 1; n < 6; n++) { X.moveTo(...bmix(A, B[i], n / 6)); X.lineTo(...bmix(A, B[j], n / 6)); } X.moveTo(...A); X.lineTo(...B[i]); X.moveTo(...A); X.lineTo(...B[j]); X.stroke(); X.restore(); } } ink(artHull([A, ...B])); finial2(A); }
    if (ruin) pn(1, 1); }); if (!ruin) pn(1, 1); };
  tw(TI - 0.29, 0);
  // The front's doorway, open while it's built — the ground and the nave's far side seen through it, so what stands in front
  // is drawn round it (past) — till its door is let down in it, as a gate's.
  const DW = 12.5, DS = 16.6, HEAD = DS + DW * 0.866, shut = !st || ruin ? 1 : Math.max(0, Math.min(1, (st.p - CATH_LAY.door[0]) / (CATH_LAY.door[1] - CATH_LAY.door[0])));
  const way = shut < 1 && (() => { const a = DW / 2, side = [[a, 0], [a, DS], ...[1, 2, 3].map(i => { const q = i * Math.PI / 12; return [2 * a * Math.cos(q) - a, DS + 2 * a * Math.sin(q)]; }), [0, HEAD]].filter(q => !q[1] || q[1] < y - 0.01), on = (s, z = zf) => side.map(([x, h]) => S(1.5 + s * x / U, z, h)), L = on(-1), Rs = on(1).reverse();
    const k = y <= DS ? a : Math.sqrt(Math.max(0, 4 * a * a - (y - DS) ** 2)) - a, B = zf - 0.11, top = y < HEAD ? [S(1.5 - k / U, zf, y), S(1.5 - k / U, B, y), S(1.5 + k / U, B, y), S(1.5 + k / U, zf, y)] : [];   // (its head not closed yet: a way through the wall's top)
    return { L, Rs, top, all: [...L, ...top, ...Rs], round: g => [boff(L[0], 0, 3), ...L, ...(top.length ? [top[0], top[1], boff(top[1], 0, -g), boff(top[2], 0, -g), top[2], top[3]] : []), ...Rs, boff(Rs[Rs.length - 1], 0, 3)], jamb: [...L, ...top.slice(0, 1), ...top.slice(1, 2), ...on(-1, zf - 0.11).reverse()], edge: on(-1, zf - 0.11) }; })();
  const past = (draw, g = 2) => { if (!way) { draw(); return; } X.save(); X.beginPath(); X.rect(-1e4, -1e4, 2e4, 2e4); way.round(g).forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.closePath(); X.clip('evenodd'); draw(); X.restore(); };
  if (way) { const xs = way.all.map(q => q[0]), ys = way.all.map(q => q[1]), l = Math.min(...xs) - 1, o = Math.min(...ys) - 1, h = Math.min(y, H), P = (u, v) => S(TI, zb + (zf - zb) * u, v * H), W = (zf - zb) * HALF_TW * 1.12, v = h / H; X.save();   // (its stones: the shell's own, laid at the full height — fitted to h they'd shift as it rises)
    X.beginPath(); X.rect(l, o, Math.max(...xs) + 1 - l, Math.max(...ys) - o); X.clip(); { const q = [P(0, 0), P(1, 0), P(1, v), P(0, v)]; bpoly(q, dk(MON.R)); bpath(q); X.clip(); faceStones(P, W, H, null, W | 0, darken, 8 / CK, 13 / CK); siteSoft([P(0, 0), P(1, 0)]); } X.restore();
    if (roofed(NAVE)) { X.save(); bpath(way.all); X.clip(); bpoly(way.all, bsh(0.5)); X.restore(); } }
  const leaves = w => { if (!way) return; X.save(); bpath(way.all); X.clip(); bpoly(way.jamb, dk('#a89d88')); siteSoft([...way.edge, ...way.top.slice(1, 2)]);
    if (shut > 0) { X.translate(0, -(1 - shut) * HEAD * CK); const d = open(w, w.W / 2, DW, 0, DS, MON.door, { frame: 0 }); X.strokeStyle = bsh(0.45); X.lineWidth = 1; X.beginPath(); X.moveTo(...w.P(0.5, 0)); X.lineTo(...w.P(0.5, HEAD / w.H)); X.stroke(); ink(d, 0.9); } X.restore();
    if (shut < 0.97) ink([way.L[0], way.edge[0]], 0.9, false);
    if (way.top.length) { ink([...way.L, way.top[0], way.top[1]], 0.9, false); ink([way.top[2], way.top[3], ...way.Rs], 0.9, false); } else ink([...way.L, ...way.Rs], 0.9, false); };
  const rising = st && !ruin && !whole(H + R);
  // the nave: its upper windows, its roof
  past(() => {
  X.save(); X.beginPath(); X.rect(S(TI, zf)[0], sy - 400, 800, 800); X.clip();   // (its front corner is inside the far tower)
  if (rising) { X.save(); const h = Math.min(y, H), p = S(TI, zf, h), q = S(1.1, 2.21, y); bpath([p, boff(S(TI, 2.21, h), -1, 0), boff(S(TI, 2.21, y), -1, 0), q, [q[0], q[1] - 400], [q[0] + 800, q[1] - 400], [q[0] + 800, p[1] + 400], [p[0], p[1] + 400]]); X.clip(); }   // (the far tower's side is its wall there)
  part([xn, zb, xN, zf], H, () => { const w = wallOf('u', xN, zb, zf, 0, H); faceStones(w.P, w.W, H, MON.R, e.id + 1, darken, 6.4 / CK, 10 / CK); for (const z of [0.66, 1.103, 1.547, 1.99]) open(w, (zf - z) * U, 5.7, 34, 2.9, MON.glass, { frame: 1 }); bpoly([S(xN, zb, H), S(xN, zf, H), S(xN, zf, H - 4), S(xN, zb, H - 4)], eaveShade(0.3)); }, { end: 'z1', R, roof: NAVE }); if (rising) { X.restore(); ink([S(TI, 2.79, y), S(TI, 2.21, y), ...(y > H + 2.6 ? [S(TI, 2.21, H + 2.6)] : [])], 1.3, false); } roof(NAVE, () => roofV(xn, xN, zb, zf, H, R, tc, zb, false, 0.045)); X.restore(); }, 0);
  // the side aisle under its lean-to
  part([xN, zb, xb, zt], Ha, () => { const w = wallOf('u', xb, zb, zt, 0, Ha); faceStones(w.P, w.W, Ha, MON.R, e.id + 3, darken, 6.4 / CK, 10 / CK); for (const z of [0.66, 1.103, 1.547, 1.99]) open(w, (zt - z) * U, 5.8, 4.7, 7.4, MON.glass); bpoly([S(xb, zb, Ha), S(xb, zt, Ha), S(xb, zt, Ha - 4), S(xb, zb, Ha - 4)], eaveShade(0.3)); ink([S(xb, zt, 0), S(xb, zb, 0), S(xb, zb, Ha)], 1.3, false); }, { roof: AISLE }); { const q = [S(xN, zb - 0.02, Hi + 1.6), S(xN, zt, Hi + 1.6), S(xb + 0.045, zt, Ha + 0.6), S(xb + 0.045, zb - 0.02, Ha + 0.6)]; roof(AISLE, () => slope(...q, tc, 0.2, 2), AISLE + 0.03); }   // (a key each: a broken roof's picture is kept by it)
   
  // the arches' shade on the aisle's roof: each point carried back along it (-v, off the light) by its height over it
  if (!st || (!ruin && arched >= 40.5 && st.p > AISLE + 0.07)) { const a = xb + 0.03, X0 = q => a + (xN - a) * q, on = q => Ha + 0.6 + (Hi + 1 - Ha) * (xb + 0.045 - X0(q)) / (xb + 0.045 - xN), cast = (q, v, h) => S(X0(q), Math.max(zb - 0.02, v - 1.2 * Math.max(0, h - on(q)) / K), on(q)), ts = [0.06, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 1];
    for (const v of BAYS) bpoly([...ts.map(q => cast(q, v + 0.036, 21 + 15.6 * Math.sin(q * Math.PI / 2))), ...ts.slice().reverse().map(q => cast(q, v - 0.036, 26.2 + 14.2 * q))], bsh(0.28)); }
  for (const v of BAYS) { if (arching) arch3(v, 1); post(v, 1); }
  // the front between them: door, rose, gable
  if (rising) past(() => { const u0 = TI, u1 = TO, W = (u1 - u0) * U, c = 4.2, gy = H + R * (1 - TF / 0.4), A = H + R, h = y + c * Math.max(0, (y - gy) / (A - gy)), d = zf + 0.04 * Math.max(0, Math.min(1, (h - gy + 1) / 4)),   // (d: its stone edge, out in front of the wall under it)
      top = a => Math.min(h, A + c - R * Math.abs(a - 1.5) / 0.4), f = Math.min(TF, 0.4 * (A + c - h) / R), l = 1.5 - f, q = 1.5 + f, B = d - 0.05 - 0.06 * f / TF;   // (B: its back edge, as thick as the finished one's by the time it's up)
    const E = (a, z = d) => S(a, z, top(a)), rim = [E(u1), ...(f < TF ? [E(q), E(l)] : []), E(u0)], face = [S(u0, zf, 0), S(u1, zf, 0), E(u1, zf), ...(f < TF ? [E(q, zf), E(l, zf)] : []), E(u0, zf)], w = { P: fv(zf, u0, u1, 0, A), W, H: A, lit: true };
    bpoly(face, dk(MON.L)); X.save(); bpath(face); X.clip(); faceStones(w.P, W, A, MON.L, e.id + 9, darken, 6.4 / CK, 10 / CK); portal(w, W / 2, DW, DS); rose(w, W / 2, 41.3, 6 * CK);
    X.restore(); siteSoft([face[0], E(u0, zf)]); X.save(); bpath([S(u0, d, gy - 9), S(u1, d, gy - 9), ...rim]); X.clip(); const lo = [S(u0, d, gy - 1), S(1.5, d, A - 1), S(u1, d, gy - 1)]; bpoly([...lo, ...lo.slice().reverse().map(p => boff(p, 0, 2.2))], bsh(0.2)); bpoly([...lo, S(u1, d, A + 40), S(u0, d, A + 40)], dk(MON.trim)); siteSoft(lo); X.restore();
    if (f < TF) bpoly([E(q), E(u1), S(u1, B, top(u1)), S(q, B, h)], dk('#f6f0e2'));
    const cap = [S(l, d, h), S(q, d, h), S(q, B, h), S(l, B, h)]; bpoly(cap, dk('#ece4d2')); siteSoft([cap[0], cap[1]]);
    ink([face[0], face[1]], 1.3, false); ink(f < TF ? [E(u0), cap[0], cap[3], cap[2], S(u1, B, top(u1))] : [cap[3], cap[2]], 1.2, false); if (f < TF) { siteSoft([E(q), E(u1)]); ink([cap[2], cap[1]], 0.8, false); } 
    if (top(u0) > y - 0.5) ink([S(u0, 2.79, y), S(u0, B, y)], 1.2, false); });   // (level with the tower: its rim runs on by the wall's top)
  else past(() => { const u0 = TI, u1 = TO, w = wallOf('v', zf, u0, u1, 0, H), gy = H + R * (1 - TF / 0.4), full = whole(H + R), J = st && st.jag ? Math.min(up(H + R), 2 + 0.4 * (H + R) * (1 - st.jag.k)) : 0, hAt = a => { const g = H + R * (1 - Math.abs(a - 1.5) / 0.4); if (full) return g; const l = zf - zb, b = a - 1.1; return Math.max(1.2, Math.min(g, up(H + R) - (J && J * (0.7 * ruinNoise(l * 2.6, b * 2.6, st.jag.seed) + 0.3 * ruinNoise(l * 8, b * 8, st.jag.seed + 7))))); }, flat = 0.4 * Math.max(0, 1 - (up(H + R) - H) / R), xs = full ? [u1, 1.5, u0] : J ? Array.from({ length: 13 }, (_, i) => u1 + (u0 - u1) * i / 12) : flat < TF ? [u1, 1.5 + flat, 1.5 - flat, u0] : [u1, u0], P = [S(u0, zf, 0), S(u1, zf, 0), ...xs.map(a => S(a, zf, hAt(a)))];
    if (!full) { const c = [...xs.map(a => S(a, zf, hAt(a))), ...xs.slice().reverse().map(a => S(a, zf - 0.07, hAt(a)))]; bpoly(c, dk('#ece4d2')); ink(c, 1); }
    bpoly(P, dk(MON.L)); X.save(); bpath(P); X.clip(); const W2 = { P: fv(zf, u0, u1, 0, H + R), W: w.W, H: H + R, lit: true }; faceStones(W2.P, w.W, H + R, MON.L, e.id + 9, darken, 6.4 / CK, 10 / CK); portal(W2, w.W / 2, DW, DS); rose(W2, w.W / 2, 41.3, 6 * CK); X.restore(); siteSoft([S(u0, zf, 0), S(u0, zf, hAt(u0))]); ink([P[0], P[1]], 1.3, false); if (!full) ink(P.slice(2), 1.2, false);
    // (its stone edge: runs into both towers, so no ink at its ends; its right slope's top shows. It goes up, and breaks, with the gable under it)
    if (full || up(H + R) > gy - 1) { const top = full ? null : Array.from({ length: 41 }, (_, i) => { const a = u0 - 0.02 + (u1 - u0 + 0.04) * i / 40, g = H + R * (1 - Math.abs(a - 1.5) / 0.4), h = hAt(a); return S(a, zf + 0.04, J ? (h < g - 0.3 ? h : g + 9) : Math.min(g + 9, up(H + R))); });
      X.save(); if (top) { bpath([...top, S(u1 + 0.02, zf, 0), S(u0 - 0.02, zf, 0)]); X.clip(); }
      const c = 4.2, z = zf + 0.04, E = (a, h, d = z) => S(a, d, (a === 1.5 ? H + R : gy) + h), lo = [E(u0, -1), E(1.5, -1), E(u1, -1)], hi = [E(u0, c), E(1.5, c), E(u1, c)], bk = [E(1.5, c, z - 0.05), E(u1, c, z - 0.05)];
      bpoly([...lo, ...lo.slice().reverse().map(q => boff(q, 0, 2.2))], bsh(0.2)); bpoly([hi[1], hi[2], bk[1], bk[0]], dk('#f6f0e2')); bpoly([...lo, ...hi.slice().reverse()], dk(MON.trim)); X.save(); X.beginPath(); X.rect(lo[0][0], lo[1][1] - 60, 200, 200); X.clip(); siteSoft(lo); siteSoft([hi[1], hi[2]]); ink([hi[0], hi[1], bk[0], bk[1]], 1.2, false); if (top) { bpath([...lo, bk[1], bk[0], hi[1], hi[0]]); X.clip(); ink(top, 2, false); } X.restore(); X.restore(); } });
  leaves(wallOf('v', zf, TI, TO, 0, H + R));
  tw(TO + 0.29, 1); if (sc) sc(false);
  return MON_H;
}
