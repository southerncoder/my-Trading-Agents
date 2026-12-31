"""Tests for tools/archive-states.py: a hand-written archive, no service calls.  python -m unittest tools/test_archive_states.py"""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('archive_states', Path(__file__).resolve().parent / 'archive-states.py')
ast_ = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ast_)

LAYERS = {k: f'{k} text' for k in ast_.NEEDED}


def night(root, day, run, tickers, adjustments='all', kind='nightly', layers=LAYERS):
    d = Path(root) / day / run
    d.mkdir(parents=True)
    (d / 'manifest.json').write_text(json.dumps({'kind': kind, 'tickers_ok': tickers, 'meta': {'adjustments': adjustments}}), encoding='utf-8')
    for t in tickers:
        (d / f'{t}.json').write_text(json.dumps({'ticker': t, 'layers': layers}), encoding='utf-8')


class StateTest(unittest.TestCase):
    def test_layers_map_to_the_fields_each_stage_reads(self):
        s = ast_.to_state('AAA', '2030-01-02', LAYERS)
        self.assertEqual(s['investment_plan'], 'research_manager text')
        self.assertEqual(s['investment_debate_state']['bear_history'], 'bear text')
        self.assertEqual(s['trader_investment_plan'], 'trader text')
        self.assertEqual(s['risk_debate_state']['current_safe_response'], 'conservative text')
        self.assertEqual(s['risk_debate_state']['judge_decision'], '', 'the old PM answer is never carried over')

    def test_a_missing_stage_skips_the_call(self):
        self.assertIsNone(ast_.to_state('AAA', '2030-01-02', {**LAYERS, 'neutral': ' '}))

    def test_garbled_rule_lines_are_dropped(self):
        self.assertEqual(ast_.clean('\ufffd\ufffd\ufffd\ufffd\nPlan: wait \ufffd 5%\n\n\ufffd\ufffd'), 'Plan: wait \ufffd 5%')


class ArchiveTest(unittest.TestCase):
    def test_filters_and_newest_run_wins(self):
        with tempfile.TemporaryDirectory() as tmp:
            night(tmp, '2030-01-02', '20300102-170000-nightly', ['AAA', 'BBB'])
            night(tmp, '2030-01-02', '20300102-220000-nightly', ['AAA'], layers={**LAYERS, 'trader': 'newer'})
            night(tmp, '2030-01-03', '20300103-170000-nightly', ['AAA'], adjustments='all,cooloff')
            night(tmp, '2030-01-04', '20300104-170000-eval', ['AAA'], kind='eval')
            calls = ast_.archived_calls(tmp, adjustments='all')
            self.assertEqual([(d, t) for d, t, _ in calls], [('2030-01-02', 'AAA'), ('2030-01-02', 'BBB')])
            self.assertEqual(calls[0][2]['trader'], 'newer')
            self.assertEqual(len(ast_.archived_calls(tmp, since='2030-01-03')), 1)
            self.assertEqual([t for _, t, _ in ast_.archived_calls(tmp, tickers={'BBB'})], ['BBB'])


if __name__ == '__main__':
    unittest.main()
