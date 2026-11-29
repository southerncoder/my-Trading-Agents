# Attribution

## Origin

**TradingAgents** was created by **Tauric Research** (Yijia Xiao, Edward Sun, Di Luo and Wei Wang). The original project
is at https://github.com/TauricResearch/TradingAgents, where its paper and citation details are also listed. If you use
this work in research, please cite the original.

This repository started from that idea (a team of specialised LLM agents that analyse a stock, debate it and reach a
decision) and began as a personal learning exercise in RAG and agentic AI.

## This version

Maintained by [SouthernCoder](https://github.com/southerncoder). It is a TypeScript rewrite with:

- a LangGraph pipeline in `services/trading-agents`
- separate data services (prices, news, macro data, social sentiment)
- Zep Graphiti memory on Neo4j
- a paper-trading portfolio service and web app (`services/portfolio-service`, `services/web-frontend`)

## Licences

- This repository: MIT, see [LICENSE](../LICENSE).
- Original work: Apache License 2.0 by Tauric Research, see [TAURICRESEARCH_LICENSE](../TAURICRESEARCH_LICENSE).

## Third-party data and assets

Market, news and macro data come from third-party providers (for example Yahoo Finance, the BLS and the Federal Reserve),
and company logos from Simple Icons and DuckDuckGo favicons. Each provider's terms apply to you when you run this
software; see [PORTFOLIO-APP.md](PORTFOLIO-APP.md#data-sources-terms-and-privacy).
