// Planner: reads a PR diff and decides what the AI testers should check.
// Usage: node plan.mjs <repoDir> <base> <head>  -> prints charters JSON
import { execFileSync } from 'node:child_process';
import { ask } from './llm.mjs';

export async function plan({ repoDir, base, head, n = 4 }) {
  const git = (...a) => execFileSync('git', ['-C', repoDir, ...a], { encoding: 'utf8' });
  const title = git('log', '-1', '--format=%s', head).trim();
  const diff = git('diff', `${base}...${head}`).slice(0, 20000);
  // Full app source at the PR head, so tests only ask for behaviour that actually exists.
  const files = git('ls-tree', '-r', '--name-only', head).split('\n').filter((f) => /\.(html|js|jsx|ts|tsx|vue|svelte|css)$/.test(f) && !f.includes('node_modules'));
  let source = '';
  for (const f of files) { if (source.length > 40000) break; source += `\n--- ${f} ---\n` + git('show', `${head}:${f}`); }
  const prompt = `You plan user-acceptance tests for a pull request on a web app. AI testers will run each test by clicking through the real app in a browser, like a human, and judge only what is visible on screen.
PR title: ${title}
Diff:
${diff}

App source at the PR head (for context; test only behaviour this code actually has):
${source.slice(0, 40000)}

Return JSON: {"summary": "one sentence: what the PR changes", "charters": [ ... exactly ${n} items ... ]}
Each charter: {"id": "kebab-id", "title": "max 6 words", "why": "touches the PR | regression", "viewport": "desktop" | "mobile", "goal": "concrete steps and the exact visible outcome to verify, with exact expected numbers"}
Rules: about half test what the PR changed (include one on mobile), the rest are regression checks of the core flow the PR could break. Use a cart amount where a mistake would show (avoid round numbers that hide bugs). Each goal must be doable in under 10 clicks. Never ask for UI or features the source does not have (no inventing remove buttons, logins, pages). A correct app must pass every charter; only a real bug should make one fail. Work out expected values from what the PR intends (title, comments, UI copy), never from what the code happens to compute: the code may be wrong.`;
  const { data, model, ms } = await ask('plan', { text: prompt }, { timeoutMs: 90000 });
  return { title, ...data, model, ms };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [repoDir, base, head] = process.argv.slice(2);
  console.log(JSON.stringify(await plan({ repoDir, base, head }), null, 2));
}
