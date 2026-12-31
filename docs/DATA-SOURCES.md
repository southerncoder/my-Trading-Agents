# Where the data comes from (all of it free)

This repo is a learning example. The point is that **everything on a stock page comes from a free source** — you only have to know where to look and how to stitch it together. This page is that map.

"Free" here means no paid plan. Some sources want a free key, and every one has a rate limit, which is why the services cache. Keys live in the secrets setup described in [DEPLOYMENT-GUIDE.md](DEPLOYMENT-GUIDE.md), never in code.

## The picture

```mermaid
flowchart LR
  subgraph free[Free sources]
    Y[Yahoo Finance<br/>prices, quotes]
    S[SEC EDGAR<br/>filings, financials, insider trades]
    F[FRED / BLS / Census<br/>macro and economy]
    G[FDA, NHTSA, other agencies<br/>regulatory matters]
    N[Brave, Google News, NewsAPI,<br/>SerpAPI, Tavily<br/>headlines]
    SS[SentiSense<br/>mood score, stories]
    ST[StockTwits<br/>trader posts]
    FI[FINRA<br/>daily short sale volume]
  end
  subgraph optional[Optional, needs your own key]
    AF[AssetFeed, analysts only<br/>daily post counts, sentiment index]
  end
  Y --> yfs[yahoo-finance-service]
  S & F & G --> gov[government-data-service]
  N --> news[news-aggregator-service]
  SS --> soc[social-sentiment-service]
  yfs & gov & news & soc --> api[web-api<br/>merges, caches, trims]
  ST --> api
  FI --> api
  api --> ui[web-frontend<br/>tabs, glossary, charts]
  yfs & gov & news & soc --> agents[trading-agents<br/>nightly analysts]
  AF --> soc
  agents --> api
```

Two consumers read the same sources: the **nightly analysts** (which write the opinions you read on each stock) and the **web page** (which shows the evidence beside them). One set of connectors, two uses.

## Source by source

| Source | What it gives | Key? | Where in the repo | Shown on |
|---|---|---|---|---|
| Yahoo Finance (unofficial) | Daily prices, quotes, company name and website | No | `yahoo-finance-service` (`/api/historical`, `/api/quote`, `/api/quote-summary`) | Price chart, header, brand icons |
| SEC EDGAR | Filings, quarterly financials (XBRL facts), Form 4 insider trades, properties | No (asks for a descriptive User-Agent; keep under the published fair-access rate) | `government-data-service` (`/api/sec/*`, `/api/company/:ticker/fundamentals`, `/insiders`, `/properties`) | Financials, Notices, Company |
| FRED, BLS, Census | Rates, inflation, unemployment, population | FRED needs a free key | `government-data-service` (`/api/fred/*`, `/api/bls/*`, `/api/census/*`, `/api/macro`) | Analyst context |
| Regulators (FDA, NHTSA and others) | Recalls and enforcement tied to a company | No | `government-data-service/src/regulatory` | Notices (regulatory watch) |
| News providers | Headlines, blurbs, links, images | Free keys for Brave, NewsAPI, SerpAPI, Tavily; Google News needs none | `news-aggregator-service` (merges, de-duplicates, tracks provider health) | Street tab stories |
| SentiSense | Daily mood score (bullish minus bearish), the documents counted, and its own story titles | Free key: 1,000 requests a month, 30 a minute | `social-sentiment-service/src/sentisense-client.js` | Street tab: mood chart, SentiSense stories, Around the web |
| AssetFeed (optional) | Posts mentioning a stock per day, and the AssetFeed sentiment index, as daily values | Optional: needs your own AssetFeed key (https://assetfeed.com/market-data/api?utm_source=github&utm_medium=pr&utm_campaign=integrations&utm_content=my-Trading-Agents); without it nothing changes | `social-sentiment-service/src/assetfeed-client.js` | Nightly analysts' social digest only |
| StockTwits | Recent public posts for a ticker, with the mood the author tagged | No | `web-api/src/services/stock-media.ts` (`pickTraders`) | Street tab: From the traders |
| FINRA | Daily short sale volume: of the shares traded each day, how many were sold short, for every listed stock | No | `web-api/src/services/short-volume.ts` (one text file per trading day, kept permanently once downloaded) | Street tab: Short selling, day by day |

## What each source does *not* give you

Knowing the gaps is half of the lesson.

- **SentiSense documents carry no headline or text** — only a link, a publisher and a sentiment number. We read a title off the link address when it has a real slug, and say plainly when it doesn't. Its **stories** have titles written by its own AI, with no summary in the list; full story detail is limited to 20 views a month on the free plan, so we don't use it.
- **AssetFeed is the one optional source here: it needs your own AssetFeed key, and the nightly run is unchanged without one.** It gives daily counts; the newest complete day can be a day or more back, and the digest states the date it used.
- **The AssetFeed key never leaves the server.** Its API answers with a wide-open CORS policy and no HSTS on the API host, and its documentation page loads third-party scripts, so a key pasted into a browser could be read by them. We only call the API from the social service, and the key stays in `docker/secrets/assetfeed_api_key.txt`, which is mounted into that service alone. The route that spends the credits asks the caller for the internal service key (`REDDIT_SERVICE_API_KEY`) instead, so the vendor key is never sent anywhere and nothing else on the network can spend the allowance.
- **The AssetFeed unit is checked before it reaches a prompt.** The index comes with the vendor's own wording, so it is only passed on when it reads as a scale description; anything else is dropped and the digest says the unit is not stated.
- **StockTwits is individuals' opinions.** Most posts carry no bullish/bearish tag, so the bar counts only tagged posts and says how many were untagged.
- **Reddit's API is not usable here**, so the Street tab links to Reddit searches instead of showing posts. SentiSense can list Reddit documents, but without their text.
- **FINRA short sale volume is not short interest.** It counts trades, including market makers hedging, so a typical stock sits around 40 to 50 percent. The panel shows the trend against the stock's own 20-day average and says so. Short interest (shares currently owed) is published separately on a slower schedule and is not used.
- **Yahoo Finance has no official API.** It works today without a key, but it is the source most likely to change underneath you.

## How they combine on one page

The web-api is where separate sources become one page. Each route loads several sources side by side, tolerates any one of them failing, and caches so free quotas last:

- `GET /api/nightly/stock/:ticker/media` loads news, SentiSense and StockTwits **in parallel**. A failure in one shows a plain message for that block and leaves the others alone. The result is cached for 3 hours; a news or SentiSense outage is retried on the next view, but StockTwits staying down doesn't re-run the quota-limited news providers.
- `GET /api/nightly/stock/:ticker/extras` joins prices (Yahoo) with SEC quarters and regulatory matters (government-data) for the same night the analysts judged.

The pattern to copy: a small **pure function per source** that turns the raw response into just the fields the page needs (`pickArticles`, `pickSocial`, `pickTraders`), each with its own tests, so a source changing shape breaks one test rather than the page.

## Every claim links back to where it came from

A page that says "risk" without a way to check it is just an opinion. Each flag carries the address of its evidence:

- **8-K and officer changes** link to the filing itself: `sec.gov/Archives/edgar/data/{cik}/{accession}/{document}`.
- **Form 4 (insider trades)** links to the company's insider list on EDGAR.
- **FDA / CFPB / NHTSA / SEC enforcement** link to that agency's search page. The open data gives counts, not a stable per-record address.
- **Regulatory matters** are topics the analyst spotted, so they link to news searches rather than one page.

## Adding another source

1. Find the free endpoint and note its limits. Try it with `curl` before writing code.
2. Write the pure `pickX(raw)` function and its tests first, using a trimmed real response.
3. Fetch it in the matching service (or in `stock-media.ts` if it needs no key), with a timeout and a cache.
4. Add the field to the zod schema in `web-frontend/src/services/nightly.ts`, then show it.
5. Say on the page what the source is and what it can't tell you.

## Ideas not built yet (each free, each worth checking terms before use)

- **SEC 13F filings** — what large funds bought and sold, from the same EDGAR the repo already reads.
- **FINRA short interest** (shares currently owed, twice a month) and **CFTC commitments of traders** — published as free data on a schedule.
- **US Treasury yield data** — alongside FRED for the rates picture.
- **Wikipedia page views and Google Trends** — attention as a signal.

None of this is investment advice; the point is where the information lives and how to pull it together.
## Polymarket odds (Odds page)

- Source: Polymarket Gamma API, `https://gamma-api.polymarket.com/public-search`. Read-only, public, no key, no account.
- Seven topics are searched (rates, recession, inflation, tariffs, oil, crypto, elections); each keeps its biggest events and their eight busiest open markets. Topic list and queries live in `services/web-api/src/services/odds.ts`.
- Shown per market: probability of the leading side, 1-day and 1-week change in percentage points, total traded, liquidity ("backing it"), settle date, and a link to the market. Markets with under $10K behind them are flagged "Thin".
- Cached three hours on the server (`GET /api/nightly/odds`). The nightly run saves each night to Postgres (portfolio service: tables `odds_nights` and `odds_markets`, one row per market per night, replaced if the night is saved again). `GET /api/portfolio/odds?date=`, `/odds/nights` and `/odds/history?url=&question=` and `/odds/trends?days=` read it back. The Odds page draws a trend line on each market once it has two saved nights.
- Fields kept per market (migration `010_odds_event_fields.sql`): the event title, event volume and open interest, whether the event's outcomes exclude each other (Gamma `negRisk`, used to stack them into one bar), a short outcome label, 24h volume, 1-month change, bid/ask spread, a contest score and the settling source. The page uses all of them; nights saved before they were captured show those fields empty.
- Company bets: the nightly snapshot also asks `GET /api/nightly/stock/:ticker/odds` for every ticker in the ledger and saves any hits with the night (Postgres topic `co:TICKER`). `GET /api/portfolio/odds/companies?date=` returns them by ticker; the Odds page shows them under "Bets that name a company". Matching is by company name written with a capital, so "a snap election" does not count as Snap; a question Polymarket sends twice is shown once.
- More topics: besides the seven searched topics, four come from Polymarket tags (earnings, stocks, ai, geopolitics) via `GET /events?tag_slug=&active=true&closed=false&order=volume24hr`; a bet already shown under an earlier topic is not repeated. Tickers also get an earnings search (`TICKER earnings`, ticker in brackets), merged into their company bets.
- Price history: the nightly snapshot reads `GET https://data-api.polymarket.com/v2/prices-history?token_id=<token>&interval=1m&bucket_seconds=86400` (the old CLOB `/prices-history` answers 410 Gone since December 2026) for every shown bet (via `/api/nightly/odds/prices`) and saves one price per day in `odds_prices`, so a bet's trend line starts with a month of data and backfills. `GET /api/portfolio/odds/prices?days=30` returns it; cards prefer it over the nights saved.
- Outcomes and calibration: the nightly run asks Gamma `/markets/{id}` for saved bets past their end date (`/api/nightly/odds/outcomes`) and records who won in `odds_outcomes`. `GET /api/portfolio/odds/calibration` joins each settled bet to the last odds saved before it closed; the Odds page groups them in 10-point bins and shows the Brier score. It stays an empty state until enough bets have settled.
- Order book: "Show depth" on a card calls `GET /api/nightly/odds/book?token=` (CLOB `/book`, cached 60 seconds) for best bid and ask and the dollars within 5 cents of each. On demand only; nothing is stored.
- Bet links go to the US site when it has the bet: readers are in the US, so each link opens `https://polymarket.us/event/<us-slug>` when the US exchange lists that bet, and otherwise the direct polymarket.com bet page (never a search). The odds data still comes from the polymarket.com APIs above, because the US gateway is a separate, much smaller catalogue with its own slugs (the Fed decision in March is `usfed-fomc-2027-03-17` there). `POST /api/nightly/odds/us-links` finds the match: it searches the public US gateway (`gateway.polymarket.us/v1/search`, no key) for each event and accepts only an event with the same title (ignoring punctuation) that ends within a day of the bet. Answers, misses included, are kept six hours; a failed lookup is not kept. The stored `.com` address stays as each bet's identity key for saved history. The page sends titles as plain words, since the server matches without punctuation.
- Not used: Polymarket's top-holder and wallet data. It names individual accounts, so it stays out.
- Terms: Polymarket's terms of service (polymarket.com/tos) have no rule on caching; they bar scraping, redistribution and commercial use of their data, and require a written agreement from non-retail firms and data distributors. This project reads the public API for personal use on your own machine. Do not publish the stored odds or commit them to the repo.
- These are crowd bets, not forecasts this project vouches for. No Polymarket SDK is used: one search URL and a small parser, so there is nothing to keep patched.

## Kalshi odds (Odds page, second venue)

- Source: Kalshi's public market-data API, `https://api.elections.kalshi.com/trade-api/v2` (despite the name it serves every Kalshi market). Read-only, no key, no account. Code: `services/web-api/src/services/kalshi.ts` and `kalshiExtras.ts`; no Kalshi SDK.
- Rate limit: Kalshi publishes none for unauthenticated reads, and refused us (429) at about two requests a second. Every Kalshi call in web-api goes through one queue (`throttled`): one request at a time, 0.7 s apart, a 429 retried after 2, 5 and 10 s. Live results are cached three hours like Polymarket's; the company series list a day. A nightly run makes roughly 50–200 Kalshi calls.
- Topics read from fixed series (`KALSHI_SERIES`, checked 2026-12-18 for open events and volume): rates `KXFEDDECISION`, `KXFED`; recession `KXRECSSNBER`; inflation `KXCPIYOY`, `KXCPICOREYOY`, `KXCPI`; crypto `KXBTCMAXY`; stocks `KXINXY`; and two Kalshi-only topics, Treasury yields `KX10YRDIRHM`, `KX10Y2Y` and jobs and growth `KXPAYROLLS`, `KXU3`, `KXGDP`. Tariffs, oil and fiscal series had no open, traded events. Per series, the two open events closing soonest (but not within two days); per event, the three likeliest outcomes when they exclude each other, else the three thresholds nearest 50%. At most nine Kalshi bets per topic, after Polymarket's.
- Company bets: the `Companies` and `Financials` series lists are indexed once a day, and each ticker gets up to four series, most useful first: `KX<T>EPS`, `KX<T>REV`, `KX<T>GUIDREV`, `KXEARNINGSMENTION<T>`, `KX<T>CEOCHANGE`, then `KX<T>` (quarterly KPI, only when its title names the company) and one-off `KX` series whose title names it. Up to six Kalshi bets, merged with Polymarket's taking turns when the eight-bet cap is reached. Most are thin (a few thousand dollars).
- Field mapping: every Kalshi market is yes/no, so the side shown is Yes. Probability is the middle of the best bid and ask when they are at most 10 cents apart, else the last trade; day change is last trade minus the price a day earlier. Volume is **contracts** ($1 each at settlement), shown as "contracts", not dollars. Kalshi has no liquidity figure, so open interest stands in for it, shown as "Open interest"; a bet with under $10K open interest is "Thin". Figures are never summed across venues.
- Ids: `kalshi:<market>` for the market and `kalshi:<series>:<market>` for the token (the series is needed for price history). They share `odds_prices` and `odds_outcomes` with Polymarket's numeric ids; `odds_markets.venue` (migration `014_odds_venue.sql`) records the venue, and older rows read as Polymarket.
- Links: `https://kalshi.com/markets/<series>#<event>`, the documented series page with the event as an anchor, so each event keeps its own identity for saved history.
- Price history: `GET /series/{s}/markets/{t}/candlesticks?period_interval=1440` for the last 31 days; a day's price is its last trade, or the middle of its closing bid and ask when it did not trade. A candle ends at midnight New York time and counts for the day before.
- Outcomes: `GET /markets/{ticker}`; settled means status `finalized` or `settled` with result `yes` or `no`. Void markets are not graded. The Odds page scores each venue on its own.
- Order book: `GET /markets/{ticker}/orderbook` lists only bids; a No bid at q is a Yes ask at 1 − q. On demand only, cached a minute.
- Side by side (`venuePairs.ts` in web-frontend): a bet on both venues gets one box with both prices and the gap. Only kinds whose settlement rules were read on both venues are paired, by exact question wording. Fed meetings: same month and year, dates at most a day apart; Polymarket's "50+ bps" is Kalshi's ">25bps". US recession by end of 2026 and 2027: shown with a note, because Polymarket also pays on an NBER declaration (and for 2027 counts quarters back to 2025, Kalshi from Q4 2026), so a gap there is not called a disagreement. A new recession year needs its rules read first. Elsewhere a gap of 5 points or more reads "Venues disagree", unless one side is thin.
- Grading looks at up to 300 ended bets a night, the venues taking turns in an order reshuffled daily, and stops asking Kalshi after 200 seconds; what is left waits for another night and is reported.
- A Kalshi outage never costs the night Polymarket's odds (company bets carry the same warning, and an incomplete answer is cached five minutes, not three hours): the topic keeps Polymarket's bets with a warning, which the nightly status reports. A Kalshi-only topic with Kalshi down is skipped for the night.
- Terms: any use of the API binds you to Kalshi's Developer Agreement (`kalshi.com/developer-agreement`), so read it before running the nightly job, which saves Kalshi odds. This project keeps them in your local database for personal use only. Do not publish the stored odds or commit them to the repo.

## Point-in-time snapshots

- Step 3b2 of `tools/nightly-run.ps1` (`npm run snapshot` in `services/web-api`) saves each ticker's news, social, short-volume and regulator data to Postgres (portfolio service, table `input_snapshots`: one row per night per ticker, replaced if saved again, about 20 KB a row).
- Opening an old night on the stock page serves that saved copy and says so in a banner, instead of today's data. The live view is unchanged. If the portfolio service is down, the page falls back to live data.
- Read and write go through `PUT/GET /api/portfolio/snapshots/<night>/<ticker>`.
