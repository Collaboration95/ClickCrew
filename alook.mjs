// Posts runs to an Alook room through the bot's generic inbound webhook (POST /bot/:token).
// Alook hands the JSON body to the room's agent as a prompt (payload capped at ~6 KB), and the agent writes
// the post. So we send a compact payload with exact links, screenshot URLs and a short instruction on how
// to post them. Set ALOOK_WEBHOOK_URL (unset = no-op). Set PUBLIC_URL so links and images open for everyone
// in the room; without it they point at localhost and only work on this machine.
const MAX = 5800;

export const baseUrl = () => (process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 4400}`).replace(/\/$/, '');
export const links = (runId, testerId) => {
  const b = baseUrl();
  return {
    board: `${b}/demo/run?id=${runId}${testerId ? `&tester=${encodeURIComponent(testerId)}` : ''}`,
    file: (name) => `${b}/runs/${runId}/${testerId}/${name}`,
    status: `${b}/api/status`,
  };
};

async function post(payload) {
  const url = process.env.ALOOK_WEBHOOK_URL;
  if (!url) return false;
  let body = JSON.stringify(payload);
  // stay under Alook's payload cap: trim long text fields first
  for (const k of ['passed', 'summary']) if (body.length > MAX && payload[k]) { delete payload[k]; body = JSON.stringify(payload); }
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(10000) });
    if (!r.ok) console.error(`alook webhook: HTTP ${r.status}`);
    return r.ok;
  } catch (e) {
    console.error('alook webhook failed:', String(e).slice(0, 200));
    return false;
  }
}

const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

export function notifyAlookStarted(run) {
  const l = links(run.id);
  return post({
    event: 'clickcrew.run.started',
    title: `Clickcrew started checking ${run.head} (${run.runner})`,
    instruction: 'Post one short line in the room: which PR is being checked and the live board link. Do not start any work.',
    pr: `${run.base} <- ${run.head}`,
    liveBoard: l.board,
    status: l.status,
  });
}

export function notifyAlook(s) {
  const runId = s.runId;
  const bugs = s.results.filter((r) => r.verdict === 'fail');
  return post({
    event: 'clickcrew.run.finished',
    title: s.title,
    instruction:
      'Post the result in the room. First line: the verdict for the PR with the run link. Then one short block per bug: ' +
      'test name, expected vs saw, the second opinion if present, the screenshot as an image (markdown ![](url)), and links to the video and the tester report. ' +
      'Then list passed tests in one line. Keep it short. If someone asks about the bug, use the repo diff to explain the cause and the fix. ' +
      'If asked what is running, fetch the status URL.',
    pr: `${s.base} <- ${s.head}`,
    result: `${s.pass} passed, ${s.fail} bug${s.fail === 1 ? '' : 's'}${s.error ? `, ${s.error} error` : ''} in ${Math.round(s.durationMs / 1000)} s on ${s.runner}`,
    run: links(runId).board,
    bugs: bugs.map((r) => {
      const l = links(runId, r.id);
      return {
        test: r.test,
        device: r.viewport === 'mobile' ? 'iPhone 13' : 'desktop',
        expected: clip(r.expected, 300),
        saw: clip(r.saw, 300),
        secondOpinion: r.verify ? `${r.verify.agree ? 'Confirmed' : 'Disputed'} by ${r.verify.model} on Nosana: ${clip(r.verify.reason, 240)}` : undefined,
        screenshot: l.file('live.png'),
        video: l.file('video.webm') + (r.at ? `#t=${Math.max(0, Math.round(r.at / 1000) - 2)}` : ''),
        report: l.board,
      };
    }),
    passed: s.results.filter((r) => r.verdict === 'pass').map((r) => r.test),
    summary: clip(s.summary, 600),
    status: links(runId).status,
  });
}
