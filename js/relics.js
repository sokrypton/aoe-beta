// ---- RELICS (AoE2) ----
// Old treasures lying about the map (RELICS, js/render-wizard.js: what each looks like, its `kind`, names it; 0 is the dragon's egg). A Wizard carries one (he heals and converts nobody meanwhile) and drops it where he
// falls; stored in a Monastery it pays its owner gold for as long as the Monastery stands. SIM state (`relics`: hashed,
// snapshotted, saved): { x, y, at, kind } — at: null on the ground, else the id of the Wizard or Monastery that has it, x/y
// then following it.
const RELIC_GOLD_EVERY = T30(60), RELICS_MAX = 10, RELIC_REACH = 1.5;   // (one gold every two seconds; a Monastery's room)
let relics = [];
const isEgg = r => r.kind === 0, relicPay = r => isEgg(r) ? 2 : 1, relicGoldPerMinute = r => relicPay(r) * 60 * TPS / RELIC_GOLD_EVERY;   // (the dragon's egg pays double: it is guarded)
const relicGoldIn = b => relics.reduce((n, r) => n + (r.at === b.id ? relicGoldPerMinute(r) : 0), 0);
function relicAt(x, y){ for (const r of relics) if (r.at == null && r.x === x && r.y === y) return r; return null; }
function carriedRelic(u){ if (u.utype !== 'wizard') return null; for (const r of relics) if (r.at === u.id) return r; return null; }
function relicsIn(b){ let n = 0; for (const r of relics) if (r.at === b.id) n++; return n; }
function takesRelic(b, team){ return !!b && b.btype === 'MONASTERY' && b.team === team && b.complete && b.hp > 0 && relicsIn(b) < RELICS_MAX; }

// The dragon's own: its egg (kind 0), EGG_BY from the middle of its lair. Lifted there, it goes for the thief.
const EGG_BY = { x: 2, y: 0 };
function lairOf(r){ for (const e of entities) if (e.utype === 'dragon' && e.homeX !== undefined && simHypot(e.homeX - r.x, e.homeY - r.y) < 4) return e; return null; }
function hasEgg(u){ const r = carriedRelic(u); return !!r && isEgg(r); }
function eggTaken(r, u){ const d = lairOf(r); if (d && d.team === GAIA_TEAM && !d.spent && !dragonAloft(d) && dist(d, u) < 10) d.target = u.id; }

// Five on a small or medium map, more on a larger one: open ground a walker gets to, away from every town and each other.
function placeRelics(){
  relics = []; const dragon = entities.find(e => e.utype === 'dragon'); if (dragon) relics.push({ x: dragon.homeX + EGG_BY.x, y: dragon.homeY + EGG_BY.y, at: null, kind: 0 });
  const land = MAP - 2 * COAST_BELT, want = Math.max(5, Math.round(land / 18)), tc = STARTS.map(s => ({ x: s.x + 1.5, y: s.y + 1.5 }));
  const open = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const t = map[y + dy] && map[y + dy][x + dx]; if (!t || t.t !== TERRAIN.GRASS || t.occupied != null) return false; } return true; };
  const walker = entities.find(e => e.type === 'unit' && e.utype === 'villager'), lairs = entities.filter(e => e.utype === 'dragon' || e.utype === 'bear');
  for (let ease = 1; ease > 0.2 && relics.length < want; ease -= 0.1) {
    const fromTown = land * 0.26 * ease, apart = land * 0.24 * ease;
    for (let n = 0; n < 120 && relics.length < want; n++) {
      const x = simRandInt(2, MAP - 3), y = simRandInt(2, MAP - 3);
      if (!open(x, y) || !tileOpensOut(x, y)) continue;
      if (tc.some(s => simHypot(s.x - x, s.y - y) < fromTown) || relics.some(r => simHypot(r.x - x, r.y - y) < apart) || lairs.some(e => simHypot(e.x - x, e.y - y) < 7)) continue;
      if (!window.mapIslands && !(walker && regionReaches(walker.x, walker.y, x, y, null))) continue;   // (on islands a Ferry brings the Wizard)
      relics.push({ x, y, at: null, kind: 1 + ((relics[0] || { x, y }).x * 2 + (relics[0] || { x, y }).y + relics.length) % 5 });   // (the egg is the dragon's alone)
    }
  }
}

// Every tick: each follows whoever has it, or falls where that one was last seen; the stored ones pay.
function updateRelics(){
  for (const r of relics) {
    if (r.at == null) continue;
    const h = entitiesById.get(r.at);
    if (!h || h.hp <= 0) { dropRelic(r); continue; }
    const c = h.type === 'building' ? footprintCenter(h) : h.garrisonedIn && entitiesById.get(h.garrisonedIn) || h;
    r.x = Math.round(c.x); r.y = Math.round(c.y);
    if (h.type === 'building' && tick % RELIC_GOLD_EVERY === 0) { resourceStore(h.team).gold += relicPay(r); recordGain(h.team, 'gold', relicPay(r)); }
  }
}
// …onto the nearest open ground with no other on it (one lost at sea: washed ashore)
function dropRelic(r){
  r.at = null; const x = r.x, y = r.y; r.x = r.y = -1;
  const free = (a, b) => inMapBounds(a, b) && !map[b][a].occupied && !relicAt(a, b) && spawnPass(a, b, null, true) && tileOpensOut(a, b);
  for (let d = 0; d < MAP; d++) for (let o = ringOffsets(d), i = 0; i < o.length; i += 2) if (free(x + o[i], y + o[i + 1])) { r.x = x + o[i]; r.y = y + o[i + 1]; return; }
}

// A Wizard's two errands: {kind:'relic', id} to the relic of that index, {kind:'enshrine', id} with his own to a Monastery.
function wizardRelic(e){
  const o = e.order, mine = carriedRelic(e), r = o.kind === 'relic' ? relics[o.id] : null, b = o.kind === 'enshrine' ? entitiesById.get(o.id) : null;
  const done = () => { issueOrder(e, null); clearUnitPath(e); retryClear(e, RETRY.RELIC); };
  if (r ? r.at != null || mine : !mine || !takesRelic(b, e.team)) { done(); return; }
  if (r ? dist(e, r) <= RELIC_REACH : edgeDistToBuilding(e.x, e.y, b) <= RELIC_REACH) {
    if (r) eggTaken(r, e); (r || mine).at = r ? e.id : b.id; done();
    feedbackFor(e.team, () => showMsg(r && hasEgg(e) && lairOf(r) ? 'The dragon is after its egg: run!' : r ? 'Relic in hand, ' + RELIC_NAMES[relicKindOf(r)] + ': bring it to your Monastery' : 'Relic stored: ' + relicGoldPerMinute(mine) + ' gold a minute'));
    return;
  }
  if (e.path.length || !retryReady(e, RETRY.RELIC)) return;
  if (r) setUnitPath(e, findPath(Math.round(e.x), Math.round(e.y), r.x, r.y, e.id, 1)); else pathToContact(e, b);
  if (e.path.length) retryStamp(e, RETRY.RELIC, T30(20)); else if (retryFail(e, RETRY.RELIC, T30(30), 3)) done();
}
