// Smoke test for the Daytona path. Usage: npm run check:daytona  (needs DAYTONA_API_KEY)
// create one sandbox -> run echo -> upload a file -> download it back -> delete. Prints PASS/FAIL per step.
// SNAPSHOT=<name> to boot from the tester snapshot; default is Daytona's stock image (faster, no setup needed).
import { Daytona } from '@daytona/sdk';
import { wrap } from './sandbox/daytona.mjs';

if (!process.env.DAYTONA_API_KEY) {
  console.log('FAIL  DAYTONA_API_KEY is not set. export it (or put it in .env and run with --env-file=.env).');
  process.exit(1);
}

let failed = 0;
async function step(name, fn) {
  const t = Date.now();
  try {
    const note = await fn();
    console.log(`PASS  ${name} (${Date.now() - t} ms)${note ? '  ' + note : ''}`);
    return true;
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name} (${Date.now() - t} ms)  ${String(e?.message || e).slice(0, 300)}`);
    return false;
  }
}

const dt = new Daytona().v0;
let sb, raw;
const ok = await step('create sandbox', async () => {
  const params = { labels: { app: 'clickcrew', check: 'smoke' }, autoStopInterval: 5, ephemeral: true };
  if (process.env.SNAPSHOT) params.snapshot = process.env.SNAPSHOT;
  raw = await dt.create(params, { timeout: 180 });
  sb = wrap(raw);
  return `id ${raw.id}${process.env.SNAPSHOT ? ' from ' + process.env.SNAPSHOT : ''}`;
});
if (ok) {
  await step('run echo', async () => {
    const r = await sb.exec('echo clickcrew-ok', 30);
    if (r.exitCode !== 0 || !r.output.includes('clickcrew-ok')) throw new Error(`exit ${r.exitCode}: ${r.output}`);
    return r.output.trim();
  });
  const payload = `hello from the host ${Date.now()}`;
  await step('upload file', async () => {
    await sb.upload([{ source: Buffer.from(payload), destination: '/tmp/clickcrew-smoke.txt' }]);
  });
  await step('download file', async () => {
    const buf = await raw.fs.downloadFile('/tmp/clickcrew-smoke.txt');
    if (buf.toString() !== payload) throw new Error(`got ${JSON.stringify(buf.toString())}`);
    return 'round trip matches';
  });
  await step('background session', async () => {
    const s = await sb.startBackground('smoke', 'sleep 1 && echo bg-ok');
    for (let i = 0; i < 20; i++) {
      const code = await sb.exitCode(s);
      if (code !== null) return `exit ${code}, logs: ${(await sb.logs(s)).trim()}`;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error('session command did not finish in 10 s');
  });
  await step('gemini egress', async () => {
    const r = await sb.exec('curl -s -o /dev/null -w "%{http_code}" https://generativelanguage.googleapis.com/', 30);
    if (!/^\d{3}$/.test(r.output.trim()) || r.output.trim() === '000') throw new Error('no response: ' + r.output);
    return `HTTP ${r.output.trim()} (reachable)`;
  });
  await step('delete sandbox', () => sb.delete());
}
console.log(failed ? `\n${failed} step(s) failed` : '\nall steps passed: Daytona path is ready');
process.exit(failed ? 1 : 0);
