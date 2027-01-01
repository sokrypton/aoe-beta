#!/usr/bin/env node
// ---- Sim behavior tests (Playwright driver) ----
// Fast, targeted PASS/FAIL assertions on GAME MECHANICS, driven headlessly on
// tools/sim.html (and index.html where the real menu flow matters). Covers:
//   1. ram garrison   — riders board/eject/survive, capacity, the REAL
//                       right-click command shape, loaded-ram speed
//   2. forward-building defense — AI attacks an enemy tower in its town
//   3. walled-archer  — a self-acquired unreachable shooter is disengaged
//                       from, not soaked (fixture: scenarios/walled-archer.savegame.json)
//   4. save v5        — RLE map + derived occupied + explored grids + TPS stamp
//                       round-trip checksum-exact; fog-off saves omit grids
//   5. fog option     — All-Visible matches skip the vision grids, AI intel
//                       goes omniscient, the SP menu radio drives the flag
//   6. large-army move — one group order, everyone arrives (movement/
//                       collision/formation regression, ex repro-largearmy)
//   7. walled-TC assault — select-all attack on a sealed TC: the WHOLE army
//                       engages and breaches (ex repro-attack-subset /
//                       repro-unreachable, now asserted)
//
// Complements tools/hud-tests.js (commands + DOM), tools/simulate.sh
// (whole-match health/determinism) and tools/mp-tests.js (live lockstep).
//
//   node tools/behavior-tests.js         # run everything, exit 1 on any FAIL
//   node tools/behavior-tests.js grep=ram  # only sections whose name matches

const fs = require('fs');
const path = require('path');
const { ROOT, requireChromium, parseArgs, startServer, launchBrowser } = require('./lib/harness');
const chromium = requireChromium();

const results = [];
function report(section, r){
  r.pass.forEach(p => { console.log(`PASS  [${section}] ${p}`); results.push(true); });
  r.fail.forEach(f => { console.log(`FAIL  [${section}] ${f}`); results.push(false); });
}

// Every section gets a fresh page on the given entry point. The in-page
// helpers (ok/silence) are injected so section bodies stay assertion-only.
async function withPage(browser, port, entry, fn){
  const page = await browser.newPage();
  await page.addInitScript(() => { window.__noHills = true; });   // flat ground: the tests click at flat-map points
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  await page.goto(`http://127.0.0.1:${port}${entry}`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof update === 'function');
  await page.evaluate(() => {
    window.playSound = () => {}; window.showMsg = () => {}; window.updateUI = window.updateUI || (() => {});
    window.__T = { pass: [], fail: [], ok(n, c){ (c ? this.pass : this.fail).push(n); } };
  });
  const r = await fn(page);
  await page.close();
  return r;
}

(async () => {
  const args = parseArgs(process.argv.slice(2));
  const only = args.grep || null;
  const srv = await startServer('/tools/sim.html');
  const port = srv.address().port;
  const browser = await launchBrowser(chromium, args.headed === '1');

  const sections = {

    // ------------------------------------------------ rollback block-grid sync
    // unitBlock is a derived per-tick pathfinding grid, NOT part of the snapshot.
    // A rollback/resync restore must rebuild it from the restored entities, else
    // a command on the first replayed tick (runScheduledCommands, before
    // update()'s own rebuild) pathfinds against the abandoned-future grid and
    // desyncs. AI self-play can't catch this (updateAI pathfinds AFTER the
    // rebuild), so it's asserted here against the real lockstepRestore path.
    'rollback-block-grid': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 11, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [0, 0],
        resources: [{ f: 200, w: 200, g: 100, s: 200 }, { f: 200, w: 200, g: 100, s: 200 }],
        entities: [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 40, y: 40, team: 1 }],
      });
      const eqGrid = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      createUnit('villager', 14, 20, 0);
      const blockers = [];
      for (let y = 17; y <= 23; y++) blockers.push(createUnit('villager', 20, y, 0));
      update(); // stamp the stationary blockers into unitBlock
      const snap = { t: tick, state: lockstepCaptureState() };
      const gridSnap = Int32Array.from(unitBlock); // correct grid for the snapshot world
      // Advance the world so the live grid diverges from the snapshot's.
      for (const b of blockers) b.x = 30;
      update(); // rebuilds unitBlock with the blockers now at x=30
      T.ok('setup: live grid diverged from snapshot', !eqGrid(unitBlock, gridSnap) && gridSnap.some(v => v !== 0));
      lockstepRestore(snap);
      T.ok('rollback restore rebuilds unitBlock to match restored world', eqGrid(unitBlock, gridSnap));
      return T;
    })),

    // --------------------------------------------- honor-system seat reclaim
    // The host offers an unknown-identity mid-match/save-load joiner the list of
    // reclaimable (disconnected, human, not-kicked) seats and binds their claim
    // (js/net.js reclaimableSeats / hostHandleClaimSeat). Driven directly on the
    // host decision logic with stub connections (the live multi-tab path is
    // tools/mp-tests.js).
    'seat-reclaim': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      netRole = 'host';
      mpMatchStarted = false;               // skip persistMpSessionMap (needs a live peer)
      window.onNetConnectionOpen = () => {}; // skip the heavy resume-state send
      teamControllers = [{ type: 'human' }, { type: 'human' }, { type: 'ai' }, { type: 'human' }];
      teamNames = ['Host', 'Red', 'CPU', 'Blue'];
      const stubConn = () => ({ send() {}, close() {}, on() {} });
      netGuests.clear();
      netGuests.set(1, { conn: null, seat: 1, token: 't1', tab: null, name: 'Red', connected: false, kicked: false, lastRecvAt: 0 });
      netGuests.set(2, { conn: null, seat: 2, token: 't2', tab: null, name: 'CPU', connected: false, kicked: false, lastRecvAt: 0 }); // AI seat
      netGuests.set(3, { conn: stubConn(), seat: 3, token: 't3', tab: null, name: 'Blue', connected: true, kicked: false, lastRecvAt: 0 });

      const list = reclaimableSeats();
      T.ok('offers only disconnected human seats', list.length === 1 && list[0].seat === 1 && list[0].name === 'Red');

      const conn = stubConn();
      hostHandleClaimSeat({ type: 'claim-seat', seat: 1, token: 'newdevice', tab: 'tabX', name: 'Red' }, conn);
      const r1 = netGuests.get(1);
      T.ok('claim binds the seat and rebinds the device token', r1.connected === true && r1.conn === conn && r1.token === 'newdevice');
      T.ok('claimed seat drops off the reclaimable list', reclaimableSeats().every(s => s.seat !== 1));

      hostHandleClaimSeat({ type: 'claim-seat', seat: 1, token: 'other', tab: null, name: 'x' }, stubConn());
      T.ok('a second claim cannot steal a taken seat', netGuests.get(1).conn === conn && netGuests.get(1).token === 'newdevice');

      hostHandleClaimSeat({ type: 'claim-seat', seat: 2, token: 'z', tab: null, name: 'z' }, stubConn());
      T.ok('an AI seat cannot be claimed', netGuests.get(2).connected === false && netGuests.get(2).conn === null);
      return T;
    })),

    // ------------------------------------------------ character mode
    // With the town on autopilot, a player-steered unit (possess) is never
    // dispatched by the AI; release hands it back; a save load clears it.
    'character-mode': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      window.__pendingMatchSeed = 21;
      setMapSize('small');
      restartGame('hard');
      gameStarted = true; gamePaused = true;
      const vils = entities.filter(e => e.team === 0 && e.utype === 'villager').sort((a, b) => a.id - b.id);
      const steered = vils[0];
      execCommand({ kind: 'autopilot', on: true }, 0);
      execCommand({ kind: 'possess', unitId: steered.id, on: true }, 0);
      T.ok('autopilot hands the seat to the AI', teamControllers[0].type === 'ai');
      for (let i = 0; i < 1500; i++) update();
      T.ok('the AI is dispatching the other villagers', vils.slice(1).some(v => v.task || v.buildTarget != null));
      T.ok('the steered villager was left alone', steered.possessed && !steered.task && steered.target == null);
      execCommand({ kind: 'possess', unitId: vils[1].id, on: true }, 0);
      T.ok('one steered unit per team', !steered.possessed && vils[1].possessed);
      execCommand({ kind: 'possess', unitId: vils[1].id, on: false }, 0);
      for (let i = 0; i < 1500; i++) update();
      T.ok('released, the AI takes it back', !!steered.task || steered.target != null);
      execCommand({ kind: 'possess', unitId: steered.id, on: true }, 0);
      applySavedGame(serializeGameForWire());
      T.ok('a save load clears steering', entities.every(e => !e.possessed));
      T.ok('autopilot marks a person present', seatHasPerson(0) && teamControllers[0].autopilot === true);
      T.ok('…a Hard one unless a level is named', teamControllers[0].difficulty === 'hard'); for (const level of ['easy', 'standard', 'hard', 'constructor']) { execCommand({ kind: 'autopilot', on: true, level }, 0); T.ok('…level ' + level, teamControllers[0].difficulty === (level === 'constructor' ? 'hard' : level) && teamControllers[0].autopilot); }
      execCommand({ kind: 'autopilot', on: false }, 0);
      T.ok('autopilot off returns the seat', teamControllers[0].type === 'human' && seatHasPerson(0));
      // Kicking a player hands the seat to the AI and frees their steered unit.
      const v1 = entities.find(e => e.team === 1 && e.type === 'unit');
      execCommand({ kind: 'possess', unitId: v1.id, on: true }, 1);
      execCommand({ kind: 'set-controller', t: 1, diff: 'hard' }, 0);
      T.ok('a kick releases the steered unit', !v1.possessed && teamControllers[1].type === 'ai' && !seatHasPerson(1));
      return T;
    })),

    // ------------------------------------------------ free rescue villager
    // Anti-softlock: the first villager queued while a team has 0 living
    // villagers is FREE (unitTrainCost, js/logic.js) — reachable at 0 food, one
    // at a time, and cancelling it refunds nothing (no resource mint).
    'free-villager': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'medium', seed: 3, numTeams: 2, controllers: ['human', 'ai'], ages: [0, 0], entities: [] });
      gameStarted = true; window.__headlessSim = true;
      const tc0 = createBuilding('TC', 15, 15, 0);
      const s0 = resourceStore(0); s0.food = 0; s0.wood = 0; s0.gold = 0; s0.stone = 0;
      T.ok('rescue villager is free at 0 food / 0 villagers', queueUnit(tc0, 'villager').ok === true && s0.food === 0);
      T.ok('only one free — second villager needs resources', queueUnit(tc0, 'villager').reason === 'resources');
      // Give food, queue a paid 2nd, then cancel the FREE first — refund must be 0.
      s0.food = 50;
      queueUnit(tc0, 'villager'); // paid, food -> 0
      const foodBeforeCancel = s0.food;
      execCancelQueue(tc0.id, 0, 0); // cancel the free one (idx 0)
      T.ok('cancelling the free villager refunds nothing (no mint)', s0.food === foodBeforeCancel);
      // A team that still has a villager pays full price.
      const tc1 = createBuilding('TC', 40, 40, 1);
      createUnit('villager', 41, 41, 1);
      resourceStore(1).food = 0;
      T.ok('no free villager while one is still alive', queueUnit(tc1, 'villager').reason === 'resources');
      // Losing the TC with the free villager still queued must not mint food.
      const tc2 = createBuilding('TC', 20, 20, 0);
      s0.food = 0;
      queueUnit(tc2, 'villager'); // free (team 0 still has 0 living villagers)
      tc2.hp = 1;
      damageEntity({ atk: 9999, team: 1, range: 0, type: 'unit', utype: 'militia', id: 77777, x: tc2.x, y: tc2.y }, tc2);
      T.ok('losing the TC with a free villager queued mints nothing', tc2.hp <= 0 && s0.food === 0);
      // ONE free villager per team: a second TC doesn't get its own (that pair could mint food via a cancel).
      const tc3 = createBuilding('TC', 30, 15, 0), tc4 = createBuilding('TC', 30, 30, 0);
      tc0.queue = []; tc0.freeVillagerQueued = false; s0.food = 0;
      T.ok('first TC: free', queueUnit(tc3, 'villager').ok === true);
      T.ok('second TC: not free while one is queued', queueUnit(tc4, 'villager').reason === 'resources');
      // A PAID villager keeps its price even if every villager dies before the cancel (the refund was re-derived).
      tc3.queue = []; tc3.freeVillagerQueued = false;
      const v = createUnit('villager', 31, 31, 0);
      s0.food = 50; queueUnit(tc3, 'villager');          // paid: a villager is alive
      v.hp = 0; handleDeath(v, 1);                        // …then the last villager dies
      execCancelQueue(tc3.id, 0, 0);
      T.ok('cancelling a paid villager refunds 50 food after the villagers died (' + s0.food + ')', s0.food === 50);
      return T;
    })),

    // ---------------------------------------------- town bell: nobody stays
    // Reported: "when I hit the bell some villagers stay to fight" — and later "when there is no place to garrison,
    // why villagers just stand?". A TC holds 15: the overflow neither fights on nor waits at the full door — it runs.
    'bell-overflow': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map:'medium', seed:8, numTeams:2, controllers:['human','ai'], ages:[1,1], entities:[] });
      gameStarted = true; window.__headlessSim = true;
      const tc = createBuilding('TC', 30, 30, 0); tc.complete = true;
      const cap = garrisonCap(tc);
      const foe = createUnit('militia', 33, 33, 1);
      const vils = [];
      for (let i = 0; i < cap + 6; i++) {            // MORE villagers than slots
        const v = createUnit('villager', 28 + (i % 6), 28 + ((i / 6) | 0), 0);
        if (v) { v.target = foe.id; v.task = 'chop'; v.gatherX = 32; v.gatherY = 33; vils.push(v); }  // every one of them is fighting (its job right by the raider)
      }
      T.ok('staged more villagers than the TC can hold', vils.length > cap);
      ringTownBell(0);
      const fighting = vils.filter(v => v.target != null);
      const running  = vils.filter(v => v.task === 'garrison');
      T.ok('NO villager is still fighting after the bell', fighting.length === 0);
      T.ok('the first ' + cap + ' run for cover', running.length === cap);
      // the overflow has nowhere to go: rather than wait at the full door in the raid, it runs from the soldier on it
      const away = v => { const g = v.order && v.order.kind === 'move' ? v.order : null;
        return !!g && Math.hypot(g.x - foe.x, g.y - foe.y) > Math.hypot(v.x - foe.x, v.y - foe.y); };
      T.ok('the overflow runs away from the raider instead of waiting at a full door',
           vils.filter(v => v.task !== 'garrison').every(away));
      // …and keeps running (its stashed job must not pull it straight back to the raider next tick)
      const overflow = vils.filter(v => v.task !== 'garrison'), d0 = overflow.map(v => Math.hypot(v.x - foe.x, v.y - foe.y));
      for (let i = 0; i < T30(90); i++) { foe.target = null; foe.x = 33; foe.y = 33; update(); }
      T.ok('three seconds on, the overflow is farther from the raider', overflow.every((v, i) => v.garrisonedIn || Math.hypot(v.x - foe.x, v.y - foe.y) > d0[i] + 1));
      // out-of-range villagers are still exempt (AoE2 bell range)
      const far = createUnit('villager', 30, 30 + 40, 0);
      if (far) { far.target = foe.id; ringTownBell(0);
        T.ok('a villager beyond the bell range is left working (AoE2 range rule)',
             far.task !== 'garrison'); }
      return T;
    })),

    // ---------------------------------------------- human clocks are unscaled
    // aiTimeMult must never touch a HUMAN team, and the research progress bar
    // must finish at exactly the tick the research applies (reported: "the
    // upgrade is applied faster than the progress bar").
    'human-clocks': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map:'medium', seed:7, numTeams:2, controllers:['human','ai'], ages:[1,1], entities:[] });
      gameStarted = true; window.__headlessSim = true;
      T.ok('human team has aiTimeMult 1', aiTimeMult(0) === 1);
      T.ok('AI team is scaled', aiTimeMult(1) > 1);
      // a human research must run exactly the authored ticks...
      T.ok('human research duration is unscaled',
           researchDurationFor(0,'forging') === UPGRADES.forging.researchTicks);
      T.ok('AI research duration IS scaled',
           researchDurationFor(1,'forging') > UPGRADES.forging.researchTicks);
      // ...and human unit training too
      const tc0 = createBuilding('TC', 30, 30, 0); tc0.complete = true;   // pop space, or queueUnit refuses
      const b = createBuilding('BARRACKS', 20, 20, 0); b.complete = true;
      resourceStore(0).food = 9999; resourceStore(0).gold = 9999; resourceStore(0).wood = 9999;
      queueUnit(b, 'militia');
      let ticks = 0; const before = entities.filter(e => e.utype === 'militia' && e.team === 0).length;
      while (ticks < UNITS.militia.trainTime * 3 &&
             entities.filter(e => e.utype === 'militia' && e.team === 0).length === before) {
        updateBuildingTraining(b); ticks++;
      }
      T.ok('a human militia trains in exactly its authored time',
           ticks === UNITS.militia.trainTime, 'took ' + ticks + ' vs ' + UNITS.militia.trainTime);
      // bar vs completion: the fill must read 100% on the tick it applies
      tc0.research = { target: 'forging', tick: 0 };
      const dur = researchDurationFor(0, 'forging');
      let t2 = 0;
      while (tc0.research && t2 < dur * 3) { updateBuildingResearch(tc0); t2++; }
      T.ok('research applies on exactly the bar\'s final tick', t2 === dur, 'applied at ' + t2 + ', bar length ' + dur);
      // AI training: the progress bars read trainDurationFor, so a scaled
      // (slower) AI unit's bar never overshoots and fills on its spawn tick.
      createBuilding('TC', 60, 60, 1).complete = true;
      const b1 = createBuilding('BARRACKS', 50, 50, 1); b1.complete = true;
      resourceStore(1).food = 9999; resourceStore(1).gold = 9999; resourceStore(1).wood = 9999;
      queueUnit(b1, 'militia');
      const n1 = entities.filter(e => e.utype === 'militia' && e.team === 1).length, len = trainDurationFor(1, 'militia');
      let t3 = 0, maxFill = 0;
      while (t3 < len * 3 && entities.filter(e => e.utype === 'militia' && e.team === 1).length === n1) {
        updateBuildingTraining(b1); t3++;
        if (b1.queue.length) maxFill = Math.max(maxFill, b1.trainTick / trainDurationFor(1, b1.queue[0]));
      }
      T.ok('an AI unit spawns on exactly its bar\'s final tick', t3 === len, 'spawned at ' + t3 + ', bar length ' + len);
      T.ok('an AI training bar never runs past full', maxFill <= 1, 'peaked at ' + maxFill);
      return T;
    })),

    // ---------------------------------------------- the barracks' yard guard
    // One spearman of the building's (e.guard, logic.js updateBarracksGuard): strikes as a spearman (atk 3, +15 vs
    // cavalry, a 3 s reload) whatever is within MELEE_RANGE of the fenced yard, never leaving it; nothing farther.
    'barracks-yard-guard': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map:'medium', seed:6, numTeams:2, controllers:['human','human'], ages:[1,0], entities:[] });
      gameStarted = true; window.__headlessSim = true;
      for (let y = 40; y < 60; y++) for (let x = 14; x < 38; x++) { const t = map[y][x]; if (!t.occupied) { t.t = TERRAIN.GRASS; t.res = 0; } }
      passabilityChangedAt(14, 40, 24, 20);
      const bk = createBuilding('BARRACKS', 22, 46, 0); bk.complete = true;
      const mil = createUnit('militia', 22, 50, 1), sc = createUnit('scout', 24.5, 49.6, 1), far = createUnit('militia', 30, 58, 1);
      const hp = [mil.hp, sc.hp, far.hp]; let outside = 0, strikes = [];
      for (let i = 0; i < TPS * 30; i++) { update(); const g = bk.guard; if (!g) continue;
        const c = barracksYardClamp(bk, g.x, g.y); if (Math.hypot(c.x - g.x, c.y - g.y) > 1e-6) outside++;
        if (g.cd === UNITS.spearman.rof - 1) strikes.push(tick); }
      T.ok('guard: a spearman\'s reload between strikes', strikes.length > 2 && strikes[1] - strikes[0] === UNITS.spearman.rof);
      T.ok('guard: the scout in reach takes the cavalry bonus and falls', sc.hp <= 0 && (hp[1] - Math.max(0, sc.hp)) >= 3 * 18 - 18);
      T.ok('guard: the militia in reach is struck', hp[0] - mil.hp > 0 && (hp[0] - mil.hp) % 3 === 0);
      T.ok('guard: the one out of reach is untouched', far.hp === hp[2]);
      T.ok('guard: never outside the fence', outside === 0);
      return T;
    })),

    // ---------------------------------------------- age-scaled building HP
    // AoE2 buildings gain HP each age (House 550/750/900, Barracks
    // 1200/1500/1800). Ours were flat at the Dark-Age figure forever.
    'building-hp-by-age': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map:'medium', seed:6, numTeams:2, controllers:['human','ai'], ages:[0,0], entities:[] });
      gameStarted = true; window.__headlessSim = true;
      teamAge[0] = 0;
      const h = createBuilding('HOUSE', 20, 20, 0); h.complete = true;
      const b = createBuilding('BARRACKS', 24, 20, 0); b.complete = true;
      const tc = createBuilding('TC', 30, 30, 0); tc.complete = true;
      T.ok('Dark Age house is 550', h.maxHp === 550);
      T.ok('Dark Age barracks is 1200', b.maxHp === 1200);
      // half-wreck the barracks, then advance — damage must stay proportional
      b.hp = b.maxHp / 2;
      teamAge[0] = 1; rescaleTeamBuildingHp(0);
      T.ok('Feudal house rises to 750', h.maxHp === 750);
      T.ok('Feudal barracks rises to 1500', b.maxHp === 1500);
      T.ok('an UNDAMAGED building is topped up exactly', h.hp === 750);
      T.ok('a half-wrecked building stays half-wrecked', b.hp === 750);
      T.ok('the Town Centre does NOT scale (flat in DE)', tc.maxHp === 2400);
      teamAge[0] = 2; rescaleTeamBuildingHp(0);
      T.ok('Castle house rises to 900', h.maxHp === 900);
      T.ok('Castle barracks rises to 1800', b.maxHp === 1800);
      // a building founded later starts at the current age's ceiling
      const h2 = createBuilding('HOUSE', 26, 26, 0);
      T.ok('a house built IN Castle starts at 900', h2.maxHp === 900);
      return T;
    })),

    // ---------------------------------------------- attack-line split (DE)
    // DE's Forging/Iron Casting are infantry+cavalry only; archers have their
    // own line (Fletching -> Bodkin Arrow). Ours gave archers BOTH, so they
    // double-dipped the melee cards.
    'attack-lines': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map:'medium', seed:4, numTeams:2, controllers:['human','ai'], ages:[2,2], entities:[] });
      gameStarted = true; window.__headlessSim = true;
      const mk = t => ({ mil: createUnit('militia',20,20,t), arc: createUnit('archer',22,20,t) });
      const base = mk(0);
      const baseMilAtk = base.mil.atk, baseArcAtk = base.arc.atk, baseArcRange = base.arc.range;
      const give = k => { teamTechs[0] |= (1 << UPGRADE_BITS[k]); UPGRADES[k].apply && UPGRADES[k].apply(0); };
      give('forging');
      T.ok('Forging gives MELEE +1 attack', base.mil.atk === baseMilAtk + 1);
      T.ok('Forging does NOT touch archers (DE: infantry+cavalry only)', base.arc.atk === baseArcAtk);
      give('iron_casting');
      T.ok('Iron Casting is melee-only too', base.mil.atk === baseMilAtk + 2 && base.arc.atk === baseArcAtk);
      give('fletching');
      T.ok('Fletching gives archers +1 attack AND +1 range',
           base.arc.atk === baseArcAtk + 1 && base.arc.range === baseArcRange + 1);
      give('bodkin_arrow');
      T.ok('Bodkin Arrow adds the second archer step',
           base.arc.atk === baseArcAtk + 2 && base.arc.range === baseArcRange + 2);
      T.ok('archer and melee attack lines end level (+2 each)',
           (base.arc.atk - baseArcAtk) === (base.mil.atk - baseMilAtk));
      T.ok('Bodkin needs Fletching first', TECH_PREREQ.bodkin_arrow === 'fletching');
      return T;
    })),

    // ---------------------------------------------- wall ring vs buildings
    // Placement only asked canPlace, so a house could land ON a planned ring
    // tile after the ring was planned; the wall loop then marked it done
    // ("already our building") and the perimeter got a 550hp house where a
    // 1800hp wall belonged.
    'ring-not-houses': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map:'medium', seed:3, numTeams:2, controllers:['ai','ai'], ages:[1,1], entities:[] });
      gameStarted = true; window.__headlessSim = true; window.fogDisabled = true; updateFog();
      const tc = createBuilding('TC', 30, 30, 0);
      const ai = AI_STATES[0];
      ai.wallPlan = computeAIWallRing(ai, tc, 6);
      const onRing = ai.wallPlan[0];
      T.ok('a plan exists to test against', !!onRing);
      // a HOUSE may not be sited on a ring tile...
      T.ok('house placement is refused on the wall ring',
           aiOnWallRing(ai, onRing.x, onRing.y, 1, 1, 'HOUSE') === true);
      // ...but the ring pieces themselves are exempt
      T.ok('walls/gates/towers are exempt (they ARE the ring)',
           aiOnWallRing(ai, onRing.x, onRing.y, 1, 1, 'WALL') === false &&
           aiOnWallRing(ai, onRing.x, onRing.y, 1, 1, 'TOWER') === false);
      // a tile well inside the ring is fine
      T.ok('inside the ring is still buildable', aiOnWallRing(ai, 30, 30, 1, 1, 'HOUSE') === false);
      return T;
    })),

    // ---------------------------------------------- starting sheep
    // Every one stands where its town's people can walk to, none in a glade shut in by trees.
    // ---------------------------------------------- a clumped army sets out
    // Ordered away while still crossing each other's paths, some of them sent back again: their leader keeps his pace.
    'clump-marches': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T; let worst = 1e9; const all = [];
      for (const [wait, bx, by] of [[2, 66, 46], [4, 70, 44], [6, 62, 40], [8, 66, 50], [10, 58, 52]]) {
        window.__pendingMatchSeed = 3; NUM_TEAMS = 2; setMapSize('medium'); restartGame('hard');
        teamControllers = [{ type: 'human' }, { type: 'human' }]; entities = entities.filter(e => e.type === 'building'); entitiesById.clear(); entities.forEach(e => entitiesById.set(e.id, e));
        for (let y = 20; y < 70; y++) for (let x = 10; x < 90; x++) if (!map[y][x].occupied) map[y][x] = { t: TERRAIN.GRASS, res: 0, occupied: null };
        passabilityChangedAt(0, 0, MAP, MAP);
        const U = []; for (let i = 0; i < 32; i++) U.push(createUnit(i % 8 === 7 ? 'ram' : i % 4 === 3 ? 'spearman' : 'archer', 60 + i % 6, 42 + (i / 6 | 0), 0));
        const go = (x, y) => { selected = U.slice(); myTeam = 0; execCommand({ kind: 'command', unitIds: U.map(u => u.id), tileX: x, tileY: y, team: 0 }, 0); };
        go(74, 52); for (let i = 0; i < wait * TPS; i++) update(); go(30, 44); const lead = U.find(u => u.order && u.order.kind === 'move'), x0 = lead.x, back = U.filter(u => u !== lead).slice(0, 8);
        for (let i = 0; i < 4 * TPS; i++) update(); execCommand({ kind: 'command', unitIds: back.map(u => u.id), tileX: bx, tileY: by, team: 0 }, 0);
        for (let i = 0; i < 36 * TPS; i++) update(); worst = Math.min(worst, x0 - lead.x); all.push((x0 - lead.x).toFixed(1));
      }
      T.ok(`he makes ${all.join(', ')} tiles in 40 s`, worst > 11);
      return T;
    })),

    // ---------------------------------------------- what the AI knows and where it goes
    'ai-field-sense': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T, set = seed => { window.__pendingMatchSeed = seed; NUM_TEAMS = 2; setMapSize('medium'); restartGame('hard'); teamControllers = [{ type: 'human' }, { type: 'ai', difficulty: 'hard' }]; resetAIStates(); };
      let near = 1e9; for (let s = 1; s <= 40; s++) { set(s); for (const b of entities.filter(e => e.utype === 'bear')) for (const q of STARTS) { const c = footprintCenter(teamTC(q.team)); near = Math.min(near, dist(b, c)); } }
      T.ok(`no bear lives near a town (${near.toFixed(1)} tiles)`, near >= 22);
      set(5); const ai = AI_STATES[1], tc = teamTC(0), home = teamTC(1); for (let i = 0; i < 5; i++) update();
      updateAIIntel(ai, home); T.ok('an unseen Town Center is not known', !ai.intel.tcSeen);
      tc.seenBy = 2; updateAIIntel(ai, home); T.ok('one its scout rode past is remembered', ai.intel.tcSeen && ai.intel.tcX === tc.x && ai.intel.tcY === tc.y);
      const at = centerTile(home); T.ok('quiet ground at home', !aiArmyInTown(ai, at));
      createUnit('ram', at.x + 5, at.y + 4, 0); for (let i = 0; i < 3; i++) update(); T.ok('a ram in sight: no Town Center goes up there', aiArmyInTown(ai, at));
      // its field army at an empty spot, a villager seen across the map: not its business
      set(5); const A = AI_STATES[1], S = []; for (let i = 0; i < 6; i++) S.push(createUnit('militia', 50 + i % 3, 40 + (i / 3 | 0), 1));
      const far = createUnit('villager', 88, 70, 0), eye = createUnit('scout', 86, 70, 1); eye.stance = 'standground'; for (let i = 0; i < 3; i++) update();
      A.squad = { state: SQ_ATTACK, x: 51, y: 41, raid: 0, power: 1, since: A.tick, best: null, ids: S.map(m => m.id) };
      aiFieldSquad(A, teamTC(1), aiProfileFor(1), false); T.ok('seen, but far off: let be', entityVisibleToTeam(far, 1) && S.every(m => !m.target));
      const sp = findSpawnTile(54, 42, 4, null, false, null, (x, y) => regionReaches(S[0].x, S[0].y, x, y, S[0].id, 0)), by = createUnit('villager', sp.x, sp.y, 0); for (let i = 0; i < 3; i++) update(); A.handsBusy = 0; _handKeys.clear(); aiFieldSquad(A, teamTC(1), aiProfileFor(1), false);
      T.ok('one near by: taken on', S.some(m => m.target === by.id));
      return T;
    })),

    // ---------------------------------------------- what the first agent matches tripped over
    'march-no-fights': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T; window.__pendingMatchSeed = 3; NUM_TEAMS = 2; setMapSize('medium'); restartGame('hard');
      teamControllers = [{ type: 'human' }, { type: 'human' }]; entities = entities.filter(e => e.btype === 'TC'); entitiesById.clear(); entities.forEach(e => entitiesById.set(e.id, e));
      for (let y = 20; y < 70; y++) for (let x = 10; x < 90; x++) if (!map[y][x].occupied) map[y][x] = { t: TERRAIN.GRASS, res: 0, occupied: null };
      passabilityChangedAt(0, 0, MAP, MAP);
      const U = []; for (let i = 0; i < 24; i++) U.push(createUnit(i % 6 === 5 ? 'ram' : 'knight', 56 + i % 6, 41 + (i / 6 | 0), 0));
      for (let y = 20; y < 70; y++) if (y !== 43) map[y][47] = { t: TERRAIN.STONE, res: 900, occupied: null }; passabilityChangedAt(47, 20, 1, 50);   // (one gap, houses about it)
      for (const [x, y] of [[50, 40], [50, 45], [44, 40], [44, 45], [52, 40], [52, 46]]) { const h = createBuilding('HOUSE', x, y, 1); h.complete = true; h.hp = h.maxHp; }
      for (let i = 0; i < 3; i++) update();
      myTeam = 0; execCommand({ kind: 'command', unitIds: U.map(u => u.id), tileX: 30, tileY: 43, team: 0 }, 0);
      let fights = 0; for (let i = 0; i < 110 * TPS && U.some(u => u.order && u.order.kind === 'move'); i++) { update(); fights += U.filter(u => u.target).length; }
      T.ok(`a column under way picks no fight (${fights})`, fights === 0);
      const left = U.filter(u => simHypot(u.x - 30, u.y - 43) > 16).length;
      T.ok(`and all of it comes through the gap (${left} left behind)`, left === 0);
      for (let i = 0; i < 6 * TPS; i++) update(); const foe = createUnit('militia', Math.round(U[0].x) + 3, Math.round(U[0].y), 1); let took = false; for (let i = 0; i < 4 * TPS; i++) { update(); took = took || U.some(u => u.target === foe.id); }
      T.ok('arrived, they fight as ever', took);
      return T;
    })),

    'villager-goes-to-work': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T, set = () => { window.__pendingMatchSeed = 3; NUM_TEAMS = 2; setMapSize('medium'); restartGame('hard'); teamControllers = [{ type: 'human' }, { type: 'human' }]; myTeam = 0; for (let i = 0; i < 5; i++) update(); };
      // builds a farm beside a house going up: farms it
      set(); const tc = teamTC(0), v = entities.find(e => e.team === 0 && e.utype === 'villager'), spot = (w, h, t) => { for (let r = 6; r < 16; r++) for (let y = tc.y - r; y <= tc.y + r; y++) for (let x = tc.x - r; x <= tc.x + r; x++) if (canPlace(t, x, y, 0, true)) return { x, y }; throw new Error('no spot for ' + t + ' by ' + tc.x + ',' + tc.y); };
      const f = spot(2, 2, 'FARM'), farm = createBuilding('FARM', f.x, f.y, 0), h = spot(2, 2, 'HOUSE'), house = createBuilding('HOUSE', h.x, h.y, 0);
      for (const b of [farm, house]) { b.complete = false; b.buildProgress = 0; b.hp = 1; }
      execCommand({ kind: 'command', unitIds: [v.id], tileX: f.x, tileY: f.y, buildTargetId: farm.id, team: 0 }, 0);
      for (let i = 0; i < 90 * TPS && !farm.complete; i++) update();
      T.ok('the farm stands', farm.complete); for (let i = 0; i < 2 * TPS; i++) update();
      T.ok(`its builder farms it (${v.task})`, v.task === 'farm' && !house.complete);
      // a flag beside a sheep: the new villager butchers it
      set(); const tc2 = teamTC(0), s = createUnit('sheep', tc2.x + 7, tc2.y + 2, 0); for (let i = 0; i < 3; i++) update();
      execCommand({ kind: 'rally', bldgId: tc2.id, tileX: Math.round(s.x), tileY: Math.round(s.y), team: 0 }, 0);
      const had = new Set(entities.map(e => e.id)); execCommand({ kind: 'train-unit', bldgId: tc2.id, utype: 'villager', team: 0 }, 0);
      let nv; for (let i = 0; i < 60 * TPS && !nv; i++) { update(); nv = entities.find(e => !had.has(e.id) && e.utype === 'villager'); }
      const t = nv && nv.target && entitiesById.get(nv.target); T.ok('a new villager takes the sheep at the flag', !!t && /^sheep/.test(t.utype));
      // Auto Reseed: paid from the wood as a farm runs out
      const st = resourceStore(0); st.wood = 200; st.prepaidFarms = 0; T.ok('not known to begin with', !hasUpgrade(0, 'auto_reseed'));
      const g = spot(2, 2, 'FARM') || f, fm = createBuilding('FARM', g.x, g.y, 0); fm.complete = true; plantFarm(fm, 0);
      const w = entities.find(e => e.team === 0 && e.utype === 'villager'); w.task = 'farm'; w.gatherX = g.x; w.gatherY = g.y;
      applyTech(0, 'auto_reseed'); map[g.y][g.x].res = 1; for (let i = 0; i < 40 * TPS && st.wood === 200; i++) update();
      T.ok(`replanted for 60 wood (${st.wood})`, st.wood === 140 && !fm.exhausted && map[g.y][g.x].res > 100);
      return T;
    })),

    'sheep-reachable': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T; let shut = 0, short = 0;
      for (let seed = 1; seed <= 12; seed++) {
        window.__pendingMatchSeed = seed; NUM_TEAMS = seed % 2 ? 2 : 4; setMapSize(seed % 2 ? 'medium' : 'large'); restartGame('hard');
        const sheep = entities.filter(e => e.utype === 'sheep'), tcs = STARTS.map(s => teamTC(s.team));
        if (sheep.length !== 12 * NUM_TEAMS) short++;
        shut += sheep.filter(e => !tcs.some(tc => regionReaches(tc.rallyX, tc.rallyY, e.x, e.y, null, 0))).length;
      }
      T.ok(`none is out of reach (${shut})`, shut === 0);
      T.ok(`each town has its twelve (${short} maps short)`, short === 0);
      return T;
    })),

    // ---------------------------------------------- wall ring along the shore
    // It follows a slanting shore corner to corner (no stairs), and still closes.
    'ring-slants': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T; let stairs = 0, shore = 0, open = 0;
      for (const seed of [1, 2, 3, 4]) {
        window.__pendingMatchSeed = seed; NUM_TEAMS = 2; setMapSize('medium'); restartGame('hard');
        teamControllers = [{ type: 'ai', difficulty: 'hard' }, { type: 'ai', difficulty: 'hard' }]; resetAIStates();
        for (const t of [0, 1]) {
          const tc = teamTC(t), plan = computeAIWallRing(AI_STATES[t], tc, 11), on = new Set(plan.map(q => q.x + ',' + q.y)), at = (x, y) => on.has(x + ',' + y);
          for (const q of plan) if (q.side === 'C') { shore++; if ((at(q.x - 1, q.y) || at(q.x + 1, q.y)) && (at(q.x, q.y - 1) || at(q.x, q.y + 1))) stairs++; }
          for (const q of plan) if (!terrainBarrier(q.x, q.y)) createBuilding('WALL', q.x, q.y, t).complete = true;
          passabilityChangedAt(0, 0, MAP, MAP); if (!aiBaseSealed(tc, AI_STATES[t].wallRadiusUsed)) open++;
        }
      }
      T.ok(`shore runs planned (${shore} tiles)`, shore > 50);
      T.ok(`hardly a stair among them (${stairs})`, stairs * 20 < shore);
      T.ok(`every ring closes (${open} open)`, open === 0);
      return T;
    })),

    // ---------------------------------------------- scoutless base survey
    // ai.baseSurveyed only advanced inside controlAIScouts' per-scout loop, so
    // an AI whose scout died early never completed the lap — and planAIWalls
    // blocks on it, meaning that AI silently never walled again for the whole
    // match. Scoutless AIs now fall back to testing whether the ring band is
    // explored (which is what the lap establishes).
    'scoutless-survey': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'medium', seed: 9, numTeams: 2,
                     controllers: ['ai', 'ai'], ages: [1, 1], entities: [] });
      gameStarted = true; window.__headlessSim = true;
      const tc = createBuilding('TC', 30, 30, 0);
      const ai = AI_STATES[0];
      ai.baseSurveyed = false; ai.surveyIdx = 0;
      // Fog OFF makes every tile count as explored, so the ring band reads as
      // surveyed — the same state a real base's own vision reaches.
      window.fogDisabled = true;
      controlAIScouts(ai, [], tc);                       // no scouts at all
      T.ok('scoutless AI with an explored ring band completes the survey',
           ai.baseSurveyed === true);
      // With the band genuinely unknown it must NOT claim to be surveyed.
      const ai2 = AI_STATES[1];
      const tc2 = createBuilding('TC', 70, 70, 1);
      ai2.baseSurveyed = false; ai2.surveyIdx = 0;
      window.fogDisabled = false;
      if (typeof teamExploredGrid !== 'undefined' && teamExploredGrid && teamExploredGrid[1])
        teamExploredGrid[1].fill(0);
      controlAIScouts(ai2, [], tc2);
      T.ok('unexplored ring band does NOT count as surveyed', ai2.baseSurveyed === false);
      window.fogDisabled = true;
      return T;
    })),

    // ---------------------------------------------- ally market / trade route
    // An AI that stalls below its maxAge used to never build a Market, so it
    // never traded — and in a team game that left its ALLY (often the human)
    // with no trade partner either. A standing ally Market is now its own
    // trigger. The Castle-age gate must still hold when there's no partner.
    'ally-market': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const stage = (withAllyMarket) => {
        loadScenario({ map: 'medium', seed: 5, numTeams: 4,
                       controllers: ['ai', 'ai', 'ai', 'ai'], ages: [1, 1, 1, 1], entities: [] });
        gameStarted = true; window.__headlessSim = true;
        teamAlliance = [0, 0, 1, 1];              // 0+1 allied vs 2+3
        teamAge[0] = 1; teamAge[1] = 1;           // Feudal: Market unlocked, below maxAge (2)
        const tc0 = createBuilding('TC', 20, 20, 0);
        const tc1 = createBuilding('TC', 44, 44, 1);
        if (withAllyMarket) { const m = createBuilding('MARKET', 24, 20, 0); m.complete = true; }
        // Team 1: plenty of villagers + resources, deliberately NO army, so the
        // only thing that can gate it is the tech/army rule under test.
        const vils = [];
        for (let i = 0; i < 12; i++) vils.push(createUnit('villager', 42 + (i % 4), 42 + ((i / 4) | 0), 1));
        const r = resourceStore(1);
        r.food = 500; r.wood = 600; r.gold = 400; r.stone = 200;   // not starving -> emergency path off
        const ai = AI_STATES[1];
        const profile = AI_LEVELS[(teamControllers[1] && teamControllers[1].difficulty) || 'easy'];
        planAIMarket(ai, tc1, vils.filter(Boolean), profile);
        return !!aiOwnMarket(1);
      };
      T.ok('ally Market standing -> a Feudal AI builds its own (trade route opens)', stage(true) === true);
      T.ok('no ally Market -> the Castle-age gate still holds', stage(false) === false);
      return T;
    })),

    // ---------------------------------------------- garrison: foot units only (AoE2)
    // A Town Center / tower takes villagers, infantry and archers — never
    // cavalry. The rule is canGarrisonIn's, so every boarding path (button,
    // bell, AI shelter, rally) shares it.
    // A camp is never founded at a remnant the planner itself counts as spent (AI_CAMP_LIVE_MIN) — that stacked
    // mining camps side by side as each new one was retired at once.
    'ai-camp-no-remnant': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'medium', seed: 5, numTeams: 2, controllers: ['ai', 'ai'], ages: [1, 1], entities: [] });
      gameStarted = true; window.__headlessSim = true;
      for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) { const c = map[y][x]; c.t = TERRAIN.GRASS; c.res = 0; }
      teamExploredGrid[0].fill(1);
      const tc = createBuilding('TC', 20, 20, 0); tc.complete = true;
      const ai = AI_STATES[0] = freshAIState(0);
      const gold = (x, y) => { map[y][x].t = TERRAIN.GOLD; map[y][x].res = 800; };
      gold(34, 21); gold(35, 21);
      T.ok('no camp at a 2-tile remnant', findAIDropSite(ai, TERRAIN.GOLD, 'MCAMP', tc, true, [tc], AI_DROP_COVER) === null);
      gold(35, 22);
      T.ok('a camp at a live (3-tile) deposit', !!findAIDropSite(ai, TERRAIN.GOLD, 'MCAMP', tc, true, [tc], AI_DROP_COVER));
      return T;
    })),
    'garrison-foot-only': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'medium', seed: 5, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], entities: [] });
      gameStarted = true; window.__headlessSim = true;
      const tc = createBuilding('TC', 20, 20, 0); tc.complete = true;
      const tw = createBuilding('TOWER', 30, 20, 0); tw.complete = true;
      // buildings shelter villagers only (soldiers fight — the AI's rule as the player's); a ram carries soldiers on foot, never villagers
      for (const [ut, ok] of [['villager', true], ['militia', false], ['archer', false], ['knight', false], ['scout', false]])
        for (const b of [tc, tw]) T.ok(`${ut} ${ok ? 'may' : 'may not'} garrison in a ${b.btype}`, canGarrisonIn(b, 0, createUnit(ut, 25, 25, 0)) === ok);
      const ram = createUnit('ram', 40, 40, 0);
      for (const [ut, ok] of [['villager', false], ['militia', true], ['spearman', true], ['archer', true], ['scout', false], ['knight', false]])
        T.ok(`${ut} ${ok ? 'may' : 'may not'} ride a ram`, canGarrisonIn(ram, 0, createUnit(ut, 41, 41, 0)) === ok);
      return T;
    })),

    // ---------------------------------------------- logic review 2026-10-04
    // Archer range techs reach combat (not just the acquire scan) and reach archers trained after them; buildings
    // shelter foot units only; a carcass on a foundation doesn't hold its construction forever.
    'logic-review': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const stage = () => { loadScenario({ map: 'medium', seed: 5, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], entities: [] });
        gameStarted = true; window.__headlessSim = true; };
      stage();
      applyTech(0, 'fletching'); applyTech(0, 'bodkin_arrow');
      const a = createUnit('archer', 20, 20, 0), foe = createUnit('militia', 25.5, 20, 1);
      T.ok('an archer trained after Fletching + Bodkin has range 6', a.range === 6);
      T.ok('…and can strike a foe 5.5 tiles off', inWeaponRange(a, foe));
      stage();
      const tc = createBuilding('TC', 20, 20, 0); tc.complete = true;
      for (const [ut, ok] of [['militia', false], ['villager', true], ['ram', false], ['tradecart', false], ['scout', false]])
        T.ok(`a ${ut} ${ok ? 'may' : 'may not'} garrison in a TC`, canGarrisonIn(tc, 0, createUnit(ut, 26, 26, 0)) === ok);
      stage();
      const h = createBuilding('HOUSE', 30, 30, 0); h.complete = false; h.buildProgress = 0; passabilityChangedAt(h.x, h.y, h.w, h.h);
      const c = createUnit('sheep_carcass', 30, 30, GAIA_TEAM);
      T.ok('a carcass on a foundation does not hold its construction', !footprintOccupiedByOther(h));
      const v = createUnit('villager', 29, 30, 0); v.task = 'build'; v.buildTarget = h.id;
      for (let i = 0; i < 120; i++) update();
      const inside = Math.round(c.x) >= h.x && Math.round(c.x) < h.x + h.w && Math.round(c.y) >= h.y && Math.round(c.y) < h.y + h.h;
      T.ok('…the site goes up and the carcass is set down outside it, not walled in', h.buildProgress > 0 && !inside && c.hp > 0);
      stage();
      const m = createUnit('militia', 40, 40, 0), far = createUnit('militia', 60, 40, 1), stab = createUnit('militia', 41, 40, 1);
      m.target = far.id; stampUnreachable(m, far.id, UNREACH_UNIT_TICKS);
      damageEntity(stab, m);
      T.ok('a unit waiting out an unreachable target fights back at one stabbing it', m.target === stab.id);
      const m2 = createUnit('militia', 44, 44, 0), far2 = createUnit('militia', 47, 44, 1), stab2 = createUnit('militia', 45, 44, 1);
      m2.target = far2.id; damageEntity(stab2, m2);
      T.ok('…while one on a reachable target keeps it (no AoE2 target-hopping)', m2.target === far2.id);
      // second pass
      stage();
      const tc2 = createBuilding('TC', 10, 10, 0); tc2.complete = true;
      const bv = createUnit('villager', 30, 10, 0); bv.task = 'garrison'; bv.garrisonTarget = tc2.id;
      const raider = createUnit('militia', 31, 10, 1); damageEntity(raider, bv);
      T.ok('a villager running for shelter does not turn to fight', bv.task === 'garrison' && bv.target !== raider.id);
      stage();
      const mill = createBuilding('MILL', 20, 20, 0); mill.complete = true; mill.hp = mill.maxHp - 1; mill.buildProgress = mill.buildTime;
      resourceStore(0).wood = 500; resourceStore(0).stone = 500;
      const crew = [createUnit('villager', 19, 20, 0), createUnit('villager', 20, 19, 0), createUnit('villager', 22, 21, 0)];
      crew.forEach(v => { v.task = 'build'; v.buildTarget = mill.id; });
      for (let i = 0; i < 200 && mill.hp < mill.maxHp; i++) update();
      for (let i = 0; i < 5; i++) update();
      T.ok('a finished repair leaves its whole crew idle (AoE2), not dispatched to the building\'s work',
        mill.hp >= mill.maxHp && crew.every(v => !v.task && !v.buildTarget && v.gatherX < 0));
      stage();
      AI_STATES[0] = freshAIState(0); AI_STATES[0].dangerZones = [{ x: 30, y: 30, until: tick + 9999 }];
      T.ok('a human seat with a dormant AI brain gets no AI flee rule', aiVillagerSafeAt(0, 30, 30));
      stage();
      for (const tm of [0, 1]) { const tcx = createBuilding('TC', 5 + tm * 60, 5, tm); tcx.complete = true; } // (no buildings = both conquered: update() idles)
      const k = createUnit('militia', 40, 40, 0), prey = createUnit('archer', 46, 40, 1);
      k.target = prey.id; pathUnitTo(k, 46, 40); prey.hp = 0; handleDeath(prey, 0); update();
      T.ok('a unit stops walking once its target is dead', k.path.length === 0);
      // third pass: commands + gates
      stage();
      const house = createBuilding('HOUSE', 20, 20, 0); house.complete = true;
      const nBefore = entities.length;
      execCommand({ kind: 'train-unit', bldgId: house.id, utype: 'dragon' }, 0);
      T.ok('a forged train command (a House training a dragon) is refused', entities.length === nBefore && !(house.queue || []).length);
      stage();
      const tcA = createBuilding('TC', 10, 10, 0), tcB = createBuilding('TC', 30, 10, 0); tcA.complete = tcB.complete = true;
      teamAge[0] = 0; resourceStore(0).food = 2000;
      execResearch(tcA, 'age'); const afterOne = resourceStore(0).food; execResearch(tcB, 'age');
      T.ok('a second TC cannot charge the age-up again', !tcB.research && resourceStore(0).food === afterOne);
      stage();
      const pal = createBuilding('WALL', 40, 40, 0); pal.complete = true; pal.hp = pal.maxHp;
      const st = resourceStore(0); st.wood = 0; st.stone = 500;
      applyStoneUpgrade([pal], 0); deleteOwnedEntity(pal);
      T.ok('upgrading a palisade then cancelling the site mints no wood', st.wood === 0 && st.stone === 500);
      const pal2 = createBuilding('WALL', 42, 40, 0); pal2.complete = true; pal2.hp = pal2.maxHp;
      st.wood = 0; st.stone = 500;
      applyStoneUpgrade([pal2], 0); const salvaged = st.wood; st.wood = 0;   // the salvage, spent
      deleteOwnedEntity(pal2);
      T.ok('…nor when the salvage was spent before cancelling (it comes off the refund)', salvaged > 0 && st.wood === 0 && st.stone === 500 - salvaged);
      stage();
      const gate = createBuilding('GATE', 50, 50, 0, 3, 1); gate.complete = true;
      const tw = createBuilding('TOWER', 49, 50, 0); tw.complete = true;
      const g1 = createUnit('militia', 49.5, 50.5, 0);
      const swing = n => { for (let i = 0; i < n; i++) { tick++; updateGates(); } };   // (updateGates runs on even ticks)
      swing(20);
      T.ok('control: a unit standing at the tower corner does open the gate', gate.isOpen);
      enterGarrison(g1, tw); swing(20);
      T.ok('a unit sheltering in the tower beside a gate does not hold the gate open', !gate.isOpen);
      stage(); window.fogDisabled = false;
      for (const tm of [0, 1]) { const tcx = createBuilding('TC', 5 + tm * 60, 5, tm); tcx.complete = true; }
      const enemyTC = entities.find(b => b.btype === 'TC' && b.team === 1);
      const att = createUnit('militia', 12, 12, 0); assignAttack(att, enemyTC); pathUnitTo(att, enemyTC.x, enemyTC.y);
      const hid = !entityVisibleToTeam(enemyTC, 0);
      for (let i = 0; i < 30; i++) update();
      T.ok('an attack order on a fogged enemy building survives the march (fog on)', hid && att.target === enemyTC.id && att.path.length > 0);
      window.fogDisabled = true;
      return T;
    })),

    // ---------------------------------------------- build-over parity
    // A stone tower placed on its wooden counterpart IS the upgrade, for the AI exactly as for a player (both go
    // through placeBuilding): never two buildings on one tile.
    'build-over-parity': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const stage = (complete) => {
        loadScenario({ map: 'medium', seed: 5, numTeams: 2, controllers: ['ai', 'ai'], ages: [1, 1], entities: [] });
        gameStarted = true; window.__headlessSim = true;
        for (let i = 0; i < teamExploredGrid[0].length; i++) teamExploredGrid[0][i] = 1;
        const st = resourceStore(0); st.wood = 1000; st.stone = 1000;
        const pt = createBuilding('PTOWER', 30, 20, 0); pt.complete = complete; if (complete) pt.hp = pt.maxHp;
        const got = placeAIBuilding(AI_STATES[0], 'TOWER', 30, 20);
        const here = entities.filter(e => e.type === 'building' && e.x === 30 && e.y === 20);
        return { got: !!got, n: here.length, btype: here[0] && here[0].btype, complete: here[0] && here[0].complete, sameId: here[0] && here[0].id === pt.id };
      };
      const a = stage(true);
      T.ok('AI tower over a finished PTOWER: one building, upgraded in place', a.got && a.n === 1 && a.btype === 'TOWER' && !a.complete && a.sameId);
      const b = stage(false);
      T.ok('AI tower over an unbuilt PTOWER: the foundation is replaced, not stacked', b.got && b.n === 1 && b.btype === 'TOWER' && !b.sameId);
      return T;
    })),

    // ---------------------------------------------- sheep donation (AoE2)
    // A sheep goes to another player's unit that reaches it first — an ALLY's
    // too (donating a sheep). Against an ally only the owner's own units guard
    // it; against an enemy the owner's allies guard as well.
    'sheep-donation': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const stage = (units) => {
        loadScenario({ map: 'medium', seed: 5, numTeams: 3, controllers: ['ai', 'ai', 'ai'], ages: [0, 0, 0], entities: [] });
        gameStarted = true; window.__headlessSim = true;
        teamAlliance = [0, 0, 1];                 // 0+1 allied vs 2
        for (const tm of [0, 1, 2]) teamControllers[tm] = { type: 'human' };   // (no AI moving them)
        const sh = createUnit('sheep', 30, 30, 0); sh.speed = 0;
        for (const [tm, x, y] of units) { const u = createUnit('villager', x, y, tm); u.speed = 0; }
        for (let i = 0; i < 9; i++) update();
        return sh.team;
      };
      T.ok('an ally reaching it alone takes the sheep (donated)', stage([[1, 32, 30]]) === 1);
      T.ok('the owner nearer than the ally keeps it', stage([[1, 33, 30], [0, 31, 30]]) === 0);
      T.ok('an enemy loses it to an ally standing nearer (the ally takes it, not the enemy)', stage([[2, 33, 30], [1, 31, 30]]) === 1);
      T.ok('an enemy is held off by the owner and an ally both nearer', stage([[2, 34, 30], [0, 31, 30], [1, 32, 30]]) === 0);
      T.ok('an enemy alone takes it', stage([[2, 32, 30]]) === 2);
      return T;
    })),

    // ---------------------------------------------- the Water option
    // Off: no sea belt — the land runs to the map's edge, no water or fish, the map the land's size, no Dock button.
    'water-option': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(async () => {
      const T = window.__T, wet = () => { let n = 0; for (const r of map) for (const c of r) if (isSeaTile(c)) n++; return n; };
      await runSimulation({ map: 'medium', seed: 5, ticks: 40, water: 'off' });
      T.ok('water off: the map is the land\'s size (90)', MAP === 90 && COAST_BELT === 0 && MAP_SIZES.medium === 90);
      T.ok('water off: no sea or fish', wet() === 0);
      T.ok('water off: both towns stand', [0, 1].every(t => entities.some(e => e.team === t && e.btype === 'TC')));
      await runSimulation({ map: 'medium', seed: 5, ticks: 40 });
      T.ok('water on: the belt round the land (102)', MAP === 102 && COAST_BELT === 6 && wet() > 0);
      return T;
    })),

    // ---------------------------------------------- 5-8 player ring layout
    // More than four players sit on a ring round the map centre: the map is raised to fit them, every base has
    // room and its own resources, allies are neighbours, and the centre stays clear for the dragon.
    'player-ring': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(async () => {
      const T = window.__T;
      for (const [mode, n, minGap] of [['4v4', 8, 40], ['5v5', 10, 36]]) for (const seed of [1, 2, 3]) {
        await runSimulation({ mode, diff: 'hard', map: 'small', seed, ticks: 40, dragon: 1 });
        const c = MAP / 2, d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), tag = mode + ' seed ' + seed + ': ';
        const tcs = [...Array(n).keys()].map(t => entities.find(e => e.team === t && e.btype === 'TC'));
        T.ok(tag + n + ' players raise the map to huge', MAP === MAP_SIZES.huge && NUM_TEAMS === n);
        T.ok(tag + 'every player has a town centre', tcs.every(Boolean));
        let gap = Infinity; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) gap = Math.min(gap, d(tcs[i], tcs[j]));
        T.ok(tag + 'bases are ' + minGap + '+ tiles apart (' + gap.toFixed(0) + ')', gap >= minGap);
        T.ok(tag + 'no base within 50 tiles of the centre', tcs.every(tc => d(tc, { x: c, y: c }) >= 50));
        const near = (tc, terr) => { for (let y = tc.y - 20; y <= tc.y + 20; y++) for (let x = tc.x - 20; x <= tc.x + 20; x++) if (map[y] && map[y][x] && map[y][x].t === terr) return true; return false; };
        T.ok(tag + 'every base has gold, stone, berries and wood nearby', tcs.every(tc => [TERRAIN.GOLD, TERRAIN.STONE, TERRAIN.BERRIES, TERRAIN.FOREST].every(t => near(tc, t))));
        // allies (low half / high half) hold contiguous arcs: walking the ring by angle, the side changes exactly twice
        const ring = tcs.map((tc, t) => ({ t, a: Math.atan2(tc.y - c, tc.x - c) })).sort((p, q) => p.a - q.a).map(o => o.t < n / 2 ? 0 : 1);
        T.ok(tag + 'each side holds one arc of the ring', ring.filter((s, i) => s !== ring[(i + 1) % n]).length === 2);
        const dr = entities.find(e => e.utype === 'dragon');
        T.ok(tag + 'the dragon sleeps at the map centre', !!dr && d(dr, { x: c, y: c }) <= 2);
        let clear = true; for (let y = c - 5; y <= c + 5; y++) for (let x = c - 5; x <= c + 5; x++) if (map[y][x].t !== TERRAIN.GRASS) clear = false;
        T.ok(tag + 'the centre is open ground', clear);
        T.ok(tag + 'every player has its own colour', new Set(tcs.map(tc => teamColor(tc.team))).size === n);
      }
      return T;
    })),

    // ---------------------------------------------- checksum-coverage guard
    // detEntityHash coverage is hand-maintained; an unhashed sim-read field is
    // an invisible desync. detEntityCoverageGaps flags any entity key that is
    // neither hashed nor allow-listed (js/determinism.js). Run a real war so
    // combat/eco/AI/lifecycle fields all appear, then assert no gaps — a new
    // field forces a classify-it-here decision instead of a mystery desync.
    // (Played through runSimulation — a bare update() loop never started the match and checked nothing.)
    'checksum-coverage': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(async () => {
      const T = window.__T;
      let gaps = new Set(), real = window.update, ticks = 0;
      window.update = function(){ real.apply(this, arguments); if (++ticks % 120 === 0) for (const g of detEntityCoverageGaps()) gaps.add(g); };
      try { await runSimulation({ mode: '1v1', diff: 'hard', map: 'medium', seed: 7100, ticks: 30000 }); }
      finally { window.update = real; }
      for (const g of detEntityCoverageGaps()) gaps.add(g);
      T.ok('the coverage run actually played (' + ticks + ' ticks)', ticks >= 29000);
      T.ok('all sim-read entity fields hashed or allow-listed'
        + (gaps.size ? ' — UNCLASSIFIED: ' + Array.from(gaps).sort().join(', ') : ''), gaps.size === 0);
      return T;
    })),

    // ---------------------------------------------------------- ram garrison
    'ram-garrison': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [2, 2],
        resources: [{ f: 500, w: 500, g: 500, s: 500 }, { f: 500, w: 500, g: 500, s: 500 }],
        entities: [
          { b: 'TC', x: 8, y: 8, team: 0 },
          { u: 'ram', x: 16, y: 16, team: 0 },
          { u: 'militia', x: 14, y: 16, team: 0 },
          { u: 'spearman', x: 15, y: 14, team: 0 },
          { u: 'archer', x: 17, y: 14, team: 0 },
          { u: 'villager', x: 10, y: 10, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
        ],
      });
      const byType = (t, ut) => entities.find(e => e.team === t && e.utype === ut);
      const ram = byType(0, 'ram'), mil = byType(0, 'militia'), spear = byType(0, 'spearman'),
            arch = byType(0, 'archer'), vil = byType(0, 'villager');

      // eligibility
      T.ok('canGarrisonIn(ram, militia)', canGarrisonIn(ram, 0, mil) === true);
      T.ok('archer rides too; villager never', canGarrisonIn(ram, 0, arch) && !canGarrisonIn(ram, 0, vil));
      T.ok('cap = 4', garrisonCap(ram) === 4);

      // boarding walk: anyone on foot boards (the archer too)
      for (const u of [mil, spear, arch]) { u.task = 'garrison'; u.garrisonTarget = ram.id; }
      for (let i = 0; i < 300 && !(mil.garrisonedIn && spear.garrisonedIn && arch.garrisonedIn); i++) update();
      T.ok('foot riders boarded (3 seated, the archer too)', garrisonCount(ram) === 3 && mil.garrisonedIn === ram.id && arch.garrisonedIn === ram.id);

      // loaded speed + riders track the moving ram (1-tick sync lag allowed)
      T.ok('loaded ram speed boosted', unitMoveSpeed(ram) > UNITS.ram.speed + 0.05);
      T.ok('ram ignores groupSpeed', (ram.groupSpeed = 0.4, unitMoveSpeed(ram) > UNITS.ram.speed + 0.05));
      ram.groupSpeed = undefined;
      pathUnitTo(ram, 26, 16);
      for (let i = 0; i < 400 && ram.path.length; i++) update();
      T.ok('riders track ram', Math.abs(mil.x - ram.x) < 0.5 && Math.abs(mil.y - ram.y) < 0.5);

      // town bell never shelters villagers in a ram
      ringTownBell(0);
      T.ok('bell ignores ram as shelter', vil.garrisonTarget !== ram.id);
      soundAllClear(0);

      // riders survive the wreck
      ram.hp = 1;
      damageEntity({ atk: 50, team: 1, range: 0, type: 'unit', utype: 'militia', id: 99999, x: ram.x, y: ram.y }, ram);
      T.ok('riders alive + free after wreck', mil.hp > 0 && spear.hp > 0 && mil.garrisonedIn == null);

      // the REAL command shape (input.js ships an own-ram click as targetId +
      // followId): riders board to capacity, surplus + non-riders escort.
      const ram2 = createUnit('ram', 20, 20, 0);
      const crew = [];
      for (let i = 0; i < 5; i++) crew.push(createUnit('militia', 22 + (i % 3), 20 + Math.floor(i / 3), 0));
      const bowman = createUnit('archer', 22, 22, 0);
      selected = [...crew, bowman];
      execUnitCommand({ targetId: ram2.id, followId: ram2.id, tileX: 20, tileY: 20 });
      const boarding = crew.filter(c => c.task === 'garrison' && c.garrisonTarget === ram2.id);
      T.ok('cmd: boards to capacity (4/5)', boarding.length === 4);
      T.ok('cmd: surplus rider escorts', crew.filter(c => c.order && c.order.kind === 'follow' && c.order.id === ram2.id).length === 1);
      T.ok('cmd: a surplus archer escorts (the ram is full)', bowman.order && bowman.order.kind === 'follow' && bowman.order.id === ram2.id && bowman.task !== 'garrison');
      for (let i = 0; i < 400 && boarding.some(c => !c.garrisonedIn); i++) update();
      T.ok('cmd: all 4 seated', garrisonCount(ram2) === 4);
      selected = [];
      return T;
    })),

    // Click-to-board a ram is DISABLED — the only way to board is the ram's
    // Garrison button (load mode, see garrison-loadmode). A right-click/tap on a
    // ram must NOT issue a garrison command; a tap just re-selects the ram (so
    // its Garrison button shows), and the guard/escort shortcut is off.
    'ram-input': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      window.fogDisabled = true; myTeam = 0;
      const scrOf = (u) => {
        const iso = toIso(u.x, u.y), { ox, oy } = getUnitGroupOffset(u.id);
        return { sx: (iso.ix - camX + ox) * ZOOM + W / 2, sy: (iso.iy - camY + HALF_TH + oy) * ZOOM + H / 2 + topH };
      };
      const setup = (n) => {
        entities.length = 0; entitiesById.clear(); selected.length = 0;
        const ram = createUnit('ram', 40, 40, 0), crew = [];
        for (let i = 0; i < n; i++) crew.push(createUnit('militia', 42 + (i % 3), 42 + ((i / 3) | 0), 0));
        const iso = toIso(ram.x, ram.y); camX = iso.ix; camY = iso.iy; ZOOM = 2;
        selected = [...crew];
        return { ram, crew };
      };
      const capture = (fn) => {
        const orig = window.submitCommand; let cmd = null;
        window.submitCommand = (c) => { cmd = c; };
        try { fn(); } finally { window.submitCommand = orig; }
        return cmd;
      };

      // RIGHT-CLICK a ram: guard/escort shortcut off, doCommand does NOT board.
      { const { ram, crew } = setup(2); const { sx, sy } = scrOf(ram);
        T.ok('rightclick: guard/escort shortcut disabled', tryRightClickGuard(sx, sy) === false);
        const cmd = capture(() => doCommand(sx, sy));
        T.ok('rightclick: no garrison command', !cmd || cmd.kind !== 'garrison');
        T.ok('rightclick: crew not tasked to board', crew.every(c => c.task !== 'garrison')); }

      // TAP a ram: re-selects it (so its Garrison button appears), no board.
      { const { ram, crew } = setup(2); const { sx, sy } = scrOf(ram);
        const cmd = capture(() => handleTap(sx, sy));
        T.ok('tap: no garrison command', !cmd || cmd.kind !== 'garrison');
        T.ok('tap: re-selects the ram', selected.length === 1 && selected[0] === ram);
        T.ok('tap: crew not tasked to board', crew.every(c => c.task !== 'garrison')); }

      selected = [];
      return T;
    })),

    // ------------------------------------------- garrison INTO a TC/tower/ram
    // The 'garrison' command (container-first load mode): soldiers/villagers seat
    // into a building, riders into a ram, capacity is reserved, invalid targets
    // no-op. Drives the REAL execCommand (not raw field pokes).
    'garrison-command': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      window.fogDisabled = true; myTeam = 0; localHumanTeam = 0;
      gameStarted = true; gamePaused = false; // else update() no-ops unit movement
      const mkBldg = (bt, x, y) => { let b = createBuilding(bt, x, y, 0); b.complete = true; b.hp = b.maxHp; return b; };
      const reset = () => { entities.length = 0; entitiesById.clear(); selected.length = 0; };
      const seatLoop = () => { for (let i = 0; i < 400 && entities.some(e => e.task === 'garrison'); i++) update(); };

      // 1. Villagers seat into a tower; a soldier sent along is refused (buildings shelter villagers only).
      { reset();
        const tower = mkBldg('TOWER', 30, 30);
        const crew = [createUnit('villager', 33, 30, 0), createUnit('villager', 33, 31, 0), createUnit('villager', 34, 30, 0)];
        const sold = createUnit('militia', 34, 31, 0);
        execCommand({ kind: 'garrison', unitIds: [...crew, sold].map(u => u.id), bldgId: tower.id }, 0);
        T.ok('cmd: villagers tasked to tower, the soldier refused', crew.every(u => u.task === 'garrison' && u.garrisonTarget === tower.id) && sold.task !== 'garrison');
        seatLoop();
        T.ok('cmd: all 3 villagers seated', garrisonCount(tower) === 3 && crew.every(u => u.garrisonedIn === tower.id)); }

      // 2. Ram: anyone on foot rides (militia, archer); cavalry (scout) is rejected by canGarrisonIn.
      { reset();
        const ram = createUnit('ram', 30, 30, 0);
        const mil = createUnit('militia', 32, 30, 0), arc = createUnit('archer', 32, 31, 0), sc = createUnit('scout', 31, 32, 0);
        execCommand({ kind: 'garrison', unitIds: [mil.id, arc.id, sc.id], bldgId: ram.id }, 0);
        T.ok('ram: militia + archer tasked, scout rejected', mil.task === 'garrison' && arc.task === 'garrison' && sc.task !== 'garrison'); }

      // 3. Reservation: tower (cap 5) pre-filled to 4 → only 1 of 3 more boards.
      { reset();
        const tower = mkBldg('TOWER', 30, 30);
        tower.garrison = [];
        for (let i = 0; i < 4; i++) { let u = createUnit('villager', 35 + i, 35, 0); u.garrisonedIn = tower.id; tower.garrison.push(u.id); }
        const extra = [createUnit('villager', 33, 30, 0), createUnit('villager', 33, 31, 0), createUnit('villager', 33, 32, 0)];
        execCommand({ kind: 'garrison', unitIds: extra.map(u => u.id), bldgId: tower.id }, 0);
        T.ok('reservation: only 1 of 3 boards (cap-1 free)', extra.filter(u => u.task === 'garrison').length === 1); }

      // 4. Invalid bldgId → no-op (re-validation drop).
      { reset();
        const mil = createUnit('militia', 30, 30, 0);
        execCommand({ kind: 'garrison', unitIds: [mil.id], bldgId: 99999 }, 0);
        T.ok('invalid target: no-op', mil.task !== 'garrison'); }

      // 5. Ungarrison ALL (the garrison-out button): eject-garrison {all:true}
      //    releases everyone inside at once.
      { reset();
        const ram = createUnit('ram', 30, 30, 0); ram.garrison = [];
        const riders = [];
        for (let i = 0; i < 3; i++) { let u = createUnit('militia', 35 + i, 35, 0); u.garrisonedIn = ram.id; ram.garrison.push(u.id); riders.push(u); }
        execCommand({ kind: 'eject-garrison', bldgId: ram.id, all: true }, 0);
        T.ok('eject-all: ram emptied, riders freed', garrisonCount(ram) === 0 && riders.every(u => u.garrisonedIn == null)); }

      selected = [];
      return T;
    })),

    // ------------------------------------------- garrison load-mode dispatch
    // The REAL persistent handler garrisonLoadTap (not just the command): a tap
    // on a unit emits the garrison command and STAYS armed; a tap on empty
    // ground ends the mode. Entry-point coverage (cf. the ram-boarding lesson).
    'garrison-loadmode': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      window.fogDisabled = true; myTeam = 0;
      window.updateUI = () => {}; window.showMsg = () => {};
      entities.length = 0; entitiesById.clear(); selected.length = 0;
      const tower = createBuilding('TOWER', 30, 30, 0); tower.complete = true; tower.hp = tower.maxHp;
      const mil = createUnit('villager', 33, 30, 0);   // (a building shelters villagers)
      const iso = toIso(mil.x, mil.y); camX = iso.ix; camY = iso.iy; ZOOM = 2;
      const scr = (u) => { const i = toIso(u.x, u.y), { ox, oy } = getUnitGroupOffset(u.id); return { sx: (i.ix - camX + ox) * ZOOM + W / 2, sy: (i.iy - camY + HALF_TH + oy) * ZOOM + H / 2 + topH }; };

      window.settingGarrison = tower.id;
      let cap = null; const orig = window.submitCommand; window.submitCommand = (c) => { cap = c; };
      const s = scr(mil);
      try { garrisonLoadTap(s.sx, s.sy); } finally { window.submitCommand = orig; }
      T.ok('loadmode: unit tap emits garrison cmd', !!cap && cap.kind === 'garrison' && cap.bldgId === tower.id && cap.unitIds[0] === mil.id);
      T.ok('loadmode: stays armed after unit tap', window.settingGarrison === tower.id);

      window.submitCommand = () => {};
      garrisonLoadTap(4, 4); // top-left, no unit under cursor
      window.submitCommand = orig;
      T.ok('loadmode: empty-ground tap ends mode', window.settingGarrison == null);

      selected = [];
      return T;
    })),

    // ------------------------------------------- anti-forward-building defense
    'forward-building': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 8, y: 8, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
          { u: 'militia', x: 46, y: 46, team: 1 }, { u: 'militia', x: 47, y: 46, team: 1 },
          { u: 'militia', x: 46, y: 47, team: 1 }, { u: 'spearman', x: 47, y: 47, team: 1 },
          { b: 'PTOWER', x: 40, y: 40, team: 0 }, // enemy tower inside team1's town radius
        ],
      });
      const tower = entities.find(e => e.btype === 'PTOWER' && e.team === 0);
      const hp0 = tower.hp;
      for (let i = 0; i < 2400 && tower.hp > 0; i++) update();
      T.ok(`AI razes/pressures the forward tower (hp ${hp0} -> ${Math.max(0, tower.hp)})`,
           tower.hp <= 0 || tower.hp < hp0 - 100);
      return T;
    })),

    // ------------------------------------- foundation build gate (no trap)
    // AoE2: a foundation is walkable until work starts, and construction can't
    // begin until the footprint is clear — so the tiles never harden under a
    // unit and seal it in. Your OWN units scatter off the site when a builder
    // commits; an ENEMY on it can't be shoved, so it just blocks the build.
    'build-gate': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 3, numTeams: 2, controllers: ['human', 'human'],
        ages: [4, 4], entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 44, y: 44, team: 1 }] });
      const inFP = (u, bx, by) => { let x = Math.round(u.x), y = Math.round(u.y);
        return x >= bx && x < bx + 3 && y >= by && y < by + 3; };

      // (1) An OWN idle villager parked inside is auto-cleared; the site builds
      //     itself and nobody is sealed in.
      const bar = createBuilding('BARRACKS', 20, 20, 0); // 3x3 -> tiles 20..22
      bar.complete = false; bar.buildProgress = 0; bar.hp = 1; passabilityChangedAt(bar.x, bar.y, bar.w, bar.h);
      const builder = createUnit('villager', 19, 20, 0); // west edge, OFF the footprint
      builder.task = 'build'; builder.buildTarget = bar.id;
      const mine = createUnit('villager', 21, 21, 0); // own idle unit parked INSIDE
      for (let i = 0; i < bar.buildTime + T30(600) && !bar.complete; i++) update();
      T.ok('own unit is auto-cleared and the site finishes on its own', bar.complete);
      T.ok('the cleared unit walked OUT (not teleported, not sealed)', mine.hp > 0 && !inFP(mine, 20, 20));

      // (2) An ENEMY unit parked inside is NOT shoved — it blocks construction.
      const bar2 = createBuilding('BARRACKS', 30, 30, 0);
      bar2.complete = false; bar2.buildProgress = 0; bar2.hp = 1; passabilityChangedAt(bar2.x, bar2.y, bar2.w, bar2.h);
      const b2 = createUnit('villager', 29, 30, 0); b2.task = 'build'; b2.buildTarget = bar2.id;
      // A non-threatening enemy (villager) — the builder won't flee it, it just
      // can't shove it, so the site is blocked. (An enemy SOLDIER would trigger
      // flee instead, which is a separate, correct behavior.)
      const foe = createUnit('villager', 31, 31, 1); // enemy parked INSIDE (team 1)
      for (let i = 0; i < T30(240) + 60; i++) update(); // PAST the 8s stuck-watchdog window
      T.ok('an enemy on the footprint blocks construction (no progress)', bar2.buildProgress === 0 && !bar2.complete);
      T.ok('the enemy is NOT teleported away', inFP(foe, 30, 30));
      T.ok('a lone blocked site: the builder WAITS (not abandoned by the watchdog)', b2.task === 'build' && b2.buildTarget === bar2.id);

      // (3) With more work queued, a blocked site is skipped for the next one,
      //     then circled back to once it clears.
      loadScenario({ map: 'small', seed: 3, numTeams: 2, controllers: ['human', 'human'],
        ages: [4, 4], entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 44, y: 44, team: 1 }] });
      const h1 = createBuilding('HOUSE', 20, 20, 0); h1.complete = false; h1.buildProgress = 0; h1.hp = 1; passabilityChangedAt(h1.x, h1.y, h1.w, h1.h); // 1x1
      const h2 = createBuilding('HOUSE', 24, 20, 0); h2.complete = false; h2.buildProgress = 0; h2.hp = 1; passabilityChangedAt(h2.x, h2.y, h2.w, h2.h);
      const vb = createUnit('villager', 19, 20, 0); vb.task = 'build'; vb.buildTarget = h1.id; vb.buildQueue = [h1.id, h2.id];
      const camper = createUnit('villager', 20, 20, 1); // enemy on h1's tile — blocks it
      for (let i = 0; i < h2.buildTime + T30(600) && !h2.complete; i++) update();
      T.ok('blocked site is skipped: builder finishes the next queued building', h2.complete);
      T.ok('the blocked site stays unbuilt and still queued', !h1.complete && vb.buildQueue.includes(h1.id));
      camper.x = camper.fromX = camper.lastX = 40; camper.y = camper.fromY = camper.lastY = 40; camper.path = [];
      for (let i = 0; i < h1.buildTime + T30(1200) && !h1.complete; i++) update();
      T.ok('builder circles back and finishes the once-blocked site', h1.complete);
      return T;
    })),

    // ------------------------------------- editor: no build on occupied tile
    // The editor drops an instantly-SOLID building, so it must refuse an
    // occupied tile (canPlace rejectUnits) — no shove/teleport, the author
    // clears the unit first. Gameplay leaves rejectUnits false: building over
    // your own units is fine (foundation walkable + build-gate).
    'editor-reject-occupied': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'human'],
        ages: [4, 4], entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 44, y: 44, team: 1 }] });
      createUnit('villager', 20.4, 20.4, 0); // sits on tile 20,20 of a 3x3 footprint at (20,20)
      T.ok('editor (rejectUnits) refuses a footprint with a unit on it',
        canPlace('BARRACKS', 20, 20, 0, true, true) === false);
      T.ok('editor allows the SAME spot once no unit is on it',
        canPlace('BARRACKS', 30, 30, 0, true, true) === true);
      T.ok('gameplay (rejectUnits off) still allows building over your own unit',
        canPlace('BARRACKS', 20, 20, 0, false, false) === true);
      return T;
    })),

    // ------------------------------------- AoE2 army-size attack trigger
    // Launches are army-size driven: a group of profile.attackSize (hard: 5)
    // launches once attackTick passes; one soldier fewer holds. The old
    // eco-scaled hold (aiWaveSize ≈ 14) + 8-unit stalemate valve locked a
    // raided AI out of ever counter-attacking (under-attack doctrine).
    // Zero resources = no training, so the staged group size IS the test.
    'attack-trigger': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const stage = (n) => {
        loadScenario({
          map: 'small', seed: 11, numTeams: 2, controllers: ['human', 'ai:hard'],
          ages: [1, 1],
          entities: [
            { b: 'TC', x: 8, y: 8, team: 0 },
            { b: 'TC', x: 44, y: 44, team: 1 },
            ...Array.from({ length: n }, (_, i) => ({ u: 'militia', x: 40 + (i % 3), y: 40 + Math.floor(i / 3), team: 1 })),
          ],
        });
        resources[1] = { food: 0, wood: 0, gold: 0, stone: 0, prepaidFarms: 0 };
      };
      const horizon = T30(3600) + T30(600); // hard attackTick + a couple of decision intervals
      const minGroup = AI_LEVELS.hard.attackSize;   // (AoE2's scaled minimum attack group; the staged AI is hard)
      stage(minGroup);
      let launched = false;
      for (let i = 0; i < horizon && !launched; i++) { update(); launched = (AI_STATES[1].waveCount || 0) > 0; }
      T.ok('attackSize soldiers: wave launches after attackTick', launched);
      stage(minGroup - 1); // one below the minimum group
      for (let i = 0; i < horizon; i++) update();
      T.ok('attackSize-1 soldiers: launch holds', (AI_STATES[1].waveCount || 0) === 0);
      return T;
    })),

    // ------------------------------------------ soldier garrison (doctrine)
    // Outmatched home defenders SHELTER in the TC (AoE2 sn-number-garrison-
    // units) instead of standing to die piecemeal, then eject on all-clear.
    // An outmatched AI defends from its TC's doorstep but never garrisons soldiers — buildings shelter villagers only,
    // the AI's rule as the player's.
    'soldier-garrison': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 12, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 8, y: 8, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
          { u: 'militia', x: 43, y: 43, team: 1 }, { u: 'militia', x: 44, y: 43, team: 1 },
          { u: 'militia', x: 43, y: 44, team: 1 },
          // an overwhelming raid inside the threat scan: the outmatched branch runs
          ...Array.from({ length: 6 }, (_, i) => ({ u: 'knight', x: 33 + (i % 3), y: 45 + Math.floor(i / 3), team: 0 })),
        ],
      });
      resources[1] = { food: 0, wood: 0, gold: 0, stone: 0, prepaidFarms: 0 };
      let everIn = 0;
      for (let i = 0; i < T30(600); i++) {
        update();
        everIn = Math.max(everIn, entities.filter(e => e.team === 1 && e.utype === 'militia' && (e.garrisonedIn != null || e.task === 'garrison')).length);
      }
      T.ok('outmatched AI soldiers never garrison a building', everIn === 0);
      return T;
    })),

    // ---------------------------------------- counter-raid targeting
    // Waves hunt the enemy ECONOMY: spotted villagers outrank the TC in
    // chooseAIAttackTarget (raid economics milestone — seed-2001's waves
    // sieged the TC past raidable villagers and killed zero all game).
    'counter-raid': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 14, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 8, y: 8, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
          // Enemy villagers in the open, nearer the AI than the enemy TC.
          { u: 'villager', x: 26, y: 26, team: 0 }, { u: 'villager', x: 27, y: 26, team: 0 },
          { u: 'villager', x: 26, y: 27, team: 0 },
          ...Array.from({ length: 5 }, (_, i) => ({ u: 'militia', x: 40 + (i % 3), y: 40 + Math.floor(i / 3), team: 1 })),
        ],
      });
      window.fogDisabled = true; // All-Visible: targeting is deterministic at launch (every read short-circuits)
      resources[1] = { food: 0, wood: 0, gold: 0, stone: 0, prepaidFarms: 0 };
      const tc0 = entities.find(e => e.btype === 'TC' && e.team === 0);
      const vilsAlive = () => entities.filter(e => e.team === 0 && e.utype === 'villager' && e.hp > 0).length;
      let killed = false;
      for (let i = 0; i < T30(6000) && !killed; i++) { update(); killed = vilsAlive() < 3; }
      T.ok('wave hunts enemy villagers (kills at least one)', killed);
      T.ok(`enemy TC not the raid's first meal (hp ${tc0.hp}/${tc0.maxHp})`, tc0.hp > tc0.maxHp * 0.9);
      return T;
    })),

    // ---------------------------------------- raid danger memory
    // An AI villager killed by an enemy stamps a bearless danger zone;
    // canGatherTile refuses tiles near it; the zone SURVIVES a bear-maul
    // prune (the old bear-only predicate wiped raid zones — regression).
    'raid-memory': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 8, y: 8, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
          { u: 'villager', x: 30, y: 30, team: 1 },  // the victim, in the field
          { u: 'knight', x: 31, y: 30, team: 0 },    // the raider, adjacent
          { u: 'villager', x: 50, y: 50, team: 1 },  // bear bait (prune trigger)
          { u: 'bear', x: 51, y: 50, team: 255 },
        ],
      });
      const victim = entities.find(e => e.team === 1 && e.utype === 'villager' && e.x === 30);
      const zones = () => (AI_STATES[1].dangerZones || []).filter(z => z.bearId == null);
      // HIT-stamped (not death-stamped): the zone must exist while the
      // victim still lives — the first victim no longer dies "for free".
      for (let i = 0; i < T30(1200) && !zones().length && victim.hp > 0; i++) update();
      T.ok('FIRST hit stamps a bearless raid zone (victim still alive)', zones().length >= 1 && victim.hp > 0);
      T.ok('zone sits at the villager tile', zones().some(z => Math.abs(z.x - 30) <= 2 && Math.abs(z.y - 30) <= 2));
      // Field-hit flee is event-driven, after a human reaction time (aiNoticedHit): not on the first hit, on a later
      // one, alive (the villager is ~22 tiles from its TC, beyond the 18-tile alarm radius — bell can't cover it).
      T.ok('field-hit villager does not flee on the very first hit', !(victim.task == null && victim.path.length > 0));
      for (let i = 0; i < T30(300) && victim.hp > 0 && !(victim.task == null && victim.path.length > 0); i++) update();
      T.ok('field-hit villager flees once it has noticed (task dropped, walking, alive)', victim.hp > 0 && victim.task == null && victim.path.length > 0);
      const probe = { team: 1, x: 30, y: 30 };
      T.ok('canGatherTile rejects tiles inside the zone', !canGatherTile(probe, TERRAIN.FOREST, 30, 30));
      // Let the bear maul the bait — the prune inside that stamp must KEEP
      // the bearless raid zone (the old predicate required a live bear).
      for (let i = 0; i < T30(1200) && zones().length && !AI_STATES[1].dangerZones.some(z => z.bearId != null); i++) update();
      T.ok('raid zone survives a bear-maul prune', zones().length >= 1);
      const z = zones()[0];
      z.until = tick; // force expiry
      // Also clear the war-state: the villager's death set a core hit, and
      // the gather CONTRACTION (separate mechanism) would keep rejecting
      // this far-from-TC tile even with the zone expired.
      lastTeamHit[1] = null; AI_STATES[1].lastBaseHitTick = null;
      // (the raiders in sight there keep it shut on their own: enemyArmyBy — gone, it is free)
      for (const e of entities) if (e.team === 0 && e.type === 'unit') { e.x = 2; e.y = 2; } update();
      T.ok('expired zone frees the tile', canGatherTile(probe, TERRAIN.FOREST, z.x, z.y));
      return T;
    })),

    // ---------------------------------------- a leader over an AI seat (the 'ai-lead' command)
    'ai-lead': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [2, 2],
        entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 44, y: 44, team: 1 }] });
      const ai = AI_STATES[1], prof = () => aiProfileFor(1), tc1 = entities.find(e => e.btype === 'TC' && e.team === 1);
      const army = [0, 1, 2, 3, 4, 5].map(i => createUnit('militia', 40 + i % 3, 41 + (i / 3 | 0), 1));
      const run = n => { for (let i = 0; i < n; i++) update(); }, order = c => { submitCommand({ kind: 'ai-lead', t: 1, ...c }); run(1); };
      const launch = () => aiLaunchSquad(ai, army.filter(m => !m.target), army, tc1, prof());
      ai.intel = freshAIIntel(); ai.intel.strength = 900; ai.intel.strengthByTeam[0] = 900;
      launch(); T.ok('left to itself it holds back from a far stronger enemy', !ai.squad);
      const h0 = simChecksum(); order({ set: { maxVils: 33, nonsense: 5, maxTowers: 999, unitMix: { archer: 2 } }, order: 'attack', x: 20, y: 22 });
      T.ok('good levers are set, bad ones left out', prof().maxVils === 33 && prof().unitMix.archer === 2 && prof().maxTowers !== 999 && !('nonsense' in prof()));
      { const l = ai.lead; const a = simChecksum(); ai.lead = null; const b = simChecksum(); ai.lead = l; T.ok('the order is hashed', a !== b && a === simChecksum()); }
      ai.squad = null; ai.lead.sent = 0; launch();
      T.ok('told to attack, it goes past its own doubts, to the place named', !!ai.squad && ai.squad.x === 20 && ai.squad.y === 22 && ai.lead.sent === 1);
      army.forEach(m => { m.x = 30; m.y = 32; clearUnitPath(m); });
      order({ order: 'attack', x: 12, y: 30 }); aiFieldSquad(ai, tc1, prof(), false);
      T.ok('a new place turns the army that is out', ai.squad && ai.squad.x === 12 && ai.squad.y === 30);
      order({ order: 'hold', x: 40, y: 38 }); controlAIMilitary(ai, army, tc1, prof());
      T.ok('told to hold, it comes home and no attack goes', !ai.squad); army.forEach(m => { dropTarget(m); m.retreatUntil = 0; }); launch(); T.ok('…nor a new one', !ai.squad);
      { const r = aiRallyPoint(ai, tc1); T.ok('…and it stands where it was told', r.x === 40 && r.y === 38); }
      ai.lead.until = tick; T.ok('a leader gone silent: the order lapses', aiLead(ai) === null && aiRallyPoint(ai, tc1).x !== 40);
      order({ order: 'auto' }); T.ok('auto: no order', ai.lead === null);
      scheduleCommand(tick + 1, 1, 9e6, { kind: 'ai-lead', t: 1, order: 'hold' }); run(1); T.ok('only the host\'s seat may lead', ai.lead === null);
      submitCommand({ kind: 'ai-lead', t: 0, order: 'hold', set: { maxVils: 5 } }); run(1); T.ok('a person\'s town takes no leader', !AI_STATES[0] || !AI_STATES[0].lead);
      return T;
    })),

    // ---------------------------------------- the AI's small follies, each with its rule
    'ai-follies': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [2, 2],
        entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 44, y: 44, team: 1 }] });
      const ai = AI_STATES[1], prof = aiProfileFor(1), tc0 = entities.find(e => e.btype === 'TC' && e.team === 0), tc1 = entities.find(e => e.btype === 'TC' && e.team === 1);
      const run = n => { for (let i = 0; i < n; i++) update(); };
      // a raid's danger zone: lifted once its raider is dead and the ground seen clear
      const raider = createUnit('militia', 30, 30, 0); raider.stance = 'passive';
      stampDangerZone(ai, 30, 30, null, raider.id); run(200);
      T.ok('a raid zone stands while its raider lives', dangerAt(1, 30, 30));
      raider.hp = 0; handleDeath(raider, 1); run(200);
      T.ok('…and is lifted once he is dead and no enemy soldier is seen there', !dangerAt(1, 30, 30));
      // a bear's zone: round its den, its charge wide
      const bear = createUnit('bear', 50, 20, 255); bear.homeX = 50; bear.homeY = 20; bear.leashCooling = true;
      stampDangerZone(ai, 50, 20, bear.id, undefined, DANGER_BEAR_R);
      T.ok('a bear\'s zone covers its charge round the den, not beyond', dangerAt(1, 56, 20) && !dangerAt(1, 58, 20));
      // the hunt: enough hitting power to kill it, or nobody; never the scout
      const spears = [0, 1, 2].map(i => createUnit('spearman', 40 + i, 40, 1)), sc = createUnit('scout', 43, 40, 1);
      huntAIBears(ai, spears.concat(sc));
      T.ok('three spearmen and a scout are no hunt: nobody is sent at the bear', !spears.some(m => m.target === bear.id) && sc.target !== bear.id);
      const swords = [0, 1, 2].map(i => createUnit('militia', 40 + i, 41, 1));
      huntAIBears(ai, spears.concat(sc, swords));
      T.ok('three militia are: they go, the scout stays', swords.every(m => m.target === bear.id) && sc.target !== bear.id);
      T.ok('…and the bear, faster than they, is still no hopeless chase: the order stands', !aiHopelessChase(swords[0], bear) && aiHopelessChase(swords[0], sc) === (dist(swords[0], sc) > 3));
      swords.concat(spears).forEach(m => { m.target = null; clearUnitPath(m); });
      // an auto-scout turns away from an enemy soldier it sees
      const foe = createUnit('militia', 30, 34, 0); foe.stance = 'passive';
      const rider = createUnit('scout', 30, 40, 1); issueOrder(rider, { kind: 'scout' }); pathUnitTo(rider, 30, 30);
      run(12);
      const end = rider.path.length ? rider.path[rider.path.length - 1] : rider;
      T.ok('an auto-scout riding at an enemy soldier turns away (' + end.x + ',' + end.y + ')', Math.hypot(end.x - foe.x, end.y - foe.y) > Math.hypot(30 - foe.x, 40 - foe.y));
      foe.hp = 0; handleDeath(foe, 1);
      { const tw = createBuilding('PTOWER', 20, 48, 0); tw.complete = true; tw.hp = tw.maxHp;
        const r2 = createUnit('scout', 23, 48, 1); issueOrder(r2, { kind: 'scout' }); r2.target = tw.id; clearUnitPath(r2);
        run(12); const e2 = r2.path.length ? r2.path[r2.path.length - 1] : r2;
        T.ok('…keeps no mark on a tower that shoots at it, and rides out of its reach (' + e2.x + ',' + e2.y + ')', r2.target == null && Math.hypot(e2.x - 20, e2.y - 48) > BLDGS.PTOWER.range);
        tw.hp = 0; handleDeath(tw, 1); r2.hp = 0; handleDeath(r2, 0); }
      // a target is something it can strike, in the fight it is in: never an empty boat; a tower before the houses for a ram
      { const sv = window.fogDisabled; window.fogDisabled = true;
        const hs = createBuilding('HOUSE', 30, 60, 0); hs.complete = true; hs.hp = hs.maxHp;
        const tw = createBuilding('TOWER', 33, 63, 0); tw.complete = true; tw.hp = tw.maxHp;
        const far = createUnit('scout', 30 + Math.round(AI_SQ_LOCAL * aiScale()) + 8, 60, 0);
        const empty = createUnit('fishingship', 34, 58, 0);
        const kn = createUnit('knight', 32, 59, 1), rm = createUnit('ram', 32, 62, 1);
        const seen = [hs, tw, far, empty];
        T.ok('staged: the boat is empty, nobody\'s to strike', isCrewlessBoat(empty) && outOfReach(kn, empty));
        const ck = chooseAIAttackTarget(ai, kn, seen), cr = chooseAIAttackTarget(ai, rm, seen);
        T.ok('a knight among houses takes one of them — not the empty boat, not a scout across the map (' + (ck ? ck.btype || ck.utype : 'none') + ')', ck === hs);
        T.ok('a ram takes the tower shooting at the army before the house beside it (' + (cr ? cr.btype : 'none') + ')', cr === tw);
        for (const e of [hs, tw]) { e.hp = 0; handleDeath(e, 1); } for (const e of [far, empty, kn, rm]) { e.hp = 0; handleDeath(e, e.team ? 0 : 1); }
        window.fogDisabled = sv; }
      // swords at a keep with no siege: a few go home, an army storms it
      const few = [0, 1].map(i => createUnit('militia', 12 + i, 13, 1));
      few.forEach(m => { m.target = tc0.id; });
      ai.squad = { state: 1, x: 10, y: 10, raid: 0, power: 1, since: ai.tick, best: null, ids: few.map(m => m.id) };
      aiFieldSquad(ai, tc1, prof, false);
      T.ok('two swordsmen with only a Town Center to hit and no ram: the squad goes home', ai.squad === null && few.every(m => m.target == null));
      const host = []; for (let i = 0; i < 18; i++) host.push(createUnit('militia', 12 + (i % 6), 13 + (i / 6 | 0), 1));
      host.forEach(m => { m.target = tc0.id; });
      ai.squad = { state: 1, x: 10, y: 10, raid: 0, power: 1, since: ai.tick, best: null, ids: host.map(m => m.id) };
      aiFieldSquad(ai, tc1, prof, false);
      T.ok('eighteen can bring it down: they storm it', !!ai.squad && host.every(m => m.target === tc0.id));
      ai.squad = null;
      // a bear on a marching squad's man is the squad's fight
      { const men = [0, 1, 2].map(i => createUnit('militia', 30 + i, 52, 1)), b2 = createUnit('bear', 31, 54, 255); b2.homeX = 31; b2.homeY = 54; b2.target = men[0].id;
        ai.squad = { state: 0, x: 10, y: 50, raid: 0, power: 1, since: ai.tick, best: null, ids: men.map(m => m.id) };
        aiFieldSquad(ai, tc1, prof, false);
        T.ok('a bear on one of a marching squad: all of them turn on it', men.every(m => m.target === b2.id));
        ai.squad = null; b2.hp = 0; handleDeath(b2, 1); men.forEach(m => { m.hp = 0; handleDeath(m, 0); }); }
      // a carcass with one stand in reach (slid against trees): the AI's second villager gives up the wait
      { for (let y = 27; y <= 33; y++) for (let x = 17; x <= 23; x++) if (!(y === 31 && x >= 21)) { map[y][x].t = TERRAIN.FOREST; map[y][x].res = 100; }
        passabilityChangedAt(17, 27, 7, 7);
        const car = createUnit('sheep_carcass', 20, 30, GAIA_TEAM); car.x = 19.6; car.y = 29.6;
        const c1 = createUnit('villager', 21, 30, 1), c2 = createUnit('villager', 25, 31, 1);
        const hold = () => { c1.x = 20.6; c1.y = 30.3; clearUnitPath(c1); c1.target = car.id; c1.task = null; c1.carrying = 0; };   // (the one carver, held in his corner)
        hold(); c2.target = car.id; c2.task = null;
        let far = 0; for (let i = 0; i < 600 && c2.target === car.id; i++) { update(); hold(); if (!c2.path.length && distToTarget(c2, car) > SHEEP_HARVEST_RANGE) far++; }
        T.ok('the second villager finds no place at it and waits (' + far + ' ticks, ' + distToTarget(c2, car).toFixed(2) + ' off)', far > 0);
        T.ok('…then gives the carcass up for other work', c2.target !== car.id && foundUnreachable(c2, car.id)); }
      // a camp in the field razed by the enemy: its ground is marked, and no new camp goes up inside the mark
      { const camp = createBuilding('MCAMP', 36, 20, 1); camp.complete = true; camp.hp = 1;
        const ram = createUnit('ram', 35, 22, 0); ram.stance = 'passive';
        damageEntity(ram, camp);
        T.ok('a Mining Camp razed by a ram marks its ground as raided', camp.hp <= 0 && dangerAt(1, 36, 20));
        for (let y = 19; y <= 21; y++) for (let x = 41; x <= 43; x++) { map[y][x].t = TERRAIN.GOLD; map[y][x].res = 400; }   // (ore just outside the mark: the camp's own spot is what counts)
        const spot = findAIDropSite(ai, TERRAIN.GOLD, 'MCAMP', tc1, true, [tc1], AI_DROP_COVER, []);
        T.ok('no new camp is sited inside the mark (' + (spot ? spot.x + ',' + spot.y : 'none') + ')', !!spot && !dangerAt(1, spot.x, spot.y));
        ram.hp = 0; handleDeath(ram, 1); for (let y = 19; y <= 21; y++) for (let x = 41; x <= 43; x++) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; } }
      // a sheep on a foundation holds nothing up: set down beside it as the work starts
      { const site = createBuilding('LCAMP', 26, 12, 1); site.complete = false; site.buildProgress = 0; site.hp = 1; const ewe = createUnit('sheep', 26, 12, GAIA_TEAM), bv = createUnit('villager', 27, 12, 1);
        for (const [x, y] of [[25, 11], [26, 11], [27, 11], [25, 12], [25, 13], [26, 13], [27, 13]]) { map[y][x].t = TERRAIN.FOREST; map[y][x].res = 100; }   // (its one way off: the builder's stand)
        passabilityChangedAt(25, 11, 3, 3);
        T.ok('a sheep on the site does not count as holding it', !site.complete && !footprintOccupiedByOther(site));
        assignAIBuilder(bv, site); for (let i = 0; i < 1500 && !site.complete; i++) { update(); if (bv.task !== 'build' && !site.complete) assignAIBuilder(bv, site); }
        T.ok('…the camp is built, the sheep set down off it', site.complete && !(Math.round(ewe.x) === 26 && Math.round(ewe.y) === 12)); }
      // the second Barracks: held behind the fund (a Castle's stone) — unless food piles up with the wood to spare
      { const rax = createBuilding('BARRACKS', 50, 36, 1); rax.complete = true; const vs = []; for (let i = 0; i < 8; i++) vs.push(createUnit('villager', 46 + i % 4, 50 + (i >> 2), 1));
        const st = resourceStore(1), n = () => entities.filter(e => e.btype === 'BARRACKS' && e.team === 1).length;
        ai.savingForAge = false; st.stone = 0; st.gold = 0; st.wood = 600; st.food = 300;
        T.ok('(the fund is short: stone for its Castle)', !aiEcoFundClear(ai, prof, BLDGS.BARRACKS.cost));
        planAIMilitaryBuildings(ai, tc1, vs, [rax], prof);
        T.ok('the fund short and little food banked: no second Barracks', n() === 1);
        st.food = 1200; planAIMilitaryBuildings(ai, tc1, vs, [rax], prof);
        T.ok('food piling up and wood to spare: the second Barracks goes up', n() === 2); }
      // one walking to board a boat or a ram is at work, not sheltering: the shelter pass and the all-clear leave him be
      { const ride = createUnit('ram', 40, 30, 1), w1 = createUnit('villager', 42, 30, 1), w2 = createUnit('villager', 42, 31, 1);
        w1.task = 'garrison'; w1.garrisonTarget = ride.id; w2.task = 'garrison'; w2.garrisonTarget = tc1.id;
        T.ok('bound for a building is shelter-bound; for a unit to board, not', shelterBound(w2) && !shelterBound(w1));
        aiShelterPass(ai);
        T.ok('the shelter pass sends the sheltering one back to work and leaves the boarder his order', w2.task !== 'garrison' && w1.task === 'garrison' && w1.garrisonTarget === ride.id);
        w2.task = 'garrison'; w2.garrisonTarget = tc1.id; soundAllClear(1);
        T.ok('…and so does the all-clear', w2.task !== 'garrison' && w1.task === 'garrison');
        for (const u of [ride, w1, w2]) { u.hp = 0; handleDeath(u, 0); } }
      // …and one sent to cover stays there a while: turning back the moment the raider was out of sight, he met him again
      { const w = createUnit('villager', 42, 30, 1); w.task = 'chop'; w.gatherX = 41; w.gatherY = 20; const foe = createUnit('militia', 45, 30, 0); foe.stance = 'passive';
        aiShelterPass(ai); T.ok('a soldier close by sends a villager to cover', shelterBound(w));
        foe.hp = 0; handleDeath(foe, 1); aiShelterPass(ai);
        T.ok('…he keeps going, though the soldier is out of sight', shelterBound(w));
        w.hideUntil = tick; aiShelterPass(ai); T.ok('…and is let go once the while is up', !shelterBound(w));
        w.hp = 0; handleDeath(w, 0); }
      // the known den is walked round — by the AI's people; a player's go where they are sent
      { const zones = ai.dangerZones; ai.dangerZones = []; const b3 = createUnit('bear', 30, 24, 255); b3.homeX = 30; b3.homeY = 24; stampDangerZone(ai, 30, 24, b3.id, undefined, DANGER_BEAR_R);
        const a1 = createUnit('spearman', 14, 24, 1), h1 = createUnit('spearman', 14, 25, 0);
        const near = (u, y) => { setUnitPath(u, findPath(14, y, 46, y, u.id)); let d = 99; for (const t of pathTilesAhead(u, 999)) d = Math.min(d, Math.hypot(t.x - 30, t.y - 24)); return u.path.length ? d : -1; };
        const da = near(a1, 24), dh = near(h1, 25);
        T.ok('an AI soldier walks round a known den (' + da.toFixed(1) + ' off), a player\'s straight past it (' + dh.toFixed(1) + ')', da > DANGER_BEAR_R && dh < 3);
        T.ok('…and one ordered at the den itself still gets there', findPath(14, 24, 30, 23, a1.id).length > 0);
        // a dragon's lair is walked round by a person's units too, once they have seen it; one sent to it still goes
        b3.hp = 0; handleDeath(b3, 0);
        const dr = createUnit('dragon', 30, 24, 255); dr.homeX = 30; dr.homeY = 24; const K = 24 * MAP + 30, was = teamExploredGrid[0][K], fogOff = window.fogDisabled; window.fogDisabled = false;
        teamExploredGrid[0][K] = 0; bumpSimGen(); const d0 = near(h1, 25); teamExploredGrid[0][K] = 1; bumpSimGen(); const d1 = near(h1, 25);
        T.ok('a player\'s soldier passes an unseen lair as if it were nothing (' + d0.toFixed(1) + '), and walks round one he has seen (' + d1.toFixed(1) + ')', d0 < 3 && d1 > DANGER_BEAR_R);
        const to = findPath(14, 25, 30, 22, h1.id), end = to[to.length - 1]; T.ok('…and sent to the dragon he still goes', !!end && Math.hypot(end.x - 30, end.y - 22) < 2);
        // seen on the way: the walk already begun is planned again, round it; one sent to the beast keeps his
        teamExploredGrid[0][K] = 0; bumpSimGen(); dr.knownTo = 0; issueMoveOrder(h1, 46, 25); const off = () => { let d = 99; for (const t of pathTilesAhead(h1, 999)) d = Math.min(d, Math.hypot(t.x - 30, t.y - 24)); return d; }, w0 = off();
        teamExploredGrid[0][K] = 1; bumpSimGen(); const t0 = tick; while (tick % T30(10) !== dr.id % T30(10)) tick++; lairSighted(dr); const w1 = off(), g = h1.path[h1.path.length - 1];
        T.ok('the lair comes into sight: his walk past it (' + w0.toFixed(1) + ') turns aside (' + w1.toFixed(1) + '), to the same place', w0 < 3 && w1 > DANGER_BEAR_R && h1.order && h1.order.x === 46 && g.x === 46 && g.y === 25);
        dr.knownTo = 0; issueMoveOrder(h1, 30, 22); lairSighted(dr); T.ok('…one sent right to it is left his way', off() < 3); tick = t0;
        window.fogDisabled = fogOff; teamExploredGrid[0][K] = was; entities.splice(entities.indexOf(dr), 1); entitiesById.delete(dr.id); bumpSimGen();
        for (const u of [a1, h1]) { u.hp = 0; handleDeath(u, 0); } ai.dangerZones = zones; }
      // a march: the rest keep near their leader all the way; one close to the goal is not led off to a leader far away
      { const march = c => execCommand({ kind: 'command', ...c }, 0); const L = []; for (let i = 0; i < 6; i++) L.push(createUnit(i < 3 ? 'spearman' : 'archer', 14 + i % 3, 40 + (i / 3 | 0), 0)); for (const u of L) u.stance = 'passive';
        march({ unitIds: L.map(u => u.id), tileX: 14, tileY: 12, team: 0 }); const lead = L.find(u => u.order && u.order.kind === 'move'); let worst = 0, n = 0;
        while (n++ < 1500 && L.some(u => u.order || u.path.length)) { update(); if (n > 60) for (const u of L) worst = Math.max(worst, dist(u, lead)); }
        const end = Math.max(...L.map(u => dist(u, { x: 14, y: 12 })));
        T.ok('six on a march stay within a few tiles of their leader (' + worst.toFixed(1) + ') and all arrive (' + end.toFixed(1) + ')', worst < 5.5 && end < 5);
        let astray = 0; const at0 = L.slice(0, 3).map(u => [u.x, u.y]);
        for (let k = 0; k < 3; k++) { L.slice(0, 3).forEach((u, i) => { [u.x, u.y] = i === k ? [50, 40] : at0[i]; clearUnitPath(u); });
          march({ unitIds: L.slice(0, 3).map(u => u.id), tileX: 16, tileY: 18, team: 0 }); astray += L.slice(0, 3).filter(u => u.order && u.order.kind === 'follow' && u.order.id === L[k].id).length; }
        T.ok('two beside the goal walk to it, not out to a leader across the map (' + astray + ')', astray === 0);
        for (const u of L) { u.hp = 0; handleDeath(u, 0); } }
      // a patch picked bare: a player's villagers look about them, not across the map (wood excepted); an AI's go on
      { const keep = []; const lay = (x, y, t) => { keep.push([x, y, { ...map[y][x] }]); map[y][x].t = t; map[y][x].res = 100; teamExploredGrid[0][y * MAP + x] = teamExploredGrid[1][y * MAP + x] = 1; };
        for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) if (map[y][x].t === TERRAIN.BERRIES || map[y][x].t === TERRAIN.FOREST) { keep.push([x, y, { ...map[y][x] }]); map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; }
        lay(48, 24, TERRAIN.BERRIES); lay(48, 26, TERRAIN.FOREST); passabilityChangedAt(0, 0, MAP, MAP);
        const p0 = createUnit('villager', 28, 24, 0), p1 = createUnit('villager', 28, 25, 1);
        T.ok('a player\'s berry picker does not set off for a patch 20 tiles away; an AI\'s does', !findNearTile(p0, TERRAIN.BERRIES, null, null, true) && !!findNearTile(p1, TERRAIN.BERRIES, null, null, true));
        T.ok('…a woodcutter walks on to the next wood', !!findNearTile(p0, TERRAIN.FOREST, null, null, true));
        p0.x = 40; T.ok('…and berries close by are picked as before', !!findNearTile(p0, TERRAIN.BERRIES, null, null, true));
        for (const [x, y, t] of keep) Object.assign(map[y][x], t); passabilityChangedAt(0, 0, MAP, MAP); for (const u of [p0, p1]) { u.hp = 0; handleDeath(u, 0); } }
      // two foes neither of which can be reached: both are remembered, so he does not swap between them
      { const m = createUnit('militia', 40, 32, 1); stampUnreachable(m, 9001, 50); stampUnreachable(m, 9002, 50);
        T.ok('two foes found out of reach: both remembered, till their time is up', foundUnreachable(m, 9001) && foundUnreachable(m, 9002) && !foundUnreachable(m, 9003));
        const h0 = detEntityHash(m, 0); m.unreach[0].until++; T.ok('…and hashed', detEntityHash(m, 0) !== h0);
        m.hp = 0; handleDeath(m, 0); }
      // a sheep penned in by trees, off its tile's middle, the one open tile a corner away: not picked (nothing can strike it), one in the open is
      { for (const [x, y] of [[30, 41], [31, 41], [29, 42], [31, 42], [29, 43], [30, 43], [31, 43]]) { map[y][x].t = TERRAIN.FOREST; map[y][x].res = 100; }
        passabilityChangedAt(29, 41, 3, 3);
        const pen = createUnit('sheep', 30, 42, 1); pen.x = 30.3; pen.y = 42.3; const v = createUnit('villager', 34, 44, 1);
        T.ok('a penned sheep is nobody\'s dinner', nearestAISheep(ai, v) !== pen);
        const ewe = createUnit('sheep', 36, 46, 1); T.ok('…one in the open is', nearestAISheep(ai, v) === ewe);
        for (const u of [pen, v, ewe]) { u.hp = 0; handleDeath(u, 0); } for (const e of entities.slice()) if (e.utype === 'sheep_carcass') { e.hp = 0; handleDeath(e, 0); } }
      // a squad's patience: a lift on its way holds the clock while it marches, not once it stands where it was going
      { const men = [0, 1].map(i => createUnit('militia', 30 + i, 52, 1)), lifts = ai.lifts, intel = ai.intel, see = aiVisibleEnemies; ai.intel = { ...intel, tcSeen: false }; aiVisibleEnemies = () => [];   // (nothing in sight)
        const land = landmassAt(30, 50), mk = st => { ai.squad = { state: st, x: 30, y: 50, raid: 0, power: 1, since: ai.tick - 5, best: 0, ids: men.map(m => m.id) }; const s0 = ai.squad.since; ai.lifts = [{ ids: [men[0].id] }]; aiFieldSquad(ai, tc1, prof, false); return ai.squad && ai.squad.since !== s0; };
        T.ok('a squad standing at its goal runs out of patience, lifts or no; one marching waits for them', land > 0 && mk(1) === false && mk(0) === true);
        ai.squad = null; ai.lifts = lifts; ai.intel = intel; aiVisibleEnemies = see; for (const m of men) { m.hp = 0; handleDeath(m, 0); } }
      // boarding, the carrier's side: a ram told off to take riders stands for them, and is not emptied while it waits
      { const ram2 = createUnit('ram', 30, 10, 0), r1 = createUnit('militia', 36, 10, 0), r2 = createUnit('militia', 37, 11, 0);   // (the player's: no AI of its own to move them meanwhile)
        issueOrder(ram2, { kind: 'move', x: 10, y: 10 }); pathUnitTo(ram2, 10, 10);
        T.ok('(the ram is on the move)', ram2.path.length > 0 && !carrierAwaits(ram2));
        execGarrison({ bldgId: ram2.id, unitIds: [r1.id, r2.id] }, 0);
        T.ok('riders ordered aboard: the ram stands for them', ram2.path.length === 0 && !ram2.order && carrierAwaits(ram2));
        aiRamRiderControl(ai, [ram2]);
        for (let i = 0; i < 600 && carrierAwaits(ram2); i++) { update(); if (i % 40 === 0) aiRamRiderControl(ai, [ram2]); }
        T.ok('…they board it, and are not put down again while it waits', (ram2.garrison || []).length === 2 && !carrierAwaits(ram2));
        aiRamRiderControl(ai, [ram2]);
        T.ok('…a ram left standing with nothing asked of it lets them out', (ram2.garrison || []).length === 0);
        for (const u of [ram2, r1, r2]) { u.hp = 0; handleDeath(u, 1); } }
      // a set-up trebuchet on its target is no stuck unit
      const treb = createUnit('trebuchet', 20, 20, 1); treb.target = tc0.id; treb.setup = TREB_SETUP; treb.stuck = { sig: 'x', since: 0 };
      { const t0 = tick; while (tick % STUCK_CHECK_EVERY) tick++; updateStuckWatchdog(); tick = t0; }
      T.ok('a set-up trebuchet on its target is not watched as stuck', treb.stuck === undefined);
      // a load with nowhere to bank it is dropped, not carried about for good (its Town Center lost: the last check)
      const v = createUnit('villager', 40, 38, 1); v.carrying = 5; v.carryType = 'food';
      depositFirst(v, 'wood');
      T.ok('with a drop site, a load is banked first', v.task === 'return' && v.carrying === 5);
      v.task = null; tc1.hp = 0; handleDeath(tc1, 0);
      depositFirst(v, 'wood');
      T.ok('with none, it is dropped and the villager is free', v.carrying === 0 && v.task !== 'return');
      // its Town Center lost: raising another is the fund's one goal — hands and the Market go for what it is short of
      { const st = resourceStore(1), c = BLDGS.TC.cost; st.wood = 0; st.stone = 0; st.gold = 0; st.food = 0;
        const fund = aiEcoFund(ai, prof);
        T.ok('with no Town Center the fund holds its price, and nothing else', fund.w === c.w && fund.s === c.s && Object.keys(fund).length === Object.keys(c).length);
        const vs2 = entities.filter(e => e.team === 1 && e.utype === 'villager'), plan = aiEcoPlan(ai, Math.max(8, vs2.length), prof), usual = { ...prof.ecoRatios };
        T.ok('short of its wood and stone: more hands for both than the usual mix (chop ' + plan.chop + ', stone ' + plan.mine_stone + ')', plan.chop > (usual.chop || 0) && plan.mine_stone > (usual.mine_stone || 0));
        // (…its Barracks lost too — the opening's plan must not take over: no farmers, the whole town on the price)
        { const keep = entities.filter(e => e.team === 1 && e.type === 'building' && e.btype === 'BARRACKS'); keep.forEach(b => { b.team = GAIA_TEAM; });
          const p2 = aiEcoPlan(ai, 20, prof), heads = Object.values(p2).reduce((a, b) => a + b, 0);
          T.ok('no Barracks either: no farmers, every hand on what the price is short of (' + JSON.stringify(p2) + ')', !p2.farm && !p2.forage && p2.mine_gold === 1 && heads >= 20 && p2.chop > p2.mine_stone);
          keep.forEach(b => { b.team = 1; }); }
        const mk = aiOwnMarket(1) || createBuilding('MARKET', 50, 50, 1); mk.complete = true; mk.hp = mk.maxHp; st.gold = 400; const s0 = st.stone;   // (its own, if it has laid one)
        ai.handsBusy = 0; planAIMarketExchange(ai);
        T.ok('gold in hand and a Market: stone for it is bought', st.stone > s0 && st.gold < 400);
        st.gold = 0; st.food = 500; ai.handsBusy = 0; planAIMarketExchange(ai);
        T.ok('no gold: its idle food is sold for some', st.food < 500 && st.gold > 0);
        st.wood = c.w; st.stone = c.s; const f0 = st.food, g0 = st.gold; ai.handsBusy = 0; planAIMarketExchange(ai);
        T.ok('its price in hand: no more trades', st.food === f0 && st.gold === g0); }
      // a full load of meat and nowhere to bank it: the butcher is let go, not frozen between carving and returning
      { const sc2 = createUnit('sheep_carcass', 24, 24, 255), b2 = createUnit('villager', 24, 25, 0); sc2.hp = 60;
        const tcs = entities.filter(e => e.type === 'building' && e.team === 0 && dropAccepts(e, 'food')); tcs.forEach(b => { b.complete = false; });
        b2.carrying = b2.carryMax; b2.carryType = 'food'; b2.target = sc2.id;
        run(60); T.ok('a full butcher with no drop-off lets the carcass go', b2.target == null, JSON.stringify([b2.target, b2.task]));
        tcs.forEach(b => { b.complete = true; }); }
      return T;
    })),

    // ---------------------------------------- war-state gather contraction
    // While the base takes core hits, gather tiles beyond the alarm radius
    // of the TC are rejected (sn-minimum-town-size spirit); the contraction
    // lifts once the war-state decays.
    'gather-contraction': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 16, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 8, y: 8, team: 0 },
          { b: 'TC', x: 30, y: 30, team: 1 },
        ],
      });
      const probe = { team: 1, x: 32, y: 32 };
      const R = AI_BASE_ALARM_RADIUS * aiScale();
      const farX = 32 + Math.ceil(R) + 8, nearX = 34;
      AI_STATES[1].lastBaseHitTick = tick; // war-state on
      // (…but never from a resource the town has NONE of inside the radius: bare inside, it may cut wood beyond)
      const hadWood = []; for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) if (map[y][x].t === TERRAIN.FOREST && Math.hypot(x - 32, y - 32) <= R + 2) { hadWood.push([x, y, map[y][x].res]); map[y][x] = { t: TERRAIN.GRASS, res: 0, occupied: null }; }
      T.ok('war-state: no wood inside the radius — a far tile is allowed', canGatherTile(probe, TERRAIN.FOREST, farX, 32));
      map[33][35] = { t: TERRAIN.FOREST, res: 100, occupied: null }; tick++;   // (a tree inside; the answer is memoized per tick)
      T.ok('war-state: far tile rejected', !canGatherTile(probe, TERRAIN.FOREST, farX, 32));
      T.ok('war-state: tile inside the umbrella accepted', canGatherTile(probe, TERRAIN.FOREST, nearX, 32));
      AI_STATES[1].lastBaseHitTick = tick - T30(3600) - 1; // war-state decayed
      lastTeamHit[1] = null;
      T.ok('peace: far tile accepted again', canGatherTile(probe, TERRAIN.FOREST, farX, 32));
      return T;
    })),

    // ------------------------------------- bell task-resume (regression)
    // A bell cycle must not cost a villager its assignment: stashVillagerTask
    // at the ring, restoreSavedTask after the all-clear (farms included).
    'bell-task-resume': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 13, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 8, y: 8, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
          { b: 'FARM', x: 41, y: 44, team: 1 },
          { u: 'villager', x: 41, y: 45, team: 1 },
        ],
      });
      const v = entities.find(e => e.team === 1 && e.utype === 'villager');
      const farm = entities.find(e => e.btype === 'FARM');
      v.task = 'farm'; v.gatherX = farm.x; v.gatherY = farm.y;
      // An ongoing base raid: a raider standing by the farm (the AI shelters villagers in harm's way, not by a hit
      // stamp alone) and the core-hit stamp kept fresh so updateAIGarrisonReaction holds the bell.
      const raider = createUnit('militia', 43, 41, 0); raider.stance = 'standground';
      ringTownBell(1);
      let inTC = false;
      for (let i = 0; i < T30(900) && !inTC; i++) {
        AI_STATES[1].lastBaseHitTick = tick;
        raider.target = null; raider.x = 43; raider.y = 41;   // (it stands there: no fight, just the threat)
        update();
        inTC = v.garrisonedIn != null;
      }
      raider.hp = 0; handleDeath(raider, 1);
      T.ok('bell: farmer shelters in the TC', inTC);
      // Raid ends: stop stamping — the AI's own all-clear fires after the
      // hold window and restoreSavedTask resumes the farm assignment.
      let resumed = false;
      for (let i = 0; i < T30(1200) && !resumed; i++) {
        update();
        resumed = v.garrisonedIn == null && v.task === 'farm' && v.gatherX === farm.x && v.gatherY === farm.y;
      }
      T.ok('all-clear: farmer resumes the SAME farm (stash/restore)', resumed);
      return T;
    })),

    // ---------------------------------- bell butcher-resume (regression)
    // The sheep line rides TARGET with no task — the stash must carry it
    // too, or a bell cycle left released villagers idle by their carcass.
    'bell-butcher-resume': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 14, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 8, y: 8, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
          { u: 'sheep_carcass', x: 41, y: 45, team: 1 },
          { u: 'villager', x: 41, y: 44, team: 1 },
        ],
      });
      const v = entities.find(e => e.team === 1 && e.utype === 'villager');
      const car = entities.find(e => e.utype === 'sheep_carcass');
      v.target = car.id; // butchering = target-with-no-task (the sheep line)
      // A raider standing by the carcass (the AI shelters villagers in harm's way, not on a hit alone)
      const raider = createUnit('militia', 39, 43, 0); raider.stance = 'standground';
      ringTownBell(1);
      let inTC = false;
      for (let i = 0; i < T30(900) && !inTC; i++) {
        AI_STATES[1].lastBaseHitTick = tick;
        raider.target = null; raider.x = 39; raider.y = 43;   // (it stands there: no fight, just the threat)
        update();
        inTC = v.garrisonedIn != null;
      }
      T.ok('bell: butcher shelters in the TC', inTC);
      raider.hp = 0; handleDeath(raider, 1);
      let resumed = false;
      for (let i = 0; i < T30(1200) && !resumed; i++) {
        update();
        resumed = v.garrisonedIn == null && v.target === car.id;
      }
      T.ok('all-clear: butcher resumes the SAME carcass (stash/restore)', resumed);
      return T;
    })),

    // ------------------------------------------------ gate: parked siege yields
    // A ram or trade cart parked at the town's own gate gives way like an idle soldier: one idling outside the doorway
    // slowed the villagers' way out threefold (they squeezed past it one by one).
    'gate-parked-yields': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const run = blocker => {
        const ents = [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 }];
        for (let x = 20; x <= 34; x++) if (x < 26 || x > 28) ents.push({ b: 'SWALL', x, y: 30, team: 0 });
        ents.push({ b: 'SGATE', x: 26, y: 30, w: 3, h: 1, team: 0 });   // doorway x=27
        if (blocker) ents.push({ u: blocker, x: 27, y: 31, team: 0 });   // parked just outside it
        for (let i = 0; i < 4; i++) ents.push({ u: 'villager', x: 26 + i, y: 27, team: 0 });
        loadScenario({ map: 'small', seed: 3, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [2, 2], entities: ents });
        const vs = entities.filter(e => e.utype === 'villager' && e.team === 0);
        vs.forEach((v, i) => issueMoveOrder(v, 24 + i * 2, 36));
        let t = 0;
        for (; t < T30(900) && !vs.every(v => v.y > 31.5); t++) update();
        return t;
      };
      const clear = run(null);
      for (const blocker of ['ram', 'tradecart'])
        T.ok(`a parked ${blocker} at the gate doesn't hold up the town's traffic`, run(blocker) <= clear * 1.3);
      return T;
    })),

    // ------------------------------------------------ trade cart: a shut gate
    // A loaded cart whose home Market is sealed off for a while (its owner locks the gate in a raid) waits with its
    // gold and its route, and delivers once the gate opens — the route used to dissolve and the load vanish.
    'cart-gate-wait': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const ents = [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 },
        { b: 'MARKET', x: 20, y: 18, team: 0 }, { b: 'MARKET', x: 20, y: 44, team: 1 }];
      for (let x = 0; x < MAP_SIZES.small; x++) if (x < 20 || x > 22) ents.push({ b: 'SWALL', x, y: 26, team: 0 });
      ents.push({ b: 'SGATE', x: 20, y: 26, w: 3, h: 1, team: 0 });
      loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [2, 2], entities: ents });
      const [m0, m1] = ['MARKET'].flatMap(k => entities.filter(e => e.btype === k)).sort((a, b) => a.team - b.team);
      const gate = entities.find(e => e.btype === 'SGATE');
      const cart = createUnit('tradecart', 21, 32, 0);
      cart.tradeHomeId = m0.id; cart.tradeDestId = m1.id; cart.tradePhase = 'toHome'; cart.carrying = 40; cart.carryType = 'gold';
      gate.locked = true; passabilityChangedAt(gate.x, gate.y, gate.w, gate.h);
      for (let i = 0; i < T30(300); i++) update();
      T.ok('gate locked: the cart keeps its route and its load', cart.tradeHomeId === m0.id && cart.tradeDestId === m1.id && cart.carrying === 40);
      const gold0 = resourceStore(0).gold;
      gate.locked = false; passabilityChangedAt(gate.x, gate.y, gate.w, gate.h);
      for (let i = 0; i < T30(1500) && resourceStore(0).gold <= gold0; i++) update();
      T.ok('gate unlocked: the cart goes on and delivers', resourceStore(0).gold > gold0);
      return T;
    })),

    // The Dock, end to end through the player's own commands: placed only on the sea against the shore, built by a
    // villager standing on the land, it launches a Ship that works a school and banks at it — the boat never
    // leaves the sea, the villager never enters it.
    // The second actions through the real click (doCommand) and the action cursor (hoverActionAt): a loaded villager's
    // right-click on his Town Center banks the load and goes back to his work; Alt + right-click sends villagers into it,
    // and puts a soldier on escort of another
    'alt-orders': (page) => withPage(browser, port, '/index.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1],
        terrain: [{ t: 'FOREST', x: 32, y: 32 }], entities: [{ b: 'TC', x: 20, y: 20, team: 0 }, { b: 'TC', x: 20, y: 60, team: 1 }] });
      myTeam = 0; gameStarted = true; window.fogDisabled = true;
      const tc = entities.find(e => e.btype === 'TC' && e.team === 0);
      const atU = (x, y) => { const tp = mapToScreen(x, y), ts = logicalToScreen(Math.round(tp.sx), Math.round(tp.sy) + HALF_TH); return [ts.sx, ts.sy - 12 * ZOOM]; };   // (a unit: on its body, its tile's middle)
      const at = (x, y) => { const tp = mapToScreen(x + 0.5, y + 0.5), ts = logicalToScreen(Math.round(tp.sx), Math.round(tp.sy) + HALF_TH); return [ts.sx, ts.sy - 10 * ZOOM]; };
      jumpCameraToTile(22, 22);
      const v = createUnit('villager', 25, 25, 0); v.task = 'chop'; v.gatherX = 32; v.gatherY = 32; v.carrying = 6; v.carryType = 'wood';
      selected = [v]; setAltHeld(false);
      T.ok('cursor: a loaded villager over his Town Center: drop-off', hoverActionAt(...at(21, 21)) === 'drop');
      doCommand(...at(21, 21)); for (let i = 0; i < 6; i++) update();
      T.ok('right-click: he goes to bank the load, his work kept', v.task === 'return' && v.prevTask === 'chop' && v.gatherX === 32);
      const wood0 = resourceStore(0).wood;
      for (let i = 0; i < T30(900) && !(v.carrying === 0 && v.task === 'chop'); i++) update();
      T.ok('…banks it and goes back to chopping', resourceStore(0).wood >= wood0 + 6 && v.task === 'chop');
      const w = createUnit('villager', 25, 18, 0); selected = [w]; setAltHeld(true);
      T.ok('cursor: Alt over the Town Center: go inside', hoverActionAt(...at(21, 21)) === 'enter');
      doCommand(...at(21, 21));
      for (let i = 0; i < T30(600) && !w.garrisonedIn; i++) update();
      T.ok('Alt + right-click: the villager goes inside', w.garrisonedIn === tc.id);
      const lead = createUnit('militia', 27, 22, 0), m = createUnit('militia', 29, 27, 0); lead.stance = m.stance = 'passive';
      selected = [m]; jumpCameraToTile(27, 22);
      T.ok('cursor: Alt over another of his own: escort', hoverActionAt(...atU(27, 22)) === 'guard');
      doCommand(...atU(27, 22)); for (let i = 0; i < 6; i++) update();
      T.ok('Alt + right-click on him: an escort order', m.order && m.order.id === lead.id);
      setAltHeld(false);
      T.ok('cursor: without Alt, over his own: nothing special', hoverActionAt(...atU(27, 22)) === null);
      // the Crew mode on a boat: a villager fills it — once one is on his way, the next gets the "no" sign and stays put
      const boat = createUnit('fishingship', 40, 22, 0), v1 = createUnit('villager', 33, 22, 0), v2 = createUnit('villager', 33, 25, 0);
      selected = [boat]; window.settingGarrison = boat.id; jumpCameraToTile(33, 23);
      T.ok('Crew mode: the door over a villager while the boat is empty', hoverActionAt(...atU(33, 22)) === 'enter');
      garrisonLoadTap(...atU(33, 22)); for (let i = 0; i < 6; i++) update();
      T.ok('Crew mode: once one is on his way, the "no" sign over the next', hoverActionAt(...atU(33, 25)) === 'none');
      garrisonLoadTap(...atU(33, 25)); for (let i = 0; i < 6; i++) update();
      T.ok('…and a tap on him sends nobody (the full boat closes the mode)', v2.task !== 'garrison' && window.settingGarrison == null);
      window.settingGarrison = null;
      // a sheep: a villager's cleaver, alive or carved; a soldier gets nothing special (he only walks there)
      const sheep = createUnit('sheep', 36, 28, 0), carc = createUnit('sheep_carcass', 38, 28, GAIA_TEAM), vb = createUnit('villager', 36, 31, 0), sb = createUnit('militia', 37, 31, 0);
      jumpCameraToTile(37, 29); selected = [vb];
      T.ok('cursor: a villager over a live sheep: the cleaver', hoverActionAt(...atU(36, 28)) === 'butcher');
      T.ok('cursor: a villager over a carcass: the cleaver', hoverActionAt(...atU(38, 28)) === 'butcher');
      selected = [sb]; T.ok('cursor: a soldier over a sheep: nothing special', hoverActionAt(...atU(36, 28)) === null);
      // Alt + LEFT-click (a Mac's trackpad): the same second action as Alt + right-click
      const w2 = createUnit('villager', 25, 17, 0); selected = [w2]; jumpCameraToTile(22, 22); setAltHeld(true);
      handleTap(...at(21, 21), false); setAltHeld(false); for (let i = 0; i < T30(600) && !w2.garrisonedIn; i++) update();
      T.ok('Alt + left-click: the villager goes inside too', w2.garrisonedIn === tc.id);
      // the Town Center's own Garrison button (the phones' way in): armed from its card, then a tap on a villager
      const w3 = createUnit('villager', 25, 23, 0); selected = [tc]; updateUI();
      const btn = [...document.querySelectorAll('.act-btn')].find(b => b.dataset.tipLabel === 'Garrison');
      T.ok('the Town Center\'s card has a Garrison button', !!btn);
      if (btn) { btn.onclick(); T.ok('…which arms the load mode', window.settingGarrison === tc.id);
        T.ok('…the door over a villager', hoverActionAt(...atU(25, 23)) === 'enter');
        garrisonLoadTap(...atU(25, 23)); for (let i = 0; i < T30(600) && !w3.garrisonedIn; i++) update();
        T.ok('…and a tap sends him in', w3.garrisonedIn === tc.id); window.settingGarrison = null; }
      return T;
    })),
    // A boat lying to is no wall to its own side's boats (a 1-wide channel; a Dock berth's one open side) — an enemy's is.
    'boat-lane': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1],
        terrain: [{ t: 'WATER', x: 30, y: 30, w: 14, h: 1 }, { t: 'WATER', x: 44, y: 26, w: 8, h: 9 }],
        entities: [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 20, y: 60, team: 1 }] });
      myTeam = 0;
      const crew = (boat, team) => { const c = createUnit('villager', 31, 31, team); enterGarrison(c, boat); return boat; };
      const a = crew(createUnit('ferry', 31, 30, 0), 0), b = crew(createUnit('fishingship', 36, 30, 0), 0);
      for (let i = 0; i < 3; i++) update();
      T.ok('staged: both afloat and crewed, the second lying in the channel', !isCrewlessBoat(a) && !isCrewlessBoat(b) && b.path.length === 0 && map[30][36].t === TERRAIN.WATER);
      issueMoveOrder(a, 47, 30);
      T.ok('its own boat lying across the channel: a way past it', a.path.length > 0);
      for (let i = 0; i < T30(1500) && a.path.length; i++) update();
      T.ok('…and it sails through to the open water (' + a.x.toFixed(1) + ',' + a.y.toFixed(1) + ')', a.x >= 44);
      for (let i = 0; i < T30(300); i++) update();
      T.ok('neither left lying on the other', Math.round(a.x) !== Math.round(b.x) || Math.round(a.y) !== Math.round(b.y));
      const c2 = crew(createUnit('ferry', 31, 30, 1), 1); for (let i = 0; i < 3; i++) update();
      T.ok('an enemy\'s boat lying there is a wall', findPath(31, 30, 47, 30, c2.id).length === 0);
      return T;
    })),
    'dock-fishing': async (page) => {
      const a = await withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1],
        resources: [{ food: 500, wood: 1000, gold: 0, stone: 0 }],
        terrain: [{ t: 'WATER', x: 40, y: 0, w: 32, h: 72 }, { t: 'FISH', x: 49, y: 28 }, { t: 'FISH', x: 49, y: 29 }],
        entities: [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 20, y: 60, team: 1 }] });
      myTeam = 0;
      T.ok('no Dock on land', !canPlace('DOCK', 30, 30, 0));
      T.ok('no Dock out at sea, off the shore', !canPlace('DOCK', 44, 30, 0));
      T.ok('a Dock on the sea against the shore', canPlace('DOCK', 40, 30, 0));
      T.ok('nothing else on the sea', !canPlace('HOUSE', 41, 30, 0));
      const v = createUnit('villager', 36, 31, 0);
      selected = [v]; execBuildPlacement({ btype: 'DOCK', tileX: 40, tileY: 30 });
      const dock = entities.find(e => e.btype === 'DOCK');
      T.ok('placed', !!dock);
      let wet = false;
      for (let i = 0; i < T30(4000) && dock && !dock.complete; i++) { update(); if (map[Math.round(v.y)][Math.round(v.x)].t !== TERRAIN.GRASS) wet = true; }
      T.ok('built from the shore', dock && dock.complete && !wet);
      execTrainUnit(dock, 'fishingship');
      let ship = null;
      for (let i = 0; i < T30(1500) && !ship; i++) { update(); ship = entities.find(e => e.utype === 'fishingship'); }
      T.ok('the Dock launches a Ship on the sea', !!ship && map[Math.round(ship.y)][Math.round(ship.x)].t === TERRAIN.WATER);
      if (!ship) return T;
      selected = [ship]; execUnitCommand({ tileX: 49, tileY: 28 });
      T.ok('launched empty, it can\'t fish — but it sails where it is sent', ship.task !== 'fish' && ship.path.length > 0);
      update(); T.ok('…and still works no net on the way', ship.task !== 'fish');
      clearUnitPath(ship); issueOrder(ship, null);
      T.ok('a boat takes no population', unitPop('fishingship') === 0);
      const v2 = createUnit('villager', 36, 33, 0), pop0 = teamPopUsed(0);
      // sent to the Dock (the real click's target: selectionWorkTarget), he crews the boat waiting at it — a second one
      // sent with him finds it taken and goes to the Dock
      T.ok('a villager\'s click on his Dock targets it', selectionWorkTarget(dock, true));
      selected = [v, v2]; execUnitCommand({ tileX: dock.x, tileY: dock.y, buildTargetId: dock.id });
      T.ok('only one walks out to the one boat', [v, v2].filter(u => u.task === 'garrison' && u.garrisonTarget === ship.id).length === 1);
      for (let i = 0; i < T30(600) && !v.garrisonedIn; i++) update();
      { const shooter = createUnit('archer', Math.round(ship.x) - 3, Math.round(ship.y), 1), task0 = ship.task; damageEntity(shooter, ship);
        T.ok('a boat struck doesn\'t turn on its attacker (it has no attack)', !ship.target && ship.task === task0 && ship.path.length === 0); shooter.hp = 0; handleDeath(shooter); }
      T.ok('a villager sent to the Dock walks out on the deck and boards its boat', v.garrisonedIn === ship.id && (ship.garrison || []).length === 1 && teamPopUsed(0) === pop0);
      T.ok('…the other doesn\'t', !v2.garrisonedIn);
      selected = [ship]; execUnitCommand({ tileX: 49, tileY: 28 });
      T.ok('ordered onto a school, it fishes', ship.task === 'fish');
      const food0 = resourceStore(0).food; let dry = false;
      for (let i = 0; i < T30(3000) && resourceStore(0).food <= food0; i++) { update(); if (!isSeaTile(map[Math.round(ship.y)][Math.round(ship.x)])) dry = true; }
      T.ok('it banks its catch at the Dock', resourceStore(0).food >= food0 + 15);
      T.ok('…never touching land', !dry);
      map[29][49].res = 1; depleteGatherTile({ x: 49, y: 29 }, GATHER_TASKS.fish, ship);
      T.ok('a school fished out is open sea again', map[29][49].t === TERRAIN.WATER);
      T.ok('a boat may sail over a school', tilePassable(49, 28, ship.id) && findPath(Math.round(ship.x), Math.round(ship.y), 49, 28, ship.id).length > 0);
      const sp0 = ship.speed; execResearch(dock, 'sails');
      for (let i = 0; i < T30(1000) && !hasUpgrade(0, 'sails'); i++) update();
      T.ok('Sails at the Dock: fishing ships faster', hasUpgrade(0, 'sails') && ship.speed > sp0 + 1e-6);
      selected = [ship]; execUnitCommand({ tileX: 30, tileY: 30 });
      for (let i = 0; i < 200; i++) update();
      T.ok('sent ashore, it stays afloat', isSeaTile(map[Math.round(ship.y)][Math.round(ship.x)]));
      const w = createUnit('villager', 36, 20, 0); selected = [w]; execUnitCommand({ tileX: 50, tileY: 20 });
      for (let i = 0; i < 200; i++) update();
      T.ok('a villager sent to sea stays ashore', !isSeaTile(map[Math.round(w.y)][Math.round(w.x)]));
      T.ok('a villager never banks at the Dock', nearestDrop(w, 'food') === null || nearestDrop(w, 'food').btype !== 'DOCK');
      // its berths: open water inside the footprint — a boat's, never a walker's; the rest of it solid; its outline leaves them out
      const berths = dockBerthTiles(dock), isB = (x, y) => berths.some(q => q[0] === x && q[1] === y);
      T.ok('a finished Dock has three berths, all sea', berths.length === 3 && berths.every(([x, y]) => isSeaTile(map[y][x])));
      let solid = true; for (let y = dock.y; y < dock.y + 3; y++) for (let x = dock.x; x < dock.x + 3; x++) if (tilePassable(x, y, ship.id) !== isB(x, y)) solid = false;
      T.ok('a boat may moor in a berth; the decks stay solid', solid);
      T.ok('a walker never stands in a berth', berths.every(([x, y]) => !tilePassable(x, y, w.id)));
      let deck = true; for (let y = dock.y; y < dock.y + 3; y++) for (let x = dock.x; x < dock.x + 3; x++) if (!isB(x, y) && !tilePassable(x, y, w.id)) deck = false;
      T.ok('a walker may walk the decks', deck);
      T.ok('the outline leaves the berths out', footParts(dock, 3, 3).length === 6);
      selected = [ship]; execUnitCommand({ tileX: berths[2][0], tileY: berths[2][1] });
      for (let i = 0; i < 400 && ship.path.length; i++) update();
      T.ok('…and sails into it', Math.round(ship.x) === berths[2][0] && Math.round(ship.y) === berths[2][1]);
      // its crew ashore — at a Dock only; the boat waits there for another
      execCommand({ kind: 'eject-garrison', bldgId: ship.id, unitId: v.id }, 0);
      T.ok('at the Dock, its crew steps ashore — onto the deck or the land', !v.garrisonedIn && (ship.garrison || []).length === 0 && tilePassable(Math.round(v.x), Math.round(v.y), v.id));
      enterGarrison(v, ship);
      const crewUp = b => { const c = createUnit('villager', 30, 30, 0); enterGarrison(c, b); return c; };
      // a fleet on one school keeps apart: each its own stand, never one hull inside another
      const fleet = [ship]; for (let i = 0; i < 4; i++) { const b = createUnit('fishingship', 44 + i, 22, 0); crewUp(b); fleet.push(b); }
      map[28][49].t = TERRAIN.FISH; map[28][49].res = FISH_FOOD; passabilityChangedAt(49, 28);
      selected = fleet; execUnitCommand({ tileX: 49, tileY: 28 });
      let close = 0;
      for (let t = 0; t < 900; t++) { update(); if (t < 300) continue;
        for (let i = 0; i < fleet.length; i++) for (let j = i + 1; j < fleet.length; j++) { const p = fleet[i], q = fleet[j];
          // (closer than two hulls' widths side by side, ~0.58: one boat inside another)
          if (!p.path.length && !q.path.length && p.task === 'fish' && q.task === 'fish' && Math.sqrt((p.x - q.x) ** 2 + (p.y - q.y) ** 2) < 0.6) close++; } }
      T.ok('five boats on one school keep apart (' + close + ' overlapping pairs)', close === 0);
      T.ok('…none of them on the school', fleet.every(f => !(Math.round(f.x) === 49 && Math.round(f.y) === 28)));
      const far = fleet[1], hand = entitiesById.get(far.garrison[0]);
      execCommand({ kind: 'eject-garrison', bldgId: far.id, all: true }, 0);
      T.ok('out at sea, nobody is put ashore', far.garrison.length === 1);
      const beach = createUnit('fishingship', 41, 45, 0), hand2 = crewUp(beach);
      execCommand({ kind: 'eject-garrison', bldgId: beach.id, all: true }, 0);
      T.ok('off any beach, its crew steps ashore there', !hand2.garrisonedIn && !isSeaTile(map[Math.round(hand2.y)][Math.round(hand2.x)]) && Math.abs(hand2.x - 41) <= 2);
      far.hp = 0; handleDeath(far, 1);
      T.ok('a boat sunk takes its crew down with it', hand.hp <= 0);
      // one on foot rows it: a soldier boards and is carried, but only a villager fishes; nothing mounted boards
      const ferry = createUnit('fishingship', 41, 45, 0), mil = createUnit('militia', 41, 43, 0), kn = createUnit('knight', 40, 43, 0);
      T.ok('a knight can\'t board a boat', !canGarrisonIn(ferry, 0, kn));
      selected = [mil]; execUnitCommand({ tileX: 41, tileY: 45, targetId: ferry.id });
      for (let i = 0; i < 300 && !mil.garrisonedIn; i++) update();
      T.ok('a militia ordered onto a boat boards it', mil.garrisonedIn === ferry.id);
      T.ok('…the boat sails with him aboard', !isCrewlessBoat(ferry) && !boatFishes(ferry));
      T.ok('…but never fishes', gatherTaskFor(ferry, TERRAIN.FISH) === null);
      execCommand({ kind: 'eject-garrison', bldgId: ferry.id, all: true }, 0);
      T.ok('…and steps ashore off the beach', !mil.garrisonedIn && !isSeaTile(map[Math.round(mil.y)][Math.round(mil.x)]));
      // two soldiers fit; a villager fills the boat alone (the catch needs the room)
      const duo = createUnit('fishingship', 41, 45, 0), s1 = createUnit('spearman', 41, 43, 0), s2 = createUnit('archer', 41, 43, 0), vv = createUnit('villager', 41, 43, 0);
      T.ok('two soldiers board one boat', enterGarrison(s1, duo) !== false && enterGarrison(s2, duo) !== false && duo.garrison.length === 2);
      ejectGarrison(duo, u => u === s2);
      T.ok('…a villager can\'t squeeze in beside a soldier', enterGarrison(vv, duo) === false && !vv.garrisonedIn);
      ejectGarrison(duo, u => u === s1);
      T.ok('…but crews it alone, the boat then full', enterGarrison(vv, duo) !== false && !garrisonHasRoom(duo, s1));
      // an archer aboard a stopped boat shoots from it; the one he hits answers at the boat
      const gun = createUnit('fishingship', 41, 47, 0), arc = createUnit('archer', 41, 47, 0); enterGarrison(arc, gun);
      let shore = null; for (let r = 2; r <= 4 && !shore; r++) for (let dx = -r; dx <= r && !shore; dx++) for (const dy of [-r, r]) { const x = 41 + dx, y = 47 + dy; if (map[y] && map[y][x] && !isSeaTile(map[y][x]) && tilePassable(x, y)) { shore = [x, y]; break; } }
      const foe = createUnit('spearman', shore[0], shore[1], 1); foe.stance = 'passive';
      const hp0 = foe.hp, shots0 = projectiles.length; let shot = false;
      for (let i = 0; i < 200; i++) { update(); if (projectiles.length > shots0) shot = true; }
      T.ok('an archer aboard a stopped boat shoots the foe on the shore', shot && foe.hp < hp0);
      const foe2 = createUnit('militia', shore[0], shore[1], 1); damageEntity(arc, foe2);
      T.ok('…the one he hits turns on the boat, not on the archer inside', foe2.target === gun.id);
      gun.path = [{ x: 44, y: 49 }]; arc.atkCooldown = 0; const n0 = projectiles.length; updateUnit(gun);
      T.ok('…and under way he holds his fire', projectiles.length === n0 && arc.target == null);
      foe.hp = 0; handleDeath(foe); foe2.hp = 0; handleDeath(foe2);
      // the Ferry (Feudal, at the Dock): five on foot aboard, rowed by them; a tap on the land puts them ashore there
      teamAge[0] = 0; T.ok('no Ferry in the Dark Age', canQueueUnit(dock, 'ferry').reason === 'age'); teamAge[0] = 1;
      T.ok('the Dock trains a Ferry in Feudal', isUnlocked(0, 'ferry') && BLDGS.DOCK.builds.includes('ferry'));
      T.ok('a ferry takes no population of its own', unitPop('ferry') === 0);
      const fy = createUnit('ferry', 41, 56, 0), pax = ['villager', 'militia', 'spearman', 'archer', 'villager', 'militia'].map((t, i) => createUnit(t, 37 + (i % 3), 53 + (i > 2 ? 1 : 0), 0));
      // anything of the land goes aboard a Barge (AoE2's Transport Ship); a Ferry and a Fishing Ship take those on foot
      { const f2 = createUnit('barge', 41, 58, 0), fs = createUnit('fishingship', 43, 58, 0), fOnly = createUnit('ferry', 45, 58, 0);
        T.ok('the Dock trains a Barge from Castle', BLDGS.DOCK.builds.includes('barge') && ageReq('barge') === 2 && isTransportBoat(f2) && isTransportBoat(fOnly) && !isTransportBoat(fs));
        const cargo = ['scout', 'knight', 'ram', 'trebuchet', 'tradecart'].map((t, i) => createUnit(t, 37 + i % 3, 55 + (i > 2 ? 1 : 0), 0));
        T.ok('a horse, a ram, a trebuchet, a cart may board a barge', cargo.every(u => canGarrisonIn(f2, 0, u)));
        T.ok('…none of them a ferry', cargo.every(u => !canGarrisonIn(fOnly, 0, u)));
        T.ok('ten places: a trebuchet or a ram takes four, a cart two, a horse one', garrisonCap(f2) === 10 && garrisonSeats(f2, cargo[2]) === 4 && garrisonSeats(f2, cargo[3]) === 4 && garrisonSeats(f2, cargo[4]) === 2 && garrisonSeats(f2, cargo[0]) === 1);
        T.ok('…none of them a Fishing Ship; nor a boat the barge', cargo.every(u => !canGarrisonIn(fs, 0, u)) && !canGarrisonIn(f2, 0, fs));
        { const f3 = createUnit('ferry', 39, 59, 0), sh = createUnit('sheep', 38, 57, 0), n0 = entities.length;
          T.ok('a sheep of its own may board a ferry or a Fishing Ship — no carcass, no bear', canGarrisonIn(f3, 0, sh) && canGarrisonIn(fs, 0, sh) && !boardsBoat(f3, { type: 'unit', utype: 'sheep_carcass' }) && !boardsBoat(f3, { type: 'unit', utype: 'bear' }));
          enterGarrison(sh, f3); T.ok('…aboard', sh.garrisonedIn === f3.id);
          f3.hp = 0; handleDeath(f3, 1);
          T.ok('…the ferry sunk, it drowns: no carcass left on the sea', !entities.includes(sh) && !entities.includes(f3)); }
        // (the real orders: a ferry sent at its own sheep fetches it; a sheep sent at a ferry boards)
        { const f4 = createUnit('ferry', 39, 59, 0), s1 = createUnit('sheep', 38, 57, 0), s2 = createUnit('sheep', 37, 57, 0);
          selected = [f4]; execUnitCommand({ tileX: 38, tileY: 57, targetId: s1.id });
          selected = [s2]; execUnitCommand({ tileX: 39, tileY: 59, targetId: f4.id });
          for (let i = 0; i < 1500 && !(s1.garrisonedIn && s2.garrisonedIn); i++) update();
          T.ok('a ferry sent at its own sheep fetches it', s1.garrisonedIn === f4.id); T.ok('…and a sheep sent at the ferry boards', s2.garrisonedIn === f4.id);
          for (const id of f4.garrison.slice()) { const u = entitiesById.get(id); u.garrisonedIn = undefined; u.hp = 0; } f4.garrison = []; f4.hp = 0; handleDeath(f4, 1); }
        const ram = cargo[2], rider = createUnit('militia', 38, 57, 0); enterGarrison(rider, ram);
        selected = cargo.slice(0, 4); execUnitCommand({ tileX: 41, tileY: 58, targetId: f2.id });
        // its ramp: down before the first is aboard, one up it at a time, the barge lying still under them
        const ups = []; let rampDown = true, lay = true, n0 = 0;
        for (let i = 0; i < 2400 && (f2.garrison || []).length < 4; i++) { const x0 = f2.x, y0 = f2.y; update(); const n = (f2.garrison || []).length;
          if (n > n0) { ups.push(tick); n0 = n; if (f2.setup !== BARGE_RAMP_T) rampDown = false; } if (f2.setup === BARGE_RAMP_T && (f2.x !== x0 || f2.y !== y0)) lay = false; }
        T.ok('sent at it, the horses, the ram and the trebuchet go aboard (' + (f2.garrison || []).length + ')', (f2.garrison || []).length === 4);
        T.ok('…each up its ramp, the ramp down', rampDown && f2.setup === BARGE_RAMP_T);
        T.ok('…one at a time (' + ups.map((t, i) => i ? t - ups[i - 1] : 0).join(',') + ')', ups.every((t, i) => !i || t - ups[i - 1] >= BARGE_WALK_T));
        T.ok('…the barge lying still while its ramp is down', lay);
        for (let i = 0; i < 200 && (f2.setup > 0 || f2.order); i++) update();
        T.ok('…the last aboard, the ramp goes up and its order ends', !f2.setup && !f2.order && !f2.rampT);
        T.ok('…its ten places taken: no room for the cart', garrisonCount(f2) === 10 && !garrisonHasRoom(f2, cargo[4]));
        T.ok('…the ram\'s rider left on the shore', !rider.garrisonedIn && rider.hp > 0 && !(ram.garrison || []).length);
        T.ok('…cargo is no boarding party', !boatBoards(f2));
        // put ashore: the same ramp the other way — held from sailing till it is up again
        execCommand({ kind: 'eject-garrison', bldgId: f2.id, all: true }, 0);
        const downs = []; let n1 = 4, early = false;
        for (let i = 0; i < 2400 && (f2.garrison || []).length; i++) { update(); const n = (f2.garrison || []).length; if (n < n1) { downs.push(tick); n1 = n; if (f2.setup !== BARGE_RAMP_T) early = true; } }
        T.ok('put ashore again by its ramp, each on dry ground', cargo.every(u => !u.garrisonedIn && !isSeaTile(map[Math.round(u.y)][Math.round(u.x)])));
        T.ok('…one at a time, the ramp down (' + downs.map((t, i) => i ? t - downs[i - 1] : 0).join(',') + ')', !early && downs.length === 4 && downs.every((t, i) => !i || t - downs[i - 1] >= BARGE_WALK_T));
        { selected = [f2]; execUnitCommand({ tileX: 50, tileY: 58 }); const x0 = f2.x, y0 = f2.y, up0 = f2.setup; update();
          T.ok('…sent on, it waits for its ramp to go up', up0 > 0 && f2.x === x0 && f2.y === y0 && f2.setup < up0);
          for (let i = 0; i < 100 && f2.setup > 0; i++) update(); for (let i = 0; i < 20; i++) update();
          T.ok('…then sails', f2.setup === 0 && (f2.x !== x0 || f2.y !== y0)); }
        // a trebuchet aboard a stopped Barge throws at a building from the sea; the barge waits for it to pack
        { let shore = null; for (let r = 7; r <= 12 && !shore; r++) for (let dx = -r; dx <= r && !shore; dx++) for (const dy of [-r, r]) { const x = 41 + dx, y = 62 + dy; let ok = map[y + 1] && map[y + 1][x + 1]; for (let j = 0; j < 2 && ok; j++) for (let i = 0; i < 2; i++) { const t = map[y + j][x + i]; if (isSeaTile(t) || t.occupied != null || !tilePassable(x + i, y + j)) ok = false; } if (ok) { shore = [x, y]; break; } }
          const bg = createUnit('barge', 41, 62, 0), tb = createUnit('trebuchet', 41, 62, 0), hs = createBuilding('HOUSE', shore[0], shore[1], 1); hs.complete = true; enterGarrison(tb, bg);
          const hp0 = hs.hp; let threw = false, setAt = -1;
          for (let i = 0; i < T30(900) && hs.hp > hp0 - 100; i++) { update(); if (setAt < 0 && tb.setup >= TREB_SETUP) setAt = i; if (projectiles.some(q => q.attackerId === tb.id)) threw = true; }
          T.ok('a trebuchet aboard a stopped Barge sets up and throws at an enemy building (' + distToBuilding(bg.x, bg.y, hs).toFixed(1) + ' off)', threw && setAt >= TREB_SETUP - 2 && hs.hp <= hp0 - 100 && tb.garrisonedIn === bg.id);
          selected = [bg]; execUnitCommand({ tileX: 41, tileY: 66 }); const x0 = bg.x, y0 = bg.y; update(); update();
          T.ok('…sent on, the barge waits for it to pack', bg.x === x0 && bg.y === y0 && tb.setup > 0 && tb.setup < TREB_SETUP);
          for (let i = 0; i < TREB_SETUP + 40; i++) update();
          T.ok('…then sails, the engine packed', tb.setup === 0 && (bg.x !== x0 || bg.y !== y0));
          hs.hp = 0; handleDeath(hs, 0); for (const u of [tb, bg]) { u.hp = 0; handleDeath(u, 1); } }
        // a Barge's hull overhangs its tile: it keeps a tile clear of what stands on the shore — open beach excepted
        { let g = null; for (let y = 3; y < MAP - 3 && !g; y++) for (let x = 3; x < MAP - 3 && !g; x++) { const t = map[y][x]; if (isSeaTile(t) || t.t !== TERRAIN.GRASS || t.occupied != null) continue;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if ([1, 2, 3, 4].every(k => isSeaTile(map[y + dy * k][x + dx * k]) && map[y + dy * k][x + dx * k].occupied == null) && hullClear(x + dx, y + dy) && hullClear(x + dx * 2, y + dy * 2)) { g = { x, y, dx, dy }; break; } }
          const ax = g.x + g.dx, ay = g.y + g.dy, bg = createUnit('barge', g.x + g.dx * 4, g.y + g.dy * 4, 0), fy = createUnit('ferry', g.x + g.dx * 4, g.y + g.dy * 4, 0), kn = createUnit('knight', bg.x, bg.y, 0); enterGarrison(kn, bg);
          T.ok('a Barge may lie against open beach', tilePassable(ax, ay, bg.id) && regionsFor(bg).lab[ax + ay * MAP] > 0);
          const wl = createBuilding('WALL', g.x, g.y, 1); wl.complete = true;
          T.ok('a wall on the shore closes the water beside it to a Barge, not to a Ferry', !tilePassable(ax, ay, bg.id) && regionsFor(bg).lab[ax + ay * MAP] === 0 && tilePassable(ax, ay, fy.id) && regionsFor(fy).lab[ax + ay * MAP] > 0);
          selected = [bg]; execUnitCommand({ tileX: g.x - g.dx, tileY: g.y - g.dy }); let near = true;
          for (let i = 0; i < T30(600); i++) { update(); if (!hullClear(Math.round(bg.x), Math.round(bg.y))) near = false; }
          T.ok('sent to land its load past the wall, it never comes alongside it', near && bg.hp > 0);
          wl.hp = 0; handleDeath(wl, 0);
          T.ok('the wall gone, the water is a Barge\'s again', tilePassable(ax, ay, bg.id) && regionsFor(bg).lab[ax + ay * MAP] > 0);
          for (const u of [kn, bg, fy]) if (u.hp > 0) { u.hp = 0; handleDeath(u, 1); } }
        for (const u of [...cargo, rider, f2, fs, fOnly]) { u.hp = 0; handleDeath(u, 1); } }
      selected = [fy]; execUnitCommand({ tileX: 50, tileY: 50 });
      T.ok('an empty ferry sails where it is sent', fy.path.length > 0);
      clearUnitPath(fy); issueOrder(fy, null);
      selected = pax; execUnitCommand({ tileX: 41, tileY: 56, targetId: fy.id });
      for (let i = 0; i < 900 && (fy.garrison || []).length < 5; i++) update();
      T.ok('five on foot board it', (fy.garrison || []).length === 5 && pax.filter(u => u.garrisonedIn === fy.id).length === 5);
      T.ok('…a sixth finds no room', pax.filter(u => !u.garrisonedIn).length === 1);
      T.ok('…and none of them fishes', !boatFishes(fy) && gatherTaskFor(fy, TERRAIN.FISH) === null);
      selected = [fy]; execUnitCommand({ tileX: 52, tileY: 22 });
      for (let i = 0; i < 2000 && fy.path.length; i++) update();
      T.ok('rowed out to sea with them', Math.round(fy.x) >= 48 && fy.garrison.length === 5);
      if (!(fy.garrison || []).length) return T;
      const aboard = fy.garrison.map(id => entitiesById.get(id));
      let land = null; for (let y = 22; y <= 30 && !land; y++) for (let x = 33; x <= 36 && !land; x++) if (!isSeaTile(map[y][x]) && tilePassable(x, y, aboard[0].id, aboard[0])) land = [x, y];
      selected = [fy]; execUnitCommand({ tileX: land[0], tileY: land[1] });
      T.ok('a tap on the land orders it to put them ashore there', fy.order && fy.order.kind === 'unload' && fy.path.length > 0);
      const near = u => Math.hypot(u.x - land[0], u.y - land[1]) <= 3.5;   // (five in a formation round it: its outer places)
      for (let i = 0; i < 4000 && aboard.some(u => u.garrisonedIn || !near(u) || u.path.length); i++) update();
      T.ok('…it sails over and they step ashore', fy.garrison.length === 0 && aboard.every(u => !u.garrisonedIn && !isSeaTile(map[Math.round(u.y)][Math.round(u.x)])));
      T.ok('…and walk on to the spot tapped', aboard.every(near));
      T.ok('…the ferry afloat, its order done', isSeaTile(map[Math.round(fy.y)][Math.round(fy.x)]) && !fy.order);
      // called aboard from out of reach, their own boat puts in for them (AoE2's transport); an enemy's empty one stays put
      { const two = [aboard[1], aboard[2]]; selected = [fy]; execUnitCommand({ tileX: 52, tileY: 40 });
        for (let i = 0; i < 2500 && fy.path.length; i++) update();
        T.ok('(the empty ferry, sent off, lies out of their reach)', !boatInReach(two[0], fy)); issueOrder(fy, null);
        const far = [Math.round(fy.x), Math.round(fy.y)];
        fy.team = 1; execGarrison({ bldgId: fy.id, unitIds: two.map(u => u.id) }, 0);
        T.ok('sent at an enemy\'s empty boat: it does not come for them', !fy.order && !fy.path.length && two.every(u => u.task === 'garrison' && u.garrisonTarget === fy.id));
        fy.team = 0; two.forEach(u => { u.task = null; u.garrisonTarget = null; clearUnitPath(u); });
        execGarrison({ bldgId: fy.id, unitIds: two.map(u => u.id) }, 0);
        T.ok('ordered aboard their own boat out of reach: it is called in to their shore', !!fy.order && fy.order.kind === 'pickup' && fy.path.length > 0);
        for (let i = 0; i < 4000 && two.some(u => !u.garrisonedIn); i++) update();
        T.ok('…it puts in and they board (' + Math.round(Math.hypot(fy.x - far[0], fy.y - far[1])) + ' tiles sailed) ' + JSON.stringify({ o: fy.order || 0, p: fy.path.length, at: [fy.x.toFixed(1), fy.y.toFixed(1)], us: two.map(u => [u.x.toFixed(1), u.y.toFixed(1), u.task, u.garrisonedIn || 0, u.path.length, JSON.stringify(u.retry || 0)]) }), two.every(u => u.garrisonedIn === fy.id));
        for (let i = 0; i < 200 && fy.path.length; i++) update(); update();
        T.ok('…its call done once it lies there', !fy.order);
        ejectGarrison(fy); }
      // the other way round: the boat in hand, a click on one of its own on foot — he is fetched
      { const one = aboard[1]; selected = [fy]; execUnitCommand({ tileX: 52, tileY: 40 });
        for (let i = 0; i < 2500 && fy.path.length; i++) update(); issueOrder(fy, null);
        selected = [fy]; execUnitCommand({ tileX: Math.round(one.x), tileY: Math.round(one.y), followId: one.id });
        T.ok('a boat sent at one of its own on foot: he is ordered aboard and it puts in for him', one.task === 'garrison' && one.garrisonTarget === fy.id && !!fy.order && fy.order.kind === 'pickup');
        for (let i = 0; i < 4000 && !one.garrisonedIn; i++) update();
        T.ok('…and he boards it at his shore', one.garrisonedIn === fy.id);
        for (let i = 0; i < 200 && fy.path.length; i++) update(); update(); ejectGarrison(fy); }
      // the Dock's rally flag: a boat launched sails to it, empty
      { T.ok('a Dock takes a rally point', takesRally(dock));
        const nb0 = createUnit('fishingship', berths[0][0], berths[0][1], 0); rallyNewUnit(dock, nb0);
        T.ok('no flag set: a boat launched waits at its berth', !nb0.path.length && !nb0.order);
        dock.rallyX = 47; dock.rallyY = 36; rallyNewUnit(dock, nb0);
        for (let i = 0; i < 2500 && nb0.path.length; i++) update();
        T.ok('the flag set: it sails there, nobody aboard (' + nb0.x.toFixed(1) + ',' + nb0.y.toFixed(1) + ')', isCrewlessBoat(nb0) && Math.hypot(nb0.x - 47, nb0.y - 36) <= 2);
        nb0.hp = 0; handleDeath(nb0, 1); dock.rallyX = dock.x + dock.w; dock.rallyY = dock.y + dock.h; }
      // a cove sealed by forest is no landing: ashore means ground that leads to the spot tapped
      { const fx = Math.round(fy.x), fyy = Math.round(fy.y), walker = aboard[0]; let cove = null;
        for (let r = 1; r <= 2 && !cove; r++) for (let dy = -r; dy <= r && !cove; dy++) for (let dx = -r; dx <= r && !cove; dx++) if (tilePassable(fx + dx, fyy + dy, walker.id, walker) && !isSeaTile(map[fyy + dy][fx + dx])) cove = [fx + dx, fyy + dy];
        if (cove) {
          for (const u of aboard) { u.x = cove[0] - 12; u.y = cove[1]; clearUnitPath(u); }
          for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = fx + dx, y = fyy + dy;
            if ((x !== cove[0] || y !== cove[1]) && map[y] && map[y][x] && !isSeaTile(map[y][x]) && !map[y][x].occupied) { map[y][x].t = TERRAIN.FOREST; map[y][x].res = 100; } }
          passabilityChangedAt(fx - 4, fyy - 4, 9, 9);
          walker.x = cove[0]; walker.y = cove[1]; enterGarrison(walker, fy);
          let goal = null, gd = 1e9;   // the open ground nearest the boat: the cove lies between
          for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) { const x = fx + dx, y = fyy + dy, d = Math.hypot(dx, dy);
            if (d < gd && map[y] && map[y][x] && (x !== cove[0] || y !== cove[1]) && !isSeaTile(map[y][x]) && tilePassable(x, y, walker.id, walker)) { gd = d; goal = [x, y]; } }
          T.ok('(the cove is cut off from the spot)', !regionReaches(cove[0], cove[1], goal[0], goal[1], walker.id, 0));
          issueOrder(fy, { kind: 'unload', x: goal[0], y: goal[1] }); clearUnitPath(fy);   // (lying by the cove, its sail done)
          let inCove = false; for (let i = 0; i < 3000 && (walker.garrisonedIn || walker.path.length); i++) { update(); if (!walker.garrisonedIn && Math.round(walker.x) === cove[0] && Math.round(walker.y) === cove[1]) inCove = true; }
          T.ok('a ferry does not put them ashore in a cove sealed off from the spot tapped', !inCove && (walker.garrisonedIn === fy.id || regionReaches(Math.round(walker.x), Math.round(walker.y), goal[0], goal[1], walker.id, 0)));
          if (walker.garrisonedIn) ejectGarrison(fy);
        } }
      const lost = aboard[0]; enterGarrison(lost, fy); fy.hp = 0; handleDeath(fy, 1);
      T.ok('a ferry sunk takes those aboard down with it', lost.hp <= 0);
      return T;
    }));
      // the real 2D click (doCommand): a selected worker right-clicked onto a resource takes it — trees, ore, a school
      const b = await withPage(browser, port, '/index.html', p => p.evaluate(() => {
        const T = window.__T;
        loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1],
          terrain: [{ t: 'WATER', x: 40, y: 0, w: 32, h: 72 }, { t: 'FISH', x: 46, y: 31 }, { t: 'FOREST', x: 30, y: 30 }, { t: 'GOLD', x: 30, y: 35 }],
          entities: [{ b: 'TC', x: 20, y: 20, team: 0 }, { b: 'TC', x: 20, y: 60, team: 1 }] });
        myTeam = 0; gameStarted = true; window.fogDisabled = true;
        const at = (x, y) => { const tp = mapToScreen(x + 0.5, y + 0.5), ts = logicalToScreen(Math.round(tp.sx), Math.round(tp.sy) + HALF_TH); return [ts.sx, ts.sy - 10 * ZOOM]; };
        for (const [what, utype, x, y, tx, ty, task] of [['a tree', 'villager', 28, 30, 30, 30, 'chop'], ['gold', 'villager', 28, 35, 30, 35, 'mine_gold'], ['a school', 'fishingship', 44, 31, 46, 31, 'fish']]) {
          const u = createUnit(utype, x, y, 0); if (utype === 'fishingship') enterGarrison(createUnit('villager', 30, 31, 0), u); jumpCameraToTile(tx, ty); selected = [u];
          doCommand(...at(tx, ty)); for (let i = 0; i < 10; i++) update();
          T.ok('right-click on ' + what + ': ' + task, u.task === task && u.gatherX === tx && u.gatherY === ty);
        }
        // a loaded ferry right-clicked onto the land: it sails over and puts them ashore there
        { const fy = createUnit('ferry', 46, 40, 0), pax = ['militia', 'archer'].map(t => { const u = createUnit(t, 30, 40, 0); enterGarrison(u, fy); return u; });
          jumpCameraToTile(36, 40); selected = [fy]; doCommand(...at(36, 40)); for (let i = 0; i < 3; i++) update();
          T.ok('right-click on the land with a loaded ferry: the unload order', fy.order && fy.order.kind === 'unload' && fy.order.x === 36 && fy.order.y === 40);
          for (let i = 0; i < 3000 && pax.some(u => u.garrisonedIn || u.path.length || Math.hypot(u.x - 36, u.y - 40) > 2); i++) update();
          T.ok('…they land and walk to the spot', pax.every(u => !u.garrisonedIn && Math.hypot(u.x - 36, u.y - 40) <= 2)); }
        // an empty ferry in hand, a right-click on one of its own on foot: he is fetched (the board cursor says so)
        { const fy2 = createUnit('ferry', 47, 46, 0), man = createUnit('militia', 33, 46, 0);
          for (let i = 0; i < 5; i++) update(); jumpCameraToTile(33, 46); selected = [fy2];
          T.ok('a boat in hand over one of its own on foot: "fetch him"', boatFetches(man) && !boatFetches(fy2));
          const ua = unitAnchorLogical(man), us = logicalToScreen(ua.x, ua.y), on = [us.sx, us.sy - 10 * ZOOM];   // (on the man himself)
          T.ok('…and the board cursor shows it', hoverActionAt(...on) === 'board');
          doCommand(...on); for (let i = 0; i < 3; i++) update();
          T.ok('right-click on him with the ferry selected: he is ordered aboard, the ferry called in', man.task === 'garrison' && man.garrisonTarget === fy2.id && !!fy2.order && fy2.order.kind === 'pickup');
          for (let i = 0; i < 4000 && !man.garrisonedIn; i++) update();
          T.ok('…and he boards it', man.garrisonedIn === fy2.id); selected = []; }
        // a tap with nothing selected picks a resource (viewer-only): its card; any new selection drops it
        for (const [what, tx, ty, name] of [['a tree', 30, 30, 'Tree'], ['a school', 46, 31, 'Fish']]) {
          selected = []; jumpCameraToTile(tx, ty); handleTap(...at(tx, ty)); updateUI();
          const r = selectedResource();
          T.ok('a tap on ' + what + ' selects it', r && r.x === tx && r.y === ty && byId('sel-name').textContent === name);
        }
        selected = [entities.find(e => e.btype === 'TC')];
        T.ok('…and selecting anything else drops it', selectedResource() === null);
        return T;
      }));
      return { pass: [...a.pass, ...b.pass], fail: [...a.fail, ...b.fail] };
    },

    // ------------------------------------------------ a boat sent at an enemy stops where its archers reach
    'boat-archers-range': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1],
        terrain: [{ t: 'WATER', x: 40, y: 0, w: 32, h: 72 }],
        entities: [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 20, y: 60, team: 1 }] });
      myTeam = 0;
      const b = createUnit('fishingship', 46, 20, 0), a1 = createUnit('archer', 46, 20, 0), a2 = createUnit('archer', 46, 20, 0); enterGarrison(a1, b); enterGarrison(a2, b);
      const foe = createUnit('fishingship', 62, 20, 1); enterGarrison(createUnit('villager', 62, 20, 1), foe);
      T.ok('its reach is its archers\'', boatReach(b) === a1.range && boatReach(foe) === 0);
      withCommandContext(0, [b.id], () => execUnitCommand({ tileX: 62, tileY: 20, targetId: foe.id }));
      T.ok('ordered at an enemy it sails, without a strike target of its own', b.path.length > 0 && b.target == null);
      const hp0 = foe.hp; for (let i = 0; i < 1500 && b.path.length; i++) update();
      const d = Math.hypot(b.x - foe.x, b.y - foe.y);
      T.ok('it stops within its archers\' range, not alongside (' + d.toFixed(1) + ' tiles, range ' + a1.range + ')', !b.path.length && d <= a1.range && d >= 2);
      for (let i = 0; i < 300; i++) update();
      T.ok('…stays there', Math.abs(Math.hypot(b.x - foe.x, b.y - foe.y) - d) < 0.6);
      T.ok('…and its archers shoot from where it lies', foe.hp < hp0);
      return T;
    })),

    // ------------------------------------------------ slanted walls: closed, a gate on one, nobody shut in between two; the drag
    'slanted-walls': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T, run = n => { for (let i = 0; i < n; i++) update(); };
      const setup = () => { loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], entities: [{ b: 'TC', x: 4, y: 4, team: 0 }, { b: 'TC', x: 64, y: 64, team: 1 }] });
        window.fogDisabled = true; myTeam = 0; for (let y = 16; y < 56; y++) for (let x = 16; x < 56; x++) { map[y][x].t = 0; map[y][x].res = 0; } Object.assign(resourceStore(0), { wood: 9999, stone: 9999 }); };
      for (const [dx, dy] of [[1, 1], [2, 0]]) {
        setup(); const v = [0, 1, 2, 3].map(i => createUnit('villager', 30 + i, 32 - i, 0)); selected = v.slice();
        for (const [a, b] of [[0, 0], [dx, dy]]) execWallDrag({ btype: 'WALL', start: { x: 28 + a, y: 34 + b }, corner: { x: 28 + a, y: 34 + b }, end: { x: 36 + a, y: 26 + b } });
        selected = []; run(3000);
        const w = entities.filter(e => e.btype === 'WALL');
        T.ok('two slanted walls (' + dx + ', ' + dy + ') apart are both built (' + w.filter(e => e.complete).length + '/18)', w.length === 18 && w.every(e => e.complete));
        T.ok('…and shut none of their builders in', v.every(u => findPath(Math.round(u.x), Math.round(u.y), 20, 20, u.id).length > 0));
      }
      setup(); for (let i = 0; i < 9; i++) { const e = createBuilding('WALL', 28 + i, 34 - i, 0); e.complete = true; e.hp = e.maxHp; passabilityChangedAt(e.x, e.y, 1, 1); }
      const g = placeBuilding('GATE', 32, 30, 0).bldg, foe = createUnit('militia', 31, 29, 1), own = createUnit('knight', 30, 28, 0), over = u => findPath(Math.round(u.x), Math.round(u.y), 34, 32, u.id);
      T.ok('a gate goes on a slanted wall: one tile, across it', !!g && g.w === 1 && g.h === 1 && g.gateRun === 1);
      g.complete = true; g.hp = g.maxHp; passabilityChangedAt(g.x, g.y, 1, 1);
      T.ok('its own side walks through it', over(own).some(q => q.x === 32 && q.y === 30));
      T.ok('an enemy goes round the whole wall', over(foe).length > 8 && !over(foe).some(q => q.x === 32 && q.y === 30));
      foe.hp = 0; pathUnitTo(own, 34, 32); run(200); T.ok('a knight rides through', dist(own, { x: 34, y: 32 }) < 1);
      T.ok('no gate beside the wall', !canPlace('GATE', 32, 28, 0));
      const pick = screenToTile; let at;
      const drag = L => { screenToTile = () => ({ x: at[0], y: at[1] }); at = L[0]; startWallDrag(0, 0); for (at of L.slice(1)) updateWallDrag(0, 0); const r = getWallElbowTiles(wallDragStart, wallDragCorner, wallDragEnd).map(t => t.x + ',' + t.y).join(' '); abortWallDrag(); screenToTile = pick; return r; };
      T.ok('a drag on the slant', drag([[20, 20], [21, 21], [23, 23]]) === '20,20 21,21 22,22 23,23');
      T.ok('…straight, then on the slant', drag([[20, 20], [22, 20], [24, 22]]) === '20,20 21,20 22,20 23,21 24,22');
      T.ok('…straight, then square to it: a corner', drag([[20, 20], [21, 20], [23, 20], [23, 21], [23, 23]]) === '20,20 21,20 22,20 23,20 23,21 23,22 23,23');
      // a second slanted wall right beside the first (28,34)..(36,26): the hand a tile off or two, it runs along it
      const beside = Array.from({ length: 9 }, (_, i) => (29 + i) + ',' + (34 - i)), ends = [[37, 26], [36, 26], [37, 27], [37, 28], [35, 26]];
      T.ok('beside a slanted wall the drag runs along it, the hand off or not', ends.every(q => { const r = drag([[29, 34], [30, 33], [33, 30], q]).split(' '); return r.length >= 9 - 1 && r.every((t, i) => t === (29 + i) + ',' + (34 - i)); }));
      for (const q of beside) { const [x, y] = q.split(',').map(Number), e = createBuilding('WALL', x, y, 0); e.complete = true; e.hp = e.maxHp; passabilityChangedAt(x, y, 1, 1); }
      own.x = own.fromX = 29; own.y = own.fromY = 28; clearUnitPath(own); T.ok('doubled, the way is shut but for a gate in each', !over(own).some(q => q.x === 33 && q.y === 30));
      const g2 = placeBuilding('GATE', 33, 30, 0).bldg; T.ok('…the second wall takes its own slanted gate', !!g2 && g2.w === 1 && g2.h === 1 && g2.gateRun === 1);
      g2.complete = true; g2.hp = g2.maxHp; passabilityChangedAt(33, 30, 1, 1); pathUnitTo(own, 35, 32); run(300); T.ok('…and a knight rides through both', over(own).length > 0 && dist(own, { x: 35, y: 32 }) < 1);
      return T;
    })),

    // ------------------------------------------------ the AI's boat detachment: a raid by sea, home again; the shore's defence
    'boat-hulls': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2],
        terrain: [{ t: 'WATER', x: 24, y: 0, w: 48, h: 72 }],
        entities: [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 6, y: 60, team: 1 }] });
      myTeam = 0;
      const go = (L, x, y) => { selected = L; execUnitCommand({ tileX: x, tileY: y }); selected = []; };
      const gap = L => { let m = Infinity; for (const a of L) for (const b of L) if (a.id < b.id) m = Math.min(m, dist(a, b)); return m; };
      const group = [0, 1, 2, 3, 4, 5].map(i => createUnit('barge', 32 + (i % 2) * 4, 12 + (i >> 1) * 4, 0));
      go(group, 54, 30); for (let i = 0; i < 1200; i++) update();
      T.ok('barges sent as a group arrive, a hull between them (' + gap(group).toFixed(1) + ' tiles)', gap(group) > 3.2 && group.every(b => !b.path.length && Math.hypot(b.x - 54, b.y - 30) < 14));
      const a = createUnit('barge', 44, 46, 0), b = createUnit('barge', 34, 56, 0); let near = Infinity;
      go([a], 44, 68); go([b], 56, 56); for (let i = 0; i < 700; i++) { update(); near = Math.min(near, dist(a, b)); }
      T.ok('two whose courses cross: one gives way (' + near.toFixed(1) + ' tiles at the nearest)', near > 1.5);
      T.ok('…and both get there', !a.path.length && !b.path.length && a.y > 64 && b.x > 52);
      const foot = [0, 1, 2, 3].map(i => createUnit('militia', 12 + i, 30, 0)), spread = L => Math.max(...L.map(a => Math.max(...L.map(b => dist(a, b))))), by = createUnit('barge', 27, 44, 0);
      go([...foot, by], 14, 44); for (let i = 0; i < 900; i++) update();
      T.ok('soldiers sent off with a barge stand as close as ever (' + spread(foot).toFixed(1) + ' tiles across)', spread(foot) < 5 && foot.every(m => !m.path.length));
      by.hp = 0; for (const m of foot) m.hp = 0; for (let i = 0; i < 5; i++) update();
      const war = createUnit('barge', 30, 34, 0), foe = createUnit('barge', 38, 34, 1), put = (u, bg) => { const m = createUnit(u, 30, 34, bg.team); enterGarrison(m, bg); return m; };
      for (let i = 0; i < 4; i++) put('militia', war); put('villager', foe);
      selected = [war]; withCommandContext(0, [war.id], () => execUnitCommand({ tileX: 38, tileY: 34, targetId: foe.id })); selected = [];
      for (let i = 0; i < 1000; i++) update();
      T.ok('soldiers fight from barge to barge, hulls apart, and take it', foe.team === 0);
      return T;
    })),
    'boat-steal': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1], fog: true,
        terrain: [{ t: 'WATER', x: 40, y: 0, w: 32, h: 72 }],
        entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 8, y: 60, team: 1 }] });
      const run = n => { for (let i = 0; i < n; i++) update(); };
      const boat = createUnit('fishingship', 41, 33, 0), thief = createUnit('militia', 37, 33, 1), extra = createUnit('archer', 37, 34, 1);
      run(10);
      T.ok('an empty boat sees only the water round it', teamCanSeeTile(0, 33 * MAP + 42) && !teamCanSeeTile(0, 33 * MAP + 45));
      const before = boat.team;
      myTeam = 1; selected = [thief, extra];
      withCommandContext(1, [thief.id, extra.id], () => execUnitCommand({ tileX: 41, tileY: 33, targetId: boat.id }));
      T.ok('sent at an enemy\'s empty boat: they go to board it, not to attack it', thief.task === 'garrison' && thief.garrisonTarget === boat.id && extra.target !== boat.id);
      T.ok('…still its owner\'s while they walk', boat.team === before);
      run(400);
      boat.garrison = boat.garrison || []; T.ok('the first aboard takes it (team ' + boat.team + ', ' + boat.garrison.length + ' aboard; thief ' + thief.task + ' at ' + thief.x.toFixed(1) + ',' + thief.y.toFixed(1) + ')', boat.team === 1 && boat.garrison.includes(thief.id));
      run(10);
      T.ok('…and now it sees', teamCanSeeTile(1, 33 * MAP + 45));
      const own = createUnit('villager', 38, 33, 0);
      execGarrison({ bldgId: boat.id, unitIds: [own.id] }, 0);
      T.ok('its old owner can\'t board it while it is crewed', own.task !== 'garrison');
      ejectGarrison(boat); for (const u of [thief, extra]) { u.hp = 0; handleDeath(u, 0); } run(10);
      T.ok('left empty it stays the taker\'s, and blind again', boat.team === 1 && !boat.garrison.length && !teamCanSeeTile(1, 33 * MAP + 45) && !teamCanSeeTile(0, 33 * MAP + 45));
      execGarrison({ bldgId: boat.id, unitIds: [own.id] }, 0); run(400);
      T.ok('…and can be taken back', boat.team === 0 && boat.garrison.includes(own.id));
      // hand to hand: soldiers on a boat lying alongside an enemy boat fight its crew, and take it
      const fy = createUnit('ferry', 44, 50, 1), men = [0, 1, 2].map(() => { const m = createUnit('militia', 44, 50, 1); enterGarrison(m, fy); return m; });
      const prey = createUnit('fishingship', 50, 50, 0), fisher = createUnit('villager', 50, 50, 0); enterGarrison(fisher, prey);
      T.ok('a boat of soldiers without bows: it boards, it has no reach', boatBoards(fy) && boatReach(fy) === 0 && !boatBoards(prey));
      myTeam = 1; selected = [fy];
      withCommandContext(1, [fy.id], () => execUnitCommand({ tileX: 50, tileY: 50, targetId: prey.id }));
      run(400);
      T.ok('sent at an enemy boat it lies alongside (' + dist(fy, prey).toFixed(1) + ' tiles)', boatsAlongside(fy, prey) && !fy.path.length);
      run(600);
      T.ok('its crew is cut down (fisher hp ' + fisher.hp + ')', fisher.hp <= 0 && !entitiesById.get(fisher.id));
      T.ok('…one steps across and the boat is theirs (team ' + prey.team + ', ' + prey.garrison.length + ' aboard, ' + fy.garrison.length + ' left)', prey.team === 1 && prey.garrison.length === 1 && fy.garrison.length === 2 && prey.hp === prey.maxHp);
      // a hit on a crewed boat is someone's aboard: the hull is chipped, left afloat and empty
      const tub = createUnit('fishingship', 41, 20, 0), hand = createUnit('villager', 41, 20, 0); enterGarrison(hand, tub);
      const bows = [0, 1, 2].map(i => createUnit('archer', 38, 19 + i, 1));
      for (const a of bows) withCommandContext(1, [a.id], () => execUnitCommand({ tileX: 41, tileY: 20, targetId: tub.id }));
      run(200);
      T.ok('arrows at a crewed boat wound the one aboard (hp ' + hand.hp + '/' + hand.maxHp + '), the hull chipped (' + tub.hp + '/' + tub.maxHp + ')', hand.hp < hand.maxHp && tub.hp < tub.maxHp);
      run(1500);
      T.ok('…he dies, and with nobody left to sail it the boat sinks', hand.hp <= 0 && !entitiesById.get(tub.id) && bows.every(a => !a.target));
      const tubE = createUnit('fishingship', 41, 20, 0);
      // a trebuchet's stone holes the hull: the empty boat sinks; a crewed one goes down with all aboard
      const treb = createUnit('trebuchet', 30, 20, 1);
      const th = tubE.hp; damageEntity(bows[0], tubE); T.ok('an arrow does an empty boat nothing', tubE.hp === th);
      damageEntity(treb, tubE); T.ok('a trebuchet sinks it', !entitiesById.get(tubE.id));
      // soldiers against soldiers: both sides strike
      const f2 = createUnit('ferry', 44, 60, 0), d2 = [0, 1].map(() => { const m = createUnit('militia', 44, 60, 0); enterGarrison(m, f2); return m; });
      const f3 = createUnit('ferry', 45, 60, 1), d3 = [0, 1, 2, 3].map(() => { const m = createUnit('militia', 45, 60, 1); enterGarrison(m, f3); return m; });
      run(60);
      T.ok('two crews alongside trade blows', d2.some(m => m.hp < m.maxHp) && d3.some(m => m.hp < m.maxHp));
      run(3000);
      T.ok('…to the last man: four beat two and take their ferry (team ' + f2.team + ')', d2.every(m => m.hp <= 0) && f2.team === 1 && f2.garrison.length === 1 && f3.garrison.length >= 1);
      // a bear on the shore leaves a crewed boat alone (nothing else of a player's near it)
      { const bb = createUnit('fishingship', 41, 12, 0), cv = createUnit('villager', 39, 12, 0); enterGarrison(cv, bb);
        const br = createUnit('bear', 38, 12, 255); br.homeX = 38; br.homeY = 12; run(25);
        T.ok('a bear on the shore leaves a boat alone', br.target == null && bb.hp === bb.maxHp);
        br.hp = 0; handleDeath(br, 0);
        // fishermen with no Dock come ashore on ground that leads home: not into a cove sealed by forest
        const fx = Math.round(bb.x), fy = Math.round(bb.y); let cove = null;
        for (let r2 = 1; r2 <= 2 && !cove; r2++) for (let dy = -r2; dy <= r2 && !cove; dy++) for (let dx = -r2; dx <= r2 && !cove; dx++) if (!isSeaTile(map[fy + dy][fx + dx]) && tilePassable(fx + dx, fy + dy, cv.id, cv)) cove = [fx + dx, fy + dy];
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = fx + dx, y = fy + dy; if (map[y] && map[y][x] && (x !== cove[0] || y !== cove[1]) && !isSeaTile(map[y][x]) && !map[y][x].occupied) { map[y][x].t = TERRAIN.FOREST; map[y][x].res = 100; } }
        passabilityChangedAt(fx - 4, fy - 4, 9, 9);
        clearUnitPath(bb); aiFishersAshore([bb]);
        T.ok('with only a sealed cove beside it, the fisherman stays aboard and the boat sails on for open shore', cv.garrisonedIn === bb.id && bb.path.length > 0); }
      return T;
    })),
    'ai-navy': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const start = () => { loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['ai', 'human'], difficulty: 'hard', ages: [1, 1],
        resources: [{ food: 500, wood: 1000, gold: 500, stone: 0 }, { food: 500, wood: 1000, gold: 0, stone: 0 }],
        terrain: [{ t: 'WATER', x: 40, y: 0, w: 32, h: 72 }],
        entities: [{ b: 'TC', x: 30, y: 28, team: 0 }, { b: 'TC', x: 8, y: 60, team: 1 }, { b: 'DOCK', x: 40, y: 30, team: 0 }] }); myTeam = 1; window.fogDisabled = true; teamControllers[0].difficulty = 'hard'; };
      const ai = () => AI_STATES[0], prof = () => aiProfileFor(0), tc = () => entities.find(e => e.btype === 'TC' && e.team === 0);
      const mils = () => entities.filter(e => e.team === 0 && e.type === 'unit' && isArmyUnit(e.utype) && !e.garrisonedIn);
      const step = n => { for (let i = 0; i < n; i++) { update(); if (i % 20 === 0) controlAIMilitary(ai(), mils(), tc(), prof()); } };
      start();
      for (let i = 0; i < 5; i++) createUnit('archer', 36 + (i % 3), 32 + (i > 2 ? 1 : 0), 0);
      const ferry = createUnit('ferry', 44, 33, 0);
      controlAIMilitary(ai(), mils(), tc(), prof());
      T.ok('nothing at sea to fight: no detachment', !ai().navy);
      const prey = createUnit('fishingship', 60, 40, 1), pv = createUnit('villager', 60, 40, 1); enterGarrison(pv, prey); pv.hp = pv.maxHp = 5000;   // (he lasts the test: the arrows are his)
      const seen = entityVisibleToTeam(prey, 0);
      controlAIMilitary(ai(), mils(), tc(), prof());
      T.ok('an enemy boat seen (' + seen + '): archers told off to board its ferry', !!ai().navy && ai().navy.ferry === ferry.id && ai().navy.state === 1 && ai().navy.ids.length >= 3);
      const crew = ai().navy ? ai().navy.ids.slice() : [];
      T.ok('…and the land planner leaves them be', crew.every(id => { const u = entitiesById.get(id); return u.task === 'garrison' || u.garrisonedIn; }));
      step(900);
      T.ok('they board and it sails', ai().navy && ai().navy.state === 2 && ferry.garrison.length >= 3);
      step(1500); const hp0 = pv.hp; step(600);
      T.ok('it lies off its mark and they shoot it (' + (hp0 - pv.hp) + ' off its crew, from ' + dist(ferry, prey).toFixed(1) + ' tiles)', pv.hp < hp0 && dist(ferry, prey) <= boatReach(ferry) + 0.5 && dist(ferry, prey) >= 1.5);
      prey.hp = 0; handleDeath(prey, 0); step(3600);
      T.ok('nothing left to fight: home to its Dock, its people ashore, the detachment stood down', !ai().navy && !ferry.garrison.length && crew.every(id => { const u = entitiesById.get(id); return u && !u.garrisonedIn; })
        && dist(ferry, { x: 41, y: 31 }) <= 12);
      // few soldiers, no ferry: a Boat does — the empty one by its Dock, else one built (never a Ferry for two)
      start();
      for (let i = 0; i < 2; i++) createUnit('archer', 36 + i, 32, 0);
      const prey2 = createUnit('fishingship', 60, 40, 1), pv2 = createUnit('villager', 60, 40, 1); enterGarrison(pv2, prey2); pv2.hp = pv2.maxHp = 5000;
      const dk = entities.find(e => e.btype === 'DOCK' && e.team === 0);
      controlAIMilitary(ai(), mils(), tc(), prof());
      T.ok('two archers, no vessel: a Boat queued at the Dock, not a Ferry (' + dk.queue.map(q => q.utype || q.type || q).join(',') + ')', !ai().navy && dk.queue.length === 1 && JSON.stringify(dk.queue[0]).includes('fishingship'));
      dk.queue.length = 0;
      const skiff = createUnit('fishingship', 44, 33, 0);
      controlAIMilitary(ai(), mils(), tc(), prof());
      T.ok('…an empty Boat by the Dock: they board it', !!ai().navy && ai().navy.ferry === skiff.id && ai().navy.ids.length === 2);
      controlAIFishingShips(entities.filter(e => e.team === 0 && e.type === 'unit'));
      T.ok('…and the fishing fleet leaves that Boat alone', !entities.some(u => u.utype === 'villager' && u.garrisonTarget === skiff.id) && skiff.task !== 'fish');
      step(900);
      T.ok('…and it sails with them', ai().navy && ai().navy.state === 2 && skiff.garrison.length === 2);
      step(1500); const hp2 = pv2.hp; step(600);
      T.ok('…and they shoot their mark from it (' + (hp2 - pv2.hp) + ' off its crew)', pv2.hp < hp2 && skiff.task !== 'fish');
      // a landing (navy 2): its field squad on the march at a town by the sea — men of the line go by ferry and join it there
      start();
      const line = []; for (let i = 0; i < 4; i++) line.push(createUnit('militia', 36 + (i % 2), 32 + (i >> 1), 0));
      const fy2 = createUnit('ferry', 44, 33, 0), far = createUnit('spearman', 20, 20, 0), sram = createUnit('ram', 21, 20, 0);   // (a ram along: swords alone leave a keep be)
      ai().squad = { state: 0, x: 37, y: 62, raid: 0, power: 10, since: tick, best: null, ids: [far.id, sram.id] };
      stampDangerZone(ai(), 37, 62, null, undefined, 8, 1000); controlAIMilitary(ai(), mils(), tc(), prof());   // (its objective: where the last landing was shot up)
      T.ok('a landing lately shot up afloat: none is launched for a while', !(ai().navy && ai().navy.land === 1));
      ai().dangerZones = []; ai().navy = null; line.forEach(m => { m.task = null; m.garrisonTarget = null; clearUnitPath(m); });
      controlAIMilitary(ai(), mils(), tc(), prof());
      T.ok('its squad on the march, nothing at sea: men of the line told off for a landing at its objective', !!ai().navy && ai().navy.land === 1 && ai().navy.x === 37 && ai().navy.y === 62 && ai().navy.ids.length >= 3);
      const party = ai().navy ? ai().navy.ids.slice() : [];
      for (let i = 0; i < 12000 && ai().navy; i++) { update(); if (i % 20 === 0) { if (ai().squad) ai().squad.since = tick; aiNavy(ai(), [], tc(), prof(), { threatened: false }); } }
      const landed = party.map(id => entitiesById.get(id)).filter(u => u && u.hp > 0 && !u.garrisonedIn);
      T.ok('they are put ashore by it, all of them (' + landed.length + ' of ' + party.length + ')', landed.length === party.length && landed.every(u => dist(u, { x: 41, y: 31 }) > 12));
      T.ok('…and handed to the squad', !ai().navy && !!ai().squad && landed.every(u => ai().squad.ids.includes(u.id)));
      // (nobody stays aboard to sail it: an empty boat goes home by the fleet's own rule)
      for (let i = 0; i < 4000 && dist(fy2, { x: 41, y: 31 }) > 12; i++) { update(); if (i % 20 === 0) aiBoatsHome([fy2]); }
      T.ok('the empty ferry sails home to its Dock (' + dist(fy2, { x: 41, y: 31 }).toFixed(1) + ' tiles from it, ' + fy2.garrison.length + ' aboard)', dist(fy2, { x: 41, y: 31 }) <= 12 && !fy2.garrison.length);
      // the shore's defence: an enemy boat with archers by its town — its archers on land answer where they can reach
      start();
      const def = []; for (let i = 0; i < 3; i++) def.push(createUnit('archer', 37, 26 + i, 0));
      const raider = createUnit('fishingship', 42, 27, 1); enterGarrison(createUnit('archer', 42, 27, 1), raider); enterGarrison(createUnit('archer', 42, 27, 1), raider);
      controlAIMilitary(ai(), mils(), tc(), prof());
      T.ok('a boat shooting at its shore: its archers on land take it on', aiSeaRaiders(ai(), tc()).includes(raider) && def.some(a => a.target === raider.id));
      const villagerMob = findEnemyThreatNear(ai(), 20);
      T.ok('…and no mob on foot is sent at a boat', villagerMob !== raider);
      // …and a tower goes up by its Dock: one, its own slot
      const vl = []; for (let i = 0; i < 8; i++) vl.push(createUnit('villager', 26 + i, 34, 0));
      const dk2 = entities.find(e => e.btype === 'DOCK' && e.team === 0), dc2 = footprintCenter(dk2);
      const shoreTowers = () => entities.filter(e => e.type === 'building' && e.team === 0 && isTowerBtype(e.btype) && dist(e, dc2) <= 6);
      T.ok('no tower by the Dock before', !shoreTowers().length && !ai().seaRaided);
      planAIShoreTower(ai(), tc(), vl, prof());
      const st = shoreTowers()[0];
      T.ok('its shore shot at: a tower founded by its Dock (' + (st ? st.btype + ' ' + dist(st, dc2).toFixed(1) + ' tiles off' : 'none') + ')', ai().seaRaided && shoreTowers().length === 1);
      planAIShoreTower(ai(), tc(), vl, prof());
      T.ok('…one only', shoreTowers().length === 1);
      for (const f of [createUnit('archer', 36, 33, 0), createUnit('archer', 37, 33, 0)]) f.passive = true;
      createUnit('ferry', 44, 33, 0); aiNavy(ai(), mils(), tc(), prof(), { threatened: false });
      T.ok('…and no boat is put out under their fire', !ai().navy);
      for (const u of entities.filter(e => e.team === 0 && e.type === 'unit' && e.atk > 0 && e.utype !== 'villager')) { u.hp = 0; handleDeath(u, 0); }   // (the tower alone)
      const tw = createBuilding('TOWER', 38, 27, 0); tw.complete = true; tw.hp = tw.maxHp; raider.maxHp = raider.hp = 5000;
      const rh = raider.hp; for (let i = 0; i < 400; i++) update();
      T.ok('a tower on the shore shoots a boat in its range (' + (rh - raider.hp) + ' off it at ' + dist(tw, raider).toFixed(1) + ' tiles)', raider.hp < rh);
      return T;
    })),

    // ------------------------------------------------ farms are nobody's: anyone works and replants them, nothing harms them
    'farms-free-for-all': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1],
        resources: [{ food: 0, wood: 500, gold: 0, stone: 0 }, { food: 0, wood: 500, gold: 0, stone: 0 }],
        entities: [{ b: 'TC', x: 10, y: 10, team: 0 }, { b: 'TC', x: 30, y: 10, team: 1 }, { u: 'villager', x: 20, y: 16, team: 0 }, { u: 'villager', x: 22, y: 20, team: 1 }, { u: 'militia', x: 24, y: 20, team: 1 }] });
      myTeam = 0;
      const cmd = (team, ids, c) => withCommandContext(team, ids, () => execUnitCommand(c));
      const run = (n, until) => { for (let i = 0; i < n && !(until && until()); i++) update(); };
      const store = t => resourceStore(t), v0 = entities.find(e => e.utype === 'villager' && e.team === 0), v1 = entities.find(e => e.utype === 'villager' && e.team === 1), sol = entities.find(e => e.utype === 'militia');
      sol.stance = 'passive';   // (he only strikes when told: the villagers work in peace)
      const farm = placeBuilding('FARM', 20, 18, 0).bldg;
      T.ok('a foundation is its builder\'s', !!farm && farm.team === 0 && farmIsFoundation(farm) && !farmOpenTo(farm, 1) && farmOpenTo(farm, 0));
      const hp0 = farm.hp; damageEntity(sol, farm); T.ok('…and already nothing harms it', farm.hp === hp0);
      cmd(0, [v0.id], { tileX: 20, tileY: 18, buildTargetId: farm.id }); run(2500, () => farm.complete);
      T.ok('planted, it is nobody\'s (gaia), its full food kept on it', farm.complete && farm.team === GAIA_TEAM && farm.farmMax === farmFoodFor(0) && map[18][20].res > 0);
      T.ok('…open to either player', farmOpenTo(farm, 0) && farmOpenTo(farm, 1) && !!farmAtTile(20, 18, 1, true));
      v0.task = null; v0.buildTarget = null; clearGatherTarget(v0); issueMoveOrder(v0, 14, 16); run(200);
      // the other player's villager farms it and banks the food at its own Town Center
      cmd(1, [v1.id], { tileX: 20, tileY: 18, buildTargetId: farm.id });
      const cmdOk = v1.task === 'farm';
      if (!cmdOk) { v1.task = 'farm'; v1.gatherX = 20; v1.gatherY = 18; }
      const f0 = store(1).food; run(6000, () => store(1).food > f0);
      T.ok('another player\'s villager, sent onto it, farms it (' + (cmdOk ? 'by the command' : 'task set by hand') + ')', cmdOk);
      T.ok('…and banks its food', store(1).food > f0);
      // never a target
      cmd(1, [sol.id], { tileX: 20, tileY: 18, targetId: farm.id });
      T.ok('a soldier ordered onto it gets no target', sol.target == null);
      const hp1 = farm.hp; sol.target = farm.id; run(200); damageEntity(sol, farm);
      T.ok('…and a blow does nothing', farm.hp === hp1 && entities.includes(farm));
      T.ok('the AI never lists it as an enemy', !aiVisibleEnemies({ team: 1 }, () => true).includes(farm));
      execCommand({ kind: 'delete-units', unitIds: [farm.id] }, 0); execCommand({ kind: 'delete-units', unitIds: [farm.id] }, 1);
      T.ok('nobody can delete it', entities.includes(farm) && farm.hp > 0);
      // it runs out under team 1's villager: no prepaid credit → exhausted; team 1 replants and pays
      sol.target = null; map[18][20].res = 1; run(3000, () => farm.exhausted);
      T.ok('run out, it lies exhausted — still nobody\'s', farm.exhausted && farm.team === GAIA_TEAM);
      const w0 = store(0).wood, w1 = store(1).wood;
      execCommand({ kind: 'reactivate-farm', bldgId: farm.id }, 1);
      T.ok('the other player replants it and pays; its builder pays nothing', !farm.exhausted && farm.complete && store(1).wood === w1 - FARM_RESEED_COST.w && store(0).wood === w0 && map[18][20].res === farmFoodFor(1));
      // a prepaid replant: spent by the one working it as it runs out
      store(1).prepaidFarms = 1; store(0).prepaidFarms = 1; v1.task = 'farm'; v1.gatherX = 20; v1.gatherY = 18; run(400);
      map[18][20].res = 1; run(3000, () => store(1).prepaidFarms === 0 || farm.exhausted);
      T.ok('a prepaid replant is spent by whoever works it', store(1).prepaidFarms === 0 && store(0).prepaidFarms === 1 && !farm.exhausted && map[18][20].res > 1);
      // a foundation can still be cancelled for its refund
      const w2 = store(0).wood, f2 = placeBuilding('FARM', 14, 20, 0).bldg, paid = w2 - store(0).wood;
      execCommand({ kind: 'delete-units', unitIds: [f2.id] }, 0);
      T.ok('a foundation is still its builder\'s to cancel, refunded', !entities.includes(f2) && store(0).wood === w2 && paid > 0);
      // only farms left: that player is out
      for (const e of entities.slice()) if (e.team === 1 && (e.btype === 'TC' || e.type === 'unit')) { e.hp = 0; handleDeath(e, 0); }
      T.ok('a player with nothing but farms about is eliminated', teamEliminated(1));
      return T;
    })),

    // ------------------------------------------------ Fish Trap: a boat lays a school of its team's own
    'fish-trap': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const start = ages => loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages,
        resources: [{ food: 500, wood: 1000, gold: 0, stone: 0 }, { food: 500, wood: 1000, gold: 0, stone: 0 }],
        terrain: [{ t: 'WATER', x: 40, y: 0, w: 32, h: 72 }, { t: 'FISH', x: 49, y: 28 }],
        entities: [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 20, y: 60, team: 1 }, { b: 'DOCK', x: 40, y: 30, team: 0 }] });
      const boat = (x, y, team) => { const b = createUnit('fishingship', x, y, team); enterGarrison(createUnit('villager', x, y, team), b); return b; };
      const run = (n, until) => { for (let i = 0; i < n && !(until && until()); i++) update(); };
      const wood = t => resourceStore(t).wood;
      start([0, 1]); myTeam = 0;
      let b = boat(52, 20, 0);
      execCommand({ kind: 'trap', unitIds: [b.id], x: 55, y: 20 }, 0);
      T.ok('no Fish Trap in the Dark Age', !b.order);
      start([1, 1]); myTeam = 0; b = boat(52, 20, 0);
      execCommand({ kind: 'trap', unitIds: [b.id], x: 30, y: 30 }, 0); T.ok('none on land', !b.order);
      execCommand({ kind: 'trap', unitIds: [b.id], x: 49, y: 28 }, 0); T.ok('none on a school', !b.order);
      const w0 = wood(0);
      execCommand({ kind: 'trap', unitIds: [b.id], x: 55, y: 20 }, 0);
      T.ok('the order is taken on open sea', b.order && b.order.kind === 'trap');
      const tile = map[20][55];
      run(600, () => !!tile.trap);
      T.ok('the boat sails beside the tile and the net goes down', !!tile.trap && tile.t === TERRAIN.FISH && Math.max(Math.abs(Math.round(b.x) - 55), Math.abs(Math.round(b.y) - 20)) === 1);
      T.ok('100 wood, once', wood(0) === w0 - 100);
      T.ok('still being laid: no food in it yet', tile.res <= 0 && trapLaid(tile) < 1);
      const t0 = tick; run(TRAP_LAY + 40, () => tile.res > 0);
      T.ok('laid over the laying time, then it holds 715 food', tile.res > 0 && tile.res <= TRAP_FOOD && tick - t0 >= TRAP_LAY - 3 && wood(0) === w0 - 100);
      T.ok('…and its boat fishes it', b.task === 'fish' && b.gatherX === 55 && b.gatherY === 20 && !b.order);
      const c1 = b.carrying || 0; run(400, () => (b.carrying || 0) > c1);   // (from a bite: whole intervals)
      const c0 = b.carrying || 0, tk = tick; run(600, () => (b.carrying || 0) >= c0 + 3);
      const per = (tick - tk) / Math.max(1, (b.carrying || 0) - c0), base = gatherCooldownFor(0, 'fish', GATHER_TASKS.fish.cooldown);
      T.ok('slower than a school (' + per.toFixed(1) + ' ticks a food against ' + base + ')', per > base * 1.3);
      const foe = boat(57, 20, 1);
      T.ok('nobody\'s: any player\'s boat can fish it', canGatherTile(foe, TERRAIN.FISH, 55, 20) && canGatherTile(b, TERRAIN.FISH, 55, 20) && map[20][55].trap === 1);
      const save = JSON.parse(JSON.stringify(serializeGame())); loadGame(save);
      T.ok('saved and loaded: the trap and its food', map[20][55].trap === 1 && map[20][55].res > 0 && map[20][55].t === TERRAIN.FISH);
      b = entities.find(e => e.utype === 'fishingship' && e.team === 0);
      // run it out: no Net Mending — open sea again, nobody re-lays it
      b.carrying = 0; map[20][55].res = 2; const w1 = wood(0);
      run(400, () => map[20][55].t === TERRAIN.WATER);
      T.ok('run out: open sea again, no trap', map[20][55].t === TERRAIN.WATER && !map[20][55].trap);
      run(60); T.ok('…and without Net Mending nobody lays it again', map[20][55].t === TERRAIN.WATER && wood(0) === w1 && !(b.order && b.order.kind === 'trap'));
      // with Net Mending the boat lays it again, and pays again
      applyTech(0, 'net_mending'); b.carrying = 0; b.task = null;
      execCommand({ kind: 'trap', unitIds: [b.id], x: 55, y: 20 }, 0); run(TRAP_LAY + 200, () => map[20][55].res > 0);
      const w2 = wood(0); b.carrying = 0; map[20][55].res = 2;
      run(400, () => map[20][55].t === TERRAIN.WATER); run(TRAP_LAY + 100, () => map[20][55].res > 0);
      T.ok('Net Mending: its boat lays it again by itself, 100 wood again', !!map[20][55].trap && map[20][55].res > 0 && wood(0) === w2 - 100);
      resourceStore(0).wood = 50; b.carrying = 0; map[20][55].res = 2; run(400, () => map[20][55].t === TERRAIN.WATER); run(80);
      T.ok('…not without the wood', map[20][55].t === TERRAIN.WATER && resourceStore(0).wood === 50);
      // interrupted half-way: the half-laid trap stays; a right-click on it (the real unit command) carries on, nothing more to pay
      start([1, 1]); myTeam = 0; const ib = boat(52, 40, 0), w4 = wood(0);
      execCommand({ kind: 'trap', unitIds: [ib.id], x: 55, y: 40 }, 0); run(600, () => !!map[40][55].trap); run(Math.round(TRAP_LAY / 2));
      const half = map[40][55].res;
      withCommandContext(0, [ib.id], () => execUnitCommand({ tileX: 48, tileY: 44 })); run(300);
      T.ok('interrupted: the half-laid trap stays as it was, unfishable', !layingTrap(ib) && map[40][55].trap === 1 && map[40][55].res === half && half < 0 && !canGatherTile(ib, TERRAIN.FISH, 55, 40));
      const sv = JSON.parse(JSON.stringify(serializeGame())); loadGame(sv);
      const ib2 = entities.find(e => e.utype === 'fishingship' && e.team === 0);
      T.ok('…through a save and load too', map[40][55].trap === 1 && map[40][55].res === half);
      withCommandContext(0, [ib2.id], () => execUnitCommand({ tileX: 55, tileY: 40 }));
      T.ok('a right-click on it sends the boat back to lay it', layingTrap(ib2));
      const jb = boat(57, 42, 0); execCommand({ kind: 'trap', unitIds: [jb.id], x: 55, y: 40 }, 0);
      run(TRAP_LAY + 400, () => ib2.task === 'fish' && jb.task === 'fish');
      T.ok('finished without paying again; a second boat sent to help fishes it too', map[40][55].res > 0 && wood(0) === w4 - 100 && ib2.task === 'fish' && jb.task === 'fish' && !jb.order);
      // the AI's fleet: no school about — its idle boat lays a trap by its Dock and fishes it (not in the Dark Age, not broke)
      start([1, 1]); myTeam = 0; map[28][49].t = TERRAIN.WATER; map[28][49].res = 0; passabilityChangedAt(49, 28);
      const ab = boat(45, 31, 0), mine = () => entities.filter(e => e.team === 0 && e.type === 'unit');
      teamAge[0] = 0; controlAIFishingShips(mine()); T.ok('AI: no trap in the Dark Age', !layingTrap(ab));
      teamAge[0] = 1; resourceStore(0).wood = 50; controlAIFishingShips(mine()); T.ok('AI: none without the wood', !layingTrap(ab));
      resourceStore(0).wood = 400; controlAIFishingShips(mine());
      const at = ab.order && { x: ab.order.x, y: ab.order.y }, dk = entities.find(e => e.btype === 'DOCK');
      T.ok('AI: with no school about, its idle boat goes to lay a trap by its Dock', layingTrap(ab) && Math.max(Math.abs(at.x - (dk.x + 1)), Math.abs(at.y - (dk.y + 1))) <= 8 && canLayTrapAt(at.x, at.y));
      const ab2 = boat(45, 33, 0); controlAIFishingShips(mine());
      T.ok('AI: a second boat picks another spot', layingTrap(ab2) && (ab2.order.x !== at.x || ab2.order.y !== at.y));
      run(TRAP_LAY + 600, () => ab.task === 'fish' && map[at.y][at.x].res > 0);
      T.ok('AI: it lays it and fishes it', ab.task === 'fish' && !!map[at.y][at.x].trap && map[at.y][at.x].res > 0);
      const order0 = JSON.stringify(ab2.order); controlAIFishingShips(mine()); T.ok('AI: a boat at work laying is left to it', ab.task === 'fish' && (ab2.task === 'fish' || JSON.stringify(ab2.order) === order0));
      return T;
    })),

    // ------------------------------------------------ trade cart: gold by Market distance
    // Pressing in on its target, a unit never slips diagonally through the gap between two trees (findPath's own rule):
    // a villager butchering a sheep across such a corner stays on its side of it.
    'press-no-corner-squeeze': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1],
        terrain: [{ t: 'FOREST', x: 31, y: 30 }, { t: 'FOREST', x: 30, y: 31 }],
        entities: [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 48, y: 48, team: 1 }] });
      const v = createUnit('villager', 31, 31, 0);
      let crossed = false; for (let i = 0; i < 200; i++) { pressToContact(v, 30, 30, 0.3); if (Math.round(v.x) === 30 && Math.round(v.y) === 30) crossed = true; }
      T.ok('pressed at a spot across a tree corner, it stays on its side', !crossed && Math.round(v.x) === 31 && Math.round(v.y) === 31);
      const w = createUnit('villager', 40, 40, 0); for (let i = 0; i < 200; i++) pressToContact(w, 39, 39, 0.3);
      T.ok('across open ground it presses in as before', Math.hypot(w.x - 39, w.y - 39) < 0.6);
      return T;
    })),

    // A sheep on its way to the dragon that an enemy captures stops: the offer was its old owner's. The new owner can
    // send it again. And a knocked-out AI's soldiers still fight beside its ally.
    'sheep-capture-and-knocked-out-ally': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 3, controllers: ['human', 'ai', 'human'], alliances: [0, 1, 1], ages: [2, 2, 2], entities: [
        { b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 44, y: 44, team: 2 }, { b: 'HOUSE', x: 40, y: 8, team: 1 }] });
      const d = createUnit('dragon', 30, 30, GAIA_TEAM); d.homeX = 30; d.homeY = 30; d.awake = false; d.calmSince = 0;
      const s = createUnit('sheep', 20, 20, 0); myTeam = 0; selected = [s]; execUnitCommand({ targetId: d.id, tileX: 30, tileY: 30 });
      createUnit('militia', 21, 21, 2).stance = 'stand';
      for (let i = 0; i < 12 && s.team === 0; i++) update();
      const caught = s.team === 2, off = s.offerTo === undefined && !(s.order && s.order.kind === 'move'), x0 = s.x, y0 = s.y;
      for (let i = 0; i < T30(300); i++) update();
      T.ok('captured on its way, it stops: the offer is off, the dragon untouched', caught && off && Math.hypot(s.x - x0, s.y - y0) < 3 && d.rideLeft === undefined);
      defeatedTeams[1] = true;
      const vet = createUnit('militia', 46, 41, 1), raider = createUnit('militia', 47, 42, 0); raider.stance = 'stand';
      let helped = false; for (let i = 0; i < T30(900) && !helped; i++) { update(); helped = vet.target === raider.id || raider.hp <= 0; }
      T.ok('knocked out, an AI\'s soldier still fights a raider at its ally\'s town', helped);
      return T;
    })),

    // Brought down by arrows mid-meal, the dragon's ride and meal are both off: it flies home, and the sheep it was
    // eating is free again (not left standing, offered, for good).
    'dragon-ko-mid-meal': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], entities: [
        { b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 48, y: 48, team: 1 }] });
      const d = createUnit('dragon', 30, 30, GAIA_TEAM); d.homeX = 30; d.homeY = 30; d.awake = false; d.calmSince = 0;
      const s = createUnit('sheep', 33, 31, 0); s.offerTo = d.id;
      for (let i = 0; i < 20 && d.eatLeft === undefined; i++) update();
      const eating = d.eatLeft !== undefined;
      d.hp = 1; damageEntity(createUnit('archer', 36, 30, 1), d);
      for (let i = 0; i < T30(1500) && dragonAloft(d); i++) update();
      for (let i = 0; i < T30(200); i++) update();
      T.ok('knocked out mid-meal: home, the meal off, the sheep free', eating && !dragonAloft(d) && d.eatLeft === undefined && d.eatId === undefined
        && !!entitiesById.get(s.id) && !s.offered && s.offerTo === undefined);
      return T;
    })),

    // Attack move and patrol (AoE2): they fight what they meet, then go on; a plain move walks past. A patrol goes back and forth.
    'march-orders': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T, near = (u, x, y, r = 2.5) => simHypot(u.x - x, u.y - y) <= r, run = (n, f) => { for (let i = 0; i < n; i++) { update(); if (f && f()) return true; } return false; };
      const field = (mine, foes) => { loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], entities: [
          { b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 }, ...mine.map(([u, x, y]) => ({ u, x, y, team: 0 })), ...foes.map(f => ({ ...(BLDGS[f[0]] ? { b: f[0] } : { u: f[0] }), x: f[1], y: f[2], team: 1 }))] });
        return [entities.filter(e => e.type === 'unit' && e.team === 0), entities.filter(e => e.team === 1 && e.btype !== 'TC')]; };
      const send = (U, x, y, march) => execCommand({ kind: 'command', unitIds: U.map(u => u.id), tileX: x, tileY: y, march }, 0);
      const six = Array.from({ length: 6 }, (_, i) => ['militia', 14 + i % 3, 30 + (i / 3 | 0)]);
      let [A, F] = field(six, [['villager', 27, 33]]); send(A, 42, 30); run(T30(1800), () => A.every(u => near(u, 42, 30, 4)));
      T.ok('a plain move walks past an enemy', F[0].hp > 0 && A.every(u => near(u, 42, 30, 4)));
      [A, F] = field(six, [['villager', 27, 33]]); send(A, 42, 30, 'attackmove'); run(T30(2400), () => F[0].hp <= 0);
      T.ok('an attack move stops to fight it', F[0].hp <= 0);
      run(T30(1800), () => A.every(u => !u.order)); T.ok('and then goes on to where it was sent', A.every(u => near(u, 42, 30, 4) && !u.order));
      [A, F] = field(six, [['HOUSE', 27, 29]]); send(A, 42, 30, 'attackmove'); run(T30(6000), () => F[0].hp <= 0 && A.every(u => near(u, 42, 30, 4)));
      T.ok('a building on the way is razed, then on', F[0].hp <= 0 && A.every(u => near(u, 42, 30, 4)));
      [A, F] = field([...six, ['ram', 13, 30], ['wizard', 13, 31]], [['HOUSE', 27, 29]]); const ram = A.find(u => u.utype === 'ram'), wiz = A.find(u => u.utype === 'wizard'); send(A, 42, 30, 'attackmove');
      let hit = false; run(T30(6000), () => { hit = hit || ram.target === F[0].id; return A.every(u => near(u, 42, 30, 5)); });
      T.ok('a ram joins in, the wizard comes along', hit && near(wiz, 42, 30, 5) && near(ram, 42, 30, 5), [hit, wiz.x, wiz.y, ram.x, ram.y].join());
      [A, F] = field(six, []); send(A, 30, 30, 'patrol'); let legs = 0, out = true; const turns = n => { legs = 0; out = A[0].order.x > 22; run(n, () => { if (A.every(u => out ? near(u, 30, 30, 4) : near(u, 15, 30, 4))) { legs++; out = !out; } }); }; turns(T30(3600));
      T.ok('a patrol goes back and forth', legs >= 4 && A.every(u => u.order && u.order.kind === 'patrol'), 'legs ' + legs);
      const foe = createUnit('villager', 23, 33, 1); run(T30(2400), () => foe.hp <= 0); T.ok('kills who crosses it', foe.hp <= 0);
      turns(T30(3000)); T.ok('and carries on', legs >= 2, 'legs ' + legs);
      const r = createUnit('scout', 24, 33, 1); execCommand({ kind: 'command', unitIds: [r.id], tileX: 24, tileY: 58 }, 1); run(T30(1800)); T.ok('no runaway draws them off', A.every(u => u.y < 30 + CHASE_FAR + 4 && u.order));
      send(A, 20, 20); run(T30(1500)); T.ok('another order ends it', A.every(u => !u.order && near(u, 20, 20, 4)));
      [A, F] = field(six, [['villager', 27, 33]]); execCommand({ kind: 'set-stance', unitIds: A.map(u => u.id), stance: 'passive' }, 0); send(A, 42, 30, 'attackmove'); run(T30(1800));
      T.ok('No Attack only walks', F[0].hp > 0 && A.every(u => near(u, 42, 30, 4)));
      return T;
    })),

    // Relics: laid out fair, fetched and stored by a Wizard, gold for as long as the Monastery stands, dropped with who had them.
    'relics': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T, run = (n, f) => { for (let i = 0; i < n; i++) { update(); if (f && f()) return true; } return false; };
      const world = (lvl, extra = []) => { loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', lvl], ages: [2, 2], relics: [{ x: 30, y: 30 }, { x: 40, y: 30 }], entities: [
          { b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 }, { b: 'MONASTERY', x: 20, y: 26, team: 0 }, { u: 'wizard', x: 26, y: 33, team: 0 }, ...extra] });
        return [entities.find(e => e.btype === 'MONASTERY' && e.team === 0), entities.find(e => e.utype === 'wizard' && e.team === 0)]; };
      const cmd = (w, o) => execCommand({ kind: 'command', unitIds: [w.id], tileX: 30, tileY: 30, ...o }, w.team), gold = t => resourceStore(t).gold;
      let [m, w] = world('human'); cmd(w, { relic: 0 });
      T.ok('a Wizard sent at a relic picks it up', run(T30(900), () => relics[0].at === w.id) && !w.order);
      const hurt = createUnit('militia', Math.round(w.x) + 1, Math.round(w.y), 0), foe = createUnit('militia', Math.round(w.x) - 2, Math.round(w.y), 1); hurt.hp = 5; foe.stance = 'passive';
      T.ok('carrying, he neither heals nor converts', !canHeal(w, hurt) && !canConvert(w, foe)); foe.hp = 1; damageEntity(hurt, foe);
      cmd(w, { relic: 1 }); run(T30(600)); T.ok('nor takes a second', relics[1].at == null && relics[0].at === w.id);
      let g = gold(0); cmd(w, { dropId: m.id }); T.ok('stored in the Monastery', run(T30(1500), () => relics[0].at === m.id) && !carriedRelic(w));
      g = gold(0); run(60 * TPS); T.ok('30 gold a minute', gold(0) - g === 30, gold(0) - g);
      cmd(w, { relic: 1 }); run(T30(1500), () => relics[1].at === w.id); w.hp = 1; damageEntity(createUnit('knight', 44, 44, 1), w); run(3);
      T.ok('dropped where he fell', relics[1].at == null && simHypot(relics[1].x - w.x, relics[1].y - w.y) < 3, JSON.stringify(relics[1]));
      const snap = { t: tick, state: lockstepCaptureState() }, c0 = simChecksum(); relics[1].x = 1; T.ok('in the checksum', simChecksum() !== c0); lockstepRestore(snap); T.ok('and the snapshot', simChecksum() === c0);
      const save = serializeGameForWire(); T.ok('and the save', JSON.stringify(save.relics) === JSON.stringify(relics));
      T.ok('nothing is built on one', !canPlace('HOUSE', relics[1].x, relics[1].y, 0, true));
      m = entities.find(e => e.btype === 'MONASTERY'); const ram = createUnit('ram', 30, 40, 1); m.hp = 1; damageEntity(ram, m); run(3);
      T.ok('a fallen Monastery gives its relics up', relics[0].at == null && map[relics[0].y][relics[0].x].occupied == null && simHypot(relics[0].x - 21, relics[0].y - 27) < 5, JSON.stringify(relics[0]));
      g = gold(0); run(T30(300)); T.ok('and its gold stops', gold(0) === g);
      // the computer's own errand
      [m, w] = world('ai', [{ b: 'MONASTERY', x: 44, y: 44, team: 1 }, { u: 'wizard', x: 47, y: 48, team: 1 }, ...[0, 1, 2, 3].map(i => ({ u: 'villager', x: 47 + i, y: 56, team: 1 }))]);
      const aim = entities.find(e => e.btype === 'MONASTERY' && e.team === 1); T.ok('the computer stores them too', run(T30(9000), () => relicsIn(aim) === 2), relicsIn(aim));
      // the map's own
      for (const [size, n, teams, isl] of [['small', 5, 2], ['medium', 5, 4], ['huge', 9, 8], ['medium', 5, 2, true]]) { NUM_TEAMS = teams; window.mapIslands = !!isl; window.__pendingMatchSeed = 7; setMapSize(size); restartGame('standard');
        const far = Math.min(...relics.flatMap(r => STARTS.map(s => simHypot(r.x - s.x - 1.5, r.y - s.y - 1.5)))), apart = Math.min(...relics.flatMap((r, i) => relics.slice(i + 1).map(q => simHypot(r.x - q.x, r.y - q.y))));
        T.ok(size + (isl ? ' islands' : '') + ': ' + n + ' relics, off every town, apart', relics.length === n && far > 9 && apart > 7 && relics.every(r => walkable(r.x, r.y, null, true)), [relics.length, far.toFixed(1), apart.toFixed(1)].join()); }
      // the dragon's egg: in its lair, the thief its prey, left alone by the computer
      window.mapIslands = false; window.dragonDisabled = false; NUM_TEAMS = 2; window.__pendingMatchSeed = 3; setMapSize('medium'); restartGame('standard');
      const d = entities.find(e => e.utype === 'dragon'), egg = relics[0]; T.ok('the egg lies by the dragon, the only one', isEgg(egg) && lairOf(egg) === d && relics.filter(isEgg).length === 1 && new Set(relics.map(r => r.kind)).size === 5, relics.map(r => r.kind).join());
      for (const e of entities) if (e.utype === 'bear') e.hp = 0;
      const thief = createUnit('wizard', egg.x + 4, egg.y + 2, 0); cmd(thief, { relic: 0 }); T.ok('a Wizard takes it, and the dragon goes for him', run(T30(600), () => egg.at === thief.id) && d.target === thief.id);
      cmd(thief, { tileX: egg.x + 12, tileY: egg.y + 7 }); T.ok('its fire finds one who only runs', run(T30(1800), () => thief.hp < thief.maxHp), thief.hp);
      const keep = createBuilding('MONASTERY', 6, 30, 0); keep.complete = true; keep.hp = keep.maxHp; egg.at = keep.id; relics[1].at = keep.id; const g0 = gold(0); run(60 * TPS); T.ok('the egg pays double: 90 with another relic', gold(0) - g0 === 90 && relicGoldIn(keep) === 90, gold(0) - g0);
      window.dragonDisabled = true; window.__pendingMatchSeed = 3; restartGame('standard'); T.ok('no dragon, no egg', relics.length === 5 && !relics.some(isEgg)); window.dragonDisabled = false;
      return T;
    })),

    // The Loom: villagers tougher, those standing and those born after
    'loom': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T; loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], entities: [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 }, { u: 'villager', x: 14, y: 14, team: 0 }, { u: 'militia', x: 20, y: 14, team: 0 }] });
      const v = entities.find(e => e.utype === 'villager'), s = entities.find(e => e.utype === 'militia'), tc = entities.find(e => e.btype === 'TC'), hp = v.maxHp, sh = s.maxHp, blow = () => { const q = createUnit('villager', 16, 16, 0), h = q.hp; damageEntity(createUnit('militia', 17, 16, 1), q); return h - q.hp; }, b0 = blow();
      resourceStore(0).gold = 60; execCommand({ kind: 'research', bldgId: tc.id, tech: 'loom', target: 'loom' }, 0); const on = tc.research != null; for (let i = 0; i < T30(760); i++) update();
      T.ok('researched at the Town Center for 50 gold', on && hasUpgrade(0, 'loom') && resourceStore(0).gold === 10, [on, resourceStore(0).gold].join());
      T.ok('+15 hit points, standing and new', v.maxHp === hp + 15 && v.hp === hp + 15 && createUnit('villager', 18, 18, 0).maxHp === hp + 15, v.maxHp);
      T.ok('and a little armour', blow() === b0 - 1, b0); T.ok('villagers only', s.maxHp === sh); return T;
    })),

    // Hard founds a second Town Center in the Castle Age and trains at both; Medium keeps to one, and so does a Hard town with its villagers trained.
    'ai-second-tc': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const town = (lvl, age, vils) => { loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'ai'], ages: [2, age], entities: [
          { b: 'TC', x: 6, y: 6, team: 0 }, { u: 'villager', x: 12, y: 12, team: 0 }, { b: 'TC', x: 40, y: 40, team: 1 }, { b: 'BARRACKS', x: 34, y: 40, team: 1 },
          ...Array.from({ length: 12 }, (_, i) => ({ b: 'HOUSE', x: 24 + 3 * (i % 6), y: 50 + 3 * (i / 6 | 0), team: 1 })),
          ...Array.from({ length: vils }, (_, i) => ({ u: 'villager', x: 36 + i % 10, y: 46 + (i / 10 | 0), team: 1 }))] });
        teamControllers[1].difficulty = lvl; Object.assign(resourceStore(1), { food: 4000, wood: 2000, gold: 300, stone: 300 }); return () => entities.filter(e => e.btype === 'TC' && e.team === 1); };
      let tcs = town('hard', 2, 30);
      for (let i = 0; i < T30(1800) && tcs().length < 2; i++) update();
      T.ok('Hard founds a second Town Center in the Castle Age', tcs().length === 2);
      for (let i = 0; i < T30(6000) && tcs().length > 1 && !tcs()[1].complete; i++) update();
      let both = false; for (let i = 0; i < T30(1200) && !both; i++) { update(); both = tcs().length === 2 && tcs().every(b => b.queue.includes('villager')); }
      T.ok('and trains villagers at both', both);
      for (const [name, lvl, age, vils] of [['Medium keeps to one', 'standard', 2, 24], ['Hard has none in the Feudal Age', 'hard', 1, 24], ['none with its villagers trained', 'hard', 2, 56]]) {
        tcs = town(lvl, age, vils); if (age < 2) resourceStore(1).gold = 0; for (let i = 0; i < T30(1800); i++) update(); T.ok(name, tcs().length === 1); }
      return T;
    })),

    // A Town Center lost is not the end while a villager lives: they build another (one a team), the AI does too; the
    // knockout is the last villager falling with no Town Center standing.
    'tc-rebuild': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 3, controllers: ['human', 'ai', 'human'], ages: [2, 2, 2], entities: [
        { b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 48, y: 48, team: 1 }, { b: 'TC', x: 48, y: 6, team: 2 },
        { u: 'villager', x: 12, y: 12, team: 0 }, { u: 'villager', x: 13, y: 12, team: 0 },
        ...[0, 1, 2, 3].map(i => ({ u: 'villager', x: 44 + i, y: 44, team: 1 }))] });
      for (const t of [0, 1]) { const r = resourceStore(t); r.wood = 1000; r.stone = 500; }
      const tcOf = t => entities.find(e => e.btype === 'TC' && e.team === t);
      teamAge[0] = 1; T.ok('a second Town Center is refused before the Castle Age', !!placeBuilding('TC', 14, 14, 0).fail); teamAge[0] = 2;
      const raze = b => { b.hp = 0; handleDeath(b); };
      raze(tcOf(0));
      T.ok('the Town Center falls: villagers alive, the team plays on', !defeatedTeams[0] && !gameOver);
      const site = placeBuilding('TC', 14, 14, 0).bldg;
      T.ok('its villagers found another', !!site && site.btype === 'TC');
      // two in the Castle Age: both train, no third; one lost, the team plays on and may found again
      const two = placeBuilding('TC', 22, 22, 0).bldg; T.ok('in the Castle Age, a second one; no third', !!two && !!placeBuilding('TC', 30, 30, 0).fail);
      for (const b of [site, two]) { b.complete = true; b.hp = b.maxHp; } passabilityChangedAt(0, 0, MAP, MAP); resourceStore(0).food = 500;
      const n0 = entities.filter(e => e.team === 0 && e.utype === 'villager').length; for (const b of [site, two]) queueUnit(b, 'villager'); for (let i = 0; i < T30(1200); i++) update();
      T.ok('both train villagers', entities.filter(e => e.team === 0 && e.utype === 'villager').length === n0 + 2);
      resourceStore(0).food = 5000; resourceStore(0).gold = 5000; teamAge[0] = 1; execResearch(site, 'age'); execResearch(two, 'age'); T.ok('only one of them advances the age', !!site.research && !two.research); site.research = null; teamAge[0] = 2;
      raze(two); T.ok('one of two lost: no knockout, and room for another', !defeatedTeams[0] && !tcRefusal(0) && teamTC(0) === site);
      raze(tcOf(1));
      for (let i = 0; i < T30(600) && !tcOf(1); i++) update();
      const aiSite = tcOf(1);
      for (let i = 0; i < T30(9000) && aiSite && !aiSite.complete; i++) update();
      T.ok('the AI rebuilds its own, and is not out', !!aiSite && aiSite.complete && !defeatedTeams[1]);
      raze(site);
      T.ok('no Town Center but villagers: still in', !defeatedTeams[0]);
      entities.filter(e => e.utype === 'villager' && e.team === 0).forEach(v => { v.hp = 0; handleDeath(v); });
      T.ok('the last villager falls with no Town Center: knocked out', !!defeatedTeams[0]);
      // (a foundation is not a Town Center for the knockout: with no villager left to build it, the team is out)
      const r1 = resourceStore(1); r1.wood = 1000; r1.stone = 500;
      raze(tcOf(1)); const found = placeBuilding('TC', 30, 40, 1).bldg;
      entities.filter(e => e.utype === 'villager' && e.team === 1).forEach(v => { v.hp = 0; handleDeath(v); });
      T.ok('only a foundation left and no villagers: knocked out', !!found && !found.complete && !!defeatedTeams[1]);
      return T;
    })),

    // The Castle (AoE2): Castle Age only, 650 stone; it looses five arrows unmanned, more with villagers inside.
    'castle': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1], entities: [
        { b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 48, y: 48, team: 1 }, { u: 'villager', x: 14, y: 12, team: 0 }] });
      const r = resourceStore(0); r.stone = 1000;
      T.ok('Feudal: no Castle', !!placeBuilding('CASTLE', 20, 20, 0).fail);
      teamAge[0] = 2;
      const site = placeBuilding('CASTLE', 20, 20, 0).bldg;
      T.ok('Castle Age: a Castle site, 650 stone spent', !!site && site.btype === 'CASTLE' && r.stone === 350);
      site.complete = true; site.buildProgress = site.buildTime; site.hp = site.maxHp;
      const foes = [0, 1, 2, 3, 4, 5].map(i => { const u = createUnit('militia', 24 + (i % 3), 27 + (i / 3 | 0), 1); u.hp = u.maxHp = 9999; return u; });
      const volley = () => { projectiles.length = 0; site.atkCooldown = 0; updateBuildingArrows(site); return projectiles.filter(q => q.attackerId === site.id).length; };
      const v0 = volley();
      T.ok(`unmanned, a volley of 5 (got ${v0})`, v0 === 5);
      const vils = [0, 1, 2, 3].map(i => createUnit('villager', 14 + i, 14, 0));
      for (const v of vils) T.ok('a villager garrisons it', enterGarrison(v, site) !== false);
      const v1 = volley();
      T.ok(`four villagers inside: one more (got ${v1})`, v1 === 6);
      return T;
    })),

    // The Monastery (3x3, Castle Age) and its Wizard: he heals 2.5 hp a second from a few tiles off — sent to a wounded
    // unit by a click, or on his own when idle.
    'convert': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 5, numTeams: 3, controllers: ['human', 'human', 'human'], alliances: [0, 1, 0], ages: [2, 2, 2], entities: [
        { b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 48, y: 48, team: 1 }, { u: 'villager', x: 47, y: 47, team: 1 }, { b: 'TC', x: 48, y: 6, team: 2 }] });
      for (let y = 14; y < 46; y++) for (let x = 14; x < 46; x++) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; }
      const run = n => { for (let i = 0; i < n; i++) update(); }, send = (us, t) => { submitCommand({ kind: 'command', unitIds: us.map(u => u.id), targetId: t.id, tileX: Math.round(t.x), tileY: Math.round(t.y) }); };
      const w = createUnit('wizard', 25, 30, 0), k = createUnit('knight', 37, 30, 1); k.stance = 'passive';
      const a = createUnit('archer', 34, 27, 0); createUnit('villager', 30, 22, 0);
      run(T30(60)); T.ok('idle, he converts no one', k.team === 1 && !w.castT); a.stance = 'passive'; k.hp = k.maxHp;
      send([a], k); run(20); const chasing = a.target === k.id; k.hp = 60;
      send([w], k); run(T30(30)); T.ok('sent at a knight: he walks up', w.order && w.order.kind === 'convert' && w.x > 25);
      let n = 0; while (!w.castT && n++ < T30(1200)) { run(1); k.hp = 60; }
      T.ok(`and starts within his reach (${dist(w, k).toFixed(1)})`, dist(w, k) <= WIZARD_CAST_REACH);
      const h0 = simChecksum(); w.castT++; const h1 = simChecksum(); w.castT--; w.recharge = 5; const h2 = simChecksum(); w.recharge = 0; T.ok('his clocks are hashed', h0 !== h1 && h0 !== h2);
      n = 0; while (k.team === 1 && n++ < T30(400)) { run(1); k.hp = 60; }
      T.ok(`6 s on, the knight is his side's (${n} ticks)`, k.team === 0 && Math.abs(n - WIZARD_CAST) <= 2);
      T.ok('the archer sent after it lets it be', chasing && a.target !== k.id);
      T.ok('he gathers his power, his order done', w.recharge === WIZARD_RECHARGE && w.order === null && w.healId == null);
      const foe = createUnit('militia', Math.round(w.x) + 3, Math.round(w.y), 1); foe.stance = 'passive'; send([w], foe); run(T30(300)); T.ok('spent: he can turn no other', foe.team === 1 && foe.hp > 0 && !w.castT && w.recharge > 0);
      if (foe.hp > 0) { foe.hp = 0; handleDeath(foe); }
      w.recharge = 0; k.stance = 'passive';
      const hurt = createUnit('militia', Math.round(w.x) + 4, Math.round(w.y), 1); hurt.atk = 1; send([w], hurt); run(T30(60));
      T.ok('the one under his magic comes at him', hurt.target === w.id && w.castT > 0);
      hurt.target = null; hurt.stance = 'passive'; hurt.x = hurt.fromX = hurt.tx = w.x + 9; clearUnitPath(hurt); run(2);
      T.ok('out of his reach: he must start over', !w.castT);
      hurt.hp = 0; handleDeath(hurt);
      const b = createUnit('ram', Math.round(w.x) + 4, Math.round(w.y), 1); b.stance = 'passive'; const al = createUnit('militia', Math.round(w.x) + 3, Math.round(w.y) + 2, 2);
      T.ok('not a ram, not an ally, not a Town Center', !canConvert(w, b) && !canConvert(w, al) && !canConvert(w, entities.find(e => e.btype === 'TC' && e.team === 1)));
      const tc = entities.find(e => e.btype === 'TC' && e.team === 1), v = entities.find(e => e.utype === 'villager' && e.team === 1);
      tc.hp = 0; handleDeath(tc); const stood = !defeatedTeams[1];
      v.x = v.fromX = v.tx = w.x + 4; v.y = v.fromY = v.ty = w.y; clearUnitPath(v); w.hp = 1000; send([w], v);
      n = 0; while (v.team === 1 && n++ < T30(500)) run(1);
      T.ok('its last villager turned, no Town Center: knocked out', stood && v.team === 0 && defeatedTeams[1]);
      return T;
    })),
    'wizard-upgrades': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'human'], ages: [1, 2], entities: [
        { b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 }, { b: 'MONASTERY', x: 14, y: 6, team: 0 }] });
      for (let y = 14; y < 46; y++) for (let x = 14; x < 46; x++) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; }
      const run = (n, until) => { let i = 0; for (; i < n && !(until && until()); i++) update(); return i; }, near = (a, b) => Math.abs(a - b) < 1e-9;
      const m = entities.find(e => e.btype === 'MONASTERY'), r = resourceStore(0), w = createUnit('wizard', 20, 30, 0), foe = createUnit('wizard', 44, 44, 1);
      const research = k => submitCommand({ kind: 'research', bldgId: m.id, target: k });
      r.gold = 1000; research('enchanted_robe'); run(2); T.ok('Feudal: not yet', !m.research && r.gold === 1000);
      teamAge[0] = 2; w.hp = 10;
      let left = 1000;
      for (const [k, g] of [['enchanted_robe', 175], ['swift_boots', 140], ['spellbook', 120], ['crystal_orb', 200]]) {
        research(k); left -= g; const n = run(T30(2100), () => hasUpgrade(0, k));
        T.ok(`${k}: ${g} gold, researched (${n} ticks)`, r.gold === left && Math.abs(n - UPGRADES[k].researchTicks) <= 3);
      }
      T.ok(`the robe: 45 health, a wound kept (${w.hp}/${w.maxHp})`, w.maxHp === 45 && w.hp === 25);
      const born = createUnit('wizard', 20, 33, 0);
      T.ok('one trained after has the same', born.hp === 45 && born.maxHp === 45 && near(born.speed, w.speed) && near(w.speed, UNITS.wizard.speed * 1.15));
      T.ok('the other side has none of it', foe.maxHp === 30 && near(foe.speed, UNITS.wizard.speed) && wizardCastReach(1) === 6 && wizardRecharge(1) === WIZARD_RECHARGE);
      born.hp = 0; handleDeath(born);
      const k = createUnit('militia', 29, 30, 1); k.stance = 'passive'; k.atk = 0;
      window.fogDisabled = false; run(T30(20)); const saw = entityVisibleToTeam(k, 0);
      teamTechs[0] &= ~techMask(['crystal_orb']); run(T30(20)); const unaided = entityVisibleToTeam(k, 0); teamTechs[0] |= techMask(['crystal_orb']); run(T30(20));
      T.ok('alone in the fog, only the orb shows him one 9 tiles off', saw && !unaided);
      const send = t => submitCommand({ kind: 'command', unitIds: [w.id], targetId: t.id, tileX: Math.round(t.x), tileY: Math.round(t.y) });
      send(k); run(8);
      T.ok(`the orb: he begins from there (${dist(w, k).toFixed(1)})`, w.castT > 0 && w.x === 20);
      run(T30(300), () => k.team === 0);
      T.ok('the spellbook: half the wait', k.team === 0 && Math.abs(w.recharge - WIZARD_RECHARGE / 2) <= 1);
      changeUnitOwner(foe, 0); foe.maxHp = 45; foe.hp = 45; UPGRADES.enchanted_robe.apply(0); T.ok('one who had a robe already is not raised twice', foe.maxHp === 45 && foe.hp === 45);
      return T;
    })),
    'tame': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const make = n => { loadScenario({ map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], entities: [{ b: 'TC', x: 4, y: 4, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 }] });
        for (let y = 12; y < 48; y++) for (let x = 12; x < 48; x++) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; }
        entities = entities.filter(e => { if (e.utype === 'dragon' || e.utype === 'bear') { entitiesById.delete(e.id); return false; } return true; });
        const d = createUnit('dragon', 30, 30, GAIA_TEAM); d.homeX = d.homeY = 30; d.faceAng = 0;
        const ws = Array.from({ length: n }, (_, i) => createUnit('wizard', 22, 26 + i * 2, 0));
        submitCommand({ kind: 'command', unitIds: ws.map(w => w.id), targetId: d.id, tileX: 30, tileY: 30 }); return { d, ws }; };
      const run = (n, until) => { let i = 0; for (; i < n && !(until && until()); i++) update(); return i; };
      let { d, ws } = make(1); run(T30(1500), () => ws[0].hp <= 0);
      T.ok('one alone: it wakes and burns him', d.awake && ws[0].hp <= 0 && d.team === GAIA_TEAM);
      ({ d, ws } = make(6)); const t0 = run(T30(600), () => ws.some(w => w.castT > 0)), t1 = run(T30(1500), () => d.team === 0);
      T.ok(`six together tame it (${(t1 / TPS).toFixed(1)} s, ${ws.filter(w => w.hp > 0).length} left alive)`, d.team === 0 && d.rideLeft > 0 && d.tamers.length > 0 && dragonAloft(d));
      T.ok('and their power is spent', ws.filter(w => w.hp > 0 && d.tamers.includes(w.id)).every(w => w.recharge > 0 && !w.order));
      const h0 = simChecksum(), tm = d.tamers; d.tamers = tm.slice(1); T.ok('whom it answers to is hashed', simChecksum() !== h0); d.tamers = tm;
      submitCommand({ kind: 'command', unitIds: [d.id], tileX: 20, tileY: 40 }); run(T30(400)); T.ok('it flies where it is sent', Math.hypot(d.x - 20, d.y - 40) < 1);
      const left = d.tamers.map(id => entitiesById.get(id)).filter(w => w && w.hp > 0); left.slice(1).forEach(w => { w.hp = 0; handleDeath(w); }); run(5); const held = d.team === 0;
      left[0].hp = 0; handleDeath(left[0]); run(2); T.ok('the last of them dead, it is free and flies home', held && d.team === GAIA_TEAM && d.homing && !d.tamers);
      run(T30(900), () => !d.homing); T.ok('home, it rests: not to be tamed again yet', !d.homing && !canTame(d));
      return T;
    })),
    'monastery': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 5, numTeams: 3, controllers: ['human', 'human', 'human'], alliances: [0, 1, 0], ages: [1, 1, 1], entities: [
        { b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 48, y: 48, team: 1 }, { b: 'TC', x: 48, y: 6, team: 2 }] });
      const r = resourceStore(0); r.wood = r.gold = r.stone = 1000;
      for (let y = 14; y < 46; y++) for (let x = 14; x < 46; x++) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; }
      T.ok('Feudal: no Monastery', !!placeBuilding('MONASTERY', 20, 20, 0).fail);
      teamAge[0] = 2;
      const m = placeBuilding('MONASTERY', 20, 20, 0).bldg;
      T.ok('Castle Age: a 3x3 site, 175 wood spent', !!m && m.w === 3 && m.h === 3 && r.wood === 825 && r.stone === 1000 && map[22][22].occupied === m.id && map[23][20].occupied == null);
      const vils = [0, 1, 2].map(i => createUnit('villager', 18, 20 + i, 0));
      submitCommand({ kind: 'command', unitIds: vils.map(v => v.id), buildTargetId: m.id, tileX: 21, tileY: 21 });
      let n = 0; while (!m.complete && n++ < T30(3000)) update();
      T.ok(`three villagers build it (${n} ticks)`, m.complete && m.hp === m.maxHp);
      submitCommand({ kind: 'train-unit', bldgId: m.id, utype: 'wizard' });
      for (let i = 0; i < T30(1600); i++) update();
      const w = entities.find(e => e.utype === 'wizard');
      T.ok('it trains a wizard for 100 gold', !!w && r.gold === 900);
      if (!w) return T;
      const put = (u, x, y) => { u.x = u.fromX = u.tx = x; u.y = u.fromY = u.ty = y; clearUnitPath(u); u.order = null; };
      put(w, 30, 30);
      const s = createUnit('militia', 33, 30, 0); s.hp = 10;
      for (let i = 0; i < T30(300) + 8; i++) update();
      T.ok(`idle, he heals one in reach 25 in 10 s (${s.hp - 10}), standing still`, Math.abs(s.hp - 35) <= 1 && w.x === 30 && w.y === 30);
      for (let i = 0; i < T30(300); i++) update();
      T.ok('and stops at full health', s.hp === s.maxHp && w.healId == null);
      s.hp = 0; handleDeath(s); const far = createUnit('knight', 44, 30, 0); far.hp = 50; put(w, 30, 30);
      for (let i = 0; i < T30(200); i++) update();
      T.ok('out of his sight: left alone', far.hp === 50 && w.x === 30);
      submitCommand({ kind: 'command', unitIds: [w.id], followId: far.id, tileX: 44, tileY: 30 });
      for (let i = 0; i < 5; i++) update();
      T.ok('sent to it: a heal order', !!w.order && w.order.kind === 'heal' && w.order.id === far.id);
      for (let i = 0; i < T30(1800); i++) update();
      T.ok(`he walks to it and heals it whole (${far.hp}/${far.maxHp}), the order done`, far.hp === far.maxHp && w.order === null && dist(w, far) <= 4.6);
      const ally = createUnit('archer', 40, 34, 2), foe = createUnit('sheep', 41, 32, 0), cart = createUnit('tradecart', 41, 33, 0), foe2 = createUnit('villager', 40, 28, 1);
      ally.stance = far.stance = 'passive'; put(w, 40, 31); ally.hp = 5; foe.hp = 2; cart.hp = 20; foe2.hp = 5;
      for (let i = 0; i < T30(500); i++) update();
      T.ok(`an ally yes; a sheep, a cart and an enemy no`, ally.hp === ally.maxHp && foe.hp === 2 && cart.hp === 20 && foe2.hp === 5);
      ally.hp = 5; for (let i = 0; i < 20; i++) update(); const c0 = simChecksum(), h0 = w.healId; w.healId = null;
      T.ok('whom he heals is hashed', h0 === ally.id && simChecksum() !== c0); w.healId = h0;
      const walled = createUnit('militia', 30, 40, 0); walled.hp = 5; for (const [x, y] of DIRS8) createBuilding('SWALL', 30 + x, 40 + y, 0);
      ally.hp = ally.maxHp; put(w, 30, 34);
      let warn = 0; const cw = console.warn; console.warn = () => { warn++; };
      submitCommand({ kind: 'command', unitIds: [w.id], followId: walled.id, tileX: 30, tileY: 40 });
      for (let i = 0; i < T30(1500); i++) update(); console.warn = cw;
      T.ok('one walled in: healed over the wall, nothing stuck', walled.hp === walled.maxHp && !warn);
      return T;
    })),

    // The Trebuchet (AoE2): trained at the Castle; sent at a building it rolls packed to range, sets up, then hurls
    // stones (+250 vs buildings); sent away, it packs before it moves.
    'trebuchet': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 6, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], entities: [
        { b: 'TC', x: 4, y: 4, team: 0 }, { b: 'TC', x: 44, y: 28, team: 1 }, { b: 'CASTLE', x: 8, y: 26, team: 0 }] });
      const castle = entities.find(e => e.btype === 'CASTLE'), tc = entities.find(e => e.btype === 'TC' && e.team === 1);
      castle.complete = true; castle.buildProgress = castle.buildTime;
      const r = resourceStore(0); r.wood = 1000; r.gold = 1000;
      T.ok('the Castle trains it', BLDGS.CASTLE.builds.includes('trebuchet'));
      const tr = createUnit('trebuchet', 14, 30, 0);
      submitCommand({ kind: 'command', unitIds: [tr.id], targetId: tc.id, tileX: tc.x, tileY: tc.y });
      let movedSet = false, shotAt = -1, setAtShot = -1, hp0 = tc.hp;
      for (let i = 0; i < T30(2400) && shotAt < 0; i++) { const x0 = tr.x; update(); if (tr.x !== x0 && tr.setup > 0) movedSet = true;
        if (projectiles.some(q => q.attackerId === tr.id)) { shotAt = i; setAtShot = tr.setup; } }
      T.ok('it rolls packed', !movedSet);
      T.ok(`it shoots from range, set up (${distToTarget(tr, tc).toFixed(1)} tiles, set-up ${setAtShot})`, shotAt >= 0 && distToTarget(tr, tc) <= 16.5 && setAtShot === TREB_SETUP);
      for (let i = 0; i < T30(90); i++) update();
      T.ok(`a stone takes ${hp0 - tc.hp} off the Town Center (200 + 30 − 5)`, hp0 - tc.hp === 225);
      submitCommand({ kind: 'command', unitIds: [tr.id], tileX: 10, tileY: 30 });
      update(); const x1 = tr.x; let packTicks = 0;
      while (tr.setup > 0 && packTicks < T30(600)) { update(); packTicks++; }
      T.ok(`it packs before it moves (${packTicks} ticks, stood still: ${tr.x === x1})`, tr.x === x1 && packTicks >= TREB_SETUP - 2);
      for (let i = 0; i < T30(60); i++) update();
      T.ok('then it rolls', tr.x < x1);
      return T;
    })),

    // Throwing at you from the fog, it shows as a shadow (trebShades) — and only then, only to you, with the fog left closed.
    'trebuchet-shade': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 6, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], fog: true, entities: [{ b: 'TC', x: 28, y: 28, team: 0 }, { b: 'TC', x: 6, y: 6, team: 1 }] });
      myTeam = 0; const tc = entities.find(e => e.btype === 'TC' && e.team === 0), tr = createUnit('trebuchet', 44, 30, 1), run = n => { for (let i = 0; i < n; i++) { update(); updateFog(); trebShades(); } };
      run(T30(30)); T.ok('packed and idle in the fog, nothing shows', !trebShades().length);
      tr.target = tc.id; tr.explicitAttack = 'building'; run(TREB_SETUP + T30(400));
      const s = trebShades(); T.ok('throwing, its shadow shows, throw after throw', s.length === 1 && s[0].e.id === tr.id && s[0].a === 1);
      T.ok('…the fog stays closed', !entityVisibleToTeam(tr, 0));
      myTeam = 1; updateFog(); T.ok('its owner sees no shadow of it', !trebShades().length); myTeam = 0; updateFog();
      const sc = createUnit('scout', 42, 30, 0); run(T30(20)); T.ok('seen for itself, no shadow', !trebShades().length); sc.hp = 0; handleDeath(sc); run(T30(20));
      tr.target = null; tr.explicitAttack = false; submitCommand({ kind: 'command', unitIds: [tr.id], tileX: 52, tileY: 30 }); run(T30(150));
      T.ok('done throwing, it fades', !trebShades().length);
      return T;
    })),

    // A player's sheep brought to the sleeping dragon is eaten and the dragon is theirs for a minute: it flies straight
    // over a wall to what it's sent at, burns it, shrugs off melee but not arrows, and goes home to sleep when time is up.
    // Ridden and left to itself, the dragon takes on the next enemy near it; an order — or a rider steering — comes first.
    // Woken it gets up and roars before it attacks; each breath is drawn before it is let go; and it walks its prey down.
    'dragon-attack': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T, setup = () => { loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], entities: [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 52, y: 52, team: 1 }] });
        for (let y = 24; y <= 36; y++) for (let x = 24; x <= 46; x++) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; }
        const d = createUnit('dragon', 30, 30, GAIA_TEAM); d.homeX = 30; d.homeY = 30; d.awake = false; d.calmSince = 0; d.faceAng = 0; myTeam = 0; return d; };
      { const d = setup(), v = createUnit('villager', 32, 30, 0); v.hp = v.maxHp = 5000; let woke = 0, first = 0, wound = 0, hurt = 0;
        for (let i = 1; i < TPS * 15 && !hurt; i++) { update(); if (d.awake && !woke) woke = i; if (d.wind > 0 && !wound) wound = i; if (d.breathTick !== undefined && !first) first = i; if (v.hp < 5000) hurt = i; }
        T.ok('it rouses before it does anything', woke > 0 && wound - woke >= DRAGON_ROUSE * 0.9, `woke ${woke} wound ${wound}`);
        T.ok('…draws its breath, then burns', first > wound && hurt === first, `wound ${wound} breath ${first} hurt ${hurt}`); }
      { const d = setup(), v = createUnit('villager', 34, 30, 0); v.hp = v.maxHp = 5000; d.awake = true; d.calmSince = tick; d.target = v.id; let stood = 0, gone = 0;
        for (let i = 0; i < TPS * 8; i++) { v.x = v.fromX = Math.min(40, v.x + 0.8 / TPS); v.target = null; v.path = []; const x = d.x, y = d.y; update(); if (d.path.length) { gone++; if (Math.hypot(d.x - x, d.y - y) < 1e-4) stood++; } }
        T.ok('after moving prey it walks, not turning on the spot', gone > TPS && stood < gone * 0.2, `walking ${gone} stood ${stood}`); }
      return T;
    })),
    'dragon-seek': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const fresh = () => { loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], entities: [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 52, y: 52, team: 1 }] });
        const d = createUnit('dragon', 30, 30, 0); d.homeX = 30; d.homeY = 30; d.rideLeft = T30(3600); d.awake = true; d.faceAng = 0; d.flyX = 30; d.flyY = 30; d.atkCooldown = 0; myTeam = 0; return d; };
      let d = fresh(); const pack = [[0, 0], [5, 0], [0, 5], [-5, 0]].map(([a, c]) => createUnit('militia', 42 + a, 30 + c, 1));
      selected = [d]; execUnitCommand({ targetId: pack[0].id, tileX: 42, tileY: 30 });
      for (let i = 0; i < T30(1500) && pack.some(u => u.hp > 0); i++) update();
      T.ok('sent at one of four soldiers 5 tiles apart, it goes on to burn them all', pack.every(u => u.hp <= 0));
      d = fresh(); const far = createUnit('militia', 30, 44, 1), bear = createUnit('bear', 36, 30, GAIA_TEAM);
      selected = [d]; execUnitCommand({ targetId: bear.id, tileX: 36, tileY: 30 });
      for (let i = 0; i < T30(300); i++) update();
      T.ok('an enemy out of its reach is left alone; sent at a bear, it only flies there', far.hp === far.maxHp && d.flyTarget === undefined && bear.hp === bear.maxHp && Math.hypot(d.x - 36, d.y - 30) < 0.5);
      d = fresh(); d.possessed = true; const near = createUnit('militia', 30, 34, 1);
      for (let i = 0; i < T30(300); i++) update();
      T.ok('steered by its rider it picks no target of its own', d.flyTarget === undefined && near.hp === near.maxHp);
      return T;
    })),
    'sea-dragon': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      NUM_TEAMS = 2; window.__pendingMatchSeed = 27; window.waterDisabled = false; window.mapIslands = true; window.dragonDisabled = false; window.fogDisabled = true; window.__noBears = true;
      setMapSize('medium'); restartGame('hard'); gameStarted = true; gamePaused = false;
      const s = entities.find(e => e.utype === 'seadragon'), crewed = (x, y, team) => { const b = createUnit('fishingship', x, y, team), v = createUnit('villager', x, y, team); v.garrisonedIn = b.id; b.garrison = [v.id]; return b; };
      const empty = createUnit('fishingship', s.x - 3, s.y, 0);
      for (let i = 0; i < T30(120); i++) update();
      T.ok('asleep in its lair, and an empty boat beside it does not wake it', !s.awake && s.x === s.homeX && s.y === s.homeY && empty.hp === empty.maxHp);
      // its coil is in the way: a boat sent across it sails round, never through
      { const stamped = () => { let n = 0; for (let i = 0; i < MAP * MAP; i++) if (unitBlock[i] === s.id) n++; return n; }, coil = stamped();
        const thru = createUnit('fishingship', s.x, s.y - 5, 0); let crossed = 0; issueMoveOrder(thru, s.x, s.y + 6);
        for (let i = 0; i < T30(900) && (thru.path.length || i < 5); i++) { update(); if (unitBlock[Math.round(thru.x) + Math.round(thru.y) * MAP] === s.id) crossed++; }
        T.ok('asleep, its coil blocks the sea it lies in (' + coil + ' tiles): a boat sent across sails round it', coil >= 8 && crossed === 0 && thru.y > s.y + 4 && !s.awake);
        thru.hp = 0; update(); }
      const boat = crewed(s.x + 4, s.y + 1, 0); let jet = false, onLand = 0, far = 0;
      const watch = () => { if (s.jet > 0) jet = true; if (s.leap > 0) window.__sLeapt = true; if (!(s.leap > 0) && !isSeaTile(map[Math.round(s.y)][Math.round(s.x)])) onLand++; far = Math.max(far, Math.hypot(s.x - s.homeX, s.y - s.homeY)); };
      for (let i = 0; i < T30(600) && boat.hp > 0; i++) { update(); watch(); }
      T.ok('a crewed boat within its reach wakes it: it leaps on it, and its fall and its water jet sink the boat (leapt ' + !!window.__sLeapt + ', jet ' + jet + ')', (jet || window.__sLeapt) && boat.hp <= 0);
      // a runner: it gives chase through the sea, and no further than its leash
      const run = crewed(s.x + 7, s.y, 1); let hurt = false, seen = 0;
      for (let i = 0; i < T30(1500); i++) { if (s.target === run.id && !seen) seen = i + 1; if (run.hp > 0 && seen && i < seen + T30(400)) { run.x = Math.min(MAP - 8, run.x + 0.12); run.fromX = run.x; } update(); watch(); if (run.hp < run.maxHp) hurt = true; }
      T.ok('it chases through the sea only, never past its leash (' + far.toFixed(1) + ' tiles out)', onLand === 0 && far > 1 && far <= SEADRAGON_LEASH + 1);
      for (let i = 0; i < T30(3000) && s.awake; i++) { if (run.hp > 0) { run.hp = 0; } update(); watch(); }
      T.ok('left alone it swims home and sleeps', !s.awake && s.x === s.homeX && s.y === s.homeY && onLand === 0);
      // its leap: prey out of its jet's reach, it throws itself clear of the sea and comes down on it
      const leapAt = (boat) => { s.jet = 0; s.leap = 0; s.x = Math.round(s.x); s.y = Math.round(s.y); s.awake = true; s.calmSince = tick; s.target = boat.id; s.faceAng = 0; s.leapAt = 0; s.atkCooldown = 0; let leapt = false, over = 0; const bx = boat.x, by = boat.y;
        for (let i = 0; i < T30(200) && !(leapt && !s.leap); i++) { update(); if (s.leap > 0) { leapt = true; if (!isSeaTile(map[Math.round(s.y)][Math.round(s.x)])) over++; } }
        return { leapt, over, on: Math.hypot(s.x - bx, s.y - by), thrown: Math.hypot(boat.x - bx, boat.y - by) }; };
      const far8 = crewed(s.x + 8, s.y, 0), man = entitiesById.get(far8.garrison[0]); man.hp = man.maxHp = 400; const L1 = leapAt(far8);
      T.ok('prey beyond its jet: it leaps, comes down on it in the sea, and its fall is a blow on those aboard', L1.leapt && L1.on < 0.01 && isSeaTile(map[Math.round(s.y)][Math.round(s.x)]) && (man.hp < man.maxHp || far8.hp <= 0) && s.leapAt > tick);
      T.ok('the boat it comes down on is thrown clear (' + L1.thrown.toFixed(1) + ' tiles), still on the sea', far8.hp > 0 && L1.thrown >= 1 && L1.thrown <= 2.9 && isSeaTile(map[far8.y][far8.x]));
      // awake, the sea its body lies in is blocked behind its head
      { for (let i = 0; i < T30(200); i++) update(); rebuildBlockGrid(); const b = s.body || [], tail = b.length >= 4 ? unitBlock[b[b.length - 2] + b[b.length - 1] * MAP] : 0;
        T.ok('awake, the tiles its body trails through are blocked (' + b.length / 2 + ' of them)', s.awake && b.length >= 2 && b.length <= SEADRAGON_BODY * 2 && unitBlock[b[0] + b[1] * MAP] === s.id && (b.length < 4 || tail === s.id)); }
      far8.hp = 0; for (let i = 0; i < 3; i++) update();
      // (a spit of land between them: over it)
      { s.x = s.homeX; s.y = s.homeY; s.body = null; const x0 = Math.round(s.x) + 3, y0 = Math.round(s.y), was = []; for (let y = y0 - 5; y <= y0 + 5; y++) for (let x = x0; x <= x0 + 1; x++) { was.push([x, y, map[y][x]]); map[y][x] = Object.assign({}, map[y][x], { t: TERRAIN.GRASS }); }
        const past = crewed(x0 + 5, y0, 0), L2 = leapAt(past);
        T.ok('a spit of land between it and its prey: it leaps over (' + L2.over + ' ticks above land) into the sea beyond', L2.leapt && L2.over > 0 && L2.on < 0.01 && isSeaTile(map[Math.round(s.y)][Math.round(s.x)]));
        for (const [x, y, t] of was) map[y][x] = t; past.hp = 0; for (let i = 0; i < 3; i++) update(); }
      // it cannot be killed: beaten down it sleeps it off
      const arch = createUnit('archer', 5, 5, 0); s.hp = 3; for (let i = 0; i < 5 && !s.spent; i++) damageEntity(arch, s);
      T.ok('beaten down it is only knocked out, at 1 hp', s.spent === true && s.hp >= 1 && entities.includes(s));
      window.mapIslands = false; window.fogDisabled = false; window.__noBears = false;
      // ---- its ride: a sheep brought by boat ----
      { entities.filter(e => e.type === 'unit' && e !== s).forEach(e => { e.hp = 0; }); for (let i = 0; i < 5; i++) update();
        s.x = s.homeX; s.y = s.homeY; s.awake = false; s.spent = false; s.hp = s.maxHp; s.target = null; s.jet = 0; s.leap = 0; s.spd = 0; s.leashCooling = false; s.body = null; s.tameReadyAt = 0; s.atkCooldown = 0; s.leapAt = 0;
        const run = (n, until) => { let i = 0; for (; i < n && !until(); i++) update(); return i; };
        const b = createUnit('fishingship', s.x - 9, s.y, 0), sh = createUnit('sheep', s.x - 9, s.y, 0); enterGarrison(sh, b);
        const plain = createUnit('fishingship', s.x - 9, s.y + 2, 0);
        selected = [plain]; execUnitCommand({ tileX: Math.round(s.x), tileY: Math.round(s.y), targetId: s.id });
        T.ok('a boat with no sheep aboard offers nothing', plain.offerTo === undefined); plain.hp = 0; update();
        selected = [b]; execUnitCommand({ tileX: Math.round(s.x), tileY: Math.round(s.y), targetId: s.id });
        T.ok('a boat with a sheep aboard, sent at it, brings its offering', b.offerTo === s.id);
        run(T30(900), () => s.rideLeft !== undefined);
        T.ok('it takes the sheep and the boat, and is that player\'s', s.team === 0 && s.rideLeft > 0 && !entitiesById.get(sh.id) && b.hp <= 0 && s.awake);
        T.ok('ridden in open sea it swims: not aloft', !dragonAloft(s));
        const own = createUnit('fishingship', s.x - 4, s.y + 2, 0); run(T30(300), () => false);
        T.ok('…and its rider\'s boat beside it comes to no harm', own.hp === own.maxHp && s.target == null);
        const foe = crewed(s.x + 7, s.y, 1); selected = [s]; execUnitCommand({ tileX: foe.x, tileY: foe.y, targetId: foe.id });
        T.ok('sent at an enemy boat, that is its target; at its own side\'s, it only swims there', s.flyTarget === foe.id && seadragonPrey(s, foe) && !seadragonPrey(s, own));
        run(T30(1500), () => foe.hp <= 0);
        T.ok('…and it sinks it', foe.hp <= 0);
        const tx = Math.round(s.homeX + 6), ty = Math.round(s.homeY - 6); selected = [s]; execUnitCommand({ tileX: tx, tileY: ty });
        run(T30(600), () => Math.hypot(s.x - tx, s.y - ty) < 0.6);
        T.ok('sent to a spot in the sea, it swims there', Math.hypot(s.x - tx, s.y - ty) < 0.6 && s.flyTarget === undefined);
        run(DRAGON_RIDE + T30(300), () => s.rideLeft === undefined);
        T.ok('its time up, it is gaia\'s again and bound home', s.team === GAIA_TEAM && s.rideLeft === undefined && s.homing === true);
        run(T30(1500), () => !s.homing);
        T.ok('…to sleep on its lair, and takes no offering for a while', !s.homing && !s.awake && s.x === s.homeX && s.y === s.homeY && s.tameReadyAt > tick); }
      return T;
    })),
    'seadragon-beaten-ridden': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], entities: [{ b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 48, y: 48, team: 1 }] });
      const make = (x, hx) => { const d = createUnit('seadragon', x, 30, GAIA_TEAM); d.homeX = hx; d.homeY = 30; d.awake = false; d.calmSince = 0; d.faceAng = 0; myTeam = 0; return d; };
      const d = make(30, 20); d.team = 0; d.awake = true; d.rideLeft = 5000; d.flyX = 30; d.flyY = 30; for (let i = 0; i < 5; i++) update();
      const a = createUnit('archer', 40, 30, 1); a.stance = 'none'; d.hp = 1; damageEntity(a, d);
      T.ok('beaten while ridden over land: its ride is over, and it is bound home awake', dragonAloft(d) && d.spent && d.homing && d.awake && d.team === GAIA_TEAM);
      damageEntity(a, d); for (let i = 0; i < T30(1200) && d.homing; i++) update();
      T.ok('…and sleeps it off on its lair, not in the air on the way', !d.homing && !d.awake && d.x === 20 && d.y === 30 && !dragonAloft(d));
      return T;
    })),
    'dragon-ride': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], entities: [
        { b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 48, y: 48, team: 1 }, { b: 'HOUSE', x: 40, y: 30, team: 1 },
        ...[27, 28, 29, 30, 31, 32, 33].map(y => ({ b: 'WALL', x: 36, y, team: 1 }))] });
      const d = createUnit('dragon', 30, 30, GAIA_TEAM); d.homeX = 30; d.homeY = 30; d.awake = false; d.calmSince = 0;
      for (let i = 0; i < T30(60); i++) update();
      T.ok('asleep and gaia with nobody near', !d.awake && d.team === GAIA_TEAM && !dragonAloft(d));
      const sheep = createUnit('sheep', 32, 31, 0);
      for (let i = 0; i < T30(60); i++) update();
      T.ok('a sheep merely standing by is left alone', d.rideLeft === undefined && !!entitiesById.get(sheep.id) && !d.awake);
      myTeam = 0; selected = [sheep]; execUnitCommand({ targetId: d.id, tileX: 30, tileY: 30 });
      for (let i = 0; i < T30(60) && d.rideLeft === undefined; i++) update();
      const eating = d.eatLeft !== undefined && !!sheep.offered && !!entitiesById.get(sheep.id), ride0 = d.rideLeft;
      execUnitCommand({ tileX: 5, tileY: 5 }); selected = [sheep]; myTeam = 0; execUnitCommand({ tileX: 5, tileY: 5 });   // (the sheep can't be called away)
      for (let i = 0; i < T30(400) && d.eatLeft !== undefined; i++) update();
      T.ok('it eats first: the sheep is held, pounced on and bitten away, and the ride\'s clock waits', eating && !entitiesById.get(sheep.id) && d.rideLeft === ride0 && dist(d, sheep) < 2.3 && d.x > 30);
      T.ok('the sheep is eaten and the dragon is the player\'s, aloft', d.team === 0 && dragonAloft(d) && !entitiesById.get(sheep.id) && dragonRideSeconds(d) > 110 / GAME_SPEED);
      const house = entities.find(e => e.btype === 'HOUSE'), hp0 = house.hp;
      myTeam = 0; selected = [d]; execUnitCommand({ targetId: house.id, tileX: house.x, tileY: house.y });
      for (let i = 0; i < T30(600) && house.hp === hp0; i++) update();
      T.ok('ordered at a house past a wall, it flies over and burns it', house.hp < hp0 && d.x > 36 && d.path.length === 0);
      const bear = createUnit('bear', Math.round(d.x) + 2, Math.round(d.y) + 2, GAIA_TEAM);
      for (let i = 0; i < T30(120); i++) update();
      T.ok('a bear beside it leaves it alone, even burnt', bear.hp <= 0 || bear.target !== d.id);
      // (its fire burns everyone along the jet, not what is under or beside it)
      d.flyTarget = undefined; d.flyX = d.x; d.flyY = d.y; d.faceAng = 0; d.atkCooldown = 999;
      const row = [2.4, 3.4, 4.4].map(r => createUnit('militia', d.x + r, d.y, 1)), under = createUnit('militia', d.x, d.y, 1), beside = createUnit('militia', d.x + 3, d.y + 3, 1);
      const hp = [...row, under, beside].map(u => u.hp); dragonBreath(d);
      T.ok('a blast burns all three in the line of the flame, not the one under it or the one off to the side', row.every((u, i) => u.hp < hp[i]) && under.hp === hp[3] && beside.hp === hp[4]);
      [...row, under, beside].forEach(u => { u.hp = 0; handleDeath(u); });
      // (character mode: steered and fired by its rider)
      d.possessed = true; execCommand({ kind: 'steer', unitId: d.id, x: d.x + 3, y: d.y }, 0);
      const fx0 = d.flyX; d.atkCooldown = 0; d.breathTick = undefined; execCommand({ kind: 'dragon-fire', unitId: d.id, ang: 1 }, 0);
      T.ok('possessed, it is steered through the air and breathes on command', fx0 > d.x + 2 && d.breathTick === tick && Math.abs(d.faceAng - 1) < 0.02 && d.atkCooldown > 0);
      d.possessed = false; execCommand({ kind: 'dragon-fire', unitId: d.id, ang: 2 }, 0);
      const grunt = createUnit('militia', d.x + 1, d.y + 1, 1); grunt.target = d.id; update();
      T.ok('a swordsman set on it lets go: it is out of a blade\'s reach', grunt.target !== d.id); grunt.hp = 0; handleDeath(grunt);
      const sword = createUnit('militia', d.x, d.y + 1, 1), bow = createUnit('archer', d.x, d.y - 1, 1), h1 = d.hp;
      damageEntity(sword, d); const h2 = d.hp; damageEntity(bow, d);
      let towerHurt = false; const tower = createBuilding('TC', 44, 22, 1), vic = createUnit('villager', 42, 36, 1);
      execUnitCommand({ targetId: vic.id, tileX: vic.x, tileY: vic.y });
      for (let i = 0; i < T30(90); i++) { if (i % 10 === 0) { const hb = d.hp; damageEntity(tower, d); towerHurt = towerHurt || d.hp !== hb; } update(); }
      T.ok('aloft, a sword can\'t reach it; an arrow can', h2 === h1 && d.hp < h2);
      T.ok('sent at a villager, it stays on it though a Town Center\'s arrows hurt it', (vic.hp <= 0 || d.flyTarget === vic.id) && towerHurt);
      const t0 = tick; for (let i = 0; i < T30(5000) && !d.homing; i++) update();
      T.ok('its two game-minutes up, it is gaia\'s again and flies home', d.homing && d.team === GAIA_TEAM && tick - t0 > T30(3000) && tick - t0 < T30(3600));
      execUnitCommand({ tileX: 20, tileY: 40 });
      for (let i = 0; i < T30(1200) && d.homing; i++) update();
      T.ok('home, landed, asleep, and resting before the next offering', !dragonAloft(d) && d.x === 30 && d.y === 30 && !d.awake && d.tameReadyAt > tick);
      const again = createUnit('sheep', 32, 31, 0);
      myTeam = 0; selected = [again]; execUnitCommand({ targetId: d.id, tileX: 30, tileY: 30 });
      for (let i = 0; i < T30(60); i++) update();
      T.ok('a second sheep straight away is refused', d.rideLeft === undefined && !!entitiesById.get(again.id));
      return T;
    })),

    // Gold comes only from the distance between the two Markets: side-by-side Markets pay nothing however fast the
    // cart flips between them, and a load picked up for a far Market isn't cashed in full at a nearer one.
    'trade-gold-distance': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const stage = (mine, theirs) => {
        loadScenario({ map: 'small', seed: 4, numTeams: 2, controllers: ['human', 'human'], ages: [2, 2], entities: [
          { b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 },
          ...mine.map(([x, y]) => ({ b: 'MARKET', x, y, team: 0 })), { b: 'MARKET', x: theirs[0], y: theirs[1], team: 1 }] });
        const ms = entities.filter(e => e.btype === 'MARKET');
        return { mine: ms.filter(m => m.team === 0), dest: ms.find(m => m.team === 1) };
      };
      let w = stage([[20, 20]], [24, 20]);
      let cart = createUnit('tradecart', 23, 24, 0);
      cart.tradeHomeId = w.mine[0].id; cart.tradeDestId = w.dest.id; cart.tradePhase = 'toDest';
      let gold0 = resourceStore(0).gold;
      for (let i = 0; i < T30(1200); i++) update();
      T.ok('side-by-side Markets pay nothing', resourceStore(0).gold === gold0 && tradeGold(w.mine[0], w.dest) === 0);
      w = stage([[20, 10]], [20, 44]);
      const far = tradeGold(w.mine[0], w.dest);
      cart = createUnit('tradecart', 21, 40, 0);
      cart.tradeHomeId = w.mine[0].id; cart.tradeDestId = w.dest.id; cart.tradePhase = 'toDest';
      gold0 = resourceStore(0).gold;
      for (let i = 0; i < T30(3000) && resourceStore(0).gold === gold0; i++) update();
      T.ok('a far route pays its distance (' + far + ')', far > 20 && resourceStore(0).gold - gold0 === far);
      w = stage([[20, 10], [20, 36]], [20, 44]);
      const [farM, nearM] = w.mine.sort((a, b) => a.y - b.y);
      cart = createUnit('tradecart', 21, 41, 0);
      cart.tradeHomeId = nearM.id; cart.tradeDestId = w.dest.id; cart.tradePhase = 'toHome'; cart.carrying = tradeGold(farM, w.dest); cart.carryType = 'gold';
      gold0 = resourceStore(0).gold;
      for (let i = 0; i < T30(1500) && cart.tradePhase === 'toHome'; i++) update();
      T.ok('a far load cashed at a near Market pays the near route only', cart.tradePhase === 'toDest' && resourceStore(0).gold - gold0 === tradeGold(nearM, w.dest));
      return T;
    })),

    // ------------------------------------------------ AI siege of a stone-walled town
    // An AI army with rams at a stone ring: the rams go with it (never left home by the attack's cut), batter the wall
    // while the infantry escorts them, and the army goes through to the TC — it used to stand outside "busy" with
    // villagers it could never reach.
    'ai-stone-siege': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const ents = [{ b: 'TC', x: 10, y: 10, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 }, { b: 'BARRACKS', x: 44, y: 50, team: 1 }];
      for (let i = 4; i <= 21; i++) { ents.push({ b: 'SWALL', x: i, y: 4, team: 0 }, { b: 'SWALL', x: 4, y: i, team: 0 }, { b: 'SWALL', x: 21, y: i, team: 0 });
        if (i < 11 || i > 13) ents.push({ b: 'SWALL', x: i, y: 21, team: 0 }); }
      ents.push({ b: 'SGATE', x: 11, y: 21, w: 3, h: 1, team: 0 });
      for (let i = 0; i < 5; i++) ents.push({ u: 'villager', x: 12 + i, y: 16, team: 0 });
      for (let i = 0; i < 14; i++) ents.push({ u: i % 3 ? 'militia' : 'spearman', x: 40 + (i % 5), y: 44 + ((i / 5) | 0), team: 1 });
      for (let i = 0; i < 2; i++) ents.push({ u: 'ram', x: 45 + i, y: 44, team: 1 });
      for (let i = 0; i < 20; i++) ents.push({ u: 'villager', x: 52 + (i % 5), y: 46 + ((i / 5) | 0), team: 1 });
      const fog = window.fogDisabled; window.fogDisabled = true;   // (the AI knows where the town is)
      loadScenario({ map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [2, 2], entities: ents });
      gameStarted = true; gamePaused = true;
      AI_STATES[1].tick = aiProfileFor(1).attackTick + 1;
      const tc = entities.find(e => e.btype === 'TC' && e.team === 0), walls = entities.filter(e => e.team === 0 && /WALL|GATE/.test(e.btype || ''));
      let ramsOut = false, wallHit = false;
      for (let i = 0; i < T30(9000) && tc.hp >= tc.maxHp && !gameOver; i++) {
        update();
        const sq = AI_STATES[1].squad;
        if (sq && entities.some(e => e.utype === 'ram' && e.team === 1 && sq.ids.includes(e.id))) ramsOut = true;
        if (walls.some(w => w.hp < w.maxHp || w.hp <= 0)) wallHit = true;
      }
      window.fogDisabled = fog;
      T.ok('the rams go out with the attack', ramsOut);
      T.ok('the stone wall is battered', wallHit);
      T.ok('the army gets through to the TC', tc.hp < tc.maxHp || gameOver);
      return T;
    })),

    // -------------------------------------------- explicit farm reseed (wood)
    // Sending a villager to an exhausted farm pays wood directly (like fixing
    // a building), bypassing the Mill prepaid queue. The AUTOMATIC paths must
    // NOT spend a human's wood without prepaid credit.
    'farm-explicit-reseed': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const setup = () => {
        loadScenario({
          map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'],
          ages: [1, 1],
          entities: [
            { b: 'TC', x: 8, y: 8, team: 0 },
            { b: 'FARM', x: 11, y: 9, team: 0 },
            { u: 'villager', x: 13, y: 9, team: 0 },
            { b: 'TC', x: 44, y: 44, team: 1 },
          ],
        });
        const farm = entities.find(e => e.btype === 'FARM');
        const v = entities.find(e => e.team === 0 && e.utype === 'villager');
        // Reproduce a real exhaustion (see updateBuilding): food depleted,
        // marked incomplete, tile drained — hp stays at maxHp.
        farm.exhausted = true; farm.complete = false; farm.buildProgress = 0; passabilityChangedAt(farm.x, farm.y, farm.w, farm.h);
        map[farm.y][farm.x].res = 0;
        resources[0].wood = 100; resources[0].prepaidFarms = 0;
        return { farm, v };
      };

      // (1) Explicit send → reseeds by spending 60 wood, then works the plot.
      let { farm, v } = setup();
      v.task = 'build'; v.buildTarget = farm.id; v.explicitReseed = true;
      pathToBuilding(v, farm);
      let done = false;
      for (let i = 0; i < T30(1200) && !done; i++) { update(); done = !farm.exhausted; }
      T.ok('explicit send reseeds the exhausted farm', !farm.exhausted);
      T.ok('explicit reseed spent exactly 60 wood', resources[0].wood === 40);
      T.ok('flag cleared after reseed', !v.explicitReseed);
      T.ok('farmer works the reseeded plot', v.task === 'farm');

      // (2) Automatic continuity (no flag, no prepaid) → NO silent wood spend.
      ({ farm, v } = setup());
      v.task = 'build'; v.buildTarget = farm.id; // no explicitReseed
      pathToBuilding(v, farm);
      for (let i = 0; i < T30(600); i++) update();
      T.ok('auto path does NOT spend a human\'s wood without prepaid', resources[0].wood === 100);
      T.ok('farm stays exhausted until reseeded deliberately', farm.exhausted);
      return T;
    })),

    // ------------------------------------------------------ farmers per farm
    // A farm takes FARM_MAX_FARMERS; a third villager sent to a full farm farms the next free plot. Real command shape.
    'farm-max-farmers': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 8, y: 8, team: 0 },
          { b: 'FARM', x: 13, y: 9, team: 0 },
          { b: 'FARM', x: 13, y: 12, team: 0 },
          { u: 'villager', x: 16, y: 9, team: 0 },
          { u: 'villager', x: 16, y: 10, team: 0 },
          { u: 'villager', x: 16, y: 11, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
        ],
      });
      const farms = entities.filter(e => e.btype === 'FARM');
      const vils = entities.filter(e => e.team === 0 && e.utype === 'villager');
      selected = vils;
      execUnitCommand({ tileX: farms[0].x, tileY: farms[0].y });
      for (let i = 0; i < T30(900); i++) update();
      const on = f => vils.filter(v => (v.task === 'farm' || v.prevTask === 'farm') && farmAtTile(v.gatherX, v.gatherY, 0, false) === f).length;
      T.ok('no farm over ' + FARM_MAX_FARMERS + ' farmers (' + on(farms[0]) + '+' + on(farms[1]) + ')', on(farms[0]) <= FARM_MAX_FARMERS && on(farms[1]) <= FARM_MAX_FARMERS);
      T.ok('all three villagers farm', on(farms[0]) + on(farms[1]) === 3);
      T.ok('farmers bring food home', resources[0].food > 0 || vils.some(v => v.carrying > 0));

      // One farm, three villagers: two farm it, the third walks there idle, stays selected, and the player is told.
      loadScenario({
        map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 8, y: 8, team: 0 },
          { b: 'FARM', x: 13, y: 9, team: 0 },
          { u: 'villager', x: 16, y: 9, team: 0 },
          { u: 'villager', x: 16, y: 10, team: 0 },
          { u: 'villager', x: 16, y: 11, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
        ],
      });
      const farm1 = entities.find(e => e.btype === 'FARM');
      const vils1 = entities.filter(e => e.team === 0 && e.utype === 'villager');
      const msgs = [], showMsg0 = window.showMsg;
      window.showMsg = m => msgs.push(m);
      selected = vils1;
      // the tap's shape: a healthy farm resolves as a dispatch buildTarget (input.js doCommand)
      execUnitCommand({ tileX: farm1.x, tileY: farm1.y, buildTargetId: farm1.id });
      window.showMsg = showMsg0;
      const tasked = vils1.filter(v => v.task === 'farm').length;
      T.ok('one farm: exactly ' + FARM_MAX_FARMERS + ' tasked (' + tasked + ')', tasked === FARM_MAX_FARMERS);
      T.ok('the extra villager walks there untasked', vils1.some(v => !v.task && v.path.length > 0));
      T.ok('player told the farm is full (' + msgs.join(' / ') + ')', msgs.some(m => /farmers per farm/.test(m)));
      T.ok('selection kept', selected.length === 3);
      for (let i = 0; i < T30(900); i++) update();
      T.ok('never more than ' + FARM_MAX_FARMERS + ' on the farm', vils1.filter(v => v.task === 'farm' || v.prevTask === 'farm').length <= FARM_MAX_FARMERS);
      return T;
    })),

    // ------------------------------------------------- builders take the near side, spread out
    // A camp's builder goes back to the nearest wood, the felled tree he left for it too; a builder holds no tree from others
    'camp-builder-felled-tree': () => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1], entities: [ { b: 'TC', x: 6, y: 6, team: 0 }, { b: 'TC', x: 44, y: 44, team: 1 }, { u: 'villager', x: 27, y: 24, team: 0 } ] });
      gameStarted = true; gamePaused = false; myTeam = 0; window.fogDisabled = true;
      for (let y = 16; y < 38; y++) for (let x = 16; x < 38; x++) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; }
      for (const [x, y, r] of [[27, 25, 50], [31, 25, 100]]) { map[y][x].t = TERRAIN.FOREST; map[y][x].res = r; } passabilityChangedAt(16, 16, 22, 22);
      const v = entities.find(e => e.utype === 'villager'); selected = [v]; execUnitCommand({ tileX: 27, tileY: 25 });
      T.ok('he splits the felled tree', v.task === 'chop' && v.gatherX === 27);
      Object.assign(resourceStore(0), { wood: 900 }); selected = [v]; execBuildPlacement({ btype: 'LCAMP', tileX: 28, tileY: 23 });
      const camp = entities.find(e => e.btype === 'LCAMP'); T.ok('sent to build, his tree is free', !!camp && v.task === 'build' && !claimedGatherSet(0).has(27 + 25 * MAP));
      for (let i = 0; i < 6000 && !camp.complete; i++) update();
      T.ok('the camp done, he is back on it, not off to the standing one', camp.complete && v.task === 'chop' && v.gatherX === 27 && v.gatherY === 25);
      return T;
    })),

    'build-crew-near-edge': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 6, y: 6, team: 0 },
          { u: 'villager', x: 27, y: 21, team: 0 },
          { u: 'villager', x: 27, y: 21, team: 0 },
          { u: 'villager', x: 27, y: 22, team: 0 },
          { u: 'villager', x: 27, y: 22, team: 0 },
          { u: 'villager', x: 19, y: 10, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
        ],
      });
      const rax = createBuilding('BARRACKS', 20, 20, 0);   // foundation: x 20..22
      const farm = createBuilding('FARM', 13, 9, 0);       // foundation: x 13..14
      for (const b of [rax, farm]) { b.complete = false; b.buildProgress = 0; b.hp = 1; passabilityChangedAt(b.x, b.y, b.w, b.h); } // unbuilt sites
      const vils = entities.filter(e => e.team === 0 && e.utype === 'villager');
      const crew = vils.filter(v => v.x === 27), farmer = vils.find(v => v.x === 19);
      selected = crew;
      execUnitCommand({ tileX: 21, tileY: 21, buildTargetId: rax.id });
      selected = [farmer];
      execUnitCommand({ tileX: 13, tileY: 9, buildTargetId: farm.id });
      const dest = u => u.path.length ? u.path[u.path.length - 1] : { x: Math.round(u.x), y: Math.round(u.y) };
      const ends = crew.map(dest);
      T.ok('each builder heads for its own tile (' + ends.map(t => t.x + ',' + t.y).join(' ') + ')', new Set(ends.map(t => t.x + ',' + t.y)).size === crew.length);
      T.ok('all on the near (east) side', ends.every(t => t.x === 23));
      const fd = dest(farmer);
      T.ok('farm builder takes the near plot column (' + fd.x + ',' + fd.y + ')', fd.x === 14);
      for (let i = 0; i < T30(600); i++) update();
      T.ok('the crew is building', crew.every(v => v.task === 'build' && atBuildSite(v, rax)));
      return T;
    })),

    // ------------------------------------------------- a destroyed building's garrison survives (AoE2)
    'garrison-survives-destruction': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 6, y: 6, team: 0 },
          { b: 'HOUSE', x: 20, y: 20, team: 0 },
          { u: 'villager', x: 19, y: 20, team: 0 },
          { u: 'villager', x: 19, y: 21, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
        ],
      });
      const tower = createBuilding('TOWER', 24, 24, 0);
      const vils = entities.filter(e => e.team === 0 && e.utype === 'villager');
      for (const v of vils) { v.garrisonedIn = tower.id; tower.garrison.push(v.id); }
      tower.hp = 0; handleDeath(tower, 1);
      T.ok('the tower is gone', !entitiesById.has(tower.id));
      T.ok('its villagers are alive and outside', vils.every(v => v.hp > 0 && entitiesById.has(v.id) && !v.garrisonedIn));
      T.ok('ejected onto tile centres', vils.every(v => Number.isInteger(v.x) && Number.isInteger(v.y)));
      return T;
    })),

    // ------------------------------------------------- character mode: let go = stop on the spot
    'possess-halt': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [1, 1],
        entities: [ { b: 'TC', x: 6, y: 6, team: 0 }, { u: 'villager', x: 20, y: 20, team: 0 }, { u: 'villager', x: 20, y: 24, team: 0 }, { b: 'TC', x: 44, y: 44, team: 1 } ],
      });
      const [v, w] = entities.filter(e => e.team === 0 && e.utype === 'villager');
      execCommand({ kind: 'possess', unitId: v.id, on: true }, 0);
      for (const u of [v, w]) { selected = [u]; execUnitCommand({ tileX: u.x + 6, tileY: u.y + 3 }); }
      for (let i = 0; i < T30(25); i++) update();
      execCommand({ kind: 'halt', unitId: v.id }, 0);
      execCommand({ kind: 'halt', unitId: w.id }, 0);           // not possessed: no effect
      const at = [v.x, v.y];
      T.ok('the possessed unit stops (path cleared)', v.path.length === 0);
      update(); update();
      T.ok('…on the spot, not snapped to a tile centre (' + v.x.toFixed(2) + ',' + v.y.toFixed(2) + ')', Math.hypot(v.x - at[0], v.y - at[1]) < 0.05);
      T.ok('a unit not possessed ignores halt', w.path.length > 0);
      // steer: a straight off-grid line, exactly along the heading (no tile zigzag)
      const s0 = [v.x, v.y], hx = Math.cos(0.4), hy = Math.sin(0.4);
      execCommand({ kind: 'steer', unitId: v.id, x: +(v.x + hx * 2.5).toFixed(3), y: +(v.y + hy * 2.5).toFixed(3) }, 0);
      T.ok('steer walks one straight off-grid leg', v.path.length === 1 && !Number.isInteger(v.path[0].x));
      let off = 0;
      for (let i = 0; i < T30(30); i++) { update(); const ox = v.x - s0[0], oy = v.y - s0[1]; off = Math.max(off, Math.abs(-ox * hy + oy * hx)); }
      T.ok('…never off the heading line (max ' + off.toFixed(3) + ')', off < 0.01);
      // a line through a wall falls back to the tile path
      for (let y = 10; y <= 30; y++) { const t = map[y][Math.round(v.x) + 2]; t.t = TERRAIN.WATER; markMapDirty(Math.round(v.x) + 2, y); }
      execCommand({ kind: 'steer', unitId: v.id, x: v.x + 3.4, y: v.y }, 0);
      T.ok('a blocked line walks the tiles instead', v.path.length === 0 || Number.isInteger(v.path[0].x));
      // it makes way for nobody: a friend walking straight over its spot
      clearUnitPath(v); v.x = 20; v.y = 30; w.x = 16; w.y = 30; selected = [w]; execUnitCommand({ tileX: 25, tileY: 30 });
      for (let i = 0; i < T30(300); i++) update();
      T.ok('it holds its spot as a friend walks through', v.x === 20 && v.y === 30 && w.x > 21);
      return T;
    })),

    // ------------------------------------------------- the line-on-the-grid primitive (any-angle walking)
    'walk-line-tiles': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      let r = 12345; const rnd = () => (r = (r * 1103515245 + 12345) % 2147483648) / 2147483648;
      let bad = 0, ex = null;
      for (let n = 0; n < 300; n++) {
        const ax = rnd() * 20, ay = rnd() * 20, bx = rnd() * 20, by = rnd() * 20;
        const got = [[Math.round(ax), Math.round(ay)]];
        walkLineTiles(ax, ay, bx, by, (tx, ty) => { got.push([tx, ty]); });
        // brute force: every tile a very fine sampling of the line touches, in order
        const want = [[Math.round(ax), Math.round(ay)]];
        for (let i = 1; i <= 20000; i++) { const t = i / 20000, k = [Math.round(ax + (bx - ax) * t), Math.round(ay + (by - ay) * t)];
          const l = want[want.length - 1]; if (k[0] !== l[0] || k[1] !== l[1]) want.push(k); }
        // exact: every reported tile really meets the segment (clip it to the tile's square), and nothing the sampling
        // sees is missed or out of order (sampling itself can jump a corner the line just clips, so it isn't the oracle)
        const meets = ([tx, ty]) => { let t0 = 0, t1 = 1; const d = [bx - ax, by - ay], o = [ax, ay], lo = [tx - 0.5, ty - 0.5], hi = [tx + 0.5, ty + 0.5];
          for (let k = 0; k < 2; k++) { if (d[k] === 0) { if (o[k] < lo[k] || o[k] > hi[k]) return false; continue; }
            let u = (lo[k] - o[k]) / d[k], v = (hi[k] - o[k]) / d[k]; if (u > v) [u, v] = [v, u]; t0 = Math.max(t0, u); t1 = Math.min(t1, v); }
          return t0 <= t1 + 1e-9; };
        let k = 0; for (const w of want) { while (k < got.length && (got[k][0] !== w[0] || got[k][1] !== w[1])) k++; if (k === got.length) break; }
        if (!got.every(meets) || k === got.length) { bad++; ex = ex || { ax, ay, bx, by, got, want }; }
      }
      T.ok('the DDA visits exactly the tiles the line crosses, in order (' + bad + '/300 wrong' + (ex ? ': ' + JSON.stringify(ex).slice(0, 200) : '') + ')', bad === 0);
      const diag = []; walkLineTiles(0, 0, 2, 2, (tx, ty, px, py) => { diag.push([tx, ty, px, py]); });
      T.ok('a line exactly through corners steps diagonally', JSON.stringify(diag) === '[[1,1,0,0],[2,2,1,1]]');
      return T;
    })),

    // ------------------------------------------------- straight legs keep the body clear of walls and corners
    'walk-clearance': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [0, 0],
        entities: [ { b: 'TC', x: 4, y: 4, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 }, { b: 'HOUSE', x: 30, y: 30, team: 0 } ] });
      for (let y = 20; y < 42; y++) for (let x = 20; x < 42; x++) { const t = map[y][x]; if (!t.occupied) { t.t = TERRAIN.GRASS; t.res = 0; } }
      const house = entities.find(e => e.btype === 'HOUSE');
      let worst = 9, legs = 0;
      const pairs = [];   // every start round the house to every goal on the far sides: some straight lines must graze a corner
      for (let k = 26; k <= 35; k++) { pairs.push([k, 27, 61 - k, 34], [27, k, 34, 61 - k], [k, 27, 34, k], [27, k, k, 34]); }
      for (const [sx, sy, gx, gy] of pairs) {
        const v = createUnit('villager', sx, sy, 0);
        selected = [v]; execUnitCommand({ tileX: gx, tileY: gy });
        legs = Math.max(legs, v.path.length);
        for (let i = 0; i < 1500 && v.path.length; i++) { update();
          const dx = Math.max(house.x - 0.5 - v.x, 0, v.x - (house.x + house.w - 0.5)), dy = Math.max(house.y - 0.5 - v.y, 0, v.y - (house.y + house.h - 0.5));
          worst = Math.min(worst, Math.hypot(dx, dy)); }
        v.hp = 0; handleDeath(v, 1);
      }
      T.ok('around a corner the body stays clear (closest ' + worst.toFixed(2) + ' >= ' + UNIT_BODY_R + ')', worst >= UNIT_BODY_R - 1e-9);
      T.ok('…and walks are straight legs, not a staircase (most ' + legs + ' legs)', legs <= 4);
      return T;
    })),

    // ------------------------------------------------- one ground speed in every direction (AoE2)
    'walk-speed-isotropic': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [0, 0],
        entities: [ { b: 'TC', x: 4, y: 4, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 } ] });
      for (let y = 15; y < 45; y++) for (let x = 15; x < 45; x++) { const t = map[y][x]; t.t = TERRAIN.GRASS; t.res = 0; t.occupied = null; }
      const speeds = [];
      for (const [dx, dy] of [[1,0],[0,1],[-1,0],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]]) {
        const v = createUnit('villager', 30, 30, 0);
        selected = [v]; execUnitCommand({ tileX: 30 + dx * 6, tileY: 30 + dy * 6 });
        let n = 0; while ((v.path.length || Math.hypot(v.x - (30 + dx * 6), v.y - (30 + dy * 6)) > 0.01) && n < 2000) { update(); n++; }
        speeds.push(Math.hypot(dx * 6, dy * 6) / n);
        v.hp = 0; handleDeath(v, 1);
      }
      const lo = Math.min(...speeds), hi = Math.max(...speeds);
      T.ok('same ground speed every way (tiles/tick ' + speeds.map(s => s.toFixed(4)).join(' ') + ')', hi / lo < 1.06);
      return T;
    })),

    // ------------------------------------------------- spawn never into a sealed pocket
    // A training building whose spawn corner is wedged into forest must not birth units there (they could never leave).
    'spawn-not-in-pocket': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 6, y: 6, team: 0 },
          { b: 'BARRACKS', x: 20, y: 20, team: 0 },   // x,y 20..22: the spawn corner is (23,23)
          { b: 'TC', x: 44, y: 44, team: 1 },
        ],
      });
      for (const [x, y] of [[22,23],[22,24],[23,24],[24,24],[24,23],[24,22],[23,22]]) {
        const t = map[y][x]; t.t = TERRAIN.FOREST; t.res = 100; t.occupied = null; markMapDirty(x, y);
      }
      T.ok('the corner is a sealed pocket', walkable(23, 23) && !tileOpensOut(23, 23));
      const rax = entities.find(e => e.btype === 'BARRACKS');
      resources[0].food = 500; resources[0].gold = 500;
      rax.queue.push('militia');
      for (let i = 0; i < T30(1200) && !entities.some(e => e.utype === 'militia'); i++) update();
      const m = entities.find(e => e.utype === 'militia');
      T.ok('the militia was trained', !!m);
      T.ok('it spawned onto open ground (' + (m && m.x) + ',' + (m && m.y) + ')', !!m && !(Math.round(m.x) === 23 && Math.round(m.y) === 23) && tileOpensOut(Math.round(m.x), Math.round(m.y)));
      return T;
    })),

    // ------------------------------------------------- two farmers keep their own rows
    'farm-two-lanes': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 6, y: 6, team: 0 },
          { b: 'FARM', x: 13, y: 9, team: 0 },
          { u: 'villager', x: 17, y: 10, team: 0 },
          { u: 'villager', x: 17, y: 10, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
        ],
      });
      const farm = entities.find(e => e.btype === 'FARM');
      const [a, b] = entities.filter(e => e.team === 0 && e.utype === 'villager');
      selected = [a, b];
      execUnitCommand({ tileX: farm.x, tileY: farm.y, buildTargetId: farm.id });
      let shared = 0, working = 0;
      for (let i = 0; i < T30(1500); i++) {
        update();
        const on = u => u.task === 'farm' && u.path.length === 0 && u.carrying > 0;
        if (on(a) && on(b)) { working++; if (Math.round(a.x) === Math.round(b.x) && Math.round(a.y) === Math.round(b.y)) shared++; }
      }
      T.ok('both farmers worked the plot together (' + working + ' ticks)', working > 100);
      T.ok('never on the same tile (' + shared + ' shared ticks)', shared === 0);
      T.ok('each keeps its own row', Math.round(a.y) !== Math.round(b.y));
      return T;
    })),

    // ------------------------------------------------- exhausted farm: idle in the middle
    // AoE2: with no reseed paid, the player's farmer stands idle in the centre of its dry plot; any order ends that.
    'farm-exhausted-idle': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 8, y: 8, team: 0 },
          { b: 'FARM', x: 13, y: 9, team: 0 },
          { u: 'villager', x: 13, y: 9, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
        ],
      });
      const farm = entities.find(e => e.btype === 'FARM');
      const v = entities.find(e => e.team === 0 && e.utype === 'villager');
      v.task = 'farm'; v.gatherX = farm.x; v.gatherY = farm.y;
      resources[0].wood = 0; resources[0].prepaidFarms = 0;
      map[farm.y][farm.x].res = 3; // the next bites drain it: the real exhaustion path
      let exhaustedAt = -1;
      for (let i = 0; i < T30(1500); i++) { update(); if (exhaustedAt < 0 && farm.exhausted) exhaustedAt = i; }
      const cx = farm.x + 0.5, cy = farm.y + 0.5, d = Math.hypot(v.x - cx, v.y - cy);
      T.ok('the farm ran dry', farm.exhausted);
      T.ok('farmer idles (task=' + v.task + ')', !v.task && v.idleFarm === farm.id);
      T.ok('farmer stands in the middle of the plot (d=' + d.toFixed(2) + ')', d <= 0.25);
      selected = [v];
      execUnitCommand({ tileX: 20, tileY: 14 });
      for (let i = 0; i < T30(900); i++) update();
      T.ok('a move order ends the wait', v.idleFarm == null && Math.hypot(v.x - 20, v.y - 14) < 1.5);
      return T;
    })),

    // ----------------------------------------------------- farm stroll parity
    // The AI's wizards: a Monastery once its army stands and the purse allows, then healers who go to the hurt in its town
    'ai-wizards': () => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'medium', seed: 9, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [2, 2],
        entities: [ { b: 'TC', x: 10, y: 10, team: 0 }, { b: 'TC', x: 60, y: 60, team: 1 }, { b: 'BARRACKS', x: 66, y: 60, team: 1 }, { b: 'MILL', x: 54, y: 60, team: 1 }, { b: 'CASTLE', x: 60, y: 68, team: 1 } ] });
      gameStarted = true; gamePaused = false; myTeam = 0; window.fogDisabled = true;
      const ai = AI_STATES[1], tc = teamTC(1), prof = aiProfileFor(1), mine = u => entities.filter(e => e.team === 1 && (e.btype === u || e.utype === u) && e.hp > 0);
      Object.assign(resourceStore(1), { food: 5000, wood: 5000, gold: 5000, stone: 5000 });
      for (let i = 0; i < 3; i++) createBuilding('HOUSE', 50 + i * 2, 70, 1).complete = true;
      planAIWizards(ai, tc, prof); T.ok('no army, no Monastery', !mine('MONASTERY').length);
      const men = []; for (let i = 0; i < 8; i++) men.push(createUnit('militia', 58 + i, 57, 1));
      planAIWizards(ai, tc, { ...prof, wizards: 0 }); T.ok('none for a profile without wizards', !mine('MONASTERY').length);
      planAIWizards(ai, tc, prof); const m = mine('MONASTERY')[0]; T.ok('its army standing, it lays one', !!m);
      planAIWizards(ai, tc, prof); T.ok('one only', mine('MONASTERY').length === 1);
      m.complete = true; m.hp = m.maxHp; planAIWizards(ai, tc, prof); T.ok('and trains a wizard there', m.queue[0] === 'wizard');
      m.queue.length = 0; applyTech(1, 'loom'); Object.assign(resourceStore(1), { food: 0 }); planAIWizards(ai, tc, prof); T.ok('not while its next tech is still being saved for', !m.queue.length);
      const w = createUnit('wizard', 63, 57, 1), hurt = men[0]; hurt.x = 50; hurt.y = 60; hurt.hp = 10; clearUnitPath(hurt);
      controlAIWizards(ai, entities.filter(e => e.type === 'unit' && e.team === 1), tc);
      T.ok('he is sent to the hurt across the town', w.order && w.order.kind === 'heal' && w.order.id === hurt.id);
      w.lastEnemyHitTick = tick; controlAIWizards(ai, [w], tc); T.ok('struck, he runs home', isRetreatingUnit(w) && w.order && w.order.kind === 'move');
      return T;
    })),

    // The AI adds gates to its standing wall where its people walk farthest round, one at a time, clear of the others
    'ai-more-gates': () => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'medium', seed: 9, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [2, 2], entities: [ { b: 'TC', x: 10, y: 10, team: 0 }, { b: 'TC', x: 44, y: 44, team: 1 } ] });
      gameStarted = true; gamePaused = false; myTeam = 0; window.fogDisabled = true;
      for (let y = 24; y < 66; y++) for (let x = 24; x < 66; x++) { const t = map[y][x]; if (t.occupied == null) { t.t = TERRAIN.GRASS; t.res = 0; } }
      passabilityChangedAt(24, 24, 42, 42);
      const ai = AI_STATES[1], tc = teamTC(1), prof = aiProfileFor(1), bank = () => Object.assign(resourceStore(1), { food: 9000, wood: 9000, gold: 9000, stone: 9000 }); bank();
      const plan = [], c = 46, R = 11; for (let i = -R; i <= R; i++) plan.push({ x: c + i, y: c - R, side: 'N', done: true }, { x: c + i, y: c + R, side: 'S', done: true }); for (let i = -R + 1; i < R; i++) plan.push({ x: c - R, y: c + i, side: 'W', done: true }, { x: c + R, y: c + i, side: 'E', done: true });
      ai.wallPlan = plan; ai.gatePairs = [aiReserveGateRun(plan, 'N', () => true)]; ai.gatesDone = {}; ai.gateBuilt = true;
      for (const t of plan) { const b = createBuilding('SWALL', t.x, t.y, 1); b.complete = true; }
      const place = i => { const g = ai.gatePairs[i][1], b = placeAIBuilding(ai, 'SGATE', g.x, g.y); if (b) { b.complete = true; ai.gatesDone[i] = true; } return b; };
      T.ok('the first gate stands', !!place(0));
      aiAddGate(ai, plan, tc, prof); T.ok('nobody outside, no more gates', ai.gatePairs.length === 1);
      const camp = createBuilding('LCAMP', 45, 62, 1); camp.complete = true; for (let y = 58; y < 61; y++) for (let x = 44; x < 48; x++) { map[y][x].t = TERRAIN.FOREST; map[y][x].res = 100; } passabilityChangedAt(44, 58, 4, 3);
      aiAddGate(ai, plan, tc, prof); const g = ai.gatePairs[1];
      T.ok('a camp to the south gets one on that side', !!g && g[1].y === c + R);
      T.ok('beside the wood in the way, not into it', !!g && [1, 2].every(k => walkable(g[1].x, g[1].y + k)) && Math.abs(g[1].x - 46) < 6);
      aiAddGate(ai, plan, tc, prof); T.ok('none more while it is to be built', ai.gatePairs.length === 2);
      T.ok('it goes in the stone wall as a stone gate', (place(1) || {}).btype === 'SGATE');
      aiAddGate(ai, plan, tc, prof); T.ok('and is enough for that camp', ai.gatePairs.length === 2);
      return T;
    })),

    // An auto-scout in a corner past an enemy Castle rides round its reach, not at it and back forever (the player's save, 2026-12-26)
    'auto-scout-cornered': () => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'medium', seed: 9, numTeams: 2, controllers: ['human', 'human'],
        entities: [ { b: 'TC', x: 40, y: 60, team: 0 }, { b: 'TC', x: 80, y: 80, team: 1 } ] });
      gameStarted = true; gamePaused = false; myTeam = 0; window.fogDisabled = true;
      for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; }
      entities.slice().forEach(e => { if (e.type === 'unit') { e.hp = 0; handleDeath(e, 0); } });
      passabilityChangedAt(0, 0, 40, 40);
      const c = createBuilding('CASTLE', 0, 12, 1); c.complete = true; c.hp = c.maxHp;
      const s = createUnit('scout', 3, 1, 0); issueOrder(s, { kind: 'scout' });
      const m = footprintCenter(c), reach = BLDGS.CASTLE.range; let near = 99, far = 0, turns = 0, was = null;
      for (let i = 0; i < TPS * 60; i++) { update();
        near = Math.min(near, Math.hypot(s.x - m.x, s.y - m.y)); far = Math.max(far, Math.hypot(s.x - 3, s.y - 1));
        const g = s.path.length ? s.path[s.path.length - 1] : null, k = g && g.x + ',' + g.y; if (k && k !== was) { turns++; was = k; } }
      T.ok('it gets out of the corner (' + far.toFixed(0) + ' tiles away, ' + turns + ' ways taken)', far > 25 && turns < 20);
      T.ok('…never within the Castle\'s reach (' + near.toFixed(1) + ' > ' + reach + ')', near > reach && s.hp === s.maxHp);
      // shut in between a Town Center's arrows, a wood and the map's edge: no way round, so it rides out through them once
      loadScenario({ map: 'medium', seed: 9, numTeams: 2, controllers: ['human', 'human'],
        entities: [ { b: 'TC', x: 70, y: 70, team: 0 }, { b: 'TC', x: 12, y: 12, team: 1 } ] });
      window.fogDisabled = true; for (let y = 0; y < 50; y++) for (let x = 0; x < 50; x++) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; }
      for (let i = 0; i < 7; i++) for (let j = 19; j < 22; j++) for (const [x, y] of [[i, j], [j, i]]) { map[y][x].t = TERRAIN.FOREST; map[y][x].res = 100; }
      entities.slice().forEach(e => { if (e.type === 'unit') { e.hp = 0; handleDeath(e, 0); } }); passabilityChangedAt(0, 0, 50, 50);
      const p2 = createUnit('scout', 2, 2, 0); issueOrder(p2, { kind: 'scout' }); const shut = scoutDanger(p2)[2 + 2 * MAP] === 0; let out = 0, t = 0;
      for (; t < TPS * 60 && p2.hp > 0 && out < 30; t++) { update(); out = Math.max(out, Math.hypot(p2.x - 2, p2.y - 2)); }
      T.ok('shut in behind a Town Center it rides out through its arrows (' + out.toFixed(0) + ' tiles in ' + (t / TPS).toFixed(0) + ' s, ' + p2.hp + ' hp)', shut && out >= 30 && p2.hp > 0);
      return T;
    })),

    // A group's march is led from its middle: one far behind, whatever his place in the formation, never turns them back
    'march-straggler': () => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      let back = 0, ledBy = 0, lost = 0;
      for (let k = 0; k < 9; k++) {
        loadScenario({ map: 'medium', seed: 9, numTeams: 2, controllers: ['human', 'human'], entities: [ { b: 'TC', x: 8, y: 80, team: 0 }, { b: 'TC', x: 85, y: 85, team: 1 } ] });
        gameStarted = true; gamePaused = false; myTeam = 0; window.fogDisabled = true;
        for (let y = 10; y < 60; y++) for (let x = 5; x < 80; x++) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; }
        entities.slice().forEach(e => { if (e.type === 'unit') { e.hp = 0; handleDeath(e, 0); } }); passabilityChangedAt(5, 10, 75, 50);
        const U = []; for (let i = 0; i < 9; i++) U.push(createUnit(i < 5 ? 'spearman' : 'archer', i === k ? 14 : 30 + i % 3, i === k ? 34 : 30 + (i / 3 | 0), 0));
        const slow = U[k], rest = U.filter(u => u !== slow);
        execCommand({ kind: 'command', unitIds: U.map(u => u.id), tileX: 60, tileY: 31 }, 0);
        if (rest.some(u => u.order && u.order.kind === 'follow' && u.order.id === slow.id)) ledBy++;
        for (let i = 0; i < TPS * 4; i++) update();
        if (rest.reduce((n, u) => n + u.x, 0) / 8 < 32) back++;
        for (let i = 0; i < TPS * 60; i++) update();
        if (U.some(u => Math.hypot(u.x - 60, u.y - 31) > 6)) lost++;
      }
      T.ok('a straggler in any of the 9 places never leads (' + ledBy + ') nor turns the rest back (' + back + ')', !ledBy && !back);
      T.ok('…and all arrive, him too (' + lost + ' marches with someone left out)', !lost);
      return T;
    })),

    // A camp's drawing does one whole job for a load brought in, then stands empty (campWork: viewer-only)
    'camp-works-on-loads': () => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'medium', seed: 9, numTeams: 2, controllers: ['human', 'human'],
        entities: [ { b: 'TC', x: 10, y: 10, team: 0 }, { b: 'TC', x: 80, y: 80, team: 1 }, { b: 'LCAMP', x: 20, y: 14, team: 0 } ] });
      gameStarted = true; gamePaused = false; myTeam = 0;
      const c = entities.find(e => e.btype === 'LCAMP');
      const load = () => { const v = createUnit('villager', 22, 14, 0); v.carrying = 10; v.carryType = 'wood'; v.task = 'return'; return v; };
      const run = n => { let W; for (let i = 0; i < n; i++) { update(); W = campWork(c, 'axe'); } return W; };
      const at = () => _campWork.get(c.id);
      const bare = () => { const P = campPoseOf(c, 'axe'); return !P.log && !P.new && !P.half0 && !P.half1; };
      T.ok('a camp nobody has brought to yet stands still, no log on it', !run(60).on && at().n === 0 && bare());
      const wood = resources[0].wood; load(); let g = 0; while (c.lastDropTick === undefined && g++ < 400) run(1);
      T.ok('a load banked sets it to work', resources[0].wood === wood + 10 && campWork(c, 'axe').on && at().n === 0);
      const started = at().t0; for (let i = 0; i < 5; i++) { c.lastDropTick = tick; run(4); }
      T.ok('loads brought meanwhile start nothing', at().n === 0 && at().t0 === started);
      run(TPS * 2); T.ok('a log is on it at work', campWork(c, 'axe').on && !bare());
      let W = run(TPS * 8); T.ok('one job, then it stands empty', !W.on && at().n === 1 && bare());
      c.lastDropTick = tick; W = run(2); T.ok('the next load sets it to work again', W.on && at().n === 1);
      T.ok('the load time is on the unhashed list', !detEntityCoverageGaps().length);
      return T;
    })),

    // Farmers walk a ring over their 2×2 plot between bites (AoE2 stroll).
    // The legs must not change the food rate: extraction stays cooldown-bound
    // (the leg is far shorter than the cycle and the cooldown ticks mid-walk).
    'farm-stroll': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [1, 1],
        entities: [
          { b: 'TC', x: 8, y: 8, team: 0 },
          { b: 'FARM', x: 11, y: 9, team: 0 },
          { u: 'villager', x: 13, y: 9, team: 0 },
          { b: 'TC', x: 44, y: 44, team: 1 },
        ],
      });
      const farm = entities.find(e => e.btype === 'FARM');
      const v = entities.find(e => e.team === 0 && e.utype === 'villager');
      v.task = 'farm'; v.gatherX = farm.x; v.gatherY = farm.y;
      const biteTicks = [], visited = new Set();
      let prevCarry = 0, returnAfterFull = false;
      for (let i = 0; i < T30(1600); i++) {
        update();
        if (v.task === 'farm') visited.add(Math.round(v.x) + ',' + Math.round(v.y));
        if (v.carrying > prevCarry) biteTicks.push(i);
        if (prevCarry < v.carryMax && v.carrying >= v.carryMax) returnAfterFull = v.task === 'return' || v.path.length === 0;
        prevCarry = v.carrying;
        if (biteTicks.length >= 6) break;
      }
      // (a) rate parity: every inter-bite delta equals the cooldown formula
      const cd = gatherCooldownFor(0, 'food', T30(94));
      const deltas = biteTicks.slice(1).map((t, k) => t - biteTicks[k]);
      T.ok('stroll keeps extraction cooldown-bound (deltas=' + deltas.join(',') + ' cd=' + cd + ')',
           deltas.length >= 4 && deltas.every(d => d === cd));
      // (b) the ring actually covers the whole 2×2 plot
      const plot = [[0,0],[1,0],[1,1],[0,1]].map(([dx,dy]) => (farm.x+dx) + ',' + (farm.y+dy));
      T.ok('farmer visits all 4 plot tiles', plot.every(k => visited.has(k)));
      // (c) HEAVY PLOW works straight furrows: passes pace E/W along the
      // grain (world X), headland shifts N/S only every 3rd bite.
      applyTech(0, 'heavy_plow');
      // Measure ONE clean load from the origin (deposit boundaries reset
      // the row phase and this farm deposits IN PLACE at the adjacent TC,
      // so mid-stream windows mix haul legs into the count).
      v.carrying = 0; v.carryType = null;
      v.x = farm.x; v.y = farm.y; clearUnitPath(v);
      const stands = [];
      let pc = 0;
      for (let i = 0; i < T30(2400); i++) {
        update();
        if (v.carrying === pc + 1) { stands.push({ x: Math.round(v.x), y: Math.round(v.y), c: v.carrying }); pc = v.carrying; }
        if (stands.length >= 10) break;
      }
      const pairs = stands.slice(1).map((s, k) => ({ ax: Math.abs(s.x - stands[k].x), ay: Math.abs(s.y - stands[k].y) }));
      const passes = pairs.filter(l => l.ax === 1 && l.ay === 0).length;
      const shifts = pairs.filter(l => l.ax === 0 && l.ay === 1).length;
      T.ok('plow furrows: grain passes 2:1 over headland shifts (' + passes + ':' + shifts + ' of ' + pairs.length + ')',
           passes === 6 && shifts === 3 && pairs.length === 9);
      T.ok('plow still covers both rows', new Set(stands.map(s => s.y)).size === 2);
      // (d) a depleting bite hands the farmer to the reseed flow (no stroll)
      resources[0].prepaidFarms = 0;
      map[farm.y][farm.x].res = 1;
      let flipped = false;
      for (let i = 0; i < T30(400) && !flipped; i++) {
        update();
        flipped = farm.exhausted && v.task === 'build' && v.buildTarget === farm.id;
      }
      T.ok('depleting bite flips straight to the reseed flow', flipped);
      return T;
    })),

    // ------------------------------------- tower line of sight scales with age
    // Watch towers double as scouting outposts (AoE2 Outpost): LOS 6 (Dark) →
    // 9 (Feudal) → 12 (Castle), keyed off the owner's teamAge.
    'tower-los-by-age': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'ai:hard'],
        ages: [0, 0], entities: [ { b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 } ] });
      window.fogDisabled = false;
      const tx = 30, ty = 30;
      const tower = createBuilding('PTOWER', tx, ty, 0); // 1x1 → disk centered on (tx,ty)
      tower.complete = true; tower.hp = tower.maxHp;
      // Recompute vision from scratch (forced rebuild) and read team 0's grid.
      const seen = (x, y) => { visionFreshTick = -1; visionRebuild = true; updateTeamVision(); return teamVisGrid[0][y * MAP + x] > 0; };
      teamAge[0] = 0;
      T.ok('dark: sees 6 tiles out', seen(tx + 6, ty));
      T.ok('dark: does NOT see 9 tiles out', !seen(tx + 9, ty));
      teamAge[0] = 1;
      T.ok('feudal: now sees 9 tiles out', seen(tx + 9, ty));
      T.ok('feudal: does NOT see 12 tiles out', !seen(tx + 12, ty));
      teamAge[0] = 2;
      T.ok('castle: now sees 12 tiles out', seen(tx + 12, ty));
      return T;
    })),

    // ------------------------------------------------------------ walled archer
    'walled-archer': async (page) => {
      const save = JSON.parse(fs.readFileSync(path.join(ROOT, 'scenarios/walled-archer.savegame.json'), 'utf8'));
      return withPage(browser, port, '/tools/sim.html', p => p.evaluate((save) => {
        const T = window.__T;
        loadGame(save);
        gameStarted = true; gamePaused = false; gameOver = false;
        const archer = entities.find(e => e.utype === 'archer');
        const knight = entities.find(e => e.utype === 'knight');
        let lastHitAt = -1;
        for (let i = 0; i < 3000 && knight.hp > 0; i++) {
          update();
          if (knight.lastHitTick === tick) lastHitAt = tick;
        }
        T.ok('knight survives the boxed archer', knight.hp > 0);
        T.ok('knight disengaged out of range', dist(knight, archer) > archer.range + 0.5);
        T.ok('knight stopped taking hits', tick - lastHitAt > 400); // 20 game-s at 20tps
        T.ok('archer stayed in its box, alive', archer.hp > 0);
        return T;
      }, save));
    },

    // -------------------------------------------------------- save v4 roundtrip
    'save-v4': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      window.__pendingMatchSeed = 77;
      setMapSize('small');
      restartGame('hard');
      window.fogDisabled = false;
      gameStarted = true; gamePaused = true;
      for (let i = 0; i < 3000; i++) update();
      while (tick % VISION_REFRESH_PERIOD === 1) update();   // (a save between vision refreshes: the case a cold rebuild got wrong)
      const cksum = simChecksum(), tick0 = tick;
      const occ = map.map(r => r.map(c => c.occupied).join(',')).join(';');
      const grids = teamExploredGrid.map(g => Array.from(g).join('')).join('|');
      const save = serializeGameForWire();
      T.ok('v16 stamp + tps', save.version === 16 && save.tps === TPS);
      T.ok('fog-on save carries RLE grids', Array.isArray(save.teamExploredGrids));
      T.ok(`compact (${(JSON.stringify(save).length / 1024).toFixed(1)}KB < 40KB)`, JSON.stringify(save).length < 40 * 1024);
      T.ok('occupied never serialized', JSON.stringify(save.map).indexOf('occupied') < 0);
      for (let i = 0; i < 300; i++) update();
      const ahead = simChecksum();                       // where the saved game goes next
      for (let i = 0; i < 500; i++) update(); // dirty the world past the save point
      applySavedGame(save);
      T.ok('tick + checksum restored EXACTLY', tick === tick0 && simChecksum() === cksum);
      T.ok('occupied rebuilt exactly', map.map(r => r.map(c => c.occupied).join(',')).join(';') === occ);
      T.ok('explored grids restored exactly', teamExploredGrid.map(g => Array.from(g).join('')).join('|') === grids);
      for (let i = 0; i < 300; i++) update();
      T.ok('the reloaded game plays on EXACTLY as the saved one did', simChecksum() === ahead);
      window.fogDisabled = true;
      T.ok('fog-off save omits grids', serializeGameForWire().teamExploredGrids === null);
      window.fogDisabled = false;
      return T;
    })),

    // ------------------------------------------------------------ islands map
    'islands-map': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const land = (x, y) => !isSeaTile(map[y][x]);
      // tiles of the island (4-neighbour land) a tile stands on
      const island = (sx, sy) => { const seen = new Set([sx + sy * MAP]), q = [[sx, sy]];
        for (let h = 0; h < q.length; h++) { const [x, y] = q[h]; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= MAP || ny >= MAP || !land(nx, ny) || seen.has(nx + ny * MAP)) continue; seen.add(nx + ny * MAP); q.push([nx, ny]); } }
        return seen; };
      for (const [n, size, seed] of [[2, 'small', 5], [2, 'medium', 27], [4, 'medium', 12], [8, 'huge', 3]]) {
        NUM_TEAMS = n; window.__pendingMatchSeed = seed; window.waterDisabled = false; window.mapIslands = true; window.dragonDisabled = false;
        setMapSize(size); restartGame('hard'); gameStarted = true; gamePaused = true;
        const tag = n + ' players, ' + size + ': ', tcs = entities.filter(e => e.btype === 'TC'), c = Math.floor(MAP / 2);
        const homes = tcs.map(t => island(t.x + 1, t.y + 1)), mid = land(c, c) ? island(c, c) : new Set();
        T.ok(tag + 'every town on an island of its own', homes.every((h, i) => homes.every((g, j) => i === j || !g.has(tcs[i].x + 1 + (tcs[i].y + 1) * MAP))));
        T.ok(tag + 'room on each for a town (' + Math.min(...homes.map(h => h.size)) + ' tiles)', homes.every(h => h.size >= 700));
        // (a small map has no room for one: its two islands and the sea)
        // (with the map's great beast: open sea in the middle, the Sea Dragon's — an island there only without it, below)
        T.ok(tag + 'the middle is open sea', !land(c, c));
        T.ok(tag + 'no way over by land', tcs.every(t => t === tcs[0] || !regionReaches(tcs[0].x - 1, tcs[0].y - 1, t.x - 1, t.y - 1, 0, 3)));
        const sp = entities.find(e => e.utype === 'seadragon'); let wet = !!sp; if (sp) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (land(sp.x + dx, sp.y + dy)) wet = false;
        if (size !== 'small') T.ok(tag + 'the Sea Dragon lairs in the middle of the sea, no dragon', wet && Math.hypot(sp.x - c, sp.y - c) < 8 && !entities.some(e => e.utype === 'dragon'));
        // open sea, not channels: more water than land
        { let w = 0; for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) if (!land(x, y)) w++; T.ok(tag + 'islands in an open sea (' + Math.round(100 * w / (MAP * MAP)) + '% water)', w > MAP * MAP * 0.4); }
        // one sea: a boat off the first town's shore reaches every other's
        const sea = new Set(), q = []; for (let y = 0; y < MAP && !q.length; y++) for (let x = 0; x < MAP && !q.length; x++) if (!land(x, y)) { q.push([x, y]); sea.add(x + y * MAP); }
        for (let h = 0; h < q.length; h++) { const [x, y] = q[h]; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= MAP || ny >= MAP || land(nx, ny) || sea.has(nx + ny * MAP)) continue; sea.add(nx + ny * MAP); q.push([nx, ny]); } }
        let water = 0; for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) if (!land(x, y)) water++;
        T.ok(tag + 'one sea round them all', sea.size === water);
        if (n === 2) { let same = true; for (let y = 0; y < MAP && same; y++) for (let x = 0; x < MAP; x++) if (land(x, y) !== land(MAP - 1 - x, MAP - 1 - y)) { same = false; break; }
          T.ok(tag + 'the two halves mirror each other', same); }
      }
      // without the beast: the middle island as before, no sea dragon
      { NUM_TEAMS = 2; window.__pendingMatchSeed = 27; window.dragonDisabled = true; setMapSize('medium'); restartGame('hard'); gameStarted = true; gamePaused = true; const c = Math.floor(MAP / 2);
        T.ok('Islands, the Dragon option off: a neutral island in the middle, no sea dragon', land(c, c) && island(c, c).size >= 150 && !entities.some(e => isLairBeast(e))); window.dragonDisabled = false; }
      // Auto Scout keeps to the island it stands on (the sea is no road)
      { NUM_TEAMS = 2; window.__pendingMatchSeed = 27; window.fogDisabled = false; setMapSize('medium'); restartGame('hard'); gameStarted = true; gamePaused = true;
        const tc = teamTC(0), home = landmassAt(tc.x + 1, tc.y + 1), sc = entities.find(e => e.team === 0 && e.utype === 'scout') || createUnit('scout', tc.x - 2, tc.y - 2, 0);
        issueOrder(sc, { kind: 'scout' }); let legs = 0, off = 0, moved = 0; const x0 = sc.x, y0 = sc.y;
        for (let i = 0; i < 6000; i++) { const had = sc.path.length; update();
          if (!had && sc.path.length) { legs++; const g = sc.path[sc.path.length - 1]; if (landmassAt(g.x, g.y) !== home) off++; }
          moved = Math.max(moved, Math.hypot(sc.x - x0, sc.y - y0)); }
        T.ok('Islands: an auto-scout rides its own island (' + legs + ' legs, ' + off + ' aimed over the sea)', legs >= 5 && off === 0 && moved > 15); }
      window.mapIslands = false;
      return T;
    })),

    // ------------------------------------------------- the AI's army over the sea
    'ai-crossing': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      NUM_TEAMS = 2; window.__pendingMatchSeed = 27; window.waterDisabled = false; window.mapIslands = true; window.dragonDisabled = true; window.fogDisabled = true; window.__noBears = true;
      setMapSize('medium'); restartGame('hard');
      teamControllers = [0, 1].map(() => ({ type: 'ai', difficulty: 'hard' })); resetAIStates(); gameStarted = true; gamePaused = true;
      const ai = AI_STATES[0], tc0 = teamTC(0), tc1 = teamTC(1), home = landmassAt(tc0.x + 1, tc0.y + 1), far = landmassAt(tc1.x + 1, tc1.y + 1);
      T.ok('staged: the towns on two islands', home > 0 && far > 0 && home !== far);
      teamAge[0] = 1; const st = resourceStore(0); st.wood = 2000; st.food = 2000; st.gold = 2000;
      const spot = findAIDockSpot(ai, tc0, centerTile(tc0)), dock = spot && placeBuilding('DOCK', spot.x, spot.y, 0).bldg;
      if (!dock) { T.ok('staged: a Dock on its shore', false); return T; }
      dock.complete = true; dock.hp = dock.maxHp; passabilityChangedAt(dock.x, dock.y, dock.w, dock.h);
      const c0 = centerTile(tc0), men = []; for (let i = 0; i < 8; i++) men.push(createUnit(i < 6 ? 'militia' : 'spearman', c0.x - 4 + i, c0.y + 5, 0));
      const ram = createUnit('ram', c0.x - 5, c0.y + 5, 0); men.push(ram);
      const obj = centerTile(tc1);
      ai.squad = { state: 0, x: obj.x, y: obj.y, raid: 0, power: men.reduce((s, m) => s + unitPower(m), 0), since: ai.tick, best: null, ids: men.map(m => m.id).sort((a, b) => a - b) };
      const reached = new Set(), over = () => { for (const m of men) if (!m.garrisonedIn && landmassAt(m.x, m.y) === far) reached.add(m.id); return reached.size; };   // (dead there counts: they got over)
      let built = 0, sawWave = 0;
      const hale = () => { for (const m of men) if (m.hp > 0) m.hp = m.maxHp; if (tc1.hp > 0) tc1.hp = tc1.maxHp; };   // (this is the crossing, not the fight: neither side is beaten while its ram waits)
      for (let i = 0; i < 16000 && over() < 7; i++) { update(); hale();
        built = Math.max(built, entities.filter(e => e.team === 0 && e.utype === 'ferry').length);
        sawWave = Math.max(sawWave, ai.lifts.filter(l => l.state === 2).length); }
      T.ok('soldiers waiting on its shore: it builds ferries for them (' + built + ')', built >= 2);
      T.ok('they are put ashore on the enemy\'s island (' + over() + ' of 9)', over() >= 7);
      T.ok('…more than one ferry sailing together', sawWave >= 2);
      // (its ram is no ferry's to carry: it waits on the shore for a Barge — Castle)
      T.ok('…its ram left waiting: no ferry takes it', !reached.has(ram.id) && !ram.garrisonedIn);
      teamAge[0] = 2; st.wood = Math.max(st.wood, 1000);
      // (carried by it: put ashore over there, or — its squad called off meanwhile — taken aboard at all)
      let byBarge = false; const onBarge = () => { const b = ram.garrisonedIn && entitiesById.get(ram.garrisonedIn); if (b && b.utype === 'barge') byBarge = true; return byBarge; };
      for (let i = 0; i < 12000 && !reached.has(ram.id) && !onBarge(); i++) { update(); hale(); over(); }
      T.ok('in Castle a Barge is built and takes the ram', (reached.has(ram.id) || byBarge) && entities.some(e => e.team === 0 && e.utype === 'barge'));
      // called off: those still alive over there are fetched home
      const left = men.filter(m => m.hp > 0 && !m.garrisonedIn && landmassAt(m.x, m.y) === far);
      if (left.length) { ai.squad = null; teamControllers[1] = { type: 'human' };   // (nobody attacking them as they wait)
        for (const e of entities) if (e.team === 1 && e.type === 'unit' && isSoldierUnit(e)) { e.hp = 0; }
        const AIS = AI_STATES[0]; AIS.attackHold = 1;
        for (let i = 0; i < 16000 && left.some(m => m.hp > 0 && landmassAt(m.x, m.y) !== home); i++) { update(); if (AIS.squad && left.some(m => AIS.squad.ids.includes(m.id))) break; }
        T.ok('the squad gone, a ferry brings them home — or a new squad takes them up', left.every(m => m.hp <= 0 || landmassAt(m.x, m.y) === home || m.garrisonedIn) || !!AIS.squad); }
      window.mapIslands = false; window.fogDisabled = false;
      return T;
    })),

    // ------------------------------------------------------------- fog option
    'fog-option': async (page) => {
      const a = await withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
        const T = window.__T;
        const setup = (fogOff) => {
          NUM_TEAMS = 2;
          window.__pendingMatchSeed = 99;
          window.fogDisabled = fogOff;
          setMapSize('small');
          restartGame('hard');
          teamControllers = [0, 1].map(() => ({ type: 'ai', difficulty: 'hard' }));
          resetAIStates();
          gameStarted = true; gamePaused = true;
        };
        const gridSum = () => teamExploredGrid.reduce((s, g) => { for (let i = 0; i < g.length; i++) s += g[i]; return s; }, 0);
        setup(true);
        for (let i = 0; i < 300; i++) update();
        T.ok('no-fog: grids unmaintained', gridSum() === 0);
        T.ok('no-fog: AI intel omniscient', AI_STATES[0].intel && AI_STATES[0].intel.tcSeen === true);
        T.ok('no-fog: teamHasExplored/CanSeeTile short-circuit', teamHasExplored(0, 0) && teamCanSeeTile(1, 0));
        setup(false);
        for (let i = 0; i < 300; i++) update();
        T.ok('fog: grids grow normally', gridSum() > 0);
        T.ok('fog: intel NOT omniscient at start', !(AI_STATES[0].intel && AI_STATES[0].intel.tcSeen));
        return T;
      }));
      const b = await withPage(browser, port, '/index.html', p => p.evaluate(() => {
        const T = window.__T;
        T.ok('SP fogmode radios exist (Fog default)',
             document.querySelector('input[name="fogmode"][value="fog"]').checked === true);
        document.querySelector('input[name="fogmode"][value="open"]').checked = true;
        onStartClicked();
        T.ok('Start with "Open" -> fogDisabled true', window.fogDisabled === true);
        window.fogDisabled = false; gameOver = true;
        seeMap();
        T.ok('seeMap never mutates the match flag', window.fogDisabled === false && window.seeMapMode === true);
        T.ok('lobby fog radios exist', !!document.querySelector('input[name="lobbyfog"]'));
        return T;
      }));
      return { pass: [...a.pass, ...b.pass], fail: [...a.fail, ...b.fail] };
    },

    // ---------------------------------- lane-shunt: no bulldozing idle units
    'lane-shunt': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 3, numTeams: 2, controllers: ['human', 'human'], entities: [] });
      gameStarted = true; gamePaused = false; myTeam = 0;
      // A villager commutes the same lane 6+ times over an idle soldier
      // standing on it. Separation must shunt the soldier SIDEWAYS once
      // (perpendicular to the lane) — the old radial push scooted it ~0.3
      // tiles DOWN the lane per pass, walking it across the map over a game.
      const soldier = createUnit('militia', 30, 20, 0);
      const vil = createUnit('villager', 10, 20, 0);
      issueMoveOrder(vil, 50, 20);
      let leg = 0;
      for (let i = 0; i < 9400; i++) { // ~7.8 game-min soak at 20tps
        update();
        if (vil.path.length === 0 && !(vil.order && vil.order.kind === 'move')) {
          leg++;
          issueMoveOrder(vil, leg % 2 ? 10 : 50, 20);
        }
      }
      T.ok(`soldier not bulldozed along the lane (|dx| ${Math.abs(soldier.x - 30).toFixed(2)} < 1)`, Math.abs(soldier.x - 30) < 1);
      T.ok(`soldier settled just beside the lane (total ${Math.hypot(soldier.x - 30, soldier.y - 20).toFixed(2)} < 1.5)`,
           Math.hypot(soldier.x - 30, soldier.y - 20) < 1.5);
      T.ok('villager commuted freely', leg >= 6);
      return T;
    })),

    // -------------------------------------------- large-army group move (ex repro)
    'large-army-move': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'medium', seed: 1, numTeams: 2, controllers: ['human', 'human'], entities: [] });
      gameStarted = true; gamePaused = false; myTeam = 0;
      const n = 40, cols = Math.ceil(Math.sqrt(n)), army = [];
      for (let i = 0; i < n; i++) army.push(createUnit('knight', 12 + (i % cols), 12 + Math.floor(i / cols), 0));
      const fOff = formationOffsets(army, false), gs = Math.min(...army.map(m => m.speed || 1));
      army.forEach(s => {
        s.groupSpeed = gs;
        const [ox, oy] = fOff.get(s.id) || [0, 0];
        issueMoveOrder(s, 50 + ox, 50 + oy);
      });
      T.ok('every unit got a path', army.every(u => u.path.length > 0 || (u.order && u.order.kind === 'move')));
      for (let i = 0; i < 1500; i++) update();
      const arrived = army.filter(u => Math.hypot(u.x - 50, u.y - 50) < 6).length;
      T.ok(`whole block arrives (${arrived}/${n} >= 38)`, arrived >= 38);
      return T;
    })),

    // ------------------------------- select-all assault on a sealed TC (ex repro)
    // ------------------------------------------------------------ ballistics
    // AoE2's answer to cavalry outrunning arrows: without the tech a shot flies
    // at the spot the target occupied at launch (a scout drifts ~0.83 tiles
    // during a 4-tile flight vs a 0.45 impact radius); with it the aim leads.
    'ballistics': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const rate = (utype, researched) => {
        loadScenario({ map: 'small', seed: 11, numTeams: 2, controllers: ['human', 'human'],
                       entities: [{ b: 'TC', x: 2, y: 2, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 }] });
        gameStarted = true; gamePaused = false; myTeam = 0;
        for (let y = 18; y < 48; y++) for (let x = 18; x < 48; x++) { const c = map[y][x]; c.t = TERRAIN.GRASS; c.res = 0; markMapDirty(x, y); }
        const a = createUnit('archer', 30, 30, 0); a.stance = 'aggressive';
        if (researched) applyTech(0, 'ballistics');
        const t = createUnit(utype, 27, 22, 1); t.stance = 'passive'; t.hp = 100000; t.maxHp = 100000;
        let shots = 0, hits = 0, prevCd = a.atkCooldown, prevHp = t.hp;
        for (let i = 0; i < 3000; i++) {
          if (t.path.length === 0) issueMoveOrder(t, 27, (Math.floor(i / 400) % 2) ? 22 : 40);
          update();
          if (a.atkCooldown > prevCd) shots++;
          prevCd = a.atkCooldown;
          if (t.hp < prevHp) hits++;
          prevHp = t.hp;
        }
        return shots ? hits / shots : 0;
      };
      const scoutOff = rate('scout', false), scoutOn = rate('scout', true);
      T.ok(`cavalry outruns un-led arrows (${Math.round(scoutOff * 100)}% hits, want <60%)`, scoutOff < 0.6);
      T.ok(`Ballistics leads them (${Math.round(scoutOn * 100)}% hits, want >75%)`, scoutOn > 0.75);
      T.ok('Ballistics is a real improvement (+20pts or better)', scoutOn - scoutOff >= 0.2);
      // and it is a Castle-age Barracks card, not a freebie
      T.ok('researched at the Barracks', BLDGS.BARRACKS.researches.includes('ballistics'));
      T.ok('Castle age, 300F 175W (DE)', UPGRADES.ballistics.age === 2 &&
           UPGRADES.ballistics.cost.f === 300 && UPGRADES.ballistics.cost.w === 175);
      return T;
    })),

    // ------------------------------------------- work-vs-animation parity
    // The renderer's "is this unit working" gates call the SIM's predicates
    // (atBuildSite / atGatherTile / inWeaponRange) rather than re-spelling
    // them. Assert the contract they encode: work only ever happens while its
    // predicate is true, so a swing never lands in silence and a villager
    // never mimes work that isn't happening.
    'work-anim-parity': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'small', seed: 5, numTeams: 2, controllers: ['human', 'human'],
                     entities: [{ b: 'TC', x: 4, y: 4, team: 0 }, { b: 'TC', x: 48, y: 48, team: 1 }] });
      gameStarted = true; gamePaused = false; myTeam = 0;
      const run = (n, fn) => { for (let i = 0; i < n; i++) { update(); fn && fn(); } };

      // BUILD: progress must never tick while the render gate reads "not at site"
      {
        const v = createUnit('villager', 20, 20, 0);
        const store = resourceStore(0); store.wood = 900; store.stone = 900;
        const site = createBuilding('HOUSE', 26, 20, 0); site.complete = false; site.buildProgress = 0; passabilityChangedAt(site.x, site.y, site.w, site.h);
        v.task = 'build'; v.buildTarget = site.id;
        let prog = site.buildProgress, ticks = 0, silent = 0;
        run(900, () => {
          if (site.buildProgress > prog) { ticks++; if (!atBuildSite(v, site)) silent++; }
          prog = site.buildProgress;
        });
        T.ok(`build: progress only while at the site (${ticks} work ticks, ${silent} off-site)`, ticks > 0 && silent === 0);
      }

      // GATHER: same for chopping — carrying only rises while at the tile
      {
        const v = createUnit('villager', 30, 30, 0);
        let tile = null;
        for (let y = 26; y < 36 && !tile; y++) for (let x = 26; x < 36; x++)
          if (map[y][x].t === TERRAIN.GRASS) { map[y][x].t = TERRAIN.FOREST; map[y][x].res = 200; markMapDirty(x, y); tile = { x, y }; break; }
        v.task = 'chop';
        let carried = v.carrying, ticks = 0, silent = 0;
        run(900, () => {
          if (v.carrying > carried) { ticks++; if (!atGatherTile(v, v.gatherX, v.gatherY)) silent++; }
          carried = v.carrying;
        });
        T.ok(`chop: carrying only rises at the tile (${ticks} work ticks, ${silent} off-tile)`, ticks > 0 && silent === 0);
      }
      return T;
    })),

    'walled-tc-assault': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const ents = [{ b: 'TC', x: 28, y: 28, team: 1 }];
      for (let x = 26; x <= 33; x++) { ents.push({ b: 'SWALL', x, y: 26, team: 1 }); ents.push({ b: 'SWALL', x, y: 33, team: 1 }); }
      for (let y = 27; y < 33; y++) { ents.push({ b: 'SWALL', x: 26, y, team: 1 }); ents.push({ b: 'SWALL', x: 33, y, team: 1 }); }
      loadScenario({ map: 'medium', seed: 1, numTeams: 2, controllers: ['human', 'human'], entities: ents });
      gameStarted = true; gamePaused = false; myTeam = 0;
      const n = 30, cols = Math.ceil(Math.sqrt(n)), army = [];
      for (let i = 0; i < n; i++) army.push(createUnit('knight', 10 + (i % cols), 10 + Math.floor(i / cols), 0));
      const tc = entities.find(e => e.btype === 'TC' && e.team === 1);
      const wallHp0 = entities.filter(e => isWallBtype(e.btype)).reduce((s, w) => s + w.hp, 0);
      // Drive the REAL attack command (not raw target pokes) — this is also
      // what stamps the anchor/flag semantics the disposition tests cover.
      execCommand({ kind: 'command', unitIds: army.map(u => u.id), targetId: tc.id, tileX: 29, tileY: 29 }, 0);
      let maxMs = 0;
      for (let i = 0; i < 4000 && tc.hp > 0; i++) {
        const t0 = performance.now();
        update();
        maxMs = Math.max(maxMs, performance.now() - t0);
      }
      const engaged = army.filter(u => u.hp > 0 && Math.hypot(u.x - 29.5, u.y - 29.5) < 8).length;
      const wallHp = entities.filter(e => isWallBtype(e.btype)).reduce((s, w) => s + w.hp, 0);
      T.ok(`whole army engages the ring (${engaged}/${n} >= 27)`, engaged >= 27);
      T.ok('walls take real damage (breach in progress)', wallHp < wallHp0 - 300 || tc.hp <= 0);
      T.ok(`no pathfinding storm (worst tick ${maxMs.toFixed(0)}ms < 120ms)`, maxMs < 120);
      return T;
    })),

    // ------------------------------------------- ordered onto an unreachable foe
    // AoE2: an attack order on something you can't walk to still WALKS the unit
    // as close as the terrain allows (and it fires the moment the foe drifts
    // into range). Two ways the old code left units standing where the order was
    // given: the 15-tick re-aim replaced a good approach with an empty path, and
    // a unit whose reachable region is small enough to search exhaustively never
    // got a path at all.
    'unreachable-approach': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const run = (n) => { for (let i = 0; i < n; i++) update(); };
      const flatScenario = (ents) => {
        loadScenario({ map: 'small', seed: 3, numTeams: 2, controllers: ['human', 'human'],
                       entities: [{ b: 'TC', x: 2, y: 2, team: 0 }, { b: 'TC', x: 48, y: 48, team: 1 }].concat(ents) });
        gameStarted = true; gamePaused = false; myTeam = 0;
      };
      const order = (u, t) => execCommand({ kind: 'command', unitIds: [u.id], targetId: t.id,
                                            tileX: Math.round(t.x), tileY: Math.round(t.y) }, 0);

      // 1. foe on an island: close to the shore, hold there, keep the order
      {
        flatScenario([]);
        for (let y = 24; y <= 36; y++) for (let x = 24; x <= 36; x++)
          if (x === 24 || x === 36 || y === 24 || y === 36) { map[y][x].t = TERRAIN.WATER; markMapDirty(x, y); }
        const foe = createUnit('militia', 30, 30, 1);
        const a = createUnit('archer', 30, 45, 0);
        run(900);
        T.ok('island: no approach yet (nothing ordered)', Math.abs(a.y - 45) < 0.5);
        order(a, foe);
        run(900);
        // The moat is 6 tiles out from the foe, so "as close as possible" is a
        // shore tile ~7 away — from 15 at the start, and still out of range.
        const closed = Math.hypot(a.x - foe.x, a.y - foe.y);
        T.ok(`island: archer closed to the shore (d=${closed.toFixed(1)}, want <=7.5)`, closed <= 7.5);
        T.ok('island: keeps the ordered target', a.target === foe.id);
        // and then HOLDS: no twitching between equally-close tiles forever
        const parked = [a.x, a.y];
        run(900);
        T.ok('island: parks and stays put', Math.hypot(a.x - parked[0], a.y - parked[1]) < 0.3);
        // and it shoots the moment the foe comes within range
        foe.x = 30; foe.y = 34.5;
        const hp0 = foe.hp;
        run(300);
        T.ok('island: fires once the foe drifts into range', foe.hp < hp0);
      }

      // 2. archer sealed inside its own pen (small reachable region — the case
      //    where A* finishes the search and reports "no route")
      {
        const pen = [];
        for (let y = 40; y <= 50; y++) for (let x = 25; x <= 35; x++)
          if (x === 25 || x === 35 || y === 40 || y === 50) pen.push({ b: 'SWALL', x, y, team: 0 });
        flatScenario(pen);
        const foe = createUnit('militia', 30, 20, 1);
        const a = createUnit('archer', 30, 48, 0);
        order(a, foe);
        run(900);
        T.ok(`sealed pen: archer walks to the wall (y=${a.y.toFixed(1)}, want <=42)`, a.y <= 42);
      }

      // 3. a plain MOVE order out of a sealed pen: walk to the wall, park, and
      //    retire the order (same AoE2 rule as the attack order above)
      {
        const pen = [];
        for (let y = 40; y <= 50; y++) for (let x = 25; x <= 35; x++)
          if (x === 25 || x === 35 || y === 40 || y === 50) pen.push({ b: 'SWALL', x, y, team: 0 });
        flatScenario(pen);
        const squad = [];
        for (let i = 0; i < 6; i++) squad.push(createUnit('militia', 28 + i, 48, 0));
        execCommand({ kind: 'command', unitIds: squad.map(u => u.id), tileX: 30, tileY: 20 }, 0);
        run(900);
        const atWall = squad.filter(u => u.y <= 43).length;
        T.ok(`sealed pen move: squad walks to the wall (${atWall}/6 within 3 tiles of it)`, atWall === 6);
        T.ok('sealed pen move: order retired, nobody still churning', squad.every(u => !u.order && u.path.length === 0));
        const parked = squad.map(u => [u.x, u.y]);
        run(600);
        T.ok('sealed pen move: they stay put',
             squad.every((u, i) => Math.hypot(u.x - parked[i][0], u.y - parked[i][1]) < 0.3));
        // the same order with a hole in the pen still walks all the way out
        const gap = entities.find(e => e.btype === 'SWALL' && e.x === 30 && e.y === 40);
        gap.hp = 0; handleDeath(gap, 1);
        const runner = createUnit('militia', 30, 48, 0);
        execCommand({ kind: 'command', unitIds: [runner.id], tileX: 30, tileY: 20 }, 0);
        run(1200);
        T.ok(`pen with a hole: walks out to the goal (y=${runner.y.toFixed(1)})`, runner.y <= 22);
      }

      // 4. shooting a BUILDING from inside your own wall box (the user's save):
      //    the firing tile exists only under footprint geometry — measuring range
      //    to the mill's origin tile hides it and the archer parks a tile short.
      {
        const box = [];
        for (let y = 38; y <= 43; y++) for (let x = 36; x <= 41; x++)
          if (x === 36 || x === 41 || y === 38 || y === 43) box.push({ b: 'WALL', x, y, team: 0 });
        flatScenario(box.concat([{ b: 'MILL', x: 31, y: 42, team: 1 }]));
        const a = createUnit('archer', 40, 40, 0);
        const mill = entities.find(e => e.btype === 'MILL');
        const hp0 = mill.hp;
        order(a, mill);
        run(1200);
        T.ok(`boxed archer walks to the near wall (${a.x.toFixed(0)},${a.y.toFixed(0)})`, a.x <= 37.5);
        T.ok(`boxed archer shoots the mill over the wall (hp ${hp0}->${mill.hp})`, mill.hp < hp0);
        // Every shot must coincide with the DRAW ANIMATION: the render gate and
        // the sim gate are one predicate (inWeaponRange), and this is the
        // geometry that caught them drifting — damage landing in total silence.
        let shots = 0, silent = 0;
        for (let i = 0; i < 600; i++) {
          const cd = a.atkCooldown;
          update();
          if (a.atkCooldown > cd) { shots++; if (!inActionRange(a)) silent++; }
        }
        T.ok(`every shot plays the attack animation (${shots} shots, ${silent} silent)`, shots > 0 && silent === 0);
      }

      // 5. AUTO attack/defense from inside the box — no order at all. Acquiring
      //    asks "can I reach a firing tile", not "can I walk onto its tile", so
      //    a boxed archer repositions to shoot a raider it could never reach.
      {
        const box = [];
        for (let y = 38; y <= 43; y++) for (let x = 36; x <= 41; x++)
          if (x === 36 || x === 41 || y === 38 || y === 43) box.push({ b: 'WALL', x, y, team: 0 });
        for (const [stance, wantMove] of [['aggressive', true], ['defensive', true], ['standground', false]]) {
          flatScenario(box);
          const a = createUnit('archer', 40, 40, 0); a.stance = stance;
          const foe = createUnit('militia', 34, 40, 1); foe.stance = 'standground';
          run(600);
          const moved = Math.hypot(a.x - 40, a.y - 40);
          if (wantMove) {
            T.ok(`${stance}: boxed archer repositions and engages unordered (moved ${moved.toFixed(1)}, foe ${foe.hp}/${foe.maxHp})`,
                 moved > 0.5 && foe.hp < foe.maxHp);
          } else {
            // Stand Ground never repositions — it only fires at what is already
            // in range. Pinning it here so the acquire change can't erode it.
            T.ok(`${stance}: holds position (moved ${moved.toFixed(1)})`, moved < 0.3);
          }
        }
      }

      // 6. control: a REACHABLE foe is still closed on and engaged
      {
        flatScenario([]);
        const foe = createUnit('militia', 30, 30, 1); foe.stance = 'standground';
        const a = createUnit('archer', 30, 45, 0);
        order(a, foe);
        run(600);
        T.ok('reachable foe: closed to firing range', distToTarget(a, foe) <= UNITS.archer.range + 0.5);
        T.ok('reachable foe: taking damage', foe.hp < foe.maxHp);
      }
      return T;
    })),

    // ------------------------------------------------- AI reaction time
    // The AI notices an attack after a human reaction time in REAL seconds (aiReactTicks): its town raises no alarm
    // (bell or militia) before then, does after, and at 4x the wait is 4x the ticks of 1x — no twitchier at speed.
    'ai-reaction-time': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      const sp = GAME_SPEED;
      GAME_SPEED = 1; const r1 = aiReactTicks(1); GAME_SPEED = 4; const r4 = aiReactTicks(1); GAME_SPEED = sp;
      loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [1, 1],
        entities: [ { b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 40, y: 40, team: 1 },
          { u: 'villager', x: 38, y: 42, team: 1 }, { u: 'knight', x: 37, y: 42, team: 0 } ] });
      gameStarted = true; gamePaused = false;
      T.ok('reaction scales with game speed (4x = 4 x 1x ticks)', r4 === 4 * r1 && r1 > 0);
      const ai = AI_STATES[1], alarm = () => !!window.bellRinging[1] || (ai.militiaUntil || 0) > tick;
      let hitAt = null;
      for (let i = 0; i < T30(600) && hitAt == null; i++) { update(); const h = lastTeamHit[1]; if (h && h.coreTick != null) hitAt = h.coreTick; }
      const react = aiReactTicks(1);
      let early = false;
      while (tick < hitAt + react - 1) { update(); early = early || alarm(); }
      T.ok('no alarm before the reaction time', hitAt != null && !early);
      for (let i = 0; i < T30(120) && !alarm(); i++) update();
      T.ok('alarm once the reaction time has passed', alarm());
      return T;
    })),

    // ------------------------------------------------- AI hands
    // The AI gives no more orders than a person: `apm` a REAL minute at every game speed, a few at once; one click's
    // worth (same key, same tick) is one order; the last hands are kept for the fight.
    'ai-follies-2': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      // a scout in a corner past an enemy Town Center: once it has seen it, it does not set off through it again and again
      loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1], entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 }] });
      window.fogDisabled = false; const foeTC = entities.find(e => e.btype === 'TC' && e.team === 1), sc = createUnit('scout', 52, 60, 0); issueOrder(sc, { kind: 'scout' });
      let turns = 0, was = 0; const hp = sc.hp, c = footprintCenter(foeTC), T0 = tick;
      for (let i = 0; i < 6000 && sc.hp > 0; i++) { update(); const near = Math.max(Math.abs(sc.x - c.x), Math.abs(sc.y - c.y)) <= BLDGS.TC.range + 3.4 ? 1 : 0; if (near && !was) turns++; was = near; }
      T.ok('a scout by an enemy Town Center comes up to its arrows and turns back twice at most in five minutes (' + turns + ' times)', turns <= 2 && sc.hp > 0);
      T.ok('…and remembers it once out of sight', (foeTC.seenBy & 1) === 1);
      // in a pocket between a wood and a dragon's ground: he gets out and scouts on
      { loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1], entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 }] });
        const d = createUnit('dragon', 37, 28, 255); d.homeX = 37; d.homeY = 28; d.awake = false; const s2 = createUnit('scout', 30, 31, 0), M = scoutDanger(s2);
        for (let y = 22; y <= 38; y++) for (let x = 20; x <= 34; x++) if (map[y][x].t !== TERRAIN.GRASS && !M[x + y * MAP]) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; }
        let px = 30; while (M[px + 31 * MAP]) px--; s2.x = px; s2.y = 31; clearUnitPath(s2);
        for (let y = 28; y <= 34; y++) for (let x = px - 4; x < 37; x++) if (!M[x + y * MAP] && !(x === px && y === 31)) { map[y][x].t = TERRAIN.FOREST; map[y][x].res = 100; }
        passabilityChangedAt(0, 0, MAP, MAP); issueOrder(s2, { kind: 'scout' }); let far = 0; for (let i = 0; i < 1200 && s2.hp > 0; i++) { update(); far = Math.max(far, dist(s2, { x: px, y: 31 })); }
        T.ok('a scout in a pocket by a dragon gets out and goes on scouting (' + far.toFixed(0) + ' tiles off)', far > 12); }
      // a player's soldiers walk back after a fight they picked themselves, not after one they were sent into
      { const stage = () => { loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1], entities: [{ b: 'TC', x: 4, y: 4, team: 0 }, { b: 'TC', x: 50, y: 50, team: 1 }] });
          for (let y = 18; y <= 42; y++) for (let x = 14; x <= 46; x++) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; } passabilityChangedAt(0, 0, MAP, MAP); for (let i = entities.length - 1; i >= 0; i--) if (entities[i].team === GAIA_TEAM) entities.splice(i, 1); entitiesById.clear(); entities.forEach(e => entitiesById.set(e.id, e)); };
        const chase = (order, stance) => { stage(); const s = createUnit('archer', 20, 30, 0), v = createUnit('villager', 26, 30, 1); s.hp = s.maxHp = 500; s.stance = stance; v.hp = v.maxHp = 200; issueMoveOrder(v, 40, 30); if (order) assignAttack(s, v); let far = 0; for (let i = 0; i < 2400 && !gameOver; i++) { update(); far = Math.max(far, s.x - 20); if (v.hp > 0 && i > 200) { v.hp = 0; handleDeath(v, 0); } } return { s, far, end: Math.abs(s.x - 20) + Math.abs(s.y - 30) }; };
        const own = chase(false, 'defensive'), sent = chase(true, 'defensive'), free = chase(false, 'aggressive');
        T.ok('a defensive soldier who ran after a raider walks back to where it stood (' + own.far.toFixed(0) + ' tiles out, ends ' + own.end.toFixed(1) + ' off)', own.far > 3 && own.end <= 2 && !own.s.stray);
        T.ok('…an aggressive one stays where the chase ended (' + free.end.toFixed(1) + ')', free.end > 3);
        T.ok('…one ordered to attack stays where the fight ended (' + sent.end.toFixed(1) + ')', sent.end > 3);
        stage(); const s = createUnit('spearman', 20, 30, 0), far = createUnit('militia', 25, 30, 1); s.hp = s.maxHp = 500; s.stance = 'defensive'; s.stray = { x: 34, y: 30 }; pathUnitTo(s, 34, 30); for (let i = 0; i < 5; i++) update();
        damageEntity(far, s); T.ok('…hit on its way back, it turns to fight', s.target === far.id);
        issueMoveOrder(s, 20, 34); T.ok('…a new order ends the walk back', !s.stray);
        const h = simChecksum(); s.stray = { x: 3, y: 3 }; T.ok('…and it is hashed', simChecksum() !== h);
      { stage(); const s = createUnit('spearman', 14, 40, 0), v = createUnit('militia', 18, 40, 1); s.hp = s.maxHp = v.hp = v.maxHp = 5000; v.stance = 'passive';
        for (let i = 0; i < 40 && !s.target; i++) update(); const took = s.target === v.id; let far = 0; const lap = [[44, 40], [44, 20], [16, 20], [16, 38]];
        for (let i = 0, k = 0; i < 3000 && s.target; i++) { if (!v.path.length) { const p = lap[k++ % 4]; issueMoveOrder(v, p[0], p[1]); } update(); far = Math.max(far, dist(s, { x: 14, y: 40 })); }
        T.ok('one runaway does not draw a soldier across the map (' + far.toFixed(0) + ' tiles)', took && !s.target && far > 10 && far < 20);
        // (a second runaway passing where the first chase was given up draws it no farther)
        s.x = 31; s.y = 40; clearUnitPath(s); s.stray = { x: 14, y: 40 }; const w = createUnit('militia', 35, 40, 1); w.hp = w.maxHp = 5000; w.stance = 'passive'; v.x = 14; v.y = 20; clearUnitPath(v); v.order = null; issueMoveOrder(w, 46, 40); let on = 0; for (let i = 0; i < 300; i++) { update(); on = Math.max(on, dist(s, { x: 31, y: 40 })); }
        T.ok('…nor does the next one, from where the first was given up (' + on.toFixed(1) + ')', on < 3); s.stray = undefined;
        assignAttack(s, v); for (let i = 0; i < 100; i++) update(); T.ok('…but one ordered after it keeps at it', s.target === v.id); }
      // a farmer waiting on a dry farm: replanted, it works it again
      { stage(); const f = createBuilding('FARM', 24, 30, 0); f.complete = true; f.exhausted = true; const u = createUnit('villager', 24, 30, 0); u.idleFarm = f.id; for (let i = 0; i < 20; i++) update(); const waits = !u.task && u.idleFarm === f.id;
        resourceStore(0).wood = 500; execCommand({ kind: 'reactivate-farm', bldgId: f.id, team: 0 }, 0); for (let i = 0; i < 20; i++) update(); T.ok('a farmer waiting on a dry farm works it again once replanted', waits && u.task === 'farm' && u.gatherX === f.x); }
      }
      // Easy: no Castle, no stone walls
      T.ok('Easy builds no Castle and no stone walls', !AI_LEVELS.easy.stoneForts && AI_LEVELS.standard.stoneForts && AI_LEVELS.hard.stoneForts);
      // a beaten AI resigns; one left alone rebuilds; one with an ally fights on
      { const stage = (foes, vils, seats = ['human', 'ai:easy'], alliances, foeY = 49) => { loadScenario({ map: 'small', seed: 15, numTeams: seats.length, controllers: seats, alliances, ages: seats.map(() => 1), entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'HOUSE', x: 40, y: 46, team: 1 }, ...(seats[2] ? [{ b: 'TC', x: 44, y: 8, team: 2 }] : [])] });
          for (let i = 0; i < vils; i++) createUnit('villager', 38 + i % 6, 40 + Math.floor(i / 6), 1); for (let i = 0; i < foes; i++) { const m = createUnit('militia', 36 + i % 6, foeY, 0); m.stance = 'passive'; m.hp = m.maxHp = 9999; } fogDisabled = false; };
        const run = (n, bank = 0) => { for (let i = 0; i < n && !defeatedTeams[1]; i++) { const st = resourceStore(1); st.gold = 0; st.wood = st.stone = bank; update(); } return !!defeatedTeams[1]; }, wait = AI_RESIGN_SEC * TPS * GAME_SPEED;
        stage(12, 14); const soon = run(wait - 100), then = run(wait + 1500); T.ok('its town lost and an army in it, the AI resigns, after a moment', !soon && then && gameOver && won);
        stage(12, 14); createUnit('villager', 10, 40, 1); { const b = createBuilding('HOUSE', 12, 44, 1, true); T.ok('…but not with the price of a new Town Center and quiet ground for it: it builds', !run(wait + 1500, 400) && !!b && entities.some(e => e.btype === 'TC' && e.team === 1)); }
        stage(12, 14); T.ok('…with the price and the army all over its town, it resigns', run(wait + 1500, 400));
        stage(12, 14, undefined, undefined, 35); T.ok('…and with that army ten tiles off', run(wait + 1500, 400));
        stage(0, 14); T.ok('…left alone it does not', !run(wait * 2 + 1500));
        stage(12, 3, ['human', 'ai:easy', 'ai:easy'], [0, 1, 1]); T.ok('…nor with an ally still in the match', !run(wait + 1500));
        stage(0, 3); T.ok('…with next to nobody left it does, unseen', run(wait + 1500));
        const ai = AI_STATES[1], h = simChecksum(); ai.beatenSince = 7; T.ok('…and its patience is hashed', simChecksum() !== h); }
      // an AI squad marches as one body, the ram among it
      { loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [2, 2], entities: [{ b: 'TC', x: 4, y: 50, team: 0 }, { b: 'TC', x: 50, y: 4, team: 1 }] });
        for (let y = 12; y <= 44; y++) for (let x = 8; x <= 50; x++) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; } passabilityChangedAt(0, 0, MAP, MAP); for (const b of entities) if (b.team === GAIA_TEAM && b.type === 'unit' && !['sheep'].includes(b.utype)) { b.x = b.homeX = 2; b.y = b.homeY = 2; }
        const ai = AI_STATES[1], sq = [...['knight', 'archer', 'spearman', 'militia', 'archer', 'ram']].map((t, i) => createUnit(t, 40 + (i * 5) % 9, 14 + (i * 7) % 8, 1));
        ai.squad = { state: SQ_MARCH, x: 14, y: 40, raid: 0, power: 0, since: ai.tick, best: null, ids: [] }; aiSquadJoin(ai, sq, { x: 14, y: 40 }); let worst = 0;
        for (let i = 0; i < 700; i++) { for (const u of sq) if (u.path.length === 0 && !u.order) break; ai.tick = 0; update(); if (i === 500) worst = Math.max(...sq.filter(u => !u.garrisonedIn).map(u => dist(u, sq[5]))); }
        T.ok('an AI squad stays round its ram on the march (' + worst.toFixed(1) + ' tiles at most)', worst > 0 && worst < 6); }
      // the squad at the enemy town, reinforcements leaving home: they come as one body, none sent on ahead
      { loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [2, 2], entities: [{ b: 'TC', x: 6, y: 48, team: 0 }, { b: 'HOUSE', x: 12, y: 46, team: 0 }, { b: 'TC', x: 50, y: 4, team: 1 }] });
        for (let y = 8; y <= 52; y++) for (let x = 10; x <= 50; x++) if (!map[y][x].occupied) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; } passabilityChangedAt(0, 0, MAP, MAP); for (const b of entities) if (b.team === GAIA_TEAM && b.type === 'unit' && b.utype !== 'sheep') { b.x = b.homeX = 2; b.y = b.homeY = 2; }
        const ai = AI_STATES[1], there = createUnit('militia', 14, 44, 1), go = [['trebuchet', 44, 12], ['militia', 47, 10], ['militia', 48, 14], ['spearman', 45, 9]].map(([t, x, y]) => createUnit(t, x, y, 1)); there.hp = there.maxHp = 9999;
        ai.squad = { state: SQ_ATTACK, x: 8, y: 50, raid: 0, power: 1, since: ai.tick, best: null, ids: [there.id] }; aiSquadJoin(ai, go, { x: 8, y: 50 }); let worst = 0;
        for (let i = 0; i < 700; i++) { if (i % 20 === 0) { ai.handsBusy = 0; if (ai.squad) aiFieldSquad(ai, entities.find(b => b.btype === 'TC' && b.team === 1), aiProfileFor(1), false); } ai.tick = 0; update(); if (i > 200) worst = Math.max(worst, ...go.map(u => dist(u, go[0]))); }
        T.ok('reinforcements keep together on the way (' + worst.toFixed(1) + ' tiles at most, ' + dist(go[0], { x: 44, y: 12 }).toFixed(0) + ' walked)', worst < 7 && dist(go[0], { x: 44, y: 12 }) > 8); }
      // no work beside an enemy army it sees
      { loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [2, 2], entities: [{ b: 'TC', x: 6, y: 48, team: 0 }, { b: 'TC', x: 40, y: 10, team: 1 }] });
        const at = { x: 38, y: 18 }, was = aiVillagerSafeAt(1, at.x, at.y); createUnit('militia', 38, 20, 0); update(); const one = aiVillagerSafeAt(1, at.x, at.y); createUnit('militia', 39, 20, 0); createUnit('militia', 37, 20, 0); update();
        T.ok('the AI sends nobody to work beside an army it sees, one raider aside', was && one && !aiVillagerSafeAt(1, at.x, at.y)); }
      // a player's army past a lair they know: not only its leader keeps off it
      { loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'human'], ages: [1, 1], entities: [{ b: 'TC', x: 4, y: 50, team: 0 }, { b: 'TC', x: 50, y: 2, team: 1 }] });
        for (let i = entities.length - 1; i >= 0; i--) if (entities[i].team === GAIA_TEAM) { entitiesById.delete(entities[i].id); entities.splice(i, 1); }
        for (let y = 8; y <= 50; y++) for (let x = 8; x <= 50; x++) if (!map[y][x].occupied) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; } passabilityChangedAt(0, 0, MAP, MAP);
        const d = createUnit('dragon', 30, 30, 255); d.homeX = 30; d.homeY = 30; d.awake = false; let inside = 0, all = 0, lost = 0, there = 0, M = null;
        for (const [fx, fy, tx, ty] of [[12, 42, 45, 16], [12, 26, 48, 38], [30, 46, 27, 12]]) { const sq = []; for (let i = 0; i < 35; i++) sq.push(createUnit(['militia', 'archer', 'militia', 'ram'][i % 9 === 8 ? 3 : i % 3], fx - 3 + i % 6, fy - 3 + Math.floor(i / 6), 0));
          M = shunnedGround(sq[0]); execCommand({ kind: 'command', unitIds: sq.map(u => u.id), tileX: tx, tileY: ty, team: 0 }, 0);
          for (let i = 0; i < 2600; i++) { update(); for (const u of sq) if (u.hp > 0) { all++; if (M && M[Math.round(u.x) + Math.round(u.y) * MAP]) inside++; } }
          lost += sq.filter(u => u.hp <= 0).length; there += sq.filter(u => u.hp > 0 && dist(u, { x: tx, y: ty }) < 11).length; for (const u of sq) if (u.hp > 0) { u.hp = 0; handleDeath(u, 1); } d.x = 30; d.y = 30; d.awake = false; }
        T.ok('an army marches round a known lair, flanks and all (' + lost + ' of 105 lost, ' + there + ' there, ' + (100 * inside / all).toFixed(1) + '% of their steps inside)', !!M && lost === 0 && inside / all < 0.01 && there >= 95); }
      // the edge of its range, between two tiles: the search said "there", the weapon "too far", and it stood for good
      for (const [who, team] of [['trebuchet', 0], ['trebuchet', 1], ['archer', 0], ['archer', 1]]) { loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai'], ages: [2, 2], entities: [{ b: 'TC', x: 4, y: 4, team }, { b: 'TC', x: 50, y: 4, team: 1 - team }, { b: 'BARRACKS', x: 17, y: 43, team: 1 - team }] });
        for (let y = 25; y <= 55; y++) for (let x = 8; x <= 45; x++) if (!map[y][x].occupied) { map[y][x].t = TERRAIN.GRASS; map[y][x].res = 0; } passabilityChangedAt(0, 0, MAP, MAP);
        const e = createUnit(who, 30, 37, team), b = entities.find(q => q.btype === 'BARRACKS'), reach = (e.range || 0) + 0.5; let found = false;
        for (let x = 19; x < 40 && !found; x++) for (let y = 30; y < 43 && !found; y++) for (const [fx, fy] of [[0.12, -0.49], [0.45, -0.45], [0.49, 0]]) { const d = edgeDistToBuilding(x, y, b), f = edgeDistToBuilding(x + fx, y + fy, b); if (d <= reach && f > reach && Math.round(x + fx) === x && Math.round(y + fy) === y) { e.x = x + fx; e.y = y + fy; found = true; break; } }
        const hp = b.hp; assignAttack(e, b); for (let i = 0; i < T30(900) && b.hp === hp; i++) update();
        T.ok(who + ' of a ' + (team ? 'computer' : 'player') + ' on the edge of its range steps up and shoots', found && b.hp < hp); }
      // an army among its farms: no farming there, and no fishing fleet while the war lasts
      { loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai'], ages: [2, 2], entities: [{ b: 'TC', x: 50, y: 4, team: 0 }, { b: 'TC', x: 26, y: 26, team: 1 }, { b: 'FARM', x: 31, y: 27, team: 1 }, { u: 'villager', x: 30, y: 30, team: 1 }] });
        const f = entities.find(e => e.btype === 'FARM'), v = entities.find(e => e.utype === 'villager' && e.team === 1); update();
        T.ok('its farm is open in peace', canGatherTile(v, TERRAIN.FARM, f.x, f.y));
        const A = []; for (let i = 0; i < 8; i++) { const q = createUnit('archer', 33 + i % 4, 30 + (i >> 2), 0); q.stance = 'passive'; A.push(q); } for (let i = 0; i < 3; i++) update();
        T.ok('…and shut while an army stands by it', !canGatherTile(v, TERRAIN.FARM, f.x, f.y));
        for (const q of A) { q.x = 4; q.y = 50; } update(); T.ok('…and open again once it has gone', canGatherTile(v, TERRAIN.FARM, f.x, f.y)); }
      // the squad out, a new trebuchet at home: it waits for an escort, then goes with it
      { loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [2, 2], entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 44, y: 44, team: 1 }] });
        const ai = AI_STATES[1], prof = { ...aiProfileFor(1), armyReserve: 0, commitPercent: 100, waveCap: 20 }, inField = createUnit('militia', 20, 20, 1), treb = createUnit('trebuchet', 40, 42, 1);
        ai.squad = { state: SQ_MARCH, x: 10, y: 10, raid: 0, power: 1, since: ai.tick, best: null, ids: [inField.id] }; ai.handsBusy = 0;
        aiReinforceSquad(ai, [treb], prof, false); T.ok('a new trebuchet does not set off alone after the army', !ai.squad.ids.includes(treb.id));
        const foot = []; for (let i = 0; i < AI_FEUDAL_RAID_MIN; i++) foot.push(createUnit('militia', 41 + i, 42, 1));
        aiReinforceSquad(ai, [treb, ...foot], prof, false); T.ok('…with an escort it does', [treb, ...foot].every(u => ai.squad.ids.includes(u.id))); }
      // the AI's Town Center razed, the enemy army still standing there: no new one is founded amid it, but elsewhere it is
      loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai:easy'], ages: [2, 2],
        entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'HOUSE', x: 44, y: 44, team: 1 }, { b: 'HOUSE', x: 24, y: 50, team: 1 }] });
      const ai = AI_STATES[1], rs = resourceStore(1); Object.assign(rs, { food: 500, wood: 900, gold: 300, stone: 900 });
      const vs = [0, 1, 2].map(i => createUnit('villager', 26 + i, 48, 1)), army = [0, 1, 2, 3].map(i => createUnit('militia', 42 + i, 48, 0)); for (const u of army) u.stance = 'passive';
      const lost = () => entities.filter(e => e.btype === 'TC' && e.team === 1);
      for (let i = 0; i < 900 && !lost().length; i++) { ai.handsBusy = 0; update(); }
      T.ok('its Town Center lost, it founds the next one by its house, clear of the enemy army', lost().length === 1 && army.every(u => dist(u, footprintCenter(lost()[0])) > AI_ZONE_CLEAR_R));
      for (const b of lost()) { b.hp = 0; handleDeath(b, 0); } for (const u of [0, 1, 2, 3]) { const m = createUnit('militia', 23 + u, 53, 0); m.stance = 'passive'; } rs.wood = rs.stone = 900;
      for (let i = 0; i < 400; i++) { ai.handsBusy = 0; for (const v of vs) v.hp = v.maxHp; update(); }
      T.ok('…and with soldiers by every building of its own it waits', lost().length === 0);
      // raided without end, its hands full of the fight: those standing idle get an order all the same, once they have waited
      loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai:standard'], ages: [2, 2], entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 44, y: 44, team: 1 }] });
      const a2 = AI_STATES[1], idle = [0, 1, 2].map(i => createUnit('villager', 42, 49 + i, 1)), far = createUnit('villager', 52, 44, 1), H = aiHandTicks(1);
      const all = [...idle, far], busy = v => !!(v.task || v.target || v.path.length), ask = (b, waited) => { for (const v of all) { v.task = null; v.target = null; clearUnitPath(v); } _handKeys.clear(); a2.handsBusy = tick + b * H; a2.handWait.fill(0); if (waited) a2.handWait[HAND.KEEP] = tick - waited * H; assignAIVillagers(a2, all, aiProfileFor(1)); return all.filter(busy).length; };
      T.ok('hands full of the fight: the idle wait', ask(4.5, 0) === 0);
      const n1 = ask(4.5, 3 * AI_HAND_WAIT); T.ok('…but not for good: one group of them is sent to work, then the next waits its turn (' + n1 + ')', n1 > 0 && n1 < 4);
      return T;
    })),
    'ai-hands': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T, sp = GAME_SPEED, t0 = tick;
      loadScenario({ map: 'small', seed: 15, numTeams: 2, controllers: ['human', 'ai:hard'], ages: [2, 2],
        entities: [{ b: 'TC', x: 8, y: 8, team: 0 }, { b: 'TC', x: 40, y: 40, team: 1 }] });
      const ai = AI_STATES[1], apm = aiProfileFor(1).apm, given = [], every = [], fresh = b => { ai.handsBusy = b; ai.handWait.fill(0); _handKeys.clear(); };
      for (const v of [1, 2, 4]) {
        GAME_SPEED = v; fresh(0); let n = 0, most = 0; const start = tick;
        for (; tick < start + 60 * TPS * v; tick++) { _handKeys.clear(); let k = 0; while (k < 50 && aiHand(ai, 'o' + k, HAND.LIFE)) k++; n += k; most = Math.max(most, k); }
        given.push(n); T.ok('at ' + v + 'x: about apm orders a real minute, a few at once', n >= apm && n <= apm + AI_HANDS && most === AI_HANDS, n + ' / ' + most);
        every.push(aiPace(T30(120)));
      }
      T.ok('planning keeps one real-time pace at every speed', every[1] === 2 * every[0] && every[2] === 4 * every[0]);
      GAME_SPEED = sp; tick = t0; fresh(0);
      let row = 0; for (let i = 0; i < 20; i++) if (aiHand(ai, 'same', HAND.FIGHT)) row++;
      T.ok('one order for a whole group is one order', row === 20 && ai.handsBusy === tick + aiHandTicks(1));
      const room = rank => { fresh(0); let k = 0; while (k < 50 && aiHand(ai, 'c' + k, rank)) k++; return k; };
      T.ok('the more it matters, the more orders at once', [HAND.LIFE, HAND.FIGHT, HAND.KEEP, HAND.GROW, HAND.TIDY].map(room).join() === '6,5,4,3,2');
      // a fight that takes every hand it can get, minute after minute: each lesser rank still has its turn, the greater sooner; the pace holds
      { fresh(0); const got = [0, 0, 0, 0, 0], first = [0, 0, 0, 0, 0], H = aiHandTicks(1), start = tick;
        for (; tick < start + 100 * H; tick++) { _handKeys.clear(); for (let k = 0; k < 9 && aiHand(ai, 'f' + k, HAND.LIFE); k++) got[0]++;
          for (const q of [HAND.TIDY, HAND.GROW, HAND.KEEP]) if (aiHand(ai, 'q' + q, q)) { got[q]++; if (!first[q]) first[q] = tick - start; } }
        T.ok('every rank has its turn in the longest fight, the greater the sooner (' + got + ')', got[2] >= 3 && got[4] >= 1 && first[2] < first[3] && first[3] < first[4] && got[0] > 50);
        T.ok('…at no more orders in all', got.reduce((a, b) => a + b) <= 100 + AI_HANDS + 1); tick = t0; }
      const h = simChecksum(); ai.handsBusy++; T.ok('the hands are hashed', simChecksum() !== h); ai.handsBusy--; fresh(0); const h2 = simChecksum(); ai.handWait[2] = 7; T.ok('…and what waits', simChecksum() !== h2);
      // no hand free: the town places nothing, trains nothing; a hand free: it does
      Object.assign(resourceStore(1), { food: 2000, wood: 2000, gold: 2000, stone: 2000 });
      const tc = teamTC(1), prof = aiProfileFor(1), vils = [0, 1, 2].map(i => createUnit('villager', 38, 36 + i, 1)), n0 = entities.length;
      const pos = findAIBuildSpot(ai, tc, 'HOUSE');
      fresh(tick + 99999); queueAIVillagers(ai, tc, vils, prof); placeAIBuilding(ai, 'HOUSE', pos.x, pos.y);
      T.ok('hands full: no order is given', !tc.queue.length && entities.length === n0);
      fresh(0); queueAIVillagers(ai, tc, vils, prof); placeAIBuilding(ai, 'HOUSE', pos.x, pos.y);
      T.ok('hands free: they are', tc.queue.length > 0 && entities.length === n0 + 1);
      return T;
    })),

    // ------------------------------------------- hauler off its tile centre
    // A hauler nudged off its tile's centre, diagonal to the TC's corner: its rounded tile touches the TC (the path
    // search finds it already there) but where it stands it isn't in contact — it froze forever holding its load
    // (the player's save, 2026-11-25). It must step onto its tile and drop.
    'dropoff-off-centre': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({ map: 'medium', seed: 9, numTeams: 2, controllers: ['human', 'human'],
        entities: [ { b: 'TC', x: 10, y: 10, team: 0 }, { b: 'TC', x: 80, y: 80, team: 1 } ] });
      gameStarted = true; gamePaused = false; myTeam = 0;
      const v = createUnit('villager', 14, 14, 0);
      v.x = v.fromX = 14.48; v.y = v.fromY = 14.48;   // (nudged half a tile off its centre, out from the TC's corner)
      v.carrying = 10; v.carryType = 'food'; v.task = 'return';
      const food0 = resourceStore(0).food;
      for (let i = 0; i < 200 && v.carrying > 0; i++) update();
      T.ok('off-centre hauler drops its load', v.carrying === 0 && resourceStore(0).food === food0 + 10);
      return T;
    })),

    // ------------------------------------------------------- stance matrix
    // THE disposition contract, one section per stance, driven through the
    // REAL command pipeline (execCommand) — never raw field pokes. Guards
    // against the class of bug where implicit posture systems (guard posts,
    // anchors, leashes) fight the stance the player actually picked.
    'stance-matrix': (page) => withPage(browser, port, '/tools/sim.html', p => p.evaluate(() => {
      const T = window.__T;
      loadScenario({
        map: 'medium', seed: 9, numTeams: 2, controllers: ['human', 'human'],
        entities: [
          { b: 'TC', x: 4, y: 4, team: 0 },
          { b: 'TC', x: 80, y: 80, team: 1 },
        ],
      });
      gameStarted = true; gamePaused = false; myTeam = 0;
      const mk = (ut, x, y, team) => createUnit(ut, x, y, team);
      const order = (kind, u, extra) => execCommand(Object.assign({ kind, unitIds: [u.id] }, extra), u.team);
      const run = (n) => { for (let i = 0; i < n; i++) update(); };

      // AGGRESSIVE: acquires within 8, chases freely, holds ground where the
      // fight ends — no post, no walk-home (the reported bug).
      {
        const m = mk('knight', 30, 30, 0);
        order('command', m, { tileX: 30, tileY: 30 }); run(10); // ordered here: anchor=here
        const foe = mk('militia', 36, 30, 1);
        run(300);
        T.ok('aggressive: acquired within 8', foe.hp <= 0);
        const endX = m.x;
        run(400);
        T.ok('aggressive: no post planted by orders', m.guardX == null);
        T.ok('aggressive: holds ground after the kill (no walk-home)', Math.abs(m.x - endX) < 2);
        m.hp = 0; handleDeath(m, 1);
      }

      // DEFENSIVE: leashes to its anchor — chases, gets reeled back inside
      // ~6 tiles of the ordered spot, never marches across the map.
      {
        const d = mk('knight', 30, 50, 0);
        order('set-stance', d, { stance: 'defensive' });
        order('command', d, { tileX: 30, tileY: 50 }); run(10);
        const bait = mk('scout', 35, 50, 1); // faster than the knight: an endless chase if unleashed
        bait.stance = 'passive';
        pathUnitTo(bait, 75, 50); // flees across the map
        run(900);
        T.ok('defensive: leashed near its anchor', Math.hypot(d.x - 30, d.y - 50) < 10);
        bait.hp = 0; handleDeath(bait, 0); d.hp = 0; handleDeath(d, 1);
      }

      // STANDGROUND: never moves to fight; no acquire→drop churn when shot
      // from beyond its reach.
      {
        const sg = mk('militia', 30, 70, 0);
        order('set-stance', sg, { stance: 'standground' });
        const archerFoe = mk('archer', 36, 70, 1); // shoots from range 4+, militia reach 1.5
        archerFoe.stance = 'standground'; // keep it parked
        run(200);
        T.ok('standground: does not chase its shooter', Math.hypot(sg.x - 30, sg.y - 70) < 1.5);
        T.ok('standground: no target churn at unreachable shooter', sg.target == null);
        archerFoe.hp = 0; handleDeath(archerFoe, 0); sg.hp = 0; handleDeath(sg, 1);
      }

      // PASSIVE: never auto-engages or retaliates — but an EXPLICIT attack
      // order is still obeyed (AoE2), and a Guard order un-passives.
      {
        const pv = mk('knight', 50, 30, 0);
        order('set-stance', pv, { stance: 'passive' });
        const poker = mk('militia', 52, 30, 1);
        run(150);
        T.ok('passive: no auto-acquire, no retaliation', pv.target == null && poker.hp > 0);
        order('command', pv, { targetId: poker.id, tileX: 52, tileY: 30 });
        run(300);
        T.ok('passive: explicit attack order still obeyed', poker.hp <= 0);
        order('set-stance', pv, { stance: 'passive' });
        order('guard', pv, { x: 50, y: 30 });
        T.ok('guard order un-passives (no inert guards)', pv.stance !== 'passive');
        pv.hp = 0; handleDeath(pv, 1);
      }
      return T;
    })),

    // ------------------------------------------------- Learn to Play: every lesson can be won
    // A naive player bot reads each armed trigger's conditions (js/triggers.js) and acts
    // through real commands: move into areas, place buildings, train, gather, research,
    // attack tagged targets. A lesson that can't be finished this way is a broken lesson.
    'learn-lessons': async () => {
      const dir = path.join(ROOT, 'scenarios/learn');
      const out = { pass: [], fail: [] };
      for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.js')).sort()) {
        const SCENARIOS = {};   // the lesson script registers itself here (js/scenario-ui.js)
        new Function('SCENARIOS', fs.readFileSync(path.join(dir, f), 'utf8'))(SCENARIOS);
        const spec = Object.values(SCENARIOS)[0];
        const r = await withPage(browser, port, '/tools/sim.html', p => p.evaluate((spec) => {
          const T = window.__T;
          loadScenario(spec);
          const st = scenarioState, sc = scenarioScript;
          const cmd = (c) => execCommand(c, 0);
          const mine = (w) => scenarioObjects(w, 0);
          const center = (a) => areaCenter(scenarioArea(a));
          const tc = () => mine('TC')[0];
          const near = (x, y, t) => { let best = null, bd = 1e9;
            for (let yy = 0; yy < MAP; yy++) for (let xx = 0; xx < MAP; xx++) if (map[yy][xx].t === t && map[yy][xx].res > 0) {
              const d = Math.hypot(xx - x, yy - y); if (d < bd) { bd = d; best = { x: xx, y: yy }; } }
            return best; };
          const anchorFor = { LCAMP: TERRAIN.FOREST, MCAMP: TERRAIN.GOLD, MILL: TERRAIN.BERRIES };
          const TERR = { food: TERRAIN.BERRIES, wood: TERRAIN.FOREST, gold: TERRAIN.GOLD, stone: TERRAIN.STONE };
          const TASKOF = { food: 'forage', wood: 'chop', gold: 'mine_gold', stone: 'mine_stone' };
          const build = (bt) => {
            if (scenarioObjects(bt, 0, null, true).length) return;
            const vils = mine('villager').slice(0, 3); if (!vils.length) return;
            // short of its cost: put two villagers on what's missing, as a player would (no one may be idle to send)
            const cost = effectiveBuildCost(bt), short = Object.keys(cost).filter(k => resourceStore(0)[resourceName(k)] < cost[k]).map(resourceName);
            if (short.length) { for (const k of short) { if (mine('villager').some(v => v.task === TASKOF[k])) continue;
              const r = near(tc().x, tc().y, TERR[k]), vs = mine('villager').filter(v => !v.buildTarget).slice(0, 2);
              if (r && vs.length) cmd({ kind: 'command', unitIds: vs.map(v => v.id), tileX: r.x, tileY: r.y }); } return; }
            const t = tc(), res = anchorFor[bt] != null ? near(t.x, t.y, anchorFor[bt]) : null;
            const a = res || { x: t.x + 6, y: t.y - 4 };
            for (let rad = 1; rad < 10; rad++) for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
              if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
              cmd({ kind: 'build-placement', btype: bt, tileX: a.x + dx, tileY: a.y + dy, unitIds: vils.map(v => v.id) });
              if (scenarioObjects(bt, 0, null, true).length) return;
            }
          };
          const gather = (k) => {
            const terr = { food: TERRAIN.BERRIES, wood: TERRAIN.FOREST, gold: TERRAIN.GOLD, stone: TERRAIN.STONE }[k];
            const TASK = { food: 'forage', wood: 'chop', gold: 'mine_gold', stone: 'mine_stone' }[k];
            let idle = mine('villager').filter(v => !v.task && !v.target && !v.buildTarget);
            if (k !== 'food') idle = idle.slice(0, Math.max(0, 3 - mine('villager').filter(v => v.task === TASK).length));
            if (k === 'food') { const sh = entities.find(e => e.utype === 'sheep' || e.utype === 'sheep_carcass');
              if (sh) { cmd({ kind: 'command', unitIds: idle.map(v => v.id), tileX: Math.round(sh.x), tileY: Math.round(sh.y), targetId: sh.id }); return; } }
            const t = near(tc().x, tc().y, terr); if (t) cmd({ kind: 'command', unitIds: idle.map(v => v.id), tileX: t.x, tileY: t.y });
          };
          const trainer = (u) => u === 'villager' ? tc() : mine('BARRACKS')[0];
          const act = () => {
            sc.triggers.forEach((t, i) => {
              if (!st.on[i]) return;
              t.when.forEach((c, k) => {
                if (c.ui != null) cmd({ kind: 'scenario-signal', key: i + '.' + k });
                else if (c.inArea != null) { const m = center(c.inArea);
                  cmd({ kind: 'command', unitIds: mine(c.what || 'unit').filter(u => u.utype !== 'villager' || c.what === 'villager').map(u => u.id), tileX: m.x, tileY: m.y }); }
                else if (c.own != null && BLDGS[c.own]) build(c.own);
                else if (c.own != null && UNITS[c.own]) { const b = trainer(c.own);
                  if (b && b.queue.length < 2 && mine(c.own).length < (c.n || 1)) cmd({ kind: 'train-unit', bldgId: b.id, utype: c.own }); }
                else if (c.res != null) Object.keys(c.res).forEach(gather);
                else if (c.destroyed != null) { const tg = scenarioObjects('#' + c.destroyed, null, null, true)[0];
                  if (tg) cmd({ kind: 'command', unitIds: mine('military').map(u => u.id), tileX: Math.floor(tg.x), tileY: Math.floor(tg.y),
                    targetId: entityVisibleToTeam(tg, 0) || tg.type === 'building' ? tg.id : null }); }   // (an unseen unit: walk toward it)
                else if (c.age != null) { const b = tc(); if (b && !b.research) cmd({ kind: 'research', bldgId: b.id, target: 'age' }); }
                else if (c.tech != null) { const b = entities.find(e => e.team === 0 && e.type === 'building' && (BLDGS[e.btype].researches || []).includes(c.tech));
                  if (b && !b.research) cmd({ kind: 'research', bldgId: b.id, target: c.tech }); }
              });
            });
          };
          // Idle villagers keep gathering food/wood like a player would.
          for (let n = 0; n < 200 && !gameOver; n++) {
            act();
            mine('villager').filter(v => !v.task && !v.target && !v.buildTarget).forEach((v, j) => gather(j % 2 ? 'wood' : 'food'));
            for (let i = 0; i < 150 && !gameOver; i++) update();
          }
          const dbg = JSON.stringify(resources[0]) + ' ' + mine('military').map(u => u.utype[0] + Math.round(u.x) + ',' + Math.round(u.y) + 't' + u.target + 'p' + u.path.length).join(' ') + ' | ' + entities.filter(e => e.team === 1).map(e => (e.utype || e.btype) + Math.round(e.x) + ',' + Math.round(e.y)).join(' ') + ' ' + mine('villager').map(v => (v.task || '-') + (v.buildTarget ? 'B' : '')).join(',') + ' ' + entities.filter(e => e.team === 0 && e.type === 'building').map(e => e.btype + (e.complete ? '' : '*')).join(',');
          T.ok(spec.title + ': won (step ' + st.fired.join('') + ', tick ' + tick + ') ' + (gameOver && won ? '' : dbg), gameOver && won);
          T.ok(spec.title + ': every objective shown was completed', Object.keys(st.obj).every(k => st.obj[k] === 2));
          return T;
        }, spec));
        out.pass.push(...r.pass); out.fail.push(...r.fail);
      }
      return out;
    },
  };

  for (const [name, run] of Object.entries(sections)) {
    if (only && !name.includes(only)) continue;
    try {
      report(name, await run());
    } catch (err) {
      console.log(`FAIL  [${name}] harness error: ${err.message}`);
      results.push(false);
    }
  }

  await browser.close(); srv.close();
  const fails = results.filter(r => !r).length;
  console.log(`\n${results.length - fails}/${results.length} assertions passed`);
  process.exit(fails ? 1 : 0);
})();
