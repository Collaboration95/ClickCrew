// Headless check, e.g. from a chat agent: npm run check -- --head feat/x [--base main] [--runner docker]
// Prints a one-line verdict per test and the JSON summary; exits 1 if a bug was found.
import { parseArgs } from 'node:util';
import { newRun, executeRun } from './run.mjs';
import { provider } from './llm.mjs';

const { values: a } = parseArgs({ options: { head: { type: 'string', default: 'feat/save10-discount' }, base: { type: 'string', default: 'main' }, runner: { type: 'string', default: process.env.RUNNER || 'docker' }, json: { type: 'boolean', default: false } } });
const run = newRun({ base: a.base, head: a.head, runner: a.runner, provider });
console.error(`checking ${a.base}...${a.head} on ${a.runner} (run ${run.id})`);
const s = await executeRun(run);
if (a.json) console.log(JSON.stringify(s, null, 2));
else {
  console.log(s.title);
  for (const r of s.results) console.log(`  ${r.verdict === 'pass' ? 'PASS' : r.verdict === 'fail' ? 'BUG ' : 'ERR '} ${r.test} (${r.viewport})${r.verdict === 'pass' ? '' : `\n       expected: ${r.expected ?? '-'}\n       saw:      ${r.saw}\n       video:    ${r.videoUrl}`}`);
  console.log(`  ${Math.round(s.durationMs / 1000)}s · videos in runs/${run.id}/`);
}
process.exit(s.status === 'error' ? 2 : s.fail ? 1 : 0);
