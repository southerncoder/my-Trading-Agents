"""Tests for tools/score-arms.py: hand-written runs, no service calls.  python -m unittest tools/test_score_arms.py"""
import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('score_arms', Path(__file__).resolve().parent / 'score-arms.py')
sa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sa)


def run(decision, action):
    return {'Decision': decision, 'Action': action}


class PositionTest(unittest.TestCase):
    def test_only_acting_now_takes_a_position(self):
        self.assertEqual(sa.run_position(run('BUY', 'enter_now')), 1)
        self.assertEqual(sa.run_position(run('SELL', 'enter_now')), -1)
        self.assertEqual(sa.run_position(run('BUY', 'wait_for_trigger')), 0)
        self.assertEqual(sa.run_position(run('HOLD', 'enter_now')), 0)


class FolderTest(unittest.TestCase):
    def test_arm_dirs_tell_nightly_and_replay_apart(self):
        with tempfile.TemporaryDirectory() as tmp:
            for name in ('20300101-200000-cooloff-2030-01-01', '20300102-090000-pit-cooloff-2030-01-01',
                         '20300103-090000-pit-cooloff-2030-01-01', '20300101-200000-control-2030-01-01', '20300101-200000-cooloff-x'):
                (Path(tmp) / name).mkdir()
                (Path(tmp) / name / 'runs.csv').write_text('Ticker,Decision,Action\n', encoding='utf-8')
            self.assertEqual([p.name for p in sa.arm_dirs(tmp, 'cooloff', False).values()], ['20300101-200000-cooloff-2030-01-01'])
            self.assertEqual([p.name for p in sa.arm_dirs(tmp, 'cooloff', True).values()], ['20300103-090000-pit-cooloff-2030-01-01'])

    def test_since_leaves_out_earlier_trade_dates(self):
        with tempfile.TemporaryDirectory() as tmp:
            for name in ('20300101-200000-cooloff-2030-01-01', '20300102-200000-cooloff-2030-01-02', '20300103-200000-cooloff-2030-01-03'):
                (Path(tmp) / name).mkdir()
                (Path(tmp) / name / 'runs.csv').write_text('Ticker,Decision,Action\n', encoding='utf-8')
            self.assertEqual(list(sa.arm_dirs(tmp, 'cooloff', False, '2030-01-02')), ['2030-01-02', '2030-01-03'])
            self.assertEqual(len(sa.arm_dirs(tmp, 'cooloff', False)), 3)


class SummaryTest(unittest.TestCase):
    CTRL = {'2030-01-01': {'A': run('BUY', 'enter_now'), 'B': run('BUY', 'enter_now'), 'C': run('HOLD', 'wait_for_trigger')}}
    TRT = {'2030-01-01': {'A': run('HOLD', 'wait_for_trigger'), 'B': run('BUY', 'enter_now'), 'C': run('HOLD', 'wait_for_trigger'),
                          'D': run('BUY', 'enter_now')}}

    def test_pairs_only_tickers_in_both_arms(self):
        self.assertEqual([p[1] for p in sa.pair(self.CTRL, self.TRT)], ['A', 'B', 'C'])

    def test_summary_and_pass(self):
        r = sa.summarize(sa.pair(self.CTRL, self.TRT), {('2030-01-01', 'A'): -4.0, ('2030-01-01', 'B'): 1.0, ('2030-01-01', 'C'): 0.5})
        self.assertAlmostEqual(r['flip_rate'], 1 / 3)
        self.assertEqual((r['control_buys'], r['treatment_buys']), (2, 1))
        self.assertAlmostEqual(r['treatment_passed_ret'], -1.75)
        self.assertEqual(r['held_back_ret'], -4.0)
        # 50% fewer buys is over the 30% limit
        self.assertTrue(sa.verdict(r).startswith('FAIL: 50% fewer buys'))

    def test_held_back_winners_fail(self):
        r = {'control_buys': 10, 'treatment_buys': 9, 'treatment_buys_ret': 1.0, 'treatment_passed_ret': 0.0, 'held_back_ret': 2.0}
        self.assertIn('held back beat SPY', sa.verdict(r))
        r['held_back_ret'] = -1.0
        self.assertTrue(sa.verdict(r).startswith('PASS'))
        r['treatment_buys_ret'] = -0.5
        self.assertIn('do not beat the stocks it passed on', sa.verdict(r))

    def test_not_scorable_yet(self):
        r = sa.summarize(sa.pair(self.CTRL, self.TRT), {})
        self.assertTrue(sa.verdict(r).startswith('not scorable yet'))


if __name__ == '__main__':
    unittest.main()
