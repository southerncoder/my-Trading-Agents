"""Tests for tools/score-baselines.py: hand-written prices, no service calls.  python -m unittest tools/test_score_baselines.py"""
import importlib.util
import json
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('score_baselines', Path(__file__).resolve().parent / 'score-baselines.py')
sb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sb)

DAYS = ['2030-01-0%d' % i for i in range(1, 10)]   # 9 made-up sessions
SPY = {d: 100.0 + i for i, d in enumerate(DAYS)}    # +1 a session


class PositionTest(unittest.TestCase):
    def test_labels(self):
        self.assertEqual(sb.position({'label': 'Buy now'}), 1)
        self.assertEqual(sb.position({'label': 'Short (bet price falls)'}), -1)
        for label in ('Buy if price reaches trigger', 'Wait', 'Exit', 'Trim', None):
            self.assertEqual(sb.position({'label': label}), 0)


class PriceTest(unittest.TestCase):
    def test_parse_closes_skips_comments_and_header(self):
        text = '# header\n\nDate,Open,High,Low,Close,Adj Close,Volume\n2030-01-01,1,2,0.5,1.5,1.5,10\nbad line\n'
        self.assertEqual(sb.parse_closes(text), {'2030-01-01': 1.5})

    def test_excess_return_uses_sessions_not_calendar_days(self):
        stock = {d: 50.0 for d in DAYS}
        stock[DAYS[5]] = 55.0
        # call on a non-session day before DAYS[0] maps to DAYS[0]; 5 sessions later is DAYS[5]
        v = sb.excess_return(stock, SPY, '2029-12-31', 5)
        self.assertAlmostEqual(v, (55 / 50 - 105 / 100) * 100)

    def test_excess_return_none_when_future_unknown(self):
        self.assertIsNone(sb.excess_return({d: 1.0 for d in DAYS}, SPY, DAYS[5], 5))

    def test_past_return_has_no_look_ahead(self):
        stock = {d: 10.0 + i for i, d in enumerate(DAYS)}
        self.assertAlmostEqual(sb.past_return(stock, DAYS[3], 2), (13 / 11 - 1) * 100)
        self.assertIsNone(sb.past_return(stock, DAYS[1], 2))


class RankingTest(unittest.TestCase):
    ROWS = [{'ticker': t, 'k': k} for t, k in (('A', 3), ('B', 1), ('C', None), ('D', 2))]

    def test_longs_high_shorts_low_none_skipped(self):
        self.assertEqual(sb.ranked_positions(self.ROWS, lambda r: r['k'], 1, 1), {'A': 1, 'B': -1})

    def test_too_few_rows_with_data(self):
        self.assertIsNone(sb.ranked_positions(self.ROWS, lambda r: r['k'], 2, 2))

    def test_no_shorts(self):
        self.assertEqual(sb.ranked_positions(self.ROWS, lambda r: r['k'], 2, 0), {'A': 1, 'D': 1})

    def test_rating(self):
        self.assertEqual(sb.rating({'analyst': 'Buy (2.1 avg, 30 analysts)'}), 2.1)
        self.assertIsNone(sb.rating({}))


class ScoreTest(unittest.TestCase):
    def test_date_score_signs_shorts(self):
        self.assertEqual(sb.date_score({'A': 1, 'B': -1, 'C': 0}, {'A': 2.0, 'B': -3.0, 'C': 9.0}), 5.0)

    def test_mean_and_bootstrap(self):
        scores, counts = {'2030-01-07': 4.0, '2030-01-14': -2.0}, {'2030-01-07': 2, '2030-01-14': 1}
        self.assertAlmostEqual(sb.mean_per_position(scores, counts), 2 / 3)
        lo, hi = sb.bootstrap_dates(scores, counts, draws=500)
        self.assertLessEqual(lo, hi)
        self.assertGreaterEqual(lo, -2.0)
        self.assertLessEqual(hi, 2.0)

    def test_bootstrap_needs_two_weeks(self):
        # Monday and Tuesday of one week are one block: no interval from a single block
        same_week = {'2030-01-07': 1.0, '2030-01-08': -1.0}
        self.assertIsNone(sb.bootstrap_dates(same_week, {d: 1 for d in same_week}))
        self.assertEqual(sb.week_of('2030-01-10'), '2030-01-07')

    def test_percentile(self):
        self.assertEqual(sb.percentile_of(2, [1, 2, 3, 4]), 0.25)


class ArchivedRatingTest(unittest.TestCase):
    def test_missing_ratings_come_from_the_archive_only(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp) / '2030-01-02' / '20300102-170000-nightly'
            d.mkdir(parents=True)
            (d / 'manifest.json').write_text('{}', encoding='utf-8')
            (d / 'AAA.json').write_text(json.dumps({'row': {'ticker': 'AAA', 'analyst': '2.1 - Buy'}}), encoding='utf-8')
            ratings = sb.archived_ratings(tmp)
        self.assertEqual(ratings, {('2030-01-02', 'AAA'): '2.1 - Buy'})
        rows = [{'date': '2030-01-02', 'ticker': 'AAA'}, {'date': '2030-01-02', 'ticker': 'AAA', 'analyst': '1.5 - Strong Buy'},
                {'date': '2030-01-03', 'ticker': 'AAA'}]
        out = sb.with_ratings(rows, ratings)
        self.assertEqual([sb.rating(r) for r in out], [2.1, 1.5, None])
        self.assertNotIn('analyst', rows[0], 'the ledger rows themselves are not changed')


if __name__ == '__main__':
    unittest.main()
