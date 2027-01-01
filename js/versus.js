// ---- VERSUS ----
// The showdown view of a replay with two agents (js/replay.js, `players`): each player's words down their own side, the
// battlefield between them, the score above and the whole match's armies along the bottom. While they are apart the
// field is two views, one following each of them; where they meet the two slide together into one. A director works the
// cameras and the pace: quick while nothing happens, slow for fights and talk. Viewer-only; the replay itself is untouched.
const VERSUS_CALM = 10, VERSUS_TALK = 3, VERSUS_FIGHT = 2, VERSUS_NEAR = 14;   // (watching speeds; tiles that make one fight)
const VERSUS_WORTH = { TC: 14, CASTLE: 12, BARRACKS: 5, villager: 1, knight: 3, ram: 3, trebuchet: 4 };
const VERSUS_AGES = ['Dark', 'Feudal', 'Castle', 'Imperial'], VERSUS_ROMAN = ['I', 'II', 'III', 'IV'];
let versus = null;   // {ui, pace, cam, at, ...}

const VERSUS_CSS = `
body.versus #pov-pip.world{top:0!important}
body.versus #ui>*:not(#versus),body.versus #group-bar,body.versus #end-btns,body.versus #replay-bar,body.versus #term,body.versus #topbar,body.versus #bottom,body.versus #player-list,body.versus #minimap-wrap,body.versus #pop-wrap,body.versus #menu-btn,body.versus #fs-btn,body.versus #view-btn,body.versus #msg,body.versus #help-hint,body.versus #chat-log,body.versus #game-over-screen,body.versus #see-map-btn,body.versus #tooltip{display:none!important}
#versus{--a:#2266bb;--b:#dd3b3b;position:fixed;inset:0;z-index:70;pointer-events:none;display:grid;grid-template:auto 1fr auto/clamp(220px,22vw,312px) 1fr clamp(220px,22vw,312px);font:14px/1.42 Inter,system-ui,sans-serif;color:#f3e6c4}
#versus .side{--c:var(--a);grid-row:1/3;grid-column:1;display:flex;flex-direction:column;gap:10px;min-height:0;padding:14px 26px 10px 14px;background:linear-gradient(90deg,rgba(20,14,9,.95) 95%,rgba(20,14,9,0));pointer-events:auto}
#versus .side.b{--c:var(--b);grid-column:3;padding:14px 14px 10px 26px;background:linear-gradient(270deg,rgba(20,14,9,.95) 95%,rgba(20,14,9,0));text-align:right}
#versus .who{display:flex;align-items:center;gap:10px}#versus .b .who{flex-direction:row-reverse}
#versus .face{flex:none;width:54px;height:54px;border-radius:10px;background:var(--ico) center/112% no-repeat,#e9d9b0;box-shadow:0 0 0 3px var(--c)}
#versus .name{font:700 23px/1.1 Cinzel,Georgia,serif}#versus .age{font-size:12.5px;color:#cdb98a}
#versus .nums{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;font-variant-numeric:tabular-nums}
#versus .nums span{display:flex;flex-direction:column;align-items:center;font-weight:600;font-size:14px;background:rgba(255,236,190,.07);border-radius:6px;padding:3px 0 4px}
#versus .nums i{width:22px;height:22px;background:var(--ico) center/contain no-repeat}
#versus .feed{flex:1;min-height:0;overflow-y:auto;scrollbar-width:none;display:flex;flex-direction:column;gap:9px;mask-image:linear-gradient(transparent,#000 40px)}
#versus .feed::before{content:'';flex:1}
#versus .feed p{margin:0;overflow-wrap:anywhere;color:#d9c9a0;opacity:.62;transition:opacity .4s}#versus .feed p:nth-last-child(-n+2){opacity:1;color:#f7edd2}
#versus .feed p.chat{align-self:flex-start;opacity:1;color:#fff;background:var(--c);border-radius:12px 12px 12px 3px;padding:7px 11px;font-weight:600}#versus .b .feed p.chat{align-self:flex-end;border-radius:12px 12px 3px 12px}
#versus .feed time{display:block;font-size:11px;color:#a08d62}#versus .feed .chat time{color:rgba(255,255,255,.72)}
#versus .did{min-height:18px;font:12px/18px ui-monospace,Menlo,monospace;color:#a8955f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#versus .top{grid-column:2;grid-row:1;justify-self:center;display:flex;flex-direction:column;align-items:center;gap:7px;width:min(520px,94%);padding-top:12px}
#versus .clock{font:700 26px/1 Cinzel,Georgia,serif;font-variant-numeric:tabular-nums;text-shadow:0 2px 6px #000}
#versus .tug{position:relative;width:100%;height:20px;border-radius:10px;overflow:hidden;background:var(--b);box-shadow:0 0 0 2px #2a1c0c,0 2px 8px #000a;font-weight:700;font-size:12px;line-height:20px;color:#fff}
#versus .tug div{position:absolute;inset:0 auto 0 0;background:var(--a);border-right:2px solid #ffe9b0;transition:width .5s}#versus .tug b{position:absolute;left:10px}#versus .tug b+b{left:auto;right:10px}
#versus .banner{margin-top:6px;padding:7px 22px 8px;border-radius:4px;background:linear-gradient(90deg,transparent,rgba(24,16,9,.9) 14%,rgba(24,16,9,.9) 86%,transparent);font:700 21px/1.25 Cinzel,Georgia,serif;text-align:center;opacity:0;transition:opacity .35s}#versus .banner.on{opacity:1}
#versus .stage{grid-column:2;grid-row:2;align-self:end;display:flex;flex-direction:column;gap:10px;padding:0 10px 16px;min-width:0}
#versus .say{--c:var(--a);align-self:flex-start;display:flex;align-items:flex-end;gap:10px;max-width:min(520px,88%);opacity:0;transform:translateY(10px);transition:opacity .25s,transform .25s}#versus .say.b{--c:var(--b);align-self:flex-end;flex-direction:row-reverse}#versus .say.on{opacity:1;transform:none}
#versus .say q{quotes:none;background:#fbf1d5;color:#2a1c0c;border:3px solid var(--c);border-radius:16px 16px 16px 4px;padding:9px 15px;font-weight:600;font-size:17px;line-height:1.3}#versus .say.b q{border-radius:16px 16px 4px 16px}
#versus .foot{grid-column:1/4;grid-row:3;pointer-events:auto;background:rgba(20,14,9,.95);border-top:1px solid #6d5228;padding:8px 14px calc(9px + env(safe-area-inset-bottom,0px));display:flex;align-items:center;gap:8px}
#versus .foot canvas{flex:1;min-width:0;height:62px;cursor:pointer;touch-action:none}
#versus button{font:600 13px Inter,system-ui,sans-serif;color:inherit;background:#4a3520;border:1px solid #8a6a35;border-radius:6px;min-width:38px;height:32px;padding:0 11px;cursor:pointer;pointer-events:auto}#versus button:hover{background:#5d4429}#versus button.on{background:#b98a3a;color:#1c140c}#versus button:focus-visible{outline:2px solid #ffe9b0;outline-offset:2px}
#versus .veil{position:absolute;inset:0 50% 0 0;background:#0b0805;opacity:0;transition:opacity .16s;z-index:-1}#versus .veil.r{inset:0 0 0 50%}#versus .veil.on{opacity:.85}
#versus .seam{position:absolute;inset:0 auto 0 50%;width:6px;margin-left:-3px;background:linear-gradient(90deg,#2a1c0c,#8a6a35 30%,#e2c27a 50%,#8a6a35 70%,#2a1c0c);box-shadow:0 0 12px #000a;opacity:0;transition:opacity .25s;z-index:-1}#versus .seam.on{opacity:1}
#versus .card{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:20px;background:rgba(14,9,5,.86);pointer-events:auto;text-align:center}
#versus .card h1{margin:0;font:700 clamp(30px,6vw,66px)/1.1 Cinzel,Georgia,serif;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:.4em}#versus .card h1 small{font-size:.5em;color:#cdb98a}
#versus .card .face{width:92px;height:92px;display:inline-block}#versus .card .p{display:flex;flex-direction:column;align-items:center;gap:12px}
#versus .card p{margin:0;color:#d9c9a0;max-width:56ch;font-size:16px}#versus .card button{height:46px;padding:0 28px;font-size:17px}
#versus table{border-collapse:collapse;font-size:16px;font-variant-numeric:tabular-nums}#versus td{padding:5px 20px;border-top:1px solid #4a3520}#versus td:nth-child(2){color:#cdb98a}#versus td:first-child{text-align:right}#versus td:last-child{text-align:left}
@media(min-width:821px){#versus.quiet .side{align-self:start;margin:10px;padding:10px 12px;border-radius:10px;background:rgba(20,14,9,.82)}#versus.quiet .stage{grid-column:1/4}#versus.quiet .say{max-width:min(520px,44%)}}
#versus.quiet .feed,#versus.quiet .did{display:none}
@media(max-width:820px){#versus{grid-template-columns:1fr 1fr}#versus .side{grid-row:1;padding:8px 10px;background:rgba(20,14,9,.9)}#versus .side.b{grid-column:2;background:rgba(20,14,9,.9)}#versus .feed,#versus .did{display:none}#versus .face{width:34px;height:34px}#versus .name{font-size:17px}#versus .top,#versus .stage{grid-column:1/3}#versus .top{grid-row:2;align-self:start}#versus .stage{grid-row:2}#versus .foot{grid-column:1/3;flex-wrap:wrap}#versus .foot canvas{order:-1;flex:1 0 100%}#versus button{padding:0 9px;font-size:12.5px}#versus .foot{gap:6px;justify-content:center}#versus .say q{font-size:15px}#versus .nums i{width:18px;height:18px}}
@media(prefers-reduced-motion:reduce){#versus *{transition:none!important}}`;

function versusOpen() {
  if (versus || !replay) return;
  const D = replay.data, el = (cls, parent, tag = 'div') => { const e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.append(e); return e; };
  if (!byId('versus-css')) { const css = document.createElement('style'); css.id = 'versus-css'; css.textContent = VERSUS_CSS; document.head.append(css); }
  if (replay.seat) replaySeat(0);
  const box = el(); box.id = 'versus'; box.style.setProperty('--a', teamColor(0)); box.style.setProperty('--b', teamColor(1));
  const u = { box, veil: [el('veil', box), el('veil r', box)], seam: el('seam', box), sides: [0, 1].map(t => {
    const s = el('side' + (t ? ' b' : ''), box), who = el('who', s), S = { face: el('face', who) }, nm = el('', who);
    S.name = el('name', nm); S.name.textContent = D.players[t]; S.age = el('age', nm);
    const nums = el('nums', s); S.nums = {};
    for (const [k, tip] of [['food', 'Food'], ['wood', 'Wood'], ['gold', 'Gold'], ['villager', 'Villagers']]) { const c = el('', nums, 'span'); c.title = tip; const i = el('', c, 'i'); i.className = ico(k, t); S.nums[k] = c.appendChild(document.createTextNode('')); }
    S.feed = el('feed', s); S.did = el('did', s); S.face.className = 'face ' + ico(versusFace(t), t); return S; }) };
  const top = el('top', box); u.clock = el('clock', top); const tug = el('tug', top); u.tug = el('', tug); u.army = [el('', tug, 'b'), el('', tug, 'b')]; tug.title = 'Soldiers of each side'; u.banner = el('banner', top);
  const stage = el('stage', box); u.say = [0, 1].map(t => { const s = el('say' + (t ? ' b' : ''), stage); s.append(document.createElement('q')); return s; });
  const foot = el('foot', box), btn = (label, tip, f, at = foot) => { const b = el('', at, 'button'); b.type = 'button'; b.textContent = label; b.title = tip; b.onclick = f; return b; };
  u.play = btn('❚❚', 'Pause or play (space)', () => replayPause(!replay.paused));
  u.pace = btn('', 'Speed: Auto slows down for fights and talk', () => { const P = [0, 1, 2, 4, 8, 16]; versus.pace = P[(P.indexOf(versus.pace) + 1) % P.length]; });
  u.line = el('', foot, 'canvas'); u.line.setAttribute('aria-label', 'The match: soldiers of each side over time');
  u.cam = btn('Camera', 'The camera goes where the action is (drag the map to look around yourself)', () => { const v = versus; v.cam = !v.cam; v.next = 0; for (const e of v.eyes) { e.free = !v.cam; e.next = 0; } });
  u.two = btn('Two views', 'Follow both players at once while they are apart', () => { versus.two = !versus.two; versus.next = 0; });
  u.map = btn('Whole map', 'See the whole map at once, everyone a dot in their colour (the wheel zooms in from there)', () => versusMap(!versus.map));
  u.chats = btn('Chats', 'What each player says, down the sides; without it only what they say to each other pops up', () => versusChats(!versus.chats));
  btn('Plain replay', 'One player’s view, with their orders and notes', () => versusClose());
  btn('✕', 'Leave the replay', () => location.assign(location.pathname));
  u.line.onpointerdown = e => { const b = u.line.getBoundingClientRect(); versusUncard(); replayJump(replay.from + (e.clientX - b.left) / b.width * (D.end - replay.from)); };
  document.body.append(box); document.body.classList.add('versus'); if (window.updateBottomHeight) updateBottomHeight(); dispatchEvent(new Event('resize'));
  versus = { ui: u, pace: 0, cam: true, two: true, chats: true, eyes: [{ next: 0 }, { next: 0 }], one: 0, was: { all: replay.all, ZOOM }, next: 0, side: 1, bannerTo: 0, hold: 0, fight: null, drawn: 0 };
  let quiet = false; try { quiet = localStorage.getItem('aoeReplayChats') === 'off'; } catch (e) {} if (quiet) versusChats(false);
  window.wideZoom = true; addEventListener('keydown', versusKey, true); replayShowAll(true); versusSync(); replayPause(true); versusCard('open');
}
function versusChats(on) {
  const v = versus; v.chats = on; v.ui.box.classList.toggle('quiet', !on); for (const S of v.ui.sides) S.feed.scrollTop = 1e9; for (const e of v.eyes) { e.at = null; e.next = 0; }
  try { localStorage.setItem('aoeReplayChats', on ? 'on' : 'off'); } catch (e) {}
}
function versusClose() {
  const v = versus; if (!v) return; versus = null; viewPanes = null; window.wideZoom = window.mapDots = false; if (ZOOM < ZOOM_MIN) { ZOOM = v.near || v.was.ZOOM; if (window.pov3dZoom) pov3dZoom(); }
  removeEventListener('keydown', versusKey, true); v.ui.box.remove(); document.body.classList.remove('versus'); if (window.updateBottomHeight) updateBottomHeight(); dispatchEvent(new Event('resize'));
  if (!replay) return; replayShowAll(v.was.all); replayRate(1); replayCursor(); replayPause(false);
}
function versusKey(e) { if (e.code !== 'Space' || e.target.closest && e.target.closest('button,input')) return; e.preventDefault(); e.stopImmediatePropagation(); if (versus.ui.card) versusUncard(true); else replayPause(!replay.paused); }

// Their face: the best soldier of their age.
const versusFace = t => (teamAge[t] >= 2 ? 'knight' : teamAge[t] ? 'spearman' : 'scout');
// A comment may hold words for the other player too: [comment, chat].
function versusWords(n) { if (n[2] === 1) { const [c, ...q] = n[1].split(/;\s*chat /); return [c, q.join(' ')]; } return !n[2] && n[1].startsWith('chat ') ? ['', n[1].slice(5)] : ['', '']; }
function versusTell(n, late) {
  const S = versus.ui.sides[n[4] || 0], [c, q] = versusWords(n);
  for (const [text, cls] of [[c, ''], [q, 'chat']]) if (text) { const p = document.createElement('p'), t = document.createElement('time'); p.className = cls; t.textContent = replayClock(n[0]); p.append(t, text); S.feed.append(p); while (S.feed.children.length > 60) S.feed.firstChild.remove(); S.feed.scrollTop = 1e9; }
  if (late) return;
  const now = performance.now(), read = s => 1400 + 42 * s.length;
  const aloud = q || (S.feed.offsetParent || !versus.chats ? '' : c);   // (a phone has no room for the diaries: all is said on the stage)
  if (aloud) { const s = versus.ui.say[n[4] || 0]; s.firstChild.textContent = aloud; s.till = now + read(aloud); }
  if (q || c && versus.chats) { versus.hold = Math.max(versus.hold, now + Math.min(5200, read(q || c) * (q ? 0.8 : 0.55))); versus.side = n[4] || 0; if (!versus.fight) versus.next = 0; }
}
// After a jump: the words so far, and the camera free to choose again.
function versusSync() {
  const v = versus, D = replay.data; for (const S of v.ui.sides) { S.feed.textContent = ''; S.did.textContent = ''; }
  v.ni = D.notes.findIndex(n => n[0] >= tick); if (v.ni < 0) v.ni = D.notes.length;
  for (const n of D.notes.slice(0, v.ni)) if (n[2] < 2) versusTell(n, true);
  v.ei = D.events.findIndex(e => e[0] > tick); if (v.ei < 0) v.ei = D.events.length;
  v.fight = null; v.next = v.hold = v.bannerTo = 0; v.glide = null; v.over = false; v.one = 0; for (const e of v.eyes) { e.next = 0; e.at = null; } for (const s of v.ui.say) s.till = 0;
}
const versusWorth = e => (VERSUS_WORTH[e[3]] || 2) + (replay.data.end - e[0] < 5 * TPS ? 20 : 0);   // (the last blow of the match: never missed)
function versusBanner(text) { const b = versus.ui.banner; b.textContent = text; versus.bannerTo = performance.now() + 3600; }

// What is burning now or about to (the diary knows): the spot with the most at stake; it stays while something goes on
// there. For one of them (`t`): only where that one has people or buildings near by. `was`: where it burned last.
function versusFight(t, was) {
  const v = versus, E = replay.data.events, from = tick - 3 * TPS, to = tick + 10 * TPS, hot = [];
  for (let i = Math.max(0, v.ei - 60); i < E.length && E[i][0] <= to; i++) if (E[i][1] === 'lost' && E[i][0] >= from) hot.push(E[i]);
  if (!hot.length) return null;
  const there = p => t == null || entities.some(e => e.team === t && e.hp > 0 && !e.garrisonedIn && Math.hypot(e.x - p.x, e.y - p.y) < VERSUS_NEAR * 0.7); let best = null;
  for (const e of hot) {
    let w = 0, x = 0, y = 0; for (const q of hot) if (Math.abs(q[4] - e[4]) + Math.abs(q[5] - e[5]) < VERSUS_NEAR) { const k = versusWorth(q); w += k; x += q[4] * k; y += q[5] * k; }
    const p = { x: x / w, y: y / w, w }, stay = was && Math.hypot(p.x - was.x, p.y - was.y) < VERSUS_NEAR; p.w *= stay ? 1.7 : 1;
    if ((!best || p.w > best.w) && there(p)) best = p;
  }
  return best && best.w >= 1 ? best : null;
}
// Between fights: where the one who spoke last sent somebody last.
function versusOrder(t) {
  const C = replay.data.cmds; let i = C.findIndex(c => c[0] > tick); if (i < 0) i = C.length;
  for (let k = i - 1, n = 0; k >= 0 && n < 40; k--) { const [, team, , c] = C[k]; if (team !== t) continue; n++; if (c.tileX != null) return { x: c.tileX, y: c.tileY }; const b = c.bldgId && entitiesById.get(c.bldgId); if (b) return centerOf(b); }
  const tc = teamTC(t); return tc && centerOf(tc);
}
const versusApart = (a, b) => !a || !b || Math.hypot(a.x - b.x, a.y - b.y) > 5;
// All of it between the panels, or back to where the camera was.
function versusMap(on) { const v = versus; if (on && ZOOM > 0.45) v.near = ZOOM; v.map = on; v.gliding = true; if (!on) { v.next = 0; for (const e of v.eyes) e.next = 0; } }
function versusFit() { const side = versus.chats && innerWidth > 820 ? versus.ui.sides[0].face.closest('.side').offsetWidth : 0; return Math.min((innerWidth - 2 * side) / (MAP * 64), (innerHeight - 150) / (MAP * (window.world3D ? 46 : 33))); }
function versusWide(elapsed) {   // → is the camera taken?
  const v = versus, to = v.map ? versusFit() : v.near || 1, k = 1 - Math.exp(-elapsed / 260);
  if (v.map || v.gliding) viewPanes = null; if (!v.gliding) return v.map;
  const c = toIso(MAP / 2 - 0.5, MAP / 2 - 0.5); if (window.world3D) c.iy += 45 / to;   // (nearer the eye the map is drawn larger: its middle a little up)
  const done = Math.abs(Math.log(to / ZOOM)) < 0.01; ZOOM = done ? to : ZOOM * Math.exp(Math.log(to / ZOOM) * k); if (window.pov3dZoom) pov3dZoom();
  if (v.map) { camX += (c.ix - camX) * (done ? 1 : k); camY += (c.iy - camY) * (done ? 1 : k); } if (done) v.gliding = false; v.put = { x: camX, y: camY }; return v.map;
}
function versusCamera(elapsed) {
  if (versusWide(elapsed)) return;
  const v = versus, now = performance.now(), wide = v.two && innerWidth > 820 && ZOOM > 0.45;
  if (!wide) { viewPanes = null; versusOne(elapsed, versusFight(null, v.fight)); return; }
  const E = v.eyes, half = innerWidth / 2, q = half / 2 / ZOOM, side = v.chats ? v.ui.sides[0].face.closest('.side').offsetWidth / 2 / ZOOM : 0;
  // (moved by the watcher: the half under the pointer is theirs)
  if (viewPanes) { const dx = camX - v.put.x, dy = camY - v.put.y; if (Math.abs(dx) + Math.abs(dy) > 0.5) { const e = E[mouseX < half ? 0 : 1]; e.free = true; e.x += dx; e.y += dy; e.go = null; } }
  const F = E.map((e, t) => versusFight(t, e.fight)), free = E.some(e => e.free);
  if (!free && F[0] && F[1] && !(Math.hypot(F[0].x - F[1].x, F[0].y - F[1].y) > VERSUS_NEAR) && Math.max(F[0].w, F[1].w) >= 3) v.one = now + 4000; else if (free || now > v.one) v.one = 0;
  v.fight = F[0] && (!F[1] || F[0].w >= F[1].w) ? F[0] : F[1];
  if (v.one && !viewPanes) { versusOne(elapsed, v.fight || v.last); E.forEach((e, t) => { e.fight = F[t]; }); return; }
  if (!viewPanes) { if (!v.cam) { versusOne(elapsed, v.fight); return; } E.forEach((e, t) => { e.x = camX + (t ? q : -q); e.y = camY; e.next = 0; e.at = null; }); v.glide = v.cut = null; }   // (one view opens into two where it stands)
  if (v.one) { if (versusApart(v.last, v.fight) && v.fight) v.last = v.fight; const g = toIso(v.last.x, v.last.y); E.forEach((e, t) => versusGo(e, t, g.ix + (t ? q : -q), g.iy)); }
  else E.forEach((e, t) => {
    if (e.free) return; let p = null;
    if (F[t]) { p = versusApart(F[t], e.at) ? F[t] : e.at; e.next = now + 2500; } else if (now > e.next) { p = versusOrder(t); if (!versusApart(p, e.at)) p = e.at; e.next = now + 5500 + t * 1300; }
    e.fight = F[t]; if (p && p !== e.at) { e.at = p; const g = toIso(p.x, p.y); versusGo(e, t, g.ix + (t ? side : -side), g.iy); }
  });
  const k = 1 - Math.exp(-elapsed / 420); for (const e of E) if (e.go && !e.cut) { e.x += (e.go.x - e.x) * k; e.y += (e.go.y - e.y) * k; }
  // side by side at last: one view
  if (v.one && E.every(e => !e.cut && e.go && Math.abs(e.x - e.go.x) + Math.abs(e.y - e.go.y) < 1.5)) { camX = (E[0].x + E[1].x) / 2; camY = E[0].y; v.put = { x: camX, y: camY }; v.glide = null; viewPanes = null; for (const e of E) e.go = null; return; }
  viewPanes = E.map((e, t) => ({ l: t ? Math.floor(half) : 0, w: t ? innerWidth - Math.floor(half) : Math.floor(half), x: e.x, y: e.y }));
  camX = (E[0].x + E[1].x) / 2; camY = (E[0].y + E[1].y) / 2; v.put = { x: camX, y: camY };
}
// Do the halves show two places? (joined up, they are one picture: no line between them)
const versusSplit = () => { const p = viewPanes; return !!p && Math.abs(p[1].x - p[0].x - innerWidth / 2 / ZOOM) + Math.abs(p[1].y - p[0].y) > 4 / ZOOM; };
// One half on its way: near by it glides there, farther it blinks.
function versusGo(e, t, x, y) {
  const v = versus, veil = v.ui.veil[t], g = { x, y }; if (e.go && Math.hypot(e.go.x - x, e.go.y - y) < 1) return; e.go = g;
  if (e.cut || Math.hypot(x - e.x, y - e.y) * ZOOM < innerWidth * 0.5) return;
  e.cut = true; veil.classList.add('on'); setTimeout(() => { e.cut = false; if (e.go) { e.x = e.go.x; e.y = e.go.y; } veil.classList.remove('on'); }, 170);
}
// The whole field as one view, on the fight or on whoever spoke last.
function versusOne(elapsed, f) {
  const v = versus, now = performance.now(), veil = on => v.ui.veil.forEach(q => q.classList.toggle('on', on));
  if (v.put && (Math.abs(v.put.x - camX) > 2 || Math.abs(v.put.y - camY) > 2)) { v.cam = false; v.glide = null; }   // (the watcher moved the map: it is theirs)
  if (v.cam) {
    let p = null;
    if (f) { if (versusApart(f, v.last)) p = v.last = f; v.next = now + 2500; } else if (now > v.next) { p = v.last = versusOrder(v.side); v.side = 1 - v.side; v.next = now + 6500; }
    v.fight = f;
    if (p) { const g = toIso(p.x, p.y), far = Math.hypot(g.ix - camX, g.iy - camY) * ZOOM > innerWidth * 0.9;
      if (far) { v.cut = g; veil(true); clearTimeout(v.cutting); v.cutting = setTimeout(() => { veil(false); if (versus !== v || !v.cut) return; if (v.cam && !viewPanes) { camX = v.cut.ix; camY = v.cut.iy; clampCamera(); v.put = { x: camX, y: camY }; } v.cut = v.glide = null; }, 170); } else if (!v.cut) v.glide = g; }
    if (v.glide) { const k = 1 - Math.exp(-elapsed / 420), dx = v.glide.ix - camX, dy = v.glide.iy - camY; camX += dx * k; camY += dy * k; clampCamera(); if (Math.abs(dx) + Math.abs(dy) < 1) v.glide = null; }
  }
  v.put = v.cam ? { x: camX, y: camY } : null;
}

function versusFrame(elapsed) {
  const v = versus, r = replay, D = r.data, u = v.ui, now = performance.now(), set = (el, k, x) => { if (el[k] !== x) el[k] = x; };
  selected = []; window.__gameOverBannerDismissed = true;
  window.playedGameOverSound = true;   // (the winner's tune, with the result: versusCard)
  if (r.jump == null && !u.card) {
    while (v.ni < D.notes.length && D.notes[v.ni][0] <= tick) { const n = D.notes[v.ni++]; if (n[2] < 2) versusTell(n); if (!n[2] && !/^(chat|wait|look|map|help)\b/.test(n[1])) set(u.sides[n[4] || 0].did, 'textContent', '› ' + n[1]); }
    while (v.ei < D.events.length && D.events[v.ei][0] <= tick) versusEvent(D.events[v.ei++], v.ei - 1);
    versusCamera(elapsed);
    const rate = v.pace || (v.fight && v.fight.w >= 5 ? VERSUS_FIGHT : now < v.hold ? VERSUS_TALK : v.fight ? 4 : VERSUS_CALM); if (r.rate !== rate) { const left = accumulator / timeStep; replayRate(rate); accumulator = Math.min(1, left) * timeStep; }
    if (tick >= D.end || gameOver) { if (!v.over) { v.over = true; versusCard('end'); } }
  }
  set(u.clock, 'textContent', replayClock(tick)); set(u.play, 'textContent', r.paused ? '▶' : '❚❚');
  set(u.pace, 'textContent', v.pace ? v.pace + '×' : 'Auto speed'); u.pace.classList.toggle('on', !v.pace); u.cam.classList.toggle('on', v.cam && !v.eyes.some(e => e.free)); u.two.classList.toggle('on', v.two); u.chats.classList.toggle('on', v.chats); u.map.classList.toggle('on', !!v.map); window.mapDots = ZOOM < 0.42; u.seam.classList.toggle('on', versusSplit());
  u.banner.classList.toggle('on', now < v.bannerTo); for (const s of u.say) s.classList.toggle('on', now < (s.till || 0));
  if (now - v.drawn > 200) { v.drawn = now; versusNumbers(); versusLine(); }
}
function versusEvent(e, i) {
  const [t, kind, team, what] = e, N = replay.data.players;
  if (kind === 'age') versusBanner(`${N[team]} reaches the ${VERSUS_AGES[what]} Age`);
  else if (kind === 'built') versusBanner(`${N[team]} builds a ${BLDGS[what].name}`);
  else if (what === 'TC' || what === 'CASTLE') versusBanner(`${N[team]}’s ${BLDGS[what].name} falls!`);
  else if (!replay.data.events.slice(0, i).some(q => q[1] === 'lost')) versusBanner(`First blood! ${N[team]} loses a ${unitName(what, team).toLowerCase()}`);
}
function versusNumbers() {
  const u = versus.ui, army = [0, 0], vils = [0, 0];
  for (const e of entities) if ((e.team === 0 || e.team === 1) && e.type === 'unit' && e.hp > 0) { if (e.utype === 'villager') vils[e.team]++; else if (isArmyUnit(e.utype)) army[e.team]++; }
  u.sides.forEach((S, t) => { const R = resourceStore(t), put = (n, s) => { if (n.data !== s) n.data = s; }; for (const k of ['food', 'wood', 'gold']) put(S.nums[k], String(R[k] | 0)); put(S.nums.villager, String(vils[t]));
    const age = VERSUS_AGES[teamAge[t]] + ' Age', face = 'face ' + ico(versusFace(t), t); if (S.age.textContent !== age) S.age.textContent = age; if (S.face.className !== face) S.face.className = face; u.army[t].textContent = army[t]; });
  u.tug.style.width = (100 * (army[0] + 1) / (army[0] + army[1] + 2)) + '%';
}
// The match along the bottom: soldiers of the one above the middle line, of the other below; ages, fallen towns, where we are.
function versusLine() {
  const c = versus.ui.line, D = replay.data, w = c.clientWidth, h = c.clientHeight, m = h / 2, k = Math.min(2, devicePixelRatio || 1); if (!w) return;
  if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k); }
  const g = c.getContext('2d'), X = t => (t - replay.from) / (D.end - replay.from) * w; g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,236,190,.06)'; g.fillRect(0, 0, w, h);
  let most = 10; for (const q of D.curve) most = Math.max(most, q[1], q[2]);
  const at = X(replay.jump != null ? replay.jump : tick);
  for (const s of [0, 1]) {
    g.beginPath(); g.moveTo(0, m); let x = 0; for (const q of D.curve) { x = X(q[0]); g.lineTo(x, m + (s ? 1 : -1) * q[1 + s] / most * (m - 5)); } g.lineTo(x, m); g.closePath();
    g.fillStyle = teamColor(s); g.globalAlpha = .38; g.fill(); g.save(); g.beginPath(); g.rect(0, 0, at, h); g.clip(); g.globalAlpha = 1; g.beginPath(); g.moveTo(0, m); for (const q of D.curve) g.lineTo(X(q[0]), m + (s ? 1 : -1) * q[1 + s] / most * (m - 5)); g.lineTo(x, m); g.closePath(); g.fill(); g.restore();
  }
  g.globalAlpha = 1; g.font = '700 11px Cinzel,Georgia,serif'; g.textAlign = 'center';
  for (const e of D.events) {
    const big = e[1] === 'lost' && (e[3] === 'TC' || e[3] === 'CASTLE'); if (e[1] !== 'age' && !big) continue;
    const x = Math.max(9, Math.min(w - 9, X(e[0]))), y = e[2] ? h - 10 : 10; g.beginPath(); g.arc(x, y, 8.5, 0, 7); g.fillStyle = big ? '#1c140c' : '#f3e6c4'; g.fill(); g.lineWidth = 2; g.strokeStyle = teamColor(e[2]); g.stroke(); g.fillStyle = big ? '#ffb347' : '#2a1c0c'; g.fillText(big ? '✕' : VERSUS_ROMAN[e[3]], x, y + 4);
  }
  g.fillStyle = '#ffe9b0'; g.fillRect(at - 1, 0, 2, h);
}

// The title card before it, and the result after it.
function versusCard(kind) {
  const v = versus, D = replay.data, N = D.players, el = (tag, parent, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; parent.append(e); return e; };
  versusUncard(); const c = v.ui.card = el('div', v.ui.box, '', 'card'), h = document.createElement('h1');
  const who = (t, parent) => { const p = el('span', parent, '', 'p'), f = el('span', p, '', 'face ' + ico('knight', t)); f.style.setProperty('--c', teamColor(t)); el('span', p, N[t]); };
  if (kind === 'open') {
    c.append(h); who(0, h); el('small', h, 'against'); who(1, h);
    el('p', c, `A match between two AI players, ${Math.round((D.end - replay.from) / TPS / 60)} minutes of game time. Neither can see the other’s side; you see both.`);
  } else {
    const out = [0, 1].map(t => !entities.some(e => e.team === t && e.hp > 0 && (e.btype === 'TC' || e.utype === 'villager'))), won = out[0] === out[1] ? -1 : out[0] ? 1 : 0;
    if (window.stopAmbientMusic) stopAmbientMusic(); if (window.startGameOverMusic) startGameOverMusic(true);
    h.style.alignItems = 'flex-end'; c.append(h); if (won >= 0) { who(won, h); el('small', h, 'wins'); } else h.textContent = 'No winner';
    const T = el('table', c), row = (a, name, b) => { const r = el('tr', T); el('td', r, String(a)); el('td', r, name); el('td', r, String(b)); }, lost = (t, f) => D.events.filter(e => e[1] === 'lost' && e[2] === t && f(e[3])).length, age = (t, a) => { const e = D.events.find(e => e[1] === 'age' && e[2] === t && e[3] === a); return e ? replayClock(e[0]) : 'never'; };
    row(N[0], '', N[1]); row(age(0, 1), 'Feudal Age', age(1, 1)); row(age(0, 2), 'Castle Age', age(1, 2));
    for (const [name, f] of [['Soldiers lost', k => UNITS[k] && isArmyUnit(k)], ['Villagers lost', k => k === 'villager'], ['Buildings lost', k => !!BLDGS[k]]]) row(lost(0, f), name, lost(1, f));
    el('p', c, 'Played ' + replayClock(D.end) + ' of game time.');
  }
  const b = el('button', c, kind === 'open' ? 'Watch the match' : 'Watch again'); b.type = 'button'; b.onclick = () => { if (window.initAudio) initAudio(); versusUncard(true); }; b.focus();
}
function versusUncard(play) { const c = versus && versus.ui.card; if (!c) return; c.remove(); versus.ui.card = null; if (window.stopGameOverMusic) stopGameOverMusic(); if (play) replayPause(false); }
