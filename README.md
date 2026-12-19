<p align="center">
  <img src="assets/mascot.svg" width="768" alt="A one-eyed yellow computer with a camera on its head clicks through a tiny kettle shop, types the coupon SAVE10, sees ten dollars come off instead of ten percent, and a bug crawls out. Then it says a quip in a speech bubble.">
</p>

<h1 align="center">Clickcrew</h1>

<p align="center"><b>AI testers click through your pull request on their own computers and send you the video.</b></p>

<p align="center">
  <a href="#"><img alt="Demo video: TODO" src="https://img.shields.io/badge/demo_video-TODO-1b2436?style=for-the-badge"></a>
  <a href="#"><img alt="Live board: TODO" src="https://img.shields.io/badge/live_board-TODO-22d3bb?style=for-the-badge"></a>
  <a href="https://www.daytona.io"><img alt="Runs on Daytona" src="https://img.shields.io/badge/runs_on-Daytona-ffcf3f?style=for-the-badge"></a>
</p>
<!-- TODO: replace both "#" links once the demo video and the public board exist -->

> “Works on my machine. I get my own machine.”

Unit tests check the code you thought to test. Nobody checks what a customer would actually see until a person clicks through the change. This project does that for every pull request. A planner reads the diff and the app's source, then writes four short test charters. Four AI testers each get their own computer: a fresh Daytona sandbox that clones the PR, starts the app and opens it in a real browser. They look at screenshots and click, scroll and type like a person. Every session is recorded. On a live board you watch all four screens, see each verdict as pass or "bug found", and the failing video opens at the moment it went wrong.

**Status:** working prototype, built at Daytona HackSprint Singapore (19 Dec 2026). On the [demo PR](https://github.com/Collaboration95/kettle-shop/pull/1), a full run on **Daytona** (4 sandboxes in parallel) finished in 107 s: two regression testers passed, and the SAVE10 bug was caught on both desktop and mobile (expected $54.00, saw $50.00). Clickcrew then [commented the verdicts on the PR](https://github.com/Collaboration95/kettle-shop/pull/1).

<!-- TODO: assets/demo.gif -->

## How it works

1. **A pull request comes in.** The demo is a small kettle shop ([Collaboration95/kettle-shop](https://github.com/Collaboration95/kettle-shop)). [Its PR](https://github.com/Collaboration95/kettle-shop/pull/1) adds a `SAVE10` coupon that is meant to take 10% off. The code takes $10 off instead.
2. **The planner writes charters.** [`plan.mjs`](plan.mjs) sends the diff and the app source at the PR head to Gemini. It returns four charters: about half test the change (one on a phone viewport) and the rest are regression checks of the core flow. Expected values come from what the PR *intends*, not from what the code happens to compute.
3. **Each tester gets its own computer.** One Daytona sandbox per charter, booted from a snapshot of the official Playwright image. The sandbox clones the PR head, starts the app on its own `localhost:3000` and runs the tester next to it. Testers share nothing, so they run in parallel and can't interfere with each other.
4. **Testers use the app like a person.** [`agent.mjs`](agent.mjs) takes a screenshot, asks a vision model what to do next (click, type, scroll or done), acts with Playwright and repeats, up to 14 steps. It records the whole session as video.
5. **You get videos and verdicts.** The board streams each tester's latest frame while it works. When a tester finishes it shows pass or "bug found", with what it expected and what it saw. The failing video jumps to the moment of failure.

## Architecture

```mermaid
flowchart LR
  PR["Pull request<br/>(base...head)"] --> P["Planner<br/>plan.mjs · Gemini"]
  P -->|4 charters| S["Board server<br/>server.mjs :4400"]
  S --> D1["Sandbox 1<br/>clone PR · app on :3000<br/>agent.mjs + Playwright"]
  S --> D2["Sandbox 2"]
  S --> D3["Sandbox 3"]
  S --> D4["Sandbox 4"]
  D1 & D2 & D3 & D4 -->|"screenshots ⇄ vision model<br/>(llm.mjs: Gemini or Qwen)"| M(("LLM"))
  D1 & D2 & D3 & D4 -->|"live.png · events · video.webm · result.json"| S
  S --> B["board.html<br/>live screens, verdicts, video at the failure"]
```

The runner is chosen with `RUNNER`: Daytona sandboxes for the real thing, a local Docker container per tester (`mcr.microsoft.com/playwright:v1.66.1-noble`) for offline development.

## Built with

| Sponsor | How we use it |
|---|---|
| **Daytona** | One sandbox per tester. Each clones the PR, runs the app on its own localhost and records a browser session. A prebuilt snapshot (`npm run setup:daytona`) keeps boot fast. |
| **Gemini** | The planner that turns a diff into charters, and the vision agent that decides each click from a screenshot. |
| **Qwen Cloud** | Swappable provider: `LLM_PROVIDER=qwen` sends the same planner and agent calls to Qwen's OpenAI-compatible endpoint. <!-- TODO verify end to end --> |
| **Nosana** | <!-- TODO --> |
| **Alook** | Results posted to your team's Alook room; trigger checks from chat. Set `ALOOK_WEBHOOK_URL` (the bot's inbound webhook) and each finished run posts its verdicts, bugs and video links. In the room, a coding agent running in this repo can run `npm run check -- --head feat/x`. |

## Quickstart

Requires Node.js 22+, git and Docker (or a Daytona key). The demo app ([kettle-shop](https://github.com/Collaboration95/kettle-shop)) lives next to this repo as `../kettle-shop` (override with `REPO_DIR`): `git clone https://github.com/Collaboration95/kettle-shop ../kettle-shop`.

```sh
npm i
export GEMINI_API_KEY=...

# the demo app: a kettle shop whose PR branch adds the SAVE10 coupon
cd ../kettle-shop && git checkout feat/save10-discount && npm start   # http://localhost:3000
```

In a second terminal, start the board and press **Run checks on this PR**:

```sh
# local: one Docker container per tester
npm run build:docker                    # one-time: builds the same image as the Daytona snapshot
npm run start:docker                    # http://localhost:4400
```

```sh
# Daytona: one sandbox per tester
export DAYTONA_API_KEY=...              # or put it in .env
npm run setup:daytona                   # one-time: builds the tester snapshot
npm run check:daytona                   # create, echo, upload, download, session, Gemini egress, delete: PASS/FAIL each
npm run start:daytona
```

The board compares `main...feat/save10-discount` by default. To test another branch, `POST /api/run` with `{"base": "...", "head": "..."}`. Headless (CI or a chat agent): `npm run check -- --head feat/x [--base main] [--runner docker|daytona|local] [--json]` prints one line per test and exits 1 if a bug was found.

Useful variables: `LLM_PROVIDER` (`gemini` or `qwen`, Qwen needs `DASHSCOPE_API_KEY`), `AGENT_MODEL`, `MAX_STEPS`, `APP_URL`, `PORT`, `ALOOK_WEBHOOK_URL`, `PUBLIC_URL` (board link used in posts).

<details>
<summary><strong>Repo map</strong></summary>

| Path | What's there |
|---|---|
| [`plan.mjs`](plan.mjs) | Planner: reads the diff and source at the PR head, returns four charters |
| [`agent.mjs`](agent.mjs) | One tester: screenshot → model → click/type/scroll, records `video.webm`, writes `result.json` |
| [`llm.mjs`](llm.mjs) | One model call with a swappable provider (`LLM_PROVIDER=gemini` or `qwen`) and a fallback model |
| [`server.mjs`](server.mjs) | Board server on :4400: starts runs, fans out testers, serves frames and videos |
| [`board.html`](board.html) | Live board: four screens, verdicts, expected vs saw, jump to the failure |
| [`sandbox/run-charter.mjs`](sandbox/run-charter.mjs) | One tester on its own computer, same 8 steps on every driver: create, upload, clone PR head, start app, run agent, stream frames, download, delete |
| [`sandbox/docker.mjs`](sandbox/docker.mjs) · [`sandbox/daytona.mjs`](sandbox/daytona.mjs) | The two drivers behind one interface (`RUNNER=docker` or `daytona`) |
| [`sandbox/image.mjs`](sandbox/image.mjs) | The single image definition both drivers boot from |
| [`run.mjs`](run.mjs) · [`cli.mjs`](cli.mjs) | One full check (plan → testers → summary), shared by the board and `npm run check` |
| [`alook.mjs`](alook.mjs) | Posts the finished run to an Alook room via `ALOOK_WEBHOOK_URL` (no-op if unset) |
| [`setup-daytona.mjs`](setup-daytona.mjs) | One-time: builds the Daytona snapshot from the Playwright image |
| [`check-daytona.mjs`](check-daytona.mjs) | `npm run check:daytona`: smoke test for the Daytona setup |
| [`assets/`](assets/) | README art: the animated mascot |
| [`tools/`](tools/) | [`mascot_banner.py`](tools/mascot_banner.py) draws `assets/mascot.svg`. Regenerate it with `python3 tools/mascot_banner.py assets/mascot.svg`; add a time `0..1` to get a static frame for checking. |

Runs are written to `runs/<timestamp>/<charter>/` (git-ignored).

</details>

---

Built in a day at Daytona HackSprint Singapore. The mascot is drawn in code and has a different quip every 10-second loop.
