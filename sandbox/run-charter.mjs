// Runs one AI tester on its own computer. Same eight steps on every driver:
//   1 create from the same image   2 upload bundle + agent.mjs + llm.mjs   3 clone the PR head
//   4 start the app on the sandbox's localhost   5 run the agent in the background
//   6 stream live.png + events.jsonl back   7 download results   8 delete the sandbox
// Driver: RUNNER=docker (local containers) | RUNNER=daytona (Daytona sandboxes).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { HOME, WORKDIR } from './image.mjs';

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const REPO = process.env.REPO_DIR || path.join(ROOT, '..', 'kettle-shop');
const APP_PORT = 3000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function loadDriver(name) {
  if (name === 'docker') return import('./docker.mjs');
  if (name === 'daytona') return import('./daytona.mjs');
  throw new Error(`unknown RUNNER ${name}`);
}

const bundles = new Map(); // one git bundle per head per server process
function gitBundle(head) {
  if (!bundles.has(head)) {
    const f = path.join(ROOT, 'runs', `pr-${head.replace(/\W/g, '_')}.bundle`);
    execFileSync('git', ['-C', REPO, 'bundle', 'create', f, '--all'], { stdio: 'ignore' });
    bundles.set(head, f);
  }
  return bundles.get(head);
}

// Model calls go out from inside the sandbox. On Daytona Tier 1/2 egress is allowlisted:
// *.googleapis.com (Gemini) and dashscope*.aliyuncs.com (Qwen) are allowed; qwencloudapi.com and
// Nosana are NOT. So the in-sandbox agent reaches Qwen through dashscope-intl (QWEN_SANDBOX_BASE_URL),
// while the planner (host) uses QWEN_BASE_URL and the Nosana second opinion runs on the host.
const sandboxEnv = () => ({
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  QWEN_API_KEY: process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY || '',
  QWEN_BASE_URL: process.env.QWEN_SANDBOX_BASE_URL || 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
  LLM_PROVIDER: process.env.LLM_PROVIDER || 'gemini',
  ...(process.env.AGENT_PROVIDER ? { AGENT_PROVIDER: process.env.AGENT_PROVIDER } : {}),
  ...(process.env.AGENT_MODEL ? { AGENT_MODEL: process.env.AGENT_MODEL } : {}),
  ...(process.env.QWEN_AGENT_MODEL ? { QWEN_AGENT_MODEL: process.env.QWEN_AGENT_MODEL } : {}),
});

export async function runCharter(charter, outDir, { head, driver }) {
  fs.mkdirSync(outDir, { recursive: true });
  const meta = { driver: driver.name, state: 'creating', startedAt: Date.now() };
  const saveMeta = () => fs.writeFileSync(path.join(outDir, 'sandbox.json'), JSON.stringify(meta));
  const fail = (msg) => fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify({ charter, verdict: 'error', actual: msg, steps: [], durationMs: Date.now() - meta.startedAt }));
  saveMeta();
  let sb;
  try {
    const bundle = gitBundle(head);
    // 1. create
    sb = await driver.create({ env: sandboxEnv(), labels: { app: 'clickcrew', charter: charter.id } });
    Object.assign(meta, { id: sb.id, state: 'started', bootMs: Date.now() - meta.startedAt });
    saveMeta();

    // 2. upload
    await sb.upload([
      { source: bundle, destination: `${HOME}/pr.bundle` },
      { source: Buffer.from(JSON.stringify({ ...charter, url: `http://localhost:${APP_PORT}` })), destination: `${HOME}/charter.json` },
      { source: path.join(ROOT, 'agent.mjs'), destination: `${WORKDIR}/agent.mjs` },
      { source: path.join(ROOT, 'llm.mjs'), destination: `${WORKDIR}/llm.mjs` },
    ]);

    // 3. clone the PR head
    const clone = await sb.exec(`rm -rf ${HOME}/app && git clone -q -b ${JSON.stringify(head)} ${HOME}/pr.bundle ${HOME}/app && git -C ${HOME}/app log -1 --format=%h`);
    if (clone.exitCode !== 0) throw new Error('clone failed: ' + clone.output);
    meta.commit = clone.output.trim();
    meta.state = 'app';
    saveMeta();

    // 4. start the app on the sandbox's own localhost
    await sb.startBackground('app', `cd ${HOME}/app && (npm i --omit=dev --no-audit --no-fund >/dev/null 2>&1 || true) && PORT=${APP_PORT} npm start`);
    let up = false;
    for (let i = 0; i < 40 && !up; i++) {
      const r = await sb.exec(`curl -s -o /dev/null -w "%{http_code}" http://localhost:${APP_PORT}`);
      up = r.output.trim() === '200';
      if (!up) await sleep(500);
    }
    if (!up) throw new Error('app did not start: ' + (await sb.logs('app')).slice(-300));

    // 5. run the agent in the background
    const agent = await sb.startBackground('agent', `cd ${WORKDIR} && node agent.mjs ${HOME}/charter.json ${HOME}/out`);
    meta.state = 'testing';
    saveMeta();

    // 6. stream progress back until the agent exits
    const pull = async (name) => {
      const buf = await sb.download(`${HOME}/out/${name}`);
      if (buf && buf.length) fs.writeFileSync(path.join(outDir, name), buf);
    };
    // per-step screenshots (step-N.png) named in events.jsonl, fetched once each
    const gotShots = new Set();
    const pullShots = async () => {
      const f = path.join(outDir, 'events.jsonl');
      if (!fs.existsSync(f)) return;
      const shots = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l).shot; } catch { return null; } }).filter((x) => x && !gotShots.has(x));
      await Promise.all(shots.map(async (name) => { await pull(name); if (fs.existsSync(path.join(outDir, name))) gotShots.add(name); }));
    };
    const deadline = Date.now() + 5 * 60 * 1000;
    let code = null;
    while (Date.now() < deadline) {
      await Promise.all([pull('events.jsonl'), pull('live.png')]);
      await pullShots();
      code = await sb.exitCode(agent);
      if (code !== null) break;
      await sleep(1000);
    }

    // 7. download results
    await Promise.all(['events.jsonl', 'live.png', 'video.webm', 'result.json'].map(pull));
    await pullShots();
    if (!fs.existsSync(path.join(outDir, 'result.json'))) fail(code === null ? 'Tester timed out after 5 min' : 'Tester crashed: ' + (await sb.logs(agent)).slice(-300));
    meta.state = 'done';
  } catch (e) {
    meta.state = 'error';
    meta.error = String(e).slice(0, 300);
    fail(meta.error);
  } finally {
    meta.finishedAt = Date.now();
    saveMeta();
    // 8. delete
    if (sb) await sb.delete().catch(() => {});
  }
}
