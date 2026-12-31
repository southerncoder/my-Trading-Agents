"""Scores an A/B test of an analysis adjustment from eval runs: control arm vs treatment arm, same tickers and dates.

Reads logs/eval/<stamp>-<arm>-<date>/runs.csv (made by eval-decisions.ps1 -Label, e.g. by step 3e of nightly-run.ps1 or a
point-in-time backfill labelled pit-<arm>-<date>). A run takes a position only when it acts now: BUY + enter_now = long,
SELL + enter_now = short. Returns are the next N sessions vs SPY, as in score-baselines.py.

Pre-registered for cooloff (see the research plan):
  pass  treatment buys beat the stocks it passed on, and its BUY-now count is at most 30% below control's
  fail  the buys it held back (long in control, not in treatment) beat SPY, or its buys still trail the stocks passed on
Flip rate between arms is shown next to the 21% measured between identical runs (A/A, 2026-12-21).

  python tools/score-arms.py --treatment cooloff [--control control] [--pit] [--sessions 5] [--since YYYY-MM-DD]

--since keeps only trade dates on or after a day: use it when an arm changed, so runs of the old version are left out
(cooloff: --since 2026-12-22, when the rule began to reach only the prompts of stocks the check flags HOT).
"""
import argparse
import csv
import importlib.util
import re
import statistics as st
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location('score_baselines', Path(__file__).resolve().parent / 'score-baselines.py')
sb = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(sb)
AA_FLIP_RATE = 0.21


def run_position(row):
    """+1 long, -1 short, 0 no position now, from a runs.csv row."""
    if row.get('Action') != 'enter_now':
        return 0
    return {'BUY': 1, 'SELL': -1}.get(row.get('Decision'), 0)


def arm_dirs(eval_root, arm, pit, since=None):
    """{date: folder} for one arm, trade dates on or after since (ISO) when given.
    Names: <stamp>-<arm>-<date> (nightly) or <stamp>-pit-<arm>-<date> (replay)."""
    pat = re.compile(r'^\d{8}-\d{6}-%s%s-(\d{4}-\d\d-\d\d)$' % ('pit-' if pit else '', re.escape(arm)))
    out = {}
    for d in sorted(Path(eval_root).iterdir()):
        m = pat.match(d.name)
        if m and (d / 'runs.csv').is_file() and (since is None or m.group(1) >= since):
            out[m.group(1)] = d   # the newest folder for a date wins
    return out


def read_runs(folder):
    with open(Path(folder) / 'runs.csv', encoding='utf-8-sig') as f:
        return {r['Ticker']: r for r in csv.DictReader(f) if r.get('Decision') in ('BUY', 'HOLD', 'SELL')}


def pair(control, treatment):
    """[(date, ticker, control_pos, treatment_pos, control_decision, treatment_decision)] for tickers run in both arms."""
    out = []
    for d in sorted(set(control) & set(treatment)):
        c, t = control[d], treatment[d]
        for tk in sorted(set(c) & set(t)):
            out.append((d, tk, run_position(c[tk]), run_position(t[tk]), c[tk]['Decision'], t[tk]['Decision']))
    return out


def summarize(pairs, excess):
    """Metrics from pairs and {(date, ticker): excess %} (missing = not yet scorable)."""
    def mean(v):
        return st.mean(v) if v else None
    res = {'pairs': len(pairs), 'dates': len({p[0] for p in pairs})}
    res['flip_rate'] = sum(1 for p in pairs if p[4] != p[5]) / len(pairs) if pairs else None
    for arm, i in (('control', 2), ('treatment', 3)):
        res[arm + '_buys'] = sum(1 for p in pairs if p[i] == 1)
        scored = [(p, excess[(p[0], p[1])]) for p in pairs if (p[0], p[1]) in excess]
        res[arm + '_per_position'] = mean([p[i] * e for p, e in scored if p[i]])
        res[arm + '_buys_ret'] = mean([e for p, e in scored if p[i] == 1])
        res[arm + '_passed_ret'] = mean([e for p, e in scored if p[i] == 0])
    res['held_back'] = [(p[0], p[1], excess.get((p[0], p[1]))) for p in pairs if p[2] == 1 and p[3] != 1]
    res['held_back_ret'] = mean([e for _, _, e in res['held_back'] if e is not None])
    res['scored'] = sum(1 for p in pairs if (p[0], p[1]) in excess)
    return res


def verdict(res):
    if not res['control_buys']:
        return 'no control buys: nothing to judge'
    drop = 1 - res['treatment_buys'] / res['control_buys']
    tb, tp, hb = res['treatment_buys_ret'], res['treatment_passed_ret'], res['held_back_ret']
    if tb is None or tp is None:
        return 'not scorable yet (BUY-now count %+.0f%% vs control)' % (-100 * drop)
    if drop > 0.30:
        return 'FAIL: %.0f%% fewer buys than control (limit 30%%)' % (100 * drop)
    if hb is not None and hb > 0:
        return 'FAIL: the buys it held back beat SPY (%+.2f%%)' % hb
    if tb <= tp:
        return 'FAIL: its buys (%+.2f%%) do not beat the stocks it passed on (%+.2f%%)' % (tb, tp)
    return 'PASS so far: buys %+.2f%% vs passed-on %+.2f%%, %.0f%% fewer buys' % (tb, tp, 100 * drop)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--control', default='control')
    ap.add_argument('--treatment', default='cooloff')
    ap.add_argument('--pit', action='store_true', help='score the point-in-time replays (pit-<arm>-<date>)')
    ap.add_argument('--sessions', type=int, default=5)
    ap.add_argument('--since', type=date.fromisoformat, help='only trade dates on or after this day (YYYY-MM-DD)')
    ap.add_argument('--yahoo-url', help='normally built from docker/secrets/endpoints.env')
    a = ap.parse_args()
    since = a.since.isoformat() if a.since else None

    root = ROOT / 'logs' / 'eval'
    ctrl = {d: read_runs(f) for d, f in arm_dirs(root, a.control, a.pit, since).items()}
    trt = {d: read_runs(f) for d, f in arm_dirs(root, a.treatment, a.pit, since).items()}
    pairs = pair(ctrl, trt)
    if not pairs:
        print('No paired runs for %s vs %s%s%s.' % (a.control, a.treatment, ' (replays)' if a.pit else '', ' since ' + since if since else ''))
        return
    base = sb.yahoo_url(a.yahoo_url)
    first = min(p[0] for p in pairs)
    start = (date.fromisoformat(first) - timedelta(days=10)).isoformat()
    end = (date.today() + timedelta(days=1)).isoformat()
    cache = {}
    spy = sb.fetch_closes(base, 'SPY', start, end, cache)
    excess = {}
    for d, tk, *_ in pairs:
        v = sb.excess_return(sb.fetch_closes(base, tk, start, end, cache), spy, d, a.sessions)
        if v is not None:
            excess[(d, tk)] = v
    r = summarize(pairs, excess)
    f = lambda v: 'n/a' if v is None else '%+.2f%%' % v
    print('\n%s vs %s%s%s: %d paired runs over %d dates, %d scorable at %d sessions.'
          % (a.treatment, a.control, ' (point-in-time replays)' if a.pit else '', ' since ' + since if since else '',
             r['pairs'], r['dates'], r['scored'], a.sessions))
    print('Flip rate between arms %.0f%% (identical runs flip %.0f%%).' % (100 * r['flip_rate'], 100 * AA_FLIP_RATE))
    for arm in ('control', 'treatment'):
        print('  %-9s BUY now %3d | per position %8s | buys %8s | passed on %8s'
              % (arm, r[arm + '_buys'], f(r[arm + '_per_position']), f(r[arm + '_buys_ret']), f(r[arm + '_passed_ret'])))
    print('  held back (buy in control, not in treatment): %d, avg %s' % (len(r['held_back']), f(r['held_back_ret'])))
    for d, tk, e in r['held_back']:
        print('     %s %-5s %s' % (d, tk, f(e)))
    print('Verdict: ' + verdict(r))
    print('A few dates are not evidence: the pre-registered read is after about 4 weeks of nightly pairs.')


if __name__ == '__main__':
    main()
