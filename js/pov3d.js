// ---- POV 3D: Eye View (corner window) and character mode (full screen) ----
// VIEWER-ONLY: reads the world and never writes sim state; steering acts only
// through submitCommand (autopilot / possess / ordinary unit commands), so it is
// lockstep-safe. Visibility follows the viewer's own fog grid, like the map.
// three.js (vendor/three.min.js, r159) loads lazily on first open. Units are
// camera-facing billboards drawn by the real 2D art (drawUnit into offscreen
// canvases); buildings, walls, farms and resources (instanced: trees, ore,
// berries) are simple lit 3D models after that art; terrain is one textured
// plane. World tile (x,y) maps to three.js (X=x, Z=y), Y up.
(function(){
  const RANGE = 28;                  // tiles drawn around the eye
  const PX = HALF_TW * Math.SQRT2;   // iso art px per world tile across the view (~45)
  const SS = 1.5;                    // canvas texture supersample
  const MAX_UNITS = 60, MAX_UNITS_WORLD = 150, MAX_UNITS_SEEN = 400;   // the corner window / the 3D world view (rigs are cheap; nearest the camera first)
  const STATIC_MS = 500;             // terrain/trees/building-set refresh cadence
  const BLDG_TOP = 230, BLDG_BASE = 10; // px of headroom above / margin below a footprint

  let THREE = null, loading = null;
  // CROWN_BIT: the stencil bit a tree crown marks (the trees); a building's rim (rimBOf) shows only on it and off the
  // building's own shape (maskB's bit 2) — under a crown in front, never on a unit, a horse, or its own parts
  const CROWN_BIT = 8;
  let unrevealed = false;   // the world view opened, its first whole frame not drawn yet (window.world3D waits for it)
  let openedAt = 0; const REVEAL_MAX = 5000;   // (ms: shown by then whatever is still missing)
  let fadeIn = false;       // that first frame fades up (a match opening in 3D)
  let renderer, scene, camera, groundTex, groundData, groundMesh, groundFor = null, fowTex, fowData, SKY, VOID, SKY_H;
  const solids = new Map(), mats = new Map(), animals = new Map(); // animals: id → 3D sheep/bear
  let unitBox = null, unitRod = null;
  let pip, titleEl, followId = null, raf = 0, lastStatic = 0, staticAt = null, frame = 0;
  let eye = null, yaw = 0;           // smoothed unit position / heading
  // The land drawn: in the map view all the picture covers — a wide screen's far corners lie near 50 tiles off — else RANGE
  // round the camera, where the haze closes. One box for everything on the ground (viewReach: once a frame), or things
  // still in the picture come and go as it scrolls.
  const LAND = { x0: 0, x1: 0, y0: 0, y1: 0, map: false }, LAND_MAX = 60, inLand = (x, y, pad = 0) => x > LAND.x0 - pad && x < LAND.x1 + pad && y > LAND.y0 - pad && y < LAND.y1 + pad;
  let camAt = { x: 0, y: 0 };        // where the camera stands (world tiles)
  let mode = 'chase', world = false;   // 'orbit' (the world view's RTS camera), 'chase' = behind the unit, 'eye' = first person; world: the 3D world view
  let btnFull, btnClose, hintEl, joyEl, actEl;
  let swingAt = 0; const SWING_MS = 650;   // a swing the player asked for (first person), played at once

  // A classic <script>, not import(): module loads are CORS-blocked on file://.
  function loadThree(){
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'vendor/three.min.js';
        s.onload = () => { THREE = window.THREE; resolve(); };
        s.onerror = () => { s.remove(); reject(new Error('could not load vendor/three.min.js')); };
        document.head.appendChild(s);
      }).catch(err => { loading = null; throw err; });
    }
    return loading;
  }

  // Redraw with the 2D renderer into ctx c, the point (wx,wy) landing at (ax,ay).
  // Swaps the canvas globals exactly like the outline mask pass does.
  function drawInto(c, wx, wy, ax, ay, draw){
    const sv = { X, camX, camY, W, H, topH, ZOOM };
    X = c; W = 2000; H = 2000; topH = 0; ZOOM = 1;
    window._maskDraw = true; // drawUnit stays read-only: no hysteresis, HP bar, shadow, particles
    window._povDraw = true;  // ...and no HUD cues (idle "?")
    window._flatDraw = true; // ...and no hill lift: the camera here is set from the flat spot (js/iso.js)
    try {
      const iso = toIso(wx, wy);
      camX = iso.ix + W / 2 - ax; camY = iso.iy + H / 2 - ay;
      draw();
    } finally {
      window._maskDraw = false; window._povDraw = false; window._flatDraw = false;
      X = sv.X; camX = sv.camX; camY = sv.camY; W = sv.W; H = sv.H; topH = sv.topH; ZOOM = sv.ZOOM;
    }
  }

  function canvasTex(w, h, ss = SS){
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(w * ss); cv.height = Math.ceil(h * ss);
    const ctx = cv.getContext('2d'); ctx._ss = ss;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return { cv, ctx, tex };
  }
  function clearCtx(ctx){
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(ctx._ss, 0, 0, ctx._ss, 0, 0);
  }
  // A new shader compiles in the background (KHR_parallel_shader_compile); the game stands still only if it's asked about
  // before it is done — a second and more at a match's start on a cold cache. So a draw whose program isn't ready is left
  // out (three first asks for a program's uniforms at its first draw: that question throws, caught round the draw) and
  // made a frame later. New programs are also begun a few a frame (programsLeft): the GPU's own work on a burst of them
  // holds up the picture. notReady: how many draws were left out — the opening view and the warm-ups wait for none.
  let notReady = 0, programsLeft = Infinity;
  function neverWait(r){
    const gl = r.getContext(), ext = gl.getExtension('KHR_parallel_shader_compile'); if (!ext) return;
    const ask = gl.getProgramParameter.bind(gl), create = gl.createProgram.bind(gl), draw = r.renderBufferDirect, known = new WeakSet(), COMPILING = {}, NOT_BEGUN = {};
    let drawing = false;
    gl.getProgramParameter = (p, what) => {
      if (drawing && what === gl.ACTIVE_UNIFORMS && !known.has(p)) { if (!ask(p, ext.COMPLETION_STATUS_KHR)) throw COMPILING; known.add(p); }
      return ask(p, what); };
    gl.createProgram = () => { if (drawing && programsLeft-- <= 0) throw NOT_BEGUN; return create(); };
    r.renderBufferDirect = function(...a){ drawing = true;
      try { draw.apply(r, a); }
      catch (err) { if (err !== COMPILING && err !== NOT_BEGUN) throw err; notReady++;
        if (err === NOT_BEGUN) r.properties.get(a[3]).__version = -1; }   // (three has marked the material up to date: asked again next frame)
      finally { drawing = false; } };
  }
  // three frees a program once no material holds it, and makes it all over for the next: every one made is held for good.
  function keepPrograms(){ for (const p of renderer.info.programs) if (!p.kept) { p.kept = true; p.usedTimes++; } }
  function initScene(){
    renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true }); // stencil: the behind-building outlines
    // (three's shader error check reads each new program's log back — a forced, blocking compile and link: 100+ ms
    // when a dozen new shaders come into view at once. Off: a broken shader still shows as a GL error in the console.)
    renderer.debug.checkShaderErrors = false;
    neverWait(renderer); renderer.capabilities.getMaxAnisotropy();   // (asked now, once: at the first texture it waits on the GPU)
    renderer.localClippingEnabled = true;                                   // construction sites (constructionSite)
    renderer.setPixelRatio(Math.min(isMobile ? 1.5 : 3, window.devicePixelRatio || 1)); // full res on desktop (below it, edges pixelate vs 2D); capped on phones, full screen gets heavy
    pip.insertBefore(renderer.domElement, pip.firstChild);
    scene = new THREE.Scene();
    SKY = new THREE.Color('#9fc8e6'); VOID = new THREE.Color('#000000'); SKY_H = new THREE.Color(SKY_HORIZON);
    scene.background = SKY;
    scene.fog = new THREE.Fog(SKY.clone(), RANGE * 0.45, RANGE);
    camera = new THREE.PerspectiveCamera(70, 1.6, 0.05, RANGE + 6);
    // Only the 3D solids are lit (ground and billboards are unlit art colors).
    // Calibrated so a model shows the art's own colors: the left (+z) face
    // renders exactly its color, the top 5% brighter, the right (+x) face at
    // the art's right/left ratio (~0.84 sRGB = 0.69 linear). Lambert divides by
    // π: ambient 0.69π lights every face; the sun (no x, so +x stays at
    // ambient) adds 0.31 to +z and 0.36 to the top.
    const amb = new THREE.AmbientLight('#ffffff', 0.69 * Math.PI);
    scene.add(amb);
    const sun = new THREE.DirectionalLight('#ffffff', Math.hypot(0.31, 0.36) * Math.PI);
    sun.position.set(0, 0.36, 0.31);
    scene.add(sun);
    // (lit for the shadow pass's camera too: a pass with other lights has three prepare every material again, twice a frame)
    for (const l of [amb, sun]) { l.layers.enable(SH_LAYER); l.layers.enable(SH_MOVE); }

    initShared();
    initFeatures();
    initClouds();
  }
  // Shared shapes and outline materials every model builder uses (the lab page too).
  // ---- HILLS (js/core.js: elev, groundH) ----
  // The ground's height is put into the SHADERS, for everything at once: a 256² texture of the corner heights, and
  // three.js's own vertex-projection chunk changed to lift each vertex by the ground under it (its world x, z). So the
  // ground itself, every model, instance, billboard, decal and puff rides the hills with no code of its own — a shadow
  // lies along its slope, a wall follows it. Opted out with the define NO_HILL (the clouds, the void beyond the map).
  // A BUILDING is lifted as one piece, by the ground at its centre (lifted by its vertices, the ground a neighbour's
  // pad bends beside it would bend its roof): its baked geometry carries the spot (the hillAt attribute: levelGeo — the
  // world spot, or (z = 2) a spot in the model's own frame: a model shared by buildings, placed by its position), a
  // material made for one building — a site's, a damaged one's, a ghost's — a uniform (hillAtU: levelMat).
  // The CODE side knows heights in three places only: the camera (camLift: the world is drawn from a camera raised by
  // the ground under the view's anchor, and everything else here reasons in the flat frame), project() and pick().
  const HILL_TOP = 3;   // the texture's full scale, in tiles (≥ the tallest ground: ELEV_LAIR)
  let hillTex = null, hillData = null, hillRev = -1, camLift = 0;
  function initHills(){
    if (hillTex) return;
    hillData = new Uint8Array(256 * 256 * 4);
    hillTex = new THREE.DataTexture(hillData, 256, 256); hillTex.magFilter = hillTex.minFilter = THREE.LinearFilter; hillTex.needsUpdate = true;
    for (const k in THREE.ShaderLib) THREE.ShaderLib[k].uniforms.hillMap = { value: hillTex };   // (cloned by reference: one texture for all)
    // (every rig is stiff parts: a corner follows ONE bone, bound at the origin — three blends four, sixteen texture reads a corner)
    THREE.ShaderChunk.skinbase_vertex = '#ifdef USE_SKINNING\nmat4 boneMatX = getBoneMatrix( skinIndex.x );\n#endif';
    THREE.ShaderChunk.skinnormal_vertex = '#ifdef USE_SKINNING\nobjectNormal = mat3( boneMatX ) * objectNormal;\n#endif';
    THREE.ShaderChunk.skinning_vertex = '#ifdef USE_SKINNING\ntransformed = ( boneMatX * vec4( transformed, 1.0 ) ).xyz;\n#endif';
    THREE.ShaderChunk.common += '\nuniform sampler2D hillMap;\n#ifdef HILL_AT_U\nuniform vec2 hillAtU;\n#endif\n';
    // (a vertex-only chunk every built-in material includes; a geometry without the attribute reads zero: by its vertices)
    THREE.ShaderChunk.clipping_planes_pars_vertex += '\n#define HILL_ATTR\nattribute vec3 hillAt;\n';
    const lift = (v, at = `${v}.xz`) => `${v}.y += texture2D( hillMap, ( ${at} + 0.5 ) / 256.0 ).r * ${HILL_TOP.toFixed(1)};`;
    THREE.ShaderChunk.project_vertex = `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
#ifdef NO_HILL
	vShP = vec3( 0.0 ); vShW = vec4( 0.0 );
	mvPosition = modelViewMatrix * mvPosition;
#else
	mvPosition = modelMatrix * mvPosition;
	vec2 hillXZ = mvPosition.xz;
#ifdef HILL_AT_U
	hillXZ = hillAtU;
#elif defined( HILL_ATTR )
	if ( hillAt.z > 1.5 ) hillXZ = ( modelMatrix * vec4( hillAt.x, 0.0, hillAt.y, 1.0 ) ).xz;
	else if ( hillAt.z > 0.5 ) hillXZ = hillAt.xy;
#endif
#ifdef SHADOW_BODY
	float shY = mvPosition.y; ${lift('mvPosition', 'hillXZ')}
	vShP = mvPosition.xyz; vShW = shadowMat[ 0 ] * vec4( modelMatrix[ 3 ].x, modelMatrix[ 3 ].y + 0.35 + mvPosition.y - shY, modelMatrix[ 3 ].z, 1.0 );
#else
	${lift('mvPosition', 'hillXZ')}
	vShP = mvPosition.xyz; vShW = shadowMat[ 0 ] * mvPosition;
#endif
	mvPosition = viewMatrix * mvPosition;
#endif
gl_Position = projectionMatrix * mvPosition;`;
    const sv = THREE.ShaderLib.sprite, at = 'vec4 mvPosition = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );';
    if (sv.vertexShader.includes(at)) sv.vertexShader = sv.vertexShader.replace(at, `vShP = vec3( 0.0 ); vShW = vec4( 0.0 ); vec4 hillW = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ); ${lift('hillW')} vec4 mvPosition = viewMatrix * hillW;`);
  }
  // ---- CAST SHADOWS ----
  // What stands (every lit, solid model: buildings, trees, units, the beasts) is drawn once more from the light into a
  // depth texture, and EVERY material darkens where that says something stands between it and the light — in the
  // shaders, as the hills: the ground, a roof, a unit under a tree. The light is the flat shadows' (SHADOW_CAST: so far
  // over for each unit of height) and the tone theirs (SHADOW), so the picture keeps its look; the flat shadows are not
  // drawn while this is on. Only what faces the light takes a shadow: a wall turned from it is shaded by its own colour.
  // Off (window.shadows3D = false, ?shadows=0): the flat shadows, and the lookup skipped (a zero matrix).
  const SH_N = typeof isMobile !== 'undefined' && isMobile ? 2048 : 4096, SH_FAR = 140, SH_BACK = 60, SH_REACH = 38, SH_L = (() => { const l = Math.hypot(SHADOW_CAST[0], 1, SHADOW_CAST[1]); return [-SHADOW_CAST[0] / l, 1 / l, -SHADOW_CAST[1] / l]; })();
  let shRT = null, shCam = null, shBlank = null, shMat = null, shLive = null, shPt = null; const shTex = [];
  if (window.shadows3D === undefined) window.shadows3D = !/[?&]shadows=0/.test(location.search);
  // A body's material: its own, shaded whole (one for each it is made from).
  const shTwins = new WeakMap();
  function shadedWhole(m){
    if (!m || !(m.isMeshLambertMaterial || m.isMeshPhongMaterial) || (m.defines && ('SHADOW_BODY' in m.defines || 'NO_SHADOW' in m.defines))) return m;
    let c = shTwins.get(m); if (!c) { c = m.clone(); for (const k of ['onBeforeCompile', 'customProgramCacheKey', 'onBeforeRender', 'userData']) c[k] = m[k];
      c.defines = { ...(m.defines || {}), SHADOW_BODY: '' }; shTwins.set(m, c); }
    return c;
  }
  // A target drawn with the screen's own programs: three builds another program a material for a target in other colours.
  const asScreen = rt => { rt.isXRRenderTarget = true; rt.texture.colorSpace = THREE.SRGBColorSpace; return rt; };
  function initShadows(){
    if (shRT) return;
    shMat = new THREE.Matrix4(); shMat.elements.fill(0); shLive = new THREE.Matrix4(); shPt = new THREE.Vector3();
    // (two pictures by one light: what stands — it can be kept a few frames — and what moves, drawn every frame, or the
    // shadows trail the people who cast them)
    shRT = [0, 1].map(() => asScreen(new THREE.WebGLRenderTarget(SH_N, SH_N, { depthTexture: new THREE.DepthTexture(SH_N, SH_N), stencilBuffer: false })));
    // (what the shaders hold is a stand-in whose GL texture is swapped: the depth for the picture, a blank for the pass)
    for (const i in shRT) shTex[i] = new THREE.Texture();
    shCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, SH_FAR); shCam.layers.set(SH_LAYER); shCam.up.set(0, 0, -1); shCam.position.set(SH_L[0], SH_L[1], SH_L[2]); shCam.lookAt(0, 0, 0); shCam.updateMatrixWorld();
    shBlank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); shBlank.needsUpdate = true;
    // (arrays: a material's copy of its uniforms keeps what is in one by reference — one texture, one matrix for all)
    for (const k in THREE.ShaderLib) { THREE.ShaderLib[k].uniforms.shadowTex = { value: shTex }; THREE.ShaderLib[k].uniforms.shadowMat = { value: [shMat] }; }
    THREE.ShaderChunk.common += '\nuniform highp sampler2D shadowTex[ 2 ];\nuniform mat4 shadowMat[ 1 ];\n';
    THREE.ShaderChunk.clipping_planes_pars_vertex += '\nvarying vec3 vShP;\nvarying vec4 vShW;\n';
    THREE.ShaderChunk.clipping_planes_pars_fragment += '\nvarying vec3 vShP;\nvarying vec4 vShW;\n';
    const f = x => x.toFixed(5), at = (i, dx, dy) => `texture2D( shadowTex[ ${i} ], shT + vec2( ${dx}.0, ${dy}.0 ) / ${SH_N}.0 ).r`, tap = (dx, dy) => `step( min( ${at(0, dx, dy)}, ${at(1, dx, dy)} ), shZ )`;
    // (what moves is shaded whole, by the spot it stands on and by what STANDS there alone: shaded a point at a time, bits of a
    // body went dark and light again as it walked — its hat, its load, a neighbour — and far off, a pixel at a time)
    const blur = [[-1, -0.4], [0.4, -1], [1, 0.4], [-0.4, 1]].map(([a, b]) => `step( texture2D( shadowTex[ 0 ], vShW.xy + vec2( ${a.toFixed(1)}, ${b.toFixed(1)} ) * shK ).r, shZ )`).join(' + ');
    THREE.ShaderChunk.fog_fragment = `#ifdef SHADOW_BODY
if ( vShW.w > 0.5 && all( greaterThan( vShW.xy, vec2( 0.0 ) ) ) && all( lessThan( vShW.xyz, vec3( 1.0 ) ) ) ) {
	float shK = 0.12 * length( vec3( shadowMat[ 0 ][ 0 ].x, shadowMat[ 0 ][ 1 ].x, shadowMat[ 0 ][ 2 ].x ) ), shZ = vShW.z - 0.25 / ${(SH_FAR - 1).toFixed(1)};
	gl_FragColor.rgb *= 1.0 - ${SHADOW.toFixed(3)} * ( ${blur} ) / 4.0;
}
#elif !defined( NO_SHADOW )
if ( vShW.w > 0.5 ) {
	vec3 shN = normalize( cross( dFdx( vShP ), dFdy( vShP ) ) );
	if ( dot( shN, cameraPosition - vShP ) < 0.0 ) shN = - shN;
	float shL = dot( shN, vec3( ${SH_L.map(f).join(', ')} ) );
	if ( shL > 0.2 && all( greaterThan( vShW.xy, vec2( 0.0 ) ) ) && all( lessThan( vShW.xyz, vec3( 1.0 ) ) ) ) {
		float shZ = vShW.z - ( 0.02 + 0.07 * ( 1.0 - shL ) ) / ${(SH_FAR - 1).toFixed(1)};
#ifdef SHADOW_SLACK
		shZ -= SHADOW_SLACK / ${(SH_FAR - 1).toFixed(1)};
#endif
		vec2 shT = vShW.xy * ${SH_N}.0 - 0.5, shF = fract( shT ); shT = ( floor( shT ) + 0.5 ) / ${SH_N}.0;
		float shS = mix( mix( ${tap(0, 0)}, ${tap(1, 0)}, shF.x ), mix( ${tap(0, 1)}, ${tap(1, 1)}, shF.x ), shF.y );
		gl_FragColor.rgb *= 1.0 - ${SHADOW.toFixed(3)} * smoothstep( 0.3, 0.7, shS );
	}
}
#endif
` + THREE.ShaderChunk.fog_fragment;
  }
  // Where everything stands, worked out once a frame for both passes: what shows, and of that only what has moved (or its
  // parent has) — three works out all there is, every hidden town too. And into which of the shadows' pictures it goes: a
  // model says so itself — userData.body: someone or something that moves about (shaded whole: SHADOW_BODY); .moves: a
  // part that turns or falls (a mill's sails, a felled tree); neither: it stands.
  let placeNo = 0; const SH_LAYER = 2, SH_MOVE = 3, movers = [];
  function placeAll(o, pv = 0, cast = true, moves = false, body = false){
    if (!o.visible) return;
    let P = o._placed, moved = false; if (!P) { P = o._placed = { v: 0, pv: -1, par: null, t: new Float64Array(10) }; moved = true; }
    if (o.matrixAutoUpdate) { const T = P.t, p = o.position, q = o.quaternion, s = o.scale;
      if (moved || T[0] !== p.x || T[1] !== p.y || T[2] !== p.z || T[3] !== q._x || T[4] !== q._y || T[5] !== q._z || T[6] !== q._w || T[7] !== s.x || T[8] !== s.y || T[9] !== s.z) {
        T[0] = p.x; T[1] = p.y; T[2] = p.z; T[3] = q._x; T[4] = q._y; T[5] = q._z; T[6] = q._w; T[7] = s.x; T[8] = s.y; T[9] = s.z; o.updateMatrix(); moved = true; } }
    else if (o.matrixWorldNeedsUpdate) moved = true;
    if (moved || P.pv !== pv || P.par !== o.parent) { P.pv = pv; P.par = o.parent; P.v = ++placeNo; o.matrixWorldNeedsUpdate = false;
      if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix); else o.matrixWorld.copy(o.matrix); }
    const U = o.userData; if (U.vm) cast = body = false; else if (U.body) body = true;
    if (cast && !moves && (body || U.moves)) { moves = true; movers.push(o); }
    if (o.isMesh) {
      if (body && o.material !== o._shaded) o._shaded = o.material = Array.isArray(o.material) ? o.material.map(shadedWhole) : shadedWhole(o.material);
      if (cast && U.shc === undefined) { const m = Array.isArray(o.material) ? o.material[0] : o.material;
        U.shc = !!(m && (m.isMeshLambertMaterial || m.isMeshPhongMaterial) && !m.transparent && m.depthWrite); if (U.shc && !U.run) o.layers.enable(moves ? SH_MOVE : SH_LAYER); } }   // (not a piece joined into its run: that casts for it)
    for (const c of o.children) if (c.matrixWorldAutoUpdate) placeAll(c, P.v, cast, moves, body);
  }
  // Something of a standing thing's sets off, or comes to rest: on the move it casts with the movers, every frame (in the
  // picture kept for what stands, it passed through its own old shadow and flickered)
  function inMotion(o, on){
    if (!!o.userData.moves === on) return; o.userData.moves = on; shHeld = null;
    o.traverse(q => { q.layers.disable(SH_LAYER); q.layers.disable(SH_MOVE); delete q.userData.shc; }); }   // (placeAll sorts it afresh)
  // ---- How often: the same on every machine, busy or not ----
  // The view, where each thing is and the shadows of what moves: every frame. The shadows of what stands (its sway, a wall
  // going up): every SH_EVERY'th, or as the view leaves their picture. A pose: by how large it is in the picture (poseEvery).
  // What can wait (a model or a sample to make, the ground looked over): in the frames the sim leaves free.
  const SH_EVERY = 4, POSE_FAR = 20, myTurn = (id, n) => (frame + id) % n === 0; let shHeld = null;
  const poseEvery = (at, off) => off ? 4 : camD2(at[0], at[1]) > POSE_FAR * POSE_FAR ? 2 : 1;   // (off: out of the picture, where only its shadow could show)
  // (once a frame, before the picture: the light's box fitted round the ground in view — its size in steps and its place
  // by whole texels, or the shadows' edges crawl as the view moves)
  function castShadows(){
    const on = !!window.shadows3D && !!shRT;
    if (feat.shadow) feat.shadow.mesh.material.visible = !on; if (bshadow) bshadow.material.visible = !on; if (seadragonShadowMat) seadragonShadowMat.visible = !on;
    if (!on) return;
    const E = shCam.matrixWorld.elements, R = [E[0], E[1], E[2]], U = [E[4], E[5], E[6]], D = [-E[8], -E[9], -E[10]], dt = (a, x, y, z) => a[0] * x + a[1] * y + a[2] * z;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, dm = 0; const cp = camera.position;
    for (const [nx, ny] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1]]) { shPt.set(nx, ny, 0.5).unproject(camera).sub(cp);
      let t = shPt.y < -1e-4 ? -cp.y / shPt.y : 1e6; const h = Math.hypot(shPt.x, shPt.z) || 1e-6, far = LAND.map ? Math.max(80, oDist * 1.6) : SH_REACH; if (t * h > far) t = far / h;
      const px = cp.x + shPt.x * t, pz = cp.z + shPt.z * t, a = dt(R, px, 0, pz), b = dt(U, px, 0, pz); x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); dm += dt(D, px, 0, pz) / 5; }
    const half = Math.ceil((Math.max(x1 - x0, y1 - y0) / 2 + 5) / 4) * 4, tx = 2 * half / SH_N, cx = Math.round((x0 + x1) / 2 / tx) * tx, cy = Math.round((y0 + y1) / 2 / tx) * tx, cd = dm - SH_BACK;
    const K = shHeld, keep = K && K.scene === scene && frame - K.at < SH_EVERY && x0 > K.x - K.half && x1 < K.x + K.half && y0 > K.y - K.half && y1 < K.y + K.half;
    if (!keep) { shHeld = { scene, at: frame, x: cx, y: cy, half };
      shCam.left = -half; shCam.right = half; shCam.top = half; shCam.bottom = -half; shCam.updateProjectionMatrix();
      shCam.position.set(R[0] * cx + U[0] * cy + D[0] * cd, R[1] * cx + U[1] * cy + D[1] * cd, R[2] * cx + U[2] * cy + D[2] * cd); shCam.updateMatrixWorld(); }
    // (each caster by its OWN material — its sway, its site's cut, its place on a hill are its shadow's too; the lookup
    // reads a blank meanwhile: a texture can't be read while it is drawn into)
    const bg = scene.background, all = scene.children, held = shTex.map(t => renderer.properties.get(t)); scene.background = null;
    renderer.initTexture(shBlank); for (const h of held) h.__webglTexture = renderer.properties.get(shBlank).__webglTexture;
    const pass = (rt, layer) => { shCam.layers.set(layer); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, shCam); };
    try { if (!keep) pass(shRT[0], SH_LAYER);
      scene.children = [...all.filter(o => o.isLight), ...movers]; pass(shRT[1], SH_MOVE); }   // (only these: the whole scene looked through again for them cost more than they do)
    finally { scene.children = all; renderer.setRenderTarget(null); scene.background = bg; }
    held.forEach((h, i) => { h.__webglTexture = renderer.properties.get(shRT[i].depthTexture).__webglTexture; }); renderer.resetState();
    shLive.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(shCam.projectionMatrix).multiply(shCam.matrixWorldInverse);
  }
  // A person's ink shell goes all round the body: into the shadows' picture it goes alone — the same shape for half the drawing.
  function shellShadow(r, s, cam, geo, m){ THREE.Mesh.prototype.onBeforeRender.call(this, r, s, cam, geo, m); if (cam === shCam) geo.setDrawRange(0, geo.userData.views.hull.drawRange.count); }
  function wholeAgain(r, s, cam, geo){ if (cam === shCam) geo.setDrawRange(0, Infinity); }
  // (a HUD cue — a mark over a head, an outline seen through a wall — takes no shadow)
  const noShadow = m => { m.defines = Object.assign(m.defines || {}, { NO_SHADOW: '' }); return m; };
  // (a tree's crown takes none from what is within `slack` tiles of it toward the light — itself, the crown beside — only from what stands well over it)
  const shadowSlack = (m, slack) => { m.defines = Object.assign(m.defines || {}, { SHADOW_SLACK: slack.toFixed(2) }); return m; };
  const noHill = m => { m.defines = Object.assign(m.defines || {}, { NO_HILL: '' }); return m; };
  function levelMat(c, at){   // c: a material of its own (a clone); at: { value: Vector2 } — the building's centre
    const ob = c.onBeforeCompile; c.defines = Object.assign({}, c.defines, { HILL_AT_U: '' });
    c.onBeforeCompile = function(sh, r){ if (ob) ob.call(this, sh, r); sh.uniforms.hillAtU = at; }; c.onBeforeCompile.fow = !!(ob && ob.fow);
    return c;
  }
  function levelGeo(root, x, z, local = false){   // every geometry of its own under root (baked: bakeStill); local: x, z in its own frame
    root.traverse(o => { const g = o.geometry; if (!g || !g.userData.own || !g.attributes.position || g.attributes.hillAt) return;
      const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = x; a[i * 3 + 1] = z; a[i * 3 + 2] = local ? 2 : 1; }
      g.setAttribute('hillAt', new THREE.BufferAttribute(a, 3)); });
  }
  const standsLevel = e => !!e && e.type === 'building' && !isWallBtype(e.btype) && !isGateBtype(e.btype);   // (a wall and a gate follow the slope)
  function updateHills(dt){
    ensureElevation();
    if (elevRev !== hillRev) { hillRev = elevRev; hillData.fill(0);
      if (elevAny) { const n = MAP + 1; for (let y = 0; y < n && y < 256; y++) for (let x = 0; x < n && x < 256; x++) hillData[(y * 256 + x) * 4] = Math.round(Math.min(1, elev[y * n + x] / HILL_TOP) * 255); }
      hillTex.needsUpdate = true; lastStatic = 0; }   // (the ground's slope shading is baked with the static refresh)
    const to = eye ? groundH(eye.x, eye.y) : 0; camLift += (to - camLift) * Math.min(1, (dt || 0.016) * 10);
    if (Math.abs(to - camLift) < 1e-4) camLift = to;
  }
  // The lift follows the ground under each VERTEX, which shears a body standing on a slope (a horse's head rides higher
  // than its tail). A unit model stands upright instead: its root matrix carries the opposite shear, so the whole body
  // is lifted by the ground under its feet. Run once a frame, after every pose has set the root's position.
  let _shear = null;
  function standUpright(o){
    if (!o || o.userData.vm) return;                                 // (the first-person viewmodel is placed in camera space)
    o.userData.body = true;
    if (!elevAny) { o.matrixAutoUpdate = true; return; }
    const x = o.position.x, z = o.position.z, d = 0.35;
    const gx = (groundH(x + d, z) - groundH(x - d, z)) / (2 * d), gz = (groundH(x, z + d) - groundH(x, z - d)) / (2 * d);
    _shear = _shear || new THREE.Matrix4();
    _shear.set(1, 0, 0, 0,  -gx, 1, -gz, gx * x + gz * z,  0, 0, 1, 0,  0, 0, 0, 1);
    o.updateMatrix(); o.matrix.premultiply(_shear); o.matrixAutoUpdate = false; o.matrixWorldNeedsUpdate = true;
  }
  function initShared(){
    initHills(); initShadows();
    if (unitBox) return;
    treeHits.value = Array.from({ length: 8 }, () => new THREE.Vector4(1e6, 1e6, 9, 0));
    wheatPushers.value = Array.from({ length: WHEAT_PUSH }, () => new THREE.Vector4(1e6, 1e6, 0, 0.32));
    unitBox = new THREE.BoxGeometry(1, 1, 1);
    unitRod = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
    ink = new THREE.LineBasicMaterial({ color: 0x000000 });
    hullWorldMat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }); // shells pushed in world units (the few deliberately fine ones: arrows, berries)
    hullMat = screenHull(hullWorldMat.clone(), HULL, 1.5);
    HULL_MATS.add(hullWorldMat).add(hullMat);
    hullUnionMat = screenHull(new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, depthWrite: false }), HULL, 1.5);
    HULL_MATS.add(hullUnionMat);
  }
  // A character's outline shell sits ON its parts and the vertex shader pushes it out along its stored outward
  // direction (the normal attribute), measured on screen: the world width w (bold up close, like the solid it
  // outlines), never under minPx pixels — one even width on every part, thick or thin. A face turned to the
  // camera has no screen direction: its push shrinks rather than spikes.
  function screenHull(m, w, minPx){
    const U = { uHullRes: { value: new THREE.Vector2(1000, 700) }, uHullPx: { value: 2 }, uHullW: { value: w } };
    const prev = m.onBeforeCompile, k0 = m.customProgramCacheKey();                // on top of what it has (a tree's sway)
    m.onBeforeRender = r => { r.getDrawingBufferSize(U.uHullRes.value); U.uHullPx.value = minPx * r.getPixelRatio(); };
    m.onBeforeCompile = function(sh, r){ prev.call(this, sh, r); Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uHullRes; uniform float uHullPx, uHullW;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          #ifdef USE_SKINNING
            vec3 hN = objectNormal;
          #else
            vec3 hN = normal;
            #ifdef USE_INSTANCING
              hN = mat3(instanceMatrix) * hN;
            #endif
          #endif
          if (dot(hN, hN) > 1e-10) {
            vec2 sd = (projectionMatrix * vec4(normalize(normalMatrix * hN), 0.0)).xy * uHullRes;
            vec2 n2 = sd / max(length(sd), 0.5 * projectionMatrix[1][1] * uHullRes.y);
            float pw = clamp(uHullW * projectionMatrix[1][1] * 0.5 * uHullRes.y / gl_Position.w, uHullPx, uHullPx * 2.2);
            #ifdef SITE_HULL
              vHullLift = 0.6 * pw * gl_Position.w / (projectionMatrix[1][1] * 0.5 * uHullRes.y);
            #endif
            gl_Position.xy += n2 * pw * 2.0 / uHullRes * gl_Position.w;
          }`); };
    m.customProgramCacheKey = () => k0 + '|screen-hull';
    return m;
  }
  // The sky, behind a unit or through its eyes (the map camera looks down on the ground: beyond the map stays black, as
  // 2D): a dome riding with the camera — deep blue overhead, a pale haze at the horizon the far ground fades into — and
  // puffy white clouds round it (the tree crowns' idiom: clustered puffs, flat undersides), drifting on aTick. Fixed
  // layout; skips the fog of war and the haze (a ShaderMaterial isn't patched; the clouds opt out).
  const SKY_TOP = '#4f9be0', SKY_HORIZON = '#cfe6f5';
  // (the sky only through a unit's eyes with the fog of war off; a scripted camera can force it on or off: __pov3dCam {sky})
  let clouds = null, skyDome = null, skyForce = null;
  function initClouds(){
    const sm = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { top: { value: new THREE.Color(SKY_TOP) }, hor: { value: new THREE.Color(SKY_HORIZON) } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 hor; varying vec3 vDir; void main(){ float k = pow(smoothstep(0.0, 0.6, vDir.y), 0.75); gl_FragColor = vec4(mix(hor, top, k), 1.0);\n#include <colorspace_fragment>\n}' });
    skyDome = new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), sm); skyDome.renderOrder = -1e4; skyDome.frustumCulled = false; scene.add(skyDome);
    clouds = new THREE.Group();
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // white, lit from above (a cool shade underneath), lifted so they read bright against the blue; opaque, so the
    // overlapping puffs stay one shape
    const m = noHill(new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#b9d2ea', emissiveIntensity: 0.55, fog: false }));
    const skip = function(){}; skip.fow = true; m.onBeforeCompile = skip;   // (no fog of war: a cloud over unexplored ground isn't dark)
    for (let i = 0; i < 11; i++) {
      const puffs = [], n = 4 + Math.floor(rnd() * 3), w = 3 + rnd() * 3.5;
      for (let k = 0; k < n; k++) { const u = k / (n - 1) - 0.5, r = (0.75 + rnd() * 0.5) * (1.25 - Math.abs(u)) * (w / 4);   // (bigger in the middle: a heaped top)
        puffs.push(new THREE.SphereGeometry(r, 12, 8).translate(u * w, r * 0.45, (rnd() - 0.5) * 1.1)); }
      const g = merged(puffs), pos = g.attributes.position;
      for (let v = 0; v < pos.count; v++) if (pos.getY(v) < 0) pos.setY(v, pos.getY(v) * 0.2);   // (a flat underside)
      g.computeVertexNormals();
      const cloud = new THREE.Mesh(g, m);
      const a = i / 11 * 2 * Math.PI + rnd() * 0.4, d = 22 + rnd() * 5;   // inside the dome and the far plane (RANGE + 6)
      cloud.position.set(Math.cos(a) * d, 5 + rnd() * 4.5, Math.sin(a) * d);
      cloud.rotation.y = -a + Math.PI / 2;   // long side across the view
      cloud.scale.set(1, 0.7, 1);
      clouds.add(cloud);
    }
    scene.add(clouds);
  }

  // The sea past the map (the map an island): the ground's own picture paints it out to ART_M tiles (render-terrain
  // groundArt — the ground mesh wears the ring); past that, the deep checker on out past any view. Over both, the waves
  // rolling in and the fog's veil past the map's edge (render-terrain fogVeil — the 2D's): SEA_GLSL. Viewer-only (the
  // waves ride the render clock).
  let sea = null, veilTex = null, coastTex = null, coastFor = null;
  const seaU = { seaT: { value: 0 }, seaN: { value: 0 }, seaPx: { value: 32 }, veilT: { value: null }, veilOn: { value: 0 }, veilM: { value: 0 }, veilN: { value: 1 },
    coastT: { value: null }, coastM: { value: 0 }, coastN: { value: 1 }, cDp0: { value: null }, cDp1: { value: null }, cFoam: { value: null }, edgeOn: { value: 0 } };
  // The shore's field (render-terrain _coastField) as a texture: a texel a tile corner, read between them; −14..2 tiles in a byte
  const COAST_LO = -14, COAST_SPAN = 16;
  function updateCoast(){
    const A = typeof groundArt === 'function' ? groundArt() : null, S = A && A.sd; if (!S || coastFor === S) return; coastFor = S;
    const d = new Uint8Array(S.n * S.n * 4);
    for (let k = 0; k < S.n * S.n; k++) d[k * 4] = Math.round(Math.min(1, Math.max(0, (S.f[k] - COAST_LO) / COAST_SPAN)) * 255);
    if (coastTex) coastTex.dispose();
    coastTex = new THREE.DataTexture(d, S.n, S.n); coastTex.magFilter = coastTex.minFilter = THREE.LinearFilter; coastTex.needsUpdate = true;
    seaU.coastT.value = coastTex; seaU.coastM.value = S.m; seaU.coastN.value = S.n;
  }
  const SEA_GLSL_PARS = `varying vec2 vSea; uniform float seaT, seaN, seaPx, veilOn, veilM, veilN, coastM, coastN; uniform sampler2D veilT, coastT; uniform vec3 cDp0, cDp1, cFoam; uniform float edgeOn;
    float coastAt(vec2 p){ return texture2D(coastT, (p + coastM + 0.5) / coastN).r * ${COAST_SPAN.toFixed(1)} + ${COAST_LO.toFixed(1)}; }
    float sHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float sNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y); }`;
  // (q: the ground art's pixel there; sd: tiles out from the shore — the sea's only: on the land it does nothing; the veil
  // past the map's edge, the land's fog within it)
  const SEA_GLSL = () => `
          vec2 q = (floor(vSea * seaPx) + 0.5) / seaPx;
          float sd = -coastAt(q), past = max(max(-q.x, q.x - seaN), max(-q.y, q.y - seaN));
          if (sd > 0.0) {
            float wn = sNoise(q / 1.6) * 0.75 + sNoise(q * 1.9) * 0.25;   // (the waves rolling in, wandering as the coast does — 2D: drawSeaWaves)
            float wd = sd + (wn - 0.5) * 1.5 * smoothstep(0.35, 2.0, sd);   // (the wander settles to the shore's own line as it comes in)
            if (sd > 0.4 && sd < ${SEA_WAVE_OUT.toFixed(1)} && fract((wd + seaT * ${SEA_WAVE_V.toFixed(2)}) / ${SEA_WAVE_GAP.toFixed(2)}) < ${SEA_WAVE_W.toFixed(3)} * (1.0 + 0.8 * smoothstep(2.4, 1.4, sd))) {
              // (render-terrain seaWaveFade, seaWaveShore: brighter over the shallows, fading away as it reaches the beach)
              float sh = sd < 1.4 ? smoothstep(0.4, 1.4, sd) * 1.8 : sd < 2.4 ? 1.8 - (sd - 1.4) * 0.8 : 1.0;
              diffuseColor.rgb = mix(diffuseColor.rgb, cFoam, min(0.6, 0.22 * sh * (1.0 - smoothstep(${SEA_WAVE_FADE.toFixed(1)}, ${SEA_WAVE_OUT.toFixed(1)}, sd)))); }
            if (edgeOn > 0.5) {   // (where the map ends: a line of foam adrift on its edge — render-terrain drawMapEdge)
              float along = max(-q.x, q.x - seaN) > max(-q.y, q.y - seaN) ? q.y : q.x;
              if (abs(past) < ${(EDGE_FOAM_W / 2 + 0.01).toFixed(3)} && fract((along + seaT * ${EDGE_DRIFT.toFixed(2)}) / ${(EDGE_DASH[0] + EDGE_DASH[1]).toFixed(2)}) < ${(EDGE_DASH[0] / (EDGE_DASH[0] + EDGE_DASH[1])).toFixed(3)}) diffuseColor.rgb = mix(diffuseColor.rgb, cFoam, ${EDGE_FOAM_A.toFixed(2)}); }
            if (veilOn > 0.5 && past > 0.0) { vec2 vu = vec2((floor(vSea.x) + 0.5 + veilM) / veilN, 1.0 - (floor(vSea.y) + 0.5 + veilM) / veilN);   // (the veil: black till seen, shaded once out of sight; past it, black)
              diffuseColor.rgb *= any(lessThan(vu, vec2(0.0))) || any(greaterThan(vu, vec2(1.0))) ? 0.0 : 1.0 - texture2D(veilT, vu).a; } }`;
  const seaVert = sh => sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSea;').replace('#include <project_vertex>', '#include <project_vertex>\nvSea = (modelMatrix * vec4(transformed, 1.0)).xz;');
  function buildSea(){
    if (sea) { scene.remove(sea); sea.geometry.dispose(); }
    const rgb = c => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
    updateCoast(); seaU.seaN.value = MAP; seaU.seaPx.value = GROUND_PX; seaU.cDp0.value = rgb(TOON_DEEP[0]); seaU.cDp1.value = rgb(TOON_DEEP[1]); seaU.cFoam.value = rgb(TOON_FOAM); seaU.edgeOn.value = COAST_BELT > 0 ? 1 : 0;
    const P = 240, fr = [[-P, -P, MAP + 2 * P, P], [-P, MAP, MAP + 2 * P, P], [-P, 0, P, MAP], [MAP, 0, P, MAP]]
      .map(([x, z, w, d]) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x + w / 2, 0, z + d / 2));
    const m = noHill(new THREE.MeshBasicMaterial({ color: '#ffffff', depthWrite: false }));
    const f = function(sh){ Object.assign(sh.uniforms, seaU); sh.vertexShader = seaVert(sh);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + SEA_GLSL_PARS)
        .replace('#include <color_fragment>', '#include <color_fragment>\n{ vec2 q0 = (floor(vSea * seaPx) + 0.5) / seaPx; diffuseColor.rgb = mod(floor(q0.x) + floor(q0.y), 2.0) > 0.5 ? cDp1 : cDp0; }' + SEA_GLSL()); };
    f.fow = true; m.onBeforeCompile = f; m.customProgramCacheKey = () => 'sea-deep';   // (its own veil, not the land's fog texture)
    sea = new THREE.Mesh(merged(fr), m); sea.renderOrder = -1.5; sea.frustumCulled = false; scene.add(sea);   // (over the black void, under the ground and its ring)
  }
  // each frame: the waves' clock
  // The schools (render-terrain drawSchools: the same fish, FISH_SWIM, on the same circles): one instanced mesh of flat
  // dark fish on the water — hidden on unexplored ground, dimmed under the fog. Their tiles re-read every half second.
  let fishMesh = null, fishTiles = [], fishScan = 0; const leapers = [];
  // Fish Traps (tile.trap; render-terrain drawSchools' ring, trapFloatAt): stakes round the tile, a line strung round
  // them; in one by one as it's laid (trapFloats). A small group a trap,
  // built again as its stakes change; hidden on unexplored sea.
  const trapNets = new Map(); let trapGeo = null;
  function updateTraps(){
    const live = new Set();
    for (let q = 0; q < fishTiles.length; q += 2) { const x = fishTiles[q], y = fishTiles[q + 1], tl = map[y][x]; if (!tl.trap) continue;
      const key = x + y * MAP, n = trapFloats(tl), sig = n + '|' + tl.trap; live.add(key);
      let r = trapNets.get(key);
      if (!r || r.sig !== sig || r.g.parent !== scene) { if (r) { scene.remove(r.g); r.lines.dispose(); }
        const g = new THREE.Group(), P = []; trapGeo = trapGeo || new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);
        for (let i = 0; i < n; i++) { const [fx, fy] = trapFloatAt(i), h = TRAP_STAKE, m = new THREE.Mesh(trapGeo, mat(TRAP_COL.stake));
          m.position.set(x + fx, 0, y + fy); m.scale.set(0.028, h, 0.028); g.add(m); P.push(new THREE.Vector3(x + fx, TRAP_STAKE - 0.03, y + fy));
}
        const lp = []; for (let i = 0; i + 1 < n; i++) lp.push(P[i], P[i + 1]); if (n === TRAP_RING) lp.push(P[n - 1], P[0]);   // (the line strung round them)
        const lines = new THREE.BufferGeometry().setFromPoints(lp); g.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: '#3a3226', transparent: true, opacity: 0.75 })));
        scene.add(g); trapNets.set(key, r = { g, sig, lines }); }
      r.g.visible = window.fogDisabled || ((fog[y] && fog[y][x]) || 0) > 0; }
    for (const [key, r] of trapNets) if (!live.has(key)) { scene.remove(r.g); r.lines.dispose(); trapNets.delete(key); }
  }
  function updateFish(){
    const now = performance.now();
    if (now - fishScan > 500 || !map || map.length !== MAP) { fishScan = now; fishTiles = [];
      if (map && map.length === MAP) for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) if (map[y][x].t === TERRAIN.FISH) fishTiles.push(x, y); }
    const n = fishTiles.length / 2 * FISH_SWIM.length;
    if (!fishMesh || fishMesh.instanceMatrix.count < n) {
      if (fishMesh) { scene.remove(fishMesh); fishMesh.dispose(); }
      const sh = new THREE.Shape(FISH_SHAPE.map(([u, v]) => new THREE.Vector2(u * FISH_LEN, v * FISH_LEN)));   // (render-terrain's fish, FISH_LEN)
      const geo = new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2);   // (face up: seen from above)
      fishMesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false }), Math.max(64, n * 2));
      fishMesh.renderOrder = -0.5; fishMesh.frustumCulled = false; scene.add(fishMesh); }
    const t = now / 1000, M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), Qp = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), C = new THREE.Color();
    // the leapers (fishJump): a fish (fishModel) along its arc — a few at a time: a small pool, the rest hidden
    let j = 0;
    for (let q = 0; q < fishTiles.length; q += 2) { const x = fishTiles[q], y = fishTiles[q + 1], f = window.fogDisabled ? 2 : (fog[y] && fog[y][x]) || 0; if (f !== 2) continue;
      if (map[y][x].trap) continue;   // (netted: none leaps from a Fish Trap)
      const J = fishJump(x, y, t); if (!J) continue;
      if (j >= leapers.length) { const m = fishModel(FISH_LEN); m.rotation.order = 'YZX'; scene.add(m); leapers.push(m); }
      const m = leapers[j++]; m.visible = true; m.position.set(J.x, J.h, J.y); m.rotation.set(0, -J.hd, J.tip); }
    for (let k = j; k < leapers.length; k++) leapers[k].visible = false;
    let k = 0;
    for (let q = 0; q < fishTiles.length; q += 2) { const x = fishTiles[q], y = fishTiles[q + 1], f = window.fogDisabled ? 2 : (fog[y] && fog[y][x]) || 0; if (!f || map[y][x].res <= 0) continue;   // (a Fish Trap still being laid: no fish in it yet)
      C.set('#16345c'); if (f === 1) C.multiplyScalar(0.55);
      for (let i = 0; i < FISH_SWIM.length; i++) { const [fx, fy, hd] = fishAt(x, y, i, t);
        Q.setFromAxisAngle(Y, -hd); P.set(fx, 0.004, fy); M4.compose(P, Q, S); fishMesh.setMatrixAt(k, M4); fishMesh.setColorAt(k, C); k++; } }
    fishMesh.count = k; fishMesh.instanceMatrix.needsUpdate = true; if (fishMesh.instanceColor) fishMesh.instanceColor.needsUpdate = true;
    updateTraps();
  }
  // The selected shooters' reach (render.js rangeTiles — the 2D's set): its tiles a faint wash on the ground, a line round
  // the lot; rebuilt when the set changes. Lifted over the hills and fogged as the ground is.
  let rangeMesh = null, rangeLines = null, rangeSig = null;
  function updateRangeTiles(){
    const R = typeof rangeTiles === 'function' ? rangeTiles() : null; if (!R || R.sig === rangeSig) return; rangeSig = R.sig;
    for (const m of [rangeMesh, rangeLines]) if (m) { scene.remove(m); m.geometry.dispose(); }
    rangeMesh = rangeLines = null; if (!R.tiles.length) return;
    const G = 0.04, Y = 0.012, T = R.tiles, E = R.edges, pos = new Float32Array(T.length * 9), lp = new Float32Array(E.length);
    for (let i = 0, k = 0; i < T.length; i += 2) { const x0 = T[i] + G, z0 = T[i + 1] + G, x1 = T[i] + 1 - G, z1 = T[i + 1] + 1 - G;
      for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) { pos[k++] = x; pos[k++] = Y; pos[k++] = z; } }
    for (let i = 0, k = 0; i < E.length; i += 6) { lp[k++] = E[i]; lp[k++] = Y; lp[k++] = E[i + 1]; lp[k++] = E[i + 2]; lp[k++] = Y; lp[k++] = E[i + 3]; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rangeMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: RANGE_TINT, depthWrite: false, side: THREE.DoubleSide }));
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    rangeLines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: RANGE_EDGE, depthWrite: false }));
    for (const m of [rangeMesh, rangeLines]) { m.frustumCulled = false; m.renderOrder = -0.5; scene.add(m); }
  }
  function updateSea(){ if (sea) { seaU.seaT.value = performance.now() / 1000; if (typeof _gart !== 'undefined' && _gart && _gart.sd !== coastFor) updateCoast(); } }   // (the editor's water: the shore moved)
  // the veil past the map's edge: with the land's fog (refreshGround, on its cadence) — a frame of its own, the sea
  // unfogged ahead of the land beside it
  function updateSeaVeil(){
    if (!sea) return;
    const V = fogVeil(); seaU.veilOn.value = V ? 1 : 0;
    if (V) { if (!veilTex || veilTex.image !== V.c) { if (veilTex) veilTex.dispose(); veilTex = new THREE.CanvasTexture(V.c); veilTex.magFilter = veilTex.minFilter = THREE.NearestFilter; veilTex.generateMipmaps = false; veilTex.ver = -1; }
      if (veilTex.ver !== V.ver) { veilTex.ver = V.ver; veilTex.needsUpdate = true; }
      seaU.veilT.value = veilTex; seaU.veilM.value = V.m; seaU.veilN.value = V.n; }
  }

  // Explored-but-unseen dims every object as it dims the ground (2D darkens buildings, trees and ore there): each
  // mesh material multiplies in the fog texture at its world position — patched once, just before its first draw.
  // The map size is a uniform, not baked into the shader: a material compiled for one match's map keeps sampling right
  // when the next match's map is another size (baked, a 90-tile key read a 60-tile map's fog off by a third: black units).
  const fowU = { value: null }, fowN = { value: 1 }; let fowHooked = false;
  function fowPatch(m){
    if (!(m.isMeshBasicMaterial || m.isMeshLambertMaterial || m.isMeshStandardMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial)) return;
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey() + '|fow';   // key read BEFORE the swap (the default key is the function's source)
    const f = function(sh, r){ prev.call(this, sh, r); sh.uniforms.fowMap = fowU; sh.uniforms.fowSize = fowN;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFowUv; uniform float fowSize;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 fowW = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            fowW = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);   // (a tree, a rock: lit by the fog of the tile it stands on — a crown over unexplored ground doesn't go black)
          #endif
          fowW = modelMatrix * fowW; vFowUv = vec2(fowW.x / fowSize, 1.0 - fowW.z / fowSize);`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D fowMap; varying vec2 vFowUv;')
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb *= texture2D(fowMap, vFowUv).r;'); };
    f.fow = true; m.onBeforeCompile = f; m.customProgramCacheKey = () => key; m.needsUpdate = true;
  }
  function hookFow(){
    if (fowHooked) return; fowHooked = true;
    THREE.Mesh.prototype.onBeforeRender = function(r, s, c, g, m){ if (m && !m.onBeforeCompile.fow && fowU.value) fowPatch(m); };
  }
  const GROUND_SINK = 0.12;
  function buildGround(){
    if (groundMesh) { scene.remove(groundMesh); groundMesh.traverse(o => o.geometry && o.geometry.dispose()); groundTex.dispose(); fowTex.dispose(); }
    // (the painted picture, render-terrain's groundArt — the 2D's; a slope's shade rides the fog texture's blue)
    groundData = new Uint8Array(MAP * MAP * 4); groundArtVer = -1; bshadowSig = null;
    if (typeof groundArt === 'function') { groundTex = new THREE.CanvasTexture(groundArt().c); groundTex.magFilter = THREE.NearestFilter; groundTex.anisotropy = 8; }   // (its pixels crisp up close, as the 2D's)
    else groundTex = new THREE.DataTexture(groundData, MAP, MAP);
    groundTex.colorSpace = THREE.SRGBColorSpace;
    const AM = groundTex.isCanvasTexture ? ART_M : 0, GN = MAP + 2 * AM;   // (the picture: the map and its sea ring — render-terrain groundArt)
    const geo = new THREE.PlaneGeometry(GN, GN, GN, GN);   // (a vertex a tile corner: the hills lift them — initHills)
    geo.rotateX(-Math.PI / 2);
    // No depth writes, drawn first: sprite billboards may dip below y=0.
    fowData = new Uint8Array(MAP * MAP * 4);
    fowTex = new THREE.DataTexture(fowData, MAP, MAP); fowTex.magFilter = fowTex.minFilter = THREE.NearestFilter; // crisp tile edges, as 2D
    fowU.value = fowTex; fowN.value = MAP; hookFow();
    const gm = new THREE.MeshBasicMaterial({ map: groundTex, depthWrite: false });
    // (the land's fog read at the map's own tile — the picture's uv, less its ring; past the map's edge: the sea's chunk)
    gm.onBeforeCompile = sh => { sh.uniforms.fowMap = { value: fowTex }; Object.assign(sh.uniforms, seaU); sh.vertexShader = seaVert(sh);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D fowMap;\n' + SEA_GLSL_PARS)
        .replace('#include <map_fragment>', `#include <map_fragment>
          // the sea laps: in the water the picture is read shifted to and fro along the shore's normal — its painted
          // bands slosh (nothing at the shore itself, so the coast stays put)
          // (the second read only in the water, its mip level from the pixel's own derivatives, taken before the branch: in a
          // branch a plain read took the wrong level along the edge — a dotted line of land and sea blended. WebGL1 has no
          // textureGrad: there, every pixel reads, the shift nought on the land)
          { vec2 sq = (floor(vSea * seaPx) + 0.5) / seaPx; float ssd = -coastAt(sq);
            vec2 nrm = vec2(coastAt(sq + vec2(0.5, 0.0)) - coastAt(sq - vec2(0.5, 0.0)), coastAt(sq + vec2(0.0, 0.5)) - coastAt(sq - vec2(0.0, 0.5)));
            nrm = nrm / max(length(nrm), 1e-3);   // (the shore's normal: its field's slope)
            vec2 luv = vMapUv + vec2(nrm.x, -nrm.y) * 0.16 * sin(seaT * 0.9 + (sq.x + sq.y) * 0.35) * smoothstep(0.0, 0.7, ssd) / ${GN.toFixed(1)};
          #if __VERSION__ >= 300
            vec2 gdx = dFdx(vMapUv), gdy = dFdy(vMapUv);
            if (ssd > 0.0) diffuseColor = textureGrad(map, luv, gdx, gdy);
          #else
            diffuseColor = texture2D(map, luv);
          #endif
          }
          ` + SEA_GLSL() + `
          // (the fog last: over the waves too — painted after it, they showed through the black of unexplored water)
          vec2 fwu = vec2((vMapUv.x * ${GN.toFixed(1)} - ${AM.toFixed(1)}) / ${MAP.toFixed(1)}, 1.0 - ((1.0 - vMapUv.y) * ${GN.toFixed(1)} - ${AM.toFixed(1)}) / ${MAP.toFixed(1)});
          if (all(greaterThanEqual(fwu, vec2(0.0))) && all(lessThanEqual(fwu, vec2(1.0)))) { vec4 fowG = texture2D(fowMap, fwu); diffuseColor.rgb *= fowG.r * (1.0 + (fowG.b * 255.0 - 128.0) * 0.0055); }   // (r: the fog; b: a slope's shade, as the 2D's)
          `); };
    gm.customProgramCacheKey = () => 'ground-fow-' + MAP;   // (the map's size is in its code)
    gm.onBeforeCompile.fow = true;
    groundMesh = new THREE.Mesh(geo, gm);
    groundMesh.renderOrder = -1;
    groundMesh.position.set(MAP / 2, 0, MAP / 2);
    scene.add(groundMesh);
    buildSea();
    // The ground hides what is behind a hill: it writes no depth itself (above), so a copy of it does — unseen, and
    // GROUND_SINK lower, clear of all that lies on or just under the ground (patches, shadows, outline shells).
    const sink = new THREE.MeshBasicMaterial({ colorWrite: false }); sink.onBeforeCompile = function(){}; sink.onBeforeCompile.fow = true;
    const under = new THREE.Mesh(geo, sink); under.position.y = -GROUND_SINK; under.renderOrder = -3; groundMesh.add(under);
    // beyond the map's edge: black too (the 2D map's void), just under the ground
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(MAP * 5, MAP * 5).rotateX(-Math.PI / 2), noHill(new THREE.MeshBasicMaterial({ color: '#000000', depthWrite: false }))); // hazed like the ground: no hard band against the sky
    edge.position.set(0, -0.002, 0); edge.renderOrder = -2; groundMesh.add(edge);             // (a child: it's rebuilt and dropped with the ground)
    groundFor = map;
    dropBuildings(); dropUnits(); heading.clear(); // a new world reuses entity ids
  }

  const rgbCache = new Map();
  function rgb(hex){
    let c = rgbCache.get(hex);
    if (!c) { const n = parseInt(hex.slice(1), 16); c = [n >> 16, (n >> 8) & 255, n & 255]; rgbCache.set(hex, c); }
    return c;
  }
  let groundArtVer = -1, bshadow = null, bshadowSig = null;
  function refreshGround(){
    for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) {
      const f = (fog[y] && fog[y][x]) || 0;
      const i = ((MAP - 1 - y) * MAP + x) * 4; // texture row 0 is the plane's far (+Z) edge
      // the tile's own colour and the fog of war, both per tile and crisp as 2D: unexplored black, explored-but-unseen dimmed
      fowData[i] = f === 2 ? 255 : f ? 140 : 0; fowData[i + 1] = 0; fowData[i + 2] = 128 + (elevAny && typeof hillShade === 'function' ? hillShade(x, y) * 10 : 0); fowData[i + 3] = 255;
      const cols = TCOL[map[y][x].t === TERRAIN.FOREST ? TERRAIN.GRASS : map[y][x].t] || TCOL[0]; // under a tree, grass: its shadow does the darkening
      const c = rgb(cols[(x * 7 + y * 13) % cols.length]), k = elevAny && typeof hillShade === 'function' ? 1 + hillShade(x, y) * 0.055 : 1;   // (a slope's shade, as 2D's)
      groundData[i] = Math.min(255, c[0] * k); groundData[i + 1] = Math.min(255, c[1] * k); groundData[i + 2] = Math.min(255, c[2] * k); groundData[i + 3] = 255;
    }
    const art = groundTex.isCanvasTexture ? groundArt() : null;
    // A building shows at ONE fog level, as 2D draws it (buildingFogLevel): its whole footprint takes that level in the
    // fog texture, so a building half on unexplored ground isn't half black
    for (const e of entities) {
      if (e.type !== 'building' || e.hp <= 0 || !bldgVisible(e)) continue;
      const lv = buildingFogLevel(e) === 2 ? 255 : 140, b = BLDGS[e.btype], w = e.w || b.w, h = e.h || b.h;
      for (let y = e.y; y < e.y + h; y++) for (let x = e.x; x < e.x + w; x++) {
        if (x < 0 || y < 0 || x >= MAP || y >= MAP) continue; const i = ((MAP - 1 - y) * MAP + x) * 4; if (fowData[i] < lv) fowData[i] = lv; }
    }
    // Building shadows: flat shapes on the ground under what is solid (buildingShadowPolys, render-buildings — the 2D's),
    // one mesh for them all, remade when the buildings in sight change. They share the trees' and units' stencil bit:
    // overlapping shadows darken once.
    let sig = ''; const cast = [];
    for (const e of entities) { if (e.type !== 'building' || e.hp <= 0 || !bldgVisible(e)) continue; cast.push(e); sig += e.id + ':' + e.btype + ':' + e.x + ',' + e.y + ',' + (e.w || 0) + (e.complete === false ? siteBare(e) ? 'p' : dockBare(e) ? 'b' : 's' : '') + (isPlayerTeam(e.team) ? teamAge[e.team] : '') + ';'; }
    if (sig !== bshadowSig) { bshadowSig = sig; const pos = [];
      for (const e of cast) for (const poly of buildingShadowPolys(e)) for (let i = 1; i < poly.length - 1; i++) for (const q of [poly[0], poly[i + 1], poly[i]]) pos.push(q[0], 0.005, q[1]);
      if (!bshadow) { bshadow = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: SHADOW, depthWrite: false,
        stencilWrite: true, stencilRef: 4, stencilFuncMask: 4, stencilWriteMask: 4, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp, side: THREE.DoubleSide })); bshadow.frustumCulled = false; }
      if (bshadow.parent !== scene) scene.add(bshadow);
      bshadow.geometry.dispose(); bshadow.geometry = new THREE.BufferGeometry(); bshadow.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bshadow.visible = pos.length > 0; }
    if (!art) groundTex.needsUpdate = true; else if (art.ver !== groundArtVer) { groundArtVer = art.ver; if (!groundSubUpload(art.dirty)) groundTex.needsUpdate = true; art.dirty = []; }
    fowTex.needsUpdate = true; updateSeaVeil();
  }

  // a mend landed (render-terrain's ground workers): into the texture now, not at the next static refresh
  window.onGroundMended = () => { const art = _gart; if (!scene || !renderer || !groundTex || !groundTex.isCanvasTexture || !art || art.ver === groundArtVer) return;
    groundArtVer = art.ver; if (!groundSubUpload(art.dirty)) groundTex.needsUpdate = true; art.dirty = []; };
  // The ground's mended boxes, sent to its texture alone: a whole upload of the picture (MAP·GROUND_PX square, 33MB on a
  // 90-tile map) stalled a phone's GPU ~100ms at every path worn or building sighted. False: upload it whole.
  function groundSubUpload(boxes){
    const p = renderer.properties.get(groundTex);
    if (!boxes || boxes.length > 32 || !p.__webglTexture || p.__version !== groundTex.version) return false;   // (not up yet, or new: whole)
    if (boxes.some(b => !b[4])) return false;
    const gl = renderer.getContext(), H = groundArt().c.height;
    renderer.state.bindTexture(gl.TEXTURE_2D, p.__webglTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    for (const [x, y, w, h, src] of boxes) { const buf = new Uint8Array(w * h * 4);   // (each box carries its own pixels: render-terrain _gPut)
      for (let r = 0; r < h; r++) buf.set(src.subarray(r * w * 4, (r + 1) * w * 4), (h - 1 - r) * w * 4);   // (flipped: the texture's row 0 is the picture's last, flipY)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, H - y - h, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf); }
    if (groundTex.generateMipmaps && groundTex.minFilter !== THREE.NearestFilter && groundTex.minFilter !== THREE.LinearFilter) gl.generateMipmap(gl.TEXTURE_2D);
    return true;
  }

  function bldgVisible(e){
    const f = buildingFogLevel(e);
    if (f === 0) return false;
    return f === 2 || sameSide(e.team, myTeam) || scoutedByMe.has(e.id);
  }
  function dropBuildings(){
    for (const w of solids.values()) dropSolid(w);
    solids.clear(); wallRuns();
  }

  // ART PROTOTYPE (?proto, or window.__artProto before the 3D loads): faces, fuller wheat. Viewer-only look; off by
  // default until approved.
  const ART_PROTO = typeof location !== 'undefined' && /[?&]proto\b/.test(location.search) || !!window.__artProto;
  // the steel (forge tiers, blades, tools, helmets) and gold colours: a broad sheen, as the painted icons' highlights
  const SHINY = new Map([['#a7abb0', 1], ['#a8adb3', 1], ['#c6cdd8', 1], ['#b9bec6', 1], ['#b8bfc6', 1], ['#dde3ea', 1], ['#f2f6fb', 1],
    ['#daa520', 2], ['#e8b90f', 2], ['#d1a017', 2], ['#c99815', 2]]);
  const DETAIL_K = 1.7;   // surface pattern contrast (the pattern's darkening, scaled up)
  // col is '#rrggbb', or '#rrggbb|detail' to add a surface texture (DETAIL).
  const ART3_AS = { planks: 'boards', stone: 'ashlar', rough: 'bigstone', shingles: 'tiles', stakes: 'logs' };
  function mat(col, twoSided){
    col = col.replace(/\|(\w+)$/, (m, d) => '|' + (ART3_AS[d] || d));
    const k = col + (twoSided ? '/2' : '');
    let m = mats.get(k);
    if (!m) {
      const [color, detail] = col.split('|');
      // Depth offsets order near-coincident layers: ink lines over surfaces,
      // surfaces over the outline hulls (else they fight at grazing angles).
      const shine = SHINY.get(color), base = { color, side: twoSided ? THREE.DoubleSide : THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
      m = shine ? new THREE.MeshPhongMaterial({ ...base, specular: shine === 2 ? '#fff2b0' : '#6b6b6b', shininess: shine === 2 ? 22 : 24 }) : new THREE.MeshLambertMaterial(base);   // (steel: a soft sheen; gold: a glint)
      if (detail) withDetail(m, detail);
      m.userData.detail = detail; m.userData.plain = !detail;             // (plain: a colour and nothing more — a rig merges these)
      mats.set(k, m);
      // made in the cached poses' placeholder team colour (or its light tint): a clone swaps it for the real team's
      if (color === VIL_TC) tcSwaps.set(m, t => mat(t + col.slice(VIL_TC.length), twoSided));
      else if (color === hemOf(VIL_TC)) tcSwaps.set(m, t => mat(hemOf(t) + col.slice(color.length), twoSided));
      else if (color === wizDark(VIL_TC)) tcSwaps.set(m, t => mat(wizDark(t) + col.slice(color.length), twoSided));
      else if (color === lightOf(VIL_TC)) tcSwaps.set(m, t => mat(lightOf(t) + col.slice(color.length), twoSided));
    }
    return m;
  }
  // Surface detail: a tileable grey pattern multiplying the art color, mapped
  // from world position (walls: along the face × height, so courses and boards
  // stay level; flat tops: x × z) — every model gets the same scale with no
  // UVs. Its darkening is scaled by DETAIL_K: courses and boards read, the art stays flat-colored.
  const DETAIL = { // [world units per tile repeat, painter]
    planks:  [0.5, (c, r) => rows(c, r, 4, true)],
    planksR: [0.5, (c, r) => { c.translate(64, 0); c.rotate(Math.PI / 2); rows(c, r, 4, true); }], // boards running the other way
    stakes:  [0.5, (c, r) => { c.translate(64, 0); c.rotate(Math.PI / 2); rows(c, r, 4, false); }], // upright palisade logs
    stone:   [0.6, (c, r) => blocks(c, r, 4, 2)],
    // a stone wall's masonry, as the 2D draws it (drawStoneWall): courses a third of 14 art px (WALL_COURSE:
    // the pattern repeats every six), bricks about a third of a tile long in running bond, one flat tone; joints as dark as blocks()'
    wall:    [28 / (PX * Math.sqrt(3) / 2), c => { tone(c, 255); c.fillRect(0, 0, 64, 64); tone(c, 190);
      for (let i = 0; i < 6; i++) { c.fillRect(0, i * 64 / 6, 64, 1.2); for (let j = 0; j < 2; j++) c.fillRect((j + (i % 2) * 0.5) * 32, i * 64 / 6, 1.2, 64 / 6); } }],
    slabs:   [2, (c, r) => blocks(c, r, 2, 2, 0)],
    shingles:[0.4, (c, r) => blocks(c, r, 6, 6)],
    plaster: [1, (c, r) => speckle(c, r, 240)],
    thatch:  [0.3, (c, r) => { tone(c, 255); c.fillRect(0, 0, 64, 64);                      // straw strands down the slope, in courses
      for (let k = 0; k < 70; k++) { tone(c, 196 + r() * 50 | 0); c.fillRect(r() * 64, r() * 64 - 8, 1 + r() * 1.2, 8 + r() * 14); }
      for (let i = 0; i < 4; i++) { tone(c, 186); c.fillRect(0, i * 16 + 15, 64, 1.2); } }],
    boards:  [0.84, (c, r) => { const n = 6, h = 64 / n; for (let i = 0; i < n; i++) { const k = r(); tone(c, k < 0.25 ? 240 : k > 0.75 ? 255 : 250); c.fillRect(0, i * h, 64, h + 1); tone(c, 212); c.fillRect(0, i * h, 64, 1.5); } }],
    deck:    [0.93, (c, r) => { const n = 6, h = 64 / n; for (let i = 0; i < n; i++) { const k = r(); tone(c, k < 0.35 ? 240 : k > 0.65 ? 255 : 248); c.fillRect(i * h, 0, h + 1, 64); tone(c, 205); c.fillRect(i * h, 0, 1.1, 64); } }],
    deckX:   [0.93, (c, r) => { const n = 6, h = 64 / n; for (let i = 0; i < n; i++) { const k = r(); tone(c, k < 0.35 ? 240 : k > 0.65 ? 255 : 248); c.fillRect(0, i * h, 64, h + 1); tone(c, 205); c.fillRect(0, i * h, 64, 1.1); } }],
    ashlar:  [1.14, (c, r) => ashlar(c, r, 6, 4)],
    bigstone:[2.18, (c, r) => ashlar(c, r, 8, 4)],   // (the Town Center's: five courses to its stone storey, four stones across a face, as the 2D's)
    tiles:   [0.78, (c, r) => { const n = 6, h = 64 / n, w = 64 / 5; for (let i = 0; i < n; i++) for (let j = -1; j < 5; j++) { tone(c, 246 + r() * 9 | 0); c.fillRect((j + (i % 2) * 0.5) * w, i * h, w, h + 1); }
      tone(c, 218); for (let i = 0; i < n; i++) { c.fillRect(0, i * h, 64, 1.3); for (let j = 0; j < 5; j++) c.fillRect((j + (i % 2) * 0.5) * w, i * h, 1, h); } }],
    logs:    [1, (c, r) => { for (let i = 0; i < 4; i++) { const k = r(); tone(c, k < 0.3 ? 238 : k > 0.7 ? 255 : 248); c.fillRect(i * 16, 0, 17, 64); tone(c, 206); c.fillRect(i * 16, 0, 1.8, 64); } }],   // (a palisade: four timbers a tile)
    straw:   [0.62, (c, r) => { tone(c, 255); c.fillRect(0, 0, 64, 64); tone(c, 206); for (let k = 0; k < 34; k++) { const x = (k * 13 + r() * 6) % 63, y = r() * 64, l = 5 + r() * 6; c.fillRect(x, y, 1, l); c.fillRect(x, y - 64, 1, l); } }],
    strawR:  [0.62, (c, r) => { c.translate(64, 0); c.rotate(Math.PI / 2); DETAIL.straw[1](c, r); }],   // (a shallow slope running along x: mapped from above)
    soil:    [1, (c, r) => speckle(c, r, 205)],
    // rough-cut stone (the Castle Town Center) — big blocks of uneven length, a tone each, lit along the top, shaded along the bottom, dark mortar
    rough:   [0.95, (c, r) => { const n = 3, h = 64 / n; tone(c, 150); c.fillRect(0, 0, 64, 64);
      for (let i = 0; i < n; i++) { let x0 = -(r() * 14 | 0); while (x0 < 64) { const w = 15 + r() * 14 | 0, t = 214 + r() * 40 | 0, y = i * h + 1.2;
        for (const dx of [0, 64]) { const bx = x0 + 1.2 - dx; tone(c, t); c.fillRect(bx, y, w - 1.2, h - 1.2); tone(c, Math.min(255, t + 16)); c.fillRect(bx, y, w - 1.2, 1.6);
          tone(c, t - 34); c.fillRect(bx, y + h - 3.4, w - 1.2, 2.2); tone(c, t - 14); c.fillRect(bx + w - 3, y, 1.8, h - 1.2); }
        x0 += w; } } }],
  };
  const tone = (c, v) => { c.fillStyle = `rgb(${v},${v},${v})`; };
  function rows(c, r, n, grain){ // long boards: a tone each, a dark seam, a little grain
    const h = 64 / n;
    for (let i = 0; i < n; i++) {
      tone(c, 232 + r() * 23 | 0); c.fillRect(0, i * h, 64, h);
      tone(c, 178); c.fillRect(0, i * h, 64, 1.2);
      if (grain) for (let k = 0; k < 2; k++) { tone(c, 222); c.fillRect(r() * 48 | 0, i * h + 3 + r() * (h - 6), 10 + r() * 14, 0.8); }
    }
  }
  function blocks(c, r, n, per, bond = 0.5){ // courses of blocks (running bond), light mortar joints
    const h = 64 / n, w = 64 / per;
    for (let i = 0; i < n; i++) for (let j = -1; j < per; j++) {
      const x = (j + (i % 2) * bond) * w;
      tone(c, 228 + r() * 27 | 0); c.fillRect(x, i * h, w, h);
      tone(c, 190); c.fillRect(x, i * h, 1.2, h); c.fillRect(x, i * h, w, 1.2);
    }
  }
  function ashlar(c, r, n, per){ // cut stone in running bond: a few stones a shade darker or lighter, joints as dark as the 2D's (faceStones)
    const h = 64 / n, w = 64 / per; tone(c, 246); c.fillRect(0, 0, 64, 64);
    for (let i = 0; i < n; i++) for (let j = 0; j < per; j++) { const x = (j + (i % 2) * 0.5) * w, k = r(); if (k > 0.34) continue; tone(c, k < 0.17 ? 228 : 255); c.fillRect(x, i * h, w, h); if (x + w > 64) c.fillRect(x - 64, i * h, w, h); }
    tone(c, 196); for (let i = 0; i < n; i++) { c.fillRect(0, i * h, 64, 1.2); for (let j = 0; j < per; j++) c.fillRect((j + (i % 2) * 0.5) * w, i * h, 1.2, h); }
  }
  function speckle(c, r, lo){
    tone(c, 255); c.fillRect(0, 0, 64, 64);
    for (let k = 0; k < 140; k++) { tone(c, lo + r() * (255 - lo) | 0); c.fillRect(r() * 64, r() * 64, 1 + r() * 2.5, 1 + r() * 2.5); }
  }
  const detailTex = new Map();
  function detailCanvas(name){
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    let seed = name.length * 977; // a fixed pattern per texture (viewer-only, but stable)
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    DETAIL[name][1](cv.getContext('2d'), r);
    return cv;
  }
  // A still model's whole body as ONE material: colour per vertex, and the surface pattern too (the attribute `det`
  // picks a layer of all the patterns stacked in one array texture; -1 none) — a house is a body, its outline, its ink.
  // (after the patterns, a soldier's armour — armorCanvas: its rows in the colour, and in the alpha how much of the
  // owner's colour shows there; laid by the part's uv, not the world)
  const DETAIL_IDS = Object.keys(DETAIL), ARMOR_IDS = ['scale', 'chain'], bodyMats = new Map(); let detailArr = null;
  function detailLayers(){
    if (!detailArr) { const cvs = DETAIL_IDS.map(detailCanvas).concat(ARMOR_IDS.map(armorCanvas)), n = cvs.length, data = new Uint8Array(64 * 64 * 4 * n);
      cvs.forEach((cv, i) => { const px = cv.getContext('2d').getImageData(0, 0, 64, 64).data;
        for (let y = 0; y < 64; y++) data.set(px.subarray(y * 256, y * 256 + 256), i * 16384 + (63 - y) * 256); });   // (rows flipped: as a canvas texture)
      detailArr = new THREE.DataArrayTexture(data, 64, 64, n); detailArr.wrapS = detailArr.wrapT = THREE.RepeatWrapping;
      detailArr.minFilter = THREE.LinearMipmapLinearFilter; detailArr.magFilter = THREE.LinearFilter; detailArr.generateMipmaps = true; detailArr.anisotropy = 4; detailArr.needsUpdate = true; }
    return detailArr;
  }
  // An armour layer: white under its dark rows (a multiplier); alpha = the owner's colour's share (scale: the chest
  // and shoulders whole, above a hard edge; chain: a faint wash all over).
  function armorCanvas(kind){
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d');
    const row = (y0, n, r, dx, col) => { c.strokeStyle = col; c.lineWidth = 1.3; for (let i = 0; i < n; i++) for (let x = (i % 2) * dx / 2 - dx; x < 70; x += dx) { c.beginPath(); c.arc(x, y0 + i * r * 1.45, r, 0, Math.PI); c.stroke(); } };
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, 64, 64);
    if (kind === 'scale') { row(31, 6, 3.2, 6.4, 'rgb(153,153,153)'); c.fillStyle = 'rgb(115,115,115)'; c.fillRect(0, 29, 64, 1.6); }
    else row(2, 22, 2.1, 4.2, 'rgb(171,171,171)');
    const im = c.getImageData(0, 0, 64, 64), d = im.data;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) d[(y * 64 + x) * 4 + 3] = kind === 'scale' ? (y < 30 ? 255 : 0) : 51;
    c.putImageData(im, 0, 0); return cv;
  }
  function bodyMat(side){
    let m = bodyMats.get(side); if (m) return m;
    detailLayers();
    m = new THREE.MeshLambertMaterial({ vertexColors: true, side, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const scales = DETAIL_IDS.map(k => 1 / DETAIL[k][0]);
    m.onBeforeCompile = sh => {
      sh.uniforms.detailArr = { value: detailArr }; sh.uniforms.detailScales = { value: scales }; sh.uniforms.detailK = { value: DETAIL_K };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float det; varying float vDet; varying vec3 vWPos; varying vec3 vWNrm;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvDet = det; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNrm = mat3(modelMatrix) * objectNormal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vDet; varying vec3 vWPos; varying vec3 vWNrm; uniform mediump sampler2DArray detailArr; uniform float detailScales[' + scales.length + ']; uniform float detailK;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec3 an = abs(normalize(vWNrm)); int di = int(max(vDet, 0.0) + 0.5);
          vec2 duv = an.y > 0.85 ? vWPos.xz : vec2(an.x > an.z ? vWPos.z : vWPos.x, -vWPos.y);
          vec3 dpat = texture(detailArr, vec3(duv * detailScales[di], float(di))).rgb;
          diffuseColor.rgb *= mix(vec3(1.0), max(vec3(0.0), 1.0 - detailK * (1.0 - dpat)), step(-0.5, vDet));`);
    };
    m.customProgramCacheKey = () => 'body';
    bodyMats.set(side, m); return m;
  }
  function withDetail(m, name){
    const [span, paint] = DETAIL[name];
    let tex = detailTex.get(name);
    if (!tex) {
      tex = new THREE.CanvasTexture(detailCanvas(name)); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4;
      detailTex.set(name, tex);
    }
    m.onBeforeCompile = sh => {
      sh.uniforms.detailMap = { value: tex }; sh.uniforms.detailScale = { value: 1 / span }; sh.uniforms.detailK = { value: DETAIL_K };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNrm = mat3(modelMatrix) * objectNormal;'); // after skinning: patterns ride a skinned part
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm; uniform sampler2D detailMap; uniform float detailScale; uniform float detailK;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec3 an = abs(normalize(vWNrm));
          vec2 duv = an.y > 0.85 ? vWPos.xz : vec2(an.x > an.z ? vWPos.z : vWPos.x, -vWPos.y);
          diffuseColor.rgb *= max(vec3(0.0), 1.0 - detailK * (1.0 - texture2D(detailMap, duv * detailScale).rgb));`);
    };
    m.customProgramCacheKey = () => 'detail';
  }
  const isWallLike = t => isWallBtype(t.btype) || isGateBtype(t.btype) || isTowerBtype(t.btype);
  // Half-width of what a wall link butts against: tower shaft, gate end pillar, wall pillar.
  const pillarHalf = t => isTowerBtype(t.btype) ? 0.22 : isGateBtype(t.btype) ? 7 / 32 : 9 / 64;
  // Walls and gates after the art (wallPiece, palePiece): a palisade is a row of upright logs, its gate two log posts; a
  // stone wall two edges with its owner's path between, blocks on them from the Castle Age; a stone gate has two round
  // posts (roundPost). A gate's door slides up with gateProgress.
  // The walls' inner lines, in the buildings' ink: a box's 12 edges, or — for a run or door butting into pillars — only
  // its 4 edges ALONG `along` ('x'|'z'), never the end edges buried in a pillar face.
  function softEdges(g, x0, z0, x1, z1, y0, y1, along){
    const P = [], seg = (a, b) => P.push(...a, ...b);
    for (const y of [y0, y1]) for (const z of [z0, z1]) if (along !== 'z') seg([x0, y, z], [x1, y, z]);
    for (const y of [y0, y1]) for (const x of [x0, x1]) if (along !== 'x') seg([x, y, z0], [x, y, z1]);
    if (!along) for (const x of [x0, x1]) for (const z of [z0, z1]) seg([x, y0, z], [x, y1, z]);
    const geo = own(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.add(new THREE.LineSegments(geo, ink));
  }
  // (ghostAt: the wall pieces, gate or tower being placed, where they fit — updateGhost. The standing walls see them as
  // the tiles' occupants, so they are drawn as they will be once it is built: the 2D's ghostOverlay, render-fx.js.)
  let ghostAt = new Map(), ghostSig = '';
  const occupantAt = (x, y) => { const g = ghostAt.get(y * MAP + x); if (g) return g; const row = map[y], cell = row && row[x]; return cell && cell.occupied != null ? entitiesById.get(cell.occupied) : null; };
  // A town's wall is hundreds of pieces of three draws each (body, outline, ink). The finished, whole ones are drawn
  // merged, a run per 8×8 tiles; each piece keeps its own model, on a layer the camera doesn't draw, for all that reads
  // it (picking, selection and x-ray rims, bounds). A run is rebuilt when its pieces change, or show or hide.
  const RUN_LAYER = 1, runs = new Map(); let runUid = 0;
  // (its still, merged meshes — not a flag, the sails, a door: those are named, or groups)
  function joinRun(rec, e){
    const c = centerOf(e); rec.run = (c.x >> 3) + (c.y >> 3) * 4096; rec.uid = ++runUid;
    for (const o of rec.obj.children) if ((o.isMesh || o.isLineSegments) && !o.name && !o.children.length) { o.layers.set(RUN_LAYER); o.userData.run = true; }
  }
  function wallRuns(){
    const by = new Map();
    for (const rec of solids.values()) if (rec.run != null && !rec.hid) { let m = by.get(rec.run); if (!m) by.set(rec.run, m = { sig: '', recs: [] }); m.sig += rec.uid + ','; m.recs.push(rec); }
    for (const [k, run] of runs) { const m = by.get(k); if (m && m.sig === run.sig) continue;
      for (const o of run.objs) { scene.remove(o); o.geometry.dispose(); } runs.delete(k); }
    const v = new THREE.Vector3(), nm = new THREE.Matrix3();
    for (const [k, m] of by) { if (runs.has(k)) continue;
      const groups = new Map();
      for (const rec of m.recs) { rec.obj.updateMatrixWorld(true);
        for (const c of rec.obj.children) { if (!c.userData.run) continue; const gk = c.material.uuid + '|' + c.renderOrder; let g = groups.get(gk); if (!g) groups.set(gk, g = { src: c, parts: [] }); g.parts.push(c); } }
      const objs = [];
      for (const { src, parts } of groups.values()) {
        let nv = 0, ni = 0; for (const c of parts) { nv += c.geometry.attributes.position.count; ni += c.geometry.index ? c.geometry.index.count : 0; }
        const bg = new THREE.BufferGeometry(), idx = src.geometry.index ? new Uint32Array(ni) : null; let oi = 0;
        for (const name in src.geometry.attributes) { const size = src.geometry.attributes[name].itemSize, arr = new Float32Array(nv * size); let ov = 0;
          for (const c of parts) { const A = c.geometry.attributes[name], n = c.geometry.attributes.position.count, M = c.matrixWorld;
            if (name === 'position') for (let i = 0; i < n; i++) { v.fromBufferAttribute(A, i).applyMatrix4(M); arr.set([v.x, v.y, v.z], (ov + i) * 3); }
            else if (name === 'normal') { nm.getNormalMatrix(M); for (let i = 0; i < n; i++) { v.fromBufferAttribute(A, i).applyMatrix3(nm); arr.set([v.x, v.y, v.z], (ov + i) * 3); } }   // (not normalised: an outline's push keeps its zero normals)
            else if (A) arr.set(A.array.subarray(0, n * size), ov * size);
            ov += n; }
          bg.setAttribute(name, new THREE.BufferAttribute(arr, size)); }
        if (idx) { let ov = 0; for (const c of parts) { const I = c.geometry.index.array; for (let i = 0; i < I.length; i++) idx[oi++] = I[i] + ov; ov += c.geometry.attributes.position.count; }
          bg.setIndex(new THREE.BufferAttribute(idx, 1)); }
        bg.computeBoundingSphere();
        const o = src.isLineSegments ? new THREE.LineSegments(bg, src.material) : new THREE.Mesh(bg, src.material); o.renderOrder = src.renderOrder; scene.add(o); objs.push(o);
      }
      runs.set(k, { sig: m.sig, objs });
    }
  }
  function refreshWall(e){
    const arms = wallArms(e, occupantAt, n => !isTowerBtype(n.btype)), pale = !!paleStage(e), hurt = isHurt(e) && !pale, key = wallKey(e, arms) + (hurt ? ':hurt' : '');
    let rec = solids.get(e.id);
    if (rec && rec.key === key) return;
    if (bldSpent > BLD_MS) { bldLeft = true; return; }   // (this frame's building is done: the old model stands till its turn)
    const tb = performance.now();
    if (rec) { if ((rec.site || rec.paleSite) && e.complete) siteDone(e); dropSolid(rec); }
    const c0 = centerOf(e); if (pale && e.complete && rec && rec.hp > e.hp) puffBurst(c0.x, 0.12, c0.y, 3);
    const r = wallModel(e, arms); r.hp = e.hp; r.paleSite = pale && !e.complete; r.step = pale && paleStep(e); r.obj.userData.bid = e.id;
    const b = BLDGS[e.btype];
    // (a finished, whole piece merges by material, as a building does, and joins its neighbours' run — wallRuns. A gate:
    // its wall sections merged apart and marked, for its selection rim; the door stays its own.)
    if (pale || (e.complete && !hurt)) {
      if (r.door) { const g = r.obj, armG = new THREE.Group(); g.remove(r.door);
        for (const c of g.children.filter(c => c.userData.arm)) { g.remove(c); armG.add(c); }
        bakeWhole(armG); bakeWhole(g); bakeWhole(r.door);
        for (const c of armG.children.slice()) { c.userData.arm = true; g.add(c); } }
      else bakeStill(r.obj);
      if (!pale) joinRun(r, e);
      if (r.door) r.obj.add(r.door);
    }
    if (pale) {} else if (!e.complete) { r.site = constructionSite(r.obj, e.x, e.y, e.w || b.w, e.h || b.h, false); r.siteOf = e.id; }
    else if (hurt) { r.dmg = buildingDamage(r.obj, e.x, e.y, e.w || b.w, e.h || b.h); r.dmg.jump(Math.min(DMG_FROM, e.hp / e.maxHp)); }
    scene.add(r.obj); solids.set(e.id, { ...r, key });
    bldSpent += performance.now() - tb;
  }
  // The links a wall/gate e draws to its same-team wall-like neighbors (at(x, y) → the entity there); shared(n):
  // n draws that link itself, so e leaves its -x/-z one to it.
  // A stone piece's shape is the 2D's (stoneShape, render-buildings.js), in arms.stone: { S, x, z }, its middle. A gate has
  // stretches only toward towers and other gates (a wall piece runs to it): stone ones there too, wooden ones in sevens —
  // tile centre x, z; axis (0: along x, 1: along z, 2 and 3: the slants); from, to (tiles off that centre); two unused.
  function wallArms(e, at, shared){
    const b = BLDGS[e.btype], w = e.w || b.w, h = e.h || b.h, arms = [], gate = isGateBtype(e.btype);
    const like = (x, y) => { const n = at(x, y); return !!n && n.team === e.team && isWallLike(n); };
    arms.dg = isDiagGate(e) ? e.gateRun || gateDiagRun(e.x, e.y, like) || 1 : 0;   // (a gate on a slanted run: which way)
    const lay = stoneLay(e.team);
    if (gate) {
      for (let fy = e.y; fy < e.y + h; fy++) for (let fx = e.x; fx < e.x + w; fx++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = at(fx + dx, fy + dy);
        if (!n || n === e || n.id === e.id || n.team !== e.team || !isWallLike(n) || isWallBtype(n.btype) || wallRung(like, fx, fy, dx, dy)) continue;
        if (dx + dy < 0 && shared(n)) continue;   // (the other gate's own)
        if (e.btype === 'SGATE') { (arms.stone = arms.stone || []).push({ S: stoneShape(stoneLinkArms(ROUND_FOOT, roundFoot(n) || WOOD_FOOT, dx, dy), lay, 0), x: fx + 0.5 + dx / 2, z: fy + 0.5 + dy / 2 }); continue; }
        const s0 = pillarHalf(e), s1 = 1 - pillarHalf(n), neg = dx + dy < 0;
        arms.push(fx + 0.5, fy + 0.5, dx ? 0 : 1, neg ? -s1 : s0, neg ? -s0 : s1, 0, 0);
      }
      return arms;
    }
    if (e.btype === 'WALL') { arms.pale = paleLogs(e, like, at).out; return arms; }
    // a stone piece: its shape is the 2D's (stoneShape), running on into the next piece where both are whole
    const whole = b => b.complete && !isHurtWall(b);
    arms.stone = [{ S: stoneShape(stoneArms(e, like, at, n => whole(e) && whole(n) && stoneLay(n.team).h === lay.h), lay, 0.02), x: e.x + 0.5, z: e.y + 0.5 }];
    return arms;
  }
  const wallKey = (e, arms) => (e.complete ? 1 : 0) + ':' + ageOf(e) + ':' + teamColor(e.team) + ':' + arms.join(',') + (arms.pale ? 'p' + arms.pale.join(';') : '') + paleStep(e) + (arms.dg ? ':d' + arms.dg : '') + (arms.stone || []).map(s => ':' + s.S.key + '@' + s.x + ',' + s.z).join('');
  // One upright log (drawPaleLog's, js/render-terrain.js): bark, its owner's band, a sharpened tip — or a snapped one (tip 0; broken: which). h 0: its hole. Heights in art px.
  let paleGeo = null;
  function paleLog(g, x, z, r, { h, tip, broken }, band, tc){
    if (!paleGeo) { const S = 10; paleGeo = { rod: new THREE.CylinderGeometry(1, 1, 1, S, 1, true).translate(0, 0.5, 0), tip: new THREE.ConeGeometry(1, 1, S, 1, true).translate(0, 0.5, 0), hole: new THREE.CircleGeometry(1, S).rotateX(-Math.PI / 2).rotateY(Math.PI / 2) };
      const prof = t => (new THREE.LatheGeometry(t.map(([a, b]) => new THREE.Vector2(a, b)), S)); paleGeo.hull = (t, H) => { const k = t + ':' + H; return paleGeo[k] || (paleGeo[k] = prof(t ? [[0, 0], [1, 0], [1, 1], [0, 1 + t / H]] : [[0, 0], [1, 0], [1, 1], [0, 1]])); };
      // (a snapped top: PALE_SPLIT's shape round it — a plain rim, splinters on a ring inside it)
      const c = new THREE.LatheGeometry([[0, 0], [1, 0], [0.5, 1], [0, 1]].map(([a, b]) => new THREE.Vector2(a, b)), S), q = c.attributes.position, up = PALE_SPLIT.flat();
      for (let i = 0; i < q.count; i++) if (q.getY(i) > 0.9) { const d = Math.hypot(q.getX(i), q.getZ(i)), k = ((Math.round(Math.atan2(q.getZ(i), q.getX(i)) / (2 * Math.PI) * S) % S) + S) % S; q.setY(i, d < 0.1 ? 1.6 : up[k][1]); }
      const f = paleGeo.split = c.toNonIndexed(); f.computeVertexNormals(); f.setIndex([...Array(f.attributes.position.count).keys()]); }
    if (!h) { const m = new THREE.Mesh(paleGeo.hole, mat('#4a331b')); m.position.set(x, 0.012, z); m.scale.set(r * 0.8, 1, r * 0.8); g.add(m); return; }   // (its hole, before it is set)
    const part = (geo, col, y0, y1, k = 1) => { const m = new THREE.Mesh(geo, mat(col)); m.position.set(x, y0 / HPX, z); m.scale.set(r * k, Math.max(1e-3, (y1 - y0) / HPX), r * k); g.add(m); return m; };
    const m = part(paleGeo.rod, PALE_BARK, 0, h); m.userData.hullGeo = paleGeo.hull(tip, h);
    if (band && h > band[1]) part(paleGeo.rod, tc, band[0], band[1], 1.04);
    if (tip) part(paleGeo.tip, PALE_CUT, h, h + tip); else { const s = part(paleGeo.split, PALE_CUT, h, h + Math.sqrt(r / paleR)); s.rotation.y = Math.floor(broken * 10) * Math.PI / 5; s.userData.hullGeo = paleGeo.split; }
  }
  // A stretch of stone wall (stoneShape, render-buildings.js) about (cx, cz): the wall, its owner's path between two
  // edges, its blocks. All inner lines soft and only where it turns: none under a block, none across a join. site: cut
  // open as it rises or breaks, so solid all round.
  function stoneWallModel(g, S, cx, cz, tc, site){
    const COL = ['#cfc8b6|wall', '#e0d8c6', tc], y = h => h / HPX, H = S.h, at = (p, h) => [cx + p[0], y(h), cz + p[1]], line = soft3('#8f8573'), L = [], foot = [];
    const seg = (a, b) => L.push(V3(a), V3(b)), next = (p, i) => p[(i + 1) % p.length], same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-5;
    const piece = (faces, shell, depth) => { const m = solid(g, COL, site ? shell : faces, { depth }), full = solid(g, COL, shell); m.userData.hullGeo = full.userData.hullGeo; g.remove(full); for (const o of m.children.slice()) if (o.isLineSegments) m.remove(o); };
    const prism = (p, h0, h1, open, top) => { const turn = polyTurn(p), side = p.map((a, i) => { const b = next(p, i), o = polyOut(p, i, turn); return same(a, b) ? null : { loop: [at(a, h0), at(b, h0), at(b, h1), at(a, h1)], out: [o[0], 0, o[1]], holes: [], i }; }).filter(Boolean);
      return { faces: [...side.filter(f => !open(f.i)), ...top], shell: [...side, ...top, { loop: p.map(q => at(q, h0)), out: [0, -1, 0], holes: [] }] }; };
    const W = S.wall.p, D = S.deck.p, up = [0, 1, 0];
    // (its top: a strip of edge along each side of it, the path between)
    const top = W.map((a, i) => ({ loop: [a, next(W, i), next(D, i), D[i]].map(q => at(q, H)), i })).filter(f => !S.wall.e[f.i].cut && !same(W[f.i], next(W, f.i))).map(f => ({ loop: f.loop, out: up, holes: [], mat: 1 })).concat({ loop: D.filter((a, i) => !same(a, next(D, i))).map(q => at(q, H)), out: up, holes: [], mat: 2 });
    const w = prism(W, 0, H, i => S.wall.e[i].cut, top); piece(w.faces, w.shell, STONE_WALL.t);
    W.forEach((a, i) => { const e = S.wall.e[i], b = next(W, i); if (e.cut) return; seg(at(a, H + 0.05), at(b, H + 0.05)); foot.push(V3(at(a, 0.16)), V3(at(b, 0.16))); e.up.forEach((u, k) => { if (u) seg(at(k ? b : a, 0), at(k ? b : a, H)); }); });
    D.forEach((a, i) => { if (!S.deck.e[i].cut) seg(at(a, H + 0.05), at(next(D, i), H + 0.05)); });
    if (S.mh) for (const b of S.blocks) { const p = b.p, q = prism(p, H, H + S.mh, i => i === b.cut, [{ loop: p.map(v => at(v, H + S.mh)), out: up, holes: [], mat: 1 }]); piece(q.faces, q.shell, STONE_WALL.rim / 2);
      p.forEach((a, i) => { if (i !== b.cut) seg(at(a, H + S.mh), at(next(p, i), H + S.mh)); if (i !== b.cut && (i + p.length - 1) % p.length !== b.cut) seg(at(a, H), at(a, H + S.mh)); if (i !== b.cut && !b.face.includes(i)) seg(at(a, H + 0.1), at(next(p, i), H + 0.1)); }); }
    // (its path's stones, as the 2D lays them: two rows, half a stone apart)
    const pave = [], q = STONE_WALL.t - STONE_WALL.rim, on = (a, s, v) => pave.push(V3(at(S.pt(a, s, v), H + 0.05)));
    if (!site) for (const s of S.sides) for (const [a, sg] of [[s.a, 1], [s.b, -1]]) { const E = a.L - (a.end ? STONE_WALL.rim : 0), c = s.c(q), far = a.u[0] + a.u[1] > 1e-6 || (Math.abs(a.u[0] + a.u[1]) < 1e-6 && a.u[0] > 0);
      for (let d = (sg > 0) === far ? 0.25 : 0.125; d < E - 0.01; d += 0.25) { if (d <= c) continue; on(a, d, 0); on(a, d, sg * q); }
      if (sg > 0) { on(a, 0, 0); on(a, E, 0); } }
    for (const [P, m] of [[L, line], [foot, ink], [pave, soft3(mixAt(tc, '#000000', 0.22))]]) if (P.length) g.add(new THREE.LineSegments(own(new THREE.BufferGeometry().setFromPoints(P)), m));
  }
  function wallModel(e, arms){
    const b = BLDGS[e.btype], w = e.w || b.w, h = e.h || b.h, gate = isGateBtype(e.btype);
    const stone = e.btype === 'SWALL' || e.btype === 'SGATE', a = ageOf(e), tc = teamColor(e.team);
    const g = new THREE.Group();   // (full height: a site rises by its cut — constructionSite)
    for (const { S, x, z } of arms.stone || (e.btype === 'SWALL' ? [{ S: stoneShape([], stoneLay(e.team), 0), x: e.x + 0.5, z: e.y + 0.5 }] : [])) stoneWallModel(g, S, x, z, tc, !e.complete || isHurt(e));
    if (gate) for (const o of g.children) o.userData.arm = true;   // (its stubs: a gate's selection outline leaves these out — updateSelection)
    // What stands on the slant is built square about the origin — x along (1, -1), z along (1, 1) — then turned on to (cx, cz).
    const turnOn = (cx, cz, build, on = g) => { const n = on.children.length, c = Math.SQRT1_2; build();
      for (const o of on.children.slice(n)) { const { x, z } = o.position; o.position.x = cx + (x + z) * c; o.position.z = cz + (z - x) * c; o.rotation.y = Math.PI / 4; } };
    if (arms.pale) { const st = paleStage(e); for (const [u, v, end] of arms.pale) paleLog(g, e.x + 0.5 + u, e.y + 0.5 + v, paleR * (end ? PALE.end : 1), paleLogAt(e, st, u, v, PALE.h + (end ? PALE.endH : 0), PALE.tip), PALE.band, tc); addHulls(g, true); return { obj: g }; }
    // (a wooden stub, between towers and gates: its logs — drawWallLink's)
    const stub = (cx, cz, axis, s0, s1) => { const n0 = g.children.length, D = [[1, 0], [0, 1], [Math.SQRT1_2, -Math.SQRT1_2], [Math.SQRT1_2, Math.SQRT1_2]][axis], step = axis > 1 ? Math.SQRT2 / PALE.Nd : 1 / PALE.N;
      for (let i = Math.ceil(s0 / step); i * step <= s1; i++) paleLog(g, cx + D[0] * i * step, cz + D[1] * i * step, paleR, PALE, PALE.band, tc);
      for (const o of g.children.slice(n0)) o.userData.arm = true; };
    for (let i = 0; i < arms.length; i += 7) stub(...arms.slice(i, i + 5));
    if (!gate) { addHulls(g, true); return { obj: g }; }   // union outlines: drawn first, the parts paint over them
    // Gate: end pillars on the first and last tile of its line, a door between.
    const alongZ = h > w, n = Math.max(w, h);
    const dg = arms.dg;   // (on a slanted run: the posts along it, DIAG_POST off its centre, the door between, all square to the run)
    const gx = e.x + 0.5, gy = e.y + 0.5, dp = DIAG_POST, ends = dg === 1 ? [[gx - dp, gy + dp], [gx + dp, gy - dp]] : dg === 2 ? [[gx - dp, gy - dp], [gx + dp, gy + dp]]
      : [[e.x + 0.5, e.y + 0.5], alongZ ? [e.x + 0.5, e.y + n - 0.5] : [e.x + n - 0.5, e.y + 0.5]];
    const PO = PALE.post, gStage = stone ? null : paleStage(e);
    if (!stone) ends.forEach(([cx, cz], i) => paleLog(g, cx, cz, palePostR, paleLogAt(e, gStage, i, 0, PO.h, PO.tip, i), PO.band, tc));
    else for (const [cx, cz] of ends) roundPost(g, cx, cz, roundLay('SGATE', a), tc);
    const [a0, a1] = ends, doorH = 16 / HPX, dt = 2 / 32; // the door slab: drawWallLink thick 2 each side
    const door = new THREE.Group(), postHalf = !stone ? palePostR * 0.97 : ROUND_POST.r * Math.cos(Math.PI / ROUND_POST.n) + 0.004, span0 = (alongZ ? a0[1] : a0[0]) + postHalf, span1 = (alongZ ? a1[1] : a1[0]) - postHalf; // a hair short of the pillars: no end face lying on theirs, none inside them (an open site shows their inside)
    const dx0 = alongZ ? a0[0] - dt : span0, dx1 = alongZ ? a0[0] + dt : span1, dz0 = alongZ ? span0 : a0[1] - dt, dz1 = alongZ ? span1 : a0[1] + dt;
    if (dg) turnOn(e.x + 0.5, e.y + 0.5, () => { const L = Math.SQRT2 * DIAG_POST - postHalf, b = dg === 1 ? [-L, -dt, L, dt] : [-dt, -L, dt, L];
      boxAt(door, topped('#8b5a2b|deck', '#a5723a'), ...b, 0, doorH, 'hull'); softEdges(door, ...b, 0, doorH, dg === 1 ? 'x' : 'z'); }, door);
    else { boxAt(door, topped('#8b5a2b|deck', '#a5723a'), dx0, dz0, dx1, dz1, 0, doorH, 'hull'); softEdges(door, dx0, dz0, dx1, dz1, 0, doorH, alongZ ? 'z' : 'x'); }
    if (gStage && gStage.up <= 0.84) { addHulls(g, true); return { obj: g }; }   // (its door goes in last)
    door.userData.keepWhole = true; g.add(door);
    addHulls(g, true); // union outlines: drawn first, the parts paint over them — a run's outline can't show through the pillar it butts into
    return { obj: g, door, doorOf: e.id };
  }
  // ---- 3D building models, detailed after the 2D art ----
  // Real, lit 3D in the art's palette (WOOD / AGE_WALLS / team colors) with
  // black ink edges like its outlines, carrying the drawing's details —
  // windows, doors, half-timber, chimneys, keep parapet and merlons,
  // fascia, fences, dummies, slits, stalls — at the art's positions (screen
  // px → world via the iso axes). HPX = the art's vertical px per world unit
  // (2:1 iso = a camera 30° up, so PX·cos30°). __povIsoCheck compares a
  // model with its drawing from the exact iso angle.
  const HPX = PX * Math.sqrt(3) / 2;
  const HULL_MATS = new Set(); // every outline-shell material
  let ink = null, hullMat = null, hullUnionMat = null, hullWorldMat = null, edgeCache = new Map(), pyramidGeo = null;
  // Geometry made for one model (not the shared box/rod/pyramid) is freed with it.
  const own = geo => { geo.userData.own = true; return geo; };
  function dropSolid(rec){
    if (rec.roof) for (const t of rec.roof) dropVillager(t);
    if (rec.yard) for (const t of rec.yard) dropVillager(t);
    scene.remove(rec.obj);
    rec.obj.traverse(o => {
      if (o.userData.siteOwn) [].concat(o.material).forEach(m => m.dispose());
      if (o.geometry && o.geometry.userData.own) {
        const eg = edgeCache.get(o.geometry);
        if (eg) { eg.dispose(); edgeCache.delete(o.geometry); }
        o.geometry.dispose();
      }
    });
  }
  // Ink the silhouette + hard edges; round shapes (thresh 30°) only get rims.
  // Ink for a solid: its OUTWARD creases only — a corner, a rim. A fold inward (a merlon's foot on its walk, a post into
  // its wall) is one connected piece: no line; nor is a flat run. Corners are welded by distance (rounded keys split a
  // point sitting on a rounding boundary), and every triangle edge is cut at the corners lying along it, so two faces
  // that meet at a T-junction share edge pieces exactly. A piece only one face owns is a true open edge: inked.
  function creaseEdges(geo, thresh = 20){
    const pos = geo.attributes.position, idx = geo.index, n = idx ? idx.count : pos.count, cos = Math.cos(thresh * Math.PI / 180), E = 1e-5;
    // (cells keyed by one number, counted from the first corner: 27 string keys a vertex was a third of a big model's build)
    const pts = [], cells = new Map(), cellOf = v => Math.floor(v / 1e-3), CK = 131072; let c0 = null;
    const weld = (x, y, z) => { const cx = cellOf(x), cy = cellOf(y), cz = cellOf(z); if (!c0) c0 = [cx - CK / 2, cy - CK / 2, cz - CK / 2];
      const ux = cx - c0[0], uy = cy - c0[1], uz = cz - c0[2];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const cl = cells.get(((ux + i) * CK + (uy + j)) * CK + (uz + k)); if (!cl) continue;
        for (let q = 0; q < cl.length; q++) { const p = pts[cl[q]], ex = p.x - x, ey = p.y - y, ez = p.z - z; if (ex * ex + ey * ey + ez * ez < E * E) return cl[q]; } }
      const r = pts.push(new THREE.Vector3(x, y, z)) - 1, c = (ux * CK + uy) * CK + uz; (cells.get(c) || cells.set(c, []).get(c)).push(r); return r; };
    const tris = [], tri = new THREE.Triangle();
    for (let t = 0; t + 2 < n; t += 3) {
      const v = [0, 1, 2].map(k => { const i = idx ? idx.getX(t + k) : t + k; return weld(pos.getX(i), pos.getY(i), pos.getZ(i)); });
      if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
      const nr = tri.set(pts[v[0]], pts[v[1]], pts[v[2]]).getNormal(new THREE.Vector3()); if (nr.lengthSq() < 0.5) continue;
      tris.push({ v, n: nr });
    }
    // every edge cut at the welded corners on it → pieces keyed by their two ends, each listing the faces that own it
    const pieces = new Map(), d = new THREE.Vector3(), w = new THREE.Vector3();
    // (the corners lying along an edge are looked up in a coarse grid over them: every edge against every corner was
    // most of a Town Center's build — its awning's cloth, ~100ms in one frame)
    const np = pts.length, PX = new Float64Array(np), PY = new Float64Array(np), PZ = new Float64Array(np), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], GN = 12, grid = new Map();
    for (let r = 0; r < np; r++) { const p = pts[r]; PX[r] = p.x; PY[r] = p.y; PZ[r] = p.z; lo[0] = Math.min(lo[0], p.x); lo[1] = Math.min(lo[1], p.y); lo[2] = Math.min(lo[2], p.z); hi[0] = Math.max(hi[0], p.x); hi[1] = Math.max(hi[1], p.y); hi[2] = Math.max(hi[2], p.z); }
    const gs = [0, 1, 2].map(k => Math.max(hi[k] - lo[k], 1e-6) / GN), gi = (v, k) => Math.max(0, Math.min(GN - 1, Math.floor((v - lo[k]) / gs[k])));
    for (let r = 0; r < np; r++) { const c = (gi(PX[r], 0) * GN + gi(PY[r], 1)) * GN + gi(PZ[r], 2); (grid.get(c) || grid.set(c, []).get(c)).push(r); }
    for (const { v, n: nr } of tris) for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3], o = pts[v[(k + 2) % 3]], A = pts[a], L = d.subVectors(pts[b], A).length(); d.divideScalar(L);
      const on = [[0, a]], B = pts[b], ax = A.x, ay = A.y, az = A.z, dx = d.x, dy = d.y, dz = d.z;
      const test = r => { if (r === a || r === b) return; const wx = PX[r] - ax, wy = PY[r] - ay, wz = PZ[r] - az, t = wx * dx + wy * dy + wz * dz;
        if (t > E && t < L - E) { const rx = wx + dx * -t, ry = wy + dy * -t, rz = wz + dz * -t; if (rx * rx + ry * ry + rz * rz < E * E) on.push([t, r]); } };
      const x0 = gi(Math.min(ax, B.x) - E, 0), x1 = gi(Math.max(ax, B.x) + E, 0), y0 = gi(Math.min(ay, B.y) - E, 1), y1 = gi(Math.max(ay, B.y) + E, 1), z0 = gi(Math.min(az, B.z) - E, 2), z1 = gi(Math.max(az, B.z) + E, 2);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) * 4 > np) for (let r = 0; r < np; r++) test(r);   // (a long slanting edge: its box holds more cells than there are corners)
      else for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) for (let k2 = z0; k2 <= z1; k2++) { const c = grid.get((i * GN + j) * GN + k2); if (c) for (let q = 0; q < c.length; q++) test(c[q]); }
      on.push([L, b]); on.sort((p, q) => p[0] - q[0]);
      for (let m = 0; m + 1 < on.length; m++) { const p0 = on[m][1], p1 = on[m + 1][1], key = p0 < p1 ? p0 + '|' + p1 : p1 + '|' + p0;
        (pieces.get(key) || pieces.set(key, { a: p0, b: p1, f: [] }).get(key)).f.push({ n: nr, o }); }
    }
    const out = [];
    for (const { a, b, f } of pieces.values()) {
      if (f.length >= 2) {
        if (f[0].n.dot(f[1].n) > cos) continue;                                   // flat
        if (w.subVectors(f[1].o, pts[a]).dot(f[0].n) > 1e-6) continue;            // a fold inward: connected
      }
      out.push(pts[a], pts[b]);
    }
    return new THREE.BufferGeometry().setFromPoints(out);
  }
  const edgesOf = (geo, thresh = 20) => { let g = edgeCache.get(geo); if (!g) { g = creaseEdges(geo, thresh); edgeCache.set(geo, g); } return g; };
  // The art's bold silhouette stroke (WebGL lines are 1px): an inverted hull —
  // the shape grown by HULL on every side, back faces only, in black. Built in
  // world units from the final scale, so any caller scale keeps the stroke even.
  const HULL = 0.02;
  function inked(geo, material, x, y, z, sx, sy, sz, thresh){
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z); m.scale.set(sx, sy, sz);
    m.add(new THREE.LineSegments(edgesOf(geo, thresh), ink));
    m.userData.hullGeo = geo;
    return m;
  }
  // Add hulls to a finished model. Each vertex moves out along its averaged
  // face normal (measured at the mesh's world scale) far enough that every
  // face ends up exactly HULL out — an even stroke on boxes, slopes, folds and
  // round shapes alike (a centre-scaled copy lies almost on a slope near its
  // eave and flickers). Flat shapes (pennants) get none. Where a part stands on
  // the ground the hull spreads along it but never below: the ground writes no
  // depth, so a sunken rim would show through as a smear at the base.
  // union: one outline round the whole model (blobby animals), not one per
  // part — the hulls draw first without writing depth, then the model's own
  // surfaces paint over every hull that falls inside it (the creases between
  // puffs), leaving only the silhouette. Still depth-tested against the world.
  // Fade a model out (the 2D corpse's last-seconds fade), in two halves: the
  // outlines fade first while the parts stay solid, then the parts fade — a
  // see-through part never shows its dark outline shell through itself. Each
  // part gets its own copy of its material once.
  function fadeTo(g, a){
    g.traverse(o => {
      if (!o.isMesh) return;
      if (!o.userData.fadeOwn) { if (a >= 1) return; // nothing fading yet: keep the shared material
        o.userData.fadeHull = HULL_MATS.has(o.material);
        // Material.clone() drops onBeforeCompile — the world-mapped detail (planks, stone) would vanish
        // (a team-coloured surface stays one: its copy swaps to the wearer's colour as the shared one does — useVilFrame —
        // at its own fade. Without it a sinking boat's sail, an enemy's, kept the default blue)
        const bare = m => { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.onBeforeRender = m.onBeforeRender; return c; };
        const own = m => { const c = bare(m);
          if (tcSwaps.has(m)) { const to = tcSwaps.get(m); tcSwaps.set(c, t => { const b = bare(to(t)); b.transparent = c.transparent; b.opacity = c.opacity; return b; }); }
          return c; };
        o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material); o.userData.fadeOwn = true; }
      const k = o.userData.fadeHull ? Math.max(0, 2 * a - 1) : Math.min(1, 2 * a);
      for (const m of [].concat(o.material)) { m.transparent = k < 1; m.opacity = k; }
      if (o.userData.fadeHull) o.visible = k > 0.01;
    });
    g.visible = a > 0.01;
  }
  const disposeFaded = g => g.traverse(o => { if (o.userData.fadeOwn) [].concat(o.material).forEach(m => m.dispose()); });
  function addHulls(g, union = false){
    if (RIG_NOHULL) return;                                                   // a rig makes its own (rigTemplate)
    g.updateMatrixWorld(true);
    if (union) g.traverse(o => { if (o.isMesh) o.renderOrder = 2; });
    const meshes = [];
    g.traverse(o => { if (o.isMesh && o.userData.hullGeo) meshes.push(o); });
    const s = new THREE.Vector3(), M = new THREE.Matrix3(), Mi = new THREE.Matrix3(), wp = new THREE.Vector3(), off = new THREE.Vector3();
    for (const m of meshes) {
      const src = m.userData.hullGeo;
      M.setFromMatrix4(m.matrixWorld); Mi.copy(M).invert();
      m.getWorldScale(s).set(Math.abs(s.x), Math.abs(s.y), Math.abs(s.z));
      const ht = m.userData.hullTube, scr = union || !(m.userData.hullW < HULL), hm = union ? hullUnionMat : scr ? hullMat : hullWorldMat; // a deliberately fine outline keeps its world width
      if (ht) { const th = new THREE.Mesh(own(new THREE.TubeGeometry(ht.path, segs(12), ht.r + (scr ? 0 : m.userData.hullW / s.x), segs(8), false)), hm); if (union) th.renderOrder = 1; m.add(th); continue; }
      const hg = hullGeometry(src, s, m.userData.hullW || HULL, union || m.userData.hullRound ? null : (i, o) => { // characters keep their outline under the feet (the ground draws first and blocks nothing)
        if (wp.fromBufferAttribute(src.attributes.position, i).applyMatrix4(m.matrixWorld).y >= 0.004) return;
        off.copy(o).applyMatrix3(M); // on the ground: no downward growth
        if (off.y < 0) { off.y = 0; o.copy(off.applyMatrix3(Mi)); }
      }, scr);
      if (!hg) continue;
      if (!union && !m.userData.hullRound && groundSpan(src, m.matrixWorld) > HULL_FLOOR_MAX) dropGroundFaces(hg, src, m.matrixWorld);
      const h = new THREE.Mesh(own(hg), hm);
      if (union) h.renderOrder = 1;
      m.add(h);
    }
  }
  // A building's shell has no underside: through an open (damaged) roof it showed as a black floor. Triangles with all
  // three corners on the ground leave the index. Only past HULL_FLOOR_MAX across (a wall, a hall): a small solid part —
  // a post, a leg, a prop — keeps its underside, whose rim is its outline where it stands (without, it thinned away).
  const HULL_FLOOR_MAX = 0.4; let _gb = null;
  const groundSpan = (src, M) => { _gb = _gb || new THREE.Box3(); if (!src.boundingBox) src.computeBoundingBox(); _gb.copy(src.boundingBox).applyMatrix4(M); return Math.max(_gb.max.x - _gb.min.x, _gb.max.z - _gb.min.z); };
  function dropGroundFaces(hg, src, M){
    const P = src.attributes.position, idx = hg.index ? hg.index.array : null, n = idx ? idx.length : P.count, keep = [], v = new THREE.Vector3();
    const low = i => v.fromBufferAttribute(P, i).applyMatrix4(M).y < 0.004;
    for (let t = 0; t < n; t += 3) { const a = idx ? idx[t] : t, b = idx ? idx[t + 1] : t + 1, c = idx ? idx[t + 2] : t + 2;
      if (!(low(a) && low(b) && low(c))) keep.push(a, b, c); }
    if (keep.length < n) hg.setIndex(keep);
  }
  // The hull of src seen at scale s (its own units; null if too thin to show):
  // every vertex out along its averaged face normal so each face moves HW.
  // ground(i, offset) may trim a vertex's offset in place.
  // screen: the shell stays on the part, its push direction in the normals (screenHull); 'skinned' (a rig): that
  // normal goes through the bone matrix — the part's scale itself, not its inverse-transpose
  function hullGeometry(src, s, HW, ground, screen = false){
    const pos = src.attributes.position, idx = src.index;
    if (!src.boundingBox) src.computeBoundingBox();
    const d = new THREE.Vector3(); src.boundingBox.getSize(d);
    if (Math.min(d.x * s.x, d.y * s.y, d.z * s.z) < 0.004) return null;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), o = new THREE.Vector3();
    const vi = k => idx ? idx.getX(k) : k, triCount = (idx ? idx.count : pos.count) / 3;
    const key = i => Math.round(pos.getX(i) * 1e4) + ',' + Math.round(pos.getY(i) * 1e4) + ',' + Math.round(pos.getZ(i) * 1e4);
    const acc = new Map(); // position key → { sum, normals[] } in world-sized space
    for (let t = 0; t < triCount; t++) {
      const i0 = vi(3 * t), i1 = vi(3 * t + 1), i2 = vi(3 * t + 2);
      a.fromBufferAttribute(pos, i0).multiply(s); b.fromBufferAttribute(pos, i1).multiply(s); c.fromBufferAttribute(pos, i2).multiply(s);
      n.subVectors(b, a).cross(c.sub(a));
      if (n.lengthSq() < 1e-12) continue;
      n.normalize();
      for (const i of [i0, i1, i2]) {
        const k = key(i); let e = acc.get(k);
        if (!e) acc.set(k, e = { sum: new THREE.Vector3(), ns: [] });
        if (!e.ns.some(q => q.dot(n) > 0.999)) { e.sum.add(n); e.ns.push(n.clone()); }
      }
    }
    // Two limits keep hard-edged parts from outlining heavier than round ones:
    // no mitre on a cylinder (its rim would push out ~1.4× as far), and never
    // further out than 40% of the part's own size along each axis (a thin blade,
    // disc or plank gets a thin edge, not a black slab when seen edge-on).
    const mitre = src.type !== 'CylinderGeometry', cap = [0.4 * d.x * s.x, 0.4 * d.y * s.y, 0.4 * d.z * s.z];
    const out = new Float32Array(pos.count * 3), nOut = screen ? new Float32Array(pos.count * 3) : null;
    for (let i = 0; i < pos.count; i++) {
      const e = acc.get(key(i));
      o.set(0, 0, 0);
      if (e && e.sum.lengthSq() > 1e-9 && screen) { const dir = e.sum.clone().normalize(); // the push direction as a normal (scale's inverse-transpose), after any ground trim
        o.set(dir.x * HW / s.x, dir.y * HW / s.y, dir.z * HW / s.z); if (ground) ground(i, o);
        const k = 1 / HW, q = screen === 'skinned' ? [1, 1, 1] : [s.x * s.x, s.y * s.y, s.z * s.z]; // (a stretched pole: else its push turns down its length)
        nOut[3 * i] = o.x * q[0] * k; nOut[3 * i + 1] = o.y * q[1] * k; nOut[3 * i + 2] = o.z * q[2] * k; o.set(0, 0, 0); } // (per unit width: the shader normalizes)
      else if (e && e.sum.lengthSq() > 1e-9) {
        const dir = e.sum.clone().normalize();
        const L = mitre ? HW / Math.max(0.33, Math.min(...e.ns.map(q => q.dot(dir)))) : HW;
        const w = [dir.x * L, dir.y * L, dir.z * L].map((v, k) => Math.max(-cap[k], Math.min(cap[k], v)));
        o.set(w[0] / s.x, w[1] / s.y, w[2] / s.z);
        if (ground) ground(i, o);
      }
      out[3 * i] = pos.getX(i) + o.x; out[3 * i + 1] = pos.getY(i) + o.y; out[3 * i + 2] = pos.getZ(i) + o.z;
    }
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.BufferAttribute(out, 3));
    if (nOut) hg.setAttribute('normal', new THREE.BufferAttribute(nOut, 3));
    if (idx) hg.setIndex(idx);
    return hg;
  }

  // Axis-aligned box from footprint corners (world x/z) and heights.
  // col: one color, or six per face in BoxGeometry order [+x, -x, +y, -y, +z, -z]
  // — team trim is a face's color, never an extra plate.
  const faceMats = col => Array.isArray(col) ? col.map(c => mat(c)) : mat(col);
  const topped = (body, top) => [body, body, top, body, body, body];
  // inkIt: true = edge lines + outline hull; false = neither; 'hull' = the outline hull only (parts that
  // butt against each other — their edge lines would show through the face they meet)
  function boxAt(g, col, x0, z0, x1, z1, y0, y1, inkIt = true){
    const m = inkIt === true ? inked(unitBox, faceMats(col), 0, 0, 0, 1, 1, 1) : new THREE.Mesh(unitBox, faceMats(col));
    if (inkIt === 'hull') m.userData.hullGeo = unitBox;
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); m.scale.set(x1 - x0, y1 - y0, z1 - z0);
    g.add(m); return m;
  }
  // A thin plate on one face of the box [x0,x1]×[z0,z1]: face 'x0'|'x1'|'z0'|'z1',
  // u0..u1 along that face (0 = its low-coordinate end), y0..y1 absolute,
  // standing out by d. Windows, doors, beams.
  // Dark Age thatch (every first-age roof), as a real thatched roof: a deep, soft mass of straw — the eaves rounded into
  // a fat nose drooping below the wall tops, a rounded crown, the gable ends softened — under the owner's ridge roll
  const THATCH = '#d2ac58|thatch';
  // flush: sides where the roof stops at its wall, no overhang — [low across, high across, low end, high end] (along x:
  // the z0 eave, the z1 eave, the x0 gable, the x1 gable): a house hard against another, their roofs meet, not cross.
  // A geometry without its end at coordinate ≤ lo / ≥ hi along `ax` (null: kept) — the source of an outline shell that
  // has no end there: where a roof runs on into the next house's, no black line crosses the join.
  let rodOpen = null;
  function openEnded(geo, ax, lo, hi){
    const g = geo.index ? geo.toNonIndexed() : geo.clone(), P = g.attributes.position, keep = [];
    const at = i => ax === 'x' ? P.getX(i) : ax === 'y' ? P.getY(i) : P.getZ(i);
    for (let t = 0; t < P.count; t += 3) { const a = at(t), b = at(t + 1), c = at(t + 2);
      if ((lo !== null && a <= lo && b <= lo && c <= lo) || (hi !== null && a >= hi && b >= hi && c >= hi)) continue; keep.push(t, t + 1, t + 2); }
    g.setIndex(keep); const out = own(g.toNonIndexed()); g.dispose(); return out;
  }
  // …and an edge-line set without the lines lying in those end planes.
  function openEdges(lines, ax, lo, hi){
    const P = lines.attributes.position, k = ax === 'x' ? 0 : ax === 'y' ? 1 : 2, out = [], e = 1e-3;
    for (let i = 0; i < P.count; i += 2) { const a = P.array[i * 3 + k], b = P.array[i * 3 + 3 + k];
      if ((lo !== null && Math.abs(a - lo) < e && Math.abs(b - lo) < e) || (hi !== null && Math.abs(a - hi) < e && Math.abs(b - hi) < e)) continue;
      for (let j = 0; j < 6; j++) out.push(P.array[i * 3 + j]); }
    const g = own(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); return g;
  }
  const STRAW3 = ['#e0be6c|straw', '#d2ac58|straw', '#c79e4a|straw', '#94702c', '#a5803a', '#7c5d22'], hash3 = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
  // Skin a run of cross-sections (rows of [x, y, z], each a closed loop of the same length) — seg[k]: the material from
  // point k to k + 1 (−1 none); round: the run closes on itself; cap: the material of its two ends; smooth: round sides
  function loft3(rows, seg, { round = false, cap = -1, smooth = 0, mats }){
    const by = mats.map(() => []), K = rows[0].length, V = p => new THREE.Vector3(...p), tri = (m, a, b, c) => { if (new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).lengthSq() > 1e-14) by[m].push(a, b, c); };
    for (let j = 0; j < rows.length - (round ? 0 : 1); j++) { const A = rows[j], B = rows[(j + 1) % rows.length];
      for (let k = 0; k < K; k++) { if (seg[k] < 0) continue; const k1 = (k + 1) % K, a = V(A[k]), b = V(A[k1]), c = V(B[k1]), d = V(B[k]); tri(seg[k], a, b, c); tri(seg[k], a, c, d); } }
    if (cap >= 0) for (const [row, flip] of [[rows[0], 1], [rows[rows.length - 1], 0]]) { const o = V(row[0]), ux = Math.abs(rows[1][0][0] - rows[0][0][0]) > 1e-6 ? 2 : 0, pts = row.map(p => new THREE.Vector2(p[ux], p[1]));
      const s = (rows[1][0][ux ? 0 : 2] > rows[0][0][ux ? 0 : 2]) ? 1 : -1;
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(pts, [])) { const P = [V(row[a]), V(row[b]), V(row[c])], n = new THREE.Vector3().subVectors(P[1], P[0]).cross(new THREE.Vector3().subVectors(P[2], P[0])), want = (flip ? -1 : 1) * s; P.keep = true;
        if ((ux ? n.x : n.z) * want < 0) P.reverse(); by[cap].push(...P); by[cap].capFrom = by[cap].capFrom ?? 0; } }
    // the sides turned outward together (their volume's sign)
    let vol = 0; const side = by.map((b, m) => m === cap ? [] : b); const o = side.flat()[0]; for (const b of side) for (let i = 0; i < b.length; i += 3) vol += b[i].clone().sub(o).dot(b[i + 1].clone().sub(o).cross(b[i + 2].clone().sub(o)));
    if (vol < 0) for (const b of side) for (let i = 0; i < b.length; i += 3) { const q = b[i + 1]; b[i + 1] = b[i + 2]; b[i + 2] = q; }
    const geo = own(new THREE.BufferGeometry()), P = [], N = []; let s0 = 0;
    by.forEach((b, m) => { const ns = [], acc = new Map(), key = p => Math.round(p.x * 2e3) + ',' + Math.round(p.y * 2e3) + ',' + Math.round(p.z * 2e3);
      for (let i = 0; i < b.length; i += 3) { const n = new THREE.Vector3().subVectors(b[i + 1], b[i]).cross(new THREE.Vector3().subVectors(b[i + 2], b[i])).normalize(); ns.push(n); if (smooth) for (let k = 0; k < 3; k++) { const q = key(b[i + k]); (acc.get(q) || acc.set(q, []).get(q)).push(n); } }
      b.forEach((p, i) => { P.push(p.x, p.y, p.z); let n = ns[i / 3 | 0]; if (smooth && m !== cap) { const f = n; n = acc.get(key(p)).filter(q => q.dot(f) > smooth).reduce((a, q) => a.add(q), new THREE.Vector3()).normalize(); } N.push(n.x, n.y, n.z); });
      geo.addGroup(s0, b.length, m); s0 += b.length; });
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); return geo; }
  function thatchRoof3(g, tc, box, wallH, rise, alongX, F){
    const [x0, z0, x1, z1] = box, T = 0.085, L = 0.026, half = (alongX ? z1 - z0 : x1 - x0) / 2, over = 0.13, rY = wallH + rise + 0.05, slope = (rY - wallH + 0.03) / (half + over), nl = Math.hypot(slope, 1), n = half > 0.6 ? 4 : 3;
    const e0 = F[2] ? 0.03 : 0.13, e1 = F[3] ? 0.03 : 0.13, a0 = (alongX ? x0 : z0) - e0, a1 = (alongX ? x1 : z1) + e1, mid = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2, cols = Math.max(6, Math.round((a1 - a0) / 0.055));
    const at = (s, o, a) => { const q = Math.sign(s), y = rY - slope * Math.abs(s) + o / nl, c = mid + s + q * o * slope / nl; return alongX ? [a, y, c] : [c, y, a]; };
    // (lift: its courses, each lying up on the next; its outline goes round the whole, not each of them)
    const build = lift => { const rows = []; let seg = null;
      for (let j = 0; j <= cols; j++) { const a = a0 + (a1 - a0) * j / cols, S = [], flat = !j && !F[2] || j === cols && !F[3], up = i => flat ? 0.006 + (L - 0.006) * (i + 1) / n : L;   // (trimmed level at its ends, close under its outline)
        for (const q of [1, -1]) { const w = half + (F[q > 0 ? 1 : 0] ? 0.012 : over), P = [];
          for (let i = 0; i < n; i++) { const hem = w * (i + 1) / n + (hash3(j, i * 7 + q) - 0.4) * 0.03 * (j % cols ? 1 : 0.2);
            if (lift) { if (i) P.push([at(q * P.hem, flat ? up(i - 1) - 0.0008 : 0, a), Math.min(2, i === n - 1 ? 2 : 1)]); P.push([at(q * hem, up(i), a), 3]); } else if (i === n - 1) P.push([at(q * hem, L, a), 3]); P.hem = hem; }
          P.push([at(q * (P.hem - 0.004), -T * 0.45, a), 5]); P.push([at(q * (P.hem - T * 0.7), -T, a), 5]); S.push(P); }
        // the loop: ridge, down the + side, under, back up the − side (a segment's stuff is its lower end's going back)
        const ridge = at(1e-9, 0.006, a), under = alongX ? [a, rY - T * nl, mid] : [mid, rY - T * nl, a], A = S[0], B = S[1].slice().reverse(), row = [ridge, ...A.map(p => p[0]), under, ...B.map(p => p[0])]; rows.push(row);
        if (!seg) { const sg = [0]; for (const p of A) sg.push(p[1]); sg.push(5); for (let k = 0; k < B.length; k++) sg.push(k + 1 < B.length ? B[k + 1][1] : 0); seg = sg; } }
      return loft3(rows, seg, { cap: 4, mats: STRAW3 }); };
    const m = new THREE.Mesh(build(true), STRAW3.map(c => mat(!alongX && 1 / nl > 0.85 ? c.replace('straw', 'strawR') : c))); const hull = build(false), ax_ = alongX ? 'x' : 'z';
    m.userData.hullGeo = F[2] || F[3] ? openEnded(hull, ax_, F[2] ? a0 + 0.001 : null, F[3] ? a1 - 0.001 : null) : hull; g.add(m);
    const top = rY + 0.025, rp = pole(g, tc, alongX ? [a0 - 0.012, top, mid] : [mid, top, a0 - 0.012], alongX ? [a1 + 0.012, top, mid] : [mid, top, a1 + 0.012], 0.042);
    if (F[2] || F[3]) rp.userData.hullGeo = rodOpen || (rodOpen = new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1, true)); }
  // a hipped or round one: its courses run round it from the apex (sides: 4 a camp's, more a cone); tied off in the owner's colour
  function thatchCone3(g, cx, cz, r, y0, rise, sides, tc){
    const sq = sides === 4, h = r * Math.SQRT1_2, M = sq ? 44 : 40, n = 3, L = 0.026, T = 0.075, sl = Math.hypot(rise, r);
    const E = j => { if (!sq) { const a = j / M * 2 * Math.PI; return [Math.cos(a) * r, Math.sin(a) * r]; } const u = j / M * 4, s = Math.floor(u) % 4, f = (u % 1) * 2 - 1, c = 1 - 0.07 * Math.pow(Math.abs(f), 5), p = [[1, f], [-f, 1], [-1, -f], [f, -1]][s]; return [p[0] * h * c, p[1] * h * c]; };
    const build = lift => { const rows = []; let seg; for (let j = 0; j < M; j++) { const [ex, ez] = E(j), at = (v, o) => { const k = v + 0.07 * Math.sin(Math.PI * Math.min(1, v)); return [cx + ex * k * (1 + o * rise / sl / r), y0 + rise * (1 - v) + o * r / sl, cz + ez * k * (1 + o * rise / sl / r)]; };
        const P = [[cx, y0 + rise + 0.01, cz]], sg = [0]; let hem = 0;
        for (let i = 0; i < n; i++) { const steps = 3, from = hem; hem = (i + 1) / n + (hash3(j, i * 7 + 3) - 0.4) * 0.05; if (i && lift) { P.push(at(from, 0)); sg.push(i); } for (let s = 1; s <= steps; s++) { const v = from + (hem - from) * s / steps; P.push(at(v, lift ? L * s / steps : L)); sg.push(s === steps ? (lift || i === n - 1 ? 3 : i + 1) : i); } }
        P.push(at(hem - 0.02, -T * 0.6)); sg.push(5); P.push(at(hem - T * 0.9 / r, -T)); sg.push(5); P.push([cx, y0 + rise * 0.3, cz]); sg.push(-1); rows.push(P); seg = sg; }
      return loft3(rows, seg, { round: true, smooth: 0.86, mats: STRAW3 }); };
    const m = new THREE.Mesh(build(true), STRAW3.map(c => mat(c))); m.userData.hullGeo = m.geometry; g.add(m);
    round(g, tc, cx, cz, 0.052, 0.046, y0 + rise - 0.035, y0 + rise + 0.02, 12, 'hull'); ball(g, '#d2ac58', cx, y0 + rise + 0.045, cz, 0.042, 0.95); return m; }
  // ---- walls: soft inner lines, a post at each corner ----
  const softs = new Map(), soft3 = c => softs.get(c) || softs.set(c, new THREE.LineBasicMaterial({ color: c })).get(c);
  const WPOST = '#7d5a38', soft = wood => soft3(wood ? '#6a4a2c' : '#a4977f');
  // a box's or a gabled block's faces, each wall split into post, wall, post (mat: the posts' index)
  function posted(f, [x0, z0, x1, z1], w, m){ const out = []; for (const k in f) { if (!FACES.includes(k)) { out.push(f[k]); continue; } const [a, b] = k[0] === 'x' ? [z0, z1] : [x0, x1]; out.push(...stripFace(f[k], [a + w, b - w], [m, null, m])); } return out; }
  // …a gable end's wall and its gable apart (mat: the gable's)
  function gabled(f, m){ const out = []; for (const k in f) { const q = f[k], L = q.loop; if (!FACES.includes(k) || L.length !== 5) { out.push(q); continue; } out.push({ ...q, loop: [L[0], L[1], L[2], L[4]] }, { ...q, loop: [L[2], L[3], L[4]], holes: [], mat: m }); } return out; }
  function mill3(g, e){
    const a = ageOf(e), c = centerOf(e), bw = (e.w || 2) * HALF_TW, tc = teamColor(e.team), r0 = (a === 0 ? bw * 0.5 : bw * 0.46) / PX, r1 = (a === 0 ? bw * 0.27 : bw * 0.4) / PX, H = 48 / HPX, seg = a === 0 ? 6 : 20;
    const faces = frustumFaces(c.x, c.y, r0, r1, H, seg, Math.PI / 4, a > 0), mixp = (p, q, k) => p.map((v, i) => v + (q[i] - v) * k), sides = faces.slice(0, seg), ends = faces.slice(seg);
    if (a === 0) { const w = 0.13, out = []; for (const f of sides) { const [p, q, s, u] = f.loop; for (const [k0, k1, m] of [[0, w, 1], [w, 1 - w, 0], [1 - w, 1, 1]]) out.push({ ...f, mat: m, loop: [mixp(p, q, k0), mixp(p, q, k1), mixp(u, s, k1), mixp(u, s, k0)] }); }
      solid(g, [WOOD.plankL + '|planks', WPOST], [...out, ...ends], { T: 0.1, thresh: 70 }); }
    else { const band = (f, t0, t1, u0, u1, m) => { const [p, q, s, u] = f.loop, P = (k, t) => mixp(mixp(p, q, k), mixp(u, s, k), t); return { ...f, mat: m, loop: [P(u0, t0), P(u1, t0), P(u1, t1), P(u0, t1)] }; }, out = [];
      if (a === 1) { sides.forEach((f, i) => { const post = i % 4 === 2; for (const [t0, t1, m] of [[0, 0.42, 0], [0.42, 0.5, 1], [0.5, 1, 0]]) if (post && !m) out.push(band(f, t0, t1, 0, 0.32, 0), band(f, t0, t1, 0.32, 0.68, 1), band(f, t0, t1, 0.68, 1, 0)); else out.push(band(f, t0, t1, 0, 1, m)); });
        solid(g, [AGE_WALLS[1].gl + '|plaster', WOOD.beam], [...out, ...ends], { thresh: 70 }); }
      else { const n = 8, L = []; for (let i = 0; i < n; i++) sides.forEach((f, j) => { const k = hash3(i * 5 + 1, ((j + i % 2 + seg) % seg >> 1) + 9); out.push(band(f, i / n, (i + 1) / n, 0, 1, k < 0.16 ? 1 : k > 0.82 ? 2 : 0)); const [p, q, s, u] = f.loop, P = (k2, t) => mixp(mixp(p, q, k2), mixp(u, s, k2), t); if (i) L.push(P(0, i / n), P(1, i / n)); if ((j + i) % 2 === 0) L.push(P(0, i / n), P(0, (i + 1) / n)); });
        solid(g, ['#d6cdb9', '#c9bfaa', '#e2dac8'], [...out, ...ends], { thresh: 70 });
        g.add(new THREE.LineSegments(own(new THREE.BufferGeometry().setFromPoints(L.map(V3))), soft3('#b3a78f'))); } }
    if (a === 0) thatchCone3(piece(g), c.x, c.y, r1 + 0.12, H - 0.08, 27 / HPX, 12, tc);
    else { const col = a === 1 ? '#96683c' : tc, R = r1 + 0.075, h = 24 / HPX, cap = own(new THREE.ConeGeometry(R, h, 28, 1, true).translate(0, h / 2, 0)), pc = piece(g);
      const m = new THREE.Mesh(cap, mat(col + '|shingles')); m.position.set(c.x, H, c.y); m.userData.hullGeo = own(new THREE.ConeGeometry(R, h, 28).translate(0, h / 2, 0)); pc.add(m);
      round(pc, shadeHex(col, 0.62), c.x, c.y, R - 0.01, R, H - 0.04, H + 0.001, 28, 'hull'); ball(pc, a === 1 ? '#7a5634' : '#d9b23c', c.x, H + h + 0.02, c.y, 0.035); }
    if (!e.complete) return;
    const D = r1 + 0.2, hy = H + 0.02, s45 = Math.SQRT1_2, sh = pole(g, WOOD.beam, [c.x, hy, c.y], [c.x + D * s45, hy, c.y + D * s45], 0.035); sh.name = 'millShaft';
    const hub = new THREE.Group(), spin = new THREE.Group(), LS = 0.98, R0 = LS * 0.27; hub.position.set(c.x + D * s45, hy, c.y + D * s45); hub.rotation.set(0, Math.PI / 4, 0); spin.name = 'sails'; spin.userData.moves = true;
    // a sail: a cloth widening to its tip, its bands one stuff with it, bound to the stock along one edge
    const wAt = q => LS * (0.19 + 0.11 * (q - R0) / (LS - R0)), cloth = (q0, q1) => { const s = new THREE.Shape([[0, q0], [wAt(q0), q0], [wAt(q1), q1], [0, q1]].map(p => new THREE.Vector2(...p))); return own(new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false })); };
    for (let i = 0; i < 4; i++) { const arm = new THREE.Group(); arm.rotation.z = i * Math.PI / 2 + 0.6; const T = [0, 0.27, 0.52, 0.77, 1].map(k => R0 + (LS - R0) * k);
      for (let k = 0; k < 4; k++) { const m = new THREE.Mesh(cloth(T[k], T[k + 1]), mat(k % 2 ? tc : '#f0ead8')); if (!k) m.userData.hullGeo = cloth(R0, LS); arm.add(m); }
      pole(arm, '#8f6239', [0, 0, 0.006], [0, LS + 0.035, 0.006], 0.022).userData.hullW = HULL; spin.add(arm); }
    const disc = (rad, d, col, z) => { const geo = own(new THREE.CylinderGeometry(rad, rad, d, 18).rotateX(Math.PI / 2)), m = new THREE.Mesh(geo, mat(col)); m.position.z = z; m.userData.hullGeo = geo; spin.add(m); };
    disc(0.095, 0.05, '#7d5c40', 0.025); disc(0.03, 0.03, '#b9b2a4', 0.06); hub.add(spin); g.add(hub);
  }
  // ---- the objects round them, one set (the 2D's gear) ----
  const lathe3 = (g, col, pr, x, y, z, n = 16) => { const geo = own(new THREE.LatheGeometry(pr.map(([q, h]) => new THREE.Vector2(Math.max(q, 1e-4), h)), n)), m = new THREE.Mesh(geo, mat(col)); m.userData.hullGeo = geo; m.position.set(x, y, z); g.add(m); return m; };
  const rod3 = (g, col, a, b, r) => { const m = pole(g, col, a, b, r); m.userData.hullW = HULL; return m; };
  function cask3(g, x, y, z, w, h, col = '#a37748'){ lathe3(g, col, [[0, 0], [0.84, 0], [0.97, 0.25], [1, 0.5], [0.97, 0.75], [0.84, 1], [0, 1]].map(([q, v]) => [q * w, v * h]), x, y, z); for (const k of [0.22, 0.7]) round(g, '#4d4238', x, z, w * 1.015, w * 1.015, y + h * k, y + h * k + 0.022, 16, false); round(g, '#c69c68', x, z, w * 0.72, w * 0.72, y + h, y + h + 0.004, 16, false); }
  function sack3(g, x, z, w, h, col){ lathe3(g, col, [[0, 0], [0.85, 0], [1, 0.12], [0.98, 0.3], [0.78, 0.6], [0.42, 0.88], [0.22, 1], [0.42, 1.18], [0, 1.12]].map(([q, v]) => [q * w, v * h]), x, 0, z); round(g, '#6e4c2c', x, z, w * 0.27, w * 0.27, h * 0.96, h * 1.03, 12, false); }
  function crate3(g, x, z, a, h){ const F = [x - a, z - a, x + a, z + a], c = '#a87c48', b = a * 0.28 / 2 / a; boxAt(g, '#c0935a|planks', ...F, 0, h, 'hull'); for (const f of FACES) { for (const [u0, u1, v0, v1] of [[0, 1, 0, 0.16], [0, 1, 0.84, 1], [0, b, 0.16, 0.84], [1 - b, 1, 0.16, 0.84]]) onFace(g, c, f, ...F, u0, u1, v0 * h, v1 * h, 0.01); } }
  function log3(g, x, y, z, len, r, col = TREE_BARK){ rod3(g, col, [x - len / 2, y, z], [x + len / 2, y, z], r); for (const s of [-1, 1]) for (const [q, c, d] of [[0.92, TREE_CUT, 0.002], [0.62, '#c69a68', 0.003], [0.5, TREE_CUT, 0.004], [0.2, '#c69a68', 0.005]]) { const m = new THREE.Mesh(own(new THREE.CircleGeometry(r * q, 18).rotateY(s * Math.PI / 2)), mat(c)); m.position.set(x + s * (len / 2 + d), y, z); g.add(m); } }
  // a window's frame: four strips round its opening (u its middle along the face)
  function frame3(g, col, f, box, u, y0, w, h){ const len = f[0] === 'x' ? box[3] - box[1] : box[2] - box[0], b = 0.034, a = u - w / 2 / len, c = u + w / 2 / len, q = b / len; for (const [u0, u1, v0, v1] of [[a - q, c + q, y0 - b, y0], [a - q, c + q, y0 + h, y0 + h + b], [a - q, a, y0, y0 + h], [c, c + q, y0, y0 + h]]) onFace(g, col, f, ...box, u0, u1, v0, v1, 0.02); }
  // yard gear made facing +x, turned about its spot as the 2D's stands: at the view (VIEW_TURN), or along the yard's front
  const VIEW_TURN = -Math.PI / 4, turned3 = (g, x, z, turn, f) => { const o = new THREE.Group(); o.position.set(x, 0, z); o.rotation.y = turn; g.add(o); f(o, 0, 0); };
  function dummy3(g, x, z){ const Y = 0.41, tuft = (px, py, pz, ax_, s) => { const geo = own(new THREE.ConeGeometry(0.05, 0.1, 7)); if (ax_ === 'z') geo.rotateX(-s * Math.PI / 2); const m = new THREE.Mesh(geo, mat('#e3bd55')); m.userData.hullGeo = geo; m.position.set(px, py, pz); g.add(m); };
    rod3(g, '#8a6440', [x, 0, z], [x, Y, z], 0.032); tuft(x, 0.12, z, 'y'); for (const s of [-1, 1]) tuft(x, Y, z + s * 0.215, 'z', -s);
    lathe3(g, '#cbae7d', [[0, 0.13], [0.105, 0.13], [0.115, 0.22], [0.1, 0.36], [0.085, 0.45], [0.045, 0.49], [0, 0.49]], x, 0, z, 14).scale.x = 0.8; rod3(g, '#cbae7d', [x, Y, z - 0.2], [x, Y, z + 0.2], 0.05);
    const hd = lathe3(g, '#e0c48f', [[0, 0], [0.035, 0], [0.095, 0.07], [0.1, 0.12], [0.07, 0.185], [0, 0.205]], x, 0.485, z, 16); round(g, '#7a4f2a', x, z, 0.045, 0.045, 0.478, 0.502, 12, false); return hd; }
  function target3(g, x, z){ const y = 0.42, disc = (r, d0, d1, c, hull) => { const geo = own(new THREE.CylinderGeometry(r, r, d1 - d0, 24).rotateZ(-Math.PI / 2)), m = new THREE.Mesh(geo, mat(c)); if (hull) m.userData.hullGeo = geo; m.position.set(x + (d0 + d1) / 2, y, z); g.add(m); };
    for (const s of [-1, 1]) rod3(g, '#8a6440', [x + 0.03, 0, z + s * 0.17], [x - 0.02, y + 0.1, z + s * 0.06], 0.026); rod3(g, '#7a5838', [x - 0.2, 0, z], [x - 0.04, y, z], 0.024);
    disc(0.2, 0, 0.07, '#d9b14a', true); for (const [r, d, c] of [[0.15, 0.073, '#f5f0e2'], [0.1, 0.076, '#c8402f'], [0.048, 0.079, '#f5f0e2']]) disc(r, 0.06, d, c); }
  function rack3(g, x, z){ for (const s of [-1, 1]) rod3(g, '#8a6440', [x, 0, z + s * 0.21], [x, 0.27, z + s * 0.21], 0.028); rod3(g, '#8a6440', [x + 0.02, 0.24, z - 0.21], [x + 0.02, 0.24, z + 0.21], 0.022);
    for (const k of [-0.12, 0, 0.12]) { rod3(g, '#b07a42', [x + 0.05, 0, z + k], [x - 0.02, 0.54, z + k], 0.016); const geo = own(new THREE.ConeGeometry(0.036, 0.13, 4)), m = new THREE.Mesh(geo, mat('#c9cfd3')); m.scale.x = 0.5; m.userData.hullGeo = geo; m.position.set(x - 0.026, 0.6, z + k); g.add(m); } }
  // a gold bar or a dressed block, its top drawn in a little
  function block3(g, col, x, z, a, b, y0, h, taper = 0.05){ const k = 1 - taper, q = [[-1, -1], [1, -1], [1, 1], [-1, 1]], lo = q.map(([i, j]) => [x + i * a, y0, z + j * b]), hi = q.map(([i, j]) => [x + i * a * k, y0 + h, z + j * b * k]);
    solid(g, col, [{ loop: hi, out: [0, 1, 0] }, { loop: lo, out: [0, -1, 0] }, ...q.map((_, i) => { const n = (i + 1) % 4; return { loop: [lo[i], lo[n], hi[n], hi[i]], out: [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]][i] }; })], { line: soft3(shadeHex(col, 0.66)) }); }
  function dock3(g, e){
    const F = dockFrame(e), L = DOCK_LAY, Y = L.y, T = 0.075, a = ageOf(e), tc = teamColor(e.team), at = (u, v) => { const [x, z] = F.T(u, v); return [e.x + x, e.y + z]; }, o = q0 => { const q = F.R(q0); return [e.x + q[0], e.y + q[1], e.x + q[2], e.y + q[3]]; };
    const pile = (u, v, y1, w, rope) => { const [x, z] = at(u, v), pg = propPost(g, e, dockPileWhen(u, v)); round(pg, '#7a5838', x, z, w, w, -0.04, y1, 14, 'hull', '#a8845a'); if (rope) round(pg, '#dcc28c', x, z, w + 0.012, w + 0.012, y1 - 0.095, y1 - 0.045, 14, false);
      const ring = new THREE.Mesh(own(new THREE.RingGeometry(w + 0.035, w + 0.055, 24).rotateX(-Math.PI / 2)), new THREE.MeshBasicMaterial({ color: '#a9c9e2' })); ring.position.set(x, 0.004, z); const rg = prop(g, e, dockPileWhen(u, v)); if (rg !== g) rg.userData.flat = true; rg.add(ring); };   // (flat: its ripple is on the water, it doesn't fall)
    const hd = L.decks[2].r; for (const [u, v] of L.piles) if (v < 2.3) pile(u, v, Y - T, 0.05);
    for (const u of [hd[0] - 0.02, hd[2] + 0.02]) for (const v of [hd[1] - 0.02, hd[3] + 0.02]) pile(u, v, Y + 0.17, 0.052, true);
    // the decks one platform: its planks run out to sea, a beam round its edge
    const [A, B, C] = L.decks.map(d => d.r), P = [[A[0], A[1]], [B[2], B[1]], [B[2], C[1]], [C[2], C[1]], [C[2], C[3]], [C[0], C[3]], [C[0], C[1]], [B[0], C[1]], [B[0], A[3]], [A[0], A[3]]].map(p => at(...p)), up = y => P.map(([x, z]) => [x, y, z]);
    const area = P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0), sg = Math.sign(area);
    const edge = P.map((p, i) => { const q = P[(i + 1) % P.length]; return { loop: [[p[0], Y - T, p[1]], [q[0], Y - T, q[1]], [q[0], Y, q[1]], [p[0], Y, p[1]]], out: [(q[1] - p[1]) * sg, 0, -(q[0] - p[0]) * sg], mat: 1 }; });
    const deck = solid(g, ['#b48e5c|' + (F.ridgeX ? 'deckX' : 'deck'), '#8f6a43'], [{ loop: up(Y), out: [0, 1, 0] }, { loop: up(Y - T), out: [0, -1, 0], mat: 1 }, ...edge], { line: soft(true) });
    // (a floor, not walls: going up, laid whole once its posts reach it; damaged, whole under the hut as that breaks)
    deck.userData[e.complete ? 'keepWhole' : 'piece'] = true;
    // the hut
    const hg = new THREE.Group(), hb = o(L.house), H = L.wallH, f = houseFaces(...hb, H, L.rise, F.ridgeX, !e.complete || e.openTop), rp = piece(g); hg.position.y = rp.position.y = Y; g.add(hg);
    if (a >= 2) { solid(hg, AGE_WALLS[2].gl + '|plaster', Object.values(f), { line: soft(false) }); for (const fc of FACES) timberFrame(hg, '#57432e', fc, hb, 0, H); }
    else solid(hg, ['#b89868|planks', WPOST], posted(f, hb, 0.06, 1), { line: soft(true) });
    if (a === 0) thatchRoof3(rp, tc, hb, H, L.rise, F.ridgeX, []); else roofOn(rp, tc + '|shingles', hb, H, L.rise, 0.035, F.ridgeX, 0.07, 0.07, 0.07);
    for (const [u0, v, u1] of L.racks) { const [ax_, az] = at(u0, v), [bx, bz] = at(u1, v), top = Y + L.rackH, rk = prop(g, e, 0.5 + 0.1 * (u0 > 1.5));
      for (const [x, z] of [[ax_, az], [bx, bz]]) pole(rk, '#8a6440', [x, Y, z], [x, top, z], 0.032).userData.hullW = HULL;
      pole(rk, '#a07a4e', [ax_, top - 0.05, az], [bx, top - 0.05, bz], 0.022).userData.hullW = HULL;
      for (const k of [0.23, 0.5, 0.77]) { const fish = fish3(); fish.rotation.y = -Math.atan2(bz - az, bx - ax_); fish.position.set(ax_ + (bx - ax_) * k, top - 0.06, az + (bz - az) * k); rk.add(fish); } }
    for (const [u, v, w] of [[1.12, 2.62, 0.09], [1.34, 2.52, 0.072]]) { const [x, z] = at(u, v); cask3(prop(g, e, 0.7 + (u - 1.12) * 0.3), x, Y, z, w, w * 2.4); }
  }
  // a fish hung by its tail: one flat body, its back in shade
  function fish3(){ const g = new THREE.Group(), body = (x0, x1) => { const s = new THREE.Shape(); s.moveTo(0, -0.03); if (x0 < 0) { s.lineTo(-0.045, 0); s.lineTo(-0.014, -0.06); s.bezierCurveTo(-0.075, -0.12, -0.07, -0.22, 0, -0.29); } if (x1 > 0) { if (x0 === 0) s.lineTo(0, -0.29); s.bezierCurveTo(0.07, -0.22, 0.075, -0.12, 0.014, -0.06); s.lineTo(0.045, 0); } s.closePath(); return own(new THREE.ExtrudeGeometry(s, { depth: 0.034, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -0.017)); };
    const m = new THREE.Mesh(body(-1, 0), mat('#dfe7ea')); m.userData.hullGeo = body(-1, 1); g.add(m, new THREE.Mesh(body(0, 1), mat('#9db3be'))); for (const s of [-1, 1]) ball(g, '#111111', -0.02, -0.235, s * 0.017, 0.009).userData.hullGeo = null; return g; }
  function thatchRoof(g, tc, box, wallH, rise, alongX, flush = null){
    if (g.userData.piece) g.userData.roof = true;
    return thatchRoof3(g, tc, box, wallH, rise, alongX, flush || []);   // (the ridge roll runs on too: no ring round its end)
  }
  // A turned thatch roof (the mill's cone: many sides; a camp's hipped pyramid: 4, turned to the walls): the straw
  // bulging out from the apex and curling under at the eave into a fat lip
  function thatchCone(g, cx, cz, r, y0, rise, sides, turn = 0){
    const T = 0.08, pts = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(new THREE.Vector2(r * t + Math.sin(Math.PI * t) * 0.035, y0 + rise * (1 - Math.pow(t, 0.85)))); }
    pts.push(new THREE.Vector2(r + T * 0.45, y0 - T * 0.15), new THREE.Vector2(r + T * 0.15, y0 - T * 0.5), new THREE.Vector2(r - T * 0.6, y0 - T * 0.35), new THREE.Vector2(0.001, y0 + rise * 0.35));
    const geo = own(new THREE.LatheGeometry(pts.reverse(), sides).rotateY(turn)); geo.translate(cx, 0, cz); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat(THATCH)); m.userData.hullGeo = geo; g.add(m); return m;
  }
  // A timber frame on one wall face, y0 to y1 (the 2D house draws the same): sill, top plate and corner posts
  function timberFrame(g, col, face, box, y0, y1){
    const B = 0.055 / (face[0] === 'x' ? box[3] - box[1] : box[2] - box[0]), d = 0.016, h = 0.09 * (y1 - y0), on = (u0, u1, v0, v1) => onFace(g, col, face, ...box, u0, u1, v0, v1, d);   // (no ink: thin strips' edge lines fought the wall)
    on(0, 1, y0, y0 + h); on(0, 1, y1 - h, y1); on(0, B, y0 + h, y1 - h); on(1 - B, 1, y0 + h, y1 - h);
  }
  function onFace(g, col, face, x0, z0, x1, z1, u0, u1, y0, y1, d = 0.02, inkIt = false){
    const alongZ = face[0] === 'x', at = face === 'x0' ? x0 : face === 'x1' ? x1 : face === 'z0' ? z0 : z1;
    const sgn = face[1] === '1' ? 1 : -1, a0 = alongZ ? z0 : x0, a1 = alongZ ? z1 : x1;
    const p0 = a0 + (a1 - a0) * u0, p1 = a0 + (a1 - a0) * u1, n0 = Math.min(at, at + sgn * d), n1 = Math.max(at, at + sgn * d);
    return alongZ ? boxAt(g, col, n0, p0, n1, p1, y0, y1, inkIt) : boxAt(g, col, p0, n0, p1, n1, y0, y1, inkIt);
  }
  const FACES = ['x0', 'x1', 'z0', 'z1'];
  // One-piece solids with real openings. A solid is planar faces ({loop of
  // [x,y,z], out: rough outward dir, mat, holes}); each hole ({at: bottom-centre
  // [x,y,z], w, h}) is cut through its face and tunnels T deep (reveal in the
  // face's color) to a dark back plate — the unlit interior. One mesh, so no
  // joint lines; hull from the unpierced faces so openings stay unstroked.
  const V3 = (a) => new THREE.Vector3(...a);
  // What an opening looks into: its inside — the reveal's sides, its floor and its back — the wall's own colour darkened
  // (little light gets in), lit so each surface shades apart; not black.
  const WINDOW_ROOM = '#33261d';   // (a window's: nearly dark, as the 2D's)
  const INTERIOR_MATS = new Set(), ROOM_SHADE = 0.5;
  function interiorMat(col, room){   // (room: a colour of its own instead)
    if (room) { const m = mat(room); INTERIOR_MATS.add(m); return m; }
    const [c, detail] = col.split('|'), n = parseInt(c.slice(1), 16), ch = v => Math.round(v * ROOM_SHADE).toString(16).padStart(2, '0');
    const m = mat('#' + ch(n >> 16) + ch((n >> 8) & 255) + ch(n & 255) + (detail ? '|' + detail : ''));
    INTERIOR_MATS.add(m); return m; }
  // A face's outward normal (Newell's, turned to its `out`).
  function faceNormal(f){
    const pts = f.loop, n = new THREE.Vector3();
    for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; n.x += (a[1] - b[1]) * (a[2] + b[2]); n.y += (a[2] - b[2]) * (a[0] + b[0]); n.z += (a[0] - b[0]) * (a[1] + b[1]); }
    n.normalize(); if (n.dot(V3(f.out)) < 0) n.negate(); return n;
  }
  // A solid's deck: an up-facing face below its top (a walk, a recessed roof) — its height, -Infinity if none.
  function deckOf(faces){
    const top = Math.max(...faces.flatMap(f => f.loop.map(p => p[1])));
    return Math.max(-Infinity, ...faces.filter(f => f.out[1] > 0.5 && f.loop.every(p => p[1] < top - 1e-4)).map(f => f.loop[0][1]));
  }
  // The walls' body, D thick behind their faces — one description for the finished model (a parapet's rim and inner
  // faces: solid's top/back) and a site's or a ruin's slabs (thickGeo). inset: a point's place on the back; where two
  // walls meet at a corner the backs meet on the bisector (mitred: straight in, the two bodies overlapped there).
  // shared: an outline edge two wall faces have (a corner, a storey's seam) is inside the body — no band on it.
  // outward: an outline edge's way out of its face, in the face's plane (from the loop's winding, not its centre: a
  // merlon's far side faced in). slide: the way a site presses a point down — a corner's along its corner edge, which
  // both its walls hold (each pressing along its own lean, a round tower's joints opened); else its face's, sd.
  function wallBody(faces, D){
    const key = (x, z) => Math.round(x * 1e4) + ',' + Math.round(z * 1e4), ek = (a, c) => { const p = key(a[0], a[2]) + ',' + Math.round(a[1] * 1e4), q = key(c[0], c[2]) + ',' + Math.round(c[1] * 1e4); return p < q ? p + '|' + q : q + '|' + p; };
    const cols = new Map(), edges = new Map();
    for (const f of faces) { const n = faceNormal(f); if (Math.abs(n.y) >= 0.5) continue; const nh = new THREE.Vector3(n.x, 0, n.z).normalize();
      f.loop.forEach((p, k) => { const kk = key(p[0], p[2]); let l = cols.get(kk); if (!l) cols.set(kk, l = []); if (!l.some(q => q.dot(nh) > 0.999)) l.push(nh);
        const e = ek(p, f.loop[(k + 1) % f.loop.length]); edges.set(e, (edges.get(e) || 0) + 1); }); }
    const other = (p, nh) => { const l = cols.get(key(p.x, p.z)); return l && l.find(q => q.dot(nh) < 0.999 && 1 + q.dot(nh) > 0.1); };
    const pk = p => key(p[0], p[2]) + ',' + Math.round(p[1] * 1e4), lean = new Map();
    for (const f of faces) f.loop.forEach((a, k) => { const c = f.loop[(k + 1) % f.loop.length], dy = c[1] - a[1];
      if (Math.abs(dy) > 1e-6 && edges.get(ek(a, c)) > 1) { const d = new THREE.Vector3(c[0] - a[0], dy, c[2] - a[2]).divideScalar(dy); lean.set(pk(a), d); lean.set(pk(c), d); } });
    // deckY: a solid's deck (a walk, a recessed roof: an up-facing face below its top) — its walls' backs are seen above
    // it only (below, inside the masonry or under the deck)
    return { deckY: deckOf(faces),
      slide: (p, sd) => lean.get(pk([p.x, p.y, p.z])) || sd,
      inset: (p, nh) => { const o = other(p, nh); return o ? p.clone().addScaledVector(nh.clone().add(o), -D / (1 + nh.dot(o))) : p.clone().addScaledVector(nh, -D); },
      shared: (a, c) => edges.get(ek([a.x, a.y, a.z], [c.x, c.y, c.z])) > 1,
      outward: (contour, k, u, v) => { let A = 0; for (let i = 0; i < contour.length; i++) { const p = contour[i], q = contour[(i + 1) % contour.length]; A += p.x * q.y - q.x * p.y; }
        const a = contour[k], c = contour[(k + 1) % contour.length], ex = c.x - a.x, ey = c.y - a.y, s = A > 0 ? 1 : -1;
        return u.clone().multiplyScalar(s * ey).addScaledVector(v, -s * ex).normalize(); } };
  }
  // wallSpec: { D, top } — the walls are D thick, their top (a rim, a merlon's crown and sides) in that material, each
  // one's back in its lining (f.lining, else its own): the body wallBody makes, so a site or a ruin (thickGeo) is the
  // very same walls.
  // an opening's outline, its foot's middle at 0,0: 'p' pointed, 'r' round-headed, 'o' a round window (b: grown by that much)
  function archPts(w, h, kind, b = 0, foot = 0){ const W = w / 2 + b, p = []; if (kind === 'o') return Array.from({ length: 16 }, (_, i) => [W * Math.cos(i * Math.PI / 8), h / 2 + W * Math.sin(i * Math.PI / 8)]);
    const s = kind === 'p' ? h - w * 0.866 : h - w / 2; p.push([-W, foot - (foot ? 0 : b * 0)], [W, foot]); for (let i = 0; i <= 10; i++) { const u = i / 10; if (kind === 'r') { if (i < 10 || 1) p.push([W * Math.cos(u * Math.PI), s + W * Math.sin(u * Math.PI)]); } else { const R = 2 * W, th = u * 2 * Math.PI / 3; p.push(u <= 0.5 ? [-W + R * Math.cos(th), s + R * Math.sin(th)] : [W - R * Math.cos(2 * Math.PI / 3 - th), s + R * Math.sin(2 * Math.PI / 3 - th)]); } } return p; }
  function solidGeo(faces, T, nMats, pierce, rims = [], level = false, wallSpec = null){ // level: openings tunnel straight in (a site's slabs: thickGeo)
    const buckets = Array.from({ length: nMats + 1 }, () => []), body = wallSpec && wallBody(faces, wallSpec.D);
    const tri = (b, p0, p1, p2, want, smooth) => { // flat-shaded unless smooth(p) gives the vertex normal
      const n = new THREE.Vector3().subVectors(p1, p0).cross(new THREE.Vector3().subVectors(p2, p0));
      if (n.lengthSq() < 1e-12) return;                                   // (a sliver from the triangulation: no facing, so no outline to grow)
      if (n.dot(want) < 0) { n.negate(); [p1, p2] = [p2, p1]; }
      n.normalize();
      for (const q of [p0, p1, p2]) b.push(q, smooth ? smooth(q) : n);
    };
    for (const f of faces) {
      const pts = f.loop.map(V3), n = new THREE.Vector3();
      for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y); }
      n.normalize(); if (n.dot(V3(f.out)) < 0) n.negate();
      const up = new THREE.Vector3(0, 1, 0), v = up.clone().addScaledVector(n, -n.y);
      if (v.lengthSq() < 1e-6) v.set(1, 0, 0).addScaledVector(n, -n.x);
      v.normalize(); const u = new THREE.Vector3().crossVectors(v, n), o = pts[0];
      const to2 = p => { const d = p.clone().sub(o); return new THREE.Vector2(d.dot(u), d.dot(v)); };
      const to3 = q => o.clone().addScaledVector(u, q.x).addScaledVector(v, q.y);
      const contour = pts.map(to2), holes = [];
      for (const h of pierce ? f.holes || [] : []) {
        const c = to2(V3(h.at));
        holes.push((h.arch ? archPts(h.w, h.h, h.arch).map(q => [c.x + q[0], c.y + q[1]]) : [[c.x - h.w / 2, c.y], [c.x + h.w / 2, c.y], [c.x + h.w / 2, c.y + h.h], [c.x - h.w / 2, c.y + h.h]]).map(q => new THREE.Vector2(...q)));
      }
      const all = contour.concat(...holes), b = buckets[f.mat || 0];
      for (const [i0, i1, i2] of THREE.ShapeUtils.triangulateShape(contour, holes)) tri(b, to3(all[i0]), to3(all[i1]), to3(all[i2]), n, f.smooth);
      if (body && Math.abs(n.y) < 0.5) { // its body: the back (no openings — they end in their reveals) and a band on each free edge but the foot
        const nh = new THREE.Vector3(n.x, 0, n.z).normalize(), In = p => body.inset(p, nh), bk = n.clone().negate();
        // (from the deck up: below it the back is never seen, and its edges, where walk and deck meet, were traced as ink)
        const dv = v.y > 1e-6 ? (body.deckY - o.y) / v.y : -Infinity, bp = [];
        contour.forEach((a, k) => { const c = contour[(k + 1) % contour.length], ia = a.y >= dv, ic = c.y >= dv;
          if (ia) bp.push(a); if (ia !== ic) bp.push(new THREE.Vector2(a.x + (c.x - a.x) * (dv - a.y) / (c.y - a.y), dv)); });
        if (bp.length >= 3) for (const [i0, i1, i2] of THREE.ShapeUtils.triangulateShape(bp, [])) tri(buckets[f.lining ?? f.mat ?? 0], In(to3(bp[i0])), In(to3(bp[i1])), In(to3(bp[i2])), bk);
        for (let k = 0; k < contour.length; k++) { const a = to3(contour[k]), c = to3(contour[(k + 1) % contour.length]), w = body.outward(contour, k, u, v);
          if (w.y < -0.5 || body.shared(a, c)) continue;
          tri(buckets[wallSpec.top], a, c, In(c), w); tri(buckets[wallSpec.top], a, In(c), In(a), w); } }
      for (const h of holes) {
        const nIn = level ? new THREE.Vector3(n.x, 0, n.z).normalize() : n, out3 = h.map(to3), in3 = out3.map(p => p.clone().addScaledVector(nIn, -T)), mid = out3.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(out3.length);
        for (let k = 0; k < out3.length; k++) for (const r of [out3, in3]) rims.push(r[k], r[(k + 1) % out3.length]); // the opening's front and back edges
        for (let k = 0; k < out3.length; k++) {
          const k1 = (k + 1) % out3.length, want = mid.clone().sub(out3[k].clone().add(out3[k1]).multiplyScalar(0.5));
          tri(buckets[nMats], out3[k], out3[k1], in3[k1], want); tri(buckets[nMats], out3[k], in3[k1], in3[k], want);   // (the reveal: inside, in shade)
        }
        for (let k = 1; k + 1 < in3.length; k++) tri(buckets[nMats], in3[0], in3[k], in3[k + 1], n);
      }
    }
    const geo = own(new THREE.BufferGeometry()), arr = [], nrm = [];
    let start = 0;
    buckets.forEach((b, m) => {
      for (let k = 0; k < b.length; k += 2) { arr.push(b[k].x, b[k].y, b[k].z); nrm.push(b[k + 1].x, b[k + 1].y, b[k + 1].z); }
      geo.addGroup(start, b.length / 2, m); start += b.length / 2;
    });
    geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    return geo;
  }
  // Ink comes from the unpierced solid plus each opening's rims: edges traced
  // on the cut faces would catch the triangulation's slivers between openings.
  // depth: the walls' thickness (a site's cut shows it); top (a material index): the walls are built that thick here too
  // — their top and back drawn from it (wallBody; a wall's back in its f.lining), not as faces of their own; line: the
  // inner edges' ink
  let SEEN_INTO = false;   // (the model being made: a site's or a damaged building's)
  function solid(g, cols, faces, { T = 0.06, thresh, depth = T, top = null, line = ink, room = null, open = false } = {}){
    cols = [].concat(cols);
    // Built near the origin and moved into place: at map coordinates float error left a wall's top unclipped at a corner
    // (a second crown face over the first, flickering, its diagonal inked). A whole-tile shift keeps the values exact.
    const ox = Math.floor(Math.min(...faces.flatMap(f => f.loop.map(p => p[0])))), oz = Math.floor(Math.min(...faces.flatMap(f => f.loop.map(p => p[2]))));
    faces = faces.map(f => ({ ...f, loop: f.loop.map(p => [p[0] - ox, p[1], p[2] - oz]), holes: (f.holes || []).map(h => ({ ...h, at: [h.at[0] - ox, h.at[1], h.at[2] - oz] })) }));
    const ws = top == null ? null : { D: depth, top };
    const rims = [], m = new THREE.Mesh(solidGeo(faces, T, cols.length, true, rims, false, ws), cols.map(c => mat(c)).concat(interiorMat(cols[0], room)));
    const plain = solidGeo(faces, T, cols.length, false, [], false, ws);
    m.add(new THREE.LineSegments(own(creaseEdges(plain, thresh)), line));
    if (rims.length) { const rl = new THREE.LineSegments(own(new THREE.BufferGeometry().setFromPoints(rims)), line); rl.userData.rims = true; m.add(rl); }
    m.position.set(ox, 0, oz);
    // (open: seen into, as a damaged one is: its outline shell has the openings too, or they stand black from inside)
    // (no slivers in it: grown, one can turn over and stand as a black line across the wall)
    const shell = () => { const P = m.geometry.attributes.position, N = m.geometry.attributes.normal, p = [], nr = [], [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
      for (let i = 0; i < m.geometry.groups[cols.length].start; i += 3) { a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1); c.fromBufferAttribute(P, i + 2);
        const L = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)); if (b.sub(a).cross(c.sub(a)).length() < 0.012 * L) continue;
        for (let k = i * 3; k < i * 3 + 9; k++) { p.push(P.array[k]); nr.push(N.array[k]); } }
      const h = own(new THREE.BufferGeometry()); h.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); h.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3)); return h; };
    m.userData.hullGeo = (open || SEEN_INTO) && faces.some(f => (f.holes || []).length) ? shell() : plain; m.userData.T = depth;
    m.userData.slab = jag => thickGeo(faces, depth, cols.length, jag, ws);                    // (a site's walls: real slabs)
    m.userData.slabRims = () => { const r = []; solidGeo(faces, depth, cols.length, true, r, true); return r; }; // (their openings' frames, back edge on the inner face)
    g.add(m); return m;
  }
  // Face sets. boxFaces: named x0/x1/z0/z1/top/bottom (holes go on f.<name>.holes).
  function boxFaces(x0, z0, x1, z1, y0, y1){
    const q = (a, b, c, d, out) => ({ loop: [a, b, c, d], out, holes: [] });
    return {
      x0: q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]),
      x1: q([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0]),
      z0: q([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1]),
      z1: q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]),
      top: q([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0]),
      bottom: q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]),
    };
  }
  // Gable-walled block (ridge along x, or z): the box with its gable ends
  // (faces across the ridge) raised to a pentagon; the top becomes two slopes.
  // open: a construction site's — no sloped top (the roof closes it as it goes on)
  function houseFaces(x0, z0, x1, z1, wallH, rise, alongX = true, open = false){
    const f = boxFaces(x0, z0, x1, z1, 0, wallH), R = wallH + rise, xm = (x0 + x1) / 2, zm = (z0 + z1) / 2;
    delete f.top;
    if (alongX) {
      f.x0.loop.splice(3, 0, [x0, R, zm]); f.x1.loop.splice(3, 0, [x1, R, zm]);
      f.s0 = { loop: [[x0, wallH, z0], [x1, wallH, z0], [x1, R, zm], [x0, R, zm]], out: [0, 1, -1] };
      f.s1 = { loop: [[x0, wallH, z1], [x1, wallH, z1], [x1, R, zm], [x0, R, zm]], out: [0, 1, 1] };
    } else {
      f.z0.loop.splice(3, 0, [xm, R, z0]); f.z1.loop.splice(3, 0, [xm, R, z1]);
      f.s0 = { loop: [[x0, wallH, z0], [x0, wallH, z1], [xm, R, z1], [xm, R, z0]], out: [-1, 1, 0] };
      f.s1 = { loop: [[x1, wallH, z0], [x1, wallH, z1], [xm, R, z1], [xm, R, z0]], out: [1, 1, 0] };
    }
    if (open) { delete f.s0; delete f.s1; }
    return f;
  }
  // Tapered n-sided tower (bottom radius r0, top r1) centred on (cx, cz), facet
  // 0 facing `ang`; sides shade smooth (round) when smooth is set.
  function frustumFaces(cx, cz, r0, r1, H, n, ang, smooth){
    const at = (k, r, y) => { const t = ang + (k - 0.5) * 2 * Math.PI / n; return [cx + Math.cos(t) * r, y, cz + Math.sin(t) * r]; };
    const tilt = (r0 - r1) / H, sm = smooth && (p => new THREE.Vector3(p.x - cx, 0, p.z - cz).normalize().setY(tilt).normalize());
    const faces = [];
    for (let k = 0; k < n; k++) {
      const t = ang + k * 2 * Math.PI / n;
      faces.push({ loop: [at(k, r0, 0), at(k + 1, r0, 0), at(k + 1, r1, H), at(k, r1, H)], out: [Math.cos(t), 0, Math.sin(t)], holes: [], smooth: sm });
    }
    const ring = (r, y) => Array.from({ length: n }, (_, k) => at(k, r, y));
    faces.push({ loop: ring(r1, H), out: [0, 1, 0] }, { loop: ring(r0, 0), out: [0, -1, 0] });
    return faces;
  }
  // A hole on a named box face at fraction u along it (0 = low-coordinate end).
  const hole = (face, [x0, z0, x1, z1], u, y0, w, h) => ({
    at: face[0] === 'x' ? [face === 'x0' ? x0 : x1, y0, z0 + (z1 - z0) * u] : [x0 + (x1 - x0) * u, y0, face === 'z0' ? z0 : z1], w, h,
  });
  // A one-piece gable roof shell of thickness t over [x0,x1]×[z0,z1] (top
  // surface from eaveTop at the edges to ridgeTop mid-span), ridge along x (or z).
  // roofOn: the shell resting on houseFaces walls — its underside IS the gable
  // slope — overhanging `side` past the eaves and [end0, end1] past the gables.
  // (r, eave1: the ridge's place across, and the far eave's height — a roof flush on one side is not symmetric)
  function roofShell(g, col, x0, z0, x1, z1, eaveTop, ridgeTop, t, alongX = true, r = null, eave1 = eaveTop, open = null){
    const d = alongX ? z1 - z0 : x1 - x0; if (r === null) r = d / 2;
    const sh = new THREE.Shape([[0, eaveTop], [r, ridgeTop], [d, eave1], [d, eave1 - t], [r, ridgeTop - t], [0, eaveTop - t]].map(p => new THREE.Vector2(...p)));
    const geo = own(new THREE.ExtrudeGeometry(sh, { depth: alongX ? x1 - x0 : z1 - z0, bevelEnabled: false }));
    // (open: [its low end, its high end] runs on into the next roof — no outline, no edge line there. Extruded along z
    // from the high end when along x.)
    const depth = alongX ? x1 - x0 : z1 - z0, O = open && (open[0] || open[1]) ? (alongX ? [open[1], open[0]] : open) : null;
    const hg = O ? openEnded(geo, 'z', O[0] ? 0.001 : null, O[1] ? depth - 0.001 : null) : null;
    for (const q of hg ? [geo, hg] : [geo]) if (alongX) q.rotateY(-Math.PI / 2);
    const m = inked(geo, mat(col), alongX ? x1 : x0, 0, z0, 1, 1, 1);
    if (O) { m.userData.hullGeo = hg; const ln = m.children.find(c => c.isLineSegments);
      ln.geometry = alongX ? openEdges(ln.geometry, 'x', O[1] ? -depth : null, O[0] ? 0 : null) : openEdges(ln.geometry, 'z', O[0] ? 0 : null, O[1] ? depth : null); }
    g.add(m);
  }
  // (flush: as thatchRoof's)
  function roofOn(g, col, [x0, z0, x1, z1], wallH, rise, t, alongX, side, end0, end1, flush = null){
    if (g.userData.piece) g.userData.roof = true;
    const F = flush || [], half = (alongX ? z1 - z0 : x1 - x0) / 2, slope = rise / half, ridgeTop = wallH + rise + t;
    const s0 = F[0] ? F[0] < 0 ? F[0] : 0.01 : side, s1 = F[1] ? 0.01 : side, e0 = F[2] ? 0.01 : end0, e1 = F[3] ? 0.01 : end1, v0 = wallH + t - slope * s0, v1 = wallH + t - slope * s1;
    if (alongX) roofShell(g, col, x0 - e0, z0 - s0, x1 + e1, z1 + s1, v0, ridgeTop, t, true, s0 + half, v1, [F[2], F[3]]);
    else roofShell(g, col, x0 - s0, z0 - e0, x1 + s1, z1 + e1, v0, ridgeTop, t, false, s0 + half, v1, [F[2], F[3]]);
  }
  // Pyramid (square base side 1 at y=0, apex y=1) scaled over a footprint.
  function roof3(g, tc, x0, z0, x1, z1, y0, rise, lip = 0.046){ const A = [(x0 + x1) / 2, y0 + rise, (z0 + z1) / 2], q = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], up = q.map(([x, z]) => [x, y0, z]), lo = q.map(([x, z]) => [x, y0 - lip, z]), F = [];
    [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]].forEach((n, i) => { const j = (i + 1) % 4; F.push({ loop: [up[i], up[j], A], out: [n[0], 1, n[2]] }); if (lip) F.push({ loop: [lo[i], lo[j], up[j], up[i]], out: n, mat: 1 }); }); F.push({ loop: lip ? lo : up, out: [0, -1, 0], mat: 1 });
    solid(g, [tc + '|shingles', shadeHex(tc, 0.72)], F, { line: soft3(shadeHex(tc, 0.62)) }); }
  function pyramid(g, col, x0, z0, x1, z1, y0, rise){
    // (no base: it lies on what carries it — a damaged one's crumbling sides showed it fighting that top)
    if (!pyramidGeo) pyramidGeo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, true).rotateY(Math.PI / 4).translate(0, 0.5, 0);
    g.add(inked(pyramidGeo, mat(col), (x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, rise, z1 - z0));
  }
  function round(g, col, cx, cz, r0, r1, y0, y1, seg, inkIt = true, topCol = col){
    const geo = own(new THREE.CylinderGeometry(r1, r0, 1, seg)), ms = [mat(col), mat(topCol), mat(col)];
    const m = inkIt === true ? inked(geo, ms, 0, 0, 0, 1, 1, 1, seg > 8 ? 30 : 20) : new THREE.Mesh(geo, ms);
    if (inkIt === 'hull') m.userData.hullGeo = geo;   // (its silhouette alone: no inner lines)
    m.position.set(cx, (y0 + y1) / 2, cz); m.scale.set(1, y1 - y0, 1);
    g.add(m); return m;
  }
  // A log lying along x (len) or z, centred at (cx, r, cz).
  // endCol colors its end faces (pale end grain).
  const log = (g, col, cx, cz, len, r, alongX = true, y = r, endCol = col) => {
    const geo = own(new THREE.CylinderGeometry(r, r, len, 14));
    if (alongX) geo.rotateZ(Math.PI / 2); else geo.rotateX(Math.PI / 2);
    const m = inked(geo, [mat(col), mat(endCol), mat(endCol)], cx, y, cz, 1, 1, 1, 30);
    m.userData.hullW = HULL * 0.45; // light: the flat end's hard rim would balloon a full outline
    g.add(m); return m;
  };
  // A little team pennant (8px pole, 7px triangle flag): it swings on its pole (animateModels, the 'pennant' pivot); damaged, it comes down
  // with the big flags (buildingDamage: 'flagPole').
  function pennant(g, x, z, y0, col){
    pole(g, '#1c1208', [x, y0, z], [x, y0 + 8 / HPX, z], 0.012, 'line').name = 'flagPole';
    // (its ink: a thin frame round the triangle, in its mesh — as the flags')
    const T = [[0, 0], [7 / 32, -2 / HPX], [0, -4 / HPX]], cx = 7 / 96, cy = -2 / HPX, O = T.map(([a, b]) => [cx + (a - cx) * 1.3, cy + (b - cy) * 1.3]), pts = [], idx = [];
    for (let i = 0; i < 3; i++) { const j = (i + 1) % 3, b = pts.length / 3; pts.push(T[i][0], T[i][1], 0, T[j][0], T[j][1], 0, O[j][0], O[j][1], 0, O[i][0], O[i][1], 0); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
    const t0 = new THREE.BufferGeometry(); t0.setAttribute('position', new THREE.Float32BufferAttribute(T.flatMap(([a, b]) => [a, b, 0]), 3));
    const t = framed(t0, pts, idx, col);
    const pv = new THREE.Group(); pv.name = 'pennant'; pv.position.set(x, y0 + 8 / HPX, z); pv.userData.phase = (x * 3.7 + z * 5.3) % 6.28;
    pv.add(new THREE.Mesh(t, rigPlainMat(THREE.DoubleSide))); g.add(pv);
  }
  // A stone boulder as the map's deposits draw them (initFeatures 'stone'): the same squat spun profile, flat-shaded, in
  // their greys; radius r, height h.
  let _oreGeo = null; const _oreMat = new Map();
  const rock = (g, col, x, z, r, h = r * 1.7) => {
    _oreGeo = _oreGeo || (() => { const q = new THREE.LatheGeometry([[0, 0], [0.95, 0], [1.02, 0.35], [0.82, 0.74], [0.4, 0.98], [0, 1]].map(([a, b]) => new THREE.Vector2(a, b)), 7).toNonIndexed(); q.computeVertexNormals(); return q; })();
    let m0 = _oreMat.get(col); if (!m0) _oreMat.set(col, m0 = new THREE.MeshLambertMaterial({ color: col, flatShading: true }));
    const m = new THREE.Mesh(_oreGeo, m0); m.position.set(x, 0, z); m.scale.set(r, h, r); m.rotation.y = x * 7.1 + z * 3.3;
    m.userData.hullGeo = _oreGeo; m.userData.hullRound = true; g.add(m); return m;   // (hullRound: outlined all round, as the deposits — a wall's outline stops at the ground, a boulder's doesn't)                                 // (an outline, no inner edge lines: as the deposits)
  };
  // A cloth's triangles (P: 9 numbers each, grp: each one's material) as one geometry, sorted into one group per material
  // (a group a triangle made every one a separate part to merge: bakePose)
  // W: each vertex's place on the cloth [u across, t down from its tied edge] (clothMat's shader moves it by them)
  function clothGeo(P, grp, W){
    const out = [], wo = [], groups = [];
    for (const m of [0, 1]) { const start = out.length / 3; grp.forEach((g2, i) => { if (g2 === m) { for (let k = 0; k < 9; k++) out.push(P[i * 9 + k]); for (let k = 0; k < 6; k++) wo.push(W[i * 6 + k]); } }); groups.push([start, out.length / 3 - start, m]); }
    const geo = own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); geo.setAttribute('wind', new THREE.Float32BufferAttribute(wo, 2)); geo.computeVertexNormals();
    for (const [a, n, m] of groups) if (n) geo.addGroup(a, n, m);
    return geo;
  }
  // A cloth (canvasAwning, stallTent) made blowable: named 'cloth' (bakeStill leaves it whole), inked, the ink's vertices
  // given their places on the cloth too (the nearest cloth vertex's), with its wind's strength (world units) and phase
  function windCloth(mesh, thresh, amp, ph){
    const geo = mesh.geometry, P = geo.attributes.position, W = geo.attributes.wind, key = (x, y, z) => Math.round(x * 1e4) + ',' + Math.round(y * 1e4) + ',' + Math.round(z * 1e4), at = new Map();
    for (let i = 0; i < P.count; i++) at.set(key(P.getX(i), P.getY(i), P.getZ(i)), i);
    const eg = edgesOf(geo, thresh), EP = eg.attributes.position, ew = new Float32Array(EP.count * 2);
    for (let i = 0; i < EP.count; i++) { const j = at.get(key(EP.getX(i), EP.getY(i), EP.getZ(i))); if (j != null) { ew[2 * i] = W.getX(j); ew[2 * i + 1] = W.getY(j); } }
    eg.setAttribute('wind', new THREE.BufferAttribute(ew, 2));
    for (const g2 of [geo, eg]) { const n = g2.attributes.position.count, k = new Float32Array(n * 2); for (let i = 0; i < n; i++) { k[2 * i] = amp; k[2 * i + 1] = ph; } g2.setAttribute('windK', new THREE.BufferAttribute(k, 2)); }
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(clothMat) : clothMat(mesh.material);
    mesh.add(new THREE.LineSegments(eg, clothMat(ink))); mesh.name = 'cloth'; return mesh;
  }
  // The wind on the cloths (render-buildings' clothWind, the 2D's: the same swell), in the vertex shader: each vertex
  // lowered by its place on the cloth (wind: u across, t down) at its cloth's strength and phase (windK). Moved on the
  // CPU and re-sent, two Town Center awnings were ~7MB a second of uploads. Viewer-only, on the flags' clock (wind).
  const clothMats = new Map();
  function clothMat(m){
    let c = clothMats.get(m); if (c) return c;
    c = m.clone(); const prev = m.onBeforeCompile, key = m.customProgramCacheKey() + '|cloth', C = TC_CANVAS;
    c.onBeforeCompile = function(sh, r){ prev.call(this, sh, r); sh.uniforms.uWind = wind;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 wind; attribute vec2 windK; uniform float uWind;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed.y -= windK.x * ${C.wind.toFixed(4)} * wind.y * wind.y * sin(3.14159265 * wind.x) * sin(uWind * ${C.windRate.toFixed(4)} + windK.y - 1.2 * wind.x);`); };
    c.customProgramCacheKey = () => key;
    clothMats.set(m, c); return c;
  }
  // A Market stall's tent (drawBuilding MARKET's stall, MARKET_TENT): four striped faces from a peak over (cx, cz) down to
  // the eaves of the square ±R at height y0, sagging, folded and draped between the corners, the cloth thick (its
  // underside and an edge band round the eaves). Inked at its hips and edges, not along its folds.
  function stallTent(g, cx, cz, R, y0, tc){
    const T = MARKET_TENT, n = T.n, Hk = 1 / HPX, apex = [cx, y0 + T.rise * Hk, cz], th = T.thick * Hk, M = 4, S = 4, P = [], grp = [];
    const W = [], tri = (a, b, c, m) => { P.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); W.push(a[3], a[4], b[3], b[4], c[3], c[4]); grp.push(m); }, lo = p => [p[0], p[1] - th, p[2], p[3], p[4]];
    const C = [[cx - R, cz - R], [cx + R, cz - R], [cx + R, cz + R], [cx - R, cz + R]];
    for (let f = 0; f < 4; f++) { const A = C[f], B = C[(f + 1) % 4];
      const at = (u, t) => { const e = [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u], c = (u * n) % 1;
        return [apex[0] + (e[0] - apex[0]) * t, apex[1] + (y0 - apex[1]) * t - (T.sag * 4 * t * (1 - t) + T.fold * t * (2 - t) * Math.sin(Math.PI * c) + T.drape * 4 * u * (1 - u) * t * t) * Hk, apex[2] + (e[1] - apex[2]) * t, u, t]; };
      for (let i = 0; i < n; i++) for (let q = 0; q < S; q++) { const u0 = (i + q / S) / n, u1 = (i + (q + 1) / S) / n - (q === S - 1 ? 1e-7 : 0), m = i % 2;
        for (let j = 0; j < M; j++) { const t0 = j / M, t1 = (j + 1) / M, a = at(u0, t0), b = at(u1, t0), c = at(u1, t1), d = at(u0, t1);
          tri(a, b, c, m); tri(a, c, d, m); tri(lo(a), lo(c), lo(b), m); tri(lo(a), lo(d), lo(c), m); }
        const e0 = at(u0, 1), e1 = at(u1, 1); tri(e0, e1, lo(e1), m); tri(e0, lo(e1), lo(e0), m); } }   // (the eave's edge band)
    const mesh = new THREE.Mesh(clothGeo(P, grp, W), [mat(tc, true), mat(TC_CANVAS.tan, true)]);
    windCloth(mesh, 25, 0.6 * TC_CANVAS.wind * Hk, cx * 0.07 + cz * 0.03); g.add(mesh); return mesh;   // (the 2D's: 0.6 the awnings' swell)
  }
  // A striped canvas awning: from its keep edge P0–P1 (height h0) down to its eave Q0–Q1 (h1), TC_CANVAS.n stripes (team and
  // tan by turns) running down it, sagging, folded and draped between its corner posts (drawTCAnnexRoof's), TC_CANVAS.thick thick.
  // Inked round its edges only, not along its folds.
  function canvasAwning(g, P0, P1, Q0, Q1, h0, h1, tc, k){
    const C = TC_CANVAS, soft = 0.45, n = C.n, sag = C.sag * soft * k / HPX, fold = C.fold * k / HPX, drape = C.drape * soft * k / HPX, M = 5, P = [], grp = [];
    const L = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], W = [], tri = (a, b, c, m) => { P.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); W.push(a[3], a[4], b[3], b[4], c[3], c[4]); grp.push(m); };
    const th = C.thick * k / HPX, lo = p => [p[0], p[1] - th, p[2], p[3], p[4]];   // (its underside, TC_CANVAS.thick below)
    const at = (u, t) => { const c = (u * n) % 1, p = L(L(P0, P1, u), L(Q0, Q1, u), t);
      return [p[0], h0 + (h1 - h0) * t - sag * 4 * t * (1 - t) - fold * t * (2 - t) * Math.sin(Math.PI * c) - drape * 4 * u * (1 - u) * t * t, p[1], u, t]; };
    // one sheet: each stripe S columns across, M rows down the slope (shared corners: no seams)
    const S = 5, ts = Array.from({ length: M + 1 }, (_, j) => j / M);
    for (let i = 0; i < n; i++) for (let q = 0; q < S; q++) { const u0 = (i + q / S) / n, u1 = (i + (q + 1) / S) / n - (q === S - 1 ? 1e-7 : 0);
      for (let j = 0; j + 1 < ts.length; j++) { const a = at(u0, ts[j]), b = at(u1, ts[j]), c = at(u1, ts[j + 1]), d = at(u0, ts[j + 1]); tri(a, d, c, i % 2); tri(a, c, b, i % 2);
        tri(lo(a), lo(c), lo(d), i % 2); tri(lo(a), lo(b), lo(c), i % 2); } }
    // its thickness: an edge band round the three open sides (the eave and both ends; the keep side is against the wall)
    const band = (p, q, m) => { tri(p, q, lo(q), m); tri(p, lo(q), lo(p), m); };
    for (let q = 0; q < n * S; q++) band(at(q / (n * S), 1), at((q + 1) / (n * S), 1), Math.floor(q / S) % 2);
    for (let j = 0; j < M; j++) { band(at(0, ts[j]), at(0, ts[j + 1]), 0); band(at(1 - 1e-7, ts[j]), at(1 - 1e-7, ts[j + 1]), (n - 1) % 2); }
    const mesh = new THREE.Mesh(clothGeo(P, grp, W), [mat(tc, true), mat(TC_CANVAS.tan, true)]);
    windCloth(mesh, 89, TC_CANVAS.wind * k / HPX, P0[0] * 0.05 + P0[1] * 0.11 + Q0[0] * 0.3); g.add(mesh); return mesh;   // (each awning its own phase)
  }
  // A slab over [x0,x1]×[z0,z1] falling from h0 to h1 along x or z (lean-to
  // roofs, canopies); `thick` hangs below the surface.
  function leanTo(g, col, x0, z0, x1, z1, h0, h1, alongX, thick = 0.07, inkIt = true){
    const run = alongX ? x1 - x0 : z1 - z0, len = Math.hypot(run, h1 - h0), ang = Math.atan2(h1 - h0, run);
    const m = inkIt ? inked(unitBox, faceMats(col), 0, 0, 0, 1, 1, 1) : new THREE.Mesh(unitBox, faceMats(col));
    m.position.set((x0 + x1) / 2, (h0 + h1) / 2 - thick / 2, (z0 + z1) / 2);
    m.scale.set(alongX ? len : x1 - x0, thick, alongX ? z1 - z0 : len);
    if (alongX) m.rotation.z = ang; else m.rotation.x = -ang;
    g.add(m); return m;
  }
  // A round pole of radius r from point a to b. style 'post': ink + full hull;
  // 'rod' (default): a hull scaled to its thickness, so a thin rail keeps a
  // thin outline instead of drowning in a full one; 'line': none, like the
  // art's single stroke (flagpoles).
  function pole(g, col, a, b, r, style = 'rod'){
    const A = V3(a), d = V3(b).sub(A), L = d.length();
    const m = style === 'post' ? inked(unitRod, mat(col), 0, 0, 0, 2 * r, L, 2 * r, 31) : new THREE.Mesh(unitRod, mat(col));
    if (style === 'rod') { m.userData.hullGeo = unitRod; m.userData.hullW = Math.min(HULL, r * 0.6); }
    m.scale.set(2 * r, L, 2 * r); m.position.copy(A).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    g.add(m); return m;
  }
  // Worked ground (a camp clearing, yard or plaza): paint lying on the ground,
  // no thickness, just under ground level; optional ink edge.
  // A building's footprint as one unseen slab: a click on the ground within it is the building (between a farm's rows, in
  // a yard, under an awning), and its selection outline goes round the whole — not round each post, prop or crop row.
  let plateMat = null;
  function footPlate(g, e){ const w = e.w || BLDGS[e.btype].w, h = e.h || BLDGS[e.btype].h;
    for (const [x0, z0, x1, z1] of footParts(e, w, h)) {
      const p = new THREE.Mesh(own(new THREE.BoxGeometry(x1 - x0, 0.006, z1 - z0).translate(e.x + (x0 + x1) / 2, 0.003, e.y + (z0 + z1) / 2)), plateMat || (plateMat = new THREE.MeshBasicMaterial({ visible: false })));
      p.name = 'plate'; g.add(p); } }
  function patch(g, col, x0, z0, x1, z1, outline = true){
    const m = new THREE.Mesh(own(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2)), mat(col));
    m.position.set((x0 + x1) / 2, -HULL * 1.5, (z0 + z1) / 2); // below the outline hulls' reach, so they draw whole over it (the ground itself writes no depth)
    if (outline) m.add(new THREE.LineSegments(edgesOf(m.geometry), ink));
    g.add(m); return m;
  }
  const post = (g, x, z, h, col = WOOD.post, r = 0.05) => pole(g, col, [x, 0, z], [x, h, z], r, 'post');
  // A sphere (sy squashes it) with a hull outline — sacks, nuggets, straw.
  // dome: only the upper half, sitting on y (a haystack).
  function ball(g, col, x, y, z, r, sy = 1, dome = false){
    const geo = own(dome ? new THREE.SphereGeometry(r, 9, 4, 0, 2 * Math.PI, 0, Math.PI / 2) : new THREE.SphereGeometry(r, 9, 6));
    const m = new THREE.Mesh(geo, mat(col)); m.position.set(x, y, z); m.scale.y = sy; m.userData.hullGeo = geo;
    g.add(m); return m;
  }
  // drawWavingFlag: a 22px pole (h overrides) with a finial ball, carrying a
  // 17×8.5px team flag toward the art's left (world -x,+z) that ripples in
  // loop() as the art's travelling wave (aTick; viewer-only). s: the building's art scale (the TC's k), cloth included.
  function flag(g, x, z, y0, h, col, s = 1){
    const poleH = h != null ? h : 22 / HPX;
    // a wooden staff and a gilt finial, hull-outlined (the cloth below gets a thin black frame of its own)
    pole(g, WOOD.post, [x, y0, z], [x, y0 + poleH, z], 0.014 * s).name = 'flagPole';
    const knob = blob(g, GOLD, x, y0 + poleH + 0.024 * s, z, 0.03 * s); knob.name = 'flagPole';
    const L = 17 * s / PX, Hf = 8.5 * s / HPX, NX = 12, NY = 4, geo = own(new THREE.PlaneGeometry(L, Hf, NX, NY).translate(L / 2, -Hf / 2, 0));
    // Its outline: a thin black frame round the cloth's edge, in its plane (no overlap, so no depth fight from either
    // side), in the cloth's own mesh (the colour per vertex): it waves with it
    const m = HULL * 0.3, pts = [], idx = [], strip = (x0, x1, y0, y1, n) => { const b = pts.length / 3;
      for (let a = 0; a <= n; a++) { const xx = x0 + (x1 - x0) * a / n; pts.push(xx, y0, 0, xx, y1, 0); }
      for (let a = 0; a < n; a++) { const q = b + 2 * a; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } };
    // (as finely cut as the cloth, so it bends with it)
    const side = (x0, x1) => { const b = pts.length / 3; for (let a = 0; a <= NY; a++) { const yy = -Hf * a / NY; pts.push(x0, yy, 0, x1, yy, 0); } for (let a = 0; a < NY; a++) { const q = b + 2 * a; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } };
    strip(-m, L + m, m, 0, NX); strip(-m, L + m, -Hf, -Hf - m, NX); side(-m, 0); side(L, L + m);
    const fg = framed(geo, pts, idx, col), n = fg.attributes.position.count, fk = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { fk[3 * i] = L; fk[3 * i + 1] = Hf; fk[3 * i + 2] = s; }
    fg.setAttribute('flagK', new THREE.BufferAttribute(fk, 3));
    const f = new THREE.Mesh(fg, flagMat());
    f.position.set(x, y0 + poleH - 0.01, z); f.rotation.y = -3 * Math.PI / 4;
    f.name = 'flag'; g.add(f);
  }
  // The flags' wave, in the vertex shader (the art's travelling wave, a ripple down its height too, the free corner
  // hanging a touch lower, shaded as it folds: its normal from the same wave). flagK: the cloth's length, height and
  // scale; its phase from where it stands in the world (each flag its own: not all in step — a shared model's too).
  // Waved on the CPU and re-sent, every flag was its own geometry a building and a normals pass a frame.
  let _flagMat = null;
  function flagMat(){
    if (_flagMat) return _flagMat;
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    m.onBeforeCompile = sh => { sh.uniforms.uWind = wind;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 flagK; uniform float uWind;')
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          vec4 flO = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float flU = max(0.0, position.x / flagK.x), flV = max(0.0, -position.y / flagK.y), flS = flagK.z;
          float flA = uWind * 0.13 + mod(flO.x * 0.37 + flO.z * 0.71, 6.2831853);
          float flP = flA - flU * 4.2, flQ = flA * 0.63 - flU * 7.0, flR = flA * 1.4 - flU * 5.0 + flV * 2.4;
          float flG = sin(flP) * 0.07 + sin(flQ) * 0.02 + sin(flR) * 0.012;
          float flZ = flG * flU * flS;
          float flDu = ((-4.2 * 0.07 * cos(flP) - 7.0 * 0.02 * cos(flQ) - 5.0 * 0.012 * cos(flR)) * flU + flG) * flS;
          float flDv = 2.4 * 0.012 * cos(flR) * flU * flS;
          objectNormal = normalize(vec3(-flDu / flagK.x, flDv / flagK.y, 1.0));`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed.z = flZ; transformed.y -= (0.05 * flU * flU + 0.012 * flU * flV) * flS;`); };
    m.customProgramCacheKey = () => 'flag';
    return (_flagMat = m);
  }
  // A flat cloth (geo, facing +z) and its black frame (pts, idx) as one geometry, the colour per vertex; geo is freed.
  function framed(geo, pts, idx, col){
    const P = geo.attributes.position, n0 = P.count, n = n0 + pts.length / 3, c = new THREE.Color(col);
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), cols = new Float32Array(n * 3);
    pos.set(P.array); pos.set(pts, n0 * 3);
    for (let i = 0; i < n; i++) { nrm[i * 3 + 2] = 1; if (i < n0) cols.set([c.r, c.g, c.b], i * 3); }
    const I = geo.index ? Array.from(geo.index.array) : Array.from({ length: n0 }, (_, i) => i);
    const out = own(new THREE.BufferGeometry()); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    out.setAttribute('color', new THREE.BufferAttribute(cols, 3)); out.setIndex(I.concat(idx.map(i => i + n0))); geo.dispose();
    return out;
  }


  const ageOf = e => (teamAge && isPlayerTeam(e.team)) ? teamAge[e.team] : 0;

  // A part set in place whole on a construction site (a roof, a cap, an awning), not built up course by course.
  const piece = g => { const p = new THREE.Group(); p.userData.piece = true; g.add(p); return p; };
  // A loose object (a barrel, a log pile, a rack): on a construction site it isn't built, it drops in whole at `when` of the
  // build (constructionSite). Standing or damaged it is simply part of g.
  // a post part-grown, k of its height above its foot (stretched, not sunk: a buried end showed past a floor's edge)
  const growPost = (o, k, y0, foot) => { k = Math.max(0.02, 1 - (1 - k) * (1 - k)); o.scale.y = k; o.position.y = y0 + foot * (1 - k); };
  const prop = (g, e, when) => { if (e.complete) return g; const p = piece(g); p.userData.prop = when; return p; };
  // …a post: it grows out of the ground
  const propPost = (g, e, when) => { const p = prop(g, e, when); if (p !== g) p.userData.grow = true; return p; };
  // A farm's crop — the standing sheaves and the stubble of the cut ones — as one mesh of its own: a sheaf cut
  // remakes this alone (refreshModel), not the field under it.
  // A farm's crop by its layout — its size and its seed mod 15 (every sheaf's jitter, lean and height is the seed mod 5
  // or mod 3): one geometry for every farm of that layout, made at the origin. Which sheaves stand is the farm's mask,
  // read by the wheat shader (uCrop: bit n, sheaf n standing; its stubble shows when it isn't) — no crop made a farm,
  // none re-made or edited as it is cut. sheaf: a vertex's sheaf, + 64 on its stubble.
  const cropGeos = new Map();
  function cropGeo(w, h, f15){
    const ck = w + 'x' + h + ':' + f15; let geo = cropGeos.get(ck); if (geo) return geo;
    const px = 1 / PX, stalks = [[], []], ears = [[], []], stubs = [], xz = [];   // (by tone: WHEAT_GOLD's two golds)
    const up = new THREE.Vector3(0, 1, 0), AX = [Math.SQRT1_2, 0, -Math.SQRT1_2], AZ = [Math.SQRT1_2, 0, Math.SQRT1_2];   // (across the screen; into it)
    FARM_CROP_ROWS.forEach((t, ri) => {
      for (let i = 0; i < FARM_CROP_COLS; i++) {
        const n = ri * FARM_CROP_COLS + i;
        const x = w * farmSheafU(ri, i) + (((n * 5 + f15) % 5) - 2) * 0.5 * px, z = h * t + (((n * 11 + f15) % 3) - 1) * px;
        xz[n] = [x, z]; const sb = [x, 0.03, z, 0.018, 0.06, 0.018]; sb.sheaf = n + 64; stubs.push(sb);
        // wheatClump (the 2D's sheaf): each stalk foot → top, its ear along it at the top; kept apart by tone
        for (const c of wheatClump(n, f15)) { const zz = c.z * px;
          const b0 = [x + AX[0] * c.bx * px + AZ[0] * zz, 0, z + AX[2] * c.bx * px + AZ[2] * zz], t0 = [x + AX[0] * c.tx * px + AZ[0] * zz, c.h / HPX, z + AX[2] * c.tx * px + AZ[2] * zz];
          const dir = new THREE.Vector3(t0[0] - b0[0], t0[1], t0[2] - b0[2]), L = dir.length(); dir.normalize();
          const q = new THREE.Quaternion().setFromUnitVectors(up, dir), el = WHEAT_EAR[1] * 2 / HPX;
          const st = [(b0[0] + t0[0]) / 2, t0[1] / 2, (b0[2] + t0[2]) / 2, 0.028, L, 0.028, q]; st.sheaf = n; stalks[c.tone].push(st);   // (0.028: three-sided, a little wider, to read as it did round)
          const ear = [t0[0] + dir.x * el * 0.4, t0[1] + dir.y * el * 0.4, t0[2] + dir.z * el * 0.4, WHEAT_EAR[0] * 2.2 * px, el, WHEAT_EAR[0] * 2.2 * px, q]; ear.sheaf = n; ears[c.tone].push(ear); }
      }
    });
    // (in order: the two golds' stalks, their ears, stubble — each sheaf's run of vertices in each found by its count)
    const sg = stalks.map(l => boxBatch(l, 'stalk')), eg = ears.map(l => boxBatch(l, 'grain')), stg = boxBatch(stubs, 'stalk');
    const Pr = sg[0].attributes.position.count / stalks[0].length, Pe = eg[0].attributes.position.count / ears[0].length;
    geo = tintJoin([[sg[0], WHEAT_GOLD.stalk[0]], [sg[1], WHEAT_GOLD.stalk[1]], [eg[0], WHEAT_GOLD.ear[0]], [eg[1], WHEAT_GOLD.ear[1]], [stg, '#9a7f4a']]);
    const nv = geo.attributes.position.count, sh = new Uint8Array(nv), at = new Float32Array(nv * 3);   // (sh: a sheaf's number, +64 its stubble — under 256: bytes)
    { let o = 0; const run = (list, P) => { for (const q of list) { sh.fill(q.sheaf, o, o + P); o += P; } };
      run(stalks[0], Pr); run(stalks[1], Pr); run(ears[0], Pe); run(ears[1], Pe); run(stubs, Pr); }
    // (levelled by its middle, in its own frame — the same three numbers on every vertex: as bytes when they're whole)
    const atw = Number.isInteger(w / 2) && Number.isInteger(h / 2) ? new Uint8Array(nv * 3) : at;
    for (let i = 0; i < nv; i++) { atw[3 * i] = w / 2; atw[3 * i + 1] = h / 2; atw[3 * i + 2] = 2; }
    geo.setAttribute('sheaf', new THREE.BufferAttribute(sh, 1)); geo.setAttribute('hillAt', new THREE.BufferAttribute(atw, 3));
    shareVerts(geo);   // (its boxes each their own corners: ~3× fewer shared — 2MB a layout)
    geo.userData.own = false; geo.userData.xz = xz; cropGeos.set(ck, geo); return geo;
  }
  // The farm's standing sheaves as a mask (bit n: sheaf n standing)
  function cropMask(e){ const st = farmStandingLive(e); let m = e.complete ? 0 : 1 << 30; for (let n = 0; n < st.length; n++) if (st[n]) m |= 1 << n; return m; }   // (bit 30: being sown)
  // its mask in its own copy of the wheat material (the one program: three sends a material's uniforms as it changes
  // between draws — one shared material's per-crop value went unsent, every farm showing one farm's crop)
  function cropMat(mask){ const w = wheatMat(), m = w.clone(); m.onBeforeCompile = w.onBeforeCompile; m.customProgramCacheKey = w.customProgramCacheKey;
    m.userData.cropU = { value: mask }; m.userData.growU = { value: new THREE.Vector4(-1, 1, 0, 0) }; return m; }   // (growU: the sheaf coming up, how far, its foot)
  // A field being sown: the sheaf coming up (farmSprout) — which, how far, its foot — for the wheat shader
  function cropGrow(e, crop){
    const sp = farmSprout(e), G = crop.material.userData.growU.value, N = FARM_CROP_ROWS.length * FARM_CROP_COLS, fs = e.x * 7 + e.y * 13;
    let n = -1; if (sp) for (let i = 0; i < N; i++) if ((i * 7 + fs) % N === sp.k) { n = i; break; }
    const ft = n >= 0 ? crop.geometry.userData.xz[n] : [0, 0]; G.set(n, sp ? sp.g : 1, ft[0], ft[1]);
  }
  // A farm's crop changed: the sheaves just cut fall away from the blade
  function cropCut(e, crop, mask){
    const U = crop.material.userData.cropU, was = U.value, live = farmLive.get(e.id), xz = crop.geometry.userData.xz;
    for (let n = 0; n < xz.length; n++) if ((was >> n & 1) && !(mask >> n & 1)) cutSheaf(e.x + xz[n][0], e.y + xz[n][1], live && live.away.has(n) ? live.away.get(n) : n * 2.39996);
    U.value = mask;
  }

  // A stand-in drawn off the map (the lab, a gallery — not a warm-up's, which makes the world's own): it brings its own
  // patch of ground, the world's being the ground art's
  const offMap = e => e.id < 0 && !e.warm;
  // Which sides of a house stand hard against another house: [z0, z1, x0, x1] (thatchRoof's flush). Viewer-only.
  const houseFlush = e => e.id < 0 ? null : [houseAt(e.x, e.y - 1), houseAt(e.x, e.y + 1), houseAt(e.x - 1, e.y), houseAt(e.x + 1, e.y)];
  // The parts of a house or a hall (houseForm, barracksForm), walls and roofs; flush: the sides hard against another house
  function houseParts3(g, e, F, flush = []){
    const a = ageOf(e), tc = teamColor(e.team), beam = a >= 2 ? '#57432e' : WOOD.beam, frame = a >= 2 ? '#efe8d8' : WOOD.beam, thick = 0.035;
    const alongX = p => (p.end === 'a') !== F.turn, boxOf = ([a0, b0, a1, b1]) => F.turn ? [e.x + b0, e.y + a0, e.x + b1, e.y + a1] : [e.x + a0, e.y + b0, e.x + a1, e.y + b1];
    const sides = p => alongX(p) ? flush : [flush[2], flush[3], flush[0], flush[1]];   // (across its ridge, then along it)
    const M = F.parts[F.roof], wing = F.parts.find(p => p.back != null), open = !e.complete || e.openTop;
    for (const p of F.parts) { if (p === wing) continue;
      const box = boxOf(p.b), X = alongX(p), y0 = p.y / HPX, y1 = (p.y + p.H) / HPX, f = p.R ? houseFaces(...box, y1, p.R / HPX - thick, X, open) : boxFaces(...box, y0, y1), end = X ? 'x1' : 'z1', long = X ? 'z1' : 'x1';
      const frames = FACES.map(k => [k, box]), studs = [[p, box, X]];
      if (open) { if (!p.R) delete f.top; if (y0) delete f.bottom; }   // (no floor between the storeys: broken open, one looks down through both)
      const at = {}, along = (q, face, u) => (face === 'long') === (q.end === 'a') ? u : 1 - u;   // (at: whose face a window's hole goes in, the long one's may be in two; along: u, from the face's left as seen, on the map)
      if (wing && p === M) {   // (the wing: one room with the main one — its three walls run out of a gap in the long one)
        const wb = boxOf(wing.b), w = houseFaces(...wb, y1, wing.R / HPX - thick, !X, open), wEnd = X ? 'z1' : 'x1', ws = X ? ['x0', 'x1'] : ['z0', 'z1'];
        const segs = [[p.b[0], wing.b[0]], [wing.b[2], p.b[2]]].filter(q => q[0] < q[1]).map(([a0, a1]) => boxOf([a0, p.b[1], a1, p.b[3]]));
        frames.splice(frames.findIndex(q => q[0] === long), 1); delete f[long]; segs.forEach((b, i) => { f['long' + i] = boxFaces(...b, y0, y1)[long]; frames.push([long, b]); });
        for (const k of [...ws, wEnd]) { f['w' + k] = w[k]; frames.push([k, wb]); } for (const k of ['s0', 's1', 'bottom']) if (w[k]) f['w' + k] = w[k]; studs.push([wing, wb, !X]);
        at.long = u => f['long' + (segs.length > 1 && p.b[0] + (p.b[2] - p.b[0]) * u > wing.b[0] ? 1 : 0)];
        for (const [, u, wd, v0, v1] of wing.win) f['w' + wEnd].holes.push(hole(wEnd, wb, along(wing, 'gable', u), y0 + v0 / HPX, wd * (wEnd[0] === 'x' ? wb[3] - wb[1] : wb[2] - wb[0]), (v1 - v0) / HPX)); }
      if (y0) for (const k in f) f[k].loop = f[k].loop.map(q => q[1] === 0 ? [q[0], y0, q[2]] : q);
      if (p.skin === 'wood') solid(g, [WOOD.plankL + '|planks', WPOST], posted(f, box, 0.075, 1), { line: soft(true) });
      else { for (const [face, u, w, v0, v1] of p.win) { const k = face === 'long' ? long : end; (at[face] ? at[face](u) : f[k]).holes.push(hole(k, box, along(p, face, u), y0 + v0 / HPX, w * (k[0] === 'x' ? box[3] - box[1] : box[2] - box[0]), (v1 - v0) / HPX)); }
        solid(g, p.skin === 'stone' ? '#d8d0bd|stone' : AGE_WALLS[1].gl + '|plaster', Object.values(f), { line: soft(false), room: WINDOW_ROOM });
        if (p.skin === 'plaster') { for (const [fc, b] of frames) { timberFrame(g, beam, fc, b, y0, y1); if (p.rail) onFace(g, beam, fc, ...b, 0, 1, y0 + p.rail[0] / HPX, y0 + p.rail[1] / HPX, 0.015); }
          for (const [q, b, X] of studs) { const [gx, gz] = X ? [0.012, 0.025] : [0.025, 0.012], cx = X ? b[2] : (b[0] + b[2]) / 2, cz = X ? (b[1] + b[3]) / 2 : b[3]; boxAt(g, beam, cx - gx, cz - gz, cx + gx, cz + gz, y1, y1 + q.R / HPX - 0.07, false); } }   // (its gables' studs)
        for (const [q, b] of studs) for (const [face, u, w, v0, v1] of q.win) { const k = q === wing ? (X ? 'z1' : 'x1') : face === 'long' ? long : end; frame3(g, frame, k, b, along(q, face, u), y0 + v0 / HPX, w * (k[0] === 'x' ? b[3] - b[1] : b[2] - b[0]), (v1 - v0) / HPX); } }
    }
    g.userData.siteFloor = boxOf(F.parts[0].b);
    if (F.roof) g.userData.siteTuck = [M.y / HPX, F.parts[0].b[0] - M.b[0]];   // (an upper storey's foot, and how far it stands out)
    const rp = piece(g);   // (one roof, set in one go)
    // the roofs: a wing's runs back into the main one's slope; hard against another house, no overhang on that side
    for (const p of F.parts.slice(F.roof)) { const X = alongX(p), y1 = (p.y + p.H) / HPX, rise = p.R / HPX - thick;
      if (!a) thatchRoof(rp, tc, boxOf(p.b), y1, rise, X, sides(p));
      else if (p.back == null) { const Fl = sides(p); roofOn(rp, tc + '|shingles', boxOf([Fl[2] ? 0 : p.b[0], p.b[1], Fl[3] ? 1 : p.b[2], p.b[3]]), y1, rise, thick, X, 0.07, 0.06, 0.06, Fl); }   // (to the next house's)
      else { roofOn(rp, tc + '|shingles', boxOf([p.b[0], p.back, p.b[2], p.b[3]]), y1, rise, thick, X, 0.07, 0, 0.06, p.b[0] > M.b[0] ? null : [-0.004 - HULL]);   // (in a line with the main one's end wall: kept inside its face, ink and all)
        const mb = (M.b[1] + M.b[3]) / 2, k = (M.b[3] - mb) / M.R, mid = (p.b[0] + p.b[2]) / 2, half = p.b[2] - mid, at = (u, y) => { const [x, z] = boxOf([u, mb + (M.H + M.R - y) * k, 0, 0]); return [x, (M.y + y) / HPX + 0.004, z]; }, low = p.H - p.R / half * 0.07;   // (the valleys, inked)
        for (const s of p.b[0] > M.b[0] ? [-1, 1] : [1]) pole(rp, '#1c1208', at(mid + s * half * 0.05, p.H + p.R * 0.95), at(mid + s * (half + 0.07), low), 0.011, 'line'); } }
  }
  let tcShadeMat = null, shieldGeo = null, stakeTip = null;
  const MODELS = {
    // A flat tilled field (walkable: units stand on the ground, so the bed is
    // paint, not a raised block), a low planting ridge under each crop row, and
    // the art's sheaves — three splayed golden stalks with grain heads — cut
    // to stubble as the field is worked (drawBuilding FARM layout: rows,
    // stagger, jitter, lean and height all from the same per-farm seed).
    FARM(g, e){
      const w = e.w || 2, h = e.h || 2, dead = e.exhausted, fseed = e.x * 7 + e.y * 13, px = 1 / PX;
      // (in the world the soil is the ground's own — groundArt, render-terrain; in the lab, a patch of it)
      if (offMap(e) || typeof groundArt !== 'function') patch(g, dead ? '#7d6a52|soil' : '#7a5a38|soil', e.x, e.y, e.x + w, e.y + h);
      else patch(g, '#7a5a38', e.x, e.y, e.x + w, e.y + h, false).name = 'ownEarth';   // (its earth till the ground's picture has it: groundShowsField)
      const ridges = FARM_CROP_ROWS.map(t => [e.x + w / 2, 0.012, e.y + h * t, w - 0.16, 0.024, 0.13]);   // (raised rows, lighter than the furrows between)
      g.add(new THREE.Mesh(boxBatch(ridges), mat(dead ? '#8a7860' : '#8f6a45')));
      if (!e.complete || e.openTop) return;   // (a site: its soil and ridges, the crop sown when it's done; a damaged one's broken in parts: none — the crop's geometry is shared)
      const crop = new THREE.Mesh(cropGeo(w, h, fseed % 15), cropMat(offMap(e) ? -1 : cropMask(e))); crop.position.set(e.x, 0, e.y); crop.name = 'crop';
      crop.userData.siteOwn = true; g.add(crop);   // (its material its own: freed with it)
    },
    // Its parts as houseForm lays them out (the 2D's too): Dark one plank room under a thick thatch and the owner's ridge
    // roll; Feudal plaster framed in timber under the owner's shingles; Castle that on a stone floor. A smoking brick chimney from Feudal on.
    HOUSE(g, e){
      const a = ageOf(e), F = houseForm(e, a);
      houseParts3(g, e, F, houseFlush(e) || []);
      if (a) { // the chimney: along the main ridge, 30% down its near slope, 16px proud; a dark flue, smoke from it
        const p = F.parts[F.roof], u = p.b[0] + (p.b[2] - p.b[0]) * F.chimney, v = (p.b[1] + p.b[3]) / 2 + (p.b[3] - p.b[1]) * 0.165, cx = e.x + (F.turn ? v : u), cz = e.y + (F.turn ? u : v), wallH = (p.y + p.H) / HPX, top = wallH + (0.67 * p.R + 16) / HPX, ch = piece(g), capT = top + 3 / HPX;
        boxAt(ch, '#9a4a34', cx - 0.08, cz - 0.08, cx + 0.08, cz + 0.08, wallH, top);
        for (const k of [0.12, 0.24, 0.36]) boxAt(ch, '#7f3b29', cx - 0.082, cz - 0.082, cx + 0.082, cz + 0.082, top - k, top - k + 0.012, false);
        boxAt(ch, '#8d857a', cx - 0.11, cz - 0.11, cx + 0.11, cz + 0.11, top, capT);
        boxAt(ch, '#1c1208', cx - 0.045, cz - 0.045, cx + 0.045, cz + 0.045, capT - 0.004, capT + 0.002, false);
        (g.userData.smoke = g.userData.smoke || []).push([cx, capT + 0.01, cz]);
      }
    },
    // The keep in the back quadrant (drawTC2D, the 2D's): Dark planks, one window a face; Feudal a stone storey under a
    // plaster one framed by two timber rings (the cloths' beam, a top plate); Castle rough stone with lighter corner
    // stones, a team shield a face and merlons all round. A deck recessed behind its rim; striped cloths over the side
    // quadrants on posts, goods along their eaves (authored 3x3, scaled to 4x4).
    TC(g, e){
      const a = ageOf(e), W = e.w || 4, k = W / 3, x = e.x, z = e.y, mid = W / 2, tc = teamColor(e.team);
      const keepH = 74 * k / HPX, hK = (a === 1 ? 40 : 36) * k / HPX, hO = 30 * k / HPX, fas = 3.5 * k / HPX, rimD = 5 * k / HPX;
      const wood = a === 0, kL = wood ? WOOD.plankL + '|planks' : a === 1 ? AGE_WALLS[1].gl + '|plaster' : '#c7bea9|rough', kT = shadeHex(tc, 0.85) + '|planks';   // (the roof deck: team-coloured planks)
      const box = [x, z, x + mid, z + mid], rimW = mid * (1 - 38 / 48) / 2 * (a === 1 ? 0.6 : 1);
      // The keep, with a real parapet: walls rimW thick round a deck recessed rimD below their top (the art's inset roof).
      // The rim and the parapet's inner faces are those walls' top and back (solid's top/back): one body, a site's too.
      const F = keepH - rimD, [i0, j0, i1, j1] = [x + rimW, z + rimW, x + mid - rimW, z + mid - rimW];
      const outer = boxFaces(...box, 0, keepH), deck = { ...boxFaces(i0, j0, i1, j1, F, keepH).bottom, out: [0, 1, 0], mat: 1 }, wH = (12) * k / HPX, wU = wood0 => wood0 ? [0.5] : a >= 2 ? [0.27, 0.73] : [0.28, 0.72], wY = ([54, 57, 58][Math.min(2, a)] * k / HPX) - wH / 2;
      const cren = a >= 2 ? crenelFaces(...box, 0, keepH, [0, 1, 2, 3].flatMap(m => [0, 3].flatMap(n => [[m, n], [n, m]])).map(([mx, mz]) => [x + rimW / 2 + (mid - rimW) * mx / 3, z + rimW / 2 + (mid - rimW) * mz / 3]).filter((p, i, A) => A.findIndex(q => q[0] === p[0] && q[1] === p[1]) === i), rimW, 7 * k / HPX) : null;   // (Castle: the walls rise into the merlons, corners too: one piece)
      if (cren) for (const f of FACES) { outer[f] = cren[f]; outer[f].lining = 2; }   // (its parapet and merlons dressed inside, as their crowns)
      const corners = cren ? 3 : null;   // (Castle: the corner columns, one merlon wide, in a lighter stone: strips of the walls — see below)
      if (!wood) { for (const f of FACES) for (const u of wU(false)) outer[f].holes.push(hole(f, box, u, wY, 6 * k / 32, wH)); }   // (two windows a face; Dark one)
      else for (const f of FACES) outer[f].holes.push(hole(f, box, 0.5, wY, 8 * k / 32, wH));
      // Under the decks the keep's two front walls are in their shade (as the 2D): a dark sheet a hair off each, from the
      // ground to where the decks meet them. (Whole and standing only: a site or a ruin has no decks to shade it.)
      if (e.complete && !e.openTop) { const dH = hK - fas * 0.5, sm = tcShadeMat || (tcShadeMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: SHADOW, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        const px = new THREE.Mesh(own(new THREE.PlaneGeometry(mid, dH).rotateY(Math.PI / 2)), sm); px.position.set(x + mid + 0.004, dH / 2, z + mid / 2); g.add(px);
        const pz = new THREE.Mesh(own(new THREE.PlaneGeometry(mid, dH)), sm); pz.position.set(x + mid / 2, dH / 2, z + mid + 0.004); g.add(pz); }
      const kR = wood ? kL : a === 1 ? '#7a5a40|planks' : '#cdc4b0';   // (Feudal a plank rim round the deck; Castle the merlons and rim plain stone)
      if (a === 1) {   // Feudal: the walls one piece, stone up to the cloths, plaster above (no box inside)
        const sY = hK - 0.02, lo = boxFaces(...box, 0, sY), up = boxFaces(...box, sY, keepH - 6 * k / HPX);   // (up to the top plate's foot: the plate is the top)
        for (const f of FACES) { up[f].holes = outer[f].holes; up[f].cut = true; up[f].lining = 2; lo[f].mat = 3; }   // (plaster: cut, never pressed onto the stone; lined with the rim's planks)
        solid(g, [kL, kT, kR, '#e6dac4|rough'], [...FACES.map(f => lo[f]), ...FACES.map(f => up[f]), outer.bottom, deck], { T: 0.08, depth: rimW, top: 2, room: WINDOW_ROOM }); }
      else { const walls = FACES.flatMap(f => corners == null ? [outer[f]] : stripFace(outer[f], f[0] === 'z' ? [x + rimW, x + mid - rimW] : [z + rimW, z + mid - rimW], [corners, null, corners]));
        solid(g, [kL, kT, kR, '#e4ddcc'], [...walls, outer.bottom, deck], { T: 0.08, depth: rimW, top: 2, room: WINDOW_ROOM }); }   // (a crenelled one: its merlons' crowns, sides and backs the same top and back)
      if (wood) for (const f of FACES) for (const u of [0, 1 - 0.065]) onFace(g, WPOST, f, ...box, u, u + 0.065, 0, keepH, 0.014);
      for (const f of FACES) for (const u of wU(wood)) frame3(g, a >= 2 ? '#e4ddcc' : WPOST, f, box, u, wY, (wood ? 8 : 6) * k / 32, wH);
      const nAcc = g.children.length;   // (the parts laid over the keep's walls from here: siteCut)
      // a ring beam round the keep (its faces o thick: top and back the ring's; the underside, seen from below, its own) — a
      // piece, as the cloths: a site sets it in place whole once the walls reach it (a ruin's comes down with them)
      // (topCol: its top and inside in another wood; inner: how far in past the keep's face it reaches; still: a site sets it in place, not dropped)
      const ringBeam = (col, y0, y1, o, topCol = null, inner = 0, still = false) => { const pc = piece(g), O = boxFaces(x - o, z - o, x + mid + o, z + mid + o, y0, y1); if (topCol) for (const f of FACES) O[f].lining = 1;
        const under = [[[x - o, y0, z - o], [x + mid + o, y0, z - o], [x + mid, y0, z], [x, y0, z]], [[x + mid + o, y0, z - o], [x + mid + o, y0, z + mid + o], [x + mid, y0, z + mid], [x + mid, y0, z]],
          [[x + mid + o, y0, z + mid + o], [x - o, y0, z + mid + o], [x, y0, z + mid], [x + mid, y0, z + mid]], [[x - o, y0, z + mid + o], [x - o, y0, z - o], [x, y0, z], [x, y0, z + mid]]];
        if (still) pc.userData.flat = true;
        solid(pc, topCol ? [col, topCol] : col, [...FACES.map(f => O[f]), ...under.map(loop => ({ loop, out: [0, -1, 0] }))], { depth: o + inner, top: topCol ? 1 : 0 }); };
      if (a === 1) for (const f of FACES) for (const [u0, u1] of [[0, 0.05], [0.475, 0.525], [0.95, 1]]) onFace(g, WOOD.beam, f, ...box, u0, u1, hK, keepH - 5 * k / HPX, 0.016);   // (the plaster storey's posts: its corners, and one between the windows)
      const beamH = 6 * k / HPX, beamO = 0.1;   // (the ring the cloths hang from: below)
      if (a === 1) ringBeam('#5e4330', keepH - beamH, keepH, beamO, '#7a5a40|planks', rimW, true);   // Feudal: a plate round the plaster storey's top — one wooden ring, the rim and parapet round the deck
      if (a >= 2) {   // Castle: a team shield between the windows
        // a shield: the team's colour, a gold quarter — a piece (hung, not built): a site hangs it whole once the wall is up
        const sh = (cx, cz, alongX, o) => { const w = 8 * k / HPX, h = 10 * k / HPX, y0 = (58 * k / HPX) - h / 2, sp = piece(g);
          const B = (u0, u1, y0b, y1b, col, d0, d1) => alongX ? boxAt(sp, col, cx + u0, Math.min(cz + d0, cz + d1), cx + u1, Math.max(cz + d0, cz + d1), y0b, y1b, false) : boxAt(sp, col, Math.min(cx + d0, cx + d1), cz + u0, Math.max(cx + d0, cx + d1), cz + u1, y0b, y1b, false);
          B(-w / 2, w / 2, y0, y0 + h, tc, 0, o); B(0.001, w / 2 - 0.001, y0 + h / 2, y0 + h - 0.001, '#e6c34a', o, o * 1.8); B(-w / 2 + 0.001, -0.001, y0 + 0.001, y0 + h / 2, '#e6c34a', o, o * 1.8); };   // (the gold quarters: plates on its face, a hair inside its edges)
        // (one shield a face, centred between the two windows)
        sh(x + mid / 2, z + mid, true, 0.03); sh(x + mid / 2, z, true, -0.03); sh(x + mid, z + mid / 2, false, 0.03); sh(x, z + mid / 2, false, -0.03);   // (offsets that hold at any zoom)
      }
      // The awnings: striped canvas from the keep edge (hK) down to the outer eave (hO), a scallop per stripe hanging there
      // (the 2D's drawTCAnnexRoof, TC_CANVAS)
      const cOut = a >= 1 ? 0.1 : 0;   // (the cloths hang from under the beam round the keep: from its outer face)
      canvasAwning(piece(g), [x + mid + cOut, z], [x + mid + cOut, z + mid], [x + W, z], [x + W, z + mid], hK, hO, tc, k);
      canvasAwning(piece(g), [x, z + mid + cOut], [x + mid, z + mid + cOut], [x, z + W], [x + mid, z + W], hK, hO, tc, k);
      if (a >= 1) ringBeam(a === 1 ? '#5e4330' : '#d8d0bd', hK, hK + beamH, beamO);   // the beam each cloth hangs from (Feudal a timber, Castle a stone ledge): one ring
      for (let i = nAcc; i < g.children.length; i++) if (!g.children[i].userData.piece) g.children[i].traverse(o => { if (o.isMesh) o.userData.siteCut = true; });
      // Posts under the outer corners, up to the cloth where it stands: its sag down the slope, its fold across it
      const run = W - mid - cOut, under = (d, a) => { const t = (d - cOut) / run, u = a / mid, c = (u * TC_CANVAS.n) % 1; const soft = 0.45; return hK + (hO - hK) * t - (TC_CANVAS.sag * soft * 4 * t * (1 - t) + TC_CANVAS.fold * t * (2 - t) * Math.sin(Math.PI * c) + TC_CANVAS.drape * soft * 4 * u * (1 - u) * t * t) * k / HPX - TC_CANVAS.thick * 0.6 * k / HPX; };   // (its top up inside the cloth, short of where its outline would show through)
      // (just in from the canvas's eave corners, tucked into the cloth; outlined, no ink ring round their tops — inside the
      // cloth it showed through)
      const pi = 0.09;
      {   // a post under each eave corner (the cloth's frame taken to run just under the cloth)
        const ps = 0.045, stand = new Map(), foot = (px, pz) => { const w = tcPostWhen(px - x, pz - z); if (!stand.has(w)) stand.set(w, propPost(g, e, w)); return stand.get(w); }, P = (px, pz, h) => pole(foot(px, pz), '#5e4632', [px, 0, pz], [px, h, pz], ps, 'rod');
        if (a >= 2) for (const [px, pz] of [[x + W - pi, z + pi], [x + W - pi, z + mid - pi], [x + pi, z + W - pi], [x + mid - pi, z + W - pi]]) boxAt(foot(px, pz), '#d6cdbb|rough', px - 0.08, pz - 0.08, px + 0.08, pz + 0.08, 0, 0.16, 'hull');   // (stone plinths, Castle)
        for (const [px, pz] of [[x + W - pi, z + pi], [x + W - pi, z + mid - pi]]) P(px, pz, under(px - x - mid, pz - z));   // (each up into the cloth where it stands)
        for (const [px, pz] of [[x + pi, z + W - pi], [x + mid - pi, z + W - pi]]) P(px, pz, under(pz - z - mid, px - x));
        // goods under the cloth, a few and plain (no outlines): barrels and a sack; a woodpile (Dark) or crates (later); an anvil (Feudal on)
        const barrel = (cx, cz) => round(g, '#a9804e', cx, cz, 0.13, 0.13, 0, 0.31, 10, 'hull');
        const sack = (cx, cz, col) => round(g, col, cx, cz, 0.14, 0.075, 0, 0.24, 9, 'hull');
        const crate = (cx, cz, h = 0.27) => boxAt(g, '#c9a26e', cx - h / 2, cz - h / 2, cx + h / 2, cz + h / 2, 0, h, 'hull');
        // lined along each awning's outer eave, between its posts (the ground under the cloth stays free to walk)
        const L = mid - 2 * pi - 0.5, A = t => [x + W - 0.32, z + pi + 0.25 + L * t], B = t => [x + pi + 0.25 + L * t, z + W - 0.32];
        { const R = v => [x + W - 0.4, z + v], S = v => [x + v, z + W - 0.4];   // (the 2D's: none behind a post, each clear of the next)
          for (const v of [0.34, 0.76]) { const [cx, cz] = R(v); cask3(prop(g, e, 0.2 + v * 0.2), cx, 0, cz, 0.17, 0.4); } { const [cx, cz] = R(1.18), p = prop(g, e, 0.44); if (a) { round(p, '#8a6440', cx, cz, 0.14, 0.13, 0, 0.17, 14, 'hull'); block3(p, '#50565b', cx, cz, 0.08, 0.06, 0.17, 0.07, 0.1); block3(p, '#5b6268', cx, cz, 0.19, 0.075, 0.24, 0.085, 0); } else sack3(p, cx, cz, 0.17, 0.3, '#e3d3a8'); }
          if (a) { crate3(prop(g, e, 0.24), ...S(0.38), 0.18, 0.31); crate3(prop(g, e, 0.32), ...S(0.82), 0.145, 0.25); } else { const [cx, cz] = S(0.44), r = 0.1; for (const [dz, y] of [[-r, r], [r, r], [0, r * (1 + Math.sqrt(3))]]) log3(prop(g, e, 0.26 + (dz + r) * 0.4 + y * 0.3), cx, y, cz + dz, 0.54, r, '#8a5a3a'); }
          sack3(prop(g, e, 0.4), ...S(1.19), 0.17, 0.3, '#c9a46a'); }
      }
      // the keep floor the garrisoned villagers stand on (roofArchers: where, render-units' roofCrew)
      g.userData.roof = ROOF_REST.map(() => ({ y: F }));
      // The pole stands on the keep floor, its flag 42px up (28px above the rim at Castle) (×k).
      if (e.complete) flag(g, x + mid / 2, z + mid / 2, F, a >= 2 ? keepH + 28 * k / HPX - F : 42 * k / HPX, tc, k);
    },
    // The hall along the back (windows facing the yard) and a drill yard with straw dummies;
    // from Feudal a spear rack, a target, hay and a horse; the hall's shape barracksForm's (Dark: BARRACKS_ART's, in
    // a stake stockade), the yard on drawBuilding BARRACKS' grid. Yard props are thin: hull outline, no ink.
    BARRACKS(g, e){
      const x = e.x, z = e.y, W = e.w || 3, s = W / 2, tc = teamColor(e.team), a = ageOf(e);
      // BP(a, b): the art's compound grid (b across the hall → +x, a along it → -z).
      const BP = (A, B) => ({ x: x + s + (0.406 + B / 32 - 1) * s, z: z + s + (1.031 - A / 32 - 1) * s });
      const h0 = BP(30, -13), h1 = BP(-30, 13), wallH = 24 * s / HPX, roofH = 12 * s / HPX, BA = BARRACKS_ART, k = s / 32;
      // the hall: Dark, planks under thatch; from Feudal a house's parts (barracksForm), shields on its yard wall
      let top = wallH + roofH;
      if (a) { const F = barracksForm(a), M = F.parts[F.roof]; top = (M.y + M.H + M.R) / HPX;
        houseParts3(g, e, F); g.userData.siteBase = [x + M.b[1], z + M.b[0], x + M.b[3], z + M.b[2]];
        if (e.complete) { // (hung, as the yard's gear, once finished)
          if (!shieldGeo) { const sh = new THREE.Shape(BARRACKS_SHIELD.map(([u, w]) => new THREE.Vector2(u, w)));
            shieldGeo = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false }).rotateY(Math.PI / 2); }
          // (outlined with ink on its own edges: a shell round a plate this close to the wall loses to the wall)
          for (const p of F.parts) for (const [u, sy] of p.shields || []) {
            const m = inked(shieldGeo, mat(tc), x + p.b[3] + 0.018, sy / HPX, z + p.b[0] + (p.b[2] - p.b[0]) * u, 0.014, BA.shieldR * s / HPX, BA.shieldR * k, 30);
            m.userData.hullGeo = null; g.add(m); } } }
      else { const hall = [h0.x, h0.z, h1.x, h1.z], f = houseFaces(...hall, wallH, roofH, false, !e.complete || e.openTop), uA = A => (30 - A) / 60;   // (u on the yard wall x1 runs a = 30 → -30)
        for (const A of BA.windows) f.x1.holes.push(hole('x1', hall, uA(A), 0.6 * wallH, BA.winW * k, 0.15 * wallH));
        solid(g, [WOOD.plankL + '|planks', WPOST], posted(f, hall, 0.08, 1), { line: soft(true), room: WINDOW_ROOM });
        for (const A of BA.windows) frame3(g, WPOST, 'x1', hall, uA(A), 0.6 * wallH, BA.winW * k, 0.15 * wallH);
        thatchRoof(piece(g), tc, hall, wallH, roofH, false); }
      const y0 = BP(30, 13), y1 = BP(-30, 51);
      if (offMap(e) && !e.at) patch(g, '#bfa38a|soil', y0.x, y0.z, y1.x, y1.z);                      // the yard (in the world: the ground's own worn earth — groundArt)
      const fh = 9 * s / HPX, posts = [[-30, 13], [-30, 26], [-30, 38.5], [-30, 51], [-15, 51], [0, 51], [15, 51], [30, 51], [30, 13], [30, 26], [30, 38.5]];
      // The fence stops a hand's width short of the hall (or its stone), so both keep their outlines.
      const gap = 0.035 + 0.05, backX = BP(0, 13).x + gap;
      const nearZ = BP(-30, 0).z, farZ = BP(30, 0).z, frontX = BP(0, 51).x;
      // (going up: post by post, then rail by rail — rail i, far: the far end's)
      const rl = (i, far) => prop(g, e, fenceRailWhen(i, far)), fg = (A, B) => propPost(g, e, fenceWhen(A, B));
      if (a === 0) { // the Dark stockade: sharpened stakes, one lashing rail behind them
        const sH = BA.stakeH * s / HPX, tip = 2.2 * s / HPX, r = 0.03, ry = BA.stakeRail * s / HPX;
        if (!stakeTip) stakeTip = new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0);
        for (const [A, B] of BA.stakes) { const p = BP(A, B), px = B === 13 ? backX : p.x, o = fg(A, B);
          rod3(o, '#94693f', [px, 0, p.z], [px, sH - tip, p.z], r);
          const tm = new THREE.Mesh(stakeTip, mat('#cfa873')); tm.position.set(px, sH - tip, p.z); tm.scale.set(r, tip, r); tm.userData.hullGeo = stakeTip; o.add(tm); }   // (a plain point: the outline only, no edge ink)
        const back = r + 0.012;
        const near = rl(0, false);
        pole(near, WOOD.post, [backX, ry, nearZ - back], [frontX, ry, nearZ - back], 0.016);
        pole(near, WOOD.post, [frontX - back, ry, farZ], [frontX - back, ry, nearZ], 0.016);
        pole(rl(0, true), WOOD.post, [backX, ry, farZ - back], [frontX, ry, farZ - back], 0.016);
      } else {
        for (const [A, B] of posts) { const p = BP(A, B); { const px = B === 13 ? backX : p.x, o = fg(A, B); rod3(o, '#8a6440', [px, 0, p.z], [px, fh * 1.05, p.z], 0.035); round(o, '#c9a172', px, p.z, 0.031, 0.031, fh * 1.05, fh * 1.05 + 0.003, 12, false); } }
        // Two rails along the near end (a=-30), the front (b=51) and the far end (a=+30).
        for (const [i, hy] of [3.5 * s / HPX, 7 * s / HPX].entries()) { const near = rl(i, false); // rails at 3.5px and 7px
          pole(near, WOOD.post, [backX, hy, nearZ], [frontX, hy, nearZ], 0.018);
          pole(near, WOOD.post, [frontX, hy, farZ], [frontX, hy, nearZ], 0.018);
          pole(rl(i, true), WOOD.post, [backX, hy, farZ], [frontX, hy, farZ], 0.018);
        }
      }
      // (going up: the yard's gear drops in at the end; the horse and the flags arrive with the finished building)
      for (const [A, B] of barracksDummies(a)) { // straw dummy on a post: oval body, head, arm bar through the shoulders
        { const q = BP(A, B); turned3(prop(g, e, 0.86), q.x, q.z, VIEW_TURN, dummy3); continue; }
        const p = BP(A, B), bodyY = 0.37, bodyH = 0.126, headY = bodyY + bodyH + 0.06;
        pole(g, WOOD.beam, [p.x, 0, p.z], [p.x, headY, p.z], 0.02);
        pole(g, WOOD.beam, [p.x, bodyY + bodyH * 0.6, p.z - 0.17], [p.x, bodyY + bodyH * 0.6, p.z + 0.17], 0.02);
        ball(g, '#c8a878', p.x, bodyY, p.z, 0.09, 1.4);
        ball(g, '#e2c046', p.x, headY, p.z, 0.07);
      }
      if (a >= 1) {
        // Target: a straw butt, its rings painted on the face, leaning on a splayed A-frame.
        const tp = BP(-15, 40), ty = 0.36;
        { turned3(prop(g, e, 0.89), tp.x, tp.z, VIEW_TURN, target3); const q = BP(-15, 26); turned3(prop(g, e, 0.92), q.x, q.z, -Math.PI / 2, rack3); }
        // Haystack and a grazing horse (bay at Feudal, white charger at Castle).
        const hy = BP(18, 42);
        lathe3(prop(g, e, 0.95), '#dfb84e|straw', [[0, 0], [0.19, 0], [0.18, 0.06], [0.13, 0.16], [0.06, 0.225], [0, 0.24]], hy.x, 0, hy.z, 14);
        if (e.complete) horse(g, BP(14, 33), a >= 2 ? '#e9e6de' : '#8b5a2b', a >= 2 ? '#9a948a' : '#3f2810', e.id * 0.37 % 1, tc);
      }
      const fp = BP(30, 0); // on the far gable's ridge end
      if (e.complete) flag(g, fp.x, fp.z + 0.02, top, 22 * s / HPX, tc);
    },
    // render-buildings' DOCK_LAY in its frame (dockFrame: u along the shore, v out to sea): a fishing stage — pilings under
    // the decks' corners, the plank decks (dockPlanks), the hut on its stilts with its door to the
    // sea, the drying racks with their fish, the barrels.
    DOCK(g, e){
      return dock3(g, e);
    },
    // Two leg-frames under a beam, a tool at work on it (campThings)
    LCAMP: camp3, MCAMP: camp3,
    // Tapered tower (8-sided plank in the Dark Age, round masonry after) with
    // a door, a wooden cone cap and turning canvas sails (drawBuilding MILL).
    MILL(g, e){
      return mill3(g, e);
    },
    // Paved plaza; brass scales on the back tile (scales3), on the side ones a stall — a little striped tent on four posts (stallTent) — over its goods (gold,
    // stone); a crate and a log on the front tile (drawBuilding MARKET, drawMarketPlaza).
    MARKET(g, e){
      const x = e.x, z = e.y, W = e.w || 3, tc = teamColor(e.team), H = (24) / HPX;
      patch(g, '#b7b2a6|slabs', x, z, x + W, z + W);
      const r = 21 / 32 / 2, gd = new THREE.Group(); gd.name = 'goods'; g.add(gd); // (the goods: gone with the awnings when it's damaged)
      for (const [tx, tz, good] of [[0, W - 1, 'gold'], [W - 1, 0, 'stone']]) {
        const cx = x + tx + 0.5, cz = z + tz + 0.5;
        // its posts up into the tent's thick cloth (outlined, no ink ring round their tops: the TC's), the tent over them
        for (const [j, [px, pz]] of [[-r, -r], [r, -r], [-r, r], [r, r]].entries()) pole(propPost(g, e, marketPostWhen(good === 'gold' ? 1 : 2, j)), WOOD.post, [cx + px, 0, cz + pz], [cx + px, H - MARKET_TENT.thick * 0.9 / HPX, cz + pz], 0.028, 'rod');
        stallTent(piece(g), cx, cz, r + 0.045, H, tc);   // (its corners clear of the posts: they stand wholly under it)
        const gp = e.complete ? gd : prop(g, e, 0.55 + 0.1 * (tx / 2 + tz));                    // (a site: dropped in before their tents)
        const w = good === 'gold' ? 0.11 : 0.115; for (const [i, [dz, y]] of [[-w, 0], [w, 0], [0, w === 0.11 ? 0.142 : 0.172]].entries()) for (const q of campIngot(good, i, [cx, y, cz + dz], i === 1)) campShape(gp, q);   // (the camps' own)
      }
      scales3(g, e, tc);
      const cr = { x: x + 2.47, z: z + 2.22 }, lg = { x: x + 2.52, z: z + 2.64 }; // on the front tile, clear of each other
      crate3(e.complete ? gd : prop(g, e, 0.8), cr.x, cr.z, 0.2, 0.36); for (const [dz, y] of [[-0.1, 0.1], [0.1, 0.1], [0, 0.273]]) log3(e.complete ? gd : prop(g, e, 0.84 + (dz + 0.1) * 0.15 + (y - 0.1) * 0.3), lg.x, y, lg.z + dz + 0.03, 0.55, 0.1); return;
    },
  };
  // The Market's scales, on SCALES' measures and scalesSway's motion (render-buildings.js, the 2D's too)
  function scales3(g, e, tc){
    const S = SCALES, i = ageOf(e) > 1 ? 1 : 0, H = S.H[i], here = p => { const o = new THREE.Group(); o.position.set(e.x + S.at[0], 0, e.y + S.at[1]); o.rotation.y = Math.PI / 4; o.scale.setScalar(S.k); p.add(o); return o; };
    const tube = (o, col, P, rf, n, m) => { const path = new THREE.CatmullRomCurve3(P.map(q => new THREE.Vector3(q[0], q[1], 0))), geo = own(new THREE.TubeGeometry(path, n, 1, m, false)), A = geo.attributes.position, q = new THREE.Vector3();
      for (let a = 0; a <= n; a++) { path.getPointAt(a / n, q); const k = rf(a / n); for (let b = 0; b <= m; b++) { const v = a * (m + 1) + b; A.setXYZ(v, q.x + (A.getX(v) - q.x) * k, q.y + (A.getY(v) - q.y) * k, A.getZ(v) * k); } }
      const u = new THREE.Mesh(geo, mat(col)); u.userData.hullGeo = geo; o.add(u); };
    const closed = P => [[0, P[0][1]], ...P, [0, P[P.length - 1][1]]], base = here(prop(g, e, S.when.base)), post = here(propPost(g, e, S.when.column));
    for (const [col, P] of S.base[i]) lathe3(base, col === 'team' ? tc : col, closed(P), 0, 0, 0, 24);
    lathe3(post, S.brass, closed(S.column[i]), 0, 0, 0, 16); lathe3(post, S.dark, [[0, H - 0.26], [0.075, H - 0.255], [0.09, H - 0.23], [0.075, H - 0.205], [0, H - 0.2]], 0, 0, 0, 16);
    const beam = new THREE.Group(), pans = [0, 1].map(s => { const u = new THREE.Group(), { R, rim, deep } = S, bowl = []; u.scale.setScalar(S.bowl);
      for (let a = 0; a <= 6; a++) { const q = a / 6 * Math.PI / 2; bowl.push([R * Math.sin(q), rim - deep * Math.cos(q)]); }
      lathe3(u, S.brass, [...bowl, [R * 1.02, rim]], 0, 0, 0, 24); lathe3(u, S.lip, [[R * 0.95, rim - 0.006], [R * 1.05, rim - 0.006], [R * 1.05, rim + 0.022], [R * 0.95, rim + 0.022]], 0, 0, 0, 24); const inner = lathe3(u, S.inside, bowl.slice().reverse().map(([r, h]) => [r * 0.95, h + 0.016]), 0, 0, 0, 24); if (inner) inner.userData.hullGeo = null;
      pole(u, S.dark, [0, S.ropeTop, 0], [0, 0.01, 0], 0.014); const ring = (x, y) => { const geo = own(new THREE.TorusGeometry(S.ring.r, S.ring.w, 6, 14)), o = new THREE.Mesh(geo, mat(S.brass)); o.userData.hullGeo = geo; o.position.set(x, y, 0); u.add(o); };
      // (each rope from its ring's hole on the rim to the one at the top)
      for (const q of [-R, R]) { const y = rim + 0.01 + S.ring.up; ball(u, S.dark, q, rim + 0.012, 0, 0.026); ring(q, y); pole(u, S.rope, [q, y, 0], [0, S.ropeTop, 0], S.ropeR); ball(u, S.rope, q, y, 0, S.ropeR * 1.15); }
      ring(0, S.ropeTop); ball(u, S.rope, 0, S.ropeTop, 0, S.ropeR * 1.3);
      const load = new THREE.Group(); load.position.y = S.floor; u.add(load);
      if (s) sack3(load, 0, 0, 0.19, 0.28, S.sack); else S.apples.forEach(([x, y, z], j) => blob(load, S.apple[j], x, y, z, S.appleR));
      return u; });
    tube(beam, S.brass, S.beam, S.thick, 32, 8); for (const s of [-1, 1]) { ball(beam, S.dark, s * S.W, S.end, 0, 0.034); ball(beam, tc, 0, 0, s * 0.062, 0.042); }
    const o = animPart(new THREE.Group(), (o, t) => { const [th, ...swing] = scalesSway(t), [B, ...P] = o.children; B.rotation.z = th; scalesHang(th).forEach(([x, y], s) => { P[s].position.set(x, y, 0); P[s].rotation.z = swing[s]; }); });
    o.add(beam, ...pans); o.position.y = H; o.userData.anim(o, 0);
    const hang = e.complete ? new THREE.Group() : prop(g, e, S.when.beam); if (e.complete) { hang.name = 'goods'; g.add(hang); } here(hang).add(o);   // (goods by its name: a broken market has lost it)
  }
  // The stone Watch Tower's and the Stone Gate's round post about (cx, cz), on ROUND_POST's measures (render-buildings.js,
  // its 2D too): the shaft, and the parapet flared out on it round a sunk floor (Castle: rising into merlons); a gate's roof.
  function roundPost(g, cx, cz, L, tc, wins = null){   // (wins: [sill, height, width] art px and tiles, an opening in its side to each way)
    const { n } = ROUND_POST, r = L.r || ROUND_POST.r, foot = L.foot || r, ST = L.wood ? [PALE_BARK, PALE_CUT, ROUND_POST.boards] : ['#cfc8b6|wall', '#e0d8c6', ROUND_POST.boards], TAU = 2 * Math.PI, y = h => h / HPX, o = { line: soft3(L.wood ? '#6b4a28' : '#8f8573'), thresh: 60 };
    const ring = (q, h) => Array.from({ length: n }, (_, k) => { const a = (k - 0.5) / n * TAU; return [cx + q * Math.cos(a), y(h), cz + q * Math.sin(a)]; });
    const face = (loop, out, mat = 0) => ({ loop, out, holes: [], mat }), over = (q, h, mat = 1) => face(ring(q, h), [0, 1, 0], mat);
    // its sides from ring to ring, [r, height] up
    const sides = rows => rows.slice(1).flatMap(([q1, h1], i) => { const [q0, h0] = rows[i], A = ring(q0, h0), B = ring(q1, h1), dy = y(h1 - h0), dr = (q1 - q0) * Math.cos(Math.PI / n), l = Math.hypot(dy, dr);
      return A.map((p, k) => { const a = k / n * TAU, m = (k + 1) % n; return face([p, A[m], B[m], B[k]], [Math.cos(a) * dy / l, -dr / l, Math.sin(a) * dy / l]); }); });
    const shaft = sides([[foot, 0], [r, L.wall]]), ap = r * Math.cos(Math.PI / n); if (wins) shaft.forEach((f, k) => { if (k % (n / 4) === 0) f.holes = [{ at: [cx + ap * Math.round(Math.cos(k / n * TAU)), y(wins[0]), cz + ap * Math.round(Math.sin(k / n * TAU))], w: wins[2], h: y(wins[1]) }]; });
    solid(g, ST, [...shaft, face(ring(foot, 0), [0, -1, 0]), ...L.wood ? [] : [over(r, L.wall)]], { ...o, depth: SITE_TH * 0.8, top: L.wood ? 1 : null });
    { const q = ring(foot + 0.006, 0.16), P = q.flatMap((p, k) => [V3(p), V3(q[(k + 1) % n])]), m = new THREE.LineSegments(own(new THREE.BufferGeometry().setFromPoints(P)), ink); g.add(m); }   // (its foot's line)
    if (L.wood) { const [b0, b1] = L.band, w = h => r + (foot - r) * (1 - h / L.wall) + 0.008, S = [], lr = L.lip[0] + 0.002;   // (its owner's band; its cracks, and its rim's joints)
      solid(g, tc, [...sides([[w(b0), b0], [w(b1), b1]]), face(ring(w(b0), b0), [0, -1, 0]), over(w(b1), b1, 0)], { ...o, depth: 0.02, T: 0.001 });
      for (let k = 0; k < n; k++) { const at = (q, h) => { const a = (k - 0.5) / n * TAU; return new THREE.Vector3(cx + q * Math.cos(a), y(h), cz + q * Math.sin(a)); }; for (const [a, b] of [[[1.5, 9], [4, 13]][k % 2], [b1 + 1 + k % 3, L.wall - 2]]) S.push(at(w(a) - 0.005, a), at(w(b) - 0.005, b)); if (k % 2) S.push(at(lr, L.lip[2]), at(lr, L.lip[3])); }
      g.add(new THREE.LineSegments(own(new THREE.BufferGeometry().setFromPoints(S)), o.line)); }
    if (L.cone) { const [q, h0, H] = L.cone, h = H / HPX, prof = coneRings(L.cone).map(([a, b]) => new THREE.Vector2(Math.max(a, 1e-4), y(b - h0))), geo = open => own(new THREE.LatheGeometry(open ? prof : [new THREE.Vector2(1e-4, 0), ...prof], 28)), pc = piece(g), m = new THREE.Mesh(geo(true), mat(tc + '|shingles'));
      m.position.set(cx, y(h0), cz); m.userData.hullGeo = geo(false); pc.add(m); round(pc, shadeHex(tc, 0.62), cx, cz, q - 0.01, q, y(h0) - 0.03, y(h0) + 0.001, 28, 'hull'); ball(pc, '#e8c84a', cx, y(h0) + h + 0.02, cz, 0.035); }
    if (!L.lip) return;
    const [lr, l0, l1, l2] = L.lip, ir = lr - L.th, F = sides([[r, l0], [lr, l1]]);   // (open below: the shaft runs up into it)
    const H = L.merlon, B = ring(lr, l1), W = ring(lr, l2), T = ring(lr, H), D = ring(ir, L.floor), I = ring(ir, l2), J = ring(ir, H);
    for (let k = 0; k < n; k++) { const m = (k + 1) % n, a = k / n * TAU, nrm = [Math.cos(a), 0, Math.sin(a)], inn = nrm.map(v => -v), b0 = a - Math.PI / n, b1 = a + Math.PI / n;
      if (!H || k % 2) { F.push(face([B[k], B[m], W[m], W[k]], nrm)); if (!L.wood) F.push(face([W[k], W[m], I[m], I[k]], [0, 1, 0], 1), face([D[k], D[m], I[m], I[k]], inn)); continue; }
      F.push(face([B[k], B[m], W[m], T[m], T[k], W[k]], nrm), face([T[k], T[m], J[m], J[k]], [0, 1, 0], 1), face([D[k], D[m], I[m], J[m], J[k], I[k]], inn),
        face([W[k], T[k], J[k], I[k]], [Math.sin(b0), 0, -Math.cos(b0)], 1), face([W[m], T[m], J[m], I[m]], [-Math.sin(b1), 0, Math.cos(b1)], 1)); }
    F.push(over(ir, L.floor, 2));
    solid(g, ST, F, L.wood ? { ...o, T: 0.001, depth: L.th, top: 1 } : { ...o, T: 0.001, depth: L.th / 2 });   // (cut through, a merlon is stone all the way; a wooden rim is one wall, its top and inside solid's own)
  }
  MODELS.TOWER = MODELS.PTOWER = (g, e) => {
    const L = roundLay(e.btype, ageOf(e)), cx = e.x + 0.5, cz = e.y + 0.5, tc = teamColor(e.team), F = L.floor / HPX, at = TOWER_FLAG.at;
    roundPost(g, cx, cz, L, tc);
    g.userData.roof = TOWER_REST.map(() => ({ y: F }));   // (its garrison up there: roofArchers)
    if (e.complete) flag(g, cx + at, cz + at, F, TOWER_FLAG.tall / HPX, tc, 0.85);
  };
  // A vertical face cut along its run into strips at the given cuts (world coordinate along it: x for a z-face, z for an
  // x-face): each strip its own face, in the material mats[i] (null: the face's own), its openings with it. Strips of one
  // face share their seams exactly, so a solid keeps them one body (wallBody: a seam is inside it, no band).
  function stripFace(f, cuts, mats){
    const ax = Math.abs(f.out[0]) > 0.5 ? 2 : 0, clip = (poly, c, keepBelow) => { const out = [];
      for (let k = 0; k < poly.length; k++) { const p = poly[k], q = poly[(k + 1) % poly.length], ip = keepBelow ? p[ax] <= c : p[ax] >= c, iq = keepBelow ? q[ax] <= c : q[ax] >= c;
        if (ip) out.push(p);
        if (ip !== iq) { const t = (c - p[ax]) / (q[ax] - p[ax]), r = p.map((v, i) => v + (q[i] - v) * t); r[ax] = c; out.push(r); } }
      return out; };
    const edges = [-Infinity, ...cuts, Infinity];
    return edges.slice(0, -1).map((lo, i) => { let poly = f.loop; if (lo > -Infinity) poly = clip(poly, lo, false); if (edges[i + 1] < Infinity) poly = clip(poly, edges[i + 1], true);
      const holes = (f.holes || []).filter(h => h.at[ax] > lo && h.at[ax] < edges[i + 1]);
      return { ...f, loop: unspike(poly), holes, mat: mats[i] ?? f.mat }; }).filter(g => g.loop.length >= 3);
  }
  // A clipped loop without its repeats and zero-width spikes (a cut along a merlon's edge left one running up it in
  // the strip beside: its edge then read as shared — wallBody — and the merlon's inner face was never built). Straight
  // runs keep their points (a corner strip's edge stays split where the walk meets it).
  function unspike(poly){
    let P = poly.slice(), changed = true;
    while (changed && P.length >= 3) { changed = false;
      for (let k = 0; k < P.length; k++) { const a = P[(k + P.length - 1) % P.length], p = P[k], c = P[(k + 1) % P.length];
        const u = p.map((v, i) => v - a[i]), w = c.map((v, i) => v - p[i]), lu = Math.hypot(...u), lw = Math.hypot(...w);
        if (lu < 1e-9 || (lw > 1e-9 && u.reduce((t, v, i) => t + v * w[i], 0) / (lu * lw) < -0.999999)) { P.splice(k, 1); changed = true; break; } } }
    return P;
  }
  // A crenellated block's walls (one solid: no joint where a merlon meets its wall): each face rises into the merlons
  // standing flush on it. Built mW thick (solid's depth/top), their top is the walk and the merlons' crowns, sides and
  // backs. spots: merlon centres (world x, z) flush with the edges (castleMerlonSpots); mW across, mH tall. Returns the
  // named faces (holes go on .x0/.x1/.z0/.z1), the bottom, and the deck: the walk's middle, inside walls mW thick, its
  // outline through every corner of their top's inner edge (a straight edge past them was traced as ink across the walk).
  function crenelFaces(X0, Z0, X1, Z1, y0, y1, spots, mW, mH){
    const w = mW / 2, H = y1 + mH, e = 1e-6, foot = spots.map(([u, v]) => [u - w, v - w, u + w, v + w]);
    const along = (sel, a0, a1) => foot.filter(sel).map(f => [f[a0], f[a1]]).sort((p, q) => p[0] - q[0]);
    const iv = { z0: along(f => f[1] <= Z0 + e, 0, 2), z1: along(f => f[3] >= Z1 - e, 0, 2), x0: along(f => f[0] <= X0 + e, 1, 3), x1: along(f => f[2] >= X1 - e, 1, 3) };
    const prof = (I, A0, A1) => { const pts = [[A0, I.length && I[0][0] <= A0 + e ? H : y1]];   // the top line, A0 → A1: up over each merlon
      for (const [a, b] of I) { if (a > A0 + e) pts.push([a, y1], [a, H]); pts.push([b > A1 - e ? A1 : b, H]); if (b < A1 - e) pts.push([b, y1]); }
      if (pts[pts.length - 1][0] < A1 - e) pts.push([A1, y1]); return pts; };
    const side = (n, A0, A1, P, out) => ({ loop: [P(A0, y0), P(A1, y0), ...prof(iv[n], A0, A1).reverse().map(([a, y]) => P(a, y))], out, holes: [] });
    const F = { z0: side('z0', X0, X1, (a, y) => [a, y, Z0], [0, 0, -1]), z1: side('z1', X0, X1, (a, y) => [a, y, Z1], [0, 0, 1]),
      x0: side('x0', Z0, Z1, (a, y) => [X0, y, a], [-1, 0, 0]), x1: side('x1', Z0, Z1, (a, y) => [X1, y, a], [1, 0, 0]),
      bottom: { loop: [[X0, y0, Z0], [X1, y0, Z0], [X1, y0, Z1], [X0, y0, Z1]], out: [0, -1, 0], holes: [] } };
    const d = mW, ends = (I, lo, hi) => I.flatMap(ab => ab).filter(t => t > lo + e && t < hi - e);   // (merlon edges along a wall, inside its corners)
    if (X1 - X0 > 2 * d + 1e-3 && Z1 - Z0 > 2 * d + 1e-3) {
      const a0 = X0 + d, a1 = X1 - d, b0 = Z0 + d, b1 = Z1 - d;
      F.deck = { loop: [[a0, y1, b0], ...ends(iv.z0, a0, a1).sort((p, q) => p - q).map(t => [t, y1, b0]), [a1, y1, b0], ...ends(iv.x1, b0, b1).sort((p, q) => p - q).map(t => [a1, y1, t]),
        [a1, y1, b1], ...ends(iv.z1, a0, a1).sort((p, q) => q - p).map(t => [t, y1, b1]), [a0, y1, b1], ...ends(iv.x0, b0, b1).sort((p, q) => q - p).map(t => [a0, y1, t])], out: [0, 1, 0], holes: [] };
    }
    return F;
  }
  // The Castle: render-buildings' CASTLE_PARTS — its walls the wall pieces' model, its towers and keep the Watch Tower's.
  MODELS.CASTLE = (g, e) => {
    const x = e.x, z = e.y, tc = teamColor(e.team), W = CASTLE_WIN;
    for (const q of CASTLE_PARTS) { const cx = x + q.at[0], cz = z + q.at[1];
      if (q.S) stoneWallModel(g, q.S, cx, cz, tc, !e.complete || isHurt(e)); else roundPost(g, cx, cz, q.L, tc, q.kind === 'keep' ? [W.h, W.tall + W.w * HPX / 2, W.w] : null); }
    if (e.complete) flag(g, x + 2, z + 2, (CASTLE_KEEP.cone[1] + CASTLE_KEEP.cone[2]) / HPX, null, tc);
    // the yard's walkers (yardWalkers)
    if (e.complete) g.userData.yard = Array.from({ length: BLDGS.CASTLE.garrisonCap }, () => ({ y: 0 }));
  };

  {
  // ---- The Monastery: a small abbey on 3x3 tiles, on MON_LAY's measures (render-monastery.js, its 2D too), from the
  // footprint's corner: x right-down, z left-down (the front faces +z), y up ----
  const CS = '#ded5c2|stone', CT = '#ece4d2', GLASS_ROOM = '#31446b';
  const cLine = () => soft3('#8f8573');
  // a side view (x, y) run along z; mats: a material per side of it
  const prismZ = (pr, z0, z1, mats = []) => { const n = pr.length; let A = 0; pr.forEach((p, i) => { const q = pr[(i + 1) % n]; A += p[0] * q[1] - q[0] * p[1]; }); const s = A > 0 ? 1 : -1;
    return [...pr.map((p, i) => { const q = pr[(i + 1) % n]; return { loop: [[p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [p[0], p[1], z1]], out: [s * (q[1] - p[1]), -s * (q[0] - p[0]), 0], holes: [], mat: mats[i] || 0 }; }), { loop: pr.map(p => [p[0], p[1], z0]), out: [0, 0, -1], holes: [] }, { loop: pr.map(p => [p[0], p[1], z1]), out: [0, 0, 1], holes: [] }]; };
  // a shape on a wall: at its foot's middle, n its way out; d proud of it
  const onWall = (g, col, shape, at, n, d, off = 0) => { const m = new THREE.Mesh(own(new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: 8 })), mat(col)); m.rotation.y = Math.atan2(n[0], n[1]); const l = Math.hypot(...n); m.position.set(at[0] + n[0] / l * off, at[1], at[2] + n[1] / l * off); m.userData.siteCut = true; g.add(m); return m; };
  const archShape = (w, h, kind, b = 0) => { const s = new THREE.Shape(archPts(w, h, kind, b).map(p => new THREE.Vector2(...p))); return s; };
  const frame = (g, at, n, w, h, kind, col = CT, b = 0.026, d = 0.016) => { const s = archShape(w, h, kind, b); s.holes.push(new THREE.Path(archPts(w, h, kind, 0, 0.0001).map(p => new THREE.Vector2(...p)))); onWall(g, col, s, at, n, d); };
  // an opening on a face, framed
  const NF = { x0: [-1, 0], x1: [1, 0], z0: [0, -1], z1: [0, 1] };
  const win = (g, f, face, box, u, y, w, h, kind = 'p', o = {}) => { const q = { ...hole(face, box, u, y, w, h), arch: kind }; f[face].holes.push(q); if (o.frame !== false) frame(g, q.at, NF[face], w, h, kind, o.col, o.b); };
  const rose3 = (g, at, n, r) => { const ring = new THREE.Shape(); ring.absarc(0, 0, r * 1.2, 0, Math.PI * 2); const hl = new THREE.Path(); hl.absarc(0, 0, r, 0, Math.PI * 2); ring.holes.push(hl); const c = onWall(g, CT, ring, at, n, 0.03); c.userData.hullGeo = c.geometry; c.userData.hullW = HULL * 0.5; const disc = (R, x, y, col, off) => { const s = new THREE.Shape(); s.absarc(x, y, R, 0, Math.PI * 2); onWall(g, col, s, at, n, 0.004, off); };
    disc(r, 0, 0, '#2b3550', 0.002); for (let i = 0; i < 8; i++) { const t = (i + 0.5) * Math.PI / 4; disc(r * 0.235, Math.cos(t) * r * 0.66, Math.sin(t) * r * 0.66, i % 2 ? '#d9604f' : '#6fa8dc', 0.007); } disc(r * 0.28, 0, 0, '#e8b93c', 0.009); };
  // …a real way through: its arches as rings round the opening in the wall, its leaves a piece of their own in the wall's thickness
  const doorway3 = (g, e, at, n, w, h, kind) => { const ring = (b, col, d, off) => { const s = archShape(w, h, kind, b); s.holes.push(new THREE.Path(archPts(w, h, kind, 0, 0.0001).map(p => new THREE.Vector2(...p)))); onWall(g, col, s, at, n, d, off); }; ring(0.075, CT, 0.035); ring(0.045, '#a59b87', 0.003, 0.035); ring(0.022, CT, 0.002, 0.038);
    const p = prop(g, e, MON_WHEN.door[0]); if (p !== g) p.userData.slide = MON_WHEN.door; onWall(p, '#7a4a2a', archShape(w + 0.016, h + 0.008, kind), at, n, 0.004, -0.01); onWall(p, '#3a2214', new THREE.Shape([[-0.006, 0], [0.006, 0], [0.006, h * 0.97], [-0.006, h * 0.97]].map(q => new THREE.Vector2(...q))), at, n, 0.002, -0.0055); };
  const orb = (g, x, y, z, k = 1) => { pole(g, '#b98a2a', [x, y - 0.03, z], [x, y + 0.13 * k, z], 0.014 * k, 'rod'); ball(g, '#e8b93c', x, y + 0.16 * k, z, 0.048 * k); };
  // (a site cuts what this adds at its build line: pressed down onto it, an arch would lie across the gap)
  const cutOff = (g, add) => { const n = g.children.length; add(); for (const c of g.children.slice(n)) c.traverse(o => { if (o.isMesh) o.userData.siteCut = true; }); };
  // (stone right through: thinner than a site's hollow walls, whose two sides would cross in it)
  const stone3 = (g, col, faces, o) => { const m = solid(g, col, faces, o); delete m.userData.slab; return m; };
  // the dark indoors behind a site's windows, once it's roofed (when), in its place at once: as the finished one's
  const indoors = (g, e, when, col, x0, z0, x1, z1, y1) => { if (e.complete) return; const p = piece(g); p.userData.prop = when; p.userData.flat = true; const d = new THREE.Mesh(unitBox, interiorMat(CS, col)); d.scale.set(x1 - x0, y1, z1 - z0); d.position.set((x0 + x1) / 2, y1 / 2, (z0 + z1) / 2); p.add(d); };
  let bellGeo = null;
  MODELS.MONASTERY = (g0, e) => {
    const g = new THREE.Group(), L = MON_LAY, tc = teamColor(e.team), [x0, z0, x1, z1] = L.hall, H = L.H, M = 1.5, V2 = q => new THREE.Vector2(...q), both = P => [...P, ...mirrorRun(P).slice(1)].map(([x, y]) => [M + x, y]);   // (both: a half-profile and its other half)
    const cuts = [], slice = (loops, z0, z1) => cuts.push({ loops: loops.map(l => l.map(([x, y]) => [x + e.x, y])), z0: z0 + e.y, z1: z1 + e.y }); if (!e.complete) g0.userData.cuts = cuts;   // (its cut parts' tops on a site: capMesh)
    // the hall: its long walls and back, the back's round top behind the last rib; dark indoors once it's roofed
    const f = boxFaces(x0, z0, x1, z1, 0, H); delete f.top; delete f.z1; for (const [a, b] of L.bays) for (const k of ['x0', 'x1']) win(g, f, k, L.hall, ((a + b) / 2 - z0) / (z1 - z0), L.win.y, L.win.w, L.win.h, 'r');
    const back = both([[L.W, H], ...L.vault.map(([x, y]) => [x, y + L.t])]), whole = e.complete && !e.openTop;   // (its round top, its edge within the rib's; one wall with the rest of it, once it is whole)
    if (whole) f.z0.loop = [[x0, 0], [x1, 0], [x1, H], ...back, [x0, H]].map(([x, y]) => [x, y, z0]);
    solid(g, CS, Object.values(f), { line: cLine(), room: GLASS_ROOM, T: 0.05, open: e.openTop }); indoors(g, e, MON_WHEN.bays[2], GLASS_ROOM, x0 + 0.055, z0 + 0.055, x1 - 0.055, z1 - 0.005, H - 0.03); indoors(g, e, MON_WHEN.bays[2], '#2a211c', M - 0.3, z1 - 0.004, M + 0.3, z1, H - 0.03);
    { const z = z0 + 0.044; slice([back], z0, z); if (!whole) cutOff(g, () => stone3(g, CS, prismZ(back, z0, z), { thresh: 175 })); }
    // the roof, a piece between each two ribs
    const up = both(L.vault.map(([x, y]) => [x, y + L.t])), roof = [...up, ...both(L.vault).reverse()], mats = roof.map((_, i) => i < up.length - 1 ? 0 : 1);
    L.bays.forEach(([a, b], i) => { const p = piece(g); p.userData.when = MON_WHEN.bays[i]; solid(p, [tc + '|shingles', shadeHex(tc, 0.72)], prismZ(roof, a, b, mats), { line: soft3(shadeHex(tc, 0.62)), thresh: 40 }); });
    // the ribs, each one band of stone up from the ground, over the roof and down again
    cutOff(g, () => { const P = [...both(L.ribO), ...both(L.ribI).reverse()]; for (const z of L.ribs) { slice([P], z - L.ribW, z + L.ribW); stone3(g, CT, prismZ(P, z - L.ribW, z + L.ribW), { line: cLine(), thresh: 40 }); } });
    // the front wall, its doorway and the bell's arch right through it; its stone edges
    const [zb, zf] = L.front, put = (pts, holes, col, z, d) => { slice([pts, ...holes.map(o => archPts(o.w, o.h, 'r', 0, 0.0001).map(q => [M + q[0], q[1] + o.y]))], z, z + d); const s = new THREE.Shape(pts.map(([x, y]) => V2([x - M, y]))); for (const o of holes) s.holes.push(new THREE.Path(archPts(o.w, o.h, 'r', 0, 0.0001).map(q => V2([q[0], q[1] + o.y])))); const m = onWall(g, col, s, [M, 0, z], [0, 1], d); m.add(new THREE.LineSegments(own(creaseEdges(m.geometry, 35)), cLine())); m.userData.hullGeo = m.geometry; };
    put(both(L.side), [L.bell, { ...L.door, y: 0.0001 }], CS, zb, zf - zb); doorway3(g, e, [M, 0, zf], [0, 1], L.door.w, L.door.h, 'r'); rose3(g, [M, L.rose[0], zf], [0, 1], L.rose[1]);
    for (const [i, P] of L.caps.entries()) { const O = MON_EDGES[i], run = q => put(q, [], CT, zb - L.capO, zf - zb + 2 * L.capO); if (i) run([...both(O), ...both(P).reverse()]); else for (const s of [1, -1]) run([...O, ...P.slice().reverse()].map(([x, y]) => [M + s * x, y])); }
    { const p = prop(g, e, MON_WHEN.orb); orb(p, M, 2.75, (zb + zf) / 2, 0.95); }
    // the bell on its beam (goods by its name: a broken one's gone with its roof, before its arch goes)
    if (!bellGeo) { bellGeo = own(new THREE.LatheGeometry([...MON_BELL.map(([r, d]) => V2([r, -d])), V2([0.001, -0.2])].reverse(), 20)); bellGeo.userData.kept = true; }
    const hang = new THREE.Group(), o = animPart(new THREE.Group(), (o, t) => { o.rotation.x = bellSwing(t); }); hang.name = 'goods'; o.position.set(M, L.bell.at, (zb + zf) / 2); o.scale.setScalar(L.bell.k); o.add(inked(bellGeo, mat('#e0a92f'), 0, -MON_HANG, 0, 1, 1, 1)); ball(o, '#6d4a1c', 0, -0.25, 0, 0.032);
    { const Y = MON_YOKE, q = v => v / L.bell.k; boxAt(o, '#7a5232', -q(Y.w), -q(Y.t), q(Y.w), q(Y.t), q(Y.lo), q(Y.hi)); pole(o, '#4b4a50', [-q(Y.axle), 0, 0], [q(Y.axle), 0, 0], q(0.022));   // (its headstock, strapped, on its axle)
      for (const x of [-Y.strap, Y.strap]) boxAt(o, '#4b4a50', q(x - Y.sw), -q(Y.t + 0.008), q(x + Y.sw), q(Y.t + 0.008), q(Y.lo - 0.008), q(Y.hi + 0.008), false); pole(o, '#c48f26', [0, -MON_HANG - 0.008, 0], [0, q(Y.lo), 0], q(Y.neck)); }
    if (e.complete) { hang.add(o); g.add(hang); } else { const p = prop(g, e, MON_WHEN.bell[0]); p.userData.slide = MON_WHEN.bell; p.add(o); }
    g0.userData.strike = MON_WHEN.strike; for (const c of g.children.slice()) { c.position.x += e.x; c.position.z += e.y; g0.add(c); }
  };
  }

  // A horse in side profile along local x (barracks yard; drawYardHorse): a
  // rounded barrel on four tapered legs and dark hooves, an arched neck and a
  // head that narrows to the muzzle, ears, a mane and a hanging tail. The neck
  // (with the head) and the tail are pivot groups: animateModels lowers the
  // head to graze now and then and swishes the tail. Turned side-on to the iso
  // view (x → world (+x,-z)) and scaled to the art's ~0.7-tile horse.
  // The yard's horse is the cavalry's horse (horseKit), grazing (animateModels drives its neck, head and tail).
  function horse(g, p, coat, mane, seed, tc){
    const hg = new THREE.Group(); hg.position.set(p.x, 0, p.z); g.add(hg);   // (heading +x, as the 2D's)
    horseKit(hg, coat, mane, coat === '#e9e6de' ? '#b3ada1' : '#6e4520', tc, coat === '#e9e6de' ? '#b8b2a6' : undefined);
    hg.userData.horseSeed = seed;
  }

  // ---- Resources: trees, gold, stone and berry bushes, in 3D ----
  // One InstancedMesh per part (its outline hull shares the instance
  // matrices), refilled from the map every STATIC_MS. Trees sway (the art's
  // wind: a per-tree sway plus rolling gusts, bent in the vertex shader),
  // fall when cut, and gold glints twinkle — viewer-only, on aTick.
  // FEAT_CAP: the most a part ever holds (every tile in reach); FEAT_START: what it holds at first — grown by doubling (room)
  const FEAT_CAP = 8192, FEAT_START = 256, SCREEN_X = [Math.SQRT1_2, -Math.SQRT1_2]; // iso screen-x in world
  // The art's tree (24px trunk, 12px crown) stands only villager-high in true 3D;
  // the trunk is lengthened so the canopy clears a head, the crown grown to match.
  const ART_TREE_H = 24 / HPX, TRUNK_K = 1.8, CROWN_K = 1.5;
  const TREE_H = ART_TREE_H * TRUNK_K, CROWN_R = 12 / PX * CROWN_K, TRUNK_R = 2.2 / PX * 1.35, STUMP_H = 8 / HPX;
  const wind = { value: 0 };
  const feat = {};
  let fallers = [], glints = [], fallSent = null;   // (fallSent: the fallers list last sent to the GPU with all at rest: none to redo)
  // Bend a material in the art's wind toward screen-x, more the higher the
  // vertex. Instances may turn about y and scale, so the world wind direction
  // is taken into each instance's own frame (local y stays height).
  // Axe hits (animateFeatures): per chopped tree [x, z, seconds since the blow,
  // strike angle]; the tree shakes along the blow and settles, the crown lagging.
  const treeHits = { value: null }; // 8 × Vector4, made in initShared (THREE loads lazily)
  function swaying(m, crown = false){
    m.onBeforeCompile = sh => {
      sh.uniforms.uWind = wind; sh.uniforms.uHits = treeHits;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind; uniform vec4 uHits[8];')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 ip = instanceMatrix[3].xyz;
            float sw = sin(uWind * 0.015 + ip.x * 0.45 + ip.z * 0.35) * 0.035 + max(0.0, sin(uWind * 0.004 - (ip.x + ip.z) * 0.07) - 0.4) * 0.16;
            vec3 W = vec3(0.7071, 0.0, -0.7071) * sw;
            for (int i = 0; i < 8; i++) {
              vec4 h = uHits[i];
              if (distance(ip.xz, h.xy) < 0.4 && h.z < 2.0) {
                float amp = ${crown ? '0.14 * exp(-h.z * 2.4) * sin(h.z * 18.0 - 0.8)' : '0.15 * exp(-h.z * 3.2) * sin(h.z * 26.0)'};
                W += vec3(cos(h.w), 0.0, sin(h.w)) * amp;
              }
            }
            mat3 swayM = mat3(instanceMatrix); float swayK2 = dot(swayM[0], swayM[0]); // three already declares 'im'
            transformed += transpose(swayM) * W / swayK2 * (transformed.y * length(swayM[1]));
          #endif`);
    };
    m.customProgramCacheKey = () => crown ? 'sway-crown' : 'sway';
    return m;
  }
  // A crown's light, in the world (a tree lying down is lit from above too): from its shade through its green to its lit
  // top, rolling round the crown as ONE solid with each puff's own turn in it, darker in the folds between puffs
  // (crownFold). Puffs each lit round on their own read as clouds, flat tones as a cut-out.
  function crownLight(m){
    const prev = m.onBeforeCompile, k0 = m.customProgramCacheKey(), l = Math.hypot(SHADOW_CAST[0] * 1.6, 1, SHADOW_CAST[1] * 1.6);
    const L = `vec3(${[-SHADOW_CAST[0] * 1.6 / l, 1 / l, -SHADOW_CAST[1] * 1.6 / l].map(v => v.toFixed(4)).join(', ')})`;   // (the shadows' light, a little lower: its lit side shows)
    m.onBeforeCompile = function(sh, r){ prev.call(this, sh, r);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 crownFold; varying vec4 vCrown;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vCrown = vec4(normalize(crownFold.xyz) * 0.7 + normal * 0.3, crownFold.w);
          #ifdef USE_INSTANCING
            vCrown.xyz = mat3(instanceMatrix) * vCrown.xyz;
          #endif`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vCrown;')
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(${L}, 0.0)).xyz);`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float cL = dot(normalize(vCrown.xyz), ${L});
          diffuseColor.rgb *= mix(vec3(0.4, 0.48, 0.58), vec3(1.0), smoothstep(-0.55, 0.4, cL)) * mix(vec3(1.0), vec3(2.2, 1.8, 1.4), smoothstep(0.35, 0.95, cL)) * mix(vec3(0.68, 0.74, 0.8), vec3(1.0), vCrown.w);`); };
    m.customProgramCacheKey = () => k0 + '|crown-light';
    return m;
  }
  // A crown's outline lies this far behind it (tiles): only its rim shows, not every fold between two puffs.
  function inkBehind(m, back){
    const prev = m.onBeforeCompile, k0 = m.customProgramCacheKey();
    m.onBeforeCompile = function(sh, r){ prev.call(this, sh, r);
      sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
          { vec4 bk = projectionMatrix * (mvPosition - vec4(0.0, 0.0, ${back.toFixed(2)}, 0.0)); gl_Position.z = bk.z / bk.w * gl_Position.w; }`); };
    m.customProgramCacheKey = () => k0 + '|behind' + back;
    return m;
  }
  const treeGreen = shade => { const [h, l] = TREE_GREENS[shade]; return _c2.setHSL(h / 360, 0.54, l * 0.86, THREE.SRGBColorSpace).getHex(); };
  // A part: its mesh, and a hull (built at scale s, width w) sharing its instances.
  // An instanced mesh's own copy of a material (one a kind): shared with plain meshes, three re-chose its program —
  // instanced, not, instanced… — at every switch, every frame (the ink and the wood colours: on trees and on buildings).
  const instMats = new Map();
  function instMat(m){ if (Array.isArray(m)) return m.map(instMat); let c = instMats.get(m); if (c) return c;
    // (clone() drops the hooks: without onBeforeRender a screen hull never learns the frame's size or pixel ratio — outlines twice as wide on a 2× screen)
    c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.onBeforeRender = m.onBeforeRender; if (m.defines) c.defines = { ...m.defines }; c.userData = m.userData;
    if (HULL_MATS.has(m)) HULL_MATS.add(c); instMats.set(m, c); instMats.set(c, c); return c; }
  function part(name, geo, material, s, w, hullMaterial = hullMat){
    material = instMat(material);
    const mesh = new THREE.InstancedMesh(geo, material, FEAT_START);
    mesh.count = 0; mesh.frustumCulled = false; scene.add(mesh);
    let hull = null;
    const scr = !(w < HULL); if (!scr) hullMaterial = hullWorldMat;                  // a deliberately fine outline (arrows, berries) keeps its world width
    const hg = s && hullGeometry(geo, s, w, (i, o) => { if (geo.attributes.position.getY(i) < 1e-4 && o.y < 0) o.y = 0; }, scr); // never below its base
    if (hg) { hull = new THREE.InstancedMesh(hg, instMat(hullMaterial), 1); hull.instanceMatrix = mesh.instanceMatrix; hull.count = 0; hull.frustumCulled = false; scene.add(hull); }
    mesh.userData.feat = name; feat[name] = { mesh, hull, n: 0, tiles: new Int32Array(FEAT_START) };
  }
  // Room for one more in each part given (false: one's full at FEAT_CAP). A part starts at FEAT_START and doubles as a
  // frame needs: most hold a few dozen (ore, berries, stumps, arrows) — every part at the cap held ~5MB of matrices.
  function room(...fs){
    for (const f of fs) { const cap = f.mesh.instanceMatrix.count; if (f.n < cap) continue; if (cap >= FEAT_CAP) return false;
      const n = Math.min(FEAT_CAP, cap * 2), old = f.mesh, m = new THREE.InstancedMesh(old.geometry, old.material, n);
      m.instanceMatrix.array.set(old.instanceMatrix.array);
      if (old.instanceColor) { m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); m.instanceColor.array.set(old.instanceColor.array); }
      m.count = old.count; m.frustumCulled = false; m.renderOrder = old.renderOrder; m.layers.mask = old.layers.mask; m.userData = old.userData;
      old.parent.add(m); old.parent.remove(old); old.dispose(); f.mesh = m;
      if (f.hull) f.hull.instanceMatrix = m.instanceMatrix;   // (the outline rides the same matrices)
      const t = new Int32Array(n); t.set(f.tiles); f.tiles = t; }
    return true;
  }
  // Non-indexed copies of posed geometries, merged into one.
  function merged(parts){
    const pos = [], nrm = [];
    for (const g of parts) { const n = g.toNonIndexed(); pos.push(...n.attributes.position.array); nrm.push(...n.attributes.normal.array); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    return geo;
  }
  function initFeatures(){
    _m = new THREE.Matrix4(); _q = new THREE.Quaternion(); _q2 = new THREE.Quaternion(); _p = new THREE.Vector3(); _s = new THREE.Vector3(); _c = new THREE.Color(); _c2 = new THREE.Color(); _e = new THREE.Euler();
    FALL_AXIS = new THREE.Vector3(Math.SQRT1_2, 0, Math.SQRT1_2);
    const one = new THREE.Vector3(1, 1, 1), sway = swaying(new THREE.MeshLambertMaterial({ color: '#ffffff' })); // colored per tree
    const leaf = crownLight(shadowSlack(swaying(new THREE.MeshLambertMaterial({ color: '#ffffff' }), true), 1.6)), leafF = crownLight(shadowSlack(new THREE.MeshLambertMaterial({ color: '#ffffff' }), 1.6)), hullSway = screenHull(swaying(hullWorldMat.clone()), HULL, 1.5), hullCrown = inkBehind(screenHull(swaying(hullWorldMat.clone(), true), HULL, 1.5), 0.22), hullFell = inkBehind(screenHull(hullWorldMat.clone(), HULL, 1.5), 0.22);
    // the crowns (and their outlines) mark CROWN_BIT where they're drawn: a building's rim behind them shows there alone
    for (const mtl of [leaf, hullCrown]) Object.assign(mtl, { stencilWrite: true, stencilRef: CROWN_BIT, stencilWriteMask: CROWN_BIT, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
    HULL_MATS.add(hullSway).add(hullCrown).add(hullFell);
    const spun = (pts, n) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);
    const TRUNK_FOOT = [[0, 0], [TRUNK_R * 1.55, 0], [TRUNK_R * 1.12, 0.05], [TRUNK_R * 0.95, 0.14]], BREAK_R = TRUNK_R * (0.95 - 0.07 * (STUMP_H - 0.14) / (TREE_H - 0.14));   // (its radius at the break: treeFall)
    const trunk = spun([...TRUNK_FOOT, [TRUNK_R * 0.88, TREE_H]], 10);   // (its foot spread, as the 2D's)
    // Three crown shapes so a forest isn't stamped: the 2D's own puffs (TREE_CROWNS). A face wholly inside another puff
    // is left out: that is about half of them, and a forest is hundreds of crowns.
    const crowns = TREE_CROWNS.map(c => { const g = merged(c.map(([r, x, y, z], i) => new THREE.SphereGeometry(r, i ? 7 : 8, i ? 5 : 6).translate(x, y, z)));
      const P = g.attributes.position.array, N = g.attributes.normal.array, pos = [], nrm = [];
      for (let t = 0; t < P.length; t += 9) if (!c.some(([r, x, y, z]) => [0, 3, 6].every(k => Math.hypot(P[t + k] - x, P[t + k + 1] - y, P[t + k + 2] - z) < r * 0.95))) for (let k = t; k < t + 9; k++) { pos.push(P[k]); nrm.push(N[k]); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      // crownFold: the way out from the crown's middle; how clear of the other puffs it stands (0 in a fold … 1)
      const mid = [1, 2, 3].map(a => c.reduce((n, q) => n + q[a] * q[0], 0) / c.reduce((n, q) => n + q[0], 0)), fold = [];
      for (let k = 0; k < pos.length; k += 3) { const near = c.map(([r, x, y, z]) => (Math.hypot(pos[k] - x, pos[k + 1] - y, pos[k + 2] - z) - r) / r).sort((a, b) => a - b)[1];   // ([0]: its own puff's)
        fold.push(pos[k] - mid[0], pos[k + 1] - mid[1], pos[k + 2] - mid[2], Math.max(0, Math.min(1, near / 0.45))); }
      g.setAttribute('crownFold', new THREE.Float32BufferAttribute(fold, 4)); return g; });
    part('trunk', trunk, sway, one, HULL, hullSway);
    crowns.forEach((c, i) => part('crown' + i, c, leaf, one, HULL, hullCrown));
    // felled: no sway, and only what is over the break (treeFall), from there up, its cut end pale
    part('trunkF', new THREE.CylinderGeometry(TRUNK_R * 0.88, BREAK_R, TREE_H - STUMP_H, 10).translate(0, (TREE_H - STUMP_H) / 2, 0), [mat(TREE_BARK), mat(TREE_BARK), mat(TREE_CUT)], one, HULL);
    crowns.forEach((c, i) => part('crownF' + i, c.clone().translate(0, -STUMP_H, 0), leafF, one, HULL, hullFell));
    for (const k of ['trunkF', 'crownF0', 'crownF1', 'crownF2']) feat[k].mesh.userData.moves = true;
    // (the stump: the same trunk under the break, a pale cut top)
    const low = spun([...TRUNK_FOOT, [BREAK_R, STUMP_H]], 10), top = new THREE.CircleGeometry(BREAK_R, 10).rotateX(-Math.PI / 2).translate(0, STUMP_H, 0), stump = merged([low, top]), nLow = low.index.count;
    stump.addGroup(0, nLow, 0); stump.addGroup(nLow, top.index.count, 1);
    part('stump', stump, [mat(TREE_BARK), mat(TREE_CUT)], one, HULL);
    // a trunk being cut (drawTreeCut's pale cut): the trunk itself with a notch in to a waist at the break, three depths
    const bare = swaying(new THREE.MeshLambertMaterial({ color: new THREE.Color(TREE_CUT) })), bk = new THREE.Color(TREE_BARK); bare.color.r /= bk.r; bare.color.g /= bk.g; bare.color.b /= bk.b;   // (over the bark's colour per tree)
    [[0.75, 0.022], [0.55, 0.034], [0.38, 0.045]].forEach(([w, d], i) => {
      const up = spun([[BREAK_R, STUMP_H + d], [TRUNK_R * 0.88, TREE_H]], 10), dn = spun([...TRUNK_FOOT, [BREAK_R, STUMP_H - d]], 10), cut = spun([[BREAK_R, STUMP_H - d], [BREAK_R * w, STUMP_H], [BREAK_R, STUMP_H + d]], 10);
      const g = merged([dn, up, cut]), n = dn.index.count + up.index.count; g.addGroup(0, n, 0); g.addGroup(n, cut.index.count, 1);
      part('notch' + i, g, [sway, bare], one, HULL, hullSway); });
    // Ore boulders: a low-poly spun profile, flat-shaded; colored per instance.
    const rock = new THREE.LatheGeometry([[0, 0], [0.95, 0], [1.02, 0.35], [0.82, 0.74], [0.4, 0.98], [0, 1]].map(([a, b]) => new THREE.Vector2(a, b)), 7).toNonIndexed();
    rock.computeVertexNormals();
    const rs = new THREE.Vector3(0.12, 0.25, 0.12);
    part('gold', rock, new THREE.MeshPhongMaterial({ color: '#ffffff', shininess: 70, specular: '#fff3b0', flatShading: true }), rs, HULL);
    part('stone', rock, new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), rs, HULL);
    // Berry bushes: leaf puffs in one green (the art's lighter greens were its
    // highlights; the light makes those here) and red berries.
    part('puff', new THREE.SphereGeometry(1, 10, 7), new THREE.MeshLambertMaterial({ color: '#337a22' }), new THREE.Vector3(0.12, 0.12, 0.12), HULL);
    part('berry', new THREE.SphereGeometry(1, 8, 6), new THREE.MeshLambertMaterial({ color: '#cc3344' }), new THREE.Vector3(0.057, 0.057, 0.057), HULL * 0.6);
    // Gold glints: the art's four-point sparkle stars, facing the camera.
    const cv = document.createElement('canvas'); cv.width = cv.height = 32;
    const c = cv.getContext('2d'), r = 15, q = r * 0.28;
    c.fillStyle = '#fff8dc'; c.strokeStyle = 'rgba(120,80,0,0.5)'; c.lineWidth = 1.5; c.beginPath();
    c.moveTo(16, 16 - r); c.lineTo(16 + q, 16 - q); c.lineTo(16 + r, 16); c.lineTo(16 + q, 16 + q);
    c.lineTo(16, 16 + r); c.lineTo(16 - q, 16 + q); c.lineTo(16 - r, 16); c.lineTo(16 - q, 16 - q); c.closePath(); c.fill(); c.stroke();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    part('glint', new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.3 }), null);
    // Contact shadows as the 2D art draws them: a flat, crisp-edged dark oval
    // on the ground under each tree, boulder, bush (shadow) and unit (shadowU,
    // refilled every frame).
    const sc = document.createElement('canvas'); sc.width = sc.height = 64;
    const sx = sc.getContext('2d');
    sx.fillStyle = SHADOW_FILL; sx.beginPath(); sx.arc(32, 32, 30, 0, 2 * Math.PI); sx.fill();
    // (one darkening a pixel: where ovals overlap — a forest's, a crowd's — they don't pile up; its own stencil bit, and
    // only where the oval is: alphaTest)
    const stex = new THREE.CanvasTexture(sc), smat = new THREE.MeshBasicMaterial({ map: stex, transparent: true, depthWrite: false, alphaTest: 0.05,
      stencilWrite: true, stencilRef: 4, stencilFuncMask: 4, stencilWriteMask: 4, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
    const sgeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    part('shadow', sgeo, smat, null); part('shadowU', sgeo, smat, null); part('shadowF', sgeo, smat, null);   // (F: a felled tree's, laid each frame)
    part('shadowP', sgeo, smat, null);   // (P: a shot's in flight, updateArrows)
    // Arrows (drawProjectiles): a tan 20px shaft behind a steel head, built
    // along +y with the tip at the origin; fletched archer arrows add two
    // crossed team-color vanes at the tail.
    const L = 20 / PX, thin = new THREE.Vector3(1, 1, 1); // (bigger than the 2D art's 14px: thinner reads as nothing at a 3D distance)
    part('shaft', new THREE.CylinderGeometry(0.017, 0.017, L, 6).translate(0, -L / 2, 0), new THREE.MeshLambertMaterial({ color: ARROW_SHAFT }), thin, 0.008);
    part('head', leafGeo(ARROW_ART.head, 0.9, L / ARROW_ART.len * PX / UNIT_SCALE).translate(0, -L, 0), new THREE.MeshLambertMaterial({ color: '#dde3ea' }), thin, 0.008);
    const vane = new THREE.BufferGeometry(), k = L / ARROW_ART.len, V = [];
    for (let i = 0; i < 4; i++) { const c = Math.cos(i * Math.PI / 2), s = Math.sin(i * Math.PI / 2), q = ARROW_ART.vane.map(([v, u]) => [v * k * c, (u - ARROW_ART.len) * k, v * k * s]); V.push(...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3]); }
    vane.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); vane.computeVertexNormals();
    part('vane', vane, new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide }), null);
    // the air an arrow parts: a faint streak back from its nock (its matrix: the arrow's)
    part('streak', new THREE.CylinderGeometry(0.006, 0.014, 0.42, 5).translate(0, -L - 0.21, 0), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.32, depthWrite: false }), null);
    // (their equal corners shared, the crowns' most of all — each triangle brought its own: a forest and its outlines were
    // most of the corners in the picture)
    for (const g of new Set(Object.values(feat).flatMap(f => f.hull ? [f.mesh.geometry, f.hull.geometry] : [f.mesh.geometry]))) shareVerts(g);
  }
  let putTile = -1; // the map tile (y·MAP + x) the next put() belongs to: a click on the instance picks that tile
  let _m, _q, _q2, _p, _s, _c, _c2, _e, _e2, FALL_AXIS; // scratch, made once THREE has loaded (initFeatures)
  function put(name, x, y, z, sx, sy, sz, rotY = 0, color){
    const f = feat[name];
    if (!room(f)) return;
    f.mesh.setMatrixAt(f.n, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, rotY, 0)), _s.set(sx, sy, sz)));
    if (color) f.mesh.setColorAt(f.n, _c.set(color));
    f.tiles[f.n++] = putTile;
  }
  // (tileHash: render-terrain — the per-tile variety is shared with the 2D)
  // Rebuild every instance list from the map (fog: explored tiles, like the ground) — only the tiles the camera can
  // see, give or take a margin: instanced meshes aren't culled per instance, and the RANGE square around the eye held
  // ~6x more trees than the view (behind and beside the camera), ~45% of a battle frame's triangles. A turn or zoom
  // re-lists at once (viewTurned), so nothing pops in at the edges.
  const _fFr = { fr: null, m: null, s: null }, featView = { pos: null, dir: null, fov: 0 };
  // (all: whatever the camera sees — the lab's one tree, listed before its camera is set)
  function refreshFeatures(all = false){
    for (const k in feat) feat[k].n = 0;
    fallers = []; glints = [];
    if (!_fFr.fr) { _fFr.fr = new THREE.Frustum(); _fFr.m = new THREE.Matrix4(); _fFr.s = new THREE.Sphere(new THREE.Vector3(), 2.5); }
    setSight(_fFr.fr, _fFr.m); featView.b = pair && camB.position.clone();
    featView.pos = camera.position.clone(); featView.dir = camera.getWorldDirection(new THREE.Vector3()); featView.fov = camera.fov;
    for (let y = Math.max(0, Math.floor(LAND.y0) - 4); y < Math.min(MAP, LAND.y1 + 4); y++) for (let x = Math.max(0, Math.floor(LAND.x0) - 4); x < Math.min(MAP, LAND.x1 + 4); x++) {
      const t = seenTile(x, y);   // (in the fog: as last seen)
      if (!t.res || t.res <= 0 || !(fog[y] && fog[y][x])) continue;
      _fFr.s.center.set(x + 0.5, elevAny ? 0.8 + groundH(x + 0.5, y + 0.5) - camLift : 0.8, y + 0.5); if (!all && !sees(_fFr.fr, _fFr.s)) continue; // (radius 2.5: a crown's reach, plus the margin a turn eats before the re-list)
      const wx = x + 0.5, wz = y + 0.5; putTile = y * MAP + x;
      if (t.t === TERRAIN.FOREST) {
        const k = treeSize(x, y); // the art's per-tree size noise (render-terrain)
        const shade = (r, x0 = wx, z0 = wz) => put('shadow', x0, 0.006, z0, 2 * r, 1, 2 * r);
        // each tree its own: crown shape, turn, proportions, shade, a nudge off the grid
        const h = n => tileHash(x, y, n), tx = wx + (h(1) - 0.5) * 0.2, tz = wz + (h(2) - 0.5) * 0.2, rot = h(3) * 6.283, kw = k * (0.9 + h(4) * 0.2), kh = k * (0.9 + h(5) * 0.22);
        if (t.res > 60) {
          shade(0.36 * CROWN_K * kw, tx, tz);
          put(t.res < 100 ? 'notch' + Math.min(2, Math.floor(treeCut(t.res) * 3)) : 'trunk', tx, 0, tz, kw, kh, kw, rot, _c2.set(TREE_BARK).multiplyScalar(0.9 + h(6) * 0.2).getHex());
          put('crown' + Math.floor(h(7) * 3), tx, 0, tz, kw, kh, kw, rot, treeGreen(treeShade(x, y)));
          continue;
        }
        // drawTreeEntity: at 60 the tree is cut (its fall clock: treeFellAt)
        // — a stump, the tree falling or lying
        // beside it while wood remains above 20, then just the stump.
        const key = x + ',' + y;
        put('stump', tx, 0, tz, kw, kh, kw, rot); shade(0.14 * k, tx, tz);
        const falling = tick - treeFellAt(key) < FELL_TICKS;
        if (falling || t.res > 20) fallers.push({ ti: putTile, wx: tx, wz: tz, k, kw, kh, rot, key, crown: Math.floor(h(7) * 3), col: treeGreen(treeShade(x, y)) });
      } else if (t.t === TERRAIN.GOLD || t.t === TERRAIN.STONE) {
        // A main boulder with two smaller ones tucked in behind it (the art's
        // cluster), all worn lower together as it is mined. Per tile: the whole
        // deposit 0.85–1.1×, each boulder ±10%, and the small ones at random
        // angles round it, at a distance from the actual sizes so none touch.
        const gold = t.t === TERRAIN.GOLD, p = Math.min(1, t.res / (gold ? 800 : 350)), k = 0.25 + 0.75 * p, w = 0.8 + 0.2 * p;
        const r = n => tileHash(x, y, n), size = 0.85 + 0.25 * r(20); // a narrower range, so the bulkier boulders stay near their tile
        const cols = gold ? ['#e8b90f', '#d1a017', '#c99815'] : ['#9d9d9d', '#8c8c8c', '#95958f'];
        const B = [[0.19, 0.32, 1.08, 0.94], [0.11, 0.2, 0.94, 1.06], [0.1, 0.18, 1, 0.92]]; // [half, height, x-, z-stretch]: fat and squat
        const V = B.map((_, i) => size * (0.9 + r(4 + i * 5) * 0.2));                       // each boulder's scale
        const R = B.map(([half, , sx, sz], i) => half * Math.max(sx, sz) * w * V[i] * 1.02); // its footprint radius (lathe bulge 1.02)
        B.forEach(([half, h, sx, sz], i) => {
          const vw = V[i];
          let bx = wx, bz = wz;
          if (i) { // anywhere round the main boulder; the second at least ~70° from the first so the two never touch
            const a1 = r(31) * 2 * Math.PI, a = i === 1 ? a1 : a1 + 1.2 + r(32) * (2 * Math.PI - 2.4), d = R[0] + R[i] + 0.03 + r(33 + i) * 0.05;
            bx += d * Math.cos(a); bz += d * Math.sin(a);
          }
          const hh = h * k * size * (0.9 + r(3 + i * 5) * 0.2);
          put(gold ? 'gold' : 'stone', bx, 0, bz, half * sx * w * vw, hh, half * sz * w * vw, i * 0.7 + r(5 + i * 5) * 6.283, cols[i]);
          put('shadow', bx, 0.006, bz, 3.4 * R[i], 1, 3.4 * R[i]); // reaching out past the rock's foot
          if (gold) for (const [u, v] of i === 0 ? [[0.3, -0.2], [-0.35, 0.3]] : [[0.1, 0.1]])
            glints.push({ x: bx + u * half * vw, y: hh * 1.02, z: bz + v * half * vw, size: (i === 0 ? 0.12 : 0.08) * size, phase: (x * 13 + y * 7 + glints.length * 2.3) % 6.28 });
        });
      } else if (t.t === TERRAIN.BERRIES) {
        // A low round mound of leaf puffs, stripped in two steps; berries on
        // the leaves, picked one by one (seeded per tile, like the art).
        const p = Math.min(1, t.res / 125), seed = x * 7 + y * 13;
        put('shadow', wx, 0.006, wz, 0.62, 1, 0.62);
        let puffs = [[-7, 0, 5.5, 0], [7, 0, 5, 0], [0, 0.07, 6.5, 0], [0, -0.1, 5.5, 0], [-3.5, 0, 5, 1], [4, -0.04, 4.5, 1], [0, 0, 4.5, 2]];
        if (p <= 0.33) puffs = puffs.slice(0, 4); else if (p <= 0.66) puffs = puffs.slice(0, 6);
        const P = puffs.map(([sxPx, depth, rPx, tier]) => {
          const r = rPx / PX, px = wx + sxPx / PX * SCREEN_X[0] + depth * Math.SQRT1_2, pz = wz + sxPx / PX * SCREEN_X[1] + depth * Math.SQRT1_2, py = r * 0.8 + tier * 0.085;
          put('puff', px, py, pz, r, r, r);
          return [px, py, pz, r];
        });
        for (let i = 0, n = Math.round(12 * p); i < n; i++) {
          const [bx, by, bz, r] = P[(seed + i * 5) % P.length], a = (seed + i) * 2.39996, up = 0.15 + 0.5 * (((seed + i * 3) % 4) / 4), h = Math.sqrt(1 - up * up), br = 2.6 / PX;
          put('berry', bx + Math.cos(a) * h * r, by + up * r, bz + Math.sin(a) * h * r, br, br, br);
        }
      }
    }
    putTile = -1;
    for (const k in feat) { const f = feat[k]; f.mesh.count = f.n; if (f.hull) f.hull.count = f.n; sendInst(f.mesh, f.n); }
  }
  // Has the camera turned, zoomed or slid enough since the last list that the margin might show its edge?
  function viewTurned(){
    if (!featView.dir || pair && (!featView.b || camB.position.distanceToSquared(featView.b) > 2.25)) return true;
    return camera.getWorldDirection(_fFr.d || (_fFr.d = new THREE.Vector3())).dot(featView.dir) < 0.985   // ~10°
      || camera.position.distanceToSquared(featView.pos) > 2.25 || Math.abs(camera.fov - featView.fov) > 3;
  }
  // Villagers felling near the camera: the blow lands as their swing wraps — chips, leaves, and the tree shakes (treeBlows,
  // render-units; a felled one's blows: updateVillager3D).
  // (the 8 shaken: the nearest the camera, the one followed first — in entity order a busy woodline's first 8 took
  // them and the rest, the player's own included, chopped trees that never stirred; chips for every one in range)
  const lastPh = new Map(), chips = [], _blown = [];
  function updateTreeHits(){
    for (const e of entities) {
      if (e.type !== 'unit' || e.utype !== 'villager' || e.task !== 'chop' || e.path.length || !(e.gatherX >= 0) || e.carrying >= e.carryMax || map[e.gatherY][e.gatherX].res <= 60) continue;   // (full: done chopping)
      if (atD2(e.x, e.y) > 400 || !atGatherTile(e, e.gatherX, e.gatherY)) continue;
      const kind = hasUpgrade(e.team, 'bow_saw') ? 'saw' : 'chop', ph = workPhase(e, kind), last = lastPh.get(e.id); lastPh.set(e.id, ph);
      if (!(ph < last)) continue;
      treeBlow(e, kind); if (kind === 'saw') continue;
      const tx = e.gatherX + 0.5, tz = e.gatherY + 0.5, ang = Math.atan2(tz - (e.y + 0.5), tx - (e.x + 0.5));
      chipBurst(tx - Math.cos(ang) * 0.12, CHIP_AT, tz - Math.sin(ang) * 0.12, ang);
    }
    const H = treeHits.value, B = _blown; B.length = 0;
    for (const [key, b] of treeBlows) { const age = treeBlowAge(key); if (age > 2) { treeBlows.delete(key); continue; }
      const [x, y] = key.split(',').map(Number); B.push([b.by === followId ? -1 : atD2(x, y), y * MAP + x, x, y, age, b.ang]); }
    B.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (let n = 0; n < 8; n++) { const b = B[n]; if (b) H[n].set(b[2] + 0.5, b[3] + 0.5, b[4], b[5]); else H[n].set(1e6, 1e6, 9, 0); }
  }
  // Short-lived bits (chips, smoke, dust) are one instanced mesh a kind, not a mesh each. Each is plain data (p, s,
  // col, and a rotation or an opacity), written to its instance every frame (bitsDraw).
  function bitsMesh(geo, m, cap, alpha){
    geo = geo.clone(); if (alpha) { geo.setAttribute('iAlpha', new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
      m.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float iAlpha; varying float vBitA;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBitA = iAlpha;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vBitA;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vBitA;'); };
      m.customProgramCacheKey = () => 'bits-alpha'; }
    const mesh = new THREE.InstancedMesh(geo, m, cap); mesh.setColorAt(0, new THREE.Color()); mesh.count = 0; mesh.frustumCulled = false; scene.add(mesh);
    return mesh;
  }
  let chipMesh = null, hazeMesh = null, _bitQ = null, _bitE, _bitM, _bitS;   // (made at the first frame, before there is a bit to draw: their shaders ready)
  // Send the live part of an instance pool to the GPU: its first n items, nothing when empty. Flagged whole, every pool
  // (FEAT_CAP slots: arrows, felled trees, chips, shadows…) went up every frame — ~2.8MB a frame for a few live ones.
  // (one range, reset each time: a pool not drawn for a while must not pile up ranges)
  function sendFirst(attr, n){ if (!attr || n <= 0) return; attr.clearUpdateRanges(); attr.addUpdateRange(0, n * attr.itemSize); attr.needsUpdate = true; }
  function sendInst(mesh, n){ sendFirst(mesh.instanceMatrix, n); sendFirst(mesh.instanceColor, n); }
  function bitsDraw(mesh, list){
    if (!_bitQ) { _bitQ = new THREE.Quaternion(); _bitE = new THREE.Euler(); _bitM = new THREE.Matrix4(); _bitS = new THREE.Vector3(); }
    const n = Math.min(list.length, mesh.instanceMatrix.count), A = mesh.geometry.attributes.iAlpha;
    for (let i = 0; i < n; i++) { const b = list[i];
      mesh.setMatrixAt(i, _bitM.compose(b.p, b.rx != null ? _bitQ.setFromEuler(_bitE.set(b.rx, b.ry || 0, b.rz)) : _bitQ.identity(), b.s.isVector3 ? b.s : _bitS.setScalar(b.s)));
      mesh.setColorAt(i, b.col); if (A) A.array[i] = b.a; }
    mesh.count = n; sendInst(mesh, n); sendFirst(A, n);
  }
  const bitCols = new Map(), bitCol = c => { let k = bitCols.get(c); if (!k) bitCols.set(c, k = new THREE.Color(c)); return k; };
  // Wood chips off the bark where the axe bites (CHIP_AT: the blow's height), thrown out to either side and up — not
  // straight back at the chopper, past the eye — falling and fading. Cosmetic (Math.random: never the sim).
  const CHIP_AT = TREE_STUMP_H;
  // A felled tree strikes the ground: dust rolls out all round its crown, leaves are shaken off it (as the 2D's drawFellDust)
  let fallWas = 0;
  function fellBurst(x, z, k){
    if (!seenAt(x, z)) return;
    for (let i = 0; i < 16; i++) { const a = (i + Math.random()) * Math.PI / 8, d = (0.32 + 0.2 * Math.random()) * k; puffBurst(x + Math.cos(a) * d, 0.05, z + Math.sin(a) * d, 1, '#dcc8a0', 0.05 + 0.04 * Math.random()); }
    for (let i = 0; i < 10; i++) { const a = i * 2.4, sp = 0.35 + Math.random() * 0.4;
      chips.push({ p: new THREE.Vector3(x + Math.cos(a) * 0.3 * k, 0.65 * k, z + Math.sin(a) * 0.3 * k), s: new THREE.Vector3(0.075, 0.01, 0.045), col: bitCol('#a9dc6a'), rx: 0, rz: 0, v: new THREE.Vector3(Math.cos(a) * sp, 0.9 + Math.random() * 0.5, Math.sin(a) * sp), age: 0 }); }
  }
  function chipBurst(x, y, z, ang){
    if (!seenAt(x, z)) return;
    for (let i = 0; i < 9; i++) {
      const sp = 0.45 + Math.random() * 0.5, a2 = ang + Math.PI + (i % 2 ? 1 : -1) * (1.15 + Math.random() * 0.7), big = 1 + Math.random() * 0.5;   // (out to the sides: from its own eyes they flick past, not into the lens)
      chips.push({ p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(0.018 * big, 0.01 * big, 0.024 * big), col: bitCol(i % 2 ? '#d8b98a' : '#b88a52'), rx: 0, rz: 0, v: new THREE.Vector3(Math.cos(a2) * sp, 0.6 + Math.random() * 0.5, Math.sin(a2) * sp), age: 0 });
    }
  }
  function updateChips(dt){
    for (let i = chips.length - 1; i >= 0; i--) {
      const c = chips[i]; c.age += dt; c.v.y -= 3.4 * dt; c.p.addScaledVector(c.v, dt); c.rx += dt * 12; c.rz += dt * 9;
      if (c.p.y < 0.007) { c.p.y = 0.007; c.v.set(0, 0, 0); }
      if (c.age > 1.5) chips.splice(i, 1);
    }
    bitsDraw(chipMesh = chipMesh || bitsMesh(unitBox, new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), 400), chips);
  }
  // Score popups for the villager you steer: "+1 wood" off each stroke that lands, "+10 wood" off the camp when the load
  // is banked — rising and fading, read from its load as the sim counts it. Viewer-only.
  const popups = [], popTex = new Map(), POP_COL = { wood: '#f3c27a', food: '#f7e27c', gold: '#ffd84a', stone: '#e2e2e2' };
  let popLast = null;
  function popTexture(txt, col){
    let t = popTex.get(txt + col); if (t) return t;
    const cv = document.createElement('canvas'); cv.width = 320; cv.height = 112; const x = cv.getContext('2d');
    x.font = '700 64px Cinzel, Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    x.lineWidth = 12; x.strokeStyle = 'rgba(40,24,8,0.9)'; x.strokeText(txt, 160, 58); x.fillStyle = col; x.fillText(txt, 160, 58);
    t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; popTex.set(txt + col, t); return t;
  }
  function popup(x, y, z, txt, col, big){
    // (no fog: the patched fog-of-war chunk reads a sprite's position wrong)
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: popTexture(txt, col), transparent: true, depthTest: false, depthWrite: false, fog: false }));
    const w = big ? 0.95 : 0.6; m.scale.set(w, w * 112 / 320, 1); m.position.set(x, y, z); m.renderOrder = 20; scene.add(m);
    popups.push({ m, age: 0, life: big ? 1.7 : 1.1 });
  }
  function updatePopups(dt){
    const e = followId != null ? entitiesById.get(followId) : null;
    if (e && e.utype === 'villager' && e.possessed) {
      const c = e.carrying || 0, name = e.carryType || (popLast && popLast.type);
      if (popLast && popLast.id === e.id) {
        const src = e.gatherX >= 0 ? { x: e.gatherX, y: e.gatherY } : e.target && entitiesById.get(e.target) || null;   // (a tile, or a carcass being butchered)
        if (c > popLast.c && src) {   // (through its own eyes the tree is at the lens: the score rises just ahead of the view instead)
          let at = [src.x + 0.5, 0.8, src.y + 0.5];
          if (eyeView()) { const d = camera.getWorldDirection(new THREE.Vector3()); at = camera.position.clone().addScaledVector(d, 0.9).add(new THREE.Vector3(0, 0.12, 0)).toArray(); }
          popup(...at, '+' + (c - popLast.c) + ' ' + name, POP_COL[name] || '#fff'); }
        else if (c === 0 && popLast.c > 0 && popLast.type) { let best = null, bd = 1.8;   // (banked: off the drop it went into)
          for (const b of entities) if (b.type === 'building' && b.team === e.team && b.complete && dropAccepts(b, popLast.type)) { const d = edgeDistToBuilding(e.x, e.y, b); if (d < bd) { bd = d; best = b; } }
          if (best) { const bc = centerOf(best), eye = eyeView(), d = camera.getWorldDirection(new THREE.Vector3()), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
            // banked by hand ('deposit': no return trip, so no throw of its own) — the load thrown onto the pile from where
            // the arms held it, as an automatic drop-off throws it
            const o = loadModel(carriedLoad({ ...e, carrying: popLast.c, carryType: popLast.type })); scene.add(o);
            const a0 = eye ? camera.position.clone().addScaledVector(d, 0.5).addScaledVector(up, 0.1).toArray() : [e.x + 0.5, 0.7, e.y + 0.5];
            flying.push({ obj: o, age: 0, dur: 0.6, h: eye ? 0.1 : 0.35, yaw: -Math.atan2(bc.y - e.y - 0.5, bc.x - e.x - 0.5), a: a0, b: [bc.x, 0.22, bc.y] });
            const at = eye ? camera.position.clone().addScaledVector(d, 1.1).addScaledVector(up, 0.12).toArray() : [bc.x, 1.2, bc.y];   // (seen from its eyes: ahead of the view)
            popup(...at, '+' + popLast.c + ' ' + popLast.type, POP_COL[popLast.type] || '#fff', true); } }
      }
      popLast = { id: e.id, c, type: e.carryType || (popLast && popLast.type) };
    } else popLast = null;
    for (let i = popups.length - 1; i >= 0; i--) { const p = popups[i]; p.age += dt; const u = p.age / p.life;
      p.m.position.y += dt * 0.45; p.m.material.opacity = u < 0.15 ? u / 0.15 : 1 - Math.max(0, (u - 0.5) / 0.5);
      if (u >= 1) { scene.remove(p.m); p.m.material.dispose(); popups.splice(i, 1); } }
  }
  // Per frame: the wind clock, falling / fallen trees, twinkling glints.
  function animateFeatures(dt = 0){
    updatePopups(dt);
    wind.value = aTick;
    updateTreeHits(); updateChips(dt); updateFlyers(dt); updateSheaves(dt); foamDraw(); worldParticles();
    // A cut tree goes down over its stump toward screen-right (treeFall: the 2D's own).
    const fallNow = tick + simFrac(), step = Math.max(0, Math.min(T30(20), fallNow - fallWas)); fallWas = fallNow;
    const T = feat.trunkF, CF = [feat.crownF0, feat.crownF1, feat.crownF2], SF = feat.shadowF;
    // (all lying still and the list as last sent: nothing to redo — chopped trees lie for minutes, were rebuilt every frame)
    if (fallers !== fallSent || treeBlows.size && fallers.some(f => treeKnock(f.key))) { let moving = false; SF.n = 0;
    const dir = _e2 = _e2 || new THREE.Vector3(0, 1, 0).applyAxisAngle(FALL_AXIS, -Math.PI / 2); // the way it falls, on the ground
    T.n = 0; for (const C of CF) C.n = 0;
    for (const f of fallers) { const C = CF[f.crown]; if (!room(T, C)) break;
      const t = fallNow - treeFellAt(f.key), u = Math.max(0, Math.min(1, t / FELL_TICKS)), { down, turn, back, up } = treeFall(f.k, u), knock = u >= 1 ? treeKnock(f.key) : 0; if (!(u >= 1) || knock) moving = true;
      if (t >= FELL_TICKS * FELL_HIT && t - step < FELL_TICKS * FELL_HIT) fellBurst(f.wx + dir.x * 0.72 * f.k, f.wz + dir.z * 0.72 * f.k, f.k);
      _m.compose(_p.set(f.wx - dir.x * back, STUMP_H * f.kh + up, f.wz - dir.z * back), _q.setFromAxisAngle(FALL_AXIS, knock - turn).multiply(_q2.setFromAxisAngle(_s.set(0, 1, 0), f.rot)), _s.set(f.kw, f.kh, f.kw));
      T.tiles[T.n] = C.tiles[C.n] = f.ti; T.mesh.setMatrixAt(T.n++, _m); C.mesh.setColorAt(C.n, _c.set(f.col)); C.mesh.setMatrixAt(C.n++, _m);
      // its shadow, as the 2D's (felledTreeShadow: along the fall, from the stump)
      for (const [a, along, across] of felledTreeShadow(f.k, down)) { if (!room(SF)) break;
        _m.compose(_p.set(f.wx + dir.x * a, 0.006, f.wz + dir.z * a), _q.setFromAxisAngle(_s.set(0, 1, 0), Math.atan2(-dir.z, dir.x)), _s.set(2 * along, 1, 2 * across)); SF.mesh.setMatrixAt(SF.n++, _m); }
    }
    for (const f of [T, ...CF]) { f.mesh.count = f.n; f.hull.count = f.n; sendInst(f.mesh, f.n); }
    SF.mesh.count = SF.n; sendInst(SF.mesh, SF.n); fallSent = moving ? null : fallers; }
    // Glints face the camera and twinkle: each swells and fades on its own phase.
    const G = feat.glint, face = _q.setFromAxisAngle(_p.set(0, 1, 0), Math.atan2(-Math.cos(yaw), -Math.sin(yaw)));
    G.n = 0;
    for (const g of glints) {
      const tw = Math.max(0, Math.sin(aTick * 0.05 + g.phase)) ** 3;
      if (tw < 0.05) continue;
      G.mesh.setMatrixAt(G.n++, _m.compose(_p.set(g.x, g.y, g.z), face, _s.set(g.size * tw, g.size * tw, 1)));
    }
    G.mesh.count = G.n; sendInst(G.mesh, G.n);
  }

  // Shots in flight, on drawProjectiles' path (render-fx projEnds/projAt: where each is loosed from and lands, its parabola), each
  // pointed along its true 3D flight line. The sim steps them 20 times a second; between steps each is carried on along
  // its path (never past its aim point) so a fast arrow glides instead of hopping. Arrows fly flat here (ARROW_ARC:
  // render-units — the bow's aim is shared with the 2D); a trebuchet's stone is lobbed as the 2D's.
  let arrowTick = -1, arrowT0 = 0, _d, P3 = null;
  const _pa = {};
  const stones = new Map();   // projectile id → a trebuchet stone's model
  // a stone: an icosahedron the sling stone's size, its corners pushed in and out (8 shapes, by its shot), flat faces,
  // outlined; made once a shape, copied a shot
  const rocks = [];
  function stoneModel(id){
    const k = id % 8; if (rocks[k]) return rocks[k].clone();
    const geo = new THREE.IcosahedronGeometry(1, 0), P = geo.attributes.position;
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), h = Math.abs(Math.round(x * 7 + y * 13 + z * 17 + k * 29)) % 7, f = 0.8 + h * 0.05;
      P.setXYZ(i, x * f, y * f * 0.9, z * f); }   // (a corner's copies hash alike: they move together, the faces stay shut)
    geo.computeVertexNormals();
    const g = new THREE.Group(), m = new THREE.Mesh(geo, mat('#8f8a80')); m.scale.setScalar(ar(TREB_STONE, TREB_K)); m.userData.hullGeo = geo; m.userData.hullRound = true; g.add(m); addHulls(g);
    return (rocks[k] = g).clone();
  }
  function updateArrows(now){
    if (tick !== arrowTick) { arrowTick = tick; arrowT0 = now; }
    P3 = P3 || { flat: false, heading: worldFacing, hk: HPX / PX, arc: ARROW_ARC, pitch: ARROW_PITCH };
    const ahead = Math.min(1, (now - arrowT0) / (1000 / TPS)) * PROJECTILE_TILES_PER_TICK;
    const S = feat.shaft, Hd = feat.head, V = feat.vane, SP = feat.shadowP, TR = feat.streak, dir = _d = _d || new THREE.Vector3(), o = _pa;
    S.n = Hd.n = V.n = SP.n = TR.n = 0;
    for (const p of projectiles) {
      if (!projVisible(p) || !room(S, Hd, V, SP, TR)) continue;
      const prog = projProg(p, ahead); projAt(p, prog, P3, o);
      const x = o.x, y = o.y, h = o.h / HPX;
      // its shadow: thrown along the light by its height (projShadowAt, the 2D's); higher, smaller
      const sg = projShadowAt(o), fade = Math.max(0.45, 1 - o.h / 400), stone = isStoneShot(p);
      if (stone) put('shadowP', sg[0] + 0.5, 0.008, sg[1] + 0.5, 0.36 * fade, 1, 0.3 * fade);
      else put('shadowP', sg[0] + 0.5, 0.008, sg[1] + 0.5, 0.4 * fade, 1, 0.07, -Math.atan2(o.gy, o.gx));
      // Flight tangent: the ground run over the whole flight, and d(height)/d(progress).
      dir.set(o.gx, o.dh / HPX, o.gy).normalize();
      if (stone) { // a trebuchet's stone, tumbling end over end the way it flies
        let st = stones.get(p.id);
        if (!st) { st = stoneModel(p.id); scene.add(st); stones.set(p.id, st); }
        st.position.set(x + 0.5, h, y + 0.5); st.rotation.set(0, -Math.atan2(o.gy, o.gx), -prog * p.totalDist * 2.5, 'YXZ'); st.userData.seen = arrowTick; continue; }
      _m.compose(_p.set(x + 0.5, h, y + 0.5), _q.setFromUnitVectors(_s.set(0, 1, 0), dir), _s.set(1, 1, 1));
      S.mesh.setMatrixAt(S.n++, _m); Hd.mesh.setMatrixAt(Hd.n++, _m);
      if (prog > 0.04) TR.mesh.setMatrixAt(TR.n++, _m);   // (the air it parts: once it's clear of the bow)
      const a = p.attackerSnap; // bare shafts until the archer's team has Fletching (tower/TC bolts fly bare)
      if (a && a.utype === 'archer' && hasUpgrade(a.team, 'fletching')) { V.mesh.setMatrixAt(V.n, _m); V.mesh.setColorAt(V.n++, _c.set(teamColorLight(a.team))); }
    }
    for (const [id, st] of stones) if (st.userData.seen !== arrowTick) { scene.remove(st); stones.delete(id); }   // (landed)
    // stuck arrows (stickArrow, js/core.js): the tip a little into what it hit, the shaft up and back along the flight;
    // on a unit they ride its drawn spot; fading, they sink and shrink away
    tendStuckArrows();
    for (const a of stuckArrows) {
      if (a.hidden || !room(S, V)) continue;
      const gx = Math.round(a.x), gy = Math.round(a.y), f = fog[gy] && fog[gy][gx];
      if (f === 2) a.seen = true;
      if (!f || (f === 1 && !a.seen)) continue;
      const hv = a.hostId != null ? villagers.get(a.hostId) || animals.get(a.hostId) : null;
      const x = hv ? hv.x + a.ox : a.x + 0.5, z = hv ? hv.z + a.oy : a.y + 0.5, k = a.alpha;
      const c = Math.cos(a.tilt); dir.set(a.dx * c, -Math.sin(a.tilt), a.dy * c);
      _m.compose(_p.set(x + dir.x * 0.03, a.h / HPX - (1 - k) * 0.12 + dir.y * 0.03, z + dir.z * 0.03), _q.setFromUnitVectors(_s.set(0, 1, 0), dir), _s.set(k, k, k));
      S.mesh.setMatrixAt(S.n++, _m);
      if (a.fl != null) { V.mesh.setMatrixAt(V.n, _m); V.mesh.setColorAt(V.n++, _c.set(teamColorLight(a.fl))); }
    }
    for (const f of [S, Hd, V, SP, TR]) {
      f.mesh.count = f.n; if (f.hull) f.hull.count = f.n;
      sendInst(f.mesh, f.n);
    }
  }

  // ---- Animals in 3D: sheep and bears (other units stay art billboards) ----
  // One model per animal for both views: the 2D draws project these (SHEEP, BEAR in render-units). Named pivots are
  // posed by animateAnimal. (ax/ah/ar: art px — x forward, y down from the anchor, feet at y = 5 — × UNIT_SCALE → local
  // x forward, y up, z across.)
  const ax = (x, k = 1) => x * UNIT_SCALE * k / PX, ah = (y, k = 1) => (5 - y) * UNIT_SCALE * k / HPX, ar = (r, k = 1) => r * UNIT_SCALE * k / PX;
  const blobGeos = new Map();
  function blob(parent, col, x, y, z, rx, ry = rx, rz = rx, res = null){ // an outlined ellipsoid; res: [around, up] fixed segments (else by POLY)
    const sw = res ? res[0] : segs(12), sh = res ? res[1] : segs(9);
    const gk = sw * 100 + sh; let geo = blobGeos.get(gk);                             // one shared unit sphere per resolution (never disposed)
    if (!geo) blobGeos.set(gk, geo = new THREE.SphereGeometry(1, sw, sh));
    const m = new THREE.Mesh(geo, typeof col === 'string' ? mat(col) : col);          // col: a colour, or a material (armor)
    m.position.set(x, y, z); m.scale.set(rx, ry, rz); m.userData.hullGeo = geo; parent.add(m); return m;
  }
  // Cartoon eyes set ON a head ellipsoid's surface along (fx, fy, fz), a
  // pair mirrored across z. pale: a white eye with a dark pupil (for a dark
  // face); else a dark eye. No outline on either.
  function eyes(parent, cx, cy, cz, rx, ry, rz, fx, fy, fz, size, pale){
    const n0 = parent.children.length;
    for (const s of [-1, 1]) {
      const d = new THREE.Vector3(fx / rx, fy / ry, s * fz / rz), t = 1 / d.length(); // ray from the centre to the surface
      const p = new THREE.Vector3(cx + fx * t, cy + fy * t, cz + s * fz * t), n = new THREE.Vector3(fx / rx / rx, fy / ry / ry, s * fz / rz / rz).normalize();
      blob(parent, pale ? '#f4efe2' : '#141414', p.x, p.y, p.z, size);
      if (pale) blob(parent, '#141414', p.x + n.x * size * 0.55, p.y + n.y * size * 0.55, p.z + n.z * size * 0.55, size * 0.6);
    }
    for (const o of parent.children.slice(n0)) { delete o.userData.hullGeo; o.name = o.name || 'eye'; } // eyes carry no outline (named: a dead animal's close, deathPose)
  }
  function pivot(parent, x, y, z, name){ const p = new THREE.Group(); p.position.set(x, y, z); p.name = name; parent.add(p); return p; }
  // The funny 2D sheep, in the round: a fleece of mixed puffs on a round
  // body, slim dark legs on hooves (under the body, so they move with it), a
  // big dark face with shiny eyes, floppy ears out to the sides, a wool
  // fringe, and a team bandana tied round the neck.
  function sheepModel(tc){
    const g = new THREE.Group(), body = pivot(g, 0, 0, 0, 'body'), wool = '#f2eddd', cy = 0.27;
    blob(body, wool, 0, cy, 0, 0.24, 0.17, 0.2).name = 'core'; // a fat round fleece
    for (let i = 0; i < 8; i++) { // a few fat puffs over the upper body (golden-angle spiral)
      const v = 1 - (i + 0.5) / 8 * 1.45, r = Math.sqrt(Math.max(0, 1 - v * v)), a = i * 2.39996;
      blob(body, wool, Math.cos(a) * r * 0.21, cy + v * 0.13, Math.sin(a) * r * 0.16, 0.1 + (i % 3) * 0.012).name = 'puff';
    }
    for (let i = 0; i < 12; i++) { // a ring of puffs standing out of the fleece — a scalloped edge, not a smooth ball
      const a = i / 12 * 2 * Math.PI + 0.26, up = i % 2 ? 0.05 : -0.01;
      blob(body, wool, Math.cos(a) * 0.235, cy + up, Math.sin(a) * 0.19, 0.07 + (i % 3) * 0.008).name = 'puff';
    }
    SHEEP.hips.forEach(([x, z], i) => { // (SHEEP, render-units: hung high inside the fleece, so the stride swings wide)
      const leg = pivot(body, x, SHEEP.hipY, z, 'leg' + i);
      pole(leg, SHEEP.legCol, [0, 0, 0], [0, -SHEEP.leg, 0], 0.02);
      blob(leg, SHEEP.hoof, 0, -SHEEP.leg - 0.01, 0, 0.026, 0.02, 0.024);
    });
    const neck = pivot(body, 0.2, cy + 0.03, 0, 'neck'), hx = 0.12, hy = 0.035; // a big cartoon head
    blob(neck, '#3f3b34', hx, hy, 0, 0.1, 0.115, 0.09);
    eyes(neck, hx, hy, 0, 0.1, 0.115, 0.09, 0.55, 0.35, 0.55, 0.027, true);
    for (const z of [-1, 1]) { const ear = blob(neck, '#4d4940', hx - 0.025, hy + 0.04, z * 0.105, 0.033, 0.015, 0.06); ear.rotation.x = z * -0.35; }
    // the fringe of wool on its head, in its owner's colour (white: gaia, nobody's yet) — 'band' (sheepBones plucks it with the fleece)
    blob(neck, tc === teamColor(GAIA_TEAM) ? wool : tc, hx - 0.01, hy + 0.11, 0, 0.058).name = 'band';
    return artSheep3D(g, tc);
  }
  // The 2D bear's cartoon mass in the round: a boulder body with a shoulder
  // hump and a lighter belly, chunky stub legs on dark paws (under the body,
  // so they rear and lunge with it), a big round head with a tan muzzle, a
  // big black nose, shiny eyes and round ears; the lower jaw hinges to maul.
  function bearModel(){
    const g = new THREE.Group(), body = pivot(g, 0, 0, 0, 'body'), fur = '#6b4a2c';
    // (BEAR in render-units: the same fat cartoon boulder on stubby legs the 2D art draws)
    blob(body, fur, -0.01, 0.38, 0, 0.42, 0.36, 0.33);
    blob(body, fur, -0.1, 0.6, 0, 0.23, 0.2, 0.22);             // shoulder hump
    blob(body, fur, -0.43, 0.4, 0, 0.065);                       // stub tail
    BEAR.hips.forEach(([x, z], i) => {
      const leg = pivot(body, x, BEAR.hipY, z, 'leg' + i);
      pole(leg, BEAR.legCol, [0, 0, 0], [0, -BEAR.leg + 0.01, 0], BEAR.legR);
      blob(leg, BEAR.paw, 0.015, -BEAR.leg, 0, 0.1, 0.032, 0.088);
    });
    const neck = pivot(body, 0.32, 0.46, 0, 'neck'), hx = 0.13, hy = 0.02, R = 0.2;
    blob(neck, fur, hx, hy, 0, R);
    blob(neck, '#c9a578', hx + 0.19, hy - 0.005, 0, 0.1, 0.065, 0.09);     // muzzle (as 2D)
    blob(neck, '#141414', hx + 0.285, hy + 0.025, 0, 0.04, 0.032, 0.045);  // big black nose
    eyes(neck, hx, hy, 0, R, R, R, 0.75, 0.45, 0.48, 0.022);
    for (const z of [-1, 1]) {
      blob(neck, fur, hx - 0.03, hy + 0.185, z * 0.13, 0.04, 0.066, 0.062); // round ears, cupped forward (as 2D)
      blob(neck, '#4a3018', hx - 0.005, hy + 0.185, z * 0.13, 0.012, 0.038, 0.036);
    }
    const jaw = pivot(neck, hx + 0.11, hy - 0.04, 0, 'jaw');
    blob(jaw, '#c9a578', 0.08, -0.01, 0, 0.085, 0.028, 0.065);               // tan lower jaw (as 2D)
    return artBear3D(g);
  }
  // One live mesh, laid again every frame from a creature's shape: its points, normals and colours, and its outline — the same
  // points pushed out along their normals (hn: another way for the outline alone), its own list of triangles (bare: left out of
  // it). mirror: the shape's points come as [x, y, h] (the sea's), so h goes up and the triangles are wound the other way.
  let liveMat = null;
  function liveBody(MAXV, mirror){
    const P = new Float32Array(MAXV * 3), N = new Float32Array(MAXV * 3), H = mirror ? N : new Float32Array(MAXV * 3), C = new Float32Array(MAXV * 3), I = new Uint16Array(MAXV * 6), HI = new Uint16Array(MAXV * 6), Y = mirror ? 2 : 1, Z = mirror ? 1 : 2;
    const live = b => { b.setUsage(THREE.DynamicDrawUsage); return b; }, at3 = A => live(new THREE.BufferAttribute(A, 3)), bp = at3(P), bn = at3(N), bh = mirror ? bn : at3(H), bc = at3(C), bi = live(new THREE.BufferAttribute(I, 1)), hi = live(new THREE.BufferAttribute(HI, 1));
    const geo = own(new THREE.BufferGeometry()), hgeo = own(new THREE.BufferGeometry()); geo.setAttribute('position', bp); geo.setAttribute('normal', bn); geo.setAttribute('color', bc); geo.setIndex(bi); hgeo.setAttribute('position', bp); hgeo.setAttribute('normal', bh); hgeo.setIndex(hi);
    liveMat = liveMat || new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const body = new THREE.Mesh(geo, liveMat), hull = new THREE.Mesh(hgeo, hullMat); body.frustumCulled = hull.frustumCulled = false; body.userData.live = hull.userData.live = true;
    let nv = 0, ni = 0, nh = 0; const cols = new Map(), colOf = c => cols.get(c) || cols.set(c, new THREE.Color(c)).get(c);
    const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
    const v = (p, n, c, hn = n) => { if (nv >= MAXV) return 0; const o = nv * 3; P[o] = p[0]; P[o + 1] = p[Y]; P[o + 2] = p[Z]; N[o] = n[0]; N[o + 1] = n[Y]; N[o + 2] = n[Z]; if (H !== N) { H[o] = hn[0]; H[o + 1] = hn[Y]; H[o + 2] = hn[Z]; } C[o] = c.r; C[o + 1] = c.g; C[o + 2] = c.b; return nv++; };
    const tri = (a, b, c) => { if (ni + 3 > I.length) return; if (mirror) { const t = b; b = c; c = t; } I[ni++] = a; I[ni++] = b; I[ni++] = c; if (!L.bare) { HI[nh++] = a; HI[nh++] = b; HI[nh++] = c; } };
    // the ink alone round a thin sheet's edge: pts along it, out: the way out of the sheet at each
    const edge = (pts, out) => { const c = colOf('#000000'), Z0 = [0, 0, 0], id = pts.map((p, i) => [v(p, Z0, c), v(p, Z0, c, out[i])]); for (let i = 0; i + 1 < id.length && nh + 12 <= HI.length; i++) { const [a, b] = id[i], [d, e] = id[i + 1]; for (const q of [a, b, d, d, b, e, a, d, b, b, d, e]) HI[nh++] = q; } };
    // a tube round stations { c, t (toward its start), n, z, ry, rz, arc }, R-sided, a point closing each end
    const tube = (st, R, col, colUnder) => { const c0 = colOf(col), c1 = colUnder && colOf(colUnder), base = nv;
      for (const q of st) for (let k = 0; k < R; k++) { const a = k / R * Math.PI * 2, co = Math.cos(a), si = Math.sin(a);
        v(add(add(q.c, q.n, co * q.ry), q.z, si * q.rz), norm(add([q.n[0] * co * q.rz, q.n[1] * co * q.rz, q.n[2] * co * q.rz], q.z, si * q.ry)), c1 && q.arc > 0 && -co > Math.cos(q.arc) ? c1 : c0); }
      for (let i = 0; i < st.length - 1; i++) for (let k = 0; k < R; k++) { const A = base + i * R + k, B = base + i * R + (k + 1) % R, D = A + R, E = B + R; tri(A, D, B); tri(B, D, E); }
      const f = st[0], l = st[st.length - 1], cf = v(f.c, f.t, c0), cl = v(l.c, [-l.t[0], -l.t[1], -l.t[2]], c0), lb = base + (st.length - 1) * R;
      for (let k = 0; k < R; k++) { tri(cf, base + k, base + (k + 1) % R); tri(cl, lb + (k + 1) % R, lb + k); } };
    // a flat shape with a little thickness, its rim's normals leaning outward (the outline grows round its edge)
    const slab = (col, pts, th = 0.022) => { const c = colOf(col), n = pts.length; let m = [0, 0, 0], nr = [0, 0, 0];
      for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; m = add(m, p, 1 / n); nr = add(nr, [(p[1] - q[1]) * (p[2] + q[2]), (p[2] - q[2]) * (p[0] + q[0]), (p[0] - q[0]) * (p[1] + q[1])]); }
      nr = norm(nr); const dn = [-nr[0], -nr[1], -nr[2]], ct = v(add(m, nr, th), nr, c), cb = v(add(m, nr, -th), dn, c), b0 = nv;
      for (const p of pts) { const r = norm(add(p, m, -1)); v(add(p, nr, th), norm(add(nr, r)), c); v(add(p, nr, -th), norm(add(dn, r)), c); }
      for (let i = 0; i < n; i++) { const t0 = b0 + 2 * i, t1 = b0 + 2 * ((i + 1) % n); tri(ct, t0, t1); tri(cb, t1 + 1, t0 + 1); tri(t0, t0 + 1, t1 + 1); tri(t0, t1 + 1, t1); } };
    const L = { bare: false, geo, body, hull, P, I, bp, get ni(){ return ni; }, add, cross, dot, norm, colOf, v, tri, edge, tube, slab,
      start(){ nv = ni = nh = 0; L.bare = false; }, done(){ geo.setDrawRange(0, ni); hgeo.setDrawRange(0, nh); for (const b of [bp, bn, bh, bc, bi, hi]) b.needsUpdate = true; } };
    return L;
  }
  // The land dragon (js/render-dragon.js owns its pose and shape — dragonAnim, dragonShape — and draws its 2D twin): that shape
  // wrapped in one live mesh. 'body' is turned by the stride's swing (P.yaw); 'flame', in it, stands at the mouth, +x the way the fire goes.
  const DRAGON3D = { hide: '#62725f', belly: '#cfcb9c', dark: '#3f4e40', jaw: '#4c5a4b', web: '#76856f', bone: '#36423a', horn: DRAGON_COL.horn, eye: DRAGON_COL.eye, ink: '#12160f', glow: DRAGON_COL.glow };
  // a wing's membrane: its triangles by their joints (dragonShape's) — the arm's web fanned from the elbow, the last finger, round
  // its scooped edge to the flank and the shoulder; then the hand's panels, each four facets round its middle — each laid as a
  // grid of small ones, for at rest it is wrapped round the body and a flat facet would cut through the hide
  const WING_TRIS = (() => { const n = DRAGON_WING.LK.length, edge = ['W', 'F' + (n - 1), ...Array.from({ length: DRAGON_WING.WEB }, (_, k) => 'R' + k), 'B', 'S'];
    return [...edge.slice(1).map((k, i) => ['E', edge[i], k]), ...Array.from({ length: n - 1 }, (_, k) => { const a = 'F' + k, m = 'M' + k, b = 'F' + (k + 1), c = 'C' + k; return [['W', a, c], [a, m, c], [m, b, c], [b, 'W', c]]; }).flat()]; })(), WING_SUB = 3,
    WING_GRID = (() => { const v = [], ix = [], at = {}, S = WING_SUB; for (let a = 0; a <= S; a++) for (let b = 0; a + b <= S; b++) { at[a + ',' + b] = v.length; v.push([1 - (a + b) / S, a / S, b / S]); }
      for (let a = 0; a < S; a++) for (let b = 0; a + b < S; b++) { ix.push([at[a + ',' + b], at[(a + 1) + ',' + b], at[a + ',' + (b + 1)]]); if (a + b < S - 1) ix.push([at[(a + 1) + ',' + b], at[(a + 1) + ',' + (b + 1)], at[a + ',' + (b + 1)]]); }
      return { v, ix }; })();
  function dragonModel(){
    const L = liveBody(5200, false), { add, cross, dot, norm, colOf, v, tri, edge, tube, slab } = L, C = DRAGON3D, g = new THREE.Group(), body = pivot(g, 0, 0, 0, 'body'), flame = pivot(body, 0, 0, 0, 'flame'), X1 = new THREE.Vector3(1, 0, 0), D3 = new THREE.Vector3();
    body.add(L.body, L.hull); L.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 4);   // (for a click's ray: its reach, whatever the pose)
    // a run's stations spaced evenly down its line and eased into each other (where it bends in less than its own girth, at a
    // joint, its rings would cross), each squared to the line: t back along it, n its up, z across
    const KEYS = ['ry', 'rz', 'arc'], mix = (a, b, u) => { const q = { c: a.c.map((x, i) => x + (b.c[i] - x) * u), n: a.n.map((x, i) => x + (b.n[i] - x) * u) }; for (const k of KEYS) q[k] = a[k] + (b[k] - a[k]) * u; return q; };
    const square = st => st.map((q, i) => { const t = norm(add(st[Math.max(0, i - 1)].c, st[Math.min(st.length - 1, i + 1)].c, -1)), n = norm(add(q.n, t, -dot(q.n, t))); return { ...q, t, n, z: cross(t, n) }; });
    const even = (st, N, ease) => { const cum = [0], last = N - 1; for (let i = 1; i < st.length; i++) cum.push(cum[i - 1] + Math.hypot(...add(st[i].c, st[i - 1].c, -1)));
      let out = [], i = 1; for (let k = 0; k < N; k++) { const w = cum[cum.length - 1] * k / last; while (i < st.length - 1 && cum[i] < w) i++; out.push(mix(st[i - 1], st[i], Math.min(1, (w - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1])))); }
      while (ease--) out = out.map((q, k) => k && k < last ? mix(q, mix(out[k - 1], out[k + 1], 0.5), 0.5) : q); return square(out); };
    // the body's skin: rings whose pale underside is points of its own — a clean edge, not a blend across a facet
    const UN = 6, UP = 10, skin = st => { const R = UN + UP + 2, c0 = colOf(C.hide), c1 = colOf(C.belly), id = [];
      for (const q of st) for (let k = 0; k < R; k++) { const pale = k <= UN, a = pale ? Math.PI - q.arc + 2 * q.arc * k / UN : Math.PI + q.arc + 2 * (Math.PI - q.arc) * (k - UN - 1) / UP, co = Math.cos(a), si = Math.sin(a), n = q.n, z = q.z, u = co * q.ry, w = si * q.rz, nu = co * q.rz, nw = si * q.ry;
        id.push(v([q.c[0] + n[0] * u + z[0] * w, q.c[1] + n[1] * u + z[1] * w, q.c[2] + n[2] * u + z[2] * w], norm([n[0] * nu + z[0] * nw, n[1] * nu + z[1] * nw, n[2] * nu + z[2] * nw]), pale ? c1 : c0)); }
      for (let i = 0; i < st.length - 1; i++) for (let k = 0; k < R - 1; k++) { if (k === UN) continue; const A = id[i * R + k], B = id[i * R + k + 1], E = id[(i + 1) * R + k], F = id[(i + 1) * R + k + 1]; tri(A, E, B); tri(B, E, F); }
      for (const [i, s] of [[0, 1], [st.length - 1, -1]]) { const q = st[i], c = v(q.c, q.t.map(x => x * s), c0); for (let k = 0; k < R - 1; k++) { const A = id[i * R + k], B = id[i * R + k + 1]; if (s > 0) tri(c, A, B); else tri(c, B, A); } } };
    // a limb: round, through points with a radius each, its end rounded off
    const limb = (col, pts, rs, R = 8, flat = 1) => { const n = pts.length - 1, e = norm(add(pts[n], pts[n - 1], -1)), c = [...pts, add(pts[n], e, rs[n] * 0.7)], r = [...rs, rs[n] * 0.55]; let up = [0, 1, 0];
      tube(c.map((p, i) => { const t = norm(add(c[Math.max(0, i - 1)], c[Math.min(n + 1, i + 1)], -1)); let u = add(up, t, -dot(up, t)); if (Math.hypot(...u) < 0.2) u = add([1, 0, 0], t, -t[0]); up = u = norm(u); return { c: p, t, n: u, z: cross(t, u), ry: r[i] * flat, rz: r[i], arc: 0 }; }), R, col); };
    // a solid of flat faces meeting in a point (a spike, the tail's blade): its foot's corners in order round it
    const point = (col, ring, tip, foot) => { const c = colOf(col), out = p => norm(add(p, foot, -1)), n = ring.length, up = add(tip, foot, -1);
      for (let i = 0; i < n; i++) { let p = ring[i], q = ring[(i + 1) % n], nr = cross(add(q, p, -1), add(tip, p, -1)); if (dot(nr, add(add(p, q), foot, -2)) < 0) { [p, q] = [q, p]; nr = nr.map(x => -x); } nr = norm(nr); tri(v(p, nr, c, out(p)), v(q, nr, c, out(q)), v(tip, nr, c, norm(up)));
        const dn = norm(up.map(x => -x)); tri(v(q, dn, c, out(q)), v(p, dn, c, out(p)), v(foot, dn, c, dn)); } };
    // a wing: the membrane two skins back to back, inked round its free edge (fingertip to scallop to fingertip, and in to the
    // flank); its bones on it
    const FREE = [...Array.from({ length: DRAGON_WING.LK.length }, (_, k) => k ? ['M' + (k - 1), 'F' + k] : ['F0']).flat(), ...Array.from({ length: DRAGON_WING.WEB }, (_, k) => 'R' + k), 'B'];
    const wing = (w, spread) => { const at = w.at, c = colOf(C.web), G = WING_GRID, W = at(['W']); L.bare = true;
      for (const T of WING_TRIS) { const p = G.v.map(s => at(T, s)), n = p.map(() => [0, 0, 0]); for (const [a, b, d] of G.ix) { const f = cross(add(p[b], p[a], -1), add(p[d], p[a], -1)); for (const i of [a, b, d]) n[i] = add(n[i], f); }
        const f = p.map((q, i) => v(q, norm(n[i]), c)), b2 = p.map((q, i) => v(q, norm(n[i].map(x => -x)), c)); for (const [a, b, d] of G.ix) { tri(f[a], f[b], f[d]); tri(b2[a], b2[d], b2[b]); } }
      L.bare = false; { const N = WING_SUB, p = [at([FREE[0]])]; for (let i = 1; i < FREE.length; i++) for (let k = 1; k <= N; k++) p.push(at([FREE[i - 1], FREE[i]], [1 - k / N, k / N]));
        edge(p, p.map((q, i) => { const d = norm(add(p[Math.min(p.length - 1, i + 1)], p[Math.max(0, i - 1)], -1)), o = add(q, W, -1); return norm(add(o, d, -dot(o, d))); })); }
      const slim = 0.62 + 0.38 * spread, bone = (k0, k1, r0, r1, lift) => { const N = 5, pts = Array.from({ length: N + 1 }, (_, i) => at([k0, k1], [1 - i / N, i / N], lift)); limb(C.bone, pts, pts.map((_, i) => (r0 + (r1 - r0) * i / N) * slim), 6); };
      // (shut, only its leading edge is inked: side by side the inked fingers ran together, a bundle of sticks)
      for (let k = 0; k < w.nF; k++) { L.bare = k > 0 && spread < 0.5; bone('W', 'F' + k, 0.026 - k * 0.002, 0.009, 0.008); } L.bare = false;
      if (spread > 0.02) bone('S', 'E', 0.04, 0.034, -0.05 * (1 - spread)); bone('E', 'W', 0.03 + 0.006 * spread, 0.036, 0.004); };
    g.userData.lay = (P, phase) => { const S = dragonShape(P, phase); L.start();
      { const h = S.head.slice(3), a0 = S.neck[S.neck.length - 1].arc; skin([...even([...S.tail, ...S.trunk.slice(1), ...S.neck.slice(1)], 40, 4).slice(0, -1), ...square([S.neck[S.neck.length - 2], S.neck[S.neck.length - 1], ...h.map((q, i) => ({ ...q, arc: a0 * Math.max(0, 1 - i / 2) }))]).slice(1)]); }
      { const q = S.jaw[0]; tube(square([{ ...q, c: S.J(-0.045, 0), ry: q.ry * 0.55, rz: q.rz * 0.55 }, ...S.jaw]), 10, C.jaw); } L.bare = true; if (S.gape) slab(C.glow, S.gape, 0.055); L.bare = false;
      for (const h of S.horns) limb(C.horn, h.c, h.r);
      L.bare = true; for (const b of S.brows) limb(C.dark, b.c, b.r); S.eyes.forEach((q, i) => { const c = S.H(...q.at), ne = norm(add(S.H(...q.at.map((x, k) => x + q.n[k])), c, -1)), f = add(S.H(1, 0), S.H(0, 0), -1), ax = norm(add(f, ne, -dot(f, ne))), ay = cross(ne, ax), ring = (a, b, up) => Array.from({ length: 10 }, (_, k) => add(add(add(c, ax, Math.cos(k * Math.PI / 5) * a), ay, Math.sin(k * Math.PI / 5) * b), ne, up)), o = q.open;
        slab(C.ink, ring(0.052, 0.012 + 0.032 * o, 0.004), 0.012); if (o > 0.25) { slab(C.eye, ring(0.042, 0.032 * o, 0.012), 0.01); slab(C.ink, ring(0.012, 0.03 * o, 0.022), 0.004); }
        limb(C.ink, [add(S.nostrils[i], f, -0.012), add(S.nostrils[i], f, 0.004)], [0.012, 0.012], 5); }); L.bare = false;
      for (const s of S.spikes) point(C.dark, [s.a, s.sides[0], s.b, s.sides[1]], s.tip, s.c);
      point(C.dark, S.spade.ring, S.spade.tip, S.spade.c);
      for (const l of S.legs) { tube(square([...even(l.run, 14, 2).slice(0, -1), ...l.sole.slice(2)]), 12, C.hide); for (const t of l.toes) { limb(C.hide, t.c, t.r); limb(C.horn, t.claw, t.cr, 6); } }
      for (const w of S.wings) wing(w, S.spread);
      L.done(); body.rotation.y = P.yaw || 0; flame.position.set(...S.mouth); flame.quaternion.setFromUnitVectors(X1, D3.set(...S.dir)); return S; };
    g.userData.lay(dragonDeathPose(0), 0);
    return g;
  }
  const dragonDeath = (model, age) => { model.rotation.x = 0; model.userData.lay(dragonDeathPose(age), 0); dragonFire(model, null, 0, 0.016); };   // (its last breath's puffs burn out)
  // Pose an animal from its state (viewer-only): sheepAnim, bearAnim, dragonAnim — the poses the 2D art draws.
  let _dv = null;
  // A model's named pivot, found once and kept on it: getObjectByName walks the whole model, and the per-frame posers asked
  // a dozen times a model a frame. (A pivot is never renamed or replaced in a model's life.)
  const namedParts = new WeakMap();   // (not on userData: three deep-copies that through JSON on a clone)
  function namedPart(model, name){ let P = namedParts.get(model); if (!P) namedParts.set(model, P = new Map()); let o = P.get(name);
    if (o === undefined) { o = model.getObjectByName(name) || null; P.set(name, o); } return o; }
  function animateAnimal(model, e, a, dt){
    if (e.utype === 'dragon') { animateDragon(model, e, a, dt); return; }
    const b = namedPart(model, 'body'), neck = namedPart(model, 'neck'), legs = [0, 1, 2, 3].map(i => namedPart(model, 'leg' + i));
    if (e.utype === 'sheep') {
      // sheepAnim (render-units, shared with the 2D art): the trot, breathing, the look round, grazing
      const P = sheepAnim(e, a, dt, a.moved, aTick);
      b.position.y = P.bob; b.scale.y = 1 + P.breath;
      neck.rotation.z = P.neck; neck.rotation.y = P.look;
      legs.forEach((l, i) => { l.userData.y0 ??= l.position.y; l.rotation.z = P.legs[i].ang; l.position.y = l.userData.y0 + P.legs[i].up; });
      return;
    } else {
      // bearAnim (render-units, shared with the 2D art): a lumbering planted-paw walk, the maul on the real bite clock
      const P = bearAnim(e, a, dt, a.moved), hind = -0.22, c = Math.cos(P.pitch), sn = Math.sin(P.pitch);
      b.rotation.set(P.roll, 0, P.pitch); b.position.set(hind - hind * c + P.lunge, -hind * sn + P.bob, 0);   // pitched about the hind paws
      b.scale.set(1 + P.breath, 1 + P.breath, 1 + P.breath);
      neck.rotation.set(P.shake, -P.neckYaw, P.neckPitch);
      namedPart(model, 'jaw').rotation.z = -0.7 * P.jaw;
      legs.forEach((l, i) => { l.userData.y0 ??= l.position.y; l.position.y = l.userData.y0; l.rotation.z = P.legs[i].ang; l.scale.y = P.legs[i].len; });
      return;
    }
  }
  // A huge, heavy beast: its pose (dragonAnim) laid on the model, with the dust and the ground's shake at its footfalls and
  // slam, and smoke from its nostrils.
  function animateDragon(model, e, a, dt){
    dragonGaitStep(e, a, a.moved, dt, DRAGON_STRIDE); const P = dragonAnim(e, a, dt), S = model.userData.lay(P, a.phase), body = namedPart(model, 'body');
    dragonFire(model, namedPart(model, 'flame'), P.flame, a.lab ? dt : fxDt, P.fly || 0, P.fly > 0 ? dragonFireAim(e) : dragonGroundAim(e));
    if (a.lab) return;
    model.updateMatrixWorld(true); const at = q => body.localToWorld((_dv || (_dv = new THREE.Vector3())).set(...q)), dust = (i, n) => { const f = at(S.legs[i].ankle); puffBurst(f.x, 0.04, f.z, n, '#b7a27a'); return f; };
    for (const i of P.ev.steps) { const f = dust(i, 3); shakeFrom(f.x, f.z, 0.03); }
    if (P.ev.slam) { dust(2, 7); dust(3, 7); shakeFrom(a.x, a.z, 0.12); }
    if (world) dragonSounds(e, P.ev);                                                  // (the 2D map is off while the world view shows)
    if (P.ev.snore || P.ev.smoke) { const n = at(S.nose); puffBurst(n.x, n.y, n.z, 2, '#9a9a9a'); }
  }
  // The dragon's fire: a stream of puffs blown from the jaws along the head's line, each on its own in the model's
  // surroundings (its parent: the world) — flying on and slowing, swelling, cooling from white-hot through orange and
  // red to smoke, rising as it thins. So the jet bends as the head swings and hangs a moment after the blast.
  let FIRE_RAMP = null, _f0 = null, _f1 = null;
  // Models with fire still in the air, and the frame each was last tended: a dragon that isn't posed this frame (off
  // screen, out of range, flown on) still has its puffs burn out (updateUnits) — else they hung where it left them.
  const burning = new Set(); let fireFrame = 0;
  let _fT = null;
  function dragonFire(model, mouth, flame, dt, fly = 0, aim = null){
    const F = model.userData.fire || (model.userData.fire = { puffs: [], due: 0 }), host = model.parent;
    F.seen = fireFrame; burning.add(model);
    FIRE_RAMP = FIRE_RAMP || ['#fff2b0', '#ffc94a', '#ff8a1e', '#d8381a', '#6a2a20', '#33302e'].map(c => new THREE.Color(c));
    if (flame > 0 && host) { _f0 = _f0 || new THREE.Vector3(); _f1 = _f1 || new THREE.Vector3(); model.updateMatrixWorld(true);
      host.worldToLocal(mouth.localToWorld(_f0.set(0, 0, 0))); host.worldToLocal(mouth.localToWorld(_f1.set(1, 0, 0))); _f1.sub(_f0).normalize();
      // (aloft it pours the fire down: a bigger, steeper jet that splashes on the ground)
      // (…aimed where the sim burns: dragonFireAim, js/wildlife.js — the ground ahead, or a building's walls; and thrown
      // just that far, so it breaks on the spot instead of carrying on through it)
      let reach = 0;
      const on = fly > 0 ? fly : aim ? 1 : 0;   // (on the ground, on its prey: dragonGroundAim)
      if (on > 0) { const hl = Math.hypot(_f1.x, _f1.z) || 1, S = aim ? aim.s : 3.4, H = aim ? aim.h : 0; _fT = _fT || new THREE.Vector3();
        if (aim && aim.dx != null) _fT.set(model.position.x + aim.dx * S, H, model.position.z + aim.dy * S); else _fT.set(model.position.x + _f1.x / hl * S, H, model.position.z + _f1.z / hl * S);   // (on its target: dragonAimAt)
        _fT.sub(_f0); reach = _fT.length(); _fT.normalize(); _f1.lerp(_fT, on).normalize(); }
      // A flame-thrower's jet: each puff flies STRAIGHT and fast, small and white-hot, for its reach (the aim's
      // distance; on the ground, the breath's) — a stream — and only then, where it lands, breaks into rolling fire.
      const far = reach > 0 && on > 0.5 ? reach : 2.6;
      for (F.due += dt * 150 * flame * (1 + 0.4 * fly); F.due >= 1; F.due--) { const hot = Math.random() < 0.3, j = () => (Math.random() - 0.5) * 2, sp = far / (0.14 + Math.random() * 0.05);
        const m = new THREE.Mesh(unitSphere(), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: hot ? THREE.AdditiveBlending : THREE.NormalBlending }));
        m.position.copy(_f0).addScaledVector(_f1, Math.random() * sp * dt); m.renderOrder = hot ? 6 : 5; m.frustumCulled = false; host.add(m);   // (spread along the frame's travel: no gaps in the stream)
        F.puffs.push({ m, hot, age: 0, land: 0, gone: 0, reach: far * (0.9 + Math.random() * 0.2), sp, life: hot ? 0.3 : 0.6 + Math.random() * 0.25, grow: (hot ? 0.45 : 0.7 + Math.random() * 0.35) * (1 + 0.5 * fly),
          v: new THREE.Vector3(_f1.x + j() * 0.035, _f1.y + j() * 0.03, _f1.z + j() * 0.035).multiplyScalar(sp) }); } }
    const sm = x => x * x * (3 - 2 * x);
    for (let i = F.puffs.length - 1; i >= 0; i--) { const p = F.puffs[i]; p.age += dt; const u = p.age / p.life;
      if (u >= 1 || !p.m.parent) { if (p.m.parent) p.m.parent.remove(p.m); p.m.material.dispose(); F.puffs.splice(i, 1); continue; }
      p.m.position.addScaledVector(p.v, dt);
      let r, tl = 0;
      if (!p.land) { p.gone += p.sp * dt; r = (p.hot ? 0.06 : 0.085) + 0.08 * Math.min(1, p.gone / p.reach);   // (the stream widens a little along its length)
        if (p.gone >= p.reach || p.m.position.y < r) {                                              // it lands: breaks up and rolls out
          p.land = p.age; const an = Math.random() * Math.PI * 2, k = p.sp * 0.1; p.v.multiplyScalar(0.12); p.v.x += Math.cos(an) * k; p.v.z += Math.sin(an) * k; p.v.y = Math.abs(p.v.y) * 0.3 + 0.35; } }
      else { p.v.multiplyScalar(Math.max(0, 1 - 3.2 * dt)); p.v.y += 0.5 * dt; tl = Math.min(1, (p.age - p.land) / Math.max(0.05, p.life - p.land));
        r = 0.16 + p.grow * 0.55 * sm(Math.min(1, tl * 1.5)); }
      p.m.scale.setScalar(r);
      if (p.m.position.y < r * 0.4) { p.m.position.y = r * 0.4; if (p.v.y < 0) p.v.y *= -0.25; }      // along the ground, never through it
      const f = Math.min(FIRE_RAMP.length - 1.001, p.land ? 0.6 + tl * (p.hot ? 1.8 : FIRE_RAMP.length - 1.6) : 0.3), k = Math.floor(f);
      p.m.material.color.copy(FIRE_RAMP[k]).lerp(FIRE_RAMP[k + 1], f - k); p.m.material.opacity = (p.hot ? 0.8 : 0.9) * Math.min(1, (1 - tl) * 2.5); }
  }
  function quenchDragonFire(model){ const F = model.userData.fire; if (!F) return; for (const p of F.puffs) { if (p.m.parent) p.m.parent.remove(p.m); p.m.material.dispose(); } F.puffs.length = 0; }
  // ---- Characters in 3D (design stage: __povCharMock) ----
  // One kit for every unit, from the 2D rig's numbers (drawBodyLayer /
  // soldierEquip): art px, x forward, y down from the ground
  // point, z lateral — the same ax/ah/ar mapping as the animals.
  // Characters are drawn upright in the art (billboard-true), so heights use PX, not the iso HPX.
  const chh = (y, k = 1) => (5 - y) * UNIT_SCALE * k / PX;
  let SKIN = HUMAN_COL.skin, HAIR = HUMAN_COL.hair; const LEG = HUMAN_COL.leg, BOOT = HUMAN_COL.boot, STEEL = '#a7abb0', GOLD = '#daa520'; // (HUMAN_COL: render-units, both views)
  const at = (x, y, z = 0) => [ax(x), chh(y), ar(z)];
  // A cartoon limb: one bendy tube along a quadratic curve a → (bent through c) → b,
  // capped round at both ends; t0..t1 draws just a stretch of it (a sleeve).
  let POLY = 1; // curve/sphere resolution: 1 in the lab, lower for the game's cached villager poses
  const segs = n => Math.max(4, Math.round(n * POLY));
  function tube(g, col, a, c, b, r, t0 = 0, t1 = 1, c2){ // c2: a cubic a → c, c2 → b
    const curve = c2 ? new THREE.CubicBezierCurve3(V3(a), V3(c), V3(c2), V3(b)) : new THREE.QuadraticBezierCurve3(V3(a), V3(c), V3(b)), pts = [];
    for (let i = 0; i <= 8; i++) pts.push(curve.getPoint(t0 + (t1 - t0) * i / 8));
    const rec = { pts, r, col };                                            // what a rig needs (its rings follow pts)
    if (RIG_LIGHT) { const m = new THREE.Object3D(); m.userData.tubeRec = rec; g.add(m); for (const p of [pts[0], pts[8]]) blob(g, col, p.x, p.y, p.z, r); return m; }
    const path = new THREE.CatmullRomCurve3(pts), geo = own(new THREE.TubeGeometry(path, segs(12), r, segs(8), false)), m = new THREE.Mesh(geo, mat(col));
    m.userData.tubeRec = rec;
    // Its outline is a fatter tube on the same curve: an even stroke however tight
    // the bend (pushing vertices out spikes where a sharp bend crowds the rings).
    m.userData.hullGeo = geo; m.userData.hullTube = { path, r }; g.add(m);
    for (const p of [pts[0], pts[8]]) blob(g, col, p.x, p.y, p.z, r);   // round ends
    return m;
  }
  // The female villager's tunic dress [radius, y] from the hem up (art px): the
  // men's round build with a short flared skirt, rising into the head so it
  // never floats; the legs show below.
  const DRESS_SHAPES = {
    tunic: [[0, -0.4], [4.2, -0.45], [4.95, -0.65], [5.3, -1.1], [5.1, -2.8], [4.8, -6], [4, -9.2], [2.3, -11.1], [1.4, -12], [0, -12.2]],  // the hem rolls under softly: an even outline, no thick band
  };
  let armProbe = null;
  // The LEGO clip hand: a C open at +x around the z axis; its band is rb thick, hzT tall on the thumb jaw, hzF on the
  // fingers' jaw (fs: +1 = the +y side), blending round the closed back; the jaw tips rounded off. The thumb sits at the
  // +z end of the fist (a fist's thumb and index lead; +z: the hold's dir, toward the tool's head)
  // (resolution follows POLY against the game's 0.6: the full rig keeps CLIP_NA × CLIP_NS, a light one far fewer)
  let CLIP_NA = 12, CLIP_NS = 6;
  // Heads, hair and helmets: round at any detail (it's what you look at) — a far unit's light rig a little coarser.
  const HEAD_RES_FULL = [14, 10], HEAD_RES_LOW = [8, 6];
  let HEAD_RES = HEAD_RES_FULL;
  const farRig = () => HEAD_RES === HEAD_RES_LOW;   // (a far unit's light template is being built: its round parts coarser — a tunic and a head of hair were half its triangles)
  function clipGeo(R, rb, hzT, hzF, fs){
    const k = Math.min(1, POLY / 0.6), NA = Math.max(9, Math.round(CLIP_NA * k)), NS = Math.max(4, Math.round(CLIP_NS * k));
    const gap = Math.PI * 0.5, pos = [], idx = [], sq = (c, e) => Math.sign(c) * Math.pow(Math.abs(c), e);
    for (let i = 0; i <= NA; i++) { const u = i / NA, th = gap / 2 + u * (2 * Math.PI - gap), c = Math.cos(th), sn = Math.sin(th);
      const t = Math.max(0, Math.min(1, (fs * sn + 0.5) / 1)), hz = hzT + (hzF - hzT) * t * t * (3 - 2 * t);
      const e = Math.min(u, 1 - u) * NA / 3, tip = e >= 1 ? 1 : Math.sqrt(Math.max(0, 1 - (1 - e) * (1 - e)));   // the last 3 rings close the jaw
      const zc = (1 - t * t * (3 - 2 * t)) * (hzF - hzT) * 0.85;   // the thumb's jaw up at the fist's leading end
      for (let j = 0; j <= NS; j++) { const ph = j / NS * 2 * Math.PI, rr = R + rb * tip * sq(Math.cos(ph), 0.7), z = zc + hz * tip * sq(Math.sin(ph), 0.7);
        pos.push(rr * c, rr * sn, z); } }
    for (let i = 0; i < NA; i++) for (let j = 0; j < NS; j++) { const a = i * (NS + 1) + j, b = a + NS + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  // A LEGO hand on point H: a C-clip open away from the wrist (endM: where the forearm ends); holding something, its
  // hole is on the grip and along the item (gax), else upright. side: which hand (the fingers' jaw mirrors left/right).
  const clipGeos = new Map();
  function legoHand(U, H, B, gax, endM, side){
    const v = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], nz = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
    const f = nz(v(H, B)), up = [0.6, 0.8, 0], fu = up[0] * f[0] + up[1] * f[1] + up[2] * f[2], uu = nz(v(up, f.map(x => x * fu)));
    const r = ar(1.4), R = r * 0.92, X = new THREE.Vector3(...nz(v(H, endM))), Z = new THREE.Vector3(...(gax || uu));
    const Y = new THREE.Vector3().crossVectors(Z, X).normalize(); X.crossVectors(Y, Z);
    // the fingers' jaw by the hand, never by the pose: a swing turning the clip can't swap the thumb over
    // (the clip's shape is the hand's own — its side and the detail — so made once each and shared, never disposed, as
    // blobGeos: every pose sampled made its hands anew)
    const ck = side + ':' + POLY; let geo = clipGeos.get(ck); if (!geo) clipGeos.set(ck, geo = clipGeo(R, r * 0.36, r * 0.42, r * 1.05, -side));
    const m = new THREE.Mesh(geo, mat(SKIN));
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)); m.position.set(...H); m.userData.hullGeo = geo; U.add(m);
  }
  const ARM_U = 4.9, ARM_F = 4.6; // art px: upper arm, forearm — every pose keeps the hand's reach within their sum
  function human(g, tc, o = {}){
    const Y = o.y || 0; // lift (a rider sits on the horse)
    const P = (x, y, z = 0) => [ax(x), chh(y) + Y, ar(z)];
    // Seen through its own eyes only the arms, hands and what they hold show (as in any first-person game): every
    // other body part is tagged here and collapses in the fp pose (rigPose).
    const fpTag = (grp, n, self) => (self ? [grp] : grp.children.slice(n)).forEach(o => o.traverse(c => { c.userData.fpHide = true; }));
    const g0 = g.children.length;
    // Legs: a tube from inside the hip down to the boot (astride: bowed out over the barrel).
    if (o.riding) for (const s of [-1, 1]) { // thigh curving out round the barrel, shin down the flank to the stirrup (rider() seats this on the horse); riderLeg
      const lg = riderLeg(s, o.riding);
      tube(g, LEG, P(...lg.hip), P(...lg.ctrl), P(...lg.foot), ar(1.15)); // short cartoon legs, as standing
      blob(g, BOOT, ...P(...lg.boot), ar(1.8), ar(1), ar(1.3));
    }
    // o.feet: [[x, lift], [x, lift]] per side (art px forward / up off the ground) — the
    // knee bends forward toward the foot (a tube, so it stays one piece).
    // The hip drops with the torso's dip and each leg bends at a knee that
    // points forward (two-bone, lengths from the standing leg): crouches bend the knees.
    if (!o.noLegs && !o.riding) for (const s of [-1, 1]) {
      const [fx, lift] = (o.feet && o.feet[s > 0 ? 1 : 0]) || [0, 0], z = s * (o.dress ? 1.9 : 2.2), hipY = (o.dress ? -2 : -3) + ((o.torso && o.torso.dip) || 0);
      const foot = [fx + 0.5, 3.7 - lift, z], hip = [0, hipY, z], seg = (3.7 - (o.dress ? -2 : -3)) / 2 * 1.02; // the ankle at the boot's middle: the leg's end stays inside it
      const dx = foot[0] - hip[0], dy = foot[1] - hip[1], d = Math.hypot(dx, dy), h = Math.sqrt(Math.max(0, seg * seg - d * d / 4));
      const kn = [(hip[0] + foot[0]) / 2 + dy / d * h, (hip[1] + foot[1]) / 2 - dx / d * h, z];   // forward of the hip→foot line
      const knee = [2 * kn[0] - (hip[0] + foot[0]) / 2, 2 * kn[1] - (hip[1] + foot[1]) / 2, z];  // the hose passes through the knee
      tube(g, LEG, P(...hip), P(...knee), P(...foot), ar(o.dress ? 0.85 : 0.95));
      blob(g, o.wizard ? WIZ_COL.boot : BOOT, ...P(fx + 0.6, 3.9 - lift, z), ar(o.dress ? 1.3 : 1.5), ar(0.9), ar(o.dress ? 1 : 1.2));
    }
    fpTag(g, g0);
    // Upper body and head can move on their own (animation): o.torso {yaw, lean,
    // dip} turns the torso at the hips over planted legs; o.headYaw turns the
    // head at the neck. Parts keep ground-based art coords inside an offset
    // group; o.hands stay in the character's own frame (mapped into the torso's).
    const pivotAt = (parent, pt, rot) => {
      const q = new THREE.Group(), inner = new THREE.Group(); q.position.set(...P(...pt)); q.rotation.set(0, rot[0] || 0, rot[1] || 0, 'YXZ'); // yaw about the vertical, then tip about z (−: forward)
      if (rot[2]) q.position.y -= rot[2] * UNIT_SCALE / PX;
      inner.position.set(...P(...pt).map(v => -v)); q.add(inner); parent.add(q); return inner;
    };
    const tor = o.torso || {}, U = o.torso ? pivotAt(g, [0, -3], [tor.yaw || 0, -(tor.lean || 0), tor.dip || 0]) : g; // lean + = forward
    const H = o.headYaw ? pivotAt(U, [0, -10], [o.headYaw, 0]) : U;
    g.updateMatrixWorld(true);
    const toU = new THREE.Matrix4().copy(U.matrixWorld).invert().multiply(g.matrixWorld), UK = UNIT_SCALE / PX;
    const u0 = U.children.length;
    const local = pt => { if (U === g) return pt; const v = V3(P(...pt)).applyMatrix4(toU); return [v.x / UK, 5 - (v.y - Y) / UK, v.z / UK]; };
    if (o.wizard) wizBody(U, tc, Y);
    else if (o.dress) { // one smooth dress from the hem up, rising into the head (DRESS_SHAPES)
      const prof = DRESS_SHAPES.tunic; // hem → skirt → waist → bust → shoulder → neck up into the head
      const hem = prof[0][1], geo = own(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(ar(r), chh(y) - chh(hem))), farRig() ? 9 : 20));   // (a far unit's tunic: 9 sides)
      const m = new THREE.Mesh(geo, mat(tc)); m.position.set(0, chh(hem) + Y, 0); m.userData.hullGeo = geo; U.add(m);
    } else if (o.armor) { // armor over the tunic (armorMat: the 2D layout, team colour kept)
      blob(U, armorMat(o.armor, o.metal || FORGE_STEEL[1], tc), ...P(0, -6), ar(4.6), ar(5), ar(4.2)).userData.body = 'torso';
    } else blob(U, tc, ...P(0, -6), ar(4.6), ar(5), ar(4.2)).userData.body = 'torso'; // torso
    fpTag(U, u0);
    let hn = H.children.length;
    blob(H, SKIN, ...P(0, -14), ar(4), ar(4), ar(4), HEAD_RES).userData.body = 'head'; // head (round at any detail: it's what you look at)
    if (o.hat !== 'great') eyes(H, ...P(0, -14), ar(4), ar(4), ar(4), 1, 0.12, 0.35, ar(0.5));
    if (ART_PROTO && o.hat !== 'great') { // prototype: a mouth and brows, the painted faces' character (no outline, as the eyes)
      const c = V3(P(0, -14)), R = ar(4), on = (dx, dy, dz) => c.clone().addScaledVector(new THREE.Vector3(dx, dy, dz).normalize(), R * 0.97), n0 = H.children.length;
      tube(H, '#7a3f2c', on(1, -0.3, -0.3).toArray(), on(1.05, -0.52, 0).toArray(), on(1, -0.3, 0.3).toArray(), ar(0.24));   // a small smile
      for (const s of [-1, 1]) blob(H, '#5a3d28', ...on(1, 0.5, s * 0.36).toArray(), ar(0.22), ar(0.2), ar(0.62));        // level brows
      for (const m of H.children.slice(n0)) delete m.userData.hullGeo;
    }
    fpTag(H, hn);
    for (const s of [-1, 1]) { // arms: an upper arm and a forearm of fixed length (ARM_U, ARM_F), one bendy tube
      const shA = [0, -8, s * (o.dress ? 3.4 : 3.9)], hand = local((o.hands && o.hands[s > 0 ? 1 : 0]) || [1, -2.4, s * 5.6]);
      if (o.dress && hand[0] < 3.5 && hand[1] > -9 && s * hand[2] > 0) hand[2] = s * Math.max(s * hand[2], 6.7); // hands at her sides hang clear of the skirt
      // The elbow (two-bone IK): where the two lengths meet, bent toward the pole —
      // out and down, a little back (clear of the torso); a hand reaching across the body blends it
      // forward, so the arm wraps round the chest (continuous: no flicker). o.elbows overrides.
      const eo = o.elbows && o.elbows[s > 0 ? 1 : 0]; let E = eo && local(eo);   // (an entry may be null: that arm's elbow solved)
      if (E && o.dress) E[2] += s * 1.2;
      const D = hand.map((v, i) => v - shA[i]), d = Math.hypot(...D), n = D.map(v => v / d);
      if (!E) {
        const cross = Math.max(0, Math.min(1, (1.5 - s * hand[2]) / 5)), pole = [-0.35 + 1.4 * cross, 0.5, s * (1.6 - 0.7 * cross)], pd = pole[0] * n[0] + pole[1] * n[1] + pole[2] * n[2];
        const q = pole.map((v, i) => v - pd * n[i]), qL = Math.hypot(...q) || 1;
        // a near hand shortens the arm a little (cartoon give) so it keeps a soft bend, never a folded one
        const Lu = Math.min(ARM_U, Math.max(3.2, d * 0.56)), a = Math.min(d, d / 2), h = Math.sqrt(Math.max(0, Lu * Lu - a * a));
        E = shA.map((v, i) => v + n[i] * a + q[i] / qL * h);
      }
      let bend = E.map((v, i) => 2 * v - (shA[i] + hand[i]) / 2);    // the hose passes through the elbow
      if (armProbe) armProbe.push({ s, ctl: [shA, bend, hand], d, dress: !!o.dress });   // dev: __povArmCheck
      const a0 = U.children.length;
      // A hand on one of o.holds (lines the hands grip: { at: art point | atM: model point, dir: model dir, open?: model dir
      // the clip opens to, hand?: 0 | 1 | [0, 1] — the hands the pose puts on it, always snapped; else any hand near it })
      // snaps onto it, the clip's hole along it. The forearm runs into the clip's back (as thick as it): one piece, no seam.
      let gax = null, Hm = P(...hand), endM = Hm, best = null;
      { const B = P(...bend), RH = ar(1.4);
        for (const h of o.holds || []) { const mine = h.hand == null ? null : [].concat(h.hand).includes(s > 0 ? 1 : 0); if (mine === false) continue;
          const Lp = h.atM ? (U === g ? h.atM : V3(h.atM).applyMatrix4(toU).toArray()) : P(...local(h.at)), d = V3(h.dir).transformDirection(toU).toArray(), k = Hm.reduce((a, v, i) => a + (v - Lp[i]) * d[i], 0);
          const c = Lp.map((v, i) => v + d[i] * k), dist = Math.hypot(...c.map((v, i) => v - Hm[i]));
          if ((mine || dist < ar(2.6)) && (!best || dist < best.dist)) best = { c, d, dist, open: h.open, h }; }
        let wf;   // the wrist's way out: from the forearm's end toward the ring's centre
        if (best && best.h.roll) { gax = best.d; Hm = best.c;   // a fist fixed round its handle: its back's side turns with the tool
          const R = best.h.roll[s > 0 ? 1 : 0], d = V3(best.h.dir).normalize(), e = V3(best.h.edge), n = new THREE.Vector3();
          e.addScaledVector(d, -e.dot(d)).normalize(); n.crossVectors(d, e);
          wf = e.multiplyScalar(R[0]).addScaledVector(n, R[1]).transformDirection(toU).toArray(); }
        else if (best) { gax = best.d; Hm = best.c;
          const fw = best.open ? V3(best.open).transformDirection(toU).toArray() : Hm.map((v, i) => v - B[i]), fd = fw.reduce((a, v, i) => a + v * gax[i], 0);
          // a grip along the forearm leaves the wrist's side unsteady: a constant lean (the wrist below the grip) keeps it
          // continuous — a switch to a fallback side flips the hand between frames
          const fwl = Math.hypot(...fw), up = [0, 1, 0].map((v, i) => v - gax[1] * gax[i]);
          const fp = fw.map((v, i) => v - fd * gax[i] + 0.35 * fwl * up[i]), fl = Math.hypot(...fp) || 1; wf = fp.map(v => v / fl); }
        else { const d = Hm.map((v, i) => v - B[i]), l = Math.hypot(...d) || 1; wf = d.map(v => v / l); } // (an empty hand: the ring on the hand point, as a holding one — arms keep the pose's length)
        endM = Hm.map((v, i) => v - wf[i] * RH * 1.2);   // (its round end sunk into the clip's back: one piece; a handle hides the overlap)
        if (best && best.h.roll) { // a fist fixed on its handle: the elbow drawn back along the wrist's line, so the forearm runs straight into it
          const k = UNIT_SCALE / PX, wr = [endM[0] / k, 5 - (endM[1] - Y) * HPX / UNIT_SCALE, endM[2] / k], wa = [wf[0] / k, -wf[1] * HPX / UNIT_SCALE, wf[2] / k], wl = Math.hypot(...wa) || 1;
          const E2 = E.map((v, i) => v + (wr[i] - wa[i] / wl * ARM_F * 0.8 - v) * 0.4);
          bend = E2.map((v, i) => 2 * v - (shA[i] + wr[i]) / 2); } }
      const emptyDangling = !best && hand[1] > -5; // hand dangling at waist/hips without a tool/weapon/hold
      const forcedHide = o.fpArmHide && o.fpArmHide.includes(s);
      const hideArm = forcedHide || emptyDangling;   // (an arm raised to a load on the shoulder stays: it holds it up in view)
      tube(U, o.wizard ? tc : SKIN, P(...shA), P(...bend), endM, ar(o.wizard ? 1.35 : 1.05));
      tube(U, tc, P(...shA), P(...bend), P(...hand), ar(1.45), 0, 0.22);    // the puffy sleeve: the tube's first stretch
      // first person shows active forearms; empty dangling or overhead arms collapse (fpHide)
      if (hideArm) {
        for (let i = 0; i < 6; i++) fpTag(U.children[a0 + i], 0, true);
      } else {
        U.children[a0].userData.fpForearm = true;
        U.children[a0].userData.fpSide = s;
        for (const i of [1, 3, 4, 5]) fpTag(U.children[a0 + i], 0, true);
      }
      legoHand(U, Hm, P(...bend), gax, endM, s);
      if (hideArm) fpTag(U.children[U.children.length - 1], 0, true);
      if (o.swingArm === s) for (const c of U.children.slice(a0)) c.traverse(q => { q.userData.fpSwing = true; });   // first person: this arm alone swings (rigPose)
    }
    const hat = o.hat; hn = H.children.length; if (o.wizard) wizHead(H, tc, P, Y, pivotAt(H, [0, -14], [0, 0.3]));
    if (hat === 'hair') blob(H, HAIR, ...P(-0.6, -15.6), ar(3.9), ar(3.2), ar(4.1), HEAD_RES); // (hair and helmets: the head's resolution, or its round skin shows through)
    if (hat === 'long') { // straight long hair: a smooth cap over the crown to the brow, and one curtain
      // falling from the brow to the shoulders all round, open at the front for the face.
      const hm = mat(HAIR, true), R = ar(4.35);
      const cap = new THREE.Mesh(own(farRig() ? new THREE.SphereGeometry(R, 10, 5, 0, 2 * Math.PI, 0, 1.2) : new THREE.SphereGeometry(R, 20, 10, 0, 2 * Math.PI, 0, 1.2)), hm);
      cap.position.set(...P(-0.2, -14)); cap.userData.hullGeo = cap.geometry; H.add(cap);
      const top = chh(-14) + Y + R * Math.cos(1.2), bot = chh(-9.4) + Y, gap = 0.95;              // to the shoulders, not past them
      const cur = new THREE.Mesh(own(new THREE.CylinderGeometry(R * Math.sin(1.2), ar(4.4), top - bot, 20, 1, true, Math.PI / 2 + gap, 2 * Math.PI - 2 * gap)), hm);
      cur.position.set(ax(-0.2), (top + bot) / 2, 0); cur.userData.hullGeo = cur.geometry; H.add(cur);
    }
    if (hat === 'hair' || hat === 'long') { // every villager's straw hat (STRAW_HAT: render-units), tipped back about the head's middle
      const S = o.laden ? STRAW_HAT_LADEN : STRAW_HAT, T = pivotAt(H, [0, -14], [0, S.tip]), [bR, bY, droop] = S.brim, [cR, cY] = S.crown[0], n = farRig() ? 10 : 24;
      const turn = (prof, col) => { const geo = own(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(ar(r), chh(y) - chh(cY))), n)), m = new THREE.Mesh(geo, mat(col, true)); m.position.set(0, chh(cY) + Y, 0); T.add(m); return m; };
      const top = S.crown[S.crown.length - 1], straw = turn([[cR - 0.6, cY + 0.35], [bR - 0.1, bY + droop + 0.15], [bR, bY + droop - 0.1], [bR - 0.4, bY + droop - 0.4], [cR + 0.5, cY - 0.05], ...S.crown, [0, top[1] - 0.15]], S.col); straw.userData.hullGeo = straw.geometry;
      turn([[cR + 0.12, cY], [cR + 0.05, cY - S.bandH]], S.band); }
    if (hat === 'hood') blob(H, tc, ...P(-0.8, -16), ar(4.4), ar(3), ar(4.4), HEAD_RES); // a cap over the crown and back, the face left clear
    if (hat === 'spiked') { blob(H, '#b9bec6', ...P(-0.3, -15.8), ar(4.4), ar(3.6), ar(4.4), HEAD_RES); const sp = new THREE.Mesh(own(new THREE.ConeGeometry(ar(0.9), ar(3.4), 8)), mat('#b9bec6')); sp.position.set(...P(-0.3, -20.6)); sp.userData.hullGeo = sp.geometry; H.add(sp); }
    if (o.feather) { // Fletching's tell: a tall light-team plume pinned upright in the cap's crown, leaning back, a quill up the middle
      const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.quadraticCurveTo(-2.2, 3.6, -1.1, 7.6); sh.quadraticCurveTo(-0.1, 9.4, 1.4, 7.9); sh.quadraticCurveTo(1.7, 3.6, 0.9, 0.2);
      const geo = own(new THREE.ExtrudeGeometry(sh, { depth: 0.5, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -0.25).scale(ar(1), ar(1), ar(1)));
      const f = new THREE.Mesh(geo, mat(lightOf(tc))); f.position.set(...P(-1.2, -18.2)); f.rotation.set(o.flutter ? o.flutter[1] : 0, 0, 0.25 + (o.flutter ? o.flutter[0] : 0)); f.userData.hullGeo = geo; f.userData.hullW = HULL * 0.5; H.add(f); // o.flutter [lean, twist]
      pole(f, '#ffffff', [ar(0.1), ar(0.4), 0], [ar(0.1), ar(7.4), 0], ar(0.12), 'line'); }
    if (hat === 'kettle') { blob(H, '#8f8a7d', ...P(0, -16), ar(3.9), ar(2.8), ar(3.9), HEAD_RES); blob(H, '#8f8a7d', ...P(0, -15.2), ar(5.6), ar(0.7), ar(5.6), HEAD_RES); }
    if (hat === 'norman') { blob(H, '#a8adb3', ...P(-0.3, -15.6), ar(4.5), ar(3.8), ar(4.5), HEAD_RES); blob(H, GOLD, ...P(-0.3, -15.2), ar(4.6), ar(0.9), ar(4.6), HEAD_RES); pole(H, '#a8adb3', P(4.2, -16), P(4.3, -12.5), ar(0.7)); }
    if (hat === 'great') { // the medieval bucket helm: a flat-topped steel pail with a T of cuts to see and breathe
      const hg = own(new THREE.CylinderGeometry(ar(4.3), ar(4.5), chh(-19) - chh(-10.2), 16)), helm = new THREE.Mesh(hg, mat('#c6cdd8'));
      helm.position.set(0, (chh(-19) + chh(-10.2)) / 2 + Y, 0); helm.userData.hullGeo = hg; H.add(helm);
      const fx = ar(4.35);
      boxAt(H, '#1c1c1c', fx - ar(0.3), -ar(3.2), fx + ar(0.3), ar(3.2), chh(-14.6) + Y, chh(-16) + Y, false);   // eye slit
      for (const z of [-1.5, 1.5]) delete blob(H, '#ffffff', fx + ar(0.2), chh(-15.3) + Y, ar(z), ar(0.5), ar(0.45), ar(0.6)).userData.hullGeo; // eyes peering out, no outline
      boxAt(H, '#1c1c1c', fx - ar(0.3), -ar(0.55), fx + ar(0.3), ar(0.55), chh(-11.5) + Y, chh(-15) + Y, false); // breathing slit
      blob(H, tc, ...P(0, -20.5), ar(1.8), ar(2.6), ar(1.2));                                                    // team plume
    }
    if (o.plume) blob(H, teamColorLight ? teamColorLight(myTeam) : tc, ...P(-1.5, -20), ar(1.2), ar(4.5), ar(1));
    fpTag(H, hn);
  }
  // ---- The wizard (js/render-wizard.js: the 2D's own rings and poses, here in the round) ----
  // Rings stood one on another, each [x, y, radius] in art px; lids: closed at both ends. A fourth number, from the foot
  // up: a colour for the stretch above that ring — a band in the surface itself (one laid over it fought with it from afar)
  function ringLoft(g, col, rings, lift = 0, sz = 1, ink = true, lids = ink){
    if (rings[0][1] < rings[rings.length - 1][1]) rings = rings.slice().reverse();   // (from the foot up, or its faces look inward)
    const n = farRig() ? 9 : 20, pos = [], idx = [], rest = [], bands = [], add = (x, y, z) => pos.push(ax(x), chh(y) + lift, ar(z)) / 3 - 1;
    const at_ = rings.map(([x, y, r]) => { const i0 = pos.length / 3; for (let k = 0; k < n; k++) { const a = k / n * 2 * Math.PI; add(x + r * Math.cos(a), y, r * sz * Math.sin(a)); } return i0; });
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < n; k++) { const a = at_[i] + k, b = at_[i] + (k + 1) % n, c = at_[i + 1] + k, d = at_[i + 1] + (k + 1) % n, q = [a, c, b, b, c, d]; idx.push(...q); (rings[i][3] ? bands : rest).push(...q); }
    if (lids) for (const [i, up] of [[0, false], [rings.length - 1, true]]) { const c = add(rings[i][0], rings[i][1], 0); for (let k = 0; k < n; k++) { const a = at_[i] + k, b = at_[i] + (k + 1) % n; const q = up ? [a, c, b] : [a, b, c]; idx.push(...q); rest.push(...q); } }
    const geo = own(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2)); geo.setIndex(idx); geo.computeVertexNormals();
    const part = q => { const s = own(new THREE.BufferGeometry()); for (const k in geo.attributes) s.setAttribute(k, geo.attributes[k]); s.setIndex(q); return s; };
    const m = new THREE.Mesh(bands.length ? part(rest) : geo, mat(col)); if (ink) m.userData.hullGeo = geo; g.add(m);   // (its outline: the whole's)
    if (bands.length) g.add(new THREE.Mesh(part(bands), mat(rings.find(q => q[3])[3]))); return m;
  }
  function wizBody(U, tc, Y){
    ringLoft(U, tc, [[0, 3.05, 4.9, WIZ_COL.gold], [0, 2.6, 5.35, WIZ_COL.gold], [0, 1.4, 5.32], [0, 1.35, 5.2], ...WIZ_ROBE.filter(q => q[0] > 0 && q[1] < 1).map(([r, y]) => [0, y, r])], Y);   // (its hem gold)
    ringLoft(U, wizDark(tc), WIZ_CAPE.map(([r, y]) => [0, y, r + 0.15]), Y, 1.04);
  }
  function wizHead(H, tc, P, Y, T){   // T: the hat's own frame, tipped back so the eyes show under the brim
    ringLoft(H, WIZ_COL.beard, WIZ_BEARD, Y);
    blob(H, WIZ_COL.beard, ...P(-0.5, -15.2), ar(4.1), ar(3), ar(4.35), HEAD_RES); blob(H, WIZ_COL.beard, ...P(-1.2, -13.6), ar(3.2), ar(3.5), ar(4), HEAD_RES);
    const [bR, bY, bH] = WIZ_HAT.brim, C = WIZ_HAT.cone, mid = C[0].map((v, i) => (v + C[1][i]) / 2);
    // (one piece: the brim's underside, its rolled edge, the cone standing on it, its gold band)
    ringLoft(T, tc, [[0, bY + 0.3, 3.6], [0, bY + bH, bR - 0.5], [0, bY + 0.3, bR], [0, bY - 0.25, bR - 0.15], [C[0][0], C[0][1] - 0.15, C[0][2] + 0.42, WIZ_COL.gold], [mid[0], mid[1], mid[2] + 0.3], [mid[0], mid[1] - 0.05, mid[2]], ...C.slice(1)], Y);
  }
  // The staff, its hand's grip at the group's origin and its shaft up y: the branch, its twigs, the light in its curl
  function wizStaff(g, glow = 0, light = 'rest'){
    const F = WIZ_STAFF, s = new THREE.Group(), q = ([k, f]) => [ar(f * 0.42), ar(k), ar(f * 0.9)], [lk, lf, lr] = F.light, c = q([lk, lf]);
    artLimb(s, WIZ_COL.wood, F.knots.map(q), F.knots.map(v => ar(v[2])));
    for (const a of F.twigs) artLimb(s, WIZ_COL.wood, a.pts.map(q), a.r.map(v => ar(v)));
    // (a light and a glow for each magic, those not in use folded away: a rig's parts never come and go)
    for (const k in WIZ_LIGHT) { const b = blob(s, WIZ_LIGHT[k][0], ...c, ar(lr), ar(lr), ar(lr), HEAD_RES); if (k !== light) b.scale.setScalar(1e-3); }
    for (const e of [-1, 1]) artDab(s, '#ffffff', c[0] + e * ar(lr * 0.52), c[1] + ar(lr * 0.62), c[2] - e * ar(lr * 0.24), ar(lr * 0.3));   // a glint on either face
    for (const k of ['heal', 'convert']) for (const [r, o] of [[lr + 2 + 1.6 * glow, 0.3], [lr + 3 + 3 * glow, 0.2]]) {
      const m = new THREE.Mesh(wizBall || (wizBall = new THREE.SphereGeometry(1, 24, 16)), wizGlow(WIZ_LIGHT[k][2], o)); m.position.set(...c); m.scale.setScalar(ar(k === light && glow > 0.02 ? r * Math.min(1, glow * 2) : 1e-3)); m.renderOrder = 4; s.add(m); }
    g.add(s); return s;
  }
  let wizBall = null;   // (its far half only: a light behind the staff, never a haze over it)
  const isGlow = o => !!(o.material && o.material.userData && o.material.userData.glow);   // (a mesh of several materials: a list, no userData)
  const wizGlows = new Map(), wizGlow = (col, o) => { let m = wizGlows.get(col + o); if (!m) wizGlows.set(col + o, m = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: o, depthWrite: false, side: THREE.BackSide })), m.userData.glow = true; return m; };   // (glow: light, not a shape — no outline round it)
  // a relic (render-wizard RELICS), its foot at the group's origin, its face to +z
  function relicModel(kind, k = 1){
    const g = new THREE.Group(), S = RELICS[kind], f = new THREE.Group(), u = v => ar(v * k); f.rotation.x = -S.lean; g.add(f);
    for (const p of S.parts) { if (p.front) continue;
      if (p.rim) { const [x, h, z, rx, rh, rz] = p.dab, o = new THREE.Group(); o.position.set(u(x), u(h), u(z)); o.rotation.set(p.out[1], p.out[0], 0, 'YXZ'); f.add(o);   // (a scale: its dark edge, and its face a little up and out of it)
        artDab(o, p.rim, 0, 0, 0, u(rx), u(rz), u(rh), [14, 4]).rotation.x = Math.PI / 2; artDab(o, p.col, 0, u(rh * 0.14), u(0.07), u(rx * 0.87), u(rz), u(rh * 0.87), [14, 4]).rotation.x = Math.PI / 2; }
      else if (p.loft) ringLoft(f, p.col, p.loft.map(([r, h]) => [0, 5 - h * k, r * k]), 0, 1, true);
      else if (p.ball || p.dab) { const [x, h, z, rx, rh = rx, rz = rx] = p.ball || p.dab; const m = (p.ball ? blob : artDab)(f, p.col, u(x), u(h), u(z), u(rx), u(rh), u(rz), HEAD_RES); }
      else if (p.limb) for (const Q of p.straight ? p.limb.slice(1).map((q, i) => [p.limb[i], q]) : [p.limb]) artLimb(f, p.col, Q.map(q => [u(q[0]), u(q[1]), u(q[2])]), Q.map(q => u(q[3])));
      else if (p.skin) { const n = p.skin[0].length, V = p.skin.flat(), I = []; for (let i = 0; i + 1 < p.skin.length; i++) for (let j = 0; j + 1 < n; j++) { const a = i * n + j; I.push(a, a + 1, a + n, a + 1, a + n + 1, a + n); }
        const geo = own(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(V.flatMap(q => q.map(u)), 3)); geo.setIndex(I); geo.computeVertexNormals(); f.add(new THREE.Mesh(geo, flatOf(p.col))); }
      else if (p.glow) { const [x0, h0, x1, h1] = p.glow, L = Math.hypot(x1 - x0, h1 - h0), m = new THREE.Mesh(own(new THREE.BoxGeometry(u(L + 2 * p.w), u(2 * p.w), u(0.3))), flatOf(p.col));
        m.position.set(u((x0 + x1) / 2), u((h0 + h1) / 2), u(p.z)); m.rotation.z = Math.atan2(h1 - h0, x1 - x0); f.add(m); }
      else { const P = THREE.ShapeUtils.isClockWise(p.slab.map(q => new THREE.Vector2(...q))) ? p.slab.slice().reverse() : p.slab, geo = own(new THREE.ExtrudeGeometry(new THREE.Shape(P.map(([x, h]) => new THREE.Vector2(u(x), u(h)))), { depth: u(p.z[1] - p.z[0]), bevelEnabled: false }).translate(0, 0, u(p.z[0])));
        const m = new THREE.Mesh(geo, mat(p.col)); m.userData.hullGeo = geo; m.rotation.order = 'YXZ'; m.rotation.y = p.yaw || 0; m.rotation.x = -(p.lean || 0); if (p.at) m.position.set(u(p.at[0]), u(p.at[1]), u(p.at[2])); f.add(m); } }
    return g;
  }
  const skinMats = new Map(), flatOf = c => { let m = skinMats.get(c); if (!m) skinMats.set(c, m = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); return m; };
  const relicObjs = [];   // (one a place in `relics`, moved to where it lies)
  function updateRelicObjs(){
    for (let i = 0; i < Math.max(relics.length, relicObjs.length); i++) { const r = relics[i], on = !!r && relicShown(r); let o = relicObjs[i];
      if (o && r && o.userData.kind !== relicKindOf(r)) { scene.remove(o); o = relicObjs[i] = null; }
      if (on && !o) { o = relicObjs[i] = relicModel(relicKindOf(r), RELIC_BIG * 1.2); o.rotation.y = Math.PI / 4; o.userData.kind = relicKindOf(r); addHulls(o, true); bakeWhole(o); scene.add(o); }
      if (o) { o.visible = on; if (on) o.position.set(r.x + 0.5, 0, r.y + 0.5); } }
  }
  function wizardFrame(g, body, kind, t, tc, who0, opt = {}){
    const who = { ...who0, hat: null, dress: 'tunic', wizard: true };   // (his own hat, not a villager's straw one under it)
    if (kind === 'die') { const age = t * DIE_LAB.life, { skel, life } = DIE_LAB, fade = age < skel ? 1 : Math.max(0, Math.min(1, (life - age) / 1500));
      const tg = new THREE.Group(); tg.userData.fade = fade; g.add(tg); droppedItem(tg, age, WIZ_DROP, it => wizStaff(it));
      if (age < skel) { const p = villagerDeathPose(age), pv = new THREE.Group(); pv.position.set(ax(-2.4), 0, 0); g.add(pv); pv.add(body); body.position.x = -ax(-2.4); pv.rotation.z = p.fall;
        human(body, tc, { ...who, hands: p.hands, torso: p.torso, headYaw: p.headYaw, feet: wizFallFeet(p) }); }
      else { const sk = bonesModel(HUMAN_BONES); sk.userData.fade = fade; g.add(sk); }
      return; }
    const p = wizPose(kind, t, opt), h = p.hands[1], tilt = Math.atan(p.staff);
    if (p.bob) body.position.y = p.bob * UNIT_SCALE / PX;
    human(body, tc, { ...who, hands: p.hands, torso: p.torso, headYaw: p.headYaw, feet: p.feet, holds: [{ at: h, dir: [Math.sin(tilt), Math.cos(tilt), 0], hand: 1 }] });
    if (opt.relic) { const c = relicModel(opt.relic - 1, RELIC_HELD), q = p.hands[0]; c.rotation.y = Math.PI / 2; c.position.set(...at(q[0] + 0.8, q[1] + 2, q[2])); body.add(c); }
    const s = wizStaff(body, p.glow || 0, p.light); s.position.set(...at(...h)); s.rotation.z = -tilt;
  }
  // The lines a soldier's hands grip (human's o.holds): the weapon's shaft, the bow's stave and the arrow at the string,
  // the shield's bar (the clip opening toward the shield)
  function soldierHolds(p, eq, bar, riding = false, poseFn = null, key = ''){   // poseFn(t), key: the action's pose over its cycle (a fixed grip)
    const hs = [];
    if (p.weapon) { // the weapon hand on its shaft; the other too when the pose puts it on the shaft (a spear's front hand)
      const w = V3(at(...p.weapon.hand)), d = V3(p.weapon.dir).normalize(), o = V3(at(...p.hands[0])).sub(w), off = o.addScaledVector(d, -o.dot(d)).length();
      const two = off < ar(1.5), e = p.weapon.edge;   // a blade: the fist fixed round its grip through the swing (gripRoll)
      hs.push({ at: p.weapon.hand, dir: p.weapon.dir, hand: two ? [0, 1] : 1,
        ...(e && poseFn && { edge: e, roll: gripRoll(key + two, t => { const q = poseFn(t); return { hands: q.hands, grip: q.weapon.hand, dir: q.weapon.dir, edge: q.weapon.edge || e }; }, two) }) }); }
    if (p.bow) { hs.push({ at: p.bow.grip, dir: [0, 1, 0], hand: 0 });   // the bow hand on the stave; the string hand on the arrow, while it holds one
      const g = at(...p.bow.grip), q = at(...p.bow.pull); if (p.bow.arrow || p.bow.fetched) hs.push({ at: p.bow.pull, dir: g.map((v, i) => v - q[i]), hand: 1 }); }
    if (bar && p.shieldHand) hs.push({ at: p.shieldHand, dir: [0, 1, 0], open: shieldFace(eq.shield, riding) });
    return hs;
  }
  // which way a held shield faces (model): a footman's forward, a rider's out over the horse's left flank
  const shieldFace = (kind, riding) => riding ? [Math.sin(RIDER_SHIELD_TURN), 0, -Math.cos(RIDER_SHIELD_TURN)] : kind === 'round' ? [1, 0, 0] : [Math.cos(0.3), 0, Math.sin(0.3)];
  // A shield hung from the bar its hand grips: the bar on the hand point H (model), the face toward F, two pegs to the boards
  function barShield(g, kind, H, F, tc){
    const round = kind === 'round', d = ar(round ? 2.1 : 1.6), y0 = round ? 0 : ar(0.5), k = round ? 0 : 2;
    const sh = round ? roundShield(g, [H[0] + F[0] * d, H[1] - y0, H[2] + F[2] * d], tc) : kiteShield(g, [H[0] + F[0] * d, H[1] - y0, H[2] + F[2] * d], tc);
    sh.rotation.y = round ? Math.atan2(-F[2], F[0]) : Math.atan2(F[0], F[2]);                      // (round faces its +x, the kite its +z)
    const pt = (y, z) => [0, y0 + y, 0].map((v, i) => i === k ? z : v);
    for (const y of [-1.9, 1.9]) pole(sh, '#5c3d24', pt(ar(y), -d), pt(ar(y), -d * 0.15), ar(0.45));
    pole(sh, '#5c3d24', pt(-ar(2.2), -d), pt(ar(2.2), -d), ar(0.7));
    return sh;
  }
  // The 2D sword in the round (SWORD_ART, render-units): the blade a flat diamond in section, a ridge down each face; the
  // curved guard in the blade's own plane; a leather grip and a round pommel. Built with the grip's middle at the origin —
  // that's where the fist closes — then stood along `dir`.
  // edge: the way its cutting edge faces (made square to dir) — a swing leads with the edge; else the plain turn to dir
  function sword(g, hand, tier = 0, dir = [0.75, 0.66, 0], edge = null){ // held out in front, tipped forward — clear of the face
    const sw = new THREE.Group(), k = UNIT_SCALE / PX, Q = SWORD_ART[tier] || SWORD_ART[0], B = Q.blade, part = (geo, col) => { const m = new THREE.Mesh(own(geo), mat(col)); m.userData.hullGeo = geo; sw.add(m); };
    part(leafGeo(B, 0.75), Q.steel);
    const half = [...Q.guard.lo, ...Q.guard.hi.slice().reverse()], plan = half.concat(half.slice(1, -1).reverse().map(([v, u]) => [-v, u]));
    part(new THREE.ExtrudeGeometry(new THREE.Shape(plan.map(([v, u]) => new THREE.Vector2(v * k, u * k))), { depth: 1.7 * k, bevelEnabled: false }).translate(0, 0, -0.85 * k), Q.gold);
    pole(sw, Q.grip, [0, Q.pommel[0] * k, 0], [0, 2.7 * k, 0], 0.8 * k);
    blob(sw, Q.gold, 0, Q.pommel[0] * k, 0, Q.pommel[1] * k);
    sw.position.copy(V3(hand)); const d = V3(dir).normalize();
    const x = edge && V3(edge).addScaledVector(d, -V3(edge).dot(d));
    if (x && x.lengthSq() > 1e-4) { x.normalize(); sw.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, d, x.clone().cross(d))); } // (the blade's flat lies in its local x–y: x is the edge)
    else sw.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    g.add(sw); return sw;
  }
  const spear = (g, hand) => spearAt(g, hand, [0.62, 0.78, 0]); // tilted well forward, clear of the face
  const bow = (g, hand) => drawnBow(g, hand, [hand[0] - 1, hand[1], hand[2]], 0); // at rest, bowed forward
  const roundShield = (g, at3, tc) => { // one piece (the boss centred on the face, facing +x), so it turns as a whole
    const sh = new THREE.Group(); sh.position.set(...at3); g.add(sh);
    const d = own(new THREE.CylinderGeometry(ar(4.8), ar(4.8), ar(1.2), 16).rotateZ(Math.PI / 2)), m = new THREE.Mesh(d, mat('#a5723a')); m.userData.hullGeo = d; sh.add(m);
    blob(sh, '#f5f5f0', ar(0.7), 0, 0, ar(1.6)); return sh; };
  function kiteShield(g, at3, tc){ // white kite with a team cross, face out to the side
    const sh = new THREE.Shape([[-4.2, 5.5], [-5.6, 0], [0, -8.5], [5.6, 0], [4.2, 5.5]].map(([a, b]) => new THREE.Vector2(ar(a), ar(b)))); // flat top, point down
    const geo = own(new THREE.ExtrudeGeometry(sh, { depth: ar(1), bevelEnabled: false }));
    // the back is the slab's own bottom cap, bare wood (both views) — a separate plane just behind it z-fought into a
    // white/wood flicker. Extrude's cap group holds the bottom cap's triangles first, then the top's (the face).
    const cap = geo.groups[0], half = cap.count / 2;
    geo.groups[0] = { start: cap.start, count: half, materialIndex: 2 }; geo.groups.push({ start: cap.start + half, count: half, materialIndex: 0 });
    const m = new THREE.Mesh(geo, [mat('#f5f5f0'), mat('#7a5230'), mat(SHIELD_BACK)]); m.position.set(...at3); m.userData.hullGeo = geo; g.add(m);
    boxAt(m, tc, -ar(0.85), ar(1), ar(0.85), ar(1.25), -ar(6.5), ar(5), false); boxAt(m, tc, -ar(4.4), ar(1), ar(4.4), ar(1.25), ar(1), ar(2.7), false); // the cross, on the face
    return m;
  }
  // The horse (drawMountLayer ×1.35), as one flowing cartoon: a long barrel,
  // tube legs from inside the body (knees forward, hocks back) on dark hooves,
  // a thick tube neck arching up to a long head with a lighter muzzle, leaf
  // ears, the mane along the crest, a hanging tail, a small team saddle cloth.
  // pose: legs [[hoof dx, lift] ×4] (hind −z, hind +z, fore −z, fore +z), bob (body up, art px), nod (head), tail (swing).
  // --- the character pass in 3D: the 2D prototype's shapes in the round (inserted into pov3d.js by build.py) ---
  // A limb: one smooth tapering skin along a line (pts and radii in the parent's units), round at both ends. flat: its
  // width across the plane it bends in, × its height.
  // light: a small part's few rings and sides
  function artLimb(g, col, pts, rs, flat = 1, light = false){
    const curve = new THREE.CatmullRomCurve3(pts.map(p => V3(p))), N = light ? 2 * pts.length - 2 : Math.max(6, segs(4 * (pts.length - 1))), M = light ? 6 : Math.max(8, segs(12)), CAP = light ? 1 : 3, n0 = pts.length - 1;
    const rAt = u => { const f = u * n0, i = Math.min(n0 - 1, Math.floor(f)), t = f - i; return rs[i] + (rs[i + 1] - rs[i]) * t; };
    const st = []; for (let i = 0; i <= N; i++) { const u = i / N; st.push([curve.getPoint(u), curve.getTangent(u), rAt(u)]); }
    const cap = (q, dir) => Array.from({ length: CAP }, (_, j) => { const a = (dir < 0 ? CAP - j : j + 1) / CAP * Math.PI / 2; return [q[0].clone().addScaledVector(q[1], dir * q[2] * Math.sin(a)), q[1], Math.max(1e-4, q[2] * Math.cos(a))]; });
    const rings = [...cap(st[0], -1), ...st, ...cap(st[N], 1)], P = [], I = [], side = new THREE.Vector3(0, 0, 1), up = new THREE.Vector3(), z = new THREE.Vector3();
    for (const [c, t, r] of rings) { up.crossVectors(side, t); if (up.lengthSq() < 1e-6) up.set(0, 1, 0); up.normalize(); z.crossVectors(t, up).normalize();
      for (let k = 0; k < M; k++) { const a = k / M * Math.PI * 2, u = r * Math.cos(a), w = r * flat * Math.sin(a); P.push(c.x + up.x * u + z.x * w, c.y + up.y * u + z.y * w, c.z + up.z * u + z.z * w); } }
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < M; k++) { const a = i * M + k, b = i * M + (k + 1) % M, c = a + M, d = b + M; I.push(a, b, c, b, d, c); }
    const geo = own(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setIndex(I); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat(col)); m.userData.hullGeo = geo; g.add(m); return m;
  }
  // A limb whose line changes from pose to pose (a leg, a swinging tail): a rig moves parts, not the shape baked in one,
  // so it follows this by the ring, as it does a tube's, each ring its own radius.
  function artBend(g, col, pts, rs){
    const rec = { pts: pts.map(p => V3(p)), rs, r: 1, col }, m = RIG_LIGHT ? new THREE.Object3D() : artLimb(g, col, pts, rs);
    m.userData.tubeRec = rec; if (RIG_LIGHT) g.add(m); return m;
  }
  // paint on a surface: no outline of its own
  const artDab = (...a) => { const m = blob(...a); delete m.userData.hullGeo; return m; };
  const artQuad = (a, c, b, n) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [0, 1].map(k => u * u * a[k] + 2 * u * t * c[k] + t * t * b[k]); });
  // horseKit's horse, by the 2D prototype's own numbers (artHorseRig2D): rump, barrel and chest, legs, neck and tail that
  // taper, a long wedge of a head; a cloth on its back (no saddle: leather on it reads as the horse showing through)
  const hemOf = tc => '#' + new THREE.Color(tc).multiplyScalar(0.55).getHexString();   // a team cloth's darker border (the rigs': tcw 5)
  function artHorseKit(g, coat, mane, legC, tc, muzzle = legC, pose = {}){
    const S = HORSE, k = S.k, B = pose.bob || 0, H = (x, y, z = 0) => [ax(x, k), chh(y - B, k), ar(z, k)], G = (x, y, z = 0) => [ax(x, k), chh(y, k), ar(z, k)], r = v => ar(v, k), R = vs => vs.map(r);
    S.body.forEach(([x, y, a, b, c], i) => { const m = blob(g, coat, ...H(x, y), r(a), r(b), r(c)); if (!i) m.userData.body = 'horse'; });
    const shell = (col, x0, x1, deg, up) => { const a = deg * Math.PI / 180, geo = own(new THREE.CylinderGeometry(1, 1, r(x1 - x0), 24, 1, true, Math.PI / 2 - a, 2 * a).rotateZ(Math.PI / 2)), m = new THREE.Mesh(geo, mat(col, true));
      m.position.set(...H((x0 + x1) / 2, -6.5)); m.scale.set(1, r(S.body[0][3] + 0.12 + up), r(S.body[0][4] + 0.08 + up)); m.userData.hullGeo = geo; m.userData.fpHide = true; g.add(m); return m; };
    shell(hemOf(tc), ...S.cloth.hem, 0.12); delete shell(tc, ...S.cloth.x, S.cloth.deg, 0.24).userData.hullGeo;
    S.legs.forEach(([x, z, bend], i) => {
      const [dx, lift] = (pose.legs && pose.legs[i]) || [0, 0], hy = 3.9 - lift;
      artBend(g, legC, [H(x, -5, z), G(...S.knee(x, bend, dx, lift, B), z), G(x + dx, hy, z)], R(S.legR));
      blob(g, '#241408', ...G(x + dx + S.hoof[0], hy + S.hoof[1], z), r(S.hoof[2]), r(S.hoof[3]), r(S.hoof[4])); });
    const pv = (parent, at3, name) => { const q = new THREE.Group(), inner = new THREE.Group(); q.position.set(...at3); q.name = name; inner.position.set(...at3.map(v => -v)); q.add(inner); parent.add(q); return inner; };
    const N = pv(g, H(...S.neckAt), 'horseNeck'), on = ps => ps.map(([x, y]) => H(x, y));
    artLimb(N, coat, on(artQuad(...S.neck, 6)), R(S.neckR), 0.86);
    artLimb(N, mane, on(artQuad(...S.mane, 3)), R(S.maneR.filter((_, i) => i % 2 === 0)), 0.75, true);
    S.locks.forEach(([x, y, , len], i) => { const q = new THREE.Group(); q.position.set(...H(x, y)); q.rotation.z = S.lockAt(i, pose); N.add(q);
      artLimb(q, mane, S.lockLine(len).map(([u, v]) => [r(u), -r(v), 0]), R(S.lockR), 0.8, true); });
    const poll = pv(N, H(...S.poll), 'horseHead'), head = new THREE.Group(); head.position.set(...H(...S.poll)); head.rotation.z = S.tilt - (pose.nod || 0); poll.add(head);
    const p = (x, y, z = 0) => [r(x), r(y), r(z)];
    artLimb(head, coat, S.head.map(q => p(...q)), R(S.headR), 0.9).userData.body = 'horsehead';
    blob(head, muzzle, ...p(S.muzzle[0], S.muzzle[1]), r(S.muzzle[2]), r(S.muzzle[3]), r(S.muzzle[4] * 0.95));
    for (const s of [-1, 1]) artDab(head, '#2a1a10', ...p(S.nostril[0], S.nostril[1], s * S.nostril[2]), r(S.nostril[3]), r(S.nostril[4]), r(S.nostril[3]));             // nostrils
    if (pose.bridle) { const nb = own(new THREE.TorusGeometry(r(2.1), r(0.3), 6, 20).rotateY(Math.PI / 2)), m = new THREE.Mesh(nb, mat(REIN)); m.position.set(r(4.6), -r(0.1), 0); m.scale.z = 0.93; m.userData.hullGeo = nb; head.add(m); }
    eyes(head, r(S.eye[0]), r(S.eye[1]), 0, r(2.4), r(2.35), r(2.2), ...S.eye.slice(2), r(0.55));
    for (const s of [-1, 1]) artLimb(head, coat, S.ear.map(([x, y, z]) => p(x, y, z * s)), R(S.earR), 0.7);   // pricked ears
    artLimb(head, mane, S.forelock.map(q => p(...q)), R(S.forelockR));                                     // forelock
    const tl = pose.tail || 0; artBend(pv(g, H(-8.2, -7.6), 'horseTail'), mane, on(artQuad(...S.tail(tl), 6)), R(S.tailR));
  }
  const SHEEP_WHITE = '#fbf7ea';
  // The sheep's new face on sheepModel's body: a plain round head with one short line for a mouth, a curly fringe, a tail; whiter wool
  function artSheep3D(g, tc){
    const body = g.getObjectByName('body'), neck = g.getObjectByName('neck'), hx = 0.12, hy = 0.035, wool = SHEEP_WHITE, gaia = tc === teamColor(GAIA_TEAM);
    g.traverse(o => { if (o.name === 'puff' || o.name === 'core') o.material = mat(wool); });
    blob(body, wool, -0.27, 0.31, 0, 0.055, 0.075, 0.055).name = 'puff';
    const face = neck.children[0]; face.position.set(hx, hy, 0); face.scale.set(0.106, 0.108, 0.102);
    const hs = Array.from({ length: 9 }, (_, i) => -0.36 + 0.09 * i), mouth = artLimb(neck, '#1b1815', hs.map(h => { const v = -0.45 + 0.5 * h * h; return [hx + 0.106 * Math.cos(h) * Math.cos(v), hy + 0.108 * Math.sin(v), 0.102 * Math.sin(h) * Math.cos(v)]; }), hs.map(() => 0.0045)); delete mouth.userData.hullGeo;
    const band = g.getObjectByName('band'), [[tx, ty, tz, tr], ...curls] = SHEEP_TUFT; band.material = mat(gaia ? wool : tc); band.position.set(hx + tx, hy + ty, tz); band.scale.setScalar(tr);
    for (const [x, y, z, r] of curls) blob(band, gaia ? wool : tc, (x - tx) / tr, (y - ty) / tr, (z - tz) / tr, r / tr).name = 'curl';
    return g;
  }
  // The bear's: ears with a warm hollow, a clearer muzzle, a light on its nose, eyes a little bigger
  function artBear3D(g){
    const neck = g.getObjectByName('neck'), hx = 0.13, hy = 0.02;
    for (const o of neck.children) if (o.isMesh && Math.abs(Math.abs(o.position.z) - 0.13) < 0.002 && o.position.y > hy + 0.15) { if (o.scale.x < 0.02) { o.material = mat('#a8794c'); o.position.x = hx + 0.008; o.scale.set(0.008, 0.04, 0.038); } else o.scale.set(0.042, 0.07, 0.066); }
    neck.traverse(o => { if (o.name === 'eye') o.scale.multiplyScalar(1.3); });
    artDab(neck, '#6a6a70', hx + 0.297, hy + 0.045, -0.012, 0.018, 0.01, 0.016);
    artDab(neck, '#dcb98c', hx + 0.2, hy + 0.02, 0, 0.082, 0.048, 0.075);
    return g;
  }
  function horseKit(g, coat, mane, legC, tc, muzzle = legC, pose = {}){ return artHorseKit(g, coat, mane, legC, tc, muzzle, pose); // tail, hanging (streaming at a gallop)
  }

  // A rider (legs astride — the 2D sprite had none) seated 2px back, on the horse's back (drawMountLayer: origin y −11).
  // A rider on horseKit's horse (art px): barrel centre 15.1 up, top 21.1,
  // half-width 6.35; neck and head within ±3.1 of the centre line. The torso
  // (bottom 6px above the rider's origin) sinks 1px into the saddle cloth.
  // The sword works on one side OUTSIDE the neck line (hand 6px out, the
  // blade kept ≥5px out even in a strike); the shield (if any) hangs on the
  // other arm 9px out, clear of the rider's leg and the horse's neck.
  // pose 'strike': the sword swung forward-down past the horse's head.
  function rider(tc, hat, shield, pose){
    const r = new THREE.Group(), strike = pose === 'strike';
    const hand = strike ? [9, -9, 6.5] : [6.5, -7, 6];
    const off = shield ? RIDER_SHIELD : [4.5, -6, -2.5];                         // shield grip, or the reins
    human(r, tc, { hat, riding: 1, hands: [off, hand] });
    sword(r, at(...hand), 0, strike ? [0.93, -0.3, 0.2] : [0.5, 0.84, 0.2]);
    if (shield) { const s = shieldOf({ shieldHand: off }, 'kite', true); kiteShield(r, at(...s.c), tc).rotation.y = s.th; }   // up and forward on the left
    r.position.set(ax(-0.8), (20 - 6) * UNIT_SCALE / PX, 0);
    return r;
  }
  const wheel = (g, x, y, z, r, w, col, hub) => { // an upright wheel, axle along z
    const geo = own(new THREE.CylinderGeometry(r, r, w, 16).rotateX(Math.PI / 2)), m = new THREE.Mesh(geo, [mat(col), mat(hub), mat(hub)]);
    m.position.set(x, y, z); m.userData.hullGeo = geo; g.add(m); return m;
  };
  // drawRamBody (RAM_DIM ×1.45): a plank shed on three axles of solid wheels,
  // team fascia along the eaves, the log nosing out of a dark opening.
  // The ram, built from its rigid parts — side walls, gable ends (the front with
  // the log's opening), two roof slopes with the team fascia, the log, six wheels
  // — each on its own hinge, so the living ram and its wreck are the same pieces.
  // pose: roll (wheel turn, rad; + rolls forward), log (px the log slides, +
  // forward), shake (shed jolt, px up), pitch; wreck { age (ms), weathered }:
  // drawRamCorpse's order in the round — the axles snap and the shed drops; the
  // walls and gables topple outward over their bottom edges and land flat; the
  // roof slopes keep their length as the ridge drops onto the log, so their eaves
  // swing out onto the fallen walls; the log drops out of its slings; the wheels
  // tip over their outer rims. Every fall accelerates and lands with a small
  // bounce. Weathered (the bones stage): grey.
  // The trebuchet (render-units' trebParts, the 2D's own shape), ×TREB_K: art px x forward, y up, z across → world.
  // timber's inner edges: a dark brown, not the black ink (the silhouette's hull stays black)
  let _woodInk = null; const woodInk = () => _woodInk || (_woodInk = new THREE.LineBasicMaterial({ color: 0x3a2716 }));
  function trebModel(tc, pose = {}){
    const g = new THREE.Group(), f = ax(1, TREB_K), P = v => v.map(c => c * f), root = g;
    // live (a set-up stage, trebLive moves them): the arm and the weight each in a group of its own, the straps kept rods
    const sub = {}; if (pose.live) for (const n of ['arm', 'cw']) { sub[n] = new THREE.Group(); sub[n].name = 'treb_' + n; sub[n].userData.live = true; root.add(sub[n]); }
    for (const q0 of trebParts(tc, pose)) { const q = q0, g = sub[q.g] || root;
      if (pose.live && q.strap) { const m = pole(root, q.col, P(q.rod[0]), P(q.rod[1]), q.r * f); m.name = 'treb_strap'; m.userData.live = true; m.userData.z = q.rod[0][2] * f; continue; }
      if (q.box) { const [x0, y0, z0, x1, y1, z1] = P(q.box); boxAt(g, topped(q.col, q.top), x0, z0, x1, z1, y0, y1, 'hull'); }
      else if (q.rod) pole(g, q.col, P(q.rod[0]), P(q.rod[1]), q.r * f);
      else if (q.prism) { const Q = q.prism.map(P), ctr = Q.reduce((a, v) => a.map((c, i) => c + v[i] / 8), [0, 0, 0]);   // its six faces from its corners (x·4 + y·2 + z)
        const faces = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].map(ix => { const loop = ix.map(n => Q[n]);
          const fc = loop.reduce((a, v) => a.map((c, i) => c + v[i] / 4), [0, 0, 0]); return { loop, out: fc.map((c, i) => c - ctr[i]), holes: [] }; });
        solid(g, q.col, faces, q.col === tc ? {} : { line: woodInk() }); }   // (timber in brown ink; the team's weight in black)
      else if (q.ball) blob(g, q.col, ...P(q.ball), q.r * f, q.r * f, (q.rz || q.r) * f);
      else if (q.wheel) { const wg = new THREE.Group(); wg.position.set(...P(q.wheel)); wg.rotation.set(q.tilt || 0, 0, q.roll); g.add(wg);   // (tilt: a wreck's wheel tipped flat)
        wheel(wg, 0, 0, 0, q.r * f, q.w * f, '#33261a', '#5a4630');
        blob(wg, '#a8adb3', 0, 0, Math.sign(q.wheel[2]) * q.w * f / 2, 0.9 * f, 0.9 * f, 0.35 * f); }   // (its iron hub, on the outer face: the 2D's)
    }
    return root;
  }
  // A set-up stage's model (trebModel live, built at stage s0) moved to s: the arm turned on its axle, the weight slid,
  // each strap re-laid from the arm's tail to the weight's top (trebPack's, as trebParts lays them)
  function trebLive(obj, s0, s){
    const L = obj.userData.trebLive || (obj.userData.trebLive = { arm: obj.getObjectByName('treb_arm'), cw: obj.getObjectByName('treb_cw'), straps: [] });
    if (!L.straps.length) obj.traverse(o => { if (o.name === 'treb_strap') L.straps.push(o); });
    const f = ax(1, TREB_K), H = TREB_AXLE * f, k0 = trebPack(s0), k = trebPack(s), d = k.arm - k0.arm;
    if (L.arm) { const c = Math.cos(d), sn = Math.sin(d); L.arm.rotation.z = d; L.arm.position.set(H * sn, H - H * c, 0); }   // (about the axle, (0, H))
    if (L.cw && k.cw && k0.cw) L.cw.position.set((k.cw[0] - k0.cw[0]) * f, (k.cw[1] - k0.cw[1]) * f, 0);
    if (!_tv1) { _tv1 = new THREE.Vector3(); _tv2 = new THREE.Vector3(); _tv3 = new THREE.Vector3(); }
    if (L.straps.length && k.cw) { const ca = Math.cos(k.arm), sa = Math.sin(k.arm), tail = [-TREB_ARM[1] * ca * f, (TREB_AXLE - TREB_ARM[1] * sa) * f];
      for (const m of L.straps) { const a = _tv1.set(tail[0], tail[1], m.userData.z), b = _tv2.set(k.cw[0] * f, k.cw[1] * f, m.userData.z), dv = b.sub(a), len = dv.length();
        m.position.copy(a).addScaledVector(dv, 0.5); m.scale.y = len; m.quaternion.setFromUnitVectors(_tv3.set(0, 1, 0), dv.normalize()); } }
  }
  let _tv1, _tv2, _tv3;
  function ramModel(tc, pose = {}){
    const g = new THREE.Group(), k = 1.45, X = x => ax(x, k), Yh = y => chh(-y + 5, k) - chh(5, k), R = r => ar(r, k);
    const Wr = pose.wreck, age = Wr ? Wr.age : 0, weathered = !!(Wr && Wr.weathered), cl = v => Math.max(0, Math.min(1, v));
    const fall = (a, d) => Wr ? (weathered ? 1 : cl((age - a) / d) ** 2) : 0;                                   // gravity: accelerating (0: standing)
    const bump = (a, d, amp) => Wr && !weathered && age > a && age < a + d ? amp * Math.sin((age - a) / d * Math.PI) : 0; // the landing bounce
    const L = X(12), WB = R(RAM_DIM.WB), WE = R(RAM_DIM.WE), T = R(0.9), CB = Yh(3), wallH = Yh(9) - Yh(3), rise = Yh(17) - Yh(3), RLOG = R(2.6);
    const wallC = weathered ? '#877e6c|planks' : '#987848|planks', roofC = weathered ? '#9a917f|planks' : '#b89868|planks';
    // the shed body (walls, gables, roof, log) drops as the axles give
    const shed = new THREE.Group(); g.add(shed); shed.position.y = CB * (1 - fall(260, 280)) + bump(540, 220, R(0.6)) + (pose.shake ? Yh(pose.shake) - Yh(0) : 0); shed.rotation.z = pose.pitch || 0;
    // side walls: solid plank slabs hinged at the bottom outer edge, toppling outward to lie flat
    const tw = (Math.PI / 2) * fall(560, 420) - bump(980, 200, 0.07);
    for (const s of [-1, 1]) { const pv = new THREE.Group(); pv.position.z = s * WB; pv.rotation.x = s * tw; shed.add(pv);
      boxAt(pv, wallC, -L, s > 0 ? -T : 0, L, s > 0 ? 0 : T, 0, wallH); }
    // gable ends: thick pentagons (the front with the log's opening) toppling out over their bottom edges
    const tg = (Math.PI / 2) * fall(620, 430) - bump(1050, 200, 0.07);
    for (const sA of [-1, 1]) {
      const sh = new THREE.Shape([[-WB, 0], [WB, 0], [WB, wallH], [0, rise], [-WB, wallH]].map(([z, y]) => new THREE.Vector2(z, y)));
      if (sA > 0) { const h = new THREE.Path(), hw = R(2.95), y0 = Yh(6.1) - CB, y1 = Yh(11.9) - CB; h.moveTo(-hw, y0); h.lineTo(hw, y0); h.lineTo(hw, y1); h.lineTo(-hw, y1); sh.holes.push(h); }
      const geo = own(new THREE.ExtrudeGeometry(sh, { depth: T, bevelEnabled: false }).rotateY(Math.PI / 2).translate(sA > 0 ? -T : 0, 0, 0));
      const pv = new THREE.Group(); pv.position.x = sA * L; pv.rotation.z = -sA * tg; shed.add(pv);
      const m = new THREE.Mesh(geo, mat(wallC)); m.userData.hullGeo = geo; pv.add(m); }
    // the log drops straight out of its slings
    const lf = fall(620, 430); log(shed, weathered ? '#877e6c' : TREE_BARK, X(12 + (pose.log || 0)), 0, X(12), RLOG, true, (Yh(9) - CB) * (1 - lf) + RLOG * lf + bump(1050, 220, R(0.8)), weathered ? '#9a917f' : '#8a6a4a');
    // the roof slopes: rigid slabs (length w0) whose ridge drops onto the log while the eave swings out onto the fallen wall
    const Tr = R(1), Lr = L + R(1.2), w0 = Math.hypot(WE, rise - wallH), phi0 = Math.atan2(rise - wallH, WE);
    const rf = fall(600, 520), ridgeY = rise + (2 * RLOG + Tr * 0.3 - rise) * rf + bump(1120, 220, R(0.9)), phi1 = Math.asin(Math.min(1, (2 * RLOG + Tr * 0.3 - T) / w0)), phi = phi0 + (phi1 - phi0) * rf;
    for (const s of [-1, 1]) {
      const dir = new THREE.Vector3(0, Math.sin(phi), -s * Math.cos(phi)), n = new THREE.Vector3(0, Math.cos(phi), s * Math.sin(phi)); // up the slope, and its outward face
      const E = new THREE.Vector3(0, ridgeY, s * R(0.3) * rf).addScaledVector(dir, -w0);                                          // the eave, a slope's length down from the ridge
      const sl = new THREE.Group(); sl.position.copy(E); sl.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-s, 0, 0), n, dir)); shed.add(sl); // x flipped per side keeps the basis right-handed (a mirrored one isn't a rotation)
      boxAt(sl, roofC, -Lr, 0, Lr, w0 + R(0.8), 0, Tr);                                                                           // x along the ram, z up the slope, y through the slab
      boxAt(sl, tc, -Lr - R(0.1), 0, Lr + R(0.1), R(1.3), Tr, Tr + R(0.25));                                                      // the team fascia along the eave
    }
    // the wheels: each tips over its outer rim and lies flat, one after another
    [-8, 0, 8].forEach((x, i) => { for (const s of [-1, 1]) {
      const kk = i * 2 + (s > 0 ? 1 : 0), tw2 = (Math.PI / 2) * fall(300 + kk * 55, 380) - bump(680 + kk * 55, 180, 0.08);
      const pv = new THREE.Group(); pv.position.set(X(x), 0, s * (R(RAM_DIM.WB + 0.7) + R(0.7))); pv.rotation.x = s * tw2; g.add(pv);
      const wg = new THREE.Group(); wg.position.set(0, CB, -s * R(0.7)); wg.rotation.z = -(pose.roll || 0); pv.add(wg); // spinning on its hub as the ram rolls
      wheel(wg, 0, 0, 0, R(3), R(1.4), weathered ? '#6f6858' : '#33261a', weathered ? '#8a826f' : '#5a4630');
      pole(wg, weathered ? '#8a826f' : '#5a4630', [-R(2.6), 0, s * R(0.75)], [R(2.6), 0, s * R(0.75)], R(0.35));
    } });
    return g;
  }
  // The trade cart (×1.32; render-units' cartRig2D projects this same model): an open team-walled bed on two spoked
  // wheels, the grain sack while loaded, an ox yoked ahead on shafts — built from
  // rigid parts on their own hinges (as the ram), so the living cart and its
  // wreck are the same pieces. pose: roll (wheel turn, rad), step (the ox's walk
  // phase, or null standing), load (the sack shows), wreck { age, weathered }:
  // drawTradeCartCorpse's order — the wheels tip off outward, the bed drops and
  // its walls fall open, the sack slumps out; the ox, a beat later, goes down on
  // its side (its bones at the skeleton stage). Weathered: grey.
  // The Fishing Ship: render-units' BOAT_HULL lofted into one hull (each face turned outward), its deck, a dark strake,
  // the mast and yard, the team's bellied sail; posed (bob, roll, pitch) as boatRig2D is. Art px → tiles: ax / ar.
  // A fish (the hauled catch, the one coming up in the net, the leapers): built as the animals are, of outlined ellipsoids —
  // a slim blue-grey body over a pale belly, a forked tail, a dorsal fin, an eye each side. L tiles long, head to +x, its
  // side in the x-y plane (up +y). The 2D's colours (render-terrain drawFishSide).
  function fishModel(L){
    const g = new THREE.Group(), r = v => v * L;
    blob(g, '#8fa6b2', 0, r(0.015), 0, r(0.36), r(0.13), r(0.075));                          // the body, its back
    blob(g, '#dfe7ea', r(0.03), r(-0.035), 0, r(0.3), r(0.085), r(0.068));                   // the belly
    for (const s of [-1, 1]) { const t = blob(g, '#6f8796', r(-0.43), s * r(0.07), 0, r(0.12), r(0.035), r(0.02)); t.rotation.z = -s * 0.6; }   // the tail's fork: each lobe flaring out to its tip
    const d = blob(g, '#6f8796', r(-0.02), r(0.14), 0, r(0.1), r(0.05), r(0.015)); d.rotation.z = -0.35;       // the dorsal fin
    for (const s of [-1, 1]) blob(g, '#111111', r(0.26), r(0.04), s * r(0.06), r(0.022), r(0.022), r(0.012));   // the eyes
    g.traverse(o => { if (o.isMesh) o.userData.hullGeo = null; });   // (no outline: its colours alone — as the 2D's)
    return g;
  }
  function boatModel(tc, pose = {}){
    const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const T = ([x, y, z]) => new THREE.Vector3(ax(x * BOAT_K), ar(y * BOAT_K), ar(z * BOAT_K));
    // an open hull: its outer planking and bottom, a rim along the gunwale, the inside of its planking down to a floor
    // (BOAT_FLOOR: its crew stands on it, below the gunwale) — each face turned to the side it's seen from
    const n = BOAT_HULL.length, FL = BOAT_FLOOR, IN = 0.86, pts = [];
    BOAT_HULL.forEach(([x, w, y]) => pts.push(T([x, y, -w]), T([x, 0, -w * BOAT_FLARE]), T([x, 0, w * BOAT_FLARE]), T([x, y, w]),
      T([x, y, -w * IN]), T([x, FL, -w * BOAT_FLARE * IN]), T([x, FL, w * BOAT_FLARE * IN]), T([x, y, w * IN])));
    const GP = 0, WP = 1, WS = 2, GS = 3, IP = 4, FP = 5, FS = 6, IS = 7, at = (i, k) => i * 8 + k;
    const groups = [[], [], [], []], outer = [];   // (hull / rim / the inside / the floor; outer: the closed shell its outline wraps)
    const face = (q, d, g, shell) => { const [A, B, C] = q.map(i => pts[i]), nn = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A));
      const r = nn.dot(new THREE.Vector3(...d)) < 0 ? q.slice().reverse() : q, tri = [r[0], r[1], r[2], r[0], r[2], r[3]];
      if (g != null) groups[g].push(...tri); if (shell) outer.push(...tri); };
    for (let i = 0; i + 1 < n; i++) { const j = i + 1;
      face([at(i, GP), at(j, GP), at(j, WP), at(i, WP)], [0, 0, -1], 0, true); face([at(i, GS), at(j, GS), at(j, WS), at(i, WS)], [0, 0, 1], 0, true);
      face([at(i, WP), at(j, WP), at(j, WS), at(i, WS)], [0, -1, 0], 0, true);
      face([at(i, GP), at(j, GP), at(j, GS), at(i, GS)], [0, 1, 0], null, true);                                   // (the shell's lid)
      face([at(i, GP), at(j, GP), at(j, IP), at(i, IP)], [0, 1, 0], 1); face([at(i, GS), at(j, GS), at(j, IS), at(i, IS)], [0, 1, 0], 1);
      face([at(i, IP), at(j, IP), at(j, FP), at(i, FP)], [0, 0, 1], 2); face([at(i, IS), at(j, IS), at(j, FS), at(i, FS)], [0, 0, -1], 2);
      face([at(i, FP), at(j, FP), at(j, FS), at(i, FS)], [0, 1, 0], 3); }
    // its floor's planks (render-units BOAT_SPEC.planks): seams fore and aft, thin dark strips a hair proud of the wood
    { const sp = [], si = [], t = ar(0.22 * BOAT_K), up = ar(0.12 * BOAT_K);
      for (const f of BOAT_SPEC.planks.deck) for (let i = 0; i + 1 < n; i++) { const b = sp.length, at = (q, d) => { const [x, w] = BOAT_HULL[q], v = T([x, FL, w * BOAT_FLARE * IN * f]); v.y += up; v.z += d; return v; };
        sp.push(at(i, -t), at(i, t), at(i + 1, t), at(i + 1, -t)); si.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2); }
      const sg = new THREE.BufferGeometry().setFromPoints(sp); sg.setIndex(si); sg.computeVertexNormals(); body.add(new THREE.Mesh(own(sg), mat(BOAT_OPEN.seam, true))); }
    for (const [i, d] of [[0, -1], [n - 1, 1]]) {   // the transom and the bow's end: outside, rim, inside
      face([at(i, GP), at(i, WP), at(i, WS), at(i, GS)], [d, 0, 0], 0, true);
      face([at(i, GP), at(i, IP), at(i, IS), at(i, GS)], [0, 1, 0], 1);
      face([at(i, IP), at(i, FP), at(i, FS), at(i, IS)], [-d, 0, 0], 2); }
    const idx = groups.flat(), geo = new THREE.BufferGeometry().setFromPoints(pts); geo.setIndex(idx);
    { let o0 = 0; groups.forEach((gr, gi) => { geo.addGroup(o0, gr.length, gi); o0 += gr.length; }); } geo.computeVertexNormals();
    const shell = new THREE.BufferGeometry().setFromPoints(pts); shell.setIndex(outer); shell.computeVertexNormals();
    const hull = new THREE.Mesh(own(geo), [mat(BOAT_COL.hull), mat(BOAT_COL.deck), mat(BOAT_OPEN.inside), mat(BOAT_OPEN.floor)]); hull.userData.hullGeo = own(shell); body.add(hull);
    // the catch on its floor (render-units' BOAT_CATCH): a silver body and a tail a fish
    for (let i = 0; i < (pose.load || 0); i++) { const [fx, fz, fa] = BOAT_CATCH[i], f = new THREE.Group(), K = BOAT_K; f.position.copy(T([fx, FL + 1 + i * 0.45, fz])); f.rotation.y = -fa; body.add(f);   // (heaped, as the 2D's)
      const fish = fishModel(FISH_LEN); fish.rotation.x = -Math.PI / 2; f.add(fish); }   // (lying on its side, as the 2D's)
    // the strake: a band just proud of each side
    const sp = [], si = [];
    for (const sd of [-1, 1]) { const o = sp.length; BOAT_HULL.forEach(([x, w, y]) => sp.push(T([x, y - 1.2, sd * (w * 0.98 + 0.25)]), T([x, y - 2.4, sd * (w * 0.93 + 0.25)])));
      for (let i = 0; i + 1 < n; i++) { const a = o + i * 2, b = a + 2; if (sd < 0) si.push(a, b, b + 1, a, b + 1, a + 1); else si.push(a, a + 1, b + 1, a, b + 1, b); } }
    const sg = new THREE.BufferGeometry().setFromPoints(sp); sg.setIndex(si); sg.computeVertexNormals(); body.add(new THREE.Mesh(own(sg), mat(BOAT_COL.strake, true)));
    // Its moving parts. Live (pose.live — the game's boats): each oar, each step of the sail's flutter and the furled roll
    // a part of its own (boatLiveParts), set every frame by boatLive — the model is built once, whatever it's doing.
    // Else (the lab's, a wreck's): as the pose says, built in.
    const [mx, mh] = BOAT_MAST, Tp = q => T(q).toArray();
    const spars = () => { pole(body, BOAT_COL.mast, Tp([mx, FL, 0]), Tp([mx, mh, 0]), ar(1.1 * BOAT_K)); pole(body, BOAT_COL.mast, Tp([BOAT_YARD.x, BOAT_YARD.y, -BOAT_SAIL.half - 1]), Tp([BOAT_YARD.x, BOAT_YARD.y, BOAT_SAIL.half + 1]), ar(BOAT_YARD.r * BOAT_K)); };
    const rock = () => { body.rotation.order = 'ZXY'; body.rotation.x = pose.roll || 0; body.rotation.z = pose.pitch || 0; body.position.y = ar(pose.bob || 0); return g; };
    if (pose.live) { if (!pose.oars) spars(); boatLiveParts(body, BOAT_SPEC, pose.oars, ar(BOAT_OAR.r * BOAT_K), (grp, flap) => boatSailInto(grp, tc, { flap }), grp => boatRollInto(grp, tc, 1)); return g; }
    // rowed (till Sails): the oars (render-units boatOars: from his hands through their oarlocks), no mast
    if (pose.oars) { for (const o of boatOars(pose, BOAT_ROW_DX)) oarInto(body, o, ar(BOAT_OAR.r * BOAT_K)); return rock(); }
    spars();
    if (pose.furl > 0) { boatRollInto(body, tc, pose.furl); if (pose.furl >= 1) return rock(); }
    boatSailInto(body, tc, pose);
    return rock();
  }
  // An oar (render-units boatOars' o, boat frame): its shaft from past his fist to short of its tip, thin (r: his fists
  // close round it), and the paddle — a flat blade on along the shaft, its slope too, wider across it (as the 2D's).
  function oarInto(parent, o, r){
    const d = o.blade.map((v, j) => v - o.lock[j]), L3 = Math.hypot(...d) || 1, u = d.map(v => v / L3), back = k => o.blade.map((v, j) => v - u[j] * k);
    pole(parent, BOAT_OAR.shaft, fA(...oarEnd(o)), fA(...back(3.2)), r);
    const c = fT(...back(1.7)), p = blob(parent, BOAT_OAR.blade, c.x, c.y, c.z, fR(2), fR(0.3), fR(1.7));
    p.rotation.order = 'YZX'; p.rotation.y = -Math.atan2(u[2], u[0]); p.rotation.z = Math.atan2(u[1], Math.hypot(u[0], u[2]));
  }
  // The Fishing Ship's sail (render-units boatSailAt: the 2D's, at half-columns — its swags; the Town Center's canvas:
  // team and tan stripes, TC_CANVAS) and, stopped, the sail rolled up under its yard (render-units boatRig2D's roll,
  // thickening as it furls: its stripes' lengths in turn, each a tapering section, round at both ends).
  const BOAT_YARD = { x: BOAT_MAST[0] + 0.6, y: BOAT_SAIL.y1 + 0.8, r: 0.8 }, BOAT_ROLL_AT = furl => { const rr = 0.35 + 0.85 * furl; return { rr, x: BOAT_YARD.x + 0.3, y: BOAT_YARD.y - BOAT_YARD.r - rr + 0.3 }; };
  function boatSailInto(parent, tc, pose){
    const vp = [], vi = [], N = 8;
    for (let j = 0; j <= 2 * N; j++) { const i = j / 2; vp.push(fT(...boatSailAt(i, false, pose)), fT(...boatSailAt(i, true, pose))); if (j) { const a = (j - 1) * 2; vi.push(a, a + 1, a + 3, a, a + 3, a + 2); } }
    const sailG = new THREE.BufferGeometry().setFromPoints(vp); sailG.setIndex(vi); sailG.computeVertexNormals();
    for (let q = 0; q < 2 * N; q++) sailG.addGroup(q * 6, 6, Math.floor(q / 4) % 2);
    const sail = new THREE.Mesh(own(sailG), [mat(tc, true), mat(TC_CANVAS.tan, true)]); sail.userData.hullGeo = sailG; parent.add(sail);
  }
  function boatRollInto(parent, tc, furl){
    const { rr, x, y } = BOAT_ROLL_AT(furl), h = BOAT_SAIL.half, rAt = z => fR(rr * (1 - 0.25 * Math.abs(z) / h)), at = z => fT(x, y, z);
    [[-h, -h / 2, tc], [-h / 2, 0, TC_CANVAS.tan], [0, h / 2, tc], [h / 2, h, TC_CANVAS.tan]].forEach(([z0, z1, col]) => {
      const geo = own(new THREE.CylinderGeometry(rAt(z1), rAt(z0), at(z1).distanceTo(at(z0)), segs(12), 1)), sec = new THREE.Mesh(geo, mat(col));
      sec.position.copy(at((z0 + z1) / 2)); sec.rotation.x = Math.PI / 2; sec.userData.hullGeo = geo; parent.add(sec); });
    for (const [z, col] of [[-h, tc], [h, TC_CANVAS.tan]]) blob(parent, col, ...at(z).toArray(), rAt(z));
  }
  // A boat's live parts (boatLive moves them; vilFrame bakes each on its own, at the model's origin): rowed, an oar a
  // station's side — 'oar' + (2·station + side), built at the stroke's start (boatOars' row 0: boatLive's reference);
  // sailed, the sail at each of its BOAT_FLAP flutter steps — 'sail' + step — and its furled roll, 'furl'.
  function boatLiveParts(body, S, oars, r, sailInto, rollInto){
    const part = name => { const grp = new THREE.Group(); grp.name = name; grp.userData.live = true; body.add(grp); return grp; };
    if (oars) { S.rows.forEach(([dx, wz], j) => boatOars({ row: 0 }, dx, wz).forEach((o, i) => oarInto(part('oar' + (j * 2 + i)), o, r))); return; }
    for (let f = 0; f < BOAT_FLAP; f++) sailInto(part('sail' + f), f / BOAT_FLAP);
    rollInto(part('furl'));
  }
  // Each frame, on the boat's own model: its oars swung to the stroke (each a turn about its oarlock from where it was
  // built — rowing, hung at a station nobody sits at, or shipped along the gunwales, fishing), or its sail at this
  // moment's flutter, gathered up to the yard as it furls, the roll swelling under it. Viewer-only.
  const boatLives = new WeakMap(); let _bl0, _bl1, _bl2;
  function boatLive(obj, e, L, tt){
    const ferry = isTransportBoat(e), S = boatSpec(e);
    let B = boatLives.get(obj);
    if (!B) { B = { oars: [], sails: [], furl: obj.getObjectByName('furl') || null }; for (let k = 0; k < S.rows.length * 2; k++) B.oars.push(obj.getObjectByName('oar' + k) || null);
      for (let f = 0; f < BOAT_FLAP; f++) B.sails.push(obj.getObjectByName('sail' + f) || null); boatLives.set(obj, B); }
    if (!_bl0) { _bl0 = new THREE.Vector3(); _bl1 = new THREE.Vector3(); _bl2 = new THREE.Vector3(); }
    if (B.oars[0]) { const row = L.rows ? boatRowT(e, tt, boatUnderWay(e)) : 0, shipped = !ferry && (L.fishing || L.laying), hangAll = L.rider && !L.rows, n = ferry ? (e.garrison || []).length : 9;
      S.rows.forEach(([dx, wz], j) => { const ref = boatOars({ row: 0 }, dx, wz), cur = boatOars(shipped ? { shipped: true } : hangAll || j >= n ? { hang: true } : { row }, dx, wz);
        for (let i = 0; i < 2; i++) { const grp = B.oars[j * 2 + i]; if (!grp) continue;
          const l0 = fT(...ref[i].lock), l1 = fT(...cur[i].lock);
          _bl0.copy(fT(...ref[i].blade)).sub(l0).normalize(); _bl1.copy(fT(...cur[i].blade)).sub(l1).normalize();
          grp.quaternion.setFromUnitVectors(_bl0, _bl1); grp.position.copy(l1).sub(_bl2.copy(l0).applyQuaternion(grp.quaternion)); } }); }
    // a Barge's ramp on its hinge (bargeRampOpen), each rope turned and drawn out from its post's top to the ramp's lip
    if (B.ramp === undefined) { B.ramp = obj.getObjectByName('ramp') || null; B.ropes = [0, 1].map(i => obj.getObjectByName('rope' + i) || null); }
    // (each baked about its own origin — the hinge, its post's top: set there and turned, every frame)
    if (B.ramp) { const o = bargeRampOpen(e), RP = BARGE_RAMP;
      B.ramp.position.copy(fT(BARGE_L, bargeRampY, 0)); B.ramp.rotation.z = bargeRampTilt(o);
      [-1, 1].forEach((sd, i) => { const grp = B.ropes[i]; if (!grp) return; const z = sd * (bargeW(RP.post) - 0.6), top = fT(RP.post, bargeRailH(RP.post) + RP.postH - 0.4, z);
        _bl0.copy(fT(...bargeRampTop(sd * 0.96))).sub(top); _bl1.copy(fT(...bargeRampTop(sd * 0.96, o))).sub(top); const k = _bl1.length() / _bl0.length();
        grp.position.copy(top); grp.quaternion.setFromUnitVectors(_bl0.normalize(), _bl1.normalize()); grp.scale.set(k, k, k); }); }
    if (B.furl) { const k = ferry ? (boatFurl(e) > 0.5 ? 1 : 0) : boatFurl(e), step = Math.round(boatFlap(tt) * BOAT_FLAP) % BOAT_FLAP, sy = Math.max(0.02, 1 - k), Y = fR(BOAT_SAIL.y1);
      B.sails.forEach((grp, f) => { if (!grp) return; grp.visible = k < 1 && f === step; if (!ferry) { grp.scale.y = sy; grp.position.y = Y * (1 - sy); } });   // (furling: its foot gathered up to the yard)
      B.furl.visible = k > 0;
      if (!ferry) { const a = BOAT_ROLL_AT(1), sc = BOAT_ROLL_AT(k).rr / a.rr, c = fT(a.x, a.y, 0); B.furl.scale.set(sc, sc, 1); B.furl.position.set(c.x * (1 - sc), c.y * (1 - sc), 0); } }
  }
  // ---- The Ferry: a longship (render-units FERRY_SPEC: its hull in 2D, FERRY_SEATS) ----
  const FM = { hull: '#7a5534', strake: '#5c3d22', inside: '#5e4329', deck: '#a8845a', mast: '#6e5138', post: '#70502f', seam: '#b9966a', iron: '#8d8f8c' };
  const fT = (x, y, z) => new THREE.Vector3(ax(x * BOAT_K), ar(y * BOAT_K), ar(z * BOAT_K)), fA = (x, y, z) => fT(x, y, z).toArray(), fR = r => ar(r * BOAT_K);
  // An open hull lofted from cross-sections S = [[x, half-beam at the gunwale, gunwale height]] stern to bow (art px before
  // BOAT_K, as BOAT_HULL): its planking flaring out from the waterline, a rim, the inside down to a floor (or a deck) at o.floor.
  function ferryLoft(body, S, o = {}){
    const n = S.length, FL = o.floor == null ? 1.6 : o.floor, IN = o.inner || 0.88, FLR = o.flare || 0.72, pts = [];
    S.forEach(([x, w, y]) => { const wf = w * (FLR + (1 - FLR) * Math.min(1, FL / y)) * IN;   // (the floor's half-width: the inside of the wall at its height)
      pts.push(fT(x, y, -w), fT(x, 0, -w * FLR), fT(x, 0, w * FLR), fT(x, y, w), fT(x, y, -w * IN), fT(x, FL, -wf), fT(x, FL, wf), fT(x, y, w * IN)); });
    const GP = 0, WP = 1, WS = 2, GS = 3, IP = 4, FP = 5, FS = 6, IS = 7, at = (i, k) => i * 8 + k, groups = [[], [], [], []], outer = [];
    const face = (q, d, g, shell) => { const [A, B, C] = q.map(i => pts[i]), nn = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A));
      const r = nn.dot(new THREE.Vector3(...d)) < 0 ? q.slice().reverse() : q, tri = [r[0], r[1], r[2], r[0], r[2], r[3]];
      if (g != null) groups[g].push(...tri); if (shell) outer.push(...tri); };
    for (let i = 0; i + 1 < n; i++) { const j = i + 1;
      face([at(i, GP), at(j, GP), at(j, WP), at(i, WP)], [0, 0, -1], 0, true); face([at(i, GS), at(j, GS), at(j, WS), at(i, WS)], [0, 0, 1], 0, true);
      face([at(i, WP), at(j, WP), at(j, WS), at(i, WS)], [0, -1, 0], 0, true); face([at(i, GP), at(j, GP), at(j, GS), at(i, GS)], [0, 1, 0], null, true);
      face([at(i, GP), at(j, GP), at(j, IP), at(i, IP)], [0, 1, 0], 1); face([at(i, GS), at(j, GS), at(j, IS), at(i, IS)], [0, 1, 0], 1);
      face([at(i, IP), at(j, IP), at(j, FP), at(i, FP)], [0, 0, 1], 2); face([at(i, IS), at(j, IS), at(j, FS), at(i, FS)], [0, 0, -1], 2);
      face([at(i, FP), at(j, FP), at(j, FS), at(i, FS)], [0, 1, 0], 3); }
    for (const [i, d] of [[0, -1], [n - 1, 1]]) { face([at(i, GP), at(i, WP), at(i, WS), at(i, GS)], [d, 0, 0], 0, true);
      face([at(i, GP), at(i, IP), at(i, IS), at(i, GS)], [0, 1, 0], 1); face([at(i, IP), at(i, FP), at(i, FS), at(i, IS)], [-d, 0, 0], 2); }
    const idx = groups.flat(), geo = new THREE.BufferGeometry().setFromPoints(pts); geo.setIndex(idx);
    { let o0 = 0; groups.forEach((gr, gi) => { geo.addGroup(o0, gr.length, gi); o0 += gr.length; }); } geo.computeVertexNormals();
    const shell = new THREE.BufferGeometry().setFromPoints(pts); shell.setIndex(outer); shell.computeVertexNormals();
    const hull = new THREE.Mesh(own(geo), [mat(o.hull || FM.hull), mat(o.deck || FM.deck), mat(o.open ? o.open.inside : o.inside || FM.inside), mat(o.open ? o.open.floor : o.deck || FM.deck)]); hull.userData.hullGeo = own(shell); body.add(hull);
    if (o.strake !== false) { const sp = [], si = [];   // a darker band just proud of each side, below the rim
      for (const sd of [-1, 1]) { const b = sp.length; S.forEach(([x, w, y]) => sp.push(fT(x, y - 1.0, sd * (w * 0.985 + 0.25)), fT(x, y - 2.2, sd * (w * 0.95 + 0.25))));
        for (let i = 0; i + 1 < n; i++) { const a = b + i * 2, c = a + 2; if (sd < 0) si.push(a, c, c + 1, a, c + 1, a + 1); else si.push(a, a + 1, c + 1, a, c + 1, c); } }
      const sg = new THREE.BufferGeometry().setFromPoints(sp); sg.setIndex(si); sg.computeVertexNormals(); body.add(new THREE.Mesh(own(sg), mat(o.strakeCol || FM.strake, true))); }
    // planked (render-units S.planks): seams along the deck by its width and along each side by its height — thin dark
    // strips a hair proud of the wood, one mesh
    if (o.planks) { const sp = [], si = [], t = fR(0.22), up = fR(0.12);
      const strip = (A, B, ok) => { for (let i = 0; i + 1 < n; i++) { if (ok && !ok(i)) continue; const b = sp.length; sp.push(A(i), B(i), B(i + 1), A(i + 1)); si.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2); } };
      for (const f of o.planks.deck) { const at = (i, d) => { const [x, w, y] = S[i], wf = w * (FLR + (1 - FLR) * Math.min(1, FL / y)) * IN, p = fT(x, FL, wf * f); p.y += up; p.z += d; return p; }; strip(i => at(i, -t), i => at(i, t)); }
      for (const sd of [-1, 1]) for (const hy of o.planks.side) { const at = (i, d) => { const [x, w, y] = S[i], h = hy + d, p = fT(x, h, sd * (w * FLR + (w - w * FLR) * h / y)); p.z += sd * up; return p; };
        strip(i => at(i, -0.14), i => at(i, 0.14), i => hy <= S[i][2] - 2.8 && hy <= S[i + 1][2] - 2.8); }
      const sg = new THREE.BufferGeometry().setFromPoints(sp); sg.setIndex(si); sg.computeVertexNormals(); body.add(new THREE.Mesh(own(sg), mat(o.open ? o.open.seam : FM.strake, true))); }
    return hull;
  }
  // sections from a half-beam and a sheer by x (stern −L0 .. bow L1), n stations
  const ferryLines = (x0, x1, n, w, y) => Array.from({ length: n }, (_, i) => { const x = x0 + (x1 - x0) * i / (n - 1); return [x, w(x), y(x)]; });
  // a swept timber (stem/stern post, curl): a tube along the points, its own outline
  function ferryTube(body, P, r, col){ const c = new THREE.CatmullRomCurve3(P.map(p => fT(...p))), g = new THREE.TubeGeometry(c, 20, fR(r), 8, false);
    const m = new THREE.Mesh(own(g), mat(col)); m.userData.hullGeo = own(g); body.add(m); return m; }
  // A square sail on its mast (the Boat's: team and tan stripes, bellied forward by the wind); furled: brailed up to its yard.
  // (part: 'spars' its mast and yard alone, 'cloth' the sail or — pose.furl — its roll alone; none: all of it)
  function ferrySquare(body, tc, s, pose, part){
    if (part !== 'cloth') { pole(body, FM.mast, fA(s.x, s.foot, 0), fA(s.x, s.top, 0), fR(1.25));
      pole(body, FM.mast, fA(s.x + 0.7, s.y1 + 0.6, -s.half - 1), fA(s.x + 0.7, s.y1 + 0.6, s.half + 1), fR(0.85)); }
    if (part === 'spars') return;
    if (pose.furl) { const h = s.half, rr = 1.2 * (s.roll || 1), at = z => fT(s.x + 1, s.y1 + 0.6 - 0.85 - rr + 0.3, z), rAt = z => fR(rr * (1 - 0.25 * Math.abs(z) / h));   // (the Boat's roll: its stripes, no ties)
      [[-h, -h / 2, tc], [-h / 2, 0, TC_CANVAS.tan], [0, h / 2, tc], [h / 2, h, TC_CANVAS.tan]].forEach(([z0, z1, col]) => {
        const geo = own(new THREE.CylinderGeometry(rAt(z1), rAt(z0), at(z1).distanceTo(at(z0)), 12, 1)), sec = new THREE.Mesh(geo, mat(col));
        sec.position.copy(at((z0 + z1) / 2)); sec.rotation.x = Math.PI / 2; sec.userData.hullGeo = geo; body.add(sec); });
      for (const [z, col] of [[-h, tc], [h, TC_CANVAS.tan]]) blob(body, col, ...at(z).toArray(), rAt(z));
      return; }
    const fill = pose.sail == null ? 1 : pose.sail, N = 8, vp = [], vi = [];
    for (let i = 0; i <= N; i++) { const z = -s.half + 2 * s.half * i / N, f = 1 - (2 * i / N - 1) ** 2, b = s.belly * fill, r = 0.25 * Math.sin(2 * Math.PI * ((pose.flap || 0) + i / N * 0.75));
      vp.push(fT(s.x + 1 + b * f, s.y1, z), fT(s.x + 1 + b * 1.35 * f + r, s.y0, z * 0.93)); if (i) { const a = (i - 1) * 2; vi.push(a, a + 1, a + 3, a, a + 3, a + 2); } }
    const g = new THREE.BufferGeometry().setFromPoints(vp); g.setIndex(vi); g.computeVertexNormals();
    for (let q = 0; q < N; q++) g.addGroup(q * 6, 6, Math.floor(q / 2) % 2);
    const sail = new THREE.Mesh(own(g), [mat(tc, true), mat(TC_CANVAS.tan, true)]); sail.userData.hullGeo = g; body.add(sail);
  }
  function ferryShield(body, tc, x, y, z, sd, r){ blob(body, tc, ...fA(x, y, z), fR(r), fR(r), fR(0.45)); blob(body, FM.iron, ...fA(x, y, z + sd * 0.5), fR(r * 0.3), fR(r * 0.3), fR(0.4)); }
  // the oars of one rowing station (render-units boatOars, moved along the hull to station x)
  function ferryOars(body, pose, dx, hang, lz){ for (const o of boatOars({ row: pose.row || 0, hang }, dx, lz)) oarInto(body, o, fR(0.5)); }
  function ferryModel(tc, pose){
    const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const LX = 1.2, LW = 1.15, W = x => LW * (0.7 + 8.6 * Math.pow(Math.max(0, 1 - (x / LX / 23.6) ** 2), 0.62)), cx = P => P.map(([x, y, z]) => [x * LX, y, z]);
    ferryLoft(body, ferryLines(-23 * LX, 23 * LX, 15, W, x => 4.2 + 3.6 * Math.pow(Math.abs(x) / LX / 23, 4)), { flare: 0.68, planks: FERRY_SPEC.planks, open: FERRY_SPEC.open });
    ferryTube(body, cx([[-22.6, 7.2, 0], [-24.6, 9.6, 0], [-25.8, 13, 0], [-25.2, 15.8, 0], [-23.2, 16.6, 0], [-22.1, 15.3, 0]]), 1.05, FM.post);
    ferryTube(body, cx([[22.6, 7.2, 0], [24.8, 10, 0], [26.2, 13.8, 0], [25.8, 17, 0], [23.8, 18, 0], [22.6, 16.8, 0]]), 1.05, FM.post);
    for (const sd of [-1, 1]) for (let i = 0; i < 6; i++) { const [x, y, z, r] = ferryShieldAt(i, sd); ferryShield(body, i % 2 ? TC_CANVAS.tan : tc, x, y, z, sd, r); }   // (render-units ferryShieldAt: hung from the rail)
    const SQ = { x: -1, foot: 1.6, top: 31, y0: 10.5, y1: 27, half: 11, belly: 3.2 };
    if (pose.live) { if (!pose.oars) ferrySquare(body, tc, SQ, {}, 'spars');   // (its moving parts: boatModel's)
      boatLiveParts(body, FERRY_SPEC, pose.oars, fR(0.5), (grp, flap) => ferrySquare(grp, tc, SQ, { flap }, 'cloth'), grp => ferrySquare(grp, tc, SQ, { furl: true }, 'cloth')); return g; }
    if (pose.oars) FERRY_SPEC.rows.forEach(([x, wz], j) => ferryOars(body, pose, x, !!pose.hang || j >= (pose.rowers == null ? 9 : pose.rowers), wz));
    else ferrySquare(body, tc, SQ, { ...pose, furl: (pose.furl || 0) > 0.5 });
    body.rotation.order = 'ZXY'; body.rotation.x = pose.roll || 0; body.rotation.z = pose.pitch || 0; body.position.y = ar(pose.bob || 0);
    return g;
  }

  // ---- The Barge: a landing barge (render-units BARGE_SPEC: its hull, rail and ramp in 2D; bargeStow: its load) ----
  function bargeModel(tc, pose){
    const g = new THREE.Group(), body = new THREE.Group(), S = BARGE_SPEC, SQ = { x: S.mast[0], foot: S.mastFoot, top: S.mast[1], ...S.sail }, R = BARGE_RAIL, RP = BARGE_RAMP, T = BARGE_STAND; g.add(body);
    ferryLoft(body, S.hull, { flare: S.flare, floor: S.floor, inner: 0.9, planks: S.planks });
    for (const sd of [-1, 1]) { for (let i = 0; i <= R.n; i++) { const [x, y, z] = bargeRailAt(i, sd); pole(body, FM.post, fA(x, y - 0.5, z), fA(x, y + R.h, z), fR(0.6), 'post'); }
      for (let i = 0; i < R.n; i++) { const a = bargeRailAt(i, sd), b = bargeRailAt(i + 1, sd); pole(body, FM.strake, fA(a[0], a[1] + R.h, a[2]), fA(b[0], b[1] + R.h, b[2]), fR(0.55), 'post'); } }
    // the bow ramp: raised under way, on its ropes from a post each side
    // the stand aft (BARGE_STAND): the raised deck its mast is stepped on, a rail round its outer sides
    { const B = (col, x0, x1, y0, y1, hw) => boxAt(body, col, fT(x0, 0, 0).x, -fR(hw), fT(x1, 0, 0).x, fR(hw), fR(y0), fR(y1));
      B(FM.strake, T.x0, T.x1, S.floor, T.y - 0.9, T.half); B(FM.deck, T.x0 - 0.6, T.x1 + 0.5, T.y - 0.9, T.y, T.half + 0.6);
      for (const f of [-0.5, 0, 0.5]) boxAt(body, FM.strake, fT(T.x0 - 0.6, 0, 0).x, fR(T.half * f - 0.18), fT(T.x1 + 0.5, 0, 0).x, fR(T.half * f + 0.18), fR(T.y), fR(T.y + 0.1), false);
      const c = [[T.x1, -T.half], [T.x0, -T.half], [T.x0, T.half], [T.x1, T.half]];
      for (const [x, z] of c) pole(body, FM.post, fA(x, T.y, z), fA(x, T.y + T.rail, z), fR(0.6), 'post');
      for (let i = 0; i < 3; i++) pole(body, FM.strake, fA(c[i][0], T.y + T.rail, c[i][1]), fA(c[i + 1][0], T.y + T.rail, c[i + 1][1]), fR(0.5), 'post'); }
    // (hinge and ropes are live parts — boatLive lets the ramp down by land: 'ramp', and 'rope0/1' each from its post's top)
    { const hinge = new THREE.Group(), L = fT(RP.len, 0, 0).x, hw = fR(RP.half), th = fR(0.6); hinge.name = 'ramp'; hinge.userData.live = true; hinge.position.copy(fT(BARGE_L, bargeRampY, 0)); hinge.rotation.z = RP.tilt; body.add(hinge);
      boxAt(hinge, FM.deck, 0, -hw, L, hw, -th, th); for (const f of [0.25, 0.5, 0.75]) boxAt(hinge, FM.strake, L * f - th, -hw, L * f + th, hw, th, th * 2, false);
      [-1, 1].forEach((sd, i) => { const z = sd * (bargeW(RP.post) - 0.6), y = bargeRailH(RP.post), top = fT(RP.post, y + RP.postH - 0.4, z);
        pole(body, FM.post, fA(RP.post, y, z), fA(RP.post, y + RP.postH, z), fR(0.75), 'post');
        const rope = new THREE.Group(); rope.name = 'rope' + i; rope.userData.live = true; rope.position.copy(top); body.add(rope);
        pole(rope, TC_CANVAS.tan, [0, 0, 0], fT(...bargeRampTop(sd * 0.96)).sub(top).toArray(), fR(0.28)); }); }
    if (pose.live) { ferrySquare(body, tc, SQ, {}, 'spars');   // (its moving parts: boatModel's — its sail alone, never oars)
      boatLiveParts(body, S, false, fR(0.5), (grp, flap) => ferrySquare(grp, tc, SQ, { flap }, 'cloth'), grp => ferrySquare(grp, tc, SQ, { furl: true }, 'cloth')); return g; }
    ferrySquare(body, tc, SQ, { ...pose, furl: (pose.furl || 0) > 0.5 });
    body.rotation.order = 'ZXY'; body.rotation.x = pose.roll || 0; body.rotation.z = pose.pitch || 0; body.position.y = ar(pose.bob || 0);
    return g;
  }

  // render-rigs' cartShape, built: each frame a group, its parts in it
  function cartModel(tc, pose = {}){
    const g = new THREE.Group(), S = cartShape(pose), u = UNIT_SCALE / PX, C = CART.col, G = c => S.grey ? CART_GREY : c, TC = S.grey ? CART_GREY_TC : tc, at = new Map(), sc = p => p.map(v => v * u);
    const frame = m => { let f = at.get(m); if (!f) { const o = m(0, 0, 0), [x, y, z] = [m(1, 0, 0), m(0, 1, 0), m(0, 0, 1)].map(q => new THREE.Vector3(...q.map((v, i) => v - o[i])).normalize());
        f = new THREE.Group(); f.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); f.position.set(...sc(o)); g.add(f); at.set(m, f); } return f; };
    const ball = (m, col, b) => blob(frame(m), col, ...sc(b)), box = (m, col, [x0, y0, z0, x1, y1, z1], ink) => boxAt(frame(m), col, x0 * u, z0 * u, x1 * u, z1 * u, y0 * u, y1 * u, ink);
    const limb = (col, pts, r, light) => artLimb(g, col, pts.map(sc), Array.isArray(r) ? sc(r) : pts.map(() => r * u), 1, light), rod = (col, a, b, r) => pole(g, col, sc(a), sc(b), r * u);
    const ring = (m, col, x, y, R, r, flat) => { const t = new THREE.TorusGeometry(R * u, r * u, flat ? 6 : 8, flat ? 14 : 28); if (flat) t.rotateX(Math.PI / 2); const o = new THREE.Mesh(own(t), mat(col)); o.position.set(x * u, y * u, 0); o.userData.hullGeo = t; frame(m).add(o); };
    box(S.bed, topped(G(C.floor), G(C.floorTop)), S.floor); for (const w of S.walls) box(w.m, topped(TC, G(C.rail)), w.box, 'hull');
    if (S.sack) { const { m, belly, neck, cord: [x, y, R, r], tuft } = S.sack; for (const b of [belly, neck, tuft]) ball(m, S.grey ? CART_GREY_SACK : C.sack, b); ring(m, G(C.cord), x, y, R, r, true); }
    for (const { m } of S.wheels) { const R = (CART.wheel - CART.rim) * CART.k, f = frame(m); ring(m, G(C.rim), 0, 0, R, CART.rim * CART.k); ball(m, G(C.spoke), [0, 0, 0, ...CART.hub.map((v, i) => v * CART.k * (i === 2 ? 1.5 : 1))]);
      for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3, x = Math.cos(a) * R * u, y = Math.sin(a) * R * u; pole(f, G(C.spoke), [-x, -y, 0], [x, y, 0], CART.spoke * CART.k * u); } }
    for (const s of S.shafts) rod(G(C.shaft), s[0], s[2], CART.shaft * CART.k);
    if (S.bones) { frame(S.bones).add(bonesModel(OX_BONES)); return g; }
    const o = S.ox, c = OX.col;
    for (const b of o.body.balls) ball(o.body.m, c.coat, b);
    for (const l of o.legs) { limb(c.leg, l.pts, l.r); ball(l.m, c.hoof, l.hoof); }
    limb(c.coat, o.neck.pts, o.neck.r); ball(o.headM, c.coat, o.head); ball(o.headM, c.muzzle, o.muzzle);
    o.eyes.forEach((e, i) => { artDab(frame(o.headM), c.eye, ...sc(e)); limb(c.horn, o.horns[i], o.hornR); ball(o.ears[i].m, c.coat, o.ears[i].ball); });
    limb(c.muzzle, o.tail, o.tailR); ball(o.tuft.m, c.tuft, o.tuft.ball);
    rod(C.shaft, o.yoke.rod[0], o.yoke.rod[2], o.yoke.r); for (const b of o.yoke.bows) rod(C.shaft, b[0], b[2], o.yoke.bowR);
    return g;
  }
  // ---- Villager tools and loads (the 2D work tools: axe, pick, mallet, scythe) ----
  // A tool is built along its handle (+y), grip centre at the origin, then
  // stood along `dir` at the hands' midpoint — so both fists close on the handle.
  const HANDLE = '#8B4513', TOOL_STEEL = '#b8bfc6';
  // Upgrades: double (Double-Bit Axe: a second blade mirrored on the back),
  // bright (Gold Mining pick / Horse Collar scythe: polished steel).
  function tool(g, kind, grip, dir, up = {}, edge){ // edge: which way the head faces (the blade leads the swing)
    const t = new THREE.Group(), k = UNIT_SCALE / PX, K = v => v * k;
    const len = kind === 'scythe' ? 17 : 13;
    pole(t, HANDLE, [0, K(-len * 0.45), 0], [0, K(len * 0.55), 0], K(0.8));
    const top = K(len * 0.55);
    if (kind === 'axe') { // a flat wedge blade off one side of the handle top
      const sh = new THREE.Shape([[0.3, 1.8], [4.6, 3.2], [5, 0], [4.6, -3.2], [0.3, -1.4]].map(([x, y]) => new THREE.Vector2(K(x), K(y))));
      const geo = own(new THREE.ExtrudeGeometry(sh, { depth: K(0.7), bevelEnabled: false }).translate(0, 0, -K(0.35)));
      const m = new THREE.Mesh(geo, mat(TOOL_STEEL)); m.position.set(0, top - K(1.5), 0); m.userData.hullGeo = geo; m.userData.hullW = HULL * 0.3; t.add(m); // a thin blade keeps a thin outline (edge-on, a full one flashes as a dark sliver)
      if (up.double) { const m2 = new THREE.Mesh(geo, m.material); m2.position.copy(m.position); m2.rotation.y = Math.PI; m2.userData.hullGeo = geo; m2.userData.hullW = HULL * 0.3; t.add(m2); } // the second bit, mirrored
    }
    const steel = up.bright ? '#f2f6fb' : TOOL_STEEL;
    if (kind === 'pick') tube(t, steel, [K(-4.2), top - K(1.4), 0], [0, top + K(1.2), 0], [K(4.6), top - K(1.4), 0], K(0.7)); // a curved double point across the top
    if (kind === 'mallet') { const b = new THREE.Mesh(own(new THREE.CylinderGeometry(K(2.2), K(2.2), K(7.5), 14).rotateZ(Math.PI / 2)), mat('#b08850')); b.position.set(0, top, 0); b.userData.hullGeo = b.geometry; b.userData.hullW = HULL * 0.45; t.add(b); } // a fat wooden barrel head, lightly outlined (its hard end edges would thicken a full one)
    // a long curved blade off the top of the snath; mowing (up.mow, the snath
    // pointing down), it lies nearly flat so the tip doesn't curl up off the ground
    if (kind === 'scythe') tube(t, steel, [0, top, 0], [K(5), top + K(up.mow ? 1.2 : 1.5), 0], [K(10), top + K(up.mow ? 0.8 : -3.5), 0], K(0.6));
    const Y = V3(dir).normalize();
    t.position.copy(V3(grip)).addScaledVector(Y, K(up.out || 0)); // up.out: hands toward the handle's end — the head swings wider
    if (edge) { // local +y along the handle, local +x (the blade side) toward edge
      const Xv = V3(edge).addScaledVector(Y, -V3(edge).dot(Y)).normalize(), Z = new THREE.Vector3().crossVectors(Xv, Y);
      t.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(Xv, Y, Z));
    } else t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), Y);
    g.add(t); return t;
  }
  // Loads carried overhead in both hands (the 2D CARRY_UP ~20px): logs, stone,
  // gold, and the three foods — a wheat sheaf, a wool bundle, a heap of berries.
  function load(g, kind, at3, sc = 1.5, logs = LOAD_LOGS){
    const L = new THREE.Group(), K = v => ar(v * sc); L.position.set(...at3); g.add(L); // loads exaggerated, cartoon-big
    if (kind === 'wood') for (const [y, z] of logs) log(L, TREE_BARK, 0, K(z), K(13), K(1.9), true, K(y), TREE_CUT);
    if (kind === 'stone') for (const [x, y, z] of [[-2, 0, 0], [2, 0.2, 0.6], [0, 3, 0.2]]) boxAt(L, '#9d9d9d', K(x - 2.1), K(z - 2.1), K(x + 2.1), K(z + 2.1), K(y - 1.6), K(y + 1.6));
    if (kind === 'gold') for (const [x, y, z] of [[-2, 0, 0], [2, 0, 0.6], [0, 0, -2], [0, 2.1, 0.2], [1.1, 1.6, 1.8]]) blob(L, '#e8b90f', K(x), K(y), K(z), K(1.9));
    if (kind === 'food') { // a wheat sheaf: nine stalks pinched at the tie, fanning to grain heads at one end and stubble at the other
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const pin = [0, K(a * 0.35), K(b * 0.35)], head = [K(5.2), K(a * 1.9), K(b * 1.9)];
        pole(L, '#d4ab2c', [K(-4), K(a * 0.9), K(b * 0.9)], pin, K(0.5));               // stubble end
        pole(L, '#d4ab2c', pin, head, K(0.5));                                          // up to the head
        const h = blob(L, '#e8c84a', head[0] + K(1.2), head[1] * 1.12, head[2] * 1.12, K(1.7), K(0.85), K(0.85));
        h.rotation.z = a * 0.3; h.rotation.y = -b * 0.3;
      }
      const tie = new THREE.Mesh(own(new THREE.TorusGeometry(K(0.9), K(0.4), 6, 14).rotateY(Math.PI / 2)), mat('#8b5a2b'));
      tie.userData.hullGeo = tie.geometry; L.add(tie);                                  // the cord round the middle
    }
    if (kind === 'wool') // a fluffy bundle of fleece, like the sheep's
      for (const [x, y, z, r] of [[0, 0, 0, 2.6], [-2.2, -0.3, 0.8, 2], [2.2, -0.2, -0.6, 2.1], [0.4, 1.8, 0.2, 1.9], [-0.8, 0.2, -1.8, 1.8], [1, 0.3, 1.9, 1.8]]) blob(L, '#f2eddd', K(x), K(y), K(z), K(r));
    if (kind === 'berries') // a heap of red berries
      for (let n = 0; n < 11; n++) {
        const a = n * 2.39996, rr = n < 7 ? 1.9 : 0.9;
        blob(L, '#cc3344', K(Math.cos(a) * rr), K(n < 7 ? 0 : 1.3) + K((n % 2) * 0.3), K(Math.sin(a) * rr), K(1.05));
      }
    return L;
  }
  // A fist keeps its place round a handle (only the wrist bends, it never rolls round the grip): the side its back
  // faces, in the tool's own frame (dir, edge), fixed per action and hand. The two wrists sit either side of the handle
  // (side to side, not one over the other): the arms' mean reach turned ±80° round the handle, each out to its own side
  const gripRolls = new Map();
  function gripRoll(key, pose, pair = true){   // pair false: one hand on it, its wrist toward the arm's mean reach
    let r = gripRolls.get(key); if (r) return r;
    const d = new THREE.Vector3(), e = new THREE.Vector3(), n = new THREE.Vector3(), arm = new THREE.Vector3();
    let a = 0, b = 0, ez = 0, nz = 0;
    for (let i = 0; i < 16; i++) { const P = pose(i / 16);
      d.set(...P.dir).normalize(); e.set(...P.edge); e.addScaledVector(d, -e.dot(d)).normalize(); n.crossVectors(d, e); ez += e.z; nz += n.z;
      for (const hi of [0, 1]) { const h = P.hands[hi]; arm.set(h[0], -(h[1] + 8) * PX / HPX, h[2] - (hi ? 3.9 : -3.9)).normalize(); a += arm.dot(e); b += arm.dot(n); } }   // shoulder → hand (art → model axes)
    const th = Math.atan2(b, a), A = pair ? 80 * Math.PI / 180 : 0, side = q => Math.cos(q) * ez + Math.sin(q) * nz;   // (side: + = the right hand's, +z)
    const p = th + A, m = th - A, [left, right] = side(p) >= side(m) ? [p, m] : [m, p];   // (the wrist's way out points back toward its arm: the right fist's wrist on the left of the handle keeps the arms uncrossed)
    r = [[Math.cos(left), Math.sin(left)], [Math.cos(right), Math.sin(right)]];
    gripRolls.set(key, r); return r;
  }
  // a handle's grip end (rig px), back far enough to run through the fist; barrowHandle: that point in the pusher's
  // body frame (animFrame sets the rig at x 4.7 art px, half the body's bob up, ×1.25)
  const BARROW_H0 = [0.3, 9.62, 3.21];
  const barrowHandle = (z, bodyY) => { const K = v => v * UNIT_SCALE / PX; return [ax(4.7) + 1.25 * K(BARROW_H0[0]), bodyY * 0.5 + 1.25 * K(BARROW_H0[1]) - bodyY, z * 1.25 * K(BARROW_H0[2])]; };
  // The Wheelbarrow / Heavy Plow rig (render-units' barrowRig2D draws it in 2D): handles from the
  // villager's hands (9.2px up, ±3.1) forward to a wheel 22px ahead. The barrow
  // carries a wooden tray and the load in it; the plow swaps the tray for a
  // steel share cutting the soil. World px along +x, heights up from the ground.
  function barrowRig(g, kind, what){
    const b = new THREE.Group(), K = v => v * UNIT_SCALE / PX, wood = WOOD.plankL + '|planks'; g.add(b);
    b.scale.setScalar(1.25); b.position.x = K(1.8) * (1 - 1.25); // cartoon-big, scaled about the ground under the grips (the grips rise to 11.5)
    for (const z of [-1, 1]) pole(b, WOOD.beam, [K(BARROW_H0[0]), K(BARROW_H0[1]), z * K(BARROW_H0[2])], [K(22), K(3.6), z * K(1.6)], K(0.6)); // handles running to the axle ends, either side of the wheel
    wheel(b, K(22), K(3.6), 0, K(3.6), K(1.5), '#5a4630', '#74593a').userData.hullW = HULL * 0.45;         // a light outline on the wheel
    for (const z of [-1, 1]) delete wheel(b, K(22), K(3.6), z * K(0.9), K(1.1), K(0.4), '#3a2c1c', '#3a2c1c').userData.hullGeo; // hub caps
    pole(b, WOOD.beam, [K(22), K(3.6), -K(1.9)], [K(22), K(3.6), K(1.9)], K(0.5));                              // axle through the wheel, into both handles
    if (kind === 'barrow') {
      // An open tray, flared: a narrow base, a wide rim, the front raked forward over the wheel.
      const B = [[K(9), K(2.7), -K(2.4)], [K(16), K(2.7), -K(2.4)], [K(16), K(2.7), K(2.4)], [K(9), K(2.7), K(2.4)]];
      const T = [[K(7.5), K(7.2), -K(4)], [K(20), K(7.8), -K(4)], [K(20), K(7.8), K(4)], [K(7.5), K(7.2), K(4)]];
      const quad = (a, b2, c, d, out) => ({ loop: [a, b2, c, d], out });
      solid(b, wood, [
        quad(B[0], B[1], B[2], B[3], [0, -1, 0]),
        quad(B[0], B[1], T[1], T[0], [0, 0, -1]), quad(B[3], B[2], T[2], T[3], [0, 0, 1]),
        quad(B[1], B[2], T[2], T[1], [1, 0.5, 0]), quad(B[0], B[3], T[3], T[0], [-1, 0, 0]),
      ], { T: 0.02 });
      for (let i = 0; i < 4; i++) tube(b, WOOD.beam, T[i], [(T[i][0] + T[(i + 1) % 4][0]) / 2, (T[i][1] + T[(i + 1) % 4][1]) / 2, (T[i][2] + T[(i + 1) % 4][2]) / 2], T[(i + 1) % 4], K(0.55)); // a rounded rim
      for (const z of [-1, 1]) pole(b, WOOD.beam, [K(9.5), K(2.7), z * K(2.4)], [K(9.5), 0, z * K(2.4)], K(0.5)); // two legs to rest on
      // its inside: a boarded floor over the shell's own outline, which fills the open tray black (no hull of its own)
      { const f = new THREE.Mesh(own(new THREE.PlaneGeometry(K(10.8), K(6.6)).rotateX(-Math.PI / 2)), mat(RIG_WOOD.inside)); f.position.set(K(13.6), K(6.1), 0); b.add(f); }
      // Each load sized to sit inside the tray walls and heap over the rim.
      if (what) { const [y, sc, x = 13.5, tilt = 0] = BARROW_FIT[what]; load(b, what, [K(x), K(y), 0], sc, BARROW_LOGS).rotation.z = tilt; }
    } else {
      // A crossbar between the two handles (where they pass x 12.5), the share's standard hung from its middle.
      const u = (12.5 - 1.8) / (22 - 1.8), cy = 9.2 - 5.6 * u, cz = 3.1 - 1.5 * u;
      pole(b, WOOD.beam, [K(12.5), K(cy), -K(cz)], [K(12.5), K(cy), K(cz)], K(0.6));
      // The share: one curved steel blade sweeping down from the post and forward to
      // a point in the soil, centred under the beam.
      const blade = new THREE.Group(); blade.position.set(K(12.5), K(3), 0); b.add(blade);
      tube(blade, '#b8bfc6', [0, 0, 0], [K(1.5), -K(3), 0], [K(5.5), -K(2.8), 0], K(1.1));
      blob(blade, '#b8bfc6', K(5.9), -K(2.8), 0, K(1.4), K(0.7), K(1.1));                   // its point
      pole(b, WOOD.beam, [K(12.5), K(cy), 0], [K(12.5), K(3), 0], K(0.6));                                      // the standard down to it
    }
    return b;
  }
  const pusher = (tc, kind, what) => { // hands on the grips, pushing
    const g = new THREE.Group();
    human(g, tc, { hat: 'hair', hands: [[6.5, -6.5, -3.9], [6.5, -6.5, 3.9]], holds: [-1, 1].map((z, i) => ({ atM: barrowHandle(z, 0), dir: [20.2, -5.6, -z * 1.5], hand: i })) });
    barrowRig(g, kind, what).position.x = ax(4.7); return g;
  };
  // The Bow Saw (replaces the axe for chopping): a bowed wooden frame arching
  // over a straight bright toothed blade, comically oversized as in 2D, held
  // level at waist height by one hand on the frame's near end.
  function bowSaw(g){
    const s = new THREE.Group(); s.position.z = ar(4.2); g.add(s);               // out on the working side, clear of the face
    tube(s, HANDLE, at(4, -4.5), at(4.6, -11), at(11.5, -11), ar(0.8));        // the bowed frame, near half
    tube(s, HANDLE, at(11.5, -11), at(18.4, -11), at(19, -4.5), ar(0.8));      // far half
    const pts = [[3.4, 0]]; // the blade: a flat bright strip with a toothed lower edge
    for (let x = 3.4; x < 19.6; x += 1.35) pts.push([x + 0.45, -1.1], [x + 1.35, -0.55]);
    pts.push([19.6, -0.55], [19.6, 0.9], [3.4, 0.9]);
    const geo = own(new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(ar(x), ar(y)))), { depth: ar(0.35), bevelEnabled: false }).translate(0, 0, -ar(0.17)));
    const m = new THREE.Mesh(geo, mat('#f2f6fb')); m.position.set(0, chh(-4.5), 0); m.userData.hullGeo = geo; m.userData.hullW = HULL * 0.5; s.add(m);
    return s;
  }
  const sawyer = tc => { // one hand on the saw frame's near end, the other at rest
    const g = new THREE.Group();
    human(g, tc, { hat: 'hair', hands: [[0.9, -3.2, -5.2], [4.4, -6.2, 4.2]] });
    bowSaw(g); return g;
  };
  const worker = (tc, female, tl, up) => { // both hands on the handle, the tool held up and forward, head high
    const g = new THREE.Group(), a = [5, -5.5, 1.5], b = [7.2, -8, 1.5];                 // along the handle's line, leaning forward
    human(g, tc, female ? { hat: 'long', dress: 'tunic', hands: [a, b] } : { hat: 'hair', hands: [a, b] });
    tool(g, tl, at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1.5), [0.66, 0.75, 0], up); return g;
  };
  // Each load's half-height (art px, at the carried 1.5× size): it sits on the head's top (−18) or the ground by this.
  // (LOAD_SIT, CARRY_HANDS: render-units — the carry is shared with the 2D)
  // the load held up on the palms: each fist open up into it, thumbs in toward each other
  const CARRY_HOLDS = CARRY_HANDS.map((h, i) => ({ at: h, dir: [0, 0, -Math.sign(h[2])], open: [0, 1, 0], hand: i }));
  const carrier = (tc, what) => { // the load resting on the head, hands up steadying it at the sides
    const g = new THREE.Group(), hs = CARRY_HANDS;
    human(g, tc, { hat: 'hair', hands: hs, holds: CARRY_HOLDS });
    load(g, what, at(0.3, -21.2)); return g;
  };
  // ---- Animation mock-up: poses from a phase t in [0,1) ----
  // walk: each foot planted and sliding back under the moving body through
  // its stance half, then lifting and swinging forward; the arms swing
  // opposite the legs; the body bobs twice a stride. chop: the hands travel
  // an arc out in front of the chest on the tool side — a slow wind-up, a
  // fast strike — the axe along the arc's radius (the arms' extension).
  const walkPose = villagerWalkPose;                                             // (render-units: one walk for both views)
  const easeC = u => (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, u)))) / 2;
  const mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
  const REL = DROP_REL;                                                          // (dropPose: render-units — one throw for both views)
  // idle: breathing, the weight shifting, a slow look round.
  const idlePose = villagerIdlePose;
  // (runPose: render-units — the flee is shared with the 2D)
  // (villagerDeathPose, DIE: render-units — the death is shared with the 2D)
  // The villager's bones, lying on his back where the body fell (along −x from
  // the heels): a big skull with big sockets, a spine, two fat ribs, a pelvis,
  // arms flung out, legs — the fewest bones that read (the bear's idiom).
  // The bones of the dead (render-units' lists: HUMAN_BONES and the rest), built; u: tiles in one of their units
  function bonesModel(bones, u = UNIT_SCALE / PX, g = new THREE.Group()){
    const col = '#e8e0cc', S = q => q.map(v => v * u);
    for (const b of bones) { const [t] = b;
      if (t === 'line') { if (b[1].length > 2 || Array.isArray(b[2])) artLimb(g, b[3] || col, b[1].map(S), b[1].map((_, i) => (b[2][i] || b[2]) * u), 1, true); else pole(g, b[3] || col, S(b[1][0]), S(b[1][1]), b[2] * u); }
      else if (t === 'bone') cartoonBone(g, S(b[1]), S(b[2]), b[3] * u);
      else blob(g, t === 'hole' ? '#2a241c' : col, ...S(b.slice(1))); }
    return g; // outlined by the caller, once (a second union pass would re-order the first's outlines over the bones)
  }
  const DIE_LAB = { skel: 4800, life: 8000 };
  // A dropped weapon or tool (death): built upright on its base at the origin,
  // it leaves the hand, tips over sideways as it falls (accelerating), clatters
  // with a small bounce and lies flat. `fall`: the world direction it topples.
  // Tossed out to the side it's held on (`fall`), it spins a little in the air and clatters flat, clear of the body.
  const DROP_FALL = [0.3, 0, 0.95];
  function droppedItem(g, age, from, build, fall = DROP_FALL, travel = 0.24){
    const u = Math.max(0, Math.min(1, (age - 120) / 560)), bounce = age > 680 && age < 920 ? 1 - 0.07 * Math.sin((age - 680) / 240 * Math.PI) : 1;
    const it = new THREE.Group(); g.add(it); build(it, [fall[2], 0, -fall[0]]);
    const tip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(fall[2], 0, -fall[0]), (Math.PI / 2) * u ** 1.5 * bounce);
    it.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.9 * u).multiply(tip);          // the spin about the vertical keeps the landing flat
    const f0 = at(...from); it.position.set(f0[0] + fall[0] * travel * u, f0[1] + (ar(0.9) - f0[1]) * u * u + 0.1 * 4 * u * (1 - u), f0[2] + fall[2] * travel * u);
    return it;
  }  // the lab's compressed timeline (the game: CORPSE_SKEL / CORPSE_LIFE)
  function knife(g, hand, dir){ // a short butcher's knife: a wooden grip in the fist, the blade out along dir
    const t = new THREE.Group(), K = v => v * UNIT_SCALE / PX;
    pole(t, HANDLE, [0, K(-1.6), 0], [0, K(1.4), 0], K(0.75));
    const sh = new THREE.Shape([[-0.9, 1.4], [0.8, 1.4], [0.6, 5.2], [-0.1, 6.8], [-0.9, 5]].map(([x, y]) => new THREE.Vector2(K(x), K(y))));
    const geo = own(new THREE.ExtrudeGeometry(sh, { depth: K(0.4), bevelEnabled: false }).translate(0, 0, -K(0.2)));
    const m = new THREE.Mesh(geo, mat('#dde3ea')); m.userData.hullGeo = geo; m.userData.hullW = HULL * 0.3; t.add(m);
    t.position.copy(V3(hand)); t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), V3(dir).normalize());
    g.add(t); return t;
  }
  // Swings hold near the handle's end (the lower hand at the butt): the head
  // rides a wider, faster arc, as a real power swing.
  const HEAD_REACH = 10 + GRIP_OUT;
  // Clash check: the gap (art px) from a point of radius r to the torso and head spheres; < 0 = overlap.
  function bodyGap(pt, r){
    const d = (c, cr) => Math.hypot(pt[0] - c[0], pt[1] - c[1], pt[2] - c[2]) - cr - r;
    return Math.min(d([0, -6, 0], 4.6), d([0, -14, 0], 4));
  }
  window.__povAnimCheck = () => {
    const out = [];
    for (const [k, fn] of Object.entries({ chop: chopPose, mine: minePose, build: buildPose, mow: mowPose })) {
      let worst = Infinity, at_ = 0;
      for (let i = 0; i < 40; i++) {
        const p = fn(i / 40), L = Math.hypot(...p.dir), head = [p.grip[0] + p.dir[0] / L * HEAD_REACH, p.grip[1] - p.dir[1] / L * HEAD_REACH, p.grip[2] + p.dir[2] / L * HEAD_REACH];
        const g = Math.min(bodyGap(p.hands[0], 1.3), bodyGap(p.hands[1], 1.3), bodyGap(head, 2.5));
        if (g < worst) { worst = g; at_ = i / 40; }
      }
      out.push(k + ' min gap ' + worst.toFixed(2) + ' at t=' + at_.toFixed(2));
    }
    { let worst = Infinity, at_ = 0; // repair: one fist, choked up (the head 7.15px up the handle, the barrel ±3.75 along the face)
      for (let i = 0; i < 40; i++) { const p = repairPose(i / 40), L = Math.hypot(...p.dir), hd = [p.grip[0] + p.dir[0] / L * 7.15, p.grip[1] - p.dir[1] / L * 7.15, p.grip[2]];
        const g = Math.min(bodyGap(p.hands[1], 1.3), ...[-3.75, 0, 3.75].map(e => bodyGap([hd[0] + p.edge[0] * e, hd[1] - p.edge[1] * e, hd[2]], 2.2)));
        if (g < worst) { worst = g; at_ = i / 40; } }
      out.push('repair min gap ' + worst.toFixed(2) + ' at t=' + at_.toFixed(2)); }
    return out.join('\n');
  };
  // ---- Military (foot): militia, spearman, archer ----
  // Gear by age and the Blacksmith lines, shared with the 2D (soldierEquip):
  // helmet and shield by age; the torso by the armor line (tunic → scale →
  // chain); weapon steel by the attack line; the archer's fletching pin and
  // Castle-age quiver.
  // Armor worn over the tunic, painted on the torso: overlapping scale rows or a ring mesh, in the forge's steel.
  // The 2D armor read (drawBodyLayer): SCALE is forge-steel scallop rows over
  // the lower torso under a hard edge, the shoulders and chest left team colour;
  // CHAIN is light steel over the whole torso, finer rows, a faint team wash.
  // Canvas top = the sphere's top (SphereGeometry uv), so the rows are bands.
  const armorMats = new Map(), tcSwaps = new Map(); // tcSwaps: team-coloured materials → a maker for any team (cached poses swap them)
  const lightOf = hex => { const n = parseInt(hex.slice(1), 16), f = v => Math.round(v + (255 - v) * 0.45); // teamColorLight's mix toward white
    return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(v => f(v).toString(16).padStart(2, '0')).join(''); };
  function armorMat(kind, metal, tc){
    const key = kind + metal + tc; let m = armorMats.get(key);
    if (!m) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d');
      const row = (y0, n, r, dx, col) => { c.strokeStyle = col; c.lineWidth = 1.3; for (let i = 0; i < n; i++) for (let x = (i % 2) * dx / 2 - dx; x < 70; x += dx) { c.beginPath(); c.arc(x, y0 + i * r * 1.45, r, 0, Math.PI); c.stroke(); } };
      if (kind === 'scale') {
        c.fillStyle = tc; c.fillRect(0, 0, 64, 64);
        c.fillStyle = metal; c.fillRect(0, 30, 64, 34);
        row(31, 6, 3.2, 6.4, 'rgba(0,0,0,0.4)');
        c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(0, 29, 64, 1.6);          // the hard upper edge: a piece, not a stain
      } else {
        c.fillStyle = '#dde3ea'; c.fillRect(0, 0, 64, 64);
        c.globalAlpha = 0.2; c.fillStyle = tc; c.fillRect(0, 0, 64, 64); c.globalAlpha = 1;
        row(2, 22, 2.1, 4.2, 'rgba(0,0,0,0.33)');
      }
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(3, 1);
      m = new THREE.MeshLambertMaterial({ map: tex }); m.userData.armor = { kind, metal }; armorMats.set(key, m); tcSwaps.set(m, t => armorMat(kind, metal, t));
    }
    return m;
  }
  // A bow in the hand with its string drawn to `pull` (or resting straight):
  // two limbs curving back from the grip to the tips, the string tip → pull → tip.
  // (bowLimb, BOW_ART: the 2D's)
  function drawnBow(g, grip, pull, draw, tier = 0){
    const G = V3(grip), back = V3(pull).sub(G).setY(0); if (back.lengthSq() < 1e-8) back.set(-1, 0, 0); back.normalize();
    const Q = BOW_ART[tier], limb = bowLimb(tier, draw), on = (m, [o, u]) => G.clone().addScaledVector(back, ar(o)).add(new THREE.Vector3(0, m * ar(u), 0)), tips = [];
    for (const m of [1, -1]) { const ps = limb.map(q => on(m, q)); tips.push(ps[ps.length - 1]); artLimb(g, Q.wood, ps.map(p => p.toArray()), ps.map((_, j) => ar(0.95 - 0.4 * j / (ps.length - 1))));
      if (Q.horn) artLimb(g, Q.horn, ps.slice(-3).map(p => p.toArray()), [ar(0.68), ar(0.66), ar(0.6)]); }
    pole(g, BOW_GRIP, on(1, [0.05, 2.1]).toArray(), on(-1, [0.05, 2.1]).toArray(), ar(1.1));
    const P = tips[0].clone().lerp(tips[1], 0.5).lerp(V3(pull), Math.min(1, Math.max(0, draw) / 0.15));
    for (const tp of tips) pole(g, '#e8e8e8', tp.toArray(), P.toArray(), ar(0.22), 'line');
    return { tips, P };
  }
  // a flat blade: a half outline [across, along] art px mirrored, fullest along its middle (ridge), square-edged at its sides
  function leafGeo(half, ridge, sc = 1){ const k = sc * UNIT_SCALE / PX, n = half.length, pos = [], tri = (...q) => { for (const p of q) pos.push(p[0] * k, p[1] * k, p[2] * k); };
    const ring = half.map(([v, u], i) => { const end = i === n - 1, r = end ? 0 : ridge * (i === n - 2 ? 0.75 : 1), e = end ? 0 : 0.12; return [[v, u, e], [0, u, r], [-v, u, e], [-v, u, -e], [0, u, -r], [v, u, -e]]; });
    for (let i = 0; i + 1 < n; i++) for (let a = 0; a < 6; a++) { const b = (a + 1) % 6; tri(ring[i][a], ring[i + 1][a], ring[i][b]); if (i + 2 < n) tri(ring[i][b], ring[i + 1][a], ring[i + 1][b]); }
    for (let a = 1; a < 5; a++) tri(ring[0][0], ring[0][a], ring[0][a + 1]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(pos.length / 3 * 2, 2)); g.computeVertexNormals(); return g; }
  function arrowAt(g, nock, dir, fletched, tc){ // an arrow from the nock along dir: shaft, light-steel head, and (Fletching) two light-team vanes
    const A = ARROW_ART, a = new THREE.Group(), add = (geo, col, w) => { const m = new THREE.Mesh(own(geo), mat(col)); m.userData.hullGeo = geo; m.userData.hullW = HULL * w; a.add(m); return m; };
    a.position.copy(V3(nock)); a.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), V3(dir).normalize()); g.add(a);
    pole(a, ARROW_SHAFT, [0, 0, 0], [0, ar(14), 0], ar(A.r), 'line'); add(leafGeo(A.head, 0.9), '#dde3ea', 0.5);
    if (fletched) { const sh = new THREE.Shape(A.vane.map(([v, u]) => new THREE.Vector2(ar(v), ar(u)))), vg = new THREE.ExtrudeGeometry(sh, { depth: ar(0.15), bevelEnabled: false }).translate(0, 0, -ar(0.075));
      for (let i = 0; i < 4; i++) add(vg, lightOf(tc), 0.25).rotation.y = i * Math.PI / 2; }
  }
  function spearAt(g, hand, dir, tier = 0){
    const Q = SPEAR_ART[tier], a = new THREE.Group(), add = (geo, col) => { const m = new THREE.Mesh(own(geo), mat(col)); m.userData.hullGeo = geo; a.add(m); }, d = V3(dir).normalize();
    a.position.copy(V3(hand)); const z = new THREE.Vector3(0, 0, 1).addScaledVector(d, -d.z).normalize(); a.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(d.clone().cross(z), d, z)); g.add(a);   // (the leaf's flat to his sides)
    pole(a, '#8B4513', [0, -ar(9), 0], [0, ar(16), 0], ar(0.8)); add(leafGeo(Q.leaf, 1), Q.steel); pole(a, Q.socket, [0, ar(14.4), 0], [0, ar(17.2), 0], ar(1.1));
    if (Q.lug) { const h = Q.lug, plan = h.concat(h.slice(1, -1).reverse().map(([v, u]) => [-v, u])); add(new THREE.ExtrudeGeometry(new THREE.Shape(plan.map(([v, u]) => new THREE.Vector2(ar(v), ar(u)))), { depth: ar(1.1), bevelEnabled: false }).translate(0, 0, -ar(0.55)), Q.steel); }
  }
  function quiver(g, tc, fletched){ // on the back, slung from the right shoulder: a leather tube, fletchings showing
    const q = new THREE.Group(); q.position.set(...at(-4.2, -9, 1.5)); q.rotation.set(0.35, 0, -0.25); g.add(q);
    tube(q, '#7a5230', [0, -ar(4), 0], [0, 0, 0], [0, ar(4), 0], ar(1.5));
    for (const z of [-0.8, 0.8]) { pole(q, ARROW_SHAFT, [0, ar(3.6), ar(z)], [0, ar(5.6 + z * 0.25), ar(z)], ar(0.35), 'line'); if (fletched) blob(q, lightOf(tc), 0, ar(5.6 + z * 0.25), ar(z), ar(0.9)); } // shafts peeking out; the tech's light-team fletching
  }
  // One posed foot soldier (lab + game). Death uses the villager's staged fall,
  // the weapon (and shield) dropped beside the body.
  function soldierFrame(g, body, ut, kind, t, eq, tc, opt, who){   // eq.civ: a villager with the soldier's weapon (who: its hair and dress)
    const hat = eq.helmet === 'hood' ? 'hood' : eq.helmet;
    // the plume flutters: swaying at rest, streaming back on the march, whipping as the arrow's loosed
    const fl = kind === 'walk' ? [0.45 + 0.15 * Math.sin(4 * Math.PI * t), 0.25 * Math.sin(2 * Math.PI * t)] : kind === 'attack' && t > 0.75 ? [0.2 + 0.45 * Math.exp(-(t - 0.75) * 12) * Math.sin((t - 0.75) * 60), 0.3 * Math.sin((t - 0.75) * 40)] : [0.14 * Math.sin(4 * Math.PI * t), 0.2 * Math.sin(2 * Math.PI * t + 1)];
    const dress = eq.civ ? { ...who } : { hat, armor: eq.torso, metal: eq.metal, feather: eq.feather, flutter: fl };
    if (kind === 'die') {
      const age = t * DIE_LAB.life, { skel, life } = DIE_LAB;
      const tg = new THREE.Group(); tg.userData.fade = age < skel ? 1 : Math.max(0, Math.min(1, (life - age) / 1500)); g.add(tg);
      if (ut === 'militia') droppedItem(tg, age, [3, -6.5, 5.8], it => sword(it, [0, ar(2.7), 0], eq.weapon, [0, 1, 0]));
      if (ut === 'spearman') droppedItem(tg, age, [3, -6.5, 5.8], it => spearAt(it, [0, ar(9), 0], [0, 1, 0], eq.weapon));
      if (ut === 'archer') droppedItem(tg, age, [3, -6.5, 5.8], (it, k) => drawnBow(it, [0, ar(10.6), 0], [k[0], ar(10.6), k[2]], 0, eq.weapon)); // bent toward the tip axis: it lands flat on its side
      if (eq.shield) { const F = [0.25, 0, -0.97]; // off the shield arm to its own side; built face against the fall, so it lands face up
        droppedItem(tg, age, [4, -7, -6], it => { if (eq.shield === 'kite') kiteShield(it, [0, ar(8.5), 0], tc).rotation.y = Math.atan2(-F[0], -F[2]); else roundShield(it, [0, ar(4.8), 0], tc).rotation.y = Math.atan2(F[2], -F[0]); }, F, 0.2); }
      if (age < skel) { const p = villagerDeathPose(age); const pv = new THREE.Group(); pv.position.set(ax(-2.4), 0, 0); g.add(pv); pv.add(body); body.position.x = -ax(-2.4);
        pv.rotation.z = p.fall; human(body, tc, { ...dress, hands: p.hands, torso: p.torso, headYaw: p.headYaw, feet: p.feet }); }
      else { const sk = bonesModel(HUMAN_BONES); sk.userData.fade = Math.max(0, Math.min(1, (life - age) / 1500)); g.add(sk); }
      return;
    }
    if (kind === 'row') { const p = rowPose(t, true, !!opt.aft); human(body, tc, { ...dress, hands: p.hands, elbows: p.elbows, torso: p.torso, headYaw: p.headYaw, feet: p.feet, holds: p.grips }); return; }   // (at a boat's oars: the villager's stroke, his arms stowed)
    const p = SOLDIER_POSE[ut](kind, t, eq);
    if (p.bob) body.position.y = p.bob * UNIT_SCALE / PX;
    const swingArm = ut === 'militia' && eq.shield ? 1 : 0;   // first person: with a shield up, only the sword arm swings
    const barShieldOn = ut === 'militia' && eq.shield;   // (the shield hangs from a bar the clip holds)
    const fpArmHide = ut === 'militia' && !eq.shield ? [-1] : null;
    human(body, tc, { ...dress, hands: p.hands, elbows: p.elbows, torso: p.torso, headYaw: p.headYaw, feet: p.feet, swingArm, fpArmHide, holds: soldierHolds(p, eq, barShieldOn, false, kind === 'attack' && ut === 'militia' ? q => SOLDIER_POSE[ut](kind, q, eq) : null, ut + kind + !!eq.shield) });
    if (ut === 'militia') { const n0 = body.children.length; weaponTag(body, () => sword(body, at(...p.weapon.hand), eq.weapon, p.weapon.dir, p.weapon.edge));
      if (swingArm) for (const c of body.children.slice(n0)) c.traverse(q => { q.userData.fpSwing = true; });
      if (barShieldOn) weaponTag(body, () => barShield(body, eq.shield, at(...p.shieldHand), shieldFace(eq.shield), tc)); }
    if (ut === 'spearman') weaponTag(body, () => spearAt(body, at(...p.weapon.hand), p.weapon.dir, eq.weapon));
    if (ut === 'archer') { const b = weaponTag(body, () => drawnBow(body, at(...p.bow.grip), at(...p.bow.pull), p.bow.draw, eq.weapon));
      if (p.bow.arrow) arrowAt(body, b.P.toArray(), V3(at(...p.bow.grip)).sub(b.P).toArray(), eq.feather, tc);
      else if (p.bow.fetched) arrowAt(body, at(...p.bow.pull), V3(at(...p.bow.grip)).sub(V3(at(...p.bow.pull))).toArray(), eq.feather, tc);
      if (eq.quiver) { const q0 = body.children.length; quiver(body, tc, eq.feather); body.children.slice(q0).forEach(c => c.traverse(o => { o.userData.fpHide = true; })); } }
  }
  // ---- Cavalry: scout, knight ----
  // (the horse's gaits: horseGait, js/render-units.js — one gait for both views)
  const HORSE_COAT = { scout: ['#8b5a2b', '#3f2810', '#6e4520'], knight: ['#e9e6de', '#9a948a', '#b3ada1', '#b8b2a6'] };
  const REIN = '#4a2f1c';
  // Where the reins meet the noseband (cavalry frame, model): horseKit's head turned by the gait's nod, either side of the muzzle
  // and the path each rein takes back up the cheeks and over the crest beside the mane, where they meet for the one rein hand (clear of head and neck)
  function bitPoints(gait){
    const S = HORSE, q = S.rein, sl = S.slack(gait), k = S.k, a = S.tilt - (gait.nod || 0), c = Math.cos(a), sn = Math.sin(a), B = gait.bob || 0, P0 = [ax(S.poll[0], k), chh(S.poll[1] - B, k)];
    const head = (lx, ly) => [P0[0] + ar(lx, k) * c - ar(ly, k) * sn, P0[1] + ar(lx, k) * sn + ar(ly, k) * c];
    return [-1, 1].map(z => ({ bit: [...head(...q.bit), z * ar(q.bitZ, k)], cheek: head(...q.cheek).map((v, i) => i ? v - ar(sl, k) : v).concat(z * ar(q.cheekZ + 0.25 + 0.2 * Math.max(0, sl), k)), neck: [ax(q.crest[0], k), chh(q.crest[1] - B, k), z * ar(q.crestZ, k)] }));
  }
  function riderFig(tc, eq, kind, t, gait = {}, bare = false){ // bare: no sword or shield (dropped) // rider()'s seat and kit, with gear by age and an animated sword arm
    const r = new THREE.Group(), o = riderPose(kind, t, eq, gait), { hand, dir, edge } = o.weapon;   // (render-units: shared with the 2D)
    const barShieldOn = !bare && eq.shield;   // (the shield hangs from a bar the clip holds)
    // the reins, from the bit to the rein fist (the shield fist on a knight); without a shield they run through the clip
    const org = [ax(-0.8), (20 - 6) * UNIT_SCALE / PX + (gait.riderLift || 0), 0], bits = gait.reins && bitPoints(gait).map(q => Object.fromEntries(Object.entries(q).map(([n, p]) => [n, p.map((v, i) => v - org[i])]))), fist = at(...o.hands[0]);
    const holds = bare ? null : soldierHolds({ ...o, shieldHand: o.hands[0] }, eq, barShieldOn, true, kind === 'attack' ? q => riderPose(kind, q, eq, {}) : null, 'rider' + kind + !!eq.shield);   // (the off hand sits apart with a shield: its own grip roll)
    if (bits && holds && !eq.shield) holds.push({ at: o.hands[0], dir: [0, 1, 0] });   // (an upright fist, open toward the bit: the reins leave through the gap)
    human(r, tc, { hat: eq.helmet, armor: eq.torso, metal: eq.metal, riding: o.riding, hands: o.hands, elbows: o.elbows, torso: o.torso, holds });
    // each rein, taut: up the cheek and over the crest, then to the fist (two cubics sharing the tangent at the neck — straight back
    // along it, no sideways lean: that pulled the far rein into the head)
    if (bits) for (const b of bits) { const T = V3(fist).sub(V3(b.neck)).setZ(0).normalize(), L1 = V3(b.neck).distanceTo(V3(b.bit)) * 0.35, L2 = V3(fist).distanceTo(V3(b.neck)) * 0.35;
      tube(r, REIN, b.bit, b.cheek, b.neck, ar(0.3), 0, 1, (q => q.setZ(q.z + Math.sign(q.z) * ar(0.55 * Math.max(0, HORSE.slack(gait)))))(V3(b.neck).addScaledVector(T, -L1)).toArray());   // (hanging loose it swings clear of the neck)
      tube(r, REIN, b.neck, V3(b.neck).addScaledVector(T, L2).toArray(), fist, ar(0.3), 0, 1, V3(fist).addScaledVector(V3(fist).sub(V3(b.neck)).normalize(), -L2).setY(fist[1] - ar(1.6 * HORSE.slack(gait))).toArray()); }
    if (!bare) weaponTag(r, () => sword(r, at(...hand), eq.weapon, dir, edge));
    if (barShieldOn) weaponTag(r, () => barShield(r, eq.shield, at(...o.hands[0]), shieldFace(eq.shield, true), tc));
    r.position.set(ax(-0.8), (20 - 6) * UNIT_SCALE / PX, 0);
    return r;
  }
  // The horse's bones (the bear's idiom, horse-long): a long skull on the neck
  // bones, the spine, three fat ribs, four long leg bones splayed flat.
  function cavalryFrame(g, ut, kind, t, eq, tc){
    const [coat, mane, legC, muzzle] = HORSE_COAT[ut];
    if (kind === 'die') { // the horse stumbles (fore legs buckling, head dropping), rolls onto its side and kicks; the rider is thrown clear
      const age = t * DIE_LAB.life, { skel, life } = DIE_LAB, cl = v => Math.max(0, Math.min(1, v));
      const h = chh(-6.2, 1.35), rideY = (20 - 6) * UNIT_SCALE / PX, [on, , ac] = horseFall(skel).rider.at, land = [ax(-0.8) + on, ac];   // barrel centre height; where the rider ends up
      const tg = new THREE.Group(); tg.userData.fade = age < skel ? 1 : cl((life - age) / 1500); g.add(tg);
      droppedItem(tg, age, [6.5, -21, 6.8], it => sword(it, [0, ar(2.7), 0], eq.weapon, [0, 1, 0]), [0.2, 0, 0.98], 0.3);   // from the sword hand, the right
      if (eq.shield) { const F = [0.15, 0, -0.99]; droppedItem(tg, age, [1, -20.5, -9], it => { if (eq.shield === 'kite') kiteShield(it, [0, ar(8.5), 0], tc).rotation.y = Math.atan2(-F[0], -F[2]); else roundShield(it, [0, ar(4.8), 0], tc).rotation.y = Math.atan2(F[2], -F[0]); }, F, 0.35); }
      if (age < skel) {
        const F = horseFall(age), R = F.rider;
        const roll = new THREE.Group(); g.add(roll); roll.rotation.set(-F.rot, 0, F.pitch);              // pitched nose-down in the stumble, then over onto its −z flank
        horseKit(roll, coat, mane, legC, tc, muzzle || legC, F.pose); roll.position.y = F.lift;
        const rf = riderFig(tc, eq, 'die', R.v, {}, true); g.add(rf);   // thrown clear as the horse goes down
        rf.position.set(ax(-0.8) + R.at[0], rideY * R.seat + R.at[1], R.at[2]); rf.rotation.x = -R.lie;
      } else { // the bones where the bodies came to rest: the horse's spine at its rolled barrel, the rider's along his landing line
        const f = cl((life - age) / 1500), hs = bonesModel(HORSE_BONES), rs = bonesModel(HUMAN_BONES);
        hs.userData.fade = f; rs.userData.fade = f; rs.position.set(land[0], 0, land[1]); rs.rotation.y = -Math.PI / 2; g.add(hs); g.add(rs);
      }
      return;
    }
    const sn = Math.sin(2 * Math.PI * t);
    const gait = kind === 'walk' || kind === 'gallop' ? horseGait(kind, t)
      : kind === 'attack' ? { legs: [[0, 0], [0, 0], [0.8, 1.3 * Math.max(0, sn)], [0.8, 1.3 * Math.max(0, -sn)]], bob: 0.3 * Math.abs(sn), nod: 0.14 * Math.sin(Math.PI * t), tail: 0.3 * sn } // prancing on the spot, head tossing
      : { legs: [[0.5, 0.7], [0, 0], [0, 0], [0, 0]], bob: 0, nod: 0.12 + 0.06 * Math.sin(2 * Math.PI * t), tail: 0.35 * Math.sin(3 * 2 * Math.PI * t) * Math.max(0, Math.sin(2 * Math.PI * t)) }; // at rest: a hind hoof cocked, head low, the tail swishing now and then
    horseKit(g, coat, mane, legC, tc, muzzle || legC, { ...gait, bridle: true });
    const lift = gait.bob * (kind === 'gallop' ? 0.55 : 0.85) * 1.35 * UNIT_SCALE / PX, r = riderFig(tc, eq, kind, t, { ...gait, reins: true, riderLift: lift }); r.position.y += lift; g.add(r); // the rider absorbs part of the horse's rise
  }
  // Dev check: weapons against bodies over every soldier action. Every mesh a
  // weapon or shield builder adds is sampled against the body ellipsoids (torso,
  // head, horse barrel and head — blobs, so a unit sphere in their own frame);
  // depth in art px, > 0 = through. Returns the worst per unit/action.
  const weaponTag = (g, fn) => { const n = g.children.length; const r = fn(); for (let i = n; i < g.children.length; i++) g.children[i].traverse(o => { o.userData.weapon = true; }); return r; };
  window.__povClashCheck = (units = ['militia', 'spearman', 'archer', 'scout', 'knight']) => {
    const out = [], v = new THREE.Vector3(), inv = new THREE.Matrix4();
    for (const u of units) for (const [age, label] of [[0, 'dark'], [2, 'castle']]) {
      const eq = soldierEquip(u, age, 2, 2, true);
      for (const k of window.__pov3dLab.unitKinds[u]) { if (k === 'die') continue;
        let worst = 0, at_ = 0, what = '';
        for (let i = 0; i < 24; i++) {
          const g = animFrame(k, i / 24, false, { unit: u, eq }); g.updateMatrixWorld(true);
          const bodies = [], weps = []; g.traverse(o => { if (o.isMesh && o.userData.body) bodies.push(o); else if (o.isMesh && o.userData.weapon && !HULL_MATS.has(o.material)) weps.push(o); });
          for (const w of weps) { const P = w.geometry.attributes.position; for (let j = 0; j < P.count; j += 3) {
            v.fromBufferAttribute(P, j).applyMatrix4(w.matrixWorld);
            for (const b of bodies) { inv.copy(b.matrixWorld).invert(); const l = v.clone().applyMatrix4(inv).length();
              if (l < 1) { const d = (1 - l) * Math.min(b.scale.x, b.scale.y, b.scale.z) / (UNIT_SCALE / PX); if (d > worst) { worst = d; at_ = i / 24; what = b.userData.body + ' (' + w.geometry.type + ')'; } } } } }
          window.__pov3dLab.dispose(g);
        }
        out.push((u + ' ' + label + ' ' + k).padEnd(22) + (worst > 0.05 ? worst.toFixed(2) + ' px into ' + what + ' at t=' + at_.toFixed(2) : 'clear'));
      }
    }
    return out.join('\n');
  };
  // Dev check: how deep each arm sinks into the torso over every lab action.
  // The arm is the rig's own curve (shoulder → bend → hand, in the torso's
  // frame), skipping its root inside the shoulder; the torso the body ellipsoid
  // (the dress's rough hull for her). Gap in art px, < 0 = through the body.
  window.__povArmCheck = (kinds, female, opt = {}) => {
    const out = [];
    for (const k of kinds) {
      let worst = Infinity, at_ = 0, side = 0, info = '', dmin = Infinity, dmax = 0;
      for (let i = 0; i < 40; i++) {
        armProbe = []; animFrame(k, i / 40, female, opt); const arms = armProbe; armProbe = null;
        for (const a of arms) {
          dmin = Math.min(dmin, a.d); dmax = Math.max(dmax, a.d);
          const [c, r] = a.dress ? [[0, -5, 0], [5.1, 6.5, 5.1]] : [[0, -6, 0], [4.6, 5, 4.2]];
          for (let u = 0.3; u <= 1.001; u += 0.05) {
            const [A0, A1, A2] = a.ctl, q = [0, 1, 2].map(j => (1 - u) ** 2 * A0[j] + 2 * u * (1 - u) * A1[j] + u * u * A2[j]);
            const d = Math.hypot((q[0] - c[0]) / r[0], (q[1] - c[1]) / r[1], (q[2] - c[2]) / r[2]);
            const gap = (d - 1) * Math.min(...r) - (u < 0.22 ? 1.45 : 1.05);
            if (gap < worst) { worst = gap; at_ = i / 40; side = a.s; info = ' u=' + u.toFixed(2) + ' hand=' + a.ctl[2].map(v => v.toFixed(1)) + ' pt=' + q.map(v => v.toFixed(1)); }
          }
        }
      }
      out.push(k.padEnd(8) + ' reach ' + dmin.toFixed(1) + '–' + dmax.toFixed(1) + ' gap ' + worst.toFixed(2) + (worst < 0 ? '  ← ' + (side < 0 ? 'left' : 'right') + ' arm at t=' + at_.toFixed(2) + info : ''));
    }
    return out.join('\n');
  };
  function animFrame(kind, t, female, opt = {}){
    { const k = opt.id != null ? artLook(opt.id) : HUMAN_COL; SKIN = k.skin; HAIR = k.hair; }   // (in the game a pose is everyone's: each one's own are tinted on — rigTint)
    const LD = opt.load || 'wood', HELD = opt.tool, UP = opt.up || {};   // options: the load carried, the tool in hand, tool upgrades (double, bright)
    const g = new THREE.Group(), body = new THREE.Group(), tc = opt.tc || '#2d6bd1', who = female ? { hat: 'long', dress: 'tunic' } : { hat: 'hair' }; g.add(body);
    if (opt.unit === 'tradecart') { const cl = v => Math.max(0, Math.min(1, v)); let pose = { load: opt.load !== false, idle: t };
      if (kind === 'walk') pose = { load: pose.load, roll: 2 * Math.PI * t / 6, step: t }; // one ox stride = a sixth of a wheel turn (its three spokes repeat every 60°)
      if (kind === 'die') { const age = t * DIE_LAB.life; g.add(cartModel(tc, { load: opt.load !== false, wreck: { age, weathered: age >= DIE_LAB.skel } })); g.userData.fade = age < DIE_LAB.skel ? 1 : cl((DIE_LAB.life - age) / 1500); // the sack spills only if it died loaded
        addHulls(g, true); fadeTo(g, g.userData.fade); return g; }
      g.add(cartModel(tc, pose)); addHulls(g, true); return g; }
    if (opt.unit === 'fishingship' || opt.unit === 'ferry' || opt.unit === 'barge') { // its pose rides opt.eq (soldierPose); the lab's: a slow rock, or making way
      const hullOf = (tc, p) => opt.unit === 'ferry' ? ferryModel(tc, p) : opt.unit === 'barge' ? bargeModel(tc, p) : boatModel(tc, p);
      const e2 = opt.eq || { bob: 0.8 * Math.sin(2 * Math.PI * t), roll: 0.07 * Math.sin(2 * Math.PI * t + 1), pitch: kind === 'walk' ? 0.04 : 0, sail: kind === 'walk' ? 1 : 0.35, furl: kind === 'walk' ? 0 : 1, net: 0 };
      if (kind === 'die') { const whole = L => hullOf(tc, { oars: L.oars, hang: L.oars, sail: L.furl ? 0 : 0.35, furl: L.furl });
        if (opt.eq) { g.add(whole(opt.eq)); addHulls(g, true); return g; }                       // (the game's: the boat as it was lost, leant and sunk by boatWreck)
        const age = t * wreckEnd(opt.unit), boat = whole({ oars: opt.unit !== 'barge' && !opt.sails, furl: 0 }), bits = wreckBitsModel(opt.unit, 0, tc); g.add(boat, bits);
        addHulls(g, true); boat.visible = wreckLean(boat, opt.unit, 0, age); wreckFloat(bits, opt.unit, 0, age);
        wreckFoam3D(opt.unit, 0, age, (x, z, a, b, yaw, al) => { const m = new THREE.Mesh(unitSphere(), new THREE.MeshBasicMaterial({ color: WAKE_COL, transparent: true, opacity: al, depthWrite: false })); m.position.set(x, 0.012, z); m.scale.set(a, 0.002, b); m.rotation.y = yaw; g.add(m); });
        return g; }
      g.add(hullOf(tc, e2)); addHulls(g, true); return g; }
    if (opt.unit === 'trebuchet') { // the game's pose rides opt.eq; the lab's comes from the action and its phase
      const eq = opt.eq, lab = kind === 'setup' ? { s: t < 0.45 ? t / 0.45 : t < 0.55 ? 1 : (1 - t) / 0.45 } :   // (setup: unpacking, a beat set up, packing again — as lab2d's loop)
         kind === 'attack' ? trebShot(t) : kind === 'walk' ? { s: 0 } : { s: 1, stone: true };
      const game = eq && (eq.p != null ? trebShot(eq.p) : { s: eq.s, stone: eq.s >= 1, live: !!eq.live });
      if (kind === 'die') { const age = t * DIE_LAB.life; g.add(trebModel(tc, { wreck: { age, weathered: age >= DIE_LAB.skel } })); // its collapse (trebWreck), weathered at the bones stage, then gone
        g.userData.fade = age < DIE_LAB.skel ? 1 : Math.max(0, Math.min(1, (DIE_LAB.life - age) / 1500)); addHulls(g, true); fadeTo(g, g.userData.fade); return g; }
      const pose = { ...(game || lab), roll: kind === 'walk' ? 2 * Math.PI * t / 4 : 0 };   // (walking: t is a quarter turn, its spokes' repeat)
      g.add(trebModel(tc, pose)); addHulls(g, true); return g; }
    if (opt.unit === 'ram') { const cl = v => Math.max(0, Math.min(1, v)), sn = Math.sin(2 * Math.PI * t); let pose = {};
      if (kind === 'walk') pose = { roll: 2 * Math.PI * t, shake: 0.35 * Math.abs(Math.sin(3 * Math.PI * t)), log: 0.5 * sn };    // wheels turning, bumping along
      if (kind === 'attack') { const back = t < 0.55 ? -6 * easeC(t / 0.55) : t < 0.63 ? -6 + 10 * easeC((t - 0.55) / 0.08) : 4 * (1 - easeC((t - 0.63) / 0.37)); // hauled back, slammed, recovering
        const hit = t >= 0.63 ? Math.exp(-(t - 0.63) * 18) : 0; pose = { log: back, shake: 0.5 * hit * Math.sin((t - 0.63) * 90), pitch: -0.04 * hit }; }
      if (kind === 'die') { const age = t * DIE_LAB.life; // it collapses (ramModel's wreck), weathers grey at the bones stage and fades
        g.add(ramModel(tc, { wreck: { age, weathered: age >= DIE_LAB.skel } })); g.userData.fade = age < DIE_LAB.skel ? 1 : cl((DIE_LAB.life - age) / 1500);
        addHulls(g, true); fadeTo(g, g.userData.fade); return g; }
      g.add(ramModel(tc, pose)); addHulls(g, true); g.traverse(o => { if (o.userData.fade != null) fadeTo(o, o.userData.fade); }); return g; }
    if (opt.unit && HORSE_COAT[opt.unit]) { cavalryFrame(g, opt.unit, kind, t, opt.eq || soldierEquip(opt.unit, 0, 0, 0, false), tc);
      addHulls(g, true); g.traverse(o => { if (o.userData.fade != null) fadeTo(o, o.userData.fade); }); return g; }
    if (opt.unit && SOLDIER_POSE[opt.unit]) { const eq = opt.eq || soldierEquip(opt.unit, 0, 0, 0, false); soldierFrame(g, body, opt.unit, kind, t, eq, tc, opt, who);
      addHulls(g, true); g.traverse(o => { if (o.userData.fade != null) fadeTo(o, o.userData.fade); }); return g; }
    if (opt.unit === 'wizard') { wizardFrame(g, body, kind, t, tc, who, opt); addHulls(g, true); g.traverse(o => { if (o.userData.fade != null) fadeTo(o, o.userData.fade); }); return g; }
    const person = (p, holds) => human(body, tc, { ...who, hands: p.hands, elbows: p.elbows, torso: p.torso, headYaw: p.headYaw, feet: p.feet, holds, laden: p.laden });
    if (kind === 'walk' || kind === 'barrow' || kind === 'plow') { const p = walkPose(kind === 'plow' ? t : t); body.position.y = p.bob * UNIT_SCALE / PX;
      const push = kind !== 'walk', grips = [[6.5, -6.5, -3.9], [6.5, -6.5, 3.9]];
      // Walking with a tool: it rests on the right shoulder, held near the butt, the head behind; the other arm swings.
      const shoulder = kind === 'walk' && HELD, sh = [2.4, -9.2, 5.3];
      human(body, tc, { ...who, feet: p.feet, hands: push ? grips : shoulder ? [p.hands[0], sh] : p.hands, torso: kind === 'plow' ? { lean: 0.14 } : undefined,
        holds: push ? grips.map((gp, i) => ({ atM: barrowHandle(i ? 1 : -1, body.position.y), dir: [20.2, -5.6, -Math.sign(gp[2]) * 1.5], hand: i })) : shoulder ? [{ at: sh, dir: [-0.62, 0.76, 0.14] }] : undefined });   // (barrowRig's handles)
      if (shoulder) tool(body, HELD, at(...sh), [-0.62, 0.76, 0.14], { out: 4.4 }, [0, 0.3, 1]);
      if (push) { const r = barrowRig(g, kind, kind === 'barrow' && opt.load !== null ? LD : null); r.position.set(ax(4.7), body.position.y * 0.5, 0); } } // its grips out in front of the belly; load null: it rolls back empty
    if (kind === 'chop') { const p = chopPose(t); person(p, [{ at: p.grip, dir: p.dir, edge: p.edge, roll: gripRoll('chop', chopPose), hand: [0, 1] }]); tool(body, 'axe', at(...p.grip), p.dir, { out: GRIP_OUT, double: UP.double }, p.edge); }
    const work = { mine: ['pick', minePose], split: ['axe', splitPose], build: ['mallet', buildPose], farm: ['scythe', mowPose] }[kind];
    if (work) { const p = work[1](t); person(p, [{ at: p.grip, dir: p.dir, edge: p.edge, roll: gripRoll(kind, work[1]), hand: [0, 1] }]); tool(body, work[0], at(...p.grip), p.dir, { out: GRIP_OUT, mow: kind === 'farm', bright: UP.bright, double: UP.double }, p.edge); }
    if (kind === 'saw') { const p = sawPose(t);
      // turned across the front (local +x, the blade → world −z), then rolled about
      // the blade line so the frame tips back toward the villager and the teeth face the trunk
      const w = new THREE.Group(), roll = new THREE.Group(); body.add(w); w.add(roll);
      const sg = bowSaw(roll); sg.position.set(0, -chh(SAW_Y), 0);
      roll.position.y = chh(SAW_Y); roll.rotation.x = -SAW_TIP;
      w.rotation.y = Math.PI / 2; w.position.set(ax(SAW_X), 0, ar(SAW_Z - p.off));
      // both fists on the frame's top bar: its crown (bowSaw's at(11.5, −11)), along the saw, in the body's frame
      for (const o of [w, roll, sg]) o.updateMatrix();
      const M = w.matrix.clone().multiply(roll.matrix).multiply(sg.matrix), top = V3(at(11.5, -11)).applyMatrix4(M), along = new THREE.Vector3(1, 0, 0).transformDirection(M);
      const ah = at(...p.hands[0]), bh = at(...p.hands[1]), toB = along.clone().multiplyScalar(Math.sign(along.dot(V3(bh).sub(V3(ah)))) || 1);   // (thumbs toward each other along the bar)
      person(p, [{ atM: top.toArray(), dir: toB.toArray(), hand: 0 }, { atM: top.toArray(), dir: toB.clone().negate().toArray(), hand: 1 }]); }
    if (kind === 'carry') { const p = walkPose(t), lift = p.bob * UNIT_SCALE / PX; body.position.y = lift;
      human(body, tc, { ...who, feet: p.feet, hands: CARRY_HANDS, holds: CARRY_HOLDS, laden: true });
      load(body, LD, at(0.3, -18.1 - LOAD_SIT[LD])).rotation.x = 0.08 * Math.sin(4 * Math.PI * t); }
    if (kind === 'row') { const p = rowPose(t, true, !!opt.aft); person(p, p.grips); }   // (a rowed boat's oarsman, render-units rowPose: his fists round the oars' handles)
    if (kind === 'haul') { person(haulPose(t, !!opt.eye)); }   // (a fishing ship's fisherman at his net: render-units haulPose)
    if (kind === 'forage') { const p = foragePose(t); person(p); if (p.berry && !opt.haul) blob(body, '#cc3344', ...at(p.berry[0] + 0.8, p.berry[1] - 0.6, p.berry[2]), ar(1.1)); }
    if (kind === 'butcher' || kind === 'fight') { const p = (kind === 'fight' ? fightPose : butcherPose)(t); person(p, [{ at: p.knife, dir: kind === 'fight' ? p.kdir : p.kdir.map(v => -v), hand: 1 }]); /* (the butcher's ice-pick grip: the blade out of the little finger's end) */ knife(body, at(...p.knife), p.kdir); }
    if (kind === 'repair') { const p = repairPose(t); person(p, [{ at: p.grip, dir: p.dir, edge: p.edge, roll: gripRoll('repair', repairPose), hand: 1 }]); tool(body, 'mallet', at(...p.grip), p.dir, {}, p.edge); }
    if (kind === 'drop') { const p = dropPose(t, LD); person(p);
      if (!(opt.noFly && t >= REL)) { const L = load(p.landed ? g : body, LD, at(p.load.x, p.load.y)); L.rotation.z = -p.load.pitch; } } // noFly: the game flies its own load to the building
    if (kind === 'idle') person(idlePose(t));
    if (kind === 'flee') { const p = runPose(t); body.position.y = p.bob * UNIT_SCALE / PX; person(p); }
    if (kind === 'die') { const age = t * DIE_LAB.life, { skel, life } = DIE_LAB;
      const pool = Math.max(0, Math.min(1, (age - DIE.land * 0.8) / 2000)), dry = Math.min(1, age / skel);
      if (pool > 0 && !opt.noBlood) { // the blood pool under the torso (the game draws its own): spreading (ease-out), drying brown
        const r = ar(8.5) * (1 - (1 - pool) ** 2), m = new THREE.Mesh(own(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2)), new THREE.MeshBasicMaterial({ color: new THREE.Color('#6b0f0f').lerp(new THREE.Color('#4a2a1a'), dry) }));
        m.scale.set(r * 1.3, 1, r); m.position.set(ax(-12), 0.002, 0); g.add(m);
        const fade = Math.max(0, Math.min(1, (life - age) / 1500)); if (fade < 1) { m.material.transparent = true; m.material.opacity = fade; } }
      if (HELD) { // the tool leaves the hand at the blow: falls, tumbling over to lie flat beside him, a small clatter
        const tg = new THREE.Group(); tg.userData.fade = age < skel ? 1 : Math.max(0, Math.min(1, (life - age) / 1500)); g.add(tg);
        droppedItem(tg, age, [3, -6.5, 5.8], (it, k) => tool(it, HELD, [0, ar((HELD === 'scythe' ? 17 : 13) * 0.45), 0], [0, 1, 0], {}, k)); } // its head's flat side down
      if (age < skel) { const p = villagerDeathPose(age);
        const pv = new THREE.Group(); pv.position.set(ax(-2.4), 0, 0); g.add(pv); pv.add(body); body.position.x = -ax(-2.4);
        pv.rotation.z = p.fall; person(p); }
      else { const sk = bonesModel(HUMAN_BONES); sk.userData.fade = Math.max(0, Math.min(1, (life - age) / 1500)); g.add(sk); } // faded once outlined (below)
    }
    addHulls(g, true);
    g.traverse(o => { if (o.userData.fade != null) fadeTo(o, o.userData.fade); });
    return g;
  }
  // The animation lab's 3D view (js/lab3d.js): the same builders, posed at any phase.
  const labEnts = (btype, age, over) => { teamAge = teamAge || [0, 0]; teamAge[0] = age; const b = BLDGS[btype], gate = isGateBtype(btype), w = gate ? 3 : b.w, e = { type: 'building', btype, w, h: b.h, team: 0, complete: true, hp: 1, maxHp: 1, buildProgress: 1, buildTime: 1, gateProgress: 0, ...over };
    // (a wall out on the map, its run drawn back to the origin: at the edge its end would be the map's, left open)
    return isWallBtype(btype) ? [-1, 0, 1].map(i => ({ ...e, id: -2 - i, x: LAB_AT + i, y: LAB_AT })) : [{ ...e, id: -2, x: -w / 2, y: -b.h / 2 }]; };
  const LAB_AT = 8, labBuilt = (g, btype, age, over) => { if (isWallBtype(btype)) g.position.set(-LAB_AT - 0.5, 0, -LAB_AT - 0.5); const run = labEnts(btype, age, over), at = (x, y) => run.find(p => p.x === x && p.y === y);
    return run.map(p => { let o; if (MODELS[btype]) MODELS[btype](o = new THREE.Group(), p); else o = wallModel(p, wallArms(p, at, n => true)).obj; g.add(o); return [o, p]; }); };
  window.__pov3dLab = {
    load: () => loadThree().then(() => { initShared(); return THREE; }),
    unitKinds: { barge: ['idle', 'walk', 'die'], ferry: ['idle', 'walk', 'die'], fishingship: ['idle', 'walk', 'die'], villager: null, militia: ['idle', 'walk', 'attack', 'die'], spearman: ['idle', 'walk', 'attack', 'die'], archer: ['idle', 'walk', 'attack', 'die'], scout: ['idle', 'walk', 'gallop', 'attack', 'die'], knight: ['idle', 'walk', 'gallop', 'attack', 'die'], ram: ['idle', 'walk', 'attack', 'die'], trebuchet: ['idle', 'walk', 'setup', 'attack', 'die'], tradecart: ['idle', 'walk', 'die'], fishingship: ['idle', 'walk', 'die'] },
    equip: soldierEquip,
    // Animals: built once, posed live by animateAnimal from a stand-in entity (their game path), one action at phase t.
    animals: { sheep: ['idle', 'walk', 'graze', 'die'], bear: ['idle', 'walk', 'attack', 'die'], dragon: ['sleep', 'wake', 'idle', 'walk', 'roar', 'breathe', 'die'], seadragon: ['sleep', 'wake', 'swim', 'jet', 'leap', 'attack'] },
    animal: (kind, tc = VIL_TC, poly = 1) => { if (kind === 'seadragon') return seadragonModel(); const p0 = POLY; POLY = poly; try { const g = ANIMAL_MODELS[kind](tc); addHulls(g, true); return g; } finally { POLY = p0; } },
    poseAnimal: (g, kind, action, t) => {
      g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); if (kind === 'seadragon') { seadragonLab(g, action, t); return; }
      if (kind !== 'dragon' && (action === 'die' || g.userData.bones)) { // the fall, then: a bear's bones, a sheep butchered down to its own
        const age = action === 'die' ? t * DIE_LAB.life : 0, late = age - DIE_LAB.skel;
        if (kind === 'sheep') { if (action === 'die') { const b = g.userData.bones || (g.userData.bones = sheepBones(g)); deathPose(g, kind, age); harvestPose(g, b, 1 - Math.max(0, late) / 2000); return; } }
        else { if (late >= 0 && !g.userData.bones) { const b = g.userData.bones = bonesModel(BEAR_BONES); addHulls(b, true); g.add(b); }
          for (const o of g.children) o.visible = (o === g.userData.bones) === (late >= 0); if (late >= 0) return; } }
      if (action === 'die') { if (kind === 'dragon') dragonDeath(g, t * 3000); else deathPose(g, kind, t * DIE_LAB.life); return; }
      const walk = action === 'walk', att = action === 'attack' || action === 'roar' || action === 'breathe';
      // (wake: asleep, woken, and settling again, on a loop)
      const e = { utype: kind, id: 1, awake: action === 'wake' ? t > 0.2 && t < 0.8 : action !== 'sleep', path: walk ? [{ x: 0, y: 0 }] : [], target: att ? -1 : null, eatingGrass: action === 'graze',
        __animAttack: action === 'attack', atkCooldown: action === 'attack' ? UNITS[kind].rof * (1 - t) : 0, breathTick: action === 'breathe' ? tick - t * T30(22) : undefined };
      const a = g.userData.lab || (g.userData.lab = { phase: 0, gait: 0, graze: 0, lab: true });
      a.moved = walk ? 1e-3 : 0; a.phase = walk ? t * 2 * Math.PI : 0;
      if (kind === 'bear') { const now = artNow(); const dt = a.lastNow ? Math.min(0.05, (now - a.lastNow) / 1000) : 1 / 60; a.lastNow = now;
        a.moved = 0; animateAnimal(g, e, a, dt); return; }                             // (on the lab's clock: its breathing and eases; the phase drives the walk)
      if (kind !== 'dragon') { animateAnimal(g, e, a, 1); return; }                // dt 1: every ease snaps to the action
      // the dragon plays on the lab's clock (its springs need one that runs): restarted on a new action, the phase driving
      // the walk, the roar and the breath (inhale over the first 40%, then the blast)
      const now = artNow(), dt = a.lastNow ? Math.min(0.05, (now - a.lastNow) / 1000) : 1 / 60; a.lastNow = now;
      if (a.action !== action) { a.action = action; a.dr = null; a.sleep = undefined; a.gait = walk ? 1 : 0; }
      a.roarT = action === 'roar' ? t : undefined; a.noRoar = action !== 'roar';             // (the lab plays one thing at a time)
      if (action === 'breathe') { if (t < 0.3) { e.wind = DRAGON_WIND * (1 - t / 0.3); e.breathTick = undefined; } else e.breathTick = tick - (t - 0.3) / 0.45 * DRAGON_BLAST; }
      animateAnimal(g, e, a, dt);
    },
    // Buildings, centred on the origin, the first player's: labBuilt lays one out in g (a wall: a run of three, linked; a gate on its own).
    model: (btype, age = 0) => { const g = new THREE.Group(); MODELS[btype](g, labEnts(btype, age, {})[0]); return { g, hull: HULL_MATS }; },   // dev: a finished model, raw (overlap checks)
    // Going up, at progress p (the game's constructionSite): { obj, set(p) }; and broken down to health f: { obj, setHp(f), tick } (icons.html).
    building: (btype, age = 0) => { const g = new THREE.Group(), sets = labBuilt(g, btype, age, { complete: false, buildProgress: 0 }).map(([o, p]) => { if (MODELS[btype]) addHulls(o); return constructionSite(o, p.x, p.y, p.w, p.h, !!MODELS[btype] && !openSite(btype, age)).set; });
      return { obj: g, set: v => sets.forEach(f => f(v)) }; },
    damaged: (btype, age = 0) => { const g = new THREE.Group(), ds = labBuilt(g, btype, age, { openTop: true }).map(([o, p]) => { addHulls(o); return buildingDamage(o, p.x, p.y, p.w, p.h); });
      return { obj: g, setHp: f => ds.forEach(d => d.set(f)), tick: dt => ds.forEach(d => d.tick(dt)) }; },
    // The map's own drawing of real entities (js/lab-shell.js's stage), in the lab's scene: buildings and boats with every
    // part that moves — and the bits any subject throws up (dust, smoke, foam).
    map: {
      open(sc, cam){ scene = sc; camera = cam; initFeatures(); },
      // dt: the clock's step, in seconds of the art's (0: paused); at: the tile of a tree on stage, if one is
      frame(dt, at){
        rTick = tick - 1 + simFrac(); aTick = rTick * 30 / TPS; wind.value = aTick; advanceParticles(dt * TPS);
        bakesLeft = rigTemplateBudget = firstSamples = rigSampleUntil = Infinity; bldSpent = -Infinity;
        const seen = new Set();
        for (const e of entities) { if (e.type !== 'building' || e.hp <= 0) continue; seen.add(e.id); if (isWallBtype(e.btype) || isGateBtype(e.btype)) refreshWall(e); else refreshModel(e); if (isTowerBtype(e.btype)) towerLink(e); }
        for (const M of [solids, towerLinks]) for (const [id, r] of M) if (!seen.has(id)) { dropSolid(r); M.delete(id); }
        wallRuns(); animateModels(dt, true);
        for (const e of entities) if (isNavalUnit(e)) updateVillager3D(e, dt);
        for (const [id, v] of villagers) if (!entitiesById.has(id)) { dropVillager(v); villagers.delete(id); }
        if (at || feat.stump.n || feat.crown0.n || feat.crown1.n || feat.crown2.n) { camAt = eye = { x: at ? at.x : 0, y: at ? at.y : 0 }; viewReach(false); refreshFeatures(true); animateFeatures(dt); }
        else { updateChips(dt); updateFlyers(dt); foamDraw(); worldParticles(); }
        updateSeaRings();
      },
      objs: () => entities.map(e => solids.get(e.id) || villagers.get(e.id)).filter(r => r && r.obj).map(r => r.obj),
      fell: e => { bringDown(e); e.hp = 0; entities.splice(entities.indexOf(e), 1); entitiesById.delete(e.id); },
      // (all of it, now: the next stage's entities take the same ids)
      clear(){ dropFalls(); for (const M of [solids, towerLinks]) { for (const r of M.values()) dropSolid(r); M.clear(); } for (const M of [villagers, crewRigs]) { for (const v of M.values()) dropVillager(v); M.clear(); }
        chips.length = smokes.length = puffs.length = particles.length = 0; updateChips(0); updateFlyers(0); worldParticles(); },
    },
    // A finished building exactly as the map draws it at full health (refreshModel: the model, its outline shells, baked).
    finished: (btype, age = 0) => { const g = new THREE.Group(); labBuilt(g, btype, age, {}); addHulls(g); bakeStill(g); return g; },
    buildingTypes: [...Object.keys(MODELS), 'WALL', 'SWALL', 'GATE', 'SGATE'],
    kinds: ['idle', 'walk', 'flee', 'carry', 'barrow', 'chop', 'saw', 'mine', 'farm', 'plow', 'forage', 'butcher', 'build', 'repair', 'drop', 'fight', 'die'],
    frame: animFrame,
    // the same frame at the game's detail: poly 0.6 = a near unit (the rig), POLY_LOW = a far one (rig LOD)
    framePoly: (poly, ...a) => { const p0 = POLY; POLY = poly; if (poly === POLY_LOW) HEAD_RES = HEAD_RES_LOW; try { return animFrame(...a); } finally { POLY = p0; HEAD_RES = HEAD_RES_FULL; } },
    POLY_GAME: 0.6, get POLY_LOW(){ return POLY_LOW; },   // (a getter: POLY_LOW is declared further down this closure)
    // the prop builders (icons.html poses tech and resource icons from them): the game's own parts, nothing new
    kit: () => ({ mat, blob, tube, pole, ball, round, rock, boxAt, tool, sword, spear, bow, roundShield, kiteShield, bowSaw, knife, flag, pennant,
      load, arrowAt, drawnBow, quiver, barrowRig, horseKit, wallModel, wallArms, addHulls, own, V3, ax, ar, chh, HANDLE, TOOL_STEEL, STEEL, GOLD, MODELS }),
    check: () => window.__povAnimCheck(),
    dispose: g => { disposeFaded(g); quenchDragonFire(g); g.traverse(o => { if (o.geometry && o.geometry.userData.own) o.geometry.dispose(); }); },
    // A tree for the chop: the trunk pivots at its base so it can shake, the
    // crown sways on top of it (the game tree's design: a round trunk, puffs).
    tree(){
      const k = 1.05, root = new THREE.Group(), sway = new THREE.Group(); root.add(sway);
      pole(sway, TREE_BARK, [0, 0, 0], [0, TREE_H * k, 0], TRUNK_R * k, 'post');
      const crown = new THREE.Group(); crown.position.y = TREE_H * k; sway.add(crown);
      ball(crown, '#3f9c34', 0, 0, 0, CROWN_R * k);
      for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; ball(crown, '#3f9c34', Math.cos(a) * CROWN_R * 0.8 * k, -0.04 * CROWN_K, Math.sin(a) * CROWN_R * 0.8 * k, 9 / PX * CROWN_K * k); }
      addHulls(root, true);
      return { root, sway, crown, trunkR: TRUNK_R * k };
    },
    // Points along a tool's working head at phase t (world, relative to the
    // character): where the axe edge, pick tip, mallet face or scythe blade is.
    toolHead(kind, t){
      const P = { chop: chopPose, mine: minePose, split: splitPose, build: buildPose, farm: mowPose }[kind](t);
      const U = UNIT_SCALE / PX, d = V3(P.dir).normalize(), e = V3(P.edge).addScaledVector(d, -V3(P.edge).dot(d)).normalize();
      const base = V3(at(...P.grip)).addScaledVector(d, GRIP_OUT * U), top = (kind === 'farm' ? 17 : 13) * 0.55, pt = (lx, ly) => base.clone().addScaledVector(d, (top + ly) * U).addScaledVector(e, lx * U);
      if (kind === 'chop') return [pt(5, -1.5), pt(2.5, -1.5)];
      if (kind === 'mine') return [pt(4.6, -1.4)];
      if (kind === 'split') return [pt(5, -1.5)];
      if (kind === 'build') return [pt(3.75, 0)];
      const out = []; for (let i = 0; i <= 6; i++) { const u = i / 6; out.push(pt(10 * u, 1.2 * 2 * u * (1 - u) + 0.8 * u * u)); } return out; // the scythe's curved blade (17px snath: top 9.35)
    },
    // Targets for the other actions (the game's designs): a gold rock, a stake, wheat, a log.
    rock(stone){ // gold (shiny) or stone (matte grey), as the game's deposits
      const g = new THREE.Group(), cols = stone ? ['#9d9d9d', '#8c8c8c', '#95958f'] : ['#e8b90f', '#d1a017', '#c99815'];
      for (const [x, z, r, h, i] of [[0, 0, 0.13, 0.26, 0], [-0.12, 0.13, 0.08, 0.16, 1], [0.13, 0.12, 0.07, 0.14, 2]]) {
        const m = inked(own(new THREE.LatheGeometry([[0, 0], [0.95, 0], [1.02, 0.35], [0.82, 0.74], [0.4, 0.98], [0, 1]].map(([a, b]) => new THREE.Vector2(a, b)), 7).toNonIndexed()),
          stone ? new THREE.MeshLambertMaterial({ color: cols[i], flatShading: true }) : new THREE.MeshPhongMaterial({ color: cols[i], shininess: 70, specular: '#fff3b0', flatShading: true }), x, 0, z, r, h, r, 89);
        m.geometry.computeVertexNormals(); g.add(m);
      }
      addHulls(g, true); return g;
    },
    stake(){ // a round post (its foot runs on below the ground, so it can be driven), a small mound of dirt round it
      const g = new THREE.Group(), post = new THREE.Group(); g.add(post);
      tube(post, WOOD.post, [0, -0.3, 0], [0, 0, 0], [0, 0.3, 0], ar(1.6)); ball(g, '#7a5a3a', 0, 0, 0, ar(4.2), 0.3, true);
      addHulls(g, true); return { g, post };
    },
    wheat(){
      const g = new THREE.Group(), stalks = [];
      for (let i = 0; i < 26; i++) {
        const a = -1.2 + 2.4 * (i / 25), r = 0.4 + 0.1 * ((i * 7) % 3) / 2, s2 = new THREE.Group(); s2.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); g.add(s2);
        pole(s2, '#c9a227', [0, 0, 0], [0, 0.17, 0], 0.006, 'line'); const h = ball(s2, '#e8c84a', 0, 0.19, 0, 0.018, 1.8); delete h.userData.hullGeo;
        stalks.push(s2);
      }
      return { g, stalks };
    },
    // The post being sawn stands in the middle of the blade's free span —
    // between the frame's ends at both ends of the stroke, clear of the hand.
    log(){ const g = new THREE.Group(); pole(g, TREE_BARK, [0, 0, 0], [0, 0.4, 0], 2.2 * UNIT_SCALE / PX, 'post'); addHulls(g, true); return g; },
    sawBlade: t => new THREE.Vector3(ax(SAW_X + 0.6), chh(SAW_Y), ar(SAW_Z - 11.5)), // where the teeth bite the bark (the middle of the stroke)
    // Targets for the new actions, placed where the poses meet them (world, relative to the character).
    bush(){ // the game's berry bush (full): a mound of leaf puffs with berries, its front where the hands reach
      const g = new THREE.Group(), puffs = [];
      for (const [x, z, r, y] of [[0, -0.12, 5.5, 0], [0, 0.12, 5, 0], [0.05, 0, 6.5, 0], [-0.08, 0, 5.5, 0], [0, -0.06, 5, 1], [0, 0.07, 4.5, 1], [0.02, 0, 4.5, 2]]) {
        const R = r / PX; puffs.push(ball(g, '#337a22', x, R * 0.8 + y * 0.085, z, R)); }
      for (let i = 0; i < 12; i++) { const p = puffs[(i * 5) % puffs.length], a = i * 2.39996, up = 0.15 + 0.5 * ((i * 3) % 4) / 4, h = Math.sqrt(1 - up * up), r = p.geometry.parameters.radius;
        ball(g, '#cc3344', p.position.x + Math.cos(a) * h * r, p.position.y + up * r, p.position.z + Math.sin(a) * h * r, 2.6 / PX); }
      addHulls(g, true); g.position.set(ax(FORAGE_REACH[1][0]) + 0.12, 0, 0); return g;
    },
    carcass(){ // a slaughtered sheep lying across the front, pinned by the free hand
      const g = sheepModel('#2d6bd1'); deathPose(g, 'sheep', 2000); const bones = sheepBones(g); addHulls(g, true);
      const root = new THREE.Group(); root.add(g); g.rotation.y = Math.PI / 2; root.position.set(ax(10) + 0.52, 0, 0); // lying on its side the body sits a hip-height off its origin: its back toward the villager, under the hands
      return { g: root, body: g, set: left => harvestPose(g, bones, left) };
    },
    wall(){ const g = new THREE.Group(); boxAt(g, WOOD.plankL + '|planks', ax(WALL_X), -ar(11), ax(WALL_X + 1.4), ar(11), 0, chh(-24)); return g; },
    wallHit: () => { const p = repairPose(0.9999), U = UNIT_SCALE / PX, d = V3(p.dir).normalize(), e = V3(p.edge).normalize();
      return V3(at(...p.grip)).addScaledVector(d, 13 * 0.55 * U).addScaledVector(e, 3.75 * U); },
    pile(k = 'wood'){ const g = new THREE.Group(); for (const z of [-1, 1]) load(g, k, [ax(DROP_X), ar(LOAD_SIT[k]), z * ar(11)]); addHulls(g, true); return g; }, // a row on the ground; the thrown one lands in the gap
    dropAt: () => new THREE.Vector3(ax(DROP_X), 0.01, 0),
    dummy(){ // a straw training dummy: a post, a sack body and head, a crossbar for arms (rounded tubes: an even, thin outline)
      const root = new THREE.Group(), g = new THREE.Group(); root.add(g); root.position.set(ax(FIGHT_X), 0, 0);
      tube(g, WOOD.post, [0, 0, 0], [0, chh(-4), 0], [0, chh(-12), 0], ar(1));
      tube(g, WOOD.post, [0, chh(-9.5), -ar(6.5)], [0, chh(-9.5), 0], [0, chh(-9.5), ar(6.5)], ar(0.8));
      ball(g, '#cdb98c', 0, chh(-8), 0, ar(4.2), 1.25); ball(g, '#cdb98c', 0, chh(-15.5), 0, ar(3.2));
      addHulls(root, true); return { root, g };
    },
    die: { land: DIE.land / DIE_LAB.life, skel: DIE_LAB.skel / DIE_LAB.life, at: () => new THREE.Vector3(ax(-11), 0.01, 0) }, // the death's phases in the lab cycle, where the body lands
    knifeTip: kind => { const p = (kind === 'fight' ? fightPose : butcherPose)(0.25), d = V3(p.kdir).normalize(); return V3(at(...p.knife)).addScaledVector(d, 6.2 * UNIT_SCALE / PX); },
    plowShare: () => new THREE.Vector3(ax(4.7) + ax(1.8) + (ax(18.4) - ax(1.8)) * 1.25, 0.01, 0),
    // Where the axe's cutting edge is at the moment of impact (world, relative to the character).
    chopContact(){
      const p = chopPose(0.9999), U = UNIT_SCALE / PX, d = V3(p.dir).normalize(), e = V3(p.edge).normalize();
      const out = GRIP_OUT + 13 * 0.55 - 1.5 + 2.5;                         // handle to the blade's middle
      return V3(at(...p.grip)).addScaledVector(d, out * U).addScaledVector(e, 5 * U);
    },
  };
  window.__povAnimShots = (kind, n = 8) => {
    const shots = [];
    for (let i = 0; i < n; i++) {
      const g = animFrame(kind, i / n);
      shots.push([0, Math.PI / 4].map(yaw => {
        const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
        r.setSize(220, 220); r.setPixelRatio(1.5);
        const sc = new THREE.Scene(); for (const l of scene.children) if (l.isLight) sc.add(l.clone()); sc.add(g);
        const cam = new THREE.PerspectiveCamera(34, 1, 0.05, 50); cam.position.set(Math.sin(yaw) * 1.9, 0.9, Math.cos(yaw) * 1.9); cam.lookAt(0.05, 0.3, 0);
        r.render(sc, cam); const u = r.domElement.toDataURL(); r.dispose(); return u;
      }));
    }
    return shots;
  };
  const CHARACTERS = {
    ...Object.fromEntries(['axe', 'pick', 'mallet', 'scythe'].map(t => ['tool_' + t, tc => worker(tc, false, t)])),
    ...Object.fromEntries(['wood', 'stone', 'gold', 'food', 'wool', 'berries'].map(w => ['carry_' + w, tc => carrier(tc, w)])),
    barrow_empty: tc => pusher(tc, 'barrow'), plow: tc => pusher(tc, 'plow'), tool_saw: sawyer,
    tool_axe2: tc => worker(tc, false, 'axe', { double: true }), tool_pickGold: tc => worker(tc, false, 'pick', { bright: true }), tool_scytheCollar: tc => worker(tc, false, 'scythe', { bright: true }),
    ...Object.fromEntries(['wood', 'stone', 'gold', 'food', 'wool', 'berries'].map(w => ['barrow_' + w, tc => pusher(tc, 'barrow', w)])),
    villager: tc => { const g = new THREE.Group(); human(g, tc, { hat: 'hair' }); return g; },
    villagerF: tc => { const g = new THREE.Group(); human(g, tc, { hat: 'long', dress: 'tunic' }); return g; },
    militia: tc => { const g = new THREE.Group(); const hand = [8.2, -6, 0]; human(g, tc, { hat: 'hood', hands: [[6.8, -4.8, 0], hand] }); sword(g, at(...hand)); return g; }, // Dark Age: two-handed (both hands on the grip), no shield
    spearman: tc => { const g = new THREE.Group(); const hand = [5, -6.5, 3.6]; human(g, tc, { hat: 'kettle', hands: [[7.3, -9.4, 3.6], hand] }); spear(g, at(...hand)); return g; }, // both hands on the shaft, which runs outside the leg
    archer: tc => { const g = new THREE.Group(); const hand = [7.5, -8.5, -5]; human(g, tc, { hat: 'hood', hands: [hand, [5.3, -8.5, -5]] }); bow(g, at(...hand)); return g; }, // bow hand on the grip at arm's length, the other on the string
    scout: tc => { const g = new THREE.Group(); horseKit(g, '#8b5a2b', '#3f2810', '#6e4520', tc); g.add(rider(tc, 'hood', false)); return g; },
    knight: tc => { const g = new THREE.Group(); horseKit(g, '#e9e6de', '#9a948a', '#b3ada1', tc, '#b8b2a6'); g.add(rider(tc, 'great', true)); return g; },
    knightStrike: tc => { const g = new THREE.Group(); horseKit(g, '#e9e6de', '#9a948a', '#b3ada1', tc, '#b8b2a6'); g.add(rider(tc, 'great', true, 'strike')); return g; },
    scoutStrike: tc => { const g = new THREE.Group(); horseKit(g, '#8b5a2b', '#3f2810', '#6e4520', tc); g.add(rider(tc, 'hood', false, 'strike')); return g; },
    ram: ramModel, tradecart: cartModel,
  };
  window.__povCharMock = () => {
    const cases = [['villager', 0], ['villager', 1], ['militia', 0], ['spearman', 0], ['archer', 0], ['scout', 0], ['knight', 0], ['ram', 0], ['tradecart', 0]], out = [];
    for (const [ut, fem] of cases) {
      const e = createUnit(ut, 20, 20, myTeam); e.female = !!fem; e.facing = 1; e.path = [];
      const paint = dir => { e.dir = dir; const a = canvasTex(112, 112); clearCtx(a.ctx); drawInto(a.ctx, e.x, e.y, 56, 70 - HALF_TH, () => drawUnit(e)); return a; };
      const art = paint(0), artF = paint(1);
      entities.splice(entities.indexOf(e), 1); entitiesById.delete(e.id);
      const g = CHARACTERS[fem ? 'villagerF' : ut](teamColor(myTeam)); addHulls(g, true);
      const shots = [[0, 0.35, 1.5], [Math.PI / 2, 0.35, 1.5], [Math.PI / 5, 0.55, 1.5]].map(([yaw, y, d]) => {
        const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
        r.setSize(224, 224); r.setPixelRatio(1.5);
        const sc = new THREE.Scene(); for (const l of scene.children) if (l.isLight) sc.add(l.clone()); sc.add(g);
        const big = ut === 'ram' || ut === 'tradecart' ? 2.3 : ut === 'scout' || ut === 'knight' ? 1.6 : 1, cam = new THREE.PerspectiveCamera(35, 1, 0.05, 50);
        const cx = 0;
        cam.position.set(cx + Math.sin(yaw) * d * big, y * big, Math.cos(yaw) * d * big); cam.lookAt(cx, ut === 'ram' || ut === 'tradecart' ? 0.35 : big > 1 ? 0.62 : 0.3, 0);
        r.render(sc, cam); const u = r.domElement.toDataURL(); r.dispose(); return u;
      });
      out.push({ ut: fem ? 'villager F' : ut, art: art.cv.toDataURL(), artF: artF.cv.toDataURL(), side: shots[0], front: shots[1], q: shots[2] }); art.tex.dispose(); artF.tex.dispose();
    }
    return out;
  };
  // Dev check: a character model alone from four sides (horse: the bare mount).
  window.__povModelTurn = (kind, W = 300) => {
    const g = kind === 'horse' ? (() => { const h = new THREE.Group(); horseKit(h, '#8b5a2b', '#3f2810', '#6e4520', '#2d6bd1'); return h; })() : CHARACTERS[kind]('#2d6bd1');
    const small = !/scout|knight|horse|ram|cart|barrow|plow/.test(kind), tall = /carry_/.test(kind); // people on foot: frame closer
    addHulls(g, true);
    return [0, Math.PI / 2, Math.PI / 4, Math.PI].map(yaw => {
      const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
      r.setSize(W, W); r.setPixelRatio(1.5);
      const sc = new THREE.Scene(); for (const l of scene.children) if (l.isLight) sc.add(l.clone()); sc.add(g);
      const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 50); const D = tall ? 2 : small ? 1.45 : 2.6, cx = /barrow|plow/.test(kind) ? 0.3 : /saw/.test(kind) ? 0.18 : 0; cam.position.set(cx + Math.sin(yaw) * D, small ? 0.45 : 0.7, Math.cos(yaw) * D); cam.lookAt(cx, tall ? 0.5 : small ? 0.33 : 0.42, 0);
      r.render(sc, cam); const u = r.domElement.toDataURL(); r.dispose(); return u;
    });
  };
  const ANIMAL_MODELS = { sheep: sheepModel, sheep_carcass: sheepModel, bear: () => bearModel(), dragon: () => dragonModel() };
  // Death, as drawCorpse stages it: topple over the feet accelerating (600ms)
  // with a small impact recoil — here a roll onto the side about the body's
  // own axis, coming to rest lying on the ground, legs stiff and splayed,
  // head limp. half: how far the flank sits from the ground once down.
  const DEAD_HALF = { sheep: 0.19, bear: 0.27, dragon: 0.5 };
  function deathPose(model, kind, age){
    const TOPPLE = 600, p = Math.min(1, age / TOPPLE);
    let rot = (Math.PI / 2.1) * p * p;
    if (age > TOPPLE && age < TOPPLE + 300) rot *= 1 + 0.07 * Math.sin((age - TOPPLE) / 300 * Math.PI); // impact recoil
    model.rotation.order = 'YXZ'; model.rotation.x = -rot; // roll about its own long axis
    model.position.y += DEAD_HALF[kind] * Math.sin(Math.min(rot, Math.PI / 2));
    [0, 1, 2, 3].forEach(i => { const l = namedPart(model, 'leg' + i); l.rotation.z = (i < 2 ? -0.45 : 0.45) * p; l.position.y = l.userData.y0 ?? l.position.y; });
    const neck = namedPart(model, 'neck'); neck.rotation.set(0.25 * p, 0, -0.35 * p);
    model.traverse(o => { if (o.name === 'eye') o.visible = false; });                 // dead: the eyes close
    const jaw = namedPart(model, 'jaw'); if (jaw) jaw.rotation.z = -0.25 * p;
  }
  // A carcass being harvested (its hp is the food left, 100 → 0): the legs go
  // first, then the wool is pulled off bit by bit — the side facing up first — until only the simple
  // skeleton remains. The bones are built inside the body on the first dead
  // frame, so they roll with the fallen sheep.
  const carcassBones = new WeakMap();   // (a kept carcass model keeps its bones: made once a model)
  function sheepBones(model){
    const body = model.getObjectByName('body'), neck = model.getObjectByName('neck');
    const sk = bonesModel(SHEEP_BONES.body, 1), skull = bonesModel(SHEEP_BONES.head, 1);
    addHulls(sk, true); addHulls(skull, true);
    body.add(sk); neck.add(skull);
    const face = neck.children.filter(o => o !== skull), legs = [0, 1, 2, 3].map(i => model.getObjectByName('leg' + i));
    const puffs = []; model.traverse(o => { if (o.name === 'puff') puffs.push(o); });
    puffs.sort((a, b) => b.position.z - a.position.z || b.position.y - a.position.y); // up-facing (once lying) first
    return { face, legs, puffs, sk, band: model.getObjectByName('band'), core: model.getObjectByName('core'), skull };
  }
  function harvestPose(model, bones, left){
    const wool = Math.max(0, Math.min(1, (left - 0.12) / 0.88)), bare = left < 0.12;
    bones.puffs.forEach((p, i) => { p.visible = i >= Math.round(bones.puffs.length * (1 - wool)); });
    bones.legs.forEach(o => { o.visible = left > 0.9; }); // the legs go first
    for (const o of [bones.core, ...bones.face]) o.visible = !bare;
    bones.band.visible = wool > 0.5;
    bones.sk.visible = bare; bones.skull.visible = bare;
  }


  // A cartoon bone lying flat: a shaft with a pair of round knobs at each end.
  function cartoonBone(g, a, b, r, col = '#e8e0cc'){
    pole(g, col, a, b, r);
    const d = V3(b).sub(V3(a)), n = new THREE.Vector3(-d.z, 0, d.x).normalize().multiplyScalar(r * 1.05);
    for (const e of [a, b]) for (const k of [-1, 1]) blob(g, col, e[0] + n.x * k, e[1], e[2] + n.z * k, r * 1.55);
  }
  // Bear corpses (the sim's cosmetic corpse list): the toppled model, a blood
  // pool spreading from under it and drying brown, then — past CORPSE_SKEL —
  // sagging flat and shrinking away by CORPSE_LIFE (sinking would show: the
  // ground hides nothing).
  const corpseModels = new Map();
  // A corpse's blood pool, as drawCorpse paints it: seeping in from `start`
  // (ease-out, over 2s), translucent, then drying from 8s to 16s — browner and
  // thinner — and fading out with the corpse over its last 3s.
  function bloodPool(m, age, start, R){
    const bp = Math.max(0, Math.min(1, (age - start) / 2000)), dry = Math.max(0, Math.min(1, (age - 8000) / 8000));
    const a = 0.7 * Math.min(1, bp * 3) * (1 - dry * 0.55) * Math.max(0, Math.min(1, (CORPSE_LIFE - age) / 3000));
    m.visible = a > 0.01; m.scale.setScalar(Math.max(0.001, R * (1 - (1 - bp) ** 2)));
    m.material.transparent = true; m.material.depthWrite = false; m.material.opacity = a;
    m.material.color.setRGB((120 - 40 * dry) / 255, 25 * dry / 255, 10 * dry / 255, THREE.SRGBColorSpace);
  }
  const dropCorpse = r => { scene.remove(r.blood); r.blood.geometry.dispose(); r.blood.material.dispose(); dropSolid(r); if (r.skel) { disposeFaded(r.skel); dropSolid({ obj: r.skel }); } };
  function updateCorpses(used){
    for (const c of corpses) {
      if (c.utype !== 'bear' && c.utype !== 'dragon' && c.utype !== 'villager' && !MIL3D.has(c.utype)) continue;
      const gx = Math.round(c.x), gy = Math.round(c.y), f = fog[gy] ? fog[gy][gx] : 0;
      if (f === 2) c.seen = true;                                                  // witnessed: it stays on the map in the fog (as 2D, render.js)
      if (!f || (f === 1 && !sameSide(c.team, myTeam) && !c.seen) || !inLand(c.x, c.y)) continue;
      const age = corpseAge(c);
      if (age >= CORPSE_LIFE) continue;
      if (world && _uFr.fr) { _uFr.s.center.set(c.x + 0.5, 0.3, c.y + 0.5); if (!sees(_uFr.fr, _uFr.s)) continue; } // (off screen: no model — a battlefield's dead outnumber the living in view)
      if (isNavalUnit(c)) { boatWreck(c, age); continue; }
      used.add('c' + c.id);
      if (c.utype === 'villager' || MIL3D.has(c.utype)) { villagerCorpse(c, age); continue; }
      let r = corpseModels.get(c.id);
      if (!r) {
        const g = c.utype === 'dragon' ? dragonModel() : bearModel(); addHulls(g, true); scene.add(g);
        // The pool lies on the ground on its own (the body lifts as it rolls).
        const blood = new THREE.Mesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#6b0f0f' }));
        scene.add(blood);
        const v = RIG_DIRV[c.dir] || [1, 0];
        corpseModels.set(c.id, r = { obj: g, blood, yaw: -Math.atan2(v[1], v[0]) });
      }
      r.obj.position.set(c.x + 0.5, 0, c.y + 0.5); r.obj.rotation.y = r.yaw;
      if (c.utype === 'dragon') dragonDeath(r.obj, age); else deathPose(r.obj, c.utype, age);
      { const s = c.utype === 'bear' ? 0.38 : 0; r.blood.position.set(c.x + 0.5 + Math.sin(-r.yaw) * s, -HULL * 1.5, c.y + 0.5 - Math.cos(-r.yaw) * s); } bloodPool(r.blood, age, 400, c.utype === 'dragon' ? 0.9 : 0.45);
      // Skeleton stage: the body gives way to its bones, which fade over the last 3s, as the 2D art does.
      const bones = age >= CORPSE_SKEL;
      r.obj.visible = !bones;
      if (bones && !r.skel) { r.skel = bonesModel(BEAR_BONES); if (c.utype === 'dragon') r.skel.scale.setScalar(2.2); addHulls(r.skel); scene.add(r.skel); }
      if (r.skel) {
        const fade = Math.max(0, Math.min(1, (CORPSE_LIFE - age) / 3000));
        r.skel.position.set(c.x + 0.5, 0, c.y + 0.5); r.skel.rotation.y = r.yaw; fadeTo(r.skel, fade);
      }
    }
    for (const [id, r] of corpseModels) if (!used.has('c' + id)) { dropCorpse(r); corpseModels.delete(id); }
    for (const [id, r] of boatWrecks) if (r.seen !== frame) { dropWreck(r); boatWrecks.delete(id); }
    for (const [id, r] of vilCorpses) if (!used.has('c' + id)) { dropVillager(r); scene.remove(r.blood); r.blood.geometry.dispose(); r.blood.material.dispose(); vilCorpses.delete(id); }
  }
  // A sinking boat (render-units wreckPose, wreckBits, wreckFoam: the 2D's). Leant and let down as one, solid; the sea's
  // own surface hides what is under it and fills its open top.
  function wreckLean(o, ut, id, age){ const q = wreckPose(ut, id, age); o.rotation.order = 'YZX'; o.rotation.x = q.roll; o.rotation.z = q.pitch; o.position.y = ar(q.bob); return q.u < 1; }
  function wreckBitsModel(ut, id, tc){
    const g = new THREE.Group();
    for (const b of wreckBits(ut, id)) { const o = new THREE.Group(); g.add(o);
      if (b.k === 'p') { const l = b.long / 2; boxAt(o, b.i % 2 ? BOAT_COL.deck : BOAT_OPEN.inside, ar(-l), ar(-1.7), ar(l), ar(1.7), ar(-0.7), ar(0.7), 'hull'); }
      else if (b.k === 'b') { const geo = own(new THREE.LatheGeometry([[0, -4.6], [2.5, -4.6], [3.2, -1.8], [3.2, 1.8], [2.5, 4.6], [0, 4.6]].map(([x, y]) => new THREE.Vector2(ar(x), ar(y))), segs(14))), m = new THREE.Mesh(geo, mat(BOAT_COL.deck)); m.rotation.z = -Math.PI / 2; m.userData.hullGeo = geo; o.add(m);
        for (const x of [-2.4, 2.4]) { const h = new THREE.Mesh(own(new THREE.CylinderGeometry(ar(3.2), ar(3.2), ar(0.8), segs(14), 1, true)), mat(BOAT_COL.strake)); h.rotation.z = -Math.PI / 2; h.position.x = ar(x); o.add(h); } }
      else { blob(o, b.i % 4 ? TC_CANVAS.tan : tc, 0, 0, 0, ar(4), ar(0.75), ar(4)); blob(o, FM.iron, 0, ar(0.7), 0, ar(1.3), ar(0.6), ar(1.3)); } }
    return g;
  }
  function wreckFloat(g, ut, id, age, dry){
    wreckBits(ut, id).forEach((b, i) => { const o = g.children[i], q = dry && dry[i] ? null : wreckBitAt(b, age); o.visible = !!q; if (!q) return;
      o.position.set(ar(q.x), ar(q.y), ar(q.z)); o.rotation.order = 'YZX'; o.rotation.set(q.roll, q.yaw, q.pitch); });
  }
  // (its foam, flat dabs — put(x, z, half length, half width, yaw, alpha), tiles in the boat's own heading)
  function wreckFoam3D(ut, id, age, put){
    const dash = (a, b, w, al) => put(ar((a[0] + b[0]) / 2), ar((a[1] + b[1]) / 2), ar(Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.56), ar(w), -Math.atan2(b[1] - a[1], b[0] - a[0]), al);
    wreckFoam(ut, age, (x, z, r, a, ring) => { if (!ring) { put(ar(x), ar(z), ar(r), ar(r), 0, a); return; }
      const N = 28, at = i => [x + r * Math.cos(i / N * Math.PI * 2), z + r * Math.sin(i / N * Math.PI * 2)]; for (let i = 0; i < N; i++) dash(at(i), at(i + 1), 0.6, a); });
    const q = wreckPose(ut, id, age), m = boatPose(q), S = wreckSpec(ut); if (q.u < 1) for (const s of wreckLaps(wreckHull(S, m))) dash(s.a, s.b, 1.1, 0.6);
  }
  const boatWrecks = new Map(), dropWreck = r => { dropVillager(r); if (r.bits) { scene.remove(r.bits); r.bits.traverse(o => { if (o.geometry && o.geometry.userData.own) o.geometry.dispose(); }); } };
  function boatWreck(c, age){
    const ut = c.utype; if (age >= wreckEnd(ut)) return;                         // (dropped by updateCorpses' sweep)
    let r = boatWrecks.get(c.id); const L = wreckLook(c), tc = teamColor(c.team), cx = c.x + 0.5, cz = c.y + 0.5;
    if (!r) boatWrecks.set(c.id, r = { obj: null, key: '', x: cx, z: cz });
    r.age = age; r.seen = frame;
    const opt = { unit: ut, eq: { oars: L.oars, furl: L.furl } }, key = vilKey('die', 0, false, opt), fr = vilFrame(key, 'die', 0, false, opt, r); if (fr) useVilFrame(r, key, fr, tc);
    if (r.obj) { r.obj.position.set(cx, 0, cz); r.obj.visible = wreckLean(r.obj, ut, c.id, age); r.obj.rotation.y = -L.h; }
    if (!r.bits) { const was = POLY; POLY = 0.6; try { r.bits = wreckBitsModel(ut, c.id, tc); addHulls(r.bits, true); } finally { POLY = was; } r.bits.position.set(cx, 0, cz); r.bits.rotation.y = -L.h; scene.add(r.bits); }
    wreckFloat(r.bits, ut, c.id, age, L.dry);
    const co = Math.cos(L.h), sn = Math.sin(L.h); wreckFoam3D(ut, c.id, age, (x, z, a, b, yaw, al) => foamBit(c.x + x * co - z * sn, c.y + x * sn + z * co, a, b, yaw - L.h, al));
  }
  // A villager's corpse: the lab's staged death (buckle, fall, lie) played on the
  // corpse's age, its own blood pool, then the bones — faded out by CORPSE_LIFE.
  const vilCorpses = new Map();
  // the lab's death on the corpse's age: the fall (≤1.8s, 50ms steps, blended), then the bones (or the weathered wreck)
  function corpsePose(c, age){
    const ut = c.utype, mil = MIL3D.has(ut), opt = mil ? { unit: ut, eq: ut === 'ram' || ut === 'tradecart' || ut === 'trebuchet' || ut === 'wizard' ? null : soldierGear(c), noBlood: true } : { noBlood: true };
    if (ut === 'tradecart') opt.load = (c.carrying || 0) > 0;                  // the corpse keeps the load it died with
    const bones = age >= CORPSE_SKEL, lab = bones ? DIE_LAB.skel + 10 : Math.min(age, 1800); return { bones, lab, step: bones ? -1 : Math.floor(lab / 50), opt };
  }
  const corpseRig = (r, c, lab, opt) => rigPose(r, 'die', lab / DIE_LAB.life, c.female, opt, teamColor(c.team), DIE_LAB.life / 50, false, null, true);
  function villagerCorpse(c, age){
    let r = vilCorpses.get(c.id);
    if (!r) {
      const blood = new THREE.Mesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#6b0f0f' })); scene.add(blood);
      const v = RIG_DIRV[c.dir] || [1, 0]; vilCorpses.set(c.id, r = { lookId: c.id, obj: null, key: '', blood, yaw: -Math.atan2(v[1], v[0]) });
    }
    const { bones, lab, step, opt } = corpsePose(c, age), ut = c.utype;
    r.x = c.x + 0.5; r.z = c.y + 0.5;                                              // (where it lies: the rig's detail follows the distance, as a living unit's)
    if (RIG_UNITS(ut)) corpseRig(r, c, lab, opt);
    else { const key = vilKey('die', step, c.female, opt), fr = vilFrame(key, 'die', (bones ? lab : step * 50) / DIE_LAB.life, c.female, opt, r);
      if (fr) useVilFrame(r, key, fr, teamColor(c.team)); }
    const cx = c.x + 0.5, cz = c.y + 0.5, fw = [Math.cos(-r.yaw), Math.sin(-r.yaw)];
    if (r.obj) { r.obj.position.set(cx, 0, cz); r.obj.rotation.y = r.yaw; if (bones) fadeTo(r.obj, Math.max(0, Math.min(1, (CORPSE_LIFE - age) / 3000))); }
    // The pool spreads from under his back (he falls backward: behind the feet), drying brown.
    // the pool: under his back (he falls backward), under the fallen horse (it rolls onto its −z flank, carrying the body over), none for the ram
    const cav = ut === 'scout' || ut === 'knight', side = [Math.sin(-r.yaw), -Math.cos(-r.yaw)];               // the model's −z in world
    const back = ax(12), hz = chh(-6.2, 1.35);
    r.blood.position.set(cav ? cx + side[0] * hz : cx - fw[0] * back, -HULL * 1.5, cav ? cz + side[1] * hz : cz - fw[1] * back);
    bloodPool(r.blood, age, cav ? 900 : DIE.land * 0.8, ar(cav ? 12 : 8.5)); if (ut === 'tradecart') { const a = ax(OX.at * CART.k - CART_RECENTER), z = ar(13.8 * 0.6); r.blood.position.set(cx + fw[0] * a + side[0] * z, -HULL * 1.5, cz + fw[1] * a + side[1] * z); bloodPool(r.blood, age, 900, ar(10)); }   // (its ox's)
    else if (isWoodVehicle(c)) r.blood.visible = false; // wrecks don't bleed
  }
  // Dev check: an animal posed (idle | walk | graze | rear | bite, walk at stride
  // phase ph), rendered front three-quarter and side-on.
  window.__povAnimalShot = (kind, pose, ph = 0) => {
    if (pose === 'carcass' || pose === 'bones') { // ph: the food left (sheep); bones: the bear skeleton
      const g = pose === 'bones' ? bonesModel(BEAR_BONES) : ANIMAL_MODELS.sheep('#2d6bd1');
      if (pose === 'carcass') { deathPose(g, 'sheep', 2000); harvestPose(g, sheepBones(g), ph); }
      addHulls(g, true);
      return shoot(g, kind);
    }
    const g = ANIMAL_MODELS[kind]('#2d6bd1'), walk = pose === 'walk';
    const e = { id: 1, utype: kind, path: [], eatingGrass: pose === 'graze', __animAttack: pose === 'rear' || pose === 'bite',
      atkCooldown: pose === 'rear' ? T30(60) * 0.3 : pose === 'bite' ? T30(60) * 0.97 : 0 };
    animateAnimal(g, e, { phase: ph, gait: walk ? 1 : 0, graze: e.eatingGrass ? 1 : 0, moved: walk ? 1e-3 : 0 }, 0);
    addHulls(g, true);
    return shoot(g, kind);
  };
  const shoot = (g, kind) => {
    return [[1.3, 0.55, 1.1], [0.05, 0.4, 1.6]].map(([x, y, z]) => {
      const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
      r.setSize(360, 300); r.setPixelRatio(1.5);
      const sc = new THREE.Scene(); for (const l of scene.children) if (l.isLight) sc.add(l.clone());
      sc.add(g); const cam = new THREE.PerspectiveCamera(40, 360 / 300, 0.05, 50);
      const k = kind === 'bear' ? 1.3 : 0.75; cam.position.set(x * k, y * k, z * k); cam.lookAt(0.05, kind === 'bear' ? 0.4 : 0.22, 0);
      r.render(sc, cam); const url = r.domElement.toDataURL(); r.dispose(); return url;
    });
  };

  // Marks painted onto a face (a small canvas texture), cached by key.
  const painted = new Map();
  // Sail canvas with its bold team bands (drawWindmillSails: bands at 34/60/86%
  // of the arm, 12% tall, on the canvas spanning 22–98%).
  // The target's face: yellow, white and red rings (drawTarget).
  // A sheaf just cut: it tips over from its stubble, falls flat, and fades.
  const sheaves = [];
  // A cut sheaf's shape, made once and shared (its own materials only: each fades on its own)
  let sheafGeo = null;
  function cutSheaf(x, z, away){
    if (!seenAt(x, z)) return;
    if (!sheafGeo) { const px = 1 / PX, H = 6 / HPX, st = [], hd = [], up = new THREE.Vector3(0, 1, 0);
      for (const k of [-1, 0, 1]) { const hk = H * (k ? 0.78 : 1), s = k * 2.5 * px * Math.SQRT1_2, dir = new THREE.Vector3(s, hk, -s), L = dir.length(), q = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
        st.push([s / 2, hk / 2, -s / 2, 0.028, L, 0.028, q]); hd.push([s + dir.x * 0.035, hk + dir.y * 0.035, -s + dir.z * 0.035, 0.05, 0.09, 0.05, q]); }
      sheafGeo = [boxBatch(st, 'rod'), boxBatch(hd, 'ball')]; for (const gg of sheafGeo) gg.userData.own = false; }
    const g = new THREE.Group();
    g.add(new THREE.Mesh(sheafGeo[0], mat('#c9a227').clone())); g.add(new THREE.Mesh(sheafGeo[1], mat('#e8c84a').clone()));
    g.position.set(x, 0.03, z); scene.add(g);
    // tips over toward `away` (world xz angle): about the horizontal axis square to it
    sheaves.push({ g, axis: new THREE.Vector3(Math.sin(away), 0, -Math.cos(away)), age: 0 });
  }
  function updateSheaves(dt){
    for (let i = sheaves.length - 1; i >= 0; i--) { const s = sheaves[i]; s.age += dt;
      const u = Math.min(1, s.age / 0.45); s.g.quaternion.setFromAxisAngle(s.axis, (Math.PI / 2 - 0.1) * u * u * (s.age > 0.45 && s.age < 0.6 ? 1 - 0.06 * Math.sin((s.age - 0.45) / 0.15 * Math.PI) : 1));
      const f = Math.max(0, Math.min(1, (2.2 - s.age) / 0.8));
      for (const m of s.g.children) { m.material.transparent = f < 1; m.material.opacity = f; }
      if (s.age > 2.2) { scene.remove(s.g); for (const m of s.g.children) m.material.dispose(); sheaves.splice(i, 1); } }
  }
  // Wheat that gives way: stalks and heads bend away from any unit standing
  // among them (wheatPushers, set each frame) and spring back as it moves on.
  const wheatPushers = { value: null }; // WHEAT_PUSH × Vector4 [x, z, strength, radius], made in initShared
  const wheatMats = new Map(), WHEAT_PUSH = 16;
  function wheatMat(){
    const col = 'vc'; let m = wheatMats.get(col);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      m.onBeforeCompile = function(sh){
        sh.uniforms.uPush = wheatPushers; sh.uniforms.uWind = wind; sh.uniforms.uCrop = this.userData.cropU || { value: -1 }; sh.uniforms.uGrow = this.userData.growU || { value: new THREE.Vector4(-1, 1, 0, 0) };
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 uPush[' + WHEAT_PUSH + ']; uniform float uWind; uniform int uCrop; uniform vec4 uGrow; attribute float sheaf;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            { int sn = int(sheaf + 0.5); bool stub = sn >= 64; bool up = ((uCrop >> (stub ? sn - 64 : sn)) & 1) == 1;
              if (up == stub || (stub && ((uCrop >> 30) & 1) == 1)) transformed = vec3(0.0);   // (a sheaf cut, its stubble while it stands, or any on a field being sown — bit 30: pinched to nothing)
              if (sn == int(uGrow.x + 0.5)) { transformed.y *= uGrow.y; transformed.xz = uGrow.zw + (transformed.xz - uGrow.zw) * uGrow.y; } }   // (the sheaf coming up on a field being sown: grown from its foot only so far)
            vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
            // the wind: each stalk's own sway plus a slow wave rolling across the field, more toward the tip
            float wave = sin(uWind * 0.05 + wp.x * 2.3 + wp.z * 1.7) * 0.35 + max(0.0, sin(uWind * 0.03 - (wp.x - wp.z) * 1.6)) * 0.9;
            transformed.x += wave * wp.y * 0.18; transformed.z -= wave * wp.y * 0.18;
            for (int i = 0; i < ${WHEAT_PUSH}; i++) {
              vec2 d = wp.xz - uPush[i].xy; float dist = length(d), R = uPush[i].w;
              if (dist < R && dist > 0.001) {
                float k = min((1.0 - dist / R) * uPush[i].z * wp.y * 3.0, wp.y * 0.55); // lean, never fold flat
                transformed.xz += d / dist * k; transformed.y -= k * 0.4;
              }
            }`);
      };
      m.customProgramCacheKey = () => 'wheat4';
      wheatMats.set(col, m);
    }
    return m;
  }
  // Many small boxes as one mesh ([x,y,z, sx,sy,sz, rx,rz] or [..., quaternion]
  // each): a farm's 30 sheaves stay a few draw calls.
  const batchTmpl = {};
  // Non-indexed geometries ([geo, colour] each) as one, the colour per vertex; the sources are freed.
  function tintJoin(list){
    let n = 0; for (const [g] of list) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), c = new THREE.Color(); let o = 0;
    for (const [g, hex] of list) { const k = g.attributes.position.count; c.set(hex);
      pos.set(g.attributes.position.array, o * 3); nrm.set(g.attributes.normal.array, o * 3);
      for (let i = 0; i < k; i++) col.set([c.r, c.g, c.b], (o + i) * 3);
      o += k; g.dispose(); }
    const geo = own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  }
  function boxBatch(parts, shape = 'box'){ // shape: unit 'box', 'rod' (diameter sx) or 'ball' (an oval sx×sy×sz)
    // ('stalk' / 'grain': a wheat sheaf's — a three-sided open rod, an oval of 16 faces: a field is ~200 of each, and
    // as round rods and balls it was 13 000 triangles, a third of a late town's)
    const tm = batchTmpl[shape] = batchTmpl[shape] || (shape === 'rod' ? new THREE.CylinderGeometry(0.5, 0.5, 1, 6) : shape === 'ear' ? new THREE.SphereGeometry(0.5, 6, 4)
      : shape === 'stalk' ? new THREE.CylinderGeometry(0.5, 0.5, 1, 3, 1, true) : shape === 'grain' ? new THREE.SphereGeometry(0.5, 4, 3)
      : shape === 'ball' ? new THREE.SphereGeometry(0.5, 8, 6) : new THREE.BoxGeometry(1, 1, 1)).toNonIndexed();
    const P = tm.attributes.position, N = tm.attributes.normal, pos = [], nrm = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), nm = new THREE.Matrix3();
    for (const [x, y, z, sx, sy, sz, rx = 0, rz = 0] of parts) {
      m.compose(v.set(x, y, z), rx.isQuaternion ? rx : q.setFromEuler(eu.set(rx, 0, rz)), sc.set(sx, sy, sz)); nm.getNormalMatrix(m);
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nrm.push(v.x, v.y, v.z);
      }
    }
    const geo = own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    return geo;
  }
  // drawBuilding FARM's harvest-down state: food left → which sheaves still
  // stand (each has its own cut threshold, scattered per farm), or none once
  // exhausted. Shared by the model and its rebuild key.
  // Which sheaves stand, as the farmer sees it: the field's food sets HOW MANY
  // (farmStanding's count), but a cut falls on the standing sheaf nearest the
  // scythe of a farmer working this plot, as his blade sweeps through (mid-
  // stroke) — so the harvest follows him round the plot. Viewer-only state.
  const farmLive = new Map();
  const sheafPos = (e, n) => { const w = e.w || 2, h = e.h || 2, fseed = e.x * 7 + e.y * 13, px = 1 / PX, ri = Math.floor(n / FARM_CROP_COLS), i = n % FARM_CROP_COLS;
    return [e.x + w * farmSheafU(ri, i) + (((n * 5 + fseed) % 5) - 2) * 0.5 * px, e.y + h * FARM_CROP_ROWS[ri] + (((n * 11 + fseed) % 3) - 1) * px]; };
  function farmStandingLive(e){
    const base = farmStanding(e), N = base.length, want = base.filter(Boolean).length;
    let st = farmLive.get(e.id);
    if (!st || N - st.cut.size < want) farmLive.set(e.id, st = { cut: new Set(base.flatMap((b, n) => b ? [] : [n])), away: new Map() }); // first seen, or re-sown
    if (N - st.cut.size > want) {
      let cutter = null;
      for (const v of villagers.values()) if (v.farm && v.farm[0] === e.x && v.farm[1] === e.y) { cutter = v; break; }
      if (!cutter) { for (let n = 0; n < N && N - st.cut.size > want; n++) if (!base[n]) st.cut.add(n); }        // nobody to watch: the seeded order
      else if ((cutter.t > 0.12 && cutter.t < 0.4) || N - st.cut.size > want + 1) {                                  // mid-stroke (or behind): the blade takes the nearest
        const fx = cutter.x + Math.cos(-cutter.yaw) * 0.3, fz = cutter.z + Math.sin(-cutter.yaw) * 0.3;
        while (N - st.cut.size > want) {
          let best = -1, bd = Infinity;
          for (let n = 0; n < N; n++) if (!st.cut.has(n)) { const [x, z] = sheafPos(e, n), d = (x - fx) ** 2 + (z - fz) ** 2; if (d < bd) { bd = d; best = n; } }
          if (best < 0) break;
          st.cut.add(best); const [x, z] = sheafPos(e, best); st.away.set(best, Math.atan2(z - cutter.z, x - cutter.x));
        }
      }
    }
    return Array.from({ length: N }, (_, n) => !st.cut.has(n));
  }
  function farmStanding(e){
    const growth = farmCropShown(e), N = FARM_CROP_ROWS.length * FARM_CROP_COLS, fseed = e.x * 7 + e.y * 13;
    const sp = farmSprout(e);
    return Array.from({ length: N }, (_, n) => !e.exhausted && (growth > (((n * 7 + fseed) % N + 0.5) / N) || (sp && (n * 7 + fseed) % N === sp.k)));
  }

  const fireMats = new Map(), fireMat = (col, two = false) => fireMats.get(col) || fireMats.set(col, new THREE.MeshBasicMaterial({ color: col, side: two ? THREE.DoubleSide : THREE.FrontSide })).get(col);
  const animPart = (o, f) => { o.name = 'anim'; o.userData.anim = f; return o; };
  // The camps, on campThings' shapes and campPose's motion (render-camps.js, the 2D's too)
  let campTeam = '#fff', wireGeo = null;
  // a drawn edge: a square rod with open ends, 8 triangles
  const wire = (g, col, a, b, r) => { const m = pole(g, col, a, b, r, 'line'); m.geometry = wireGeo || (wireGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 4, 1, true)); return m; };
  function campShape(g, s){
    const at = s.at || [0, 0, 0], put = (geo, m, hull = geo) => { const o = new THREE.Mesh(own(geo), m); o.position.set(...at); if (hull) o.userData.hullGeo = hull; g.add(o); return o; }, lathe = (p, n) => new THREE.LatheGeometry(p.map(q => new THREE.Vector2(...q)), n);
    if (s.k === 'rod') pole(g, s.col, s.a, s.b, s.r);
    else if (s.k === 'lash') pole(g, s.col || campTeam, s.a, s.b, s.r);   // (a band of cloth in its team's colour)
    else if (s.k === 'eye') { pole(g, s.col, [-s.w, 0, 0], [s.w, 0, 0], s.r); pole(g, s.col, [0, 0, 0], [0, -s.h, 0], s.sr); }
    else if (s.k === 'box') { const [x0, y0, z0, x1, y1, z1] = s.b; boxAt(g, s.col, x0, z0, x1, z1, y0, y1, s.ink ? 'hull' : false); }
    else if (s.k === 'thatch') thatchRoof3(g, campTeam, s.p.b, s.p.H / HPX, s.p.R / HPX - 0.035, true, []);
    else if (s.k === 'log') log3(g, (s.x0 + s.x1) / 2, s.y || 0, s.z || 0, s.x1 - s.x0, s.r, s.col);
    // (the marks on a gold bar; the dark between two)
    else if (s.k === 'lines') { if (s.mark) { const c = '#' + s.col.match(/\d+/g).slice(0, 3).map(k => (+k).toString(16).padStart(2, '0')).join(''); for (const { p } of s.L) p.slice(1).forEach((q, i) => wire(g, c, p[i], q, 0.0065 * s.w)); } }
    else if (s.k === 'gap') { const sh = new THREE.Shape(s.p.map(([a, b]) => new THREE.Vector2(-a, b))); put(new THREE.ExtrudeGeometry(sh, { depth: s.l, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-s.l / 2, 0, 0), fireMat('#1c1200'), null); }
    else if (s.k === 'mesh') {
      const cols = new Map(), all = [], lines = [], geo = (P, N) => { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); if (N) q.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); else q.computeVertexNormals(); return q; };
      for (const { p, col, round } of s.f) { if (!cols.has(col)) cols.set(col, [[], []]); const [P, N] = cols.get(col);
        for (let i = 1; i + 1 < p.length; i++) { const T = [p[0], p[i], p[i + 1]], n = new THREE.Vector3().crossVectors(V3(T[1]).sub(V3(T[0])), V3(T[2]).sub(V3(T[0]))); if (n.lengthSq() < 1e-14) continue; n.normalize();
          for (const q of T) { P.push(...q); all.push(...q); if (round) { const l = Math.hypot(q[1], q[2]) || 1; N.push(0, q[1] / l, q[2] / l); } else N.push(n.x, n.y, n.z); } }
        if (s.edge) p.forEach((q, i) => lines.push(V3(q), V3(p[(i + 1) % p.length]))); }
      let hull = geo(all); for (const [col, [P, N]] of cols) { put(geo(P, N), mat(col), hull); hull = null; }
      if (s.ink) { const seen = new Set(); for (let i = 0; i < lines.length; i += 2) { const q = [lines[i], lines[i + 1]].map(v => v.toArray()), k = q.map(v => v.map(c => c.toFixed(3)).join()).sort().join('|'); if (!seen.has(k)) { seen.add(k); wire(g, s.ink, ...q, 0.0065); } } }
      else if (s.edge) g.add(new THREE.LineSegments(own(new THREE.BufferGeometry().setFromPoints(lines)), soft3('#6f685c')));
    }
    else if (s.k === 'turn') { const P = s.p, top = P[P.length - 1]; put(lathe([...P, [0.0001, top[1]]], 16), mat(s.col)); if (s.top) round(g, s.top, 0, 0, top[0] * 0.82, top[0] * 0.82, top[1], top[1] + 0.004, 14, false); }
    else if (s.k === 'ring') { put(lathe([[s.r, 0], [s.r, s.h], [s.r - s.t, s.h], [s.r - s.t, 0.02]], 18), mat(s.col + '|wall', true), new THREE.CylinderGeometry(s.r, s.r, s.h, 18, 1, true).translate(0, s.h / 2, 0)); round(g, s.in, at[0], at[2], s.r - s.t, s.r - s.t, 0, 0.03, 14, false); }
    else if (s.k === 'flame') put(lathe([[0.001, 0], [s.w * 0.75, s.h * 0.16], [s.w, s.h * 0.36], [s.w * 0.6, s.h * 0.68], [0.001, s.h]], 8), fireMat(s.col), null);
    else if (s.k === 'wheel') { const q = s.r - s.t; put(lathe([[s.r, -s.h], [s.r, s.h], [q, s.h], [q, -s.h], [s.r, -s.h]], 24).rotateZ(Math.PI / 2), mat(s.col)); for (const [y, z] of [[q + 0.01, 0], [0, q + 0.01]]) pole(g, s.col, [0, -y, -z], [0, y, z], 0.015); }
    else if (s.k === 'stream') s.p.slice(1).forEach((q, i) => pole(g, i % 2 ? '#ffd65a' : s.col, s.p[i], q, s.r, 'line'));
    else if (s.k === 'star') { const sh = new THREE.Shape(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, q = i % 2 ? 0.2 : 1; sh[i ? 'lineTo' : 'moveTo'](q * Math.cos(a), q * Math.sin(a)); } put(new THREE.ShapeGeometry(sh).rotateX(-0.5).rotateY(Math.PI / 4), fireMat('#fffbe0', true), null); }
    else if (s.k === 'puff') for (const [x, y, z, r] of CAMP_PUFF) { const o = put(new THREE.SphereGeometry(r, 9, 6), fireMat('#e6d3ac'), null); o.position.set(x, y, z); }
  }
  const campPut = (o, m) => { o.position.set(m.x || 0, m.y || 0, m.z || 0); o.rotation.set(m.rx || 0, m.ry || 0, m.rz || 0); const k = m.s || 1; o.scale.set(k * (m.sx || 1), k * (m.sy || 1), k); };
  // (a copy in the world — it knows its camp, and goes by that one's work, campWork — holds only the variants that show: three
  // walks every child, seen or not)
  function campMove(o){
    const U = o.userData, e = U.camp !== undefined && entitiesById.get(U.camp), W = e && campWork(e, U.look); if (W && !W.on && U.clk === W.clk && U.look !== 'gold') return;   // (at rest, as it stands)
    if (W) U.clk = W.on ? -1 : W.clk; const P = W ? campPoseOf(e, U.look) : campPose(U.look, 0);
    if (U.camp !== undefined && !U.all) { U.all = o.children.slice(); for (const c of U.all) c.traverse(q => { if (q !== c) { q.updateMatrix(); q.matrixAutoUpdate = false; } }); }
    if (U.all) o.children.length = 0;
    for (const c of U.all || o.children) { const [name, v] = c.userData.thing, m = P[name], on = !!m && m.v === v; c.visible = on; if (on) { campPut(c, m); if (U.all) o.children.push(c); } }
  }
  function camp3(g, e){
    campTeam = teamColor(e.team); const look = campLook(e), T = campThings(look), at = new THREE.Vector3(e.x, 0, e.y), here = p => { const o = new THREE.Group(); o.position.copy(at); p.add(o); return o; }, whole = e.complete && !e.openTop, broke = whole && e.maxHp ? campBroke(e.hp / e.maxHp) : 0;
    if (offMap(e) && !e.at) patch(g, '#8a7252|soil', e.x, e.y, e.x + 1, e.y + 1);   // (in the world: the ground's own worn earth)
    if (broke) { for (const q of campWreck(look, broke)) if (!q.s[0].from) { const o = new THREE.Group(); for (const s of q.s) campShape(o, s); campPut(o, q.m); here(g).add(o); } return; }
    if (isShed(look)) {   // (going up: board by board, each let down onto the last; nothing in it moves)
      for (const q of T.still) for (const b of !e.complete && q.boards || [q]) { const p = q.grow ? propPost(g, e, b.when) : prop(g, e, b.when); if (p !== g) p.userData.low = true; const o = here(p); for (const s of b.s) campShape(o, s); }
      return; }
    const tool = whole ? g : e.complete ? piece(g) : prop(g, e, CAMP_WHEN.tool);   // (broken: its beams go with its tool, its legs down to stumps)
    for (const q of T.still) { if (q.over) continue; const o = here(!e.complete ? (q.grow ? propPost : prop)(g, e, q.when) : q.when === CAMP_WHEN.floor ? g : tool); for (const s of q.s) campShape(o, s);
      if (q.grow && e.openTop) { const { a, b, r, col } = q.s[0], k = 0.2 + 0.12 * tileHash(q.l * 10 | 0, 3, 5); campShape(here(g), { k: 'rod', a, b: a.map((v, i) => v + (b[i] - v) * k), r, col }); } }
    if (!whole) {   // (a site or a broken one: it stands still)
      const P = campPose(look, 0), stock = e.complete ? g : prop(g, e, CAMP_WHEN.goods);
      for (const name in P) { const V = T.live[name], good = name[0] === 'g'; if (!V || 'bits star dust'.includes(name) || (good && !e.complete && name !== 'g0')) continue;
        const o = new THREE.Group(); for (const s of V.v[P[name].v]) campShape(o, s); campPut(o, P[name]); here(good ? stock : tool).add(o); }
      return; }
    const A = animPart(here(g), campMove); A.userData.look = look;
    for (const name in T.live) T.live[name].v.forEach((v, i) => { const o = new THREE.Group(); o.userData.thing = [name, i]; for (const s of v) campShape(o, s); A.add(o); });
  }

  // A building is some 50 parts (and as many outline shells): 50+ draw calls each, most of a crowded view's. Its still
  // parts are merged by material (bakePose, as the cached poses) into a handful; what moves — flags, the mill's
  // sails, a stable's horses — is lifted out first and put back as it was (its outline shells ride with it: children).
  // An animal is ~50 draw calls (every blob and its outline shell), posed by its named pivots (body, legs, neck, head,
  // tail). Under each pivot, the unnamed rigid pieces (and their shells) merge by material in the pivot's own frame,
  // so they still move with it; anything named (a puff, an eye, a band) stays its own mesh for the code that finds it.
  // (The dragon keeps its parts: its wings' membranes are rebuilt live.)
  function bakeRigid(g, loose = null, merge = false){ // loose: names that may merge too (a living sheep's wool puffs: only a carcass is plucked)
    const plain = o => (!o.name || (loose && loose.has(o.name))) && !o.userData.live && (o.isMesh || o.isLineSegments) && !Array.isArray(o.material) && o.children.every(plain); // (live: moved or reshaped every frame on its own)
    const nodes = []; g.traverse(o => { if (!o.isMesh && !o.isLineSegments) nodes.push(o); });
    for (const n of nodes) {
      const parts = n.children.filter(c => c.isMesh && plain(c));
      if (parts.length < 2) continue;
      const tmp = new THREE.Group(); for (const c of parts) { n.remove(c); tmp.add(c); }   // (tmp at identity: the parts keep their frame in n)
      const baked = bakePose(tmp, merge);
      tmp.traverse(o => { if (o !== tmp && o.geometry && o.geometry.userData.own && !o.geometry.userData.kept) o.geometry.dispose(); });
      for (const c of baked.children.slice()) { if (c.geometry && c.geometry.userData.baked) c.geometry.userData.own = true; n.add(c); }
    }
  }
  const SHEEP_LOOSE = new Set(['puff']);
  // An animal at the game's detail (as a unit's rig: 0.6) — the lab's full detail made a sheep 12k triangles, most of it
  // twenty wool puffs; the outlines follow the same spheres.
  function animalModel(kind, tc){ const p0 = POLY; POLY = 0.6; try { return ANIMAL_MODELS[kind](tc); } finally { POLY = p0; } }
  function bakeStill(g){
    const live = []; g.traverse(o => { if (o.name === 'flag' || o.name === 'sails' || o.name === 'pennant' || o.name === 'cloth' || o.name === 'plate' || o.name === 'anim' || o.name === 'crop' || o.name === 'ownEarth') live.push(o); else if (o.name === 'horseNeck' && o.parent && o.parent !== g) live.push(o.parent); });
    const lift = live.filter(o => !live.some(p => p !== o && p.getObjectById(o.id)));   // (outermost only)
    g.updateMatrixWorld(true);
    const hold = new THREE.Group(); hold.updateMatrixWorld(true);
    // (a moving part merged too: round its own pivots — a horse's neck, head, tail — or whole, as the sails that only turn)
    for (const o of lift) { hold.attach(o); if (o.name === 'cloth' || o.name === 'plate' || o.name === 'crop' || o.name === 'ownEarth') continue; if (o.name === 'sails') bakeWhole(o); else if (o.name === 'anim') o.children.forEach(c => bakeRigid(c, null, true)); else bakeRigid(o, null, true); }   // (its parts, each moving on its own)
    bakeWhole(g);
    for (const o of lift) g.attach(o);
  }
  // A finished building's still parts never move: their matrices made once, not recomposed by three every frame (a town
  // is hundreds of them). Its moving parts (bakeStill's live ones, a horse) keep updating, under their frozen parents.
  const LIVE_PARTS = new Set(['flag', 'sails', 'pennant', 'cloth', 'plate', 'anim']);
  function freezeStill(g){
    const f = o => { if (LIVE_PARTS.has(o.name) || o.children.some(c => c.name === 'horseNeck')) return;
      o.matrixAutoUpdate = false; o.updateMatrix(); o.children.forEach(f); };
    f(g); g.updateMatrixWorld(true);
  }
  function bakeWhole(g){
    const baked = bakePose(g, true);
    g.traverse(o => { if (o !== g && o.geometry && o.geometry.userData.own && !o.geometry.userData.kept) o.geometry.dispose(); });
    for (const c of g.children.slice()) g.remove(c);
    for (const c of baked.children.slice()) { if (c.geometry && c.geometry.userData.baked) c.geometry.userData.own = true; g.add(c); } // (own: dropSolid frees it)
  }
  // (models the same in every age: an age-up re-keyed every farm, rebuilt for nothing)
  const AGELESS = new Set(['FARM', 'MONASTERY', 'LCAMP', 'MCAMP']);
  // A finished building's model is the same for every building of its kind, age and team: made ONCE, at the origin, and
  // each building takes a copy placed by its position — its geometry shared (a second barracks, an age-up's fifty
  // buildings: no model made again). Not a house or a farm (their shape is their spot's: their neighbours, their crop),
  // a site or a damaged one (their parts each their own). A copy's own: its root and its moving parts' transforms; its
  // spots in the world (smoke) and a horse's gait seed set here.
  // A building's model at the game's detail (the units' own, 0.6: its round parts — a Barracks' horse, a stall's goods —
  // were built at the lab's, most of the model's triangles). The lab and the icons build theirs whole (MODELS).
  function gameModel(btype, g, e){ SEEN_INTO = !e.complete || !!e.openTop; const p0 = POLY; POLY = 0.6; try { MODELS[btype](g, e); } finally { POLY = p0; SEEN_INTO = false; } }
  const SHARED_MODELS = new Set(['TC', 'BARRACKS', 'LCAMP', 'MCAMP', 'MILL', 'TOWER', 'PTOWER', 'MARKET', 'CASTLE', 'MONASTERY']);
  const bldTemplates = new Map();
  function sharedModel(e, key){
    const sk = e.btype + '|' + key; let T = bldTemplates.get(sk);
    if (!T) { const eL = { ...e, x: 0, y: 0, at: { x: e.x, y: e.y } }; T = new THREE.Group();
      gameModel(e.btype, T, eL); footPlate(T, eL); addHulls(T); bakeStill(T); const c = centerOf(eL); levelGeo(T, c.x, c.y, true);
      T.traverse(o => { if (o.geometry) o.geometry.userData.own = false; });   // (shared: never freed with a building)
      bldTemplates.set(sk, T); }
    const g = T.clone(), src = [], dst = []; T.traverse(o => src.push(o)); g.traverse(o => dst.push(o));
    for (let i = 0; i < src.length; i++) { const o = dst[i]; o.userData = { ...src[i].userData };   // (clone() copies userData through JSON: an anim's function lost)
      if (o.userData.horseSeed !== undefined) o.userData.horseSeed = e.id * 0.37 % 1; }
    for (const o of dst) if (o.userData.look) { o.userData.camp = e.id; campMove(o); }
    g.position.set(e.x, 0, e.y); g.userData.bid = e.id;
    if (g.userData.smoke) g.userData.smoke = g.userData.smoke.map(([x, y, z]) => [x + e.x, y, z + e.y]);
    freezeStill(g); return g;
  }
  // A model's key: what shapes it
  function modelKey(e, hurt){
    return (AGELESS.has(e.btype) ? '-' : ageOf(e)) + ':' + teamColor(e.team) + ':' + (e.w || 0) + 'x' + (e.h || 0) + ':' + (e.complete ? 1 : 0) + (hurt ? ':hurt' : '')
      + (e.btype === 'FARM' ? (e.exhausted ? ':x' : '') : e.btype === 'HOUSE' ? houseKey(e) + (houseFlush(e) || []).map(Number).join('') : e.btype === 'DOCK' ? ':' + dockSide(e.x, e.y) : e.btype === 'LCAMP' || e.btype === 'MCAMP' ? ':' + campLook(e) + (e.complete && e.maxHp ? campBroke(e.hp / e.maxHp) : '') : '');   // (a Dock: which way it faces — its site, its model)
  }
  function refreshModel(e){
    const hurt = isHurt(e);
    const key = modelKey(e, hurt);
    let rec = solids.get(e.id);
    if (rec && rec.crop && rec.key === key) { const m = cropMask(e); if (m !== rec.crop.material.userData.cropU.value) cropCut(e, rec.crop, m); }   // (its crop: a mask, set in place)
    if (!rec || rec.key !== key) {
      if (bldSpent > BLD_MS) { bldLeft = true; return; }   // (as refreshWall)
      const tb = performance.now();
      // (a site's or a damaged look's template: made a few ms a frame — what it showed stays till it is ready)
      let tp = null; if (!e.complete || hurt) { tp = siteTemplate(e, key, hurt, bldSpent === -Infinity ? null : SITE_STEP_MS); if (!tp || tp.madeAt === frame) { bldLeft = true; bldSpent += performance.now() - tb; return; } }
      if (rec) { if (rec.site && e.complete) siteDone(e); dropSolid(rec); }
      let g;
      let cp = null;
      if (e.complete && !hurt && SHARED_MODELS.has(e.btype)) g = sharedModel(e, key);
      else if (!e.complete || hurt) { cp = siteCopy(tp, e); g = cp.obj;
        if (e.btype === 'FARM' && !e.complete) { const crop = new THREE.Mesh(cropGeo(e.w || 2, e.h || 2, (e.x * 7 + e.y * 13) % 15), cropMat(cropMask(e)));   // (being sown: its sheaves come up as it's built)
          crop.position.set(e.x - g.position.x, 0, e.y - g.position.z); crop.name = 'crop'; crop.userData.siteOwn = true; cropGrow(e, crop); g.add(crop); } }
      else {
        g = new THREE.Group();
        gameModel(e.btype, g, hurt ? { ...e, openTop: true } : e); g.userData.bid = e.id; // (the world view's click picks it by this; a damaged one open under its roof)
        footPlate(g, e);
        addHulls(g);
        if (e.complete && !hurt) { bakeStill(g); const c = centerOf(e); levelGeo(g, c.x, c.y); freezeStill(g); }   // (a site, or a damaged one, stays in parts: constructionSite reads each wall's depth)
      }
      scene.add(g);
      const horses = [];
      g.traverse(o => {
        if (o.name === 'horseNeck') o.parent.userData.body = true, horses.push({ neck: o, head: o.getObjectByName('horseHead'), tail: o.parent.getObjectByName('horseTail'), seed: o.parent.userData.horseSeed });
      });
      const pennants = [], cloths = [], anims = []; g.traverse(o => { if (o.name === 'anim') anims.push(o); if (o.name === 'pennant') pennants.push(o); if (o.name === 'cloth') cloths.push(o); });
      rec = { obj: g, key, cloths, crop: e.btype === 'FARM' ? g.getObjectByName('crop') : null, earth: e.btype === 'FARM' ? g.getObjectByName('ownEarth') : null, sails: g.getObjectByName('sails'), horses, pennants, anims, smoke: g.userData.smoke, barracks: e.btype === 'BARRACKS', roof: e.complete && g.userData.roof ? g.userData.roof.map(p => ({ ...p, obj: null, key: '' })) : null, yard: g.userData.yard ? g.userData.yard.map(p => ({ ...p, obj: null, key: '' })) : null, team: e.team, age: ageOf(e) };
      if (!e.complete) { rec.site = cp.drive; rec.siteOf = e.id; }
      else if (hurt) { const b = BLDGS[e.btype]; rec.dmg = buildingDamage(g, e.x, e.y, e.w || b.w, e.h || b.h, cp.drive, cp.look); rec.dmg.jump(Math.min(DMG_FROM, e.hp / e.maxHp)); }
      solids.set(e.id, rec);
      bldSpent += performance.now() - tb;
    }
  }
  // open ground (a plaza, a field), water, a shed on posts, one post: no walls to scaffold
  const openSite = btype => btype === 'MARKET' || btype === 'FARM' || btype === 'DOCK' || btype === 'LCAMP' || btype === 'MCAMP';
  // a finished building hurt enough to show it (a farm is worn out, not broken; a camp's wrecks are models of their own: campWreck)
  const isHurt = e => e.complete && e.btype !== 'FARM' && e.btype !== 'LCAMP' && e.btype !== 'MCAMP' && e.hp < e.maxHp * DMG_FROM;
  // ---- A construction site: the finished model rising from the ground (cut at the build height, never squashed — the
  // roof, windows and door keep their shape), inside a scaffold whose work deck rides
  // the cut. g: a finished, baked model; its footprint (x0, z0, w, h). Returns { set(progress 0..1) }.
  const SITE_LIVE = new Set(['flag', 'flagPole', 'pennant', 'sails', 'millShaft', 'goods', 'plate', 'anim', 'ownEarth']); // a site's parts with their own life: never merged
  const ROOFED_SHADE = 0.2;   // (…and under a whole roof, through the windows)
  const SITE_SHADE = 0.66; // how much light reaches inside a broken building's walls (their inner faces, and the ground they enclose)
  // Finished: the scaffold comes down in a ring of dust round the footprint.
  function siteDone(e){
    const b = BLDGS[e.btype], w = e.w || b.w, h = e.h || b.h, n = Math.min(24, Math.round(2 * (w + h)));
    for (let i = 0; i < n; i++) { const u = (i + 0.5) / n * 2 * (w + h), x = u < w ? e.x + u : u < w + h ? e.x + w : u < 2 * w + h ? e.x + 2 * w + h - u : e.x,
      z = u < w ? e.y : u < w + h ? e.y + u - w : u < 2 * w + h ? e.y + h : e.y + 2 * (w + h) - u;
      puffBurst(x, 0.04, z, 2); }
  }
  // A construction site's walls as real slabs, one geometry: each wall face (near vertical) with its inner face its
  // depth D in, the rim along its outline and the tunnels round its openings joining the two. Flat faces (a floor, a flat
  // top) stay single, marked clipOnly: a site shows them once it reaches them, never squished into a lid.
  // jag: also sliced into narrow upright strips on one world grid, so a damaged wall's top can break to a jagged line.
  // By SHAPE: the same wall on another tile is the same slabs, moved (the strips' grid, COL, divides a tile, so it
  // moves with them) — a town of one kind of house under fire cuts its walls once, not once a house.
  // (a frame's builds only — the same wall shape again within it: cleared each frame. Kept, it doubled every slab its
  // builds hold, and grew with every shape a long game met)
  const thickCache = new Map();
  function thickGeo(faces, D, nMats, jag = false, wallSpec = null){
    if (faces.some(f => f.smooth)) return thickGeoMake(faces, D, nMats, jag, wallSpec);
    let ox = Infinity, oz = Infinity; for (const f of faces) for (const p of f.loop) { if (p[0] < ox) ox = p[0]; if (p[2] < oz) oz = p[2]; }
    ox = Math.floor(ox); oz = Math.floor(oz);
    const r = v => Math.round(v * 1e4), at = p => r(p[0] - ox) + ',' + r(p[1]) + ',' + r(p[2] - oz);
    const key = D + '|' + nMats + '|' + jag + '|' + (wallSpec ? wallSpec.top : '') + '|' + faces.map(f => f.loop.map(at).join(';') + '>' + f.out.join(',') + '>' + (f.mat || 0) + (f.cut ? 'c' : '') + (f.lining ?? '') + '>' + (f.holes || []).map(h => at(h.at) + ':' + r(h.w) + ':' + r(h.h) + (h.arch || '')).join(';')).join('/');
    let g = thickCache.get(key);
    if (!g) { const sh = p => [p[0] - ox, p[1], p[2] - oz];
      thickCache.set(key, g = thickGeoMake(faces.map(f => ({ ...f, loop: f.loop.map(sh), holes: (f.holes || []).map(h => ({ ...h, at: sh(h.at) })) })), D, nMats, jag, wallSpec)); }
    return g.clone().translate(ox, 0, oz);
  }
  function thickGeoMake(faces, D, nMats, jag, wallSpec){
    const buckets = Array.from({ length: nMats }, () => []), body = wallBody(faces, D);
    const UP = new THREE.Vector3(0, 1, 0);
    // s: each corner's slide (rising 1 per unit: wallBody.slide) — a site presses it down along that
    // lin: a wall back's lining (its material above the deck: the slicing below sends it there), -1 none
    // floor: a cut storey's cap's foot (its cap shows only past it: see the site shader), -1 none
    const put = (b, p0, p1, p2, want, clip, nf, inside = 0, s = [UP, UP, UP], lin = -1, floor = -1) => {
      const n = new THREE.Vector3().subVectors(p1, p0).cross(new THREE.Vector3().subVectors(p2, p0));
      if (n.lengthSq() < 1e-14) return;
      if (n.dot(want) < 0) { n.negate(); [p1, p2] = [p2, p1]; s = [s[0], s[2], s[1]]; }
      n.normalize();
      [p0, p1, p2].forEach((q, i) => b.push(q, nf ? nf(q) : n, clip + 2 * inside + 4 * (lin + 1), s[i], floor));        // (clipOnly | inner face << 1 | lining+1 << 2)
    };
    const top = Math.max(...faces.flatMap(f => f.loop.map(p => p[1])));
    // (a thick wall's back above its deck is outdoors, lit as the finished one's; only below it the inside, in shade — a
    // merlon's back was dark)
    const deckY = wallSpec ? body.deckY : -Infinity;
    for (const f of faces) {
      const pts = f.loop.map(V3), n = new THREE.Vector3();
      for (let k = 0; k < pts.length; k++) { const a = pts[k], c = pts[(k + 1) % pts.length]; n.x += (a.y - c.y) * (a.z + c.z); n.y += (a.z - c.z) * (a.x + c.x); n.z += (a.x - c.x) * (a.y + c.y); }
      n.normalize(); if (n.dot(V3(f.out)) < 0) n.negate();
      if (Math.abs(n.y) >= 0.5 && pts.every(p => p.y >= top - 1e-4)) continue;   // (a flat top on the walls' tops: they close it themselves, pressed down)
      if (n.y < -0.5) continue;                                                  // (an underside: never seen from above, and two-sided it would lie on the ground)
      const up = new THREE.Vector3(0, 1, 0), v = up.clone().addScaledVector(n, -n.y);
      if (v.lengthSq() < 1e-6) v.set(1, 0, 0).addScaledVector(n, -n.x);
      v.normalize(); const u = new THREE.Vector3().crossVectors(v, n), o = pts[0];
      const to2 = p => { const d = p.clone().sub(o); return new THREE.Vector2(d.dot(u), d.dot(v)); };
      const to3 = q => o.clone().addScaledVector(u, q.x).addScaledVector(v, q.y);
      const b = buckets[f.mat || 0], wall = Math.abs(n.y) < 0.5, contour = pts.map(to2);
      const cl = f.cut ? 1 : 0;   // (cut: a site cuts this wall at its build line, not pressing it down — a storey over another's)
      const holes = wall ? (f.holes || []).map(h => { const c = to2(V3(h.at)); return (h.arch ? archPts(h.w, h.h, h.arch).map(q => [c.x + q[0], c.y + q[1]]) : [[c.x - h.w / 2, c.y], [c.x + h.w / 2, c.y], [c.x + h.w / 2, c.y + h.h], [c.x - h.w / 2, c.y + h.h]]).map(q => new THREE.Vector2(...q)); }) : [];
      const all = contour.concat(...holes), tris = THREE.ShapeUtils.triangulateShape(contour, holes);
      if (!wall) { for (const [i0, i1, i2] of tris) put(b, to3(all[i0]), to3(all[i1]), to3(all[i2]), n, 1); continue; }
      // the inner face straight in (level), not along a leaning wall's tilted facing: both faces keep every height, so a
      // tapered wall's (the mill's) inner rim rises in step with its outer one
      const nh = new THREE.Vector3(n.x, 0, n.z).normalize(), inset = p => body.inset(p, nh), back = n.clone().negate();
      const sd = v.clone().divideScalar(v.y);   // (a leaning wall presses down along its lean: its cut stays on it, exact)
      const nf = f.smooth ? q => f.smooth(q).clone() : null, nb = f.smooth ? q => f.smooth(q.clone().addScaledVector(nh, D)).clone().negate() : null;
      const tB = wallSpec ? buckets[wallSpec.top] : b, lin = wallSpec ? f.lining ?? f.mat ?? 0 : -1;   // (the solid's top, its back's lining: as the finished one's)
      const S = p => body.slide(p, sd);
      for (const [i0, i1, i2] of tris) { const A = to3(all[i0]), B = to3(all[i1]), C = to3(all[i2]), s3 = [S(A), S(B), S(C)];
        put(b, A, B, C, n, cl, nf, 0, s3); put(b, inset(A), inset(B), inset(C), back, cl, nb, 1, s3, lin); }
      // face → inset quads: along the outline (facing out, in the face's plane) and round each opening (facing into it)
      const quad = (bb, a, c, w, ins, clp = cl, floor = -1) => { const sa = S(a), sc = S(c); put(bb, a, c, inset(c), w, clp, null, ins, [sa, sc, sc], -1, floor); put(bb, a, inset(c), inset(a), w, clp, null, ins, [sa, sc, sa], -1, floor); };
      const foot = Math.min(...pts.map(p => p.y));
      for (let k = 0; k < contour.length; k++) { const a = pts[k], c = pts[(k + 1) % pts.length], w = body.outward(contour, k, u, v), sh = body.shared(a, c);
        // (a shared edge is inside the body — a corner, a storey's foot — but a storey's top seam is its cap while it rises)
        if (sh && (Math.abs(a.y - c.y) > 1e-6 || w.y < 0.5)) continue;
        // its top: pressed down to the build line as its cap — a cut wall's too (cut, it was gone: the wall stood open),
        // from its own foot up. Rising, it is the wall's own cut; a ruin's is its broken top (the solid's, a rim's planks).
        if (w.y >= 0.5) quad(sh || !jag ? b : tB, a, c, w, 0, 0, cl && foot > 1e-4 ? foot : -1);
        else quad(w.y < -0.5 ? b : tB, a, c, w, 0); }
      for (const h of holes) { const loop = h.map(to3), hc = loop.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(loop.length);   // (an opening's sides: in the shade too)
        for (let k = 0; k < loop.length; k++) { const a = loop[k], c = loop[(k + 1) % loop.length]; quad(b, a, c, hc.clone().sub(a.clone().add(c).multiplyScalar(0.5)), 1); } }
    }
    // Sliced into thin horizontal bands: pressing a triangle's upper corners straight down is exact only for one that
    // doesn't reach far past the build height (a long diagonal one — round a window, up a gable — would open a gap).
    const geo = new THREE.BufferGeometry(), pos = [], nrm = [], clip = [], inside = [], slide = [], BAND = jag ? 0.055 : 0.03, COL = 0.14; // (a broken top needn't be as fine as a rising one; 0.03: a pixel or so in the map view — at 0.015 a big site was twice the triangles and the build)
    const cut = (poly, y, keepAbove, ax = 'y') => { const out = [];              // a convex polygon's part above / below y (along ax)
      const lo = (a, c) => a.p[ax] < c.p[ax] || (a.p[ax] === c.p[ax] && (a.p.x < c.p.x || (a.p.x === c.p.x && a.p.y < c.p.y)));
      for (let k = 0; k < poly.length; k++) { const a = poly[k], c = poly[(k + 1) % poly.length], ia = keepAbove ? a.p[ax] >= y : a.p[ax] <= y, ic = keepAbove ? c.p[ax] >= y : c.p[ax] <= y;
        if (ia) out.push(a);
        if (ia !== ic) { const [e0, e1] = lo(a, c) ? [a, c] : [c, a], f = (y - e0.p[ax]) / (e1.p[ax] - e0.p[ax]); // (from its lower end, whichever side asks: the same point)
          out.push({ p: e0.p.clone().lerp(e1.p, f), n: e0.n.clone().lerp(e1.n, f).normalize(), s: e0.s.clone().lerp(e1.s, f) }); } }
      return out; };
    // a polygon diced on the world grid along ax (step st): its pieces
    const dice = (polys, ax, st) => polys.flatMap(poly => { if (poly.length < 3) return [];
      const vs = poly.map(v => v.p[ax]), lo = Math.min(...vs), hi = Math.max(...vs), k0 = Math.floor(lo / st + 1e-6), k1 = Math.ceil(hi / st - 1e-6);
      if (k1 - k0 <= 1) return [poly];
      const out = []; for (let k = k0; k < k1; k++) { const q = cut(cut(poly, Math.max(lo, k * st), true, ax), Math.min(hi, (k + 1) * st), false, ax); if (q.length >= 3) out.push(q); }
      return out; });
    // (each piece to its material's run: a back above the deck goes to its lining's)
    const outs = buckets.map(() => ({ pos: [], nrm: [], clip: [], inside: [], slide: [], floor: [] }));
    buckets.forEach((b, m) => {
      for (let k = 0; k < b.length; k += 15) {
        const tri = [0, 5, 10].map(d => ({ p: b[k + d], n: b[k + d + 1], s: b[k + d + 3] })), cl = b[k + 2] & 1, ins = (b[k + 2] >> 1) & 1, lin = (b[k + 2] >> 2) - 1, fl = b[k + 4];
        const ys = tri.map(v => v.p.y), lo = Math.min(...ys), hi = Math.max(...ys);
        // (on one grid for the whole building: neighbours split a shared edge at the same heights, so no crack opens along it)
        const k0 = Math.floor(lo / BAND + 1e-6), k1 = Math.max(k0 + 1, Math.ceil(hi / BAND - 1e-6));
        // (a flat one: nothing to slice — kept whole)
        const bands = (cl || hi - lo < 1e-6 ? [[lo, hi]] : Array.from({ length: k1 - k0 }, (_, i) => [Math.max(lo, (k0 + i) * BAND), Math.min(hi, (k0 + i + 1) * BAND)]).filter(([y0, y1]) => y1 - y0 > 1e-7))
          .flatMap(([y0, y1]) => y0 < deckY - 1e-7 && deckY < y1 - 1e-7 ? [[y0, deckY], [deckY, y1]] : [[y0, y1]]);   // (split at the deck)
        for (const [y0, y1] of bands) {
          // a thick wall's back above its deck (or with none) is outdoors: lit, and in its lining — below, the inside
          const out = ins && lin >= 0 && (y0 + y1) / 2 > deckY, o = outs[out ? lin : m], pIns = out ? 0 : ins;
          const band = bands.length > 1 ? cut(cut(tri, y0, true), y1, false) : tri;
          for (const poly of jag && !cl ? dice(dice([band], 'x', COL), 'z', COL) : [band])
          for (let q = 1; q + 1 < poly.length; q++) for (const v of [poly[0], poly[q], poly[q + 1]]) { o.pos.push(v.p.x, v.p.y, v.p.z); o.nrm.push(v.n.x, v.n.y, v.n.z); o.clip.push(cl); o.inside.push(pIns); o.slide.push(v.s.x, v.s.y, v.s.z); o.floor.push(fl); }
        }
      }
    });
    let start = 0;
    const app = (to, from) => { for (let i = 0; i < from.length; i++) to.push(from[i]); };   // (no spread: a big building's run would overflow the call stack)
    const floor = [];
    for (const [m, o] of outs.entries()) { const c = o.pos.length / 3; app(pos, o.pos); app(nrm, o.nrm); app(clip, o.clip); app(inside, o.inside); app(slide, o.slide); app(floor, o.floor); geo.addGroup(start, c, m); start += c; }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('clipOnly', new THREE.Float32BufferAttribute(clip, 1));
    geo.setAttribute('inside', new THREE.Float32BufferAttribute(inside, 1));
    geo.setAttribute('slide', new THREE.Float32BufferAttribute(slide, 3));
    geo.setAttribute('capFloor', new THREE.Float32BufferAttribute(floor, 1));
    return geo;
  }
  // A site's walls' inner feet (where their insides meet the ground: the inside's outline) and all their feet, in world xz.
  function innerFeet(o){
    o.updateMatrixWorld(true);
    const P = o.geometry.attributes.position, In = o.geometry.attributes.inside, v = new THREE.Vector3(), pts = [], all = [];
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); if (v.y < 1e-3) { all.push([v.x, v.z]); if (In.getX(i) > 0.5) pts.push([v.x, v.z]); } }
    return { pts, all };
  }
  // a flat convex fan over points (xz) at height y, facing up
  function hullFan(ps, y){ ps = ps.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], hi = [];
    for (const p of ps) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of ps.slice().reverse()) { while (hi.length > 1 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    const hull = lo.slice(0, -1).concat(hi.slice(0, -1)), pos = [];
    if (hull.length < 3) return null;
    for (let k = 1; k + 1 < hull.length; k++) for (const q of [hull[0], hull[k + 1], hull[k]]) pos.push(q[0], y, q[1]);
    const geo = own(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); return geo; }
  // The ground a site's walls enclose, in their shade: the walls' inner feet (convex hull), a dark film just above the grass.
  let _floorMat = null, _floorDepthMat = null;
  function floorShade(o, jag){
    const { pts, all } = innerFeet(o);
    if (pts.length < 3) return null;
    const geo = hullFan(pts, 0.004), under = hullFan(all, 0.002); if (!geo) return null;   // (the twin a hair lower: at one height their two triangulations z-fought, the shade flickering)
    _floorMat = _floorMat || new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 1 - SITE_SHADE, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }); // (single pass: a see-through two-sided material is otherwise drawn twice, recompiled each time)
    // its twin writes depth only, drawn first, over the walls' whole footprint: the ground blocks nothing, so without it an
    // outline shell's floor shows black through the open top
    _floorDepthMat = _floorDepthMat || new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    const m = jag ? new THREE.Mesh(geo, _floorMat) : new THREE.Group();   // (going up: open to the sky, no shade)
    if (jag) { const d = new THREE.Mesh(under || geo, _floorDepthMat); d.renderOrder = -0.5; m.add(d); }   // (the twin: under the walls too; a damaged building's only — a site's walls start pressed flat onto it and fought it)
    return m;
  }
  // jag: a damaged building (buildingDamage) — walls broken to a jagged top, pieces crumbling; no scaffold.
  const SITE_NOISE = `float siteH(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float siteN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(siteH(i), siteH(i + vec2(1.0, 0.0)), f.x), mix(siteH(i + vec2(0.0, 1.0)), siteH(i + vec2(1.0, 1.0)), f.x), f.y); }`;
  // A site, or a damaged building's look, is made ONCE a kind (its btype and model key) and copied for each building:
  // the copy shares the geometry; its cut materials are its own (the same programs) on its own uniforms and clip planes.
  // Kept while any building shows one, the oldest unused dropped past SITE_TEMPLATES.
  const siteTemplates = new Map(), SITE_TEMPLATES = 16;
  // A geometry's equal vertices shared, and the unused dropped (bakePose's merges: every triangle its own corners, and a
  // part's material bringing all the part's corners — a Town Center's site held ~10× the vertices it draws). The same
  // triangles, groups and draw order; only the copies go.
  function shareVerts(geo, q = 1e5){
    const A = Object.values(geo.attributes), n = geo.attributes.position.count, idx = geo.index ? geo.index.array : null, m = idx ? idx.length : n;
    let W = 0; for (const a of A) W += a.itemSize;
    // each vertex its attributes, rounded (1e-5), in one row; a hash of the row finds its equals (a match checked whole).
    // Only those the triangles use: a merged part's own index can use a few of a shared run's vertices — the rest go too.
    const Q = new Int32Array(W), P = [], map = new Map(), remap = new Int32Array(n).fill(-1), keep = [], next = [];
    for (let t = 0; t < m; t++) { const i = idx ? idx[t] : t; if (remap[i] >= 0) continue;
      let o = 0; for (const a of A) for (let c = 0; c < a.itemSize; c++) Q[o++] = Math.round(a.array[i * a.itemSize + c] * q);
      let h = 0; for (let c = 0; c < W; c++) h = Math.imul(h ^ Q[c], 2654435761) + c | 0;
      const j = map.get(h); let found = -1;
      for (let k = j === undefined ? -1 : j; k >= 0; k = next[k]) { let eq = true; for (let c = 0; c < W; c++) if (P[k * W + c] !== Q[c]) { eq = false; break; } if (eq) { found = k; break; } }
      if (found < 0) { found = keep.length; keep.push(i); next.push(j === undefined ? -1 : j); map.set(h, found); for (let c = 0; c < W; c++) P.push(Q[c]); }
      remap[i] = found; }
    if (!keep.length) keep.push(0);   // (none used: one left, so its bounds aren't empty — three logs a NaN radius)
    const u = keep.length;
    // each attribute in the smallest type that holds it near enough: a normal as signed bytes (lighting and the outline's
    // push want its direction to ~1%), a flag or an id (whole numbers 0..255) as bytes. (Not a colour: as bytes, the
    // walls' team colour went white)
    for (const [name, a] of Object.entries(geo.attributes)) {
      const f32 = a.array instanceof Float32Array && !a.normalized; let kind = 0;   // 0: as it is, 1: signed bytes ±1, 3: whole bytes
      if (f32 && name === 'normal') kind = 1;
      else if (f32 && a.itemSize === 1) { kind = 3; for (let j = 0; j < u; j++) { const x = a.array[keep[j]]; if (!(x >= 0 && x <= 255 && x === Math.round(x))) { kind = 0; break; } } }
      const out = kind === 1 ? new Int8Array(u * a.itemSize) : kind ? new Uint8Array(u * a.itemSize) : new a.array.constructor(u * a.itemSize);
      for (let j = 0; j < u; j++) for (let c = 0; c < a.itemSize; c++) { const x = a.array[keep[j] * a.itemSize + c];
        out[j * a.itemSize + c] = kind === 1 ? Math.round(Math.max(-1, Math.min(1, x)) * 127) : x; }
      geo.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize, kind === 1 || a.normalized)); }
    const ni = u > 65535 ? new Uint32Array(m) : new Uint16Array(m);
    for (let t = 0; t < m; t++) ni[t] = remap[idx ? idx[t] : t];
    geo.setIndex(new THREE.BufferAttribute(ni, 1));
  }
  // budget (ms): given one, the template is made a step at a time — null till it is ready (asked again next frame, it
  // goes on from where it stopped: sitePending); with none, whole and now.
  const sitePending = new Map(), SITE_STEP_MS = 8;
  function siteTemplate(e, key, hurt, budget = null){
    const tk = e.btype + '|' + key; let tp = siteTemplates.get(tk);
    if (tp) return tp;
    const t0 = performance.now(), over = () => budget != null && performance.now() - t0 > budget;
    let pd = sitePending.get(tk);
    if (!pd) { const g0 = new THREE.Group(), b = BLDGS[e.btype], w = e.w || b.w, h = e.h || b.h; g0.userData.levelAs = e;
      gameModel(e.btype, g0, hurt ? { ...e, openTop: true } : e); footPlate(g0, e); addHulls(g0);
      pd = { g: g0, e, look: hurt ? damageLook(g0) : null, it: constructionSiteGen(g0, e.x, e.y, w, h, !hurt && !openSite(e.btype), hurt) }; sitePending.set(tk, pd);
      if (sitePending.size > 8) sitePending.delete(sitePending.keys().next().value);   // (one never asked for again — its building gone: dropped)
      if (over()) return null; }
    let r; for (;;) { r = pd.it.next(); if (r.done) break; if (over()) return null; }
    sitePending.delete(tk);
    const g = pd.g, look = pd.look, S = r.value.S; e = pd.e;   // (placed where the one that began it stands: siteCopy moves each copy to its own)
    g.traverse(o => { if (o.geometry) o.geometry.userData.own = false; });   // (shared: never freed with a copy)
    tp = { g, S, look, x: e.x, y: e.y, madeAt: budget != null ? frame : -1 }; siteTemplates.set(tk, tp);   // (madeAt: finished this frame, in steps — its first copy waits for the next)
    if (siteTemplates.size > SITE_TEMPLATES) {
      const used = new Set(); for (const r of solids.values()) if (r.obj && r.obj.userData.tpl) used.add(r.obj.userData.tpl);
      for (const f of falls) if (f.g.userData.tpl) used.add(f.g.userData.tpl);
      for (const [k, t] of siteTemplates) { if (siteTemplates.size <= SITE_TEMPLATES) break; if (t === tp || used.has(t)) continue;
        siteTemplates.delete(k); t.g.traverse(o => { if (o.geometry) { const eg = edgeCache.get(o.geometry); if (eg) { eg.dispose(); edgeCache.delete(o.geometry); } o.geometry.dispose(); } });
        for (const m of t.S.mats) m.dispose(); } }
    return tp;
  }
  function siteCopy(tp, e){
    const g = tp.g.clone(), src = [], dst = []; tp.g.traverse(o => src.push(o)); g.traverse(o => dst.push(o));
    const map = new Map(); for (let i = 0; i < src.length; i++) { map.set(src[i], dst[i]); dst[i].userData = { ...src[i].userData }; }   // (clone() copies userData through JSON)
    const S0 = tp.S, off = [e.x - tp.x, e.y - tp.y], M = o => o && (map.get(o) || o);
    g.position.set(off[0], 0, off[1]); g.userData.bid = e.id; g.userData.tpl = tp;
    if (g.userData.smoke) g.userData.smoke = g.userData.smoke.map(([x, y, z]) => [x + off[0], y, z + off[1]]);
    // (the planes are world-space and level: moved along the ground they cut the same; the levelling centre moves with it)
    const U = { siteY: { value: 0 }, siteJag: { value: 0 }, siteShade: { value: S0.siteShade.value }, crumble: S0.crumble ? { value: 0 } : null, below: S0.below.clone(),
      level: S0.level ? { value: S0.level.value.clone().add(new THREE.Vector2(off[0], off[1])) } : null };
    const uni = { siteY: U.siteY, siteJag: U.siteJag, siteShade: U.siteShade, crumble: U.crumble, hillAtU: U.level }, made = new Map();
    const cp = m => { if (!S0.mats.has(m)) return m; let c = made.get(m); if (c) return c;
      c = m.clone(); const ob = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; if (m.defines) c.defines = { ...m.defines };   // (clone() keeps a ShaderMaterial's defines only)
      c.onBeforeCompile = function(sh, r){ ob.call(this, sh, r); for (const k in uni) if (uni[k] && sh.uniforms[k]) sh.uniforms[k] = uni[k]; }; c.onBeforeCompile.fow = ob.fow;
      if (m.clippingPlanes) c.clippingPlanes = m.clippingPlanes.map(q => q === S0.below ? U.below : q);
      made.set(m, c); return c; };
    g.traverse(o => { if (!o.material) return; const ms = [].concat(o.material); o.material = Array.isArray(o.material) ? o.material.map(cp) : cp(o.material);
      o.userData.siteOwn = ms.every(m => S0.mats.has(m)); });
    const set0 = S0.set0.map(q => ({ ...q, obj: M(q.obj), at: null }));
    const S = { ...S0, ...U, off, set0, tops: S0.tops.map(q => set0[S0.set0.indexOf(q)]), later: S0.later.map(([o, y]) => [M(o), y]), floors: S0.floors.map(M),
      flags: S0.flags.map(M), goods: S0.goods.map(M), body: S0.body.map(M), plot: M(S0.plot), dark: M(S0.dark), caps: M(S0.caps), sc: M(S0.sc), lifts: S0.lifts && S0.lifts.map(q => ({ ...q, obj: M(q.obj), at: null })) };
    if (S.caps) { S.caps.geometry = own(S.caps.geometry.clone()); S.caps.userData.cuts = S0.caps.userData.cuts; }   // (each its own height)
    const look = tp.look && { ...tp.look, box: tp.look.box.clone().translate(new THREE.Vector3(off[0], 0, off[1])) };
    return { obj: g, drive: siteDrive(S), look };
  }
  // Built in steps (a generator: it yields between its heavy parts — each wall's slicing, the merge) so a template can
  // be made over several frames (siteTemplate's budget): a Town Center's or a Castle's site was 130–200ms in one.
  // constructionSite runs it through at once.
  function constructionSite(...a){ const it = constructionSiteGen(...a); let r; do r = it.next(); while (!r.done); return r.value; }
  // a flat board running all round a rectangle, mitred at its corners (scaffoldShape's deck)
  function ringBoard(g, col, { o, i, y0, y1 }){
    const C = ([a, b, c, d]) => [[a, b], [c, b], [c, d], [a, d]], O = C(o), I = C(i), N = [[0, -1], [1, 0], [0, 1], [-1, 0]], at = ([x, z], y) => [x, y, z];
    solid(g, col, N.flatMap(([nx, nz], k) => { const n = (k + 1) % 4; return [{ loop: [at(O[k], y1), at(O[n], y1), at(I[n], y1), at(I[k], y1)], out: [0, 1, 0] }, { loop: [at(O[k], y0), at(O[n], y0), at(I[n], y0), at(I[k], y0)], out: [0, -1, 0] },
      { loop: [at(O[k], y0), at(O[n], y0), at(O[n], y1), at(O[k], y1)], out: [nx, 0, nz] }, { loop: [at(I[k], y0), at(I[n], y0), at(I[n], y1), at(I[k], y1)], out: [-nx, 0, -nz] }]; }));
  }
  let siteDarkMat = null, sitePlotMat = null;
  // The tops of a site's cut parts (userData.cuts: outlines [x, y] with their holes, run from z0 to z1), as faces at the
  // build line, moved up with it: without them a cut part is a hollow shell, its far sides and ink showing inside.
  // (A hair over the line: the walls pressed onto it lie there too.)
  function capMesh(cuts){
    const n = 6 * cuts.reduce((s, c) => s + c.loops.reduce((k, l) => k + l.length, 0), 0), geo = own(new THREE.BufferGeometry()), at = (v, k) => new THREE.Float32BufferAttribute(v, k);
    geo.setAttribute('position', at(new Float32Array(n * 3), 3)); geo.setAttribute('normal', at(new Float32Array(n * 3).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); geo.setAttribute('slide', at(new Float32Array(n * 3), 3));   // (not pressed down)
    const m = new THREE.Mesh(geo, mat('#ece4d2')); m.name = 'siteCaps'; m.frustumCulled = false; m.userData.cuts = cuts; return m;
  }
  function capsAt(m, y){
    const A = m.geometry.attributes.position, P = A.array, h = y + 0.002; let k = 0;
    for (const { loops, z0, z1 } of m.userData.cuts) { const X = [];
      for (const L of loops) L.forEach(([a, b], i) => { const [c, d] = L[(i + 1) % L.length]; if ((b > y) !== (d > y)) X.push(a + (c - a) * (y - b) / (d - b)); });
      X.sort((a, b) => a - b); for (let i = 0; i + 1 < X.length; i += 2) for (const [x, z] of [[X[i], z0], [X[i], z1], [X[i + 1], z1], [X[i], z0], [X[i + 1], z1], [X[i + 1], z0]]) { P[k++] = x; P[k++] = h; P[k++] = z; } }
    A.needsUpdate = true; m.geometry.setDrawRange(0, k / 3); }
  function* constructionSiteGen(g, x0, z0, w, h, scaffold = true, jag = false){
    const caps = !jag && g.userData.cuts ? capMesh(g.userData.cuts) : null; if (caps) g.add(caps);
    g.updateMatrixWorld(true);
    // Pieces (piece(): roofs, caps, awnings) are set in place whole once the walls reach them; the rest rises by the cut.
    const pieces = [], isPiece = o => o.userData.piece;
    for (const c of g.children) if (isPiece(c)) pieces.push(c);
    // (a damaged gate's door (keepWhole) stays whole and unmerged: the moving part that shows it opening — only the pillars break)
    const walk = (o, f) => { if (isPiece(o) || (jag && o.userData.keepWhole)) return; f(o); for (const c of o.children) walk(c, f); };
    const box = new THREE.Box3(), all = new THREE.Box3().setFromObject(g), base = new THREE.Box3(), mb = new THREE.Box3();
    for (const c of g.children) walk(c, o => { if (o.isMesh) box.expandByObject(o); });
    // the base: what stands on the ground and carries the building (its walls — not a fence, post or prop)
    for (const c of g.children) walk(c, o => { if (!o.isMesh || HULL_MATS.has(o.material)) return; mb.setFromObject(o, true);
      if (mb.min.y < 0.05 && mb.max.y >= 0.5 * box.max.y) base.union(mb); });
    if (g.userData.siteBase) { const [bx, bz, cx, cz] = g.userData.siteBase; base.min.set(bx, 0, bz); base.max.set(cx, box.max.y, cz); }   // (told by its model: a hall whose ground floor is low under the next)
    const H = Math.max(0.2, box.isEmpty() ? all.max.y : box.max.y);
    // The walls grow by squishing, never cutting: whatever stands above the build height is pressed down onto it, so a
    // wall's own top comes down with it (its depth showing, openings above closed over). Flat faces (clipOnly) and the ink
    // lines are cut there instead; a box's team-coloured top waits for the finished building.
    const below = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0), siteY = { value: 0 }, siteJag = { value: 0 }, siteShade = { value: jag ? SITE_SHADE : 1 };   // (siteShade: the light inside; going up, none lost till its roof is on)
    // (levelAs: a warm-up's stand-in, no entity behind it — levelled as its kind is, or it compiles programs no site uses)
    const built = new Map(), level = standsLevel(entitiesById.get(g.userData.bid) || g.userData.levelAs) ? { value: new THREE.Vector2(x0 + w / 2, z0 + h / 2) } : null;
    const cutMat = m => { let c = built.get(m); if (c) return c;
      c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.onBeforeRender = m.onBeforeRender;
      if (m.isLineBasicMaterial) c.clippingPlanes = [below];                           // (ink: cut at the top, not pressed onto it)
      else { const ob = m.onBeforeCompile, key = m.customProgramCacheKey.call(m), lit = !!m.isMeshLambertMaterial && !m.flatShading;
        c.onBeforeCompile = (sh, r) => { if (ob) ob.call(c, sh, r); sh.uniforms.siteY = siteY; sh.uniforms.siteJag = siteJag; sh.uniforms.siteShade = siteShade;
          // the top: level while building; broken (siteJag: how far it dips, by a smooth noise along the walls) when damaged
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float clipOnly; attribute float inside; attribute vec3 slide; attribute float capFloor; uniform float siteY; uniform float siteJag; varying float vSiteY; varying float vClip; varying vec3 vSiteW; varying float vInside; varying float vSiteTop; varying float vCapFloor; varying float vHullLift;\n' + SITE_NOISE)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
              {
                #ifdef USE_INSTANCING
                  mat4 siteM = modelMatrix * instanceMatrix;
                #else
                  mat4 siteM = modelMatrix;
                #endif
                vec4 sw = siteM * vec4(transformed, 1.0); vSiteY = sw.y; vClip = clipOnly;
                vCapFloor = capFloor < -0.5 ? -1e9 : (siteM * vec4(transformed.x, capFloor, transformed.z, 1.0)).y;   // (a cut storey's cap: its foot)
                float sy = siteJag > 0.0 ? max(0.0, siteY - siteJag * siteN(sw.xz * 3.2)) : siteY; vSiteTop = sy;
                #ifndef SITE_HULL
                  if (clipOnly < 0.5 && sw.y > sy) { sw.xyz -= slide * (sw.y - sy); transformed = (inverse(siteM) * sw).xyz; }
                #endif
                vSiteW = sw.xyz; vInside = inside; vHullLift = 0.008; }`);
          // a surface pressed flat onto the top (found per pixel, so a wall's side is never touched) is lit and patterned as a top
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float siteShade; uniform float siteY; varying float vCapFloor; uniform float siteJag; varying float vSiteY; varying float vClip; varying vec3 vSiteW; varying float vInside; varying float vSiteTop; varying float vHullLift;\n' + SITE_NOISE)
            .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
              // (the broken top found per pixel: a cut part's top read off its corners was straight across a deck while the
              // walls round it broke ragged — the deck overhung them)
              float siteTopPx = siteJag > 0.0 ? max(0.0, siteY - siteJag * siteN(vSiteW.xz * 3.2)) : siteY;
              if (vClip > 0.5 && vSiteY > siteTopPx + 1e-4) discard;
              if (siteY <= vCapFloor + 1e-4) discard;   // (a cut storey's cap: not till the build passes its foot — below, the storey under it caps)
              #ifdef SITE_HULL
                bool upright = abs(normalize(cross(dFdx(vSiteW), dFdy(vSiteW))).y) < 0.3;   // (a slanting side near the top: seen from behind it's a black sheet, not a line)
                if (vSiteW.y > siteTopPx + (siteJag > 0.0 ? (upright ? -0.02 : -0.25) : (upright ? vHullLift : -0.02))) discard;   // an outline: cut at the broken top (pressed, it laid a black sheet over it)
              #endif
              // (a cut part's inside — a beam's, a box's — seen through its open top, is its cut: drawn as a top, it reads filled
              // at the build line; a wall has a real cap there. Not the outline shell's: it is drawn from its back faces.)
              bool siteCap = vClip > 0.5 && !gl_FrontFacing;
              #ifdef SITE_HULL
                siteCap = false;
              #endif
              bool sitePressed = siteCap || (vSiteW.y >= vSiteTop - 1e-4 && (siteJag > 0.0 || abs(normalize(cross(dFdx(vSiteW), dFdy(vSiteW))).y) > 0.98));`)
            .replace('abs(normalize(vWNrm))', 'abs(sitePressed ? vec3(0.0, 1.0, 0.0) : normalize(vWNrm))')
            // the inside of the walls (and of its openings) in the walls' shade
            .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  if (vInside > 0.5 && !sitePressed) gl_FragColor.rgb *= siteShade;');
          if (lit) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  if (sitePressed) normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);'); };
        c.onBeforeCompile.fow = !!(ob && ob.fow);                        // (a source already fog-patched: not patched again — a double patch won't compile)
        c.customProgramCacheKey = () => key + (jag ? ':siteJ' : ':site');
        c.defines = { ...(c.defines || {}) };
        if (HULL_MATS.has(m)) c.defines.SITE_HULL = '';
        // a lintel pressed down faces down: from above it must still close its opening's slot
        if (!HULL_MATS.has(m)) c.side = THREE.DoubleSide; }
      if (INTERIOR_MATS.has(m) || false) c.visible = false;
      if (level) levelMat(c, level);
      built.set(m, c); return c; };
    // every mesh of a site says what it is (the site shader reads these; an unset attribute reads garbage)
    const mark = geo => { const n = geo.attributes.position.count;
      for (const k of ['clipOnly', 'inside']) if (!geo.attributes[k]) geo.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(n), 1));
      if (!geo.attributes.capFloor) geo.setAttribute('capFloor', new THREE.Float32BufferAttribute(new Float32Array(n).fill(-1), 1));
      if (!geo.attributes.slide) geo.setAttribute('slide', new THREE.Float32BufferAttribute(new Float32Array(n * 3).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); }; // (straight down)
    const swap = (o, f) => { if (!o.material) return;
      if (o.isMesh && o.userData.siteCut && !o.geometry.userData.siteCut) {   // (its own copy: a box's geometry is shared)
          // (a part laid over the walls: cut at the build line, not pressed flat onto their top)
        o.geometry = own(o.geometry.clone()); o.geometry.userData.siteCut = true; o.geometry.setAttribute('clipOnly', new THREE.Float32BufferAttribute(new Float32Array(o.geometry.attributes.position.count).fill(1), 1)); }
      if (o.isMesh) mark(o.geometry);
      if (Array.isArray(o.material) && o.material.length === 6) o.material = o.material.map((m, i) => i === 2 ? o.material[0] : m); // (a box: its body on top)
      o.material = Array.isArray(o.material) ? o.material.map(f) : f(o.material); o.userData.siteOwn = true; };
    const set0 = [];
    for (const c of g.children) if (isPiece(c)) { const b = new THREE.Box3().setFromObject(c); set0.push({ obj: c, y0: c.position.y, base: b.min.y, top: b.max.y, at: null, prop: c.userData.prop, roof: c.userData.roof, when0: c.userData.when, flat: c.userData.flat, slide: c.userData.slide, grow: c.userData.grow, low: c.userData.low, cx: (b.min.x + b.max.x) / 2, cz: (b.min.z + b.max.z) / 2 });
      if (c.userData.prop) bakeStill(c); }
    const floors = [];
    const slabs = []; for (const c of g.children) walk(c, o => { if (o.isMesh && o.userData.slab) slabs.push(o); });
    for (const o of slabs) { o.geometry = own(o.userData.slab(jag));
      const rl = o.children.find(k => k.userData.rims); if (rl) rl.geometry = own(new THREE.BufferGeometry().setFromPoints(o.userData.slabRims()));
      floors.push(floorShade(o, jag)); yield; }
    for (const f of floors) if (f) g.add(f);
    if (!jag) for (const o of slabs) for (const k of o.children) if (k.isMesh && HULL_MATS.has(k.material)) { const q = k.geometry.index ? k.geometry.toNonIndexed() : k.geometry, P = q.attributes.position, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), keep = [];
        for (let i = 0; i < P.count; i += 3) { a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1).sub(a); c.fromBufferAttribute(P, i + 2).sub(a); if (b.cross(c).normalize().y > -0.98) keep.push(i, i + 1, i + 2); }
        const n = own(new THREE.BufferGeometry()); for (const [key, at] of Object.entries(q.attributes)) n.setAttribute(key, new THREE.Float32BufferAttribute(keep.flatMap(i => Array.from({ length: at.itemSize }, (_, j) => at.array[i * at.itemSize + j])), at.itemSize)); k.geometry = n; }
    for (const c of g.children.slice()) walk(c, o => swap(o, cutMat));
    // a part that starts above the build height isn't there yet (a cap on the walls, a beam higher up) — pressing it down
    // would lay it over the open top
    const later = []; g.updateMatrixWorld(true);
    for (const c of g.children) walk(c, o => { if (o.isMesh && !o.userData.siteCut && !HULL_MATS.has([].concat(o.material)[0]) && o.parent && !o.parent.isMesh) {   // (siteCut: shown cut, from the start)
      const y0 = mb.setFromObject(o, true).min.y; if (y0 > 0.02) later.push([o, y0]); } });
    // the rest, merged by material (as a finished building): what comes and goes on its own (pieces, parts above the
    // build line, flags, goods, a horse, the floor shade) is lifted out first and put back as it was
    { const keep = new Set([...set0.map(q => q.obj), ...later.map(([o]) => o), ...floors.filter(Boolean)]);
      g.traverse(o => { if (o === caps || SITE_LIVE.has(o.name) || o.userData.keepWhole) keep.add(o); else if (o.name === 'horseNeck' && o.parent && o.parent !== g) keep.add(o.parent); });
      const lift = [...keep].filter(o => ![...keep].some(p => p !== o && p.getObjectById(o.id)));
      g.updateMatrixWorld(true); const hold = new THREE.Group(); hold.updateMatrixWorld(true);
      for (const o of lift) hold.attach(o);
      yield; const siteMats = new Set(built.values()), baked = yield* bakePoseGen(g); yield;
      g.traverse(o => { if (o !== g && o.geometry && o.geometry.userData.own && !o.geometry.userData.kept) o.geometry.dispose(); });
      for (const c of g.children.slice()) g.remove(c);
      for (const c of baked.children.slice()) { if (c.geometry && c.geometry.userData.baked) c.geometry.userData.own = true; if (siteMats.has(c.material)) c.userData.siteOwn = true; g.add(c); }
      for (const o of lift) g.attach(o);
      // the parts above the build line, merged per height band (0.05): a band shows as one once the walls reach it
      const bands = new Map(), keepL = new Set(set0.map(q => q.obj));
      const inLive = o => { for (let p = o; p && p !== g; p = p.parent) if (SITE_LIVE.has(p.name) || p.userData.keepWhole || keepL.has(p) || p.name === 'horseNeck') return true; return false; }; // (part of something with its own life)
      for (const [o, y0] of later) { if (!o.parent || inLive(o)) continue; const k = Math.floor(y0 / 0.05); let b = bands.get(k); if (!b) bands.set(k, b = { y0, objs: [] }); b.y0 = Math.min(b.y0, y0); b.objs.push(o); }
      const merged = new Set();
      for (const b of bands.values()) { if (b.objs.length < 2) continue;
        const tmp = new THREE.Group(); for (const o of b.objs) { tmp.attach(o); merged.add(o); }
        const bg = bakePose(tmp); tmp.traverse(o => { if (o !== tmp && o.geometry && o.geometry.userData.own && !o.geometry.userData.kept) o.geometry.dispose(); });
        bg.traverse(c => { if (c.geometry && c.geometry.userData.baked) c.geometry.userData.own = true; if (siteMats.has(c.material)) c.userData.siteOwn = true; });
        g.add(bg); later.push([bg, b.y0]); }
      for (let i = later.length - 1; i >= 0; i--) if (merged.has(later[i][0])) later.splice(i, 1); }
    // Each piece is set once the walls holding it are up (the cut past its top: a lean-to when the keep reaches its
    // high edge), dropping the last bit into place; the walls rise over the first 85%, the pieces crowning them (roof,
    // cap, then a chimney) follow one by one.
    const tops = set0.filter(q => !q.prop && q.top >= H * 0.98).sort((a, b) => a.base - b.base);
    for (const q of set0) { const i = tops.indexOf(q); q.when = q.when0 ? q.when0 : q.prop ? q.prop : i < 0 ? q.top / H * 0.85 : 0.85 + 0.12 * (i + 1) / tops.length; }
    // (all a site's own state — its uniforms, clip planes and the parts it shows, hides and drops — in S: siteDrive works
    // it, siteCopy re-binds it to a copy)
    const S = { H, jag, caps, set0, tops, later, floors, siteY, siteJag, siteShade, below, level, off: [0, 0], flags: [], goods: [], mats: new Set(built.values()) };
    // (what is there from the first course: out of sight on a site with only its poles in, siteRise)
    { const own1 = new Set([...set0.map(q => q.obj), ...later.map(q => q[0])]); S.body = !jag && (scaffold || set0.length) ? g.children.filter(o => !own1.has(o) && o.name !== 'plate') : [];   // (never its plate: the selection's outline)
      if (S.body.length) { const m = S.plot = new THREE.Mesh(own(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2)), sitePlotMat || (sitePlotMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: SHADOW, depthWrite: false })));
        m.position.set(x0 + w / 2, 0.008, z0 + h / 2); g.add(m); } }   // (…and its plot marked till then, as the 2D's: siteBare)
    if (!jag && g.userData.siteFloor) {   // (its ground as dark as the rest, seen through the windows once the roof is on)
      const [bx, bz, cx, cz] = g.userData.siteFloor, m = S.dark = new THREE.Mesh(own(new THREE.PlaneGeometry(cx - bx - 0.1, cz - bz - 0.1).rotateX(-Math.PI / 2)), siteDarkMat || (siteDarkMat = new THREE.MeshBasicMaterial({ color: WINDOW_ROOM })));
      m.position.set((bx + cx) / 2, 0.02, (bz + cz) / 2); m.visible = false; g.add(m); }
    if (jag) { // damaged: the pieces crumble (their own cut materials)
      const crumble = S.crumble = { value: 0 }, own2 = new Map();
      const crumbleMat = m => { let c = own2.get(m); if (c) return c; c = m.clone(); const ob = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
        c.onBeforeCompile = (sh, r) => { if (ob) ob.call(c, sh, r); sh.uniforms.crumble = crumble;
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCrW;').replace('#include <project_vertex>', '#include <project_vertex>\nvCrW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float crumble; varying vec3 vCrW;\n' + SITE_NOISE)
            .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (siteN(vCrW.xz * 4.5 + vCrW.y * 3.1) * 0.8 + siteN(vCrW.xz * 13.0 - vCrW.y * 7.0) * 0.2 < crumble' + (HULL_MATS.has(m) ? ' * 1.4' : '') + ') discard;'); };  // (ragged holes that spread)
        c.onBeforeCompile.fow = !!(ob && ob.fow); c.customProgramCacheKey = () => key + ':crumble'; c.side = HULL_MATS.has(m) ? m.side : THREE.DoubleSide;
        if (level) levelMat(c, level);
        own2.set(m, c); S.mats.add(c); return c; };
      for (const q of set0) q.obj.traverse(o => { if (o.material) { o.material = Array.isArray(o.material) ? o.material.map(crumbleMat) : crumbleMat(o.material); o.userData.siteOwn = true; } });
      g.traverse(o => { if (o.name === 'flag' || o.name === 'flagPole' || o.name === 'pennant' || o.name === 'sails' || o.name === 'millShaft') S.flags.push(o); else if (o.name === 'goods') S.goods.push(o); });
    } else if (scaffold) { // the scaffold (scaffoldShape, render-buildings: the 2D's too), a stage a group, round the base (its walls)
      const [p0, q0, p1, q1] = base.isEmpty() ? [x0, z0, x0 + w, z0 + h] : [base.min.x, base.min.z, base.max.x, base.max.z];
      S.strike = g.userData.strike;
      const { stages, posts } = scaffoldShape(p0, q0, p1, q1, H), sc = new THREE.Group();
      S.lifts = []; for (const { y, parts, post, deck, lo, at: when } of stages) { yield; const o = new THREE.Group();
        for (const q of parts) if (q.a) pole(o, SCAFFOLD[q.col], q.a, q.b, q.r); else ringBoard(o, SCAFFOLD.deck, tuckDeck(q, deck, g.userData.siteTuck));
        addHulls(o); bakeStill(o); sc.add(o); S.lifts.push({ obj: o, y, when, parts, post, deck, lo, grow: post, foot: post && parts[0].a[1], at: null }); }
      g.add(sc); Object.assign(S, { sc, posts });
    }
    return siteDrive(S);
  }
  // (a deck just under an overhanging storey: its boards run in beneath it, or the gap shows as a ragged line)
  const tuckDeck = (q, y, tuck) => { if (!tuck || !q.i || y > tuck[0] + 1e-3 || y < tuck[0] - 0.12) return q; const d = SCAFFOLD.gap + tuck[1] * 0.5, [a, b, c, e] = q.i; return { ...q, i: [a + d, b + d, c - d, e - d] }; };
  // A site's (or a damaged building's) controller over its state S (constructionSite): set(progress), or damage(health).
  function siteDrive(S){
    const { H, set0, tops, later, floors, siteY, siteJag, siteShade, below } = S, roofs = set0.filter(q => q.roof);   // (under its roof it is dark inside, as a finished one's rooms are through its windows)
    const setRing = y => { siteY.value = y; for (const o of S.body) o.visible = y > 0; if (S.plot) S.plot.visible = y <= 0; if (S.caps) capsAt(S.caps, y); for (const [o, y0] of later) o.visible = y > y0 + 0.005; };
    const setPieces = p => { const now = artNow();
      for (const q of set0) { const on = p >= q.when - 1e-6;
        if (on && q.at == null) q.at = now; else if (!on) q.at = null;
        const k = on ? Math.min(1, (now - q.at) / (q.grow ? SITE_GROW_MS : q.prop && !q.low ? SITE_FALL_MS : SITE_DROP_MS)) : 0;
        q.obj.visible = on; if (q.flat) continue; inMotion(q.obj, on && (k < 1 || !!q.slide && p < q.slide[1]));
        if (q.slide) { q.obj.position.y = q.y0 + (q.top - q.base) * Math.min(1, Math.max(0, 1 - (p - q.slide[0]) / (q.slide[1] - q.slide[0]))); continue; }   // (a door let down in its doorway, as a gate's)
        if (!q.prop || q.low && !q.grow) { q.obj.position.y = q.y0 + (1 - k) * (1 - k) * 0.22; continue; }
        if (q.grow) { growPost(q.obj, k, q.y0, q.base); continue; }
        // (an object: falls as a thing does, with a puff where it lands — none for what was there before it came in view)
        q.obj.position.y = q.y0 + (1 - k * k) * 0.55;
        if (k < 1) q.down = false; else if (!q.down) { q.down = true; if (scene && p < q.when + 0.15) puffBurst(q.cx + S.off[0], q.base + 0.03, q.cz + S.off[1], 3); } }
      if (roofs.length) siteShade.value = roofs.every(q => q.at != null && now - q.at >= SITE_DROP_MS * 0.7) ? ROOFED_SHADE : 1; if (S.dark) S.dark.visible = siteShade.value < 1; };
    const rise = p => S.sc || set0.length ? siteRise(p) : Math.min(1, Math.max(0, p));
    if (S.jag) { // damaged, health f: the pieces crumble away (95% → 55%, or none), then the walls break down to nothing
      const { crumble, flags, goods } = S, R0 = 0.95, R1 = set0.length ? 0.55 : R0;   // the pieces' stretch, then the walls'
      const damage = f => {
        const k = Math.min(1, Math.max(0, (R0 - f) / (R0 - R1 || 1)));
        // (the noise sits mostly within 0.2–0.9)
        crumble.value = set0.length && k > 0 ? 0.2 + 0.72 * k : 0; if (roofs.length) siteShade.value = ROOFED_SHADE + (SITE_SHADE - ROOFED_SHADE) * Math.min(1, k * 2); for (const q of set0) { q.obj.visible = k < 1; q.obj.position.y = q.y0; }
        const wv = Math.min(1, Math.max(0, f / R1)), y = H * wv;
        siteY.value = f >= R1 ? H + 1 : y; siteJag.value = f >= R1 ? 0 : Math.min(y, 0.06 + 0.4 * H * (1 - wv));
        below.constant = f >= R1 ? H + 1 : Math.max(0, y - siteJag.value);           // (ink only below the lowest break)
        for (const [o, y0] of later) o.visible = f >= R1 || y - siteJag.value > y0 + 0.005;
        for (const fl of floors) if (fl) fl.visible = f >= R1 || wv > 0.08;                // (its shade goes with the walls)
        for (const o of flags) o.visible = k < 0.4;                                      // (last: over the parts-above rule)
        for (const o of goods) o.visible = k < 1;
        return { roof: k, wall: 1 - wv, top: f >= R1 ? H : y };
      };
      damage(1); return { damage, H, S };
    }
    if (!S.sc) { const set = p => { const y = H * rise(p); below.constant = y; setRing(y); setPieces(p); }; set(0); return { set, S }; } // (a wall piece: too small for one)
    // the scaffold comes down as the roof goes on (the first piece crowning the walls), never through it
    const { sc, lifts, posts, off } = S, down = S.strike ? S.strike[1] : tops.length ? tops[0].when : set0.length ? 0.85 : 1;
    const set = p => { const y = H * rise(p); below.constant = y; setRing(y); setPieces(p); const now = artNow();
      for (const q of lifts) { const on = q.when != null ? p >= q.when : y >= q.y; if (!on) q.at = null; else if (q.at == null) q.at = now; const k = on ? Math.min(1, (now - q.at) / (q.grow ? SITE_GROW_MS : SITE_DROP_MS)) : 0; q.obj.visible = on; inMotion(q.obj, on && (k < 1 || !!S.strike && p > S.strike[0])); if (q.grow) growPost(q.obj, k, 0, q.foot); else q.obj.position.y = (1 - k) * (1 - k) * 0.22;
        if (S.strike && p > S.strike[0]) { const z = struckStage(q, H * (S.strike[1] - p) / (S.strike[1] - S.strike[0])); q.obj.visible = on && !!z; if (z && q.post) { const t = Math.max(0.02, z.k); q.obj.scale.y = t; q.obj.position.y = q.foot * (1 - t); } else if (z) q.obj.position.y += z.dy; } }
      if (sc.visible && p >= down && scene && p < 1) for (const [x, z] of posts) puffBurst(x + off[0], 0.04, z + off[1], 2); // (in the game: dust as it comes down)
      sc.visible = p < down; };
    set(0);
    return { set, S };
  }
  // ---- A damaged building: construction run backward. As its health drops the roof (and cap, chimney, awnings) crumbles
  // away, then the walls break down to a jagged top, lower and lower; destroyed, the last of it drops into dust. Chunks
  // fall off as it goes. Viewer-only: it reads hp, nothing more. g: a fresh (unbaked) finished model; (x0, z0, w, h) its
  // footprint; its falling bits go into g. Returns { set(hpFrac), collapse(), tick(dt) → true once gone, shown }.
  const structure = (g, f) => { const walk = o => { if (o.name === 'sails' || o.name === 'flag') return; if (o.isMesh && !o.isInstancedMesh && !HULL_MATS.has(o.material)) f(o); for (const c of o.children) walk(c); }; walk(g); };
  // the chunks' colours — the pieces' (roof) and the walls' (the most-used face) — and the box they fall from
  function damageLook(g){
    g.updateMatrixWorld(true);
    const inPiece = o => { for (let p = o; p && p !== g; p = p.parent) if (p.userData.piece) return true; return false; };
    let roofCol = null; const wallN = new Map(), bb = new THREE.Box3(), box = new THREE.Box3();
    structure(g, o => { box.union(bb.setFromObject(o, true)); for (const m of [].concat(o.material)) { if (!m.color || INTERIOR_MATS.has(m)) continue;
      if (inPiece(o)) roofCol = roofCol || '#' + m.color.getHexString(); else wallN.set(m, (wallN.get(m) || 0) + 1); } });
    const wallCol = '#' + (([...wallN.entries()].sort((a, b) => b[1] - a[1])[0] || [{ color: new THREE.Color('#9a8a74') }])[0].color.getHexString());
    return { roofCol, wallCol, box };
  }
  // (site, look: a copy's — siteCopy — else made here)
  function buildingDamage(g, x0, z0, w, h, site = null, look = null){
    const { roofCol, wallCol, box } = look || damageLook(g);
    site = site || constructionSite(g, x0, z0, w, h, false, true);
    let shown = 1, target = 1, rate = 0.5, last = 1, st = site.damage(1);
    const bits = [], puffs2 = [];
    const inSight = () => seenAt((box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2);   // (its chunks and dust: only where it's seen)
    const burst = (n, y, col) => { if (!inSight()) return; for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(unitBox, mat(col)), s0 = 0.03 + Math.random() * 0.04;
      m.scale.set(s0 * 1.4, s0, s0); m.position.set(box.min.x + Math.random() * (box.max.x - box.min.x), y, box.min.z + Math.random() * (box.max.z - box.min.z));
      g.add(m); bits.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 0.7, 0.3 + Math.random() * 0.4, (Math.random() - 0.5) * 0.7), age: 0, r: (Math.random() - 0.5) * 14 }); } };
    const dust = (x, y, z, sc = 1) => { if (!seenAt(x, z)) return; const m = new THREE.Mesh(unitSphere(), new THREE.MeshBasicMaterial({ color: '#b9a88c', transparent: true, opacity: 0.5, depthWrite: false }));
      m.position.set(x, y, z); m.scale.setScalar(0.05 * sc); g.add(m); puffs2.push({ m, age: 0, s: 0.05 * sc }); };
    const tick = dt => {
      if (shown !== target) {
        shown = target < shown ? Math.max(target, shown - rate * dt) : Math.min(target, shown + rate * dt);
        st = site.damage(shown);
        if (shown < last - 0.03) {                                                      // a bit more of it gone: bits off it
          const onRoof = roofCol && st.roof > 0 && st.roof < 1;
          burst(onRoof ? 3 : 2, onRoof ? site.H : st.top, onRoof ? roofCol : wallCol);
          for (let i = 0; i < 2; i++) dust(box.min.x + Math.random() * (box.max.x - box.min.x), onRoof ? site.H : st.top, box.min.z + Math.random() * (box.max.z - box.min.z));
          last = shown;
        } else if (shown > last) last = shown;
      }
      for (let i = bits.length - 1; i >= 0; i--) { const b = bits[i]; b.age += dt;
        if (b.m.position.y > 0.02) { b.v.y -= 3.2 * dt; b.m.position.addScaledVector(b.v, dt); b.m.rotation.x += b.r * dt; b.m.rotation.z += b.r * 0.7 * dt;
          if (b.m.position.y <= 0.02) { b.m.position.y = 0.02; dust(b.m.position.x, 0.03, b.m.position.z, 0.8); } }
        if (b.age > 2.2) { g.remove(b.m); bits.splice(i, 1); } else if (b.age > 1.6) b.m.scale.multiplyScalar(Math.exp(-dt * 6)); }
      for (let i = puffs2.length - 1; i >= 0; i--) { const p = puffs2[i]; p.age += dt; p.m.position.y += dt * 0.1; p.m.scale.setScalar(p.s * (1 + p.age * 2.5));
        p.m.material.opacity = 0.5 * Math.max(0, 1 - p.age / 1.2); if (p.age > 1.2) { g.remove(p.m); p.m.material.dispose(); puffs2.splice(i, 1); } }
      return shown <= 0 && !bits.length && !puffs2.length;
    };
    return { set: f => { target = Math.max(0, Math.min(1, f)); }, jump: f => { shown = last = target = f; st = site.damage(f); },
      collapse: () => { target = 0; rate = 1.4; for (let i = 0; i < 8; i++) dust(box.min.x + Math.random() * (box.max.x - box.min.x), 0.05, box.min.z + Math.random() * (box.max.z - box.min.z), 1.6); },
      tick, get shown(){ return shown; }, get top(){ return st.top + (box.max.y - st.top) * (1 - st.roof); } };   // (top: how high it still stands — its ridge, down to its broken walls)
  }
  // Dev check: a model rendered from the exact iso angle beside its 2D art.
  window.__povIsoCheck = id => {
    const rec = solids.get(id), e = entitiesById.get(id);
    if (!rec || !e) return null;
    const b = BLDGS[e.btype], w = e.w || b.w, h = e.h || b.h;
    const cw = (w + h) * HALF_TW + 64, ch = (w + h) * HALF_TH + BLDG_TOP, ay = ch - BLDG_BASE - (w + h) * HALF_TH / 2;
    const art = canvasTex(cw, ch);
    clearCtx(art.ctx);
    drawInto(art.ctx, centerOf(e).x, centerOf(e).y, cw / 2, ay, () => drawBuilding(e));
    const c = centerOf(e);
    const cam = new THREE.OrthographicCamera(-cw / 2 / PX, cw / 2 / PX, ay / PX, -(ch - ay) / PX, 0.1, 400);
    const d = new THREE.Vector3(Math.cos(Math.PI / 6) / Math.SQRT2, Math.sin(Math.PI / 6), Math.cos(Math.PI / 6) / Math.SQRT2);
    cam.position.set(c.x, 0, c.y).addScaledVector(d, 100); cam.lookAt(c.x, 0, c.y);
    const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    r.setSize(cw, ch); r.setPixelRatio(SS);
    const sc = new THREE.Scene();
    for (const l of scene.children) if (l.isLight) sc.add(l.clone());
    sc.add(rec.obj.clone());
    r.render(sc, cam);
    const out = { art: art.cv.toDataURL(), model: r.domElement.toDataURL() };
    r.dispose(); art.tex.dispose();
    return out;
  };
  // Viewer-only motion (aTick, never the sim): sails, gate doors, flags, horses.
  const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // Destroyed buildings (logic.js calls onBuildingFell): one seen falling comes down to nothing (buildingDamage's collapse)
  // — its damaged model carries on from where it stood, else a fresh one.
  const falls = [];
  const DMG_FROM = 0.95; // below this share of its health a building shows its damage (buildingDamage)
  window.onBuildingFell = e => {
    if (!scene || !raf) { buildingFell2D(e); return; }                              // (the 3D view isn't running)
    if (buildingFogLevel(e) !== 2) return;                                          // (fell unseen: nothing to show)
    const c = centerOf(e), b = BLDGS[e.btype];
    if (!inLand(c.x, c.y)) return;
    if (bringDown(e)) shakeFrom(c.x, c.y, Math.min(0.06, 0.012 * Math.sqrt((e.w || b.w) * (e.h || b.h))));
  };
  function bringDown(e){
    const rec = solids.get(e.id), b = BLDGS[e.btype], w = e.w || b.w, h = e.h || b.h; let g, d;
    // (taken over: refreshBuildings won't drop it — so what stands about it goes now: a roof's archers; a barracks' yard
    // spearmen stay, fighting on: barracksCrew)
    if (rec && (e.btype === 'WALL' || e.btype === 'GATE')) {   // (what still stands of its logs goes down into the ground)
      const g = new THREE.Group(), c = centerOf(e); solids.delete(e.id); rec.run = null; rec.obj.traverse(o => o.layers.set(0)); rec.obj.userData.bid = null; g.add(rec.obj); scene.add(g); let t = 0;
      falling(g, { tick: dt => { if (!t) puffBurst(c.x, 0.1, c.y, 6); t += dt / 0.45; g.scale.y = Math.max(0.01, 1 - t * t); return t >= 1; } }); return true; }
    if (rec && rec.dmg) { solids.delete(e.id); g = rec.obj; d = rec.dmg; g.userData.bid = null;
      for (const t of (rec.roof || []).concat(rec.yard || [])) dropVillager(t); rec.roof = rec.yard = null; }
    else if (!isWallBtype(e.btype) && !isGateBtype(e.btype)) { if (!MODELS[e.btype]) return false;   // (its damaged look: a copy, as a standing one's)
      const snap = { ...e, hp: 1, complete: true }; let cp; try { cp = siteCopy(siteTemplate(snap, modelKey(snap, true), true), snap); } catch (err) { return false; }
      g = cp.obj; g.userData.bid = null; scene.add(g); d = buildingDamage(g, e.x, e.y, w, h, cp.drive, cp.look); }
    else { g = new THREE.Group(); const snap = { ...e, hp: 1, complete: true, openTop: true };
      try { g.add(wallModel(snap, Object.assign([], { pale: snap.btype === 'WALL' && [[0, 0, true]] })).obj); } catch (err) { return false; }
      addHulls(g); scene.add(g); d = buildingDamage(g, e.x, e.y, w, h); }
    d.collapse(); falling(g, d); return true;
  }
  // Coming down, it moves: its shadow goes with the movers', redrawn every frame (it sank through its own kept one, light and dark by turns)
  function falling(g, d){ g.traverse(o => { o.userData.run = false; }); inMotion(g, true); falls.push({ g, d }); }
  function dropFalls(){ for (const f of falls) dropSolid({ obj: f.g }); falls.length = 0; }
  function animateFalls(dt){
    for (let i = falls.length - 1; i >= 0; i--) if (falls[i].d.tick(dt)) { dropSolid({ obj: falls[i].g }); falls.splice(i, 1); }
  }
  // The barracks' yard spearmen (barracksCrew, render-units: both views'): a rig each, posed as they stand — drilling,
  // turned on a foe, fighting on as their barracks falls, falling last. Seen where the tile is in sight.
  const crewRigs = new Map();
  function yardCrews3D(){
    yardCrewsStep(); const live = new Set();
    for (const c of yardCrews.values()) { const opt = { unit: 'spearman', eq: soldierEquip('spearman', c.age, 0, 0, false) }, tc = teamColor(c.team);
      for (const f of c.figs) { if (f.out) continue; live.add(f); let r = crewRigs.get(f); if (!r) crewRigs.set(f, r = { lookId: -3e7 - c.e.id * 4 - f.i, obj: null, key: '' });
        r.x = f.x; r.z = f.z; if (f.kind === 'die') rigPose(r, 'die', Math.min(f.t, 1800) / DIE_LAB.life, false, { ...opt, noBlood: true }, tc, DIE_LAB.life / 50, false, null, true);
        else rigPose(r, f.kind, f.t, false, opt, tc, VIL_STEPS, false, null, true);
        if (r.obj) { const fy = fog[Math.floor(f.z)]; r.obj.position.set(f.x, 0, f.z); r.obj.rotation.y = -f.hd; r.obj.visible = !!window.fogDisabled || !!(fy && fy[Math.floor(f.x)] === 2); } } }
    for (const [f, r] of crewRigs) if (!live.has(f)) { dropVillager(r); crewRigs.delete(f); }
  }
  // A TC's garrisoned villagers up on the keep, a Watch Tower's on its top (render-units' roofCrew: where each stands, walking, aiming), posed here
  // with a bow, each its own villager's look; they loose as the sim spawns the volley (MIL_IMPACT.archer)
  function roofArchers(rec){
    const e = entitiesById.get(rec.obj.userData.bid); if (!e) return;
    const R = roofCrew(e), cd = e.atkCooldown || 0, ph = ((1 - cd / BUILDING_RELOAD + MIL_IMPACT.archer) % 1 + 1) % 1;
    const opt = { unit: 'archer', eq: { ...soldierEquip('archer', 0, 0, 0, false), civ: true } }, tc = teamColor(rec.team);   // (villagers as they are, a bow in hand)
    rec.roof.forEach((r, i) => {
      const f = R.figs[i];
      if (!f) { if (r.rig || r.obj) { dropVillager(r); r.rig = null; r.obj = null; r.key = ''; } return; }
      const v = entitiesById.get(e.garrison[i]), kind = f.moving ? 'walk' : R.firing ? 'attack' : 'idle';
      const t = f.moving ? (f.walk / 0.6) % 1 : R.firing ? (ph + i * 0.04) % 1 : (aTick * 0.004 + i * 0.37) % 1;
      r.lookId = v ? v.id : i; r.x = f.x + 0.5; r.z = f.y + 0.5; rigPose(r, kind, t, !!(v && v.female), opt, tc, VIL_STEPS, false, null, true);
      if (r.obj) { r.obj.position.set(f.x + 0.5, R.down ? 0 : r.y, f.y + 0.5);   // (down: on the ground inside the broken keep)
        r.obj.rotation.y = -f.hd; r.obj.visible = rec.obj.visible && !(R.down && isTowerBtype(e.btype)); }
    });
  }
  // A Castle's garrison up its towers (with a bow, loosing with its volleys: roofArchers') and in its yard
  // (render-units' castleYard: where each stands and walks)
  function yardWalkers(rec){
    const e = entitiesById.get(rec.obj.userData.bid); if (!e) return;
    const Y = castleYard(e), tc = teamColor(rec.team), cd = e.atkCooldown || 0, ph = ((1 - cd / BUILDING_RELOAD + MIL_IMPACT.archer) % 1 + 1) % 1;
    const bow = { unit: 'archer', eq: { ...soldierEquip('archer', 0, 0, 0, false), civ: true } }, plain = {};
    rec.yard.forEach((r, i) => {
      const f = Y.list[i];
      if (!f) { if (r.rig || r.obj) { dropVillager(r); r.rig = null; r.obj = null; r.key = ''; } return; }
      r.lookId = f.id; r.x = Y.ox + f.u + 0.5; r.z = Y.oy + f.v + 0.5;
      if (f.top) rigPose(r, Y.firing ? 'attack' : 'idle', Y.firing ? (ph + i * 0.04) % 1 : (aTick * 0.004 + i * 0.37) % 1, f.female, bow, tc, VIL_STEPS, false, null, true);
      else rigPose(r, f.moving ? 'walk' : 'idle', f.moving ? (f.walk / WALK_TILES.walk) % 1 : (aTick * 0.004 + i * 0.37) % 1, f.female, plain, tc, VIL_STEPS, false, null, true);
      if (r.obj) { r.obj.position.set(Y.ox + f.u + 0.5, f.top ? CASTLE_TOP / HPX : 0, Y.oy + f.v + 0.5); r.obj.rotation.y = -f.hd; r.obj.visible = rec.obj.visible; }
    });
  }
  function animateModels(dt, all = mode === 'eye' || !!window.__cleanFrame){   // (all: in the picture or not — the lab's has a camera of its own)
    animateFalls(dt); yardCrews3D();
    const t = aTick * 0.13;
    let stepped = false; if (!all) viewFrustum();
    for (const rec of solids.values()) {
      // (what moves in it: only where it's in the picture)
      const still = !all && (!((rec.anims && rec.anims.length) || (rec.horses && rec.horses.length) || rec.roof || rec.yard) || !rec.obj || !inViewBox(rec));
      if (rec.sails) rec.sails.rotation.z += dt * 0.9;
      if (rec.smoke && !rec.site && !rec.dmg && rec.obj.visible && (rec.smokeT = (rec.smokeT || Math.random()) - dt) <= 0) { // chimney smoke (the 2D's drawChimneySmoke)
        rec.smokeT = 0.55 + Math.random() * 0.3; for (const [x, y, z] of rec.smoke) chimneyPuff(x, y, z); }
      if (!still && rec.anims && rec.anims.length && rec.obj.visible && !rec.site && !rec.dmg) for (const o of rec.anims) o.userData.anim(o, aTick);   // (a camp at work, the Monastery's bell)
      if (rec.pennants) for (const p of rec.pennants) p.rotation.y = 0.35 * Math.sin(t * 0.9 + p.userData.phase) + 0.12 * Math.sin(t * 2.3 + p.userData.phase * 2); // (swinging in the wind)
      if (rec.earth) { const fe = entitiesById.get(rec.obj.userData.bid); rec.earth.visible = !!fe && !groundShowsField(fe); }
      // (a field being sown: its sheaf grows each frame, not at the static refresh)
      if (rec.site) { const be = entitiesById.get(rec.siteOf); if (be) { rec.site.set((be.buildProgress || 0) / be.buildTime); if (rec.crop) cropGrow(be, rec.crop); } }
      if (rec.step && rec.obj.visible) { const be = entitiesById.get(rec.obj.userData.bid); if (be && paleStep(be) !== rec.step) { refreshWall(be); stepped = true; } }   // (a palisade going up or breaking: its next step)
      if (rec.dmg && rec.obj.visible) { const fe = entitiesById.get(rec.obj.userData.bid); if (fe) rec.dmg.set(fe.hp / fe.maxHp); rec.dmg.tick(dt); } // (its damage by its health)
      if (rec.door) { // gates slide their door up as they open (read-only)
        const ge = entitiesById.get(rec.doorOf);
        // (out of sight it stays as it was left: an enemy's gate doesn't work in the fog)
        if (!ge || buildingFogLevel(ge) === 2) { const y = ge ? (ge.gateProgress || 0) * gateRise(ge.btype) / HPX : 0; rec.door.position.y += (y - rec.door.position.y) * Math.min(1, dt * GATE_EASE); }   // (eased: the sim swings it in big steps — gateDrawn)
      }
      if (rec.barracks) { const be = entitiesById.get(rec.obj.userData.bid); if (be && be.complete) barracksCrew(be); }   // (its yard's spearmen: yardCrews3D)
      if (still) continue;
      if (rec.roof) roofArchers(rec);
      if (rec.yard) yardWalkers(rec);
      if (rec.horses) for (const h of rec.horses) {
        // Each horse on its own ~11s cycle: head up (a slow bob), then down to
        // graze a few seconds, nibbling; the tail swishes throughout.
        const sec = aTick / 30 + h.seed * 11, gp = horseGrazePose(aTick / 30, h.seed);   // (the cycle the 2D yard shares)
        h.neck.rotation.z = gp.neck;
        h.head.rotation.z = gp.head;
        h.tail.rotation.x = gp.tail;
        h.tail.rotation.z = 0.08 * Math.sin(sec * 1.1);
      }
    }
    if (stepped) wallRuns();   // (one just finished joins its run in the same frame)
  }

  // A model takes time to make — a site's or a damaged building's a frame or several (their walls are cut into real
  // slabs) — and its shaders more to compile, so they are never made in a burst: a frame makes models (new, or a
  // standing one's next state: a town under fire turns damaged one building a frame, not all in one) until BLD_MS is
  // spent, and drawFrame comes back for the rest (bldLeft). What is known BEYOND the view is made ready in the frames left
  // free while it stands still (makeAhead): a swipe or a jump to another town finds it built. (A match's first frames
  // make everything at once.)
  // BLD_MS a frame for building models; LOAD_MS while the view is still filling in (what's in view first, nearest first)
  // lastLoad: the frame the view last had models still to build — the warm-up (warmStep) waits a second past it, not to
  // compete with a view filling in
  // farLeft: there are buildings beyond the view still to make
  let bldLeft = false, farLeft = false, bldSpent = 0, BLD_MS = 3, lastLoad = 0; const BLD_IDLE_MS = 3, LOAD_MS = 10, PREBUILD_MAX = 600, AHEAD_MS = 4;
  // A match's start (its first frames, behind the fade): every kind of building is made once as a site and once
  // damaged, and thrown away — the first of a kind is the costly one (its walls' slabs are cut, then kept by shape:
  // thickGeo; its shaders compiled), and it would otherwise be met mid-battle, the frame a building is first hit.
  // …and again for an age a team reaches (its buildings change shape), one kind a frame (warmStep): all at once it
  // would be the stall it is there to prevent.
  const warmQueue = [], warmedKinds = new Set(), warmKept = [];   // warmKept: the warm-ups' site materials, holding their programs
  function prewarmShapes(){
    // (only the kinds that stand, each once an age: one first built later is warmed then — drawFrame calls this now and again)
    const have = new Set(); for (const e of entities) if (e.type === 'building') have.add(e.btype);
    for (let t = 0; t < NUM_TEAMS; t++) { const age = (teamAge && teamAge[t]) || 0;
      for (const btype of have) { const b = BLDGS[btype], k = age + ':' + btype; if (!b || !MODELS[btype] || warmedKinds.has(k) || isWallBtype(btype) || isGateBtype(btype) || btype === 'FARM') continue;
        warmedKinds.add(k); for (const hurt of [false, true]) warmQueue.push({ btype, hurt, team: t, age }); } }
    // a farm: its wheat's shaders, as a site and standing (each its own program) — the first is sown mid-game
    const fk = ((teamAge && teamAge[myTeam]) || 0) + ':FARM';
    if (!warmedKinds.has(fk)) { warmedKinds.add(fk); for (const whole of [false, true]) warmQueue.push({ btype: 'FARM', hurt: false, whole, team: myTeam, age: (teamAge && teamAge[myTeam]) || 0 }); }
    // walls and gates: standing on the slope (not levelled), their site and damage have programs of their own, the stone its own pattern
    for (let t = 0; t < NUM_TEAMS; t++) { const age = (teamAge && teamAge[t]) || 0; if (warmedKinds.has(age + ':WALL')) continue;
      warmedKinds.add(age + ':WALL'); for (const btype of ['WALL', 'SWALL', 'GATE', 'SGATE']) for (const hurt of [false, true]) warmQueue.push({ btype, hurt, team: t, age }); }
  }
  // Compile what g will draw with, off the frame (parallel where the GPU can): its materials fog-patched first, as they
  // will be at their first draw (fowPatch, on render) — compiled unpatched, the warm-up made programs nothing uses.
  const fowAll = g => { if (fowU.value) g.traverse(o => { for (const m of [].concat(o.material || [])) if (m && m.onBeforeCompile && !m.onBeforeCompile.fow) fowPatch(m); }); };
  // …and drawn once, into a 1×1 target, after the parallel compile: some programs are made only in a real draw, from its
  // state (a site's cut ink: its clipping plane) — compiled ahead, the first real site still stalled on them.
  let warmRT = null;
  function warmRender(g){
    warmRT = warmRT || asScreen(new THREE.WebGLRenderTarget(1, 1)); const cull = [];
    g.traverse(o => { if (o.frustumCulled) { cull.push(o); o.frustumCulled = false; } });
    scene.add(g); placeAll(g); movers.length = 0; const rt = renderer.getRenderTarget(), left = notReady, hid = scene.children.filter(c => c !== g && c.visible && !c.isLight); for (const c of hid) c.visible = false;   // (it alone)
    try { renderer.setRenderTarget(warmRT); renderer.render(scene, camera); return notReady === left; } finally { renderer.setRenderTarget(rt); scene.remove(g); for (const c of hid) c.visible = true; for (const o of cull) o.frustumCulled = true; }
  }
  function warmCompile(g){
    fowAll(g);
    return renderer.compileAsync ? renderer.compileAsync(g, camera, scene) : Promise.resolve();
  }
  // Drawn (warmRender) until every program it takes is ready, then done(); a few seconds at most.
  let warming = false;
  function warmUntilReady(g, done, tries = 40){ warming = true;
    let ok = true; try { ok = warmRender(g); } catch (err) { /* a warm-up only */ }
    if (ok || !tries) { warming = false; done(); } else setTimeout(() => warmUntilReady(g, done, tries - 1), 100); }
  function warmStep(){
    if (warming) return;   // (one at a time)
    const q = warmQueue.shift(); if (!q || ((teamAge && teamAge[q.team]) || 0) !== q.age) return;
    const { btype, hurt } = q, b = BLDGS[btype];
    let wtp = null;
    const e = { id: -9, warm: true, type: 'building', btype, x: 2, y: 2, w: b.w, h: b.h, team: q.team, complete: hurt || !!q.whole, hp: b.hp * 0.4, maxHp: b.hp, buildProgress: 0, buildTime: 200, gateProgress: 0, queue: [], garrison: [] };
    try { let g, rec;
      if (isWallBtype(btype) || isGateBtype(btype)) { const n = isWallBtype(btype) && { ...e, id: -10, x: e.x + 1 };
        g = wallModel(e, wallArms(e, (x, y) => y !== e.y ? null : x === e.x ? e : n && x === n.x ? n : null, () => false)).obj; g.userData.levelAs = e; rec = { obj: g };
        if (hurt) rec.dmg = buildingDamage(g, e.x, e.y, b.w, b.h); else rec.site = constructionSite(g, e.x, e.y, b.w, b.h, false);
        fowAll(g); }
      else if (!q.whole) { wtp = siteTemplate(e, modelKey(e, hurt), hurt, SITE_STEP_MS); if (!wtp || wtp.madeAt === frame) { warmQueue.unshift(q); return; }   // (a few ms a frame: back at the head of the queue till it is ready)
        const cp = siteCopy(wtp, e); g = cp.obj; fowAll(g); rec = { obj: g };   // (the template made ahead: a first site is a copy)
        if (hurt) rec.dmg = buildingDamage(g, e.x, e.y, b.w, b.h, cp.drive, cp.look); else rec.site = cp.drive; }
      else { g = new THREE.Group(); g.userData.levelAs = e; gameModel(btype, g, e); addHulls(g); fowAll(g); rec = { obj: g }; }
      // (its site and damage materials kept: three frees a program once no material holds it — dropped with the stand-in,
      // every program warmed here was gone again before the first real site, which compiled them all over)
      const done = () => { g.traverse(o => { if (o.userData.siteOwn) { warmKept.push(...[].concat(o.material)); o.userData.siteOwn = false; } }); dropSolid(rec); };
      warmUntilReady(g, done);
    } catch (err) { /* a warm-up only */ }
  }
  // Two towers side by side are joined by a stretch of wall, as the 2D (a wall runs into a tower and a gate draws its own
  // to one; between two towers neither would): each draws the stretch to a tower east or south of it — bare, no post;
  // stone only between two stone towers (towerLinkMat).
  const towerLinks = new Map();   // tower id → { key, obj }
  function towerLink(e){
    const want = [];
    const like = (x, y) => { const n = occupantAt(x, y); return !!n && n.team === e.team && isWallLike(n); };
    if (e.complete) for (const [dx, dy] of [[1, 0], [0, 1], [1, -1], [1, 1]]) { if (dx && dy ? !wallDiag(like, e.x, e.y, dx, dy) : wallRung(like, e.x, e.y, dx, dy)) continue; const n = occupantAt(e.x + dx, e.y + dy);
      if (n && n.id !== e.id && n.team === e.team && isTowerBtype(n.btype) && n.complete) want.push([dx, dy, n, towerLinkMat(e, n)]); }
    const key = want.map(([dx, dy, n, m]) => dx + ',' + dy + ',' + m + ',' + ageOf(n)).join(';') + ':' + teamColor(e.team) + ':' + ageOf(e) + ':' + stoneLay(e.team).h;
    let rec = towerLinks.get(e.id);
    if (rec && rec.key === key) return rec;
    if (rec) { dropSolid(rec); towerLinks.delete(e.id); rec = null; }
    if (!want.length) return null;
    const g = new THREE.Group();
    for (const [dx, dy, n, m] of want) {
      const stone = m !== 'wood', arms = stone ? [] : [e.x + 0.5, e.y + 0.5, dx && dy ? (dy < 0 ? 2 : 3) : dx ? 0 : 1, ...(dx && dy ? [0.15, Math.SQRT2 - 0.15] : [pillarHalf(e), 1 - pillarHalf(n)]), 0, 0];
      if (stone) arms.stone = [{ S: stoneShape(stoneLinkArms(roundFoot(e), roundFoot(n), dx, dy), stoneLay(e.team), 0), x: e.x + 0.5 + dx / 2, z: e.y + 0.5 + dy / 2 }];
      g.add(wallModel({ btype: m === 'wood' ? 'WALL' : 'SWALL', x: e.x, y: e.y, w: 1, h: 1, team: e.team, complete: true, hp: 1, maxHp: 1 }, arms).obj);
    }
    scene.add(g); rec = { obj: g, key }; towerLinks.set(e.id, rec); return rec;
  }
  function makeBuilding(e){
    if (isWallBtype(e.btype) || isGateBtype(e.btype)) refreshWall(e); else refreshModel(e);
    if (isTowerBtype(e.btype)) { const l = towerLink(e); if (l) l.obj.visible = true; }
    return solids.get(e.id);
  }
  // What the view hasn't come to yet, made ready, AHEAD_MS a frame: the buildings beyond it (the nearest first), hidden,
  // their shaders compiled in the background; then the bodies of the kinds of people out there, doing what they do now.
  let bodyAt = 0;
  function makeAhead(){
    const until = performance.now() + AHEAD_MS, far = farLeft && solids.size < PREBUILD_MAX ? entities.filter(e => e.type === 'building' && e.hp > 0 && !solids.has(e.id) && bldgVisible(e)).map(e => { const c = centerOf(e); return [(c.x - eye.x) ** 2 + (c.y - eye.y) ** 2, e]; }).sort((a, b) => a[0] - b[0] || a[1].id - b[1].id) : [];
    farLeft = far.length > 0;
    for (const [, e] of far) { bldSpent = 0; const rec = makeBuilding(e); bldLeft = false; if (rec && rec.obj) { rec.obj.visible = false; warmCompile(rec.obj).catch(() => {}); } if (!rec || performance.now() > until) return; }   // (none: its site is made a few ms a frame)
    for (let all = entities.length + corpses.length, n = Math.min(40, all); n > 0 && performance.now() < until; n--) { const i = bodyAt++ % all, e = entities[i] || corpses[i - entities.length], fallen = i >= entities.length;
      if (!fallen && e.type !== 'unit' || !RIG_UNITS(e.utype) || !(e.utype === 'villager' || MIL3D.has(e.utype))) continue;
      if (fallen ? vilCorpses.has(e.id) || corpseAge(e) >= CORPSE_LIFE : drawnUnits.has(e.id) || !unitVisible(e)) continue;
      const v = { lookId: e.id, x: e.x, z: e.y, stride: 0 };
      if (fallen) { const c = corpsePose(e, corpseAge(e)); corpseRig(v, e, c.lab, c.opt); }
      else { const p = e.utype === 'villager' ? villagerPose(e, v) : soldierPose(e, v); rigPose(v, p.kind, p.t, e.female, p.opt, teamColor(e.team), VIL_STEPS, false, p.legs, true); }
      dropRig(v); }
  }
  function refreshBuildings(){
    const seen = new Set(), loading = bldLeft; BLD_MS = loading ? LOAD_MS : BLD_IDLE_MS; bldLeft = farLeft = false;
    bldSpent = warmFrames > 0 || unrevealed ? -Infinity : 0;   // (unrevealed: the view opening behind the 2D — all in view at once)
    const near = [];
    for (const e of entities) {
      if (e.type !== 'building' || e.hp <= 0 || !bldgVisible(e)) continue;
      const c = centerOf(e);
      if (!inLand(c.x, c.y, 6)) { if (!solids.has(e.id)) farLeft = true; continue; }
      near.push(loading ? [(c.x - eye.x) ** 2 + (c.y - eye.y) ** 2, e] : [0, e]);
    }
    if (loading) near.sort((a, b) => a[0] - b[0] || a[1].id - b[1].id);   // (filling in: the nearest first)
    for (const [, e] of near) {
      seen.add(e.id);
      const rec = makeBuilding(e);
      if (rec && rec.obj) { const gh = isWallBtype(e.btype) && ghostAt.get(e.y * MAP + e.x); rec.hid = !!(gh && gh.btype !== e.btype); rec.obj.visible = !rec.hid; }   // (a wall where a gate, a tower or a stone piece is being placed: it will be gone)
    }
    // Out of range: hidden, not dropped — the model is ready when the view comes back. Gone or unseen: dropped.
    for (const [id, w] of solids) if (!seen.has(id)) { const e = entitiesById.get(id);
      if (e && e.type === 'building' && e.hp > 0 && bldgVisible(e)) { if (w.obj) w.obj.visible = false; } else { dropSolid(w); solids.delete(id); } }
    for (const [id, l] of towerLinks) if (!seen.has(id)) { const e = entitiesById.get(id);
      if (e && e.type === 'building' && e.hp > 0 && bldgVisible(e)) l.obj.visible = false; else { dropSolid(l); towerLinks.delete(id); } }
    wallRuns();
  }
  // Where a unit faces: along its path, else toward its target, else the last way it faced. It shares the 2D
  // renderer's facing (e.dir, the sprite direction nearest on screen — cosmetic, never read by the sim): a unit starts from
  // it, 3D writes its turns back (both views agree after a switch), and a 2D turn since overrides the finer memory.
  const heading = new Map(); // id → { h, dir }
  function setHeading(e, h){
    const dir = spriteDir(Math.cos(h), Math.sin(h));
    heading.set(e.id, { h, dir });
    if (world && e.dir !== dir) { e.dir = dir; if (typeof setFacingFromDir === 'function') setFacingFromDir(e, dir); }
  }
  function worldFacing(e){
    if (e.faceAng !== undefined) return e.faceAng;                                        // the dragon's own slow heading (its fire goes where it faces)
    let tx, ty;
    if (e.path && e.path.length) { const a = e.path[0]; tx = a.x; ty = a.y; }               // the current leg: a straight line
    else if (e.target && entitiesById.get(e.target)) { const t = entitiesById.get(e.target); tx = t.x; ty = t.y; }
    if (tx !== undefined && (tx !== e.x || ty !== e.y)) { const h = Math.atan2(ty - e.y, tx - e.x); setHeading(e, h); return h; }
    const r = heading.get(e.id);
    if (r && (e.dir === undefined || r.dir === e.dir)) return r.h;
    return (e.dir !== undefined ? e.dir : 1) * Math.PI / 4;
  }

  function unitVisible(e){
    if (e.garrisonedIn || e.hp <= 0) return false;
    if (dragonSeenByAll(e)) return true;
    const f = (fog[Math.round(e.y)] && fog[Math.round(e.y)][Math.round(e.x)]) || 0;
    return f === 2 || (f === 1 && sameSide(e.team, myTeam));
  }

  // ---- Villagers in 3D: the lab's own poses (animFrame), cached ----
  // A posed villager costs ~3ms to build, so each distinct pose — action,
  // phase step, female, load, tool — is built once at game resolution, merged
  // to one mesh per material (≈10 draws, not ≈100), and cloned per villager
  // (clones share geometry). Team colour is swapped per clone, so poses are
  // shared across teams. Viewer-only: reads sim state, never writes it.
  const VIL_TC = '#2d6bd1', VIL_STEPS = 16; // pose steps per cycle (timing is smooth — aTick — and more steps multiply the cache)
  const WALK_IN = 0.9; // tiles per game-second a villager steps to its work spot at (a walk)
  const workPhase = (e, k) => villagerWorkPhase(e, k, aTick), carriedLoad = villagerLoad;
  const villagerPose = (e, v) => villagerAction(e, v.stride, aTick);                // (render-units: the action, one reading for both views)
  const vilCache = new Map(), vilRefs = new Map(), bladePush = [], VIL_CACHE_VERTS = 1.5e6;
  let cacheVerts = 0;
  let bakesLeft = 0;
  // Merge a posed group into one mesh per (material, draw order); multi-material
  // boxes and ink lines are kept as they are.
  const BAKE_STD = new Set(['position', 'normal', 'uv']), BAKE_DEF = { slide: [0, 1, 0] };
  // mergePlain (a finished building: bakeStill): its plain colours — mat() materials that are a colour and nothing more —
  // go into ONE mesh, the colour per vertex (the rigs' own material, rigPlainMat), not a mesh a colour: a building is
  // a dozen colours, and each was a draw call.
  function bakePose(g, mergePlain = false){ const it = bakePoseGen(g, mergePlain); let r; do r = it.next(); while (!r.done); return r.value; }
  // (in steps — it yields after each material's merge: a big site's is made over several frames, constructionSiteGen)
  function* bakePoseGen(g, mergePlain = false){
    // (mergePlain: plain and patterned surfaces alike go into the one body, bodyMat. 'worn': all but the team's colours,
    // swapped a wearer — else a still model in its real team colour, nothing swaps its materials after)
    const still = m => mergePlain && !(mergePlain === 'worn' && tcSwaps.has(m)) && (m.isMeshLambertMaterial || m.isMeshPhongMaterial) && !m.map && !m.transparent && !HULL_MATS.has(m);
    const plainOf = m => still(m) && (m.userData.plain || m.flatShading), detOf = m => still(m) && !m.flatShading && m.userData.detail;
    // (a faceted part — an ore pile's rocks — joins the body with its facets as real normals: a corner per triangle)
    const facets = (geo, range) => { const P = geo.attributes.position, I = geo.index, r0 = range ? range.start : 0, n = range ? range.count : I ? I.count : P.count;
      const pos = new Float32Array(n * 3), nr = new Float32Array(n * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (let t = 0; t < n; t += 3) { const at = k => I ? I.getX(r0 + t + k) : r0 + t + k;
        a.fromBufferAttribute(P, at(0)); b.fromBufferAttribute(P, at(1)); c.fromBufferAttribute(P, at(2));
        pos.set([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z], t * 3); b.sub(a); c.sub(a); b.cross(c).normalize();
        for (let k = 0; k < 3; k++) nr.set([b.x, b.y, b.z], (t + k) * 3); }
      const f = new THREE.BufferGeometry(); f.setAttribute('position', new THREE.BufferAttribute(pos, 3)); f.setAttribute('normal', new THREE.BufferAttribute(nr, 3)); return f; };
    g.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), groups = new Map(), lineGroups = new Map(), root = new THREE.Group();
    g.traverseVisible(o => {
      if (o === g || !(o.isMesh || o.isLineSegments)) return;
      const M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      const put = (m, range) => { if (!m.visible) return;
        // (a fine outline, pushed out in the geometry, rides the bold ones' material with no push of its own: zero normals)
        const zeroN = mergePlain && m === hullWorldMat; if (zeroN) m = hullMat;
        const pl = plainOf(m), dt = !pl && detOf(m), body = pl || dt, k = (body ? 'body' + m.side : m.uuid) + '|' + o.renderOrder;
        if (!groups.has(k)) groups.set(k, { mat: body ? bodyMat(m.side) : m, ro: o.renderOrder, parts: [], vc: !!body }); const flat = body && m.flatShading;
        groups.get(k).parts.push({ geo: flat ? facets(o.geometry, range) : o.geometry, M, range: flat ? null : range, col: m.color, det: dt ? DETAIL_IDS.indexOf(dt) : -1, zeroN, shine: m.isMeshPhongMaterial ? 0.6 : 0 }); };
      if (o.isMesh && !Array.isArray(o.material)) { put(o.material); return; }
      // a multi-material mesh (a box with its own top): each material's triangles into that material's merge
      if (o.isMesh && o.geometry.groups.length && o.geometry.groups.every(gr => o.material[gr.materialIndex])) { for (const gr of o.geometry.groups) put(o.material[gr.materialIndex], gr); return; }
      if (o.isLineSegments && !o.geometry.index) { const k = 'L' + o.material.uuid + '|' + o.renderOrder;   // ink: merged the same way, as lines
        if (!lineGroups.has(k)) lineGroups.set(k, { mat: o.material, ro: o.renderOrder, parts: [] }); lineGroups.get(k).parts.push({ geo: o.geometry, M }); return; }
      const c = o.isMesh ? new THREE.Mesh(o.geometry, o.material) : new THREE.LineSegments(o.geometry, o.material);
      c.renderOrder = o.renderOrder; M.decompose(c.position, c.quaternion, c.scale); root.add(c); o.geometry.userData.kept = true; // referenced, not copied: survives the source's cleanup
    });
    const nm = new THREE.Matrix3(), v = new THREE.Vector3();
    for (const { mat: m, ro, parts, vc } of groups.values()) {
      let nv = 0, ni = 0; const uv = !vc && parts.every(p => p.geo.attributes.uv);
      // (a material's run of an unindexed part — a sliced wall's — brings its OWN corners only: v0..v0+vn. The whole
      // part once a material was most of a site's merge, and of the sharing after it)
      for (const p of parts) { const own1 = p.range && !p.geo.index; p.v0 = own1 ? p.range.start : 0; p.vn = own1 ? p.range.count : p.geo.attributes.position.count;
        nv += p.vn; ni += p.range ? p.range.count : p.geo.index ? p.geo.index.count : p.geo.attributes.position.count; }
      if (!nv) nv = 1;   // (nothing in it — a material's empty run: one corner, so its bounds aren't empty)
      const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uvs = uv ? new Float32Array(nv * 2) : null, idx = new Uint32Array(ni);
      let ov = 0, oi = 0;
      for (const { geo, M, range, zeroN, v0, vn } of parts) {
        const P = geo.attributes.position, N = zeroN ? null : geo.attributes.normal, n = vn; nm.getNormalMatrix(M);
        for (let i = 0; i < n; i++) { const o3 = (ov + i) * 3;
          v.fromBufferAttribute(P, v0 + i).applyMatrix4(M); pos[o3] = v.x; pos[o3 + 1] = v.y; pos[o3 + 2] = v.z;
          if (N) { v.fromBufferAttribute(N, v0 + i).applyMatrix3(nm).normalize(); nrm[o3] = v.x; nrm[o3 + 1] = v.y; nrm[o3 + 2] = v.z; }
          if (uv) { uvs[(ov + i) * 2] = geo.attributes.uv.getX(v0 + i); uvs[(ov + i) * 2 + 1] = geo.attributes.uv.getY(v0 + i); }
        }
        const r0 = range ? range.start : 0, r1 = range ? range.start + range.count : geo.index ? geo.index.count : P.count;
        if (geo.index) for (let i = r0; i < r1; i++) idx[oi++] = geo.index.getX(i) + ov; else for (let i = r0; i < r1; i++) idx[oi++] = i - v0 + ov;
        ov += n;
      }
      const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); bg.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      if (uv) bg.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      if (vc) { const cols = new Float32Array(nv * 3); let o = 0;
        // (steel and gold keep their sheen as a glow baked on the faces turned up — as the far rigs')
        for (const { col, shine, vn } of parts) { const n = vn; for (let i = 0; i < n; i++) { const up = shine ? shine * Math.max(0, nrm[o + 1]) : 0;
          cols[o++] = col.r + (1 - col.r) * up; cols[o++] = col.g + (1 - col.g) * up; cols[o++] = col.b + (1 - col.b) * up; } }
        bg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        const dets = new Float32Array(nv); o = 0; for (const { det, vn } of parts) { dets.fill(det, o, o + vn); o += vn; }
        bg.setAttribute('det', new THREE.BufferAttribute(dets, 1)); }
      // any other per-vertex data (a site's clipOnly / inside / slide) carried as is — a part without it takes its default
      const extra = new Set(); for (const p of parts) for (const k in p.geo.attributes) if (!BAKE_STD.has(k)) extra.add(k);
      for (const k of extra) { const size = parts.find(p => p.geo.attributes[k]).geo.attributes[k].itemSize, arr = new Float32Array(nv * size), def = BAKE_DEF[k] || [];
        let o = 0; for (const { geo, v0, vn } of parts) { const A = geo.attributes[k], n = vn;
          for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) arr[(o + i) * size + c] = A ? A.array[(v0 + i) * A.itemSize + c] : (def[c] || 0);
          o += n; }
        bg.setAttribute(k, new THREE.BufferAttribute(arr, size)); }
      bg.setIndex(new THREE.BufferAttribute(idx, 1)); shareVerts(bg); bg.computeBoundingSphere();   // (each part brought ALL its corners, a material's merge using some: only the used, once)
      bg.userData.baked = true; const mesh = new THREE.Mesh(bg, m); mesh.renderOrder = ro; root.add(mesh); yield;
    }
    for (const { mat: m, ro, parts } of lineGroups.values()) {
      let n = 0; for (const p of parts) n += p.geo.attributes.position.count;
      const pos = new Float32Array(n * 3); let o = 0;
      for (const { geo, M } of parts) { const P = geo.attributes.position; for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(M); pos[o++] = v.x; pos[o++] = v.y; pos[o++] = v.z; } }
      const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); bg.computeBoundingSphere(); bg.userData.baked = true;
      const ls = new THREE.LineSegments(bg, m); ls.renderOrder = ro; root.add(ls);
    }
    return root;
  }
  // A cached pose (built now if the frame's build budget allows; else null).
  // rec (optional): whoever will wear the pose — one with nothing to show yet, or starved 6+ frames, is built past the budget (a fixed visit order would otherwise starve whoever comes last).
  function vilFrame(key, kind, t, female, opt, rec){
    let f = vilCache.get(key);
    if (f) { vilCache.delete(key); vilCache.set(key, f); return f; }                     // most recently used last
    if (bakesLeft <= 0 && !(rec && (!rec.obj || (rec.starved = (rec.starved || 0) + 1) > 6))) return null;
    bakesLeft--; if (rec) rec.starved = 0; POLY = 0.6;
    try { const g = animFrame(kind, t, female, opt), live = [], free = o => o.traverse(c => { if (c.geometry && c.geometry.userData.own && !c.geometry.userData.kept) c.geometry.dispose(); });
      // (a moving part — trebModel live — baked on its own, a group (still at the model's origin), or kept as it is, a rod)
      g.traverse(o => { if (o.userData.live) live.push(o); }); for (const o of live) o.parent.remove(o);
      f = bakePose(g, 'worn'); free(g);
      for (const o of live) { if (o.isMesh) { f.add(o); continue; } const b = bakePose(o, 'worn'); free(o); b.name = o.name; f.add(b); } } finally { POLY = 1; }
    f.userData.verts = 0; f.traverse(o => { if (o.geometry && o.geometry.userData.baked) f.userData.verts += o.geometry.attributes.position.count; });
    vilCache.set(key, f); cacheVerts += f.userData.verts;
    // held to a vertex budget (≈50MB), least recently used first; poses still worn are kept
    if (cacheVerts > VIL_CACHE_VERTS) for (const [k, old] of vilCache) { if (cacheVerts <= VIL_CACHE_VERTS * 0.8) break;
      if (!vilRefs.get(k)) { old.traverse(o => { if (o.geometry && (o.geometry.userData.baked || o.geometry.userData.own)) o.geometry.dispose(); }); cacheVerts -= old.userData.verts; vilCache.delete(k); } }
    return f;
  }
  // Soldiers (the lab's military frames): march / gallop / roll while moving, the
  // attack while in weapon range, else at rest. The attack rides the REAL reload
  // clock (atkCooldown resets to rof ON the hit — render-units' convention), each
  // swing placed so its blow lands on that reset. Gear: the team's age and forge
  // lines, by soldierEquip's rules.
  const RIG_UNITS = ut => ut !== 'ram' && ut !== 'tradecart' && ut !== 'trebuchet' && ut !== 'fishingship' && ut !== 'ferry' && ut !== 'barge'; // vehicles keep the pose cache (their building-style parts carry ink lines)
  const VIL_SOUND = { chop: 'chop', split: 'chop', mine: 'mine', build: 'build', repair: 'build' }; // the 2D work sounds, by 3D action
  const MIL3D = new Set(['militia', 'spearman', 'archer', 'wizard', 'scout', 'knight', 'ram', 'tradecart', 'trebuchet', 'fishingship', 'ferry', 'barge']);
  // (MIL_IMPACT, soldierEquip, the soldier poses: render-units — shared with the 2D)
  const MIL_STRIDE = { walk: 0.62, gallop: 1.3, roll: 0.76, cart: CART_STRIDE }; // cart: one ox stride = 1/6 of a wheel turn (r ≈ 0.27, circumference 1.695)                 // ground per cycle (the ram: one wheel turn)
  function soldierPose(e, v){
    const ut = e.utype;
    if (ut === 'fishingship' || ut === 'ferry' || ut === 'barge') { const mv = boatUnderWay(e), tt = aTick / 30 + (e.id || 0) * 0.71, Q = (x, n) => Math.round(x * n) / n;   // (render-units drawBoatBody's rocking)
      // (its rocking is set on the model as it's placed — v.rock, below — and its oars and sail are parts moved every
      // frame (boatLive): one model a boat, built once. Built into it, every step of each was a model of its own, baked
      // nearly every frame a boat was in view)
      v.rock = { bob: Q(0.8 * Math.sin(tt * 1.7), 4), roll: 0.07 * Math.sin(tt * 1.3), pitch: mv ? 0.03 + 0.025 * Math.sin(tt * 2.6) : 0.02 * Math.sin(tt * 1.1) };
      const L = boatLook(e);
      return { kind: 'idle', t: 0, opt: { unit: ut, eq: { live: true, oars: L.oars, load: boatHeap(e, tt, L.fishing) } } }; }
    if (ut === 'tradecart') { const mv = legsGoing(e); return { kind: mv ? 'walk' : 'idle', t: mv ? ((v.stride / MIL_STRIDE.cart) % 1 + 1) % 1 : workPhase(e, 'idle'), opt: { unit: ut, eq: null, load: e.carrying > 0 } }; } // the sack while it carries gold
    // (a throw by its phase; else its set-up stage's model, its parts moved to how far set up: trebLive)
    if (ut === 'trebuchet') { const p = trebPose(e), opt = { unit: ut, eq: p.p != null ? { p: p.p } : { s: trebStage(p.s), live: true } }; if (p.p == null) opt.art = p.s;
      return isUnitMoving(e) ? { kind: 'walk', t: ((v.stride * TREB_ROLL / (Math.PI / 2)) % 1 + 1) % 1, opt } : { kind: 'idle', t: 0, opt }; }
    if (ut === 'ram') { const rof = (UNITS.ram && UNITS.ram.rof) || T30(60), cd = e.atkCooldown || 0, opt = { unit: ut, eq: null };
      const swing = e.target && (cd > 0 || inActionRange(e)) ? ((1 - cd / rof + MIL_IMPACT.ram) % 1 + 1) % 1 : null;
      if (isUnitMoving(e)) { const lt = ((v.stride / MIL_STRIDE.roll) % 1 + 1) % 1; return swing != null && cd > 0 ? { kind: 'attack', t: swing, opt, legs: { kind: 'walk', t: lt } } : { kind: 'walk', t: lt, opt }; }
      return swing != null ? { kind: 'attack', t: swing, opt } : { kind: 'idle', t: workPhase(e, 'idle'), opt }; }
    const a = soldierAction(e, v.stride, aTick); if (a.kind === 'attack') a.target = true; return a;   // (render-units: one reading for both views)
  }
  const vilKey = (kind, step, female, opt) => (opt.unit ? opt.unit + JSON.stringify(opt.eq) + (opt.load === false ? '|e' : '') + '|' : '') + kind + '|' + step + '|' + (female ? 'f' : 'm') + '|' + (opt.load || '') + '|' + (opt.tool || '') + '|' + (opt.up ? (opt.up.double ? 'd' : '') + (opt.up.bright ? 'b' : '') : '') + (opt.noBlood ? '|nb' : '') + (opt.noFly ? '|nf' : '') + (opt.haul ? '|h' : '') + (opt.eye ? '|eye' : '') + (opt.aft ? '|aft' : '') + (opt.relic ? '|rl' + opt.relic : '');
  const STEP_KEEP = 20, dropStep = (K, key) => { disposeFaded(K.get(key).obj); K.delete(key); vilRefs.set(key, (vilRefs.get(key) || 1) - 1); };
  // (a trebuchet throwing from the fog, render-units' trebShades: every part one flat dark colour, the fog's own shade kept off it)
  const shadeMats = {};
  function shadeMat(tc, line){
    const k = tc + (line ? 'l' : ''); if (shadeMats[k]) return shadeMats[k];
    const m = new (line ? THREE.LineBasicMaterial : THREE.MeshBasicMaterial)({ color: SHADE_COL[tc === 'shade2' ? 1 : 0] }); m.onBeforeCompile = function(){}; m.onBeforeCompile.fow = true;
    return shadeMats[k] = m;
  }
  function useVilFrame(rec, key, f, tc){
    if (rec.key === key && rec.tc === tc) return;
    rec.tc = tc;
    // (it keeps the last STEP_KEEP it wore: a cart's or a ram's walk goes round the same steps)
    const K = rec.steps || (rec.steps = new Map()), was = K.get(key); if (rec.obj) scene.remove(rec.obj);
    if (was && was.tc === tc) { K.delete(key); K.set(key, was); scene.add(was.obj); rec.obj = was.obj; rec.key = key; return; }
    if (was) dropStep(K, key);
    const o = f.clone(), sw = m => tcSwaps.has(m) ? tcSwaps.get(m)(tc) : m;
    if (tc.startsWith('shade')) o.traverse(m => { if (m.isMesh || m.isLine) { m.material = shadeMat(tc, m.isLine); m.castShadow = m.receiveShadow = false; } });
    else if (tc !== VIL_TC) o.traverse(m => { if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map(sw) : sw(m.material); });
    scene.add(o); rec.obj = o; rec.key = key; K.set(key, { obj: o, tc }); vilRefs.set(key, (vilRefs.get(key) || 0) + 1);
    if (K.size > STEP_KEEP) dropStep(K, K.keys().next().value);
  }
  const villagers = new Map();
  window.__povVil = id => { const v = villagers.get(id); return v ? { x: v.x, z: v.z, yaw: v.yaw, key: v.key, rig: !!v.rig, ox: v.rig ? v.rig.root.position.x : v.obj && v.obj.position.x, oz: v.rig ? v.rig.root.position.z : v.obj && v.obj.position.z, oyaw: v.rig ? v.rig.root.rotation.y : v.obj && v.obj.rotation.y } : null; };   // dev: a villager's drawn state (tests)
  // Where each action's target sits in the villager's own frame (tiles, +x ahead): villagerWorkReach (render-units,
  // shared with the 2D) — the model steps in so the tool meets it.
  const workAt = villagerWorkReach;
  // The point the villager works on: a resource tile's centre (a tree: treeWork), a carcass, or the
  // nearest point of the building's footprint (building / repairing).
  function workTarget(e, kind){
    if (kind === 'mine' && e.gatherX >= 0) return [e.gatherX + 0.5, e.gatherY + 0.5];
    if (kind === 'forage' && e.gatherX >= 0) return [e.gatherX + 0.5, e.gatherY + 0.5];
    if (kind === 'butcher' || kind === 'fight') { const t = entitiesById.get(e.target); if (t) { // a unit where it's drawn; a building at the nearest point of its footprint (not its corner tile)
      if (t.type === 'building') return [Math.max(t.x, Math.min(t.x + (t.w || 1), e.x + 0.5)), Math.max(t.y, Math.min(t.y + (t.h || 1), e.y + 0.5))];
      return animals.has(t.id) || villagers.has(t.id) ? drawnAt(t) : [t.x + 0.5, t.y + 0.5]; } }
    if ((kind === 'build' || kind === 'repair') && e.buildTarget) { const b = entitiesById.get(e.buildTarget); if (b) {
      const px = Math.max(b.x, Math.min(b.x + (b.w || 1), e.x + 0.5)), pz = Math.max(b.y, Math.min(b.y + (b.h || 1), e.y + 0.5)); return [px, pz]; } }
    return null;
  }
  // Cosmetic dust puffs and flying loads (game-side, like the chips).
  const puffs = [], flying = [], loadCache = new Map();
  // Is the ground at (x, z) in sight? Cosmetic effects (dust, chips, smoke, cut wheat, debris) spawn only there: the
  // fog's shading only dims what stands in it, so one sprung in the shroud showed what the shroud hides.
  const seenAt = (x, z) => { if (window.fogDisabled) return true; const r = fog[Math.floor(z)]; return !!r && r[Math.floor(x)] === 2; };
  function puffBurst(x, y, z, n = 4, col = '#cbb892', s = 0.03){
    if (!seenAt(x, z)) return;
    for (let i = 0; i < n; i++) puffs.push({ p: new THREE.Vector3(x + (Math.random() - 0.5) * 0.12, y, z + (Math.random() - 0.5) * 0.12), s, s0: s, a: 0.7, col: bitCol(col), age: 0 });
  }
  let _usph = null; const unitSphere = () => _usph || (_usph = new THREE.SphereGeometry(1, 8, 6));
  // a chimney's smoke: soft grey puffs rising slowly, drifting, swelling and thinning out (updateFlyers)
  const smokes = [];
  function chimneyPuff(x, y, z){
    if (!seenAt(x, z)) return;
    smokes.push({ p: new THREE.Vector3(x, y, z), s: 0.035, a: 0.45, col: bitCol('#c9c6c0'), age: 0, dx: 0.04 + Math.random() * 0.03 });
  }
  function oreChips(x, y, z, ang, cols){
    if (!seenAt(x, z)) return;
    for (let i = 0; i < 5; i++) {
      const sp = 0.5 + Math.random() * 0.4, a2 = ang + Math.PI + (Math.random() - 0.5) * 1.8;
      chips.push({ p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(0.02, 0.016, 0.022), col: bitCol(cols[i % cols.length]), rx: 0, rz: 0, v: new THREE.Vector3(Math.cos(a2) * sp, 0.7 + Math.random() * 0.5, Math.sin(a2) * sp), age: 0 }); }
  }
  function loadModel(kind){
    let f = loadCache.get(kind);
    if (!f) { POLY = 0.6; try { const g = new THREE.Group(); load(g, kind, [0, 0, 0]); addHulls(g, true); f = bakePose(g); } finally { POLY = 1; } loadCache.set(kind, f); }
    return f.clone();
  }
  function updateFlyers(dt){
    for (let i = smokes.length - 1; i >= 0; i--) { const p = smokes[i]; p.age += dt;
      p.p.y += dt * 0.14; p.p.x -= dt * p.dx; p.p.z -= dt * p.dx * 0.6; p.s = 0.035 * (1 + p.age * 1.4);
      p.a = 0.45 * Math.max(0, 1 - p.age / 2.6);
      if (p.age > 2.6) smokes.splice(i, 1); }
    for (let i = puffs.length - 1; i >= 0; i--) { const p = puffs[i]; p.age += dt; p.s = p.s0 * (1 + p.age * 3); p.p.y += dt * 0.08; p.a = Math.max(0, 0.7 - p.age);
      if (p.age > 0.8) puffs.splice(i, 1); }
    bitsDraw(hazeMesh = hazeMesh || bitsMesh(unitSphere(), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }), 400, true), smokes.length && puffs.length ? smokes.concat(puffs) : smokes.length ? smokes : puffs);
    for (let i = flying.length - 1; i >= 0; i--) { // a thrown load: an arc from the hands into the drop-off, a puff where it lands
      const f = flying[i]; f.age += dt; const u = Math.min(1, f.age / f.dur);
      f.obj.position.set(f.a[0] + (f.b[0] - f.a[0]) * u, f.a[1] + (f.b[1] - f.a[1]) * u + f.h * 4 * u * (1 - u), f.a[2] + (f.b[2] - f.a[2]) * u);
      f.obj.rotation.set(0, f.yaw, -0.6 * u);
      if (u >= 1) { puffBurst(f.b[0], f.b[1], f.b[2], 5); scene.remove(f.obj); flying.splice(i, 1); }
    }
  }
  // Place and pose one person or machine; false when its rig isn't built yet (it shows once it is).
  function updateVillager3D(e, dt){
    const now = performance.now();
    let [tx, tz] = posOf(e), ty = -worldFacing(e);
    const rx = tx, rz = tz;                                                         // (its true spot, before any work step-in)
    let v = villagers.get(e.id);
    if (!v) villagers.set(e.id, v = { lookId: e.id, obj: null, key: '', x: tx, z: tz, yaw: ty, stride: 0, lastT: 0 });
    const gdt = simDt(v, 'st');   // game seconds: the walk-in keeps the sim's pace
    // At a drop-off the sim holds the villager for its throw (dropThrowPhase, js/logic.js): the throw plays on that clock.
    const tp = e.utype === 'villager' ? dropThrowPhase(e) : null;
    if (tp == null) v.throw = null;
    else if (!v.throw) {
      const best = dropThrowAt(e);
      if (best) v.throw = { load: carriedLoad(e), b: best, flew: false };
    }
    let p = e.utype === 'villager' ? villagerPose(e, v) : soldierPose(e, v);
    if (e.id === followId && window.__povFpPose) { const f = window.__povFpPose; p = { ...p, ...f, opt: { ...(p.opt || {}), ...(f.opt || {}) } }; }   // dev: a pinned pose (the first-person gallery)
    // A swing the player asked for (first person: click / Space / ACT): played at once, while the command it sent takes effect.
    // (not once it walks off with its arms full: the last stroke's swing played on with the load gone from its hands)
    if (e.id === followId && swingAt && now - swingAt < SWING_MS && p.kind !== 'attack' && !(e.carrying >= e.carryMax && isUnitMoving(e))) {
      const u = (now - swingAt) / SWING_MS, sol = e.utype !== 'villager';
      const tk = { chop: 'chop', mine_gold: 'mine', mine_stone: 'mine', build: 'build', farm: 'farm' }[e.task];
      const legs = isUnitMoving(e) && /^(walk|gallop|flee|carry)$/.test(p.kind) ? { kind: p.kind, t: p.t } : null; // swinging on the run: the legs keep walking
      p = { kind: sol ? 'attack' : (tk || 'fight'), t: sol ? u * 0.95 : tk ? (u + 0.3) % 1 : u, opt: p.opt, target: p.target, legs };
    }
    // First person, a melee strike is the FPS kind: the arm holds its ready pose and the viewmodel itself slashes
    // across the view (a spear jabs), phased off the same clock as the attack pose — the cut lands on the hit.
    // (foot soldiers only — the ones drawn as a viewmodel; a rider keeps its own swing, seen from the saddle)
    v.fpStrike = null;
    const vmUnit = e.id === followId && eyeView() && RIG_UNITS(e.utype) && !isMountedUnit(e.utype);
    if (vmUnit && p.kind === 'attack' && e.utype !== 'villager' && !(e.range > 0) && MIL_IMPACT[e.utype] != null) {
      v.fpStrike = ((p.t - MIL_IMPACT[e.utype]) % 1 + 1) % 1;                        // 0 at the hit
      p = p.legs ? { kind: p.legs.kind, t: p.legs.t, opt: p.opt } : { kind: 'idle', t: workPhase(e, 'idle'), opt: p.opt };
    }
    if (vmUnit && VM.force != null) { v.fpStrike = VM.force; if (p.kind === 'attack') p = { kind: 'idle', t: 0, opt: p.opt }; } // dev: a pinned strike phase
    // First person, empty-handed at rest or on the move: the arms that hang out of sight are held ready, low in view
    // (the forager's open hands, still) — a body to look out of. The legs keep their own pose.
    const fpRest = vmUnit && e.utype === 'villager' && /^(idle|walk|flee)$/.test(p.kind);
    if (fpRest) p = { kind: 'forage', t: 0.08, opt: p.opt, legs: p.kind === 'idle' ? null : { kind: p.kind, t: p.t } };
    // What the hands hold changes (empty → the axe, the axe → a load): the arms dip out of view still holding the old,
    // and come back up with the new — never popping in from nothing. A throw plays its own.
    const pReal = p; let rest = fpRest;
    if (vmUnit && e.utype === 'villager' && !v.throw) {
      const now = performance.now(), key = fpRest ? 'rest' : p.kind + (p.opt && p.opt.load ? '+' : '');
      if (v.vmKey == null) v.vmKey = key;
      if (key !== v.vmKey && !v.vmSw && v.vmHeld) v.vmSw = { t0: now, from: v.vmHeld };
      if (v.vmSw) { const u = (now - v.vmSw.t0) / VM_SWAP_MS;
        if (u >= 1) { v.vmSw = null; v.vmKey = key; }
        else if (u < 0.5) { p = v.vmSw.from.p; rest = v.vmSw.from.rest; } }
      if (!v.vmSw) v.vmHeld = { p, rest };
      v.vmDip = v.vmSw ? Math.sin(Math.PI * Math.min(1, (now - v.vmSw.t0) / VM_SWAP_MS)) : 0;
    } else { v.vmSw = null; v.vmKey = null; v.vmHeld = null; v.vmDip = 0; }
    v.lastPose = rest ? 'rest' : p.kind; v.lastLoad = p.opt && p.opt.load; // (dev: __povVM, __povPose)
    if (v.throw) { const b = v.throw.b, bx = b.x + (b.w || 1) / 2, bz = b.y + (b.h || 1) / 2;
      { const t = 0.12 + 0.38 * tp;                                                 // knee dip (0.12) through the follow-through (0.5)
        // It throws standing at the drop, turned to the building. (Through its own eyes: held up as carried till it lets go,
        // then the follow-through empty-handed — the throw pose's wind-up dropped the arms away from a load still drawn
        // at the top of the view, and the two parted.)
        p = vmUnit ? (t < REL ? { kind: 'carry', t: 0.25, opt: { load: v.throw.load } } : { kind: 'drop', t, opt: { load: null, noFly: true } })
          : { kind: 'drop', t, opt: { load: v.throw.load, noFly: true } };
        ty = -Math.atan2(bz - v.z, bx - v.x);
        if (!v.throw.flew && t >= REL) { v.throw.flew = true; const o = loadModel(v.throw.load); scene.add(o);
          const fw = [Math.cos(-ty), Math.sin(-ty)];
          // (seen through its own eyes, the load was the viewmodel's, held up at the top of the view: it leaves from there —
          // from the body's own hands it popped up off to one side of where the arms had it)
          let a0 = [v.x + fw[0] * ax(6.7), chh(-19.3 - LOAD_SIT[v.throw.load]), v.z + fw[1] * ax(6.7)];
          // (and a flatter lob, so it stays in view from the hands to the pile: the full arc left the top of the screen)
          if (vmUnit) { const d = camera.getWorldDirection(new THREE.Vector3()), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
            a0 = camera.position.clone().addScaledVector(d, 0.5).addScaledVector(up, 0.1).toArray(); }
          flying.push({ obj: o, age: 0, dur: vmUnit ? 0.6 : 0.5, h: vmUnit ? 0.1 : 0.35, yaw: ty, a: a0, b: [bx, 0.22, bz] }); } } }
    // Working: face the target and step in so the tool meets it — as far as the sim lets a worker stand off (a sheep
    // from its 1.5-tile ring, a tree from a diagonal neighbour), ≤ 1.6 tiles off the sim spot; it walks there (below).
    const tree = fpRest ? null : treeWork(e, pReal.kind), W = tree ? tree.W : !fpRest && workAt()[pReal.kind], T = tree ? tree.at.map(q => q + 0.5) : W && workTarget(e, pReal.kind);   // (the ready hands borrow the forager's pose: not at work — counted as work, its walk stopped striding)
    if (T) { const ph = tree ? tree.hd : Math.atan2(T[1] - (e.y + 0.5), T[0] - (e.x + 0.5)), c = Math.cos(ph), sn = Math.sin(ph);
      const px = T[0] - (W[0] * c - W[1] * sn), pz = T[1] - (W[0] * sn + W[1] * c);
      if ((px - tx) ** 2 + (pz - tz) ** 2 < 1.6 * 1.6) { tx = px; tz = pz; }
      if (!isDrawnMoving(e) || !e.path.length) { ty = -ph; setHeading(e, ph); } // at work: turned to what it works on (a path-less press step into its place is a sidestep)
      // A blow lands as the swing wraps: the target reacts.
      if (p.t < v.lastT - 0.5 && (p.kind === 'mine' || p.kind === 'split' || p.kind === 'build' || p.kind === 'repair' || p.kind === 'butcher')) {
        const hitX = T[0] - c * 0.08, hitZ = T[1] - sn * 0.08;
        if (p.kind === 'mine') oreChips(hitX, 0.22, hitZ, ph, e.task === 'mine_gold' ? ['#e8b90f', '#f5d44a', '#9d9d9d'] : ['#9d9d9d', '#bdbdbd', '#7c7c7c']);
        else if (p.kind === 'butcher') oreChips(hitX, 0.15, hitZ, ph, ['#f2eddd', '#b33']);
        else if (p.kind === 'split') { treeBlow(e, 'split'); chipBurst(T[0], 0.3, T[1], ph); }
        else { puffBurst(hitX, 0.3, hitZ, 3); if (p.kind === 'build') chipBurst(hitX, 0.25, hitZ, ph); }
      }
    } else if (p.kind === 'fight' || p.target) { const t2 = workTarget(e, 'fight'); if (t2) { const h = Math.atan2(t2[1] - (e.y + 0.5), t2[0] - (e.x + 0.5)); ty = -h; setHeading(e, h); } } // face whom (or what) it strikes
    else if (p.kind === 'heal' || p.kind === 'convert') { const t2 = entitiesById.get(e.healId); if (t2 && (t2.x !== e.x || t2.y !== e.y)) { const h = Math.atan2(t2.y - e.y, t2.x - e.x); ty = -h; setHeading(e, h); } }
    // Sounds: the 2D draw plays work swings and the ram's thud/creak, but only for
    // units on the 2D screen — one the 3D view shows beyond it sounds from here,
    // at its 3D blow (never both). Viewer-only, like the 2D's.
    if (window.playSound) {
      const off2D = () => { if (world) return true; const sc = mapToScreen(e.x, e.y); return isOffscreen(sc.sx, sc.sy + HALF_TH, 50); }; // the 3D world view: no 2D draw at all
      const snd = VIL_SOUND[p.kind];
      if (e.utype === 'villager' && snd && p.t < v.lastT - 0.5 && off2D()) { v.snd = (v.snd || 0) + 1; if (GAME_SPEED < 4 || v.snd % 2 === 0) playSound(snd, e.x, e.y); } // every other blow at 4x, as the 2D
      if (e.utype === 'ram' && p.kind === 'attack' && e.target && (v.lastT < MIL_IMPACT.ram) !== (p.t < MIL_IMPACT.ram) && p.t >= MIL_IMPACT.ram && off2D()) playSound('ram_hit', e.x, e.y);
      if (e.utype === 'ram' && p.kind === 'walk') { const ck = Math.floor((aTick + e.id * 7) / 90);
        if (v.creak !== undefined && v.creak !== ck && (GAME_SPEED < 4 || ck % 2 === 0) && off2D()) playSound('ram_creak', e.x, e.y); v.creak = ck; }
    }
    v.lastT = p.t; v.t = p.t; v.farm = p.kind === 'farm' ? [e.gatherX, e.gatherY] : null;
    if (p.kind === 'farm') { const pts = window.__pov3dLab.toolHead('farm', Math.floor(p.t * VIL_STEPS) / VIL_STEPS), c = Math.cos(-v.yaw), sn = Math.sin(-v.yaw);
      for (const i of [2, 4, 6]) { const q = pts[i]; if (q.y < 0.2) (v.blades = v.blades || []).push([v.x + q.x * c - q.z * sn, v.z + q.x * sn + q.z * c]); } } // the blade skimming the crop
    // The sim walks straight legs (smoothPath, js/pathfinding.js): a mover is drawn at its TRUE spot, facing its leg —
    // no smoothing overlay of its own to drift off it and catch up when it stops. Work spots ease in; standing units sit.
    // (the drawn spot runs a tick behind the sim: still gliding into the final spot after the sim has stopped, it is moving)
    // (isDrawnMoving, as the 2D's: a press-slide into reach is the walk-in's, not a walk — counted, a returning butcher
    // crouched as it slid in, stood to walk the rest, and crouched again)
    const plow = p.kind === 'plow' && !v.throw ? plowSpot(e, v, { x: v.x - 0.5, y: v.z - 0.5 }, gdt) : null; if (!plow) v.plow = null;
    const mv = isDrawnMoving(e), gliding = (tx - (e.x + 0.5)) ** 2 + (tz - (e.y + 0.5)) ** 2 > 1e-6, far = (tx - v.x) ** 2 + (tz - v.z) ** 2 > 4;
    let nx, nz;
    if (plow) { nx = plow.x + 0.5; nz = plow.y + 0.5; ty = -plow.hd; setHeading(e, plow.hd); p = { ...p, t: plow.t }; }
    else if (T && mv && !e.path.length && !v.throw && e.utype === 'villager' && !far) {
      // pressing into its work spot (the sim's walk-in, a step a tick): drawn on its true, interpolated spot, walking and
      // facing its slide; the last sidestep onto the work spot comes once it stands (below). Aimed at the work spot instead
      // — re-aimed every tick from the stepping spot — it went in a jerk a tick, crouched.
      nx = rx; nz = rz; const d = Math.hypot(nx - v.x, nz - v.z), wk = p.opt && p.opt.load ? 'carry' : 'walk';
      if (d > 1e-5) ty = -Math.atan2(nz - v.z, nx - v.x);
      v.stride += d; if (!vmUnit) p = { kind: wk, t: ((v.stride / WALK_TILES[wk]) % 1 + 1) % 1, opt: p.opt };   // (through its eyes the hands keep theirs: a step-in's walk drew the tool in before its dip)
    } else if (far || ((mv || gliding) && !T)) { nx = tx; nz = tz;
      // leaving a work spot on the move: the step-in offset walks off (at WALK_IN on the sim clock), never pops. The
      // offset is from where the unit truly stood LAST frame (v.prx): measured from its new spot, a rider's own run counted
      // as offset, outran WALK_IN and dragged the drawing behind until it snapped 2 tiles
      const ox = v.x - (v.prx ?? rx), oz = v.z - (v.prz ?? rz), od = Math.hypot(ox, oz);
      if (!far && od > 0.01) { const k = Math.max(0, od - WALK_IN * gdt) / od; nx = tx + ox * k; nz = tz + oz * k; }
      if (mv && !T && !v.throw && e.path.length) ty = -Math.atan2(e.path[0].y - e.y, e.path[0].x - e.x); // (a throw keeps facing its drop)
      else if (mv && !T && !v.throw && (nx - v.x) ** 2 + (nz - v.z) ** 2 > 1e-6) ty = -Math.atan2(nz - v.z, nx - v.x);   // (a press into contact, path-less: facing its slide)
    } else if (!mv && !v.throw && e.utype === 'villager' && (tx - v.x) ** 2 + (tz - v.z) ** 2 > 0.03 * 0.03) {
      // A villager off its spot (into a work spot, back out of one) walks there, at a walk, legs and all — a load in
      // hand stays in hand (the carrying walk); never over a throw (it stands for that: held below)
      const dx = tx - v.x, dz = tz - v.z, d = Math.hypot(dx, dz), step = Math.min(d, WALK_IN * gdt), wk = p.opt && p.opt.load ? 'carry' : 'walk';
      nx = v.x + dx / d * step; nz = v.z + dz / d * step; v.stride += step;
      if (!T) ty = -Math.atan2(dz, dx);   // (stepping into a work spot: a sidestep, still facing the work — turned to the step, it swung away and back)
      if (!vmUnit) p = { kind: wk, t: ((v.stride / WALK_TILES[wk]) % 1 + 1) % 1, opt: p.opt };
    } else { const f = T ? Math.min(1, dt * 10) : Math.min(1, dt * 14); nx = v.x + (tx - v.x) * f; nz = v.z + (tz - v.z) * f; }
    v.prx = rx; v.prz = rz;
    if (steerActive() && e.id === followId && (mv || (!e.target && !T && !e.task)) || (!T && steeredFacing(e))) { ty = -yaw; setHeading(e, yaw); } // the steered character faces where it's steered, and keeps it
    if (v.throw) { nx = v.x; nz = v.z; }                                            // (held at the drop while it throws)
    if (!T) v.stride += Math.hypot(nx - v.x, nz - v.z);
    v.x = nx; v.z = nz;
    if (isNavalUnit(e)) { const L = boatLook(e); if (L.fishing || L.laying || L.lies || !boatUnderWay(e)) ty = -L.h; }   // (…stopped, or coming in: along its Dock or the shore, a Barge bow on to its landing — boatMoored, bargeLie)   // (fishing: broadside to its school, render-units boatLook)
    v.yaw += Math.atan2(Math.sin(ty - v.yaw), Math.cos(ty - v.yaw)) * Math.min(1, dt * 8);
    const fpv = e.id === followId && eyeView() && RIG_UNITS(e.utype) && !isMountedUnit(e.utype);   // seen through its own eyes: arms as a viewmodel
    if (RIG_UNITS(e.utype)) { if (!rigPose(v, p.kind, p.t, e.female, p.opt, teamColor(e.team), VIL_STEPS, e.id === followId && eyeView(), p.legs, true)) return false; }
    else { const step = Math.floor(p.t * VIL_STEPS) % VIL_STEPS, key = vilKey(p.kind, step, e.female, p.opt);
      const fr = vilFrame(key, p.kind, step / VIL_STEPS, e.female, p.opt, v);
      if (fr) useVilFrame(v, key, fr, e.__shade ? 'shade' + e.__shade : teamColor(e.team));
      if (!v.obj) return false;
      if (p.opt && p.opt.art != null && v.key === key) trebLive(v.obj, p.opt.eq.s, p.opt.art); }
    if (fpv) viewmodel(v, e);
    else { if (v.obj.userData.vm) { v.obj.matrixAutoUpdate = true; v.obj.userData.vm = false; } v.obj.position.set(v.x, dockDeckH(e.x, e.y), v.z); v.obj.rotation.y = v.yaw;
      if (v.rock && isNavalUnit(e)) { const o = v.obj; o.rotation.order = 'YZX'; o.rotation.x = v.rock.roll; o.rotation.z = v.rock.pitch; o.position.y += ar(v.rock.bob); }   // (a boat's rocking: the model's own ZXY turn under its heading)   // (on a Dock's deck: up on its planks)
      // (under the sea dragon's jet its hull rocks harder: boatRock, js/render-seadragon.js)
      if (isNavalUnit(e)) { const hl = boatRock(e); if (hl || v.jetRock) { v.obj.rotation.order = 'YZX'; v.obj.rotation.x = (v.rock ? v.rock.roll : 0) + hl; v.jetRock = !!hl; } }
      const ah = isFootUnit(e.utype) ? ashoreHop(e, aTick) : null;   // (just put ashore: on its hop from the boat — render-units ashoreHop)
      if (ah) { const x0 = ah.x0 + 0.5, z0 = ah.y0 + 0.5, k = ah.k; v.obj.position.set(x0 + (v.x - x0) * k, ah.lift, z0 + (v.z - z0) * k); v.obj.rotation.y = -Math.atan2(v.z - z0, v.x - x0); } }
    if (isNavalUnit(e)) boatCrew(v, e);
    else lastStood.set(e.id, { x: e.x, y: e.y });   // (where a boarder hops from, or walks to a Barge's ramp from: render-units boatBoarding, bargeOnRamp)
    return true;
  }
  // A fishing ship's fisherman (render-units' drawFishingShipBody, the same look): a villager of its team on the rig,
  // standing on its floor and riding its bob — aft at the tiller under way; fishing, at the side to its school, turned to
  // the net and hauling. Its net out on the water then: cork floats round a ring (BOAT_NET), bobbing. Viewer-only.
  // A boat's wake and oar splashes (render-units boatWake / drawBoatWake: the same foam): flat dabs on the water, one a
  // length of each line, drawn as one pool a frame (foamDraw).
  const foams = []; let foamMesh = null, foamN = 0;
  function foamBit(x, z, len, wid, yaw, a){
    let b = foams[foamN]; if (!b) foams[foamN] = b = { p: new THREE.Vector3(), s: new THREE.Vector3(), col: bitCol(WAKE_COL), rx: 0, rz: 0 };
    b.p.set(x + 0.5, 0.012, z + 0.5); b.s.set(len, 0.002, wid); b.ry = yaw; b.a = a; foamN++;
  }
  function boatFoam(w, moving){
    const line = w.pts.length ? w.pts.concat(moving ? [w.head] : []) : [];
    for (const sd of [-1, 1]) { let px = 0, pz = 0, pu = -1;
      for (const p of line) { const u = (aTick - p.t) / WAKE_T, o = sd * (p.hw + WAKE_SPREAD * u), x = p.x + p.nx * o, z = p.y + p.ny * o;
        if (pu >= 0) { const um = (u + pu) / 2, dx = x - px, dz = z - pz; foamBit((x + px) / 2, (z + pz) / 2, Math.hypot(dx, dz) * 0.56, 0.03 + 0.03 * um, -Math.atan2(dz, dx), WAKE_A * (1 - um) ** 1.1); }
        px = x; pz = z; pu = u; } }
    for (const d of w.dabs) { const u = (aTick - d.t) / SPLASH_T, r = SPLASH_R[0] + (SPLASH_R[1] - SPLASH_R[0]) * u; foamBit(d.x, d.y, r, r, 0, WAKE_A * (1 - u)); }
  }
  function foamDraw(){
    if (!foamN && !foamMesh) return;
    foamMesh = foamMesh || bitsMesh(unitSphere(), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }), 1500, true);
    const n = foamN; foamN = 0; bitsDraw(foamMesh, n === foams.length ? foams : foams.slice(0, n));
  }
  // The game's own particles (core.js: blood, dust, sparks, fire, a stone's strike), as bits of the world: hidden by what
  // stands before them, lost in the haze, smaller far off. Sizes and heights: the 2D's (drawParticles), art px → tiles.
  const partBits = [], partSolids = [], partCols = new Map(); let partMesh = null, partBox = null, partN = 0, partM = 0;
  const partCol = c => { let k = partCols.get(c); if (!k) { const m = /^rgba\((.+),([^,]+)\)$/.exec(c); partCols.set(c, k = { c: bitCol(m ? `rgb(${m[1]})` : c), a: m ? +m[2] : 1 }); } return k; };
  const partSet = (b, x, y, z, sx, sy, sz, col, a, ry, spin) => { b.p.set(x, y, z); b.s.set(sx, sy, sz); b.col = col; b.a = a; b.rx = b.rz = spin; b.ry = ry; };
  const partNew = () => ({ p: new THREE.Vector3(), s: new THREE.Vector3() });
  const partBall = (x, y, z, r, col, a, h = r, w = r, ry = 0) => partSet(partBits[partN++] ||= partNew(), x, y, z, r, h, w, col, a, ry, 0);
  const partSolid = (x, y, z, sx, sy, sz, col, spin) => partSet(partSolids[partM++] ||= partNew(), x, y, z, sx, sy, sz, col, 1, 0, spin);
  function worldParticles(){
    partN = partM = 0;
    for (const p of particles) {
      let x = p.x + 0.5, z = p.y + 0.5; if (!Number.isFinite(x + z) || !seenAt(x, z) || tooFar(x, z)) continue;
      const u = Math.max(0, Math.min(1, p.life / p.maxLife)), r = p.size / PX, K = partCol(p.color); let y = Math.max(0.012, (p.z || 0) * 35 / HPX);
      // (sprung inside a building: its smoke and fire come up over what still stands of it, the rest at its near side)
      const b = buildingAtTile(Math.floor(x), Math.floor(z), q => q.complete && q.btype !== 'FARM' && !BLDGS[q.btype].walkable);
      if (b) { const rec = solids.get(b.id);
        if (p.type === 'fire' || p.type === 'smoke') y += Math.max(0, (rec && rec.dmg ? rec.dmg.top : 1) - 0.3);
        else { const cx = camera.position.x - x || 1e-6, cz = camera.position.z - z || 1e-6;
          const k = Math.min(((cx > 0 ? b.x + b.w : b.x) - x) / cx, ((cz > 0 ? b.y + b.h : b.y) - z) / cz) + 0.08 / Math.hypot(cx, cz); x += cx * k; z += cz * k; } }
      if (p.type === 'fire') { const s = r * (0.3 + u * 0.9), c = partCol(u > 0.65 ? '#ffff80' : u > 0.35 ? '#ff9d21' : '#e02200').c; partBall(x, y, z, s * 2, c, 0.25 * u); partBall(x, y, z, s, c, u); }
      else if (p.type === 'smoke') partBall(x, y, z, r * (2.5 - u * 1.5), partCol('#646464').c, 0.4 * u);
      else if (p.type === 'ring') { const R = (6 + 30 * Math.sqrt(1 - u)) * r, w = (1.5 + 5 * u) / PX / 2;   // (a ring of flat dabs)
        for (let i = 0; i < 20; i++) { const a = i * Math.PI / 10; partBall(x + Math.cos(a) * R, y, z + Math.sin(a) * R, w, K.c, 0.75 * u, 0.003, R * 0.18, -a); } }
      else if (p.type === 'puff') partBall(x, y, z, r * (1 + 1.6 * Math.sqrt(1 - u)), K.c, 0.5 * Math.min(1, u * 1.6) * Math.min(1, (1 - u) * 8 + 0.3));
      else if (p.type === 'chunk') { const s = r * 1.7 * Math.min(1, p.life / 10); partSolid(x, y, z, s, s * 0.8, s * 0.9, K.c, p.spin || 0); }
      else partBall(x, y, z, r, K.c, K.a * u);
    }
    partBits.length = partN; partSolids.length = partM;
    bitsDraw(partMesh = partMesh || bitsMesh(unitSphere(), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }), 1500, true), partBits);
    bitsDraw(partBox = partBox || bitsMesh(unitBox, new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), 300), partSolids);
  }
  function boatCrew(v, e){
    const L = boatLook(e), K = BOAT_K, tt = aTick / 30 + (e.id || 0) * 0.71, bob = Math.round(0.8 * Math.sin(tt * 1.7) * 4) / 4, c = Math.cos(v.yaw), sn = Math.sin(v.yaw);
    const W = (x, y, z) => [v.x + x * c + z * sn, y, v.z - x * sn + z * c];   // (the boat's frame, as its model's rotation.y)
    // (through his eyes: his own arms and hands at the net, the head folded away — a villager's first person, fp)
    if (v.key && v.key.indexOf('"live":true') >= 0) boatLive(v.obj, e, L, tt);   // (its own model on: not a stand-in from the budget)
    if (v.obj.visible) boatFoam(boatWake(e, v.x - 0.5, v.z - 0.5, -v.yaw, aTick, boatSpec(e), L.rows ? { row: boatRowT(e, tt, boatUnderWay(e)), rowers: e.utype === 'ferry' ? (e.garrison || []).length : 9 } : null), boatUnderWay(e));
    const fp = e.id === followId && eyeView() && !isTransportBoat(e);   // (a ferry's eyes are at its bow, nobody's own: its people stay whole)
    const hop = boatBoarding(e, aTick);   // (just stepping aboard: a hop from where they stood, render-units — asked every frame, so it sees the boat empty first)
    const idleT = (((aTick * VIL_RATE.idle + e.id * 0.37) % 1) + 1) % 1, seats = boatAboard(e, L);   // (who is aboard: none, an empty boat)
    if (!v.crews) v.crews = [];
    // (one on a Barge's ramp — render-units bargeOnRamp: at his place along it, from the ground he stood on or steps off to)
    const onR = e.utype === 'barge' ? bargeOnRamp(e) : null, rampAt = at => { const w = onR.inb ? lastStood.get(onR.id) : bargeLanding(e); let G = null;
      if (w && Math.hypot(w.x - e.x, w.y - e.y) < 5) { const dX = w.x + 0.5 - v.x, dZ = w.y + 0.5 - v.z; G = [(dX * c - dZ * sn) / ax(K), 0, (dX * sn + dZ * c) / ar(K)]; }
      return bargeRampAt(onR.p, at, G).P; };
    for (let i = 0; i < Math.max(seats.length, v.crews.length); i++) {
      if (!v.crews[i]) v.crews[i] = { obj: null, rig: null, key: '' };
      const r = v.crews[i], s0 = seats[i], ramp = !!s0 && !!onR && s0.u.id === onR.id, s = ramp ? { ...s0, at: rampAt(s0.at) } : s0;
      // (cargo — an engine, a cart, a sheep: its own model stood on the deck at its place, heading as the boat)
      const cargo = !!s && (!RIG_UNITS(s.u.utype) || s.u.utype === 'sheep'), cut = cargo ? s.u.utype : null;
      if ((r.cargo || null) !== cut) { if (r.obj || r.rig) dropVillager(r); r.obj = null; r.rig = null; r.key = ''; r.cargo = cut; }
      if (!s) { if (r.obj) r.obj.visible = false; continue; }
      if (cargo) { const u = s.u, tcU = teamColor(u.team);
        if (cut === 'sheep') { if (!r.obj) { r.obj = animalModel('sheep', tcU); addHulls(r.obj, true); scene.add(r.obj); r.key = '~sheep'; } }
        else { r.stride = 0; const p = soldierPose(u, r), key = vilKey(p.kind, 0, false, p.opt), fr = vilFrame(key, p.kind, 0, false, p.opt, r); if (fr) useVilFrame(r, key, fr, tcU); }
        if (r.obj) { r.obj.position.set(...W(ax(s.at[0] * K), ar(s.at[1] * K + bob), ar(s.at[2] * K))); r.obj.rotation.y = v.yaw + (ramp && onR.inb ? Math.PI : 0); r.obj.visible = v.obj.visible; }
        continue; }
      const u = s.u, rider = u.utype !== 'villager', h = hop.find(x => x.id === u.id) || null, ferry = isTransportBoat(e), rw = L.rows && (!i || ferry), ra = rider && !h && !rw && !ramp ? boatRiderAct(u, idleT) : null;   // (a soldier aboard: idle, or an archer shooting)
      r.lookId = u.id; r.x = v.x; r.z = v.z;
      rigPose(r, h || ramp ? 'walk' : rw ? 'row' : ra ? ra.kind : L.laying ? 'build' : L.fishing ? 'haul' : 'idle', h ? (h.k * 2) % 1 : ramp ? (onR.p * 6) % 1 : rw ? boatRowT(e, tt, boatUnderWay(e)) : ra ? ra.t : L.laying ? boatLayT(e) : L.fishing ? boatHaulT(e, tt) : idleT, !!u.female, { ...(rider ? { unit: u.utype, eq: soldierGear(u) } : fp && i === 0 && L.fishing ? { eye: true } : {}), ...(rw && ferry ? { aft: true } : {}) }, teamColor(e.team), VIL_STEPS * 4, fp && i === 0, null, true);   // (the haul on the catch's clock: render-units boatHaulT)
      const o = r.obj; if (!o) continue;
      const p = W(ax(s.at[0] * K), ar(s.at[1] * K + bob), ar(s.at[2] * K)); o.position.set(...p);
      // (an oarsman faces the stern; an archer turns to his mark)
      const mark = ra && ra.kind === 'attack' ? entitiesById.get(u.target) : null;
      o.rotation.y = ramp ? v.yaw + (onR.inb ? Math.PI : 0) : mark ? -Math.atan2(mark.y - e.y, mark.x - e.x) : rw ? v.yaw + (ferry ? Math.PI : 0) : rider ? v.yaw : L.fishing || L.laying ? -L.work : L.rows ? v.yaw + Math.PI : v.yaw;
      o.scale.setScalar(BOAT_FISHER_K); o.visible = v.obj.visible && !(fp && i === 0 && !L.fishing && !rw);   // (through his eyes: rowing or hauling, his arms; standing by, nothing of him)
      if (h) { const k = h.k, x0 = h.x0 + 0.5, z0 = h.y0 + 0.5, y0 = dockDeckH(h.x0, h.y0);   // (from their spot, arcing over the gunwale to the seat)
        o.position.set(x0 + (p[0] - x0) * k, y0 + (p[1] - y0) * k + Math.sin(Math.PI * k) * 0.35, z0 + (p[2] - z0) * k);
        o.rotation.y = -Math.atan2(p[2] - z0, p[0] - x0); o.scale.setScalar(1 + (BOAT_FISHER_K - 1) * k); o.visible = v.obj.visible; } }   // (through his eyes: at the tiller, nothing of him; hauling, his arms)
    if (!v.net) { const g = new THREE.Group(), N = 9, R = 8, [cx, cz] = BOAT_NET, fl = [];
      for (let i = 0; i < N; i++) { const a = -Math.PI * 0.35 + i / (N - 1) * Math.PI * 1.7 + Math.PI, m = new THREE.Mesh(own(new THREE.SphereGeometry(ar(1.3), 8, 6)), mat('#e0a84a'));
        m.position.set(ax((cx + Math.cos(a) * R * 1.15) * K), 0.01, ar((cz + Math.sin(a) * R) * K)); m.scale.y = 0.6; g.add(m); fl.push(m); }
      const lp = []; for (let i = 0; i < N; i++) lp.push(fl[i].position.clone(), fl[(i + 3) % N].position.clone());   // (the mesh: lines across the ring)
      // the rope: from his hands at the gunwale, sagging down to the near floats
      const H = new THREE.Vector3(ax(BOAT_HANDS[0] * K), ar(BOAT_HANDS[1] * K), ar(BOAT_HANDS[2] * K));
      for (const f of [fl[0], fl[N - 1]]) { const q = f.position, mid = H.clone().add(q).multiplyScalar(0.5); mid.y -= 0.06;
        const tube = new THREE.Mesh(own(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(H, mid, q.clone()), 10, 0.006, 5)), mat('#5a4630')); g.add(tube); }
      // a fish coming up in the net (render-units boatCatch / boatCatchAt): silver, double-sided, the fish's own outline
      const fm = fishModel(FISH_LEN);
      fm.name = 'catch'; g.add(fm); g.userData.catchFish = fm;
      g.add(new THREE.LineSegments(own(new THREE.BufferGeometry().setFromPoints(lp)), new THREE.LineBasicMaterial({ color: '#3a3226', transparent: true, opacity: 0.55 })));
      g.userData.fl = fl; scene.add(g); v.net = g; }
    v.net.visible = L.fishing && v.obj.visible;
    for (const c of v.net.children) if (c.name !== 'catch') c.visible = !L.trap;   // (at a Fish Trap: the trap is the net — only the fish comes up)
    if (v.net.visible) { v.net.position.set(v.x, 0, v.z); v.net.rotation.y = v.yaw; v.net.userData.fl.forEach((m, i) => { m.position.y = 0.01 + ar(0.6 * Math.sin(tt * 2.1 + i * 1.3)); });
      const fm = v.net.userData.catchFish, cu = boatCatch(e, tt); fm.visible = cu != null;
      if (cu != null) { const C = boatCatchAt(cu, boatHauler(L, cu, Math.atan2(e.gatherY - e.y, e.gatherX - e.x), fp)); fm.position.set(ax(C.p[0] * K), ar(C.p[1] * K), ar(C.p[2] * K)); fm.rotation.set(0, 0, -C.hang * Math.PI / 2 - C.spin + C.wig * 0.35); fm.scale.setScalar(Math.max(0.01, C.fade)); } }   // (side-on along the gunwale; hanging head down from his fist, wriggling; thrown end over end; landed: shrinking away)
  }
  // First person, as games do it: forearms, hands and what they hold ride with the camera (a viewmodel), so they're
  // always in view looking up or down. Framed on the hands: the arm turns forward about the shoulder line to lift
  // hands that hang low (at the hips at rest), and the whole slides so the hands' average spot sits at VM.at on screen
  // (a little below and right of centre) whether the pose holds them high, low or off to a side — both eased slowly,
  // so a swing still sweeps across the view rather than being held still. Upper arms and shoulders never show.
  const VM = { aim: 0.12, down: 0.12, back: -0.3, ease: 1.5, at: [0.12, -0.22], near: 0.24 };  // lift: hands' angle below level (rad); the shoulders' spot below / behind (− ahead of) the lens (tiles); easing (1/s); the hands' screen spot (tan right, tan up); the hands' nearest distance ahead (tiles)
  let _vmOverride = null;
  const UNIT_VM = {
    militia: {
      aim: 0.16, down: 0.14, back: -0.34, ease: 2.0, at: [0.26, -0.22], near: 0.22, maxTilt: 0.25,
      // Anchor primarily on the sword hand (right hand) so the shield stays steady on the left
      anchor: (l, r) => r || l
    },
    spearman: {
      aim: 0.24, down: 0.15, back: -0.42, ease: 2.0, at: [0.24, -0.22], near: 0.22, maxTilt: 0.28,
      // Spear: anchor along the forward grip / front shaft so spear points toward crosshair
      anchor: (l, r, pose) => (pose === 'attack' && l && r ? [l[0] * 0.7 + r[0] * 0.3, l[1] * 0.7 + r[1] * 0.3, l[2] * 0.7 + r[2] * 0.3] : (r || l))
    },
    archer: {
      aim: 0.08, down: 0.14, back: -0.36, ease: 2.2, at: [-0.22, -0.18], near: 0.20, maxTilt: 0.25,
      // Bow: anchor on the bow hand (left hand) so the bow stays steady on the left and string draws back
      anchor: (l, r) => l || r,
      poseVM: {
        idle: { at: [-0.24, -0.22], down: 0.16, back: -0.36, aim: 0.08, maxTilt: 0.20 },
        walk: { at: [-0.24, -0.22], down: 0.16, back: -0.36, aim: 0.08, maxTilt: 0.20 }
      }
    },
    villager: {
      aim: 0.10, down: 0.16, back: -0.36, ease: 2.0, at: [0.22, -0.22], near: 0.34, maxTilt: 0.25,
      anchor: (l, r, pose) => /^(rest|carry|drop)$/.test(pose) && l && r ? [0, 1, 2].map(i => (l[i] + r[i]) / 2) : r || l,
      // rest: both hands low and centred; a load: held up at the top of the view, the arms reaching up to it
      poseVM: { rest: { at: [0, -0.4] }, carry: { at: [0, 0.46], back: -0.56 }, drop: { at: [0, 0.46], back: -0.56 }, repair: { back: -0.62, at: [0.2, -0.3] } }
    }
  };
  window.__povUnitVM = UNIT_VM;
  let _vm = null;
  const VM_SWAP_MS = 380;   // first person: the arms' dip to change what they hold (down, swapped out of view, up)
  // The strike's swing at phase u (0 = the hit): [pitch up, roll (+ top to the left), push ahead] about the shoulders.
  // A slash winds up high and right, cuts down-left through the middle at the hit, then settles; a spear is lowered
  // level, drawn back, and thrust.
  function strikeSwing(u, spear){
    const sm = x => x * x * (3 - 2 * x), W = u >= 0.7 ? sm((u - 0.7) / 0.3) : 0, H = u < 0.12 ? sm(u / 0.12) : 0, R = u >= 0.12 && u < 0.5 ? 1 - sm((u - 0.12) / 0.38) : 0;
    if (spear) { // lowered level (the point ahead) through the wind-up, drawn back, then thrust out at the hit and eased home
      const lv = u >= 0.7 ? W : u < 0.12 ? 1 : R;
      return [-1.15 * lv, 0.15 * lv, u >= 0.7 ? -0.1 * W : u < 0.12 ? -0.1 + 0.32 * H : 0.22 * R]; }
    const up = [0.55, -0.55, 0], cut = [-0.45, 0.6, 0.04];                           // wound up (high, top leaning right) → cut through (low, leaning left)
    const k = u >= 0.7 ? W : u < 0.12 ? 1 - H : 0, c = u < 0.12 ? H : R;
    return up.map((a, i) => a * k + cut[i] * c);
  }
  function viewmodel(v, who){
    const root = v.obj;
    if (!_vm) _vm = { m: new THREE.Matrix4(), r: new THREE.Matrix4(), t: new THREE.Matrix4() };
    const S = chh(-8);                                                              // the shoulder line's height (model)
    const uCfg = UNIT_VM[who.utype] || {};
    const poseCfg = (uCfg.poseVM && uCfg.poseVM[v.lastPose]) || {};
    const vm = { ...VM, ...uCfg, ...poseCfg, ...(_vmOverride || {}) };

    let h = null;
    if (uCfg.anchor && (v.fpHandL || v.fpHandR)) {
      h = uCfg.anchor(v.fpHandL, v.fpHandR, v.lastPose, S);
    }
    if (!h) h = v.fpHands;

    const maxTilt = vm.maxTilt != null ? vm.maxTilt : 0.35;
    const want = h ? Math.max(0, Math.min(maxTilt, Math.atan2(S - h[1], Math.max(0.18, h[0])) - vm.aim)) : 0;
    const first = v.vmTilt == null || !root.userData.vm, e = first ? 1 : Math.min(1, camDt * vm.ease);
    v.vmTilt = first ? want : v.vmTilt + (want - v.vmTilt) * e;
    // where the hands land in camera space at this tilt (x right, y up, −z ahead), and the slide that puts them at vm.at
    const c = Math.cos(v.vmTilt), sn = Math.sin(v.vmTilt), hx = h ? h[0] : 0, hy = h ? h[1] - S : 0;
    const px = h ? h[2] : 0, py = -vm.down + hx * sn + hy * c, pz = vm.back - (hx * c - hy * sn), d = Math.max(0.12, -pz);
    const sh = vm.shift || [0, 0], sx = h ? vm.at[0] * d - px : sh[0], sy = h ? vm.at[1] * d - py : sh[1];
    v.vmSlide = first || !v.vmSlide ? [sx, sy] : [v.vmSlide[0] + (sx - v.vmSlide[0]) * e, v.vmSlide[1] + (sy - v.vmSlide[1]) * e];
    // a wind-up swings the hands back at the lens: the nearer one is held off at vm.near
    let pzN = pz; for (const q of [v.fpHandL, v.fpHandR]) if (q) pzN = Math.max(pzN, vm.back - (q[0] * c - (q[1] - S) * sn));
    const push = Math.max(0, vm.near + pzN);

    camera.updateMatrixWorld();
    // model (x forward, y up, z right) → camera (−z forward, y up, x right), turned forward by the tilt about the shoulders
    _vm.r.set(0, 0, 1, 0,  0, 1, 0, 0,  -1, 0, 0, 0,  0, 0, 0, 1).multiply(_vm.t.makeRotationZ(v.vmTilt));
    // on the move the hands sway with the stride (side to side, a dip at each step), eased in and out
    v.vmBob = (v.vmBob || 0) + ((isUnitMoving(who) ? 1 : 0) - (v.vmBob || 0)) * Math.min(1, camDt * 6);
    // (the stride's phase at a person's pace whatever the game speed: sped up, the bob ran 4× and strobed)
    const dS = v.vmStride0 == null ? 0 : v.stride - v.vmStride0; v.vmStride0 = v.stride; v.vmPh = (v.vmPh || 0) + dS / Math.max(1, GAME_SPEED);
    const ph = v.vmPh * 5, bx = Math.sin(ph) * 0.02 * v.vmBob, by = -Math.abs(Math.cos(ph)) * 0.034 * v.vmBob;   // (a dip each step you can see: smaller read as arms held still)
    const dip = v.vmDip || 0;   // (a change of what's in hand: lowered out of view and back — see the pose's VM_SWAP_MS)
    _vm.m.copy(camera.matrixWorld).multiply(_vm.t.makeTranslation(v.vmSlide[0] + bx, -vm.down + v.vmSlide[1] + by - 0.42 * dip, vm.back - push + 0.08 * dip));
    if (dip) _vm.m.multiply(_vm.t.makeRotationX(-0.5 * dip));
    const sw = v.rig && v.rig.T.fpSwing, own = v.fpStrike != null && sw && sw.length;   // a shield arm holds still: only the sword arm's bones swing
    if (v.fpStrike != null) { const [pu, ro, fw] = strikeSwing(v.fpStrike, who.utype === 'spearman');
      _vm.k = (_vm.k || new THREE.Matrix4()).makeTranslation(0, 0, -fw).multiply(_vm.t.makeRotationX(pu)).multiply(_vm.t.makeRotationZ(ro));
      if (!own) _vm.m.multiply(_vm.k); }
    _vm.r.multiply(_vm.t.makeTranslation(0, -S, 0));                                  // (model → the shoulders' camera frame)
    if (own && v.posedFrame === frame) { // the same swing, about the same pivot, moved into model space: Q = R⁻¹·K·R on just those bones
      _vm.q = (_vm.q || new THREE.Matrix4()).copy(_vm.r).invert().multiply(_vm.k).multiply(_vm.r);
      const out = v.rig.sk.boneMatrices; posed(v.rig.sk); _vm.b = _vm.b || new THREE.Matrix4();
      for (const bi of sw) { _vm.b.fromArray(out, bi * 16).premultiply(_vm.q).toArray(out, bi * 16); } }
    _vm.m.multiply(_vm.r);
    root.matrixAutoUpdate = false; root.userData.vm = true;
    root.matrix.copy(_vm.m); root.matrixWorldNeedsUpdate = true;
  }
  // ---- Rigs: units posed on the GPU, never rebuilt ----
  // A TEMPLATE per (unit, gear, action, part layout) is built once from the
  // same builders the lab uses: every rigid part (blob, pole, blade, shield…)
  // becomes one bone, every bendy tube a bone per ring; parts and their
  // outline hulls are merged by material into skinned meshes (≈ the baked
  // pose's draw calls). A POSE SAMPLE is a light build (no geometry for tubes,
  // no hulls, no merge) read back as bone matrices — a few KB, cached per
  // step, shared by every unit in that state. Each frame a unit blends two
  // samples into its own bone array. Viewer-only (never read by the sim).
  let RIG_LIGHT = false, RIG_NOHULL = false;
  const FP_ARM = 0.6;                                         // first person: how far the forearm runs on back past the elbow (tiles)
  let _fpA = null;
  const RIG_SEG = 8, RIG_RAD = 7, RIG_ARC = 32;               // rings along a tube, sides round it; points its length is measured by
  // Level of detail: a unit farther than RIG_LOD_FAR tiles from the camera (every unit in the map view; all but the near
  // ones behind or through a unit's eyes) wears a lighter template — fewer sides round its tubes, coarser blobs and
  // lathes (~40% fewer triangles), the same bones, so every pose sample fits both. Near ones keep the full rig.
  const RIG_RAD_LOW = 5, RIG_STEP_LOW = 2, POLY_LOW = 0.35, RIG_LOD_NEAR = 6, RIG_LOD_FAR = 7;
  const rigTemplates = new Map(), rigSamples = new Map();
  let rigSampleUntil = 0, rigTemplateBudget = 0, warmFrames = 0, firstSamples = 0; const FIRST_SAMPLES = 2;
  // The parts of a built frame, in build order: [{ o, tube }] (tube: its ring record).
  function rigParts(g){
    const parts = [];
    g.traverse(o => { if (o.userData.tubeRec) parts.push({ o, tube: o.userData.tubeRec }); else if (o.isMesh && !o.userData.hullOf) parts.push({ o }); });
    return parts;
  }
  const rigSig = parts => parts.map(p => p.tube ? 't' : (p.o.geometry && p.o.geometry.type || 'm')[0]).join('');
  // Ring frames along a tube's curve (the TubeGeometry's own Frenet frames): RIG_SEG+1 matrices.
  let _rm = null; // made lazily: THREE loads on demand
  // M: the tube's own world matrix — its curve is in its parent group's frame (a torso pivot, a tumbling dropped bow…)
  function tubeFrames(rec, out, at, M){
    _rm = _rm || new THREE.Matrix4();
    const path = new THREE.CatmullRomCurve3(rec.pts); path.arcLengthDivisions = RIG_ARC;   // (three's 200 points a limb to measure its length: most of a pose sample's garbage — 32 place 8 rings as well)
    const fr = path.computeFrenetFrames(RIG_SEG, false);
    for (let i = 0; i <= RIG_SEG; i++) {
      const P = path.getPointAt(i / RIG_SEG);
      if (rec.rs) { const f = i / RIG_SEG * (rec.rs.length - 1), k = Math.min(rec.rs.length - 2, Math.floor(f)), r = rec.rs[k] + (rec.rs[k + 1] - rec.rs[k]) * (f - k); fr.normals[i].multiplyScalar(r); fr.binormals[i].multiplyScalar(r); }
      _rm.makeBasis(fr.tangents[i], fr.normals[i], fr.binormals[i]).setPosition(P).premultiply(M);
      _rm.toArray(out, at + i * 16);
    }
  }
  // Bone matrices of a built frame (hidden parts → zero: they vanish).
  function rigRead(g, parts){
    g.updateMatrixWorld(true);
    const vis = new Set(); g.traverseVisible(o => vis.add(o));
    let n = 0; for (const p of parts) n += p.tube ? RIG_SEG + 1 : 1;
    const out = new Float32Array(n * 16); let at = 0;
    for (const p of parts) {
      if (p.tube) { if (vis.has(p.o)) tubeFrames(p.tube, out, at, p.o.matrixWorld); at += (RIG_SEG + 1) * 16; }
      else { if (vis.has(p.o)) p.o.matrixWorld.toArray(out, at); at += 16; }
    }
    return out;
  }
  // Merge buckets: material → { mat, order, pos[], nrm[], uv[], bone[], idx[] }.
  const rigPlainMats = new Map();
  const rigPlainMat = side => { let m = rigPlainMats.get(side);
    if (!m) rigPlainMats.set(side, m = new THREE.MeshLambertMaterial({ vertexColors: true, side, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })); return m; };
  // The same with a team's colour: vertices marked tcw (1 team colour, 2 its light tint, 5 its hem, 6 a wizard's cape) take it from the material, so
  // one template's geometry serves every team and a unit's cloth, skin and team colour are one draw.
  const rigTeamMats = new Map(), HULL_BACK = 0.05;
  // …and its wearer's own skin and hair (artLook, as the 2D's: tcw 3, 4). A rig's tint: the team's colour, then those two.
  const rigTint = (tc, id) => { if (id == null) return tc; const l = artLook(id); return tc + '~' + l.skin + '~' + l.hair; };
  const rigTeamMat = (side, tint) => { const [tc, skin = HUMAN_COL.skin, hair = HUMAN_COL.hair] = tint.split('~'); const k = side + tint; let m = rigTeamMats.get(k);
    if (!m) { m = new THREE.MeshLambertMaterial({ vertexColors: true, side, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      // The outline shell rides in the same mesh (vertices marked hullV, drawn first): black back faces pushed out on
      // screen as hullUnionMat's, and set back in depth by HULL_BACK so the unit's own near parts paint over them —
      // one draw a person. (Small: a deeper set-back sinks the outline into the ground at the feet.)
      // And its surface patterns and armour, as a building's body (bodyMat): `det` picks the layer.
      const scales = DETAIL_IDS.map(k => 1 / DETAIL[k][0]), ND = DETAIL_IDS.length;
      const U = { detailArr: { value: detailLayers() }, detailScales: { value: scales }, detailK: { value: DETAIL_K }, tcA: { value: new THREE.Color(tc) }, tcB: { value: new THREE.Color(lightOf(tc)) }, tcD: { value: new THREE.Color(wizDark(tc)) }, skinC: { value: new THREE.Color(skin) }, hairC: { value: new THREE.Color(hair) }, uHullRes: { value: new THREE.Vector2(1000, 700) }, uHullPx: { value: 2 }, uHullW: { value: HULL } };
      m.onBeforeRender = r => { r.getDrawingBufferSize(U.uHullRes.value); U.uHullPx.value = 1.5 * r.getPixelRatio(); };
      m.onBeforeCompile = sh => { Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float tcw; attribute float hullV; attribute float det; uniform vec3 tcA; uniform vec3 tcB; uniform vec3 tcD; uniform vec3 skinC; uniform vec3 hairC; uniform vec2 uHullRes; uniform float uHullPx, uHullW; varying float vHull; varying float vDet; varying vec3 vWPos; varying vec3 vWNrm; varying vec2 vDUv;')
          .replace('#include <color_vertex>', '#include <color_vertex>\nif (tcw > 0.5) vColor.rgb = tcw > 5.5 ? tcD : tcw > 4.5 ? tcA * 0.55 : tcw > 3.5 ? hairC : tcw > 2.5 ? skinC : tcw > 1.5 ? tcB : tcA;')
          .replace('#include <project_vertex>', `#include <project_vertex>
            vHull = hullV; vDet = det; vDUv = uv; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNrm = mat3(modelMatrix) * objectNormal;
            if (hullV > 0.5) {
              if (dot(objectNormal, objectNormal) > 1e-10) {
                vec2 sd = (projectionMatrix * vec4(normalize(normalMatrix * objectNormal), 0.0)).xy * uHullRes;
                vec2 n2 = sd / max(length(sd), 0.5 * projectionMatrix[1][1] * uHullRes.y);
                float pw = clamp(uHullW * projectionMatrix[1][1] * 0.5 * uHullRes.y / gl_Position.w, uHullPx, uHullPx * 2.2);
                gl_Position.xy += n2 * pw * 2.0 / uHullRes * gl_Position.w;
              }
              vec4 hb = projectionMatrix * vec4(mvPosition.xyz * (1.0 + ${HULL_BACK.toFixed(3)} / length(mvPosition.xyz)), 1.0);
              gl_Position.z = hb.z / hb.w * gl_Position.w;
            }`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vHull; varying float vDet; varying vec3 vWPos; varying vec3 vWNrm; varying vec2 vDUv; uniform vec3 tcA; uniform mediump sampler2DArray detailArr; uniform float detailScales[' + ND + ']; uniform float detailK;')
          .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vHull > 0.5 && gl_FrontFacing) discard;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            vec3 an = abs(normalize(vWNrm)); int di = int(max(vDet, 0.0) + 0.5); float arm = step(${ND}.0 - 0.5, vDet);
            vec2 duv = an.y > 0.85 ? vWPos.xz : vec2(an.x > an.z ? vWPos.z : vWPos.x, -vWPos.y);
            vec4 dl = texture(detailArr, vec3(mix(duv * detailScales[min(di, ${ND - 1})], vDUv * vec2(3.0, 1.0), arm), float(di)));
            vec3 worn = max(vec3(0.0), 1.0 - detailK * (1.0 - dl.rgb));
            diffuseColor.rgb = mix(diffuseColor.rgb * mix(vec3(1.0), worn, step(-0.5, vDet)), mix(diffuseColor.rgb, tcA, dl.a) * dl.rgb, arm);`); };
      m.customProgramCacheKey = () => 'rig-team';
      m.userData.tc = tint; m.userData.worn = true; tcSwaps.set(m, t => rigTeamMat(side, t)); rigTeamMats.set(k, m); }
    return m; };
  function rigAdd(B, mat, order, geo, bone, M){
    const k = mat.uuid + '|' + order; let b = B.get(k);
    if (!b) B.set(k, b = { mat, order, pos: [], nrm: [], uv: [], bone: [], idx: [] });
    const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, base = b.pos.length / 3, v = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i); if (M) v.applyMatrix4(M); b.pos.push(v.x, v.y, v.z);
      if (N) b.nrm.push(N.getX(i), N.getY(i), N.getZ(i)); else b.nrm.push(0, 1, 0);
      if (U) b.uv.push(U.getX(i), U.getY(i)); else b.uv.push(0, 0);
      b.bone.push(bone);
    }
    return { b, base };
  }
  function rigIndex(b, base, geo, start = 0, count){ // triangles of geo (or a group's range) into bucket b
    const I = geo.index, n = count != null ? count : (I ? I.count : geo.attributes.position.count);
    for (let i = start; i < start + n; i++) b.idx.push((I ? I.getX(i) : i) + base);
  }
  // A tube's rings as template geometry (ring-local: x along the tube, the circle in y/z).
  // STEP: every STEP-th ring only (a far unit's: half the rings along a limb, on the same bones)
  function ringGeo(r, RAD = RIG_RAD, STEP = 1){
    const pos = [], nrm = [], ring = [], idx = [], NR = RIG_SEG / STEP;
    for (let i = 0; i <= NR; i++) for (let j = 0; j <= RAD; j++) { const a = j / RAD * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(0, c * r, s * r); nrm.push(0, c, s); ring.push(i * STEP); }
    for (let i = 0; i < NR; i++) for (let j = 0; j < RAD; j++) { const a = i * (RAD + 1) + j, b = a + RAD + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1); }                            // wound outward (frame T, N, B right-handed)
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setIndex(idx);
    return { g, ring };
  }
  // Build a template from a full (non-light) frame.
  function rigTemplate(kind, t, female, opt, low = false){
    POLY = low ? POLY_LOW : 0.6; RIG_NOHULL = true; if (low) HEAD_RES = HEAD_RES_LOW; let g;
    try { g = animFrame(kind, t, female, opt); } finally { POLY = 1; RIG_NOHULL = false; HEAD_RES = HEAD_RES_FULL; }
    g.updateMatrixWorld(true);
    const parts = rigParts(g), B = new Map(), s = new THREE.Vector3(), inv = new THREE.Matrix4();
    let bone = 0; const fpBones = [], fpFold = [], fpSwing = [];
    for (const p of parts) {
      if (p.o.userData.fpHide) for (let i = 0; i < (p.tube ? RIG_SEG + 1 : 1); i++) fpBones.push(bone + i); // (a tube: all its ring bones)
      if (p.o.userData.fpSwing) for (let i = 0; i < (p.tube ? RIG_SEG + 1 : 1); i++) fpSwing.push(bone + i);
      if (p.tube && p.o.userData.fpForearm) fpFold.push({ bone, side: p.o.userData.fpSide || 1 });
      if (p.tube) { // rings: surface and a fatter outline ring, both on the ring bones
        for (const [r, m, ord] of [[p.tube.r, p.o.material || mat(p.tube.col), 2], [p.tube.r, hullUnionMat, 1]]) { // (the outline ring: pushed out on screen)
          const { g: rg, ring } = ringGeo(r, low ? RIG_RAD_LOW : RIG_RAD, low ? RIG_STEP_LOW : 1), { b, base } = rigAdd(B, m, ord, rg, 0, null);
          for (let i = 0; i < ring.length; i++) b.bone[base + i] = bone + ring[i];
          rigIndex(b, base, rg); rg.dispose();
        }
        bone += RIG_SEG + 1; continue;
      }
      const o = p.o, geo = o.geometry, mats = [].concat(o.material);
      if (Array.isArray(o.material) && geo.groups.length) for (const gr of geo.groups) { const { b, base } = rigAdd(B, mats[gr.materialIndex], 2, geo, bone, null); rigIndex(b, base, geo, gr.start, gr.count); }
      else { const { b, base } = rigAdd(B, mats[0], 2, geo, bone, null); rigIndex(b, base, geo); }
      // Its outline, made at the part's size in THIS pose: a part that stretches between samples (a pole, a
      // squashed blob) keeps the outline width of the template pose — fine for these small ranges.
      if (o.userData.hullGeo) { o.getWorldScale(s).set(Math.abs(s.x), Math.abs(s.y), Math.abs(s.z));
        const hg = hullGeometry(o.userData.hullGeo, s, o.userData.hullW || HULL, null, 'skinned');
        if (hg) { const { b, base } = rigAdd(B, hullUnionMat, 1, hg, bone, null); rigIndex(b, base, hg); hg.dispose(); } }
      for (const c of o.children) if (c.isLineSegments) { const { b, base } = rigAdd(B, c.material, 3, c.geometry, bone, null); b.lines = true; rigIndex(b, base, c.geometry); } // edge ink (posts), on the part's bone
      bone++;
    }
    // Plain-coloured parts (skin, cloth, leather, wood: no texture, no team colour, opaque) go in ONE mesh per side,
    // coloured per vertex — a unit is a handful of draws, not one per colour
    // (low: steel and gold join them too — their sheen is a pixel or two at that distance, and it saves a draw a unit)
    // (a mat() colour — plain or patterned, the owner's or not — or a soldier's armour: all one body)
    const hexOf = m => '#' + m.color.getHexString(), arm = m => m.userData.armor;
    const tcw = m => arm(m) ? 0 : hexOf(m) === HUMAN_COL.skin ? 3 : hexOf(m) === HUMAN_COL.hair ? 4 : !tcSwaps.has(m) ? 0 : hexOf(m) === VIL_TC ? 1 : hexOf(m) === lightOf(VIL_TC) ? 2 : hexOf(m) === hemOf(VIL_TC) ? 5 : hexOf(m) === wizDark(VIL_TC) ? 6 : 0;
    const detOf = m => arm(m) ? DETAIL_IDS.length + ARMOR_IDS.indexOf(arm(m).kind) : m.userData.detail ? DETAIL_IDS.indexOf(m.userData.detail) : -1;
    const plain = m => arm(m) ? true : (m.isMeshLambertMaterial || (low && m.isMeshPhongMaterial)) && !m.map && !m.transparent && (!tcSwaps.has(m) || tcw(m)) && !HULL_MATS.has(m) && (m.userData.plain || m.userData.detail); // (a mat() colour: fog is patched on at draw, on the merged one too)
    // (one-sided and two-sided parts together, drawn two-sided: a closed part's back faces are hidden behind its front)
    { const group = [...B.entries()].filter(([, b]) => !b.lines && b.order === 2 && plain(b.mat));
      const side = group.some(([, b]) => b.mat.side === THREE.DoubleSide) ? THREE.DoubleSide : THREE.FrontSide;
      if (group.length) {
      // (the outline shells first: the body's own triangles then paint over them)
      const m = { mat: rigTeamMat(THREE.DoubleSide, VIL_TC), order: 2, pos: [], nrm: [], uv: [], bone: [], idx: [], col: [], tcw: [], hull: [], det: [] };
      for (const [k, b] of [...B.entries()].filter(([, b]) => b.mat === hullUnionMat && !b.lines)) { const base = m.pos.length / 3;
        m.pos.push(...b.pos); m.nrm.push(...b.nrm); m.uv.push(...b.uv.map(() => 0)); m.bone.push(...b.bone);
        for (let i = 0; i < b.pos.length / 3; i++) { m.col.push(0, 0, 0); m.tcw.push(0); m.hull.push(1); m.det.push(-1); }
        for (const i of b.idx) m.idx.push(i + base); B.delete(k); }
      m.hullIdx = m.idx.length;
      for (const [k, b] of group) { const base = m.pos.length / 3, c = arm(b.mat) ? new THREE.Color(arm(b.mat).kind === 'chain' ? '#dde3ea' : arm(b.mat).metal) : b.mat.color, shine = b.mat.isMeshPhongMaterial ? 0.6 : 0;
        { const w = tcw(b.mat), d = detOf(b.mat); for (let i = 0; i < b.pos.length / 3; i++) { m.tcw.push(w); m.hull.push(0); m.det.push(d); } }
        m.pos.push(...b.pos); m.nrm.push(...b.nrm); m.uv.push(...(arm(b.mat) ? b.uv : b.uv.map(() => 0))); m.bone.push(...b.bone);   // (only armour reads its uv: elsewhere it would keep equal corners apart)
        // (a merged steel/gold part keeps its sheen as a baked glow on the faces turned up toward the overhead view)
        for (let i = 0; i < b.pos.length / 3; i++) { const up = shine * Math.max(0, b.nrm[i * 3 + 1]);
          m.col.push(c.r + (1 - c.r) * up, c.g + (1 - c.g) * up, c.b + (1 - c.b) * up); }
        for (const i of b.idx) m.idx.push(i + base); B.delete(k); }
      B.set('plain|' + side, m);
    } }
    const meshes = [];
    for (const b of B.values()) {
      const geo = new THREE.BufferGeometry(), n = b.pos.length / 3, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      if (b.col) geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      if (b.tcw) geo.setAttribute('tcw', new THREE.Float32BufferAttribute(b.tcw, 1));
      if (b.hull) geo.setAttribute('hullV', new THREE.Float32BufferAttribute(b.hull, 1));
      if (b.det) geo.setAttribute('det', new THREE.Float32BufferAttribute(b.det, 1));
      for (let i = 0; i < n; i++) { si[i * 4] = b.bone[i]; sw[i * 4] = 1; }
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2)); geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      geo.setIndex(b.idx); shareVerts(geo); geo.userData.rig = true;
      // (its shell and its body apart, for the rims drawn from them — selection, x-ray: views of the same buffers)
      if (b.hull && b.hullIdx) { const view = (a, c) => { const v = new THREE.BufferGeometry(); for (const k in geo.attributes) v.setAttribute(k, geo.attributes[k]); v.setIndex(geo.index); v.setDrawRange(a, c); return v; };
        geo.userData.views = { hull: view(0, b.hullIdx), body: view(b.hullIdx, b.idx.length - b.hullIdx) }; }
      meshes.push({ geo, mat: b.mat, order: b.order, lines: !!b.lines });
    }
    window.__pov3dLab.dispose(g);
    return { meshes, bones: bone, fpBones, fpFold, fpSwing, sig: rigSig(parts), verts: meshes.reduce((a, m) => a + m.geo.attributes.position.count, 0) };
  }
  // A pose sample: bone matrices at step `step` (light build; cached).
  function rigSample(tkey, kind, t, female, opt){
    let s = rigSamples.get(tkey);
    if (s) return s;
    if (performance.now() > rigSampleUntil) return null;                      // ≤1.5ms of sampling a frame (the rest wait: a unit keeps its last pose)
    frameParts.samp++;
   
    RIG_LIGHT = true; RIG_NOHULL = true; POLY = 0.6; let g;
    try { g = animFrame(kind, t, female, opt); } finally { RIG_LIGHT = false; RIG_NOHULL = false; POLY = 1; }
    const parts = rigParts(g); s = { sig: rigSig(parts), m: rigRead(g, parts) };
    window.__pov3dLab.dispose(g);
    rigSamples.set(tkey, s);
    if (rigSamples.size > 6000) { const it = rigSamples.keys(); for (let i = 0; i < 1000; i++) rigSamples.delete(it.next().value); } // tiny, but bounded
    return s;
  }
  function rigTemplateFor(base, sig, kind, t, female, opt, low = false){
    const k = base + '#' + sig + (low ? '#low' : ''); let T = rigTemplates.get(k);
    if (!T) { if (rigTemplateBudget <= 0) return null; rigTemplateBudget--; const tb = performance.now(); T = rigTemplate(kind, t, female, opt, low); frameParts.tpl = (frameParts.tpl || 0) + performance.now() - tb; if (T.sig !== sig) { console.warn('rig: layout moved', k, T.sig.length, sig.length); return null; } rigTemplates.set(k, T); }   // (parts unlike the sample's: never worn — every bone on the wrong part blows them up)
    return T;
  }
  // A unit's skinned instance of a template (shared geometry/materials, its own bones; team colour swapped).
  // bindMode 'detached': the default 'attached' re-inverts each mesh's own world matrix every frame, which cancels the unit's placement
  // The poses changed this frame go to the graphics chip together, before anything is drawn: a texture sent in the middle
  // of a pass makes the chip break it off and take it up again, once a person, in the shadows' pass and in the picture's.
  const posedNow = new Set(), posed = sk => { sk.dirty = true; posedNow.add(sk); };
  function sendPoses(){ for (const sk of posedNow) { if (!sk.boneTexture) sk.computeBoneTexture(); sk.update(); renderer.initTexture(sk.boneTexture); } posedNow.clear(); }
  function rigInstance(T, tc){
    // the bones are never moved (rigPose writes the bone matrices directly): every instance of a template shares one
    // set, and its inverses — a unit is then its meshes and a bone texture, not ~60 scene objects of its own
    // (…and every template of as many bones shares the one set too: a set a template was ~45MB of idle bones by a late game)
    let SB = rigBones.get(T.bones); if (!SB) { const bones = Array.from({ length: T.bones }, () => new THREE.Bone()); rigBones.set(T.bones, SB = { bones, inv: bones.map(() => new THREE.Matrix4()) }); }
    const sk = new THREE.Skeleton(SB.bones, SB.inv);
    sk.dirty = true; sk.update = function(){ if (this.dirty) { this.dirty = false; if (this.boneTexture) this.boneTexture.needsUpdate = true; } }; // the bone array is written directly (rigPose); sent before the passes (sendPoses)
    const root = new THREE.Group(), sw = m => tcSwaps.has(m) ? tcSwaps.get(m)(m.userData.worn ? tc : tc.split('~')[0]) : m, id = new THREE.Matrix4();
    root.userData.body = true;
    for (const m of T.meshes) { if (m.lines) continue; const sm = new THREE.SkinnedMesh(m.geo, tc !== VIL_TC ? sw(m.mat) : m.mat); sm.bindMode = 'detached'; sm.bind(sk, id); sm.renderOrder = m.order; sm.frustumCulled = false; sm.boundingSphere = rigSphere(); if (m.geo.userData.views) { sm.onBeforeRender = shellShadow; sm.onAfterRender = wholeAgain; } root.add(sm); }
    return { root, sk, T };
  }
  // Pose a unit record v (its rig lives in v.rig): kind at phase t (0..1), blended between samples.
  // The lower body (legs, feet, a mount) of a walk laid under another pose: the two part lists are aligned by type
  // (a hand or tool can sit elsewhere in one), and a matched part low in BOTH poses copies over — pairs of
  // [from bone, to bone, count], read once per pose pair.
  const legMaps = new Map();
  function legMap(key, ws, as, w, a, cav){
    let m = legMaps.get(key); if (m) return m;
    const off = sig => { const o = []; let b = 0; for (const c of sig) { o.push(b); b += c === 't' ? RIG_SEG + 1 : 1; } return o; };
    const wo = off(ws), ao = off(as), L = Array.from({ length: ws.length + 1 }, () => new Uint16Array(as.length + 1));
    for (let x = ws.length - 1; x >= 0; x--) for (let y = as.length - 1; y >= 0; y--) L[x][y] = ws[x] === as[y] ? L[x + 1][y + 1] + 1 : Math.max(L[x + 1][y], L[x][y + 1]);
    let H = 0; for (let k = 13; k < w.length; k += 16) H = Math.max(H, w[k]);
    const thr = H * (cav ? 0.6 : 0.46), top = (arr, b, n) => { let t = -Infinity; for (let k = 0; k < n; k++) t = Math.max(t, arr[(b + k) * 16 + 13]); return t; };
    m = [];
    for (let x = 0, y = 0; x < ws.length && y < as.length;) {
      if (ws[x] === as[y]) { const n = ws[x] === 't' ? RIG_SEG + 1 : 1; if (top(w, wo[x], n) < thr && top(a, ao[y], n) < thr) m.push(wo[x], ao[y], n); x++; y++; }
      else if (L[x + 1][y] >= L[x][y + 1]) x++; else y++;
    }
    legMaps.set(key, m); return m;
  }
  function rigPose(v, kind, t, female, opt, tc, steps = VIL_STEPS, fp = false, legs = null, lod = false){ // fp: seen through its own eyes — the head parts collapse; legs: {kind, t} the lower body plays instead; lod: may wear the light template far off
    tc = rigTint(tc, v.lookId);
    const base = vilKey(kind, 'x', female, opt), u = ((t % 1) + 1) % 1 * steps, s0 = Math.floor(u) % steps, s1 = (s0 + 1) % steps, f = u - Math.floor(u);
    // a fall plays once: its own step, always (a stand-in step from the frame's budget could hold it standing for good);
    // the looping poses share the frame's sampling time
    const once = kind === 'die', until = rigSampleUntil; if (once) rigSampleUntil = Infinity;
    let A = rigSample(base + '@' + s0, kind, s0 / steps, female, opt), Bs = A && (rigSample(base + '@' + s1, kind, s1 / steps, female, opt) || A);
    rigSampleUntil = until;
    // its step not sampled yet (a pose a crowd takes up at once — farmers to their plows — waits its turn): the nearest
    // step of the same pose that is, not the last pose (walking on without the plow)
    let sa = s0;   // (the step A is: its template is made from that step's frame — a pose's parts can come and go
    // between steps (a forager's berry), and a template from another step would put every bone on the wrong part)
    // (at the pose already: held a moment where it is — the nearest step may be one it has played, and it would jerk back)
    if (!A && v.rig && v.poseOf === base && (v.poseHeld = (v.poseHeld || 0) + 1) < 8) return true;
    if (!A) for (let d = 1; d <= steps >> 1 && !A; d++) { const p = (s0 + d) % steps, q = (s0 - d + steps) % steps;
      A = rigSamples.get(base + '@' + p); if (A) sa = p; else { A = rigSamples.get(base + '@' + q); if (A) sa = q; } }
    if (A && !Bs) Bs = A;
    // (none yet at all: its first is made past the frame's sampling time, FIRST_SAMPLES a frame — the pose shows at once)
    if (!A && firstSamples > 0) { firstSamples--; rigSampleUntil = Infinity; A = Bs = rigSample(base + '@' + s0, kind, s0 / steps, female, opt); rigSampleUntil = until; }
    if (!A) return !!v.rig;                                                     // keep the last pose until a sample of it is built
    if (lod && !fp) { const d2 = camD2(v.x, v.z) + camera.position.y ** 2;   // (hysteresis: no flicker at the edge)
      if (d2 > RIG_LOD_FAR * RIG_LOD_FAR) v.low = true; else if (d2 < RIG_LOD_NEAR * RIG_LOD_NEAR) v.low = false; }
    else v.low = false;
    const T = (v.low && rigTemplateFor(base, A.sig, kind, sa / steps, female, opt, true)) || rigTemplateFor(base, A.sig, kind, sa / steps, female, opt); // (the light one not built yet: the full one)
    if (!T) return !!v.rig;
    v.poseOf = base; v.poseHeld = 0;
    if (!v.rig || v.rig.T !== T || v.rig.tc !== tc) {
      // an action whose parts come and go (an arrow drawn, a tool fetched) flips between templates: each unit keeps the
      // few it has used and swaps, never rebuilding (a rebuild is new meshes, bones and x-ray twins — a crowd's worth a frame)
      const rigs = v.rigs || (v.rigs = new Map());
      if (v.rig) scene.remove(v.rig.root);
      let r = rigs.get(T); if (r && r.tc !== tc) { freeRig(r); rigs.delete(T); r = null; }
      if (!r) { const ti = performance.now(); r = takeRig(T, tc) || rigInstance(T, tc); frameParts.inst = (frameParts.inst || 0) + performance.now() - ti; r.tc = tc; rigs.set(T, r);
        if (rigs.size > RIG_KEEP) for (const [k, o] of rigs) if (o !== r) { freeRig(o); rigs.delete(k); break; } }   // (the oldest goes)
      else { rigs.delete(T); rigs.set(T, r); }                                              // (most recent last)
      v.rig = r; scene.add(r.root);
    }
    posed(v.rig.sk); const out = v.rig.sk.boneMatrices, a = A.m, b = Bs.sig === A.sig ? Bs.m : a;
    if (out.length >= a.length) for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] - a[i]) * f; // (three pads the array to its bone-texture size)
    v.posedFrame = frame;   // (the first-person swing adds onto THIS frame's pose only: kept bones already carry it)
    if (legs) { // the walk's lower body under this pose's upper body (legMap)
      const lb = vilKey(legs.kind, 'x', female, opt), lu = ((legs.t % 1) + 1) % 1 * steps, l0 = Math.floor(lu) % steps, l1 = (l0 + 1) % steps, lf = lu - Math.floor(lu);
      const LA = rigSample(lb + '@' + l0, legs.kind, l0 / steps, female, opt), LB = LA && (rigSample(lb + '@' + l1, legs.kind, l1 / steps, female, opt) || LA);
      if (LA && out.length >= a.length) {
        const w = LA.m, w2 = LB.sig === LA.sig ? LB.m : w, m = legMap(base + '|' + lb, LA.sig, A.sig, w, a, legs.kind === 'gallop');
        for (let q = 0; q < m.length; q += 3) for (let k = 0; k < m[q + 2] * 16; k++) out[m[q + 1] * 16 + k] = w[m[q] * 16 + k] + (w2[m[q] * 16 + k] - w[m[q] * 16 + k]) * lf;
      }
    }
    if (fp) { for (const bi of T.fpBones) out.fill(0, bi * 16, bi * 16 + 16);
      // The arm, shoulder to hand, as ONE smooth curve: from the hand back through the elbow's side to where the shoulder
      // sits for the lens (below, behind and out to its side — out of view). Every ring is laid square to the curve, so
      // the tube never kinks or shears, whatever the pose's own elbow does.
      const mid = RIG_SEG >> 1;
      _fpA = _fpA || { m: new THREE.Matrix4(), h: new THREE.Vector3(), e: new THREE.Vector3(), s: new THREE.Vector3(), p: new THREE.Vector3(), t: new THREE.Vector3(), n: new THREE.Vector3(), b: new THREE.Vector3() };
      const A = _fpA;
      for (const fold of T.fpFold) { const b0 = fold.bone != null ? fold.bone : fold, E = (b0 + mid) * 16, Hd = (b0 + RIG_SEG) * 16, R0 = b0 * 16;
        const k = Math.hypot(out[Hd], out[Hd + 1], out[Hd + 2]) || 1;                 // (the rings' own scale)
        A.h.set(out[Hd + 12], out[Hd + 13], out[Hd + 14]); A.e.set(out[E + 12], out[E + 13], out[E + 14]);
        A.s.set(out[R0 + 12] - FP_ARM * 0.4, out[R0 + 13] - FP_ARM * 0.75, out[R0 + 14] * 1.15);
        A.n.set(0, 0, 0);
        for (let i = 0; i <= RIG_SEG; i++) { const u = i / RIG_SEG, w = 1 - u;        // u: 0 at the shoulder, 1 at the hand
          A.p.copy(A.s).multiplyScalar(w * w).addScaledVector(A.e, 2 * u * w).addScaledVector(A.h, u * u);
          A.t.copy(A.e).sub(A.s).multiplyScalar(w).addScaledVector(A.b.copy(A.h).sub(A.e), u).normalize();
          if (!i) A.n.set(0, 1, 0).addScaledVector(A.t, -A.t.y); else A.n.addScaledVector(A.t, -A.n.dot(A.t));   // (carried along the curve: no twist)
          if (A.n.lengthSq() < 1e-8) A.n.set(0, 0, 1).addScaledVector(A.t, -A.t.z);
          A.n.normalize(); A.b.crossVectors(A.t, A.n);
          A.m.makeBasis(A.t.clone().multiplyScalar(k), A.n.clone().multiplyScalar(k), A.b.clone().multiplyScalar(k)).setPosition(A.p).toArray(out, (b0 + i) * 16); } }
      if (T.fpFold.length) {
        const hs = [0, 0, 0];
        v.fpHandL = null; v.fpHandR = null;
        for (let fi = 0; fi < T.fpFold.length; fi++) {
          const fold = T.fpFold[fi], b0 = fold.bone != null ? fold.bone : fold, side = fold.side != null ? fold.side : (fi === 0 ? -1 : 1);
          for (let k = 0; k < 3; k++) hs[k] += out[(b0 + RIG_SEG) * 16 + 12 + k];
          const pt = [out[(b0 + RIG_SEG) * 16 + 12], out[(b0 + RIG_SEG) * 16 + 13], out[(b0 + RIG_SEG) * 16 + 14]];
          if (side < 0) v.fpHandL = pt; else v.fpHandR = pt;
        }
        v.fpHands = hs.map(x => x / T.fpFold.length);
      } else {
        v.fpHands = null; v.fpHandL = null; v.fpHandR = null;
      } }
    v.obj = v.rig.root;
    return true;
  }
  // the lab's: a pose played the way the map plays it (sampled steps, blended bones). v: what the caller keeps between frames
  window.__povRigLab = (kind, t, opt, tc = VIL_TC, female = false, legs = null, v = {}) => { const sc0 = scene; rigSampleUntil = Infinity; rigTemplateBudget = 9; scene = { add(){}, remove(){} };
    try { rigPose(v, kind, t, female, opt || {}, tc, kind === 'die' ? DIE_LAB.life / 50 : VIL_STEPS, false, legs); } finally { scene = sc0; } return v.rig && v.rig.root; };
  const RIG_KEEP = 6; // rigs a unit keeps to swap between (rigPose)
  // (three's sort asks each skinned mesh for a bounding sphere, worked out by posing every vertex on the CPU — ~1 ms a new
  // unit, a freeze an army: a rig is given one outright, about its middle, reaching past any pose)
  let _rigSphere = null; const rigSphere = () => _rigSphere || (_rigSphere = new THREE.Sphere(new THREE.Vector3(0, 0.6, 0), 2));
  const rigBones = new Map();   // bone count → { bones, inv }: the stand-in bones a Skeleton asks for, never moved (rigInstance)
  // A rig let go (its unit out of view, a pose's spare) is KEPT by template and colour and the next unit needing one takes
  // it: a pan re-made every villager coming back into view — new skinned meshes, bones, a bone texture each. (A faded one,
  // a dying unit's, has its own see-through materials: freed.)
  const rigPool = new Map(), RIG_POOL_PER = 8;
  function freeRig(r){ scene.remove(r.root);
    let faded = false; r.root.traverse(o => { if (o.userData.fadeOwn) faded = true; });
    let m = rigPool.get(r.T); if (!m) rigPool.set(r.T, m = new Map()); const own = r.tc.split('~')[0]; let L = m.get(own); if (!L) m.set(own, L = []);
    if (!faded && L.length < RIG_POOL_PER) { L.push(r); return; }
    disposeRig(r); }
  function disposeRig(r){ posedNow.delete(r.sk); disposeFaded(r.root); if (r.sk.boneTexture) r.sk.boneTexture.dispose(); }
  // (kept by team colour: the next wearer's skin and hair are put on as it's taken)
  function takeRig(T, tc){ const m = rigPool.get(T), L = m && m.get(tc.split('~')[0]), r = L && L.length ? L.pop() : null; if (!r) return null; r.root.visible = true;
    if (r.tc !== tc) for (const o of r.root.children) if (o.material && o.material.userData.worn) o.material = rigTeamMat(o.material.side, tc);   // (not by tcSwaps: it may wear the one shaded whole)
    return r; }
  function dropRig(v){ if (!v.rig) return; if (v.rigs) { for (const r of v.rigs.values()) freeRig(r); v.rigs = null; } else freeRig(v.rig); v.rig = null; v.obj = null; }
  const dropVillager = v => { if (v.crews) { v.crews.forEach(dropVillager); v.crews = null; } if (v.net) { scene.remove(v.net); v.net.traverse(o => { if (o.geometry && o.geometry.userData.own) o.geometry.dispose(); }); v.net = null; }   // (only its own: the fish's shapes are shared)   // (a fishing ship's: boatCrew)
    if (v.rig) { dropRig(v); return; } if (v.obj) scene.remove(v.obj); if (v.steps) { for (const k of [...v.steps.keys()]) dropStep(v.steps, k); v.steps = null; } };
  // Frame interpolation (viewer-only). The sim ticks inside the frame loop, so
  // ticks land in bursts on frame boundaries (at 40 ticks/s on a 60Hz screen:
  // gaps of 34, 16, 34, 16ms…). A render clock (rTick, in ticks) runs steadily
  // at the measured average tick rate, about a tick behind the sim, eased back
  // if it drifts; every unit keeps its last few tick positions and is drawn at
  // rTick between them. aTick is the animation clock on the same footing.
  // Paused or stalled, the clock stops; it never runs back (a swing going backwards reads as a blow landed, every frame).
  let aTick = 0, rTick = -1, tickRate = TPS * 2 / 1000, rateTick = -1, rateAt = 0, lastClock = 0;
  // Effects (dust, chips, smoke, debris, fire) age on GAME time, as the 2D particles do — sim events spawn them, so on a
  // wall clock a faster game piled them up. In seconds at the 2x speed they were tuned at; 0 while paused.
  let fxDt = 0;
  const tickPos = new Map();
  function clockFrame(now){
    const r0 = rTick; let cut = false;
    if (rateTick < 0 || tick < rateTick || tick - rateTick > 200) { cut = true; rateTick = tick; rateAt = now; rTick = tick - 1; }
    else if (now - rateAt > 250) { const r = (tick - rateTick) / (now - rateAt); tickRate = tickRate * 0.6 + r * 0.4; rateTick = tick; rateAt = now; } // ticks per ms, over ¼s windows
    const dt = lastClock ? Math.min(100, now - lastClock) : 0; lastClock = now;
    rTick += dt * tickRate;
    const target = tick - 1;                                                  // a tick behind: the next position is always known
    rTick += (target - rTick) * Math.min(1, dt / 400);                         // eased back toward it (no pops)
    rTick = Math.max(cut ? -Infinity : Math.min(r0, tick), tick - 2.5, Math.min(tick, rTick));
    aTick = rTick * (30 / TPS);
    fxDt = r0 < 0 ? 0 : Math.min(1, Math.max(0, rTick - r0) / (TPS * 2));
  }
  function posOf(e){ // [x, z] world (tile centre) at the render clock
    let h = tickPos.get(e.id);
    if (!h) tickPos.set(e.id, h = []);
    // (thrown: on its way there — thrownOffset, js/core.js — its history begun again where it comes down)
    { const o = thrownOffset(e); if (o) { h.length = 0; h.push([tick, e.x, e.y]); return [e.x + o[0] + 0.5, e.y + o[1] + 0.5]; } }
    const last = h[h.length - 1];
    if (!last || last[0] !== tick) {
      if (last && (e.x - last[1]) ** 2 + (e.y - last[2]) ** 2 > 4) h.length = 0;   // a real teleport: no blend across it
      h.push([tick, e.x, e.y]); if (h.length > 6) h.shift();
    }
    let x = h[0][1], y = h[0][2];
    for (let i = h.length - 1; i > 0; i--) { const a = h[i - 1], b = h[i];
      if (rTick >= a[0]) { const f = Math.min(1, (rTick - a[0]) / Math.max(1, b[0] - a[0])); x = a[1] + (b[1] - a[1]) * f; y = a[2] + (b[2] - a[2]) * f; break; } }
    if (rTick >= h[h.length - 1][0]) { x = h[h.length - 1][1]; y = h[h.length - 1][2]; }
    return [x + 0.5, y + 0.5];
  }
  let lastUnitsAt = 0;
  // Rigs can't be frustum-culled by three (their bones move the mesh off its bind-pose bounds: frustumCulled is off),
  // so every one in range was drawn, even behind the camera — about half a crowd behind a unit or in first person.
  // A sphere round each (a rider or a ram with room to spare) against the view, just before drawing; the
  // first-person viewmodel always stays.
  let _fr = null, _pm = null, _sp = null, _bsp = null;
  // The view's frustum, this frame's (the rigs' culling, the x-ray's): is a unit standing at (x, z) in it?
  function viewFrustum(){
    if (!_fr) { _fr = new THREE.Frustum(); _pm = new THREE.Matrix4(); _sp = new THREE.Sphere(new THREE.Vector3(), 1.6); _bsp = new THREE.Sphere(new THREE.Vector3(), 4.5); }
    setSight(_fr, _pm);
  }
  // (a building's: its middle, and room for the tallest and the widest)
  const inViewBox = rec => { const e = entitiesById.get(rec.obj.userData.bid); if (!e) return true; const c = centerOf(e); _bsp.center.set(c.x, 1, c.y); return sees(_fr, _bsp); };
  const inView = (x, z, y = 0) => { _sp.center.set(x, y + 0.6, z); return sees(_fr, _sp); };
  function cullRigs(){
    viewFrustum();
    for (const v of villagers.values()) { if (!v.rig) continue; const r = v.rig.root;
      if (r.userData.vm) { r.visible = true; continue; }
      r.visible = inView(v.x, v.z); }
    // (…and the people who stand for no unit — a yard's, a roof's, the fallen: hidden for this picture, their own visibility kept)
    const own = new Set(); for (const v of villagers.values()) if (v.rig) own.add(v.rig.root);
    for (const o of scene.children) if (o.userData.body && o.visible && !own.has(o) && !o.userData.vm && !inView(o.position.x, o.position.z, o.position.y)) { o.visible = false; aside.push(o); }
  }
  const aside = [];
  const _uFr = {}, drawnUnits = new Set();   // (drawnUnits: this frame's modelled units — the overlay's HP bars follow them)
  // An animal's model is costly to make (modelled, outlined, baked: the dragon a frame's worth), and every animal
  // leaving the camera's range and coming back — all through a pan — was made again. So a model let go is KEPT, hidden,
  // by its kind, and the next animal of that kind takes it; a match's start makes the dragon's ahead of time
  // (prewarmDragon). (Never one that died: a death pose stays in its parts.) A model is the same for every owner — a
  // sheep's owner shows only in its band, recoloured in place (animalTint): keyed by colour, a herd changing hands was
  // all rebuilt, a dragon taken for a ride rebuilt for nothing.
  const keptModels = new Map(), KEPT_PER_KEY = 24;
  function animalTint(model, utype, tc){
    if (utype !== 'sheep') return; const b = namedPart(model, 'band'); if (!b) return;
    const m = mat(tc === teamColor(GAIA_TEAM) ? SHEEP_WHITE : tc); if (b.material === m) return;
    b.material = m; for (const c of b.children) if (c.name === 'curl') c.material = m; }
  const keptTake = key => { const L = keptModels.get(key); return L && L.length ? L.pop() : null; };
  function animalBuild(utype, tc){ const g = animalModel(utype, tc); addHulls(g, true); bakeRigid(g, utype === 'sheep' ? SHEEP_LOOSE : null); scene.add(g); return g; }
  function dropAnimal(a){
    if (a.obj) quenchDragonFire(a.obj);
    // (a carcass keeps for another carcass only: its pose is re-laid each frame from its age and what's left — deathPose, harvestPose)
    const k = a.deadAt ? (a.key === 'sheep' ? 'sheep:dead' : null) : a.key;
    if (a.obj && k) { const L = keptModels.get(k) || []; if (L.length < (k === 'dragon' ? 1 : KEPT_PER_KEY)) { a.obj.visible = false; L.push(a.obj); keptModels.set(k, L); return; } }
    dropSolid(a);
  }
  function prewarmDragon(){
    if (!entities.some(e => e.utype === 'dragon')) return;
    if ((keptModels.get('dragon') || []).length || [...animals.values()].some(a => a.key === 'dragon')) return;
    const g = animalBuild('dragon', teamColor(GAIA_TEAM)); g.visible = false; keptModels.set('dragon', [g]);
    warmCompile(g).catch(() => {});
  }
  // The Sea Dragon (js/render-seadragon.js owns its pose and shape — SEADRAGON.pose, SEADRAGON.build — and draws its 2D
  // twin): one live mesh (liveBody), laid again every frame from those parts.
  // Parts come as [x, y, h] in the sea dragon's own units about its head — here x, h, y (a mirror: triangles are wound the
  // other way). What lies under the sea, the sea hides.
  const seadragons = new Map(); let seadragonShadowMat = null;
  function seadragonModel(){
    const L = liveBody(6000, true), { add, cross, dot, norm, colOf, v, tri, tube, slab, geo, body, hull, P, I, bp } = L, MAXV = 6000;
    const g = new THREE.Group();
    // Its shadow: its own shape thrown flat on the ground along the light (SHADOW_CAST, the buildings' — so far over for
    // each unit of height), from what of it is out of the sea (SI: those triangles). Darkens once, with the other shadows.
    const SI = new Uint16Array(MAXV * 6), sgeo = own(new THREE.BufferGeometry()), si = new THREE.BufferAttribute(SI, 1); si.setUsage(THREE.DynamicDrawUsage);
    sgeo.setAttribute('position', bp); sgeo.setIndex(si);
    seadragonShadowMat = seadragonShadowMat || new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: SHADOW, depthWrite: false, side: THREE.DoubleSide,
      stencilWrite: true, stencilRef: 4, stencilFuncMask: 4, stencilWriteMask: 4, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
    const cast = new THREE.Mesh(sgeo, seadragonShadowMat); cast.matrixAutoUpdate = false; cast.raycast = () => {};   // (a click on its shadow is not a click on it)
    cast.matrix.set(1, SHADOW_CAST[0], 0, 0,  0, 0, 0, 0.01,  0, SHADOW_CAST[1], 1, 0,  0, 0, 0, 1);
    cast.frustumCulled = false; g.add(body, hull, cast); g.scale.setScalar(SEADRAGON_SIZE);
    const K = SEADRAGON.COL;
    const cord = (col, pts, w0, w1) => { const n = pts.length - 1; let pn = [0, 0, 1];
      tube(pts.map((c, i) => { const t = norm(add(pts[Math.max(0, i - 1)], pts[Math.min(n, i + 1)], -1)); let u = add(pn, t, -dot(pn, t)); if (Math.hypot(u[0], u[1], u[2]) < 0.2) u = add([1, 0, 0], t, -t[0]); u = norm(u); pn = u;
        const r = (w0 + (w1 - w0) * i / n) / 64; return { c, t, n: u, z: cross(t, u), ry: r, rz: r, arc: 0 }; }), 5, col); };
    // What lies under the sea shows through it as a dark shape on the water (the 2D map's: shallow and deep, draw in
    // js/render-seadragon.js) — a flat band under each stretch of it that is under. Depth written: a coil over a coil
    // darkens the sea once.
    const UN = [0, 1, 2].map(d => { const A = new Float32Array(1200 * 3), ug = own(new THREE.BufferGeometry()), ub = new THREE.BufferAttribute(A, 3); ub.setUsage(THREE.DynamicDrawUsage); ug.setAttribute('position', ub);
      const um = new THREE.Mesh(ug, new THREE.MeshBasicMaterial({ color: d === 2 ? '#ffffff' : 'rgb(9,36,78)', transparent: true, opacity: d === 2 ? 0.9 : d ? 0.14 : 0.3, side: THREE.DoubleSide, depthFunc: THREE.LessDepth }));
      um.frustumCulled = false; g.add(um); return { A, ug, ub, n: 0, y: d === 2 ? 0.022 : d ? 0.012 : 0.016 }; });
    const underBand = st => { for (let i = 0; i < st.length - 1; i++) { const A = st[i], B = st[i + 1], cz = (A.c[2] + B.c[2]) / 2, r = (A.ry + B.ry) / 2; if (!(cz - r < 0 && cz > -2)) continue;
      const U = UN[cz > -0.75 ? 0 : 1]; if (U.n + 18 > U.A.length) continue;
      const side = (q, k) => { const l = Math.hypot(q.z[0], q.z[1]) || 1; return [q.c[0] + q.z[0] / l * q.rz * k, U.y, q.c[1] + q.z[1] / l * q.rz * k]; }, a0 = side(A, 1), a1 = side(A, -1), b0 = side(B, 1), b1 = side(B, -1);
      for (const q of [a0, b0, a1, a1, b0, b1]) { U.A[U.n++] = q[0]; U.A[U.n++] = q[1]; U.A[U.n++] = q[2]; } }
      // (where it cuts the sea: a white line of broken water along each side of it — the 2D map's waterline stroke)
      const F = UN[2], FW = 0.075, hw = q => Math.abs(q.c[2]) < q.ry ? q.rz * Math.sqrt(1 - (q.c[2] / q.ry) ** 2) : -1;
      for (let i = 0; i < st.length - 1; i++) { const A = st[i], B = st[i + 1], wa = hw(A), wb = hw(B); if ((wa < 0 && wb < 0) || F.n + 36 > F.A.length) continue;
        const at = (q, w, k, o) => { const l = Math.hypot(q.z[0], q.z[1]) || 1, d = w < 0 ? 0 : w + o; return [q.c[0] + q.z[0] / l * d * k, F.y, q.c[1] + q.z[1] / l * d * k]; };
        for (const k of [1, -1]) { const a0 = at(A, wa, k, 0), a1 = at(A, wa, k, FW), b0 = at(B, wb, k, 0), b1 = at(B, wb, k, FW);
          for (const q of [a0, b0, a1, a1, b0, b1]) { F.A[F.n++] = q[0]; F.A[F.n++] = q[1]; F.A[F.n++] = q[2]; } } } };
    const V = {
      skin: st => { tube(st, 10, K.body, K.belly); underBand(st); },
      flat: (col, pts) => slab(col, pts),
      // (a spike: a four-sided point on the back)
      spike: (col, a, b, apex, z, w) => { const c = colOf(col), m = add(add(a, b), [0, 0, 0]).map(x => x / 2), ring = [a, add(m, z, w), b, add(m, z, -w)], ax = add(apex, m, -1);
        const flip = dot(cross(add(ring[0], m, -1), add(ring[1], m, -1)), ax) < 0, ids = ring.map(p => v(p, norm(add(p, m, -1)), c)), top = v(apex, norm(ax), c);
        for (let i = 0; i < 4; i++) { const p = ids[i], q = ids[(i + 1) % 4]; if (flip) tri(q, p, top); else tri(p, q, top); } },
      cord,
      // (the eye: a thin dark rim of its own skin's shade under it, a fine brow — no ink outline)
      eye: (ec, ne, ax, ay, sd, blink) => { const ring = (ra, rb, up) => Array.from({ length: 10 }, (_, k) => add(add(add(ec, ax, Math.cos(k / 10 * Math.PI * 2) * ra), ay, Math.sin(k / 10 * Math.PI * 2) * rb), ne, up));
        L.bare = true;
        if (blink) slab(K.dark, ring(0.1, 0.016, 0.006), 0.01);
        else { slab(K.dark, ring(0.112, 0.087, -0.004), 0.014); slab(K.eye, ring(0.095, 0.07, 0.004), 0.016); slab(K.ink, ring(0.026, 0.058, 0.022), 0.006);
          cord(K.dark, [[-0.13, -0.07], [0.02, -0.1], [0.14, -0.035]].map(([x, y]) => add(add(add(ec, ax, x), ay, sd * y), ne, 0.012)), 1.3, 1.3); }
        L.bare = false; },
      jet: pts => { if (pts.length > 2) { const n = pts.length - 1; let pn = [0, 0, 1];
        tube(pts.map((c, i) => { const t = norm(add(pts[Math.max(0, i - 1)], pts[Math.min(n, i + 1)], -1)); let u = add(pn, t, -dot(pn, t)); u = norm(u); pn = u; const r = (6 + 9 * Math.min(1, i / 9)) / 64; return { c, t, n: u, z: cross(t, u), ry: r, rz: r, arc: 0 }; }), 6, '#cfeaff'); } },
    };
    g.userData.body = body; g.userData.hull = hull;
    g.userData.lay = (e, a) => { L.start(); for (const U of UN) U.n = 0; SEADRAGON.build(e, a, V, a.dt); for (const U of UN) { U.ug.setDrawRange(0, U.n / 3); U.ub.needsUpdate = true; } L.done(); const ni = L.ni;
      { let ns = 0; for (let t = 0; t < ni; t += 3) if (P[I[t] * 3 + 1] > 0.05 && P[I[t + 1] * 3 + 1] > 0.05 && P[I[t + 2] * 3 + 1] > 0.05) { SI[ns++] = I[t]; SI[ns++] = I[t + 1]; SI[ns++] = I[t + 2]; } sgeo.setDrawRange(0, ns); si.needsUpdate = true; } };
    return g;
  }
  // In the labs and the icon studio (LAB.poseAnimal): one stand-in sea dragon, its head held at the model's origin — asleep,
  // waking, swimming a circle, blowing its jet; 'portrait': head and neck stood out of the sea, the rest left out.
  // (it stands at its own spot, as the map's: updateSeaDragon3D)
  function seadragonLab(g, action, t){ seadragonLabPose(g, action, t); const e = g.userData.lab.e; if (action !== 'portrait') g.position.set(e.x + 0.5, 0, e.y + 0.5); }
  function seadragonLabPose(g, action, t){
    const L = g.userData.lab || (g.userData.lab = { e: { id: -7, x: 0, y: 0, awake: false, faceAng: 0, jet: 0, jetX: 0, jetY: 0 } }), e = L.e;
    if (L.action !== action) { L.action = action; seadragon2D.delete(e.id); e.x = e.y = 0; e.faceAng = 0; e.jet = 0; L.th = 0; L.last = artNow(); }
    if (action === 'portrait') {
      g.userData.lay(e, SEADRAGON.stand(e)); seadragon2D.delete(e.id); L.action = null;
      // (whatever reaches under the water goes, whole triangles; its points drawn in to the head, out of the framing)
      const P = g.children[0].geometry.attributes.position;
      for (const m of g.children) { const I = m.geometry.index, n = m.geometry.drawRange.count; if (!I) { m.visible = false; continue; }   // (the sea's marks on it: none in a portrait)
        for (let i = 0; i < n; i += 3) if (P.getY(I.getX(i)) < 0 || P.getY(I.getX(i + 1)) < 0 || P.getY(I.getX(i + 2)) < 0) I.setXYZ(i, 0, 0, 0); }
      for (let i = 0; i < P.count; i++) if (P.getY(i) <= 0) P.setXYZ(i, P.getX(0), Math.max(0.5, P.getY(0)), P.getZ(0));
      return; }
    const now = artNow(), dt = Math.min(0.1, (now - L.last) / 1000); L.last = now;
    e.awake = action === 'wake' ? t > 0.2 && t < 0.8 : action !== 'sleep';
    if (action === 'swim') { const R = 5; L.th += 2 / R * dt; e.x = R * Math.cos(L.th) - R; e.y = R * Math.sin(L.th); e.faceAng = L.th + Math.PI / 2; }
    if (action === 'leap' || action === 'attack') { SEADRAGON.labLeap(e, t, 0, 0, 0, action === 'attack'); g.userData.lay(e, SEADRAGON.pose(e, e.x, e.y, now)); return; } e.leap = 0;
    // (its jet, then a rest, on a loop)
    e.jet = action === 'jet' && t < 0.62 ? Math.max(1, Math.round(SEADRAGON_JET * (1 - t / 0.62))) : 0; e.jetX = e.x + 2.7; e.jetY = e.y + 0.9; e.__prey = null;
    g.userData.lay(e, SEADRAGON.pose(e, e.x, e.y, now));
  }
  // Rings spreading on the sea where its water lands (render-seadragon drawSeaRings: the same list, the same growth and fade)
  const ringPool = []; let seaRingGeo = null;
  function updateSeaRings(){
    const L = SEADRAGON.seaRings, now = artNow(); let n = 0;
    for (let i = L.length - 1; i >= 0; i--) { const o = L[i], age = (now - o.t) / 1000; if (age > 1.1 || age < 0) { L.splice(i, 1); continue; }
      let m = ringPool[n++]; if (!m) { seaRingGeo = seaRingGeo || new THREE.RingGeometry(0.94, 1, 40).rotateX(-Math.PI / 2);
        ringPool.push(m = new THREE.Mesh(seaRingGeo, noHill(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false })))); m.frustumCulled = false; scene.add(m); }
      const r = (0.3 + 1.7 * age) * Math.SQRT1_2 * (o.k || 1); m.visible = true; m.position.set(o.x + 0.5, 0.03, o.y + 0.5); m.scale.set(r, 1, r); m.material.opacity = 0.7 * (1 - age / 1.1); }
    for (let i = n; i < ringPool.length; i++) ringPool[i].visible = false;
  }
  function updateSeaDragon3D(e){
    let r = seadragons.get(e.id); if (!r) { seadragons.set(e.id, r = { obj: seadragonModel() }); scene.add(r.obj); }
    const [tx, tz] = posOf(e); r.obj.position.set(tx, 0, tz); r.obj.visible = true;
    r.obj.userData.lay(e, SEADRAGON.pose(e, tx - 0.5, tz - 0.5));
  }
  // The scenario editor's pointer (editorHover, editor.js): the tile a click would take.
  let editTile = null;
  function updateEditorHover(){
    const p = world && window.__editorHover && hoverXY ? pick(hoverXY.x, hoverXY.y) : null; let editHover = null; window.__pick3D = p;
    try { editHover = p && p.tile ? window.__editorHover() : null; } finally { window.__pick3D = null; }
    if (editTile) editTile.visible = !!editHover; if (!editHover) return;
    if (!editTile) { editTile = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false })); editTile.renderOrder = 4; scene.add(editTile); }
    editTile.visible = true; editTile.material.color.set(editHover.color); editTile.position.set(editHover.tile.x + 0.5, 0.02, editHover.tile.y + 0.5);
  }
  function updateUnits(){
    updateEditorHover();
    const now = artNow(), dtF = lastUnitsAt ? Math.min(0.25, Math.max(0, now - lastUnitsAt) / 1000) : 0;   // (the art's clock: units animate with the sim)
    lastUnitsAt = now;
    const near = [];
    for (const e of entities) {
      if (e.type !== 'unit') continue;
      if (e.id === followId && eyeView() && !isNavalUnit(e) && !(RIG_UNITS(e.utype) && (e.utype === 'villager' || MIL3D.has(e.utype)))) { // seen through its eyes: a rigged person shows its arms and tool (fp); a boat stays — he stands in it (boatCrew hides him); anything else (an animal too) nothing
        const a = animals.get(e.id);                                            // (HIDDEN, not just left un-updated: a sheep's own body sat
        if (a) a.obj.visible = false;                                           // over the camera, bobbing with every step)
        continue;
      }
      const d2 = atD2(e.x + 0.5, e.y + 0.5);
      if (!inLand(e.x + 0.5, e.y + 0.5, 2) || !unitVisible(e)) continue; // (nothing near the camera is hidden: a tree or unit in the way blocks the view, as it would)
      near.push({ e, d2, k: world ? camD2(e.x + 0.5, e.y + 0.5) : d2 }); // the world view keeps those nearest the camera
    }
    for (const { e } of trebShades()) { if (inLand(e.x + 0.5, e.y + 0.5, 2)) near.push({ e, d2: atD2(e.x + 0.5, e.y + 0.5), k: 0 }); }
    // The world view's budget goes to units the camera can SEE: in a big battle the RANGE circle held hundreds beside and
    // behind the view, and those nearest the camera took every slot while units on screen got no model (only their HP bar).
    if (world) { _uFr.fr = _uFr.fr || new THREE.Frustum(); _uFr.m = _uFr.m || new THREE.Matrix4(); _uFr.s = _uFr.s || new THREE.Sphere(new THREE.Vector3(), 2);
      setSight(_uFr.fr, _uFr.m);
      for (const n of near) { _uFr.s.center.set(n.e.x + 0.5, 0.4, n.e.y + 0.5); _uFr.s.radius = n.e.utype === 'dragon' || n.e.utype === 'seadragon' ? 8 : 2; if (!sees(_uFr.fr, _uFr.s)) { n.k += 1e6; n.off = true; } } }   // (off screen: after every on-screen one)
    near.sort((a, b) => a.k - b.k || a.e.id - b.e.id);
    const used = drawnUnits; used.clear();
    const SU = feat.shadowU; SU.n = 0;
    const WP = wheatPushers.value; let wn = 0;
    for (const { e } of near) { if (wn >= 8) break; const a = animals.get(e.id) || villagers.get(e.id); WP[wn++].set(a ? a.x : e.x + 0.5, a ? a.z : e.y + 0.5, 1, 0.32); }
    for (const b of bladePush) { if (wn >= WHEAT_PUSH) break; WP[wn++].set(b[0], b[1], 0.7, 0.14); }       // scythe blades (last frame's): the stalks part ahead of the edge
    for (; wn < WHEAT_PUSH; wn++) WP[wn].set(1e6, 1e6, 0, 0.32);
    // (a barracks' yard spearmen: a unit's shadow under each, where his tile is in sight — yardCrews3D)
    for (const c of yardCrews.values()) for (const f of c.figs) { if (f.out || f.kind === 'die') continue; const fy = fog[Math.floor(f.z)];
      if (window.fogDisabled || (fy && fy[Math.floor(f.x)] === 2)) put('shadowU', f.x, 0.007, f.z, 0.4, 1, 0.4); }
    bladePush.length = 0;
    const shown = near.findIndex(n => n.off);   // (all in the picture have a model — one left out would blink as the order shifts; those beside it only fill up the rest)
    for (const { e, d2, off } of near.slice(0, !world ? MAX_UNITS : Math.max(MAX_UNITS_WORLD, Math.min(MAX_UNITS_SEEN, shown < 0 ? near.length : shown)))) {
      used.add(e.id); const su0 = SU.n;
      // (posed on its turn, moved every frame — by how far its true spot has gone; a boat every frame: its foam, crew and net are laid with it)
      const was = animals.get(e.id) || villagers.get(e.id), at = posOf(e);
      const held = was && was.obj && was.obj.visible && was.hx !== undefined && e.id !== followId && !isNavalUnit(e) && !myTurn(e.id, poseEvery(at, off));
      const dt = held ? 0 : dtF + ((was && was.skipped) || 0);
      if (held) { was.skipped = (was.skipped || 0) + dtF; was.obj.position.x += at[0] - was.hx; was.obj.position.z += at[1] - was.hz; }
      else if (was) { was.skipped = 0; was.blades = null; }
      if (was) { was.hx = at[0]; was.hz = at[1]; }
      if (e.utype === 'seadragon') { updateSeaDragon3D(e); continue; }
      if (e.utype !== 'sheep_carcass' && !e.__shade) { // a soft contact shadow under every standing unit
        const r = e.utype === 'bear' ? 0.42 : e.utype === 'sheep' ? 0.3 : isMountedUnit(e.utype) || e.utype === 'ram' || e.utype === 'tradecart' || e.utype === 'fishingship' ? 0.4 : e.utype === 'ferry' ? 0.5 : e.utype === 'barge' ? 0.7 : e.utype === 'trebuchet' ? 0.6 * TREB_K / 1.5 : 0.2;
        const a = was, sx = held ? a.obj.position.x : a ? a.x : e.x + 0.5, sz = held ? a.obj.position.z : a ? a.z : e.y + 0.5;
        const bs = e.utype === 'dragon' ? null : bodyShadow(e), cs = unitShadowCast(e);   // (a long body: the 2D's oval, along its heading over the whole of it; a hull's thrown along the light)
        if (bs) { const h = isNavalUnit(e) && a ? -a.yaw : worldFacing(e); put('shadowU',   // (a boat: along its hull as drawn — broadside to its school, fishing)
           sx + Math.cos(h) * bs.fwd + cs[0], 0.007, sz + Math.sin(h) * bs.fwd + cs[1], 2 * bs.len, 1, 2 * bs.wid, -h); }
        else if (e.utype === 'dragon') put('shadowU', sx, 0.007, sz, 2 * UNIT_SHADOW.dragon.len, 1, 2 * UNIT_SHADOW.dragon.wid, -worldFacing(e)); // (2D's oval, along its heading)
        else put('shadowU', sx, 0.007, sz, 2 * r, 1, 2 * r);
      }
      if (held) continue;
      if (ANIMAL_MODELS[e.utype]) { // 3D, posed live from its state
        const dead = e.utype === 'sheep_carcass', kind = dead ? 'sheep' : e.utype; // a carcass keeps its sheep, toppled
        const key = kind, [tx, tz] = posOf(e);
        let a = animals.get(e.id);
        const ty = dead && a ? a.yaw : -worldFacing(e); // the fallen keep the heading they died with
        // a rebuild (its colour changed: a slain sheep's tuft goes to nobody's white) keeps its life — else a sheep seen
        // alive came back already lying, its fall skipped
        let life = null; if (a && a.key !== key) { life = { alive: a.alive, deadAt: a.deadAt }; dropAnimal(a); a = null; }
        if (!a) { const g = (dead && keptTake('sheep:dead')) || keptTake(key) || animalBuild(e.utype, teamColor(e.team)); g.visible = true; animals.set(e.id, a = { obj: g, key, x: tx, z: tz, yaw: ty, phase: 0, gait: 0, graze: 0, ...life }); }
        animalTint(a.obj, kind, teamColor(e.team));
        // Glide between sim steps and ease into turns (a jump of 2+ tiles snaps).
        const nx = tx, nz = tz; // interpolated (posOf): no chase lag
        const mvx = nx - a.x, mvz = nz - a.z; a.moved = Math.hypot(mvx, mvz); a.x = nx; a.z = nz;
        // a walking bear or sheep faces its smoothed course, turning at an animal's pace: facing its path's look-ahead
        // point (which jumps as the zigzag path shortens or re-plans) swung its head side to side every few steps
        let want = ty;
        if (!dead && e.utype !== 'dragon' && isDrawnMoving(e)) { if (a.moved > 1e-5) { const c = Math.min(1, a.moved / 1.5), ux = mvx / a.moved, uz = mvz / a.moved; a.vx = (a.vx ?? ux) + (ux - (a.vx ?? ux)) * c; a.vz = (a.vz ?? uz) + (uz - (a.vz ?? uz)) * c; } // (over ~1.5 tiles walked: any game speed)
          if (a.vx !== undefined) want = -Math.atan2(a.vz, a.vx); }
        // Steered (character mode): it faces where it's steered and turns with the controls, as a villager does
        const steered = !dead && e.id === followId && (steerActive() && (isUnitMoving(e) || (!e.target && !e.task)) || steeredFacing(e));
        if (steered) { want = -yaw; setHeading(e, yaw); }
        a.yaw += Math.atan2(Math.sin(want - a.yaw), Math.cos(want - a.yaw)) * Math.min(1, dt * (steered ? 14 : e.utype === 'dragon' ? 8 : 4));
        a.obj.visible = true; a.obj.position.set(a.x, 0, a.z); a.obj.rotation.y = a.yaw;
        if (dead) { // seen already dead: lying; then eaten down as it is harvested
          a.deadAt = a.deadAt || (a.alive ? now : now - 2000);
          deathPose(a.obj, 'sheep', now - a.deadAt);
          a.bones = a.bones || carcassBones.get(a.obj) || carcassBones.set(a.obj, sheepBones(a.obj)).get(a.obj);
          harvestPose(a.obj, a.bones, Math.max(0, Math.min(1, e.hp / (e.maxHp || 100))));
        }
        else { a.alive = true; animateAnimal(a.obj, e, a, dt); }
        continue;
      }
      // every unit is a 3D model (a person's rig, a machine's, an animal's): one whose rig isn't built yet shows once it is
      if ((e.utype === 'villager' || MIL3D.has(e.utype)) && updateVillager3D(e, dt) === false) { const v = villagers.get(e.id); if (!v || !v.obj || !v.obj.visible) SU.n = su0; }   // (no body yet: no shadow either)
    }
    for (const id of used) { const v = villagers.get(id); if (v && v.blades) for (const b of v.blades) bladePush.push(b); }
    SU.mesh.count = SU.n; sendInst(SU.mesh, SU.n);
    for (const [id, a] of animals) if (!used.has(id)) { dropAnimal(a); animals.delete(id); }
    for (const [id, r] of seadragons) if (!used.has(id)) { dropSolid(r); seadragons.delete(id); }
    updateSeaRings();
    for (const m of burning) { const F = m.userData.fire; if (F.seen !== fireFrame) dragonFire(m, null, 0, fxDt); if (!F.puffs.length) burning.delete(m); }
    fireFrame++;
    for (const [id, v] of villagers) if (!used.has(id)) { dropVillager(v); villagers.delete(id); }
    if (frame % 120 === 0) for (const id of tickPos.keys()) if (!entitiesById.has(id)) tickPos.delete(id);
    updateCorpses(used);
  }


  let camDt = 1 / 60, fpDimmed = false;
  function follow(e){
    if (steering && followId !== e.id) { possess(e.id, true); steerId = e.id; }
    followId = e.id;
    titleEl.textContent = (UNITS[e.utype] && UNITS[e.utype].name) || e.utype;
  }

  // ---- Steering (character mode): the player drives the followed unit ----
  // Tank controls: W/S or ↑/↓ walk, A/D or ←/→ turn, Space acts on what is in
  // front; a touch joystick maps x→turn, y→walk. Everything becomes ordinary
  // lockstep commands (a move, or the attack/gather/build a right-click
  // sends); 'possess' makes the AI leave the unit alone.
  const STEER_KEYS = { w: 'fwd', arrowup: 'fwd', s: 'back', arrowdown: 'back',
                       a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right' };
  const held = new Set(), joy = { x: 0, y: 0 };
  let steering = false, lastMove = null, lastMoveAt = 0, lastActAt = 0, lastNow = 0, lastPossessAt = 0;
  // Space / ACT held: the act again at the unit's own attack rhythm — on the move a melee character keeps swinging;
  // standing, the order isn't resent while its job lasts, and once it ends (prey dead, tree felled) the next thing in
  // front is taken on. A press acts at once.
  let actHeld = false, heldActAt = 0;
  function actNow(e){ heldActAt = performance.now(); if (act(e) !== false) swingAt = heldActAt; }
  function actHeldTick(e, now){
    if (!actHeld || !e) return;
    const period = Math.max(SWING_MS, (UNITS[e.utype] ? UNITS[e.utype].rof : T30(60)) / (TPS * GAME_SPEED) * 1000);
    if (now - heldActAt >= period && (isUnitMoving(e) || (!e.target && !e.task))) actNow(e);
  }
  function possess(id, on){ submitCommand({ kind: 'possess', unitId: id, on }); lastPossessAt = performance.now(); }

  let steerId = null; // the unit being driven (released by id: the follow may already have moved on)
  // The player is at the controls right now (keys, joystick, or a steering step just sent) — not merely in control.
  // Only then does the character face the steering direction; else it faces its way, and the steering turns with it.
  const steerActive = () => steering && (held.size > 0 || Math.abs(joy.x) > 0.25 || Math.abs(joy.y) > 0.25 || (lastMove != null && performance.now() - lastMoveAt < 700));
  // Driven and free (no job, no target): it keeps facing the steering heading — stopped, or taking its last step
  // after the keys let go — not the way the tile path happened to zigzag (a diagonal walk steps off-axis)
  const steeredFacing = e => steering && e.id === followId && (!e.target && !e.task || armsFull(e)) && (!isUnitMoving(e) || steerActive() || !e.path || e.path.length <= 2);
  function setSteering(on){
    if (on === steering) return;
    steering = on;
    const id = on ? followId : steerId; steerId = on ? followId : null;
    if (id != null) possess(id, on);
    held.clear(); joy.x = joy.y = 0; lastMove = null; actHeld = false;
    refreshButtons();
  }

  function steer(e, dt){
    // Self-heal: the sim lost the flag (e.g. a host recovery reloaded a save).
    if (!e.possessed && performance.now() - lastPossessAt > 2000) possess(e.id, true);
    const fwd = (held.has('fwd') ? 1 : 0) - (held.has('back') ? 1 : 0) - joy.y;
    const turn = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0) + joy.x;
    const now = performance.now(); if (Math.abs(turn) > 0.25) lookUntil = now + 2500;   // (turned by hand while it works: held, as a drag-look)
    yaw += Math.max(-1, Math.min(1, turn)) * 2.4 * dt;
    const ux = Math.round(e.x), uy = Math.round(e.y);
    if (Math.abs(fwd) > 0.25) {
      if (now - lastMoveAt < 150) return;
      const k = fwd > 0 ? 1 : -1, cx = Math.cos(yaw) * k, cy = Math.sin(yaw) * k;
      // (the dragon ridden flies along the view, over anything)
      if (dragonAloft(e)) { const px = +(e.x + cx * 4).toFixed(3), py = +(e.y + cy * 4).toFixed(3);
        if (!lastMove || Math.hypot(lastMove.x - px, lastMove.y - py) > 0.35 || now - lastMoveAt > 600) { submitCommand({ kind: 'steer', unitId: e.id, x: px, y: py }); lastMove = { x: px, y: py }; lastMoveAt = now; }
        return; }
      // A straight line off the grid, exactly along the view, when it's clear ('steer'); else the farthest open tile
      for (const r of [2.5, 1.5, 1]) {
        const px = +(e.x + cx * r).toFixed(3), py = +(e.y + cy * r).toFixed(3);
        if (!straightWalkClear(e, px, py)) continue;
        if (!lastMove || Math.hypot(lastMove.x - px, lastMove.y - py) > 0.35 || now - lastMoveAt > 600) {
          submitCommand({ kind: 'steer', unitId: e.id, x: px, y: py });
          lastMove = { x: px, y: py }; lastMoveAt = now;
        }
        return;
      }
      for (const r of [2.5, 1.5, 1]) { // the farthest open tile ahead
        const tx = Math.round(e.x + cx * r), ty = Math.round(e.y + cy * r);
        const blk = unitBlock && tx >= 0 && ty >= 0 && tx < MAP && ty < MAP ? entitiesById.get(unitBlock[tx + ty * MAP]) : null;   // other units are passed through; the dragon's body isn't
        if ((tx === ux && ty === uy) || !walkable(tx, ty, e.id, true) || (blk && blk.utype === 'dragon')) continue;
        if (!lastMove || lastMove.x !== tx || lastMove.y !== ty || now - lastMoveAt > 600) {
          submitCommand({ kind: 'steer', unitId: e.id, x: tx, y: ty });   // (a walk, never an order: a farm's tile would set it to work)
          lastMove = { x: tx, y: ty }; lastMoveAt = now;
        }
        return;
      }
    } else if (lastMove) { // let go: stop where it is ('halt') — not at a tile centre, which on a zigzag walk lies off the
      // line it was looking along (it stepped sideways: a jump in first person)
      submitCommand({ kind: 'halt', unitId: e.id });
      lastMove = null;
    }
  }

  const RES_TILE = new Set([TERRAIN.FOREST, TERRAIN.GOLD, TERRAIN.STONE, TERRAIN.BERRIES, TERRAIN.FISH]);   // (isResourceTerrain's; a school picked at its foot, flat on the sea)
  // The nearest thing in front (a 108° cone): enemies and animals to attack;
  // for a villager also resources to gather and own sites to build/repair/farm.
  function act(e){
    const now = performance.now();
    if (gameOver || now - lastActAt < 300) return;
    lastActAt = now;
    // (the dragon ridden: fire, where the rider looks)
    if (e.utype === 'dragon') { if (e.rideLeft !== undefined) submitCommand({ kind: 'dragon-fire', unitId: e.id, ang: +yaw.toFixed(3) }); return false; }
    const reach = e.range > 0 ? e.range + 1 : 2.5, cone = Math.cos(Math.PI * 0.3);
    const fx = Math.cos(yaw), fy = Math.sin(yaw), vil = e.utype === 'villager';
    // Loaded and against a drop-off that takes the load: bank it (moving or not) — a boat's at a Dock (dropAcceptsFrom)
    const work = isWorkerUnit(e);
    if (work && e.carrying > 0) for (const b of entities) {
      if (b.type !== 'building' || b.team !== e.team || !b.complete || b.hp <= 0 || !dropAcceptsFrom(e, b, e.carryType)) continue;
      if (edgeDistToBuilding(e.x, e.y, b) <= 1.2) { submitCommand({ kind: 'deposit', unitId: e.id, bldgId: b.id }); return false; } // the throw plays, not a swing
    }
    // On the move a melee character swings as it goes: a 'strike' lands on the nearest enemy in reach ahead
    // (commands.js) and the walk carries on; standing still, the act below is an ordinary order.
    if (!(e.range > 0) && !isNavalUnit(e) && (isUnitMoving(e) || held.has('fwd') || held.has('back') || Math.abs(joy.y) > 0.25)) {   // (a boat never strikes)
      let tgt = null, td = Infinity;
      for (const t of entities) {
        if (t.hp <= 0 || t.garrisonedIn || sameSide(t.team, e.team) || (t.type === 'unit' ? isHarmlessAnimal(t) || !unitVisible(t) || e.utype === 'ram' : isIndestructible(t) || !bldgVisible(t))) continue;
        let px = t.x, py = t.y;
        if (t.type === 'building') { px = Math.max(t.x - 0.5, Math.min(e.x, t.x + t.w - 0.5)); py = Math.max(t.y - 0.5, Math.min(e.y, t.y + t.h - 0.5)); } else if (t.type !== 'unit') continue;
        const dx = px - e.x, dy = py - e.y, d = Math.hypot(dx, dy);
        if (d < td && d <= 1.8 && (d < 0.8 || (dx * fx + dy * fy) / d > cone)) { td = d; tgt = t; }
      }
      if (tgt) submitCommand({ kind: 'strike', unitId: e.id, targetId: tgt.id });
      return;
    }
    const full = work && e.carrying > 0 && e.carrying >= e.carryMax;   // (no more to gather till it's banked: sent to, it only walked back)
    let best = null, bestD = Infinity;
    const offer = (x, y, r, cmd) => {
      const dx = x - e.x, dy = y - e.y, d = Math.hypot(dx, dy);
      if (d > r || (d > 0.8 && (dx * fx + dy * fy) / d < cone) || d >= bestD) return;
      bestD = d; best = cmd;
    };
    for (const t of entities) {
      if (t.hp <= 0 || t.id === e.id || t.garrisonedIn) continue;
      if (t.type === 'unit') {
        const food = vil && (t.utype === 'sheep' || t.utype === 'sheep_carcass'); if (food && full) continue;
        if ((food || !sameSide(t.team, e.team)) && unitVisible(t))
          offer(t.x, t.y, reach + 1, { targetId: t.id, tileX: Math.round(t.x), tileY: Math.round(t.y) });
      } else if (t.type === 'building') {
        const c = centerOf(t), r = reach + Math.max(t.w, t.h) / 2, tile = { tileX: Math.floor(c.x), tileY: Math.floor(c.y) };
        if (!sameSide(t.team, e.team) && !isIndestructible(t) && bldgVisible(t)) offer(c.x - 0.5, c.y - 0.5, r, { targetId: t.id, ...tile });
        else if (vil && (t.team === e.team && (!t.complete || t.hp < t.maxHp) || !full && t.btype === 'FARM' && (t.team === e.team || farmOpenTo(t, e.team))))   // (a planted farm: anyone's)
          offer(c.x - 0.5, c.y - 0.5, r, { buildTargetId: t.id, ...tile });
      }
    }
    if (work && !full) {   // (the resources it works: a villager's on the land, a fishing ship's schools — gatherTaskFor)
      const R = Math.ceil(reach);
      for (let y = Math.round(e.y) - R; y <= Math.round(e.y) + R; y++) for (let x = Math.round(e.x) - R; x <= Math.round(e.x) + R; x++) {
        if (x < 0 || y < 0 || x >= MAP || y >= MAP || !fog[y][x]) continue;
        const tile = map[y][x];
        if (tile.res > 0 && (RES_TILE.has(tile.t) && gatherTaskFor(e, tile.t))) offer(x, y, reach, { tileX: x, tileY: y });
      }
    }
    if (best) submitCommand({ kind: 'command', unitIds: [e.id], ...best });
    else if (typeof showMsg === 'function') showMsg(full ? 'Arms full: walk to a drop-off and press Space' : 'Nothing to do here');
    lastMove = null;
  }

  function resize(){
    const w = pip.clientWidth, h = pip.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }

  // ---- The camera ----
  // orbit (the 3D world view's RTS camera): around the anchor — the anchored
  // unit, else the 2D map camera's centre (so the minimap, Home, Idle and the
  // 2D follow all steer it); chase: behind the anchored unit; eye: through its
  // eyes, its own arms and tool in view (the rig with its head collapsed).
  // The world view's camera, AoE III-style: the 2D view's side (looking toward −x −z), a fixed downward angle
  // and a narrow lens, so the map fills the screen and the horizon never shows; no tilt, zoom by distance.
  const ORBIT_PITCH = 0.66, ORBIT_FOV = 36, ORBIT_MIN = 12, ORBIT_MAX = 34;
  let chaseK = 1, chaseNow = 1, lookUntil = 0; // the chase camera's distance (scroll zooms it; chaseNow eases after it — a notch at a time it jumped); a drag-look holds its view a while
  const FP_PITCH_MIN = -1.1;
  let oYaw = Math.PI / 4, oPitch = ORBIT_PITCH, oDist = 21, zoomBy = 1, zoomAt = null, fpPitch = -0.3, anchorEase = 0, camH = 14, clearH = 0;
  // The 2D map's zoom and the world view's distance are ONE setting: a tile is drawn as wide in both (as near as their
  // ranges allow) — across the view the map shows 64·ZOOM px to a tile's diagonal, the lens (H/2)/tan(FOV/2)/oDist to a
  // tile — so the zoom carries over a switch of view either way.
  const zoomK = () => ((renderer && renderer.domElement.clientHeight) || window.innerHeight || 800) / 2 / Math.tan(ORBIT_FOV * Math.PI / 360) / (64 / Math.SQRT2);
  const distMax = () => window.wideZoom ? 400 : ORBIT_MAX;   // (a replay's watcher: as far as the whole map)
  function distFromZoom(){ oDist = Math.max(ORBIT_MIN, Math.min(distMax(), zoomK() / ZOOM)); }
  window.pov3dZoom = distFromZoom;
  function zoomFromDist(){ const { ax, ay } = zoomAnchor(); setZoomAroundPoint(zoomK() / oDist, ax, ay); }   // (about the view's centre: the camera stays put)
  const mapCenter = () => fromIso(camX, camY);                          // map coords of the 2D camera, unrounded (screenToMap rounds to whole pixels: a fine swipe would step)
  function panTo(x, y){ // map coords
    // (ONE limit, clampCamera's — js/input.js: a tighter one here snapped the view back onto the map whenever a zoom
    // or key pan followed a swipe that had glided past a corner)
    const iso = toIso(x, y); camX = iso.ix; camY = iso.iy; clampCamera(); window.targetCamX = camX; window.targetCamY = camY; window.cameraFollowId = null;
  }
  function panBy(dx, dy){ if (followId != null) unfollow(); const c = mapCenter(); panTo(c.x + dx, c.y + dy); }
  // The tallest thing within reach of (x, z): standing trees and buildings (towers highest) — the camera stays above it.
  // The camera's clearance over crowns and roofs, eased: up fast (never inside one), down at a gentle pace — the
  // obstacle leaving the search window drops the target metres at once, and an eased fall still jolted the view.
  // up fast (out of a roof at once), down eased (a dropped obstacle never jolts the view, a long descent still settles in
  // well under a second — a fixed fall rate crept down for seconds from the map camera's height)
  function clearTo(h, want){ return h + (want - h) * Math.min(1, camDt * (want > h ? 8 : 4)); }
  function obstacleTop(x, z){
    let top = 0;
    for (let ty = Math.floor(z - 1.3); ty <= Math.floor(z + 1.3); ty++) for (let tx = Math.floor(x - 1.3); tx <= Math.floor(x + 1.3); tx++) {
      const t = map[ty] && map[ty][tx]; if (!t || !(fog[ty] && fog[ty][tx])) continue;
      if (t.t === TERRAIN.FOREST && t.res > 60) top = Math.max(top, 2.3);
      else if (t.occupied != null) { const b = entitiesById.get(t.occupied); if (b && b.type === 'building') top = Math.max(top, isTowerBtype(b.btype) ? 3.4 : 2.4); }
    }
    return top;
  }
  // The frame's wheel steps, at once and about the cursor (as 2D): the camera slides along its sight line, so the
  // ground scales about the view centre by the same factor — the centre shifts to hold the point under the cursor.
  // Measured on the camera last drawn, so a burst of events can't mix states.
  // Behind a unit (the eye buttons), zooming in past the nearest glides into its eyes; out of them, back behind it
  // (the map camera never zooms into a unit). The push must be
  // deliberate — ZOOM_PUSH steps past the limit — so a zoom that just hits the stop stays put.
  // The wheel goes by how far it turned (deltaY): a mouse notch (~100) ≈ 15% nearer, a trackpad's stream of small ones as smooth;
  // ZOOM_PUSH is the turn past the nearest (deltaY summed) that goes into the eyes — about two notches.
  const CHASE_MIN = 0.55, CHASE_MAX = 2.2, ZOOM_PUSH = 160, CHASE_PER_DELTA = 0.0015, BEHIND_MS = 1200;
  let zoomPush = 0;
  const wheelBy = ev => Math.min(150, Math.abs(ev.deltaY) * (ev.deltaMode === 1 ? 33 : ev.deltaMode === 2 ? 400 : 1));
  function zoomIn(now = false, by = 100){ // pushed in past the chase view's nearest: into the unit's eyes
    if (zoomPush > 0) zoomPush = 0;
    if (!now && (zoomPush -= by) > -ZOOM_PUSH) return;
    zoomPush = 0; blendMs = BLEND_MS; mode = 'eye'; refreshButtons();
  }
  function zoomOut(now = false, by = 100){ // pushed out of the eyes: back behind the unit, at its nearest
    if (zoomPush < 0) zoomPush = 0;
    if (!now && (zoomPush += by) < ZOOM_PUSH) return;
    zoomPush = 0; blendMs = BLEND_MS; mode = 'chase'; chaseK = CHASE_MIN;
    if (document.pointerLockElement) document.exitPointerLock();
    refreshButtons();
  }
  // Released (Esc): the map camera centred on the character — not where the 2D map was left — gliding up to its angle.
  function leaveToMap(){
    const e = followId != null ? entitiesById.get(followId) : null, at = e && posOf(e);
    if (document.pointerLockElement) document.exitPointerLock();
    blendMs = 1000; unfollow(); oDist = ORBIT_MIN; zoomFromDist();
    if (at) { panTo(at[0] - 0.5, at[1] - 0.5); eye = { x: at[0], y: at[1] }; }
  }
  function applyZoom(){
    const f = Math.max(ORBIT_MIN, Math.min(distMax(), oDist * zoomBy)) / oDist; zoomBy = 1;
    if (f !== 1 && followId == null && eye && zoomAt) { const g = pick(zoomAt.x, zoomAt.y).map, cx = eye.x, cy = eye.y;
      // (the shift goes to the camera AND the eased view alike, so the view keeps whatever it trails the camera by: set
      // onto the camera, a zoom in mid-glide skipped the view ahead)
      const c0 = mapCenter(); panTo(c0.x + (1 - f) * (g.x - cx), c0.y + (1 - f) * (g.y - cy)); const c = mapCenter(); eye.x += c.x - c0.x; eye.y += c.y - c0.y; }
    oDist *= f;
    if (f !== 1) zoomFromDist();
  }
  // A mode or character switch glides the camera from where it was to the new view (position, the shortest turn, lens)
  // rather than cutting; each frame blends toward the live target, so the view it lands on is the one it keeps.
  let haulTilt = 0;   // (a fishing ship's eyes, hauling: tipped down — updateCamera)
  const BLEND_MS = 600; let camFrom = null, camKey = null, camLast = null, _bq = null, blendMs = BLEND_MS;
  // Through the eyes for drawing: the mode is 'eye' AND the camera has got there — the glide in from behind shows the
  // whole body until the last stretch (collapsing it the moment the mode flipped left a headless body in view).
  const EYE_SHOWN_AT = 0.85;
  function eyeView(){
    if (mode !== 'eye') return false;
    if (camKey !== 'eye|' + followId) return false;   // (the glide hasn't started yet: still the view from behind)
    return !camFrom || (performance.now() - camFrom.t0) / camFrom.ms >= EYE_SHOWN_AT;
  }
  function blendCamera(){
    const key = mode + '|' + followId;
    if (key !== camKey) { if (camLast) camFrom = { pos: camLast.pos.clone(), quat: camLast.quat.clone(), fov: camLast.fov, t0: performance.now(), ms: blendMs }; camKey = key; blendMs = BLEND_MS; } // from the last DRAWN view
    if (camFrom) {
      const t = (performance.now() - camFrom.t0) / camFrom.ms;
      if (t >= 1) camFrom = null;
      else { const k = t * t * (3 - 2 * t); _bq = _bq || new THREE.Quaternion();
        camera.position.lerpVectors(camFrom.pos, camera.position, k);
        camera.quaternion.slerpQuaternions(camFrom.quat, _bq.copy(camera.quaternion), k);
        camera.fov = camFrom.fov + (camera.fov - camFrom.fov) * k; camera.updateProjectionMatrix(); }
    }
    if (!camLast) camLast = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 0 };
    camLast.pos.copy(camera.position); camLast.quat.copy(camera.quaternion); camLast.fov = camera.fov;
  }
  // The ground shakes under something huge (the dragon's footfalls and slams): an offset on the drawn camera that dies
  // away fast, strongest near the camera's focus. Viewer-only.
  let camShake = 0, rideH = 1.7;   // rideH: the eye's height on a dragon's back
  function shakeFrom(x, z, amp){ if (!camAt) return; const d = Math.hypot(x - camAt.x, z - camAt.y); camShake = Math.max(camShake, amp * Math.max(0, 1 - d / 18)); }
  window.__povShake = (x, y, mag) => shakeFrom(x + 0.5, y + 0.5, 0.025 * mag);   // (render-fx shakeView: a stone landing)
  // A scripted camera (tools: trailer capture): read or set the world view's orbit and the eye's pitch. Viewer-only.
  window.__pov3dCam = { get: () => ({ yaw: oYaw, pitch: oPitch, dist: oDist, mode, fpPitch, yawEye: yaw, cam: camera && camera.position.toArray() }),
    // (sky: the sky and clouds on; chaseK: the chase camera's distance; eye: into the followed unit's eyes; blend: the next change's glide, ms)
    set: o => { if (o.sky != null) skyForce = !!o.sky; if (o.chaseK != null) chaseK = o.chaseK; if (o.eye) zoomIn(true); if (o.blend != null) blendMs = o.blend; if (o.yaw != null) oYaw = o.yaw; if (o.pitch != null) oPitch = o.pitch; if (o.dist != null) oDist = o.dist;
      if (o.mode) mode = o.mode; if (o.fpPitch != null) fpPitch = o.fpPitch; if (o.yawEye != null) yaw = o.yawEye; } };
  // Mouse / drag look arrives as pointer events, at their own uneven rate (not the frame's): each is banked here and
  // paid out over a few frames (LOOK_EASE s), so the view turns evenly instead of in steps.
  const lookPend = { yaw: 0, pitch: 0 }, LOOK_EASE = 0.03, PAN_EASE = 0.02;
  function viewReach(map){
    const c = map ? eye : camAt, L = LAND; L.map = map; L.x0 = c.x - RANGE; L.x1 = c.x + RANGE; L.y0 = c.y - RANGE; L.y1 = c.y + RANGE; if (!map) return;
    camera.updateMatrixWorld(); const p = camera.position, v = _vr = _vr || new THREE.Vector3();
    for (const [x, y] of VIEW_CORNERS) { v.set(x, y, 0.5).unproject(camera).sub(p); const h = Math.hypot(v.x, v.z) || 1e-6, t = Math.min(v.y < -1e-4 ? -p.y / v.y : 1e6, (LAND_MAX + oDist) / h);
      const gx = p.x + v.x * t, gz = p.z + v.z * t; L.x0 = Math.min(L.x0, gx); L.x1 = Math.max(L.x1, gx); L.y0 = Math.min(L.y0, gz); L.y1 = Math.max(L.y1, gz); }
  }
  const YAW_K = 9; let yawV = 0;   // (how briskly the view follows its unit round, 1/s, and how fast it is turning)
  let _vr = null; const VIEW_CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  // Two views side by side (viewPanes, js/render.js): one scene for both, seen through a camera each — each half is that
  // half of a whole picture, so two that look at the same spot join without a seam. What is listed, culled or judged by
  // distance counts for whichever sees it (camD2, sees).
  let pair = null, camB = null, liftB = 0;
  const eyesOf = [null, null];
  const camD2 = (x, z) => { const a = camera.position, d = (x - a.x) ** 2 + (z - a.z) ** 2; if (!pair) return d; const b = camB.position; return Math.min(d, (x - b.x) ** 2 + (z - b.z) ** 2); };
  const atD2 = (x, y) => { const d = (x - camAt.x) ** 2 + (y - camAt.y) ** 2; if (!pair) return d; const b = eyesOf[1]; return Math.min(d, (x - b.x) ** 2 + (y - b.y) ** 2); };
  function setSight(F, m){ camera.updateMatrixWorld(); F.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (pair) { camB.updateMatrixWorld(); (F.b = F.b || new THREE.Frustum()).setFromProjectionMatrix(m.multiplyMatrices(camB.projectionMatrix, camB.matrixWorldInverse)); } }
  function sees(F, ball){ if (F.intersectsSphere(ball)) return true; if (!pair) return false; const y = ball.center.y; ball.center.y += camLift - liftB; const r = F.b.intersectsSphere(ball); ball.center.y = y; return r; }
  function aimPair(){
    const sv = [camX, camY, yaw, camera, camLift], q = p => p.w / 2 / ZOOM; camB = camB || camera.clone(); let L = null;
    for (const t of [1, 0]) { const p = pair[t]; camX = p.x + (t ? -q(p) : q(p)); camY = p.y; eye = null; if (t) camera = camB; else camera = sv[3];
      updateCamera(null); eyesOf[t] = eye; if (t) L = { ...LAND }; }
    for (const k of ['x0', 'y0']) LAND[k] = Math.min(LAND[k], L[k]); for (const k of ['x1', 'y1']) LAND[k] = Math.max(LAND[k], L[k]);
    [camX, camY, yaw] = sv; liftB = elevAny ? groundH(eyesOf[1].x, eyesOf[1].y) : 0; camLift = elevAny ? groundH(eye.x, eye.y) : 0;
  }
  // The picture itself: the shadows for what this camera sees, the scene, the marks over it.
  function takePicture(p){
    if (p) shHeld = null; castShadows(); if (p) { renderer.setScissorTest(true); renderer.setScissor(p.l, 0, p.w, renderer.domElement.clientHeight); }   // (after the shadows: they reset the drawing state)
    if (!p) frameMark('shadow'); if (window.shadows3D) shMat.copy(shLive);
    clouds.position.set(camera.position.x, 0, camera.position.z); skyDome.position.copy(camera.position); if (p) { clouds.updateMatrixWorld(true); skyDome.updateMatrixWorld(true); }
    camera.position.y += camLift; camera.updateMatrixWorld(); renderer.render(scene, camera); camera.position.y -= camLift; camera.updateMatrixWorld();
    if (p) renderer.setScissorTest(false);
  }
  function overlayHalf(p){ ensureOverlay(); ovx.save(); const k = Math.min(2, window.devicePixelRatio || 1); ovx.setTransform(k, 0, 0, k, 0, 0); ovx.beginPath(); ovx.rect(p.l, 0, p.w, ov.clientHeight); ovx.clip(); try { drawOverlay(); } finally { ovx.restore(); } }
  function withB(f){ const c = camera, l = camLift; camera = camB; camLift = liftB; try { f(); } finally { camera = c; camLift = l; } }
  let frameMark = () => {};
  function updateCamera(e){
    if (zoomBy !== 1) applyZoom();
    if (lookPend.yaw || lookPend.pitch) { const f = 1 - Math.exp(-camDt / LOOK_EASE), dy = lookPend.yaw * f, dp = lookPend.pitch * f;
      yaw += dy; fpPitch = Math.max(FP_PITCH_MIN, Math.min(0.6, fpPitch + dp)); lookPend.yaw -= dy; lookPend.pitch -= dp;
      if (Math.abs(lookPend.yaw) < 1e-5 && Math.abs(lookPend.pitch) < 1e-5) lookPend.yaw = lookPend.pitch = 0; }
    const k = 1 - Math.exp(-camDt / (performance.now() < anchorEase ? 0.25 : e ? 0.05 : PAN_EASE)); // a new anchor eases in; a unit is followed tight; the map goes with the finger, less than a frame behind: bare, the input's own beat shows as judder
    let tx, ty;
    if (e) { const v = villagers.get(e.id), [px, py] = posOf(e); tx = v ? v.x : px; ty = v ? v.z : py; }
    else { const c = mapCenter(); tx = c.x + 0.5; ty = c.y + 0.5; }
    if (!eye) { eye = { x: tx, y: ty }; yaw = e ? worldFacing(e) : 0; }
    eye.x += (tx - eye.x) * k; eye.y += (ty - eye.y) * k;
    // (a fishing ship at its school: its fisherman's eyes turn to the net, not along the boat lying broadside)
    const boatHaul = e && isNavalUnit(e) && boatLook(e).fishing; const boatRow = e && e.utype === 'fishingship' && boatLook(e).rows;
    if (e && !steerActive() && !steeredFacing(e) && performance.now() > lookUntil) { let dy = (boatHaul ? Math.atan2(e.gatherY - e.y, e.gatherX - e.x) : worldFacing(e)) - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      // (a spring just stiff enough not to swing past, timed by the clock: the view gathers speed into a turn and eases out of it)
      const v = (yawV - YAW_K * dy) * camDt, d = Math.exp(-YAW_K * camDt); yaw += dy + (v - dy) * d; yawV = (yawV - YAW_K * v) * d; } else yawV = 0; // riding along: turn with the unit
    const cx = Math.cos(yaw), cy = Math.sin(yaw);
    let far = RANGE + 6;
    if (mode === 'orbit' || !e) {
      const cp = Math.cos(oPitch), h = e ? 0.3 : 0;
      const px = eye.x + Math.cos(oYaw) * cp * oDist, pz = eye.y + Math.sin(oYaw) * cp * oDist;
      clearH = clearTo(clearH, obstacleTop(px, pz) + 0.3);
      camH = Math.max(h + Math.sin(oPitch) * oDist, clearH); // never inside a crown or a roof (you'd see its black outline shell from inside); eased, no jolts
      camera.position.set(px, camH, pz);
      camera.lookAt(eye.x, h, eye.y);
      camAt = { x: eye.x, y: eye.y };                                          // culling and the tree cut-away centre on the anchor
      far = oDist > ORBIT_MAX ? oDist * 2 + 40 : LAND_MAX + oDist + 6;
    } else if (mode === 'chase') {
      chaseNow += (chaseK - chaseNow) * Math.min(1, camDt * 10);
      camAt = { x: eye.x - cx * 4.2 * chaseNow, y: eye.y - cy * 4.2 * chaseNow };                  // above and behind the character, looking down past it
      camH = clearTo(camH, Math.max(4.6 * chaseNow, obstacleTop(camAt.x, camAt.y) + 0.3));
      camera.position.set(camAt.x, camH, camAt.y);
      camera.lookAt(eye.x + cx * 1.5, 0.3, eye.y + cy * 1.5);
    } else { // through the eyes: at the head (a rider's up in the saddle), looking where it faces, pitched by mouse-look
      // just behind the (hidden) head: the arms and tool fall in view. A rider sits a little higher and further back, so the
      // horse's neck lies below the view rather than rising up the middle of it (close up, a wide lens stretched it tall)
      const mounted = isMountedUnit(e.utype), fwd = mounted ? -0.56 : RIG_UNITS(e.utype) ? -0.12 : 0;
      let h = mounted ? 1.2 : e.utype === 'ram' ? 0.8 : e.utype === 'trebuchet' ? 1.3 * TREB_K / 1.5 : 0.58;
      // the dragon: from its back — over the treetops and roofs once aloft (eased with the take-off and the landing)
      if (e.utype === 'dragon') { const to = dragonAloft(e) ? 3.6 : 1.7; rideH += (to - rideH) * Math.min(1, camDt * 1.6); h = rideH; }
      // a fishing ship: from its fisherman's eyes — where he stands in it (boatLook: aft at the tiller, or at the side
      // hauling), his height on its floor, riding its bob; placed by the boat's own heading
      let ox = cx * fwd, oz = cy * fwd;
      if (isNavalUnit(e)) { const v = villagers.get(e.id); if (v) { const L = boatLook(e), K = BOAT_K, tt = aTick / 30 + (e.id || 0) * 0.71, c = Math.cos(v.yaw), sn = Math.sin(v.yaw);
        const lx = ax(L.at[0] * K), lz = ar(L.at[2] * K), bob = Math.round(0.8 * Math.sin(tt * 1.7) * 4) / 4;
        ox = lx * c + lz * sn; oz = -lx * sn + lz * c; h = ar(L.at[1] * K + bob) + 0.55 * BOAT_FISHER_K; } }
      camAt = { x: eye.x, y: eye.y };
      camera.position.set(eye.x + ox, h, eye.y + oz);
      haulTilt += ((boatHaul ? -0.42 : boatRow ? -0.26 : 0) - haulTilt) * Math.min(1, camDt * 3);   // (hauling: the view tips down to his hands and the net; rowing, a little: to his hands on the oars)
      const pc = Math.cos(fpPitch + haulTilt);
      camera.lookAt(eye.x + ox + cx * pc * 10, h + Math.sin(fpPitch + haulTilt) * 10, eye.y + oz + cy * pc * 10);
    }
    const orbit = mode === 'orbit' || !e, fov = orbit ? ORBIT_FOV : mode === 'chase' ? 55 : isMountedUnit(e.utype) ? 60 : 70;
    const sky = skyForce != null ? skyForce && !orbit : mode === 'eye' && !!window.fogDisabled, bg = sky ? SKY_H : VOID;   // (the sky behind a unit or through its eyes; the map view keeps black beyond the map, as 2D)
    if (camera.far !== far || camera.fov !== fov) { camera.far = far; camera.near = oDist > ORBIT_MAX && far > LAND_MAX ? oDist * 0.1 : 0.05;   // (so far off, a near limit of 0.05 leaves the depths too coarse: dark lines across the ground)
      camera.fov = fov; camera.updateProjectionMatrix();
      const hz = oDist > ORBIT_MAX ? 1e4 : RANGE + oDist + 6; scene.fog.near = orbit ? hz * 0.8 : far * 0.45; scene.fog.far = orbit ? hz + 20 : far - 6; } // the world view: only a light haze
    if (scene.background !== bg) { scene.background = bg; scene.fog.color = bg; }
    clouds.visible = skyDome.visible = sky; updateSea(); updateRangeTiles(); updateFish(); updateRelicObjs(); thickCache.clear();
    blendCamera(); viewReach(orbit);
    if (camShake > 1e-3) { const t = performance.now() * 0.001;
      camera.position.x += Math.sin(t * 71) * camShake; camera.position.y += Math.sin(t * 93 + 1) * camShake * 0.7; camera.position.z += Math.sin(t * 57 + 2) * camShake;
      camShake *= Math.exp(-camDt * 7); }
  }

  function loop(now){
    raf = requestAnimationFrame(loop);
    if (!gameStarted) { povClose(); return; }
    if (now - lastNow < PAUSED_FRAME_MS && pausedStill() && !bldLeft && !warmQueue.length && !unrevealed && warmFrames <= 0) return;   // (js/init.js; not while models or shaders are still being made)
    drawFrame(now);   // (units at the render clock, between their recorded tick spots: posOf — never inside render.js's
                      // withDrawPositions, whose mid-tick positions would be recorded as tick spots and walk unevenly)
  }
  function drawFrame(now){
    updateHills(1 / 60);
    let e = followId != null ? entitiesById.get(followId) : null;
    if (followId != null && (!e || e.type !== 'unit' || e.hp <= 0 || e.garrisonedIn || (steering && e.team !== myTeam))) {
      // fallen (or gone, or no longer the player's: a dragon whose ride is over): the view lets go — no handover to another unit; the world view back to its map camera
      if (world) { unfollow(); e = null; }
      else { povClose(); return; }
    }
    frame++;
    if (world) { // the 2D map camera and the 3D anchor are one: either can move it
      const cf = window.cameraFollowId;
      // a follow started from the HUD (double-click the portrait) takes the unit: behind it, in control; its end lets go
      if (cf != null && cf !== followId) { const u = entitiesById.get(cf); if (u && u.type === 'unit' && u.hp > 0) { follow(u); e = u; if (mode === 'orbit') mode = 'chase'; anchorEase = performance.now() + 500; refreshButtons(); } else if (followId != null) { unfollow(); e = null; } }
      else if (cf == null && followId != null) { unfollow(); e = null; }
      if (followId != null) window.cameraFollowId = followId;
    }
    const dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0;
    lastNow = now; clockFrame(now);
    // this frame's build budgets (set before anything poses — the yard crews pose in animateModels): a pose-cache build, 1.5ms of rig sampling, one rig template
    const wait = waited = frameTicked && !waited;   // (the sim ran in this frame: the next one builds, whether it runs again or not — at a fast game speed it always does)
    bakesLeft = wait ? 0 : 1; rigSampleUntil = performance.now() + (wait ? 0 : 1.5); rigTemplateBudget = wait ? 0 : 1; firstSamples = FIRST_SAMPLES; frameParts.tpl = 0; frameParts.inst = 0; frameParts.samp = 0; frameParts.pose = 0;
    if (warmFrames > 0) { if (warmFrames === 1) { prewarmDragon(); warmedKinds.clear(); warmQueue.length = 0; prewarmShapes(); } warmFrames--; bakesLeft = rigTemplateBudget = Infinity; rigSampleUntil = Infinity; } // a match's first frames: every unit in its real rig at once (no stand-ins turning into place); the building warm-up only queued (one kind a frame, a second on)
    else if (unrevealed) { bakesLeft = rigTemplateBudget = Infinity; rigSampleUntil = Infinity; }   // a switch from 2D: its first frame whole, drawn while the 2D still shows
    programsLeft = unrevealed ? Infinity : 1; if (frame % 60 === 30) keepPrograms();
    if (steering && e) { steer(e, dt); actHeldTick(e, performance.now()); }
    const t0 = performance.now();
    if (groundFor !== map || groundData.length !== MAP * MAP * 4) { buildGround(); lastStatic = 0; }
    camDt = dt || 1 / 60; pair = world && viewPanes && !e ? viewPanes : null; if (pair) aimPair(); else updateCamera(e);
    if (!panEye || (eye.x - panEye.x) ** 2 + (eye.y - panEye.y) ** 2 > 1e-4) panEye = { x: eye.x, y: eye.y, t: now }; panning = now - panEye.t < 300; const eB = pair && eyesOf[1], movedB = !!eB && (!staticAt || !staticAt.b || (eB.x - staticAt.b.x) ** 2 + (eB.y - staticAt.b.y) ** 2 > 9);
    { const fp = world && mode === 'eye' && e != null; if (fp !== fpDimmed) { fpDimmed = fp; const mw = document.getElementById('minimap-wrap'); if (mw) mw.classList.toggle('fp-active', fp); } } // first person: the minimap steps back (styles.css)
    // on the cadence, or at once when the view has moved a few tiles (a jump: the new place mustn't wait for it)
    const P = frameParts, mark = k => { const n = performance.now(); P[k] = n - P._t; P._t = n; }; P._t = performance.now(); frameMark = mark; // (the last frame's time by part: __povFrame)
    // (the ground is the whole map's: on the cadence alone)
    const due = (now - lastStatic > STATIC_MS && !(wait && now - lastStatic < 2 * STATIC_MS)) || !staticAt;
    if (due || movedB || (eye.x - staticAt.x) ** 2 + (eye.y - staticAt.y) ** 2 > 9) {
      const t1 = performance.now(); if (due) refreshGround(); const t2 = performance.now(); refreshFeatures(); const t3 = performance.now(); refreshBuildings(); if (bldLeft) lastLoad = frame; refreshButtons();
      P.sGround = t2 - t1; P.sFeat = t3 - t2; P.sBld = performance.now() - t3;   // (the static refresh by part: __povFrame)
      if (due) lastStatic = now; staticAt = { x: eye.x, y: eye.y, b: eB }; }
    else { P.sGround = P.sFeat = P.sBld = 0; if (viewTurned()) refreshFeatures(); if (bldLeft) { refreshBuildings(); lastLoad = frame; } else if (panning) {} else if (!wait && farLeft) makeAhead(); else if (frame - lastLoad < 60 || frame & 3) { if (!wait) makeAhead(); } else if (warmQueue.length) warmStep(); else if (frame % 60 === 0) prewarmShapes(); }
    mark('static');
    animateFeatures(fxDt);
    updateArrows(now);
    clouds.rotation.y = aTick * 0.00004;
    animateModels(fxDt); mark('models');
    updateUnits(); for (const m of [villagers, animals, corpseModels]) for (const r of m.values()) standUpright(r.obj); mark('units');
    cullRigs(); updateXray(); updateSelection();   // (culled first: a rig taken up again still wears its last wearing's visibility)
    if (world) updateGhost(); mark('fx');
    const t1 = performance.now();
    const left = notReady;
    // (drawn from the camera raised over the hills — camLift; back to the flat frame for everything else)
    sendPoses(); movers.length = 0; placeAll(scene); scene.matrixWorldAutoUpdate = false; mark('place');
    // (the lookup is live for the picture only: a model's portrait, drawn by another renderer, has no shadow texture)
    takePicture(pair && pair[0]); if (pair) withB(() => takePicture(pair[1]));
    scene.matrixWorldAutoUpdate = true; shMat.elements.fill(0); for (const o of aside) o.visible = true; aside.length = 0; mark('render');
    if (unrevealed && fadeIn) renderer.domElement.style.opacity = '0';   // (nothing half there: what's ready first would stand alone on black)
    if (unrevealed && (notReady === left || performance.now() - openedAt > REVEAL_MAX)) { unrevealed = false; pip.style.visibility = ''; window.world3D = world;
      if (fadeIn) { fadeIn = false;                                               // a match opening: its first frame (and the minimap) fade up from black
        for (const el of [renderer.domElement, document.getElementById('minimap-wrap')]) { if (!el) continue;
          el.style.transition = 'none'; el.style.opacity = '0'; void el.offsetWidth; el.style.transition = 'opacity 200ms ease-out'; el.style.opacity = '1'; } } }
    if (world && !unrevealed) { if (pair) { overlayHalf(pair[0]); withB(() => overlayHalf(pair[1])); } else drawOverlay(); } else if (ov) ovx.clearRect(0, 0, ov.width, ov.height); mark('overlay');
    // Running averages (ms/frame): our JS (art repaints, uploads, layout) vs the
    // WebGL submit — for profiling from the console.
    stats.js += ((t1 - t0) - stats.js) * 0.05;
    stats.gl += ((performance.now() - t1) - stats.gl) * 0.05;
  }
  let panEye = null, panning = false, waited = false;   // (where the view was last seen to move, and when)
  const stats = { js: 0, gl: 0 }, frameParts = { _t: 0 };
  window.__povFrame = () => frameParts; // dev: the last frame's time by part (ms)

  function refreshButtons(){
    if (!pip) return;
    const e = followId != null ? entitiesById.get(followId) : null, own = !!e && e.team === myTeam;
    if (steering !== own) { setSteering(own); return; }                         // following your own unit = driving it, in every mode
    btnFull.textContent = '⛶ 3D'; btnFull.style.display = world ? 'none' : '';     // in the world view the top bar's switch does it
    btnClose.style.display = world ? 'none' : '';
    titleEl.textContent = e ? ((UNITS[e.utype] && UNITS[e.utype].name) || e.utype) : '';
    const touch = typeof isMobile !== 'undefined' && isMobile;
    hintEl.textContent = mode === 'eye' ? 'W/S walk · A/D turn · click / Space swing · Esc release' : 'W/S walk · A/D turn · Space act · Esc release';
    hintEl.style.display = steering && !touch ? '' : 'none';
    joyEl.style.display = actEl.style.display = steering && touch ? '' : 'none';
  }
  // The 3D world view: the map area under the full HUD (top bar, selection
  // panel, actions, minimap); the 2D map is not drawn under it (render.js).
  function setWorld(on){
    if (!on) { setSteering(false); if (document.pointerLockElement) document.exitPointerLock(); }
    world = on; window.world3D = on && (!unrevealed || fadeIn);   // (a match opening in 3D: black till then, no 2D under it)
    { const r = document.querySelector('input[name="viewmode"][value="' + (on ? '3d' : '2d') + '"]'); if (r) r.checked = true; } // the Options switch shows it
    pip.classList.toggle('world', on);
    pip.style.top = on ? topH + 'px' : '';
    pip.style.bottom = on ? '0' : (bottomH + 10) + 'px';
    const pw = document.getElementById('pop-wrap'), lift = pw ? Math.min(pw.offsetHeight, 70) + 8 : 0;   // above the corner buttons (idle/bell/eye/home)
    for (const el of [joyEl, actEl, hintEl]) el.style.bottom = on ? (bottomH + 24 + lift) + 'px' : '';
    if (on && followId == null) mode = 'orbit';
    if (!on && mode === 'orbit') mode = 'chase';
    if (!on) hideSelectionFx();
    refreshButtons();
    if (renderer) resize();
  }
  function unfollow(){
    followId = null; if (world) { mode = 'orbit'; window.cameraFollowId = null; }
    if (steering) setSteering(false);
    refreshButtons();
  }

  // ---- The 3D world view's input: click/tap resolved in 3D, then handed to
  // the ordinary input functions through window.__pick3D (iso.js / input.js),
  // so selection, commands, placement, rally/guard/garrison stay one set of rules.
  let _ray = null, _ndc = null, _v3 = null;
  const PICK_H = { villager: 0.32, militia: 0.32, spearman: 0.32, archer: 0.32, scout: 0.55, knight: 0.55, sheep: 0.2, sheep_carcass: 0.2, bear: 0.35, ram: 0.35, tradecart: 0.35, fishingship: 0.45, ferry: 0.5, barge: 0.55, dragon: 1.0 }; // (half the drawn height: the HP bar sits over the head)
  function project(x, y, z){ _v3.set(x, elevAny ? y + groundH(x, z) - camLift : y, z).project(camera);   // (what stands at (x, z) is drawn that much higher: initHills)
    const r = renderer.domElement.getBoundingClientRect();
    return { x: r.left + (_v3.x + 1) / 2 * r.width, y: r.top + (1 - _v3.y) / 2 * r.height, z: _v3.z }; }
  // A solid model (animal, carcass, vehicle) is boxed as drawn: a carcass lies rolled off its spot, the cart's ox walks
  // ahead of it. The rigs pose on the GPU, so a person keeps the box over its spot.
  let _bb = null, _bc = null;
  function solidModel(u){ const a = animals.get(u.id) || (!RIG_UNITS(u.utype) && villagers.get(u.id)); return a && a.obj && a.obj.visible ? a.obj : null; }
  function visibleMeshes(o, fn){ if (!o.visible) return; if (o.isMesh) fn(o); for (const c of o.children) visibleMeshes(c, fn); }
  function modelBox(obj){ _bb = _bb || new THREE.Box3(); _bc = _bc || new THREE.Vector3(); _bb.makeEmpty(); obj.updateMatrixWorld(true);
    visibleMeshes(obj, m => _bb.expandByObject(m, false)); return _bb; }
  // Where a unit is drawn (its model / billboard), else its interpolated spot.
  function drawnAt(u){ const m = solidModel(u); if (m) { modelBox(m).getCenter(_bc); return [_bc.x, _bc.z]; }
    const a = villagers.get(u.id) || animals.get(u.id); return a ? [a.x, a.z] : posOf(u); }
  // Its box on screen {x0, x1, y0, y1} (null: behind the camera).
  function screenRect(u, x, z){
    const m = solidModel(u);
    if (m) { const r = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }; let behind = false; m.updateMatrixWorld(true);
      // each part's own box on screen (one box round the whole posed model swells on the diagonal camera)
      visibleMeshes(m, o => { const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox(); const B = g.boundingBox;
        for (let i = 0; i < 8; i++) { _v3.set(i & 1 ? B.max.x : B.min.x, i & 2 ? B.max.y : B.min.y, i & 4 ? B.max.z : B.min.z).applyMatrix4(o.matrixWorld);
          const p = project(_v3.x, _v3.y, _v3.z); if (p.z > 1) behind = true;
          r.x0 = Math.min(r.x0, p.x); r.x1 = Math.max(r.x1, p.x); r.y0 = Math.min(r.y0, p.y); r.y1 = Math.max(r.y1, p.y); } });
      return behind || r.x0 > r.x1 ? null : r; }
    const h = PICK_H[u.utype] || 0.32, lift = dockDeckH(u.x, u.y), b = project(x, lift, z), t = project(x, lift + h * 2, z);   // (on a Dock's deck: as drawn, up on it)
    if (b.z > 1 || t.z > 1) return null;
    const w = Math.max(8, b.y - t.y) * (u.utype === 'scout' || u.utype === 'knight' ? 0.9 : 0.55);
    return { x0: Math.min(b.x, t.x) - w, x1: Math.max(b.x, t.x) + w, y0: t.y, y1: b.y };
  }
  function pickUnits(test){
    const out = [];
    for (const u of entities) {
      if (u.type !== 'unit' || u.garrisonedIn || u.hp <= 0 || !unitVisible(u)) continue;
      if (u.id === followId && mode === 'eye') continue;
      if (dragonInHand(u)) continue;   // (a click goes through the dragon in hand: js/input.js)
      const [x, z] = drawnAt(u); if (!inLand(x, z)) continue;
      const rect = screenRect(u, x, z); if (!rect) continue;
      const r = test(u, rect, x, z);
      if (r != null) out.push({ u, d: r });
    }
    return out;
  }
  const RES_PARTS = ['trunk', 'notch0', 'notch1', 'notch2', 'crown0', 'crown1', 'crown2', 'stump', 'trunkF', 'crownF0', 'crownF1', 'crownF2', 'gold', 'stone', 'puff', 'berry'];
  let everywhere = null;
  function pick(cx, cy){
    if (!_ray) { _ray = new THREE.Raycaster(); _ray.layers.enable(RUN_LAYER); } _ndc = _ndc || new THREE.Vector2(); _v3 = _v3 || new THREE.Vector3();
    const r = renderer.domElement.getBoundingClientRect();
    _ndc.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height * 2 - 1));
    _ray.setFromCamera(_ndc, camera);
    const o = _ray.ray.origin, d = _ray.ray.direction;
    let tg = d.y < -1e-4 ? -o.y / d.y : 200, gx = o.x + d.x * tg, gz = o.z + d.z * tg;
    // Hills: the ground the ray meets (found by stepping onto the height under each guess: it settles), then the ray
    // lowered by that height — into the flat frame of whatever stands there, which is drawn that much higher.
    if (elevAny && d.y < -1e-4) { for (let k = 0; k < 8; k++) { tg = (groundH(gx, gz) - camLift - o.y) / d.y; gx = o.x + d.x * tg; gz = o.z + d.z * tg; }
      o.y -= groundH(gx, gz) - camLift; }
    const slack = (typeof isMobile !== 'undefined' && isMobile) ? 14 : 5;
    // units: their drawn box on screen (the rigs pose on the GPU, so no mesh raycast)
    let unit = null, ud = Infinity;
    for (const { u, d: dd } of pickUnits((u, R, x, z) => {
      if (u.utype === 'seadragon') return null;
      if (cx < R.x0 - slack || cx > R.x1 + slack || cy < R.y0 - slack || cy > R.y1 + slack) return null;
      return camera.position.distanceTo(_v3.set(x, (PICK_H[u.utype] || 0.32) + dockDeckH(u.x, u.y), z)); // its body, not its feet
    })) if (dd < ud) { ud = dd; unit = u; }
    // (the sea dragon: a raycast on its own body — it runs ten tiles from its head, no box holds it)
    for (const [id, r] of seadragons) { const u = entitiesById.get(id); if (!u || u.hp <= 0 || !r.obj.visible || !unitVisible(u)) continue;
      for (const m of r.obj.children) if (m.isMesh) m.geometry.computeBoundingSphere();
      const h = _ray.intersectObject(r.obj, true)[0]; if (h && h.distance < ud) { ud = h.distance; unit = u; } }
    // buildings: a real raycast on their models
    let building = null, bd = Infinity;
    const objs = []; for (const rec of solids.values()) if (rec.obj && rec.obj.visible) objs.push(rec.obj); // (the raycaster ignores visibility)
    // solid faces only: not the ink lines (the raycaster takes a line anywhere within a tile of it) or the outline shells
    for (const h of _ray.intersectObjects(objs, true)) { if (!h.object.isMesh || h.object.material.side === THREE.BackSide) continue; let o2 = h.object; while (o2 && o2.userData.bid == null) o2 = o2.parent;
      const b = o2 && entitiesById.get(o2.userData.bid); if (b && h.distance < bd) { bd = h.distance; building = b; break; } }
    // resources: a raycast on the tree / rock / bush instances, each tagged with its tile
    let resource = null, rd = Infinity;
    const resMeshes = RES_PARTS.map(n => feat[n] && feat[n].mesh).filter(Boolean);
    everywhere = everywhere || new THREE.Sphere(new THREE.Vector3(), Infinity); for (const m of resMeshes) m.boundingSphere = everywhere;   // (three works its bounds out once, from an empty list: they are re-listed as the view moves)
    for (const h of _ray.intersectObjects(resMeshes, false)) {
      const ti = feat[h.object.userData.feat].tiles[h.instanceId], tl = ti >= 0 && map[Math.floor(ti / MAP)][ti % MAP];
      if (tl && tl.res > 0 && RES_TILE.has(tl.t)) { resource = { x: ti % MAP, y: Math.floor(ti / MAP), type: tl.t }; rd = h.distance; break; }
    }
    if (!resource) { const ix = Math.floor(gx), iz = Math.floor(gz), tl = map[iz] && map[iz][ix]; // the ground at its foot (2D's click box is as forgiving)
      if (tl && tl.res > 0 && RES_TILE.has(tl.t) && fog[iz][ix]) { resource = { x: ix, y: iz, type: tl.t }; rd = tg; } }
    // a unit comes first (as 2D): one hidden behind a building or tree shows its outline (updateXray) and a click there
    // takes it; only through the eyes (no outlines) does something clearly in front of it stand in the way
    const outlined = world && mode !== 'eye';
    if (unit && (outlined || (bd > ud - 0.6 && rd > ud - 0.6))) { building = null; resource = null; }
    else { unit = null; if (bd <= rd) resource = null; else building = null; }
    // (map in 2D screenToMap's corner coordinates: its tile is the floor)
    return { unit, building, resource, map: { x: gx, y: gz }, tile: { x: Math.floor(gx), y: Math.floor(gz) } };
  }
  function withPick(p, fn){ window.__pick3D = p; try { return fn(); } finally { window.__pick3D = null; } }
  window.__povPickAt = (x, y) => world ? pick(x, y) : null;   // (the scenario editor: its placing, on the 3D view's ground)
  let lastTap = null;
  function tapAt(cx, cy, shift){
    const p = pick(cx, cy), now = performance.now(), same = !withPick(p, () => groupFlagUnder(cx, cy)) && lastTap && now - lastTap.t < 380 && ((p.unit && p.unit === lastTap.unit) || (p.building && p.building === lastTap.building));
    lastTap = same ? null : { t: now, unit: p.unit, building: p.building };
    if (same) { withPick(p, () => doubleSelectAt(cx, cy)); return; }      // double-click / double-tap: every one of that type on screen (as 2D)
    withPick(p, () => {
      if (typeof isClassicUI !== 'undefined' && isClassicUI) {
        if (window.settingRally) commitRallyAt(cx, cy); else if (window.settingGuard) dropGuardFlagAt(cx, cy);
        else if (window.settingGarrison) garrisonLoadTap(cx, cy); else if (window.settingTrap) trapTap(cx, cy); else doSelect(cx, cy, shift);
      } else handleTap(cx, cy, shift);
    });
  }
  function commandAt(cx, cy){
    const p = pick(cx, cy);
    withPick(p, () => {
      window.settingRally = false; window.settingGuard = false; window.settingGarrison = null; window.settingTrap = null;
      const classic = typeof isClassicUI !== 'undefined' && isClassicUI;
      if (!classic && tryRightClickGuard(cx, cy)) return;
      doCommand(cx, cy);
      if (!classic && selected.some(s => s.type === 'unit' && s.team === myTeam)) finishMobileUnitCommand();
    });
  }
  function anchorTo(u){ if (followId === u.id) return; follow(u); window.cameraFollowId = u.id; anchorEase = performance.now() + 500; refreshButtons(); }
  function boxSelect(x0, y0, x1, y1){
    const lx = Math.min(x0, x1), hx = Math.max(x0, x1), ly = Math.min(y0, y1), hy = Math.max(y0, y1);
    const box = pickUnits((u, R) => u.team === myTeam && Math.max(lx, (R.x0 + R.x1) / 2 - 6) <= Math.min(hx, (R.x0 + R.x1) / 2 + 6) && Math.max(ly, R.y0) <= Math.min(hy, R.y1) ? 0 : null).map(o => o.u);
    withPick({ box, map: { x: 0, y: 0 }, tile: { x: 0, y: 0 } }, () => { if (window.settingGarrison) garrisonBoxLoad(x0, y0, x1, y1); else doBoxSelect(x0, y0, x1, y1); });
  }
  // Pointer, as the 2D map: mouse — left click = tap (select/command), left-drag = box select, double-click = all of
  // that type, right click = command, middle-drag = pan, wheel = zoom (trackpad swipe pans). Touch — tap, double-tap,
  // one finger = pan, long-press then drag = box select, two fingers = pinch-zoom. The arrows pan the map camera (input.js).
  // Placing: click places, drag lays walls; in first person while steering, click swings (and locks the mouse for mouse-look).
  const ptrs = new Map(); let drag = null, hoverXY = null;
  function onDown(ev){
    if (!world) return;
    const cv = renderer.domElement; cv.setPointerCapture(ev.pointerId);
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const x = ev.clientX, y = ev.clientY, touch = ev.pointerType !== 'mouse';
    if (ptrs.size === 2) { if (drag && drag.kind === 'wall') abortWallDrag(); const [a, b] = [...ptrs.values()]; drag = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), dist: oDist, k: chaseK }; return; }
    if (!touch && ev.button === 2) { drag = { kind: 'cmd', x, y }; return; }          // right button: a command on release (as 2D)
    if (!touch && ev.button === 1) { drag = { kind: 'pan', x, y, moved: false }; return; }
    if (ev.button !== 0 && !touch) return;
    if (!placing && isPointOnMinimap(x, y)) { minimapJump(x, y); minimapDragging = true; drag = { kind: 'minimap' }; return; }
    if (placing) { if (isWallBtype(placing)) { withPick(pick(x, y), () => startWallDrag(x, y)); drag = { kind: 'wall' }; } else drag = { kind: 'place', x, y }; return; }
    if (mode === 'eye' && steering) { // clicking another of your units takes you into its eyes; else a swing
      const locked = document.pointerLockElement === cv, r = cv.getBoundingClientRect(), p = locked ? pick(r.left + r.width / 2, r.top + r.height / 2) : pick(x, y);
      if (p.unit && p.unit.team === myTeam && p.unit.id !== followId) { anchorTo(p.unit); selected = [p.unit]; updateUI(); drag = null; return; }
      const e = entitiesById.get(followId); if (e && act(e) !== false) swingAt = performance.now();
      if (!touch && !document.pointerLockElement) cv.requestPointerLock(); drag = null; return; }
    drag = touch ? { kind: 'pan', x, y, moved: false, tap: true } : { kind: 'box', x0: x, y0: y, x, y, moved: false };
    if (touch) { const p = pick(x, y), d0 = drag; // long-press on empty ground, then drag: box select (as 2D)
      if (!p.unit && !p.building) d0.timer = setTimeout(() => { if (drag === d0 && !d0.moved) Object.assign(d0, { kind: 'box', x0: x, y0: y }); }, 380); }
  }
  function onMove(ev){
    if (!world) return;
    if (document.pointerLockElement === renderer.domElement) { // mouse-look through the eyes
      lookPend.yaw += ev.movementX * 0.0028; lookPend.pitch -= ev.movementY * 0.0022; return; }
    const x = ev.clientX, y = ev.clientY, pp = ptrs.get(ev.pointerId);
    hoverXY = { x, y };
    if (pp) { pp.x = x; pp.y = y; }
    if (!drag && ev.pointerType === 'mouse' && typeof refreshActionCursor === 'function') refreshActionCursor(renderer.domElement, x, y, fn => withPick(pick(x, y), fn));   // (input.js: the action cursor)
    if (!drag) return;
    if (drag.kind === 'pinch' && ptrs.size >= 2) { const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      const r = drag.d / Math.max(20, d);                                                                // pinch: zoom (no rotation, as 2D)
      if (followId != null && mode === 'eye') { if (r > 1.3) { zoomOut(true); drag = null; } return; }
      if (followId != null && mode !== 'orbit') { if (drag.k * r < CHASE_MIN * 0.75) { zoomIn(true); drag = null; return; } chaseK = Math.max(CHASE_MIN, Math.min(CHASE_MAX, drag.k * r)); return; }
      oDist = Math.max(ORBIT_MIN, Math.min(distMax(), drag.dist * r)); zoomFromDist(); return; }
    const dx = x - drag.x, dy = y - drag.y;
    if (drag.kind === 'wall') { withPick(pick(x, y), () => updateWallDrag(x, y)); return; }
    if (drag.kind === 'cmd') return;
    if (drag.kind === 'minimap') { minimapJump(x, y); return; }                // dragging on the minimap slides the view live (as 2D)
    if (drag.kind === 'place') return;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 8) drag.moved = true;
    if (!drag.moved) return;
    if (drag.kind === 'pan' && followId != null && mode !== 'orbit') {  // riding a character: a drag turns the view, never pans off it
      lookPend.yaw += (x - drag.x) * 0.006; if (mode === 'eye') lookPend.pitch -= (y - drag.y) * 0.004;
      drag.x = x; drag.y = y; lookUntil = performance.now() + 2500; return; }
    if (drag.kind === 'pan') { const k = oDist / (renderer.domElement.clientHeight * 0.9), fx = -Math.cos(oYaw), fz = -Math.sin(oYaw); // grab the ground: the map follows the finger
      panBy((-fz * -dx + fx * dy) * k, (fx * -dx + fz * dy) * k); }
    if (drag.kind !== 'box') { drag.x = x; drag.y = y; } else { drag.x = x; drag.y = y; showBox(drag); }
  }
  function onUp(ev){
    if (!world) return;
    const had = ptrs.delete(ev.pointerId); if (!had) return;
    const x = ev.clientX, y = ev.clientY, d = drag;
    if (ptrs.size) { if (d && d.kind === 'pinch') drag = null; return; }
    drag = null; showBox(null);
    if (!d) return;
    if (d.kind === 'minimap') { minimapDragging = false; return; }
    if (d.kind === 'wall') { finalizeWallDrag(); return; }
    if (d.kind === 'place') { withPick(pick(x, y), () => doPlace(x, y)); return; }
    if (d.kind === 'box') { if (d.moved) boxSelect(d.x0, d.y0, x, y); else tapAt(x, y, ev.shiftKey); return; }
    if (d.timer) clearTimeout(d.timer);
    if (d.kind === 'cmd') { commandAt(x, y); return; }
    if (d.kind === 'pan' && d.tap && !d.moved) tapAt(x, y, false);
  }
  let boxEl = null;
  function showBox(d){
    if (!boxEl) { boxEl = document.createElement('div'); boxEl.style.cssText = 'position:fixed;border:1px dashed #0f0;pointer-events:none;z-index:7;display:none'; document.body.appendChild(boxEl); }
    if (!d || !d.moved) { boxEl.style.display = 'none'; return; }
    Object.assign(boxEl.style, { display: 'block', left: Math.min(d.x0, d.x) + 'px', top: Math.min(d.y0, d.y) + 'px', width: Math.abs(d.x - d.x0) + 'px', height: Math.abs(d.y - d.y0) + 'px' });
  }

  // ---- The world view's 2D overlay: the map's own UI marks, drawn over the 3D ----
  // A transparent canvas over the 3D one. Each frame: the 2D map's order overlays
  // (render.js drawOrderOverlays — the SAME code, its
  // mapToScreen projecting through the 3D camera for the call), then the unit and
  // building marks the 2D painters carry (HP bars when damaged, cyan while building;
  // train/research progress; garrison counts; the idle villager's "?"), at the 2D sizes.
  let ov = null, ovx = null, _hb = null, ovW = 1, ovH = 1;   // (its size, read once a frame: asked for a point at a time, the page may be laid out again)
  function ensureOverlay(){
    if (ov) return;
    ov = document.createElement('canvas'); ov.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    pip.insertBefore(ov, renderer.domElement.nextSibling); ovx = ov.getContext('2d');
  }
  // "behind" = behind the camera, judged in view space: past the FAR plane (an ally Market across the map) still
  // projects to its true spot — NDC z > 1 lumped the two together, and such a point became a sentinel corner.
  const ovProj = (x, h, z) => { _v3.set(x, elevAny ? h + groundH(x, z) - camLift : h, z).applyMatrix4(camera.matrixWorldInverse); const behind = _v3.z > -camera.near;
    _v3.applyMatrix4(camera.projectionMatrix); return { sx: (_v3.x + 1) / 2 * ovW, sy: (1 - _v3.y) / 2 * ovH, behind }; };
  // An order line's two ground points as a SEGMENT (render.js worldSegmentScreen): clipped where it crosses the camera's
  // near plane, so an end behind the camera bends nothing — projected alone it was a sentinel, and the line pointed off
  // to the top-left corner whatever the real direction. Both ends behind: nothing to draw.
  let _sa = null, _sb = null;
  const ovSegment = (ax, ay, bx, by) => {
    _sa = _sa || new THREE.Vector3(); _sb = _sb || new THREE.Vector3();
    const lift = (x, z) => elevAny ? groundH(x, z) - camLift : 0;
    _sa.set(ax, lift(ax, ay), ay).applyMatrix4(camera.matrixWorldInverse); _sb.set(bx, lift(bx, by), by).applyMatrix4(camera.matrixWorldInverse);
    const zn = -camera.near * 1.05, inA = _sa.z < zn, inB = _sb.z < zn;      // (view space looks down -z)
    if (!inA && !inB) return null;
    if (!inA) _sa.lerp(_sb, (zn - _sa.z) / (_sb.z - _sa.z));               // slide the hidden end along to the plane
    if (!inB) _sb.lerp(_sa, (zn - _sb.z) / (_sa.z - _sb.z));
    const P = v => { v.applyMatrix4(camera.matrixWorld).project(camera); return { x: (v.x + 1) / 2 * ovW, y: (1 - v.y) / 2 * ovH }; };
    return [P(_sa), P(_sb)];
  };
  // The signs over things — an idle villager's "?", a locked gate's padlock — as small models in the world (they grow
  // with the zoom, as all else), turned to the camera and bobbing a little; one instanced mesh a kind, and its outline.
  let markMeshes = null; const MARK_PX = 16;
  function markModels(){
    const curve = new THREE.CatmullRomCurve3([[-0.24, 0.72], [-0.15, 0.92], [0.02, 0.98], [0.2, 0.9], [0.25, 0.72], [0.15, 0.56], [0.03, 0.44], [0, 0.28]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
    const ball = (x, y, r) => new THREE.SphereGeometry(r, 12, 8).translate(x, y, 0).toNonIndexed(), GOLD_Q = '#ffd21f';
    const q = tintJoin([[new THREE.TubeGeometry(curve, 24, 0.085, 10).toNonIndexed(), GOLD_Q], [ball(-0.24, 0.72, 0.085), GOLD_Q], [ball(0, 0.28, 0.085), GOLD_Q], [ball(0, 0.08, 0.105), GOLD_Q]]);
    const shell = () => [[new THREE.BoxGeometry(0.62, 0.5, 0.26).translate(0, 0.25, 0).toNonIndexed(), '#e8c84a'],
      [new THREE.TorusGeometry(0.2, 0.055, 8, 16, Math.PI).translate(0, 0.5, 0).toNonIndexed(), '#4a4a4a']];
    // (the keyhole: a mark on each face, a hair proud of it — and no outline of its own)
    const lock = tintJoin(shell().concat([[new THREE.BoxGeometry(0.09, 0.2, 0.27).translate(0, 0.24, 0).toNonIndexed(), '#2a2a2a']])), lockHull = tintJoin(shell());
    const body = noShadow(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    const make = (geo, hg = geo) => { const m = new THREE.InstancedMesh(geo, body, 64), h = new THREE.InstancedMesh(smoothNormals(hg), instMat(hullMat), 64);
      for (const o of [m, h]) { o.count = 0; o.frustumCulled = false; o.userData.shc = false; scene.add(o); } h.instanceMatrix = m.instanceMatrix; return { m, h }; };
    return { q: make(q), lock: make(lock, lockHull) };
  }
  function drawMarks(marks){
    if (window.__cleanFrame) marks = { q: [], lock: [] };   // (a trailer capture: no HUD cues)
    if (!markMeshes) { if (!marks.q.length && !marks.lock.length) return; markMeshes = markModels(); }
    const t = performance.now() / 1000, cp = camera.position;
    for (const k of ['q', 'lock']) { const M = markMeshes[k], L = marks[k], n = Math.min(L.length, 64);
      for (let i = 0; i < n; i++) { const [x, y, z, s0, id] = L[i], bob = k === 'q' ? 0.025 * Math.sin(t * 2.4 + id) : 0;
        // (never under MARK_PX on screen: far off it stays a sign, close up it is a thing of the world)
        const sz = Math.max(s0, (k === 'q' ? 10 : MARK_PX) * 2 * Math.hypot(cp.x - x, cp.y - y, cp.z - z) * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, renderer.domElement.clientHeight));
        M.m.setMatrixAt(i, _m.compose(_p.set(x, y + bob, z), _q.setFromAxisAngle(_s.set(0, 1, 0), Math.atan2(cp.x - x, cp.z - z)), _s.set(sz, sz, sz))); }
      M.m.count = M.h.count = n; sendInst(M.m, n); }
  }
  // (at a unit's side or through its eyes: past where the haze has closed — nothing there to mark)
  const HIDDEN = { sx: -9999, sy: -9999, behind: true }, tooFar = (x, z) => mode !== 'orbit' && !!scene.fog && Math.hypot(x - camera.position.x, z - camera.position.z) > scene.fog.far;
  function drawOverlay(){
    ensureOverlay(); _v3 = _v3 || new THREE.Vector3();
    const w = ovW = ov.clientWidth, h = ovH = ov.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (ov.width !== Math.round(w * dpr) || ov.height !== Math.round(h * dpr)) { ov.width = Math.round(w * dpr); ov.height = Math.round(h * dpr); }
    ovx.setTransform(dpr, 0, 0, dpr, 0, 0); ovx.clearRect(0, 0, w, h);
    const sv = { X, W, H, topH, ZOOM, m2s: mapToScreen, seg: worldSegmentScreen };
    try {
      X = ovx; W = w; H = h; topH = 0; ZOOM = 1;
      mapToScreen = (x, y) => { const p = ovProj(x, 0, y); return p.behind ? { sx: -9999, sy: -9999 } : p; };
      worldSegmentScreen = ovSegment;
      window.__pick3D = hoverXY && (window.settingGuard || window.settingRally || window.settingTrap) ? pick(hoverXY.x, hoverXY.y) : null;          // the flag ghost reads the hovered tile (screenToTile)
      const V = { lit: 0.55, foot: drawnAt, P: (x, y, h) => tooFar(x, y) ? HIDDEN : ovProj(x, h * SPELL_TILE, y) }; drawSpells(true, V); drawSpells(false, V);
      if (P3) drawSwooshes({ shot: P3, ahead: Math.min(1, (performance.now() - arrowT0) / (1000 / TPS)) * PROJECTILE_TILES_PER_TICK, P: (x, y, h) => tooFar(x, y) ? HIDDEN : ovProj(x + 0.5, h / HPX, y + 0.5) });
      drawOrderOverlays();
      // a loaded ram flies its team flag + rider count (own team), as the 2D painter
      for (const u of entities) {
        if (u.utype !== 'ram' || u.team !== myTeam || !(u.garrison && u.garrison.length) || u.hp <= 0) continue;
        const [x, z] = drawnAt(u), p = ovProj(x, 0.55, z); if (p.behind) continue;
        const bh = 14, poleLen = 28, fy = p.sy - bh - 2 - poleLen, label = String(u.garrison.length);
        drawWavingFlag(p.sx, p.sy, bh, teamColor(u.team), teamColorDark(u.team), poleLen);
        ovx.font = 'bold 12px sans-serif'; ovx.textAlign = 'left'; const tw = ovx.measureText(label).width + 9;
        ovx.fillStyle = 'rgba(0,0,0,0.6)'; ovx.fillRect(p.sx + 3, fy - 2, tw, 15); ovx.fillStyle = '#ffd700'; ovx.fillText(label, p.sx + 7, fy + 9);
      }
    } finally { window.__pick3D = null; X = sv.X; W = sv.W; H = sv.H; topH = sv.topH; ZOOM = sv.ZOOM; mapToScreen = sv.m2s; worldSegmentScreen = sv.seg; }
    // units: HP bar when damaged (2D: 18×5 over the head), an idle worker's "?"
    ovx.lineWidth = 2;
    const marks = { q: [], lock: [] }; if (window.mapDots) { drawMarks(marks); return; }   // (the whole map at once: no bars)
    for (const u of entities) {
      if (u.type !== 'unit' || u.hp <= 0 || u.garrisonedIn || !unitVisible(u)) continue;
      if (u.id === followId && mode === 'eye') continue;
      if (world && !drawnUnits.has(u.id)) continue;                              // (no bar floating where no model is drawn)
      const idle = showsIdle(u);   // (a crewed fishing ship's too: its villager idle aboard)
      if (u.hp >= u.maxHp && !idle && !(u.castT > 0)) continue;
      const [x, z] = drawnAt(u); if (!inLand(x, z) || tooFar(x, z)) continue;
      const top = ovProj(x, (PICK_H[u.utype] || 0.32) * 2 + 0.06, z); if (top.behind) continue;
      if (u.hp < u.maxHp) { const sx = top.sx, y = top.sy - 8;
        ovx.fillStyle = '#000000'; ovx.fillRect(sx - 9, y, 18, 5); ovx.fillStyle = '#300'; ovx.fillRect(sx - 8, y + 1, 16, 3);
        ovx.fillStyle = u.hp / u.maxHp > 0.5 ? '#0c0' : '#c00'; ovx.fillRect(sx - 8, y + 1, 16 * u.hp / u.maxHp, 3); }
      if (u.castT > 0) { const sx = top.sx, y = top.sy - 15; ovx.fillStyle = '#000'; ovx.fillRect(sx - 9, y, 18, 5); ovx.fillStyle = '#c98bff'; ovx.fillRect(sx - 8, y + 1, 16 * castShare(u), 3); }   // (converting: how far along)
      if (idle) marks.q.push([x, isNavalUnit(u) && !boatLook(u).oars ? ar(boatSpec(u).mast[1] * BOAT_K) + 0.2 : (PICK_H[u.utype] || 0.32) * 2 + 0.17, z, 0.17, u.id]);   // (a sailing boat's: over its masthead)
    }
    // buildings: HP/construction bar, train or research progress, garrison count — above the roof
    _hb = _hb || new THREE.Box3();
    for (const [id, rec] of solids) {
      const e = entitiesById.get(id); if (!e || e.type !== 'building' || e.hp <= 0 || !rec.obj || !rec.obj.visible) continue;
      const f = buildingFogLevel(e); if (!(f === 2 || sameSide(e.team, myTeam)) || tooFar(e.x + e.w / 2, e.y + e.h / 2)) continue;
      const hurt = e.hp < e.maxHp, busy = (e.queue && e.queue.length) || e.research, garr = e.team === myTeam && e.garrison && e.garrison.length;
      // a locked gate's padlock over its door, as the 2D (only in view: a lock state never shows through the shroud)
      if (e.locked && f === 2 && isGateBtype(e.btype)) { const c = centerOf(e); marks.lock.push([c.x, 16 / HPX + 0.12, c.y, 0.34, id]); }
      if (!hurt && !busy && !garr) continue;
      if (rec.topY == null || rec.topKey !== rec.key) { _hb.setFromObject(rec.obj); rec.topY = _hb.max.y; rec.topKey = rec.key; }
      const c = centerOf(e), t = ovProj(c.x, rec.topY + 0.08, c.y); if (t.behind) continue;
      const bw = (BLDGS[e.btype].w || 1) * 24, sx = t.sx; let y = t.sy - 11;
      if (hurt) { ovx.fillStyle = '#000000'; ovx.fillRect(sx - bw / 2 - 1, y, bw + 2, 6); ovx.fillStyle = !e.complete ? '#012c33' : '#300'; ovx.fillRect(sx - bw / 2, y + 1, bw, 4);
        ovx.fillStyle = !e.complete ? '#00ffff' : (e.hp / e.maxHp > 0.5 ? '#0c0' : '#c00'); ovx.fillRect(sx - bw / 2, y + 1, bw * e.hp / e.maxHp, 4); y += 7; }
      const bar = (pct, bg, fg) => { ovx.fillStyle = '#000000'; ovx.fillRect(sx - bw / 2 - 1, y, bw + 2, 5); ovx.fillStyle = bg; ovx.fillRect(sx - bw / 2, y + 1, bw, 3); ovx.fillStyle = fg; ovx.fillRect(sx - bw / 2, y + 1, bw * Math.min(1, pct), 3); };
      if (e.queue && e.queue.length) bar(e.trainTick / trainDurationFor(e.team, e.queue[0]), '#003', '#0af');
      if (e.research) bar(e.research.tick / researchDurationFor(e.team, e.research.target), '#330', '#fc0');
      if (garr) { const label = String(e.garrison.length); ovx.font = 'bold 12px sans-serif'; ovx.textAlign = 'left';
        const tw = ovx.measureText(label).width + 9; ovx.fillStyle = 'rgba(0,0,0,0.6)'; ovx.fillRect(sx + 3, t.sy - 30, tw, 15); ovx.fillStyle = '#ffd700'; ovx.fillText(label, sx + 7, t.sy - 19); }
    }
    drawMarks(marks);
  }
  // ---- The selection outline, the placement ghost ----
  let _v2 = null;
  function hideSelectionFx(){ if (ghost) ghost.g.visible = false; }
  // The 2D map's behind-building outlines (render-outlines drawBehindBuildingOutlines): a unit hidden by a building
  // or a tree shows a thin team-colour outline over it. Drawn in the frame itself, no offscreen pass: each nearby
  // unit's meshes get twins in the x-ray group, which draws after the scenery and before the units (group order:
  // scenery 0, x-ray 5, units 10). Twins pass only where something already drawn is NEARER (GreaterDepth): the
  // body's twin marks its hidden pixels in the stencil, then the ink shell's twin paints team colour outside them —
  // a rim. The real unit draws last and covers whatever is actually in view.
  let xray = null;
  // The x-ray's twins: a stock taken from afresh each frame, whatever they stood in for in the last (kept by source mesh,
  // every step of a cart's or a boat's model left its own behind). A skinned mesh's are apart: a shader of their own.
  const twinPool = { still: [], skin: [] }, twinsUsed = { still: 0, skin: 0 };
  function xTwin(o, geo, mat, order){
    const k = o.isSkinnedMesh ? 'skin' : 'still', L = twinPool[k], i = twinsUsed[k]++; let t = L[i]; mat = skinnedTwin(mat, o.isSkinnedMesh);
    if (!t) { if (o.isSkinnedMesh) { t = new THREE.SkinnedMesh(geo, mat); t.boundingSphere = rigSphere(); t.bindMode = 'detached'; t.bind(o.skeleton, o.bindMatrix); } else t = new THREE.Mesh(geo, mat);
      t.matrixAutoUpdate = false; t.matrixWorldAutoUpdate = false; t.frustumCulled = false; L.push(t); xray.add(t); }
    if (o.isSkinnedMesh) t.skeleton = o.skeleton;   // (every rig binds at the origin)
    t.geometry = geo; t.material = mat; t.renderOrder = order; t.matrix.copy(o.matrixWorld); t.matrixWorld.copy(o.matrixWorld); t.visible = true;   // (the group sits at the origin: local = world)
  }
  // A twin material for a skinned mesh is its own copy: one material drawn on both skinned and plain meshes has its
  // shader program swapped (re-set up) at every change between them.
  const skinnedCopies = new WeakMap();
  function skinnedTwin(m, skinned){
    if (!skinned) return m; let c = skinnedCopies.get(m);
    if (!c) { c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.onBeforeRender = m.onBeforeRender; if (m.defines) c.defines = { ...m.defines }; skinnedCopies.set(m, c); }
    return c;
  }
  let _xr = null;
  // A finished building's still pieces as one shape for the x-ray's mask and one for its rim (two draws, not two a piece),
  // in the building's own frame; by the pieces' geometries — buildings of a kind share them.
  const wholeTwins = new Map(), WHOLE_KEEP = 150; let _one = null;
  function wholeTwin(g){ _one = _one || new THREE.Matrix4();
    const L = g.children.filter(o => o.isMesh && o.visible && !o.name && !o.children.length && !o.isInstancedMesh && o.geometry.attributes.position); if (L.length < 2) return null;
    const key = L.map(o => o.geometry.id).join(); let W = wholeTwins.get(key); if (W) { wholeTwins.delete(key); wholeTwins.set(key, W); return W; }
    if (L.some(o => { if (o.matrixAutoUpdate) o.updateMatrix(); return !o.matrix.equals(_one); })) return null;   // (baked pieces sit in the building's frame)
    const join = parts => { if (!parts.length) return null; const count = q => q.attributes.position.count; let nv = 0, ni = 0; for (const q of parts) { nv += count(q); ni += q.index ? q.index.count : count(q); }
      const B = new THREE.BufferGeometry(), idx = new Uint32Array(ni); let ov = 0, oi = 0;
      for (const k of ['position', 'normal', 'hillAt']) { const a = new Float32Array(nv * 3); let at = 0; for (const q of parts) { const A = q.attributes[k]; if (A) a.set(A.array.subarray(0, count(q) * 3), at); at += count(q) * 3; } B.setAttribute(k, new THREE.BufferAttribute(a, 3)); }
      for (const q of parts) { const n = q.index ? q.index.count : count(q); for (let i = 0; i < n; i++) idx[oi++] = (q.index ? q.index.array[i] : i) + ov; ov += count(q); }
      B.setIndex(new THREE.BufferAttribute(idx, 1)); return B; };
    W = { of: new Set(L.map(o => o.geometry)), mask: join(L.map(o => o.geometry)), rim: join(L.filter(o => !(o.material && o.material.side === THREE.BackSide)).map(o => smoothNormals(o.geometry))) };
    wholeTwins.set(key, W); if (wholeTwins.size > WHOLE_KEEP) { const k0 = wholeTwins.keys().next().value, w = wholeTwins.get(k0); w.mask.dispose(); if (w.rim) w.rim.dispose(); wholeTwins.delete(k0); }
    return W;
  }
  function updateXray(){
    if (!xray) {
      xray = new THREE.Group(); xray.renderOrder = 5; scene.add(xray);
      const m = o => { const x = new THREE.MeshBasicMaterial({ depthWrite: false, depthFunc: THREE.GreaterDepth, stencilWrite: true, stencilRef: 1,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, ...o }); noShadow(x); x.onBeforeCompile = function(){}; x.onBeforeCompile.fow = true; return x; };
      xray.userData = { mask: m({ colorWrite: false, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp }), rim: new Map(),
        rimOf: t => { let r = xray.userData.rim.get(t); if (!r) { xray.userData.rim.set(t, r = screenHull(m({ color: teamColor(t), side: THREE.BackSide, stencilFunc: THREE.NotEqualStencilFunc }), HULL * 2, 2.4));
          r.onBeforeCompile.fow = true; } return r; }, // the ink shell pushed wider: a rim ~1px outside the ink
        // (a building's mask is its whole shape, not only what's hidden: its rim shows only outside it — under a tree's crown —
        // never on the building's own faces, where one part hides another)
        maskB: m({ colorWrite: false, depthTest: false, stencilRef: 2, stencilWriteMask: 2, side: THREE.DoubleSide, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp }), rimB: new Map(),
        rimBOf: t => { let r = xray.userData.rimB.get(t); if (!r) { xray.userData.rimB.set(t, r = screenHull(m({ color: t === 'bad' ? '#ff3020' : teamColor(t), stencilRef: t === 'bad' ? 2 : CROWN_BIT, stencilFuncMask: t === 'bad' ? 0xff : CROWN_BIT | 2, side: THREE.DoubleSide, stencilFunc: t === 'bad' ? THREE.NotEqualStencilFunc : THREE.EqualStencilFunc }), HULL * 2.5, 3));
          r.onBeforeCompile.fow = true; } return r; } };
    }
    const on = world && mode !== 'eye' && !window.__cleanFrame;   // (not through the eyes: team rims through every wall and tree would crowd a first-person view)
    xray.visible = on; twinsUsed.still = twinsUsed.skin = 0;
    if (on) {
      // only a unit something actually stands in front of: a building's box on the line from the lens to it, or a tree
      // crown over that line within a couple of tiles of it
      const bl = [];
      for (const rec of solids.values()) if (rec.obj && rec.obj.visible && rec.obj.userData.bid != null) {
        if (!rec.box || rec.boxKey !== rec.key) { rec.box = new THREE.Box3().setFromObject(rec.obj); rec.boxKey = rec.key; } bl.push(rec.box); }
      _xr = _xr || { ray: new THREE.Ray(), p: new THREE.Vector3(), hit: new THREE.Vector3() }; viewFrustum();
      const R = _xr.ray;
      const hidden = v => { _sp.center.set(v.x, 0.6, v.z); const cam = (pair && !_fr.intersectsSphere(_sp) ? camB : camera).position;
        _xr.p.set(v.x, 0.3, v.z); const dist = cam.distanceTo(_xr.p); R.origin.copy(cam); R.direction.copy(_xr.p).sub(cam).normalize();
        for (const b of bl) if (R.intersectBox(b, _xr.hit) && cam.distanceTo(_xr.hit) < dist - 0.05) return true;
        const dx = cam.x - v.x, dz = cam.z - v.z, dh = Math.hypot(dx, dz) || 1;                   // back toward the lens, along the ground
        for (let s = 0.5; s <= 2.5; s += 0.5) { const x = v.x + dx / dh * s, z = v.z + dz / dh * s, ty = Math.floor(z), tx = Math.floor(x), t = map[ty] && map[ty][tx];
          if (t && t.t === TERRAIN.FOREST && t.res > 60 && fog[ty][tx] && 0.3 + (cam.y - 0.3) * s / dh < TREE_H + CROWN_R * 1.2) return true; }
        return false; };
      for (const u of entities) {
        if (u.type !== 'unit' || u.hp <= 0 || u.garrisonedIn || (u.id === followId && mode === 'eye')) continue;
        const v = villagers.get(u.id) || animals.get(u.id); if (!v || !v.obj || !v.obj.visible) continue;
        if (!inView(v.x, v.z)) continue;
        if (v.hid === undefined || myTurn(u.id, 4)) v.hid = !!showing(u, 'hid', hidden(v)); if (!v.hid) continue;   // (out of the picture: no twin to draw — they were never culled, a second copy of every hidden unit in range)
        v.obj.traverse(o => { if (o.isGroup) o.renderOrder = 10; });                              // the unit draws after its x-ray
        v.obj.updateWorldMatrix(true, true);
        v.obj.traverseVisible(o => {
          if (!o.isMesh || o.isInstancedMesh || isGlow(o)) return;
          const one = (geo, hull) => xTwin(o, geo, hull ? xray.userData.rimOf(u.team) : xray.userData.mask, hull ? 1 : 0);
          // (a rig's one mesh holds its shell and its body: a twin of each)
          const vw = o.geometry.userData.views;
          if (vw) { one(vw.hull, true); one(vw.body, false); }
          else one(o.geometry, o.material && o.material.side === THREE.BackSide);
        });
      }
    }
    // A building behind tree crowns: the same rim, round its whole shape (its own surfaces pushed out, as the selection
    // outline's). Drawn before the units' twins, on its own stencil value: a unit's rim still shows over it.
    if (on) {
      const M = xray.userData, cam = camera.position;
      // (a crown standing on the lens's side, near enough to reach over it from anywhere in the picture. The rim paints
      // only on crowns, so one too many shows nothing; judged on the exact line, a piece's rim came and went with the scroll)
      const orbit = mode === 'orbit', crowned = (x, z) => { let dx = orbit ? Math.cos(oYaw) : cam.x - x, dz = orbit ? Math.sin(oYaw) : cam.z - z; const dh = Math.hypot(dx, dz) || 1; dx /= dh; dz /= dh;
        for (let s = 0.5; s <= 2.5; s += 0.5) for (let k = orbit ? -0.5 : 0; k <= 0.5; k += 0.5) { const ty = Math.floor(z + (dz + dx * k) * s), tx = Math.floor(x + (dx - dz * k) * s), t = map[ty] && map[ty][tx];
          if (t && t.t === TERRAIN.FOREST && t.res > 60 && fog[ty][tx]) return true; if (!orbit) break; }
        return false; };
      const twin = (o, i, mat, geo) => xTwin(o, geo, mat, i - 2);
      for (const rec of solids.values()) {
        const b = rec.obj && rec.obj.visible && rec.obj.userData.bid != null ? entitiesById.get(rec.obj.userData.bid) : null; if (!b) continue;
        let hid = false; if (rec.crowned !== undefined && (frame + b.id) & 7) hid = rec.crowned;
        else { for (let y = 0; y < b.h && !hid; y++) for (let x = 0; x < b.w && !hid; x++) hid = crowned(b.x + x + 0.5, b.y + y + 0.5); rec.crowned = hid; }
        if (!hid) continue;
        rec.obj.updateWorldMatrix(true, true);
        const still = rec.site || rec.dmg ? null : wholeTwin(rec.obj); if (still) { twin(rec.obj, 0, M.maskB, still.mask); if (still.rim) twin(rec.obj, 1, M.rimBOf(b.team), still.rim); }
        rec.obj.traverseVisible(o => {
          if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.geometry.attributes.position || (still && still.of.has(o.geometry) && o.parent === rec.obj)) return;
          twin(o, 0, M.maskB, o.geometry);
          if (!(o.material && o.material.side === THREE.BackSide)) twin(o, 1, M.rimBOf(b.team), smoothNormals(o.geometry));
        });
      }
      // …and the piece being placed (a piece that can't go there: red, as its ghost)
      if (ghost && ghost.g.visible) { ghost.g.updateWorldMatrix(true, true);
        ghost.g.traverseVisible(o => { if (!o.isMesh || !o.geometry.attributes.position) return;
          twin(o, 0, M.maskB, o.geometry); twin(o, 1, M.rimBOf(o.userData.ghostBad ? 'bad' : myTeam), smoothNormals(o.geometry)); }); }
    }
    for (const k in twinPool) for (let i = twinsUsed[k]; i < twinPool[k].length && twinPool[k][i].visible; i++) twinPool[k][i].visible = false;
  }
  // The 2D selection outline: a white rim just outside the selected shapes' ink, any team, over everything — the
  // x-ray's method with the depth test off. Twins in the selection group (drawn last): the body and its ink shell
  // mark the stencil, then a wider shell paints white everywhere else. A unit's wider shell is its ink shell pushed
  // further (screenHull); a building (no pushable shell) uses its own surfaces with the corner directions averaged.
  let selG = null; const sTwins = new Map(), smoothGeos = new WeakMap(); // source mesh → [mask twin, rim twin]
  function smoothNormals(geo){ // the geometry with every vertex's normal averaged over the faces meeting at its position
    let g = smoothGeos.get(geo); if (g) return g;
    g = geo.clone(); const P = g.attributes.position, N = g.attributes.normal; if (!N) { smoothGeos.set(geo, geo); return geo; }
    const acc = new Map(), key = i => Math.round(P.getX(i) * 1e4) + ',' + Math.round(P.getY(i) * 1e4) + ',' + Math.round(P.getZ(i) * 1e4);
    for (let i = 0; i < P.count; i++) { const k = key(i); let a = acc.get(k); if (!a) acc.set(k, a = [0, 0, 0, []]);
      const n = [N.getX(i), N.getY(i), N.getZ(i)]; if (!a[3].some(q => q[0] * n[0] + q[1] * n[1] + q[2] * n[2] > 0.999)) { a[3].push(n); a[0] += n[0]; a[1] += n[1]; a[2] += n[2]; } }
    const out = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) { const a = acc.get(key(i)); out.set([a[0], a[1], a[2]], i * 3); }
    g.setAttribute('normal', new THREE.BufferAttribute(out, 3)); smoothGeos.set(geo, g); return g;
  }
  function updateSelection(){
    if (!selG) {
      selG = new THREE.Group(); selG.renderOrder = 20; scene.add(selG);
      const m = o => { const x = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, stencilWrite: true, stencilRef: 2, side: THREE.DoubleSide, forceSinglePass: true, ...o }); noShadow(x);
        x.onBeforeCompile = function(){}; x.onBeforeCompile.fow = true; return x; };
      const mark = { colorWrite: false, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp }, paint = { color: '#ffffff', stencilFunc: THREE.NotEqualStencilFunc };
      const fowOff = x => { x.onBeforeCompile.fow = true; return x; };
      selG.userData = { mask: m(mark), maskInk: fowOff(screenHull(m(mark), HULL, 1.5)),                 // the ink shell as drawn (hullUnionMat's push)
        rimU: fowOff(screenHull(m(paint), HULL * 2.2, 3)), rimB: fowOff(screenHull(m(paint), HULL * 2.5, 3)) };
    }
    const M = selG.userData, used = new Set();
    selG.visible = world || rehearsing; for (const pr of sTwins.values()) for (const t of pr) if (t) t.visible = false; // shown again below if still wanted
    const twin = (o, i, mat, geo) => { let pr = sTwins.get(o); if (!pr) sTwins.set(o, pr = []);
      let t = pr[i]; mat = skinnedTwin(mat, o.isSkinnedMesh);
      if (!t || t.geometry !== geo) { if (t) selG.remove(t);
        if (o.isSkinnedMesh) { t = new THREE.SkinnedMesh(geo, mat); t.boundingSphere = rigSphere(); t.bindMode = 'detached'; t.bind(o.skeleton, o.bindMatrix); } else t = new THREE.Mesh(geo, mat);
        t.matrixAutoUpdate = false; t.matrixWorldAutoUpdate = false; t.frustumCulled = false; t.renderOrder = i; pr[i] = t; selG.add(t); }
      t.material = mat; t.matrix.copy(o.matrixWorld); t.matrixWorld.copy(o.matrixWorld); t.visible = true; };
    if (world || rehearsing) for (const s of selected) {
      if (!s || s.hp <= 0 || s.garrisonedIn || (s.id === followId && mode === 'eye')) continue;
      // (the sea dragon: its body marked, its ink shell rimmed — not its shadow, nor what of it shows through the sea)
      if (s.utype === 'seadragon') { const r = seadragons.get(s.id); if (r && r.obj.visible) { const { body, hull } = r.obj.userData; r.obj.updateWorldMatrix(true, true);
        twin(body, 0, M.mask, body.geometry); twin(hull, 0, M.maskInk, hull.geometry); twin(hull, 1, M.rimU, hull.geometry); used.add(body); used.add(hull); } continue; }
      const bld = s.type === 'building', rec = bld ? solids.get(s.id) : villagers.get(s.id) || animals.get(s.id), root = rec && rec.obj;
      if (!root || !root.visible) continue;
      // (a boat's crew are models of their own: outlined with it, one shape)
      const roots = [root, ...((rec.crews || []).map(r => r.obj).filter(o => o && o.visible))];
      for (const r of roots) r.updateWorldMatrix(true, true);
      for (const r of roots) r.traverseVisible(o => {
        if (!o.isMesh || o.isInstancedMesh || !o.geometry.attributes.position || isGlow(o)) return;
        const shell = o.material && o.material.side === THREE.BackSide, vw = o.geometry.userData.views;
        if (vw && !bld) { twin(o, 0, M.maskInk, vw.hull); twin(o, 1, M.mask, vw.body); twin(o, 2, M.rimU, vw.hull); }   // (a rig's one mesh: its shell and its body)
        else if (shell && !bld) { twin(o, 0, M.maskInk, o.geometry); twin(o, 1, M.rimU, o.geometry); }  // a unit's ink shell: its ink marked, the rim pushed wider
        else if (shell) twin(o, 0, M.mask, o.geometry);                                                  // a building's ink shell: marked (the rim starts past it)
        // (a gate's wall sections are the adjoining run's, not the gate: marked — no rim across them — but not outlined)
        // (a building going up: its outline round its footprint alone — not round every scaffold pole and fence post)
        else { twin(o, 0, M.mask, o.geometry); if (bld && !(o.userData.arm && isGateBtype(s.btype)) && (s.complete || o.name === 'plate' || isTowerBtype(s.btype))) twin(o, 1, M.rimB, smoothNormals(o.geometry)); }
        used.add(o);
      });
    }
    // a picked resource (input.js selectedResource): outlined as a building — its standing parts, each instance a
    // stand-in at that instance's matrix; a school (fish swim: no standing art), a flat slab over its tile
    const r = world && !selected.length ? selectedResource() : null;
    if (r) for (const o of resProxies(r)) { twin(o, 0, M.mask, o.geometry); twin(o, 1, M.rimB, smoothNormals(o.geometry)); used.add(o); }
    for (const [o, pr] of sTwins) if (!used.has(o)) { for (const t of pr) if (t) selG.remove(t); sTwins.delete(o); }
  }
  const resProxy = new Map(); let resSlab = null;   // (kept: a twin is keyed by its source, so one per instance, reused)
  function resProxies(r){
    const ti = r.y * MAP + r.x, out = [], get = (k, geo) => { let o = resProxy.get(k); if (!o) resProxy.set(k, o = { isMesh: true, geometry: geo, matrixWorld: new THREE.Matrix4() }); o.geometry = geo; return o; };
    if (r.relic) { const g = relicObjs[relics.indexOf(r.relic)]; if (g) { g.updateWorldMatrix(true, true); g.traverse(o => { if (o.isMesh && !(o.material.side === THREE.BackSide)) out.push(o); }); } return out; }
    if (r.t === TERRAIN.FISH) { resSlab = resSlab || new THREE.BoxGeometry(1, 0.03, 1);
      const o = get('slab', resSlab); o.matrixWorld.makeTranslation(r.x + 0.5, 0.015, r.y + 0.5); return [o]; }
    for (const n of RES_PARTS) { const f = feat[n]; if (!f) continue;
      for (let i = 0; i < f.n; i++) if (f.tiles[i] === ti) { const o = get(n + ':' + i, f.mesh.geometry); f.mesh.getMatrixAt(i, o.matrixWorld); o.matrixWorld.premultiply(f.mesh.matrixWorld); out.push(o); } }
    return out;
  }
  // The building being placed, as its real model in a see-through green (fits) or red (doesn't), on the hovered tile;
  // a wall drag, a box per tile.
  let ghost = null;
  function updateGhost(){
    const sig0 = ghostSig; ghostAt = new Map(); ghostSig = '';
    try { updateGhostArt(); } finally { if (ghostSig !== sig0) lastStatic = 0; }   // (the standing walls are redrawn with it — and without, when it goes)
  }
  function updateGhostArt(){
    if (ghost) ghost.g.visible = false;
    if (!placing || !hoverXY) return;
    // As 2D (drawGhost, render-fx.js): the real piece, see-through in its own colours; no ground tint (it read as a
    // shadow) — a piece that can't go there is tinted red instead
    const t0 = pick(hoverXY.x, hoverXY.y).tile, b = BLDGS[placing];
    // (the scenario editor places free of the ages, units blocking — the 2D's drawGhost and its own placement test alike)
    const fits = (x, y) => canPlace(placing, x, y, myTeam, window.__editorMode, window.__editorMode);
    const fake = (x, y, w, h) => ({ id: -1, type: 'building', btype: placing, x, y, w, h, team: myTeam, complete: true, hp: b.hp, maxHp: b.hp, buildProgress: 0, buildTime: 200, gateProgress: 0 });
    let pieces, ok;
    if (isWallBtype(placing) && window.isDraggingWall && window.wallDragStart) {   // a run of wall: every tile, linked to each other and to the walls there
      const tiles = getWallElbowTiles(window.wallDragStart, window.wallDragCorner || window.wallDragEnd, window.wallDragEnd).slice(0, 256);
      pieces = tiles.map((t, i) => ({ ...fake(t.x, t.y, 1, 1), id: -1 - i, ok: fits(t.x, t.y) })); ok = true;
    } else {                                                             // one piece; a gate at the footprint it'd really take along the wall run (gateFootprint)
      let ox = t0.x, oy = t0.y, bw = b.w, bh = b.h;
      if (isGateBtype(placing)) { const fp = gateFootprint(t0.x, t0.y, (tx, ty) => gateBaseAt(tx, ty, placing, myTeam)); ox = fp.ox; oy = fp.oy; bw = fp.gw; bh = fp.gh; }
      ok = fits(t0.x, t0.y);
      pieces = [{ ...fake(ox, oy, bw, bh), ok }];
    }
    if (isWallBtype(placing) || isGateBtype(placing) || isTowerBtype(placing)) for (const p of pieces) if (ok && p.ok !== false) {
      for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) ghostAt.set(y * MAP + x, p); ghostSig += p.x + ',' + p.y + ',' + p.w + ',' + p.h + ';'; }
    if (ghostSig) ghostSig = placing + ':' + ghostSig;
    const key = placing + ':' + ageBonus(myTeam) + ':' + ok + ':' + pieces.map(p => p.x + ',' + p.y + ',' + p.w + ',' + p.h + ',' + p.ok).join(';') + (placing === 'DOCK' ? ':' + dockFrame(pieces[0]).side : placing === 'MCAMP' ? ':' + campLook(pieces[0]) : '');   // (a Dock faces its shore)
    if (!ghost || ghost.key !== key) {
      if (ghost) dropGhost();
      const g = new THREE.Group(), parts = [];
      if (isWallBtype(placing) || isGateBtype(placing)) {
        // Links as 2D's ghost overlay: to the other ghost tiles and (a valid piece only) the walls already there
        const at = new Map(); for (const p of pieces) for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) at.set(y * MAP + x, p);
        const look = (x, y) => at.get(y * MAP + x) || (ok ? occupantAt(x, y) : null);
        // (a piece that fits is on ghostAt: the walls behind it draw their own slab toward it, as they will)
        for (const p of pieces) { const o = wallModel(p, wallArms(p, look, n => ghostAt.has(p.y * MAP + p.x) ? !isTowerBtype(n.btype) : at.has(n.y * MAP + n.x) && n.btype === placing)).obj; g.add(o); parts.push([o, p.ok]); }
      } else {
        const p = pieces[0];
        try { MODELS[placing](g, { ...p, x: 0, y: 0, at: { x: p.x, y: p.y } }); } catch (err) { boxAt(g, '#ffffff', 0, 0, p.w, p.h, 0, 0.5); }   // (at: its spot — a Dock reads its shore there)
        g.traverse(o => { if (o.userData.look) campMove(o); });   // (a camp's moving parts, at rest)
        g.position.set(p.x, 0, p.y); parts.push([g, ok]);
      }
      // see-through in its own colours (2D: the art at 55%); outline shells and the TC's under-deck shade sheets hidden — a
      // see-through part would show the shells, and a shade made 70% opaque read as a black wall
      const RED = new THREE.Color('#ff3020'), level = standsLevel({ type: 'building', btype: placing }) ? { value: new THREE.Vector2(pieces[0].x + pieces[0].w / 2, pieces[0].y + pieces[0].h / 2) } : null;
      for (const [part, good] of parts) part.traverse(o => {
        if (o.isMesh && (HULL_MATS.has(o.material) || o.material === tcShadeMat)) { o.visible = false; return; }
        if (!o.material) return;
        const own = m => { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.transparent = true; c.opacity = o.isMesh ? 0.7 : 0.35;
          if (!good && c.color) c.color.lerp(RED, 0.65); return level ? levelMat(c, level) : c; };
        o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
        o.userData.ghostOwn = true; o.userData.ghostBad = !good; o.renderOrder = 5;
      });
      scene.add(g); ghost = { g, key };
    }
    ghost.g.visible = true;
  }
  function dropGhost(){
    scene.remove(ghost.g);
    ghost.g.traverse(o => { if (o.geometry && o.geometry.userData.own) o.geometry.dispose(); if (o.userData.ghostOwn) [].concat(o.material).forEach(m => m.dispose()); });
    ghost = null;
  }

  function ensurePip(){
    if (pip) return;
    const st = document.createElement('style');
    st.textContent = `
#pov-pip{position:fixed;right:10px;z-index:40;width:min(46vw,420px);aspect-ratio:16/10;display:none;
  border:2px solid #d8c9a0;border-radius:6px;overflow:hidden;background:#000;box-shadow:0 4px 16px rgba(0,0,0,.5)}
#pov-pip.world{left:0;right:0;width:auto;aspect-ratio:auto;border:0;border-radius:0;box-shadow:none;z-index:6}
#pov-pip canvas{width:100%;height:100%;display:block;touch-action:none}
#pov-pip .pov-bar{position:absolute;top:0;left:0;right:0;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;align-items:center;
  padding:4px 6px;font:12px sans-serif;color:#fff;background:linear-gradient(rgba(0,0,0,.6),transparent);pointer-events:none}
#pov-pip.world .pov-bar{justify-content:flex-start;right:auto;background:none;font-size:13px;padding:6px 8px}
#pov-pip .pov-title{flex:1 0 auto;white-space:nowrap}
#pov-pip.world .pov-title{flex:0 0 auto;text-shadow:0 1px 2px #000}
#pov-pip .pov-btn{pointer-events:auto;cursor:pointer;padding:3px 7px;border-radius:4px;background:rgba(0,0,0,.45);
  border:1px solid rgba(216,201,160,.6);white-space:nowrap;user-select:none}
#pov-pip .pov-hint{position:absolute;bottom:14px;left:50%;transform:translateX(-50%);padding:5px 12px;border-radius:14px;
  font:13px sans-serif;color:#fff;background:rgba(0,0,0,.45);pointer-events:none;white-space:nowrap}
#pov-pip .pov-joy{position:absolute;left:24px;bottom:24px;width:120px;height:120px;border-radius:50%;
  background:rgba(0,0,0,.25);border:2px solid rgba(255,255,255,.5);touch-action:none}
#pov-pip .pov-joy i{position:absolute;left:35px;top:35px;width:50px;height:50px;border-radius:50%;background:rgba(255,255,255,.6)}
#pov-pip .pov-act{position:absolute;right:28px;bottom:36px;width:84px;height:84px;border-radius:50%;display:flex;
  align-items:center;justify-content:center;font:bold 15px sans-serif;color:#fff;background:rgba(160,40,30,.7);
  border:2px solid rgba(255,255,255,.6);touch-action:none;user-select:none}`;
    document.head.appendChild(st);
    pip = document.createElement('div');
    pip.id = 'pov-pip';
    pip.innerHTML = '<div class="pov-bar"><span class="pov-title"></span>'
      + '<span class="pov-btn" data-a="full" title="Switch between the 2D map and the 3D world view"></span>'
      + '<span class="pov-btn" data-a="close" title="Close">✕</span></div>'
      + '<div class="pov-hint"></div>'
      + '<div class="pov-joy"><i></i></div><div class="pov-act">ACT</div>';
    titleEl = pip.querySelector('.pov-title');
    const b = a => pip.querySelector(`[data-a="${a}"]`);
    btnFull = b('full'); btnClose = b('close');
    hintEl = pip.querySelector('.pov-hint'); joyEl = pip.querySelector('.pov-joy'); actEl = pip.querySelector('.pov-act');
    const knob = joyEl.querySelector('i');
    const joyMove = ev => {
      const r = joyEl.getBoundingClientRect(), R = r.width / 2;
      let dx = (ev.clientX - r.left - R) / R, dy = (ev.clientY - r.top - R) / R;
      const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
      joy.x = dx; joy.y = dy;
      knob.style.transform = `translate(${dx * 35}px,${dy * 35}px)`;
    };
    joyEl.addEventListener('pointerdown', ev => { joyEl.setPointerCapture(ev.pointerId); joyMove(ev); });
    joyEl.addEventListener('pointermove', ev => { if (joyEl.hasPointerCapture(ev.pointerId)) joyMove(ev); });
    const joyEnd = () => { joy.x = joy.y = 0; knob.style.transform = ''; };
    joyEl.addEventListener('pointerup', joyEnd); joyEl.addEventListener('pointercancel', joyEnd);
    actEl.addEventListener('pointerdown', ev => { actEl.setPointerCapture(ev.pointerId); const e = entitiesById.get(followId); actHeld = true; if (e) actNow(e); });
    for (const t of ['pointerup', 'pointercancel']) actEl.addEventListener(t, () => { actHeld = false; });
    btnFull.onclick = () => { if (world) povClose(); else openWorld(); rememberView(); };
    btnClose.onclick = () => povClose();
    document.body.appendChild(pip);
    window.addEventListener('resize', () => { if (renderer && pip.style.display !== 'none') setWorld(world); });
    // Steering keys (and the world view's arrows) are caught before input.js's handlers.
    const typing = ev => ev.target && /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName); // e.g. MP chat
    window.addEventListener('keydown', ev => {
      if (!pip || pip.style.display === 'none' || typing(ev)) return;
      const k = ev.key.toLowerCase();
      if (steering) {
        if (ev.key === 'Escape') { if (world) leaveToMap(); else povClose(); }
        else if (STEER_KEYS[k]) held.add(STEER_KEYS[k]);
        else if (ev.key === ' ') { // held: the auto-repeat is ignored — actHeldTick keeps the rhythm (a repeat would restart the swing)
          if (!ev.repeat) { const e = entitiesById.get(followId); actHeld = true; if (e) actNow(e); } }
        else return;
      } else if (ev.key === 'Escape' && world && followId != null && mode !== 'orbit') leaveToMap();   // on another's unit (not driving): Esc still leaves
      else return;
      ev.stopPropagation(); ev.preventDefault();
    }, true);
    window.addEventListener('keyup', ev => {
      const k = ev.key.toLowerCase();
      if (ev.key === ' ') actHeld = false;
      if ((STEER_KEYS[k] && held.delete(STEER_KEYS[k])) || (steering && ev.key === ' ')) { ev.stopPropagation(); ev.preventDefault(); } // Space's key-up would click a focused HUD button
    }, true);
    window.addEventListener('blur', () => { held.clear(); actHeld = false; });
  }
  // Wire the world view's pointer input to the canvas (once the renderer exists).
  function wireCanvas(){
    const cv = renderer.domElement;
    if (cv.__wired) return; cv.__wired = true;
    cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', onUp);
    cv.addEventListener('contextmenu', ev => ev.preventDefault());
    cv.addEventListener('pointerleave', () => { hoverXY = null; });
    cv.addEventListener('wheel', ev => { // the 2D rules: pinch/ctrl or a wheel notch zooms, a trackpad two-finger swipe pans (the map camera, which the 3D view follows)
      if (!world) return; ev.preventDefault();
      if (followId != null && mode === 'eye') { if (ev.deltaY > 0) zoomOut(false, wheelBy(ev)); else zoomPush = 0; return; }                         // in its eyes: out, back behind it
      if (followId != null && mode !== 'orbit') { // riding a character: any scroll / pinch zooms the chase camera
        if (ev.deltaY < 0 && chaseK <= CHASE_MIN) { zoomIn(false, wheelBy(ev)); return; }                                       // in past its nearest: into its eyes
        zoomPush = 0; chaseK = Math.max(CHASE_MIN, Math.min(CHASE_MAX, chaseK * Math.exp(Math.sign(ev.deltaY) * wheelBy(ev) * CHASE_PER_DELTA))); return; }
      if (!ev.ctrlKey && isTrackpadWheel(ev)) { camX += ev.deltaX / ZOOM; camY += ev.deltaY / ZOOM; clampCamera(); window.cameraFollowId = null; return; }
      if (mode === 'orbit') { zoomPush = 0; zoomBy *= ev.deltaY < 0 ? 1 / 1.02 : 1.02; zoomAt = { x: ev.clientX, y: ev.clientY }; } // a fixed 2% a step, as 2D; applied next frame
    }, { passive: false });
  }

  function startLoop(check){
    loadThree().then(() => {
      if (!check()) return; // closed or switched while loading
      if (!renderer) initScene();
      wireCanvas(); resize();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(loop);
    }).catch(err => {
      console.error('POV 3D: three.js failed to load', err);
      if (typeof showMsg === 'function') showMsg('3D view unavailable');
      povClose();
    });
  }
  // The corner window on a unit (the 👁 button / V), or — in the world view — anchor to it and look through its eyes.
  // No mode switch: the corner window rides behind its unit; the world view zooms between its map camera and a unit's eyes.
  function povOpen(id){
    const e = entitiesById.get(id);
    if (!e || e.type !== 'unit') return;
    if (world) { blendMs = BEHIND_MS; anchorTo(e); mode = 'chase'; refreshButtons(); return; }   // (the swing round in behind it: unhurried)
    ensurePip();
    follow(e); eye = null; mode = 'chase';
    pip.style.display = 'block';
    setWorld(false);
    startLoop(() => followId === e.id);
  }
  // The 3D world view (the 2D/3D toggle): anchored to the selected unit, if one.
  // atStart: a match opening in 3D shows its black backdrop while the first frame builds — not a flash of the 2D map.
  function openWorld(atStart){
    endRehearsal();
    ensurePip();
    followId = null; eye = null; mode = 'orbit';                                // the 2D view's camera carries over (a 2D follow too)
    distFromZoom();                                                             // …and its zoom
    unrevealed = true; openedAt = performance.now(); pip.style.visibility = atStart ? '' : 'hidden';          // mid-game: the 2D map stays up until the first 3D frame is drawn (no black while loading)
    // mid-game, the match's warm-up (every kind of building made and thrown away) isn't spent in this first frame: the
    // view's own buildings are built whole (unrevealed), the rest of the warm-up one kind a frame after (drawFrame)
    if (!atStart && warmFrames > 0) { warmFrames = 0; warmedKinds.clear(); warmQueue.length = 0; prewarmShapes(); }
    if (atStart && renderer) renderer.clear();                                  // a rematch: never the last match's final frame
    fadeIn = !!atStart;
    if (fadeIn) { const mm = document.getElementById('minimap-wrap'); if (mm) { mm.style.transition = 'none'; mm.style.opacity = '0'; } } // arrives with the first frame
    pip.style.display = 'block';
    setWorld(true);
    startLoop(() => world);
  }

  function povClose(){
    setSteering(false);
    if (unrevealed) { unrevealed = false; pip.style.visibility = ''; if (renderer) renderer.domElement.style.opacity = ''; }
    if (fpDimmed) { fpDimmed = false; const mw = document.getElementById('minimap-wrap'); if (mw) mw.classList.remove('fp-active'); }
    if (document.pointerLockElement) document.exitPointerLock();
    cancelAnimationFrame(raf); raf = 0;
    followId = null;
    if (pip) { pip.style.display = 'none'; setWorld(false); }
    drag = null; ptrs.clear(); if (boxEl) boxEl.style.display = 'none';
    if (!scene) return;
    dropUnits();
    dropBuildings();
  }
  // Every per-entity model and its viewer state, keyed by id: a new world reuses ids, so a kept entry would dress the
  // new entity in the old one's model, team and pose.
  function dropUnits(){
    for (const a of animals.values()) dropSolid(a);
    animals.clear();
    for (const r of seadragons.values()) dropSolid(r);
    seadragons.clear();
    for (const m of ringPool) { scene.remove(m); m.material.dispose(); } ringPool.length = 0;
    for (const L of keptModels.values()) for (const g of L) dropSolid({ obj: g });
    keptModels.clear();
    for (const v of villagers.values()) dropVillager(v);
    villagers.clear();
    for (const m of rigPool.values()) for (const L of m.values()) for (const r of L) disposeRig(r);
    rigPool.clear();
    for (const r of corpseModels.values()) dropCorpse(r);
    corpseModels.clear();
    dropFalls();
    for (const [id, r] of vilCorpses) { dropVillager(r); scene.remove(r.blood); r.blood.geometry.dispose(); r.blood.material.dispose(); }
    vilCorpses.clear(); for (const r of boatWrecks.values()) dropWreck(r); boatWrecks.clear(); for (const r of crewRigs.values()) dropVillager(r); crewRigs.clear();
    tickPos.clear(); farmLive.clear(); lastPh.clear();
  }

  // Toggle for the selected unit: open, switch to it, or close if already on it (the world view: its eyes, or back to orbit).
  function povToggle(id){
    if (world) { if (followId === id) unfollow(); else povOpen(id); return; }
    if (followId === id) povClose(); else povOpen(id);
  }

  window.povOpen = povOpen;
  window.povClose = povClose;
  window.povToggle = povToggle;
  // The player's view choice, kept across reloads (localStorage 'aoeView'); the URL's ?view= wins, and automated
  // browsers ignore the stored one (the battery's default stays 2D)
  function preferredView(){
    const v = new URLSearchParams(location.search).get('view');
    if (v || navigator.webdriver) return v;
    try { return localStorage.getItem('aoeView'); } catch (e) { return null; }
  }
  function rememberView(v = world ? '3d' : '2d'){ try { localStorage.setItem('aoeView', v); } catch (e) {} }
  window.preferredView = preferredView;
  // Options → View: switch now in a match, else just remember it for the next one
  window.setViewMode = v => { if (gameStarted && (v === '3d') !== world) toggleView3D(); else rememberView(v); };
  window.toggleView3D = () => { if (world) povClose(); else openWorld(); rememberView(); };
  // A match (or a loaded save) opens in the view the player last switched to — the 3D world view until they pick one.
  // ?view=2d|3d overrides; automated browsers (the test battery drives the 2D map) default to 2D.
  // saved: a loaded game — a whole town to build, so the 2D map shows till its first 3D frame is whole, as a switch's does.
  window.enterDefaultView = saved => {
    endRehearsal();
    warmFrames = 2;                                                             // every match start, the world already open (a rematch) or not
    eye = null; camFrom = null; camLast = null;                                 // a new match CUTS to its base (no glide from the last match's view)
    const v = preferredView();
    if (!world && (v ? v !== '2d' : !navigator.webdriver)) openWorld(!saved);
  };
  window.povWorld = () => world;
  // The map behind the menu, drawn in 3D out of sight, a frame now and then: what a match's first minute draws — its
  // shaders above all — is made here, a piece at a time, not in one long stop as the match opens. Dropped when done, or
  // when a match starts (its programs are kept).
  let rehearsing = false;
  function rehearse(){
    if (rehearsing || gameStarted || world || !entities.length) return;
    if (!teamAge) resetTeamAge(); if (!teamTechs) resetTeamTechs();   // (as a match's start sets them)
    rehearsing = true; let quiet = 0; const until = performance.now() + 30000;
    followId = null; eye = null; mode = 'orbit'; distFromZoom();
    warmedKinds.clear(); warmQueue.length = 0; prewarmDragon(); prewarmShapes();
    for (const btype of ['HOUSE', 'LCAMP', 'MCAMP', 'MILL', 'BARRACKS']) for (const whole of [true, false]) warmQueue.push({ btype, hurt: false, whole, team: myTeam, age: 0 });   // (what's built first)
    pip.style.visibility = 'hidden'; pip.style.display = 'block'; pip.classList.add('world'); resize();
    // (the menu's map lies in the dark: for these frames only, the start is seen, the land round it explored, all of it selected)
    const tc = entities.find(e => e.btype === 'TC' && e.team === myTeam) || entities[0];
    const lit = fog.map((row, y) => row.map((_, x) => { const d = Math.hypot(x - tc.x - 1.5, y - tc.y - 1.5); return d < 11 ? 2 : d < 16 ? 1 : 0; }));
    const picked = entities.filter(e => e.team === myTeam && e.type === 'unit').concat(tc);   // (and the selection's outline)
    const step = () => {
      if (!rehearsing) return;
      const left = notReady, dark = fog, sel = selected; lastLoad = -60;
      fog = lit; selected = picked; invalidateBuildingFogMemo();
      try { drawFrame(performance.now()); } catch (err) { console.error('3D rehearsal', err); endRehearsal(); }
      finally { fog = dark; selected = sel; invalidateBuildingFogMemo(); }
      quiet = notReady === left && !bldLeft && !warming && !warmQueue.length ? quiet + 1 : 0;
      if (quiet > 5 || performance.now() > until) endRehearsal(); else setTimeout(step, 50); };
    setTimeout(step, 50);
  }
  function endRehearsal(){
    if (!rehearsing) return; rehearsing = false; keepPrograms();
    pip.style.display = 'none'; pip.style.visibility = ''; pip.classList.remove('world'); eye = null;
    dropUnits(); dropBuildings();
  }
  // Fetch three.js and set up the renderer and scene while the menu is up, so a match opens straight into 3D.
  // (not in the lab: it has a scene of its own, which this one would replace)
  if (preferredView() !== '2d' && !navigator.webdriver && !window.LabShell)
    window.addEventListener('load', () => setTimeout(() => loadThree().then(() => { ensurePip(); if (!renderer) initScene(); rehearse(); }).catch(() => {}), 500), { once: true });
  window.__povYaw = a => { if (a !== undefined) yaw = a; return yaw; }; // dev: the view's heading (tests; given one, sets it)
  window.__povAnimYaw = id => { const a = animals.get(id); return a ? a.yaw : null; }; // dev: an animal's drawn heading (tests)
  window.__pov3dScene = () => scene; // dev: profiling
  window.__povVM = (o, pitch, utype) => {
    if (o) {
      if (utype && UNIT_VM[utype]) Object.assign(UNIT_VM[utype], o);
      else { _vmOverride = _vmOverride || {}; Object.assign(_vmOverride, o); Object.assign(VM, o); }
    }
    if (pitch !== undefined) fpPitch = pitch;
    const v = villagers.get(followId);
    const u = followId != null && entitiesById.get(followId);
    const uCfg = (u && UNIT_VM[u.utype]) || {};
    return { ...VM, ...uCfg, ...(_vmOverride || {}), tilt: v && v.vmTilt, hands: v && v.fpHands, handL: v && v.fpHandL, handR: v && v.fpHandR, S: chh(-8), pose: v && v.lastPose, strike: v && v.fpStrike, mode, eyeView: eyeView(), camKey, blending: !!camFrom, cam: camera && camera.position.toArray().map(x => +x.toFixed(2)), unit: u && [+(u.x + 0.5).toFixed(2), +(u.y + 0.5).toFixed(2)] };
  }; // dev: tune the first-person viewmodel
  // The eye button: into character mode on a unit — the camera standing behind it (zoom in for its eyes) — opening
  // the world view if need be; again, back to the map.
  const inEyes = id => world && followId === id && mode !== 'orbit';
  window.povEyesUnit = () => world && mode !== 'orbit' ? followId : null;   // whose character mode, if any (the corner eye button)
  window.povEyes = (id, force = false) => {
    const u = entitiesById.get(id);
    if (!u || u.type !== 'unit' || u.hp <= 0) return;
    if (!force && inEyes(id)) { leaveToMap(); return; }
    if (!world) openWorld();
    blendMs = BEHIND_MS; anchorTo(u); mode = 'chase'; chaseK = 1; refreshButtons();
  };
  window.__povOnScreen = u => { if (!renderer) return false; _v3 = _v3 || new THREE.Vector3(); const [x, z] = drawnAt(u); _v3.set(x, 0.3, z).project(camera); return _v3.z < 1 && Math.abs(_v3.x) <= 1.05 && Math.abs(_v3.y) <= 1.05; };
  Object.defineProperty(window, '__povScene', { get: () => scene, configurable: true });   // dev
  window.__povProject = u => { _v3 = _v3 || new THREE.Vector3(); const [x, z] = drawnAt(u); return project(x, (PICK_H[u.utype] || 0.32), z); }; // dev: a unit's screen spot (tests)
  window.__povPick = (x, y) => { const p = pick(x, y); return { unit: p.unit && p.unit.id, building: p.building && p.building.id, resource: p.resource, map: p.map }; }; // dev: what a click there hits (tests)
  window.__povEyeNow = id => { window.povEyes(id, true); zoomIn(true); blendMs = 1; };   // dev: straight into a unit's eyes
  window.__povCam = () => camera.position.toArray().map(v => +v.toFixed(2)); // dev: the camera spot (tests)
  window.__povPose = id => { const v = villagers.get(id); return v ? v.lastPose + ':' + (v.lastLoad || '') : null; }; // dev: a villager's drawn pose and load
  window.__povFacing = id => { const v = villagers.get(id); return v ? +v.yaw.toFixed(2) : null; }; // dev: a unit's drawn heading (tests)
  window.__povDrawnAt = id => { const v = villagers.get(id); return v ? [v.x, v.z] : null; }; // dev: where a villager is drawn (tests)
  window.povFollowing = () => followId;
  window.povSteering = () => steering;
  // dev: what the people in the scene draw, by kind of part
  window.__povPeople = () => { const out = { n: 0 }; for (const v of villagers.values()) { if (!v.obj || !v.obj.visible) continue; out.n++;
    v.obj.traverseVisible(o => { if (!(o.isMesh || o.isLineSegments || o.isSprite)) return; const M = o.material;
      const k = o.isLineSegments ? 'lines' : o.isSprite ? 'sprite' : HULL_MATS.has(M) ? 'hull' : rigTeamMats.has(M.side + (M.userData.tc || '')) && M.userData.tc ? 'body' : M.vertexColors ? 'bodyPlain' : (o.isSkinnedMesh ? 'rig:' : 'loose:') + (M.map ? 'map' : M.userData.detail || '#' + M.color.getHexString()) + (M.transparent ? ':tr' : '');
      out[k] = (out[k] || 0) + 1; }); } return out; };
  window.__povRigMix = () => { const out = { templates: rigTemplates.size, meshes: 0, plain: 0, team: 0, detail: 0, hull: 0, lines: 0, other: 0 };
    for (const T of rigTemplates.values()) for (const m of T.meshes) { out.meshes++; const M = m.mat;
      if (m.lines) out.lines++; else if (HULL_MATS.has(M)) out.hull++; else if (tcSwaps.has(M)) out.team++; else if (M.isMeshLambertMaterial && !M.map && !M.userData.detail && !M.transparent) out.plain++; else if (M.userData.detail || M.map) out.detail++; else out.other++; }
    return out; }; // dev
  window.__povModelsOf = id => scene ? scene.children.filter(o => o.userData && o.userData.bid === id).map(o => ({ visible: o.visible, kids: o.children.length })) : null; // dev: the 3D models claiming building id (tests)
  window.__povBldParts = () => { const out = {}; for (const rec of solids.values()) { if (!rec.obj || !rec.obj.visible || rec.site || rec.dmg) continue; const e = entitiesById.get(rec.obj.userData.bid); if (!e) continue;
    const k = e.btype; if (out[k]) { out[k]._n++; continue; } const c = { _n: 1 }; rec.obj.traverseVisible(o => { if (!(o.isMesh || o.isLineSegments)) return; const t = o.isLineSegments ? 'lines' : HULL_MATS.has(o.material) ? 'hull' : (o.name || (o.parent && o.parent.name) || ((m => (m.vertexColors ? 'vc' : m.map ? 'map' : m.userData.detail ? 'd:' + m.userData.detail : (tcSwaps.has(m) ? 'tc' : '') + '#' + m.color.getHexString()) + (m.side === THREE.DoubleSide ? '/2' : '') + (m.transparent ? '/tr' : '') + (m.isMeshLambertMaterial ? '' : '/' + m.type))([].concat(o.material)[0]))); c[t] = (c[t] || 0) + 1; }); out[k] = c; } return out; }; // dev
  window.__povBldDraws = () => { const out = {}; for (const rec of solids.values()) { if (!rec.obj || !rec.obj.visible) continue; const k = rec.site ? 'site' : rec.dmg ? 'damaged' : rec.door ? 'gate' : 'finished';
    let n = 0; rec.obj.traverseVisible(o => { if (o.isMesh || o.isLineSegments) n++; }); const e = out[k] || (out[k] = { count: 0, draws: 0 }); e.count++; e.draws += n; } return out; }; // dev
  // dev: the frame's drawables (meshes and line sets in view of the scene graph — visible, not yet frustum-culled) by kind
  window.__povDraws = () => { const n = o => { let k = 0; if (o && o.visible) o.traverseVisible(c => { if ((c.isMesh || c.isLineSegments || c.isSprite) && c.layers.test(camera.layers)) k++; }); return k; };
    const sum = it => { let k = 0; for (const r of it) k += n(r.obj || r.sprite || r); return k; };
    const known = new Set(); for (const m of [solids, villagers, animals, corpseModels]) for (const r of m.values()) known.add(r.obj || r.sprite || r); known.add(xray); known.add(selG);
    const rest = {}; for (const c of scene.children) { if (known.has(c)) continue; const k = n(c); if (!k) continue; const M = [].concat(c.material || [])[0];
      const key = c.name || (c.isInstancedMesh ? 'inst' : c.isSprite ? 'sprite' : c.isLineSegments ? 'lines' : c.isMesh ? 'mesh:' + (M.map ? 'map' : M.type.replace('Material', '')) + (c.isSkinnedMesh ? ':skin' : '') + ':' + c.geometry.type.replace('Geometry', '') + (M.color ? '#' + M.color.getHexString() : '') + ':' + Object.keys(c.userData).join('.') : c.type + ':' + Object.keys(c.userData).join('.') + ':' + c.children.length); rest[key] = (rest[key] || 0) + k; }
    return { rest, buildings: sum(solids.values()), people: sum(villagers.values()), animals: sum(animals.values()), corpses: sum(corpseModels.values()), xray: n(xray), selection: n(selG), all: n(scene) }; };
  window.__povMem = () => { const sz = m => { let b = 0; for (const v of m.values()) { if (v && v.m) b += v.m.byteLength || 0; } return b; };
    let tv = 0; for (const T of rigTemplates.values()) tv += T.verts || 0; let cv = 0; for (const c of vilCache.values()) cv += c.verts || 0;
    return { rigSamples: rigSamples.size, rigSampleMB: +(sz(rigSamples) / 1048576).toFixed(1), rigTemplates: rigTemplates.size, templateVertsK: Math.round(tv / 1000), vilCache: vilCache.size, vilCacheVertsK: Math.round(cv / 1000),
      siteTpl: siteTemplates.size, siteTplVertsK: Math.round([...siteTemplates.values()].reduce((n, t) => { t.g.traverse(o => { if (o.geometry && o.geometry.attributes.position) n += o.geometry.attributes.position.count; }); return n; }, 0) / 1000), tickPos: tickPos.size, heading: heading.size, lastPh: lastPh.size, legMaps: legMaps.size, mats: mats.size, blobGeos: blobGeos.size, painted: painted.size, villagers: villagers.size }; }; // dev: cache sizes
  window.povStats = () => ({ frames: frame, notReady, unrevealed, jsMs: +stats.js.toFixed(2), glMs: +stats.gl.toFixed(2), units: villagers.size, animals: animals.size, buildings: solids.size, arrows: feat.shaft ? feat.shaft.n : 0, shadows: feat.shadow ? feat.shadow.mesh.count : 0, calls: renderer ? renderer.info.render.calls : 0, tris: renderer ? renderer.info.render.triangles : 0,
    programs: renderer ? renderer.info.programs.length : 0, geos: renderer ? renderer.info.memory.geometries : 0, tex: renderer ? renderer.info.memory.textures : 0 });   // (programs / geos / tex rising in a slow frame: what it was building)
})();
