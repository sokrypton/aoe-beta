// ---- The animation lab's panel (lab.html) ----
// One list of subjects and actions, one set of controls, one state for both views: each draws the state its own way
// (LabShell's hooks). The state rides in the address, so the 2D / 3D switch keeps it and a link reopens it. Viewer-only.
const LAB_SCRIPTS = ['page-shell', 'audio', 'core', 'map', 'entities', 'pathfinding', 'iso', 'render-terrain', 'render-buildings', 'render-units',
  'render-rigs', 'render-dragon', 'render-seadragon', 'render-outlines', 'render-fx', 'render', 'logic', 'wildlife', 'triggers', 'aiscript', 'loop'];
const LAB_SUBJECTS = [
  ['People', { villager: 'Villager', militia: 'Militia', spearman: 'Spearman', archer: 'Archer' }],
  ['Cavalry', { scout: 'Scout', knight: 'Knight' }],
  ['Siege and trade', { ram: 'Battering Ram', trebuchet: 'Trebuchet', tradecart: 'Trade Cart' }],
  ['Boats', { fishingship: 'Boat', ferry: 'Ferry', barge: 'Barge' }],
  ['Animals', { sheep: 'Sheep', bear: 'Bear', dragon: 'Dragon', seadragon: 'Sea Dragon' }],
  ['Buildings', { TC: 'Town Center', HOUSE: 'House', MILL: 'Mill', LCAMP: 'Lumber Camp', MCAMP: 'Mining Camp', FARM: 'Farm', DOCK: 'Dock', BARRACKS: 'Barracks', MARKET: 'Market', CASTLE: 'Castle' }],
  ['Walls and towers', { PTOWER: 'Palisade Tower', TOWER: 'Watch Tower', WALL: 'Palisade Wall', GATE: 'Palisade Gate', SWALL: 'Stone Wall', SGATE: 'Stone Gate' }],
];
const LAB_BOATS = ['fishingship', 'ferry', 'barge'], LAB_SOLDIERS = ['militia', 'spearman', 'archer', 'scout', 'knight'];
const labIsBuilding = u => u === u.toUpperCase();
// [the actions both labs play], [2D only], [3D only]
const LAB_ACTIONS = {
  villager: [['idle', 'walk', 'flee', 'carry', 'chop', 'mine', 'farm', 'forage', 'butcher', 'build', 'repair', 'fight', 'die'], [], ['barrow', 'saw', 'plow', 'drop']],
  militia: [['idle', 'walk', 'attack', 'die']], spearman: [['idle', 'walk', 'attack', 'die']], archer: [['idle', 'walk', 'attack', 'die']],
  scout: [['idle', 'gallop', 'attack', 'die']], knight: [['idle', 'gallop', 'attack', 'die']],
  ram: [['idle', 'walk', 'attack', 'die']], trebuchet: [['idle', 'walk', 'setup', 'attack', 'die']], tradecart: [['idle', 'walk', 'die']],
  fishingship: [['idle', 'sail', 'fish', 'die']], ferry: [['idle', 'sail', 'die']], barge: [['idle', 'sail', 'die']],
  sheep: [['idle', 'walk', 'graze', 'die']], bear: [['idle', 'walk', 'attack', 'die']],
  dragon: [['sleep', 'wake', 'idle', 'walk', 'roar', 'breathe', 'die']], seadragon: [['sleep', 'wake', 'swim', 'jet', 'leap', 'attack']],
  building: [['finished', 'going up', 'damaged'], [], ['collapse']],
};
// (more a building does: a gate opens; a Town Center and a Castle with people inside, at rest and shooting)
const LAB_BUILDING_MORE = { GATE: ['open'], SGATE: ['open'], TC: ['garrison', 'shoot'], CASTLE: ['garrison', 'shoot'] };
const LAB_CREW = { fishingship: ['villager'], ferry: ['militia', 'spearman', 'archer', 'militia', 'villager'], barge: ['knight', 'militia', 'archer'] };

// ---- The stage both views draw from: real entities on a small map of the lab's own, fog off ----
function labWorld(){
  MAP = 48; map = [];
  for (let y = 0; y < MAP; y++) { map[y] = []; for (let x = 0; x < MAP; x++) map[y][x] = { t: TERRAIN.GRASS, res: 0, occupied: null }; }
  window.fogDisabled = true; window.unitScatterOff = true;
  initFog(); resetTeamVision(); resetTeamAge(); resetTeamTechs(); resetLastTeamHit(); resetDefeatedTeams(); resetAIStates();
  gameStarted = true; window.playSound = null;
  window.timeStep = 1; window.accumulator = 0;
}
// The clock, in ticks: whole ones the sim's, the rest the art's part of the next (simFrac, js/core.js)
function labClock(T){ tick = Math.floor(T); window.accumulator = T - tick; }
function labClear(sea){
  entitiesById.clear(); entities.length = 0; projectiles.length = 0; yardCrews.clear();
  for (const row of map) for (const tl of row) { tl.t = sea ? TERRAIN.WATER : TERRAIN.GRASS; tl.res = 0; tl.occupied = null; }
}
const labAboard = (host, kinds) => { host.garrison = kinds.map((k, i) => { const c = createUnit(k, host.x, host.y, 0); c.garrisonedIn = host.id; c.task = 'gallery'; c.female = k === 'villager' && i % 2 === 1; return c.id; }); };
// A building, a wall as a run of five, a gate between its walls; returns the subject
function labBuilding(S){
  const gate = isGateBtype(S.unit), wall = isWallBtype(S.unit), b = gate ? createBuilding(S.unit, 23, 24, 0, 3, 1) : createBuilding(S.unit, 24, 24, 0);
  if (wall || gate) for (const d of wall ? [-2, -1, 1, 2] : [-2, -1, 3, 4]) createBuilding(S.unit === 'GATE' ? 'WALL' : S.unit === 'SGATE' ? 'SWALL' : S.unit, b.x + d, 24, 0);
  if (S.action === 'garrison' || S.action === 'shoot') labAboard(b, Array(S.unit === 'CASTLE' ? 12 : 6).fill('villager'));
  return b;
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
const labShots = new Map();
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

function LabShell(mode, hooks){
  const S = { unit: 'scout', action: 'idle', dir: 0, all: false, age: 1, atk: 0, arm: 0, fletch: false, tools: false, load: 'wood', female: false, hp: 0.3, speed: 1, paused: false, ...hooks.state };
  const KEEP = Object.keys(S), $ = id => document.getElementById(id), el = (t, a = {}, ...kids) => { const n = Object.assign(document.createElement(t), a); n.append(...kids); return n; };
  const units = LAB_SUBJECTS.flatMap(([, m]) => Object.keys(m));
  const acts = u => { const [both, d2 = [], d3 = []] = LAB_ACTIONS[labIsBuilding(u) ? 'building' : u]; return [...both, ...(LAB_BUILDING_MORE[u] || []), ...(mode === '2d' ? d2 : d3)]; };
  // (names a script may still use)
  const ALIAS = { walk: ['gallop', 'sail', 'swim'], gallop: ['walk'], sail: ['walk', 'swim'], swim: ['sail', 'walk'], attack: ['breathe', 'chop'], breathe: ['attack'], work: ['chop'], barrow: ['carry'], saw: ['chop'], plow: ['farm'], drop: ['carry'], collapse: ['damaged'] };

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

  const opt = (v, t) => el('option', { value: v, textContent: t }), pick = (id, key, list) => { const s = el('select', { id }, ...list.map(([v, t]) => opt(v, t))); s.onchange = () => set({ [key]: typeof S[key] === 'number' ? +s.value : s.value }); return s; };
  const check = (id, key, text) => { const c = el('input', { type: 'checkbox', id }); c.onchange = () => set({ [key]: c.checked }); return el('label', {}, c, text); };
  const field = (text, s) => el('label', { className: 'f' }, text, s), row = (...k) => el('div', { className: 'row' }, ...k), sect = (h, ...k) => el('section', {}, ...(h ? [el('h2', { textContent: h })] : []), ...k);
  const range = (id, max, step, fn) => { const r = el('input', { type: 'range', id, min: 0, max, step }); r.oninput = () => fn(+r.value); return r; };
  const choose = (key, list) => row(...list.map(([v, t]) => { const b = el('button', { textContent: t }); b.dataset.k = key; b.dataset.v = v; b.onclick = () => set({ [key]: v }); return b; }));

  const unitSel = el('select', { id: 'lab-unit', title: 'Subject ( [ and ] )' }, ...LAB_SUBJECTS.map(([g, m]) => el('optgroup', { label: g }, ...Object.entries(m).map(([k, t]) => opt(k, t)))));
  unitSel.onchange = () => set({ unit: unitSel.value });
  const nextUnit = d => set({ unit: units[(units.indexOf(S.unit) + d + units.length) % units.length] });
  const btn = (text, title, fn, id = '') => el('button', { textContent: text, title, onclick: fn, id, ariaLabel: title });
  const other = mode === '2d' ? '3d' : '2d', link = el('a', { className: 'b', textContent: other.toUpperCase(), title: 'The same subject and action in ' + other.toUpperCase() });
  const modes = [el('span', { className: 'b on', style: 'border-radius:4px;padding:5px 9px', textContent: mode.toUpperCase() }), link]; if (mode === '3d') modes.reverse();
  // facings as on screen: the unit's d (0 = SE, clockwise) round a compass
  const ROSE = [[4, '↖', 'north-west'], [5, '↑', 'north'], [6, '↗', 'north-east'], [3, '←', 'west'], null, [7, '→', 'east'], [2, '↙', 'south-west'], [1, '↓', 'south'], [0, '↘', 'south-east']];
  const dirs = el('div', { id: 'lab-dirs' }, ...ROSE.map(r => { const b = r ? btn(r[1], 'Facing ' + r[2], () => set({ dir: r[0], all: false })) : btn(mode === '2d' ? 'All' : 'Spin', mode === '2d' ? 'All eight facings at once' : 'Turn slowly', () => set({ all: !S.all })); b.dataset.d = r ? r[0] : 'all'; return b; }));
  const actions = el('div', { className: 'row', id: 'lab-actions' });
  let held = false;
  const phase = range('lab-phase', 1, 0.002, v => { if (!S.paused) held = true; S.paused = true; hooks.seek(v); sync(); });
  phase.onchange = () => { if (held) { held = false; pause(false); } };   // (let go: it plays on, if it was playing)
  const lookFields = { age: field('Age', pick('lab-age', 'age', [[0, 'Dark'], [1, 'Feudal'], [2, 'Castle']])), atk: field('Weapon', pick('lab-atk', 'atk', [[0, 'Plain'], [1, 'Forging'], [2, 'Iron Casting']])),
    arm: field('Armor', pick('lab-arm', 'arm', [[0, 'None'], [1, 'Scale Mail'], [2, 'Chain Mail']])), fletch: check('lab-fletch', 'fletch', 'Fletching'), female: check('lab-female', 'female', 'Woman'),
    load: field('Resource', pick('lab-load', 'load', [['wood', 'Wood'], ['gold', 'Gold'], ['stone', 'Stone'], ['meat', 'Meat'], ['wheat', 'Wheat'], ['berries', 'Berries']])), tools: check('lab-tools', 'tools', 'Upgrades researched'),
    hp: el('label', { className: 'f' }, 'Health', range('lab-hp', 1, 0.01, v => set({ hp: v }))) };
  const look = sect('Look', ...Object.values(lookFields).map(f => row(f))), readout = el('p', { className: 'n', id: 'lab-readout' });
  const panel = el('div', { id: 'lab-panel' }, el('div', { className: 'row', style: 'padding-bottom:10px' }, el('h1', { textContent: 'Animation lab' }), ...modes),
    sect('Subject', el('div', { className: 'row', style: 'flex-wrap:nowrap' }, btn('‹', 'Previous subject ( [ )', () => nextUnit(-1)), unitSel, btn('›', 'Next subject ( ] )', () => nextUnit(1)))),
    sect('Action', actions), sect('Facing', dirs),
    sect('Playback', row(btn('', 'Play or pause (space)', () => pause(), 'lab-play'), btn('Step', 'One tick on (.)', () => { pause(true); step(1); }, 'lab-step')), choose('speed', [[0.1, '0.1×'], [0.25, '¼×'], [0.5, '½×'], [1, '1×'], [2, '2×']]), row(phase, el('span', { id: 'lab-pv' }))),
    look, sect('View', ...hooks.view({ row, choose, check, btn, set, el })), sect('', readout, el('p', { className: 'n', textContent: 'Space plays, . steps, ← → turn, [ ] change subject. ' + hooks.hint })));
  document.body.append(panel);

  const shows = { age: () => true, atk: () => LAB_SOLDIERS.includes(S.unit), arm: () => LAB_SOLDIERS.includes(S.unit), fletch: () => S.unit === 'archer', female: () => S.unit === 'villager',
    load: () => S.unit === 'villager' && ['carry', 'drop', 'barrow', 'mine'].includes(S.action), tools: () => ['villager', 'fishingship', 'ferry', 'SWALL', 'SGATE'].includes(S.unit), hp: () => labIsBuilding(S.unit) && S.action === 'damaged' };
  const hash = () => '#' + new URLSearchParams(Object.fromEntries(KEEP.map(k => [k, typeof S[k] === 'boolean' ? +S[k] : S[k]])));
  function tidy(){ if (!units.includes(S.unit)) S.unit = 'scout'; const a = acts(S.unit);
    if (!a.includes(S.action)) S.action = (ALIAS[S.action] || []).find(x => a.includes(x)) || a[0]; }
  function set(o){ o = { ...o };
    if (o.pose) { o.action = o.pose; delete o.pose; } if (o.unit === 'villager-f') { o.unit = 'villager'; o.female = true; }   // (older scripts' names)
    if (o.action === 'work' && (o.load || S.load) !== 'wood') o.action = { gold: 'mine', stone: 'mine', wheat: 'farm', berries: 'forage', meat: 'butcher' }[o.load || S.load];
    const was = { ...S }; Object.assign(S, o); tidy(); hooks.change(S, was); sync(); }
  function sync(){
    actions.replaceChildren(...acts(S.unit).map(a => { const b = btn(a[0].toUpperCase() + a.slice(1), '', () => set({ action: a })); b.dataset.a = a; b.classList.toggle('on', a === S.action); return b; }));
    for (const b of dirs.children) b.classList.toggle('on', b.dataset.d === 'all' ? S.all : !S.all && +b.dataset.d === S.dir);
    for (const b of panel.querySelectorAll('[data-k]')) b.classList.toggle('on', String(S[b.dataset.k]) === b.dataset.v);
    for (const id of KEEP) { const n = $('lab-' + id); if (n && n.type === 'checkbox') n.checked = S[id]; else if (n && 'value' in n && n.tagName !== 'BUTTON') n.value = S[id]; }
    let any = false; for (const k in lookFields) { const v = shows[k](); lookFields[k].parentNode.hidden = !v; any = any || v; } look.hidden = !any;
    $('lab-play').textContent = S.paused ? 'Play' : 'Pause'; $('lab-play').classList.toggle('on', !S.paused);
    link.href = 'lab.html?view=' + other + hash(); try { history.replaceState(null, '', hash()); } catch (e) {}
  }
  const pause = p => { S.paused = p === undefined ? !S.paused : p; sync(); }, step = n => hooks.step(n || 1);
  addEventListener('keydown', e => { if (/SELECT|INPUT/.test(e.target.tagName) && e.key !== ' ' || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = { ' ': () => pause(), '.': () => { pause(true); step(1); }, ArrowLeft: () => set({ dir: (S.dir + 1) % 8, all: false }), ArrowRight: () => set({ dir: (S.dir + 7) % 8, all: false }), '[': () => nextUnit(-1), ']': () => nextUnit(1) }[e.key];
    if (k) { e.preventDefault(); k(); } });
  const read = () => { for (const [k, v] of new URLSearchParams(location.hash.slice(1))) if (KEEP.includes(k)) S[k] = typeof S[k] === 'number' ? +v || 0 : typeof S[k] === 'boolean' ? v === '1' : v; tidy(); };
  addEventListener('hashchange', () => { const was = { ...S }; read(); hooks.change(S, was); sync(); });
  read();
  Object.assign(S, { set, pause, step });
  window.LAB = S;   // scriptable: LAB.set({ unit, action, dir, all, age, … }), LAB.pause(on), LAB.step(n)
  return { S, sync, actions: acts, units,
    // the part of the window the panel leaves for the picture
    view(){ const r = panel.getBoundingClientRect(), low = r.left === 0 && r.width >= innerWidth; return low ? { x: 0, y: 0, w: innerWidth, h: r.top } : { x: r.right, y: 0, w: innerWidth - r.right, h: innerHeight }; },
    show(p, text){ if (document.activeElement !== phase || !S.paused) phase.value = p; $('lab-pv').textContent = p.toFixed(2); if (readout.textContent !== text) readout.textContent = text; } };
}
