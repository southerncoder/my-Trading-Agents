# Attribution

## Origin

**TradingAgents** was created by **Tauric Research** (Yijia Xiao, Edward Sun, Di Luo and Wei Wang). The original project
is at https://github.com/TauricResearch/TradingAgents, where its paper and citation details are also listed. If you use
this work in research, please cite the original.

This repository started from that idea (a team of specialised LLM agents that analyse a stock, debate it and reach a
decision) and began as a personal learning exercise in RAG and agentic AI. The original project became a TypeScript
project itself at version 1.0.0 on 2026-11-24; this repository is a separate implementation derived from it, not a
TypeScript conversion of a Python-only original.

**This project is not affiliated with or endorsed by Tauric Research.** The original authors do not maintain, review or
endorse this repository.

## This version

Maintained by [SouthernCoder](https://github.com/southerncoder). It is a TypeScript implementation with its own
architecture:

- a LangGraph pipeline in `services/trading-agents`
- separate data services (prices, news, macro data, social sentiment)
- Zep Graphiti memory on Neo4j
- a paper-trading portfolio service and local web app (`services/portfolio-service`, `services/web-frontend`)
- a nightly run, decision ledger, replay and scoring tools
- model profiles and an educational review (the Professor) with slides

## Statement of changes

Changes relative to Tauric Research's TradingAgents include: rewriting the analysis workflow in TypeScript around a
LangGraph pipeline; splitting data gathering into separate Node services called over HTTP; adding a Zep Graphiti memory
bridge on Neo4j; adding position sizing and portfolio helpers; adding a paper-trading portfolio service, local web app,
nightly run, decision ledger, replay and scoring tools, model profiles, and the Professor educational review and
slides. Some prompt and analysis logic was adapted from the original; those portions remain under Apache License 2.0.

## Licences

- Our own changes and additions in this repository: MIT, see [LICENSE](../LICENSE).
- Portions derived from the original work: Apache License 2.0 by Tauric Research, see
  [TAURICRESEARCH_LICENSE](../TAURICRESEARCH_LICENSE).
- [NOTICE](../NOTICE) carries the attribution, statement of changes and non-affiliation notice required for the
  derived portions.

The top-level MIT license does not replace or limit the Apache 2.0 terms that apply to portions derived from the
original work.

## Third-party data and assets

Market, news and macro data come from third-party providers (for example Yahoo Finance, the BLS and the Federal Reserve),
and company logos from Simple Icons and DuckDuckGo favicons. Each provider's terms apply to you when you run this
software; see [PORTFOLIO-APP.md](PORTFOLIO-APP.md#data-sources-terms-and-privacy).
