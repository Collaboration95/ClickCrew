// One model call, swappable provider. LLM_PROVIDER=gemini (default) | qwen
// gemini: native REST (supports video). qwen: OpenAI-compatible endpoint (images only).
const PROVIDER = process.env.LLM_PROVIDER || 'gemini';
const MODELS = {
  gemini: { agent: process.env.AGENT_MODEL || 'gemini-4-neon', fallback: 'gemini-4-helium', plan: 'gemini-4-neon', video: 'gemini-4-neon' },
  qwen: { agent: process.env.AGENT_MODEL || 'qwen3.7-plus', fallback: 'qwen3.8-flash', plan: 'qwen4-max', video: 'qwen3.7-plus' },
};
export const models = MODELS[PROVIDER];
export const provider = PROVIDER;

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
  const content = [{ type: 'text', text }, ...images.map((b64) => ({ type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } }))];
  const base = process.env.QWEN_BASE_URL || 'https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1';
  const r = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    signal: withTimeout(timeoutMs),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.DASHSCOPE_API_KEY}` },
    body: JSON.stringify({ model, messages: [{ role: 'user', content }], ...(json ? { response_format: { type: 'json_object' } } : {}) }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`${model}: ${JSON.stringify(d).slice(0, 300)}`);
  return d.choices[0].message.content;
}

const call = PROVIDER === 'qwen' ? qwen : gemini;

function parseJson(s) {
  const m = s.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  return JSON.parse(m ? m[0] : s);
}

// Try the primary model, fall back to the lighter one on timeout or error (planner and agent).
export async function ask(role, req, { timeoutMs = 30000 } = {}) {
  const primary = models[role] || models.agent;
  const order = role === 'video' ? [primary] : [primary, models.fallback];
  let lastErr;
  for (const model of order) {
    const t = Date.now();
    try {
      const out = await call(model, req, timeoutMs);
      return { model, ms: Date.now() - t, data: req.json === false ? out : parseJson(out) };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}
