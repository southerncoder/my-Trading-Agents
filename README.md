
# TradingAgents

<p align="center">
	<b>Maintained by <a href="https://github.com/southerncoder">SouthernCoder</a></b><br>
	<sub>Originally created by Tauric Research</sub>
</p>

> **Analysis and research only. This project does not place trades, connect to a broker or hold real money, and nothing in it is investment advice.**

**A multi-agent LLM pipeline that gathers information about stocks and analyses it.** For each stock on a watchlist it collects prices, fundamentals, news, social sentiment, regulatory filings, macro data and crowd odds (Polymarket), has a team of LLM agents argue it out, and writes up a call with its reasoning, trigger price, walk-away price and risks. If you act on a call, you do that yourself, elsewhere: nothing here can.

**Choosing models is up to you.** This repo has no opinion on which models should be used for the various agents and functions; model selection is solely the responsibility of whoever clones and hosts the system. No model is built in: the system does not start until you have chosen yours.

A personal project that began as a learning exercise. It is in active development.

## What it does

- **Sources information.** Free and public data: Yahoo Finance (with Alpha Vantage and MarketStack as fallbacks), news, Reddit and StockTwits sentiment, SEC and other regulator records, BLS and Federal Reserve data, and Polymarket odds. Each item links back to its source.
- **Analyses it.** Analyst, researcher and risk agents (LangGraph) produce a recommendation per stock, with the reasoning shown. Optional Zep Graphiti memory keeps what earlier runs learned.
- **Keeps a record.** A nightly run saves each night's calls, data and odds, so an old night can be reopened as it stood, and a scorecard grades past calls against what happened.
- **Shows it in a local web app.** Tonight's calls, Odds, Picks, stock pages, results, glossary. See [docs/PORTFOLIO-APP.md](docs/PORTFOLIO-APP.md).
- **Simulates, never executes.** Paper portfolios let you record a pick and see how it would have done against SPY. They are bookkeeping on this machine. There is no brokerage connection and no order-sending code.

It is not a trading bot, an order-execution tool or a source of advice.

## Quick Start

**Needs:** Docker Desktop (Compose v2), Node.js 18+, Python 3, PowerShell (the helper scripts in `tools/` are PowerShell),
and either a local model server (Ollama or LM Studio) or an API key for OpenAI, Anthropic or Google.

```powershell
# 1. Clone
git clone https://github.com/southerncoder/my-Trading-Agents
cd my-Trading-Agents

# 2. Create secret files in docker/secrets/ (one value per file, gitignored; see tools/secrets-setup.md).
#    At minimum the Postgres and Neo4j files plus one LLM source. Create them in an editor,
#    and never paste a key into an issue, PR or chat.

# 3. Choose your models: copy the example and replace each <model> (see docs/PORTFOLIO-APP.md#models)
Copy-Item tools\model-profiles.example.json docker\secrets\model-profiles.json

# 4. Start the stack (the wrapper loads docker/secrets for Compose)
.\tools\compose.ps1 up -d --build

# 5. Open the app
start http://localhost:38400

# 6. Analyse a stock end to end (or ask for one from the Picks page)
.\tools\analyze-ticker.ps1 -Ticker KO -OutFile $env:TEMP\ko.json
```

The web app, nightly run, scheduling and backups are described in
[docs/PORTFOLIO-APP.md](docs/PORTFOLIO-APP.md). For the original interactive CLI instead, see
[docs/QUICK-START.md](docs/QUICK-START.md).

### Service Profiles

```bash
# Start all core services
.\tools\compose.ps1 up -d

# Include Reddit service
.\tools\compose.ps1 --profile reddit up -d

# Web interface only
.\tools\compose.ps1 up web-frontend web-api -d
```

## Configuration

To run a service outside Docker, create `.env.local` in the project root (placeholders shown):

```bash
# LLM Providers (choose one or more)
OPENAI_API_KEY=your_openai_key
ANTHROPIC_API_KEY=your_anthropic_key
GOOGLE_API_KEY=your_google_key

# Local LLM (optional)
LOCAL_LM_STUDIO_BASE_URL=http://localhost:1234/v1
REMOTE_LM_STUDIO_BASE_URL=http://your-remote-server:1234/v1

# Market Data (optional - has free tiers)
ALPHA_VANTAGE_API_KEY=your_alpha_vantage_key
MARKETSTACK_API_KEY=your_marketstack_key

# Social Sentiment (optional)
REDDIT_CLIENT_ID=your_reddit_client_id
REDDIT_CLIENT_SECRET=your_reddit_client_secret
```

**Secret management:**
- The Docker stack reads secrets from files in `docker/secrets/` (gitignored); `tools/compose.ps1` loads them
- `.env.local` is only for running a service outside Docker, and is gitignored too
- Use placeholders in docs and issues; never paste a real key anywhere public
- See [docs/CONFIGURATION.md](docs/CONFIGURATION.md) for detailed setup

## Architecture Overview

### Multi-Agent Analysis Workflow (LangGraph)

```mermaid
graph TB
    START[Start analysis] --> PHASE1

    subgraph PHASE1[Phase 1: Market Intelligence]
        MA[Market Analyst<br/>Technical Analysis]
        SA[Social Analyst<br/>Sentiment Analysis]
        NA[News Analyst<br/>News Impact]
        FA[Fundamentals Analyst<br/>Financial Analysis]
    end

    PHASE1 --> PHASE2

    subgraph PHASE2[Phase 2: Research Synthesis]
        BULL[Bull Researcher<br/>Growth Thesis]
        BEAR[Bear Researcher<br/>Risk Analysis]
        RM[Research Manager<br/>Synthesis & Recommendation]
    end

    PHASE2 --> PHASE3

    subgraph PHASE3[Phase 3: Risk Assessment]
        RISKY[Risky Analyst<br/>Aggressive Strategy]
        SAFE[Safe Analyst<br/>Conservative Strategy]
        NEUTRAL[Neutral Analyst<br/>Balanced Strategy]
        PM[Portfolio Manager<br/>Final Risk Decision]
    end

    PHASE3 --> PHASE4

    subgraph PHASE4[Phase 4: Trade Plan]
        LT[Learning Trader<br/>Plan with learned adaptations]
    end

    PHASE4 --> END[Recommendation: a call to read, nothing is sent to a broker]

    subgraph DATA[Data Sources]
        YF[Yahoo Finance]
        AV[Alpha Vantage]
        MS[MarketStack]
        RD[Reddit API]
        GN[Google News]
    end

    subgraph INFRA[Infrastructure]
        LLM[LLM Providers<br/>OpenAI/Anthropic/Google]
        MEM[Zep Graphiti Memory<br/>Client-Based]
        NEO[(Neo4j Graph DB)]
    end

    PHASE1 -.->|Market Data| DATA
    PHASE1 -.->|LLM Calls| LLM
    PHASE2 -.->|LLM Calls| LLM
    PHASE3 -.->|LLM Calls| LLM
    PHASE4 -.->|LLM Calls| LLM
    PHASE4 -.->|Learning Insights| MEM
    MEM -.->|Knowledge Graph| NEO

    classDef phaseStyle fill:#e3f2fd,stroke:#1976d2,stroke-width:2px
    classDef agentStyle fill:#f3e5f5,stroke:#7b1fa2
    classDef infraStyle fill:#e8f5e8,stroke:#388e3c
    classDef dataStyle fill:#fff3e0,stroke:#f57c00

    class PHASE1,PHASE2,PHASE3,PHASE4 phaseStyle
    class MA,SA,NA,FA,BULL,BEAR,RM,RISKY,SAFE,NEUTRAL,PM,LT agentStyle
    class DATA,INFRA dataStyle
    class LLM,MEM,NEO infraStyle
```

**Key Components:**

### 4-Phase Sequential Workflow
1. **Phase 1 - Market Intelligence (4 Agents)**
   - Market Analyst: Technical indicators, support/resistance, momentum
   - Social Analyst: Reddit/Twitter sentiment analysis
   - News Analyst: Breaking news, catalysts, impact assessment
   - Fundamentals Analyst: Financial metrics, valuation, DCF analysis

2. **Phase 2 - Research Synthesis (3 Agents)**
   - Bull Researcher: Growth catalysts and upside scenarios
   - Bear Researcher: Risk factors and downside scenarios
   - Research Manager: Synthesizes bull/bear views into recommendation

3. **Phase 3 - Risk Management (4 Agents)**
   - Risky Analyst: Aggressive strategies with leverage and concentration
   - Safe Analyst: Conservative approach with capital preservation
   - Neutral Analyst: Balanced risk-reward optimization
   - Portfolio Manager: Final risk decision (approve/reject/modify)

4. **Phase 4 - Trade Plan (1 Agent)**
   - Learning Trader: turns the decision into a plan, with learned adaptations. It is a recommendation to read; nothing is placed anywhere

### Infrastructure
- **Multi-Provider Data**: Yahoo Finance, Alpha Vantage, MarketStack (automatic failover)
- **Memory**: Zep Graphiti client-based integration with Neo4j knowledge graphs
- **LLM Providers**: OpenAI, Anthropic, Google (configurable per agent)
- **Containerized Deployment**: Docker Compose with health monitoring and secrets management

## Documentation

### Getting Started
- **[Portfolio app guide](docs/PORTFOLIO-APP.md)** - The web app, nightly run, scheduling, data and backups
- **[Secrets setup](tools/secrets-setup.md)** - Which secret files exist and how to create them
- **[Quick Start Guide](docs/QUICK-START.md)** - Get up and running in 5 minutes
- **[Configuration Guide](docs/CONFIGURATION.md)** - Complete config.json reference
- **[Git Hooks](docs/GIT-HOOKS.md)** - Pre-commit security scanning for contributors

### Architecture & Components
- [docs/zep-graphiti/ARCHITECTURE.md](docs/zep-graphiti/ARCHITECTURE.md) - Memory system architecture
- [docs/DOCKER-README.md](docs/DOCKER-README.md) - Docker deployment guide
- [docs/FEATURE-FLAGS.md](docs/FEATURE-FLAGS.md) - Feature flag system

### Development Planning
- [docs/todos/LEARNING-SYSTEM.md](docs/todos/LEARNING-SYSTEM.md) - Learning system documentation
- [docs/todos/MARKET_DATA_PROVIDER_OPTIONS.md](docs/todos/MARKET_DATA_PROVIDER_OPTIONS.md) - Market data providers

## Testing

```bash
# Run comprehensive test suite
npm run test:all

# Test specific components
npm run test-enhanced        # Enhanced graph workflow
npm run test-components      # CLI components  
npm run test-langgraph       # LangGraph integration
npm run test-modern-standards # Standards compliance

# Test market data providers
npx vite-node tests/test-comprehensive-apis.ts

# Test Reddit integration
npx vite-node tests/reddit/test-reddit-feature-switch.ts
```

## Examples

```bash
# Interactive CLI (recommended)
npm run cli

# Test memory integration  
npx vite-node tests/zep-graphiti/test-client-memory-integration.ts

# Market data provider testing
npx vite-node tests/test-quick-marketstack.ts

# Reddit OAuth setup
npx vite-node tests/reddit/reddit-oauth-setup.ts

# Learning system examples
npx vite-node examples/learning-market-analyst-integration.ts
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md) (report vulnerabilities privately). Short version:

1. **File Organization**: Use component-based folder structure (see [.github/copilot-instructions.md](.github/copilot-instructions.md))
2. **Security**: Never commit real credentials, IPs, or sensitive information (see [docs/GIT-HOOKS.md](docs/GIT-HOOKS.md))
3. **Testing**: Ensure tests pass and add coverage for new features
4. **Documentation**: Keep docs minimal and focused on user needs

## Documentation

- **[Quick Start Guide](docs/QUICK-START.md)** - Get up and running in 5 minutes
- **[Configuration Guide](docs/CONFIGURATION.md)** - Complete config.json reference
- **[Git Hooks](docs/GIT-HOOKS.md)** - Pre-commit security scanning for contributors

## Security

This repository follows strict security practices:
- ✅ No hardcoded credentials or sensitive information
- ✅ Environment variable configuration for all secrets
- ✅ Sanitized documentation with placeholder values
- ✅ Pre-commit hooks and CI security scanning

## 📜 Attribution

**TradingAgents** was originally developed by **Tauric Research** (Yijia Xiao, Edward Sun, Di Luo, Wei Wang).

This TypeScript implementation was written by **[SouthernCoder](https://github.com/southerncoder)** using AI coding agents, with graph memory, multi-provider data and a local web app.

**Full Attribution**: See [docs/ATTRIBUTION.md](docs/ATTRIBUTION.md) for complete project history, enhancements, and citation information.

## License

MIT License - see [LICENSE](LICENSE) file for details

**Original Work**: Apache License 2.0 by Tauric Research - see [TAURICRESEARCH_LICENSE](TAURICRESEARCH_LICENSE)

