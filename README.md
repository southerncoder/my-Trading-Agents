# my-Trading-Agents

**Maintained by [SouthernCoder](https://github.com/southerncoder). Derived from
[Tauric Research's TradingAgents](https://github.com/TauricResearch/TradingAgents); this project is not affiliated
with or endorsed by Tauric Research.**

> **Analysis and research only. This project does not place trades, connect to a broker or hold real money, and nothing in it is investment advice.**

A multi-agent LLM pipeline that gathers stock data, debates it and writes a paper call with reasoning, trigger and
walk-away levels. It never places orders.

No model is built in: you choose the models in gitignored configuration, and the stack does not start until they are
set.

## What it does

- **Sources information.** Yahoo Finance (with Alpha Vantage and MarketStack fallbacks), news, SentiSense social
  sentiment, SEC and other regulatory records, BLS and Federal Reserve macro data, and Polymarket odds. Each item
  links back to its source.
- **Analyses it.** A LangGraph pipeline runs the analysts, Bull and Bear researchers, a Research Manager, a Trader,
  three risk analysts and a Portfolio Manager. A Learning Trader, the Professor and the Professor Illustrator add the
  plan and an educational review. Optional Zep Graphiti memory on Neo4j keeps what earlier runs learned.
- **Keeps a record.** A nightly run saves each night's calls, data and odds, and a scorecard grades past calls
  against what happened.
- **Shows it in a local web app.** Tonight's calls, odds, picks, stock pages, results and glossary. See
  [docs/PORTFOLIO-APP.md](docs/PORTFOLIO-APP.md).
- **Simulates, never executes.** Paper portfolios record picks and compare them with SPY. They are bookkeeping on
  this machine; there is no brokerage connection or order-sending code.

## Quick Start

**Needs:** Docker Desktop (Compose v2), Node.js 22+, Python 3, PowerShell (the helper scripts in `tools/` are
PowerShell), and either a local model server (Ollama or LM Studio) or an API key for OpenAI, Anthropic or Google.

```powershell
# 1. Clone
git clone https://github.com/southerncoder/my-Trading-Agents
cd my-Trading-Agents

# 2. Endpoints and secrets (gitignored; see docs/PORTFOLIO-APP.md#first-run and tools/secrets-setup.md)
Copy-Item tools\endpoints.env.example docker\secrets\endpoints.env   # fill in your hosts and ports
# Create the secret files in docker/secrets/ (at least the Postgres and Neo4j files plus one LLM source).
# Never paste a key into an issue, PR or chat.

# 3. Choose your models: copy the example and replace each <model> (see docs/PORTFOLIO-APP.md#models)
Copy-Item tools\model-profiles.example.json docker\secrets\model-profiles.json

# 4. Start the stack (the wrapper loads docker/secrets for Compose)
.\tools\compose.ps1 up -d --build

# 5. Open the app at your PUBLIC_HOST and FRONTEND_PORT
start http://<host>:<port>

# 6. Analyse a stock end to end
.\tools\analyze-ticker.ps1 -Ticker KO -OutFile $env:TEMP\ko.json
```

The interactive CLI is described in [docs/QUICK-START.md](docs/QUICK-START.md).

## How the analysis runs

1. **Analysts:** market, social, news and fundamentals, grounded in data fetched first.
2. **Research:** Bull Researcher, Bear Researcher, then Research Manager.
3. **Decision:** Trader, then Risky, Safe and Neutral risk analysts, then Portfolio Manager, whose structured JSON
   call carries `action_now` and trigger levels.
4. **Plan and review:** Learning Trader, then the Professor's educational review and slides.

## Development

```powershell
cd services\trading-agents
npm run quality     # type-check, lint and format check
npm test            # workflow tests
```

Install the git hooks (`.\scripts\setup-hooks.ps1`; on Unix `scripts/setup-hooks.sh`) for secret and privacy checks
and a lint ratchet. GitHub Actions are turned off for this repository; the workflow files are manual-only
(`workflow_dispatch`), so nothing runs automatically if they are re-enabled. Report vulnerabilities privately as
described in [SECURITY.md](SECURITY.md).

## Documentation

- [Portfolio app guide](docs/PORTFOLIO-APP.md) - web app, nightly run, scheduling, data and backups
- [Quick Start Guide](docs/QUICK-START.md) - interactive CLI
- [Secrets setup](tools/secrets-setup.md) - secret files and how to create them
- [Configuration Guide](docs/CONFIGURATION.md) - configuration reference
- [Git Hooks](docs/GIT-HOOKS.md) - local checks for contributors
- [Attribution](docs/ATTRIBUTION.md) - origin, changes and licenses

## Attribution and license

This project is derived from [Tauric Research's TradingAgents](https://github.com/TauricResearch/TradingAgents) by
Yijia Xiao, Edward Sun, Di Luo and Wei Wang, licensed under Apache License 2.0, and is not affiliated with or endorsed
by Tauric Research. Portions derived from the original remain under Apache 2.0 (see
[TAURICRESEARCH_LICENSE](TAURICRESEARCH_LICENSE) and [NOTICE](NOTICE)); our own changes are MIT-licensed
([LICENSE](LICENSE)). See [docs/ATTRIBUTION.md](docs/ATTRIBUTION.md) for the statement of changes.
