// ---- MAP GENERATION ----
function genMap(){
  map=[];
  for(let y=0;y<MAP;y++){map[y]=[];for(let x=0;x<MAP;x++){
    map[y][x]={t:TERRAIN.GRASS,res:0,occupied:null};
  }}

  // Scenario loader (js/scenario.js) wants a blank, deterministic grass base —
  // it places its own terrain/resources — so skip all procedural generation.
  elevSpec=null;   // (and flat ground: js/core.js)
  if(window.__scenarioMode) return;
  // this match's hills (viewer-only: ensureElevation). __noHills: the test pages' flat ground (they click at flat-map points)
  elevSpec=window.__noHills?null:{seed:matchSeed, flats:STARTS.map(s=>[s.x+2,s.y+2])};

  let starts=STARTS.map(s=>({team:s.team,x:s.x,y:s.y,cx:s.x+1,cy:s.y+1}));
  // Resource distances below were tuned for the original 60x60 map; scale them
  // so larger maps spread bases/resources out instead of leaving empty grass.
  let scale=(MAP-2*COAST_BELT)/60;   // (the land's size: the belt round it is sea)
  // 5+ starts sit on a ring (setMapSize): kits stay medium-map tight so neighbours' kits never collide.
  let ringLayout=starts.length>4, kitScale=ringLayout?Math.min(scale,1.5):scale;

  function randFloat(min,max){return simRandom()*(max-min)+min;}
  function inBounds(x,y,margin=0){return x>=margin&&x<MAP-margin&&y>=margin&&y<MAP-margin;}
  function distXY(ax,ay,bx,by){return Math.sqrt((ax-bx)*(ax-bx)+(ay-by)*(ay-by));}
  function polar(angle,dist){return{x:Math.round(simCos(angle)*dist),y:Math.round(simSin(angle)*dist)};}
  function clearArea(cx,cy,r){
    for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
      let x=cx+dx,y=cy+dy;
      if(inBounds(x,y)&&dx*dx+dy*dy<=r*r)map[y][x]={t:TERRAIN.GRASS,res:0,occupied:null};
    }
  }
  function clearForestArea(cx,cy,r){
    for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
      let x=cx+dx,y=cy+dy;
      if(inBounds(x,y)&&dx*dx+dy*dy<=r*r&&map[y][x].t===TERRAIN.FOREST)map[y][x]={t:TERRAIN.GRASS,res:0,occupied:null};
    }
  }
  function protectedBase(x,y){
    return starts.some(s=>distXY(x,y,s.cx,s.cy)<4.2);
  }
  function clearForResource(cx,cy,r,minStartDist){
    if(!inBounds(cx,cy,r+1))return false;
    for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
      let x=cx+dx,y=cy+dy;
      if(dx*dx+dy*dy>r*r)continue;
      if(!inBounds(x,y,1)||map[y][x].t!==TERRAIN.GRASS)return false;
      if(minStartDist&&starts.some(s=>distXY(x,y,s.cx,s.cy)<minStartDist))return false;
    }
    return true;
  }
  function findClearSpot(cx,cy,r,minStartDist,search=5){
    cx=Math.round(cx);cy=Math.round(cy);
    for(let d=0;d<=search;d++){
      for(let dy=-d;dy<=d;dy++)for(let dx=-d;dx<=d;dx++){
        if(Math.abs(dx)!==d&&Math.abs(dy)!==d)continue;
        let x=cx+dx,y=cy+dy;
        if(clearForResource(x,y,r,minStartDist))return{x,y};
      }
    }
    return null;
  }
  function hasTerrainNear(x,y,terrains,r){
    for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
      if(dx*dx+dy*dy>r*r)continue;
      let nx=x+dx,ny=y+dy;
      if(inBounds(nx,ny)&&terrains.includes(map[ny][nx].t))return true;
    }
    return false;
  }
  function resourceBuffer(x,y,r=2){
    return hasTerrainNear(x,y,[TERRAIN.GOLD,TERRAIN.STONE,TERRAIN.BERRIES],r);
  }
  function compactOffsets(count){
    let shapes={
      3:[[[0,0],[1,0],[0,1]],[[0,0],[-1,0],[0,1]],[[0,0],[1,0],[0,-1]],[[0,0],[-1,0],[0,-1]]],
      4:[[[0,0],[1,0],[0,1],[1,1]],[[0,0],[-1,0],[0,1],[-1,1]],[[0,0],[1,0],[0,-1],[1,-1]],[[0,0],[-1,0],[0,-1],[-1,-1]]],
      5:[[[0,0],[1,0],[-1,0],[0,1],[0,-1]],[[0,0],[1,0],[0,1],[1,1],[-1,0]],[[0,0],[-1,0],[0,1],[-1,1],[1,0]]],
      7:[[[0,0],[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1]],[[0,0],[1,0],[-1,0],[0,1],[0,-1],[1,-1],[-1,1]],[[0,0],[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1]]]
    };
    let shape=(shapes[count]||shapes[5])[simRandInt(0,(shapes[count]||shapes[5]).length-1)];
    return shape.concat([[2,0],[-2,0],[0,2],[0,-2],[2,1],[1,2],[-1,2],[-2,1],[2,-1],[1,-2],[-1,-2],[-2,-1]]);
  }
  function placePatch(terrain,cx,cy,count,resAmt,clearRadius,minStartDist,search=5){
    let spot=findClearSpot(cx,cy,clearRadius,minStartDist,search);
    if(!spot)return[];
    clearArea(spot.x,spot.y,clearRadius);
    let placed=[];
    function tryPlace(dx,dy){
      if(placed.length>=count)return;
      let x=spot.x+dx,y=spot.y+dy;
      if(inBounds(x,y,1)&&map[y][x].t===TERRAIN.GRASS&&!protectedBase(x,y)){
        map[y][x]={t:terrain,res:resAmt,occupied:null};
        placed.push({x,y});
      }
    }
    compactOffsets(count).forEach(([dx,dy])=>tryPlace(dx,dy));
    for(let r=1;placed.length<count&&r<=clearRadius+4;r++){
      for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
        if(Math.abs(dx)!==r&&Math.abs(dy)!==r)continue;
        tryPlace(dx,dy);
      }
    }
    return placed;
  }
  function placeBerries(cx,cy){
    let spot=findClearSpot(cx,cy,2,4);
    if(!spot)return[];
    clearArea(spot.x,spot.y,2);
    // AoE2 Arabia: 6 bushes in an organic clump. Grow the patch by
    // repeatedly sprouting a bush adjacent to a random existing one, so
    // every game's clump has a different — but always contiguous — shape,
    // instead of the same stamped rectangle.
    let placed=[{x:spot.x,y:spot.y}];
    map[spot.y][spot.x]={t:TERRAIN.BERRIES,res:125,occupied:null}; // AoE2: 125 food per bush
    let guard=0;
    while(placed.length<6&&guard++<80){
      let base=placed[simRandInt(0,placed.length-1)];
      let dx=simRandInt(-1,1),dy=simRandInt(-1,1);
      if(!dx&&!dy)continue;
      let x=base.x+dx,y=base.y+dy;
      if(!inBounds(x,y,1)||map[y][x].t!==TERRAIN.GRASS||protectedBase(x,y))continue;
      map[y][x]={t:TERRAIN.BERRIES,res:125,occupied:null};
      placed.push({x,y});
    }
    return placed;
  }
  function placeForestLine(cx,cy,angle,len,wid){
    let spot=findClearSpot(cx,cy,2,5,4);
    if(!spot)return 0;
    let placed=0;
    let r = Math.ceil(Math.sqrt(len*len + wid*wid)) + 1;
    let cos = simCos(angle);
    let sin = simSin(angle);
    for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
      let x = spot.x + dx;
      let y = spot.y + dy;
      // margin 0 (not 1): trees may occupy the outermost tile ring. With a
      // 1-tile margin every "map-edge" forest secretly left a walkable
      // corridor along the border that units could file through — edge
      // forests should genuinely seal the map edge.
      if(!inBounds(x,y,0))continue;
      
      // Project grid offsets back to local rotated coordinates (l, w)
      let l = dx * cos + dy * sin;
      let w = -dx * sin + dy * cos;
      
      // Match rectangle boundaries (with 0.3 tile rounding buffer)
      if(Math.abs(l) <= len + 0.3 && Math.abs(w) <= wid + 0.3){
        let edge = Math.abs(l) > len - 0.7 || Math.abs(w) > wid - 0.7;
        let edgeFalloff = edge ? 0.85 : 1.0;
        
        if(!protectedBase(x,y) && !resourceBuffer(x,y,2) && map[y][x].t===TERRAIN.GRASS && simRandom()<edgeFalloff){
          map[y][x]={t:TERRAIN.FOREST,res:100,occupied:null}; // AoE2: 100 wood per tree
          placed++;
        }
      }
    }
    return placed;
  }
  function placeMirrored(offset,placeFn){
    placeFn(starts[0].cx+offset.x,starts[0].cy+offset.y);
    placeFn(starts[1].cx-offset.x,starts[1].cy-offset.y);
  }
  function placeMirroredForest(angle,dist,len,wid){
    let offset=polar(angle,dist);
    placeMirrored(offset,(x,y)=>placeForestLine(x,y,angle+Math.PI/2,len,wid));
  }
  // The sea round the island: every tile within the coast's depth of the map's edge is WATER — first, so nothing is
  // placed in it. The depth wanders along each side (a slow swell and a quick ripple, eased between knots: no trig),
  // the corners rounded; point-symmetric about the centre as the mirrored kits are (a fair coast). Sim RNG: map state.
  function carveCoast(){
    const B=COAST_BELT; if(!B)return;
    const knots=(step,amp)=>{ let k=[]; for(let i=0;i<=Math.ceil(MAP/step)+1;i++)k.push((simRandom()*2-1)*amp); return a=>{
      let f=a/step, i=Math.floor(f), t=f-i; t=t*t*(3-2*t); return k[i]+(k[i+1]-k[i])*t; }; };
    const side=()=>{ const slow=knots(13,1.8), quick=knots(5,0.45); return a=>B+slow(a)+quick(a); };
    const N=side(), Wd=side(), RC=B+9;
    const S=a=>N(MAP-1-a), E=a=>Wd(MAP-1-a);
    for(let y=0;y<MAP;y++)for(let x=0;x<MAP;x++){
      let ex=Math.min(x,MAP-1-x), ey=Math.min(y,MAP-1-y), corner=ex<RC&&ey<RC;
      // (round a corner: the distance in from a circle's rim, its depth eased between the two sides')
      let d=corner?RC-Math.sqrt((RC-ex)*(RC-ex)+(RC-ey)*(RC-ey)):Math.min(ex,ey);
      let dNS=y<MAP/2?N(x):S(x), dWE=x<MAP/2?Wd(y):E(y);
      let w=corner?Math.max(0,Math.min(1,0.5+(ex-ey)/(2*RC))):ey<=ex?1:0;
      if(d+0.5<w*dNS+(1-w)*dWE)map[y][x]={t:TERRAIN.WATER,res:0,occupied:null};
    }
  }

  // Islands (the match's Water option: window.mapIslands, read here only — the map is the state): round islands in an
  // open sea, not land cut by channels. A home island about each town (its middle drawn a little toward the map's, off
  // the corner), a neutral one in each corner nobody starts in (four players or fewer), and one in the middle, the
  // dragon's — each as big as leaves ISLE_SEA of water to its neighbours. A tile is land inside its island's rim, the
  // rim wandering by a smooth noise (point-mirrored, as the coast) and never nearer another island than ISLE_SEA.
  function carveIslands(){
    const c=(MAP-1)/2, land=MAP-2*COAST_BELT, far=(a,b)=>Math.sqrt((a.x-b.x)*(a.x-b.x)+(a.y-b.y)*(a.y-b.y));
    const inward=(x,y,k)=>{ const d=Math.sqrt((c-x)*(c-x)+(c-y)*(c-y))||1; return {x:x+(c-x)/d*k,y:y+(c-y)/d*k}; };
    const homes=starts.map(s=>({...inward(s.cx,s.cy,ISLE_INWARD*scale),r:0}));
    let near=Infinity; for(let i=0;i<homes.length;i++)for(let j=i+1;j<homes.length;j++)near=Math.min(near,far(homes[i],homes[j]));
    let rHome=Math.min(ISLE_HOME*land+2,(near-ISLE_SEA)/2);
    // (room kept for the middle island, where a home island can spare it — a small map can't)
    { const spare=far(homes[0],{x:c,y:c})-ISLE_SEA-ISLE_MID; if(spare>=ISLE_HOME_LEAST*land+2)rHome=Math.min(rHome,spare); }
    homes.forEach(h=>{h.r=rHome;});
    const sites=homes.slice();
    // (as large as its neighbours leave it; too small to be worth the name, none)
    const add=(x,y,cap)=>{ let r=cap; for(const s of sites)r=Math.min(r,far(s,{x,y})-s.r-ISLE_SEA); if(r>=ISLE_MIN)sites.push({x,y,r}); };
    if(!ringLayout){ const q=COAST_BELT+13;   // (a start's own inset: core.js setMapSize)
      for(const [x,y] of [[q,q],[MAP-1-q,q],[q,MAP-1-q],[MAP-1-q,MAP-1-q]]){ const p=inward(x,y,ISLE_INWARD*scale);
        if(homes.every(h=>far(h,p)>h.r))add(p.x,p.y,rHome*0.85); } }
    // (the middle: an island — or, with the map's great beast, open sea for the sea dragon's lair. The Dragon option is a
    // match-start setting every peer shares: placeDragonLair, js/init.js)
    if(window.dragonDisabled)add(c,c,ISLE_HOME*land);
    const step=11, n=Math.ceil(MAP/step)+2, k=[]; for(let i=0;i<n*n;i++)k.push(simRandom()*2-1);
    const ease=t=>t*t*(3-2*t);
    const noise=(x,y)=>{ const fx=x/step, fy=y/step, ix=Math.floor(fx), iy=Math.floor(fy), tx=ease(fx-ix), ty=ease(fy-iy);
      const a=k[ix+iy*n], b=k[ix+1+iy*n], d=k[ix+(iy+1)*n], e=k[ix+1+(iy+1)*n]; return (a+(b-a)*tx)*(1-ty)+(d+(e-d)*tx)*ty; };
    for(let y=0;y<MAP;y++)for(let x=0;x<MAP;x++){
      const w=1+(noise(x,y)+noise(MAP-1-x,MAP-1-y))*ISLE_WANDER;
      let in1=-Infinity,in2=-Infinity;   // (how deep inside the nearest rim, and the next nearest)
      for(const s of sites){ const v=s.r*w-Math.sqrt((x-s.x)*(x-s.x)+(y-s.y)*(y-s.y)); if(v>in1){in2=in1;in1=v;} else if(v>in2)in2=v; }
      if(in1<0||in2>-ISLE_SEA)map[y][x]={t:TERRAIN.WATER,res:0,occupied:null}; }
  }

  carveCoast();
  if(window.mapIslands&&COAST_BELT)carveIslands();
  starts.forEach(s=>clearArea(s.cx,s.cy,6));

  // Per-base resource kits. TWO starts: one laid and mirrored through the centre (a fair 1v1); more starts get the same
  // kit composition placed per base, oriented toward the map center (where the enemy/contested ground is).
  let placeStraggler=(x,y)=>{
    x=Math.round(x);y=Math.round(y);
    if(inBounds(x,y,1)&&!resourceBuffer(x,y,2)&&map[y][x].t===TERRAIN.GRASS)map[y][x]={t:TERRAIN.FOREST,res:100,occupied:null};
  };
  if(starts.length===2){
    let baseAngle=simAtan2(starts[1].cy-starts[0].cy,starts[1].cx-starts[0].cx);
    let baseSide=simRandom()<0.5?-1:1;

    // Berries sit a real walk away from the TC (AoE2 Arabia: ~10 tiles at full
    // scale) so building the Mill next to them is an actual decision.
    // Distance bands vary game to game (AoE2 Arabia: berries ~6-8, gold ~7-9
    // tiles out) so the walk to each resource is part of the map roll too,
    // not just the angle.
    let berriesOffset=polar(baseAngle+baseSide*1.0+randFloat(-0.25,0.25),randFloat(5.8,7.5)*scale);
    placeMirrored(berriesOffset,placeBerries);

    let mainGoldOffset=polar(baseAngle+randFloat(-0.35,0.35),randFloat(7.3,9)*scale);
    placeMirrored(mainGoldOffset,(x,y)=>placePatch(TERRAIN.GOLD,x,y,7,800,3,4*scale,6));

    let mainStoneOffset=polar(baseAngle-baseSide*1.45+randFloat(-0.25,0.25),8*scale);
    placeMirrored(mainStoneOffset,(x,y)=>placePatch(TERRAIN.STONE,x,y,5,350,3,4*scale,6)); // AoE2: main stone is 5 tiles

    let secondGoldOffset=polar(baseAngle+Math.PI+baseSide*0.65+randFloat(-0.25,0.25),12*scale);
    placeMirrored(secondGoldOffset,(x,y)=>placePatch(TERRAIN.GOLD,x,y,4,800,3,8*scale,3));

    let secondStoneOffset=polar(baseAngle+Math.PI-baseSide*0.8+randFloat(-0.25,0.25),11*scale);
    placeMirrored(secondStoneOffset,(x,y)=>placePatch(TERRAIN.STONE,x,y,4,350,2,8*scale,3)); // AoE2: secondary stone is 4 tiles

    placeMirroredForest(baseAngle+Math.PI+randFloat(-0.35,0.35),8*scale,5,2);
    placeMirroredForest(baseAngle+baseSide*1.7+randFloat(-0.25,0.25),9*scale,5,2);
    placeMirroredForest(baseAngle-baseSide*1.25+randFloat(-0.25,0.25),11*scale,6,2);

    // Straggler trees: lone trees hugging the TC (AoE2 puts 2-3 within a few
    // tiles) — early wood without committing to a lumber camp. Fixed distance,
    // NOT scaled: stragglers belong at the base on every map size.
    [baseAngle+Math.PI-0.7,baseAngle+Math.PI+0.5,baseAngle+baseSide*2.2].forEach(a=>{
      let offset=polar(a+randFloat(-0.15,0.15),4);
      placeMirrored(offset,placeStraggler);
    });
  } else {
    // Per-start orientation: angle toward map center (contested ground) and
    // an independent left/right lean per base. Fixed iteration order —
    // step-major, start-minor — keeps the draw sequence deterministic.
    let sAngle=starts.map(s=>simAtan2(MAP/2-s.cy,MAP/2-s.cx));
    let sSide=starts.map(()=>simRandom()<0.5?-1:1);
    // Clamp targets into the map: a corner base's kit angle can point a
    // patch off the edge (the mirrored 2-start layout never could), and
    // findClearSpot's local search can't recover from an out-of-bounds
    // center — the patch would silently vanish.
    let atStart=(i,offset,fn)=>fn(
      Math.max(3+COAST_BELT,Math.min(MAP-4-COAST_BELT,starts[i].cx+offset.x)),
      Math.max(3+COAST_BELT,Math.min(MAP-4-COAST_BELT,starts[i].cy+offset.y)));
    let eachStart=fn=>{for(let i=0;i<starts.length;i++)fn(i,sAngle[i],sSide[i]);};

    eachStart((i,ang,side)=>atStart(i,polar(ang+side*1.0+randFloat(-0.25,0.25),randFloat(5.8,7.5)*kitScale),placeBerries));
    eachStart((i,ang,side)=>atStart(i,polar(ang+randFloat(-0.35,0.35),randFloat(7.3,9)*kitScale),(x,y)=>placePatch(TERRAIN.GOLD,x,y,7,800,3,4*kitScale,6)));
    eachStart((i,ang,side)=>atStart(i,polar(ang-side*1.45+randFloat(-0.25,0.25),8*kitScale),(x,y)=>placePatch(TERRAIN.STONE,x,y,5,350,3,4*kitScale,6)));
    eachStart((i,ang,side)=>atStart(i,polar(ang+Math.PI+side*0.65+randFloat(-0.25,0.25),12*kitScale),(x,y)=>placePatch(TERRAIN.GOLD,x,y,4,800,3,8*kitScale,3)));
    eachStart((i,ang,side)=>atStart(i,polar(ang+Math.PI-side*0.8+randFloat(-0.25,0.25),11*kitScale),(x,y)=>placePatch(TERRAIN.STONE,x,y,4,350,2,8*kitScale,3)));
    [[Math.PI,0,8],[0,1.7,9],[0,-1.25,11]].forEach(([flip,lean,dist])=>{
      eachStart((i,ang,side)=>{
        let a=ang+flip+side*lean+randFloat(-0.25,0.25);
        atStart(i,polar(a,dist*kitScale),(x,y)=>placeForestLine(x,y,a+Math.PI/2,dist===11?6:5,2));
      });
    });
    [[Math.PI,-0.7],[Math.PI,0.5],[0,2.2]].forEach(([flip,lean])=>{
      eachStart((i,ang,side)=>atStart(i,polar(ang+flip+(flip?lean:side*lean)+randFloat(-0.15,0.15),4),placeStraggler));
    });
  }

  // The neutral land — deposits, wild berries, woods — over the WHOLE of it, evenly spaced (a centre band left a 1v1's
  // two spare corners bare grass). Two starts: laid for one half and mirrored through the centre, as the kits are.
  const two=starts.length===2, lo=3+COAST_BELT, hi=MAP-4-COAST_BELT, half=two?0.5:1;
  const farFromStarts=(x,y,d)=>starts.every(s=>distXY(x,y,s.cx,s.cy)>=d);
  const both=(x,y,fn)=>{ fn(x,y); if(two)fn(MAP-1-x,MAP-1-y); };
  // n points at least minD apart (and from `pts`, which they join), startD from every town — darts thrown, a bounded
  // number: a crowded map takes fewer. (ring layout: none on the dragon's lair)
  const scatter=(n,minD,startD,pts)=>{ const out=[];
    for(let g=0;out.length<n&&g<n*40;g++){ const x=simRandInt(lo,hi), y=simRandInt(lo,hi);
      if(two&&x+y>MAP-1)continue;
      if(!farFromStarts(x,y,startD)||(ringLayout&&distXY(x,y,MAP/2,MAP/2)<9*scale))continue;
      if(two&&distXY(x,y,MAP-1-x,MAP-1-y)<minD)continue;
      if(pts.some(p=>distXY(x,y,p.x,p.y)<minD||(two&&distXY(MAP-1-x,MAP-1-y,p.x,p.y)<minD)))continue;
      pts.push({x,y}); out.push({x,y}); }
    return out; };
  // Deposits (three gold to two stone, as before; a count that grows with the land), then a few wild berry clumps.
  const lots=[];
  scatter(Math.round(Math.max(3,3*scale*scale)*2*half),10*Math.sqrt(scale),13*kitScale,lots).forEach((p,k)=>{ const gold=k%5!==1&&k%5!==3;
    both(p.x,p.y,(x,y)=>placePatch(gold?TERRAIN.GOLD:TERRAIN.STONE,x,y,gold?(k%2?5:4):4,gold?800:350,3,12*scale)); });
  scatter(Math.round(3*scale*scale*half),14,16*kitScale,lots).forEach(p=>both(p.x,p.y,placeBerries));
  // Woods, grown a tree at a time from a seed (each new one beside a random one already there): no two alike — copses,
  // groves, the odd big wood. Never on a town's ground, nor hard against a deposit.
  const growWood=(cx,cy,n)=>{ const cells=[[cx,cy]], seen=new Set([cx+cy*MAP]);
    for(let g=0;cells.length<n&&g<n*30;g++){ const b=cells[simRandInt(0,cells.length-1)], d=[[1,0],[-1,0],[0,1],[0,-1]][simRandInt(0,3)], x=b[0]+d[0], y=b[1]+d[1];
      if(!inBounds(x,y,0)||seen.has(x+y*MAP)||map[y][x].t!==TERRAIN.GRASS||!farFromStarts(x,y,10*kitScale))continue;
      seen.add(x+y*MAP); cells.push([x,y]); }
    for(const [x,y] of cells) both(x,y,(px,py)=>{ if(inBounds(px,py,0)&&map[py][px].t===TERRAIN.GRASS&&!protectedBase(px,py)&&!resourceBuffer(px,py,2))map[py][px]={t:TERRAIN.FOREST,res:100,occupied:null}; }); };   // AoE2: 100 wood per tree
  scatter(Math.round(11*scale*scale*half),10,13*kitScale,[]).forEach((p,k)=>growWood(p.x,p.y,k%5===0?simRandInt(70,110):k%2?simRandInt(12,24):simRandInt(28,48)));

  // Guaranteed walkable route between bases: 2 starts keep the original
  // single diagonal; more starts get a star — every base to the center.
  if(starts.length===2){
    for(let i=0;i<=24;i++){
      let t=i/24;
      let x=Math.round(starts[0].cx+(starts[1].cx-starts[0].cx)*t);
      let y=Math.round(starts[0].cy+(starts[1].cy-starts[0].cy)*t);
      clearForestArea(x,y,2);
    }
  } else {
    starts.forEach(s0=>{
      for(let i=0;i<=24;i++){
        let t=i/24;
        let x=Math.round(s0.cx+(MAP/2-s0.cx)*t);
        let y=Math.round(s0.cy+(MAP/2-s0.cy)*t);
        clearForestArea(x,y,2);
      }
    });
  }

  starts.forEach(s=>clearArea(s.cx,s.cy,3));
  // the dragon's lair (placeDragonLair, js/init.js) — but not on Islands with the beast: there the middle is the sea dragon's sea
  if(ringLayout&&!(window.mapIslands&&COAST_BELT&&!window.dragonDisabled))clearArea(Math.floor(MAP/2),Math.floor(MAP/2),6);
  // (Islands: its lair on the middle island — what land lies there cleared of forest and ore, the sea left as it is)
  // (about the map's true middle, a half tile off on an even map: the two halves stay mirrored)
  if(window.mapIslands&&COAST_BELT){ const c=(MAP-1)/2, q=Math.floor(MAP/2);
    for(let y=q-5;y<=q+5;y++)for(let x=q-5;x<=q+5;x++){ if((x-c)*(x-c)+(y-c)*(y-c)<=14&&map[y][x].t!==TERRAIN.WATER)map[y][x]={t:TERRAIN.GRASS,res:0,occupied:null}; } }
  placeFish();

  // Fish in the sea: two schools off each town's shore (10–18 tiles from its TC), then neutral schools along the coast.
  // A school sits 2–4 tiles out (room for boats all round it). Two starts: each placed for the first and mirrored
  // through the centre, as the coast is (carveCoast) — a fair sea. Last of the map's draws: the land is as before.
  function placeFish(){
    if(!COAST_BELT)return;
    const D=new Int16Array(MAP*MAP).fill(-1), q=[];   // (8-neighbour steps out from the land)
    for(let y=0;y<MAP;y++)for(let x=0;x<MAP;x++)if(!isSeaTile(map[y][x])){D[x+y*MAP]=0;q.push(x+y*MAP);}
    for(let h=0;h<q.length;h++){ const k=q[h], x=k%MAP, y=(k/MAP)|0;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){ const nx=x+dx, ny=y+dy; if(nx<0||ny<0||nx>=MAP||ny>=MAP)continue;
        const nk=nx+ny*MAP; if(D[nk]<0){D[nk]=D[k]+1;q.push(nk);} } }
    const schools=[];
    const open=(x,y)=>x>=1&&y>=1&&x<MAP-1&&y<MAP-1&&map[y][x].t===TERRAIN.WATER&&D[x+y*MAP]>=2&&D[x+y*MAP]<=4;
    const clearOf=(x,y,r)=>schools.every(p=>Math.max(Math.abs(p.x-x),Math.abs(p.y-y))>r);
    const SHAPE=[[0,0],[1,0],[0,1],[1,1],[-1,0],[0,-1]];
    const school=(cx,cy,n)=>{ let k=0; for(const [dx,dy] of SHAPE){ if(k>=n)break; const x=cx+dx, y=cy+dy;
      if(open(x,y)){ map[y][x]={t:TERRAIN.FISH,res:FISH_FOOD,occupied:null}; k++; } } schools.push({x:cx,y:cy}); };
    const mirror=(x,y,n)=>{ school(x,y,n); if(starts.length===2&&open(MAP-1-x,MAP-1-y))school(MAP-1-x,MAP-1-y,n); };
    // (a random pick among the fitting tiles, scanned in raster order: deterministic)
    const pick=ok=>{ const c=[]; for(let y=1;y<MAP-1;y++)for(let x=1;x<MAP-1;x++)if(open(x,y)&&ok(x,y))c.push(x,y); if(!c.length)return null; const i=simRandInt(0,c.length/2-1); return {x:c[2*i],y:c[2*i+1]}; };
    const own=starts.length===2?starts.slice(0,1):starts;
    for(let n=0;n<2;n++)own.forEach(st=>{ const p=pick((x,y)=>{ const d=distXY(x,y,st.cx,st.cy); return d>=10&&d<=18&&clearOf(x,y,5); });
      if(p)mirror(p.x,p.y,3); });
    const extra=Math.round(MAP*4/30);   // (along the coast: about one a 30 tiles of shore)
    for(let n=0;n<extra;n++){ const p=pick((x,y)=>clearOf(x,y,8)&&starts.every(st=>distXY(x,y,st.cx,st.cy)>20)); if(p)mirror(p.x,p.y,2); }
  }
}
