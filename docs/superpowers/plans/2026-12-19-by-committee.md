# Independent Model Committees Implementation Plan

> **For agentic workers:** implement this plan task-by-task with test-first changes. Do not start with all agents or multi-round debate. The recommended first deliverable is a three-model, independent-ballot Portfolio Manager pilot whose value can be measured against the existing single-model path.

**Date:** 2026-12-19
**Branch:** `feature/by-committee`
**Base:** `main` at `feacd10` (`Size calls against a real paper portfolio (#119)`)
**Status:** planning only; no implementation has been done on this branch
**Goal:** add an optional committee mode in which 3-5 different models independently assess the same frozen evidence, their structured opinions are aggregated deterministically, and every ballot remains auditable. The immediate motivation is reducing single-model decision variance without allowing one model—or a persuasive but wrong majority—to dictate a call unchecked.

## Executive handoff

Build the smallest useful experiment first:

1. Three models for the Portfolio Manager (PM), equal weights, one independent invocation per model.
2. No peer visibility and no debate/judge round.
3. Strict majority of the configured three ballots for BUY/HOLD/SELL; no majority means no new entry.
4. Preserve the existing single-model path unchanged when committee mode is off.
5. Log every raw ballot, parsed ballot, failure, timing and aggregate. Keep raw artifacts in `logs/` or `data/`; never commit them.
6. Compare against the best single model and the existing PM on the same frozen inputs before expanding to other agents.

The arXiv literature supports independent sampling/voting as an experiment. It does **not** establish that agreement is a calibrated probability, that debate reliably helps, or that committees improve trading returns. Model errors can be correlated, and debate can turn correct answers into incorrect ones through conformity.

### Effort estimate

Assumptions: one engineer familiar with the repo, one provider, CLI/configuration only, no new provider integration and no web UI.

| Scope | Estimate |
|---|---:|
| PM-only, three independent voters, tests, logging and evaluation hook | 4-6 development days |
| Add Research Manager, Trader and the three risk agents | 10-15 days total |
| Add four analyst committees, compact report handoff, full audit/failure handling and nightly integration | 20-30 days total |
| Learned weighting/calibration | +5-10 days, plus enough forward outcomes |
| Cross-provider member configuration/credentials | +2-4 days |
| Web ballot-inspection UI | +3-5 days |

Do not interpret these as “3-5x model calls = 3-5x development time.” Most of the work is output contracts, state handling, failure semantics, persistence and evaluation.

## Global constraints

- **Paper analysis only.** Never add broker execution or real orders.
- This is a **public repository**. Never commit real model names, keys, hostnames, personal paths, collected prices/news/analyses, decisions, portfolios, run reports or screenshots. Use placeholders such as `<model-a>` in committed examples and tests.
- Model settings come from the gitignored `docker/secrets/model-profiles.json`; copy `tools/model-profiles.example.json`. A missing or placeholder model must stop with an error. Do not add a built-in model or silently substitute another member.
- Committee mode is optional. Its absence must preserve today's behavior. Once enabled, incomplete/duplicate/invalid committee configuration is an error, not a reason to fall back to a single model.
- Keep `data/ledger/` append-only. Never rewrite historical decisions or runs.
- Raw committee artifacts are collected data: write only under `logs/`, `data/`, `results/` or `exports/`. Test fixtures must be hand-written, never copied from a real run.
- Preserve the existing evidence and data-quality guards. A majority must never outvote missing core data or unsupported figures.
- Production TypeScript uses `createLogger`, not `console.*` (CLI output excepted). Imports remain extensionless TypeScript; tests import `src/`, never `dist/`.
- The container runs `dist/`. Build and recreate `trading-agents` before manual verification. Use `tools/compose.ps1`, not plain `docker compose`.
- Shell is Windows PowerShell 5.1. Remember that `-File` flattens string-array parameters and native stderr can throw under `$ErrorActionPreference = 'Stop'`.
- Run the service type-check, lint and tests before calling work done. If making commits, follow the repository's attribution and privacy-hook requirements.

## Current architecture and why it matters

| Area | Current behavior | Committee implication |
|---|---|---|
| `services/trading-agents/src/config/agent-models.ts:20` | `agentModel()` returns one string, with per-agent/group/shared precedence | Add a separate committee resolver; keep `agentModel()` compatible |
| `services/trading-agents/src/graph/agent-factory.ts:313-342` | `AgentFactory.createLLM()` resolves one provider and one model per agent | Add a multi-model construction path; the live graph uses this class |
| `services/trading-agents/src/graph/langgraph-working.ts:131-167` | A node awaits one agent and calls `process()` once | A committee wrapper can implement the same node contract and avoid a graph rewrite |
| `services/trading-agents/src/graph/langgraph-working.ts:170-206` | Analysts, researchers, RM, Trader, risk agents, PM and educational agents are separate nodes | Committees must be selected per node/role, not globally across roles |
| `services/trading-agents/src/graph/langgraph-working.ts:226-273` | Analysts run sequentially; bull/bear and risk roles feed their respective judges | “Conceptually parallel” comments do not mean concurrent execution today |
| `services/trading-agents/src/agents/base/decision-parser.ts:83-126` | Parses PM JSON/lines, defaults missing output to HOLD 0.3, and enforces `decision`/`action_now` consistency | Reuse this normalization; a `source === 'default'` ballot must be an abstention, not a genuine HOLD vote |
| `services/trading-agents/src/agents/risk-mgmt/portfolio-manager.ts:232-240` | PM emits JSON plus final decision/confidence lines | Easiest existing structured ballot; additive probability fields can be introduced here |
| `services/trading-agents/src/graph/enhanced-trading-graph.ts:521-565` | Reads PM output, applies the data-quality guard, then sizes the call | Aggregate before this point and leave the guard/sizing authoritative |
| `tools/model-profile.ps1:16-23,58-65` | Resolves one model per agent and emits one environment value per agent | Extend validation and serialization without breaking existing profiles/tests |
| `docker-compose.yml:239-261` | Passes shared/per-agent single-model settings into the container | Pass committee configuration explicitly; recreate the container after profile changes |
| `tools/eval-decisions.ps1` | Repeats live analyses and summarizes decision/confidence spread | Useful baseline, but frozen/replayed states are needed for a fair committee comparison |
| `tools/score-ledger.ps1` | Scores forward returns, confidence bands, wait/trigger outcomes | Extend for committee metadata and proper probability scoring |

Two cautions for the implementer:

- The live LangGraph path imports `AgentFactory` from `src/graph/agent-factory.ts`. Do not implement only in `src/factory/enhanced-agent-factory.ts` and assume the nightly path is covered.
- `parseDecision()` is deliberately forgiving for a single PM. A committee cannot inherit that forgiveness silently: malformed output must not become a HOLD ballot. Reuse the parser, then inspect `source`, `downgradeReason` and required fields.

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

## Proposed product behavior

### Scope levels

Implement only `off` and `pm` in the first release. Later levels are design direction, not permission to build everything now.

- `off`: existing single-model behavior.
- `pm`: PM committee only.
- `core` (later): Research Manager, Trader, risky/safe/neutral analysts and PM.
- `all` (later): `core` plus market/social/news/fundamentals analyst committees.

Keep Professor, Professor Illustrator and Learning Trader single-model initially. Educational prose does not need an action vote, and the PM's structured decision remains the nightly pipeline's source of truth.

### Configuration direction

Keep the existing `agents: { "<agent>": "<model>" }` form valid. Add committee configuration separately, for example:

```json
{
  "profiles": {
    "<profile>": {
      "fast": "<model>",
      "decision": "<model>",
      "memory": "<model>",
      "embedding": "<model>",
      "committees": {
        "portfolio_manager": ["<model-a>", "<model-b>", "<model-c>"]
      }
    }
  }
}
```

This is a schema sketch, not a committed example. The implementation should choose one serialization from `tools/model-profile.ps1` through Compose into the service, preferably a JSON environment value rather than a delimiter that could collide with model identifiers.

Validation requirements:

- PM pilot: exactly three distinct, non-placeholder members.
- Later action-voting committees: prefer three or five. Four is valid only if the no-majority behavior is intentional; never break a tie randomly.
- Every configured member must resolve. No silent replacement, deduplication, single-model fallback or “best available” behavior.
- Same-provider members are the MVP assumption. If members need different providers, represent a member as `{ "provider": "<provider>", "model": "<model>" }` and resolve credentials/base URLs per member through the existing provider utilities.
- A CLI override may select a named profile, but should not bypass committee validation.
- Preserve `agentModel()` and all current single-model precedence tests.

### Committee execution

For the PM pilot, prefer a `PortfolioManagerCommittee` wrapper implementing the existing agent `process(state)` contract over a broad LangGraph rewrite.

Suggested modules:

- `services/trading-agents/src/committee/types.ts` — ballot, aggregate, config and audit types.
- `services/trading-agents/src/committee/ballot.ts` — member-output validation/normalization.
- `services/trading-agents/src/committee/aggregate.ts` — pure deterministic aggregation.
- `services/trading-agents/src/committee/runner.ts` — independent invocation, timeout/error collection and audit records.
- `services/trading-agents/src/committee/portfolio-manager-committee.ts` — PM-specific state/report integration.

Execution rules:

1. Freeze the input state before invoking members. Each member receives equivalent company, date, evidence, portfolio context and prompt inputs.
2. Clone the state per member, including arrays and nested debate state. No member may see another member's output or mutate shared state.
3. Invoke with `Promise.allSettled` or an equivalent partial-failure collector. Existing per-member resilience wrappers may retry, so record total latency and set an outer committee timeout if needed.
4. Preserve all raw outputs and normalized ballots. Do not merge every member's `messages` array into graph state; that would duplicate downstream context and contaminate later agents.
5. Produce one aggregate PM report and one compact committee metadata object. The aggregate report must remain parseable by the existing nightly scripts and `parseDecision()`.
6. Keep raw rationales/minority reports in the audit artifact. Pass only a compact aggregate report downstream initially.
7. Record model identity privately in run artifacts if useful for evaluation, but keep it out of committed files and public fixtures.

### Ballot contract

Reuse `Action`, `ActionNow` and `ParsedDecision` semantics rather than creating a second action parser. A conceptual ballot contains:

```ts
interface CommitteeBallot {
  memberId: string;
  ok: boolean;                 // transport/invocation succeeded
  parsed: boolean;             // a real decision was parsed, not the HOLD fallback
  decision?: 'BUY' | 'HOLD' | 'SELL';
  probabilities?: { buy: number; hold: number; sell: number };
  confidence?: number;         // member-reported, uncalibrated unless proven otherwise
  actionNow?: 'enter_now' | 'wait_for_trigger' | 'hold_existing' | 'reduce' | 'exit';
  triggerPrice?: number | null;
  triggerType?: 'breakout' | 'pullback' | 'event' | null;
  walkAwayPrice?: number | null;
  rationale?: string;
  keyRisks: string[];
  dataGaps: string[];
  evidenceRefs: string[];
  source?: 'json' | 'lines' | 'default';
  downgradeReason?: string;
  latencyMs?: number;
  error?: string;
}
```

Important details:

- `source === 'default'` means malformed/missing member output: mark `parsed: false` and abstain. Do not count the parser's conservative single-agent HOLD fallback as a vote.
- Apply the existing `decision`/`action_now` consistency normalization to each member before aggregation. A member saying BUY with `wait_for_trigger` is a pending intent, not an immediate BUY vote.
- Probability fields are additive to the PM JSON contract. They must be finite, non-negative and normalizable. If absent/invalid, omit them; never derive a distribution by pretending confidence is `P(BUY)`.
- Keep raw text out of the compact ballot passed downstream, but retain it in the private audit artifact.

### Deterministic aggregation

Use one pure, well-tested aggregator. The initial policy should be:

1. **Quorum:** require a majority of configured members to produce valid parsed ballots (`2/3` or `3/5`). Transport success without a valid ballot does not count toward quorum.
2. **Action:** require the winning action to reach a majority of the *configured* committee (`2/3` or `3/5`). This prevents failed members from lowering the bar. If quorum fails or no action reaches the threshold, emit no-new-entry/HOLD with an explicit reason.
3. **Ties:** deterministic no-new-entry for the pilot. Never randomize, rotate models or silently choose the most confident member. Existing protective exit/risk logic remains authoritative.
4. **Probabilities:** for valid normalized member distributions, use an equal-weight arithmetic mean and renormalize. Record member count and missing members. Keep this separate from vote share.
5. **Agreement/confidence:** record vote share, normalized entropy and disagreement. Member mean confidence may be displayed only as an uncalibrated diagnostic; do not use it as a probability of profit or to enlarge positions.
6. **Triggers:** aggregate numeric levels only when the winning ballots express compatible intent. For example, use the median of valid breakout triggers with the same trigger type. Mixed breakout/pullback/event intent produces no actionable trigger.
7. **Actionability:** emit `enter_now` only when a majority of the winning ballots also supports immediate entry and the aggregate passes the existing consistency check. Otherwise preserve a valid pending intent or wait; never average incompatible action states into a trade.
8. **Narrative:** deterministically retain the majority rationale and a compact minority/dissent summary. An LLM judge/fuser is out of scope for the pilot.

The aggregate JSON must include enough information to explain the result:

- final decision, confidence/diagnostic label, `action_now`, trigger fields and rationale;
- configured/valid/parsed member counts, quorum status and degraded status;
- action tally and probability mean (if available);
- agreement/entropy and whether a minority disagreed;
- per-member parse/failure summary;
- a clear no-majority/quorum/data-quality reason where applicable.

### Stage-specific aggregation for later phases

Do not turn every agent into an action voter.

- **Analysts:** each role gets its own committee if enabled. Ballots should contain supported facts, evidence references, missing data, scenario probabilities and directional stance. Aggregate within market/social/news/fundamentals; never vote market against news or fundamentals.
- **Bull/Bear researchers:** preserve their opposing roles. A committee may exist inside each role, but do not pool bull and bear outputs as though they answer the same question. Research Manager performs synthesis.
- **Risky/Safe/Neutral:** preserve role diversity. Aggregate within each role or pass compact role-specific risk distributions to the PM; do not majority-vote away the safe analyst's objection.
- **Research Manager/Trader/PM:** structured action/plan ballots are appropriate, with stage-specific trigger and risk fields.
- **Prose reports:** use structured summaries or a separately evaluated rank/fuse method. Do not exact-match whole reports and do not pass all raw reports into every downstream prompt.

## Failure behavior

Committee infrastructure failure must be explicit and conservative:

- One member fails but quorum remains: proceed with the valid ballots and mark `degraded: true` with the failure reason.
- Quorum fails: no new entry; return an explicit committee failure/HOLD for the PM path and retain the existing protective risk behavior.
- All members fail: surface an error in logs and output. Do not silently invoke a replacement model.
- A member times out: keep the other ballots; do not block the whole nightly run indefinitely.
- Invalid probability distribution: retain a valid action ballot but omit that member from probability aggregation.
- Invalid JSON/action: abstain; do not count it as HOLD.
- Missing evidence: the existing `assessDataQuality()` guard still forces HOLD/caps confidence after aggregation.
- Duplicate/placeholder/missing model configuration: fail at startup/profile loading, before any ticker analysis.

## Persistence and reporting

Suggested private run artifact, under `logs/committee/<date>/` (or another allowed ignored directory):

```json
{
  "ticker": "<ticker>",
  "tradeDate": "<date>",
  "stage": "portfolio_manager",
  "profile": "<profile>",
  "mode": "pm",
  "members": [],
  "ballots": [],
  "aggregate": {},
  "timing": {},
  "warnings": []
}
```

The ledger should receive only the compact decision/committee summary needed by existing readers, through the current writer. Do not add a second ledger writer and do not rewrite old lines. A schema change must be additive and tolerant of old entries.

Nightly compatibility requirements:

- `risk_debate_state.judge_decision` and `final_trade_decision` remain the final PM artifacts consumed by the current path.
- The aggregate includes one valid fenced JSON block and the existing final lines so current PowerShell parsing continues to work.
- `action_now`, pending-entry and trigger fields remain consistent with `decisionLabel()`, position sizing and trigger evaluation.
- `tools/nightly-brief.ps1`, `tools/eval-decisions.ps1` and `tools/score-ledger.ps1` must tolerate committee-enabled and committee-disabled entries.

## Evaluation plan and expansion gates

### Baselines

Compare on identical frozen states:

1. Existing single PM.
2. Best individual committee member chosen on a separate validation set.
3. Three-member independent action vote.
4. Five-member independent action vote, only after the three-member pilot.
5. Same-model self-consistency baseline if affordable, to distinguish “more samples” from “different models.”

Do not select the best member and report its score on the same data used for selection.

### Metrics

- Parse/abstention/failure rates and degraded-quorum frequency.
- Action flip rate across repeated identical inputs and across nearby dates.
- Per-member accuracy and all-member co-failure rate; identify whether members add complementary errors.
- Brier score/log loss for a precisely defined event and horizon, plus calibration curves. “Confidence” alone is not an event.
- Trigger hit/fill behavior, `action_now` consistency and no-majority frequency.
- Forward return net of assumed costs, drawdown and turnover, with sample sizes and uncertainty. P&L is noisy and must not be the sole gate.
- Latency, token/model work, provider failures and nightly completion time.
- Results sliced by ticker, date, horizon and market regime. Use walk-forward/out-of-sample evaluation and avoid tuning on the final test window.

### Gate to expand beyond PM

Expand only if the PM pilot:

- preserves all existing decision/data-quality invariants;
- produces complete, auditable ballots and handles member failures deterministically;
- improves at least one predeclared stability/calibration objective without an unacceptable regression in another;
- has an acceptable runtime/cost profile for the nightly watchlist; and
- shows that gains are not merely one strong member carrying the committee.

If three models do not beat the best single baseline, stop and report that result rather than adding debate or more members.

## Implementation tasks

### Task 1: Baseline and contracts

- [ ] Add hand-written PM ballot/aggregate fixtures covering valid JSON, line-only output, malformed output, pending entries, trigger types and missing probabilities.
- [ ] Record current single-PM behavior in tests so `off` mode remains byte-for-byte/semantically compatible where practical.
- [ ] Define committee types and the PM aggregate report contract before changing graph construction.
- [ ] Decide and document the exact no-majority, quorum and timeout behavior.

### Task 2: Configuration and profile plumbing

- [ ] Extend `tools/model-profiles.example.json` with placeholders only and update its Pester validation.
- [ ] Extend `tools/model-profile.ps1` to parse, validate and serialize committee membership while preserving existing `agents` behavior.
- [ ] Add a committee resolver in `src/config/agent-models.ts`; leave `agentModel()` semantics intact.
- [ ] Pass the serialized committee configuration through `docker-compose.yml`.
- [ ] Add tests for missing, duplicate, placeholder, malformed and wrong-sized committees.
- [ ] Add same-provider construction first. Cross-provider member objects remain a separate task unless explicitly requested.

### Task 3: Pure ballot parsing and aggregation

- [ ] Implement ballot validation on top of `parseDecision()`; treat parser fallback output as abstention.
- [ ] Implement quorum, strict-majority action selection, deterministic no-majority behavior, probability averaging, agreement/entropy and compatible-trigger aggregation.
- [ ] Test 3- and 5-member tallies, malformed members, failed members, pending entries, mixed triggers and invalid probability distributions.
- [ ] Test that aggregate output round-trips through `parseDecision()` and preserves `decisionLabel()` semantics.

### Task 4: PM committee runner and graph integration

- [ ] Add multi-model creation to `AgentFactory` without changing existing single-model factory behavior.
- [ ] Build the PM committee wrapper with isolated state and `Promise.allSettled` invocation.
- [ ] Select the wrapper from `LangGraphSetup` only when PM committee mode is enabled.
- [ ] Return one compact aggregate report/state update and store detailed ballots separately.
- [ ] Add integration tests proving members see equivalent inputs, cannot see peer outputs, cannot mutate each other's state, and partial failures follow policy.

### Task 5: Audit artifacts, nightly and evaluation

- [ ] Write private per-run ballot artifacts under an allowed ignored directory.
- [ ] Add compact committee metadata to the existing decision flow/ledger writer without breaking old readers.
- [ ] Extend `tools/eval-decisions.ps1` to label committee runs, record agreement/degraded status and compare against single-model baselines.
- [ ] Extend `tools/score-ledger.ps1` or add a separate scoring tool for Brier/log loss and calibration once outcomes exist.
- [ ] Ensure the nightly brief still parses aggregate PM JSON and displays pending/trigger decisions correctly.

### Task 6: Verification and PM pilot

- [ ] Run the new pure tests directly with `vite-node` during development.
- [ ] Add new workflow tests to the hard-coded list in `services/trading-agents/scripts/run-workflow-tests.ts`.
- [ ] Run `npm run type-check`, `npm run lint`, `npm test` and `npm run build` from `services/trading-agents/`.
- [ ] Run `Invoke-Pester tools/model-profile.Tests.ps1`.
- [ ] Recreate the container through `tools/compose.ps1` and verify a committee-enabled run plus a committee-disabled regression run on port-independent CLI output.
- [ ] Run the frozen-input A/B and publish results only to ignored local artifacts. No collected data in git.

### Task 7: Later core-stage expansion, only after the PM gate

- [ ] Define role-specific ballot contracts for Research Manager, Trader and each risk role.
- [ ] Add committee wrappers per role without pooling bull/bear or risky/safe/neutral as equivalent votes.
- [ ] Pass compact role aggregates downstream and measure context/token growth.
- [ ] Re-run stability, failure and calibration gates before adding analysts.

### Task 8: Later analyst expansion and calibration

- [ ] Add per-analyst structured evidence ballots and compact report aggregation.
- [ ] Evaluate whether structured summaries lose information needed downstream.
- [ ] Define probability events/horizons and fit calibration only on training/validation windows.
- [ ] If testing weights, compare equal weights against capped, shrunk walk-forward weights; never let one model dominate by construction.
- [ ] Treat rank/fusion or one-round debate as separate experiments with their own baselines.

## Review focus

A reviewer should actively try to falsify the implementation on these cases:

1. Three members return BUY/SELL/HOLD; the system must not pick a random or most-confident winner.
2. A member emits malformed text; the parser must not turn it into a HOLD vote.
3. One member fails after retries; quorum and degraded behavior must match the documented policy.
4. Members return the same action but different `action_now` or trigger types; the aggregate must not create an unintended entry.
5. A member says BUY with `wait_for_trigger`; pending-entry semantics must survive aggregation and nightly parsing.
6. All members agree but core evidence is missing; the data-quality guard must still force HOLD.
7. All members repeat the same unsupported figure; agreement must not bypass evidence validation.
8. Member states contain message arrays/nested debate objects; one member's mutation must not leak into another.
9. Committee-off output and existing model-profile tests must remain unchanged.
10. Five members split 2/2/1; no-majority behavior must be deterministic and visible in the brief.
11. Raw ballots may contain private model identifiers or collected data; none may appear in committed fixtures, docs, logs intended for git, or PR text.
12. Nightly runtime and context size must be measured, not assumed to be only 3-5x.

## Decisions the next session should confirm

The recommended defaults allow work to start, but these choices affect scope:

1. Same-provider MVP or cross-provider committees from day one?
2. PM only, or PM plus Research Manager for the first pilot?
3. Three members only for the pilot, or three and five behind the same config contract?
4. Is strict-majority/no-new-entry the desired tie policy for both entries and exits, with existing protective exits left independent?
5. Which probability event and horizon matter first: direction over N sessions, target-before-stop, trigger fill, or something else?
6. Where should operators inspect ballots: raw JSON logs, CLI summary, nightly brief, or web UI?
7. What nightly runtime/model budget is acceptable for the full watchlist?

## Bottom line

The valuable first experiment is **three independent PM ballots with deterministic aggregation and complete auditability**. It is small enough to finish in 4-6 days and directly tests whether model diversity reduces decision instability. Debate, learned weights and all-agent committees should remain gated follow-ups; none is justified merely because agreement sounds reassuring.