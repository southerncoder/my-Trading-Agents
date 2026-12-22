"""Scores the decision ledger against baselines: is the pipeline better than chance, momentum or the street?

Each call that takes a position now ("Buy now" = long, "Short (bet price falls)" = short) is scored on its
forward return over the next N sessions minus SPY's over the same sessions (signed: a short gains when the stock
lags SPY). Calls that wait, hold or exit take no position and score 0, like the always-HOLD baseline.

Baselines keep the pipeline's own mix: on each date they take exactly as many longs and shorts as it did.
  random    the same mix spread at random over that date's analyzed tickers (Monte Carlo)
  sector    each position moved to a random stock of the same sector from tools/universe.json (Monte Carlo)
  momentum  longs on the strongest 20-session movers that date, shorts on the weakest
  street    longs on the best analyst ratings, shorts on the worst (only rows that carry a rating)
  hold      no positions: 0 vs SPY by definition

Calls on one date share the market's move and neighbouring windows overlap, so the uncertainty is a bootstrap over
weeks, not over calls.
Paper analysis only. Collected prices are read from the local yahoo-finance service and never written to the repo.

  python tools/score-baselines.py --sessions 5
"""
import argparse
import json
import random
import re
import sys
import urllib.request
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LONG_LABELS = {'Buy now'}
SHORT_LABELS = {'Short (bet price falls)'}


# ---------- pure functions (tested in tools/test_score_baselines.py) ----------

def position(row):
    """+1 long, -1 short, 0 no position now."""
    label = row.get('label')
    if label in LONG_LABELS:
        return 1
    if label in SHORT_LABELS:
        return -1
    return 0


def parse_closes(csv_text):
    """{'YYYY-MM-DD': close} from the yahoo-finance service's historical CSV."""
    out = {}
    for line in csv_text.splitlines():
        if re.match(r'^\d{4}-\d\d-\d\d,', line):
            cells = line.split(',')
            try:
                out[cells[0]] = float(cells[4])
            except (IndexError, ValueError):
                continue
    return out


def session_index(sessions, day):
    """Index of the first session on or after day (the call is made after that day's close), else None."""
    for i, s in enumerate(sessions):
        if s >= day:
            return i
    return None


def excess_return(closes, spy, day, n):
    """Stock return minus SPY return, in %, from the call date's session to n sessions later. None if not yet known."""
    sessions = sorted(spy)
    k = session_index(sessions, day)
    if k is None or k + n >= len(sessions):
        return None
    start, end = sessions[k], sessions[k + n]
    if start not in closes or end not in closes:
        return None
    return (closes[end] / closes[start] - spy[end] / spy[start]) * 100


def past_return(closes, day, lookback):
    """Return over the lookback sessions up to and including the call date's session (no look-ahead)."""
    sessions = sorted(s for s in closes if s <= day)
    if len(sessions) <= lookback:
        return None
    return (closes[sessions[-1]] / closes[sessions[-1 - lookback]] - 1) * 100


def rating(row):
    """Average analyst rating (1 strong buy .. 5 strong sell) if the row carries one."""
    m = re.search(r'[0-9]+(\.[0-9]+)?', str(row.get('analyst') or ''))
    return float(m.group(0)) if m else None


def archived_ratings(runs_dir):
    """{(date, ticker): analyst rating text} from the run archive's rows. The ledger records the rating only since
    2026-12-21; the archive has it for every night since 2026-11-27. Read here, never written back: the ledger is
    append-only."""
    out = {}
    runs = Path(runs_dir)
    if not runs.is_dir():
        return out
    for f in sorted(runs.glob('*/*/*.json')):
        if f.name == 'manifest.json':
            continue
        try:
            row = json.loads(f.read_text(encoding='utf-8-sig')).get('row') or {}
        except (ValueError, OSError):
            continue
        if row.get('analyst') and row.get('ticker'):
            out[(f.parent.parent.name, row['ticker'])] = row['analyst']
    return out


def with_ratings(rows, ratings):
    """The rows, each missing rating filled from the archive for the same date and ticker (copies; rows unchanged)."""
    return [r if r.get('analyst') or (r['date'], r['ticker']) not in ratings else {**r, 'analyst': ratings[(r['date'], r['ticker'])]}
            for r in rows]


def mix(rows):
    """(longs, shorts) the pipeline took among these rows."""
    p = [position(r) for r in rows]
    return p.count(1), p.count(-1)


def ranked_positions(rows, key, longs, shorts):
    """Longs on the highest key, shorts on the lowest; rows whose key is None are skipped. {ticker: pos}."""
    ok = sorted((r for r in rows if key(r) is not None), key=key, reverse=True)
    if longs + shorts > len(ok):
        return None
    out = {r['ticker']: 1 for r in ok[:longs]}
    for r in ok[len(ok) - shorts:] if shorts else []:
        out[r['ticker']] = -1
    return out


def date_score(positions, excess):
    """Sum of signed excess returns for one date. positions {ticker: pos}, excess {ticker: %}."""
    return sum(p * excess[t] for t, p in positions.items() if p and t in excess)


def mean_per_position(scores_by_date, counts_by_date):
    n = sum(counts_by_date.values())
    return sum(scores_by_date.values()) / n if n else None


def week_of(day):
    d = date.fromisoformat(day)
    return (d - timedelta(days=d.weekday())).isoformat()


def bootstrap_dates(scores_by_date, counts_by_date, draws=2000, seed=7, block=week_of):
    """95% interval of the mean signed excess per position, resampling whole blocks of dates (default: weeks),
    because forward windows of neighbouring dates overlap and share the market's moves."""
    blocks = defaultdict(list)
    for d in scores_by_date:
        if counts_by_date.get(d):
            blocks[block(d)].append(d)
    keys = list(blocks)
    if len(keys) < 2:
        return None
    rng = random.Random(seed)
    means = []
    for _ in range(draws):
        pick = [d for _ in keys for d in blocks[rng.choice(keys)]]
        n = sum(counts_by_date[d] for d in pick)
        means.append(sum(scores_by_date[d] for d in pick) / n)
    means.sort()
    return means[int(0.025 * draws)], means[int(0.975 * draws) - 1]


def percentile_of(value, samples):
    """Share of samples strictly below value."""
    return sum(1 for s in samples if s < value) / len(samples) if samples else None


# ---------- data access ----------

def yahoo_url(arg):
    if arg:
        return arg.rstrip('/')
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from endpoints import endpoint
    return 'http://%s:%s' % (endpoint('PUBLIC_HOST'), endpoint('YAHOO_FINANCE_PORT'))


def fetch_closes(base, ticker, start, end, cache):
    if ticker not in cache:
        url = '%s/api/historical/%s?startDate=%s&endDate=%s' % (base, ticker, start, end)
        try:
            with urllib.request.urlopen(url, timeout=40) as resp:
                cache[ticker] = parse_closes(resp.read().decode('utf-8', 'replace'))
        except Exception:
            cache[ticker] = {}
    return cache[ticker]


def load_ledger(path):
    rows = []
    for line in Path(path).read_text(encoding='utf-8-sig').splitlines():
        line = line.strip().lstrip('\ufeff')
        if line:
            r = json.loads(line)
            if r.get('decision') in ('BUY', 'HOLD', 'SELL') and r.get('ticker') and r.get('date'):
                rows.append(r)
    return rows


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--sessions', type=int, default=5)
    ap.add_argument('--lookback', type=int, default=20, help='momentum lookback in sessions')
    ap.add_argument('--draws', type=int, default=1000, help='Monte Carlo draws for random baselines')
    ap.add_argument('--sector-pool', type=int, default=12, help='universe stocks fetched per sector')
    ap.add_argument('--ledger', default=str(ROOT / 'data' / 'ledger' / 'decisions.jsonl'))
    ap.add_argument('--yahoo-url', help='normally built from docker/secrets/endpoints.env')
    ap.add_argument('--seed', type=int, default=7)
    ap.add_argument('--runs', default=str(ROOT / 'data' / 'ledger' / 'runs'), help='run archive, for street ratings the ledger lacks')
    a = ap.parse_args()

    rows = with_ratings(load_ledger(a.ledger), archived_ratings(a.runs))
    if not rows:
        print('No ledger rows.')
        return
    base = yahoo_url(a.yahoo_url)
    first = min(r['date'] for r in rows)
    start = (date.fromisoformat(first) - timedelta(days=int(a.lookback * 1.6) + 10)).isoformat()
    end = (date.today() + timedelta(days=1)).isoformat()
    cache = {}
    spy = fetch_closes(base, 'SPY', start, end, cache)
    if not spy:
        raise SystemExit('No SPY prices from the yahoo-finance service at the configured address.')

    by_date = defaultdict(list)
    for r in rows:
        by_date[r['date']].append(r)
    # One row per ticker and date (a re-run keeps the last one written).
    for d in by_date:
        by_date[d] = list({r['ticker']: r for r in by_date[d]}.values())

    excess, dates = {}, []
    for d, rs in sorted(by_date.items()):
        ex = {}
        for r in rs:
            v = excess_return(fetch_closes(base, r['ticker'], start, end, cache), spy, d, a.sessions)
            if v is not None:
                ex[r['ticker']] = v
        if ex:
            excess[d] = ex
            dates.append(d)
    if not dates:
        print('No calls old enough to score (%d sessions needed).' % a.sessions)
        return

    def score(pos_by_date):
        s = {d: date_score(p, excess[d]) for d, p in pos_by_date.items()}
        c = {d: sum(1 for t, v in p.items() if v and t in excess[d]) for d, p in pos_by_date.items()}
        return s, c

    rng = random.Random(a.seed)
    scored_rows = {d: [r for r in by_date[d] if r['ticker'] in excess[d]] for d in dates}
    pipe = {d: {r['ticker']: position(r) for r in scored_rows[d]} for d in dates}
    ps, pc = score(pipe)
    pipe_mean = mean_per_position(ps, pc)
    n_pos = sum(pc.values())
    longs = sum(mix(scored_rows[d])[0] for d in dates)
    shorts = sum(mix(scored_rows[d])[1] for d in dates)
    print('\nForward %d sessions vs SPY. %d dates, %d scored calls, %d positions (%d long, %d short), rest = no position.'
          % (a.sessions, len(dates), sum(len(v) for v in scored_rows.values()), n_pos, longs, shorts))
    if not n_pos:
        print('The pipeline took no positions on scored dates; nothing to compare.')
        return

    def line(name, mean, ci=None, note='', ci_of='weeks'):
        m = 'n/a' if mean is None else '%+.2f%%' % mean
        c = '' if not ci else '  95%% [%+.2f, %+.2f] over %s' % (ci + (ci_of,))
        print('  %-10s %9s per position%s %s' % (name, m, c, note))

    print('\nMean signed excess return per position:')
    line('pipeline', pipe_mean, bootstrap_dates(ps, pc, seed=a.seed))
    line('hold', 0.0, note='(no positions)')

    # random: same mix per date over that date's tickers
    sims = []
    for _ in range(a.draws):
        pos = {}
        for d in dates:
            lo, sh = mix(scored_rows[d])
            tick = [r['ticker'] for r in scored_rows[d]]
            rng.shuffle(tick)
            pos[d] = {t: 1 for t in tick[:lo]}
            pos[d].update({t: -1 for t in tick[lo:lo + sh]})
        s, c = score(pos)
        sims.append(mean_per_position(s, c))
    sims.sort()
    line('random', sum(sims) / len(sims), (sims[int(.025 * len(sims))], sims[int(.975 * len(sims)) - 1]),
         'pipeline beats %.0f%% of draws' % (100 * percentile_of(pipe_mean, sims)), ci_of='draws')

    # sector: each position moved to a random same-sector stock from the universe
    uni = json.loads((ROOT / 'tools' / 'universe.json').read_text(encoding='utf-8-sig'))['stocks']
    sector_of = {s['ticker']: s.get('sector') for s in uni}
    pools = defaultdict(list)
    for s in uni:
        pools[s.get('sector')].append(s['ticker'])
    prng = random.Random(a.seed)
    pool_ex = {}
    for sec, tick in pools.items():
        pick = prng.sample(tick, min(a.sector_pool, len(tick)))
        for t in pick:
            fetch_closes(base, t, start, end, cache)
        pool_ex[sec] = pick
    sec_sims, unmatched = [], set()
    for _ in range(a.draws):
        total, n = 0.0, 0
        for d in dates:
            for r in scored_rows[d]:
                p = position(r)
                if not p:
                    continue
                sec = sector_of.get(r['ticker'])
                cands = [t for t in pool_ex.get(sec, []) if t != r['ticker']]
                vals = [v for v in (excess_return(cache.get(t, {}), spy, d, a.sessions) for t in cands) if v is not None]
                if not vals:
                    unmatched.add(r['ticker'])
                    continue
                total += p * rng.choice(vals)
                n += 1
        if n:
            sec_sims.append(total / n)
        if len(sec_sims) >= 200:   # sector draws are slow; 200 is plenty for a percentile
            break
    sec_sims.sort()
    if sec_sims:
        line('sector', sum(sec_sims) / len(sec_sims), (sec_sims[int(.025 * len(sec_sims))], sec_sims[int(.975 * len(sec_sims)) - 1]),
             'pipeline beats %.0f%% of draws' % (100 * percentile_of(pipe_mean, sec_sims)), ci_of='draws')
    if unmatched:
        print('             no same-sector match for: %s (left out of the sector baseline)' % ', '.join(sorted(unmatched)))

    # momentum and street: ranked, same mix per date
    for name, key in (('momentum', lambda r: past_return(cache.get(r['ticker'], {}), r['date'], a.lookback)),
                      ('street', lambda r: (None if rating(r) is None else -rating(r)))):
        pos, skipped = {}, 0
        for d in dates:
            lo, sh = mix(scored_rows[d])
            p = ranked_positions(scored_rows[d], key, lo, sh)
            if p is None:
                skipped += 1
                continue
            pos[d] = p
        if not pos or not any(pos.values()):
            line(name, None, note='(no rows carry the data it needs)')
            continue
        s, c = score(pos)
        sub = {d: ps[d] for d in pos}
        line(name, mean_per_position(s, c), bootstrap_dates(s, c, seed=a.seed),
             '(%d dates; pipeline on the same dates %+.2f%%)%s' % (
                 len(pos), mean_per_position(sub, {d: pc[d] for d in pos}) or 0,
                 '' if not skipped else ', %d dates skipped' % skipped))

    hits = sum(1 for d in dates for t, p in pipe[d].items() if p and p * excess[d][t] > 0)
    print('\nHit rate vs SPY (positions only): %.0f%% of %d.' % (100 * hits / n_pos, n_pos))
    print('Read: the pipeline adds value only if it beats random/sector draws, not just 0.')
    print('With %d dates in %d weeks the interval is wide; a result inside the random band is no evidence either way.'
          % (len(dates), len({week_of(d) for d in dates})))


if __name__ == '__main__':
    main()
