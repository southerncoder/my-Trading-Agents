#!/usr/bin/env python3
"""Keep everything from an analysis run, append-only, so the system can be improved from its own history.

Per run it writes (never replacing an earlier run):
  data/ledger/runs/<date>/<run_id>/manifest.json   run id, kind, code version, models, who succeeded or failed
  data/ledger/runs/<date>/<run_id>/<TICKER>.log.gz the raw transcript, byte for byte
  data/ledger/runs/<date>/<run_id>/<TICKER>.json   every layer's full text, each layer's verdict, the result row
  data/ledger/history.jsonl                        one full row per ticker per run (all market fields too)

decisions.jsonl stays the "latest call" view the app reads; history.jsonl is the complete record.

Usage:
  archive-run.py run --eval-dir D --date YYYY-MM-DD --kind nightly|ondemand --rows rows.json [--meta meta.json]
  archive-run.py import-eval --eval-root logs/eval        (one-time: bring older raw logs into the archive)
  archive-run.py backfill --analysis-dir data/ledger/analysis   (one-time: verdicts for past nights, marked heuristic)
"""
import argparse
import datetime
import gzip
import importlib.util
import json
import pathlib
import re
import subprocess
import sys

_here = pathlib.Path(__file__).parent
_spec = importlib.util.spec_from_file_location('extract_pipeline', _here / 'extract-pipeline.py')
_ep = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_ep)

LAYERS = ['market', 'social', 'news', 'fundamentals', 'bull', 'bear', 'research_manager', 'trader',
          'aggressive', 'conservative', 'neutral', 'pm']

STATED = re.compile(r'VERDICT:\W*(BULLISH|NEUTRAL|BEARISH)\W*(?:CONFIDENCE:\W*(\d{1,2}))?', re.I)
HEUR_LINE = re.compile(r'(overall|outlook|recommendation|rating|proposal|verdict)', re.I)
HEUR_WORD = re.compile(r'\b(bullish|bearish|neutral|strong buy|strong sell|buy|sell|hold)\b', re.I)
WORD_TO_VERDICT = {'bullish': 'bullish', 'buy': 'bullish', 'strong buy': 'bullish',
                   'bearish': 'bearish', 'sell': 'bearish', 'strong sell': 'bearish',
                   'neutral': 'neutral', 'hold': 'neutral'}


def parse_verdict(text):
    """A layer's own VERDICT line when it wrote one (reliable); else a clearly labelled text guess; else None."""
    if not text:
        return None
    found = STATED.findall(text)
    if found:
        word, conf = found[-1]
        return {'verdict': word.lower(), 'confidence': int(conf) if conf else None, 'method': 'stated'}
    for line in reversed(text.splitlines()):
        if len(line) < 300 and HEUR_LINE.search(line):
            m = HEUR_WORD.search(line)
            if m:
                return {'verdict': WORD_TO_VERDICT[m.group(1).lower()], 'confidence': None, 'method': 'heuristic'}
    return None


def layer_verdicts(d):
    """{layer: verdict or None} for every layer. The Portfolio Manager's verdict comes from its JSON decision."""
    out = {}
    for k in LAYERS:
        if k == 'pm':
            pj = d.get('pm_json') if isinstance(d.get('pm_json'), dict) else None
            word = str((pj or {}).get('decision', '')).lower()
            conf = (pj or {}).get('confidence')
            if word in WORD_TO_VERDICT:   # confidence rounds half up, like Math.round in the web app (Python's round() goes to even)
                out[k] = {'verdict': WORD_TO_VERDICT[word],
                          'confidence': int(conf * 10 + 0.5) if isinstance(conf, (int, float)) and conf <= 1 else None,
                          'method': 'stated'}
            else:
                out[k] = parse_verdict(d.get(k, ''))
        else:
            out[k] = parse_verdict(d.get(k, ''))
    return out


_SEC_OK = 'SEC filings delivered'
_SEC_FAIL = 'SEC fundamentals unavailable'


def sec_status(text):
    """Whether the SEC EDGAR block reached the fundamentals analyst, from the pipeline's own log lines.
    'delivered', 'no_filer' (the SEC has no filer, e.g. an ETF), 'unreachable', or None for transcripts made
    before the pipeline logged it."""
    for line in reversed(text.splitlines()):
        if _SEC_OK in line:
            return 'delivered'
        if _SEC_FAIL in line:
            return 'no_filer' if '"status":404' in line else 'unreachable'
    return None


_REG_OK = 'Regulatory flags delivered'
_REG_FAIL = 'Regulatory flags unavailable'


def _log_metadata(line):
    """The metadata object of a pipeline log line. JSON-mode lines carry their own top-level "level" (the log
    severity), so the metadata is read from its own key; human-format lines end with ' | {json}'."""
    start = line.find('{')
    if start < 0:
        return {}
    for candidate in (line[start:], line[line.rfind(' | ') + 3:] if ' | ' in line else ''):
        try:
            data = json.loads(candidate)
        except ValueError:
            continue
        if isinstance(data, dict):
            inner = data.get('metadata') or data.get('meta')
            return inner if isinstance(inner, dict) else data
    return {}

def regulatory_status(text):
    """What the regulatory-flags block told the fundamentals analyst, from the pipeline's own log lines:
    {'status': 'delivered', 'level': 'alert'|'watch'|'none', 'flags': n}, or status 'unreachable' (level and flags
    None, so an outage is never read as "nothing flagged"), or None for transcripts made before the pipeline logged it."""
    for line in reversed(text.splitlines()):
        if _REG_OK in line:
            meta = _log_metadata(line)
            level, flags = meta.get('level'), meta.get('flags')
            return {'status': 'delivered', 'level': level if isinstance(level, str) else None, 'flags': flags if isinstance(flags, int) else None}
        if _REG_FAIL in line:
            return {'status': 'unreachable', 'level': None, 'flags': None}
    return None


def _git_sha():
    try:
        return subprocess.run(['git', 'rev-parse', 'HEAD'], cwd=_here, capture_output=True, text=True, timeout=10).stdout.strip() or None
    except Exception:
        return None


def _unique_dir(base):
    """base, or base-2, base-3 ... so a repeated run id never overwrites anything."""
    p, n = base, 2
    while p.exists():
        p = base.with_name(f'{base.name}-{n}')
        n += 1
    p.mkdir(parents=True)
    return p


_SAFE_TICKER = re.compile(r'^[A-Za-z]{1,5}([.-][A-Za-z])?$')   # same shape the on-demand path accepts; keeps tickers out of path tricks


def archive(eval_dir, ledger_dir, date, kind, run_id, rows, meta, extract=None):
    extract = extract or _ep.extract
    eval_dir, ledger_dir = pathlib.Path(eval_dir), pathlib.Path(ledger_dir)
    run = _unique_dir(ledger_dir / 'runs' / date / run_id)
    ok, failed, rejected, history = [], [], [], []
    for row in rows:
        t = row['ticker']
        if not isinstance(t, str) or not _SAFE_TICKER.match(t):
            rejected.append(t)
            continue
        log = next(iter(sorted(eval_dir.glob(f'{t}-*.log'))), None)
        layers, sec, reg = {}, None, None
        if log:
            raw = log.read_bytes()
            (run / f'{t}.log.gz').write_bytes(gzip.compress(raw))
            layers = extract(log) or {}
            text = raw.decode('utf-8-sig', 'replace')
            sec, reg = sec_status(text), regulatory_status(text)
        verdicts = layer_verdicts(layers) if layers else {k: None for k in LAYERS}
        (ok if layers else failed).append(t)
        (run / f'{t}.json').write_text(json.dumps({'ticker': t, 'row': row, 'layers': layers, 'layer_verdicts': verdicts,
                                                   'sources': {'sec_filings': sec, 'regulatory': reg}}, ensure_ascii=False), encoding='utf-8')
        history.append({**row, 'date': date, 'run_id': run.name, 'kind': kind, 'layer_verdicts': verdicts, 'sec_filings': sec, 'regulatory': reg,
                        'archived': bool(layers), **{k: v for k, v in meta.items() if k not in row}})
    manifest = {'run_id': run.name, 'kind': kind, 'date': date, 'archived_at': datetime.datetime.now().isoformat(timespec='seconds'),
                'git_sha': _git_sha(), 'tickers_ok': ok, 'tickers_failed': failed, 'tickers_rejected': rejected, 'meta': meta}
    (run / 'manifest.json').write_text(json.dumps(manifest, indent=1, ensure_ascii=False), encoding='utf-8')
    ledger_dir.mkdir(parents=True, exist_ok=True)
    with open(ledger_dir / 'history.jsonl', 'a', encoding='utf-8') as fh:   # append only, never rewritten
        for h in history:
            fh.write(json.dumps(h, ensure_ascii=False) + '\n')
    return run


def _load(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf-8-sig')) if path else {}


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    r = sub.add_parser('run')
    r.add_argument('--eval-dir', required=True)
    r.add_argument('--date', required=True)
    r.add_argument('--kind', default='nightly')
    r.add_argument('--rows', required=True)
    r.add_argument('--meta')
    r.add_argument('--run-id')
    r.add_argument('--ledger-dir', default=str(_here.parent / 'data' / 'ledger'))
    i = sub.add_parser('import-eval')
    i.add_argument('--eval-root', default=str(_here.parent / 'logs' / 'eval'))
    i.add_argument('--ledger-dir', default=str(_here.parent / 'data' / 'ledger'))
    b = sub.add_parser('backfill')
    b.add_argument('--analysis-dir', default=str(_here.parent / 'data' / 'ledger' / 'analysis'))
    b.add_argument('--ledger-dir', default=str(_here.parent / 'data' / 'ledger'))
    a = ap.parse_args()

    if a.cmd == 'run':
        rows = _load(a.rows)
        rows = rows if isinstance(rows, list) else [rows]
        run_id = a.run_id or datetime.datetime.now().strftime('%Y%m%d-%H%M%S') + '-' + a.kind
        run = archive(a.eval_dir, a.ledger_dir, a.date, a.kind, run_id, rows, _load(a.meta))
        print(f'Archived run to {run}')
    elif a.cmd == 'import-eval':
        ledger = pathlib.Path(a.ledger_dir)
        for d in sorted(p for p in pathlib.Path(a.eval_root).iterdir() if p.is_dir()):
            name = f'legacy-{d.name}'
            date = datetime.date.fromtimestamp(d.stat().st_mtime).isoformat()
            if any((ledger / 'runs').glob(f'*/{name}*')):
                continue   # already imported
            tickers = sorted({f.name.rsplit('-', 1)[0] for f in d.glob('*.log')})
            if tickers:
                archive(d, ledger, date, 'legacy', name, [{'ticker': t} for t in tickers], {'source': 'logs/eval', 'imported': True})
                print('imported', d.name, len(tickers), 'tickers')
    elif a.cmd == 'backfill':
        ledger = pathlib.Path(a.ledger_dir)
        have = set()
        hp = ledger / 'history.jsonl'
        if hp.exists():
            have = {(h.get('date'), h.get('ticker'), h.get('run_id')) for h in map(json.loads, hp.read_text(encoding='utf-8').splitlines() if hp.exists() else [])}
        with open(hp, 'a', encoding='utf-8') as fh:
            for f in sorted(pathlib.Path(a.analysis_dir).glob('*.json')):
                date = f.stem
                for t, layers in json.loads(f.read_text(encoding='utf-8')).items():
                    rid = f'backfill-{date}'
                    if (date, t, rid) in have:
                        continue
                    fh.write(json.dumps({'date': date, 'ticker': t, 'run_id': rid, 'kind': 'backfill', 'layer_verdicts': layer_verdicts(layers), 'archived': True}, ensure_ascii=False) + '\n')
        print('backfilled verdicts (heuristic) for past nights')


if __name__ == '__main__':
    sys.exit(main())
