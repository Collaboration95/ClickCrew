// Daytona driver: each tester computer is a Daytona sandbox booted from the snapshot
// built by setup-daytona.mjs (same image as the docker driver; see image.mjs).
// Calls checked against @daytona/sdk 2.17 (v0 namespace) type definitions:
//   create(params, {timeout: seconds}); autoStopInterval in minutes
//   fs.uploadFiles([{source: path|Buffer, destination}]); fs.downloadFile(path) -> Buffer
//   process.executeCommand(cmd, cwd, env, timeoutSeconds) -> {exitCode, result}; server default timeout is 10 s
//   process.createSession(id); executeSessionCommand(id, {command, runAsync}) -> {cmdId}
//   process.getSessionCommand(id, cmdId) -> {exitCode?} (undefined while running); getSessionCommandLogs -> {output, stdout, stderr}
// Reads DAYTONA_API_KEY (and optional DAYTONA_TARGET) from the environment.
// Egress on Tier 1/2 is allowlisted: dashscope*.aliyuncs.com is allowed (Qwen works from inside),
// qwencloudapi.com and Nosana are NOT — see sandbox/run-charter.mjs.
import { Daytona } from '@daytona/sdk';
import { IMAGE_NAME } from './image.mjs';

export const name = 'daytona';
let client; // lazy: touching .v0 without a key throws
export const dt = () => (client ??= new Daytona().v0);

export async function create({ env = {}, labels = {} }) {
  const sb = await dt().create(
    { snapshot: IMAGE_NAME, envVars: env, labels, autoStopInterval: 15, ephemeral: true },
    { timeout: 180 },
  );
  return wrap(sb);
}

export function wrap(sb) {
  const cmds = new Map(); // session -> cmdId
  return {
    id: sb.id,
    raw: sb,
    upload: (files) => sb.fs.uploadFiles(files),
    async exec(cmd, timeoutSec = 120) {
      const r = await sb.process.executeCommand(cmd, undefined, undefined, timeoutSec);
      return { exitCode: r.exitCode, output: r.result ?? '' };
    },
    async startBackground(session, cmd) {
      await sb.process.createSession(session);
      const { cmdId } = await sb.process.executeSessionCommand(session, { command: cmd, runAsync: true });
      cmds.set(session, cmdId);
      return session;
    },
    async exitCode(session) {
      const c = await sb.process.getSessionCommand(session, cmds.get(session));
      return c.exitCode === undefined || c.exitCode === null ? null : c.exitCode;
    },
    async logs(session) {
      const l = await sb.process.getSessionCommandLogs(session, cmds.get(session)).catch(() => ({}));
      return String(l.output || l.stderr || l.stdout || '');
    },
    async download(file) {
      try { return await sb.fs.downloadFile(file); } catch { return null; }
    },
    delete: () => dt().delete(sb),
  };
}
