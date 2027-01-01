// ---- True-silhouette selection outline ----
// Renders the entity's exact silhouette into an offscreen buffer, dilates it
// by 2px in 8 directions, then subtracts the original — leaving a clean
// ring, which is blit onto the main canvas on top of everything drawn so far.
//
// This MUST be called from inside render()'s own X.save()/scale(ZOOM)/
// X.restore() block — i.e. call sites, drawUnit/drawBuilding themselves, and
// this function all need to agree on which side of that transform they're
// operating on. Every position here is computed exactly the way drawUnit/
// drawBuilding compute theirs: logical (unscaled) pixels, ZOOM never
// multiplied in manually. That's deliberate, not an oversight — an earlier
// version of this drew the ring AFTER X.restore() (outside the transform)
// and re-applied ZOOM by hand, which sounds equivalent but isn't: the real
// sprite's position gets Math.round()'ed BEFORE the canvas scales it by
// ZOOM (round-then-scale, since it's drawn inside the transform), while the
// manual version rounded AFTER multiplying by ZOOM (scale-then-round).
// Those two only agree when camX/camY land on exact integers, which is
// rare during scrolling/following — the rest of the time the ring would
// drift up to half a zoom-level's worth of pixels off the sprite, in a
// different direction every frame as the camera moves. That drift is what
// "glitchy" was: not a buffer-management bug, a coordinate-space mismatch.
// Once both the sprite and its ring are positioned by the SAME transform,
// they can't disagree — so this needs no manual ZOOM math at all, only
// dpr (device pixel ratio, for crisp buffers on retina screens), which is
// an orthogonal concern from gameplay zoom.
const SIL_UNIT_SIZE = 112; // logical px — covers any unit (widest: the trade cart's RECENTERED wagon+ox composite, ~±42)
// the dragon outgrows it (tail ~±120 across, wings ~110 up at the 2D model's scale): its own box, anchor 200 from the top
const SIL_DRAGON_SIZE = 320, SIL_DRAGON_ANCHOR_Y = 200;
// Covers the largest building's full drawn silhouette. Measured extents of the
// 4x4 Town Center from its anchor (footprint-top): ~129px each side, ~102px
// above, ~94px below (the annex posts hang below the footprint). 340 with the
// 0.62 anchor split below gives ±170 / 211 above / 129 below — margin on all
// sides. (Was 300 at a 0.72 split → only 84px below, which clipped the posts.)
const SIL_BLDG_SIZE = 340;

let _silMaskC=null,_silMaskX=null; // logical-pixel user space (scale(_silSS) applied)
let _silFlatC=null,_silFlatX=null; // physical px, no extra scale
let _silRingC=null,_silRingX=null;
let _silSS=0,_silAllocW=0,_silAllocH=0; // tracks what the buffers were last built for

// Every other shape in this renderer is drawn with vector calls (arc/lineTo/
// etc.) directly under the active X.scale(ZOOM,ZOOM) transform, so it's
// re-evaluated at whatever the current zoom is and never blurs. This ring
// is the one raster bitmap in the pipeline — captured once into an offscreen
// buffer, then composited through that same ZOOM transform — so if the
// buffer's own pixel density doesn't keep up with ZOOM, the browser ends up
// stretching a low-res bitmap and it visibly softens at higher zoom. The
// supersample factor is dpr * ZOOM (not just dpr) so the buffer always has
// enough physical pixels for however zoomed-in the game currently is.
//
// ZOOM is quantized up to the nearest quarter-step before feeding into this,
// so a smooth mouse-wheel zoom doesn't force a buffer reallocation on every
// single frame — only when crossing a quarter-zoom boundary. (Buffers are
// also grow-only/reused across frames when the requested size already fits,
// same as before — this is purely about how many physical pixels a given
// requested size actually gets.)
function _silSuperSample(){
  // dpr capped at 2: the ring is a soft 2px glow, so dpr-3 phones gain no
  // visible sharpness from the extra pixels — only 2.25x the fill cost.
  return Math.max(0.5, Math.ceil(Math.min(dpr,2)*ZOOM*4)/4);
}

function _silEnsure(cssW,cssH){
  let ss=_silSuperSample();
  let needW=Math.max(_silAllocW,cssW), needH=Math.max(_silAllocH,cssH);
  // Rebuild if the supersample factor changed OR we need a bigger canvas in
  // either dimension (only grow each dimension independently, never shrink
  // — same reuse-across-calls logic as before, just 2D now: a merged
  // group's bounding box is rarely square).
  if(_silMaskC && _silSS===ss && _silAllocW>=needW && _silAllocH>=needH) return;
  _silSS=ss; _silAllocW=needW; _silAllocH=needH;
  let physW=Math.ceil(needW*ss), physH=Math.ceil(needH*ss);
  function mk(){ let c=document.createElement('canvas');c.width=physW;c.height=physH;return c; }
  _silMaskC=mk(); _silMaskX=_silMaskC.getContext('2d');
  _silMaskX.scale(ss,ss);           // logical-pixel user space on the mask
  _silFlatC=mk(); _silFlatX=_silFlatC.getContext('2d'); // physical px
  _silRingC=mk(); _silRingX=_silRingC.getContext('2d'); // physical px
}

// Where a selected entity's silhouette sits on screen, in the same
// logical-pixel space drawUnit/drawBuilding themselves draw in — used both
// to union a bounding box across a whole selection and to know where to
// place this one entity within a shared buffer. Returns null if the entity
// isn't eligible for an outline at all (garrisoned, wrong type, fogged, or
// scrolled off-screen) so callers can filter with a plain .filter(Boolean).
function _outlineExtent(e){
  if(!e||e.garrisonedIn) return null;
  const isUnit=e.type==='unit', isBldg=e.type==='building';
  if(!isUnit&&!isBldg) return null;

  let f = isBldg ? buildingFogLevel(e) : (()=>{
    let ex=Math.round(e.x),ey=Math.round(e.y);
    return (fog[ey]&&fog[ey][ex]!==undefined)?fog[ey][ex]:0;
  })();
  if(f!==2) return null;

  if (isUnit && e.utype === 'seadragon') return null;   // (its body runs ten tiles from its head: no box to hold it — no outline ring)
  const big = isUnit && e.utype === 'dragon';
  const cssPx  = big ? SIL_DRAGON_SIZE : isUnit ? SIL_UNIT_SIZE : SIL_BLDG_SIZE;
  const anchorX = cssPx/2;
  const anchorY = big ? SIL_DRAGON_ANCHOR_Y : isUnit ? 66 : cssPx*0.62; // 211px above / 129px below the footprint top

  // mapToScreen (js/iso.js), never inline camera math: the anchors must
  // round through the SAME quantized display camera drawUnit/drawBuilding
  // used, or the ring sits 1px off its sprite at some pan offsets.
  let sx, sy;
  if(isUnit){
    const a=unitAnchorLogical(e); // shared with the input hit-tests, so they agree by construction
    sx=a.x; sy=a.y;
  } else {
    const b=BLDGS[e.btype];
    const p=groundToScreen(e.x+b.w/2, e.y+b.h/2);
    const bhh=(e.h||b.h)*HALF_TH;
    sx=Math.round(p.sx);
    sy=Math.round(p.sy-bhh);
  }
  if(isOffscreen(sx,sy,cssPx)) return null;

  return {
    e, isUnit, cssPx, anchorX, anchorY, sx, sy,
    left: sx-anchorX, top: sy-anchorY,
    right: sx+(cssPx-anchorX), bottom: sy+(cssPx-anchorY)
  };
}

// A picked resource's (input.js selectedResource) — its art (a tree, ore, a bush) round its tile's top corner, as
// drawTreeEntity/drawTileResource draw it; a school (fish swim, no standing art): its tile.
function _outlineExtentRes(r){
  if(!r) return null;
  const p=mapToScreen(r.x,r.y), sx=Math.round(p.sx), sy=Math.round(p.sy), cssPx=SIL_BLDG_SIZE, anchorX=cssPx/2, anchorY=cssPx*0.62;
  if(isOffscreen(sx,sy,cssPx)) return null;
  return { res:r, isUnit:false, cssPx, anchorX, anchorY, sx, sy, left:sx-anchorX, top:sy-anchorY, right:sx+(cssPx-anchorX), bottom:sy+(cssPx-anchorY) };
}
// Step 1 of a ring: every entity of `infos` drawn into ctx (already transformed to the buffer's logical space), each
// at its own offset from the buffer origin (originLeft, originTop) — the shared mask a ring dilates.
function _drawInfosMask(ctx, infos, originLeft, originTop, stubs=false){
  const sv={X,camX,camY,W,H,topH,ZOOM};
  X=ctx; W=2000; H=2000; topH=0; ZOOM=1;
  // Flag the re-invocation of the REAL drawUnit/drawBuilding below as a
  // mask pass: drawUnit checks this to suppress its side effects (facing
  // hysteresis advancement, particle spawns, swing-cycle bookkeeping) and
  // its floating overlays (HP bar, idle "?"), which would otherwise run
  // twice per frame for selected entities / be rasterized into the outline.
  window._maskDraw=true;
  window._flatDraw=true;   // (its own camera, set from each entity's flat spot: no hill lift — js/iso.js)
  window._footDraw=!stubs;   // (a building's footprint is part of its outline: drawBuilding)
  window._selOutline=!stubs; // this pass IS a selection/behind outline — buildings drawn here skip their wall-link stubs (drawsWallStubs); a wall run behind trees keeps them (one joined shape)
  try{
    infos.forEach(info=>{
      const {e,isUnit,anchorX,anchorY,sx,sy}=info;
      // Where this entity's own anchor point lands inside the shared
      // buffer — its anchor offset by the buffer's screen origin instead
      // of always (anchorX,anchorY).
      const bufAnchorX = sx-originLeft, bufAnchorY = sy-originTop;
      if(info.res){ const r=info.res, iso=toIso(r.x,r.y);
        camX=iso.ix+W/2-bufAnchorX; camY=iso.iy+H/2-bufAnchorY;
        if(r.relic) drawRelicAt(r.relic);
        else if(r.t===TERRAIN.FOREST) drawTreeEntity(r.x,r.y);
        else if(r.t===TERRAIN.FISH){ const q=mapToScreen(r.x,r.y); X.fillStyle='#000'; X.beginPath(); X.moveTo(q.sx,q.sy); X.lineTo(q.sx+HALF_TW,q.sy+HALF_TH); X.lineTo(q.sx,q.sy+TH); X.lineTo(q.sx-HALF_TW,q.sy+HALF_TH); X.closePath(); X.fill(); }
        else drawTileResourceAt(r.x,r.y);
      } else if(isUnit){
        const {ox,oy}=getUnitGroupOffset(e.id);
        const iso=toIso(e.x,e.y);
        camX=iso.ix+W/2-(bufAnchorX-ox);
        camY=iso.iy+H/2+HALF_TH-(bufAnchorY-oy);
        drawUnit(e);
      } else {
        const b=BLDGS[e.btype];
        const iso=toIso(e.x+b.w/2, e.y+b.h/2);
        const bhh=(e.h||b.h)*HALF_TH;
        camX=iso.ix+W/2-bufAnchorX;
        camY=iso.iy+H/2-bhh-bufAnchorY;
        drawBuilding(e);
      }
    });
  } finally {
    window._maskDraw=false;
    window._flatDraw=false;
    window._selOutline=false;
    window._footDraw=false;
    X=sv.X; camX=sv.camX; camY=sv.camY;
    W=sv.W; H=sv.H; topH=sv.topH; ZOOM=sv.ZOOM;
  }
}

// Renders every entity in `infos` into ONE shared buffer (each at its own
// offset within it), flattens+dilates+subtracts ONCE for the whole group,
// then blits the result — this is what makes touching/adjacent selected
// entities merge into a single continuous outline instead of showing a
// visible seam where two individually-dilated rings overlap. `bufW`/`bufH`
// is the buffer size (logical px); `originLeft`/`originTop` is where that
// buffer's (0,0) sits on screen.
// Color WHITE: the selection ring (a yellow one collided with the yellow team's behind-building outlines).
function _renderRingGroup(infos, originLeft, originTop, bufW, bufH, color='#ffffff'){
  _silEnsure(bufW,bufH);
  const ss = _silSuperSample();
  const physW = Math.ceil(bufW*ss), physH = Math.ceil(bufH*ss);

  // ── Step 1: render every entity's exact shape into the shared mask,
  // each positioned at its own offset within the group's buffer. ──────────
  _silMaskX.clearRect(0,0,bufW+2,bufH+2);   // (past its last, broken pixel: what an earlier ring left there would show as a line)
  _drawInfosMask(_silMaskX, infos, originLeft, originTop);

  // ── Step 2: flatten mask to a solid-color silhouette ──────────────────
  _silFlatX.clearRect(0,0,physW,physH);
  _silFlatX.globalCompositeOperation='source-over';
  _silFlatX.fillStyle=color;
  _silFlatX.fillRect(0,0,physW,physH);
  _silFlatX.globalCompositeOperation='destination-in';
  // 9-arg drawImage: copy only the first physW×physH pixels of the mask
  // (the buffer may be larger than needed if a bigger group/building was
  // previously selected — grow-only reuse).
  _silFlatX.drawImage(_silMaskC,0,0,physW,physH, 0,0,physW,physH);
  _silFlatX.globalCompositeOperation='source-over';

  // ── Step 3: dilate by ~2 logical px, subtract original → ring ─────────
  // The offset is in PHYSICAL pixels (this buffer's own space), so it's
  // scaled by `ss` too — otherwise the ring would visibly get THINNER as
  // ss grows with zoom (2 physical px is a smaller and smaller logical
  // distance at higher resolution). This keeps the ring's on-screen
  // thickness constant regardless of zoom or dpr.
  //
  // The "dilate" is approximated by stamping the silhouette at several
  // points around a circle and taking their union — a real circular
  // dilation would need every point on that circle, so a small sample
  // count leaves visible seams: at a CONVEX/pointy feature (top of the
  // head, a weapon tip, the dot of the question mark), the union of a few
  // shifted copies of that point doesn't blend into a smooth cap — it
  // shows as a cluster of small facet "peaks", one per sample direction.
  // At a CONCAVE dip between features, a sparse sample set sometimes
  // doesn't bridge the gap at all, leaving a thin transparent notch. 8
  // samples is much cheaper, but can expose those notches on sharper
  // silhouettes. Since this now runs ONCE per group instead of once per
  // entity, merging several units together is still cheaper than outlining
  // them separately.
  const R=2*ss;
  const DIRS=4; // perf test: was 8 — right/down/left/up wraps the whole shape
  _silRingX.clearRect(0,0,physW,physH);
  _silRingX.globalCompositeOperation='source-over';
  for(let i=0;i<DIRS;i++){
    let a=i/DIRS*Math.PI*2;
    _silRingX.drawImage(_silFlatC,0,0,physW,physH, Math.cos(a)*R,Math.sin(a)*R,physW,physH);
  }
  _silRingX.globalCompositeOperation='destination-out';
  _silRingX.drawImage(_silFlatC,0,0,physW,physH, 0,0,physW,physH);
  _silRingX.globalCompositeOperation='source-over';

  // ── Step 4: blit ring to screen at its logical-pixel size ─────────────
  // Destination is bufW×bufH logical pixels — the SAME units drawUnit/
  // drawBuilding draw in — so the active X.scale(ZOOM,ZOOM) transform
  // (still in effect; we're inside it) scales this identically to the
  // real sprites. No manual ZOOM multiplication needed here at all.
  X.drawImage(_silRingC,0,0,physW,physH, originLeft, originTop, bufW, bufH);
}


// ---- Cached SOLID-building occluder silhouettes ----
// Buildings don't move, and the occluder mask is drawn at ZOOM=1 (logical
// screen coords, upscaled by the clip step) so a building's silhouette is
// zoom-invariant — bake it once and blit thereafter instead of re-rasterizing
// its vector art per occluder-group every frame. Only the ALPHA SHAPE feeds
// the clip, so team color / age tint / fog darken / build-progress alpha don't
// vary it (build-progress alpha and the floating HP/progress UI are already
// suppressed under _maskDraw). WALL-LIKE pieces (walls/gates/towers) are NOT
// cached: their outline includes neighbour-dependent link stubs (instance
// state not in the key) — they stay on the live drawBuilding path.
// Key axes that DO change the shape: btype, depth-split part, footprint w/h,
// the h override, owner age (materials/keep geometry), and complete (some
// body geometry only draws when finished), the way a Dock faces, and a house's shape among its neighbours. Follows _treeArtCache; render-only,
// no determinism impact.
const _bldgSilCache = new Map();
function _bldgSil(en, part){
  const b = BLDGS[en.btype];
  const age = (typeof teamAge!=='undefined' && teamAge && isPlayerTeam(en.team)) ? (teamAge[en.team]||0) : 0;
  const key = en.btype+'|'+(part||'')+'|'+b.w+'|'+b.h+'|'+(en.h===undefined?'':en.h)+'|'+age+'|'+(en.complete?1:0)+siteKey(en)+(en.btype==='DOCK'?'|'+dockSide(en.x,en.y):'')+houseKey(en);
  let a = _bldgSilCache.get(key);
  if(a) return a;
  // Extents about the footprint-top corner — same generous box the candidate
  // sweep uses (_bsilFillOccBox), so the whole silhouette always fits.
  const halfW = (b.w+b.h)/2*HALF_TW + 14;
  const above = 60 + 18*Math.max(b.w,b.h);
  const below = (b.h + (b.w+b.h)/2)*HALF_TH + 16;
  const ax = Math.ceil(halfW), ay = Math.ceil(above);
  const cv = document.createElement('canvas');
  cv.width = ax + Math.ceil(halfW); cv.height = ay + Math.ceil(below);
  const cx = cv.getContext('2d', { willReadFrequently: true });   // (a CPU canvas: _silGrid reads it)
  // Position a synthetic camera so drawBuilding's footprint-top corner lands
  // at (ax,ay) in the buffer. Big W/H keep isOffscreen (drawBuilding's early
  // bail) from tripping on the far-from-centre anchor.
  const isoC = toIso(en.x+b.w/2, en.y+b.h/2);
  const sv={X,camX,camY,W,H,topH,ZOOM}, svMask=window._maskDraw;
  X=cx; W=4000;H=4000;topH=0;ZOOM=1;
  camX = isoC.ix + W/2 - ax;
  camY = isoC.iy + H/2 - (ay + b.h*HALF_TH);
  window._maskDraw=true; window._flatDraw=true;
  try { drawBuilding(en, part); }
  finally { window._maskDraw=svMask; window._flatDraw=false; X=sv.X;camX=sv.camX;camY=sv.camY;W=sv.W;H=sv.H;topH=sv.topH;ZOOM=sv.ZOOM; }
  const out = document.createElement('canvas'); out.width = cv.width; out.height = cv.height; out.getContext('2d').drawImage(cv, 0, 0);
  a = { canvas: out, ax, ay, grid: _silGrid(cv), gw: Math.ceil(cv.width/SIL_CELL), gh: Math.ceil(cv.height/SIL_CELL) };
  _bldgSilCache.set(key, a);
  return a;
}
// Which SIL_CELL-px squares of a silhouette have anything in them
const SIL_CELL=6;
function _silGrid(cv){
  const w=cv.width, h=cv.height, gw=Math.ceil(w/SIL_CELL), g=new Uint8Array(gw*Math.ceil(h/SIL_CELL));
  const d=cv.getContext('2d').getImageData(0,0,w,h).data;
  for(let py=0,i=3;py<h;py++) for(let px=0;px<w;px++,i+=4) if(d[i]) g[(py/SIL_CELL|0)*gw+(px/SIL_CELL|0)]=1;
  return g;
}
// Is any of a baked silhouette, its corner at (x, y), inside the box?
function _silTouches(sil, x, y, l, t, r, b){
  const x0=Math.max(0,Math.floor((l-x)/SIL_CELL)), x1=Math.min(sil.gw-1,Math.floor((r-x)/SIL_CELL)), y0=Math.max(0,Math.floor((t-y)/SIL_CELL)), y1=Math.min(sil.gh-1,Math.floor((b-y)/SIL_CELL));
  for(let j=y0;j<=y1;j++) for(let i=x0;i<=x1;i++) if(sil.grid[j*sil.gw+i]) return true;
  return false;
}

// The occluders that hide a group, drawn into ctx (already transformed: logical screen coords at ZOOM=1 -> the target).
// Only their alpha matters: it clips the group's ring to where it's really behind something.
function _drawOccluders(ctx, occs){
  const sv={X,ZOOM}; X=ctx; ZOOM=1; window._maskDraw=true;
  try{
    for(const d of occs){
      if(d.type==='tree'){ drawTreeEntity(d.x, d.y, d.part); continue; }
      _drawOccBuilding(d);
    }
  } finally { window._maskDraw=false; X=sv.X; ZOOM=sv.ZOOM; }
}
// One building occluder's shape (X: the clip target, logical screen coords).
function _drawOccBuilding(d){
  const en = proxyEntity(d);
  const part = proxyPart(d);
  // Wall-like pieces (neighbour-dependent stubs) can't be cached — draw live. Everything else blits its baked
  // silhouette at the footprint-top corner drawBuilding would have drawn it at, rounded through mapToScreen as
  // drawBuilding does (the live wall-like branch draws through it too).
  if(isWallLike(en)){ drawBuilding(en, part); return; }
  const sil = _bldgSil(en, part), q = _silSpot(en);
  X.drawImage(sil.canvas, q.x-sil.ax, q.y-sil.ay);
}
function _silSpot(en){ const b=BLDGS[en.btype], p=groundToScreen(en.x+b.w/2, en.y+b.h/2); return { x:Math.round(p.sx), y:Math.round(p.sy)-b.h*HALF_TH }; }
// The clip for BUILDINGS behind trees: what is left of the trees once everything is painted in depth order (occs: draw
// order) — a tree adds its shape, a building rubs out what it covers (and r px round it: where its own ring runs). So
// a building's ring shows only on a tree standing in front of it, never on a tree behind it or on a nearer building.
const _BSIL_RUB=[[0,0],[1,0],[-1,0],[0,1],[0,-1]];
function _drawTreeClip(ctx, occs, r){
  const sv={X,ZOOM}; X=ctx; ZOOM=1; window._maskDraw=true;
  try{
    for(const d of occs){
      if(d.type==='tree'){ X.globalCompositeOperation='source-over'; drawTreeEntity(d.x, d.y, d.part); continue; }
      X.globalCompositeOperation='destination-out';
      for(const [ox,oy] of _BSIL_RUB){ X.save(); X.translate(ox*r, oy*r); _drawOccBuilding(d); X.restore(); }
    }
  } finally { X.globalCompositeOperation='source-over'; window._maskDraw=false; X=sv.X; ZOOM=sv.ZOOM; }
}

// The behind-occluder rings, batched: every group's mask, occluder clip and ring share three atlas canvases (a cell
// each), so the pass is a handful of whole-atlas operations. Per-group canvases cost a GPU flush at every hand-off
// (mask -> flat -> ring -> screen, ~4 per group) — that, not the drawing, was most of the pass.
// jobs: [{infos, l, t, w, h (the group's logical screen rect), color, occs, lead (a units' ring moves with it: infos is the pool's, refilled by the next pass)}]
const BSIL_ATLAS_W=2048;
let _bsilAtlases={};   // by slot: 'units', 'blds'
function _bsilAtlasFor(slot,w,h){
  const A=_bsilAtlases[slot];
  if(A && A.w>=w && A.h>=h) return A;
  const W2=Math.max(w, A?A.w:0), H2=Math.max(h, A?A.h:0);
  const mk=()=>{ const c=document.createElement('canvas'); c.width=W2; c.height=H2; return c; };
  const mask=mk(), clip=mk(), ring=mk();
  return _bsilAtlases[slot]={ w:W2, h:H2, mask, clip, ring, maskX:mask.getContext('2d'), clipX:clip.getContext('2d'), ringX:ring.getContext('2d') };
}
function* _renderBehindRings(jobs, slot='units'){
  if(!jobs.length) return;
  const ss=_silSuperSample(), R=2*ss, PAD=Math.ceil(R)+2;
  // shelf-pack the cells (PAD apart: the dilation never reaches a neighbour)
  let aw=BSIL_ATLAS_W;
  for(const j of jobs){ j.pw=Math.ceil(j.w*ss); j.ph=Math.ceil(j.h*ss); if(j.pw+2*PAD>aw) aw=j.pw+2*PAD; }
  let x=PAD, y=PAD, rowH=0;
  for(const j of jobs){
    if(x+j.pw+PAD>aw && x>PAD){ x=PAD; y+=rowH+PAD; rowH=0; }
    j.cx=x; j.cy=y; x+=j.pw+PAD; if(j.ph>rowH) rowH=j.ph;
  }
  const ah=y+rowH+PAD, A=_bsilAtlasFor(slot,aw,ah), mx=A.maskX, cx=A.clipX, rx=A.ringX;
  mx.setTransform(1,0,0,1,0,0); mx.clearRect(0,0,aw,ah);
  cx.setTransform(1,0,0,1,0,0); cx.clearRect(0,0,aw,ah);
  for(const j of jobs){
    yield;
    // each group's shape, and the occluders in front of it, clipped to its own cell: art spilling past it lands in a
    // neighbour's ring (a stray outline) or outside the cleared area (a stale one, frames later)
    mx.save(); mx.beginPath(); mx.rect(j.cx,j.cy,j.pw,j.ph); mx.clip();
    mx.setTransform(ss,0,0,ss,j.cx,j.cy);
    _drawInfosMask(mx, j.infos, j.l, j.t, !!j.trees);
    mx.restore();
    cx.save(); cx.beginPath(); cx.rect(j.cx,j.cy,j.pw,j.ph); cx.clip();
    cx.setTransform(ss,0,0,ss,j.cx-j.l*ss,j.cy-j.t*ss); // logical screen coords (ZOOM=1) -> the cell
    if(j.trees) _drawTreeClip(cx, j.occs, R/ss); else _drawOccluders(cx, j.occs);
    cx.restore();
  }
  yield;
  // dilate by ~2 logical px (4 shifted copies), cut the shape itself out, keep what's behind an occluder
  rx.setTransform(1,0,0,1,0,0); rx.clearRect(0,0,aw,ah);
  rx.globalCompositeOperation='source-over';
  for(let i=0;i<4;i++){ const a=i/4*Math.PI*2; rx.drawImage(A.mask,0,0,aw,ah, Math.cos(a)*R,Math.sin(a)*R,aw,ah); }
  rx.globalCompositeOperation='destination-out'; rx.drawImage(A.mask,0,0,aw,ah, 0,0,aw,ah);
  rx.globalCompositeOperation='destination-in';  rx.drawImage(A.clip,0,0,aw,ah, 0,0,aw,ah);
  // the team colour, cell by cell (source-atop: only over the ring, and nothing outside the rect is touched)
  rx.globalCompositeOperation='source-atop';
  for(const j of jobs){ rx.fillStyle=j.color; rx.fillRect(j.cx-PAD/2,j.cy-PAD/2,j.pw+PAD,j.ph+PAD); }
  rx.globalCompositeOperation='source-over';
  _blitBehindRings(jobs, slot);
}
// onto the screen at each group's logical size, through the caller's active ZOOM transform
function _blitBehindRings(jobs, slot){ const A=_bsilAtlases[slot]; for(const j of jobs) X.drawImage(A.ring, j.cx,j.cy,j.pw,j.ph, j.l,j.t,j.w,j.h); }
// The rings are kept and shown again for a while (`every` ms), slid with what they are round: a unit's with its unit, the
// buildings' (whose trees only the wind moves, < 0.5 px in that time) with the view. Both reach RING_PAD past the screen
// for that. A frame makes one set or the other, and few new poses with the units' (render): never all at once.
const RING_PAD=96;
let _ringSets={ units:{ every:45, view:'', at:0, x:0, y:0, jobs:[] }, blds:{ every:300, view:'', at:0, x:0, y:0, jobs:[] } };
// (a second view drawn beside the first keeps rings of its own: drawPanes, js/render.js)
let _ringsOther={ sets:{ units:{ every:45, view:'', at:0, x:0, y:0, jobs:[] }, blds:{ every:300, view:'', at:0, x:0, y:0, jobs:[] } }, atlases:{} };
function swapRings(){ const o=_ringsOther; _ringsOther={ sets:_ringSets, atlases:_bsilAtlases }; _ringSets=o.sets; _bsilAtlases=o.atlases; }
const _ringView=()=>[ZOOM,dpr,W,H,topH,selected.length,selected.length?selected[0].id+','+selected[selected.length-1].id:''].join();
// (late: how many times over its time a set may run; longer too while poses are coarse. A view on the move may outrun the
// ready margin as far again: what's new shows its ring a tenth of a second in from the edge, and makes half as many)
const _ringX=()=>camDX()-W/2, _ringY=()=>camDY()-H/2-topH;   // (the view's corner: a strip of a scene has another middle)
function ringsDue(slot, late=1){ const L=_ringSets[slot]; return performance.now()-L.at>=L.every*late*(viewMoving?3:poseCoarse?1.6:1) || Math.max(Math.abs(_ringX()-L.x),Math.abs(_ringY()-L.y))>=RING_PAD*(viewMoving?2:1) || L.view!==_ringView(); }
function* _makeRings(slot, jobs){ _ringSets[slot].view=''; yield* _renderBehindRings(jobs, slot);   // (left half made: none of it is shown again)
  Object.assign(_ringSets[slot], { view:_ringView(), at:performance.now(), x:_ringX(), y:_ringY(), jobs }); }
function _slideRings(slot){
  const L=_ringSets[slot], A=_bsilAtlases[slot], cx=L.x-_ringX(), cy=L.y-_ringY(); if(!L.view) return;
  for(const j of L.jobs){ let dx=cx, dy=cy;
    if(slot==='units'){ const i=j.lead, e=i.e; if(e.hp<=0||e.garrisonedIn) continue; const a=unitAnchorLogical(e); dx=a.x-i.sx; dy=a.y-i.sy; }
    X.drawImage(A.ring, j.cx,j.cy,j.pw,j.ph, j.l+dx,j.t+dy,j.w,j.h); }
}

// AoE2-style white silhouette ring for selected units and buildings. Call
// from inside render()'s active ZOOM transform (see the big comment above
// _silSuperSample for why) — right after the main entity loop is the
// natural spot, matching where the ring needs to land relative to
// everything else painted that frame.
//
// Entities whose silhouettes are close together share ONE buffer and get
// dilated as a single unioned shape (_renderRingGroup), so touching or
// overlapping selected units read as one continuous outline around the
// group instead of two individually-dilated rings meeting at a visible seam.
//
// One shared buffer is used for ANY multi-entity selection, clamped to the
// visible viewport. The buffer cost is bounded by the screen (one flatten +
// dilate pass), not by the number selected — so selecting a 400-unit army
// costs the same as selecting a screenful of anything else. (Per-entity
// buffers would be O(N) offscreen churn; every member is already on-screen
// — _outlineExtent drops off-screen ones — so clamping the union box to
// the viewport loses nothing, and far-apart rings still don't touch.)
// The trebuchets throwing from the fog (trebShades, js/render-units.js): each one's shape, flat and dark.
function drawTrebShades(){
  const S = 200, ax = 100, ay = 130;
  for (const { e, a, dark } of trebShades()) {
    const p = unitAnchorLogical(e); if (isOffscreen(p.x, p.y, S)) continue;
    _silEnsure(S, S); const n = Math.ceil(S * _silSuperSample());
    _silMaskX.clearRect(0, 0, S + 2, S + 2); _drawInfosMask(_silMaskX, [{ e, isUnit: true, anchorX: ax, anchorY: ay, sx: p.x, sy: p.y }], p.x - ax, p.y - ay);
    _silFlatX.clearRect(0, 0, n, n); _silFlatX.fillStyle = SHADE_COL[dark ? 1 : 0]; _silFlatX.fillRect(0, 0, n, n);
    _silFlatX.globalCompositeOperation = 'destination-in'; _silFlatX.drawImage(_silMaskC, 0, 0, n, n, 0, 0, n, n); _silFlatX.globalCompositeOperation = 'source-over';
    X.save(); X.globalAlpha = 0.9 * a; X.drawImage(_silFlatC, 0, 0, n, n, p.x - ax, p.y - ay, S, S); X.restore();
  }
}
function drawOutlines(){
  if(!selected.length){ const info=_outlineExtentRes(selectedResource()); if(info) _renderRingGroup([info], info.left, info.top, info.cssPx, info.cssPx); return; }
  let infos = selected.map(_outlineExtent).filter(Boolean);
  if(infos.length===0) return;

  if(infos.length===1){
    let info=infos[0];
    _renderRingGroup([info], info.left, info.top, info.cssPx, info.cssPx);
    return;
  }

  let minLeft=Math.min(...infos.map(i=>i.left)), minTop=Math.min(...infos.map(i=>i.top));
  let maxRight=Math.max(...infos.map(i=>i.right)), maxBottom=Math.max(...infos.map(i=>i.bottom));

  // Clamp the union box to the visible region (same bounds isOffscreen uses),
  // plus a little slack for the dilation ring. Keeps the shared buffer at most
  // viewport-sized no matter how far apart the members are.
  const M = 4;
  const hw=(W/2)/ZOOM, hh=(H/2)/ZOOM, cyv=H/2+topH;
  minLeft   = Math.max(minLeft,   W/2 - hw - M);
  maxRight  = Math.min(maxRight,  W/2 + hw + M);
  minTop    = Math.max(minTop,    cyv - hh - M);
  maxBottom = Math.min(maxBottom, cyv + hh + M);
  let spanW=maxRight-minLeft, spanH=maxBottom-minTop;
  if(spanW<=0 || spanH<=0) return;

  _renderRingGroup(infos, minLeft, minTop, spanW, spanH);
}

// ---- Behind-occluder team-color OUTLINES ----
// A unit whose sortVal loses to an occluder (building OR tree) is hidden by it;
// like AoE2, show a team-color OUTLINE of the occluded unit through it. Candidate
// units + occluders are collected by render()'s dispatch loop at the draw call
// sites, so fog/scouted/garrison rules are inherited. Reuses the selection-ring
// path (render shape -> dilate -> ring) clipped to the occluder pixels — no
// per-unit intersection, no per-group offscreen compositing. Must run inside
// render()'s active ZOOM transform (same round-then-scale contract as the ring).
const _bsilOccBoxes = [];      // pooled occluder bbox records, refilled each frame
const _bsilGroups = new Map(); // key (team|occluder-set) -> pooled group record
const _bsilGroupPool = [];     // reused {team,occIdx[],infos[]} records across frames
const _occIdxScratch = [];     // indices of occluders in front of the current unit
// A unit's painted extent about its anchor [left, right, top, bottom] (logical px; measured over every facing and pose;
// on foot, the body alone: a raised tool's tip behind a leaf brings no ring on) — the occluder-overlap test's box. Others use the full draw buffer.
const BSIL_FOOT=[-20,20,-56,10], BSIL_RIDER=[-36,36,-72,16], BSIL_CART=[-48,48,-52,18];
const BSIL_BODY={ villager:BSIL_FOOT, militia:BSIL_FOOT, spearman:BSIL_FOOT, archer:BSIL_FOOT, scout:BSIL_RIDER, knight:BSIL_RIDER, ram:BSIL_CART, tradecart:BSIL_CART };

// Screen bbox of an occluder drawable (building/gate/market part proxy, or a
// tree) — generous: sortVal decides "in front", pixels decide overlap (the clip
// mask trims the ring to real occluder pixels). A false positive draws a ring
// nobody sees, so a building with a baked silhouette (rec.sil, its corner at
// silX, silY) or a crown (rx, ry about ox, oy) is asked for its true shape too.
function _bsilFillOccBox(rec, d, sil=true){
  rec.sortVal = d.sortVal; rec.sil = null; rec.rx = 0;
  if(d.type==='tree'){
    // 1-tile canopy; box from the tile's screen anchor (mapToScreen, same as
    // drawTreeEntity), padded up for the canopy and down to the trunk base.
    const p = mapToScreen(d.x, d.y);
    const ax = Math.round(p.sx), ay = Math.round(p.sy), cy = ay + HALF_TH;
    // (each part its own box, padded for its nudge and sway: the narrow trunk; the canopy, by the tree's own size)
    const k = treeSize(d.x, d.y);
    if (d.part === 'trunk') { rec.left = ax-14; rec.right = ax+14; rec.top = cy-62; rec.bottom = cy+10; }
    else if (d.part === 'crown') { const hw = 40*k + 9; rec.left = ax-hw; rec.right = ax+hw; rec.top = cy-88*k-6; rec.bottom = cy-14;
      rec.ox = ax; rec.oy = cy-50*k; rec.rx = 32*k+14; rec.ry = 36*k+4; }   // (a crown is round: the oval every shape of it fits, swaying too)
    else { rec.left = ax-(HALF_TW+18); rec.right = ax+(HALF_TW+18); rec.top = cy-125; rec.bottom = cy+10; }
    return;
  }
  const en = proxyEntity(d);
  const b = BLDGS[en.btype];
  const fw = en.w||b.w, fh = en.h||b.h;
  const p = groundToScreen(en.x+fw/2, en.y+fh/2);
  const ax = Math.round(p.sx);
  const ay = Math.round(p.sy) - fh*HALF_TH; // footprint-top anchor, same as drawBuilding
  // a wall piece is low: its post and slabs keep to its tile (on a hill, up or down with the ground)
  if(isWallBtype(en.btype)){ const up=elevAny?32:0; rec.left=ax-34; rec.right=ax+34; rec.top=ay-18-up; rec.bottom=ay+34+up; return; }
  const halfW = (fw+fh)/2*HALF_TW + 14;
  rec.left = ax-halfW; rec.right = ax+halfW;
  rec.top = ay - (60 + 18*Math.max(fw,fh)); // conservative art-height pad
  rec.bottom = ay + (fh + (fw+fh)/2)*HALF_TH + 16; // footprint bottom + below-hang slack
  if(sil&&!isWallLike(en)){ const q=_silSpot(en); rec.sil=_bldgSil(en, proxyPart(d)); rec.silX=q.x-rec.sil.ax; rec.silY=q.y-rec.sil.ay; }
}
// Nothing of drawable d can show in a strip of a scene (js/render.js sceneStrip): what its box says, and what reaches past
// that — a weapon, a load, a hit-point bar, a flag. What has no box is asked no more than its own cull.
const _stripBox={};
function stripMisses(d){
  const B=_stripBox; let more=20;
  if(d.type==='unit'){ const bb=BSIL_BODY[d.utype]; if(!bb) return false; const a=unitAnchorLogical(d); B.left=a.x+bb[0]; B.right=a.x+bb[1]; B.top=a.y+bb[2]; B.bottom=a.y+bb[3]; more=32; }
  else if(d.type==='tree'&&seenTile(d.x,d.y).res<=60) return false;   // (cut: it lies out past its box)
  else if(d.type==='tree'||d.type==='building'||isBuildingProxy(d)) _bsilFillOccBox(B, d, false);
  else return false;
  const hw=W/2/ZOOM+more, hh=H/2/ZOOM+more, cy=H/2+topH;
  return B.right<W/2-hw||B.left>W/2+hw||B.bottom<cy-hh||B.top>cy+hh;
}
// Draw a team-color OUTLINE of each occluded unit (AoE2's mechanism for units
// behind buildings/trees), reusing the selection-ring path. A unit is a
// candidate if any occluder sorts in front of it and overlaps its box. Units are
// grouped by team + the EXACT set of occluders in front of them; each group is
// outlined in one dilate pass, clipped to a mask of ONLY that group's occluders.
// The per-group (not global) clip is load-bearing: an occluder a unit sorts IN
// FRONT of must not contribute pixels to that unit's ring, or its art leaks a
// stray outline onto a unit standing at its edge (the front-corner artifact).
// due: the units' rings are made anew this frame (null: none are made, those there are shown)
// (in parts, as frameParts: js/render.js)
function* drawBehindBuildingOutlines(units, occs, due=true){
  const bdue=due!==null&&ringsDue('blds', due||frameTicked?2:1);   // (they wait for a frame that isn't making the units', nor just ran the sim — not for long)
  if(!due) _slideRings('units');
  if(!bdue) _slideRings('blds');
  if(!due && !bdue) return;
  yield;
  for(let i=0;i<occs.length;i++){
    if(!_bsilOccBoxes[i]) _bsilOccBoxes[i]={sortVal:0,left:0,right:0,top:0,bottom:0};
    _bsilFillOccBox(_bsilOccBoxes[i], occs[i]);
  }
  const nOcc=occs.length;
  // A selected unit already shows through the occluder via its white selection
  // ring (drawOutlines blits on top of everything after this) — skip it here so
  // it doesn't get a doubled team-color + white ring.
  const sel = selected.length ? new Set(selected) : null;
  _bsilGroups.clear();
  let nGroup=0;
  if(due) for(const e of units){
    if(sel && sel.has(e)) continue;
    const ext=_outlineExtent(e); if(!ext) continue;
    // overlap is tested against the unit's body box (BSIL_BODY), not its 112px draw buffer (which caught ~30 forest
    // trees per unit); the ring itself is still drawn in the whole buffer, so nothing it outlines is cut off
    const bb=BSIL_BODY[e.utype], bl=bb?ext.sx+bb[0]:ext.left, br=bb?ext.sx+bb[1]:ext.right, bt=bb?ext.sy+bb[2]:ext.top, bbt=bb?ext.sy+bb[3]:ext.bottom;
    _occIdxScratch.length=0;
    for(let j=0;j<nOcc;j++){
      const o=_bsilOccBoxes[j];
      if(o.sortVal<=e.sortVal) continue;
      if(o.right<bl||o.left>br||o.bottom<bt||o.top>bbt) continue;
      if(o.rx){ const u=(Math.max(bl,Math.min(br,o.ox))-o.ox)/o.rx, v=(Math.max(bt,Math.min(bbt,o.oy))-o.oy)/o.ry; if(u*u+v*v>1) continue; }
      if(o.sil && !_silTouches(o.sil, o.silX, o.silY, bl, bt, br, bbt)) continue;
      _occIdxScratch.push(j); // ascending j → key is order-stable without sorting
    }
    if(!_occIdxScratch.length) continue; // in front of everything overlapping it → visible
    const key=e.team+'|'+_occIdxScratch.join(',');
    let g=_bsilGroups.get(key);
    if(!g){
      g = nGroup<_bsilGroupPool.length ? _bsilGroupPool[nGroup] : (_bsilGroupPool[nGroup]={team:0,occIdx:[],infos:[]});
      nGroup++;
      g.team=e.team; g.occIdx.length=0; g.infos.length=0;
      for(let k=0;k<_occIdxScratch.length;k++) g.occIdx.push(_occIdxScratch[k]);
      _bsilGroups.set(key,g);
    }
    g.infos.push(ext);
  }
  const M=4, hw=(W/2)/ZOOM, hh=(H/2)/ZOOM, cyv=H/2+topH, jobs=[];
  _bsilGroups.forEach(g=>{
    let minL=Infinity,minT=Infinity,maxR=-Infinity,maxB=-Infinity;
    for(const inf of g.infos){
      if(inf.left<minL)minL=inf.left; if(inf.top<minT)minT=inf.top;
      if(inf.right>maxR)maxR=inf.right; if(inf.bottom>maxB)maxB=inf.bottom;
    }
    minL=Math.max(minL,W/2-hw-RING_PAD); maxR=Math.min(maxR,W/2+hw+RING_PAD);
    minT=Math.max(minT,cyv-hh-RING_PAD); maxB=Math.min(maxB,cyv+hh+RING_PAD);
    const spanW=maxR-minL, spanH=maxB-minT;
    if(spanW<=0 || spanH<=0) return;
    const occList=[]; for(let k=0;k<g.occIdx.length;k++) occList.push(occs[g.occIdx[k]]); // ONLY this group's occluders
    jobs.push({infos:g.infos, lead:g.infos[0], l:minL, t:minT, w:spanW, h:spanH, color:teamColorMinimap(g.team), occs:occList});
  });
  // BUILDINGS (walls, gates, towers too) behind trees: one ring per team round their joined shapes, on the trees in
  // front of them (_drawTreeClip). Only trees bring it on — a building behind a building shows none.
  const bldJobs=[];
  let anyTree=false; for(let j=0;j<nOcc&&!anyTree;j++) anyTree=occs[j].type==='tree';
  if(anyTree&&bdue){
    const byTeam=new Map(), done=new Set();
    for(let i=0;i<nOcc;i++){
      const d=occs[i]; if(d.type==='tree') continue;
      const en=proxyEntity(d); if(!en||done.has(en)||(sel&&sel.has(en))) continue;
      const b=_bsilOccBoxes[i]; let hid=false;
      for(let j=0;j<nOcc&&!hid;j++){ const o=_bsilOccBoxes[j]; hid=occs[j].type==='tree'&&o.sortVal>b.sortVal&&!(o.right<b.left||o.left>b.right||o.bottom<b.top||o.top>b.bottom); }
      if(!hid) continue;
      done.add(en);
      const ext=_outlineExtent(en); if(!ext) continue;
      let g=byTeam.get(en.team); if(!g) byTeam.set(en.team, g={infos:[], l:Infinity, t:Infinity, r:-Infinity, b:-Infinity, sort:Infinity});
      g.infos.push(ext); if(b.sortVal<g.sort) g.sort=b.sortVal;
      if(b.left<g.l)g.l=b.left; if(b.top<g.t)g.t=b.top; if(b.right>g.r)g.r=b.right; if(b.bottom>g.b)g.b=b.bottom;
    }
    byTeam.forEach((g,team)=>{
      const Q=RING_PAD, l=Math.max(g.l-M,W/2-hw-Q), r=Math.min(g.r+M,W/2+hw+Q), t=Math.max(g.t-M,cyv-hh-Q), bt=Math.min(g.b+M,cyv+hh+Q);
      if(r-l<=0||bt-t<=0) return;
      // (everything from the group's rearmost piece forward that touches its rect, in draw order)
      const list=[]; for(let j=0;j<nOcc;j++){ const o=_bsilOccBoxes[j]; if(o.sortVal>=g.sort&&!(o.right<l||o.left>r||o.bottom<t||o.top>bt)) list.push(occs[j]); }
      bldJobs.push({infos:g.infos, l, t, w:r-l, h:bt-t, color:teamColorMinimap(team), occs:list, trees:true});
    });
  }
  yield;
  if(due) yield* _makeRings('units', jobs);
  if(bdue) yield* _makeRings('blds', bldJobs);
}
