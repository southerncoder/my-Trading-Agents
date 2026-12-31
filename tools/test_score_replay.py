"""Tests for tools/score-replay.py: hand-written runs.  python -m unittest tools/test_score_replay.py"""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('score_replay', Path(__file__).resolve().parent / 'score-replay.py')
sr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sr)


def run(case, repeat, decision, action='wait_for_trigger', trader='WAIT', **kw):
    return {'case': case, 'repeat': repeat, 'decision': decision, 'action_now': action,
            'stances': {'trader': trader, 'portfolio_manager': 'NOW' if action == 'enter_now' else 'WAIT'}, **kw}


class ScoreReplayTest(unittest.TestCase):
    def test_load_skips_texts_and_spend_sums_usage(self):
        with tempfile.TemporaryDirectory() as d:
            u = {'calls': 5, 'failed': 0, 'input_tokens': 1000, 'output_tokens': 500, 'ms': 1}
            lines = [run('a', 1, 'BUY', usage=u), run('a', 2, 'BUY', usage=u), run('b', 1, 'HOLD')]
            (Path(d) / 'control.jsonl').write_text('\n'.join(json.dumps(r) for r in lines), encoding='utf-8')
            (Path(d) / 'control.texts.jsonl').write_text(json.dumps({'case': 'a', 'repeat': 1, 'texts': {}}), encoding='utf-8')
            arms = sr.load(d)
            self.assertEqual(list(arms), ['control'])
            self.assertEqual(sr.spend(arms['control']), {'runs': 2, 'calls': 10, 'tokens': 3000})

    def test_within_and_between(self):
        self.assertAlmostEqual(sr.within([run('a', 1, 'BUY'), run('a', 2, 'BUY'), run('a', 3, 'HOLD')]), 2 / 3)
        self.assertIsNone(sr.within([run('a', 1, 'BUY')]))
        self.assertEqual(sr.between([run('a', 1, 'BUY')], [run('a', 1, 'HOLD'), run('a', 2, 'BUY')]), 0.5)

    def test_first_split_names_the_stage(self):
        a = run('a', 1, 'BUY', 'enter_now', 'NOW')
        b = run('a', 2, 'HOLD', 'wait_for_trigger', 'WAIT')
        self.assertEqual(sr.first_split(a, b), 'trader')

    def test_excess_over_noise(self):
        # Arm A always BUY, arm B always HOLD: no noise in either, every cross pair disagrees.
        a = {c: [run(c, 1, 'BUY'), run(c, 2, 'BUY')] for c in 'xyz'}
        b = {c: [run(c, 1, 'HOLD'), run(c, 2, 'HOLD')] for c in 'xyz'}
        r = sr.compare(a, b, 200)
        self.assertEqual((r['between'], r['excess'], r['cases']), (1.0, 1.0, 3))
        # Two arms drawn from the same noisy mix: the cross pairs disagree about as often as the repeats, so ~no excess.
        import random
        rnd = random.Random(1)
        draw = lambda: {c: [run(c, i, rnd.choice(['BUY', 'HOLD'])) for i in (1, 2, 3)] for c in range(400)}
        r = sr.compare(draw(), draw(), 200)
        self.assertLess(abs(r['excess']), 2 * r['se'])
        self.assertLess(abs(r['excess']), 0.05)

    def test_pooled_over_many_arms(self):
        same = {c: [run(c, 1, 'BUY'), run(c, 2, 'BUY')] for c in 'xy'}
        other = {c: [run(c, 1, 'HOLD'), run(c, 2, 'HOLD')] for c in 'xy'}
        r = sr.pooled({'o0': same, 'o1': same, 'o2': other}, 100)
        # three arm pairs, two of which always disagree; no noise within arms
        self.assertAlmostEqual(r['excess'], 2 / 3)
        self.assertEqual(r['cases'], 2)

    def test_load_skips_failures_and_keeps_the_last_retry(self):
        with tempfile.TemporaryDirectory() as tmp:
            lines = [run('a', 1, 'BUY'), {'case': 'a', 'repeat': 2, 'error': 'timeout'}, run('a', 2, 'HOLD'), run('a', 1, 'SELL')]
            (Path(tmp) / 'control.jsonl').write_text('\n'.join(json.dumps(l) for l in lines), encoding='utf-8')
            arms = sr.load(tmp)
            self.assertEqual([r['decision'] for r in arms['control']['a']], ['SELL', 'HOLD'])


if __name__ == '__main__':
    unittest.main()
