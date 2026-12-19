// What is Clickcrew doing? Usage: npm run status  (asks the running server; PORT or CLICKCREW_URL to point elsewhere)
const base = process.env.CLICKCREW_URL || `http://localhost:${process.env.PORT || 4400}`;
try {
  process.stdout.write(await (await fetch(`${base}/api/status`, { signal: AbortSignal.timeout(5000) })).text());
} catch {
  console.log(`Clickcrew server is not reachable at ${base}. Start it with npm run start:daytona (or start:docker).`);
  process.exit(1);
}
