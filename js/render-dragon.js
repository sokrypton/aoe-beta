// ---- The land dragon (viewer-only), the Sea Dragon's way (js/render-seadragon.js): ONE pose (dragonAnim), ONE shape
// (dragonShape), painted flat for the 2D map (artDragon2D) and wrapped in a mesh by the 3D view (js/pov3d.js, dragonModel) ----
// --- Its animation ---
// Viewer-only: nothing here is read by the sim. dragonAnim advances one dragon's animation state `a` by dt seconds
// and returns its pose numbers — the same numbers both views draw — plus this frame's events (footfalls, the slam,
// smoke) for each view's own dust and shake. The caller keeps a.phase / a.gait (its stride, from how far the
// dragon was drawn to move) and may set a.roarT (a scripted roar, 0..1), a.noRoar, a.lab.
const DRAGON_LEG_PHASE = [0, 0.5, 0.25, 0.75].map(f => f * 2 * Math.PI); // legs 0/1 hind, 2/3 fore
// The stride: each leg's foot, x −1 (back) … 1 (ahead), its lift, and how the foot works. A heavy walk: each foot is
// down DRAGON_DUTY of the cycle (weight on three feet most of the time). At the end of the stance the heel peels up
// over the planted toes: the foot tips toes-down (roll < 0), the ankle rises by `heel` so the toes stay on the
// ground, and the toes bend back up (toe > 0) to lie flat. The swing picks the foot up quickly and high, the toes
// curling under it (toe < 0), and sets it down deliberately — levelled, toes spread flat, just before it lands.
const DRAGON_DUTY = 0.6, DRAGON_PEEL = 0.6, DRAGON_TOE_BASE = 0.1;   // (the peel's angle; the toes' hinge ahead of the ankle)
function dragonStride(phase, i){
  const q = (((phase + DRAGON_LEG_PHASE[i] - Math.PI / 2) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), st = 2 * Math.PI * DRAGON_DUTY;
  if (q < st) { const u = q / st, p = DRAGON_PEEL * Math.max(0, (u - 0.72) / 0.28); return { q, x: 1 - 2 * u, up: 0, roll: -p, toe: p, heel: DRAGON_TOE_BASE * Math.sin(p) }; }
  const u = (q - st) / (2 * Math.PI - st), s = u * u * (3 - 2 * u), v = (1 - u) * (1 - u);
  return { q, x: -1 + 2 * s, up: Math.sin(Math.PI * u ** 0.8), roll: -DRAGON_PEEL * v + 0.18 * Math.sin(Math.PI * u) * u,
    toe: DRAGON_PEEL * Math.max(0, 1 - 4 * u) - 0.5 * Math.sin(Math.PI * u) * (1 - 0.5 * u), heel: DRAGON_TOE_BASE * Math.sin(DRAGON_PEEL) * v * (1 - u) };
}
// The dragon's stride clock (both views): distance walked — and, pivoting in place, the arc its feet sweep round
// (≈0.9 tiles out) — drives the legs, so a turn steps round instead of sliding its planted feet. The walk eases in and
// out slowly (a heavy body getting going); a.turn is the smoothed turn rate (rad/s) the body reads (dragonAnim).
function dragonGaitStep(e, a, moved, dt, strideLen){
  const f = e.faceAng || 0, dth = a.lastFace === undefined ? 0 : Math.atan2(Math.sin(f - a.lastFace), Math.cos(f - a.lastFace));
  a.lastFace = f;
  a.turn = (a.turn || 0) + ((dt > 1e-4 ? dth / dt : 0) - (a.turn || 0)) * Math.min(1, dt * 5);
  const go = moved + Math.abs(dth) * 0.9;
  const on = isUnitMoving(e) || Math.abs(a.turn) > 0.15;                            // (from the sim's state: a frame without a tick moved nothing)
  a.gait = (a.gait || 0) + ((on ? 1 : 0) - (a.gait || 0)) * Math.min(1, dt * 3.5);
  a.phase = (a.phase || 0) + go * Math.PI * DRAGON_DUTY / strideLen;              // a stance sweeps 2·strideLen in DRAGON_DUTY of the cycle: planted feet keep pace with the ground
}
// dead (pov3d's dragonDeath): the body drops, legs folding under it, with a bounce; the neck and head fall after,
// the jaw slack, the eyes shut; the tail goes limp and the wings sag open onto the ground. age: ms since the death.
function dragonDeathPose(age){
  const fall = (t0, dur) => { const u = Math.max(0, Math.min(1, (age - t0) / dur)); return u * u; };        // accelerating
  const ease = (t0, dur) => { const u = Math.max(0, Math.min(1, (age - t0) / dur)); return u * u * (3 - 2 * u); };
  const bounce = (t0, amp) => age > t0 ? amp * Math.exp(-(age - t0) / 170) * Math.sin((age - t0) / 60) : 0;
  const fb = fall(100, 650), fn = fall(450, 600), limp = ease(300, 900);
  return { ck: 0, sl: 0, lie: Math.min(1, fb * 1.3), awake: 0, g: 0, rr: 0, inhale: 0, bl: 0, blast: 1, chest: 0, sink: 0, roll: 0, pitch: bounce(750, 0.03),
    bodyX: 0, bodyY: -0.44 * fb + bounce(750, 0.05), neck: 0.1 - 1.2 * fn + bounce(1050, 0.08), neckY: 0.25 * fn, head: 0.5 * fn + bounce(1070, 0.08), headX: 0,
    jaw: 0.25 * fall(1000, 400), eyeShut: fall(900, 300), tail: [0.2, 0.15, 0.2].map(v => v * limp), tailZ: [-0.2, -0.1, 0.1].map(v => v * limp), spade: 0,
    open: 0.35 * limp, wingAng: 1.35 - 1.6 * limp, beat: 0, flame: 0, reach: 0, ev: { steps: [], slam: false, snore: false, smoke: false } };
}
const awakeNow = e => e.awake && !e.spent && !(e.rideLeft !== undefined);
function dragonAnim(e, a, dt){
  const D = a.dr || (a.dr = { ck: 0, sp: {}, q: [0, 0, 0, 0] }); D.ck += dt; const ck = D.ck, idp = e.id || 0;
  const spring = (k, target, K, z) => { let S = D.sp[k]; if (!S) S = D.sp[k] = { x: target, v: 0 };
    const w = Math.sqrt(K); for (let left = dt; left > 1e-6; left -= 0.02) { const h = Math.min(0.02, left); S.v += (-K * (S.x - target) - 2 * z * w * S.v) * h; S.x += S.v * h; } return S.x; };
  const kick = (k, v) => { if (D.sp[k]) D.sp[k].v += v; };
  const moving = isUnitMoving(e), asleep = !e.awake && !moving, rouse = e.rouse > 0 ? 1 - e.rouse / DRAGON_ROUSE : -1;
  const since = e.breathTick !== undefined ? tick - e.breathTick : 1e9, blast = since < DRAGON_BLAST ? since / DRAGON_BLAST : 1;
  const bl = blast < 1 ? Math.sin(Math.min(1, blast * 3) * Math.PI / 2) * (1 - blast) ** 0.6 : 0;   // the thrust: snaps in, fades
  const inhale = e.wind > 0 ? Math.sin((1 - e.wind / DRAGON_WIND) * Math.PI / 2) : 0;
  // Its prey, from the root of its neck: how far round (b, + to its left) and whether right under its jaws (near)
  const prey = e.target > 0 && awakeNow(e) ? entitiesById.get(e.target) : null; let b = 0, near = 0;
  if (prey) { const f = e.faceAng || 0, dx = prey.x - e.x, dy = prey.y - e.y, u = dx * Math.cos(f) + dy * Math.sin(f) - 0.6, v = -dx * Math.sin(f) + dy * Math.cos(f); b = Math.max(-0.8, Math.min(0.8, Math.atan2(v, Math.max(0.05, u)))); near = Math.max(0, Math.min(1, (2.6 - Math.hypot(dx, dy)) / 1.2)); }
  const hunt = spring('hunt', prey ? (moving ? 1 : 0.35) : 0, 14, 1), aimY = spring('aim', b, 40, 0.9);
  const ro = a.roarT ?? (rouse >= 0 ? Math.max(0, (rouse - 0.4) / 0.6) : D.roarAt !== undefined ? Math.min(1, (ck - D.roarAt) / 1.9) : 1);
  const sm = x => x * x * (3 - 2 * x), rr = ro < 0.3 ? sm(ro / 0.3) : ro < 0.62 ? 1 : ro < 0.74 ? 1 - ((ro - 0.62) / 0.12) ** 2 : 0; // rear up, hold, drop
  const roarJaw = ro > 0.18 && ro < 0.8 ? Math.sin((ro - 0.18) / 0.62 * Math.PI) : 0;
  // heavy: wakes and settles slowly — but knocked out (spent) it drops, fast, and hits the ground hard
  const ko = !!e.spent && asleep;
  // (a.sleep: 1 asleep … 0 awake, at an even pace — about 3.5 s to wake or settle — so the waking can be staged along it)
  // Eating its offering (dragonEat, js/wildlife.js; eat: how far through, −1 not eating): it starts awake at a snap,
  // crouches, pounces (the sim carries it), strikes down and bites, lifts its head to bolt it down, and roars.
  const eat = e.eatLeft !== undefined && typeof DRAGON_EAT !== 'undefined' ? Math.max(0, Math.min(1, 1 - e.eatLeft / DRAGON_EAT)) : -1;
  const win = (t0, t1) => eat < 0 ? 0 : Math.max(0, Math.min(1, (eat - t0) / (t1 - t0)));
  const eCrouch = eat < 0 || eat >= 0.32 ? 0 : sm(win(0.06, 0.26)), eLeap = eat < 0 ? 0 : Math.sin(Math.PI * win(0.3, 0.46));
  const eStrike = eat < 0 ? 0 : sm(win(0.4, 0.5)) * (1 - sm(win(0.5, 0.6))), eGape = eat < 0 ? 0 : sm(win(0.34, 0.44)) * (eat < 0.5 ? 1 : 0);
  const eUp = eat < 0 ? 0 : sm(win(0.54, 0.64)) * (1 - sm(win(0.72, 0.8))), eChew = eUp * Math.abs(Math.sin(ck * 13));
  if (eat >= 0) { if ((D.eat ?? -1) < 0.46 && eat >= 0.46) { kick('sink', -1.8); kick('pitch', 0.5); D.landed = true; }
    if ((D.eat ?? -1) < 0.72 && eat >= 0.72) D.roarAt = ck; }
  D.eat = eat;
  { const to = asleep ? 1 : 0, s0 = a.sleep ?? to, step = dt * (ko || eat >= 0 ? 3 : 0.28); a.sleep = Math.abs(to - s0) <= step ? to : s0 + Math.sign(to - s0) * step; }
  if (rouse >= 0) a.sleep = Math.min(a.sleep, Math.max(0, 1 - rouse / 0.45));   // (roused, it is up in time for its roar)
  if (ko && !D.ko) { D.koAt = ck; D.koSlam = false; } D.ko = ko;
  // Waking, in order (wk 0 asleep → 1 awake; settling to sleep runs it backwards): the eyes open; the head lifts
  // and it looks about; a snort of smoke; it pushes up on its forelegs, then its hindquarters; the wings stretch and
  // it shakes itself as it comes to its feet. Each stage is a slice of wk, eased.
  const wk = 1 - a.sleep, stg = (t0, t1) => sm(Math.max(0, Math.min(1, (wk - t0) / (t1 - t0)))), rising = D.wk !== undefined && wk > D.wk;
  const slEye = 1 - stg(0, 0.12), slNeck = 1 - stg(0.08, 0.45), lieF = 1 - stg(0.4, 0.74), lieH = 1 - stg(0.56, 0.95), sl = 1 - stg(0.3, 0.9), g = a.gait, awake = 1 - sl;
  const stretch = rising ? Math.sin(Math.PI * Math.max(0, Math.min(1, (wk - 0.68) / 0.32))) * 0.5 : 0;
  // Aloft (ridden, or flying home: dragonAloft, js/wildlife.js): it lifts off — legs tucked up, wings out and beating,
  // neck and tail stretched level — and settles again when it lands.
  // (first seen already aloft — scrolled into view — it is aloft, not taking off)
  const flyTo = ((e.rideLeft !== undefined && eat < 0) || e.homing) ? 1 : 0; D.fly = D.fly === undefined ? flyTo : D.fly + (flyTo - D.fly) * Math.min(1, dt * 1.6);
  const fly = sm(Math.max(0, Math.min(1, D.fly))), flap = Math.sin(ck * 5.2);
  const snort = rising && D.wk < 0.4 && wk >= 0.4;
  if (rising && D.wk < 0.9 && wk >= 0.9) { kick('roll', 1.1); kick('headX', 1.6); kick('tail1', 1.2); kick('tail2', 1.8); }   // the shake
  D.wk = wk;
  // breathing: slow and deep asleep, the chest swelling for the breath
  const bp = ck / (sl > 0.5 ? 4.6 : 3.2) * 2 * Math.PI + idp, br0 = 0.5 + 0.5 * Math.sin(bp);
  const chest = (0.045 * sl + 0.035 * awake) * br0 + 0.13 * inhale - 0.04 * bl;
  // footfalls: each leg's touchdown (its stride phase wrapping) sinks the body and rolls it
  const ev = { steps: [], slam: false, snore: false, smoke: false };
  if (D.landed) { D.landed = false; ev.slam = true; }   // the pounce comes down
  for (let i = 0; i < 4; i++) { const q = dragonStride(a.phase, i).q;
    // (aloft no foot lands: no thud, no dust, no jolt)
    if (g > 0.5 && fly < 0.2 && q < D.q[i] - Math.PI) { kick('sink', -0.95); kick('roll', (i % 2 ? 1 : -1) * 0.42); kick('pitch', i >= 2 ? -0.32 : 0.22); ev.steps.push(i); }
    D.q[i] = q; }
  if (D.lastRo !== undefined && D.lastRo < 0.74 && ro >= 0.74) { kick('sink', -1.6); kick('pitch', -0.6); kick('tailZ1', 1.4); kick('tailZ2', 2); ev.slam = true; } // the slam (the tail bounces)
  D.lastRo = ro;
  if (D.koAt !== undefined && !D.koSlam && ck - D.koAt > 0.35) { D.koSlam = true; kick('sink', -2.2); kick('pitch', -0.9); kick('roll', 0.8); kick('tailZ1', 1.6); kick('tailZ2', 2.2); ev.slam = true; } // the knockout lands
  // The body rides on its legs: a lifted foot takes its corner's support away, so the body tips toward it and
  // leans its weight across onto the feet still planted (lift: each leg's, 0/1 hind, 2/3 fore, odd = left).
  const lift = [0, 1, 2, 3].map(i => dragonStride(a.phase, i).up * g), liftL = lift[1] + lift[3] - lift[0] - lift[2], liftF = lift[2] + lift[3] - lift[0] - lift[1];
  // Its momentum: how fast it's going and how hard it's speeding up or slowing (tiles/s, /s²) — starting off it
  // rocks back onto its haunches, head and tail left behind; stopping, it pitches forward and they swing through.
  const spd = dt > 1e-4 ? (a.moved || 0) / dt : 0, v0 = D.vel ?? spd; D.vel = v0 + (spd - v0) * Math.min(1, dt * 5);
  const acc = spring('acc', dt > 1e-4 ? Math.max(-3, Math.min(3, (D.vel - v0) / dt)) : 0, 60, 1) * awake;
  // the breath: it lunges into the blast and is shoved back by it (on a spring: it overshoots and rocks to rest);
  // as the blast lets go it braces — haunches down, tail whipped up (on the ground: aloft it has nothing to brace on, and
  // the kick pitched it tail-down in flight)
  if (D.lastBlast !== undefined && blast < D.lastBlast && fly < 0.5) { kick('sink', -1.3); kick('pitch', -0.55); kick('tailZ1', 1.3); kick('tailZ2', 1.8); kick('lunge', 0.9); }
  D.lastBlast = blast;
  const lunge = spring('lunge', 0.2 * bl * (1 - near) - 0.13 * inhale, 45, 0.3);
  // body: sink and bounce, roll with the steps and an idle weight shift, pitch about the hind feet (rear up / lurch)
  const sink = spring('sink', 0, 55, 0.3);
  const shift = Math.sin(ck * 0.33 + idp) * awake * (1 - g);                              // idle: the weight rocks from side to side
  // its turn rate (rad/s, + toward the model's +z, its left): the body leans in (+roll), the head leads (−neckY turns
  // it that way), the tail swings out wide (−tail yaw) and whips back after
  const tr = Math.max(-0.6, Math.min(0.6, a.turn || 0)) * awake;
  const roll = spring('roll', liftL * 0.075 + shift * 0.04 + tr * 0.18, 11, 0.42);
  const pitch = spring('pitch', 0.3 * rr + 0.13 * inhale - 0.1 * bl - 0.05 * hunt - liftF * 0.07 + acc * 0.035 + 0.24 * (lieH - lieF) - 0.1 * fly - 0.1 * eCrouch + 0.16 * eLeap - 0.14 * eStrike + 0.1 * eUp, 22, 0.42);   // (up on its forelegs first)
  const sway = spring('sway', -liftL * 0.07 - shift * 0.025, 14, 0.5);                             // its weight carried across, onto the planted side
  const yaw = spring('yaw', Math.sin(a.phase + 0.4) * 0.07 * g, 18, 0.5);                         // shoulders and hips swing with the stride
  // neck and head: lag behind the body (a head of that weight swings through), look round slowly when idle
  const lookT = (0.45 * Math.sin(ck * 0.29 + idp) + 0.2 * Math.sin(ck * 0.71 + 2)) * (1 - slNeck) * (1 - g * 0.6) * (1 - rr) * (1 - bl) * (1 - Math.min(1, hunt * 3));   // (at rest: hunting, it looks at its prey)
  // (the head is steadied: it counters the body's pitch, roll and swing, so it rides level and on course while the
  // body works under it; momentum throws the neck back as it starts off and forward as it stops)
  const neck = spring('neck', -1.25 * slNeck - 0.35 * eCrouch - 0.95 * eStrike + 0.4 * eUp - (0.45 + 0.25 * bl) * fly + 0.5 * inhale - (0.45 - 0.4 * near) * bl - 0.42 * hunt * (1 - inhale) * (1 - rr) + 0.12 * rr - 0.5 * pitch + acc * 0.07 - Math.sin(2 * a.phase + 0.6) * 0.12 * g + Math.sin(ck * 0.5 + idp) * 0.06 * awake * (1 - g), 16 + 70 * Math.max(inhale, bl), 0.5);
  const neckY = spring('neckY', lookT * (1 - Math.min(1, Math.abs(tr) * 3)) - tr * 0.9 * (1 - Math.min(1, hunt * 3)) - yaw * 0.8 - aimY * Math.min(1, hunt * 3), prey ? 30 : 6, prey ? 0.8 : 0.55);
  const head = spring('head', 0.8 * slNeck + 0.2 * eCrouch + 0.55 * eStrike - 0.4 * eUp + (0.3 + 0.75 * bl) * fly - 0.4 * inhale + (0.3 - 0.75 * near) * bl + 0.22 * hunt * (1 - inhale) * (1 - rr) - 0.3 * roarJaw - 0.35 * pitch * awake, 26, 0.45);
  const headX = spring('headX', (Math.sin(ck * 23) * 0.05 * roarJaw + Math.sin(ck * 37) * 0.03 * bl - roll * 0.7) * awake, 60, 0.3);   // the roar and the blast shake it
  const snore = sl * 0.07 * Math.max(0, Math.sin(bp + Math.PI));
  const jaw = spring('jaw', 0.65 * bl + 0.75 * roarJaw + 0.85 * eGape + 0.3 * eChew + snore + 0.12 * inhale + 0.14 * hunt * (1 - inhale) + Math.sin(ck * 41) * 0.05 * bl, 70, 0.55);
  const blink = Math.max(0, Math.sin(ck * 0.83 + idp)) ** 60, eyeShut = Math.max(slEye, blink);
  // tail, three joints: the swing travels down it — each joint later and wider than the last, on a softer spring,
  // so the tip whips; pressed down when it rears (and bounced by the slam); curled round the body asleep
  const wave = k => Math.sin(ck * 0.45 + idp - k * 0.9) * (0.16 + 0.07 * k) * awake * (1 - g) - Math.sin(a.phase - k * 0.8) * (0.14 + 0.06 * k) * g
    + Math.sin(ck * 4 - k * 1.2) * 0.12 * bl * k;                                                // (the breath's recoil lashes the tip)
  // (a counterweight: it swings against the body's own swing and sway, lifts as the body pitches down and trails
  // back as it speeds up — each joint a little more than the last)
  const tail = [0, 1, 2].map(k => spring('tail' + k, wave(k) + [0.6, 0.65, 0.7][k] * sl - tr * [0.5, 0.45, 0.4][k] - (yaw * 1.2 + sway * 2.5) * (1 + 0.5 * k) * awake, [5, 7, 9][k], [0.35, 0.3, 0.25][k]));
  const tailZ = [0, 1, 2].map(k => spring('tailZ' + k, [-0.12 * sl - 0.4 * rr + 0.12 * bl, -0.1 * sl - 0.12 * rr + 0.06 * bl, 0.08 * sl + 0.1 * rr][k] - (0.45 * pitch + acc * 0.05) * (1 - 0.3 * k) * awake * (1 - rr), [9, 8, 10][k], [0.4, 0.35, 0.3][k]));
  const spade = spring('spade', 0.6 * sl * Math.max(0, Math.sin(ck * 0.3 + idp)) ** 12 * Math.sin(ck * 9) + 0.3 * tail[2], 40, 0.3); // twitching in its sleep
  // wings: open to the roar and the breath (half at the inhale), beating as it roars; folded they rise with the breathing
  const shuffle = 0.3 * Math.max(0, Math.sin(ck * 0.17 + idp)) ** 10 * (1 - g);                // now and then it resettles its wings
  const open = Math.max(0, Math.min(1, spring('wing', Math.max(bl, rr, 0.6 * inhale, 0.2 * hunt, shuffle, 0.35 * eCrouch, 0.8 * eLeap) * awake + stretch + fly, 12, 0.5)));
  const beat = Math.sin(ck * 7) * 0.35 * rr + flap * 0.6 * fly + spring('wingBob', 0, 30, 0.3) * 0.5 + Math.sin(2 * a.phase - 0.8) * 0.08 * g; // folded wings bounce with the steps
  if (g > 0.5) kick('wingBob', -Math.abs(D.sp.sink ? D.sp.sink.v : 0) * dt * 3);
  const flame = bl > 0.02 ? Math.min(1, blast * 6) : 0;
  ev.snore = sl > 0.8 && D.lastBp !== undefined && Math.sin(D.lastBp + Math.PI) < 0.95 && Math.sin(bp + Math.PI) >= 0.95;
  ev.smoke = snort || (blast > 0.6 && blast < 1 && Math.random() < dt * 6);
  D.lastBp = bp;
  const reach = rr * (0.7 + 0.3 * Math.sin(ck * 5)) + 0.3 * inhale;                              // fore legs paw the air as it rears
  const tuckF = Math.max(lieF, fly, 0.55 * eLeap), tuckH = Math.max(lieH, fly, 0.35 * eLeap);                              // (aloft the legs fold up as they do lying)
  a.lie = (tuckF + tuckH) / 2; a.lieF = tuckF; a.lieH = tuckH;   // (lie: the legs tucked under — fore and hind each — apart from sl, asleep)
  // the body's offset: pitched about the hind feet, lurched by the breath, crouched by the inhale, lowered asleep
  const hind = -0.45, bodyX = hind - hind * Math.cos(pitch) + lunge + 0.3 * eStrike, bodyY = -hind * Math.sin(pitch) + sink * 0.12 - 0.07 * inhale - 0.4 * (lieF + lieH) / 2 + (1.5 - 0.1 * flap) * fly - 0.16 * eCrouch + 0.75 * eLeap;
  const P = { ck, sl, lie: (tuckF + tuckH) / 2, lieF: tuckF, lieH: tuckH, fly, awake, g, rr, inhale, bl, blast, chest, sink, roll, pitch, yaw, bodyX, bodyY, bodyZ: sway, neck, neckY, head, headX, jaw, eyeShut,
    tail, tailZ, spade, open, beat, flame, reach, ev };
  // (the wings' tips trail behind their swing: its turn rate, eased)
  const wa = dragonWingCarry(P).ang, wv = D.wa === undefined || !(dt > 1e-4) ? 0 : (wa - D.wa) / dt; D.wa = wa; D.lag = (D.lag || 0) + (Math.max(-0.35, Math.min(0.35, wv * 0.12)) - (D.lag || 0)) * Math.min(1, dt * 7); P.wingLag = D.lag;
  return P;
}
// The dragon's wing, bat-style, laid out for fold fd (0 spread … 1 folded; tuck 0..1 tighter still, asleep): joints
// shoulder S → elbow E → wrist W, fingertips F[0..3], the attach B on the flank behind the shoulder. Spread, the arm is
// a V — the upper arm swept back, the forearm forward to the wrist — and the arm's web (S–E–W–last finger–R[]–B) hangs
// in it: narrow at the body, its trailing edge R[] a curve scooped in toward the elbow. M[k]: the scallop points
// between fingertips. In the wing's own plane: x chord (back −), y span (out), z its normal (the pleats step out of it
// in turn, by side sd).
const DRAGON_WING = { S: [0.05, 0], LU: 0.56, LF: 0.74, LK: [1.3, 1.24, 1.1, 0.92], B: [-0.46, 0.03], scallop: 0.4, WEB: 4,
  // joint angles from the span axis, + toward the back: spread (arm out, fingers fanned) → folded (upper arm back,
  // forearm doubled forward along it, fingers doubled back along that, drawn together: shut tight against the flank)
  spread: { u: 0.42, f: -0.86, k: [0.26, 0.68, 1.1, 1.5] }, folded: { u: 1.4, f: -2.65, k: [2.8, 2.88, 2.96, 3.04] },
  tucked: { u: 1.45, f: -2.75, k: [2.9, 2.96, 3.02, 3.08] },                               // asleep: folded tighter still, fingers pulled in
  pleat: [0.07, 0.02, 0.07, 0.02] };                                                       // folded, the fingers step out of the plane in turn: the membrane between zig-zags
function dragonWingJoints(fd, tuck, sd){
  const WG = DRAGON_WING, e = fd * fd * (3 - 2 * fd), A = (a, b) => a + (b - a) * e, P = WG.spread, T = WG.tucked, F0 = WG.folded;
  const mixQ = (a, b) => a + (b - a) * tuck, Q = { u: mixQ(F0.u, T.u), f: mixQ(F0.f, T.f), k: F0.k.map((v, k) => mixQ(v, T.k[k])) }; // the fold, tucked tighter as it sleeps
  const dir = th => [-Math.sin(th), Math.cos(th)], at = (o, th, L, z = 0) => { const v = dir(th); return [o[0] + v[0] * L, o[1] + v[1] * L, z]; };
  const S = [WG.S[0], WG.S[1], 0], u = A(P.u, Q.u), E = at(S, u, WG.LU), f = u + A(P.f, Q.f), W = at(E, f, WG.LF);
  const F = WG.LK.map((L, k) => at(W, f + A(P.k[k], Q.k[k]), L, sd * WG.pleat[k] * e));
  // (nothing stretches as it folds: the bones keep their lengths and the membrane its anchor — only the joints turn,
  // and the slack trailing edge sags in less)
  const B = [WG.B[0], WG.B[1], 0], mid = (a, b, t, z) => [(a[0] + b[0]) / 2 + (W[0] - (a[0] + b[0]) / 2) * t, (a[1] + b[1]) / 2 + (W[1] - (a[1] + b[1]) / 2) * t, z];
  const M = F.slice(0, -1).map((p, k) => mid(p, F[k + 1], WG.scallop * (1 - 0.3 * e), (p[2] + F[k + 1][2]) / 2 - sd * 0.03 * e));
  // (the web's edge: a curve from the last fingertip in to the flank, drawn toward the elbow — deeper as it slackens)
  const L = F[F.length - 1], pull = A(0.8, 0.92), c = [0, 1].map(i => (L[i] + B[i]) / 2 + (E[i] - (L[i] + B[i]) / 2) * pull);
  const R = Array.from({ length: WG.WEB }, (_, k) => { const t = (k + 1) / (WG.WEB + 1), w = 1 - t; return [w * w * L[0] + 2 * w * t * c[0] + t * t * B[0], w * w * L[1] + 2 * w * t * c[1] + t * t * B[1], L[2] * w * w]; });
  return { S, E, W, B, F, M, R, e };
}
// How the wings are carried (both views), from the pose P: ang — raised from level about the body's long axis;
// pitch — the leading edge tipped up; fd — the fold. Kept near level, spread or folded: the map is seen from above,
// and a wing raised or tipped much stands edge-on to that view from some side and shows as a line. Folded they lie
// back over the flanks, lifting a little with each breath; roaring they open wide to the sides.
function dragonWingCarry(P){
  const open = 0.1 + 0.12 * P.rr + 0.6 * P.beat, shut = 0.35 + P.chest * 2;
  // (asleep they droop down the flanks and tip back along the body: carried level, the folded bundles stood up over
  // the spine like a spare spike)
  return { ang: (shut + (open - shut) * P.open) * (1 - P.sl) + (-0.85 + P.chest * 1.5) * P.sl, pitch: (0.08 - (P.pitch || 0)) * P.open * (1 - P.sl) + 0.08 * P.sl,   // (levelled against the body's rearing)
    fd: Math.max(0, Math.min(1, 1 - P.open - P.chest * 1.2 * (1 - P.sl))) };
}
// The dragon's legs: a two-bone reach (thigh th, shin sh, the knee bending by `bend`: hind forward +1, fore back −1)
// from the hip to a foot at (tx, ty) (hip-relative, y up): the hip and knee angles, 0 = straight down, + toward +x.
const DRAGON_FOOT = 0.1; // the ankle's height over the sole
// The trunk's line, tail root → neck root: through the middles of the haunch, barrel and chest and up through the
// shoulder — [x, y, half-height, half-width]; the first and last points only aim it along the tail and the neck.
// dragonTrunk(u), u 0 (tail root) … 1 (neck root): the point there, the line's heading (unit) and the girth. The 3D
// skin's rings and the 2D art's tubes both stand on it, so the two bodies are one shape.
const DRAGON_SPINE = [[-1.1, 0.69], [-0.8, 0.74, 0.26, 0.26], [-0.52, 0.74, 0.31, 0.33], [-0.12, 0.76, 0.35, 0.35], [0.28, 0.8, 0.39, 0.37], [0.5, 0.9, 0.3, 0.29], [0.62, 0.95, 0.23, 0.23], [0.8, 1.25]];
function dragonTrunk(u){
  const S = DRAGON_SPINE, n = S.length - 3, f = Math.max(0, Math.min(1, u)) * n, i = Math.min(n - 1, Math.floor(f)), t = f - i, p0 = S[i], p1 = S[i + 1], p2 = S[i + 2], p3 = S[i + 3];
  const k = c => [2 * p1[c], p2[c] - p0[c], 2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c], 3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]], X = k(0), Y = k(1);   // (a Catmull-Rom span)
  const at = q => 0.5 * (q[0] + q[1] * t + q[2] * t * t + q[3] * t * t * t), dv = q => 0.5 * (q[1] + 2 * q[2] * t + 3 * q[3] * t * t);
  const tx = dv(X), ty = dv(Y), tl = Math.hypot(tx, ty) || 1, e = t * t * (3 - 2 * t);
  return { x: at(X), y: at(Y), tx: tx / tl, ty: ty / tl, ry: p1[2] + (p2[2] - p1[2]) * e, rz: p1[3] + (p2[3] - p1[3]) * e };
}
// (the neck's line, in its own plane; the tail's three joints, each [dx, dy] from the last)
const DRAGON_TAIL = [[-0.6, -0.16], [-0.6, -0.2], [-0.55, 0.02]];
const DRAGON_NECK = [[0, 0], [0.18, 0.3], [0.3, 0.58], [0.42, 0.74]];
// (a hind leg has a third bone: the long foot, from the hock — set `hock` back and up from the ankle — down to the
// ankle; the two-bone reach is then to the hock, so the knee points forward and the hock back)
const DRAGON_LEG = { hind: { th: 0.27, sh: 0.25, bend: 1, hock: [-0.09, 0.17] }, fore: { th: 0.28, sh: 0.32, bend: -1 } };
// Lying: the hip ~0.22 over the ground, so each joint rests ON it beside the body. Hind: thigh down-forward to the
// knee on the ground at the flank, shin folded straight back along it (the foot under it). Fore, a sphinx's: upper
// arm down-back to the elbow at the chest's side, forearm out forward along the ground.
// The splay (out) tips each leg over, so its joints are solved with it — knee, elbow and ankle all DRAGON_FOOT over the
// ground, their own thickness. swing: how far the hind shin turns out round the knee, so the foot sits beside the thigh.
const DRAGON_REST_LEG = (() => { const drop = 0.235 - DRAGON_FOOT, cos = Math.cos, sin = Math.sin, of = 0.36, oh = 0.6, s = 0.3, hf = -Math.acos(drop / cos(of) / DRAGON_LEG.fore.th), hh = Math.acos(drop / cos(oh) / DRAGON_LEG.hind.th);
  return { fore: { hip: hf, knee: Math.PI / 2 - hf, out: of, swing: 0 }, hind: { hip: hh, knee: Math.atan((cos(oh) * cos(hh) * cos(s) - sin(s) * sin(oh)) / (cos(oh) * sin(hh))) - Math.PI, out: oh, swing: s, hock: Math.PI / 2 } }; })();
// A leg's pose for its ankle at (tx, ty) from the hip, going over to the lying pose T by lie: the hip and knee angles,
// and the long foot's (a hind leg's: from the hock down to the ankle; 0 = straight down, + toward +x) with its length.
// Going down, it is the ANKLE that travels — from where it stands to where it lies (T's own ankle) — and the leg
// reaches for it all the way: easing the joint angles instead swung the knee through the planted foot as the body sank.
function dragonLegPose(L, T, tx, ty, lie){
  const hk = L.hock || [0, 0], fl = Math.hypot(hk[0], hk[1]), f0 = Math.atan2(-hk[0], hk[1]), fT = T.hock ?? f0, f = f0 + (fT - f0) * lie;
  const lx = Math.sin(T.hip) * L.th + Math.sin(T.hip + T.knee) * L.sh + Math.sin(fT) * fl, ly = -Math.cos(T.hip) * L.th - Math.cos(T.hip + T.knee) * L.sh - Math.cos(fT) * fl;
  const ax = tx + (lx - tx) * lie, ay = ty + (ly - ty) * lie, [h, k] = dragonLegIK(L, ax - Math.sin(f) * fl, ay + Math.cos(f) * fl);
  return [h, k, f, fl];
}
function dragonLegIK(L, tx, ty){
  const d = Math.max(Math.abs(L.th - L.sh) + 0.02, Math.min(L.th + L.sh - 1e-3, Math.hypot(tx, ty)));
  const base = Math.atan2(tx, -ty), a1 = Math.acos((L.th * L.th + d * d - L.sh * L.sh) / (2 * L.th * d)), k = Math.acos((L.th * L.th + L.sh * L.sh - d * d) / (2 * L.th * L.sh));
  return [base + L.bend * a1, -L.bend * (Math.PI - k)];
}
// The dragon's animation sounds (its footfalls, the slam, snoring), from the view that draws it — the 2D map or the
// 3D world view, never both. Viewer-only.
function dragonSounds(e, ev){
  if (!window.playSound) return;
  if (ev.steps.length) playSound('dragon_step', e.x, e.y);
  if (ev.slam) playSound('dragon_slam', e.x, e.y);
  if (ev.snore) playSound('dragon_snore', e.x, e.y);
}
const DRAGON_COL = { plate: '#2b332c', plateLit: '#465245', plateDark: '#212822', body: '#4f5c4e', dark: '#434f43', bone: '#2b332c', belly: '#bfbd8c', membrane: '#667266', horn: '#ece2c8', eye: '#ffc832', glow: '#ff7a1c' };   // (a dark grey-green hide, as its portrait's)
// The wing at rest — laid round the body's own curve, the wrist up over the shoulder, the fingers swept back along the ribs —
// each joint as [x along the body, degrees round it from the spine, tiles off the hide]. (The web's edge runs straight to the flank.)
const DRAGON_WING_LAID = { S: [0.14, 48, 0], E: [-0.12, 84, 0.017], W: [0.3, 46, 0.055], B: [-0.14, 88, 0], F0: [-0.86, 32, 0.038], F1: [-0.8, 55, 0.033], F2: [-0.6, 76, 0.028], F3: [-0.34, 94, 0.022], M0: [-0.62, 44, 0.028], M1: [-0.5, 66, 0.025], M2: [-0.3, 84, 0.022] };
{ const L = DRAGON_WING_LAID, mean = ks => [0, 1, 2].map(c => ks.reduce((a, k) => a + L[k][c], 0) / ks.length); for (let k = 0; k < 3; k++) L['C' + k] = mean(['F' + k, 'M' + k, 'F' + (k + 1), 'W']);
  for (let k = 0, n = DRAGON_WING.WEB; k < n; k++) L['R' + k] = L.F3.map((c, m) => c + (L.B[m] - c) * (k + 1) / (n + 1)); }
function dragonWingRest(x, deg, off, chest = 0){ const Q = DRAGON_SPINE, h = deg * Math.PI / 180; let i = 1; while (i < Q.length - 3 && Q[i + 1][0] < x) i++; const v = Math.max(0, Math.min(1, (x - Q[i][0]) / (Q[i + 1][0] - Q[i][0]))), m = c => Q[i][c] + (Q[i + 1][c] - Q[i][c]) * v, k = 1 + chest;
  return [x, m(1) + (m(2) * k + off) * Math.cos(h), (m(3) * k + off) * Math.sin(h)]; }
// ---- Its shape: ONE description both views draw (dragonShape) ----
// Everything in the dragon's own space, tiles: x ahead, y up, z to its left, the ground at y 0 under its middle — turned to
// its heading less P.yaw by the view. From the pose P (dragonAnim, dragonDeathPose) and its stride's phase:
//   tail, trunk, neck, head — runs of stations { c, n (up), z (across), ry, rz, r (the two's mean), arc (how far round from
//     straight down the pale underside reaches) }, tail tip to nose, each run sharing its end with the next;
//   jaw (a run), gape (the lit throat, or null), horns, brows, eyes, nostrils, spikes, spade, legs, wings;
//   H, J, B — the head's, jaw's and body's frames, (x, y, z) → a point; mouth, dir — where the fire leaves it.
// The 2D painter (artDragon2D) lays them flat, the 3D model (pov3d's dragonModel) wraps them in a mesh; neither has a
// measure of its own.
const DRAGON_HEAD_K = 1.12;   // (the head a little over the body's scale: it reads at the map's size)
const DRAGON_SKULL = [[0.05, 0.02, 0.157], [0.17, 0.005, 0.14], [0.32, -0.03, 0.105], [0.45, -0.055, 0.085], [0.56, -0.075, 0.07]];   // [along, up, radius], cheek to nose
const DRAGON_SPIKES = { n: 12, h: 0.33, from: 0.16, to: 0.2 };
const DRAGON_STRIDE = 0.5 * Math.sin(0.6), DRAGON_LIFT = 0.12;   // (how far a foot swings either way, how high it lifts: long, slow strides — a heavy, unhurried walk)
const dragonUnit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
function dragonShape(P, phase = 0){
  const cos = Math.cos, sin = Math.sin, unit = dragonUnit, UNDER = 1.36, ease = u => u * u * (3 - 2 * u);
  const cp = cos(P.pitch), sp = sin(P.pitch), cr = cos(P.roll || 0), sr = sin(P.roll || 0), bz = P.bodyZ || 0, dirOf = F => { const o = F(0, 0, 0); return v => { const q = F(...v); return [q[0] - o[0], q[1] - o[1], q[2] - o[2]]; }; };
  // the body's frame: pitched, rolled about the ground under it, set where its legs carry it
  const B = (x, y, z = 0) => { const u = x * sp + y * cp; return [P.bodyX + x * cp - y * sp, P.bodyY + u * cr - z * sr, bz + u * sr + z * cr]; };
  const unB = q => { const X0 = q[0] - P.bodyX, Y0 = q[1] - P.bodyY, Z0 = q[2] - bz, u = Y0 * cr + Z0 * sr; return [X0 * cp + u * sp, -X0 * sp + u * cp, -Y0 * sr + Z0 * cr]; };
  // neck and head: the neck swings by P.neck and turns by P.neckY at its root, the head by P.head on its end (P.headX: its
  // tilt), the jaw by P.jaw on its hinge (capped: never gaping into one big pale patch)
  const nr = P.neck, ny = P.neckY, nk = (x, y, w = 0) => { const lx = x * cos(nr) - y * sin(nr), ly = x * sin(nr) + y * cos(nr); return B(0.6 + lx * cos(ny) + w * sin(ny), 0.95 + ly, -lx * sin(ny) + w * cos(ny)); };
  const hx = P.headX || 0, h1 = P.head, H = (x, y, z = 0) => { x = x * DRAGON_HEAD_K - 0.02; y *= DRAGON_HEAD_K; z *= DRAGON_HEAD_K; const y1 = y * cos(hx) - z * sin(hx), z1 = y * sin(hx) + z * cos(hx); return nk(0.5 + x * cos(h1) - y1 * sin(h1), 0.78 + x * sin(h1) + y1 * cos(h1), z1); };
  const jo = Math.min(0.6, P.jaw), J = (x, y, z = 0) => H(0.08 + x * cos(jo) + y * sin(jo), -0.12 - x * sin(jo) + y * cos(jo), z);
  const st = (F, x, y, ux, uy, ry, rz, arc, flip = 1) => { const d = dirOf(F); return { c: F(x, y, 0), n: unit(d([ux, uy, 0])), z: unit(d([0, 0, flip])), ry, rz, r: (ry + rz) / 2, arc }; };
  // --- tail (tip first), trunk, neck
  const G = 1.02, TR = [0.26 * G, 0.18, 0.108, 0.056], s1 = 1 + P.chest * 0.35, s2 = 1 + P.chest, tail = [], trunk = [], neck = [];
  // (each tail joint's own plane: along it, up from it, across)
  const tailF = []; let end; { let x = -0.8, y = 0.74, z = 0, yaw = 0, pit = 0;
    DRAGON_TAIL.forEach(([dx, dy], k) => { yaw += P.tail[k]; pit += P.tailZ[k]; const L = Math.hypot(dx, dy), ang = Math.atan2(dy, dx) + pit, o = [x, y, z], t = unit([cos(ang) * cos(yaw), sin(ang), sin(yaw)]);
      x += cos(ang) * L * cos(yaw); y += sin(ang) * L; z += L * sin(yaw); const len = Math.hypot(x - o[0], y - o[1], z - o[2]), nv = unit([-t[1] * t[0], 1 - t[1] * t[1], -t[1] * t[2]]), sd = [t[1] * nv[2] - t[2] * nv[1], t[2] * nv[0] - t[0] * nv[2], t[0] * nv[1] - t[1] * nv[0]];
      tailF.push({ len, F: (u, v, w = 0) => B(...[0, 1, 2].map(i => o[i] + t[i] * u + nv[i] * v + sd[i] * w)) }); });
    end = { x, y, z, yaw: yaw + (P.spade || 0), pit }; }
  for (let k = 2; k >= 0; k--) for (let n = 0; n < 5; n++) { if (n === 4 && k > 0) continue; const u = 1 - 0.9 * n / 4, r = TR[k] + (TR[k + 1] - TR[k]) * u; tail.push(st(tailF[k].F, tailF[k].len * u, 0, 0, 1, r, r, UNDER, -1)); }
  for (let k = 0; k <= 12; k++) { const q = dragonTrunk(0.02 + 0.96 * k / 12), g = G * (1 + P.chest * 0.7); trunk.push(st(B, q.x * s1, q.y * s2, -q.ty, q.tx, q.ry * g, q.rz * g, UNDER)); }
  { const N = DRAGON_NECK; for (let k = 0; k <= 8; k++) { const f = k / 8 * (N.length - 1), i = Math.min(N.length - 2, Math.floor(f)), v = f - i, p = N[i], q = N[i + 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]), r = 0.235 + (0.13 - 0.235) * ease(k / 8);
    neck.push(st(nk, p[0] + (q[0] - p[0]) * v, p[1] + (q[1] - p[1]) * v, -(q[1] - p[1]) / l, (q[0] - p[0]) / l, r, r, UNDER)); } }
  tail.push(trunk[0]); neck.unshift(trunk[trunk.length - 1]);
  // (the joints' corners rounded off: a tail and neck that curve, not hinge)
  for (const [S, a0, b0] of [[tail, null, trunk[1]], [neck, trunk[trunk.length - 2], null]]) for (let w = 0; w < 3; w++) { const c0 = S.map(q => q.c.slice()); S.forEach((q, i) => { const p2 = i ? c0[i - 1] : a0 && a0.c, n2 = i < S.length - 1 ? c0[i + 1] : b0 && b0.c; if (!p2 || !n2 || q === trunk[0] || q === trunk[trunk.length - 1]) return; q.c = q.c.map((v, m) => v * 0.5 + (p2[m] + n2[m]) * 0.25); }); }
  // --- the head: a round skull running into a blunt snout; a jaw under it, two short thick horns
  const head = [[-0.112, 0.02, 0.02], [-0.085, 0.02, 0.085], [-0.04, 0.02, 0.127], ...DRAGON_SKULL, [0.605, -0.082, 0.05], [0.628, -0.087, 0.014]].map(([x, y, r]) => st(H, x, y, 0, 1, r * DRAGON_HEAD_K, r * DRAGON_HEAD_K * 1.05, 0));
  const jaw = [[0, -0.005, 0.072], [0.21, -0.02, 0.06], [0.42, -0.035, 0.042]].map(([x, y, r]) => st(J, x, y, 0, 1, r * DRAGON_HEAD_K, r * DRAGON_HEAD_K, 0));
  const sides = [-1, 1], horns = sides.map(z => ({ z, c: [0, 0.33, 0.66, 1].map(v => H((1 - v) ** 2 * -0.03 + 2 * (1 - v) * v * -0.21 + v * v * -0.36, (1 - v) ** 2 * 0.11 + 2 * (1 - v) * v * 0.23 + v * v * 0.42, z * (0.085 + 0.075 * v))), r: [0.042, 0.037, 0.028, 0.013].map(r => r * DRAGON_HEAD_K) }));
  const brows = sides.map(z => ({ z, c: [H(0.05, 0.12, z * 0.13), H(0.16, 0.112, z * 0.128), H(0.27, 0.065, z * 0.105)], r: [0.02, 0.034, 0.012].map(r => r * DRAGON_HEAD_K) }));
  // (at, n: the eye's place and the way it looks, in the head's frame)
  const eyes = sides.map(z => ({ z, at: [0.17, 0.062, z * 0.132], n: [0.35, 0.45, z], open: 1 - P.eyeShut })), nostrils = sides.map(z => H(0.55, -0.03, z * 0.045));
  const gape = jo > 0.1 ? [J(0.04, 0.02), H(0.14, -0.08), H(0.44, -0.1), J(0.36, 0)] : null;
  // --- the spikes down the spine: one row, evenly spaced along its top line from behind the head to the tail's end, tallest
  // over the shoulders, each a flat blade standing off the line and leaning along it toward the tail. Its upright and its
  // lean eased from joint to joint, so they turn together as the body bends. of: the run it stands on, i: its place in the row's line
  const spikes = []; { const line = [...neck.slice(1).reverse().slice(1).map(q => [q, 'neck']), ...trunk.slice().reverse().map(q => [q, 'trunk']), ...tail.slice(0, -1).reverse().map(q => [q, 'tail'])], m = line.length, at = i => Math.max(0, Math.min(m - 1, i));
    const soft = vs => { for (let w = 0; w < 40; w++) vs = vs.map((v, i) => { const a = vs[at(i - 1)], b = vs[at(i + 1)]; return [v[0] * 0.5 + (a[0] + b[0]) * 0.25, v[1] * 0.5 + (a[1] + b[1]) * 0.25, v[2] * 0.5 + (a[2] + b[2]) * 0.25]; }); return vs; };
    const ups = soft(line.map(([q]) => q.n)), top = line.map(([q], i) => q.c.map((v, k) => v + ups[i][k] * q.r * 0.93)), lean = soft(top.map((_, i) => unit(top[at(i + 1)].map((b, k) => b - top[at(i - 1)][k])))), cum = [0]; for (let i = 1; i < m; i++) cum.push(cum[i - 1] + Math.hypot(...top[i].map((v, k) => v - top[i - 1][k])));
    const { n, h: h0, from, to } = DRAGON_SPIKES, x1 = cum[m - 1] - to; for (let k = 0, i = 1; k < n; k++) { const u = k / (n - 1), w = from + (x1 - from) * u; while (i < m - 1 && cum[i] < w) i++; const v = (w - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]), mix = vs => vs[i - 1].map((b, j) => b + (vs[i][j] - b) * v), [q, of] = line[v > 0.5 ? i : i - 1];
      const t = unit(mix(lean)), up0 = unit(mix(ups)), dt = up0[0] * t[0] + up0[1] * t[1] + up0[2] * t[2], up = unit(up0.map((b, j) => b - t[j] * dt)), c = mix(top), h = h0 * (u < 0.3 ? 0.62 + 0.38 * u / 0.3 : 1 - 0.55 * (u - 0.3) / 0.7), pt = (al, y, ac) => c.map((b, j) => b + t[j] * al + up[j] * y + q.z[j] * ac);
      spikes.push({ c, up, z: q.z, h, of, i, tip: pt(0.55 * h, h, 0), a: pt(-0.4 * h, -0.05, 0), b: pt(0.4 * h, -0.05, 0), sides: [pt(0, -0.04, 0.17 * h), pt(0, -0.04, -0.17 * h)] }); }
    spikes.line = line.map(q => q[1]); spikes.neck = neck.length - 2; }
  // --- the blade on the tail's tip: a broad flat cone, standing on edge, pointing on along it (a little to the side it flicks)
  const spade = (() => { const { x, y, z, yaw, pit } = end, k = unit([-cos(pit) * cos(yaw), -sin(pit), sin(yaw)]), sd = unit([-k[2], 0, k[0]]), up = [sd[1] * k[2] - sd[2] * k[1], sd[2] * k[0] - sd[0] * k[2], sd[0] * k[1] - sd[1] * k[0]], at = (d, a, b) => B(...[x, y, z].map((v, i) => v + k[i] * d + sd[i] * a + up[i] * b)), d = dirOf(B);
    return { tip: at(0.5, 0, 0), ring: Array.from({ length: 8 }, (_, n) => at(-0.03, cos(n / 4 * Math.PI) * 0.07, sin(n / 4 * Math.PI) * 0.24)), c: at(-0.03, 0, 0), n: d(up), z: d(sd), ry: 0.24, rz: 0.07 }; })();
  // --- the legs: each foot's spot is found — on the ground where its hip would stand, swept back through the stance, lifted
  // and brought on through the swing — and the hip and knee solved to reach it, the whole leg leaning in or out to it: so a
  // planted foot stays put while the body sinks, rolls and sways over it. Lying (or aloft) it goes over to its rest (DRAGON_REST_LEG).
  const legs = [[-0.45, -0.29], [-0.45, 0.29], [0.36, -0.27], [0.36, 0.27]].map(([x0, z0], i) => { const hind = i < 2, L = DRAGON_LEG[hind ? 'hind' : 'fore'], T = DRAGON_REST_LEG[hind ? 'hind' : 'fore'], y0 = 0.62, s = Math.sign(z0), sd = dragonStride(phase, i), lie = (hind ? P.lieH : P.lieF) ?? P.lie, up = 1 - lie;
    const hipW = B(x0, y0), to = unB([hipW[0] + sd.x * DRAGON_STRIDE * P.g, DRAGON_FOOT + (DRAGON_LIFT * 1.8 * sd.up + sd.heel) * P.g, z0]); let tx = to[0] - x0, ty = to[1] - y0, tz = to[2] - z0;
    if (!hind && P.reach > 0.2) { const pw = P.ck * 5.5 + (s > 0 ? 0 : Math.PI), w = Math.min(1, (P.reach - 0.2) * 2); tx += (0.2 + 0.14 * sin(pw) - tx) * w; ty += (Math.max(ty, -0.3 + 0.1 * cos(pw)) - ty) * w; tz *= 1 - w; }   // rearing: the fore feet paw the air
    const [h, k, fa, fl] = dragonLegPose(L, T, tx, -Math.hypot(ty, tz), lie), al = Math.atan2(-tz, -ty) * up - s * T.out * lie, be = -s * T.swing * lie;   // (al: the leg's lean, be: the shin's turn round the knee)
    const turn = (v, a) => [v[0], v[1] * cos(a) - v[2] * sin(a), v[1] * sin(a) + v[2] * cos(a)], sw = ([x, y, z], a) => [x * cos(a) - y * sin(a), x * sin(a) + y * cos(a), z], plus = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
    const thigh = d => turn([sin(h) * d, -cos(h) * d, 0], al), shin = d => turn(sw(turn([sin(k) * d, -cos(k) * d, 0], be), h), al), long = d => turn([sin(fa) * d, -cos(fa) * d, 0], al * up);
    const hip = [x0, y0, z0], knee = plus(hip, thigh(L.th)), hock = plus(knee, shin(L.sh)), ankle = fl ? plus(hock, long(fl)) : hock, g = hind ? 1 : 0.8, across = unit(turn([0, 0, 1], al)), dB = dirOf(B);
    // (the leg as one run: a broad flat muscle inside the flank at its top, the thigh, the shin, a hind leg's long foot)
    const run = []; for (const [o, f, len, list] of [[hip, thigh, L.th, [[-0.15, 0.16 * g, 0.07 * g], [-0.05, 0.2 * g, 0.125 * g], [0.05, 0.2 * g, 0.15 * g], [0.14, 0.175 * g, 0.145 * g], [L.th * 0.62, 0.133 * g + 0.012, 0.118 * g + 0.012], [L.th - 0.03, hind ? 0.112 : 0.097, hind ? 0.108 : 0.094]]],
      [knee, shin, L.sh, [[0.04, hind ? 0.108 : 0.094, hind ? 0.105 : 0.092], [L.sh * 0.5, hind ? 0.095 : 0.085, hind ? 0.09 : 0.082], [L.sh - 0.03, fl ? 0.085 : 0.07, fl ? 0.082 : 0.07]]], ...(fl ? [[hock, long, fl, [[0.03, 0.082, 0.08], [fl * 0.5, 0.072, 0.07], [fl - 0.02, 0.068, 0.068]]]] : [])]) for (const [d, ry, rz] of list) run.push({ c: plus(o, f(d)), ry, rz });
    run.push({ c: ankle, ry: 0.066, rz: 0.066 });
    const stations = run.map((q, n) => { const a = run[Math.max(0, n - 1)].c, b = run[Math.min(run.length - 1, n + 1)].c, t = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), dz = across[0] * t[0] + across[1] * t[1] + across[2] * t[2], z = unit(across.map((v, j) => v - t[j] * dz)); return { c: B(...q.c), n: dB([z[1] * t[2] - z[2] * t[1], z[2] * t[0] - z[0] * t[2], z[0] * t[1] - z[1] * t[0]]), z: dB(z), ry: q.ry, rz: q.rz, r: (q.ry + q.rz) / 2, arc: 0 }; });
    // the foot: flat on the ground whatever the body does, rolling through the step; lying, turned a little out. Three toes hinge
    // at its front (flat as the heel lifts, curled in the air), a long claw on each
    const A = B(...ankle), ro = sd.roll * P.g * up, yw = s * (hind ? 0.5 : 0.35) * lie, tf = sd.toe * P.g * up, w = hind ? 1 : 0.92;
    const foot = (x, y, z = 0) => { const x1 = x * cos(ro) - y * sin(ro), y1 = x * sin(ro) + y * cos(ro); return [A[0] + x1 * cos(yw) - z * sin(yw), A[1] + y1, A[2] + x1 * sin(yw) + z * cos(yw)]; };
    const fan = (j, u, v) => { const a = j * 0.38, x = u * cos(a) - 0.01, y = v; return foot(DRAGON_TOE_BASE + x * cos(tf) - y * sin(tf), -0.062 + x * sin(tf) + y * cos(tf), j * 0.06 * w + u * sin(a)); };
    return { hind, side: s, root: hip, lie, hip: B(...hip), knee: B(...knee), hock: B(...hock), ankle: A, long: !!fl, run: stations, foot,
      sole: [[-0.075, -0.045, 0.02, 0.03], [-0.05, -0.048, 0.046, 0.062], [0.0, -0.05, 0.05, 0.085], [0.06, -0.054, 0.046, 0.1], [DRAGON_TOE_BASE + 0.02, -0.06, 0.036, 0.095]].map(([x, y, ry, rz]) => st(foot, x, y, 0, 1, ry, rz * w, 0)),
      toes: [-1, 0, 1].map(j => { const len = j ? 1 : 1.15; return { c: [fan(j, -0.02, 0), fan(j, 0.06 * len, 0), fan(j, 0.125 * len, -0.002)], r: [0.038, 0.04, 0.028], claw: [fan(j, 0.11 * len, 0.004), fan(j, 0.17 * len, -0.008), fan(j, 0.11 * len + 0.12, -0.036)], cr: [0.03, 0.02, 0.004] }; }) }; });
  // --- the wings: a bat's joints (S shoulder, E elbow, W wrist, F fingertips, M the scallops between them, R the web's edge, B its
  // root on the flank, C a panel's middle, billowed). Spread, the shared spread (dragonWingJoints) carried by dragonWingCarry; shut,
  // each joint lies at its own place on the hide (DRAGON_WING_LAID). at(joints, shares, lift): the point that mix of joints makes.
  const carry = dragonWingCarry(P), wa = P.wingAng ?? carry.ang, wp = P.wingAng === undefined ? carry.pitch : 0, spread = artEase(P.open, 0.04, 0.42);
  const wings = sides.map(sd => { const Q = dragonWingJoints(P.wingAng === undefined ? carry.fd : 1 - P.open, P.sl, sd), nF = Q.F.length, lag = (P.wingLag || 0) * sd, trail = p => [p[0], p[1], p[2] + lag * Math.hypot(p[0] - Q.W[0], p[1] - Q.W[1])], pt = { S: Q.S, E: Q.E, W: Q.W, B: Q.B };
    Q.F.forEach((p, k) => { pt['F' + k] = trail(p); }); Q.M.forEach((p, k) => { pt['M' + k] = trail(p); }); Q.R.forEach((p, k) => { pt['R' + k] = trail(p); });
    for (let k = 0; k < nF - 1; k++) { const c4 = [pt['F' + k], pt['M' + k], pt['F' + (k + 1)], Q.W]; pt['C' + k] = [0, 1, 2].map(c => c4.reduce((a, p) => a + p[c], 0) / 4 - (c === 2 ? sd * 0.07 * (1 - Q.e) : 0)); }
    const su = sin(wa), cu = cos(wa), cw = cos(wp), sw = sin(wp);
    const at = (ks, s = [1], lift = 0) => { let x = 0, y = 0, z = 0, a = 0, b = 0, c = 0; for (let i = 0; i < ks.length; i++) { const p = pt[ks[i]], r = DRAGON_WING_LAID[ks[i]], q = s[i]; x += p[0] * q; y += p[1] * q; z += p[2] * q; a += r[0] * q; b += r[1] * q; c += r[2] * q; }
      const open = [0.1 + x * cw, 1.03 + x * sw * cu + y * su - z * sd * cu, sd * (0.26 + y * cu - x * sw * su + z * sd * su)]; if (spread >= 1) return B(...open);
      const w = dragonWingRest(a, b, c + lift, P.chest); w[2] *= sd; return B(w[0] + (open[0] - w[0]) * spread, w[1] + (open[1] - w[1]) * spread, w[2] + (open[2] - w[2]) * spread); };
    return { side: sd, at, nF, web: Q.R.length }; });
  const mouth = J(0.45, 0.02), out = J(1.45, 0.02);
  return { B, H, J, tail, trunk, neck, head, jaw, gape, horns, brows, eyes, nostrils, spikes, spade, legs, wings, spread, mouth, dir: unit([out[0] - mouth[0], out[1] - mouth[1] - 0.12, out[2] - mouth[2]]), nose: H(0.52, 0.04) };
}
// --- the dragon on the 2D map ---
// (to scale with the map, as the 3D model: a tile is HALF_TW across the iso view, the 3D view's HPX tall — divided by the
// UNIT_SCALE drawUnit applies)
const DRAGON_K = HALF_TW * Math.SQRT2 * Math.sqrt(3) / 2 / UNIT_SCALE, DRAGON_C = HALF_TW / UNIT_SCALE, dragon2D = new Map();
function drawDragonBody(e){
  // the animation: its own clock and stride per dragon; the selection/outline mask pass re-draws the last pose
  let a = dragon2D.get(e.id);
  if (!a) dragon2D.set(e.id, a = { phase: 0, gait: 0, px: e.x, py: e.y, last: 0 });
  if (!window._maskDraw || !a.P) {
    const now = artNow(), dt = a.last ? Math.min(0.25, Math.max(0, now - a.last) / 1000) : 1 / 60; a.last = now;
    const moved = Math.hypot(...walkedSince(a, e)); a.moved = moved; a.dt = dt;
    dragonGaitStep(e, a, moved, dt, DRAGON_STRIDE);
    a.P = e.__deathAge != null ? dragonDeathPose(e.__deathAge) : dragonAnim(e, a, dt); a.S = dragonShape(a.P, a.phase);
    if (e.__deathAge == null) {
      // (the dust at the foot that lands; a slam's at both fore feet)
      const hd = (e.faceAng || 0) - a.P.yaw, dust = (i, n, sp, r) => { const [x, , z] = a.S.legs[i].ankle; spawnParticles(e.x + x * Math.cos(hd) - z * Math.sin(hd), e.y + x * Math.sin(hd) + z * Math.cos(hd), '#b7a27a', n, sp, r); };
      for (const i of a.P.ev.steps) dust(i, 2, 0.02, 0.6);
      if (a.P.ev.slam) for (const i of [2, 3]) dust(i, 4, 0.04, 1.4);
      dragonSounds(e, a.P.ev);
    }
  }
  X.save(); if (e.facing === -1) X.scale(-1, 1);                                                     // (it draws its own heading: undo drawUnit's mirror)
  const hd0 = (e.faceAng !== undefined ? e.faceAng : (e.dir !== undefined ? e.dir : 7) * Math.PI / 4) - (a.P.yaw || 0);   // (its stride's swing with it)
  const puffs = dragonFire2D(e, a, hd0), art = () => artDragon2D({ a, P: a.P, S: a.S, hd0, puffs });
  if (puffs.length || e.__deathAge != null || dragonAloft(e)) { art(); X.restore(); return; }   // (these reach past its box)
  const Z = SIL_DRAGON_SIZE; X.scale(1 / UNIT_SCALE, 1 / UNIT_SCALE); movingArt(e, 0, 0, -Z / 2, -SIL_DRAGON_ANCHOR_Y, Z, Z, () => { X.scale(UNIT_SCALE, UNIT_SCALE); art(); }); X.restore();
}
// The fire: a stream of puffs blown from the jaws along the head's line — the dragon's own (a.puffs), each in the world. Each
// flies STRAIGHT and fast, small and white-hot, for its reach (aloft, to where the sim burns — dragonFireAim, js/wildlife.js: the
// ground ahead, or a building's walls; on the ground, the breath's length) — a stream, bending as the head swings — and only
// then, where it lands, breaks into rolling fire, cooling through orange and red to smoke. Returns them as { d (depth), draw }:
// one blown away from the viewer is painted before the dragon, and hidden by it.
function dragonFire2D(e, a, hd0){ const P = a.P, S = a.S, K = DRAGON_K, Cc = DRAGON_C, TAU = Math.PI * 2, fx = Math.cos(hd0), fy = Math.sin(hd0), out = [];
  if (window._maskDraw) return out;
  // (puffs left from before it went out of view — it isn't drawn off screen, so they never burnt out — are dropped)
  { const nowMs = performance.now(); if (a.puffSeen !== undefined && nowMs - a.puffSeen > 400 && a.puffs) a.puffs.length = 0; a.puffSeen = nowMs; }
  const puffs = a.puffs || (a.puffs = []), n = (a.dt || 0) * 30; a.dt = 0;   // (30: its numbers are per authored tick)
  for (const p of puffs) { p.x += p.vx * n; p.y += p.vy * n; p.h += p.vh * n; p.life -= n;
    if (!p.land) { p.go -= p.sp * n;
      if (p.go <= 0 || p.h <= 0) { p.land = Math.max(1, p.life); const an = cosmeticRandom() * TAU, k = p.sp * 0.12;   // it lands: breaks up and rolls out
        p.vx = p.vx * 0.12 + Math.cos(an) * k; p.vy = p.vy * 0.12 + Math.sin(an) * k; p.vh = Math.abs(p.vh) * 0.15 + 0.012; } }
    else { const dr = Math.pow(0.86, n); p.vx *= dr; p.vy *= dr; p.vh = p.vh * dr + 0.003 * n; }
    if (p.h < 0) p.h = 0; }
  a.puffs = puffs.filter(p => p.life > 0);
  if (P.flame > 0) { const m0 = S.mouth, dm = S.dir, toW = (x, z) => [x * fx - z * fy, x * fy + z * fx];
    const [ox, oy] = toW(m0[0], m0[2]), [vx, vy] = toW(dm[0], dm[2]), fy2 = P.fly || 0;
    let dxw = vx, dyw = vy, dhw = dm[1], far = 2.6;
    const gA = fy2 > 0 ? null : dragonGroundAim(e), kA = gA ? 1 : fy2;
    if (kA > 0) { const A = gA || dragonFireAim(e), fa = e.faceAng || 0, gx = (A.dx != null ? A.dx : Math.cos(fa)) * A.s - ox, gy = (A.dy != null ? A.dy : Math.sin(fa)) * A.s - oy, gh = A.h - m0[1], gl = Math.hypot(gx, gy, gh) || 1;
      dxw += (gx / gl - dxw) * kA; dyw += (gy / gl - dyw) * kA; dhw += (gh / gl - dhw) * kA; far += (gl - far) * kA; }
    { const l = Math.hypot(dxw, dyw, dhw) || 1; dxw /= l; dyw /= l; dhw /= l; }
    for (a.fire = (a.fire || 0) + n * 150 / 30 * P.flame * (1 + 0.4 * fy2); a.fire >= 1; a.fire--) { const sp = far / (4.2 + cosmeticRandom() * 1.6), j = () => (cosmeticRandom() - 0.5) * sp * 0.07, life = 15 + cosmeticRandom() * 7, lead = cosmeticRandom() * sp * n;
      a.puffs.push({ x: e.x + ox + dxw * lead, y: e.y + oy + dyw * lead, h: m0[1] + dhw * lead, vx: dxw * sp + j(), vy: dyw * sp + j(), vh: dhw * sp + j(), sp, far, go: far * (0.9 + cosmeticRandom() * 0.2) - lead, land: 0,
        life, max: life, size: (3 + cosmeticRandom() * 2) * (1 + 0.5 * fy2) }); } }
  const sm2 = x => x * x * (3 - 2 * x);
  for (const p of a.puffs) { const dx = p.x - e.x, dy = p.y - e.y, cx = (dx - dy) * Cc, cy = (dx + dy) * Cc / 2 - p.h * K, tl = p.land ? Math.min(1, 1 - p.life / p.land) : 0;
    // (the stream widens a little, and yellows, along its length)
    const run = p.land ? 1 : Math.max(0, Math.min(1, 1 - p.go / p.far));
    const r = p.size * (p.land ? 1.05 + 2.3 * sm2(Math.min(1, tl * 1.5)) : 0.6 + 0.45 * run) / UNIT_SCALE, al = Math.min(1, (1 - tl) * 3) * 0.9;
    const col = !p.land ? (run < 0.45 ? '#fff3a8' : '#ffdc6a') : tl < 0.18 ? '#ffd45a' : tl < 0.42 ? '#ffa02a' : tl < 0.66 ? '#f0641c' : tl < 0.86 ? '#b02a14' : '#4a3530';
    out.push({ d: dx + dy, draw: () => { X.save(); X.fillStyle = col; X.globalAlpha *= al * 0.25; X.beginPath(); X.arc(cx, cy, r * 1.7, 0, TAU); X.fill(); X.globalAlpha *= 4; X.beginPath(); X.arc(cx, cy, r, 0, TAU); X.fill(); X.restore(); } }); }
  return out; }
// ---- The 2D painter ----
// A few big rounded pieces — tail, trunk, neck, head — under a bold outline, one light over them all; large spikes, a pale
// belly, each wing one shape. S: dragonShape's; hd0: the heading it is drawn at; puffs: its fire's, by depth.
function artDragon2D({ a, P, S, hd0, puffs }){ const C = DRAGON_COL, K = DRAGON_K, RR = DRAGON_C * Math.SQRT2;
  const kit = projKit(hd0), { depth, tube } = kit, px = m => [m[0] * RR, m[1] * K, m[2] * RR], fr = f => (x, y, z = 0) => px(f(x, y, z)), dOf = m => depth(m[0], m[2]) / RR;
  const B = fr(S.B), H0 = fr(S.H), LINE = '#141a14', ez = artEase;
  const list = [], piece = (d, tones, sh, make, q = {}) => { const n = kit.parts.length; make(); const g = { d, tones, sh, parts: kit.parts.splice(n), ...q }; list.push(g); return g; };
  const hide = ['#38443a', '#4e5c4e', '#62715d'], SH = [3, 7.4], D = dOf(B(0, 0.76)), limb = (col, q, k, w = 1) => tube(col, q.c.map(px), q.r.map(r => r * w * RR), k);
  // --- the spine's runs, their stations on the art's scale
  const { tail, trunk, neck } = S; for (const L of [tail, trunk, neck, S.head, S.jaw]) for (const q of L) q.at = px(q.c);
  const run = L => tube(hide[1], L.map(q => q.at), L.map(q => q.r * RR), 'b');
  // its underside: from each ring, the part of its pale arc that faces us — one smooth ribbon down the run
  const view = [kit.view[0], kit.view[1], kit.view[2]], belly = (S, chest, W = trunk[0].arc) => { const L = [], R = []; let on = [], pf = 0, pc = null, pw = 0;
    const flush = () => { if (L.length > 1) on.push(L.concat(R.reverse()).slice()); L.length = 0; R.length = 0; };
    // (the rings' tilts evened out along the run: a sharp bend between two left a notch)
    let ns = S.map(q => q.n); for (let w = 0; w < 3; w++) ns = ns.map((n, i) => { const m = n.map((v, k) => v * 2 + ns[Math.max(0, i - 1)][k] + ns[Math.min(ns.length - 1, i + 1)][k]), l = Math.hypot(...m) || 1; return m.map(v => v / l); });
    S = S.map((q, i) => ({ ...q, n: ns[i] }));
    const arcs = []; for (const [k, q] of S.entries()) { const va = q.n[0] * view[0] + q.n[1] * view[1] + q.n[2] * view[2], vb = q.z[0] * view[0] + q.z[1] * view[1] + q.z[2] * view[2], f = Math.atan2(vb, -va);
      let lo = Math.max(-W, f - Math.PI / 2 - 0.04), hi = Math.min(W, f + Math.PI / 2 + 0.04);
      // (turning out of sight it narrows onto the body's edge, to nothing)
      const wide = artEase(hi - lo, 0.35, 1), l0 = lo, h0 = hi; if (hi > lo && wide < 1) { if (lo > -W) hi = lo + (hi - lo) * wide; else if (hi < W) lo = hi - (hi - lo) * wide; }
      const at = h => kit.P(...[0, 1, 2].map(i => q.at[i] + (-Math.cos(h) * q.n[i] + Math.sin(h) * q.z[i]) * q.r * (Math.abs(h) < W - 1e-6 && (h === l0 || h === h0) ? 1.3 : 1.02) * (i === 1 ? K : RR)));
      // (it ends in a round, not a cut, where the ring after turns its underside away; and never crosses over the back)
      if (L.length && Math.abs(f - pf) > Math.PI) flush(); pf = f;
      const seen = hi - lo >= 0.03, c = at(Math.max(-W, Math.min(W, f)) * 0.3), to = (p2, q, w) => [p2[0] + (q[0] - p2[0]) * w, p2[1] + (q[1] - p2[1]) * (1 - (1 - w) ** 2)];
      if (!seen) { if (L.length && pw > 0.9) { const a = L[L.length - 1], b = R[R.length - 1]; for (const w of [0.3, 0.6, 0.85]) { L.push(to(a, c, w)); R.push(to(b, c, w)); } } flush(); pc = c; continue; }
      const a = at(lo), b = at(hi); arcs[k] = [a, b, ...[0.25, 0.5, 0.75].map(u => at(lo + (hi - lo) * u))]; if (!L.length && pc && wide > 0.9) for (const w of [0.85, 0.6, 0.3]) { L.push(to(a, pc, w)); R.push(to(b, pc, w)); } pc = null; pw = wide; L.push(a); R.push(b); } flush();
    // (seen from the front the chest's own end shows too: its pale lower half, round to the bottom. Round the chest, where the
    // rings bend up into the neck, each four in a row are wrapped together: one smooth edge, no notch between two)
    const wrap = []; for (let k = chest - 4; k < chest + 6; k++) { const q = S[k], tg = S[k + 1].c.map((v, m) => v - S[k - 1].c[m]), tl = Math.hypot(...tg) || 1, w = 0.95 * artEase((tg[0] * view[0] + tg[1] * view[1] + tg[2] * view[2]) / tl, 0.35, 0.85) * (1 - artEase(P.lie, 0, 0.5)), ps = (arcs[k] || []).slice();
      if (w > 0.05) for (let i = 0; i <= 12; i++) { const h = -w + w * i / 6; ps.push(kit.P(...[0, 1, 2].map(m => q.at[m] + (-Math.cos(h) * q.n[m] + Math.sin(h) * q.z[m]) * q.r * 1.02 * (m === 1 ? K : RR)))); } wrap.push(ps); }
    if (P.lie < 0.5) for (let k = 0; k + 3 < wrap.length; k++) if (wrap.slice(k, k + 4).every(q => q.length)) on.push(artHull(wrap.slice(k, k + 4).flat()));
    const P2 = new Path2D(); for (const ps of on) { let ar = 0; ps.forEach((v, i) => { const u = ps[(i + 1) % ps.length]; ar += v[0] * u[1] - u[0] * v[1]; }); if (ar < 0) ps.reverse(); ps.forEach((v, i) => i ? P2.lineTo(...v) : P2.moveTo(...v)); P2.closePath(); }
    const paint = g => { X.save(); X.clip(P2, 'nonzero'); X.fillStyle = '#a7a27a'; X.fill(P2); X.fillStyle = '#c3bf8e'; X.fill(g.inner[0]); X.fillStyle = '#d5d1a3'; X.fill(g.inner[1]); X.restore(); }; paint.path = P2; return paint; };
  const ring = (q, k = 1.1) => ({ c: kit.P(...q.at), r1: q.r * RR * k, r2: q.r * RR * k, rot: 0 }), side = (S, i) => dOf(S[i].at) - D;
  const hc = H0(0.05, 0.02);
  // (what is over what takes a clear change to swap: near the line, a sway of the head or tail flicked it to and fro)
  const was = a.over2 || (a.over2 = {}), hold = (k, v, b) => { const r = v > (was[k] === undefined ? 0 : was[k] ? -b : b);  return was[k] = r; };
  const tD = hold('tail', side(tail, 8), 0.25) ? D + 0.3 : D - 0.6, nD = hold('neck', side(neck, 6), 0.3) ? D + 0.4 : D - 0.4, hD = nD + (hold('head', dOf(hc) - dOf(neck[5].at), 0.08) ? 0.16 : -0.1);
  // (the trunk and neck take the strip of the tail's root only: a tail curled up behind showed its underside on the shoulder)
  const root = tail.slice(-8, -1), paleT = belly([...tail.slice(0, -1), ...trunk.slice(0, -1), ...neck], tail.length + trunk.length - 2), pale = belly([...root, ...trunk.slice(0, -1), ...neck], root.length + trunk.length - 1);
  const body = [piece(tD, hide, SH, () => run(tail), { nm: 'tail', line: LINE, cut: ring(trunk[0]), over: paleT }), piece(D, hide, SH, () => run(trunk), { nm: 'trunk', line: LINE, cut: [ring(trunk[0]), ring(neck[0])], over: pale }),
    piece(nD, hide, SH, () => run(neck), { nm: 'neck', line: LINE, cut: [ring(neck[0]), ring(neck[1])], over: pale })];
  // each run's light (its neighbours' ends with it: no rim at a joint)
  const scr = S => [S.map(q => kit.P(...q.at)), S.map(q => q.r * RR)], runs = [[...tail, ...trunk.slice(1, 5)], [...tail.slice(-5, -1), ...trunk, ...neck.slice(1, 5)], [...trunk.slice(-5, -1), ...neck]].map(S => artInner(...scr(S)));
  body.forEach((g, i) => g.inner = runs[i]);
  // --- the head, the jaw under it, its horns
  // (neck into skull one skin, whichever is the nearer: no line where they meet, one light over both)
  { const L = S.head.slice(3, 8), N = neck.slice(-5), skull = L[0]; body.push(piece(hD, hide, SH, () => tube(hide[1], L.map(q => q.at), L.map(q => q.r * RR), 'h'), { line: LINE, cut: [ring(N[4], 1.12), ring(N[3], 1.12), ring(N[2], 1.12)] }));
    body[2].cut = [...body[2].cut, ring(skull, 1.05), ring(L[1], 1.05)]; body[3].inner = artInner(...scr([...N, ...L])); runs[2].forEach((q, i) => q.addPath(artInner(...scr([N[4], ...L.slice(0, 2)]))[i])); }
  // (the lit throat lies in the jaw, under the snout: over the one, behind the other. As wide as the mouth)
  if (S.gape) piece(hD - 0.01, [C.glow], null, () => { const z = S.H(0, 0, 0.055).map((v, m) => v - S.H(0, 0, 0)[m]), q = artHull([-1, 1].flatMap(k => S.gape.map(m => kit.P(...px(m.map((v, n) => v + z[n] * k)))))); kit.parts.push({ path: () => { q.forEach((v, i) => i ? X.lineTo(...v) : X.moveTo(...v)); X.closePath(); } }); }, { line: LINE, lw: 1 });
  piece(hD - 0.02, ['#39463a', '#48573f'], [1.2], () => tube(C.dark, S.jaw.map(q => q.at), S.jaw.map(q => q.r * RR), 'h'), { line: LINE });
  for (const h of S.horns) { const f = hold('horn' + h.z, dOf(px(h.c[0])) - dOf(hc) + 0.09, 0.04); piece(f ? Math.max(hD, nD) + 0.05 : hD - 0.05, ['#b9ac8b', C.horn], [0.9], () => limb(C.horn, h, 'h'), { line: LINE }); }
  // the brow, a dark plate over each eye that faces us; a nostril
  S.brows.forEach((b, i) => { const z = b.z, o = H0(0.17, 0.1, 0), q = H0(0.17, 0.1, z), v = ez(kit.faces([q[0] - o[0], K * 0.7, q[2] - o[2]]), 0.05, 0.4); if (v < 0.1) return;
    piece(hD + 0.09, ['#232b25', '#3c4a3d'], [0.8], () => limb('#000', b, 'h', v), { bare: true });
    const n = kit.P(...px(S.nostrils[i])); list.push({ d: hD + 0.06, tones: ['#1a211b'], bare: true, parts: [{ path: () => { X.moveTo(n[0] + 0.55 * v, n[1]); X.arc(n[0], n[1], 0.55 * v, 0, Math.PI * 2); } }] }); });
  // (an eye: a yellow almond's round, a slit down it; shut, a line)
  for (const { at, n, open } of S.eyes) { const w = artEye(kit, H0, at, n, 1.75), pu = artEye(kit, H0, at, n, 1.45, 0.01); if (!w) continue; const c = kit.P(...H0(...at)), c1 = kit.P(...H0(at[0] + 0.1, at[1] - 0.01, at[2])), r = Math.atan2(c1[1] - c[1], c1[0] - c[0]);
    list.push({ d: hD + 0.06, tones: ['#12160f'], bare: true, parts: [{ path: () => { flatEye(X, w, c, r, 1.25, 0.28 + 0.92 * open); } }] });
    if (open > 0.25) { list.push({ d: hD + 0.07, tones: [C.eye], bare: true, parts: [{ path: () => flatEye(X, w, c, r, 0.95, 0.75 * open) }] }); if (pu) list.push({ d: hD + 0.08, tones: ['#12160f'], bare: true, parts: [{ path: () => flatEye(X, pu, c, r, 0.36, 0.85 * open) }] }); } }
  // --- spikes: the nearer over the farther. By a joint one stands on both runs, so the nearer run doesn't cut its foot — but
  // one on the shoulders stays behind a neck that rises in front of it
  { let row = 0, was0 = 0; const line = S.spikes.line, dRun = { neck: nD, trunk: D, tail: tD }, nN = S.spikes.neck; S.spikes.forEach((s, k) => { const i = s.i, own = dRun[s.of], hull = artHull([s.tip, s.a, s.b, ...s.sides].map(m => kit.P(...px(m)))), faces = s.up[0] * view[0] + s.up[1] * view[1] + s.up[2] * view[2] + 0.12, fk = hold('spike' + k, faces, 0.05);
      const near = [-3, 3].map(j => dRun[line[Math.max(0, Math.min(line.length - 1, i + j))]]), base = i < nN ? Math.max(nD, i > nN - 6 ? D : nD) : Math.max(own, ...near.filter(v => v !== nD)), dv = dOf(px(s.c)), dl = dv - (k ? was0 : dv), order = 0.012 * (row = k ? row + (hold('row' + k, dl, 0.04) ? 1 : -1) * Math.max(0.01, Math.abs(dl)) : dv); was0 = dv;
      piece((fk ? base + 0.04 : own - 0.04) + order, ['#232b25', '#3c4a3d'], [1.1], () => kit.parts.push({ path: () => { hull.forEach((p, j) => j ? X.lineTo(...p) : X.moveTo(...p)); X.closePath(); } }), { nm: 'spike' + k + '#', line: LINE, lw: 1.1 }); }); }
  // --- the blade on the tail's tip
  const tailEnd = [S.spade.tip, ...S.spade.ring].map(px);
  { const h = artHull(tailEnd.map(m => kit.P(...m))); piece(tD + (hold('spade', dOf(tailEnd[0]) - dOf(tail[0].at), 0.06) ? 0.09 : -0.02), ['#232b25', '#3c4a3d'], [1.6], () => kit.parts.push({ path: () => { h.forEach((q, i) => i ? X.lineTo(...q) : X.moveTo(...q)); X.closePath(); } }), { nm: 'spade', line: LINE }); }
  // --- legs: a thigh melting into the flank, knee, shin and hock, the foot, its toes and their claws
  const legs = [], feet = [], shoulders = [];
  // (end-on or side-on two legs stand at one depth: which leads is kept, not traded at every step)
  const leftOn = hold('left', dOf(B(0, 0.62, 0.28)) - dOf(B(0, 0.62, -0.28)), 0.05), foreOn = hold('fore', dOf(B(0.36, 0.62, 0)) - dOf(B(-0.45, 0.62, 0)), 0.05);
  S.legs.forEach((l, i) => { const { hind, lie } = l, [hx, hy, z] = l.root, left = z > 0, Hp = px(l.hip), s = dOf(Hp) - D, far = ez(-s, -0.05, 0.4), near = dOf(Hp) - dOf(B(hx, hy, 0)), late = 0.2 * ez(-near, 0, 0.12), gone = 1 - Math.max(hind ? ez(s, late, 0.3 + late) : 0, hind ? ez(near, 0.08, 0.36) : ez(near, 0.04, 0.24)), dN = D + (hind ? 0.25 : !foreOn ? 0.2 : lie < 0.5 ? 0.43 : 0.33) + (left === leftOn ? 0.008 : 0), dF = D - 1 + (left === leftOn ? 0.02 : 0) + (hind !== foreOn ? 0.04 : 0);
    const tn = hide.map(c => artMix(c, '#2a352c', 0.5 * far)), skin = [...l.run, ...l.sole.slice(2)], pts = skin.map(q => px(q.c)), rs = skin.map(q => q.r * RR), ft = fr(l.foot);
    // (a leg stands beside the body: over it as the leg's own side turns to us — a hind one also from behind, a front one never
    // from the front, where the chest bulges ahead of it)
    // (turning from one side to the other the belly's edge draws back up off a leg, never the whole thigh out at once)
    const claws = dOf(px(l.toes[0].claw[1])) <= dOf(px(l.toes[2].claw[1])) ? l.toes : l.toes.slice().reverse();
    const m = l.toes[1], clawOn = hold('claw' + i, dOf(px(m.claw[2])) - dOf(px(m.c[2])) + 0.08, 0.02);
    for (const d of [...(gone > 0 ? [dF] : []), ...(gone < 1 ? [dN] : [])]) {
    // (a claw over its toe, as it grows out of it — under it as the foot points away)
    claws.forEach((t, n) => piece(d + (clawOn ? 0.004 : 0.001) + n * 1e-4, ['#c4b896', C.horn], [0.5], () => tube(C.horn, t.claw.map(px), t.cr.map(r => r * 0.88 * RR), 'l'), { nm: 'claw' + i + n + (d < D), line: LINE, lw: 1 }));
    // (haunch to toes one skin: no line where the shin meets the foot)
    const lg = piece(d + 0.003, tn, SH, () => { tube(C.body, pts, rs, 'l'); for (const t of l.toes) limb(C.body, t, 'l'); }, { nm: 'leg' + i + (d < D ? 'far' : 'near'), line: LINE, cut: d > D ? { c: kit.P(...B(hx, hy + 0.12, z)), r1: 0.235 * RR, r2: 0.235 * RR, rot: 0 } : null, ...(d > D ? { edge: pale.path } : {}) }); if (d > D && gone > 0) { lg.gone = [gone, pts, rs, ft]; lg.fore = !hind; }  lg.inner = artInner(pts.map(q => kit.P(...q)), rs); for (const t of l.toes) artInner(t.c.map(q => kit.P(...px(q))), t.r.map(q => q * RR)).forEach((q, n) => lg.inner[n].addPath(q)); if (d > D) lg.inner.forEach((q, n) => q.addPath(runs[1][n])); legs.push(lg); }
    if (!hind && gone < 1) shoulders.push({ c: kit.P(...B(hx, hy + 0.05, z)), r1: 0.24 * RR, r2: 0.24 * RR, rot: 0 }); feet.push([[ft(-0.06, -0.05, 0), 0.11 * RR], [ft(0.2, -0.05, 0), 0.135 * RR]]); });   // (its shadow shows round the paw: it stands on the ground)
  body[2].cut = [...body[2].cut, ...shoulders];
  // --- wings: at rest laid round the body, opened the membrane between its bones (dragonShape's)
  const fo = S.spread, wings = [], webs = []; for (const w of S.wings) { const sd = w.side, s = sd * (Math.cos(hd0) - Math.sin(hd0)), wGone = fo > 0.05 ? (hold('wing' + sd, s + 0.35, 0.08) ? 0 : 1) : 1 - ez(s, -0.7, -0.05);
    const j = k => px(w.at([k])), Sh = j('S'), E = j('E'), W = j('W'), Bk = j('B'), F = Array.from({ length: w.nF }, (_, k) => j('F' + k)), M = F.slice(1).map((_, k) => j('M' + k)), R = Array.from({ length: w.web }, (_, k) => j('R' + k));
    const pp = m => kit.P(...m), polyOf = ms => { const v = ms.map(pp); let ar = 0; v.forEach((p2, i) => { const q = v[(i + 1) % v.length]; ar += p2[0] * q[1] - q[0] * p2[1]; }); if (ar < 0) v.reverse(); kit.parts.push({ ms, path: () => { v.forEach((p2, i) => i ? X.lineTo(...p2) : X.moveTo(...p2)); X.closePath(); } }); };
    const web = [[Sh, E, W, F[w.nF - 1], ...R, Bk], [W, ...F.flatMap((q, k) => k < M.length ? [q, M[k]] : [q])]]; if (fo > 0.05) webs.push(web);
    // (and a resting wing goes behind the back from its lower edge up)
    // (a neck standing nearer than the wing's root covers it)
    const hid = hold('root' + sd, dOf(neck[2].at) - dOf(Sh), 0.05) ? { behind: { by: [body[2]], edge: new Path2D(), near: artRunPath(new Path2D(), [Sh, E].map(pp), [0.09 * RR, 0.09 * RR]), off: [0, 0] } } : {};
    const ys = [Sh, E, W, Bk, ...F].map(m => pp(m)[1]), yl = Math.max(...ys) + 3, yh = Math.min(...ys) - 5;
    for (const [d, ow] of [...(wGone > 0 ? [[D - 0.5, {}]] : []), ...(wGone <= 0 ? [[D + 0.47, {}]] : wGone < 1 ? [[D + 0.47, { wipe: { at: [0, yl + (yh - yl) * wGone], n: [0, -1] } }]] : [])]) {
    { const g = piece(d, ['#434f44', '#58665a', '#6b7a69'], [1.6, 3.6], () => { web.forEach(polyOf); tube('#000', [W, F[0]], [0.05 * RR, 0.02 * RR], 'w'); }, { line: LINE, over: () => { X.fillStyle = '#4c594e'; for (let k = 0; k < M.length; k++) { X.beginPath(); [W, F[k], M[k]].forEach((q, n) => n ? X.lineTo(...pp(q)) : X.moveTo(...pp(q))); X.fill(); } }, nm: 'web' + sd + (d < D), fade: 1 - wGone, ...ow }); if (d > D || wGone >= 1) wings.push(g); }
    for (const q of F.slice(1, -1)) piece(d + 0.002, ['#222b24'], null, () => tube('#000', [W, q], [0.02 * RR, 0.007 * RR], 'w'), { nm: 'bone' + sd + (d < D), bare: true, ...ow });
    piece(d + 0.004, ['#2b352c', '#526150'], [0.9], () => tube('#000', fo > 0.02 ? [Sh, E, W] : [E, W], (fo > 0.02 ? [0.062 * fo, 0.03 + 0.022 * fo, 0.054] : [0.03, 0.054]).map(r => r * RR), 'w'), { nm: 'arm' + sd + (d < D), line: LINE, lw: 1.2, ...ow, ...(d > nD ? hid : {}) }); } }
  // --- what lies over what: the wing and the head shade the body under them, the trunk the legs it stands over
  const shadeBy = (g, by, dx, dy) => { const was = g.over; g.over = g2 => { if (was) was(g2); X.fillStyle = 'rgba(14,20,16,0.3)'; for (const q of by) if (q.d > g.d) { X.save(); if (q.fade !== undefined) X.globalAlpha *= q.fade; X.translate(dx, dy); X.fill(q.path); X.restore(); } }; };
  const wd = 1.6 + 1.8 * fo; for (const g of [body[0], body[1], ...legs.filter(q => q.d > D)]) shadeBy(g, wings, wd * 0.8, wd * 1.5); shadeBy(body[1], [body[3]], 1.4, 3);   // (not the neck: it runs on into the head)
  for (const g of legs) if (g.d < D) shadeBy(g, [body[1]], 1, 4);
    else if (g.gone) { const [gone, pts, rs, ft] = g.gone, sp = pts.map(q => kit.P(...q)), by = [body[1], body[2]], near = artRunPath(new Path2D(), [...sp, kit.P(...ft(-0.03, -0.05, 0)), kit.P(...ft(0.24, -0.05, 0))], [...rs, 0.1 * RR, 0.1 * RR].map(r => r + 2));
      // (the body's edge draws back the way it lies from the leg: up off a hind leg, in across the chest off a front one)
      const c0 = kit.P(...neck[1].at), dv = g.fore ? [c0[0] - sp[0][0], Math.min(-1, c0[1] - sp[0][1])] : [0, -1], dl = Math.hypot(...dv), u = dv.map(v => v / dl), dot = q => q[0] * u[0] + q[1] * u[1];
      const amt = (1 - gone) * Math.max(0, Math.max(...sp.map((q, i) => dot(q) + rs[i])) - Math.min(...[...trunk, neck[1]].map(q => dot(kit.P(...q.at)) - q.r * RR)) + 3), off = [u[0] * amt, u[1] * amt], edge = new Path2D();
      const was = g.over; g.over = g2 => { if (was) was(g2); X.fillStyle = 'rgba(14,20,16,0.3)'; X.save(); X.translate(1, 4); X.fill(edge); X.restore(); }; g.behind = { by, edge, near, off }; }
  // --- its shadow: every part's own circle laid on the ground, a little down the light by its height (so far as a standing dragon's)
  if (!window._maskDraw && !window._povDraw) { const g2 = new Path2D(), flat = q => { const c = kit.P(q[0], 0, q[2]), h = Math.min(q[1], 1.3 * K); return [c[0] + h * 0.16, (c[1] + h * 0.05) * 2]; }, lay = (S, k = 1) => artRunPath(g2, S.map(q => flat(q.at || q[0])), S.map(q => (q.at ? q.r * RR : q[1]) * k));
    lay([...tail, ...trunk, ...neck], 0.92); lay([...S.head.slice(3, 8).map(q => [q.at, q.r * 0.92 * RR])]); for (const q of feet) lay(q);
    const poly = ms => { const v = ms.map(m => flat(m)); let ar = 0; v.forEach((p2, i) => { const q = v[(i + 1) % v.length]; ar += p2[0] * q[1] - q[0] * p2[1]; }); if (ar < 0) v.reverse(); v.forEach((p2, i) => i ? g2.lineTo(...p2) : g2.moveTo(...p2)); g2.closePath(); };
    poly(artHull3(tailEnd, flat)); for (const w of webs) for (const m of w) poly(m);
    const g3 = new Path2D(); g3.addPath(g2, new DOMMatrix([1, 0, 0, 0.5, 0, 0])); X.fillStyle = SHADOW_FILL; X.fill(g3); }
  const back = puffs.filter(q => q.d <= D), front = puffs.filter(q => q.d > D); for (const q of back) q.draw(); artPieces(list); for (const q of front) q.draw(); }
