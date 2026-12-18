# Kalshi Odds Feed Implementation Plan

> Steps use checkbox (`- [ ]`) syntax for tracking. Work on branch `feat/kalshi-odds`; the owner approves the merge.

**Status (2026-12-18):** Phases 1–5 built on this branch. The owner has read the Developer Agreement (terms gate cleared; collected data stays local). Open: Phase 6. Changes from the plan, found while building:
- Tariffs, oil and fiscal topics have no traded Kalshi series, so they stay Polymarket-only. KXINXY (S&P year end) replaces the weekly and monthly S&P series, which had none open.
- Kalshi refused us at about two requests a second, so all calls go through one throttled queue (0.7 s apart).
- Company lookups are capped at four series per ticker.
- Event links use the series page with the event as an anchor, so each event keeps its own identity.
- The recession bets settle on different rules (Polymarket also pays on an NBER declaration), so they are shown side by side with a note and never as "venues disagree".
- Markets that share one title (earnings-call words) get their outcome added to the question.

**Goal:** Add Kalshi, a US regulated prediction-market exchange, as a second odds venue next to Polymarket. Its macro bets (Fed decisions, CPI, recession, S&P 500 ranges, Treasury yields, jobs, GDP) and per-company bets (EPS, revenue, guidance, earnings-call mentions) appear on the Odds page and the stock pages. They are saved each night with price history, and graded once they settle, all in the same shapes the Polymarket feed already uses.

**Out of scope (later phase):** giving these odds to the analysts as evidence (see Phase 6). Today odds reach only the web app, never `services/trading-agents`.

**Architecture:** A new pure reader `services/web-api/src/services/kalshi.ts` (plus `kalshiExtras.ts` for history, outcomes and book) maps Kalshi's public REST API into the existing `OddsMarket` shape and adds one field, `venue`. `loadOdds` merges both venues into the same topics. Identity stays `url + question`. Kalshi ids and tokens carry a `kalshi:` prefix, so `odds_prices` and `odds_outcomes` need no new tables, and Polymarket's numeric ids cannot collide with them. One migration adds `odds_markets.venue`. The snapshot script, the portfolio-service routes and the frontend learn the prefix and the venue; nothing else changes shape.

**Tech stack:** as today: Express 5 / TypeScript ESM / vitest in web-api and portfolio-service, React 19 / Tailwind 4 / zod / vitest in web-frontend. No Kalshi SDK: a few URLs and a small parser, as with Polymarket.

---

## Facts checked on 2026-12-18 (live API)

- Base URL `https://api.elections.kalshi.com/trade-api/v2` serves all Kalshi markets, not only elections. The docs also name `https://external-api.kalshi.com/trade-api/v2`. Read endpoints need **no key and no account**.
  - Used: `GET /series?category=`, `GET /series/{s}`, `GET /events?series_ticker=&status=open&with_nested_markets=true`, `GET /markets?series_ticker=&status=settled`, `GET /markets/{ticker}`, `GET /series/{s}/markets/{t}/candlesticks?start_ts=&end_ts=&period_interval=1440`. All returned 200 without auth.
- Rate limits: the docs set "separate limits" for unauthenticated public requests but publish no number. A 429 carries no `Retry-After`, and exponential backoff is expected. Cacheable market-data responses carry no rate-limit headers.
  - Plan: at most 4 requests in flight, retry a 429 twice with backoff (1 s, 4 s), and cache everything for 3 h as Polymarket does.
- **kalshi.com web pages answer 429 to scripted requests**, and so did the Terms pages. Only the API host is ever called. The page links shown to the reader are opened in their browser.
- Event fields: `event_ticker, series_ticker, title, sub_title, mutually_exclusive, strike_date, settlement_sources[], markets[]`.
- Market fields used:
  - `ticker, title, yes_sub_title`
  - `last_price_dollars, previous_price_dollars` (about 24 h earlier)
  - `yes_bid_dollars, yes_ask_dollars`
  - `volume_fp, volume_24h_fp, open_interest_fp` (contracts, $1 face each)
  - `close_time, status, result`
  - Prices are strings in dollars (0 to 1), so they are read with `num()`.
  - There is no `liquidity` field.
- Settled market: `status: finalized`, `result: "yes" | "no"` (a void market gets anything else), and `settlement_value_dollars`.
- Page link: the documented form is the series ticker, lowercased: `https://kalshi.com/markets/kxfeddecision`. No event-level or market-level URL format is documented. The series link is used, and the `question` keeps each market's identity distinct.
- Volume today:
  - KXFEDDECISION: Jan '27 meeting $4.1M (82% "Hike 25bps").
  - KXRECSSNBER: 2026 $4.9M, 2027 $1.3M (27%).
  - KXCPI: Dec print $750K.
  - KXINX: daily S&P range $43K.
  - Company series are thin: KXNVDAREV $4K, KXEARNINGSMENTIONNVDA $11K.
- Per-company families, counted from the series list:
  - `KX<T>EPS` 91 series, `KX<T>REV` 91, `KX<T>GUIDREV` 8, `KX<T>EARN` (release date) 19, `KX<T>CEOCHANGE` 8.
  - `KXEARNINGSMENTION<T>` 214 series.
  - `KX<T>` alone is the quarterly KPI series and `KX<T>A` the annual one.

## Gate before merge: terms

- [ ] The owner reads Kalshi's **Developer Agreement** (`kalshi.com/developer-agreement`) and Terms of Use in a browser. Automated fetches got 429. The API docs state that any use of the API binds the user to the Developer Agreement.
- [ ] Record in `docs/DATA-SOURCES.md` what they say on automated access, storage, redistribution and commercial use, as was done for Polymarket. If they forbid storing data for personal use, drop the nightly save (Tasks 5–6) and keep the live view only.

## Global constraints

- Free, public data only; no account or key (the owner's rule). Nothing Kalshi-specific goes into secrets.
- Never commit fetched odds; test fixtures are small hand-written objects, not recorded responses.
- A Kalshi failure must never cost the night its Polymarket odds, and the reverse also holds.
- The decision ledger and run archive stay untouched. This feature only adds rows to the odds tables.
- Compose goes through `tools/compose.ps1`. After the change, rebuild `web-api`, `portfolio-service` and `web-frontend`, then check the result on port 38400.
- The pre-commit hook's lint ratchet applies: no new warnings in touched files.

---

## Phase 1: Reader (web-api, pure, tested)

### Task 1: Pick and verify the series list

- [ ] Write a throwaway check, kept in the scratchpad rather than the repo. For each candidate series it records the number of open events, the total volume and the nearest close date. Keep a series only if it has open events and real volume. Drop daily and hourly series: they settle before anyone reads the page.
- [ ] Candidate map (topic id → series), to confirm:

| Topic (existing id or new) | Kalshi series |
|---|---|
| `fed` Interest rates | `KXFEDDECISION` (next 2 meetings), `KXFED` (rate level), `KXDOTPLOT`? |
| `recession` | `KXRECSSNBER` |
| `inflation` | `KXCPI`, `KXCPIYOY`, `KXCPICOREYOY` (verify exact KX names) |
| `tariffs` | `KXAVGTARIFF`, `KXCHINATARIFF`, `KXBLOCKTARIFF` |
| `oil` | `KXEIACRUDEW` (inventories), plus a WTI price series if one exists with volume; otherwise none |
| `crypto` | `KXBTCMAXM`, `KXBTCMAXY` |
| `stocks` | `KXINXW`, `KXINXM` (S&P 500 weekly/monthly ranges), `KXINXVSNDQ100` |
| **new** `yields` Treasury yields | `KX10YRDIRHM`, `KX10YRDIRLM`, `KX10Y2Y` |
| **new** `jobs` Jobs and growth | `KXECONSTATU3` (unemployment), `KXGDP`, payrolls if a live series exists |
| `politics` | `KXGOVSHUT`, `KXDCEIL` (only fiscal ones that move markets) |
| `earnings`, `ai`, `geopolitics` | none at topic level (company series go to stock pages) |

- [ ] Freeze the confirmed list in `KALSHI_SERIES` in `kalshi.ts`, with a one-line reason per series.

### Task 2: `kalshi.ts`, reading one event into `OddsMarket[]`

Files: create `services/web-api/src/services/kalshi.ts` and `kalshi.test.ts`. Modify `odds.ts`: add `venue` to `OddsMarket`, and add `kalshi?: string[]` to `Topic`.

- [ ] Write the tests first (hand-written fixtures): a Fed event with 5 exclusive buckets, a CPI "above X" ladder, a settled market, unreadable prices, and a closed market.
- [ ] Mapping per market:

| `OddsMarket` field | From Kalshi |
|---|---|
| `venue` | `'kalshi'` (Polymarket readers set `'polymarket'`) |
| `question` | `market.title` |
| `label` | `yes_sub_title` (e.g. "Hike 25bps") |
| `leading` | `'Yes'`. Every Kalshi market is binary, the same as Polymarket's yes/no rule. |
| `probability` | midpoint of `yes_bid`/`yes_ask` when both are present and the spread is ≤ 0.10; else `last_price` |
| `change1d` | `last_price − previous_price` |
| `change1w`, `change1m` | `null` live; filled from candlesticks (Task 4) when cheap, else left to saved history |
| `volume`, `volume24h` | `volume_fp`, `volume_24h_fp` (contracts at $1 face, documented as such) |
| `liquidity` | `open_interest_fp` (the money still at stake; Kalshi has no liquidity field) |
| `thin` | `liquidity < 10_000`, the same threshold as Polymarket |
| `ends` | `close_time` date (UTC) |
| `url` | `https://kalshi.com/markets/<series lowercase>` |
| `eventTitle` | `event.title` |
| `eventVolume` | sum of `volume_fp` across the event's markets |
| `openInterest` | sum of `open_interest_fp` across the event's markets |
| `exclusive` | `event.mutually_exclusive` |
| `spread` | `yes_ask − yes_bid` |
| `source` | host of `settlement_sources[0].url` |
| `contested` | `null` |
| `id` | `kalshi:<market ticker>` |
| `token` | `kalshi:<series>:<market ticker>` (the series is needed for the candlestick path, saving a lookup) |

- [ ] Choosing markets inside an event:
  - **Exclusive buckets** (Fed, ranges): the top 3 by probability, which together carry most of the 100%.
  - **Threshold ladders** ("above X" on a non-exclusive event): the 3 strikes nearest 50%, where the crowd is split and the line is informative. Ties go to the strike with more volume.
- [ ] Choosing events in a series: the open events that close soonest but at least 2 days out, at most 2 per series. Events then rank by volume within the topic, and each topic shows at most `PER_TOPIC` (8) markets in total across venues.

### Task 3: Merging into `loadOdds` and the company lookup

Files: modify `odds.ts` and `routes/nightly.ts`, plus their tests.

- [ ] Change `TOPICS` to carry `kalshi` series. Add the two new topics. A topic with no Polymarket query and no tag skips Polymarket.
- [ ] `loadOdds` fetches both venues per topic in parallel.
  - When one venue fails, the topic keeps the other's markets and records `warnings: ['kalshi: <msg>']`.
  - `error` is set only when every venue the topic uses failed, which matches what `snapshot.ts` treats as a failed topic.
  - The existing dedupe across topics is unchanged.
  - The order inside a topic is busiest event first, across both venues.
- [ ] Company series, in `loadKalshiCompany(ticker, name)`:
  - Fetch the `Companies` and `Financials` series lists once a day (cached 24 h; about 4 MB in all).
  - Index by exact names: `KX<T>EPS`, `KX<T>REV`, `KX<T>GUIDREV`, `KXEARNINGSMENTION<T>` and `KX<T>CEOCHANGE`. Also `KX<T>` (the KPI series), but only when the series title contains the company's search name.
  - Also match one-off series whose title names the company, reusing the capitalised whole-word rule from `companyMarkets`.
  - Then fetch the open events of the matched series only.
  - At most 6 Kalshi bets per ticker. `/stock/:ticker/odds` merges them after the Polymarket ones and keeps the existing cap of 8. When the cap is hit, venue order alternates so neither venue crowds the other out.
- [ ] Widen `TOKEN_RE` in `nightly.ts` to accept `^kalshi:[A-Z0-9._-]{1,60}:[A-Z0-9._-]{1,100}$`. Prefixed tokens go to the Kalshi loaders.

### Task 4: `kalshiExtras.ts`: history, outcomes and book

- [ ] `loadKalshiHistory(token)` calls `GET /series/{s}/markets/{t}/candlesticks`, with `period_interval=1440` and the last 31 days. For each day it takes the trade close if the day traded, otherwise the midpoint of the bid and ask close. It returns `PricePoint[]` in the same shape as Polymarket's `readHistory`.
  - Test: a day with no trades, an empty response, and a millisecond-versus-second timestamp guard.
- [ ] `loadKalshiOutcomes(ids)` calls `GET /markets/{ticker}`. Settled means `status` is `finalized` or `settled` and `result` is `yes` or `no`. `won` is `result === 'yes'`, since the leading side is always Yes. A void or unresolved market, or a failed lookup, is left for tomorrow.
- [ ] The book: `GET /markets/{ticker}/orderbook`. It returns only yes and no bids; a yes ask is 1 minus the best no bid. Map it into the existing `Book` shape, so "Show depth" works on Kalshi cards.
- [ ] Route `/odds/prices`, `/odds/book` and `/odds/outcomes` by prefix. `/odds/outcomes` splits a mixed list between the two venues.
- [ ] Cheap `change1w`/`change1m`: if the history for a shown market is already cached, fill them from it; otherwise leave them `null`. No extra calls on the live page.

## Phase 2: Storage (portfolio-service)

### Task 5: Migration and route validation

Files: create `src/db/migrations/014_odds_venue.sql`. Modify `routes/odds.ts` and `routes/odds.test.ts`.

- [ ] Add the column: `ALTER TABLE odds_markets ADD COLUMN venue text NOT NULL DEFAULT 'polymarket';`. Existing rows read as Polymarket.
- [ ] Update `marketSchema` in `routes/odds.ts`:
  - Add `venue: z.enum(['polymarket','kalshi']).default('polymarket')`.
  - Widen `id` to `^\d{1,20}$` or `^kalshi:[A-Z0-9._-]{1,100}$`, and `token` to digits or the `kalshi:` form.
  - Write `venue` on insert and return it from `/odds`, `/odds/companies` and `/odds/calibration`.
- [ ] Widen the `/odds/prices` and `/odds/outcomes` body regexes the same way.
- [ ] Topic meta: allow optional `warnings` in `snapshotSchema`, but don't store it. The night is still saved, and `snapshot.ts` reports the warnings.
- [ ] Tests:
  - A Kalshi market round-trips with `venue`, a prefixed id and a prefixed token.
  - A legacy row reads back as Polymarket.
  - A bad prefix is rejected.
  - Calibration mixes both venues.

### Task 6: Nightly snapshot

File: `services/web-api/src/scripts/snapshot.ts`.

- [ ] `tokensIn` already collects every token, and the prefixed ones flow through the same `/api/nightly/odds/prices` route. Lower the history pool from 6 to 4 to respect Kalshi's unknown limit.
- [ ] Add topic `warnings` to `failed[]` as `odds topic <id> (kalshi: …)`, so a Kalshi outage shows in `status.txt` without failing the night.
- [ ] `/odds/unsettled` already returns prefixed ids, so the outcomes step needs no change beyond the route split in Task 4.

## Phase 3: Odds page and stock page (web-frontend)

### Task 7: Schema and model

Files: `services/oddsSchema.ts`, `components/odds/oddsModel.ts`, `components/odds/oddsModel.test.ts`.

- [ ] Add `venue: z.enum(['polymarket','kalshi']).nullish()` to the schema. Absent means Polymarket.
- [ ] Make `usLinkRequests` and `browseUrl` skip Kalshi bets. The polymarket.us lookup is only for polymarket.com links.
- [ ] Add a `venueOf(m)` helper and a venue filter in `filterTopics`.
- [ ] `calibrate` takes an optional venue, to give one Brier score per venue.
- [ ] Tests for each of these.

### Task 8: UI

Files: `pages/Odds.tsx`, `components/stock/CompanyOdds.tsx`.

- [ ] Add a small venue badge on every card ("Kalshi" / "Polymarket"), with the existing "Thin" flag next to it.
- [ ] Add a filter: All / Polymarket / Kalshi, next to the existing search.
- [ ] Calibration section: one Brier score per venue, or both together.
- [ ] Update the page subtitle and the "Bets that name a company" sub-text to name both venues.
- [ ] Add a guard test only if a page starts reacting to the Learning/Detailed switch (`modePages.ts` rule).

## Phase 4: Side by side (optional; build last, drop if fuzzy)

### Task 9: The same bet on both venues

- [ ] Only for curated pairs where matching is unambiguous:
  - **Fed meeting:** normalise the bucket labels to cut / hold / hike and a bps figure, and accept the pair when the meeting dates fall within 1 day of each other.
  - **Recession year:** accept the pair when the year matches.
- [ ] Show one row per outcome with both prices and the gap in points. A gap of 5 points or more is highlighted as "venues disagree".
- [ ] This is pure model code with tests. There is no generic fuzzy title matching: a wrong pair is worse than none.

## Phase 5: Docs and rollout

### Task 10: Docs

- [ ] Add a `docs/DATA-SOURCES.md` section, "Kalshi odds", parallel to the Polymarket one. It covers:
  - the endpoints, no key, and the rate-limit stance
  - the series list
  - the field mapping (volume counted in contracts, open interest used as the liquidity figure)
  - the `kalshi:` id and token scheme
  - the terms findings from the gate
  - "do not publish stored odds".
- [ ] Update the Polymarket section's line "Seven topics are searched" for the new topics, and `docs/PORTFOLIO-APP.md` if it lists the odds tables.

### Task 11: Verify

- [ ] Tests and checks:
  - web-api: `npx vitest run`, `npx tsc --noEmit`, `npm run lint`.
  - portfolio-service: `npm test` with the database credentials, and `npx tsc --noEmit -p .`.
  - web-frontend: `npm test`, `npx tsc --noEmit -p .`, `npm run lint`.
- [ ] Rebuild with `.\tools\compose.ps1 up -d --build web-api portfolio-service web-frontend`. The migration runs at service start.
- [ ] Live checks:
  - `/api/nightly/odds` shows Kalshi markets in `fed`, `recession`, `inflation`, `yields`, `jobs` and `stocks`.
  - `/api/nightly/stock/NVDA/odds` includes `KXNVDAREV` / `KXEARNINGSMENTIONNVDA` bets.
  - `/api/nightly/odds/prices?token=kalshi:…` returns about 30 points.
- [ ] Run `npm run snapshot <latest night>` (web-api). The odds rows should carry `venue='kalshi'`, `odds_prices` should hold the `kalshi:` tokens, and there should be no new warnings.
- [ ] Open the Odds page and a stock page on port 38400 and check the badges, the filter, the links (kalshi.com series pages) and "Show depth" on a Kalshi card.
- [ ] Watch the next nightly `status.txt` for odds warnings.

## Phase 6 (later, separate plan): odds as analyst evidence

Not part of this branch.
- Give every analysis a short "what markets price" block: the Fed's next meeting, CPI, recession and the S&P range.
- Give company analyses that company's EPS and revenue bets.
- Pass the block through `service-digests.ts`, with the data-quality guard marking thin markets as weak evidence.
- Measure it with an `ANALYSIS_ADJUSTMENTS` flag (`odds`) and `tools/trace-stance.py` before it becomes the default.

## Risks

- **Terms:** unknown until the gate is done; this may limit the feature to the live view.
- **Unpublished rate limit:** mitigated by the cache, the concurrency cap and backoff. The nightly run makes about 100–200 Kalshi calls.
- **Series churn:** Kalshi renames series; the old `CPI` became `KXCPI`. A series with no open events just yields nothing. Task 1's check is worth re-running every few months.
- **Thin company bets:** most per-company markets are under $10K and will show "Thin". They are still informative near earnings.
- **Volume is not comparable across venues:** Kalshi counts contracts at $1 face, Polymarket counts dollars traded. The page shows the figures per card and never sums them across venues.
