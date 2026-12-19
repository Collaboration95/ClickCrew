// Posts a finished run to an Alook room through the bot's generic inbound webhook (POST /bot/:token).
// Alook's generic formatter reads title/summary/event, and the bot's agent posts it in the room.
// Set ALOOK_WEBHOOK_URL to the full URL from the bot's webhook settings; unset = silent no-op.
export async function notifyAlook(payload) {
  const url = process.env.ALOOK_WEBHOOK_URL;
  if (!url) return false;
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000) });
    if (!r.ok) console.error(`alook webhook: HTTP ${r.status}`);
    return r.ok;
  } catch (e) {
    console.error('alook webhook failed:', String(e).slice(0, 200));
    return false;
  }
}
