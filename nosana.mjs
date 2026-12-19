// Second opinion on a reported bug, from an open model served on Nosana's GPU network.
// Runs on the host after a tester reports "fail" (sandbox egress cannot reach Nosana).
// The model gets the charter, the tester's steps and claim, the screenshot the tester judged, and the PR diff.
// Never throws and never changes a verdict: on any error it writes nothing and the board shows nothing.
// Needs NOSANA_API_KEY. NOSANA_VERIFY=0 turns it off.
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.NOSANA_BASE_URL || 'https://inference.nosana.com/v1';
const MODEL = process.env.NOSANA_MODEL || 'qwen/qwen3.8-27b';
const TIMEOUT_MS = Number(process.env.NOSANA_TIMEOUT_MS || 20000);

export async function secondOpinion(outDir, diff = '') {
  if (!process.env.NOSANA_API_KEY || process.env.NOSANA_VERIFY === '0') return null;
  try {
    const result = JSON.parse(fs.readFileSync(path.join(outDir, 'result.json'), 'utf8'));
    if (result.verdict !== 'fail') return null;
    const steps = (result.steps || []).map((s) => `${s.n}. ${s.thought}`).join('\n').slice(0, 3000);
    const shotFile = [result.steps?.at(-1)?.shot, 'live.png'].filter(Boolean).map((f) => path.join(outDir, f)).find((f) => fs.existsSync(f));
    const text = `You are an independent reviewer of a bug report filed by an AI tester that clicked through a web app.
Decide whether the reported failure is a real bug in the app, or a false alarm (the tester misread the screen, did the steps wrong, or the expectation itself is wrong).
Test goal: ${result.charter?.goal}
Tester's steps:
${steps}
Tester's report: expected "${result.expected}"; saw "${result.actual}".
${shotFile ? 'The attached screenshot is what was on screen when the tester reported the failure. Read the numbers and text in it yourself.' : ''}
${diff ? `The pull request diff under test:\n${diff.slice(0, 12000)}` : ''}
Reply with JSON only: {"agree": true | false, "confidence": "high" | "medium" | "low", "reason": "one sentence, max 25 words, citing what you read on screen${diff ? ' or the line in the diff that causes it' : ''}"}
"agree": true means you confirm it is a real bug.`;
    const content = [{ type: 'text', text }];
    if (shotFile) content.push({ type: 'image_url', image_url: { url: `data:image/png;base64,${fs.readFileSync(shotFile).toString('base64')}` } });
    const t = Date.now();
    const r = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.NOSANA_API_KEY}` },
      body: JSON.stringify({ model: MODEL, messages: [{ role: 'user', content }], response_format: { type: 'json_object' }, temperature: 0, max_tokens: 1500 }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(`HTTP ${r.status} ${JSON.stringify(d).slice(0, 200)}`);
    const out = d.choices[0].message.content || '';
    const j = JSON.parse((out.match(/\{[\s\S]*\}/) || [out])[0]);
    if (typeof j.agree !== 'boolean') throw new Error('no agree field');
    const v = { agree: j.agree, confidence: j.confidence, reason: String(j.reason || '').slice(0, 240), model: MODEL, via: 'Nosana', ms: Date.now() - t };
    fs.writeFileSync(path.join(outDir, 'verify.json'), JSON.stringify(v, null, 2));
    return v;
  } catch (e) {
    console.error('nosana second opinion skipped:', String(e).slice(0, 200));
    return null;
  }
}

// Preflight: node --env-file=.env nosana.mjs             -> is the model being served right now?
//            node --env-file=.env nosana.mjs <testerDir> -> run a second opinion on a finished tester
if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv[2]) console.log(await secondOpinion(process.argv[2], ''));
  else {
    const r = await fetch(`${BASE}/models`, { headers: { authorization: `Bearer ${process.env.NOSANA_API_KEY}` }, signal: AbortSignal.timeout(10000) });
    const ids = r.ok ? (await r.json()).data.map((m) => m.id) : [];
    console.log(r.status, ids.includes(MODEL) ? `OK: ${MODEL} is being served` : `NOT SERVED: ${MODEL}. Available: ${ids.join(', ')}`);
  }
}
