# AGENTS.md

Guidance for AI coding agents and other automated tools working in this repository (Claude Code, Codex, Copilot, Cursor and similar). `CLAUDE.md` imports this file, so this is the single source; edit it here.

## What this repo is

TradingAgents: a multi-agent LLM trading-analysis framework (fork of Tauric Research's project), run as a Docker Compose stack of small Node services. Output is **paper analysis only** (BUY/HOLD/SELL calls, trigger levels), never real orders. A nightly pipeline analyzes a watchlist and renders an HTML brief.

## Layout

- `services/trading-agents/` — the core (TypeScript, Vite/vite-node, LangGraph). Everything else feeds it.
- `services/{yahoo-finance,news-aggregator,government-data,social-sentiment}-service/` — data microservices the core calls over HTTP (mostly plain JS/Express; `government-data` is TS).
- `services/web-api` (Express/TS) + `services/web-frontend` (React/Vite/Tailwind) — optional web UI.
- `tools/` — PowerShell/Python operational scripts (nightly brief, eval, ledger scoring, secrets, compose wrapper). `scripts/` is dependency-automation tooling.
- `docker-compose.yml` — all services, published on this computer only. Hosts and ports come from `docker/secrets/endpoints.env` (template: `tools/endpoints.env.example`).

There is no root `package.json`: each service has its own `package.json`, `node_modules` and `eslint.config.js`. Run npm commands from inside the service directory.

## Commands

Run from `services/trading-agents/` unless noted.

```bash
npm run build            # vite build -> dist/ (the CLI and the container run dist/, not src/)
npm run type-check       # tsc --noEmit
npm run lint             # eslint .   (lint:fix to autofix)
npm run quality          # type-check + lint + prettier check
npm test                 # = test:workflow, vite-node scripts/run-workflow-tests.ts
npm run test:performance # jest (ts-jest ESM), perf tests only
npx vite-node tests/workflow/basic-config.test.ts   # run ONE test file
npm run cli:dev -- analyze NVDA 2026-11-17          # run CLI from source, no build
node cli.js analyze NVDA 2026-11-17                 # run CLI from built dist/
```

- `test` is not a jest run: `scripts/run-workflow-tests.ts` imports a hard-coded list of `tests/workflow/*.test.ts` files and exits 0 unless one is critical. A new workflow test must be added to that list. Many files under `tests/` are standalone vite-node scripts, not picked up by any runner; jest only matches `*.test.ts`/`*.spec.ts` (`jest.config.json`).
- Other services: `news-aggregator` uses jest (`npm test`, `npm run test:unit`); `government-data` uses vitest (`npm run test:unit`, `type-check`); `social-sentiment` uses `node --test`; `yahoo-finance` uses `node --test` (its cache only).
- Compose must go through `tools/compose.ps1` (loads credentials from `docker/secrets/*.txt` into env): `.\tools\compose.ps1 up -d`, `.\tools\compose.ps1 ps`. Plain `docker compose` lacks the Neo4j/Postgres credentials.
- Shell is PowerShell on Windows; most `tools/*.ps1` are PowerShell-only.

The web app, paper portfolios, scheduling, ledger and backups are documented in `docs/PORTFOLIO-APP.md`.

### Nightly pipeline / evaluation

```powershell
.\tools\nightly-brief.ps1 -Tickers NVDA,KO -BrandTickers @()   # analyze -> logs/nightly/<date>/brief-data.json + brief page
.\tools\eval-decisions.ps1 -Tickers NVDA -Repeats 3            # decision-stability spread (logs/eval/<stamp>/)
.\tools\score-ledger.ps1 -MinDays 5                            # forward returns of past calls in data/ledger/decisions.jsonl
.\tools\replay-pm.ps1 -Profiles a,b,c -Cases 100            # would a second opinion help the Portfolio Manager? (logs/replay/<stamp>/)
```

`nightly-brief.ps1` runs `node cli.js analyze <ticker> <date>` inside the `trading-agents` container once per ticker (~2.5 min each on local models), parses the Portfolio Manager JSON from the log, enriches with yahoo-finance data, appends to the decision ledger, then calls `tools/build-brief-page.py`. `-ReuseEvalDir` rebuilds from earlier logs without re-running models. The viewer (`tools/brief-viewer.html`) is copied once to `logs/nightly/latest.html`; each night only adds `brief-data.js` and `nights.js` (data as `.js` so the page works from `file://`).

Models are chosen by profile: a "fast" model for analysts/debate/risk, a "decision" model for Research Manager, Trader, Portfolio Manager and Professor, and optionally `agents` with a model for any single agent. They go in the gitignored `docker/secrets/model-profiles.json` (example: `tools/model-profiles.example.json`). Never write a model in scripts or code, not even as a fallback: a missing model must stop with an error.

`ANALYSIS_ADJUSTMENTS` (comma list `indicators,entrycheck,flat,noise,sharedprefix` or `all`) toggles prompt/analysis variants via `adjustmentOn()` in `src/agents/base/evidence.ts`, so each can be A/B measured (`tools/trace-stance.py`) before becoming default. `neutral` (even-handed entry wording), `noconsensus` (hides Finnhub/Alpha Vantage analyst-opinion lines from the Fundamentals analyst) and `cooloff` (a COOL-OFF CHECK computed in code: no buy at today's price after a 5-session run of more than 2 points over SPY in the top quarter of the 1-year range) are still being measured, so `all` leaves them out; add them by name (`all,neutral`, `all,noconsensus`, `all,cooloff`). `coldanalysts` (the four analysts at temperature 0) and `levels` are measured the same way. `sharedprefix`, part of `all`, puts the text several stages receive first and the role after it, so the provider can bill it as cached input. The container's own setting is fixed at creation (`-ModelProfile` / nightly script recreate it); `eval-decisions.ps1 -Adjustments` sets it on each run instead, so an A/B arm never recreates the container. While `cooloff` is measured, `nightly-run.ps1` (step 3e) re-runs the night's tickers as two arms, `all` and `all,cooloff`, both without social data, into `logs/eval/<stamp>-<arm>-<date>`; `python tools/score-arms.py --since 2026-12-22` scores them (`--pit` for point-in-time backfills labelled `pit-<arm>-<date>`; `--since` leaves out runs from before the rule began to reach only the prompts of HOT stocks). The `control` arm is also the night's second opinion: `python tools/score-repeats.py --since 2026-12-22` scores the act-now calls it repeated against those it did not, so keep that arm when `cooloff` is decided.

Stage-frozen replays (`tools/replay-stages.ps1`, scored by `python tools/score-replay.py <folder>`) run the pipeline again from one stage on (`node cli.js replay-stage`) with every earlier stage's output kept as it was, so repeats show only the noise of the stages that ran again and two arms differ only through the setting they change. States come from `tools/archive-states.py` (archived nights) or from eval runs, which save `<ticker>-<n>.state.json` beside each log (`SAVE_STATE_FILE`). A replay from the Trader takes about a third of a full run.

Every model call is recorded (`src/observability/llm-usage.ts`): replay result lines carry the run's calls, tokens and time, the replayed texts go to `<arm>.texts.jsonl` beside them, and `eval-decisions.ps1` saves `<ticker>-<n>.usage.jsonl` per run and writes each `runs.csv` row as the run ends (`python tools/eval-spend.py <folder>` sums them by stage, with the share of input the provider reused). Batches stop after failed runs in a row (a spent model allowance) and continue with `-Resume <folder>` (eval) or `-Resume` (replays). `-NoReview` skips the Professor and its slides (`EDUCATIONAL_REVIEW=off`), about a quarter of a run's tokens and over half its calls; use it for any run that is only scored.

`POINT_IN_TIME=1` replays a past date with only what was known then: news, social posts and vendor fundamentals (which can only be fetched as they are today) are withheld, prices, SEC filings and macro are read as of the date, and the Professor is skipped. Pass it to one run with `docker exec -e POINT_IN_TIME=1`. Keep replay results apart from the ledger: it is a cut-down pipeline, and the model may remember what followed.

Tests never spend a metered vendor's allowance (NewsAPI, Brave, Tavily, Finnhub, Alpha Vantage, Tiingo, Marketstack). Only runs with `SOCIAL_DATA=live` may call them; every other run reads answers saved the same day (news in `logs/provider-cache/news`, shared by the analysis and the stock page) and goes without when there are none. The provider named `google-news` is a NewsAPI search on the same key.

Tests never call SentiSense: its free plan allows 1,000 requests a month and one stock costs three. Its answers are saved for three days in `logs/provider-cache/sentisense` and serve for up to two weeks when it does not answer. Analyses leave social data out unless `SOCIAL_DATA=live` is set, which only the nightly run and the portfolio worker do (`-LiveSocial`). Do not set it for tests, evaluations or runs by hand, and do not call the social service's `/api/sentisense` route or a SentiSense connector to check something.

Tests never call AssetFeed either: its free key has 100 credits a month and a stock costs two or three. Its answers are saved for a day in `logs/provider-cache/assetfeed`, a refused key is left alone for a while, and the requests made this month are counted so the allowance cannot be spent by accident. The social service's `/api/assetfeed/:symbol` route spends those credits, so it asks the caller for the internal service key in the `x-api-key` header and only looks up a plain ticker. Do not call that route to check something, and keep the AssetFeed key server-side: it stays in `docker/secrets/assetfeed_api_key.txt`, which is mounted into the social service alone, because the vendor's API answers with a wide-open CORS policy and no HSTS, and its documentation page loads third-party scripts.

## Web app and portfolio service

`services/web-frontend` (React 19, Vite, Tailwind 4, vitest, no testing-library) and `services/portfolio-service` (Express/TS, Postgres schema `portfolio`). Details: `docs/PORTFOLIO-APP.md`.

```bash
cd services/web-frontend && npm ci && npm test && npx tsc --noEmit -p . && npm run lint
cd services/portfolio-service && npm test && npx tsc --noEmit -p .
python -m unittest tools/test_archive_run.py        # run-archive step
```

- Rebuild the served app after frontend changes: `.\tools\compose.ps1 up -d --build web-frontend` (it opens at `PUBLIC_HOST`:`FRONTEND_PORT`).
- There is no component-test library: keep logic in pure modules (`headerFit.ts`, `modePages.ts`, `analysisStages.ts`) and test those.
- The Learning/Detailed switch only shows on pages listed in `src/components/learn/modePages.ts`; a guard test fails if a page reacts to the switch without being listed.
- Tables must not scroll sideways for a little missing room: hide low-priority columns with container queries (`@container`, `@4xl:table-cell`); note the app root font is 13px, so `rem`-based container breakpoints are smaller than the Tailwind defaults.
- The decision ledger and run archive (`data/ledger/`) are append-only; never rewrite history or delete runs.
- Pre-commit hook (`scripts/hooks/pre-commit.ps1`, installed by `scripts/setup-hooks.ps1`) scans for secrets and runs a per-service lint ratchet: errors block, and a file's warning count may not rise versus `HEAD`. It also runs `tools/privacy_check.py` (private values, magic strings, collected data), as do the commit-msg and pre-push hooks. Run it with `--text FILE` on PR or issue text before posting. Tests: `python -m unittest tools/test_privacy_check.py`.

## Public repository: no secrets

This repo is public. Never write a real key, token, password, hostname, IP, port or personal path into code, docs, tests, commit messages, PR text or issues; use placeholders. Never commit `docker/secrets/*`, `.env*` (except `*.example`), `.mcp.json` or anything in `.claude/` except `.claude/skills/`. Do not ask the user to paste a secret.

Hosts, ports and URLs are treated like secrets, this computer's own name and loopback addresses included. They live only in the gitignored `docker/secrets/endpoints.env`, which `tools/compose.ps1` loads; code reads them with `requiredEnv()` (TypeScript), `Get-Endpoint` (PowerShell), `endpoint()` (Python) or `tools/endpoints.sh`. There are no fallbacks: a missing value stops with an error that names the setting. Add a new one to `tools/endpoints.env.example` with a placeholder. In docs write `<host>` and `<port>`; in tests use made-up `.test` hosts or the port the test server was given. The privacy check blocks the rest.

The same goes for collected data: nothing the app fetches, computes or records (prices, news, odds, analyses, decisions, portfolios, run reports, screenshots of the running app) is committed. It lives in Postgres and in the gitignored `data/`, `logs/`, `results/` and `exports/`; a new writer must use one of those. Test fixtures are hand-written, never copied from a real run. Nor are the models an installation runs: keep their names out of committed files, docs, branch names, commit messages and PR text. The only data files in the repo are seed inputs: `tools/watchlist.example.json` (the live list is `data/watchlist/watchlist.json`, made from it on first use) and the two `universe.json` stock lists.

## Working notes for automated tools

- Windows host: use PowerShell for `tools/*.ps1`. Native stderr under `$ErrorActionPreference = 'Stop'` throws, `-File` flattens `string[]` parameters into one string (use `-Command` with a real array), and Python edits are easier through a here-string piped to `python -` than through bash heredocs.
- Only commit or push when the user asks. Commit messages end with the attribution lines your harness specifies.
- Prefer small, test-first changes; run the service's type check, lint and tests before saying work is done.

## Architecture (core service)

Pipeline per ticker, orchestrated in `src/graph/enhanced-trading-graph.ts` (`EnhancedTradingAgentsGraph.analyzeAndDecide`, with LangGraph and traditional execution modes; helpers in `src/graph/services/`):

1. Analysts (market, social, news, fundamentals) — grounded in data fetched up front; `src/agents/base/evidence.ts` holds the data-quality guard (`assessDataQuality`) that forces HOLD instead of letting the LLM invent on missing data, plus the adjustment prompts.
2. Bull/Bear researchers → Research Manager.
3. Trader, then the risk team (risky/safe/neutral) → Portfolio Manager, whose structured JSON decision is parsed by `src/agents/base/decision-parser.ts` (`parseDecision`). The nightly scripts depend on that JSON shape and on `action_now`/trigger fields — change both together.

Data flow: `src/dataflows/` (cached/pooled wrappers, `unified-market-data.ts`, `service-digests.ts`) and `src/clients/` call the sibling microservices; news providers are merged into one digest by `news-aggregator-service`, with SentiSense primary and Reddit fallback for social. Memory is Zep Graphiti on Neo4j, reached only through the TS client bridge (`zep-graphiti-memory-provider-client.ts` → `graphiti_ts_bridge.py`), never raw HTTP to the Graphiti API. Other modules: `src/portfolio/` (position sizing, MPT; being extended on this `portfolio-service` branch), `src/strategies/`, `src/backtesting/`, `src/learning/`, `src/resilience/` (circuit breakers), `src/observability/` (Winston logger via `createLogger`).

## Conventions

- Imports are extensionless TS (Vite resolution); tests import from `src/`, never `dist/`.
- No `console.*` in production code (CLI user output excepted) — use `createLogger(context, component)`.
- Never commit real IPs, hostnames, keys, client IDs or model endpoints; use `.env.local` (gitignored), `docker/secrets/`, and placeholders in docs/tests. Secrets flow: root `.env.local` → `tools/migrate-secrets.ps1` → `docker/secrets/*.txt` (containers) or `services/trading-agents/.env.local` (local).
- Don't create summary/status documents unless asked (`.github/copilot-instructions.md`). That file is long and partly stale (mentions a `js/` dir and roadmap that don't exist); trust the code over it.
