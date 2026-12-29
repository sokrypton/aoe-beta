// ---- The Wizard (the Monastery's healer), both views: his shape, his poses, what he is doing (viewer-only) ----
// A robe, a cape and a wide-brimmed bending hat of his team's colour, a white beard, a gnarled staff curled round a light.
// Rings are [x, y, radius] in art px (x forward, y down, the feet at 5); pov3d.js stands the same rings up in the round.
const WIZ_COL = { gold: '#e8b93c', beard: '#f7f7f4', boot: '#8a5a30', wood: '#9a6536', light: '#8ff0d8' };
const WIZ_ROBE = [[0, 3.1], [4.7, 3.05], [5.3, 2.7], [5.25, 1.6], [4.9, -2.5], [4.6, -6], [4.1, -9], [2.6, -11], [1.4, -12], [0, -12.2]];
const WIZ_CAPE = [[5.5, -6.9], [5.35, -7.9], [4.7, -9.5], [3.4, -11], [2.3, -11.8]];
const WIZ_HAT = { brim: [6.4, -16.1, 0.7], cone: [[0, -16.4, 4.1], [-0.3, -19.4, 2.9], [-1.2, -22.4, 1.8], [-2.9, -24.8, 0.9], [-4.6, -25.6, 0.35]] };
// (hung from the cheeks to a point on the chest)
const WIZ_BEARD = [[1.6, -13, 3.1], [2.9, -11.2, 3.2], [3.9, -9, 2.8], [4.6, -6.6, 1.9], [5, -4.4, 0.95], [5, -3.4, 0.3]];
// (…what of it is out of his head, a ball of 4 round (0, -14): outlined with the rest it lay over his face)
const WIZ_BEARD_OUT = WIZ_BEARD.flatMap(([x, y, r]) => Array.from({ length: 48 }, (_, i) => { const a = i / 24 * Math.PI; return [x + r * Math.cos(a), y, r * Math.sin(a)]; })).filter(([x, y, z]) => x * x + (y + 14) ** 2 + z * z > 16);
// the cape: his team's colour, darker
const wizDarks = new Map(), wizDark = tc => { let c = wizDarks.get(tc); if (!c) wizDarks.set(tc, c = '#' + [1, 3, 5].map(i => Math.round(parseInt(tc.slice(i, i + 2), 16) * 0.8).toString(16).padStart(2, '0')).join('')); return c; };
// The staff, [height over the hand, forward, thickness]: one bent branch, thick at its curl and thin at its tip, wrapped
// round the light; two snapped twigs. light: [height, forward, size]
const WIZ_STAFF = { knots: [[-9.8, 0.5, 0.65], [-5, 0.9, 0.8], [-1, 0, 0.85], [3, -0.7, 0.85], [7, 0.2, 0.9], [10.3, 0.1, 1.05], [13, -1.1, 1.2], [15.9, -1, 1.25], [18.2, 1, 1.2], [18.6, 3.7, 1.1], [17, 6, 1], [14.2, 6.4, 0.85], [12.1, 4.9, 0.65], [11.9, 3.1, 0.4]],
  twigs: [{ pts: [[10.8, -0.2], [12.2, -2], [13.8, -2.7]], r: [0.8, 0.6, 0.4] }, { pts: [[3.6, -0.5], [4.6, 0.9], [5.9, 1.7]], r: [0.75, 0.55, 0.4] }], light: [15.2, 2.7, 2.7] };
// (the knots run through as one smooth curve)
{ const K = WIZ_STAFF.knots, n = 5, out = [];
  for (let i = 0; i + 1 < K.length; i++) for (let j = 0; j < n || (i + 2 === K.length && j === n); j++) { const u = j / n, a = K[Math.max(0, i - 1)], b = K[i], c = K[i + 1], d = K[Math.min(K.length - 1, i + 2)];
    out.push(b.map((v, q) => 0.5 * (2 * v + (c[q] - a[q]) * u + (2 * a[q] - 5 * v + 4 * c[q] - d[q]) * u * u + (3 * v - a[q] - 3 * c[q] + d[q]) * u * u * u))); }
  WIZ_STAFF.shaft = out.map(q => q.slice(0, 2)); WIZ_STAFF.radii = out.map(q => q[2]); }
const WIZ_GRIP = [3.7, -6, 8.8], WIZ_DROP = [3.7, -6, 7.3];   // (where he holds it; where it falls from)
// The poses: staff in the right hand, planted a little on with each step. Healing: the open hand raised toward the
// wounded, the staff lifted and its light aglow (glow 0..1).
const WIZARD_POSE = {
  walk: t => { const p = villagerWalkPose(t), sw = p.feet[1][0]; return { ...p, hands: [p.hands[0], [WIZ_GRIP[0], WIZ_GRIP[1] - 0.35 * sw, WIZ_GRIP[2]]], staff: 0.05 - 0.05 * sw }; },
  idle: t => ({ ...villagerIdlePose(t), hands: [[2.6, -4.6, -3.4], WIZ_GRIP], staff: 0.05 }),
  heal: t => { const s = easeC(Math.min(1, Math.min(t, 1 - t) * 4)), w = Math.sin(t * Math.PI * 4) * 0.5 * s;
    return { feet: [[-1.2, 0], [1.2, 0]], hands: [[3 + 4.2 * s, -6 - 6.5 * s + w, -4.4], [WIZ_GRIP[0] + 1.2 * s, WIZ_GRIP[1] - 3 * s + w * 0.6, WIZ_GRIP[2]]], torso: { yaw: 0, lean: -0.05 * s, dip: 0 }, staff: 0.05 + 0.08 * s, glow: s, light: 'heal' }; },
};
// falling: his legs slide out past the robe's foot as he goes over
const wizFallFeet = p => p.feet.map(([x, l]) => [x, l - 3.6 * Math.min(1, (p.fall || 0) / (Math.PI / 2)) ** 2]);
// …converting: the same gesture. light: which magic it is, its colour the light's all the while (WIZ_LIGHT)
WIZARD_POSE.convert = t => ({ ...WIZARD_POSE.heal(t), light: 'convert' });
// The light in his staff by what he is doing: [itself, its shade, its glow]
const WIZ_LIGHT = { rest: [WIZ_COL.light, 'rgba(20,90,110,0.3)', '#beffeb'], heal: ['#5fd862', 'rgba(10,80,30,0.35)', '#b4ff9e'], convert: ['#a764f5', 'rgba(50,10,110,0.38)', '#d9adff'] };
// What a wizard is doing ({ kind, t, opt }, as soldierAction): a healing gesture once begun is played to its end.
const WIZ_CAST = T30(80), wizCasts = new Map();   // id → { t0, till, kind }: animTicks
function wizardAction(e, stride, clk){
  const opt = { unit: 'wizard' };
  if (isUnitMoving(e)) { wizCasts.delete(e.id); return { kind: 'walk', t: ((stride / WALK_TILES.walk) % 1 + 1) % 1, opt }; }
  let c = wizCasts.get(e.id); if (c && (clk < c.t0 || clk > c.till + WIZ_CAST)) { wizCasts.delete(e.id); c = null; }
  if (e.healId != null && !c) wizCasts.set(e.id, c = { t0: clk, till: clk + WIZ_CAST, kind: 'heal' });
  if (c) { if (e.healId != null) { c.kind = e.order && e.order.kind === 'convert' ? 'convert' : 'heal'; while (c.till <= clk) c.till += WIZ_CAST; }
    if (clk < c.till) return { kind: c.kind, t: ((clk - c.t0) / WIZ_CAST) % 1, opt }; }
  return { kind: 'idle', t: villagerWorkPhase(e, 'idle', clk), opt };
}

// ---- 2D (drawPerson2D's buildPerson hands over its kit k: projections, painters, layers) ----
const wizRing2D = (m, x, y, r, n = 24) => Array.from({ length: n }, (_, k) => m(x + r * Math.cos(k / n * Math.PI * 2), y, r * Math.sin(k / n * Math.PI * 2)));
// the arc of a ring that faces us, on screen
function wizNear2D(k, m, x, y, r){ const q = wizRing2D(m, x, y, r, 48), c = m(x, y, 0), nr = q.map(v => k.faces(v.map((w, j) => w - c[j])) >= 0), s = nr.findIndex((v, i) => v && !nr[(i + 47) % 48]);
  return Array.from({ length: 48 }, (_, i) => (s + i) % 48).filter(i => nr[i]).map(i => k.P(...q[i])); }
// The robe's gold hem; fallen with its foot toward us, the robe is open and his legs come out of it (true)
function wizRobe2D(k, dying){
  const { add, P, mU, BODY } = k, hem = [...wizNear2D(k, mU, 0, 2.95, 5.1), ...wizNear2D(k, mU, 0, 1.4, 5.25).reverse()];
  if (hem.length > 4) add(WIZ_COL.gold, BODY + 0.0005, loadPoly(hem), 'body', false);
  if (!dying) return false;
  const c0 = mU(0, 0, 0), open = k.faces(mU(0, 1, 0).map((v, i) => v - c0[i])) > 0.02;
  if (open) for (const [r, col, d] of [[5.1, WIZ_COL.gold, 0.003], [4.35, k.tc, 0.004], [4.35, 'rgba(0,0,0,0.3)', 0.0041]]) add(col, BODY + d, loadPoly(wizRing2D(mU, 0, 3.1, r, 32).map(q => P(...q))), 'body', false);
  return open;
}
// The cape over the shoulders, the white hair, the face, the beard, the hat (a little up: seen from the map's height its brim
// would hide his eyes)
function wizHead2D(k){
  const { add, blob, P, faces, mU, mH, H0, front, hatUp, onTop, shadeClip, tc } = k;
  const cape = loadPoly(loadHull(WIZ_CAPE.flatMap(([r, y]) => Array.from({ length: 24 }, (_, i) => { const a = i / 24 * Math.PI * 2; return P(...mU(r * Math.cos(a), y, r * 1.04 * Math.sin(a))); }))));
  add(wizDark(tc), H0 - 0.3, cape, 'cape'); shadeClip(cape, H0 - 0.299, 'cape', 1.3);
  const hm = [-1.1, -15.2, 0, 3.7, 3, 4.3], nape = blob(WIZ_COL.beard, mH, -1.2, -13.6, 0, 3.2, 3.5, 4, 'head').pt, hair = blob(WIZ_COL.beard, mH, ...hm, 'head');
  nape.d = H0 + (front > 0.1 ? 0.09 : 0.205); nape.outline = false; hair.pt.d = H0 + 0.1; artCrescent(k, hair, H0 + 0.11, 'head', 0.55);
  k.face(hm);
  { const c0 = mU(0, -8, 0), seen = Math.max(front, faces(mU(1, -8, 0).map((v, i) => v - c0[i]))) > -0.15, d = seen ? H0 + 0.25 : k.BODY - 1, path = loadPoly(loadHull(WIZ_BEARD_OUT.map(q => P(...mH(...q)))));
    add(WIZ_COL.beard, d, path, 'cape'); shadeClip(path, d + 0.001, 'cape', 1); }
  const UP = 1, [bR, y0, bH] = WIZ_HAT.brim, bY = y0 - UP, C = WIZ_HAT.cone.map(([x, y, r]) => [x, y - UP, r]), brim = blob(tc, mH, 0, bY, 0, bR, bH, bR, 'head'); brim.pt.d = onTop(0.4); artCrescent(k, brim, brim.pt.d + 0.0005, 'head', 0.6);
  // (the bending cone: hulls between its rings, filled as one)
  const cone = C.slice(1).map((q, i) => loadPoly(loadHull([...wizRing2D(mH, ...C[i]), ...wizRing2D(mH, ...q)].map(v => P(...v))))), path = () => { for (const f of cone) f(); }, dC = onTop(0.41);
  add(tc, dC, path, 'head'); shadeClip(path, dC + 0.001, 'head', 1.3);
  const mid = C[0].map((v, i) => (v + C[1][i]) / 2); if (hatUp) add(WIZ_COL.gold, H0 + 0.415, loadPoly([...wizNear2D(k, mH, ...C[0]), ...wizNear2D(k, mH, ...mid).reverse()]), 'head', false);
}
// The staff in his hand (o: his pose), or fallen beside him (age). d: its layer; it is one drawing, wood and light.
function wizStaff2D(k, d, o, age){
  const { add, tube, P, view } = k, dx = o ? null : dropXf(age, WIZ_DROP), h = o && o.hands[1], ln = o && o.staff, F = WIZ_STAFF, [lk, lf, lr] = F.light, g = (o && o.glow) || 0, [lit, shade, aura] = WIZ_LIGHT[(o && o.light) || 'rest'], haze = a => aura + Math.round(a * g * 255).toString(16).padStart(2, '0');
  const at = o ? (y, f = 0) => k.mG(h[0] + 0.6 + ln * y + f * 0.42, h[1] - y, h[2] + f * 0.9) : (y, f = 0) => (q => [q[0], 5 - q[1], q[2]])(dx([f * 0.42, -y, f * 0.9]));
  const pts = F.shaft.map(q => at(...q)), C3 = at(lk, lf), c = P(...C3), eye = q => q[0] * view[0] + q[1] * view[1] + q[2] * view[2], e0 = eye(C3);
  const disc = (r, x = 0, y = 0) => () => { X.moveTo(c[0] + x + r, c[1] + y); X.arc(c[0] + x, c[1] + y, r, 0, 7); X.closePath(); };
  // lit: its glow, and over it the wood's dark outline again
  if (g > 0) { add(haze(0.32), d - 0.002, disc(5 + 3 * g), 'tool', false); add(haze(0.42), d - 0.001, disc(3.4 + 1.6 * g), 'tool', false);
    const w = 1.1 / UNIT_SCALE, rim = (ps, r) => { const l = tube('#000', ps, r.map(v => v + w), 'tool'); l.d = d - 0.0005; l.outline = false; }; rim(pts, F.radii); for (const a of F.twigs) rim(a.pts.map(q => at(...q)), a.r); }
  // the wood — and over the light, whatever of it is nearer us than the light's middle and crosses it on screen, with its dark edge
  const wood = (ps, rs, dd) => { litTube(k, WIZ_COL.wood, ps, rs, dd, 'tool');
    const near = ps.map((q, i) => { const s = P(...q); return eye(q) > e0 && Math.hypot(s[0] - c[0], s[1] - c[1]) < lr + rs[i] + 0.6; });
    for (let i = 0; i < ps.length; i++) if (near[i] && !near[i - 1]) { let j = i; while (near[j + 1]) j++; const a = Math.max(0, i - 1), b = Math.min(ps.length, j + 2); if (b - a < 2) continue; const q = ps.slice(a, b), r = rs.slice(a, b);
      const line = tube('#000', q, r.map(v => v + 0.35), 'tool'), lp = line.path; line.d = d + 0.005; line.outline = false; line.path = () => { X.save(); X.beginPath(); disc(lr + 0.1)(); X.clip(); X.beginPath(); lp(); X.fill(); X.restore(); X.beginPath(); };
      litTube(k, WIZ_COL.wood, q, r, d + 0.006, 'tool').outline = false; } };
  wood(pts, F.radii, d); F.twigs.forEach((a, i) => wood(a.pts.map(q => at(...q)), a.r, d + 0.0002 * (i + 1)));
  add(lit, d + 0.002, disc(lr), 'tool');
  add(shade, d + 0.0025, () => { const r = lr * 0.95, x0 = c[0] + r * Math.cos(-0.5), y0 = c[1] + r * Math.sin(-0.5); X.moveTo(x0, y0); X.arc(c[0], c[1], r, -0.5, 2.2); X.quadraticCurveTo(c[0] + lr * 0.45, c[1] + lr * 0.45, x0, y0); X.closePath(); }, 'tool', false);
  add('#ffffff', d + 0.003, disc(lr * 0.32, -lr * 0.35, -lr * 0.38), 'tool', false);
  if (k.mark) k.mark('tool', [...k.steps(at(-9.8), at(14.5), 14), C3], 0.9, 0.7);
}

// ---- His magic at work, both views: his light on the ground, a stream of it to the one he works on, and there —
// healing — rings and rising crosses; converting, two ribbons winding up round it, faster as it turns, and a flash in
// its new team's colour. Drawn flat over the scene (the 3D: on its overlay), its places projected by the view:
// foot(u) → [x, y] in the view's own ground coords, P(x, y, h) → that spot h art px up, on screen.
const SPELL_COL = { heal: ['95,216,98', '214,255,196'], convert: ['157,84,245', '232,208,255'] };
const SPELL_IN = T30(12), SPELL_FLASH = T30(24), SPELL_TILE = UNIT_SCALE / (HALF_TW * Math.SQRT2);   // (SPELL_TILE: an art px along the ground, tiles)
const SPELL_BODY = u => u.utype === 'dragon' ? [1.5, 40] : isMountedUnit(u.utype) ? [0.55, 34] : u.utype === 'bear' ? [0.55, 22] : [0.4, 25];   // [ground radius, height]
const spells = new Map();   // wizard id → { w, u, kind, k (0..1: how far come up), share, flash }
let spellsAt = 0;
function spellsStep(){
  const dt = Math.max(0, Math.min(10, animTick - spellsAt)); spellsAt = animTick;
  for (const w of entities) { if (w.utype !== 'wizard' || w.healId == null || w.hp <= 0 || w.garrisonedIn) continue;
    const u = entitiesById.get(w.healId); if (!u) continue; const kind = w.castT > 0 ? 'convert' : 'heal', s = spells.get(w.id);
    if (s && s.u.id === u.id && s.kind === kind) { s.w = w; s.u = u; }   // (a rewind makes every unit anew)
    else spells.set(w.id, { w, u, kind, k: s ? s.k * 0.5 : 0, share: 0, flash: 0 }); }
  for (const [id, s] of spells) { const on = entitiesById.get(id) === s.w && s.w.healId === s.u.id && s.w.hp > 0 && !s.w.garrisonedIn;
    if (on) { s.k = Math.min(1, s.k + dt / SPELL_IN); s.share = s.kind === 'convert' ? castShare(s.w) : 0; continue; }
    if (s.kind === 'convert' && !s.flash && s.u.team === s.w.team && s.u.hp > 0) s.flash = 1e-6;   // (it is his side's)
    if (s.flash) s.flash += dt / SPELL_FLASH; s.k -= dt / SPELL_IN;
    if (s.k <= 0 && (!s.flash || s.flash >= 1)) spells.delete(id); }
  if (window.playSound) spellSounds([...spells.values()].filter(s => s.w.healId === s.u.id && entitiesById.get(s.w.id) === s.w && s.w.hp > 0));
}
const spellSeen = u => { const x = Math.round(u.x), y = Math.round(u.y); return y >= 0 && y < MAP && x >= 0 && x < MAP && fog[y][x] === 2; };
const SPELL_VIEW2D = { heading: w => w.dir * Math.PI / 4, foot: u => { const f = unitFootScreen(u), g = mapToScreen(u.x, u.y); return [u.x, u.y, f.x - g.sx, f.y - g.sy - HALF_TH]; },
  P: (x, y, h) => { const s = mapToScreen(x, y); return { sx: s.sx, sy: s.sy + HALF_TH - h * UNIT_SCALE * Math.sqrt(3) / 2 }; } };   // (a height seen from the map's angle)
// under: what lies on the ground or behind the one worked on; else what is over them
function drawSpells(under, V = SPELL_VIEW2D){
  if (under) spellsStep();
  if (!spells.size) return;
  X.save(); X.lineCap = X.lineJoin = 'round';
  for (const s of spells.values()) { if (spellSeen(s.u) || spellSeen(s.w)) drawSpell(s, under, V); }
  X.restore();
}
function drawSpell(s, under, V){
  const [col, pale] = SPELL_COL[s.kind], t = animTick / 30, k = easeC(Math.max(0, Math.min(1, s.k))), at = u => { const [x, y, ox = 0, oy = 0] = V.foot(u), f = (dx, dy, h) => { const q = V.P(x + dx, y + dy, h); return q.behind ? null : [q.sx + ox, q.sy + oy]; }; f.x = x; f.y = y; return f; };
  const W = at(s.w), T = at(s.u), w0 = W(0, 0, 0), t0 = T(0, 0, 0); if (!w0 || !t0) return;
  const [R, H] = SPELL_BODY(s.u), TAU = Math.PI * 2, beat = 0.5 + 0.5 * Math.sin(t * 5);
  // (a ground circle as this view shows it: half its width and height on screen, a tile across)
  let ew = 0, eh = 0; for (let i = 0; i < 8; i++) { const q = T(Math.cos(i * Math.PI / 8), Math.sin(i * Math.PI / 8), 0); if (!q) return; ew = Math.max(ew, Math.abs(q[0] - t0[0])); eh = Math.max(eh, Math.abs(q[1] - t0[1])); }
  const px = ew * SPELL_TILE, el = eh / ew;   // (an art px on screen)
  const pool = ([x, y], r, a, flat = el, c = col) => { X.save(); X.translate(x, y); X.scale(1, flat); const g = X.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(0.45, `rgba(${c},${a * 0.5})`); g.addColorStop(1, `rgba(${c},0)`); X.fillStyle = g; X.beginPath(); X.arc(0, 0, r, 0, TAU); X.fill(); X.restore(); };
  const ring = (r, a, lw, c = pale) => { X.strokeStyle = `rgba(${c},${a})`; X.lineWidth = lw * px; X.beginPath(); X.ellipse(t0[0], t0[1], r * ew, r * eh, 0, 0, TAU); X.stroke(); };
  // a tapering band through points [x, y, ·, its breadth there 0..1], w px at the widest
  const band = (q, w, c) => { if (q.length < 2) return; const L = [], N = []; q.forEach((p, i) => { const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, o = w * p[3]; L.push([p[0] - dy / l * o, p[1] + dx / l * o]); N.push([p[0] + dy / l * o, p[1] - dx / l * o]); });
    X.fillStyle = c; X.beginPath(); L.concat(N.reverse()).forEach((p, i) => i ? X.lineTo(...p) : X.moveTo(...p)); X.closePath(); X.fill(); };
  const flash = s.flash ? Math.min(1, s.flash) : 0, teamRGB = flash ? [1, 3, 5].map(i => parseInt(teamColor(s.u.team).slice(i, i + 2), 16)).join(',') : null;
  if (under) {
    if (k > 0) { pool(w0, 1.15 * ew, (0.5 + 0.12 * beat) * k * (V.lit || 1)); pool(t0, (R + 0.55) * ew, (0.45 + 0.3 * s.share) * k * (V.lit || 1)); }
    if (s.kind === 'heal') for (let i = 0; i < 2; i++) { const p = (t * 0.6 + i / 2) % 1; ring(R * 0.5 + p * (R * 0.5 + 0.25), 0.9 * (1 - p) * Math.min(1, p * 5) * k, 1.5); }
    else if (k > 0) { ring(R + 0.12, 0.85 * k, 1.3); }
    if (flash) { pool(t0, (R + 1.1) * ew, 0.8 * (1 - flash), el, teamRGB); }
  }
  // the ribbons (converting): two, winding up round it — their far halves behind it
  if (s.kind === 'convert' && k > 0) { const n = 60, spin = t * 3 + s.share * s.share * 16, top = H * (0.5 + 0.65 * s.share);
    for (let j = 0; j < 2; j++) { const pts = []; for (let i = 0; i <= n; i++) { const u = i / n, a = spin + j * Math.PI + u * 1.15 * TAU, r = (R + 0.1) * (1 - 0.3 * u), x = Math.cos(a) * r, y = Math.sin(a) * r, q = T(x, y, 2 + u * top), g = T(x, y, 0); if (!q || !g) return; pts.push([...q, (g[1] < t0[1]) === !!under, Math.sin(Math.PI * Math.pow(u, 0.8))]); }
      for (let i = 0; i < n;) { if (!pts[i][2]) { i++; continue; } let e = i; while (e < n && pts[e][2]) e++; band(pts.slice(i, e + 1), 2.3 * px, `rgba(${col},${0.85 * k})`); band(pts.slice(i, e + 1), 1 * px, `rgba(${pale},${k})`); i = e + 1; } } }
  if (under) return;
  // his light: where the staff's is as he holds it now (wizStaff2D's own sum), its glow and turning rays
  const dx = T.x - W.x, dy = T.y - W.y, l = Math.hypot(dx, dy) || 1, hd = V.heading ? V.heading(s.w) : Math.atan2(dy, dx), fx = Math.cos(hd), fy = Math.sin(hd), c0 = wizCasts.get(s.w.id), o = c0 ? WIZARD_POSE.heal(((animTick - c0.t0) / WIZ_CAST) % 1) : WIZARD_POSE.idle(0), h = o.hands[1], [lk, lf] = WIZ_STAFF.light,
    f = (h[0] + 0.6 + o.staff * lk + lf * 0.42) * SPELL_TILE, z = (h[2] + lf * 0.9) * SPELL_TILE, L = W(fx * f - fy * z, fy * f + fx * z, 5 - h[1] + lk); if (!L) return;
  if (k > 0) { pool(L, (15 + 3 * beat) * px, 0.75 * k, 1); pool(L, 8 * px, 0.8 * k, 1, pale);
    for (let i = 0; i < 8; i++) { const a = t * 0.7 + i * TAU / 8, r0 = 5 * px, r1 = (i % 2 ? 8 : 11 + 2.5 * beat) * px, h = 0.11; X.fillStyle = `rgba(${pale},${0.8 * k})`; X.beginPath(); X.moveTo(L[0] + r0 * Math.cos(a - h), L[1] + r0 * Math.sin(a - h)); X.lineTo(L[0] + r1 * Math.cos(a), L[1] + r1 * Math.sin(a)); X.lineTo(L[0] + r0 * Math.cos(a + h), L[1] + r0 * Math.sin(a + h)); X.fill(); }
    // the stream: a soft beam from the light over to its middle, and comets running along it
    const E = T(0, 0, H * 0.5), up = Math.min(20, 4 + 4 * l) * px, at2 = u => { const v = 1 - u, w = Math.sin(u * 7 - t * 6) * Math.sin(u * Math.PI) * 2.2 * px; return [L[0] * v + E[0] * u, L[1] * v + E[1] * u - 4 * u * v * up + w]; }, N = 28;
    const run = (u0, u1, f) => Array.from({ length: N + 1 }, (_, i) => { const u = u0 + (u1 - u0) * i / N; return [...at2(u), 0, f(i / N)]; });
    const beam = run(0, k, u => 1 - 0.45 * u); band(beam, 4.2 * px, `rgba(${col},${0.22 * k})`); band(beam, 1.7 * px, `rgba(${col},${0.55 * k})`);
    const count = Math.max(2, Math.round(l * 0.9)), len = 0.75 / Math.max(1.5, l);
    for (let i = 0; i < count; i++) { const h = ((t * 2.4 / Math.max(1.5, l) + i / count) % 1) * (1 + len), a = Math.max(0, h - len), b = Math.min(1, h) * k; if (b <= a) continue; band(run(a, b, u => u < 0.82 ? Math.pow(u / 0.82, 1.5) : Math.sqrt(Math.max(0, 1 - ((u - 0.82) / 0.18) ** 2))), 2.2 * px, `rgba(${pale},${0.95 * k})`); }
  }
  // healing: small crosses rising round it
  if (s.kind === 'heal' && k > 0) for (let i = 0; i < 5; i++) { const p = (t * 0.45 + i / 5) % 1, a = i * 2.4 + Math.floor(t * 0.45 + i / 5) * 1.7, q = T(Math.cos(a) * (R + 0.05), Math.sin(a) * (R + 0.05), 4 + p * (H + 6)); if (!q) continue;
    const r = 2.9 * px * Math.min(1, p * 6, (1 - p) * 3), o = k; if (r < 0.2) continue;
    for (const [c, g] of [['24,92,40', 0.55], [pale, 0]]) { X.fillStyle = `rgba(${c},${o})`; const e = g * px * 1.4, b = r * 0.36; X.fillRect(q[0] - r - e, q[1] - b - e, 2 * (r + e), 2 * (b + e)); X.fillRect(q[0] - b - e, q[1] - r - e, 2 * (b + e), 2 * (r + e)); } }
  if (flash) { const c = T(0, 0, H * 0.5), o = 1 - flash; pool(c, (H * 0.6 + 26 * flash) * px, 0.9 * o, 1, '255,255,255'); X.strokeStyle = `rgba(${teamRGB},${o})`; X.lineWidth = 3 * px * o; X.beginPath(); X.ellipse(t0[0], t0[1], (R + 1.1 * flash) * ew, (R + 1.1 * flash) * eh, 0, 0, TAU); X.stroke(); }
}
