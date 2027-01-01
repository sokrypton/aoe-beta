// ---- Render interpolation (viewer-only) ----
// Units are drawn between their last two tick positions, by the share of the next tick already elapsed: drawn at the
// newest tick, a 4x frame advanced 1,1,2 ticks — every third frame each unit jumped double. gameLoop notes the
// positions before its last tick; a draw runs inside withDrawPositions, which restores the sim's own positions after.
const _drawPrev = new Map();   // unit id -> [x, y] one tick before the newest
function noteDrawPositions(){
  _drawPrev.clear();
  for (const e of entities) if (e.type === 'unit') _drawPrev.set(e.id, [e.x, e.y]);
}
function withDrawPositions(fn){
  const moved = [];
  const a = !_drawPrev.size || typeof accumulator === 'undefined' ? 1 : Math.max(0, Math.min(1, accumulator / timeStep));   // (pages without the game loop: labs, icons)
  if (a < 1) for (const e of entities) {
    if (e.type !== 'unit' || e.garrisonedIn) continue;
    const p = _drawPrev.get(e.id); if (!p) continue;
    const dx = e.x - p[0], dy = e.y - p[1];
    if ((!dx && !dy) || dx * dx + dy * dy > 4) continue;   // (still, or a real jump — spawn, unload, rollback: no tween)
    const h = _thrown.get(e.id); if (h && Math.abs(dx + h.dx) < 0.6 && Math.abs(dy + h.dy) < 0.6) continue;   // (this step was its throw: drawn below)
    moved.push(e, e.x, e.y); e.x = p[0] + dx * a; e.y = p[1] + dy * a;
  }
  // (a unit thrown: drawn on its way there — thrownOffset, js/core.js)
  if (_thrown.size) for (const e of entities) { const o = e.type === 'unit' && !e.garrisonedIn && thrownOffset(e); if (o) { moved.push(e, e.x, e.y); e.x += o[0]; e.y += o[1]; } }
  if (!moved.length) return fn();
  // (put back last to first: a unit moved twice gets its own place again)
  try { return fn(); }
  finally { for (let i = moved.length - 3; i >= 0; i -= 3) { moved[i].x = moved[i + 1]; moved[i].y = moved[i + 2]; } }
}

// Frame-scratch structures, reused every frame instead of reallocated:
// the drawable list, the visible-tree list, the outline candidates (collected AT the draw call sites, so
// "candidate = exactly what was drawn": fog and scouted rules inherited), per-tile tree records and the
// two per-gate draw proxies (see their use sites in render()).
const _frameLists = { trees: [], draw: [], units: [], occs: [] }, _stripLists = { trees: [], draw: [], units: [], occs: [] };   // (units, occs: what was drawn, for the behind-building outlines)
const _treePool = new Map();      // tile key (y*MAP+x) -> [trunk, crown] tree records
const _resPool = new Map();       // tile key -> sorted resource record (ore, bush)
const _gateProxyPool = new Map(); // gate entity id -> {back, front} proxies
const _marketProxyPool = new Map(); // market entity id -> per-part proxies (walkable plaza)
const _farmProxyPool = new Map();   // farm entity id -> flat ground-layer proxy (bed + crops)
const _tcProxyPool = new Map();     // TC entity id -> {back:keep, front:annex} depth proxies (see below)
let _poolMapSize = -1;

// ---- Building depth PROXIES: THE vocabulary ----
// Gates/markets/farms/TCs each split into several drawables so units can sort
// BETWEEN their parts (see the proxy pools above). A proxy carries `entity`
// (the real building) and, for the multi-part kinds, its own `part`. These
// three helpers are the only place the proxy type list is spelled — adding a
// proxy kind means touching PROXY_PARTS and nothing else. A `null` value means
// "the proxy names its own part"; `undefined` (absent) means "not a proxy".
const PROXY_PARTS = {
  gate_back: 'back', gate_door: 'door', gate_front: 'front',
  tc_back: 'back', tc_front: 'front',
  market_part: null, farm_part: null,
};
function isBuildingProxy(e){ return !!e && PROXY_PARTS[e.type] !== undefined; }
// A long body (a ram, a cart, a horse: walkBody) sorted by its middle alone came out over a house its whole length stands
// behind. Against each building close by, it is in front or behind by the side it is clearest of (the building's four
// sides, its own reach along each; its end poking in: by its middle's side), and its place in the order moves past those it
// was on the wrong side of. Two that disagree: the nearer has it.
function settleLongBodies(list){
  let blds = null;
  for (const u of list) {
    if (u.type !== 'unit' || !(WALK_BODY[u.utype] || isMountedUnit(u.utype)) || dragonAloft(u)) continue;
    blds = blds || list.filter(b => b.type === 'building');
    const [f, b, w] = walkBody(u), h = artTurn(u) * Math.PI / 4, c = Math.cos(h), s = Math.sin(h), rx = Math.abs(c) * (f + b) / 2 + Math.abs(s) * w, ry = Math.abs(s) * (f + b) / 2 + Math.abs(c) * w;
    const ux = u.x + c * (f - b) / 2, uy = u.y + s * (f - b) / 2; let over = -Infinity, under = Infinity, near = null, nd = Infinity;
    for (const o of blds) { const hw = (o.w || 1) / 2, hh = (o.h || 1) / 2, dx = ux - (o.x + hw - 0.5), dy = uy - (o.y + hh - 0.5), gx = Math.abs(dx) - rx - hw, gy = Math.abs(dy) - ry - hh;
      const gap = Math.max(gx, gy); if (gap > 1) continue;
      const ax = gap > -0.15 ? gx > gy : Math.abs(u.x - (o.x + hw - 0.5)) - hw > Math.abs(u.y - (o.y + hh - 0.5)) - hh, front = (ax ? dx : dy) > 0;
      if (front) over = Math.max(over, o.sortVal); else under = Math.min(under, o.sortVal);
      if (gap < nd) { nd = gap; near = { at: o.sortVal, front }; } }
    if (over >= under) { if (near.front) under = Infinity, over = near.at; else over = -Infinity, under = near.at; }
    if (u.sortVal <= over) u.sortVal = under === Infinity ? over + 0.01 : Math.min(over + 0.01, (over + under) / 2); else if (u.sortVal >= under) u.sortVal = over === -Infinity ? under - 0.01 : Math.max(under - 0.01, (over + under) / 2);
  }
}
// The real building behind a drawable — itself, when it isn't a proxy.
function proxyEntity(e){ return isBuildingProxy(e) ? e.entity : e; }
// Which part drawBuilding should paint for this drawable (null = the whole building).
function proxyPart(e){ return isBuildingProxy(e) ? (PROXY_PARTS[e.type] || e.part || null) : null; }

// ---- Flag/post visuals: ONE vocabulary shared by rally points, guard
// posts and the placement ghost (a rally IS the building's guard flag).
// Module scope, not per-frame closures — same reuse discipline as the
// scratch pools above. All inputs are globals (X, camX/camY, W/H, topH). ----
const _drawnFlagsScratch = new Set(); // per-frame flag-cluster dedup
function flagScreen(wx, wy){
  let p = mapToScreen(wx, wy);
  return { x: p.sx, y: p.sy };
}
// White, not gold: these are myTeam's own order flags and gold blended with
// the yellow team (same reason the selection ring went white).
const FLAG_COLOR = '#ffffff';
function drawFlagLine(x1, y1, x2, y2, alpha){
  X.strokeStyle = FLAG_COLOR;
  X.globalAlpha = alpha;
  X.lineWidth = 1.5;
  X.setLineDash([4, 4]);
  X.beginPath(); X.moveTo(x1, y1); X.lineTo(x2, y2); X.stroke();
  X.setLineDash([]);
  X.globalAlpha = 1;
}
function drawFlagMarker(x, y, tall){
  let h = tall ? 16 : 12, w = tall ? 10 : 8;
  X.globalAlpha = tall ? 0.9 : 1;
  X.fillStyle = FLAG_COLOR;
  X.fillRect(x - 1, y - h, 2, h); // pole
  X.beginPath();
  X.moveTo(x + 1, y - h);
  X.lineTo(x + w, y - h + (tall ? 4 : 3));
  X.lineTo(x + 1, y - h + (tall ? 8 : 6));
  X.closePath();
  X.fill();
  X.globalAlpha = 1;
}
// Dashed outline of a building's footprint diamond on the ground — the
// "post" marker for a unit guarding a BUILDING, so the whole structure
// reads as the assignment instead of a flag at one perimeter tile.
function drawBuildingFootprintOutline(b, alpha){
  let bd = BLDGS[b.btype];
  let w = b.w || bd.w, h = b.h || bd.h;
  let c = [flagScreen(b.x, b.y), flagScreen(b.x + w, b.y),
           flagScreen(b.x + w, b.y + h), flagScreen(b.x, b.y + h)];
  X.strokeStyle = FLAG_COLOR;
  X.globalAlpha = alpha;
  X.lineWidth = 1.5;
  X.setLineDash([4, 4]);
  X.beginPath();
  X.moveTo(c[0].x, c[0].y);
  for (let i = 1; i < 4; i++) X.lineTo(c[i].x, c[i].y);
  X.closePath();
  X.stroke();
  X.setLineDash([]);
  X.globalAlpha = 1;
}
// Scenario objective markers (js/triggers.js 'marker' effect): the area's
// dashed outline plus a tall gold flag, pulsing so a new player finds it.
const SCN_FLAG_COLOR = '#ffd34d', SCN_INK = '#2b1d12';
function scnDiamond(a){ return [flagScreen(a.x, a.y), flagScreen(a.x + a.w, a.y), flagScreen(a.x + a.w, a.y + a.h), flagScreen(a.x, a.y + a.h)]; }
function scnPath(c){ X.beginPath(); X.moveTo(c[0].x, c[0].y); for (let i = 1; i < c.length; i++) X.lineTo(c[i].x, c[i].y); X.closePath(); }
// The objective banner: a gold swallowtail flying from a tall pole, waving.
function drawScenarioFlag(x, y, t){
  const top = y - 44, L = 24, Hb = 15, N = 8;
  X.strokeStyle = SCN_INK; X.lineWidth = 3; X.beginPath(); X.moveTo(x, y); X.lineTo(x, top); X.stroke();
  const wave = u => Math.sin(t / 180 - u * 4) * 2.4 * u;
  const pts = []; for (let i = 0; i <= N; i++) { const u = i / N; pts.push([x + 1.5 + L * u, top + 2 + wave(u)]); }
  X.beginPath(); X.moveTo(pts[0][0], pts[0][1]);
  for (const q of pts) X.lineTo(q[0], q[1]);
  const tip = pts[N];
  X.lineTo(tip[0] - 6, tip[1] + Hb / 2);                                   // the swallowtail notch
  for (let i = N; i >= 0; i--) X.lineTo(pts[i][0], pts[i][1] + Hb);
  X.closePath();
  X.fillStyle = SCN_FLAG_COLOR; X.fill();
  X.lineWidth = 1.4; X.strokeStyle = SCN_INK; X.stroke();
  X.fillStyle = SCN_FLAG_COLOR; X.strokeStyle = SCN_INK; X.lineWidth = 1.2;
  X.beginPath(); X.arc(x, top - 2, 3, 0, Math.PI * 2); X.fill(); X.stroke();   // the finial
}
// A bobbing chevron: "this one" over a unit or building the guide points at.
function drawScenarioChevron(x, y, t){
  y += Math.sin(t / 160) * 4;
  X.fillStyle = SCN_FLAG_COLOR; X.strokeStyle = SCN_INK; X.lineWidth = 2; X.lineJoin = 'round';
  X.beginPath(); X.moveTo(x - 13, y - 15); X.lineTo(x + 13, y - 15); X.lineTo(x, y); X.closePath(); X.fill(); X.stroke();
}
// A flag off the screen: a gold arrow on the screen's edge points the way. Judged in real page pixels — the 2D map
// draws this pass inside its zoom transform, the 3D overlay on a canvas that starts below the top bar — against the
// HUD that actually covers the map (top bar, bottom bar, the corner buttons above it), then drawn back in this pass's space.
function drawScenarioEdgeArrow(p, t){
  const cr = X.canvas.getBoundingClientRect(), { ax, ay } = zoomAnchor();
  const toReal = (x, y) => ({ x: cr.left + ax + (x - ax) * ZOOM, y: cr.top + ay + (y - ay) * ZOOM });
  const rectTop = id => { const e = byId(id); if (!e) return Infinity; const r = e.getBoundingClientRect(); return r.height ? r.top : Infinity; };
  const tb = byId('topbar'), m = 34;
  const left = m, right = window.innerWidth - m, top = (tb ? tb.getBoundingClientRect().bottom : 0) + m;
  const mapBottom = Math.min(rectTop('bottom'), window.innerHeight), bottom = Math.min(mapBottom, rectTop('pop-wrap')) - m; // (the corner buttons only sit at the side: they bound where the arrow goes, not what's in view)
  const r = toReal(p.x, p.y - 25);                                             // (the banner, not the pole's foot: a flag whose cloth shows is on screen)
  if (r.x >= 0 && r.x <= window.innerWidth && r.y >= top - m && r.y <= mapBottom) return;
  const cx = (left + right) / 2, cy = (top + bottom) / 2, dx = r.x - cx, dy = r.y - cy;
  const k = Math.min(dx ? Math.abs((dx > 0 ? right - cx : cx - left) / dx) : Infinity, dy ? Math.abs((dy > 0 ? bottom - cy : cy - top) / dy) : Infinity);
  const ex = cx + dx * k, ey = cy + dy * k, ang = Math.atan2(dy, dx), s = 1 / ZOOM, b = 1 + 0.12 * Math.sin(t / 200);
  X.save();
  X.translate(ax + (ex - cr.left - ax) / ZOOM, ay + (ey - cr.top - ay) / ZOOM); X.rotate(ang); X.scale(s * b, s * b);
  X.fillStyle = SCN_FLAG_COLOR; X.strokeStyle = SCN_INK; X.lineWidth = 2; X.lineJoin = 'round';
  X.beginPath(); X.moveTo(16, 0); X.lineTo(-8, -13); X.lineTo(-3, 0); X.lineTo(-8, 13); X.closePath(); X.fill(); X.stroke();
  X.restore();
}
function drawScenarioMarkers(){
  if (typeof scenarioState === 'undefined' || !scenarioState) return;
  const t = performance.now(), pulse = 0.55 + 0.45 * Math.sin(t / 260);
  // The guide's "press this" (js/scenario-ui.js scnGlow): a bobbing chevron over the unit or building. No ring:
  // a ring at the feet reads as "already selected".
  if (typeof scnGlow !== 'undefined') for (const id of scnGlow) {
    const e = entitiesById.get(id);
    if (!e || e.hp <= 0 || e.garrisonedIn) continue;
    if (e.type === 'building') {
      const b = BLDGS[e.btype], w = e.w || b.w, h = e.h || b.h, p = flagScreen(e.x + w / 2, e.y + h / 2);
      drawScenarioChevron(p.x, p.y - 40 - 30 * Math.max(w, h), t + id * 97);   // (clear of the roof: art rises with the footprint)
    } else {
      const p = flagScreen(e.x + 0.5, e.y + 0.5);
      drawScenarioChevron(p.x, p.y - 60, t + id * 97);                         // (above the idle '?' over a villager's head)
    }
  }
  scenarioState.markers.forEach(m => {
    const a = scenarioArea(m);
    if (!a) return;
    const c = scnDiamond(a);
    X.strokeStyle = SCN_FLAG_COLOR; X.globalAlpha = 0.45 + 0.35 * pulse; X.lineWidth = 2; scnPath(c); X.stroke();
    X.globalAlpha = 1;
    const p = flagScreen(a.x + a.w / 2, a.y + a.h / 2);
    if (p.x < -9000) return;                                                   // (behind the 3D camera)
    drawScenarioFlag(p.x, p.y, t);
    drawScenarioEdgeArrow(p, t);
  });
}
// A dashed order line between two WORLD points (tile coords). The ends are projected here as a segment, not one by one:
// the 3D overlay replaces worldSegmentScreen with one that clips at the camera's near plane — a far end behind the
// camera projected alone came back as a sentinel corner, and the line pointed up-left whatever the real direction.
let worldSegmentScreen = (ax, ay, bx, by) => [flagScreen(ax, ay), flagScreen(bx, by)];
function drawWorldFlagLine(ax, ay, bx, by, alpha){
  const s = worldSegmentScreen(ax, ay, bx, by);
  if (s) drawFlagLine(s[0].x, s[0].y, s[1].x, s[1].y, alpha);
}
// Ground-plane center of a building's footprint, in world (tile) coords / screen space.
function buildingCenterWorld(b){
  let bd = BLDGS[b.btype];
  return { x: b.x + (b.w || bd.w) / 2, y: b.y + (b.h || bd.h) / 2 };
}
function buildingCenterScreen(b){
  const c = buildingCenterWorld(b);
  return flagScreen(c.x, c.y);
}

// Units shown in the shroud — an ally's there — belong to the layer UNDER the fog
// overlay, with the fogged tiles' ore and bushes (drawGround lays the overlay over them all): dimmed by the same
// veil as the ground they stand on. Not one aloft: that flies over everything, in the main pass.
function unitUnderFog(e){
  if (e.type !== 'unit' || e.garrisonedIn || window.fogDisabled || window.seeMapMode || dragonAloft(e)) return false;
  const row = fog[Math.round(e.y)]; return !!row && row[Math.round(e.x)] === 1 && sameSide(e.team, myTeam);
}
// hill: only those on hill tiles (true) / on level ground (false) — drawGround's two layers; null: all.
function drawFoggedUnits(minX, maxX, minY, maxY, hill = null){
  let list = null;
  for (const e of entities) if (e.x >= minX - 4 && e.x <= maxX + 4 && e.y >= minY - 4 && e.y <= maxY + 4 && unitUnderFog(e)
    && (hill === null || hillTile(Math.max(0, Math.min(MAP - 1, Math.round(e.x))), Math.max(0, Math.min(MAP - 1, Math.round(e.y)))) === hill)) (list || (list = [])).push(e);
  if (list) { list.sort((a, b) => (a.y + a.x) - (b.y + b.x) || a.id - b.id); for (const e of list) drawUnit(e); }
}
// How far off screen a tree still counts (px): its height, lying or standing, and the building rings' RING_PAD
const TREE_CULL = 200;
const treeStands = (x, y) => { if (x >= MAP || y >= MAP || !fog[y][x]) return false; const t = seenTile(x, y); return t.t === TERRAIN.FOREST && t.res > 60; };
let viewMoving = false, _drawnTick = -1, frameTicked = false;   // (the sim ran in this frame: less time left to draw it — what can wait does)
let _viewAt = { x: 0, y: 0, z: 0, t: -1e9 };   // (where the view is, and since when)
// Two views side by side ({l, w: its place across the screen, x, y: where it looks}), or null for the usual one (js/versus.js)
let viewPanes = null;
function drawPanes(){
  const h = window.innerHeight, k = viewPanes.map(p => [p.x, p.y, ZOOM].join()).join(); if (k !== _viewAt.k) _viewAt = { k, t: performance.now() };
  viewMoving = performance.now() - _viewAt.t < 150; frameTicked = tick !== _drawnTick; _drawnTick = tick; _shown = _scene = null;
  viewPanes.forEach((p, i) => {
    X.save(); X.beginPath(); X.rect(p.l, 0, p.w, h); X.clip(); X.translate(p.l, 0); if (i) swapRings();
    try { drawAs(X, p.w, h, p.x, p.y, () => { startFrame(); for (const _ of frameParts(ringsDue('units', frameTicked ? 2 : 1))); }); } finally { if (i) swapRings(); X.restore(); }
  });
}
function render(){
  if (viewPanes && map.length && !window.world3D) return drawPanes();
  const now = performance.now(); if (camDX() !== _viewAt.x || camDY() !== _viewAt.y || ZOOM !== _viewAt.z) _viewAt = { x: camDX(), y: camDY(), z: ZOOM, t: now };
  viewMoving = now - _viewAt.t < 150; frameTicked = tick !== _drawnTick; _drawnTick = tick;
  if (!(slidesScene() && slideScene(now))) {
    startFrame(); try { for (const _ of frameParts(ringsDue('units', frameTicked ? 2 : 1))); } finally { endFrame(); }
    if (_scene) _scene.front = _scene.run = null;
    _shown = map.length && !window.world3D ? { key: sceneKey(), map, x: camDX(), y: camDY(), slip: camSlip(), box: dragStart && dragEnd } : null;
    if (map.length) _drawMs += (performance.now() - now - _drawMs) * 0.1; }
  if (map.length && !window.world3D) drawSelection();
  if (map.length) drawMinimap();
}
function startFrame(){
  stillFrame++; stillBudget = 10; poseCoarse = ZOOM < 0.75 || viewMoving;   // (js/render-buildings.js, js/render-units.js; lifted at the end, as the budgets are)
  poseBuildBudget = pausedStill() ? Infinity : (poseCoarse ? 1 : POSE_BUDGET) - (ringsDue('units', frameTicked ? 2 : 1) ? 3 : 0) - (frameTicked ? 3 : 0); // (js/render-units.js: paused, all the time it wants)
}
function endFrame(){ poseBuildBudget = stillBudget = Infinity; poseCoarse = false; }
// ---- Scrolling where a frame takes too long to draw ----
// The screen shows a piece of a picture SCENE_PAD larger all round, which slides with the view. What the view is about
// to run past is added to it, a strip at a time (growScene): however fast the scroll, only new ground is drawn. A fresh
// picture of it all is made meanwhile, a slice a frame (sceneSlice), so what lives in it moves on a few times a second.
const SCENE_PAD = 200, SCENE_MORE = 1.25, SCENE_SLOW = isMobile ? 20 : 10, SCENE_FRAME = isMobile ? 26 : 12;   // (px; how much more work the larger picture is; ms: a frame's drawing past which it's worth it, and how far into a frame a slice may run — a phone's frames are twice as long)
const SCENE_BIT = 48;   // (px: a strip is no thinner than this, where there's room)
let _drawMs = 0, _scene = null, _shown = null, _sceneGrow = 0;   // (_drawMs: a whole frame's drawing, lately; _sceneGrow: how much taller than the screen the view being drawn is; _shown: the last whole frame, on the screen: from where)
function slidesScene(){
  return viewMoving && _drawMs > SCENE_SLOW * (_scene && _scene.front ? 0.8 : 1) && map.length > 0 && !window.world3D && !window.__editorMode && !window.cameraFollowId
    && !placing && !window.settingTrap && !window.settingGuard && !window.settingRally;   // (what follows the pointer is drawn with the scene)
}
const sceneKey = () => [ZOOM, W, H, topH, dpr, window.innerHeight].join();
// The view as one w × h with no bars over it, looking at cx, cy and drawn on `x`, for as long as `draw` runs
function drawAs(x, w, h, cx, cy, draw){
  const sv = [X, W, H, topH, camX, camY];
  X = x; W = w; H = h; topH = 0; camX = cx; camY = cy; _sceneGrow = h - window.innerHeight; cullSpare = 60;   // (what stands past the edge is drawn whole: another strip may join on there)
  try { return draw(); } finally { [X, W, H, topH, camX, camY] = sv; _sceneGrow = cullSpare = 0; endFrame(); }
}
// One slice of the fresh picture under way, for `ms` → finished
function sceneSlice(S, ms){
  const B = S.run, t0 = performance.now();
  return drawAs(B.x, S.w, S.h, B.cx, B.cy, () => {
    if (!B.parts) { startFrame(); B.parts = frameParts(ringsDue('units')); } else { poseBuildBudget = B.pose; stillBudget = B.still; poseCoarse = true; }
    let end; do end = B.parts.next().done; while (!end && performance.now() - t0 < ms);
    B.pose = poseBuildBudget; B.still = stillBudget; B.work += performance.now() - t0;
    if (end) _drawMs += (B.work / SCENE_MORE - _drawMs) * 0.1;   // (what a whole frame would take now: once that's quick enough, back to those)
    return end;
  });
}
// A strip of picture B (px in it), drawn as the whole of it would have been: at the very same place on the grid
function sceneStrip(S, B, l, t, r, b){
  const X0 = Math.floor(l * dpr) / dpr, Y0 = Math.floor(t * dpr) / dpr, X1 = Math.ceil(r * dpr) / dpr, Y1 = Math.ceil(b * dpr) / dpr, wheat = _wheat;   // (to whole pixels of the screen: a half one leaves a seam)
  l = Math.floor(X0); t = Math.floor(Y0); let w = Math.ceil(X1) - l, h = Math.ceil(Y1) - t; w += (S.w - w) & 1; h += (S.h - h) & 1;
  const at = (len, l, n) => { const mid = Math.round(len / 2), m = Math.round(n / 2), k = Math.round((l + m - mid) / ZOOM); return { cam: k + (n / 2 - m) - (len / 2 - mid), slip: mid - l - m + k * ZOOM }; }, u = at(S.w, l, w), v = at(S.h, t, h);
  B.x.save(); B.x.beginPath(); B.x.rect(X0, Y0, X1 - X0, Y1 - Y0); B.x.clip(); B.x.translate(l + u.slip, t + v.slip);
  drawAs(B.x, w, h, B.cx + u.cam, B.cy + v.cam, () => { poseCoarse = true; poseBuildBudget = 0; stillBudget = 10; for (const _ of frameParts(null)); });
  B.x.restore(); _wheat = wheat;
}
// Make the picture cover `need` (px on it: [left, top, right, bottom]) → whether anything had to be drawn
function growScene(S, B, need){
  const has = B.has, P = [S.w, S.h], past = i => need[i] < has[i] || need[i + 2] > has[i + 2]; if (!past(0) && !past(1)) return false;
  // (kept no larger across the strip than it has to be, or a sideways scroll would draw the spare ground above and below too)
  for (const i of [0, 1]) if (past(1 - i)) { has[i] = Math.max(has[i], need[i] - 8); has[i + 2] = Math.min(has[i + 2], need[i + 2] + 8); }
  for (const i of [0, 1]) for (const lo of [true, false]) {
    const e = lo ? i : i + 2, from = has[e], to = lo ? Math.min(from, need[e]) : Math.max(from, need[e]); if (to === from) continue;
    const far = lo ? Math.max(0, Math.min(to, from - SCENE_BIT)) : Math.min(P[i], Math.max(to, from + SCENE_BIT)), q = has.slice(); q[i] = lo ? far : from; q[i + 2] = lo ? from : far;
    sceneStrip(S, B, ...q); has[e] = far; }
  return true;
}
// → false: nothing to slide yet, or the view leapt: a whole frame is to be drawn
function slideScene(now){
  const vh = window.innerHeight, key = sceneKey(), px = v => Math.round(v * dpr) / dpr;
  let S = _scene;
  if (!S) { const mk = () => { const c = document.createElement('canvas'); return { c, x: c.getContext('2d', { alpha: false }) }; }; S = _scene = { a: mk(), b: mk(), took: 80, rate: 0.4, v: [0, 0] }; }
  if (S.key !== key || S.map !== map) { S.key = key; S.map = map; S.front = S.run = null; S.w = W + 2 * SCENE_PAD; S.h = vh + 2 * SCENE_PAD; S.top = px(S.h / 2 - H / 2 - topH); }
  const cw = Math.round(S.w * dpr), ch = Math.round(S.h * dpr), pw = cw / dpr, ph = ch / dpr, blank = B => { if (B.c.width !== cw || B.c.height !== ch) { B.c.width = cw; B.c.height = ch; } else B.x.reset(); B.x.setTransform(dpr, 0, 0, dpr, 0, 0); };
  // where the screen lies on picture B: its left, top (the picture's middle is what the camera looks at, the screen's lies between the bars)
  const on = B => [px(SCENE_PAD) - px((B.cx - camX) * ZOOM), S.top - px((B.cy - camY) * ZOOM)];
  // (the view's speed, px a ms, evened out over a few frames: timed by the frames' own clock, js/init.js; a leap is no speed)
  const dt = lastTime - S.at; S.v = [camX - S.x, camY - S.y].map((d, i) => dt > 0 && dt < 250 && Math.abs(d) * ZOOM < W / 2 ? (S.v[i] * d > 0 ? 0.3 : 0.6) * (d / dt - S.v[i]) + S.v[i] : 0); S.at = lastTime; S.x = camX; S.y = camY;
  if (!S.front) {   // (the first: what the screen shows now)
    const L = _shown; if (!L || L.box || L.key !== key || L.map !== map) return false;
    const B = S.a; blank(B); B.cx = L.x; B.cy = L.y; const x = px(SCENE_PAD) + L.slip.x, y = S.top + L.slip.y;
    B.x.drawImage(C, x, y, W, vh); B.has = [Math.ceil(x), Math.ceil(y + topH), Math.floor(x + W), Math.floor(y + topH + H)]; S.front = B; }   // (between the bars: under them a whole frame leaves people out)
  let G = S.front, [x, y] = on(G);
  if (x + W <= G.has[0] || x >= G.has[2] || y + vh <= G.has[1] || y >= G.has[3]) return false;
  if (x < 0 || y < 0 || x + W > S.w || y + vh > S.h) {   // off the canvas: the picture moves over on it, to leave the most room ahead
    const to = i => { const d = S.v[i] * 200, m = SCENE_PAD * 0.8 / ZOOM; return Math.round([camX, camY][i] + Math.max(-m, Math.min(m, d))); }, cx = to(0), cy = to(1);
    const mx = px((G.cx - cx) * ZOOM), my = px((G.cy - cy) * ZOOM); G.x.save(); G.x.globalCompositeOperation = 'copy'; G.x.drawImage(G.c, mx, my, pw, ph); G.x.restore();
    G.cx = cx; G.cy = cy; G.has = [Math.max(0, Math.ceil(G.has[0] + mx)), Math.max(0, Math.ceil(G.has[1] + my)), Math.min(S.w, Math.floor(G.has[2] + mx)), Math.min(S.h, Math.floor(G.has[3] + my))]; [x, y] = on(G); }
  growScene(S, G, [x, y, x + W, y + vh]);
  const left = SCENE_FRAME - (performance.now() - lastTime);   // (lastTime: when the frame began, js/init.js)
  if (!S.run && left > 0) { const B = S.run = G === S.a ? S.b : S.a, to = i => Math.round([camX, camY][i] + S.v[i] * S.took); blank(B); B.cx = to(0); B.cy = to(1); B.work = 0; B.parts = null; B.end = false; B.gap = Infinity; }   // (for where the view is by the time it's made: its work, at the rate frames get through it)
  const B = S.run;
  if (B && !B.end && left > 0) { const w = B.work; if (sceneSlice(S, Math.max(2, left))) { B.end = true; B.has = [0, 0, S.w, S.h]; S.took += (B.work / S.rate - S.took) * 0.4; } if (dt > 0 && dt < 250) S.rate += (Math.min(1, (B.work - w) / dt) - S.rate) * 0.1; }
  if (B && B.end) { const [bx, by] = on(B), gap = Math.max(0, -bx, -by, bx + W - S.w, by + vh - S.h);   // (done early, it waits for the view to come to it; passed by, it's dropped)
    if (!gap) { S.front = B; S.run = null; } else if (gap >= B.gap) S.run = null; B.gap = gap; }
  G = S.front; [x, y] = on(G); X.drawImage(G.c, -x, -y, pw, ph);   // (pixel for pixel: S.w × dpr need not be whole)
  return true;
}
// A frame of the world, in parts (each `yield`: it may be left there and taken up in the next frame)
// rings: the units' outlines are due; null: a strip of a scene (js/render.js sceneStrip) — a view inside another's frame, with lists of its own
function* frameParts(rings = true){
  const Q = rings === null ? _stripLists : _frameLists;
  // Tree-pool keys encode MAP — a different map size would silently alias
  // old records onto wrong tiles, so reset the pools on any size change.
  if (MAP !== _poolMapSize) { _treePool.clear(); _resPool.clear(); _gateProxyPool.clear(); _marketProxyPool.clear(); _farmProxyPool.clear(); _tcProxyPool.clear(); _poolMapSize = MAP; }
  // Black background so unexplored fog (drawGround() leaves it clear when
  // fog===0) and the area beyond the map edge both read as true black,
  // matching AoE2 rather than showing a dark-green "explored" tint.
  X.fillStyle='#000000';X.fillRect(0,0,W,window.innerHeight+_sceneGrow);
  window._ghostTiles = ghostOverlay();   // (render-fx.js: the standing walls are drawn as they will be with the piece being placed)

  // A guest arriving via a multiplayer join link skips the normal local
  // init()/genMap() entirely (it's about to receive the host's world over
  // the network instead — see enterGuestJoinMode in init.js), so `map` is
  // briefly empty while the connection is still being established. Every
  // tile-drawing loop below indexes map[y][x] assuming a fully populated
  // MAP x MAP grid, so bail out before that rather than crash.
  if (map.length === 0) return;
  // Decayed corpses go (here: the 3D view returns below too)
  if (corpses.length && corpseAge(corpses[0]) >= CORPSE_LIFE) corpses = corpses.filter(c => corpseAge(c) < CORPSE_LIFE);
  // The 3D view is the world view (js/pov3d.js): the 2D map isn't drawn under it; the minimap still is.
  if (window.world3D) return;

  ensureElevation();   // the hills (js/core.js): generated for this match, terraced under its buildings
  // Viewport culling: calculate visible map tile range
  let p1 = screenToMap(0, 0);
  let p2 = screenToMap(W, 0);
  let p3 = screenToMap(0, window.innerHeight + _sceneGrow);
  let p4 = screenToMap(W, window.innerHeight + _sceneGrow);
  
  let minX = Math.max(0, Math.floor(Math.min(p1.x, p2.x, p3.x, p4.x)) - 2);
  let maxX = Math.min(MAP - 1, Math.ceil(Math.max(p1.x, p2.x, p3.x, p4.x)) + 2);
  let minY = Math.max(0, Math.floor(Math.min(p1.y, p2.y, p3.y, p4.y)) - 2);
  let maxY = Math.min(MAP - 1, Math.ceil(Math.max(p1.y, p2.y, p3.y, p4.y)) + 2);
  // (ground below the screen's foot is lifted up into view by a hill)
  if (elevAny) { const up = Math.ceil(ELEV_LAIR[2] * ELEV_PX / HALF_TH) + 1; maxX = Math.min(MAP - 1, maxX + up); maxY = Math.min(MAP - 1, maxY + up); }
  
  X.save();
  { const sk = viewShakeOffset(); if (sk) X.translate(sk[0], sk[1]); }   // (a stone landing: render-fx shakeView)
  // Zoom scale about THE shared anchor (zoomAnchor, js/iso.js — same one
  // screenToMap inverts and setZoomAroundPoint solves against)
  {const {ax, ay} = zoomAnchor(), sl = camSlip();
  X.translate(ax - sl.x, ay - sl.y);
  X.scale(ZOOM, ZOOM);
  X.translate(-ax, -ay);}

  // Draw ground tiles (only visible ones)
  drawGround(minX,maxX,minY,maxY);
  drawRangeTiles(minX,maxX,minY,maxY);
  drawProjectileShadows();   // (render-fx: on the ground, under all that stands on it)
  yield;

  
  // Find visible trees with wood resource remaining to depth-sort them
  // dynamically. The per-tile tree records are pooled (keyed by tile) and
  // both work arrays are reused across frames — building fresh objects/
  // arrays for every visible tree every frame was steady GC churn.
  // A tree sorts as two records: its trunk at its tile, its crown out to where its canopy reaches (a unit under it is
  // over the trunk, under the crown). Ore and bushes on visible tiles sort too (isSortedRes): a unit behind is behind.
  let trees = Q.trees; trees.length = 0;
  // (each row only as far as the screen reaches, TREE_CULL past it: the box round its diamond is twice the size)
  const reachX = (W/2/ZOOM + TREE_CULL)/HALF_TW, reachY = H/2/ZOOM + TREE_CULL + (elevAny ? 200 : 0), midX = camDX()/HALF_TW, top = (camDY() - reachY)/HALF_TH, foot = (camDY() + reachY)/HALF_TH;
  for(let y=minY;y<=maxY;y++)for(let x=Math.max(minX, Math.floor(Math.max(midX - reachX + y, top - y))), x1=Math.min(maxX, Math.ceil(Math.min(midX + reachX + y, foot - y)));x<=x1;x++){
    const tl = seenTile(x, y);   // (in the fog: as last seen)
    if(tl.t===TERRAIN.FOREST && tl.res>0){
      const p = mapToScreen(x, y); if(isOffscreen(p.sx, p.sy, TREE_CULL)) continue;   // (the tile box is twice the screen)
      let key = y*MAP + x;
      let rec = _treePool.get(key);
      if(!rec){ rec = [{type:'tree', part:'trunk', x:x, y:y, sortVal:0}, {type:'tree', part:'crown', x:x, y:y, sortVal:0}]; _treePool.set(key, rec); }
      if(!(tl.res > 60 && treeStands(x+1,y) && treeStands(x,y+1) && treeStands(x+1,y+1))) trees.push(rec[0]);   // (deep in a wood its trunk is out of sight behind the crowns before it)
      trees.push(rec[1]);
    } else if(tl.res>0 && isSortedRes(tl.t) && fog[y] && fog[y][x]===2){
      let key = y*MAP + x;
      let rec = _resPool.get(key);
      if(!rec){ rec = {type:'res', x:x, y:y, sortVal:y+x+0.2}; _resPool.set(key, rec); }
      trees.push(rec);
    }
    // (a Fish Trap: its stakes stand in the sea — sorted, so a boat beyond it is behind them; under the fog as last seen)
    else if(tl.trap && tl.t===TERRAIN.FISH && fog[y] && fog[y][x]){
      let key = -1 - (y*MAP + x);
      let rec = _resPool.get(key);
      if(!rec){ rec = {type:'trap', x:x, y:y, sortVal:y+x+0.2}; _resPool.set(key, rec); }
      trees.push(rec);
    }
  }

  yield;
  let allDrawable = Q.draw; allDrawable.length = 0;
  entities.forEach(en => {
    // Only draw visible entities (either player's team or visible in fog)
    let f;
    if (en.type === 'building') {
      f = buildingFogLevel(en);
    } else {
      let ex = Math.round(en.x), ey = Math.round(en.y);
      f = dragonSeenByAll(en) ? 2 : (fog[ey] && fog[ey][ex] !== undefined) ? fog[ey][ex] : 0;
    }
    if (f === 0) return; // unexplored

    // Check if the entity is within visible range (culling)
    let enX = en.x, enY = en.y;
    if (en.type === 'building') {
      enX += (en.w || 1) / 2;
      enY += (en.h || 1) / 2;
    }
    const far = en.utype === 'seadragon' ? 14 : 4;   // (the sea dragon: its body trails ten tiles behind the head it is placed by)
    if (enX < minX - far || enX > maxX + far || enY < minY - far || enY > maxY + far) return;

    if (en.type === 'building' && isGateBtype(en.btype)) {
      let wallLineNS = en.h > en.w;
      // Pooled per gate id — same two proxy objects reused every frame.
      let prox = _gateProxyPool.get(en.id);
      if(!prox){
        prox = { back: {type:'gate_back', entity:en, x:0, y:0, sortVal:0},
                 door: {type:'gate_door', entity:en, x:0, y:0, sortVal:0},
                 front:{type:'gate_front', entity:en, x:0, y:0, sortVal:0} };
        _gateProxyPool.set(en.id, prox);
      }
      let gn = Math.max(en.w, en.h);
      prox.back.entity = en; prox.door.entity = en; prox.front.entity = en;
      prox.back.x = en.x; prox.back.y = en.y;
      prox.back.sortVal = en.y + en.x + 0.1;
      prox.front.x = wallLineNS ? en.x : en.x + 1;
      prox.front.y = wallLineNS ? en.y + 1 : en.y;
      // +0.3 beats a unit's +0.25 tiebreak on the SAME tile: a unit passing
      // through the archway stands on the front tile, and the near post
      // must draw over it (it's closer to the viewer). Units a full tile
      // nearer still sort higher and correctly draw over the gate.
      prox.front.sortVal = (wallLineNS ? en.y + 1 : en.y) + (wallLineNS ? en.x : en.x + 1) + 0.3;
      // (a gate on a slanted run — diagGateAt: across the screen, both its posts over the door's ends; down it, on
      // the tile's back and near corners)
      { const dg = diagGateAt(en.x, en.y); if (dg) { prox.front.x = en.x; prox.front.y = en.y; prox.back.sortVal = en.x + en.y + (dg === 1 ? 0.3 : -0.9); prox.front.sortVal = en.x + en.y + (dg === 1 ? 0.3 : 0.9); } }
      // The CLOSED door spans the archway, so it sorts at the run's CENTRE
      // (not the origin like the back post) — otherwise a unit on the far
      // side sorted ABOVE the origin-anchored door and drew in front of it.
      // +0.2 seats it between the two posts (behind the near/front post).
      // As it OPENS it slides up out of the way, so its depth eases back to
      // the origin band (behind passing units) — otherwise the raised slab
      // ghosted the head of a unit walking through the open archway.
      prox.door.x = en.x; prox.door.y = en.y;
      let gp = en.gateProgress || 0;
      prox.door.sortVal = en.y + en.x + (1 - gp) * ((gn - 1) / 2 + 0.2) + gp * 0.15;
      allDrawable.push(prox.back);
      allDrawable.push(prox.door);
      allDrawable.push(prox.front);
    } else if (en.type === 'building' && en.btype === 'MARKET' && en.complete) {
      // Walkable plaza: one proxy per part so units sort BETWEEN the stalls.
      // Ground sits under everything on the footprint (FARM-style +0.05);
      // each prop sorts at its own tile (MARKET_PART_ANCHORS) with the gate
      // front's +0.3 tiebreak, so a prop draws over a unit sharing its tile.
      // A construction site takes the plain single-drawable path below.
      let prox = _marketProxyPool.get(en.id);
      if(!prox){
        prox = { ground: {type:'market_part', part:'ground', entity:en, x:0, y:0, sortVal:0} };
        for (let p in MARKET_PART_ANCHORS)
          prox[p] = {type:'market_part', part:p, entity:en, x:0, y:0, sortVal:0};
        _marketProxyPool.set(en.id, prox);
      }
      prox.ground.entity = en;
      prox.ground.x = en.x; prox.ground.y = en.y;
      prox.ground.sortVal = en.y + en.x + 0.05 - 1000; // flat plaza: same ground layer as farms
      allDrawable.push(prox.ground);
      for (let p in MARKET_PART_ANCHORS) {
        let [ax, ay] = MARKET_PART_ANCHORS[p];
        prox[p].entity = en;
        prox[p].x = en.x + ax; prox[p].y = en.y + ay;
        prox[p].sortVal = en.y + ay + en.x + ax + 0.3;
        allDrawable.push(prox[p]);
      }
    } else if (en.type === 'building' && en.btype === 'FARM') {
      // AoE2-style: the farm is FLAT — bed, furrows and wheat all live in
      // one ground-layer drawable far below the depth contest, so units
      // (and everything else) always draw over the field. The wheat is
      // short enough that no per-sheaf depth sorting is worth its
      // complexity; a whole rabbit hole of proxy schemes fell to the fact
      // that unit sprites are drawn well below their sort anchor anyway.
      let prox = _farmProxyPool.get(en.id);
      if(!prox){
        prox = { ground: {type:'farm_part', part:'ground', entity:en, x:0, y:0, sortVal:0} };
        _farmProxyPool.set(en.id, prox);
      }
      prox.ground.entity = en;
      prox.ground.x = en.x; prox.ground.y = en.y;
      prox.ground.sortVal = en.y + en.x + 0.05 - 1000;
      allDrawable.push(prox.ground);
    } else if (en.type === 'building' && en.btype === 'TC') {
      // The keep tower rises from the footprint's BACK while its annex-roof
      // eaves reach toward the viewer — a single depth anchor can't put a
      // unit "under the tent yet in front of the keep block". Two proxies:
      // BASE (foundation + keep tower + support posts) anchored a tile BACK
      // of centre so a unit on the near half of the footprint draws over it;
      // the ROOFS (both tent canopies + banner) anchored well FORWARD — past
      // the tents' own front eaves — so the whole canopy reads as ABOVE any
      // unit sheltering under it, not partially behind. null (outline/ghost/
      // minimap) still draws the whole building.
      let prox = _tcProxyPool.get(en.id);
      if(!prox){
        prox = { back: {type:'tc_back', entity:en, x:0, y:0, sortVal:0},
                 front:{type:'tc_front', entity:en, x:0, y:0, sortVal:0} };
        _tcProxyPool.set(en.id, prox);
      }
      let cSum = en.y + (en.h||1)/2 + en.x + (en.w||1)/2; // footprint-centre anchor
      prox.back.entity = en;  prox.back.x = en.x; prox.back.y = en.y;
      prox.back.sortVal = cSum - 1;
      prox.front.entity = en; prox.front.x = en.x; prox.front.y = en.y;
      prox.front.sortVal = cSum + 2.5; // past the tent front eaves (~+1.4 tiles)
      allDrawable.push(prox.back);
      allDrawable.push(prox.front);
    } else {
      let sortVal;
      if (en.type === 'building') {
        // True footprint-CENTER tile (origin + (w-1)/2, (h-1)/2). The naive
        // corner+(w+h)/2 overshoots forward by a full tile, so units hugging a
        // small building's front-side edge sorted BEHIND it (drawn under the
        // roof, then wrongly outlined) instead of in front.
        sortVal = en.y + en.x + ((en.h || 1) + (en.w || 1)) / 2 - 1;
      } else {
        if (en.utype === 'sheep_carcass') sortVal = en.y + en.x + 0.05;
        else { const S = en.utype === 'villager' && vil2DState.get(en.id);   // (a villager stepped into its work spot sorts there)
          sortVal = (S && S.wx != null ? S.wy + S.wx + (S.low || 0) : en.y + en.x) + 0.25; }
        if (dragonAloft(en)) sortVal += 1000;   // aloft: over every building and tree, never behind one
      }
      en.sortVal = sortVal;
      allDrawable.push(en);
    }
  });

  settleLongBodies(allDrawable);

  corpses.forEach(c => {
    if (c.x >= minX - 2 && c.x <= maxX + 2 && c.y >= minY - 2 && c.y <= maxY + 2) {
      // Corpses are flat ground decals — draw them BENEATH all living units,
      // buildings and trees (a big -1000 offset, same ground band as farm/market
      // ground) so a corpse on a front tile can never occlude a standing soldier
      // behind it. Still ordered among themselves by y+x. Fixes the "dead bodies
      // hide my current troops" clutter in a big melee.
      c.sortVal = c.y + c.x - 1000;
      allDrawable.push(c);
    }
  });

  // stuck arrows: just after the unit they're in (drawn over it), else by their own spot
  tendStuckArrows();
  stuckArrows.forEach(a => {
    if (a.hidden || a.x < minX - 2 || a.x > maxX + 2 || a.y < minY - 2 || a.y > maxY + 2) return;
    let h = a.hostId != null ? entitiesById.get(a.hostId) : null;
    a.sortVal = h && h.type === 'unit' && h.sortVal != null ? h.sortVal + 0.001 : a.y + a.x + 0.02;
    allDrawable.push(a);
  });

  for (const r of relics) if (relicShown(r)) allDrawable.push({ type: 'relic', kind: r.kind, x: r.x, y: r.y, sortVal: r.x + r.y + 0.1 });
  trees.forEach(t => {
    if (t.type === 'tree') t.sortVal = t.y + t.x + (t.part === 'crown' ? 0.7 : 0.1);   // (the crown: ~0.4 tiles of canopy toward the viewer)
    allDrawable.push(t);
  });

  // a fallen barracks' yard spearmen (barracksCrew), fighting on and falling where it stood: drawn as units are
  if (rings !== null) yardCrewsStep();
  for (const c of yardCrews.values()) if (c.fellAt != null) for (const f of c.figs) { const fy = fog[Math.floor(f.z)];
    if (!f.out && (window.fogDisabled || (fy && fy[Math.floor(f.x)] === 2))) allDrawable.push({ type: 'yardFig', crew: c, fig: f, team: c.team, x: f.x - 0.5, y: f.z - 0.5, sortVal: f.x + f.z - 1 + 0.25 }); }   // (x, y: the draw loop's fog test)
  for (const e of fallsStanding()) { e.sortVal = e.y + e.x + (e.h + e.w) / 2 - 1; allDrawable.push(e); }   // (destroyed, coming down)
  allDrawable.sort((a, b) => a.sortVal - b.sortVal);
  wheatWalkersFrame(allDrawable);   // (who stands in the wheat: its stalks part round them, and come over their legs)

  yield;
  // Building ground shadows, all in ONE union fill before any entity
  // paints: overlapping diamonds (adjacent wall segments, gate+wall runs)
  // darken once instead of stacking, and a later building's shadow can
  // never fall on top of an earlier building's base.
  X.fillStyle = SHADOW_FILL;
  X.beginPath();
  allDrawable.forEach(e => {
    if (e.type !== 'building' && e.type !== 'gate_back' && e.type !== 'tc_back') return;
    let be = proxyEntity(e);
    let f = buildingFogLevel(be);
    if (f === 0) return;
    if (f === 1 && !sameSide(be.team, myTeam) && !scoutedByMe.has(be.id)) return;
    buildingShadowPath(be);
  });
  X.fill();

  if (typeof drawSeaRings === 'function') drawSeaRings();   // (the sea dragon's water landing: js/render-seadragon.js)
  drawSpells(true);
  const silUnits = Q.units, silOccs = Q.occs; silUnits.length = silOccs.length = 0;
  for (const e of allDrawable) {
    if (rings === null && stripMisses(e)) continue;
    yield;
    // Fog of War checks for entities
    let ex = Math.round(e.x), ey = Math.round(e.y);
    let f;
    if (e.type === 'building') {
      f = buildingFogLevel(e);
    } else if (isBuildingProxy(e)) {
      f = buildingFogLevel(e.entity);
    } else {
      f = dragonSeenByAll(e) ? 2 : (fog[ey] && fog[ey][ex] !== undefined) ? fog[ey][ex] : 0;
    }
    if (f === 0) continue; // completely unexplored
    // A corpse currently in view is WITNESSED — remember it so it keeps
    // decaying on the map after we leave (AoE2), like buildings via
    // scoutedByMe. Cosmetic/local (fog is per-viewer); corpses are excluded
    // from the sim checksum, so this never affects lockstep.
    if ((e.type === 'corpse' || e.type === 'stuckArrow') && f === 2) e.seen = true;
    // Resolve the actual entity and team behind a depth proxy
    let realEntity = proxyEntity(e);
    let eTeam = realEntity ? realEntity.team : e.team;
    // scoutedByMe (js/core.js) is maintained by markScoutedBuildings() on
    // both host (js/loop.js) and guest (js/net-sync.js) — render only READS
    // it; it must not write to saved state.
    if (f === 1 && !sameSide(eTeam, myTeam)) {
      // explored but not visible: live enemy units are never shown, and
      // buildings only if previously scouted. A corpse shows if we WITNESSED it
      // (seen) so it finishes decaying on the map after we leave — but one that
      // died entirely in the fog stays hidden (no fog-death info leak).
      if (e.type === 'unit') continue;
      if ((e.type === 'corpse' || e.type === 'stuckArrow') && !e.seen) continue;
      if (realEntity && realEntity.type === 'building' && !scoutedByMe.has(realEntity.id)) continue;
    }

    if(e.type==='building'){
      drawBuilding(e);
      silOccs.push(e); // foundations occlude too — a near-built (opaque) building hides units; outline them
    }
    else if(e.type==='gate_back'){ drawBuilding(e.entity, 'back'); silOccs.push(e); }
    else if(e.type==='gate_door'){ drawBuilding(e.entity, 'door'); silOccs.push(e); }
    else if(e.type==='gate_front'){ drawBuilding(e.entity, 'front'); silOccs.push(e); }
    else if(e.type==='tc_back'){ drawBuilding(e.entity, 'back'); silOccs.push(e); }
    // Both parts cast silhouettes: a unit walking under the tent canopy is
    // genuinely hidden by it, so it should ghost through. The intersection is
    // exact (only roof-covered pixels), and the foreground punch-out keeps a
    // unit that poked out below the eave (drawn in front) from being tinted.
    else if(e.type==='tc_front'){ drawBuilding(e.entity, 'front'); silOccs.push(e); }
    else if(e.type==='market_part'){
      drawBuilding(e.entity, e.part);
      if(e.part!=='ground') silOccs.push(e); // plaza ground sits in the -1000 band, never occludes
    }
    else if(e.type==='farm_part') drawBuilding(e.entity, e.part); // flat — never occludes
    else if(e.type==='yardFig') drawYardSpear2D(e.crew, e.fig);
    else if(e.type==='corpse') drawCorpse(e);
    else if(e.type==='stuckArrow') drawStuckArrow(e);
    else if(e.type==='tree'){ drawTreeEntity(e.x, e.y, e.part); silOccs.push(e); } // trees occlude units too (AoE2)
    else if(e.type==='res') drawTileResourceAt(e.x, e.y);
    else if(e.type==='trap') drawTrapAt(e.x, e.y);
    else if(e.type==='relic') drawRelicAt(e);
    else {
      if (unitUnderFog(e)) continue;   // (drawn under the fog overlay: drawFoggedUnits)
      drawUnit(e); wheatOverUnit(e);
      if(!e.garrisonedIn && e.utype!=='sheep_carcass') silUnits.push(e);
    }
  }
  yield;

  // Behind-building team-color outlines, before drawOutlines so the selection
  // ring paints on top. Same active-ZOOM-transform requirement.
  // (window.__cleanFrame: no HUD cues — outlines, idle "?" — for a trailer capture)
  if(!window.__cleanFrame) yield* drawBehindBuildingOutlines(silUnits, silOccs, rings);

  yield;
  // Selection outlines (units + buildings), in their own pass after every
  // entity has painted for the frame — see drawOutlines() for why this
  // must run from inside the same active ZOOM transform as everything else
  // (moving it outside and re-applying ZOOM by hand was the source of a
  // frame-to-frame "glitchy" drift between the ring and the real sprite).
  drawTrebShades();
  drawOutlines();

  drawSpells(false);
  drawProjectiles(); // Draw archer arrows
  drawParticles();   // Draw fire/dust/blood particles
  drawGhost();
  window._ghostTiles = null;   // (the frame's only: the hit tests and the next frame's rules read the real grid)

  drawOrderOverlays();

  X.restore();
}

// The reach of the selected shooters, on the ground: every tile one of them can hit, lightly tinted, a line round the
// lot — under whatever stands there. A unit's from where it stands (a trebuchet's inside its minimum left clear), a boat's
// by its archers (boatReach), a tower's, Town Center's or Castle's from its middle (as updateBuildingArrows measures).
// RANGE_RING_MAX sources; tiles never seen left out. One set for all (no piling up); rebuilt when a source moves.
// { tiles: [x, y, …], edges: [x0, y0, x1, y1, its tile's x, y, …] } in tile corners — 3D reads the same (pov3d updateRangeTiles).
const RANGE_SHOW = false;   // (off for now: the look isn't settled)
const RANGE_RING_MAX = 16, RANGE_TINT = 0.1, RANGE_EDGE = 0.5;
let _rangeTiles = { sig: '', tiles: [], edges: [] };
function rangeTiles(){
  const src = [];
  if (RANGE_SHOW) for (const e of selected) { if (src.length >= RANGE_RING_MAX) break; if (!e || e.hp <= 0 || e.garrisonedIn) continue;
    if (e.type === 'unit' && boatReach(e) > 0) src.push([Math.round(e.x), Math.round(e.y), boatReach(e), 0]);
    else if (e.type === 'unit' && (e.range || 0) > 0) src.push([Math.round(e.x), Math.round(e.y), e.range, (UNITS[e.utype] && UNITS[e.utype].minRange) || 0]);
    else if (e.type === 'building' && e.complete && BLDGS[e.btype] && BLDGS[e.btype].range) { const c = footprintCenter(e); src.push([c.x, c.y, BLDGS[e.btype].range, 0]); } }
  const sig = src.join(';') + '|' + MAP;
  if (sig === _rangeTiles.sig) return _rangeTiles;
  const inR = new Set(), tiles = [], edges = [];
  for (const [cx, cy, r, mr] of src) { const R = Math.ceil(r);
    for (let y = Math.max(0, Math.floor(cy) - R); y <= Math.min(MAP - 1, Math.ceil(cy) + R); y++) for (let x = Math.max(0, Math.floor(cx) - R); x <= Math.min(MAP - 1, Math.ceil(cx) + R); x++) {
      const d = Math.hypot(x - cx, y - cy); if (d <= r && d >= mr) inR.add(x + y * MAP); } }
  for (const k of inR) { const x = k % MAP, y = (k - x) / MAP; tiles.push(x, y);
    if (!inR.has(k - MAP) || y === 0) edges.push(x, y, x + 1, y, x, y); if (!inR.has(k + MAP) || y === MAP - 1) edges.push(x, y + 1, x + 1, y + 1, x, y);
    if (x === 0 || !inR.has(k - 1)) edges.push(x, y, x, y + 1, x, y); if (x === MAP - 1 || !inR.has(k + 1)) edges.push(x + 1, y, x + 1, y + 1, x, y); }
  return _rangeTiles = { sig, tiles, edges };
}
function drawRangeTiles(minX, maxX, minY, maxY){
  const R = rangeTiles(); if (!R.tiles.length) return;
  const T = R.tiles, E = R.edges, G = 0.04, seen = (x, y) => fog[y] && fog[y][x];
  X.save(); X.setLineDash([]);
  X.fillStyle = 'rgba(255,255,255,' + RANGE_TINT + ')'; X.beginPath();
  for (let i = 0; i < T.length; i += 2) { const x = T[i], y = T[i + 1]; if (x < minX - 1 || x > maxX + 1 || y < minY - 1 || y > maxY + 1 || !seen(x, y)) continue;
    const a = mapToScreen(x + G, y + G), b = mapToScreen(x + 1 - G, y + G), c = mapToScreen(x + 1 - G, y + 1 - G), d = mapToScreen(x + G, y + 1 - G); if (a.sx === -9999) continue;
    X.moveTo(a.sx, a.sy); X.lineTo(b.sx, b.sy); X.lineTo(c.sx, c.sy); X.lineTo(d.sx, d.sy); X.closePath(); }
  X.fill();
  X.strokeStyle = 'rgba(255,255,255,' + RANGE_EDGE + ')'; X.lineWidth = 1.2; X.lineCap = 'round'; X.beginPath();
  for (let i = 0; i < E.length; i += 6) { const x = E[i + 4], y = E[i + 5]; if (x < minX - 1 || x > maxX + 1 || y < minY - 1 || y > maxY + 1 || !seen(x, y)) continue;
    const a = mapToScreen(E[i], E[i + 1]), b = mapToScreen(E[i + 2], E[i + 3]); if (a.sx === -9999 || b.sx === -9999) continue;
    X.moveTo(a.sx, a.sy); X.lineTo(b.sx, b.sy); }
  X.stroke(); X.restore();
}
// Order overlays: rally and guard flags with their lines, the flag-placement
// ghost, garrison boarding lines, right-click command markers. Drawn into X via
// mapToScreen — the 2D map calls it inside its zoom transform; the 3D view
// (js/pov3d.js) calls it on its overlay canvas with mapToScreen projecting
// through the 3D camera, so both views show the same overlays from one code path.
// Zoomed out over the whole map (replays): everyone a dot in their colour, soldiers larger than villagers.
function drawMapDots(){
  const k = 1 / ZOOM; X.save(); X.lineWidth = 1.2 * k; X.strokeStyle = 'rgba(0,0,0,.75)';
  for (const big of [false, true]) for (const e of entities) {
    if (e.type !== 'unit' || e.hp <= 0 || e.garrisonedIn || e.team === GAIA_TEAM || e.utype === 'sheep' || (e.utype !== 'villager') !== big || !window.fogDisabled && !(fog[Math.round(e.y)] && fog[Math.round(e.y)][Math.round(e.x)] === 2)) continue;
    const p = mapToScreen(e.x, e.y); X.beginPath(); X.arc(p.sx, p.sy, (isSiegeUnit(e.utype) ? 4.6 : big ? 3.6 : 2.3) * k, 0, 7); X.fillStyle = teamColor(e.team); X.fill(); X.stroke();
  }
  X.restore();
}
function drawOrderOverlays(){
  if (window.mapDots) drawMapDots();
  drawScenarioMarkers();
  // Just-clicked flag PREVIEWS (issuer-side, cosmetic): rally/guard
  // commands execute INPUT_DELAY_TICKS after the click, and the planted
  // flag would render at the STALE spot for those frames — a flicker-and-
  // jump on every flag drop. While a preview is fresh, draw the flag at
  // the clicked spot instead; expire once the exec tick has safely passed.
  const PREVIEW_TICKS = (typeof INPUT_DELAY_TICKS === 'number' ? INPUT_DELAY_TICKS : 4) + 2;
  let rallyPrev = window.pendingRallyPreview;
  if (rallyPrev && tick - rallyPrev.at > PREVIEW_TICKS) { rallyPrev = window.pendingRallyPreview = null; }
  let guardPrev = window.pendingGuardPreview;
  if (guardPrev && tick - guardPrev.at > PREVIEW_TICKS) { guardPrev = window.pendingGuardPreview = null; }

  // Selected building's rally point (AoE2-style). Hidden while RE-placing
  // it (settingRally) — the old flag deactivates and only the cursor ghost
  // shows, so there's never two flags on screen fighting for attention.
  if (!window.settingRally && selected.length > 0 && selected[0].type === 'building' && selected[0].team === myTeam) {
    let bldg = selected[0];
    let bData = BLDGS[bldg.btype];
    if (bData && takesRally(bldg) && bldg.rallyX !== undefined && bldg.rallyY !== undefined) {
      let rx = bldg.rallyX, ry = bldg.rallyY;
      if (rallyPrev && rallyPrev.bldgId === bldg.id) { rx = rallyPrev.x; ry = rallyPrev.y; }
      let c = buildingCenterWorld(bldg);
      drawWorldFlagLine(c.x, c.y, rx + 0.5, ry + 0.5, 1);
      let to = flagScreen(rx + 0.5, ry + 0.5);
      drawFlagMarker(to.x, to.y, false);
    }
  }

  // Selected units' GUARD-family ORDERS (every guard order is explicit).
  // One faint line per guarding unit; flags dedupe into 2-tile clusters so
  // a formation reads as a shared post instead of a picket fence. Hidden
  // while RE-placing (settingGuard): old flags deactivate, only the cursor
  // ghost shows — same rule as the rally flag.
  if (!window.settingGuard && selected.length > 0 && selected[0].type === 'unit') {
    let drawnFlags = _drawnFlagsScratch;
    drawnFlags.clear();
    selected.forEach(u => {
      if (u.type !== 'unit' || u.team !== myTeam) return;
      // Fresh guard preview: this unit's post was JUST re-flagged but the
      // command hasn't executed yet — draw its line to the clicked spot
      // instead of the stale (or absent) post.
      if (guardPrev && guardPrev.ids.has(u.id)) {
        drawWorldFlagLine(u.x, u.y, guardPrev.x + 0.5, guardPrev.y + 0.5, 0.55);
        let to = flagScreen(guardPrev.x + 0.5, guardPrev.y + 0.5);
        let key = 'prev';
        if (!drawnFlags.has(key)) { drawnFlags.add(key); drawFlagMarker(to.x, to.y, false); }
        return;
      }
      let uo = u.order;
      if (uo && MARCH_ORDER_KINDS.has(uo.kind)) {   // (where it's going; a patrol's two ends, the way between them)
        const ends = uo.kind === 'patrol' ? [[uo.x, uo.y], [uo.gx, uo.gy]] : [[uo.x, uo.y]];
        if (uo.kind === 'patrol') drawWorldFlagLine(uo.gx + 0.5, uo.gy + 0.5, uo.x + 0.5, uo.y + 0.5, 0.4); else drawWorldFlagLine(u.x, u.y, uo.x + 0.5, uo.y + 0.5, 0.4);
        for (const [x, y] of ends) { const key = Math.round(x / 4) + '_' + Math.round(y / 4); if (drawnFlags.has(key)) continue; drawnFlags.add(key); const to = flagScreen(x + 0.5, y + 0.5); drawFlagMarker(to.x, to.y, false); }
        return;
      }
      if (!uo || !(uo.kind === 'guard' || uo.kind === 'guardBuilding' || uo.kind === 'escort')) return;
      // Guarding a BUILDING: outline the whole footprint and draw the line to
      // its center, instead of a flag at the single perimeter post tile — the
      // post IS the building (see the footprint leash in js/logic.js). Ground
      // posts and escorts keep the flag.
      let gb = (uo.kind === 'guardBuilding' || uo.kind === 'escort') ? entitiesById.get(uo.id) : null;
      if (uo.kind === 'guardBuilding' && gb && gb.type === 'building') {
        let key = 'b' + gb.id;
        if (!drawnFlags.has(key)) drawBuildingFootprintOutline(gb, 0.7); // once per building
        drawnFlags.add(key);
        let c = buildingCenterWorld(gb);
        drawWorldFlagLine(u.x, u.y, c.x, c.y, 0.55);
        return;
      }
      if (uo.kind === 'escort' && gb && gb.type === 'unit') {
        // ESCORT: track the guarded unit's LIVE position (same source as its
        // sprite) so the flag follows it smoothly. Reading guardX/guardY here
        // instead lagged it — that field only re-syncs on sim ticks (and is
        // the unit's raw x/y, so the +0.5 tile-centering below would offset
        // the flag off the unit) — which read as the flag "skipping".
        drawWorldFlagLine(u.x, u.y, gb.x, gb.y, 0.55);
        let to = flagScreen(gb.x, gb.y);
        let key = 'u' + gb.id;
        if (!drawnFlags.has(key)) { drawnFlags.add(key); drawFlagMarker(to.x, to.y, false); }
        return;
      }
      if (uo.x == null) return; // escort whose escortee vanished mid-frame
      drawWorldFlagLine(u.x, u.y, uo.x + 0.5, uo.y + 0.5, 0.55);
      let to = flagScreen(uo.x + 0.5, uo.y + 0.5);
      let key = Math.round(uo.x / 2) + '_' + Math.round(uo.y / 2);
      if (!drawnFlags.has(key)) {
        drawnFlags.add(key);
        drawFlagMarker(to.x, to.y, false);
      }
    });
  }

  drawGroupFlags();

  // Garrison-boarding lines: an own unit walking INTO a container — a ram, a boat, a Town Center or tower — traces a
  // white dashed line to it, so you see who's going in and their route. Not while the town bell rings: every villager
  // runs for shelter then, and the lines would bury the raid.
  const bell = typeof myBellActive === 'function' && myBellActive();
  for (let i = 0; i < entities.length; i++) {
    let u = entities[i];
    if (u.type !== 'unit' || u.team !== myTeam || u.task !== 'garrison' || u.garrisonedIn) continue;
    let c = u.garrisonTarget != null ? entitiesById.get(u.garrisonTarget) : null;
    if (!c || c.hp <= 0) continue;
    if (c.type === 'building') { if (bell) continue; const w = buildingCenterWorld(c); drawWorldFlagLine(u.x, u.y, w.x, w.y, 0.55); }
    else drawWorldFlagLine(u.x, u.y, c.x, c.y, 0.55);
  }

  // Flag placement GHOST — armed by EITHER the Guard button (units) or the
  // Set Rally button (building): a taller flag rides the cursor with faint
  // preview lines from whatever will take the flag — click/tap drops it.
  // Hover-capable pointers only: on touch there is no hover, so mouseX is
  // whatever the LAST canvas tap was and the ghost rendered as a phantom
  // flag planted at a stale spot.
  if (window.__hoverCapable === undefined) {
    window.__hoverCapable = !!(window.matchMedia && matchMedia('(hover: hover)').matches);
  }
  // (laying a Fish Trap: its ring, faint, on the open sea under the cursor — nothing where one can't go)
  if (window.__hoverCapable && window.settingTrap && typeof mouseX === 'number') { const mt = screenToTile(mouseX, mouseY); if (mt && trapSpotAt(mt.x, mt.y)) drawTrapAt(mt.x, mt.y, true); }
  if (window.__hoverCapable && (window.settingGuard || window.settingRally) && selected.length > 0 && typeof mouseX === 'number') {
    let mt = screenToTile(mouseX, mouseY);
    if (mt) {
      let g = flagScreen(mt.x + 0.5, mt.y + 0.5);
      if (window.settingGuard) {
        selected.forEach(u => {
          if (u.type !== 'unit' || u.team !== myTeam) return;
          drawWorldFlagLine(u.x, u.y, mt.x + 0.5, mt.y + 0.5, 0.45);
        });
      } else {
        let bldg = selected[0];
        let bData = bldg && BLDGS[bldg.btype];
        if (bldg && bldg.type === 'building' && bldg.team === myTeam && bData) {
          let c = buildingCenterWorld(bldg);
          drawWorldFlagLine(c.x, c.y, mt.x + 0.5, mt.y + 0.5, 0.45);
        }
      }
      drawFlagMarker(g.x, g.y, true);
    }
  }

  // Draw command markers (AoE2-style right-click feedback)
  cmdMarkers=cmdMarkers.filter(m=>tick-m.time<TPS);
  cmdMarkers.forEach(m=>{
    let {sx, sy} = mapToScreen(m.x+0.5, m.y+0.5);
    let age=(tick-m.time)/TPS; // marker fades over 1 game-second
    X.globalAlpha=1-age;
    X.strokeStyle=m.color;X.lineWidth=2;
    // Cross marker
    let sz=6+age*8;
    X.beginPath();X.moveTo(sx-sz,sy);X.lineTo(sx+sz,sy);X.stroke();
    X.beginPath();X.moveTo(sx,sy-sz);X.lineTo(sx,sy+sz);X.stroke();
    // Expanding circle
    X.beginPath();X.arc(sx,sy,sz+4,0,Math.PI*2);X.stroke();
    X.globalAlpha=1;
  });
}
