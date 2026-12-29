// ---- The animation lab's 2D view (lab.html) ----
// The game's own 2D draw code (drawUnit, drawCorpse, drawBuilding) on one subject, or all eight facings at once.
(function(){
  for (const el of [...document.body.children]) if (el.tagName !== 'SCRIPT' && el.tagName !== 'CANVAS') el.style.display = 'none';
  labWorld();

  const DIRL = ['SE', 'S', 'SW', 'W', 'NW', 'N', 'NE', 'E'], DIRV = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const WALKS = ['walk', 'gallop', 'sail', 'carry', 'flee'];
  // a villager's job at a tile: [task, terrain]
  const JOBS = { chop: ['chop', 'FOREST'], farm: ['farm', 'FARM'], forage: ['forage', 'BERRIES'], mine: ['mine_gold', 'GOLD'] };
  // zoom that fills the view with a subject ('Fit'), by its size
  const FIT = { tree: 4, sheep: 6, trebuchet: 3, tradecart: 3.5, ram: 4.5, scout: 5, knight: 5, bear: 5, dragon: 2.4, seadragon: 1.2, fishingship: 3.5, ferry: 2.4, barge: 2 };
  let specs = [], T = 0, sec = 0, run = 0, fell = null;   // T, sec: the scene's time in ticks and seconds; run: ticks since the last drawing; fell: a collapse's falling stand-in
  const isB = S => labIsBuilding(S.unit), scale = S => { const V = labView(); return S.zoom || Math.min(1, V.w / 760, V.h / 560) * (isB(S) ? isWallBtype(S.unit) || isGateBtype(S.unit) ? 1.9 : Math.min(5, 10 / (BLDGS[S.unit].w + 1)) : FIT[S.unit] || 6); };
  const DROP_IN = 1.3, walkRate = ut => (ut.speed || 1) * UNIT_PX_PER_TICK / TILE_PX;   // (drop: tiles walked in with the load, and out again)
  // seconds in one turn of the action: what the slider covers
  const period = S => { const u = S.unit, a = S.action, ut = UNITS[u], K = LAB_TPS();
    if (isB(S) || u === 'tree') return labBuildingTurn(a);
    if (a === 'die') return LAB_BOATS.includes(u) ? (wreckEnd(u) + 800) / 1000 : 4.1;
    if (u === 'seadragon') return { wake: 12, swim: 10, leap: SEADRAGON.LAB_LEAP, attack: SEADRAGON.LAB_ATTACK, jet: (SEADRAGON_JET + T30(90)) / K }[a] || 6;
    if (u === 'dragon') return { wake: 12, roar: 3, breathe: 3.2 }[a] || 4;
    if (a === 'setup') return (2 * TREB_SETUP + T30(60)) / K; if (a === 'attack') return (ut.rof + 1) / K;
    if (a === 'drop') return (2 * DROP_IN / walkRate(ut) + DROP_THROW_TICKS) / K;
    if (WALKS.includes(a)) return 2 / walkRate(ut) / K; return 4; };
  function stage(S){
    labClear(LAB_BOATS.includes(S.unit) || S.unit === 'seadragon'); particles.length = 0; fell = null; falls2D.length = 0; T = sec = run = 0;
    if (isB(S) || S.unit === 'tree') { specs = [isB(S) ? labBuilding(S) : labTree(S)]; return; }
    specs = (S.all ? [0, 1, 2, 3, 4, 5, 6, 7] : [S.dir]).map((d, i) => { const u = createUnit(S.unit, 8 + (S.all ? (i % 4) * 9 : 12), 8 + (S.all ? Math.floor(i / 4) * 9 : 12), 0);
      if (u.utype === 'villager') u.female = S.female;
      // (a boat's people: a fisherman; a Ferry's five oarsmen; a Barge's load)
      if (LAB_CREW[S.unit]) labAboard(u, LAB_CREW[S.unit]);
      u.__d = d; u.__home = { x: u.x, y: u.y }; delete u.gatherX; delete u.gatherY; u.task = 'gallery'; return u; });
  }
  // a unit's facing, held at its cell's direction (drawUnit's turn hysteresis would drift it)
  function face(u, d){ u.dir = d; u.facing = d === 2 || d === 3 || d === 4 ? -1 : 1; u.facingNorth = d >= 4 && d <= 6; }
  // pose one specimen for this tick: walking is a treadmill — it really covers ground at its own pace (the horse, sheep,
  // bear and dragon stride by the ground covered) and steps back every 2 tiles (a jump isn't a stride)
  function pose(S, u){
    const d = u.__d, a = S.action, walks = WALKS.includes(a), dl = Math.hypot(...DIRV[d]);
    // the sea dragon: asleep, waking on a loop, swimming (its body is the trail its head leaves: no treadmill), its jet on a loop
    if (u.utype === 'seadragon') { const h0 = Math.atan2(DIRV[d][1], DIRV[d][0]), hx = Math.cos(h0), hy = Math.sin(h0);
      // (swimming: straight on along its facing — the view goes with it; every 20 tiles it and its trail are set back as one, unseen)
      const q = a === 'swim' ? (sec * 2) % 20 : 0, tr = seadragon2D.get(u.id);
      if (a === 'swim' && q < u.__q && tr) SEADRAGON.shift(tr, -20 * hx, -20 * hy);
      u.__q = q; u.x = u.__home.x + hx * q; u.y = u.__home.y + hy * q; u.faceAng = h0; u.facing = 1;
      u.awake = a === 'wake' ? sec % 12 > 2.4 && sec % 12 < 9.6 : a !== 'sleep'; u.task = 'gallery'; u.target = null;
      if (a === 'leap' || a === 'attack') { const per = a === 'attack' ? SEADRAGON.LAB_ATTACK : SEADRAGON.LAB_LEAP; SEADRAGON.labLeap(u, (sec % per) / per, u.__home.x, u.__home.y, h0, a === 'attack');
        // (its prey, to see it by: a boat where the loop has it blow)
        if (u.__prey) { const b = u.__boat || (u.__boat = createUnit('fishingship', 0, 0, 0)); b.x = b.fromX = u.__prey.x; b.y = b.fromY = u.__prey.y; b.task = 'gallery'; } return; } u.leap = 0;
      u.jet = a === 'jet' ? Math.max(0, SEADRAGON_JET - Math.floor(T % (SEADRAGON_JET + T30(90)))) : 0; u.jetX = u.x + Math.cos(h0) * 2.8; u.jetY = u.y + Math.sin(h0) * 2.8; u.__prey = null; return; }
    const v = (u.speed || 1) * UNIT_PX_PER_TICK / TILE_PX, w = walks ? (T * v) % 2 : 0;
    u.x = u.__home.x + DIRV[d][0] / dl * w; u.y = u.__home.y + DIRV[d][1] / dl * w;
    face(u, d); u.__lockDir = d;
    u.path = walks ? [{ x: u.x + DIRV[d][0] * 3, y: u.y + DIRV[d][1] * 3 }] : [];
    u.healId = a === 'heal' || a === 'convert' ? -1 : null; if (u.utype === 'wizard') u.order = a === 'convert' ? { kind: 'convert', id: -1 } : null; u.__animAttack = a === 'attack'; u.eatingGrass = a === 'graze'; u.retreatUntil = a === 'flee' ? tick + 1e6 : 0;   // (flee: running away)
    if (a === 'attack') { const rof = UNITS[u.utype].rof || T30(60); u.atkCooldown = rof - (tick % (rof + 1)); }
    // the trebuchet: packed to roll, set up to stand and throw; setup loops setting up (and a beat set) then packing
    if (u.utype === 'trebuchet') { const c = tick % (2 * TREB_SETUP + T30(60));
      u.setup = a === 'walk' ? 0 : a === 'setup' ? Math.min(TREB_SETUP, c, Math.max(0, 2 * TREB_SETUP + T30(30) - c)) : TREB_SETUP; if (a !== 'attack') u.atkCooldown = 0; }
    u.task = 'gallery'; u.carrying = u.utype === 'tradecart' && S.cartLoad !== false ? 40 : 0; u.carryType = null; u.target = null; u.buildTarget = null; delete u.gatherX; delete u.gatherY;   // (S.cartLoad = false: an empty cart)
    if (a === 'carry') { u.task = 'return'; u.carrying = 10; const food = ['meat', 'wheat', 'berries'].includes(S.load); u.carryType = food ? 'food' : S.load; if (food) u.foodSrc = S.load; }
    // drop: up to its drop-off with a load, the throw on the sim's own clock for it (dropThrowPhase), and off again
    if (a === 'drop') { const v0 = walkRate(u), q = T % (period(S) * LAB_TPS()), t1 = DROP_IN / v0, t2 = t1 + DROP_THROW_TICKS, back = q < t1 ? DROP_IN - q * v0 : q < t2 ? 0 : (q - t2) * v0, ux = DIRV[d][0] / dl, uy = DIRV[d][1] / dl;
      if (!u.__shed) { const kind = { wood: 'LCAMP', stone: 'MCAMP', gold: 'MCAMP' }[S.load] || 'MILL', o = (c, s) => Math.round(c) + (s > 0 ? 1 : s < 0 ? -BLDGS[kind].w : 0); u.__shed = createBuilding(kind, o(u.__home.x, DIRV[d][0]), o(u.__home.y, DIRV[d][1]), 0); }
      u.x = u.__home.x - ux * back; u.y = u.__home.y - uy * back; const out = q >= t2, s = out ? -1 : 1; face(u, out ? (d + 4) % 8 : d); u.__lockDir = u.dir;
      const food = ['meat', 'wheat', 'berries'].includes(S.load); u.carryType = food ? 'food' : S.load; if (food) u.foodSrc = S.load;
      u.task = 'return'; u.carrying = out ? 0 : 10; u.path = back ? [{ x: u.x + ux * s * 3, y: u.y + uy * s * 3 }] : []; u.retry = q >= t1 && !out ? { [RETRY.DROP_THROW]: { n: 1, next: tick + Math.ceil(t2 - q) } } : null; }
    // the job on the tile it faces, stocked (a tree with wood left stands to be chopped, not split); butchering a real
    // carcass beside it (the harvest-range gate needs a live entity)
    // build / repair: a house beside it (a site, or standing); fight: a foe in reach — not drawn, the lab shows the worker
    if (a === 'build' || a === 'repair') { if (!u.__bld) { const gx = Math.round(u.__home.x) + Math.sign(DIRV[d][0]), gy = Math.round(u.__home.y) + Math.sign(DIRV[d][1]); // (the house's one tile, the one it faces)
        u.__bld = createBuilding('HOUSE', gx, gy, 0); u.__bld.complete = a === 'repair'; if (a === 'repair') u.__bld.hp = u.__bld.maxHp * 0.5; }
      u.task = 'build'; u.buildTarget = u.__bld.id; }
    if (a === 'fight') { if (!u.__foe) { u.__foe = createUnit('militia', u.__home.x + DIRV[d][0] / dl * 0.9, u.__home.y + DIRV[d][1] / dl * 0.9, 1); u.__foe.speed = 0; }
      u.task = null; u.target = u.__foe.id; }
    if (a === 'butcher') { if (!u.__carcass) u.__carcass = createUnit('sheep_carcass', u.x + 0.7, u.y + 0.18, 0); u.task = null; u.target = u.__carcass.id; }
    if (JOBS[a] || a === 'fish') { const [task, ter] = a === 'fish' ? ['fish', 'FISH'] : a === 'mine' && S.load === 'stone' ? ['mine_stone', 'STONE'] : JOBS[a];
      u.task = task; u.gatherX = Math.round(u.__home.x + DIRV[d][0]); u.gatherY = Math.round(u.__home.y + DIRV[d][1]);
      const tl = map[u.gatherY][u.gatherX]; tl.res = 200; tl.t = TERRAIN[ter]; }
    // the dragon (as lab3d's): awake but for 'sleep'; the roar on a loop; the attack a breath on a loop — the inhale
    // over its first 40%, then the blast
    if (u.utype === 'dragon') { const st = dragon2D.get(u.id);
      // (wake: asleep, woken, and settling again, on a loop)
      // (once its state exists: a target before that set off its roar)
      u.awake = a === 'wake' ? sec % 12 > 2.4 && sec % 12 < 9.6 : a !== 'sleep'; u.target = st && (a === 'breathe' || a === 'roar') ? -1 : null; u.breathTick = undefined; u.wind = 0;
      if (st) { st.roarT = a === 'roar' ? (sec % 3) / 3 : undefined; st.noRoar = a !== 'roar'; }
      if (a === 'breathe') { const t = (sec % 3.2) / 3.2;
        if (t < 0.3) u.wind = DRAGON_WIND * (1 - t / 0.3); else u.breathTick = tick - (t - 0.3) / 0.45 * DRAGON_BLAST; } }
  }
  // a building: finished, going up over its turn, or worn to its health (its smoke and fire: the game's own)
  function drawB(S, b){
    const dt = run, p = sec / period(S) % 1; labBuildingAt(S, b, p);
    if (S.action === 'collapse' && p >= 0.12) { if (!fell) { buildingFell2D(b); fell = falls2D.pop() || null; }
      if (dt) advanceParticles(dt); X.save(); if (fell && _ruins2D.get(fell).shown > 0) drawBuilding(fell); X.restore(); X.save(); drawParticles(); X.restore(); return; }
    if (S.action === 'damaged' && dt) updateBuildingDamageFx(); if (dt) advanceParticles(dt);
    entities.filter(e => e.type === 'building').sort((p, q) => (p.x + p.y) - (q.x + q.y)).forEach(e => { X.save(); drawBuilding(e); X.restore(); }); X.save(); drawParticles(); X.restore();
  }
  // a tree and its shadow (its art made as sharp as the lab's zoom: it goes by ZOOM)
  function drawTree(S, u, z){
    labTreeAt(S, u, sec / period(S) % 1); const t = map[u.y][u.x]; if (t.res <= 0) return;
    X.fillStyle = SHADOW_FILL; X.beginPath(); treeShadow(t, u.x, u.y, (sx, cy, ax, ay) => { X.moveTo(sx + ax, cy); X.ellipse(sx, cy, ax, ay, 0, 0, 7); }); X.fill();
    const z0 = ZOOM; ZOOM = z; try { drawTreeEntity(u.x, u.y); } finally { ZOOM = z0; }
  }
  // the camera on the map spot (x, y), that spot at (cx, cy) on screen, zoomed about it
  const aim = (x, y, cx, cy) => { const iso = toIso(x, y); camX = iso.ix - (cx - W / 2); camY = iso.iy - (cy - H / 2 - topH); };
  const worked = (x, y) => { X.save(); if (map[y][x].t === TERRAIN.FOREST) drawTreeEntity(x, y); else drawTileResourceAt(x, y); X.restore(); };
  function draw(S){
    bottomH = 0; H = window.innerHeight - topH;   // (the HUD is hidden: the view is the whole window — else the cull drops what stands low)
    invalidateBuildingFogMemo();
    const dpr = window.devicePixelRatio || 1, V = labView(), sea = LAB_BOATS.includes(S.unit) || S.unit === 'seadragon' || S.unit === 'DOCK';
    X.setTransform(dpr, 0, 0, dpr, 0, 0); X.fillStyle = sea ? '#2b6cab' : '#3e7a24'; X.fillRect(0, 0, W, window.innerHeight);
    const tree = S.unit === 'tree', many = S.all && !isB(S) && !tree, cols = many ? (V.w < 600 ? 2 : 4) : 1, rows = many ? 8 / cols : 1, cw = V.w / cols, ch = V.h / rows, z = scale(S) / (many ? 2 : 1);
    specs.forEach((u, i) => {
      if (!isB(S) && !tree && S.action !== 'die') pose(S, u);
      // (the centre on a whole pixel: drawUnit rounds its anchor, and a .5 centre flickered a pixel row with float noise)
      const cx = Math.round(V.x + cw * (i % cols + 0.5)), cy = Math.round(V.y + ch * (Math.floor(i / cols) + (isB(S) ? 0.58 : 0.62)));
      if (isB(S)) aim(u.x + u.w / 2 - 0.5, u.y + u.h / 2 - 0.5, cx, cy); else if (tree) aim(u.x + 0.4, u.y - 0.4, cx, cy); else aim(u.x, u.y, cx, cy);   // (a tree: room for it to fall)
      X.save(); X.translate(cx, cy); X.scale(z, z); X.translate(-cx, -cy);
      if (isB(S) || tree) { if (tree) drawTree(S, u, z); else drawB(S, u); X.restore(); return; }
      if (S.ground && !sea) { X.strokeStyle = 'rgba(255,255,255,0.25)'; X.lineWidth = 0.5; const gy = cy + HALF_TH + 5 * UNIT_SCALE; X.beginPath(); X.moveTo(cx - 30, gy); X.lineTo(cx + 30, gy); X.stroke(); } // (the feet: drawUnit's ground, art y 5; on the cell's own whole pixel, as drawUnit rounds its anchor: mapToScreen's fraction shook it)
      if (S.action === 'die') { // the real corpse sequence on a loop: ~2.6s of the death, then a beat of the late stage
        face(u, u.__d);   // (the corpse keeps its facing: a mirrored view's wreck is drawn mirrored)
        const t = sec % period(S) * 1000, age = S.deathAge != null ? S.deathAge : t < 2600 || LAB_BOATS.includes(S.unit) ? t : 12500 + (t - 2600);   // (S.deathAge, ms: a pinned moment)
        if (u.utype === 'sheep') { u.utype = 'sheep_carcass'; u.team = GAIA_TEAM; }
        if (u.utype === 'sheep_carcass') { const st = sheep2DState.get(u.id); if (st) st.deadAt = artNow() - (S.deathAge != null ? S.deathAge : t); u.hp = S.food != null ? S.food : 100; u.maxHp = 100; drawUnit(u); }   // (S.food: the food left, 100 → 0)
        else drawCorpse({ type: 'corpse', utype: u.utype, x: u.x, y: u.y, team: u.team, id: LAB_BOATS.includes(S.unit) ? 0 : u.id, facing: u.facing, female: u.female, dir: u.__d, carrying: u.utype === 'tradecart' ? 40 : 0, ageMs: age });
      } else {
        const shed = S.action === 'drop' && u.__shed, shedBack = shed && shed.x + shed.y + 1 < u.x + u.y + 0.25;
        if (shedBack) { X.save(); drawBuilding(shed); X.restore(); }
        if (u.__carcass) drawUnit(u.__carcass);
        if (u.__boat && u.__prey) drawUnit(u.__boat);
        const job = u.gatherX != null && S.action !== 'farm' && !sea, behind = job && u.gatherX + u.gatherY < u.x + u.y;   // (what is worked: behind the worker, or in front)
        if (job && behind) worked(u.gatherX, u.gatherY); drawUnit(u); if (job && !behind) worked(u.gatherX, u.gatherY);
        if (shed && !shedBack) { X.save(); drawBuilding(shed); X.restore(); }
        if (u.utype === 'archer' && S.action === 'attack') { projectiles.length = 0; labShot(u, T); drawProjectileShadows(); drawProjectiles(); projectiles.length = 0; }
      }
      X.restore();
      if (many) { X.setTransform(dpr, 0, 0, dpr, 0, 0); X.fillStyle = 'rgba(255,255,255,0.75)'; X.font = '12px system-ui, sans-serif'; X.textAlign = 'center'; X.fillText(DIRL[u.__d], cx, cy + ch * 0.3); }
    });
    if (!isB(S)) particles.length = 0; run = 0;
  }
  function info(S){
    const h = specs[0] && horse2DState.get(specs[0].id), sh = specs[0] && sheep2DState.get(specs[0].id);
    return 'Tick ' + tick + ', zoom ' + (+scale(S).toFixed(1)) + '×' + (h ? ', stride ' + (h.stride % HORSE_STRIDE.gallop / HORSE_STRIDE.gallop).toFixed(2) : '')
      + (sh && sh.P && sh.gait != null ? ', gait ' + sh.gait.toFixed(2) + ', graze ' + sh.graze.toFixed(2) : '');
  }
  // (drawsState: a stride, a coat's spring, a ruin move on as they are drawn — catching up draws each step)
  const lab = LabShell('2d', { state: { zoom: 0, ground: true }, hint: 'Scroll to zoom.', looks: ['zoom', 'ground'], replay: 1 / 20, drawsState: true,
    fields({ row, choose, check }){ const g = row(check('ground', 'Ground line')); g.show = S => !isB(S) && S.unit !== 'tree' && !LAB_BOATS.includes(S.unit) && S.unit !== 'seadragon';
      return [choose('zoom', [[0, 'Fit'], [1, 'Game size'], [2, '2×'], [4, '4×'], [8, '8×']]), g]; },
    look(S, was){ if (was.unit && S.unit !== was.unit) S.zoom = 0; },
    period, stage, step(S, h, at){ sec = at; T = at * LAB_TPS(); run += h * LAB_TPS(); }, draw, info });
  addEventListener('wheel', e => { if (e.target.closest && e.target.closest('#lab-panel')) return; lab.set({ zoom: +Math.max(0.5, Math.min(16, scale(lab.S) * (1 - e.deltaY * 0.001))).toFixed(2) }); });
})();
