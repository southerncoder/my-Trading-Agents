"""Scores a stage-frozen replay (tools/replay-stages.ps1): noise within each arm, and the difference between arms.

  python tools/score-replay.py logs/replay-stages/<folder> [--draws 2000]

Within an arm, repeats of a case start from the same frozen state, so the share of repeat pairs that disagree is the
noise of the stages that ran again (the frozen A/A floor). Between two arms, the share of cross pairs that disagree,
minus the mean of the two arms' own rates, is what the change did. Pre-registered (research plan, step 1): a difference
counts only when it is more than twice its standard error, bootstrapped over cases (each case one unit: its repeats
share inputs). Every rate is reported with the BUY-now share beside it, since an arm that holds more flips less.
"""
import argparse
import itertools
import json
import random
import statistics as st
from pathlib import Path

STAGES = ['bull', 'bear', 'research_manager', 'trader', 'risky', 'safe', 'neutral', 'portfolio_manager']


def load(folder):
    """{arm: {case: [run, ...]}} from <arm>.jsonl files; failed runs left out, later lines for a repeat win."""
    arms = {}
    for f in sorted(Path(folder).glob('*.jsonl')):
        if f.name.endswith('.texts.jsonl'):  # the replayed texts, kept beside each arm's results
            continue
        runs = {}
        for line in f.read_text(encoding='utf-8').splitlines():
            if line.strip():
                r = json.loads(line)
                if not r.get('error'):
                    runs[(r['case'], r['repeat'])] = r
        by_case = {}
        for (case, _), r in sorted(runs.items()):
            by_case.setdefault(case, []).append(r)
        arms[f.stem] = by_case
    return arms


def spend(by_case):
    """Model calls and tokens of an arm's runs, from the usage replay-stage writes on each line (none before it did)."""
    runs = [r for rs in by_case.values() for r in rs if r.get('usage')]
    tot = lambda k: sum(r['usage'][k] for r in runs)
    return {'runs': len(runs), 'calls': tot('calls') if runs else 0,
            'tokens': (tot('input_tokens') + tot('output_tokens')) if runs else 0}


def call(r):
    return r['decision']


def buy_now(r):
    return r['decision'] == 'BUY' and r.get('action_now') == 'enter_now'


def within(runs):
    """Share of repeat pairs that disagree, or None with fewer than two repeats."""
    pairs = list(itertools.combinations(runs, 2))
    return sum(call(a) != call(b) for a, b in pairs) / len(pairs) if pairs else None


def between(a_runs, b_runs):
    pairs = [(a, b) for a in a_runs for b in b_runs]
    return sum(call(a) != call(b) for a, b in pairs) / len(pairs) if pairs else None


def first_split(a, b):
    """The first stage whose stance differs between two runs, for a pair whose calls differ."""
    for s in STAGES:
        if s in a.get('stances', {}) and a['stances'].get(s) != b['stances'].get(s):
            return s
    return 'none'


def mean(v):
    v = [x for x in v if x is not None]
    return st.mean(v) if v else None


def boot_se(values, draws, seed=7):
    """Standard error of the mean of per-case values, by resampling cases."""
    v = [x for x in values if x is not None]
    if len(v) < 2:
        return None
    rnd = random.Random(seed)
    means = [st.mean(rnd.choices(v, k=len(v))) for _ in range(draws)]
    return st.pstdev(means)


def arm_summary(by_case, draws):
    rates = [within(runs) for runs in by_case.values()]
    runs = [r for rs in by_case.values() for r in rs]
    splits = {}
    for rs in by_case.values():
        for a, b in itertools.combinations(rs, 2):
            if call(a) != call(b):
                s = first_split(a, b)
                splits[s] = splits.get(s, 0) + 1
    return {'cases': len(by_case), 'runs': len(runs), 'flip': mean(rates), 'se': boot_se(rates, draws),
            'buy_now': sum(map(buy_now, runs)) / len(runs) if runs else None, 'splits': splits}


def compare(a_cases, b_cases, draws):
    """Between-arm disagreement minus the arms' own noise, per shared case, with its bootstrap SE."""
    shared = sorted(set(a_cases) & set(b_cases))
    excess = []
    for c in shared:
        wa, wb, x = within(a_cases[c]), within(b_cases[c]), between(a_cases[c], b_cases[c])
        noise = mean([wa, wb])
        if x is not None and noise is not None:
            excess.append(x - noise)
    return {'cases': len(excess), 'between': mean([between(a_cases[c], b_cases[c]) for c in shared]),
            'excess': mean(excess), 'se': boot_se(excess, draws)}


def pooled(arms, draws):
    """Over every pair of arms at once: mean cross-pair disagreement minus the mean noise within arms, per case.
    For tests with many arms that change one thing (such as the order of the reports)."""
    names = list(arms)
    cases = sorted(set.intersection(*(set(arms[n]) for n in names)))
    excess = []
    for c in cases:
        noise = mean([within(arms[n][c]) for n in names])
        cross = mean([between(arms[a][c], arms[b][c]) for a, b in itertools.combinations(names, 2)])
        if noise is not None and cross is not None:
            excess.append(cross - noise)
    return {'cases': len(excess), 'excess': mean(excess), 'se': boot_se(excess, draws)}


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('folder')
    ap.add_argument('--draws', type=int, default=2000)
    a = ap.parse_args()
    arms = load(a.folder)
    if not arms:
        print('No results in ' + a.folder)
        return
    pct = lambda v: 'n/a' if v is None else '%.0f%%' % (100 * v)
    pp = lambda v: 'n/a' if v is None else '%+.1f points' % (100 * v)
    print(f'\nStage-frozen replay: {a.folder}')
    for name, by_case in arms.items():
        s = arm_summary(by_case, a.draws)
        print(f"  {name:12} {s['cases']} cases, {s['runs']} runs | repeats disagree {pct(s['flip'])} (SE {pct(s['se'])}) | BUY now {pct(s['buy_now'])}")
        if s['splits']:
            total = sum(s['splits'].values())
            print('               first stage to split: ' + ', '.join(f'{k} {v}/{total}' for k, v in sorted(s['splits'].items(), key=lambda kv: -kv[1])))
        u = spend(by_case)
        if u['runs']:
            print(f"               spent {u['calls']} model calls, {u['tokens'] / 1e6:.2f}M tokens ({u['tokens'] / u['runs'] / 1e3:.1f}k a run)")
    for (na, ca), (nb, cb) in itertools.combinations(arms.items(), 2):
        c = compare(ca, cb, a.draws)
        verdict = 'no result' if c['excess'] is None or not c['se'] else (
            'a real difference (more than 2 SE)' if abs(c['excess']) > 2 * c['se'] else 'within noise (2 SE or less)')
        print(f"  {nb} vs {na}: cross pairs disagree {pct(c['between'])}, {pp(c['excess'])} over the arms' own noise "
              f"(SE {pp(c['se']).replace('+', '')}, {c['cases']} cases): {verdict}")
    if len(arms) > 2:
        p = pooled(arms, a.draws)
        verdict = 'no result' if p['excess'] is None or not p['se'] else (
            'a real difference (more than 2 SE)' if abs(p['excess']) > 2 * p['se'] else 'within noise (2 SE or less)')
        print(f"  all {len(arms)} arms pooled: {pp(p['excess'])} over the arms' own noise (SE {pp(p['se']).replace('+', '')}, {p['cases']} cases): {verdict}")
    print('Full runs disagreed 21% between identical repeats (A/A, 2026-12-21); a frozen rate near that means the noise is downstream.')


if __name__ == '__main__':
    main()
