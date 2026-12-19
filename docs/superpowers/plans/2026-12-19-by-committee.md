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
- [ ] The 2000-token limit is still not sent, on purpose: the PM's JSON comes last, so a limit could cut it off. Measure memo lengths first.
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

- [ ] Record `street` (`agrees`, `against`, `none`) for new positions, from the consensus rating fetched that night.
- [ ] Show it beside the call in the brief as context, not as a warning.
- [ ] Add it as a group in the scorecard.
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
