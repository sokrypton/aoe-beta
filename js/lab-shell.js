// ---- The animation lab (lab.html): its panel, its stage and its clock ----
// The picture is a function of the choices and the time alone: any change takes the scene down and stages it anew, played
// from its start to the moment shown (restage). A view (js/lab2d.js, js/lab3d.js) only stages, steps and draws. The choices
// ride in the address, so the 2D / 3D switch keeps them and a link reopens them (always playing). Viewer-only.
const LAB_SCRIPTS = ['page-shell', 'audio', 'core', 'map', 'entities', 'pathfinding', 'iso', 'render-terrain', 'render-buildings', 'render-monastery', 'render-camps', 'render-units', 'render-wizard', 'relics',
  'render-rigs', 'render-dragon', 'render-seadragon', 'render-outlines', 'render-fx', 'render', 'logic', 'wildlife', 'triggers', 'aiscript', 'loop'];
const LAB_SUBJECTS = [
  ['People', { villager: 'Villager', militia: 'Militia', spearman: 'Spearman', archer: 'Archer', wizard: 'Wizard' }],
  ['Cavalry', { scout: 'Scout', knight: 'Knight' }],
  ['Siege and trade', { ram: 'Battering Ram', trebuchet: 'Trebuchet', tradecart: 'Trade Cart' }],
  ['Boats', { fishingship: 'Boat', ferry: 'Ferry', barge: 'Barge' }],
  ['Animals', { sheep: 'Sheep', bear: 'Bear', dragon: 'Dragon', seadragon: 'Sea Dragon' }],
  ['Nature', { tree: 'Tree' }],
  ['Buildings', { TC: 'Town Center', HOUSE: 'House', MILL: 'Mill', LCAMP: 'Lumber Camp', MCAMP: 'Mining Camp', FARM: 'Farm', DOCK: 'Dock', BARRACKS: 'Barracks', MARKET: 'Market', MONASTERY: 'Monastery', CASTLE: 'Castle' }],
  ['Walls and towers', { PTOWER: 'Palisade Tower', TOWER: 'Watch Tower', WALL: 'Palisade Wall', GATE: 'Palisade Gate', SWALL: 'Stone Wall', SGATE: 'Stone Gate' }],
];
const LAB_BOATS = ['fishingship', 'ferry', 'barge'], LAB_SOLDIERS = ['militia', 'spearman', 'archer', 'scout', 'knight'];
const labIsBuilding = u => u === u.toUpperCase();
// [the actions both labs play], [2D only], [3D only]
const LAB_ACTIONS = {
  villager: [['idle', 'walk', 'flee', 'carry', 'chop', 'mine', 'farm', 'forage', 'butcher', 'build', 'repair', 'fight', 'drop', 'die'], [], ['barrow', 'saw', 'plow']],
  militia: [['idle', 'walk', 'attack', 'die']], spearman: [['idle', 'walk', 'attack', 'die']], archer: [['idle', 'walk', 'attack', 'die']], wizard: [['idle', 'walk', 'heal', 'convert', 'die']],
  scout: [['idle', 'gallop', 'attack', 'die']], knight: [['idle', 'gallop', 'attack', 'die']],
  ram: [['idle', 'walk', 'attack', 'die']], trebuchet: [['idle', 'walk', 'setup', 'attack', 'die']], tradecart: [['idle', 'walk', 'die']],
  fishingship: [['idle', 'sail', 'fish', 'die']], ferry: [['idle', 'sail', 'die']], barge: [['idle', 'sail', 'die']],
  sheep: [['idle', 'walk', 'graze', 'die']], bear: [['idle', 'walk', 'attack', 'die']],
  dragon: [['sleep', 'wake', 'idle', 'walk', 'roar', 'breathe', 'die']], seadragon: [['sleep', 'wake', 'swim', 'jet', 'leap', 'attack']],
  tree: [['standing', 'chopped']],
  building: [['finished', 'going up', 'damaged', 'collapse']],
};
// (more a building does: a gate opens; a Town Center and a Castle with people inside, at rest and shooting)
// (a farm can't be hurt)
const LAB_BUILDING_MORE = { LCAMP: ['working'], MCAMP: ['working'], GATE: ['open'], SGATE: ['open'], TC: ['garrison', 'shoot'], CASTLE: ['garrison', 'shoot'], TOWER: ['garrison', 'shoot'], PTOWER: ['garrison', 'shoot'] };
const LAB_CREW = { fishingship: ['villager'], ferry: ['militia', 'spearman', 'archer', 'militia', 'villager'], barge: ['knight', 'militia', 'archer'] };

const labShots = new Map();

// ---- The stage both views draw from: real entities on a small map of the lab's own, fog off ----
function labWorld(){
  MAP = 48; map = [];
  for (let y = 0; y < MAP; y++) { map[y] = []; for (let x = 0; x < MAP; x++) map[y][x] = { t: TERRAIN.GRASS, res: 0, occupied: null }; }
  window.fogDisabled = true; window.unitScatterOff = true;
  initFog(); resetTeamVision(); resetTeamAge(); resetTeamTechs(); resetLastTeamHit(); resetDefeatedTeams(); resetAIStates();
  gameStarted = true; window.playSound = null;
  window.timeStep = 1; window.accumulator = 0;
}
// The clock, at the game's default pace: whole ticks the sim's, the rest the art's part of the next (simFrac, js/core.js)
const LAB_TPS = () => TPS * ART_SPEED;   // (ticks a second; js/core.js loads after this)
function labClock(sec){ const T = sec * LAB_TPS() + 1e-6; tick = Math.floor(T); window.accumulator = T - tick; }
function labClear(sea){
  entitiesById.clear(); entities.length = 0; projectiles.length = 0; labShots.clear();
  treeFellTicks.clear();
  nextId = 1; sweepDrawStates(() => true); boatWakes.clear(); yardCrews.clear(); workSwingCycles.clear(); buildingFxTick.clear(); corpseImpactFxDone.clear();   // (the same ids each time — a look goes by its id — and nothing kept from the last ones)
  for (const row of map) for (const tl of row) { tl.t = sea ? TERRAIN.WATER : TERRAIN.GRASS; tl.res = 0; tl.occupied = null; }
}
const labAboard = (host, kinds) => { host.garrison = kinds.map((k, i) => { const c = createUnit(k, host.x, host.y, 0); c.garrisonedIn = host.id; c.task = 'gallery'; c.female = k === 'villager' && i % 2 === 1; return c.id; }); };
// A building, a wall as a run of five, a gate between its walls; returns the subject
function labBuilding(S){
  const gate = isGateBtype(S.unit), wall = isWallBtype(S.unit), b = gate ? createBuilding(S.unit, 23, 24, 0, 3, 1) : createBuilding(S.unit, 24, 24, 0);
  if (wall || gate) for (const d of wall ? [-2, -1, 1, 2] : [-2, -1, 3, 4]) createBuilding(S.unit === 'GATE' ? 'WALL' : S.unit === 'SGATE' ? 'SWALL' : S.unit, b.x + d, 24, 0);
  if (S.unit === 'MCAMP' && S.load === 'stone') Object.assign(map[18][24], { t: TERRAIN.STONE, res: 1 });   // (it works the ore nearest it: campLook)
  if (S.action === 'working') b.labDrops = true;   // (a load each time it stands empty: campWork)
  if (S.action === 'garrison' || S.action === 'shoot') labAboard(b, Array(S.unit === 'CASTLE' ? 12 : isTowerBtype(S.unit) ? BLDGS[S.unit].garrisonCap : 6).fill('villager'));
  return b;
}
// A tree (S.kind: one of the map's own, each its own shape), and the wood left in it at phase p: chopped, down to nothing
function labTree(S){ const x = 20 + S.kind, y = 24; Object.assign(map[y][x], { t: TERRAIN.FOREST, res: 100 }); return { x, y, w: 1, h: 1 }; }
// (chopped: a blow every LAB_BLOW seconds, no axeman shown; the third fells it)
const LAB_BLOW = 1.5, LAB_FELL = 0.3 + 2 * LAB_BLOW;
function labTreeAt(S, u, p){
  const T = labBuildingTurn('chopped'), sec = p * T, tl = map[u.y][u.x]; treeBlows.clear();
  if (S.action === 'standing') { tl.res = 100; return; }
  tl.res = sec < LAB_FELL ? 61 : Math.max(0, Math.ceil(60 * (1 - (sec - LAB_FELL) / (T - LAB_FELL - 0.8))));
  if (sec >= LAB_FELL) treeFellTicks.set(u.x + ',' + u.y, tick + simFrac() - (sec - LAB_FELL) * LAB_TPS());
  if (sec >= 0.3) treeBlows.set(u.x + ',' + u.y, { at: artNow() - (sec - 0.3) % LAB_BLOW * 1000, ang: -Math.PI / 4, side: 1, by: -1 });
}
// The buildings at phase p of the action
// (going up: built over the first LAB_BUILT of it, then standing finished, as a site becomes its building)
const LAB_BUILT = 0.8;
function labBuildingAt(S, b, p){
  const going = S.action === 'going up' && p < LAB_BUILT;
  for (const e of entities) { if (e.type !== 'building') continue; e.complete = !going; e.buildProgress = going ? e.buildTime * p / LAB_BUILT : e.buildTime; e.hp = S.action === 'damaged' ? e.maxHp * S.hp : e.maxHp; }
  if (isGateBtype(b.btype)) b.gateProgress = S.action === 'open' && p > 0.15 && p < 0.65 ? 1 : 0;
  // (a volley a reload, at a mark off its front: the crews read both — roofCrew, castleYard)
  projectiles.length = 0; b.atkCooldown = 0;
  if (S.action === 'shoot') { b.atkCooldown = BUILDING_RELOAD - tick % BUILDING_RELOAD; projectiles.push({ attackerId: b.id, tx: b.x + b.w + 5, ty: b.y + b.h / 2 }); }
}
// An archer's arrow in the air, T ticks in: loosed as its reload starts, at a mark 4 tiles off, gone once it lands
function labShot(u, T){
  const rof = (UNITS.archer.rof || T30(60)) + 1, n = Math.floor(T / rof), D = 4, d = Math.min(D, Math.floor(T % rof) * PROJECTILE_TILES_PER_TICK), dir = u.dir * Math.PI / 4, c = Math.cos(dir), s = Math.sin(dir);
  if (d >= D) return;
  let p = labShots.get(u.id); if (!p || p.n !== n) labShots.set(u.id, p = { n, id: 1, startX: u.x, startY: u.y, startH: 12, totalDist: D, tx: u.x + D * c, ty: u.y + D * s, targetBuildingId: null, attackerId: u.id, attackerSnap: { id: u.id, team: u.team, type: 'unit', utype: 'archer' } });
  p.x = p.startX + d * c; p.y = p.startY + d * s; projectiles.push(p);
}
function labTech(S){
  teamAge[0] = S.age;
  teamTechs[0] = techMask([...[[], ['forging'], ['forging', 'iron_casting']][S.atk], ...[[], ['scale_armor'], ['scale_armor', 'chain_mail']][S.arm], ...(S.unit === 'archer' ? [[], ['fletching'], ['fletching', 'bodkin_arrow']][S.atk] : []), ...(S.fletch ? ['fletching'] : []),
    ...(S.tools ? Object.keys(UPGRADES).filter(k => !['forging', 'iron_casting', 'scale_armor', 'chain_mail', 'fletching', 'bodkin_arrow'].includes(k)) : [])]);
}

// What each option is for: it shows only where it changes the picture
const LAB_AGELESS = ['FARM', 'MONASTERY'], LAB_FOR = {
  age: S => LAB_SOLDIERS.includes(S.unit) || labIsBuilding(S.unit) && !LAB_AGELESS.includes(S.unit),
  atk: S => LAB_SOLDIERS.includes(S.unit), arm: S => LAB_SOLDIERS.includes(S.unit), fletch: S => S.unit === 'archer', female: S => S.unit === 'villager',
  load: S => S.unit === 'MCAMP' || S.unit === 'villager' && ['carry', 'drop', 'barrow', 'mine'].includes(S.action), tools: S => ['villager', 'fishingship', 'ferry', 'SWALL', 'SGATE', 'LCAMP'].includes(S.unit),
  hp: S => labIsBuilding(S.unit) && S.action === 'damaged', kind: S => S.unit === 'tree' };
// Seconds in one turn of a building's action, both views'; and the actions that end: staged anew each turn, where the rest run on
const labBuildingTurn = a => ({ 'going up': 9, collapse: 5, open: 5, working: 19.7, chopped: 16, damaged: 6, shoot: 2 * BUILDING_RELOAD / LAB_TPS() }[a] || 4);
const LAB_ENDS = ['chopped', 'going up', 'collapse', 'die', 'open'];

// view: { state, hint, fields(kit), period(S) seconds, stage(S) from nothing at time 0, step(S, h, at) h seconds on to at,
// draw(S, at, playing), info(), look(S, was) (the camera's own choices), replay (seconds a step when catching up) }
function LabShell(mode, view){
  const S = { unit: 'scout', action: 'idle', dir: 0, all: false, age: 2, atk: 0, arm: 0, fletch: false, tools: false, load: 'wood', female: false, kind: 0, hp: 0.3, speed: 1, ...view.state };
  const KEEP = Object.keys(S), $ = id => document.getElementById(id), el = (t, a = {}, ...kids) => { const n = Object.assign(document.createElement(t), a); n.append(...kids); return n; };
  const units = LAB_SUBJECTS.flatMap(([, m]) => Object.keys(m));
  const acts = u => { const [both, d2 = [], d3 = []] = LAB_ACTIONS[labIsBuilding(u) ? 'building' : u]; return [...(u === 'FARM' ? both.slice(0, 2) : both), ...(LAB_BUILDING_MORE[u] || []), ...(mode === '2d' ? d2 : d3)]; };
  // (the nearest thing another subject does)
  const ALIAS = { walk: ['gallop', 'sail', 'swim'], gallop: ['walk', 'sail', 'swim'], sail: ['walk', 'gallop', 'swim'], swim: ['sail', 'walk', 'gallop'], attack: ['breathe', 'fight', 'shoot'], fight: ['attack'], breathe: ['attack'], barrow: ['carry'], saw: ['chop'], plow: ['farm'] };

  // ---- the clock ----
  let playing = true, held = false, at = 0, seekTo = null, dirty = 'new', failed = '';   // dirty: 'new' from the start, 'same' at the moment shown
  const advance = (d, catching) => { const per = view.period(S), ends = LAB_ENDS.includes(S.action), H = catching ? view.replay || 1 / 30 : 1 / 30;
    while (d > 1e-6) { const h = Math.min(d, H); d -= h; at += h;
      if (ends && at >= per) { at = 0; view.stage(S); labClock(0); view.step(S, 0, 0); continue; }
      labClock(at); view.step(S, h, at); if (catching && view.drawsState && d > 1e-6) view.draw(S, at, true); } };
  const restage = to => { at = 0; labClock(0); labTech(S); view.stage(S); view.step(S, 0, 0); advance(to, true); };
  function run(dt){
    const per = view.period(S);
    if (seekTo != null) { const to = Math.min(seekTo, 0.999) * per, now = at % per; seekTo = null; if (dirty || to < now) { dirty = ''; restage(to); } else advance(to - now, true); }
    else if (dirty) { const to = dirty === 'new' ? 0 : at % per; dirty = ''; restage(to); }
    if (playing && !held) advance(dt * S.speed); }
  let last = performance.now();
  function frame(now){ requestAnimationFrame(frame); const dt = Math.min(0.1, Math.max(0, now - last) / 1000); last = now;
    // (what goes wrong is said in the panel, and the next choice starts clean)
    try { if (failed && !dirty) return; failed = ''; run(dt); view.draw(S, at, playing && !held); show(view.info(S)); }
    catch (e) { failed = 'This one failed: ' + e.message; console.error(e); show(failed); } }

  document.head.append(el('style', { textContent: `
    html, body { margin: 0; height: 100%; overflow: hidden; font: 13px/1.35 system-ui, sans-serif; }
    #lab-panel { position: fixed; left: 0; top: 0; bottom: 0; width: 264px; box-sizing: border-box; z-index: 1000; overflow-y: auto; padding: 12px 14px 16px; background: #2a1c10; color: #e8d9b0; border-right: 1px solid #120b05; user-select: none; -webkit-user-select: none; }
    #lab-panel h1 { font-size: 15px; margin: 0; flex: 1; } #lab-panel h2 { font-size: 12px; font-weight: 600; margin: 0 0 6px; color: #bfa877; }
    #lab-panel section { border-top: 1px solid #4a3419; padding: 10px 0; } #lab-panel [hidden] { display: none !important; }
    #lab-panel .row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; } #lab-panel .row + .row { margin-top: 7px; }
    #lab-panel button, #lab-panel select, #lab-panel a.b { background: #4a3419; color: #e8d9b0; border: 1px solid #6b4d2e; border-radius: 4px; padding: 4px 9px; min-height: 28px; box-sizing: border-box; cursor: pointer; font: inherit; text-decoration: none; }
    #lab-panel button:hover, #lab-panel a.b:hover { background: #5b4122; } #lab-panel .on { background: #d6b064 !important; color: #2a1c10 !important; border-color: #d6b064 !important; }
    #lab-panel :focus-visible { outline: 2px solid #ffe08a; outline-offset: 1px; }
    #lab-panel label { display: flex; align-items: center; gap: 6px; } #lab-panel label.f { width: 100%; justify-content: space-between; } #lab-panel label.f select { width: 150px; }
    #lab-panel input[type=range] { flex: 1; min-width: 0; accent-color: #d6b064; } #lab-panel input[type=checkbox] { accent-color: #d6b064; }
    #lab-unit { flex: 1; min-width: 0; } #lab-dirs { display: grid; grid-template-columns: repeat(3, 44px); gap: 4px; } #lab-dirs button { padding: 0; }
    #lab-pv { width: 34px; text-align: right; font-variant-numeric: tabular-nums; }
    #lab-panel .n { color: #bfa877; font-size: 12px; margin: 6px 0 0; } #lab-readout { white-space: pre-wrap; font-variant-numeric: tabular-nums; }
    @media (max-width: 700px) { #lab-panel { top: auto; right: 0; width: auto; height: 46%; border-right: 0; border-top: 1px solid #120b05; } }` }));

  // ---- the panel ----
  // (a control lets the keyboard go once used, so space and the arrows stay the lab's)
  const btn = (text, title, fn, id = '') => el('button', { textContent: text, title, id, ariaLabel: title || text, onclick: e => { fn(); if (e.detail) e.currentTarget.blur(); } });
  const pick = (key, list) => { const s = el('select', { id: 'lab-' + key }, ...list.map(([v, t]) => el('option', { value: v, textContent: t }))); s.onchange = () => { set({ [key]: typeof S[key] === 'number' ? +s.value : s.value }); s.blur(); }; return s; };
  const check = (key, text) => { const c = el('input', { type: 'checkbox', id: 'lab-' + key }); c.onchange = () => { set({ [key]: c.checked }); c.blur(); }; return el('label', {}, c, text); };
  const row = (...k) => el('div', { className: 'row' }, ...k), field = (text, s) => el('label', { className: 'f' }, text, s), sect = (h, ...k) => el('section', {}, ...(h ? [el('h2', { textContent: h })] : []), ...k);
  const choose = (key, list) => row(...list.map(([v, t]) => { const b = btn(t, '', () => set({ [key]: v })); b.dataset.k = key; b.dataset.v = v; return b; }));

  const unitSel = el('select', { id: 'lab-unit', title: 'Subject ( [ and ] )' }, ...LAB_SUBJECTS.map(([g, m]) => el('optgroup', { label: g }, ...Object.entries(m).map(([k, t]) => el('option', { value: k, textContent: t })))));
  unitSel.onchange = () => { set({ unit: unitSel.value }); unitSel.blur(); };
  const nextUnit = d => set({ unit: units[(units.indexOf(S.unit) + d + units.length) % units.length] });
  const other = mode === '2d' ? '3d' : '2d', link = el('a', { className: 'b', textContent: other.toUpperCase(), title: 'The same subject and action in ' + other.toUpperCase() });
  const modes = [el('span', { className: 'b on', style: 'border-radius:4px;padding:5px 9px', textContent: mode.toUpperCase() }), link]; if (mode === '3d') modes.reverse();
  // facings as on screen: the unit's d (0 = SE, clockwise) round a compass
  const ROSE = [[4, '↖', 'north-west'], [5, '↑', 'north'], [6, '↗', 'north-east'], [3, '←', 'west'], null, [7, '→', 'east'], [2, '↙', 'south-west'], [1, '↓', 'south'], [0, '↘', 'south-east']];
  const dirs = el('div', { id: 'lab-dirs' }, ...ROSE.map(r => { const b = r ? btn(r[1], 'Facing ' + r[2], () => set({ dir: r[0], all: false })) : btn(mode === '2d' ? 'All' : 'Spin', mode === '2d' ? 'All eight facings at once' : 'Turn slowly', () => set({ all: !S.all })); b.dataset.d = r ? r[0] : 'all'; return b; }));
  const facing = sect('Facing', dirs), actions = el('div', { className: 'row', id: 'lab-actions' }); let actionsOf = '';
  // (held only while a finger or the mouse is down on it, wherever it lets go)
  const phase = el('input', { type: 'range', id: 'lab-phase', min: 0, max: 1, step: 0.002, title: 'Drag through the action' });
  phase.oninput = () => { seekTo = +phase.value; }; phase.onpointerdown = () => { held = true; };
  for (const n of ['pointerup', 'pointercancel', 'blur']) addEventListener(n, () => { held = false; }, true);
  const hp = el('input', { type: 'range', id: 'lab-hp', min: 0.02, max: 1, step: 0.01 }); hp.oninput = () => set({ hp: +hp.value });
  const LOADS = { wood: 'Wood', gold: 'Gold', stone: 'Stone', meat: 'Meat', wheat: 'Wheat', berries: 'Berries' };
  // [option, its control, when it shows]
  const F = { age: field('Age', pick('age', [[0, 'Dark'], [1, 'Feudal'], [2, 'Castle']])), atk: field('Weapon', pick('atk', [[0, 'Plain'], [1, 'Forging'], [2, 'Iron Casting']])),
    arm: field('Armor', pick('arm', [[0, 'None'], [1, 'Scale Mail'], [2, 'Chain Mail']])), fletch: check('fletch', 'Fletching'), female: check('female', 'Woman'),
    load: field('Resource', pick('load', Object.entries(LOADS))), tools: check('tools', 'Upgrades researched'), kind: field('Which', pick('kind', [0, 1, 2, 3, 4, 5].map(k => [k, 'Tree ' + (k + 1)]))), hp: field('Health', hp) };
  const lookRows = Object.entries(F).map(([k, f]) => { const r = row(f); r.show = LAB_FOR[k]; return r; }), viewRows = view.fields({ row, choose, check, btn, set, el });
  const looks = sect('Look', ...lookRows), views = sect('View', ...viewRows), readout = el('p', { className: 'n', id: 'lab-readout' });
  const panel = el('div', { id: 'lab-panel' }, el('div', { className: 'row', style: 'padding-bottom:10px' }, el('h1', { textContent: 'Animation lab' }), ...modes),
    sect('Subject', el('div', { className: 'row', style: 'flex-wrap:nowrap' }, btn('‹', 'Previous subject ( [ )', () => nextUnit(-1)), unitSel, btn('›', 'Next subject ( ] )', () => nextUnit(1)))),
    sect('Action', actions), looks, facing,
    sect('Playback', row(btn('', 'Play or pause (space)', () => pause(), 'lab-play'), btn('Step', 'One tick on (.)', () => step(1), 'lab-step'), btn('Restart', 'From the start (R)', () => again(), 'lab-again')), choose('speed', [[0.1, '0.1×'], [0.25, '¼×'], [0.5, '½×'], [1, '1×'], [2, '2×']]), row(phase, el('span', { id: 'lab-pv' }))),
    views, sect('', readout, el('p', { className: 'n', textContent: 'Space plays, . steps, R restarts, ← → turn, [ ] change subject. ' + view.hint })));
  document.body.append(panel);

  const hash = () => '#' + new URLSearchParams(Object.fromEntries(KEEP.map(k => [k, typeof S[k] === 'boolean' ? +S[k] : S[k]])));
  function tidy(){ if (!units.includes(S.unit)) S.unit = 'scout'; const a = acts(S.unit);
    if (!a.includes(S.action)) S.action = (ALIAS[S.action] || []).find(x => a.includes(x)) || a[0];
    if (S.action === 'mine' && S.load !== 'stone' && LAB_FOR.load(S)) S.load = 'gold'; }   // (what a pick meets)
  const VIEW_ONLY = ['speed', ...(view.looks || [])];
  function changed(was){ const on = KEEP.filter(k => S[k] !== was[k]); if (!on.length) return;
    if (on.includes('unit') || on.includes('action')) { dirty = 'new'; seekTo = null; playing = true; } else if (on.some(k => !VIEW_ONLY.includes(k))) dirty = dirty || 'same';
    view.look(S, was); sync(); }
  function set(o){ const was = { ...S }; for (const k in o) if (KEEP.includes(k)) S[k] = o[k]; tidy(); changed(was); }
  function sync(){
    if (actionsOf !== S.unit) { actionsOf = S.unit; actions.replaceChildren(...acts(S.unit).map(a => { const b = btn(a[0].toUpperCase() + a.slice(1), '', () => a === S.action ? again() : set({ action: a })); b.dataset.a = a; return b; })); }
    for (const b of actions.children) b.classList.toggle('on', b.dataset.a === S.action);
    for (const b of dirs.children) b.classList.toggle('on', b.dataset.d === 'all' ? S.all : !S.all && +b.dataset.d === S.dir);
    for (const b of panel.querySelectorAll('[data-k]')) b.classList.toggle('on', String(S[b.dataset.k]) === b.dataset.v);
    for (const id of KEEP) { const n = $('lab-' + id); if (n && n.type === 'checkbox') n.checked = S[id]; else if (n && 'value' in n && n.tagName !== 'BUTTON') n.value = S[id]; }
    for (const o of F.load.querySelectorAll('option')) o.hidden = o.disabled = S.action === 'mine' && !['gold', 'stone'].includes(o.value);
    for (const [box, rows] of [[looks, lookRows], [views, viewRows]]) { for (const r of rows) r.hidden = !!r.show && !r.show(S); box.hidden = rows.every(r => r.hidden); }
    facing.hidden = mode === '2d' && (labIsBuilding(S.unit) || S.unit === 'tree');
    $('lab-play').textContent = playing ? 'Pause' : 'Play'; $('lab-play').classList.toggle('on', playing);
    link.href = 'lab.html?view=' + other + hash(); try { history.replaceState(null, '', hash()); } catch (e) {} }
  const show = text => { const p = at % view.period(S) / view.period(S); if (!held) phase.value = p; $('lab-pv').textContent = p.toFixed(2); if (readout.textContent !== text) readout.textContent = text; };
  const pause = p => { playing = p === undefined ? !playing : !p; sync(); }, again = () => { dirty = 'new'; seekTo = null; pause(false); };
  const step = (n = 1) => { pause(true); if (dirty) { run(0); } advance(n / LAB_TPS()); };
  addEventListener('keydown', e => { if (e.target.tagName === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = { ' ': () => pause(), '.': () => step(1), r: again, ArrowLeft: () => set({ dir: (S.dir + 1) % 8, all: false }), ArrowRight: () => set({ dir: (S.dir + 7) % 8, all: false }), '[': () => nextUnit(-1), ']': () => nextUnit(1) }[e.key];
    if (k && !(e.target.type === 'range' && e.key.startsWith('Arrow'))) { e.preventDefault(); k(); } });
  const read = () => { for (const [k, v] of new URLSearchParams(location.hash.slice(1))) if (KEEP.includes(k)) S[k] = typeof S[k] === 'number' ? +v || 0 : typeof S[k] === 'boolean' ? v === '1' : v; tidy(); };
  addEventListener('hashchange', () => { const was = { ...S }; read(); changed(was); });
  read(); view.look(S, {}); sync(); requestAnimationFrame(frame);
  // scriptable: LAB.set({ unit, action, dir, all, age, … }), LAB.pause(on), LAB.step(ticks), LAB.seek(0..1); LAB.still(o, p): that
  // moment drawn at once, paused (tools/lab-tests.js)
  window.LAB = { S, set, pause, step, again, seek: p => { seekTo = p; }, units, actions: acts, get playing(){ return playing; }, get failed(){ return failed; },
    still(o, p = 0){ set(o); playing = false; dirty = 'new'; seekTo = p; failed = ''; run(0); view.draw(S, at, false); sync(); } };
  return window.LAB; }
// The part of the window the panel leaves for the picture
function labView(){ const p = document.getElementById('lab-panel'), r = p ? p.getBoundingClientRect() : { left: 0, right: 0, width: 0, top: innerHeight }, low = r.left === 0 && r.width >= innerWidth;
  return low ? { x: 0, y: 0, w: innerWidth, h: r.top } : { x: r.right, y: 0, w: innerWidth - r.right, h: innerHeight }; }
