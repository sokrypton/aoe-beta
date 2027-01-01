// ---- AI ----
// All AI spatial radii were tuned for the 60-tile 'small' map; scale by MAP
// size so the AI's effective reach grows on medium/large maps.
function aiScale(){return MAP/60;}

// Diagnostics counter — UNHASHED and never read by the sim (checksum-safe;
// same contract as window.__dropStats). tools/sim.html reports the totals
// as health.aiProbe so headless runs can show which AI doctrine paths fired.
function aiProbe(k){let p=window.__aiProbe||(window.__aiProbe={});p[k]=(p[k]||0)+1;}

// ---- HANDS ----
// The AI gives orders no faster than a person: profile.apm a REAL minute, whatever the game speed (at 4x half as many a
// game-minute as at 2x), a few at once and then the wait. One order is what one click does — a group sent to one place,
// a wall dragged, a row of units queued — so `key` names it, and the rest of the same order this tick is free.
// Orders are ranked (HAND): the lower its rank, the shorter the backlog an order may still join, so a fight or a rescue
// finds a hand when a chore would not. A rank refused climbs the longer it waits, a step every AI_HAND_WAIT orders'
// time, till it gets its one order whatever else goes on (a town raided without end left a dozen idle beside their work).
// Refused, the order is simply not given: the next decision comes to it again.
const HAND=Object.freeze({
  LIFE:0,    // to shelter, a beaten squad home, the badly hurt back
  FIGHT:1,   // who attacks what, the squad's march, a lost Town Center raised again
  KEEP:2,    // the town running: idle hands, villagers queued, foundations manned, a house when full up, the next age
  GROW:3,    // soldiers, new buildings, research, the Market
  TIDY:4,    // walls, repairs, hands moved between resources, lookouts
});
const AI_HANDS=6, AI_HAND_WAIT=3;
const _handKeys=new Set();   // (one AI's orders of one tick: emptied as its turn starts, so a rolled-back tick replays alike)
function aiHandOpen(ai,key,rank){
  if(_handKeys.has(key))return true;
  const T=aiHandTicks(ai.team), W=ai.handWait||(ai.handWait=[0,0,0,0,0]);   // (since when each rank waits; hashed)
  const climbed=W[rank]?Math.floor((tick-W[rank])/(AI_HAND_WAIT*T)):0;
  if(Math.max(0,(ai.handsBusy||0)-tick)<=Math.min(AI_HANDS,AI_HANDS-1-rank+climbed)*T)return true;
  if(!W[rank])W[rank]=tick;
  return false;
}
function aiHand(ai,key,rank){
  if(!aiHandOpen(ai,key,rank))return false;
  if(!_handKeys.has(key)){ _handKeys.add(key); ai.handWait[rank]=0; ai.handsBusy=Math.max(ai.handsBusy||0,tick)+aiHandTicks(ai.team); }
  return true;
}
function aiQueueUnit(ai,b,utype){ const rank=utype==='villager'?HAND.KEEP:HAND.GROW; if(!aiHandOpen(ai,'q'+b.id,rank)||!queueUnit(b,utype).ok)return false; aiHand(ai,'q'+b.id,rank); return true; }

// ---- AI GARRISON REACTION (town bell equivalent) ----
// Mirrors the player's town bell: villagers shelter in the nearest TC/tower,
// then come out when things quiet down. Runs every tick (not the slow
// decisionInterval) so a short raid can't slip past the decision cadence.
// lastTeamHit[team] (js/core.js, recorded by damageEntity in logic.js) covers
// hits ANYWHERE — including this AI's own offense trading hits — so it can't
// gate the bell directly; only hits near the AI's own TC count as "base under attack".
const AI_GARRISON_HOLD_TICKS = T30(360); // ~12s at 30 ticks/sec: stay hidden briefly after the last hit
const AI_BASE_ALARM_RADIUS = 18; // tiles from TC center (scaled by aiScale) that count as "home"
function updateAIGarrisonReaction(ai){
  _handKeys.clear();
  if(!gameStarted||gameOver)return;
  // New hit since we last looked: classify it as base-hit or field-hit.
  let hit = lastTeamHit && lastTeamHit[ai.team];
  // Only a CORE hit (villager or TC actually damaged) triggers the bell —
  // reacting to perimeter-wall pokes garrisoned the economy for entire sieges
  // the walls were holding (the eco-stall bug).
  // A town not yet alarmed takes its reaction time to notice the first hit (aiReactTicks); once alarmed, it follows on.
  let alarmed = tick - (ai.lastBaseHitTick ?? -1e9) < AI_GARRISON_HOLD_TICKS;
  if(hit && hit.coreTick!=null && hit.coreTick!==ai.seenWarTick && !alarmed && ai.warNoticeTick==null) ai.warNoticeTick=tick+aiReactTicks(ai.team);
  if(hit && hit.coreTick!=null && hit.coreTick!==ai.seenWarTick && (alarmed || tick>=ai.warNoticeTick)){
    ai.seenWarTick=hit.coreTick; ai.warNoticeTick=null;
    let tc=teamTC(ai.team);
    if(tc){
      let wdx=hit.coreX-(tc.x+tc.w/2), wdy=hit.coreY-(tc.y+tc.h/2);
      let d=Math.sqrt(wdx*wdx+wdy*wdy);
      if(d<=AI_BASE_ALARM_RADIUS*aiScale()) ai.lastBaseHitTick=hit.coreTick;
    }
  }
  // ?? not || : the tick can legitimately be 0 (a hit landed on tick 0),
  // and 0 is falsy — || would wrongly discard it and treat that as "never".
  let underAttack = tick - (ai.lastBaseHitTick ?? -1e9) < AI_GARRISON_HOLD_TICKS;
  // A live civilian-militia response suppresses the bell: ringing now would
  // yank the fighters into shelter mid-swing and oscillate fight/hide.
  if(underAttack && ai.militiaUntil>tick){
    // ESCALATION re-check (~1s cadence, tick-derived so lockstep-safe): if a
    // real army arrived since the window was sized, cancel it and fall
    // through to the bell.
    if(tick%aiPace(AI_ESCALATE_EVERY)===0){
      let tc=teamTC(ai.team);
      let threat=tc&&findEnemyThreatNear(ai,AI_BASE_ALARM_RADIUS*aiScale());
      if(threat&&threatAt(ai.team,threat.x,threat.y,10*aiScale())>AI_MILITIA_MAX_THREAT)ai.militiaUntil=0;
    }
    if(ai.militiaUntil>tick) return;
  }
  // The alarm (bellRinging) is on while the base is under attack or anyone is still sheltered; who hides and who
  // works is decided per villager by aiShelterPass, every second the alarm is on — never a whole-town ring/all-clear.
  let ringing=window.bellRinging[ai.team], cadence=tick%aiPace(AI_ESCALATE_EVERY)===0;
  if(underAttack && !ringing){
    // Fight-or-hide, decided at the exact moment the alarm sounds (so the two responses can never race). A raid that
    // OUTLIVED its militia window escalates to sheltering — a perpetual militia re-arm left the town out in the raid.
    if(tick-(ai.militiaUntil??-1e9)>AI_GARRISON_HOLD_TICKS && tryAIMilitiaResponse(ai)){aiProbe('militia:t'+ai.team);return;}
    aiProbe('bell:t'+ai.team); aiHand(ai,'shelter',HAND.LIFE);
    window.bellRinging[ai.team]=true;
    aiShelterPass(ai);
    return;
  }
  if(!ringing||!cadence||!aiHandOpen(ai,'shelter',HAND.LIFE))return;
  if(underAttack && tick-(ai.militiaUntil??-1e9)>AI_GARRISON_HOLD_TICKS && aiMilitiaThreat(ai)){
    // BREAK-OUT: hiding from a raid the villagers could mob (it shrank, or the army fell) starves the town — two
    // soldiers held whole economies in shelter for 18 game-minutes. Only the mob comes out (the nearest, up to the
    // militia cap). (The same hold as the alarm-time choice keeps a raid that outlives its mob from flipping
    // hide/fight every second.)
    let threat=aiMilitiaThreat(ai), cap=aiProfileFor(ai.team).civilianMilitia||0, inside=[];
    for(const b of entities){
      if(b.type!=='building'||b.team!==ai.team||!b.garrison||!b.garrison.length)continue;
      for(const id of b.garrison){const u=entitiesById.get(id); if(u&&u.utype==='villager')inside.push({b,u,d:dist(footprintCenter(b),threat)});}
    }
    inside.sort((p,q)=>p.d-q.d||p.u.id-q.u.id);
    let out=new Set(inside.slice(0,cap).map(p=>p.u.id));
    for(const b of new Set(inside.filter(p=>out.has(p.u.id)).map(p=>p.b)))ejectGarrison(b,u=>out.has(u.id));
    if(tryAIMilitiaResponse(ai)){ aiProbe('breakout:t'+ai.team); return; }   // (the shelter pass below would send the mob straight back in)
  }
  if(aiShelterPass(ai)===0 && !underAttack){ aiProbe('allClear:t'+ai.team); window.bellRinging[ai.team]=false; }
}

// ---- SHELTER BY DANGER ----
// Villagers in harm's way shelter, not the whole town: a whole-town bell with raiders camped by the TC hid every
// villager for the rest of the game (the all-clear never came; full shelters left dozens waiting at the doors).
// Each pass: a sheltered villager whose work spot (or, with no job to go back to, where it hides) is clear of enemy
// soldiers and known danger goes back out; a working one with an enemy soldier close by runs for cover. Release wants
// the threat farther than shelter does — from his work and from where he is, inside or still running — so nobody flips between the two. Returns how many are still sheltered.
const AI_SHELTER_R=8, AI_RELEASE_R=12;
function aiShelterPass(ai){
  const team=ai.team, spotOf=v=>{ const s=v.savedTask; if(s&&s.gatherX>=0)return {x:s.gatherX,y:s.gatherY};
    const b=s&&s.buildTarget&&entitiesById.get(s.buildTarget); return b?footprintCenter(b):null; };
  let still=0;
  for(const v of entities){
    if(v.team!==team||v.type!=='unit'||v.utype!=='villager'||v.hp<=0)continue;
    const inside=v.garrisonedIn?entitiesById.get(v.garrisonedIn):null;
    if(!inside&&!shelterBound(v))continue;   // (one on his way to crew a boat is at work: sent back each pass, the fleet picked another, and another)
    if(inside&&inside.type!=='building')continue;   // (a ram's riders aren't villagers' shelter business)
    const at=inside?footprintCenter(inside):v, spot=spotOf(v)||at;
    // (once hiding, a while: he lost sight of the raider as he ran, turned back, and met him again at the same corner)
    if(tick<(v.hideUntil||0)||threatAt(team,spot.x,spot.y,AI_RELEASE_R,'army')||threatAt(team,at.x,at.y,AI_RELEASE_R,'army')||!aiVillagerSafeAt(team,spot.x,spot.y)){ still++; continue; }
    aiHand(ai,'shelter',HAND.LIFE);
    if(inside)ejectGarrison(inside,u=>u===v);
    if(!v.garrisonedIn){ v.task=null; v.garrisonTarget=null; clearUnitPath(v); }   // (restoreSavedTask picks the job back up)
  }
  return still+ringTownBell(team, v=>!(v.order&&v.order.kind==='move'&&v.path.length)&&threatAt(team,v.x,v.y,AI_SHELTER_R,'army')>0&&aiHand(ai,'shelter',HAND.LIFE), true);   // (one already running finishes its run)
}

// ---- CIVILIAN MILITIA (AoE2 sn-number-civilian-militia [10]) ----
// When core damage is landing but the raid is SMALL and the army can't
// answer, up to profile.civilianMilitia villagers mob the raider instead of
// the whole workforce hiding from one scout. Returns true if dispatched (the
// caller then skips the bell); the militia-recall pass in updateAI releases
// the mob once the raider dies or flees the town radius.
// The raider the villagers should mob, or null: a raid small enough (AI_MILITIA_MAX_THREAT) that the army can't answer.
function aiMilitiaThreat(ai){
  let profile=aiProfileFor(ai.team);
  if((profile.civilianMilitia||0)<=0)return null;
  if(!teamTC(ai.team))return null;
  let threat=findEnemyThreatNear(ai,AI_BASE_ALARM_RADIUS*aiScale());
  if(!threat||dragonAloft(threat))return null;   // (no mobbing a dragon overhead)
  let raidPower=threatAt(ai.team,threat.x,threat.y,10*aiScale());
  if(raidPower>AI_MILITIA_MAX_THREAT)return null; // a real attack — hide, don't mob
  // The army handles it if it has comparable local strength — then the bell
  // still rings to tuck the villagers away while the soldiers fight.
  let armyPower=0;
  for(let e of entities){
    if(e.team!==ai.team||e.type!=='unit'||e.utype==='scout'||!isArmyUnit(e.utype)||e.garrisonedIn)continue;
    if(dist(e,threat)<=12*aiScale())armyPower+=unitPower(e);
  }
  if(armyPower>=raidPower*0.5)return null;
  return threat;
}
function tryAIMilitiaResponse(ai){
  let cap=aiProfileFor(ai.team).civilianMilitia||0;
  let threat=aiMilitiaThreat(ai);
  if(!threat)return false;
  let fighters=entities.filter(e=>e.team===ai.team&&e.type==='unit'&&e.utype==='villager'
    &&!e.garrisonedIn&&e.task!=='garrison'&&!e.possessed);
  let committed=fighters.filter(v=>v.target===threat.id).length;
  let vcands=fighters.filter(v=>v.target!==threat.id);
  vcands.sort((a,b)=>dist(a,threat)-dist(b,threat)||a.id-b.id);
  let sent=0;
  for(let v of vcands.slice(0,Math.max(0,cap-committed))){
    // Same save/restore contract as retaliation (stashVillagerTask,
    // js/logic.js): the villager resumes its task once the raider is dead.
    stashVillagerTask(v);
    clearGatherTarget(v);
    aiHand(ai,'at'+threat.id,HAND.FIGHT);
    assignAttack(v,threat); // shared attack semantics; savedTask still resumes after
    sent++;
  }
  if(committed+sent===0)return false;
  ai.militiaUntil=tick+AI_MILITIA_WINDOW;
  return true;
}

const AI_REBUILD_QUIET=T30(900);   // a lost Town Center goes up again once its town has not been hit for this long
// …and there, with no enemy soldier in sight about it: not amid the army that razed the last one
function aiQuietAt(ai,p){ return tick-(ai.lastBaseHitTick??-1e9)>AI_REBUILD_QUIET&&!aiArmyInTown(ai,p); }
// Enemy soldiers it sees near p, a raid's worth: a Town Center takes minutes to raise, they seconds to come (in tiles, at any map size)
const AI_REBUILD_CLEAR_R=16, AI_REBUILD_SIEGE_R=24;
// (its rams and trebuchets too, from farther: no soldiers to threatAt, and what a new Town Center falls to)
function aiArmyInTown(ai,p){ return threatAt(ai.team,p.x,p.y,AI_REBUILD_CLEAR_R,'army')>=2*unitPower('militia')
  ||aiVisibleEnemies(ai,e=>e.type==='unit'&&isSiegeUnit(e.utype)&&dist(e,p)<=AI_REBUILD_SIEGE_R).length>0; }
const AI_ZONE_CLEAR_R=8;   // a raid zone (radius 4) and the ground round it
function updateAI(ai){
  ai.tick++;
  let profile=aiProfileFor(ai.team);
  // Each seat decides on its own phase of the interval: eight AIs planning on one tick is a visible hitch.
  const every=aiPace(profile.decisionInterval);
  if((ai.tick+Math.floor(ai.team*every/NUM_TEAMS))%every!==0)return;
  runAIScript(ai); profile=aiProfileFor(ai.team);   // the seat's script sets its levers first (js/aiscript.js)

  // The dragon's lair is off limits: a standing danger zone (it can't be killed, so the zone never lapses for good).
  for(const d of entities) if(isLairBeast(d)&&d.homeX!==undefined&&ai.dangerZones) stampDangerZone(ai,Math.round(d.homeX),Math.round(d.homeY),d.id,undefined,DANGER_BEAR_R);
  // A raid's zone is lifted once the raider that stamped it is dead and no enemy soldier is seen on the ground: the
  // only gold stood shut for minutes after the home guard had killed the raid.
  if(ai.dangerZones) for(const z of ai.dangerZones) if(z.bearId==null&&z.by!=null&&tick<z.until){
    const r=entitiesById.get(z.by); if((!r||r.hp<=0)&&threatAt(ai.team,z.x,z.y,AI_ZONE_CLEAR_R,'army')===0)z.until=tick; }
  let aiBuildings=entities.filter(e=>e.type==='building'&&e.team===ai.team);
  let aiUnits=entities.filter(e=>e.type==='unit'&&e.team===ai.team&&!e.possessed); // (a player-steered unit is never dispatched — TC or not)
  let aiTC=aiBuildings.find(b=>b.btype==='TC');
  // Its Town Center lost: the villagers build another the moment it can be paid for (placeBuilding allows one, with
  // none standing; assignAIVillagers sends them to the site), and everything else gathers and fights on meanwhile.
  // Knocked out (no Town Center, no villager to build one), its soldiers still fight on beside its allies.
  if(aiGivesUp(ai,aiBuildings,aiUnits)){ resignTeam(ai.team); return; }
  if(!aiTC||defeatedTeams[ai.team]){
    updateAIIntel(ai,null);
    let vils=aiUnits.filter(u=>u.utype==='villager');
    let mils=aiUnits.filter(u=>isArmyUnit(u.utype)&&!u.garrisonedIn);
    let anchor=aiBuildings[0]||(aiUnits[0]?{x:Math.round(aiUnits[0].x),y:Math.round(aiUnits[0].y),w:1,h:1}:null);
    if(anchor&&vils.length&&canAfford(ai.team,BLDGS.TC.cost)){
      const by=aiBuildings.length?aiBuildings.find(b=>aiQuietAt(ai,centerTile(b))):anchor, pos=by&&findAIBuildSpot(ai,by,'TC');
      if(pos&&aiQuietAt(ai,pos))placeAIBuilding(ai,'TC',pos.x,pos.y); }
    else if(vils.length)planAIMarketExchange(ai);   // (short of its price — the fund's first claim: the Market makes up what the villagers can't bring, aiEcoPlan sends them for the rest)
    aiFishersAshore(aiUnits);   // (every hand to the rebuilding: afloat they only sat out the war)
    assignAIVillagers(ai,vils,profile);
    if(anchor)controlAIMilitary(ai,mils,anchor,profile);
    controlAIScouts(ai,mils,null);
    return;
  }

  updateAIIntel(ai,aiTC); // what has scouting/combat actually revealed about the player this tick

  let vils=aiUnits.filter(u=>u.utype==='villager');
  // !garrisonedIn: a rider sealed inside a ram cannot act — enterGarrison
  // clears its task/target, so it would otherwise pass every dispatch filter
  // and absorb defense or squad slots while physically unable to fight.
  let mils=aiUnits.filter(u=>isArmyUnit(u.utype)&&!u.garrisonedIn);
  let barracks=aiBuildings.filter(b=>b.btype==='BARRACKS');

  // Field flee is event-driven: damageEntity (js/logic.js) stamps a danger
  // zone and runs a field-hit villager home at the moment of the hit.
  let alarmR=AI_BASE_ALARM_RADIUS*aiScale();
  let tcCenter=footprintCenter(aiTC);
  // Militia recall: a raider beyond the town radius isn't worth chasing —
  // release the fighters back to work (savedTask restores in updateUnit).
  // Villagers only ever carry explicitAttack from tryAIMilitiaResponse, so
  // this pass can't cancel anything else.
  vils.forEach(v=>{
    if(!v.explicitAttack||!v.target)return;
    let t=entitiesById.get(v.target);
    if(!t||t.hp<=0||dist(t,tcCenter)>alarmR){
      dropTarget(v);
    }
  });
  let readyBarracks=barracks.filter(b=>b.complete);

  planAIAgeUp(ai,aiTC,vils,profile); // claims food/gold for the age before military spends it
  queueAIVillagers(ai,aiTC,vils,profile);
  ensureAIHousing(ai,aiTC,profile);
  planAIDropSites(ai,aiTC,vils,profile);
  planAIMarket(ai,aiTC,vils,profile);          // Feudal Market — reserve wood BEFORE walls/towers/military drain it
  planAISecondTC(ai,aiTC,vils,profile);         // Castle Age: a second Town Center while there are villagers left to train
  planAICastle(ai,aiTC);                        // Castle Age: one Castle once the stone is banked; it trains the trebuchets
  planAIWizards(ai,aiTC,profile);               // Castle Age: a Monastery and a healer or two, from what the rest leaves
  planAIDock(ai,aiTC,vils,profile);             // a Dock on the shore by the fish, once the town can spare the wood
  planAIFarming(ai,aiTC,vils,profile);
  planAIWalls(ai,aiTC,vils,profile); // AI defensive wall ring + gate
  planAITowers(ai,aiTC,vils,profile); // AI Watch Tower planning
  planAIShoreTower(ai,aiTC,vils,profile);
  planAIMilitaryBuildings(ai,aiTC,vils,barracks,profile);
  queueAITradeCarts(ai,profile);               // team games only: train carts up to the cap
  queueAIFishingShips(ai,aiTC,profile);        // fishing ships up to the cap while there's fish to work
  planAIMarketExchange(ai);            // buy/sell commodities for gold
  planAIResearch(ai,profile);                  // techs at their owning buildings (age-up handled by planAIAgeUp above)
  queueAIMilitary(ai,readyBarracks,profile);
  ensureAIScout(ai,readyBarracks); // keep an explorer alive so the enemy actually gets found
  assignAIVillagers(ai,vils,profile);
  rescueTrappedAIVillagers(ai,aiTC,vils,profile);
  huntAIBears(ai,mils);
  controlAIMilitary(ai,mils,aiTC,profile);
  controlAIWizards(ai,aiUnits,aiTC);
  controlAIScouts(ai,mils,aiTC);
  controlAITradeCarts(aiUnits);             // route idle carts to an ally Market
  controlAIFishingShips(aiUnits);           // an idle fishing ship to the nearest school
}

// ---- BEAR HUNT ----
// A bear that has mauled a villager (its danger zone, stampDangerZone) is hunted: wildlife camped on a resource
// otherwise farms the replacement gatherers forever. Enough idle fighters to kill it before it kills one of them
// (three militia, a knight — three spearmen all died to it), or none; never the scout.
// Bears are gaia, so auto-attack never acquires them: this order is the only path.
const AI_BEAR_HUNTERS=6;   // the most sent after one bear
function huntAIBears(ai,mils){
  for(const z of ai.dangerZones){
    const bear=z.bearId!=null&&entitiesById.get(z.bearId);
    if(!bear||bear.hp<=0||bear.utype!=='bear')continue;
    // Enough of them to bring it down before it brings one of them down (strikeTicks both ways: their blows on it
    // together, its blows on the one it would kill soonest) — the ablest first, AI_BEAR_HUNTERS at most; else nobody.
    const rate=m=>1/strikeTicks(m,bear), on=mils.filter(m=>m.target===bear.id);
    // (retreating units sit it out: re-sending a mauled hunter is the ping-pong the retreat exists to break)
    const free=mils.filter(m=>!m.target&&m.utype!=='scout'&&!isRetreatingUnit(m)&&m.task!=='garrison'&&!m.garrisonedIn&&!isSiegeUnit(m.utype))
      .sort((a,b)=>rate(b)-rate(a)||a.id-b.id).slice(0,Math.max(0,AI_BEAR_HUNTERS-on.length));
    const party=on.slice(); let sum=on.reduce((s2,m)=>s2+rate(m),0), n=0;
    const wins=()=>party.length>0&&sum>=Math.max(...party.map(m=>1/strikeTicks(bear,m)));
    while(!wins()&&n<free.length){ party.push(free[n]); sum+=rate(free[n]); n++; }
    if(!wins())continue;
    if(n&&!aiHand(ai,'at'+bear.id,HAND.FIGHT))continue;
    for(let k=0;k<n;k++)assignAttack(free[k],bear);
  }
}

// ---- TRAPPED-VILLAGER RESCUE ----
// A wall segment can seal a worker into a pocket; a real player deletes the
// wall, so does the AI. findPath is too dear to sweep every villager, so test
// ONE per decision tick, rotating deterministically. Trapped = can't path to
// its own TC; the rescue breaches the nearest OWN wall reachable from inside
// the pocket (nothing reachable → no-op, so a villager off raiding enemy
// lands can't trigger deletions).
function rescueTrappedAIVillagers(ai,aiTC,vils,profile){
  if(vils.length===0)return;
  let v=vils[Math.floor(ai.tick/aiPace(profile.decisionInterval))%vils.length];
  if(v.garrisonedIn||v.task==='garrison')return;
  if(adjToBuilding(v.x,v.y,aiTC))return;
  if(canReachBuilding(v,aiTC))return;
  let w=nearestReachableWallLike(v,ai.team);
  if(w&&w.team===ai.team&&isWallBtype(w.btype)){
    deleteOwnedEntity(w);
    // Hold this tile OPEN for a while — instant wall-maintenance rebuild
    // re-seals the worker and oscillates (delete → rebuild → re-trap).
    let pt=ai.wallPlan&&ai.wallPlan.find(t=>t.x===w.x&&t.y===w.y);
    if(pt){pt.done=true;pt.rescueOpenUntil=tick+T30(3000);}
  }
}

// ---- AI INTEL ----
// What the AI actually "knows" about the player, built from the team's REAL
// vision — the same deterministic per-team sight grid a human's screen is
// drawn from (teamCanSeeTile / entityVisibleToTeam, js/core.js); never
// omniscient reads of the entities list. Scouting (controlAIScouts) is what
// feeds this. TC sighting is sticky, like a human's memory of it.
function aiVisibleEnemies(ai,pred){
  // THE intel choke point (counter-picking, wave targeting, strength
  // estimates). entityVisibleToTeam short-circuits on fogDisabled itself; the
  // grids are UNMAINTAINED under All-Visible, so a bare grid read here would
  // be blind — the inverse bug.
  // !garrisonedIn: a unit inside a building is not on the map — the bell must
  // WORK as the raid counter (sheltered villagers vanish from the spotted
  // set; the field squad falls through to the TC), and it's parity-correct:
  // you can't count what's inside a building.
  return entities.filter(e=>isEnemyOf(ai.team,e)&&e.hp>0&&!e.garrisonedIn&&!isIndestructible(e)&&pred(e)&&entityVisibleToTeam(e,ai.team));   // (a farm: never a target)
}
function getSpottedEnemies(ai){
  return aiVisibleEnemies(ai,e=>e.utype!=='sheep');
}

// AoE2: a beaten computer player resigns. Its Town Center and Castle gone, no ally left in the match, and either next to
// nobody left (nobody should have to hunt down the last villager in a wood), or its army beaten by the one it knows of
// and no easy way back (aiCanRebuild) — for a while, as a person takes to see it.
const AI_RESIGN_SEC=30, AI_RESIGN_FEW=5;   // (real seconds)
// Hands enough, and a new Town Center going up out of the enemy army's way — or its price in the bank and quiet ground for it
function aiCanRebuild(ai,buildings,vils){
  if(vils<=AI_RESIGN_FEW)return false;
  const site=buildings.find(b=>b.btype==='TC');
  if(site)return !aiArmyInTown(ai,centerTile(site));
  return canAfford(ai.team,BLDGS.TC.cost)&&(!buildings.length||buildings.some(b=>aiQuietAt(ai,centerTile(b))));
}
function aiGivesUp(ai,buildings,units){
  const lost=!defeatedTeams[ai.team]&&!scenarioScript&&!buildings.some(b=>b.complete&&(b.btype==='TC'||b.btype==='CASTLE'))
    &&!defeatedTeams.some((d,t)=>!d&&t<NUM_TEAMS&&t!==ai.team&&sameSide(t,ai.team));
  if(!lost){ ai.beatenSince=null; return false; }
  const army=units.filter(u=>isArmyUnit(u.utype)&&u.utype!=='scout'&&!isSiegeUnit(u.utype)), vils=units.filter(u=>u.utype==='villager').length;
  const beaten=2*army.reduce((s,m)=>s+unitPower(m),0)<((ai.intel&&ai.intel.strength)||0)&&!aiCanRebuild(ai,buildings,vils) || vils+army.length<=AI_RESIGN_FEW&&!buildings.some(b=>b.btype==='TC');
  if(!beaten){ ai.beatenSince=null; return false; }
  if(ai.beatenSince==null)ai.beatenSince=tick;
  return tick-ai.beatenSince>=AI_RESIGN_SEC*TPS*GAME_SPEED;
}
function updateAIIntel(ai,aiTC){
  let intel=ai.intel||(ai.intel=freshAIIntel()); // shape lives in js/core.js (hashed sim state)
  // GHOST-CLEARING (re-sight validation): TC memory is sticky, but when the
  // remembered footprint is currently VISIBLE and no enemy TC stands there,
  // the memory is a ghost — drop it, exactly what a human concludes looking
  // at empty ground. Under All-Visible teamCanSeeTile is always true, so this
  // degenerates to live truth — correct for that mode.
  if(intel.tcSeen){
    let tcW=BLDGS.TC.w, tcH=BLDGS.TC.h, seen=false;
    for(let dy=0;dy<tcH&&!seen;dy++)for(let dx=0;dx<tcW;dx++){
      let tx=intel.tcX+dx, ty=intel.tcY+dy;
      if(tx>=0&&tx<MAP&&ty>=0&&ty<MAP&&teamCanSeeTile(ai.team,ty*MAP+tx)){seen=true;break;}
    }
    if(seen&&!entities.some(e=>e.type==='building'&&e.btype==='TC'&&e.hp>0
        &&e.team===intel.tcTeam&&e.x===intel.tcX&&e.y===intel.tcY)){
      intel.tcSeen=false;intel.tcTeam=null;
    }
  }
  let unitCounts={};
  let observed=new Array(NUM_TEAMS).fill(0);
  let spotted=getSpottedEnemies(ai);
  spotted.forEach(e=>{
    if(e.type==='unit'){
      unitCounts[e.utype]=(unitCounts[e.utype]||0)+1;
      if(isArmyUnit(e.utype)&&!isSiegeUnit(e.utype))observed[e.team]+=unitPower(e); // (fighting power: villagers and carts made a scouted economy look like an army)
    } else if(e.type==='building'&&e.btype==='TC'){
      // Sticky TC memory (last-seen-wins; single remembered TC is a v1 limitation).
      intel.tcSeen=true;
      intel.tcX=e.x;intel.tcY=e.y;intel.tcTeam=e.team;
    }
  });
  // (one its scout rode past between two decisions: it turns away at once, and `seenBy` keeps the sighting — scoutDanger)
  if(!intel.tcSeen){ const b=entities.find(e=>e.type==='building'&&e.btype==='TC'&&e.hp>0&&isEnemyOf(ai.team,e)&&(e.seenBy||0)>>ai.team&1);
    if(b){ intel.tcSeen=true; intel.tcX=b.x; intel.tcY=b.y; intel.tcTeam=b.team; } }
  // CONTACT MEMORY: remember the nearest spotted enemy to home (sticky).
  // Walls/rally/wave direction point at where the enemy was actually
  // ENCOUNTERED until a TC is found. Deterministic pick: min distance, id tiebreak.
  if(aiTC&&spotted.length){
    let tcC=footprintCenter(aiTC),best=null,bd=Infinity;
    spotted.forEach(e=>{let d=dist(e,tcC);if(d<bd||(d===bd&&(!best||e.id<best.id))){bd=d;best=e;}});
    intel.contactX=Math.round(best.x);intel.contactY=Math.round(best.y);intel.contactTick=tick;
  }
  // DECAYING STRENGTH MEMORY: dense per-team ints in fixed slot order
  // (never key-iterate — determinism). Snaps UP to what is observed on
  // contact and fades ~6% per decision tick, so a scouted army must be
  // re-scouted after a few game-minutes. Pure integer math (engine-portable);
  // hashed in the AI digest (js/determinism.js). Glimpsing PART of an army
  // does not erase memory of the whole — Math.max, not assignment. A team
  // never contacted stays at 0 ("no known defenses"), so the wave-commit bar
  // doesn't hold the army home against an unknown (the AoE2 default).
  let mem=intel.strengthByTeam,strength=0;
  for(let u=0;u<NUM_TEAMS;u++){
    mem[u]=Math.max(observed[u]|0,Math.floor((mem[u]|0)*15/16));
    if(isEnemyOf(ai.team,{team:u}))strength+=mem[u];
  }
  intel.strength=strength; // Σ remembered enemy power — the wave-commit bar reads this
  // DERIVED (counter-picking): rebuilt here before any consumer runs each
  // decision tick, never carried across ticks — deliberately unhashed; if
  // it ever becomes carried state it must join the AI digest.
  intel.unitCounts=unitCounts;
}

// A complete, idle (not researching) building of this team that OWNS tech `key`
// (its BLDGS.researches list) and isn't already claimed this tick — where the AI
// researches it (parity: same execResearch the human uses). find() keeps
// entities' ascending-id order, so no tiebreak needed.
function aiIdleResearchBuilding(team,key,used){
  return entities.find(e=>e.type==='building'&&e.team===team&&e.complete&&e.hp>0&&!e.research
    &&!used.has(e.id)&&BLDGS[e.btype].researches&&BLDGS[e.btype].researches.includes(key));
}

// Advance ages, difficulty-paced, at the Town Center (instant when affordable;
// pauses TC villager training while researching — the classic tempo cost).
function planAIAgeUp(ai,aiTC,vils,profile){
  let next=teamAge[ai.team]+1;
  if(next>=AGES.length||next>(profile.maxAge||0)){ai.savingForAge=false;return;}
  if(aiTC.research){ai.savingForAge=false;return;}
  // (not ready to click it: not hoarding either — a stale flag kept the army capped through a raid)
  if(vils.length<(profile.ageUpVils&&profile.ageUpVils[next]||Infinity)){ai.savingForAge=false;return;}
  if(ai.tick<(profile.ageUpTick&&profile.ageUpTick[next]||Infinity)){ai.savingForAge=false;return;}
  if(canAfford(ai.team,AGES[next].cost)){
    if(!aiHand(ai,'age',HAND.KEEP))return;
    execResearch(aiTC,'age'); // same exec path as the player's command
    ai.savingForAge=false;
  } else {
    ai.savingForAge=true;
  }
}


// Tech research ORDER (no longer a per-difficulty count cap). DE never limits
// WHICH technologies an AI may take — it scales research TIME instead (Easiest
// 200% / Easy 133% / Moderate+ 100%), so an easier AI gets the whole list, just
// later; `aiTimeMult` (js/core.js) is our version of that, applied to training too. canResearch
// enforces age gate + prereq (the "which replaces which" chains), so the order
// can safely name both a Feudal card and its Castle successor.
// COMBAT-FIRST: attack/armor lead so even a slow-teching easy army gets
// +atk/+armor and can still break a wall — an eco-first order left easy with
// zero military upgrades and unable to close out (perma-turtle stalemate).
// One-time ECO CLAIMS still outstanding — the missing Mill and the next
// planned tech. Discretionary spenders (walls, towers, extra barracks,
// army growth beyond the standing defense) leave this fund untouched so
// the claims actually fill: without it they were starved for entire
// matches (probe: mill gate hit 839 decision ticks, affordable on 0).
function aiEcoFund(ai,profile,skipBastion){
  let fund={};
  const add=c=>{for(let[k,v]of Object.entries(c||{}))fund[k]=(fund[k]||0)+v;};
  if(!teamTC(ai.team))return {...BLDGS.TC.cost};   // (its Town Center lost: that first — every other goal waits on it)
  // Feudal+: the mill's techs are Feudal cards; claiming dark-age wood
  // for it choked the opening eco (age-1-at-40k regression, sim-proven)
  if(teamAge[ai.team]>=1&&hasAIBuilding(ai,'BARRACKS')&&!hasAIBuilding(ai,'MILL'))add(BLDGS.MILL.cost);
  // REACTIVE bastion claim: once the town has been raided, save for the
  // defensive tower (PTOWER in the dark, TOWER from Feudal) — its 110w
  // never survived the open wood race (probe: affordable on 8 of 479
  // planning ticks). skipBastion: planAITowers itself must not be
  // blocked by its own claim.
  if(!skipBastion&&(profile.maxTowers||0)>0&&ai.lastBaseHitTick!=null
     &&entities.filter(e=>e.type==='building'&&e.team===ai.team&&isTowerBtype(e.btype)).length<(profile.maxTowers||0))
    add(isUnlocked(ai.team,'TOWER')?BLDGS.TOWER.cost:BLDGS.PTOWER.cost);
  if(ai.ferryOwed)add(aiDock(ai.team)?UNITS[ai.ferryOwed===2?'barge':'ferry'].cost:BLDGS.DOCK.cost);   // (soldiers waiting on a shore: aiCrossing)
  if(!skipBastion&&aiShoreTowerOwed(ai,profile)) add(isUnlocked(ai.team,'TOWER')?BLDGS.TOWER.cost:BLDGS.PTOWER.cost);   // (as the bastion's)
  // SIEGE-TRAIN claim while the field squad is at the enemy town: rams are the resolution weapon, but the wall/tower
  // builders drained the wood the ram bank saved. One ram's cost is reserved until the train reaches its deepened share.
  if(aiSieging(ai)&&isUnlocked(ai.team,'ram')){
    let rams=0,army=0;
    for(let i=0;i<entities.length;i++){
      let u=entities[i];
      if(u.type!=='unit'||u.team!==ai.team||u.hp<=0)continue;
      if(u.utype==='ram')rams++;
      else if(isArmyUnit(u.utype)&&u.utype!=='scout')army++;
    }
    if(rams<Math.ceil((army+(profile.armyReserve||0))/3))add(UNITS.ram.cost);
  }
  const second=aiWantsSecondTC(ai,profile); if(second)add(BLDGS.TC.cost);   // (before the Castle: it pays back by the minute)
  // The Castle (planAICastle): its stone banked once the age allows one and none stands (walls and towers wait for it)
  if(!second&&profile.stoneForts&&isUnlocked(ai.team,'CASTLE')&&!entities.some(b=>b.type==='building'&&b.team===ai.team&&b.btype==='CASTLE'&&b.hp>0))add(BLDGS.CASTLE.cost);
  let plan=(profile.techOrder||AI_TECH_ORDER).slice();   // (a script's order, else the default)
  for(let k of plan){if(canResearch(ai.team,k)){add(UPGRADES[k].cost);break;}}
  return fund;
}
// Can `cost` (optional) be spent while leaving the eco fund intact? EVERY fund
// key is checked, not just the ones the spend uses — a deliberate brake: while
// a claim is unmet, discretionary building pauses and the bank pools until the
// claim is bought. Checking only the spend's keys let walls and camps drain the
// bank (fewer techs, starving AIs).
// The stone it banks before its miners stand down: what the eco fund holds for (a Castle's 650), never under 400 —
// a fixed 400 stopped them short of the Castle for good, and its claim then held every other building back.
function aiStoneWanted(ai,profile){ return Math.max(400,(aiEcoFund(ai,profile).s||0)+50); }
function aiEcoFundClear(ai,profile,cost,skipBastion){
  let st=resourceStore(ai.team);
  let need={};
  for(let c of [cost,aiEcoFund(ai,profile,skipBastion)])
    for(let[k,v]of Object.entries(c||{}))need[resourceName(k)]=(need[resourceName(k)]||0)+v;
  return Object.entries(need).every(([k,v])=>st[k]>=v);
}
// Both costs at once (tech + the age fund being hoarded) — key-wise sum.
function aiCanAffordBoth(team,a,b){
  let st=resourceStore(team);
  let need={};
  for(let c of [a,b])for(let[k,v]of Object.entries(c||{}))need[k]=(need[k]||0)+v;
  return Object.entries(need).every(([k,v])=>st[resourceName(k)]>=v);
}
const AI_TECH_ORDER=['loom','forging','scale_armor','fletching','wheelbarrow','double_bit_axe','horse_collar','gold_mining','iron_casting','bodkin_arrow','ballistics','chain_mail','bow_saw','heavy_plow','masonry','fortified_wall','guilds','sails','net_mending'];   // (the Dock's last: researched only where one stands)
function planAIResearch(ai,profile){
  // While hoarding for the age-up, techs may still fire if the bank covers
  // the AGE COST *and* the tech — a hard stop here starved everything past
  // the first cheap cards for the whole climb (user caught it: hard AIs
  // ended 40k-tick games with 3 of 14 techs, no wheelbarrow).
  let reserve=null;
  if(ai.savingForAge){
    let next=teamAge[ai.team]+1;
    reserve=(next<AGES.length&&AGES[next].cost)||null;
  }
  if(aiUnderRealPressure(ai))return;                       // spend on the army, not tech, while attacked
  const second=aiWantsSecondTC(ai,profile);               // (its wood first: the cards that cost wood wait)
  let plan=(profile.techOrder||AI_TECH_ORDER).slice();   // (a script's order, else the default)
  // Techs live on the buildings that own them (Barracks/Mill/Lumber/Mining/
  // Market/TC), so research runs in PARALLEL — start one per idle owning
  // building this tick. `used` stops two techs racing for the same building;
  // canAfford re-reads the store after each spend so we can't overspend.
  let used=new Set();
  for(let k of plan){
    if(!canResearch(ai.team,k))continue;                   // owned / age-locked / prereq-missing
    if(TECH_PRICES&&!canAfford(ai.team,UPGRADES[k].cost))continue;
    if(reserve&&!aiCanAffordBoth(ai.team,UPGRADES[k].cost,reserve))continue; // never break the age fund
    if(second&&UPGRADES[k].cost.w&&!aiCanAffordBoth(ai.team,UPGRADES[k].cost,BLDGS.TC.cost))continue;
    let host=aiIdleResearchBuilding(ai.team,k,used);
    if(!host)continue;                                     // its building is busy/training/absent — try later
    if(!aiHand(ai,'tech'+k,HAND.GROW))break;
    execResearch(host,k);
    used.add(host.id);
  }
}

function queueAIVillagers(ai,aiTC,vils,profile){
  if(vils.length>=profile.maxVils)return;
  let hasReadyBarracks=entities.some(e=>e.team===ai.team&&e.type==='building'&&e.btype==='BARRACKS'&&e.complete);
  // Only hold back villager training for the military food reserve once the
  // NEXT AGE's villager benchmark is met (eco-first, AoE2) — the matching
  // military-side gate (queueAIMilitary) pauses militia spending over the
  // same window, so the reserve can't starve villager growth.
  let nextA=teamAge[ai.team]+1;
  let ecoT=(nextA<AGES.length&&profile.ageUpVils&&profile.ageUpVils[nextA])||0;
  // (a second Town Center is there for villagers: in peace they come before the soldiers' food)
  const boom=entities.reduce((n,b)=>n+(b.type==='building'&&b.btype==='TC'&&b.team===ai.team&&b.complete&&b.hp>0),0)>1&&!aiUnderRealPressure(ai);
  if(!boom&&hasReadyBarracks&&vils.length>=Math.max(6,ecoT)&&resourceStore(ai.team).food<profile.militaryFoodReserve)return;
  // At the next age's benchmark and saving for it: the food goes to the age-up, not more villagers (AoE2 clicks up at
  // ~21; training on through the saving clicked at ~29, minutes late). The age research then pauses the TC anyway.
  if(ai.savingForAge&&ecoT&&vils.length>=ecoT)return;
  // (two Town Centers share the work: the next one goes to the shorter queue, one busy with research last)
  const tcs=entities.filter(b=>b.type==='building'&&b.btype==='TC'&&b.team===ai.team&&b.hp>0&&(b.complete||b===aiTC));
  let coming=tcs.reduce((n,b)=>n+b.queue.filter(u=>u==='villager').length,0);
  for(;vils.length+coming<profile.maxVils;coming++){
    const tc=tcs.sort((a,b)=>!!a.research-!!b.research||a.queue.length-b.queue.length||a.id-b.id)[0];
    if(tc.queue.length>=profile.queueLimit||!aiQueueUnit(ai,tc,'villager'))break;
  }
}

// ---- A SECOND TOWN CENTER (AoE2's Castle Age boom) ----
// Wanted while a good part of the villagers are still to be trained (one Town Center takes ten minutes over them), in
// peace; by the town, on the side away from the enemy, so one home guard covers both.
const AI_SECOND_TC_VILS=12;
function aiWantsSecondTC(ai,profile){
  if(!(profile.townCenters>1)||aiUnderRealPressure(ai))return false;
  const tcs=entities.filter(b=>b.type==='building'&&b.btype==='TC'&&b.team===ai.team&&b.hp>0);
  if(tcs.length!==1||teamAge[ai.team]<2&&!(tcs[0].research&&tcs[0].research.target===2))return false;   // (saved for from the click on)
  return entities.reduce((n,e)=>n+(e.type==='unit'&&e.utype==='villager'&&e.team===ai.team&&e.hp>0),0)<=profile.maxVils-AI_SECOND_TC_VILS;
}
function planAISecondTC(ai,aiTC,vils,profile){
  if(!aiTC.complete||tcRefusal(ai.team)||!aiWantsSecondTC(ai,profile)||!canAfford(ai.team,BLDGS.TC.cost))return;
  const pos=findAIBuildSpot(ai,aiTC,'TC'); if(pos&&aiQuietAt(ai,pos))placeAIBuilding(ai,'TC',pos.x,pos.y);
}

const AI_HOUSE_AHEAD=10;   // the housing margin kept with wood to spare (profile.houseBuffer without)
function ensureAIHousing(ai,aiTC,profile){
  let requested=teamPopUsed(ai.team)+teamQueuedPop(ai.team);
  let plannedCap=teamPopCap(ai.team,true);
  if(plannedCap>=POP_LIMIT)return;   // housing for the whole limit stands or is going up: a house more houses no one
  let pendingHouses=entities.filter(e=>e.type==='building'&&e.team===ai.team&&e.btype==='HOUSE'&&!e.complete).length;
  // With wood to spare it builds AHEAD — a wider margin, another site at once: one house at a time, each waited for,
  // held a rich town's growth to the pace of its house-building while its food piled up. (From Feudal: the Dark Age
  // opening's wood is the lumber camp's and the barracks'.)
  let ahead=teamAge[ai.team]>=1&&resourceStore(ai.team).wood>=BLDGS.HOUSE.cost.w*6;
  let buffer=ahead?Math.max(profile.houseBuffer,AI_HOUSE_AHEAD):profile.houseBuffer;
  if(entities.some(b=>b.type==='building'&&b.btype==='TC'&&b.team===ai.team&&b!==aiTC&&b.complete&&b.hp>0))buffer=Math.max(buffer,2*profile.houseBuffer);   // (two Town Centers fill houses twice as fast)
  if(requested<plannedCap-buffer||pendingHouses>(ahead?2:1)||!canAfford(ai.team,BLDGS.HOUSE.cost))return;
  // (its wood beside the fund's wood only: a claim in another resource — a Castle's stone, never filling — held every
  // house back, and with them its population and its army)
  if(resourceStore(ai.team).wood<BLDGS.HOUSE.cost.w+(aiEcoFund(ai,profile).w||0))return;
  let pos=findAIBuildSpot(ai,aiTC,'HOUSE');
  if(pos)placeAIBuilding(ai,'HOUSE',pos.x,pos.y);
}

const AI_DROP_COVER=10;  // a drop-off "covers" resource within this radius:
                         // only build a camp for resources FARTHER than this
const AI_MAX_LCAMP=3, AI_MAX_MCAMP=2;
// A drop site is worth having with at least this many resource tiles within 4: below it a camp is retired, and
// none is founded there (else each new camp counted as spent at once and the next went up beside it).
const AI_CAMP_LIVE_MIN=3;
// A new camp keeps this far (edge to edge) from every camp of its kind — a retired one too. Retired camps don't count
// as cover (the receding line is served afresh), so the next one went up beside the last on the same thinning patch,
// retired in turn, and the next beside that: a cluster of camps in one place.
const AI_CAMP_SPACING=6;
function planAIDropSites(ai,aiTC,vils,profile){
  if(!profile.dropSites||vils.length<5)return;
  let hasBarracks=hasAIBuilding(ai,'BARRACKS');
  // Wood camps: one at the nearest forest NOT already covered by the TC or an
  // existing camp, up to a cap — short walks to a wood drop. Camps stay OUT
  // of any food drop-off's farm belt.
  // A camp whose resource has run out is retired: it neither counts against the cap nor "covers" the ground the
  // receding wood/ore line moved to (AoE2: a new camp at the new edge) — else late-game trips grew without bound.
  const tcs=entities.filter(e=>e.type==='building'&&e.team===ai.team&&e.btype==='TC');
  const campLive=(c,terrs)=>terrs.some(t=>countResourceTilesNear(t,c.x,c.y,4)>=AI_CAMP_LIVE_MIN);
  let lcamps=entities.filter(e=>e.type==='building'&&e.team===ai.team&&e.btype==='LCAMP'&&campLive(e,[TERRAIN.FOREST]));
  // (one in the Dark Age — AoE2's single woodline: three by minute 3 sank 300 wood into 4 choppers)
  if(lcamps.length<(teamAge[ai.team]===0?1:AI_MAX_LCAMP)&&canAfford(ai.team,BLDGS.LCAMP.cost)&&aiEcoFundClear(ai,profile,BLDGS.LCAMP.cost)){
    let woodDrops=[...tcs,...lcamps], allL=entities.filter(e=>e.type==='building'&&e.team===ai.team&&e.btype==='LCAMP');
    let pos=findAIDropSite(ai,TERRAIN.FOREST,'LCAMP',aiTC,true,woodDrops,AI_DROP_COVER,allL);
    if(pos)placeAIBuilding(ai,'LCAMP',pos.x,pos.y);
  }
  // The Mill on the berries comes before the Barracks (AoE2: sheep → wood → berries): gated behind it, berries went
  // unpicked until Feudal.
  if(vils.length>=6&&!hasAIBuilding(ai,'MILL')&&canAfford(ai.team,BLDGS.MILL.cost)){
    let pos=findAIDropSite(ai,TERRAIN.BERRIES,'MILL',aiTC);
    // No workable berry patch (eaten out, unscouted, or unplaceable): once
    // the team FARMS, the Mill founds by the farm belt instead — without
    // this the mill (and its farm techs, horse_collar/heavy_plow) never
    // existed in whole matches (user caught it: 0 mills at 40k ticks).
    if(!pos&&aiFarms(ai).length)
      pos=findAIBuildSpot(ai,aiTC,'MILL');
    if(pos)placeAIBuilding(ai,'MILL',pos.x,pos.y);
  }
  // Bank resources for the upcoming barracks — but only while we can't yet
  // afford it. Holding once the cost is covered (placement failing on a
  // cramped map) would deadlock the whole eco chain: no mining camp,
  // and planAIFarming also gates on the barracks.
  if(!hasBarracks&&vils.length>=profile.barracksVil-1&&!canAfford(ai.team,BLDGS.BARRACKS.cost))return;
  // Mining camps serve BOTH gold and stone: one at a far gold deposit AND one
  // at a far stone deposit (each only if beyond AI_DROP_COVER of the TC / an
  // existing camp) — from Feudal, when gold and stone start to matter.
  let mcamps=entities.filter(e=>e.type==='building'&&e.team===ai.team&&e.btype==='MCAMP'&&campLive(e,[TERRAIN.GOLD,TERRAIN.STONE]));
  if(vils.length>=7&&hasBarracks&&teamAge[ai.team]>=1&&mcamps.length<AI_MAX_MCAMP){
    let drops=[...tcs,...mcamps], allM=entities.filter(e=>e.type==='building'&&e.team===ai.team&&e.btype==='MCAMP');
    for(let ore of [TERRAIN.GOLD,TERRAIN.STONE]){
      // (the FIRST camp skips the fund, like the Mill: the claims are techs whose gold the camp mines — waiting on them
      // kept miners walking to the TC for 25 000 ticks)
      if(mcamps.length>=AI_MAX_MCAMP||!canAfford(ai.team,BLDGS.MCAMP.cost)||(mcamps.length&&!aiEcoFundClear(ai,profile,BLDGS.MCAMP.cost)))break;
      let pos=findAIDropSite(ai,ore,'MCAMP',aiTC,true,drops,AI_DROP_COVER,allM);
      if(pos){ let b=placeAIBuilding(ai,'MCAMP',pos.x,pos.y); if(b){mcamps.push(b);drops.push(b);allM.push(b);} }
    }
  }
}

function planAITowers(ai,aiTC,vils,profile){
  let maxTowers=profile.maxTowers||0;
  if(vils.length<8||maxTowers<=0)return;
  // Combined bastion cap: stone Watch Towers AND wooden PTOWERs both count, so
  // a PTOWER that later upgrades to a Tower still occupies its one slot.
  let bastions=entities.filter(e=>e.type==='building'&&e.team===ai.team&&isTowerBtype(e.btype)).length;
  if(bastions>=maxTowers)return;
  // Prefer a stone Watch Tower once Feudal + stone allow it; otherwise the
  // wooden PTOWER (dark-age bastion, wood-only), which the wall stone-upgrade
  // pass later promotes (WALL_STONE_MATCH: PTOWER→TOWER).
  // Barracks fund outranks bastions (aiBarracksFundClear).
  let type=null;
  if(isUnlocked(ai.team,'TOWER')&&canAfford(ai.team,BLDGS.TOWER.cost)&&aiBarracksFundClear(ai,BLDGS.TOWER.cost.w||0)&&aiEcoFundClear(ai,profile,BLDGS.TOWER.cost,true))type='TOWER';
  else if(canAfford(ai.team,BLDGS.PTOWER.cost)&&aiBarracksFundClear(ai,BLDGS.PTOWER.cost.w||0)&&aiEcoFundClear(ai,profile,BLDGS.PTOWER.cost,true))type='PTOWER';
  if(!type)return;
  // A waller's bastion MUST go on the wall (gate flank → corners → resource
  // side); wait for a wall segment rather than eating the cap on a
  // freestanding tower. Only a non-walling AI falls back to a freestanding spot.
  let pos=findAIWallDefenseSpot(ai);
  // Pre-wall there ARE no wall spots (walls come at wallAge) — the wall-
  // spot gate alone meant no bastion of either kind before Castle (sim-
  // proven: 0 ever built). Freestanding by the TC is correct for the
  // dark-age PTOWER always, and for a stone TOWER once the town has
  // actually been raided; the wall ring later grows around it.
  if(!pos&&(type==='PTOWER'||ai.lastBaseHitTick!=null||!profile.walls))
    pos=findAIBuildSpot(ai,aiTC,type);
  if(pos)placeAIBuilding(ai,type,pos.x,pos.y);
}

// THE SHORE'S TOWER: an enemy boat has shot at its shore (aiSeaRaiders) — one tower by its Dock, its own slot past
// maxTowers (the town's bastion guards the land side). A tower outranges the archers aboard and outlasts any boat sent
// at them. On the land nearest the Dock, a tile clear of its landing; raster order, strict <: deterministic.
const AI_SHORE_TOWER_R=5;
function aiShoreTowerOwed(ai,profile){
  if(!ai.seaRaided||!(profile.navy>0)||!((profile.maxTowers||0)>0))return null;
  const dock=aiDock(ai.team); if(!dock||!dock.complete)return null;
  const c=footprintCenter(dock);
  for(const e of entities) if(e.type==='building'&&e.team===ai.team&&isTowerBtype(e.btype)&&dist(e,c)<=AI_SHORE_TOWER_R+1)return null;
  return dock;
}
function planAIShoreTower(ai,aiTC,vils,profile){
  if(!ai.seaRaided&&profile.navy>0&&aiSeaRaiders(ai,aiTC).length)ai.seaRaided=true;
  const dock=aiShoreTowerOwed(ai,profile); if(!dock||vils.length<8)return;
  let type=null;
  if(isUnlocked(ai.team,'TOWER')&&canAfford(ai.team,BLDGS.TOWER.cost)&&aiEcoFundClear(ai,profile,BLDGS.TOWER.cost,true))type='TOWER';
  else if(canAfford(ai.team,BLDGS.PTOWER.cost)&&aiEcoFundClear(ai,profile,BLDGS.PTOWER.cost,true))type='PTOWER';
  if(!type)return;
  const c=footprintCenter(dock), cx=Math.round(c.x), cy=Math.round(c.y), R=AI_SHORE_TOWER_R; let best=null,bd=Infinity;
  for(let y=cy-R;y<=cy+R;y++)for(let x=cx-R;x<=cx+R;x++){
    const d=(x-cx)*(x-cx)+(y-cy)*(y-cy); if(d>=bd||!inMapBounds(x,y))continue;
    if(x>=dock.x-1&&x<dock.x+dock.w+1&&y>=dock.y-1&&y<dock.y+dock.h+1)continue;
    if(canPlace(type,x,y,ai.team)){bd=d;best={x,y};}
  }
  if(best)placeAIBuilding(ai,type,best.x,best.y);
}

// ---- AI DEFENSIVE WALLS ----
// Builds a square wall ring around the AI town center, closed with gates so
// the AI's own villagers/army can still path out. The ring plan is computed
// once and cached; repeated calls resume the next unfinished tile.
function planAIWalls(ai,aiTC,vils,profile){
  if(!profile.walls||vils.length<profile.wallVils)return;
  // Barracks before walls (AoE2 build order): the ring's wood sink kept the
  // bank permanently under the barracks price — defense that can't train a
  // single spearman defends nothing.
  if(!hasAIBuilding(ai,'BARRACKS'))return;
  // Economy before fortifications: walling in Dark/Feudal drained the wood
  // farms needed and stalled the age climb (self-play finding). Hold the ring
  // until the profile's `wallAge` (Castle for medium/hard — aging beats early
  // fortifying, self-play-confirmed; easy walls at Feudal so its ring is
  // visible before its slow Castle timing). Reactive defenses (planAITowers /
  // findAIWallDefenseSpot) still run independently.
  if((teamAge[ai.team]||0) < (profile.wallAge!==undefined?profile.wallAge:(profile.maxAge||2)))return;
  // Survey before fortifying: the ring is planned on tiles the team has
  // actually SEEN. The scout's base-survey lap (controlAIScouts) walks the
  // ring band — without this gate, canPlace's explored check
  // (tileHiddenForTeam) would reject unexplored ring segments forever.
  if(!ai.baseSurveyed)return;
  if(!ai.wallPlan)ai.wallPlan=computeAIWallRing(ai,aiTC,profile.wallRadius*aiScale());
  let plan=ai.wallPlan;

  // GATE-FIRST construction: the reserved gate-pair tiles (computeAIWallRing)
  // are built before anything else and the GATE dropped as soon as both are
  // walls — a gate can only be placed by consuming adjacent walls, and from
  // that moment the base is NEVER sealed off from its resource camps while
  // the ring closes.
  // UNDER-ATTACK DOCTRINE: walls are PREPARATION, not reaction. In a
  // war-state (aiRecentlyRaided) every wall SPEND path below pauses — wall
  // wood mid-raid buys nothing while the barracks/farms starve. Bookkeeping,
  // egress carving and the self-heal done-flag scan KEEP running.
  let pressured=aiRecentlyRaided(ai);
  let gatePairs=ai.gatePairs||[];
  ai.gatesDone=ai.gatesDone||{};
  let wallAt=(x,y)=>buildingAtTile(x,y,en=>en.team===ai.team&&isWallBtype(en.btype)), isWallAt=(x,y)=>!!wallAt(x,y);
  let isGateAt=(x,y)=>entities.some(en=>en.type==='building'&&en.team===ai.team&&isGateBtype(en.btype)&&en.x>=x-1&&en.x<=x&&en.y>=y-1&&en.y<=y);
  // A reserved gate tile taken by a building since (a Castle, a house) can never take the gate: the run moves along
  // its side, onto tiles still open or our palisade (a gate goes on its own material's wall) — else that gate is
  // dropped (egress, below, still opens a sealed ring).
  for(let gi=0;gi<gatePairs.length;gi++){ let pair=gatePairs[gi];
    if(ai.gatesDone[gi]||!pair.some(p=>{ let b=buildingAtTile(p.x,p.y,()=>true); return !!b&&!isWallBtype(b.btype)&&!isGateBtype(b.btype); }))continue;
    let pt=pair.map(p=>plan.find(t=>t.x===p.x&&t.y===p.y)).filter(Boolean), side=pt.length?pt[0].side:null;
    pt.forEach(t=>t.isGatePair=false);
    gatePairs[gi]=(side&&aiReserveGateRun(plan,side,t=>walkable(t.x,t.y)||isWallAt(t.x,t.y)))||[];
  }
  if(!pressured)aiAddGate(ai,plan,aiTC,profile);
  gatePairs=ai.gatePairs||[];
  gatePairs.forEach((pair,gi)=>{
    if(!pair.length)return;
    let gc=pair[Math.floor(pair.length/2)]; // centre tile — the gate anchor
    if(ai.gatesDone[gi]){
      if(isGateAt(gc.x,gc.y))return;   // gate still standing → nothing to do
      ai.gatesDone[gi]=false;          // gate was destroyed → rebuild it
    }
    if(isGateAt(gc.x,gc.y)){ai.gatesDone[gi]=true;return;}
    if(pressured)return;               // spend path — paused under attack
    let allWalls=pair.every(p=>isWallAt(p.x,p.y));
    if(!allWalls){
      pair.forEach(p=>{
        // SAME spend gate as the rest of the ring (the while-loop below).
        // Without aiEcoFundClear here the gate tiles were the one wall the AI
        // could always afford — 2 wood, no eco-fund reserve — so a starved
        // base built its gates and none of the wall they belong to. Orphan
        // gates: 3 gates, 0 walls, wood spent on a door with no house.
        if(!isWallAt(p.x,p.y)&&canAfford(ai.team,BLDGS.WALL.cost)
           &&aiEcoFundClear(ai,profile,BLDGS.WALL.cost)){
          let b=placeAIBuilding(ai,'WALL',p.x,p.y);
          if(b){let pt=plan.find(t=>t.x===p.x&&t.y===p.y); if(pt)pt.done=true;}
        }
      });
    } else {
      // Drop the gate on the CENTRE tile: gateFootprint's centred branch then
      // consumes all three reserved walls → a full 3-tile gate.
      let b=placeAIBuilding(ai,pair.every(p=>wallAt(p.x,p.y).btype==='SWALL')?'SGATE':'GATE',gc.x,gc.y);
      if(b){
        ai.gatesDone[gi]=true;
        ai.gateBuilt=true;               // at least one gate up → satisfies the ring-close/egress logic
        ai.gateTile=ai.gateTile||{x:gc.x,y:gc.y};
        pair.forEach(p=>plan.forEach(t=>{if(t.x===p.x&&t.y===p.y)t.done=true;}));
      }
    }
  });

  // ---- Honest enclosure state (the single source of truth) ----
  // `sealed` = an enemy genuinely CANNOT flood-reach the TC; egress = our own
  // army genuinely CAN flood-reach outside. Computed once per call, reused below.
  let wr=ai.wallRadiusUsed||Math.round(profile.wallRadius*aiScale());
  let sealed=aiBaseSealed(aiTC,wr);
  let rescueActive=plan.some(pt=>pt.rescueOpenUntil&&tick<pt.rescueOpenUntil);

  // Stone upgrade (AoE2: palisade → stone from Feudal on): only once actually
  // sealed and gated. GATES first (the funnel point), paced ≤4/decision, priced
  // exactly with a small stone float so it never outbids towers.
  if(sealed&&ai.gateBuilt&&!pressured&&profile.stoneForts&&isUnlocked(ai.team,'SWALL')){
    let waiting=new Set(gatePairs.filter((p,gi)=>!ai.gatesDone[gi]).flat().map(p=>p.x+','+p.y));   // (a gate to come: its three walls stay of one kind)
    let pals=entities.filter(en=>en.type==='building'&&en.team===ai.team&&!waiting.has(en.x+','+en.y)&&
      (en.btype==='WALL'||en.btype==='GATE'||en.btype==='PTOWER')&&en.complete&&en.hp>0);
    // GATES first (the funnel), then walls, then PTOWER bastions (PTOWER→TOWER
    // via WALL_STONE_MATCH); id tiebreak keeps it deterministic.
    let upOrder=b=>b.btype==='GATE'?0:(b.btype==='PTOWER'?2:1);
    pals.sort((a,b)=>upOrder(a)-upOrder(b)||a.id-b.id);
    let pick=[],stoneCost=0,bank=resourceStore(ai.team).stone;
    for(let en of pals){
      if(pick.length>=4)break;
      let c=BLDGS[WALL_STONE_MATCH[en.btype]].cost.s||0;
      if(stoneCost+c+50>bank)continue; // skip what we can't afford (a pricey gate must not block cheap walls)
      stoneCost+=c;
      pick.push(en);
    }
    if(pick.length&&aiHand(ai,'upgrade',HAND.TIDY))execUpgradeWalls({unitIds:pick.map(w=>w.id)},ai.team);
  }

  // Egress: the base is sealed to enemies but our army can't get out (no gate,
  // or the gate/opening was destroyed or walled off). Carve one. A rescue hole
  // held open for a trapped worker already IS an opening — don't double-breach.
  if(sealed&&!rescueActive&&!armyCanReachEnemy(ai,aiTC)){
    if(!ai.gateBuilt){
      let result=resolveAIGate(ai,plan,aiTC);
      if(result==='satisfied'){ ai.gateBuilt=true; }
      else if(result){ let b=placeAIBuilding(ai,'GATE',result.x,result.y); if(b)ai.gateBuilt=true; }
      else { breachAIWallRing(ai,plan,aiTC); ai.gateBuilt=true; }
    } else {
      breachAIWallRing(ai,plan,aiTC); // gate existed but egress is blocked → reopen
    }
  }

  // Self-heal: re-queue every plan tile that is a GENUINE open gap, judged
  // from ACTUAL tile state (wallTileSealed) — catches chopped-forest seams
  // and destroyed segments. Keeps the sole-egress opening and rescue holes
  // open, and won't rebuild into a siege.
  if(!sealed||!plan.every(pt=>pt.done)){
    let gt=ai.gateTile;
    let foes=entities.filter(en=>en.type==='unit'&&en.hp>0&&isEnemyOf(ai.team,en));
    let hasRealGate=entities.some(e=>e.type==='building'&&e.team===ai.team&&isGateBtype(e.btype)&&e.hp>0);
    plan.forEach(pt=>{
      if(pt.rescueOpenUntil&&tick<pt.rescueOpenUntil)return; // held open to free a trapped worker
      if(gt&&pt.x===gt.x&&pt.y===gt.y&&!hasRealGate)return; // sole egress — keep it open
      if(wallTileSealed(pt,ai.team)){pt.done=true;return;}  // truly sealed (own bldg / terrain) → done
      if(foes.some(u=>Math.abs(u.x-pt.x)+Math.abs(u.y-pt.y)<=4))return; // active breach — don't rebuild into the assault
      pt.done=false; // genuine open gap → re-queue
    });
  }
  if(plan.every(pt=>pt.done))return; // ring physically complete — nothing to build

  // Place wall tiles (capped per call). `done` means SEALED — set only when a
  // wall was actually placed, terrain permanently seals the tile, or an
  // unreachable case is proven harmless; never on a silent failure. Failed
  // placements back off and retry.
  let placedThisCall=0, iters=0;
  let {x:wtcx, y:wtcy} = centerTile(aiTC);
  let BACKOFF=Math.max(T30(120),profile.decisionInterval*2);
  // Stone straight away where it can pay (no palisade to pay for twice), else palisade (the upgrade pass turns it
  // later). Gate tiles stay palisade: the gate goes on its own material's wall (gateFootprint).
  let gateTile=new Set(gatePairs.flat().map(p=>p.x+','+p.y));
  let pieceFor=t=>!gateTile.has(t.x+','+t.y)&&profile.stoneForts&&isUnlocked(ai.team,'SWALL')&&canAfford(ai.team,BLDGS.SWALL.cost)
    &&aiEcoFundClear(ai,profile,BLDGS.SWALL.cost)?'SWALL':canAfford(ai.team,BLDGS.WALL.cost)&&aiEcoFundClear(ai,profile,BLDGS.WALL.cost)?'WALL':null;
  while(!pressured&&placedThisCall<8&&iters<40){
    iters++;
    let next=plan.find(t=>!t.done&&!(t.buildBackoffUntil>tick));
    if(!next)break;
    let bt=pieceFor(next); if(!bt)break;
    if(terrainBarrier(next.x,next.y)){ next.done=true; continue; } // terrain permanently seals it
    if(ringPieceAt(next.x,next.y,ai.team)){ next.done=true; continue; } // already ours
    // Can't reach to build? Only abandon (mark done) if the base is sealed WITHOUT
    // this tile — otherwise it's a real hole we just can't reach yet, so back off
    // and retry rather than lying that it's sealed.
    if(!pathReaches(wtcx,wtcy,next.x,next.y,aiTC.id)){
      if(aiBaseSealed(aiTC,wr,next)){ next.done=true; }
      else next.buildBackoffUntil=tick+BACKOFF;
      continue;
    }
    if(!aiHandOpen(ai,'wall',HAND.TIDY))break;
    let b=placeAIBuilding(ai,bt,next.x,next.y);
    if(b){ next.done=true; placedThisCall++; }
    else next.buildBackoffUntil=tick+BACKOFF; // transient block (unit on tile, etc.) → retry, don't lie
  }
}


// The runs a gate could take on a ring side: [left, centre, right] (or top/mid/bottom) of the ring tiles that ok(t)
// allows and no other gate holds, all of one kind of wall. at: the centre along the side; opens: onto clear ground both ways.
function aiGateRuns(tiles,side,ok){
  let horiz=(side==='N'||side==='S'), axis=t=>horiz?t.x:t.y;
  let st=tiles.filter(t=>t.side===side&&!t.isGatePair&&ok(t));
  st.sort((a,b)=>axis(a)-axis(b)||a.x-b.x||a.y-b.y); // deterministic tiebreak (never lean on sort stability)
  let byAxis=new Map(st.map(t=>[axis(t),t]));
  let stone=t=>!!buildingAtTile(t.x,t.y,b=>b.btype==='SWALL');
  let opens=t=>[-2,-1,1,2].every(k=>walkable(t.x+(horiz?0:k),t.y+(horiz?k:0)));
  return st.map(m=>{ let l=byAxis.get(axis(m)-1), n=byAxis.get(axis(m)+1);
    return l&&n&&stone(l)===stone(m)&&stone(n)===stone(m)?{run:[l,m,n],at:axis(m),opens:opens(m)}:null; }).filter(Boolean);
}
function aiHoldGateRun(run){ run.forEach(t=>t.isGatePair=true); return run.map(t=>({x:t.x,y:t.y})); }
// Reserve one: the nearest to `want` along the side (its middle, unless given) that opens onto clear ground, else the
// nearest; null if there is none.
function aiReserveGateRun(tiles,side,ok,want){
  let runs=aiGateRuns(tiles,side,ok); if(!runs.length)return null;
  if(want===undefined)want=runs[runs.length>>1].at;
  let best=null, least=Infinity;
  for(let r of runs){ let d=Math.abs(r.at-want)+(r.opens?0:1000); if(d<least){ least=d; best=r; } }
  return aiHoldGateRun(best.run);
}
// Where the straight way from (cx,cy), inside, out to (x,y) crosses the ring: its tile, or null (it stays inside; the sea)
function aiRingCrossing(tiles,cx,cy,x,y){
  let at=new Map(tiles.map(t=>[t.x+','+t.y,t])), dx=x-cx, dy=y-cy, n=Math.ceil(Math.max(Math.abs(dx),Math.abs(dy)))*2;
  for(let i=1,px=cx,py=cy;i<=n;i++){ let nx=Math.round(cx+dx*i/n), ny=Math.round(cy+dy*i/n);
    let t=at.get(nx+','+ny)||nx!==px&&ny!==py&&(at.get(nx+','+py)||at.get(px+','+ny)); if(t)return t; px=nx; py=ny; }   // (a slanted run: across its corner)
  return null;
}
// ANOTHER GATE as the town outgrows its first ones: in its standing wall, where it saves the most walking to its camps
// (2 each) and its villagers at work — by how far along the ring each way out crosses from a gate — once that is
// AI_GATE_GAIN tiles in all.
const AI_GATE_GAIN=16, AI_GATE_APART=6;
function aiAddGate(ai,plan,aiTC,profile){
  if(!ai.gateBuilt||ai.gatePairs.some((p,gi)=>p.length&&!ai.gatesDone[gi]))return;   // (one at a time)
  let gates=entities.filter(e=>e.type==='building'&&e.team===ai.team&&isGateBtype(e.btype)&&e.hp>0).map(centerTile);
  if(!gates.length||gates.length>=Math.max(3,Math.min(6,Math.round(plan.length/16)))||!aiEcoFundClear(ai,profile,BLDGS[isUnlocked(ai.team,'SGATE')?'SGATE':'GATE'].cost))return;
  let {x:cx,y:cy}=centerTile(aiTC), ways=[], far=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
  for(let e of entities){ if(e.team!==ai.team||e.hp<=0)continue;
    let camp=e.type==='building'&&(e.btype==='LCAMP'||e.btype==='MCAMP'||e.btype==='MILL'), w=camp?centerTile(e):e.utype==='villager'&&e.gatherX>=0?{x:e.gatherX,y:e.gatherY}:null;
    let t=w&&aiRingCrossing(plan,cx,cy,w.x,w.y); if(t)ways.push({t,n:camp?2:1,off:Math.min(...gates.map(g=>far(g,t)))}); }
  let ours=t=>{ let b=buildingAtTile(t.x,t.y,b=>b.team===ai.team&&isWallBtype(b.btype)); return !!b&&b.complete; };
  let best=null, most=AI_GATE_GAIN-1;
  for(let side of ['N','S','W','E'])for(let r of aiGateRuns(plan,side,ours)){ let c=r.run[1];
    if(!r.opens||gates.some(g=>far(g,c)<AI_GATE_APART))continue;
    let saved=0; for(let w of ways)saved+=w.n*Math.max(0,w.off-far(w.t,c));
    if(saved>most){ most=saved; best=r; } }
  if(best)ai.gatePairs.push(aiHoldGateRun(best.run));
}

// Tears down one of the AI's own wall tiles on the most useful side so the
// army can leave a ring that ended up fully sealed (no walkable opening and
// no placeable gate). A real player would delete a wall segment here too.
function breachAIWallRing(ai,plan,aiTC){
  let ranked=rankedWallSides(ai,aiTC);
  for(let side of ranked){
    let sideTiles=plan.filter(t=>t.side===side);
    let mid=Math.floor(sideTiles.length/2);
    let ordered=[sideTiles[mid],...sideTiles];
    for(let t of ordered){
      if(!t)continue;
      let w=entities.find(en=>en.type==='building'&&en.team===ai.team&&isWallBtype(en.btype)&&en.x===t.x&&en.y===t.y);
      if(w){
        // Through the normal deletion path (the player's Delete key), not
        // direct entities/map surgery — surgery skips death FX and leaves
        // ghost references if the player had the wall selected.
        deleteOwnedEntity(w);
        ai.gateTile={x:t.x,y:t.y};
        return true;
      }
    }
  }
  return false;
}

// ---- HONEST ENCLOSURE PRIMITIVES ----
// One ground-truth answer to "is my base sealed?" built on the SAME walkable()
// units actually path with — so the check can never disagree with reality.

// Impassable natural terrain (a free wall). NOT the same as "a wall is here".
function terrainBarrier(x,y){
  if(x<0||y<0||x>=MAP||y>=MAP)return true;
  let t=map[y]&&map[y][x]; if(!t)return true;
  return isSeaTile(t)||t.t===TERRAIN.FOREST||t.t===TERRAIN.GOLD||t.t===TERRAIN.STONE||t.t===TERRAIN.BERRIES;
}

// What already stands in a ring tile: one of our wall pieces (even an unstarted foundation — it's being built), or
// another building of ours an enemy can't walk across. A farm, the TC's courtyard or a bare foundation is open
// ground: the tile still needs its wall.
function ringPieceAt(x,y,team){
  let b=buildingAtTile(x,y,en=>en.team===team);
  return !!b&&(isWallBtype(b.btype)||isGateBtype(b.btype)||isTowerBtype(b.btype)||!walkable(x,y,-1,true));
}
// A plan tile counts as SEALED only if something impassable-to-an-enemy is
// actually on it NOW: an allied building or barrier terrain — so a
// chopped-forest seam reads as a genuine open gap and gets re-queued.
function wallTileSealed(pt,team){
  if(ringPieceAt(pt.x,pt.y,team))return true;
  if(terrainBarrier(pt.x,pt.y))return true;
  return false;
}

// Ground truth: can an ENEMY reach the TC from outside RIGHT NOW? Bounded
// flood inward from the box boundary through enemy-passable ground.
// ignoreUnits=true → transient units don't count as walls; 8-connected but NO
// diagonal corner-cutting, matching findPath. A CLOSED gate blocks, but an
// OPEN gate is passable to anyone, so it counts as a hole (walkable(-1) reads
// every gate as closed, so isOpen is tested explicitly). `extraBlock`
// optionally treats one tile as walled. Returns true = SEALED.
// Flood-fill scratch for the base checks below: per-tile stamps (seen, and a pass() answer cached per call) instead of
// string-keyed Sets — a call bumps the stamp, nothing to clear. Pure caches: the fills visit and answer as before.
let _ffGen=0, _ffSeen=null, _ffPass=null, _ffPassGen=null;
function ffBegin(){
  if(!_ffSeen||_ffSeen.length!==MAP*MAP){_ffSeen=new Int32Array(MAP*MAP);_ffPass=new Uint8Array(MAP*MAP);_ffPassGen=new Int32Array(MAP*MAP);_ffGen=0;}
  if(++_ffGen>=2147483647){_ffSeen.fill(0);_ffPassGen.fill(0);_ffGen=1;}
  return _ffGen;
}
const ffCached=(gen,pass)=>(x,y)=>{if(x<0||y<0||x>=MAP||y>=MAP)return pass(x,y);const i=x+y*MAP; // (off the map: asked straight, never aliased)
  if(_ffPassGen[i]!==gen){_ffPassGen[i]=gen;_ffPass[i]=pass(x,y)?1:0;}return _ffPass[i]===1;};
// WITH BOATS IN THE GAME (a sea round the land: COAST_BELT) the shore is no wall — it is where an enemy lands. The
// BEACH: the sea and the ground a boat puts its people ashore on (within BOAT_LAND_R of the water). It is OUTSIDE:
// the ring turns along it, a tile inside it (computeAIWallRing); the seal check starts outsiders on it; the army is out
// of its town once it stands on it. A grid made once a map (the sea's tiles never change): derived, peer-local.
let _beachMap=null, _beach=null;
function aiBeach(x,y){
  if(!COAST_BELT)return false;
  if(x<0||y<0||x>=MAP||y>=MAP)return true;
  if(_beachMap!==map||_beach.length!==MAP*MAP){ _beachMap=map; _beach=new Uint8Array(MAP*MAP);
    for(let ty=0;ty<MAP;ty++)for(let tx=0;tx<MAP;tx++){ if(!isSeaTile(map[ty][tx]))continue;
      for(let dy=-BOAT_LAND_R;dy<=BOAT_LAND_R;dy++)for(let dx=-BOAT_LAND_R;dx<=BOAT_LAND_R;dx++){ const nx=tx+dx, ny=ty+dy; if(nx>=0&&ny>=0&&nx<MAP&&ny<MAP)_beach[nx+ny*MAP]=1; } } }
  return _beach[x+y*MAP]===1;
}
function aiBaseSealed(aiTC,radius,extraBlock){
  let {x:cx, y:cy} = centerTile(aiTC);
  let R=Math.round(radius)+6, slack=2;
  let loX=Math.max(0,cx-R),hiX=Math.min(MAP-1,cx+R),loY=Math.max(0,cy-R),hiY=Math.min(MAP-1,cy+R);
  let pass0=(x,y)=>{
    if(extraBlock&&x===extraBlock.x&&y===extraBlock.y)return false;
    if(walkable(x,y,-1,true))return true;
    let t=map[y]&&map[y][x];
    if(t&&t.occupied){ let o=entitiesById.get(t.occupied);
      if(o&&isGateBtype(o.btype)&&o.isOpen){ let horiz=o.w>=o.h, idx=horiz?(x-o.x):(y-o.y);
        if(idx===Math.floor(Math.max(o.w,o.h)/2))return true; } } // open gate = doorway hole
    return false;
  };
  const gen=ffBegin(), pass=ffCached(gen,pass0), seen=_ffSeen;
  let q=[], head=0;
  let seed=(x,y)=>{ let k=x+y*MAP; if(seen[k]!==gen&&pass(x,y)){seen[k]=gen;q.push([x,y]);} };
  // Outsiders come in from the box's edges — not where it's clamped to the map border: the map edge is a wall (a
  // corner base's ring omits those sides), so seeding there started INSIDE and no corner ring ever read sealed.
  const W0=cx-R>=0, E0=cx+R<=MAP-1, N0=cy-R>=0, S0=cy+R<=MAP-1;
  for(let x=loX;x<=hiX;x++){ if(N0)seed(x,loY); if(S0)seed(x,hiY); }
  for(let y=loY;y<=hiY;y++){ if(W0)seed(loX,y); if(E0)seed(hiX,y); }
  if(COAST_BELT)for(let y=loY;y<=hiY;y++)for(let x=loX;x<=hiX;x++)if(aiBeach(x,y))seed(x,y);   // (…and from the beach: landed)
  while(head<q.length){ let e=q[head++], x=e[0], y=e[1];
    if(Math.abs(x-cx)<=slack&&Math.abs(y-cy)<=slack)return false; // outside reached the TC → leak
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){ if(!dx&&!dy)continue;
      let nx=x+dx,ny=y+dy; if(nx<loX||ny<loY||nx>hiX||ny>hiY)continue; let k=nx+ny*MAP;
      if(seen[k]===gen||!pass(nx,ny))continue;
      if(dx&&dy&&(!pass(x+dx,y)||!pass(x,y+dy)))continue; // no corner-cut through a wall seam
      seen[k]=gen; q.push([nx,ny]); } }
  return true;
}

// Symmetric honest egress check: can OUR army get out? Flood from the TC
// courtyard through OWN-passable ground (walker=aiTC → our gates OPEN, our
// walls block). A ring is healthy when aiBaseSealed && armyCanReachEnemy.
function armyCanReachEnemy(ai,aiTC){
  let {x:cx, y:cy} = centerTile(aiTC);
  let R=(ai.wallRadiusUsed||8)+6;
  let loX=Math.max(0,cx-R),hiX=Math.min(MAP-1,cx+R),loY=Math.max(0,cy-R),hiY=Math.min(MAP-1,cy+R);
  const gen=ffBegin(), pass=ffCached(gen,(x,y)=>walkable(x,y,aiTC.id,true)), seen=_ffSeen;
  let sx=cx,sy=cy,seed=false;
  for(let r2=1;r2<=3&&!seed;r2++)for(let dy=-r2;dy<=r2&&!seed;dy++)for(let dx=-r2;dx<=r2&&!seed;dx++){
    if(pass(cx+dx,cy+dy)){sx=cx+dx;sy=cy+dy;seed=true;} }
  if(!seed)return true; // no courtyard to escape from → don't force a self-breach
  seen[sx+sy*MAP]=gen; let q=[[sx,sy]], head=0;
  while(head<q.length){ let e=q[head++], x=e[0], y=e[1];
    if((x<=loX&&cx-R>=0)||(y<=loY&&cy-R>=0)||(x>=hiX&&cx+R<=MAP-1)||(y>=hiY&&cy+R<=MAP-1)||aiBeach(x,y))return true; // reached a box edge → army can leave (not the map border: inside a corner ring)
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){ if(!dx&&!dy)continue;
      let nx=x+dx,ny=y+dy; if(nx<loX||ny<loY||nx>hiX||ny>hiY)continue; let k=nx+ny*MAP;
      if(seen[k]===gen||!pass(nx,ny))continue;
      if(dx&&dy&&(!pass(x+dx,y)||!pass(x,y+dy)))continue;
      seen[k]=gen; q.push([nx,ny]); } }
  return false;
}

function computeAIWallRing(ai,tc,radius){
  let {x:cx, y:cy} = centerTile(tc); // build the ring around its center
  let baseR=Math.max(4,Math.round(radius));
  // Economy-radius growth (AoE2 "wall along the treeline"): grow the radius
  // just enough to run the wall OUTSIDE the close resource camps instead of
  // slicing between the TC and them. BOUNDED by GROW_CAP: a farther camp
  // stays outside (gated per-side + towered, see planAITowers) so the wall
  // never balloons into an indefensible perimeter. The grown radius is stored
  // in ai.wallRadiusUsed, and aiBaseSealed floods radius+6 — its seal check
  // widens in lock-step automatically.
  const GROW_CAP=4;
  let r=baseR;
  entities.forEach(c=>{
    if(c.type!=='building'||c.team!==ai.team)return;
    // Only COMPACT resources (gold/stone via MCAMP, berries via MILL) drive
    // growth. NOT lumber camps: a forest always STRADDLES the wall, so
    // enclosing an LCAMP has villagers crossing the wall every trip — the
    // rescue wall-break + self-heal rebuild oscillation. AoE2 walls the base,
    // not forests.
    if(c.btype!=='MCAMP'&&c.btype!=='MILL')return;
    let cheb=Math.max(Math.abs((c.x+0.5)-cx),Math.abs((c.y+0.5)-cy));
    if(cheb>r&&cheb<=baseR+GROW_CAP)r=Math.ceil(cheb+1); // wall runs just beyond this camp
  });
  r=Math.min(r,baseR+GROW_CAP);
  // Remember the geometry so the honest seal-check (aiBaseSealed) bounds its
  // flood to this base (it reads ai.wallRadiusUsed via planAIWalls).
  // ---- BARRIER-ANCHORED SIDES ----
  // A ring tile on impassable terrain needs NO wall: terrainBarrier already
  // seals it and the placement loop marks it done without spending. So each
  // side slides outward within a band and takes the offset needing the FEWEST
  // BUILT tiles — the ring hugs forest/water/ore instead of running a full
  // square across open ground. On this map that buys up to 1.9x the enclosed
  // area for a THIRD fewer tiles (measured); where no cover exists it simply
  // returns the old square, so it never costs more than before.
  // Still a RECTANGLE: sides stay N/S/W/E so gate-by-side, the seal flood and
  // the egress carve all keep working. Chopped-forest seams are already
  // re-queued by the self-heal pass (wallTileSealed), which is what makes
  // anchoring on forest safe here.
  const SIDE_BAND=6;
  let rr={N:r,S:r,W:r,E:r};
  // Cost of one candidate side. Barrier tiles are FREE (terrain seals them).
  // A tile already holding one of our own non-wall buildings is worse than
  // open ground, not equal to it: the wall loop marks it done and the
  // perimeter inherits a 550hp house where an 1800hp wall belongs. Weighted
  // rather than forbidden, so a base boxed in by its own town still gets a
  // ring — it just prefers a line that misses the houses.
  const OWN_BLDG_PENALTY=4;
  const tileCost=(x,y)=>{
    if(terrainBarrier(x,y)) return 0;
    let b=buildingAtTile(x,y,en=>en.team===ai.team);
    if(b && !isWallBtype(b.btype) && !isGateBtype(b.btype) && !isTowerBtype(b.btype)) return OWN_BLDG_PENALTY;
    return 1;
  };
  const sideBuilt=(side,off)=>{
    let built=0;
    if(side==='N'||side==='S'){
      let y=side==='N'?cy-off:cy+off;
      for(let x=cx-rr.W;x<=cx+rr.E;x++) built+=tileCost(x,y);
    } else {
      let x=side==='W'?cx-off:cx+off;
      for(let y=cy-rr.N;y<=cy+rr.S;y++) built+=tileCost(x,y);
    }
    return built;
  };
  for(const side of ['N','S','W','E']){      // fixed order — deterministic
    let bestOff=r, bestC=Infinity;
    for(let off=r;off<=r+SIDE_BAND;off++){
      if(side==='N'&&cy-off<1)break;
      if(side==='S'&&cy+off>MAP-2)break;
      if(side==='W'&&cx-off<1)break;
      if(side==='E'&&cx+off>MAP-2)break;
      let c=sideBuilt(side,off);
      if(c<bestC){bestC=c;bestOff=off;}      // strict < : ties keep the TIGHTER ring
    }
    rr[side]=bestOff;
  }
  // The shore is already a wall (the sea, or the map's edge): a side that would leave only a narrow strip of land to it
  // (≤ EDGE_LANE tiles, along the TC's row/column) is OMITTED and the sides beside it run on to the water — fewer tiles
  // than the side, and no dead lane outside the wall that wastes stone and jams whoever walks it.
  const EDGE_LANE=6;
  const lane=(x,y,dx,dy)=>{ let n=0; for(x+=dx,y+=dy;x>=0&&y>=0&&x<MAP&&y<MAP&&!isSeaTile(map[y][x])&&n<=EDGE_LANE;x+=dx,y+=dy)n++; return n; };
  // (boats in the game: no side is the shore's to seal — the ring closes all round, turning along the beach: below)
  const coast=COAST_BELT>0&&!aiBeach(cx,cy);
  let hasN=coast||lane(cx,cy-rr.N,0,-1)>EDGE_LANE, hasS=coast||lane(cx,cy+rr.S,0,1)>EDGE_LANE, hasW=coast||lane(cx-rr.W,cy,-1,0)>EDGE_LANE, hasE=coast||lane(cx+rr.E,cy,1,0)>EDGE_LANE;
  // The seal flood is bounded by a single radius — use the widest side so the box still contains the whole ring
  // (aiBaseSealed floods 6 past it: an omitted side's strip, ≤ EDGE_LANE, lies inside it against the border).
  ai.wallRadiusUsed=Math.max(rr.N,rr.S,rr.W,rr.E); ai.wallCx=cx; ai.wallCy=cy;
  let tiles=[];
  let seen=new Set();
  // Each tile remembers which side of the ring it's on, so the gate can be
  // chosen by side later (after we know where resources/the enemy actually
  // are) instead of being baked in as a fixed compass direction up front.
  let addTile=(x,y,side)=>{
    if(x<0||y<0||x>=MAP||y>=MAP||isSeaTile(map[y][x]))return;   // (the sea seals it)
    let key=x+','+y;
    if(seen.has(key))return;
    seen.add(key);
    tiles.push({x,y,done:false,side});
  };
  // GEOMETRIC SQUARE ring at Chebyshev radius r — a CONTINUOUS wall outline
  // on grass. Unlike a terrain-following ring it never depends on forest the
  // AI itself chops, so clearing trees can't spring a seam in it. It crosses
  // the resource band cosmetically, but gold/stone are impassable and seal
  // those segments; canPlace skips building ON them.
  // (a side omitted by the shore rule above: the perpendicular sides run on to the water to close the corridor)
  let xLo=hasW?cx-rr.W:0, xHi=hasE?cx+rr.E:MAP-1;
  let yLo=hasN?cy-rr.N:0, yHi=hasS?cy+rr.S:MAP-1;
  if(coast){
    // The ring on a shore: the box's sides where they run over ground behind the beach, and — where the beach comes
    // inside the box — the tiles with a side on it (side 'C': no gate is reserved on a crooked run), corner to corner
    // where the shore slants. One closed line: a tile behind it meets the beach at most across a sealed corner.
    for(let y=yLo;y<=yHi;y++)for(let x=xLo;x<=xHi;x++){ if(aiBeach(x,y))continue;
      const side=y===yLo?'N':y===yHi?'S':x===xLo?'W':x===xHi?'E':null;
      if(side){ addTile(x,y,side); continue; }
      if(aiBeach(x+1,y)||aiBeach(x-1,y)||aiBeach(x,y+1)||aiBeach(x,y-1))addTile(x,y,'C'); }
  } else {
  if(hasN)for(let x=xLo;x<=xHi;x++)addTile(x,cy-rr.N,'N');
  if(hasS)for(let x=xLo;x<=xHi;x++)addTile(x,cy+rr.S,'S');
  if(hasW)for(let y=hasN?yLo+1:yLo;y<=(hasS?yHi-1:yHi);y++)addTile(cx-rr.W,y,'W');
  if(hasE)for(let y=hasN?yLo+1:yLo;y<=(hasS?yHi-1:yHi);y++)addTile(cx+rr.E,y,'E');
  }
  // ---- The first gates: one toward the ENEMY, one toward each camp's side (aiAddGate: more as the town grows) ----
  // A single gate either seals villagers from their camps (Dark-Age collapse)
  // or forces the army to detour around the ring (pathfinding storm) — so
  // reserve BOTH and split the traffic. planAIWalls builds each pair's tiles
  // FIRST and gates them immediately, so both openings exist from early
  // construction.
  let camps=entities.filter(e=>e.type==='building'&&e.team===ai.team&&(e.btype==='LCAMP'||e.btype==='MCAMP'||e.btype==='MILL'));
  let sideFor=(dx,dy)=>Math.abs(dx)>=Math.abs(dy)?(dx>=0?'E':'W'):(dy>=0?'S':'N');
  let ed=getEnemyDirection(ai,tc);
  let enemySide=sideFor(ed.dx,ed.dy);
  // Eco gates, AoE2-style: a gate on EVERY side that has an active drop camp
  // AT/BEYOND the ring — averaging sides walled one resource's villagers out.
  // Nearest-camp-first so the gate cap keeps the most useful doors; camps
  // already inside the ring need no gate.
  let ecoSideDist={}, ecoWant={};   // (ecoWant: where along the side its way out crosses)
  camps.forEach(c=>{
    let dcx=(c.x+0.5)-cx, dcy=(c.y+0.5)-cy;
    if(Math.max(Math.abs(dcx),Math.abs(dcy))<r-0.5)return; // inside the ring already
    let t=aiRingCrossing(tiles,cx,cy,c.x,c.y); if(!t||t.side==='C')return;
    let s=t.side, d=Math.abs(dcx)+Math.abs(dcy);
    if(ecoSideDist[s]===undefined||d<ecoSideDist[s]){ ecoSideDist[s]=d; ecoWant[s]=s==='N'||s==='S'?t.x:t.y; }
  });
  // Deterministic order: nearest camp first, then a fixed side order as tiebreak.
  let ecoSides=Object.keys(ecoSideDist).sort((a,b)=>ecoSideDist[a]-ecoSideDist[b]||(a<b?-1:1));
  // No camps beyond the ring yet (early wall) → put the eco gate away from the
  // enemy, where the base/eco will grow, so egress and commute don't share one door.
  if(!ecoSides.length)ecoSides=[sideFor(-ed.dx,-ed.dy)];
  // (a gate is 3 tiles, dropped on its run's CENTRE: gateFootprint)
  let reserveGate=side=>aiReserveGateRun(tiles,side,t=>walkable(t.x,t.y),ecoWant[side]);
  ai.gatePairs=[];
  // Enemy gate (army egress) first, then one per eco side — distinct, capped so
  // the wall doesn't become Swiss cheese (each gate is a 3-tile breach point).
  const MAX_GATES=3;
  let wantSides=[];
  for(let s of [enemySide,...ecoSides])if(!wantSides.includes(s))wantSides.push(s);
  wantSides=wantSides.slice(0,MAX_GATES);
  for(let s of wantSides){ let g=reserveGate(s); if(g)ai.gatePairs.push(g); }
  // If none of the wanted sides had a walkable run, fall back to any side.
  if(!ai.gatePairs.length){ for(let s of ['E','W','S','N']){ let g=reserveGate(s); if(g){ai.gatePairs.push(g);break;} } }
  return tiles;
}

const WALL_SIDE_DIR={N:{dx:0,dy:-1},S:{dx:0,dy:1},E:{dx:1,dy:0},W:{dx:-1,dy:0}};

// Direction the AI should care about for an exit: toward the known (or, if
// never scouted, assumed-from-start-position) enemy base — that's the route
// soldiers need to march out on to attack, and also the route a threat would
// approach from, so it doubles as the side worth guarding most.
function getEnemyDirection(ai,tc){
  let intel=ai.intel;
  let ex,ey;
  if(intel&&intel.tcSeen){
    ex=intel.tcX;ey=intel.tcY;
  } else if(intel&&intel.contactTick>=0){
    // No TC found yet but the enemy HAS been met: point at the remembered
    // nearest-contact spot (updateAIIntel) — where trouble actually came from.
    ex=intel.contactX;ey=intel.contactY;
  } else {
    // No contact at all: neutral prior — the map center (reading start
    // positions would be an information cheat). Pre-contact walls/gates may
    // face the wrong way; that corrects itself on first contact.
    ex=MAP>>1;ey=MAP>>1;
  }
  let vx=ex-(tc.x+Math.floor(tc.w/2)),vy=ey-(tc.y+Math.floor(tc.h/2));
  let len=Math.sqrt(vx*vx+vy*vy)||1;
  return {dx:vx/len,dy:vy/len};
}

// Scores a ring side by how well it faces (a) the AI's own resource drop
// sites — so villagers have a short, direct walk out to gather/return — and
// (b) the enemy direction, weighted higher since the attack/defense route
// matters more than gathering convenience.
// Ring sides best-first. Equal scores are common on a symmetric base and the
// winner decides where a gate goes, so the tiebreak is the ORIGINAL N/S/E/W
// index — what a stable sort gives today, deterministic on every engine.
function rankedWallSides(ai,aiTC){
  return AI_WALL_SIDES.slice().sort((a,b)=>scoreWallSide(ai,b,aiTC)-scoreWallSide(ai,a,aiTC)
    ||AI_WALL_SIDES.indexOf(a)-AI_WALL_SIDES.indexOf(b));
}

const AI_WALL_SIDES=['N','S','E','W'];
function scoreWallSide(ai,side,tc){
  let dir=WALL_SIDE_DIR[side];
  let score=0;
  entities.filter(e=>e.type==='building'&&e.team===ai.team&&['LCAMP','MCAMP','MILL'].includes(e.btype)).forEach(d=>{
    let vx=(d.x+0.5)-(tc.x+Math.floor(tc.w/2)),vy=(d.y+0.5)-(tc.y+Math.floor(tc.h/2));
    let len=Math.sqrt(vx*vx+vy*vy)||1;
    score+=(vx/len)*dir.dx+(vy/len)*dir.dy;
  });
  let enemyDir=getEnemyDirection(ai,tc);
  score+=(enemyDir.dx*dir.dx+enemyDir.dy*dir.dy)*2;
  return score;
}

// Decides where (if anywhere) to place the gate. Ranks the four sides by
// usefulness (resource access + attack/defense route); an existing walkable
// opening on the best side satisfies the need, otherwise pick a buildable
// pair of real walls there (midpoint preferred), else the next-best side.
function resolveAIGate(ai,plan,aiTC){
  let wallAt=(x,y)=>entities.some(en=>en.type==='building'&&en.team===ai.team&&isWallBtype(en.btype)&&en.x===x&&en.y===y);
  let hasWallNeighbor=(x,y)=>wallAt(x+1,y)||wallAt(x-1,y)||wallAt(x,y+1)||wallAt(x,y-1);

  let ranked=rankedWallSides(ai,aiTC);
  for(let side of ranked){
    let sideTiles=plan.filter(t=>t.side===side);
    if(sideTiles.length===0)continue; // fully clamped-away side: nothing to gate
    // Only a *walkable* wall-less tile counts as a natural opening — the
    // usual reason a ring tile has no wall is that impassable terrain
    // (forest/gold/stone) blocked it, which seals the ring rather than
    // opening it. Treating those as openings walled the AI's army in.
    let hole=sideTiles.find(t=>!wallAt(t.x,t.y)&&walkable(t.x,t.y));
    if(hole){
      ai.gateTile=hole;
      return 'satisfied';
    }
    let mid=sideTiles[Math.floor(sideTiles.length/2)];
    let candidates=[mid,...sideTiles];
    let pick=candidates.find(c=>wallAt(c.x,c.y)&&hasWallNeighbor(c.x,c.y));
    if(pick){
      ai.gateTile=pick;
      return pick;
    }
  }
  return null;
}

// Picks the next-highest-priority spot to build a Watch Tower directly into
// the finished wall ring: the gate's flank first (it's the one breach point
// in an otherwise solid wall), then the four corners (the other natural
// ambush/sightline points along the perimeter).
function findAIWallDefenseSpot(ai){
  let plan=ai.wallPlan;
  if(!plan)return null;
  // NO ring-complete gate: place a bastion on each priority wall tile the
  // moment it EXISTS as a finished wall — a 100%-sealed-ring precondition
  // often never holds in a real game. hasTowerAt counts BOTH stone Towers and
  // wooden PTOWER bastions so we never double-stack a spot.
  let hasTowerAt=(x,y)=>entities.some(en=>en.type==='building'&&en.team===ai.team&&isTowerBtype(en.btype)&&en.x===x&&en.y===y);
  let isWallAt=(x,y)=>entities.some(en=>en.type==='building'&&en.team===ai.team&&isWallBtype(en.btype)&&en.x===x&&en.y===y);

  // Priority 1: the gate flank — the one soft breach point in a solid wall.
  let gateTile=ai.gateTile;
  if(gateTile){
    // (the gate is 3 tiles wide, centred on gateTile: its flanking walls are 2 out along its line — 1 out is the gate)
    let flanks=[{x:gateTile.x+2,y:gateTile.y},{x:gateTile.x-2,y:gateTile.y},{x:gateTile.x,y:gateTile.y+2},{x:gateTile.x,y:gateTile.y-2}];
    let flank=flanks.find(f=>isWallAt(f.x,f.y)&&!hasTowerAt(f.x,f.y));
    if(flank)return flank;
  }

  // Priority 2: the four ring corners (natural sightline/ambush points).
  let xs=plan.map(t=>t.x),ys=plan.map(t=>t.y);
  let minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  let corners=[{x:minX,y:minY},{x:maxX,y:minY},{x:minX,y:maxY},{x:maxX,y:maxY}];
  // the corner facing the enemy first (a fixed order always towered the NW one, wherever the enemy came from)
  { let tc=teamTC(ai.team); if(tc){ let ed=getEnemyDirection(ai,tc), mx=(minX+maxX)/2, my=(minY+maxY)/2;
      corners.sort((a,b)=>((b.x-mx)*ed.dx+(b.y-my)*ed.dy)-((a.x-mx)*ed.dx+(a.y-my)*ed.dy)||a.x-b.x||a.y-b.y); } }
  let corner=corners.find(c=>isWallAt(c.x,c.y)&&!hasTowerAt(c.x,c.y));
  if(corner)return corner;

  // Priority 3 (AoE2 "tower the resource"): a wall tile on a side that has an
  // exposed eco camp — cover the gathering line the enemy would raid. Reuse the
  // ring's per-tile `side` tag and the cached ring geometry.
  let cx=ai.wallCx, cy=ai.wallCy, r=ai.wallRadiusUsed;
  if(cx!=null&&r){
    let sideFor=(dx,dy)=>Math.abs(dx)>=Math.abs(dy)?(dx>=0?'E':'W'):(dy>=0?'S':'N');
    let ecoSides=new Set(), camps=[];
    entities.forEach(c=>{
      if(c.type!=='building'||c.team!==ai.team)return;
      if(c.btype!=='LCAMP'&&c.btype!=='MCAMP'&&c.btype!=='MILL')return;
      let dcx=(c.x+0.5)-cx, dcy=(c.y+0.5)-cy;
      if(Math.max(Math.abs(dcx),Math.abs(dcy))>=r-0.5){ ecoSides.add(sideFor(dcx,dcy)); camps.push(c); }
    });
    if(ecoSides.size){
      let ecoTiles=plan.filter(t=>ecoSides.has(t.side)&&isWallAt(t.x,t.y)&&!hasTowerAt(t.x,t.y));
      // the wall tile nearest an exposed camp (the gathering line), not the side's left-most tile
      let campD=t=>Math.min(...camps.map(c=>dist(t,{x:c.x+0.5,y:c.y+0.5})));
      ecoTiles.sort((a,b)=>campD(a)-campD(b)||a.x-b.x||a.y-b.y); // deterministic pick
      if(ecoTiles.length)return{x:ecoTiles[0].x,y:ecoTiles[0].y};
    }
  }
  return null;
}

// "Real" pressure = a CORE hit (a villager or the TC actually taking damage)
// in the last 900 ticks — NOT an enemy merely poking the wall ring. Decides
// whether survival outranks advancement. Gating on any hit let a besieger
// outside intact walls keep the AI permanently in "emergency" mode and stall
// the age-up. Same core-hit basis as the bell.
function aiUnderRealPressure(ai){
  let h=lastTeamHit&&lastTeamHit[ai.team];
  return !!(h&&h.coreTick!=null&&tick-h.coreTick<T30(900));
}

// WAR-STATE (persistent): a base core hit within the last ~2 game-minutes.
// aiUnderRealPressure's short window answers "survival RIGHT NOW"; raids
// PULSE though, and gating wall spends on it let construction restart in
// every quiet gap between pulses, draining the exact wood the under-attack
// doctrine protects (seed-1001 death spiral). Fortification and the +3 chop
// diversion wait for real peace.
function aiRecentlyRaided(ai){
  return aiUnderRealPressure(ai)||tick-(ai.lastBaseHitTick??-1e9)<T30(3600);
}

// Army faucet first: while the team has NO barracks (never built, or razed),
// discretionary wood spends (towers, market, NEW farm plots) yield until the
// rebuild fund is intact ON TOP of the spend — a razed sole barracks
// otherwise stops ALL military production forever. This is a GATE on each
// spender, not a reservation (reservation webs starve other systems). Bank
// reseeds of STANDING farms stay ungated — standing farms are the food
// income the doctrine protects.
function aiBarracksFundClear(ai,woodCost){
  return hasAIBuilding(ai,'BARRACKS')||
    resourceStore(ai.team).wood>=(woodCost||0)+BLDGS.BARRACKS.cost.w;
}

function planAIMilitaryBuildings(ai,aiTC,vils,barracks,profile){
  let pressured=aiUnderRealPressure(ai);
  if(ai.savingForAge&&!pressured&&barracks.length>0)return; // first barracks still allowed — needed for defense
  // A deep bank is unspent production: one more barracks per deep resource (two barracks' queues trained ~10 soldiers
  // in two game-minutes against an 18 000-food bank).
  let r=resourceStore(ai.team), deep=['food','wood','gold'].filter(k=>r[k]>AI_BANK_DEEP).length;
  if(vils.length<profile.barracksVil||barracks.length>=profile.maxBarracks+deep||!canAfford(ai.team,BLDGS.BARRACKS.cost))return;
  // fund first — but not while food piles up unspent for want of somewhere to train: with the wood to spare over the
  // fund's own, the next barracks goes up (one barracks, a Castle's stone still being mined: 2 000 food banked, 4 soldiers)
  if(barracks.length>0&&!aiEcoFundClear(ai,profile,BLDGS.BARRACKS.cost)
    &&!(r.food>AI_BANK_FLOAT*2&&r.wood>=(BLDGS.BARRACKS.cost.w||0)+(aiEcoFund(ai,profile).w||0)))return;
  let pos=findAIBuildSpot(ai,aiTC,'BARRACKS');
  if(pos)placeAIBuilding(ai,'BARRACKS',pos.x,pos.y);
}

// ---- TRADE ECONOMY (Market, Trade Carts, commodity exchange) ----
// AoE2-style: the AI runs a Market for the commodity buy/sell exchange in
// EVERY game, and — ONLY when it has an ally to trade with — builds Trade
// Carts that shuttle to the ally's Market for gold. Carts are unarmed, so the
// AI never trades into an enemy base (no 1v1 land trade). All difficulties
// participate, so an easy ally still trades with its human partner in a 2v2.

// Does this team have an ally (another player team on the same side)?
function aiHasAlly(team){
  for(let u=0;u<NUM_TEAMS;u++) if(u!==team && sameSide(team,u)) return true;
  return false;
}
// The team's own Market (complete or a foundation), if any.
function aiOwnMarket(team){
  return entities.find(b=>b.type==='building'&&b.btype==='MARKET'&&b.team===team);
}
// Nearest COMPLETED ally Market — the AI's trade-cart destination.
// Deterministic: entities in array order, first-found tie-break (like
// nearestMarket, js/logic.js).
function nearestAllyMarket(e){
  let best=null,bd=Infinity;
  for(let i=0;i<entities.length;i++){
    let b=entities[i];
    if(b.type!=='building'||b.btype!=='MARKET'||!b.complete||b.hp<=0)continue;
    if(b.team===e.team||!sameSide(e.team,b.team))continue;
    let d=distToTarget(e,b);
    if(d<bd){bd=d;best=b;}
  }
  return best;
}

// Build ONE Market, OPPORTUNISTICALLY: only when fully developed (max age),
// defended (standing army), and the spare wood simply exists. Deliberately NO
// wood "reservation" pausing other systems to force the purchase — that
// crippled tight-economy AIs into never attacking.
// ONE exception (need-based): a starved economy must be able to convert
// banked wealth (self-play finding — the market is the one building that
// turns dead gold back into food income). Fires only when the wood exists
// ANYWAY, so it starves nothing.
// AoE2: a Castle once in the Castle Age (its 650 stone banked: the eco fund holds it, aiEcoFund), one at a time; it
// trains a trebuchet for every six of the army's slots, two deep while the field squad is at the enemy town (and the
// knights: queueAIMilitary).
function planAICastle(ai,aiTC){
  if(!isUnlocked(ai.team,'CASTLE')||!aiProfileFor(ai.team).stoneForts)return;
  let castle=entities.find(b=>b.type==='building'&&b.team===ai.team&&b.btype==='CASTLE'&&b.hp>0);
  if(!castle){ if(canAfford(ai.team,BLDGS.CASTLE.cost)){ let pos=findAIBuildSpot(ai,aiTC,'CASTLE'); if(pos)placeAIBuilding(ai,'CASTLE',pos.x,pos.y); } return; }
  if(!castle.complete||castle.queue.includes('trebuchet')||castle.research)return;   // (knights queued there too: queueAIMilitary)
  let trebs=entities.filter(e=>e.team===ai.team&&e.type==='unit'&&e.utype==='trebuchet'&&e.hp>0).length;
  let army=entities.filter(e=>e.team===ai.team&&e.type==='unit'&&isArmyUnit(e.utype)&&e.hp>0).length;
  if(trebs<Math.min(aiSieging(ai)?2:1,Math.floor(army/6))&&canAfford(ai.team,UNITS.trebuchet.cost))aiQueueUnit(ai,castle,'trebuchet');
}
// ---- WIZARDS (AoE2's monks, as healers) ----
// One Monastery once the home army stands, then profile.wizards of them, one to four soldiers — each bought only with
// what the eco fund (the Castle, the next tech) leaves.
function planAIWizards(ai,aiTC,profile){
  if(!(profile.wizards>0)||!isUnlocked(ai.team,'MONASTERY')||ai.savingForAge||aiUnderRealPressure(ai))return;
  let army=0, wizards=0, mon=null;
  for(const e of entities){ if(e.team!==ai.team||e.hp<=0)continue;
    if(e.btype==='MONASTERY')mon=mon||e; else if(e.utype==='wizard')wizards++; else if(e.type==='unit'&&e.utype!=='scout'&&isArmyUnit(e.utype))army++; }
  if(!mon){ if(army>=(profile.armyReserve||4)&&aiEcoFundClear(ai,profile,BLDGS.MONASTERY.cost)){ const pos=findAIBuildSpot(ai,aiTC,'MONASTERY'); if(pos)placeAIBuilding(ai,'MONASTERY',pos.x,pos.y); } return; }
  if(mon.complete&&!mon.queue.length&&wizards<Math.min(profile.wizards,Math.floor(army/4))&&aiEcoFundClear(ai,profile,UNITS.wizard.cost))aiQueueUnit(ai,mon,'wizard');
}
// They wait a little behind the army's picket, healing who is near (updateWizard), and go to the hurt anywhere in the
// town; struck, a wizard runs home.
const AI_WIZARD_BACK=3;
// One of them at a time brings in the nearest relic the team knows of (never the dragon's egg from its lair), by safe ground, while a Monastery of its has room.
function aiFetchesRelic(ai,w,ws){
  let home=null; for(const b of entities)if(takesRelic(b,ai.team)&&(!home||dist(w,b)<dist(w,home)))home=b; if(!home)return false;
  if(carriedRelic(w)){ issueOrder(w,{kind:'enshrine',id:home.id}); return true; }
  if(ws.some(o=>o!==w&&(carriedRelic(o)||o.order&&o.order.kind==='relic'))||!retryReady(w,RETRY.RELIC))return false;
  let k=-1, best=Infinity;
  relics.forEach((r,i)=>{ if(r.at!=null||lairOf(r)||tileHiddenForTeam(ai.team,r.x+r.y*MAP)||!aiVillagerSafeAt(ai.team,r.x,r.y)||!regionReaches(w.x,w.y,r.x,r.y,w.id))return; const d=dist(w,r); if(d<best){ best=d; k=i; } });
  retryStamp(w,RETRY.RELIC,T30(90)); if(k<0)return false;
  retryClear(w,RETRY.RELIC); issueOrder(w,{kind:'relic',id:k}); return true;
}
function controlAIWizards(ai,aiUnits,aiTC){
  const ws=aiUnits.filter(u=>u.utype==='wizard'&&!u.garrisonedIn); if(!ws.length)return;
  const at=aiRallyPoint(ai,aiTC), home=footprintCenter(aiTC), R=AI_BASE_ALARM_RADIUS*aiScale();
  ws.forEach((w,i)=>{
    if(isRetreatingUnit(w))return;
    if(w.lastEnemyHitTick!=null&&tick-w.lastEnemyHitTick<T30(90)){ issueOrder(w,null); aiRetreatUnit(w,aiTC); return; }
    if(w.healId!=null||w.path.length>0||w.order&&w.order.kind!=='guard')return;
    if(aiFetchesRelic(ai,w,ws))return;
    let hurt=null, best=Infinity;
    for(const u of aiUnits){ if(!canHeal(w,u)||u.hp>u.maxHp*0.8||dist(u,home)>R)continue; const d=dist(w,u); if(d<best){ best=d; hurt=u; } }
    if(hurt){ if(best>WIZARD_REACH)issueOrder(w,{kind:'heal',id:hurt.id}); return; }
    if(!at)return;
    const x=Math.round(at.x-at.dir.dx*AI_WIZARD_BACK-at.dir.dy*i), y=Math.round(at.y-at.dir.dy*AI_WIZARD_BACK+at.dir.dx*i);
    if(dist(w,{x,y})>4)issueMoveOrder(w,x,y);
  });
}
function planAIMarket(ai,aiTC,vils,profile){
  if(!isUnlocked(ai.team,'MARKET'))return;               // Feudal-gated
  if(aiOwnMarket(ai.team))return;                         // one is enough
  let r=resourceStore(ai.team);
  // Need-based build fires on EITHER a floor breach with gold to convert
  // (MARKET_FLOOR — the same table the exchange trades toward) OR simply
  // being at war (aiRecentlyRaided): a raided AI wants the exchange as
  // economic insurance BEFORE it is starving. Every safety gate stays.
  let starving=(r.food<MARKET_FLOOR.food||r.wood<MARKET_FLOOR.wood)&&r.gold>=300;
  let emergency=(starving||aiRecentlyRaided(ai))
    &&canAfford(ai.team,BLDGS.MARKET.cost)&&aiBarracksFundClear(ai,BLDGS.MARKET.cost.w);
  // An ally Market already standing is its own trigger: the cart line pays
  // from the moment ours completes. Without this an AI that stalls in Feudal
  // never reaches the Castle gate below, so it never trades — and in a team
  // game that also leaves its ALLY (often the human) with no trade partner at
  // all. Affordability gates below still apply; only "tech/army first" yields.
  let partnerWaiting = aiHasAlly(ai.team) && !!nearestAllyMarket(aiTC);
  if(!emergency){
    if(!partnerWaiting && teamAge[ai.team] < (profile.maxAge||2))return; // finished teching first
    if(vils.length<profile.marketVil)return;
    let army=entities.filter(e=>e.team===ai.team&&e.type==='unit'&&isArmyUnit(e.utype)).length;
    if(!partnerWaiting && army<(profile.armyReserve||4))return; // defense before trade
    if(!canAfford(ai.team,BLDGS.MARKET.cost))return;     // only when the surplus is genuinely there
    if(!aiBarracksFundClear(ai,BLDGS.MARKET.cost.w))return; // army faucet first
  }
  let pos=findAIBuildSpot(ai,aiTC,'MARKET');
  if(pos)placeAIBuilding(ai,'MARKET',pos.x,pos.y);
}

// ---- THE FLEET: a Dock and Fishing Ships (AoE2: the dock goes up on the shore by the fish once the economy runs) ----
// The schools it knows of (explored: information parity) within AI_FISH_REACH of the TC; the nearest, or null.
const AI_FISH_REACH=24;
function aiNearestFish(ai,tc){
  const c=footprintCenter(tc), cx=Math.floor(c.x), cy=Math.floor(c.y), R=Math.round(AI_FISH_REACH*aiScale()); let best=null,bd=Infinity;
  for(let y=Math.max(0,cy-R);y<=Math.min(MAP-1,cy+R);y++)for(let x=Math.max(0,cx-R);x<=Math.min(MAP-1,cx+R);x++){
    const t=map[y][x]; if(t.t!==TERRAIN.FISH||t.res<=0||tileHiddenForTeam(ai.team,y*MAP+x))continue;
    const d=(x-cx)*(x-cx)+(y-cy)*(y-cy); if(d<bd){bd=d;best={x,y};} }   // (raster order, strict <: the first of the nearest)
  return best&&bd<=R*R?best:null;
}
// The shore spot for its Dock: placeable (canPlace: on the sea against the land), its builders able to walk to the
// land beside it from the TC, nearest the TC and the fish together. Raster order, strict <: deterministic.
function findAIDockSpot(ai,tc,fish){
  const c=footprintCenter(tc), cx=Math.floor(c.x), cy=Math.floor(c.y), R=Math.round(AI_FISH_REACH*aiScale()); let best=null,bs=Infinity;
  for(let y=Math.max(0,cy-R);y<=Math.min(MAP-3,cy+R);y++)for(let x=Math.max(0,cx-R);x<=Math.min(MAP-3,cx+R);x++){
    if(map[y][x].t!==TERRAIN.WATER)continue;
    const mx=x+1.5, my=y+1.5, sc=Math.sqrt((mx-cx)*(mx-cx)+(my-cy)*(my-cy))+Math.sqrt((mx-fish.x-0.5)*(mx-fish.x-0.5)+(my-fish.y-0.5)*(my-fish.y-0.5));   // (Math.sqrt: exact on every engine)
    if(sc>=bs||!canPlace('DOCK',x,y,ai.team))continue;
    // Its deck must touch ground a walker stands on and can come to from the town (tol 0: the tile itself): behind a
    // belt of trees the deck was cut off — its ferry never boarded, and whoever it put ashore there marooned.
    let reach=false; const berths=dockBerthTiles({x,y});
    for(let i=0;i<3&&!reach;i++)for(let j=0;j<3&&!reach;j++){ if(berths.some(q=>q[0]===x+i&&q[1]===y+j))continue;
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){ const lx=x+i+dx, ly=y+j+dy; if(lx>=x&&lx<x+3&&ly>=y&&ly<y+3)continue;
        if(inMapBounds(lx,ly)&&!isSeaTile(map[ly][lx])&&walkable(lx,ly,tc.id,true)&&pathReaches(cx,cy,lx,ly,tc.id,0)){reach=true;break;} } }
    if(reach){bs=sc;best={x,y};}
  }
  return best;
}
const aiDock=team=>entities.find(b=>b.type==='building'&&b.team===team&&b.btype==='DOCK'&&b.hp>0);
// One Dock, when the town has its villagers and spare wood (the barracks' first) and knows of fish in reach. Looked for
// every few seconds a team (the search is the costly part), staggered by team.
function planAIDock(ai,aiTC,vils,profile){
  // (counted in its own decisions — they come on its team's phase: a global-tick cadence never met team 1's)
  { const every=aiPace(profile.decisionInterval); if(Math.floor(ai.tick/every)%Math.max(1,Math.round(T30(150)/every))!==0)return; }
  // (soldiers waiting to cross — ai.ferryOwed — want one whatever the fishing: by the fish if it knows of any, else nearest the town)
  const owed=!!ai.ferryOwed;
  if(aiDock(ai.team)||(!owed&&(!(profile.maxFishingShips>0)||vils.length<profile.dockVil||aiRecentlyRaided(ai)||aiWantsSecondTC(ai,profile))))return;   // (not in a war: its wood is soldiers; nor before a second Town Center)
  aiClaimSpend(()=>{
    if(!canAfford(ai.team,BLDGS.DOCK.cost)||(!owed&&!aiBarracksFundClear(ai,BLDGS.DOCK.cost.w)))return;
    const fish=aiNearestFish(ai,aiTC)||(owed?centerTile(aiTC):null); if(!fish)return;
    const pos=findAIDockSpot(ai,aiTC,fish); if(pos)placeAIBuilding(ai,'DOCK',pos.x,pos.y); });
}
function queueAIFishingShips(ai,aiTC,profile){
  const dock=aiDock(ai.team); if(!dock||!dock.complete||dock.queue.length||dock.research)return;
  if(aiRecentlyRaided(ai)||ai.savingForAge||aiWantsSecondTC(ai,profile))return;   // (a town at war, then the age-up, as the carts; a second Town Center)
  let n=0; for(let i=0;i<entities.length;i++){ const e=entities[i]; if(e.team===ai.team&&e.utype==='fishingship'&&e.hp>0)n++; }
  // (work for it: a school in reach — or, from Feudal, a Fish Trap it can lay)
  if(n>=profile.maxFishingShips||!(aiNearestFish(ai,aiTC)||isUnlocked(ai.team,'fishtrap'))||!canAfford(ai.team,UNITS.fishingship.cost))return;
  aiQueueUnit(ai,dock,'fishingship');
}
// An empty boat gets a villager (the nearest free one: not building, not belled, not already boarding — by the
// player's own garrison command); an idle crewed one (its school fished out and none near, or just launched) goes to
// the nearest school it can reach — none: it lays a Fish Trap by its Dock (aiTrapSpot), as a villager without berries
// plants a farm. One laying a trap is at work (its order): left to it.
// Where an AI's boat lays its Fish Trap: a half-laid one about (anyone's to finish) first; else open sea by its Dock —
// AI_TRAP_NEAR tiles of it, clear of its landing (2 off its footprint), no school or trap beside it (their stands stay
// free), reachable by this boat, not already another boat's. Nearest the Dock; raster order, strict <: deterministic.
const AI_TRAP_NEAR=7, AI_BOAT_CREW_R=12, AI_FISH_FAR=20;
function aiTrapSpot(s,aiUnits){
  const dock=aiDock(s.team); if(!dock||!dock.complete)return null;
  const taken=new Set(); for(const u of aiUnits) if(u!==s&&layingTrap(u)) taken.add(u.order.x+u.order.y*MAP);
  const c=footprintCenter(dock), cx=Math.round(c.x), cy=Math.round(c.y), R=AI_TRAP_NEAR; let best=null,bd=Infinity,half=null,hd=Infinity;
  for(let y=Math.max(0,cy-R);y<=Math.min(MAP-1,cy+R);y++)for(let x=Math.max(0,cx-R);x<=Math.min(MAP-1,cx+R);x++){
    const t=map[y][x], d=(x-cx)*(x-cx)+(y-cy)*(y-cy); if(taken.has(x+y*MAP))continue;
    if(t.trap&&t.res<=0){ if(d<hd&&regionReaches(Math.round(s.x),Math.round(s.y),x,y,s.id)){hd=d;half={x,y};} continue; }
    if(d>=bd||!canLayTrapAt(x,y))continue;
    if(x>=dock.x-2&&x<dock.x+dock.w+2&&y>=dock.y-2&&y<dock.y+dock.h+2)continue;
    let crowd=false; for(const [dx,dy] of DIRS8){ const n=inMapBounds(x+dx,y+dy)?map[y+dy][x+dx]:null; if(!n||n.t===TERRAIN.FISH||taken.has(x+dx+(y+dy)*MAP)){crowd=true;break;} }
    if(crowd||!regionReaches(Math.round(s.x),Math.round(s.y),x,y,s.id))continue;
    bd=d; best={x,y};
  }
  return half||best;
}
// Its fishermen come ashore — its Town Center lost, or no Dock left to bank a catch at: where the boat lies if land is
// by, else it makes for the nearest (ring by ring, raster order: deterministic). The boat is left; crewed again
// (controlAIFishingShips) once a Dock stands.
function aiFishersAshore(aiUnits){
  for(const s of aiUnits){ if(s.utype!=='fishingship'||s.hp<=0||!boatFishes(s))continue;
    if(boatNearShore(s)){ ejectGarrison(s); continue; }   // (onto ground that leads home: shoreOk)
    if(s.path.length)continue;
    const ok=shoreOk(s);
    const bx=Math.round(s.x), by=Math.round(s.y); let at=null;
    for(let r=1;r<=16&&!at;r++)for(let dy=-r;dy<=r&&!at;dy++)for(let dx=-r;dx<=r&&!at;dx++){ if(Math.max(Math.abs(dx),Math.abs(dy))!==r)continue;
      const x=bx+dx,y=by+dy; if(inMapBounds(x,y)&&!isSeaTile(map[y][x])&&(!ok||ok(x,y)))at={x,y}; }
    if(at){ s.task=null; issueMoveOrder(s,at.x,at.y); }
  }
}
// An empty boat's place is its Dock: one lying elsewhere — its fishermen gone ashore, a ferry that put a landing down —
// sails home (nobody need be aboard), to be crewed or loaded there. Not the navy's own (aiNavy's alone).
function aiBoatsHome(aiUnits){
  for(const s of aiUnits){ if(!isNavalUnit(s)||s.hp<=0||!isCrewlessBoat(s)||s.path.length||s.order)continue;
    const nv=AI_STATES[s.team]&&AI_STATES[s.team].navy; if(nv&&nv.ferry===s.id)continue;
    const dk=aiDock(s.team); if(!dk||!dk.complete||dist(s,footprintCenter(dk))<=AI_BOAT_CREW_R)continue;
    const c=centerTile(dk); issueMoveOrder(s,c.x,c.y); }
}
function controlAIFishingShips(aiUnits){
  aiBoatsHome(aiUnits);
  { const s0=aiUnits.find(u=>u.utype==='fishingship'), dk0=s0&&aiDock(s0.team); if(s0&&!(dk0&&dk0.complete)){ aiFishersAshore(aiUnits); return; } }
  // (its fishing fleet: boats a villager crews, or is on the way to)
  const manning=s=>aiUnits.some(u=>u.utype==='villager'&&u.task==='garrison'&&u.garrisonTarget===s.id);
  let fishers=0; for(const s of aiUnits) if(s.utype==='fishingship'&&s.hp>0&&(boatFishes(s)||manning(s)))fishers++;
  for(const s of aiUnits){
    if(s.utype!=='fishingship'||s.hp<=0)continue;
    const nv=AI_STATES[s.team]&&AI_STATES[s.team].navy; if(nv&&nv.ferry===s.id)continue;   // (aiNavy's boat: its alone)
    if(isCrewlessBoat(s)){
      // (only a boat at its own Dock is crewed: one left empty off some far shore sent a villager across the map for it —
      // …an empty one elsewhere sails home to it first: aiBoatsHome)
      const dk=aiDock(s.team); if(!dk||!dk.complete||dist(s,footprintCenter(dk))>AI_BOAT_CREW_R)continue;
      if(aiUnits.some(u=>u.task==='garrison'&&u.garrisonTarget===s.id))continue;   // (one on its way)
      if(fishers>=aiProfileFor(s.team).maxFishingShips)continue;   // (the fleet full: the spare is aiNavy's)
      let best=null,bd=Infinity;
      for(const u of aiUnits){ if(u.utype!=='villager'||u.hp<=0||u.garrisonedIn||u.task==='garrison'||u.task==='build'||u.target)continue;
        const d=(u.x-s.x)*(u.x-s.x)+(u.y-s.y)*(u.y-s.y); if(d<bd||(d===bd&&u.id<best.id)){bd=d;best=u;} }
      if(best){ execGarrison({bldgId:s.id, unitIds:[best.id]}, s.team); fishers++; }
      continue;
    }
    if(!boatFishes(s)||s.task||s.path.length||layingTrap(s))continue;   // (soldiers aboard: carried, not at the net)
    const g=findNearTile(s,TERRAIN.FISH);
    // No school — or the nearest a long haul from its Dock (AI_FISH_FAR: slow food, and off an enemy's shore): a trap
    // by the Dock, when it has the wood; without it the far school will do.
    const dk=aiDock(s.team), far=g&&dk&&dk.complete&&dist(g,footprintCenter(dk))>AI_FISH_FAR;
    if(!g||far){
      // (the wood for every trap its boats are on their way to lay — paid on arrival — stays set aside)
      const owed=aiUnits.filter(u=>layingTrap(u)&&map[u.order.y][u.order.x].t===TERRAIN.WATER).length;
      const at=isUnlocked(s.team,'fishtrap')&&resourceStore(s.team).wood>=TRAP_COST.w*(owed+1)?aiTrapSpot(s,aiUnits):null;
      if(at){ execTrap(s.team,[s.id],at.x,at.y); continue; }
      if(!g)continue;
    }
    s.task='fish'; s.gatherX=g.x; s.gatherY=g.y; pathToGatherNode(s,g.x,g.y);
  }
}

// Team games only: train Trade Carts up to the difficulty cap once a Market
// exists and there's an ally Market to trade with.
function queueAITradeCarts(ai,profile){
  if((profile.maxTradeCarts|0)<=0)return;
  if(!aiHasAlly(ai.team))return;                          // carts are a team-game tool
  let mkt=aiOwnMarket(ai.team);
  if(!mkt||!mkt.complete)return;
  if(!nearestAllyMarket(mkt))return;                     // nowhere to trade yet
  if(ai.savingForAge&&!aiUnderRealPressure(ai)){
    // don't distract from the age-up unless a cart line is already running
    if(!entities.some(e=>e.team===ai.team&&e.utype==='tradecart'))return;
  }
  let carts=0;
  for(let i=0;i<entities.length;i++){let e=entities[i];if(e.team===ai.team&&e.type==='unit'&&e.utype==='tradecart')carts++;}
  carts+=mkt.queue.filter(u=>u==='tradecart').length;
  if(carts>=profile.maxTradeCarts)return;
  if(!canAfford(ai.team,UNITS.tradecart.cost))return;
  aiQueueUnit(ai,mkt,'tradecart');
}

// Route idle carts (no active route) to the nearest ally Market. Once the
// trade fields are set, updateTradeCart (js/logic.js) drives and self-heals
// the shuttle; the AI only touches carts that are currently idle. Assign only
// when BOTH a home and an ally market exist (else updateTradeCart would fire
// its "needs a market" feedback and the cart would sit idle anyway).
function controlAITradeCarts(aiUnits){
  for(let i=0;i<aiUnits.length;i++){
    let c=aiUnits[i];
    if(c.utype!=='tradecart')continue;
    if(c.tradeDestId!=null||c.tradeHomeId!=null)continue;
    let home=nearestMarket(c,true);
    let dest=nearestAllyMarket(c);
    if(!home||!dest)continue;                             // no enemy trade — leave idle
    c.tradeHomeId=home.id; c.tradeDestId=dest.id; c.tradePhase='toDest';
    c.target=null; c.task=null; clearUnitPath(c);
    pathToContact(c,dest);
  }
}

// THE market model — two tables and one rule.
// FLOORS (the minimal sn-minimum-<res> analog, AoE2 §9): below these the
// economy is STARVING — fix the worst breach every decision tick. Fixed
// priority food > wood > gold: food starves both the army and villager
// production first.
// SURPLUS: above these a resource is safe to SELL — stone first (no other
// sink for a non-waller). Static config — no hash.
const MARKET_FLOOR={food:100,wood:80,gold:150};
const MARKET_SURPLUS={stone:200,wood:500,food:400};
const AI_EMERGENCY_GOLD_CUSHION=100; // floor buys spend down to here (vs the 300 comfort cushion)

// Commodity exchange (all difficulties, 1v1 + team). ONE deficit-driven
// rule, at most one 100-lot per decision tick (the shared global price table
// self-limits repeated conversion): worst floor breach → BUY it with gold;
// can't afford (or gold IS the breach) → SELL the first surplus in
// stone→wood→food order; no breach → comfort top-up of wood when rich.
// No oscillation by construction: a floor can never overlap its own surplus,
// stone is never bought, a resource is never sold to fix its own breach, and
// each trade moves its resource away from the trigger. Wealth locked in the
// wrong commodity converts toward whatever is starving in at most two hops.
function aiTrade(ai,cmd){ if(aiHand(ai,'market',HAND.GROW))execMarketTrade(cmd,ai.team); }
function planAIMarketExchange(ai){
  let mkt=aiOwnMarket(ai.team);
  if(!mkt||!mkt.complete)return;
  let r=resourceStore(ai.team);
  let prices=marketPricesFor(ai.team);
  // What the fund's goals are short of (stone, wood): bought when gold is plentiful — and with no Town Center, where
  // gold and food buy nothing else, with all of it: no gold, its idle food is sold for some. (Stone is bought only
  // under the fund's claim and sold only above it: no trade undoes another.)
  const fund=aiEcoFund(ai,aiProfileFor(ai.team)), short=['stone','wood'].find(k=>(fund[k[0]]||0)>r[k])||null, noTC=!teamTC(ai.team);
  if(noTC){ if(short&&r.gold>=prices[short])aiTrade(ai,{dir:'buy',resType:short});
    else if(short&&r.food>=MARKET_LOT*2)aiTrade(ai,{dir:'sell',resType:'food'});
    return; }
  let need=['food','wood','gold'].find(k=>r[k]<MARKET_FLOOR[k])||null;
  if(need&&need!=='gold'&&r.gold-prices[need]>=AI_EMERGENCY_GOLD_CUSHION){
    aiTrade(ai,{dir:'buy',resType:need});   // fix the breach directly
  } else if(need){
    // Gold-poor (or gold IS the breach): liquidate the first surplus.
    // (stone the eco fund holds — a Castle's — is no surplus)
    const held=aiEcoFund(ai,aiProfileFor(ai.team)).s||0;
    let sell=['stone','wood','food'].find(k=>k!==need&&r[k]>(k==='stone'?Math.max(MARKET_SURPLUS.stone,held):MARKET_SURPLUS[k]));
    if(sell)aiTrade(ai,{dir:'sell',resType:sell});
  } else if(r.wood<AI_BANK_FLOAT*1.5&&(r.gold>AI_BANK_DEEP||r.food>AI_BANK_DEEP)){
    // A deep bank turns into wood (houses, rams, archers): gold buys it; deep food sells for the gold first.
    aiTrade(ai,r.gold>AI_BANK_DEEP?{dir:'buy',resType:'wood'}:{dir:'sell',resType:'food'});
  } else if(r.gold>300){
    // Genuinely rich (300 gold kept): what the fund is short of, else the comfort top-up that keeps the build economy
    // liquid. (Food needs no comfort branch — its floor buy above always fires first at these gold levels.)
    if(short&&r.gold-prices[short]>=300)aiTrade(ai,{dir:'buy',resType:short});
    else if(r.wood<120&&r.gold-prices.wood>=300)aiTrade(ai,{dir:'buy',resType:'wood'});
  }
}

function queueAIMilitary(ai,readyBarracks,profile){
  // Exclude the recon scout: isArmyUnit counts it, but every attacker path
  // (available/controlAIMilitary/rallyIdleMilitary) excludes it — counting it
  // toward maxArmy here persistently under-trains real fighters by one.
  let currentArmy=entities.filter(e=>e.team===ai.team&&e.type==='unit'&&e.utype!=='scout'&&isArmyUnit(e.utype)).length;
  // Train toward what the economy pays for (aiArmyTarget: the next attack + the home reserve, raised by the bank).
  let maxArmy=aiArmyTarget(ai,profile);
  if(currentArmy>=maxArmy)return;
  
  // Under pressure, survival outranks advancement — an AI that keeps
  // hoarding while its army isn't reinforcing dies rich.
  let underPressure=aiUnderRealPressure(ai);
  // The Dark Age is the boom (AoE2): a token guard of militia at most — food goes to villagers and the Feudal click.
  // Real pressure (a raid) still raises an army.
  if(teamAge[ai.team]===0&&!underPressure&&currentArmy>=(profile.darkAgeArmy!=null?profile.darkAgeArmy:AI_DARK_AGE_ARMY))return;   // (a script's Dark-Age rush raises it)
  // Saving for an age: military spending yields — but never below a small
  // standing defense (half the army reserve); a blanket pause left AIs
  // sitting on banked wood with a barracks and ZERO soldiers.
  // (Feudal keeps a raiding squad: AI_FEUDAL_ARMY)
  let standing=teamAge[ai.team]===1?Math.max(AI_FEUDAL_ARMY,Math.ceil(profile.armyReserve/2)):Math.ceil(profile.armyReserve/2);
  if(ai.savingForAge&&!underPressure&&currentArmy>=standing)return;
  // Army growth NEVER yields to the eco fund: research runs before
  // training every decision tick, and the construction yields (walls/
  // towers/extra rax/farm-vs-mill) are what actually fill the claims.
  // Gating the army starved hard through shooting wars (holdGroup 917/
  // 1000 ticks) and exempting-at-war flipped hard-med — both sim-proven.
  // Eco-first (AoE2): below the next age's villager benchmark, food belongs
  // to the TC — militia spend otherwise drains food faster than it
  // regenerates and every AI sits in the Dark Age forever. A small standing
  // defense is still allowed, and pressure overrides.
  let next=teamAge[ai.team]+1;
  let ecoTarget=next<AGES.length&&next<=(profile.maxAge!=null?profile.maxAge:AGES.length-1)&&profile.ageUpVils&&profile.ageUpVils[next];   // (no next age planned: nothing to save villagers' food for)
  if(ecoTarget&&!underPressure){
    let vilCount=entities.filter(e=>e.team===ai.team&&e.type==='unit'&&e.utype==='villager').length;
    if(vilCount<ecoTarget&&currentArmy>=standing)return;
  }
  // Only currently-unlocked rosters — Dark-age barracks train militia only. Knights come from a Castle (BLDGS.CASTLE):
  // none standing, none picked.
  let castle=entities.find(b=>b.type==='building'&&b.team===ai.team&&b.btype==='CASTLE'&&b.complete&&b.hp>0)||null;
  let types = AI_MIL_TYPES.filter(t=>t!=='scout'&&isUnlocked(ai.team,t)&&(t!=='knight'||castle)); // (the scout is recon only: see below)
  if(types.length===0)return;
  // Rock-paper-scissors counters, per the unit descriptions in core.js. The
  // scout line is reserved SOLELY for recon (controlAIScouts owns every
  // utype==='scout'), so it is never a military pick. Picked from real
  // scouted intel, not omniscient knowledge of the player's army.
  let counterMap={scout:'spearman',knight:'spearman',archer:types.includes('knight')?'knight':'militia',militia:'archer',spearman:'archer'};
  // Castle-age siege contingent: keep ~1 ram per 6 army slots so attacks can crack walls/towers instead of bouncing
  // off them (target choice already points rams at structures — see chooseAIAttackTarget).
  let ramCount=entities.filter(e=>e.team===ai.team&&e.type==='unit'&&e.utype==='ram').length
    +readyBarracks.reduce((s2,b)=>s2+b.queue.filter(q=>q==='ram').length,0);
  let ramGold=UNITS.ram.cost.g||0;
  // A siege is the resolution phase: rams are the weapon that out-damages the repair treadmill (22.4 vs 18.75 hp/s),
  // so the train deepens from 1-per-6 slots to 1-per-3 while the field squad is at the enemy town.
  let ramShare=aiSieging(ai)?3:6;
  let ramTarget=Math.ceil((aiWaveSize(ai,profile)+profile.armyReserve)/ramShare);   // (from the base army: a rich army's extra is fighters)
  let wantRam=isUnlocked(ai.team,'ram')&&ramCount<ramTarget&&(aiSieging(ai)||!aiWantsSecondTC(ai,profile));   // (a second Town Center's wood first, but in an assault)
  let pickUnitType=()=>{
    // NOTE: don't mutate ramCount/wantRam here — the actual queueUnit can still
    // fail (pop cap) and fall back to spearman/militia, which would leave ram
    // accounting overstated and under-produce rams. The caller updates the count
    // only on a confirmed ram queue.
    if(wantRam&&canAfford(ai.team,UNITS.ram.cost)) return 'ram';
    // Saving for a ram and only wood is missing: train the wood-free militia
    // so wood banks toward the ram — self-play showed wood is the chronic
    // constraint, so AIs reached Castle rich in gold yet never fielded a ram.
    // ramWoodReserve (AI_LEVELS) scopes how long the banking lasts: hard for
    // its whole siege train, medium/easy only for the FIRST door-opener ram —
    // an open-ended reserve kept medium mono-militia for all of Castle age.
    {let store=resourceStore(ai.team);
    // During a siege the banking scope covers the DEEPENED train — medium's first-ram-only reserve otherwise stops
    // feeding it.
    let ramBankScope=aiSieging(ai)?Math.max(profile.ramWoodReserve||0,Math.ceil((aiWaveSize(ai,profile)+profile.armyReserve)/3)):(profile.ramWoodReserve||0);
    if(wantRam&&ramCount<ramBankScope&&store.gold>=ramGold+(UNITS.militia.cost.g||0)&&store.wood<(UNITS.ram.cost.w||0)&&isUnlocked(ai.team,'militia'))return 'militia';} // (its own gold on top: else it ate the ram's, and the gold-free spearman next ate the wood)
    // Saving for a ram but gold-short: train the gold-free spearman so gold
    // banks toward the ram instead of dribbling into militia/knights —
    // otherwise attacks bounce off walls forever (the finishing stalemate).
    if(wantRam&&resourceStore(ai.team).gold<ramGold&&isUnlocked(ai.team,'spearman'))return 'spearman';
    let counts=ai.intel&&ai.intel.unitCounts;
    if(counts){
      let dominant=Object.keys(counts).filter(t=>counterMap[t]).sort((a,b)=>counts[b]-counts[a]||(a<b?-1:a>b?1:0))[0]; // lexical tiebreak (Object.keys order isn't a sim contract)
      // Counter-pick most of the time once there's real intel on what the
      // player is fielding — not always, so the matchup isn't perfectly
      // predictable/exploitable by the player switching unit types.
      if(dominant&&simRandom()<(profile.counterPick!=null?profile.counterPick:0.7)&&isUnlocked(ai.team,counterMap[dominant]))return counterMap[dominant];
    }
    // A script's unit mix (js/aiscript.js): the unlocked type furthest below its share of the army (ties by name).
    if(profile.unitMix){
      let mix=profile.unitMix, have={}, total=0, wsum=0;
      for(const e of entities) if(e.team===ai.team&&e.type==='unit'&&mix[e.utype]!=null){ have[e.utype]=(have[e.utype]||0)+1; total++; }
      for(const b of castle?readyBarracks.concat(castle):readyBarracks) for(const q of b.queue) if(mix[q]!=null){ have[q]=(have[q]||0)+1; total++; }
      let opts=Object.keys(mix).filter(t=>mix[t]>0&&types.includes(t)).sort();
      for(const t of opts) wsum+=mix[t];
      let best=null, bestGap=-Infinity;
      for(const t of opts){ const gap=mix[t]/wsum-(total?(have[t]||0)/total:0); if(gap>bestGap){ bestGap=gap; best=t; } }
      if(best) return best;
    }
    return types[simRandInt(0, types.length - 1)];
  };

  // Count queued military across ALL barracks against the cap — a
  // per-barracks check lets multiple barracks overshoot maxArmy by a full
  // queue, double-spending food the villager planner may have reserved.
  let queuedArmy=(castle?readyBarracks.concat(castle):readyBarracks).reduce((s,b)=>s+b.queue.filter(q=>q!=='scout').length,0); // scout isn't army (see currentArmy)
  // Hoist the population read out of the while-condition: used/cap don't
  // change while we queue, so track queued pop incrementally instead of
  // re-scanning all entities per iteration.
  let popUsedT=teamPopUsed(ai.team), popCapT=teamPopCap(ai.team), popQueuedT=teamQueuedPop(ai.team);
  readyBarracks.forEach(barracks=>{
    while(barracks.queue.length<profile.queueLimit&&popUsedT+popQueuedT<popCapT&&currentArmy+queuedArmy<maxArmy&&aiHandOpen(ai,'q'+barracks.id,HAND.GROW)){
      let utype = pickUnitType();
      // a knight at the Castle (its queue full: the Barracks can't train one — canQueueUnit — and the fallbacks below take it)
      let at = utype==='knight'&&castle ? castle : barracks;
      // Counter-pick first, then cheaper fallbacks if it's unaffordable.
      let placed = queueUnit(at,utype).ok ? utype
                 : queueUnit(barracks,'spearman').ok ? 'spearman'
                 : queueUnit(barracks,'militia').ok ? 'militia' : null;
      if(placed){
        aiHand(ai,'q'+barracks.id,HAND.GROW); queuedArmy++;
        popQueuedT+=unitPop(placed); // keep the hoisted pop count in step with the queue
        if(placed==='ram'){ ramCount++; if(ramCount>=ramTarget)wantRam=false; } // count only a CONFIRMED ram (the same share wantRam used)
      } else {
        break;
      }
    }
  });
}

const AI_REBALANCE_MAX=2; // gatherers re-tasked per decision — gradual, avoids thrash

// The wall-labor governor (see assignAIVillagers): WALL/GATE work gets at most a third of the workforce. Shared with
// checkNextBuild, where a finished segment's builder would otherwise chain onto the next one forever.
function isWallWork(b){return !!b&&(isWallBtype(b.btype)||isGateBtype(b.btype));}
function aiWallBuilderCap(vilCount){return Math.max(2,Math.floor(vilCount/3));}
function aiWallCrewFull(team,except){
  let v=0,w=0;
  for(let i=0;i<entities.length;i++){
    const u=entities[i];
    if(u.type!=='unit'||u.utype!=='villager'||u.team!==team||u.hp<=0)continue;
    v++;
    if(u!==except&&u.task==='build'&&isWallWork(entitiesById.get(u.buildTarget)))w++;
  }
  return w>=aiWallBuilderCap(v);
}

function assignAIVillagers(ai,vils,profile){
  let incompleteBuilds=entities.filter(en=>en.type==='building'&&en.team===ai.team&&(!en.complete || en.hp < en.maxHp));
  // Active re-tasking by need: the balancer below only re-picks for an IDLE
  // or STALE villager, so workers locked on a still-productive resource were
  // never moved when priorities flipped (choppers piling wood while food
  // starved). Pull a few workers off any task with clearly MORE hands than
  // aiEcoPlan wants and let assignAIGatherTask re-pick the neediest resource.
  let desired=aiEcoPlan(ai,vils.length,profile);
  let counts=countAIGatherers(vils);
  let rebalanced=0;
  // Construction-labor governor: the wall ring is dozens of segments and with
  // buildersPerBuilding=1 every spare villager grabs a different one — the
  // whole town downs tools to wall while gathering freezes. Cap WALL/GATE
  // work to a third of the workforce; a healthy economy that walls slower
  // beats a frozen one that walls fast then starves. Houses/farms/barracks/TC
  // are uncapped — few, and economically essential.
  let wallBuilderCap=aiWallBuilderCap(vils.length);
  let wallBuilders=vils.filter(u=>u.task==='build'&&isWallWork(entitiesById.get(u.buildTarget))).length;
  let overSubscribed=(task)=>{
    if(!GATHER_TASKS[task])return false;
    // clear surplus only — but a task the plan no longer wants at all gives up every hand (1-2 stone miners outlived
    // the plan dropping stone and banked hundreds of it while food starved the age-up)
    if(!(desired[task]>0 ? (counts[task]||0) > Math.max(1,desired[task])+1 : (counts[task]||0) > 0))return false;
    return Object.keys(desired).some(k=>k!==task && (counts[k]||0) < (desired[k]||0)); // somewhere needs hands
  };
  vils.forEach(v=>{
    // Sheltering villagers (inside a building or running to one after the
    // town bell) are off-limits: re-tasking them while immobile can claim
    // them as the sole builder of something they can't reach.
    if(v.garrisonedIn||v.task==='garrison')return;
    if(v.path.length>0||v.target)return;
    // A hauler at the drop (tucking in, throwing) is mid-trip, not idle: re-tasked there it walked off with its load.
    // The drop resumes its job, or leaves it idle for the next decision. (One waiting out an unreachable drop is free.)
    if(v.task==='return'&&!retryActive(v,RETRY.DROP_WAIT))return;
    if(v.task==='build'){
      // isAIGatherTaskStale() doesn't know 'build' as a task type — treating
      // a builder as stale yanks it off mid-construction and oscillates.
      // Only leave the build if its target is actually gone/finished.
      let target=v.buildTarget&&entitiesById.get(v.buildTarget);
      if(target&&target.team===ai.team&&(!target.complete||target.hp<target.maxHp))return;
    }
    let build=neededAIBuildingWork(ai,incompleteBuilds,vils,profile,v);
    if(build&&v.task!=='build'){
      // Throttle wall/gate construction to the governor above; let the villager
      // fall through to gathering when the wall crew is already at capacity.
      if(isWallWork(build)&&wallBuilders>=wallBuilderCap){
        // fall through to gather
      } else {
        const wall=isWallWork(build), later=wall||build.complete;   // (a wall is one job, however many its pieces)
        if(aiHand(ai,'site'+(wall?'wall':build.id),later?HAND.TIDY:HAND.KEEP)){
          assignAIBuilder(v,build);
          if(wall)wallBuilders++;
          return;
        }
        if(!later)return;   // (a wall, a repair can wait: he gathers meanwhile)
      }
    }
    if(v.task&&v.task!=='build'&&!isAIGatherTaskStale(v)){
      // Still productive on its current resource — leave it unless the mix is
      // badly skewed from what the economy needs now (capped per decision), OR
      // it's a lone stone miner sitting on a stone hoard (the >800→chop cutoff
      // only applies at assignment, so a single miner otherwise mines forever).
      let hoardStone = v.task==='mine_stone' && resourceStore(ai.team).stone>Math.max(800,aiStoneWanted(ai,aiProfileFor(ai.team)));
      if(rebalanced<AI_REBALANCE_MAX && (overSubscribed(v.task)||hoardStone) && aiHandOpen(ai,aiHandful(v),HAND.TIDY)){
        rebalanced++;
        counts[v.task]=(counts[v.task]||0)-1;              // source loses a hand
        aiHand(ai,aiHandful(v),HAND.TIDY); assignAIGatherTask(ai,v,vils,profile,desired);
        if(GATHER_TASKS[v.task])counts[v.task]=(counts[v.task]||0)+1; // ...and credit the destination, so a 2nd pull this tick judges against the updated mix
      }
      return;
    }
    const key=aiHandful(v); if(!aiHandOpen(ai,key,HAND.KEEP))return;
    assignAIGatherTask(ai,v,vils,profile,desired);
    if(v.task||v.target||v.path.length)aiHand(ai,key,HAND.KEEP);   // (one nothing was found for: no order given)
  });
}
function aiHandful(v){ return 'work'+Math.round(v.x/6)+','+Math.round(v.y/6); }   // (those standing together: one box drawn, one click)

function neededAIBuildingWork(ai,incompleteBuilds,vils,profile,v){
  return incompleteBuilds.find(build=>{
    // Exhausted farms are NOT building work: auto-reseed pays from the bank
    // (updateBuilding, js/logic.js). Offering them here put every idle
    // villager on a walk-to-farm treadmill that starved the gather assigner.
    if (build.btype === 'FARM' && build.exhausted) return false;
    // A builder recently failed at this site — unreachable, or a repair
    // the bank couldn't pay (js/logic.js stamps the back-off; expires).
    if ((build.buildBackoffUntil||0) > tick) return false;
    // A site in a danger zone waits, as gathering does: a raid's battered wall drew idle villagers out to die at it.
    { const c = footprintCenter(build); if (!aiVillagerSafeAt(ai.team, c.x, c.y)) return false; }
    let assigned=vils.filter(u=>u.task==='build'&&u.buildTarget===build.id).length;
    if (assigned >= profile.buildersPerBuilding * (build.btype === 'TC' ? 2 : 1)) return false;   // (a Town Center takes minutes: twice the hands)

    // Reachability is checked from the ACTUAL builder v, not the TC: a villager
    // sealed off from the ring (caught outside when the wall closed, boxed in a
    // pocket) must not be handed a foundation only the TC can reach — that's
    // the churn-until-watchdog loop. Falls back to the TC when no v is given.
    let src = v || entities.find(e => e.team === ai.team && e.btype === 'TC');
    if (src && !canReachBuilding(src, build)) return false;
    return true;
  });
}

function assignAIBuilder(v,build){
  v.task='build';
  v.buildTarget=build.id;
  v.target=null;
  clearGatherTarget(v);
  pathToBuilding(v,build);
  // No path and not already at the site (forest-locked pocket, sealed-in
  // ring tile): back the foundation off and stand down NOW — parking the
  // villager on an unreachable job feeds the retry/reassign loop that the
  // stuck-watchdog then has to break up.
  let close=build.btype==='FARM'?dist(v,{x:build.x+0.5,y:build.y+0.5})<1.2:adjToBuilding(v.x,v.y,build);
  if(v.path.length===0&&!close){
    build.buildBackoffUntil=tick+T30(900);
    v.task=null;
    v.buildTarget=null;
    return;
  }
  if(build.btype==='FARM')depositFirst(v,'food');   // (a farm's builder farms it next: a wood/gold load would be dropped then)
}

function isAIGatherTaskStale(v){
  if(!GATHER_TASKS[v.task])return true;
  if(v.gatherX<0)return false;
  let cfg=GATHER_TASKS[v.task];
  let tile=map[v.gatherY]&&map[v.gatherY][v.gatherX];
  return !tile||tile.t!==cfg.terrain||tile.res<=0||!canGatherTile(v,cfg.terrain,v.gatherX,v.gatherY);
}

// Nearest huntable herdable (live sheep or standing carcass) this villager
// can actually reach — AoE2's free, finite opening food. Only gaia strays or
// our own flock (never poach an enemy's), within a short leash; a live sheep
// converts to us as the villager closes (js/logic.js). Several villagers can
// ring one carcass, so no per-sheep cap is needed.
const AI_SHEEP_HUNT_RANGE=24;
function nearestAISheep(ai,v){
  let cands=[];
  for(let e of entities){
    if(e.hp<=0)continue;
    if(e.utype!=='sheep'&&e.utype!=='sheep_carcass')continue;
    if(e.team!==GAIA_TEAM&&e.team!==ai.team)continue; // gaia strays or our own flock; never poach an enemy's
    // A stray must be SEEN before it can be claimed (information parity).
    // Own-flock sheep light their own sight disk, so this only gates unseen
    // gaia strays at the leash edge.
    if(!entityVisibleToTeam(e,ai.team))continue;
    if(foundUnreachable(v,e.id))continue;   // (a carcass it stood by and couldn't carve: updateUnitCombat)
    // (penned among trees, a sheep one corner away can't be struck: its own tile must be walked to, not just beside it)
    if(e.utype==='sheep'&&!regionReaches(v.x,v.y,e.x,e.y,v.id,0))continue;
    let d=Math.abs(e.x-v.x)+Math.abs(e.y-v.y);
    if(d<=AI_SHEEP_HUNT_RANGE)cands.push({e,d});
  }
  cands.sort((a,b)=>a.d-b.d||a.e.id-b.e.id); // deterministic tiebreak
  for(let c of cands)if(pathReaches(v.x,v.y,c.e.x,c.e.y,v.id))return c.e;
  return null;
}

// `plan`: assignAIVillagers' aiEcoPlan for this pass (nothing it reads changes mid-pass) — recomputing it per villager
// scanned every entity each time.
function assignAIGatherTask(ai,v,vils,profile,plan){
  let desired=plan||aiEcoPlan(ai,vils.length,profile);
  let counts=countAIGatherers(vils);
  // What can this villager work for task T right now? Returns a resource TILE
  // {x,y}, or a {sheep} sentinel for forage. findNearTile is a proximity
  // probe only (a tile can be "near" yet walled off), so pathReaches is the
  // real gate. null = unfulfillable; stone with a full stockpile is
  // unfulfillable so a lone miner doesn't mine a useless hoard.
  let targetFor=(task)=>{
    if(task==='mine_stone'&&resourceStore(ai.team).stone>Math.max(800,aiStoneWanted(ai,aiProfileFor(ai.team))))return null;
    // (nowhere to bank it — its Town Center and Mill lost: farmers stood by with full loads while the wood to rebuild ran short)
    if(GATHER_TASKS[task]&&!nearestDrop(v,GATHER_TASKS[task].resource))return null;
    if(task==='forage'){
      // Wild food, AoE2 order: eat the free, finite SHEEP first, before berry
      // bushes — ignoring starting herdables Dark-Age-locked food-poor starts.
      let sheep=nearestAISheep(ai,v);
      if(sheep)return{sheep};
    }
    let cfg=GATHER_TASKS[task]; if(!cfg)return null;
    let t=findNearTile(v,cfg.terrain,null,null,true); // proximity probe, no claim
    return (t&&pathReaches(v.x,v.y,t.x,t.y,v.id))?t:null;
  };
  // Assign the highest-DEFICIT task (most under-staffed vs the plan) that
  // this villager can actually fulfil. Skipping unfulfillable tasks is the
  // point: dumping every unmeetable demand onto wood banked mountains of wood
  // while gold/food starved — the next REAL need takes the hand instead.
  let ranked=Object.keys(desired)
    .filter(t=>GATHER_TASKS[t])
    .sort((a,b)=>(counts[a]||0)/desired[a]-(counts[b]||0)/desired[b]||(a<b?-1:a>b?1:0)); // lexical tiebreak on task name
  let task=null, target=null;
  // Starving with no food to gather here (forage gone or unsafe, no farm yet): gold and stone buy nothing that feeds
  // the town — wood does (farms). A raided Dark-Age AI otherwise mined gold at 0 food until it never aged up.
  let starving=resourceStore(ai.team).food<UNITS.villager.cost.f*2, foodHere=null;
  for(let t of ranked){
    if(starving&&(t==='mine_gold'||t==='mine_stone')){
      if(foodHere===null)foodHere=!!(targetFor('forage')||(desired.farm&&targetFor('farm')));
      if(!foodHere)continue;
    }
    let tg=targetFor(t); if(tg){task=t;target=tg;break;}
  }
  if(!task){
    // Every resource the plan wants is walled off from where this villager
    // stands. Walk to/through the nearest own GATE (own units pass the centre
    // tile) so the rest of the map opens up, then re-evaluate next decision.
    let gates=(ai.gatePairs||[]).filter(p=>p.length).map(p=>p[Math.floor(p.length/2)]).filter(g=>(Math.abs(v.x-g.x)+Math.abs(v.y-g.y))>1.5&&pathReaches(v.x,v.y,g.x,g.y,v.id));
    if(gates.length){
      gates.sort((a,b)=>(Math.abs(v.x-a.x)+Math.abs(v.y-a.y))-(Math.abs(v.x-b.x)+Math.abs(v.y-b.y))||a.x-b.x||a.y-b.y); // positional tiebreak
      v.task=null;v.target=null;v.buildTarget=null;clearGatherTarget(v);
      pathUnitTo(v,gates[0].x,gates[0].y);
      return;
    }
    task='chop'; // last resort — wood is virtually always somewhere reachable
  }
  v.buildTarget=null;
  clearGatherTarget(v);
  // Herdable food: hunt it directly, target-based with NO task, exactly like
  // the player's sheep command (js/commands.js) — the harvest path only runs
  // on `target && !task` (js/logic.js); setting task alongside wedges the
  // villager. countAIGatherers credits a sheep-targeting villager as forage.
  if(target&&target.sheep){ v.task=null; v.target=target.sheep.id; depositFirst(v,'food'); return; }
  v.task=task;
  v.target=null;
  // Drop-anchor the gather tile: prefer the resource patch nearest this task's
  // own drop-off (its camp/TC) — short round trips, and a freshly-placed camp
  // gets used instead of hauling across the map. Falls back to the reachable
  // tile the selection loop already found.
  let gc=GATHER_TASKS[v.task];
  if(gc){
    let drop=nearestDrop(v,gc.resource);
    if(drop){
      let anchor={x:drop.x+(drop.w||1)/2,y:drop.y+(drop.h||1)/2};
      let at=findNearTile(v,gc.terrain,null,anchor);
      if(at&&pathReaches(v.x,v.y,at.x,at.y,v.id))target=at;
    }
    if(target&&target.x!=null){
      // PARITY: claim + approach through THE shared helpers the human
      // gather-click uses (claimGatherTileNear fans co-gatherers onto distinct
      // NODES; pathToContact + contactClaims ring distinct adjacent STANDS).
      // The AI's drop-anchored CHOICE above is decision-making; the
      // claiming/standing MECHANICS are now identical to a player's.
      let g=claimGatherTileNear(v, gc.terrain, target.x, target.y);
      v.gatherX=g.x; v.gatherY=g.y;
      pathToGatherNode(v, g.x, g.y);
    }
    depositFirst(v,gc.resource);
  }
}
// A villager handed a job for a DIFFERENT resource than it's carrying drops its load off first, then starts the job
// (the sim drops a mismatched partial load at retask, AoE2) — re-tasks mostly land mid-load, and threw ~250 resources
// a team away per 25 game-minutes. The job (or a sheep target) resumes after the drop (prevTask / kept target).
function depositFirst(v,resource){
  if(!(v.carrying>0)||v.carryType===resource)return;
  if(!nearestDrop(v,v.carryType)){ v.carrying=0; return; }   // (nowhere to bank it: dropped — sent to bank it, it stood idle for good)
  clearUnitPath(v);
  v.prevTask=v.task; v.task='return';
}

const AI_SHORT_FOR={w:'chop',s:'mine_stone',g:'mine_gold'};
const AI_SHORT_PER=75, AI_SHORT_MAX=4;   // gatherers drawn to what the eco fund is short of (aiEcoPlan)
function aiEcoPlan(ai,vilCount,profile){
  const fund=aiEcoFund(ai,profile);
  // No Town Center (the fund: its price alone): food and gold buy nothing but through the Market — every hand to what
  // the price is short of, in the measure it is short, one on gold for the Market. Before every other plan: a town
  // that lost its Barracks too fell to the opening's, and its farmers' reseeds burned the wood it was saving.
  if(!teamTC(ai.team)){ const st=resourceStore(ai.team), p={mine_gold:0};
    for(const k in AI_SHORT_FOR){ const short=(fund[k]||0)-st[resourceName(k)]; if(short>0)p[AI_SHORT_FOR[k]]=(p[AI_SHORT_FOR[k]]||0)+Math.ceil(short/AI_SHORT_PER); }
    // (as head counts, the whole town's: the rebalancer frees a farmer only for work the plan is short of hands on)
    let sum=0; for(const k in p)sum+=p[k]; if(!sum)return {mine_gold:1};
    for(const k in p)p[k]=Math.max(1,Math.round(p[k]*vilCount/sum));   // (gold: one hand, for the Market)
    return p; }
  let militaryStarted=entities.some(e=>e.team===ai.team&&e.type==='building'&&e.btype==='BARRACKS');
  // AoE2 Dark Age economy: food + wood first (villager production and
  // buildings), gold only once military production begins, stone only for
  // walls/towers (the wall-plan boost below handles that).
  // (the early plans keep the farms staffed: without a farm key the rebalancer
  // pulled farmers off to chop — a raided town of 5 starved)
  let farmsNow=aiFarms(ai).filter(e=>e.complete&&!e.exhausted).length;
  const early=p=>farmsNow>0?{...p,farm:farmsNow}:p;
  if(vilCount<=5)return early({forage:4,chop:2});
  if(!militaryStarted)return early(teamAge[ai.team]>=1?{forage:4,chop:4,mine_gold:1}:{forage:4,chop:4});
  // Only include 'farm' key when value > 0 — a zero denominator in the gatherer sort produces NaN
  // SPREAD the profile's ratios: this function mutates `base` below (farm
  // key, wall stone boost) and must never write into the shared AI_LEVELS.
  let base={...profile.ecoRatios};
  // Staff the farms we actually have: ~one farmer per active farm, never
  // below the profile floor. Keyed on the FARMS existing, NOT on owning a
  // Mill: farms drop at the TC too — mill-gated staffing built plots and
  // assigned zero farmers (Dark-Age lock, sim finding).
  let activeFarms=aiFarms(ai).filter(e=>e.complete&&!e.exhausted).length;
  if(activeFarms>0){
    base.farm=Math.max(profile.farmShare,activeFarms);
  }
  // A palisade ring is a WOOD sink — pull extra gatherers onto wood until
  // it's finished. NOT while under real attack: wall placement pauses then
  // (planAIWalls under-attack doctrine), so the +3 chop would divert hands
  // from food for wood nothing will spend.
  let wallPlan=ai.wallPlan;
  if(wallPlan&&!wallPlan.every(t=>t.done)&&!aiRecentlyRaided(ai))base.chop=(base.chop||1)+3;
  else if(aiWantsSecondTC(ai,profile))base.chop=(base.chop||1)+3;
  // Demand rebalancing (AoE2 AIs re-task gatherers by need): a fat stockpile
  // stops attracting hands — fixed ratios chopped forever while the age cost
  // stayed out of reach.
  let store=resourceStore(ai.team);
  if(store.wood>600&&base.chop)base.chop=Math.max(1,Math.floor(base.chop/2));
  if(store.gold>500&&base.mine_gold)base.mine_gold=Math.max(1,Math.floor(base.mine_gold/2));
  if(store.stone>aiStoneWanted(ai,profile)&&base.mine_stone)delete base.mine_stone;
  // FOOD hoard sheds too: farm share is sticky (one farmer per active farm),
  // so a food-unit army composition banked thousands of food while wood
  // pinned near zero. Halve farm/forage above 600 banked and push the freed
  // hands to wood, the universal constructive sink.
  // (not while the age-up still needs the food: Castle costs 800, and halving the farmers at 600 delayed it)
  let ageFood=ai.savingForAge&&AGES[teamAge[ai.team]+1]&&AGES[teamAge[ai.team]+1].cost.f||0;
  if(store.food>600&&store.food>=ageFood){
    if(base.farm)base.farm=Math.max(1,Math.floor(base.farm/2));
    if(base.forage)base.forage=Math.max(1,Math.floor(base.forage/2));
    base.chop=(base.chop||1)+2;
  }
  if(store.food<250){
    if(base.farm)base.farm*=2;
    if(base.forage)base.forage*=2;
  }
  // WOOD runs dry the same way — and it's what farms, houses and the army are built from: food spent as fast as it's
  // gathered doubled the food share forever while wood sat at zero and the whole town stalled. Low wood gets the same
  // doubling (not while saving for an age: that wants food/gold, below).
  if(store.wood<150&&!ai.savingForAge)base.chop=(base.chop||1)*2;
  // Gold with no spend in sight stops attracting hands: banked while wood is dry, one miner is plenty.
  if(store.gold>300&&store.wood<150&&base.mine_gold)base.mine_gold=1;
  // Saving for the next age: bias gatherers toward the resources that age
  // actually COSTS. Gold always drops at the TC, so pointing more hands at
  // gold accrues the age price even with the gold camp unreachable — this is
  // what unlocks Castle-age units for the AI at all.
  if(ai.savingForAge){
    let next=teamAge[ai.team]+1;
    let cost=(AGES[next]&&AGES[next].cost)||{};
    if(cost.g&&store.gold<cost.g)   base.mine_gold=(base.mine_gold||1)+4;
    else if(base.mine_gold)         base.mine_gold=1;   // the age's gold (if any) is banked
    if(cost.f&&store.food<cost.f){ if(base.farm)base.farm+=2; base.forage=(base.forage||1)+2; }
    // don't keep pouring hands into wood/stone the age-up (food/gold) doesn't need — but only once wood is banked:
    // farms are reseeded with wood, and a dry woodline idled the farmers the age's food was waiting on (deadlock)
    if(base.chop&&store.wood>=150)base.chop=Math.max(1,Math.floor(base.chop/2));
    if(base.mine_stone)delete base.mine_stone;
  }
  // What the fund's goals are still short of draws hands — one for every AI_SHORT_PER short, AI_SHORT_MAX at most a
  // resource: a Castle's stone, a tech's gold, a Town Center to raise again. One rule for them all (the assigner
  // skips what it has nowhere to bank).
  for(const k in AI_SHORT_FOR){ const short=(fund[k]||0)-store[resourceName(k)]; if(short>0)base[AI_SHORT_FOR[k]]=(base[AI_SHORT_FOR[k]]||0)+Math.min(AI_SHORT_MAX,Math.ceil(short/AI_SHORT_PER)); }
  // Dark Age: food and wood only (AoE2) — gold and stone buy nothing until Feudal; the starting gold covers the
  // token militia. Gatherers banked 300+ gold there while the Feudal food took 19 minutes.
  if(teamAge[ai.team]===0){ delete base.mine_gold; delete base.mine_stone; }
  // A deep bank keeps one hand at most: the rest gather what's actually short (19 000 banked food with ten farmers
  // still on it, and no wood for the houses the army needed).
  const DEEP={food:['farm','forage'],wood:['chop'],gold:['mine_gold'],stone:['mine_stone']};
  for(const k in DEEP) if(store[k]>AI_BANK_DEEP) for(const g of DEEP[k]) if(base[g]) base[g]=1;
  return base;
}

function countAIGatherers(vils){
  return vils.reduce((counts,v)=>{
    if(GATHER_TASKS[v.task])counts[v.task]=(counts[v.task]||0)+1;
    // Sheep-hunters carry no gather task (target-based) — credit them as
    // forage so the plan doesn't pile still more hands onto food.
    else if(v.target){ let t=entitiesById.get(v.target); if(t&&(t.utype==='sheep'||t.utype==='sheep_carcass'))counts.forage++; }
    return counts;
  },{forage:0,farm:0,chop:0,mine_gold:0,mine_stone:0});
}

function planAIFarming(ai,aiTC,vils,profile){
  // Do NOT gate on having a Mill: the Mill only ever gets built on a BERRIES
  // patch (planAIDropSites), so a berry-less start would never farm — farms
  // drop at the TC just fine.
  // Start farming once the eco has legs (barracks up), BUT also at 8+
  // villagers without one: Dark-age forage DEPLETES, and waiting stalled
  // villager production (AoE2 lays farms in late Dark age).
  if(!hasAIBuilding(ai,'BARRACKS') && vils.length<8)return;
  if(vils.length<6||!canAfford(ai.team,BLDGS.FARM.cost))return;
  if(!aiEcoFundClear(ai,profile,BLDGS.FARM.cost))return;
  // A due Mill outranks the NEXT farm plot: continuous 60w farm spends
  // otherwise keep the bank under the mill's 100w forever (probe-proven).
  // Wood-only check — farms must never yield to food-priced techs.
  if(teamAge[ai.team]>=1&&hasAIBuilding(ai,'BARRACKS')&&!hasAIBuilding(ai,'MILL')
     &&resourceStore(ai.team).wood<(BLDGS.FARM.cost.w||0)+(BLDGS.MILL.cost.w||0))return;
  // Same yield for a RAIDED town's due bastion (PTOWER 110w in the dark,
  // TOWER's 25w later) — defense-after-harassment outranks the next plot.
  if((profile.maxTowers||0)>0&&ai.lastBaseHitTick!=null
     &&entities.filter(e=>e.type==='building'&&e.team===ai.team&&isTowerBtype(e.btype)).length<(profile.maxTowers||0)){
    let bw=(isUnlocked(ai.team,'TOWER')?BLDGS.TOWER.cost.w:BLDGS.PTOWER.cost.w)||0;
    if(resourceStore(ai.team).wood<(BLDGS.FARM.cost.w||0)+bw)return;
  }
  // Don't let NEW farm plots starve the BARRACKS of wood — the shared
  // army-faucet gate (aiBarracksFundClear) covers both pre-barracks and a
  // RAZED barracks. Reseeds of standing farms are untouched (logic.js bank
  // reseed).
  if(!aiBarracksFundClear(ai,BLDGS.FARM.cost.w))return;
  // ACTIVE farms only (exhausted ones auto-reseed and shouldn't block new
  // plots), against a target that grows with the workforce — a fixed 2-4
  // farm cap starved the AI's food economy once the berries ran out.
  let activeFarms=aiFarms(ai).filter(e=>!e.exhausted).length;
  let targetFarms=aiFarmTarget(vils,profile);
  // Deadlock breaker: farm target scales with villagers, villagers are gated
  // by food, food by farms — a town that lost its forage locked at N farms
  // forever. Idle hands + spare wood = plant more farms.
  let idleV=vils.filter(v=>!v.task&&!v.target&&!v.buildTarget&&v.path.length===0&&!v.garrisonedIn).length;
  if(idleV>1&&resourceStore(ai.team).wood>=200)targetFarms=Math.max(targetFarms,activeFarms+Math.min(idleV,4));
  // Hard ceiling: never more farms than ~3/4 of the workforce can staff —
  // unbounded, the idle-hands rule ratcheted wood into unworked plots; farms
  // only feed you if someone farms them.
  targetFarms=Math.min(targetFarms,Math.max(profile.targetFarms,Math.floor(vils.length*0.75)));
  if(activeFarms>=targetFarms)return;
  let pos=findAIFarmSpot(ai,aiTC);
  if(pos)placeAIBuilding(ai,'FARM',pos.x,pos.y);
}

// Farms wanted right now: the profile floor plus one per two villagers beyond a starting workforce of 8, capped at
// 3x the floor or a farm per 4 villagers, whichever is more (a growing economy keeps its food share on farms).
function aiFarmTarget(vils,profile){
  return Math.min(Math.max(profile.targetFarms*3, Math.ceil(vils.length/4)),
    profile.targetFarms+Math.max(0,Math.floor((vils.length-8)/2)));
}

// AoE2-style farm packing: farmers drop food at the nearest food drop-off
// (TC or Mill), so lay 2x2 plots in grid-aligned rows flush against those
// buildings, closest slot first, growing outward in aligned rings.
function findAIFarmSpot(ai,tc){
  const F=BLDGS.FARM.w; // 2-tile farm footprint (square)
  let maxR=Math.round(10*aiScale());
  let drops=[tc, ...entities.filter(e=>e.type==='building'&&e.team===ai.team&&e.btype==='MILL'&&e.complete)];
  let cands=[];
  for(let d of drops){
    // Candidate origins are aligned to this drop's own grid (multiples of F
    // from its origin) so the plots tile edge-to-edge with it and each other.
    let x0=d.x-F*Math.ceil(maxR/F), y0=d.y-F*Math.ceil(maxR/F);
    for(let fx=x0; fx<=d.x+d.w+maxR; fx+=F){
      for(let fy=y0; fy<=d.y+d.h+maxR; fy+=F){
        if(fx+F>d.x && fx<d.x+d.w && fy+F>d.y && fy<d.y+d.h) continue; // overlaps the drop
        // squared nearest-edge distance from the plot centre to the drop rect
        let cx=fx+F/2, cy=fy+F/2;
        let ex=Math.max(d.x-cx,0,cx-(d.x+d.w));
        let ey=Math.max(d.y-cy,0,cy-(d.y+d.h));
        let dd=ex*ex+ey*ey;
        if(dd>maxR*maxR) continue;
        cands.push({x:fx,y:fy,dd});
      }
    }
  }
  // Plots inside the wall ring first (a farm by a berry-mill outside the wall
  // is undefended food), then nearest drop-edge; deterministic tie-break.
  for(const c of cands)c.in=aiInsideWallRing(ai,c.x,c.y,F,F)?1:0;   // (once each: the ring test walks the whole plan)
  cands.sort((a,b)=>b.in-a.in || a.dd-b.dd || a.x-b.x || a.y-b.y);
  // Keep plots out of the gate corridor (a farmer in the gateway looks
  // wrong), and require the plot be reachable from the TC: an unreachable
  // farm parks as unbuildable work and wedges the assigned villager
  // (stuck-watchdog).
  let {x:tcx, y:tcy} = centerTile(tc);
  for(let c of cands){
    if(!canPlace('FARM',c.x,c.y,ai.team))continue;
    if(aiOnWallRing(ai,c.x,c.y,F,F,'FARM'))continue;   // (a farm on the ring is a hole in it)
    if(aiWouldBlockGate(c.x,c.y,F,F,ai.team))continue;
    if(!pathReaches(tcx,tcy,c.x,c.y,tc.id))continue;
    return {x:c.x,y:c.y};
  }
  return null;
}

// TRAINING target: how big an army this economy should field. Used ONLY as
// the production ceiling (maxArmy in queueAIMilitary). DECOUPLED from the
// LAUNCH threshold — launches are AoE2 army-size-driven (aiMinGroup); using this eco-scaled number as the launch bar was the
// defensive-death-spiral lock (an army dying at home could never reach it).
// The army the economy pays for: the next wave + the home reserve, raised by whatever the bank holds beyond a working
// float (~100 resources a soldier) up to the 200 pop limit, at every difficulty (AoE2's AI always spends: what it sends
// is what difficulty shapes — waveCap). A fixed target left hard AIs at 30 soldiers on 18 000 food with every tech done;
// houses follow the queued pop (ensureAIHousing). Saving for an age is spending, not surplus.
const AI_BANK_FLOAT=400, AI_BANK_PER_UNIT=100, AI_BANK_DEEP=1500;   // (deep: more of it buys nothing — see aiEcoPlan, planAIMarketExchange)
function aiArmyTarget(ai,profile){
  let base=aiWaveSize(ai,profile)+profile.armyReserve;
  if(ai.savingForAge)return base;
  let r=resourceStore(ai.team), spare=0;
  for(const k of ['food','wood','gold'])spare+=Math.max(0,(r[k]||0)-AI_BANK_FLOAT);
  let vils=entities.filter(e=>e.team===ai.team&&e.type==='unit'&&e.utype==='villager').length;
  return Math.max(base, Math.min(200-vils, profile.armyMax||Infinity, base+Math.floor(spare/AI_BANK_PER_UNIT)));
}
function aiWaveSize(ai,profile){
  let vils=entities.filter(e=>e.team===ai.team&&e.type==='unit'&&e.utype==='villager').length;
  let ecoArmy=Math.floor(Math.max(0,vils-(profile.armyEcoFloor||0))*(profile.armyPerVil||0.5));
  return Math.max(profile.attackSize, Math.min(profile.armyCap||60, ecoArmy));
}

const AI_MIL_TYPES=['militia','spearman','archer','scout','knight'];
const AI_DARK_AGE_ARMY=3;   // the Dark-Age standing guard (queueAIMilitary)
const AI_FEUDAL_ARMY=8;     // Feudal: a raiding squad + home guard, kept even while saving for Castle
const AI_FEUDAL_RAID_SIZE=5, AI_FEUDAL_RAID_MIN=3, AI_FEUDAL_RAID_EVERY=T30(2700); // ~90s between raids
// A directed siege holds under fire (AoE2): a ram (which can only usefully hit structures) keeps its order — the
// low-HP retreat (aiHpRetreat) must not yank it off. The escorting army handles defenders.
// Soldiers' sieges don't persist: every AI building attack is explicit (assignAttack), so exempting them benched the
// retreat for any soldier hacking at a house.
function holdsSiegeOrder(m){ return isSiegeUnit(m.utype); }

// ---- TACTICAL RETREAT (AoE2 sn-percent-health-retreat) ----
// A soldier low on HP that is ACTIVELY taking hits breaks off and runs home.
// The "actively being hit" window is the crux: with no field healing, a pure
// HP gate would permanently bench every wounded survivor — gating on recent
// damage means only a unit LOSING a fight right now disengages.
const AI_RETREAT_HP=0.30;        // retreat below 30% HP...
const AI_RETREAT_HIT_WINDOW=T30(90);  // ...while hit within the last ~3s
const AI_RETREAT_TICKS=T30(600);      // ~20s: run home, ignore re-acquire/retaliation
// percent-death-retreat approximation: a field squad down to 35% of the power it launched with comes home together
// to regroup, instead of trickling into the meat grinder one by one.
const AI_WAVE_RETREAT_FRACTION=0.35;
// AoE2 sn-scaling-frequency [10 game-minutes]: the minimum attack-group size
// grows +1 (sn-scale-minimum-attack-group-size) each interval past attackTick
// — see aiMinGroup. NOT difficulty-scaled (AoE2 doesn't).
const AI_ATTACK_SCALE_EVERY=T30(18000);
// AoE2 sn-maximum-attack-group-size [10]: the ceiling the SCALED minimum
// clamps to — without it the minimum outgrows what a pop-capped army keeps
// AVAILABLE and late-game attacks stop. waveCap (AoE2's scaled maximum group) bounds the field squad itself.
const AI_ATTACK_MIN_GROUP_CAP=10;
// Civilian-militia bounds: only a raid the workforce can genuinely beat is
// worth fighting (~3 militia-equivalents of power — unitPower('militia')=60);
// the response window is how long the bell stays suppressed while they fight.
const AI_MILITIA_MAX_THREAT=180;
const AI_MILITIA_WINDOW=T30(900);
const AI_ESCALATE_EVERY=T30(30); // militia-window escalation re-check (~1 game-second)
function aiRetreatUnit(m,aiTC){
  m.target=null;m.explicitAttack=false;m.groupSpeed=undefined;
  if(m.task==='garrison'){m.task=null;m.garrisonTarget=null;} // abandon boarding a ram
  let pt=nearestBldgPerimeter(m.x,m.y,aiTC,m.id);
  // Long enough to get home (the walk at its speed, +25%): a fixed ~20s ran out mid-map and the army turned
  // the unit back into the fight it fled.
  let home=simHypot((pt?pt.x:aiTC.x)-m.x,(pt?pt.y:aiTC.y)-m.y);
  m.retreatUntil=tick+Math.max(AI_RETREAT_TICKS,Math.ceil(home/(unitMoveSpeed(m)/TPS)*1.25));
  // The retreat is a shared MOVE order: resumeMultiLegMove re-paths a blocked
  // leg home, and any later AI assignment clears it for free (clearUnitPath
  // kind-cancels move orders).
  issueMoveOrder(m,pt?pt.x:Math.round(aiTC.x),pt?pt.y:Math.round(aiTC.y));
}

// A chase this unit can't win: a target much faster than it (a scout fleeing infantry) out of reach. Close in (it stopped
// to strike) it's fair game. Infantry trailed scouts round the town for whole games.
function aiHopelessChase(m,t){
  // (a bear is no runner: it comes at its hunters — its hunt was cancelled the tick it was ordered)
  return !!t&&t.type==='unit'&&!isWildPredator(t)&&unitMoveSpeed(t)>unitMoveSpeed(m)*1.2&&dist(m,t)>3;
}
// ---- AI MILITARY: SQUADS ----
// The army as two squads, each unit owned by one. HOME (everyone not in the field) holds the rally picket and
// answers threats at the base; the FIELD squad (ai.squad: hashed member ids + state) marches on an objective, fights
// what it meets, takes the town — breaching where it's walled — and comes home together once it has lost too much.
// No pass assigns a target another pass clears.
const SQ_MARCH=0, SQ_ATTACK=1;
// The field squad is at the enemy town (not a raid): the siege phase the ram train deepens for.
function aiSieging(ai){ return !!ai.squad&&ai.squad.state===SQ_ATTACK&&!ai.squad.raid; }
const AI_SQ_SLOT=6;             // a squad's places round its objective lie within this of it
const AI_SQ_ENGAGE=12;          // a marching member takes on what's within this of it (×aiScale)
const AI_SQ_ARRIVE=14;          // the squad's centre this close to the objective: arrived (×aiScale)
const AI_SQ_FIELD=18;           // …and once there, on what's within this of the objective (×aiScale)
const AI_SQ_STALL=T30(3600);    // at the objective with nothing to hit for this long: come home
// ---- THE NAVY: one boat detachment (profile.navy: 0 none, 1 the shore's defence and a raid by sea, 2 a landing too) ----
// Enemy boats it sees with archers aboard, by its town or its Dock: the ones shooting at its shore.
function aiSeaRaiders(ai,aiTC){
  const c=footprintCenter(aiTC), dock=aiDock(ai.team), dc=dock?footprintCenter(dock):null, R=AI_BASE_ALARM_RADIUS*aiScale();
  return aiVisibleEnemies(ai,e=>isNavalUnit(e)&&boatReach(e)>0&&(dist(e,c)<=R||(dc&&dist(e,dc)<=R)));
}
// A ferry by its Dock (a Boat, for no more than a Boat holds and no ferry there) takes up to AI_NAVY_CREW soldiers from those at home (they board by the player's own garrison
// command) and sails:
//  · at an enemy boat it sees — one shooting at its shore first, else the nearest (a fishing fleet: a raid) — archers
//    aboard: it lies to in their range and they shoot (the player's own boat-attack order);
//  · or, its field squad on the march at a town and nothing to fight at sea (navy 2): men of the line aboard, put ashore
//    at the squad's objective (the ferry's unload order) and handed to the squad — an attack from the sea side; the
//    empty ferry sails home (aiBoatsHome);
//  · or, nothing in sight but the enemy's town known, every AI_NAVY_PATROL_EVERY: archers aboard, a patrol to the sea off
//    that town (land 2) — the boats it comes on there (a fishing fleet) are its marks, and whoever walks its shore.
// Half its people lost, or with nothing left to do, it comes home and puts them ashore at the Dock; they're the planner's again.
const AI_NAVY_CREW=5, AI_NAVY_MIN=2, AI_NAVY_LAND_MIN=3, NV_BOARD=1, NV_SAIL=2, NV_HOME=3, AI_NAVY_BOARD_T=T30(1500), AI_NAVY_IDLE_T=T30(1200), AI_NAVY_NEAR=10, AI_NAVY_FERRIES=2, AI_NAVY_INLAND=14, AI_NAVY_PATROL_EVERY=T30(4500), AI_NAVY_STATION_T=T30(2400);
function aiNavy(ai,home,aiTC,profile,base){
  if(!(profile.navy>0)||!isUnlocked(ai.team,'ferry'))return;
  const dock=aiDock(ai.team); if(!dock||!dock.complete)return;
  const dc=footprintCenter(dock), cmd=(f,c)=>withCommandContext(ai.team,[f.id],()=>execUnitCommand(c));
  let nv=ai.navy, ferry=nv?entitiesById.get(nv.ferry):null;
  if(nv&&!(ferry&&ferry.hp>0&&ferry.team===ai.team)){ ai.navy=nv=null; ferry=null; }   // (sunk: its people with it — or taken, lying empty)
  const seaFoes=aiVisibleEnemies(ai,e=>isNavalUnit(e)&&!isCrewlessBoat(e)), raiders=aiSeaRaiders(ai,aiTC);
  const foeFor=f=>{ let best=null,bd=Infinity;   // (a boat shooting at its shore first; then the nearest it can sail to)
    for(const t of (raiders.length?raiders:seaFoes)){ const d=dist(f,t); if((d<bd||(d===bd&&t.id<best.id))&&regionReaches(Math.round(f.x),Math.round(f.y),Math.round(t.x),Math.round(t.y),f.id,2)){bd=d;best=t;} }
    return best; };
  if(!nv){
    // (its soldiers aboard a boat with no detachment — a prize boarded at sea, a save's — come home first: left, they
    // sat in it for good)
    const lifting=new Set(ai.lifts.map(l=>l.ferry));   // (a crossing's boats: aiCrossing's alone — brought home as adrift, its army was put ashore again as it boarded)
    const adrift=entities.filter(e=>e.team===ai.team&&isCarrierBoat(e)&&e.hp>0&&!e.possessed&&!lifting.has(e.id)&&e.garrison&&e.garrison.some(id=>{ const u=entitiesById.get(id); return u&&u.utype!=='villager'; })).sort((a,b)=>a.id-b.id)[0];
    if(adrift){ ai.navy={ferry:adrift.id,ids:adrift.garrison.slice(),state:NV_HOME,land:0,x:0,y:0,since:tick,sent:0}; return; }
    if(raiders.length)return;   // (boats shooting at its shore: its tower's and its archers' on land — none put out under their fire)
    // (a landing shot up before it reached the shore — a Castle's or a tower's arrows — is not tried again for a while)
    const landing=profile.navy>=2&&!seaFoes.length&&ai.squad&&!ai.squad.raid&&ai.squad.state===SQ_MARCH&&!base.threatened&&!dangerAt(ai.team,ai.squad.x,ai.squad.y);
    const coast=!seaFoes.length&&!landing&&!base.threatened&&profile.attacksVillagers!==false&&ai.tick>=profile.attackTick&&ai.intel&&ai.intel.tcSeen
      &&(ai.lastNavyTick<0||tick-ai.lastNavyTick>=AI_NAVY_PATROL_EVERY)&&!(ai.savingForAge&&!aiUnderRealPressure(ai)) ? aiMarchPoint(ai,aiTC) : null;
    if(!seaFoes.length&&!landing&&!coast)return;
    // its people: archers for a fight at sea, men of the line for a landing — at home, with nothing in hand; nearest the Dock
    // (…and whole enough: a hurt one is home again the moment it sails — the loss rule below)
    const fit=m=>isFootUnit(m.utype)&&!m.target&&!isRetreatingUnit(m)&&m.task!=='garrison'&&m.hp>=m.maxHp*0.75&&(landing?!(m.range>0):m.range>0);
    let crew=home.filter(fit).sort((a,b)=>dist(a,dc)-dist(b,dc)||a.id-b.id).slice(0,AI_NAVY_CREW);
    if(crew.length<(landing?AI_NAVY_LAND_MIN:AI_NAVY_MIN))return;
    const ferries=entities.filter(e=>e.team===ai.team&&e.utype==='ferry'&&e.hp>0&&!e.possessed&&!lifting.has(e.id));
    ferry=ferries.filter(f=>dist(f,dc)<=AI_NAVY_NEAR).sort((a,b)=>a.id-b.id)[0]||null;
    const dockFree=!dock.queue.length&&!dock.research&&!(ai.savingForAge&&!aiUnderRealPressure(ai));
    if(!ferry&&crew.length<=UNITS.fishingship.garrisonCap){
      // no more than a Boat holds: an empty Boat by the Dock takes them (a fifth of a Ferry's wood) — one spare past the
      // fishing fleet's cap is built for it (controlAIFishingShips leaves that one unmanned)
      const boats=entities.filter(e=>e.team===ai.team&&e.utype==='fishingship'&&e.hp>0&&!e.possessed);
      ferry=boats.filter(b=>isCrewlessBoat(b)&&dist(b,dc)<=AI_NAVY_NEAR&&!entities.some(u=>u.task==='garrison'&&u.garrisonTarget===b.id)).sort((a,b)=>a.id-b.id)[0]||null;
      if(!ferry){
        if(boats.length<=profile.maxFishingShips&&dockFree&&canAfford(ai.team,UNITS.fishingship.cost)&&canQueueUnit(dock,'fishingship')) queueUnit(dock,'fishingship');
        return;
      }
    }
    if(!ferry){
      if(ferries.length<AI_NAVY_FERRIES&&dockFree&&canAfford(ai.team,UNITS.ferry.cost)&&canQueueUnit(dock,'ferry')) queueUnit(dock,'ferry');
      return;
    }
    if(landing&&!regionReaches(Math.round(ferry.x),Math.round(ferry.y),ai.squad.x,ai.squad.y,ferry.id,AI_NAVY_INLAND))return;   // (its objective too far from any sea it can sail)
    if(coast&&!regionReaches(Math.round(ferry.x),Math.round(ferry.y),coast.x,coast.y,ferry.id,AI_NAVY_INLAND))return;
    const at=landing?ai.squad:coast||{x:0,y:0};
    crew=crew.slice(0,UNITS[ferry.utype].garrisonCap);
    nv=ai.navy={ferry:ferry.id,ids:crew.map(m=>m.id),state:NV_BOARD,land:landing?1:coast?2:0,x:at.x,y:at.y,since:tick,sent:0};
    if(coast)ai.lastNavyTick=tick;
    execGarrison({bldgId:ferry.id,unitIds:nv.ids},ai.team); aiProbe(landing?'navyLanding':coast?'navyPatrol':'navyRaid');
    return;
  }
  const alive=nv.ids.map(id=>entitiesById.get(id)).filter(u=>u&&u.hp>0), aboard=alive.filter(u=>u.garrisonedIn===ferry.id);
  const release=()=>{ ai.navy=null; };
  if(nv.state===NV_BOARD){
    nv.ids=alive.map(u=>u.id);
    // (a landing whose squad is gone — home, beaten — is off: no boarding only to step ashore again)
    if(nv.land===1&&(!ai.squad||ai.squad.raid)){
      for(const u of alive) if(!u.garrisonedIn&&u.task==='garrison'&&u.garrisonTarget===ferry.id){ u.task=null; u.garrisonTarget=null; clearUnitPath(u); }
      if(aboard.length){ nv.ids=aboard.map(u=>u.id); nv.state=NV_HOME; nv.since=tick; } else { release(); return; }
    } else {
    // It waits for whoever is walking to it (carrierAwaits: his own retries end that). One who lost his way — a blocked
    // step at the Dock — is told twice more (nv.sent counts); then it sails with those aboard, two at least, or is off.
    if(carrierAwaits(ferry))return;
    const idle=alive.filter(u=>!u.garrisonedIn);
    if(idle.length&&nv.sent<2&&garrisonHasRoom(ferry,idle[0])){ nv.sent++; execGarrison({bldgId:ferry.id,unitIds:idle.map(u=>u.id)},ai.team); return; }
    if(aboard.length>=2){ nv.ids=aboard.map(u=>u.id); nv.state=NV_SAIL; nv.since=tick; nv.sent=0; }
    else { if(aboard.length){ nv.state=NV_HOME; nv.since=tick; } else release(); return; }
    }
  }
  if(nv.state===NV_SAIL){
    if(!ferry.garrison||!ferry.garrison.length){   // (its people ashore — the landing made — or lost: nothing more for it)
      if(nv.land&&ai.squad){ for(const u of alive) if(!u.garrisonedIn&&!ai.squad.ids.includes(u.id)) ai.squad.ids.push(u.id); }
      release(); return; }
    // (a landing presses on hurt — but a man killed aboard before it is made means a shore under a castle's or towers'
    // arrows: off, home with the rest)
    if((alive.length<nv.ids.length||alive.some(u=>u.hp<u.maxHp*0.5))&&nv.land!==1){ nv.state=NV_HOME; nv.since=tick; }
    else if(nv.land===1&&alive.length<nv.ids.length&&aboard.length===alive.length){ issueOrder(ferry,null); clearUnitPath(ferry); nv.state=NV_HOME; nv.since=tick; stampDangerZone(ai,nv.x,nv.y,null,undefined,AI_LANDING_SHUN_R,AI_LANDING_SHUN); }   // (a man lost or half dead — a tower's arrows outreach theirs: under fire it can't answer — home; a landing presses on. The hull's hit points say nothing: a blow is someone's aboard)
    else if(nv.land===1){
      if(!ai.squad||ai.squad.raid){ nv.state=NV_HOME; nv.since=tick; }
      else if(!nv.sent){ nv.sent=1; nv.since=tick; cmd(ferry,{tileX:nv.x,tileY:nv.y}); }
      else if(!(ferry.order&&ferry.order.kind==='unload')){
        // (put ashore, and the squad's — the empty ferry sails home by the fleet's rule, aiBoatsHome; or it couldn't land them: home with them)
        if(ai.squad) for(const u of alive) if(!u.garrisonedIn&&!ai.squad.ids.includes(u.id)) ai.squad.ids.push(u.id);
        nv.ids=aboard.map(u=>u.id); nv.state=NV_HOME; nv.since=tick; }
    } else {
      const t=foeFor(ferry);
      if(t){ if(nv.land!==2)nv.since=tick; if(dist(ferry,t)>boatReach(ferry)) cmd(ferry,{tileX:Math.round(t.x),tileY:Math.round(t.y),targetId:t.id}); }
      else if(nv.land===2&&!nv.sent){ nv.sent=1; nv.since=tick; issueMoveOrder(ferry,nv.x,nv.y); }   // (out to the sea off their town: as near it as it can sail)
      else if(tick-nv.since>(nv.land===2?AI_NAVY_STATION_T:AI_NAVY_IDLE_T)){ nv.state=NV_HOME; nv.since=tick; }
      if(t&&nv.land===2&&tick-nv.since>AI_NAVY_STATION_T*2){ nv.state=NV_HOME; nv.since=tick; }   // (a patrol has its time: then home, whatever's in sight)
    }
  }
  if(nv.state===NV_HOME){
    if(!ferry.garrison||!ferry.garrison.length){ release(); return; }
    if(ferry.path.length)return;
    if(boatNearShore(ferry)&&dist(ferry,dc)<=AI_NAVY_NEAR){ boatDisembark(ferry); if(!ferry.garrison.length||tick-nv.since>AI_NAVY_BOARD_T*2){ release(); } return; }
    issueMoveOrder(ferry,Math.round(dc.x),Math.round(dc.y));
    if(!ferry.path.length&&tick-nv.since>AI_NAVY_BOARD_T*2){ if(boatNearShore(ferry))boatDisembark(ferry); release(); }   // (no way home: ashore where it lies, if it can)
  }
}
// The wood an AI keeps back while its soldiers wait to cross (ai.ferryOwed): the Dock's, then the boat's. Held at the
// one test every spend makes (canAfford) — techs, farms, houses and fishing boats each took it first, and a squad stood
// on its shore ten minutes for a Dock. Its own purchase goes through aiClaimSpend.
function aiWoodHeld(team){
  const ai=isAITeam(team)?AI_STATES[team]:null; if(!ai||!ai.ferryOwed)return 0;
  return aiDock(team)?UNITS[ai.ferryOwed===2?'barge':'ferry'].cost.w:BLDGS.DOCK.cost.w;
}
function aiClaimSpend(fn){ aiClaimSpending=true; try{ return fn(); } finally{ aiClaimSpending=false; } }
// ---- THE CROSSING: its army over the sea ----
// A soldier belongs on the land of his squad's objective — or, in no squad, on his town's. One standing on another
// island (landmassAt) can't walk there: a free ferry takes him, with as many of his fellows as it seats (the player's
// own garrison order — a ferry out of reach puts in for them), sails once every ferry bound the same way is loaded (one
// landing, not a trickle) and puts them ashore at the place (the ferry's unload order). Both ways: the attack out, the
// beaten home. Ferries — Barges, from Castle — are built at the Dock for those left waiting, AI_LIFT_FERRIES at most.
// On one land, nothing.
const UNITS_FERRY={utype:'ferry'};   // (a stand-in: what a Ferry takes — boardsBoat)
const AI_LIFT_GATHER=14;   // tiles (×aiScale) round its first: who boards the same boat
const AI_LIFT_FERRIES=4, LIFT_BOARD=1, LIFT_SAIL=2, AI_LIFT_BOARD_T=T30(2400), AI_LIFT_SAIL_T=T30(9000);
function aiCrossing(ai,mils,aiTC){
  const tc=centerTile(aiTC), homeLand=landmassAt(tc.x,tc.y), sq=ai.squad, inField=new Set(sq?sq.ids:[]), objLand=sq?landmassAt(sq.x,sq.y):0;
  const cmd=(f,c)=>withCommandContext(ai.team,[f.id],()=>execUnitCommand(c));
  const lifted=new Set();
  ai.lifts=ai.lifts.filter(l=>{
    const f=entitiesById.get(l.ferry);
    const alive=l.ids.map(id=>entitiesById.get(id)).filter(u=>u&&u.hp>0);
    const off=()=>{ for(const u of alive) if(!u.garrisonedIn&&u.task==='garrison'&&u.garrisonTarget===l.ferry){ u.task=null; u.garrisonTarget=null; clearUnitPath(u); } return false; };
    if(!(f&&f.hp>0&&f.team===ai.team&&!f.possessed))return off();
    const aboard=alive.filter(u=>u.garrisonedIn===f.id);
    if(l.state===LIFT_BOARD){
      l.ids=alive.map(u=>u.id);
      if(f.path.length)l.since=tick;   // (still putting in for them — round its island, a minute's sail: their time to board runs from when it lies there)
      const late=tick-l.since>AI_LIFT_BOARD_T;
      if(carrierAwaits(f)&&!late){ for(const id of l.ids)lifted.add(id); return true; }
      if(!aboard.length)return off();
      // (loaded: it waits for the others bound the same way — unless they are taking too long)
      if(!late&&ai.lifts.some(o=>o!==l&&o.state===LIFT_BOARD&&o.x===l.x&&o.y===l.y&&carrierAwaits(entitiesById.get(o.ferry)||o))){ for(const id of l.ids)lifted.add(id); return true; }
      off(); l.ids=aboard.map(u=>u.id);
      const beach=aiLandingBeach(ai,f,aboard[0],l.x,l.y);
      if(!beach){ boatDisembark(f); return false; }   // (no shore there it can land them on: ashore again where it lies)
      l.x=beach.x; l.y=beach.y; l.state=LIFT_SAIL; l.since=tick; cmd(f,{tileX:l.x,tileY:l.y});
    } else {
      if(!f.garrison||!f.garrison.length)return false;   // (ashore: the lift is made)
      if(tick-l.since>AI_LIFT_SAIL_T){ if(boatNearShore(f))boatDisembark(f); return false; }
      if(!f.path.length&&!f.order)cmd(f,{tileX:l.x,tileY:l.y});   // (its landing lost — a shore gone solid: again)
    }
    for(const id of l.ids)lifted.add(id);
    return true; });
  const nv=ai.navy, afloat=new Set(nv?nv.ids:[]);
  // who stands on the wrong island, by where he is and where he belongs
  const groups=new Map();
  for(const m of mils){ if(m.garrisonedIn||m.task==='garrison'||m.possessed||lifted.has(m.id)||afloat.has(m.id)||isNavalUnit(m))continue;
    const here=landmassNear(m.x,m.y); if(!here)continue;
    if(m.utype==='scout'){ const p=aiScoutShore(ai,m,here); if(p)groups.set(200000+here,{out:2,x:p.x,y:p.y,units:[m]}); continue; }
    const out=inField.has(m.id)&&objLand>0, to=out?objLand:homeLand; if(here===to)continue;
    // (left on the squad's shore — hurt and fallen out, landed late: the squad's again, not a ferry's to take home alone)
    if(!out&&sq&&here===objLand){ if(!isRetreatingUnit(m)){ sq.ids.push(m.id); sq.ids.sort((a,b)=>a-b); sq.power+=unitPower(m); inField.add(m.id); } continue; }
    const key=(out?0:1)*100000+here; let g=groups.get(key); if(!g)groups.set(key,g={out:out?1:0,x:out?sq.x:tc.x,y:out?sq.y:tc.y,units:[]}); g.units.push(m); }
  const ferries=entities.filter(e=>e.team===ai.team&&isTransportBoat(e)&&e.hp>0&&!e.possessed&&!(nv&&nv.ferry===e.id));
  // (once it has had men waiting and owns no boat for them, the first one stays owed though the squad has broken up
  // meanwhile: a weak town's squads never stood long enough for the Dock's wood to gather)
  { const dk=aiDock(ai.team), first=ai.ferryOwed&&!ferries.length&&!(dk&&dk.queue.some(q=>isTransportBoat({utype:q.utype||q})));
    const owed=first?(dk&&isUnlocked(ai.team,'barge')?2:1):0;
    if(!groups.size){ ai.ferryOwed=owed; if(owed&&dk&&dk.complete)aiClaimSpend(()=>{ const k=owed===2?'barge':'ferry'; if(!dk.research&&canAfford(ai.team,UNITS[k].cost)&&canQueueUnit(dk,k))queueUnit(dk,k); }); return; }
    ai.ferryOwed=0; }
  const busy=new Set(ai.lifts.map(l=>l.ferry));
  const free=ferries.filter(f=>!busy.has(f.id)&&isCrewlessBoat(f)&&!carrierAwaits(f));
  // (what only a Barge takes — horse, ram, trebuchet — waits for one: boardsBoat)
  const left=[];
  for(const key of [...groups.keys()].sort((a,b)=>a-b)){ const g=groups.get(key); g.units.sort((a,b)=>a.id-b.id);
    for(;;){
      if(!g.units.length)break;
      // (the first of them: whoever stands nearest the middle of those waiting — and only those by him go with him; one
      // left on another shore had the boat sail round the island for him, the rest aboard)
      let mx=0,my=0; for(const u of g.units){mx+=u.x;my+=u.y;} mx/=g.units.length; my/=g.units.length;
      let lead=g.units[0]; for(const u of g.units){ const d=(u.x-mx)*(u.x-mx)+(u.y-my)*(u.y-my)-((lead.x-mx)*(lead.x-mx)+(lead.y-my)*(lead.y-my)); if(d<0)lead=u; }
      const by=g.units.filter(u=>dist(u,lead)<=AI_LIFT_GATHER*aiScale()); let fi=-1;
      for(let i=0;i<free.length;i++){ if(!by.some(u=>boardsBoat(free[i],u)))continue;
        const d=fi<0?-1:dist(free[i],lead)-dist(free[fi],lead); if(d<0||(d===0&&free[i].id<free[fi].id))fi=i; }
      if(fi<0)break;
      const f=free.splice(fi,1)[0];
      // (siege first — the town can't be taken without it — then those nearest the first of them; by its places)
      const pick=[]; let room=garrisonCap(f);
      for(const u of by.filter(u=>boardsBoat(f,u)).sort((a,b)=>(isSiegeUnit(b.utype)-isSiegeUnit(a.utype))||dist(a,lead)-dist(b,lead)||a.id-b.id)){ const n=garrisonSeats(f,u); if(n<=room){ pick.push(u); room-=n; } }
      g.units=g.units.filter(u=>!pick.includes(u));
      ai.lifts.push({ferry:f.id,ids:pick.map(u=>u.id).sort((a,b)=>a-b),state:LIFT_BOARD,x:g.x,y:g.y,since:tick});
      // (where they board: its own choice — the player's rule, the shore nearest the first to call, was as often its island's far end)
      if(!boatDockFor(f,ai.team)){ const s=aiEmbarkShore(f,lead,g.x,g.y); if(s){ f.task=null; issueOrder(f,{kind:'pickup',x:s.x,y:s.y}); pathUnitToGoal(f,s.x,s.y); } }
      execGarrison({bldgId:f.id,unitIds:pick.map(u=>u.id)},ai.team); aiProbe(g.out===2?'liftScout':g.out?'liftOut':'liftHome');
    }
    left.push(...g.units); }
  if(!left.length)return;
  // the boat to build for them: a Barge once it has the age (twice a Ferry's places, and the only one for the heavy);
  // till then a Ferry for those on foot — a scout's horse waits for Castle
  const heavy=left.filter(u=>!boardsBoat(UNITS_FERRY,u)), kind=isUnlocked(ai.team,'barge')?'barge':left.length>heavy.length?'ferry':null;
  if(!kind)return;
  const dock=aiDock(ai.team); if(!dock){ ai.ferryOwed=1; return; }   // (a Dock first: planAIDock)
  if(!dock.complete)return;
  const have=heavy.length?ferries.filter(f=>f.utype==='barge').length:ferries.length, seats=left.reduce((n,u)=>n+garrisonSeats({utype:kind},u),0);
  if(have>=Math.min(AI_LIFT_FERRIES,Math.ceil(seats/UNITS[kind].garrisonCap)+ai.lifts.length)||dock.queue.some(q=>isTransportBoat({utype:q.utype||q})))return;
  ai.ferryOwed=kind==='barge'?2:1;   // (aiEcoFund: its wood is kept back — the open wood race never left a ferry's)
  aiClaimSpend(()=>{ if(!dock.research&&canAfford(ai.team,UNITS[kind].cost)&&canQueueUnit(dock,kind)) queueUnit(dock,kind); });
}
// Where its soldiers board for a crossing to (x,y): the shore of their island on the side they are bound for — the ground
// nearest the place that the first of them can walk to and the boat can sail up to (BOAT_LAND_R), their walk there
// counted at half. Raster order, first best: deterministic. null: no such shore (the boat's own pickup rule then).
function aiEmbarkShore(f,u,x,y){
  const RW=regionsFor(u), RB=regionsFor(f), lw=regionAt(RW,u.x,u.y), lb=regionAt(RB,f.x,f.y); if(!lw||!lb)return null;
  let best=null, bd=Infinity;
  for(let ty=1;ty<MAP-1;ty++)for(let tx=1;tx<MAP-1;tx++){ if(RW.lab[tx+ty*MAP]!==lw)continue;
    const d=Math.sqrt((tx-x)*(tx-x)+(ty-y)*(ty-y))+0.5*Math.sqrt((tx-u.x)*(tx-u.x)+(ty-u.y)*(ty-u.y)); if(d>=bd)continue;
    let sea=false; for(let dy=-BOAT_LAND_R;dy<=BOAT_LAND_R&&!sea;dy++)for(let dx=-BOAT_LAND_R;dx<=BOAT_LAND_R;dx++){ const sx=tx+dx, sy=ty+dy; if(sx>=0&&sy>=0&&sx<MAP&&sy<MAP&&RB.lab[sx+sy*MAP]===lb){ sea=true; break; } }
    if(sea){ bd=d; best={x:tx,y:ty}; } }
  return best;
}
// Where a ferry lands those aboard for (x,y): the open ground nearest it on its island that the ferry can sail up to
// (BOAT_LAND_R) and they can walk on from — to the place itself if any such shore leads there (a walled town: none
// does, any shore of its island then) — and that isn't ground a landing was shot up on (dangerAt). Sailing "at" an
// inland point puts in at the sea tile nearest it: as often a wooded shore nobody can step onto. Ring by ring out from
// the place, raster within a ring: deterministic.
const AI_BEACH_R=45;
// (a glade sealed in the shore's forest is no beach: within reach of the place by the count of tiles, and no way out of it)
const AI_BEACH_MIN=40;
function aiLandingBeach(ai,f,u,x,y){
  const land=landmassAt(x,y), fx=Math.round(f.x), fy=Math.round(f.y); if(!land)return null;
  const R=regionsFor(u);
  let any=null;
  for(let r=0;r<=Math.round(AI_BEACH_R*aiScale());r++){
    for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){ if(Math.max(Math.abs(dx),Math.abs(dy))!==r)continue;
      const tx=x+dx, ty=y+dy; if(tx<1||ty<1||tx>=MAP-1||ty>=MAP-1||landmassAt(tx,ty)!==land||!tilePassable(tx,ty,u.id,u))continue;
      if(R.size[R.lab[tx+ty*MAP]]<AI_BEACH_MIN||dangerAt(ai.team,tx,ty)||!regionReaches(fx,fy,tx,ty,f.id,BOAT_LAND_R))continue;
      if(regionReaches(tx,ty,x,y,u.id,3))return {x:tx,y:ty};
      if(!any)any={x:tx,y:ty}; } }
  return any;
}
// Its scout with its own island seen: where it explores next — the nearest unseen land over the sea (a ferry's to take
// it: aiCrossing). null: ground still to see where it stands, or nothing unseen anywhere (All-Visible: no grid kept).
const AI_SCOUT_SEEN_LEFT=3;   // unseen points left on its island that no longer count (the heart of a wood)
function aiScoutShore(ai,m,here){
  const eg=teamExploredGrid&&teamExploredGrid[ai.team]; if(!eg||window.fogDisabled||!(m.order&&m.order.kind==='scout'))return null;
  let left=0, best=null, bd=Infinity;
  for(let y=4;y<MAP-4;y+=3)for(let x=4;x<MAP-4;x+=3){ if(eg[y*MAP+x]!==0)continue;
    const L=landmassAt(x,y); if(!L)continue;
    if(L===here){ if(++left>AI_SCOUT_SEEN_LEFT)return null; continue; }
    const d=(x-m.x)*(x-m.x)+(y-m.y)*(y-m.y); if(d<bd){bd=d;best={x,y};} }
  return best;
}
function controlAIMilitary(ai,mils,aiTC,profile){
  for(const m of mils){ const t=m.target&&entitiesById.get(m.target); if(aiHopelessChase(m,t)) dropTarget(m); }
  aiHpRetreat(ai,mils,aiTC);
  let inField=new Set(ai.squad?ai.squad.ids:[]), afloat=new Set(ai.navy?ai.navy.ids:[]);   // (the boat detachment's: aiNavy's alone, till it lets them go)
  let home=mils.filter(m=>m.utype!=='scout'&&!inField.has(m.id)&&!afloat.has(m.id));
  let base=aiDefendBase(ai,home,aiTC,profile);
  aiNavy(ai,home,aiTC,profile,base);
  if(ai.navy&&ai.navy.ids.length){ afloat=new Set(ai.navy.ids); home=home.filter(m=>!afloat.has(m.id)); }
  aiCrossing(ai,mils,aiTC);
  if(ai.lifts.length){ const up=new Set(); for(const l of ai.lifts)for(const id of l.ids)up.add(id); home=home.filter(m=>!up.has(m.id)); }   // (in a ferry's hands till ashore)
  const lead=aiLead(ai);
  if(ai.squad) aiFieldSquad(ai,aiTC,profile,base.outmatched||!!lead&&lead.order==='hold');
  if(ai.squad) aiReinforceSquad(ai,home,profile,base.threatened);
  else if(!base.threatened) aiLaunchSquad(ai,home,mils,aiTC,profile);
  rallyIdleMilitary(ai,home.filter(m=>!(ai.squad&&ai.squad.ids.includes(m.id))),aiTC);
  aiRamRiderControl(ai,mils);
}

// HOME: every free home soldier takes the nearest seen enemy in the town (rams: none — they hold the picket), else a
// creeping enemy building. Returns whether the base is threatened (no launch then) and outmatched (call the field home).
function aiDefendBase(ai,home,aiTC,profile){
  let tcC=footprintCenter(aiTC), alarmR=AI_BASE_ALARM_RADIUS*aiScale(), {x:tcx,y:tcy}=centerTile(aiTC);
  // (an ally's town too, 2v2: a raid on it is answered, as AoE2 allies do; its walls are its own — reach is from ours)
  const towns=[tcC];
  for(const b of entities) if(b.type==='building'&&b.btype==='TC'&&b.complete&&b.hp>0&&b.team!==ai.team&&sameSide(b.team,ai.team)) towns.push(footprintCenter(b));
  // (a boat off its shore is no fight for those on foot — it froze every launch; the shore's defence below answers it)
  let foes=aiVisibleEnemies(ai,e=>e.type==='unit'&&!isNavalUnit(e)&&e.utype!=='sheep'&&e.utype!=='sheep_carcass'&&!(e.utype==='villager'&&profile.attacksVillagers===false)&&towns.some(c=>dist(e,c)<=alarmR)
    &&pathReaches(tcx,tcy,Math.round(e.x),Math.round(e.y),aiTC.id));   // (sealed outside intact walls: no threat)
  let free=home.filter(m=>!isSiegeUnit(m.utype)&&!isRetreatingUnit(m)&&m.task!=='garrison');
  if(foes.length){
    for(const m of free){
      if(m.target)continue;
      let best=null,bd=Infinity;
      for(const f of foes){ if(outOfReach(m,f)||aiHopelessChase(m,f)||foundUnreachable(m,f.id))continue;   // (a dragon overhead is the archers' and the towers')
        const d=dist(m,f); if(d<bd||(d===bd&&f.id<best.id)){bd=d;best=f;} }
      if(best&&aiHand(ai,'at'+best.id,HAND.FIGHT))assignAttack(m,best);
    }
  } else {
    let fb=findEnemyForwardBuilding(ai,aiTC,profile);
    if(fb) for(const m of free){ if(m.target)continue; const t=resolveReachableAttackTarget(m,fb); if(t&&aiHand(ai,'at'+t.id,HAND.FIGHT))assignAttack(m,t); }
  }
  // Boats shooting at its shore (enemy archers afloat, seen, by its town or its Dock): its archers at home answer from
  // the land where one can come in range of it. Nobody on foot can reach it — the rest stay out of it.
  { const raiders=aiSeaRaiders(ai,aiTC);
    if(raiders.length) for(const m of free){ if(m.target||!(m.range>0))continue;
      let best=null,bd=Infinity;
      for(const b of raiders){ const d=dist(m,b); if((d<bd||(d===bd&&b.id<best.id))&&regionReachesWithin(m,b.x,b.y,m.range-1)){bd=d;best=b;} }
      if(best&&aiHand(ai,'at'+best.id,HAND.FIGHT))assignAttack(m,best); } }
  let sg=lastTeamHit&&lastTeamHit[ai.team], baseR=(ai.wallRadiusUsed||Math.round(profile.wallRadius*aiScale()))+3;
  let sieged=!!sg&&tick-sg.tick<AI_GARRISON_HOLD_TICKS&&Math.max(Math.abs(sg.x-tcx),Math.abs(sg.y-tcy))<=baseR
    &&(!sg.core||threatAt(ai.team,sg.x,sg.y,10*aiScale())>=2*unitPower('militia'));
  let enemyPower=foes.reduce((s,e)=>dist(e,tcC)<=alarmR?s+unitPower(e):s,0);   // (outmatched AT HOME calls the field squad back; an ally's raid doesn't)
  let homePower=free.filter(m=>dist(m,tcC)<=alarmR).reduce((s,m)=>s+unitPower(m),0)+threatAt(ai.team,tcC.x,tcC.y,alarmR,'ally');
  // (holding the attack back is for a fight at OUR town that a defender can actually take on: a scout nobody can
  // catch, or a raid on the ally's town, froze every launch)
  let homeFight=foes.some(f=>dist(f,tcC)<=alarmR&&free.some(m=>!aiHopelessChase(m,f)));
  return { threatened: homeFight||sieged, outmatched: enemyPower>homePower*1.3 && enemyPower>=2*unitPower('militia') };
}

// Form the field squad from the home army: a Feudal raid on the enemy's villagers, or (past attackTick, a full group,
// the cooldown and the intel bar cleared) the attack — commitPercent of the army, the rest stays home.
function aiLaunchSquad(ai,home,mils,aiTC,profile){
  const lead=aiLead(ai), charge=!!lead&&lead.order==='attack'&&!lead.sent;   // (a leader's word: go now, past the bars below)
  if(lead&&lead.order==='hold')return;
  if(ai.tick<profile.attackTick&&!charge)return;
  let free=home.filter(m=>!m.target&&!isRetreatingUnit(m)&&m.task!=='garrison');
  let raid=null, send;
  if(!charge&&teamAge[ai.team]===1&&profile.attacksVillagers!==false&&tick-(ai.lastRaidTick??-1e9)>=AI_FEUDAL_RAID_EVERY){   // (a raid hunts villagers)
    raid=aiRaidPoint(ai,aiTC);
    send=free.filter(m=>!isSiegeUnit(m.utype)).slice(0,AI_FEUDAL_RAID_SIZE);
    // (a raid is weighed as an attack is: five at a time, they walked into the army that had cut down the last five)
    if(!raid||send.length<AI_FEUDAL_RAID_MIN||aiIntelHolds(ai,mils,aiTC,aiWaveBar(ai,profile).requiredFactor))raid=null;
  }
  let obj=raid;
  if(!raid){
    let {requiredFactor,cooldown}=aiWaveBar(ai,profile), minGroup=charge?AI_LEAD_MIN:aiMinGroup(ai,profile);
    if(mils.length<minGroup||free.length<minGroup){aiProbe('holdGroup:t'+ai.team);return;}
    if(!charge&&ai.tick-(ai.lastWaveTick??-1e9)<cooldown){aiProbe('holdCooldown:t'+ai.team);return;}
    if(!charge&&aiIntelHolds(ai,mils,aiTC,requiredFactor)){aiProbe('holdIntel:t'+ai.team);return;}
    obj=aiMarchPoint(ai,aiTC); if(!obj)return;
    let commit=profile.commitPercent!=null?profile.commitPercent:75;
    // rams first (siege is no home defence: left out by the cut, the last-trained rams stayed home and a stone-walled town
    // stood untouched), then foot, to commitPercent of the army within the maximum group (waveCap, AoE2-scaled)
    const n=Math.min(profile.waveCap||60, Math.max(minGroup, Math.round(mils.length*commit/100)));
    send=free.filter(m=>isSiegeUnit(m.utype)).concat(free.filter(m=>!isSiegeUnit(m.utype))).slice(0,n);
  }
  // Over the sea, and no boat of its own to carry them: nobody marches to stand on the shore — the boat is owed first
  // (ai.ferryOwed: the Dock, then the boat — aiCrossing), and the attack waits for it.
  { const land=landmassAt(obj.x,obj.y), tc=centerTile(aiTC);
    if(land>0&&land!==landmassAt(tc.x,tc.y)&&!window.__aiMarchBoatless&&!entities.some(e=>e.team===ai.team&&isTransportBoat(e)&&e.hp>0)){
      if(!ai.ferryOwed)ai.ferryOwed=1; aiProbe('holdNoBoat:t'+ai.team); return; }
    // …nor does the army sail to look for him: the enemy's town not yet found, the march point is only the edge of
    // what it has explored — over the sea, an empty island it was ferried to and stood on. Its scout goes (aiCrossing's
    // scout lift); with no scout left, the army explores as on the land.
    if(!raid&&land>0&&land!==landmassAt(tc.x,tc.y)&&!(ai.intel&&ai.intel.tcSeen)&&!window.__aiSailBlind&&entities.some(e=>e.team===ai.team&&e.utype==='scout'&&e.hp>0)){
      aiProbe('holdUnscouted:t'+ai.team); return; } }
  if(charge)lead.sent=1;
  ai.waveCount=(ai.waveCount||0)+1; ai.lastWaveTick=ai.tick; ai.lastWaveGlobalTick=tick; ai.lastWaveSize=send.length;
  if(raid)ai.lastRaidTick=tick;
  ai.squad={state:SQ_MARCH, x:obj.x, y:obj.y, raid:raid?1:0, power:0, since:ai.tick, best:null, ids:[]};
  aiSquadJoin(ai,send,obj);
  aiProbe((raid?'feudalRaid:t':'waveGo:t')+ai.team);
}
// Members join the squad and march on (x,y) at the slowest walker's pace (a ram at its loaded pace); the infantry
// boards the rams marching with it.
function aiSquadJoin(ai,units,pt){
  let sq=ai.squad;
  aiHand(ai,'join',HAND.FIGHT);
  units.forEach(m=>{ issueMoveOrder(m,pt.x,pt.y); sq.power+=unitPower(m); });
  let riders=aiBoardRams(units);
  let marchers=units.filter(m=>m.task!=='garrison');
  // (a ram at the pace its riders will give it)
  let eff=m=>m.utype==='ram'?(m.speed||1)*(1+0.08*(riders.get(m.id)||0)):(m.speed||1);
  marchTogether(marchers,pt.x,pt.y,eff);
  sq.ids=sq.ids.concat(units.map(m=>m.id)).sort((a,b)=>a-b);
}

// FIELD: march (fight what's in the way) → attack (everything it can reach and hurt; with nothing, escort the rams to
// the breach) → home together when it has lost too much, the base needs it, or it found nothing to fight.
function aiFieldSquad(ai,aiTC,profile,outmatched){
  let sq=ai.squad, ids=new Set(sq.ids);
  let members=entities.filter(e=>e.type==='unit'&&e.team===ai.team&&e.hp>0&&ids.has(e.id)&&!e.possessed&&!isRetreatingUnit(e));
  sq.ids=members.map(m=>m.id);
  if(!members.length){ai.squad=null;return;}
  let power=members.reduce((s,m)=>s+unitPower(m),0);
  if(power<sq.power*AI_WAVE_RETREAT_FRACTION||outmatched||ai.tick-sq.since>=(sq.raid?AI_SQ_STALL/4:AI_SQ_STALL)){   // (a raid with nobody to catch goes home sooner)
    aiProbe((outmatched?'squadRecall:t':'squadHome:t')+ai.team);
    aiHand(ai,'home',HAND.LIFE); members.forEach(m=>{ if(!m.garrisonedIn)aiRetreatUnit(m,aiTC); });
    ai.squad=null; return;
  }
  // the objective follows the remembered enemy TC (a frontier point is drawn at random: re-picking it each tick zig-zagged the march)
  if(!sq.raid&&(aiLeadPoint(ai,'attack')||ai.intel&&ai.intel.tcSeen)){ let o=aiMarchPoint(ai,aiTC); if(o.x!==sq.x||o.y!==sq.y){ sq.x=o.x; sq.y=o.y; sq.best=null; sq.state=SQ_MARCH; sq.since=ai.tick; } }   // (a new objective is marched on afresh)
  let obj={x:sq.x,y:sq.y};
  let free=members.filter(m=>!m.garrisonedIn&&m.task!=='garrison');
  // (over the sea from it: the ferries' — aiCrossing; the squad is those ashore there, and its clock waits for a lift under way)
  { const land=landmassAt(obj.x,obj.y); if(land>0){ free=free.filter(m=>landmassAt(m.x,m.y)===land); const dk=aiDock(ai.team);
      if(sq.state===SQ_MARCH&&(ai.lifts.some(l=>l.ids.some(id=>ids.has(id)))||dk&&(ai.ferryOwed||dk.queue.some(q=>isTransportBoat({utype:q.utype||q})))))sq.since=ai.tick; } }   // (…or a ferry on the slip — till the first are there: reinforced for ever, a squad stood on an empty island)
  if(!free.length)return;   // (all aboard the rams, or not yet over)
  let cx=0,cy=0; for(const m of free){cx+=m.x;cy+=m.y;} cx/=free.length; cy/=free.length;
  let gap=simHypot(cx-obj.x,cy-obj.y);
  if(sq.state===SQ_MARCH&&gap<=AI_SQ_ARRIVE*aiScale()){ sq.state=SQ_ATTACK; sq.since=ai.tick; aiProbe('squadArrive:t'+ai.team); }
  // marching, the clock runs from the last tile of real progress (a march that can't get there comes home)
  if(sq.state===SQ_MARCH&&(sq.best==null||Math.floor(gap)<sq.best)){ sq.best=Math.floor(gap); sq.since=ai.tick; }
  let spotted=aiVisibleEnemies(ai,e=>e.utype!=='sheep'&&e.utype!=='sheep_carcass');
  let rams=free.filter(m=>isSiegeUnit(m.utype)), busy=false, onward=[];
  // a bear on one of them is the squad's fight: marching on, it took them one by one
  { const bear=entities.find(b=>b.utype==='bear'&&b.hp>0&&ids.has(b.target));
    if(bear) for(const m of free) if(!m.target&&!isSiegeUnit(m.utype)&&dist(m,bear)<=AI_SQ_ENGAGE*aiScale()&&aiHand(ai,'at'+bear.id,HAND.FIGHT)) assignAttack(m,bear); }
  for(const m of free){
    if(m.target){ busy=true; continue; }
    if(m.utype==='ram'&&carrierAwaits(m)){ busy=true; continue; }   // (its riders on their way: it stands for them)
    // (marching — the squad, or one still on the way to it: only what's in reach is a candidate. Reinforcements given the
    // squad's targets as they left home each walked across the map alone, a trebuchet first)
    const marching=sq.state===SQ_MARCH||dist(m,obj)>(AI_SQ_ARRIVE+AI_SQ_SLOT)*aiScale();
    // (at the objective: what stands about it — not a villager its scout sees across the map)
    let near=spotted.filter(e=>distToTarget(m,e)<=AI_SQ_ENGAGE*aiScale()||!marching&&dist(e,obj)<=AI_SQ_FIELD*aiScale());
    let t=near.length?chooseAIAttackTarget(ai,m,near):null;
    if(t&&sq.raid&&!aiRaidTarget(m,t))t=null;
    if(t&&marching&&distToTarget(m,t)>AI_SQ_ENGAGE*aiScale())t=null;   // (a breach it resolved to may lie farther)
    if(t){ if(aiHand(ai,'at'+t.id,HAND.FIGHT))assignAttack(m,t); busy=true; continue; }
    if(!marching&&!isSiegeUnit(m.utype)&&rams.length){   // nothing it can hurt here (masonry): with the siege, first through the gap
      if(m.order&&m.order.kind==='escort'&&entitiesById.get(m.order.id))continue;
      let ram=null,rd=Infinity; for(const r of rams){const d=dist(m,r);if(d<rd||(d===rd&&r.id<ram.id)){rd=d;ram=r;}}
      if(!aiHand(ai,'escort'+ram.id,HAND.FIGHT))continue;
      const ox=m.id%3-1, oy=Math.floor(m.id/3)%3-1;
      issueOrder(m,{kind:'escort',id:ram.id,x:ox,y:oy}); pathUnitTo(m,Math.round(ram.x+ox),Math.round(ram.y+oy)); continue;
    }
    if(m.order&&m.order.kind==='move'&&Math.abs(m.order.x-obj.x)<=AI_SQ_SLOT&&Math.abs(m.order.y-obj.y)<=AI_SQ_SLOT)continue;   // already on its way
    if(m.order&&m.order.kind==='follow'&&entitiesById.get(m.order.id))continue;
    if(dist(m,obj)>4)onward.push(m);
  }
  if(onward.length&&aiHand(ai,'march',HAND.FIGHT))marchTogether(onward,obj.x,obj.y,m=>m.speed||1);
  if(busy)sq.since=ai.tick;
  // No siege along and nothing left to hit but a keep (the bell rang): a few swords under its arrows only die — eight
  // dealt a Town Center 38 damage and lost six. Home, to come back with rams — unless those here can bring it down
  // inside AI_KEEP_STORM_MAX (a big army storms it, as it finishes a beaten town).
  if(sq.state===SQ_ATTACK&&!rams.length){
    let keep=null, other=false, rate=0;
    for(const m of free){ const t=m.target&&entitiesById.get(m.target); if(!t)continue; if(t.type==='building'&&aiKeepBtype(t.btype))keep=t; else other=true; }
    if(keep&&!other){ for(const m of free)rate+=1/wallBreachTicks(m,keep);
      if(rate*AI_KEEP_STORM_MAX<1){ aiProbe('squadNoSiege:t'+ai.team); free.forEach(m=>aiRetreatUnit(m,aiTC)); ai.squad=null; } }
  }
}
const AI_LANDING_SHUN=T30(18000), AI_LANDING_SHUN_R=8;   // a shore its landing was shot up off: deadly ground (stampDangerZone) for ten game-minutes — no landing there
const AI_KEEP_STORM_MAX=T30(3600);   // two game-minutes of hacking at a keep, at most
function aiKeepBtype(bt){ return bt==='TC'||bt==='CASTLE'; }

// While the field squad is out, home soldiers beyond the reserve march to join it (not a raid's: it stays small).
function aiReinforceSquad(ai,home,profile,threatened){
  let sq=ai.squad;
  if(!sq||sq.raid||threatened)return;
  // AoE2: sn-percent-attack-soldiers of the army attacks, in groups of up to sn-maximum-attack-group-size (waveCap) — the
  // field grows to commitPercent of the army a group at a time (capped at waveCap in all, a big army idled at home)
  let inField=sq.ids.filter(id=>{ const m=entitiesById.get(id); return m&&m.hp>0; }).length;   // (its living members)
  let commit=profile.commitPercent!=null?profile.commitPercent:75, total=home.length+inField;
  let room=Math.min(profile.waveCap||60, Math.round(total*commit/100)-inField);
  if(room<=0)return;
  let free=home.filter(m=>!m.target&&!isRetreatingUnit(m)&&m.task!=='garrison');
  let rams=free.filter(m=>isSiegeUnit(m.utype)), foot=free.filter(m=>!isSiegeUnit(m.utype));
  let extra=foot.length-(profile.armyReserve||0);
  if(extra<AI_FEUDAL_RAID_MIN)return;   // (new siege waits for company: each trebuchet walked alone across the map, to be cut down)
  // (siege first, it is no defence — with a party of foot beside it)
  let go=rams.slice(0,Math.max(0,room-AI_FEUDAL_RAID_MIN)).concat(foot.slice(foot.length-extra)).slice(0,room);
  aiSquadJoin(ai,go,{x:sq.x,y:sq.y});
  aiProbe('squadReinforce:t'+ai.team);
}

function aiHpRetreat(ai,mils,aiTC){
  let tcHome=footprintCenter(aiTC);
  // Per-unit health retreat. Runs first so fresh retreaters are excluded from
  // every dispatch below on this same decision tick. Directed sieges persist
  // (a ram/committed sieger holds under fire — the escort handles defenders);
  // scouts are recon and already avoid combat via controlAIScouts.
  mils.forEach(m=>{
    if(m.utype==='scout'||holdsSiegeOrder(m))return;
    if(isRetreatingUnit(m)){
      // ARRIVAL ends the retreat: once home the unit must fight again —
      // leaving the stamp running kept survivors pacifist at their own TC
      // while pursuers cut them down. The at-home exemption below stops an
      // instant re-stamp.
      if(dist(m,tcHome)<=6*aiScale())m.retreatUntil=0;
      return;
    }
    // Already home: nowhere to run — stand and fight (retreating here would
    // just stand the unit down under fire while raiders cut the town apart).
    if(dist(m,tcHome)<=6*aiScale())return;
    // lastEnemyHitTick, NOT lastHitTick: only damage from an enemy PLAYER
    // counts — retreating from wildlife is suicide (a bear outruns militia)
    // and abandons the hunt the mob-fight must press.
    if(m.hp<m.maxHp*AI_RETREAT_HP&&m.lastEnemyHitTick!=null&&tick-m.lastEnemyHitTick<AI_RETREAT_HIT_WINDOW&&aiHand(ai,'back'+m.id,HAND.LIFE)){
      aiRetreatUnit(m,aiTC);
    }
  });
}
function aiRamRiderControl(ai,mils){
  // Ram riders disembark (AoE2 garrison-rams) when the siege ARRIVES or the
  // ram takes MELEE hits; a ram whose objective died also unloads.
  // lastMeleeHitTick, NOT lastHitTick: tower chip damage would refresh the
  // stamp forever and eject riders into the exact arrow fire the garrison
  // protects them from. Ejected riders are targetless soldiers far from home:
  // their squad's controller points them at the next objective the same decision tick.
  mils.forEach(m=>{
    if(m.utype!=='ram'||!m.garrison||!m.garrison.length)return;
    let t=m.target?entitiesById.get(m.target):null;
    let arrived=t&&distToTarget(m,t)<=2;   // (at the target: 6 tiles out was inside the TC's arrows — the ride is the cover)
    let underMelee=m.lastMeleeHitTick!=null&&tick-m.lastMeleeHitTick<T30(60);
    let marching=!t&&m.path.length>0;   // (a squad's ram walks its march target-less: the ride IS the cover)
    // (run AFTER the squads have given their orders: a ram standing with nothing asked of it — not one taking its
    // riders aboard, carrierAwaits, nor one its squad has just sent on)
    if((!t&&!marching&&!carrierAwaits(m))||arrived||underMelee)ejectGarrison(m);
  });
}

// AoE2 launch model: attacks are ARMY-SIZE driven — a group launches at sn-minimum-attack-group-size
// (profile.attackSize), growing +1 every sn-scaling-frequency past attackTick, capped (AoE2's own scripts cap the scaled
// minimum or it outgrows the max group — the documented freeze trap) — and never above what this AI ever TRAINS (its
// wave plus half the home reserve): the scaled minimum otherwise outgrew a medium army capped at 12.
function aiMinGroup(ai,profile){
  return Math.min(profile.waveCap||60, AI_ATTACK_MIN_GROUP_CAP,
    Math.max(profile.attackSize, aiWaveSize(ai,profile)+Math.floor(profile.armyReserve/2)),
    profile.attackSize+Math.floor(Math.max(0,ai.tick-profile.attackTick)/AI_ATTACK_SCALE_EVERY));
}
// Would intel say this army loses the march? (The launch bar; the WHOLE army's power, see below.)
function aiIntelHolds(ai,mils,aiTC,requiredFactor){
  let intel=ai.intel;
  if(intel&&intel.strength>0){
    // Don't commit to a march intel says we'd lose — but compare against
    // the CHOSEN TARGET's team, not the sum of every enemy army (which in
    // a team game meant no single AI ever cleared the bar), and credit
    // half of any allied army massed near our own base.
    // The WHOLE army's power, not the momentarily-idle: in a hot border
    // war half the army is engaged (has targets), and counting only
    // `available` read a 2:1 advantage as too-weak-to-launch forever
    // (holdIntel 749/1000 deadlock, hard-med seed 23001) — the same
    // undercount the group trigger above already corrects for.
    let availablePower=mils.reduce((s,m)=>m.utype==='scout'?s:s+unitPower(m),0);
    let sbt=intel.strengthByTeam; // dense per-team DECAYED memory (0 = no memory of that team)
    let targetTeam=(intel.tcSeen&&intel.tcTeam!=null)?intel.tcTeam:null;
    if(targetTeam==null){
      // No known TC: compare against the weakest-REMEMBERED enemy. A team
      // never contacted sits at 0 — "no known defenses" — so unknowns
      // don't hold the army home (attacking into the unknown is the AoE2
      // default; the march doubles as armed reconnaissance).
      for(let u=0;u<NUM_TEAMS;u++){
        if(!isEnemyOf(ai.team,{team:u}))continue;
        if(targetTeam==null||sbt[u]<sbt[targetTeam])targetTeam=u;
      }
    }
    let targetStrength=targetTeam!=null?sbt[targetTeam]:intel.strength;
    let tcC=footprintCenter(aiTC);
    let allyPower=threatAt(ai.team,tcC.x,tcC.y,20*aiScale(),'ally');
    return availablePower+allyPower*0.5<targetStrength*requiredFactor;
  }
  return false;
}

// The launch bar: how much stronger than the target the army must be, and the spacing between attacks.
// Coordinated pushes: an allied AI that just launched (lastWaveGlobalTick, global tick — per-AI decision ticks aren't
// comparable) lowers our commit bar and halves the cooldown so waves cluster into joint attacks.
function aiWaveBar(ai,profile){
  let requiredFactor=profile.attackAdvantage;
  let cooldown=profile.waveCooldown;
  if((profile.allyJoinWindow||0)>0&&AI_STATES){
    for(let u=0;u<NUM_TEAMS;u++){
      if(u===ai.team||!sameSide(ai.team,u))continue;
      let st=AI_STATES[u];
      if(st&&st.lastWaveGlobalTick!=null&&tick-st.lastWaveGlobalTick<profile.allyJoinWindow){
        requiredFactor*=profile.allyJoinFactor;
        cooldown=Math.floor(cooldown/2);
        break;
      }
    }
  }
  // Post-age power surge (AoE2-style): right after advancing, the army just
  // gained +1 atk/+1 armor — press the spike with a lower commit bar and a
  // shortened cooldown for profile.ageSurgeWindow ticks.
  if((profile.ageSurgeWindow||0)>0&&ai.lastAgeUpTick!=null&&tick-ai.lastAgeUpTick<profile.ageSurgeWindow){
    requiredFactor*=profile.ageSurgeFactor;
    cooldown=Math.floor(cooldown/2);
  }
  return {requiredFactor,cooldown};
}

// The marching infantry boards the marching rams, nearest first (id tiebreak: lockstep peers identical). Returns
// ram id -> riders boarding, for the march pace.
function aiBoardRams(attackers){
  let plannedRiders=new Map();
  const launchedM=m=>m.target||(m.order&&m.order.kind==='move');
  let waveRams=attackers.filter(m=>m.utype==='ram'&&launchedM(m));
  if(waveRams.length){
    let riders=attackers.filter(m=>canRideRam(m)&&launchedM(m));
    waveRams.forEach(ram=>{
      let room=ramSeatsFree(ram); // shared seat accounting (walkers-in-transit count) with the player's ram-click path
      if(room<=0||!riders.length)return;
      riders.sort((a,b)=>dist(a,ram)-dist(b,ram)||a.id-b.id);
      let take=riders.splice(0,room);
      plannedRiders.set(ram.id,take.length);
      take.forEach(r=>{ r.groupSpeed=undefined; });
      execGarrison({bldgId:ram.id,unitIds:take.map(r=>r.id)},ram.team);   // (the player's own order: the ram stands for them — holdCarrier)
    });
  }
  return plannedRiders;
}

// Idle army posture between attacks: hold a forward point (the gate, stepped
// toward the enemy; else a spot ahead of the TC) instead of loitering on the
// TC where a raid reaches the eco before the army reacts. Defenders hold
// GUARD orders in a formation picket — zone-scoped acquisition, the 6-tile
// leash (unkiteable), guard-return after each skirmish. Joining the field squad replaces the post (a move order).
// Where: { x, y, dir (toward the enemy) }, or null
function aiRallyPoint(ai,aiTC){
  let dir=getEnemyDirection(ai,aiTC);
  const led=aiLeadPoint(ai,'hold'); if(led&&walkable(led.x,led.y))return {x:led.x,y:led.y,dir};
  let rx,ry;
  if(ai.gateBuilt&&ai.gateTile){
    rx=Math.round(ai.gateTile.x+dir.dx*2);
    ry=Math.round(ai.gateTile.y+dir.dy*2);
  } else {
    rx=Math.round(aiTC.x+Math.floor(aiTC.w/2)+dir.dx*4*aiScale());
    ry=Math.round(aiTC.y+Math.floor(aiTC.h/2)+dir.dy*4*aiScale());
  }
  rx=Math.max(1,Math.min(MAP-2,rx));ry=Math.max(1,Math.min(MAP-2,ry));
  for(let back=0;back<3&&!walkable(rx,ry);back++){rx=Math.round(rx-dir.dx);ry=Math.round(ry-dir.dy);}
  return walkable(rx,ry)?{x:rx,y:ry,dir}:null;
}
function rallyIdleMilitary(ai,mils,aiTC){
  const at=aiRallyPoint(ai,aiTC); if(!at)return;
  const {x:rx,y:ry,dir}=at;
  // Deterministic picket: mils comes from the entities scan (ascending id),
  // so the shared formation offsets (formationOffsets, js/commands.js —
  // the army's own arrangement compacted onto the rally point) resolve
  // identically on every lockstep peer.
  let pOff=formationOffsets(mils,false,{dx:dir.dx,dy:dir.dy}); // ranks face the enemy
  mils.forEach(m=>{
    if(m.utype==='scout')return; // controlAIScouts owns scouts
    if(isRetreatingUnit(m))return; // a fleeing unit rests at home until the stamp expires
    if(m.target||m.path.length>0)return;
    if(m.order&&m.order.kind==='move')return; // walking an order (raid, march, recall) — its path is momentarily empty between legs
    if(m.order&&m.order.kind==='guard'&&Math.abs(m.order.x-rx)<=4&&Math.abs(m.order.y-ry)<=4)return;
    if(dist(m,{x:rx,y:ry})<=4&&!m.order)return;
    let [ox,oy]=pOff.get(m.id)||[0,0];
    let px=Math.max(1,Math.min(MAP-2,rx+ox)), py=Math.max(1,Math.min(MAP-2,ry+oy));
    if(!aiHand(ai,'picket',HAND.TIDY))return;
    issueOrder(m,{kind:'guard',x:px,y:py});
    pathUnitTo(m,px,py);
  });
}

// Keep an explorer alive: the free starting scout dies early, and without a
// replacement the AI runs blind for the rest of the game. Once the scout is
// unlocked (Feudal — no Dark-Age cavalry, AoE2-accurate) and a barracks is
// up, keep exactly one scout roaming, retraining a lost one just as a human
// keeps re-scouting. A retrain cooldown stops a scout that keeps dying at
// the enemy's doorstep from churning food on a still-fragile economy.
const AI_SCOUT_RETRAIN_COOLDOWN=T30(2400);
function ensureAIScout(ai,readyBarracks){
  if(!isUnlocked(ai.team,'scout'))return;      // Dark Age: no replacement possible, AoE2-accurate
  if(!readyBarracks.length)return;
  let scouts=entities.filter(e=>e.team===ai.team&&e.type==='unit'&&e.utype==='scout'&&e.hp>0).length;
  let queued=readyBarracks.reduce((s,b)=>s+b.queue.filter(q=>q==='scout').length,0);
  if(scouts+queued>=1)return;                   // one explorer is enough
  if(tick-(ai.lastScoutTrainTick??-1e9)<AI_SCOUT_RETRAIN_COOLDOWN)return; // don't churn food re-feeding scouts to a raider
  if(!canAfford(ai.team,UNITS.scout.cost))return;
  if(queueUnit(readyBarracks[0],'scout').ok) ai.lastScoutTrainTick=tick;   // (a refused queue — pop cap — isn't a retrain)
}

function controlAIScouts(ai,mils,aiTC){
  let scouts=mils.filter(m=>m.utype==='scout');
  // NO scout to walk the lap (killed early, or none yet): surveyIdx only
  // advances inside the loop below, so ai.baseSurveyed would stay false for
  // the REST OF THE MATCH and planAIWalls would block on it — the AI silently
  // never walls at all. Fall back to what the lap actually establishes: are
  // the ring-band waypoints explored? Town/villager vision usually covers
  // them, so a scoutless AI self-heals as its base grows instead of being
  // permanently unwalled. Found via self-play (a wider ring made scout death
  // common enough to see; the block predates it).
  if(!scouts.length){
    if(!ai.baseSurveyed && aiTC && baseSurveyRingExplored(ai,aiTC)) ai.baseSurveyed=true;
    return;
  }
  scouts.forEach(s=>{
    // Once the home survey lap is done, the scout runs on the same
    // {kind:'scout'} order a player's Auto Scout uses — frontier exploration
    // (pickExploreWaypoint) with per-tick combat avoidance, driven by
    // updateAutoScoutTick in js/logic.js. Recon, not a hunter.
    if(s.garrisonedIn||s.task==='garrison')return;   // (aboard a ferry, or walking to one: aiCrossing's)
    if(ai.baseSurveyed){
      if(!(s.order&&s.order.kind==='scout')){
        issueOrder(s,{kind:'scout'});
        dropTarget(s);
      }
      return;
    }
    if(s.target){
      // Drop a BUILDING target (the classic death trading blows with the
      // enemy TC) AND any GAIA wildlife target — back to surveying. A real
      // ENEMY-team unit (a raider at home during the lap) is left alone.
      let tgt=entitiesById.get(s.target);
      if(tgt&&(tgt.type==='building'||tgt.team===GAIA_TEAM)) dropTarget(s);
      else return; // legitimately engaging an enemy unit — leave it
    }
    if(s.path&&s.path.length>0)return; // still travelling to its last waypoint
    // A lap around home first: survey the base perimeter (the resource band /
    // where the wall ring will go) before ranging out, like a human checking
    // what's around the TC.
    let pt = baseSurveyWaypoint(ai,aiTC) || pickExploreWaypoint(ai.team, aiTC);
    if(pt)pathUnitTo(s,pt.x,pt.y);
  });
}

// Perimeter-survey waypoints: 8 compass points at ~the wall-ring radius around
// the TC, walked in sequence at game start so the scout reveals the immediate
// resources and the ground the wall will enclose before wandering off. Returns
// null (and flips ai.baseSurveyed) once the lap is complete. Deterministic:
// sequential index on AI_STATES, no RNG.
// The 8 ring-band waypoints the survey lap would have VISITED, tested for
// exploration instead of walked — the scoutless fallback for baseSurveyed.
// Same dirs/radius/clamping as baseSurveyWaypoint, so it asks exactly the
// question the lap answers. Deterministic (per-team explored grid only).
function baseSurveyRingExplored(ai,aiTC){
  const dirs=[[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]];
  let prof=aiProfileFor(ai.team);
  let R=Math.round(Math.max(6,(prof.wallRadius||6))*aiScale())+2;
  let {x:cx, y:cy} = centerTile(aiTC);
  for(let i=0;i<dirs.length;i++){
    let x=Math.max(1,Math.min(MAP-2,cx+dirs[i][0]*R)), y=Math.max(1,Math.min(MAP-2,cy+dirs[i][1]*R));
    if(tileHiddenForTeam(ai.team, y*MAP+x)) return false;
  }
  return true;
}

function baseSurveyWaypoint(ai,aiTC){
  // No TC to survey around (controlAIScouts is still called in the no-TC
  // knockout branch): without this guard the aiTC.x deref throws and aborts
  // the sim tick on this peer only — a hard lockstep desync.
  if(!aiTC)return null;
  const dirs=[[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]];
  let i=ai.surveyIdx||0;
  if(i>=dirs.length){ ai.baseSurveyed=true; return null; }
  ai.surveyIdx=i+1;
  let prof=aiProfileFor(ai.team);
  let R=Math.round(Math.max(6,(prof.wallRadius||6))*aiScale())+2; // just outside the ring band
  let {x:cx, y:cy} = centerTile(aiTC);
  let [dx,dy]=dirs[i];
  return { x:Math.max(1,Math.min(MAP-2,cx+dx*R)), y:Math.max(1,Math.min(MAP-2,cy+dy*R)) };
}

// Exploration-biased waypoints: of 8 random candidates, prefer the one with
// the most UNexplored tiles around it plus a small far-from-home bonus.
// Deterministic: sim RNG + sim state only. Team-parameterized so the HUMAN
// player's Auto Scout (js/logic.js) reuses the exact same frontier logic.
// `land` (landmassAt): only ground on that island — a rider's own; the sea between is no road (Islands).
// `avoid` (scoutDanger): never a spot inside it.
function pickExploreWaypoint(team, homePt, land, avoid){
  let margin=3;
  // All-Visible match: the explored grid is unmaintained (all zeros), so the
  // frontier scoring degrades to distance-biased random wandering — fine:
  // there's nothing to discover, the scout is kept only for flavor.
  let eg=teamExploredGrid&&teamExploredGrid[team];
  let best=null,bestScore=-1;
  for(let attempt=0;attempt<8;attempt++){
    let x=simRandInt(margin,MAP-1-margin);
    let y=simRandInt(margin,MAP-1-margin);
    if(!map[y]||!map[y][x]||isSeaTile(map[y][x])||(land&&landmassAt(x,y)!==land)||(avoid&&avoid[y*MAP+x]))continue;
    let score=0;
    if(eg){
      for(let dy=-3;dy<=3;dy+=3)for(let dx=-3;dx<=3;dx+=3){
        let nx=x+dx,ny=y+dy;
        if(nx>=0&&nx<MAP&&ny>=0&&ny<MAP&&eg[ny*MAP+nx]===0)score++;
      }
    }
    if(homePt)score+=dist({x,y},homePt)/MAP; // <1: only breaks near-ties toward far ground
    if(score>bestScore){bestScore=score;best={x,y};}
  }
  return best;
}

// ---- ANTI-FORWARD-BUILDING (AoE2 sn-safe-town-size) ----
// An enemy BUILDING inside the AI's town radius is a threat even with no
// enemy unit beside it — findEnemyThreatNear is units-only, so the AI let
// itself be towered/walled in. Arrow-firing structures first, then other
// buildings, then walls/gates; foundations count (killing the tower BEFORE
// it stands is the point). Honest knowledge only (teamHasExplored).
function findEnemyForwardBuilding(ai,aiTC,profile){
  let {x:cx, y:cy} = centerTile(aiTC);
  let wr=ai.wallRadiusUsed||Math.round((profile.wallRadius||0)*aiScale());
  let R=(wr||Math.round(AI_BASE_ALARM_RADIUS*aiScale()))+6;
  let best=null,bestPri=99,bestD=Infinity;
  for(let i=0;i<entities.length;i++){
    let b=entities[i];
    if(b.type!=='building'||b.hp<=0||!isEnemyOf(ai.team,b)||isIndestructible(b))continue;
    let bx=b.x+(b.w||1)/2, by=b.y+(b.h||1)/2;
    if(Math.max(Math.abs(bx-cx),Math.abs(by-cy))>R)continue;
    if(!buildingVisibleToTeam(b,ai.team))continue;   // (seen, as a human would — ground explored once didn't show a tower raised there later)
    let pri=firesArrows(b.btype)?0:(isWallBtype(b.btype)||isGateBtype(b.btype))?2:1;
    let d=dist({x:bx,y:by},{x:cx,y:cy});
    if(pri<bestPri||(pri===bestPri&&(d<bestD||(d===bestD&&best&&b.id<best.id)))){
      bestPri=pri;bestD=d;best=b;
    }
  }
  return best;
}

function findEnemyThreatNear(ai,range){
  // Allied buildings count too: in 2v2 the army answers a raid on its ally's
  // town (villager garrison panic stays own-team). The threat must be SEEN
  // (entityVisibleToTeam — information parity; ally vision folds into the
  // team grid). An unseen sieger landing hits still rings the bell via
  // lastTeamHit — hide from a ghost, don't hunt it.
  let aiBuildings = entities.filter(e=>sameSide(e.team,ai.team)&&e.type==='building'&&e.complete);
  let playerUnits = entities.filter(e=>isEnemyOf(ai.team,e)&&e.type==='unit'&&e.utype!=='sheep'&&!e.garrisonedIn&&!isNavalUnit(e)   // (a ram's riders aren't attackable: the ram is; a boat offshore is nothing a mob on foot can reach)
    &&entityVisibleToTeam(e,ai.team));
  
  let closestThreat = null;
  let minDist = 9999;
  // centres once, not per pair; a pair whose x or y gap alone exceeds the range can't qualify (same picks, same order)
  let cs = aiBuildings.map(footprintCenter);
  for (let i = 0; i < playerUnits.length; i++) {
    let pu = playerUnits[i];
    for (let j = 0; j < cs.length; j++) {
      let c = cs[j];
      if (Math.abs(c.x - pu.x) > range || Math.abs(c.y - pu.y) > range) continue;
      let d = dist(c, pu);
      if (d <= range && d < minDist) {
        minDist = d;
        closestThreat = pu;
      }
    }
  }
  return closestThreat;
}

// ticksToReachBuilding / isTargetReachable / wallBreachTicks /
// nearestReachableWallLike live in js/logic.js (shared attack-pathing
// helpers, used by both the AI and updateUnit's resolveStalledAttack).

// If the chosen target is walled off and unreachable, attack the cheapest
// reachable wall/tower/gate instead — target selection is priority-based and
// doesn't account for reachability, so the unit would otherwise re-pick the
// same unreachable building forever.
// AoE2 detour-vs-breach: even when a path EXISTS, a badly skewed detour is
// compared against smashing the cheapest breach point — militia cut through
// a palisade rather than circle the map, but nobody chews stone when an open
// gate is merely on the far side.
function resolveReachableAttackTarget(militia, candidate){
  if (!candidate) return null;
  if (candidate.type !== 'building') return candidate; // units move — don't probe
  let detour = ticksToReachBuilding(militia, candidate);
  if (detour === 0) return candidate; // already adjacent
  // Straight-line ticks at this unit's speed, for judging how skewed the
  // walk is. Only consider breaching on a big skew (detour > 2x direct +
  // 10 tiles) — nearestReachableWallLike probes up to 6 findPaths, too
  // expensive to run for every ordinarily-reachable target.
  // distToTarget: the candidate is a BUILDING — origin-corner distance would
  // swing this threshold by which side of a 4x4 TC the army stands on.
  let directTicks = distToTarget(militia, candidate) / ((UNITS[militia.utype].speed || 1) / TPS);
  let tileTicks = TPS / (UNITS[militia.utype].speed || 1);
  if (detour >= 0 && detour <= detourBreachThreshold(directTicks, tileTicks)) return candidate;
  let breach = nearestReachableWallLike(militia, candidate.team);
  if (detour < 0) return breach || null; // fully walled off — must breach
  if (breach && wallBreachTicks(militia, breach) + ticksToReachBuilding(militia, breach) < detour) return breach;
  return candidate;
}

function detourBreachThreshold(directTicks, tileTicks){
  return directTicks * 2 + tileTicks * 10;
}

// A target's worth to its owner over the time it takes unit m: the walk there, and the work (strikeTicks — its own
// blows on that armour). One that shoots back counts for the part of that work m would live to do under its arrows
// (a ram, armoured against them: all of it; a swordsman at a Town Center: a hundredth).
// (a tower: what it shoots while it stands — worth a ram's while before the houses round it)
const AI_WORTH={ villager:6, tradecart:6, TC:12, CASTLE:20, TOWER:10, PTOWER:5, BARRACKS:4 }, AI_WORTH_BLD=2, AI_WORTH_UNIT=3;
const AI_SQ_LOCAL=30;   // a unit's own fight: targets within this of it come before any farther (×aiScale)
function aiTargetScore(m,e){
  const bld=e.type==='building', worth=AI_WORTH[bld?e.btype:e.utype]||(bld?AI_WORTH_BLD:AI_WORTH_UNIT);
  const walk=Math.max(0,distToTarget(m,e)-(m.range||0))*TILE_PX/(unitMoveSpeed(m)*UNIT_PX_PER_TICK), work=strikeTicks(m,e);
  let s=worth/(walk+work+T30(60));
  if(bld&&e.atk>0) s*=Math.min(1,Math.ceil(m.hp/blowDamage(e,m))*T30(60)/work);
  return s;
}
function chooseAIAttackTarget(ai,militia,spotted){
  // No global vision: only enemies inside the team's real sight grid are
  // targetable (aiVisibleEnemies — information parity). `spotted` may be
  // passed in prebuilt: the set is attacker-independent and rebuilding it
  // per attacker was an O(n^2) hotspot.
  let spottedEnemies=spotted||aiVisibleEnemies(ai,
    e=>e.utype!=='sheep'&&e.utype!=='sheep_carcass');

  // Fight the army in your face first (marching past a defender invites getting surrounded). Then ONE measure for
  // everything else (aiTargetScore): what it is worth to its owner against the time it takes this unit — the walk
  // there and the work of bringing it down. From it, unasked: a villager across the town before the house beside it
  // (AoE2 up-set-offense-priority: killing the economy is what makes attacks hurt — and the bell is the counter:
  // garrisoned villagers vanish from the spotted set); the Castle here before a Barracks in the next town; a ram for
  // the keep, a swordsman for anything but.
  let engage=12*aiScale();
  const inFace=e=>e.type==='unit'&&dist(militia,e)<=engage;   // (rams never see units here: cands is buildings-only for them)
  // Rams attack STRUCTURES only — 2 damage vs a unit is a wasted swing; with
  // no building in sight a ram falls through to marching on the enemy TC.
  // The escorting soldiers handle the defenders (AoE2 siege doctrine).
  // (and masonry it can't dent is no target at all: infantry on a stone wall cycled pick → give up → pick the next)
  // (and a unit it can't get at — behind walls — is no target either: chasing villagers inside a stone ring kept a whole
  // army "busy" outside it, never touching the wall)
  let reach=e=>(militia.range||0)>0 ? regionReachesWithin(militia,e.x,e.y,militia.range+0.5) : regionReaches(militia.x,militia.y,e.x,e.y,militia.id,1);
  let cands = (isSiegeUnit(militia.utype) ? spottedEnemies.filter(e=>e.type==='building'&&!(militia.utype==='trebuchet'&&distToTarget(militia,e)<UNITS.trebuchet.minRange)) : spottedEnemies)
    .filter(e=>!outOfReach(militia,e))   // (an empty boat, a dragon aloft: assignAttack refuses it — chosen, it left the unit standing with nothing)
    .filter(e=>!(e.type==='building'&&isWallLikeBtype(e.btype)&&!canBreach(militia,e)))
    .filter(e=>e.type==='building'||(reach(e)&&!aiSparesVillager(militia,e)));
  if (cands.length > 0) {
    // the best few in priority order, the first reachable (or breachable) one — one walled-off favourite left the unit
    // with no target among reachable enemies. (A copy: the caller's spotted list is shared across attackers.)
    // The fight it is in: what stands within AI_SQ_LOCAL of it — the rest of the map only when nothing does. (The
    // score alone sent an army's men off singly after every scout and fishing boat it could see, each a quick kill a
    // long walk away, while the rest stood under a tower with nothing chosen.)
    { const R=AI_SQ_LOCAL*aiScale(), local=cands.filter(e=>distToTarget(militia,e)<=R); if(local.length)cands=local; }
    const sc=new Map(cands.map(e=>[e,aiTargetScore(militia,e)]));
    let ranked = cands.slice().sort((a,b)=>inFace(b)-inFace(a)||sc.get(b)-sc.get(a)||a.id-b.id);
    for (let i = 0; i < Math.min(4, ranked.length); i++) { const t = resolveReachableAttackTarget(militia, ranked[i]); if (t) return t; }
    return null;
  }
  // Nothing spotted → no target. NO fallback into the fog here (reading live
  // TC coords leaks unscouted positions and death knowledge): the callers
  // march targetless attackers on REMEMBERED intel (aiMarchPoint); arrival
  // vision feeds the next decision tick's spotted set, and ghost memories
  // clear on re-sight (updateAIIntel).
  return null;
}

// Where a Feudal raid goes: the enemy's economy, not its TC — an explored woodline or mine 7–16 tiles from the
// remembered enemy TC (outside its arrows), on the side we come from (nearest our own TC: no marching past theirs).
// Explored terrain only (information parity); null = no enemy TC known yet.
function aiRaidPoint(ai,aiTC){
  const intel=ai.intel; if(!intel||!intel.tcSeen||!aiTC)return null;
  const cx=intel.tcX+Math.floor(BLDGS.TC.w/2), cy=intel.tcY+Math.floor(BLDGS.TC.h/2), home=footprintCenter(aiTC);
  let best=null, bd=Infinity;
  for(let y=Math.max(0,cy-16);y<=Math.min(MAP-1,cy+16);y++)for(let x=Math.max(0,cx-16);x<=Math.min(MAP-1,cx+16);x++){
    const t=map[y][x].t; if(t!==TERRAIN.FOREST&&t!==TERRAIN.GOLD)continue;
    const r=Math.max(Math.abs(x-cx),Math.abs(y-cy)); if(r<7)continue;
    const d=Math.abs(x-home.x)+Math.abs(y-home.y); if(d>=bd)continue;
    if(!teamHasExplored(ai.team,y*MAP+x))continue;
    // the walkable tile beside it, toward the TC side (where the villagers stand)
    for(const [dx,dy] of [[Math.sign(cx-x),0],[0,Math.sign(cy-y)],[Math.sign(cx-x),Math.sign(cy-y)]])
      if((dx||dy)&&walkable(x+dx,y+dy)){ best={x:x+dx,y:y+dy}; bd=d; break; }
  }
  return best;
}

// What a raider takes on: villagers and trade carts, or a unit already in its face (12 tiles) — never buildings.
function aiRaidTarget(m,t){
  return !!t&&t.type==='unit'&&(t.utype==='villager'||t.utype==='tradecart'||dist(m,t)<=12*aiScale());
}

// Where a squad with NO visible target marches: the remembered enemy TC's center if one was ever seen, else a point
// on the team's own explore frontier (drawn at random — ARMED RECONNAISSANCE). Either way a fighting patrol on a plain
// move order: enemies met en route are engaged by the next decision tick.
function aiMarchPoint(ai,aiTC){
  const led=aiLeadPoint(ai,'attack'); if(led)return led;
  let intel=ai.intel;
  if(intel&&intel.tcSeen){
    return {x:intel.tcX+Math.floor(BLDGS.TC.w/2), y:intel.tcY+Math.floor(BLDGS.TC.h/2)};
  }
  return (typeof pickExploreWaypoint==='function') ? pickExploreWaypoint(ai.team, aiTC||null) : null;
}

function hasAIBuilding(ai,type){
  return entities.some(e=>e.type==='building'&&e.team===ai.team&&e.btype===type);
}

function placeAIBuilding(ai,type,x,y){
  const key=isWallBtype(type)?'wall':type+x+','+y, rank=isWallBtype(type)||isGateBtype(type)?HAND.TIDY:type==='TC'?HAND.FIGHT:type==='HOUSE'&&teamPopUsed(ai.team)>=teamPopCap(ai.team)?HAND.KEEP:HAND.GROW;
  if(!aiHandOpen(ai,key,rank))return null;
  const b=placeBuilding(type,x,y,ai.team).bldg||null; // THE shared placement step (js/logic.js): same rules as a player's
  if(b)aiHand(ai,key,rank);
  return b;
}

// Food drop-offs (the TC and every Mill) each reserve a farm belt around
// them; other buildings must stay out. Overlapping belts simply union into
// one shared farm block.
function aiFarmBeltDrops(team){
  let drops=[];
  for(let i=0;i<entities.length;i++){
    let e=entities[i];
    if(e.type!=='building'||e.team!==team)continue;
    if(e.btype==='TC'||e.btype==='MILL')
      drops.push({cx:e.x+e.w/2, cy:e.y+e.h/2, r:Math.ceil(e.w/2)+2*BLDGS.FARM.w});
  }
  return drops;
}
// The farms an AI counts as its own to work (a planted farm is nobody's — js/core.js): its foundations, and every
// planted farm by its food drop-offs — within their farm belts and AI_FARM_NEAR past them — whoever planted it.
const AI_FARM_NEAR=3;
function aiFarmNear(f,drops){ const cx=f.x+f.w/2, cy=f.y+f.h/2; for(const d of drops){ if(simHypot(cx-d.cx,cy-d.cy)<d.r+AI_FARM_NEAR)return true; } return false; }
function aiFarms(ai){
  const drops=aiFarmBeltDrops(ai.team);
  return entities.filter(f=>f.type==='building'&&f.btype==='FARM'&&(farmIsFoundation(f)?f.team===ai.team:aiFarmNear(f,drops)));
}
// The AI that keeps a planted farm up — replants it from its bank when it runs out (logic.js updateBuildingFarmReseed):
// the first AI team, in team order, with it by its drop-offs. -1: none (a player's to replant).
function aiFarmKeeper(f){
  let paid=false; for(let t=0;t<NUM_TEAMS&&!paid;t++)paid=isAITeam(t)&&canAfford(t,FARM_RESEED_COST);
  if(!paid)return -1;   // (none could replant it: no search, every tick, for whose it is)
  for(let t=0;t<NUM_TEAMS;t++){ if(isAITeam(t)&&aiFarmNear(f,aiFarmBeltDrops(t)))return t; }
  return -1;
}
function aiInFarmBelt(bx,by,bw,bh,team,drops){
  drops=drops||aiFarmBeltDrops(team);
  let ccx=bx+bw/2, ccy=by+bh/2;
  for(let d of drops){ if(simHypot(ccx-d.cx,ccy-d.cy)<d.r)return true; }
  return false;
}

// A building must not sit in a gate's passage corridor — the centre doorway
// tile plus a couple of tiles straight out each side along the travel axis —
// or it seals the choke the gate exists to open. Flanking wall tiles are NOT
// in the corridor, so towers can still guard the gate.
function aiWouldBlockGate(bx,by,bw,bh,team){
  for(let i=0;i<entities.length;i++){
    let g=entities[i];
    if(g.type!=='building'||!isGateBtype(g.btype)||!sameSide(team,g.team))continue;
    let n=Math.max(g.w,g.h), horiz=g.w>=g.h;      // horiz gate (Nx1): travel is N-S
    let ccx=horiz?g.x+Math.floor(n/2):g.x;         // gate centre (doorway) tile
    let ccy=horiz?g.y:g.y+Math.floor(n/2);
    for(let s=-2;s<=2;s++){
      let px=ccx+(horiz?0:s), py=ccy+(horiz?s:0);
      if(px>=bx&&px<bx+bw&&py>=by&&py<by+bh)return true;
    }
  }
  return false;
}

// Would this footprint sit ON the planned wall ring? Nothing stopped it before:
// placement only asked canPlace, so a house dropped on a ring tile AFTER the
// ring was planned, and the wall loop then marked that tile done ("already our
// building"). The perimeter silently got a 550hp house where a 1800hp stone
// wall belonged — the soft segment attackers break first. Walls/gates/towers
// are exempt: those ARE the ring.
function aiOnWallRing(ai,tx,ty,w,h,btype){
  let plan=ai.wallPlan; if(!plan||!plan.length) return false;
  if(isWallBtype(btype)||isGateBtype(btype)||isTowerBtype(btype)) return false;
  for(let i=0;i<plan.length;i++){
    let t=plan[i];
    if(t.x>=tx && t.x<tx+w && t.y>=ty && t.y<ty+h) return true;
  }
  return false;
}

// Footprint strictly inside the planned wall ring's box (false with no plan).
function aiInsideWallRing(ai,tx,ty,w,h){
  let plan=ai.wallPlan; if(!plan||!plan.length) return false;
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for(const t of plan){ if(t.x<x0)x0=t.x; if(t.x>x1)x1=t.x; if(t.y<y0)y0=t.y; if(t.y>y1)y1=t.y; }
  return tx>x0 && tx+w-1<x1 && ty>y0 && ty+h-1<y1;
}

// A building the AI places keeps a walking lane round it: no other building (a farm aside: it is walked over) on the
// tiles touching its footprint, corners too. Placed edge to edge along its scan rays, houses ran out from the Town
// Center in solid lines that met the walls and sealed off pockets of the base — its own army trapped in them.
function aiKeepsLane(tx,ty,w,h){
  for(let y=ty-1;y<=ty+h;y++)for(let x=tx-1;x<=tx+w;x++){
    if(x>=tx&&x<tx+w&&y>=ty&&y<ty+h)continue;
    const tl=map[y]&&map[y][x]; if(!tl||tl.occupied==null)continue;
    const o=entitiesById.get(tl.occupied); if(o&&o.type==='building'&&!(BLDGS[o.btype]&&BLDGS[o.btype].isFarm))return false;
  }
  return true;
}
function findAIBuildSpot(ai,tc,type){
  let b=BLDGS[type];
  // Measure from the TC CENTRE, not its origin corner — an origin-based
  // radius makes the reserved belt lopsided. tcHalf is the TC's half-extent.
  let tcHalf=Math.ceil(tc.w/2);
  let {x:cx, y:cy} = footprintCenter(tc);
  // The MARKET is placed late, when the walled core is usually full — give it
  // a much larger radius so it can sit at the base edge/outside instead of
  // failing to place and never trading.
  let maxR=Math.round((type==='MARKET'?28:14)*aiScale());
  let minEdge=tcHalf+1;              // scan starts just outside the TC
  // AoE2-style placement: houses/barracks/mills/bastions stay out of the
  // FARM BELT around every food drop-off (freestanding towers were eating
  // future farm plots, user caught it). Barracks additionally prefers the
  // enemy-facing side (the army rallies toward the front, not the eco).
  let reserve=(type==='HOUSE'||type==='BARRACKS'||type==='MILL'||type==='MARKET'||type==='TC'||isTowerBtype(type));
  let drops=reserve?aiFarmBeltDrops(ai.team):null;
  let angles=[...Array(16).keys()];
  if(type==='BARRACKS'||type==='TC'){   // (a Town Center: the other side)
    let ed=getEnemyDirection(ai,tc), way=type==='TC'?-1:1;
    let dot=a=>way*(simCos(a*Math.PI*2/16)*ed.dx+simSin(a*Math.PI*2/16)*ed.dy);
    angles.sort((a1,a2)=>dot(a2)-dot(a1)||a1-a2); // equal dots come in symmetric pairs — order them
  }
  let scan=(respectBelt,lane=true,R=maxR)=>{
    for(let r=minEdge;r<R;r++){
      for(let a of angles){
        let ang=a*Math.PI*2/16;
        let tx=Math.round(cx+simCos(ang)*r);
        let ty=Math.round(cy+simSin(ang)*r);
        if(!canPlace(type,tx,ty,ai.team))continue;
        if(aiOnWallRing(ai,tx,ty,b.w,b.h,type))continue;   // keep the perimeter walls, not houses
        if(aiWouldBlockGate(tx,ty,b.w,b.h,ai.team))continue;
        if(respectBelt&&reserve&&aiInFarmBelt(tx,ty,b.w,b.h,ai.team,drops))continue;
        if(lane&&!aiKeepsLane(tx,ty,b.w,b.h))continue;
        if(pathReaches(Math.floor(cx),Math.floor(cy),tx,ty,tc.id))return{x:tx,y:ty};
      }
    }
    return null;
  };
  // Respect the farm belts first; if the base is too cramped to place anything
  // outside them, squeeze in rather than build NOTHING — a barracks that never
  // lands means zero military forever, and farming itself gates on it. The lane
  // is kept throughout: a cramped base builds farther out (twice the reach)
  // before it ever builds edge to edge — and a house, never (more will come).
  return scan(true) || (reserve?scan(false):null) || scan(false,true,maxR*2) || (type!=='HOUSE'?scan(false,false):null);
}

function findAIDropSite(ai,terrain,type,tc,avoidFarmBelt=false,existingDrops=null,coverR=0,spacedFrom=null){
  let reach=22*aiScale();
  let b=BLDGS[type];
  let beltDrops=avoidFarmBelt?aiFarmBeltDrops(ai.team):null;
  // A patch already within coverR of an existing drop-off is served — so the
  // FIRST camp only goes up when the resource is genuinely far from the TC,
  // and LATER camps go to fresh far patches as near ones deplete (AoE2: a
  // new lumber camp at each new forest).
  let coveredBy=(x,y)=>existingDrops&&existingDrops.some(d=>{
    let ex=Math.max(d.x-x,0,x-(d.x+d.w-1)), ey=Math.max(d.y-y,0,y-(d.y+d.h-1));
    return simHypot(ex,ey)<coverR;
  });
  // (spacedFrom: camps of its kind, retired ones included — AI_CAMP_SPACING)
  let crowded=(x,y)=>spacedFrom&&spacedFrom.some(d=>{
    let ex=Math.max(d.x-x,0,x-(d.x+d.w-1)), ey=Math.max(d.y-y,0,y-(d.y+d.h-1));
    return simHypot(ex,ey)<AI_CAMP_SPACING;
  });
  let inReach=false;   // any of the resource, scouted, inside the usual reach (served or not)
  const search=maxDist=>{
  let candidates=[];
  for(let y=1;y<MAP-1;y++)for(let x=1;x<MAP-1;x++){
    if(map[y][x].t!==terrain||map[y][x].res<=0)continue;
    // No omniscience: the AI may only found a camp at a resource patch it has
    // actually SCOUTED (teamHasExplored — the deterministic per-team ever-seen
    // grid). The area around its own TC is revealed from game start, so the
    // opening eco is unaffected; farther patches require a scout first.
    if(!teamHasExplored(ai.team, x+y*MAP))continue;
    if(dist({x,y},centerTile(tc))>maxDist)continue;
    inReach=true;
    // Safety: never found a camp on proven-deadly ground (a live danger
    // zone — bear or raid) or outside the war-state umbrella. The shared
    // villager-safety predicate (js/logic.js); commuters die otherwise.
    if(!aiVillagerSafeAt(ai.team,x,y,terrain))continue;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      let bx=x+dx,by=y+dy;
      if(!canPlace(type,bx,by,ai.team))continue;
      if(!aiVillagerSafeAt(ai.team,bx,by,terrain))continue;   // (the camp's own spot too: two tiles off safe ore it went up inside the zone, under the rams that had razed it)
      if(coveredBy(bx,by))continue; // an existing drop already serves this patch
      if(crowded(bx,by))continue;
      let nearby=countResourceTilesNear(terrain,bx,by,4);
      if(nearby<AI_CAMP_LIVE_MIN)continue;
      // NEAREST ADEQUATE patch, AoE2-style: density only has to clear a
      // workability floor (>=8 tiles), then DISTANCE decides — an open-ended
      // density bonus founded camps 20+ tiles out with commuters dying en
      // route. Sub-floor patches keep the density-weighted score as a
      // fallback, but any adequate patch outranks them (-1000 bias).
      let d=dist({x:bx,y:by},centerTile(tc));
      let s=nearby>=8?d-1000:d-nearby*1.5;
      candidates.push({x:bx,y:by,s});
    }
  }
  // canPlace only checks the footprint terrain, not walkability — the score
  // favors spots deep inside a patch, which easily picks a boxed-in grass
  // pocket. Rank by score, then accept the best-ranked candidate actually
  // reachable from the TC (pathfinding is too costly to run on every one).
  candidates.sort((a,b)=>a.s-b.s || a.x-b.x || a.y-b.y); // positional tie-break: don't depend on Array.sort stability for a sim decision
  let {x:tcx, y:tcy} = centerTile(tc);
  for(let i=0;i<candidates.length;i++){
    let c=candidates[i];
    // Keep camps OUT of the reserved farm belt — but still build the camp at
    // the resource itself (dropping the whole wood line at the TC congests
    // it). Also never seal a gate's passage.
    if(avoidFarmBelt && aiInFarmBelt(c.x,c.y,b.w,b.h,ai.team,beltDrops))continue;
    if(aiOnWallRing(ai,c.x,c.y,b.w,b.h,type))continue;   // (a camp on the ring: a soft segment)
    if(aiWouldBlockGate(c.x,c.y,b.w,b.h,ai.team))continue;
    if(pathReaches(tcx,tcy,c.x,c.y,tc.id))return{x:c.x,y:c.y};
  }
  return null;
  };
  // A camp (spacedFrom) goes beyond the usual reach only once NOTHING of the resource is left inside it — then to the
  // nearest scouted, safe patch anywhere: its reach cut bare, a town sat woodless and idle with forest standing
  // farther off. (Something left in reach but no spot for a camp — it is served already — founds none.)
  let near=search(reach);
  return near||(spacedFrom&&!inReach?search(Infinity):null);
}

function countResourceTilesNear(terrain,cx,cy,r){
  let count=0;
  for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
    let x=cx+dx,y=cy+dy;
    if(x>=0&&x<MAP&&y>=0&&y<MAP&&map[y][x].t===terrain&&map[y][x].res>0)count++;
  }
  return count;
}
