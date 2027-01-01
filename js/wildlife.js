// Wildlife: sheep, bears and the dragon — the map's own animals (gaia), stepped by updateUnit (js/logic.js).
// Sim code: the determinism rules hold (simRandom, simSin/simCos, T30 cadences).

const SHEEP_EAT_EVERY = T30(180);    // sheep pause to graze ~every 6 game-s
const SHEEP_WANDER_EVERY = T30(120); // sheep wander ~every 4 game-s
const BEAR_WANDER_EVERY = T30(150);  // bear den wander ~every 5 game-s

// Sheep behavior (AoE2-style)
function updateSheepBehavior(e){
  if(e.utype!=='sheep')return;
  // Offered to the dragon (dragonTakeOffering): it stands where it is, whatever it is told, till it is eaten.
  if(e.offered){ if(e.order)issueOrder(e,null); e.target=null; clearUnitPath(e); e.eatTicks=0; e.eatingGrass=false; return; }
  e.eatTicks = e.eatTicks || 0;
  if(e.eatTicks > 0){
    e.eatTicks--;
    e.eatingGrass = true;
  } else {
    e.eatingGrass = false;
  }

  // A sheep the player steers (character mode) is theirs to move: no grazing stops or wander steps of its own (they
  // jittered it under the controls).
  if(e.possessed){ e.eatTicks=0; e.eatingGrass=false; }
  else if(e.path.length===0 && !e.eatingGrass){
    // Periodically stop to eat grass (approx. every 4-8 seconds)
    if(tick % SHEEP_EAT_EVERY === 0 && simRandom() < 0.4){
      e.eatTicks = simRandInt(T30(60), T30(120));
    }
    // Or wander around locally in tiny steps (within 1 tile)
    else if(tick % SHEEP_WANDER_EVERY === 0 && simRandom() < 0.25){
      let wx=Math.round(e.x)+simRandInt(-1,1);
      let wy=Math.round(e.y)+simRandInt(-1,1);
      if(wx>=0&&wx<MAP&&wy>=0&&wy<MAP&&walkable(wx,wy)){
        pathUnitTo(e,wx,wy);
      }
    }
  }

  // Convert/steal sheep (AoE2): another player's unit within 5 tiles takes it
  // unless a guard is at least as close — an ally's too (a sheep can be
  // donated to an ally by walking it over). Guards: the owner's units against
  // an ally; the owner's or its allies' against an enemy. 3-tick id-stagger
  // (perf). WRAPPED, not an early return — the sheep branch falls through
  // to the shared movement step below, which must still walk the wander path.
  if((tick+e.id)%3===0){
    let closest=closestUnitNear(e,5,en=>isPlayerTeam(en.team)&&en.utype!=='dragon');
    if(closest && closest.team!==e.team){
      let guarded = false;
      if (isPlayerTeam(e.team)) {
        let guardDist = dist(e,closest), ally = sameSide(closest.team, e.team);
        guarded = !!closestUnitNear(e,guardDist+1e-9,en=>ally ? en.team===e.team : sameSide(en.team,e.team)); // (a guard exactly as close counts: closestUnitNear is strict)
      }
      if(!guarded){
        // (captured: its old owner's orders go with it — an offering to the dragon too; the new owner may send it again)
        e.team=closest.team; e.offerTo=undefined; if(e.order)issueOrder(e,null);
        clearUnitPath(e);
      }
    }
  }
}

  // Bear behavior (AoE2 wolf logic): a leashed ambush predator, NOT generic
  // military AI — it has its own aggro/give-up rules instead of the
  // isMilitary auto-attack below (which never stops chasing).
function updateBearBehavior(e){
  if(e.utype!=='bear')return;
  if(e.homeX===undefined){e.homeX=e.x;e.homeY=e.y;}
  let home={x:e.homeX,y:e.homeY};

  if(e.target){
    // Give up the chase when the prey dies/escapes or the bear has been
    // pulled too far from its den, then trot home. AoE2 wolves leash the
    // same way, which is what makes them dodgeable by design.
    let t=entitiesById.get(e.target);
    if(!t||t.hp<=0||t.garrisonedIn||dist(e,t)>10||dist(e,home)>14){
      e.target=null;
      clearUnitPath(e);
      pathUnitTo(e,Math.round(home.x),Math.round(home.y));
      // Leash hysteresis: no re-aggro until the bear is back near its den —
      // else a bear parked at the leash limit with prey in range flip-flops
      // between "charge" and "trot home" every scan.
      e.leashCooling=true;
    }
  } else {
    if(e.leashCooling && dist(e,home)<4) e.leashCooling=false;
    // Aggro: charge the closest player/AI unit that wanders into range.
    // Sheep are ignored (AoE2 wolves don't hunt herdables) and the check
    // runs on a stagger so 5 bears don't all scan every tick.
    if(!e.leashCooling && tick%T30(10)===e.id%T30(10)){
      // (a ridden dragon is no prey: it is out of reach overhead)
      let closest=closestUnitNear(e,5.5,en=>isPlayerTeam(en.team)&&en.utype!=='dragon'&&!isNavalUnit(en));   // (nor a boat: it doesn't swim)
      if(closest){
        e.target=closest.id;
        clearUnitPath(e);
        if(window.playSound)window.playSound('bear',e.x,e.y);
      }
    }
    // Idle: slow wander around the den, like the sheep but ranging wider
    // and always drifting back toward home.
    if(!e.target&&e.path.length===0&&tick%BEAR_WANDER_EVERY===0&&simRandom()<0.3){
      let wx=Math.round(home.x)+simRandInt(-3,3);
      let wy=Math.round(home.y)+simRandInt(-3,3);
      if(wx>=0&&wx<MAP&&wy>=0&&wy<MAP&&walkable(wx,wy)){
        pathUnitTo(e,wx,wy);
      }
    }
  }
}

// The lair dragon: asleep on its hoard until someone walks right up or hits it; awake, it takes on whoever comes
// within reach, burning a cone in front of it on its reload (the breath lands before the generic strike, which the
// cooldown then keeps off), leashes back to the lair, and settles to sleep after a quiet spell there.
// The dragon's body on the ground: an oval DRAGON_BODY[0] (half-length, along its heading) by [1] (half-width).
// Every tile whose centre lies in it is blocked, walking or asleep (rebuildBlockGrid, js/loop.js); units caught in
// it are pushed out to its edge (dragonShove); others measure to its edge (distToTarget). simCos/simSin: in the tick.
const DRAGON_BODY=[1.3,0.85], DRAGON_SHOVE=0.12;
// Its attack, in stages, each in real time (seadragonStep): woken, it gets up and roars (e.rouse) before it does anything
// else; its prey in reach and before it, it stands and draws its breath (e.wind), then lets go — committed, prey or no prey.
// The fire follows the prey it was drawn for DRAGON_BREATH_FAR out: a walker doesn't stroll out of it, a horseman does.
const DRAGON_ROUSE=T30(144), DRAGON_WIND=T30(26), DRAGON_BLAST=T30(36), DRAGON_BREATH_FAR=3.4;
function dragonAxes(d){ let a=d.faceAng||0; return [simCos(a), simSin(a)]; }
function inDragonBody(d,x,y,grow){
  let [c,s]=dragonAxes(d), dx=x-d.x, dy=y-d.y, u=(dx*c+dy*s)/(DRAGON_BODY[0]+grow), v=(-dx*s+dy*c)/(DRAGON_BODY[1]+grow);
  return u*u+v*v<1;
}
// Its oval's radius toward (x, y), from its centre.
function dragonBodyRadius(d,x,y){
  let [c,s]=dragonAxes(d), dx=x-d.x, dy=y-d.y, l=Math.sqrt(dx*dx+dy*dy);
  if(l<1e-6) return DRAGON_BODY[1];
  let u=(dx*c+dy*s)/l/DRAGON_BODY[0], v=(-dx*s+dy*c)/l/DRAGON_BODY[1];
  return 1/Math.sqrt(u*u+v*v);
}
// Standing units the dragon has come down on (it walked, turned or woke over them) step out of its body, a little
// each tick, straight away from it — onto open ground only. Movers aren't pushed: its blocked tiles stop and re-route them.
function dragonShove(){
  for(let i=0;i<entities.length;i++){
    let d=entities[i]; if(d.utype!=='dragon'||d.hp<=0||d.garrisonedIn||dragonAloft(d))continue;
    for(let j=0;j<entities.length;j++){
      let u=entities[j];
      if(u===d||u.type!=='unit'||u.hp<=0||u.garrisonedIn||u.utype==='sheep_carcass'||u.utype==='dragon'||u.path.length)continue;
      if(Math.abs(u.x-d.x)>2.5||Math.abs(u.y-d.y)>2.5||!inDragonBody(d,u.x,u.y,0.35))continue;
      let dx=u.x-d.x, dy=u.y-d.y, l=Math.sqrt(dx*dx+dy*dy);
      if(l<1e-6){ let [c,s]=dragonAxes(d); dx=-s; dy=c; l=1; }                  // dead centre: out to its left side
      let nx=u.x+dx/l*DRAGON_SHOVE, ny=u.y+dy/l*DRAGON_SHOVE;
      if(walkable(Math.round(nx),Math.round(ny),u.id,true)){ u.x=nx; u.y=ny; }
    }
  }
}
const DRAGON_TURN=(Math.PI/6)/TPS, DRAGON_TURN_STAND=(Math.PI/3)/TPS, DRAGON_REGEN=T30(3),     // (turns 30° a game-second walking, 60° standing)
      DRAGON_WAKE_R=3, DRAGON_AGGRO_R=7, DRAGON_LEASH=12, DRAGON_LEASH_EGG=17, DRAGON_BREATH_R=2.6, DRAGON_BREATH_COS=0.77, DRAGON_SLEEP_AFTER=T30(600), DRAGON_STEP_COS=0.82;
// The dragon ridden. A player's own sheep sent at the dragon (ordered onto it, as an attack) is eaten when it comes
// within DRAGON_FEED_R of it on the ground, and
// the dragon is that player's for DRAGON_RIDE (game time): one of their units (e.team), ordered like any other — and aloft: it
// flies straight over everything (no path, no blocked tiles), turns fast, and burns whatever comes under its nose.
// Aloft only missiles reach it — archers and buildings' arrows (outOfReach, js/logic.js). When its time is up — or it is brought down — it is gaia's again and
// flies home (homing) to land and sleep; it won't take another offering for DRAGON_REST after landing.
// The ride is two minutes of GAME time (rideLeft, in ticks): a minute at the default 2x, 30 s at 4x, two minutes at
// 1x. (Its meal is real time: eatLeft runs down by 1/GAME_SPEED a tick — GAME_SPEED is peer-synced and rewinds with
// the lockstep snapshot.)
// rideLeft / homing / flyX / flyY / flyTarget / tameReadyAt are sim state: hashed (js/determinism.js).
const DRAGON_FEED_R=4, DRAGON_RIDE=T30(3600), DRAGON_REST=T30(5400), DRAGON_FLY=3/TPS, DRAGON_FLY_TURN=(Math.PI*0.9)/TPS, DRAGON_GLIDE=1.5;
// Real seconds of its ride left (the HUD countdown).
function dragonRideSeconds(e){ return Math.max(0, Math.ceil(e.rideLeft / TPS / GAME_SPEED)); }
// Flying home after a ride it is shown to every viewer through the fog (viewer-side only: the sim's sight is
// unchanged). Otherwise it is hidden by fog like any unit.
function dragonSeenByAll(e){ return isLairBeast(e)&&!!e.homing; }
// (the sea dragon: only while its way is over land — e.air, its ride below)
function dragonAloft(e){ return e.utype==='seadragon'?e.air>0:e.utype==='dragon'&&(e.rideLeft!==undefined||!!e.homing); }
// s sent at t brings it an offering: a sheep to the dragon, a boat with a sheep aboard to the sea dragon.
function bringsOffering(s,t){
  if(!t)return false;
  return s.utype==='sheep'?t.utype==='dragon':t.utype==='seadragon'&&isCarrierBoat(s)&&(s.garrison||[]).some(id=>(entitiesById.get(id)||{}).utype==='sheep');
}
// The sheep offered to it, if any: the lowest-id live sheep a player has SENT at it (offerTo: execUnitCommand) that has
// come within DRAGON_FEED_R of it (entities are in id order) — one merely grazing by is left alone. Asleep or awake, so long as it is on the ground and whole; resting after a ride, it says so and waits.
function dragonOffering(e){
  for(let i=0;i<entities.length;i++){ let s=entities[i];
    if(s.utype!=='sheep'||s.offerTo!==e.id||s.hp<=0||s.offered||!isPlayerTeam(s.team)||dist(e,s)>DRAGON_FEED_R)continue;
    if(tick>=(e.tameReadyAt||0))return s;
    if(!window.__resim&&s.team===myTeam&&(((tick-e.id)%T30(150))+T30(150))%T30(150)<5&&typeof showMsg==='function')   // (once in T30(150): checked only every 5th tick)
      showMsg('The dragon is resting: it will take an offering in '+Math.ceil((e.tameReadyAt-tick)/TPS/GAME_SPEED)+'s');
    return null; }
  return null;
}
// The offering taken: the dragon is that player's at once, but first it EATS — DRAGON_EAT of real time (eatLeft, run
// down like rideLeft) in which it turns on the sheep (held where it stands: offered), pounces to within DRAGON_BITE_R
// and bites it away (DRAGON_BITE_AT of the way through). The ride's clock starts when it has eaten. The renderers
// stage the rest off eatLeft (dragonAnim). eatLeft / eatId / offered are sim state: hashed (js/determinism.js).
const DRAGON_EAT=T30(90), DRAGON_LEAP_FROM=0.3, DRAGON_LEAP_TO=0.46, DRAGON_BITE_AT=0.5, DRAGON_BITE_R=2.1;
function dragonTakeOffering(e,s){
  e.team=s.team; e.rouse=0; e.wind=0; e.rideLeft=DRAGON_RIDE; e.eatLeft=DRAGON_EAT; e.eatId=s.id; e.awake=true; e.target=null; e.flyTarget=undefined; e.flyX=undefined; clearUnitPath(e);
  s.offered=true; s.target=null; clearUnitPath(s);
  if(window.playSound)window.playSound('dragon',e.x,e.y);
  if(!window.__resim){
    if(typeof showMsg==='function')showMsg(e.team===myTeam?'The dragon takes your offering: it is yours to fly!':teamName(e.team)+' rides the dragon!');
    // (in the rider's hand at once: nothing else, or only sheep sent to it, was selected)
    if(e.team===myTeam&&selected.every(u=>u.id===s.id||u.offerTo===e.id)){ selected=[e]; if(typeof updateUI==='function')updateUI(); }
  }
}
// Tamed by magic (wizardConvert): its rider's side's for DRAGON_TAME, as long as one of the wizards who did it lives
// (e.tamers: their ids, never changed in place — sim state, hashed).
const DRAGON_TAME=3*DRAGON_RIDE;
function dragonTame(e,team,by){
  e.team=team; e.tamers=by; e.rouse=0; e.wind=0; e.rideLeft=DRAGON_TAME; e.awake=true; e.target=null; e.flyTarget=undefined; e.flyX=e.x; e.flyY=e.y; clearUnitPath(e);
  if(window.playSound){ window.playSound('dragon',e.x,e.y); window.playSound('convert',e.x,e.y); }
  if(!window.__resim){
    if(typeof showMsg==='function')showMsg(team===myTeam?'The dragon is tamed: it is yours to fly, while a Wizard who tamed it lives!':teamName(team)+' has tamed the dragon!');
    if(team===myTeam&&selected.every(u=>by.includes(u.id))){ selected=[e]; if(typeof updateUI==='function')updateUI(); }
  }
}
function dragonEat(e){
  let s=entitiesById.get(e.eatId), u=1-e.eatLeft/DRAGON_EAT, step=1/GAME_SPEED;
  e.eatLeft-=step;
  if(s&&s.hp>0){
    let dx=s.x-e.x, dy=s.y-e.y, d=Math.sqrt(dx*dx+dy*dy);
    if(d>1e-6){ let off=simAtan2(dy,dx)-(e.faceAng||0); off=simAtan2(simSin(off),simCos(off));
      e.faceAng=(e.faceAng||0)+Math.max(-DRAGON_FLY_TURN,Math.min(DRAGON_FLY_TURN,off)); e.faceAng=simAtan2(simSin(e.faceAng),simCos(e.faceAng)); }
    // the pounce: the rest of the way, shared over what is left of the leap
    if(u>=DRAGON_LEAP_FROM&&d>DRAGON_BITE_R){ let left=Math.max(1,Math.round((DRAGON_LEAP_TO-u)*DRAGON_EAT/step)), st=(d-DRAGON_BITE_R)/left;
      e.x=Math.max(0,Math.min(MAP-1,e.x+dx/d*st)); e.y=Math.max(0,Math.min(MAP-1,e.y+dy/d*st)); e.fromX=e.x; e.fromY=e.y; e.moveT=0; }
    if(u>=DRAGON_BITE_AT){                                                        // eaten whole: no carcass
      if(!window.__resim){ if(typeof spawnParticles==='function'){ spawnParticles(s.x,s.y,'#990000',14,0.05,1.6); spawnParticles(s.x,s.y,'#f4f1e6',10,0.05,1.4); } if(window.playSound)window.playSound('dragon_slam',s.x,s.y); }
      s.hp=0; dropFromSelection(s.id); entities=entities.filter(v=>v.id!==s.id); entitiesById.delete(s.id); }
  }
  if(e.eatLeft<=0){ e.eatLeft=undefined; e.eatId=undefined; if(e.flyX===undefined){ e.flyX=e.x; e.flyY=e.y; } }
}
// Its ride over (time up, or brought down): gaia's again, and home to its lair.
function dragonEndRide(e){
  if(!window.__resim&&typeof showMsg==='function'&&e.rideLeft!==undefined)showMsg('The dragon returns to its lair');
  e.possessed=false;   // (character mode lets go of it)
  // (brought down mid-meal: the meal is off, and the sheep is free again — else it stood frozen, offered, for good)
  if(e.eatLeft!==undefined){ let s=entitiesById.get(e.eatId); if(s){ s.offered=false; s.offerTo=undefined; } e.eatLeft=undefined; e.eatId=undefined; }
  e.team=GAIA_TEAM; e.tamers=undefined; e.rideLeft=undefined; e.homing=true; e.target=null; e.flyTarget=undefined; e.explicitAttack=false; clearUnitPath(e);
}
// One tick aloft: toward (x, y) — turning, and flying forward once roughly headed there; `hold`: hover this far short.
function dragonFly(e,x,y,hold){
  let dx=x-e.x, dy=y-e.y, d=Math.sqrt(dx*dx+dy*dy);
  if(d>hold+0.02||(hold>0&&d>1e-6)){ let a=simAtan2(dy,dx), off=a-(e.faceAng||0); off=simAtan2(simSin(off),simCos(off));
    e.faceAng=(e.faceAng||0)+Math.max(-DRAGON_FLY_TURN,Math.min(DRAGON_FLY_TURN,off)); e.faceAng=simAtan2(simSin(e.faceAng),simCos(e.faceAng));
    let st=Math.max(-DRAGON_FLY*0.5,Math.min(DRAGON_FLY,d-hold));
    // (inside its turning circle it slides straight to the spot: flying along its nose it would orbit it)
    if(st<-0.01&&d>1e-6){ if(d-hold<-0.3){ e.x+=dx/d*st; e.y+=dy/d*st; } }   // too close (its target came in under it): it backs off
    else if(st>0&&d-hold<DRAGON_GLIDE){ e.x+=dx/d*st; e.y+=dy/d*st; }
    else if(st>0&&simCos(off)>0.3){ e.x+=simCos(e.faceAng)*st; e.y+=simSin(e.faceAng)*st; }
    e.x=Math.max(0,Math.min(MAP-1,e.x)); e.y=Math.max(0,Math.min(MAP-1,e.y)); }
  else if(!hold){ e.x=x; e.y=y; }
  else { e.x=Math.max(0,Math.min(MAP-1,e.x-simCos(e.faceAng||0)*DRAGON_FLY*0.5)); e.y=Math.max(0,Math.min(MAP-1,e.y-simSin(e.faceAng||0)*DRAGON_FLY*0.5)); }   // (dead on it: off it, tail first)
  e.fromX=e.x; e.fromY=e.y; e.moveT=0;
  return d;
}
// What its fire burns, ridden: a player's unit or building not on its rider's side (never the map's harmless animals).
// ONE rule — its fire, its targets, its orders.
function dragonBurns(e,o){
  return o!==e&&o.hp>0&&!o.garrisonedIn&&isPlayerTeam(o.team)&&!sameSide(o.team,e.team)&&!isIndestructible(o)&&(o.type==='building'||(o.type==='unit'&&!isHarmlessAnimal(o)));
}
// With no order left — its target burnt, or arrived where it was sent — it takes on the nearest enemy its side can see
// within DRAGON_SEEK: a unit before a building (they shoot back, or flee). Entities in id order: the first of the
// nearest. An order always replaces it; while it has a target nothing draws it off (a tower's arrows).
const DRAGON_SEEK=8;
function dragonSeek(e){
  let best=null, bd=Infinity;
  for(let i=0;i<entities.length;i++){ let o=entities[i];
    if(!dragonBurns(e,o)||!entityVisibleToTeam(o,e.team))continue;
    let dx=o.x-e.x, dy=o.y-e.y;
    if(o.type==='building'){ let b=BLDGS[o.btype], w=o.w||b.w, h=o.h||b.h; dx=Math.max(o.x-0.5,Math.min(e.x,o.x+w-0.5))-e.x; dy=Math.max(o.y-0.5,Math.min(e.y,o.y+h-0.5))-e.y; }
    let d=dx*dx+dy*dy; if(d>DRAGON_SEEK*DRAGON_SEEK)continue;
    if(o.type==='building')d+=DRAGON_SEEK*DRAGON_SEEK;                           // (any unit in reach comes first)
    if(d<bd){ bd=d; best=o; } }
  return best;
}
// It burns whatever its fire would reach, as soon as it has the breath for it.
function dragonAutoBreath(e){ if(e.atkCooldown<=0&&dragonBreath(e,true)){ dragonBreath(e); e.atkCooldown=UNITS.dragon.rof; } }
function updateDragonAloft(e){
  if(e.homing){                                                                   // home, to land and sleep
    if(dragonFly(e,e.homeX,e.homeY,0)<=0.02){ e.x=e.homeX; e.y=e.homeY; e.fromX=e.x; e.fromY=e.y; e.homing=false; e.awake=false; e.calmSince=tick; e.leashCooling=false; e.tameReadyAt=tick+DRAGON_REST; }
    return;
  }
  if(e.eatLeft!==undefined){ dragonEat(e); return; }
  let was=e.rideLeft, warn=10*TPS*GAME_SPEED; e.rideLeft--;
  if(e.rideLeft<=0||(e.tamers&&!e.tamers.some(id=>{ const w=entitiesById.get(id); return !!w&&w.hp>0&&sameSide(w.team,e.team); }))){ dragonEndRide(e); return; }
  if(!window.__resim&&e.team===myTeam&&typeof showMsg==='function'&&was>warn&&e.rideLeft<=warn)showMsg('The dragon is yours for 10 more seconds');
  // Its orders come straight from the player's command (execUnitCommand: flyTarget, or flyX / flyY). Whatever the unit
  // machinery hands it meanwhile is dropped — a target (hit by a tower, it would turn on the tower) — or, a ground move
  // (Eye View steering), taken as where to fly.
  if(e.target)dropTarget(e);
  if(e.path.length||(e.order&&e.order.kind==='move')){ let o=e.order&&e.order.kind==='move'?e.order:e.path[e.path.length-1];
    e.flyX=o.x; e.flyY=o.y; e.flyTarget=undefined; clearUnitPath(e); if(e.order)issueOrder(e,null); }
  let t=e.flyTarget!==undefined?entitiesById.get(e.flyTarget):null;
  if(t&&!dragonBurns(e,t)){ t=null; }
  if(!t&&e.flyTarget!==undefined){ e.flyTarget=undefined; e.flyX=e.x; e.flyY=e.y; }
  // (on its own — not steered in character mode — and where it was sent: the next enemy, looked for every few ticks)
  if(!t&&!e.possessed&&tick%5===e.id%5&&Math.abs(e.flyX-e.x)<0.05&&Math.abs(e.flyY-e.y)<0.05){ t=dragonSeek(e); if(t)e.flyTarget=t.id; }
  // It hangs DRAGON_STRAFE short of its target, facing it: its fire lands on it. A building: short of its nearest
  // EDGE — beside it, not over its roof (from over it, it backs off its centre first).
  if(t){ let c=t;
    if(t.type==='building'){ let b=BLDGS[t.btype], w=t.w||b.w, h=t.h||b.h;
      c={x:Math.max(t.x-0.5,Math.min(e.x,t.x+w-0.5)), y:Math.max(t.y-0.5,Math.min(e.y,t.y+h-0.5))};
      if(c.x===e.x&&c.y===e.y){ c=footprintCenter(t); dragonFly(e,c.x,c.y,DRAGON_STRAFE+Math.max(w,h)/2); return dragonAutoBreath(e); } }
    dragonFly(e,c.x,c.y,DRAGON_STRAFE); }
  else dragonFly(e,e.flyX,e.flyY,0);
  dragonAutoBreath(e);
}
// A person's side sets eyes on the lair (once a side, `knownTo` its bits): whoever is on a way through it plans again,
// round it (shunnedGround) — unless that is where he was sent, or he is at the beast already.
function lairSighted(e){
  if(tick%T30(10)!==e.id%T30(10))return;
  const hx=Math.round(e.homeX), hy=Math.round(e.homeY);
  for(let t=0;t<NUM_TEAMS;t++){
    if((e.knownTo||0)>>t&1||isAITeam(t)||tileHiddenForTeam(t,hy*MAP+hx))continue;
    e.knownTo=(e.knownTo||0)|1<<t;
    for(const u of entities){
      if(u.type!=='unit'||u.team!==t||u.hp<=0||u.garrisonedIn||u.possessed||!u.path||!u.path.length||u.target===e.id)continue;
      const M=shunnedGround(u), move=u.order&&u.order.kind==='move', end=u.path[u.path.length-1], gx=move?u.order.x:end.x, gy=move?u.order.y:end.y;
      if(!M||(M[gx+gy*MAP]&&(move||u.target))||!pathTilesAhead(u,MAP*2).some(p=>M[p.x+p.y*MAP]))continue;
      if(move)pathUnitToGoal(u,gx,gy); else pathUnitTo(u,gx,gy);
    }
  }
}
function updateDragonBehavior(e){
  if(e.utype!=='dragon')return;
  if(e.homeX===undefined){e.homeX=e.x;e.homeY=e.y;}
  lairSighted(e);
  if(dragonAloft(e)){ updateDragonAloft(e); return; }
  // Asleep it heals, 1 hp every DRAGON_REGEN ticks; knocked out (spent) it stays down, deaf to everything, till whole.
  if(!e.awake&&e.hp<e.maxHp&&tick%DRAGON_REGEN===0)e.hp++;
  if(e.spent){ e.rouse=0; e.wind=0; if(e.hp>=e.maxHp)e.spent=false; else { e.target=null; clearUnitPath(e); return; } }
  // A sheep brought near is an offering — asleep or awake (a sheep alone never wakes it).
  if(tick%5===e.id%5){ let s=dragonOffering(e); if(s){ dragonTakeOffering(e,s); return; } }
  let home={x:e.homeX,y:e.homeY}, hit=e.lastEnemyHitTick!==undefined&&tick-e.lastEnemyHitTick<3; // (hashed; lastHitTick is the minimap's)
  if(!e.awake){
    if(!e.target&&!hit&&!(tick%T30(10)===e.id%T30(10)&&closestUnitNear(e,DRAGON_WAKE_R,en=>isPlayerTeam(en.team)&&!isHarmlessAnimal(en)))){ clearUnitPath(e); return; } // still asleep
    e.awake=true; e.calmSince=tick; e.leashCooling=false; e.rouse=DRAGON_ROUSE;
  }
  if(e.rouse>0){
    let was=e.rouse; e.rouse-=seadragonStep(); e.calmSince=tick; clearUnitPath(e);
    if(was>DRAGON_ROUSE*0.6&&e.rouse<=DRAGON_ROUSE*0.6&&window.playSound)window.playSound('dragon',e.x,e.y);
    return;
  }
  if(e.wind>0){
    let t=e.target?entitiesById.get(e.target):null; clearUnitPath(e); e.calmSince=tick;
    if(t&&t.hp>0&&!t.garrisonedIn)dragonTurn(e,simAtan2(t.y-e.y,t.x-e.x),DRAGON_TURN_STAND);
    if((e.wind-=seadragonStep())<=0){ e.wind=0; dragonBreath(e); }
    return;
  }
  if(e.target){
    let t=entitiesById.get(e.target);
    const leash=t&&hasEgg(t)?DRAGON_LEASH_EGG:DRAGON_LEASH;   // (after its egg it goes further: js/relics.js)
    if(!t||t.hp<=0||t.garrisonedIn||dist(e,t)>10||dist(e,home)>leash){
      // its prey gone (burnt, or sheltered): the next in reach at once — only a chase run too far draws it home
      let lost=!t||t.hp<=0||t.garrisonedIn, next=lost&&dist(e,home)<=DRAGON_LEASH?closestUnitNear(e,DRAGON_AGGRO_R,en=>isPlayerTeam(en.team)):null;
      e.target=null; clearUnitPath(e);
      if(next)e.target=next.id; else { pathUnitTo(e,Math.round(home.x),Math.round(home.y)); e.leashCooling=true; }
    } else {
      // It fights only with its fire, where it FACES: it turns slowly toward its prey (dragonTurn) and breathes once the
      // prey is in the cone before it. Out of reach it lumbers closer; in reach it stands and turns — a runner quick
      // enough round its flank stays out of the fire.
      let d=distToTarget(e,t), a=simAtan2(t.y-e.y,t.x-e.x);
      if(d>DRAGON_BREATH_R-0.4){ let q=e.path[e.path.length-1];   // (its prey moved on: after it, not to where it was — nor back to the middle of its own tile first: it would turn on the spot)
        if(tick%T30(20)===e.id%T30(20)&&(!q||Math.abs(q.x-t.x)>1||Math.abs(q.y-t.y)>1)){ pathUnitTo(e,Math.round(t.x),Math.round(t.y)); while(e.path.length>1&&dist(e,e.path[0])<0.9)e.path.shift(); } }
      else clearUnitPath(e);
      dragonTurn(e, e.path.length?simAtan2(e.path[0].y-e.y,e.path[0].x-e.x):a, e.path.length?DRAGON_TURN:DRAGON_TURN_STAND);
      let off=e.faceAng-a; off=simAtan2(simSin(off),simCos(off));
      if(e.atkCooldown<=0&&d<=DRAGON_BREATH_R&&simCos(off)>=DRAGON_BREATH_COS){ clearUnitPath(e); e.wind=DRAGON_WIND; e.atkCooldown=UNITS.dragon.rof; }
    }
    e.calmSince=tick;
    return;
  }
  if(e.leashCooling&&dist(e,home)<3)e.leashCooling=false;
  if(!e.leashCooling&&(hit||tick%T30(10)===e.id%T30(10))){
    let prey=closestUnitNear(e,hit?9:DRAGON_AGGRO_R,en=>isPlayerTeam(en.team));
    if(prey){ e.target=prey.id; clearUnitPath(e); e.calmSince=tick; if(window.playSound)window.playSound('dragon',e.x,e.y); return; }
  }
  if(e.path.length===0&&dist(e,home)>1.5)pathUnitTo(e,Math.round(home.x),Math.round(home.y));
  if(e.path.length)dragonTurn(e,simAtan2(e.path[0].y-e.y,e.path[0].x-e.x));
  if(e.path.length===0&&tick-e.calmSince>DRAGON_SLEEP_AFTER)e.awake=false;             // back on the hoard, quiet: sleeps
}
// ---- The sea dragon: the dragon's cousin on Islands, asleep in a coil in the middle of the sea ----
// The sim knows only its head — where it is and where it faces; the long body trailing it is the renderers' (viewer-only).
// It swims the sea alone and never leaves it. Its one weapon is a jet of water (e.jet: ticks of it left; jetX/jetY where
// it lands, following its prey): a wind-up, then a blow every SEADRAGON_BLOW ticks on everything of a player's near the spot.
// It blows from over its prey: it closes to SEADRAGON_JET_R and rears above it; the water reaches SEADRAGON_JET_REACH and no
// further — prey that gets out from under it is clear. Right on top of its prey (nearer than SEADRAGON_JET_MIN) it has
// no room to rear: it draws off round its ring first.
const SEADRAGON_WAKE_R=5, SEADRAGON_AGGRO_R=9, SEADRAGON_LEASH=16, SEADRAGON_JET_R=3, SEADRAGON_JET_MIN=1.8, SEADRAGON_JET_REACH=4.5, SEADRAGON_JET_COS=0.9, SEADRAGON_SPLASH=1.2;
const SEADRAGON_SWIM=2/TPS, SEADRAGON_TURN=(Math.PI*0.6)/TPS, SEADRAGON_JET=T30(150), SEADRAGON_WIND=T30(36), SEADRAGON_BLOW=T30(30), SEADRAGON_GIVE_UP=T30(900);
// Its leap (e.leap: ticks of it left, from leapX0/Y0 to leapX/Y): prey out of its jet's reach, it gathers itself under the
// sea (SEADRAGON_CROUCH) and throws itself clear of it, over sea or land, to come down on where its prey was — a blow on
// everything of a player's there (SEADRAGON_SLAM of its blows). It follows its prey till SEADRAGON_LEAP_AIM of the way over: a boat
// under way can still be clear of it. Its attacks are timed to read at 2x speed, the game's own (ART_SPEED): at 1x a great beast is slow.
const SEADRAGON_LEAP_AIM=0.75, SEADRAGON_RUNOUT=T30(30);
// Above that speed a leap and a jet keep its pace by the clock (their counts run down by this a tick: 1/2 at 4x) — as
// fast again they were over before they were seen. GAME_SPEED is peer-synced and rewinds with the sim (as the dragon's meal).
function seadragonStep(){ return Math.min(1,ART_SPEED/GAME_SPEED); }
const SEADRAGON_LEAP=T30(90), SEADRAGON_CROUCH=T30(24), SEADRAGON_LEAP_MIN=3, SEADRAGON_LEAP_MAX=10, SEADRAGON_LEAP_REST=T30(300), SEADRAGON_SLAM_R=1.6, SEADRAGON_SLAM=2;
// Where a leap at prey `t` would come down: on it, or (prey ashore) the sea just short of it; null — none worth the leap.
function seadragonLeapSpot(e,t,free){
  t=seadragonAim(e,t);
  let dx=e.x-t.x, dy=e.y-t.y, d=Math.sqrt(dx*dx+dy*dy); if(d<SEADRAGON_LEAP_MIN)return null;
  for(let k=0;k<=4;k++){ let x=t.x+dx/d*k*0.5, y=t.y+dy/d*k*0.5, row=map[Math.round(y)], tl=row&&row[Math.round(x)];
    if(!tl||!isSeaTile(tl))continue;
    let l=d-k*0.5, hx=x-e.homeX, hy=y-e.homeY;
    return l>=SEADRAGON_LEAP_MIN&&l<=SEADRAGON_LEAP_MAX&&(free||hx*hx+hy*hy<=SEADRAGON_LEASH*SEADRAGON_LEASH)?{x,y}:null; }
  return null;
}
// One tick's swim toward (x, y), stopping `hold` short: it turns, and goes forward once roughly headed there — over sea only.
// A great beast has way on it (e.spd, tiles a tick): it gathers its pace and loses it by SEADRAGON_ACC a tick, slowing in
// to where it stops and gliding on when it only turns — never from rest to its pace, or back, in one tick.
const SEADRAGON_ACC=SEADRAGON_SWIM/T30(20);
function seadragonSwim(e,x,y,hold,pace){
  const free=e.rideLeft!==undefined||!!e.homing;   // (ridden or bound home: over land as over sea — it rises to cross it, e.air)
  let dx=x-e.x, dy=y-e.y, d=Math.sqrt(dx*dx+dy*dy), want=0;
  // (come to its spot it keeps its heading, as the dragon does — dragonFly: turned after a point under its nose, it spun)
  if(d>hold+0.1||(hold>0&&d>1e-6)){ let off=simAtan2(dy,dx)-(e.faceAng||0); off=simAtan2(simSin(off),simCos(off));
    e.faceAng=(e.faceAng||0)+Math.max(-SEADRAGON_TURN,Math.min(SEADRAGON_TURN,off)); e.faceAng=simAtan2(simSin(e.faceAng),simCos(e.faceAng));
    if(d>hold&&simCos(off)>0.3)want=Math.min(SEADRAGON_SWIM*(pace||1),Math.sqrt(2*SEADRAGON_ACC*(d-hold))); }
  let v=e.spd||0; v+=Math.max(-SEADRAGON_ACC,Math.min(SEADRAGON_ACC,want-v));
  if(v>0){ let nx=e.x+simCos(e.faceAng||0)*v, ny=e.y+simSin(e.faceAng||0)*v, t=map[Math.round(ny)]&&map[Math.round(ny)][Math.round(nx)];
    if(t&&(free||isSeaTile(t))){ e.x=nx; e.y=ny; } else v=0; }
  e.spd=v;
  e.fromX=e.x; e.fromY=e.y; e.moveT=0;
  return d;
}
// What it turns on. Wild: any unit of a player's — but not the boat bringing it a sheep it is ready for (seadragonOffering).
// Ridden: whatever is not on its rider's side, their buildings too. ONE rule — its jet, its fall, its targets, its orders.
function seadragonPrey(e,o){
  if(o===e||o.hp<=0||o.garrisonedIn||!isPlayerTeam(o.team)||isIndestructible(o))return false;
  if(e.rideLeft!==undefined)return !sameSide(o.team,e.team)&&(o.type==='building'||!isHarmlessAnimal(o));
  return o.type==='unit'&&!isHarmlessAnimal(o)&&!(o.offerTo===e.id&&tick>=(e.tameReadyAt||0));
}
// Where it goes for its prey: a unit, where it is; a building, the nearest point of its footprint.
function seadragonAim(e,t){
  if(t.type!=='building')return t;
  let b=BLDGS[t.btype], w=t.w||b.w, h=t.h||b.h;
  return {x:Math.max(t.x-0.5,Math.min(e.x,t.x+w-0.5)), y:Math.max(t.y-0.5,Math.min(e.y,t.y+h-0.5))};
}
// Its blow at (x, y): all its prey within r of it takes n of its hits. Entities in id order.
function seadragonBlow(e,x,y,r,n){
  for(let i=0;i<entities.length;i++){ let o=entities[i]; if(!seadragonPrey(e,o))continue;
    let p=seadragonAim({x,y},o), dx=p.x-x, dy=p.y-y; if(dx*dx+dy*dy<=r*r)for(let k=0;k<n&&o.hp>0;k++)damageEntity(e,o); }
}
// ---- Its ride: the dragon's, by sea ----
// A boat with a sheep aboard, SENT at it (offerTo: execUnitCommand), is its offering: come within SEADRAGON_FEED_R it
// takes sheep and boat both and is that player's for DRAGON_RIDE, under orders as the dragon is (flyTarget, or flyX /
// flyY). It goes straight where it is sent: in the sea while its way is sea — as wild: its leap, its body in the way,
// in reach of a boat — and ALOFT (e.air > 0: dragonAloft) while it is over land or land lies SEADRAGON_AHEAD before it,
// and SEADRAGON_AIR after: there its jet alone, only missiles reach it, its body shuts no sea. Its time up, or beaten
// down, it is gaia's again and goes home the same way (homing) to settle on its lair asleep; no offering taken for
// DRAGON_REST after. All of it hashed (js/determinism.js).
const SEADRAGON_AHEAD=4, SEADRAGON_AIR=T30(120);
const SEADRAGON_FEED_R=4;
function seadragonRidden(e){ return e.utype==='seadragon'&&e.rideLeft!==undefined; }
function seadragonOffering(e){
  for(let i=0;i<entities.length;i++){ let b=entities[i];
    if(b.offerTo!==e.id||!isCarrierBoat(b)||b.hp<=0||!isPlayerTeam(b.team)||dist(e,b)>SEADRAGON_FEED_R)continue;
    let s=null; for(const id of b.garrison||[]){ let u=entitiesById.get(id); if(u&&u.utype==='sheep'){ s=u; break; } }
    if(!s){ b.offerTo=undefined; continue; }
    if(tick>=(e.tameReadyAt||0))return {b,s};
    if(!window.__resim&&b.team===myTeam&&(((tick-e.id)%T30(150))+T30(150))%T30(150)<5&&typeof showMsg==='function')   // (once in T30(150): checked only every 5th tick)
      showMsg('The sea dragon is resting: it will take an offering in '+Math.ceil((e.tameReadyAt-tick)/TPS/GAME_SPEED)+'s');
    return null; }
  return null;
}
function seadragonTakeOffering(e,b,s){
  b.garrison=b.garrison.filter(id=>id!==s.id); b.offerTo=undefined;
  s.hp=0; dropFromSelection(s.id); entities=entities.filter(v=>v.id!==s.id); entitiesById.delete(s.id);   // eaten whole: no carcass
  const mine=b.team===myTeam&&selected.length>0&&selected.every(u=>u.id===b.id||u.offerTo===e.id);   // (viewer: only boats sent to it were in hand)
  e.team=b.team; e.rideLeft=DRAGON_RIDE; e.awake=true; e.calmSince=tick; e.leashCooling=false; e.target=null; e.flyTarget=undefined; e.flyX=e.x; e.flyY=e.y; clearUnitPath(e);
  // (the boat is the offering too: it goes down, and any others aboard with it — handleDeath, js/logic.js)
  b.hp=0; handleDeath(b,GAIA_TEAM);
  if(window.playSound)window.playSound('dragon',e.x,e.y);
  if(!window.__resim){
    if(typeof spawnParticles==='function')spawnParticles(b.x,b.y,'#f4f1e6',12,0.05,1.4);
    if(typeof showMsg==='function')showMsg(e.team===myTeam?'The sea dragon takes your offering: it is yours to command!':teamName(e.team)+' commands the sea dragon!');
    // (in the rider's hand at once: nothing, or only boats sent to it, was selected)
    if(e.team===myTeam&&(mine||!selected.length)){ selected=[e]; if(typeof updateUI==='function')updateUI(); }
  }
}
function seadragonEndRide(e){
  if(!window.__resim&&typeof showMsg==='function')showMsg('The sea dragon returns to its lair');
  e.possessed=false;   // (character mode lets go of it)
  e.team=GAIA_TEAM; e.rideLeft=undefined; e.homing=true; e.target=null; e.flyTarget=undefined; e.flyX=undefined; e.explicitAttack=false; clearUnitPath(e);
}
// Its body in the sea, for what it blocks (rebuildBlockGrid): awake, the tiles its head last swam through (e.body:
// x, y pairs, head first, SEADRAGON_BODY of them); asleep, its coil — the round of sea beside its head.
const SEADRAGON_PROWL=2.6, SEADRAGON_PROWL_PACE=0.55;
const SEADRAGON_RING=3, SEADRAGON_BODY=9, SEADRAGON_COIL=[-0.23,1.91,1.9];
function seadragonTrack(e){
  if(!e.awake||dragonAloft(e)){ e.body=null; return; }
  let x=Math.round(e.x), y=Math.round(e.y), b=e.body;
  if(e.leap>0&&SEADRAGON_LEAP-e.leap>=SEADRAGON_CROUCH)return;   // (in the air: only what of it is still in the sea)
  if(!b){ e.body=[x,y]; return; }
  if(b[0]===x&&b[1]===y)return;
  b.unshift(x,y); if(b.length>SEADRAGON_BODY*2)b.length=SEADRAGON_BODY*2;
}
function seadragonBodyTiles(e,fn){
  if(e.body){ for(let i=0;i<e.body.length;i+=2)fn(e.body[i],e.body[i+1]); return; }
  let c=simCos(e.faceAng||0), s=simSin(e.faceAng||0), cx=e.x+SEADRAGON_COIL[0]*c-SEADRAGON_COIL[1]*s, cy=e.y+SEADRAGON_COIL[0]*s+SEADRAGON_COIL[1]*c, r=SEADRAGON_COIL[2];
  for(let y=Math.ceil(cy-r);y<=cy+r;y++)for(let x=Math.ceil(cx-r);x<=cx+r;x++)if((x-cx)*(x-cx)+(y-cy)*(y-cy)<=r*r)fn(x,y);
  fn(Math.round(e.x),Math.round(e.y));
}
// Its fall throws the boats round it clear (SEADRAGON_SHOVE_R): each up to two tiles straight away, where the sea is open.
const SEADRAGON_SHOVE_R=3;
function seadragonShove(e,o){
  let dx=o.x-e.x, dy=o.y-e.y, l=Math.sqrt(dx*dx+dy*dy);
  if(l<1e-6){ dx=e.leapX-e.leapX0; dy=e.leapY-e.leapY0; l=Math.sqrt(dx*dx+dy*dy)||1; }
  for(let k=2;k>=1;k--){ let x=Math.round(o.x+dx/l*k), y=Math.round(o.y+dy/l*k), t=map[y]&&map[y][x];
    if(!t||!isSeaTile(t)||!walkable(x,y,o.id))continue;
    let goal=o.path.length?o.path[o.path.length-1]:null, fx=o.x, fy=o.y;
    o.x=x; o.y=y; o.fromX=x; o.fromY=y; o.moveT=0; o.path=[];
    if(goal)pathUnitToGoal(o,goal.x,goal.y);   // (still bound where it was going)
    unitThrown(o,fx,fy);   // (the views draw it flung there, not set down)
    return; }
}
function updateSeaDragonBehavior(e){
  if(e.utype!=='seadragon')return;
  seadragonThink(e); seadragonTrack(e);
}
// How far along its leap, by the part u of its flight run: it gathers pace under the sea over the first of it
// (SEADRAGON_LEAP_RUNUP), and is at its full pace as it breaks out — from still to that pace at once, its length was yanked.
const SEADRAGON_LEAP_RUNUP=0.2;
function seadragonLeapAlong(u){ const a=SEADRAGON_LEAP_RUNUP, k=1/(1-a/2); return u<a?k*u*u/(2*a):k*(u-a/2); }
function seadragonThink(e){
  if(e.homeX===undefined){e.homeX=e.x;e.homeY=e.y;}
  lairSighted(e);
  if(!e.awake&&e.hp<e.maxHp&&tick%DRAGON_REGEN===0)e.hp++;
  const ridden=e.rideLeft!==undefined; if(ridden)e.rideLeft--;
  if(ridden||e.homing){ let land=false; const c=simCos(e.faceAng||0), s=simSin(e.faceAng||0), n=(e.spd||0)>SEADRAGON_ACC?SEADRAGON_AHEAD:0;
    for(let k=0;k<=n&&!land;k++){ const y=Math.round(e.y+s*k), t=map[y]&&map[y][Math.round(e.x+c*k)]; land=!t||!isSeaTile(t); }
    if(land)e.air=SEADRAGON_AIR; else if(e.air>0)e.air--; }
  else e.air=0;
  // A leap, once begun, comes down (beaten out of the air it only falls: no blow).
  if(e.leap>0){
    let st=seadragonStep(), run=SEADRAGON_LEAP-e.leap+st, u=Math.max(0,(run-SEADRAGON_CROUCH)/(SEADRAGON_LEAP-SEADRAGON_CROUCH));
    if(u<SEADRAGON_LEAP_AIM){ let t=e.target?entitiesById.get(e.target):null, L=t&&t.hp>0&&!t.garrisonedIn?seadragonLeapSpot({x:e.leapX0,y:e.leapY0,homeX:e.homeX,homeY:e.homeY},t,e.rideLeft!==undefined):null;
      if(L){ e.leapX=L.x; e.leapY=L.y; } }
    seadragonSwim(e,e.leapX,e.leapY,1e9);   // (turning to it only, its way running off: it leaps from where that leaves it)
    if(u<=0){ e.leapX0=e.x; e.leapY0=e.y; }
    if(u>0){ const f=seadragonLeapAlong(u); e.x=e.leapX0+(e.leapX-e.leapX0)*f; e.y=e.leapY0+(e.leapY-e.leapY0)*f; }
    if((e.leap-=st)<=0){ e.leap=0; e.x=e.leapX; e.y=e.leapY; e.spd=SEADRAGON_SWIM; e.leapAt=tick+SEADRAGON_LEAP_REST; e.atkCooldown=Math.max(e.atkCooldown||0,T30(120));   // (its jet not before it has run out and come round)
      e.calmSince=tick;
      if(!e.spent){ if(window.playSound)window.playSound('dragon_slam',e.x,e.y);
        seadragonBlow(e,e.x,e.y,SEADRAGON_SLAM_R,SEADRAGON_SLAM);
        for(let i=0;i<entities.length;i++){ let o=entities[i]; if(o.type!=='unit'||!isNavalUnit(o)||!seadragonPrey(e,o))continue;
          let dx=o.x-e.x, dy=o.y-e.y; if(dx*dx+dy*dy<=SEADRAGON_SHOVE_R*SEADRAGON_SHOVE_R)seadragonShove(e,o); }
        e.body=null; } }
    e.fromX=e.x; e.fromY=e.y; e.moveT=0;
    return;
  }
  // (beaten down, it sleeps it off where it lies — unless it was ridden: then home first, over whatever lies between)
  if(e.spent){ if(e.hp>=e.maxHp)e.spent=false; else if(!e.homing){ e.target=null; e.jet=0; e.spd=0; return; } }
  const prey=o=>seadragonPrey(e,o);
  let hx=e.homeX, hy=e.homeY, far=Math.sqrt((e.x-hx)*(e.x-hx)+(e.y-hy)*(e.y-hy));
  // Home after its ride, deaf to everything: down onto its lair, asleep.
  if(e.homing){ e.awake=true; e.target=null;
    if(far>0.1)seadragonSwim(e,hx,hy,0,far>3?1:SEADRAGON_PROWL_PACE);
    else { e.x=hx; e.y=hy; e.fromX=hx; e.fromY=hy; e.moveT=0; e.spd=0; e.air=0; e.homing=false; e.awake=false; e.calmSince=tick; e.leashCooling=false; e.tameReadyAt=tick+DRAGON_REST; }
    return; }
  let hit=e.lastEnemyHitTick!==undefined&&tick-e.lastEnemyHitTick<3; // (hashed; lastHitTick is the minimap's)
  if(ridden){
    if(e.rideLeft<=0&&!(e.jet>0)){ seadragonEndRide(e); return; }
    { let warn=10*TPS*GAME_SPEED; if(!window.__resim&&e.team===myTeam&&typeof showMsg==='function'&&e.rideLeft===warn)showMsg('The sea dragon is yours for 10 more seconds'); }
    // Its orders, as the dragon's: straight from the player's command; a ground move the unit machinery hands it (Eye
    // View steering) is where to swim, and whatever target it hands it is dropped.
    if(e.path.length||(e.order&&e.order.kind==='move')){ let o=e.order&&e.order.kind==='move'?e.order:e.path[e.path.length-1];
      e.flyX=o.x; e.flyY=o.y; e.flyTarget=undefined; clearUnitPath(e); if(e.order)issueOrder(e,null); }
    let ft=e.flyTarget!==undefined?entitiesById.get(e.flyTarget):null;
    if(!(ft&&prey(ft))){ ft=null; if(e.flyTarget!==undefined){ e.flyTarget=undefined; e.flyX=e.x; e.flyY=e.y; } }
    // (on its own — not steered in character mode — and come to rest where it was sent: the nearest enemy unit its side sees)
    if(!ft&&!e.possessed&&!(e.jet>0)&&tick%5===e.id%5&&(e.spd||0)<=SEADRAGON_ACC){ ft=closestUnitNear(e,SEADRAGON_AGGRO_R,o=>prey(o)&&entityVisibleToTeam(o,e.team)); if(ft)e.flyTarget=ft.id; }
    e.target=ft?ft.id:null;
  } else {
    // A sheep brought it by boat is an offering — asleep or awake (the boat that brings it never wakes it).
    if(tick%5===e.id%5&&!(e.jet>0)){ let of=seadragonOffering(e); if(of){ seadragonTakeOffering(e,of.b,of.s); return; } }
    if(!e.awake){
      if(!hit&&!(tick%T30(10)===e.id%T30(10)&&closestUnitNear(e,SEADRAGON_WAKE_R,prey)))return; // still asleep
      e.awake=true; e.calmSince=tick; e.leashCooling=false;
      if(window.playSound)window.playSound('dragon',e.x,e.y);
    }
  }
  let t=e.target?entitiesById.get(e.target):null; if(e.target&&!t)e.target=null;
  const tp=t?seadragonAim(e,t):null;
  // Its jet, once begun, runs its course: the water follows its prey, the sea dragon holds still.
  if(e.jet>0){
    if(t&&t.hp>0&&!t.garrisonedIn){ let dx=tp.x-e.x, dy=tp.y-e.y, d=Math.sqrt(dx*dx+dy*dy), k=d>SEADRAGON_JET_REACH?SEADRAGON_JET_REACH/d:1; e.jetX=e.x+dx*k; e.jetY=e.y+dy*k; }
    seadragonSwim(e,e.jetX,e.jetY,1e9);   // (turning with it only)
    // (a blow each SEADRAGON_BLOW of its count: on the tick the count passes it)
    let st=seadragonStep(), run=SEADRAGON_JET-e.jet, since=run-SEADRAGON_WIND;
    if(since>=0&&since-Math.floor(since/SEADRAGON_BLOW)*SEADRAGON_BLOW<st)seadragonBlow(e,e.jetX,e.jetY,SEADRAGON_SPLASH,1);
    if((e.jet-=st)<=0){ e.jet=0; e.atkCooldown=UNITS.seadragon.rof; }
    e.calmSince=tick;
    return;
  }
  // Its leap carries it on: it comes down swimming and runs out ahead through the sea (SEADRAGON_RUNOUT; no further than
  // its leash) before it turns to anything else — stopped dead where it came down, the length of it still in the air
  // piled in on its head.
  { let out=e.leapAt?tick-(e.leapAt-SEADRAGON_LEAP_REST):SEADRAGON_RUNOUT;
    if(out<SEADRAGON_RUNOUT&&(ridden||far+1<SEADRAGON_LEASH)){ let dx=e.leapX-e.leapX0, dy=e.leapY-e.leapY0, l=Math.sqrt(dx*dx+dy*dy)||1, px=e.x, py=e.y;
      seadragonSwim(e,e.x+dx/l*4,e.y+dy/l*4,0);
      if(e.x!==px||e.y!==py)return; } }   // (land ahead: on with its fight)
  if(t){
    // (given up: its prey gone, out of the sea's reach for too long, or the chase run too far from its lair)
    // (its leash counts the way on it: it turns back in time to stop inside it)
    // (ridden, it keeps at what it was sent at: its rider calls it off)
    if(!ridden&&(t.hp<=0||t.garrisonedIn||dist(e,t)>12||far+(e.spd||0)*(e.spd||0)/(2*SEADRAGON_ACC)>SEADRAGON_LEASH||tick-e.calmSince>SEADRAGON_GIVE_UP)){
      let next=(t.hp<=0||t.garrisonedIn)&&far<=SEADRAGON_LEASH?closestUnitNear(e,SEADRAGON_AGGRO_R,prey):null;
      e.target=next?next.id:null; if(!next)e.leashCooling=true; else e.calmSince=tick;
    } else {
      // Its fight: it swims a ring round its prey (SEADRAGON_RING; e.circ which way — turned back where land stops it), its
      // body closing the sea behind it; an attack ready, it turns in on it — its leap whenever that is ready, then its jet.
      let d=dist(e,tp), off=simAtan2(tp.y-e.y,tp.x-e.x)-(e.faceAng||0), jetReady=e.atkCooldown<=0, leapReady=!dragonAloft(e)&&tick>=(e.leapAt||0);   // (aloft it has no sea to leap from: its jet alone)
      if((!jetReady||d<SEADRAGON_JET_MIN)&&!(leapReady&&d>=SEADRAGON_LEAP_MIN)&&d<=SEADRAGON_JET_R+0.5){
        let th=simAtan2(e.y-tp.y,e.x-tp.x)+(e.circ||(e.circ=1))*0.7, rx=tp.x+simCos(th)*SEADRAGON_RING, ry=tp.y+simSin(th)*SEADRAGON_RING, px=e.x, py=e.y;
        let headed=simCos(simAtan2(ry-e.y,rx-e.x)-(e.faceAng||0))>0.3;
        seadragonSwim(e,rx,ry,0);
        if(headed&&e.x===px&&e.y===py)e.circ=-e.circ;   // (headed along it and not moved: land ahead)
        return; }
      if(leapReady&&simCos(off)>=0.8){ let L=seadragonLeapSpot(e,t,ridden);
        if(L){ e.leap=SEADRAGON_LEAP; e.leapX0=e.x; e.leapY0=e.y; e.leapX=L.x; e.leapY=L.y; e.calmSince=tick; if(window.playSound)window.playSound('dragon',e.x,e.y); return; } }
      seadragonSwim(e,tp.x,tp.y,d>SEADRAGON_JET_R-0.5?SEADRAGON_JET_R-1:1e9);
      if(jetReady&&d<=SEADRAGON_JET_R&&simCos(off)>=SEADRAGON_JET_COS){ e.jet=SEADRAGON_JET; e.jetX=tp.x; e.jetY=tp.y; e.breathTick=tick; e.calmSince=tick; if(window.playSound)window.playSound('dragon',e.x,e.y); }
    }
    return;
  }
  if(ridden){ seadragonSwim(e,e.flyX,e.flyY,0); return; }
  if(e.leashCooling&&far<3)e.leashCooling=false;
  if(!e.leashCooling&&(hit||tick%T30(10)===e.id%T30(10))){
    let next=closestUnitNear(e,hit?11:SEADRAGON_AGGRO_R,prey);
    if(next){ e.target=next.id; e.calmSince=tick; return; }
  }
  // Nothing left to fight: it prowls a slow ring round its lair (SEADRAGON_PROWL; e.circ which way, turned back where land
  // stops it) — never stopped dead where its last blow fell — and after a quiet while there, back to the middle of its coil, asleep.
  if(far>SEADRAGON_PROWL+2)e.calmSince=tick;   // (the quiet while is counted at its lair)
  if(tick-e.calmSince<=DRAGON_SLEEP_AFTER){
    let th=simAtan2(e.y-hy,e.x-hx)+(e.circ||(e.circ=1))*0.7, rx=hx+simCos(th)*SEADRAGON_PROWL, ry=hy+simSin(th)*SEADRAGON_PROWL, px=e.x, py=e.y;
    let headed=simCos(simAtan2(ry-e.y,rx-e.x)-(e.faceAng||0))>0.3;
    seadragonSwim(e,rx,ry,0,far>SEADRAGON_PROWL+2?1:SEADRAGON_PROWL_PACE);
    if(headed&&e.x===px&&e.y===py)e.circ=-e.circ;
  // (swum right in: it slows as it comes, and is laid on its lair from a step off — from further, it was a lurch at the last)
  } else if(far>0.1)seadragonSwim(e,hx,hy,0,SEADRAGON_PROWL_PACE); else { e.x=hx; e.y=hy; e.fromX=hx; e.fromY=hy; e.moveT=0; e.spd=0; e.awake=false; }
}
function dragonScatter(u,d){
  let dx=u.x-d.x, dy=u.y-d.y, l=Math.sqrt(dx*dx+dy*dy)||1;
  let sp=findSpawnTile(Math.round(u.x+dx/l*7),Math.round(u.y+dy/l*7),4); if(!sp)return;
  if(u.utype==='villager'){ u.task=null; u.buildTarget=null; clearGatherTarget(u); }
  dropTarget(u); pathUnitTo(u,sp.x,sp.y);
  u.retreatUntil=tick+T30(120);
}
// Its heading (faceAng, hashed) turns toward `a` at `rate` a tick at most (DRAGON_TURN walking, DRAGON_TURN_STAND
// pivoting where it stands): huge, and slow to come round.
function dragonTurn(e,a,rate=DRAGON_TURN){
  if(e.faceAng===undefined){ e.faceAng=a; return; }
  let off=a-e.faceAng; off=simAtan2(simSin(off),simCos(off));
  e.faceAng+=Math.max(-rate,Math.min(rate,off)); e.faceAng=simAtan2(simSin(e.faceAng),simCos(e.faceAng));
}
// Fire in a cone along its heading: every player unit and building within reach and angle takes the dragon's hit
// (buildings its bonus). Entities in id order — the order damage lands in is part of the sim. dry: only whether
// anything is in the fire (nothing burnt, nothing shown).
// Aloft its fire comes DOWN at a slant: onto the ground DRAGON_STRAFE ahead of it (3.4: its jaws are ~1.4 ahead and ~2
// up — about 45°), where the renderers pour the flame (both read it). It burns EVERYTHING along the jet's last
// stretch and its splash: within DRAGON_STRAFE_R of the line from DRAGON_STRAFE_FROM to DRAGON_STRAFE_TO ahead (three
// circles along it; a building: its nearest edge) — not what is under its belly or beside it. Entities in id order.
const DRAGON_STRAFE=3.4, DRAGON_STRAFE_FROM=2.2, DRAGON_STRAFE_TO=4.2, DRAGON_STRAFE_R=1.3;
// Where the renderers aim the jet (viewer-side): {s: how far ahead, h: how high}. The ground DRAGON_STRAFE ahead —
// or, sent at a building, into its walls: a flatter jet AT it, not down in front of it.
const DRAGON_AIM_WALL={s:DRAGON_STRAFE+0.9, h:1.2}, DRAGON_AIM_GROUND={s:DRAGON_STRAFE, h:0};
// Aloft with a target, it AIMS: the jet swings off its nose onto the target itself (a building: its nearest edge) —
// anywhere from DRAGON_AIM_MIN to DRAGON_AIM_MAX off and within DRAGON_AIM_COS of its heading — and stays on it as
// either moves. [dx, dy, d] from the dragon, or null (nothing to aim at: the ground ahead). Det-trig only: the sim and the viewers both call it.
const DRAGON_AIM_MIN=1.2, DRAGON_AIM_MAX=5.4, DRAGON_AIM_COS=0.5;
function dragonAimAt(e){
  let t=e.flyTarget!==undefined&&e.rideLeft!==undefined?entitiesById.get(e.flyTarget):null; if(!t||!dragonBurns(e,t))return null;
  let dx=t.x-e.x, dy=t.y-e.y;
  if(t.type==='building'){ let b=BLDGS[t.btype], w=t.w||b.w, h=t.h||b.h; dx=Math.max(t.x-0.5,Math.min(e.x,t.x+w-0.5))-e.x; dy=Math.max(t.y-0.5,Math.min(e.y,t.y+h-0.5))-e.y; }
  let d=Math.sqrt(dx*dx+dy*dy); if(d<DRAGON_AIM_MIN||d>DRAGON_AIM_MAX)return null;
  if((dx*simCos(e.faceAng||0)+dy*simSin(e.faceAng||0))/d<DRAGON_AIM_COS)return null;
  return [dx,dy,d];
}
function dragonFireAim(e){ let t=e.flyTarget!==undefined?entitiesById.get(e.flyTarget):null, wall=t&&t.type==='building'&&t.hp>0, A=wall?DRAGON_AIM_WALL:DRAGON_AIM_GROUND, at=dragonAimAt(e);
  return at?{s:at[2]+(wall?0.9:0), h:A.h, dx:at[0]/at[2], dy:at[1]/at[2]}:A; }
// …and on the ground (viewer-side): on its prey, as it moves — gone, on where it stood.
function dragonGroundAim(e){ if(e.breathX===undefined||dragonAloft(e))return null; let t=e.target?entitiesById.get(e.target):null, x=e.breathX, y=e.breathY, h=0.25;
  if(t&&t.hp>0&&!t.garrisonedIn){ x=t.x; y=t.y; if(t.type==='building'){ let b=BLDGS[t.btype]; x=Math.max(t.x-0.5,Math.min(e.x,t.x+(t.w||b.w)-0.5)); y=Math.max(t.y-0.5,Math.min(e.y,t.y+(t.h||b.h)-0.5)); h=0.6; } }
  let dx=x-e.x, dy=y-e.y, d=Math.sqrt(dx*dx+dy*dy)||1e-6; return {s:Math.max(1.35,Math.min(DRAGON_BREATH_FAR+0.3,d)), h, dx:dx/d, dy:dy/d}; }
function dragonStrafe(e,fx,fy,dry){
  // (aimed: the same three circles, laid along the line to the target and ending on it)
  let at=dragonAimAt(e), r0=DRAGON_STRAFE_FROM, r1=DRAGON_STRAFE_TO;
  if(at){ fx=at[0]/at[2]; fy=at[1]/at[2]; r1=at[2]; r0=Math.max(0.6,r1-(DRAGON_STRAFE_TO-DRAGON_STRAFE_FROM)); }
  for(let i=0;i<entities.length;i++){
    let o=entities[i];
    if(!dragonBurns(e,o))continue;
    let b=o.type==='building'?BLDGS[o.btype]:null, w=b?(o.w||b.w):0, h=b?(o.h||b.h):0, hit=false;
    for(let k=0;k<3&&!hit;k++){ let r=r0+(r1-r0)*k/2, cx=e.x+fx*r, cy=e.y+fy*r;
      let ox=b?Math.max(o.x-0.5,Math.min(cx,o.x+w-0.5)):o.x, oy=b?Math.max(o.y-0.5,Math.min(cy,o.y+h-0.5)):o.y, dx=ox-cx, dy=oy-cy;
      hit=dx*dx+dy*dy<=DRAGON_STRAFE_R*DRAGON_STRAFE_R; }
    if(!hit)continue;
    if(dry)return true;
    damageEntity(e,o);
  }
  return false;
}
function dragonBreath(e,dry){
  let fx=simCos(e.faceAng), fy=simSin(e.faceAng);
  if(!dry){ let t=e.target?entitiesById.get(e.target):null; e.breathTick=tick; e.breathX=t?t.x:e.x+fx*DRAGON_BREATH_R; e.breathY=t?t.y:e.y+fy*DRAGON_BREATH_R; } // (the renderers' flame; the sim never reads them)
  if(dragonAloft(e)){ let hit=dragonStrafe(e,fx,fy,dry); if(dry)return hit; if(window.playSound)window.playSound('fire',e.x,e.y); return false; }
  for(let i=0;i<entities.length;i++){
    let o=entities[i];
    if(o===e||o.hp<=0||o.garrisonedIn||!isPlayerTeam(o.team)||sameSide(o.team,e.team))continue;   // (ridden: not its rider's side)
    if(o.type==='unit'&&isHarmlessAnimal(o))continue;
    let ox, oy, d;
    if(o.type==='building'){ let b=BLDGS[o.btype], w=o.w||b.w, h=o.h||b.h;
      ox=Math.max(o.x-0.5,Math.min(e.x,o.x+w-0.5)); oy=Math.max(o.y-0.5,Math.min(e.y,o.y+h-0.5)); }
    else if(o.type==='unit'){ ox=o.x; oy=o.y; } else continue;
    let dx=ox-e.x, dy=oy-e.y; d=Math.sqrt(dx*dx+dy*dy);
    if(d>(o.id===e.target?DRAGON_BREATH_FAR:DRAGON_BREATH_R))continue;
    if(d>0.6&&(dx*fx+dy*fy)/d<DRAGON_BREATH_COS)continue;
    if(dry)return true;
    damageEntity(e,o);
  }
  if(dry)return false;
  if(window.playSound)window.playSound('fire',e.x,e.y);
}
