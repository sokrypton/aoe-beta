#!/usr/bin/env node
// ---- An agent at a human's seat ----
// Keeps one match against the AI open and takes orders from the command line; the match stands still between them.
//   node tools/play.js start game=a seed=5 diff=easy [apm=30] [map=medium]     (stays running: start it in the background)
//   node tools/play.js game=a "train villager 3; gather sheep 3; wait 20"      (the orders: "help")
//   node tools/play.js join <invite link> game=a by=Name [apm=30]             (a player in somebody's multiplayer game, live: docs/agent-play.md)
//   node tools/play.js bot diff=easy seed=1 [seeds=10] [minutes=60] [root=<another checkout>]
//                                         a fixed ordinary player instead (play-bot.js): a yardstick of difficulty, a line a match
//   node tools/play.js start game=a by=Ann with=Bob        two agents against each other: Ann orders with game=aAnn, Bob with game=aBob;
//                                         the match stands still until both have a wait running
//   node tools/play.js game=a stop        ends it with both sides' totals, a save and a replay: Load Game opens either (js/replay.js; [by=Name])
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { ROOT, requireChromium, parseArgs, startServer, launchBrowser } = require('./lib/harness');
const argv = process.argv.slice(2), words = argv.filter(a => !/^[\w-]+=[^\s]*$/.test(a)), o = parseArgs(argv.filter(a => /^[\w-]+=[^\s]*$/.test(a)));
const fileFor = g => path.join(os.tmpdir(), `aoe-play-${g.replace(/\W/g, '')}.json`), FILE = fileFor(o.game || 'a');
async function host() {
  const srv = await startServer('/tools/sim.html'), b = await launchBrowser(requireChromium()), p = await b.newPage();
  p.on('pageerror', e => console.log('PAGE ERROR', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); for (const f of ['js/terminal.js', 'js/replay.js', 'js/agent-seat.js']) await p.addScriptTag({ path: path.join(ROOT, f) });
  const first = await p.evaluate(c => PLAY.start(c), o); if (!o.with) return serve(p, first);
  serve(p, first, fileFor((o.game || 'a') + o.by)); serve(p, await p.evaluate(() => PLAY.other().look()), fileFor((o.game || 'a') + o.with), true);
}
// A guest in a live match: the game's own page behind the invite link (so the same version as the host), or this checkout's for a bare room code
async function guest() {
  const link = words[1] || '', code = (/[?&]join=([^&#]+)/.exec(link) || [])[1] || link; if (!code || !o.by) { console.error('say: join <invite link> game=<name> by=<your name>'); process.exit(2); }
  let url = link; if (!/^https?:/.test(link)) { const srv = await startServer('/index.html'); url = `http://127.0.0.1:${srv.address().port}/index.html?join=${code}`; }
  const b = await launchBrowser(requireChromium()), p = await b.newPage(); p.on('pageerror', e => console.log('PAGE ERROR', e.message)); p.on('dialog', d => d.dismiss());
  await p.goto(url); await p.addScriptTag({ path: path.join(ROOT, 'js/agent-seat.js') }); await p.evaluate(c => PLAY.join(c), o);
  try { await p.waitForFunction(() => window.__mpSession.inLobby || lockstepEnabled(), null, { timeout: 40000 }); }
  catch (e) { console.log('could not join: ' + ((await p.evaluate(() => (document.getElementById('mp-status-text') || {}).textContent)) || 'no answer from the host')); process.exit(1); }
  serve(p, `in the lobby as ${o.by}`);
}
function serve(p, first, FILE = fileFor(o.game || 'a'), other = false) {   // (other: the second agent's seat)
  const log = o.log || FILE.replace('.json', '.log'); fs.writeFileSync(log, '');
  const note = (a, r) => fs.appendFileSync(log, `> ${a}\n${r}\n\n`);
  note(words[0] + ' ' + JSON.stringify(o), first);
  const api = http.createServer((q, r) => { let s = ''; q.on('data', d => s += d); q.on('end', async () => {
    try {
      if (s === 'stop') { const t = await p.evaluate(() => ({ t: [PLAY, PLAY.other()].filter(Boolean).map(s => s.total()), save: JSON.stringify(serializeGame()), replay: JSON.stringify(PLAY.replay() || null) })); fs.writeFileSync(FILE.replace('.json', '.save.json'), t.save); if (t.replay !== 'null') fs.writeFileSync(FILE.replace('.json', '.replay.json'), t.replay);
        r.end(JSON.stringify(t.t) + '\nsave: ' + FILE.replace('.json', '.save.json') + (t.replay !== 'null' ? '\nreplay: ' + FILE.replace('.json', '.replay.json') : '') + '\nlog: ' + log); note(s, JSON.stringify(t.t)); fs.unlinkSync(FILE); setTimeout(() => process.exit(0), 100); return; }
      const a = await p.evaluate(([l, other]) => (other ? PLAY.other() : PLAY).act(l), [s, other]); note(s, a); r.end(a);
    } catch (e) { r.end('error: ' + e.message); } }); });
  api.listen(0, '127.0.0.1', () => { fs.writeFileSync(FILE, JSON.stringify({ port: api.address().port })); console.log('ready', FILE); });
}
// `join` comes back once the seat is taken; the seat itself lives on in the background until `stop`
function detach() {
  if (fs.existsSync(FILE)) fs.unlinkSync(FILE); const out = FILE.replace('.json', '.out'), fd = fs.openSync(out, 'w');
  const kid = require('child_process').spawn(process.execPath, [__filename, ...argv, 'inside=1'], { detached: true, stdio: ['ignore', fd, fd] }); let dead = false; kid.on('exit', () => dead = true); kid.unref();
  const t0 = Date.now(); setInterval(() => { if (fs.existsSync(FILE)) { console.log(`joined: node tools/play.js game=${o.game || 'a'} "look"`); process.exit(0); } if (dead || Date.now() - t0 > 60000) { console.error(fs.readFileSync(out, 'utf8').trim() || 'could not join'); process.exit(1); } }, 200);
}
function tell(line) {
  if (!fs.existsSync(FILE)) { console.error('no such game running: start it first'); process.exit(2); }
  const q = http.request({ port: JSON.parse(fs.readFileSync(FILE)).port, host: '127.0.0.1', method: 'POST' }, r => { let s = ''; r.on('data', d => s += d); r.on('end', () => { console.log(s); process.exit(0); }); });
  q.on('error', e => { console.error('that game has gone: ' + e.message); process.exit(2); }); q.end(line);
}
async function bot() {
  const base = path.resolve(o.root || ROOT), srv = http.createServer((q, r) => { const f = path.join(base, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(base + path.sep) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const b = await launchBrowser(requireChromium());
  for (let i = 0; i < (+o.seeds || 1); i++) {
    const p = await b.newPage(); p.on('pageerror', e => console.error('PAGE ERROR', e.message));
    await p.goto(`http://127.0.0.1:${srv.address().port}/tools/sim.html`); for (const f of ['js/agent-seat.js', 'tools/play-bot.js']) await p.addScriptTag({ path: path.join(ROOT, f) });
    console.log(JSON.stringify(await p.evaluate(c => playBot(c), { ...o, seed: (+o.seed || 1) + i }))); await p.close();
  }
  process.exit(0);
}
if (words[0] === 'start') host(); else if (words[0] === 'join' && !o.inside) detach(); else if (words[0] === 'join') guest(); else if (words[0] === 'bot') bot(); else tell((words.length > 1 && words.some(w => /\s/.test(w)) ? words.join('\n') : words.join(' ')) || 'look');   // (several quoted lines, or bare words)
