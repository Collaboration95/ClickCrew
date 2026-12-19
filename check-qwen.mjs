// Smoke test for Qwen Cloud. Usage: npm run check:qwen  (needs QWEN_API_KEY or DASHSCOPE_API_KEY)
// Calls the planner model with text and the agent model with a screenshot, straight to Qwen (no Gemini fallback).
import { chromium } from 'playwright';
import { QWEN_BASE } from './llm.mjs';

const key = process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY;
console.log(`endpoint ${QWEN_BASE}`);
if (!key) { console.log('FAIL  no QWEN_API_KEY / DASHSCOPE_API_KEY set (put it in .env)'); process.exit(1); }

async function chat(model, content) {
  const r = await fetch(`${QWEN_BASE}/chat/completions`, {
    method: 'POST', signal: AbortSignal.timeout(60000),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages: [{ role: 'user', content }], response_format: { type: 'json_object' } }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`HTTP ${r.status} ${JSON.stringify(d).slice(0, 200)}`);
  return JSON.parse(d.choices[0].message.content.match(/\{[\s\S]*\}/)[0]);
}

let failed = 0;
async function step(name, fn) {
  const t = Date.now();
  try { const out = await fn(); console.log(`PASS  ${name} (${Date.now() - t} ms)  ${out}`); }
  catch (e) { failed++; console.log(`FAIL  ${name} (${Date.now() - t} ms)  ${String(e.message || e).slice(0, 300)}`); }
}
const planModel = process.env.QWEN_PLAN_MODEL || 'qwen4-max';
const agentModel = process.env.QWEN_AGENT_MODEL || 'qwen3.7-plus';
await step(`planner text (${planModel})`, async () => JSON.stringify(await chat(planModel, 'Reply with JSON {"ok": true, "sum": 17+25}')));
await step(`agent vision (${agentModel})`, async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 400, height: 200 } });
  await p.setContent('<button style="margin:60px 120px;font:24px sans-serif">Apply SAVE10</button>');
  const shot = (await p.screenshot()).toString('base64'); await b.close();
  const a = await chat(agentModel, [{ type: 'text', text: 'Reply JSON {"label": the button text, "x": int, "y": int} for the button centre in CSS px.' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${shot}` } }]);
  return JSON.stringify(a);
});
console.log(failed ? `\n${failed} step(s) failed` : '\nQwen Cloud is ready: LLM_PROVIDER=qwen (or PLAN_PROVIDER=qwen) will use it');
process.exit(failed ? 1 : 0);
