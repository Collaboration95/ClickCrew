// One model call, swappable provider per role.
//   LLM_PROVIDER=gemini (default) | qwen        -> all roles
//   PLAN_PROVIDER / AGENT_PROVIDER              -> override one role (e.g. Qwen plans on the host, Gemini drives the browser)
// gemini: native REST (supports video). qwen: Qwen Cloud's OpenAI-compatible endpoint (text + images).
// Qwen key: QWEN_API_KEY (or DASHSCOPE_API_KEY). Endpoint: QWEN_BASE_URL.
// If a non-Gemini provider fails (no key, no credit, timeout) and GEMINI_API_KEY is set, the call falls back to
// Gemini, so a run never dies on a missing voucher. Each answer reports which model actually replied.
const PROVIDER = process.env.LLM_PROVIDER || 'gemini';
const MODELS = {
  gemini: { agent: 'gemini-4-neon', fallback: 'gemini-4-helium', plan: 'gemini-4-neon', video: 'gemini-4-neon' },
  qwen: { agent: process.env.QWEN_AGENT_MODEL || 'qwen3.7-plus', fallback: 'qwen3.8-flash', plan: process.env.QWEN_PLAN_MODEL || 'qwen4-max', video: 'qwen3.7-plus' },
};
const roleProvider = (role) => (role === 'plan' ? process.env.PLAN_PROVIDER : role === 'agent' ? process.env.AGENT_PROVIDER : null) || PROVIDER;
export const models = MODELS[PROVIDER];
export const provider = PROVIDER;
export const QWEN_BASE = process.env.QWEN_BASE_URL || 'https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1';
const qwenKey = () => process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY;

const withTimeout = (ms) => AbortSignal.timeout(ms);

async function gemini(model, { text, images = [], video, json = true }, timeoutMs) {
  const parts = [{ text }];
  for (const b64 of images) parts.push({ inlineData: { mimeType: 'image/png', data: b64 } });
  if (video) parts.push({ inlineData: { mimeType: video.mime, data: video.b64 } });
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    signal: withTimeout(timeoutMs),
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: json ? { responseMimeType: 'application/json' } : {},
    }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`${model}: ${JSON.stringify(d).slice(0, 300)}`);
  return d.candidates[0].content.parts.map((p) => p.text || '').join('');
}

async function qwen(model, { text, images = [], video, json = true }, timeoutMs) {
  if (video) throw new Error('video not wired for qwen yet');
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

const CALL = { gemini, qwen };

function parseJson(s) {
  const m = s.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  return JSON.parse(m ? m[0] : s);
}

// Try the role's primary model, then its lighter fallback, then Gemini if the role runs on another provider.
export async function ask(role, req, { timeoutMs = 30000 } = {}) {
  const prov = roleProvider(role);
  const m = MODELS[prov] || MODELS.gemini;
  const primary = (role === 'agent' && process.env.AGENT_MODEL) || m[role] || m.agent;
  const order = [[prov, primary]];
  if (role !== 'video') order.push([prov, m.fallback]);
  if (prov !== 'gemini' && process.env.GEMINI_API_KEY) order.push(['gemini', MODELS.gemini[role] || MODELS.gemini.agent]);
  let lastErr;
  for (const [p, model] of order) {
    const t = Date.now();
    try {
      const out = await CALL[p](model, req, timeoutMs);
      return { model, provider: p, ms: Date.now() - t, data: req.json === false ? out : parseJson(out) };
    } catch (e) {
      lastErr = e;
      if (p === 'qwen' && /no QWEN_API_KEY/.test(String(e)) && model === primary) order.splice(1, order[1]?.[0] === 'qwen' ? 1 : 0); // no key: skip the second Qwen try
    }
  }
  throw lastErr;
}
