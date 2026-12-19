// Clickcrew board server. Usage: node server.mjs  (PORT=4400)
// POST /api/run {base, head} -> plans tests from the PR diff, starts one AI tester per test.
// RUNNER=local (default) runs testers as local processes.
// RUNNER=docker | daytona runs each tester in its own sandbox through sandbox/run-charter.mjs.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { newRun, executeRun, loadRun, RUNS, REPO } from './run.mjs';
import { provider } from './llm.mjs';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const PORT = Number(process.env.PORT || 4400);
const RUNNER = process.env.RUNNER || 'local';
const runs = new Map();

const readJsonl = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

const sh = promisify(execFile);
const BRANCH = /^[\w./-]{1,100}$/;
// Open PRs of the app repo (via gh); falls back to local branches if gh can't see a remote.
async function listPrs() {
  try {
    const { stdout } = await sh('gh', ['pr', 'list', '--state', 'open', '--limit', '30', '--json', 'number,title,headRefName,baseRefName,url'], { cwd: REPO });
    return JSON.parse(stdout).map((p) => ({ number: p.number, title: p.title, head: p.headRefName, base: p.baseRefName, url: p.url }));
  } catch {
    const { stdout } = await sh('git', ['-C', REPO, 'for-each-ref', '--format=%(refname:short)', 'refs/heads']);
    return stdout.split('\n').filter((b) => b && b !== 'main').map((b) => ({ title: b, head: b, base: 'main' }));
  }
}

async function startRun({ base = 'main', head = 'feat/save10-discount' } = {}) {
  if (!BRANCH.test(base) || !BRANCH.test(head)) throw new Error('bad branch name');
  // make sure the PR branch exists locally (it is bundled into each sandbox)
  await sh('git', ['-C', REPO, 'fetch', '-q', 'origin', `${head}:${head}`]).catch(() => {});
  const run = newRun({ base, head, runner: RUNNER, provider });
  runs.set(run.id, run);
  executeRun(run); // runs in the background; the board polls run state
  return run;
}

function runState(run) {
  const dir = path.join(RUNS, run.id);
  const testers = (run.plan?.charters || []).map((c) => {
    const d = path.join(dir, c.id);
    const result = fs.existsSync(path.join(d, 'result.json')) ? JSON.parse(fs.readFileSync(path.join(d, 'result.json'), 'utf8')) : null;
    const events = readJsonl(path.join(d, 'events.jsonl'));
    const meta = fs.existsSync(path.join(d, 'sandbox.json')) ? JSON.parse(fs.readFileSync(path.join(d, 'sandbox.json'), 'utf8')) : null;
    return {
      ...c,
      sandbox: meta,
      events,
      result: result && { verdict: result.verdict, expected: result.expected, actual: result.actual, at: result.at, durationMs: result.durationMs },
      hasLive: fs.existsSync(path.join(d, 'live.png')),
      hasVideo: fs.existsSync(path.join(d, 'video.webm')),
      verify: fs.existsSync(path.join(d, 'verify.json')) ? JSON.parse(fs.readFileSync(path.join(d, 'verify.json'), 'utf8')) : null,
    };
  });
  return { ...run, testers, now: Date.now() };
}

// One row of the sessions list: counts come from each charter's result.json.
const LIVE_WINDOW_MS = 10 * 60 * 1000;
function runSummary(r, inMemory) {
  const charters = r.plan?.charters || [];
  const verdicts = charters.map((c) => {
    const f = path.join(RUNS, r.id, c.id, 'result.json');
    try { return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).verdict : null; } catch { return null; }
  });
  const n = (v) => verdicts.filter((x) => x === v).length;
  const finished = r.status === 'done' || r.status === 'error';
  // a run another process started (or one cut off by a restart) has no live owner here: only call it live while recent
  const live = !finished && (inMemory || Date.now() - (r.startedAt || 0) < LIVE_WINDOW_MS);
  return {
    id: r.id, status: finished || live ? r.status : 'stopped', live, head: r.head, base: r.base, runner: r.runner,
    startedAt: r.startedAt, finishedAt: r.finishedAt || null, durationMs: r.finishedAt ? r.finishedAt - r.startedAt : null,
    title: r.plan?.title || null, total: charters.length, pass: n('pass'), fail: n('fail'), error: n('error'),
    errorMessage: r.error || null,
  };
}

const MIME = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.webm': 'video/webm', '.json': 'application/json', '.css': 'text/css', '.js': 'text/javascript' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  try {
    if (req.method === 'POST' && url.pathname === '/api/run') {
      let body = '';
      for await (const ch of req) body += ch;
      const run = await startRun(body ? JSON.parse(body) : {});
      return json(200, { id: run.id });
    }
    if (url.pathname === '/api/prs') return json(200, await listPrs());
    if (url.pathname === '/api/run' && req.method === 'GET') {
      const id = url.searchParams.get('id');
      const run = runs.get(id) || loadRun(id);
      return run ? json(200, runState(run)) : json(404, { error: 'no such run' });
    }
    if (url.pathname === '/api/runs') {
      const onDisk = fs.readdirSync(RUNS).filter((d) => !runs.has(d) && fs.existsSync(path.join(RUNS, d, 'run.json'))).map((d) => { try { return loadRun(d); } catch { return null; } }).filter(Boolean);
      return json(200, [...onDisk, ...runs.values()].map((r) => runSummary(r, runs.has(r.id))).sort((a, b) => (a.id < b.id ? 1 : -1)));
    }
    // static: /runs/<id>/<charter>/<file> and the board
    // pages: / -> /home (landing), /demo (live board)
    if (url.pathname === '/') { res.writeHead(302, { location: '/home' + url.search }); return res.end(); }
    // /demo is the sessions list; one run's board lives at /demo/run?id=<id>. Old links (/demo?run=<id>) redirect.
    if (['/demo', '/demo/', '/board'].includes(url.pathname) && url.searchParams.get('run')) {
      res.writeHead(302, { location: '/demo/run?id=' + encodeURIComponent(url.searchParams.get('run')) }); return res.end();
    }
    const PAGES = { '/home': 'site/index.html', '/home/': 'site/index.html', '/demo': 'sessions.html', '/demo/': 'sessions.html', '/demo/run': 'board.html', '/board': 'board.html' };
    let f = PAGES[url.pathname] ? path.join(ROOT, PAGES[url.pathname]) : path.join(ROOT, decodeURIComponent(url.pathname));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    const stat = fs.statSync(f);
    const type = MIME[path.extname(f)] || 'application/octet-stream';
    const range = req.headers.range;
    if (range && type === 'video/webm') {
      const [s, e] = range.replace('bytes=', '').split('-');
      const start = Number(s), end = e ? Number(e) : stat.size - 1;
      res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${start}-${end}/${stat.size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1 });
      return fs.createReadStream(f, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'content-type': type, 'content-length': stat.size, 'cache-control': 'no-store', 'accept-ranges': 'bytes' });
    fs.createReadStream(f).pipe(res);
  } catch (e) {
    json(500, { error: String(e) });
  }
}).listen(PORT, () => console.log(`Clickcrew on http://localhost:${PORT}/home  (sessions: /demo)  (runner=${RUNNER}, provider=${provider})`));
