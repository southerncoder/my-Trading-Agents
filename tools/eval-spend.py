"""What a batch of analyze runs spent: model calls, tokens and time per stage, from the <ticker>-<n>.usage.jsonl files
eval-decisions.ps1 saves beside each run (one line per call, src/observability/llm-usage.ts).

  python tools/eval-spend.py logs/eval/<folder>
"""
import argparse
import json
from pathlib import Path


def spend(folder):
    """{stage: {calls, failed, tokens, ms}} and the number of runs that wrote usage."""
    stages, runs = {}, 0
    for f in sorted(Path(folder).glob('*.usage.jsonl')):
        runs += 1
        for line in f.read_text(encoding='utf-8').splitlines():
            if not line.strip():
                continue
            c = json.loads(line)
            s = stages.setdefault(c.get('stage') or '(no stage)', {'calls': 0, 'failed': 0, 'tokens': 0, 'ms': 0, 'known': 0, 'cached': 0})
            s['calls'] += 1
            s['failed'] += 0 if c.get('ok') else 1
            s['tokens'] += (c.get('input_tokens') or 0) + (c.get('output_tokens') or 0)
            s['ms'] += c.get('ms') or 0
            if c.get('cached_tokens') is not None:  # input of the calls that reported it, and how much was reused
                s['known'] += c.get('input_tokens') or 0
                s['cached'] += c['cached_tokens']
    return stages, runs


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('folder')
    stages, runs = spend(ap.parse_args().folder)
    if not runs:
        print('No usage files (runs from before telemetry, or none finished).')
        return
    total = {k: sum(s[k] for s in stages.values()) for k in ('calls', 'failed', 'tokens', 'ms', 'known', 'cached')}
    print(f"{runs} runs: {total['calls']} model calls ({total['failed']} failed), {total['tokens'] / 1e6:.2f}M tokens, "
          f"{total['tokens'] / runs / 1e3:.1f}k tokens a run")
    print(f"  input reused from cache: {100 * total['cached'] / total['known']:.0f}%" if total['known']
          else '  input reused from cache: not reported')
    for name, s in sorted(stages.items(), key=lambda kv: -kv[1]['tokens']):
        print(f"  {name:22} {s['calls']:5} calls  {s['tokens'] / max(s['calls'], 1) / 1e3:6.1f}k tokens a call  "
              f"{s['ms'] / max(s['calls'], 1) / 1e3:5.1f}s a call  {100 * s['tokens'] / max(total['tokens'], 1):4.0f}% of tokens" + (f"  {100 * s['cached'] / s['known']:3.0f}% of input cached" if s['known'] else ''))


if __name__ == '__main__':
    main()
