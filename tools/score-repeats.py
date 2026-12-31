"""Are the nightly calls that repeat better than the ones that do not?

Every night the same stocks run a second time with the same settings (the "control" arm of nightly-run.ps1 step 3e). A
"Buy now" or "Short now" call of the night is repeated when that second run also buys or shorts the stock now. This
splits the night's calls into the two groups and scores both on the next N sessions vs SPY, signed: a short gains when
the stock lags SPY.

It reads the decision ledger, logs/eval/<stamp>-control-<date>/runs.csv and prices from the local yahoo-finance service.
It makes no model call, asks no metered vendor and writes nothing.

The chance figure comes from shuffling the repeated mark among calls of the same night and side, so neither a good
night nor a mix of more buys than shorts can produce the gap. A stock called on several nights in a row still counts
each time, which makes the figure look somewhat surer than it is.

Fixed before any result was known (2026-12-24): no verdict before 20 scored calls in each group over 4 calendar weeks.

  python tools/score-repeats.py --since 2026-12-22 [--sessions 5]
"""
import argparse
import importlib.util
import random
import statistics as st
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location('score_arms', Path(__file__).resolve().parent / 'score-arms.py')
sa = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(sa)
sb = sa.sb
MIN_CALLS = 20
MIN_WEEKS = 4


def split_calls(rows, control):
    """The night's act-now calls that also have a second run: [{date, ticker, side, repeated, second}]."""
    latest = {(r['date'], r['ticker']): r for r in rows}   # a re-run keeps the last one written
    out = []
    for (d, tk), r in sorted(latest.items()):
        side, second = sb.position(r), control.get(d, {}).get(tk)
        if side and second:
            out.append({'date': d, 'ticker': tk, 'side': side, 'repeated': sa.run_position(second) == side,
                        'second': '%s/%s' % (second['Decision'], second.get('Action') or '?')})
    return out


def with_gain(calls, excess):
    """The calls with 'gain' = signed excess return in %, None when not yet known. excess {(date, ticker): %}."""
    return [{**c, 'gain': c['side'] * excess[(c['date'], c['ticker'])] if (c['date'], c['ticker']) in excess else None} for c in calls]


def group(calls):
    """Count, scored count, mean gain and share that beat SPY."""
    g = [c['gain'] for c in calls if c['gain'] is not None]
    return {'calls': len(calls), 'scored': len(g), 'mean': st.mean(g) if g else None,
            'won': sum(1 for v in g if v > 0) / len(g) if g else None}


def gap(calls):
    """Mean gain of repeated minus not repeated scored calls; None when a group is empty."""
    a = [c['gain'] for c in calls if c['gain'] is not None and c['repeated']]
    b = [c['gain'] for c in calls if c['gain'] is not None and not c['repeated']]
    return st.mean(a) - st.mean(b) if a and b else None


def chance(calls, draws=5000, seed=7):
    """Share of shuffles (within night and side) whose gap is at least the real one. None when nothing can be shuffled."""
    scored = [c for c in calls if c['gain'] is not None]
    real = gap(scored)
    strata = defaultdict(list)
    for c in scored:
        strata[(c['date'], c['side'])].append(c)
    if real is None or not any(len({c['repeated'] for c in s}) == 2 for s in strata.values()):
        return None
    rng, hits = random.Random(seed), 0
    for _ in range(draws):
        shuffled = []
        for s in strata.values():
            marks = [c['repeated'] for c in s]
            rng.shuffle(marks)
            shuffled += [{**c, 'repeated': m} for c, m in zip(s, marks)]
        hits += gap(shuffled) >= real - 1e-9
    return (hits + 1) / (draws + 1)


def verdict(calls, p):
    scored = [c for c in calls if c['gain'] is not None]
    rep = sum(1 for c in scored if c['repeated'])
    weeks = len({sb.week_of(c['date']) for c in scored})
    if min(rep, len(scored) - rep) < MIN_CALLS or weeks < MIN_WEEKS:
        return ('too early: %d repeated and %d not repeated calls scored over %d weeks (needs %d of each over %d weeks)'
                % (rep, len(scored) - rep, weeks, MIN_CALLS, MIN_WEEKS))
    if p is None:
        return 'cannot tell: no night has both kinds of call on the same side'
    d = gap(scored)
    if d > 0 and p <= 0.05:
        return 'repeated calls did better by %.2f points, more than chance explains' % d
    return 'no clear difference (%+.2f points for repeated calls)' % d


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--sessions', type=int, default=5)
    ap.add_argument('--since', type=date.fromisoformat, help='only trade dates on or after this day (YYYY-MM-DD)')
    ap.add_argument('--ledger', default=str(ROOT / 'data' / 'ledger' / 'decisions.jsonl'))
    ap.add_argument('--yahoo-url', help='normally built from docker/secrets/endpoints.env')
    a = ap.parse_args()
    since = a.since.isoformat() if a.since else None

    control = {d: sa.read_runs(f) for d, f in sa.arm_dirs(ROOT / 'logs' / 'eval', 'control', False, since).items()}
    calls = split_calls(sb.load_ledger(a.ledger), control)
    if not calls:
        print('No act-now calls with a second run%s.' % (' since ' + since if since else ''))
        return
    base = sb.yahoo_url(a.yahoo_url)
    start = (date.fromisoformat(calls[0]['date']) - timedelta(days=10)).isoformat()
    end = (date.today() + timedelta(days=1)).isoformat()
    cache = {}
    spy = sb.fetch_closes(base, 'SPY', start, end, cache)
    if not spy:
        raise SystemExit('No SPY prices from the yahoo-finance service at the configured address.')
    excess = {}
    for c in calls:
        # No price request for a call too recent to score.
        k = sb.session_index(sorted(spy), c['date'])
        if k is None or k + a.sessions >= len(spy):
            continue
        v = sb.excess_return(sb.fetch_closes(base, c['ticker'], start, end, cache), spy, c['date'], a.sessions)
        if v is not None:
            excess[(c['date'], c['ticker'])] = v
    calls = with_gain(calls, excess)

    pct = lambda v: 'n/a' if v is None else '%+.2f%%' % v
    print('\n%d act-now calls over %d nights%s, scored on %d sessions vs SPY (a short gains when the stock lags):'
          % (len(calls), len({c['date'] for c in calls}), ' since ' + since if since else '', a.sessions))
    for name, side in (('all', None), ('buys', 1), ('shorts', -1)):
        for rep in (True, False):
            g = group([c for c in calls if c['repeated'] == rep and side in (None, c['side'])])
            print('  %-6s %-12s %3d calls, %3d scored | mean %8s | beat SPY %s'
                  % (name, 'repeated' if rep else 'not repeated', g['calls'], g['scored'], pct(g['mean']),
                     'n/a' if g['won'] is None else '%.0f%%' % (100 * g['won'])))
    print()
    for c in calls:
        print('  %s %-5s %-5s %-12s second run %-22s %s' % (c['date'], c['ticker'], 'BUY' if c['side'] == 1 else 'SHORT',
              'repeated' if c['repeated'] else 'not repeated', c['second'], pct(c['gain'])))
    p = chance(calls)
    if p is not None:
        print('\nA gap this large in favour of repeated calls comes up by chance %.0f%% of the time.' % (100 * p))
    print('\nVerdict: ' + verdict(calls, p))


if __name__ == '__main__':
    main()
