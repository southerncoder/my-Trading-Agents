"""Turns archived nights (data/ledger/runs) into state files for stage-frozen replays (tools/replay-stages.ps1).

The archive keeps every stage's text as printed in the run's log. Checked against an exact saved state on 2026-12-22:
the same after whitespace for every stage, except a rule line printed under the Trader and PM headings (dropped here)
and non-ASCII punctuation the console garbled (such as the less-or-equal sign). Every arm of a replay reads the same
file, so that leftover is shared and cannot cause a difference between arms.

  python tools/archive-states.py --out logs/replay-stages/states/<name> [--since D] [--until D] [--adjustments all]
                                 [--tickers A,B] [--limit N]

Writes <date>-<ticker>.json per call, skipping calls with a missing stage. Same calls every time for the same options.
"""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NEEDED = ['market', 'social', 'news', 'fundamentals', 'bull', 'bear', 'research_manager', 'trader',
          'aggressive', 'conservative', 'neutral']
GARBLED_RULE = re.compile(r'^[\ufffd\s]+$')


def clean(text):
    """The stage text without the garbled rule lines the console printed around it."""
    return '\n'.join(l for l in str(text).split('\n') if not (l.strip() and GARBLED_RULE.match(l))).strip()


def to_state(ticker, date, layers):
    """A state file's content from one archived call's layers, or None when a stage is missing."""
    if not all(str(layers.get(k) or '').strip() for k in NEEDED):
        return None
    l = {k: clean(layers[k]) for k in NEEDED}
    return {
        'company_of_interest': ticker, 'trade_date': date,
        'market_report': l['market'], 'sentiment_report': l['social'], 'news_report': l['news'],
        'fundamentals_report': l['fundamentals'],
        'investment_debate_state': {'bull_history': l['bull'], 'bear_history': l['bear'], 'history': '',
                                    'current_response': l['bear'], 'judge_decision': l['research_manager'], 'count': 2},
        'investment_plan': l['research_manager'],
        'trader_investment_plan': l['trader'],
        'risk_debate_state': {'risky_history': l['aggressive'], 'safe_history': l['conservative'],
                              'neutral_history': l['neutral'], 'history': '', 'latest_speaker': '',
                              'current_risky_response': l['aggressive'], 'current_safe_response': l['conservative'],
                              'current_neutral_response': l['neutral'], 'judge_decision': '', 'count': 3},
    }


def archived_calls(runs_dir, since=None, until=None, adjustments=None, tickers=None, kind='nightly'):
    """[(date, ticker, layers)] from the archive, the newest run of a date winning, sorted by date then ticker."""
    found = {}
    for day in sorted(p for p in Path(runs_dir).iterdir() if p.is_dir()):
        if (since and day.name < since) or (until and day.name > until):
            continue
        for run in sorted(p for p in day.iterdir() if p.is_dir()):
            manifest = run / 'manifest.json'
            if not manifest.is_file():
                continue
            m = json.loads(manifest.read_text(encoding='utf-8-sig'))
            if m.get('kind') != kind or (adjustments is not None and (m.get('meta') or {}).get('adjustments') != adjustments):
                continue
            for t in m.get('tickers_ok') or []:
                if tickers and t not in tickers:
                    continue
                f = run / f'{t}.json'
                if f.is_file():
                    found[(day.name, t)] = json.loads(f.read_text(encoding='utf-8-sig')).get('layers') or {}
    return [(d, t, found[(d, t)]) for d, t in sorted(found)]


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--out', required=True)
    ap.add_argument('--runs', default=str(ROOT / 'data' / 'ledger' / 'runs'))
    ap.add_argument('--since')
    ap.add_argument('--until')
    ap.add_argument('--adjustments', help="only nights made with these prompt settings, e.g. 'all'")
    ap.add_argument('--tickers', help='comma list')
    ap.add_argument('--limit', type=int, help='at most this many calls, spread evenly over the dates found')
    a = ap.parse_args()
    calls = archived_calls(a.runs, a.since, a.until, a.adjustments, set(a.tickers.split(',')) if a.tickers else None)
    states = [(d, t, s) for d, t, layers in calls if (s := to_state(t, d, layers))]
    if a.limit and len(states) > a.limit:
        step = len(states) / a.limit
        states = [states[int(i * step)] for i in range(a.limit)]
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    for d, t, s in states:
        (out / f'{d}-{t}.json').write_text(json.dumps(s, ensure_ascii=False), encoding='utf-8')
    print(f'{len(states)} state files in {out} ({len(calls) - len([1 for _, _, l in calls if to_state("", "", l)])} calls skipped for a missing stage)')


if __name__ == '__main__':
    main()
