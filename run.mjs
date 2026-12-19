// One full check of a PR: plan charters from the diff, run one tester per charter, summarise.
// Used by the board server (server.mjs) and the headless CLI (cli.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { plan } from './plan.mjs';
import { notifyAlook, notifyAlookStarted } from './alook.mjs';
import { commentOnPr } from './github.mjs';
import { secondOpinion } from './nosana.mjs';
import { execFileSync } from 'node:child_process';
import { provider as llmProvider } from './llm.mjs';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
export const RUNS = path.join(ROOT, 'runs');
export const REPO = process.env.REPO_DIR || path.join(ROOT, '..', 'kettle-shop');
const APP_URL = process.env.APP_URL || 'http://localhost:3000';

function runLocal(charter, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const cf = path.join(outDir, 'charter.json');
  fs.writeFileSync(cf, JSON.stringify(charter));
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(ROOT, 'agent.mjs'), cf, outDir], { stdio: 'ignore', env: process.env });
    p.on('exit', resolve);
  });
}

const TESTER_TIMEOUT_MS = Number(process.env.TESTER_TIMEOUT_MS || 240000);
const sha = (ref) => execFileSync('git', ['-C', REPO, 'rev-parse', ref], { encoding: 'utf8' }).trim();

// Planning is the slowest step (~40-60 s). The plan only depends on the two commits and the model
// provider, so reuse it when neither changed. PLAN_CACHE=0 forces a fresh plan.
async function cachedPlan(base, head) {
  const key = `${sha(base).slice(0, 12)}-${sha(head).slice(0, 12)}-${llmProvider}`;
  const f = path.join(RUNS, '.plan-cache', key + '.json');
  if (process.env.PLAN_CACHE !== '0' && fs.existsSync(f)) return { ...JSON.parse(fs.readFileSync(f, 'utf8')), cached: true };
  const p = await plan({ repoDir: REPO, base, head });
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(p, null, 2));
  return p;
}

// A stuck sandbox must never hang the demo: give each tester a hard deadline.
function withDeadline(promise, outDir) {
  let t;
  const timeout = new Promise((resolve) => { t = setTimeout(() => {
    const f = path.join(outDir, 'result.json');
    if (!fs.existsSync(f)) { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(f, JSON.stringify({ verdict: 'error', actual: `Tester timed out after ${Math.round(TESTER_TIMEOUT_MS / 1000)} s` })); }
    resolve();
  }, TESTER_TIMEOUT_MS); });
  return Promise.race([promise.catch(() => {}), timeout]).finally(() => clearTimeout(t));
}

export function saveRun(run) {
  fs.writeFileSync(path.join(RUNS, run.id, 'run.json'), JSON.stringify(run, null, 2));
}

// Load a past run from disk (survives server restarts). id 'latest' = newest finished run.
export function loadRun(id) {
  if (id === 'latest') {
    const ids = fs.existsSync(RUNS) ? fs.readdirSync(RUNS).filter((d) => fs.existsSync(path.join(RUNS, d, 'run.json'))).sort() : [];
    const done = ids.reverse().find((d) => JSON.parse(fs.readFileSync(path.join(RUNS, d, 'run.json'), 'utf8')).status === 'done');
    if (!done) return null;
    id = done;
  }
  const f = path.join(RUNS, path.basename(id), 'run.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}

export function newRun({ base = 'main', head = 'feat/save10-discount', runner = process.env.RUNNER || 'local', provider }) {
  const id = new Date().toISOString().replace(/[:.]/g, '-');
  fs.mkdirSync(path.join(RUNS, id), { recursive: true });
  return { id, base, head, status: 'planning', startedAt: Date.now(), runner, provider };
}

// Mutates `run` as it progresses (status, plan, error, finishedAt) so the board can poll it.
export async function executeRun(run) {
  const dir = path.join(RUNS, run.id);
  try {
    saveRun(run);
    notifyAlookStarted(run).catch(() => {});
    const p = await cachedPlan(run.base, run.head);
    run.plan = p;
    run.status = 'testing';
    let diff = '';
    try { diff = execFileSync('git', ['-C', REPO, 'diff', `${run.base}...${run.head}`], { encoding: 'utf8' }); } catch {}
    fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(p, null, 2));
    let runner = runLocal;
    if (run.runner !== 'local') {
      const { runCharter, loadDriver } = await import('./sandbox/run-charter.mjs');
      const driver = await loadDriver(run.runner);
      runner = (c, out, o) => runCharter(c, out, { ...o, driver });
    }
    saveRun(run);
    await Promise.all(p.charters.map((c) => withDeadline(Promise.resolve().then(() => runner({ ...c, url: APP_URL }, path.join(dir, c.id), { base: run.base, head: run.head })), path.join(dir, c.id)).then(() => secondOpinion(path.join(dir, c.id), diff))));
    run.status = 'done';
  } catch (e) {
    run.status = 'error';
    run.error = String(e).slice(0, 400);
  }
  run.finishedAt = Date.now();
  saveRun(run);
  const summary = summarize(run);
  await Promise.all([notifyAlook(summary), commentOnPr(summary, REPO)]);
  return summary;
}

export function summarize(run) {
  const board = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 4400}`;
  const results = (run.plan?.charters || []).map((c) => {
    const f = path.join(RUNS, run.id, c.id, 'result.json');
    const r = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { verdict: 'error', actual: 'no result' };
    const vf = path.join(RUNS, run.id, c.id, 'verify.json');
    const verify = fs.existsSync(vf) ? JSON.parse(fs.readFileSync(vf, 'utf8')) : null;
    return { test: c.title, id: c.id, viewport: c.viewport, verdict: r.verdict, expected: r.expected, saw: r.actual, at: r.at, verify, videoUrl: `${board}/runs/${run.id}/${c.id}/video.webm` };
  });
  const n = (v) => results.filter((r) => r.verdict === v).length;
  const pass = n('pass'), fail = n('fail'), error = n('error');
  const title = run.status === 'error'
    ? `PR ${run.head}: check failed (${run.error})`
    : `PR ${run.head}: ${pass} pass, ${fail} bug${fail === 1 ? '' : 's'} found${error ? `, ${error} error` : ''}`;
  return {
    runId: run.id,
    event: 'clickcrew.run.finished',
    title,
    summary: [run.plan?.summary, ...results.filter((r) => r.verdict === 'fail').map((r) => `Bug in "${r.test}": expected ${r.expected}; saw ${r.saw}${r.verify ? `. Second opinion (${r.verify.model} on Nosana): ${r.verify.agree ? 'confirmed' : 'disputed'}, ${r.verify.reason}` : ''}`)].filter(Boolean).join('\n'),
    base: run.base, head: run.head, runner: run.runner, status: run.status,
    pass, fail, error, durationMs: (run.finishedAt || Date.now()) - run.startedAt,
    bugs: results.filter((r) => r.verdict === 'fail').map(({ test, expected, saw, videoUrl, at, verify }) => ({ test, expected, saw, videoUrl, at, verify })),
    results,
    boardUrl: `${board}/demo/run?id=${run.id}`,
  };
}
