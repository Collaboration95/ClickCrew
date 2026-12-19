// Docker driver: each tester computer is a local container from the same image Daytona uses.
// Mirrors the Daytona driver call for call, so `RUNNER=docker` proves the exact sandbox path offline.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { IMAGE_NAME } from './image.mjs';

const run = promisify(execFile);
const docker = (args, opts = {}) => run('docker', args, { maxBuffer: 256 * 1024 * 1024, ...opts });
const sh = (name, cmd, opts) => docker(['exec', name, 'bash', '-lc', cmd], opts);

export const name = 'docker';

export async function create({ env = {}, labels = {} }) {
  const id = `tester-${labels.charter || 'x'}-${Math.random().toString(36).slice(2, 7)}`.slice(0, 60);
  const args = ['run', '-d', '--rm', '--name', id, '--ipc=host', '--add-host=host.docker.internal:host-gateway'];
  for (const [k, v] of Object.entries(env)) args.push('-e', `${k}=${v}`);
  for (const [k, v] of Object.entries(labels)) args.push('--label', `${k}=${v}`);
  await docker([...args, IMAGE_NAME, 'sleep', 'infinity']);
  return sandbox(id);
}

function sandbox(id) {
  return {
    id,
    // files: [{ source: localPath | Buffer, destination: absolutePathInSandbox }]
    async upload(files) {
      for (const { source, destination } of files) {
        let src = source;
        if (Buffer.isBuffer(source)) {
          src = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-')), path.basename(destination));
          fs.writeFileSync(src, source);
        }
        await sh(id, `mkdir -p ${JSON.stringify(path.dirname(destination))}`);
        await docker(['cp', src, `${id}:${destination}`]);
      }
    },
    async exec(cmd) {
      try {
        const { stdout, stderr } = await sh(id, cmd);
        return { exitCode: 0, output: stdout + stderr };
      } catch (e) {
        return { exitCode: e.code ?? 1, output: String(e.stdout || '') + String(e.stderr || '') };
      }
    },
    // Background process, like a Daytona session command with runAsync.
    async startBackground(session, cmd) {
      const log = `/tmp/bg-${session}`;
      await docker(['exec', '-d', id, 'bash', '-lc', `(${cmd}) > ${log}.log 2>&1; echo $? > ${log}.exit`]);
      return session;
    },
    async exitCode(session) {
      const r = await this.exec(`cat /tmp/bg-${session}.exit 2>/dev/null`);
      const n = parseInt(r.output, 10);
      return Number.isNaN(n) ? null : n;
    },
    async logs(session) {
      return (await this.exec(`tail -c 2000 /tmp/bg-${session}.log`)).output;
    },
    async download(file) {
      try {
        const { stdout } = await docker(['exec', id, 'cat', file], { encoding: 'buffer' });
        return stdout;
      } catch {
        return null;
      }
    },
    async delete() {
      await docker(['rm', '-f', id]).catch(() => {});
    },
  };
}
