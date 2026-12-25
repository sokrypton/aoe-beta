// ---- The 2D art's shaded rigs (viewer-only): horse, ox and cart, sheep, bear, ram, dragon — called from render-units.js ----
// Several shapes that make one body, shaded and outlined as one. A shape: ellipses (what blob returns) or a tube; its rays run
// from inside it out to its edge, all the way round: [origin, edge point].
// (called thousands of times a rig built: its shapes laid out once as plain numbers — artPrims — then a bare loop)
const artPrims = S => { const o = []; for (const b of S) if (b.tube) for (const [x0, y0, r0, x1, y1, r1] of b.tube) { const dx = x1 - x0, dy = y1 - y0; o.push({ t: true, x: x0, y: y0, r: r0, dx, dy, l: dx * dx + dy * dy || 1e-9, dr: r1 - r0 }); }
  else o.push({ t: false, x: b.c[0], y: b.c[1], r: b.r1, dx: Math.cos(b.rot), dy: Math.sin(b.rot), l: b.r2, dr: 0 }); return o; };
function artIn(S, x, y){ for (let i = 0; i < S.length; i++) { const b = S[i], px = x - b.x, py = y - b.y;
    if (b.t) { const u = Math.max(0, Math.min(1, (px * b.dx + py * b.dy) / b.l)), q = b.r + b.dr * u, ax = px - b.dx * u, ay = py - b.dy * u; if (ax * ax + ay * ay < q * q) return true; }
    else { const u = (px * b.dx + py * b.dy) / b.r, v = (py * b.dx - px * b.dy) / b.l; if (u * u + v * v < 1) return true; } } return false; }
function artTubeShape(k, pts, r){ const s = pts.map(q => k.P(...q)), n = s.length, R = i => Array.isArray(r) ? r[i] : r, rays = [];
  const T = s.map((_, i) => { const a = s[Math.max(0, i - 1)], b = s[Math.min(n - 1, i + 1)]; return Math.atan2(b[1] - a[1], b[0] - a[0]); }), ray = (i, a) => rays.push([s[i], [s[i][0] + R(i) * Math.cos(a), s[i][1] + R(i) * Math.sin(a)]]);
  for (let i = 1; i < n - 1; i++) ray(i, T[i] - Math.PI / 2); for (let q = 0; q <= 24; q++) ray(n - 1, T[n - 1] - Math.PI / 2 + q / 24 * Math.PI);
  for (let i = n - 2; i > 0; i--) ray(i, T[i] + Math.PI / 2); for (let q = 0; q <= 24; q++) ray(0, T[0] + Math.PI / 2 + q / 24 * Math.PI);
  return { rays, tube: s.slice(1).map((b, i) => [...s[i], R(i), ...b, R(i + 1)]) }; }
function artBodyShape(bs){ const S = artPrims(bs), c = [0, 1].map(i => bs.reduce((a, b) => a + b.c[i], 0) / bs.length), N = 72;
  return { parts: bs, rays: Array.from({ length: N }, (_, i) => { const a = i / N * 2 * Math.PI, ux = Math.cos(a), uy = Math.sin(a); let lo = 0, hi = 60; for (let q = 0; q < 14; q++) { const m = (lo + hi) / 2; if (artIn(S, c[0] + ux * m, c[1] + uy * m)) lo = m; else hi = m; } return [c, [c[0] + ux * lo, c[1] + uy * lo]]; }) }; }
// its shaded side: between its edge and the edge of all of `of` moved up toward the light by w — one ring, thinning to nothing
function artShade(k, S, of, d, grp, w, col = ART_HIDE){ const all = artPrims(of.flatMap(b => b.parts || [b])), wx = ART_L[0] * w, wy = ART_L[1] * w, n = S.rays.length;
  let f = S.rays.map(([o, e]) => { for (let q = 0; q <= 16; q++) { const u = q / 16; if (!artIn(all, o[0] + (e[0] - o[0]) * u + wx, o[1] + (e[1] - o[1]) * u + wy)) { let lo = Math.max(0, u - 1 / 16), hi = u; for (let z = 0; z < 6; z++) { const m = (lo + hi) / 2; if (artIn(all, o[0] + (e[0] - o[0]) * m + wx, o[1] + (e[1] - o[1]) * m + wy)) lo = m; else hi = m; } return lo; } } return 1; });
  for (let q = 0; q < 3; q++) f = f.map((v, i) => (f[(i + n - 1) % n] + 2 * v + f[(i + 1) % n]) / 4);
  // (drawn only where it has some width: a stretch of none still shows as a hairline)
  const px = S.rays.map(([o, e], i) => Math.hypot(e[0] - o[0], e[1] - o[1]) * (1 - f[i])), on = px.map(v => v > 0.35); if (!on.some(v => v)) return;
  const i0 = on.findIndex((v, i) => v && !on[(i + n - 1) % n]), runs = []; let run = null;
  for (let q = 0; q < n; q++) { const i = ((i0 < 0 ? 0 : i0) + q) % n; if (!on[i]) { run = null; continue; } if (!run) runs.push(run = [(i + n - 1) % n]); run.push(i); } for (const c of runs) c.push((c[c.length - 1] + 1) % n);
  const edge = i => { const [o, e] = S.rays[i], l = Math.hypot(e[0] - o[0], e[1] - o[1]) || 1, u = 1 + 0.07 / l; return [o[0] + (e[0] - o[0]) * u, o[1] + (e[1] - o[1]) * u]; }, inner = i => { const [o, e] = S.rays[i]; return [o[0] + (e[0] - o[0]) * f[i], o[1] + (e[1] - o[1]) * f[i]]; };
  const polys = runs.map(c => c.map(edge).concat(c.slice(1, -1).reverse().map(inner)));
  k.add(col, d, () => { for (const ps of polys) { X.moveTo(...ps[0]); for (const q of ps.slice(1)) X.lineTo(...q); X.closePath(); } }, grp, false); }
// a part that grows out of a body: outlined only where its edge is clear of it
function artGrow(pt, S, of){ const all = artPrims(of.flatMap(b => b.parts || [b])), n = S.rays.length, out = S.rays.map(([, e]) => !artIn(all, e[0], e[1])); if (out.every(v => v)) return;
  const i0 = out.findIndex((v, i) => v && !out[(i + n - 1) % n]); pt.strokePath = () => { if (i0 < 0) { X.moveTo(0, 0); return; } let on = false; for (let q = 0; q < n; q++) { const i = (i0 + q) % n; if (!out[i]) { on = false; continue; } const e = S.rays[i][1]; if (on) X.lineTo(...e); else { X.moveTo(...e); on = true; } } }; }
// a ring's far side: the arc of it turned from the light, a line along its outer edge
function artRing(k, pts, ctr, r, d, grp){ const c = k.P(...ctr), far = pts.slice(0, -1).map(q => { const s = k.P(...q); return ((s[0] - c[0]) * ART_L[0] + (s[1] - c[1]) * ART_L[1]) > 0; }), n = far.length;
  const i0 = far.findIndex((f, i) => f && !far[(i + n - 1) % n]); if (i0 < 0) return; const run = []; for (let i = 0; i < n && far[(i0 + i) % n]; i++) run.push(pts[(i0 + i) % n]);
  if (run.length > 1) { const t = k.tube(ART_HIDE, run, r, grp); t.d = d; t.outline = false; } }
function artCartRig2D(h, pose, tc){
  const k = projKit(h), { tube, blob } = k, kc = 1.32, R = r => r * kc, Wr = pose.wreck, age = Wr ? Wr.age : 0, grey = !!(Wr && Wr.weathered);
  const cl = v => Math.max(0, Math.min(1, v)), fall = (a, d) => Wr ? (grey ? 1 : cl((age - a) / d) ** 2) : 0;
  const bump = (a, d, amp) => Wr && !grey && age > a && age < a + d ? amp * Math.sin((age - a) / d * Math.PI) : 0;
  const G = c => grey ? '#8a826f' : c, TC = grey ? '#8f877a' : tc, shift = [-CART_RECENTER, 0, 0];
  const WR = 7.4, y0 = R(WR - 1.2), y1 = R(WR - 1.2 + 7.6), w = 5, L = 9, t = 0.9, jog = pose.step != null ? R(0.25) * Math.abs(Math.sin(2 * Math.PI * pose.step * 2)) : 0;
  // the bed rides the axle; drops when the wheels go
  const bedY = jog - (y0 - R(0.6)) * fall(280, 300) + bump(580, 220, R(0.5)), bedRx = 0.06 * fall(280, 300);
  const mB = p => addV(addV(cartRot(p, 'x', bedRx), [0, bedY, 0]), shift), mb = (x, y, z) => mB([x, y, z]);
  box2D(k, mb, G('#6e5138'), G('#4a3826'), R(-L), y0 - R(1), R(-w), R(L), y0, R(w));                       // floor
  const tw = (Math.PI / 2) * fall(600, 450) - bump(1050, 200, 0.07);                                            // the walls fall open about their bottom edges
  for (const [a0, b0, a1, b1, ax_, sg] of [[-L, -w, L, -w + t, 'x', -1], [-L, w - t, L, w, 'x', 1], [-L, -w, -L + t, w, 'z', -1], [L - t, -w, L, w, 'z', 1]]) {
    const o = ax_ === 'x' ? [0, y0, R(sg > 0 ? w : -w)] : [R(sg > 0 ? L : -L), y0, 0], rot = ax_ === 'x' ? ['x', sg * tw] : ['z', -sg * tw];
    const mw = (x, y, z) => mB(addV(o, cartRot([x - o[0], y, z - o[2]], rot[0], rot[1]))), wd = box2D(k, mw, TC, G('#b48c58'), R(a0), 0, R(b0), R(a1), y1 - y0, R(b1));
    // (its inside in shade; outside, a band of it along the foot)
    for (const f of [1, -1]) { const c = R(ax_ === 'x' ? ((sg * f > 0) ? b1 : b0) : ((sg * f > 0) ? a1 : a0)), pt = (u, y) => ax_ === 'x' ? mw(R(u ? a1 : a0), y, c) : mw(c, y, R(u ? b1 : b0)), O0 = pt(0, 0), n = (ax_ === 'x' ? mw(R(a0), 0, c + sg * f) : mw(c + sg * f, 0, R(b0))).map((v, i) => v - O0[i]);
      if (k.faces(n) > 0.02) artPoly(k, [pt(0, 0), pt(1, 0), pt(1, (y1 - y0) * (f > 0 ? 0.3 : 1)), pt(0, (y1 - y0) * (f > 0 ? 0.3 : 1))].map(q => k.P(...q)), wd + 0.0009, 'cart', ART_HIDE); }
  }
  if (pose.load) { // a big fat sack heaped high over the rim, its neck tied off on top; it slumps out as the walls fall
    const sf = cl((age - 650) / 500), iL = L - t - 0.35, iW = w - t - 0.3, up = 7.4, sp = [R(7) * sf, y1 - (y1 - y0 - R(4)) * sf, R(3.5) * sf];
    const ms = (x, y, z) => mB(addV(sp, cartRot([x, y, z], 'z', -0.5 * sf))), sack = G('#cdb98c');
    const belly = blob(sack, ms, 0, 0, 0, R(iL), R(up) * (1 - 0.2 * sf), R(iW), 'cart'); artCrescent(k, belly, belly.pt.d, 'cart', 0.5, ART_HIDE);                          // the belly
    // the gathered neck, its tie and its tuft, each just over the last (they sit on the belly's top: sorted by their own
    // depths, from some sides the neck went under the belly and the tie with it)
    const neck = blob(sack, ms, -R(0.5), R(up - 0.2), 0, R(2), R(2), R(1.8), 'cart'), nd = neck.pt.d = belly.pt.d + 0.01; artCrescent(k, neck, nd, 'cart', 0.4, ART_HIDE);
    // the cord round it: its far half under the neck, its near half over it (a whole ring over it read as painted on)
    { const cx = -R(0.4), cy = R(up - 1.2), r = R(1.7), dp = q => k.depth(q[0], q[2]), c0 = dp(ms(cx, cy, 0));
      const th = Math.atan2(dp(ms(cx, cy, r)) - c0, dp(ms(cx + r, cy, 0)) - c0);   // the angle round it that faces us
      for (const [a0, d] of [[th + Math.PI / 2, nd - 0.001], [th - Math.PI / 2, nd + 0.001]])
        tube(G('#8b5a2b'), Array.from({ length: 7 }, (_, i) => { const a = a0 + i / 6 * Math.PI; return ms(cx + r * Math.cos(a), cy, r * Math.sin(a)); }), R(0.45), 'cart').d = d; }
    litBall(k, sack, ms, -R(0.7), R(up + 1.7), 0, R(1.4), R(1.3), R(1.5), nd + 0.002, 'cart');                // the tuft above the tie
  }
  for (const s of [-1, 1]) { // spoked wheels, each hinged at its outer rim: rolling alive, tipping off in the wreck
    const kk = s > 0 ? 1 : 0, tw2 = (Math.PI / 2) * fall(600 + kk * 70, 320) - bump(920 + kk * 70, 180, 0.08), cz = s * R(w + 1.2);
    const mw = (x, y, z) => addV(addV([0, 0, cz + s * R(0.6)], cartRot(addV([0, R(WR), -s * R(0.6)], cartRot([x, y, z], 'z', -(pose.roll || 0))), 'x', s * tw2)), shift);
    const wc = G('#5a4630'), wd = k.depth(mw(0, 0, 0)[0], mw(0, 0, 0)[2]);
    const rim = q => Array.from({ length: 33 }, (_, i) => { const a = i / 32 * 2 * Math.PI; return mw(R(q) * Math.cos(a), R(q) * Math.sin(a), 0); });
    tube(wc, rim(WR - 0.75), R(0.95), 'cart').d = wd;
    artRing(k, rim(WR - 0.3), mw(0, 0, 0), R(0.5), wd + 0.0015, 'cart');
    for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3, dx = Math.cos(a) * R(WR - 0.8), dy = Math.sin(a) * R(WR - 0.8); tube(G('#8b6a44'), [mw(-dx, -dy, 0), mw(dx, dy, 0)], R(0.55), 'cart').d = wd - 0.001; }
    { const hub = blob(G('#8b6a44'), mw, 0, 0, 0, R(1.7), R(1.7), R(0.75), 'cart'); hub.pt.d = wd + 0.002; artCrescent(k, hub, wd + 0.003, 'cart', 0.4, ART_HIDE); }                          // the hub
  }
  // The ox: heavy barrel, shoulder hump, stocky legs stepping with the walk, the head low on a thick neck nodding, big
  // horns, the yoke (O: the ox's art px, y down, ×1.2)
  const K = 1.2, O = (x, y, z = 0) => [x * K, (5 - y) * K, z * K], q = v => v * K, coat = G('#8d6b47'), root = [R(L + 13), 0, 0], SHAFT = G('#b08a58'); let neckD = 0, bodyD = 0, tailD = 0, side = null;
  const of = cl((age - 350) / 700), orot = Wr ? (Math.PI / 2.1) * (grey ? 1 : of * of) * (age > 1050 && age < 1350 && !grey ? 1 + 0.07 * Math.sin((age - 1050) / 300 * Math.PI) : 1) : 0;
  const mO = p => addV(addV(addV(root, [0, q(5.4) * Math.sin(Math.min(orot, Math.PI / 2)) * 0.9, 0]), cartRot(p, 'x', -orot)), shift);
  const gait = pose.step != null ? horseGait('walk', pose.step) : { legs: [[0, 0], [0, 0], [0, 0], [0, 0]], bob: 0, nod: 0 };
  const B = gait.bob * 0.6, OB = (x, y, z = 0) => O(x, y - B, z), mo = (x, y, z) => mO([x, y, z]);
  if (grey) oxBones2D(k, (x, y, z) => addV(addV(root, [x, y, z - 13.8]), shift));                              // (rolled onto its side: a body-height over)
  else {
    // which way his left (or right) side and his face look: toward us (> 0) or away — standing or on his side
    const look = v => { const o = mO([0, 0, 0]); return k.faces(mO(v).map((c, i) => c - o[i])); }, ahead = look([1, 0, 0]);
    side = s => look([0, 0, s]);
    const bar = blob(coat, mo, ...OB(0, -6.5), q(8), q(5.4), q(5), 'ox'), bd = bodyD = bar.pt.d;                            // heavy barrel
    const hump = blob(coat, mo, ...OB(3.3, -9.3), q(4.2), q(3), q(4), 'ox'), rump = blob(coat, mo, ...OB(-4, -7), q(4.3), q(4.9), q(4.8), 'ox');
    hump.pt.d = rump.pt.d = bd + 0.0005;                                               // shoulder hump
    [[-5, -2.6], [-4.4, 2.6], [4.4, -2.6], [5, 2.6]].forEach(([x, z], i) => { const [dx, lift] = gait.legs[i], d = dx * 1.3, hy = 3.6 - lift * 0.7;
      const foot = mO(O(x + 0.3 + d, hy - 0.2, z)), fd = k.depth(foot[0], foot[2]);                                 // (behind the barrel: only what hangs below shows)
      tube(G('#705232'), [mO(OB(x, -5, z)), mO(O(x + 0.3 + d * 0.5, (-5 - B + hy) / 2, z)), foot], [q(1.9), q(1.35), q(1.1)], 'ox').d = bd - 1 + (fd - bd) * 0.01;
      artTube(k, [mO(OB(x, -5, z)), mO(O(x + 0.3 + d * 0.5, (-5 - B + hy) / 2, z)), foot], [q(1.9), q(1.35), q(1.1)], bd - 1 + (fd - bd) * 0.01 + 5e-5, 'ox', 0.9, null, ART_HIDE);
      blob(G('#241408'), mo, ...O(x + 0.3 + d, hy + 0.35, z), q(1.55), q(1), q(1.4), 'ox').pt.d = bd - 1 + (fd - bd) * 0.01 + 1e-4; });
    const pv = OB(6, -8), hr = -(gait.nod || 0) - 0.3 * (Wr ? of : 0), H = (x, y, z = 0) => mO(addV(pv, cartRot(addV(OB(x, y, z), pv.map(v => -v)), 'z', hr)));
    const hm = (x, y, z) => mO(addV(pv, cartRot([x - pv[0], y - pv[1], z - pv[2]], 'z', hr)));                   // (the head's frame, for blobs: O coords in)
    const np = quadPts([5.5, -8.6], [9.5, -9.4], [11, -6.2], 5).map(([x, y]) => H(x, y)), nr = [3.5, 3.3, 3.1, 2.9, 2.7, 2.6].map(q), nk = tube(coat, np, nr, 'ox'); const no = artTubeShape(k, np, nr), body = artBodyShape([bar, hump, rump]); artGrow(nk, no, [body]); artShade(k, body, [body, no], bd + 0.001, 'ox', 2.6); artShade(k, no, [body, no], nk.d + 0.001, 'ox', 2.6);                                            // thick neck sloping down
    const hc = O(12, -5.8 + B * 0), head = blob(coat, hm, ...OB(12, -5.8), q(3.3), q(2.9), q(2.8), 'ox'); artCrescent(k, head, head.pt.d + 0.001, 'ox', 0.5, ART_HIDE);
    const muz = blob(G('#5a3f28'), hm, ...OB(14.5, -4.5), q(1.8), q(1.7), q(2.1), 'ox', 0.01); artCrescent(k, muz, muz.pt.d + 0.001, 'ox', 0.5, ART_HIDE);                               // broad muzzle
    for (const s of [-1, 1]) {
      const c = OB(12, -5.8), dd = [0.7 / q(3.3), 0.55 / q(2.9), s * 0.7 / q(2.8)], tl = 1 / Math.hypot(...dd), p = [c[0] + 0.7 * tl, c[1] + 0.55 * tl, c[2] + s * 0.7 * tl];
      const ep = hm(...p), ec = head.o; if (k.faces(ep.map((v, i) => v - ec[i])) > 0.25) blob('#141414', hm, ...p, q(0.5), q(0.5), q(0.5), 'ox', 0.02, false);   // eyes
      const horn = tube(G('#ece4cf'), [H(11.2, -8.4, s * 1.8), H(11, -9.6, s * 5.8), H(10.6, -12.8, s * 6.6)], q(0.75), 'ox');   // horns: out, then up (the game's own)
      const ear = blob(coat, hm, ...OB(10.2, -7.2, s * 3.6), q(1.6), q(0.6), q(1), 'ox');                          // droopy ears
      // (the horns stand ahead of the yoke: over it from the front, under it from behind; the near ear is inside its bow)
      if (ahead > 0.05) horn.d = Math.max(horn.d, nk.d + 0.02); else if (ahead < -0.05) horn.d = Math.min(horn.d, nk.d + 0.006);
      if (ahead < 0.05 && side(s) > 0.05) ear.pt.d = Math.min(ear.pt.d, nk.d + 0.005);
    }
    const sw = pose.tail || 0, rt = OB(-7.6, -8), T = (x, y) => mO(addV(rt, cartRot(cartRot(addV(OB(x, y), rt.map(v => -v)), 'z', 0.15 * Math.abs(sw)), 'x', 0.5 * sw)));   // the tail swishes from its root
    const tl = tube(G('#5a3f28'), [T(-7.6, -8), T(-9.2, -4), T(-8.6, -1)], q(0.8), 'ox'), tp = T(-8.6, -0.6), tuft = blob(G('#3a2818'), (x, y, z) => [x, y, z], ...tp, q(1), q(1.3), q(1), 'ox'); tl.d = bd + (ahead > 0.05 ? -1.4 : 0.01); tuft.pt.d = tl.d + 0.001; tailD = tuft.pt.d;   // (by the facing: a swish never takes it through his rump)
      // tail and its tuft
    // the yoke (the game's own): a round rod lying on the neck's crest, forward of the hump, its bows down either side to the
    // shafts — the near one over the neck, the far one behind it
    neckD = nk.d; const YX = 8.4, YY = -12.4 + B, rod = (ps, r, d) => { ps = ps.map(p => mO(O(...p))); tube(SHAFT, ps, q(r), 'ox').d = d; artTube(k, ps, q(r), d + 0.001, 'ox', 0.9, null, ART_HIDE); };
    for (const s of [-1, 1]) rod([[YX, YY, s * 5], [YX, (YY - 6.2 + B) / 2, s * 5], [YX, -6.2 + B, s * 5]], 0.55, side(s) < -0.05 ? Math.min(neckD, bd) - 0.01 : Math.max(neckD, side(s) > 0.05 ? bd : neckD) + 0.01);
    rod([[YX, YY, -5.6], [YX, YY, 0], [YX, YY, 5.6]], 0.85, neckD + 0.014);
  }
  // the shafts: straight poles from the bed's front corners to the foot of each bow, wherever the ox is (walking, falling)
  if (!grey) for (const s of [-1, 1]) { const a = mb(R(L), y0 + R(2.5), s * R(5)), b = mO(O(8.4, -6.2 + B, s * 5)), ps = [a, a.map((v, i) => (v + b[i]) / 2), b], sh = tube(SHAFT, ps, R(0.65), 'cart');
    // (outside his legs, ribs and tail: the near one over them all, the far one behind them all)
    sh.d = side(s) > 0.05 ? Math.max(sh.d, neckD + 0.012, bodyD + 0.012, tailD + 0.012) : side(s) < -0.05 ? Math.min(sh.d, bodyD - 1.5, tailD - 0.01) : Math.max(sh.d, bodyD + 0.003);
    artTube(k, ps, R(0.65), sh.d + 0.001, 'cart', 0.9, null, ART_HIDE); }
  return k.parts;
}

function artHorseRig2D(h, gait, C, tc, graze, lw = 1, xf = null, bridle = false){
  const coat = C.coat, mane = C.mane, legC = C.leg, muzzle = C.muzzle, k = 1.35, TAU = Math.PI * 2;
  const K = projKit(h, xf), { P, depth, faces, parts, add, blob, tube, paint, ID } = K, B = gait.bob;
  const H = (x, y, z = 0) => [x * k, (5 - y + B) * k, z * k], G = (x, y, z = 0) => [x * k, (5 - y) * k, z * k];
  const W = H(4.5, -7.5), gn = graze ? graze.neck : 0, gc = Math.cos(gn), gs = Math.sin(gn);
  const NK = q => { const dx = q[0] - W[0], du = q[1] - W[1]; return [W[0] + dx * gc - du * gs, W[1] + dx * gs + du * gc, q[2]]; };
  // the body: a trim barrel between a round rump and a deep chest — one outline, one shaded side
  const bc = H(-0.4, -6.4), barrel = blob(coat, ID, ...bc, 8 * k, 4.5 * k, 5.3 * k, 'body'), bodyD = depth(bc[0], bc[2]);
  const rump = blob(coat, ID, ...H(-4.4, -6.7), 4.3 * k, 4.6 * k, 5.2 * k, 'body'), chest = blob(coat, ID, ...H(3.9, -6.4), 4.3 * k, 4.6 * k, 5.1 * k, 'body');
  rump.pt.d = chest.pt.d = bodyD + 0.0002;
  // the cloth: a sheet laid over its back — the part of it, spine to hem on either side, that faces us (no saddle on
  // it: brown on a brown horse reads as the horse showing through). o: degrees down from the spine, up: art px off the hide
  { const T = xf || (q => q), at = (x, o, up) => { const r = o * Math.PI / 180, q = H(x, -6.5), f = x < -4.4 ? Math.sqrt(Math.max(0, 1 - ((x + 4.4) / 4.5) ** 2)) : 1; return [q[0], q[1] + (4.55 * k * f + up) * Math.cos(r), (5.25 * k * f + up) * Math.sin(r)]; }, face = (x, o) => { const p0 = T(at(x, o, 0)), p1 = T(at(x, o, 1)); return faces([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]); };
    const wind = (() => { let o = 0; for (let v = -90; v <= 90; v += 30) if (Math.abs(face(-1, v)) > Math.abs(face(-1, o))) o = v; const a = P(...at(-1, o, 0)), b = P(...at(0, o, 0)), c = P(...at(-1, o + 5, 0)); return ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0 ? 1 : -1) * (face(-1, o) > 0 ? 1 : -1); })();
    // (laid in small squares that follow the back's round both ways: stretched flat from end to end, the back rose through its middle)
    const sheet = (col, x0, x1, deg, up, d, bow = 0, bowB = bow) => { const N = 24, M = 8, u = (o, b) => b * (o / deg) ** 2, g = Array.from({ length: N + 1 }, (_, i) => { const o = -deg + 2 * deg * i / N, a = x0 + u(o, bowB), b = x1 - u(o, bow); return Array.from({ length: M + 1 }, (_, j) => { const x = a + (b - a) * j / M; return P(...at(x, o, up)); }); });
      const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), cells = []; for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const q = [g[i][j], g[i][j + 1], g[i + 1][j + 1], g[i + 1][j]], w = turn(q[0], q[1], q[2]) + turn(q[0], q[2], q[3]); if (w * wind > 0.001) cells.push(wind > 0 ? q : q.reverse()); }
      return cells.length ? add(col, d, () => { for (const q of cells) { q.forEach((v, i) => i ? X.lineTo(...v) : X.moveTo(...v)); X.closePath(); } }, 'body') : null; };
    // (a hem of its own colour darkened, all round: no black line inside the horse)
    const hem = artMix(tc, '#0a0a18', 0.42); sheet(hem, -5.7, 2.3, 74, 0.3, bodyD + 0.0012, 0.7, 0.9); const cl = sheet(tc, -5.15, 1.75, 66, 0.3, bodyD + 0.0014, 0.7, 0.9); if (cl) cl.outline = false;
  }
  // legs: hip in the body → knee/hock → hoof, as horseRig2D's own
  HORSE_LEGS.forEach(([x, z, bend], i) => { const [dx, lift] = gait.legs[i], hy = 3.9 - lift;
    const hip = H(x, -5, z), knee = G(x + bend * (0.25 + lift * 0.45) + dx * 0.5, (-5 - B + hy) / 2, z), hoof = G(x + dx, hy, z);
    const far = depth(hoof[0], hoof[2]) < bodyD, ps = [hip, knee, hoof], rs = [1.3 * k, 0.95 * k, 0.75 * k];
    const lg = tube(far ? C.legFar : legC, ps, rs, 'legs', 0); lg.d = bodyD - 0.5 + (depth(hoof[0], hoof[2]) - bodyD) * 0.01; artTube(K, ps, rs, lg.d + 5e-5, 'legs', 0.9, null, ART_HIDE);
    blob(far ? C.hoofFar : C.hoof, ID, ...G(x + dx + 0.3, hy + 0.4, z), 1.3 * k, 0.75 * k, 1.1 * k, 'legs').pt.d = lg.d + 1e-4; });
  // the tail: full in the middle, to a point
  const tl = gait.tail; { const a = [-8.4, -8.4], c = [-11.6 - 2 * tl, -6.4 - 2.5 * tl], b = [-10 - 4.6 * tl, 0.4 - 5 * tl], ps = quadPts(a, c, b, 6).map(([x, y]) => H(x, y)), rs = [0.8, 1.15, 1.4, 1.5, 1.35, 0.95, 0.3].map(v => v * k), t = tube(mane, ps, rs, 'tail'); artTube(K, ps, rs, t.d + 0.001, 'tail', 0.8, null, ART_HIDE); }
  // the neck: arched, thick where it leaves the chest; its mane along the crest
  { const ps = quadPts([4.2, -7.4], [8.6, -9.6], [9.5, -14], 6).map(([x, y]) => NK(H(x, y))), rs = [3.5, 3.2, 2.9, 2.65, 2.4, 2.2, 2.05].map(v => v * k), n = tube(coat, ps, rs, 'head'); const beside = n.d > bodyD - 1; if (beside) n.d = Math.max(n.d, bodyD + 0.02); const no = artTubeShape(K, ps, rs), bodyS = artBodyShape([barrel, rump, chest]); artGrow(n, no, [bodyS]); artShade(K, bodyS, [bodyS, no], bodyD + 0.002, 'body', 3); artShade(K, no, [bodyS, no], n.d + 0.001, 'head', 3);
    const mp = quadPts([2.6, -10], [6.6, -12.2], [8.7, -16], 6).map(([x, y]) => NK(H(x, y))); const mr = [0.4, 1, 1.35, 1.5, 1.5, 1.35, 1].map(v => v * k), m = tube(mane, mp, mr, 'head', 0.01); if (beside) m.d = Math.max(m.d, n.d + 0.01); artGrow(m, artTubeShape(K, mp, mr), [bodyS]); }
  const poll = NK(H(10, -14)), a = -0.62 - gait.nod + gn + (graze ? graze.head : 0), ca = Math.cos(a), sa = Math.sin(a);
  const hd = (x, y, z) => [poll[0] + (x * ca - y * sa) * k, poll[1] + (x * sa + y * ca) * k, poll[2] + z * k];
  // the head: one long wedge, deep at the cheek and fine at the nose, the muzzle its last third
  const hp = [hd(1, 0.1, 0), hd(3.4, 0.05, 0), hd(5.9, -0.2, 0)], hr = [2.6 * k, 2.4 * k, 1.95 * k], hdD = depth(...(q => [q[0], q[2]])(hd(2.8, 0, 0))) + 0.02;
  tube(coat, hp, hr, 'head').d = hdD;
  // (going away from us the nose is the far end: the cheek, as far as the noseband, stands before the muzzle)
  { const m = blob(muzzle, hd, 6.1, -0.25, 0, 2.05, 2.1, 2.1, 'head'), o0 = hd(0, 0, 0), o1 = hd(1, 0, 0); m.pt.d = hdD + 0.01;
    if (faces([o1[0] - o0[0], o1[1] - o0[1], o1[2] - o0[2]]) < 0) { const ring = (x, y, r) => Array.from({ length: 24 }, (_, i) => { const t = i / 24 * TAU; return P(...hd(x, y + r * Math.cos(t), r * Math.sin(t))); });
      const hl = loadHull([...ring(1.6, 0.1, 2.4), ...ring(4.1, -0.08, 2.28)]); add(coat, hdD + 0.011, () => { X.moveTo(...hl[0]); for (const q of hl.slice(1)) X.lineTo(...q); X.closePath(); }, 'head', false); }
     const ho = artTubeShape(K, hp, hr); artShade(K, ho, [ho], hdD + 0.012, 'head', 1.9); }
  // (the noseband from the side: head-on its curve across the nose reads as a frown)
  if (bridle && Math.abs(P(...hp[2])[0] - P(...hp[0])[0]) > 3) { const ring = x => { const f = (x - 3.4) / 3, r = 2.35 - 0.25 * f, pts = Array.from({ length: 25 }, (_, i) => { const t = i / 24 * TAU, q = hd(x, -0.35 * f + r * Math.cos(t), r * Math.sin(t)), c = hd(x, -0.35 * f, 0); return { q, near: faces([q[0] - c[0], q[1] - c[1], q[2] - c[2]]) > 0 }; });
      const i0 = pts.findIndex((o, i) => o.near && !pts[(i + 23) % 24].near); const run = []; for (let i = 0; i < 24 && i0 >= 0; i++) { const o = pts[(i0 + i) % 24]; if (!o.near) break; run.push(o.q); } return run; };
    const run = ring(4.1); if (run.length > 1) { const t = tube('#3a2614', run, 0.34 * k, 'head'); t.d = hdD + 0.014; t.outline = false; } }
  // small pricked ears, a forelock between them
  // (in front of the head or behind it by the facing alone, the head at rest: by its own depth an ear crosses it at every nod)
  for (const zz of [-1, 1]) { const e = blob(coat, (x, y, z) => hd(x - 0.35 * y, y, z), -0.1, 2.9, zz * 1.2, 0.95, 1.9, 0.8, 'head'); e.pt.line = true; e.pt.d = hdD + (depth(-1.5, 1.2 * zz) > -0.6 ? 0.029 : -0.5); }
  tube(mane, [hd(-0.6, 2.2, 0), hd(1, 2.35, 0), hd(2.3, 1.9, 0)], [0.9 * k, 0.8 * k, 0.3 * k], 'head').d = hdD + 0.028;
  { const hc = hd(2.8, 0, 0); for (const zz of [-1, 1]) { const ex = 1.8, ey = 0.7, fxe = 0.2, fye = 0.4, fze = 0.9 * zz, t = 1 / Math.hypot(fxe / 1.6, fye / 1.6, fze / 2.4), m = hd(ex + fxe * t, ey + fye * t, fze * t);
      if (faces([m[0] - hc[0], m[1] - hc[1], m[2] - hc[2]]) > 0.3) blob(C.eye, ID, ...m, 0.68, 0.68, 0.68, 'head', 0.05, false).pt.d = hdD + 0.03; } }
  const seatP = H(HORSE_SEAT[0] / k, 5 - HORSE_SEAT[1] / k), seatD = depth(seatP[0], seatP[2]), frontHead = hdD - 0.02 > seatD + 2;
  const back = parts.filter(p => !(frontHead && p.grp === 'head')), front = frontHead ? parts.filter(p => p.grp === 'head') : [];
  const body = parts.filter(p => p.grp !== 'head'), head = parts.filter(p => p.grp === 'head');
  // the rump's round just behind the cloth, flank to flank over the top: from right behind, what hides a rider's lower
  // legs (its ends on the body's own edge, which goes on from there)
  const hind = Array.from({ length: 49 }, (_, i) => { const t = (i / 48 - 0.5) * Math.PI, x = -6.2, f = Math.sqrt(1 - ((x + 4.4) / 4.3) ** 2); return P(...H(x, -6.7 - 4.6 * f * Math.cos(t), 5.3 * Math.sin(t))); });
  return { hind, back: () => paint(back, lw), front: front.length ? () => paint(front, lw) : null, body: () => paint(body, lw), head: () => paint(head, lw), frontHead, seat: P(...seatP) };
}

// the part of a station's near side whose slope to the light is under (g -1) or over (g 1) t (the Sea Dragon's band, any view and light)
function artBand(q, V, L, g, t, m = 4){ const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], A = v => [dot(q.n, v) / q.ry, dot(q.z, v) / q.rz], [a, b] = A(V), [c, d] = A(L), psi = Math.atan2(b, a), M = Math.hypot(c, d) * Math.min(q.ry, q.rz) || 1e-6;
  const w0 = Math.atan2(d, c) + (g < 0 ? Math.PI : 0) - psi, mid = Math.atan2(Math.sin(w0), Math.cos(w0)), w = Math.acos(Math.max(-1, Math.min(1, g * t / M))), lim = x => Math.max(-Math.PI / 2, Math.min(Math.PI / 2, x)), lo = lim(mid - w), hi = lim(mid + w);
  return Array.from({ length: m + 1 }, (_, i) => { const th = psi + lo + (hi - lo) * i / m, u = Math.cos(th) * q.ry, v = Math.sin(th) * q.rz; return [0, 1, 2].map(j => q.c[j] + q.n[j] * u + q.z[j] * v); }); }
// The ram, as the game's own (ramRig2D): the wheels lighter and rounded, the log in brown wood with its rings, the eaves' shade on the walls,
// the roof lit toward its ridge.
function artRamRig2D(h, pose, tc){
  const k = projKit(h), D = RAM_DIM, K = D.SCALE, { L, WB, CB, CE, CR, RLOG, WR, WA, WTH } = D, WE = D.WE, T = 1, Lr = L + D.OV;
  const kick = Math.max(0, pose.log || 0) * 0.2, m = (x, y, z) => [(x + kick) * K, y * K, z * K], S = q => k.P(...m(...q)), F = n => k.faces(n);
  const WALL = '#987848', ROOF = '#b89868', SEAM = '#6f5632', DARK = '#33261a', FACE = '#7d6040', LOG = '#80593a', SH = 'rgba(38,20,12,0.26)';
  let seq = 0; const poly = (col, pts, outline = true) => { const sp = pts.map(S); return k.add(col, seq++, () => { X.moveTo(...sp[0]); for (const v of sp.slice(1)) X.lineTo(...v); X.closePath(); }, 'ram', outline); };
  // (a seam, a spoke: a thin strip between two points, w px wide on the screen)
  const line = (col, a, b, w) => { const p = S(a), q = S(b), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = -(q[1] - p[1]) / l * w / 2, ny = (q[0] - p[0]) / l * w / 2;
    k.add(col, seq++, () => { X.moveTo(p[0] + nx, p[1] + ny); X.lineTo(q[0] + nx, q[1] + ny); X.lineTo(q[0] - nx, q[1] - ny); X.lineTo(p[0] - nx, p[1] - ny); X.closePath(); }, 'ram', false); };
  const near = F([0, 0, 1]) >= 0 ? 1 : -1, front = F([1, 0, 0]) > 0.02, back = F([-1, 0, 0]) > 0.02, side = Math.abs(F([0, 0, 1])) > 0.02;
  // a wheel: a solid drum on its axle (its tread the hull of its two faces), the outer face with its cross-bar turning
  const wheel = (x, s) => { const z0 = s * (WB + 0.1), z1 = s * (WB + 0.1 + WTH), N = 18, ring = z => Array.from({ length: N }, (_, i) => { const a = i / N * 2 * Math.PI; return [x + WR * Math.cos(a), CB + WR * Math.sin(a), z]; });
    const hull = loadHull(ring(z0).concat(ring(z1)).map(S)); k.add(DARK, seq++, () => { X.moveTo(...hull[0]); for (const v of hull.slice(1)) X.lineTo(...v); X.closePath(); }, 'ram');
    if (F([0, 0, s]) > 0.02) { { const f = k.blob(FACE, m, x, CB, z1, WR, WR, 0.02, 'ram'); f.pt.d = seq++; artCrescent(k, f, seq++, 'ram', 0.55, ART_HIDE); } const a = pose.roll || 0, c = Math.cos(a) * (WR - 0.5), sn = Math.sin(a) * (WR - 0.5);
      line('#4a3826', [x - c, CB + sn, z1], [x + c, CB - sn, z1], 1.1); line('#4a3826', [x - sn, CB - c, z1], [x + sn, CB + c, z1], 1.1); const hub = S([x, CB, z1]); k.add('#8a6a4a', seq++, () => { X.moveTo(hub[0] + 0.9, hub[1]); X.arc(hub[0], hub[1], 0.9, 0, Math.PI * 2); }, 'ram', false); } };
  // the log (ramModel's: 12 long, half of it out of the port at rest). Seen from the front only what is out of the port is
  // drawn — the rest is inside, behind the gable: drawn whole it came out of the wall above its hole
  const log = () => { const dl = (pose.log || 0) - kick, x0 = front ? Math.max(L, 6 + dl) : 6 + dl, x1 = 18 + dl; if (x1 - x0 < 0.3) return;
    const N = 14, ring = x => Array.from({ length: N }, (_, i) => { const t = i / N * 2 * Math.PI; return [x, CE + RLOG * Math.sin(t), RLOG * Math.cos(t)]; });
    const hull = loadHull(ring(x0).concat(ring(x1)).map(S)); k.add(LOG, seq++, () => { X.moveTo(...hull[0]); for (const v of hull.slice(1)) X.lineTo(...v); X.closePath(); }, 'ram');
    artTube(k, [m(x0, CE, 0), m(x1, CE, 0)], RLOG * K, seq++, 'ram', 0.95, null, SH);
    if (front) { poly(TREE_CUT, ring(x1), false); for (const f of [0.62, 0.28]) poly(f > 0.5 ? '#c9a273' : '#ddbb8a', ring(x1).map(([x, y, z]) => [x, CE + (y - CE) * f, z * f]), false); } };
  const axles = F([1, 0, 0]) >= 0 ? [-WA, 0, WA] : [WA, 0, -WA];   // (the far axle first)
  for (const x of axles) wheel(x, -near);
  if (!front) log();   // (its tip beyond the far gable: the shed stands before it)
  // the wall the view sees, its planks' seams along it
  if (side) { const z = near * WB; poly(shadeHex(WALL, near * k.P(0, 0, 1)[0] < 0 ? 0.92 : 0.78), [[-L, CB, z], [L, CB, z], [L, CE, z], [-L, CE, z]]);
    for (const y of [CB + 2, CB + 4]) line(SEAM, [-L + 0.4, y, z], [L - 0.4, y, z], 0.7);
    poly(SH, [[-L, CE - 1.5, z], [L, CE - 1.5, z], [L, CE, z], [-L, CE, z]], false); }
  // the gable it sees: the front's with the log's port, the back's plain planks
  for (const [sx, vis] of [[1, front], [-1, back]]) { if (!vis) continue; const x = sx * L, g = shadeHex(WALL, sx * k.P(1, 0, 0)[0] < 0 ? 0.95 : 0.82);
    poly(g, [[x, CB, -WB], [x, CB, WB], [x, CE, WB], [x, CR, 0], [x, CE, -WB]]);
    for (const y of [CB + 2, CB + 4]) line(SEAM, [x, y, -WB + 0.4], [x, y, WB - 0.4], 0.7);
    for (const w of [-WB, WB]) poly(SH, [[x, CE, w], [x, CR, 0], [x, CR - 1.9, 0], [x, CE - 1.9, w]], false);
    if (sx > 0) poly('#2a1f14', [[x, 6.1, -2.95], [x, 6.1, 2.95], [x, 11.9, 2.95], [x, 11.9, -2.95]]); }
  if (front) log();
  for (const x of axles) wheel(x, near);
  // the roof: each slope a slab from its eave up to the ridge — the far one first; of each, the edges the view sees
  // (its ends, its eave), then its top with the seams of its planks and the team's fascia along the eave
  const rise = CR - CE, w0 = Math.hypot(WE, rise);
  for (const s of [-near, near]) { const dz = -s * WE / w0, dy = rise / w0, n = [0, WE / w0 * T, s * rise / w0 * T];   // (up the slope; through the slab)
    const at = (x, u, up) => [x, CE + dy * u + (up ? n[1] : 0), s * WE + dz * u + (up ? n[2] : 0)], U = w0, V = w0 + rise / WE * T, top = F([0, n[1], n[2]]) > 0.02;   // (V: where the two slopes' tops meet)
    const lit = shadeHex(ROOF, s === near ? 1 : 0.86), edge = shadeHex(ROOF, 0.7);
    // (the far slope's overhang past the gable: its underside shows from this side — without it the slab's end stood off the wall)
    if (s !== near) for (const sx of [-1, 1]) if (F([sx, 0, 0]) > 0.02 && F([0, -n[1], -n[2]]) > 0.02) poly(shadeHex(ROOF, 0.55), [at(sx * L, 0), at(sx * L, U), at(sx * Lr, U), at(sx * Lr, 0)], false);
    for (const sx of [-1, 1]) if (F([sx, 0, 0]) > 0.02) poly(edge, [at(sx * Lr, 0), at(sx * Lr, U), at(sx * Lr, V, 1), at(sx * Lr, 0, 1)]);
    if (F([0, -dy, -dz]) > 0.02) poly(edge, [at(-Lr, 0), at(Lr, 0), at(Lr, 0, 1), at(-Lr, 0, 1)]);
    if (!top) continue;
    poly(lit, [at(-Lr, 0, 1), at(Lr, 0, 1), at(Lr, V, 1), at(-Lr, V, 1)]);
    poly('rgba(255,240,210,0.16)', [at(-Lr, w0 * 0.62, 1), at(Lr, w0 * 0.62, 1), at(Lr, V, 1), at(-Lr, V, 1)], false); poly('rgba(38,20,12,0.13)', [at(-Lr, 1.5, 1), at(Lr, 1.5, 1), at(Lr, w0 * 0.38, 1), at(-Lr, w0 * 0.38, 1)], false);
    for (const f of [0.38, 0.62, 0.86]) line(shadeHex(ROOF, 0.74), at(-Lr + 0.3, w0 * f, 1), at(Lr - 0.3, w0 * f, 1), 0.7);
    poly(tc, [at(-Lr, 0, 1), at(Lr, 0, 1), at(Lr, 1.5, 1), at(-Lr, 1.5, 1)]); }
  return k.parts;
}

// a line of points (any numbers each) as one smooth curve through them: n steps a stretch
function artCurve(ps, n){ const out = []; for (let i = 0; i + 1 < ps.length; i++) { const a = ps[Math.max(0, i - 1)], b = ps[i], c = ps[i + 1], d = ps[Math.min(ps.length - 1, i + 2)];
    for (let j = 0; j < n; j++) { const u = j / n; out.push(b.map((v, q) => 0.5 * (2 * v + (c[q] - a[q]) * u + (2 * a[q] - 5 * v + 4 * c[q] - d[q]) * u * u + (3 * v - a[q] - 3 * c[q] + d[q]) * u * u * u))); } }
  out.push(ps[ps.length - 1]); return out; }
// ---- The sheep and the bear: the same bodies, each painted as a few soft pieces (fleece, head, tuft…) ----
// A piece: { d, parts (a kit's, one winding), tones: [shade, base, light], sh: how far each tone steps to the light (art px), line: its
// own thin line over the pieces behind it (never on the bold outline), cut: an ellipse its line stops at (where it grows out of the piece behind) }.
// The bold outline goes round them all first; inside, each piece covers its own joints.
function artPieces(list){ list.sort((p, q) => p.d - q.d);
  const cap = fn => { const P = new Path2D(), sv = X; X = P; try { fn(); } finally { X = sv; } return P; }, all = new Path2D();
  for (const g of list) { g.path = cap(() => { for (const p of g.parts) p.path(); }); if (!g.bare && !g.wipe) all.addPath(g.path); }
  // (wipe: only the side of a line past `at`, along n, shows — a feature turning out of sight goes behind bit by bit)
  const half = w => { const [x, y] = w.at, [a, b] = w.n; X.beginPath(); X.moveTo(x - b * 300, y + a * 300); X.lineTo(x + b * 300, y - a * 300); X.lineTo(x + b * 300 + a * 300, y - a * 300 + b * 300); X.lineTo(x - b * 300 + a * 300, y + a * 300 + b * 300); X.closePath(); X.clip(); };
  X.save(); X.lineJoin = 'round'; X.strokeStyle = '#000'; X.lineWidth = 2.2 / UNIT_SCALE; X.stroke(all);
  if (window._maskDraw && !window._povDraw) { X.fillStyle = '#000'; for (const g of list) if (!g.bare) X.fill(g.path); X.restore(); return; }
  const paint = g => {
    X.fillStyle = g.tones[0]; X.fill(g.path);
    if (g.inner) { X.save(); X.clip(g.path); g.inner.forEach((q, i) => { X.fillStyle = g.tones[i + 1]; X.fill(q); }); X.restore(); }
    else if (g.tones.length > 1) { X.save(); X.clip(g.path); let o = 0; g.sh.forEach((s, i) => { X.translate(-(s - o) * ART_L[0] * 0.8, -(s - o) * ART_L[1]); o = s; X.fillStyle = g.tones[i + 1]; X.fill(g.tone || g.path); }); X.restore(); }
    if (g.over) { X.save(); X.clip(g.path); g.over(g); X.restore(); } };
  // (behind: { by, edge, near } — these pieces painted back over it inside `edge`, their own shape drawn off it as it comes round)
  for (const g of list) if (g.behind) for (const q of g.behind.by) g.behind.edge.addPath(q.path, new DOMMatrix([1, 0, 0, 1, ...g.behind.off]));
  const under = new Path2D();
  for (const g of list) { if (g.wipe) { X.save(); half(g.wipe); }
    if (g.line) { X.save(); X.clip(under); for (const c of [].concat(g.cut || [])) { X.beginPath(); X.rect(-300, -300, 600, 600); X.moveTo(c.c[0] + c.r1 * Math.cos(c.rot), c.c[1] + c.r1 * Math.sin(c.rot)); X.ellipse(c.c[0], c.c[1], c.r1, c.r2, c.rot, 0, Math.PI * 2); X.clip('evenodd'); }
      X.strokeStyle = g.line; X.lineWidth = (g.lw || 1.5) / UNIT_SCALE; X.stroke(g.path); X.restore();
      if (g.edge) { X.save(); X.clip(under); X.clip(g.edge); X.strokeStyle = g.line; X.lineWidth = (g.lw || 1.5) / UNIT_SCALE; X.stroke(g.path); X.restore(); } }
    paint(g);
    if (g.behind) { const b = g.behind; X.save(); X.save(); X.clip(g.path); X.strokeStyle = g.line; X.lineWidth = 2.6 / UNIT_SCALE; X.stroke(b.edge); X.restore(); X.clip(b.near); X.clip(b.edge); for (const q of b.by) paint(q); X.restore(); }
    if (g.wipe) X.restore(); else if (!g.bare) under.addPath(g.path); }
  X.restore(); }
// (which side of the body its head is on: it takes a clear turn to change over, so a head swaying at the line doesn't flicker)
const artOver = (a, v, at) => a.over = v > at + (a.over ? -0.05 : 0.05);
const artEase = (u, a = 0, b = 1) => { const v = Math.max(0, Math.min(1, (u - a) / (b - a))); return v * v * (3 - 2 * v); };
// A feature standing off a round body (a snout, an ear, a tail): in front, behind, or — turning between — both, the front one
// wiped away from the body's middle m0 out to its own tip m1. gone: 0 all in front … 1 all behind. make(depth, extra) adds it.
function artTurnAway(kit, gone, m0, m1, lo, dFront, dBack, make){ if (gone > 0) make(dBack, {}); if (gone >= 1) return;
  if (gone <= 0) return make(dFront, {}); const a = kit.P(...m0), b = kit.P(...m1), dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1e-6, u = lo + (1.08 - lo) * gone;
  make(dFront, { wipe: { at: [a[0] + dx * u, a[1] + dy * u], n: [dx / l, dy / l] } }); }
// An eye on the head at `at`, the surface there facing n: a round dot, narrowing toward the face's edge and closing there. r: art px.
function artEye(kit, m, at, n, r, lift = 0){ const nl = Math.hypot(...n), o = at.map((v, i) => v + n[i] / nl * lift), q = m(...o), q1 = m(...o.map((v, i) => v + n[i] / nl * 0.05));
  const k = artEase(kit.faces([q1[0] - q[0], q1[1] - q[1], q1[2] - q[2]]), 0.14, 0.46); if (k < 0.02) return null; const c = kit.P(...q), c1 = kit.P(...q1), h = Math.atan2(c1[1] - c[1], c1[0] - c[0]);
  return () => { X.moveTo(c[0] + r * k * Math.cos(h), c[1] + r * k * Math.sin(h)); X.ellipse(c[0], c[1], r * k, r * Math.sqrt(k), h, 0, Math.PI * 2); }; }
const artMix = (a, b, u) => '#' + [1, 3, 5].map(i => (parseInt(a.slice(i, i + 2), 16) * (1 - u) + parseInt(b.slice(i, i + 2), 16) * u + 0.5 | 0).toString(16).padStart(2, '0')).join('');
const artTones = (c, dk = 0.24, lt = 0.14) => [artMix(c, '#1c1030', dk), c, artMix(c, '#fff4d8', lt)];

// The sheep's life on top of its shared walk (sheepAnim; viewer-only, clk in authored ticks): at rest it breathes, looks somewhere
// new every few seconds and holds it, flicks an ear, wags its tail and chews; walking it bounces, its fleece squashing on each step.
const artHash = n => { let h = Math.imul(n | 0, 0x9E3779B1); h = Math.imul(h ^ (h >>> 15), 0x85EBCA6B); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
function artSheepLife(e, a, clk){ const P = a.P, id = e.id || 0, g = a.gait || 0, z = a.graze || 0, idle = (1 - g) * (1 - z), sin = Math.sin;
  const slot = (len, k) => { const c = clk + artHash(id * 7 + k) * len, n = Math.floor(c / len); return [n, (c - n * len) / len]; };
  // (where it looks: a new way each slot, eased over, then held; about one in three straight ahead)
  const [n, u] = slot(105, 1), way = i => { const h = artHash(id * 31 + i * 17), v = artHash(id * 13 + i * 29); return h < 0.33 ? [0, 0] : [(h < 0.66 ? -1 : 1) * (0.35 + 0.4 * v), 0.16 * (v - 0.4)]; }, w0 = way(n - 1), w1 = way(n), k = artEase(u, 0, 0.2);
  // (an ear flicks twice, quickly, now and then; the tail wags in bursts)
  const [ne, ue] = slot(80, 2), side = artHash(id * 5 + ne) < 0.5 ? 0 : 1, fl = ue < 0.16 ? sin(ue / 0.16 * Math.PI * 2) ** 2 : 0, [, ut] = slot(130, 3), wag = (ut < 0.3 ? sin(ut / 0.3 * Math.PI) * sin(clk * 0.75) : 0) * (1 - g) + 0.5 * g * sin(2 * a.phase);
  const step = Math.abs(sin(2 * a.phase)), chew = Math.max(0, sin(clk * 0.42)) * (z > 0.5 ? 1 : ue > 0.4 ? idle : 0);
  return { ...P, breath: 0.035 * sin(clk * 0.075 + id) * (1 - g) + 0.05 * g * (step - 0.5), bob: 0.04 * step * g, sway: 0.012 * sin(clk * 0.028 + id) * idle + 0.012 * g * sin(a.phase),
    look: (w0[0] + (w1[0] - w0[0]) * k) * idle + 0.09 * g * sin(a.phase), neck: P.neck + (w0[1] + (w1[1] - w0[1]) * k) * idle + 0.1 * g * sin(2 * a.phase + 0.8) + 0.07 * z * sin(clk * 0.12), ears: [0, 1].map(i => (i === side ? 0.75 * fl * (1 - g) : 0) + 0.28 * g * step), wag, chew }; }
function artSheep2D(e, a, dead){
  const P = dead ? { ...a.P, sway: 0, ears: [0, 0], wag: 0, chew: 0 } : artSheepLife(e, a, animTick), C = SHEEP, S = 0.75 * HALF_TW * Math.SQRT2 / UNIT_SCALE, TAU = Math.PI * 2;
  const cr = Math.cos(dead ? a.rot : 0), sr = Math.sin(dead ? a.rot : 0), lift = dead ? SHEEP_DEAD_HALF * S * Math.sin(Math.min(a.rot, Math.PI / 2)) : 0;
  const kit = projKit(a.hd, dead ? ([x, y, z]) => [x, y * cr + z * sr + lift, z * cr - y * sr] : null), { P: pj, depth, faces, blob, tube } = kit;
  const xf = m => dead ? [m[0], m[1] * cr + m[2] * sr + lift, m[2] * cr - m[1] * sr] : m, dOf = m => { const t = xf(m); return depth(t[0], t[2]); };
  const left = dead ? Math.max(0, Math.min(1, e.hp / (e.maxHp || 100))) : 1, wool = Math.max(0, Math.min(1, (left - 0.12) / 0.88)), bare = left < 0.12;
  // (breathing swells it all round; the feet stay where they are)
  const bd = (x, y, z) => [x * S * (1 + P.breath * 0.5), (y * (1 + P.breath) + P.bob) * S, (z * (1 + P.breath * 0.5) + P.sway) * S], ft = (x, y, z) => [x * S, y * S, z * S];
  const nz = Math.cos(P.neck), ns = Math.sin(P.neck), ly = Math.cos(P.look), ls = Math.sin(P.look);
  const nk = (x, y, z) => { const x1 = x * nz - y * ns, y1 = x * ns + y * nz, x2 = x1 * ly + z * ls, z2 = -x1 * ls + z * ly; return bd(0.2 + x2, C.cy + 0.03 + y1, z2); };
  const list = [], piece = (d, tones, sh, make, o = {}) => { const n = kit.parts.length, r = make(); list.push({ d, tones, sh, parts: kit.parts.splice(n), ...o }); return r; };
  const D = dOf(bd(0, C.cy, 0));
  if (bare) { X.save(); if (e.facing === -1) X.scale(-1, 1); X.translate(0, 5); sheepBones2D({ blob, tube }, bd, nk); kit.paint(kit.parts); X.restore(); return; }
  // the fleece: today's puffs, one piece; its shade is its own puffs stepped off the light, so its edge is scalloped too
  const puffs = Array.from({ length: 8 }, (_, i) => { const v = 1 - (i + 0.5) / 8 * 1.45, r = Math.sqrt(Math.max(0, 1 - v * v)), an = i * 2.39996;
    return [Math.cos(an) * r * 0.21, C.cy + v * 0.13, Math.sin(an) * r * 0.16, 0.1 + (i % 3) * 0.012]; });
  for (let i = 0; i < 12; i++) { const an = i / 12 * TAU + 0.26; puffs.push([Math.cos(an) * 0.235, C.cy + (i % 2 ? 0.05 : -0.01), Math.sin(an) * 0.19, 0.07 + (i % 3) * 0.008]); }
  const kept = dead ? puffs.slice().sort((p, q) => q[2] - p[2] || q[1] - p[1]).slice(Math.round(puffs.length * (1 - wool))) : puffs;
  piece(D, ['#cdc5b8', C.wool, '#fcf9ef'], [3.1, 6.2], () => { blob(C.wool, bd, 0, C.cy, 0, 0.24, 0.17, 0.2, 'body'); for (const [x, y, z, pr] of kept) blob(C.wool, bd, x, y, z, pr, pr, pr, 'body'); });
  // its tail: a tuft of its own, faintly lined so it reads from behind, wagging
  if (wool > 0.5) { const tm = [-0.285, C.cy + 0.055, 0.045 * P.wag], back = (dOf(bd(...tm)) - D) / S;
    artTurnAway(kit, 1 - artEase(back, -0.02, 0.2), bd(0, C.cy + 0.05, 0), bd(-0.33, tm[1], tm[2]), 0.6, D + 0.2, D - 0.2, (d, o) => piece(d, ['#cdc5b8', '#fcf9ef'], [1.2], () => { for (const [y, z, r] of [[0.03, 0, 0.042], [-0.02, -0.022, 0.036], [-0.02, 0.022, 0.036]]) blob(C.wool, bd, tm[0], tm[1] + y, tm[2] + z, r, r, r, 'tail'); }, { line: d > D ? '#b9b09f' : null, lw: 1.2, ...o })); }
  // the legs: always under the fleece
  if (left > 0.9) { C.hips.forEach(([hx, hz], i) => { const L = P.legs[i], sa = Math.sin(L.ang), ca = Math.cos(L.ang), hy = C.hipY + L.up, d = D - 1 + (dOf(bd(hx, 0, hz)) - D) * 0.004;
      piece(d, ['#24211d', C.legCol, '#524d45'], [0.9, 1.9], () => tube(C.legCol, [bd(hx, hy, hz), ft(hx + C.leg * sa, hy - C.leg * ca, hz)], 0.031 * S, 'legs'));
      piece(d + 1e-3, [C.hoof], null, () => blob(C.hoof, ft, hx + (C.leg + 0.01) * sa, hy - (C.leg + 0.01) * ca, hz, 0.036, 0.026, 0.032, 'legs')); }); }
  // the head: a dark egg with a blunter, paler nose; ears out to the sides, drooping; a woolly tuft in its owner's colour
  const hx = 0.12, hy = 0.035, hc = nk(hx, hy, 0), H = artOver(a, (dOf(hc) - D) / S, -0.14) ? D + 0.5 : D - 0.5, face = [artMix(C.face, '#000000', 0.32), C.face, '#524d44'];
  const turn = (dOf(nk(hx + 1, hy, 0)) - dOf(hc)) / S;
  piece(H, face, [1.5, 3.4], () => { blob(C.face, nk, hx, hy, 0, 0.106, 0.108, 0.102, 'head'); });
  // (its mouth: one short line low on a plain round face, working as it chews)
  { const on = (h, v, up = 0) => { const c = Math.cos(v); return nk(hx + (0.106 + up) * Math.cos(h) * c, hy + (0.108 + up) * Math.sin(v), (0.102 + up) * Math.sin(h) * c); }, seen = (h, v) => { const p0 = on(h, v), p1 = on(h, v, 0.02); return faces([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]); };
    const run = Array.from({ length: 9 }, (_, i) => -0.36 + 0.09 * i).filter(h => seen(h, -0.45) > 0.12); if (run.length > 2) piece(H + 0.02, ['#1b1815'], null, () => tube('#000', run.map(h => on(h, -0.45 + 0.5 * h * h - 0.06 * P.chew)), 0.0075 * S, 'head'), { bare: true }); }
  for (const z of [-1, 1]) { const droop = -0.35 + P.ears[z < 0 ? 0 : 1], ec = [hx - 0.025, hy + 0.028, z * 0.112], ca = Math.cos(z * droop), sa = Math.sin(z * droop), rt = [ec[0], ec[1], z * 0.06];
    const ef = (x, y, zz) => { const dy = y - rt[1], dz = zz - rt[2]; return nk(x, rt[1] + dy * ca - dz * sa, rt[2] + dy * sa + dz * ca); }, side = (dOf(ef(...ec)) - dOf(hc)) / S;
    artTurnAway(kit, artEase(-side, 0.03, 0.14), hc, ef(ec[0], ec[1], z * 0.176), 0.3, H + 0.03, H - 0.03, (d, o) => piece(d, [artMix(C.ear, '#000000', 0.25), C.ear], [0.7], () => blob(C.ear, ef, ...ec, 0.034, 0.02, 0.064, 'head'), o)); }
  if (!dead) for (const z of [-1, 1]) { const f = [0.55, 0.35, 0.55 * z], tt = 1 / Math.hypot(f[0] / 0.106, f[1] / 0.108, f[2] / 0.102), at = [hx + f[0] * tt, hy + f[1] * tt, f[2] * tt], n = [f[0] * tt / 0.01124, f[1] * tt / 0.01166, f[2] * tt / 0.0104];
    const w = artEye(kit, nk, at, n, 0.03 * S, 0.004), pu = artEye(kit, nk, at.map((v, i) => v + (i === 0 ? 0.006 : 0)), n, 0.0185 * S, 0.012);
    if (w) piece(H + 0.04, ['#f7f2e6'], null, () => kit.parts.push({ path: w }), { bare: true }); if (pu) piece(H + 0.05, ['#141414'], null, () => kit.parts.push({ path: pu }), { bare: true }); }
  if (wool > 0.5) { const own = e.team !== GAIA_TEAM, tc = own ? teamColor(e.team) : C.wool, tones = own ? artTones(tc, 0.3, 0.2) : ['#cdc5b8', C.wool, '#fcf9ef'];
    piece(H + 0.06, tones, [1.3, 2.7], () => { for (const [x, y, z, r] of SHEEP_TUFT) blob(tc, nk, hx + x, hy + y, z, r, r, r, 'head'); }, { line: own ? artMix(tc, '#0a0a18', 0.6) : '#9a917f', lw: 1.6 }); }
  X.save(); if (e.facing === -1) X.scale(-1, 1);
  X.translate(0, 5); artPieces(list);
  const mo = nk(hx + 0.09, hy - 0.06, 0);
  if (!dead && e.eatingGrass && H > D && !(window._maskDraw && !window._povDraw)) { const m = pj(...mo);
    X.strokeStyle = '#4e8c2d'; X.lineWidth = 1.2 / UNIT_SCALE; X.beginPath(); X.moveTo(m[0], m[1]); X.lineTo(m[0] + 2.5, m[1] + 2); X.moveTo(m[0] - 0.4, m[1] + 0.3); X.lineTo(m[0] + 1.6, m[1] + 2.8); X.stroke(); }
  X.restore(); }

function artBear2D(e, a){
  const P = a.P, C = BEAR, K = DRAGON_K, RR = DRAGON_C * Math.SQRT2, cos = Math.cos, sin = Math.sin, dead = e.__deathAge != null;
  const kit = projKit(a.hd), { depth, faces, blob, tube } = kit, dOf = m => depth(m[0], m[2]);
  // (frames in tiles, as drawBearBody's, handed on in art px: across × RR, up × K)
  const px = m => [m[0] * RR, m[1] * K, m[2] * RR], hindX = -0.22, cp = cos(P.pitch), spp = sin(P.pitch), cr = cos(P.roll), sr = sin(P.roll);
  const bmT = (x, y, z) => { const y1 = y * cr - z * sr, z1 = y * sr + z * cr, dx = x - hindX; return [hindX + dx * cp - y1 * spp + P.lunge, dx * spp + y1 * cp + P.bob, z1]; };
  const ny = P.neckYaw, np = P.neckPitch + P.shake * 0.3, snY = -0.005;
  const nkT = (x, y, z) => { const x1 = x * cos(np) - y * sin(np), y1 = x * sin(np) + y * cos(np); return bmT(0.32 + x1 * cos(ny) - z * sin(ny), 0.46 + y1, x1 * sin(ny) + z * cos(ny) + P.shake * 0.02); };
  const bm = (x, y, z) => px(bmT(x, y, z)), nk = (x, y, z) => px(nkT(x, y, z)), jw = (x, y, z) => { const j = -0.7 * P.jaw; return nk(0.24 + x * cos(j) - y * sin(j), snY - 0.015 + x * sin(j) + y * cos(j), z); };
  const list = [], piece = (d, tones, sh, make, o = {}) => { const n = kit.parts.length, r = make(); list.push({ d, tones, sh, parts: kit.parts.splice(n), ...o }); return r; };
  const fur = ['#4f3421', '#6d4b2d', '#7d5a38'], LINE = '#2c1a0e', D = dOf(bm(-0.01, 0.42, 0)), br = 1 + P.breath;
  // the body: today's boulder and hump, one piece
  piece(D, fur, [4.2, 10.5], () => { blob(C.fur, bm, -0.01, 0.38, 0, 0.42 * br, 0.36 * br, 0.33 * br, 'body'); blob(C.fur, bm, -0.1, 0.6, 0, 0.23, 0.2, 0.22, 'body'); }, { line: LINE });
  // the tail: over the body from behind, going round behind it as it turns
  { const tt = [-0.41, 0.41, 0], back = (dOf(bm(...tt)) - D) / RR;
    artTurnAway(kit, 1 - artEase(back, 0, 0.28), bm(-0.01, 0.4, 0), bm(-0.478, 0.41, 0), 0.7, D + 0.2, D - 0.2, (d, o) => piece(d, fur, [1.4, 3.2], () => blob(C.fur, bm, ...tt, 0.068, 0.068, 0.068, 'tail'), { line: LINE, ...o })); }
  // the legs: tucked under the body, the far ones in its shade
  C.hips.forEach(([hx, hz], i) => { const L = P.legs[i], ux = sin(L.ang), uy = -cos(L.ang), len = C.leg * L.len, qx = hx + ux * len, qy = C.hipY + uy * len, t0 = Math.min(0.06, len * 0.2);
    const pd = dOf(bm(qx, qy, hz)), far = dead ? 0 : artEase((D - pd) / RR, -0.12, 0.3), d = D - 1 + (pd - D) * 0.004;
    piece(d - 1e-3, [artMix(artMix(C.paw, '#000000', 0.25), C.pawFar, far), artMix(C.paw, C.pawFar, far)], [1.1], () => blob(C.paw, bm, qx + 0.015, qy - 0.01, hz, 0.1, 0.034, 0.088, 'leg'));
    piece(d, [artMix(fur[0], '#3f2919', far), artMix('#664529', C.legFar, far)], [2.2], () => tube(C.legCol, [bm(hx + ux * t0, C.hipY + uy * t0, hz), bm(qx - ux * 0.075, qy - uy * 0.075, hz)], C.legR * RR, 'leg')); });
  // the head: over the body or behind it as a whole; its line stops where the neck joins it to the body
  const hx = 0.13, hy = 0.02, R = 0.2, hc = nk(hx, hy, 0), H = artOver(a, (dOf(hc) - D) / RR, -0.22) ? D + 0.6 : D - 0.6;
  const turn = (dOf(nk(hx + 1, hy, 0)) - dOf(hc)) / RR, inner = artEase(turn, 0.05, 0.7);
  const nn = kit.parts.length, neck = blob(C.fur, bm, 0.2, 0.47, 0, 0.2, 0.19, 0.19, 'x'); kit.parts.splice(nn);
  // (the ears stand behind the crown; the one nearer us rises over it as the head turns, from its tip down to a base that
  // melts into the fur — lined all round, it read as a ring stamped on the head)
  for (const z of [-1, 1]) { const ex = hx - 0.03, ey = hy + 0.212, ez = z * 0.132, near = artEase((dOf(nk(ex, ey, ez)) - dOf(hc)) / RR, 0, 0.12);
    const ear = (d, o) => { piece(d, fur, o.wipe ? [0.15, 0.4] : [1.0, 2.6], () => blob(C.fur, nk, ex, ey, ez, 0.042, 0.07, 0.066, 'ear'), { line: LINE, ...o });
      if (inner > 0.05) piece(d + 0.01, ['#a3764c'], null, () => blob(C.ear, nk, ex + 0.034, ey + (o.wipe ? 0.022 : 0.005), ez, 0.012, 0.042 * inner, 0.038 * inner, 'ear'), { bare: true, ...o }); };
    ear(H - 0.1, {}); if (near > 0) { const a = kit.P(...nk(ex, ey + 0.085, ez)), b = kit.P(...nk(ex, ey - 0.035, ez)), l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1e-6;
      ear(H + 0.05, { wipe: { at: [a[0] + (b[0] - a[0]) * near, a[1] + (b[1] - a[1]) * near], n: [(a[0] - b[0]) / l, (a[1] - b[1]) / l] } }); } }
  piece(H, fur, [2.6, 6.2], () => blob(C.fur, nk, hx, hy, 0, R, R, R, 'head'), { line: LINE, cut: H > D ? neck : null });
  // the snout: over the face, going round behind the head bit by bit as it turns away; the jaw hinges under it
  const tan = ['#a98558', C.muzzle, '#dcbd93'];
  artTurnAway(kit, artEase(-turn, 0, 0.95), hc, nk(hx + 0.29, hy, 0), 0.25, H + 0.1, H - 0.2, (M, o) => { const fr = M > H;
    if (P.jaw > 0.05) piece(M - 0.02, [C.mouthIn], null, () => blob(C.mouthIn, nk, hx + 0.19, hy + snY - 0.04 - 0.03 * P.jaw, 0, 0.075, 0.035 + 0.035 * P.jaw, 0.06, 'head'), o);
    piece(M - 0.01, tan, [0.8, 5], () => blob(C.muzzle, jw, 0.07, -0.01, 0, 0.075, 0.028, 0.058, 'head'), o);
    piece(M, tan, [1.3, 2.9], () => blob(C.muzzle, nk, hx + 0.2, hy + snY - 0.005, 0, 0.09, 0.066, 0.092, 'head'), o);
    piece(M + (fr ? 0.01 : -0.03), ['#141414', '#141414', '#4a4a50'], [1, 2.3], () => blob(C.nose, nk, hx + 0.285, hy + snY + 0.032, 0, 0.04, 0.034, 0.047, 'head'), { bare: true, ...o }); });
  // the eyes: black dots lying on the face, closing to nothing as they turn to its edge
  for (const z of [-1, 1]) { const at = [0.15, 0.09, z * 0.096], path = artEye(kit, nk, [hx + at[0], hy + at[1], at[2]], at, 1.3); if (path) list.push({ d: H + 0.2, tones: ['#120c08'], bare: true, parts: [{ path }] }); }
  X.save(); if (e.facing === -1) X.scale(-1, 1); artPieces(list); X.restore(); }

// The land dragon, the bear's way: dragonAnim's pose and the model's own joints (drawDragonBody), painted as a few big rounded
// pieces — tail, trunk, neck, head — under a bold outline, one light over them all; large spikes, a pale belly, the wing one shape.
// o: drawDragonBody's frames { e, a, P, bm, nk, hdp, jwp, hd0, tailF, tailEnd, puffs, jaw2 }.
function artDragon2D(o){ const { e, a, P, bm, nk, hdp, jwp, tailF, tailEnd } = o, C = DRAGON_COL, K = DRAGON_K, RR = DRAGON_C * Math.SQRT2, cos = Math.cos, sin = Math.sin;
  const kit = projKit(o.hd0), { depth, blob, tube } = kit, px = m => [m[0] * RR, m[1] * K, m[2] * RR], fr = f => (x, y, z = 0) => px(f(x, y, z)), dOf = m => depth(m[0], m[2]) / RR;
  const B = fr(bm), NK = fr(nk), HS = 1.12, H0 = fr((x, y, z) => hdp(x * HS - 0.02, y * HS, z * HS)), J0 = fr((x, y, z) => jwp(x * HS, y * HS, z * HS)), LINE = '#141a14';
  const list = [], piece = (d, tones, sh, make, q = {}) => { const n = kit.parts.length; make(); const g = { d, tones, sh, parts: kit.parts.splice(n), ...q }; list.push(g); return g; };
  const hide = ['#38443a', '#4e5c4e', '#62715d'], SH = [3, 7.4], D = dOf(B(0, 0.76));
  // --- the spine, tail tip to skull: stations { at (art px), n up, z across (unit, model), r (tiles) } in three runs that share their ends
  const st = (F, x, y, ux, uy, r, flip = 1) => { const c = F(x, y, 0), n = F(x + ux, y + uy, 0), z = F(x, y, flip); return { c, at: px(c), n: n.map((v, i) => v - c[i]), z: z.map((v, i) => v - c[i]), r }; };
  const G = 1.02, TR = [0.26 * G, 0.18, 0.108, 0.056], tail = [], trunk = [], neck = [], ez = artEase, s1 = 1 + P.chest * 0.35, s2 = 1 + P.chest;
  for (let k = 2; k >= 0; k--) for (let n = 0; n < 5; n++) { if (n === 4 && k > 0) continue; const u = 1 - 0.9 * n / 4; tail.push(st(tailF[k].F, tailF[k].len * u, 0, 0, 1, TR[k] + (TR[k + 1] - TR[k]) * u, -1)); }
  for (let k = 0; k <= 12; k++) { const q = dragonTrunk(0.02 + 0.96 * k / 12); trunk.push(st(bm, q.x * s1, q.y * s2, -q.ty, q.tx, (q.ry + q.rz) / 2 * G * (1 + P.chest * 0.7))); }
  { const N = DRAGON_NECK; for (let k = 0; k <= 8; k++) { const f = k / 8 * (N.length - 1), i = Math.min(N.length - 2, Math.floor(f)), v = f - i, p = N[i], q = N[i + 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    neck.push(st(nk, p[0] + (q[0] - p[0]) * v, p[1] + (q[1] - p[1]) * v, -(q[1] - p[1]) / l, (q[0] - p[0]) / l, 0.235 + (0.13 - 0.235) * ez(k / 8))); } }
  tail.push(trunk[0]); neck.unshift(trunk[trunk.length - 1]);
  // (the joints' corners rounded off: a tail and neck that curve, not hinge)
  for (const [S, a0, b0] of [[tail, null, trunk[1]], [neck, trunk[trunk.length - 2], null]]) for (let w = 0; w < 3; w++) { const c0 = S.map(q => q.c.slice()); S.forEach((q, i) => { const p2 = i ? c0[i - 1] : a0 && a0.c, n2 = i < S.length - 1 ? c0[i + 1] : b0 && b0.c; if (!p2 || !n2 || q === trunk[0] || q === trunk[trunk.length - 1]) return; q.c = q.c.map((v, m) => v * 0.5 + (p2[m] + n2[m]) * 0.25); q.at = px(q.c); }); }
  const run = S => tube(hide[1], S.map(q => q.at), S.map(q => q.r * RR), 'b');
  // its underside: from each ring, the part of its pale arc that faces us — one smooth ribbon down the run
  const view = [kit.view[0], kit.view[1], kit.view[2]], belly = (S, chest, W = 1.42) => { const L = [], R = []; let on = [], pf = 0, pc = null, pw = 0;
    const flush = () => { if (L.length > 1) on.push(L.concat(R.reverse()).slice()); L.length = 0; R.length = 0; };
    // (the rings' tilts evened out along the run: a sharp bend between two left a notch)
    let ns = S.map(q => q.n); for (let w = 0; w < 3; w++) ns = ns.map((n, i) => { const m = n.map((v, k) => v * 2 + ns[Math.max(0, i - 1)][k] + ns[Math.min(ns.length - 1, i + 1)][k]), l = Math.hypot(...m) || 1; return m.map(v => v / l); });
    S = S.map((q, i) => ({ ...q, n: ns[i] }));
    const arcs = []; for (const [k, q] of S.entries()) { const va = q.n[0] * view[0] + q.n[1] * view[1] + q.n[2] * view[2], vb = q.z[0] * view[0] + q.z[1] * view[1] + q.z[2] * view[2], f = Math.atan2(vb, -va);
      let lo = Math.max(-W, f - Math.PI / 2 - 0.04), hi = Math.min(W, f + Math.PI / 2 + 0.04);
      // (turning out of sight it narrows onto the body's edge, to nothing)
      const wide = artEase(hi - lo, 0.35, 1), l0 = lo, h0 = hi; if (hi > lo && wide < 1) { if (lo > -W) hi = lo + (hi - lo) * wide; else if (hi < W) lo = hi - (hi - lo) * wide; }
      const at = h => kit.P(...[0, 1, 2].map(i => q.at[i] + (-Math.cos(h) * q.n[i] + Math.sin(h) * q.z[i]) * q.r * (Math.abs(h) < W - 1e-6 && (h === l0 || h === h0) ? 1.3 : 1.02) * (i === 1 ? K : RR)));
      // (it ends in a round, not a cut, where the ring after turns its underside away; and never crosses over the back)
      if (L.length && Math.abs(f - pf) > Math.PI) flush(); pf = f;
      const seen = hi - lo >= 0.03, c = at(Math.max(-W, Math.min(W, f)) * 0.3), to = (p2, q, w) => [p2[0] + (q[0] - p2[0]) * w, p2[1] + (q[1] - p2[1]) * (1 - (1 - w) ** 2)];
      if (!seen) { if (L.length && pw > 0.9) { const a = L[L.length - 1], b = R[R.length - 1]; for (const w of [0.3, 0.6, 0.85]) { L.push(to(a, c, w)); R.push(to(b, c, w)); } } flush(); pc = c; continue; }
      const a = at(lo), b = at(hi); arcs[k] = [a, b, ...[0.25, 0.5, 0.75].map(u => at(lo + (hi - lo) * u))]; if (!L.length && pc && wide > 0.9) for (const w of [0.85, 0.6, 0.3]) { L.push(to(a, pc, w)); R.push(to(b, pc, w)); } pc = null; pw = wide; L.push(a); R.push(b); } flush();
    // (seen from the front the chest's own end shows too: its pale lower half, round to the bottom. Round the chest, where the
    // rings bend up into the neck, each four in a row are wrapped together: one smooth edge, no notch between two)
    const wrap = []; for (let k = chest - 4; k < chest + 6; k++) { const q = S[k], tg = S[k + 1].c.map((v, m) => v - S[k - 1].c[m]), tl = Math.hypot(...tg) || 1, w = 0.95 * artEase((tg[0] * view[0] + tg[1] * view[1] + tg[2] * view[2]) / tl, 0.35, 0.85) * (1 - artEase(P.lie, 0, 0.5)), ps = (arcs[k] || []).slice();
      if (w > 0.05) for (let i = 0; i <= 12; i++) { const h = -w + w * i / 6; ps.push(kit.P(...[0, 1, 2].map(m => q.at[m] + (-Math.cos(h) * q.n[m] + Math.sin(h) * q.z[m]) * q.r * 1.02 * (m === 1 ? K : RR)))); } wrap.push(ps); }
    if (P.lie < 0.5) for (let k = 0; k + 3 < wrap.length; k++) if (wrap.slice(k, k + 4).every(q => q.length)) on.push(artHull(wrap.slice(k, k + 4).flat()));
    const P2 = new Path2D(); for (const ps of on) { let ar = 0; ps.forEach((v, i) => { const u = ps[(i + 1) % ps.length]; ar += v[0] * u[1] - u[0] * v[1]; }); if (ar < 0) ps.reverse(); ps.forEach((v, i) => i ? P2.lineTo(...v) : P2.moveTo(...v)); P2.closePath(); }
    const paint = g => { X.save(); X.clip(P2, 'nonzero'); X.fillStyle = '#a7a27a'; X.fill(P2); X.fillStyle = '#c3bf8e'; X.fill(g.inner[0]); X.fillStyle = '#d5d1a3'; X.fill(g.inner[1]); X.restore(); }; paint.path = P2; return paint; };
  const ring = (q, k = 1.1) => ({ c: kit.P(...q.at), r1: q.r * RR * k, r2: q.r * RR * k, rot: 0 }), side = (S, i) => dOf(S[i].at) - D;
  const hc = H0(0.05, 0.02);
  // (what is over what takes a clear change to swap: near the line, a sway of the head or tail flicked it to and fro)
  const was = a.over2 || (a.over2 = {}), hold = (k, v, b) => { const r = v > (was[k] === undefined ? 0 : was[k] ? -b : b);  return was[k] = r; };
  const tD = hold('tail', side(tail, 8), 0.25) ? D + 0.3 : D - 0.6, nD = hold('neck', side(neck, 6), 0.3) ? D + 0.4 : D - 0.4, hD = nD + (hold('head', dOf(hc) - dOf(neck[5].at), 0.08) ? 0.16 : -0.1);
  // (the trunk and neck take the strip of the tail's root only: a tail curled up behind showed its underside on the shoulder)
  const root = tail.slice(-8, -1), paleT = belly([...tail.slice(0, -1), ...trunk.slice(0, -1), ...neck], tail.length + trunk.length - 2), pale = belly([...root, ...trunk.slice(0, -1), ...neck], root.length + trunk.length - 1);
  const body = [piece(tD, hide, SH, () => run(tail), { nm: 'tail', line: LINE, cut: ring(trunk[0]), over: paleT }), piece(D, hide, SH, () => run(trunk), { nm: 'trunk', line: LINE, cut: [ring(trunk[0]), ring(neck[0])], over: pale }),
    piece(nD, hide, SH, () => run(neck), { nm: 'neck', line: LINE, cut: [ring(neck[0]), ring(neck[1])], over: pale })];
  // each run's light (its neighbours' ends with it: no rim at a joint)
  const scr = S => [S.map(q => kit.P(...q.at)), S.map(q => q.r * RR)], runs = [[...tail, ...trunk.slice(1, 5)], [...tail.slice(-5, -1), ...trunk, ...neck.slice(1, 5)], [...trunk.slice(-5, -1), ...neck]].map(S => artInner(...scr(S)));
  body.forEach((g, i) => g.inner = runs[i]);
  // --- the head: a round skull running into a blunt snout, a jaw under it, two short thick horns
  body.push(piece(hD, hide, SH, () => { blob(hide[1], H0, 0.05, 0.02, 0, 0.165, 0.148, 0.165, 'h'); tube(hide[1], [H0(0.08, 0.015), H0(0.17, 0.005), H0(0.32, -0.03), H0(0.45, -0.055), H0(0.56, -0.075)], [0.15, 0.14, 0.105, 0.085, 0.07].map(r => r * HS * RR), 'h'); }, { line: LINE, cut: ring(neck[neck.length - 1], 1.0) }));
  { const h = [[0.03, 0.02, 0.165], [0.17, 0.01, 0.145], [0.32, -0.03, 0.105], [0.45, -0.055, 0.085], [0.56, -0.075, 0.07]]; body[3].inner = artInner(h.map(q => kit.P(...H0(q[0], q[1]))), h.map(q => q[2] * HS * RR)); }
  if (o.jaw2 > 0.1) piece(hD - 0.03, [C.glow], null, () => { const q = [J0(0.04, 0.02), H0(0.14, -0.08), H0(0.44, -0.1), J0(0.36, 0)].map(m => kit.P(...m)); kit.parts.push({ path: () => { q.forEach((v, i) => i ? X.lineTo(...v) : X.moveTo(...v)); X.closePath(); } }); });
  piece(hD - 0.02, ['#39463a', '#48573f'], [1.2], () => tube(C.dark, [J0(0, -0.005), J0(0.42, -0.035)], [0.072 * HS * RR, 0.042 * HS * RR], 'h'), { line: LINE });
  for (const z of [-1, 1]) { const q = v => H0((1 - v) ** 2 * -0.03 + 2 * (1 - v) * v * -0.21 + v * v * -0.36, (1 - v) ** 2 * 0.11 + 2 * (1 - v) * v * 0.23 + v * v * 0.42, z * (0.085 + 0.075 * v)), f = hold('horn' + z, dOf(H0(-0.03, 0.11, z * 0.085)) - dOf(hc) + 0.09, 0.04);
    piece(f ? Math.max(hD, nD) + 0.05 : hD - 0.05, ['#b9ac8b', C.horn], [0.9], () => tube(C.horn, [0, 0.33, 0.66, 1].map(q), [0.042, 0.037, 0.028, 0.013].map(r => r * HS * RR), 'h'), { line: LINE }); }
  // the brow, a dark plate over each eye that faces us; a nostril
  for (const z of [-1, 1]) { const f = kit.faces([H0(0.17, 0.1, z)[0] - H0(0.17, 0.1, 0)[0], K * 0.7, H0(0.17, 0.1, z)[2] - H0(0.17, 0.1, 0)[2]]), v = artEase(f, 0.05, 0.4); if (v < 0.1) continue;
    piece(hD + 0.09, ['#232b25', '#3c4a3d'], [0.8], () => tube('#000', [H0(0.05, 0.12, z * 0.13), H0(0.16, 0.112, z * 0.128), H0(0.27, 0.065, z * 0.105)], [0.02, 0.034, 0.012].map(r => r * HS * v * RR), 'h'), { bare: true });
    const n = kit.P(...H0(0.55, -0.03, z * 0.045)); list.push({ d: hD + 0.06, tones: ['#1a211b'], bare: true, parts: [{ path: () => { X.moveTo(n[0] + 0.55 * v, n[1]); X.arc(n[0], n[1], 0.55 * v, 0, Math.PI * 2); } }] }); }
  // (an eye: a yellow almond's round, a slit down it; shut, a line)
  for (const z of [-1, 1]) { const at = [0.17, 0.062, z * 0.132], n = [0.35, 0.45, z], open = 1 - P.eyeShut, w = artEye(kit, H0, at, n, 1.75), pu = artEye(kit, H0, at, n, 1.45, 0.01); if (!w) continue; const c = kit.P(...H0(...at)), c1 = kit.P(...H0(at[0] + 0.1, at[1] - 0.01, at[2])), r = Math.atan2(c1[1] - c[1], c1[0] - c[0]);
    list.push({ d: hD + 0.06, tones: ['#12160f'], bare: true, parts: [{ path: () => { flatEye(X, w, c, r, 1.25, 0.28 + 0.92 * open); } }] });
    if (open > 0.25) { list.push({ d: hD + 0.07, tones: [C.eye], bare: true, parts: [{ path: () => flatEye(X, w, c, r, 0.95, 0.75 * open) }] }); if (pu) list.push({ d: hD + 0.08, tones: ['#12160f'], bare: true, parts: [{ path: () => flatEye(X, pu, c, r, 0.36, 0.85 * open) }] }); } }
  // --- spikes: the full row down the back, biggest over the shoulders
  { let row = 0, was0 = 0; const line = [...neck.slice(1).reverse().slice(1).map(q => [q, nD, 1]), ...trunk.slice().reverse().map(q => [q, D, 1]), ...tail.slice(0, -1).reverse().map(q => [q, tD, 1])], unit = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); }, end = (i, n) => Math.max(0, Math.min(n - 1, i)), soft = (vs, w) => { while (w--) vs = vs.map((v, i) => v.map((c, m) => c * 0.5 + (vs[end(i - 1, vs.length)][m] + vs[end(i + 1, vs.length)][m]) * 0.25)); return vs; };
    // (their upright eased from joint to joint, their lean along the back's own line: every one stands off it alike, whatever the bend)
    const ups = soft(line.map(([q]) => unit(q.n)), 40), top = line.map(([q], i) => q.c.map((v, m) => v + ups[i][m] * q.r * 0.93)), runs2 = soft(top.map((_, i) => unit(top[end(i + 1, top.length)].map((b, m) => b - top[end(i - 1, top.length)][m]))), 40), cum = [0]; for (let i = 1; i < top.length; i++) cum.push(cum[i - 1] + Math.hypot(...top[i].map((v, k) => v - top[i - 1][k])));
    const nN = neck.length - 2, N = 12, len = cum[cum.length - 1], x0 = 0.16, x1 = len - 0.2; for (let k = 0; k < N; k++) { const w = x0 + (x1 - x0) * k / (N - 1); let i = 1; while (i < cum.length - 1 && cum[i] < w) i++; const v = (w - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]), [q, own] = line[v > 0.5 ? i : i - 1], c = top[i].map((b, m) => top[i - 1][m] + (b - top[i - 1][m]) * v);
      const mixV = vs => unit(vs[i].map((b, m) => vs[i - 1][m] + (b - vs[i - 1][m]) * v)), tg = mixV(runs2), up0 = mixV(ups), dt = up0.reduce((a2, b, m) => a2 + b * tg[m], 0), nu = unit(up0.map((b, m) => b - tg[m] * dt)); const u = k / (N - 1), h = 0.33 * (u < 0.3 ? 0.62 + 0.38 * u / 0.3 : 1 - 0.55 * (u - 0.3) / 0.7), b2 = 0.31 * h;
      const at3 = (al, up, ac) => px(c.map((b, m) => b + tg[m] * al + nu[m] * up + q.z[m] * ac)), pt = (...v2) => kit.P(...at3(...v2)), hull = artHull([pt(0.5 * h, h, 0), pt(-b2, -0.05, 0), pt(b2, -0.05, 0), pt(0, -0.04, 0.16 * h), pt(0, -0.04, -0.16 * h)]), faces = nu[0] * view[0] + nu[1] * view[1] + nu[2] * view[2] + 0.12, fk = hold('spike' + k, faces, 0.05);
      // (the nearer spike over the farther. By a joint it stands on both runs, so the nearer run doesn't cut its foot — but one on
      // the shoulders stays behind a neck that rises in front of it)
      const near = [-3, 3].map(j => line[end(i + j, line.length)][1]), neckOf = i < nN, base = neckOf ? Math.max(nD, i > nN - 6 ? D : nD) : Math.max(own, ...near.filter(v2 => v2 !== nD)), dv = dOf(px(c)), dl = dv - (k ? was0 : dv), order = 0.012 * (row = k ? row + (hold('row' + k, dl, 0.04) ? 1 : -1) * Math.max(0.01, Math.abs(dl)) : dv); was0 = dv;
      piece((fk ? base + 0.04 : own - 0.04) + order, ['#232b25', '#3c4a3d'], [1.1], () => kit.parts.push({ ms: [at3(0.5 * h, h, 0), at3(-b2, 0, 0), at3(b2, 0, 0)], path: () => { hull.forEach((p2, j) => j ? X.lineTo(...p2) : X.moveTo(...p2)); X.closePath(); } }), { nm: 'spike' + k + '#', line: LINE, lw: 1.1 }); } }
  // --- the spade on the tail's tip
  { const h = artHull(tailEnd.map(m => kit.P(...px(m)))); piece(tD + (hold('spade', dOf(px(tailEnd[0])) - dOf(tail[0].at), 0.06) ? 0.09 : -0.02), ['#232b25', '#3c4a3d'], [1.6], () => kit.parts.push({ ms: tailEnd.map(px), path: () => { h.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.closePath(); } }), { nm: 'spade', line: LINE }); }
  // --- legs: a thigh melting into the flank, knee, shin and hock, three toes and their claws
  const cp = cos(P.pitch), spc = sin(P.pitch), legs = [], feet = [], shoulders = [];
  // (end-on or side-on two legs stand at one depth: which leads is kept, not traded at every step)
  const leftOn = hold('left', dOf(B(0, 0.62, 0.28)) - dOf(B(0, 0.62, -0.28)), 0.05), foreOn = hold('fore', dOf(B(0.36, 0.62, 0)) - dOf(B(-0.45, 0.62, 0)), 0.05);
  [[0, -0.29], [1, 0.29], [2, -0.27], [3, 0.27]].forEach(([i, z]) => { const hind = i < 2, L = DRAGON_LEG[hind ? 'hind' : 'fore'], hx = hind ? -0.45 : 0.36, hy = 0.62, sd = dragonStride(a.phase, i), lie = (hind ? P.lieH : P.lieF) ?? P.lie;
    const hw = bm(hx, hy), tw = [hw[0] + sd.x * DRAGON_STRIDE * P.g, DRAGON_FOOT + (DRAGON_LIFT * 1.8 * sd.up + sd.heel) * P.g], bx = tw[0] - P.bodyX, by = tw[1] - P.bodyY; let tx = bx * cp + by * spc - hx, ty = -bx * spc + by * cp - hy;
    if (!hind && P.reach > 0.2) { const pw = P.ck * 5.5 + (z > 0 ? 0 : Math.PI), w = Math.min(1, (P.reach - 0.2) * 2); tx += (0.2 + 0.14 * sin(pw) - tx) * w; ty += (Math.max(ty, -0.3 + 0.1 * cos(pw)) - ty) * w; }
    const T = DRAGON_TUCK[hind ? 'hind' : 'fore'], [h, k, fa0, fl] = dragonLegPose(L, T, tx, ty, lie), kx = hx + sin(h) * L.th, ky = hy - cos(h) * L.th, qx = kx + sin(h + k) * L.sh, qy = ky - cos(h + k) * L.sh, ax = qx + sin(fa0) * fl, ay = qy - cos(fa0) * fl;
    const out = T.out * lie * Math.sign(z) * 0.5, zk = z + out * 0.6, za = z + out, Hp = B(hx, hy, z), g = hind ? 1 : 0.84, s = dOf(Hp) - D, far = ez(-s, -0.05, 0.4), near = dOf(Hp) - dOf(B(hx, hy, 0)), late = 0.2 * ez(-near, 0, 0.12), gone = 1 - Math.max(hind ? ez(s, late, 0.3 + late) : 0, hind ? ez(near, 0.08, 0.36) : ez(near, 0.04, 0.24)), dN = D + (hind ? 0.25 : !foreOn ? 0.2 : lie < 0.5 ? 0.43 : 0.33) + (z > 0 === leftOn ? 0.008 : 0), dF = D - 1 + (z > 0 === leftOn ? 0.02 : 0) + (hind !== foreOn ? 0.04 : 0);
    const tn = hide.map((c, n) => artMix(c, '#2a352c', 0.5 * far)), A3 = bm(ax, ay, za), fa = -P.pitch + sd.roll * P.g * (1 - lie), toe = (hind ? 0.5 : 0.35) * lie * Math.sign(z), ft = fr((x, y, w) => { const x1 = x * cos(toe); return [A3[0] + x1 * cos(fa) - y * sin(fa), A3[1] + x1 * sin(fa) + y * cos(fa), za + w + x * sin(toe)]; });
    const pts = [B(hx, hy + 0.03, z), B((hx + kx) / 2, (hy + ky) / 2, (z + zk) / 2), B(kx, ky, zk), B(qx, qy, za), ...(fl ? [B(ax, ay, za)] : [])], rs = [0.2 * g, 0.152 * g, 0.106, fl ? 0.082 : 0.07, 0.068].slice(0, pts.length).map(r => r * RR);
    const tf = sd.toe * P.g * (1 - lie), tp = (x, y, w) => ft(DRAGON_TOE_BASE + x * cos(tf) - y * sin(tf), -0.06 + x * sin(tf) + y * cos(tf), w), toes = [-1, 0, 1].map(cz => [cz ? 0.1 : 0.12, cz * 0.065]);
    // (a leg stands beside the body: over it as the leg's own side turns to us — a hind one also from behind, a front one never
    // from the front, where the chest bulges ahead of it)
    // (turning from one side to the other the belly's edge draws back up off a leg, never the whole thigh out at once)
    for (const [d, w] of [...(gone > 0 ? [[dF, {}]] : []), ...(gone < 1 ? [[dN, {}]] : [])]) {
    piece(d + 0.001, ['#c4b896', C.horn], [0.5], () => { for (const [len, zz] of toes) tube(C.horn, [tp(len - 0.01, 0.004, zz * 1.7), tp(len + 0.11, -0.03, zz * 2.05)], [0.031 * RR, 0.006 * RR], 'l'); }, { nm: 'claw' + i + (d < D), ...w });
    piece(d + 0.002, tn, [1.1, 2.6], () => { blob(C.body, ft, 0.03, -0.045, 0, 0.115, 0.055, 0.1, 'l'); for (const [len, zz] of toes) tube(C.body, [tp(-0.03, 0.005, zz), tp(len, 0, zz * 1.7)], [0.045 * RR, 0.035 * RR], 'l'); }, { nm: 'foot' + i + (d < D), line: LINE, lw: 1.2, ...w });
    const lg = piece(d + (0.003), tn, SH, () => tube(C.body, pts, rs, 'l'), { nm: 'leg' + i + (d < D ? 'far' : 'near'), line: LINE, ...w, cut: d > D ? { c: kit.P(...B(hx, hy + 0.12, z)), r1: 0.235 * RR, r2: 0.235 * RR, rot: 0 } : null, ...(d > D ? { edge: pale.path } : {}) }); if (d > D && gone > 0) { lg.gone = [gone, pts, rs, ft]; lg.fore = !hind; }  lg.inner = artInner(pts.map(q => kit.P(...q)), rs); if (d > D) lg.inner.forEach((q, n) => q.addPath(runs[1][n])); legs.push(lg); }
    if (!hind && gone < 1) shoulders.push({ c: kit.P(...B(hx, hy + 0.05, z)), r1: 0.24 * RR, r2: 0.24 * RR, rot: 0 }); feet.push([[ft(-0.06, -0.05, 0), 0.11 * RR], [ft(0.2, -0.05, 0), 0.135 * RR]]); });   // (its shadow shows round the paw: it stands on the ground)
  body[2].cut = [...body[2].cut, ...shoulders];
  // --- wings: one wing, its joints between their rest — laid round the body's own curve, the wrist up over the shoulder, the
  // fingers swept back along the ribs — and the shared open spread (dragonWingJoints)
  const carry = dragonWingCarry(P), wa = P.wingAng ?? carry.ang, wp = P.wingAng === undefined ? carry.pitch : 0, fo = ez(P.open, 0.04, 0.42);
  const wings = [], webs = []; for (const sd of [-1, 1]) { const J = dragonWingJoints(P.wingAng === undefined ? carry.fd : 1 - P.open, P.sl, sd), up = sin(wa), ow = cos(wa), cw = cos(wp), sw = sin(wp);
    const at = q => B(0.1 + q[0] * cw, 1.02 + q[0] * sw * ow + q[1] * up, sd * (0.27 + q[1] * ow - q[0] * sw * up)), s = sd * (cos(o.hd0) - sin(o.hd0)), wGone = fo > 0.05 ? (hold('wing' + sd, s + 0.35, 0.08) ? 0 : 1) : 1 - ez(s, -0.7, -0.05);
    const on = (q, r) => { const v = at(q), w = dragonWingRest(...r, P.chest), u = B(w[0], w[1], sd * w[2]); return v.map((c, m) => u[m] + (c - u[m]) * fo); }, L = DRAGON_WING_REST;
    const S = on(J.S, L.S), E = on(J.E, L.E), W = on(J.W, L.W), Bk = on(J.B, L.B), F = J.F.map((q, k) => on(q, L.F[k])), M = J.M.map((q, k) => on(q, L.M[k])), R = J.R.map((q, k) => on(q, L.F[3].map((c, m) => c + (L.B[m] - c) * (k + 1) / 5)));
    const pp = m => kit.P(...m), polyOf = ms => { const v = ms.map(pp); let ar = 0; v.forEach((p2, i) => { const q = v[(i + 1) % v.length]; ar += p2[0] * q[1] - q[0] * p2[1]; }); if (ar < 0) v.reverse(); kit.parts.push({ ms, path: () => { v.forEach((p2, i) => i ? X.lineTo(...p2) : X.moveTo(...p2)); X.closePath(); } }); };
    const web = [[S, E, W, F[3], ...R, Bk], [W, ...F.flatMap((q, k) => k < 3 ? [q, M[k]] : [q])]]; if (fo > 0.05) webs.push(web);
    // (and a resting wing goes behind the back from its lower edge up)
    // (a neck standing nearer than the wing's root covers it)
    const hid = hold('root' + sd, dOf(neck[2].at) - dOf(S), 0.05) ? { behind: { by: [body[2]], edge: new Path2D(), near: artRunPath(new Path2D(), [S, E].map(pp), [0.09 * RR, 0.09 * RR]), off: [0, 0] } } : {};
    const ys = [S, E, W, Bk, ...F].map(m => pp(m)[1]), yl = Math.max(...ys) + 3, yh = Math.min(...ys) - 5;
    for (const [d, w] of [...(wGone > 0 ? [[D - 0.5, {}]] : []), ...(wGone <= 0 ? [[D + 0.47, {}]] : wGone < 1 ? [[D + 0.47, { wipe: { at: [0, yl + (yh - yl) * wGone], n: [0, -1] } }]] : [])]) {
    { const g = piece(d, ['#434f44', '#58665a', '#6b7a69'], [1.6, 3.6], () => { web.forEach(polyOf); tube('#000', [W, F[0]], [0.05 * RR, 0.02 * RR], 'w'); }, { line: LINE, over: () => { X.fillStyle = '#4c594e'; for (let k = 0; k < 3; k++) { X.beginPath(); [W, F[k], M[k]].forEach((q, n) => n ? X.lineTo(...pp(q)) : X.moveTo(...pp(q))); X.fill(); } }, nm: 'web' + sd + (d < D), fade: 1 - wGone, ...w }); if (d > D || wGone >= 1) wings.push(g); }
    for (const q of F.slice(1, -1)) piece(d + 0.002, ['#222b24'], null, () => tube('#000', [W, q], [0.02 * RR, 0.007 * RR], 'w'), { nm: 'bone' + sd + (d < D), bare: true, ...w });
    piece(d + 0.004, ['#2b352c', '#526150'], [0.9], () => tube('#000', fo > 0.02 ? [S, E, W] : [E, W], (fo > 0.02 ? [0.062 * fo, 0.03 + 0.022 * fo, 0.054] : [0.03, 0.054]).map(r => r * RR), 'w'), { nm: 'arm' + sd + (d < D), line: LINE, lw: 1.2, ...w, ...(d > nD ? hid : {}) }); } }
  // --- what lies over what: the wing and the head shade the body under them, the trunk the legs it stands over
  const shadeBy = (g, by, dx, dy) => { const was = g.over; g.over = g2 => { if (was) was(g2); X.fillStyle = 'rgba(14,20,16,0.3)'; for (const q of by) if (q.d > g.d) { X.save(); if (q.fade !== undefined) X.globalAlpha *= q.fade; X.translate(dx, dy); X.fill(q.path); X.restore(); } }; };
  const wd = 1.6 + 1.8 * fo; for (const g of [body[0], body[1], ...legs.filter(q => q.d > D)]) shadeBy(g, wings, wd * 0.8, wd * 1.5); for (const g of [body[1], body[2]]) shadeBy(g, [body[3]], 1.4, 3);
  for (const g of legs) if (g.d < D) shadeBy(g, [body[1]], 1, 4);
    else if (g.gone) { const [gone, pts, rs, ft] = g.gone, sp = pts.map(q => kit.P(...q)), by = [body[1], body[2]], near = artRunPath(new Path2D(), [...sp, kit.P(...ft(-0.03, -0.05, 0)), kit.P(...ft(0.24, -0.05, 0))], [...rs, 0.1 * RR, 0.1 * RR].map(r => r + 2));
      // (the body's edge draws back the way it lies from the leg: up off a hind leg, in across the chest off a front one)
      const c0 = kit.P(...neck[1].at), dv = g.fore ? [c0[0] - sp[0][0], Math.min(-1, c0[1] - sp[0][1])] : [0, -1], dl = Math.hypot(...dv), u = dv.map(v => v / dl), dot = q => q[0] * u[0] + q[1] * u[1];
      const amt = (1 - gone) * Math.max(0, Math.max(...sp.map((q, i) => dot(q) + rs[i])) - Math.min(...[...trunk, neck[1]].map(q => dot(kit.P(...q.at)) - q.r * RR)) + 3), off = [u[0] * amt, u[1] * amt], edge = new Path2D();
      const was = g.over; g.over = g2 => { if (was) was(g2); X.fillStyle = 'rgba(14,20,16,0.3)'; X.save(); X.translate(1, 4); X.fill(edge); X.restore(); }; g.behind = { by, edge, near, off }; }
  // --- its shadow: every part's own circle laid on the ground, a little down the light by its height (so far as a standing dragon's)
  if (!window._maskDraw && !window._povDraw) { const g2 = new Path2D(), flat = q => { const c = kit.P(q[0], 0, q[2]), h = Math.min(q[1], 1.3 * K); return [c[0] + h * 0.16, (c[1] + h * 0.05) * 2]; }, lay = (S, k = 1) => artRunPath(g2, S.map(q => flat(q.at || q[0])), S.map(q => (q.at ? q.r * RR : q[1]) * k));
    lay([...tail, ...trunk, ...neck], 0.92); lay([[H0(0.03, 0.02), 0.15 * RR], [H0(0.3, -0.03), 0.11 * RR], [H0(0.56, -0.07), 0.06 * RR]]); for (const q of feet) lay(q);
    const poly = ms => { const v = ms.map(m => flat(m)); let ar = 0; v.forEach((p2, i) => { const q = v[(i + 1) % v.length]; ar += p2[0] * q[1] - q[0] * p2[1]; }); if (ar < 0) v.reverse(); v.forEach((p2, i) => i ? g2.lineTo(...p2) : g2.moveTo(...p2)); g2.closePath(); };
    poly(artHull3(tailEnd.map(px), flat)); for (const w of webs) for (const m of w) poly(m);
    const g3 = new Path2D(); g3.addPath(g2, new DOMMatrix([1, 0, 0, 0.5, 0, 0])); X.fillStyle = SHADOW_FILL; X.fill(g3); }
  const back = o.puffs.filter(q => q.d <= D), front = o.puffs.filter(q => q.d > D); for (const q of back) q.draw(); artPieces(list); for (const q of front) q.draw(); }
// The wing at rest, each joint as [x along the body, degrees round it from the spine, tiles off the hide].
const DRAGON_WING_REST = { S: [0.14, 48, 0], E: [-0.12, 84, 0.03], W: [0.3, 46, 0.1], B: [-0.14, 88, 0], F: [[-0.86, 32, 0.07], [-0.8, 55, 0.06], [-0.6, 76, 0.05], [-0.34, 94, 0.04]], M: [[-0.62, 44, 0.05], [-0.5, 66, 0.045], [-0.3, 84, 0.04]] };
function dragonWingRest(x, deg, off, chest = 0){ const Q = DRAGON_SPINE, h = deg * Math.PI / 180; let i = 1; while (i < Q.length - 3 && Q[i + 1][0] < x) i++; const v = Math.max(0, Math.min(1, (x - Q[i][0]) / (Q[i + 1][0] - Q[i][0]))), m = c => Q[i][c] + (Q[i + 1][c] - Q[i][c]) * v, k = 1 + chest;
  return [x, m(1) + (m(2) * k + off) * Math.cos(h), (m(3) * k + off) * Math.sin(h)]; }
// A run of circles joined up (screen points, radii) added to a path, every part wound one way.
function artRunPath(P2, sp, rs){ for (let i = 0; i < sp.length; i++) { const [x0, y0] = sp[i], r0 = rs[i]; P2.moveTo(x0 + r0, y0); P2.arc(x0, y0, r0, 0, Math.PI * 2); if (i + 1 === sp.length) break;
    const [x1, y1] = sp[i + 1], r1 = rs[i + 1], l = Math.hypot(x1 - x0, y1 - y0) || 1e-6, nx = -(y1 - y0) / l, ny = (x1 - x0) / l; P2.moveTo(x0 - nx * r0, y0 - ny * r0); P2.lineTo(x1 - nx * r1, y1 - ny * r1); P2.lineTo(x1 + nx * r1, y1 + ny * r1); P2.lineTo(x0 + nx * r0, y0 + ny * r0); P2.closePath(); } return P2; }
// A round run's light: its middle tone and its bright one, each a slimmer run lying toward the light by its own girth — smooth
// down the whole length, never cornered where its circles meet.
const ART_IN = [[0.2, 0.92], [0.52, 0.76]];
const artInner = (sp, rs) => ART_IN.map(([o, k]) => artRunPath(new Path2D(), sp.map(([x, y], i) => [x - ART_L[0] * rs[i] * o, y - ART_L[1] * rs[i] * o]), rs.map(r => r * k)));
const artHull3 = (ms, f) => { const by = new Map(ms.map(m => { const q = f(m); return [q, m]; })); return artHull([...by.keys()]).map(q => by.get(q)); };
function flatEye(P2, path, c, r, kx, ky){ const m = new Path2D(), sv = X; X = m; try { path(); } finally { X = sv; } const M = new DOMMatrix().translate(c[0], c[1]).rotate(r * 180 / Math.PI).scale(kx, ky).rotate(-r * 180 / Math.PI).translate(-c[0], -c[1]); P2.addPath(m, M); }
function artHull(ps){ ps = ps.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = []; for (const q of ps) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of ps.slice().reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); } return lo.slice(0, -1).concat(up.slice(0, -1)); }
