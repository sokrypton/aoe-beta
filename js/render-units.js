// A unit's heading as drawn, in eighths of a turn (viewer-only): eased round to `want` (its own: e.dir) at its kind's pace,
// rad an authored tick, slowing as it comes round — in ART_TURN_Q steps (cached poses). First seen, or after a gap: as it is.
const ART_TURN = { scout: 0.16, knight: 0.14, tradecart: 0.075, ram: 0.06, trebuchet: 0.05 }, ART_TURN_FOOT = 0.26, ART_TURN_Q = 32, artTurns = new Map();
function artTurn(e, want = e.dir !== undefined ? e.dir : e.utype === 'ram' || e.utype === 'trebuchet' || e.utype === 'tradecart' ? 7 : 0){
  if (!UNITS[e.utype]) return want;
  if (e.utype === 'sheep' || e.utype === 'bear') { const s = (e.utype === 'sheep' ? sheep2DState : bear2D).get(e.id); return s && s.hd !== undefined ? s.hd / Math.PI * 4 : want; }   // (they ease their own: the shadow keeps under them)
  const now = (tick + (typeof accumulator === 'undefined' ? 0 : Math.max(0, Math.min(1, accumulator / timeStep)))) * 30 / TPS, s = artTurns.get(e.id), w = want * Math.PI / 4; if (!s) { artTurns.set(e.id, { h: w, at: now }); return want; }
  const dt = now - s.at, d = Math.atan2(Math.sin(w - s.h), Math.cos(w - s.h)), r = (ART_TURN[e.utype] || ART_TURN_FOOT) * Math.max(0.35, Math.min(1, Math.abs(d) / 0.6)); s.at = now;
  if (dt < -2 || dt > 30) s.h = w; else if (dt > 0) s.h += Math.max(-r * dt, Math.min(r * dt, d));
  return Math.abs(Math.atan2(Math.sin(w - s.h), Math.cos(w - s.h))) < 1e-3 ? want : ((Math.round(s.h / (2 * Math.PI) * ART_TURN_Q) % ART_TURN_Q) + ART_TURN_Q) % ART_TURN_Q * 8 / ART_TURN_Q; }
// The dragon turns by the sim, a step a tick (dragonTurn): drawn part way from its last heading to this one, as every unit's
// place is (withDrawPositions) — a jump (a rider's aimed fire) or a gap is taken at once. Viewer-only.
const artFaces = new Map();
function artFace(e){ const f = e.faceAng; if (f === undefined) return f; let s = artFaces.get(e.id); if (!s || tick < s.at) artFaces.set(e.id, s = { p: f, f, at: tick });
  if (tick !== s.at) { s.p = tick - s.at > 4 ? f : s.f; s.f = f; s.at = tick; }
  const d = Math.atan2(Math.sin(s.f - s.p), Math.cos(s.f - s.p)), u = typeof accumulator === 'undefined' ? 1 : Math.max(0, Math.min(1, accumulator / timeStep)); return Math.abs(d) > 0.8 ? s.f : s.p + d * u; }
// (a colour's share is how often it's listed)
const ART_HAIR = ['#ecc75c', '#ecc75c', '#ecc75c', '#b58e3d', '#7a4a24', '#7a4a24', '#a4532b', '#3f2b23'], ART_HAIR_DARK = ['#3f2b23', '#3f2b23', '#3f2b23', '#5e3925'];
const ART_SKIN = ['#f0cda4', '#f0cda4', '#e0b080', '#c98c58', '#a5683f'];   // (the deepest still light enough for the eyes and hair to read on it)
function artLook(id){ let n = Math.imul((id | 0) + 1, 0x9E3779B1); n = Math.imul(n ^ (n >>> 15), 0x85EBCA6B); n = (n ^ (n >>> 13)) >>> 0; const s = (n >>> 8) % 5, h = s >= 3 ? ART_HAIR_DARK : ART_HAIR; return { hair: h[n % h.length], skin: ART_SKIN[s] }; }
// the side away from the light (upper left), as a layer of its own over a kit's part: a crescent on an ellipse (b: what blob
// returns), a band down the far edge of a tube, or half of a flat face
const ART_SHADE = 'rgba(20,10,50,0.2)', ART_HIDE = 'rgba(22,10,16,0.26)', ART_L = [0.6, 0.8];
function artCrescent(k, b, d, grp, k0 = 0.5, col = ART_SHADE){ const a0 = Math.atan2(ART_L[1], ART_L[0]) - b.rot, c = Math.cos(b.rot), s = Math.sin(b.rot), ca = Math.cos(a0), sa = Math.sin(a0);
  const pt = (q, th) => { const u0 = q * Math.cos(th), v0 = Math.sin(th), u = (u0 * ca - v0 * sa) * b.r1, v = (u0 * sa + v0 * ca) * b.r2; return [b.c[0] + u * c - v * s, b.c[1] + u * s + v * c]; }, ps = [];
  for (let i = 0; i <= 14; i++) ps.push(pt(1, -Math.PI / 2 + i / 14 * Math.PI)); for (let i = 14; i >= 0; i--) ps.push(pt(k0, -Math.PI / 2 + i / 14 * Math.PI));
  artPoly(k, ps, d, grp, col); }
function artPoly(k, ps, d, grp, col = ART_SHADE, cut = null){ k.add(col, d, () => { if (cut) { X.save(); X.beginPath(); X.rect(-300, -300, 600, 600); X.moveTo(cut.c[0] + cut.r1 * Math.cos(cut.rot), cut.c[1] + cut.r1 * Math.sin(cut.rot)); X.ellipse(cut.c[0], cut.c[1], cut.r1, cut.r2, cut.rot, 0, Math.PI * 2); X.clip('evenodd'); X.beginPath(); }
  X.moveTo(...ps[0]); for (const q of ps.slice(1)) X.lineTo(...q); X.closePath(); if (cut) { X.fill(); X.restore(); X.beginPath(); } }, grp, false); }
function artTube(k, pts, r, d, grp, w = 0.9, cut = null, col = ART_SHADE){ const s = pts.map(q => k.P(...q)), n = s.length, R = i => Array.isArray(r) ? r[i] : r;
  const N = s.map((_, i) => { const a = s[Math.max(0, i - 1)], b = s[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
  const L = N.map(v => v[0] * ART_L[0] + v[1] * ART_L[1]), g = L.reduce((a, b) => a + b, 0) < 0 ? -1 : 1;
  const at = (i, q) => [s[i][0] + N[i][0] * g * q, s[i][1] + N[i][1] * g * q];
  artPoly(k, s.map((_, i) => at(i, R(i))).concat(s.map((_, i) => at(n - 1 - i, R(n - 1 - i) * (1 - w * Math.max(0, L[n - 1 - i] * g))))), d, grp, col, cut); }
// the half of a flat piece (a line down its middle, a to b, its two edges at +v and -v) turned from the light
const artFarSide = (k, at) => { const a = k.P(...at(1)), b = k.P(...at(-1)); return (a[0] - b[0]) * ART_L[0] + (a[1] - b[1]) * ART_L[1] > 0 ? 1 : -1; };
// the far edge of a convex outline (screen points), w deep where it faces most away from the light, thinning round to nothing
function artEdge(k, ps, w, d, grp, col = ART_SHADE){ const n = ps.length, cx = ps.reduce((a, q) => a + q[0], 0) / n, cy = ps.reduce((a, q) => a + q[1], 0) / n;
  const N = ps.map((q, i) => { const a = ps[(i + n - 1) % n], b = ps[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6; let x = (b[1] - a[1]) / l, y = -(b[0] - a[0]) / l; if (x * (q[0] - cx) + y * (q[1] - cy) < 0) { x = -x; y = -y; } return [x, y, x * ART_L[0] + y * ART_L[1]]; });
  const i0 = N.findIndex((v, i) => v[2] > 0 && N[(i + n - 1) % n][2] <= 0); if (i0 < 0) return; w /= Math.max(0.4, ...N.map(v => v[2]));   // (a log lying toward the light keeps its full shade)
  const run = [(i0 + n - 1) % n]; for (let j = 0; j < n && N[(i0 + j) % n][2] > 0; j++) run.push((i0 + j) % n); run.push((run[run.length - 1] + 1) % n);
  artPoly(k, run.map(i => ps[i]).concat(run.slice(1, -1).reverse().map(i => [ps[i][0] - N[i][0] * w * N[i][2], ps[i][1] - N[i][1] * w * N[i][2]])), d, grp, col); }
// a convex outline (screen points) cut to the part of it past t along n from c
const artPast = (ps, c, n, t) => { const h = q => (q[0] - c[0]) * n[0] + (q[1] - c[1]) * n[1] - t, out = [];
  ps.forEach((q, i) => { const b = ps[(i + 1) % ps.length], u = h(q), v = h(b); if (u >= 0) out.push(q); if (u * v < 0) out.push([q[0] + (b[0] - q[0]) * u / (u - v), q[1] + (b[1] - q[1]) * u / (u - v)]); }); return out; };
// a tube, a ball with its shaded side (at its own depth: added after it, painted next)
const litTube = (k, col, pts, r, d, grp, w = 0.9) => { const t = k.tube(col, pts, r, grp); t.d = d; artTube(k, pts, r, d, grp, w, null, ART_HIDE); return t; };
const litBall = (k, col, m, x, y, z, rx, ry, rz, d, grp, k0 = 0.45, shade = ART_HIDE) => { const b = k.blob(col, m, x, y, z, rx, ry, rz, grp); b.pt.d = d ?? b.pt.d; artCrescent(k, b, b.pt.d, grp, k0, shade); return b; };
// The swing's angle at phase ph (0..1, the hit at SWORD_HIT) — both views' sword swing (pov3d follows the same arc).
const SWORD_HIT = 0.52;
function swordSwingCurve(ph){
  if(ph<0.35){let t=ph/0.35;return 0.5+0.65*t*t;}                        // windup -> 1.15
  if(ph<0.52){let t=(ph-0.35)/0.17;return 1.15-2.5*(1-Math.pow(1-t,3));} // strike -> -1.35
  if(ph<0.68){let t=(ph-0.52)/0.16;return -1.35+0.25*t;}                 // settle -> -1.1
  let t=(ph-0.68)/0.32;return -1.1+1.6*(t*t*(3-2*t));                    // recover -> 0.5
}

// The swing's arc at angle ssa (art px, +x the attack direction, y down): the grip's offset from its rest anchor
// (ox, oy) orbiting the shoulder — base: the orbit radius (mounted 3.4, on foot 4.2) — and the blade's canvas rotation
// rot (0 up, π/2 forward). Wide and DRAMATIC (user call): the grip rises over the head at the windup and drives down
// through the strike. The radius is BOOSTED past the neutral on the windup side so the HAND genuinely rises OVER the
// head (a short cocked radius left the overhead drama all wrist, user caught it); the boost is zero AT the neutral
// (s = sin 0.5), so the orbit lands exactly ON the rest anchor and engage can't pop. The blade: OVER THE HEAD at the
// windup (tipped back ~−69°), down through vertical, HORIZONTAL at the strike — never past it into the ground.
function swordSwingArc(ssa, base){
  const s = Math.sin(ssa), phi = -0.63 - 1.3*ssa;
  const r = base - 1.2*s + 18*Math.max(0, s - 0.479), r0 = base - SWING_NEUTRAL.rs;
  return { ox: -r0*SWING_NEUTRAL.cos + r*Math.cos(phi), oy: -r0*SWING_NEUTRAL.sin + r*Math.sin(phi), rot: 1.366 - 1.275*ssa - 0.831*ssa*ssa };
}
// Should this unit be showing its attack/harvest ANIMATION right now? It must
// be the SAME predicate the sim fires on — inWeaponRange (js/logic.js) — never a
// re-spelling: a looser gate swings at thin air, a tighter one shoots in silence
// (this file's own copy omitted the ranged +0.5 slack, so an archer hitting a
// mill from range+0.4 played no draw at all). Render-only: reads sim state,
// never writes it.
function inActionRange(e){
  if(e.__animAttack) return true;            // style-gallery preview swings freely
  if(!e.target) return false;
  let t = entitiesById.get(e.target);
  if(!t || t.hp<=0) return false;
  return inWeaponRange(e, t);                // THE shared gate (js/logic.js)
}




// Uniform size multiplier for every drawn character (units and corpses).
const UNIT_SCALE = 1.25;

// Swing-orbit neutral pose (angle 0.5): the orbit centre anchored so the swing's neutral frame lands exactly on the
// rest grip (engage can't pop); the blade-angle constant (swordSwingArc) stands the NEUTRAL blade dead vertical and
// tips the windup PAST vertical before the strike sweeps forward.
const SWING_NEUTRAL = (() => {
  let p0 = -0.8 - 0.96*0.5;
  return { rs: 1.2*Math.sin(0.5), cos: Math.cos(p0), sin: Math.sin(p0) };
})();

// ---- POSE RIG ----
// Body-local 3D anchors (lat = the unit's RIGHT, fwd = the facing
// direction, up) projected per dir through the iso camera: screen
// position, DEPTH (draw order) and arm choice DERIVE from one 3D pose
// instead of per-dir tables; the mounts' profileHeld carries the one
// deliberate exception (profile sort pin).
// C1 = 1/√2 makes profile forward = 1 screen px per body px (how all
// existing art offsets were authored); C2 = C1·(HALF_TH/HALF_TW).
// Depth = world (x+y) toward the camera; the body center is depth 0.
const RIG_DIRV = [[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]]; // SE,S,SW,W,NW,N,NE,E
const RIG_C1 = Math.SQRT1_2, RIG_C2 = RIG_C1 * 0.5;
// Per-dir FORWARD screen basis {sx,sy,d}; the RIGHT basis is row
// (d+2)&7 — the right of facing d is the facing two dirs clockwise.
const RIG = RIG_DIRV.map(([wx, wy]) => {
  let n = Math.hypot(wx, wy), x = wx / n, y = wy / n;
  return { sx: (x - y) * RIG_C1, sy: (x + y) * RIG_C2, d: (x + y) * RIG_C1 };
});
// ---- skeleton decay art (drawBones2D and the trade cart's ox): pov3d's bone and socket ----
const BONE = '#e8e0cc', BONE_HOLE = '#2a241c';

// ---- vehicle wreck helpers (trade cart + battering ram death) ----
// Projection basis for a vehicle corpse: the same RAM_AXES bases the live
// art uses, resolved from the corpse's stored dir/facing — 5 authored bases
// + the sprite mirror give every death facing without per-view authoring.
function corpseVehicleAxes(c){
  let d = mirroredDir({ dir: c.dir !== undefined ? c.dir : 7, facing: c.facing || 1 });
  if (d === 7) return SIDE_AXES; // E/W wrecks lie in true side elevation
  return RAM_AXES[d] || SIDE_AXES;
}
// One detached wheel at the origin of the current (vehicle-scaled) space:
// squash 0.85 ≈ still upright on its rim → 0.5 = lying flat on the ground.
// Style matches the vehicle's LIVE wheels: the cart's are open spoked rims,
// the ram's are solid wooden discs with a single spoke line (`solid`).
function drawFallenWheel(R, squash, seed, weathered, lw, solid){
  X.save(); X.scale(1, squash);
  if (solid) {
    X.fillStyle=weathered?'#8d8271':'#5a4630'; X.strokeStyle='#000'; X.lineWidth=lw;
    X.beginPath();X.arc(0,0,R,0,Math.PI*2);X.fill();X.stroke();
    X.strokeStyle=weathered?'#6f675a':'#3a2c1c'; X.lineWidth=1/UNIT_SCALE;
    X.beginPath();X.moveTo(-Math.cos(seed)*R*0.8,-Math.sin(seed)*R*0.8);X.lineTo(Math.cos(seed)*R*0.8,Math.sin(seed)*R*0.8);X.stroke();
  } else {
    // see-through chariot ring: rim annulus + spokes, open between them
    X.beginPath();
    X.arc(0,0,R,0,Math.PI*2); X.arc(0,0,R-1.5,0,Math.PI*2,true);
    X.fillStyle=weathered?'#8d8271':'#6b543a'; X.fill('evenodd');
    X.strokeStyle='#000'; X.lineWidth=lw;
    X.beginPath();X.arc(0,0,R,0,Math.PI*2);X.stroke();
    X.beginPath();X.arc(0,0,R-1.5,0,Math.PI*2);X.stroke();
    X.strokeStyle=weathered?'#9a917f':'#8a6a4a'; X.lineWidth=1.3/UNIT_SCALE;
    for(let k=0;k<3;k++){
      let A=seed+k*Math.PI/3;
      X.beginPath();X.moveTo(-Math.cos(A)*R*0.85,-Math.sin(A)*R*0.85);X.lineTo(Math.cos(A)*R*0.85,Math.sin(A)*R*0.85);X.stroke();
    }
  }
  X.fillStyle=weathered?'#9a917f':'#8a6a4a';
  X.strokeStyle='#000'; X.lineWidth=0.7/UNIT_SCALE;
  X.beginPath();X.arc(0,0,R*0.24,0,Math.PI*2);X.fill();X.stroke();
  X.restore();
}

// Battering ram death — pov3d's ramModel wreck, projected (ramWreck2D): the wheels tip off one by one, the shed drops
// its clearance with a dust thud, the walls and gables topple outward, the log falls from its slings, the roof's slopes
// come down on it. At CORPSE_SKEL the wood weathers grey where it lies. Render-only; one-time bursts gated through
// corpseImpactFxDone (resync-safe).
function drawRamCorpse(c, sx, sy, age, alpha){
  if (!corpseImpactFxDone.has(c.id)) {
    corpseImpactFxDone.add(c.id);
    spawnParticles(c.x, c.y, '#c9a15e', 12, 0.05, 2.2);
    spawnParticles(c.x, c.y, 'rgba(140,120,90,0.7)', 8, 0.02, 2.4);
  }
  if (age >= 540 && !corpseImpactFxDone.has(c.id+':thud')) {
    corpseImpactFxDone.add(c.id+':thud');
    spawnParticles(c.x, c.y, 'rgba(140,120,90,0.7)', 6, 0.03, 2.2); // shed hits the ground
  }
  if (age >= 1050 && !corpseImpactFxDone.has(c.id+':cave')) {
    corpseImpactFxDone.add(c.id+':cave');
    spawnParticles(c.x, c.y, 'rgba(140,120,90,0.7)', 7, 0.03, 2.4); // roof comes down
  }
  const h = (c.dir !== undefined ? c.dir : 7) * Math.PI / 4, grey = age >= CORPSE_SKEL, key = h.toFixed(3) + '|' + teamColor(c.team);
  // (settled or weathered it never changes: kept by heading; falling, built each frame)
  let parts = age > 1400 ? ramWreckCache.get(key + (grey ? 'g' : 's')) : null;
  if (!parts) { parts = ramWreck2D(h, age, grey, teamColor(c.team)); if (age > 1400) { if (ramWreckCache.size > 64) ramWreckCache.clear(); ramWreckCache.set(key + (grey ? 'g' : 's'), parts); } }
  X.save(); X.globalAlpha = alpha; X.translate(sx, sy); X.scale(UNIT_SCALE, UNIT_SCALE); paintParts(parts); X.restore();
}

function drawCorpse(c){
  let scr=mapToScreen(c.x,c.y);
  let sx=Math.round(scr.sx), sy=Math.round(scr.sy+HALF_TH);
  if(isOffscreen(sx,sy,50))return;
  
  let { ox, oy } = getUnitGroupOffset(c.id);
  sx += ox; sy += oy;
  let age = corpseAge(c);

  // AoE2-style death sequence, staged instead of popping in flat:
  // (1) the unit's own rig plays its death (a fall, a thrown rider, a rolled beast) with a dust puff as it lands;
  // (2) blood seeps out from under it and spreads over ~2s, drying to a brown stain over time;
  // (3) at CORPSE_SKEL it decays to bones (AoE2 skeleton stage), and only fades away in the last seconds of CORPSE_LIFE.
  const TOPPLE = 600;                                                   // (when the body is down: the puff, the blood)
  let alpha = age < CORPSE_LIFE - 3000 ? 1 : Math.max(0, 1 - (age - (CORPSE_LIFE - 3000)) / 3000);
  let big = isMountedUnit(c.utype) || isWildPredator(c); // horse/bear-sized corpse

  // Wooden vehicles get their own break-apart wreck sequences — they don't
  // topple like bodies (the cart's ox falls separately; the ram caves in).
  if (c.utype === 'tradecart') { drawTradeCartCorpse(c, sx, sy, age, alpha); return; }
  if (isNavalUnit(c)) { // it lists and goes down by the stern, fading under; rings spread where it was
    const u = Math.min(1, age / 2600), sink = u * u;
    if (!corpseImpactFxDone.has(c.id)) { corpseImpactFxDone.add(c.id); spawnParticles(c.x, c.y, '#c9a15e', 8, 0.04, 1.8); }
    if (sink < 1) { X.save(); X.globalAlpha = alpha * (1 - sink); X.translate(sx, sy); X.scale(UNIT_SCALE, UNIT_SCALE);
      { const r = boatRig2D((c.dir !== undefined ? c.dir : 7) * Math.PI / 4, { bob: -6 * sink, roll: 0.45 * u, pitch: 0.3 * sink, sail: 0, net: 0 }, teamColor(c.team), boatSpec(c)); X.strokeStyle = '#000'; X.lineWidth = 2.2 / UNIT_SCALE; r.base(); paintParts(r.rig); X.strokeStyle = '#000'; X.lineWidth = 2.2 / UNIT_SCALE; r.skin(); } X.restore(); }
    const r = (age % 1400) / 1400; X.save(); X.globalAlpha = alpha * (1 - r) * 0.6 * (age < 5000 ? 1 : 0); X.strokeStyle = '#ecf6f8'; X.lineWidth = 1.5;
    X.beginPath(); X.ellipse(sx, sy, 6 + 22 * r, 3 + 11 * r, 0, 0, Math.PI * 2); X.stroke(); X.restore(); return; }
  if (c.utype === 'ram') { drawRamCorpse(c, sx, sy, age, alpha); return; }
  if (c.utype === 'trebuchet') { // its collapse (trebWreck), chips at the blow and dust where each piece lands
    for (const [k2, at, n] of [['hit', 0, 10], ...Object.entries(TREB_DIE).map(([g, a]) => [g, a, g.startsWith('frame') || g === 'arm' ? 9 : 6])]) if (age >= at && !corpseImpactFxDone.has(c.id + ':' + k2)) {
      corpseImpactFxDone.add(c.id + ':' + k2); if (k2 === 'hit') spawnParticles(c.x, c.y, '#c9a15e', n, 0.05, 1.8); else spawnParticles(c.x, c.y, 'rgba(140,120,90,0.7)', n, 0.03, 2.2); }
    X.save(); X.globalAlpha = alpha; X.translate(sx, sy); X.scale(UNIT_SCALE, UNIT_SCALE);
    paintParts(trebRig2D((c.dir !== undefined ? c.dir : 7) * Math.PI / 4, { wreck: { age, weathered: age >= CORPSE_SKEL } }, teamColor(c.team))); X.restore(); return; }

  // Impact dust puff, once, the moment the body hits the ground (same
  // render-side particle spawning the sheep's grass nibbling uses).
  // Tracked in corpseImpactFxDone (js/core.js), not a `c.impactFx` field —
  // corpses get wholesale-replaced by every sync, which would wipe that
  // flag and re-trigger the puff repeatedly instead of once.
  if (age >= TOPPLE && !corpseImpactFxDone.has(c.id)) {
    corpseImpactFxDone.add(c.id);
    spawnParticles(c.x, c.y, 'rgba(140,120,90,0.7)', big ? 7 : 4, 0.02, big ? 2.2 : 1.6);
  }

  X.save();
  X.globalAlpha = alpha;

  // 1. Blood pool seeps out from under the body after impact, then dries
  //    from fresh red to a brown stain as the corpse ages
  let bp = Math.max(0, Math.min(1, (age - TOPPLE * 0.7) / 2000));
  if (bp > 0) {
    const rider = isMountedUnit(c.utype), spread = (1 - (1 - bp) * (1 - bp)) * (big && !rider ? 1.4 : 1); // ease-out growth
    // under the body: the villager rig falls backward; a thrown rider lies where he landed (drawPerson2D), not under his horse
    const at = rider ? projKit((c.dir || 0) * Math.PI / 4).P(-0.8 + 0.25 * HORSE_TILE, 0, -0.72 * HORSE_TILE - 13).map(v => v * UNIT_SCALE)
      : c.utype === 'bear' ? projKit((c.dir || 0) * Math.PI / 4).P(0, 0, -0.38 * HORSE_TILE).map(v => v * UNIT_SCALE)   // (the bear rolled a body-height onto its side)
      : [c.utype === 'villager' || FOOT_SOLDIERS.has(c.utype) ? -9 * UNIT_SCALE * c.facing : 0, 0];
    let dry = Math.max(0, Math.min(1, (age - 8000) / 8000));
    let poolA = 0.7 * Math.min(1, bp * 3) * (1 - dry * 0.55);
    X.fillStyle = 'rgba(' + Math.round(120 - 40*dry) + ', ' + Math.round(25*dry) + ', ' + Math.round(10*dry) + ', ' + poolA.toFixed(3) + ')';
    X.beginPath();
    X.ellipse(sx + at[0], sy + 3 + at[1], 9*UNIT_SCALE*spread, 4.5*UNIT_SCALE*spread, 0, 0, Math.PI * 2);
    X.fill();
  }

  // 2. Skeleton decay stage (AoE2): after CORPSE_SKEL the body is bones, where it came to rest (drawBones2D)
  if (age >= CORPSE_SKEL) { drawBones2D(c, sx, sy, age); X.restore(); return; }

  // 3. Fresh corpse: the unit's own rig, playing its death at the corpse's age (e.__deathAge) — every living detail at
  //    its living size. The pseudo-entity is cached on the corpse and frozen (path empty, no target).
  X.restore(); // blood pool used screen coords; drawUnit sets its own transform
  if(!c.pose){
    c.pose = {type:'unit', utype:c.utype, team:c.team, id:c.id, x:c.x, y:c.y,
      female:c.female, dir:7, facing:c.facing, facingNorth:false,
      path:[], target:null, buildTarget:null, task:null, order:null,
      hp:1, maxHp:1, carrying:0, carryType:null,
      lastX:c.x, lastY:c.y};
  }
  c.pose.__deathAge = age;
  if (c.dir != null) c.pose.dir = c.dir;   // (the rigs fall along the facing they died in)
  X.save();
  X.globalAlpha = alpha;
  drawUnit(c.pose);

  X.restore();
  return;
}

// The canvas is already mirrored via X.scale(e.facing,…) when a unit faces
// left, so left-pointing directions map onto their right-pointing twins and
// only right-facing poses ever need authoring. Was copy-pasted at every
// posed-sprite branch (bear, horse legs, scout).
// 8-direction index (0: SE, 1: S, 2: SW, 3: W, 4: NW, 5: N, 6: NE, 7: E) to
// the sprite's mirror (facing) and front/back (facingNorth) quadrant.
function setFacingFromDir(e, dir){
  if (dir === 0 || dir === 1 || dir === 7) {
    e.facing = 1; e.facingNorth = false; // SE, S, E (facing front-right)
  } else if (dir === 2 || dir === 3) {
    e.facing = -1; e.facingNorth = false; // SW, W (facing front-left)
  } else if (dir === 4) {
    e.facing = -1; e.facingNorth = true; // NW (facing back-left)
  } else if (dir === 5 || dir === 6) {
    e.facing = 1; e.facingNorth = true; // N, NE (facing back-right)
  }
}

// The sprite direction (0..7 = map angle k·45°) whose ON-SCREEN heading is nearest a map move (dx,dy): iso squashes
// the 8 map directions into uneven screen sectors, so an any-angle walk snapped in map angle could face 37° off.
const DIR_SCREEN_ANG = [0, 1, 2, 3, 4, 5, 6, 7].map(d => { const c = Math.cos(d * Math.PI / 4), s = Math.sin(d * Math.PI / 4); return Math.atan2((c + s) * HALF_TH, (c - s) * HALF_TW); });
function spriteDir(dx, dy){
  const a = Math.atan2((dx + dy) * HALF_TH, (dx - dy) * HALF_TW); let best = 0, bd = Infinity;
  for (let d = 0; d < 8; d++) { const g = Math.abs(Math.atan2(Math.sin(a - DIR_SCREEN_ANG[d]), Math.cos(a - DIR_SCREEN_ANG[d]))); if (g < bd) { bd = g; best = d; } }
  return best;
}
function mirroredDir(e){
  if (e.facing === -1) {
    if (e.dir === 2) return 0;      // SW -> SE
    if (e.dir === 3) return 7;      // W -> E
    if (e.dir === 4) return 6;      // NW -> NE
  }
  return e.dir;
}

// Per-ram last rolling-creak period that already played (render-side
// cosmetic state, like workSwingCycles for the villagers' work swing).
let ramCreakCycles = new Map();
let grazeCycles = new Map(); // per-sheep grazing-puff cycle (same pattern)

// ---- BATTERING RAM: one physical model, projected per view ----
// Every facing AND the ground shadow derive from these numbers, so
// proportions cannot drift between views. World units are local px at
// scale 1 (RAM_SCALE applied at draw time): X = movement axis (a),
// Y = width axis (b), Z = up (c).
// 2D walk cycles (legs, bobs, wheels) run on this clock, not animTick: a walk's ground speed is the same every way,
// but on screen one heading covers 0.63×–1.26× the px of another, so a fixed rate slid the feet. Viewer-only.
const _paceClk = new WeakMap();
function paceClock(e){
  let c = _paceClk.get(e); if (!c) _paceClk.set(e, c = { t: animTick, at: animTick });
  const d = animTick - c.at; c.at = animTick;
  if (d > 0) { const n = e.path && e.path[0]; let k = 1;
    if (n) { const dx = n.x - e.x, dy = n.y - e.y, w = Math.hypot(dx, dy); if (w > 1e-6) k = Math.hypot((dx - dy) * HALF_TW, (dx + dy) * HALF_TH) / (w * TILE_PX); }
    c.t += d * k; }
  return c.t;
}
// A rolling wheel's turn (rad) for a vehicle whose wheel radius is rPx art px
// (before UNIT_SCALE): rolled, not spun — the ground it covers (speed ×
// UNIT_PX_PER_TICK screen px a tick, animTick running at the authored 30/s)
// over its radius. Viewer-only: never unitMoveSpeed, which can clear the hashed
// groupSpeed (a render-side write would desync); the ram's rider boost is read here.
function wheelSpin(e, rPx){
  const sp = e.speed * (e.utype === 'ram' && e.garrison ? 1 + 0.08 * e.garrison.length : 1);
  return paceClock(e) * sp * UNIT_PX_PER_TICK * (TPS / 30) / (rPx * UNIT_SCALE) + e.id;
}
const RAM_DIM = {
  L: 12,      // body half-length (gable planes at a=±L)
  WE: 9.6,    // eave half-width (the roof's reach past the walls: 1.2)
  WB: 8.4,    // skirt-base half-width — a shed two abreast
  CB: 3,      // ground clearance (bottom of walls)
  CE: 9,      // eave height — also the log's axis height
  CR: 17,     // ridge height
  OV: 1.2,    // roof overhang past the gables
  RLOG: 2.6,  // log shaft radius → beam width 5.2 in EVERY projection
  RHEAD: 3.2, // (legacy head radius — the log is all wood now; kept for shadow math)
  HLEN: 2.8,  // (legacy head length)
  WR: 3,      // wheel radius
  WA: 8,      // axle spacing (three axles at a = -WA, 0, +WA)
  WTH: 1.4,   // wheel tread width along the axle
  SCALE: 1.45 // overall ram scale vs the unit grid
};
// Screen basis per authored facing (mirroredDir): u = movement axis,
// v = ground-plane width axis, height is always (0,-1).
// dir7 (E): u exactly horizontal (true profile heading); dir0/6 the 2:1
// iso diagonals; dir1/5 head-on with a widened v (see drawRamBody).
// Size-constancy factor for the true-profile pose (dir 7): a side
// ELEVATION of the same body spans only 2·L where the 3/4 views span
// 2·L·|u.x| + 2·(WE+WTH)·|v.x| — ~1.4x more. Classic sprite-art practice
// (AoE2 included) keeps silhouette presence roughly constant across
// facings, so the profile is drawn uniformly scaled by this factor about
// the ground anchor. Derived, not eyeballed:
//   K = (L·0.894 + (WE+WTH)·0.894) / L  for the current model ≈ 1.27
// Half-way between true elevation (1.0) and full span-matching (~1.27):
// full compensation overshot — the flat pose carries more solid mass than
// the 3/4s, so equal bounding span reads LARGER. Split the difference.
const RAM_PROFILE_K = (1 + 0.894 * (RAM_DIM.L + RAM_DIM.WE + RAM_DIM.WTH) / RAM_DIM.L) / 2; // ≈ 1.13
// TRUE side-elevation basis for the E/W profile facing: the cross axis
// projects nearly vertical (far side slightly up-screen, near side down),
// so the vehicle reads straight-on — "portrait" — instead of slightly
// rotated toward 3/4 like the generic dir-7 basis below. Used by the live
// trade cart and both vehicle wrecks; the live ram has its own hand-drawn
// profile pose that already reads straight.
const SIDE_AXES = { u:{x:1,y:0}, v:{x:0,y:0.38} };
const RAM_AXES = {
  7: { u:{x:1,y:0},          v:{x:-0.6,y:0.4} },
  0: { u:{x:0.894,y:0.447},  v:{x:-0.72,y:0.36} },
  1: { u:{x:0,y:0.55},       v:{x:1.25,y:0} },
  5: { u:{x:0,y:-0.55},      v:{x:1.25,y:0} },
  6: { u:{x:0.894,y:-0.447}, v:{x:0.72,y:0.36} }
};

// ---- BATTERING RAM (covered ram, AoE2 style) ----
// A rigid wooden shed on four wheels with a suspended log protruding from
// the front gable, drawn as a true iso box: every vertex is
// P(a,b,c) = a·u + b·v + c·(0,-1), where u is the body/movement axis in
// SCREEN space, v the ground-plane width axis and c the height. The five
// authored facings (mirroredDir 0,1,5,6,7) differ only in their u/v
// vectors and which faces/wheels are visible; dirs 2/3/4 come free from
// the facing mirror like every other unit. Called inside drawUnit's
// translated+mirrored context, so all coords are local px around the
// ground anchor at (0,0).
function drawRamBody(e){
  let useDir = mirroredDir(e);
  // dir7 (E) is pure screen-horizontal (tile (1,-1) → screen (64,0));
  // dir0/6 run along the 2:1 iso diagonals; dir1/5 point at/away from the
  // viewer (u vertical, foreshortened) with the width axis lying flat.
  // dir7 (E): the body axis u is EXACTLY horizontal — the ram points due
  // east/west in profile. The 3/4 richness (visible front gable + roof
  // pitch, vs the flat-topped-cart a true edge-on projection gives) comes
  // entirely from the skewed width axis v, which costs nothing in heading.
  // Head-on dirs 1/5 widen v: at true iso a shed pointing at the camera
  // is narrower than it is tall, which reads as a tent, not a vehicle.
  let ax = RAM_AXES[useDir] || RAM_AXES[7];
  let u = ax.u, v = ax.v;
  let P = (a,b,c) => ({ x: a*u.x + b*v.x, y: a*u.y + b*v.y - c });

  // All proportions come from the shared physical model (RAM_DIM above).
  const { L, WE, WB, CB, CE, CR, OV, RLOG, RHEAD, HLEN, WR, WA, WTH, SCALE } = RAM_DIM;

  let tc = teamColor(e.team);
  let rolling = e.path.length > 0;
  let ramming = (!!e.target && e.path.length === 0) || e.__animAttack;

  // Thrust cycle: slow windup 70% (log drags back), fast strike 30%
  // (ease-out cubic), one monotonic phase so an impact-per-cycle counter
  // can hook in later (workSwingCycles pattern).
  let dLog = 0, recoil = 0;
  if (ramming) {
    // ~45-tick cycle (1.5 game-s): a heavy ram swings SLOWLY (AoE2), and
    // the per-cycle impact boom needs the slower cadence to not spam.
    let phRaw = animTick*0.022 + e.id*0.4;
    let ph = ((phRaw % 1) + 1) % 1;
    // (pov3d's stroke: hauled back, slammed, recovering — the blow at MIL_IMPACT.ram of it, here as the cycle turns over)
    const t = (ph + MIL_IMPACT.ram) % 1;
    dLog = t < 0.55 ? -6 * easeC(t / 0.55) : t < 0.63 ? -6 + 10 * easeC((t - 0.55) / 0.08) : 4 * (1 - easeC((t - 0.63) / 0.37));
    recoil = Math.max(0, dLog) * 0.2;
    // One impact per thrust cycle, exactly when the strike lands (the
    // cycle counter rolls over at the end of the fast 30% strike phase).
    // Same counter pattern as the villagers' work swing (workSwingCycles):
    // detected by the COUNTER advancing, so no impact is dropped or
    // doubled at any game speed; never during the outline mask pass; only
    // with a real target (the gallery's __animAttack stays silent).
    let cyc = Math.floor(phRaw);
    if (!window._maskDraw && e.target && workSwingCycles.get(e.id) !== cyc) {
      if (workSwingCycles.has(e.id) && window.playSound) {
        playSound('ram_hit', e.x, e.y);
      }
      workSwingCycles.set(e.id, cyc);
    }
  }
  // Idle log sway — the only idle motion; a vehicle sits still.
  else if (!rolling) dLog = Math.sin(animTick*0.05 + e.id) * 0.4;

  // Rolling creak: a slow wooden groan while the ram is moving — sparse
  // (every ~3 game-s, staggered per unit), skipped at 4x speed on odd
  // cycles like the chop sound. Fired by the period COUNTER advancing
  // (ramCreakCycles), not by a frame landing on an exact tick — frames
  // skip ticks, and an equality check dropped most creaks.
  if (rolling && !window._maskDraw && window.playSound) {
    let ck = Math.floor((animTick + e.id * 7) / 90);
    if (ramCreakCycles.get(e.id) !== ck) {
      if (ramCreakCycles.has(e.id) && (GAME_SPEED < 4 || ck % 2 === 0)) playSound('ram_creak', e.x, e.y);
      ramCreakCycles.set(e.id, ck);
    }
  }

  // Drawn as the 3D ram is built (ramRig2D: pov3d's ramModel, projected at its true heading): kept by heading, thrust and
  // wheel turn — a stroke or a roll picks a kept frame.
  const dir = artTurn(e), logQ = Math.round(dLog * 2) / 2, half = Math.PI;
  const roll = rolling ? Math.round((((wheelSpin(e, RAM_DIM.WR * RAM_DIM.SCALE) % half) + half) % half) / half * 10) / 10 * half : 0.6;
  const key = [dir, logQ, roll.toFixed(3), tc].join('|');
  let parts = lruGet(ramCache, key);
  if (!parts) parts = lruSet(ramCache, key, ramRig2D(dir * Math.PI / 4, { log: logQ, roll }, tc), 400);
  X.save();
  if (rolling) X.translate(0, Math.sin(paceClock(e)*0.2 + e.id) * 0.5);   // (rolling: a gentle sway)
  if (e.facing === -1) X.scale(-1, 1);   // (it draws its own heading: undo drawUnit's mirror)
  paintParts(parts);
  X.restore();
}
// The battering ram's parts in 2D — pov3d's ramModel, the same measures (RAM_DIM, ×SCALE): a plank shed on six solid
// wheels, gabled, its roof's slopes thick slabs with the team's fascia along each eave, the log slung through the front
// gable. pose: log (its thrust, px along the ram: back on the windup, out on the blow — the shed kicks with it), roll (the
// wheels' turn). Painted far to near by what the heading shows: far wheels, the wall and gable it sees, the log, near
// wheels, the roof over all.
const ramCache = new Map(), ramWreckCache = new Map();
// A store of built poses (tens of KB each): the least recently used go one at a time — never all at once, a burst of rebuilding.
function lruGet(c, key){ const v = c.get(key); if (v) { c.delete(key); c.set(key, v); } return v; }
function lruSet(c, key, v, max){ while (c.size >= max) c.delete(c.keys().next().value); c.set(key, v); return v; }
// The ram's wreck (ramModel's, part for part on its hinges): age ms since it died; weathered: settled and grey. Its
// pieces lie apart, so they sort by depth (the living ram's order is fixed: its roof covers it).
function ramWreck2D(h, age, grey, tc){
  const k = projKit(h), D = RAM_DIM, K = D.SCALE, { L, WB, CB, RLOG, WR, WTH } = D, WE = D.WE, T = 0.9, Tr = 1, Lr = L + D.OV, wallH = D.CE - CB, rise = D.CR - CB;
  const cl = v => Math.max(0, Math.min(1, v)), fall = (a, d) => grey ? 1 : cl((age - a) / d) ** 2, bump = (a, d, amp) => !grey && age > a && age < a + d ? amp * Math.sin((age - a) / d * Math.PI) : 0;
  const G = (c, g) => grey ? g : c, WALL = G('#987848', '#877e6c'), ROOF = G('#b89868', '#9a917f'), BARK = G(TREE_BARK, '#877e6c'), END = G('#8a6a4a', '#9a917f'), DARK = G('#33261a', '#6f6858'), FACE = G('#5a4630', '#8a826f');
  const W = p => [p[0] * K, p[1] * K, p[2] * K];
  // Painted in a fixed order, as the living ram is (centre depths mis-sort slabs lying across one another): the far
  // wheels, the far wall and end, the log, the near wall and end, the near wheels, the roof's slopes over all.
  let seq = 0; const layer = fn => { const n = k.parts.length; fn(); for (let i = n; i < k.parts.length; i++) k.parts[i].d = seq + (i - n) * 1e-4; seq++; };
  const flat = (col, pts, outline = true) => layer(() => { const sp = pts.map(p => k.P(...W(p))); k.add(col, 0, () => { X.moveTo(...sp[0]); for (const v of sp.slice(1)) X.lineTo(...v); X.closePath(); }, 'cart', outline); });
  const near = k.faces([0, 0, 1]) >= 0 ? 1 : -1, nearEnd = k.faces([1, 0, 0]) >= 0 ? 1 : -1;
  const shedY = CB * (1 - fall(260, 280)) + bump(540, 220, 0.6), shed = p => [p[0], p[1] + shedY, p[2]];
  // a side wall, toppling outward about its bottom outer edge
  const tw = (Math.PI / 2) * fall(560, 420) - bump(980, 200, 0.07);
  const wall = s => layer(() => box2D(k, (x, y, z) => W(shed(addV([0, 0, s * WB], cartRot([x, y, z], 'x', s * tw)))), shadeHex(WALL, 0.9), WALL, -L, 0, s > 0 ? -T : 0, L, wallH, s > 0 ? 0 : T));
  // a gable end (the front's with the log's port), toppling out over its bottom edge
  const tg = (Math.PI / 2) * fall(620, 430) - bump(1050, 200, 0.07);
  const gable = sA => { const at = (y, z) => shed(addV([sA * L, 0, 0], cartRot([0, y, z], 'z', -sA * tg)));
    flat(shadeHex(WALL, 0.92), [at(0, -WB), at(0, WB), at(wallH, WB), at(rise, 0), at(wallH, -WB)]);
    if (sA > 0) flat(G('#2a1f14', '#5f5a4e'), [at(3.1, -2.95), at(3.1, 2.95), at(8.9, 2.95), at(8.9, -2.95)]); };
  // the log, dropped out of its slings (the front gable standing toward the view: only what is out of the port)
  const log = () => { const lf = fall(620, 430), y = (D.CE - CB) * (1 - lf) + RLOG * lf + bump(1050, 220, 0.8), x0 = nearEnd > 0 && tg < 0.6 ? L : 6, N = 14;
    const ring = x => Array.from({ length: N }, (_, i) => { const q = i / N * 2 * Math.PI; return W(shed([x, y + RLOG * Math.sin(q), RLOG * Math.cos(q)])); });
    layer(() => { const hull = loadHull(ring(x0).concat(ring(18)).map(p => k.P(...p))); k.add(BARK, 0, () => { X.moveTo(...hull[0]); for (const v of hull.slice(1)) X.lineTo(...v); X.closePath(); }, 'cart');
      const sp = ring(nearEnd > 0 ? 18 : 6).map(p => k.P(...p)); if (nearEnd > 0 || tg > 0.6) k.add(END, 0, () => { X.moveTo(...sp[0]); for (const v of sp.slice(1)) X.lineTo(...v); X.closePath(); }, 'cart'); }); };
  // a wheel: tips over its outer rim and lies flat, one after another
  const wheel = (i, s) => { const x = [-8, 0, 8][i], kk = i * 2 + (s > 0 ? 1 : 0), a = (Math.PI / 2) * fall(300 + kk * 55, 380) - bump(680 + kk * 55, 180, 0.08), N = 16;
    const at = (q, z) => W(addV([x, 0, s * (WB + 0.1 + WTH)], cartRot([WR * Math.cos(q), CB + WR * Math.sin(q), z], 'x', s * a)));
    const ring = z => Array.from({ length: N }, (_, j) => at(j / N * 2 * Math.PI, z)), r0 = ring(-s * WTH), r1 = ring(0);
    layer(() => { const hull = loadHull(r0.concat(r1).map(p => k.P(...p))); k.add(DARK, 0, () => { X.moveTo(...hull[0]); for (const v of hull.slice(1)) X.lineTo(...v); X.closePath(); }, 'cart');
      if (k.faces(cartRot([0, 0, s], 'x', s * a)) > 0.02) { const sp = r1.map(p => k.P(...p)); k.add(FACE, 0, () => { X.moveTo(...sp[0]); for (const v of sp.slice(1)) X.lineTo(...v); X.closePath(); }, 'cart'); } }); };
  // a roof slope: a rigid slab whose ridge drops onto the log while its eave swings out onto the fallen wall
  const w0 = Math.hypot(WE, rise - wallH), phi0 = Math.atan2(rise - wallH, WE), rf = fall(600, 520), low = 2 * RLOG + Tr * 0.3;
  const ridgeY = rise + (low - rise) * rf + bump(1120, 220, 0.9), phi = phi0 + (Math.asin(Math.min(1, (low - T) / w0)) - phi0) * rf;
  const slope = s => { const dir = [0, Math.sin(phi), -s * Math.cos(phi)], n = [0, Math.cos(phi), s * Math.sin(phi)], E = [0, ridgeY - dir[1] * w0, s * 0.3 * rf - dir[2] * w0];
    const ms = (x, y, z) => W(shed([x, E[1] + dir[1] * z + n[1] * y, E[2] + dir[2] * z + n[2] * y]));   // (x along the ram, z up the slope, y through the slab)
    layer(() => box2D(k, ms, shadeHex(ROOF, 0.8), ROOF, -Lr, 0, 0, Lr, Tr, w0 + 0.8));
    // (its planks' seams, as the living roof's — seen only from above it)
    if (k.faces(n) > 0.02) for (const f of [0.38, 0.62, 0.86]) layer(() => { const sp = [[-Lr + 0.3, w0 * f - 0.12], [Lr - 0.3, w0 * f - 0.12], [Lr - 0.3, w0 * f + 0.12], [-Lr + 0.3, w0 * f + 0.12]].map(([x, z]) => k.P(...ms(x, Tr, z)));
      k.add(shadeHex(ROOF, 0.74), 0, () => { X.moveTo(...sp[0]); for (const v of sp.slice(1)) X.lineTo(...v); X.closePath(); }, 'cart', false); });
    if (!grey) layer(() => box2D(k, ms, tc, tc, -Lr - 0.1, Tr, 0, Lr + 0.1, Tr + 0.25, 1.3)); };
  const axles = nearEnd > 0 ? [0, 1, 2] : [2, 1, 0], logFirst = nearEnd < 0 && tg < 0.6;   // (its tip beyond the far, standing gable: behind it)
  for (const i of axles) wheel(i, -near);
  wall(-near); if (logFirst) log(); gable(-nearEnd); if (!logFirst && nearEnd < 0) log();
  wall(near); gable(nearEnd); if (nearEnd > 0) log();
  for (const i of axles) wheel(i, near);
  slope(-near); slope(near);
  return k.parts;
}
function ramRig2D(h, pose, tc){ return artRamRig2D(h, pose, tc);
}

// ---- The trade cart: pov3d's cartModel projected at its heading (projKit) ----
// An open team-walled bed on two spoked wheels, the grain sack while loaded, an ox yoked ahead on shafts — rigid parts
// on their own hinges, so the living cart and its wreck are the same pieces. pose: roll (wheel turn, rad), step (the
// ox's walk phase, or null standing), load (the sack shows), tail (swish), wreck { age, weathered }: the wheels tip off
// outward, the bed drops and its walls fall open, the sack slumps out; the ox, a beat later, goes down on its side
// (its bones at the skeleton stage). Weathered: grey. Art px (x forward, up, z across); the rig recentred on the anchor.
const CART_STRIDE = 0.2825;                                                            // tiles per ox stride: 1/6 of a wheel turn (pov3d's MIL_STRIDE.cart)
const CART_RECENTER = 13.5 * 1.32;                                                    // half the rig's span, bed's rear to the ox's muzzle
const cartRot = (p, ax, a) => { const c = Math.cos(a), s = Math.sin(a), [x, y, z] = p;   // three's rotation about one axis
  return ax === 'x' ? [x, y * c - z * s, y * s + z * c] : ax === 'y' ? [x * c + z * s, y, -x * s + z * c] : [x * c - y * s, x * s + y * c, z]; };
const addV = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const shadeHex = (hex, f) => { const n = parseInt(hex.slice(1), 16); return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v * f).toString(16).padStart(2, '0')).join(''); };
// a box [x0,x1]×[y0,y1]×[z0,z1] through m: one outlined hull, its visible faces filled on it (the top lit, the sides by
// which way they turn: top > left > right), sorted as one piece by its centre
function box2D(k, m, col, top, x0, y0, z0, x1, y1, z1, bias = 0){
  const C = [0, 1].flatMap(i => [0, 1].flatMap(j => [0, 1].map(l => m(i ? x1 : x0, j ? y1 : y0, l ? z1 : z0)))), S = C.map(q => k.P(...q));
  const ctr = C.reduce((a, q) => addV(a, q), [0, 0, 0]).map(v => v / 8), d = k.depth(ctr[0], ctr[2]) + bias;
  const hull = loadHull(S); k.add(col, d, () => { X.moveTo(...hull[0]); for (const q of hull.slice(1)) X.lineTo(...q); X.closePath(); }, 'cart');
  // faces: [corner indices], its outward normal from the box's own axes (i: x, j: y, l: z — index = i*4 + j*2 + l)
  const F = [[[0, 1, 3, 2], -4], [[4, 5, 7, 6], 4], [[0, 1, 5, 4], -2], [[2, 3, 7, 6], 2], [[0, 2, 6, 4], -1], [[1, 3, 7, 5], 1]];
  F.forEach(([ix, nn], f) => { const a = Math.abs(nn), sgn = Math.sign(nn), b = a === 4 ? 0 : a === 2 ? 2 : 1;   // the axis index pair
    const e0 = C[a === 4 ? 4 : a === 2 ? 2 : 1], n = [0, 1, 2].map(i => (e0[i] - C[0][i]) * sgn);
    const v = k.faces(n); if (v <= 0.02) return; const isTop = a === 2 && sgn > 0, P2 = ix.map(i => S[i]);
    const sx = (P2[0][0] + P2[2][0]) / 2 - (S.reduce((t, q) => t + q[0], 0) / 8);   // (left of the centre: the lit side)
    k.add(isTop ? top : shadeHex(col, sx < 0 ? 0.9 : 0.78), d + 0.0001 * (f + 1), () => { X.moveTo(...P2[0]); for (const q of P2.slice(1)) X.lineTo(...q); X.closePath(); }, 'cart', false); });
  return d;
}
function cartRig2D(h, pose, tc){ return artCartRig2D(h, pose, tc);
}
// ---- The trebuchet: one shape for both views (pov3d's trebModel builds it, trebRig2D projects it) ----
// Square-cut timber, joined as a carpenter would (art px: x forward — where it throws — y up, z across): two rails and
// the cross-beams set flush between them, on four wheels on stub axles; on each rail an A-frame — two legs cut level at
// both ends, standing on the rail and stopping under a head block that carries the axle, a brace across their inner
// faces; the arm on the axle, swinging between the frames — the long end slings the stone, the short end carries a pin,
// and on it, hung by straps, the counterweight (the team's colour), clear of the arm, the frames and the base at every
// angle. Nothing stretches: packing only lowers the arm to lie level (pose.s 0) from its rest, down behind (s 1).
// pose: s; arm (rad from forward, up positive), cw and sling (the weight's and the sling's swing, rad from hanging
// down), stone (in the sling), rock (the frame tipping on its rear wheels, rad), shift (rolled, art px), roll (the
// wheels' turn), wreck (charred, the arm down). Returns [{ prism (8 corners, index x·4 + y·2 + z) | rod | wheel | ball }].
const TREB_ROLL = 4.5;   // the wheels' turn (rad) per tile rolled
// The trebuchet's size: its art px (trebParts) ×TREB_K in both views — the machine, its shadow, its throw and its stone
// (its walking body: pathfinding.js WALK_BODY, written out for the sim — keep them in step).
const TREB_K = 1.9;
const TREB_ARM = [26, 8], TREB_REST = 230 * Math.PI / 180, TREB_AXLE = 28, TREB_HANG = [5.5, 7], TREB_SLING = 6, TREB_STONE = 3;   // (the stone's radius: in the sling, in flight)
function trebParts(tc, pose){
  const W = pose.wreck, s = W ? 1 : Math.max(0, Math.min(1, pose.s || 0)), out = [];
  let G = 'base'; const put = q => { q.g = G; out.push(q); };   // (each part's group: a wreck moves them apart)
  // a wreck: charred, then weathered grey (its bones stage)
  const C = c => !W ? c : W.weathered ? blendHex(c, '#8f877a', 0.8) : shadeHex(c, 0.72), wood = C('#8a6a44'), woodT = C('#a5835a'), dark = C('#6e5138'), darkT = C('#86643f'), iron = C('#a8adb3');   // (iron: the steel the game's blades wear, with its sheen)
  const prism = (col, top, P) => put({ prism: P, col, top });
  const box = (col, top, x0, y0, z0, x1, y1, z1) => prism(col, top, [0, 1, 2, 3, 4, 5, 6, 7].map(n => [n >> 2 ? x1 : x0, (n >> 1) & 1 ? y1 : y0, n & 1 ? z1 : z0]));
  // a leg: from its foot to its top, cut level at both (a horizontal section wx across, wz deep)
  const post = (col, top, f, t, wx, wz) => prism(col, top, [0, 1, 2, 3, 4, 5, 6, 7].map(n => { const i = n >> 2, j = (n >> 1) & 1, l = n & 1, q = j ? t : f;
    return [q[0] + (i ? wx : -wx) / 2, q[1], q[2] + (l ? wz : -wz) / 2]; }));
  // a timber a → b in its z plane, square to its length (dy across it in that plane, dz deep)
  const beam = (col, top, a, b, dy, dz = dy) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    prism(col, top, [0, 1, 2, 3, 4, 5, 6, 7].map(n => { const i = n >> 2, j = (n >> 1) & 1, l = n & 1, q = i ? b : a, o = (j ? dy : -dy) / 2;
      return [q[0] - uy * o, q[1] + ux * o, q[2] + (l ? dz : -dz) / 2]; })); };
  for (const z of [4.5, -6.5]) box(wood, woodT, -16, 4, z, 16, 7, z + 2);                             // the rails
  for (const x of [-16, -1.5, 13]) box(dark, darkT, x, 4.5, -4.5, x + 3, 6.5, 4.5);                    // cross-beams, flush between them
  for (const x of [-10, 10]) for (const z of [-7.9, 7.9]) { G = 'wheel' + (x > 0 ? 1 : 0) + (z > 0 ? 1 : 0); put({ wheel: [x, 3.2, z], r: 3.2, w: 1.4, roll: (pose.roll || 0) + (pose.shift || 0) / 3.2 });
    put({ rod: [[x, 3.2, Math.sign(z) * 6.5], [x, 3.2, Math.sign(z) * 7.2]], r: 0.75, col: iron }); }   // (the stub axle: the rail to the wheel)
  const H = TREB_AXLE, legX = y => 9 - (9 - 1.4) * (y - 7) / (H - 2 - 7);                              // a leg's middle at height y
  for (const z of [-5.5, 5.5]) { G = z < 0 ? 'frame0' : 'frame1';                                     // the A-frames, on the rails
    for (const sx of [-1, 1]) post(wood, woodT, [sx * 9, 7, z], [sx * 1.4, H - 2, z], 1.8, 1.8), out[out.length - 1].edge = true;
    box(dark, darkT, -2.6, H - 2, z - 1.1, 2.6, H + 1.8, z + 1.1);                                     // its head block, the axle through it
    const zi = z - Math.sign(z) * 1.4, bx = legX(15.7) + 0.9;                                          // the brace, against the legs' inner faces
    box(dark, darkT, -bx, 15, zi - 0.5, bx, 16.4, zi + 0.5); }
  G = 'axle';
  // the axle — only where it shows: from the arm's faces to the head blocks, and out of their far side (drawn through the
  // wood, a length of it could sort over the block it's inside)
  for (const z of [-1, 1]) { put({ rod: [[0, H, z], [0, H, z * 4.4]], r: 1.1, col: iron }); put({ rod: [[0, H, z * 6.6], [0, H, z * 7]], r: 1.1, col: iron }); }
  for (const z of [-7.1, 7.1]) put({ ball: [0, H, z], r: 1.6, rz: 0.4, col: iron });               // its end caps, outside the head blocks
  // packing, from s (not shooting): trebPack's arm angle and where the counterweight is
  const pk = pose.arm == null && !W ? trebPack(s) : null;
  const phi = W ? TREB_REST : pk ? pk.arm : pose.arm;
  G = 'arm';
  const c = Math.cos(phi), sn = Math.sin(phi), at = r => [r * c, H + r * sn, 0], tip = at(TREB_ARM[0]), tail = at(-TREB_ARM[1]);
  beam(wood, woodT, at(-TREB_ARM[1] - 1.2), tip, 2); out[out.length - 1].edge = true;                                                   // the arm, a little past its pin
  for (const z of [-1, 1]) put({ rod: [[tail[0], tail[1], z], [tail[0], tail[1], z * 2.9]], r: 0.75, col: iron });   // the pin, either side of the arm
  const rope = C('#c8b48a');
  // the counterweight: hung plumb (swinging: pose.cw) on its straps, or — packed — off its pin, riding on the base, or
  // being hauled up to it
  let top; G = 'straps';
  if (pk && pk.cw) top = [pk.cw[0], pk.cw[1]];
  else { const ps = pose.cw || 0; top = [tail[0] + Math.sin(ps) * TREB_HANG[0], tail[1] - Math.cos(ps) * TREB_HANG[0]]; }
  const dirC = pk && pk.cw ? [0, -1] : [Math.sin(pose.cw || 0), -Math.cos(pose.cw || 0)], bot = [top[0] + dirC[0] * TREB_HANG[1], top[1] + dirC[1] * TREB_HANG[1]];
  if (!pk || pk.hooked) for (const z of [-2.4, 2.4]) put({ rod: [[tail[0], tail[1], z], [top[0], top[1], z]], r: pk && pk.hauling ? 0.35 : 0.55, col: pk && pk.hauling ? rope : iron, strap: true });   // its straps (hauled up: the ropes)
  G = 'cw'; beam(C(tc), C(shadeHex(tc, 1.15)), [top[0], top[1], 0], [bot[0], bot[1], 0], 6.2, 6.2); out[out.length - 1].edge = true;   // the weight
  G = 'arm';
  // the sling: coiled at the tip while it travels; else a rope from the tip to the pouch, the stone in it — resting on
  // the ground behind, or whirled round
  if (pk && pk.coiled) { put({ rod: [tip, [tip[0], tip[1] - 1.6, 0]], r: 0.35, col: rope }); put({ ball: [tip[0], tip[1] - 2.2, 0], r: 1, col: rope }); }
  else { const sg = pose.sling || 0, st = [tip[0] + Math.sin(sg) * TREB_SLING, Math.max(TREB_STONE, tip[1] - Math.cos(sg) * TREB_SLING), 0];
    put({ rod: [tip, st], r: 0.35, col: rope });
    if (!W && (pk ? pk.stone : pose.stone)) put({ ball: st, r: TREB_STONE, col: '#8f8a80' }); }
  if (pk && pk.lash) { const lx = 14.5, ly = H + (lx / Math.max(1e-6, c)) * sn; put({ rod: [[lx, ly - 1, 0], [lx, 6.5, 0]], r: 0.4, col: rope }); }   // lashed to the front cross-beam
  // the frame rocks on its rear wheels' contact and rolls (shift): everything with it
  const rk = pose.rock || 0, sh = pose.shift || 0;
  if (rk || sh) { const cr = Math.cos(rk), sr = Math.sin(rk), T = p => { const x = p[0] + 10, y = p[1]; return [x * cr - y * sr - 10 + sh, x * sr + y * cr, p[2]]; };
    for (const q of out) { if (q.prism) q.prism = q.prism.map(T); if (q.rod) q.rod = q.rod.map(T); if (q.ball) q.ball = T(q.ball); if (q.wheel) q.wheel = T(q.wheel); } }
  if (W) trebWreck(out, W.age, W.weathered);
  return out;
}
const blendHex = (a, b, t) =>   // (a → b by t; render-terrain's mixHex is the even mix)
   { const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16);
  return '#' + [16, 8, 0].map(k => Math.round(((A >> k) & 255) * (1 - t) + ((B >> k) & 255) * t).toString(16).padStart(2, '0')).join(''); };
// The trebuchet destroyed (age ms; both views' corpse): the hit jolts it; a front wheel breaks off and tips flat, its
// corner of the base sinking onto it; the counterweight's straps snap and it drops through the open frame to the ground,
// thuds and rocks; the A-frames, the axle no longer bound, topple outward off their rails one after the other and slam
// down; the arm, nothing left to hold it, crashes down across the base, its end on the ground. Rigid parts on their own
// pivots, gravity's easing (TREB_DIE: when each lands — the 2D's chips and dust). Weathered: settled, grey.
const TREB_DIE = { wheel: 380, cw: 530, frame0: 1000, frame1: 1140, arm: 1140 };
function trebWreck(out, age, weathered){
  const cl = v => Math.max(0, Math.min(1, v)), fall = (a, d) => weathered ? 1 : cl((age - a) / d) ** 2;
  const bump = (a, d, amp) => !weathered && age > a && age < a + d ? amp * Math.sin((age - a) / d * Math.PI) : 0;
  const rotX = (p, cy, cz, t) => { const dy = p[1] - cy, dz = p[2] - cz, c = Math.cos(t), s = Math.sin(t); return [p[0], cy + dy * c - dz * s, cz + dy * s + dz * c]; };
  const rotZ = (p, cx, cy, t) => { const dx = p[0] - cx, dy = p[1] - cy, c = Math.cos(t), s = Math.sin(t); return [cx + dx * c - dy * s, cy + dx * s + dy * c, p[2]]; };
  const jolt = weathered || age > 400 ? 0 : 0.9 * Math.exp(-age / 110) * Math.sin(age / 22);   // (the blow)
  const fb = fall(180, 200) - bump(TREB_DIE.wheel, 160, 0.15);                                // the base: its front −z corner down on its lost wheel
  const base = p => rotX(rotZ(p, -10, 0, -0.15 * fb), 0, 7.9, -0.11 * fb).map((v, i) => i ? v : v + jolt);
  const tw = (Math.PI / 2) * fall(120, 260) - bump(TREB_DIE.wheel, 160, 0.08);               // the broken wheel tips out flat
  const frame = (g, a, sgn) => { const t = sgn * ((Math.PI / 2 + 0.31) * fall(a, 380) - bump(TREB_DIE[g], 160, 0.07)); return p => base(rotX(p, 7, sgn * 6.4, t)); };
  const fa = fall(640, 500) - bump(TREB_DIE.arm, 170, 0.05), da = -32 * Math.PI / 180 * fa, py = TREB_AXLE - 20.5 * fa;   // the arm: its pivot down onto the base
  const arm = p => base(rotZ([p[0], p[1] - TREB_AXLE + py, p[2]], 0, py, da));
  const fc = fall(300, 230), cwT = p => { const q = [p[0], p[1] - 21.6 * fc + bump(TREB_DIE.cw, 150, 1.2), p[2]]; return rotZ(q, q[0] + 3, 0, 0.18 * fall(TREB_DIE.cw, 220)); };
  const T = { base, wheel01: base, wheel00: base, wheel11: base, frame0: frame('frame0', 620, -1), frame1: frame('frame1', 760, 1), arm, axle: p => base([p[0], p[1] - TREB_AXLE + py, p[2]]), cw: cwT,
    wheel10: p => { const q = rotX(p, 0, -8.6, -tw); return [q[0] + jolt, q[1], q[2] - 1.5 * fall(120, 260)]; } };
  for (let i = out.length - 1; i >= 0; i--) { const q = out[i];
    if (q.g === 'straps' && (weathered || age > 300)) { out.splice(i, 1); continue; }   // (snapped)
    const f = T[q.g] || base;
    if (q.prism) q.prism = q.prism.map(f); if (q.rod) q.rod = q.rod.map(f); if (q.ball) q.ball = f(q.ball);
    if (q.wheel) { q.tilt = q.g === 'wheel10' ? -tw : 0; q.wheel = f(q.wheel); } }
}
// Packing and setting up, as s goes 0 → 1 (the sim's set-up clock; packing plays it backward). Travelling (s 0): the
// counterweight off its pin, riding on the base between the rails; the arm swung forward and lashed down to the front
// cross-beam, the sling coiled at its tip. Then: the lashing off; the arm swung up over the top and round to its rest
// behind (the only way round with nothing hung on it: down, the arm's end would strike the base); the weight hauled up
// on ropes — forward first, then up, clear of the axle — and hooked on; the stone set in the sling. Nothing stretches.
const TREB_PACK = Math.atan2(8.1 - TREB_AXLE, 16.7);   // the arm's angle lashed down: its end just past the front beam
function trebPack(s){
  const ease = v => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); }, full = TREB_REST + 2 * Math.PI;   // (forward, over the top, round to rest)
  const lift = 4 * Math.PI / 180, a0 = TREB_PACK + 2 * Math.PI;
  const arm = s < 0.15 ? a0 + lift * ease(s / 0.15) : s < 0.6 ? a0 + lift + (full - a0 - lift) * ease((s - 0.15) / 0.45) : TREB_REST;
  const rest = [0, 13.5], c = Math.cos(TREB_REST), sn = Math.sin(TREB_REST), hung = [-TREB_ARM[1] * c, TREB_AXLE - TREB_ARM[1] * sn - TREB_HANG[0]];
  let cw = rest, hooked = false, hauling = false;
  if (s >= 0.6) { const u = (s - 0.6) / 0.3, ux = 1 - (1 - Math.min(1, u)) ** 3, uy = Math.min(1, u) ** 2;   // (forward first, then up)
    cw = [rest[0] + (hung[0] - rest[0]) * ux, rest[1] + (hung[1] - rest[1]) * uy]; hooked = true; hauling = u < 1; }
  return { arm, cw: s >= 0.9 ? null : cw, hooked, hauling, lash: s < 0.12, coiled: s < 0.6, stone: s >= 0.95 };
}
// The throw, worked out once as physics (viewer-only: the sim only times it — TREB_THROW from the drop to the release):
// the counterweight drives the arm over the top (φ'' = k·cos φ, damped), the weight swings on its pin and the sling on
// the tip as pendulums from their moving pivots, the stone dragging on the ground till it lifts; it lets go as the
// stone flies forward and up. Then the arm, lightened, rocks about upright and settles; the crew winch it back down,
// the weight swaying as it rises; a stone is loaded. The frame rocks on its wheels as the weight drops. Sampled over a
// reload (p 0..1), time-warped so the release lands exactly at TREB_THROW.
let _trebMotion = null;
function trebMotion(){
  if (_trebMotion) return _trebMotion;
  const rofS = UNITS.trebuchet.rof / TPS, relS = TREB_THROW / TPS, dt = 1 / 600, G = 420, K = 24, H = TREB_AXLE, Lc = TREB_HANG[0] + TREB_HANG[1] / 2;
  let phi = TREB_REST, w = 0, ps = 0, pw = 0, sg = 0, sw = 0, released = false, tRel = 0;
  const pos = (ph, r) => [r * Math.cos(ph), H + r * Math.sin(ph)];
  const raw = [];   // [t, phi, ps, sg, released]
  let prevTail = pos(phi, -TREB_ARM[1]), prevTip = pos(phi, TREB_ARM[0]), vTail = [0, 0], vTip = [0, 0], sx = null, svPrev = null;
  for (let t = 0; t <= rofS + 1e-9; t += dt) {
    // the arm: driven by the weight till the throw is spent, then damped hard (no stone, the weight's swing fighting it)
    if (t < 4.2) { const damp = released ? 3.2 : 0.4; w += (K * Math.cos(phi) - damp * w) * dt; phi += w * dt; }
    else { const a0 = raw.length ? raw[Math.round(4.2 / dt)] : null, f = Math.min(1, (t - 4.2) / (rofS * 0.9 - 4.2)), u = f * f * (3 - 2 * f);   // the winch: back down to rest
      phi = (a0 ? a0[1] : Math.PI / 2) + (TREB_REST - (a0 ? a0[1] : Math.PI / 2)) * u; }
    const tail = pos(phi, -TREB_ARM[1]), tip = pos(phi, TREB_ARM[0]);
    const nvTail = [(tail[0] - prevTail[0]) / dt, (tail[1] - prevTail[1]) / dt], nvTip = [(tip[0] - prevTip[0]) / dt, (tip[1] - prevTip[1]) / dt];
    const aT = [(nvTail[0] - vTail[0]) / dt, (nvTail[1] - vTail[1]) / dt], aS = [(nvTip[0] - vTip[0]) / dt, (nvTip[1] - vTip[1]) / dt];
    prevTail = tail; prevTip = tip; vTail = nvTail; vTip = nvTip;
    // the weight on its pin, and the sling on the tip: pendulums from accelerating pivots (pivot acceleration clamped: a
    // first step's finite difference is no shove)
    const cl = v => Math.max(-3000, Math.min(3000, v));
    pw += (-((G + cl(aT[1])) * Math.sin(ps) + cl(aT[0]) * Math.cos(ps)) / Lc - 2.2 * pw) * dt; ps += pw * dt;
    if (!released) {
      sw += (-((G + cl(aS[1])) * Math.sin(sg) + cl(aS[0]) * Math.cos(sg)) / TREB_SLING - 0.3 * sw) * dt; sg += sw * dt;
      const stY = tip[1] - Math.cos(sg) * TREB_SLING;
      if (stY < TREB_STONE) { const cc = Math.max(-1, Math.min(1, (tip[1] - TREB_STONE) / TREB_SLING)); sg = Math.sign(sg || -1) * Math.acos(cc); sw *= 0.5; }   // on the ground: dragged
      const stone = [tip[0] + Math.sin(sg) * TREB_SLING, tip[1] - Math.cos(sg) * TREB_SLING];
      if (sx) { const v = [(stone[0] - sx[0]) / dt, (stone[1] - sx[1]) / dt];
        if (t > 0.15 && v[0] > 0 && v[1] > 0 && Math.atan2(v[1], v[0]) < 0.75) { released = true; tRel = t; } }   // flying forward, ~40° up: let go
      sx = stone;
    } else { sw += (-(G + cl(aS[1])) * Math.sin(sg) / TREB_SLING - cl(aS[0]) * Math.cos(sg) / TREB_SLING - 5 * sw) * dt; sg += sw * dt; }   // the empty sling flaps, then hangs
    raw.push([t, phi, ps, sg, released]);
  }
  if (!tRel) tRel = relS;
  // time-warp: the throw [0, tRel] onto [0, relS]; the rest [tRel, rofS] onto [relS, rofS]
  const N = 600, out = [];
  for (let i = 0; i <= N; i++) { const T = i / N * rofS, src = T <= relS ? T / relS * tRel : tRel + (T - relS) / (rofS - relS) * (rofS - tRel);
    const r = raw[Math.min(raw.length - 1, Math.round(src / dt))], since = src - 0.05;   // (the frame starts to rock as the weight drops)
    const rock = since > 0 ? -0.035 * Math.exp(-since * 2.2) * Math.sin(since * 9) : 0, shift = since > 0 ? -1.6 * Math.exp(-since * 1.6) * Math.sin(since * 4.5) : 0;
    out.push({ arm: r[1], cw: r[2], sling: r[3], stone: !r[4] && T < relS + 1e-6 || T > rofS * 0.93, rock, shift }); }
  return _trebMotion = out;
}
// Its pose now (both views; viewer-only, from the sim's set-up clock, reload and target): packed and rolling; setting up
// or packing; set up and ready, the stone on the ground behind; a throw and its reload (trebShot).
// The set-up's stages (trebPack): within one the same parts only move — the arm turns on its axle, the counterweight
// slides, its straps follow — and a part comes, goes or changes only from one to the next (the lashing off, the sling
// uncoiled, the weight hooked and hauled, hung, the stone loaded). The 3D keeps a model a stage and moves its parts.
const TREB_STAGES = [0, 0.12, 0.6, 0.9, 0.95];
const trebStage = s => TREB_STAGES[TREB_STAGES.reduce((k, a, i) => s >= a ? i : k, 0)];
// The set-up as drawn: between the sim's steps it's carried on the way it's going — setting up or packing — by the time
// since the last (viewer-only; a tick's worth at most)
const _trebSetup = new WeakMap();
function trebSetupDrawn(e){
  const v = e.setup || 0, now = artNow(); let S = _trebSetup.get(e);
  if (!S) _trebSetup.set(e, S = { v, dir: 0, at: now });
  if (v !== S.v) { S.dir = Math.sign(v - S.v); S.v = v; S.at = now; }
  const step = 1000 / (TPS * ART_SPEED), f = Math.min(1, Math.max(0, now - S.at) / step);   // (a tick on the art's clock)
  return Math.max(0, Math.min(1, (v + S.dir * f) / TREB_SETUP));
}
function trebPose(e){
  const s = trebSetupDrawn(e), rof = UNITS.trebuchet.rof, cd = e.atkCooldown || 0;
  if (s < 1 || cd <= 0) return { s, stone: s >= 1 };
  const p = Math.round((1 - cd / rof) * 240) / 240;   // (240 frames a reload: both views cache by it)
  return { ...trebShot(p), p };
}
// a throw's pose at phase p of its reload (0: the weight drops; TREB_THROW / rof: the stone flies)
function trebShot(p){ const M = trebMotion(), q = M[Math.max(0, Math.min(M.length - 1, Math.round(p * (M.length - 1))))]; return { s: 1, ...q }; }
// Where the stone leaves the sling (art px: [forward, up], the machine's own frame): the flight starts there (projEnds)
let _trebRelease = null;
function trebRelease(){
  if (_trebRelease) return _trebRelease;
  const st = trebParts('#000000', { ...trebShot(TREB_THROW / UNITS.trebuchet.rof), stone: true }).find(q => q.ball && q.r === TREB_STONE);
  return _trebRelease = st ? [st.ball[0], st.ball[1]] : [0, 40];
}
// Painted by depth part by part, each from its centre: first by where across it stands (its z) — parts at different z
// never pass through each other (the frames, the arm and its weight between them, the wheels), so the nearer always
// paints over — then by its true depth toward the eye, its height included (a leg on a rail is nearer than the rail).
function trebRig2D(h, pose, tc){
  const k = projKit(h), K = TREB_K, m = (x, y, z) => [x * K, y * K, z * K], cuts = L => Math.max(1, Math.ceil(L / 4));
  const depth3 = p => k.depth(p[0] * K, p[2] * K) + p[1] * K / Math.SQRT2, across = z => k.depth(0, z * K) * 1000;
  const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), avg = P => P.reduce((a, v) => a.map((c, i) => c + v[i] / P.length), [0, 0, 0]);
  // a prism: its outline, then each face it shows — shaded by which way it really faces (up: the top; else lit turned to
  // the left, the light's side, shaded to the right)
  const prism = (Q, col, top, edge) => {
    const W3 = Q.map(c => m(...c)), S = W3.map(c => k.P(...c)), ctr = avg(W3), cq = avg(Q), d = across(cq[2]) + depth3(cq);
    const hull = loadHull(S); k.add(col, d, () => { X.moveTo(...hull[0]); for (const p2 of hull.slice(1)) X.lineTo(...p2); X.closePath(); }, 'treb');
    const o0 = k.P(0, 0, 0)[0];
    [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].forEach((ix, f) => {
      const F = ix.map(i => W3[i]), fc = avg(F), e1 = F[1].map((v, i) => v - F[0][i]), e2 = F[3].map((v, i) => v - F[0][i]);
      let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (n.reduce((t, v, i) => t + v * (fc[i] - ctr[i]), 0) < 0) n = n.map(v => -v);
      if (k.faces(n) <= 0.02) return;
      const shade = n[1] / Math.hypot(...n) > 0.6 ? top : shadeHex(col, k.P(...n)[0] - o0 < 0 ? 0.92 : 0.7), P2 = ix.map(i => S[i]);
      k.add(shade, d + 0.0001 * (f + 1), () => { X.moveTo(...P2[0]); for (const p2 of P2.slice(1)) X.lineTo(...p2); X.closePath(); }, 'treb', false); });
    if (edge) k.add('rgba(0,0,0,0)', d + 0.0009, () => { X.save(); X.beginPath(); X.moveTo(...hull[0]); for (const p2 of hull.slice(1)) X.lineTo(...p2); X.closePath(); X.strokeStyle = '#3a2616'; X.lineWidth = 0.8 / UNIT_SCALE; X.stroke(); X.restore(); X.beginPath(); }, 'treb', false);
  };
  for (const q of trebParts(tc, pose)) {
    if (q.prism) prism(q.prism, q.col, q.top, q.edge);
    else if (q.rod) { const [A, B] = q.rod, n = cuts(Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]));   // (a rod across the frames: a length in each)
      // cut square at its ends (a tube's round caps reached past them, into the wood it enters), and sorted a little before
      // what's round it: the block or the arm it goes into covers the joint
      for (let i = 0; i < n; i++) { const a = lerp(A, B, i / n), b = lerp(A, B, (i + 1) / n), c = avg([a, b]), sa = k.P(...m(...a)), sb = k.P(...m(...b));
        const L = Math.hypot(sb[0] - sa[0], sb[1] - sa[1]) || 1e-6, r = q.r * K, nx = -(sb[1] - sa[1]) / L * r, ny = (sb[0] - sa[0]) / L * r;
        k.add(q.col, across(c[2]) + depth3(c) - 0.5, () => { X.moveTo(sa[0] + nx, sa[1] + ny); X.lineTo(sb[0] + nx, sb[1] + ny); X.lineTo(sb[0] - nx, sb[1] - ny); X.lineTo(sa[0] - nx, sa[1] - ny); X.closePath(); }, 'treb');
        if (q.r > 0.5) { const g = nx * ART_L[0] + ny * ART_L[1] > 0 ? 1 : -1; artPoly(k, [sa, sb].map(v => [v[0] + nx * g, v[1] + ny * g]).concat([sb, sa].map(v => [v[0] + nx * g * 0.1, v[1] + ny * g * 0.1])), across(c[2]) + depth3(c) - 0.5, 'treb', ART_HIDE); } } }
    else if (q.ball) { const b = k.blob(q.col, m, ...q.ball, q.r, q.r, q.rz || q.r, 'treb'), bd = b.pt.d = across(q.ball[2]) + depth3(q.ball); artCrescent(k, b, bd + 0.0008, 'treb', 0.4, ART_HIDE); }
    else if (q.wheel) { // a solid wheel: its tread, the face toward us with two spokes turning, the hub
      // (tilt: tipped about its rolling direction — a wreck's broken wheel)
      const [cx, cy, cz] = q.wheel, w = q.w / 2, tl = q.tilt || 0, ct = Math.cos(tl), st = Math.sin(tl), side = k.faces([0, -st, ct]) > 0 ? 1 : -1, wd = across(cz) + depth3(q.wheel);
      const mt = (x, y, z) => { const dy = y - cy, dz = z - cz; return m(x, cy + dy * ct - dz * st, cz + dy * st + dz * ct); }, zf = cz + side * w;
      k.blob('#33261a', mt, cx, cy, cz, q.r, q.r, w, 'treb').pt.d = wd;
      { const f = k.blob('#7d6040', mt, cx, cy, zf, q.r - 0.7, q.r - 0.7, 0.05, 'treb', 0, false); f.pt.d = wd + 0.001; artCrescent(k, f, wd + 0.0025, 'treb', 0.5, ART_HIDE); }
      for (let i = 0; i < 2; i++) { const a = q.roll + i * Math.PI / 2, dx = Math.cos(a) * (q.r - 0.9), dy = Math.sin(a) * (q.r - 0.9);
        k.tube('#4a3826', [mt(cx - dx, cy - dy, zf), mt(cx + dx, cy + dy, zf)], 0.35 * K, 'treb').d = wd + 0.002; }
      k.blob('#a8adb3', mt, cx, cy, zf, 0.9, 0.9, 0.3, 'treb').pt.d = wd + 0.003; }
  }
  return k.parts;
}
const trebCache = new Map(), treb2DState = new Map();
function drawTrebuchetBody(e){
  let a = treb2DState.get(e.id); if (!a) treb2DState.set(e.id, a = { px: e.x, py: e.y, stride: 0 });
  if (!window._maskDraw) a.stride += Math.hypot(...walkedSince(a, e));
  const pose = trebPose(e), Q = (v, n) => Math.round(v * n) / n, spoke = Math.PI / 2;
  pose.roll = Q(((a.stride * TREB_ROLL % spoke) + spoke) % spoke / spoke, 6) * spoke;   // (the spokes repeat every quarter turn)
  const key = [artTurn(e), pose.p != null ? Math.round(pose.p * 240) : 's' + pose.s, pose.roll.toFixed(3), pose.stone ? 1 : 0, teamColor(e.team)].join('|'), dir = artTurn(e);   // (a throw by its phase: 240 frames a reload)
  // (setting up or packing: drawn from its pose each frame, ~0.15 ms — no frames kept; packed, set up and the throw: kept)
  const live = pose.p == null && pose.s > 0 && pose.s < 1;
  let parts = live ? null : lruGet(trebCache, key);
  if (!parts) { parts = trebRig2D(dir * Math.PI / 4, pose, teamColor(e.team)); if (!live) lruSet(trebCache, key, parts, 400); }
  X.save(); if (e.facing === -1) X.scale(-1, 1); paintParts(parts); X.restore();   // (it draws its own heading: undo drawUnit's mirror)
}
const cart2DState = new Map(), cartCache = new Map();
// ---- The Fishing Ship (both views: pov3d's boatModel builds the same hull from these) ----
// Its hull by cross-sections, stern to bow: [x, half-beam at the gunwale, gunwale height] — art px, x forward, y up from
// the water, z across. Only what floats above the water is made (the ground draws no depth: under it would show). The
// sides flare (BOAT_FLARE: the waterline's beam to the gunwale's).
const BOAT_HULL = [[-15, 4.6, 6.2], [-13, 6.2, 5], [-7, 7.4, 4.3], [0, 7.6, 4.1], [6, 6.9, 4.3], [11, 5.1, 5], [15, 2.6, 6.2], [17.5, 0.5, 7.4]];
const BOAT_FLARE = 0.72, BOAT_MAST = [-1, 30], BOAT_SAIL = { y0: 10, y1: 26, half: 8.5, belly: 2.6 };
// its fisherman: where he stands (on the floor, aft of the mast) and his size (a villager's, ×); the floor's height
const BOAT_FLOOR = 1.6, BOAT_FISHER = [-4, 1.6, 2.6], BOAT_FISHER_K = 0.95, BOAT_ROW_DX = 5.5;   // (abaft the mast, to starboard; its oars' station: forward of BOAT_OARLOCK's — the catch lies aft)
// A hull's spec (both views draw any ship from one): its sections, flare and floor, mast and sail, rowing stations
// ([dx, the oarlock's half-beam — 0: BOAT_OARLOCK's]) and its fittings (deco: stem/stern posts, rail shields).
// An open boat's inside (the Boat, the Ferry — both views): a light planked floor, its walls one wood a step darker —
// not the Barge's dark walls, which swallowed the floor's edge.
const BOAT_OPEN = { inside: '#8a6843', floor: '#a8845a', seam: '#5c3d22' };
const BOAT_SPEC = { open: BOAT_OPEN, planks: { deck: [-0.55, 0, 0.55], side: [] }, hull: BOAT_HULL, flare: BOAT_FLARE, floor: BOAT_FLOOR, mast: BOAT_MAST, sail: BOAT_SAIL, rows: [[BOAT_ROW_DX, 0]] };
// fishing: he stands at the side toward the school, the net's ring out on the water beyond it (boat frame, pre-BOAT_K)
const BOAT_HAULER = [0, 1.6, -2.6], BOAT_NET = [1, -17];   // (amidships, beside the mast: the catch behind him, aft)
// his hands at the gunwale as he hauls (boat frame): where the net's rope comes up to him, and the fish with it
const BOAT_HANDS = [0, 7.5, -6.5];
// A fish taken from the net as he hauls (both views): one a beat, every beat, while it fishes — the beat as long as the
// boat takes to catch one more of its heap's fish (boatBeat: its gather rate), so the heap keeps time with
// the catch. u 0..1 through BOAT_CATCH_U's beats: he reaches down over the side; takes it by the tail as it breaks the
// water; lifts it, hanging head down; turns his whole body round to the heap (the stern: BOAT_CATCH) with it swinging; and
// lays it on the heap — then turns back to the side. haulPose's hands keep the same beats.
const BOAT_CATCH_U = { reach: 0.25, grab: 0.3, lift: 0.45, swing: 0.7, land: 0.8 };
const BOAT_CATCH_TURN = 1.5;   // (his turn round to the heap, rad: + to his left — facing the net, the stern)
// a beat (s): the time to catch a heap's fish — the food it stands for, each at the fish gather cooldown (gatherCooldownFor)
const boatBeat = e => (UNITS.fishingship.carryMax / BOAT_CATCH.length) * gatherCooldownFor(e.team, 'fish', GATHER_TASKS.fish.cooldown) / TPS / (e.gatherX >= 0 && map[e.gatherY][e.gatherX].trap ? TRAP_RATE : 1);   // (a Fish Trap: slower)
// The heap as the throws build it (viewer-only, both views): a fish landing adds one while the boat has caught more
// than the heap shows (boatLoad, from its load) — at its own gather rate it always has; emptied at the Dock, the heap too.
const boatCatches = new Map();
function boatCatchState(e, t){
  const P = boatBeat(e), ph = t + (e.id || 0) * 0.53, n = Math.floor(ph / P), u = ph / P - n, real = boatLoad(e);
  let s = boatCatches.get(e.id); if (!s) boatCatches.set(e.id, s = { n, shown: real, landed: true });
  if (s.n !== n) { s.n = n; s.landed = false; }
  if (real < s.shown) s.shown = real;
  if (!s.landed && u >= BOAT_CATCH_U.land) { s.landed = true; if (real > s.shown) s.shown++; }
  s.u = u; return s;
}
const boatCatch = (e, t) => boatCatchState(e, t).u;   // (where this beat's fish is: boatCatchAt)
// the heap as shown: fishing, as the throws have built it; else the load
const boatHeap = (e, t, fishing) => fishing ? boatCatchState(e, t).shown : boatLoad(e);
// where that fish is (boat frame) and how it hangs: { p, wig (a wriggle, rad), hang (0 lying along the boat .. 1 head
// down from his fist), spin (rad), fade } — at the water's surface below his reach; lifted into his hands; from then in
// his hands (H: boatHauler's hands — haulPose's own, so it goes where they go and is held as they are), hanging below
// them; laid on the heap, gone as it lands (the heap shows it)
function boatCatchAt(u, H){ const [hx, , hz] = BOAT_HANDS, U = BOAT_CATCH_U, ease = v => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); };
  const W = [hx, 0.4, hz - 2], wig = 0.3 * Math.sin(u * 18), hung = [H[0], H[1] - 2.2, H[2]];   // (W: where it breaks the water; hung: its middle below the fists)
  if (u < U.grab) return { p: W, wig, hang: 1, spin: 0, fade: ease((u - U.reach + 0.05) / 0.08) };   // (breaking the water as his hands come down)
  if (u < U.lift) { const k = ease((u - U.grab) / (U.lift - U.grab)); return { p: W.map((v, i) => v + (hung[i] - v) * k), wig, hang: 1, spin: 0, fade: 1 }; }
  return { p: hung, wig: u < U.swing ? wig : 0, hang: 1, spin: 0, fade: u < U.land ? 1 : Math.max(0, 1 - (u - U.land) / 0.04) }; }
// his hands' middle in the boat's frame as he hauls (haulPose at beat t), him standing at L.at turned hp (map rad): the
// rig's frame (x his forward, y up negative, z his right) through his heading into the boat's (art px → boat units: k)
function boatHauler(L, t, hp, eye = false){ const P = haulPose(t, eye), k = BOAT_FISHER_K / BOAT_K, d = hp - L.h, c = Math.cos(d), sn = Math.sin(d);
  const x = (P.hands[0][0] + P.hands[1][0]) / 2, y = (P.hands[0][1] + P.hands[1][1]) / 2, z = (P.hands[0][2] + P.hands[1][2]) / 2;
  return [L.at[0] + (x * c - z * sn) * k, L.at[1] + (5 - y) * k, L.at[2] + (x * sn + z * c) * k]; }   // (a rig point's height: 5 − y — it stands on y = 5)
// the catch on its floor, aft — clear of where anyone stands — a fish a sixth of a load (pose.load: how many show): [x, z, heading]
const BOAT_CATCH = [[-11, 1.5, 0.4], [-8.5, -1.8, -0.3], [-11.5, -2.2, 2.6], [-6.5, 0.8, 2.9], [-9.5, 0.2, -1.2], [-6, -2.4, 0.9]], BOAT_FISH = { col: '#dfe7ea', back: '#8fa6b2', fin: '#6f8796' };
// A point of its sail (both views): column i (0..8 across), its head or its foot — bellied as full as the wind fills it
// (pose.sail), a ripple running across it on the wind (pose.flap: the phase, 8 steps — cached poses); slack, it flutters
// more; the foot more than the head (the TC canvas's wind, TC_CANVAS)
const BOAT_FLAP = 8;
function boatSailAt(i, foot, pose, S = BOAT_SPEC){
  const Sl = S.sail, mx = S.mast[0], u = 1 - (pose.furl || 0), fill = (pose.sail == null ? 1 : pose.sail) * u, b = Sl.belly * fill, f = 1 - (2 * i / 8 - 1) ** 2, z = -Sl.half + 2 * Sl.half * i / 8;
  const r = (fill >= 1 ? 0.22 : 0.5) * (foot ? 1 : 0.3) * Math.sin(2 * Math.PI * ((pose.flap || 0) + i / 8 * 0.75));
  // (furling: its foot gathered up to the yard, its head into the roll's middle — boatRig2D's roll, under the yard)
  const head = pose.furl > 0 ? Sl.y1 - 0.1 - 1.2 * pose.furl : Sl.y1;
  return foot ? [mx + 1 + b * 1.3 * f + r * u, head - (head - Sl.y0) * u, z * (0.92 + 0.08 * (1 - u))] : [mx + 1 + b * f + r, head, z];
}
// How far a boat's sail is rolled up (0 set .. 1 furled; viewer-only, both views): eased over BOAT_FURL_TICKS toward
// furled while it lies still, set again under way — in BOAT_FURL_STEPS steps (cached poses). A boat first seen: as it is.
const BOAT_FURL_TICKS = 36, BOAT_FURL_STEPS = 12, boatFurls = new Map();
function boatFurl(e){
  const want = boatUnderWay(e) ? 0 : 1, s = boatFurls.get(e.id);
  if (!s) { boatFurls.set(e.id, { k: want, at: animTick }); return want; }
  const dt = animTick - s.at; s.at = animTick;
  if (dt > 0) s.k = want > s.k ? Math.min(want, s.k + dt / BOAT_FURL_TICKS) : Math.max(want, s.k - dt / BOAT_FURL_TICKS);
  return Math.round(s.k * BOAT_FURL_STEPS) / BOAT_FURL_STEPS;
}
const boatFlap = t => Math.floor(((t * 0.6) % 1 + 1) % 1 * BOAT_FLAP) / BOAT_FLAP;   // (t: seconds, its own phase)
const boatLoad = e => e.carrying > 0 ? Math.max(1, Math.min(BOAT_CATCH.length, Math.ceil(e.carrying / (e.carryMax || 15) * BOAT_CATCH.length))) : 0;
const BOAT_COL = { hull: '#7a5534', strake: '#5c3d22', crease: '#3d2815', inside: '#5e4329', deck: '#a8845a', mast: '#6e5138', net: '#8f8a70' };
// pose: bob (px up), roll (rad, about its length), pitch (rad, bow up), sail (the belly's fill 0..1), net (a net out
// astern, 0..1). Returns the point mapping a hull-frame point through the pose.
const TILE_ART_PX = HALF_TW * Math.SQRT2 / UNIT_SCALE;   // (art px a tile: the rigs' frame — pov3d's ax)
const BOAT_K = 1.7;   // (the art's numbers, ×: a boat a villager stands in, AoE2's size)
const boatPose = pose => p => addV(cartRot(cartRot(p.map(v => v * BOAT_K), 'x', pose.roll || 0), 'z', pose.pitch || 0), [0, pose.bob || 0, 0]);
// Painted in layers, as the boat is built — never by depth alone (its big faces mis-sort): { base(): the hull's
// silhouette, then what shows through its open top (the inside of its planking, the floor) clipped
// to the gunwale's opening; rig: the mast, yard and sail as parts (sorted with its fisherman by depth — boatLook's
// caller); skin(): the hull's outer faces turned to the view, last — over the fisherman's legs and the mast's foot (he
// stands in the boat), outlined only on their own edges }.
function boatRig2D(h, pose, tc, S = BOAT_SPEC){
  const k = projKit(h), { tube, blob } = k, m = boatPose(pose), H = S.open && pose.part !== 'moving' ? S.fine || (S.fine = artCurve(S.hull, S === BOAT_SPEC ? 4 : 2)) : S.hull, F = S.floor, FLR = S.flare, n = H.length, TAU = Math.PI * 2;
  const G = H.map(([x, w, y]) => [m([x, y, -w]), m([x, y, w])]), Wl = H.map(([x, w]) => [m([x, 0, -w * FLR]), m([x, 0, w * FLR])]);
  const P = q => k.P(...q), all = G.flat().concat(Wl.flat()).map(P), sil = loadHull(all);
  const ring = (y, f) => H.map(([x, w, gy]) => P(m([x, y == null ? gy : y, -w * f]))).concat(H.slice().reverse().map(([x, w, gy]) => P(m([x, y == null ? gy : y, w * f]))));
  const open = ring(null, 0.86), rim = ring(null, 1), floor = ring(F, FLR * 0.86);
  const path = pts => { X.moveTo(...pts[0]); for (const q of pts.slice(1)) X.lineTo(...q); X.closePath(); };
  // the outer faces the view sees: each side's quads between neighbouring sections, the transom; a face's edge is
  // outlined where the next face along isn't seen (its contour)
  const quads = [];
  for (let sd = 0; sd < 2; sd++) for (let i = 0; i + 1 < n; i++) { const a = G[i][sd], b = G[i + 1][sd], c = Wl[i + 1][sd], d = Wl[i][sd];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; if ((nn[2] > 0) !== (sd === 1)) nn = nn.map(v => -v);
    quads.push({ sd, i, pts: [a, b, c, d].map(P), vis: k.faces(nn) > 0 }); }
  const tr = { pts: [G[0][0], G[0][1], Wl[0][1], Wl[0][0]].map(P), vis: k.faces([-1, 0, 0]) > 0 };
  const bw = { pts: [G[n - 1][0], G[n - 1][1], Wl[n - 1][1], Wl[n - 1][0]].map(P), vis: k.faces([1, 0, 0]) > 0 };
  const vis = (sd, i) => i >= 0 && i < n - 1 && quads[sd * (n - 1) + i].vis;
  const strake = (sd, i) => { const [xa, wa, ya] = H[i], [xb, wb, yb] = H[i + 1], z = sd ? 1 : -1;
    return [P(m([xa, ya - 1.2, z * wa * 0.98])), P(m([xb, yb - 1.2, z * wb * 0.98])), P(m([xb, yb - 2.4, z * wb * 0.93])), P(m([xa, ya - 2.4, z * wa * 0.93]))]; };
  const base = () => {
    if (window._maskDraw) { X.fillStyle = '#000'; X.beginPath(); path(sil); X.fill(); return; }
    X.fillStyle = BOAT_COL.hull; X.beginPath(); path(sil); X.fill(); X.stroke();
    X.fillStyle = BOAT_COL.deck; X.beginPath(); path(rim); X.fill();   // (the gunwale's top: it faces up — the light wood, pov3d's rim)
    X.save(); X.beginPath(); path(open); X.clip();
    X.fillStyle = S.open ? S.open.inside : BOAT_COL.inside; X.fill(); X.fillStyle = S.open ? S.open.floor : BOAT_COL.deck; X.beginPath(); path(floor); X.fill();
    X.save(); X.fillStyle = 'rgba(30,14,8,0.24)'; X.beginPath(); X.rect(-300, -300, 600, 600); X.translate(2.2, 2.4); path(open); X.fill('evenodd'); X.restore();
    // (a planked deck — S.planks: its seams fore and aft, each at its share of the deck's width)
    if (S.planks) { X.save(); X.strokeStyle = S.open ? S.open.seam : BOAT_COL.strake; X.globalAlpha = 0.8; X.lineWidth = 1.2 / UNIT_SCALE; X.beginPath();
      for (const f of S.planks.deck) H.forEach(([x, w], i) => { const q = P(m([x, F, w * FLR * 0.86 * f])); if (i) X.lineTo(...q); else X.moveTo(...q); });
      X.stroke(); X.restore(); }
    // the catch heaped on the floor: each fish the fishes' own outline (FISH_SHAPE) lying on its side — its blue-grey
    // back, a pale flank stripe, an eye — each a little higher than the last
    for (let i = 0; i < (pose.load || 0); i++) { const [fx, fz, fa] = BOAT_CATCH[i], Lf = FISH_LEN * TILE_ART_PX / BOAT_K, c = Math.cos(fa) * Lf, sn = Math.sin(fa) * Lf, y = F + 1 + i * 0.45;
      const at = (u, v) => P(m([fx + u * c - v * sn, y, fz + u * sn + v * c])), out = FISH_SHAPE.map(([u, v]) => at(u, v));
      X.fillStyle = BOAT_FISH.back; X.beginPath(); path(out); X.fill();
      X.fillStyle = BOAT_FISH.col; X.beginPath(); path([at(0.42, -0.02), at(0.3, -0.12), at(0.05, -0.15), at(-0.25, -0.08), at(-0.3, -0.02), at(0.05, -0.04)]); X.fill();
      const ey = at(0.36, 0.04); X.fillStyle = '#111'; X.beginPath(); X.arc(ey[0], ey[1], 0.7, 0, Math.PI * 2); X.fill(); }
    X.restore();
    // (the rim's inner edge: a crease in the wood, not a silhouette — thin and brown; black, it doubled the hull's own line beside it)
    X.save(); X.strokeStyle = BOAT_COL.crease; X.lineWidth = 1 / UNIT_SCALE; X.beginPath(); path(open); X.stroke(); X.restore(); };
  const skin = () => {
    if (window._maskDraw) return;
    X.fillStyle = BOAT_COL.hull; X.beginPath();
    for (const q of quads) if (q.vis) path(q.pts); if (tr.vis) path(tr.pts); if (bw.vis) path(bw.pts); X.fill();
    X.fillStyle = BOAT_COL.strake; X.beginPath(); for (const q of quads) if (q.vis) path(strake(q.sd, q.i)); X.fill();
    { const o0 = P([0, 0, 0])[0], mix = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], foot = ([a, b, c, d]) => path([mix(a, d, 0.66), mix(b, c, 0.66), c, d]);
      X.fillStyle = 'rgba(30,14,8,0.2)'; X.beginPath(); for (const q of quads) if (q.vis && P([0, 0, q.sd ? 1 : -1])[0] > o0) path(q.pts); if (tr.vis && P([-1, 0, 0])[0] > o0) path(tr.pts); if (bw.vis && P([1, 0, 0])[0] > o0) path(bw.pts); X.fill();
      X.fillStyle = 'rgba(30,14,8,0.22)'; X.beginPath(); for (const q of quads) if (q.vis) foot(q.pts); if (tr.vis) foot(tr.pts); if (bw.vis) foot(bw.pts); X.fill(); }
    // (planked sides — S.planks: a seam along each, by its height from the rail down to the water)
    if (S.planks) { X.save(); X.strokeStyle = BOAT_COL.strake; X.globalAlpha = 0.6; X.lineWidth = 0.9 / UNIT_SCALE; X.beginPath();
      for (const q of quads) if (q.vis) for (const y of S.planks.side) { const [a, b, c, d] = q.pts, ya = H[q.i][2], yb = H[q.i + 1][2]; if (y > ya - 2.8 || y > yb - 2.8) continue;
        const fa = 1 - y / ya, fb = 1 - y / yb; X.moveTo(a[0] + (d[0] - a[0]) * fa, a[1] + (d[1] - a[1]) * fa); X.lineTo(b[0] + (c[0] - b[0]) * fb, b[1] + (c[1] - b[1]) * fb); }
      X.stroke(); X.restore(); }
    // (the water below and a face's open ends: its silhouette, the bold line; the gunwale over the open top: a crease, the thin one)
    X.beginPath();
    for (const q of quads) { if (!q.vis) continue; const [a, b, c, d] = q.pts;
      X.moveTo(...d); X.lineTo(...c);
      if (!vis(q.sd, q.i - 1) && !(q.i === 0 && tr.vis)) { X.moveTo(...a); X.lineTo(...d); }
      if (!vis(q.sd, q.i + 1) && !(q.i === n - 2 && bw.vis)) { X.moveTo(...b); X.lineTo(...c); } }
    
    const ends = [[tr, 0], [bw, n - 2]].filter(([f]) => f.vis);
    for (const [f, i] of ends) { const [a, b, c, d] = f.pts; X.moveTo(...c); X.lineTo(...d); if (!vis(0, i)) { X.moveTo(...d); X.lineTo(...a); } if (!vis(1, i)) { X.moveTo(...b); X.lineTo(...c); } }
    X.stroke();
    X.lineWidth = 1.2 / UNIT_SCALE; X.beginPath();
    for (const [f, i] of ends) { const [a, b, c, d] = f.pts; X.moveTo(...a); X.lineTo(...b); if (S.open && S.deco) continue; if (vis(0, i)) { X.moveTo(...d); X.lineTo(...a); } if (vis(1, i)) { X.moveTo(...b); X.lineTo(...c); } }
    for (const q of quads) if (q.vis) { X.moveTo(...q.pts[0]); X.lineTo(...q.pts[1]); }
    if (tr.vis) { X.moveTo(...tr.pts[0]); X.lineTo(...tr.pts[1]); }
    X.stroke();
    if (S === BOAT_SPEC && k.faces([1, 0, 0]) > 0) { const [bx, , by] = H[n - 1], a = P(m([bx + 0.2, by + 0.7, 0])), b = P(m([bx + 0.2, 0, 0])); X.save(); X.lineCap = 'round';
      for (const [c, w] of [['#000', 4.6], [BOAT_COL.mast, 2.2]]) { X.strokeStyle = c; X.lineWidth = w / UNIT_SCALE; X.beginPath(); X.moveTo(...a); X.lineTo(...b); X.stroke(); } X.restore(); } };
  // its fittings (S.deco: posts, shields), each with the side it stands on (sd: −1 port .. 1 starboard, 0 an end), apart from the rig
  // (pose.part — drawBoatBody's split: 'hull' this far and no further, kept a heading; 'moving' the oars or the rig
  // alone, every frame. None: the whole boat, as the pose says — a wreck's)
  const deco = S.deco && pose.part !== 'moving' ? S.deco(tc).map(f => { f.make(k, m); return { sd: f.sd, end: f.end, parts: k.parts.splice(0, k.parts.length) }; }) : [];
  const stand = S.stand && pose.part !== 'moving' ? (S.stand(k, m), k.parts.splice(0, k.parts.length)) : [];
  if (stand.length && pose.part == null) deco.push({ sd: 0, end: -1, parts: stand });
  if (S.live && pose.part == null) for (const f of S.live(tc, pose)) { f.make(k, m); deco.push({ sd: f.sd, end: f.end, parts: k.parts.splice(0, k.parts.length) }); }   // (the whole boat, a wreck: its moving fitting with the rest)
  if (pose.part === 'hull') return { base, skin, deco, stand };
  // rowed (till the Dock's Sails): the oars (boatOars) at each station, each a shaft and its paddle — no mast
  // (a station nobody sits at — pose.rowers: how many aboard, one to a station stern first — leaves its oars hanging)
  if (pose.oars) { const oars = S.rows.flatMap(([dx, wz], j) => boatOars(j < pose.rowers ? pose : { ...pose, hang: true }, dx, wz)).map(o => { const d = o.blade.map((v, j) => v - o.lock[j]), L3 = Math.hypot(...d) || 1, ux = d[0] / L3, uy = d[1] / L3, uz = d[2] / L3;
      const Lh = Math.hypot(ux, uz) || 1, px = -uz / Lh, pz = ux / Lh;   // (along the shaft, its slope too; across it, level)
      const at = (r, w) => P(m([o.blade[0] + ux * r + px * w, o.blade[1] + uy * r, o.blade[2] + uz * r + pz * w]));   // (r along the oar from its tip, w across it)
      const near = k.faces([0, 0, o.s]) > 0, lk = (a) => m([o.lock[0] + ux * a, o.lock[1] + uy * a, o.lock[2] + uz * a]);
      // (one shaft in two lengths, painted apart: the later one's round end drew its outline across the earlier at the oarlock —
      // a bare patch of shaft over the joint, on whichever is painted last, makes it one again)
      const patch = d => { const sp = [lk(-1.3), lk(1.3)].map(P), rr = BOAT_OAR.r * (1), l = Math.hypot(sp[1][0] - sp[0][0], sp[1][1] - sp[0][1]) || 1, nx = -(sp[1][1] - sp[0][1]) / l * rr, ny = (sp[1][0] - sp[0][0]) / l * rr;
        k.add(BOAT_OAR.shaft, d, () => { X.moveTo(sp[0][0] + nx, sp[0][1] + ny); X.lineTo(sp[1][0] + nx, sp[1][1] + ny); X.lineTo(sp[1][0] - nx, sp[1][1] - ny); X.lineTo(sp[0][0] - nx, sp[0][1] - ny); X.closePath(); }, 'boat', false); };
      const it = tube(BOAT_OAR.shaft, [m(oarEnd(o)), m(o.lock)], BOAT_OAR.r, 'boat'); if (!near) patch(it.d + 0.001); const inb = k.parts.splice(0);   // (over the boat, to its oarlock: its end past his fist)
      const ot = tube(BOAT_OAR.shaft, [m(o.lock), m([o.blade[0] - ux * 3.2, o.blade[1] - uy * 3.2, o.blade[2] - uz * 3.2])], BOAT_OAR.r, 'boat'); if (near) patch(ot.d + 0.001);   // (out over the water)
      // the paddle: a flat blade along the oar's end, wider than the shaft, its tip rounded
      const pad = [at(-3.6, 0.5), at(-2.6, 1.6), at(-0.4, 1.7), at(0.2, 1), at(0.2, -1), at(-0.4, -1.7), at(-2.6, -1.6), at(-3.6, -0.5)];
      { const pd = k.depth(...(([x, , z]) => [x, z])(m(o.blade))); k.add(BOAT_OAR.blade, pd, () => path(pad), 'boat'); { const half = (pad[1][0] - pad[6][0]) * ART_L[0] + (pad[1][1] - pad[6][1]) * ART_L[1] > 0 ? pad.slice(0, 4) : pad.slice(4), c0 = at(-3.6, 0), c1 = at(0.2, 0); artPoly(k, half === pad ? pad : (half[0] === pad[0] ? [c0, ...half, c1] : [c1, ...half, c0]), pd + 0.0005, 'boat', ART_HIDE); } }
      return { near, inb, outb: k.parts.splice(0) }; });   // (each in two: in over the boat, out over the water — layered apart)
    return { base, rig: [], skin, oars, deco }; }
  // the mast, and the team's square sail on its yard, bellied by the wind
  const [mx, mh] = S.mast, Sl = S.sail, b = Sl.belly * (pose.sail == null ? 1 : pose.sail);
  const mast = tube(BOAT_COL.mast, [m([mx, S.mastFoot || F, 0]), m([mx, mh, 0])], 1.1, 'boat');
  const mastEnd = () => { artTube(k, [m([mx, S.mastFoot || F, 0]), m([mx, mh, 0])], 1.1, mast.d + 0.00001, 'boat', 0.9, null, ART_HIDE); };
  // everything on the mast hangs forward of it: before it when the view sees the boat's front, else behind — by the
  // heading alone (side-on their depths tie, and the rocking would flip them frame to frame)
  const rigged = () => { const ds = k.parts.filter(q => q !== mast).map(q => q.d); if (ds.length) mast.d = k.faces([1, 0, 0]) >= 0 ? Math.min(...ds) - 1e-4 : Math.max(...ds) + 1e-4; mastEnd();
    return { base, rig: k.parts, skin, deco }; };
  const Y0 = Sl.y1 + 0.8, X0 = mx + 0.6, R0 = 0.8;   // (the yard: its height, its offset forward of the mast, its radius)
  const yard = tube(BOAT_COL.mast, [m([X0, Y0, -Sl.half - 1]), m([X0, Y0, Sl.half + 1])], R0, 'boat', 0.004);
  // stopped (fishing, waiting): the sail rolled up under its yard — the wind won't carry her off; furling, the roll
  // thickening as the cloth gathers into it (boatFurl). Rolled up from its foot, the sail keeps its stripes: team and tan
  // lengths along the roll, where its columns were (boatSailAt's z)
  let roll = null; const onRoll = [];
  if (pose.furl > 0) { const rr = 0.4 + 1.2 * pose.furl, fx = X0 + 0.3, fy = Y0 - R0 - rr + 0.3, sag = 0.5 * pose.furl, h = Sl.half, L = h;
    // (it sags a little between the yard's ends and tapers to them: rAt/yAt, the tube's own straight runs)
    // (in two halves, each its outer stripe's colour — the team's to port, tan to starboard, boatSailAt's columns — the
    // inner stripe of each painted on it; each half's round end at the middle falls on the other's like-coloured stripe)
    roll = tube(tc, [m([fx, fy, -L]), m([fx, fy - sag, 0])], [rr * 0.75, rr], 'boat', 0.005);
    const starboard = tube(TC_CANVAS.tan, [m([fx, fy - sag, 0]), m([fx, fy, L])], [rr, rr * 0.75], 'boat', 0.005); starboard.d = roll.d; onRoll.push(starboard);
    const rAt = z => rr * (1 - 0.25 * Math.min(1, Math.abs(z) / L)), yAt = z => fy - sag * (1 - Math.min(1, Math.abs(z) / L));
    // a band on it is the near half of a loop about its length (side-on, a stripe across; end-on, an arc round its end)
    const N = 16, vis = [], ring = [];
    for (let i = 0; i < N; i++) { const a = i / N * TAU, c = Math.cos(a), sn = Math.sin(a); ring.push([c, sn]); vis.push(k.faces(m([c, sn, 0]).map((v, j) => v - m([0, 0, 0])[j])) > 0); }
    let i0 = vis.findIndex((v, i) => v && !vis[(i + N - 1) % N]); if (i0 < 0) i0 = 0;
    const arc = [ring[(i0 + N - 1) % N]]; for (let j = 0; j < N; j++) { const i = (i0 + j) % N; arc.push(ring[i]); if (!vis[i]) break; }   // (an edge point past each end: the half whole)
    const loop = z => { const r = rAt(z), y = yAt(z); return arc.map(([c, sn]) => P(m([fx + c * r, y + sn * r, z]))); };
    const band = (z0, z1, col) => { const pts = loop(z0).concat(loop(z1).reverse()); return k.add(col, roll.d, () => path(pts), 'boat'); };   // (outlined: its rim is the roll's — it may stand a hair proud of the tube's own)
    onRoll.push(band(-h / 2, 0, TC_CANVAS.tan), band(0, h / 2, tc));   // (columns 2–3 and 4–5)
    if (pose.furl >= 1) return rigged(); }
  // the sail in the Town Center's canvas (TC_CANVAS): team and tan stripes by turns, its back a shade darker
  const tp = i => P(m(boatSailAt(i, false, pose, S))), bt = i => P(m(boatSailAt(i, true, pose, S)));
  { const back = k.faces([1, 0, 0]) < 0, cols = back ? [shadeHex(tc, 0.82), TC_CANVAS.tanD] : [tc, TC_CANVAS.tan], sd = k.depth(...(([x, , z]) => [x, z])(m([mx + 2, 0, 0]))) + 0.004;
    const at3 = (i, v) => { const a = boatSailAt(i, false, pose, S), b = boatSailAt(i, true, pose, S); return [a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v, a[2] + (b[2] - a[2]) * v]; };
    const pt = (i, v) => P(m(at3(i, v))), VS = [0, 1, 2, 3, 4, 5, 6].map(j => j / 6), strip = (l, r) => VS.map(v => pt(l(v), v)).concat(VS.slice().reverse().map(v => pt(r(v), v)));
    const col8 = Array.from({ length: 16 }, (_, j) => strip(() => j / 2, () => j / 2 + 0.5)), dq = col8.map((_, j) => { const q = m(at3(j / 2 + 0.25, 0.5)); return k.depth(q[0], q[2]); }), d0 = Math.min(...dq);
    const cloth = [k.add(cols[0], sd, () => { for (const q of col8) path(q); }, 'boat')]; col8.forEach((q, j) => cloth.push(k.add(cols[(j >> 2) & 1], sd + 0.00001 + (dq[j] - d0) * 1e-5, () => path(q), 'boat', false)));
    const top = Math.max(...cloth.map(c => c.d)), a = pt(0, 0.5), b = pt(8, 0.5), w = Math.min(1, Math.abs(b[0] - a[0]) / (Sl.half * BOAT_K * 1.2)), R = b[0] > a[0], i8 = i => R ? i : 8 - i;
    if (w > 0.25 && !(pose.furl > 0)) { cloth.push(k.add('rgba(38,22,20,' + (0.17 * w).toFixed(3) + ')', top + 2e-6, () => path(strip(v => i8(6.9 - 1.5 * Math.sin(v * Math.PI / 2)), () => i8(8))), 'boat', false)); }
    if (roll) { roll.d = Math.max(roll.d, ...cloth.map(c => c.d)) + 1e-6; for (const q of onRoll) q.d = roll.d; }
    return rigged(); }
  const HS = Array.from({ length: 17 }, (_, j) => j / 2);   // (half-column steps: a swag's curve)
  const sail = HS.map(tp).concat(HS.slice().reverse().map(bt)), sd = k.depth(...(([x, , z]) => [x, z])(m([mx + 2, 0, 0]))) + 0.004;
  const back = k.faces([1, 0, 0]) < 0, cols = back ? [shadeHex(tc, 0.82), TC_CANVAS.tanD] : [tc, TC_CANVAS.tan];
  // (its outline the whole sail's; its cloth a column at a time, each its stripe's colour, sorted by its own depth — seen
  // edge-on, the near columns over the far)
  const cloth = [k.add(cols[0], sd, () => path(sail), 'boat')];
  const dq = [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const q = m(boatSailAt(i + 0.5, false, pose, S)); return k.depth(q[0], q[2]); }), d0 = Math.min(...dq);
  for (let i = 0; i < 8; i++) cloth.push(k.add(cols[(i >> 1) & 1], sd + 0.00001 + (dq[i] - d0) * 1e-5, () => path([tp(i), tp(i + 0.5), tp(i + 1), bt(i + 1), bt(i + 0.5), bt(i)]), 'boat', false));   // (all over the base fill)
  // furling: the cloth hangs out of its roll — the roll over all of it, from either side
  if (roll) { roll.d = Math.max(roll.d, ...cloth.map(c => c.d)) + 1e-6; for (const q of onRoll) q.d = roll.d; }
  return rigged();
}
const boat2DState = new Map(), boatCache = new Map(), boatMoving = new WeakMap();   // (boatMoving: a boat's oars or sail as last built)
// The fishing ship afloat: rocking on the swell (its own phase), pitching as it makes way; its net out while it fishes. Viewer-only.
// How a fishing ship is drawn (both views): fishing, it lies broadside to its school, the net out over that side onto
// the fish and its fisherman facing it, hauling; otherwise on its heading, the fisherman aft at the tiller.
// { h: heading (rad, 16 steps), fishing, oars (rowed, no sail: till Sails), fd: the fisherman's facing (8 ways), at: where
// he stands (boat frame) }
// Its heading as drawn (viewer-only, both views): eased round to the sim's eight-way one — a hull swings about, it
// doesn't snap (BOAT_TURN rad an authored tick; in π/32 steps: cached poses). A boat first seen, or after a gap: as it is.
const BOAT_TURN = 0.09, boatTurns = new Map();
// Under way as drawn (viewer-only, both views): moving, or moved within BOAT_WAY authored ticks — a steered boat stands
// still a tick between its steps; read as stopped, it flicked to its net (its fisherman, the eye view with him) and back.
const BOAT_WAY = 24, boatWays = new Map();
function boatUnderWay(e){ if (isUnitMoving(e)) { boatWays.set(e.id, animTick); return true; } const w = boatWays.get(e.id); return w !== undefined && animTick >= w && animTick - w <= BOAT_WAY; }
function boatHeading(e, want){
  const s = boatTurns.get(e.id), Q = Math.PI / 32;
  if (!s) { boatTurns.set(e.id, { h: want, at: animTick }); return want; }
  const dt = animTick - s.at, d = Math.atan2(Math.sin(want - s.h), Math.cos(want - s.h)); s.at = animTick;
  if (dt < 0 || dt > 30) s.h = want; else if (dt > 0) s.h += Math.max(-BOAT_TURN * dt, Math.min(BOAT_TURN * dt, d));
  return Math.abs(d) < 1e-3 ? want : Math.round(s.h / Q) * Q;
}
// Its wake (viewer-only, both views; world tiles): foam left where its stern quarters passed, spreading and fading over
// WAKE_T authored ticks, and a dab where each pulled oar's blade leaves the water (SPLASH_T). Asked every frame with
// where the view draws it (x, y), its heading h, its spec and its oars' pose ({ row, rowers } — null: not rowed).
const WAKE_T = 60, WAKE_GAP = 0.12, WAKE_SPREAD = 0.34, SPLASH_T = 26, SPLASH_AT = 0.55, boatWakes = new Map();
function boatWake(e, x, y, h, now, S, oars){
  let w = boatWakes.get(e.id); if (!w) boatWakes.set(e.id, w = { pts: [], dabs: [], row: 0 });
  const K = BOAT_K / TILE_ART_PX, c = Math.cos(h), s = Math.sin(h), at = (fx, fz) => [x + (fx * c - fz * s) * K, y + (fx * s + fz * c) * K];
  const old = (q, T) => now - q.t > T || now < q.t;
  while (w.pts.length && old(w.pts[0], WAKE_T)) w.pts.shift();
  while (w.dabs.length && old(w.dabs[0], SPLASH_T)) w.dabs.shift();
  const [sx, sy] = at(S.hull[0][0] * 0.72, 0), hw = Math.max(...S.hull.map(q => q[1])) * 0.62 * K, last = w.pts[w.pts.length - 1];
  if (last && Math.hypot(sx - last.x, sy - last.y) > 1.5) w.pts.length = 0;   // (moved in one jump: no line across the map)
  w.head = { x: sx, y: sy, nx: -s, ny: c, hw, t: now };
  // (a new length once the boat itself has made way — not its stern swinging as it turns on the spot)
  if (isUnitMoving(e) && (w.cx == null || Math.hypot(x - w.cx, y - w.cy) >= WAKE_GAP)) { w.pts.push(w.head); w.cx = x; w.cy = y; }
  const r = oars ? oars.row : 0;
  if (oars && w.row < SPLASH_AT && r >= SPLASH_AT) S.rows.forEach(([dx, wz], j) => { if (j < oars.rowers) for (const o of boatOars({ row: SPLASH_AT }, dx, wz)) { const [bx, by] = at(o.blade[0], o.blade[2]); w.dabs.push({ x: bx, y: by, t: now }); } });
  w.row = r;
  return w;
}
// (2D: under the boat, in its own frame — k its projection at heading h)
function drawBoatWake(w, e, k, h, now){
  if (!w.pts.length && !w.dabs.length) return;
  const c = Math.cos(h), s = Math.sin(h), A = TILE_ART_PX, to = (wx, wy) => { const dx = wx - e.x, dy = wy - e.y; return k.P((dx * c + dy * s) * A, 0, (dy * c - dx * s) * A); };
  X.save(); X.strokeStyle = X.fillStyle = WAKE_COL; X.lineCap = 'butt';
  const line = w.pts.length ? w.pts.concat(boatUnderWay(e) ? [w.head] : []) : [];
  for (const sd of [-1, 1]) { let pq = null, pu = 0;
    for (const p of line) { const u = (now - p.t) / WAKE_T, o = sd * (p.hw + WAKE_SPREAD * u), q = to(p.x + p.nx * o, p.y + p.ny * o);
      if (pq) { const um = (u + pu) / 2; X.globalAlpha = WAKE_A * (1 - um) ** 1.1; X.lineWidth = 2.2 * (1 + um); X.beginPath(); X.moveTo(...pq); X.lineTo(...q); X.stroke(); }
      pq = q; pu = u; } }
  for (const d of w.dabs) { const u = (now - d.t) / SPLASH_T, q = to(d.x, d.y), r = (SPLASH_R[0] + (SPLASH_R[1] - SPLASH_R[0]) * u) * A;
    X.globalAlpha = WAKE_A * (1 - u); X.beginPath(); X.ellipse(q[0], q[1], r, r / 2, 0, 0, Math.PI * 2); X.fill(); }
  X.restore();
}
const WAKE_COL = '#f2fafc', WAKE_A = 0.85, SPLASH_R = [0.05, 0.16];
// A boat stopped at a Dock or by the shore lies alongside it (viewer-only): in a berth, along the walk; beside an edge, along that edge —
// whichever way round is nearer the way it came in. Its hull is longer than a tile: nose-on, it lay through the planks.
function boatMoored(e, a){
  const tx = Math.round(e.x), ty = Math.round(e.y); let along = null;
  for (let dy = -1; dy <= 1 && along == null; dy++) for (let dx = -1; dx <= 1; dx++) { const x = tx + dx, y = ty + dy; if (x < 0 || y < 0 || x >= MAP || y >= MAP) continue;
    const b = map[y][x].occupied != null ? entitiesById.get(map[y][x].occupied) : null; if (!b || b.btype !== 'DOCK') continue;
    const inX = tx >= b.x && tx < b.x + b.w, inY = ty >= b.y && ty < b.y + b.h;
    if (inX && inY) { const sd = dockSide(b.x, b.y); along = sd === 'z0' || sd === 'z1' ? 'y' : 'x'; }   // (a berth: the walk runs out from the shore)
    else if (inX !== inY) along = inX ? 'x' : 'y';
    if (along != null) break; }
  // (beside the land: along the shore — its hull, longer than its tile, lay stern-up on the beach nose-on or stern-on)
  if (along == null) { let vx = 0, vy = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const t = map[ty + dy] && map[ty + dy][tx + dx]; if (t && !isSeaTile(t)) { vx += dx; vy += dy; } }
    if (!vx && !vy) return a;
    const q = Math.PI / 8, sh = Math.round((Math.atan2(vy, vx) + Math.PI / 2) / q) * q;
    return Math.cos(a - sh) >= 0 ? sh : sh + Math.PI; }
  const base = along === 'x' ? 0 : Math.PI / 2;
  return Math.cos(a - base) >= 0 ? base : base + Math.PI;
}
function boatLook(e){
  // (a full hold — steered, it waits for the player to sail it to a Dock — puts the net away: nothing more comes up)
  const moving = boatUnderWay(e), fishing = e.task === 'fish' && !moving && e.gatherX >= 0 && (e.carrying || 0) < (e.carryMax || UNITS.fishingship.carryMax);
  const dir = e.dir !== undefined ? e.dir : 7, turn = a => boatHeading(e, a);
  const oars = e.utype !== 'barge' && !(isPlayerTeam(e.team) && hasUpgrade(e.team, 'sails'));   // (rowed till the Dock's Sails are researched; a Barge: sailed from the first)
  const c = boatCrewOf(e), rider = isTransportBoat(e) || (!!c && c.utype !== 'villager');   // (soldiers aboard — or anyone on a ferry: they row under way; stopped, the oars hang)
  const rows = oars && (!rider || moving);
  // (laying a Fish Trap — at its 'trap' order, beside the tile, the net going down: broadside to it as to a school, its
  // villager at the side driving the stakes: the builder's hammer)
  const lay = !moving && !fishing && layingTrap(e) && !!map[e.order.y][e.order.x].trap, wx = lay ? e.order.x : e.gatherX, wy = lay ? e.order.y : e.gatherY;
  // (a Barge: bow on to its landing — or, an engine on its deck throwing, to what it throws at: the engine is stowed fore and aft)
  let lie = e.utype === 'barge' ? bargeLie(e) : null;
  if (lie == null && e.utype === 'barge' && !moving) for (const id of e.garrison || []) { const a = entitiesById.get(id), t = a && a.utype === 'trebuchet' && a.target != null ? entitiesById.get(a.target) : null;
    if (t) { const c = centerOf(t), q = Math.PI / 8; lie = Math.round(Math.atan2(c.y - e.y, c.x - e.x) / q) * q; break; } }
  if (lie != null) return { h: turn(lie), fishing, oars, rider, rows: false, fd: ((Math.round(lie / (Math.PI / 4)) % 8) + 8) % 8, at: BARGE_BOW };
  if (!fishing && !lay) return { h: turn(moving ? dir * Math.PI / 4 : boatMoored(e, dir * Math.PI / 4)), fishing, oars, rider, rows, fd: rows && e.utype === 'ferry' ? (dir + 4) % 8 : dir, at: e.utype === 'ferry' ? FERRY_BOW : e.utype === 'barge' ? BARGE_BOW : rows ? BOAT_ROW_AT : oars ? BOAT_FISHER : BOAT_BOW };
  const a = Math.atan2(wy - e.y, wx - e.x), q = Math.PI / 8;
  return { h: turn(Math.round((a + Math.PI / 2) / q) * q), fishing, laying: lay, work: a, trap: !!map[wy][wx].trap, oars, rider: false, rows: false, fd: ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8, at: BOAT_HAULER };
}
// The fishing ship afloat: rocking on the swell (its own phase), pitching as it makes way; fishing, its net out on the
// school (boatLook). Viewer-only.
// Boarding (viewer-only): one on foot seen stepping into a boat hops from where it last stood down to its seat over
// BOARD_HOP authored ticks, the boat showing them once they land; one seen leaving it near the shore hops from the boat
// to where it was put ashore (ashoreHop: its own drawing, both views). Keyed off the boat's people changing (a boat first
// seen already crewed — a loaded game — hops nobody). Both views (pov3d's boatCrew reads these too).
const BOARD_HOP = 16, boardSeen = new Map(), boardHops = new Map(), ashoreHops = new Map(), lastStood = new Map();
function boatBoarding(e, now){
  const ids = e.garrison || [], key = ids.join(','), was = boardSeen.get(e.id); let hops = boardHops.get(e.id) || [];
  if (key !== was) { boardSeen.set(e.id, key);
    // (a Barge's ramp down: they walk it — bargeOnRamp — no hop)
    if (was !== undefined && !(e.utype === 'barge' && e.setup > 0)) { const prev = was ? was.split(',').map(Number) : [], ps = new Set(prev), cur = new Set(ids);
      for (const id of ids) if (!ps.has(id)) { const p = lastStood.get(id); if (p && Math.hypot(p.x - e.x, p.y - e.y) < 4) hops.push({ id, x0: p.x, y0: p.y, t0: now }); }
      for (const id of prev) if (!cur.has(id)) { const u = entitiesById.get(id); if (u && u.hp > 0 && !u.garrisonedIn && Math.hypot(u.x - e.x, u.y - e.y) < 4) ashoreHops.set(id, { x0: e.x, y0: e.y, t0: now }); } } }
  hops = hops.filter(h => { const k = (now - h.t0) / BOARD_HOP; return k >= 0 && k < 1 && ids.includes(h.id); });
  if (hops.length) boardHops.set(e.id, hops); else boardHops.delete(e.id);
  return hops.map(h => ({ ...h, k: (now - h.t0) / BOARD_HOP }));
}
// one just put ashore, on its hop from the boat: where it is now and how high (from the water up to a Dock's deck), or null
function ashoreHop(u, now){
  const h = ashoreHops.get(u.id); if (!h) return null; const k = (now - h.t0) / BOARD_HOP;
  if (k < 0 || k >= 1 || u.garrisonedIn) { ashoreHops.delete(u.id); return null; }
  return { x: h.x0 + (u.x - h.x0) * k, y: h.y0 + (u.y - h.y0) * k, lift: Math.sin(Math.PI * k) * 0.35 + dockDeckH(u.x, u.y) * k, k, x0: h.x0, y0: h.y0 };
}
// Who is aboard and where (both views): the first at the oars, the net or aft; a second (two soldiers ride) in the bow.
const FERRY_BOW = [17, 1.6, 2.4];   // (a ferry through its eyes: from its bow, ahead of its people and its sail — to one side of the stem post)
const BOAT_BOW = [7, 1.6, 0];   // (under sail its fisherman stands here, ahead of the mast: a clear view; a second aboard takes the other end)
// The Ferry's hull (a longship — pov3d ferryModel): the Boat's 1.2× long, 1.15× wide; curled posts; six shields a side, the oars between
const FERRY_LX = 1.2, FERRY_LW = 1.15, ferryLongW = x => FERRY_LW * (0.7 + 8.6 * Math.pow(Math.max(0, 1 - (x / FERRY_LX / 23.6) ** 2), 0.62));
// Its rail shields (both views): six a side hung from the gunwale, plumb down the planking — [x, y, z, r]
const FERRY_FLARE = 0.68, ferryRailH = x => 4.2 + 3.6 * Math.pow(Math.abs(x) / FERRY_LX / 23, 4);
function ferryShieldAt(i, sd){ const x = -17.5 + i * 7, r = 2.35; return [x, ferryRailH(x) - 1.85, sd * (ferryLongW(x) + 0.4), r]; }
const FERRY_SPEC = { open: BOAT_OPEN, planks: { deck: [-0.66, -0.33, 0, 0.33, 0.66], side: [] }, hull: Array.from({ length: 15 }, (_, i) => { const x = (-23 + 46 * i / 14) * FERRY_LX; return [x, ferryLongW(x), ferryRailH(x)]; }),
  flare: FERRY_FLARE, floor: 1.6, mast: [-1, 31], sail: { y0: 10.5, y1: 27, half: 11, belly: 3.2 },
  rows: [-10.5, -3.5, 3.5, 10.5, 17.5].map(x => [x, ferryLongW(x - 3.5) - 0.3]),
  deco: tc => [
    ...[-1, 1].map(e => ({ sd: 0, end: e, make: (k, m) => {  const c = artCurve([[23.1, 0.4], [23.3, 4], [24, 8], [25.4, 12], [25.8, 15.4], [24.6, 17.8], [22.8, 17.6], [22.4, 16]], 4), ps = c.map(([x, y]) => m([e * x * FERRY_LX, y, 0])), r = ps.map((_, i) => 1.75 - 0.85 * i / (ps.length - 1)); const d = k.tube(BOAT_COL.mast, ps, r, 'boat').d; artTube(k, ps, r, d + 0.0001, 'boat', 0.8, null, ART_HIDE); } })),
    ...[-1, 1].flatMap(sd => Array.from({ length: 6 }, (_, i) => { const [x, y, z, r] = ferryShieldAt(i, sd);
      return { sd, make: (k, m) => { const M = (a, b, c) => m([a, b, c]); { const b = k.blob(i % 2 ? TC_CANVAS.tan : tc, M, x, y, z, r, r, 0.45, 'boat'); artCrescent(k, b, b.pt.d + 0.0001, 'boat', 0.5); } k.blob('#8d8f8c', M, x, y, z + sd * 0.5, r * 0.3, r * 0.3, 0.4, 'boat'); } }; }))] };
// The Barge (pov3d bargeModel): a landing barge — broad and blunt, a flat deck from end to end, a rail down each side,
// its bow a ramp held up on ropes under way, the mast and its sail aft. Sailed, never rowed.
const BARGE_L = 37, BARGE_FLOOR = 3.4, bargeW = x => 15.5 * (1 - 0.3 * Math.pow(Math.abs(x) / BARGE_L, 3)), bargeRailH = x => 6.2 + 2.2 * Math.pow(Math.abs(x) / BARGE_L, 3);
// (BARGE_STAND: the raised deck aft its mast is stepped on — a box from the deck up, a rail round its three outer sides)
const BARGE_STAND = { x0: -35.5, x1: -23.5, y: 11.1, half: 10.4, rail: 3.8 };
const BARGE_RAIL = { x0: -22, x1: 30, n: 7, h: 3.2 }, BARGE_RAMP = { len: 15, half: 10.5, tilt: 1.15, down: -0.2, th: 1.2, post: 30, postH: 8 };
const bargeRailAt = (i, sd) => { const x = BARGE_RAIL.x0 + (BARGE_RAIL.x1 - BARGE_RAIL.x0) * i / BARGE_RAIL.n; return [x, bargeRailH(x), sd * (bargeW(x) - 0.6)]; };
// (its ramp on its hinge: o of the way down — 0 held up under way, 1 let down onto the shore, its lip just under the deck's level)
// (hinged at the deck's end: let down, the deck runs out over it to the shore)
const bargeRampY = BARGE_FLOOR + 0.5;
const bargeRampTilt = (o = 0) => BARGE_RAMP.tilt + (BARGE_RAMP.down - BARGE_RAMP.tilt) * o;
const bargeRampTop = (sd, o = 0) => [BARGE_L + BARGE_RAMP.len * Math.cos(bargeRampTilt(o)), bargeRampY + BARGE_RAMP.len * Math.sin(bargeRampTilt(o)), sd * BARGE_RAMP.half];
// The ramp's swing, 0 up .. 1 down: the sim's clock (e.setup of BARGE_RAMP_T, js/logic.js) followed smoothly between
// its ticks, eased. Viewer-only (animTick): each view asks, per boat.
const bargeRamps = new Map();
function bargeRampOpen(e){
  const want = Math.max(0, Math.min(1, (e.setup || 0) / BARGE_RAMP_T));
  let r = bargeRamps.get(e.id); if (!r) bargeRamps.set(e.id, r = { v: want, at: animTick });
  const dt = animTick - r.at; r.at = animTick;
  r.v = dt < 0 || dt > BARGE_RAMP_T * 4 ? want : r.v + Math.sign(want - r.v) * Math.min(Math.abs(want - r.v), 1.5 * dt / BARGE_RAMP_T);
  return r.v * r.v * (3 - 2 * r.v);
}
// A Barge at its landing lies bow on to it (viewer-only): its heading toward the ground its ramp comes down on
// (bargeLanding), kept while it lies there and till its ramp is up again. null: no landing — as any boat.
const bargeLies = new Map();
function bargeLie(e){
  const L = bargeLanding(e), q = Math.PI / 8; let s = bargeLies.get(e.id);
  if (L) bargeLies.set(e.id, s = { x: e.x, y: e.y, h: Math.round(Math.atan2(L.y - e.y, L.x - e.x) / q) * q });
  else if (s && (s.x !== e.x || s.y !== e.y)) { bargeLies.delete(e.id); s = null; }
  return s && (L || e.setup > 0 || !e.path.length) ? s.h : null;
}
// Who is on a Barge's ramp (the sim's e.rampT, followed between its ticks): { id, inb: coming aboard, p: 0 on the
// ground .. 1 at his place on the deck }. Both views.
function bargeOnRamp(e){
  const r = e.rampT || 0, g = e.garrison || []; if (!r || !g.length) return null;
  const a = typeof accumulator === 'undefined' ? 0 : Math.max(0, Math.min(1, accumulator / timeStep));
  return { id: g[g.length - 1], inb: r > 0, p: Math.max(0, Math.min(1, r > 0 ? 1 - (r - a) / BARGE_WALK_T : (-r - a) / BARGE_WALK_T)) };
}
// His way over it, in the boat's frame: from the ground (G: where he stood, or steps off to; none — just off the
// ramp's lip) up the ramp's planks to its hinge, then along the deck to his place (at). p along its whole length.
// → { P, deck: on the deck (past the hinge) }
function bargeRampAt(p, at, G){
  const tip = bargeRampTop(0, 1), pts = [G || [tip[0] + 9, 0, 0], [tip[0], tip[1] + BARGE_RAMP.th, 0], [BARGE_L, bargeRampY + BARGE_RAMP.th, 0], [Math.min(BARGE_L - 2, at[0] + 6), BARGE_FLOOR, at[2] * 0.5], at];
  const len = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1], q[2] - pts[i][2])), all = len.reduce((a, b) => a + b, 0);
  let d = p * all, i = 0; while (i < len.length - 1 && d > len[i]) d -= len[i++];
  const f = len[i] ? Math.min(1, d / len[i]) : 1, A = pts[i], B = pts[i + 1];
  return { P: A.map((v, j) => v + (B[j] - v) * f), deck: i >= 2 };
}
// (its bow open to the deck — the last section's wall cut down to it, square: the ramp is its bow, shut under way)
const BARGE_SPEC = { hull: Array.from({ length: 17 }, (_, i) => { const x = -BARGE_L + (2 * BARGE_L - 0.8) * i / 16; return [x, bargeW(x), bargeRailH(x)]; }).concat([[BARGE_L, bargeW(BARGE_L), BARGE_FLOOR + 0.5]]),
  // (the stand, kept with the hull: its faces the view sees, the deck on it over them, its rail)
  stand: (k, m) => { const T = BARGE_STAND, c = [[T.x0, -T.half], [T.x1, -T.half], [T.x1, T.half], [T.x0, T.half]], y0 = BARGE_FLOOR, y1 = T.y - 0.9;
    const quad = (col, q, bias) => { const w = q.map(v => m(v)), sp = w.map(v => k.P(...v)); k.add(col, w.reduce((t, v) => t + k.depth(v[0], v[2]), 0) / 4 + bias, () => { X.moveTo(...sp[0]); for (const v of sp.slice(1)) X.lineTo(...v); X.closePath(); }, 'boat'); };
    c.forEach((a, i) => { const b = c[(i + 1) % 4], n = [b[1] - a[1], 0, a[0] - b[0]]; if (k.faces(n) > 0) quad(shadeHex(BOAT_COL.hull, k.P(...n)[0] < 0 ? 1.12 : 0.95), [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], 0); });
    c.forEach((a, i) => { const b = c[(i + 1) % 4], n = [b[1] - a[1], 0, a[0] - b[0]]; if (k.faces(n) > 0) quad(shadeHex(BOAT_COL.deck, 0.8), [[a[0], y1, a[1]], [b[0], y1, b[1]], [b[0], T.y, b[1]], [a[0], T.y, a[1]]], 0.01); });   // (its deck's edge: a step darker than the deck's top)
    quad(BOAT_COL.deck, c.map(([x, z]) => [x, T.y, z]), 0.02);
    for (const f of [-0.5, 0, 0.5]) { const z = T.half * f, sp = [[T.x0, z - 0.18], [T.x1, z - 0.18], [T.x1, z + 0.18], [T.x0, z + 0.18]].map(([x, zz]) => k.P(...m([x, T.y, zz]))), w = m([(T.x0 + T.x1) / 2, T.y, z]);
      k.add(BOAT_COL.strake, k.depth(w[0], w[2]) + 0.025, () => { X.moveTo(...sp[0]); for (const v of sp.slice(1)) X.lineTo(...v); X.closePath(); }, 'boat', false); }
    // (its rail: the near side's posts and rail marked .near — painted after the mast, which stands inside it)
    for (const [x, z] of c) k.tube(BOAT_COL.mast, [m([x, T.y, z]), m([x, T.y + T.rail, z])], 0.6, 'boat', 0.03).near = k.faces([0, 0, z]) > 0.05;
    for (const [a, b, n] of [[c[1], c[0], [0, 0, -1]], [c[0], c[3], [-1, 0, 0]], [c[3], c[2], [0, 0, 1]]]) k.tube(BOAT_COL.strake, [m([a[0], T.y + T.rail, a[1]]), m([b[0], T.y + T.rail, b[1]])], 0.5, 'boat', 0.04).near = k.faces(n) > 0.05; },
  planks: { deck: [-0.72, -0.44, -0.15, 0.15, 0.44, 0.72], side: [2.2, 4.3] },   // (seams: along the deck by its share of the width; along each side at its height off the water — level, stopping where the wall is cut lower)
  flare: 0.9, floor: BARGE_FLOOR, mast: [-27, 42], mastFoot: BARGE_STAND.y, sail: { y0: 20, y1: 38, half: 13, belly: 3 }, rows: [],
  deco: tc => [
    ...[-1, 1].map(sd => ({ sd, make: (k, m) => { const R = BARGE_RAIL;
      for (let i = 0; i <= R.n; i++) { const [x, y, z] = bargeRailAt(i, sd); k.tube(BOAT_COL.mast, [m([x, y - 0.5, z]), m([x, y + R.h, z])], 0.6, 'boat'); }
      for (let i = 0; i < R.n; i++) { const a = bargeRailAt(i, sd), b = bargeRailAt(i + 1, sd); k.tube(BOAT_COL.strake, [m([a[0], a[1] + R.h, a[2]]), m([b[0], b[1] + R.h, b[2]])], 0.55, 'boat', 0.002); } } })),
    ...[-1, 1].map(sd => ({ sd, end: 1, make: (k, m) => { const R = BARGE_RAMP, z = sd * (bargeW(R.post) - 0.6), y = bargeRailH(R.post); k.tube(BOAT_COL.mast, [m([R.post, y, z]), m([R.post, y + R.postH, z])], 0.75, 'boat'); } }))],
  // (its moving fitting, built each frame apart from the kept hull: the ramp and its ropes, pose.ramp of the way down)
  live: (tc, pose) => [{ sd: 0, end: 1, make: (k, m) => { const R = BARGE_RAMP, o = pose.ramp || 0, a = bargeRampTilt(o), x0 = BARGE_L, y0 = bargeRampY, top = [bargeRampTop(-1, o), bargeRampTop(1, o)];
      // (a slab, R.th thick: its deck face or its outer one as the view has it, and the edges it sees)
      const nx = Math.sin(a) * R.th, ny = -Math.cos(a) * R.th, in4 = [[x0, y0, -R.half], top[0], top[1], [x0, y0, R.half]], out4 = in4.map(([x, y, z]) => [x + nx, y + ny, z]);
      const out = k.faces([nx, ny, 0]) > 0, q = (out ? out4 : in4).map(v => m(v)), rd = k.depth(q[1][0], q[1][2]) + (out ? 0.01 : -0.01);
      const face = (col, pts, d) => { const sp = pts.map(v => k.P(...m(v))); k.add(col, d, () => { X.moveTo(...sp[0]); for (const v of sp.slice(1)) X.lineTo(...v); X.closePath(); }, 'boat'); };
      for (const [i, j, n] of [[1, 2, [Math.cos(a), Math.sin(a), 0]], [0, 1, [0, 0, -1]], [2, 3, [0, 0, 1]]]) if (k.faces(n) > 0) face(BOAT_COL.strake, [in4[i], in4[j], out4[j], out4[i]], rd - 0.002);
      face(out ? BOAT_COL.hull : BOAT_COL.deck, out ? out4 : in4, rd);
      // (its battens across it, the foothold up from the shore — pov3d's three)
      for (const f of [0.25, 0.5, 0.75]) { const at = (g, z) => k.P(...m([x0 + R.len * g * Math.cos(a), y0 + R.len * g * Math.sin(a), z])), b = [at(f - 0.035, -R.half), at(f + 0.035, -R.half), at(f + 0.035, R.half), at(f - 0.035, R.half)];
        if (!out) k.add(BOAT_COL.strake, rd + 0.001, () => { X.moveTo(...b[0]); for (const v of b.slice(1)) X.lineTo(...v); X.closePath(); }, 'boat', false); }
      // (its outer face: the seams of its planks)
      if (out) for (const f of [0.2, 0.4, 0.6, 0.8]) { const at = (g, z) => k.P(...m([x0 + nx + R.len * g * Math.cos(a), y0 + ny + R.len * g * Math.sin(a), z])), b = [at(f - 0.012, -R.half), at(f + 0.012, -R.half), at(f + 0.012, R.half), at(f - 0.012, R.half)];
        k.add(BOAT_COL.strake, rd + 0.001, () => { X.moveTo(...b[0]); for (const v of b.slice(1)) X.lineTo(...v); X.closePath(); }, 'boat', false); } } },
    ...[-1, 1].map(sd => ({ sd, end: 1, make: (k, m) => { const R = BARGE_RAMP, z = sd * (bargeW(R.post) - 0.6), y = bargeRailH(R.post);
      k.tube(TC_CANVAS.tan, [m([R.post, y + R.postH - 0.4, z]), m(bargeRampTop(sd * 0.96, pose.ramp || 0))], 0.28, 'boat'); } }))] };
// How a Barge's load is stowed (both views): each its place on the deck, in the order they came aboard, from the mast
// forward — two files, the widest (a trebuchet) down the middle across both; more than its deck's length holds, closed
// up to fit. [x, y, z] of each one's middle (the boat's frame, before BOAT_K), by its index in the garrison.
const BARGE_STOW = { trebuchet: [34, 17], ram: [25, 17], tradecart: [31, 9], knight: [19, 11], scout: [19, 11], sheep: [12, 9] }, BARGE_STOW_FOOT = [7, 7], BARGE_DECK = [-21, 33, 6.6];
function bargeStow(units){
  const [x0, x1, lane] = BARGE_DECK, at = []; let a = x0, b = x0;
  for (const u of units) { const [len, wid] = BARGE_STOW[u.utype] || BARGE_STOW_FOOT;
    if (wid > 12) { const x = Math.max(a, b); at.push([x + len / 2, 0]); a = b = x + len + 1; }
    else if (a <= b) { at.push([a + len / 2, -lane]); a += len + 1; } else { at.push([b + len / 2, lane]); b += len + 1; } }
  const used = Math.max(a, b) - x0, k = used > x1 - x0 ? (x1 - x0) / used : 1;
  return at.map(([x, z]) => [x0 + (x - x0) * k, BARGE_FLOOR, z]);
}
const BARGE_BOW = [30, BARGE_FLOOR, 0];   // (through its eyes: from its bow, as a ferry's)
const boatSpec = e => e.utype === 'ferry' ? FERRY_SPEC : e.utype === 'barge' ? BARGE_SPEC : BOAT_SPEC;
// where its five sit: rowing (till Sails, under way — one to a station, stern first: the first n aboard pull its first n
// pairs of oars), stopped among the thwarts, under sail
const FERRY_SEATS = { row: [[-11, 1.6, 0], [-4, 1.6, 0], [3, 1.6, 0], [10, 1.6, 0], [17, 1.6, 0]], stop: [[-11, 1.6, 0], [-4, 1.6, 0], [3, 1.6, 0], [10, 1.6, 0], [17, 1.6, 0]],
  sail: [[-19, 1.6, 0], [-12.5, 1.6, 0], [-6, 1.6, 0], [5, 1.6, 0], [11.5, 1.6, 0]] };   // (one line down the keel; under sail, either side of the mast)
function boatAboard(e, L){ const us = (e.garrison || []).map(id => entitiesById.get(id)).filter(Boolean), S = e.utype === 'barge' ? bargeStow(us) : e.utype === 'ferry' && FERRY_SEATS[L.oars ? (L.rows ? 'row' : 'stop') : 'sail'];
  return us.map((u, i) => ({ u, i, at: S ? S[i] : !i ? L.at : L.at === BOAT_BOW ? BOAT_FISHER : BOAT_BOW })); }
// A boat's cargo — what goes by land but sits at no bench: a Ferry's sheep, a Barge's horses, carts and engines — stood
// on the deck at its place, heading as the boat: its own body (a stand-in entity a place, as the crew's; never the unit
// itself: it is not on the map).
const cargo2D = new Map(), BOAT_CARGO_K = 1;
function drawBoatCargo(e, s, k, fd, act){   // (act: one walking its ramp)
  const u = s.u, fk = e.id * 16 + s.i;
  let f = cargo2D.get(fk); if (!f) cargo2D.set(fk, f = { id: -6e7 - fk, type: 'unit', path: [], hp: 1, maxHp: 1, garrison: [], carrying: 0, __ride: true });
  Object.assign(f, { utype: u.utype, team: u.team, female: !!u.female, x: e.x, y: e.y, lastX: e.x, lastY: e.y, dir: fd, target: null, __act: act || undefined });
  setFacingFromDir(f, fd);
  if (u.utype === 'trebuchet') { f.setup = u.setup; f.atkCooldown = u.atkCooldown; f.target = u.target; f.x = u.x; f.y = u.y; }   // (set up and throwing from the deck: boatTreb)
  const sp = k.P(...s.P), K = BOAT_FISHER_K * BOAT_CARGO_K; X.save(); X.translate(sp[0], sp[1] - BOAT_CREW_UP); X.scale(f.facing * K, K);
  if (u.utype === 'ram') drawRamBody(f); else if (u.utype === 'tradecart') drawTradeCartBody(f); else if (u.utype === 'trebuchet') drawTrebuchetBody(f);
  else if (u.utype === 'sheep') drawSheep2D(f); else drawPerson2D(f);
  X.restore();
}
// the hopper in 2D: a step and a hop from its spot to the boat, arcing up and over the gunwale (absolute screen coords)
const hopper2D = new Map();
function drawBoardHop(e){
  for (const h of boardHops.get(e.id) || []) { const k = (animTick - h.t0) / BOARD_HOP; if (k < 0 || k >= 1) continue;
    const crew = entitiesById.get(h.id), x = h.x0 + (e.x - h.x0) * k, y = h.y0 + (e.y - h.y0) * k;
    const lift = Math.sin(Math.PI * k) * 0.35 + dockDeckH(h.x0, h.y0) * (1 - k), p = mapToScreen(x, y);
    let f = hopper2D.get(h.id); if (!f) hopper2D.set(h.id, f = { id: -6e7 - h.id, type: 'unit', utype: 'villager', path: [], facing: 1, hp: 1, carrying: 0, gatherX: -1, gatherY: -1, __ride: true });
    const dir = spriteDir(e.x - h.x0, e.y - h.y0);
    Object.assign(f, { lookId: h.id, utype: crew ? crew.utype : 'villager', team: e.team, female: !!(crew && crew.female), x, y, dir, __act: { kind: 'walk', t: (k * 2) % 1, opt: {} } }); setFacingFromDir(f, dir);
    X.save(); X.translate(Math.round(p.sx), Math.round(p.sy + HALF_TH - lift * TREE_HPX)); X.scale(f.facing * UNIT_SCALE, UNIT_SCALE);
    // (a sheep goes aboard as a sheep: drawn as a person it had no pose, and the whole frame stopped there)
    if (f.utype === 'sheep') drawSheep2D(f); else drawPerson2D(f); X.restore(); }
}
// A soldier riding a boat: idle, or — an archer shooting from it (boatArcherFire) — his draw and loose on its reload,
// timed as soldierAction's. Both views. { kind, t }
function boatRiderAct(crew, clkT){
  const rof = UNITS[crew.utype].rof, cd = crew.atkCooldown || 0;
  if (crew.target != null && MIL_IMPACT[crew.utype] != null) return { kind: 'attack', t: ((1 - cd / rof + MIL_IMPACT[crew.utype]) % 1 + 1) % 1 };
  return { kind: 'idle', t: clkT };
}
// A fitting over the hull's near side, or behind the hull: by the side it stands on, by its end, or — a bow post, its rope:
// on a side AT an end — by which of the two the view has more of.
function boatFitNear(k, f){ return k.faces([f.end || 0, 0, 0]) * (f.end ? 1 : 0) + k.faces([0, 0, f.sd || 0]) * (f.sd ? 1 : 0) > 1e-6; }
function drawBoatBody(e){
  const moving = boatUnderWay(e), t = animTick / 30 + (e.id || 0) * 0.71, ferry = isTransportBoat(e), S = boatSpec(e);
  const L = boatLook(e);
  const fishing = L.fishing, h = L.h;
  const Q = (v, n) => Math.round(v * n) / n;
  // (its rocking — bob, roll, pitch — is a turn and a lift of the finished drawing (rock, below), not part of the pose its
  // parts are built for: built in, every step of the three was a set of parts of its own, built over and over)
  const rock = { bob: Q(0.8 * Math.sin(t * 1.7), 4), roll: 0.07 * Math.sin(t * 1.3), pitch: moving ? 0.03 + 0.025 * Math.sin(t * 2.6) : 0.02 * Math.sin(t * 1.1) };
  const pose = { sail: moving ? 1 : 0.35, furl: L.oars ? 0 : boatFurl(e), flap: boatFlap(t), net: fishing ? 1 : 0, load: boatHeap(e, t, fishing), oars: L.oars, shipped: L.oars && (L.fishing || L.laying), hang: L.oars && L.rider && !L.rows, row: L.rows ? boatRowT(e, t, moving) : 0, rowers: ferry ? (e.garrison || []).length : 9 };
  // its fisherman: a villager of the boat's team (drawPerson2D on a stand-in), drawn between the boat's parts behind and
  // before him (its near side over his legs: he stands in it)
  // (rowed, or its sail furling or furled: no flutter, no fill — one set of parts, not eight alike)
  if (pose.oars || pose.furl > 0) { pose.flap = 0; if (pose.oars || pose.furl >= 1) pose.sail = 0; }
  const m = boatPose(pose), k = projKit(h), FP = m(L.at);
  // Its hull — the planking, what shows in its open top (the catch too), its fittings — is built once a heading and
  // kept (boatCache); its oars, or its mast and sail, are built anew every frame over it (boatRig2D's parts: 'hull',
  // 'moving'): a stroke, a flutter, a furl costs a few lines, never the hull again.
  const key = [e.utype, h.toFixed(3), pose.load, teamColor(e.team)].join('|');
  let hull = lruGet(boatCache, key);
  if (!hull) { const r = boatRig2D(h, { load: pose.load, part: 'hull' }, teamColor(e.team), S);
    // fittings: the far side's and the far end's behind the hull, the near ones over its side
    const near = f => boatFitNear(k, f);
    hull = { base: r.base, skin: r.skin, stand: r.stand, under: r.deco.filter(f => !near(f)).flatMap(f => f.parts), over: r.deco.filter(near).flatMap(f => f.parts) };
    // (the least recently used out, one at a time: cleared whole when full, every boat on screen was built again at once)
    lruSet(boatCache, key, hull, 600); }
  // (the rig — mast, yard, sail — sorts by the sail's side, not by depth: a sail's centre against a seat mis-sorts off to
  // one side. Who sits on the side the view sees is drawn after it; who sits beyond it, before)
  // (rowed, as the boat is built: the oars' inboard lengths, over the boat, before or behind him by depth — under the
  // hull's near side; outboard, out over the water: the far one behind it all, the near one with its paddle after that side)
  // (kept from this frame's picture to its outline pass)
  const mk = key + JSON.stringify(pose); let mv = boatMoving.get(e);
  if (!mv || mv.k !== mk) boatMoving.set(e, mv = { k: mk, r: boatRig2D(h, { ...pose, part: 'moving' }, teamColor(e.team), S) });
  mv = mv.r;
  // (its moving fitting — a Barge's ramp: with the far end's fittings or the near's, as the hull's own are)
  if (S.live) { const un = hull.under.slice(), ov = hull.over.slice();
    for (const f of S.live(teamColor(e.team), { ramp: bargeRampOpen(e) })) { f.make(k, m); (boatFitNear(k, f) ? ov : un).push(...k.parts.splice(0, k.parts.length)); }
    hull = { ...hull, under: un, over: ov }; }
  const parts = pose.oars ? { ...hull, back: mv.oars.filter(o => !o.near).flatMap(o => o.outb), inb: mv.oars.flatMap(o => o.inb), front: [], after: mv.oars.filter(o => o.near).flatMap(o => o.outb) }
    : { ...hull, back: [], front: [], after: [], rig: mv.rig, ahead: k.faces([1, 0, 0]) > 0 };
  X.save(); if (e.facing === -1) X.scale(-1, 1);   // (it draws its own heading: undo drawUnit's mirror)
  if (!window._maskDraw) drawBoatWake(boatWake(e, e.x, e.y, h, animTick, S, L.rows ? pose : null), e, k, h, animTick);
  if (fishing && !L.trap && !window._maskDraw) drawBoatNet(k, m, t);   // (at a Fish Trap: the trap is the net)
  // the rocking (the wake and the net lie on the water: before it): lifted by its bob, turned about its waterline — a
  // roll shows as a turn seen end-on, a pitch seen side-on (the bow up: against the way it points on the screen)
  { const f = k.P(1, 0, 0), fl = Math.hypot(f[0], f[1]) || 1, side = f[0] / fl;
    X.translate(0, -rock.bob); X.rotate(rock.roll * (1 - Math.abs(side)) - rock.pitch * side); }
  paintParts(parts.under); X.save(); X.strokeStyle = '#000'; X.lineWidth = 2.2 / UNIT_SCALE; X.lineJoin = 'round'; parts.base(); X.restore(); paintParts(parts.back);
  const rampWalk = () => { if (ramper && !ramper.deck) drawBoatCargo(e, ramper.s, k, ramper.fd, ramper.walk); };
  // its crew: the villager aboard (garrison) as he looks — none, an empty boat waiting at its Dock
  // its crew: who is aboard (garrison) as they look — none, an empty boat waiting at its Dock; far ones first
  const idleT = ((animTick * VIL_RATE.idle + e.id * 0.37) % 1 + 1) % 1, dir = e.dir !== undefined ? e.dir : 7;
  // (hopping aboard: drawBoardHop draws them till they land; asked every frame, so it sees the boat empty first)
  const hopping = boatBoarding(e, animTick);
  // (one on a Barge's ramp: at his place along it — on the deck among the rest by depth; on the ramp or the ground, with the
  // ramp: behind the boat when its bow is the far end, over it all when the near)
  const onR = e.utype === 'barge' ? bargeOnRamp(e) : null; let ramper = null;
  const seats = boatAboard(e, L).map(s => ({ ...s, P: s.i || ferry ? m(s.at) : FP })).filter(s => { if (!onR || s.u.id !== onR.id) return true;
    const w = onR.inb ? lastStood.get(onR.id) : bargeLanding(e); let G = null;
    if (w && Math.hypot(w.x - e.x, w.y - e.y) < 5) { const o = k.P(...m([0, 0, 0])), a = k.P(...m([1, 0, 0])), b = k.P(...m([0, 0, 1])), p0 = mapToScreen(e.x, e.y), p1 = mapToScreen(w.x, w.y);
      const ax = a[0] - o[0], ay = a[1] - o[1], bx = b[0] - o[0], by = b[1] - o[1], dx = (p1.sx - p0.sx) / UNIT_SCALE, dy = (p1.sy - p0.sy) / UNIT_SCALE, det = ax * by - ay * bx;
      if (Math.abs(det) > 1e-6) G = [(dx * by - dy * bx) / det, 0, (ax * dy - ay * dx) / det]; }
    const q = bargeRampAt(onR.p, s.at, G), walk = isFootUnit(s.u.utype) ? { kind: 'walk', t: (onR.p * 6) % 1, opt: {} } : null;
    ramper = { s: { ...s, P: m(q.P) }, fd: onR.inb ? (L.fd + 4) % 8 : L.fd, walk, deck: q.deck, near: boatFitNear(k, { sd: 0, end: 1 }) };
    if (q.deck) { s.P = ramper.s.P; s.ramper = ramper; } return q.deck; }).sort((a, b) => k.depth(a.P[0], a.P[2]) - k.depth(b.P[0], b.P[2]) || a.i - b.i);
  // a fish coming up in the net to his hands (boatCatch): silver, wriggling, over the side — before him or behind him
  // by where it is (his back to the view, the net beyond him: it comes up behind him)
  const cu = fishing && !window._maskDraw ? boatCatch(e, t) : null, catchFish = cu == null ? null : (() => { const C = boatCatchAt(cu, boatHauler(L, cu, L.fd * Math.PI / 4)), q = m(C.p);
    return { behind: k.depth(q[0], q[2]) < k.depth(FP[0], FP[2]), draw(){ const c = k.P(...q), L = FISH_LEN * TILE_ART_PX;
      // (held across his hands, side-on along the gunwale — the boat's own length on the screen — wriggling)
      // (hanging from his fist: turned head down on the screen; thrown: end over end)
      const c1 = k.P(...m([C.p[0] + 1, C.p[1], C.p[2]])), ang = Math.atan2(c1[1] - c[1], c1[0] - c[0]), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
      const a = ang + C.hang * wrap(Math.PI / 2 - ang) + C.spin + C.wig * 0.35;
      X.save(); X.globalAlpha = C.fade; X.translate(c[0], c[1]); X.rotate(a); if (Math.abs(ang) > Math.PI / 2) X.scale(1, -1); drawFishSide(L); X.restore(); } }; })();
  if (catchFish && catchFish.behind) catchFish.draw();
  // (rowed: each oar's inboard length painted in among them by depth — before a rower nearer than it, after one beyond)
  if (ramper && !ramper.near) rampWalk();
  const inb = (parts.inb || []).slice().sort((a, b) => a.d - b.d); let ii = 0;
  const inbTo = d => { const run = []; while (ii < inb.length && inb[ii].d < d) run.push(inb[ii++]); if (run.length) paintParts(run); };
  const standFar = hull.stand.__far || (hull.stand.__far = hull.stand.filter(p => !p.near)), standNear = hull.stand.__near || (hull.stand.__near = hull.stand.filter(p => p.near));
  const seen = s => (s.at[0] > S.mast[0]) === parts.ahead, rig = parts.rig && parts.rig.length;
  for (const s of rig ? [...seats.filter(s => !seen(s)), null, ...seats.filter(seen)] : seats) { if (!s) { paintParts(standFar); paintParts(parts.rig); paintParts(standNear); continue; }   // (a Barge's stand, aft: under the mast that stands on it, with it among those aboard)
   
    inbTo(k.depth(s.P[0], s.P[2])); if (hopping.some(h => h.id === s.u.id)) continue;
    if (s.ramper) { drawBoatCargo(e, s, k, s.ramper.fd, s.ramper.walk); continue; }
    if (!isFootUnit(s.u.utype)) { drawBoatCargo(e, s, k, L.fd); continue; }   // (a horse, a ram, a cart, a sheep: stood on the deck)
    const u = s.u, rider = u.utype !== 'villager', fk = e.id * 16 + s.i;
    let f = fisher2D.get(fk); if (!f) fisher2D.set(fk, f = { id: -5e7 - fk, type: 'unit', utype: 'villager', path: [], facing: 1, hp: 1, carrying: 0, gatherX: -1, gatherY: -1, __ride: true });
    const mark = rider && !L.rows && u.target != null && MIL_IMPACT[u.utype] != null ? entitiesById.get(u.target) : null;   // (an archer turns to his mark)
    Object.assign(f, { lookId: u.id, utype: u.utype, team: e.team, female: !!u.female, x: e.x, y: e.y, dir: mark ? spriteDir(mark.x - e.x, mark.y - e.y) : s.i && !ferry ? dir : L.fd, target: rider ? u.target : null,
      __act: L.rows && (!s.i || ferry) ? { kind: 'row', t: boatRowT(e, t, moving), opt: { aft: ferry } } : rider ? { ...boatRiderAct(u, idleT), opt: {} } : L.laying ? { kind: 'build', t: boatLayT(e), opt: {} } : fishing ? { kind: 'haul', t: boatHaulT(e, t), opt: {} } : L.rows ? { kind: 'row', t: boatRowT(e, t, moving), opt: { aft: ferry } } : { kind: 'idle', t: idleT, opt: {} } });
    const sp = k.P(...s.P); X.save(); X.translate(sp[0], sp[1] - BOAT_CREW_UP); X.scale(BOAT_FISHER_K, BOAT_FISHER_K); drawPerson2D(f); X.restore(); }
  inbTo(Infinity); paintParts(parts.front); X.save(); X.strokeStyle = '#000'; X.lineWidth = 2.2 / UNIT_SCALE; X.lineJoin = 'round'; parts.skin(); X.restore(); paintParts(parts.over); if (ramper && ramper.near) rampWalk(); paintParts(parts.after);   // (the near oars last: out through their oarlocks over the rail's shields)
  // reaching down over the near side for the fish (boatCatchAt's water point nearer than he stands): his arms go out over
  // the gunwale, in front of the planking just drawn — painted again, arms alone, over it
  if (fishing && !window._maskDraw) { const u = boatHaulT(e, t), U = BOAT_CATCH_U, W = m(boatCatchAt(Math.min(u, U.grab - 1e-3), L.at).p);
    const f = fisher2D.get(e.id * 2);
    if (f && u > U.reach - 0.12 && u < U.lift && k.depth(W[0], W[2]) > k.depth(FP[0], FP[2])) { const sp = k.P(...FP);
      X.save(); X.translate(sp[0], sp[1] - BOAT_CREW_UP); X.scale(BOAT_FISHER_K, BOAT_FISHER_K); f.__armsOnly = true; drawPerson2D(f); f.__armsOnly = false; X.restore(); } }
  if (catchFish && !catchFish.behind) catchFish.draw();
  X.restore();
}
// The net out over the side (−z: its school's) while it fishes: a ring of cork floats bobbing on the water, the mesh
// faint between them, two lines from the gunwale (boat frame through m; projected by k; t: seconds). Under the boat.
function drawBoatNet(k, m, t){
  const [cx, cz] = BOAT_NET, R = 8, n = 9, fl = [];
  for (let i = 0; i < n; i++) { const a = -Math.PI * 0.35 + i / (n - 1) * Math.PI * 1.7 + Math.PI, bob = 0.6 * Math.sin(t * 2.1 + i * 1.3);
    const p = k.P(...m([cx + Math.cos(a) * R * 1.15, 0, cz + Math.sin(a) * R])); fl.push([p[0], p[1] - bob]); }
  X.save(); X.lineCap = 'round';
  X.strokeStyle = 'rgba(40,36,28,0.35)'; X.lineWidth = 0.6 / UNIT_SCALE; X.beginPath();   // (the mesh: a few lines across the ring)
  for (let i = 0; i < n; i++) { X.moveTo(...fl[i]); X.lineTo(...fl[(i + 3) % n]); }
  X.stroke();
  // the rope: from his hands at the gunwale, sagging down to the net's near floats
  const hd = k.P(...m(BOAT_HANDS)), sag = (q, f) => { const mx = (hd[0] + q[0]) / 2, my = (hd[1] + q[1]) / 2 + f; X.moveTo(...hd); X.quadraticCurveTo(mx, my, q[0], q[1]); };
  X.strokeStyle = '#5a4630'; X.lineWidth = 1.3 / UNIT_SCALE; X.beginPath(); sag(fl[0], 3); sag(fl[n - 1], 3); X.stroke();
  X.fillStyle = '#e0a84a'; X.strokeStyle = '#000'; X.lineWidth = 0.9 / UNIT_SCALE;
  for (const p of fl) { X.beginPath(); X.ellipse(p[0], p[1], 1.6, 1, 0, 0, Math.PI * 2); X.fill(); X.stroke(); }
  X.restore();
}
// (drawPerson2D paints a figure 5 px below its anchor (its ground on land); aboard, up again: on the floor, as the 3D's)
const fisher2D = new Map(), BOAT_CREW_UP = 5 * BOAT_FISHER_K;
function drawTradeCartBody(e){
  let a = cart2DState.get(e.id); if (!a) cart2DState.set(e.id, a = { px: e.x, py: e.y, stride: 0 });
  const rolling = isUnitMoving(e);
  if (!window._maskDraw) a.stride += Math.hypot(...walkedSince(a, e));
  // rolling creak — same cadence/counter as the ram
  if (rolling && !window._maskDraw && window.playSound) {
    let ck = Math.floor((animTick + e.id*7)/90);
    if (ramCreakCycles.get(e.id) !== ck) {
      if (ramCreakCycles.has(e.id) && (GAME_SPEED<4 || ck%2===0)) playSound('ram_creak', e.x, e.y);
      ramCreakCycles.set(e.id, ck);
    }
  }
  const t = a.stride / CART_STRIDE, ti = ((animTick * VIL_RATE.idle + (e.id || 0) * 0.37) % 1 + 1) % 1;
  const pose = rolling ? { load: e.carrying > 0, roll: 2 * Math.PI * t / 6, step: ((t % 1) + 1) % 1, tail: 0.35 * Math.sin(4 * Math.PI * t) }
    : { load: e.carrying > 0, roll: 2 * Math.PI * t / 6, tail: 0.7 * Math.sin(2 * Math.PI * ti) * Math.max(0, Math.sin(Math.PI * ti)) + 0.25 * Math.sin(6 * Math.PI * ti) };   // (a lazy swish, now and then a flick)
  // (cached by pose, snapped: the walk to PERSON_STEPS, the wheel to its spokes' repeat — a sixth of a turn — the tail)
  const Q = (v, n) => Math.round(v * n) / n, spoke = Math.PI / 3;
  if (pose.step != null) pose.step = Q(pose.step, PERSON_STEPS) % 1;
  pose.roll = Q((((pose.roll % spoke) + spoke) % spoke) / spoke, 8) * spoke; pose.tail = Q(pose.tail, 20);
  const dir = artTurn(e), key = [dir, pose.load ? 1 : 0, pose.step, pose.roll.toFixed(3), pose.tail, teamColor(e.team)].join('|');
  let parts = lruGet(cartCache, key);
  if (!parts) parts = lruSet(cartCache, key, cartRig2D(dir * Math.PI / 4, pose, teamColor(e.team)), 500);
  X.save(); if (e.facing === -1) X.scale(-1, 1); paintParts(parts); X.restore();   // (it draws its own heading: undo drawUnit's mirror)
}
// The cart's wreck: the rig's own (cartRig2D's wreck), with chips and dust as it breaks and the ox's blood under it
function drawTradeCartCorpse(c, sx, sy, age, alpha){
  if (!corpseImpactFxDone.has(c.id)) {
    corpseImpactFxDone.add(c.id);
    spawnParticles(c.x, c.y, '#c9a15e', 8, 0.04, 1.8);              // wood chips
    spawnParticles(c.x, c.y, 'rgba(140,120,90,0.7)', 5, 0.02, 1.8); // dust
  }
  if (age >= 580 && !corpseImpactFxDone.has(c.id+':thud')) {
    corpseImpactFxDone.add(c.id+':thud');
    spawnParticles(c.x, c.y, 'rgba(140,120,90,0.7)', 6, 0.03, 2.0); // bed hits the ground
  }
  const h = (c.dir !== undefined ? c.dir : 7) * Math.PI / 4, k = projKit(h);
  X.save(); X.globalAlpha = alpha;
  // the ox's blood, under its rolled body (a body-height to its side), spreading after it lands and drying brown
  const obp = Math.max(0, Math.min(1, (age - 840) / 2000));
  if (obp > 0) { const spread = 1 - (1 - obp) * (1 - obp), dry = Math.max(0, Math.min(1, (age - 8000) / 8000)), poolA = 0.6 * Math.min(1, obp * 3) * (1 - dry * 0.55);
    const at = k.P(1.32 * 22 - CART_RECENTER, 0, -13.8).map(v => v * UNIT_SCALE);
    X.fillStyle = 'rgba(' + Math.round(120 - 40 * dry) + ', ' + Math.round(25 * dry) + ', ' + Math.round(10 * dry) + ', ' + poolA.toFixed(3) + ')';
    X.beginPath(); X.ellipse(sx + at[0], sy + 3 + at[1], 8 * UNIT_SCALE * spread, 4 * UNIT_SCALE * spread, 0, 0, Math.PI * 2); X.fill(); }
  X.translate(sx, sy); X.scale(UNIT_SCALE, UNIT_SCALE);
  paintParts(cartRig2D(h, { load: (c.carrying || 0) > 0, wreck: { age, weathered: age >= CORPSE_SKEL } }, teamColor(c.team)));
  X.restore();
}

// Ground-shadow footprint per unit type, in TILE units: half-length along
// the body's facing and half-width across it. Radially-symmetric units set
// len==wid (facing then doesn't matter); elongated ones (mounts, bear) are
// longer along the body so their shadow stretches in profile and shortens
// head-on. Tuned so the humanoid footprint matches a 6×3-ish ellipse.
const UNIT_SHADOW = {
  villager:{len:0.17,wid:0.17}, militia:{len:0.18,wid:0.18},
  spearman:{len:0.18,wid:0.18}, archer:{len:0.18,wid:0.18},
  scout:{len:0.42,wid:0.19},    knight:{len:0.44,wid:0.21},
  bear:{len:0.34,wid:0.26},     sheep:{len:0.17,wid:0.17},     dragon:{len:1.2,wid:0.8},
  sheep_carcass:{len:0.22,wid:0.2},
  // Ram: big, elongated, and its wheels touch AT the anchor line (yoff),
  // unlike foot units whose feet sit ~6px above it. Goes through the same
  // rotated ground-oval path so its diagonal facings cast a tilted shadow.
  ram:{len:0.62,wid:0.34,yoff:1.5},
  trebuchet:{len:0.74*TREB_K/1.5,wid:0.42*TREB_K/1.5,yoff:1.5},   // (its base and wheels: trebParts ×TREB_K)
  tradecart:{len:0.7,wid:0.32,yoff:1.5}
};
// A unit drawn long (a body in WALK_BODY, or a rider): its shadow an oval along its heading over the whole body, centred
// between its front and back — the body the sim spaces it by (walkBody, js/pathfinding.js), so both views and the spacing
// agree. fwd: the oval's centre ahead of the anchor (tiles); len / wid: its half-axes. Foot units: UNIT_SHADOW.
// A floating hull's shadow is thrown along the light (SHADOW_CAST, as a building's) by its height over the water: straight
// under, the hull covers it (a walker's feet are small enough to show theirs). Tiles; [0, 0] on the land.
const BOAT_SHADOW_H = 0.55;
function unitShadowCast(e){ return isNavalUnit(e) ? [SHADOW_CAST[0] * BOAT_SHADOW_H, SHADOW_CAST[1] * BOAT_SHADOW_H] : [0, 0]; }
function bodyShadow(e){
  if (!WALK_BODY[e.utype] && !isMountedUnit(e.utype)) return null;
  const [f, b, w] = walkBody(e); return { fwd: (f - b) / 2, len: (f + b) / 2 * 0.85, wid: Math.max(0.2, w * 1.1) };   // (side-on, a narrower one read as a line)
}
// A grounded contact shadow: an oval lying on the iso ground plane,
// oriented to the unit's heading. Drawn by mapping the canvas into ground
// space (columns = the two iso tile axes, exactly toIso) then filling a
// rotated unit circle — so the 2:1 iso squash, the diagonal tilt, and the
// per-facing foreshortening all come from the projection, not hand-picked
// per-view ellipses. Origin nudged toward the lower-right, away from the
// upper-left light, matching the building shadows (buildingShadowPath).
function drawUnitShadow(e, sx, sy){
  let f = UNIT_SHADOW[e.utype] || {len:0.18, wid:0.18};
  let ta = e.faceAng !== undefined ? e.faceAng : isNavalUnit(e) ? boatLook(e).h : artTurn(e) * Math.PI / 4; // facing angle in TILE space (the dragon: its own smooth heading; a boat: its drawn hull — broadside to its school, fishing)
  X.save();
  X.fillStyle = SHADOW_FILL;
  // No horizontal nudge: units are small enough that the buildings' cast-
  // to-the-right offset reads as the shadow being off its feet rather than
  // as light direction — center it on the legs (origin x). Drop is per-type
  // (f.yoff): foot units' feet sit ~6px above the anchor, vehicles (ram)
  // contact the ground right at it. The ram's profile pose (dir 3/7 = W/E)
  // is drawn larger (RAM_PROFILE_K), riding its wheels a touch higher, so
  // its shadow tucks up to meet them.
  let yoff = f.yoff !== undefined ? f.yoff : 6;
  if(e.utype==='ram' && (e.dir===3 || e.dir===7)) yoff = -1.5;
  X.transform(HALF_TW, HALF_TH, -HALF_TW, HALF_TH, sx, sy + yoff);
  { const c = unitShadowCast(e); X.translate(c[0], c[1]); }
  X.rotate(ta);
  const bs = e.utype === 'dragon' ? null : bodyShadow(e);
  if (bs) { X.translate(bs.fwd, 0); X.scale(bs.len, bs.wid); }
  else X.scale(f.len, f.wid);
  X.beginPath(); X.arc(0, 0, 1, 0, Math.PI * 2); X.fill();
  X.restore();
}

// Walking THIS frame: a queued path, or the press-to-contact ring re-armed
// on this exact tick (js/logic.js).
function isUnitMoving(e){ return e.path.length>0 || e.pressWalk===tick; }
// For the drawing: a press-slide onto a target already in reach (the sim's cosmetic packing round a carcass) isn't a
// walk — the drawn work spot walks it in (villagerWorkSpot); counted, the two disagreed and the villager lurched in and
// out, its heading swinging, as the sheep fell. Viewer-only.
// Moving as drawn: on a path, pressing into reach this tick, or walked within DRAWN_SETTLE ticks (render.js's
// _walkedAt) — the sim stands a unit still a tick or three mid-walk (a path's end before its press into contact, a press
// waiting on a neighbour's body): read as stopped, it flicked into its work pose and back. (Walked: a worker nudged by its
// neighbours isn't walking.)
const DRAWN_SETTLE = T30(6);
function isDrawnMoving(e){
  // (a fighter in reach: its press steps are its strike's — not a butcher's: its press is the walk into its spot round the
  // carcass, a tile and more; read as standing, it slid there crouched)
  if (e.target && !e.task && inActionRange(e)) { const t = entitiesById.get(e.target); if (!t || t.utype !== 'sheep_carcass') return e.path.length > 0; }
  if (e.path.length > 0 || e.pressWalk === tick) return true;
  const w = typeof _walkedAt !== 'undefined' ? _walkedAt.get(e.id) : undefined;
  return w !== undefined && tick - w <= DRAWN_SETTLE;
}

// The ground a drawn animal covered since its last frame (a: its render state, px/py the spot last seen) → [mx, my];
// a jump of a tile or more — out of a garrison, a snap, a gallery treadmill stepping back — isn't walking: [0, 0].
function walkedSince(a, e){
  const mx = e.x - a.px, my = e.y - a.py; a.px = e.x; a.py = e.y;
  return mx * mx + my * my >= 1 ? [0, 0] : [mx, my];
}
// ---- The horse: one model and one gait for both views ----
// pov3d's horseKit shape (art px ×1.35: x forward, y down to the ground at 5, z across), posed by horseGait and
// projected at the unit's facing: heights 1:1 as the 2D art draws them (the rider sprite sits on it), the ground plane
// as the iso map. Each leg plants and keeps pace with the ground (a stride per 1.3 tiles walked, as the 3D view).
// Gaits in horseKit's leg order [hind −z, hind +z, fore −z, fore +z]: each leg plants (its hoof sliding back under the
// moving body) then lifts and swings forward. walk: four-beat, three feet down; gallop: the hinds then the fores in
// quick pairs, a long reach, the body rocking and the head pumping.
const HORSE_GAITS = {
  walk:   { ph: [0, 0.5, 0.25, 0.75], stance: 0.72, S: 2.4, lift: 2.3, bob: 0.35, nod: 0.05 },
  gallop: { ph: [0, 0.1, 0.48, 0.58], stance: 0.42, S: 4.6, lift: 4.2, bob: 1.3, nod: 0.16 },
};
function horseGait(kind, t){
  const G = HORSE_GAITS[kind], legs = G.ph.map(ph => { const u = ((t + ph) % 1 + 1) % 1;
    return u < G.stance ? [G.S * (1 - 2 * u / G.stance), 0] : [G.S * (-1 + 2 * (u - G.stance) / (1 - G.stance)), G.lift * Math.sin(Math.PI * (u - G.stance) / (1 - G.stance))]; });
  const c = Math.cos(2 * Math.PI * t * (kind === 'walk' ? 2 : 1));
  return { legs, bob: G.bob * (0.5 + 0.5 * c), nod: G.nod * c, tail: kind === 'gallop' ? 0.8 + 0.3 * c : 0.2 * c };
}
const HORSE_STRIDE = { walk: 0.62, gallop: 1.3 };                                     // ground per cycle, tiles (pov3d's MIL_STRIDE)
// [x, z, knee bend]: hocks back, knees forward. (2D stands them and the barrel a little wider than horseKit: head-on,
// the 3D's width read as a stick under the rider)
const HORSE_LEGS = [[-5.4, -3.1, -1.2], [-4.6, 3.1, -1.2], [4.6, -3.1, 1], [5.4, 3.1, 1]];
// coats as pov3d's HORSE_COAT (scout bay, knight white charger); legFar: the far pair, in the body's shade
const HORSE_PAL = { scout: { coat: '#8b5a2b', mane: '#3f2810', leg: '#6e4520', legFar: '#583718', muzzle: '#6e4520', hoof: '#241408', hoofFar: '#1a0e05', eye: '#141414' },
  knight: { coat: '#e9e6de', mane: '#9a948a', leg: '#b3ada1', legFar: '#948e83', muzzle: '#b8b2a6', hoof: '#241408', hoofFar: '#1a0e05', eye: '#141414' } };
const horse2DState = new Map();                                                    // (by id, as bear2D: a rollback's restored copy keeps its stride)
// The rider's seat in art px (x forward, up): where the 2D rider sprite's origin sits on the horse.
const HORSE_SEAT = [-2, 16];
// A grazing horse's ~11s cycle (both views' barracks yard): head up with a slow bob, then down to graze a few seconds,
// nibbling. neck/head: rotations about the withers and the poll (− lowers the nose); tail: its swing.
function horseGrazePose(sec, seed){
  const ph = ((sec + seed * 11) / 11) % 1, t = sec + seed * 11, ss = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  // (mostly eating: down ~70% of the cycle, a short look up now and then; a slow tug at the hay, not a fast nod)
  const graze = ss(0.12, 0.2, ph) - ss(0.86, 0.94, ph);
  return { neck: -1.05 * graze + 0.04 * graze * Math.sin(t * 3.6) + 0.04 * (1 - graze) * Math.sin(t * 0.9), head: -0.8 * graze, tail: 0.35 * Math.sin(t * 2.3 + seed * 6) };
}
// Paint a kit's parts (projKit): outlines far to near, then fills — see projKit's paint notes
// A parts list's paths, built once as Path2Ds (a cached pose's — personCache, horseCache, cartCache — is painted every
// frame; rebuilding its tubes' arcs was most of the cost): the outline, the silhouette, and each outlined part's fill
// (each its own: two parts' windings can oppose — the blade's tube and its flat face — and a shared nonzero fill
// cancels where they overlap); a part that paints itself, or lines its edge, stays live. null if a part's path can't
// be captured (it draws, not just traces).
function partsPaths(list){
  const cap = fn => { const P = new Path2D(), sv = X; X = P; try { fn(); return P; } catch (err) { return null; } finally { X = sv; } };
  const out = new Path2D(), all = [], runs = [];
  for (const pt of list) {
    if (!pt.outline) { const q = cap(pt.path); runs.push(q && !pt.line ? { col: pt.col, path: q } : { pt }); continue; }   // (a shade, a mark: its shape kept too)
    const q = cap(pt.path); if (!q) return null; all.push(q);
    if (!pt.merge) { const o = pt.strokePath ? cap(pt.strokePath) : q; if (!o) return null; out.addPath(o); }
    runs.push({ col: pt.col, path: q, line: pt.line });
  }
  return { out, all, runs, bare: runs.filter(r => !SHADES.has(r.pt ? r.pt.col : r.col)) };
}
// The shades on a body are about a pixel wide zoomed out past SHADE_ZOOM: left off there (paintParts: bare)
const SHADES = new Set([ART_SHADE, ART_HIDE, 'rgba(60,20,20,0.16)']), SHADE_ZOOM = 0.75;
// partTint: colours swapped as a list is painted ({ from: to }) — a person's own skin and hair over a pose everyone shares.
let partTint = null;
function paintParts(list, lw = 1){ if (!list.length) return; const TAU = Math.PI * 2, tint = partTint, col = c => tint && tint[c] || c;
  // (sorted, and its paths built on its second paint: a one-off list — a body falling — never pays for them)
  if (list.__pp === undefined) { list.sort((p, q) => p.d - q.d); if ((list.__n = (list.__n || 0) + 1) >= 2) list.__pp = partsPaths(list); }
  const pp = list.__pp;
  X.save(); X.lineJoin = 'round'; X.strokeStyle = '#000'; X.lineWidth = 2.2 * lw / UNIT_SCALE;
  // a silhouette pass (outlines, occluder masks, picking — not the 3D's billboards, which keep the colours) reads only
  // coverage: the outline, then every part (each its own fill: a shared one cancels where windings oppose)
  if (window._maskDraw && !window._povDraw) { X.fillStyle = '#000';
    if (pp) { X.stroke(pp.out); for (const q of pp.all) X.fill(q); X.restore(); return; }
    X.beginPath(); for (const pt of list) if (pt.outline) (pt.strokePath || pt.path)(); X.stroke();
    for (const pt of list) if (pt.outline) { X.beginPath(); pt.path(); X.fill(); } X.restore(); return; }
  // the plain outlines in one stroke; a merged part clips its own
  if (pp) X.stroke(pp.out); else { X.beginPath(); for (const pt of list) if (pt.outline && !pt.merge) (pt.strokePath || pt.path)(); X.stroke(); }
  for (const pt of list) if (pt.outline && pt.merge) { X.save(); for (const m of [].concat(pt.merge)) { X.beginPath(); X.rect(m.c[0] - 200, m.c[1] - 200, 400, 400); X.ellipse(m.c[0], m.c[1], m.r1, m.r2, m.rot, 0, TAU); X.clip('evenodd'); }
    X.beginPath(); (pt.strokePath || pt.path)(); X.stroke(); X.restore(); }
  X.lineWidth = 1.2 * lw / UNIT_SCALE;
  if (pp) { for (const r of ZOOM < SHADE_ZOOM && !window._povDraw ? pp.bare : pp.runs) { if (r.pt) { X.fillStyle = col(r.pt.col); X.beginPath(); r.pt.path(); X.fill(); if (r.pt.line) X.stroke(); } else { X.fillStyle = col(r.col); X.fill(r.path); if (r.line) X.stroke(r.path); } } }
  else for (const pt of list) { X.fillStyle = col(pt.col); X.beginPath(); pt.path(); X.fill(); if (pt.line) X.stroke(); }
  X.restore(); }
// A posed model projected into the 2D view at map heading h (rad) — the horse's and the sheep's shared kit. Parts are
// ellipsoids and tapered tubes in art px (forward, up, across; heights 1:1 as the 2D art draws them, the ground plane
// as the iso map), depth-sorted and painted as one silhouette: outlines far to near, then fills.
// xf (optional): a transform of the model's points before they're projected (a body rolling over as it falls)
// the 2D sheen of pov3d's SHINY colours: soft on steel, a brighter glint on gold
const SHINE_2D = { '#a8adb3': 'rgba(255,255,255,0.28)', '#c6cdd8': 'rgba(255,255,255,0.32)', '#b9bec6': 'rgba(255,255,255,0.3)', '#b8bfc6': 'rgba(255,255,255,0.3)',
  '#e8b90f': 'rgba(255,248,210,0.55)', '#d1a017': 'rgba(255,248,210,0.5)', '#c99815': 'rgba(255,248,210,0.5)', '#daa520': 'rgba(255,248,210,0.5)' };
function projKit(h, xf = null){
  const fx = Math.cos(h), fy = Math.sin(h), sx = -fy, sy = fx, R2 = Math.SQRT2, TAU = Math.PI * 2;
  // art px → screen px; depth: larger is nearer the viewer
  const P0 = (x, u, z) => [(x * (fx - fy) + z * (sx - sy)) / R2, (x * (fx + fy) + z * (sx + sy)) / (2 * R2) - u];
  const P = xf ? (x, u, z) => P0(...xf([x, u, z])) : P0;
  const depth = (x, z) => x * (fx + fy) + z * (sx + sy), dq = xf ? q => { const t = xf(q); return depth(t[0], t[2]); } : q => depth(q[0], q[2]);
  // how squarely a surface with normal n faces the viewer: the cosine to the screen axes' normal (> 0: seen at all)
  const ax_ = (fx - fy) / R2, az_ = (sx - sy) / R2, bx_ = (fx + fy) / (2 * R2), bz_ = (sx + sy) / (2 * R2), V = [-az_, ax_ * bz_ - az_ * bx_, ax_], VL = Math.hypot(...V);
  const faces = n => (V[0] * n[0] + V[1] * n[1] + V[2] * n[2]) / (VL * (Math.hypot(...n) || 1));
  const parts = [], add = (col, d, path, grp, outline = true) => { const pt = { col, d, path, grp, outline }; parts.push(pt); return pt; };
  // an ellipsoid: m(x,y,z) maps its local frame to art (fwd, up, across); radii in that frame
  const blob = (col, m, x, y, z, rx, ry, rz, grp, bias = 0, outline = true) => {
    const o = m(x, y, z), c = P(...o), ax = [m(x + rx, y, z), m(x, y + ry, z), m(x, y, z + rz)].map(q => { const v = P(...q); return [v[0] - c[0], v[1] - c[1]]; });
    let a = 0, b = 0, d = 0; for (const [u, v] of ax) { a += u * u; b += u * v; d += v * v; }
    const tr = (a + d) / 2, dd = Math.sqrt(((a - d) / 2) ** 2 + b * b), rot = 0.5 * Math.atan2(2 * b, a - d);
    const r1 = Math.sqrt(tr + dd), r2 = Math.sqrt(Math.max(0, tr - dd)), e = { c, r1, r2, rot, o };
    e.pt = add(col, dq(o) + bias, () => { X.moveTo(c[0] + r1 * Math.cos(rot), c[1] + r1 * Math.sin(rot)); X.ellipse(c[0], c[1], Math.max(0.4, r1), Math.max(0.4, r2), rot, 0, TAU); }, grp, outline);
    // steel and gold catch the light (pov3d's SHINY): a soft dab toward the upper-left, riding its part's depth
    const sh = SHINE_2D[col];
    if (sh && r2 > 0.6) { const pt = e.pt, hr = 0.34 * Math.min(r1, r2), hx = c[0] - 0.3 * r1, hy = c[1] - 0.38 * r2;
      parts.push({ col: sh, get d(){ return pt.d + 0.0005; }, grp, outline: false, path: () => { X.moveTo(hx + hr, hy); X.ellipse(hx, hy, hr * 1.15, hr, -0.5, 0, TAU); } }); }
    return e; };
  // a tube through 2..3 art points: radius r (art px, one per point to taper), round caps, straight segments
  const tube = (col, pts, r, grp, bias = 0) => { const sp = pts.map(q => P(...q)), rs = pts.map((_, i) => Array.isArray(r) ? r[i] : r);
    const dAvg = pts.reduce((t, q) => t + dq(q), 0) / pts.length;
    return add(col, dAvg + bias, () => { for (let i = 0; i < sp.length; i++) { X.moveTo(sp[i][0] + rs[i], sp[i][1]); X.arc(sp[i][0], sp[i][1], rs[i], 0, TAU); }
      for (let i = 0; i + 1 < sp.length; i++) { const [x0, y0] = sp[i], [x1, y1] = sp[i + 1], l = Math.hypot(x1 - x0, y1 - y0) || 1e-6, nx = -(y1 - y0) / l, ny = (x1 - x0) / l, r0 = rs[i], r1 = rs[i + 1];
        // (wound as the caps are, so the overlaps fill solid)
        const q = [[x0 + nx * r0, y0 + ny * r0], [x1 + nx * r1, y1 + ny * r1], [x1 - nx * r1, y1 - ny * r1], [x0 - nx * r0, y0 - ny * r0]]; let ar = 0; for (let j = 0; j < 4; j++) ar += q[j][0] * q[(j + 1) % 4][1] - q[(j + 1) % 4][0] * q[j][1];
        const qq = ar < 0 ? q.reverse() : q; X.moveTo(...qq[0]); for (let j = 1; j < 4; j++) X.lineTo(...qq[j]); X.closePath(); } }, grp); };
  // paint: pt.merge (an ellipse from blob) — no outline inside it, the part grows out of it; pt.line — its own thin
  // line over what's behind; pt.strokePath — its outline's shape when its fill is cut (a hole); lw: outline weight (×, for contexts not under UNIT_SCALE)
  const paint = paintParts;
  return { P, depth, faces, view: V.map(v => v / VL), parts, add, blob, tube, paint, ID: (x, y, z) => [x, y, z] };
}
// The horse, posed and projected at map heading h (rad). gait: horseGait's { legs, bob, nod, tail }; C: a HORSE_PAL
// palette; graze: { neck, head } (horseGrazePose); lw: outline weight (×, for contexts not under UNIT_SCALE). Returns
// { back, front, seat }: painters in a frame with the ground under the horse at (0,0) — back the whole horse when nothing
// is nearer than its saddle, else the neck and head go in front (over a rider) — and seat, the saddle point in that frame.
function horseRig2D(h, gait, C, tc, graze, lw = 1, xf = null){ return artHorseRig2D(h, gait, C, tc, graze, lw, xf, !graze);
}
// A cavalry unit's mount: its gallop (a stride per 1.3 tiles walked), or standing with a slow nod and tail swish.
// Returns { back, front, seat } in drawUnit's (possibly mirrored) frame, the ground at y 5; a corpse keeps its pose.
const horseCache = new Map();
function horse2D(e, tc){
  let S = horse2DState.get(e.id); if (!S) horse2DState.set(e.id, S = { px: e.x, py: e.y, stride: 0 });
  if (!window._maskDraw) S.stride += Math.hypot(...walkedSince(S, e));
  // (the gallop's phase snaps to PERSON_STEPS, the idle sway to 16 steps: each pose built once, cached by its key)
  const q = (v, n) => Math.round(v * n) / n, moving = isUnitMoving(e);
  const ph = moving ? (Math.round(((S.stride / HORSE_STRIDE.gallop) % 1 + 1) % 1 * PERSON_STEPS) % PERSON_STEPS) / PERSON_STEPS : 0;
  const nod = moving ? 0 : q(Math.sin(animTick * 0.05 + e.id), 8) * 0.06, tail = moving ? 0 : q(Math.sin(animTick * 0.08 + e.id), 8) * 0.25;
  const key = [e.utype, artTurn(e), tc, moving ? 'g' + ph : nod + ',' + tail].join('|');
  let rig = lruGet(horseCache, key);
  if (!rig) { const gait = moving ? horseGait('gallop', ph) : { legs: [[0, 0], [0, 0], [0, 0], [0, 0]], bob: 0, nod, tail };
    rig = horseRig2D(artTurn(e) * Math.PI / 4, gait, HORSE_PAL[e.utype] || HORSE_PAL.scout, tc, null); rig.gait = gait;
    lruSet(horseCache, key, rig, 300); }
  const gait = rig.gait, m = e.facing === -1 ? -1 : 1;
  const at = f => f && (() => { X.save(); X.scale(m, 1); X.translate(0, 5); f(); X.restore(); });   // (it draws its own heading: undo drawUnit's mirror)
  return { back: at(rig.back), front: at(rig.front), body: at(rig.body), head: at(rig.head), frontHead: rig.frontHead, hind: rig.hind, seat: [rig.seat[0] * m, rig.seat[1] + 5], gait };
}
// A dropped weapon or shield (pov3d's droppedItem): built upright on its base, it leaves the hand at `from` (art px),
// tips over sideways toward `fall` (world-style: x fwd, y up, z across) as it falls — accelerating — spins a little in
// the air, clatters with a bounce and lies flat, `travel` tiles out. Returns a point mapping: the item's own frame
// (art px, y down from its base) → art px in the unit's frame.
function dropXf(age, from, fall = [0.3, 0, 0.95], travel = 0.24){
  const u = Math.max(0, Math.min(1, (age - 120) / 560)), bounce = age > 680 && age < 920 ? 1 - 0.07 * Math.sin((age - 680) / 240 * Math.PI) : 1;
  const ax = [fall[2], 0, -fall[0]], al = Math.hypot(...ax), n = ax.map(v => v / al), a = (Math.PI / 2) * u ** 1.5 * bounce, sp = 0.9 * u;
  const rot = (v, k, t) => { const c = Math.cos(t), s = Math.sin(t), d = k[0] * v[0] + k[1] * v[1] + k[2] * v[2], cr = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
    return v.map((vi, i) => vi * c + cr[i] * s + k[i] * d * (1 - c)); };
  const T = HORSE_TILE, base = [from[0] + fall[0] * travel * T * u, from[1] + (4.1 - from[1]) * u * u - 0.1 * T * 4 * u * (1 - u), from[2] + fall[2] * travel * T * u];
  return q => { const w = rot(rot([q[0], -q[1], q[2]], n, a), [0, 1, 0], sp); return [base[0] + w[0], base[1] - w[1], base[2] + w[2]]; };
}
// A dead rider's horse (pov3d's cavalryFrame die): it stumbles — nose down, the fore legs buckling — then rolls onto
// its −z flank, accelerating, with a bounce as it lands and a last kick. age: ms since the death. A painter in
// drawUnit's frame (the ground at y 5), as horse2D's.
const HORSE_TILE = HALF_TW * Math.SQRT2 / UNIT_SCALE;                           // art px per tile (pov3d's ax: tiles ↔ art px)
function horseDeath2D(e, age, tc){
  const cl = v => Math.max(0, Math.min(1, v)), st = easeC(age / 300), u = cl((age - 250) / 550);
  let rot = (Math.PI / 2.1) * u * u; if (age > 800 && age < 1100) rot *= 1 + 0.07 * Math.sin((age - 800) / 300 * Math.PI);
  const kick = age > 900 && age < 1700 ? Math.max(0, Math.sin((age - 900) / 110 * Math.PI)) * (1 - (age - 900) / 800) : 0;
  const gait = { legs: [0, 1, 2, 3].map(i => i < 2 ? [-2.2 * u, 1.4 * kick * (i ? 0.6 : 1)] : [-1.8 * st * (1 - u) + 2.2 * u, 1.8 * st * (1 - u)]), bob: -1.4 * st * (1 - u) - 0.8 * u, nod: 0.5 * st, tail: 0.4 * kick };
  // (three's rotation.set(−rot, 0, pitch): the pitch nose-down first, then the roll about the long axis; lifted onto its flank)
  const pa = -0.2 * st * (1 - u), cp = Math.cos(pa), sp = Math.sin(pa), cr = Math.cos(-rot), sr = Math.sin(-rot), lift = 0.12 * HORSE_TILE * Math.sin(Math.min(rot, Math.PI / 2));
  const xf = ([x, y, z]) => { const x1 = x * cp - y * sp, y1 = x * sp + y * cp; return [x1, y1 * cr - z * sr + lift, y1 * sr + z * cr]; };
  const rig = horseRig2D((e.dir || 0) * Math.PI / 4, gait, HORSE_PAL[e.utype] || HORSE_PAL.scout, tc, null, 1, xf), m = e.facing === -1 ? -1 : 1;
  return () => { X.save(); X.scale(m, 1); X.translate(0, 5); rig.back(); if (rig.front) rig.front(); X.restore(); };
}
// ---- The sheep: one model and one animation for both views ----
// pov3d's sheepModel (tiles: x forward, y up, z across), posed by sheepAnim — set on the model by the 3D view, projected
// at the sheep's heading by the 2D view (projKit). A trot that keeps pace with the ground (half the cycle a foot is
// planted), breathing and a slow look round at rest; grazing, the head goes down and chews.
// (the legs hang from high inside the fleece — hipY/leg — so the stride's swing reads under it; L, the stride's
// reach, matches the leg so a planted foot keeps pace with the ground)
const SHEEP = { A: 0.55, L: 0.2, lift: 0.03, bob: 0.01, cy: 0.27, wool: '#f2eddd', face: '#3f3b34', ear: '#4d4940', legCol: '#3d3a35', hoof: '#1e1b16',
  hips: [[-0.11, -0.075], [-0.11, 0.075], [0.1, -0.07], [0.1, 0.07]], hipY: 0.21, leg: 0.2, legPhase: [0, 0.5, 0.25, 0.75].map(f => f * 2 * Math.PI) };
// the wool on its head, in its owner's colour, both views: [x, y, z, r] from the head's middle
const SHEEP_TUFT = [[-0.02, 0.142, 0, 0.062], [0.018, 0.122, -0.04, 0.046], [0.018, 0.122, 0.04, 0.046], [-0.058, 0.118, -0.038, 0.048], [-0.058, 0.118, 0.038, 0.048]];
// a: per-sheep state (gait, phase, graze); moved: tiles walked since the last frame; clk: the authored-tick clock.
// Returns { bob, breath, neck (nod, − lowers), look (turn), legs: [{ ang, up }] (hind −z, hind +z, fore −z, fore +z) }.
function sheepAnim(e, a, dt, moved, clk){
  const C = SHEEP, idp = e.id || 0;
  a.gait = (a.gait || 0) + ((moved > 1e-4 ? 1 : 0) - (a.gait || 0)) * Math.min(1, dt * 8);
  a.phase = (a.phase || 0) + moved / (4 * C.L * Math.sin(C.A)) * 2 * Math.PI;
  a.graze = (a.graze || 0) + ((e.eatingGrass ? 1 : 0) - (a.graze || 0)) * Math.min(1, dt * 4);
  const look = 0.35 * Math.sin(clk * 0.013 + idp) ** 3 * (1 - a.gait);                 // now and then a slow look round
  // each leg: half the cycle planted, its foot sweeping back at an even pace, half swinging forward through the air
  const legs = C.legPhase.map(lp => { const q = (((a.phase + lp - Math.PI / 2) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    let x, up = 0; if (q < Math.PI) x = 1 - 2 * q / Math.PI; else { const u = q / Math.PI - 1; x = -Math.cos(u * Math.PI); up = Math.sin(u * Math.PI); }
    return { ang: Math.asin(Math.sin(C.A) * x) * a.gait, up: C.lift * up * a.gait }; });
  return { bob: C.bob * Math.abs(Math.sin(2 * a.phase)) * a.gait, breath: Math.sin(clk * 0.06 + idp) * 0.015 * (1 - a.gait),
    neck: -0.95 * a.graze + Math.sin(clk * 0.12) * 0.04 * a.graze, look: look * (1 - a.graze),   // (grazing: a slow tug at the grass, every ~1.7 s — a faster nod read as the head shaking)
    legs };
}
const sheep2DState = new Map();
// The 2D sheep: sheepModel projected at its smoothed course (as the bear: the tile path's turns averaged over ~1.5 tiles
// walked, so it doesn't swing at each corner), turning at a sheep's pace; standing, it keeps its heading.
// Dead (sheep_carcass, the same entity): it rolls onto its side and lies with the heading it died with (pov3d's
// deathPose), then is eaten down as it's harvested (harvestPose): the legs go first, then the wool, the side facing up
// first, until only the bones are left (sheepBones).
const SHEEP_DEAD_HALF = 0.19;                                                          // (pov3d's DEAD_HALF: tiles it lifts as it rolls onto its side)
function drawSheep2D(e){
  let a = sheep2DState.get(e.id); if (!a) sheep2DState.set(e.id, a = { px: e.x, py: e.y, hd: (e.dir || 0) * Math.PI / 4 });
  const dead = e.utype === 'sheep_carcass';
  if (dead) { const now = artNow(); a.deadAt = a.deadAt || (a.P ? now : now - 2000);   // (seen already dead: lying)
    const age = Math.max(0, now - a.deadAt), p = Math.min(1, age / 600);
    a.rot = (Math.PI / 2.1) * p * p * (age > 600 && age < 900 ? 1 + 0.07 * Math.sin((age - 600) / 300 * Math.PI) : 1);   // accelerating, an impact recoil
    a.P = { bob: 0, breath: 0, neck: -0.35 * p, look: 0, legs: [0, 1, 2, 3].map(i => ({ ang: (i < 2 ? -0.45 : 0.45) * p, up: 0 })) }; }
  else if (!window._maskDraw || !a.P) {
    const now = artNow(), dt = a.last ? Math.min(0.25, Math.max(0, now - a.last) / 1000) : 1 / 60; a.last = now;
    const [mx, my] = walkedSince(a, e), moved = Math.hypot(mx, my);
    if (moved > 1e-4) { const c = Math.min(1, moved / 1.5), ux = mx / moved, uy = my / moved; a.cx = (a.cx ?? ux) + (ux - (a.cx ?? ux)) * c; a.cy = (a.cy ?? uy) + (uy - (a.cy ?? uy)) * c; }
    if (isUnitMoving(e)) a.walkT = now;
    if (now - (a.walkT || -1e9) < 400 && a.cx !== undefined) { const want = Math.atan2(a.cy, a.cx); a.hd += Math.atan2(Math.sin(want - a.hd), Math.cos(want - a.hd)) * Math.min(1, dt * 6); }
    a.P = sheepAnim(e, a, dt, moved, animTick);
  }
  return artSheep2D(e, a, dead);
}
// The harvested sheep's bones (pov3d's sheepBones), in the body frame bd and the neck frame nk (tiles): the fewest that
// read — a spine, two fat ribs arching up over it once it lies on its side (+z up), a big skull with big sockets
function sheepBones2D(k, bd, nk){
  const S = (bd(1, 0, 0)[0] - bd(0, 0, 0)[0]);
  k.tube(BONE, [bd(-0.16, 0.3, 0), bd(0.15, 0.31, 0)], 0.026 * S, 'body');
  for (const x of [-0.07, 0.06]) k.tube(BONE, Array.from({ length: 9 }, (_, i) => { const a = i / 8 * Math.PI; return bd(x, 0.3 + 0.1 * Math.cos(a), 0.1 * Math.sin(a)); }), 0.026 * S, 'body');
  const sk = k.blob(BONE, nk, 0.12, 0.04, 0, 0.095, 0.1, 0.08, 'head'); k.blob(BONE, nk, 0.21, 0.01, 0, 0.05, 0.045, 0.045, 'head');
  for (const z of [-1, 1]) k.blob(BONE_HOLE, nk, 0.17, 0.07, z * 0.045, 0.03, 0.03, 0.03, 'head', 0, false).pt.d = sk.pt.d + 0.001;
}
// ---- The villager: pov3d's human() projected at its heading ----
// (one piece, as the 3D: a single outer outline, no lines inside it — inner lines carved it into a muscled look)
// The same build (art px: x forward, y down to the ground at 5, z across) and the same poses as the 3D view: two-bone
// legs knee-forward, the torso (or the dress, a lathe) turning at the hips, the head at the neck, two-bone arms with a
// puffed sleeve, hair. Walk and idle are shared (villagerWalkPose / villagerIdlePose).
// Every villager's straw hat, both views (art px in the head's frame, its middle at −14): brim [radius, y, how far its edge
// droops], crown [radius, y] from the band up, tip: tilted back off the eyes. Under a load: level, the crown pressed flat.
const STRAW_HAT = { col: '#ecca6a', band: '#b98f3c', bandH: 1, tip: 0.36, brim: [6.7, -15.9, 0.7], crown: [[3.9, -16.4], [3.6, -17.9], [2.8, -19.2], [1.5, -19.8]] };
const STRAW_HAT_LADEN = { ...STRAW_HAT, tip: 0, crown: [[3.9, -16.4], [3.8, -17.6], [3.2, -18.3]] };
const HUMAN_COL = { skin: '#edc9a0', hair: '#b58e3d', leg: '#5b3a1e', boot: '#3a2412' };
const VIL_STRIDE = 2.6;                                                                // art px of foot travel
// walk: each foot half the cycle planted, sweeping back, half swinging forward with a lift; the arms swing opposite the
// legs; the body bobs twice a stride. Returns { feet: [[x, lift] ×2], hands, bob } (sides −z, +z).
function villagerWalkPose(t){
  const leg = ph => { const u = ((ph % 1) + 1) % 1;
    return u < 0.5 ? [VIL_STRIDE * (1 - 4 * u), 0] : [VIL_STRIDE * (-1 + 4 * (u - 0.5)), 1.6 * Math.sin((u - 0.5) * 2 * Math.PI)]; };
  const L = leg(t), R = leg(t + 0.5), bob = 0.55 * Math.abs(Math.cos(2 * Math.PI * t));
  const arm = (fx, s) => [1 - fx * 0.9, -2.6 + Math.abs(fx) * 0.25, s * 5.6];
  return { feet: [L, R], hands: [arm(L[0], -1), arm(R[0], 1)], bob };
}
// idle: the weight rolling, a breath, a slow look round
function villagerIdlePose(t){
  const b = Math.sin(2 * Math.PI * t), br = 0.5 + 0.5 * Math.sin(8 * Math.PI * t);
  return { hands: [[1 + 0.3 * b, -2.4 - 0.2 * br, -5.6], [1 - 0.3 * b, -2.4 - 0.2 * br, 5.6]], torso: { yaw: 0.06 * b, lean: 0.02, dip: 0.25 * br }, headYaw: 0.5 * Math.sin(2 * Math.PI * t + 0.6), feet: [[0.4, 0], [-0.3, 0]] };
}
// ---- The villager's work: actions and poses, both views (pov3d builds them in the round, the 2D projects them) ----
// Poses: art px (x forward, y down, z across, +z the tool side), from a phase t in [0,1): { hands: [−z, +z], torso
// { yaw, lean, dip }, headYaw, feet, and the tool's grip / dir (world-style, y up) / edge }.
const easeC = u => (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, u)))) / 2;
const lerpV = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
// Swings hold near the handle's end (the lower hand at the butt): the head rides a wider, faster arc, a real power swing.
const GRIP_OUT = 3.6;
// Work cycles in cycles per authored tick (aTick, 30/s): the 3D swings
// run slower and fuller than the 2D jab.
const VIL_RATE = { split: 0.021, chop: 0.022, saw: 0.034, mine: 0.021, build: 0.03, repair: 0.034, farm: 0.019, plow: 0.03, forage: 0.019, butcher: 0.036, fight: 0.042, idle: 0.0085 };
// a work cycle's phase on the clock clk (authored ticks: pov3d's aTick, the 2D's animTick), each villager offset
const villagerWorkPhase = (e, k, clk) => { const r = clk * VIL_RATE[k] + e.id * 0.37; return ((r % 1) + 1) % 1; };
// The axe lands as the chop's phase wraps (as the 3D's updateTreeHits): chips off the bark, and the tree it bit jolts
// (treeHits2D: tile → the blow's art time and the side it leans to; drawTreeEntity shakes it). Viewer-only.
const _chopPh2D = new Map(), treeHits2D = new Map();
function chopBlow2D(e, t){
  const last = _chopPh2D.get(e.id); _chopPh2D.set(e.id, t);
  if (last == null || t >= last || window._maskDraw || !(e.gatherX >= 0)) return;
  const dx = e.gatherX - e.x, dy = e.gatherY - e.y;
  treeHits2D.set(e.gatherX + ',' + e.gatherY, { at: artNow(), side: (dx - dy) >= 0 ? 1 : -1 });   // (away from the chopper, on screen)
  spawnParticles(e.gatherX + 0.5 - dx * 0.25, e.gatherY + 0.5 - dy * 0.25, '#c9a15e', 5, 0.035, 1.6);
}
const WALK_TILES = { walk: 0.62, carry: 0.62, barrow: 0.66, plow: 0.5, flee: 1.0 }; // ground covered per stride cycle

// chop: a horizontal sweep (how a real axe fells a trunk) — wound back and a
// little up behind the tool-side shoulder, then whipped round through the
// front to strike at waist height, slightly downhill; the torso twists with
// it. yaw φ: 0 = straight ahead, + = round to the tool side (+z), behind at ~115°.
const CHOP_R = 8.6;
// The lower fist sits ON the handle, a fist's width below the upper one toward
// the butt (dir: world-style, y up; art y runs down).
const onHandle = (grip, dir, d = 2.2) => { const L = Math.hypot(...dir); return [grip[0] - dir[0] / L * d, grip[1] + dir[1] / L * d, grip[2] - dir[2] / L * d]; };
function chopYaw(t){ // 70% slow wind-up to 140°, 30% fast strike round to −20°
  return t < 0.7 ? -20 + 160 * (1 - Math.cos(Math.PI * t / 0.7)) / 2 : 140 - 160 * Math.pow((t - 0.7) / 0.3, 1.6);
}
// The whole body chops: feet planted apart, lead foot forward; the torso
// winds back toward the tool side (weight on the back foot, leaning back),
// then unwinds hard through the front (weight onto the lead foot, leaning
// into the cut, a small dip at impact); the head counter-turns to keep the
// eyes on the trunk.
function chopPose(t){
  const f = chopYaw(t) * Math.PI / 180, c = Math.cos(f), s = Math.sin(f);
  const wind = Math.max(0, s), strike = t >= 0.7 ? (t - 0.7) / 0.3 : 0;
  const y = -8 - 2.2 * wind;                                                              // raised a little in the wind-up
  const grip = [CHOP_R * c, y, CHOP_R * s], dir = [c, -0.18 + 0.7 * wind, s], low = onHandle(grip, dir);
  const yaw = -0.85 * Math.max(-0.35, Math.min(2.45, f));                                // a big twist with the swing (+z side = back)
  const lean = -0.16 * wind + 0.26 * Math.sin(Math.PI * Math.min(1, strike * 1.2));
  const dip = 1.1 * Math.max(0, Math.sin(Math.PI * (strike - 0.55) / 0.45));
  return { hands: [low, grip], dir, edge: [s, 0, -c], grip,
    torso: { yaw, lean, dip }, headYaw: -yaw * 0.85, feet: [[1.6 + 0.4 * strike, 0], [-1.4, 0.25 * wind]] };
}
// Overhead strike (mine / build): the hands ride an arc in a plane out on the
// tool side (clear of the head) — raised back over the shoulder with the body
// arching back, then driven down to the ground ahead, bending over into it
// with a knee dip. θ: degrees above horizontal.
// Overhead power swing, straight down the middle (mine, build): both fists on
// the handle on the body's centre line (so neither arm crosses the body), the
// hands riding an arc in front of the face from overhead — the tool cocked
// back over the head — down to the blow ahead; the body arches back as it's
// raised and bends into the blow with a knee dip. θ: the hands' arc angle,
// φ: the handle's (it leads the arc by `cock` at the top, `lead` at the blow).
function overheadPose(t, { top, low, R, cock, lead, split = 0.6 }){
  const raise = t < split ? easeC(t / split) : 1 - Math.pow((t - split) / (1 - split), 1.7), strike = t >= split ? (t - split) / (1 - split) : 0;
  const th = (low + (top - low) * raise) * Math.PI / 180, ph = th + (lead + (cock - lead) * raise) * Math.PI / 180;
  const d = [Math.cos(ph), Math.sin(ph), 0], grip = [1.5 + R * Math.cos(th), -9.5 - R * Math.sin(th), 0];
  const butt = [grip[0] - d[0] * 2.2, grip[1] + d[1] * 2.2, 0];
  const lean = -0.18 * raise + 0.4 * Math.sin(Math.PI * Math.min(1, strike * 1.15) / 2) * (1 - Math.max(0, strike - 0.85) * 3);
  return { hands: [butt, grip], grip, dir: d, edge: [Math.sin(ph), -Math.cos(ph), 0],
    torso: { yaw: 0, lean, dip: 1.4 * Math.max(0, Math.sin(Math.PI * (strike - 0.5) / 0.5)) }, headYaw: 0, feet: [[1.8, 0], [-1.4, 0]] };
}
const minePose = t => overheadPose(t, { top: 74, low: -26, R: 6.8, cock: 40, lead: -12 });   // the point driven down into the rock
const splitPose = t => overheadPose(t, { top: 70, low: -30, R: 10, cock: 40, lead: -14 });  // a felled trunk: the axe brought straight down onto it
const buildPose = t => overheadPose(t, { top: 62, low: -8, R: 7.4, cock: 34, lead: 8, split: 0.55 }); // the handle level at the blow: the face lands flat on the post
// Scythe: the blade always points the same way — toward the cutting side,
// square to the snath (it never flips). It mows on one stroke only, swept
// from the tool side across the front with the blade skimming the ground
// (45% of the cycle), then carried back empty and a little lifted.
function mowPose(t){
  const cut = t < 0.45, u = cut ? t / 0.45 : (t - 0.45) / 0.55, ease = (1 - Math.cos(Math.PI * u)) / 2;
  const f = (cut ? 62 - 124 * ease : -62 + 124 * ease) * Math.PI / 180, c = Math.cos(f), sn = Math.sin(f);
  const lift = cut ? 0 : 1.6 * Math.sin(Math.PI * u);
  const grip = [7.6 * c, -5.2 - lift, 7.6 * sn], dir = [c, -0.9 + lift * 0.12, sn], low = onHandle(grip, dir);
  return { hands: [low, grip], dir, edge: [sn, 0, -c], grip, torso: { yaw: -0.85 * f, lean: 0.12, dip: cut ? 0.4 : 0.2 }, headYaw: 0.6 * f, feet: [[1, 0], [-1, 0]] };
}
// Bow saw, felling: laid on its side against the trunk — the blade level at
// the waist SAW_X ahead, teeth into the bark, the frame tipped back toward
// the villager (SAW_TIP from flat, so the arch clears his body) — stroked side
// to side along the blade, both hands on the middle of the bow.
const SAW_X = 14.5, SAW_Z = 12.2, SAW_Y = -6, SAW_TIP = 1.35; // the saw's near end at z = SAW_Z − 4 (art px)
function sawPose(t){ const off = 3 * Math.sin(2 * Math.PI * t);
  // both fists round the frame's top bar (bowSaw: 6.5px above the blade), either side of its middle
  const bow = 6.4, bx = SAW_X - Math.sin(SAW_TIP) * bow, by = SAW_Y - Math.cos(SAW_TIP) * bow;
  return { off, hands: [[bx, by, SAW_Z - 12.7 - off], [bx, by, SAW_Z - 10.3 - off]], torso: { yaw: 0.1 * off - 0.15, lean: 0.2, dip: 0.5 }, feet: [[1.6, 0], [-1.2, 0]] }; }
// forage: one hand at a time reaches into the bush, plucks (a small tug) and
// drops the berry into the other, cupped at the belly; the hands trade each pick.
const FORAGE_REACH = [[9.4, -4.6, -2.4], [9.8, -6.8, 2.6]];
function foragePose(t){
  const s = t < 0.5 ? 1 : -1, u = (t % 0.5) / 0.5, i = s > 0 ? 1 : 0;
  const e = u < 0.45 ? easeC(u / 0.45) : u < 0.6 ? 1 - 0.1 * (u - 0.45) / 0.15 : 0.9 * (1 - easeC((u - 0.6) / 0.4));
  const hands = [];
  hands[i] = lerpV([6.3, -7.6, s * 1.2], FORAGE_REACH[i], e);
  hands[1 - i] = [6.6, -6.2, -s * 1];                                                       // cupped, catching
  return { hands, berry: u > 0.5 && u < 0.95 ? hands[i] : null, torso: { yaw: -0.14 * s * e, lean: 0.16 + 0.14 * e, dip: 0.3 }, headYaw: 0.1 * s * e, feet: [[1, 0], [-0.6, 0]] };
}
// haul: a fishing ship's fisherman at his net (both views), on the catch's beat (boatHaulT: one fish a beat, boatBeat).
// One slow, continuous round: he leans out and reaches down over the side; takes the fish by the tail; straightens with it;
// turns his whole body round to the heap — torso, head and a step of his feet — and bends to lay it there; then turns
// back to the side for the next. Keyframes on boatCatchAt's beats, eased between.
// (hold: lifted to his chest; through his eyes (eye), held out low at arm's length, fists closed on its tail — in view below his line of sight, never across it)
const HAUL_KEYS = [false, true].map(eye => { const U = BOAT_CATCH_U, T = BOAT_CATCH_TURN;   // (round toward the stern, the heap)
  const rest = [[7, -7.5, -2], [7, -7.5, 2]], reach = [[12, -1.5, -1.6], [12, -1.5, 1.6]], hold = eye ? [[13.5, -6.5, -1.3], [13.5, -6.5, 1.3]] : [[8.5, -8.5, -0.8], [8.5, -8.5, 0.8]], lay = [[15, -3.5, -0.8], [15, -3.5, 0.8]];   // (lay: bent right over, reaching to the heap)
  // (through his eyes, his elbows set too: out wide holding it, the forearms in from the sides — his fists round the fish)
  const el = (x, y, z) => eye ? [[x, y, -z], [x, y, z]] : null, eR = el(2.5, -5.5, 5.5), eD = el(7, -4, 5), eH = el(8, -5.5, 7), eL = el(9, -6, 5);
  return [{ t: 0, h: rest, e: eR, lean: 0.25, yaw: 0 }, { t: U.reach, h: reach, e: eD, lean: 0.85, yaw: 0 }, { t: U.grab, h: reach, e: eD, lean: 0.85, yaw: 0 },
    { t: U.lift, h: hold, e: eH, lean: 0.15, yaw: 0 }, { t: U.swing, h: hold, e: eH, lean: 0.2, yaw: T }, { t: U.land, h: lay, e: eL, lean: 0.6, yaw: T }, { t: 1, h: rest, e: eR, lean: 0.25, yaw: 0 }]; });
function haulPose(t, eye = false){
  const KS = HAUL_KEYS[eye ? 1 : 0]; let i = 0; while (i < KS.length - 2 && t >= KS[i + 1].t) i++;
  const A = KS[i], B = KS[i + 1], k = easeC(Math.max(0, Math.min(1, (t - A.t) / (B.t - A.t || 1))));
  const lean = A.lean + (B.lean - A.lean) * k, yaw = A.yaw + (B.yaw - A.yaw) * k, c = Math.cos(yaw), sn = Math.sin(yaw);
  // (the keys' hands are before his chest: turned with it — the rig's torso yaw, about his middle)
  const turn = ([x, y, z]) => [x * c + z * sn, y, -x * sn + z * c], hands = [0, 1].map(j => turn(lerpV(A.h[j], B.h[j], k)));
  const elbows = A.e && [0, 1].map(j => turn(lerpV(A.e[j], B.e[j], k)));
  // (his whole body round with the swing: the torso most of it, his feet a step — one forward, one back — the rest)
  const step = 1.6 * yaw / BOAT_CATCH_TURN;
  return { hands, elbows, torso: { yaw, lean, dip: 0.25 + 0.4 * Math.max(0, lean - 0.3) }, headYaw: yaw * 0.6, feet: [[1.4 + step, 0], [-1 - step, 0]] };
}
// A rowed boat's oars (boat frame, its art px before BOAT_K: till Sails) and its oarsman's stroke: each oar swings about its oarlock —
// the drive (blade in the water) sweeping it from forward to aft, the recovery (blade lifted clear) carrying it back. The
// stroke drives the oars; his hands follow the handles (rowPose). Fishing, they're shipped: in along the gunwales.
const BOAT_ROWER = [-6.7, 1.6, 0], BOAT_ROW_AT = [BOAT_ROWER[0] + BOAT_ROW_DX, 1.6, 0], FERRY_ROWER_X = -0.5, BOAT_OARLOCK = [-3.5, 5.2, 7.4], BOAT_OAR_IN = 4.5, BOAT_OAR_OUT = 10;
function boatStroke(t){   // the sweep (rad, + the blade forward) and the blade's height
  const drive = t < 0.55, u = drive ? easeC(t / 0.55) : easeC((t - 0.55) / 0.45);
  return drive ? { a: 0.65 - 1.25 * u, by: 0.3 } : { a: -0.6 + 1.25 * u, by: 0.3 + 3 * Math.sin(Math.PI * u) };
}
// (a station: dx along the hull; wz, a wider hull's oarlock — the oar pivots on the same handle, his hands, out through it)
function boatOars(pose, dx = 0, wz = 0){
  if (pose.shipped) return [-1, 1].map(s => ({ s, handle: [3 + dx, 5.2, s * 5.2], lock: [-3.5 + dx, 5.4, s * 6.6], blade: [-13 + dx, 5.6, s * 5.8] }));
  // (hung: left in their oarlocks, nobody at them — swept aft, the blades trailing in the water: a soldier aboard)
  const { a, by } = pose.hang ? { a: -0.55, by: 0.3 } : boatStroke(pose.row || 0), [lx, ly, lz] = BOAT_OARLOCK;
  return [-1, 1].map(s => { const ux = Math.sin(a), uz = s * Math.cos(a), lock = [lx + dx, ly, s * lz];
    const handle = [lx + dx - ux * BOAT_OAR_IN, ly + (ly - by) * BOAT_OAR_IN / BOAT_OAR_OUT, s * lz - uz * BOAT_OAR_IN];   // (a lever: the blade down, the handle up)
    if (!wz) return { s, lock, handle, blade: [lx + dx + ux * BOAT_OAR_OUT, by, s * lz + uz * BOAT_OAR_OUT] };
    const lk = [lock[0], ly, s * wz], qx = lk[0] - handle[0], qz = lk[2] - handle[2], n = Math.hypot(qx, qz) || 1;
    return { s, lock: lk, handle, blade: [lk[0] + qx / n * BOAT_OAR_OUT, by, lk[2] + qz / n * BOAT_OAR_OUT] }; });
}
// row: the oarsman's hands on the handles (boatOars) turned into his own frame. A fishing boat's stands aft of his
// oarlocks facing the bow and pushes — he sees where he goes; a ferry's (aft) sit facing the stern and pull, leaning to it
// at the catch, back at the finish
// (three: the 3D rig's frame — its ground at y 5, its z the other way about once he's turned to the stern; the 2D's
// person is drawn with its ground where he's put)
function rowPose(t, three = false, aft = false){
  // (f: his forward along the boat — +x standing to push, −x seated to pull; the hands and holds turn with him)
  const k = BOAT_FISHER_K / BOAT_K, sx = aft ? FERRY_ROWER_X : BOAT_ROWER[0], [, sy, sz] = BOAT_ROWER, f = aft ? -1 : 1, O = boatOars({ row: t }), { a } = boatStroke(t), zs = three ? -1 : 1, y0 = 5;   // (y0: the rig stands on its y = 5)
  let hands = O.map(o => [f * (o.handle[0] - sx) / k, y0 - (o.handle[1] - sy) / k, -f * zs * (o.handle[2] - sz) / k]);
  // (3D: the fists round the shafts — the rig's holds, each along its oar to the oarlock (model dir: x his forward, y up);
  // the hands in the rig's own order, its −z hand first)
  let grips = O.map((o, i) => ({ at: hands[i], dir: [f * (o.lock[0] - o.handle[0]), o.lock[1] - o.handle[1], -f * zs * (o.lock[2] - o.handle[2])] }));
  if (hands[0][2] > hands[1][2]) { hands = [hands[1], hands[0]]; grips = [grips[1], grips[0]]; }
  grips.forEach((g, i) => { g.hand = i; });
  return aft ? { hands, grips, torso: { yaw: 0, lean: 0.1 + 0.3 * a, dip: 0.55 }, headYaw: 0, feet: [[4, 0], [3.4, 0]] }
    : { hands, grips, torso: { yaw: 0, lean: 0.14 - 0.26 * a, dip: 0.2 }, headYaw: 0, feet: [[1.6, 0], [-1.2, 0]] };   // (on his feet: a stride, leaning into the push)
}
// an oar's inboard end: a little past the handle (his fist), on along the shaft
const oarEnd = o => { const d = o.handle.map((v, j) => v - o.lock[j]), L = Math.hypot(...d) || 1; return o.handle.map((v, j) => v + d[j] / L * 1.1); };
const BOAT_OAR = { shaft: '#8a6a48', blade: '#a8845a' , r: 0.42};
// where a boat's fisherman is in his haul (0..1): the catch's clock, so the fish comes up into his hands (boatCatch)
// where an oarsman is in his stroke (0..1, 12 steps — the boat's cached poses): pulling while it makes way, the oars at
// rest (the stroke's reach) when it lies still
const boatLayT = e => ((animTick * VIL_RATE.build + e.id * 0.37) % 1 + 1) % 1;   // (laying a Fish Trap: the builder's hammer, its own phase)
const boatRowT = (e, t, moving) => moving ? Math.floor(((t * 0.75) % 1 + 1) % 1 * 12) / 12 : 0;
const boatHaulT = (e, t) => boatCatchState(e, t).u;   // (the beat: boatCatchState)
// butcher: bent right over the carcass, one hand pinning it, the knife
// hand stabbing down in quick jabs and drawing back slowly (the 2D jab clock).
function butcherPose(t){
  const jb = t < 0.25 ? easeC(t / 0.25) : 1 - easeC((t - 0.25) / 0.75);
  const kh = lerpV([9.2, -9, 2.4], [11.6, -5.6, 1.4], jb);
  return { hands: [[12, -4.6, -2.8], kh], knife: kh, kdir: [0.45 - 0.1 * jb, -1, -0.1], jab: jb,
    torso: { yaw: -0.1, lean: 0.5 + 0.08 * jb, dip: 1.6 + 0.4 * jb }, headYaw: 0, feet: [[2.4, 0], [-1.8, 0]] };
}
// repair: hammering a wall, the mallet choked up in one fist: the arm lifts
// it up and back over the shoulder (out on the tool side, clear of the head),
// then brings it down and forward so the face meets the planks square at
// shoulder height (handle near upright); the free hand braces on the wall.
const WALL_X = 10.5, REP_HIT = [5.6, -4.5, 6.2], REP_UP = [1.6, -14, 9.5];
// Where each job's target sits from the villager at the blow (tiles: [ahead, across]) — its tool's head at impact on
// the shared poses (as toolHead lays a tool along its dir from the grip): both views step a worker in by it so the
// tool meets the trunk, the rock, the post. A tree's target is its trunk's centre: the axe's edge meets its bark.
let WORK_REACH = null;
function villagerWorkReach(){
  if (WORK_REACH) return WORK_REACH;
  const U = UNIT_SCALE / (HALF_TW * Math.SQRT2), TRUNK = 2.2 / (HALF_TW * Math.SQRT2) * 1.35;   // art px → tiles; the 3D tree's trunk radius
  const head = (pose, lx, ly) => { const P = pose(0.9999), dl = Math.hypot(...P.dir), d = P.dir.map(v => v / dl), ed = P.edge[0] * d[0] + P.edge[1] * d[1] + P.edge[2] * d[2];
    let e = P.edge.map((v, i) => v - d[i] * ed); const el = Math.hypot(...e) || 1; e = e.map(v => v / el);
    const k = GRIP_OUT + 13 * 0.55 + ly; return [(P.grip[0] + d[0] * k + e[0] * lx) * U, (P.grip[2] + d[2] * k + e[2] * lx) * U]; };
  const n = Math.hypot(-0.34, -0.94), chop = head(chopPose, 5, -1.5), mine = head(minePose, 4.6, -1.4);
  return WORK_REACH = { chop: [chop[0] - 0.34 / n * TRUNK * 1.05, chop[1] - 0.94 / n * TRUNK * 1.05], saw: [(SAW_X + 0.6) * U + TRUNK * 0.9, (SAW_Z - 11.5) * U],
    mine: [mine[0] + 0.17, mine[1]], split: head(splitPose, 5, -1.5), forage: [FORAGE_REACH[1][0] * U + 0.16, 0], butcher: [10 * U + 0.52, 0],
    build: head(buildPose, 3.75, 0), repair: [WALL_X * U, 0] };
}
function repairPose(t){
  const w = t < 0.6 ? easeC(t / 0.6) : 1 - Math.pow((t - 0.6) / 0.4, 1.6);        // 1 = wound up over the shoulder
  const phi = (10 - 65 * w) * Math.PI / 180, grip = lerpV(REP_HIT, REP_UP, w);
  return { hands: [[WALL_X - 0.6, -9.5, -3], grip], grip, dir: [Math.sin(phi), Math.cos(phi), 0], edge: [Math.cos(phi), -Math.sin(phi), 0],
    torso: { yaw: 0.12 * w - 0.08, lean: 0.14 - 0.12 * w, dip: 0.2 }, headYaw: 0.1, feet: [[1.4, 0], [-1, 0]] };
}
// fight: a lunging knife jab from a guard, the shoulder turning into it.
const FIGHT_X = 18.5;
function fightPose(t){
  const jb = t < 0.25 ? easeC(t / 0.25) : 1 - easeC((t - 0.25) / 0.75);
  const kh = [6.2 + 4.6 * jb, -8.4 - 0.4 * jb, 2.6 - 1.4 * jb];
  const off = lerpV([6, -7.2, -3.4], [2.6, -6.4, -4.8], jb);   // the free hand out front at the chest, drawn back to the hip as the knife thrusts
  return { hands: [off, kh], knife: kh, kdir: [1, 0.12, -0.08], jab: jb,
    torso: { yaw: -0.25 + 0.5 * jb, lean: 0.08 + 0.22 * jb, dip: 0.4 + 0.4 * jb }, headYaw: 0.2 - 0.3 * jb, feet: [[1.8 + 1.4 * jb, 0], [-1.6, 0]] };
}

const VIL_TOOL = { chop: 'axe', mine_gold: 'pick', mine_stone: 'pick', build: 'mallet', farm: 'scythe' };
function villagerLoad(e){
  if (e.carryType !== 'food') return e.carryType;
  return e.foodSrc === 'wheat' ? 'food' : e.foodSrc === 'meat' ? 'wool' : 'berries';
}
// What a villager is doing, as a lab action ({ kind, t, opt }) — both views' reading of the same sim state. stride: tiles
// walked (the walk's phase), clk: the work clock (authored ticks). Viewer-only: reads sim state, never writes it.
const BARROW_HAUL = 6;   // tiles: a haul this long or longer is pushed in the wheelbarrow (villagerAction)
function villagerAction(e, stride, clk){
  const moving = isDrawnMoving(e), up = hasUpgrade.bind(null, e.team), opt = {};
  if (moving) {
    const farmWalk = e.task === 'farm' && e.gatherX >= 0 && Math.max(Math.abs(e.x - e.gatherX), Math.abs(e.y - e.gatherY)) < 1.8;
    let kind = 'walk';
    // the load shows only while HAULING along a path (as 2D's carryShow) — not in the last press into contact, where
    // the first bite already lands
    // (a hauler on its way to drop it — task 'return' — keeps it in hand right up to the throw, the last step too)
    // (the wheelbarrow for a long haul only — its trip's end BARROW_HAUL tiles or more from where it gathered: chosen per
    // trip, so a load never jumps between the head and the barrow on the way; a short one rides on the head)
    // (taskless too — a steered villager walked to the drop: on its last step into place the load vanished from its hands
    // and came back for the throw, a throw before the throw)
    if (e.carrying > 0 && !farmWalk && (e.path.length > 0 || e.task === 'return' || !e.task)) { const end = e.path[e.path.length - 1];
      const haul = end && e.gatherX >= 0 && Math.hypot(end.x - e.gatherX, end.y - e.gatherY) >= BARROW_HAUL;
      kind = up('wheelbarrow') && haul ? 'barrow' : 'carry'; opt.load = villagerLoad(e); }
    else if (farmWalk && up('heavy_plow')) kind = 'plow';
    else if (isRetreatingUnit(e)) kind = 'flee';
    else if (VIL_TOOL[e.task]) opt.tool = VIL_TOOL[e.task];
    if (kind === 'barrow' && !(e.carrying > 0)) opt.load = null;
    return { kind, t: ((stride / WALK_TILES[kind]) % 1 + 1) % 1, opt };
  }
  let atSite = true, bt = null;
  if (e.task === 'chop' || e.task === 'mine_gold' || e.task === 'mine_stone') atSite = e.gatherX >= 0 && atGatherTile(e, e.gatherX, e.gatherY);
  else if (e.task === 'build' && e.buildTarget) { bt = entitiesById.get(e.buildTarget); atSite = !!bt && atBuildSite(e, bt); }
  else if (e.target) atSite = inActionRange(e);
  let kind = 'idle';
  if (e.task === 'return' && e.carrying > 0) { opt.load = villagerLoad(e); return { kind: 'carry', t: 0.25, opt }; } // at the drop, the load still in hand till the throw
  // steered, arms full at its resource: done till the player banks it (updateGatherTask) — held up, no blows, no chips
  if (e.possessed && e.carrying >= e.carryMax && (GATHER_TASKS[e.task] || (!e.task && e.target))) { opt.load = villagerLoad(e); return { kind: 'carry', t: 0.25, opt }; }
  if ((e.task || e.target) && atSite) {
    if (e.task === 'chop') { const felled = e.gatherX >= 0 && map[e.gatherY] && map[e.gatherY][e.gatherX].res <= 60; // a cut tree lies felled: split the trunk on the ground
      kind = felled ? 'split' : up('bow_saw') ? 'saw' : 'chop'; opt.up = { double: up('double_bit_axe') }; }
    else if (e.task === 'mine_gold' || e.task === 'mine_stone') { kind = 'mine'; opt.up = { bright: e.task === 'mine_gold' && up('gold_mining') }; }
    else if (e.task === 'build') kind = bt && bt.complete ? 'repair' : 'build';
    else if (e.task === 'farm') { kind = up('heavy_plow') ? 'plow' : 'farm'; opt.up = { bright: up('horse_collar') }; }
    else if (e.task === 'forage') kind = 'forage';
    else if (!e.task && e.target) { const tg = entitiesById.get(e.target); kind = tg && tg.utype === 'sheep_carcass' ? 'butcher' : 'fight'; }
  } else if (e.carrying > 0) { opt.load = villagerLoad(e); return { kind: 'carry', t: 0.25, opt }; } // waiting with a load
  const t = villagerWorkPhase(e, kind, clk);
  if (kind === 'chop') chopBlow2D(e, t);
  return { kind, t, opt };
}
// death (drawCorpse's staged sequence, in the round), by age in ms: struck —
// the head and shoulders snap back, arms flung out; the knees buckle and the
// hips drop; he goes over backward off the heels, accelerating, the legs
// straightening as he lays out; a small bounce on impact, the arms flopping
// out to the sides and the head rolling over. Blood seeps out from under
// him and dries brown; at `skel` the body gives way to cartoon bones (the
// bear's), which shrink away by `life`.
const DIE = { hit: 260, buckle: 700, land: 1200 };
// (ms) from here every death pose is still — the body's last bounce (villagerDeathPose), a thrown rider, the fallen
// horse's last kick (horseDeath2D) — so a corpse at rest is built once (_stillCorpse) instead of every frame
const DEATH_STILL = Math.max(DIE.land + 440, 1700);
// corpse pose object (drawCorpse's c.pose) -> { parts, fallen }: viewer-only, never on the corpse itself (corpses are
// saved and structuredClone'd into the lockstep snapshots — closures and Path2Ds would break both)
const _stillCorpse = new WeakMap();
function villagerDeathPose(age){
  const cl = v => Math.max(0, Math.min(1, v));
  const hit = easeC(age / DIE.hit), buck = easeC((age - 150) / (DIE.buckle - 150)), u = cl((age - 480) / (DIE.land - 480)), flop = easeC((age - DIE.land + 60) / 380);
  let fall = (Math.PI / 2) * u * u;                                                           // accelerating, as a body falls
  if (age > DIE.land && age < DIE.land + 280) fall *= 1 - 0.06 * Math.sin((age - DIE.land) / 280 * Math.PI); // the bounce
  else if (age >= DIE.land + 280 && age < DIE.land + 440) fall *= 1 - 0.022 * Math.sin((age - DIE.land - 280) / 160 * Math.PI); // and a smaller one
  const rest = s => [1, -2.4, s * 5.6], fling = s => [-1.5, -15.5, s * 8.6], limp = s => [2.2, -5, s * 6.4], trail = s => [-1.2, -17.5, s * 7.5], splay = s => [-1, -11.5, s * 10.5];
  const hand = s => lerpV(lerpV(lerpV(lerpV(rest(s), fling(s), hit), limp(s), buck), trail(s), u), splay(s), flop);
  return { fall, hands: [hand(-1), hand(1)], headYaw: 0.7 * flop - 0.25 * Math.sin(Math.PI * u),
    torso: { yaw: 0.12 * hit * (1 - u) + 0.35 * Math.sin(Math.PI * u), lean: -0.35 * hit * (1 - buck) + 0.3 * buck * (1 - u), dip: 3 * buck * (1 - u * u) + 0.3 * u }, // twisting as he goes over
    feet: [[1.4 * buck * (1 - u) + 0.3, 0], [-0.6, 0.8 * hit * (1 - buck)]] };
}
// flee: a run — long strides with high knees, leaning into it; the elbows stay
// bent and each fist pumps opposite its leg: up and in to the chest in front,
// down past the hip behind.
function runPose(t){
  const S = 3.8, leg = ph => { const u = ((ph % 1) + 1) % 1;
    return u < 0.5 ? [S * (1 - 4 * u), 0] : [S * (-1 + 4 * (u - 0.5)), 3.4 * Math.sin((u - 0.5) * 2 * Math.PI)]; };
  const L = leg(t), R = leg(t + 0.5), bob = 1.1 * Math.abs(Math.cos(2 * Math.PI * t));
  // Each upper arm swings from the shoulder (a: + forward), the elbow held at ~90°.
  const arm = s => { const sw = s * Math.cos(2 * Math.PI * t), a = sw > 0 ? 0.85 * sw : 0.95 * sw;
    const el = [4.5 * Math.sin(a), -8 + 4.5 * Math.cos(a), s * 5.3];
    return { el, hand: [el[0] + 4.2 * Math.cos(a), el[1] - 4.2 * Math.sin(a), s * (4.6 - 0.8 * Math.max(0, sw))] }; };
  const A = [arm(-1), arm(1)];
  return { feet: [L, R], hands: A.map(x => x.hand), elbows: A.map(x => x.el), bob, torso: { yaw: 0.05 * Math.sin(2 * Math.PI * t), lean: 0.26, dip: 0 }, headYaw: 0 };
}
// ---- Soldiers: gear, swings and poses, both views (pov3d builds them in the round, the 2D projects them) ----
const MIL_IMPACT = { militia: SWORD_HIT, spearman: 0.5, archer: 0.75, scout: SWORD_HIT, knight: SWORD_HIT, ram: 0.63 }; // where in each attack cycle the blow lands (swords: the shared swing's hit)
// An arrow's arc, px of rise per tile of run: the 2D map's high (reads well top-down), the 3D's flat (seen in the round
// a high one lobbed). Each view's bow aims at the pitch its arc leaves at (art space: rise over run, a tile PX art px
// across, a px of height one art px up — both views); every flight is fitted to leave at exactly that (projEnds).
const ARROW_ARC = 2.4, ARROW_ARC_2D = 7, arrowPitch = arc => Math.atan2(4 * arc, HALF_TW * Math.SQRT2);
const ARROW_PITCH = arrowPitch(ARROW_ARC), ARROW_PITCH_2D = arrowPitch(ARROW_ARC_2D);
// Where a loosed arrow's middle is as it leaves the bow (archerPose at the loose, the bow aimed at `pitch`): art px
// [forward, up over the ground, across] — the head's middle, 15 px along the nocked arrow (its drawing's) from the nock
const _bowRelease = new Map();
function bowRelease(pitch){
  let r = _bowRelease.get(pitch); if (r) return r;
  const b = archerPose('attack', MIL_IMPACT.archer - 1e-3, { pitch }).bow, d = b.grip.map((v, i) => v - b.pull[i]), L = Math.hypot(...d);
  const at = b.pull.map((v, i) => v + d[i] / L * 15);
  _bowRelease.set(pitch, r = [at[0], 5 - at[1], at[2]]); return r;
}
const FORGE_STEEL = ['#8f8a7d', '#a8adb3', '#c6cdd8'];   // a soldier's steel by forge tier
function soldierEquip(ut, age, atk, arm, fletch){
  const v = { metal: FORGE_STEEL[atk], weapon: atk, torso: arm >= 2 ? 'chain' : arm >= 1 ? 'scale' : null, helmet: 'hood', shield: null, feather: false, quiver: false };
  if (ut === 'militia') { v.helmet = age >= 2 ? 'norman' : age === 1 ? 'kettle' : 'hood'; v.shield = age >= 2 ? 'kite' : age === 1 ? 'round' : null; }
  if (ut === 'spearman') v.helmet = age >= 2 ? 'norman' : 'kettle';
  if (ut === 'archer') { v.feather = fletch; v.quiver = age >= 2; }
  if (ut === 'scout' || ut === 'knight') { v.helmet = ut === 'knight' ? 'great' : age >= 2 ? 'spiked' : 'hood'; v.shield = ut === 'knight' ? 'kite' : age >= 2 ? 'round' : null; }
  return v;
}
// The sword swing both views share: render-units' swordSwingCurve/swordSwingArc (the 2D art's overhead chop — a slow
// windup over the shoulder, a whip-fast strike, a settle, the recovery) in the unit's own side plane: the grip orbits
// from its guard hand0 (art px), the blade turns as the 2D one does (horizontal at the strike, never into the ground).
// zOut: how far the raised hand swings out to the sword side (in the round the blade would pass through the head).
// t: the phase, the hit at SWORD_HIT. Returns the hand, blade dir and edge, and w / c: windup / strike 0..1.
function swordArc(t, hand0, base, zOut){
  const ssa = swordSwingCurve(((t % 1) + 1) % 1), A = swordSwingArc(ssa, base);
  const th = A.rot, w = Math.max(0, Math.min(1, (ssa - 0.5) / 0.65)), c = Math.max(0, Math.min(1, (0.5 - ssa) / 1.85));
  return { hand: [hand0[0] + A.ox, hand0[1] + A.oy, hand0[2] + zOut * w], dir: [Math.sin(th), Math.cos(th), 0], edge: [Math.cos(th), -Math.sin(th), 0], w, c };
}
const along = (p, d, k) => { const L = Math.hypot(...d); return [p[0] + d[0] / L * k, p[1] - d[1] / L * k, p[2] + d[2] / L * k]; }; // art pt + k px along a world-style dir
// Poses by unit and action: { hands, torso, headYaw, feet, weapon: {...} }.
function militiaPose(kind, t, eq){
  const two = !eq.shield, shieldHand = [5.6, -6.6, -6.4]; // out from the body and below the chin, so a turning head clears the shield's top
  if (kind === 'attack') { // the 2D art's overhead chop (swordArc: render-units' swordSwingArc), from its guard
    const { hand, dir, edge, w, c } = swordArc(t, two ? [7.6, -6.2, 0.4] : [5.8, -6.4, 4.6], 4.2, 4.5);
    return { hands: two ? [along(hand, dir, -2), hand] : [shieldHand, hand], weapon: { hand, dir, edge },
      // weight back on the windup, into the strike (with a shield up: tighter, or the head swings into its top edge)
      torso: { yaw: (two ? -0.12 : 0) - (two ? 0.5 : 0.3) * w + (two ? 0.35 : 0.15) * c, lean: -0.12 * w + (two ? 0.3 : 0.16) * c, dip: (two ? 1.2 : 0.7) * c },
      headYaw: 0.3 * w - 0.15 * c, feet: [[1.2 + 2.4 * c, 0], [-1.5, 0.4 * w]], shieldHand };
  }
  const walk = kind === 'walk' ? villagerWalkPose(t) : null, L = carryLife(kind, t);
  const hand = addP(two ? [7.6, -6.2, 0.4] : [5.8, -6.4, 4.6], L.d), dir = two ? [0.72, 0.68 + L.tilt, 0] : [0.45 + L.tilt, 0.88, 0.1];
  const hands = two ? [along(hand, dir, -2), hand] : [walk ? walk.hands[0] : shieldHand, hand];
  if (eq.shield) hands[0] = addP(shieldHand, [0, L.d[1] * 0.8, 0]);
  const it = villagerIdlePose(t).torso; // two-handed: the body turned a little toward the sword side, so the far arm reaches round the chest
  return { hands, weapon: { hand, dir }, torso: two ? { ...it, yaw: it.yaw - 0.12 } : it, headYaw: kind === 'idle' ? villagerIdlePose(t).headYaw * 0.5 : 0, feet: walk ? walk.feet : L.feet, bob: walk ? walk.bob : 0, shieldHand: hands[0] };
}
// two poses' blend (u 0 → a, 1 → b): numbers and arrays of them eased between, anything else a's then b's
function blendPose(a, b, u){
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * u;
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.map((v, i) => blendPose(v, b[i], u));
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) { const o = {}; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) o[k] = k in a && k in b ? blendPose(a[k], b[k], u) : (k in a ? a : b)[k]; return o; }
  return u < 0.5 ? a : b;
}
function spearmanPose(kind, t, eq){
  // 'ready': from standing, the spear upright (t 0), down to the thrust's guard, levelled at the hip (t 1)
  if (kind === 'ready') return blendPose(spearmanPose('idle', 0, eq), spearmanPose('attack', 0, eq), easeC(Math.max(0, Math.min(1, t))));
  if (kind === 'attack') { // spear held low, the rear hand at the hip, driven forward and up in a lunge and drawn back
    const th = t < 0.3 ? easeC(t / 0.3) * 0.25 : t < 0.5 ? 0.25 - 1.25 * easeC((t - 0.3) / 0.2) : -1 + easeC((t - 0.5) / 0.5);
    const d = -th * 6, dir = [1, 0.3, -0.26];                                                // + forward: a deep thrust
    const rear = [1.4 + d, -4.6, 4.8], front = [6.4 + d, -5.9, 3.5];        // on the shaft's line (dir in art px: 5 along), angled up and in toward the target
    const lunge = Math.max(0, -th);
    return { hands: [front, rear], weapon: { hand: rear, dir }, torso: { yaw: -0.5 + 0.2 * lunge - 0.15 * Math.max(0, th) * 4, lean: 0.08 + 0.5 * lunge, dip: 1.8 * lunge }, headYaw: 0.2, feet: [[2 + 3.2 * lunge, 0.6 * Math.max(0, Math.sin(Math.PI * lunge))], [-1.8 - 0.6 * lunge, 0]] };
  }
  const walk = kind === 'walk' ? villagerWalkPose(t) : null, L = carryLife(kind, t), hand = addP([5, -6.5, 3.6], L.d), dir = [0.3 + L.tilt, 0.95, 0]; // the spear tip sways with the step
  return { oneHand: true, hands: [walk ? walk.hands[0] : [1, -2.4, -5.6], hand], weapon: { hand, dir }, torso: villagerIdlePose(t).torso, headYaw: kind === 'idle' ? villagerIdlePose(t).headYaw * 0.5 : 0, feet: walk ? walk.feet : L.feet, bob: walk ? walk.bob : 0 };
}
function archerPose(kind, t, eq){
  if (kind === 'attack') { // side-on: the bow arm out, nock, draw to the cheek, hold, loose (the string hand flicks back), recover
    // anchored at the outside of the cheek (the head's a sphere), and the bow straight out AHEAD of that anchor: the arrow
    // between them lies along the facing — the way the loosed one flies (bow off to the side, it pointed ~40° astray)
    const bowH = [9.6, -10.4, 3.6], nock = [5.8, -11, 3.9], cheek = [2.6, -10.6, 4.2], after = [0.4, -10, 6];   // (the draw line at the jaw: the bow arm near shoulder height)
    const draw = t < 0.15 ? 0 : t < 0.55 ? easeC((t - 0.15) / 0.4) : t < 0.75 ? 1 : 0;
    const loose = t >= 0.75 ? Math.max(0, 1 - (t - 0.75) / 0.12) : 0;                    // the snap after the release
    // after the loose the string hand fetches the next arrow — over the shoulder from the Castle quiver, else from the hip — and nocks it
    const src = eq.quiver ? [-2.2, -16.8, 3.2] : [0.6, -2.8, 6.4];
    let hand = t < 0.75 ? lerpV(nock, cheek, draw) : t < 0.85 ? lerpV(after, cheek, loose) : t < 0.92 ? lerpV(after, src, easeC((t - 0.85) / 0.07)) : lerpV(src, nock, easeC((t - 0.92) / 0.08));
    bowH[1] -= 0.8 * Math.sin(Math.PI * Math.min(1, (t - 0.75) / 0.12)) * (t >= 0.75 && t < 0.87 ? 1 : 0); bowH[0] += 0.6 * loose * (t >= 0.75 ? 1 : 0); // the bow arm kicks
    // aimed up along the flight the arrow takes (eq.pitch, the view's: ARROW_PITCH*): the draw pitched about the
    // shoulder, so the nocked arrow points the way the loosed one flies
    const pitch = eq && eq.pitch != null ? eq.pitch : ARROW_PITCH;
    const aimed = q => { const dx = q[0] - 2.2, u = -(q[1] + 11.4), c = Math.cos(pitch), sn = Math.sin(pitch);
      return [2.2 + dx * c - u * sn, -11.4 - (dx * sn + u * c), q[2]]; };
    const bh = aimed(bowH); hand = aimed(hand);
    bowH[0] = bh[0]; bowH[1] = bh[1];
    return { hands: [bowH, hand], bow: { grip: bowH, pull: hand, draw, arrow: t < 0.75, fetched: t >= 0.92 }, torso: { yaw: -0.75 - 0.1 * draw, lean: 0.05 - 0.08 * draw, dip: 0.3 + 0.3 * draw }, headYaw: 0.75 + 0.1 * draw, feet: [[1.8, 0], [-1.8, 0]] };
  }
  const walk = kind === 'walk' ? villagerWalkPose(t) : null, L = carryLife(kind, t), bowH = addP([3.2, -4.8, -5.8], L.d);
  return { hands: [bowH, walk ? walk.hands[1] : [1, -2.4, 5.6]], bow: { grip: bowH, pull: bowH, draw: 0, arrow: false }, torso: villagerIdlePose(t).torso, headYaw: kind === 'idle' ? villagerIdlePose(t).headYaw * 0.5 : 0, feet: walk ? walk.feet : L.feet, bob: walk ? walk.bob : 0 };
}
// Life at rest and on the march, shared: at rest the weight rolls from foot to
// foot and the weapon hand drifts; marching, the carried hands bounce with each
// step and swing a little with the stride.
function carryLife(kind, t){
  const s = Math.sin(2 * Math.PI * t), c = Math.cos(2 * Math.PI * t);
  if (kind === 'walk') return { d: [0.35 * s, -0.55 * Math.abs(c), 0], tilt: 0.06 * s };
  return { d: [0.25 * s, 0.3 * Math.sin(4 * Math.PI * t), 0.15 * c], tilt: 0.04 * c, feet: [[0.4 + 0.45 * s, 0], [-0.3 + 0.45 * s, 0.15 * Math.max(0, -s)]] };
}
const addP = (a, d) => a.map((v, i) => v + d[i]);
const SOLDIER_POSE = { militia: militiaPose, spearman: spearmanPose, archer: archerPose };
// The rider's sword arm, by action: at rest the blade up by the neck; the attack the 2D rider's overhead chop
// (swordArc), out on the sword side, clear of the horse's neck.
// A rider's leg (s: ±1 side), astride by `k`: 1 bowed out round the barrel to the stirrup; 0 hanging straight and
// together, as a thrown rider's legs drop by gravity. Art px: hip, the curve's control point, the foot, the boot.
function riderLeg(s, k){
  const L = (a, b) => a.map((v, i) => b[i] + (v - b[i]) * k);
  return { hip: [0, -3, s * 2], ctrl: L([3.6, 0.5, s * 9.2], [1.2, 0.4, s * 2.3]), foot: L([2, 5.6, s * 7.6], [0.6, 3.7, s * 2.2]), boot: L([2.8, 6, s * 7.6], [0.8, 3.9, s * 2.2]) };
}
function riderArm(kind, t){
  const rest = [[6.5, -7, 6], [0.5, 0.84, 0.2]];
  if (kind === 'die') return [[3.2, -6.5, 6.2], [-0.9, -0.25, 0.3]];   // limp: the sword trailing back from a slack hand
  if (kind !== 'attack') return rest;
  const p = swordArc(t, rest[0], 3.4, 0);                                // the 2D rider's overhead chop, from the saddle
  return [p.hand, [p.dir[0], p.dir[1], rest[1][2]], p.edge];
}
// A soldier's gear by its team's age and forge lines (soldierEquip's rules)
const soldierGear = e => e.__civ ? { ...soldierEquip('archer', 0, 0, 0, false), civ: true } : soldierEquip(e.utype, ageBonus(e.team), e.utype === 'archer' ? archerAtkBonus(e.team) : upgradeAtkBonus(e.team), upgradeArmorBonus(e.team), hasUpgrade(e.team, 'fletching')); // (each its own attack line)
// What a soldier is doing ({ kind, t, legs, opt: { unit, eq } }) — both views' reading. The swing follows the HITS: one
// struck this reload cycle plays its cut (landing on the hit) — on the move too, the legs (or the horse) running on
// underneath; gated on range alone, a hit on the run showed no blow, and a chase flipping in and out of range restarted
// the swing over and over. stride: tiles walked, clk: the idle clock (authored ticks). Viewer-only.
const SOLDIER_STRIDE = { walk: 0.62, gallop: 1.3 };
function soldierAction(e, stride, clk){
  const ut = e.utype, opt = { unit: ut, eq: soldierGear(e) }, cav = ut === 'scout' || ut === 'knight';
  const rof = (UNITS[ut] && UNITS[ut].rof) || T30(60), cd = e.atkCooldown || 0;
  // (__animAttack: the gallery / lab preview swings on its own clock, no target)
  const swing = (e.__animAttack || e.target) && MIL_IMPACT[ut] != null && (e.__animAttack || cd > 0 || inActionRange(e)) ? ((1 - cd / rof + MIL_IMPACT[ut]) % 1 + 1) % 1 : null;
  if (isUnitMoving(e)) { const kind = cav ? 'gallop' : 'walk', lt = ((stride / SOLDIER_STRIDE[kind]) % 1 + 1) % 1;
    return swing != null && cd > 0 ? { kind: 'attack', t: swing, opt, legs: { kind, t: lt } } : { kind, t: lt, opt }; }
  if (swing != null) return { kind: 'attack', t: swing, opt };
  return { kind: 'idle', t: villagerWorkPhase(e, 'idle', clk), opt };
}
// Carrying: the load overhead, both hands under its edges either side of the head; LOAD_SIT: how far each load's middle
// sits above its bottom (art px, before its ×1.5 cartoon size), so it rests on the head.
const LOAD_SIT = { wood: 2.85, stone: 2.4, gold: 2.85, food: 2.85, wool: 3.4, berries: 1.8 };
const CARRY_HANDS = [[0.4, -17.6, -5.5], [0.4, -17.6, 5.5]];
// ---- A TC's roof crew (both views; viewer-only, from the sim's garrison, reload and arrows) ----
// Its garrisoned villagers up on the keep floor, one per extra arrow (nine: the TC's 1 + 9 = its 10-arrow cap): at rest
// two along each parapet and one in the front corner, facing out; while it shoots they walk
// to the parapets that face its mark (up to four a side), aim and loose on its reload, then stroll back. Positions in
// sim tile coords (the keep floor inside the parapet: 38/48 of the keep's half of the footprint, both views' art).
const ROOF_REST = [[0.3, 0.86], [0.7, 0.86], [0.86, 0.3], [0.86, 0.7], [0.3, 0.14], [0.7, 0.14], [0.14, 0.3], [0.14, 0.7], [0.86, 0.86]];
const ROOF_SIDES = [[[0, 1], v => [v, 0.86]], [[1, 0], v => [0.86, v]], [[0, -1], v => [v, 0.14]], [[-1, 0], v => [0.14, v]]];   // outward normal, a spot along it
const roofCrews = new WeakMap();
// below this health the 3D keep's walls break (pov3d buildingDamage: walls from 55%): the crew shoots from the ground inside it
const ROOF_CREW_HP = 0.55;
function roofFloor(e){ const mid = (e.w || 4) / 2, rim = mid * (1 - 38 / 48) / 2; return { x0: e.x - 0.5 + rim, y0: e.y - 0.5 + rim, w: mid - 2 * rim }; }
function roofCrew(e){
  let R = roofCrews.get(e); if (!R) roofCrews.set(e, R = { figs: [], cdLast: null, firedAt: null, aim: null, at: animTick, volley: -1, shot: 0 });
  const n = e.complete && e.garrison ? Math.min(e.garrison.length, ROOF_REST.length) : 0, cd = e.atkCooldown || 0, reload = BUILDING_RELOAD;
  if (cd > T30(6) && (R.cdLast == null || cd > R.cdLast)) R.firedAt = tick;
  R.cdLast = cd;
  R.down = e.hp < e.maxHp * ROOF_CREW_HP;
  R.firing = R.firedAt != null && tick - R.firedAt < reload + T30(6);
  if (R.firing) for (const p of projectiles) if (p.attackerId === e.id) { R.aim = [p.tx, p.ty]; break; }
  const F = roofFloor(e), cx = F.x0 + F.w / 2, cy = F.y0 + F.w / 2, dt = Math.max(0, Math.min(10, animTick - R.at)); R.at = animTick;
  // where each stands: at rest its own spot; shooting, the parapets that face the mark, the best first, four a side
  let slots = ROOF_REST;
  if (R.firing && R.aim) { const ax = R.aim[0] - cx, ay = R.aim[1] - cy, l = Math.hypot(ax, ay) || 1;
    const sides = ROOF_SIDES.map(sd => ({ sd, d: (sd[0][0] * ax + sd[0][1] * ay) / l })).sort((a, b) => b.d - a.d);
    slots = []; for (const { sd } of sides.slice(0, 2)) for (const v of [0.38, 0.62, 0.15, 0.85]) slots.push(sd[1](v));
    const [a, b] = [sides[0].sd[0], sides[1].sd[0]], cu = a[0] || b[0], cv = a[1] || b[1];   // the ninth: a step behind the corner
    slots.push([cu > 0 ? 0.64 : 0.36, cv > 0 ? 0.64 : 0.36]); }   // where those two parapets meet (the corner itself is taken)
  R.figs.length = n;
  for (let i = 0; i < n; i++) {
    const [u, v] = slots[i], tx = F.x0 + u * F.w, ty = F.y0 + v * F.w;
    let f = R.figs[i]; if (!f) R.figs[i] = f = { x: tx, y: ty, hd: Math.atan2(ty - cy, tx - cx), walk: 0, moving: false };
    const dx = tx - f.x, dy = ty - f.y, d = Math.hypot(dx, dy), step = Math.min(d, 0.03 * dt);   // (0.9 tiles a second)
    f.moving = d > 0.01;
    if (f.moving) { f.x += dx / d * step; f.y += dy / d * step; f.walk += step; f.hd = Math.atan2(dy, dx); }
    else f.hd = R.firing && R.aim ? Math.atan2(R.aim[1] - f.y, R.aim[0] - f.x) : Math.atan2(ty - cy, tx - cx);
    f.u = (f.x - F.x0) / F.w; f.v = (f.y - F.y0) / F.w;
  }
  return R;
}
// Who looses a TC's or a Castle's arrow while it has a crew up top: a volley's arrows from its crew in turn ({ x, y }:
// where that one stands, sim tiles; h: the floor's art px over the ground; null: the sim's own start). Cached per arrow.
const roofShots = new WeakMap();
function roofShot(p){
  if (roofShots.has(p)) return roofShots.get(p);
  const b = entitiesById.get(p.attackerId), R = b && b.btype === 'TC' && roofCrews.get(b);
  let S = null;
  // a Castle's: its tower crew in turn, at the bow (CASTLE_TOP up, the bow 19 above the feet)
  const Y = b && b.btype === 'CASTLE' && castleYards.get(b), up = Y && animTick - Y.at <= 2 ? Y.list.filter(f => f.top) : [];
  if (up.length) { if (Y.volley !== tick) { Y.volley = tick; Y.shot = 0; }
    const f = up[Y.shot++ % up.length]; S = { x: Y.ox + f.u, y: Y.oy + f.v, h: CASTLE_TOP, inside: false }; }
  // (only a crew that is there and being drawn — emptied, it shoots as the sim's)
  else if (R && R.figs.length && b.garrison && b.garrison.length && animTick - R.at <= 2) { if (R.volley !== tick) { R.volley = tick; R.shot = 0; }
    const f = R.figs[R.shot++ % R.figs.length], k = (b.w || 4) / 3;
    S = { x: f.x, y: f.y, h: R.down ? 0 : 55 * k, inside: R.down }; }   // (the keep floor 55×k up)
  roofShots.set(p, S); return S;
}
// ---- A Castle's garrison (both views; viewer-only, from the sim's garrison, reload and arrows) ----
// Its garrisoned villagers man the four tower tops first (two a tower, the front ones first: CASTLE_TOWERS), aiming and
// loosing its volleys from there; the rest stroll in the courtyard between the curtain walls and the keep. Each is in
// its place from the moment it goes in (the sim parks it mid-footprint at once); one moved up to a tower climbs its
// stair from the yard corner at its foot. Coords: tiles from the footprint's corner (CASTLE_PARTS' u, v);
// its sim tile is e.x - 0.5 + u. A tower top's floor: its crown's top, CASTLE_TOP art px up.
const YARD_LO = 1.15, YARD_HI = 2.85, CASTLE_TOP = 51;
const YARD_SPOTS = [[YARD_LO, YARD_LO], [YARD_HI, YARD_LO], [YARD_HI, YARD_HI], [YARD_LO, YARD_HI], [1.25, 3.25], [2.75, 3.25]];
for (const t of [1.3, 1.7, 2.3, 2.7]) YARD_SPOTS.push([t, 0.75], [3.25, t], [0.75, t], [t, 3.25]);
// the tower tops' posts: [u, v] of its tile corner, the post beside its middle, facing out (hd), the yard corner below
const CASTLE_TOWERS = [[3, 3], [0, 3], [3, 0], [0, 0]].map(([tu, tv]) => { const du = tu ? 1 : -1, dv = tv ? 1 : -1, k = 0.2 / Math.SQRT2;
  return { tu, tv, foot: [tu ? YARD_HI : YARD_LO, tv ? YARD_HI : YARD_LO], hd: Math.atan2(dv, du),
    posts: [[tu + 0.5 - dv * k, tv + 0.5 + du * k], [tu + 0.5 + dv * k, tv + 0.5 - du * k]] }; });
const CASTLE_POSTS = CASTLE_TOWERS.flatMap((T, t) => T.posts.map(p => ({ t, at: p })));
const YARD_CLIMB = T30(45);   // (up the tower's stair: out of sight)
// A loop round the square [lo, hi]²: the point s along it, and the nearest point's s
function loopAt(s, lo, hi){ const n = hi - lo, L = 4 * n; s = ((s % L) + L) % L; const k = Math.min(3, Math.floor(s / n)), d = s - k * n;
  return k === 0 ? [lo + d, lo] : k === 1 ? [hi, lo + d] : k === 2 ? [hi - d, hi] : [lo, hi - d]; }
function loopParam([u, v], lo, hi){ const n = hi - lo, cu = Math.max(lo, Math.min(hi, u)), cv = Math.max(lo, Math.min(hi, v));
  const d = [Math.abs(v - lo), Math.abs(u - hi), Math.abs(v - hi), Math.abs(u - lo)], k = d.indexOf(Math.min(...d));
  return k === 0 ? cu - lo : k === 1 ? n + cv - lo : k === 2 ? 3 * n - cu + lo : 4 * n - cv + lo; }
// P → Q round that loop the short way: onto it, its corners between, off it
function loopRoute(P, Q, lo, hi){
  const n = hi - lo, L = 4 * n, a = loopParam(P, lo, hi), b = loopParam(Q, lo, hi);
  let d = ((b - a) % L + L) % L; if (d > L / 2) d -= L;
  const out = [loopAt(a, lo, hi)];
  if (d > 0) for (let c = Math.floor(a / n) + 1; c * n < a + d; c++) out.push(loopAt(c * n, lo, hi));
  else for (let c = Math.ceil(a / n) - 1; c * n > a + d; c--) out.push(loopAt(c * n, lo, hi));
  out.push(loopAt(b, lo, hi), Q); return out;
}
const yardHash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const castleYards = new WeakMap();
const CASTLE_TOPS_HP = 0.55;
function castleYard(e){
  let Y = castleYards.get(e);
  if (!Y) castleYards.set(e, Y = { figs: new Map(), at: animTick, posts: CASTLE_POSTS.map(() => null), cdLast: null, firedAt: null, aim: null, volley: -1, shot: 0 });
  const dt = Math.max(0, Math.min(10, animTick - Y.at)); Y.at = animTick;
  const ox = e.x - 0.5, oy = e.y - 0.5;
  // shooting: a volley just loosed (its reload jumped back up), at the mark its arrows fly to (roofCrew's reading)
  const cd = e.atkCooldown || 0;
  if (cd > T30(6) && (Y.cdLast == null || cd > Y.cdLast)) Y.firedAt = tick;
  Y.cdLast = cd;
  Y.firing = Y.firedAt != null && tick - Y.firedAt < BUILDING_RELOAD + T30(6);
  if (Y.firing) for (const p of projectiles) if (p.attackerId === e.id) { Y.aim = [p.tx - ox, p.ty - oy]; break; }
  const G = e.complete && e.garrison ? e.garrison : [], live = new Set(G);
  for (const id of [...Y.figs.keys()]) if (!live.has(id)) { const f = Y.figs.get(id); if (f.post != null) Y.posts[f.post] = null; Y.figs.delete(id); }   // (out: the sim sets it outside at once; the gate lifts after it)
  const taken = new Set(); for (const f of Y.figs.values()) if (f.post == null) taken.add(f.spot);
  const freeSpot = (id, k) => { const n = YARD_SPOTS.length; let i = Math.floor(yardHash(id, k) * n); for (let j = 0; j < n && taken.has(i); j++) i = (i + 1) % n; return i; };
  const toPost = (f, k) => { Y.posts[k] = f.id; f.post = k; taken.delete(f.spot); f.spot = -1; };
  // (its towers broken down — below CASTLE_TOPS_HP the damaged model's walls are coming down: pov3d's buildingDamage —
  // nobody stands up them: those up there are at the foot of their tower, in the yard)
  const towersUp = e.hp >= e.maxHp * CASTLE_TOPS_HP;
  if (!towersUp) for (const f of Y.figs.values()) if (f.post != null) { const T = CASTLE_TOWERS[CASTLE_POSTS[f.post].t];
    Y.posts[f.post] = null; f.post = null; f.top = false; f.climb = 0; f.route = []; [f.u, f.v] = T.foot; f.spot = freeSpot(f.id, f.n); taken.add(f.spot); }
  for (const id of G) if (!Y.figs.has(id)) {
    const v = entitiesById.get(id);
    const f = { id, spot: -1, post: null, n: 0, female: !!(v && v.female), u: 0, v: 0, hd: 0, walk: 0, wait: yardHash(id, 99) * T30(300), route: [], climb: 0, top: false };
    const k = towersUp ? Y.posts.indexOf(null) : -1;
    if (k >= 0) toPost(f, k); else { f.spot = freeSpot(id, 0); taken.add(f.spot); }
    const Q = f.post != null ? CASTLE_TOWERS[CASTLE_POSTS[k].t].foot : YARD_SPOTS[f.spot];
    if (f.post != null) { f.top = true; [f.u, f.v] = CASTLE_POSTS[k].at; f.hd = CASTLE_TOWERS[CASTLE_POSTS[k].t].hd; } else { [f.u, f.v] = Q; f.hd = Math.atan2(2 - Q[1], 2 - Q[0]); }
    Y.figs.set(id, f);
  }
  // a post left empty: the first in the yard goes up to it
  for (let k = 0; towersUp && k < Y.posts.length; k++) if (Y.posts[k] == null) { const f = G.map(id => Y.figs.get(id)).find(f => f && f.post == null); if (!f) break;
    toPost(f, k); f.route = loopRoute([f.u, f.v], CASTLE_TOWERS[CASTLE_POSTS[k].t].foot, YARD_LO, YARD_HI); }
  for (const f of Y.figs.values()) {
    if (f.top) { const T = CASTLE_TOWERS[CASTLE_POSTS[f.post].t]; f.moving = false;
      f.hd = Y.firing && Y.aim ? Math.atan2(Y.aim[1] - f.v, Y.aim[0] - f.u) : T.hd; continue; }
    if (f.climb > 0) { if ((f.climb -= dt) <= 0) { f.top = true; [f.u, f.v] = CASTLE_POSTS[f.post].at; } continue; }
    let step = 0.03 * dt;   // (0.9 tiles a second, the roof crew's)
    while (step > 0 && f.route.length) {
      const [tu, tv] = f.route[0], du = tu - f.u, dv = tv - f.v, d = Math.hypot(du, dv);
      if (d > 1e-6) f.hd = Math.atan2(dv, du);
      if (d <= step) { f.u = tu; f.v = tv; f.walk += d; step -= d; f.route.shift(); continue; }
      f.u += du / d * step; f.v += dv / d * step; f.walk += step; step = 0;
    }
    f.moving = f.route.length > 0;
    if (f.moving) { f.faced = false; continue; }
    if (f.post != null) { f.climb = YARD_CLIMB; continue; }   // (at the tower's foot: up its stair)
    if (!f.faced) { f.hd = Math.atan2(2 - f.v, 2 - f.u) + (yardHash(f.id, f.n + 7) - 0.5) * 2; f.faced = true; }   // (into the yard, each a little its own way)
    if ((f.wait -= dt) > 0) continue;
    // done standing about: off to another free spot along the walls
    taken.delete(f.spot); f.n++; f.spot = freeSpot(f.id, f.n); taken.add(f.spot);
    f.route = loopRoute([f.u, f.v], YARD_SPOTS[f.spot], YARD_LO, YARD_HI);
    f.wait = T30(240) + yardHash(f.id, f.n) * T30(600); f.moving = true;
  }
  Y.list = G.map(id => Y.figs.get(id)).filter(f => f && f.climb <= 0);   // (on the stair: out of sight)
  Y.ox = ox; Y.oy = oy;
  return Y;
}
// ---- A barracks' yard guard, drawn (both views; viewer-only — the guard himself is the sim's: e.guard, logic.js) ----
// Engaged (the sim's guard has a foe, or is off his post): drawn where the sim has him, his thrust on his reload. At
// peace: the drill, the viewer's own — bouts of thrusts at the dummy, rests, a walk round it now and then (the Dark
// Age's two taken in turn); an enemy near the yard: on guard, facing it, pacing. The barracks down: he falls with it,
// lies SPEAR_LIE and goes. World tiles in pov3d's frame (a tile's centre at +0.5); hd as the 2D's (atan2 of z over
// x). Stepped once a tick of the animation clock (yardCrewsStep), whichever view draws.
const SPEAR_ALERT = 4, SPEAR_LIE = 180, SPEAR_READY = 10;   // (SPEAR_READY: a third of a second to level the spear, or raise it)   // (SPEAR_LIE: animTick ticks, authored at 30 a second)
const SPEAR_THRUST = TPS / (30 * UNITS.spearman.rof);   // (a thrust's rate an animTick: a spearman's own reload)
const yardCrews = new Map();   // barracks id → { e, team, age, figs, fellAt }
let yardCrewsAt = -1;
function barracksCrew(e){
  let c = yardCrews.get(e.id); const age = (teamAge && isPlayerTeam(e.team)) ? teamAge[e.team] : 0;
  if (c && c.age === age) return c;
  const W = (A, B) => { const p = barracksYardAt(e, A, B); return [p.x + 0.5, p.y + 0.5]; };
  const dummies = barracksDummies(age).map(([A, B]) => { const p = W(A, B), q = W(A, B + 10), ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
    return { p, ang, post: [p[0] + Math.cos(ang) * BARRACKS_YARD.post, p[1] + Math.sin(ang) * BARRACKS_YARD.post] }; });
  const D = dummies[0], prev = c && c.figs[0];
  const f = { i: 0, dummies, at: 0, dummy: D.p, ang: D.ang, post: D.post, spot: D.post, x: prev ? prev.x : D.post[0], z: prev ? prev.z : D.post[1], hd: prev ? prev.hd : D.ang + Math.PI,
    walk: 0, seed: (e.id % 7) * 0.13, n: 0, mode: 'thrust', left: 2, until: animTick, sway: 0, kind: 'attack', t: 0, since: animTick, dieAt: null, out: false };
  yardCrews.set(e.id, c = { e, team: e.team, age, figs: [f], fellAt: null }); return c;
}
function yardFoeNear(c, x, z, r){
  let foe = null, fd = r;
  for (const u of entities) {
    if (u.type !== 'unit' || u.hp <= 0 || u.garrisonedIn || u.team === GAIA_TEAM || sameSide(u.team, c.team) || dragonAloft(u)) continue;
    const ux = u.x + 0.5, uz = u.y + 0.5, d = Math.hypot(ux - x, uz - z); if (d < fd) { fd = d; foe = [ux, uz]; } }
  return foe;
}
function yardCrewsStep(){
  // (on the drawn clock: the animation's, plus the share of the next tick already elapsed — as units are drawn between
  // ticks, render.js withDrawPositions — so he moves every frame, not 20 times a second)
  const frac = typeof accumulator !== 'undefined' && typeof timeStep !== 'undefined' ? Math.max(0, Math.min(1, accumulator / timeStep)) : 0;
  const clk = animTick + frac * 30 / TPS;
  const dt = yardCrewsAt < 0 ? 0 : Math.max(0, Math.min(10, clk - yardCrewsAt)); if (dt === 0 && yardCrewsAt >= 0) return; yardCrewsAt = clk;
  const sec = dt / 30;
  for (const [id, c] of yardCrews) {
    const e = c.e, alive = e.hp > 0 && entitiesById.get(id) === e, f = c.figs[0];
    if (!alive && c.fellAt == null) { if (e.hp > 0) { yardCrews.delete(id); continue; } c.fellAt = clk; f.dieAt = clk; }   // (gone unkilled — a new match: no fall)
    if (f.dieAt != null) { f.kind = 'die'; f.t = (clk - f.dieAt) / 30 * 1000; f.out = clk - f.dieAt > SPEAR_LIE; if (f.out) yardCrews.delete(id); continue; }
    const g = e.guard, H = k => yardHash(e.id * 7, f.n * 5 + k);
    // (the sim's guard drawn between its last two ticks' spots, as a unit is)
    if (g) { if (!f.gT || f.gT[2] !== tick) f.gT = [f.gT && f.gT[2] !== tick ? f.gT[3] : g.x, f.gT && f.gT[2] !== tick ? f.gT[4] : g.y, tick, g.x, g.y]; }
    const gp = g ? [f.gT[0] + (g.x - f.gT[0]) * frac + 0.5, f.gT[1] + (g.y - f.gT[1]) * frac + 0.5] : null, engaged = g && (g.tgt != null || Math.hypot(gp[0] - f.dummies[0].post[0], gp[1] - f.dummies[0].post[1]) > 0.05);   // (off the sim's own post — the first dummy's — not this drill's)
    let want, face, stance = null, speed = 0.8;
    if (engaged) {
      // the sim's guard: where he is (caught up at a run if the drill had him elsewhere), facing his foe, on his reload
      const t = g.tgt != null ? entitiesById.get(g.tgt) : null;
      want = gp; speed = 2.5; stance = t ? 'fight' : 'back';
      if (f.onGuard || Math.hypot(gp[0] - f.x, gp[1] - f.z) < 0.08) { f.onGuard = true; f.walk += Math.hypot(gp[0] - f.x, gp[1] - f.z); f.moving = Math.hypot(gp[0] - f.x, gp[1] - f.z) > 1e-4; f.x = gp[0]; f.z = gp[1]; want = null; }   // (caught up: on him, not chasing him)
      face = t ? Math.atan2(t.y + 0.5 - f.z, t.x + 0.5 - f.x) : Math.atan2(gp[1] - f.z, gp[0] - f.x);
      f.mode = 'rest'; f.until = clk + 30; f.at = 0; f.spot = f.post = f.dummies[0].post; f.dummy = f.dummies[0].p; f.ang = f.dummies[0].ang;
    } else {
      f.onGuard = false; want = f.spot; face = Math.atan2(f.dummy[1] - f.z, f.dummy[0] - f.x);
      const foe = yardFoeNear(c, f.post[0], f.post[1], SPEAR_ALERT);
      if (foe) {
        // on guard: a step toward it, pacing side to side, facing it
        if (clk >= f.until || f.mode !== 'guard') { f.mode = 'guard'; f.n++; f.sway = (H(1) < 0.5 ? -1 : 1) * (0.25 + H(7) * 0.2); f.until = clk + 35 + H(2) * 55; }   // (a pace to one side or the other: a real step)
        const dx = foe[0] - f.post[0], dz = foe[1] - f.post[1], d = Math.hypot(dx, dz) || 1;
        const w = [f.post[0] + dx / d * 0.3 - dz / d * f.sway, f.post[1] + dz / d * 0.3 + dx / d * f.sway], k = barracksYardClamp(e, w[0] - 0.5, w[1] - 0.5);
        want = [k.x + 0.5, k.y + 0.5]; face = Math.atan2(foe[1] - f.z, foe[0] - f.x); stance = 'guard';
      } else {
        // the drill: a bout of thrusts, a rest, sometimes round to another side of the dummy or over to the other
        if (f.mode === 'guard') { f.mode = 'rest'; f.until = clk + 30; }
        if (f.mode !== 'move' && f.mode !== 'thrust' && clk >= f.until) { f.n++;
          if (f.dummies.length > 1 && H(6) < 0.3) { const D = f.dummies[f.at = (f.at + 1) % f.dummies.length]; f.dummy = D.p; f.ang = D.ang; f.post = f.spot = D.post; f.mode = 'move'; }
          else if (H(2) < 0.35) { const a = f.ang + (H(3) - 0.5) * 1.4; f.spot = [f.dummy[0] + Math.cos(a) * BARRACKS_YARD.post, f.dummy[1] + Math.sin(a) * BARRACKS_YARD.post]; f.mode = 'move'; }
          else { f.mode = 'thrust'; f.left = 1 + Math.floor(H(4) * 3); } }
        want = f.spot;
      }
    }
    // set off only for a real step (0.3 tile; engaged: any), then all the way — no shuffle of a few ticks
    const mx = want ? want[0] - f.x : 0, mz = want ? want[1] - f.z : 0, md = Math.hypot(mx, mz), stepT = speed * sec;
    const moving = want ? (f.moving = md > (f.moving ? 0.02 : engaged ? 0.02 : 0.3)) : f.moving;
    if (want && moving && !(f.ready > 0) && !f.inAtk) { const k = Math.min(1, stepT / md); f.x += mx * k;   // (the spear raised first)
      f.z += mz * k; f.walk += Math.min(stepT, md); if (!stance || stance === 'back') face = Math.atan2(mz, mx); }
    else if (f.mode === 'move' && md <= 0.3) { f.mode = 'thrust'; f.left = 1 + Math.floor(H(5) * 3); }
    f.hd += ((((face - f.hd + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) * Math.min(1, sec * 8);   // (turned, not snapped)
    // The thrust on its own clock (f.atkT): begun from the guard — the spear levelled first ('ready', SPEAR_READY ticks)
    // — and always played to its end, the bout over, the foe gone or out of reach: never cut off mid-thrust. Fighting,
    // it keeps a spearman's pace, eased (±30%) toward the sim's reload so the blow lands with the hit.
    const fight = stance === 'fight' && g.cd > 0, wantAtk = !moving && (fight || (!stance && f.mode === 'thrust'));
    if (f.inAtk) {
      let rate = SPEAR_THRUST;
      if (fight) { const simT = ((1 - g.cd / UNITS.spearman.rof + (MIL_IMPACT.spearman || 0)) % 1 + 1) % 1, dp = ((simT - f.atkT + 1.5) % 1) - 0.5; rate *= 1 + Math.max(-0.3, Math.min(0.3, dp * 2)); }
      f.atkT += rate * dt;
      if (f.atkT >= 1) { f.atkT = 0;   // a thrust done: another, or the guard
        if (!fight && f.mode === 'thrust' && --f.left <= 0) { f.mode = 'rest'; f.until = clk + 30 + H(1) * 70; }
        if (!(fight || (!stance && f.mode === 'thrust'))) f.inAtk = false; }
    } else {
      f.ready = Math.max(0, Math.min(1, (f.ready || 0) + (wantAtk ? 1 : -1) * dt / SPEAR_READY));
      if (wantAtk && f.ready >= 1) { f.inAtk = true; f.atkT = 0; }
    }
    const kind = f.inAtk ? 'attack' : f.ready > 0 ? 'ready' : moving ? 'walk' : 'idle';
    if (kind !== f.kind) { f.kind = kind; f.since = clk; f.walk = 0; }   // (each walk from a neutral stride)
    f.t = kind === 'attack' ? f.atkT : kind === 'ready' ? f.ready : kind === 'walk' ? (f.walk / WALK_TILES.walk) % 1
      : ((clk * 0.004 + f.seed) % 1 + 1) % 1;
  }
}
// The female villager's dress [radius, art y] from the hem up (pov3d's DRESS_SHAPES.tunic)
const VIL_DRESS = [[0, -0.4], [4.2, -0.45], [4.95, -0.65], [5.3, -1.1], [5.1, -2.8], [4.8, -6], [4, -9.2], [2.3, -11.1], [1.4, -12], [0, -12.2]];
// A solid ellipsoid for line-of-sight tests in a projKit frame: centre c and its three half-axis vectors (kit coords).
// M maps a point's offset from c into the unit sphere's (inside: |M v| < 1).
function solidOf(c, a1, a2, a3){
  const det = a1[0] * (a2[1] * a3[2] - a2[2] * a3[1]) - a2[0] * (a1[1] * a3[2] - a1[2] * a3[1]) + a3[0] * (a1[1] * a2[2] - a1[2] * a2[1]);
  const cof = [[a2[1] * a3[2] - a2[2] * a3[1], a2[2] * a3[0] - a2[0] * a3[2], a2[0] * a3[1] - a2[1] * a3[0]],
               [a3[1] * a1[2] - a3[2] * a1[1], a3[2] * a1[0] - a3[0] * a1[2], a3[0] * a1[1] - a3[1] * a1[0]],
               [a1[1] * a2[2] - a1[2] * a2[1], a1[2] * a2[0] - a1[0] * a2[2], a1[0] * a2[1] - a1[1] * a2[0]]];
  return { c, cof, det, M: v => cof.map(r => (r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) / det) };
}
// The face: where the head (a sphere, radius 4 art px at hc) shows in front of what caps it — his hair (pov3d's hair
// ellipsoid at head-frame (−0.6, −15.6), radii 3.9 × 3.2 × 4.1) or a helmet (cap: [x, y, z, rx, ry, rz], head-frame art;
// mH maps head-frame art to kit coords), seen along
// the projection's line of sight V. Returns the outline's points on the sphere's mid-plane (kit coords: project with P),
// or null when no face shows (from behind).
function headFaceOutline(hc, mH, V, cap = [-0.6, -15.6, 0, 3.9, 3.2, 4.1]){
  const [cx, cy, cz, rx, ry, rz] = cap, R = 4, ch = mH(cx, cy, cz), a = [mH(cx + rx, cy, cz), mH(cx, cy - ry, cz), mH(cx, cy, cz + rz)].map(q => q.map((v, i) => v - ch[i])), sol = solidOf(ch, ...a), Mv = sol.M;
  // the mid-plane through the head's centre, square to the line of sight: e1, e2
  const t0 = Math.abs(V[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], cr = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  let e1 = cr(V, t0), l = Math.hypot(...e1); e1 = e1.map(v => v / l); const e2 = cr(V, e1);
  const mv = Mv(V), mvv = mv[0] * mv[0] + mv[1] * mv[1] + mv[2] * mv[2];
  // how far the face's surface stands in front of the hair's at (α, β) (< 0: covered, null: off the head)
  // (~470 calls a face, so written out without arrays: the same arithmetic, in the same order, as Mv(p))
  const [c0, c1, c2] = sol.cof, det = sol.det;
  const margin = (al, be) => { const r2 = al * al + be * be; if (r2 >= R * R) return null;
    const th = Math.sqrt(R * R - r2), p0 = hc[0] + al * e1[0] + be * e2[0] - ch[0], p1 = hc[1] + al * e1[1] + be * e2[1] - ch[1], p2 = hc[2] + al * e1[2] + be * e2[2] - ch[2];
    const m0 = (c0[0] * p0 + c0[1] * p1 + c0[2] * p2) / det, m1 = (c1[0] * p0 + c1[1] * p1 + c1[2] * p2) / det, m2 = (c2[0] * p0 + c2[1] * p1 + c2[2] * p2) / det;
    const b = 2 * (m0 * mv[0] + m1 * mv[1] + m2 * mv[2]), c = m0 * m0 + m1 * m1 + m2 * m2 - 1, D = b * b - 4 * mvv * c;
    return D < 0 ? th + 9 : th - (-b + Math.sqrt(D)) / (2 * mvv); };
  let best = null, bm = 0.05;
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) { const m = margin(i * 0.85, j * 0.85); if (m != null && m > bm) { bm = m; best = [i * 0.85, j * 0.85]; } }
  if (!best) return null;
  const out = [];
  for (let k = 0; k < 28; k++) { const an = k / 28 * 2 * Math.PI, dx = Math.cos(an), dy = Math.sin(an); let lo = 0, hi = 2 * R;
    for (let it = 0; it < 14; it++) { const mid = (lo + hi) / 2, m = margin(best[0] + dx * mid, best[1] + dy * mid); if (m != null && m > 0) lo = mid; else hi = mid; }
    const al = best[0] + dx * lo, be = best[1] + dy * lo; out.push([0, 1, 2].map(i => hc[i] + al * e1[i] + be * e2[i])); }
  return out;
}
const vil2DState = new Map();
// The actions the 2D rig draws (pov3d's animFrame poses), and the tool each holds; the rest keep the old art for now.
const VIL2D_POSE = { idle: villagerIdlePose, walk: villagerWalkPose, chop: chopPose, split: splitPose, mine: minePose, build: buildPose, haul: haulPose, row: rowPose,
  farm: mowPose, forage: foragePose, butcher: butcherPose, fight: fightPose, repair: repairPose,
  carry: t => ({ ...villagerWalkPose(t), hands: CARRY_HANDS }),
  flee: runPose, saw: sawPose,
  barrow: t => ({ ...villagerWalkPose(t), hands: BARROW_GRIPS }), plow: t => ({ ...villagerWalkPose(t), hands: BARROW_GRIPS, torso: { lean: 0.14 } }) };
// Pushing the wheelbarrow / the Heavy Plow (pov3d's barrowRig): both fists on the grips out in front of the belly
const BARROW_GRIPS = [[6.5, -6.5, -3.9], [6.5, -6.5, 3.9]];
const VIL2D_TOOL = { chop: 'axe', split: 'axe', mine: 'pick', build: 'mallet', farm: 'scythe', repair: 'mallet', butcher: 'knife', fight: 'knife' };
const VIL_SHOULDER = [2.4, -9.2, 5.3], VIL_TOOL_COL = { handle: '#8B4513', steel: '#b8bfc6', bright: '#f2f6fb', wood: '#b08850' };
// pov3d's tube: one smooth quadratic from a to c through the joint (its control ctl = 2·joint − (a+c)/2), sampled
const quadPts = (a, ctl, c, n = 6) => Array.from({ length: n + 1 }, (_, i) => { const u = i / n, k0 = (1 - u) * (1 - u), k1 = 2 * u * (1 - u), k2 = u * u;
  return a.map((v, j) => k0 * v + k1 * ctl[j] + k2 * c[j]); });
// a person's draw layers (drawPerson2D's DRAW ORDER; FAR_SIDE: beyond a horse's far flank, painted before the horse),
// and its pose cache: the parts built for a pose key
const FAR_SIDE = -40, BACK_TOOL = -30, FAR_ARM = -20, LEGS = -10, BODY = 0, NEAR_ARM = 50, HEAD = 100, HAIR_FRONT = 150, RAISED_ARM = 200, FRONT_TOOL = 210;
const PERSON_STEPS = 24, personCache = new Map(), PERSON_CACHE = isMobile ? 2000 : 4000;
// New poses a game frame may build (render() sets it, then lifts it): a battle's opening shows thousands of never-seen
// poses at once (~0.3 ms each) — past the budget a unit keeps last frame's pose and catches up a frame or two later.
// Unlimited outside render() (gallery, labs, the 3D view's billboards).
let poseBuildBudget = Infinity;
// The point a villager works on (pov3d's workTarget, in sim coords — a tile's centre at its integer): a resource
// tile's centre, the nearest point along a felled trunk, a carcass, the nearest point of a building's footprint
function villagerWorkTarget(e, kind){
  if ((kind === 'chop' || kind === 'saw' || kind === 'mine' || kind === 'forage') && e.gatherX >= 0) return [e.gatherX, e.gatherY];
  if (kind === 'split' && e.gatherX >= 0) { // along the fallen trunk (it falls toward +x −y: screen right)
    const L = TREE_TRUNK_H * 0.7, dx = Math.SQRT1_2, dy = -Math.SQRT1_2, u = Math.max(0.15, Math.min(1, ((e.x - e.gatherX) * dx + (e.y - e.gatherY) * dy) / L));
    return [e.gatherX + dx * L * u, e.gatherY + dy * L * u]; }
  const foot = b => [Math.max(b.x - 0.5, Math.min(b.x + (b.w || 1) - 0.5, e.x)), Math.max(b.y - 0.5, Math.min(b.y + (b.h || 1) - 0.5, e.y))];
  if (kind === 'butcher') { const t = entitiesById.get(e.target); if (t) return t.type === 'building' ? foot(t) : [t.x, t.y]; }
  if ((kind === 'build' || kind === 'repair') && e.buildTarget) { const b = entitiesById.get(e.buildTarget); if (b) return foot(b); }
  return null;
}
// Where a villager is drawn (pov3d's, the shared reach): at work, turned to its target and stepped in so the tool meets
// it — as far as the sim lets it stand off, ≤ 1.6 tiles from its sim spot; off its spot, it walks there (legs and
// all, at WALK_IN), else it rides its sim spot. Viewer-only state on S. Returns { act, hd } or null (its own dir).
const WALK_IN = 0.9;   // tiles per game-second a villager steps to its work spot at (a walk)
function villagerWorkSpot(e, act, S){
  const dt = window._maskDraw ? 0 : simDt(S, 'wt');   // (game seconds: the walk-in keeps the sim's pace)
  const W = villagerWorkReach()[act.kind], T = W && villagerWorkTarget(e, act.kind), mv = isDrawnMoving(e);
  let tx = e.x, ty = e.y, hd = null;
  const prx = S.prx ?? e.x, pry = S.pry ?? e.y; if (!window._maskDraw) { S.prx = e.x; S.pry = e.y; } // (its true spot last frame)
  if (T) { const ph = Math.atan2(T[1] - e.y, T[0] - e.x), c = Math.cos(ph), sn = Math.sin(ph), px = T[0] - (W[0] * c - W[1] * sn), py = T[1] - (W[0] * sn + W[1] * c);
    if ((px - e.x) ** 2 + (py - e.y) ** 2 < 1.6 * 1.6) { tx = px; ty = py; }
    if (!mv || !e.path.length) hd = ph; } // (a step into its place, path-less — a press — is a sidestep: it keeps facing its work)
  if (S.wx == null || (S.wx - tx) ** 2 + (S.wy - ty) ** 2 > 4) { S.wx = tx; S.wy = ty; return hd == null ? null : { act, hd }; }
  if (mv && !T) { // leaving a work spot on the move: the step-in offset walks off (on the sim clock), never pops — the
    // offset from where it stood last frame, so its own walk isn't counted as offset (else it lagged and snapped)
    const ox = S.wx - prx, oy = S.wy - pry, od = Math.hypot(ox, oy), k = od > 0.01 ? Math.max(0, od - WALK_IN * dt) / od : 0;
    if (!window._maskDraw) { S.wx = tx + ox * k; S.wy = ty + oy * k; } return hd == null ? null : { act, hd }; }
  if (window._maskDraw) return hd == null ? null : { act, hd };
  const dx = tx - S.wx, dy = ty - S.wy, d = Math.hypot(dx, dy);
  if (!mv && d > 0.03) { // walking into its work spot (or back out of it): a walk, a load in hand stays in hand
    const step = Math.min(d, WALK_IN * dt), wk = act.opt && act.opt.load ? 'carry' : 'walk';
    S.wx += dx / d * step; S.wy += dy / d * step; S.inStride = (S.inStride || 0) + step;
    return { act: { kind: wk, t: ((S.inStride / WALK_TILES[wk]) % 1 + 1) % 1, opt: act.opt }, hd: Math.atan2(dy, dx) }; }
  const f = Math.min(1, dt * 10); S.wx += dx * f; S.wy += dy * f;
  return hd == null ? null : { act, hd };
}
// Which of two things a person is made of is nearer the eye where they cross on screen. A node: its parts, and s: balls
// along it, [screen x, y, depth along the line of sight, radius, how far it stands out toward the eye]. Read at every
// ball of either: the front of each there, averaged (each point's word capped, so one deep spot can't outvote the rest).
function nodeFront(s, x, y){ let f = -Infinity; for (const b of s) { const q = ((x - b[0]) ** 2 + (y - b[1]) ** 2) / (b[3] * b[3]); if (q < 1) f = Math.max(f, b[2] + b[4] * Math.sqrt(1 - q)); } return f; }
function nodeNearer(A, B){ let sum = 0, n = 0;   // > 0: A over B; 0: they don't cross
  if (A.x0 > B.x1 || B.x0 > A.x1 || A.y0 > B.y1 || B.y0 > A.y1) return 0;
  for (const S of [A.s, B.s]) for (const p of S) { const a = nodeFront(A.s, p[0], p[1]); if (a === -Infinity) continue; const b = nodeFront(B.s, p[0], p[1]); if (b === -Infinity) continue;
    sum += Math.max(-2, Math.min(2, a - b)); n++; }
  return n ? sum / n : 0; }
// A person's drawing order, settled by depth: the layers (BACK_TOOL…FRONT_TOOL) say what goes over what by default; where
// two things cross on screen and the one that is clearly nearer (ORDER_SURE, art px) lies under the other, it comes over it. The body and the head
// stay put: the arms, hands, weapon and shield move round them. (node.over: what it always lies over — a fist on its handle)
const WALKS = new Set(['walk', 'gallop', 'flee']), ORDER_SURE = 0.45, ORDER_SURE_BODY = 1;   // (with a weapon, tool or shield in it; between arms, body and head)
// loop: what the tally says of each pair (orderTally), so no near-tie flickers from one step to the next.
const LOOPS = new Set(['walk', 'gallop', 'idle']), orderTallies = new Map();
let openTally = null;   // (the one being taken: buildPerson runs for its nodes alone)
// What a tally's runs built, kept a while: the same step is wanted next, for painting (taken once: settling it moves its parts).
const tallyBuilt = new Map(), TALLY_BUILT_MAX = 256;
// How far each pair of nodes lies apart in depth over several steps of the action: a walk's or an idle's over its whole
// cycle (one order for every step of it), any other's over this step and the ones either side.
function orderTally(key, act, build){
  const loops = LOOPS.has(act.kind), t0 = act.t, at = q => { q = (Math.round(q * PERSON_STEPS) % PERSON_STEPS + PERSON_STEPS) % PERSON_STEPS; const k = key + '@' + q; let s = orderTallies.get(k);
    if (!s) { orderTallies.set(k, s = new Map()); openTally = { open: true, sum: s, key: k }; act.t = q / PERSON_STEPS; try { build(); } finally { act.t = t0; openTally = null; } } return s; };
  while (orderTallies.size > 6000) orderTallies.delete(orderTallies.keys().next().value);   // (oldest out, never all at once)
  const whole = loops && orderTallies.get(key); if (whole) return whole;
  const sum = new Map(), h = 1 / PERSON_STEPS;
  for (const q of loops ? [0, 0.25, 0.5, 0.75] : [t0, t0 - h, t0 + h]) for (const [k, v] of at(q)) {
    if (typeof v === 'number') { if (loops && !sum.has(k)) sum.set(k, v); } else { const s = sum.get(k) || [0, 0]; s[0] += v[0]; s[1] += v[1]; sum.set(k, s); } }
  const res = { sum, loops }; if (loops) orderTallies.set(key, res); return res;
}
function settleOrder(nodes, loop){
  const N = nodes.length, own = p => !(Object.getOwnPropertyDescriptor(p, 'd') || {}).get;
  for (const n of nodes) { n.d = (n.name.startsWith('upper') ? Math.max : Math.min)(...n.ps.map(p => p.d));   // (the sleeve over its own forearm)
    n.x0 = n.y0 = Infinity; n.x1 = n.y1 = -Infinity; for (const b of n.s) { n.x0 = Math.min(n.x0, b[0] - b[3]); n.x1 = Math.max(n.x1, b[0] + b[3]); n.y0 = Math.min(n.y0, b[1] - b[3]); n.y1 = Math.max(n.y1, b[1] + b[3]); } }
  // (a layer is one of the loop's too: an arm swung a shade past the body's middle doesn't jump behind it and back)
  let moved = false;
  if (loop && (loop.open || loop.loops)) for (const n of nodes) if (n.limb) { if (!loop.sum.has(n.name)) loop.sum.set(n.name, n.d); const d = loop.sum.get(n.name); if (Math.abs(d - n.d) > 1) moved = true; n.d = d; }
  nodes.sort((a, b) => a.d - b.d);
  const under = nodes.map(() => new Set());   // under[i]: what must be painted before i
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) { const a = nodes[i], b = nodes[j]; if (a.fixed && b.fixed) { under[j].add(i); continue; }
    if (b.over && b.over.includes(a.name)) { under[j].add(i); continue; } if (a.over && a.over.includes(b.name)) { under[i].add(j); moved = true; continue; }
    
    // (one arm's own pieces keep their order, and so does an arm that only swings: their depths cross and re-cross every stride)
    if ((a.limb && a.limb === b.limb) || (a.swings && !b.gear) || (b.swings && !a.gear)) { under[j].add(i); continue; }
    const pair = a.name < b.name ? a.name + ' ' + b.name : b.name + ' ' + a.name, sg = a.name < b.name ? 1 : -1;
    if (loop && loop.open) { const w = nodeNearer(a, b); if (w) { const s = loop.sum.get(pair) || [0, 0]; s[0] += sg * w; s[1]++; loop.sum.set(pair, s); } continue; }
    const s = loop && loop.sum.get(pair), v = loop ? (s ? sg * s[0] / s[1] : 0) : nodeNearer(a, b); if (!v) continue;
    if (v > (a.gear || b.gear ? ORDER_SURE : ORDER_SURE_BODY)) { under[i].add(j); moved = true; } else under[j].add(i); }
  if (!moved || (loop && loop.open)) return;
  const out = [], left = new Set(nodes.keys());
  while (left.size) { let pick = -1; for (const i of left) { let free = true; for (const u of under[i]) if (left.has(u)) { free = false; break; } if (free) { pick = i; break; } }
    if (pick < 0) pick = left.values().next().value;   // (a ring of three: the layers decide)
    left.delete(pick); out.push(nodes[pick]); }
  // new depths: a mover's place among the body and the head, in turn; what it was over the horse's head for stays (p.top)
  const lo = [FAR_ARM - 9, BODY + 10, RAISED_ARM + 10]; let zone = 0, k = 0;
  for (const n of out) { if (n.fixed) { zone = n.name === 'head' ? 2 : 1; k = 0; continue; }
    const d0 = zone === 0 && n.d > LEGS && n.d < BODY ? n.d : lo[zone] + 0.1 * ++k;   // (a shield behind him, over his legs, stays there)
    n.ps.filter(own).sort((p, q) => p.d - q.d).forEach((p, i) => { p.top = p.d >= FRONT_TOOL; p.d = d0 + i * 0.001; }); }
}
const ARC15 = Array.from({ length: 15 }, (_, i) => { const t = -Math.PI / 2 + i / 14 * Math.PI; return [Math.cos(t), Math.sin(t)]; });   // (a half circle's steps: the crescents')
function drawPerson2D(e){
  let S = vil2DState.get(e.id); if (!S) vil2DState.set(e.id, S = { px: e.x, py: e.y, stride: 0 });
  if (!window._maskDraw) S.stride += Math.hypot(...walkedSince(S, e));
  // a corpse (drawCorpse sets __deathAge): the staged death, the whole body going over backward about a pivot behind the
  // heels (fall, as the 3D's)
  // a soldier (soldierAction, SOLDIER_POSE) or a villager (villagerAction, VIL2D_POSE): one body, its gear by unit
  const soldier = e.utype !== 'villager', eq = soldier ? { ...soldierGear(e), pitch: ARROW_PITCH_2D } : null, dying = e.__deathAge != null;
  // (__act: a figure that isn't a unit — a barracks' yard guard — says what it does outright)
  let act = dying ? { kind: 'die', t: 0, opt: {} } : e.__act ? e.__act : soldier ? soldierAction(e, S.stride, animTick) : villagerAction(e, S.stride, animTick);
  // a villager at work (pov3d's): turned to what it works on and stepped in so its tool meets it (villagerWorkReach) —
  // walking there, and back out after, rather than popping; drawn there (S.wx/S.wy, its drawn spot), facing it
  let hd = (e.dir || 0) * Math.PI / 4;
  // a bowman loosing faces its mark (its arrows fly there from the bow: projEnds), not the nearest of the 8 ways
  const mark = e.utype === 'archer' && !eq.civ && act.kind === 'attack' && e.target != null ? entitiesById.get(e.target) : null;
  if (mark) { const c = mark.type === 'building' ? centerOf(mark) : mark; if (c.x !== e.x || c.y !== e.y) hd = Math.atan2(c.y - e.y, c.x - e.x); }
  // (__ride: a figure something carries — a fishing ship's crew — drawn exactly where it's put, never easing into a work spot of its own)
  if (!soldier && !dying && !e.__ride) { const spot = villagerWorkSpot(e, act, S); if (spot) { act = spot.act; hd = spot.hd; } }
  if (!dying && !e.__ride && !e.__act) hd = artTurn(e, hd / Math.PI * 4) * Math.PI / 4;
  // (phases snap to PERSON_STEPS a cycle: each pose is built once and cached — the 3D's pose cache, in 2D)
  if (!dying) { act.t = (Math.round(act.t * PERSON_STEPS) % PERSON_STEPS) / PERSON_STEPS; if (act.legs) act.legs.t = (Math.round(act.legs.t * PERSON_STEPS) % PERSON_STEPS) / PERSON_STEPS; }
  // a rider sits on the horse rig (horse2D): his seat 14 px up (pov3d's riderFig), riding the gait's rise
  const horse = soldier && isMountedUnit(e.utype) && !dying ? horse2D(e, teamColor(e.team)) : null;
  // a dead rider: his horse goes down (horseDeath2D) and he's thrown clear — off its falling side in an arc, landing on
  // his back (pov3d's cavalryFrame: from the saddle, 0.25 tile on and 0.72 tile across)
  const still = dying && e.__deathAge >= DEATH_STILL ? _stillCorpse.get(e) : null;
  const fallen = dying && isMountedUnit(e.utype) ? (still ? still.fallen : horseDeath2D(e, e.__deathAge, teamColor(e.team))) : null;
  const thrown = fallen ? Math.max(0, Math.min(1, (e.__deathAge - 150) / 650)) : 0;
  const hq = Math.round(hd / (2 * Math.PI) * 64);   // (the heading in 64 steps: the cache key)
  const key = dying ? null : [e.utype + (e.__ride ? '^' : ''), e.female ? 1 : 0, teamColor(e.team), hq, act.kind, act.t, act.legs ? act.legs.t : '',
    JSON.stringify(act.opt), horse ? [Math.round(horse.gait.bob * 40), Math.round((horse.gait.nod || 0) * 100), isUnitMoving(e) ? 1 : 0, horse.frontHead ? 1 : 0].join(',') : ''].join('|');
  let parts = still ? still.parts : key && lruGet(personCache, key);
  if (!parts && poseBuildBudget <= 0 && S.parts && !dying) parts = S.parts;   // (the outline pass too: it must match the sprite)
  if (!parts) { poseBuildBudget--; parts = buildPerson(); if (key) lruSet(personCache, key, parts, PERSON_CACHE);
    else if (dying && e.__deathAge >= DEATH_STILL) _stillCorpse.set(e, { parts, fallen }); }
  if (!dying) S.parts = parts;
  function buildPerson(){
  const tkey = dying || openTally ? '' : [e.utype, e.__ride ? 1 : 0, e.female ? 1 : 0, hq, act.kind, JSON.stringify(act.opt)].join('|');
  const loop = dying || openTally ? openTally : orderTally(tkey, act, buildPerson);
  // (only what the tally's key tells apart: not a rider on his horse's gait, a walker's own legs, gear it doesn't name)
  const sameBuild = !dying && !horse && !act.legs && (!soldier || !!act.opt.eq);
  if (sameBuild && !openTally) { const k = tkey + '@' + Math.round(act.t * PERSON_STEPS) % PERSON_STEPS, b = tallyBuilt.get(k);
    if (b && b.tc === teamColor(e.team)) { tallyBuilt.delete(k); if (b.settle) settleOrder(b.nodes, loop); return b.parts.sort((p, q) => p.d - q.d); } }
  const pose = fallen ? () => riderPose('die', thrown, eq) : dying ? () => villagerDeathPose(e.__deathAge) : horse ? () => riderPose(act.kind, act.t, eq, horse.gait) : soldier ? () => soldierPose2D(e.utype, act, eq) : act.kind === 'row' ? t => rowPose(t, false, !!act.opt.aft) : VIL2D_POSE[act.kind];
  const o = pose(act.t), tool = !soldier && (VIL2D_TOOL[act.kind] || (act.kind === 'walk' && act.opt.tool)), up = act.opt.up || {};
  if (act.kind === 'walk' && tool) o.hands = [o.hands[0], VIL_SHOULDER];              // a work tool on the shoulder, the other arm swinging
  const kit = soldier && !eq.civ, C = HUMAN_COL, dress = !kit && !!e.female, tc = teamColor(e.team), bob = o.bob || 0, TAU = Math.PI * 2;
  const { P, depth, faces, view, parts, add, blob, tube } = projKit(hq * Math.PI / 32);
  const fall = o.fall || 0, cf = Math.cos(fall), sf = Math.sin(fall);
  const rX = horse ? -0.8 : fallen ? -0.8 + 0.25 * HORSE_TILE * thrown : 0, rZ = fallen ? -0.72 * HORSE_TILE * thrown : 0;
  const rU = horse ? 14 + horse.gait.bob * (isUnitMoving(e) ? 0.55 : 0.85) * 1.35 : fallen ? 14 * (1 - thrown) + 0.18 * HORSE_TILE * Math.sin(Math.PI * thrown) : 0;
  // a thrown rider keeps his seat and rolls over sideways, about his seat, onto the −z side he lands on (pov3d's rotation.x = −lie)
  let lie = fallen ? (Math.PI / 2) * thrown ** 1.3 : 0; if (fallen && e.__deathAge > 800 && e.__deathAge < 1050) lie *= 1 - 0.06 * Math.sin((e.__deathAge - 800) / 250 * Math.PI);
  const cLie = Math.cos(lie), sLie = Math.sin(lie);
  const K = q => { const dx = q[0] + 2.4, u = 5 - q[1] + bob, x = -2.4 + dx * cf - u * sf, y = dx * sf + u * cf;   // art (y down) → the kit's (up), fallen
    return [x + rX, y * cLie + q[2] * sLie + rU, q[2] * cLie - y * sLie + rZ]; };
  // the torso turns at the hips [0, −3]: lean tips it forward, yaw turns it, dip sinks it; the head turns at the neck
  const tor = o.torso || {}, ty = tor.yaw || 0, tl = -(tor.lean || 0), dip = tor.dip || 0, hy = o.headYaw || 0;
  const U = q => { const dx = q[0], du = -(q[1] + 3), dz = q[2], x1 = dx * Math.cos(tl) - du * Math.sin(tl), u1 = dx * Math.sin(tl) + du * Math.cos(tl);
    return [x1 * Math.cos(ty) + dz * Math.sin(ty), -3 - u1 + dip, -x1 * Math.sin(ty) + dz * Math.cos(ty)]; };
  const Uinv = q => { const x2 = q[0], z2 = q[2], u1 = -(q[1] - dip + 3), x1 = x2 * Math.cos(ty) - z2 * Math.sin(ty), dz = x2 * Math.sin(ty) + z2 * Math.cos(ty);
    return [x1 * Math.cos(tl) + u1 * Math.sin(tl), -3 - (-x1 * Math.sin(tl) + u1 * Math.cos(tl)), dz]; };
  const Hd = q => { const dx = q[0], dz = q[2]; return U([dx * Math.cos(hy) + dz * Math.sin(hy), q[1], -dx * Math.sin(hy) + dz * Math.cos(hy)]); };
  const mU = (x, y, z) => K(U([x, y, z])), mH = (x, y, z) => K(Hd([x, y, z])), mG = (x, y, z) => K([x, y, z]);
  // DRAW ORDER, fixed layers (as the 2D art): a tool held behind, the far arms, the legs, the body, the near arms (under
  // the head: the shoulders tuck in below the chin and her hair), the head (hair, face, eyes), arms raised in front,
  // a tool held in front (the fists over its handle). Each arm splits at the elbow: the upper arm goes by its shoulder's
  // side; the forearm comes over the head when raised above the shoulders in front, and a far arm gripping a tool held
  // in front brings its forearm round to it; a hand swung back behind the body goes behind it. A tool is in front when
  // its head, or the fists on it, are nearer than the body's middle.
  const bodyD = (q => depth(q[0], q[2]))(mU(0, -6, 0)), nearer = q => depth(q[0], q[2]) > bodyD;
  const grips = ({ chop: [0, 1], split: [0, 1], mine: [0, 1], build: [0, 1], farm: [0, 1], repair: [1], butcher: [1], fight: [1], walk: [1] }[act.kind] || []).slice();
  let toolFront = false, toolHead = null, bodyOutline = null;
  // (what settleOrder compares: the parts added since the last mark, as balls along pts — r: radius on screen, b: toward the eye)
  const nodes = []; let marked = 0;
  const mark = (name, pts, r, b = r, o) => { if (parts.length > marked) nodes.push({ name, gear: !/^(body|head|upper|fore|fist)/.test(name), ps: parts.slice(marked), s: pts.map(q => [...P(...q), q[0] * view[0] + q[1] * view[1] + q[2] * view[2], r, b]), ...o }); marked = parts.length; };
  const skip = () => { marked = parts.length; }, steps = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a.map((v, j) => v + (b[j] - v) * i / n));
  // a screen point inside the body's outline (the hand behind it is hidden there)
  const overBody = q => { const [x, y] = q; let inside = false;
    for (let i = 0, j = bodyOutline.length - 1; i < bodyOutline.length; j = i++) { const [xi, yi] = bodyOutline[i], [xj, yj] = bodyOutline[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; } return inside; };
  // a shaded side away from the light (upper left): on an ellipse, a crescent; on any outline, what a shifted copy leaves
  const SHADE = 'rgba(20,10,50,0.2)';
  const crescent = (b, d, grp, k0 = 0.5, col = SHADE) => { const a0 = Math.atan2(0.8, 0.6) - b.rot, c = Math.cos(b.rot), s = Math.sin(b.rot), ca = Math.cos(a0), sa = Math.sin(a0);
    const ps = [], pt = (k, i) => { const u0 = k * ARC15[i][0], v0 = ARC15[i][1], u = (u0 * ca - v0 * sa) * b.r1, v = (u0 * sa + v0 * ca) * b.r2; ps.push([b.c[0] + u * c - v * s, b.c[1] + u * s + v * c]); };
    for (let i = 0; i <= 14; i++) pt(1, i); for (let i = 14; i >= 0; i--) pt(k0, i);
    add(col, d, () => { X.moveTo(...ps[0]); for (const q of ps.slice(1)) X.lineTo(...q); X.closePath(); }, grp, false); };
  const SKIN_SHADE = 'rgba(60,20,20,0.16)';
  const shadeClip = (path, d, grp, w) => add(SHADE, d, () => { X.save(); X.beginPath(); path(); X.clip(); X.beginPath(); X.rect(-200, -200, 400, 400); X.translate(-w, -w * 0.8); path(); X.fill('evenodd'); X.restore(); X.beginPath(); }, grp, false);
  // torso / dress

  if (dress) { const rings = []; for (let i = 0; i + 1 < VIL_DRESS.length; i++) { const [r0, y0] = VIL_DRESS[i], [r1, y1] = VIL_DRESS[i + 1], n = Math.max(1, Math.ceil(Math.abs(y1 - y0) / 0.5));
      for (let j = 0; j < n; j++) { const u = j / n; rings.push([r0 + (r1 - r0) * u, y0 + (y1 - y0) * u]); } }
    // (a lathe seen from above at an angle: its outline is the hull of its rings — the profile narrows from the hem up —
    // one crisp polygon, not a pile of overlapping ellipses whose soft edges stack up)
    const pts = []; for (const [r, y] of rings) for (let k = 0; k < 24; k++) { const th = k / 24 * TAU; pts.push(P(...mU(r * Math.cos(th), y, r * Math.sin(th)))); }
    const hl = loadHull(pts); bodyOutline = hl; add(tc, BODY, () => { X.moveTo(...hl[0]); for (const q of hl.slice(1)) X.lineTo(...q); X.closePath(); }, 'body');
    shadeClip(() => { X.moveTo(...hl[0]); for (const q of hl.slice(1)) X.lineTo(...q); X.closePath(); }, BODY + 0.001, 'body', 1.8);
  } else { const t = blob(tc, mU, 0, -6, 0, 4.6, 5, 4.2, 'body'); t.pt.d = BODY; crescent(t, BODY + 0.001, 'body');
    // armor over the tunic (pov3d's armorMat, the 2D read): SCALE — forge-steel scallop rows over the lower torso, the
    // chest left team colour; CHAIN — steel over the whole torso, finer rows, a faint team wash
    if (kit && eq.torso) { const tp = t.pt.path, chain = eq.torso === 'chain', top = t.c[1] - t.r2 + (chain ? 0 : t.r2 * 0.95), M = eq.metal;
      let rows = null;   // (the rows of scales as one path, built once: the pose is cached)
      add(M, BODY + 0.0001, () => { X.save(); X.beginPath(); tp(); X.clip(); X.fillStyle = M; X.fillRect(t.c[0] - 12, top, 24, 30);
        if (chain) { X.globalAlpha = 0.18; X.fillStyle = tc; X.fillRect(t.c[0] - 12, top, 24, 30); X.globalAlpha = 1; }
        X.strokeStyle = 'rgba(0,0,0,0.28)'; X.lineWidth = 0.6 / UNIT_SCALE; const r = chain ? 0.9 : 1.4;
        if (!rows) { rows = new Path2D(); for (let y = top + r, i = 0; y < t.c[1] + t.r2 + 2; y += r * 1.3, i++) for (let x = t.c[0] - 12 + (i % 2) * r; x < t.c[0] + 12; x += r * 2) { rows.moveTo(x + r, y); rows.arc(x, y, r, 0, Math.PI); } }
        X.stroke(rows); X.restore(); X.beginPath(); }, 'body', false); }
    bodyOutline = Array.from({ length: 24 }, (_, i) => { const a = i / 24 * TAU, x = t.r1 * Math.cos(a), y = t.r2 * Math.sin(a); return [t.c[0] + x * Math.cos(t.rot) - y * Math.sin(t.rot), t.c[1] + x * Math.sin(t.rot) + y * Math.cos(t.rot)]; }); }
  mark('body', dress ? [[-1.6, 5], [-4, 4.9], [-6.5, 4.4], [-9, 3.7]].map(q => mU(0, q[0], 0)) : [-8, -7, -6, -5, -4].map(y => mU(0, y, 0)), dress ? 4.6 : 4.2, dress ? 4.6 : 4, { fixed: true });
  // a rider's legs astride: the thigh curving out round the barrel, the shin down the flank to the stirrup (pov3d's
  // human() riding); the far one goes behind the horse
  // (by its side alone; from right behind — aftleg — both show: the thigh over the horse's back, the rest behind its rump)
  if (o.riding) for (const s of [-1, 1]) { const lg = riderLeg(s, o.riding), at = v => depth(...(q => [q[0], q[2]])(mG(...v))), far = at(lg.foot) - at([lg.foot[0], lg.foot[1], 0]) < -0.5, aft = !far && at(lg.foot) < bodyD, g = far ? 'farleg' : aft ? 'aftleg' + s : 'legs';
    if (aft) (parts.aftLegs = parts.aftLegs || []).push(quadPts(lg.hip, lg.ctrl, lg.foot, 16).map(q => P(...K(q))));
    tube(C.leg, quadPts(lg.hip, lg.ctrl, lg.foot).map(K), 1.15, g).d = LEGS; artTube({ P, add }, quadPts(lg.hip, lg.ctrl, lg.foot).map(K), 1.15, LEGS + 0.0025, g, 0.9);
    blob(C.boot, mG, ...lg.boot, 1.8, 1, 1.3, g).pt.d = LEGS + 0.005; }
  // legs (behind the tunic: only what shows below it), knee forward, a boot
  if (!o.riding) for (const s of [-1, 1]) { const [fx, lift] = (o.feet && o.feet[s > 0 ? 1 : 0]) || [0, 0], z = s * (dress ? 1.9 : 2.2), hipY = (dress ? -2 : -3) + dip;
    const foot = [fx + 0.5, 3.7 - lift, z], hip = [0, hipY, z], seg = (3.7 - (dress ? -2 : -3)) / 2 * 1.02;
    const dx = foot[0] - hip[0], dy = foot[1] - hip[1], d = Math.hypot(dx, dy) || 1e-6, h = Math.sqrt(Math.max(0, seg * seg - d * d / 4));
    const kn = [(hip[0] + foot[0]) / 2 + dy / d * h, (hip[1] + foot[1]) / 2 - dx / d * h, z];
    tube(C.leg, quadPts(hip, kn.map((v, i) => 2 * v - (hip[i] + foot[i]) / 2), foot).map(K), dress ? 0.85 : 0.95, 'legs').d = LEGS + 0.01 * depth(foot[0], z);
    artTube({ P, add }, quadPts(hip, kn.map((v, i) => 2 * v - (hip[i] + foot[i]) / 2), foot).map(K), dress ? 0.85 : 0.95, LEGS + 0.0025 + 0.01 * depth(foot[0], z), 'legs', 0.9);
    blob(C.boot, mG, fx + 0.6, 3.9 - lift, z, dress ? 1.3 : 1.5, 0.9, dress ? 1 : 1.2, 'legs').pt.d = LEGS + 0.005 + 0.01 * depth(foot[0], z); }
  skip();
  // head; the hair over it; the face — a patch of the head on its front, clipped to the head — over the hair where the
  // front faces us (so hair frames a face head-on, shows behind it in profile, and covers the head from behind); eyes
  const head = blob(C.skin, mH, 0, -14, 0, 4, 4, 4, 'head'); head.pt.d = HEAD;
  const hc = head.o, H0 = HEAD, fw = mH(4, -14, 0), front = faces([fw[0] - hc[0], fw[1] - hc[1], fw[2] - hc[2]]);
  if (kit && eq.helmet === 'great') {
    // the knight's great helm (pov3d's): a flat-topped steel pail over the whole head, a T of cuts to see and breathe,
    // eyes peering out, a team plume on top
    const rings = []; for (const y of [-19, -10.2]) for (let k = 0; k < 24; k++) { const a = k / 24 * TAU, r = y < -15 ? 4.3 : 4.5; rings.push(P(...mH(r * Math.cos(a), y, r * Math.sin(a)))); }
    const hl = loadHull(rings); add('#c6cdd8', H0 + 0.1, () => { X.moveTo(...hl[0]); for (const q of hl.slice(1)) X.lineTo(...q); X.closePath(); }, 'head');
    const topRing = Array.from({ length: 24 }, (_, k) => { const a = k / 24 * TAU; return P(...mH(4.3 * Math.cos(a), -19, 4.3 * Math.sin(a))); });
    if (faces([0, 1, 0]) > 0) add('#d6dce5', H0 + 0.11, () => { X.moveTo(...topRing[0]); for (const q of topRing.slice(1)) X.lineTo(...q); X.closePath(); }, 'head', false); // the flat top
    if (front > 0.15) { const slit = (z0, z1, y0, y1) => { const ps = [[z0, y0], [z1, y0], [z1, y1], [z0, y1]].map(([z, y]) => P(...mH(4.4, y, z))); add('#1c1c1c', H0 + 0.2, () => { X.moveTo(...ps[0]); for (const q of ps.slice(1)) X.lineTo(...q); X.closePath(); }, 'head', false); };
      slit(-3.2, 3.2, -14.6, -16); slit(-0.55, 0.55, -11.5, -15);                                                         // the eye slit and the breathing slit
      for (const z of [-1.5, 1.5]) blob('#ffffff', mH, 4.55, -15.3, z, 0.5, 0.45, 0.6, 'head', 0, false).pt.d = H0 + 0.21; }   // eyes peering out
    blob(tc, mH, 0, -20.5, 0, 1.8, 2.6, 1.2, 'head').pt.d = H0 + 0.3;                                                     // the team plume
  } else if (kit) {
    // the helmet (pov3d's human() hats: hood, kettle, Norman, spiked) over the head, the face traced in front of it
    const hm = SOLDIER_HELM[eq.helmet] || SOLDIER_HELM.hood, hcol = eq.helmet === 'hood' ? tc : hm[6];
    if (eq.helmet !== 'kettle') { const hb = blob(hcol, mH, ...hm.slice(0, 6), 'head'); hb.pt.d = H0 + 0.1; artCrescent({ add }, hb, H0 + 0.15, 'head', 0.5); }
    const u0 = mH(0, 0, 0), under = eq.helmet === 'kettle' && faces(mH(0, -1, 0).map((v, i) => v - u0[i])) <= 0, face = under ? null : headFaceOutline(hc, mH, view, hm);   // (under: seen from below its brim)
    if (face) { const hp = head.pt.path, fp = face.map(q => P(...q));
      add(C.skin, H0 + 0.2, () => { X.save(); X.beginPath(); hp(); X.clip(); X.beginPath(); X.moveTo(...fp[0]); for (const q of fp.slice(1)) X.lineTo(...q); X.closePath(); X.fill(); X.restore(); X.beginPath(); }, 'head', false); }
    // a ring round the helmet at height y, radius r: its points, and which face us (the near arc)
    const ringPts = (cx, y, r) => Array.from({ length: 33 }, (_, i) => { const a = i / 32 * TAU, q = mH(cx + r * Math.cos(a), y, r * Math.sin(a)), c = mH(cx, y, 0);
      return { q, near: depth(q[0], q[2]) > depth(c[0], c[2]) }; });
    if (eq.helmet === 'kettle') {  // a wide brim with the dome standing on it: seen from above the dome hides the brim's far side, from below the brim hides the dome's foot, and the head stands in front of the brim
      const y0 = -15.2, up = mH(0, y0 - 1, 0).map((v, i) => v - mH(0, y0, 0)[i]), above = faces(up) > 0, foot = new Set(), pts = [];
      const br = blob(hm[6], mH, 0, y0, 0, 5.6, 0.7, 5.6, 'head'); br.pt.d = H0 + (above ? 0.4 : 0.1); artCrescent({ add }, br, br.pt.d + 0.0005, 'head', 0.6);
      // (its own line along the edge over the face; none where it meets the dome, at any tilt)
      const c0 = P(...mH(0, y0, 0)), c1 = P(...mH(0, y0 - 1, 0)), lowS = -(c1[0] - c0[0]) * Math.sin(br.rot) + (c1[1] - c0[1]) * Math.cos(br.rot) > 0 ? Math.PI : 0;
      const edge = (r, r2, s0) => () => { const f = s0 ? -1 : 1; X.moveTo(br.c[0] + f * r * Math.cos(br.rot), br.c[1] + f * r * Math.sin(br.rot)); X.ellipse(br.c[0], br.c[1], r, Math.max(0.2, r2), br.rot, s0, s0 + Math.PI); };
      if (above) add(hm[6], H0 + 0.401, edge(br.r1, br.r2, lowS), 'head', false).line = true;
      else { const hs = [], R = Math.sqrt(16 - (y0 + 14) ** 2);   // (the head under the brim, and the line where they meet)
        for (let i = 0; i <= 6; i++) { const y = y0 + (-10 - y0) * i / 6, rr = Math.sqrt(Math.max(0, 16 - (y + 14) ** 2)); for (let k = 0; k < 24; k++) hs.push(P(...mH(rr * Math.cos(k / 24 * TAU), y, rr * Math.sin(k / 24 * TAU)))); }
        add(C.skin, H0 + 0.2, loadPoly(loadHull(hs)), 'head', false); const m = R / 5.6, ln = add('rgba(0,0,0,0)', H0 + 0.201, edge(br.r1 * m, br.r2 * m, Math.PI - lowS), 'head', false); ln.line = true; }
      const a0 = -Math.asin((y0 - hm[1]) / hm[4]);
      for (let i = 0; i < 6; i++) { const a = a0 + (Math.PI / 2 - a0) * i / 6, r = hm[3] * Math.cos(a), y = hm[1] - hm[4] * Math.sin(a);
        for (let k = 0; k < 24; k++) { const b = k / 24 * TAU, q = P(...mH(r * Math.cos(b), y, r * Math.sin(b))); pts.push(q); if (!i) foot.add(q); } }
      pts.push(P(...mH(0, hm[1] - hm[4], 0)));
      const hl = loadHull(pts), n = hl.length, i0 = hl.findIndex((q, i) => !foot.has(q) && foot.has(hl[(i + n - 1) % n])), d = H0 + (above ? 0.45 : 0.05);
      add(hm[6], d, () => { X.moveTo(...hl[0]); for (const q of hl.slice(1)) X.lineTo(...q); X.closePath(); }, 'head'); shadeClip(() => { X.moveTo(...hl[0]); for (const q of hl.slice(1)) X.lineTo(...q); X.closePath(); }, d + 0.0005, 'head', 1.5);
      // (its line runs over the top only: none where it meets the brim)
      const over = []; for (let i = 0; i < n; i++) { const q = hl[(Math.max(0, i0) + i) % n]; if (!foot.has(q)) over.push(q); }
      if (over.length > 1) add(hm[6], d + 0.001, () => { X.moveTo(...over[0]); for (const q of over.slice(1)) X.lineTo(...q); }, 'head', false).line = true; }
    if (eq.helmet === 'norman') {  // the gold band: a thin rim round the helm, the arc that faces us
      const arc = ringPts(-0.3, -15.2, 4.55), runs = []; let cur = [];
      for (const o of arc) { if (o.near) cur.push(o.q); else if (cur.length) { runs.push(cur); cur = []; } } if (cur.length) runs.push(cur);
      for (const r of runs) if (r.length > 1) tube('#daa520', r, 0.5, 'head').d = H0 + 0.4;
      if (front > 0) tube(hm[6], [mH(4.2, -16, 0), mH(4.3, -12.5, 0)], 0.7, 'head').d = H0 + 0.5; }           // the nasal, down the face
    if (eq.helmet === 'spiked') tube(hm[6], [mH(-0.3, -18.9, 0), mH(-0.3, -22.3, 0)], [0.9, 0.1], 'head').d = H0 + 0.4;
    if (eq.feather) tube(teamColorLight(e.team), quadPts([-1.2, -18.2, 0], [-1.6, -22, 0], [-3.2, -25.4, 0], 5).map(q => mH(...q)), [0.7, 1.1, 1.3, 1.1, 0.7, 0.2], 'head').d = H0 + 0.35; // Fletching's plume
  } else if (dress) {
    // straight long hair (as the 3D): a cap over the crown to a flat fringe at the brow, and a curtain falling straight
    // from it to the shoulders all round, open at the front — the face shows through the opening
    const R = 4.35, yTop = -14 - R * Math.cos(1.2), yBot = -9.4, rTop = R * Math.sin(1.2), rBot = 4.4, GAP = 0.95;
    const ring = (y, r, th) => mH(-0.2 + r * Math.sin(th), y, r * Math.cos(th));
    // the convex hull of screen points (the cap's outline)
    const hullOf = ps => { ps = ps.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]); const cr = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]), lo = [], up = [];
      for (const p of ps) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
      for (const p of ps.slice().reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
      return lo.slice(0, -1).concat(up.slice(0, -1)); };
    const poly = ps => () => { X.moveTo(...ps[0]); for (const p of ps.slice(1)) X.lineTo(...p); X.closePath(); };
    const Hf = HAIR_FRONT;                                                              // over the head (the back strips: behind the body)
    // the curtain, in strips round its open front: the ones facing us go over the head (the
    // face), the ones facing away (its inside seen through the opening) behind it — split where it turns edge-on
    const N = 40, ths = Array.from({ length: N + 1 }, (_, i) => Math.PI / 2 + GAP + i / N * (TAU - 2 * GAP));
    const facing = th => { const q = ring(-12, 4.3, th), c = mH(-0.2, -12, 0); return faces([q[0] - c[0], q[1] - c[1], q[2] - c[2]]) > 0; };
    let run = [ths[0]];
    const flush = () => { if (run.length < 2) return; const ps = run.map(th => P(...ring(yTop, rTop, th))).concat(run.slice().reverse().map(th => P(...ring(yBot, rBot, th))));
      const front = facing(run[run.length >> 1]), mid = ring((yTop + yBot) / 2, 4.2, run[run.length >> 1]);
      add(C.hair, front ? Hf : -50, poly(ps), 'head'); };
    for (let i = 1; i <= N; i++) { if (facing(ths[i]) !== facing(ths[i - 1])) { flush(); run = [ths[i - 1]]; } run.push(ths[i]); }
    flush();
    // the cap: the crown of a sphere down to the flat fringe at the brow (all round), over the curtain
    const capPts = []; for (let la = 0; la <= 1.2001; la += 0.2) for (let k = 0; k < 24; k++) { const th = k / 24 * TAU;
      capPts.push(P(...mH(-0.2 + R * Math.sin(la) * Math.sin(th), -14 - R * Math.cos(la), R * Math.sin(la) * Math.cos(th)))); }
    const ch = hullOf(capPts), cap = add(C.hair, Hf + 0.1, poly(ch), 'head');
    // (no line: the crown flows into the curtain)
  } else {
    { const hb = blob(C.hair, mH, -0.6, -15.6, 0, 3.9, 3.2, 4.1, 'head'); hb.pt.d = H0 + 0.1; artCrescent({ add }, hb, H0 + 0.11, 'head', 0.55); }
    // the face over it: the part of the head sphere in FRONT of the hair ellipsoid along the line of sight (the 3D's
    // hairline is where the two surfaces cross) — found by tracing, an outline marched out from the face's middle
    const face = headFaceOutline(hc, mH, view);
    if (face) { const hp = head.pt.path, fp = face.map(q => P(...q));
      add(C.skin, H0 + 0.2, () => { X.save(); X.beginPath(); hp(); X.clip(); X.beginPath(); X.moveTo(...fp[0]); for (const q of fp.slice(1)) X.lineTo(...q); X.closePath(); X.fill(); X.restore(); X.beginPath(); }, 'head', false); }
  }
  if (!kit) { // the straw hat: the brim, the crown standing on it (seen from below, behind it), a band round its foot
    const hat = act.kind === 'carry' && act.opt.load ? STRAW_HAT_LADEN : STRAW_HAT, ct = Math.cos(hat.tip), st = Math.sin(hat.tip), M = (x, y, z) => mH(x * ct + (y + 14) * st, -14 - x * st + (y + 14) * ct, z);
    const o0 = M(0, -14, 0), above = faces(M(0, -15, 0).map((v, i) => v - o0[i])) > 0, [bR, bY, droop] = hat.brim, [cR, cY] = hat.crown[0];
    const ring = (r, y) => Array.from({ length: 36 }, (_, k) => P(...M(r * Math.cos(k / 36 * TAU), y, r * Math.sin(k / 36 * TAU))));
    // (the half of a ring nearer us, left to right)
    const near = (r, y) => { const a = P(...M(0, y, 0)), u = P(...M(0, y - 1, 0)), n = [u[0] - a[0], u[1] - a[1]], R = ring(r, y), side = R.map(q => (q[0] - a[0]) * n[0] + (q[1] - a[1]) * n[1] <= 0.001 * r === above), i0 = Math.max(0, side.findIndex((v, i) => v && !side[(i + 35) % 36])), out = [];
      for (let i = 0; i < 36 && side[(i0 + i) % 36]; i++) out.push(R[(i0 + i) % 36]); return out.length && out[0][0] > out[out.length - 1][0] ? out.reverse() : out; };
    const line = (ps, d) => { if (ps.length > 1) add('rgba(0,0,0,0)', d, () => { X.moveTo(...ps[0]); for (const q of ps.slice(1)) X.lineTo(...q); }, 'head', false).line = true; };
    const dB = HAIR_FRONT + 4, dC = dB + (above ? 0.1 : -0.1), brim = loadPoly(loadHull(ring(bR, bY + droop).concat(ring(bR - 0.5, bY - 0.45)))), foot = ring(cR, cY), cr = loadHull(foot.concat(...hat.crown.slice(1).map(q => ring(...q)))), crown = loadPoly(cr);
    add(hat.col, dB, brim, 'head'); shadeClip(brim, dB + 0.001, 'head', 1.3); line(near(bR, bY + droop), dB + 0.002);
    add(hat.col, dC, crown, 'head'); shadeClip(crown, dC + 0.001, 'head', 1.5);
    const b0 = near(cR + 0.05, cY), b1 = near(cR, cY - hat.bandH); if (b0.length > 1 && b1.length > 1) add(hat.band, dC + 0.002, loadPoly(b0.concat(b1.reverse())), 'head', false);
    // (the crown's own line against the brim behind it: none along its foot)
    if (above) { const F = new Set(foot.map(q => q.join())), n = cr.length, on = q => F.has(q.join()), i0 = Math.max(0, cr.findIndex((q, i) => !on(q) && on(cr[(i + n - 1) % n]))); line(Array.from({ length: n }, (_, i) => cr[(i0 + i) % n]).filter(q => !on(q)), dC + 0.003); } }
  if (kit && eq.helmet === 'great') { const hm = parts.find(p => p.col === '#c6cdd8' && p.outline); shadeClip(hm.path, H0 + 0.12, 'head', 1.8); } else crescent(head, H0 + 0.28, 'head', 0.68, 'rgba(60,20,20,0.16)');
  if (!(soldier && eq.helmet === 'great')) for (const zz of [-1, 1]) { const m = mH(3.75, -14.45, zz * 1.31); if (faces([m[0] - hc[0], m[1] - hc[1], m[2] - hc[2]]) > 0.15) blob('#141414', (x, y, z) => [x, y, z], ...m, 0.68, 0.68, 0.68, 'head', 0, false).pt.d = H0 + 0.3; }   // (the 3D's eye reads a size up at its camera)
  const OVER = ['quiver', 'upperL', 'upperR'];   // (the shoulders and the quiver tuck in under the head)
  if (!dress) mark('head', [mH(0, -14, 0), mH(-0.3, -15.6, 0)], 4.3, 4.3, { fixed: true, over: OVER }); else { nodes.push({ name: 'head', ps: parts.slice(marked).filter(p => p.d >= HEAD), s: [[0, -14.2, 0], [-0.6, -11.5, 0]].map(q => { const m = mH(...q); return [...P(...m), m[0] * view[0] + m[1] * view[1] + m[2] * view[2], 4.4, 4.4]; }), fixed: true, over: OVER }); skip(); }
  let toolK = null;
  if (tool) { const T = TOOLS2D[tool], wk = act.kind === 'walk';
    const dir = wk ? [-0.62, 0.76, 0.14] : tool === 'knife' ? o.kdir : o.dir, grip = wk ? VIL_SHOULDER : tool === 'knife' ? o.knife : o.grip;
    const dl = Math.hypot(...dir), Y = [dir[0] / dl, -dir[1] / dl, dir[2] / dl];      // along the handle, art (y down)
    const ed = wk ? [0, 0.3, 1] : o.edge || [Y[2], 0, -Y[0]], e0 = [ed[0], -ed[1], ed[2]], ey = e0[0] * Y[0] + e0[1] * Y[1] + e0[2] * Y[2];
    let Xs = e0.map((v, i) => v - ey * Y[i]); const xl = Math.hypot(...Xs) || 1; Xs = Xs.map(v => v / xl);
    const base = grip.map((v, i) => v + Y[i] * (tool === 'knife' ? 0 : wk ? 4.4 : GRIP_OUT));
    const at = (u, v) => mG(...base.map((b, i) => b + Y[i] * u + Xs[i] * v));         // u along the handle, v to the blade side
    toolFront = nearer(at(T.top, 0)) || nearer(mG(...grip));                       // (its head, or the fists on it, out in front)
    toolHead = { q: at(T.top, 0), r: T.headR };
    toolK = { at, tube, add, P, up, quadPts, mow: act.kind === 'farm' }; }
  // the wheelbarrow / plow rig ahead of him (pov3d's barrowRig, in rig px: x forward from the grips' foot, h up, z
  // across; ×1.25, carried at half the step's bob): drawn in front of him, or behind facing away — the fists on its grips
  let rigK = null;
  if (act.kind === 'barrow' || act.kind === 'plow') {
    const R = (x, h, z) => mG(4.7 + x * 1.25, 5 - h * 1.25 + bob * 0.5, z * 1.25);
    toolFront = nearer(R(12, 5, 0)); rigK = { R }; }
  if (rigK) grips.push(0, 1);
  // the bow saw (pov3d's bowSaw, laid on its side against the trunk, the frame tipped back toward him, stroked along its
  // blade): a point (x along it, u up its frame) → his frame; both fists on the bow
  let sawK = null;
  // (pov3d's transforms in order: tipped back SAW_TIP about the blade line, turned across his front; y: the saw's own art y)
  if (act.kind === 'saw') { const ct = Math.cos(SAW_TIP), st = Math.sin(SAW_TIP), off = o.off;
    const Sw = (x, y) => { const v = SAW_Y - y; return mG(SAW_X - v * st, SAW_Y - v * ct, SAW_Z - off - x); };
    toolFront = nearer(Sw(11.5, -8)); sawK = Sw; grips.push(0, 1); }
  // a soldier's weapon (pov3d's sword / spearAt / drawnBow): placed before the arms (the fists grip it), drawn after
  let wK = null;
  let wL = null;
  // dying: the weapon (and shield) drop beside the body
  if (soldier && dying) soldierDrops2D(e, eq, e.__deathAge, { tube, add, blob, P, faces, tc, nearer });
  if (soldier && !dying && !o.stowed) { wK = soldierWeapon2D(e.utype, o, eq, mG);
    // (in front of the body or behind it by the fists that hold it: a spear held before a chest turned away is behind that
    // back, however far its shaft reaches toward us)
    toolFront = nearer(mG(...wK.hand)); grips.push(...wK.grips);
    // a rider's sword in a fist out past the horse's far flank — by its side, not how far forward it reaches: behind the whole horse
    const hdD = (q => depth(q[0], q[2]))(mH(0, -14, 0)), tq = wK.tip;
    if (horse && (q => depth(0, q[2]))(mG(...wK.hand)) < -3) wL = FAR_SIDE;
    // a blade raised behind his head (the windup, seen from the front): under the head, over the body
    else if (toolFront && depth(tq[0], tq[2]) < hdD && P(...tq)[1] < P(...mH(0, -10, 0))[1]) wL = NEAR_ARM + 2; }
  // the shield, strapped on the left forearm: in front of the body or behind it by its own depth; its face toward us,
  // it covers that forearm and fist — its back toward us, the arm is in front of it
  let shieldL = null, shieldFace = false;
  const shield = soldier && !dying && !o.stowed && eq.shield ? shieldOf(o, eq.shield, !!horse) : null, shieldArm = -1;
  if (shield) { const S = shield, q0 = mG(...S.c), q1 = mG(...S.c.map((v, i) => v + S.n[i]));
    shieldFace = faces(q1.map((v, i) => v - q0[i])) > 0;
    shieldL = nearer(q0) ? (shieldFace ? NEAR_ARM + 5 : NEAR_ARM + 1) : (shieldFace ? BODY - 0.5 : FAR_ARM - 0.5); }
  // arms: shoulder → elbow (two-bone, bent back and out; across the body it wraps forward) → hand, a puffed sleeve
  for (const s of [-1, 1]) { const shA = [0, -8, s * (dress ? 3.4 : 3.9)], hand = Uinv((o.hands && o.hands[s > 0 ? 1 : 0]) || [1, -2.4, s * 5.6]);
    if (dress && hand[0] < 3.5 && hand[1] > -9 && s * hand[2] > 0) hand[2] = s * Math.max(s * hand[2], 6.7);
    const D = hand.map((v, i) => v - shA[i]), d = Math.hypot(...D) || 1e-6, n = D.map(v => v / d);
    const cross = Math.max(0, Math.min(1, (1.5 - s * hand[2]) / 5)), pole = [-0.55 + 1.75 * cross, 0.25, s * (1 - 0.6 * cross)], pd = pole[0] * n[0] + pole[1] * n[1] + pole[2] * n[2];
    const q = pole.map((v, i) => v - pd * n[i]), qL = Math.hypot(...q) || 1, Lu = Math.min(5.2, Math.max(3.2, d * 0.56)), a = d / 2, h = Math.sqrt(Math.max(0, Lu * Lu - a * a));
    const E = o.elbows && o.elbows[s > 0 ? 1 : 0] ? Uinv(o.elbows[s > 0 ? 1 : 0]) : shA.map((v, i) => v + n[i] * a + q[i] / qL * h), arm = quadPts(shA, E.map((v, i) => 2 * v - (shA[i] + hand[i]) / 2), hand, 8);
    const sq = mU(...shA), hq = mU(...hand), gripFront = toolFront && grips.includes(s > 0 ? 1 : 0);
    const farGrip = wL === FAR_SIDE && wK.grips.includes(s > 0 ? 1 : 0);   // (a sword behind the horse takes its whole arm along: the torso covers the shoulder)
    // (the upper arm in front by its shoulder — unless its elbow reaches away behind the body: an arm held out before a
    // chest turned from us goes behind the back)
    const eq = mU(...E), upperL = farGrip ? FAR_SIDE : depth(sq[0], sq[2]) >= bodyD - 0.5 && depth(eq[0], eq[2]) >= bodyD - 1.5 ? NEAR_ARM : FAR_ARM;
    // (a hand behind the body — further than its middle — goes behind it: over its outline the body hides it, past the
    // outline it shows all the same; a forearm from a near shoulder to a hand that far crosses behind the back)
    const handBehind = !nearer(hq) && (overBody(P(...hq)) || depth(hq[0], hq[2]) < bodyD - 0.5);
    const foreL = (upperL === NEAR_ARM || gripFront) && !handBehind ? (hand[1] < -9 && nearer(hq) ? RAISED_ARM : NEAR_ARM) : FAR_ARM;
    const side = s > 0 ? 'R' : 'L', limb = { limb: side, swings: WALKS.has(act.kind) && !grips.includes(s > 0 ? 1 : 0) }; skip();
    tube(C.skin, arm.slice(0, 5).map(q => mU(...q)), 1.05, 'arm').d = upperL;           // shoulder → elbow
    tube(tc, arm.slice(0, 3).map(q => mU(...q)), 1.45, 'arm').d = upperL + 0.001;      // the puffed sleeve: the arm's first stretch (as the 3D's 0.22)
    artTube({ P, add }, arm.slice(2, 5).map(q => mU(...q)), 1.05, upperL + 0.0005, 'arm', 0.8, null, SKIN_SHADE);
    if (!farGrip) mark('upper' + side, arm.slice(1, 5).map(q => mU(...q)), 1.35, 1.35, limb);
    const shArm = shieldL != null && s === shieldArm, foreD = shArm ? shieldL + (shieldFace ? -0.01 : 0.01) : farGrip ? FAR_SIDE + 0.001 : foreL;   // (the shield arm: inside the shield)
    { const fa = tube(C.skin, arm.slice(4).map(q => mU(...q)), 1.05, 'arm'); fa.d = foreD; fa.fore = true; artTube({ P, add }, arm.slice(4).map(q => mU(...q)), 1.05, foreD + 0.0005, 'arm', 0.8, null, SKIN_SHADE); parts[parts.length - 1].fore = true; }   // elbow → wrist (fore: the reach of the arm an __armsOnly repaint draws again)
    if (!farGrip) mark('fore' + side, arm.slice(5).map(q => mU(...q)), 1.05, 1.05, limb);
    // a fist over the handle it grips — but under the tool's head where that head covers it on screen, nearer us (a
    // blow coming down at us hides the fists behind it)
    const hp = P(...hq), th = toolHead && P(...toolHead.q), hidden = gripFront && th && Math.hypot(hp[0] - th[0], hp[1] - th[1]) < toolHead.r && depth(toolHead.q[0], toolHead.q[2]) > depth(hq[0], hq[2]) + 0.5;
    const wFront = wL != null && wK && wK.grips.includes(s > 0 ? 1 : 0) ? wL : FRONT_TOOL;   // (a fist rides its weapon's layer)
    { const fist = blob(C.skin, mU, ...hand, 1.3, 1.3, 1.3, 'arm').pt; fist.d = shArm || farGrip ? foreD + 0.002 : gripFront ? wFront + (hidden ? -0.002 : 0.002) : foreL + 0.002; fist.fore = true; }
    if (!farGrip) mark('fist' + side, [hq], 1.3, 1.3, { ...limb, over: ['fore' + side] }); }
  skip();
  // the tool (pov3d's tool()/knife(), in the character's frame): its handle along dir from the hands, the head on top, the
  // blade side toward edge; in front of the body or behind it by where its head is
  if (toolK) { TOOLS2D[tool].draw({ ...toolK, d: toolFront ? FRONT_TOOL : BACK_TOOL }); const T = TOOLS2D[tool], knife = tool === 'knife', b = knife ? -1.6 : T.top - (tool === 'scythe' ? 17 : 13), e = knife ? 1.4 : T.top - 1;
    const headParts = parts.splice(marked + 2); mark('tool', steps(toolK.at(b, 0), toolK.at(e, 0), 14), 0.9, 0.7);   // (its handle and the shade on it, the first drawn; then its head)
    parts.push(...headParts); mark('toolhead', knife ? steps(toolK.at(1.4, 0), toolK.at(6.5, 0), 5) : steps(toolK.at(T.top - 0.5, -1), toolK.at(T.top - 0.5, tool === 'scythe' ? 7 : 3), 5), knife ? 0.9 : tool === 'mallet' ? 2.2 : 1.4, tool === 'mallet' ? 2 : 0.7, { over: ['tool'] }); }
  if (wK) wK.draw({ tube, add, blob, P, faces, quadPts, mG, tc, eq, d: wL != null ? wL : toolFront ? FRONT_TOOL : BACK_TOOL, nearer, depth: q => depth(q[0], q[2]), mark: wL === FAR_SIDE ? null : mark, steps, layers: { BACK_TOOL, BODY, NEAR_ARM, FRONT_TOOL } });
  skip();
  if (shield) { drawShield2D({ add, blob, P, faces, mG, tc, shieldL }, shield, eq.shield); const { c, n } = shield, ax = [-n[2], 0, n[0]], q = eq.shield === 'round' ? 3.8 : 4.4;
    mark('shield', [-1, 0, 1].flatMap(i => [-1, 0, 1].map(j => mG(c[0] + ax[0] * i * q * 0.8 + n[0] * 0.5, c[1] + j * q, c[2] + ax[2] * i * q * 0.8 + n[2] * 0.5))), 2.3, 0.4); }
  if (sawK) { const L = toolFront ? FRONT_TOOL : BACK_TOOL;
    litTube({ P, add, tube }, VIL_TOOL_COL.handle, quadPts([4, -4.5], [4.6, -11], [11.5, -11], 6).concat(quadPts([11.5, -11], [18.4, -11], [19, -4.5], 6).slice(1)).map(([x, y]) => sawK(x, y)), 0.8, L, 'tool');  // the bowed frame
    const pts = [[3.4, 0]]; for (let x = 3.4; x < 19.6; x += 1.35) pts.push([x + 0.45, -1.1], [x + 1.35, -0.55]);
    pts.push([19.6, -0.55], [19.6, 0.9], [3.4, 0.9]);                                    // the blade: a bright strip, toothed along its lower edge
    const bp = pts.map(([x, y]) => P(...sawK(x, -4.5 - y)));
    add('#f2f6fb', L + 0.001, () => { X.moveTo(...bp[0]); for (const q of bp.slice(1)) X.lineTo(...q); X.closePath(); }, 'tool'); }
  if (sawK) mark('saw', steps(sawK(4.5, -10), sawK(18.5, -10), 10), 0.9, 0.7);
  if (rigK) barrowRig2D({ ...rigK, tube, blob, add, P, depth, faces, quadPts, d: toolFront ? FRONT_TOOL : BACK_TOOL, kind: act.kind, load: act.opt.load });
  // the load overhead (pov3d's load(): its own frame — x forward, y up, z across — ×1.5, rocking a little with the step)
  if (act.kind === 'carry' && act.opt.load) { const k = 1.5, ld = act.opt.load, tilt = 0.08 * Math.sin(4 * Math.PI * act.t), ct = Math.cos(tilt), st = Math.sin(tilt);
    const L = (x, y, z) => { const y1 = y * ct - z * st, z1 = y * st + z * ct; return mG(0.3 + x * k, -18.1 - LOAD_SIT[ld] - y1 * k, z1 * k); };
    const LOAD = 205, ld3 = q => LOAD + 0.01 * depth(q[0], q[2]);
    VIL_LOADS[ld]({ L, k, tube, blob, add, P, faces, ld3 }); }
  if (act.kind === 'forage' && o.berry && !e.__ride) blob('#cc3344', mG, o.berry[0] + 0.8, o.berry[1] - 0.6, o.berry[2], 1.1, 1.1, 1.1, 'tool').pt.d = RAISED_ARM + 0.003;
  // (a grip is over its handle: the fists on a tool, a hilt, a shaft — unless it points at us, nearer than the hands on it;
  // a bow's stave crosses over the hand held out behind it)
  const endOn = n => { const a = n.s[0], b = n.s[n.s.length - 1]; return Math.abs(b[2] - a[2]) > 2.6 * Math.hypot(b[0] - a[0], b[1] - a[1]); };
  if (!dying && !rigK) { const held = wK ? ['weapon', 'hilt'] : ['tool', 'saw']; if (wK && !nodes.some(n => n.name === 'arrow' && endOn(n))) for (const n of nodes) if (n.name.startsWith('fist')) { const under = nodes.some(m => m.name === 'limb0' && m.over && m.over.includes(n.name)); if (!under) n.over.push('arrow', ...(n.name === 'fistL' ? ['limb0', 'limb1'] : [])); } for (const n of nodes) if (n.name.startsWith('fist') && grips.includes(n.name === 'fistR' ? 1 : 0)) n.over.push(...held.filter(h => !nodes.some(m => m.name === h && endOn(m)))); if (!openTally) settleOrder(nodes, loop); else settleOrder(nodes.slice(), loop); }
  if (openTally) { if (sameBuild) { if (tallyBuilt.size >= TALLY_BUILT_MAX) tallyBuilt.delete(tallyBuilt.keys().next().value); tallyBuilt.set(openTally.key, { parts, nodes, tc, settle: !rigK }); } return parts; }
  // Fallen with the head lying beyond the feet (on his back, facing the view): the standing order — legs, body, head —
  // is back to front. The head goes under the body, the legs over it.
  if (dying) { const hq = mH(0, -11, 0), fq = mG(0, 4, 0);
    if (depth(fq[0], fq[2]) - depth(hq[0], hq[2]) > 2) for (const p of parts) { if (p.d >= HEAD && p.d < RAISED_ARM) p.d -= 160; else if (p.d >= LEGS && p.d < BODY) p.d += 60; } }
  parts.sort((p, q) => p.d - q.d);
  return parts;
  }
  // (it draws its own heading: undo drawUnit's mirror; its ground: drawUnit's art y 5; a villager at its drawn spot)
  const ddx = S.wx != null ? S.wx - e.x : 0, ddy = S.wy != null ? S.wy - e.y : 0;
  const own = artLook(e.lookId ?? e.id), look = { [HUMAN_COL.skin]: own.skin, [HUMAN_COL.hair]: own.hair };
  const paintSet = list => { X.save(); if (e.facing === -1) X.scale(-1, 1); X.translate((ddx - ddy) * HALF_TW / UNIT_SCALE, (ddx + ddy) * HALF_TH / UNIT_SCALE + 5); partTint = look; paintParts(list); partTint = null; X.restore(); };
  // a rider: what's past the horse's far flank (his far leg, a sword on that side), the horse, the rest of him, the
  // horse's head (when nearer than the saddle), a weapon held in front
  if (horse) { // (its subsets kept on the cached pose: their paths are built once, as the pose's)
    const sub = parts.__sub || (parts.__sub = (() => { const aft = parts.filter(p => /^aftleg/.test(p.grp)), far = p => p.grp === 'farleg' || p.d < FAR_SIDE + 1 || aft.includes(p), rest = parts.filter(p => !far(p));
      return { aft, far: parts.filter(far), rest, under: rest.filter(p => !(p.top ?? p.d >= FRONT_TOOL)), over: rest.filter(p => p.top ?? p.d >= FRONT_TOOL) }; })());
    paintSet(sub.far); const whole = !horse.frontHead; if (whole) horse.back(); else horse.body();
    if (sub.aft.length) { const m = e.facing === -1 ? -1 : 1, A = horse.hind.map(([x, y]) => [x * m, y + 5]), ring = () => A.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q));
      X.save(); X.beginPath(); ring(); for (const q of [[100 * Math.sign(A[48][0]), A[48][1]], [100 * Math.sign(A[48][0]), -100], [100 * Math.sign(A[0][0]), -100], [100 * Math.sign(A[0][0]), A[0][1]]]) X.lineTo(...q); X.closePath(); X.clip(); paintSet(sub.aft);
      // (the rump's outline: one line a side, from where the leg meets it down to the flank, its outer half as every outline's)
      X.strokeStyle = '#000'; X.lineWidth = 2.2 / UNIT_SCALE; X.lineCap = X.lineJoin = 'round'; X.beginPath();
      for (const leg of parts.aftLegs) for (const d of [-1, 1]) { let on = false;
        for (let i = 24; i >= 0 && i <= 48; i += d) { const [x, y] = horse.hind[i]; if (!on && !leg.some(q => Math.hypot(q[0] - x, q[1] - y) < 1.15)) continue; X[on ? 'lineTo' : 'moveTo'](...A[i]); on = true; } }
      X.stroke(); X.restore(); }
    if (horse.frontHead) { paintSet(sub.under); horse.head(); paintSet(sub.over); }
    else { if (!whole) horse.head(); paintSet(sub.rest); } }
  else if (fallen) { const h = (e.dir || 0) * Math.PI / 4, nearer0 = (Math.cos(h) + Math.sin(h)) * (-0.8 + 0.25 * HORSE_TILE * thrown) + (Math.cos(h) - Math.sin(h)) * (-0.72 * HORSE_TILE * thrown) > 0;   // (thrown clear: in front of the horse or behind it, by where he lands)
    if (nearer0) { fallen(); paintSet(parts); } else { paintSet(parts); fallen(); } }
  // (__armsOnly: his forearms and fists again — reaching out over a boat's near side — and all above them: his head stays
  // over them. Not the upper arms and sleeves: painted again on their own they'd be outlined across his body)
  else paintSet(e.__armsOnly ? parts.filter(p => p.fore || p.d >= HEAD) : parts);
  return true;
}
// The loads in 2D (pov3d's load(), in its frame L: x forward, y up, z across, before the ×k cartoon size).
const loadHull = ps => { ps = ps.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]); const lo = [], up = [], N = ps.length;
  // (in line, not a helper: thousands of these a second while new poses are built)
  for (let i = 0, n = 0; i < N; i++) { const p = ps[i];
    while (n > 1) { const a = lo[n - 2], b = lo[n - 1]; if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break; lo.length = --n; } lo[n++] = p; }
  for (let i = N - 1, n = 0; i >= 0; i--) { const p = ps[i];
    while (n > 1) { const a = up[n - 2], b = up[n - 1]; if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break; up.length = --n; } up[n++] = p; }
  lo.pop(); up.pop(); return lo.concat(up); };
const loadPoly = ps => () => { X.moveTo(...ps[0]); for (const q of ps.slice(1)) X.lineTo(...q); X.closePath(); };
const VIL_LOADS = {
  wood: g => { let top = -Infinity; for (const [y, z] of g.logs || LOAD_LOGS) {                                          // logs along the head, a light cut end toward us
    const end = x => Array.from({ length: 16 }, (_, i) => g.L(x, y + 1.9 * Math.cos(i / 16 * 2 * Math.PI), z + 1.9 * Math.sin(i / 16 * 2 * Math.PI)));
    const a = end(-6.5), b = end(6.5), mid = g.L(0, y, z), d = y ? top : g.ld3(mid); top = Math.max(top, d);   // (one heaped on the others: after them all)
    const hl = loadHull(a.concat(b).map(q => g.P(...q))); g.add(TREE_BARK, d, loadPoly(hl), 'load').line = true;
    // (its length lit along the top and in shade below: the bark's too dark for a shade alone to show)
    { const p = g.P(...g.L(-6.5, y, z)), q = g.P(...g.L(6.5, y, z)), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6; let n = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l]; if (n[0] * ART_L[0] + n[1] * ART_L[1] < 0) n = n.map(v => -v);
      const r = 1.9 * g.k, dark = artPast(hl, p, n, r * 0.2), lit = artPast(hl, p, n.map(v => -v), r * 0.15);
      if (dark.length > 2) artPoly(g, dark, d, 'load', 'rgba(22,10,16,0.36)'); if (lit.length > 2) artPoly(g, lit, d, 'load', 'rgba(255,214,170,0.22)'); }
    const ax = g.L(1, y, z).map((v, i) => v - mid[i]), cap = g.faces(ax) > 0 ? b : a;
    if (Math.abs(g.faces(ax)) > 0.05) { const c = cap.map(q => g.P(...q)); g.add(TREE_CUT, d, loadPoly(c), 'load').line = true; artEdge(g, c, 0.9 * g.k, d, 'load'); } } },
  stone: g => { for (const [x, y, z] of [[-2, 0, 0], [2, 0.2, 0.6], [0, 3, 0.2]]) {      // three blocks: the top lit, the side to the left between, the right in shade
    const at = (dx, dy, dz) => g.L(x + dx * 2.1, y + dy * 1.6, z + dz * 2.1), o = at(0, 0, 0), d = g.ld3(o), S = [-1, 1], c = S.flatMap(a => S.flatMap(b => S.map(e => at(a, b, e))));
    const face = (n, q) => { const v = at(...n).map((w, i) => w - o[i]); if (g.faces(v) <= 0.02) return; g.add(n[1] ? '#bcbcbc' : g.P(...at(...n))[0] < g.P(...o)[0] ? '#a3a3a3' : '#868686', d, loadPoly(q.map(p => g.P(...at(...p)))), 'load', false); };
    g.add('#9d9d9d', d, loadPoly(loadHull(c.map(q => g.P(...q)))), 'load');
    for (const s of S) { face([s, 0, 0], [[s, -1, -1], [s, -1, 1], [s, 1, 1], [s, 1, -1]]); face([0, 0, s], [[-1, -1, s], [1, -1, s], [1, 1, s], [-1, 1, s]]); }
    face([0, 1, 0], [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]]); } },
  gold: g => { for (const [x, y, z] of [[-2, 0, 0], [2, 0, 0.6], [0, 0, -2], [0, 2.1, 0.2], [1.1, 1.6, 1.8]]) litBall(g, '#e8b90f', g.L, x, y, z, 1.9, 1.9, 1.9, g.ld3(g.L(x, y, z)), 'load'); },
  food: g => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {             // a wheat sheaf: stalks pinched at the tie, grain heads at one end
    const pin = g.L(0, a * 0.35, b * 0.35);
    litTube(g, '#d4ab2c', [g.L(-4, a * 0.9, b * 0.9), pin, g.L(5.2, a * 1.9, b * 1.9)], 0.5 * g.k, g.ld3(pin), 'load');
    litBall(g, '#e8c84a', g.L, 6.4, a * 2.1, b * 2.1, 1.7, 0.85, 0.85, g.ld3(g.L(6.4, a * 2.1, b * 2.1)) + 0.001, 'load'); }
    litBall(g, '#b5772e', g.L, 0, 0, 0, 0.4, 1.3, 1.3, g.ld3(g.L(0, 0, 0)) + 0.002, 'load'); },                 // the cord round the middle
  wool: g => { for (const [x, y, z, r] of [[0, 0, 0, 2.6], [-2.2, -0.3, 0.8, 2], [2.2, -0.2, -0.6, 2.1], [0.4, 1.8, 0.2, 1.9], [-0.8, 0.2, -1.8, 1.8], [1, 0.3, 1.9, 1.8]]) {
    litBall(g, '#f2eddd', g.L, x, y, z, r, r, r, g.ld3(g.L(x, y, z)), 'load', 0.5, 'rgba(70,50,40,0.17)'); } },                           // a fluffy bundle of fleece
  berries: g => { let top = -Infinity; for (let n = 0; n < 11; n++) { const a = n * 2.39996, rr = n < 7 ? 1.9 : 0.9;                                  // a heap of red berries
    const b = g.blob('#cc3344', g.L, Math.cos(a) * rr, (n < 7 ? 0 : 1.3) + (n % 2) * 0.3, Math.sin(a) * rr, 1.05, 1.05, 1.05, 'load'); top = Math.max(top, b.pt.d = g.ld3(b.o)); }
    const hl = [[2.5, 0], [1.6, 1.3]].flatMap(([r, y]) => Array.from({ length: 24 }, (_, i) => g.P(...g.L(r * Math.cos(i / 12 * Math.PI), y, r * Math.sin(i / 12 * Math.PI))))); artEdge(g, loadHull(hl), 1.3 * g.k, top, 'load', ART_HIDE); },   // (one shade over the heap: a berry's own is too small to see)
};
// ---- Soldiers in 2D: the same body as the villager (drawPerson2D), their gear from pov3d's models ----
// helmets: [x, y, z, rx, ry, rz] (head-frame art px) and steel
const SOLDIER_HELM = { great: [0, -14.6, 0, 4.5, 4.4, 4.5, '#c6cdd8'], hood: [-0.8, -16, 0, 4.4, 3, 4.4, null], kettle: [0, -16, 0, 3.9, 2.8, 3.9, '#8f8a7d'], norman: [-0.3, -15.6, 0, 4.5, 3.8, 4.5, '#a8adb3'], spiked: [-0.3, -15.8, 0, 4.4, 3.6, 4.4, '#b9bec6'] };
const FOOT_SOLDIERS = new Set(['militia', 'spearman', 'archer']);
// a soldier's pose this frame; attacking on the move, the legs keep walking underneath
function soldierPose2D(ut, act, eq){
  if (act.kind === 'row') return { ...rowPose(act.t, false, !!(act.opt && act.opt.aft)), stowed: true };   // (at a boat's oars: the villager's stroke, his arms stowed)
  const p = SOLDIER_POSE[ut](act.kind, act.t, eq);
  if (act.legs) { const w = villagerWalkPose(act.legs.t); p.feet = w.feet; p.bob = w.bob; }
  return p;
}
// the edge a sword rests with, unkeyed (pov3d's sword(): +y stood along dir, its local +x turned the same way)
function restEdge2D(d){ const L = Math.hypot(...d), y = d.map(v => v / L), ax = [y[2], 0, -y[0]], s = Math.hypot(...ax);
  if (s < 1e-6) return [1, 0, 0]; const n = ax.map(v => v / s), c = y[1], k = n[0];   // rotate (1,0,0) about n by acos(y): Rodrigues
  const v = [1, 0, 0], cr = [n[1] * v[2] - n[2] * v[1], n[2] * v[0] - n[0] * v[2], n[0] * v[1] - n[1] * v[0]];
  return v.map((vi, i) => vi * c + cr[i] * s + n[i] * k * (1 - c)); }
// The sword's shape, both views' (pov3d's sword()): half outlines [across, along from the fist], art px — a broad leaf
// blade; the guard curved up at its ends, its lower edge out then its upper edge out; the pommel [along, radius], 3D only
// (at 2D game size a loose dot under the fist). tier (attack techs): brighter steel, a longer blade.
const SWORD_ART = [0, 1.5, 3].map((ext, t) => ({ steel: ['#a7abb0', '#dde3ea', '#f2f6fb'][t], gold: '#daa520', grip: '#5c3d24',
  blade: [[1.9, 4.3], [2.15, 11], [2.35, 15.5 + ext], [1.9, 19 + ext], [1, 21.8 + ext], [0, 23.4 + ext]],
  guard: { lo: [[0, 2.4], [2.6, 2.7], [4.1, 3.7]], hi: [[0, 4.3], [2.6, 4.6], [4.3, 5.2]] }, pommel: [-3.5, 1.5] }));
// The sword as a drawing, not a flat plate in the round (that skewed its guard and left a needle head-on): where the
// fist and the point fall on the screen, and its shape laid along that line, the guard square to the blade. Turned edge
// to us it narrows to its thickness, blade and guard; pointing our way or away it gets shorter, less than it truly would
// (a stub read as a dagger).
// A spear's head by forge tier: its leaf (half outline [across, along from the hand]), the socket it's set in, and the
// last tier's side lugs
const SPEAR_ART = [0, 1.2, 2.4].map((x, t) => ({ steel: SWORD_ART[t].steel, socket: '#6d7279', leaf: [[1, 16.6], [2.35, 18.6], [2.1, 20.2 + x * 0.6], [1.15, 22 + x], [0, 23.8 + x]], lug: t > 1 ? [[0, 14.9], [3.3, 15.9], [3.5, 17], [0, 16.2]] : null }));
// An arrow, from its nock along its flight: in the hand and in the air alike
const ARROW_ART = { len: 15, r: 0.42, head: [[0.45, 13.6], [1.75, 13.2], [1.2, 15.2], [0, 17.6]], vane: [[0.35, 4.8], [1.9, 2.6], [1.9, -0.4], [0.35, 0.8]] };
// A bow's limb from the grip to its tip, [back toward the string, along] art px: bent back by the draw, its tip curling
// forward, more by tier; the string's on the last point
const BOW_ART = [{ wood: '#b3874a', curl: 0.8 }, { wood: '#a87338', curl: 2.2 }, { wood: '#8f5a2c', curl: 2.8, horn: '#efe3c4' }], BOW_L = 10.6, BOW_GRIP = '#4a2f1c';
function bowLimb(tier, draw, n = 8){ const c = BOW_ART[tier].curl, B = 3.1 + 1.8 * draw + c;
  return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, q = Math.max(0, (t - 0.62) / 0.38); return [B * t ** 1.7 - c * q ** 1.4 - 0.6 * Math.sin(Math.PI * t), BOW_L * t]; }); }
// A long thing's shape laid along its line on the screen (a, b: L apart along it): [across, along] art px → screen, its
// width kept; from u0 on it keeps more length than it truly would, so a head pointing our way stays a head
function alongLine(a, b, L, u0 = 0, least = 0.45){ const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1e-6, s = Math.min(1, l / L), f = Math.max(least, s), U = [dx / l, dy / l], N = [-U[1], U[0]];
  return Object.assign(([v, u]) => { const r = u <= u0 ? u * s : u0 * s + (u - u0) * f; return [a[0] + U[0] * r + N[0] * v, a[1] + U[1] * r + N[1] * v]; }, { N, s }); }
const bothSides = h => h.concat(h.slice().reverse().map(([v, u]) => [-v, u]));
const trace = ps => () => { X.moveTo(...ps[0]); for (const q of ps.slice(1)) X.lineTo(...q); X.closePath(); };
// a blade's two halves, the one the light leaves darker (none as they line up with it)
function bladeHalves(k, S, h, d, e = 1){ const t = S.N[0] * ART_L[0] + S.N[1] * ART_L[1], sd = t > 0 ? 1 : -1, w = Math.min(1, Math.abs(t) / 0.35), half = (m, c) => artPoly(k, [[0, h[0][1]], ...h.map(([v, u]) => [v * m * e, u])].map(S), d, 'tool', c);
  half(sd, 'rgba(38,20,60,' + (0.22 * w).toFixed(3) + ')'); half(-sd, 'rgba(255,255,255,' + (0.3 * w).toFixed(3) + ')'); }
function spearDraw(k, Q, at){
  litTube(k, '#8B4513', [at(-9, 0), at(16, 0)], 0.8, k.d, 'tool');
  const S = alongLine(k.P(...at(0, 0)), k.P(...at(20, 0)), 20, 15), c = k.P(...at(0, 1)), o = k.P(...at(0, 0)), e = Math.min(1, Math.hypot((c[0] - o[0]) * S.N[0] + (c[1] - o[1]) * S.N[1], 0.55));
  if (Q.lug) k.add(Q.steel, k.d + 0.0006, trace(bothSides(Q.lug.map(([v, u]) => [v * e, u])).map(S)), 'tool');
  k.add(Q.steel, k.d + 0.001, trace(bothSides(Q.leaf.map(([v, u]) => [v * e, u])).map(S)), 'tool'); bladeHalves(k, S, Q.leaf, k.d + 0.0011, e);
  k.add(Q.socket, k.d + 0.0014, trace(bothSides([[1.05, 14.4], [0.85, 17.4]]).map(S)), 'tool');
  if (k.mark) k.mark('weapon', k.steps(at(-9, 0), at(20, 0), 26), 0.9, 0.8);
}
// a, b: the nock and 15 along on the screen; vane: the feathers' colour
function arrowParts(a, b, vane){ const A = ARROW_ART, S = alongLine(a, b, A.len, 12, 0.5), sh = u => S([0, u]);
  return { S, shaft: [sh(0), sh(14)], r: A.r, head: bothSides(A.head).map(S), vanes: vane ? [1, -1].map(m => A.vane.map(([v, u]) => S([v * m, u]))) : [] }; }
function swordDraw(k, Q, at){
  const L = 20, a = k.P(...at(0, 0)), b = k.P(...at(L, 0)), dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1e-6, s = Math.min(1, l / L), U = [dx / l, dy / l], N = [-U[1], U[0]];
  // (by the hand it keeps more of its length than along the blade: the guard clear of the fist)
  const g0 = 4.3, near = Math.max(0.72, s), far = Math.max(0.12, s + 0.35 * (1 - s) * Math.min(1, s / 0.15)), S = ([v, u]) => { const r = u <= g0 ? u * near : g0 * near + (u - g0) * far; return [a[0] + U[0] * r + N[0] * v, a[1] + U[1] * r + N[1] * v]; };
  // (e: how much of its flat faces us, 0 edge-on .. 1)
  const c = k.P(...at(0, 1)), e = Math.min(1, Math.abs((c[0] - a[0]) * N[0] + (c[1] - a[1]) * N[1])), eb = Math.min(1, Math.hypot(e, 0.4)), gd = (h, u0) => h.map(([v, u]) => [v ? v * e + 1.25 * (1 - e) : 0, u0 + (u - u0) * e]);
  const part = (col, h, d) => k.add(col, k.d + d, trace(bothSides(h).map(S)), 'tool'), B = Q.blade.map(([v, u]) => [v * eb, u]), G = { lo: gd(Q.guard.lo, Q.guard.lo[0][1]), hi: gd(Q.guard.hi, Q.guard.hi[0][1]) };
  // (which half the light leaves: how far the blade's side is turned from it, fading to none as they line up — no flip mid-swing)
  const t = N[0] * ART_L[0] + N[1] * ART_L[1], side = t > 0 ? 1 : -1, w = Math.min(1, Math.abs(t) / (0.35 * Math.hypot(...ART_L)));
  part(Q.grip, [[0.85, -2.7], [0.85, 2.9]], 0);
  part(Q.steel, B, 0.0005);
  const half = (sd, col) => artPoly(k, [[0, B[0][1]], ...B.map(([v, u]) => [v * sd, u])].map(S), k.d + 0.0006, 'tool', col);
  half(side, 'rgba(38,20,60,' + (0.2 * w).toFixed(3) + ')'); half(-side, 'rgba(255,255,255,' + (0.3 * w).toFixed(3) + ')');
  part(Q.gold, [...G.lo, ...G.hi.slice().reverse()], 0.001);
  { const { lo, hi } = G, line = h => h.slice().reverse().map(([v, u]) => [-v, u]).concat(h), mid = lo.map(([v, u], i) => [v + (hi[i][0] - v) * 0.45, u + (hi[i][1] - u) * 0.45]), up = U[0] * ART_L[0] + U[1] * ART_L[1] > 0;
    artPoly(k, [...line(up ? hi : lo), ...line(mid).reverse()].map(S), k.d + 0.0011, 'tool', ART_HIDE); }
  if (k.mark) { const top = B[B.length - 1][1]; k.mark('hilt', k.steps(at(-2.7, 0), at(2.7, 0), 6), 0.9, 0.7);
    k.mark('blade', k.steps(at(4.5, 0), at(top - 2.5, 0), 20), 1.6, 0.9, { over: ['hilt'] }); }
}
// A soldier's weapon in his frame: { hand, tip, grips, draw(k) } — the hand it rides, its far end (front or behind), the
// fists on it, and its parts (all at layer k.d). Art px: x forward, y down, z across; dirs world-style (y up).
function soldierWeapon2D(ut, o, eq, mG){
  const frame = (hand, dir, edge) => { const dl = Math.hypot(...dir), Y = [dir[0] / dl, -dir[1] / dl, dir[2] / dl], e0 = edge || restEdge2D(dir), E = [e0[0], -e0[1], e0[2]], ey = E[0] * Y[0] + E[1] * Y[1] + E[2] * Y[2];
    let Xs = E.map((v, i) => v - ey * Y[i]); const xl = Math.hypot(...Xs) || 1; Xs = Xs.map(v => v / xl);
    return (u, v) => mG(...hand.map((b, i) => b + Y[i] * u + Xs[i] * v)); };
  const poly = (k, pts, col, d) => { const ps = pts.map(q => k.P(...q)); k.add(col, d, () => { X.moveTo(...ps[0]); for (const q of ps.slice(1)) X.lineTo(...q); X.closePath(); }, 'tool'); };
  if (ut === 'militia' || isMountedUnit(ut)) { const { hand, dir, edge } = o.weapon, at = frame(hand, dir, edge);
    // gripped in the right hand (a rider's too), both hands without a shield
    return { hand, tip: at(20, 0), grips: ut === 'militia' && !eq.shield ? [0, 1] : [1], draw: k => swordDraw(k, SWORD_ART[eq.weapon || 0], at) }; }
  if (ut === 'spearman') { const { hand, dir } = o.weapon, at = frame(hand, dir);
    return { hand, tip: at(18, 0), grips: o.oneHand ? [1] : [0, 1], draw: k => spearDraw(k, SPEAR_ART[eq.weapon || 0], at) }; }
  // archer: the bow at its grip, the string drawn back to the pull hand, an arrow on the string
  // (the stave runs along `up` — upright unless dropped — and bends toward the pull hand, square to it)
  const b = o.bow, G = b.grip, pull = b.pull, up = b.up || [0, -1, 0], d0 = pull.map((v, i) => v - G[i]), du = d0[0] * up[0] + d0[1] * up[1] + d0[2] * up[2];
  let back = d0.map((v, i) => v - du * up[i]), bl = Math.hypot(...back);
  back = bl < 1e-4 ? [-1, 0, 0] : back.map(v => v / bl);
  const L = BOW_L, limb = bowLimb(eq.weapon || 0, b.draw), bend = limb[limb.length - 1][0], tips = [1, -1].map(s => G.map((v, i) => v + back[i] * bend + s * L * up[i]));
  const mid = [(tips[0][0] + tips[1][0]) / 2, (tips[0][1] + tips[1][1]) / 2, (tips[0][2] + tips[1][2]) / 2], f = Math.min(1, Math.max(0, b.draw) / 0.15), Pq = mid.map((v, i) => v + (pull[i] - v) * f);
  return { hand: G, tip: G, grips: [0], draw: k => {
    // (limbs and string by their depth: drawn toward us, the bow is nearer than the string at the cheek — its wood over it)
    const bowNear = !!k.depth && k.depth(mG(...G)) > k.depth(mG(...Pq)), dL = k.d + (bowNear ? 0.0015 : 0), dS = k.d + (bowNear ? 0.0005 : 0.001);
    // (each limb, half of string and arrow is its own thing to settleOrder: the bow arm may pass over one and under the next;
    // among themselves they keep the order drawn here)
    const mark = k.mark || (() => {}), BOW = { limb: 'bow' };
    // (the palm wraps the stave from outside, his left and a little behind: seen from the other side the bow covers the hand)
    if (k.depth && k.depth(mG(G[0] - 0.4, G[1], G[2] - 0.9)) < k.depth(mG(...G))) BOW.over = ['foreL', 'fistL'];
    { const B = BOW_ART[eq.weapon || 0], on = (m, [o, u]) => mG(...G.map((v, i) => v + back[i] * o + m * u * up[i]));
      [1, -1].forEach((m, i) => { const ps = limb.map(q => on(m, q)); litTube(k, B.wood, ps, ps.map((_, j) => 0.95 - 0.4 * j / (ps.length - 1)), dL, 'tool');
        if (B.horn) k.tube(B.horn, ps.slice(-3), [0.6, 0.6, 0.55], 'tool').d = dL + 0.0001;
        mark('limb' + i, ps, 0.8, 0.75, BOW); });
      k.tube(BOW_GRIP, [on(1, [0.05, 2.1]), on(-1, [0.05, 2.1])], 1.05, 'tool').d = dL + 0.0002; }
    tips.forEach((tp, i) => { const a = mG(...tp), q = mG(...Pq); k.tube('#e8e8e8', [a, q], 0.22, 'tool').d = dS; if (k.mark) mark('string' + i, k.steps(a, q, 16), 0.4, 0.2, BOW); });
    const nock = b.arrow ? Pq : b.fetched ? pull : null;
    if (nock) { const d = [G[0] - nock[0], G[1] - nock[1], G[2] - nock[2]], dl = Math.hypot(...d) || 1, at = u => nock.map((v, i) => v + d[i] / dl * u);
      const ad = k.d + 0.002;
      const R = arrowParts(k.P(...mG(...at(0))), k.P(...mG(...at(15))), eq.feather);
      k.tube(ARROW_SHAFT, [mG(...at(0)), mG(...at(14))], R.r, 'tool').d = ad; for (const v of R.vanes) k.add(lightOfHex(k.tc), ad + 0.0005, trace(v), 'tool');
      k.add('#dde3ea', ad + 0.001, trace(R.head), 'tool');
      if (k.mark) mark('arrow', k.steps(mG(...at(0)), mG(...at(16)), 16), 0.45, 1.1, BOW); }   // (the arrow rests on the hand's near side, not in its middle)
    if (eq.quiver) { const c = [-4.2, -9, 1.5], ax = [0.247, -0.91, 0.332], q = u => mG(...c.map((v, i) => v + ax[i] * u)), qd = k.nearer(mG(...c)) ? k.layers.NEAR_ARM + 1 : k.layers.BACK_TOOL - 0.5;   // (facing away it's on top of his back and shoulder, under the head)
      k.tube('#7a5230', [q(-4), q(4)], 1.5, 'tool').d = qd; artTube(k, [q(-4), q(4)], 1.5, qd + 0.0005, 'tool', 0.9);                                                                   // the quiver on his back, fletchings showing
      for (const z of [-0.8, 0.8]) k.tube(eq.feather ? lightOfHex(k.tc) : ARROW_SHAFT, [mG(...c.map((v, i) => v + ax[i] * 3.6 + (i === 2 ? z : 0))), mG(...c.map((v, i) => v + ax[i] * 5.8 + (i === 2 ? z : 0)))], 0.5, 'tool').d = qd + 0.001;
      if (k.mark) mark('quiver', k.steps(q(-4), q(5.5), 6), 1.5); } } };
}
// An arrow's shaft, in the hand and in flight (both views): light tan wood, a shade off the bow's limbs, that still reads
// as a thin line in the air
const ARROW_SHAFT = '#a8814c';
// a light tint of a team colour (pov3d's lightOf: 45% toward white)
const lightOfHex = hex => { const n = parseInt(hex.slice(1), 16), f = v => Math.round(v + (255 - v) * 0.45);
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(v => f(v).toString(16).padStart(2, '0')).join(''); };
// The militia's shield on his left forearm (pov3d's roundShield / kiteShield): the round one faces forward, a white boss;
// the kite turned forward, white with a team cross. In front of him, or behind facing away.
// Where a shield sits (pov3d's roundShield / kiteShield): its centre c and yaw th (three's rotation.y) — the militia's
// on his left forearm, a rider's out to his left (riderFig) — and the way its face looks, n (art: x fwd, y down, z across)
const KITE_TURN = Math.PI / 2 - 0.3, SHIELD_BACK = '#9a6a3a';   // (the kite's back: bare wood, both views)
// a rider's shield: held up and forward on the left, turned RIDER_SHIELD_TURN from facing out toward the front
const RIDER_SHIELD = [3.6, -7.6, -6.8], RIDER_SHIELD_TURN = 0.75;
function shieldOf(o, kind, rider){
  const sh = o.shieldHand || o.hands[0], F = [Math.sin(RIDER_SHIELD_TURN), -Math.cos(RIDER_SHIELD_TURN)], c = rider ? [sh[0] + 2 * F[0], sh[1], sh[2] + 2 * F[1]] : kind === 'round' ? [sh[0] + 1.2, sh[1], sh[2] - 0.5] : [sh[0] + 1.4, sh[1] + 1, sh[2] + 0.4];
  const th = rider ? (kind === 'round' ? Math.PI / 2 - RIDER_SHIELD_TURN : Math.PI - RIDER_SHIELD_TURN) : kind === 'round' ? 0 : KITE_TURN;
  return { c, th, n: kind === 'round' ? [Math.cos(th), 0, -Math.sin(th)] : [Math.sin(th), 0, Math.cos(th)] };
}
// A dead soldier's weapon and shield (pov3d's droppedItem): out of the hand (dropXf) to lie beside him, in the ground
// frame — a rider's from the saddle, the sword off his right, the shield off his left, tipped to land face up. k: a
// projKit's { tube, add, blob, P, faces }, the team colour tc, and nearer (in front of the body).
function soldierDrops2D(e, eq, age, k){
  const mGround = (x, y, z) => [x, 5 - y, z], R = isMountedUnit(e.utype);
  const dx = R ? dropXf(age, [6.5, -21, 6.8], [0.2, 0, 0.98], 0.3) : dropXf(age, [3, -6.5, 5.8]), o0 = dx([0, 0, 0]), t1 = dx([0, -1, 0]);
  const axis = [t1[0] - o0[0], -(t1[1] - o0[1]), t1[2] - o0[2]], up = y => ({ hand: dx([0, -y, 0]), dir: axis });
  const od = e.utype === 'archer' ? { bow: { grip: dx([0, -10.6, 0]), pull: dx([0.95, -10.6, -0.3]), up: t1.map((v, i) => v - o0[i]), draw: 0, arrow: false } }
    : e.utype === 'spearman' ? { weapon: up(9) } : { weapon: up(2.7) };
  const w = soldierWeapon2D(R ? 'knight' : e.utype, od, { ...eq, quiver: false, feather: false }, mGround);
  w.draw({ ...k, quadPts, mG: mGround, eq, d: k.nearer(w.hand) ? FRONT_TOOL : BACK_TOOL, layers: { BACK_TOOL, BODY, NEAR_ARM, FRONT_TOOL } });
  if (!eq.shield) return;
  const F = R ? [0.15, 0, -0.99] : [0.25, 0, -0.97], sy = eq.shield === 'kite' ? 8.5 : 4.8;
  const sx = R ? dropXf(age, [1, -20.5, -9], F, 0.35) : dropXf(age, [4, -7, -6], F, 0.2);
  drawShield2D({ ...k, mG: (x, y, z) => mGround(...sx([x, y - sy, z])), shieldL: k.nearer(mGround(...sx([0, -sy, 0]))) ? FRONT_TOOL - 1 : BACK_TOOL - 1 },
    { c: [0, 0, 0], th: eq.shield === 'kite' ? Math.atan2(-F[0], -F[2]) : Math.atan2(F[2], -F[0]), n: [0, 0, 1] }, eq.shield);
}
// The bones (pov3d's humanSkeleton / horseSkeleton), into projKit k through m: the skeleton's frame (art px: x fwd, y up,
// z across) → the kit's. A man lies on his back along −x from his heels: a big skull with big sockets looking up, a
// spine, two fat ribs arching over it, a pelvis, arms flung out, legs — the fewest bones that read.
function bone2D(k, m, a, b, r){   // a cartoon bone: a shaft with a double knob at each end
  k.tube(BONE, [m(...a), m(...b)], r, 'bone'); const dx = b[0] - a[0], dz = b[2] - a[2], L = Math.hypot(dx, dz) || 1, n = [-dz / L * r * 1.05, dx / L * r * 1.05];
  for (const e of [a, b]) for (const s of [-1, 1]) k.blob(BONE, m, e[0] + n[0] * s, e[1], e[2] + n[1] * s, r * 1.55, r * 1.55, r * 1.55, 'bone');
}
const ribArch2D = (k, m, x, y, zc, R, r) => k.tube(BONE, Array.from({ length: 9 }, (_, i) => { const a = i / 8 * Math.PI; return m(x, y + R * Math.sin(a), zc - R * Math.cos(a)); }), r, 'bone');
function humanBones2D(k, m){
  k.tube(BONE, [m(-19, 0.9, 0), m(-9.5, 0.9, 0)], 0.9, 'bone');                                    // spine
  for (const x of [-15.5, -12.6]) ribArch2D(k, m, x, 0.9, 0, 3.2, 0.8);                             // two fat ribs
  k.blob(BONE, m, -9.5, 0.9, 0, 2, 1.1, 3, 'bone');                                                 // pelvis
  const sk = k.blob(BONE, m, -22, 3, -0.6, 3.6, 3.2, 3.4, 'bone');                                  // big skull, rolled a little to one side
  for (const z of [-1, 1]) k.blob(BONE_HOLE, m, -22.4, 5.4, z * 1.4 - 0.6, 1.05, 1.05, 1.05, 'bone', 0, false).pt.d = sk.pt.d + 0.001;   // sockets, looking up
  for (const s of [-1, 1]) { bone2D(k, m, [-17.5, 0.9, s * 3.6], [-19.5, 0.9, s * 10.5], 0.7); bone2D(k, m, [-9.5, 0.9, s * 2], [-1.5, 0.9, s * 2.6], 0.8); }   // arms; legs
}
// lying on its side (the corpse's roll), in tiles (pov3d's world units): legs out to the belly side, ribs over the flank,
// the long skull on its side
function horseBones2D(k, m){
  const T = HORSE_TILE, S = (...q) => q.map(v => v * T), y = 0.06;
  k.tube(BONE, [m(...S(-0.42, y, 0)), m(...S(0.3, y + 0.02, 0))], 0.04 * T, 'bone');                // spine
  for (let i = 0; i < 3; i++) { const R = i === 1 ? 0.19 : 0.16; ribArch2D(k, m, ...S(-0.18 + i * 0.14, y, R * 0.9, R, 0.035)); }
  k.tube(BONE, [m(...S(0.3, y + 0.02, 0)), m(...S(0.55, y + 0.04, 0.08))], 0.035 * T, 'bone');       // neck bones
  const sk = k.blob(BONE, m, ...S(0.68, 0.09, 0.1, 0.16, 0.085, 0.08), 'bone'); k.blob(BONE, m, ...S(0.83, 0.07, 0.12, 0.07, 0.05, 0.05), 'bone');   // the long skull, the muzzle
  k.blob(BONE_HOLE, m, ...S(0.63, 0.165, 0.1, 0.04, 0.04, 0.04), 'bone', 0, false).pt.d = sk.pt.d + 0.001;   // the upturned socket
  for (const [x, dx] of [[-0.4, -0.08], [-0.3, 0.02], [0.14, 0.06], [0.24, 0.14]]) bone2D(k, m, S(x, 0.035, 0.1), S(x + dx, 0.035, 0.55), 0.026 * T);
}
// the bear's (pov3d's bearSkeleton), lying on its side as the corpse did: legs out to the belly side, the ribs arching
// over the upturned flank, a big skull on its side
function bearBones2D(k, m){
  const T = HORSE_TILE, S = (...q) => q.map(v => v * T), y = 0.05;
  k.tube(BONE, [m(...S(-0.34, y, 0)), m(...S(0.24, y + 0.02, 0))], 0.035 * T, 'bone');               // spine
  for (let i = 0; i < 3; i++) { const R = i === 1 ? 0.17 : 0.14; ribArch2D(k, m, ...S(-0.1 + i * 0.12, y, R * 0.9, R, 0.032)); }
  const sk = k.blob(BONE, m, ...S(0.38, 0.09, 0.02, 0.15, 0.1, 0.12), 'bone'); k.blob(BONE, m, ...S(0.52, 0.06, 0.03, 0.08, 0.05, 0.065), 'bone');   // skull, snout
  k.blob(BONE_HOLE, m, ...S(0.43, 0.17, 0.03, 0.045, 0.045, 0.045), 'bone', 0, false).pt.d = sk.pt.d + 0.001;   // the upturned socket
  for (const [x, dx] of [[-0.3, -0.06], [-0.22, 0.02], [0.1, 0.05], [0.18, 0.12]]) bone2D(k, m, S(x, 0.03, 0.08), S(x + dx, 0.03, 0.42), 0.022 * T);
}
// the ox's (pov3d's oxSkeleton), sized from the ox (×1.2), lying on its side as the rolled body did: legs out toward
// +z, ribs over the flank, the horned skull
function oxBones2D(k, m){
  const S = (...q) => q.map(v => v * 1.2), y = 1.4;
  k.tube(BONE, [m(...S(-8.5, y, 0)), m(...S(8, y + 0.3, 0))], 1.2, 'bone');                          // spine
  for (const x of [-4, 0, 4]) { const R = x ? 4.3 : 4.8; ribArch2D(k, m, ...S(x, y, R * 0.9, R, 0.9)); }
  k.tube(BONE, [m(...S(8, y + 0.3, 0)), m(...S(11, y + 0.5, 1))], 0.9 * 1.2, 'bone');               // neck bones
  const sk = k.blob(BONE, m, ...S(12.6, y + 1.2, 1.2, 3, 2.3, 2.4), 'bone'); k.blob(BONE, m, ...S(15, y + 0.8, 1.4, 1.6, 1.4, 1.6), 'bone');   // skull, muzzle
  k.blob(BONE_HOLE, m, ...S(12.8, y + 3.1, 1.2, 0.9, 0.9, 0.9), 'bone', 0, false).pt.d = sk.pt.d + 0.001;   // the upturned socket
  for (const h of [[[11.6, y + 1.8, -0.5], [11, y + 2, -4.5], [10.2, y + 5.5, -5.5]], [[11.6, y + 2.8, 2.5], [11.2, y + 6, 4.5], [10.4, y + 8.5, 3.5]]])
    k.tube('#ece4cf', h.map(q => m(...S(...q))), 0.75 * 1.2, 'bone');                                 // the horns, still on
  for (const [x, dx] of [[-5, -1.5], [-4.4, 0.8], [4.4, 1], [5, 2.6]]) bone2D(k, m, S(x, 1, 2.5), S(x + dx, 1, 11), 0.8 * 1.2);
}
// A rigged corpse's skeleton stage (villager, foot soldier, rider), in drawUnit's frame at the corpse (sx, sy): the bones
// where the body came to rest, facing the way it died — a rider's beside his horse's, where he was thrown — and his
// dropped weapon and shield still lying by them (pov3d's corpse skeleton)
const RIG_BEASTS = new Set(['bear', 'dragon']);
// corpse -> its bones' parts: bones never move (every drop has landed long before CORPSE_SKEL), so built once — a
// WeakMap, not a field: corpses are saved and structuredClone'd (see _stillCorpse)
const _bonesParts = new WeakMap();
function drawBones2D(c, sx, sy, age){
  let parts = _bonesParts.get(c);
  if (!parts) { parts = buildBones2D(c, age); _bonesParts.set(c, parts); }
  X.save(); X.translate(sx, sy); X.scale(UNIT_SCALE, UNIT_SCALE); X.translate(0, 5); paintParts(parts); X.restore();
}
function buildBones2D(c, age){
  const h = (c.dir || 0) * Math.PI / 4, k = projKit(h), soldier = FOOT_SOLDIERS.has(c.utype) || isMountedUnit(c.utype);
  let mid = [-14, 0];
  if (RIG_BEASTS.has(c.utype)) { const sc = c.utype === 'dragon' ? 2.2 : 1, zc = c.utype === 'bear' ? -0.38 * HORSE_TILE : 0;   // (the spine where the body lay: the rolled bear's a body-height to the side; the dragon's, the bear's ×2.2, where it sank)
    bearBones2D(k, (x, y, z) => [x * sc, y * sc, z * sc + zc]); }
  else if (isMountedUnit(c.utype)) { const T = HORSE_TILE, lx = -0.8 + 0.25 * T, lz = -0.72 * T, hz = 11.2 * 1.35;   // (his landing spot; the barrel's height: the rolled horse's offset)
    horseBones2D(k, (x, y, z) => [x, y, z - hz]);
    humanBones2D(k, (x, y, z) => [lx - z, y, lz + x]); mid = [0, -hz]; }                                // (turned so his head lies toward −z, as he rolled)
  else humanBones2D(k, (x, y, z) => [x, y, z]);
  if (soldier) soldierDrops2D(c, soldierGear(c), age, { ...k, tc: teamColor(c.team), nearer: q => k.depth(q[0], q[2]) > k.depth(...mid) });
  return k.parts;
}
// The shield in 2D, in layer k.shieldL: the round one a wooden disc (its axis local x) with a white boss on its face; the
// kite (its face local +z) white with the team cross, the back bare wood, 1 px thick with a brown edge round it
function drawShield2D(k, S, kind){
  const L = k.shieldL, ct = Math.cos(S.th), st = Math.sin(S.th), c = S.c;
  const R = (x, y, z) => k.mG(c[0] + x * ct + z * st, c[1] + y, c[2] - x * st + z * ct), facing = q => { const a = k.mG(...c); return k.faces(q.map((v, i) => v - a[i])) > 0; };
  if (kind === 'round') { const disc = k.blob('#a5723a', R, 0, 0, 0, 0.6, 4.8, 4.8, 'tool'); disc.pt.d = L; artCrescent(k, disc, L + 0.0005, 'tool', 0.55);
    if (facing(R(1, 0, 0))) { const boss = k.blob('#f5f5f0', R, 0.7, 0, 0, 0.5, 1.6, 1.6, 'tool'); boss.pt.d = L + 0.001; artCrescent(k, boss, L + 0.0015, 'tool', 0.3); } return; }
  const face = facing(R(0, 0, 1)), zn = face ? 1 : 0, at = (x, y, z = zn) => R(x, -y, z);
  const poly = (pts, col, d) => { const ps = pts.map(([x, y]) => k.P(...at(x, y))); k.add(col, d, () => { X.moveTo(...ps[0]); for (const q of ps.slice(1)) X.lineTo(...q); X.closePath(); }, 'tool', false); };
  const kite = [[-4.2, 5.5], [-5.6, 0], [0, -8.5], [5.6, 0], [4.2, 5.5]], slab = loadHull(kite.flatMap(([x, y]) => [k.P(...at(x, y, 0)), k.P(...at(x, y, 1))]));
  k.add('#7a5230', L, () => { X.moveTo(...slab[0]); for (const q of slab.slice(1)) X.lineTo(...q); X.closePath(); }, 'tool');
  poly(kite, face ? '#f5f5f0' : SHIELD_BACK, L + 0.0005);
  if (face) { poly([[-0.85, -6.5], [0.85, -6.5], [0.85, 5], [-0.85, 5]], k.tc, L + 0.001); poly([[-4.4, 1], [4.4, 1], [4.4, 2.7], [-4.4, 2.7]], k.tc, L + 0.001); }
  { const g = artFarSide(k, v => at(v, 0)); poly([[0, 5.5], [g * 4.2, 5.5], [g * 5.6, 0], [0, -8.5]], ART_SHADE, L + 0.0015); }
}
// A rider's pose (2D and pov3d's riderFig): the sword arm (riderArm) on his right, as on foot; the other hand on the
// reins — or the shield out on his left — the hands jogging with the horse, leaning into a gallop and back on the windup.
// Dying (t: how far he's thrown) his legs close (riderLeg).
function riderPose(kind, t, eq, gait = {}){
  const [hand0, dir, edge] = riderArm(kind, t);
  const jog = kind === 'gallop' ? 0.9 * Math.sin(2 * Math.PI * t) : kind === 'walk' ? 0.35 * Math.sin(4 * Math.PI * t) : 0;
  const hand = [hand0[0], hand0[1] + jog, hand0[2]];
  const off = eq.shield ? [RIDER_SHIELD[0], RIDER_SHIELD[1] + jog * 0.6, RIDER_SHIELD[2]] : [6 + 5 * (gait.nod || 0), -6.8 + jog * 0.6, -3.9];   // shield grip, or the reins (the rein hand follows the head)
  const lean = kind === 'gallop' ? 0.12 : 0, sw = kind === 'attack' ? (q => 0.25 * q.c - 0.2 * q.w)(swordArc(t, [0, 0, 0], 3.4, 0)) : 0;   // (leaning back on the windup, into the cut)
  // the shield arm's elbow drawn back and down, tucked by the side (the shield held out in front of it)
  const elbows = eq.shield ? [[RIDER_SHIELD[0] - 4.4, RIDER_SHIELD[1] + 3.2 + jog * 0.6, RIDER_SHIELD[2] + 0.4], null] : undefined;
  return { hands: [off, hand], elbows, torso: { lean: lean + Math.max(0, sw), yaw: sw }, weapon: { hand, dir, edge: edge || null }, riding: kind === 'die' ? 1 - t : 1 };
}
// The wheelbarrow and the Heavy Plow in 2D (pov3d's barrowRig): k.R maps rig px (x forward, h up, z across) to the kit;
// parts in layer k.d, ordered among themselves by depth — the wheel and handles under the tray, the load in it, the rim.
// The barrow's load, both views: [height, scale, x, tilt] — the sheaf leans front-up on the raked wall
const BARROW_FIT = { wood: [8.1, 0.92, 13.7, 0.06], stone: [7.2, 0.95], gold: [7.4, 0.95], food: [7.8, 0.9, 12.8, 0.36], wool: [7.4, 0.95], berries: [7.8, 1.35] };
// a load of wood's logs, [up, across]: a pair on the head; in the barrow a third heaped on them, clear of its rim
const LOAD_LOGS = [[0, -1.7], [0, 1.7]], BARROW_LOGS = [[0, -1.95], [0, 1.95], [3.2, 0]];
const RIG_WOOD = { beam: '#6e5138', plank: '#b89868', inside: '#7d6448' };
function barrowRig2D(k){
  const { R, P, d } = k, dd = q => d + 0.001 * k.depth(q[0], q[2]), poly = ps => () => { X.moveTo(...ps[0]); for (const q of ps.slice(1)) X.lineTo(...q); X.closePath(); };
  const pole = (a, b, r, col, bias = 0) => litTube(k, col, [R(...a), R(...b)], r * 1.25, dd(R((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)) + bias, 'rig');
  for (const z of [-1, 1]) pole([0.3, 9.62, z * 3.21], [22, 3.6, z * 1.6], 0.6, RIG_WOOD.beam, -0.02);   // handles running to the axle ends
  const wh = k.blob('#5a4630', R, 22, 3.6, 0, 3.6, 3.6, 0.75, 'rig'); wh.pt.d = dd(wh.o) - 0.03; artCrescent(k, wh, wh.pt.d, 'rig', 0.5, ART_HIDE);           // the wheel, a hub cap toward us
  for (const z of [-1, 1]) { const c = R(22, 3.6, z * 0.9), ax = R(22, 3.6, z).map((v, i) => v - R(22, 3.6, 0)[i]);
    if (k.faces(ax) > 0.05) k.blob('#3a2c1c', R, 22, 3.6, z * 0.9, 1.1, 1.1, 0.2, 'rig', 0, false).pt.d = wh.pt.d + 0.0001; }
  pole([22, 3.6, -1.9], [22, 3.6, 1.9], 0.5, RIG_WOOD.beam, -0.031);                                    // the axle
  if (k.kind === 'barrow') {
    // the open tray, flared: a narrow base, a wide rim raked forward over the wheel; seen from above, its inside
    const B = [[9, 2.7, -2.4], [16, 2.7, -2.4], [16, 2.7, 2.4], [9, 2.7, 2.4]], T = [[7.5, 7.2, -4], [20, 7.8, -4], [20, 7.8, 4], [7.5, 7.2, 4]];
    for (const z of [-1, 1]) pole([9.5, 2.7, z * 2.4], [9.5, 0, z * 2.4], 0.5, RIG_WOOD.beam, -0.025);  // two legs to rest on
    const hull = loadHull(B.concat(T).map(q => P(...R(...q)))), mid = R(13.5, 5, 0);
    k.add(RIG_WOOD.plank, dd(mid), poly(hull), 'rig');
    // (its outer sides: lit to the left, shaded to the right; inside, the far walls over the floor, the light on the one facing it)
    const side = (i, a, b) => [a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]].map(q => P(...R(...q))), out = [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]].map(n => { const v = R(...n).map((c, i) => c - R(0, 0, 0)[i]); return { seen: k.faces(v), right: P(...R(...n))[0] > P(...R(0, 0, 0))[0] }; });
    // (the near sides over the load too: what's low in the tray is hidden behind them)
    out.forEach((o, i) => { if (o.seen > 0.02) for (const c of o.right ? [RIG_WOOD.plank, ART_HIDE] : [RIG_WOOD.plank]) k.add(c, dd(mid) + 0.0018, poly(side(i, T, B)), 'rig', false); });
    const rim = poly(T.map(q => P(...R(...q)))); k.add(RIG_WOOD.inside, dd(mid) + 0.0001, rim, 'rig', false);
    out.forEach((o, i) => { if (o.seen < -0.02) k.add(o.right ? 'rgba(255,235,200,0.12)' : ART_HIDE, dd(mid) + 0.0001, () => { X.save(); X.beginPath(); rim(); X.clip(); X.beginPath(); poly(side(i, T, B))(); X.fill(); X.restore(); X.beginPath(); }, 'rig', false); });
    if (k.load) { const [y, sc, x = 13.5, tilt = 0] = BARROW_FIT[k.load], c = Math.cos(tilt), sn = Math.sin(tilt);
      const L = (lx, ly, lz) => R(x + (lx * c - ly * sn) * sc, y + (lx * sn + ly * c) * sc, lz * sc);
      VIL_LOADS[k.load]({ L, k: sc * 1.25, logs: BARROW_LOGS, tube: k.tube, blob: k.blob, add: k.add, P, faces: k.faces, ld3: q => dd(mid) + 0.001 + 0.00001 * k.depth(q[0], q[2]) }); }
    for (let i = 0; i < 4; i++) k.tube(RIG_WOOD.beam, [R(...T[i]), R(...T[(i + 1) % 4])], 0.55 * 1.25, 'rig').d = dd(mid) + (k.depth(...(q => [q[0], q[2]])(R((T[i][0] + T[(i + 1) % 4][0]) / 2, 7.5, (T[i][2] + T[(i + 1) % 4][2]) / 2))) > k.depth(mid[0], mid[2]) ? 0.002 : -0.00005); // the rim (its near edges over the load)
  } else {
    // a crossbar between the handles (where they pass x 12.5), the standard down to the share: one curved steel blade
    // sweeping down and forward to a point in the soil
    const u = (12.5 - 1.8) / (22 - 1.8), cy = 9.2 - 5.6 * u, cz = 3.1 - 1.5 * u;
    pole([12.5, cy, -cz], [12.5, cy, cz], 0.6, RIG_WOOD.beam);
    pole([12.5, cy, 0], [12.5, 3, 0], 0.6, RIG_WOOD.beam, -0.001);
    const S = (x, h, z) => R(12.5 + x, 3 + h, z);
    litTube(k, '#b8bfc6', k.quadPts([0, 0, 0], [1.5, -3, 0], [5.5, -2.8, 0], 6).map(q => S(...q)), 1.1 * 1.25, dd(S(3, -2.5, 0)) - 0.002, 'rig');
    const pt = k.blob('#b8bfc6', S, 5.9, -2.8, 0, 1.4, 0.7, 1.1, 'rig'); pt.pt.d = dd(pt.o) - 0.0019;
  }
}
// The work tools in 2D (pov3d's tool() and knife(): art px, u up the handle from the grip, v to the blade side). top:
// where the head sits; draw: its parts at layer k.d.
const toolPoly = (k, pts, col) => { const ps = pts.map(([v, u]) => k.P(...k.at(u, v)));
  k.add(col, k.d + 0.001, () => { X.moveTo(...ps[0]); for (const q of ps.slice(1)) X.lineTo(...q); X.closePath(); }, 'tool'); };
const toolHandle = (k, len) => litTube(k, VIL_TOOL_COL.handle, [k.at(-len * 0.45, 0), k.at(len * 0.55, 0)], 0.8, k.d, 'tool');
// a flat blade's half turned from the light (split along its middle, from [v0, u0] to [v1, u1]; e: its edge either side), and its ground edge
const bladeShade = (k, a, b, e) => { const g = artFarSide(k, s => { const q = e(s)[0]; return k.at(q[1], q[0]); }); artPoly(k, [a, b, ...e(g)].map(([v, u]) => k.P(...k.at(u, v))), k.d + 0.001, 'tool'); };
const axeBlade = (k, t, s) => { const q = pts => pts.map(([v, u]) => [v * s, t + u]);
  toolPoly(k, q([[0.3, 1.8], [4.6, 3.2], [5, 0], [4.6, -3.2], [0.3, -1.4]]), VIL_TOOL_COL.steel); bladeShade(k, ...q([[0.3, 0.2], [5, 0]]), g => q([[4.6, 3.2 * g], [0.3, g > 0 ? 1.8 : -1.4]]));
  k.add('#e4e9ef', k.d + 0.001, loadPoly(q([[4.6, 3.2], [5, 0], [4.6, -3.2], [3.6, -2.9], [3.9, 0], [3.6, 2.9]]).map(([v, u]) => k.P(...k.at(u, v)))), 'tool', false); };
const TOOLS2D = {
  axe: { top: 7.15, headR: 3.5, draw: k => { toolHandle(k, 13); axeBlade(k, 5.65, 1); if (k.up.double) axeBlade(k, 5.65, -1); } },   // a flat wedge off the handle top (Double-Bit: a second mirrored)
  pick: { top: 7.15, headR: 2.5, draw: k => { toolHandle(k, 13); const t = 7.15;                                                                          // a curved double point across the top
    litTube(k, k.up.bright ? VIL_TOOL_COL.bright : VIL_TOOL_COL.steel, k.quadPts([-4.2, t - 1.4, 0], [0, t + 1.2, 0], [4.6, t - 1.4, 0], 6).map(([v, u]) => k.at(u, v)), 0.7, k.d + 0.001, 'tool'); } },
  mallet: { top: 7.15, headR: 3, draw: k => { toolHandle(k, 13); const e = [-3.75, 3.75].map(v => k.at(7.15, v)); k.tube(VIL_TOOL_COL.wood, e, 2.2, 'tool').d = k.d + 0.001;
    artEdge(k, loadHull(e.flatMap(q => { const c = k.P(...q); return Array.from({ length: 24 }, (_, i) => [c[0] + 2.2 * Math.cos(i / 12 * Math.PI), c[1] + 2.2 * Math.sin(i / 12 * Math.PI)]); })), 1.8, k.d + 0.001, 'tool', ART_HIDE); } }, // a fat wooden barrel head
  scythe: { top: 9.35, headR: 2, draw: k => { toolHandle(k, 17); const t = 9.35, m = k.mow;   // a long curved blade off the snath's top (mowing: lying nearly flat)
    litTube(k, k.up.bright ? VIL_TOOL_COL.bright : VIL_TOOL_COL.steel, k.quadPts([0, t, 0], [5, t + (m ? 1.2 : 1.5), 0], [10, t + (m ? 0.8 : -3.5), 0], 6).map(([v, u]) => k.at(u, v)), 0.6, k.d + 0.001, 'tool'); } },
  knife: { top: 4, headR: 1, draw: k => { litTube(k, VIL_TOOL_COL.handle, [k.at(-1.6, 0), k.at(1.4, 0)], 0.75, k.d, 'tool');                          // a short butcher's knife
    toolPoly(k, [[-0.9, 1.4], [0.8, 1.4], [0.6, 5.2], [-0.1, 6.8], [-0.9, 5]], '#dde3ea'); bladeShade(k, [-0.1, 1.4], [-0.1, 6.8], g => g > 0 ? [[0.6, 5.2], [0.8, 1.4]] : [[-0.9, 5], [-0.9, 1.4]]); } },
};
// Bear body — same per-archetype seam as drawRamBody/drawTradeCartBody, which
// drawUnit's dispatch already delegates to.
// ---- The bear: one model and one animation for both views ----
// The 3D bear's shape (bearModel, js/pov3d.js — same numbers, tiles: x forward, y up, z across) posed by bearAnim,
// which the 3D view sets on the model and the 2D view projects at the bear's heading (as the dragon). A heavy lumbering
// walk: each paw planted DUTY of the stride and keeping pace with the ground (the leg reaches it, stretching a hair),
// the shoulders rolling, the head swinging low; idle, it breathes, sniffs and looks round; the maul rides the real bite
// clock — crouch, rear up on the hind paws with the fore paws raised, a pounce landing as the damage fires, a worry.
const BEAR = { fur: '#6b4a2c', belly: '#7c5836', legCol: '#62432a', legFar: '#4e3421', paw: '#3a2a1c', pawFar: '#2c2016', muzzle: '#c9a578', nose: '#141414', ear: '#4a3018', mouth: '#a03030', mouthIn: '#3a1f14',
  hips: [[-0.22, -0.17], [-0.22, 0.17], [0.2, -0.17], [0.2, 0.17]], hipY: 0.22, leg: 0.2, stride: 0.1, lift: 0.06, legR: 0.085, duty: 0.62,
  legPhase: [0, 0.5, 0.25, 0.75].map(f => f * 2 * Math.PI) };                       // 0/1 hind, 2/3 fore
function bearStride(phase, i){
  const q = (((phase + BEAR.legPhase[i] - Math.PI / 2) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), st = 2 * Math.PI * BEAR.duty;
  if (q < st) return { q, x: 1 - 2 * q / st, up: 0 };
  const u = (q - st) / (2 * Math.PI - st); return { q, x: -1 + 2 * u * u * (3 - 2 * u), up: Math.sin(Math.PI * u ** 0.8) };
}
// a: per-bear state (phase, gait, clock); moved: tiles walked since the last frame.
function bearAnim(e, a, dt, moved){
  a.ck = (a.ck || 0) + dt; const ck = a.ck, idp = e.id || 0;
  // walking, held across the tick or two between a chaser's re-plans (else the walk pose — head low — flickered off
  // and on: the head bobbed) unless it's at its prey
  const moving = isUnitMoving(e); if (moving) a.walkClk = ck;
  const walking = moving || (ck - (a.walkClk ?? -9) < 0.4 && !inActionRange(e));
  a.gait = (a.gait || 0) + ((walking ? 1 : 0) - (a.gait || 0)) * Math.min(1, dt * 4);
  a.phase = (a.phase || 0) + moved * Math.PI * BEAR.duty / BEAR.stride;
  const g = a.gait, ph = a.phase;
  const rof = (UNITS.bear && UNITS.bear.rof) || T30(60), cd = e.atkCooldown || 0, att = inActionRange(e) && !moving;
  const bp = att ? 1 - cd / rof : 0, snap = att ? Math.max(0, (cd - rof * 0.85) / (rof * 0.15)) : 0;   // bp: 0 just bitten → 1 the next bite
  const sm = x => x * x * (3 - 2 * x);
  // The maul, in beats on the bite clock: settle back after the bite → crouch low, weight back, head down → rear up on
  // the hind paws, fore paws raised, jaws opening → slam down and forward onto the prey, the bite landing with the
  // damage → jaws clamped, a worrying shake as it eases back. Lunge in art px (as the 2D art had it).
  let crouch = 0, rear = 0, lunge = 0, jaw = 0, paws = 0, slam = 0;
  if (att) {
    // (it bites every couple of seconds: kept a heavy, readable swing, not a violent one — full-size it read as shaking)
    if (bp < 0.15) { const t = sm(bp / 0.15); lunge = 2.5 - 1 * t; rear = -0.06 * (1 - t); slam = 1 - t; }
    else if (bp < 0.5) { const t = sm((bp - 0.15) / 0.35); lunge = 1.5 * (1 - t); }
    else if (bp < 0.75) { const t = sm((bp - 0.5) / 0.25); crouch = t; lunge = -0.8 * t; }
    else if (bp < 0.9) { const t = sm((bp - 0.75) / 0.15); crouch = 1 - t; rear = 0.38 * t; paws = t; jaw = 0.8 * t; lunge = -0.8 + 0.3 * t; }
    else { const t = sm((bp - 0.9) / 0.1); rear = 0.38 * (1 - t) - 0.06 * t; paws = 1 - t; jaw = 0.85; lunge = -0.5 + 3 * t; }
  }
  // idle: breathing, a slow look round, now and then a sniff (the head lifts, the nose bobs)
  const idle = (1 - g) * (att ? 0 : 1), sniff = Math.max(0, Math.sin(ck * 0.37 + idp)) ** 8 * idle;
  const breath = Math.sin(ck * 1.6 + idp) * 0.018 * idle;
  const look = 0.4 * Math.sin(ck * 0.23 + idp) ** 3 * idle;
  // walk: the body rides the stance (a low bob twice a stride), the shoulders roll, the head swings low and side to side
  const bob = -0.006 * g * (1 - Math.cos(2 * ph)) - 0.035 * crouch - 0.02 * slam, roll = Math.sin(ph) * 0.03 * g;
  const pitch = rear - 0.1 * crouch + Math.sin(2 * ph + 0.5) * 0.012 * g;
  const neckYaw = look + Math.sin(ph) * 0.04 * g;
  const neckPitch = -0.12 * g + 0.18 * sniff + Math.sin(ck * 18) * 0.03 * sniff - 0.25 * crouch + 0.2 * paws - 0.1 * slam;
  const shake = Math.sin(ck * 12) * 0.06 * snap;                                         // worrying the prey (a few slow tugs)
  const lungeT = lunge * 1.4 * UNIT_SCALE / (HALF_TW * Math.SQRT2);                       // (tiles)
  // legs: each paw's spot on the GROUND (in the model's frame: planted paws stay put however the body pitches and
  // lunges over them — the stance sweeping back, the swing lifting), turned into the body's frame for the leg's angle
  // and stretch; rearing, the fore paws come up off the ground, raised and reaching
  const hindX = -0.22, cp = Math.cos(pitch), spp = Math.sin(pitch);
  const legs = BEAR.hips.map(([hx], i) => {
    const s2 = bearStride(ph, i), hind = i < 2, dx0 = hx - hindX;
    const Hx = hindX + dx0 * cp - BEAR.hipY * spp + lungeT, Hy = dx0 * spp + BEAR.hipY * cp + bob;   // the hip, in the model
    let fx = hx + BEAR.stride * s2.x * g + lungeT * (hind ? 0.5 : 1), fy = 0.02 + BEAR.lift * s2.up * g;
    let vx = fx - Hx, vy = fy - Hy, bx = vx * cp + vy * spp, by = -vx * spp + vy * cp;              // → the body's frame
    if (!hind && paws > 0) { bx += (0.17 - bx) * paws; by += (-0.1 - by) * paws; }                    // raised, reaching
    const d = Math.min(BEAR.leg * 1.2, Math.max(BEAR.leg * 0.55, Math.hypot(bx, by)));
    return { ang: Math.atan2(bx, -by), len: d / BEAR.leg };
  });
  const reach = paws;
  return { g, pitch, lunge: lungeT, bob, roll, breath, neckYaw, neckPitch, shake, jaw, reach, legs, att };
}
// dead (pov3d's deathPose): it rolls onto its −z flank, accelerating, with an impact recoil, lifted by its half-width;
// the legs splay, the head drops, the jaw falls slack. age: ms since the death.
const BEAR_DEAD_HALF = 0.27;
function bearDeathPose(age){
  const p = Math.min(1, age / 600); let rot = (Math.PI / 2.1) * p * p;
  if (age > 600 && age < 900) rot *= 1 + 0.07 * Math.sin((age - 600) / 300 * Math.PI);
  return { g: 0, pitch: 0, lunge: 0, bob: BEAR_DEAD_HALF * Math.sin(Math.min(rot, Math.PI / 2)), roll: -rot, breath: 0, neckYaw: 0, neckPitch: -0.35 * p, shake: 0,
    jaw: 0.36 * p, reach: 0, legs: [0, 1, 2, 3].map(i => ({ ang: (i < 2 ? -0.45 : 0.45) * p, len: 1 })), att: false };
}
const bear2D = new Map();
function drawBearBody(e){
  let a = bear2D.get(e.id);
  if (!a) bear2D.set(e.id, a = { px: e.x, py: e.y, last: 0, hd: undefined });
  const target = (e.dir !== undefined ? e.dir : 1) * Math.PI / 4;
  if (e.__deathAge != null) { a.hd = target; a.P = bearDeathPose(e.__deathAge); }   // (dead: lying the way it faced as it died)
  else if (!window._maskDraw || !a.P) {
    const now = artNow(), dt = a.last ? Math.min(0.25, Math.max(0, now - a.last) / 1000) : 1 / 60; a.last = now;
    const [mx, my] = walkedSince(a, e), moved = Math.hypot(mx, my);
    // walking, it faces its smoothed course (the tile path zigzags in 8 directions: facing each step swung it side to
    // side); standing, its facing (toward its prey) — turning at a heavy animal's pace
    // (the course averaged over the last ~1.5 tiles walked, not over time: at 2× speed a time average followed each zig)
    if (moved > 1e-4) { const c = Math.min(1, moved / 1.5), ux = mx / moved, uy = my / moved; a.cx = (a.cx ?? ux) + (ux - (a.cx ?? ux)) * c; a.cy = (a.cy ?? uy) + (uy - (a.cy ?? uy)) * c; }
    // (walking by the sim's state: the sim ticks slower than frames, so most frames it moved nothing — reading that
    // as standing pulled the heading back toward its 8-way facing and forth again, every tick: the face shook)
    // (and across the tick or two between a chaser's re-plans, unless it's at its prey: else it snapped to face the
    // prey and back, every re-plan)
    if (isUnitMoving(e)) a.walkT = now; const walking = now - (a.walkT || -1e9) < 400 && !inActionRange(e);
    const want = walking && a.cx !== undefined ? Math.atan2(a.cy, a.cx) : target;
    if (a.hd === undefined) a.hd = want;
    a.hd += Math.atan2(Math.sin(want - a.hd), Math.cos(want - a.hd)) * Math.min(1, dt * 4);
    a.P = bearAnim(e, a, dt, moved);
  }
  return artBear2D(e, a);
}

// ---- The dragon's animation, shared by the 2D art (drawDragonBody) and the 3D model (js/pov3d.js) ----
// Viewer-only: nothing here is read by the sim. dragonAnim advances one dragon's animation state `a` by dt seconds
// and returns its pose numbers — the same numbers both views draw — plus this frame's events (footfalls, the slam,
// smoke) for each view's own dust and shake. The caller keeps a.phase / a.gait (its stride, from how far the
// dragon was drawn to move) and may set a.roarT (a scripted roar, 0..1), a.noRoar, a.lab.
const DRAGON_LEG_PHASE = [0, 0.5, 0.25, 0.75].map(f => f * 2 * Math.PI); // legs 0/1 hind, 2/3 fore
// The stride: each leg's foot, x −1 (back) … 1 (ahead), its lift, and how the foot works. A heavy walk: each foot is
// down DRAGON_DUTY of the cycle (weight on three feet most of the time). At the end of the stance the heel peels up
// over the planted toes: the foot tips toes-down (roll < 0), the ankle rises by `heel` so the toes stay on the
// ground, and the toes bend back up (toe > 0) to lie flat. The swing picks the foot up quickly and high, the toes
// curling under it (toe < 0), and sets it down deliberately — levelled, toes spread flat, just before it lands.
const DRAGON_DUTY = 0.6, DRAGON_PEEL = 0.6, DRAGON_TOE_BASE = 0.1;   // (the peel's angle; the toes' hinge ahead of the ankle)
function dragonStride(phase, i){
  const q = (((phase + DRAGON_LEG_PHASE[i] - Math.PI / 2) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), st = 2 * Math.PI * DRAGON_DUTY;
  if (q < st) { const u = q / st, p = DRAGON_PEEL * Math.max(0, (u - 0.72) / 0.28); return { q, x: 1 - 2 * u, up: 0, roll: -p, toe: p, heel: DRAGON_TOE_BASE * Math.sin(p) }; }
  const u = (q - st) / (2 * Math.PI - st), s = u * u * (3 - 2 * u), v = (1 - u) * (1 - u);
  return { q, x: -1 + 2 * s, up: Math.sin(Math.PI * u ** 0.8), roll: -DRAGON_PEEL * v + 0.18 * Math.sin(Math.PI * u) * u,
    toe: DRAGON_PEEL * Math.max(0, 1 - 4 * u) - 0.5 * Math.sin(Math.PI * u) * (1 - 0.5 * u), heel: DRAGON_TOE_BASE * Math.sin(DRAGON_PEEL) * v * (1 - u) };
}
// The dragon's stride clock (both views): distance walked — and, pivoting in place, the arc its feet sweep round
// (≈0.9 tiles out) — drives the legs, so a turn steps round instead of sliding its planted feet. The walk eases in and
// out slowly (a heavy body getting going); a.turn is the smoothed turn rate (rad/s) the body reads (dragonAnim).
function dragonGaitStep(e, a, moved, dt, strideLen){
  const f = e.faceAng || 0, dth = a.lastFace === undefined ? 0 : Math.atan2(Math.sin(f - a.lastFace), Math.cos(f - a.lastFace));
  a.lastFace = f;
  a.turn = (a.turn || 0) + ((dt > 1e-4 ? dth / dt : 0) - (a.turn || 0)) * Math.min(1, dt * 5);
  const go = moved + Math.abs(dth) * 0.9;
  const on = isUnitMoving(e) || Math.abs(a.turn) > 0.15;                            // (from the sim's state: a frame without a tick moved nothing)
  a.gait = (a.gait || 0) + ((on ? 1 : 0) - (a.gait || 0)) * Math.min(1, dt * 3.5);
  a.phase = (a.phase || 0) + go * Math.PI * DRAGON_DUTY / strideLen;              // a stance sweeps 2·strideLen in DRAGON_DUTY of the cycle: planted feet keep pace with the ground
}
// dead (pov3d's dragonDeath): the body drops, legs folding under it, with a bounce; the neck and head fall after,
// the jaw slack, the eyes shut; the tail goes limp and the wings sag open onto the ground. age: ms since the death.
function dragonDeathPose(age){
  const fall = (t0, dur) => { const u = Math.max(0, Math.min(1, (age - t0) / dur)); return u * u; };        // accelerating
  const ease = (t0, dur) => { const u = Math.max(0, Math.min(1, (age - t0) / dur)); return u * u * (3 - 2 * u); };
  const bounce = (t0, amp) => age > t0 ? amp * Math.exp(-(age - t0) / 170) * Math.sin((age - t0) / 60) : 0;
  const fb = fall(100, 650), fn = fall(450, 600), limp = ease(300, 900);
  return { ck: 0, sl: 0, lie: Math.min(1, fb * 1.3), awake: 0, g: 0, rr: 0, inhale: 0, bl: 0, blast: 1, chest: 0, sink: 0, roll: 0, pitch: bounce(750, 0.03),
    bodyX: 0, bodyY: -0.44 * fb + bounce(750, 0.05), neck: 0.1 - 1.2 * fn + bounce(1050, 0.08), neckY: 0.25 * fn, head: 0.5 * fn + bounce(1070, 0.08), headX: 0,
    jaw: 0.25 * fall(1000, 400), eyeShut: fall(900, 300), tail: [0.2, 0.15, 0.2].map(v => v * limp), tailZ: [-0.2, -0.1, 0.1].map(v => v * limp), spade: 0,
    open: 0.35 * limp, wingAng: 1.35 - 1.6 * limp, beat: 0, flame: 0, reach: 0, ev: { steps: [], slam: false, snore: false, smoke: false } };
}
function dragonAnim(e, a, dt){
  const D = a.dr || (a.dr = { ck: 0, sp: {}, q: [0, 0, 0, 0] }); D.ck += dt; const ck = D.ck, idp = e.id || 0;
  const spring = (k, target, K, z) => { let S = D.sp[k]; if (!S) S = D.sp[k] = { x: target, v: 0 };
    const w = Math.sqrt(K); for (let left = dt; left > 1e-6; left -= 0.02) { const h = Math.min(0.02, left); S.v += (-K * (S.x - target) - 2 * z * w * S.v) * h; S.x += S.v * h; } return S.x; };
  const kick = (k, v) => { if (D.sp[k]) D.sp[k].v += v; };
  const moving = isUnitMoving(e), asleep = !e.awake && !moving, rof = UNITS.dragon.rof, cd = e.atkCooldown || 0;
  const since = e.breathTick !== undefined ? tick - e.breathTick : 1e9, blast = since < T30(26) ? since / T30(26) : 1;
  const bl = blast < 1 ? Math.sin(Math.min(1, blast * 3) * Math.PI / 2) * (1 - blast) ** 0.6 : 0;   // the thrust: snaps in, fades
  const inhale = e.target && !moving && blast >= 1 && cd > 0 && cd < rof * 0.35 ? 1 - cd / (rof * 0.35) : 0;
  if (e.target && e.target !== D.prey && a.roarT === undefined && !a.noRoar) D.roarAt = ck; D.prey = e.target;
  const ro = a.roarT ?? (D.roarAt !== undefined ? Math.min(1, (ck - D.roarAt) / 1.9) : 1);
  const sm = x => x * x * (3 - 2 * x), rr = ro < 0.3 ? sm(ro / 0.3) : ro < 0.62 ? 1 : ro < 0.74 ? 1 - ((ro - 0.62) / 0.12) ** 2 : 0; // rear up, hold, drop
  const roarJaw = ro > 0.18 && ro < 0.8 ? Math.sin((ro - 0.18) / 0.62 * Math.PI) : 0;
  // heavy: wakes and settles slowly — but knocked out (spent) it drops, fast, and hits the ground hard
  const ko = !!e.spent && asleep;
  // (a.sleep: 1 asleep … 0 awake, at an even pace — about 3.5 s to wake or settle — so the waking can be staged along it)
  // Eating its offering (dragonEat, js/wildlife.js; eat: how far through, −1 not eating): it starts awake at a snap,
  // crouches, pounces (the sim carries it), strikes down and bites, lifts its head to bolt it down, and roars.
  const eat = e.eatLeft !== undefined && typeof DRAGON_EAT !== 'undefined' ? Math.max(0, Math.min(1, 1 - e.eatLeft / DRAGON_EAT)) : -1;
  const win = (t0, t1) => eat < 0 ? 0 : Math.max(0, Math.min(1, (eat - t0) / (t1 - t0)));
  const eCrouch = eat < 0 || eat >= 0.32 ? 0 : sm(win(0.06, 0.26)), eLeap = eat < 0 ? 0 : Math.sin(Math.PI * win(0.3, 0.46));
  const eStrike = eat < 0 ? 0 : sm(win(0.4, 0.5)) * (1 - sm(win(0.5, 0.6))), eGape = eat < 0 ? 0 : sm(win(0.34, 0.44)) * (eat < 0.5 ? 1 : 0);
  const eUp = eat < 0 ? 0 : sm(win(0.54, 0.64)) * (1 - sm(win(0.72, 0.8))), eChew = eUp * Math.abs(Math.sin(ck * 13));
  if (eat >= 0) { if ((D.eat ?? -1) < 0.46 && eat >= 0.46) { kick('sink', -1.8); kick('pitch', 0.5); D.landed = true; }
    if ((D.eat ?? -1) < 0.72 && eat >= 0.72) D.roarAt = ck; }
  D.eat = eat;
  { const to = asleep ? 1 : 0, s0 = a.sleep ?? to, step = dt * (ko || eat >= 0 ? 3 : 0.28); a.sleep = Math.abs(to - s0) <= step ? to : s0 + Math.sign(to - s0) * step; }
  if (ko && !D.ko) { D.koAt = ck; D.koSlam = false; } D.ko = ko;
  // Waking, in order (wk 0 asleep → 1 awake; settling to sleep runs it backwards): the eyes open; the head lifts
  // and it looks about; a snort of smoke; it pushes up on its forelegs, then its hindquarters; the wings stretch and
  // it shakes itself as it comes to its feet. Each stage is a slice of wk, eased.
  const wk = 1 - a.sleep, stg = (t0, t1) => sm(Math.max(0, Math.min(1, (wk - t0) / (t1 - t0)))), rising = D.wk !== undefined && wk > D.wk;
  const slEye = 1 - stg(0, 0.12), slNeck = 1 - stg(0.08, 0.45), lieF = 1 - stg(0.4, 0.74), lieH = 1 - stg(0.56, 0.95), sl = 1 - stg(0.3, 0.9), g = a.gait, awake = 1 - sl;
  const stretch = rising ? Math.sin(Math.PI * Math.max(0, Math.min(1, (wk - 0.68) / 0.32))) * 0.5 : 0;
  // Aloft (ridden, or flying home: dragonAloft, js/wildlife.js): it lifts off — legs tucked up, wings out and beating,
  // neck and tail stretched level — and settles again when it lands.
  // (first seen already aloft — scrolled into view — it is aloft, not taking off)
  const flyTo = ((e.rideLeft !== undefined && eat < 0) || e.homing) ? 1 : 0; D.fly = D.fly === undefined ? flyTo : D.fly + (flyTo - D.fly) * Math.min(1, dt * 1.6);
  const fly = sm(Math.max(0, Math.min(1, D.fly))), flap = Math.sin(ck * 5.2);
  const snort = rising && D.wk < 0.4 && wk >= 0.4;
  if (rising && D.wk < 0.9 && wk >= 0.9) { kick('roll', 1.1); kick('headX', 1.6); kick('tail1', 1.2); kick('tail2', 1.8); }   // the shake
  D.wk = wk;
  // breathing: slow and deep asleep, the chest swelling for the breath
  const bp = ck / (sl > 0.5 ? 4.6 : 3.2) * 2 * Math.PI + idp, br0 = 0.5 + 0.5 * Math.sin(bp);
  const chest = (0.045 * sl + 0.035 * awake) * br0 + 0.08 * inhale - 0.04 * bl;
  // footfalls: each leg's touchdown (its stride phase wrapping) sinks the body and rolls it
  const ev = { steps: [], slam: false, snore: false, smoke: false };
  if (D.landed) { D.landed = false; ev.slam = true; }   // the pounce comes down
  for (let i = 0; i < 4; i++) { const q = dragonStride(a.phase, i).q;
    // (aloft no foot lands: no thud, no dust, no jolt)
    if (g > 0.5 && fly < 0.2 && q < D.q[i] - Math.PI) { kick('sink', -0.95); kick('roll', (i % 2 ? 1 : -1) * 0.42); kick('pitch', i >= 2 ? -0.32 : 0.22); ev.steps.push(i); }
    D.q[i] = q; }
  if (D.lastRo !== undefined && D.lastRo < 0.74 && ro >= 0.74) { kick('sink', -1.6); kick('pitch', -0.6); kick('tailZ1', 1.4); kick('tailZ2', 2); ev.slam = true; } // the slam (the tail bounces)
  D.lastRo = ro;
  if (D.koAt !== undefined && !D.koSlam && ck - D.koAt > 0.35) { D.koSlam = true; kick('sink', -2.2); kick('pitch', -0.9); kick('roll', 0.8); kick('tailZ1', 1.6); kick('tailZ2', 2.2); ev.slam = true; } // the knockout lands
  // The body rides on its legs: a lifted foot takes its corner's support away, so the body tips toward it and
  // leans its weight across onto the feet still planted (lift: each leg's, 0/1 hind, 2/3 fore, odd = left).
  const lift = [0, 1, 2, 3].map(i => dragonStride(a.phase, i).up * g), liftL = lift[1] + lift[3] - lift[0] - lift[2], liftF = lift[2] + lift[3] - lift[0] - lift[1];
  // Its momentum: how fast it's going and how hard it's speeding up or slowing (tiles/s, /s²) — starting off it
  // rocks back onto its haunches, head and tail left behind; stopping, it pitches forward and they swing through.
  const spd = dt > 1e-4 ? (a.moved || 0) / dt : 0, v0 = D.vel ?? spd; D.vel = v0 + (spd - v0) * Math.min(1, dt * 5);
  const acc = spring('acc', dt > 1e-4 ? Math.max(-3, Math.min(3, (D.vel - v0) / dt)) : 0, 60, 1) * awake;
  // the breath: it lunges into the blast and is shoved back by it (on a spring: it overshoots and rocks to rest);
  // as the blast lets go it braces — haunches down, tail whipped up (on the ground: aloft it has nothing to brace on, and
  // the kick pitched it tail-down in flight)
  if (D.lastBlast !== undefined && blast < D.lastBlast && fly < 0.5) { kick('sink', -1.3); kick('pitch', -0.55); kick('tailZ1', 1.3); kick('tailZ2', 1.8); kick('lunge', 0.9); }
  D.lastBlast = blast;
  const lunge = spring('lunge', 0.13 * bl - 0.05 * inhale, 45, 0.3);
  // body: sink and bounce, roll with the steps and an idle weight shift, pitch about the hind feet (rear up / lurch)
  const sink = spring('sink', 0, 55, 0.3);
  const shift = Math.sin(ck * 0.33 + idp) * awake * (1 - g);                              // idle: the weight rocks from side to side
  // its turn rate (rad/s, + toward the model's +z, its left): the body leans in (+roll), the head leads (−neckY turns
  // it that way), the tail swings out wide (−tail yaw) and whips back after
  const tr = Math.max(-0.6, Math.min(0.6, a.turn || 0)) * awake;
  const roll = spring('roll', liftL * 0.075 + shift * 0.04 + tr * 0.18, 11, 0.42);
  const pitch = spring('pitch', 0.3 * rr + 0.07 * inhale - 0.09 * bl - liftF * 0.07 + acc * 0.035 + 0.24 * (lieH - lieF) - 0.1 * fly - 0.1 * eCrouch + 0.16 * eLeap - 0.14 * eStrike + 0.1 * eUp, 22, 0.42);   // (up on its forelegs first)
  const sway = spring('sway', -liftL * 0.07 - shift * 0.025, 14, 0.5);                             // its weight carried across, onto the planted side
  const yaw = spring('yaw', Math.sin(a.phase + 0.4) * 0.07 * g, 18, 0.5);                         // shoulders and hips swing with the stride
  // neck and head: lag behind the body (a head of that weight swings through), look round slowly when idle
  const lookT = (0.45 * Math.sin(ck * 0.29 + idp) + 0.2 * Math.sin(ck * 0.71 + 2)) * (1 - slNeck) * (1 - g * 0.6) * (1 - rr) * (1 - bl);
  // (the head is steadied: it counters the body's pitch, roll and swing, so it rides level and on course while the
  // body works under it; momentum throws the neck back as it starts off and forward as it stops)
  const neck = spring('neck', -1.25 * slNeck - 0.35 * eCrouch - 0.95 * eStrike + 0.4 * eUp - (0.45 + 0.25 * bl) * fly + 0.2 * inhale - 0.4 * bl + 0.12 * rr - 0.5 * pitch + acc * 0.07 - Math.sin(2 * a.phase + 0.6) * 0.12 * g + Math.sin(ck * 0.5 + idp) * 0.06 * awake * (1 - g), 16, 0.42);
  const neckY = spring('neckY', lookT * (1 - Math.min(1, Math.abs(tr) * 3)) - tr * 0.9 - yaw * 0.8, 6, 0.55);
  const head = spring('head', 0.8 * slNeck + 0.2 * eCrouch + 0.55 * eStrike - 0.4 * eUp + (0.3 + 0.75 * bl) * fly - 0.3 * inhale + 0.3 * bl - 0.3 * roarJaw - 0.35 * pitch * awake, 26, 0.45);
  const headX = spring('headX', (Math.sin(ck * 23) * 0.05 * roarJaw + Math.sin(ck * 37) * 0.03 * bl - roll * 0.7) * awake, 60, 0.3);   // the roar and the blast shake it
  const snore = sl * 0.07 * Math.max(0, Math.sin(bp + Math.PI));
  const jaw = spring('jaw', 0.65 * bl + 0.75 * roarJaw + 0.85 * eGape + 0.3 * eChew + snore + 0.06 * inhale + Math.sin(ck * 41) * 0.05 * bl, 70, 0.55);
  const blink = Math.max(0, Math.sin(ck * 0.83 + idp)) ** 60, eyeShut = Math.max(slEye, blink);
  // tail, three joints: the swing travels down it — each joint later and wider than the last, on a softer spring,
  // so the tip whips; pressed down when it rears (and bounced by the slam); curled round the body asleep
  const wave = k => Math.sin(ck * 0.45 + idp - k * 0.9) * (0.16 + 0.07 * k) * awake * (1 - g) - Math.sin(a.phase - k * 0.8) * (0.14 + 0.06 * k) * g
    + Math.sin(ck * 4 - k * 1.2) * 0.12 * bl * k;                                                // (the breath's recoil lashes the tip)
  // (a counterweight: it swings against the body's own swing and sway, lifts as the body pitches down and trails
  // back as it speeds up — each joint a little more than the last)
  const tail = [0, 1, 2].map(k => spring('tail' + k, wave(k) + [0.6, 0.65, 0.7][k] * sl - tr * [0.5, 0.45, 0.4][k] - (yaw * 1.2 + sway * 2.5) * (1 + 0.5 * k) * awake, [5, 7, 9][k], [0.35, 0.3, 0.25][k]));
  const tailZ = [0, 1, 2].map(k => spring('tailZ' + k, [-0.12 * sl - 0.4 * rr + 0.12 * bl, -0.1 * sl - 0.12 * rr + 0.06 * bl, 0.08 * sl + 0.1 * rr][k] - (0.45 * pitch + acc * 0.05) * (1 - 0.3 * k) * awake * (1 - rr), [9, 8, 10][k], [0.4, 0.35, 0.3][k]));
  const spade = spring('spade', 0.6 * sl * Math.max(0, Math.sin(ck * 0.3 + idp)) ** 12 * Math.sin(ck * 9) + 0.3 * tail[2], 40, 0.3); // twitching in its sleep
  // wings: open to the roar and the breath (half at the inhale), beating as it roars; folded they rise with the breathing
  const shuffle = 0.3 * Math.max(0, Math.sin(ck * 0.17 + idp)) ** 10 * (1 - g);                // now and then it resettles its wings
  const open = Math.max(0, Math.min(1, spring('wing', Math.max(bl, rr, 0.55 * inhale, e.target && !moving ? 0.3 : 0, shuffle, 0.35 * eCrouch, 0.8 * eLeap) * awake + stretch + fly, 12, 0.5)));
  const beat = Math.sin(ck * 7) * 0.35 * rr + flap * 0.6 * fly + spring('wingBob', 0, 30, 0.3) * 0.5 + Math.sin(2 * a.phase - 0.8) * 0.08 * g; // folded wings bounce with the steps
  if (g > 0.5) kick('wingBob', -Math.abs(D.sp.sink ? D.sp.sink.v : 0) * dt * 3);
  const flame = bl > 0.02 ? Math.min(1, blast * 6) : 0;
  ev.snore = sl > 0.8 && D.lastBp !== undefined && Math.sin(D.lastBp + Math.PI) < 0.95 && Math.sin(bp + Math.PI) >= 0.95;
  ev.smoke = snort || (blast > 0.6 && blast < 1 && Math.random() < dt * 6);
  D.lastBp = bp;
  const reach = rr * (0.7 + 0.3 * Math.sin(ck * 5)) + 0.3 * inhale;                              // fore legs paw the air as it rears
  const tuckF = Math.max(lieF, fly, 0.55 * eLeap), tuckH = Math.max(lieH, fly, 0.35 * eLeap);                              // (aloft the legs fold up as they do lying)
  a.lie = (tuckF + tuckH) / 2; a.lieF = tuckF; a.lieH = tuckH;   // (lie: the legs tucked under — fore and hind each — apart from sl, asleep)
  // the body's offset: pitched about the hind feet, lurched by the breath, crouched by the inhale, lowered asleep
  const hind = -0.45, bodyX = hind - hind * Math.cos(pitch) + lunge + 0.3 * eStrike, bodyY = -hind * Math.sin(pitch) + sink * 0.12 - 0.07 * inhale - 0.4 * (lieF + lieH) / 2 + (1.5 - 0.1 * flap) * fly - 0.16 * eCrouch + 0.75 * eLeap;
  return { ck, sl, lie: (tuckF + tuckH) / 2, lieF: tuckF, lieH: tuckH, fly, awake, g, rr, inhale, bl, blast, chest, sink, roll, pitch, yaw, bodyX, bodyY, bodyZ: sway, neck, neckY, head, headX, jaw, eyeShut,
    tail, tailZ, spade, open, beat, flame, reach, ev };
}
// The dragon's wing, bat-style, laid out for fold fd (0 spread … 1 folded; tuck 0..1 tighter still, asleep): joints
// shoulder S → elbow E → wrist W, fingertips F[0..3], the attach B on the flank behind the shoulder. Spread, the arm is
// a V — the upper arm swept back, the forearm forward to the wrist — and the arm's web (S–E–W–last finger–R[]–B) hangs
// in it: narrow at the body, its trailing edge R[] a curve scooped in toward the elbow. M[k]: the scallop points
// between fingertips. In the wing's own plane: x chord (back −), y span (out), z its normal (the pleats step out of it
// in turn, by side sd).
const DRAGON_WING = { S: [0.05, 0], LU: 0.56, LF: 0.74, LK: [1.3, 1.24, 1.1, 0.92], B: [-0.46, 0.03], scallop: 0.4, WEB: 4,
  // joint angles from the span axis, + toward the back: spread (arm out, fingers fanned) → folded (upper arm back,
  // forearm doubled forward along it, fingers doubled back along that, drawn together: shut tight against the flank)
  spread: { u: 0.42, f: -0.86, k: [0.26, 0.68, 1.1, 1.5] }, folded: { u: 1.4, f: -2.65, k: [2.8, 2.88, 2.96, 3.04] },
  tucked: { u: 1.45, f: -2.75, k: [2.9, 2.96, 3.02, 3.08] },                               // asleep: folded tighter still, fingers pulled in
  pleat: [0.07, 0.02, 0.07, 0.02] };                                                       // folded, the fingers step out of the plane in turn: the membrane between zig-zags
function dragonWingJoints(fd, tuck, sd){
  const WG = DRAGON_WING, e = fd * fd * (3 - 2 * fd), A = (a, b) => a + (b - a) * e, P = WG.spread, T = WG.tucked, F0 = WG.folded;
  const mixQ = (a, b) => a + (b - a) * tuck, Q = { u: mixQ(F0.u, T.u), f: mixQ(F0.f, T.f), k: F0.k.map((v, k) => mixQ(v, T.k[k])) }; // the fold, tucked tighter as it sleeps
  const dir = th => [-Math.sin(th), Math.cos(th)], at = (o, th, L, z = 0) => { const v = dir(th); return [o[0] + v[0] * L, o[1] + v[1] * L, z]; };
  const S = [WG.S[0], WG.S[1], 0], u = A(P.u, Q.u), E = at(S, u, WG.LU), f = u + A(P.f, Q.f), W = at(E, f, WG.LF);
  const F = WG.LK.map((L, k) => at(W, f + A(P.k[k], Q.k[k]), L, sd * WG.pleat[k] * e));
  // (nothing stretches as it folds: the bones keep their lengths and the membrane its anchor — only the joints turn,
  // and the slack trailing edge sags in less)
  const B = [WG.B[0], WG.B[1], 0], mid = (a, b, t, z) => [(a[0] + b[0]) / 2 + (W[0] - (a[0] + b[0]) / 2) * t, (a[1] + b[1]) / 2 + (W[1] - (a[1] + b[1]) / 2) * t, z];
  const M = F.slice(0, -1).map((p, k) => mid(p, F[k + 1], WG.scallop * (1 - 0.3 * e), (p[2] + F[k + 1][2]) / 2 - sd * 0.03 * e));
  // (the web's edge: a curve from the last fingertip in to the flank, drawn toward the elbow — deeper as it slackens)
  const L = F[F.length - 1], pull = A(0.8, 0.92), c = [0, 1].map(i => (L[i] + B[i]) / 2 + (E[i] - (L[i] + B[i]) / 2) * pull);
  const R = Array.from({ length: WG.WEB }, (_, k) => { const t = (k + 1) / (WG.WEB + 1), w = 1 - t; return [w * w * L[0] + 2 * w * t * c[0] + t * t * B[0], w * w * L[1] + 2 * w * t * c[1] + t * t * B[1], L[2] * w * w]; });
  return { S, E, W, B, F, M, R, e };
}
// How the wings are carried (both views), from the pose P: ang — raised from level about the body's long axis;
// pitch — the leading edge tipped up; fd — the fold. Kept near level, spread or folded: the map is seen from above,
// and a wing raised or tipped much stands edge-on to that view from some side and shows as a line. Folded they lie
// back over the flanks, lifting a little with each breath; roaring they open wide to the sides.
function dragonWingCarry(P){
  const open = 0.1 + 0.12 * P.rr + 0.6 * P.beat, shut = 0.35 + P.chest * 2;
  // (asleep they droop down the flanks and tip back along the body: carried level, the folded bundles stood up over
  // the spine like a spare spike)
  return { ang: (shut + (open - shut) * P.open) * (1 - P.sl) + (-0.85 + P.chest * 1.5) * P.sl, pitch: (0.08 - (P.pitch || 0)) * P.open * (1 - P.sl) + 0.08 * P.sl,   // (levelled against the body's rearing)
    fd: Math.max(0, Math.min(1, 1 - P.open - P.chest * 1.2 * (1 - P.sl))) };
}
// The dragon's legs: a two-bone reach (thigh th, shin sh, the knee bending by `bend`: hind forward +1, fore back −1)
// from the hip to a foot at (tx, ty) (hip-relative, y up): the hip and knee angles, 0 = straight down, + toward +x.
const DRAGON_FOOT = 0.1; // the ankle's height over the sole
// The trunk's line, tail root → neck root: through the middles of the haunch, barrel and chest and up through the
// shoulder — [x, y, half-height, half-width]; the first and last points only aim it along the tail and the neck.
// dragonTrunk(u), u 0 (tail root) … 1 (neck root): the point there, the line's heading (unit) and the girth. The 3D
// skin's rings and the 2D art's tubes both stand on it, so the two bodies are one shape.
const DRAGON_SPINE = [[-1.1, 0.69], [-0.8, 0.74, 0.26, 0.26], [-0.52, 0.74, 0.31, 0.33], [-0.12, 0.76, 0.35, 0.35], [0.28, 0.8, 0.39, 0.37], [0.5, 0.9, 0.3, 0.29], [0.62, 0.95, 0.23, 0.23], [0.8, 1.25]];
function dragonTrunk(u){
  const S = DRAGON_SPINE, n = S.length - 3, f = Math.max(0, Math.min(1, u)) * n, i = Math.min(n - 1, Math.floor(f)), t = f - i, p0 = S[i], p1 = S[i + 1], p2 = S[i + 2], p3 = S[i + 3];
  const k = c => [2 * p1[c], p2[c] - p0[c], 2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c], 3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]], X = k(0), Y = k(1);   // (a Catmull-Rom span)
  const at = q => 0.5 * (q[0] + q[1] * t + q[2] * t * t + q[3] * t * t * t), dv = q => 0.5 * (q[1] + 2 * q[2] * t + 3 * q[3] * t * t);
  const tx = dv(X), ty = dv(Y), tl = Math.hypot(tx, ty) || 1, e = t * t * (3 - 2 * t);
  return { x: at(X), y: at(Y), tx: tx / tl, ty: ty / tl, ry: p1[2] + (p2[2] - p1[2]) * e, rz: p1[3] + (p2[3] - p1[3]) * e };
}
// The spikes down the spine: ONE row, evenly spaced (d) along its top line from behind the head to the tail's tip,
// tallest (h) over the shoulders (peak: that far down the line), smaller toward the head (×h0) and the tip (×h1), all
// swept back. `line`: the top line as points in order, each { k: its part, x, y in the part's own plane, nx, ny the
// surface's normal }, the parts joined end to start. Returns where each spike stands (a point of the line) and its height.
// (NECK_SWEEP: the neck's lean less, or — its back facing the tail already — they lie down onto the shoulders'; the
// neck's line stops NECK_FROM up it and the back's BACK_TO along it, short of where the two meet: else both stood spikes there)
const DRAGON_SWEEP = 0.45, DRAGON_NECK_SWEEP = 0.05, DRAGON_NECK_FROM = 0.3, DRAGON_BACK_TO = 0.86, DRAGON_SPIKE_ROW = { d: 0.3, start: 0.14, end: 0.1, h: 0.3, peak: 0.24, h0: 0.6, h1: 0.42 };   // (few and large: they read at the map's scale)
function dragonSpikeRow(line){
  const S = DRAGON_SPIKE_ROW, cum = []; let len = 0;
  line.forEach((p, i) => { if (i && line[i - 1].k === p.k) len += Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y); cum.push(len); });
  const row = [];
  for (let s = S.start, i = 0; s < len - S.end; s += S.d) { while (i < line.length - 1 && cum[i] < s) i++;
    // (on the back a spike stands near upright whatever the slope under it: where the back climbs to the neck its
    // normal points at the tail, and a spike square to it lay right back)
    const p = line[i], up = p.k === 'body' ? Math.max(-0.3, Math.min(0.3, Math.atan2(-p.nx, p.ny))) : null;
    const q = s / len; row.push({ ...p, ...(up === null ? {} : { nx: -Math.sin(up), ny: Math.cos(up) }), h: S.h * (q < S.peak ? S.h0 + (1 - S.h0) * q / S.peak : 1 - (1 - S.h1) * (q - S.peak) / (1 - S.peak)) }); }
  return row;
}
// (the neck's line, in its own plane; the head's, in its own: [x, y, half-height, half-width] — skull, then a long
// wedge of a snout; the tail's three joints, each [dx, dy] from the last, and the tail's radius at each joint)
const DRAGON_HEAD = [[-0.08, -0.01, 0.125, 0.125], [0.04, 0.02, 0.15, 0.17], [0.16, 0.01, 0.145, 0.155], [0.32, -0.03, 0.105, 0.11], [0.56, -0.08, 0.065, 0.07]];
const DRAGON_TAIL = [[-0.6, -0.16], [-0.6, -0.2], [-0.55, 0.02]], DRAGON_TAIL_R = [0.26, 0.17, 0.1, 0.05];
const DRAGON_NECK = [[0, 0], [0.18, 0.3], [0.3, 0.58], [0.42, 0.74]];
// (a hind leg has a third bone: the long foot, from the hock — set `hock` back and up from the ankle — down to the
// ankle; the two-bone reach is then to the hock, so the knee points forward and the hock back)
const DRAGON_LEG = { hind: { th: 0.27, sh: 0.25, bend: 1, hock: [-0.09, 0.17] }, fore: { th: 0.28, sh: 0.32, bend: -1 } };
// Lying: the hip ~0.22 over the ground, so each joint rests ON it beside the body. Hind: thigh down-forward to the
// knee on the ground at the flank, shin folded straight back along it (the foot under it). Fore, a sphinx's: upper
// arm down-back to the elbow at the chest's side, forearm out forward along the ground.
// (the shin / forearm lifts DRAGON_TUCK_UP off level, so its end — the ankle, DRAGON_FOOT over the sole — sits at foot
// height: lying flat along the ground put the ankle AT the ground, sinking each foot and poking its claws through)
const DRAGON_TUCK_UP = Math.asin(DRAGON_FOOT / 0.33);
// (hind: the shin's end is the hock, lifted to foot height, and the long foot lies forward from it along the ground)
const DRAGON_TUCK_HIP = Math.acos(0.22 / DRAGON_LEG.hind.th);
const DRAGON_TUCK = { hind: { hip: DRAGON_TUCK_HIP, knee: -Math.PI / 2 - DRAGON_TUCK_HIP - Math.asin(DRAGON_FOOT / DRAGON_LEG.hind.sh), out: 0.6, hock: Math.PI / 2 }, fore: { hip: -0.67, knee: Math.PI / 2 + 0.67 + DRAGON_TUCK_UP, out: 0.36 } };
// A leg's pose for its ankle at (tx, ty) from the hip, going over to the lying pose T by lie: the hip and knee angles,
// and the long foot's (a hind leg's: from the hock down to the ankle; 0 = straight down, + toward +x) with its length.
// Going down, it is the ANKLE that travels — from where it stands to where it lies (T's own ankle) — and the leg
// reaches for it all the way: easing the joint angles instead swung the knee through the planted foot as the body sank.
function dragonLegPose(L, T, tx, ty, lie){
  const hk = L.hock || [0, 0], fl = Math.hypot(hk[0], hk[1]), f0 = Math.atan2(-hk[0], hk[1]), fT = T.hock ?? f0, f = f0 + (fT - f0) * lie;
  const lx = Math.sin(T.hip) * L.th + Math.sin(T.hip + T.knee) * L.sh + Math.sin(fT) * fl, ly = -Math.cos(T.hip) * L.th - Math.cos(T.hip + T.knee) * L.sh - Math.cos(fT) * fl;
  const ax = tx + (lx - tx) * lie, ay = ty + (ly - ty) * lie, [h, k] = dragonLegIK(L, ax - Math.sin(f) * fl, ay + Math.cos(f) * fl);
  return [h, k, f, fl];
}
function dragonLegIK(L, tx, ty){
  const d = Math.max(Math.abs(L.th - L.sh) + 0.02, Math.min(L.th + L.sh - 1e-3, Math.hypot(tx, ty)));
  const base = Math.atan2(tx, -ty), a1 = Math.acos((L.th * L.th + d * d - L.sh * L.sh) / (2 * L.th * d)), k = Math.acos((L.th * L.th + L.sh * L.sh - d * d) / (2 * L.th * L.sh));
  return [base + L.bend * a1, -L.bend * (Math.PI - k)];
}
// The dragon's animation sounds (its footfalls, the slam, snoring), from the view that draws it — the 2D map or the
// 3D world view, never both. Viewer-only.
function dragonSounds(e, ev){
  if (!window.playSound) return;
  if (ev.steps.length) playSound('dragon_step', e.x, e.y);
  if (ev.slam) playSound('dragon_slam', e.x, e.y);
  if (ev.snore) playSound('dragon_snore', e.x, e.y);
}
const DRAGON_COL = { plate: '#2b332c', plateLit: '#465245', plateDark: '#212822', body: '#4f5c4e', dark: '#434f43', bone: '#2b332c', belly: '#bfbd8c', membrane: '#667266', horn: '#ece2c8', eye: '#ffc832', glow: '#ff7a1c' };   // (a dark grey-green hide, as its portrait's)
// The dragon in 2D: the 3D model's own shape (the same model numbers as js/pov3d.js), posed by the same dragonAnim
// numbers, and projected at its real heading into the map's isometric view — so it reads from every direction as
// it turns (side, three-quarter, front, back). Round parts project to ellipses, limbs to tubes, plates and wings to
// polygons; they're painted far to near under one black silhouette, with a flat cel shadow on each rounded part.
// (to scale with the map, as the 3D model: a model unit is a tile — HALF_TW across the iso view, the 3D view's HPX
// tall — divided by the UNIT_SCALE drawUnit applies)
const DRAGON_K = HALF_TW * Math.SQRT2 * Math.sqrt(3) / 2 / UNIT_SCALE, DRAGON_C = HALF_TW / UNIT_SCALE, dragon2D = new Map();
const DRAGON_STRIDE = 0.5 * Math.sin(0.6), DRAGON_LIFT = 0.12; // (GAIT.dragon, js/pov3d.js — keep the two equal)
function drawDragonBody(e){
  // the animation: its own clock and stride per dragon; the selection/outline mask pass re-draws the last pose
  let a = dragon2D.get(e.id);
  if (!a) dragon2D.set(e.id, a = { phase: 0, gait: 0, px: e.x, py: e.y, last: 0 });
  if (!window._maskDraw || !a.P) {
    const now = artNow(), dt = a.last ? Math.min(0.25, Math.max(0, now - a.last) / 1000) : 1 / 60; a.last = now;
    const moved = Math.hypot(...walkedSince(a, e)); a.moved = moved; a.dt = dt;
    dragonGaitStep(e, a, moved, dt, DRAGON_STRIDE);
    a.P = e.__deathAge != null ? dragonDeathPose(e.__deathAge) : dragonAnim(e, a, dt);
    if (e.__deathAge == null) {
      // (the dust at the foot that lands, as the 3D's; a slam's at both fore feet)
      const Q = a.P, dust = (i, n, sp, r) => { const hind = i < 2, hd = (e.faceAng || 0) - (Q.yaw || 0), z = (hind ? 0.29 : 0.27) * (i % 2 ? 1 : -1) + (Q.bodyZ || 0),
        x = Q.bodyX + (hind ? -0.45 : 0.36) * Math.cos(Q.pitch) - 0.62 * Math.sin(Q.pitch) + dragonStride(a.phase, i).x * DRAGON_STRIDE * Q.g;
        spawnParticles(e.x + x * Math.cos(hd) - z * Math.sin(hd), e.y + x * Math.sin(hd) + z * Math.cos(hd), '#b7a27a', n, sp, r); };
      for (const i of Q.ev.steps) dust(i, 2, 0.02, 0.6);
      if (Q.ev.slam) for (const i of [2, 3]) dust(i, 4, 0.04, 1.4);
      dragonSounds(e, a.P.ev);
    }
  }
  const P = a.P, C = DRAGON_COL, K = DRAGON_K, cos = Math.cos, sin = Math.sin, TAU = Math.PI * 2;
  X.save(); if (e.facing === -1) X.scale(-1, 1);                                                     // (it draws its own heading: undo drawUnit's mirror)
  // --- the projection: model (x forward, y up, z to its left) → world by its heading → the isometric screen (px) ---
  const hd0 = (e.faceAng !== undefined ? e.faceAng : (e.dir !== undefined ? e.dir : 7) * Math.PI / 4) - (P.yaw || 0);   // (its stride's swing, as the 3D body's yaw)
  const fx = cos(hd0), fy = sin(hd0), sx = -fy, sy = fx, Cc = DRAGON_C, RR = Cc * Math.SQRT2;          // (a tube's thickness: the across-the-view scale, not the vertical)
  const Pf = [(fx - fy) * Cc, (fx + fy) * Cc / 2], Ps = [(sx - sy) * Cc, (sx + sy) * Cc / 2];
  const pj = (x, y, z) => [x * Pf[0] + z * Ps[0], x * Pf[1] + z * Ps[1] - y * K];
  const depth = (x, z) => x * (fx + fy) + z * (sx + sy);                                             // nearer the viewer = larger
  const cp = cos(P.pitch), spc = sin(P.pitch);
  const bm = (x, y, z = 0) => [P.bodyX + x * cp - y * spc, P.bodyY + x * spc + y * cp, z + (P.bodyZ || 0)];   // body frame → model
  // --- path helpers (screen px); every subpath wound one way, so overlapping pieces of one path never cut holes ---
  const polyP = pts => { let a2 = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a2 += p[0] * q[1] - q[0] * p[1]; }
    const o = a2 < 0 ? pts.slice().reverse() : pts; X.moveTo(o[0][0], o[0][1]); for (let i = 1; i < o.length; i++) X.lineTo(o[i][0], o[i][1]); X.closePath(); };
  const ellP = (cx, cy, rx, ry, rot = 0) => { X.moveTo(cx + rx * cos(rot), cy + rx * sin(rot)); X.ellipse(cx, cy, Math.max(0.5, rx), Math.max(0.5, ry), rot, 0, TAU); };
  // An ellipsoid in a frame f (f(x, y, z) → model point: the body's, the head's, the jaw's) seen on screen: its three
  // radii projected as vectors, and the ellipse they span (from their covariance) — turned with the part, not boxed
  // upright, so a long jaw seen at a slant stays a slim slanted oval.
  const ellOf = (f, x, y, z, rx, ry, rz) => { const o = pj(...f(x, y, z));
    const ax = [f(x + rx, y, z), f(x, y + ry, z), f(x, y, z + rz)].map(m => { const q = pj(...m); return [q[0] - o[0], q[1] - o[1]]; });
    let sxx = 0, sxy = 0, syy = 0; for (const [u, v] of ax) { sxx += u * u; sxy += u * v; syy += v * v; }
    const tr = (sxx + syy) / 2, dd = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy), rot = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    return [o[0], o[1], Math.sqrt(tr + dd), Math.sqrt(Math.max(0, tr - dd)), rot, f(x, y, z)]; };
  const tubeP = (a0, a1, ra, rb) => { const dx = a1[0] - a0[0], dy = a1[1] - a0[1], l = Math.hypot(dx, dy) || 1e-6, nx = -dy / l, ny = dx / l;
    ellP(a0[0], a0[1], ra, ra); ellP(a1[0], a1[1], rb, rb);
    polyP([[a0[0] + nx * ra, a0[1] + ny * ra], [a1[0] + nx * rb, a1[1] + ny * rb], [a1[0] - nx * rb, a1[1] - ny * rb], [a0[0] - nx * ra, a0[1] - ny * ra]]); };
  // the parts, painted far to near: { d (depth), col + path (an outlined flat shape) and / or draw (its own painting) }
  const parts = [], add = (col, d, path) => { const p = { col, d, path }; parts.push(p); return p; };
  // an ellipsoid in a frame → the ellipse it projects to
  const blobF = (col, f, x, y, z, rx, ry, rz, dBias = 0) => { const [cx, cy, a, b2, rot, m] = ellOf(f, x, y, z, rx, ry, rz); return add(col, depth(m[0], m[2]) + dBias, () => ellP(cx, cy, a, b2, rot)); };
  const tube = (col, m0, m1, r0, r1, dBias = 0) => { const a0 = pj(...m0), a1 = pj(...m1); return add(col, (depth(m0[0], m0[2]) + depth(m1[0], m1[2])) / 2 + dBias, () => tubeP(a0, a1, r0 * RR, r1 * RR)); };
  // a claw: round at its root (radius r), straight-sided to a bare point — no rounded tip to read as a bead on its end
  const claw = (col, m0, m1, r, dBias = 0) => { const a0 = pj(...m0), a1 = pj(...m1), dx = a1[0] - a0[0], dy = a1[1] - a0[1], l = Math.hypot(dx, dy) || 1e-6, nx = -dy / l * r * RR, ny = dx / l * r * RR;
    add(col, (depth(m0[0], m0[2]) + depth(m1[0], m1[2])) / 2 + dBias, () => { ellP(a0[0], a0[1], r * RR, r * RR); polyP([[a0[0] + nx, a0[1] + ny], a1, [a0[0] - nx, a0[1] - ny]]); }); };
  const poly = (col, ms, dBias = 0) => { const pts = ms.map(m => pj(...m)); return add(col, ms.reduce((s, m) => s + depth(m[0], m[2]), 0) / ms.length + dBias, () => polyP(pts)); };
  const s1 = 1 + P.chest * 0.35, s2 = 1 + P.chest;
  const toView = [(fx + fy) / Math.SQRT2 * cos(Math.PI / 6), sin(Math.PI / 6), (sx + sy) / Math.SQRT2 * cos(Math.PI / 6)];   // toward the viewer (model), the iso 30°
  const hull2 = pts => { pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = []; for (const q of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let n = pts.length - 1; n >= 0; n--) { const q = pts[n]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    return lo.slice(0, -1).concat(up.slice(0, -1)); };
  // A skin: ONE surface, as the 3D model's — rings round a line of stations (each: centre c, unit vectors n up and z
  // across, half-height ry, half-width rz; arc: how far round from straight down its pale underside reaches). Its
  // facets that face the viewer are painted: pale on the underside, a shade darker where they face the ground, else
  // the hide's colour — so the pale and the shading are the surface's own, unbroken along it, and hidden where the
  // underside is. A strip between two rings is one part, sorted with everything else by its depth.
  const pth = L => { for (const q of L) polyP(q); };
  const skin = (st, R, dBias = 0) => { const strips = [], lit3 = [-0.42 * fx + 0.42 * fy, 0.8, -0.42 * sx + 0.42 * sy], bands = [['#3f4a40', st.map(q => artBand(q, toView, lit3, -1, 0.3))], ['#616f5d', st.map(q => artBand(q, toView, lit3, 1, 0.8))]];
    const S = st.map(q => Array.from({ length: R }, (_, k) => { const a = k / R * TAU, co = cos(a) * q.ry, si = sin(a) * q.rz; return pj(q.c[0] + q.n[0] * co + q.z[0] * si, q.c[1] + q.n[1] * co + q.z[1] * si, q.c[2] + q.n[2] * co + q.z[2] * si); }));
    for (let i = 0; i < st.length - 1; i++) { const A = st[i], B = st[i + 1], fill = [[C.body, []], [C.dark, []], [C.belly, []]], arc = Math.min(A.arc, B.arc);
      for (let k = 0; k < R; k++) { const a = (k + 0.5) / R * TAU, co = cos(a), si = sin(a), k1 = (k + 1) % R, o = [0, 1, 2].map(c => ((A.n[c] + B.n[c]) * co + (A.z[c] + B.z[c]) * si) / 2);
        if (o[0] * toView[0] + o[1] * toView[1] + o[2] * toView[2] > -0.2) fill[arc > 0 && -co > cos(arc) ? 2 : o[1] < -0.45 ? 1 : 0][1].push([S[i][k], S[i][k1], S[i + 1][k1], S[i + 1][k]]); }
      const all = fill.flatMap(f => f[1]); if (!all.length) { strips.push(null); continue; }
      if (bands.length) fill.splice(1, 1, ...bands.map(([col, bs]) => [col, [0, 1, 2, 3].map(k => [bs[i][k], bs[i][k + 1], bs[i + 1][k + 1], bs[i + 1][k]].map(q => pj(...q)))]));
      // (each colour's facets filled, and stroked in their own colour: else hairlines of the outline show between them)
      const pt = add(C.body, depth((A.c[0] + B.c[0]) / 2, (A.c[2] + B.c[2]) / 2) + dBias, () => pth(all)); pt.quads = all; strips.push(pt);
      pt.draw = () => { X.save(); X.lineWidth = 0.9 / UNIT_SCALE;
        for (const [col, L] of fill) if (L.length) { X.fillStyle = X.strokeStyle = col; X.beginPath(); pth(L); X.fill(); X.stroke(); } X.restore(); }; }
    return strips; };
  // A limb's own outline over what lies behind it (the head against the chest it points out of, a leg against the
  // flank): its strips' shape stroked just before the farthest of them — and of `join`, the strips it grows out of —
  // is painted. They then paint over the line's inner half and over where it crosses the join, so it shows only where
  // the limb overlaps something farther. (The silhouette pass strokes everything first: against the body that's lost.)
  const outline = (strips, join = []) => { const own = strips.filter(Boolean), all = own.concat(join.filter(Boolean)); if (!own.length) return;
    parts.push({ d: Math.min(...all.map(p => p.d)) - 1e-4, draw: () => { X.save(); X.lineJoin = 'round'; X.strokeStyle = '#000'; X.lineWidth = 2.2 / UNIT_SCALE; X.beginPath(); for (const p of own) pth(p.quads); X.stroke(); X.restore(); } }); };

  // a station in a frame F(along, up, across → model): at (x, y), its up toward (ux, uy)
  const inF = (F, x, y, ux, uy, ry, rz, arc = 0) => { const c = F(x, y, 0), n = F(x + ux, y + uy, 0), z = F(x, y, 1); return { c, n: [n[0] - c[0], n[1] - c[1], n[2] - c[2]], z: [z[0] - c[0], z[1] - c[1], z[2] - c[2]], ry, rz, arc }; };
  // A spike standing at (x, y) in frame F's plane, leaning ln: a flat blade (its base across the spine, a little
  // thickness so end-on it isn't a line), two-tone down its ridge — the half toward the view's left lit — so it reads as a solid.
  const spike = (F, x, y, h, ln) => { const c = cos(ln), sn = sin(ln), b = 0.3 * h, w = 0.1 * h, ap = F(x - h * sn, y + h * c, 0), bs = F(x, y, 0);
    const A = pj(...ap), B = pj(...bs), base = [F(x + b * c, y + b * sn, 0), F(x - b * c, y - b * sn, 0), F(x, y, w), F(x, y, -w)].map(m => pj(...m)), out = hull2([A, ...base]);
    const lit = hull2([A, B, ...base.filter(q => ((A[0] - B[0]) * (q[1] - B[1]) - (A[1] - B[1]) * (q[0] - B[0])) * (A[1] - B[1]) > 0)]);
    add(C.plateDark, (depth(ap[0], ap[2]) + depth(bs[0], bs[2])) / 2 + 0.01, () => polyP(out)).draw = () => { X.fillStyle = C.plateDark; X.beginPath(); polyP(out); X.fill();
      if (lit.length > 2) { X.fillStyle = C.plateLit; X.beginPath(); polyP(lit); X.fill(); } }; };
  // tail: from the trunk's end, three joints (their swing turning it sideways, their lift bending it), the spade
  let tailEnd = null; const tailF = [];   // each tail joint's own plane (for its spikes): F(along it, up from it, across), its length and radii
  { let x = -0.8, y = 0.74, z = 0, yaw = 0, pit = 0;
    DRAGON_TAIL.forEach(([dx, dy], k) => { const r0 = DRAGON_TAIL_R[k], r1 = DRAGON_TAIL_R[k + 1];
      yaw += P.tail[k]; pit += P.tailZ[k]; const L = Math.hypot(dx, dy), ang = Math.atan2(dy, dx) + pit;
      const nx = x + cos(ang) * L * cos(yaw), ny = y + sin(ang) * L, nz = z + L * sin(yaw);
      // the joint's own plane: t along it (toward the tip), n the upward normal, sd across
      const o = [x, y, z], t = [(nx - x) / L, (ny - y) / L, (nz - z) / L], tl = Math.hypot(...t), nv = [-t[1] * t[0], tl * tl - t[1] * t[1], -t[1] * t[2]], nl = Math.hypot(...nv) || 1;
      const sd = [t[1] * nv[2] - t[2] * nv[1], t[2] * nv[0] - t[0] * nv[2], t[0] * nv[1] - t[1] * nv[0]];
      tailF.push({ F: (u, v, w) => bm(...[0, 1, 2].map(n => o[n] + t[n] / tl * u + nv[n] / nl * v + sd[n] / (tl * nl) * w)), len: L * tl, r0, r1 });
      x = nx; y = ny; z = nz; });
    // the spade, as the 3D one: a dark arrowhead on the tail's tip pointing on along it — a flattened cone (its
    // base round the tip, a broad thin blade, its point 0.42 on), the outline of its projected corners, so it reads from any side
    const back = [-cos(pit) * cos(yaw), -sin(pit), sin(yaw)], bl = Math.hypot(...back); back.forEach((v, n) => back[n] = v / bl);
    const up0 = [0, 1, 0], sdv = [back[1] * up0[2] - back[2] * up0[1], back[2] * up0[0] - back[0] * up0[2], back[0] * up0[1] - back[1] * up0[0]];
    const sl = Math.hypot(...sdv) || 1; sdv.forEach((v, n) => sdv[n] = v / sl);
    const upv = [sdv[1] * back[2] - sdv[2] * back[1], sdv[2] * back[0] - sdv[0] * back[2], sdv[0] * back[1] - sdv[1] * back[0]];
    const at = (d, a, b2) => bm(x + back[0] * d + sdv[0] * a + upv[0] * b2, y + back[1] * d + sdv[1] * a + upv[1] * b2, z + back[2] * d + sdv[2] * a + upv[2] * b2);
    const cone = [at(0.42, 0, 0)]; for (let n = 0; n < 8; n++) { const t = n / 8 * TAU; cone.push(at(-0.02, cos(t) * 0.05, sin(t) * 0.2)); }
    tailEnd = [at(0.5, 0, 0), ...cone.slice(1).map((_, n) => { const t = n / 8 * TAU; return at(-0.03, cos(t) * 0.07, sin(t) * 0.24); })];
    const cp2 = hull2(cone.map(m => pj(...m)));
    add(C.plate, cone.reduce((a, m) => a + depth(m[0], m[2]), 0) / cone.length + 0.02, () => polyP(cp2)); }
  // neck and head: the neck swings by P.neck, turns by P.neckY (a yaw at its root), the head by P.head, the jaw by P.jaw
  const nr = P.neck, ny = P.neckY;
  const nk = (x, y, w = 0) => { const lx = x * cos(nr) - y * sin(nr), ly = x * sin(nr) + y * cos(nr); return bm(0.6 + lx * cos(ny) + w * sin(ny), 0.95 + ly, -lx * sin(ny) + w * cos(ny)); };   // (a turn about the neck's root: `across` turned with it — the same sign on both sines sheared it, squashing the head as it turned)
  const hr = nr + P.head, hb = [0.5 * cos(nr) - 0.78 * sin(nr), 0.5 * sin(nr) + 0.78 * cos(nr)];
  const hdp = (x, y, z = 0) => { const lx = hb[0] + x * cos(hr) - y * sin(hr), ly = hb[1] + x * sin(hr) + y * cos(hr); return bm(0.6 + lx * cos(ny) + z * sin(ny), 0.95 + ly, -lx * sin(ny) + z * cos(ny)); };
  const jaw2 = Math.min(0.6, P.jaw), jr = hr - jaw2, jb = [0.08, -0.12];                             // (as the 3D jaw, capped: never gaping into a big pale patch)
  const jwp = (x, y, z = 0) => { const hx = jb[0] + x * cos(jr - hr) - y * sin(jr - hr), hy = jb[1] + x * sin(jr - hr) + y * cos(jr - hr); return hdp(hx, hy, z); };
  {
    // The spikes down the spine (dragonSpikeRow: one evenly spaced row): its top line runs down the back of the neck
    // (in the neck's plane), along the back, then out each tail joint (in its own plane).
    { const es = u => u * u * (3 - 2 * u), N = DRAGON_NECK, seg = N.slice(1).map((b, i) => Math.hypot(b[0] - N[i][0], b[1] - N[i][1])), tot = seg.reduce((a, b) => a + b, 0), top = [];
      for (let n = 0; n <= 40; n++) { const u = 1 - (1 - DRAGON_NECK_FROM) * n / 40; let d = u * tot, k = 0; while (k < seg.length - 1 && d > seg[k]) d -= seg[k++];
        const tx = (N[k + 1][0] - N[k][0]) / seg[k], ty = (N[k + 1][1] - N[k][1]) / seg[k], rr = 0.23 + (0.12 - 0.23) * es(u);
        top.push({ k: 'neck', x: N[k][0] + tx * d - ty * rr, y: N[k][1] + ty * d + tx * rr, nx: -ty, ny: tx }); }
      for (let n = 0; n <= 60; n++) { const q = dragonTrunk(DRAGON_BACK_TO * (1 - n / 60)), r = (q.ry + q.rz) / 2; top.push({ k: 'body', x: q.x - q.ty * r, y: q.y + q.tx * r, nx: -q.ty, ny: q.tx }); }
      tailF.forEach((T, k) => { for (let n = 0; n <= 30; n++) top.push({ k: 'tail' + k, x: n / 30 * T.len, y: T.r0 + (T.r1 - T.r0) * es(n / 30), nx: 0, ny: 1 }); });
      for (const q of dragonSpikeRow(top)) {
        if (q.k === 'body') spike(bm, (q.x - q.nx * 0.03) * s1, (q.y - q.ny * 0.03) * s2, q.h * s2, Math.atan2(-q.nx, q.ny) + DRAGON_SWEEP);
        else if (q.k === 'neck') spike(nk, q.x - q.nx * 0.03, q.y - q.ny * 0.03, q.h, Math.atan2(-q.nx, q.ny) + DRAGON_NECK_SWEEP);
        else spike(tailF[+q.k[4]].F, q.x, q.y - 0.03, q.h, -DRAGON_SWEEP); } }                          // (in a joint's plane its tip is ahead: swept on, toward it)
  }
  let headStrips = [];
  // the body: one skin from the tail's tip up the tail, along the trunk (dragonTrunk), up the neck and out the head to the nose
  { const st = [], es = u => u * u * (3 - 2 * u), UNDER = 1.25;
    // (a tail joint's frame runs toward the tip, so its `across` is the body's mirrored: turned back, or the rings twist where tail meets trunk)
    for (let k = 2; k >= 0; k--) { const T = tailF[k], F = (u, v, w) => T.F(u, v, -w); if (k === 2) st.push(inF(F, T.len + 0.03, 0, 0, 1, 0.004, 0.004, UNDER));
      for (let n = 0; n < 4; n++) { const u = 1 - 0.85 * n / 3, r = T.r0 + (T.r1 - T.r0) * es(u); st.push(inF(F, T.len * u, 0, 0, 1, r, r, UNDER)); } }
    for (let k = 0; k <= 14; k++) { const q = dragonTrunk(0.04 + 0.93 * k / 14), b = 1 + P.chest * 0.7; st.push(inF(bm, q.x * s1, q.y * s2, -q.ty, q.tx, q.ry * b, q.rz * b, UNDER)); }
    const along = (L, n, u0, each) => { for (let k = 0; k <= n; k++) { const f = (u0 + (1 - u0) * k / n) * (L.length - 1), i = Math.min(L.length - 2, Math.floor(f)), t = f - i, a = L[i], b = L[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; each(a[0] + dx * t, a[1] + dy * t, -dy / l, dx / l, f / (L.length - 1), a, b, t); } };
    along(DRAGON_NECK, 9, 0.1, (x, y, ux, uy, u) => { const r = 0.23 + (0.12 - 0.23) * es(u); st.push(inF(nk, x, y, ux, uy, r, r, UNDER)); });
    along([...DRAGON_HEAD, [0.605, -0.088, 0.045, 0.048], [0.628, -0.093, 0.004, 0.004]], 12, 0,   // (and the nose's round end)
      (x, y, ux, uy, u, a, b, t) => st.push(inF(hdp, x, y, ux, uy, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t)));
    const nHead = 13, strips = skin(st, 14), i0 = strips.length - nHead; headStrips = strips.slice(i0);   // (the head: its stations, and the strip joining it to the neck)
    outline(headStrips, strips.slice(i0 - 2, i0)); }
  // the mouth: a lower jaw — a tapered bar a shade darker than the hide — swinging down on its hinge under the snout
  // (rigid: it never stretches or warps as it opens), and the furnace glowing in the gap it opens: both behind the
  // whole head, so the snout covers their top from every side and they show only below it
  { const dH = Math.min(...headStrips.filter(Boolean).map(p => p.d)) - 0.002;
    tube(C.dark, jwp(0.02, -0.01), jwp(0.44, -0.035), 0.07, 0.04).d = dH;
    if (jaw2 > 0.12) poly(C.glow, [jwp(0.03, 0.03), hdp(0.12, -0.1), hdp(0.5, -0.12), jwp(0.42, 0)]).d = dH - 0.001; }
  // brow ridges: the one on the side toward the viewer (the far one stood up over the head's top as a stray lump)
  for (const zs of [-1, 1]) { const b = hdp(0.17, 0.105, zs * 0.115), m = hdp(0.17, 0.105, 0); if (depth(b[0], b[2]) >= depth(m[0], m[2])) blobF(C.plate, hdp, 0.17, 0.105, zs * 0.115, 0.085, 0.02, 0.035, 0.01); }
  // the horns, exactly the 3D model's: an even round tube (radius 0.03, round-ended) along its curve back and up from
  // the skull, both of them, each sorted by its own depth (the far one's root tucks behind the skull, as in 3D)
  for (const zs of [-1, 1]) { const q = t => hdp((1 - t) ** 2 * -0.05 + 2 * (1 - t) * t * -0.22 + t * t * -0.36, (1 - t) ** 2 * 0.11 + 2 * (1 - t) * t * 0.24 + t * t * 0.42,
      zs * ((1 - t) ** 2 * 0.09 + 2 * (1 - t) * t * 0.13 + t * t * 0.16));
    for (let k = 0; k < 3; k++) tube(C.horn, q(k / 3), q((k + 1) / 3), 0.03, 0.03); }
  // legs: the shared reach in the body frame (x, y), each on its side (z), splaying out as it lies down
  const leg = (i, z) => {
    const hind = i < 2, L = DRAGON_LEG[hind ? 'hind' : 'fore'], hx = hind ? -0.45 : 0.36, hy = 0.62, st = dragonStride(a.phase, i), lie = (hind ? P.lieH : P.lieF) ?? P.lie;
    const hw = bm(hx, hy), tw = [hw[0] + st.x * DRAGON_STRIDE * P.g, DRAGON_FOOT + (DRAGON_LIFT * 1.8 * st.up + st.heel) * P.g];
    const bx = tw[0] - P.bodyX, by = tw[1] - P.bodyY; let tx = bx * cp + by * spc - hx, ty = -bx * spc + by * cp - hy;
    if (!hind && P.reach > 0.2) { const pw = P.ck * 5.5 + (z > 0 ? 0 : Math.PI), px = 0.2 + 0.14 * sin(pw), py = -0.3 + 0.1 * cos(pw), w = Math.min(1, (P.reach - 0.2) * 2);
      tx += (px - tx) * w; ty += (Math.max(ty, py) - ty) * w; }
    const T = DRAGON_TUCK[hind ? 'hind' : 'fore'], [h, k, fa0, fl] = dragonLegPose(L, T, tx, ty, lie);
    const kx = hx + sin(h) * L.th, ky = hy - cos(h) * L.th, qx = kx + sin(h + k) * L.sh, qy = ky - cos(h + k) * L.sh, ax = qx + sin(fa0) * fl, ay = qy - cos(fa0) * fl; // knee, hock (the ankle itself on a fore leg), ankle
    const out = T.out * lie * Math.sign(z) * 0.5, zk = z + out * 0.6, za = z + out;
    // One skin from inside the flank down to the ankle (the 3D leg's girths): a broad flat muscle at its top, the thigh
    // to the knee, the shin, and — a hind leg's — the long foot from the hock. Each bone's rings are set square to it.
    { const H = bm(hx, hy, z), Kn = bm(kx, ky, zk), Q = bm(qx, qy, za), An = bm(ax, ay, za), g = hind ? 1 : 0.8, st = [];
      const bone = (p0, p1, list) => { const t = [0, 1, 2].map(c => p1[c] - p0[c]), tl = Math.hypot(...t) || 1; t.forEach((v, c) => t[c] = v / tl);
        const z0 = [-t[0] * t[2], -t[1] * t[2], 1 - t[2] * t[2]], zl = Math.hypot(...z0) || 1; z0.forEach((v, c) => z0[c] = v / zl);
        const n = [z0[1] * t[2] - z0[2] * t[1], z0[2] * t[0] - z0[0] * t[2], z0[0] * t[1] - z0[1] * t[0]];
        for (const [d, ry, rz] of list) st.push({ c: [0, 1, 2].map(c => p0[c] + t[c] * d), n, z: z0, ry, rz, arc: 0 }); };
      bone(H, Kn, [[-0.17, 0.004, 0.004], [-0.15, 0.16 * g, 0.07 * g], [-0.05, 0.2 * g, 0.125 * g], [0.05, 0.2 * g, 0.15 * g], [0.14, 0.175 * g, 0.145 * g], [L.th * 0.62, 0.133 * g + 0.012, 0.118 * g + 0.012], [L.th - 0.05, hind ? 0.112 : 0.097, hind ? 0.108 : 0.094]]);
      bone(Kn, Q, [[0.05, hind ? 0.108 : 0.094, hind ? 0.105 : 0.092], [L.sh * 0.5, hind ? 0.095 : 0.085, hind ? 0.09 : 0.082], [L.sh - 0.04, fl ? 0.085 : 0.066, fl ? 0.082 : 0.066]]);
      if (fl) bone(Q, An, [[0.04, 0.082, 0.08], [fl * 0.5, 0.072, 0.07], [fl - 0.03, 0.066, 0.066]]);
      st.push({ ...st[st.length - 1], c: An, ry: 0.004, rz: 0.004 });
      outline(skin(st, 10, -0.045)); }
    const col = C.body;
    const A = bm(ax, ay, za), fa = -P.pitch + st.roll * P.g * (1 - lie);
    const ft = (x, y) => [A[0] + x * cos(fa) - y * sin(fa), A[1] + x * sin(fa) + y * cos(fa), za];      // the foot, flat on the ground
    const toe = (hind ? 0.5 : 0.35) * lie * Math.sign(z);                                             // lying, the toes turn out a little to its side (as 3D)
    const fF = (x, y, z2) => { const q = ft(x * Math.cos(toe), y); return [q[0], q[1], za + z2 + x * Math.sin(toe)]; }; // the foot's frame (turned with it)
    blobF(col, fF, 0.03, -DRAGON_FOOT * 0.5, 0, 0.11, DRAGON_FOOT * 0.5, 0.095);                     // the palm
    // three toes hinged at its front (flat on the ground as the heel lifts, curled in the air: the stride's toe), a claw on each — as 3D
    const tf = st.toe * P.g * (1 - lie), tp = (x, y, z2) => fF(DRAGON_TOE_BASE + x * cos(tf) - y * sin(tf), -0.062 + x * sin(tf) + y * cos(tf), z2);
    for (const cz of [-1, 0, 1]) { const len = cz ? 0.1 : 0.12, zz = cz * 0.06;
      tube(col, tp(-0.01, 0, zz), tp(len, 0, zz * 1.7), 0.04, 0.03, 0.01); claw(C.horn, tp(len - 0.01, 0, zz * 1.7), tp(len + 0.1, -0.03, zz * 2), 0.028, 0.02); }
  };
  leg(0, -0.29); leg(1, 0.29); leg(2, -0.27); leg(3, 0.27);
  // wings: the shared joints; the plane stood up by its angle, out from its side as it spreads
  const carry = dragonWingCarry(P), wingAng = P.wingAng ?? carry.ang, wp = P.wingAng === undefined ? carry.pitch : 0;
  for (const sd of [-1, 1]) {
    const J = dragonWingJoints(P.wingAng === undefined ? carry.fd : 1 - P.open, P.sl, sd), up = sin(wingAng), outw = cos(wingAng), cw = cos(wp), sw = sin(wp);
    // (the wing's plane: pitched about its span, then raised about the body's long axis — as the 3D wing's pivot)
    const at = q => bm(0.1 + q[0] * cw, 1.04 + q[0] * sw * outw + q[1] * up, sd * (0.25 + q[1] * outw - q[0] * sw * up));
    const Q = { S: at(J.S), E: at(J.E), W: at(J.W), B: at(J.B), F: J.F.map(at), M: J.M.map(at), R: J.R.map(at) }, nF = Q.F.length;
    const fo = Math.max(0, Math.min(1, (P.open - 0.15) / 0.35));                                       // folded: one clean fold; the hand opens out of it
    poly(C.membrane, [Q.S, Q.E, Q.W, fo > 0 ? Q.F[nF - 1] : Q.W, ...Q.R, Q.B], 0.05 * sd);
    if (fo > 0) poly(C.membrane, [Q.W, ...Q.F.flatMap((p, k) => k < nF - 1 ? [p, Q.M[k]] : [p])], 0.05 * sd);
    tube(C.bone, Q.S, Q.E, 0.036, 0.03, 0.06 * sd); tube(C.bone, Q.E, Q.W, 0.03, 0.022, 0.06 * sd);
    for (const p of Q.F) tube(C.bone, Q.W, p, 0.02, 0.008, 0.06 * sd);                               // dark bones rim the wing (as 3D): its edge reads even folded
  }
  const bodyN = parts.length;
  // The fire: a stream of puffs blown from the jaws along the head's line — the dragon's own (a.puffs), each in the
  // world: it flies on and slows, swells, cools from white-hot through orange and red to smoke. So the jet bends as the
  // head swings and hangs a moment after the blast. Each puff is a part like the rest, sorted by its own depth: one
  // blown away from the viewer is painted before the dragon, and hidden by it. Never outlined.
  // (puffs left from before it went out of view — it isn't drawn off screen, so they never burnt out — are dropped)
  if (!window._maskDraw) { const nowMs = performance.now(); if (a.puffSeen !== undefined && nowMs - a.puffSeen > 400 && a.puffs) a.puffs.length = 0; a.puffSeen = nowMs; }
  // A flame-thrower's jet: each puff flies STRAIGHT and fast, small and white-hot, for its reach (aloft, to where the
  // sim burns — dragonFireAim, js/wildlife.js: the ground ahead, or a building's walls; on the ground, the breath's
  // length) — a stream — and only then, where it lands, breaks into rolling fire.
  if (!window._maskDraw) { const puffs = a.puffs || (a.puffs = []), n = (a.dt || 0) * 30; a.dt = 0;   // (30: its numbers are per authored tick)
    for (const p of puffs) { p.x += p.vx * n; p.y += p.vy * n; p.h += p.vh * n; p.life -= n;
      if (!p.land) { p.go -= p.sp * n;
        if (p.go <= 0 || p.h <= 0) { p.land = Math.max(1, p.life); const an = cosmeticRandom() * TAU, k = p.sp * 0.12;   // it lands: breaks up and rolls out
          p.vx = p.vx * 0.12 + Math.cos(an) * k; p.vy = p.vy * 0.12 + Math.sin(an) * k; p.vh = Math.abs(p.vh) * 0.15 + 0.012; } }
      else { const dr = Math.pow(0.86, n); p.vx *= dr; p.vy *= dr; p.vh = p.vh * dr + 0.003 * n; }
      if (p.h < 0) p.h = 0; }
    a.puffs = puffs.filter(p => p.life > 0);
    if (P.flame > 0) { const m0 = jwp(0.45, 0.02), m1 = jwp(1.45, 0.02), dm = [m1[0] - m0[0], m1[1] - m0[1], m1[2] - m0[2]], toW = (x, z) => [x * fx + z * sx, x * fy + z * sy];
      const [ox, oy] = toW(m0[0], m0[2]), [vx, vy] = toW(dm[0], dm[2]), fy2 = P.fly || 0;
      let dxw = vx, dyw = vy, dhw = dm[1] - 0.12, far = 2.6;
      if (fy2 > 0) { const A = typeof dragonFireAim === 'function' ? dragonFireAim(e) : { s: 3.4, h: 0 }, fa = e.faceAng || 0, gx = (A.dx != null ? A.dx : Math.cos(fa)) * A.s - ox, gy = (A.dy != null ? A.dy : Math.sin(fa)) * A.s - oy, gh = A.h - m0[1], gl = Math.hypot(gx, gy, gh) || 1;
        dxw += (gx / gl - dxw) * fy2; dyw += (gy / gl - dyw) * fy2; dhw += (gh / gl - dhw) * fy2; far += (gl - far) * fy2; }
      { const l = Math.hypot(dxw, dyw, dhw) || 1; dxw /= l; dyw /= l; dhw /= l; }
      for (a.fire = (a.fire || 0) + n * 150 / 30 * P.flame * (1 + 0.4 * fy2); a.fire >= 1; a.fire--) { const sp = far / (4.2 + cosmeticRandom() * 1.6), j = () => (cosmeticRandom() - 0.5) * sp * 0.07, life = 15 + cosmeticRandom() * 7, lead = cosmeticRandom() * sp * n;
        a.puffs.push({ x: e.x + ox + dxw * lead, y: e.y + oy + dyw * lead, h: m0[1] + dhw * lead, vx: dxw * sp + j(), vy: dyw * sp + j(), vh: dhw * sp + j(), sp, far, go: far * (0.9 + cosmeticRandom() * 0.2) - lead, land: 0,
          life, max: life, size: (3 + cosmeticRandom() * 2) * (1 + 0.5 * fy2) }); } }
    const sm2 = x => x * x * (3 - 2 * x);
    for (const p of a.puffs) { const dx = p.x - e.x, dy = p.y - e.y, cx = (dx - dy) * Cc, cy = (dx + dy) * Cc / 2 - p.h * K, tl = p.land ? Math.min(1, 1 - p.life / p.land) : 0;
      // (the stream widens a little, and yellows, along its length)
      const run = p.land ? 1 : Math.max(0, Math.min(1, 1 - p.go / p.far));
      const r = p.size * (p.land ? 1.05 + 2.3 * sm2(Math.min(1, tl * 1.5)) : 0.6 + 0.45 * run) / UNIT_SCALE, al = Math.min(1, (1 - tl) * 3) * 0.9;
      const col = !p.land ? (run < 0.45 ? '#fff3a8' : '#ffdc6a') : tl < 0.18 ? '#ffd45a' : tl < 0.42 ? '#ffa02a' : tl < 0.66 ? '#f0641c' : tl < 0.86 ? '#b02a14' : '#4a3530';
      parts.push({ d: dx + dy, draw: () => { X.save(); X.fillStyle = col; X.globalAlpha *= al * 0.25; X.beginPath(); X.arc(cx, cy, r * 1.7, 0, TAU); X.fill(); X.globalAlpha *= 4; X.beginPath(); X.arc(cx, cy, r, 0, TAU); X.fill(); X.restore(); } }); } }
  artDragon2D({ e, a, P, bm, nk, hdp, jwp, hd0, tailF, tailEnd, jaw2, puffs: parts.slice(bodyN).map(p => ({ d: p.d, draw: p.draw })) }); X.restore(); return;
}

// Sheep body — the last self-contained archetype block; see drawBearBody.
// A grazing sheep's tiny grass puffs (not in the outline mask pass — a SELECTED grazing sheep would double-spawn them).
// Counter-advance guard (the workSwingCycles pattern): a bare tick%N renders the same tick 2-3 rAF frames in a row.
function sheepGrazePuffs(e){
  if (!e.eatingGrass) return;
  let gcyc = Math.floor(tick / T30(24));
  if (!window._maskDraw && grazeCycles.get(e.id) !== gcyc) { grazeCycles.set(e.id, gcyc); spawnParticles(e.x + (e.facing * 0.25), e.y + 0.1, '#4e8c2d', 1, 0.008, 0.9); }
}

// Where a unit's feet are drawn, screen art px (and its world spot): its tile, its group spread, a villager stepped
// into its work spot (villagerWorkSpot's drawn spot)
function unitFootScreen(e){
  const scr = mapToScreen(e.x, e.y), { ox, oy } = getUnitGroupOffset(e.id), S = e.utype === 'villager' && vil2DState.get(e.id);
  const wdx = S && S.wx != null ? S.wx - e.x : 0, wdy = S && S.wy != null ? S.wy - e.y : 0;
  return { x: Math.round(scr.sx) + ox + (wdx - wdy) * HALF_TW, y: Math.round(scr.sy + HALF_TH) + oy + (wdx + wdy) * HALF_TH, wx: e.x + wdx, wy: e.y + wdy };
}
function drawUnit(e){
  if(e.garrisonedIn)return; // hidden inside a building
  const faceOnView = e.dir === 1 || e.dir === 5; // S/N — forward is the view axis
  // the per-dir rig bases, fixed for the whole draw: F = the facing's
  // screen projection, R = the lateral (unit-right) axis
  const F = RIG[e.dir], R = RIG[(e.dir + 2) & 7];
  let scr=mapToScreen(e.x,e.y);
  let sx=Math.round(scr.sx), sy=Math.round(scr.sy+HALF_TH-dockDeckH(e.x,e.y)*TREE_HPX);   // (on a Dock's deck: up on its planks, as unitAnchorLogical)
  const ah = isFootUnit(e.utype) ? ashoreHop(e, animTick) : null;   // (just put ashore: on its hop from the boat)
  if (ah) { const q = mapToScreen(ah.x, ah.y); sx = Math.round(q.sx); sy = Math.round(q.sy + HALF_TH - ah.lift * TREE_HPX); }
  if(isOffscreen(sx,sy,e.utype==='seadragon'?14*TW:50))return;   // (the sea dragon's body trails far behind its head)
  // Group spread: offset based on unit ID so stacked units are visible
  let { ox, oy } = getUnitGroupOffset(e.id);
  sx += ox; sy += oy;

  // Shadow — not part of the body silhouette: the outline mask pass must
  // skip it or the selection ring traces the shadow blob too.
  if(!window._maskDraw){
    // Every unit — ram included — uses the shared drawUnitShadow, which
    // projects a per-type ground oval through the real iso transform and
    // rotates it to the unit's facing. So a horse (or ram) in profile
    // casts a long flat shadow, head-on a shorter rounder one, and the
    // diagonal facings (SE/SW/NW/NE) a properly TILTED one. (The villager rig's corpse lies down: no standing shadow
    // once it goes over.)
    // (the sea dragon lays its own, under what stands out of the sea: drawSeaDragonBody)
    if (!(e.__deathAge > DIE.buckle) && !ah && e.utype !== 'seadragon' && !(e.utype === 'dragon')) { const f = unitFootScreen(e); drawUnitShadow(e, f.x, f.y); }
  }

  // Smart Face Direction: defaults to right, automatically flips based on movement or target location
  if(e.facing===undefined) e.facing = 1;
  let tx = -1, ty = -1;
  // Facing priority: the PATH wins while the unit is actually walking —
  // facing the target first made a unit on a detour route (pathing around a
  // wall/forest toward a target on the far side) moonwalk: body toward the
  // target, feet going the other way (repro: aoe2-game-test01.json, knight
  // walking E around an obstacle while facing its ram target to the W).
  // AoE2 units face their travel direction in transit and square up to the
  // target only when the walk ends (in range / at the work site).
  if(e.path && e.path.length > 0){
    // the current leg's own line (its start to its end): steady the whole leg, never a turn further on
    const fx = e.fromX ?? e.x, fy = e.fromY ?? e.y, lx = e.path[0].x - fx, ly = e.path[0].y - fy;
    if (lx || ly) { tx = e.x + lx; ty = e.y + ly; } else { tx = e.path[0].x; ty = e.path[0].y; }
  } else if(e.target){
    let t = entitiesById.get(e.target);
    if(t) { tx = t.x; ty = t.y; }
  } else if(e.buildTarget){
    let t = entitiesById.get(e.buildTarget);
    if(t) { tx = t.x; ty = t.y; }
  } else if(e.gatherX !== undefined && e.gatherY !== undefined && e.task && e.task !== 'return'){
    tx = e.gatherX + 0.5;
    ty = e.gatherY + 0.5;
  }
  if(e.facingNorth===undefined) e.facingNorth = false;
  let dx = 0, dy = 0;
  if(e.faceAng!==undefined){ tx = e.x + Math.cos(e.faceAng); ty = e.y + Math.sin(e.faceAng); } // the dragon faces its own slow heading (its fire goes that way)
  if(tx !== -1 && ty !== -1){
    dx = tx - e.x;
    dy = ty - e.y;
  } else if(e.lastX!==undefined && e.lastY!==undefined){
    let diffX = e.x - e.lastX;
    let diffY = e.y - e.lastY;
    if (Math.abs(diffX) > 0.005 || Math.abs(diffY) > 0.005) {
      dx = diffX;
      dy = diffY;
    }
  }
  if(dx !== 0 || dy !== 0){
    let dir = spriteDir(dx, dy);
    // Turn hysteresis (AoE2 units have turn inertia — they never strobe):
    // the raw Math.round above flickers between two adjacent sectors every
    // frame when the movement/target angle sits near a 45° boundary (bear
    // standing beside its victim, units micro-shoved by separation), and a
    // flicker across a facing boundary mirror-flops the entire sprite. A
    // one-sector change must therefore persist ~6 frames before committing;
    // decisive turns (≥2 sectors) still snap immediately.
    if(window._maskDraw){
      // Outline mask pass re-invokes drawUnit — it must be READ-ONLY here,
      // or selected units advance the hysteresis twice per frame (turn
      // inertia halved to ~3 frames). Render with the committed facing.
      if(e.dir !== undefined) dir = e.dir;
    } else {
      if(e.dir !== undefined && dir !== e.dir){
        let diff = Math.min((dir - e.dir + 8) % 8, (e.dir - dir + 8) % 8);
        if(diff === 1){
          if(e.pendingDir === dir) e.pendingDirT = (e.pendingDirT || 0) + 1;
          else { e.pendingDir = dir; e.pendingDirT = 1; }
          if(e.pendingDirT < 6) dir = e.dir;
          else e.pendingDir = undefined;
        } else e.pendingDir = undefined;
      } else e.pendingDir = undefined;
      e.dir = dir;
    }

    setFacingFromDir(e, dir);
  }
  e.lastX = e.x;
  e.lastY = e.y;

  // (every body bobs with its own step: the rigs' gaits, the ram's rolling sway)
  X.save();
  X.translate(sx, sy);
  X.scale(e.facing * UNIT_SCALE, UNIT_SCALE);

  // --- DRAW FLIPPABLE STUFF ---
  if(e.utype==='sheep_carcass'){
    drawSheep2D(e);
  } else if(e.utype==='ram'){
    drawRamBody(e);
  } else if(e.utype==='tradecart'){
    drawTradeCartBody(e);
  } else if(isNavalUnit(e)){
    // (under the sea dragon's jet it rocks: boatRock, js/render-seadragon.js)
    const hl = boatRock(e); if (hl) { X.save(); X.rotate(hl); drawBoatBody(e); X.restore(); } else drawBoatBody(e);
  } else if(e.utype==='trebuchet'){
    drawTrebuchetBody(e);
  } else if(e.utype==='bear'){
    drawBearBody(e);
  } else if(e.utype==='dragon'){
    { const f = e.faceAng; e.faceAng = artFace(e); try { drawDragonBody(e); } finally { e.faceAng = f; } }
  } else if(e.utype==='seadragon'){
    drawSeaDragonBody(e);
  } else if(e.utype!=='sheep'){
    drawPerson2D(e);
  } else {
    drawSheep2D(e); sheepGrazePuffs(e);
  }

  X.restore(); // restore to absolute coordinates so text and UI aren't mirrored
  if (isNavalUnit(e) && !window._maskDraw) drawBoardHop(e);   // (one hopping aboard: over the gunwale)
  else if (!isNavalUnit(e) && !window._maskDraw) lastStood.set(e.id, { x: e.x, y: e.y });   // (where a boarder hops from)

  // Idle indicator — part of the unit's SHAPE, so it draws in the mask pass
  // too: the selection ring wraps it and the behind-building silhouette shows
  // it (spot an idle villager hidden behind a building). Keep showing while
  // walking, as long as no task/target is actually assigned (a bare move order
  // isn't "working"); a crewed fishing ship's too (its villager idle aboard; an empty boat: none). Absolute coords — not under UNIT_SCALE. A HUD cue, so
  // the 3D eye view (window._povDraw, js/pov3d.js) leaves it out.
  if(e.team===myTeam&&isWorkerUnit(e)&&!(isNavalUnit(e)&&!boatFishes(e))&&!e.task&&!e.target&&!layingTrap(e)&&e.__deathAge==null&&!window._povDraw&&!window.__cleanFrame){
    X.fillStyle='#ffd700';X.strokeStyle='#000';X.lineWidth=2;
    X.font='bold 16px sans-serif';X.textAlign='center';
    const qy=sy-(isNavalUnit(e)?(boatLook(e).oars?33:BOAT_MAST[1]*BOAT_K+9):24)*UNIT_SCALE;   // (clear of his hat; a boat: over its fisherman, or clear of its masthead — riding the swell — once it has one)
    X.strokeText('?',sx,qy);
    X.fillText('?',sx,qy);
  }

  // Remaining floating overlays (the HP bar) are NOT part of the body
  // silhouette — skip them in the mask pass, or a wounded selected unit gets a
  // detached gold ring hovering around its HP bar rectangle.
  if(window._maskDraw) return;

  // HP bar floats clear above the head (higher for the scout — horse and
  // rider stand taller) so it never covers the unit's face.
  if(e.hp<e.maxHp){
    let bx = e.utype==='dragon' ? sx + 40*UNIT_SCALE*(e.facing||1) : sx;   // (the dragon's over its head, which leads)
    let hpTop = e.utype==='dragon' ? sy-80*UNIT_SCALE : e.utype==='seadragon' ? sy-52*UNIT_SCALE : (isMountedUnit(e.utype)||e.utype==='tradecart') ? sy-40*UNIT_SCALE : sy-30*UNIT_SCALE; // (the dragon's: over its raised head)
    X.fillStyle='#000000';X.fillRect(bx-9,hpTop,18,5);
    X.fillStyle='#300';X.fillRect(bx-8,hpTop+1,16,3);
    X.fillStyle=e.hp/e.maxHp>0.5?'#0c0':'#c00';X.fillRect(bx-8,hpTop+1,16*e.hp/e.maxHp,3);
  }
  // A loaded ram flies a small team flag + rider count (own team only) so you
  // can see at a glance it's manned — the unit-side echo of the building
  // garrison-count flag (render-buildings.js).
  if(e.utype==='ram' && e.team===myTeam && e.garrison && e.garrison.length>0){
    // Plant the pole base at the ram body's center so the flag reads as
    // stuck IN the ram (not floating above it), cloth flying clear of the roof.
    let bh=14, poleLen=28;
    drawWavingFlag(sx, sy, bh, teamColor(e.team), teamColorDark(e.team), poleLen);
    let label=String(e.garrison.length);
    let fy=sy-bh-2-poleLen; // pole top (matches drawWavingFlag's `top`)
    X.font='bold 12px sans-serif';X.textAlign='left';
    let tw=X.measureText(label).width+9;
    X.fillStyle='rgba(0,0,0,0.6)';X.fillRect(sx+3,fy-2,tw,15);
    X.fillStyle='#ffd700';X.fillText(label,sx+7,fy+9);
    X.textAlign='left';
  }
  // Selection is drawn separately, in drawUnitOutlines() — a final
  // pass after every building this frame, so it stays visible even when a
  // building is painted over this unit later in the depth sort (see there
  // for why: this codebase has no z-buffer, just one Y-sorted paint pass).
}

