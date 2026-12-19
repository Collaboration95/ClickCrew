// One model call per role, served by Qwen Cloud's OpenAI-compatible endpoint (text + images).
// Key: QWEN_API_KEY (or DASHSCOPE_API_KEY). Endpoint: QWEN_BASE_URL.
// Models: QWEN_PLAN_MODEL (planner), QWEN_AGENT_MODEL or AGENT_MODEL (browser agent).
// Each role tries its primary model, then a lighter fallback. Each answer reports which model actually replied.
const PROVIDER = 'qwen';
const MODELS = {
  qwen: { agent: process.env.QWEN_AGENT_MODEL || 'qwen3.7-plus', fallback: 'qwen3.8-flash', plan: process.env.QWEN_PLAN_MODEL || 'qwen4-max' },
};
export const models = MODELS[PROVIDER];
export const provider = PROVIDER;
export const QWEN_BASE = process.env.QWEN_BASE_URL || 'https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1';
const qwenKey = () => process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY;

const withTimeout = (ms) => AbortSignal.timeout(ms);

async function qwen(model, { text, images = [], json = true }, timeoutMs) {
  if (!qwenKey()) throw new Error('qwen: no QWEN_API_KEY / DASHSCOPE_API_KEY');
  const content = [{ type: 'text', text }, ...images.map((b64) => ({ type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } }))];
  const r = await fetch(`${QWEN_BASE}/chat/completions`, {
    method: 'POST',
    signal: withTimeout(timeoutMs),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${qwenKey()}` },
    body: JSON.stringify({ model, messages: [{ role: 'user', content }], ...(json ? { response_format: { type: 'json_object' } } : {}) }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`${model}: ${JSON.stringify(d).slice(0, 300)}`);
  return d.choices[0].message.content;
}

function parseJson(s) {
  const m = s.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  return JSON.parse(m ? m[0] : s);
}

// Try the role's primary model, then its lighter fallback. With no key, fail fast instead of retrying.
export async function ask(role, req, { timeoutMs = 30000 } = {}) {
  const m = MODELS[PROVIDER];
  const primary = (role === 'agent' && process.env.AGENT_MODEL) || m[role] || m.agent;
  const order = [primary, m.fallback];
  let lastErr;
  for (const model of order) {
    const t = Date.now();
    try {
      const out = await qwen(model, req, timeoutMs);
      return { model, provider: PROVIDER, ms: Date.now() - t, data: req.json === false ? out : parseJson(out) };
    } catch (e) {
      lastErr = e;
      if (/no QWEN_API_KEY/.test(String(e))) break;
    }
  }
  throw lastErr;
}
