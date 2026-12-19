// The one image every tester computer boots from. Daytona builds it as a snapshot
// (setup-daytona.mjs); the docker driver builds the same steps as a local image.
export const BASE_IMAGE = 'mcr.microsoft.com/playwright:v1.66.1-noble';
export const IMAGE_NAME = process.env.DAYTONA_SNAPSHOT || 'clickcrew-playwright';
export const HOME = '/home/daytona'; // Daytona's default user home; the docker image creates it too
export const BUILD_STEPS = [
  'apt-get update && apt-get install -y --no-install-recommends git curl && rm -rf /var/lib/apt/lists/*',
  `mkdir -p /app ${HOME}/out && cd /app && npm init -y >/dev/null && npm i playwright@1.66.1`,
  `chmod -R a+rwX /app ${HOME}`,
];
export const WORKDIR = '/app';

export const dockerfile = () =>
  [`FROM ${BASE_IMAGE}`, ...BUILD_STEPS.map((s) => `RUN ${s}`), `WORKDIR ${WORKDIR}`].join('\n') + '\n';
