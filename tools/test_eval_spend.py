"""Tests for tools/eval-spend.py: hand-written usage lines.  python -m unittest tools/test_eval_spend.py"""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('eval_spend', Path(__file__).resolve().parent / 'eval-spend.py')
es = importlib.util.module_from_spec(spec)
spec.loader.exec_module(es)


class EvalSpendTest(unittest.TestCase):
    def test_sums_calls_per_stage(self):
        with tempfile.TemporaryDirectory() as d:
            calls = [
                {'stage': 'trader', 'input_tokens': 100, 'output_tokens': 50, 'ms': 10, 'ok': True},
                {'stage': 'trader', 'input_tokens': None, 'output_tokens': None, 'ms': 5, 'ok': False},
                {'input_tokens': 1, 'output_tokens': 1, 'ms': 1, 'ok': True},
            ]
            (Path(d) / 'KO-1.usage.jsonl').write_text('\n'.join(json.dumps(c) for c in calls), encoding='utf-8')
            (Path(d) / 'KO-2.usage.jsonl').write_text('', encoding='utf-8')
            stages, runs = es.spend(d)
            self.assertEqual(runs, 2)
            self.assertEqual(stages['trader'], {'calls': 2, 'failed': 1, 'tokens': 150, 'ms': 15, 'known': 0, 'cached': 0})
            self.assertEqual(stages['(no stage)']['tokens'], 2)

    def test_cached_share_counts_only_calls_that_reported_it(self):
        with tempfile.TemporaryDirectory() as d:
            calls = [{'stage': 's', 'input_tokens': 100, 'cached_tokens': 60}, {'stage': 's', 'input_tokens': 900, 'cached_tokens': None}]
            (Path(d) / 'KO-1.usage.jsonl').write_text('\n'.join(json.dumps(c) for c in calls), encoding='utf-8')
            s = es.spend(d)[0]['s']
            self.assertEqual((s['known'], s['cached']), (100, 60))


if __name__ == '__main__':
    unittest.main()
