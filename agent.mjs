// One AI tester: opens the app, clicks through a charter by looking at screenshots, records video.
// Usage: node agent.mjs <charter.json> <outDir>
// charter: { id, title, goal, viewport: "desktop"|"mobile", url }
// Writes to outDir: live.png (latest frame), events.jsonl (live progress), result.json, video.webm
import { chromium, devices } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { ask } from './llm.mjs';

const [charterPath, outDir] = process.argv.slice(2);
const charter = JSON.parse(fs.readFileSync(charterPath, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const MAX_STEPS = Number(process.env.MAX_STEPS || 14);

const emit = (ev) => fs.appendFileSync(path.join(outDir, 'events.jsonl'), JSON.stringify({ at: Date.now(), ...ev }) + '\n');

const mobile = charter.viewport === 'mobile';
const ctxOpts = mobile ? { ...devices['iPhone 13'] } : { viewport: { width: 1100, height: 720 } };
const vp = ctxOpts.viewport;

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...ctxOpts, recordVideo: { dir: outDir, size: vp } });
const videoStart = Date.now();
const page = await ctx.newPage();
const dialogs = [];
page.on('dialog', (d) => { dialogs.push(d.message()); emit({ type: 'dialog', text: d.message() }); d.dismiss(); });
const consoleErrors = [];
page.on('pageerror', (e) => consoleErrors.push(String(e)));
await page.goto(charter.url, { waitUntil: 'load' });
emit({ type: 'start', title: charter.title, viewport: charter.viewport });

const steps = [];
let result = null;
for (let n = 1; n <= MAX_STEPS && !result; n++) {
  const shot = await page.screenshot();
  fs.writeFileSync(path.join(outDir, 'live.png'), shot);
  fs.writeFileSync(path.join(outDir, `step-${n}.png`), shot); // what the agent saw when it decided step n
  const prompt = `You are a careful QA tester using a web app through screenshots, like a real user.
Test charter: ${charter.goal}
Viewport: ${vp.width}x${vp.height} CSS px (${mobile ? 'phone' : 'desktop'}). You may scroll.
Browser alert dialogs that appeared so far (auto-dismissed, not visible in screenshots): ${JSON.stringify(dialogs)}
Steps so far: ${JSON.stringify(steps.map(({ action, x, y, text, thought }) => ({ action, x, y, text, thought })))}
Reply with JSON only:
{"thought": "what you see and what you do next (one sentence)",
 "action": "click" | "type" | "scroll" | "done",
 "x": int, "y": int,            // CSS px in this screenshot, for click/type
 "text": "string",               // for type: we click the field at x,y, clear it, then type this (replaces what was there)
 "dy": int,                      // for scroll: pixels, positive = down
 "verdict": "pass" | "fail",     // only with done
 "expected": "string", "actual": "string"}   // only with done: what should be on screen vs what is
Check numbers yourself. Finish with "fail" the moment something visibly contradicts the charter; finish with "pass" once every part of the charter is verified.`;
  const t = Date.now() - videoStart;
  let a, model, ms;
  try {
    ({ data: a, model, ms } = await ask('agent', { text: prompt, images: [shot.toString('base64')] }));
  } catch (e) {
    result = { verdict: 'error', actual: 'Model did not answer: ' + String(e).slice(0, 200) };
    break;
  }
  const step = { n, t, model, ms, shot: `step-${n}.png`, url: page.url(), ...a };
  steps.push(step);
  emit({ type: 'step', ...step });
  try {
    if (a.action === 'click') await page.mouse.click(a.x, a.y);
    else if (a.action === 'type') { await page.mouse.click(a.x, a.y); await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.press('Backspace'); await page.keyboard.type(String(a.text ?? ''), { delay: 35 }); }
    else if (a.action === 'scroll') await page.mouse.wheel(0, a.dy || 400);
    else if (a.action === 'done') result = { verdict: a.verdict, expected: a.expected, actual: a.actual, at: t };
  } catch (e) {
    emit({ type: 'action-error', error: String(e).slice(0, 200) });
  }
  await page.waitForTimeout(500);
}
if (!result) result = { verdict: 'error', actual: `Did not finish within ${MAX_STEPS} steps` };

fs.writeFileSync(path.join(outDir, 'live.png'), await page.screenshot());
await page.waitForTimeout(800); // let the final frame land in the video
const video = page.video();
await ctx.close();
const vfile = path.join(outDir, 'video.webm');
await video.saveAs(vfile).catch((e) => emit({ type: 'video-error', error: String(e) }));
await browser.close();
for (const f of fs.readdirSync(outDir)) if (f.endsWith('.webm') && f !== 'video.webm') fs.rmSync(path.join(outDir, f));

const out = { charter, ...result, steps, consoleErrors, durationMs: Date.now() - videoStart };
fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(out, null, 2));
emit({ type: 'done', verdict: result.verdict });
console.log(JSON.stringify({ id: charter.id, verdict: result.verdict, actual: result.actual, steps: steps.length }));
