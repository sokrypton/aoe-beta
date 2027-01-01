// ---- THE MATCH'S RECORD and its summary window (AoE2's Achievements) ----
// matchRecord[team]: what the sim has done so far, for people to read after the match. No decision reads it; it goes with
// the snapshots and the save so a rewind, a rejoin or a loaded game keeps it true.
// got: brought in; line: villagers, army, all brought in — one trio a minute of game time
const RECORD_EVERY = T30(1800);
let matchRecord = [];
const freshRecord = () => Array.from({ length: NUM_TEAMS }, () => ({ got: { food: 0, wood: 0, gold: 0, stone: 0 }, killed: 0, lost: 0, razed: 0, fell: 0, most: [0, 0], ages: [], line: [] }));
const recordOf = t => isPlayerTeam(t) ? matchRecord[t] : null;
function recordGain(team, res, n){ const r = recordOf(team); if (r) r.got[res] += n; }
// (a building pulled down by its owner, a foundation called off: nobody's doing)
function recordDeath(e, by){
  if (isHarmlessAnimal(e) || e.type === 'building' && (!e.complete || e.btype === 'FARM') || by === e.team || by == null) return;
  const own = recordOf(e.team), foe = recordOf(by), b = e.type === 'building';
  if (own) own[b ? 'fell' : 'lost']++;
  if (foe && isPlayerTeam(e.team)) foe[b ? 'razed' : 'killed']++;
}
function updateRecord(){
  matchRecord.forEach((r, t) => { while (teamAge && r.ages.length < teamAge[t]) r.ages.push(tick); });
  if (tick % RECORD_EVERY && tick !== 1) return;
  const n = matchRecord.map(() => [0, 0]);
  for (const e of entities) if (e.type === 'unit' && e.hp > 0 && n[e.team] && !isHarmlessAnimal(e) && e.utype !== 'tradecart' && !isNavalUnit(e)) n[e.team][e.utype === 'villager' ? 0 : 1]++;
  matchRecord.forEach((r, t) => { r.line.push(...n[t], r.got.food + r.got.wood + r.got.gold + r.got.stone); r.most = r.most.map((m, i) => Math.max(m, n[t][i])); });
}

// ---- The window (viewer) ----
const SUMMARY_TABS = {
  Timeline: null,   // [heading, value(record, team), icon, a loss: the most of it is no feat]
  Economy: [['Food', r => r.got.food, 'food'], ['Wood', r => r.got.wood, 'wood'], ['Gold', r => r.got.gold, 'gold'], ['Stone', r => r.got.stone, 'stone'], ['Relics', (r, t) => relics.filter(q => { const b = q.at != null && entitiesById.get(q.at); return b && b.team === t; }).length, 'relic']],
  Military: [['Kills', r => r.killed], ['Losses', r => r.lost, , true], ['Razed', r => r.razed], ['Buildings lost', r => r.fell, , true], ['Largest army', r => r.most[1]]],
  Town: [['Feudal Age', r => summaryClock(r.ages[0])], ['Castle Age', r => summaryClock(r.ages[1])], ['Techs', (r, t) => Object.keys(UPGRADES).filter(k => hasUpgrade(t, k)).length], ['Most villagers', r => r.most[0]], ['Score', (r, t) => teamScores()[t]]],
};
const SUMMARY_LINES = ['Villagers', 'Army', 'Resources'];
let summaryTab = 'Timeline', summaryLine = 1;
const summaryClock = t => t == null ? '–' : Math.floor(t / TPS / 60) + ':' + String(Math.floor(t / TPS) % 60).padStart(2, '0');
function openSummary(){ byId('msg').style.opacity = '0'; byId('summary').style.display = 'flex'; drawSummary(); }
function closeSummary(){ byId('summary').style.display = 'none'; }
function drawSummary(){
  const teams = matchRecord.map((r, t) => t).filter(t => matchRecord[t].line.length), esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
  const name = t => `<span class="sum-dot" style="background:${teamColor(t)}"></span>${esc(teamName(t))}`, num = v => typeof v === 'number' ? Math.round(v).toLocaleString('en-US') : v;
  const C = SUMMARY_TABS[summaryTab];
  byId('sum-time').textContent = summaryClock(tick) + ' played';
  byId('sum-tabs').innerHTML = Object.keys(SUMMARY_TABS).map(k => `<button type="button" class="sum-tab${k === summaryTab ? ' on' : ''}" onclick="summaryTab='${k}';drawSummary()">${k}</button>`).join('');
  if (C) { const rows = teams.map(t => C.map(c => c[1](matchRecord[t], t))), best = C.map((c, i) => Math.max(...rows.map(r => typeof r[i] === 'number' ? r[i] : -1)));
    byId('sum-body').innerHTML = `<table><tr><th></th>${C.map(c => `<th>${c[2] ? `<span class="res-mini-icon ${ico(c[2])}"></span>` : ''}${c[0]}</th>`).join('')}</tr>${teams.map((t, j) => `<tr><td>${name(t)}</td>${rows[j].map((v, i) => `<td${teams.length > 1 && v === best[i] && v > 0 && !C[i][3] ? ' class="best"' : ''}>${num(v)}</td>`).join('')}</tr>`).join('')}</table>`;
    return; }
  const W = 620, H = 270, L = 46, B = 24, Tp = 10, R = 12, K = summaryLine, lines = teams.map(t => matchRecord[t].line.filter((v, i) => i % 3 === K)), N = Math.max(1, ...lines.map(l => l.length - 1));
  const top0 = Math.max(4, ...lines.flat()), mag = 10 ** Math.floor(Math.log10(top0 / 4)), step = [1, 2, 5, 10].map(q => q * mag).find(q => q * 4 >= top0), top = step * Math.ceil(top0 / step);
  const x = i => L + (W - L - R) * i / N, y = v => H - B - (H - B - Tp) * v / top, every = [1, 2, 5, 10, 20, 30, 60].find(q => N / q <= 8) || 60;
  let s = ''; for (let v = 0; v <= top; v += step) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v >= 1000 ? v / 1000 + 'k' : v}</text>`;
  for (let i = 0; i <= N; i += every) s += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${i}${i ? '' : ' min'}</text>`;
  // the ages reached, on each player's own line
  teams.forEach((t, j) => { const l = lines[j], at = m => { const a = Math.min(Math.floor(m), l.length - 1), b = Math.min(a + 1, l.length - 1); return l[a] + (l[b] - l[a]) * Math.min(1, m - a); };
    s += `<polyline points="${l.map((v, i) => x(i) + ',' + y(v)).join(' ')}" class="under"/><polyline points="${l.map((v, i) => x(i) + ',' + y(v)).join(' ')}" stroke="${teamColor(t)}"/>`;
    matchRecord[t].ages.forEach((a, i) => { const m = a / RECORD_EVERY; if (a > 5 && m <= N) s += `<circle cx="${x(m)}" cy="${y(at(m))}" r="8" fill="${teamColor(t)}"/><text x="${x(m)}" y="${y(at(m)) + 4}" text-anchor="middle" class="age">${['II', 'III'][i]}</text>`; }); });
  byId('sum-body').innerHTML = `<div id="sum-lines">${SUMMARY_LINES.map((n, i) => `<button type="button" class="sum-tab${i === K ? ' on' : ''}" onclick="summaryLine=${i};drawSummary()">${n}</button>`).join('')}</div><svg viewBox="0 0 ${W} ${H}">${s}</svg><div id="sum-key">${teams.map(t => `<span>${name(t)}</span>`).join('')}<span class="sum-note">II, III: a new age</span></div>`;
}
