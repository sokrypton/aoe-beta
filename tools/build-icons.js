// Rebuild the HUD's button sheet from the drawings (dev/clipart/hand: one function a button, its name a key of SPRITE_CELLS).
//   node tools/build-icons.js   → sprites.png (the master) and sprites.webp, the one the game loads
// A cell nobody has drawn (the research scroll's rolls) keeps the master's art.
const fs = require('fs'), path = require('path'), { ROOT, requireChromium, launchBrowser } = require('./lib/harness');
const ART = path.join(ROOT, 'dev/clipart'), { svg } = require(path.join(ART, 'kit')), shell = fs.readFileSync(path.join(ROOT, 'js/page-shell.js'), 'utf8');
const HAND = Object.assign({}, ...fs.readdirSync(path.join(ART, 'hand')).filter(f => f.endsWith('.js')).sort().map(f => require(path.join(ART, 'hand', f))));
const at = shell.indexOf('window.SPRITE_CELLS = {'), W = {};
new Function('window', shell.slice(at, shell.indexOf('\n};', at) + 3))(W);
const [, COLS, ROWS] = /SHEET_COLS = (\d+), SHEET_ROWS = (\d+)/.exec(shell).map(Number);
const cells = Object.entries(W.SPRITE_CELLS).filter(([k]) => HAND[k] || !Object.keys(HAND).some(h => String(W.SPRITE_CELLS[h]) === String(W.SPRITE_CELLS[k])))
  .map(([k, [x, y]]) => ({ x, y, src: HAND[k] ? 'data:image/svg+xml;base64,' + Buffer.from(svg(HAND[k])).toString('base64') : null }));
(async () => {
  const b = await launchBrowser(requireChromium(), false), p = await b.newPage(), old = 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'sprites.png')).toString('base64');
  const out = await p.evaluate(async ([cells, old, w, h]) => {
    const load = s => new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => bad(new Error('a drawing does not load')); im.src = s; });
    const c = document.createElement('canvas'), g = c.getContext('2d'), was = await load(old); c.width = w * 256; c.height = h * 256;
    for (const q of cells) { const x = q.x * 256, y = q.y * 256; g.save(); g.beginPath(); g.rect(x, y, 256, 256); g.clip();
      if (q.src) g.drawImage(await load(q.src), x, y, 256, 256); else g.drawImage(was, x, y, 256, 256, x, y, 256, 256); g.restore(); }
    return [c.toDataURL('image/webp', .88), c.toDataURL('image/png')].map(u => u.split(',')[1]);
  }, [cells, old, COLS, ROWS]);
  ['sprites.webp', 'sprites.png'].forEach((f, i) => { fs.writeFileSync(path.join(ROOT, f), Buffer.from(out[i], 'base64')); console.log(f, fs.statSync(path.join(ROOT, f)).size, 'bytes'); });
  await b.close();
})();
