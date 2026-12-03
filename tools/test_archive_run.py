"""Tests for tools/archive-run.py. Run: python -m unittest tools/test_archive_run.py -v"""
import gzip
import importlib.util
import json
import pathlib
import tempfile
import unittest

_spec = importlib.util.spec_from_file_location('archive_run', pathlib.Path(__file__).with_name('archive-run.py'))
ar = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ar)


class ParseVerdict(unittest.TestCase):
    def test_stated_line(self):
        v = ar.parse_verdict('blah\nVERDICT: BULLISH; CONFIDENCE: 7\nENTRY STANCE: WAIT')
        self.assertEqual((v['verdict'], v['confidence'], v['method']), ('bullish', 7, 'stated'))

    def test_stated_with_markdown_and_no_confidence(self):
        v = ar.parse_verdict('**VERDICT: bearish**')
        self.assertEqual((v['verdict'], v['confidence'], v['method']), ('bearish', None, 'stated'))

    def test_last_stated_line_wins(self):
        v = ar.parse_verdict('VERDICT: BULLISH; CONFIDENCE: 9\n...\nVERDICT: NEUTRAL; CONFIDENCE: 4')
        self.assertEqual(v['verdict'], 'neutral')

    def test_heuristic_from_outlook_line(self):
        v = ar.parse_verdict('### Conclusion\n- **Overall Social Sentiment Outlook:** Bullish (Short-term).')
        self.assertEqual((v['verdict'], v['method']), ('bullish', 'heuristic'))

    def test_heuristic_from_recommendation(self):
        v = ar.parse_verdict('- **Recommendation**: BUY\n- **Entry**: pullback')
        self.assertEqual((v['verdict'], v['method']), ('bullish', 'heuristic'))

    def test_unreadable_is_unknown_not_guessed(self):
        self.assertIsNone(ar.parse_verdict('Some prose with no stance at all.'))
        self.assertIsNone(ar.parse_verdict(''))


class LayerVerdicts(unittest.TestCase):
    def test_all_layers_and_pm_from_json(self):
        d = {'market': 'VERDICT: NEUTRAL; CONFIDENCE: 6', 'social': 'x', 'pm_json': {'decision': 'HOLD', 'confidence': 0.6}}
        out = ar.layer_verdicts(d)
        self.assertEqual(out['market']['verdict'], 'neutral')
        self.assertIsNone(out['social'])
        self.assertEqual(out['pm'], {'verdict': 'neutral', 'confidence': 6, 'method': 'stated'})
        self.assertEqual(set(out), set(ar.LAYERS))


class SecStatus(unittest.TestCase):
    # Lines as the pipeline's logger writes them into the transcript (colour codes included).
    OK = '2026-11-30 22:56:01.100 [\x1b[32mINFO\x1b[39m] agent:SecFundamentals:secFundamentalsBlock - \x1b[32mSEC filings delivered\x1b[39m | {"ticker":"NKE"}'
    NO_FILER = '[\x1b[33mWARN\x1b[39m] agent:SecFundamentals:secFundamentalsBlock - SEC fundamentals unavailable | {"ticker":"SPY","status":404}'
    DOWN = '[\x1b[33mWARN\x1b[39m] agent:SecFundamentals:secFundamentalsBlock - SEC fundamentals unavailable | {"ticker":"NKE","reason":"ECONNREFUSED"}'

    def test_delivered(self):
        self.assertEqual(ar.sec_status('x\n' + self.OK + '\ny'), 'delivered')

    def test_no_sec_filer(self):
        self.assertEqual(ar.sec_status(self.NO_FILER), 'no_filer')

    def test_service_unreachable(self):
        self.assertEqual(ar.sec_status(self.DOWN), 'unreachable')

    def test_older_transcript_without_markers_is_unknown(self):
        self.assertIsNone(ar.sec_status('raw transcript text'))


class RegulatoryStatus(unittest.TestCase):
    ALERT = '2026-11-30 22:56:01.100 [\x1b[32mINFO\x1b[39m] agent:RegulatoryFlags:regulatoryFlagsBlock - \x1b[32mRegulatory flags delivered\x1b[39m | {"ticker":"NVDA","asOf":"2026-11-20","level":"alert","flags":3}'
    QUIET = '[\x1b[32mINFO\x1b[39m] agent:RegulatoryFlags:regulatoryFlagsBlock - Regulatory flags delivered | {"ticker":"KO","level":"none","flags":0}'
    DOWN = '[\x1b[33mWARN\x1b[39m] agent:RegulatoryFlags:regulatoryFlagsBlock - Regulatory flags unavailable | {"ticker":"NVDA","reason":"ECONNREFUSED"}'

    def test_records_the_level_and_count_the_analyst_saw(self):
        self.assertEqual(ar.regulatory_status('x\n' + self.ALERT + '\ny'), {'status': 'delivered', 'level': 'alert', 'flags': 3})

    JSON_ALERT = '{"level":"info","message":"Regulatory flags delivered","metadata":{"ticker":"NVDA","asOf":"2026-11-20","level":"alert","flags":3}}'

    def test_json_log_line_reads_the_metadata_level_not_the_log_level(self):
        self.assertEqual(ar.regulatory_status(self.JSON_ALERT), {'status': 'delivered', 'level': 'alert', 'flags': 3})
    def test_quiet_company(self):
        self.assertEqual(ar.regulatory_status(self.QUIET), {'status': 'delivered', 'level': 'none', 'flags': 0})

    def test_an_outage_is_recorded_not_read_as_all_clear(self):
        self.assertEqual(ar.regulatory_status(self.DOWN), {'status': 'unreachable', 'level': None, 'flags': None})

    def test_older_transcript_without_markers_is_unknown(self):
        self.assertIsNone(ar.regulatory_status('raw transcript text'))


class Archive(unittest.TestCase):
    def setUp(self):
        self.tmp = pathlib.Path(tempfile.mkdtemp())
        self.eval = self.tmp / 'eval'
        self.eval.mkdir()
        (self.eval / 'AAA-1.log').write_text('raw transcript text', encoding='utf-8')
        self.ledger = self.tmp / 'ledger'

    def run_it(self, run_id):
        rows = [{'ticker': 'AAA', 'decision': 'HOLD', 'price': 10.0, 'pe': 15.2}]
        return ar.archive(eval_dir=self.eval, ledger_dir=self.ledger, date='2026-11-30', kind='nightly',
                          run_id=run_id, rows=rows, meta={'profile': 'p'}, extract=lambda p: {'market': 'VERDICT: BULLISH; CONFIDENCE: 8'})

    def test_writes_manifest_log_ticker_json_and_history(self):
        run = self.run_it('r1')
        self.assertEqual(json.loads((run / 'manifest.json').read_text(encoding='utf-8'))['tickers_ok'], ['AAA'])
        self.assertEqual(gzip.decompress((run / 'AAA.log.gz').read_bytes()).decode('utf-8'), 'raw transcript text')
        t = json.loads((run / 'AAA.json').read_text(encoding='utf-8'))
        self.assertEqual(t['layers']['market'], 'VERDICT: BULLISH; CONFIDENCE: 8')
        self.assertEqual(t['layer_verdicts']['market']['verdict'], 'bullish')
        hist = [json.loads(l) for l in (self.ledger / 'history.jsonl').read_text(encoding='utf-8').splitlines()]
        self.assertEqual(hist[0]['run_id'], 'r1')
        self.assertEqual(hist[0]['pe'], 15.2)
        self.assertEqual(hist[0]['layer_verdicts']['market']['confidence'], 8)
        self.assertEqual(t['sources'], {'sec_filings': None, 'regulatory': None})
        self.assertIsNone(hist[0]['sec_filings'])
        self.assertIsNone(hist[0]['regulatory'])

    def test_records_what_regulatory_flags_the_analyst_was_shown(self):
        (self.eval / 'AAA-1.log').write_text('start\n' + RegulatoryStatus.ALERT + '\nend', encoding='utf-8')
        run = self.run_it('r1')
        want = {'status': 'delivered', 'level': 'alert', 'flags': 3}
        self.assertEqual(json.loads((run / 'AAA.json').read_text(encoding='utf-8'))['sources']['regulatory'], want)
        hist = [json.loads(l) for l in (self.ledger / 'history.jsonl').read_text(encoding='utf-8').splitlines()]
        self.assertEqual(hist[0]['regulatory'], want)

    def test_records_whether_sec_filings_reached_the_analyst(self):
        (self.eval / 'AAA-1.log').write_text('start\n' + SecStatus.OK + '\nend', encoding='utf-8')
        run = self.run_it('r1')
        self.assertEqual(json.loads((run / 'AAA.json').read_text(encoding='utf-8'))['sources']['sec_filings'], 'delivered')
        hist = [json.loads(l) for l in (self.ledger / 'history.jsonl').read_text(encoding='utf-8').splitlines()]
        self.assertEqual(hist[0]['sec_filings'], 'delivered')

    def test_second_run_never_replaces_the_first(self):
        self.run_it('r1')
        self.run_it('r2')
        hist = (self.ledger / 'history.jsonl').read_text(encoding='utf-8').splitlines()
        self.assertEqual([json.loads(l)['run_id'] for l in hist], ['r1', 'r2'])
        self.assertTrue((self.ledger / 'runs' / '2026-11-30' / 'r1' / 'AAA.json').exists())

    def test_reusing_a_run_id_does_not_overwrite(self):
        first = self.run_it('same')
        second = self.run_it('same')
        self.assertNotEqual(first, second)
        self.assertTrue(first.exists() and second.exists())

    def test_ticker_without_a_log_is_recorded_as_failed(self):
        rows = [{'ticker': 'AAA'}, {'ticker': 'BBB'}]
        run = ar.archive(eval_dir=self.eval, ledger_dir=self.ledger, date='2026-11-30', kind='nightly', run_id='r3',
                         rows=rows, meta={}, extract=lambda p: {})
        m = json.loads((run / 'manifest.json').read_text(encoding='utf-8'))
        self.assertIn('BBB', m['tickers_failed'])
        hist = [json.loads(l) for l in (self.ledger / 'history.jsonl').read_text(encoding='utf-8').splitlines()]
        self.assertEqual({h['ticker'] for h in hist}, {'AAA', 'BBB'})  # failures are stored too

    def test_unsafe_ticker_is_rejected_and_nothing_is_written_outside_the_run(self):
        rows = [{'ticker': '../../evil'}, {'ticker': 'a/b'}, {'ticker': 'AAA'}]
        run = ar.archive(eval_dir=self.eval, ledger_dir=self.ledger, date='2026-11-30', kind='nightly', run_id='r4',
                         rows=rows, meta={}, extract=lambda p: {'market': 'VERDICT: BULLISH; CONFIDENCE: 8'})
        m = json.loads((run / 'manifest.json').read_text(encoding='utf-8'))
        self.assertEqual(m['tickers_rejected'], ['../../evil', 'a/b'])
        self.assertEqual(m['tickers_ok'], ['AAA'])
        self.assertEqual(sorted(f.name for f in run.iterdir()), ['AAA.json', 'AAA.log.gz', 'manifest.json'])
        self.assertFalse((self.ledger / 'evil.json').exists())
        hist = [json.loads(l) for l in (self.ledger / 'history.jsonl').read_text(encoding='utf-8').splitlines()]
        self.assertEqual([h['ticker'] for h in hist], ['AAA'])


class SharedVerdictCases(unittest.TestCase):
    """The same cases are run by the TypeScript parser (services/web-frontend analysisStages.test.ts). Change both or neither."""
    cases = json.loads(pathlib.Path(__file__).with_name('fixtures').joinpath('verdict-cases.json').read_text(encoding='utf-8'))

    @staticmethod
    def neutral(v):
        return None if v is None else {'verdict': v['verdict'], 'confidence': v['confidence'], 'stated': v['method'] == 'stated'}

    def test_parse_cases(self):
        for c in self.cases['parse']:
            with self.subTest(c['name']):
                self.assertEqual(self.neutral(ar.parse_verdict(c['text'])), c['expect'])

    def test_pm_cases(self):
        for c in self.cases['pm']:
            with self.subTest(c['name']):
                self.assertEqual(self.neutral(ar.layer_verdicts(c['stored'])['pm']), c['expect'])


if __name__ == '__main__':
    unittest.main()
