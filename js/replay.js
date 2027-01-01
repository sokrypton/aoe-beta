// ---- REPLAYS ----
// A recorded match: the world as it began (a save), every command with its tick, a checksum now and then, and `notes`, what
// the player did at the keyboard: [tick, text, kind, answer], kind 0 an order, 1 a comment, 2 what it read, 3 its notes on the match; a fifth entry, 1: the second of two
// agents' (`players`, both names), whose side the watcher can take. The sim is deterministic, so running the commands again IS the match. The watching speed is the frame
// loop's alone, never GAME_SPEED: the sim reads that (the AI's hands, the dragon's meal).
// The match's own diary, for the watcher (js/versus.js): `events` [tick, 'lost' | 'built', team, what, x, y], [tick, 'age', team, age]
// and `curve` [tick, army of each, villagers of each]. Written while it is recorded, or on the way through an older recording.
let matchDiary = null;   // {events, curve, to: written up to, last: id → what stood there, age}
function diaryFor(d) { d.events = d.events || []; d.curve = d.curve || []; matchDiary = { events: d.events, curve: d.curve, to: -1, last: null, age: null }; }
function diaryTick() {
  const D = matchDiary; if (!D || tick <= D.to || tick % 10 && !gameOver) return;
  D.to = tick; const now = new Map(), army = [0, 0], vils = [0, 0];
  for (const e of entities) {
    if (e.team !== 0 && e.team !== 1 || !(e.hp > 0) || e.type === 'building' && !e.complete || e.utype === 'sheep') continue;
    const k = e.utype || e.btype; now.set(e.id, [e.team, k, Math.round(e.x), Math.round(e.y)]);
    if (k === 'villager') vils[e.team]++; else if (e.type === 'unit' && isArmyUnit(k)) army[e.team]++;
    if (D.last && (k === 'TC' || k === 'CASTLE') && !D.last.has(e.id)) D.events.push([tick, 'built', e.team, k, e.x, e.y]);
  }
  if (D.last) for (const [id, p] of D.last) if (!now.has(id)) { const e = entitiesById.get(id); if (!e || !(e.hp > 0)) D.events.push([tick, 'lost', ...p]); }
  for (const t of [0, 1]) if (D.age && teamAge[t] > D.age[t]) D.events.push([tick, 'age', t, teamAge[t]]);
  D.last = now; D.age = [teamAge[0], teamAge[1]];
  if (tick % 200 === 0 || gameOver) D.curve.push([tick, ...army, ...vils]);
}

const REPLAY_FORMAT = 1, REPLAY_MARK = 1000, REPLAY_KEY = 5 * 60 * TPS, REPLAY_RATES = [1, 2, 4, 8, 16];

// Recording (tools/play-seat.js): begins with the world as it stands.
function replayRecord(by) {
  DET.log = { commands: [] };
  const rec = { replay: REPLAY_FORMAT, net: NET_PROTOCOL_VERSION, by, foe: (AI_LEVELS[(teamControllers[1] || {}).difficulty] || {}).name || '', save: JSON.stringify(serializeGame()), notes: [], marks: [] };
  diaryFor(rec); return rec;
}
function replayFile(rec) {
  return { ...rec, end: tick, cmds: DET.log.commands.map(c => [c.execTick, c.team, c.seq, c.cmd]) };
}

let replay = null;   // {data, rate, paused, follow, all, jump, keys, ci, ni, off, glide}
function replayHolds() { return !!replay && (replay.paused || replay.jump != null); }

function startReplay(data) {
  if (data.replay !== REPLAY_FORMAT || data.net !== NET_PROTOCOL_VERSION) { showMsg('This replay was recorded on another version of the game'); return; }
  if (netRole) leaveMpSession();
  endReplay();
  if (data.players && !data.curve) diaryFor(data);
  replay = { data, rate: 1, paused: false, follow: true, all: false, jump: null, keys: [[-1, data.save]], ci: 0, ni: 0, off: false, glide: null, seat: 0, met: [new Set(), new Set()] };
  myTeam = localHumanTeam = 0;
  replayLoad(replay.keys[0]);
  if (!replay) return;
  const d = JSON.parse(data.save); replay.from = d.tick || 0;
  replayBar();
  showMsg('Replay: ' + data.by + (data.foe ? ' against ' + data.foe : ''));
  if (data.players) versusOpen();
}
function endReplay() {
  if (!replay) return;
  versusClose(); replay = null; matchDiary = null; myTeam = localHumanTeam = 0; window.__resim = false; setGameSpeed(GAME_SPEED); recomputeGamePaused();
  const b = byId('replay-bar'); if (b) b.remove();
}
function replayLoad(key) {
  const r = replay, first = r.from == null, view = { camX, camY, ZOOM };
  r.loading = true; applySavedGame(JSON.parse(key[1])); r.loading = false;
  // (the watcher's own view, not the recording's: at first, the player's town)
  ZOOM = view.ZOOM; const tc = first && teamTC(myTeam), c = tc && centerOf(tc), iso = c && toIso(c.x, c.y);
  camX = iso ? iso.ix - termShift() : view.camX; camY = iso ? iso.iy : view.camY; clampCamera();
  selected = []; teamNames[0] = r.data.by; if (r.data.players) teamNames = r.data.players.slice();
  for (const [t, seat, seq, cmd] of r.data.cmds) if (t > tick) scheduleCommand(t, seat, seq, JSON.parse(JSON.stringify(cmd)));
  // (the finished-match screen of a later moment)
  window.gameOverMenuShown = window.playedGameOverSound = window.__gameOverBannerDismissed = window.seeMapMode = false;
  show('see-map-btn', false); show('summary-btn', false); const gos = byId('game-over-screen'); if (gos) gos.style.display = 'none';
  replayCursor(); replayRate(r.rate); replayShowAll(r.all); if (versus) versusSync();
}
function replayCursor() {
  const r = replay, D = r.data; r.ci = D.cmds.findIndex(c => c[0] >= tick); if (r.ci < 0) r.ci = D.cmds.length;
  r.ni = D.notes.findIndex(n => n[0] >= tick); if (r.ni < 0) r.ni = D.notes.length;
  r.glide = null; r.say = null;
  // (the terminal as it stood here)
  const mine = D.notes.slice(0, r.ni).filter(n => (n[4] || 0) === r.seat);
  termClear(); r.world = ''; for (const n of mine) if (n[2] === 3) r.world = n[1].split('; ').join('\n');
  for (const n of mine.slice(-25)) replayNote(n); termType(Infinity); byId('term-body').scrollTop = 1e9;
}
// What the terminal (js/terminal.js) shows of a recorded player.
function replayNote(n) {
  const [t, text, kind, answer] = n;
  if (kind === 3) replay.world = text.split('; ').join('\n'); else termPrint(['cmd', 'think', 'in'][kind], kind ? text : `[${replayClock(t)}] > ${text}`);
  if (answer) termPrint('do', answer);
}
function replayTerm() {
  const seen = [...scoutedByMe].map(id => entitiesById.get(id)).filter(e => e && e.hp > 0 && isEnemyOf(myTeam, e));
  return { name: (replay.data.players || [replay.data.by])[replay.seat], state: `replay ${replayClock(tick)}`, chart: seatChart(myTeam, seen), world: replay.world };
}
function replayRate(v) { replay.rate = v; timeStep = 1000 / (TPS * GAME_SPEED * v); accumulator = 0; }

// End of every tick: does it still match what was played?
function replayTick() {
  diaryTick();
  if (replay && replay.data.players && tick % 10 === 0) for (const b of entities) if (b.type === 'building') for (const s of [0, 1]) if (!replay.met[s].has(b.id) && buildingVisibleToTeam(b, s)) replay.met[s].add(b.id);   // (what each has come across: for a change of sides)
  if (!replay || tick % REPLAY_MARK || replay.off) return;
  const m = replay.data.marks.find(m => m[0] === tick);
  if (m && m[1] !== simChecksum()) { replay.off = true; console.warn('replay: differs from the recorded match at tick', tick); }
}

// Every frame, before the loop's ticks.
function replayFrame(elapsed) {
  const r = replay; if (!r) return;
  if (r.jump != null) {
    const t0 = performance.now(); window.__resim = true;
    while (tick < r.jump && !gameOver && performance.now() - t0 < 40) { update(); replayKey(); }
    window.__resim = false;
    if (tick >= r.jump || gameOver) { r.jump = null; particles = []; replayCursor(); if (versus) versusSync(); recomputeGamePaused(); accumulator = 0; lastTime = performance.now(); }
  } else {
    replayKey(); if (!versus) replayFollow(elapsed);
    if ((tick >= r.data.end || gameOver) && !r.paused) replayPause(true);
  }
  if (versus) versusFrame(elapsed); else replayShow();
}
function replayKey() { const K = replay.keys; if (tick - K[K.length - 1][0] >= REPLAY_KEY && tick % 2 === 0) K.push([tick, JSON.stringify(serializeGame())]); }
function replayJump(to) {
  const r = replay; to = Math.max(r.from, Math.min(r.data.end, Math.round(to)));
  // (back: from the last kept moment before it; forward too, when one is nearer than here)
  let k = null; for (const q of r.keys) if (q[0] <= to) k = q;
  if (to < tick || k[0] > tick) replayLoad(k);
  r.jump = to; r.paused = false; recomputeGamePaused();
}
function replayPause(on) { if (!on && tick >= replay.data.end) return replayJump(replay.from); replay.paused = on; recomputeGamePaused(); accumulator = 0; }

// Over the player's shoulder: what they ordered is selected, and the view glides to where they sent it.
function replayFollow(elapsed) {
  const r = replay, D = r.data; let c = null;
  while (r.ci < D.cmds.length && D.cmds[r.ci][0] <= tick) { const q = D.cmds[r.ci++]; if (q[1] === r.seat) c = q[3]; }
  while (r.ni < D.notes.length && D.notes[r.ni][0] <= tick) { const n = D.notes[r.ni++], own = (n[4] || 0) === r.seat, chat = !n[2] && n[1].startsWith('chat '), who = D.players ? D.players[n[4] || 0] + ': ' : ''; if (own) replayNote(n); if (n[2] > 1) continue; if (n[2] || chat) r.say = { text: who + (chat ? n[1].slice(5) : n[1]), at: performance.now() }; else if (own) r.did = { text: n[1], at: performance.now() }; }
  if (c && r.follow) {
    const who = (c.unitIds || [c.bldgId]).map(id => entitiesById.get(id)).filter(e => e && e.hp > 0 && !e.garrisonedIn);
    if (who.length) selected = who;
    const p = c.tileX != null ? { x: c.tileX, y: c.tileY } : c.start || (who[0] && (who[0].type === 'building' ? centerOf(who[0]) : who[0]));
    if (p) { r.glide = toIso(p.x, p.y); if (c.tileX != null) cmdMarkers.push({ x: c.tileX, y: c.tileY, time: tick, color: c.targetId ? '#f44' : '#0af' }); }
  }
  if (r.glide && !r.follow) r.glide = null;
  if (r.glide) {
    const k = 1 - Math.exp(-elapsed / 250), dx = r.glide.ix - termShift() - camX, dy = r.glide.iy - camY;
    camX += dx * k; camY += dy * k; clampCamera(); if (Math.abs(dx) + Math.abs(dy) < 2) r.glide = null;
  }
}
// The other of two agents: their view, their terminal.
function replaySeat(s) {
  const r = replay; r.seat = myTeam = localHumanTeam = s; selected = [];
  scoutedByMe.clear(); for (const id of r.met[s]) if (entitiesById.get(id)) scoutedByMe.add(id);
  for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) fog[y][x] = teamExploredGrid[s][y * MAP + x] ? 1 : 0;
  replayShowAll(r.all); replayCursor(); const tc = teamTC(s), c = tc && centerOf(tc); if (c) { const i = toIso(c.x, c.y); camX = i.ix - termShift(); camY = i.iy; clampCamera(); }
  if (typeof updateUI === 'function') updateUI();
}
// The whole map for the watcher, or what the player saw. (Never fogDisabled: that is the sim's — updateFog reads this.)
function replaySeesAll() { return !!replay && replay.all; }
function replayShowAll(on) {
  replay.all = on;
  if (!on) { for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) fog[y][x] = teamExploredGrid[myTeam][y * MAP + x] ? 1 : 0;
    for (const id of [...scoutedByMe]) { const b = entitiesById.get(id); if (b && b.team !== myTeam && !fog[b.y][b.x]) scoutedByMe.delete(id); } }
  updateFog(); markScoutedBuildings();
}

const REPLAY_CSS = `#replay-bar{position:fixed;left:50%;transform:translateX(-50%);z-index:60;display:flex;flex-direction:column-reverse;width:max-content;align-items:center;gap:6px;max-width:calc(100vw - 16px);pointer-events:none;font:13px system-ui,sans-serif;color:#f3e6c4}
#replay-bar .row{pointer-events:auto;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:5px;padding:5px 8px;background:rgba(28,20,12,.88);border:1px solid #8a6a35;border-radius:8px}
#replay-bar button{font:600 13px system-ui,sans-serif;color:inherit;background:#4a3520;border:1px solid #8a6a35;border-radius:5px;min-width:34px;height:30px;padding:0 8px;cursor:pointer}
#replay-bar button.on{background:#b98a3a;color:#1c140c}
#replay-bar input{width:min(260px,34vw);accent-color:#d9a441}
#replay-bar .t{font-variant-numeric:tabular-nums;white-space:nowrap}
#replay-bar .say,#replay-bar .did{background:rgba(28,20,12,.8);border-radius:8px;padding:4px 10px;max-width:min(620px,92vw);text-align:center}
#replay-bar .say{font-size:15px;background:rgba(243,230,196,.94);color:#2a1c0c}
#replay-bar .say:empty,#replay-bar .did:empty{display:none}`;
function replayBar() {
  const r = replay, bar = document.createElement('div'); bar.id = 'replay-bar';
  const css = document.createElement('style'); css.textContent = REPLAY_CSS; bar.append(css);
  const row = document.createElement('div'); row.className = 'row'; bar.append(row);
  const btn = (label, tip, f) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.title = tip; b.onclick = f; row.append(b); return b; };
  r.ui = {
    play: btn('❚❚', 'Pause or play', () => replayPause(!replay.paused)),
    back: btn('−1m', 'Back one game minute', () => replayJump(tick - 60 * TPS)),
    slide: Object.assign(document.createElement('input'), { type: 'range', min: r.from, max: r.data.end, step: TPS }),
    fwd: null, time: Object.assign(document.createElement('span'), { className: 't' }),
  };
  row.append(r.ui.slide); r.ui.slide.onchange = () => { replayJump(+r.ui.slide.value); r.ui.held = false; }; r.ui.slide.oninput = () => { r.ui.held = true; };
  r.ui.fwd = btn('+1m', 'On one game minute', () => replayJump(tick + 60 * TPS)); row.append(r.ui.time);
  r.ui.rate = btn('', 'How fast to watch, against the speed it was played at', () => replayRate(REPLAY_RATES[(REPLAY_RATES.indexOf(replay.rate) + 1) % REPLAY_RATES.length]));
  r.ui.follow = btn('Follow', 'Follow the player’s orders with the camera', () => { replay.follow = !replay.follow; });
  r.ui.all = btn('All', 'See the whole map, or only what the player saw', () => replayShowAll(!replay.all));
  if (r.data.players) r.ui.seat = btn('', 'Watch the match from the other player’s side', () => replaySeat(1 - replay.seat));
  if (r.data.players) btn('Versus', 'Both players side by side', () => versusOpen());
  btn('Summary', 'How the match went up to here', () => openSummary());
  btn('✕', 'Leave the replay', () => location.reload());
  for (const k of ['did', 'say']) { r.ui[k] = document.createElement('div'); r.ui[k].className = k; bar.append(r.ui[k]); }
  document.body.append(bar); replayShow();
}
const replayClock = summaryClock;
function replayShow() {
  const r = replay, u = r && r.ui; if (!u) return;
  const set = (el, k, v) => { if (el[k] !== v) el[k] = v; }, now = performance.now(), hud = byId('bottom').getBoundingClientRect();
  set(byId('replay-bar').style, 'bottom', Math.max(0, Math.round(innerHeight - (hud.height ? hud.top : innerHeight))) + (innerWidth < 700 ? 58 : 8) + 'px');
  set(u.play, 'textContent', r.paused ? '▶' : '❚❚');
  if (!u.held) set(u.slide, 'value', String(Math.round(r.jump != null ? r.jump : tick)));
  set(u.time, 'textContent', replayClock(tick) + ' / ' + replayClock(r.data.end) + (r.off ? ' ⚠ no longer the match as played' : ''));
  set(u.rate, 'textContent', r.rate + '×');
  if (u.seat) set(u.seat, 'textContent', r.data.players[r.seat]);
  u.follow.classList.toggle('on', r.follow); u.all.classList.toggle('on', r.all);
  set(u.did, 'textContent', !term.open && r.did && now - r.did.at < 5000 ? r.did.text : '');
  set(u.say, 'textContent', !term.open && r.say && (r.paused || now - r.say.at < 3000 + 55 * r.say.text.length) ? '“' + r.say.text + '”' : '');
}
