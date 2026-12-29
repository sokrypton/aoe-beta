// The animation lab (lab.html), both views: every subject and action draws something; a picture depends on the choices and
// the moment alone, never on what was shown before; and the panel's playback can't stick.
//   node tools/lab-tests.js [view=2d|3d]
const { requireChromium, parseArgs, startServer } = require('./lib/harness');
const A = parseArgs(process.argv.slice(2)); let bad = 0;
const say = (ok, what) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + what); };
async function view(b, port, V) {
  const page = await (await b.newContext({ viewport: { width: 760, height: 620 } })).newPage(), errs = [];
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errs.push(m.text()); });
  const open = async h => { await page.goto('about:blank'); await page.goto(`http://127.0.0.1:${port}/lab.html?view=${V}${h || ''}`); await page.waitForFunction(() => window.LAB && LAB.playing !== undefined); };
  await open();
  const tools = () => page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 120; c.height = 120; const x = c.getContext('2d', { willReadFrequently: true });
    // the picture now, small; and how much of it is the subject (not the ground's, the sea's or the sky's plain colour)
    window.pic = () => { const s = document.querySelector('#lab-view canvas') || X.canvas, k = s.width / (s.clientWidth || innerWidth), V = labView(), in3 = !!document.querySelector('#lab-view canvas');
      if (in3) x.drawImage(s, 0, 0, 120, 120); else x.drawImage(s, V.x * k, V.y * k, V.w * k, V.h * k, 0, 0, 120, 120); return x.getImageData(0, 0, 120, 120).data; };
    window.shown = d => { const plain = [[62, 122, 36], [95, 155, 74], [43, 108, 171], [159, 200, 230]]; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (!plain.some(p => Math.abs(p[0] - d[i]) + Math.abs(p[1] - d[i + 1]) + Math.abs(p[2] - d[i + 2]) < 14)) n++; return n / (d.length / 4); };
    window.apart = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n++; return n / (a.length / 4); };
    window.AT = { collapse: 0.05, die: 0.12, 'going up': 0.5 };
    window.BASE = { age: 2, hp: 0.3, tools: false, female: false, load: 'wood', dir: 0, all: false, ...(LAB.S.detail ? { detail: 'game' } : {}) }; window.first = new Map(); });
  await tools();
  const all = await page.evaluate(() => LAB.units.flatMap(u => LAB.actions(u).map(a => [u, a])));
  const blank = [], stuck = [], failed = [];
  for (const [u, a] of all) { const r = await page.evaluate(([u, a]) => { LAB.still({ unit: u, action: a, ...BASE }, AT[a] ?? 0.4); const d = pic(); first.set(u + a, new Uint8ClampedArray(d)); return [shown(d), LAB.failed]; }, [u, a]);
    if (r[1]) failed.push(u + ' ' + a + ': ' + r[1]); else if (r[0] < 0.008) blank.push(u + ' ' + a + ' ' + r[0].toFixed(4)); }
  // …again in a jumbled order, over changes of every option
  const mix = all.map((q, i) => [q, (i * 7919) % 1009]).sort((p, q) => p[1] - q[1]).map(p => p[0]);
  for (const [i, [u, a]] of mix.entries()) { const r = await page.evaluate(([u, a, i]) => { const { S } = LAB, was = { ...S };
      LAB.set({ age: i % 3, dir: i % 8, all: i % 3 === 1, hp: 0.1 + (i % 9) / 10, tools: i % 2 === 0, female: i % 2 === 1, load: ['gold', 'meat', 'stone'][i % 3], ...(i % 2 ? { detail: 'full' } : {}) }); LAB.seek(0.7); LAB.step(3);
      LAB.still({ unit: u, action: a, ...BASE }, AT[a] ?? 0.4); return apart(first.get(u + a), pic()); }, [u, a, i]);
    if (r > 0.02) stuck.push(`${u} ${a} ${(r * 100).toFixed(1)}%`); }
  say(!failed.length, `${V}: all ${all.length} subject and action pairs stage ${failed.join('; ')}`);
  say(!blank.length, `${V}: each shows its subject ${blank.join('; ')}`);
  say(!stuck.length, `${V}: each looks the same whatever came before ${stuck.join('; ')}`);
  // the panel, by hand
  await open('#unit=MONASTERY&action=going+up&paused=1&hp=0.9');
  say(await page.evaluate(() => LAB.playing), `${V}: a link opens playing`); await tools();
  await page.evaluate(() => { window.pics = []; LAB.set({ speed: 2 }); window.ended = 0; let was = 0; const h = setInterval(() => { const p = +document.getElementById('lab-phase').value; if (p < was) ended++; was = p; }, 30); });
  const r = await page.locator('#lab-phase').boundingBox(), grab = async to => { const y = r.y + r.height / 2; await page.mouse.move(r.x + r.width * 0.5, y); await page.mouse.down(); await page.mouse.move(r.x + r.width * to, y, { steps: 4 }); await page.mouse.move(r.x + r.width * to, y - 80); await page.mouse.up(); };
  const at = () => page.evaluate(() => +document.getElementById('lab-phase').value), runs = async () => { const a = await at(); await page.waitForTimeout(250); return (await at()) !== a; };
  await grab(0.2); const a1 = await at(); say(Math.abs(a1 - 0.2) < 0.08 && await runs(), `${V}: the slider let go off its track plays on`);
  await grab(0.98); await page.waitForTimeout(700); say(await page.evaluate(() => ended > 0) && await at() < 0.5, `${V}: a building going up starts over`);
  say(await page.evaluate(async () => { const p = () => +document.getElementById('lab-phase').value, till = f => new Promise(r => { const h = () => f(p()) ? r(new Uint8ClampedArray(pic())) : requestAnimationFrame(h); h(); });
    for (let k = 0; k < 2; k++) { const up = await till(p => p > 0.2 && p < 0.3), done = await till(p => p > 0.9); if (apart(up, done) < 0.08) return false; } return true; }), `${V}: …and is seen to, each time round`);
  await page.keyboard.press(' '); say(!(await runs()), `${V}: space pauses`);
  await page.click('[data-a=damaged]'); say(await runs(), `${V}: picking an action plays it`);
  await page.keyboard.press(' '); say(!(await runs()), `${V}: space right after a button pauses, no more`);
  say(await page.evaluate(async () => { const wait = () => new Promise(r => setTimeout(r, 150)), grab = () => new Promise(r => requestAnimationFrame(() => r(new Uint8ClampedArray(pic()))));
    LAB.set({ hp: 0.95 }); await wait(); const a = await grab(); LAB.set({ hp: 0.1 }); await wait(); return !LAB.playing && apart(a, await grab()) > 0.03; }), `${V}: health changes a paused building`);
  say(!errs.length, `${V}: no page errors ${[...new Set(errs)].slice(0, 4).join(' | ')}`);
}
// (as a person's browser: an automated one skips the game's own 3D set-up, which once took the lab's scene over)
(async () => { const srv = await startServer('/lab.html'), port = srv.address().port;
  const b = await requireChromium().launch({ channel: 'chrome', headless: true, args: ['--disable-blink-features=AutomationControlled', '--use-angle=metal', '--enable-gpu', '--mute-audio'] }).catch(() => requireChromium().launch({ headless: true }));
  await Promise.all((A.view ? [A.view] : ['2d', '3d']).map(v => view(b, port, v).catch(e => say(false, v + ': ' + e.message))));
  console.log(bad ? `\n${bad} failed` : '\nAll lab tests passed'); process.exit(bad ? 1 : 0); })();
