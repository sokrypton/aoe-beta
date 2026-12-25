// ---- The animation lab's 3D view (lab.html?view=3d) ----
// js/pov3d.js's own models and animation on one subject.
(async () => {
  // page-shell injects the game's HUD (the core scripts need its canvas); the lab hides all of it.
  for (const el of [...document.body.children]) if (el.id !== 'lab-view' && el.tagName !== 'SCRIPT') el.style.display = 'none';
  labWorld();
  const KIT = window.__pov3dLab, THREE = await KIT.load(), $ = id => document.getElementById(id);
  const PERIOD = { idle: 4, walk: 1.1, flee: 0.62, carry: 1.1, barrow: 1.1, chop: 1.6, saw: 1.0, mine: 1.5, farm: 1.8, plow: 1.1, forage: 1.8, butcher: 0.9, build: 1.1, repair: 0.9, drop: 2.2, fight: 0.8, die: 8, wake: 12, attack: 1.3, gallop: 0.62, sleep: 5, graze: 3, roar: 1.6, 'going up': 10, open: 5, collapse: 5, breathe: 1.6, setup: 4, swim: 6, jet: 6, leap: 8.5, sail: 4, 'going up': 8 }; // seconds per cycle
  let t = 0, lastT = 0, fresh = true, clk = 0, settle = 0;
  const shell = LabShell('3d', {
    state: { angle: 'game', detail: 'game' }, hint: 'Drag to turn the view, scroll to zoom.',
    view: ({ row, choose, btn }) => [choose('angle', [['game', 'Game angle'], ['eye', 'Eye level'], ['top', 'Above']]), choose('detail', [['game', 'As played'], ['full', 'Full detail'], ['low', 'Far away']]), row(btn('Fit to view', 'Frame the subject again', () => { fresh = true; }))],
    change(S, was){
      if (S.unit !== was.unit || S.action !== was.action) { lastT = 0; if (!S.paused || S.unit !== was.unit) t = 0; }
      if (S.unit !== was.unit) fresh = true;
      if (S.dir !== was.dir || S.angle !== was.angle || (was.all && !S.all)) turn(S);
      if (S.load !== was.load) for (const k in T) if (T[k].rebuild) T[k].rebuild();
      if (S.unit !== was.unit || S.action !== was.action || S.detail !== was.detail) dropLive(); },
    // (a phase picked by hand: the clock runs on a moment, for what drops or eases into place)
    seek(p){ t = p; settle = 0.6; }, step(n){ t = (t + n / (TPS * period())) % 1; clk += n; } }), S = shell.S;
  // the models' own names for the panel's
  const loadOf = () => ({ meat: 'wool', wheat: 'food' }[S.load] || S.load), kindOf = () => S.action === 'sail' ? 'walk' : S.action;
  const period = () => S.unit === 'seadragon' && S.action === 'attack' ? 13 : S.action === 'die' && LAB_BOATS.includes(S.unit) ? wreckEnd(S.unit) / 1000 : PERIOD[S.action] || 4;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.localClippingEnabled = true; // construction sites
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  $('lab-view').appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9fc8e6');
  // The character view's calibrated light (pov3d initScene).
  scene.add(new THREE.AmbientLight('#ffffff', 0.69 * Math.PI));
  const sun = new THREE.DirectionalLight('#ffffff', Math.hypot(0.31, 0.36) * Math.PI); sun.position.set(0, 0.36, 0.31); scene.add(sun);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(3, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#5f9b4a' }));
  ground.position.y = -0.001; ground.material.depthWrite = false; ground.renderOrder = -1; scene.add(ground); // as the game's ground: drawn first, blocking nothing (outlines show under feet)
  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 200), PITCH = { game: Math.PI / 6, eye: 0.1, top: 1.35 };
  const orbit = window.__labOrbit = { yaw: 0, pitch: 0, dist: 2.3, target: new THREE.Vector3(0.12, 0.33, 0) };   // (scripted cameras: __labOrbit)
  // A facing turns the camera, not the model: d as lab2d's, seen from the map's own side (yaw π/4 shows it heading south-east)
  function turn(S){ orbit.yaw = Math.PI / 4 * (1 + S.dir); orbit.pitch = PITCH[S.angle] ?? PITCH.game; }
  // dev: an orthographic camera (half-height h, world units) at the orbit's angle — for one-to-one comparisons with the
  // 2D art (its isometric view is yaw π/4, pitch 30°); null returns to the perspective camera
  let ortho = null, size = '';
  window.__labOrtho = h => { const k = camera.aspect; ortho = h ? new THREE.OrthographicCamera(-h * k, h * k, h, -h, 0.05, 50) : null; };
  const centre = new THREE.Vector3();   // (where the subject stands: its spot on the map, or the origin)
  const placeCam = () => {
    const V = shell.view(), sz = [V.x, V.y, V.w, V.h].join();
    if (sz !== size && V.w > 0 && V.h > 0) { size = sz; Object.assign($('lab-view').style, { left: V.x + 'px', top: V.y + 'px', width: V.w + 'px', height: V.h + 'px' }); renderer.setSize(V.w, V.h); camera.aspect = V.w / V.h; camera.updateProjectionMatrix(); fresh = true; }
    const { yaw, pitch, dist } = orbit, target = orbit.target.clone().add(centre);
    camera.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * dist, target.y + Math.sin(pitch) * dist, target.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(target);
    if (ortho) { ortho.position.copy(camera.position); ortho.lookAt(target); }
  };
  // Frame what is on stage: its box, whole, whatever the view's shape. (A skinned rig has no box of its own: by its kind.)
  const BOX = { villager: [0.62, 0.6], militia: [0.62, 0.62], spearman: [0.68, 0.62], archer: [0.62, 0.6], scout: [0.95, 0.85], knight: [1, 0.9], seadragon: [3.4, 1] };
  const frameOn = o => { let r, y; const b = BOX[S.unit];
    if (b) [r, y] = b; else { const B = new THREE.Box3(); for (const g of [].concat(o)) { g.updateMatrixWorld(true); g.traverse(m => { const P = m.geometry && m.geometry.attributes.position; if (!P || P.count < 3) return;   // (an emptied part: a lone point at the map's corner)
        m.geometry.computeBoundingBox(); B.union(new THREE.Box3().copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld)); }); } const s = B.getSize(new THREE.Vector3()); r = s.length() / 2; y = s.y; }
    const half = THREE.MathUtils.degToRad(camera.fov / 2), f = Math.min(1, camera.aspect);
    orbit.target.set(0, y * 0.45, 0); orbit.dist = r * 1.12 / Math.sin(half) / f; fresh = false;
    ground.scale.setScalar(S.unit === 'seadragon' ? 6 : Math.max(1, r * 0.9)); };
  // Drag to orbit, wheel or pinch to zoom.
  const at = new Map(), cv = renderer.domElement, zoomBy = k => { orbit.dist = Math.max(0.6, Math.min(60, orbit.dist * k)); };
  const spread = () => { const [a, b] = [...at.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  cv.addEventListener('pointerdown', e => { at.set(e.pointerId, { x: e.clientX, y: e.clientY }); cv.setPointerCapture(e.pointerId); if (S.all) S.set({ all: false }); });
  cv.addEventListener('pointermove', e => { const p = at.get(e.pointerId); if (!p) return;
    if (at.size === 2) { const d = spread(); at.set(e.pointerId, { x: e.clientX, y: e.clientY }); zoomBy(d / Math.max(1, spread())); return; }
    orbit.yaw -= (e.clientX - p.x) * 0.008; orbit.pitch = Math.max(-0.2, Math.min(1.5, orbit.pitch + (e.clientY - p.y) * 0.006)); at.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, e => at.delete(e.pointerId));
  cv.addEventListener('wheel', e => { zoomBy(1 + e.deltaY * 0.001); e.preventDefault(); }, { passive: false });

  // Targets the tools really meet: each sits where its tool's head lands
  // (KIT.toolHead at the moment of impact), and reacts the way the material would.
  const up = new THREE.Vector3(0, 1, 0), bits = [], puffs = [];
  const burst = (at, dir, cols, n, spd = 1) => { // chips: tumble out, fall, settle, fade
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.014, 0.024), new THREE.MeshLambertMaterial({ color: cols[i % cols.length] })); m.position.copy(at); scene.add(m);
      bits.push({ m, v: dir.clone().multiplyScalar(0.5 * spd).add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 0.8).multiplyScalar(spd)), born: performance.now() });
    }
  };
  const dust = (at, n = 4) => { for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: '#cbb892', transparent: true, opacity: 0.7 }));
    m.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.12, 0.02, (Math.random() - 0.5) * 0.12)); scene.add(m); puffs.push({ m, born: performance.now() }); } };
  const T = {};
  { // chop → a tree: it shakes along the strike and settles; the crown lags; wood chips fly
    const tree = KIT.tree(), hit = KIT.toolHead('chop', 0.9999)[0], dir = new THREE.Vector3(-0.34, 0, -0.94).normalize();
    tree.root.position.set(hit.x + dir.x * tree.trunkR, 0, hit.z + dir.z * tree.trunkR);
    const axis = up.clone().cross(dir).normalize(); let at0 = -1e9;
    T.chop = { obj: tree.root, hit: now => { at0 = now; burst(hit, dir.clone().negate(), ['#d8b98a', '#b88a52'], 6); },
      tick: now => { const a = (now - at0) / 1000;
        tree.sway.quaternion.setFromAxisAngle(axis, a < 2 ? 0.07 * Math.exp(-a * 3.2) * Math.sin(a * 26) : 0);
        tree.crown.quaternion.setFromAxisAngle(axis, a < 2 ? 0.1 * Math.exp(-a * 2.4) * Math.sin(a * 18 - 0.8) : 0); } };
  }
  { // mine → a rock under the pick tip (gold, or stone with resource = stone): a sharp jolt, chips of the ore
    const hit = KIT.toolHead('mine', 0.9999)[0], holder = new THREE.Group(); let rock = null, at0 = -1e9, stone = false;
    const build = () => { if (rock) { holder.remove(rock); KIT.dispose(rock); } stone = S.load === 'stone'; rock = KIT.rock(stone); rock.position.set(hit.x + 0.08, 0, hit.z); rock.scale.y = Math.max(0.5, hit.y / 0.26); holder.add(rock); };
    T.mine = { obj: holder, rebuild: build, hit: now => { at0 = now; burst(hit, new THREE.Vector3(-1, 0.4, 0), stone ? ['#9d9d9d', '#bdbdbd', '#7c7c7c'] : ['#e8b90f', '#f5d44a', '#9d9d9d'], 7, 1.1); },
      tick: now => { const a = (now - at0) / 1000; rock.position.y = a < 0.3 ? -0.012 * Math.exp(-a * 14) * Math.cos(a * 60) : 0; } };
  }
  { // build → a post under the mallet's face: driven a little deeper each blow (it jolts), dust at its foot; a fresh one after five
    const st = KIT.stake(), hit = KIT.toolHead('build', 0.9999)[0]; let hits = 0, at0 = -1e9;
    st.g.position.set(hit.x, 0, hit.z); const top = hit.y - 0.3 - 0.012;          // the post's top just under the face at impact
    T.build = { obj: st.g, hit: now => { at0 = now; hits = (hits + 1) % 6; dust(new THREE.Vector3(hit.x, 0.01, hit.z), 5); },
      tick: now => { const a = Math.min(1, (now - at0) / 70); st.post.position.y = top - 0.02 * (hits ? hits - 1 + a : 0) - 0.004 * Math.sin(Math.min(1, (now - at0) / 150) * Math.PI); } };
  }
  { // farm → wheat in the scythe's path: each stalk bends away as the blade passes, then springs back
    const w = KIT.wheat(); const lean = w.stalks.map(() => ({ a: 0, v: 0 }));
    T.farm = { obj: w.g, tick: (now, dt) => {
      const blade = KIT.toolHead('farm', t);
      w.stalks.forEach((st, i) => {
        const L = lean[i], p = st.position; let push = 0, px = 0, pz = 0;
        for (const b of blade) { const d = Math.hypot(b.x - p.x, b.z - p.z); if (d < 0.09 && b.y < 0.2) { push = 1; px = p.x - b.x; pz = p.z - b.z; } }
        if (push) { L.a = Math.min(0.9, L.a + dt * 14); L.dir = Math.atan2(pz, px); }
        L.v += (-L.a * 60 - L.v * 6) * dt; L.a = Math.max(0, L.a + L.v * dt);            // a damped spring back up
        st.rotation.set(0, -(L.dir || 0), -L.a);
      }); } };
  }
  { // saw → a tree, the teeth biting its bark: sawdust sprays from the kerf, the tree shivers
    const tree = KIT.tree(), at = KIT.sawBlade(0); tree.root.position.set(at.x + tree.trunkR * 0.8, 0, at.z); let last = 0;
    T.saw = { obj: tree.root, tick: now => {
      if (now - last > 80) { last = now; burst(at, new THREE.Vector3(-0.6, -0.2, Math.sign(Math.cos(2 * Math.PI * t)) * 0.6), ['#e8cfa0', '#d8b98a'], 2, 0.4); }
      const q = 0.006 * Math.sin(now / 1000 * 40); tree.sway.rotation.set(q, 0, q * 0.6); } };
  }
  { // forage → a berry bush: it jiggles as each hand pushes in and plucks
    const b = KIT.bush();
    T.forage = { obj: b, tick: () => { const u = (t % 0.5) / 0.5, j = u > 0.35 && u < 0.65 ? Math.sin((u - 0.35) / 0.3 * Math.PI) : 0;
      b.rotation.set(0.04 * j * (t < 0.5 ? 1 : -1), 0, -0.03 * j); b.scale.setScalar(1 - 0.02 * j); } };
  }
  { // butcher → a sheep carcass: each jab jolts it and the meat comes off, down to the bones, then a fresh one
    const c = KIT.carcass(), tip = KIT.knifeTip('butcher'); let left = 1, at0 = -1e9;
    T.butcher = { obj: c.g, at: [[0.25, now => { at0 = now; left -= 0.035; if (left < -0.25) left = 1; c.set(Math.max(0, left));
        burst(tip, new THREE.Vector3(-0.5, 0.3, 0), left > 0.12 ? ['#f2eddd', '#e8e0cc'] : ['#b33', '#e8e0cc'], 2, 0.5); }]],
      tick: now => { const a = (now - at0) / 1000; c.g.position.y = a < 0.25 ? -0.006 * Math.exp(-a * 16) * Math.cos(a * 50) : 0; } };
    c.set(1);
  }
  { // repair → a plank wall: each blow shakes it and knocks out a puff of dust
    const w = KIT.wall(), hit = KIT.wallHit(); let at0 = -1e9;
    T.repair = { obj: w, hit: now => { at0 = now; dust(hit, 3); burst(hit, new THREE.Vector3(-0.6, 0.2, 0), ['#c8a878', '#a07850'], 2, 0.5); },
      tick: now => { const a = (now - at0) / 1000; w.position.x = a < 0.3 ? 0.004 * Math.exp(-a * 14) * Math.cos(a * 70) : 0; } };
  }
  { // drop → the pile: the logs land on it with a puff of dust
    const holder = new THREE.Group(), at = KIT.dropAt().setY(0.05); let pile = null;
    T.drop = { obj: holder, rebuild: () => { if (pile) { holder.remove(pile); KIT.dispose(pile); } pile = KIT.pile(loadOf()); holder.add(pile); }, at: [[0.66, () => dust(at, 6)]] };
  }
  { // fight → a straw dummy: each jab knocks it back on its post, straw flies
    const d = KIT.dummy(), tip = KIT.knifeTip('fight'); let at0 = -1e9;
    T.fight = { obj: d.root, at: [[0.25, now => { at0 = now; burst(tip, new THREE.Vector3(1, 0.3, 0), ['#e8d9a0', '#cdb98c'], 4, 0.6); }]],
      tick: now => { const a = (now - at0) / 1000; d.g.rotation.z = a < 1.5 ? -0.12 * Math.exp(-a * 4) * Math.cos(a * 14) : 0; } };
  }
  { // plow → the share turns the soil: clods and dust roll off it as it goes
    const share = KIT.plowShare(); let last = 0;
    T.plow = { obj: new THREE.Group(), tick: now => { if (now - last > 120) { last = now; burst(share, new THREE.Vector3(-0.3, 0.2, Math.random() < 0.5 ? -0.5 : 0.5), ['#6b4a2b', '#8a6440'], 2, 0.35); if (Math.random() < 0.4) dust(share, 1); } } };
  }
  { // die → dust where the body lands, and again as it gives way to bones
    const D = KIT.die, at = D.at();
    T.die = { obj: new THREE.Group(), at: [[D.land, () => dust(at, 7)], [D.skel, () => dust(at, 4)]] };
  }
  for (const k in T) { scene.add(T[k].obj); if (T[k].rebuild) T[k].rebuild(); }

  // What is on stage: a rig (as played), a built pose, an animal, or a building — one at a time.
  let current = null, key = '', animal = null, rig = {}, rigRoot = null;
  const dropPose = () => { if (current) { scene.remove(current); KIT.dispose(current); current = null; } key = ''; };
  const dropAnimal = () => { if (animal) { scene.remove(animal); KIT.dispose(animal); animal = null; } };
  const dropRig = () => { if (rigRoot) { scene.remove(rigRoot); rigRoot = null; } };
  // A building or a boat: a real one on the lab's map, drawn by the map's own code — all that moves on it there moves here
  let live = null, fell = false, liveT = 0;
  const LIVE = () => labIsBuilding(S.unit) || LAB_BOATS.includes(S.unit) && S.detail === 'game' && S.action !== 'die';
  function dropLive(again = false){ if (!live) return; live = null; labClear(false); KIT.map.clear(); if (!again) fresh = true; }
  const clearBits = () => { for (const L of [bits, puffs]) for (const c of L.splice(0)) { scene.remove(c.m); c.m.geometry.dispose(); c.m.material.dispose(); } };
  // A soldier's gear follows its age and the Blacksmith lines (soldierEquip's rules).
  const poseOpts = () => { const o = { load: loadOf(), tool: '', sails: S.tools, unit: S.unit === 'villager' ? undefined : S.unit, eq: LAB_SOLDIERS.includes(S.unit) ? KIT.equip(S.unit, S.age, S.atk, S.arm, S.fletch) : null };
    if (S.unit === 'villager' && S.tools) o.up = { double: true, bright: true }; return o; };
  const RIGGED = () => S.unit === 'villager' || LAB_SOLDIERS.includes(S.unit), poly = () => S.detail === 'full' ? 1 : S.detail === 'low' ? KIT.POLY_LOW : KIT.POLY_GAME;
  const tris = o => { let n = 0; o.traverse(m => { if (m.isMesh && m.geometry) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; }); return Math.round(n); };

  function stageLive(ticks){
    dropPose(); dropAnimal(); dropRig(); clearBits(); for (const k in T) T[k].obj.visible = false;
    // (come round again: a new one, the view left as it is)
    if (t < liveT && (fell || S.action === 'going up')) dropLive(true); liveT = t;
    if (!live) { fell = false; labClear(LAB_BOATS.includes(S.unit));
      if (labIsBuilding(S.unit)) live = labBuilding(S); else { live = createUnit(S.unit, 8, 24, 0); live.dir = 0; live.task = 'gallery'; labAboard(live, LAB_CREW[S.unit]); } }
    if (labIsBuilding(S.unit)) { if (!fell) labBuildingAt(S, live, t); if (S.action === 'collapse' && !fell && t > 0.12) { fell = true; for (const e of entities.filter(e => e.type === 'building')) KIT.map.fell(e); }
      centre.set(live.x + live.w / 2, 0, live.y + live.h / 2); return; }
    // (under way it really sails, the view with it; at the map's edge, back to the other side)
    const e = live; e.path = [];
    if (S.action === 'sail') { e.x += e.speed * UNIT_PX_PER_TICK / TILE_PX * ticks; if (e.x > 40) { e.x -= 32; boatWakes.delete(e.id); } e.path = [{ x: e.x + 3, y: e.y }]; }
    if (S.action === 'fish') { e.task = 'fish'; e.gatherX = e.x + 1; e.gatherY = e.y; const tl = map[e.gatherY][e.gatherX]; tl.t = TERRAIN.FISH; tl.res = 200; }
    centre.set(e.x + 0.5, 0, e.y + 0.5);
  }
  // (an animal: its one model, posed live)
  function stageAnimal(){
    dropPose(); dropRig(); const id = S.unit + poly();
    if (!animal || animal.userData.unit !== id) { dropAnimal(); animal = KIT.animal(S.unit, undefined, poly()); animal.userData.unit = id; scene.add(animal); }
    KIT.poseAnimal(animal, S.unit, S.action, t); return animal;
  }
  function stagePose(){
    dropAnimal(); const o = poseOpts();
    // as played: the game's own rig — poses sampled in steps and blended, bones moving a mesh built once
    // (not the bones of the dead: a part of the rig can't fade alone)
    if (S.detail === 'game' && RIGGED() && !(S.action === 'die' && t >= KIT.die.skel)) { dropPose(); const r = window.__povRigLab(kindOf(), t, o, undefined, S.female && S.unit === 'villager', null, rig); if (r !== rigRoot) { dropRig(); rigRoot = r; if (r) scene.add(r); } return r; }
    dropRig(); const n = S.action === 'die' && LAB_BOATS.includes(S.unit) ? 900 : 120, q = Math.round(t * n) / n, k2 = JSON.stringify([S.unit, S.action, S.female, o, q, poly()]);   // (built anew only as the pose changes)
    if (k2 !== key) { dropPose(); current = KIT.framePoly(poly(), kindOf(), q, S.female && S.unit === 'villager', o); scene.add(current); key = k2; }
    return current;
  }
  // the villager's target and what flies off it
  function props(now, dt){
    const on = S.unit === 'villager' && T[S.action]; for (const k in T) T[k].obj.visible = T[k] === on;
    if (on && on.hit && t < lastT && lastT > 0.85) on.hit(now);            // the phase wrapped: the tool just struck
    if (on && on.at) for (const [ph, fn] of on.at) if ((lastT < ph && t >= ph) || (t < lastT && (lastT < ph || t >= ph))) fn(now); // crossed ph (through the wrap too)
    if (on && on.tick) on.tick(now, dt);
    if (!on && bits.length + puffs.length) clearBits(); lastT = t;
    for (let i = bits.length - 1; i >= 0; i--) {
      const c = bits[i], a = (now - c.born) / 1000;
      c.v.y -= 9.8 * dt * 0.35; c.m.position.addScaledVector(c.v, dt); c.m.rotation.x += dt * 12; c.m.rotation.z += dt * 9;
      if (c.m.position.y < 0.006) { c.m.position.y = 0.006; c.v.set(0, 0, 0); }
      if (a > 1.6) { scene.remove(c.m); c.m.geometry.dispose(); c.m.material.dispose(); bits.splice(i, 1); }
    }
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i], a = (now - p.born) / 1000; p.m.scale.setScalar(1 + a * 3); p.m.position.y += dt * 0.08; p.m.material.opacity = Math.max(0, 0.7 - a);
      if (a > 0.8) { scene.remove(p.m); p.m.geometry.dispose(); p.m.material.dispose(); puffs.splice(i, 1); }
    }
  }
  let last = performance.now(), count = 0, countAt = 0;
  const frame = now => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!S.paused) t = (t + dt * S.speed / period()) % 1;
    // (the game's clock, at its default pace)
    const run = S.paused ? (settle > 0 ? Math.min(dt, settle) : 0) : dt * S.speed; settle = Math.max(0, settle - dt); const was = clk; clk += run * TPS * ART_SPEED; labClock(clk); labTech(S);
    if (S.all) orbit.yaw += dt * 0.5;
    let o = null; if (LIVE()) stageLive(clk - was); else { dropLive(); centre.set(0, 0, 0); props(now, dt); o = S.unit in KIT.animals ? stageAnimal() : stagePose(); if (S.unit === 'seadragon') centre.copy(o.position); }
    KIT.map.frame(run); if (live) { o = KIT.map.objs(); if (!o.length) o = null; }
    // (at sea: a surface that hides what is under it, as the game's)
    const sea = S.unit === 'seadragon' || S.unit === 'DOCK' || LAB_BOATS.includes(S.unit), hides = sea && S.unit !== 'DOCK'; ground.material.color.set(sea ? '#2b6cab' : '#5f9b4a'); ground.material.depthWrite = hides; ground.renderOrder = hides ? 0 : -1;
    ground.position.x = centre.x; ground.position.z = centre.z;
    placeCam(); if (o && fresh) { frameOn(o); placeCam(); }
    renderer.render(scene, ortho || camera);
    if (o && now - countAt > 500) { countAt = now; count = [].concat(o).reduce((n, g) => n + tris(g), 0); }
    shell.show(t, count.toLocaleString() + ' triangles, ' + renderer.info.render.calls + ' draws' + (S.checked ? '\n' + S.checked : ''));
  };
  // (tool collisions by the poses' own maths, for a scripted look: LAB.check())
  S.check = () => (S.checked = KIT.check());
  KIT.map.open(scene, camera); turn(S); shell.sync(); requestAnimationFrame(frame);
})();
