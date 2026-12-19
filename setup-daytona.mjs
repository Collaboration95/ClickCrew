// One-time: build the Daytona snapshot every tester boots from
// (official Playwright image + the playwright npm package in /app).
// Usage: node --env-file=.env setup-daytona.mjs
import { Daytona } from '@daytona/sdk';
import v0 from '@daytona/sdk/v0';
import { BASE_IMAGE, BUILD_STEPS, WORKDIR, IMAGE_NAME as NAME } from './sandbox/image.mjs';
const { Image } = v0;

const dt = new Daytona().v0;

const existing = await dt.snapshot.get(NAME).catch(() => null);
if (existing && existing.state === 'active') {
  console.log(`snapshot ${NAME} already active`);
  process.exit(0);
}
if (existing) await dt.snapshot.delete(existing).catch(() => {});

// Same steps as the local docker image (sandbox/image.mjs), so docker runs prove this path.
const image = Image.base(BASE_IMAGE).runCommands(...BUILD_STEPS).workdir(WORKDIR);

const t = Date.now();
await dt.snapshot.create(
  { name: NAME, image, resources: { cpu: 2, memory: 2, disk: 6 } },
  { onLogs: (l) => process.stdout.write(l.endsWith('\n') ? l : l + '\n'), timeout: 900 },
);
console.log(`snapshot ${NAME} ready in ${((Date.now() - t) / 1000).toFixed(0)}s`);
