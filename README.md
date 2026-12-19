<p align="center">
  <img src="assets/mascot.svg" width="768" alt="A one-eyed blue computer with a camera on its head clicks through a tiny kettle shop, types the coupon SAVE10, sees ten dollars come off instead of ten percent, and a bug crawls out. Then it says a quip in a speech bubble.">
</p>

# Clickcrew: AI testers that click through your pull request

**Daytona HackSprint Singapore · One pull request · Four computers · Four videos**

> Clickcrew gives every pull request a crew of AI testers, each on its own Daytona computer, that click through your change like a real customer. They send back a video of every bug, have it double-checked by an open model on Nosana, and post it to your team's Alook room to debug and fix, powered by Gemini and Qwen Cloud.

Unit tests check the code you thought to test. Nobody checks what a customer actually sees until someone clicks through the change. **Clickcrew gives every pull request a crew of AI testers, each on its own Daytona computer.** They read the diff, open the app, click, type and scroll like a person, and send you back a video of every session. When one finds a bug, the video starts at the moment it went wrong.

[**Demo PR with Clickcrew's verdicts ↗**](https://github.com/Collaboration95/kettle-shop/pull/1) · [**Demo app: kettle-shop ↗**](https://github.com/Collaboration95/kettle-shop) · [**Run locally ↓**](#run-locally)
<!-- TODO: add the live board and demo video links once they are public -->

![Clickcrew: four tester computers, one per Daytona sandbox](assets/hero.png)

## The problem

Most UI bugs aren't hidden in the code. They're on the screen, and nobody looked. Unit tests check what someone thought to test. Code review reads the diff, not the checkout page. Scripted end-to-end suites follow the same fixed paths and break whenever the UI changes. The only check that catches "the coupon takes $10 off instead of 10%" is a person clicking through the change like a customer. That's slow, so under deadline it gets skipped. With AI coding agents opening more pull requests than any team can click through, the gap keeps growing.

Clickcrew closes it on every PR. It plans tests from what the PR *intends*, runs them in parallel on isolated computers, and answers with evidence: what it expected, what it saw, and a video at the moment it broke. A second model double-checks every bug, so you don't wade through false alarms.

## How it works

1. **A pull request comes in.** The demo is a small kettle shop. [Its PR](https://github.com/Collaboration95/kettle-shop/pull/1) adds a `SAVE10` coupon that is meant to take 10% off. The code takes $10 off instead.
2. **A planner writes the test charters.** [`plan.mjs`](plan.mjs) gives Gemini the diff and the app's source at the PR head. It returns four charters: about half test the change (one on a phone), the rest check the core flow still works. Expected values come from what the PR *intends*, never from what the code happens to compute.
3. **Each tester gets its own computer.** One Daytona sandbox per charter, booted from a snapshot of the official Playwright image. It clones the PR head, starts the app on its own `localhost:3000` and runs the tester next to it. Nothing is shared, so all four run in parallel.
4. **Testers use the app like a person.** [`agent.mjs`](agent.mjs) takes a screenshot, asks a vision model what to do next, acts with Playwright and repeats. Every session is recorded.
5. **You get videos and verdicts.** The board shows each tester's verdict with what it expected and what it saw. Every reported bug gets a second opinion from an open model on Nosana, and the verdicts can be posted to the PR and to your team's Alook room.

**Status:** working end to end on Daytona. On the SAVE10 PR, four sandboxes in parallel finish in about a minute. The regression testers pass, and the bug is caught on both desktop and mobile (expected $54.00, saw $50.00). Clickcrew has also run on three more kettle-shop branches (`feat/free-shipping`, `feat/remove-from-cart`, `feat/cart-badge-items`).

![A Clickcrew session: the SAVE10 bug found, expected $54.00 vs saw $50.00, confirmed by a second model on Nosana, with the action trace](assets/screens/board.png)

![Focus view for one tester: the free-shipping bug at $50.00, expected vs saw, confirmed on Nosana, with the charter and each step](assets/screens/focus.png)

![Past sessions: every pull request checked, with passes, bugs, duration and where it ran](assets/screens/sessions.png)

## Inside the crew

```mermaid
flowchart LR
  PR["Pull request<br/>(base...head)"] --> P["Planner<br/>plan.mjs · Gemini"]
  P -->|4 charters| S["Server<br/>server.mjs :4400"]
  S --> D1["Daytona sandbox 1<br/>clone PR · app on :3000<br/>agent.mjs + Playwright"]
  S --> D2["Sandbox 2"]
  S --> D3["Sandbox 3"]
  S --> D4["Sandbox 4"]
  D1 & D2 & D3 & D4 -->|"screenshots ⇄ vision model"| M(("Gemini"))
  D1 & D2 & D3 & D4 -->|"frames · events · video · verdict"| S
  S -->|each bug| N["Second opinion<br/>open model on Nosana"]
  S --> B["Board · PR comment · Alook room"]
```

**Every tester follows the same eight steps.** [`sandbox/run-charter.mjs`](sandbox/run-charter.mjs) creates a sandbox, uploads the PR as a git bundle plus the agent, clones the PR head, starts the app, runs the agent as a background session, streams frames back, downloads the video and verdict, then deletes the sandbox. The same path runs on local Docker containers built from the same image, so it can be developed offline.

**Testers only see the screen.** The planner reads the code to decide what to test, but each tester works from screenshots alone, with no DOM access, and judges bugs only from what is visible, the way a customer would.

**Model calls respect the sandbox network.** Daytona's Tier 1 and 2 egress allowlist includes `*.googleapis.com`, so Gemini is called from inside each sandbox. Nosana is not on that list, so the second opinion runs on the host.

## Built with

| Sponsor | How Clickcrew uses it |
| --- | --- |
| **Daytona** | One sandbox per tester, booted from a prebuilt Playwright snapshot (`npm run setup:daytona`). Each clones the PR, runs the app on its own localhost and records a browser session. |
| **Gemini** | The planner that turns a diff into charters, and the vision agent that decides each click from a screenshot. |
| **Nosana** | A second opinion on every reported bug from an open model ([`nosana.mjs`](nosana.mjs), `qwen/qwen3.8-27b` by default) served on Nosana's GPU network. It sees the screenshot, the tester's claim and the diff, and confirms or disputes the bug. |
| **Qwen Cloud** | A drop-in model provider for both AI roles: `PLAN_PROVIDER=qwen` has `qwen4-max` plan the tests on the host, and `AGENT_PROVIDER=qwen` has `qwen3.7-plus` drive the browser from inside each sandbox (through `dashscope-intl.aliyuncs.com`, which Daytona's egress allowlist allows). If the Qwen key is missing or out of credit, the call falls back to Gemini and the board shows which model actually answered. `npm run check:qwen` verifies the key with one text call and one screenshot call. |
| **Alook** | Bug, debugging and fix in one place. Each finished run posts its verdicts, expected vs saw, video links and board link to the team's Alook room through a bot webhook (`ALOOK_WEBHOOK_URL`). The coding agent in that room runs in the app's repo, so the team can ask it right there why the bug happens, where in the diff it comes from and how to fix it, then ask follow-ups or have it push the fix. It can also start a fresh check from chat with `npm run check -- --head <branch>` to confirm the fix. |

![Clickcrew posting finished runs to an Alook room, and the room's agent explaining the free-shipping bug and how to fix it](assets/screens/alook.png)

## Run locally

Requires **Node.js 22+**, git, a `GEMINI_API_KEY`, and Docker or a Daytona key.

```sh
gh repo clone Collaboration95/clickcrew
gh repo clone Collaboration95/kettle-shop     # the demo app, next to clickcrew
cd clickcrew && npm i
export GEMINI_API_KEY=...
```

**With Docker** (one container per tester, same image as the Daytona snapshot):

```sh
npm run build:docker      # one-time
npm run start:docker      # http://localhost:4400
```

**With Daytona** (one sandbox per tester):

```sh
export DAYTONA_API_KEY=...   # or put it in .env
npm run setup:daytona        # one-time: builds the tester snapshot
npm run check:daytona        # create, echo, upload, download, session, egress, delete: PASS/FAIL each
npm run check:qwen           # optional: verify a Qwen Cloud key
npm run start:daytona
```

Open **http://localhost:4400**, go to **Sessions** and press **Run checks on this PR**. It compares `main...feat/save10-discount` by default.

**What's running?** `npm run status` (or `GET /api/status`) prints live runs with each tester's progress, then recent runs with every bug's report, screenshot and video link. The Alook room agent uses it to answer "is anything running?" or "what broke on the last run?". Use `?format=json` for JSON.

**Headless**, for CI or a chat agent: `npm run check -- --head feat/x [--base main] [--runner docker|daytona|local] [--json]` prints one line per test and exits 1 if a bug was found.

| Variable | What it does |
| --- | --- |
| `RUNNER` | `daytona`, `docker` or `local` |
| `NOSANA_API_KEY` | Turns on the second opinion for each bug |
| `PR_COMMENT=1` | Posts the verdicts as a comment on the PR (uses `gh`) |
| `ALOOK_WEBHOOK_URL` | Posts each run to an Alook room: a start line with the live board, then the verdict with per-bug screenshots, videos and report links |
| `PUBLIC_URL` | Public address of the server, so links and screenshots in Alook and PR comments open for everyone |
| `LLM_PROVIDER` · `PLAN_PROVIDER` · `AGENT_PROVIDER` | `gemini` (default) or `qwen` (needs `QWEN_API_KEY`), for all roles or one. See [`.env.example`](.env.example) |
| `REPO_DIR` | The app repo to test (default `../kettle-shop`) |

## Open source

Clickcrew is open source under the [MIT License](LICENSE). Use it, fork it, and point it at your own pull requests.

- **Bring your own app.** Set `REPO_DIR` to any web app repo whose `npm start` serves on `PORT` (3000 in the sandbox), and the testers will check its PRs.
- **Swap the parts.** Each piece is a small, plain Node module: the sandbox driver (Daytona or Docker), the model provider (Gemini or Qwen) and the second opinion (Nosana). Add a driver or a provider without touching the rest.
- **No lock-in.** Runs, videos and verdicts are plain files in `runs/`. The PR comment and the Alook post are optional extras.

Issues and pull requests are welcome.

<details>
<summary><strong>Repository guide</strong></summary>

| Path | What's there |
| --- | --- |
| [`plan.mjs`](plan.mjs) | Planner: reads the diff and the source at the PR head, returns four charters |
| [`agent.mjs`](agent.mjs) | One tester: screenshot → model → click, type or scroll; records `video.webm`, writes `result.json` |
| [`llm.mjs`](llm.mjs) | One model call with a swappable provider and a fallback model |
| [`sandbox/run-charter.mjs`](sandbox/run-charter.mjs) | The eight steps every tester follows, on any driver |
| [`sandbox/daytona.mjs`](sandbox/daytona.mjs) · [`sandbox/docker.mjs`](sandbox/docker.mjs) | The two drivers behind one sandbox interface |
| [`sandbox/image.mjs`](sandbox/image.mjs) | The single image definition both drivers boot from |
| [`run.mjs`](run.mjs) · [`cli.mjs`](cli.mjs) | One full check (plan → testers → summary), shared by the server and `npm run check` |
| [`server.mjs`](server.mjs) | Server on :4400: landing page, sessions, live board, frames and videos |
| [`site/`](site/) · [`sessions.html`](sessions.html) · [`board.html`](board.html) | Landing page, past sessions, and the board for one run |
| [`nosana.mjs`](nosana.mjs) | Second opinion on each bug from an open model on Nosana |
| [`github.mjs`](github.mjs) · [`alook.mjs`](alook.mjs) | Post verdicts to the PR and to an Alook room |
| [`setup-daytona.mjs`](setup-daytona.mjs) · [`check-daytona.mjs`](check-daytona.mjs) | Build the Daytona snapshot; smoke-test the Daytona setup |
| [`assets/`](assets/) · [`tools/`](tools/) | README art. [`tools/mascot_banner.py`](tools/mascot_banner.py) draws the animated mascot |

Runs are saved to `runs/<timestamp>/<charter>/` (git-ignored).

</details>

---

Built in a day at Daytona HackSprint Singapore. MIT licensed. The mascot is drawn in code and has a different quip every 10-second loop.
