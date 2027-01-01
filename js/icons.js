// ---- The buttons' pictures ----
// Every button is drawn from its shapes (ICON_ART) for whoever it shows: a player's colour, the clothes and weapons their
// soldiers have on the map (soldierGear), a person's own hair and skin (artLook). A relic's is its drawing on the map (relicSvg). Each different picture is made once, on
// first need, and kept as a CSS class that hands its url to the skins (--ico). Viewer-only.
const ICON_ALIAS = { sheep_carcass: 'food' };   // (a carcass is a pile of food)
const ICON_KEYS = new Set([...ICON_ART.names, ...RELIC_ICONS, ...Object.keys(ICON_ALIAS)]);
const _iconCls = new Map(), _iconKept = [];   // what was asked for → its class; the images, held so none is decoded twice
let _iconSheet = null;
// Whose picture: a team, or an entity (a person shown as themselves)
function iconLook(key, who){
  const one = typeof who === 'object' && who, team = one ? one.team : who, w = {};
  if (teamColorMap && teamColor(team) !== PLAYER_TEAM_COLORS[0]) w.team = teamColor(team);   // (the drawings are blue already)
  if (SOLDIER_ICONS.has(key) && teamAge && isPlayerTeam(team)) w.eq = soldierGear({ utype: key, team });
  if (one && (key === 'villager' || w.eq)) { Object.assign(w, artLook(one.id)); if (key === 'villager' && !one.female) w.man = 1; }
  if (key === 'group' && one && one.n !== 1) w.n = one.n;
  return w;
}
const SOLDIER_ICONS = new Set(['militia', 'spearman', 'archer', 'scout', 'knight']);
// The classes of a button's picture (beside `sprite-icon`, or an element that sizes itself): `icon-<key>`, and the picture's own
function ico(key, who = myTeam){
  if (!ICON_KEYS.has(key)) return '';
  const name = ICON_ALIAS[key] || key, w = iconLook(key, who), ask = name + JSON.stringify(w);
  let c = _iconCls.get(ask);
  if (!c) {
    const relic = RELIC_ICONS.indexOf(name), svg = relic < 0 ? ICON_ART.svg(name, w) : relicSvg(relic); c = _iconCls.get(svg);   // (many have nobody's colour in them: one picture for all)
    if (!c) {
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })), im = new Image(); im.src = url; _iconKept.push(im);
      if (!_iconSheet) document.head.appendChild(_iconSheet = document.createElement('style'));
      c = 'ico' + _iconKept.length; _iconSheet.sheet.insertRule(`.${c}{--ico:url("${url}")}`, _iconSheet.sheet.cssRules.length); _iconCls.set(svg, c);
    }
    _iconCls.set(ask, c);
  }
  return `icon-${key} ${c}`;
}
// What a team's pictures depend on: a panel showing them is drawn again when it changes
function iconSig(team){ return isPlayerTeam(team) ? teamColor(team) + (teamAge ? teamAge[team] : '') + '.' + (teamTechs ? teamTechs[team] : '') : ''; }
// The page's own markup names a picture by `icon-<key>` alone (js/page-shell.js): give each its picture, again when my colour changes
let _iconMine = null;
function dressIcons(){
  const mine = teamColorMap ? teamColor(myTeam) : ''; if (mine === _iconMine) return; _iconMine = mine;
  for (const el of document.querySelectorAll('.sprite-icon[class*="icon-"]')) {
    const key = [...el.classList].map(c => c.slice(5)).find((k, i) => el.classList[i].startsWith('icon-') && ICON_KEYS.has(k)); if (!key) continue;
    [...el.classList].filter(c => /^ico\d+$/.test(c)).forEach(c => el.classList.remove(c)); ico(key).split(' ').forEach(c => el.classList.add(c));
  }
}
dressIcons();
