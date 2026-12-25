# Paper-trading portfolio assistant

A local web app on top of the TradingAgents pipeline. Every night it analyses a watchlist (plus a few screen and news
picks), shows the calls with their reasoning, and lets you record picks in paper portfolios that are scored against SPY.
**Paper analysis only: nothing here places real orders and nothing is investment advice.**

## What runs where

Everything is published on this computer only; nothing is reachable from other machines. Hosts and ports are your own settings in
`docker/secrets/endpoints.env`.

| Service | Port setting | Job |
|---|---|---|
| web-frontend (nginx) | `FRONTEND_PORT` | The app (React + Vite build) |
| web-api | `WEB_API_PORT` | Backend for the app |
| yahoo-finance-service | `YAHOO_FINANCE_PORT` | Prices, trends, valuation |
| news-aggregator-service | `NEWS_PORT` | News |
| government-data-service | `GOVERNMENT_DATA_PORT` | BLS / Federal Reserve macro data |
| social-sentiment-service | `SOCIAL_PORT` | Reddit sentiment (optional) |
| portfolio-service | `PORTFOLIO_PORT` | Picks, orders, positions, results (Postgres schema `portfolio`) |
| trading-agents | (container, no port) | The LangGraph analysis pipeline, driven by the scripts in `tools/` |
| postgres / redis / neo4j | `POSTGRES_PORT`, `REDIS_PORT`, `NEO4J_HTTP_PORT`, `NEO4J_BOLT_PORT` | Storage |

The agent pipeline is reached only through scripts on the host (`tools/analyze-ticker.ps1`, `tools/portfolio-worker.ps1`,
`tools/nightly-run.ps1`), never from inside the portfolio-service container.

## First run

1. Copy `tools/endpoints.env.example` to `docker/secrets/endpoints.env` and fill in your hosts and ports. Create the secret files
   (see [Secrets](#secrets)), then start the stack:
   ```powershell
   .\tools\compose.ps1 up -d --build
   .\tools\compose.ps1 ps          # everything should be healthy
   ```
2. Open the app at your `PUBLIC_HOST` and `FRONTEND_PORT`. The pages stay empty until the first nightly run (or an on-demand analysis).
3. Analyse one stock to see the whole loop. Ask for it from the Picks page, or from a shell:
   ```powershell
   .\tools\analyze-ticker.ps1 -Ticker KO -OutFile $env:TEMP\ko.json
   ```
   A single stock takes a few minutes on local models.
4. Run the whole nightly job by hand (it skips US market holidays unless `-Force`):
   ```powershell
   .\tools\nightly-run.ps1
   ```

## Scheduling

- **Nightly run:** point Windows Task Scheduler at `tools\nightly-run.ps1`, weekdays after the US close. It starts what it
  needs, runs `tools\nightly-brief.ps1`, checks the result and writes `logs\nightly\<date>\status.txt`.
- **Analysis worker:** `.\tools\register-portfolio-worker.ps1` registers a hidden task that runs every 10 minutes
  and works through requests queued from the Picks page (and the nightly rules: stop or target hit, big move, stale
  position). It exits at once when the queue is empty. `-Remove` unregisters it.

## Pages

Today (tonight's calls), Picks (the night's calls from the watchlist, a rule-based screen and the news; recording a pick
buys paper shares or places an order that waits for its trigger), Portfolios, Stocks (watchlist plus an "Analysed on
demand" section with an add-to-watchlist button), Results by source, Weekly review, Scorecard, Platform, Glossary,
Dashboard, Analysis, Backtesting and History (every night's calls, searchable).

**Learning / Detailed switch.** Learning keeps explanations visible and folds detail; Detailed opens every fold. The
switch only appears on pages that react to it. `src/components/learn/modePages.ts` lists them and a test fails if a page
reacts to the switch without being listed.

**Responsive layout.** The header measures its own width and folds the switch and Layouts picker into one Menu button
when they do not fit; below 1024px the Menu also carries the page links. Phones also get a bottom tab bar. Wide tables
hide their least important columns instead of scrolling sideways.

## Models

Models are chosen by profile: a "fast" model for analysts, debate, risk and slide scenes, and a "decision" model for the
Research Manager, Trader, Portfolio Manager and Professor. Any agent can have a model of its own.

No model is built in. Copy `tools/model-profiles.example.json` to `docker/secrets/model-profiles.json` (gitignored) and fill
in the models you want to run, never in scripts, code or docs. The stack does not start while one is missing or still says
`<model>`. A short version:

```json
{
  "default": "mine",
  "profiles": {
    "mine": {
      "fast": "<model>",
      "decision": "<model>",
      "agents": { "news_analyst": "<model>", "trader": "<model>" },
      "memory": "<model>",
      "embedding": "<model>"
    }
  }
}
```

`agents` is optional; agents you leave out use `fast` or `decision`. The names are `market_analyst`, `social_analyst`,
`news_analyst`, `fundamentals_analyst`, `bull_researcher`, `bear_researcher`, `research_manager`, `trader`, `risky_analyst`,
`safe_analyst`, `neutral_analyst`, `portfolio_manager`, `professor` and `professor_illustrator`.

`memory` and `embedding` are the memory graph's own models, and required like `fast` and `decision`. After changing either,
run `tools/setup-ollama-models.ps1`. A new embedding model cannot read vectors stored with the old one.

`tools/compose.ps1` turns the file into the `<AGENT>_LLM_MODEL` settings the services read, so there is nothing to set twice.
The nightly run applies a change by itself; otherwise run `.\tools\compose.ps1 up -d`. The ledger records each agent's model.

Local models need a server (Ollama or LM Studio); raise `LLM_TIMEOUT_MS` for slow ones.

## Data and backups

- `data/ledger/decisions.jsonl` and `history.jsonl` are the append-only record of every call.
- `data/ledger/runs/<date>/<run_id>/` holds the full per-run archive (about 1 MB a night).
- All of `data/ledger/` is gitignored (it is your personal trading record), so back it up:
  `.\tools\backup-ledger-runs.ps1` copies the runs and the two ledger files to a second disk without ever deleting. The default
  destination is a sibling folder `my-Trading-Agents-ledger-backup` next to the repo; set another with `-Destination <path>`
  or the `TA_BACKUP_DIR` environment variable (ideally a different disk).
- `.\tools\score-ledger.ps1` scores past calls against what the price did next (needs a few weeks of nights).
- **Chance of beating SPY** is measured, not asked of a model (`services/portfolio-service/src/domain/chance.ts`). Each night
  `POST /api/portfolio/jobs/chances` stores daily prices since 2023 in the `bars` table and saves a chance for every call in
  `call_chances`: it starts at 50% and moves slowly with how past calls of the same kind did over 5 trading days. Saved
  chances are never changed; `GET /api/portfolio/chances/grade` compares them with what happened and with always saying 50%.
  A chance based on price setups is saved and graded beside it, but is not used until it beats 50% on new nights.
- **Evidence agreement** is the Portfolio Manager's own "confidence" number. It is not the odds of being right.
- `data/watchlist/watchlist.json` is your stock list, also gitignored. `compose.ps1` or the nightly run starts it from
  `tools/watchlist.example.json` when there is none, and the backup above keeps a dated copy of each version in its
  `watchlist` folder. The nightly status says so for as long as it is still the untouched starter list.
  - Updating an install from before December 2026: the list used to be `tools/watchlist.json`, and pulling deletes that
    file. The next `compose.ps1 up` or nightly run puts the last version you had checked out in the new place. Copy the
    file there yourself before pulling if you have changes you never committed.
- `logs/` is gitignored.
- The ledger files were tracked in earlier commits, so those calls remain in git history. New entries stay local.

## Data sources, terms and privacy

- **Provider terms.** Prices come from Yahoo Finance through an unofficial route, plus BLS and Federal Reserve data, news
  feeds and optional Reddit sentiment. This suits personal use; you are responsible for each provider's terms and rate
  limits when you run it.
- **Logos.** Your browser fetches company logos from Simple Icons and DuckDuckGo favicons, which tells those sites which
  tickers you view. Build the frontend with `VITE_REMOTE_LOGOS=off` to show lettered badges and make no third-party requests.
- **Nothing leaves your machine otherwise** except the calls to the LLM provider and data sources you configure.

## Secrets

Secrets live in `docker/secrets/`, one value per file (for example `postgres_password.txt`, `openai_api_key.txt`).
The directory is gitignored apart from its `.gitignore`. `tools\compose.ps1` reads the files and passes them to
Compose, so nothing sensitive goes in a `.env` file or on a command line. See `tools/secrets-setup.md` for the file list.

This is a public repository:
- Create the files in an editor. Never paste a key into an issue, PR, chat or commit message.
- Never commit anything from `docker/secrets/`, `.env*` (except the `*.example` templates), `.mcp.json` or anything in `.claude/` except `.claude/skills/`.
- The git hooks check every commit and push for keys, private values and collected data; install them (`.\scripts\setup-hooks.ps1`, see [Git hooks](GIT-HOOKS.md)) and do not bypass them.
- portfolio-service has no authentication because it listens on this computer only. Add auth before exposing it anywhere else.

## Development

```powershell
cd services\web-frontend
npm ci
npm test                      # vitest
npx tsc --noEmit -p .         # type check
npm run lint
npm run dev                   # Vite on FRONTEND_DEV_PORT
```

Vite proxies `/api/portfolio` to portfolio-service (`PORTFOLIO_URL`) and `/api` to web-api (`WEB_API_URL`); the dev Compose
override sets both. Outside Compose, set them and `FRONTEND_DEV_PORT` yourself first.

portfolio-service and the other services each have `npm test` and `npx tsc --noEmit -p .`. Logic that needs
testing lives in pure modules (for example `headerFit.ts`, `modePages.ts`, `analysisStages.ts`) so it can be tested
without a browser. The Python archive step has its own tests: `python -m unittest tools/test_archive_run.py`.

## Where each automatic portfolio's stocks come from

| Portfolio | Stocks it considers | Exits |
|---|---|---|
| System picks (shadow) | Tonight's picks: the watchlist, the rule-based screen (`SCREEN_PICKS`, default 4) and news (`NEWS_PICKS`, default 3) | The exit rules |
| Follows every call (baseline) | The same picks | Each buy and sell call, no stops |
| Random picks (control) | A random draw from the universe plus the watchlist, as many as the system picked that night (at least 5) | A fixed 10-trading-day hold, no stops |

The universe is `tools/universe.json`: the S&P 500 plus the S&P MidCap 400, about 900 stocks. The screen and the random control both use it, so they choose from one pool. News matching still uses the hand-tuned list in `services/portfolio-service/src/sources/universe.json` (company names in headlines need care), so news picks are always large companies. To change the pool, edit the watchlist (`data/watchlist/watchlist.json`), rebuild the universe with `.\tools\refresh-universe.ps1`, or change the screen rules in `sources/screen.ts`. Changing the pool changes what the control is compared against, so the comparison is only meaningful from the date of the change.

## How a call is sized

After a BUY or SELL is decided, the run log, the CLI's report and the nightly brief give its size for one paper portfolio. `POSITION_SIZING_PORTFOLIO` picks it: a kind (`shadow`, the default; `owner`, `baseline`, `random`) or a portfolio number. The size never changes the decision and places no order.

- **BUY:** the portfolio's fixed dollars per position at the latest close, held back by its cash, its limits per stock and sector, its number of positions, and a 15% yearly volatility limit. Volatility is measured from a year of daily closes of everything it holds. The shadow portfolio never adds to a stock it already holds; a BUY on an open short covers it.
- **SELL:** what `action_now` says. `exit` (or no action) sells the shares held, `reduce` trims (the baseline's follow size, or the whole position elsewhere), and `enter_now` opens a short, sized like a BUY measured as a negative weight. The shadow and owner portfolios close a held long instead of flipping to a short.
- **Not sized:** when the portfolio service or a price is missing, or the call is more than five days old (the portfolio is today's, so a long weekend is the limit). The log gives the reason.

## Things to notice (regulatory flags and badges)

Some events matter to an investor but never show up in a price chart. The system checks public sources for each company and turns what it finds into flags. Every flag carries a plain-English "Why it matters" line, and only alert and watch flags reach the analyst prompt and the badges.

| Level | Meaning | Examples |
|---|---|---|
| Alert | Serious event that can change what the company is worth | bankruptcy, restatement of results, delisting notice, FDA Class I recall, a vehicle recall telling owners to park outside |
| Watch | Worth a look, not necessarily bad | a CEO, CFO, COO or president leaving (read from the filing text), auditor change, insider open-market purchase, spike in consumer complaints |
| Context | Routine alone; shown on the stock page so nothing is hidden | most recalls, large insider sales, routine officer/director changes |

Sources: SEC 8-K items, SEC Form 4 insider trades (open-market buys and sales only), openFDA recalls (drugs, devices, food; Abbott and Johnson & Johnson get both drugs and devices), CFPB complaints (banks and lenders) and NHTSA vehicle recalls (Ford, GM, Tesla, Rivian, Lucid), routed by the company's SIC code. Vehicle recalls cover the current and two nearest model years, and a recall that tells owners to stop driving or park outside is an alert. SEC enforcement actions (litigation releases and administrative proceedings) are a watch flag when a party's name matches the company exactly, or a subsidiary of a multi-word name. The SEC feeds carry only the last few weeks, so the service accumulates them in memory and the cache resets on restart: for the first weeks after a restart, "none" is not a full 90-day guarantee. A source that cannot be reached is listed as "could not check" and is never read as an all-clear.

Where it shows: the stock page ("Things to notice"), an Alert or Watch pill beside tickers across the app, and the nightly archive (`regulatory` on each history row).
