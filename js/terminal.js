// ---- The terminal (for development): all an AI agent reads and writes, as it comes ----
// Shown while Claude leads the computer (js/ai-claude.js) and beside a replay of an agent's match (js/replay.js): on the
// left what it reads, says and orders, on the right the map as its side knows it and its own notes.
const CHART_KEY = "Map as your side knows it: x runs right, y down (the row's first y is at its left). ? unexplored, . open, T trees, ~ water, g gold, s stone, b berries, f fish, H your Town Center, h your buildings, = your walls, a your soldiers and scout, E enemy buildings found, e enemies in sight.";
// A mark for each few tiles: the thing in them that matters most. `known`: the enemy buildings it has found.
function seatChart(t, known){
  const step = Math.ceil(MAP / 32), n = Math.ceil(MAP / step), best = new Map(), rows = [`each mark is ${step}x${step} tiles`];
  const put = (x, y, c, w) => { const k = Math.floor(y / step) * n + Math.floor(x / step), b = best.get(k); if (!b || b.w < w) best.set(k, { c, w }); };
  for (const e of entities) if (e.hp > 0 && !e.garrisonedIn) {
    if (e.team === t) { if (e.type === 'building') put(e.x, e.y, isWallLikeBtype(e.btype) ? '=' : e.btype === 'TC' ? 'H' : 'h', isWallLikeBtype(e.btype) ? 2 : e.btype === 'TC' ? 7 : 4); else if (isArmyUnit(e.utype)) put(e.x, e.y, 'a', 5); }
    else if (e.type === 'unit' && isEnemyOf(t, e) && !/^sheep/.test(e.utype) && entityVisibleToTeam(e, t)) put(e.x, e.y, 'e', 8);
  }
  for (const k of known) if (!isWallLikeBtype(k.b || k.btype)) put(k.x, k.y, 'E', 6);
  const ore = { [TERRAIN.GOLD]: 'g', [TERRAIN.STONE]: 's', [TERRAIN.BERRIES]: 'b', [TERRAIN.FISH]: 'f' };
  for (let j = 0; j < n; j++) {
    let row = '';
    for (let i = 0; i < n; i++) {
      const c = {}; let seen = 0;
      for (let y = j * step; y < Math.min(MAP, (j + 1) * step); y++) for (let x = i * step; x < Math.min(MAP, (i + 1) * step); x++) if (teamHasExplored(t, y * MAP + x)) { seen++; const k = map[y][x].t; c[k] = (c[k] || 0) + 1; if (ore[k]) put(x, y, ore[k], 3); }
      const b = best.get(j * n + i); row += b ? b.c : !seen ? '?' : c[TERRAIN.WATER] * 2 >= seen ? '~' : c[TERRAIN.FOREST] * 2 >= seen ? 'T' : '.';
    }
    rows.push(String(j * step).padStart(3) + ' ' + row);
  }
  return rows.join('\n');
}

// Text waits in `q` and is typed out, faster the more is waiting; an 'out' line is an answer in JSON, marked up as it grows.
const term = { q: [], raf: 0, el: null, text: '', open: true }; try { term.open = localStorage.getItem('aoeTerminal') !== '0'; } catch (e) {}
function termPrint(kind, text){ term.q.push({ kind, text, open: true }); termRun(); }
function termMore(text){ const l = term.q[term.q.length - 1]; if (l && l.kind === 'out') l.text += text; else term.q.push({ kind: 'out', text, open: !term.el || term.el.className !== 'term-out' }); termRun(); }
function termClear(){ term.q = []; term.el = null; byId('term-body').textContent = ''; }
function termRun(){ if (!term.open || document.hidden) termType(Infinity); else if (!term.raf) term.raf = requestAnimationFrame(termFrame); }
function termFrame(){ term.raf = 0; let n = 0; for (const l of term.q) n += l.text.length; termType(Math.max(2, Math.ceil(n / 45))); if (term.q.length) termRun(); }
function termType(n){
  const box = byId('term-body'), low = box.scrollTop + box.clientHeight > box.scrollHeight - 30;   // (one reading further up stays put)
  while (term.q.length && n > 0) {
    const l = term.q[0], s = l.text.slice(0, n); l.text = l.text.slice(n); n -= s.length;
    if (l.open) { l.open = false; term.text = ''; term.el = document.createElement('div'); term.el.className = 'term-' + l.kind; box.append(term.el); }
    term.text += s; if (l.kind === 'out') termAnswer(term.el, term.text); else term.el.append(s);   // (an agent's and a player's words: never markup)
    if (!l.text) term.q.shift();
  }
  while (box.children.length > 300) box.firstChild.remove();
  if (low) box.scrollTop = box.scrollHeight;
}
// An answer as it is written, JSON and all: a line for each part, its words brighter than the rest.
function termAnswer(el, text){
  el.textContent = ''; let depth = 0, first = '';
  for (const [s] of text.matchAll(/"(?:[^"\\]|\\.)*(?:"\s*:|"|\\?$)|[^"]+/g)) {
    const key = s[0] === '"' && s.endsWith(':'), b = document.createElement('span'); if (key && depth === 1) { first = s; el.append('\n  '); }
    b.className = key ? 'k' : s[0] !== '"' ? '' : /comment/.test(first) ? 't' : 's'; b.textContent = s.replace(/\\n/g, '\n    '); el.append(b);
    if (s[0] !== '"') for (const c of s) depth += c === '{' ? 1 : c === '}' ? -1 : 0;
  }
}
function toggleTerm(){ term.open = !term.open; try { localStorage.setItem('aoeTerminal', term.open ? '1' : '0'); } catch (e) {} termTick(); const b = byId('term-body'); b.scrollTop = b.scrollHeight; }
// Once a second: the window, its title and its right side, for whoever there is to show.
function termTick(){
  const box = byId('term'), src = window.startReplay && replay ? replayTerm() : lead ? leadTerm() : null; if (!box) return;
  box.style.display = src ? '' : 'none'; box.classList.toggle('collapsed', !term.open); document.body.classList.toggle('term-open', !!src && term.open && !box.dataset.moved); if (!src) return;
  if (!box.dataset.moved) { const above = byId('player-list').getBoundingClientRect(); box.style.top = (above.height ? above.bottom + 6 : 42) + 'px'; const bar = byId('replay-bar'); box.style.bottom = bar && term.open ? innerHeight - bar.getBoundingClientRect().top + 8 + 'px' : ''; }
  const set = (id, s) => { const e = byId(id); if (e.textContent !== s) e.textContent = s; };
  set('term-title', src.name); set('term-state', src.state); if (!term.open) return;
  set('term-map', src.chart); set('term-world', src.world || 'nothing written down yet');
}
// How far the view's middle lies right of the screen's, with the window where it opens (world px).
function termShift(){ return document.body.classList.contains('term-open') && innerWidth > 900 ? byId('term').offsetWidth / 2 / ZOOM : 0; }
// The title bar moves the window; a press that stays put folds it.
function termGrab(ev){
  const box = byId('term'), r = box.getBoundingClientRect(), x0 = ev.clientX, y0 = ev.clientY, head = ev.currentTarget; let moved = false;
  if (ev.button) return; head.setPointerCapture(ev.pointerId);
  head.onpointermove = e => {
    if (!moved && Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) < 5) return;
    if (!moved) { moved = true; box.dataset.moved = '1'; box.style.bottom = ''; if (term.open) box.style.height = r.height + 'px'; }
    box.style.left = Math.max(0, Math.min(innerWidth - 80, r.left + e.clientX - x0)) + 'px'; box.style.top = Math.max(0, Math.min(innerHeight - 30, r.top + e.clientY - y0)) + 'px';
  };
  head.onpointerup = head.onpointercancel = () => { head.onpointermove = head.onpointerup = head.onpointercancel = null; if (moved) head.addEventListener('click', e => e.stopImmediatePropagation(), { once: true, capture: true }); };
}
if (byId('term-head')) byId('term-head').addEventListener('pointerdown', termGrab);
