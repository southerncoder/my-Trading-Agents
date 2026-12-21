# Model Committee Plan: Stopped After Measuring

**Date:** 2026-12-19 (revised the same day after a review against the archived runs)
**Branch:** `feature/by-committee`
**Status: committee stopped.** A 30-case replay did not pass the gate: bringing in other models, by vote or by confirmation, made the PM's answers less steady, and temperature 0 was about as steady as three votes at a third of the calls. Task 1 is done for the PM. Task 2 will not be built.

**What matters more:** scored over every mature nightly call, the PM's "buy now" calls trailed the stocks it chose not to buy, and trailed both controls. Nearly all of those calls came from an earlier PM model, so the current one is still unproven. Work on which stocks it buys comes before any more work on steadiness.

**Goal:** find out whether a second opinion (another model, more samples, or an outside source) makes the Portfolio Manager's (PM) calls steadier without making them worse, and build only the version that proves it.

## What changed in this revision

The first version built configuration, a runner, an aggregator and an audit trail, and only then measured. This one replays archived nights first. Reasons:

1. **The PM is only part of the instability.** Repeated runs also differ in the market, Research Manager and Trader stages. A PM committee inherits those differences.
2. **The old gate could be passed by trading less.** Most calls are already HOLD and a split vote also becomes HOLD, so flip rate falls for any voting rule, useful or not. Flip rate now counts only next to the buy rate and the return of the buys.
3. **BUY/HOLD/SELL is the wrong thing to vote on.** Most calls are "buy if the price reaches X", recorded as HOLD. Votes are on intent: `long_now`, `long_wait`, `none`, `reduce`, `short_now`, `short_wait`.
4. **The temperature setting never reaches the model** (see Task 1). Some of the instability may be an ordinary bug.

## Constraints

- Paper analysis only. Never real orders.
- Public repository: no model names, collected data or measured results in committed files. Results stay in `logs/replay/`.
- Models come only from `docker/secrets/model-profiles.json`. A missing, placeholder or duplicate model is an error; never substitute one.
- `data/ledger/` is append-only.
- The data-quality guard stays last. No vote, from a model or an outside source, can outvote missing core data.
- With every new setting off, behavior is exactly as today.

## Outside opinions: control, not vote

Question: the feeds carry verdicts on specific stocks, so could they be an extra vote or a control layer?

| Source | What it says | Already seen by the agents? | Use |
|---|---|---|---|
| Analyst consensus (Yahoo rating and target; Finnhub and Alpha Vantage counts) | Strong buy to sell | Yes: Finnhub and Alpha Vantage feed the Fundamentals Analyst | Control and disagreement flag |
| SentiSense score | -100 to +100 crowd mood | Yes: Social Analyst | Already stored as a layer verdict; score it |
| Upgrade, downgrade and target headlines | Dated events | Yes, when in the news digest | Keep as news |
| Yahoo rating-change history | Dated, by firm | No | Not usable: it lags by weeks and fails validation for many tickers |
| Insider trades (Form 4) | Open-market buys and sells | Yes: Fundamentals Analyst | Keep as evidence |

**Not a vote**, because:

- It is not independent. The agents have read most of it, so counting it again counts it twice.
- The consensus is a buy for nearly every stock on the list and rarely changes. It would act as a permanent BUY vote, not a nightly opinion.
- An event study of rating changes on the watchlist (entry at the first close after the change, returns against SPY) found no dependable edge for upgrades or downgrades at 5 or 20 sessions.

**Useful as a control**, in two ways:

1. **Benchmark.** The replay scores "buy whatever the consensus rates a buy" and "buy everything" beside every model setup. If the agents cannot beat these, more agents are not the answer.
2. **Disagreement flag (Task 3).** Record when a new position goes against the consensus. Show it and score it. Let it block a call only if flagged calls prove worse over enough different stocks; the early sign of this rests on very few stocks.

## Setups compared

| Setup | Calls per decision | Question |
|---|---:|---|
| `single` | 1 | Today's behavior |
| `temp0` | 1 | Is it just sampling noise? |
| `same x3` | 3 | Do more samples help? |
| `cross x3` | 3 | Do different models help more than more samples? |
| `confirm` | 1, plus 1 for new positions | Is checking only the risky calls enough? |
| `street`, `buy all` | 0 | Controls |

Voting rules (`src/committee/ballots.ts`): more than half of all configured members must share an intent, otherwise no trade. An unreadable memo abstains and does not lower the bar. `confirm` can only turn a new position into no trade; exits never need confirmation.

## Task 0: Replay (built, full run pending)

- [x] Voting rules as pure functions, with tests in `tests/workflow/committee-ballots.test.ts`.
- [x] `tools/replay-pm.ps1` and `services/trading-agents/scripts/replay-pm.ts`: rebuild the PM's inputs from the run archive, collect 12 answers per case, and score every setup from the same answers.
- [x] Run on 30 cases, the first stage. The rest was skipped: no cross-model setup was close to passing. To repeat: `.\tools\replay-pm.ps1 -Profiles <a>,<b>,<c> -Cases 100`. Interrupted runs continue with `-Resume <folder>`.
- [x] Decided with the gate below: stop.

Limits to keep in mind: the replay holds the analysts, Trader and risk team fixed, so it measures the PM stage only. It uses today's PM prompt on older reports. Nearby nights on one stock are not separate evidence, so the report resamples by ticker.

### Gate

Choose the cheapest setup that meets all of these against `single`:

1. Flip rate at least a third lower.
2. Buy rate no more than a quarter lower. Otherwise it is only trading less.
3. Average 5-session return of its buys against SPY no worse than `single`.
4. It reads as many answers as `single` does.

A cross-model setup must also beat both `temp0` and `same x3` on flip rate. If nothing passes, record that and stop.

Return differences will probably sit inside the noise at this sample size. Treat condition 3 as a check against harm, not as proof of profit.

## Task 1: Make the model settings real

`AgentFactory.createLLM()` set a temperature and a token limit, but `VercelAISDKLangChainWrapper` sent neither, so every agent ran at the model's own defaults. The temperature is now sent when an agent has one.

- [x] Send the temperature inside Ollama's `options`. The provider package puts its own `temperature` setting at the top level of the request, where Ollama's chat API does not read it.
- [x] Include the temperature in `ModelProvider`'s cache key, so agents that share a model do not share a temperature.
- [x] The 2000-token limit is raised to 256000 and sent: `num_predict` in Ollama's options, `maxOutputTokens` for other providers, and included in `ModelProvider`'s cache key. Long replies (such as the PM's JSON) can no longer be cut off by a token cap.
- [x] Test the request body against a fake local server (`tests/workflow/model-temperature.test.ts`).
- [x] The PM runs at temperature 0 (`AGENT_TEMPERATURE` in `src/config/agent-models.ts`). Changing the other agents is a separate measured change, because it alters every nightly call.

## Task 2: Build the winner (stopped: the gate did not pass)

Kept for reference only.

- **`temp0` wins:** Task 1 is the whole change.
- **`confirm` wins:** add one optional agent, `portfolio_manager_second`, to the existing `agents` block. It runs after the PM and only for new positions.
- **A vote wins:** add an optional list of three members for the PM, passed through Compose as JSON.

For either of the last two:

- [ ] Wrap the PM behind the same `process(state)` contract in `src/graph/agent-factory.ts`; do not rewrite the graph.
- [ ] Give each member its own copy of the state, and never another member's answer.
- [ ] Keep one fenced JSON block and the two final lines in the result, so `parseDecision()` and the nightly scripts keep working. Trigger fields come from one member of the winning side, never an average.
- [ ] A failed second model means "not confirmed": no new position, with the reason shown.
- [ ] Save each answer in the private run archive and one short summary in the ledger through the existing writer.
- [ ] Run it in shadow for two weeks (record it, do not act on it) before it changes a call.

## Task 3: Outside-opinion flag

Independent of the committee, and cheap: the nightly row already holds the rating and target.

- [x] Record `street` (`agrees`, `against`, `none`) for new positions, from the consensus rating fetched that night. (`Get-StreetFlag` in `tools/decision-parse.ps1`; new positions only, buy-lean ≤ 2.5 / sell-lean ≥ 3.5 on Yahoo's 1–5 scale, shorts scored the other way round; rating stored in the ledger as `analyst`.)
- [x] Show it beside the call in the brief as context, not as a warning. (Muted `street: …` line under the verdict in `brief-viewer.html`, new positions only.)
- [x] Add it as a group in the scorecard. (`tools/score-ledger.ps1`, "New positions vs the street"; rows from before the flag existed are skipped.)
- [ ] Review once there are at least 30 flagged calls on at least 15 different stocks.

## Task 4: Different models by role

Needs no code. The `agents` block can already give the bull and bear researchers different models, or the PM a different one from the Trader. This reaches the upstream differences a PM committee cannot.

- [ ] Compare with `tools/eval-decisions.ps1` on full runs, one change at a time.

## Dropped

Probability fields, entropy, five-member committees, debate, an LLM judge, learned weights, committees for other agents, and a ballot-viewing page. Reconsider only if a PM setup passes the gate and later holds up on live calls.

## Verification

```powershell
cd services/trading-agents
npx vite-node tests/workflow/committee-ballots.test.ts
npm run type-check; npm run lint; npm test; npm run build
```

Reviewers should try to break these cases: a three-way split, an unreadable memo, a failed member, a pending buy counted as HOLD, an exit held up by confirmation, and unanimous agreement on missing data.

## Research notes to carry into design

### What supports the idea

- [Self-Consistency Improves Chain of Thought Reasoning in Language Models](https://arxiv.org/abs/2203.11171) samples diverse reasoning paths and selects a consistent answer. It uses one model with multiple samples, so it is a baseline—not proof that different models will help.
- [Improving Factuality and Reasoning in Language Models through Multiagent Debate](https://arxiv.org/abs/2305.14325) reports benefits from multiple instances debating. Treat this as motivation for a later controlled experiment, not as a reason to make debate the default.
- [More Agents Is All You Need](https://arxiv.org/abs/2402.05120) reports gains from sampling and voting over multiple instantiated agents. It does not establish trading value or remove the need to measure correlated failures.
- [Calibrating Large Language Models with Sample Consistency](https://arxiv.org/abs/2402.13904) uses agreement, entropy and related consistency measures to derive calibrated confidence. The calibration is learned/measured; raw vote share is not automatically a probability.

### Why the first version should avoid debate

- [Stop Overvaluing Multi-Agent Debate](https://arxiv.org/abs/2502.08788) evaluated five debate methods across nine benchmarks and four foundation models. Many methods failed to beat Chain-of-Thought or self-consistency despite more inference. Model heterogeneity consistently helped in that study.
- [Voting or Consensus? Decision-Making in Multi-Agent Debate](https://arxiv.org/abs/2502.19130) found voting generally better for reasoning tasks, consensus better for knowledge tasks, and more discussion rounds before voting could hurt. Independent drafting and diversity helped.
- [Talk Isn't Always Cheap](https://arxiv.org/abs/2509.05396) documents conformity/sycophancy failure modes: models can abandon correct answers after seeing peer reasoning, and stronger models being in the majority does not guarantee a good outcome.

**Design consequence:** collect independent ballots before any optional critique. If debate is later tested, compare “independent vote” against “independent draft -> one critique -> final vote” on the same inputs and with the same call budget where possible.

### Why agreement is not enough

- [When Does Combining Language Models Help?](https://arxiv.org/abs/2606.27288) studies 67 models and emphasizes the all-models-fail-together ceiling. Ensemble gains come from complementary failures, not raw member count. This is a 2026 preprint, not trading evidence.
- [Leveraging Large Language Models for Institutional Portfolio Management: Persona-Based Ensembles](https://arxiv.org/abs/2411.19515) is closer to finance but varies personas rather than establishing distinct-model voting. Its results are regime-dependent.
- [LLM-Blender](https://arxiv.org/abs/2306.02561) ranks and fuses candidate responses instead of exact-voting whole documents. That is more relevant to analyst prose, where two reports can agree semantically while differing textually.

**Design consequence:** measure per-member and joint failure on the project's own tasks. Do not use “all five agreed” as a substitute for calibrated probability or evidence validation.

---

## 2026-12-20: Replay batch 2 and the "neutral prompt" verdict

Second batch run the same way as the first (point-in-time, both arms, same 16 hash-selected tickers, arm order alternated), two new dates: 2026-04-29 and 2026-11-25. Scorer: `logs/eval/score-replay.py` (combines both batches; not committed).

Combined across 4 dates / 64 pairs:

| arm | BUYs (64 runs) | avg vs SPY | non-BUY avg vs SPY |
|---|---|---|---|
| `all` | 13 (20%) | **+2.04%** | -1.16% |
| `all,neutral` | 3 (all NVDA; 5%) | +0.88% | -0.58% |

Stage stances moved the same direction everywhere (new batch): market 56%->78% wait, RM 75%->78%, trader 66%->81%, PM 75%->97%. 14 decision flips, 12 of them BUY->HOLD under `neutral`; the 12 suppressed buys sum to +30.3% (median ~-0.3%; carried by ORCL +15.3, GOOGL +10.6, PLTR +8.2/+8.0).

**Verdict: `neutral` is rejected.** It does not produce "neutral judgement with judgement retained"; it suppresses acting almost entirely (3/64 buys) and gives back realised gains versus `all`. Confidence stayed flat at 0.5-0.62 in both arms of both batches. Committing to this finding: the `neutral` adjustment stays off by default; do not promote it.

New replay caveats: both batches are the same 16 tickers (large-cap US), 4 dates in 2026, 5-session horizon only. NVDA dominates the neutral arm's buys; ORCL/GOOGL/PLTR dominate `all`'s. Treat as directional, not proof.

## 2026-12-20: Research on prompt bias (paperswithcode endpoint dead; searched arXiv + huggingface.co/papers directly)

Question investigated: is there a wording that yields "judgement on the facts, without bias", or is bias inherent but measurable?

**Answer: no wording fixes it.** Every documented effect is structural and has a procedural countermeasure and a measurement. Relevant findings:

- **Herding on embedded human ratings** — Fin-Bias (2605.09106): 8,868 real analyst reports; LLMs herd toward the analyst rating shown to them, even fakes. Removing/flagging the human-opinion component restores independent answers, sometimes beating humans. -> directly actionable: strip or fence the consensus line; measure flip rate vs. with it present.
- **Anchoring** — 2505.15392 (SynAnchors): anchoring exists in LLMs at shallow layers, "cannot be eliminated by conventional strategies"; explicit reasoning helps some. Practical rule: put numbers/opinions after the model's own read, or strip them; never ask for a view after showing a target price.
- **Order/position bias** — 2406.07791, 2603.08091 (JudgeBiasBench, 12 bias types, judges measurably biased): verdicts depend on which case is read first/last. Fix: randomise order, require verdict to survive a swap.
- **Sycophancy / conformity** — 2503.11656, 2506.12301, 2509.05396: models drift toward stated peers/users across turns. Debate rounds make this worse: early dissent suppressed. Fix: independent drafts first, then one critique; or skip debate (already the committee conclusion).
- **Correlated errors across "independent" models** — 2611.38503 ("Unanimously Bullish"): unanimous calls are ~97% buys; errors correlate at rho=0.96; voting adds ~nothing. Matches our committee result. Also: most of any such edge comes from position sizing/limits, not selection.
- **Miscalibration** — 2409.11540 (LLM forecasts over-extrapolate recent returns, optimistic); 2603.01239 (multi-turn drift). Our own 0.55-0.62 flat confidence band is a symptom. Raw LLM confidence must not be displayed as probability.
- **Evidence vs verdict order** — 2605.23970 ("proof before preference"): judges rationalise pre-committed preferences; separating evidence-listing from verdict measurably improves cue-invariance. Maps to: analysts quote evidence before any stance line; PM must list facts, then counter-case, then decide.
- **Lost in the middle** — 2307.03172: long contexts bury the middle. The PM's memo must be short, risks bulleted, evidence up top.
- **Benchmarking honesty** — 2611.18934 (91-paper audit) and 2611.19530 ("LLM agents earn beta, not alpha"; sector-matched random does as well): any future claim about "judgement" must beat sector-matched random and survive costs, or it is beta.
- **Analyst consensus visibility** — Alpha Vantage OVERVIEW and Finnhub recommendations are **live-only** (gated by `isLiveDate` in vendor-blocks.ts). Point-in-time replays never saw them. So the herding question can only be tested on live runs, not replays.

### Role-by-role target state (not implemented unless marked)

- Market / Social / News / Fundamentals analysts: output = facts for and against, no verdict (already close); Fundamentals: instructor the model to separate filing-derived facts from the "analyst consensus" line, or hide it (see experiment A).
- Bull/Bear: each must steelman the other side first ("The strongest argument against my thesis is..."). Cheap, testable.
- Research Manager: judge the cases, not the speakers; randomise case order per run; verdict must survive an order swap or be marked `contested`.
- Trader: state own view before reading upstream stance lines (break anchoring); "pass" is a complete answer.
- Risk team: keep, but all three cite the same fact sheet (disagreement = weighting, not different facts).
- Portfolio Manager: evidence list -> counter-case -> verdict, in that order; explicit PASS option; confidence as low/medium/high + "what would change this" rather than a fake-precision decimal; strip/flag consensus input.
- Professor: unchanged (explanation, not judgement).

### Prompt rules that generalise (from the above)

1. Facts first, verdict last; the verdict is a decision, never a summary.
2. Never show a number you want ignored; anchors cannot be "handled", only removed or reordered.
3. Name the trade-off the decision turns on, in one sentence, before the verdict.
4. Pass/abstain is a first-class answer with no penalty wording.
5. Order of presentation is a treatment variable: randomise or swap for anything pairwise.
6. Report calibration, not confidence: bucket stated confidence vs realised outcome.
7. Score against sector-matched random, not only SPY.

## 2026-12-20: Two measuring experiments (agreed with user)

- **Experiment A - consensus-strip A/B (live, ~24 runs).** New `noconsensus` adjustment (`ANALYSIS_ADJUSTMENTS=all,noconsensus`) strips only the human-opinion lines: Finnhub "Analyst recommendations" line and Alpha Vantage's "Analyst target price / ratings" tail. Everything else (earnings, insiders, valuation) untouched. Same 12 tickers and protocol as the `neutral` run; arms interleaved. **Pre-registered readout** (before any results): primary = decision flip rate and BUY count per arm; secondary = per-stage stance and any consensus reference in reason text. No new BUY criteria, no peeking and tuning. If flips are ~0, consensus is not load-bearing in this pipeline and the Fin-Bias mitigation can stop at "flag it"; if flips cluster on the fundamental-analysis stage, strip or fence it by default.
- **Experiment B - confidence calibration (no new runs).** Add to `score-ledger.ps1`: BUY/enter_now calls bucketed by stated confidence, per bucket N / avg raw return / % positive, plus overall stance-vs-outcome table; reuse the existing per-ticker quote fetch. Goal: replace the meaningless 0.55-0.62 band with a measured table, and check whether top band beats coin-flip. SPY-relative variant optional later (per-day SPY fetch needed).

### Standing list after this

- Fix or accept as-is the RL-style flat confidence (anything the PM says lands at ~0.55-0.62) - measurable via Experiment B.
- Order-swap the Research Manager debate once; count verdict flips. (Not started.)
- Sector-matched random baseline for any "beats the market" claim. (Not started.)
- Keep `street` flag (Task 3) recording; needs >=30 flagged new positions across >=15 tickers before review.

### Experiment B result: confidence is not information (2026-12-20)

Added to `score-ledger.ps1` ("Confidence calibration" table: actionable calls only, hit = price moved the way the call needed; raw returns, not SPY-adjusted):

| Band | N | Hit rate | Avg raw return |
|---|---|---|---|
| <0.50 | 2 | 0% | +0.5% |
| 0.50-0.55 | 1 | 100% | +2.72% |
| 0.55-0.60 | 20 | 55% | +2.42% |
| 0.60-0.70 | 115 | 45% | +0.06% |
| >=0.70 | 6 | 50% | +4.87% |

Overall: N=144 actionable calls, mean confidence 0.63, hit rate 47%. The bulk band (0.60-0.70, 115 of 144 calls) sits below coin-flip accuracy. Stated confidence carries no information in this ledger; displaying it as if it meant something is worse than not displaying it. Also visible: "Buy now" calls average -0.06% (120 calls, 50% up) vs "Buy if price reaches trigger" +1.34% (444 calls, 49% up) — waiting has not been the weak link.

Action: treat any confidence-based sizing/weighting as unproven; if a display is wanted, show the measured table, not the raw number. A nicer version would use SPY-adjusted 5-session returns instead of raw since-call returns; needs per-call entry-date SPY prices (not yet wired).

### Experiment A: consensus-strip A/B (implementation notes)

`noconsensus` adjustment (alongside `neutral`, off by default; not in `all`). Strips analyst opinions at all three injection points:
- Yahoo `financialData` via `get_fundamentals` tool: target price/mean/median/high/low, recommendationMean/Key, numberOfAnalystOpinions (deep key strip in `src/agents/base/analyst-opinions.ts`, applied in the tool used by the Fundamentals analyst).
- Finnhub "Analyst recommendations" line replaced with a withheld note; earnings and insider data kept.
- Alpha Vantage overview: "Analyst target price / ratings" bullet removed; valuation/profitability kept.

Everything else untouched (SEC filings, insider trades, EPS vs estimate stay). Implemented in `vendor-blocks.ts`, `agent-factory.ts`, `analyst-opinions.ts`; unit test `tests/workflow/analyst-opinions.test.ts`; documented in AGENTS.md. Live A/B (12 tickers, both arms, same tickers and protocol as the neutral run) in `logs/eval/20261220-consensus/`; results pending at time of writing.

**2026-12-20: first attempt invalid.** The model provider answered "Too Many Requests", analyses fell through to missing data and every finished run returned the forced HOLD 0.3. Nothing from `logs/eval/20261220-consensus/` can be compared. Rerun all 24 once the usage limit has reset, and check each log's "Data quality" line (market, news and fundamentals true) before counting it.

**2026-12-21: rerun valid (24/24).** All 24 logs have market, news and fundamentals true. `all` made 5 BUYs, `noconsensus` 2; 5 of 12 tickers flipped (4 BUY->HOLD, 1 HOLD->BUY). Four of the five flips first differ at the Market Analyst stage, one at the Trader; the Market Analyst never sees the stripped lines (only the price cross-check), so those swings are run-to-run variance. Wait share by stage (market/rm/trader/pm): 25/83/50/58% (`all`) vs 50/75/67/83% (`noconsensus`). No PM reason text in either arm mentions consensus, ratings or the street. A single run per arm cannot separate the strip's effect from sampling noise; decide on flips only with repeats per arm.
