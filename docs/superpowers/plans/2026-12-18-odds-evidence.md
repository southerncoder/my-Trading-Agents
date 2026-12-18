# Odds as Analyst Evidence

Phase 6 of [the Kalshi plan](2026-12-18-kalshi-odds.md). The odds already collected for the app are given to the analysts, behind a switch, and measured before anything becomes the default.

## Rules

- **Collected odds stay on your machine.** A cloud model would receive them in its prompt, so the block is left out unless every configured model is local (`cloudModelReason` in `odds-context.ts`; anything it does not recognise counts as cloud). Keep `GRAPHITI_LLM_MODEL` and `REVIEW_MODEL` local too when you use it: they read text written by the analysts.
- **Off by default, and not part of `all`.** Set `ANALYSIS_ADJUSTMENTS=all,odds`.
- **No hindsight.** Only today's odds can be read, so an analysis of an older date gets none.
- **Extra evidence, never required.** A missing block is empty and cannot trip the data-quality guard.

## What each analyst gets

- Market Analyst, next to the macro backdrop: the Fed's next decision, the next CPI print (headline and core), a US recession (only bets with at least 60 days left), and the S&P 500's year end, from each venue that has them.
- News Analyst: the company's own revenue, earnings and guidance bets.
- Every line states the venue, when it settles and how much was traded. Thin markets are left out, so most companies get nothing until their results are close. The Kalshi plan had them marked as weak evidence, but in a trial run the models read "thin" as doubt about the company and argued from it.

## Steps

- [x] `odds-context.ts`, the `odds` switch, both analysts, tests.
- [ ] Measure with local models: the same tickers and repeats with and without odds, close together in time.

  ```powershell
  .\tools\eval-decisions.ps1 -Tickers NVDA,KO,JPM -Repeats 3 -ModelProfile local -Adjustments all
  .\tools\eval-decisions.ps1 -Tickers NVDA,KO,JPM -Repeats 3 -ModelProfile local -Adjustments all,odds
  python tools/trace-stance.py logs/eval/<first> logs/eval/<second>
  ```

- [ ] Keep it only if decisions stay as stable as without it, reports cite the odds correctly (right number, `[odds]` tag, no claims the odds do not support), and "wait" does not become more common for no reason.
