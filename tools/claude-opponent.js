#!/usr/bin/env node
// ---- Claude as the computer player ----   node tools/claude-opponent.js [port=8790] [model=sonnet]
// Serves the game at http://127.0.0.1:8790 with Claude under Difficulty (js/ai-claude.js), played by this computer's own
// Claude Code: every report (about one a minute) spends its usage. Each match is logged in dev/claude-log/.
const path = require('path'), os = require('os'), fs = require('fs'), readline = require('readline'), { spawn } = require('child_process');
const { parseArgs, startServer } = require('./lib/harness'), { LEAD_SYSTEM, LEAD_SCHEMA } = require('./lib/lead');
const o = parseArgs(process.argv.slice(2)), model = o.model || 'sonnet', HERE = /^(localhost|127\.0\.0\.1)(:\d+)?$/;
let busy = 0;
// `live` gets the answer's text as it is written.
function lead(report, model, live, gone) {
  return new Promise((ok, no) => {
    const p = spawn('claude', ['-p', '--model', model, '--effort', 'low', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--system-prompt', LEAD_SYSTEM, '--json-schema', JSON.stringify(LEAD_SCHEMA)], { cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'inherit'] });
    let a = null; const late = setTimeout(() => p.kill(), 90e3); gone(() => p.kill());
    readline.createInterface({ input: p.stdout }).on('line', l => { let m; try { m = JSON.parse(l); } catch (e) { return; }
      if (m.type === 'result') a = m; const d = m.type === 'stream_event' && m.event.delta, t = d && (d.partial_json || d.text); if (t) live(t); })
      .on('close', () => { clearTimeout(late); if (!a || !a.structured_output) return no(new Error(a && a.result || 'no answer')); ok({ ...a.structured_output, usage: { ms: a.duration_ms, cost: a.total_cost_usd, ...a.usage } }); });
    p.on('error', no); p.stdin.on('error', () => {});
    p.stdin.end(report);
  });
}
// dev/claude-log/<match>.log: what its side did since the last call, the report it got, what it answered.
function leadLog(q, a, model) {
  if (!/^[\w-]{1,40}$/.test(q.match || '')) return;
  const dir = path.join(__dirname, '../dev/claude-log'); fs.mkdirSync(dir, { recursive: true });
  const { usage: u = {}, ...say } = a, out = [...(Array.isArray(q.log) ? q.log : []).slice(-500).map(l => String(l).slice(0, 600)), '', '--- REPORT', String(q.report).slice(0, 20000), '', `--- ANSWER (${model}, ${((u.ms || 0) / 1000).toFixed(1)} s, $${(u.cost || 0).toFixed(4)})`, a.error || JSON.stringify(say, null, 1), '', '--- WHAT HAPPENED NEXT', ''];
  fs.appendFileSync(path.join(dir, q.match + '.log'), out.join('\n'));
}
function answer(q, r) {
  if (q.url !== '/lead') return false;
  const end = (code, out) => { r.writeHead(code, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(out)); }, host = q.headers.host || '';
  if (!HERE.test(host) || q.method !== 'GET' && q.headers.origin !== 'http://' + host) return end(403, {}), true;   // (only this very page spends the usage)
  if (q.method !== 'POST') return end(200, { model, told: LEAD_SYSTEM }), true;
  const body = []; q.on('data', d => body.push(d)); q.on('end', async () => {
    if (busy >= 2) return end(429, {});
    busy++; let b = {}; const line = x => r.write(JSON.stringify(x) + '\n');   // (a line a piece: {live} as it is written, then {answer} or {error})
    r.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    try { b = JSON.parse(Buffer.concat(body)); const a = await lead(String(b.report).slice(0, 20000), model, t => line({ live: t }), f => r.on('close', f)); leadLog(b, a, model); line({ answer: a }); }
    catch (e) { leadLog(b, { error: 'no answer: ' + e.message }, model); console.error('lead:', e.message); line({ error: e.message }); }
    r.end();
    busy--; });
  return true;
}
startServer('/index.html', +o.port || 8790, answer).then(s => console.log(`Open http://127.0.0.1:${s.address().port} and pick Claude under Difficulty`), e => { console.error(e.message); process.exit(1); });
