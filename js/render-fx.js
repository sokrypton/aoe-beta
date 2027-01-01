// A ghost is painted whole, solid, on a layer of its own, and the layer laid on see-through: painted see-through piece
// by piece, wherever two of its parts lap (a wall's slabs do, by design) the lap shows darker and what it covers shows
// through — the preview would not look like the wall it previews.
let _ghostLayer = null;
function ghostLayer(draw){
  const main = X, cv = main.canvas;
  if (!_ghostLayer) _ghostLayer = document.createElement('canvas');
  if (_ghostLayer.width !== cv.width || _ghostLayer.height !== cv.height) { _ghostLayer.width = cv.width; _ghostLayer.height = cv.height; }
  const g = _ghostLayer.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.setTransform(main.getTransform());
  X = g; try { draw(); } finally { X = main; }
  main.save(); main.setTransform(1, 0, 0, 1, 0, 0); main.globalAlpha = 0.55; main.drawImage(_ghostLayer, 0, 0); main.restore();
}
// The wall pieces, gate or tower being placed, where they FIT, as the tiles' occupants (getConnectedBuilding's
// overlay): set for the whole frame (frameParts), so the walls already standing are drawn as they will be once it
// is built — a join toward it, a post gained or lost, a wall under a new gate gone — and the preview is the finished
// thing, its new parts see-through. null: nothing wall-like is being placed, or it doesn't fit.
function ghostOverlay(){
  if (!placing || !(isWallBtype(placing) || isGateBtype(placing) || isTowerBtype(placing))) return null;
  const b = BLDGS[placing], m = new Map();
  const mk = (x, y, w, h) => ({ type:'building', btype:placing, x, y, team:myTeam, hp:b.hp, maxHp:b.hp, complete:true, buildProgress:0, buildTime:200, queue:[], garrison:[], w, h, rallyX:x, rallyY:y, gateProgress:0, ghost:true });
  if (isWallBtype(placing) && window.isDraggingWall && window.wallDragStart && window.wallDragEnd) {
    for (const t of getWallElbowTiles(window.wallDragStart, window.wallDragCorner || window.wallDragEnd, window.wallDragEnd))
      if (canPlace(placing, t.x, t.y, myTeam, window.__editorMode, window.__editorMode)) m.set(t.y * MAP + t.x, mk(t.x, t.y, 1, 1));
  } else {
    const tile = screenToTile(mouseX, mouseY); let ox = tile.x, oy = tile.y, bw = b.w, bh = b.h;
    if (isGateBtype(placing)) { const fp = gateFootprint(tile.x, tile.y, (tx, ty) => gateBaseAt(tx, ty, placing, myTeam)); ox = fp.ox; oy = fp.oy; bw = fp.gw; bh = fp.gh; }
    if (!canPlace(placing, tile.x, tile.y, myTeam, window.__editorMode, window.__editorMode)) return null;
    const e = mk(ox, oy, bw, bh); for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) m.set((oy + dy) * MAP + ox + dx, e);
  }
  return m.size ? m : null;
}
function drawGhost(){
  if(!placing)return;
  const world = window._ghostTiles;   // (the frame's overlay: back when this ghost has drawn through its own)
  try { drawGhostArt(); } finally { window._ghostTiles = world; }
}
function drawGhostArt(){
  let tile=screenToTile(mouseX,mouseY);

  // Wall drag: show the actual wall pillars/links along the drag line
  // (same ghost style as a single hovered wall), not just flat tint tiles.
  if (isWallBtype(placing) && window.isDraggingWall && window.wallDragStart && window.wallDragEnd) {
    let line = getWallElbowTiles(window.wallDragStart, window.wallDragCorner || window.wallDragEnd, window.wallDragEnd);
    let b = BLDGS[placing];
    // Render the drag preview through the REAL placed-wall path (drawBuilding's
    // WALL branch), so pillars/materials/links/cross-rung suppression and joins
    // to existing walls are all identical to what gets built — one code path,
    // no separate ghost geometry to drift. The not-yet-placed tiles are exposed
    // to getConnectedBuilding via a viewer-side overlay (no grid mutation).
    let overlay = new Map();
    line.forEach(t => overlay.set(t.y*MAP + t.x, {
      type:'building', btype:placing, x:t.x, y:t.y, team:myTeam,
      hp:b.hp, maxHp:b.hp, complete:true, buildProgress:0, buildTime:200,
      queue:[], garrison:[], w:1, h:1
    }));
    window._ghostDraw = true; window._ghostValid = true; window._ghostTiles = overlay;
    // Depth order: far tiles (smaller y+x) first so nearer pillars overlap.
    try { ghostLayer(() => line.slice().sort((a,c) => (a.y+a.x) - (c.y+c.x))
        .forEach(t => drawBuilding(overlay.get(t.y*MAP + t.x)))); }
    finally { window._ghostTiles = null; window._ghostDraw = false; }

    // Tint each tile green (valid) or red (invalid)
    line.forEach(t => {
      let ok = canPlace(placing, t.x, t.y, myTeam, window.__editorMode, window.__editorMode);
      let {sx, sy} = mapToScreen(t.x, t.y);
      X.fillStyle = ok ? 'rgba(0,200,0,0.28)' : 'rgba(200,0,0,0.28)';
      X.beginPath();
      X.moveTo(sx,sy);X.lineTo(sx+HALF_TW,sy+HALF_TH);
      X.lineTo(sx,sy+TH);X.lineTo(sx-HALF_TW,sy+HALF_TH);
      X.closePath();X.fill();
    });
    return;
  }

  let b=BLDGS[placing];
  let bw=b.w, bh_=b.h;
  let ox=tile.x, oy=tile.y;
  if(isGateBtype(placing)){
    let isWall = (tx, ty) => gateBaseAt(tx, ty, placing, myTeam);
    let fp = gateFootprint(tile.x, tile.y, isWall);
    ox=fp.ox; oy=fp.oy; bw=fp.gw; bh_=fp.gh;
    // Show EXACTLY the footprint that will be built (gateFootprint) — no
    // fabricated size (a full-1x3 fallback made the ghost jump + flip the
    // instant a gate consumed its wall run). With no run it's a 1x1 red
    // ghost: honestly "can't place here".
  }
  let ok=canPlace(placing,tile.x,tile.y,myTeam,window.__editorMode,window.__editorMode);

  // Draw ghost: actual building rendered semi-transparently
  let fakeE={
    type:'building', btype:placing, x:ox, y:oy, team:myTeam,
    hp:b.hp, maxHp:b.hp, complete:true,
    buildProgress:0, buildTime:200, queue:[],
    w:bw, h:bh_, rallyX:ox, rallyY:oy, gateProgress:0
  };
  window._ghostDraw=true;
  window._ghostValid=ok; // invalid ghosts draw no wall-connection stubs (getConnectedBuilding)
  // (a wall piece, a tower or a gate that fits: on the overlay, as a drag's tiles are — the pieces round it are drawn
  // by the same rules as when it stands, so they must see it there)
  if (ok && (isWallBtype(placing) || isGateBtype(placing) || isTowerBtype(placing))) {
    window._ghostTiles = new Map(); for (let dy = 0; dy < bh_; dy++) for (let dx = 0; dx < bw; dx++) window._ghostTiles.set((oy + dy) * MAP + ox + dx, fakeE);
  }
  try { ghostLayer(() => drawBuilding(fakeE)); } finally { window._ghostDraw=false; window._ghostTiles=null; }

  // Tint footprint tiles green (valid) or red (invalid)
  X.fillStyle=ok?'rgba(0,200,80,0.28)':'rgba(220,30,0,0.28)';
  for(let dy=0;dy<bh_;dy++)for(let dx=0;dx<bw;dx++){
    let {sx, sy} = mapToScreen(ox+dx, oy+dy);
    X.beginPath();
    X.moveTo(sx,sy);X.lineTo(sx+HALF_TW,sy+HALF_TH);
    X.lineTo(sx,sy+TH);X.lineTo(sx-HALF_TW,sy+HALF_TH);
    X.closePath();X.fill();
  }
}

function drawSelection(){
  if(!dragStart||!dragEnd)return;
  X.strokeStyle='#0f0';X.lineWidth=1;
  X.setLineDash([4,4]);
  let x1=Math.min(dragStart.x,dragEnd.x), y1=Math.min(dragStart.y,dragEnd.y);
  let x2=Math.max(dragStart.x,dragEnd.x), y2=Math.max(dragStart.y,dragEnd.y);
  X.strokeRect(x1,y1,x2-x1,y2-y1);
  X.setLineDash([]);
}

// Terrain-layer cache: repainting all MAP² fog-tinted tile diamonds — and
// reallocating the canvas buffer via the width/height assignment — every
// frame was the single biggest per-frame cost on mobile. The tile layer only
// changes as fog is revealed / terrain mutates, and a ~4Hz refresh is
// imperceptible on a minimap, so it's painted to an offscreen canvas and
// blitted. What stands on it (dots, blink) is a second such layer, made MINI_LIVE_MS apart; the view's rectangle is
// drawn every frame.
const MINI_LIVE_MS=80;
let miniLive=null, miniLiveAt=-1e9;
let miniTerrain=null, miniTerrainAt=-1e9, miniTiles=null, miniTilesImg=null;
// Minimap tile colours as little-endian RGBA words: [1] explored-not-visible, [2] in view (per terrain; grass the default).
const MINI_RGBA=(()=>{ const w=h=>{ let v=parseInt(h.slice(1),16); return (0xff000000|((v&0xff)<<16)|(v&0xff00)|(v>>16))>>>0; };
  const pal=(g,fo,go,st,wa,fa)=>({grass:w(g),[TERRAIN.GRASS]:w(g),[TERRAIN.FOREST]:w(fo),[TERRAIN.GOLD]:w(go),[TERRAIN.STONE]:w(st),[TERRAIN.WATER]:w(wa),[TERRAIN.FARM]:w(fa)});
  return {1:pal('#254615','#0d2008','#6d5210','#404040','#224c6e','#453d28'), 2:pal('#4a8c2a','#1a4010','#daa520','#808080','#4499dd','#8a7a50')}; })();
let miniW=0, miniH=0, miniDimsStale=true;
window.addEventListener('resize',()=>{miniDimsStale=true;});
// The wrap's size also changes WITHOUT a window resize — most importantly
// when the minimap is toggled visible (its size was measured while hidden,
// which left it tiny until the next rotate/resize). Observe the wrap
// directly so any layout change re-measures on the next frame.
if (typeof ResizeObserver !== 'undefined' && MC.parentElement) {
  new ResizeObserver(()=>{miniDimsStale=true;}).observe(MC.parentElement);
}
// Synchronous re-measure + redraw for the moment the minimap is toggled
// (js/input.js toggleMinimap): the observer delivers too late for the very
// next painted frame, which briefly showed the canvas at its OLD size
// inside the newly-sized wrap — a visible small→large flicker on click.
function refreshMinimapSize(){
  miniDimsStale=true;
  miniLiveAt=-1e9;
  if(MC.parentElement && MC.parentElement.clientWidth>0) drawMinimap();
}
const MINI_TERRAIN_REFRESH_MS=250;

function drawMinimap(){
  let dpr = Math.max(1, window.devicePixelRatio || 1);
  if(miniDimsStale||!miniW){ // layout read (clientWidth forces reflow) only after a resize
    miniW=MC.parentElement.clientWidth||160;
    miniH=MC.parentElement.clientHeight||160;
    miniDimsStale=false;
  }
  let mw=miniW,mh=miniH;
  if(MC.width!==mw*dpr||MC.height!==mh*dpr){ // realloc only when the size actually changed
    MC.width=mw*dpr;MC.height=mh*dpr;
    MC.style.width=mw+'px';MC.style.height=mh+'px';
  }
  MX.setTransform(dpr,0,0,dpr,0,0);
  let mt=getMiniTransform(mw,mh);
  let miniPoint=(x,y)=>{
    let iso=toIso(x,y);
    return{x:mt.ox+iso.ix*mt.scale,y:mt.oy+iso.iy*mt.scale};
  };
  let fillDiamond=(C,points,color)=>{
    C.fillStyle=color;
    C.beginPath();
    C.moveTo(points[0].x,points[0].y);
    for(let i=1;i<points.length;i++)C.lineTo(points[i].x,points[i].y);
    C.closePath();
    C.fill();
  };

  if(!miniTerrain||miniTerrain.width!==mw*dpr||miniTerrain.height!==mh*dpr
     ||performance.now()-miniTerrainAt>MINI_TERRAIN_REFRESH_MS){
    if(!miniTerrain)miniTerrain=document.createElement('canvas');
    if(miniTerrain.width!==mw*dpr)miniTerrain.width=mw*dpr;
    if(miniTerrain.height!==mh*dpr)miniTerrain.height=mh*dpr;
    let TX=miniTerrain.getContext('2d');
    // One pixel per tile on a MAP×MAP image, laid onto the diamond by the minimap's own iso transform in one draw —
    // a path fill per tile (MAP² of them) cost ~5ms a refresh, a visible hitch in the 3D view every quarter second.
    if(!miniTiles||miniTiles.width!==MAP){ miniTiles=document.createElement('canvas'); miniTiles.width=miniTiles.height=MAP; miniTilesImg=null; }
    let MT=miniTiles.getContext('2d');
    if(!miniTilesImg) miniTilesImg=MT.createImageData(MAP,MAP);
    let px=new Uint32Array(miniTilesImg.data.buffer);
    for(let y=0;y<MAP;y++)for(let x=0;x<MAP;x++){
      let f = fog[y] && fog[y][x];
      px[y*MAP+x] = f===1 ? MINI_RGBA[1][map[y][x].t]||MINI_RGBA[1].grass : f===2 ? MINI_RGBA[2][map[y][x].t]||MINI_RGBA[2].grass : 0xff000000; // unexplored is black
    }
    MT.putImageData(miniTilesImg,0,0);
    TX.setTransform(1,0,0,1,0,0);
    TX.clearRect(0,0,miniTerrain.width,miniTerrain.height);
    let k=mt.scale*dpr;
    TX.setTransform(k*HALF_TW,k*HALF_TH,-k*HALF_TW,k*HALF_TH,mt.ox*dpr,mt.oy*dpr); // tile (x, y) → toIso → the minimap, as miniPoint
    TX.imageSmoothingEnabled=false;                                                  // crisp tiles, as the per-tile fills were
    TX.drawImage(miniTiles,0,0);
    miniTerrainAt=performance.now();
  }
  const now=performance.now();
  if(!miniLive||miniLive.width!==MC.width||miniLive.height!==MC.height||now-miniLiveAt>MINI_LIVE_MS){
  if(!miniLive)miniLive=document.createElement('canvas');
  if(miniLive.width!==MC.width)miniLive.width=MC.width;
  if(miniLive.height!==MC.height)miniLive.height=MC.height;
  miniLiveAt=now;
  const LX=miniLive.getContext('2d');
  LX.setTransform(1,0,0,1,0,0);
  LX.clearRect(0,0,miniLive.width,miniLive.height);
  LX.drawImage(miniTerrain,0,0);
  LX.setTransform(dpr,0,0,dpr,0,0);
  // (ornamental frame is drawn last, on top of entities/viewport — see below)
  // Selected objects draw white (AoE2-style) so the current selection is
  // findable on the minimap at a glance.
  let selectedIds=new Set(selected.map(s=>s.id));
  entities.forEach(e=>{
    if(e.type==='unit'&&e.garrisonedIn)return; // hidden inside a building
    let ex = Math.round(e.x), ey = Math.round(e.y);
    let f = e.type === 'building' ? buildingFogLevel(e) : ((fog[ey] && fog[ey][ex]) || 0);
    if (f === 0) return; // completely unexplored — hide everything
    if (f === 1 && !sameSide(e.team, myTeam) && e.type !== 'building') return; // hide ENEMY units in shroud (allies shared-visible; buildings remembered)
    // Enemy buildings in shroud are only "remembered" if they were actually
    // seen at some point — same scoutedByMe rule as the main map (js/core.js),
    // so the two views never disagree (and buildings put up after we left
    // aren't leaked).
    if (f === 1 && !sameSide(e.team, myTeam) && e.type === 'building' && !scoutedByMe.has(e.id)) return;

    let isSel=selectedIds.has(e.id);
    // Under-attack blink (AoE2): a player object hit in the last ~4 game-s
    // pulses white on the minimap so raids are spottable at a glance.
    // 60-tick cycle ≈ 1 blink per real second at 2x speed — slow enough to
    // read as a deliberate alert rather than a flicker.
    let recentlyHit=e.team===myTeam&&e.lastHitTick!==undefined&&tick-e.lastHitTick<T30(120);
    let blinkOn=recentlyHit&&(tick-e.lastHitTick)%T30(60)<T30(30);
    let color=(isSel||blinkOn)?'#ffffff':teamColorMinimap(e.team);
    if(e.type==='building'){
      let w=e.w||1,h=e.h||1;
      fillDiamond(LX,[miniPoint(e.x,e.y),miniPoint(e.x+w,e.y),miniPoint(e.x+w,e.y+h),miniPoint(e.x,e.y+h)],color);
    } else {
      let p=miniPoint(e.x+0.5,e.y+0.5);
      // Dot scales with the minimap's zoom (≈ half a tile), so units stay
      // visible when the map is expanded instead of staying 2px specks.
      let dot=Math.max(2,HALF_TW*mt.scale);
      if(isSel)dot+=1; // selected dots read slightly bigger, like AoE2
      LX.fillStyle=color;
      LX.fillRect(p.x-dot/2,p.y-dot/2,dot,dot);
    }
  });
  for (const r of relics) if (relicShown(r)) { const p = miniPoint(r.x + 0.5, r.y + 0.5), d = Math.max(3, HALF_TW * mt.scale + 1); LX.fillStyle = '#3a2408'; LX.fillRect(p.x - d / 2 - 1, p.y - d / 2 - 1, d + 2, d + 2); LX.fillStyle = '#ffe066'; LX.fillRect(p.x - d / 2, p.y - d / 2, d, d); }
  // Scenario objective flags (js/triggers.js markers): a gold ring at each area's center.
  if(typeof scenarioState!=='undefined'&&scenarioState&&scenarioState.markers.length){
    scenarioState.markers.forEach(m=>{
      let a=scenarioArea(m); if(!a)return;
      let p=miniPoint(a.x+a.w/2,a.y+a.h/2);
      LX.strokeStyle='#ffd34d';LX.lineWidth=2;
      LX.beginPath();LX.arc(p.x,p.y,4+2*Math.sin(performance.now()/260),0,Math.PI*2);LX.stroke();
    });
  }
  }
  MX.setTransform(1,0,0,1,0,0);
  MX.clearRect(0,0,MC.width,MC.height);
  MX.drawImage(miniLive,0,0);
  MX.setTransform(dpr,0,0,dpr,0,0);
  let bottomY=window.innerHeight-bottomH;
  let vp=[
    screenToMap(0,topH),
    screenToMap(W,topH),
    screenToMap(W,bottomY),
    screenToMap(0,bottomY)
  ].map(p=>miniPoint(p.x,p.y));
  MX.strokeStyle='#fff';MX.lineWidth=1;
  MX.beginPath();
  MX.moveTo(vp[0].x,vp[0].y);
  for(let i=1;i<vp.length;i++)MX.lineTo(vp[i].x,vp[i].y);
  MX.closePath();
  MX.stroke();

  // Simple thin border around the diamond
  let corners=[miniPoint(0,0),miniPoint(MAP,0),miniPoint(MAP,MAP),miniPoint(0,MAP)];
  MX.strokeStyle='#d8c878';MX.lineWidth=1.5;MX.lineJoin='round';
  MX.beginPath();
  MX.moveTo(corners[0].x,corners[0].y);
  for(let i=1;i<corners.length;i++)MX.lineTo(corners[i].x,corners[i].y);
  MX.closePath();MX.stroke();
}

function drawParticles() {
  X.save();
  particles.forEach(p => {
    let px = Math.round(p.x), ppy = Math.round(p.y);
    // NaN guard: if a particle ever gets a degenerate coord, Math.round(NaN)=NaN
    // and every bounds comparison below is false, so fog[NaN][NaN] would throw
    // and kill the whole frame. Skip the particle instead.
    if (!Number.isFinite(px) || !Number.isFinite(ppy) || ppy < 0 || ppy >= MAP || px < 0 || px >= MAP || fog[ppy][px] !== 2) return;
    
    let scr = mapToScreen(p.x, p.y);
    let sx = scr.sx;
    let sy = scr.sy + HALF_TH;
    
    let pz = p.z || 0;
    sy -= pz * 35;

    // isOffscreen scales the window by 1/ZOOM — a raw W/H bound here would
    // cull particles that are plainly visible when zoomed out.
    if (isOffscreen(sx, sy, 20)) return;

    X.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
    
    if (p.type === 'fire') {
      let pct = p.life / p.maxLife;
      let col = '#e02200';
      if (pct > 0.65) col = '#ffff80';
      else if (pct > 0.35) col = '#ff9d21';
      
      let curSize = p.size * (0.3 + pct * 0.9);
      
      X.fillStyle = col;
      X.beginPath();
      X.arc(sx, sy, curSize * 2.0, 0, Math.PI * 2);
      X.globalAlpha = Math.max(0, Math.min(1, (p.life / p.maxLife) * 0.25));
      X.fill();
      
      X.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      X.beginPath();
      X.arc(sx, sy, curSize, 0, Math.PI * 2);
      X.fill();
    } 
    else if (p.type === 'smoke') {
      let pct = p.life / p.maxLife;
      let curSize = p.size * (1.0 + (1.0 - pct) * 1.5);
      X.fillStyle = 'rgba(100, 100, 100, 0.4)';
      X.beginPath();
      X.arc(sx, sy, curSize, 0, Math.PI * 2);
      X.fill();
    } 
    // a stone's strike (stoneLanded): the ring of dust it throws out along the ground, the cloud rolling up, its shards
    else if (p.type === 'ring') {
      const pct = 1 - p.life / p.maxLife, r = (6 + 30 * Math.sqrt(pct)) * p.size;
      X.globalAlpha = 0.75 * (1 - pct); X.strokeStyle = p.color; X.lineWidth = 1.5 + 5 * (1 - pct);
      X.beginPath(); X.ellipse(sx, sy, r, r / 2, 0, 0, Math.PI * 2); X.stroke();
    }
    else if (p.type === 'puff') {
      const pct = 1 - p.life / p.maxLife;
      const r = p.size * (1 + 1.6 * Math.sqrt(pct)), g = X.createRadialGradient(sx, sy, 0, sx, sy, r);   // (soft-edged: a cloud, not discs)
      g.addColorStop(0, p.color); g.addColorStop(0.55, p.color); g.addColorStop(1, p.color + '00');
      X.globalAlpha = 0.8 * Math.min(1, (1 - pct) * 1.6) * Math.min(1, pct * 8 + 0.3); X.fillStyle = g;
      X.beginPath(); X.arc(sx, sy, r, 0, Math.PI * 2); X.fill();
    }
    else if (p.type === 'chunk') {
      const r = p.size, c = Math.cos(p.spin), s2 = Math.sin(p.spin);
      X.globalAlpha = Math.min(1, p.life / 10); X.fillStyle = p.color; X.strokeStyle = '#000'; X.lineWidth = 0.8;
      X.beginPath(); X.moveTo(sx + c * r, sy + s2 * r); X.lineTo(sx - s2 * r * 0.8, sy + c * r * 0.8); X.lineTo(sx - c * r * 0.9, sy - s2 * r * 0.7); X.lineTo(sx + s2 * r * 0.6, sy - c * r); X.closePath(); X.fill(); X.stroke();
    }
    else if (p.type === 'blood') {
      X.fillStyle = p.color;
      if (pz <= 0.01) {
        X.beginPath();
        X.ellipse(sx, sy, p.size * 1.6, p.size * 0.8, 0, 0, Math.PI * 2);
        X.fill();
      } else {
        X.beginPath();
        X.arc(sx, sy, p.size, 0, Math.PI * 2);
        X.fill();
      }
    } 
    else {
      X.fillStyle = p.color;
      X.beginPath();
      X.arc(sx, sy, p.size, 0, Math.PI * 2);
      X.fill();
    }
  });
  X.restore();
}

// An arrow stuck where it landed (stickArrow, js/core.js): the flying arrow's shaft (same tan shaft on a black
// outline), its head buried, tail up and back along the way it came; Fletching's team vanes at the tail.
function drawStuckArrow(a){
  let s = mapToScreen(a.x, a.y), tx = s.sx, ty = s.sy + HALF_TH - a.h;
  let iso = toIso(a.dx, a.dy), il = Math.hypot(iso.ix, iso.iy) || 1, L = 10;
  let ex = tx - iso.ix / il * L * Math.cos(a.tilt), ey = ty - iso.iy / il * L * Math.cos(a.tilt) - L * Math.sin(a.tilt);
  X.save(); X.globalAlpha *= a.alpha; X.lineCap = 'round';
  X.strokeStyle = '#000'; X.lineWidth = 3; X.beginPath(); X.moveTo(tx, ty); X.lineTo(ex, ey); X.stroke();
  X.strokeStyle = ARROW_SHAFT; X.lineWidth = 1.3; X.beginPath(); X.moveTo(tx, ty); X.lineTo(ex, ey); X.stroke();
  if (a.fl != null) { let ux = (ex - tx) / L, uy = (ey - ty) / L;
    X.strokeStyle = teamColorLight(a.fl); X.lineWidth = 1.6;
    X.beginPath(); X.moveTo(ex - ux * 3, ey - uy * 3); X.lineTo(ex - ux * 0.5 - uy * 2.2, ey - uy * 0.5 + ux * 2.2);
    X.moveTo(ex - ux * 3, ey - uy * 3); X.lineTo(ex - ux * 0.5 + uy * 2.2, ey - uy * 0.5 - ux * 2.2); X.stroke(); }
  X.restore();
}

// ---- Shots in flight: one path, both views ----
// The sim flies each shot along the ground at PROJECTILE_TILES_PER_TICK to its aim point (js/loop.js). The views add
// where it was loosed from and lands (projEnds), its height — launch to what it strikes, plus a parabola (a true lob
// at a steady ground speed) — and carry it on between the sim's steps, never past its aim. V: the view's { flat (2D),
// heading(e), hk (art px up → its px up), arc (an arrow's rise at the top, px per tile of run) }.
const PROJ_HIT_H = 8, STONE_ARC = 5;   // px over the ground where it lands: a body's middle; a trebuchet's lob (an arc, both views)
const isStoneShot = p => !!(p.attackerSnap && p.attackerSnap.utype === 'trebuchet');
const PROJ_2D = { flat: true, heading: e => (e.dir !== undefined ? e.dir : 7) * Math.PI / 4, hk: 1, arc: ARROW_ARC_2D, pitch: ARROW_PITCH_2D };
const _projEnds = new WeakMap();
const ARROW_LEN_2D = 15 * UNIT_SCALE;   // (the nocked arrow's shaft, archerPose's drawing)
// Its ends, kept per shot: [x, y, h px] it's loosed from, and lands at, and its arc's rise A (px). From: a bowman's
// bow — an archer's, a garrisoned TC's or Castle's crew's (roofShot; flat: not a TC crew down inside, the 2D's keep
// stands whole) — where the nocked arrow is at the loose (bowRelease, the view's pitch), turned to its mark; else a
// building's arrow leaves the edge of its footprint facing the target (the sim's starts in its middle); a trebuchet's
// stone, its sling where it lets go (trebRelease, turned to the machine's heading). To: a building's wall facing it
// (shotFace), else the aim point. An arrow's arc is fitted to leave at the bow's pitch (rise 4·arc a tile at the
// start, whatever the drop to its mark); a stone's lob is STONE_ARC a tile.
function projEnds(p, V){
  let S = _projEnds.get(p); if (S) return S;
  const e = entitiesById.get(p.attackerId), tb = p.targetBuildingId != null ? entitiesById.get(p.targetBuildingId) : null, stone = isStoneShot(p);
  const aim = (x, y) => tb ? shotFace(x, y, tb) : [p.tx, p.ty];
  let F = [p.startX, p.startY, p.startH || 12], bow = p.attackerSnap && p.attackerSnap.utype === 'archer' ? [p.startX, p.startY, 0] : null;
  if (e && e.type === 'building') F = [Math.max(e.x - 0.5, Math.min(e.x + e.w - 0.5, p.tx)), Math.max(e.y - 0.5, Math.min(e.y + e.h - 0.5, p.ty)), F[2]];
  const R = roofShot(p); if (R && !(V.flat && R.inside)) bow = [R.x, R.y, R.h];
  if (bow) { const [ax, ay] = aim(bow[0], bow[1]), h = Math.atan2(ay - bow[1], ax - bow[0]), r = bowRelease(V.pitch), k = UNIT_SCALE / (HALF_TW * Math.SQRT2);
    F = [bow[0] + (Math.cos(h) * r[0] - Math.sin(h) * r[2]) * k, bow[1] + (Math.sin(h) * r[0] + Math.cos(h) * r[2]) * k, bow[2] + r[1] * UNIT_SCALE]; }
  if (stone) { const r = trebRelease(), h = e && e.hp > 0 ? V.heading(e) : Math.atan2(p.ty - p.startY, p.tx - p.startX), k = TREB_K * UNIT_SCALE, T = HALF_TW * Math.SQRT2;
    F = [p.startX + Math.cos(h) * r[0] * k / T, p.startY + Math.sin(h) * r[0] * k / T, r[1] * k * V.hk]; }
  const T = [...aim(F[0], F[1]), tb ? 14 : PROJ_HIT_H], run = Math.hypot(T[0] - F[0], T[1] - F[1]);
  const A = stone ? STONE_ARC * run : Math.max(0, V.arc * run - (T[2] - F[2]) / 4);
  _projEnds.set(p, S = [F, T, A]); return S;
}
// How far along (0 → 1): the sim's spot, carried on `ahead` tiles (what it has flown since that step)
function projProg(p, ahead){ const D = p.totalDist; return D > 0.1 ? Math.max(0, Math.min(1, 1 - Math.max(0, Math.hypot(p.tx - p.x, p.ty - p.y) - ahead) / D)) : 1; }
// The shot at prog: x, y (map), h (px over the ground); its tangent — the whole ground run (gx, gy, tiles) against the
// climb (dh, px per unit of prog)
function projAt(p, prog, V, o){
  const [F, T, A] = projEnds(p, V);
  o.prog = prog; o.gx = T[0] - F[0]; o.gy = T[1] - F[1]; o.x = F[0] + o.gx * prog; o.y = F[1] + o.gy * prog;
  o.h = F[2] + (T[2] - F[2]) * prog + 4 * A * prog * (1 - prog); o.dh = T[2] - F[2] + 4 * A * (1 - 2 * prog);
  return o;
}
// Its shadow's spot on the ground: thrown along the light by its height, as a building's (SHADOW_CAST) — a high stone's
// lies well off, and sweeps in to meet it as it falls
function projShadowAt(o){ const k = o.h / ART_HPX; return [o.x + SHADOW_CAST[0] * k, o.y + SHADOW_CAST[1] * k]; }
// the 2D's shots this frame: the share of the next step already elapsed, carried on as the units are (render.js)
const projAhead2D = () => typeof accumulator === 'undefined' ? 0 : Math.max(0, Math.min(1, accumulator / timeStep)) * PROJECTILE_TILES_PER_TICK;
const projVisible = p => { const x = Math.round(p.x), y = Math.round(p.y);
  // (NaN guard, as drawParticles: a degenerate coord would make fog[NaN][NaN] throw and kill the frame)
  return Number.isFinite(x) && Number.isFinite(y) && y >= 0 && y < MAP && x >= 0 && x < MAP && fog[y][x] === 2; };
const _po = {}, _pq = {};

// A stone landing in sight shakes the view a moment: the 2D's drawing (render.js, viewShakeOffset), the 3D's camera
// (pov3d's shakeFrom: by distance) — mag: px in the 2D
let viewShake = 0, viewShakeAt = 0;
window.shakeView = (x, y, mag) => {
  if (window.world3D) { if (window.__povShake) window.__povShake(x, y, mag); return; }
  const s = mapToScreen(x, y); if (isOffscreen(s.sx, s.sy + HALF_TH, 0)) return;
  const now = performance.now(); viewShake = Math.max(viewShake * Math.exp(-(now - viewShakeAt) / 90), mag); viewShakeAt = now;
};
function viewShakeOffset(){
  const age = performance.now() - viewShakeAt, k = viewShake * Math.exp(-age / 90);
  return k < 0.2 ? null : [Math.sin(age * 0.07) * k, Math.sin(age * 0.093 + 1) * k * 0.7];
}

// The shots' shadows, on the ground under all that stands on it (render.js, after drawGround): an arrow's a thin
// dash along its flight, a stone's an oval; the higher, the fainter.
function drawProjectileShadows(){
  if (!projectiles.length) return;
  const ahead = projAhead2D(), o = _po;
  X.save(); X.fillStyle = X.strokeStyle = SHADOW_FILL; X.lineCap = 'round';
  for (const p of projectiles) {
    if (!projVisible(p)) continue;
    projAt(p, projProg(p, ahead), PROJ_2D, o);
    const g = projShadowAt(o), s = mapToScreen(g[0], g[1]), sx = s.sx, sy = s.sy + HALF_TH;
    if (isOffscreen(sx, sy, 20)) continue;
    X.globalAlpha = Math.max(0.5, 1 - o.h / 400);
    if (isStoneShot(p)) { X.beginPath(); X.ellipse(sx, sy, 8, 4, 0, 0, Math.PI * 2); X.fill(); continue; }
    const iso = toIso(o.gx, o.gy), il = Math.hypot(iso.ix, iso.iy) || 1, ux = iso.ix / il * 6, uy = iso.iy / il * 6;
    X.lineWidth = 2; X.beginPath(); X.moveTo(sx - ux, sy - uy); X.lineTo(sx + ux, sy + uy); X.stroke();
  }
  X.restore();
}

// ---- The swoosh a trebuchet's stone leaves, both views: one ribbon from the sling's swing, up along the lob to the
// stone, fading with how long since the stone went by (SWOOSH: tiles of its flight), running out after it lands. Only
// where the ground under it is in sight: out of the fog it points back at the thrower without giving its place away.
// V: the view's { shot (its projEnds view), ahead, P(x, y, h px) → on screen }.
const SWOOSH = 11, SWOOSH_W = 9, _swooshes = new Map();   // shot id → { p, over: tiles flown on since it landed }
let _swooshAt = 0, _slingPath = null;
// the stone's way round in the sling to its release: [forward, up, tiles before it] in the machine's art px
function slingPath(){
  if (_slingPath) return _slingPath; const out = [], N = 9, rof = UNITS.trebuchet.rof;
  for (let i = 0; i < N; i++) { const st = trebParts('#000000', { ...trebShot(TREB_THROW * (0.62 + 0.38 * i / (N - 1)) / rof), stone: true }).find(q => q.ball && q.r === TREB_STONE); if (st) out.push([st.ball[0], st.ball[1]]); }
  let d = 0; const T = HALF_TW * Math.SQRT2; for (let i = out.length - 1; i >= 0; i--) { if (i < out.length - 1) d += Math.hypot(out[i][0] - out[i + 1][0], out[i][1] - out[i + 1][1]) * TREB_K * UNIT_SCALE / T; out[i][2] = d; }
  return _slingPath = out;
}
function drawSwooshes(V){
  const dt = Math.max(0, Math.min(10, animTick - _swooshAt)); _swooshAt = animTick; const live = new Set();
  for (const p of projectiles) if (isStoneShot(p)) { live.add(p.id); const s = _swooshes.get(p.id); if (s) s.p = p; else _swooshes.set(p.id, { p, over: 0 }); }   // (a rewind makes every shot anew)
  if (!_swooshes.size) return;
  const q = {}, seen = (x, y) => { const u = Math.round(x), v = Math.round(y); return v >= 0 && v < MAP && u >= 0 && u < MAP && fog[v][u] === 2; };
  X.save(); X.lineJoin = 'round';
  for (const [id, s] of _swooshes) {
    if (!live.has(id) && (s.over += dt * PROJECTILE_TILES_PER_TICK * TPS / 30) > SWOOSH) { _swooshes.delete(id); continue; }
    const p = s.p, D = Math.max(0.5, p.totalDist), head = live.has(id) ? projProg(p, V.ahead) * D : D, now = head + s.over, runs = [[]];
    // a point of it: where on screen, how fresh (0..1), its breadth there
    const add = (x, y, h, at) => { const f = 1 - (now - at) / SWOOSH, a = f > 0 && seen(x, y) && V.P(x, y, h); if (!a || a.behind) { if (runs[runs.length - 1].length) runs.push([]); return; }
      const b = V.P(x, y, h + 8), c = V.P(x + 0.1, y - 0.1, h), px = Math.max(Math.hypot(b.sx - a.sx, b.sy - a.sy) / 8, Math.hypot(c.sx - a.sx, c.sy - a.sy) / (0.2 * HALF_TW)); runs[runs.length - 1].push([a.sx, a.sy, f, SWOOSH_W * px * (0.25 + 0.75 * f), at]); };
    projAt(p, 0, V.shot, q); const [F] = projEnds(p, V.shot), L = Math.hypot(q.gx, q.gy) || 1, ux = q.gx / L, uy = q.gy / L, S = slingPath(), end = S[S.length - 1], k = TREB_K * UNIT_SCALE, T = HALF_TW * Math.SQRT2;
    for (const [fw, up, d] of S.slice(0, -1)) add(F[0] + ux * (fw - end[0]) * k / T, F[1] + uy * (fw - end[0]) * k / T, F[2] + (up - end[1]) * k * V.shot.hk, -d);
    const n = Math.max(2, Math.ceil(head * 2)), stop = Math.max(0, head - (live.has(id) ? 0.08 : 0));   // (it ends inside the stone)
    for (let i = 0; i <= n; i++) { const at = stop * i / n; projAt(p, at / D, V.shot, q); add(q.x, q.y, q.h, at); }
    for (const R of runs) if (R.length > 1) swoosh(R);
  }
  X.restore();
}
// One stretch of it: a tapering band and two thin streaks riding in it, each point as faint as it is old
function swoosh(R){
  for (let k = 0; k < 5; k++) R = R.map((p, i) => { const u = R[i - 1], v = R[i + 1]; return !u || !v || p[4] < -1.6 || p[4] > 1.6 ? p : [(u[0] + 2 * p[0] + v[0]) / 4, (u[1] + 2 * p[1] + v[1]) / 4, p[2], p[3], p[4]]; });   // (out of the sling in one bend)
  const a = R[0], z = R[R.length - 1], dx = z[0] - a[0], dy = z[1] - a[1], l2 = dx * dx + dy * dy || 1, N = R.map((p, i) => { const u = R[Math.max(0, i - 1)], v = R[Math.min(R.length - 1, i + 1)], x = v[0] - u[0], y = v[1] - u[1], l = Math.hypot(x, y) || 1; return [-y / l, x / l]; });
  const ink = (c, k) => { const g = X.createLinearGradient(a[0], a[1], z[0], z[1]); let last = 0; for (const p of R) { last = Math.max(last, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)); g.addColorStop(last, `rgba(${c},${(k * p[2] ** 1.2).toFixed(3)})`); } return g; };
  const band = (off, w, fill) => { X.beginPath(); R.forEach((p, i) => X[i ? 'lineTo' : 'moveTo'](p[0] + N[i][0] * p[3] * (off + w), p[1] + N[i][1] * p[3] * (off + w))); for (let i = R.length - 1; i >= 0; i--) X.lineTo(R[i][0] + N[i][0] * R[i][3] * (off - w), R[i][1] + N[i][1] * R[i][3] * (off - w)); X.closePath(); X.fillStyle = fill; X.fill(); };
  band(0, 1, ink('250,240,214', 0.6)); band(0.55, 0.13, ink('255,255,255', 0.85)); band(-0.45, 0.1, ink('255,255,255', 0.7));
}

function drawProjectiles() {
  drawSwooshes({ shot: PROJ_2D, ahead: projAhead2D(), P: (x, y, h) => { const s = mapToScreen(x, y); return { sx: s.sx, sy: s.sy + HALF_TH - h }; } });
  X.save();
  const ahead = projAhead2D(), o = _po, q = _pq, scr = o2 => { const s = mapToScreen(o2.x, o2.y); return [s.sx, s.sy + HALF_TH - o2.h]; };
  projectiles.forEach(p => {
    if (!projVisible(p)) return;
    const prog = projProg(p, ahead); projAt(p, prog, PROJ_2D, o);
    const [sx, sy] = scr(o);
    if (isOffscreen(sx, sy, 40)) return;
    // Its screen tangent: the ground run (iso) against the climb — it points along its true path, launch to impact
    const isoG = toIso(o.gx, o.gy), screenAngle = Math.atan2(isoG.iy - o.dh, isoG.ix), ca = Math.cos(screenAngle), sa = Math.sin(screenAngle), px2 = -sa, py2 = ca;
    if (isStoneShot(p)) { drawStoneShot(p, sx, sy, prog); return; }
    // the air it parts: a short trail back along the arc it came by, fading, from
    // its nock, the 14px shaft back along the path in prog (by the tangent's screen length a unit)
    const D = Math.max(0.5, p.totalDist), step = 0.28 / D, n = 4, scrLen = Math.hypot(isoG.ix, isoG.iy - o.dh), T1 = HALF_TW * Math.SQRT2,
      // (as long as it looks from here: shorter flying up or down the screen)
      LEN = ARROW_LEN_2D * Math.max(0.35, Math.min(1, scrLen / (Math.hypot(o.gx * T1, o.gy * T1, o.dh) || 1))), tail = LEN / Math.max(1, scrLen);
    let prev = [sx - ca * LEN, sy - sa * LEN];
    X.lineCap = 'round';
    for (let i = 1; i <= n; i++) { const pr = prog - tail - i * step; if (pr <= 0) break;
      projAt(p, pr, PROJ_2D, q); const pt = scr(q), f = 1 - i / (n + 1);
      X.strokeStyle = 'rgba(255,255,255,' + (0.4 * f) + ')'; X.lineWidth = 1.8 * f + 0.4;
      X.beginPath(); X.moveTo(prev[0], prev[1]); X.lineTo(pt[0], pt[1]); X.stroke(); prev = pt; }

    // (its feathers: an archer's, once the team has Fletching; a tower's or Town Center's fly bare)
    const sn = p.attackerSnap, fl = sn && sn.utype === 'archer' && hasUpgrade(sn.team, 'fletching'), k = UNIT_SCALE, R = arrowParts([-ca * LEN / k, -sa * LEN / k], [0, 0], fl), ol = 2.2 / k;
    X.save(); X.translate(sx, sy); X.scale(k, k); X.lineJoin = X.lineCap = 'round'; X.strokeStyle = '#000';
    const line = (w, c) => { X.lineWidth = w; X.strokeStyle = c; X.beginPath(); X.moveTo(...R.shaft[0]); X.lineTo(...R.shaft[1]); X.stroke(); }, shape = (ps, c, w = ol) => { X.beginPath(); trace(ps)(); X.strokeStyle = '#000'; X.lineWidth = w; X.stroke(); X.fillStyle = c; X.fill(); };
    line(2 * R.r + ol, '#000'); for (const v of R.vanes) shape(v, teamColorLight(sn.team), 1.3); line(2 * R.r + 0.25, ARROW_SHAFT); shape(R.head, '#dde3ea'); X.restore();
  });
  X.restore();
}
// A trebuchet's stone in flight: the sling's stone (its size, its grey), a lumpy rock of 7 corners (seeded by its shot)
// tumbling end over end as it goes (a turn every ~2.5 tiles, rolling the way it flies), lit from the upper left, cracked
function stoneCorners(id){ const out = []; for (let i = 0; i < 7; i++) { const a = (i + 0.5 * ((id * 7 + i * 13) % 5) / 5) / 7 * Math.PI * 2; out.push([Math.cos(a), Math.sin(a), 0.78 + 0.3 * (((id * 31 + i * 17) % 11) / 10)]); } return out; }
function drawStoneShot(p, sx, sy, prog){
  const C = stoneCorners(p.id), r = TREB_STONE * TREB_K * UNIT_SCALE, spin = prog * p.totalDist * 2.5 * (toIso(p.tx - p.startX, p.ty - p.startY).ix >= 0 ? 1 : -1);
  const pts = C.map(([cx, cy, k]) => { const c = Math.cos(spin), s = Math.sin(spin); return [sx + (cx * c - cy * s) * r * k, sy + (cx * s + cy * c) * r * k * 0.92]; });
  const path = () => { X.beginPath(); X.moveTo(...pts[0]); for (const q of pts.slice(1)) X.lineTo(...q); X.closePath(); };
  X.lineJoin = 'round'; path(); X.fillStyle = '#8f8a80'; X.fill(); X.strokeStyle = '#000'; X.lineWidth = 1.3; X.stroke();
  X.save(); path(); X.clip();
  X.fillStyle = '#aaa59a'; X.beginPath(); X.arc(sx - r * 0.45, sy - r * 0.45, r * 0.85, 0, Math.PI * 2); X.fill();       // its lit side
  X.fillStyle = '#76716a'; X.beginPath(); X.arc(sx + r * 0.75, sy + r * 0.7, r * 0.75, 0, Math.PI * 2); X.fill();        // its shaded underside
  const a = spin + 0.6; X.strokeStyle = 'rgba(40,36,30,0.55)'; X.lineWidth = 0.8;
  X.beginPath(); X.moveTo(sx - Math.cos(a) * r, sy - Math.sin(a) * r); X.lineTo(sx + Math.cos(a + 0.5) * r * 0.2, sy + Math.sin(a + 0.5) * r * 0.2); X.lineTo(sx + Math.cos(a) * r * 0.9, sy + Math.sin(a) * r * 0.9); X.stroke();
  X.restore(); path(); X.strokeStyle = '#000'; X.lineWidth = 1.3; X.stroke();
}

// ---- A group's flag (js/ui.js, armyGroups) ----
// The Group button's banner, hovering over the middle of the group; its own player's alone. A mark drawn over everything,
// the same in both views; a click on it takes the group (js/input.js, groupFlagUnder).
const FLAG_INK = '#23171c', FLAG_UP = 92, FLAG_REACH = 7, groupFlags = new Map();   // (FLAG_UP: its bar over the ground, px; groupFlags: number → where it hangs, eased)
// the middle of the group's main body: those within FLAG_REACH tiles of its most central one (a straggler doesn't drag it off)
function groupMiddle(U){
  const mid = k => U.map(u => u[k]).sort((a, b) => a - b)[U.length >> 1], mx = mid('x'), my = mid('y'), d = (u, x, y) => Math.hypot(u.x - x, u.y - y);
  const c = U.reduce((a, b) => d(b, mx, my) < d(a, mx, my) ? b : a), near = U.filter(u => d(u, c.x, c.y) <= FLAG_REACH);
  return { x: near.reduce((a, u) => a + u.x, 0) / near.length, y: near.reduce((a, u) => a + u.y, 0) / near.length };
}
// where a flag shows, in the view's px, and how large: as the ground there, never smaller than its own size on screen
function groupFlagAt(f){
  const o = window.world3D ? 0.5 : 0, a = mapToScreen(f.x + o, f.y + o), b = mapToScreen(f.x + o + 1, f.y + o), k = Math.min(2.5, Math.hypot(a.sx - b.sx, a.sy - b.sy) / Math.hypot(HALF_TW, HALF_TH));
  return { x: a.sx, y: a.sy + (window.world3D ? 0 : HALF_TH) - FLAG_UP * k, s: Math.max(k, 1 / ZOOM) };
}
function drawGroupFlags(){
  for (const n of groupFlags.keys()) if (!armyGroups.has(n)) groupFlags.delete(n);
  if (!armyGroups.size || window.__cleanFrame) return;
  const now = performance.now(), on = selected.length ? groupOfSelection() : 0, rect = window.world3D ? X.canvas.getBoundingClientRect() : null;
  for (const n of armyGroups.keys()) {
    const U = groupUnits(n).filter(u => !u.garrisonedIn); if (!U.length) { groupFlags.delete(n); continue; }
    const m = groupMiddle(U); let f = groupFlags.get(n); if (!f) groupFlags.set(n, f = { ...m, at: now });
    const e = Math.hypot(m.x - f.x, m.y - f.y) > 12 ? 1 : 1 - Math.exp(-(now - f.at) / 160); f.x += (m.x - f.x) * e; f.y += (m.y - f.y) * e; f.at = now;
    const p = groupFlagAt(f); f.px = rect ? { x: rect.left + p.x, y: rect.top + p.y, s: p.s } : null;
    if (p.x < -60 || p.x > W + 60) { if (rect) continue; }
    X.save(); X.translate(p.x, p.y + Math.sin(animTick * 0.05 + n) * p.s); X.scale(p.s, p.s); bannerMark(n, teamColor(myTeam), on === n, Math.sin(animTick * 0.07 + n * 1.7)); X.restore();
  }
}
// the bar at (0, 0), the cloth hung from it: t sways its point; lit: the group in hand
function bannerMark(n, col, lit, t){
  const P = new Path2D(`M-8.5 1H8.5V16L${t} 21.5L-8.5 16z`), bar = (w, c) => { X.lineWidth = w; X.strokeStyle = c; X.beginPath(); X.moveTo(-10, 0); X.lineTo(10, 0); X.stroke(); };
  X.lineJoin = X.lineCap = 'round'; if (lit) { X.strokeStyle = '#fff'; X.lineWidth = 4.5; X.stroke(P); bar(6.4, '#fff'); }
  X.fillStyle = col; X.fill(P); X.fillStyle = '#f5d77a'; X.fillRect(-8, 1.8, 16, 2); X.strokeStyle = FLAG_INK; X.lineWidth = 1.5; X.stroke(P); bar(3.8, FLAG_INK); bar(2, '#c98a2c');
  X.fillStyle = '#fff3cf'; X.font = 'bold 13.5px Georgia,serif'; X.textAlign = 'center'; X.textBaseline = 'alphabetic'; X.fillText(n, 0, 15);
}
