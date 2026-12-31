// The page side of `tools/play.js bot`: an ordinary player, the same every time — a yardstick for how hard the AI is.
// It plays through PLAY's orders (js/agent-seat.js): it looks up every `look` game-seconds and gives at most `orders`
// orders. No scouting tricks, no micro: a town, an army, a march with rams when it feels ready.
window.playBot = async o => {
  const P = PLAY, look = +o.look || 20, most = +o.orders || 3, end = (+o.minutes || 60) * 60 * TPS, S = P.seat, cap = +o.vils || 45, big = +o.army || 22;
  const has = b => S.mine(e => e.btype === b), done = b => has(b).filter(e => e.complete), R = () => resourceStore(0);
  const ok = r => !/^(nothing|no |nobody|can't|refused|not |0 |\w+ needs)/.test(r) && !/: not yet/.test(r);
  const out = { diff: o.diff, seed: +o.seed, ages: [], attacks: 0, tcDown: 0, myTcDown: 0 }, marks = [];
  const look2 = () => P.look();
  let left = 0, state = 'home', since = 0, age = 0;
  const order = async (k, ...a) => { let r; try { r = await P.orders[k](a.map(String)); } catch (e) { r = 'refused: ' + e.message; } if (ok(r)) { left--; P.run(P.moment(), false); return true; } return false; };
  await P.start(o); P.run(5, false); await order('scout', 'on'); await order('train', 'villager', 4); await order('gather', 'sheep', 3); P.run(10, false);
  const spot = t => { const c = S.home(); const m = /^(\d+,\d+)/.exec(P.near(TERRAIN[t], { x: c.x + 2, y: c.y + 2 })); return m && m[1]; };
  const campBy = async (b, t) => { const s = spot(t); if (!s || !canAfford(0, BLDGS[b].cost)) return false; const [x, y] = s.split(',').map(Number); if (has(b).some(e => simHypot(e.x - x, e.y - y) < 7)) return false; return await order('build', b, s, 1); };
  while (tick < end && !gameOver) {
    left = most; const c = S.home(), h = `${Math.round(c.x) + 5},${Math.round(c.y)}`, vs = S.vils(), jobs = S.count(vs, S.jobOf), A = S.army(), r = R(), n = vs.length, a = teamAge[0], minute = tick / TPS / 60;
    const foot = A.filter(u => u.utype !== 'scout' && u.utype !== 'ram'), rams = A.filter(u => u.utype === 'ram'), castle = a >= 2, tc = done('TC')[0];
    if (a !== age) { age = a; out.ages.push(+minute.toFixed(1)); }
    if (!tc && !out.myTcDown) out.myTcDown = +minute.toFixed(1);
    const foeTC = entities.find(e => e.btype === 'TC' && e.team === 1 && e.hp > 0); if (!foeTC && !out.tcDown) out.tcDown = +minute.toFixed(1);   // (the score's, not the player's)
    // trouble at home: the army there goes for them
    const raid = entities.filter(e => e.type === 'unit' && e.team === 1 && e.hp > 0 && !e.garrisonedIn && isArmyUnit(e.utype) && entityVisibleToTeam(e, 0) && simHypot(e.x - c.x, e.y - c.y) < 22);
    if (raid.length && state === 'home' && foot.length) await order('army', 'attack', S.at(raid[0]));
    // the war
    const seen = [...P.known.values()].find(k => k.b === 'TC'), goal = seen || { x: MAP - c.x, y: MAP - c.y };
    const ready = foot.length >= big && (rams.length >= 3 || !castle && foot.length >= big + 8);
    const side = { x: Math.round(c.x < MAP / 2 ? 16 : MAP - 16), y: Math.round(goal.y < MAP / 2 ? 24 : MAP - 24) };   // (round the dragon: along the edge)
    if (state === 'home' && ready && castle) { if (await order('army', 'go', `${side.x},${side.y}`)) { state = 'march'; since = tick; out.attacks++; } }
    else if (state === 'march' && (tick - since > 75 * TPS)) { await order('army', 'hit', 'TC', 'ram') || await order('army', 'go', `${goal.x},${goal.y}`); await order('army', 'attack', `${goal.x},${goal.y}`); state = 'war'; since = tick; }
    else if (state === 'war') { if (foot.length < 7) { await order('army', 'go', h); state = 'home'; } else { const near = foot.filter(u => simHypot(u.x - goal.x, u.y - goal.y) < 25)[0], foe = near && entities.filter(e => e.type === 'unit' && e.team === 1 && e.hp > 0 && !e.garrisonedIn && entityVisibleToTeam(e, 0) && simHypot(e.x - near.x, e.y - near.y) < 14)[0];
        if (rams.length) await order('army', 'hit', seen ? 'TC' : 'BARRACKS', 'ram') || await order('army', 'hit', 'HOUSE', 'ram');
        // (the rest at whoever is near; with nobody, those standing about are pointed at a building)
        if (!(foe && await order('army', 'attack', S.at(foe), 'idle'))) await order('army', 'hit', seen ? 'TC' : 'HOUSE', 'idle') || await order('army', 'go', `${goal.x},${goal.y}`, 'idle'); } }
    // the town, the most pressing first (saving up for the next age once there are hands enough, with a small guard kept)
    const saving = a < 2 && !(tc && tc.research) && n >= (a ? 32 : 22);
    if (left > 0 && teamPopCap(0) - teamPopUsed(0) < (a ? 8 : 4) && has('HOUSE').filter(e => !e.complete).length < 2) await order('build', 'HOUSE', h, 1);
    if (left > 0 && tc && n < cap && (tc.queue || []).length < 2 && r.food >= 50 && !saving) await order('train', 'villager', 3);
    if (left > 0 && saving && tc) await order('research', 'age');
    if (left > 0 && n >= 7) await campBy('LCAMP', 'FOREST'); if (left > 0 && n >= 9 && !has('MILL').length) await campBy('MILL', 'BERRIES'); if (left > 0 && n >= 18 && !has('MCAMP').length) await campBy('MCAMP', 'GOLD');
    if (left > 0 && n >= 20 && has('BARRACKS').length < (a >= 1 && n > 30 ? 2 : 1)) await order('build', 'BARRACKS', h, 2);
    const farms = entities.filter(e => e.btype === 'FARM' && simHypot(e.x - c.x, e.y - c.y) < 25), dry = farms.filter(f => f.exhausted).length; if (left > 0 && dry) await order('replant', 2);
    // hands: the idle to what is short; now and then a few moved over
    const f = (jobs.sheep || 0) + (jobs.berries || 0) + (jobs.farm || 0), want = n < 14 ? { food: 0.7, wood: 0.3, gold: 0 } : a < 1 ? { food: 0.58, wood: 0.32, gold: 0.1 } : { food: 0.42, wood: 0.28, gold: 0.3 };
    const lack = Object.entries({ food: want.food * n - f, wood: want.wood * n - (jobs.wood || 0), gold: want.gold * n - (jobs.gold || 0) }).sort((p, q) => q[1] - p[1]), idle = jobs.idle || 0;
    const b0 = spot('BERRIES'), bush = b0 && simHypot(b0.split(',')[0] - c.x, b0.split(',')[1] - c.y) < 20;   // (a bush by the town; farms when they are gone)
    const put = async (k, m, from) => k === 'food' ? (n < 16 && await order('gather', 'sheep', Math.min(m, 2), ...from)) || (bush && (jobs.berries || 0) < 8 && await order('gather', 'berries', m, ...from)) || await order('gather', 'farm', m, ...from) || (farms.length < 18 && await order('build', 'FARM', h, 1, ...from)) : await order('gather', k, m, ...from);
    if (left > 0 && r.wood > 250 && farms.length < Math.min(18, want.food * n - (bush ? 6 : 0))) await order('build', 'FARM', h, 1, 'from', !bush && jobs.berries ? 'berries' : jobs.wood > 5 ? 'wood' : 'gold');
    if (left > 0 && idle) for (const [k] of lack) if (await put(k, Math.min(idle, 4), ['from', 'idle'])) break;
    if (left > 0 && !idle && lack[0][1] > 3) { const over = lack[2][0], from = over === 'food' ? 'farm' : over; if (jobs[from] > 4) await put(lack[0][0], 2, ['from', from]); }
    if (left > 0 && a >= 1 && !(saving && foot.length >= 8) && has('BARRACKS').some(b => b.complete)) { const spears = foot.filter(u => u.utype === 'spearman').length;
      if (castle && rams.length < 4) await order('train', 'ram', 1); if (left > 0 && foot.length < 40) await order('train', spears * 2 < foot.length ? 'spearman' : 'archer', 3) || await order('train', 'spearman', 2); }
    if (left > 0 && a >= 1 && r.food > 400) for (const t of ['fletching', 'scale_armor', 'forging', 'double_bit_axe', 'horse_collar', 'wheelbarrow', 'chain_mail', 'iron_casting']) if (await order('research', t)) break;
    P.run(Math.max(2, look - (most - left) * P.moment()), false);
    if (tick / TPS / 300 > marks.length) { const T = P.total().sides; if (o.trace) (out.trace = out.trace || []).push(look2()); marks.push([Math.round(minute), T[0].vils, T[0].army, T[1].vils, T[1].army]); await new Promise(q => setTimeout(q)); }
  }
  const t = P.total(); return { ...out, minutes: +(tick / TPS / 60).toFixed(1), result: gameOver ? (t.won ? 'won' : 'lost') : 'open', sides: t.sides, lost: t.lost, killed: t.killed, marks };
};
