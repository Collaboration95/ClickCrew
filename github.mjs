// Posts the finished run as a comment on the pull request, like a CI check would.
// Opt in with PR_COMMENT=1. Uses the `gh` CLI, finding the open PR whose head is the tested branch.
import { execFileSync } from 'node:child_process';

const ICON = { pass: '✅', fail: '🐞', error: '⚠️' };

export function prCommentBody(s) {
  const rows = s.results.map((r) => `| ${ICON[r.verdict] || '❔'} ${r.verdict} | ${r.test} | ${r.viewport || ''} | ${r.verdict === 'fail' ? `expected ${r.expected}; saw **${r.saw}**${r.at ? ` (at ${r.at})` : ''}${r.verify ? `<br>${r.verify.agree ? '✔ Confirmed' : '？ Disputed'} by ${r.verify.model} on Nosana: ${r.verify.reason}` : ''}` : ''} |`);
  return [
    `### Clickcrew: ${s.pass} pass, ${s.fail} bug${s.fail === 1 ? '' : 's'} found${s.error ? `, ${s.error} error` : ''}`,
    '',
    `${s.results.length} AI testers each got their own computer, clicked through this PR like a customer and recorded it.`,
    '',
    '| Result | Test | Device | What happened |',
    '|---|---|---|---|',
    ...rows,
    '',
    `[Open the board with the videos](${s.boardUrl}) · ${Math.round(s.durationMs / 1000)} s · runner: ${s.runner}`,
  ].join('\n');
}

export async function commentOnPr(summary, repoDir) {
  if (process.env.PR_COMMENT !== '1' || summary.status !== 'done') return false;
  try {
    const gh = (...a) => execFileSync('gh', a, { cwd: repoDir, encoding: 'utf8', timeout: 20000 });
    const pr = JSON.parse(gh('pr', 'list', '--head', summary.head, '--state', 'open', '--json', 'number', '--limit', '1'))[0];
    if (!pr) return false;
    gh('pr', 'comment', String(pr.number), '--body', prCommentBody(summary));
    console.log(`commented on PR #${pr.number}`);
    return true;
  } catch (e) {
    console.error('PR comment failed:', String(e).slice(0, 200));
    return false;
  }
}
