"""Tests for tools/score-repeats.py: hand-written calls, no service calls.  python -m unittest tools/test_score_repeats.py"""
import importlib.util
import unittest
from datetime import date, timedelta
from pathlib import Path

spec = importlib.util.spec_from_file_location('score_repeats', Path(__file__).resolve().parent / 'score-repeats.py')
sr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sr)

DAY = '2030-01-01'


def row(ticker, label, day=DAY):
    return {'date': day, 'ticker': ticker, 'label': label}


def run(decision, action):
    return {'Decision': decision, 'Action': action}


def call(ticker, repeated, gain, side=1, day=DAY):
    return {'date': day, 'ticker': ticker, 'side': side, 'repeated': repeated, 'second': '', 'gain': gain}


def many(gain_repeated, gain_other, weeks=5, each=5):
    out = []
    for w in range(weeks):
        day = (date(2030, 1, 7) + timedelta(weeks=w)).isoformat()
        out += [call('R%d' % i, True, gain_repeated + i * 0.1, day=day) for i in range(each)]
        out += [call('N%d' % i, False, gain_other + i * 0.1, day=day) for i in range(each)]
    return out


class SplitTest(unittest.TestCase):
    def test_repeated_means_same_side_and_now(self):
        rows = [row(t, 'Buy now') for t in 'ABC'] + [row('D', 'Short (bet price falls)'), row('E', 'Short (bet price falls)'),
                row('F', 'Buy if price reaches trigger'), row('G', 'Buy now'), row('A', 'Buy now', '2030-01-02')]
        control = {DAY: {'A': run('BUY', 'enter_now'), 'B': run('BUY', 'wait_for_trigger'), 'C': run('SELL', 'enter_now'),
                         'D': run('SELL', 'enter_now'), 'E': run('SELL', 'hold_existing'), 'F': run('BUY', 'enter_now')}}
        got = {c['ticker']: c['repeated'] for c in sr.split_calls(rows, control)}
        # F waits, G and the second day's A have no second run: none of them is counted
        self.assertEqual(got, {'A': True, 'B': False, 'C': False, 'D': True, 'E': False})

    def test_a_rerun_replaces_the_earlier_row(self):
        rows = [row('A', 'Buy now'), row('A', 'Short (bet price falls)')]
        self.assertEqual([c['side'] for c in sr.split_calls(rows, {DAY: {'A': run('SELL', 'enter_now')}})], [-1])


class ScoreTest(unittest.TestCase):
    def test_shorts_gain_when_the_stock_lags(self):
        calls = [call('A', True, None), call('B', False, None, side=-1), call('C', True, None)]
        self.assertEqual([c['gain'] for c in sr.with_gain(calls, {(DAY, 'A'): 2.0, (DAY, 'B'): -3.0})], [2.0, 3.0, None])

    def test_group_leaves_unscored_calls_out_of_the_mean(self):
        g = sr.group([call('A', True, 2.0), call('B', True, -1.0), call('C', True, None)])
        self.assertEqual((g['calls'], g['scored'], g['mean'], g['won']), (3, 2, 0.5, 0.5))
        self.assertIsNone(sr.group([])['mean'])

    def test_chance_is_low_for_a_real_gap_and_not_for_the_reverse(self):
        self.assertLess(sr.chance(many(3, 0), draws=300), 0.05)
        self.assertGreater(sr.chance(many(0, 3), draws=300), 0.95)

    def test_a_gap_between_sides_or_nights_alone_cannot_be_judged(self):
        self.assertIsNone(sr.chance([call('A', True, 5.0), call('B', False, -5.0, side=-1)]))
        self.assertIsNone(sr.chance([call('A', True, 5.0), call('B', False, -5.0, day='2030-01-02')]))


class VerdictTest(unittest.TestCase):
    def test_too_early_until_both_groups_and_the_weeks_are_there(self):
        self.assertTrue(sr.verdict([call('A', True, None)], None).startswith('too early'))
        self.assertTrue(sr.verdict(many(3, 0, weeks=3, each=10), 0.01).startswith('too early'))
        self.assertTrue(sr.verdict(many(3, 0, weeks=5, each=3), 0.01).startswith('too early'))

    def test_verdicts(self):
        self.assertIn('did better by 3.00', sr.verdict(many(3, 0), 0.01))
        self.assertIn('no clear difference', sr.verdict(many(3, 0), 0.2))
        self.assertIn('no clear difference', sr.verdict(many(0, 3), 1.0))


if __name__ == '__main__':
    unittest.main()
