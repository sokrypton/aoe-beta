// ---- THE TIMEBASE ----
// TPS = simulation ticks per GAME-second. A single BUILD constant, never a
// runtime option (lockstep peers on the same build agree automatically).
// 20 matches classic AoE2's effective ~15-20Hz world rate (GDC "1,500
// Archers" paper) — proven sufficient for the genre — and simulates a match
// in 1/3 fewer ticks than the original 30.
// EVERY tick-denominated duration in the codebase is authored at the
// CANONICAL 30tps value and wrapped in T30() below, so TPS=30 reproduces the
// original behavior bit-for-bit (T30 is the identity at 30) and any other
// rate is a one-line experiment. Never hardcode a tick-rate literal in a
// formula — use TPS; never write a raw tick duration — wrap it in T30().
const TPS = 20;
// Canonical converter: `x` is a duration in ticks ON THE 30TPS CLOCK.
function T30(x){ return Math.round(x * TPS / 30); }
// Render-side mirror of T30: cosmetic animation PHASES are authored in
// 30tps units (rad per authored tick). animTick advances 1 per authored
// tick regardless of the build TPS, so animation speed is timebase-
// invariant like the sim's T30 durations. Live getter — the gallery/lab
// pages drive `tick` directly and stay correct. VIEWER-ONLY: the sim
// must never read it.
Object.defineProperty(window, 'animTick', { get: () => tick * (30 / TPS) });

const C=byId('game');
// X is reassignable (not const): drawSelectedUnitOutlines() briefly redirects
// it to an offscreen buffer so it can reuse drawUnit() itself to capture a
// unit's exact silhouette, instead of maintaining a separate outline shape.
let X=C.getContext('2d');
const MC=byId('minimap'),MX=MC.getContext('2d');
const isMobile='ontouchstart' in window||navigator.maxTouchPoints>0;
// Command markers (visual feedback when you issue a command)
let cmdMarkers=[]; // {x,y,time,color}
let bottomH=isMobile?(window.innerWidth<=380?175:window.innerWidth<=600?200:200):200;
let topH=isMobile?(window.innerWidth<=600?46:36):36;
// Game-canvas backing resolution. Capped at 2x on mobile: modern phones
// report devicePixelRatio 3+, which makes every canvas fill/stroke touch
// 2.25x more pixels than a 2x cap for no visible gain on this art style —
// measured as the single biggest render cost at scale (fill-rate bound).
// The minimap (render-fx.js) keeps the native ratio; it's tiny.
const dpr = isMobile ? Math.min(2, Math.max(1, window.devicePixelRatio || 1))
                     : Math.max(1, window.devicePixelRatio || 1);
const ZOOM_MIN = 0.6, ZOOM_MAX = 2.5;
let ZOOM = isMobile ? 1.5 : 1.0;
let W=window.innerWidth,H=window.innerHeight-bottomH;
C.width=W*dpr;C.height=window.innerHeight*dpr;
C.style.width=W+'px';C.style.height=window.innerHeight+'px';
X.scale(dpr,dpr);

// ---- CONSTANTS ----
// The map an island: COAST_BELT tiles of real sea (WATER, genMap) round the land on every side; the sizes are the land's
// (60/90/120/160) plus the belt both sides. The match's Water option (window.waterDisabled) sets it in setMapSize:
// off, the land runs to the map's edge (the sea past it only art).
const SEA_BELT=6, LAND_SIZES={small:60,medium:90,large:120,huge:160};
let COAST_BELT=SEA_BELT;
// Islands (genMap carveIslands): the least sea between two islands, in tiles; a home island's radius as a share of the
// land's width; how far its middle is drawn in from its town (×map scale); how far a rim wanders (share of the radius);
// the smallest island worth making.
const ISLE_SEA=10, ISLE_HOME=0.25, ISLE_INWARD=3, ISLE_WANDER=0.16, ISLE_MIN=7;
const ISLE_MID=9, ISLE_HOME_LEAST=0.2;   // the middle island's least radius, kept for it while a home island stays this share of the land's width
const MAP_SIZES={};
function setSeaBelt(on){ COAST_BELT=on?SEA_BELT:0; for(const k in LAND_SIZES)MAP_SIZES[k]=LAND_SIZES[k]+2*COAST_BELT; }
setSeaBelt(true);
// The smallest size that fits a player count: each base needs room for its resource kit (genMap).
function minMapSizeFor(n){ return n>6?'huge':n>4?'large':n>2?'medium':'small'; }
let MAP=MAP_SIZES.small;
const TW=64, TH=32, HALF_TW=32, HALF_TH=16;
let STARTS=[
  {team:0,x:10,y:10},
  {team:1,x:MAP-13,y:MAP-13}
];
// Switches the active map dimensions/start positions; must run before genMap()/init().
// The player spawns in a random corner each match (so openings aren't
// memorizable), with the enemy always in the diagonally opposite corner —
// genMap()'s mirrored resource placement works for any diagonal.
// `alliances` (optional): the per-team alliance array for THIS match, used
// only for the 4-team layout so allied teams spawn in adjacent corners. Both
// lockstep peers pass the identical agreed array (js/lockstep.js) so their
// STARTS match. Defaults to [0,0,1,1] — the classic 2v2 — so single-player and
// any caller that omits it keep the exact previous layout (and RNG draws).
function setMapSize(sizeKey, alliances){
  // First consumer of sim randomness in a fresh match: (re)seed here.
  // A guest/replay stages the agreed seed in __pendingMatchSeed; the
  // host/single-player draws a fresh one.
  newMatchSeed(window.__pendingMatchSeed);
  window.__pendingMatchSeed = null;
  setSeaBelt(!window.waterDisabled);
  // The map is at least big enough for the players: e.g. four corner resource kits (reach ~12*scale
  // tiles each) plus the contested-center deposits collide on a 60-tile map.
  if((MAP_SIZES[sizeKey]||MAP_SIZES.medium)<MAP_SIZES[minMapSizeFor(NUM_TEAMS)])sizeKey=minMapSizeFor(NUM_TEAMS);
  MAP=MAP_SIZES[sizeKey]||MAP_SIZES.medium;
  let lo=10+COAST_BELT, hi=MAP-13-COAST_BELT;
  let corners=[[lo,lo],[hi,lo],[lo,hi],[hi,hi]];
  let c=corners[simRandInt(0,3)];
  if(NUM_TEAMS<=2){
    STARTS=[
      {team:0,x:c[0],y:c[1]},
      {team:1,x:c[0]===lo?hi:lo,y:c[1]===lo?hi:lo}
    ];
  } else {
    // 3-4 players in ANY alliance shape (2v2, 3v1, uneven splits, FFA,
    // mixed). Lay the four corners out as a PERIMETER RING — [c, a,
    // opp(c), opp(a)], where consecutive entries are edge-adjacent corners
    // — then hand out corners alliance-GROUP by group, so each group gets
    // a contiguous arc of the ring and allies sit together no matter the
    // split (a 3-player side takes 3 corners in an L, its lone opponent
    // the 4th; FFA groups are singletons so any order works). Team 0's
    // group goes first, then groups in first-appearance order. RNG draw
    // count (one for c, one for a) is fixed, so seeds stay comparable and
    // the default [0,0,1,1] → order [0,1,2,3] is byte-identical to the
    // old two-side version of this code.
    let al = alliances || defaultAlliances(false);
    let a=[[c[0]===lo?hi:lo,c[1]],[c[0],c[1]===lo?hi:lo]][simRandInt(0,1)];
    let opp=xy=>[xy[0]===lo?hi:lo,xy[1]===lo?hi:lo];
    let ring=[c, a, opp(c), opp(a)];
    // 5-10 players: bases evenly round a circle about the map centre (the dragon's), at a random rotation.
    if(NUM_TEAMS>4){
      let R=MAP/2-13-COAST_BELT, rot=simRandom()*Math.PI*2;
      ring=Array.from({length:NUM_TEAMS},(_,i)=>{ let th=rot+i*2*Math.PI/NUM_TEAMS;
        return [Math.round(MAP/2+simCos(th)*R)-1, Math.round(MAP/2+simSin(th)*R)-1]; });
    }
    let ordered=[], seen=new Set();
    for(let t=0;t<NUM_TEAMS;t++){
      if(seen.has(t))continue;
      for(let u=t;u<NUM_TEAMS;u++){
        if(!seen.has(u)&&al[u]===al[t]){ordered.push(u);seen.add(u);}
      }
    }
    STARTS=ordered.map((team,i)=>({team,x:ring[i][0],y:ring[i][1]}));
  }
}
// How many PLAYER teams exist in a match. Every per-team structure
// (resources, vision grids, explored memory, bell state) must size itself
// from this — never a literal 2 — so adding players is a data change here,
// not a codebase hunt. Set per match by onStartClicked (SP Players picker:
// 2 or 4) or by the MP lobby's seat count (1 host + up to 3 guests/AI over
// the js/net.js host-relay star).
let NUM_TEAMS = 2;
// "A real player team" (excludes gaia and garbage ids) — use this instead
// of enumerating `team === 0 || team === 1`.
function isPlayerTeam(t){ return t >= 0 && t < NUM_TEAMS; }
// ---- ALLIANCES ----
// teamAlliance[t] = alliance id; same id => allied. Default is identity
// (every team its own side — all mutually hostile), and nothing in the UI
// sets anything else yet, so today this is pure wiring. SIM state: rides
// snapshots/resync/save and feeds simChecksum like the other per-team
// arrays below.
let teamAlliance = null;
function resetTeamAlliance(){
  teamAlliance = Array.from({length: NUM_TEAMS}, (_, t) => t);
}
function allianceOf(t){
  return (teamAlliance && isPlayerTeam(t)) ? teamAlliance[t] : t;
}
// "On the same side": identical team, or two allied player teams. Gaia is
// never on anyone's side (except its own literal team id). This is THE
// don't-attack predicate — combat/aggro/retaliation sites test !sameSide.
function sameSide(t1, t2){
  return t1 === t2 || (isPlayerTeam(t1) && isPlayerTeam(t2) && allianceOf(t1) === allianceOf(t2));
}
// "An enemy of `team`" — any player team NOT on `team`'s side (gaia is
// never an enemy in this sense; bears/sheep have utype-based handling).
function isEnemyOf(team, e){ return isPlayerTeam(e.team) && !sameSide(team, e.team); }

// ---- AGES ----
// AoE2-lite age progression. teamAge[t] = 0 (Dark) / 1 (Feudal) / 2
// (Castle). SIM state with the full teamAlliance treatment: snapshots,
// resync, save, checksum. Advancing is Town Center research (see execResearch,
// js/commands.js, and updateBuildingResearch in js/logic.js).
const AGES = [
  {key:'dark',   name:'Dark Age'},
  // Research times match AoE2 (DE): Feudal 130s, Castle 160s (30 ticks/game-s).
  {key:'feudal', name:'Feudal Age', cost:{f:500},         researchTicks:T30(3900)},
  {key:'castle', name:'Castle Age', cost:{f:800, g:200},  researchTicks:T30(4800)}
];
// Minimum age index per unit/building type; absent => available from Dark.
const AGE_REQ = {
  spearman:1, archer:1, scout:1, knight:2, ram:2, trebuchet:2,
  TOWER:1, SWALL:1, SGATE:1, CASTLE:2, MONASTERY:2, wizard:2,
  MARKET:1, tradecart:1, ferry:1, fishtrap:1, barge:2
};
function ageReq(type){ return AGE_REQ[type] || 0; }
function isUnlocked(team, type){ return teamAge && isPlayerTeam(team) ? teamAge[team] >= ageReq(type) : true; }
let teamAge = null;
function resetTeamAge(){
  teamAge = Array.from({length: NUM_TEAMS}, () => 0);
}
// Per-team researched-tech bitmask (bit = UPGRADE_BITS[key], set below). SIM
// state with the full teamAge treatment: snapshots, resync, save, checksum.
// Techs are researched at their owning building (execResearch), not granted on age-up.
let teamTechs = null;
function resetTeamTechs(){
  teamTechs = Array.from({length: NUM_TEAMS}, () => 0);
}
// Military units get +1 attack and +1 melee/pierce armor per forging/
// iron_casting and scale_armor/chain_mail tech researched at the Barracks
// (see UPGRADES below): attack applied at spawn + swept on research (attack
// is snapshotted onto entities), armor added live in damageEntity.
const MILITARY = new Set(['militia','spearman','archer','scout','knight']);
// DE's Forging/Iron Casting are INFANTRY + CAVALRY only — archers have their
// own attack line (Fletching -> Bodkin Arrow), so they must not take both.
const FORGE_UNITS = new Set(['militia','spearman','scout','knight']);
// DE scales the AI's unit-training AND research time by difficulty (Easiest
// 200%, Easy 133%, Moderate+ 100%) and never caps WHICH technologies it may
// take — an easy AI gets the whole list, just later. Ours mirrors that on both
// clocks: a weaker AI is slow at everything, the way a beginner is. AI teams
// only — a human's training and research are never slowed.
function aiTimeMult(team){
  if(!isAITeam(team)) return 1;
  let p = aiProfileFor(team);
  return (p && p.aiTimeMult) || 1;
}
// "Fights in the army" — MILITARY plus siege. The ram is deliberately NOT
// in MILITARY (no blacksmith cards, no soft-push yielding: a parked ram is
// a wall), but the AI's army control, wave sizing and the idle-military
// hotkey must still treat it as a soldier.
function isArmyUnit(t){ return MILITARY.has(t) || isSiegeUnit(t); }
// Siege (AoE2 doctrine): it hits structures only, holds its order under fire, goes first in an attack and is escorted.
function isSiegeUnit(t){ return t === 'ram' || t === 'trebuchet'; }
// The riders (cavalry): drawn on a horse (horse2D, riderFig), and never garrisoned in a building (AoE2: only foot units).
function isMountedUnit(t){ return t === 'scout' || t === 'knight'; }
// A person on foot — what a ram carries (cavalry, siege and carts don't fit).
function isFootUnit(t){ return t === 'villager' || t === 'militia' || t === 'spearman' || t === 'archer' || t === 'wizard'; }
// ---- Building-center helpers: THE two spellings, do not inline them. ----
// centerOf = the TRUE midpoint (fractional for even footprints — a 4-wide TC
// centers at +2.0): feeds dist()/vector math. centerTile = the floored center
// TILE: feeds map[y][x] indexing, pathfinding endpoints, and placement rings.
// The floor/non-floor split is load-bearing — mixing them shifts distances by
// up to half a tile and desyncs AI decisions.
function centerOf(e){ return { x: e.x + e.w / 2, y: e.y + e.h / 2 }; }
// The SIM's footprint centre: sim coords put tile centres on integers (tiles x..x+w-1), so the middle is x+(w-1)/2.
// centerOf is the render/3D world centre (a tile spans x..x+1 there) — never mix them.
function footprintCenter(e){ return { x: e.x + (e.w - 1) / 2, y: e.y + (e.h - 1) / 2 }; }
function centerTile(e){ return { x: e.x + Math.floor(e.w / 2), y: e.y + Math.floor(e.h / 2) }; }
// Wall/gate material families: palisade (Dark) and stone (Feudal).
function isWallBtype(bt){ return bt === 'WALL' || bt === 'SWALL'; }
function isGateBtype(bt){ return bt === 'GATE' || bt === 'SGATE'; }
// Tower family (wooden Palisade Watch Tower + stone Watch Tower): connects to
// walls of either material and can be built over a wall tile.
function isTowerBtype(bt){ return bt === 'TOWER' || bt === 'PTOWER'; }
// A fortification piece an army breaches: any wall, gate or tower (palisade or stone).
function isWallLikeBtype(bt){ return isWallBtype(bt) || isGateBtype(bt) || isTowerBtype(bt); }
// Buildings that auto-fire arrows at nearby enemies (TC + every tower).
function firesArrows(bt){ return bt === 'TC' || bt === 'CASTLE' || isTowerBtype(bt); }
const GATE_WALL_MATCH = { GATE: 'WALL', SGATE: 'SWALL' };
// Palisade→stone upgrade families: dropping the stone piece on its wooden
// counterpart builds the upgrade in place (build-over), the same salvage-swap
// the Upgrade button triggers (execUpgradeWalls, js/commands.js).
const WALL_STONE_MATCH = { WALL: 'SWALL', GATE: 'SGATE', PTOWER: 'TOWER' };
// Given a clicked tile and an isWall(x,y) predicate (matching-material wall,
// same team), pick the gate footprint: prefer a 3-tile run through the click
// (centred, then shifted), then a 2-tile run, else a lone 1x1. Horizontal
// (E-W) is preferred over vertical when both fit, matching the old order.
// Returns {ox, oy, gw, gh}. Shared by player (commands.js) and AI (ai.js) so
// both stay in lockstep on gate sizing.
function gateFootprint(x, y, isWall){
  const slant = isWall(x, y) && gateDiagRun(x, y, isWall); if (slant && slantRun(isWall, x, y, slant)) return { ox:x, oy:y, gw:1, gh:1 };   // (a slanted run, with another beside it)
  // 3-wide E-W: centred, then extend right, then extend left
  if (isWall(x-1, y) && isWall(x, y) && isWall(x+1, y)) return { ox:x-1, oy:y, gw:3, gh:1 };
  if (isWall(x, y) && isWall(x+1, y) && isWall(x+2, y)) return { ox:x,   oy:y, gw:3, gh:1 };
  if (isWall(x-2, y) && isWall(x-1, y) && isWall(x, y)) return { ox:x-2, oy:y, gw:3, gh:1 };
  // 3-tall N-S: centred, then extend down, then extend up
  if (isWall(x, y-1) && isWall(x, y) && isWall(x, y+1)) return { ox:x, oy:y-1, gw:1, gh:3 };
  if (isWall(x, y) && isWall(x, y+1) && isWall(x, y+2)) return { ox:x, oy:y,   gw:1, gh:3 };
  if (isWall(x, y-2) && isWall(x, y-1) && isWall(x, y)) return { ox:x, oy:y-2, gw:1, gh:3 };
  // 2-wide / 2-tall fallbacks (e.g. a wall gap only two tiles long)
  if (isWall(x, y) && isWall(x+1, y)) return { ox:x,   oy:y, gw:2, gh:1 };
  if (isWall(x-1, y) && isWall(x, y)) return { ox:x-1, oy:y, gw:2, gh:1 };
  if (isWall(x, y) && isWall(x, y+1)) return { ox:x, oy:y,   gw:1, gh:2 };
  if (isWall(x, y-1) && isWall(x, y)) return { ox:x, oy:y-1, gw:1, gh:2 };
  return { ox:x, oy:y, gw:1, gh:1 };
}
// SLANTED WALLS: pieces corner to corner are one wall (wallDiag, render-buildings.js) and as closed as a straight one —
// nothing cuts a corner (findPath).
// Is (x, y) on a slanted run of three pieces or more? way: gateDiagRun's 1 or 2. Pieces corner to corner with both tiles
// between them walled too are the thick of a wall, no run. Two such runs side by side stay two walls (wallRung,
// render-buildings.js).
function slantRun(like, x, y, way){
  const d = way === 1 ? -1 : 1, step = (k, s) => like(x + k + s, y + (k + s) * d) && !(like(x + k + s, y + k * d) && like(x + k, y + (k + s) * d)), a = step(0, -1), b = step(0, 1);
  return a && b || a && step(-1, -1) || b && step(1, 1);
}
// A gate on a slanted run is ONE tile, its posts on that tile's two corners along the run: 1 = (x-1,y+1)..(x+1,y-1),
// across the screen; 2 = (x-1,y-1)..(x+1,y+1), down it; 0 = no such run. It keeps its way (e.gateRun, set as it is
// placed: commitBuildingPlacement) when the walls beside it fall. A unit crosses it straight or corner to corner.
function gateDiagRun(x, y, isWall){ return isWall(x-1, y+1) && isWall(x+1, y-1) ? 1 : isWall(x-1, y-1) && isWall(x+1, y+1) ? 2 : 0; }
// Tiles a gate of `btype` can span (the isWall predicate for gateFootprint):
// an allied WALL of the gate's material, OR an allied gate of the SAME type.
// The gate case lets a gate snap onto / rebuild over an existing gate — so
// the placement ghost still reads as a gate when you hover an existing one
// (its walls are gone), and it enables build-over-gate repair. The WALL check
// is the original origin scan (unchanged → wall-based placement is byte-for-
// byte identical); the gate check uses the occupancy grid so a multi-tile gate
// is detected on ANY of its tiles, not just its origin. Shared by canPlace,
// resolveBuildingPlacement, and drawGhost so snapping/validity/ghost agree.
function gateBaseAt(x, y, btype, team){
  if (entities.find(en => en.type === 'building' && en.x === x && en.y === y && en.btype === GATE_WALL_MATCH[btype] && en.team === team)) return true;
  if (x < 0 || y < 0 || x >= MAP || y >= MAP) return false;
  let id = map[y][x] && map[y][x].occupied;
  let e = id && entitiesById.get(id);
  // Snap onto a same-type gate (rebuild) OR the palisade gate this stone gate
  // upgrades (build-over) — both share the doorway's footprint.
  return !!(e && e.type === 'building' && (e.btype === btype || WALL_STONE_MATCH[e.btype] === btype) && e.team === team);
}
function ageBonus(team){ return teamAge && isPlayerTeam(team) ? teamAge[team] : 0; }

// ---- AGE UPGRADES ("cards") ----
// AoE2-style blacksmith/eco techs, one card per real AoE2 research line.
// Each card is self-contained: an optional one-time apply(team) that sweeps
// stats onto EXISTING entities, plus live hooks (damageEntity armor,
// createUnit/createBuilding spawn stats, gather cooldowns, farm food) that
// read hasUpgrade(team, key) at the moment the stat matters.
//
// Each tech is researched at its owning building: execResearch charges its
// cost/researchTicks, updateBuildingResearch runs applyTech() on completion.
// hasUpgrade reads the per-team teamTechs bitmask — the "real per-team card
// set" the original age-up bake anticipated. teamTechs gets the full teamAge
// sim-state treatment (snapshots, resync, save, simChecksum); every apply()
// and live hook is unchanged — only the trigger moved from age-up to research.
const UPGRADES = {
  // -- Feudal --
  forging: {age:1, cost:{f:150}, researchTicks:T30(1500), name:'Forging', desc:'Infantry and cavalry +1 attack', apply(team){
    entities.forEach(u => { if (u.type==='unit' && u.team===team && u.hp>0 && FORGE_UNITS.has(u.utype)) u.atk += 1; });
  }},
  scale_armor: {age:1, cost:{f:100}, researchTicks:T30(1200), name:'Scale Mail Armor', desc:'Military units +1/+1 armor'}, // live: damageEntity
  fletching: {age:1, cost:{f:100, g:50}, researchTicks:T30(900), name:'Fletching', desc:'Archers +1 attack, +1 range', apply(team){
    entities.forEach(u => { if (u.type==='unit' && u.team===team && u.hp>0 && u.utype==='archer') { u.atk += 1; u.range += 1; } });
  }},
  wheelbarrow: {age:1, cost:{f:175, w:50}, researchTicks:T30(2250), name:'Wheelbarrow', desc:'Villagers move 10% faster, carry +3', apply(team){
    entities.forEach(u => { if (u.type==='unit' && u.team===team && u.hp>0 && u.utype==='villager') {
      u.speed = UNITS.villager.speed * 1.1; u.carryMax += 3;
    }});
  }},
  horse_collar: {age:1, cost:{f:75, w:75}, researchTicks:T30(600), name:'Horse Collar', desc:'Farms hold +75 food', apply(team){
    topUpTeamFarms(team, 75); // future harvests: live via farmFoodFor
  }},
  double_bit_axe: {age:1, cost:{f:100, w:50}, researchTicks:T30(750), name:'Double-Bit Axe', desc:'Villagers chop wood 20% faster'}, // live: gatherCooldownFor
  gold_mining: {age:1, cost:{f:100, w:75}, researchTicks:T30(900), name:'Gold Mining', desc:'Villagers mine gold 15% faster'}, // live: gatherCooldownFor
  // -- Castle --
  iron_casting: {age:2, cost:{f:220, g:120}, researchTicks:T30(2250), name:'Iron Casting', desc:'Infantry and cavalry +1 attack', apply(team){
    entities.forEach(u => { if (u.type==='unit' && u.team===team && u.hp>0 && FORGE_UNITS.has(u.utype)) u.atk += 1; });
  }},
  chain_mail: {age:2, cost:{f:200, g:100}, researchTicks:T30(1650), name:'Chain Mail Armor', desc:'Military units +1/+1 armor'}, // live: damageEntity
  bow_saw: {age:2, cost:{f:150, w:100}, researchTicks:T30(1500), name:'Bow Saw', desc:'Villagers chop wood another 20% faster'}, // live: gatherCooldownFor
  heavy_plow: {age:2, cost:{f:125, w:125}, researchTicks:T30(1200), name:'Heavy Plow', desc:'Farms hold +125 food', apply(team){
    topUpTeamFarms(team, 125);
  }},
  masonry: {age:2, cost:{f:150, w:175}, researchTicks:T30(1500), name:'Masonry', desc:'Buildings +10% hit points', apply(team){
    entities.forEach(b => { if (b.type==='building' && b.team===team && b.hp>0) {
      b.hp = Math.round(b.hp * 1.1); b.maxHp = Math.round(b.maxHp * 1.1);
    }});
  }},
  // Fortifies the whole stone wall LINE — segments, gates, AND the towers that
  // bastion it (our tower-in-wall deviation, see BLDGS.TOWER). Keep the btype
  // set in sync with buildingMaxHpFor so a tower built after the tech founds at
  // the boosted HP too.
  fortified_wall: {age:2, cost:{f:200, s:100}, researchTicks:T30(1500), name:'Fortified Wall', desc:'Stone walls, gates, and towers +50% hit points', apply(team){
    entities.forEach(b => { if (b.type==='building' && b.team===team && b.hp>0 && (b.btype==='SWALL' || b.btype==='SGATE' || b.btype==='TOWER')) {
      b.hp = Math.round(b.hp * 1.5); b.maxHp = Math.round(b.maxHp * 1.5);
    }});
  }},
  // No apply() sweep — a pure live hook read at trade time (marketSellRatio,
  // read by execMarketTrade). AoE2's Guilds halves the market commission.
  guilds: {age:2, cost:{f:300, g:200}, researchTicks:T30(1500), name:'Guilds', desc:'Market fee halved — selling returns 85% instead of 70%'},
  // APPENDED, not inserted: UPGRADE_BITS indexes this registry by ORDER, so a
  // mid-list insert would shift every later tech's bit and misread saves.
  // The archers' second attack card — without it, splitting Forging/Iron
  // Casting off archers (DE-correct) would leave them a net attack behind
  // melee, which DE avoids precisely by giving them their own two-step line.
  bodkin_arrow: {age:2, cost:{f:200, g:100}, researchTicks:T30(1050), name:'Bodkin Arrow', desc:'Archers +1 attack, +1 range', apply(team){
    entities.forEach(u => { if (u.type==='unit' && u.team===team && u.hp>0 && u.utype==='archer') { u.atk += 1; u.range += 1; } });
  }},
  // Arrows LEAD a moving target (spawnProjectile). Untrained, a shot flies at
  // the spot the target left — a scout drifts 0.83 tiles during a 4-tile flight
  // against a 0.45 impact radius, so cavalry outruns arrows. No apply sweep:
  // the aim point is computed per shot.
  ballistics: {age:2, cost:{f:300, w:175}, researchTicks:T30(1800), name:'Ballistics', desc:'Archers and towers lead moving targets'},
  // At the Dock: the fleet rigged with sails (till then rowed). Ours, no AoE2 counterpart — its speed SAILS_SPEED ×.
  sails: {age:1, cost:{w:150}, researchTicks:T30(900), name:'Sails', desc:'Boats hoist sails and become Sailboats: they move 20% faster', apply(team){
    entities.forEach(u => { if (u.type==='unit' && u.team===team && u.hp>0 && isNavalUnit(u)) u.speed = UNITS[u.utype].speed * SAILS_SPEED; });
  }},
  // At the Dock: a boat whose Fish Trap runs out lays it again by itself (depleteGatherTile). Ours, as is Auto Reseed (AoE2 DE has it as a setting).
  net_mending: {age:1, cost:{f:75, w:75}, researchTicks:T30(900), name:'Net Mending', desc:'A boat whose Fish Trap runs out lays it again by itself (100 wood each time)'},
  // At the Monastery, AoE2's costs, times and effects: Sanctity, Fervor, Illumination, Block Printing.
  // (max / absolute: a wizard converted from a side that had one is not raised twice)
  enchanted_robe: {age:2, cost:{g:175}, researchTicks:T30(1800), name:'Enchanted Robe', desc:'Wizards +15 hit points', apply(team){
    entities.forEach(u => { if (u.team===team && u.utype==='wizard' && u.hp>0) { const more = Math.max(0, wizardMaxHp(true) - u.maxHp); u.maxHp += more; u.hp += more; } });
  }},
  swift_boots: {age:2, cost:{g:140}, researchTicks:T30(1500), name:'Swift Boots', desc:'Wizards walk 15% faster', apply(team){
    entities.forEach(u => { if (u.team===team && u.utype==='wizard' && u.hp>0) u.speed = UNITS.wizard.speed * BOOTS_SPEED; });
  }},
  spellbook: {age:2, cost:{g:120}, researchTicks:T30(1950), name:'Spellbook', desc:'Wizards gather their power twice as fast after converting'}, // live: wizardRecharge
  crystal_orb: {age:2, cost:{g:200}, researchTicks:T30(1650), name:'Crystal Orb', desc:'Wizards convert from 3 tiles further away'}, // live: wizardCastReach
  auto_reseed: {age:1, cost:{f:75, w:75}, researchTicks:T30(900), name:'Auto Reseed', desc:'Farms that run out are replanted by themselves (60 wood each time)'}, // live: reseedsItself
  // AoE2's: cost, time, hit points and armour (the armour live: blowDamage)
  loom: {age:0, cost:{g:50}, researchTicks:T30(750), name:'Loom', desc:'Villagers +15 hit points, +1/+2 armor', apply(team){
    entities.forEach(u => { if (u.team===team && u.utype==='villager' && u.hp>0) { const more = Math.max(0, villagerMaxHp(true) - u.maxHp); u.maxHp += more; u.hp += more; } });
  }},
};
const SAILS_SPEED = 1.2, BOOTS_SPEED = 1.15;
function villagerMaxHp(loom){ return UNITS.villager.hp + (loom ? 15 : 0); }
function wizardMaxHp(robed){ return UNITS.wizard.hp + (robed ? 15 : 0); }
// Stable bit index per tech (UPGRADES registry order) — teamTechs is a
// per-team bitmask of researched cards. A 32-bit int holds 31.
const UPGRADE_BITS = {};
Object.keys(UPGRADES).forEach((k, i) => { UPGRADE_BITS[k] = i; });
// teamTechs-shaped bitmask for a list of tech keys.
function techMask(keys){ return keys.reduce((m, k) => m | (1 << UPGRADE_BITS[k]), 0); }
// Castle tech → the Feudal tech it upgrades (same blacksmith line). A Castle
// upgrade can't be researched until its predecessor is (AoE2 blacksmith lines).
const TECH_PREREQ = { iron_casting:'forging', chain_mail:'scale_armor', bow_saw:'double_bit_axe', heavy_plow:'horse_collar', bodkin_arrow:'fletching' };
// A researched tech is a set bit in the per-team teamTechs bitmask.
// A unit's name as its team sees it: a Boat rigged with Sails is a Sailboat.
function unitName(utype, team){ return utype === 'fishingship' && hasUpgrade(team, 'sails') ? 'Sailboat' : (UNITS[utype] ? UNITS[utype].name : utype); }
function hasUpgrade(team, key){
  let bit = UPGRADE_BITS[key];
  return bit !== undefined && teamTechs && isPlayerTeam(team) && (teamTechs[team] & (1 << bit)) !== 0;
}
// Whether `team` may START researching `key` now: a known tech, not already
// owned, within reach of its age, and its predecessor (if any) researched.
// THE gate shared by execResearch and the button-list filter.
// TESTING: a tech is researchable ONE AGE EARLY (age-1) — you can queue the
// next age's upgrades at the owning building during the age right before, so they're
// ready by age-up. (Age advancement itself stays at the Town Center.)
function canResearch(team, key){
  let c = UPGRADES[key];
  if (!c || hasUpgrade(team, key) || techResearching(team, key)) return false;
  if (teamAge && isPlayerTeam(team) && teamAge[team] < c.age - TECH_RESEARCH_LEAD) return false;
  let pre = TECH_PREREQ[key];
  return !pre || hasUpgrade(team, pre);
}
// Apply one researched card: run its one-time apply() sweep (if any) over
// existing entities, then set the team's bit. Single-card analog of the old
// age-up sweep; called from research completion (updateBuildingResearch).
// apply() isn't idempotent (fortified_wall ×1.5 hp), but execResearch/
// canResearch never let an owned tech re-research, so each fires exactly once.
// A tech underway at any of the team's buildings: it can't start at a second one (paid twice, applied twice).
// An age-up is underway at one of this team's Town Centers (a numeric research target): one at a time, like a tech.
function ageResearching(team){
  return entities.some(e => e.type === 'building' && e.team === team && e.research && typeof e.research.target === 'number');
}
function techResearching(team, key){
  return entities.some(e => e.type === 'building' && e.team === team && e.research && e.research.target === key);
}
function applyTech(team, key){
  let c = UPGRADES[key];
  if (!c || !teamTechs) return;
  if (hasUpgrade(team, key)) return;                     // (owned: its one-time sweep never runs twice)
  if (c.apply) c.apply(team);
  teamTechs[team] |= (1 << UPGRADE_BITS[key]);
}
// ---- Research economy (flags kept as kill-switches) ----
// Age advancement is at the TOWN CENTER. Techs are researched at the building
// that OWNS each one (AoE2-style, no University) — see the `researches` arrays
// in BLDGS: Barracks (military/armor/fortification), Mill (farming), Lumber Camp
// (wood), Mining Camp (gold), Market (Guilds), Town Center (Wheelbarrow).
//   AUTO_APPLY_TECHS_AT_AGE — false: techs come only from research, not free at
//     age-up (was a transitional safety net).
//   INSTANT_TECH_RESEARCH — false: research is a timed clock (researchTicks).
//   TECH_PRICES — true: research charges each tech's cost.
//   TECH_RESEARCH_LEAD — 0: a tech is researchable only once its age is reached
//     (AoE2-accurate — no Dark-age research). 1 would allow one age early.
const AUTO_APPLY_TECHS_AT_AGE = false;
const INSTANT_TECH_RESEARCH = false;
const TECH_PRICES = true;
const TECH_RESEARCH_LEAD = 0;
// Apply every card unlocked by reaching `age`, in registry order (masonry
// before fortified_wall), each via applyTech (sets the teamTechs bit + runs its
// one-time sweep). Idempotent — skips cards already owned. Returns the display
// names for the age-up message. Used by the auto-apply path above.
function applyAgeUpgrades(team, age){
  let names = [];
  Object.keys(UPGRADES).forEach(k => {
    if (UPGRADES[k].age !== age || hasUpgrade(team, k)) return;
    applyTech(team, k);
    names.push(UPGRADES[k].name);
  });
  return names;
}
// Directly SET a team's age (editor / scenario / loader — the game itself
// advances age via Town Center research over time, there's no instant setter).
// Techs are now independent of age (researched at their owning building), so this only
// sets the age number; it does NOT grant any upgrades. Clamped to 0..2
// (Dark/Feudal/Castle).
function setTeamAge(team, age){
  if(!teamAge)resetTeamAge();
  if(!teamTechs)resetTeamTechs(); // applyAgeUpgrades→applyTech below needs a non-null bitmask
  age=Math.max(0,Math.min(2,age|0));
  // TEMP (AUTO_APPLY_TECHS_AT_AGE): sweep each newly-reached age's free techs,
  // so an editor/scenario/loaded team at a higher age has them (applyAgeUpgrades
  // is idempotent — skips owned cards, so lowering/reloading never doubles).
  if(AUTO_APPLY_TECHS_AT_AGE){
    let cur=teamAge[team]||0;
    for(let a=cur+1;a<=age;a++)applyAgeUpgrades(team,a);
  }
  teamAge[team]=age;
}
// +1 attack per Forging/Iron Casting held — spawn-time counterpart of the
// apply() sweeps above (attack is snapshotted onto entities).
// ---- A barracks' yard (both views' art and the sim's guard): its grid [A along the hall ±30, B out from it: the hall
// wall at 13, the front fence at 51], authored in units of a 2×2 footprint (×w/2 for the real one). The sim frame:
// a tile's centre at its integer. dummies: the yard's straw dummies by age (the Dark Age's two, one after); the guard
// keeps to [A ±26] × [B 17..47], inside the fence.
const BARRACKS_YARD = { dummies: [[[-12, 24], [12, 24]], [[0, 22]]], A: 26, B: [17, 47], post: 0.66 };
const barracksDummies = age => BARRACKS_YARD.dummies[age === 0 ? 0 : 1];
function barracksYardAt(e, A, B){ const s = (e.w || 3) / 2; return { x: e.x + s + (0.406 + B / 32 - 1) * s - 0.5, y: e.y + s + (1.031 - A / 32 - 1) * s - 0.5 }; }
function barracksYardAB(e, x, y){ const s = (e.w || 3) / 2; return [(1.031 - 1 - (y + 0.5 - e.y - s) / s) * 32, ((x + 0.5 - e.x - s) / s + 1 - 0.406) * 32]; }
// a point held inside the fence (the guard's ground)
function barracksYardClamp(e, x, y){ let [A, B] = barracksYardAB(e, x, y); const Y = BARRACKS_YARD;
  A = Math.max(-Y.A, Math.min(Y.A, A)); B = Math.max(Y.B[0], Math.min(Y.B[1], B)); return barracksYardAt(e, A, B); }
// his post: a spear's reach out from the first dummy, toward the front fence
function barracksGuardPost(e, age){ const [A, B] = barracksDummies(age)[0], p = barracksYardAt(e, A, B), q = barracksYardAt(e, A, B + 10);
  const dx = q.x - p.x, dy = q.y - p.y, L = Math.sqrt(dx * dx + dy * dy) || 1; return { x: p.x + dx / L * BARRACKS_YARD.post, y: p.y + dy / L * BARRACKS_YARD.post }; }
// the barracks guard's attack (logic.js updateBarracksGuard; the UI shows it): a spearman's, with the forge's cards
function barracksGuardAtk(team){ return UNITS.spearman.atk + (FORGE_UNITS.has('spearman') ? upgradeAtkBonus(team) : 0); }
function upgradeAtkBonus(team){
  return (hasUpgrade(team,'forging') ? 1 : 0) + (hasUpgrade(team,'iron_casting') ? 1 : 0);
}
// The archers' own line: Fletching and Bodkin Arrow, each +1 attack and +1 range.
function archerAtkBonus(team){
  return (hasUpgrade(team,'fletching') ? 1 : 0) + (hasUpgrade(team,'bodkin_arrow') ? 1 : 0);
}
// +1 melee AND pierce armor per armor card — read live in damageEntity.
function upgradeArmorBonus(team){
  return (hasUpgrade(team,'scale_armor') ? 1 : 0) + (hasUpgrade(team,'chain_mail') ? 1 : 0);
}
// Food a farm of this team seeds/reseeds with.
function farmFoodFor(team){
  return BLDGS.FARM.food +
    (hasUpgrade(team,'horse_collar') ? 75 : 0) +
    (hasUpgrade(team,'heavy_plow') ? 125 : 0);
}
// Per-gather-cycle cooldown in ticks after this team's eco cards. Rate
// upgrades DIVIDE the cooldown (a 20% faster rate is cooldown/1.2), rounded
// to whole ticks so every lockstep peer lands on the same integer.
function gatherCooldownFor(team, resource, baseCooldown){
  let rate = 1;
  if (resource === 'wood') {
    if (hasUpgrade(team,'double_bit_axe')) rate *= 1.2;
    if (hasUpgrade(team,'bow_saw')) rate *= 1.2;
  } else if (resource === 'gold') {
    if (hasUpgrade(team,'gold_mining')) rate *= 1.15;
  }
  return rate === 1 ? baseCooldown : Math.round(baseCooldown / rate);
}
// Max HP a building of this team founds at (or converts to — see
// execUpgradeWalls): base stat plus the HP card multipliers, masonry first
// then fortified_wall (a fixed order for new buildings; existing-building
// sweeps in applyTech commute to the same result).
// AoE2 buildings gain HP with every age — House 550/750/900, Barracks
// 1200/1500/1800, Mill and camps 600/800/1000 (docs/reference). Ours were flat
// at the Dark-Age figure, so buildings got relatively WEAKER as a match ran on
// and Masonry's +10% was papering over an ageing bonus DE grants for free.
// Walls, gates, towers, farms and the Town Centre are flat in DE too, so they
// simply carry no hpAge.
function buildingMaxHpFor(team, btype){
  let b = BLDGS[btype];
  let age = (teamAge && isPlayerTeam(team)) ? (teamAge[team] || 0) : 0;
  let hp = (b.hpAge && b.hpAge[age] !== undefined) ? b.hpAge[age] : b.hp;
  if (hasUpgrade(team, 'masonry')) hp = Math.round(hp * 1.1);
  if ((btype === 'SWALL' || btype === 'SGATE' || btype === 'TOWER') && hasUpgrade(team, 'fortified_wall')) hp = Math.round(hp * 1.5);
  return hp;
}
// Top off the standing (unexhausted) farms a food card finds on arrival,
// so the upgrade isn't dead weight until the next reseed cycle.
function topUpTeamFarms(team, bonus){
  entities.forEach(f => {
    if (f.type !== 'building' || f.btype !== 'FARM' || f.team !== team || f.hp <= 0) return;   // (its own foundations only: a planted farm is nobody's — the card counts from its next planting)
    let tile = map[f.y] && map[f.y][f.x];
    if (tile && tile.t === TERRAIN.FARM && tile.res > 0) {
      tile.res += bonus;
      markMapDirty(f.x, f.y);
    }
  });
}

// ---- PER-TEAM CONTROLLERS ----
// Who drives each team: {type:'human'} (this tab or a remote peer — the
// wire mapping decides which) or {type:'ai', difficulty}. This is SIM
// state: lockstep peers must agree on it (carried in snapshots/resync and
// mixed into simChecksum). Any slot may be either type — nothing below
// assumes a fixed human/AI layout.
let teamControllers = [{type:'human'}, {type:'ai', difficulty:'standard'}];
function isAITeam(t){ return isPlayerTeam(t) && teamControllers[t] && teamControllers[t].type === 'ai'; }
function isHumanTeam(t){ return isPlayerTeam(t) && !isAITeam(t); }
// The AI drives this unit: an AI team's unit, unless a player is steering it
// in character mode (e.possessed, js/pov3d.js) — then the human rules apply.
function aiDrives(u){ return isAITeam(u.team) && !u.possessed; }
// A person sits at this seat: a human controller, or one who handed the town
// to the AI (autopilot) and is still there. Net presence only (pacing, pause,
// reclaim) — the sim never reads it, so `autopilot` is not hashed.
function seatHasPerson(t){ let c = teamControllers[t]; return !!c && (c.type === 'human' || !!c.autopilot); }
function aiProfileFor(t){
  let c = teamControllers[t];
  let base = AI_LEVELS[c && c.difficulty] || AI_LEVELS[aiDifficulty] || AI_LEVELS.standard;
  let set = AI_STATES && AI_STATES[t] && AI_STATES[t].scriptSet;   // the seat's AI script levers over it (js/aiscript.js)
  return set ? aiScriptedProfile(base, set) : base;
}

// ---- PER-TEAM AI STATE ----
// One plan-state object per AI-controlled team (null for human slots).
// Plain data: structuredClone/JSON-safe so it rides the lockstep snapshot
// ring and the save file unchanged — required for a deterministic AI under
// rollback.
let AI_STATES = null;
// One restore path for the per-team sim state above, shared by every
// deserializer (lockstep rollback restore, resync apply, save load) so the
// "non-null after restore" guarantee lives in exactly one place.
function restoreTeamState(src){
  if (src.teamControllers) teamControllers = src.teamControllers;
  AI_STATES = src.aiStates || null;
  lastTeamHit = src.lastTeamHit || null;
  teamAlliance = src.teamAlliance || null;
  defeatedTeams = src.defeatedTeams || null;
  teamAge = src.teamAge || null;
  teamTechs = src.teamTechs || null;
  if (!AI_STATES) resetAIStates();
  if (!lastTeamHit) resetLastTeamHit();
  if (!teamAlliance) resetTeamAlliance();
  if (!defeatedTeams) resetDefeatedTeams();
  if (!teamAge) resetTeamAge();
  if (!teamTechs) resetTeamTechs();
  // Cosmetic seat labels/colors are NOT part of the lockstep snapshot (never
  // hashed/captured) — rollback/resync src won't carry them, so those keep the
  // current values. A SAVE file DOES carry them (js/save.js) so a loaded MP
  // game shows the agreed names/colors; restore when present, else default so
  // teamColor()/teamName() never fault.
  if (src.teamColorMap) teamColorMap = src.teamColorMap; else if (!teamColorMap) resetTeamColorMap();
  if (src.teamNames) teamNames = src.teamNames; else if (!teamNames) resetTeamNames();
}
// The controller layout for the two match shapes that exist today. The
// single derivation point — restart, hosting transitions, and save-load
// fallbacks all route through here rather than hand-flipping slots.
function defaultControllers(mp){
  // MP humans occupy the low team slots (host=0, guest=1); any AI slots in a
  // >2-team MP match are a lobby data change (applyLobbyConfigToTeams,
  // js/lobby.js) applied right after — this default just sizes the array.
  if (mp) return Array.from({length: NUM_TEAMS}, () => ({type:'human'}));
  return Array.from({length: NUM_TEAMS}, (_, t) =>
    t === 0 ? {type:'human'} : {type:'ai', difficulty: aiDifficulty});
}
// SP 4/6/8 teams = 2v2/3v3/4v4 (the low half vs the high half);
// everything else is every-team-for-itself (identity).
function defaultAlliances(mp){
  if (!mp && NUM_TEAMS >= 4 && NUM_TEAMS % 2 === 0) return Array.from({length: NUM_TEAMS}, (_, t) => t < NUM_TEAMS / 2 ? 0 : 1);
  return Array.from({length: NUM_TEAMS}, (_, t) => t);
}
// The AI's knowledge memory (updateAIIntel, js/ai.js) — everything here is
// EARNED through the team's real vision (information parity) and carried
// across ticks, so it is sim state: hashed in the AI digest
// (js/determinism.js), snapshot/save rides AI_STATES. Shapes:
//   strengthByTeam — DENSE length-NUM_TEAMS int array (decaying memory of
//     each team's observed army power; fixed slot order, never key-iterated)
//   tcSeen/tcX/tcY/tcTeam — sticky remembered enemy TC (ghost-cleared when
//     the spot is re-sighted empty)
//   contactX/Y/Tick — sticky nearest-enemy-contact memory (feeds
//     getEnemyDirection)
//   unitCounts — DERIVED, rebuilt before every read each decision tick
//     (deliberately unhashed; must be hashed if it ever becomes carried)
function freshAIIntel(){
  return { unitCounts: {}, strength: 0,
    strengthByTeam: new Array(NUM_TEAMS).fill(0),
    tcSeen: false, tcX: 0, tcY: 0, tcTeam: null,
    contactX: -1, contactY: -1, contactTick: -1 };
}
function freshAIState(team){
  return { team, tick: 0,
    intel: freshAIIntel(), wallPlan: null, gateBuilt: false, gateTile: null,
    gatePairs: null, gatesDone: null, wallRadiusUsed: 0, wallCx: 0, wallCy: 0,   // (the ring geometry: computeAIWallRing / planAIWalls)
    lastRaidTick: null,   // the last Feudal raid (aiLaunchSquad, js/ai.js)
    // Scout bookkeeping (controlAIScouts/ensureAIScout, js/ai.js): the
    // base-survey lap progress and the retrain cooldown. Sim state read on
    // later ticks — hashed in the AI digest.
    baseSurveyed: false, surveyIdx: 0, lastScoutTrainTick: null,
    waveCount: 0, lastWaveTick: null, lastWaveGlobalTick: null,
    // The field squad (controlAIMilitary, js/ai.js): {state, x, y, raid, power, since, best, ids} or null.
    squad: null,
    // The boat detachment (aiNavy, js/ai.js): {ferry, ids, state, land, x, y, since, sent} or null.
    navy: null,
    ferryOwed: 0,       // a boat short for those waiting to cross (aiCrossing → aiEcoFund): 1 a Ferry, 2 a Barge
    lifts: [],          // ferries carrying its army over the sea (aiCrossing): {ferry, ids, state, x, y, since}
    seaRaided: false,   // an enemy boat has shot at its shore: a tower by its Dock is owed (planAIShoreTower)
    lastNavyTick: -1,   // when its last patrol of the enemy's coast put out (aiNavy)
    // The seat's AI script (js/aiscript.js): the levers its rules have set (profile keys → values) and which rules
    // have fired. Hashed (aiScriptChecksum).
    scriptSet: null, scriptDone: null,
    lead: null,         // a leader's standing order (execAILead, js/aiscript.js): {order, x, y, until, sent}
    // Size of the last launched attack (reported by tools/sim.html).
    lastWaveSize: 0,
    // Civilian-militia response window: while set (> tick), villagers are
    // fighting a small raid and the garrison bell stays suppressed.
    militiaUntil: null,
    seenWarTick: null, warNoticeTick: null, handsBusy: 0, beatenSince: null, handWait: [0, 0, 0, 0, 0], lastBaseHitTick: null, savingForAge: false, lastAgeUpTick: null,
    // Wildlife danger memory: gather tiles near a bear that mauled a
    // villager are off-limits until the stamp expires or the bear is hunted
    // (canGatherTile, js/logic.js) — a 1.2-speed bear outruns 0.8-speed
    // villagers, so avoidance (AoE2 wolf routing), not fleeing, saves them.
    dangerZones: [] };
}
function resetAIStates(){
  AI_STATES = Array.from({length: NUM_TEAMS}, (_, t) => isAITeam(t) ? freshAIState(t) : null);
}

// Last hit each team TOOK: lastTeamHit[team] = {tick,x,y,core,coreTick,coreX,coreY} | null (core*: the last villager/TC hit, kept through later ones). Sim
// state (AI garrison reactions read it on later ticks — snapshot/save it);
// the viewer-local music mood keeps using window.lastWarTick separately.
let lastTeamHit = null;
function resetLastTeamHit(){
  lastTeamHit = Array.from({length: NUM_TEAMS}, () => null);
}

// Which teams are out of the match (lost their TC / eliminated). Sim state
// like lastTeamHit; victory is decided over the alliances of the teams NOT
// in here (checkAllianceVictory, js/logic.js).
let defeatedTeams = null;
function resetDefeatedTeams(){
  defeatedTeams = Array.from({length: NUM_TEAMS}, () => false);
}
// Gaia (neutral sheep/bears), not a player team. Parked far above any
// plausible player id so team 2, 3, ... stay free for actual players —
// gaia at 2 was exactly where the 3rd player's id would have landed.
const GAIA_TEAM = 255;
// One wood palette for trees and what's cut from them (trunks, stumps, felled trees, logs carried and piled): the
// bark, and the pale cut face (a stump's top, a log's end).
const TREE_BARK = '#6e473b', TREE_CUT = '#ebd2b0';
// Real player teams only, indexed by palette slot (teamColorMap); gaia has its own color below. AoE2's eight, in its
// order: blue, red, green, yellow, cyan, purple, grey, orange (grey is a scenario's neutral faction: js/scenario.js colors),
// then pink and brown for players 9 and 10.
const PLAYER_TEAM_COLORS = ['#2266bb', '#dd3b3b', '#2e9e46', '#d8a800', '#1fa3b0', '#8a46b8', '#8d8d8d', '#e07a1f', '#e86aa6', '#8b5a2b'];
const GAIA_COLOR = '#cccc88';
// Seat -> palette-index indirection. teamColorMap[team] is an index into
// PLAYER_TEAM_COLORS, letting the pre-match lobby (js/lobby.js) give a player
// a color other than their team's default. COSMETIC ONLY: color is never read
// by the sim and never hashed in simChecksum (js/determinism.js), so the two
// lockstep peers may legitimately hold different maps with zero desync risk —
// but in practice both apply the SAME agreed map (carried in lockstep-start)
// so outlines/minimap read consistently on both screens. Never add this (or
// teamNames below) to lockstepCaptureState.
let teamColorMap = null;
function resetTeamColorMap(){ teamColorMap = Array.from({length: NUM_TEAMS}, (_, t) => t); }
function teamColorIdx(team){
  return (teamColorMap && teamColorMap[team] != null) ? teamColorMap[team] : team;
}
// Absolute lookup (team 0 default blue, team 1 default red) regardless of
// viewer, remapped through teamColorMap for lobby-chosen colors.
function teamColor(team){
  return team === GAIA_TEAM ? GAIA_COLOR : PLAYER_TEAM_COLORS[teamColorIdx(team)];
}
// Darker variant per team, for building art's shaded/shadow side — kept as
// its own hand-picked pair (not a generic darkenColor() pass) since
// building art wants a specific darker tone, not a percentage darken.
const PLAYER_TEAM_COLORS_DARK = ['#1a4488', '#993333', '#1f6e30', '#9a7800', '#147680', '#5f2f80', '#5e5e5e', '#a3550f', '#a8457a', '#5c3a1a'];
const GAIA_COLOR_DARK = '#999966';
function teamColorDark(team){
  return team === GAIA_TEAM ? GAIA_COLOR_DARK : PLAYER_TEAM_COLORS_DARK[teamColorIdx(team)];
}
// Lightened team color for accents that must POP against team-colored
// cloth (fletching feathers next to the tc cap/tunic). Viewer-only.
const _teamColorLightCache = {};
function teamColorLight(team){
  let h = teamColor(team);
  let v = _teamColorLightCache[h];
  if (v) return v;
  let r = parseInt(h.slice(1,3),16), g = parseInt(h.slice(3,5),16), b = parseInt(h.slice(5,7),16);
  v = 'rgb(' + Math.round(r+(255-r)*0.45) + ',' + Math.round(g+(255-g)*0.45) + ',' + Math.round(b+(255-b)*0.45) + ')';
  _teamColorLightCache[h] = v;
  return v;
}
// PURE, maxed-out player colors for the MINIMAP only (AoE2 does the same): a
// few-px dot on green terrain needs maximum contrast, so the map uses vivid
// primaries where the unit art uses the softer PLAYER_TEAM_COLORS above. Same
// order and same teamColorMap remap.
const PLAYER_TEAM_COLORS_MINIMAP = ['#0000ff', '#ff0000', '#00ff00', '#ffff00', '#00ffff', '#ff00ff', '#c0c0c0', '#ff8000', '#ff80c0', '#8b4513'];
function teamColorMinimap(team){
  return team === GAIA_TEAM ? GAIA_COLOR : PLAYER_TEAM_COLORS_MINIMAP[teamColorIdx(team)];
}
// Per-seat display names chosen in the lobby (js/lobby.js). teamNames[team] =
// string | null (null = no name yet / AI / empty seat). Cosmetic and viewer-
// independent — same rules as teamColorMap: never hashed, never snapshotted.
let teamNames = null;
function resetTeamNames(){ teamNames = Array.from({length: NUM_TEAMS}, () => null); }
// A seat's display label: the lobby name if set, else a stable fallback.
function teamName(team){
  let n = (teamNames && teamNames[team]) ? teamNames[team] : ('Player ' + (team + 1));
  for (const c of coSeats) if (c.team === team) n += ' & ' + (c.name || 'Player');   // (everyone playing the town)
  return n;
}
// SHARED CONTROL (multiplayer): several players, one town. A SEAT is a person (a connection); seats 0..NUM_TEAMS-1
// each own the town of the same number, and every seat past them plays another seat's town: coSeats[i] is seat
// NUM_TEAMS+i. Net bookkeeping and labels only (never hashed) — the sim reads a command's team, never who sent it.
let coSeats = [];   // [{team, name}]
let mySeat = 0;     // the person at THIS keyboard (myTeam = seatTeam(mySeat) in a multiplayer match)
function seatCount(){ return NUM_TEAMS + coSeats.length; }
function seatTeam(s){ const c = s >= NUM_TEAMS && coSeats[s - NUM_TEAMS]; return c ? c.team : s; }
function seatName(s){
  if (s >= NUM_TEAMS) return (coSeats[s - NUM_TEAMS] && coSeats[s - NUM_TEAMS].name) || ('Player ' + (s + 1));
  return (teamNames && teamNames[s]) ? teamNames[s] : ('Player ' + (s + 1));
}
// The seats playing a town: its own, then the players sharing it.
function teamSeats(team){ let out = [team]; coSeats.forEach((c, i) => { if (c.team === team) out.push(NUM_TEAMS + i); }); return out; }
// (the list as it travels: lockstep-start/-resume, saves — never trusted from the wire)
function setCoSeats(list){
  coSeats = (Array.isArray(list) ? list : []).filter(c => c && Number.isInteger(c.team) && c.team >= 0 && c.team < NUM_TEAMS)
    .map(c => ({ team: c.team, name: typeof c.name === 'string' ? c.name.slice(0, 40) : null }));
}
// Seed both at load so the very first render (single-player, before any
// restartGame) has valid maps. restartGame()/the lobby re-derive them later.
resetTeamColorMap();
resetTeamNames();

// Host-authoritative pre-match lobby state (js/lobby.js). The host writes it
// and rebroadcasts the whole thing on every change; the guest holds a mirror.
// Full-snapshot (not deltas), like lockstep-resync — payload is tiny for two
// seats and it sidesteps out-of-order partial-update bugs. null when no lobby
// is active. Shape: { seats:[{type,name,colorIdx,ready,present}], mapSize,
// speed, numTeams }.
let lobbyState = null;
// This tab's own chosen player name, restored from / persisted to
// localStorage('aoePlayerName') by the lobby. Empty string = not set yet.
let localPlayerName = '';
// Game-seconds per real second (AoE2 "1.7x speed" = 1.7 game-seconds/sec);
// all rates below are authored in real AoE2 game-seconds at 30 ticks each.
// Mutable: the main menu's Speed option sets it via setGameSpeed() (init.js).
let GAME_SPEED = 2;
// Approximate on-screen structure height (px, pre-zoom) per building type —
// footprint diamonds alone don't capture how tall a building actually
// paints, which matters for anything doing screen-space hit-testing against
// a building's visual silhouette (click-to-select in input.js, and the
// behind-a-building outline check in render.js).
const BLDG_HEIGHTS = {
  TC: 80, BARRACKS: 32, HOUSE: 26, LCAMP: 26, MCAMP: 26,
  MILL: 32, FARM: 6, TOWER: 58, PTOWER: 48, WALL: 26, GATE: 32, DOCK: 40, MONASTERY: 60
};
// FISH: a school in the sea — a water tile holding food (a fishing ship works it from beside it, as a villager a tree).
// Codes fit 3 bits (the ground art packs a tile's kind in K & 7).
const TERRAIN={GRASS:0,FOREST:1,GOLD:2,STONE:3,WATER:4,FARM:5,BERRIES:6,FISH:7};
// Sea, a school or not: what a boat floats on and a walker never treads.
function isSeaTile(t){ return t.t===TERRAIN.WATER||t.t===TERRAIN.FISH; }
// a terrain worked where it stands (trees, ore, bushes, schools) — what a click on it means to the gatherers; farms aside
function isResourceTerrain(k){ return k===TERRAIN.FOREST||k===TERRAIN.GOLD||k===TERRAIN.STONE||k===TERRAIN.BERRIES||k===TERRAIN.FISH; }
const FISH_FOOD=225;   // a school's food (AoE2's deep fish)
// A Fish Trap (AoE2's: 100 wood, 715 food, Feudal): a net a crewed Fishing Ship lays on open sea — a school of a
// player's making, then anyone's: a FISH tile marked tile.trap = 1 (SIM state: hashed, saved, snapshot), worked as a
// school is, at TRAP_RATE a school's pace. Laid over TRAP_LAY ticks: till then its res is below zero,
// what's left to lay (trapLaid: 0..1).
const TRAP_FOOD=715, TRAP_COST={w:100}, TRAP_LAY=T30(600), TRAP_RATE=2/3;
// Farms and Fish Traps are nobody's — a resource, as a berry bush is: any player's workers use them, and nothing can
// damage one (only its food runs out). A Farm is its builder's while still a foundation, never planted (to build, to
// cancel); planted it goes to gaia (plantFarm) and is anyone's to work or replant.
// A building that takes a rally point: one that trains units (a Dock too: a boat sails there empty).
function takesRally(b){ const d=BLDGS[b.btype]; return !!(d&&d.builds&&d.builds.length); }
// One entity out of the viewer's selection (it died, went inside, was deleted). The list is replaced only when it
// was in it: a picked resource (input.js selectedResource) is tied to the list it was picked with — replaced on every
// death anywhere, the pick dropped by itself.
function dropFromSelection(id){ if(selected.some(s=>s.id===id)) selected=selected.filter(s=>s.id!==id); }
// How far a boat's people shoot from it: the longest range of the archers aboard (boatArcherFire) — 0, none aboard.
// A trebuchet aboard (a Barge's): it shoots from the stopped boat — buildings, as on the land (boatTreb, js/logic.js).
function boatSieges(b){ if(isNavalUnit(b)&&b.garrison) for(const id of b.garrison){ const a=entitiesById.get(id); if(a&&a.utype==='trebuchet')return true; } return false; }
function boatReach(b){ let r=0; if(isNavalUnit(b)&&b.garrison) for(const id of b.garrison){ const a=entitiesById.get(id); if(a&&a.range>0&&a.atk>0&&a.range>r)r=a.range; } return r; }
// Hand to hand between boats: a stopped boat's soldiers without a bow fight the crew of an enemy boat lying this near
// (boatStrike, js/logic.js). boatBoards: it has such a soldier aboard.
// A hit on a crewed boat lands on someone aboard (boatDefender); its hull is only chipped, never under BOAT_HULL_KEEP of
// its hit points — the last of its people killed, it sinks (unless boarders step across: boatStrike).
// Only a trebuchet's stone holes the hull itself (sinksBoats): a crewed boat goes down with all aboard, an empty one too.
const BOAT_HULL_KEEP = 0.25;
function sinksBoats(u){ return u.utype === 'trebuchet'; }
function boatDefender(b){ let foe=null; if(isNavalUnit(b)&&b.garrison) for(const id of b.garrison){ const u=entitiesById.get(id); if(u&&u.hp>0&&(!foe||(!isArmyUnit(foe.utype)&&isArmyUnit(u.utype))))foe=u; } return foe; }   // (its soldiers first, then whoever sails it: garrison order)
const BOAT_ALONGSIDE = 0.35;   // (past the distance the two hulls keep: standRadius, js/pathfinding.js)
function boatsAlongside(a, b){ return dist(a, b) <= standRadius(a) + standRadius(b) + BOAT_ALONGSIDE; }
function boatBoards(b){ if(isNavalUnit(b)&&b.garrison) for(const id of b.garrison){ const a=entitiesById.get(id); if(a&&a.atk>0&&!(a.range>0)&&isArmyUnit(a.utype)&&isFootUnit(a.utype))return true; } return false; }   // (men on foot go over the side; a horse or a ram is cargo)
function isIndestructible(e){ return e.type==='building'&&e.btype==='FARM'; }
function farmIsFoundation(f){ return !f.complete&&!f.exhausted; }
function farmOpenTo(f,team){ return !farmIsFoundation(f)||f.team===team; }
// A farm planted by `team` (its build finished, a map's farm set down): gaia's from here; its full food — that team's
// farm cards — kept on it for the crop's drawing (f.farmMax, hashed).
function plantFarm(f,team){ if(f.btype!=='FARM')return; f.farmMax=farmFoodFor(team); f.team=GAIA_TEAM; }
// (a boat at its 'trap' order is at work — laying — though it has no task: no idle mark over it)
function layingTrap(u){ return !!(u.order&&u.order.kind==='trap'); }
function trapLaid(t){ return t.res>0?1:Math.max(0,1+t.res/TRAP_FOOD); }
// A Dock's frame: which face of its 3×3 has the shore (most land beside it; z0, x0, z1, x1 tie order), and T: its layout's
// (u along the shore, v out to sea, 0..3) → tile-local (x, z). Sim state: terrain, and land/sea never changes under a Dock.
function dockSide(x,y){
  const land=(tx,ty)=>tx>=0&&ty>=0&&tx<MAP&&ty<MAP&&map[ty]&&!isSeaTile(map[ty][tx])?1:0, n={z0:0,z1:0,x0:0,x1:0};
  for(let i=0;i<3;i++){ n.z0+=land(x+i,y-1); n.z1+=land(x+i,y+3); n.x0+=land(x-1,y+i); n.x1+=land(x+3,y+i); }
  return ['z0','x0','z1','x1'].reduce((a,b)=>n[b]>n[a]?b:a,'z0');
}
function dockFrameT(side){ return side==='z0'?(u,v)=>[u,v]:side==='z1'?(u,v)=>[3-u,3-v]:side==='x0'?(u,v)=>[v,3-u]:(u,v)=>[3-v,u]; }
// Its open water — the tiles between the hut, the walk and the head (render-buildings' DOCK_LAY), in the frame: boats
// moor in them once it stands (tilePassable), its outline and click leave them out (footParts).
const DOCK_BERTHS=[[2,0],[0,1],[2,1]];
function dockBerthTiles(b){ const T=dockFrameT(dockSide(b.x,b.y));
  return DOCK_BERTHS.map(([i,j])=>{ const q=T(i+0.5,j+0.5); return [b.x+Math.floor(q[0]), b.y+Math.floor(q[1])]; }); }
function isDockBerth(b,x,y){ return b.btype==='DOCK'&&b.complete&&dockBerthTiles(b).some(q=>q[0]===x&&q[1]===y); }
const TCOL={
  [TERRAIN.GRASS]:['#4a8c2a','#52942e','#468828','#4e9030'],
  [TERRAIN.FOREST]:['#2a5c1a','#306020','#28581a'],
  [TERRAIN.GOLD]:['#8a7a30','#928234','#7e7028'],
  [TERRAIN.STONE]:['#6a6a6a','#727272','#626262'],
  [TERRAIN.WATER]:['#4499dd','#3b90d0','#3585c5'],
  [TERRAIN.FARM]:['#8a7a50','#7e7048','#927e54'],
  [TERRAIN.BERRIES]:['#4a8c2a','#52942e'],
  [TERRAIN.FISH]:['#4499dd','#3b90d0','#3585c5']
};

const BLDGS={
  // buildTime is villager-work ticks (1 builder = 1 tick of progress per game
  // tick, 30 ticks/game-second), matching AoE2 1-villager build times.
  // armor is {m: melee, p: pierce} — see damageEntity() in logic.js.
  TC:{name:'Town Center',w:4,h:4,hp:2400,cost:{w:275,s:100},builds:['villager'],researches:['loom','wheelbarrow'],buildTime:T30(4500),range:6,atk:5,garrisonCap:15,maxArrows:10,armor:{m:3,p:5},desc:'Trains villagers, advances ages, and accepts resource drop-off. Garrison units for shelter and extra arrows.',icon:'🏰'},
  HOUSE:{name:'House',w:1,h:1,hp:550,hpAge:[550,750,900],cost:{w:25},pop:5,buildTime:T30(750),armor:{m:0,p:7},desc:'Increases population capacity by 5.',icon:'🏠'},
  LCAMP:{name:'Lumber Camp',w:1,h:1,hp:600,hpAge:[600,800,1000],cost:{w:100},drop:'wood',researches:['double_bit_axe','bow_saw'],buildTime:T30(1050),armor:{m:0,p:7},desc:'Drop site for Wood. Researches wood-gathering upgrades.',icon:'🪓'},
  MCAMP:{name:'Mining Camp',w:1,h:1,hp:600,hpAge:[600,800,1000],cost:{w:100},drop:'gold,stone',researches:['gold_mining'],buildTime:T30(1050),armor:{m:0,p:7},desc:'Drop site for Gold and Stone. Researches mining upgrades.',icon:'⛏️'},
  MILL:{name:'Mill',w:2,h:2,hp:600,hpAge:[600,800,1000],cost:{w:100},drop:'food',researches:['horse_collar','heavy_plow','auto_reseed'],buildTime:T30(1050),armor:{m:0,p:7},desc:'Drop site for Food. Lets you prepay Farm reseeds and researches farming upgrades.',icon:'🛞'},
  // isFarm buildings only turn their ORIGIN tile (x,y) into actual farmland
  // (see createBuilding in entities.js) — the extra footprint is just a
  // bigger plot of tilled ground for the crop art to fill, not extra food.
  FARM:{name:'Farm',w:2,h:2,hp:480,cost:{w:60},isFarm:true,food:175,buildTime:T30(450),armor:{m:0,p:0},desc:'Constant source of Food. Placed on flat land.',icon:'🌱'},
  BARRACKS:{name:'Barracks',w:3,h:3,hp:1200,hpAge:[1200,1500,1800],cost:{w:175},builds:['militia','spearman','archer','scout','ram'],researches:['forging','iron_casting','scale_armor','chain_mail','fletching','bodkin_arrow','ballistics','masonry','fortified_wall'],buildTime:T30(1500),armor:{m:0,p:7},desc:'Trains units and researches military, armor, and fortification upgrades. Its yard spearman strikes enemies that come within reach of the fence.',icon:'⚔️'},
  // Watch Tower doubles as a WALL BASTION here — a deliberate deviation from
  // AoE2, which never lets a tower sit inside a wall line. Because ours anchors
  // the wall, it's the strongest link: hp 2000 (above the 1800 stone wall) and
  // it also rides the fortified_wall upgrade (see UPGRADES / buildingMaxHpFor),
  // so a fully-fortified ring keeps its towers tougher than its segments.
  TOWER:{name:'Watch Tower',w:1,h:1,hp:2000,cost:{w:25,s:125},range:8,atk:5,buildTime:T30(2400),garrisonCap:5,maxArrows:5,armor:{m:1,p:7},desc:'Shoots arrows at nearby enemies and anchors walls. Garrison units for extra arrows.',icon:'🗼'},
  // Dark-age wooden bastion in the same deliberate deviation: cheap all-wood
  // lookout that anchors an early palisade ring, then upgrades IN PLACE to a
  // Watch Tower once Feudal unlocks it (see WALL_STONE_MATCH / execUpgradeWalls
  // in commands.js). No fortified_wall bonus — that tech is stone-only.
  PTOWER:{name:'Palisade Watch Tower',w:1,h:1,hp:850,cost:{w:110},range:6,atk:4,buildTime:T30(1500),garrisonCap:3,maxArrows:3,armor:{m:0,p:5},desc:'Wooden tower: shoots arrows and anchors palisade walls. Garrison units for extra arrows. Upgrades to a Watch Tower.',icon:'🗼'},
  WALL:{name:'Palisade Wall',w:1,h:1,hp:250,cost:{w:2},buildTime:T30(150),armor:{m:2,p:5},desc:'Cheap wooden barrier. Blocks attackers, but burns fast under melee.',icon:'🪵'},
  GATE:{name:'Palisade Gate',w:1,h:1,hp:400,cost:{w:30},buildTime:T30(900),armor:{m:2,p:2},desc:'Wall opening. Opens automatically for allies.',icon:'🚪'},
  // Feudal-age stone fortifications — the pre-palisade stats. A stone gate
  // only replaces stone wall segments (and palisade gate only palisades):
  // matching material keeps the consume/refund math and the art coherent.
  SWALL:{name:'Stone Wall',w:1,h:1,hp:1800,cost:{s:5},buildTime:T30(240),armor:{m:8,p:10},desc:'Heavy stone barrier. Requires the Feudal Age.',icon:'🧱'},
  SGATE:{name:'Stone Gate',w:1,h:1,hp:2750,cost:{s:30},buildTime:T30(2100),armor:{m:6,p:6},desc:'Stone wall opening. Opens automatically for allies.',icon:'🚪'},
  // Feudal-age Market. Trains Trade Carts (which shuttle to any OTHER player's
  // Market for gold, allied or enemy — see updateTradeCart in logic.js) and
  // hosts the global commodity buy/sell exchange (see marketPrices / execMarketTrade
  // in commands.js). The builds:['tradecart'] array is also what lets a Market
  // accept a rally point (execRally bails when builds is empty).
  // walkable: the market is an open-air plaza — once complete its whole
  // footprint passes units (see walkable() in pathfinding.js and the
  // isFarm/walkable skip in clearFootprintForBuild); tiles stay `occupied` so
  // nothing can be built on it.
  // AoE2 Castle (DE): 650 stone, 4800 hp, 11 pierce at range 8, armor 8/11, garrison 20, 200 s; it looses 5 arrows
  // unmanned (baseArrows: the AoE2 castle's default 4 extra), one more per garrisoned archer's worth (maxArrows).
  CASTLE:{name:'Castle',w:4,h:4,hp:4800,cost:{s:650},builds:['knight','trebuchet'],buildTime:T30(6000),range:8,atk:11,baseArrows:5,garrisonCap:20,maxArrows:21,armor:{m:8,p:11},desc:'Fortress: shoots a volley of arrows at nearby enemies and trains Knights and Trebuchets. Garrison units for more arrows. Requires the Castle Age.',icon:'🏯'},
  // AoE2's Monastery (175 wood, 2100 hp, 40 s, 0/7 armor), 3x3 here: a ribbed hall, its bell in the front wall.
  MONASTERY:{name:'Monastery',w:3,h:3,hp:2100,cost:{w:175},builds:['wizard'],researches:['enchanted_robe','swift_boots','spellbook','crystal_orb'],buildTime:T30(1200),armor:{m:0,p:7},desc:'Trains Wizards, who heal the wounded and turn enemy units to your side, and researches their upgrades. Requires the Castle Age.',icon:'⛪'},
  MARKET:{name:'Market',w:3,h:3,hp:1800,hpAge:[1800,1800,2100],cost:{w:175},builds:['tradecart'],researches:['guilds'],buildTime:T30(1500),armor:{m:0,p:7},walkable:true,desc:'Trains Trade Carts, trades resources for gold, and researches Guilds. Requires the Feudal Age.',icon:'⚖️'},
  // The Dock (AoE2 DE data: 150W, 1800 HP, 35 s, 0/7 armor, LOS 8): built ON the sea against the shore (onWater:
  // canPlace) by villagers on the land beside it; trains Fishing Ships and banks their catch (navalDrop — a villager
  // never drops at it, nor a boat anywhere else).
  DOCK:{name:'Dock',w:3,h:3,hp:1800,cost:{w:150},onWater:true,navalDrop:'food',builds:['fishingship','ferry','barge'],researches:['sails','net_mending'],buildTime:T30(1050),armor:{m:0,p:7},desc:'Built on water against the shore. Trains Boats, Ferries and Barges, takes in the catch, and researches Sails and Net Mending.',icon:'⚓'}
  // Research is distributed to the buildings that "own" each tech (AoE2-style):
  // see the `researches` arrays above — Barracks (military/armor/fortification),
  // Mill (farming), Lumber Camp (wood), Mining Camp (gold), Market (Guilds),
  // Town Center (Wheelbarrow). Age advancement stays at the TC (execResearch).
};// A reseed costs what the farm did (AoE2) — every reseed path (prepay, reactivate, AI/farmer wood) and the UI read it.
const FARM_RESEED_COST = BLDGS.FARM.cost;

// speed is tiles per game-second; trainTime/rof are ticks (30/game-second).
// rof = reload between attacks; armor = {m: melee, p: pierce}. All values
// track AoE2 Dark/Feudal-age stats.
const UNITS={
  villager:{bonuses:{building:3},name:'Villager',hp:25,atk:3,range:0,speed:0.8,rof:T30(60),armor:{m:0,p:0},cost:{f:50},trainTime:T30(750),desc:'Gathers resources and constructs structures.',icon:'🧑‍🌾'},
  militia:{bonuses:{building:2},name:'Militia',hp:40,atk:4,range:0,speed:0.9,rof:T30(60),armor:{m:0,p:1},cost:{f:60,g:20},trainTime:T30(630),desc:'Basic infantry soldier. Affordable defense.',icon:'🛡️'},
  spearman:{bonuses:{scout:15,knight:15},name:'Spearman',hp:45,atk:3,range:0,speed:1.0,rof:T30(90),armor:{m:0,p:0},cost:{f:35,w:25},trainTime:T30(660),desc:'Anti-cavalry infantry. Strong counter to scouts.',icon:'🔱'},
  archer:{bonuses:{spearman:3},name:'Archer',hp:30,atk:4,range:4,speed:0.96,rof:T30(60),armor:{m:0,p:0},cost:{w:25,g:45},trainTime:T30(1050),desc:'Ranged archer. Effective against infantry, weak to scouts.',icon:'🏹'},
  // 1.55 is the Feudal+ scout speed (free +0.35 at Feudal in AoE2) — and
  // the scout IS Feudal-gated here now (AGE_REQ), so the speed fits.
  scout:{name:'Scout Cavalry',hp:45,atk:3,range:0,speed:1.55,rof:T30(60),armor:{m:0,p:2},cost:{f:80},trainTime:T30(900),desc:'Fast light cavalry. Effective against archers and for scouting.',icon:'🏇'},
  // Castle-age heavy cavalry (AoE2-ish knight), trained at the Castle.
  knight:{name:'Knight',hp:100,atk:10,range:0,speed:1.35,rof:T30(54),armor:{m:2,p:2},cost:{f:60,g:75},trainTime:T30(900),desc:'Heavy cavalry. Devastating charges, strong armor; counter with spearmen.',icon:'🐴'},
  // Battering ram — Castle-age siege (AGE_REQ), trained at the Barracks
  // (no siege workshop building exists). NOT in MILITARY on purpose (AoE2
  // rams get no blacksmith melee/armor techs — see isArmyUnit). The tiny
  // base attack is vs UNITS; the real damage is the +40 building-class
  // bonus in damageEntity (js/logic.js) — mirrored in the AI's
  // wallBreachTicks (js/ai.js). High pierce armor makes arrow fire (4-5
  // pierce) tick for 1; melee hits it at full damage, the AoE2 counter.
  // garrisonCap: melee infantry rides inside (AoE2 garrison-rams) — protected
  // en route, each rider speeds the ram up (unitMoveSpeed, js/logic.js), and
  // riders pop out unharmed when the ram is destroyed (handleDeath).
  // bonuses.building 110: the ram IS its building bonus — tuned so one ram's
  // net DPS (~20.8 hp/s after a wall's 8 melee armor, rof 150) clearly
  // EXCEEDS a villager's repair, so sieges breach instead of bouncing (at
  // +70, two repairers stalled a ram forever — the finishing stalemate).
  // All `bonuses` tables are the AoE2 attack-bonus data read by damageEntity
  // and wallBreachTicks (js/logic.js).
  ram:{bonuses:{building:110},name:'Battering Ram',hp:175,atk:2,range:0,speed:0.5,rof:T30(150),armor:{m:-3,p:180},cost:{w:160,g:75},trainTime:T30(1080),garrisonCap:4,desc:'Siege engine. Smashes buildings; immune to arrows but helpless in melee. Garrison infantry to ride protected and speed it up.',icon:'🐏'},
  // Trebuchet (AoC table: 150 hp, 200 attack +250 vs buildings, range 16, reload 10 s, 0.8 speed, 200W 200G, 50 s): trained
  // at the Castle. It moves packed and shoots set up (TREB_SETUP ticks each way: e.setup, js/logic.js); nothing inside
  // minRange (AoE2 4). Packed armor; a wood vehicle (never auto-engages or retaliates — it shoots what it's sent at).
  // acc: its accuracy at a unit (AoC 15%; a ranged unit's default 80%, spawnProjectile) — a building it always hits.
  // bonuses.building 30 (AoE2's is 250): tuned to a ram's work on a building — ~223 a stone after a house's 7 pierce
  // armor, one every 10 s: ~22 hp/s, the ram's 112 every 5. Its edge is its reach, not its damage: at AoE2's 450 a
  // stone, an age early, two or three levelled a town from beyond every defence's range.
  trebuchet:{bonuses:{building:30},name:'Trebuchet',hp:150,atk:200,range:16,minRange:4,acc:0.15,speed:0.8,rof:T30(300),armor:{m:2,p:8},cost:{w:200,g:200},trainTime:T30(1500),desc:'Heavy siege engine. Hurls stones at buildings from far away. Packs up to move and sets up to shoot; helpless up close.',icon:'🪨'},
  // Wild predator (AoE2 wolf logic, bear body): gaia team, lurks in the
  // wild, charges any player unit that wanders into its territory, then
  // returns to its den area when the prey escapes. Stronger than an AoE2
  // wolf (45hp/7atk vs 25/3) so a lone villager should run, but a couple
  // of militia put it down without drama.
  bear:{name:'Bear',hp:45,atk:7,range:0,speed:1.2,rof:T30(60),armor:{m:1,p:0},cost:{f:0},trainTime:T30(0),desc:'Wild animal. Attacks anyone who wanders too close.',icon:'🐻'},
  // The map's hazard: asleep at the centre; woken, its breath (updateDragonBehavior) burns everything in a cone.
  // It can't be killed — a killing blow knocks it out to sleep it off (damageEntity). A place to steer round.
  seadragon:{name:'Sea Dragon',hp:800,atk:12,range:0,speed:1.0,rof:T30(150),armor:{m:2,p:3},cost:{f:0},trainTime:T30(0),desc:'Sleeps coiled in the middle of the sea — a boat that comes near wakes it, and it blows a jet of water at whatever it can reach. It cannot be killed: beaten down it only sleeps it off, healing. On its own it never leaves the water. Bring it a sheep by boat: it takes the sheep and the boat, and is yours to command for a while, over land too.',icon:'🐉'},
  dragon:{name:'Dragon',hp:800,atk:14,range:0,speed:1.0,rof:T30(75),armor:{m:2,p:3},bonuses:{building:24},cost:{f:0},trainTime:T30(0),desc:'Sleeps at the heart of the map — wake it and it breathes fire on everything near. It cannot be killed: beat it down and it only sleeps it off, healing. Keep away.',icon:'🐉'},
  sheep:{name:'Sheep',hp:7,atk:0,range:0,speed:0.7,rof:T30(60),armor:{m:0,p:0},cost:{f:0},trainTime:T30(0),food:100,desc:'Provides Food when harvested.',icon:'🐑'},
  sheep_carcass:{name:'Sheep Carcass',hp:100,atk:0,range:0,speed:0.0,rof:T30(60),armor:{m:0,p:0},cost:{f:0},trainTime:T30(0),desc:'Provides Food when harvested.',icon:'🍖'},
  // Trade Cart — Feudal (AGE_REQ), trained at the Market. Unarmed and
  // defenceless: it shuttles between its home Market and another player's
  // Market, delivering gold scaled by the distance between them (see
  // updateTradeCart in logic.js). Costs 1 pop like any unit.
  // Fishing Ship (AoE2 DE data: 75W, 50 HP, 1/1 armor, speed 1.26, LOS 5, 40 s): works the schools (TERRAIN.FISH) from
  // beside them and banks at a Dock (carryMax 15). Cost and train time a third of AoE2's: its crew is a 50-food villager. It floats: the sea is its ground (isNavalUnit, js/pathfinding.js).
  fishingship:{name:'Boat',hp:50,atk:0,range:0,speed:1.26,rof:T30(60),armor:{m:1,p:1},cost:{w:25},trainTime:T30(400),naval:true,carryMax:15,garrisonCap:2,desc:'Launched empty: a villager crews it alone and fishes, bringing the catch back to a Dock; or two soldiers on foot ride it along the coast (archers shoot from it when it stops).',icon:'⛵'},
  // Ferry (AoE2 DE Transport Ship: 125W, 100 HP, 4/8 armor, 5 aboard): carries five on foot; rowed by those aboard (no
  // crew of its own: empty, it waits as a boat does) till Sails. No pop of its own: its people carry theirs.
  ferry:{name:'Ferry',hp:100,atk:0,range:0,speed:1.26,rof:T30(60),armor:{m:4,p:8},cost:{w:125},trainTime:T30(1380),naval:true,garrisonCap:5,transport:true,desc:'Carries five on foot — people, or sheep — across the water, rowed by those aboard (sailed after Sails). Tap the shore to put them ashore; archers aboard shoot when it stops.',icon:'⛵'},
  barge:{name:'Barge',hp:220,atk:0,range:0,speed:1.05,rof:T30(60),armor:{m:4,p:8},cost:{w:225},trainTime:T30(1800),naval:true,garrisonCap:10,transport:true,desc:'A landing barge under sail: carries anything of the land across the water — horses, carts, rams, trebuchets. Ten places: a trebuchet or a ram takes four, a cart two. It lowers its ramp at the shore: they go aboard and ashore over it, one at a time. Tap the shore to put them ashore.',icon:'⛵'},
  // AoE2's Monk (100 gold, 30 hp, speed 0.7, 51 s): unarmed; heals its side's wounded (updateWizard, js/logic.js) a hit
  // point every WIZARD_HEAL_EVERY ticks (2.5 a second), from WIZARD_REACH tiles off; converts an enemy (WIZARD_CAST).
  wizard:{name:'Wizard',hp:30,atk:0,range:0,speed:0.7,rof:T30(60),armor:{m:0,p:0},cost:{g:100},trainTime:T30(1530),desc:'Unarmed. Heals wounded units nearby. Sent at an enemy unit, he turns it to your side after a few seconds of magic, then must gather his power before the next. Not buildings, engines, carts or boats. Several together can tame the dragon.',icon:'🧙'},
  tradecart:{name:'Trade Cart',hp:70,atk:0,range:0,speed:1.0,rof:T30(60),armor:{m:0,p:0},cost:{w:100,g:50},trainTime:T30(1530),desc:'Earns gold trading between your Market and another player’s. Farther Markets pay more.',icon:'🛒'}
};

// ---- Unit classification: THE one place a new unit type gets sorted.
// Each predicate below names ONE semantic (auto-engage, retaliation, death
// FX, guard eligibility); the sites read the predicates — never re-spell
// inline utype lists.
const HARMLESS_ANIMALS = new Set(['sheep', 'sheep_carcass']); // never fight back, no death cry
const WOOD_VEHICLES = new Set(['ram', 'tradecart', 'trebuchet']);          // timber rigs: collapse sound, wreck corpse, no blood, never retaliate
function isHarmlessAnimal(u){ return HARMLESS_ANIMALS.has(u.utype); }
// Gaia hunters with their own leashed behaviour (bear, dragon, sea dragon): not soldiers, no pop, no stance.
function isWildPredator(u){ return u.utype === 'bear' || u.utype === 'dragon' || u.utype === 'seadragon'; }
// The map's one great beast (the dragon; on Islands the sea dragon): never killed, only beaten into sleep; never picked a fight with unasked.
function isLairBeast(u){ return u.utype === 'dragon' || u.utype === 'seadragon'; }
// What a wizard can heal: a wounded creature of its own side, out in the open — nothing of timber (AoE2: repaired instead).
const WIZARD_REACH = 4, WIZARD_SIGHT = 7, WIZARD_HEAL_EVERY = T30(12);   // (WIZARD_SIGHT: how far off an idle one goes to help)
function canHeal(w, u){ return !!u && !carriedRelic(w) && u !== w && u.type === 'unit' && u.hp > 0 && u.hp < u.maxHp && !u.garrisonedIn && isPlayerTeam(u.team) && sameSide(u.team, w.team)
  && !isWoodVehicle(u) && !isNavalUnit(u) && !isHarmlessAnimal(u); }
// Converting (AoE2's Monk: 4-10 s by chance, a 62 s recharge; ours a fixed time): WIZARD_CAST ticks unbroken within
// wizardCastReach of him, then wizardRecharge before the next.
const WIZARD_CAST_REACH = 6, WIZARD_CAST = T30(180), WIZARD_RECHARGE = T30(1800);
function wizardCastReach(team){ return WIZARD_CAST_REACH + (hasUpgrade(team, 'crystal_orb') ? 3 : 0); }
function wizardRecharge(team){ return hasUpgrade(team, 'spellbook') ? Math.round(WIZARD_RECHARGE / 2) : WIZARD_RECHARGE; }
// The dragon too, wild and on the ground: the magic of all of a side's wizards on it adds up (castPower) to TAME_POWER —
// it wakes, and fights them — and it is theirs for DRAGON_TAME (js/wildlife.js), while one of them lives.
const TAME_POWER = T30(2400);
function canTame(u){ return u.utype === 'dragon' && u.team === GAIA_TEAM && u.hp > 0 && !u.spent && !dragonAloft(u) && tick >= (u.tameReadyAt || 0); }
function castersOn(w, t){ return entities.filter(o => o.castT > 0 && o.healId === t.id && sameSide(o.team, w.team)); }
// How far along a wizard's magic is, 0..1 (his bar and his card)
function castShare(w){ const t = entitiesById.get(w.healId); return !t ? 0 : Math.min(1, t.utype === 'dragon' ? castersOn(w, t).reduce((n, o) => n + o.castT, 0) / TAME_POWER : w.castT / WIZARD_CAST); }
function canConvert(w, u){ return carriedRelic(w) ? false : !!u && canTame(u) || !!u && u.type === 'unit' && u.hp > 0 && !u.garrisonedIn && isPlayerTeam(u.team) && !sameSide(u.team, w.team)
  && !isWoodVehicle(u) && !isNavalUnit(u) && !isHarmlessAnimal(u) && !isWildPredator(u); }
function isWoodVehicle(u){ return WOOD_VEHICLES.has(u.utype); }
// Afloat: the sea is its ground, the land its wall (tilePassable). A unit, or a walker stand-in ({team, naval}).
function isNavalUnit(u){ return !!u && (u.naval === true || !!(UNITS[u.utype] && UNITS[u.utype].naval)); }
// A boat that takes people aboard (its garrisonCap): the Fishing Ship (its crew) and the Ferry (passengers).
function isCarrierBoat(u){ return isNavalUnit(u) && !!(UNITS[u.utype] && UNITS[u.utype].garrisonCap); }
// Works, never fights: the villager and its fleet counterpart.
function isWorkerUnit(u){ return u.utype === 'villager' || u.utype === 'fishingship'; }
// A boat with nobody aboard: launched empty, it sails where its owner sends it (as a sheep is driven) but can't fish or
// bank, sees only the water round it (BOAT_EMPTY_LOS), and is anyone's to board (boatOpenTo) — an own boat called for puts in for its boarder (pathToBoard).
// Is this villager on its way to SHELTER — walking to a building to hide in? One walking to board a boat (or a ram)
// is at work: the bell's all-clear and the AI's shelter pass leave it be.
function shelterBound(v){ if(v.task!=='garrison')return false; const g=entitiesById.get(v.garrisonTarget); return !!g&&g.type==='building'; }
const BOAT_EMPTY_LOS = 2;
function isCrewlessBoat(u){ return isNavalUnit(u) && !(u.garrison && u.garrison.length); }
// Whose a boat is to board: its own team's — and, with nobody aboard, anyone's (the first aboard takes it: enterGarrison).
// Who may go aboard: a Fishing Ship takes those on foot (one to fish or to ride) and sheep; a Ferry, the same; a
// Barge, anything that goes by land — horse, cart, ram, a packed trebuchet (AoE2's Transport Ship).
function boardsBoat(b, u){ return b.utype === 'barge' ? u.type === 'unit' && !isNavalUnit(u) && !isWildPredator(u) && u.utype !== 'sheep_carcass' : isFootUnit(u.utype) || u.utype === 'sheep'; }
// What the heavy take of a Barge's ten places — an engine fills its deck's width: two of them, and two more on foot or
// horse, fill it (bargeStow, render-units.js).
const BARGE_SEATS = { trebuchet: 4, ram: 4, tradecart: 2 };
// A boat that carries others over the water and lands them (the Ferry, the Barge) — not the Fishing Ship (its crew).
// A Barge's hull overhangs its tile by most of another: it keeps a tile clear of what stands on the shore (hullClear, js/pathfinding.js).
// (__hullAny: a sim experiment's switch, set on every peer or none)
function isWideHull(u){ return !!u && u.utype === 'barge' && !window.__hullAny; }
function isTransportBoat(u){ return !!(u && UNITS[u.utype] && UNITS[u.utype].transport); }
function boatOpenTo(b, team){ return isCarrierBoat(b) && (b.team === team || isCrewlessBoat(b)); }
// Who rows it: the one aboard (any unit on foot); only a villager fishes — a soldier aboard is carried, not crew at the net.
function boatCrewOf(u){ return isNavalUnit(u) && u.garrison && u.garrison.length ? entitiesById.get(u.garrison[0]) || null : null; }
function boatFishes(u){ const c = boatCrewOf(u); return u.utype === 'fishingship' && !!c && c.utype === 'villager'; }   // (a ferry never: it only carries)
// A SOLDIER fights on its own initiative — auto-engages, answers a sieged
// ally's call. Not a villager (works), not an animal (bears run their own
// leashed aggro), not a wizard (heals), not a vehicle (carts are unarmed; rams strike only what
// they're ordered onto), not a boat (those aboard fight from it: a ferry called to a sieged building's defence took
// a target it could never act on).
function isSoldierUnit(u){
  return u.type === 'unit' && !isWorkerUnit(u) && u.utype !== 'wizard' && !isWildPredator(u)
    && !isHarmlessAnimal(u) && !isWoodVehicle(u) && !isNavalUnit(u);
}
// Who may ride inside a ram: soldiers on foot (militia, spearmen, archers) — not villagers (AoE2), not cavalry.
function canRideRam(u){ return u.type === 'unit' && u.utype !== 'villager' && isFootUnit(u.utype); }
// Mid-tactical-retreat (retreatUntil stamp, js/ai.js aiRetreatUnit): the unit
// is running home and must not be re-engaged by retaliation/auto-acquire or
// re-dispatched by any AI pass. THE one predicate — the raw `retreatUntil >
// tick` comparison must not be re-spelled at call sites.
function isRetreatingUnit(u){ return u.retreatUntil > tick; }
// AI pacing, authored against the AoE2-rate economy (30 ticks per
// game-second; villager trains in 25 game-s, militia in 21 game-s).
// AoE2-style attack plan: the first strike comes no earlier than attackTick,
// then attacks repeat with at least waveCooldown between launches. The army
// TRAINED is economy-driven (aiWaveSize → aiArmyTarget, js/ai.js): a fraction
// (armyPerVil) of the villagers past a small base (armyEcoFloor), floored at
// attackSize and capped at armyCap, raised by a deep bank (the AoE2 AI always
// spends) up to armyMax — easy's ceiling, so a slow game never ends in a horde. Difficulty shapes the ATTACK as AoE2 does (sn-minimum/
// maximum-attack-group-size 4/10 and sn-percent-attack-soldiers 75, scaled
// x0.5 easy / x0.75 medium / x1 hard): attackSize, waveCap — the size of one
// attack group (a wave launches one; reinforcements join a group at a time) —
// and commitPercent, the share of the army the field squad grows to.
// Parity rule: no free resources at any difficulty —
// the AI plays with exactly the tools a human has.
// ONE base profile; a difficulty is BASE plus the handful of knobs that
// actually scale. Three full copies is how `standard` silently drifted on 20
// knobs (economy, production, attack timing) while easy and hard were retuned
// together — divergence is now impossible by construction, because anything
// absent from an override IS the shared value. Per DE (§2 + the time-multiplier
// correction) only aggression, reaction and the AI time multiplier scale;
// maxVils/wallRadius/wallAge/maxTowers/ageUp* are our deliberate additions.
const AI_BASE = {
  queueLimit: 3,
  houseBuffer: 3,
  buildersPerBuilding: 2,
  maxBarracks: 2,
  barracksVil: 7,
  civilianMilitia: 10,
  armyEcoFloor: 8,
  waveCooldown: T30(1500),
  attackTick: T30(3600),
  armyReserve: 6,
  attacksVillagers: true,   // AoE2 (CPSB): computer players on Easiest/Easy never take on villagers
  ramWoodReserve: 99,
  militaryFoodReserve: 120,
  dropSites: true,
  walls: true,
  wallVils: 8,
  attackAdvantage: 0.9,
  maxTradeCarts: 8,
  marketVil: 10,
  dockVil: 12,              // a Dock once the town has this many villagers (and fish in reach)
  maxFishingShips: 5,
  wizards: 2,               // healers kept once in the Castle Age (planAIWizards); 0: no Monastery
  townCenters: 1,           // 2: a second Town Center in the Castle Age (planAISecondTC)
  stoneForts: true,         // a Castle (its trebuchets and knights) and stone walls; without: palisades only
  navy: 1,                  // its boats in a fight (aiNavy): 0 none; 1 archers aboard a ferry — the shore's defence, a raid by sea; 2 a landing beside its attack's objective too
  ecoRatios: {forage:4,chop:4,mine_gold:4,mine_stone:1},
  farmShare: 4,
  targetFarms: 4,
  allyJoinWindow: T30(900),
  allyJoinFactor: 0.6,
  maxAge: 2,
  ageSurgeWindow: T30(3600),
  ageSurgeFactor: 0.6,
};
const AI_LEVELS = {
  easy: { ...AI_BASE, stoneForts:false, navy:0, wizards:1, aiTimeMult:2, name:'Easy', reactSec:2.5, apm:15, decisionInterval:T30(300), maxVils:25, attackSize:2, waveCap:5, armyCap:8, armyMax:15, civilianMilitia:4, commitPercent:38, armyPerVil:0.3, attacksVillagers:false, wallRadius:4, wallAge:2, maxTowers:1, ageUpVils:[0,18,24], ageUpTick:[0,T30(21600),T30(63000)] },
  standard: { ...AI_BASE, aiTimeMult:1.33, name:'Medium', reactSec:1.5, apm:26, decisionInterval:T30(180), maxVils:40, attackSize:3, waveCap:8, armyCap:12, commitPercent:56, armyPerVil:0.6, wallRadius:6, wallAge:2, maxTowers:1, ageUpVils:[0,20,28], ageUpTick:[0,T30(12600),T30(27000)] },
  hard: { ...AI_BASE, navy:2, townCenters:2, aiTimeMult:1, name:'Hard', reactSec:0.8, apm:50, decisionInterval:T30(120), maxVils:60, attackSize:4, waveCap:10, armyCap:24, commitPercent:75, armyPerVil:0.9, wallRadius:7, wallAge:2, maxTowers:2, ageUpVils:[0,21,30], ageUpTick:[0,T30(9000),T30(19800)] },
};
// The AI's human limits are REAL time, so a faster game speed never makes it a faster opponent: it reacts to being hit
// after reactSec real seconds, and its planning keeps the real-time pace it has at 2x. (GAME_SPEED is
// peer-synced and rides the snapshots: lockstep-safe.)
function aiReactTicks(team){ return Math.max(1, Math.round(aiProfileFor(team).reactSec*TPS*GAME_SPEED)); }
// Ticks one order takes its hands: `apm` orders a real minute (aiHand, js/ai.js).
function aiHandTicks(team){ return Math.max(1, Math.round(60*TPS*GAME_SPEED/aiProfileFor(team).apm)); }
function aiPace(ticks){ return Math.max(1, Math.round(ticks*GAME_SPEED/2)); }




// Cosmetic-only RNG (particles, audio variation). Anything the SIM reads on
// a later tick must use simRandom/simRandInt below instead — the lockstep
// peers must agree on all sim randomness. DET.strict (js/determinism.js)
// traps Math.random inside the sim tick to enforce this; cosmetic helpers
// that legitimately run DURING the tick (particle/sound spawns from combat)
// use this load-time captured reference to stay exempt from the trap.
const cosmeticRandom = Math.random.bind(Math);
function randInt(min,max){
  return Math.floor(cosmeticRandom()*(max-min+1))+min;
}

// ---- Seeded sim PRNG (mulberry32) ----
// simRngState is SIM STATE: checksummed (simChecksum) and, once lockstep
// lands, saved/restored with snapshots. Both peers seed from the shared
// matchSeed before any sim randomness (incl. map gen) runs.
let simRngState = 1;
let matchSeed = 1;
function seedSimRng(seed){ simRngState = seed >>> 0; }
function simRandom(){
  simRngState = (simRngState + 0x6D2B79F5) | 0;
  let t = Math.imul(simRngState ^ (simRngState >>> 15), 1 | simRngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function simRandInt(min,max){
  return Math.floor(simRandom()*(max-min+1))+min;
}
// ---- Deterministic trig for SIM code ----
// Math.sin/cos/atan2 are implementation-defined per JS engine (each browser
// ships its own libm), so two lockstep peers on different browsers can
// disagree in the last bits and desync. Sim code uses these polynomial
// approximations instead — built only from +,-,*,/ and % (IEEE-exact, so
// identical on every engine). Accuracy ~1e-7 rad (sin/cos) / ~1e-5 (atan2):
// far more than the placement/scatter math needs. Render code should keep
// using Math.sin/cos — it's faster and cosmetic.
const SIM_PI = Math.PI, SIM_2PI = Math.PI * 2, SIM_HALF_PI = Math.PI / 2;
function simSin(x){
  x = x % SIM_2PI;
  if (x > SIM_PI) x -= SIM_2PI; else if (x < -SIM_PI) x += SIM_2PI;
  if (x > SIM_HALF_PI) x = SIM_PI - x; else if (x < -SIM_HALF_PI) x = -SIM_PI - x;
  const x2 = x * x;
  // Taylor degree-9 on [-PI/2, PI/2]
  return x * (1 + x2 * (-1/6 + x2 * (1/120 + x2 * (-1/5040 + x2 / 362880))));
}
function simCos(x){ return simSin(x + SIM_HALF_PI); }
// Math.hypot is spec'd as an "implementation-dependent approximation" (NOT
// correctly-rounded like Math.sqrt), so it differs in the last bits between
// JS engines — same desync class as sin/cos/atan2. Sim code uses this instead:
// Math.sqrt IS IEEE-754 correctly-rounded, so identical on every engine.
function simHypot(dx, dy){ return Math.sqrt(dx * dx + dy * dy); }
function simAtan2(y, x){
  if (x === 0 && y === 0) return 0;
  const ax = x < 0 ? -x : x, ay = y < 0 ? -y : y;
  // atan on [0,1] via minimax polynomial, then octant unfolding
  const z = ay > ax ? ax / ay : ay / ax;
  const z2 = z * z;
  let a = z * (0.9998660 + z2 * (-0.3302995 + z2 * (0.1801410 + z2 * (-0.0851330 + z2 * 0.0208351))));
  if (ay > ax) a = SIM_HALF_PI - a;
  if (x < 0) a = SIM_PI - a;
  return y < 0 ? -a : a;
}

// Establish the seed for a fresh match. Host/single-player draws a random
// one; a guest (or a replay) passes the agreed seed in. Must run before
// setMapSize()/genMap() — they consume sim randomness.
function newMatchSeed(seed){
  matchSeed = (seed == null ? Math.random()*0x100000000 : seed) >>> 0;
  seedSimRng(matchSeed);
  if (typeof detStartLog === 'function' && DET.log) detStartLog(matchSeed, { mapSize: MAP, speed: GAME_SPEED });
  return matchSeed;
}

// Corpse decay timeline (game-time ms, AoE2-style): fresh body until
// CORPSE_SKEL, then bones, fading out over the last 3s before CORPSE_LIFE (pruned
// in render() and loop.js); CORPSE_MAX caps how many lie about at once (logic.js).
// See drawCorpse() in render-units.js.
const CORPSE_SKEL=12000, CORPSE_LIFE=45000, CORPSE_MAX=200;
// Viewer-only: game seconds on the sim's own clock (the drawn tick plus the frame's fraction of the next) — what
// sim-paced cosmetics step by, so they keep up with the sim at any speed and stop when it pauses.
function simFrac(){ return (typeof accumulator !== 'undefined' && typeof timeStep !== 'undefined' && timeStep > 0) ? Math.min(1, accumulator / timeStep) : 0; }
function simClock(){ return (tick + simFrac()) / TPS; }
// Game seconds since the last call for clock holder S (S[k]); 0 on the first, never negative (a rollback), ≤ 2 (a load)
// The art's clock in ms (viewer-only): sim time at the pace the art's timings were authored for — real ms at the
// default 2× speed. Faster with the game, still when it pauses, never ahead of what the sim has run.
const ART_SPEED = 2;
function artNow(){ return simClock() * 1000 / ART_SPEED; }
// A unit thrown by a blow (viewer-only; the sim has it set down at once, and never reads this): where the views draw it
// meanwhile — on its way from where it was, fast at first and settling, over THROWN_MS of the art's clock.
// thrownOffset: what to add to where it is, or null.
const THROWN_MS = 500, _thrown = new Map();
function unitThrown(o, fx, fy){ _thrown.set(o.id, { dx: fx - o.x, dy: fy - o.y, t: artNow() }); }
function thrownOffset(e){ const h = _thrown.get(e.id); if (!h) return null; const u = Math.max(0, (artNow() - h.t) / THROWN_MS);   // (thrown within a tick: the drawn clock a part of a tick behind)
  if (u >= 1 || artNow() < h.t - 1000) { _thrown.delete(e.id); return null; } const k = (1 - u) * (1 - u); return [h.dx * k, h.dy * k]; }
function simDt(S, k){ const n = simClock(), d = S[k] == null ? 0 : Math.min(2, Math.max(0, n - S[k])); S[k] = n; return d; }
// A corpse's age in game-time ms: sim ticks since its death plus the drawn part of the next (decay follows the game's
// speed and pauses with it; saves and resyncs carry deathTick as is). Viewer-only: never read by the sim. A lab pins an
// age with c.ageMs.
function corpseAge(c){
  if (c.ageMs !== undefined) return c.ageMs;
  return Math.max(0, (tick - (c.deathTick || 0) + simFrac()) * 1000 / TPS);
}
// Arrows that landed stay stuck where they hit — the ground (a miss), a unit's body (riding with it; they drop where
// it falls), a building's wall — then fade. Cosmetic like corpses: the sim never reads them; keyed by the projectile's
// id, so a lockstep rollback replaying the impact doesn't stick it twice. At most STUCK_PER_HOST in any one target.
const STUCK_ARROWS=false; // off for now (the feature is complete: flip to bring it back)
const STUCK_LIFE=20000, STUCK_FADE=3000, STUCK_MAX=200, STUCK_PER_HOST=5;
let stuckArrows=[];
function stickArrow(p, host){
  if (!STUCK_ARROWS || window.__headlessSim || stuckArrows.some(a => a.pid === p.id)) return;
  if (p.attackerSnap && p.attackerSnap.utype === 'trebuchet') return;   // (a stone shatters: shotLanded)
  let gx=p.tx-p.startX, gy=p.ty-p.startY, gl=Math.sqrt(gx*gx+gy*gy)||1, sn=p.attackerSnap;
  let a={ type:'stuckArrow', pid:p.id, team:-1, dx:gx/gl, dy:gy/gl, t:artNow(), x:p.tx, y:p.ty, h:0, hostId:null, ox:0, oy:0,
    tilt:0.45+cosmeticRandom()*0.35, fl:(sn && sn.utype==='archer' && hasUpgrade(sn.team,'fletching')) ? sn.team : null };
  if (host) {
    a.hostId=host.id;
    if (host.type==='building') { [a.x, a.y]=shotFace(p.startX, p.startY, host); a.h=8+cosmeticRandom()*16; }   // on the wall facing the shot
    else { a.ox=(cosmeticRandom()-0.5)*0.22; a.oy=(cosmeticRandom()-0.5)*0.22; a.x=host.x+a.ox; a.y=host.y+a.oy; a.h=5+cosmeticRandom()*6; }
    let mine=stuckArrows.filter(s => s.hostId===host.id); if (mine.length>=STUCK_PER_HOST) stuckArrows.splice(stuckArrows.indexOf(mine[0]),1);
  }
  stuckArrows.push(a); if (stuckArrows.length>STUCK_MAX) stuckArrows.shift();
}
// Where a shot from (fx, fy) meets building b: the edge of its footprint facing the shooter (viewer-side: the sim aims
// at x + w/2, its corner-coordinate middle; in sim coordinates a tile's centre is whole, the footprint x − ½ … x + w − ½)
function shotFace(fx, fy, b){
  const w = b.w || BLDGS[b.btype].w, h = b.h || BLDGS[b.btype].h, cx = b.x + w / 2 - 0.5, cy = b.y + h / 2 - 0.5;
  const l = Math.hypot(cx - fx, cy - fy) || 1, dx = (cx - fx) / l, dy = (cy - fy) / l, k = Math.min(w / 2 / Math.max(1e-6, Math.abs(dx)), h / 2 / Math.max(1e-6, Math.abs(dy)));
  return [cx - dx * k, cy - dy * k];
}
// A shot lands (js/loop.js; host: what it struck, or null — a miss): what the eye and ear get. Cosmetic, as stickArrow:
// particles and sound (both silent in a rollback's replay), never sim state.
function shotLanded(p, host){
  if (window.__headlessSim) return;
  if (p.attackerSnap && p.attackerSnap.utype === 'trebuchet') stoneLanded(p, host);
  else if (!host) spawnParticles(p.tx, p.ty, '#b9a88c', 3, 0.015, 1);   // an arrow in the dirt: a puff
  stickArrow(p, host);
}
// A trebuchet's stone strikes: a ring of dust thrown out along the ground, a cloud rolling up slow, the stone breaking
// into shards (and, on a building, chips of it: stone or timber) that arc out and bounce; a crash, the ground shaking
function stoneLanded(p, host){
  if (window.__resim) return;
  const b = host && host.type === 'building' ? BLDGS[host.btype] : null, [x, y] = b ? shotFace(p.startX, p.startY, host) : [p.tx, p.ty];
  const chip = b ? ((b.cost || {}).s ? '#a49d90' : '#8a6a44') : '#8f8a80';   // (built of stone: its cost has stone)
  particles.push({ type: 'ring', x, y, z: 0, vx: 0, vy: 0, vz: 0, gravity: 0, drag: 1, life: 16, maxLife: 16, size: b ? 1.6 : 1.25, color: '#f1e9d6' });
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2 + cosmeticRandom() * 0.4, sp = 0.015 + cosmeticRandom() * 0.025, life = randInt(45, 80);
    particles.push({ type: 'puff', x: x + Math.cos(a) * 0.15, y: y + Math.sin(a) * 0.15, z: 0.05 + cosmeticRandom() * 0.35, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: 0.004 + cosmeticRandom() * 0.008,
      gravity: 0.0002, drag: 0.93, life, maxLife: life, size: 5 + cosmeticRandom() * 4, color: cosmeticRandom() < 0.5 ? '#e0d2b0' : '#c8b590' }); }
  for (let i = 0; i < 14; i++) { const a = cosmeticRandom() * Math.PI * 2, sp = 0.025 + cosmeticRandom() * 0.06, life = randInt(40, 65);
    particles.push({ type: 'chunk', x, y, z: 0.2 + cosmeticRandom() * 0.3, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: 0.035 + cosmeticRandom() * 0.05, gravity: 0.005, drag: 0.98,
      life, maxLife: life, size: 1.8 + cosmeticRandom() * 2.2, color: i < 6 ? '#8f8a80' : chip, spin: cosmeticRandom() * 6, vspin: (cosmeticRandom() - 0.5) * 0.6 }); }
  if (window.playSound) window.playSound('stone_hit', x, y);
  if (window.shakeView) window.shakeView(x, y, b ? 3 : 2.2);
}
// Once per frame (either view): drop the faded, ride the hosts, and let a dead host's arrows fall where it lay.
// Returns each live arrow's opacity (1, then fading out) in a.alpha; a.hidden while its host is garrisoned.
function tendStuckArrows(){
  let now=artNow();
  stuckArrows=stuckArrows.filter(a => now-a.t < STUCK_LIFE+STUCK_FADE);
  for (let a of stuckArrows) {
    let age=now-a.t; a.alpha=age<STUCK_LIFE ? 1 : 1-(age-STUCK_LIFE)/STUCK_FADE; a.hidden=false;
    if (a.hostId==null) continue;
    let h=entitiesById.get(a.hostId);
    if (!h || h.hp<=0) { a.hostId=null; a.h=Math.min(a.h,1.5); continue; }       // its host fell: on the ground where it lay
    if (h.type==='unit') { if (h.garrisonedIn) a.hidden=true; a.x=h.x+a.ox; a.y=h.y+a.oy; }
  }
}

// ---- GAME STATE ----
let map=[], entities=[], entitiesById=new Map(), corpses=[], selected=[], camX=0, camY=0, tick=0;

// Zoom in/out while keeping the world point under screen point (sx,sy) fixed
// in place — used by both wheel zoom (desktop) and pinch zoom (mobile).
function setZoomAroundPoint(newZoom, sx, sy){
  newZoom = Math.max(window.wideZoom ? 0.1 : ZOOM_MIN, Math.min(ZOOM_MAX, newZoom));   // (wideZoom: a replay's watcher may see the whole map)
  if(newZoom === ZOOM) return;
  // THE shared anchor (zoomAnchor, js/iso.js) — mixing rounded/unrounded
  // centers drifts the zoom focal point sub-pixel.
  const {ax, ay} = zoomAnchor();
  let isoX = ax + (sx - ax)/ZOOM - W/2 + camX;
  let isoY = ay + (sy - ay)/ZOOM - (H/2 + topH) + camY;
  ZOOM = newZoom;
  camX = isoX - (ax + (sx - ax)/ZOOM - W/2);
  camY = isoY - (ay + (sy - ay)/ZOOM - (H/2 + topH));
  window.cameraFollowId = null;
}

// Indexed by team (0 = host/single-player, 1 = guest/AI) rather than two
// separate named globals — see resourceStore() (js/logic.js), the one place
// that should ever be used to read/write these. Array-indexed so a future
// 3rd+ team is a new array entry, not a new named global.
function freshTeamResources(){
  return Array.from({length: NUM_TEAMS}, () => ({food:200,wood:200,gold:100,stone:200,prepaidFarms:0}));
}
let resources = freshTeamResources();
// Commodity exchange prices — GLOBAL, not per-team (AoE2, openage
// game_mechanics/market.md: "prices are global to all players"): every
// player's trades move the one shared table. Gold is the currency so it has
// no price; buying nudges a price up, selling down, and the buy/sell spread
// means round-tripping loses gold. Integer gold-per-100-units, SIM state:
// checksummed (js/determinism.js), saved (js/save.js), only mutated in
// execMarketTrade (js/commands.js). See MARKET_* tuning constants below.
function freshMarketPrices(){
  return {food:100, wood:100, stone:130};
}
let marketPrices = freshMarketPrices();
// The shared price table behind a per-team accessor signature (the UI/AI
// call sites don't care that prices are global).
function marketPricesFor(team){
  return marketPrices;
}
// Commodity exchange tuning (integer math for determinism). Trades move 100
// units. SPREAD is applied so buying costs the full price and selling only
// returns SELL_RATIO of it. STEP shifts the price after each 100-unit trade;
// prices clamp to [MIN, MAX]. Mirrors AoE2's drifting commodity market.
const MARKET_LOT = 100;
const MARKET_PRICE_MIN = 20, MARKET_PRICE_MAX = 9999; // AoE2 clamp (openage market.md): [20, 9999]
const MARKET_PRICE_STEP = 3;   // price change per 100-unit trade
const MARKET_SELL_RATIO = 70;  // sell returns 70% of price (÷100) — AoE2's 30% commission
const MARKET_SELL_RATIO_GUILDS = 85; // Guilds halves the fee to 15% (sell returns 85%)
// Percent of the buy price a team gets back when selling — AoE2's 30%
// commission, halved to 15% once the team has the Guilds card (Castle age).
function marketSellRatio(team){
  return hasUpgrade(team, 'guilds') ? MARKET_SELL_RATIO_GUILDS : MARKET_SELL_RATIO;
}
// Trade Cart gold per round trip — The Conquerors formula (openage
// doc/reverse_engineering/game_mechanics/market.md):
//   gold = 2·(d/mapSize + 0.3)·d·K + 0.5,  d = max(0.1, √(max(0,Δx−5)² + max(0,Δy−5)²))
// Longer routes pay SUPERLINEARLY (the d² term) and the map-size divisor
// keeps income comparable across map sizes. K calibrated so a typical
// half-map route on the 120 map (~50 tiles) pays ~60 gold.
const TRADE_GOLD_FACTOR = 0.84;
// Viewer-local convenience caches of MY team's population (see
// refreshPopulationCounts, js/logic.js); per-team reads go through
// teamPopUsed/teamPopCap directly.
let popUsed=0, popCap=0;
let placing=null, mouseX=0, mouseY=0, dragStart=null, dragEnd=null;
let gameOver=false, won=false;
// `won` is always computed as "did TEAM 0's side win" (js/logic.js's
// checkAllianceVictory; identical on both lockstep peers) — correct as-is
// for the host (myTeam is always 0), but wrong for a guest on the other
// side without adjustment: a guest who actually won would have
// `won === false` and see a "DEFEAT" screen for winning. Every UI-facing
// read of game outcome should go through this instead of raw `won`.
function didIWin(){
  // Alliance-based, not "team 1 is team 0's enemy": a guest seated as
  // team 0's ALLY (4-team save hosted mid-match) shares team 0's outcome.
  return sameSide(myTeam, 0) ? won : !won;
}
let lastSelKey='';
let gameStarted=false, gamePaused=false, aiDifficulty='easy';

// ---- MULTIPLAYER (see js/net.js) ----
// myTeam: which team THIS browser tab plays as. Always 0 in single-player
// and for the host (host keeps its existing team-0 identity); becomes 1 on
// a guest right after joining, since the guest replaces the AI on team 1.
// netRole: null (single-player) | 'host' | 'guest'. netConn/netConnected
// track the PeerJS DataConnection itself.
let myTeam=0, netRole=null;
// The team of the human at THIS keyboard. Set exactly alongside myTeam
// (js/init.js: host stays 0, guest becomes 1) and — unlike myTeam, which
// withCommandContext temporarily swaps to the ISSUING team during command
// execution — NEVER reassigned by replay. That makes it the one reliable
// reference point for issuer-only feedback.
let localHumanTeam = 0;
// The only legal gate for issuer-side feedback (showMsg/playSound/markers/
// updateUI pokes) from sim or command code. Correct by construction for:
// the other peer's command replay (team !== localHumanTeam), the AI calling
// exec* directly (ditto), rollback resim (__resim; the sinks also suppress
// it themselves), and sim events on own units.
function feedbackFor(team, fn){
  if (window.__resim) return;
  if (team !== localHumanTeam) return;
  fn();
}
let netConn=null, netConnected=false;
// No-op seam: every sim-side map mutation calls this — exactly the hook a
// future map-mutation journal (e.g. cheaper rollback snapshots) or a cached
// terrain-art layer would need to invalidate.
function markMapDirty(x,y){}

// Which tile the falling-tree animation started on, and when — LOCAL-ONLY,
// keyed by "x,y" rather than a field on the map tile object: a synced tile
// replacement wipes on-tile fields and restarts the fall animation on every
// chop (js/render-terrain.js).
let treeFellTicks = new Map();

// Same bug shape — one-shot render FX state kept OFF the synced objects
// (corpses/entities get wholesale-replaced, re-triggering the FX):
// - corpseImpactFxDone: corpse ids that played their ground-impact dust puff
// - workSwingCycles: per-unit last work-swing cycle that fired its particle
// (both js/render-units.js).
let corpseImpactFxDone = new Set();
let workSwingCycles = new Map();

// Per-building last-fired tick for the guest's damage smoke/fire loop
// (updateBuildingDamageFx, js/loop.js) — a bare tick%N check doesn't
// work since the guest's tick advances fractionally, not per whole tick.
let buildingFxTick = new Map();

// ---- NEW SPEC GAME STATE & HELPERS ----
let fog=[], projectiles=[], particles=[];

// Every shadow on the ground is this dark, both views: under a building, a tree, a rock, a bush, a unit (viewer-only).
const SHADOW = 0.22, SHADOW_FILL = 'rgba(0,0,0,' + SHADOW + ')';
// ---- ELEVATION: hills and valleys ----
// The ground's height at every tile CORNER ((MAP+1)² of them, in tiles): a pure function of the match's elevSpec
// ({seed, flats: the start spots} — set by genMap, carried in saves and state snapshots: a few numbers) and MAP, so
// every peer, a loaded save and a rejoining guest derive the same ground. Flat round each start and the map's centre
// (the dragon's lair); 0 is the lowest ground (sea level, when there is water). VIEWER-ONLY: both renderers lift what they draw by groundH; the
// SIM NEVER READS IT (no rule depends on height) — were one to, it would have to become hashed sim state.
// elevBase: the natural ground. elev: the ground as drawn — elevBase with a level terrace under every building,
// derived from the entities whenever the set of buildings changes. elevRev counts its changes (the renderers' caches).
// Scenarios (js/scenario.js) and the labs are flat (elevAny false: every caller's fast path).
const ELEV_LAIR = [3, 13, 2.2];   // the dragon's hill: its level top's radius, its foot's, its height (tiles) — the map's tallest
const ELEV_HILL = 1.5, ELEV_SLOPE = 0.32, ELEV_SKIRT = 3;   // tallest hill (tiles); steepest corner-to-corner rise; tiles a building pad takes to meet the hill
const ELEV_PX = HALF_TW * Math.SQRT2 * Math.sqrt(3) / 2;      // px of 2D lift per tile of height (the art's TREE_HPX)
let elevSpec = null, elevBase = null, elev = null, elevKey = '', elevAny = false, elevRev = 0, elevSig = -1;
function elevHash(ix, iy, seed){ let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; }
function elevNoise(x, y, seed){
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = elevHash(ix, iy, seed), b = elevHash(ix + 1, iy, seed), c = elevHash(ix, iy + 1, seed), d = elevHash(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function elevSample(A, cx, cy){
  const n = MAP + 1, x = cx < 0 ? 0 : cx > MAP ? MAP : cx, y = cy < 0 ? 0 : cy > MAP ? MAP : cy;
  const ix = x >= MAP ? MAP - 1 : Math.floor(x), iy = y >= MAP ? MAP - 1 : Math.floor(y), fx = x - ix, fy = y - iy, i = iy * n + ix;
  return A[i] + (A[i + 1] - A[i]) * fx + (A[i + n] - A[i]) * fy + (A[i] - A[i + 1] - A[i + n] + A[i + n + 1]) * fx * fy;
}
// The ground's height (tiles) at a point, in corner coordinates: tile (i, j) spans [i, i+1) × [j, j+1), its centre —
// where a unit at integer (i, j) stands — at (i + 0.5, j + 0.5).
function groundH(cx, cy){ return elevAny ? elevSample(elev, cx, cy) : 0; }
// Called by the renderers each frame: (re)generates the ground for this match, and re-lays the terraces when the
// buildings have changed.
// Hills are built but OFF: every map is drawn flat (a match still carries its elevSpec, so turning this on brings its
// hills back). Look only, either way — the sim never reads them.
const ELEVATION = false;
function ensureElevation(){
  const on = ELEVATION && !!elevSpec && !window.elevationOff && MAP > 0 && map.length === MAP, seed = on ? elevSpec.seed >>> 0 : 0;
  const key = on ? seed + ':' + MAP + ':' + elevSpec.flats.join(';') : 'flat:' + MAP;
  if (key !== elevKey) {
    elevKey = key; const n = MAP + 1; elevBase = new Float32Array(n * n); elevAny = false;
    if (on) {
      const flat = elevSpec.flats.map(f => [f[0], f[1], 15, 26]);   // [x, y, level within, natural beyond]
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const v = 0.65 * elevNoise(x / 15, y / 15, seed) + 0.35 * elevNoise(x / 6 + 40, y / 6 + 40, seed ^ 0x9e3779b9);
        let h = Math.max(0, Math.min(1, (v - 0.5) / 0.28)); h = h * h * (3 - 2 * h) * ELEV_HILL;
        for (const [fx, fy, r0, r1] of flat) { const d = Math.sqrt((x - fx) * (x - fx) + (y - fy) * (y - fy));
          if (d < r1) { const k = d <= r0 ? 0 : (d - r0) / (r1 - r0); h *= k * k * (3 - 2 * k); } }
        // the dragon's hill, in the middle: a level top (its lair), down to the land round it
        const dm = Math.sqrt((x - MAP / 2) * (x - MAP / 2) + (y - MAP / 2) * (y - MAP / 2));
        if (dm < ELEV_LAIR[1]) { const k = dm <= ELEV_LAIR[0] ? 0 : (dm - ELEV_LAIR[0]) / (ELEV_LAIR[1] - ELEV_LAIR[0]); h = Math.max(h, ELEV_LAIR[2] * (1 - k * k * (3 - 2 * k))); }
        elevBase[y * n + x] = h;
      }
      // No slope steeper than ELEV_SLOPE (two sweeps, as a distance transform): steeper, a hill's far side would sit
      // BEHIND its crest on the 2D map (a tile there drawn over a nearer one), and units would climb a wall.
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; let h = elevBase[i];
        if (x > 0) h = Math.min(h, elevBase[i - 1] + ELEV_SLOPE); if (y > 0) h = Math.min(h, elevBase[i - n] + ELEV_SLOPE); elevBase[i] = h; }
      for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) { const i = y * n + x; let h = elevBase[i];
        if (x < n - 1) h = Math.min(h, elevBase[i + 1] + ELEV_SLOPE); if (y < n - 1) h = Math.min(h, elevBase[i + n] + ELEV_SLOPE); elevBase[i] = h;
        if (h > 0.01) elevAny = true; }
    }
    elev = new Float32Array(elevBase); elevSig = -1; elevRev++;
  }
  if (!elevAny) return;
  let sig = 0; for (let i = 0; i < entities.length; i++) { const b = entities[i]; if (b.type === 'building') sig = (sig * 31 + b.id + 1) | 0; }
  if (sig === elevSig) return;
  elevSig = sig; elevRev++; elev.set(elevBase);
  // Each building stands on a level pad — its footprint, and (all but level) the ring of corners round it: its art
  // overhangs its tiles, and a slope there would bury its uphill side — graded back into the hill over ELEV_SKIRT
  // tiles (a sheer step beside it would bend whatever walks past). Where skirts overlap, each pulls by how near its
  // pad is (weight (R+1-d)/d against the hill's 1): one building's skirt is a straight grade, and neighbours on
  // different levels meet without a step.
  const n = MAP + 1, R = ELEV_SKIRT, sw = new Float32Array(n * n), sl = new Float32Array(n * n);
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < entities.length; i++) { const b = entities[i]; if (b.type !== 'building' || isWallBtype(b.btype)) continue;   // (a wall follows the slope)
    const w = b.w || 1, h = b.h || 1, lv = elevSample(elevBase, b.x + w / 2, b.y + h / 2), r = pass ? 0 : R + 1;
    for (let y = Math.max(0, b.y - r); y <= b.y + h + r && y < n; y++) for (let x = Math.max(0, b.x - r); x <= b.x + w + r && x < n; x++) {
      const d = Math.max(b.x - x, x - b.x - w, b.y - y, y - b.y - h, 0), j = y * n + x;   // corners out from the pad
      if (pass) elev[j] = lv; else if (d > 0) { const dd = Math.max(d - 1, 0.05), k = (R + 1 - dd) / dd; sw[j] += k; sl[j] += k * lv; elev[j] = (sl[j] + elevBase[j]) / (sw[j] + 1); } } }
}
let nextProjectileId = 1;

// ids of enemy buildings THIS client has ever seen at active vision (2) —
// lives outside the synced entity data so it survives the wholesale
// entity replace on each sync (host tracks team 0's scouting, guest
// independently tracks team 1's).
let scoutedByMe = new Set();
function markScoutedBuildings(){
  entities.forEach(e => {
    if (e.type === 'building' && e.team !== myTeam && !scoutedByMe.has(e.id) && buildingFogLevel(e) === 2) {
      scoutedByMe.add(e.id);
    }
  });
}

// Advancing an age raises every standing building's ceiling. Damage is kept as
// a FRACTION so a half-ruined barracks stays half-ruined; an untouched one
// stays exactly full (no rounding drift). A foundation's hp IS its build
// progress, so only its ceiling moves. Mirrors the editor's rederiveTeamStats.
// THE research duration for a team: the authored ticks, scaled by that team's
// aiTimeMult. Three places computed this — the completion check (logic.js) and
// BOTH progress bars (ui.js, render-buildings.js) — and only the completion
// applied the multiplier, so an AI building's bar ran on a different clock from
// its research. One spelling; a bar can no longer disagree with the thing it
// is drawing.
function researchDurationFor(team, target){
  let base = (typeof target === 'number') ? AGES[target].researchTicks : UPGRADES[target].researchTicks;
  return Math.round(base * aiTimeMult(team));
}
// THE training duration for a team (same aiTimeMult scaling): the completion
// check and every training progress display read this one spelling.
function trainDurationFor(team, utype){
  return Math.round(UNITS[utype].trainTime * aiTimeMult(team));
}

function rescaleTeamBuildingHp(team){
  entities.forEach(e => {
    if (e.type !== 'building' || e.team !== team || e.hp <= 0) return;
    let newMax = buildingMaxHpFor(team, e.btype);
    if (newMax === e.maxHp) return;
    if (!e.complete) { e.maxHp = newMax; return; }
    if (e.hp === e.maxHp) { e.hp = newMax; e.maxHp = newMax; }
    else { let f = e.hp / e.maxHp; e.maxHp = newMax; e.hp = Math.max(1, Math.round(newMax * f)); }
  });
}

function initFog() {
  fog = [];
  let startVal = window.fogDisabled ? 2 : 0;
  for (let y = 0; y < MAP; y++) {
    fog[y] = [];
    for (let x = 0; x < MAP; x++) {
      fog[y][x] = startVal; // Unexplored unless fog is disabled
    }
  }
}


// Precomputed in-circle tile offsets per sight radius: the naive loop
// tested (2s+1)^2 boxes per entity per tick (361 iterations at sight 9,
// ~28% of them misses) — this walks exactly the in-range tiles. sight=1
// keeps its historic square (a fresh foundation sees its 8 neighbors).
let _sightOffsets = new Map();
function sightOffsets(sight){
  let offs = _sightOffsets.get(sight);
  if (offs) return offs;
  let list = [];
  for (let dy = -sight; dy <= sight; dy++) {
    for (let dx = -sight; dx <= sight; dx++) {
      let inRange = sight === 1 ? (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) : (dx*dx + dy*dy <= sight*sight);
      if (inRange) list.push(dx, dy);
    }
  }
  offs = new Int16Array(list);
  _sightOffsets.set(sight, offs);
  return offs;
}

// What the VIEWER last saw of each tile's resource (viewer-local, never read by the sim; not saved): out of sight a
// tree stays standing and ore stays its size till seen again — else the fog showed an enemy's woodline falling.
// seenRes holds res + 1 (0: nothing recorded — the live tile is drawn). Reset with the fog (fog rows are new arrays).
let seenRes = null, seenT = null, seenFor = null;
const _seenTile = { t: 0, res: 0 };
// The tile as the viewer knows it: {t, res} — the live tile in sight, the remembered one in the fog. (One scratch
// object: read it at once, don't hold it across another call.)
function seenTile(x, y){
  const tl = map[y][x];
  if (!seenRes || window.fogDisabled || !fog[y] || fog[y][x] !== 1) return tl;
  const r = seenRes[y * MAP + x]; if (!r) return tl;
  _seenTile.t = seenT[y * MAP + x]; _seenTile.res = r - 1; return _seenTile;
}
function updateFog() {
  if (!gameStarted) return;
  // Fog is about to change — drop the per-building fog-level memo
  // (buildingFogLevel, js/render-terrain.js) so the next frame recomputes.
  if (typeof invalidateBuildingFogMemo === 'function') invalidateBuildingFogMemo();
  if (window.fogDisabled || (window.replaySeesAll && replaySeesAll())) {
    // Map revealed: every tile reads as actively-visible (2) so render/build
    // logic (which already branches on fog level) just sees a lit map.
    for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) fog[y][x] = 2;
    return;
  }
  // Drive fog SOLELY from the sim's per-team visibility grid, which is
  // ALLY-SHARED (updateTeamVision applies every unit's sight to its team AND
  // its allies). It runs just before us in the tick (js/loop.js) and the load
  // path builds it explicitly (js/save.js); if it somehow isn't built yet
  // (visionFreshTick < 0), leave fog untouched this frame rather than
  // recomputing visibility a second, divergent way — an own-team-only fallback
  // here used to make ally-lit tiles flicker visible↔shroud between refreshes.
  if (visionFreshTick < 0 || !teamVisGrid) return;
  const vg = teamVisGrid[myTeam];
  if (seenFor !== fog || seenRes.length !== MAP * MAP) { seenRes = new Float32Array(MAP * MAP); seenT = new Uint8Array(MAP * MAP); seenFor = fog; }
  for (let y = 0; y < MAP; y++) {
    const row = fog[y], base = y * MAP, mrow = map[y];
    for (let x = 0; x < MAP; x++) {
      if (vg[base + x] > 0) { row[x] = 2;
        const tl = mrow[x]; if (tl.res > 0 || seenRes[base + x]) { seenRes[base + x] = Math.max(0, tl.res) + 1; seenT[base + x] = tl.t; } }
      else if (row[x] === 2) row[x] = 1;
    }
  }
  updateSeaFog();
}
// The sea past the map's edge (the map an island) under the fog as the land is: a ring SEA_FOG_M tiles wide, each tile
// 0 unexplored / 1 explored / 2 in sight, lit by the same sight disks the land's are (visStamps: the viewer's team and
// those that share its sight). Viewer-only (never read by the sim, not saved); past the ring nothing sees: black.
const SEA_FOG_M = 20;
let seaFog = null;   // { n: MAP, of: the fog it goes with, g: Uint8Array (MAP + 2M)², ver }
function updateSeaFog(){
  const M = SEA_FOG_M, N = MAP + 2 * M;
  if (!seaFog || seaFog.n !== MAP || seaFog.of !== fog) seaFog = { n: MAP, of: fog, g: new Uint8Array(N * N), ver: 0, lit: 0 };
  const g = seaFog.g;
  if (window.fogDisabled) { if (seaFog.lit !== -1) { g.fill(2); seaFog.lit = -1; seaFog.ver++; } return; }
  if (!visStamps) return;
  const aloof = t => !!(teamControllers[t] && teamControllers[t].aloof);
  const sees = t => t === myTeam || (sameSide(t, myTeam) && !aloof(t) && !aloof(myTeam));
  let lit = 0, was = seaFog.lit;
  if (was) for (let i = 0; i < g.length; i++) if (g[i] === 2) g[i] = 1;   // (out of sight: explored)
  for (const st of visStamps.values()) { const s = st.s, cx = st.cx, cy = st.cy;
    if (cx - s >= 0 && cy - s >= 0 && cx + s < MAP && cy + s < MAP || !sees(st.t)) continue;   // (a disk inside the map lights no sea)
    const offs = sightOffsets(s);
    for (let i = 0; i < offs.length; i += 2) { const tx = cx + offs[i], ty = cy + offs[i + 1];
      if (tx >= 0 && ty >= 0 && tx < MAP && ty < MAP || tx < -M || ty < -M || tx >= MAP + M || ty >= MAP + M) continue;
      g[(ty + M) * N + tx + M] = 2; lit++; } }
  if (lit || was) seaFog.ver++;
  seaFog.lit = lit;
}

// ---- Deterministic per-team visibility (SIM state) ----
// The sim must never read `fog` (viewer-local — each client computes it for
// its OWN team, so two lockstep peers reading it would diverge). Sim
// decisions (auto-acquire fog gates, placement explored-rules, combat
// target visibility) read these instead: recomputed every tick inside
// update() from entities alone, so every peer agrees exactly.
// INCREMENTAL count grids: teamVisGrid[team][k] is the number of friendly
// (ally-shared) entities whose sight disk currently covers tile k — visible
// iff > 0. On each refresh tick we DIFF each entity against the disk it last
// contributed (visStamps) and only add/remove the deltas for entities that
// moved / were created / vanished, instead of re-stamping every entity's whole
// disk every time (that full re-stamp was the single biggest sim cost, ~38% of
// the headless tick). Reconciliation happens ONLY on refresh ticks, so a dead
// or moved entity's vision persists exactly until the next refresh — bit-for-
// bit identical to the old full re-stamp (verified by checksum equality).
// teamExploredGrid[team][k] === 1  ->  team has EVER seen tile k (monotonic;
// set on add, never cleared — deterministic history, same on every peer).
let visionFreshTick = -1; // which sim tick the grids were computed for
// How often the deterministic per-team vision grids are rebuilt (see
// updateTeamVision). Higher = faster/laggier vision: ~150ms was measured
// imperceptible and worth ~2% sim throughput. Sim reads tolerate the
// staleness by design.
//
// The cadence is anchored to ABSOLUTE tick phase (tick % PERIOD === 1),
// NOT "ticks since last refresh": rollback/resync reset visionFreshTick,
// and a relative cadence re-anchors the refresh phase to the rollback
// tick — a peer that rolled back would then hold a differently-stale grid
// than a peer that didn't, at the same tick. That diverges every
// teamCanSeeTile/buildingVisibleToTeam SIM read (auto-acquire fog gates
// today; every AI decision under information parity). Phase ≡ 1 because
// lockstep snapshots are post-tick states taken at tick % LOCKSTEP_SNAP_EVERY
// === 0 (js/lockstep.js): a restore re-executes from T+1 ≡ 1, so the forced
// post-restore rebuild fires exactly on an aligned refresh tick and
// reproduces what the original timeline computed there. PERIOD must divide
// LOCKSTEP_SNAP_EVERY (asserted in js/lockstep.js) and is deliberately a
// raw tick count, not T30(): the divisibility invariant must hold at every
// TPS, and T30 rounding would break it.
const VISION_REFRESH_PERIOD = 5; // ticks (250ms at TPS 20)
let teamVisGrid = null, teamExploredGrid = null;
let visStamps = new Map();  // entity id -> {t,cx,cy,s,gen} last-applied vision disk
let visScanGen = 0;         // bumped each refresh; entities not re-marked this gen have vanished
let visionRebuild = true;   // force a from-scratch recount (first run / rollback / load / alliance change)
let visAllianceSig = '';    // detects an alliance change (removeDisk relies on stable ally groups)

// ---- SIM-CACHE GENERATION COUNTER ----
// Rollback/resync/save-load rewinds `tick`, so a cache keyed by
// `cacheTick === tick` alone can collide with the abandoned timeline and
// serve stale data into the resim (a real desync source — this bit both
// gatherClaims and unitGrid). RULE: any memo that persists across ticks
// must ALSO key on simGen, and register a reset callback here. bumpSimGen()
// is called from every path that replaces/rewinds sim state: lockstepRestore,
// lockstepApplyResync, applySavedGame, restartGame.
// simGen itself is NOT sim state (peers may roll back different numbers of
// times) — never hash or snapshot it.
let simGen = 0;
const SIM_CACHES = []; // reset callbacks, one per registered cache
function registerSimCache(fn){ SIM_CACHES.push(fn); }
function bumpSimGen(){ simGen++; SIM_CACHES.forEach(fn => fn()); }
// Rollback/resync/load rewinds the world but the count grid isn't snapshotted
// (it's a pure derived cache), so force a from-scratch recount next refresh.
registerSimCache(() => { visionFreshTick = -1; visionRebuild = true; });
function resetTeamVision(){
  teamVisGrid = Array.from({length: NUM_TEAMS}, () => new Int32Array(MAP * MAP));
  teamExploredGrid = Array.from({length: NUM_TEAMS}, () => new Uint8Array(MAP * MAP));
  visStamps = new Map();
  visionRebuild = true;
  visionFreshTick = -1;
}
// Watch towers double as scouting outposts: their line of sight scales with the
// owner's age like AoE2's Outpost (indexed by teamAge — Dark/Feudal/Castle).
const TOWER_LOS_BY_AGE = [6, 9, 12];
function updateTeamVision(){
  // All-Visible match: every read of the grids is short-circuited
  // (teamCanSeeTile/teamHasExplored return true, updateFog floods), so
  // maintaining them is pure waste — historically the biggest sim cost at
  // scale. The grids stay zeroed all match; snapshots/saves/checksum skip
  // them under the same flag.
  if (window.fogDisabled) return;
  if (!teamVisGrid || teamVisGrid[0].length !== MAP * MAP) resetTeamVision();
  // Refreshed on phase-anchored ticks only (see VISION_REFRESH_PERIOD above
  // for why the anchor is absolute phase, not elapsed-since-last), except a
  // forced rebuild (visionFreshTick < 0: first run / rollback / resync /
  // load) which fires immediately.
  if (visionFreshTick >= 0 && tick % VISION_REFRESH_PERIOD !== 1) return;
  visionFreshTick = tick;

  // Ally-shared groups: an entity's disk is applied to its team AND every
  // team allied with it (teamCanSeeTile/teamHasExplored become ally-shared).
  const allied = [];
  // (a team that keeps its own counsel — teamControllers[t].aloof, a scenario's neutral village — shares no sight
  // with its allies: the player finds it by going there)
  const aloof = t => !!(teamControllers[t] && teamControllers[t].aloof);
  for (let t = 0; t < NUM_TEAMS; t++) { const g = []; for (let u = 0; u < NUM_TEAMS; u++) if (u === t || (sameSide(t, u) && !aloof(t) && !aloof(u))) g.push(u); allied.push(g); }
  // removeDisk() below uses the CURRENT ally group of the removed disk's team,
  // so a changed alliance would mis-account stale counts — force a clean
  // recount when the alliance layout changes (rare; usually never mid-match).
  const sig = allied.map(g => g.join('.')).join('|');
  if (sig !== visAllianceSig) { visionRebuild = true; visAllianceSig = sig; }

  // Apply an entity's sight disk to the count grids. delta +1 adds vision (and
  // marks explored), -1 removes it. This is the ONE place the sight-radius table
  // and center math live — updateFog reads the resulting grid rather than
  // re-walking the entities a second (drift-prone) way.
  const applyDisk = (t, cx, cy, s, delta) => {
    const offs = sightOffsets(s), group = allied[t];
    for (let i = 0; i < offs.length; i += 2) {
      const tx = cx + offs[i], ty = cy + offs[i + 1];
      if (tx < 0 || tx >= MAP || ty < 0 || ty >= MAP) continue;
      const k = ty * MAP + tx;
      for (let g = 0; g < group.length; g++) {
        const u = group[g];
        teamVisGrid[u][k] += delta;
        if (delta > 0) teamExploredGrid[u][k] = 1; // monotonic; never cleared on removal
      }
    }
  };

  // A disk moved a step or two (same team, same sight): only where the two disks differ changes — -1 on the old
  // disk's tiles outside the new one, +1 (and explored) on the new one's outside the old. The counts come out as a
  // full remove + add would leave them; explored is monotonic, so the overlap was marked when the old disk went down.
  const inDisk = (ox, oy, s) => s === 1 ? (Math.abs(ox) <= 1 && Math.abs(oy) <= 1) : (Math.abs(ox) <= s && Math.abs(oy) <= s && ox * ox + oy * oy <= s * s);
  const shiftDisk = (t, ocx, ocy, ncx, ncy, s) => {
    const offs = sightOffsets(s), group = allied[t], ddx = ncx - ocx, ddy = ncy - ocy;
    for (let i = 0; i < offs.length; i += 2) {
      const ox = offs[i], oy = offs[i + 1];
      if (!inDisk(ox - ddx, oy - ddy, s)) { const tx = ocx + ox, ty = ocy + oy;             // left behind
        if (tx >= 0 && tx < MAP && ty >= 0 && ty < MAP) { const k = ty * MAP + tx; for (let g = 0; g < group.length; g++) teamVisGrid[group[g]][k] -= 1; } }
      if (!inDisk(ox + ddx, oy + ddy, s)) { const tx = ncx + ox, ty = ncy + oy;             // newly in sight
        if (tx >= 0 && tx < MAP && ty >= 0 && ty < MAP) { const k = ty * MAP + tx; for (let g = 0; g < group.length; g++) { const u = group[g]; teamVisGrid[u][k] += 1; teamExploredGrid[u][k] = 1; } } }
    }
  };

  if (visionRebuild) { for (let t = 0; t < NUM_TEAMS; t++) teamVisGrid[t].fill(0); visStamps.clear(); visionRebuild = false; }

  visScanGen++;
  const gsig = visScanGen;
  for (let ei = 0; ei < entities.length; ei++) {
    const e = entities[ei];
    const team = e.team;
    const old = visStamps.get(e.id);
    if (team < 0 || team >= NUM_TEAMS) { // gaia (255) never contributed vision
      if (old) { applyDisk(old.t, old.cx, old.cy, old.s, -1); visStamps.delete(e.id); }
      continue;
    }
    let sight, cx, cy;
    if (e.type === 'building') {
      const b = BLDGS[e.btype];
      if (!e.complete) sight = 1;
      else if (e.btype === 'TC') sight = 8;
      else if (e.btype === 'CASTLE') sight = 11;   // (AoE2 castle LOS)
      else if (e.btype === 'TOWER' || e.btype === 'PTOWER') sight = TOWER_LOS_BY_AGE[Math.min(teamAge[team] || 0, 2)];
      else if (e.btype === 'HOUSE') sight = 4;
      else sight = 5;
      cx = Math.floor(e.x + (e.w || b.w) / 2);
      cy = Math.floor(e.y + (e.h || b.h) / 2);
    } else {
      if (e.utype === 'sheep') sight = 3;
      else if (isCrewlessBoat(e)) sight = BOAT_EMPTY_LOS;   // (nobody aboard to look out: just enough that its owner finds it in the fog)
      else if (isLairBeast(e)) sight = 11;   // (ridden: from the air it sees far — and ahead of its own speed)
      else if (e.utype === 'scout') sight = 7;
      else if (e.utype === 'wizard') sight = wizardCastReach(team) + 2;   // (as AoE2's Monk: range 9, LOS 11 — alone, he sees what he turns)
      else if (e.utype === 'trebuchet') sight = 18;   // (AoC LOS 18: it sees as far as it throws, range 16)
      else sight = 5;
      cx = Math.round(e.x);
      cy = Math.round(e.y);
    }
    if (old && old.t === team && old.cx === cx && old.cy === cy && old.s === sight) { old.gen = gsig; continue; } // unchanged: keep its disk
    if (old && old.t === team && old.s === sight && Math.abs(cx - old.cx) <= 2 && Math.abs(cy - old.cy) <= 2) {
      shiftDisk(team, old.cx, old.cy, cx, cy, sight); old.cx = cx; old.cy = cy; old.gen = gsig; continue; } // stepped: the difference only
    if (old) applyDisk(old.t, old.cx, old.cy, old.s, -1); // moved / grew: drop the stale disk
    applyDisk(team, cx, cy, sight, +1);
    visStamps.set(e.id, { t: team, cx, cy, s: sight, gen: gsig });
  }
  // Entities that vanished (died / removed) since the last refresh: their disk
  // was left in place until now (matching the old grid's persist-until-refresh
  // behavior) — remove it.
  visStamps.forEach((st, id) => { if (st.gen !== gsig) { applyDisk(st.t, st.cx, st.cy, st.s, -1); visStamps.delete(id); } });
}
function teamCanSeeTile(team, k){
  // All-Visible match: the grids are not maintained at all (updateTeamVision
  // skips) — everything is visible by definition.
  if (window.fogDisabled) return true;
  return teamVisGrid != null && teamVisGrid[team][k] > 0;
}
function teamHasExplored(team, k){
  // No-fog match (scenarios, dev): full knowledge for EVERYONE — the explored
  // grids carry no information, which is also why v4 saves omit them when fog
  // is off (js/save.js). Sim-consistent: fogDisabled is a match-level setting
  // that rides saves/scenarios identically on every peer, and it already
  // gates the other sim visibility reads (tileHiddenForTeam,
  // buildingVisibleToTeam, the auto-acquire fog check).
  if (window.fogDisabled) return true;
  return teamExploredGrid != null && teamExploredGrid[team][k] === 1;
}
// Deterministic "this team can't act on tile k yet because it hasn't been
// explored" gate — shared by canPlace (js/logic.js), the villager gather
// resolve (js/commands.js) and the gather-tile scan (findNearTile,
// js/logic.js). Applies to EVERY team — no AI exemption (information
// parity). Fog-off (dev/sim) reveals everything.
function tileHiddenForTeam(team, k){
  return !window.fogDisabled && !teamHasExplored(team, k);
}
// Building visibility for sim decisions: any footprint tile visible to `team`.
function buildingVisibleToTeam(b, team){
  if (window.fogDisabled) return true;
  let bw = b.w || (BLDGS[b.btype] && BLDGS[b.btype].w) || 1;
  let bh = b.h || (BLDGS[b.btype] && BLDGS[b.btype].h) || 1;
  for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) {
    if (teamCanSeeTile(team, (b.y + dy) * MAP + (b.x + dx))) return true;
  }
  return false;
}
// THE sim-side "can `team` see entity `t`?" predicate — target acquisition,
// target retention, sieged-building defense and AI spotting all flow through
// here, so humans and AI teams read the exact same visibility (information
// parity). Units resolve at their rounded tile, buildings via any footprint
// tile; All-Visible matches short-circuit to full knowledge. `team` must be
// a real team (never GAIA — gaia has no vision grid; callers whose acting
// entity can be gaia must exclude it first).
function entityVisibleToTeam(t, team){
  if (window.fogDisabled) return true;
  if (t.type === 'building') return buildingVisibleToTeam(t, team);
  const tx = Math.round(t.x), ty = Math.round(t.y);
  return tx >= 0 && tx < MAP && ty >= 0 && ty < MAP && teamCanSeeTile(team, ty * MAP + tx);
}

// One-shot / session-lifecycle flags for the MP connection, consolidated
// from scattered ad hoc `window.__flag` properties into one place:
//   cameraCentered      — has this guest tab centered its camera yet
//   hostJustLoadedSave  — host just loaded a save mid-match; next full
//                          sync should force the guest to re-center
//   loadedHostPeerId    — peer id to request when re-hosting from a save
//   hostPeerId          — the host's peer id this client knows
//   bottomHeightSet     — has the guest's bottom-bar height been computed
//   guestInitialMenuHidden — has the guest's pre-match panel been dismissed
//   awaitingStateFromGuest — this is a rehosted page (?host= resume link)
//                          waiting to recover the world from the guest's
//                          live mirror (see enterHostResumeMode, js/init.js)
//   stateRequestTimer   — the 5s re-request interval for the above
//   inLobby             — a connection is open and both peers are in the
//                          pre-match lobby (js/lobby.js), before Start. This
//                          is deliberately NOT mpMatchStarted (js/init.js) —
//                          the match hasn't begun, so reconnect/resume paths
//                          (which gate on mpMatchStarted) must stay dormant.
window.__mpSession = {
  cameraCentered: false,
  hostJustLoadedSave: false,
  loadedHostPeerId: null,
  hostPeerId: null,
  bottomHeightSet: false,
  guestInitialMenuHidden: false,
  awaitingStateFromGuest: false,
  stateRequestTimer: null,
  inLobby: false,
};

function spawnParticles(x, y, color, count, speed=0.03, size=2) {
  if (window.__resim) return; // rollback resim replays past ticks silently (js/lockstep.js)
  if (window.__headlessSim) return; // nothing renders them; they'd only pile up
  let type = 'dust';
  if (color === '#9c382a') type = 'blood';
  else if (color.includes('rgba(100,100,100') || color === '#888' || color === '#666') type = 'smoke';
  else if (color === '#ff4500' || color === '#ff8c00' || color === '#ffd700') type = 'fire';
  else if (color === '#4e8c2d') type = 'grass';

  for (let i = 0; i < count; i++) {
    let angle = cosmeticRandom() * Math.PI * 2;
    let sp = cosmeticRandom() * speed;
    let maxLife = type === 'blood' ? randInt(40, 60) : randInt(20, 35);
    
    let z = 0;
    let vz = 0;
    let gravity = 0;
    let drag = 1.0;
    
    if (type === 'blood') {
      z = 0.35 + cosmeticRandom() * 0.2; // Torso level
      vz = 0.02 + cosmeticRandom() * 0.03;
      gravity = 0.003;
      drag = 0.96;
    } else if (type === 'fire') {
      z = 0.1;
      vz = 0.01 + cosmeticRandom() * 0.015;
      gravity = -0.0003;
      drag = 0.98;
    } else if (type === 'smoke') {
      z = 0.2;
      vz = 0.008 + cosmeticRandom() * 0.012;
      gravity = -0.0002;
      drag = 0.95;
    } else if (type === 'dust' || type === 'grass') {
      z = 0.05;
      vz = 0.02 + cosmeticRandom() * 0.03;
      gravity = 0.004;
      drag = 0.94;
    }

    particles.push({
      x: x + (cosmeticRandom() - 0.5) * 0.3,
      y: y + (cosmeticRandom() - 0.5) * 0.3,
      z: z,
      vx: Math.cos(angle) * sp,
      vy: Math.sin(angle) * sp,
      vz: vz,
      gravity: gravity,
      drag: drag,
      life: maxLife,
      maxLife: maxLife,
      color: color,
      type: type,
      size: size + cosmeticRandom() * 1.5
    });
  }
}

// AoE2-style ballistics: arrows fly to a fixed ground POSITION (where the
// target was at fire time), not to the target entity — so fast units can
// dodge by moving, and a shot lands on whoever is standing at the impact
// point. Archers have 80% accuracy (a miss scatters the aim point);
// tower/TC fire is 100% accurate, as in AoE2.
function spawnProjectile(attacker, target) {
  attacker.lastAtkTick = tick; // combat activity — see stuck-watchdog exemption (js/logic.js)
  let targetX = target.type === 'building' ? target.x + (target.w || BLDGS[target.btype].w)/2 : target.x;
  let targetY = target.type === 'building' ? target.y + (target.h || BLDGS[target.btype].h)/2 : target.y;
  // BALLISTICS: aim where the target WILL be. One solve pass — flight time off
  // the un-led distance (DE's own approximation), and √ + arithmetic only, so
  // it stays deterministic inside the tick.
  if (target.type === 'unit' && hasUpgrade(attacker.team, 'ballistics')) {
    let v = unitVelocityPerTick(target);
    if (v) {
      let adx = targetX - attacker.x, ady = targetY - attacker.y;
      let flight = Math.sqrt(adx*adx + ady*ady) / PROJECTILE_TILES_PER_TICK; // ticks in the air
      targetX += v.vx * flight;
      targetY += v.vy * flight;
    }
  }
  let accuracy = attacker.type === 'building' ? 1.0 : (UNITS[attacker.utype] && UNITS[attacker.utype].acc) || 0.8;   // (a unit's own, else 80%: AoC's archers)
  if (target.type !== 'building' && simRandom() > accuracy) {
    let ang = simRandom() * Math.PI * 2;
    let off = 0.6 + simRandom() * 0.8;
    targetX += simCos(ang) * off;
    targetY += simSin(ang) * off;
  }
  let dxp = attacker.x - targetX, dyp = attacker.y - targetY;
  let d = Math.sqrt(dxp*dxp + dyp*dyp);
  let proj = {
    id: nextProjectileId++,
    x: attacker.x,
    y: attacker.y,
    startX: attacker.x,
    startY: attacker.y,
    // Launch height: towers/TC fire from their battlements, units from
    // chest height — drawProjectiles blends this down to impact height.
    startH: attacker.type === 'building' ? (attacker.btype === 'TC' ? 55 : 36) : attacker.utype === 'trebuchet' ? 40 : 12,   // (a trebuchet's sling, high on its arm)
    totalDist: d,
    tx: targetX,
    ty: targetY,
    // Buildings can't sidestep — a shot at a building always connects.
    targetBuildingId: target.type === 'building' ? target.id : null,
    // Who the shot was AIMED at: the impact scan uses this to let a
    // deliberately-hunted gaia animal take the hit while sparing wildlife
    // from stray/dodged arrows meant for someone else (js/loop.js).
    aimId: target.id,
    // Id + a plain-data snapshot instead of a live object reference: the
    // impact (js/loop.js) prefers the live entity by id, but the snapshot
    // means an arrow still lands with the right team/damage after its
    // shooter dies mid-flight — and keeps projectiles JSON-safe, so saves
    // can carry in-flight volleys instead of silently dropping their
    // pending damage. Fields = exactly what damageEntity reads.
    attackerId: attacker.id,
    attackerSnap: {
      id: attacker.id, team: attacker.team, type: attacker.type,
      btype: attacker.btype, utype: attacker.utype,
      atk: attacker.atk, range: attacker.range
    }
  };
  projectiles.push(proj);
  if (window.playSound) window.playSound(attacker.utype === 'trebuchet' ? 'treb_throw' : 'arrow', attacker.x, attacker.y);
}

function isUnitOnScreen(en) {
  if (window.world3D && window.__povOnScreen) return window.__povOnScreen(en); // the 3D world view is the screen
  let a = unitAnchorLogical(en);
  let { sx, sy } = logicalToScreen(a.x, a.y);
  return sx >= -50 * ZOOM && sx <= W + 50 * ZOOM && sy >= -50 * ZOOM && sy <= H + 50 * ZOOM;
}

// Returns a SHARED scratch object (every call site destructures the two
// numbers immediately — never hold a reference to the returned object).
// Called several times per unit per frame; allocating a fresh {ox,oy} each
// time was measurable GC churn on mobile.
const _unitGroupOffset = { ox: 0, oy: 0 };
function getUnitGroupOffset(entityId) {
  // VIEWER-ONLY anti-stack scatter (never steers the sim): overlapping
  // units draw a few px apart so a pile stays readable.
  // window.unitScatterOff (e.g. the style gallery, where the scatter
  // made specimen rows sit un-level) disables it entirely.
  if (window.unitScatterOff) {
    _unitGroupOffset.ox = 0; _unitGroupOffset.oy = 0;
    return _unitGroupOffset;
  }
  let idOff = entityId % 7;
  _unitGroupOffset.ox = (idOff % 3 - 1) * 6;
  _unitGroupOffset.oy = (Math.floor(idOff / 3) - 1) * 4;
  return _unitGroupOffset;
}
