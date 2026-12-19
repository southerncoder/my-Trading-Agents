"""Tests for tools/render-professor-art.py. No image backend is needed: HTTP is faked."""
import base64
import importlib.util
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location('render_art', HERE / 'render-professor-art.py')
art = importlib.util.module_from_spec(spec)
spec.loader.exec_module(art)

PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')

PROFILE = {
    'default': 'forge', 'style_version': 1, 'style': 'owl style', 'negative': 'text', 'width': 64, 'height': 36, 'out_width': 32,
    'max_images_per_night': 10, 'timeout_s': 5,
    'backends': {
        'comfyui': {'url': 'http://comfy', 'workflow': 'tools/art/comfy-professor.json', 'checkpoint': 'model.safetensors', 'steps': 2, 'cfg': 6},
        'forge': {'url': 'http://forge', 'checkpoint': '<placeholder>', 'sampler': 'Euler', 'steps': 2, 'cfg': 6},
    },
}


class FakeHttp:
    def __init__(self, up=('forge',), text=(), human=(), history=None):
        self.up = up
        self.text = list(text)  # what the vision model answers to 'any text?', one per picture; 'down' = unavailable
        self.human = list(human)  # ... and to 'any human?'
        self.history = history  # the price-history service's CSV, or None when it is not reachable
        self.calls = []

    def __call__(self, method, url, body=None, timeout=10):
        self.calls.append((method, url, body))
        host = url.split('//')[1].split('/')[0]
        if host == 'ollama' and url.endswith('/api/chat'):
            asked_human = 'human being' in body['messages'][0]['content']
            answers = self.human if asked_human else self.text
            answer = answers.pop(0) if answers else 'NO'
            if answer == 'down':
                raise OSError('model unavailable')
            return json.dumps({'message': {'content': answer}}).encode()
        if host == 'ollama':
            return json.dumps({'models': [{'name': 'big:1'}]}).encode() if url.endswith('/api/ps') else b'{}'
        if host == 'yahoo' and self.history is not None:
            return self.history.encode()
        if host == 'forge' and 'forge' in self.up:
            return json.dumps({'images': [base64.b64encode(PNG).decode()]}).encode() if method == 'POST' else b'{}'
        if host == 'forge' and 'forge' in self.up:
            return json.dumps({'images': [base64.b64encode(PNG).decode()]}).encode() if method == 'POST' else b'{}'
        if host == 'comfy' and 'comfyui' in self.up:
            if url.endswith('/prompt'):
                return b'{"prompt_id": "p1"}'
            if '/history/' in url:
                return json.dumps({'p1': {'outputs': {'7': {'images': [{'filename': 'a.png', 'subfolder': '', 'type': 'output'}]}}}}).encode()
            return PNG if '/view?' in url else b'{}'
        raise OSError('connection refused')

    def generated(self):
        return [c for c in self.calls if c[1].endswith(('/txt2img', '/img2img', '/prompt'))]


SKETCH = {**PROFILE, 'render_style': 'drawn: {scene}', 'sketch': {'denoise': 0.7}, 'history_url': 'http://yahoo/h/{ticker}?{start}&{end}'}
HISTORY = '# Stock data\n# fetched today\n\n2026-12-03,105.6,110.1,104.5,107.69,107.69,26880700\n2026-12-04,101.4,102.5,96.6,97.52,97.52,56511500\n'


def row(ticker='KO', sections=('summary', 'timing'), **facts):
    return {'date': '2026-12-01', 'ticker': ticker, **facts,
            'educational_infographics': {'schema_version': 1, 'sections': {s: {'art_prompt': f'owl doing {s}'} for s in sections}}}


class RenderTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def run_render(self, http, rows, profile='cloud', art_profile=PROFILE):
        out = io.StringIO()
        with redirect_stdout(out):
            art.render(rows, '2026-12-01', self.root, art_profile, http=http, model_profile=profile, ollama='http://ollama')
        return out.getvalue()

    def test_the_sketch_is_sent_to_the_backend_for_redrawing(self):
        http = FakeHttp(history=HISTORY)
        r = row(sections=('timing', 'risk'), price=100, ma50=110, ma200=120, walk_away=90, action_now='wait_for_trigger', trigger_price=108)
        self.run_render(http, [r], art_profile=SKETCH)
        sent = [c for c in http.calls if c[1].endswith('/img2img')]
        self.assertEqual(len(sent), 2, 'no text-to-image call: the layout comes from the sketch')
        self.assertEqual(http.generated(), sent)
        body = sent[0][2]
        self.assertEqual(body['denoising_strength'], 0.7)
        self.assertTrue(body['init_images'][0])
        self.assertEqual(body['prompt'], 'drawn: owl doing timing')
        manifest = json.loads((self.root / '2026-12-01' / 'KO' / 'manifest.json').read_text(encoding='utf-8'))
        self.assertEqual(manifest['timing']['mode'], 'sketch')
        for mark in ('price', 'trigger', 'floor', 'ma50', 'ma200'):
            self.assertEqual(len(manifest['timing']['marks'][mark]), 2, mark)
        self.assertIn('score', manifest['risk']['marks'])
        self.assertEqual(sum(1 for c in http.calls if c[1].startswith('http://yahoo/')), 1, 'the price path is read once')
        # another day's price path is another picture, never a cache hit
        other = FakeHttp(history=HISTORY)
        self.run_render(other, [{**r, 'price': 80}], art_profile=SKETCH)
        again = json.loads((self.root / '2026-12-01' / 'KO' / 'manifest.json').read_text(encoding='utf-8'))
        self.assertNotEqual(again['timing']['key'], manifest['timing']['key'])

    def test_in_final_mode_story_panels_are_composed_by_code_too(self):
        http = FakeHttp(up=(), history=HISTORY)  # no image backend at all
        r = row(sections=('timing',), price=100, ma50=110, ma200=120, walk_away=90, action_now='wait_for_trigger', trigger_price=108)
        r['educational_infographics']['sections']['timing']['story'] = {
            'panels': [
                {'who': 'ivy', 'action': 'run', 'object': 'bus', 'scene': 'A young owl runs toward a bus far down the road.'},
                {'who': 'cal', 'action': 'wait', 'object': 'bus', 'scene': 'A young owl sits calmly watching the road.'},
                {'who': 'professor', 'action': 'point', 'object': 'flag', 'scene': 'The professor points at the bus.'},
            ],
        }
        out = self.run_render(http, [r], art_profile={**SKETCH, 'story_style': 'cast: {scene}', 'sketch': {'final': True, 'width': 320, 'height': 192}})
        self.assertEqual(http.generated(), [], 'nothing is sent to the image backend: every panel is drawn by code')
        manifest = json.loads((self.root / '2026-12-01' / 'KO' / 'manifest.json').read_text(encoding='utf-8'))
        self.assertEqual(sorted(manifest), ['timing', 'timing-1', 'timing-2', 'timing-3'])
        for name in ('timing-1', 'timing-2', 'timing-3'):
            self.assertEqual([manifest[name]['mode'], manifest[name]['backend']], ['sketch', 'code'])
        self.assertEqual(sorted(manifest[name]['marks']), ['ground', 'object', 'owl'])
        picture = Image.open(self.root / '2026-12-01' / 'KO' / manifest['timing-2']['file'])
        self.assertEqual(picture.size, (320, 192))

    def test_a_panel_the_code_cannot_draw_uses_the_text_prompt(self):
        http = FakeHttp(('forge',), history=HISTORY)  # forge up; a panel outside the sketch vocabulary cannot be composed
        r = row(sections=('timing',), price=100, ma50=110, ma200=120, walk_away=90, action_now='wait_for_trigger', trigger_price=108)
        r['educational_infographics']['sections']['timing']['story'] = {'panels': [{'who': 'visitor', 'scene': 'A visitor runs along.'}] * 3}
        self.run_render(http, [r], art_profile={**SKETCH, 'story_style': 'cast: {scene}', 'sketch': {'final': True, 'width': 320, 'height': 192}})
        self.assertTrue(http.generated()[0][1].endswith('/txt2img'), 'a panel outside the sketch vocabulary falls back to the text prompt')

    def test_the_code_drawing_can_be_the_picture_itself(self):
        http = FakeHttp(up=(), history=HISTORY)  # no image backend at all
        r = row(sections=('timing',), price=100, ma50=110, ma200=120, walk_away=90, action_now='wait_for_trigger', trigger_price=108)
        r['educational_infographics']['sections']['timing']['story'] = {'panels': [{'who': 'ivy', 'scene': 'runs'}] * 3}
        out = self.run_render(http, [r], art_profile={**SKETCH, 'sketch': {'final': True, 'width': 320, 'height': 192}})
        self.assertIn('story panels and slides without a sketch skipped', out)
        self.assertEqual(http.generated(), [])
        manifest = json.loads((self.root / '2026-12-01' / 'KO' / 'manifest.json').read_text(encoding='utf-8'))
        self.assertEqual(sorted(manifest), ['timing'])
        self.assertEqual([manifest['timing']['mode'], manifest['timing']['backend']], ['sketch', 'code'])
        self.assertIn('trigger', manifest['timing']['marks'])
        picture = Image.open(self.root / '2026-12-01' / 'KO' / manifest['timing']['file'])
        self.assertEqual(picture.size, (320, 192), 'drawn at the sketch size, not shrunk')
        self.assertEqual(sum(1 for c in http.calls if c[1].startswith('http://yahoo/')), 1)

    def test_the_text_prompt_is_used_when_nothing_can_be_sketched(self):
        http = FakeHttp()
        out = self.run_render(http, [row(sections=('timing',))], art_profile=SKETCH)  # no price: nothing to place
        self.assertTrue(http.generated()[0][1].endswith('/txt2img'))
        manifest = json.loads((self.root / '2026-12-01' / 'KO' / 'manifest.json').read_text(encoding='utf-8'))
        self.assertNotIn('mode', manifest['timing'])

    def test_a_missing_price_history_only_loses_the_price_path(self):
        out = self.run_render(FakeHttp(), [row(sections=('timing',), price=100)], art_profile=SKETCH)
        self.assertIn('no price history', out)
        http = FakeHttp(history=HISTORY)
        closes = art.load_closes(SKETCH, 'ORCL', '2026-12-04', http)
        self.assertEqual(closes, [107.69, 97.52])
        self.assertTrue(http.calls[0][1].endswith('/ORCL?2026-09-05&2026-12-04'), http.calls[0][1])

    def test_prompt_and_seed_are_deterministic(self):
        self.assertEqual(art.full_prompt(PROFILE, ' owl reading '), 'owl style, owl reading')
        seed = art.seed_for('KO', '2026-12-01', 'timing')
        self.assertEqual(seed, art.seed_for('KO', '2026-12-01', 'timing'))
        self.assertNotEqual(seed, art.seed_for('KO', '2026-12-01', 'risk'))
        self.assertTrue(0 <= seed < 2 ** 32)

    def test_scene_goes_where_the_style_asks(self):
        self.assertEqual(art.full_prompt({'style': 'cute owl, {scene}, flat'}, ' reading '), 'cute owl, reading, flat')

    def run_checked(self, http, attempts=3):
        profile = dict(PROFILE, text_check={'model': 'vision', 'attempts': attempts})
        out = io.StringIO()
        with redirect_stdout(out):
            art.render([row(sections=('timing',))], '2026-12-01', self.root, profile, http=http, ollama='http://ollama')
        return out.getvalue()

    def test_redraws_when_the_picture_shows_text(self):
        http = FakeHttp(text=['YES', 'NO'])
        out = self.run_checked(http)
        seeds = [c[2]['seed'] for c in http.generated()]
        self.assertEqual(len(seeds), 2)
        self.assertEqual(seeds[1], seeds[0] + 1)
        self.assertIn('1 drawn', out)
        self.assertTrue(any((self.root / '2026-12-01' / 'KO').glob('timing.*')))

    def test_redraws_when_a_human_shows_up_instead_of_an_owl(self):
        http = FakeHttp(human=['YES'])
        self.run_checked(http)
        self.assertEqual(len(http.generated()), 2)

    def test_earlier_nights_come_from_the_ledger_read_only(self):
        ledger = self.root / 'decisions.jsonl'
        lines = [
            {'date': '2026-11-30', 'ticker': 'KO', 'price': 60.0, 'label': 'Wait', 'action_now': 'wait_for_trigger'},
            {'date': '2026-12-01', 'ticker': 'KO', 'price': 61.0, 'label': 'Buy now', 'action_now': 'enter_now'},
            {'date': '2026-12-01', 'ticker': 'KO', 'price': 62.0, 'label': 'Buy now again', 'action_now': 'enter_now'},
            {'date': '2026-12-02', 'ticker': 'KO', 'price': 63.0, 'label': 'tonight itself', 'action_now': 'hold'},
            {'date': '2026-11-29', 'ticker': 'PEP', 'price': 150.0, 'label': 'Exit', 'action_now': 'exit'},
            {'date': '2026-11-28', 'ticker': 'KO', 'price': 'bad', 'label': 'skipped'},
        ]
        ledger.write_text('﻿' + '\n'.join(json.dumps(r) for r in lines) + '\nnot json', encoding='utf-8')
        nights = art.load_nights(ledger, ['KO'], '2026-12-02')
        self.assertEqual(sorted(nights), ['KO'], 'only the tickers asked for')
        self.assertEqual([n['date'] for n in nights['KO']], ['2026-11-30', '2026-12-01'], 'tonight and bad lines are left out, oldest first')
        self.assertEqual(nights['KO'][1]['price'], 62.0, 'a later line for the same night wins')
        self.assertEqual(art.load_nights(ledger, [], '2026-12-02').keys(), {'KO', 'PEP'})
        self.assertEqual(art.load_nights(self.root / 'missing.jsonl', [], '2026-12-02'), {}, 'an unreadable ledger is no nights, not a crash')
        self.assertEqual(len(art.load_nights(ledger, ['KO'], '2026-12-02', limit=1)['KO']), 1)

    def test_the_trend_slide_gets_the_nights_and_the_dates_of_the_closes(self):
        closes_csv = '# fetched\n\n' + '\n'.join(f'2026-11-{d:02d},1,1,1,{100 + d},1,1' for d in range(1, 31)) + '\n'
        r = row(sections=('trend',), price=130.0, action_now='enter_now', label='Buy now')
        r['educational_infographics']['sections']['trend']['forecast'] = 'sunny'
        nights = {'KO': [{'date': '2026-11-20', 'price': 120.0, 'label': 'Wait', 'action_now': 'wait_for_trigger'}]}
        profile = {**SKETCH, 'sketch': {'final': True, 'width': 320, 'height': 192}}
        plain, withnights = FakeHttp(up=(), history=closes_csv), FakeHttp(up=(), history=closes_csv)
        self.run_render(plain, [r], art_profile=profile)
        first = (self.root / '2026-12-01' / 'KO' / 'trend.webp').read_bytes()
        out = io.StringIO()
        with redirect_stdout(out):
            art.render([r], '2026-12-01', self.root / 'again', profile, http=withnights, ollama='http://ollama', nights=nights)
        second = (self.root / 'again' / '2026-12-01' / 'KO' / 'trend.webp').read_bytes()
        self.assertNotEqual(first, second, 'the night’s dot is drawn on the path')

    def test_students_become_owls_in_a_scene(self):
        profile = dict(PROFILE, story_style='{cast}: {scene}', cast={'ivy': 'owl'})
        self.assertEqual(art.story_prompt(profile, {'who': 'ivy', 'scene': 'A student and other Students queue'}), 'owl: A owl and other owls queue')

    def test_legacy_panels_are_read_back_out_of_their_own_scene(self):
        profile = dict(PROFILE, panel_defaults_by_section={'buy_low': 'knife', 'risk': 'stoplight_red'})
        # the scene names what happens and what it happens to
        self.assertEqual([art.fill_panel(profile, {'who': 'ivy', 'scene': 'Sprints toward a bus far down the road.'}, 'timing')[k] for k in ('action', 'object')], ['run', 'bus'])
        self.assertEqual([art.fill_panel(profile, {'who': 'ivy', 'scene': 'Grabs the falling kitchen knife off the shelf.'}, 'buy_low')[k] for k in ('action', 'object')], ['reach', 'knife'])
        self.assertEqual([art.fill_panel(profile, {'who': 'cal', 'scene': 'Sits calmly watching the road.'}, 'timing')[k] for k in ('action', 'object')], ['wait', 'box_falling'], 'no object named: the section default, box beyond it')
        self.assertEqual(art.fill_panel(profile, {'who': 'ivy', 'scene': 'Zooms past a green stoplight.'}, 'risk')['object'], 'stoplight_green')
        # the Professor always points; pushed and shoving are the act, the section default fills the object
        self.assertEqual([art.fill_panel(profile, {'who': 'professor', 'scene': 'Points at the exit door.'}, 'timing')[k] for k in ('action', 'object')], ['point', 'door_open'])
        self.assertEqual([art.fill_panel(profile, {'who': 'ivy', 'scene': 'Tries to push through a closed cafeteria door.'}, 'risk')[k] for k in ('action', 'object')], ['push', 'door_closed'])
        self.assertEqual([art.fill_panel(profile, {'who': 'cal', 'scene': 'Stands in line for the food truck.'}, 'risk')[k] for k in ('action', 'object')], ['wait', 'stoplight_red'], 'the section default when nothing in the scene matches')
        # typed panels pass through untouched
        self.assertEqual(art.fill_panel(profile, {'who': 'ivy', 'scene': 'runs', 'action': 'run', 'object': 'bus'}, 'timing')['object'], 'bus')

    def test_typed_panels_get_a_fully_detailed_generated_prompt(self):
        profile = dict(PROFILE,
                       story_template='one owl. {cast}. {pose}. {focus}. about: {scene}. no other owls.',
                       panel_actions={'run': 'sprinting hard'},
                       panel_objects={'bus': 'a mustard school bus'}, cast={'ivy': 'an excited owl'})
        typed = art.panel_prompt(profile, {'who': 'ivy', 'action': 'run', 'object': 'bus', 'scene': 'A student runs toward a bus'})
        self.assertEqual(typed, 'one owl. an excited owl. sprinting hard. a mustard school bus. about: A owl runs toward a bus. no other owls.')
        # untyped panels keep the old rich-enough path; empty templates fall back to it too
        bare = art.panel_prompt(dict(PROFILE, story_style='{cast}: {scene}', cast={'ivy': 'owl'}), {'who': 'ivy', 'scene': 'runs'})
        self.assertEqual(bare, 'owl: runs')
        missing = art.panel_prompt(dict(PROFILE, story_style='{cast}: {scene}', story_template='{cast}. {pose}', cast={'ivy': 'owl'}), {'who': 'ivy', 'scene': 'runs'})
        self.assertEqual(missing, 'owl: runs', 'a panel with no typed action falls back to the old path')

    def test_drops_the_slide_art_when_every_try_shows_text(self):
        out = self.run_checked(FakeHttp(text=['YES'] * 3))
        self.assertIn('every try showed text', out)
        self.assertIn('1 failed', out)
        self.assertFalse(list((self.root / '2026-12-01').glob('KO/timing.*')))

    def test_keeps_images_when_the_vision_model_is_unavailable(self):
        http = FakeHttp(text=['down'])
        out = self.run_checked(http)
        self.assertIn('text check unavailable', out)
        self.assertEqual(len(http.generated()), 1)
        self.assertTrue(any((self.root / '2026-12-01' / 'KO').glob('timing.*')))

    def test_story_panels_are_drawn_with_their_cast(self):
        profile = dict(PROFILE, story_style='owl, {cast}, {scene}', cast={'ivy': 'orange backpack', 'professor': 'tweed'})
        panels = [{'who': 'ivy', 'scene': 'runs'}, {'who': 'ivy', 'scene': 'trips'}, {'who': 'professor', 'scene': 'points'}]
        r = row(sections=('timing',))
        r['educational_infographics']['sections']['timing']['story'] = {'panels': panels}
        http = FakeHttp()
        out = io.StringIO()
        with redirect_stdout(out):
            art.render([r], '2026-12-01', self.root, profile, http=http, ollama='http://ollama')
        prompts = [c[2]['prompt'] for c in http.generated()]
        self.assertEqual(prompts, ['owl style, owl doing timing', 'owl, orange backpack, runs', 'owl, orange backpack, trips', 'owl, tweed, points'])
        folder = self.root / '2026-12-01' / 'KO'
        self.assertEqual(sorted(p.stem for p in folder.glob('*.*') if p.suffix != '.json'), ['timing', 'timing-1', 'timing-2', 'timing-3'])

    def test_writes_images_and_manifest(self):
        http = FakeHttp()
        self.run_render(http, [row()])
        folder = self.root / '2026-12-01' / 'KO'
        manifest = json.loads((folder / 'manifest.json').read_text(encoding='utf-8'))
        self.assertEqual(sorted(manifest), ['summary', 'timing'])
        for entry in manifest.values():
            self.assertTrue((folder / entry['file']).stat().st_size > 0)
            self.assertEqual(entry['backend'], 'forge')
        body = http.generated()[0][2]
        self.assertEqual(body['prompt'], 'owl style, owl doing summary')
        self.assertNotIn('override_settings', body)  # a placeholder checkpoint keeps the loaded model

    def test_cache_hit_skips_the_backend(self):
        self.run_render(FakeHttp(), [row()])
        again = FakeHttp()
        self.run_render(again, [row()])
        self.assertEqual(again.generated(), [])

    def test_falls_back_to_the_other_backend(self):
        http = FakeHttp(up=('comfyui',))
        self.run_render(http, [row(sections=('risk',))])
        manifest = json.loads((self.root / '2026-12-01' / 'KO' / 'manifest.json').read_text(encoding='utf-8'))
        self.assertEqual(manifest['risk']['backend'], 'comfyui')
        graph = http.generated()[0][2]['prompt']
        self.assertEqual(graph['1']['inputs']['ckpt_name'], 'model.safetensors')
        self.assertEqual(graph['2']['inputs']['text'], 'owl style, owl doing risk')

    def test_no_backend_is_a_clean_skip(self):
        out = self.run_render(FakeHttp(up=()), [row()])
        self.assertIn('ART: skipped (no image backend)', out)
        self.assertFalse((self.root / '2026-12-01').exists())

    def test_unknown_sections_and_bad_tickers_never_become_paths(self):
        self.run_render(FakeHttp(), [row('../x'), row(sections=('../../evil', 'summary'))])
        self.assertEqual(sorted(p.name for p in (self.root / '2026-12-01').iterdir()), ['KO'])
        self.assertEqual(len(list((self.root / '2026-12-01' / 'KO').glob('summary.*'))), 1)

    def test_local_models_are_unloaded_first(self):
        http = FakeHttp()
        self.run_render(http, [row()], profile='local')
        self.assertIn(('POST', 'http://ollama/api/generate', {'model': 'big:1', 'keep_alive': 0}), http.calls)
        cloud = FakeHttp()
        self.run_render(cloud, [row('PEP')])
        self.assertFalse([c for c in cloud.calls if 'ollama' in c[1]])

    def test_rows_are_read_from_the_ledger_last_line_winning(self):
        ledger = self.root / 'decisions.jsonl'
        ledger.write_text('﻿' + '\n'.join([json.dumps(row(sections=('risk',))), 'broken', json.dumps(row()),
                                                json.dumps({**row('PEP'), 'date': '2026-11-30'})]), encoding='utf-8')
        rows = art.load_rows(ledger, '2026-12-01', None)
        self.assertEqual([r['ticker'] for r in rows], ['KO'])
        self.assertIn('timing', rows[0]['educational_infographics']['sections'])
        self.assertEqual(art.load_rows(ledger, '2026-12-01', ['PEP']), [])


class CommittedProfileTest(unittest.TestCase):
    def test_names_no_model_machine_or_launcher(self):
        root = Path(__file__).resolve().parent
        profile = json.loads((root / 'art-profiles.json').read_text(encoding='utf-8-sig'))
        self.assertEqual(profile['text_check']['model'], '')
        for name, settings in profile['backends'].items():
            self.assertEqual(settings['checkpoint'], '<checkpoint>', name)
            self.assertTrue(settings['url'].startswith('http://127.0.0.1:'), name)
        forge = profile['backends']['forge']
        self.assertEqual([forge['start'], forge['start_dir'], forge['start_args']], ['', '', ''])
        graph = json.loads((root / 'art' / 'comfy-professor.json').read_text(encoding='utf-8'))
        self.assertEqual(graph['1']['inputs']['ckpt_name'], '')


if __name__ == '__main__':
    unittest.main()
