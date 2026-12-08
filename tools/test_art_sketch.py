"""Tests for tools/art/sketch.py: each slide's layout comes from the night's real numbers."""
import importlib.util
import unittest
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location('sketch', HERE / 'art' / 'sketch.py')
sketch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sketch)

SIZE = (640, 384)
WAITS = {'ticker': 'ORCL', 'price': 97.52, 'ma50': 126.14, 'ma200': 151.23, 'action_now': 'wait_for_trigger', 'trigger_price': 98.5, 'trigger_type': 'breakout', 'walk_away': 90, 'atr': 7.52, 'confidence': 0.48}
BUYS = {'ticker': 'HQY', 'price': 101.12, 'ma50': 96.85, 'ma200': 91.16, 'action_now': 'enter_now', 'walk_away': 85.12}
EXITS = {'ticker': 'IQV', 'price': 265.18, 'ma50': 264.6, 'ma200': 215.28, 'action_now': 'exit'}
CANDLES = [160 - i * 2 for i in range(30)] + [130 - i * 1.1 for i in range(30)]  # a long slide down, oldest first


def draw(section, spec, row, closes=()):
    return sketch.sketch_slide(section, spec, row, list(closes), SIZE)


class SketchTests(unittest.TestCase):
    def test_every_slide_draws_a_picture_with_marks_inside_it(self):
        specs = {'summary': {}, 'timing': {'light': 'amber'}, 'figures': {'cards': [{'figure_key': k} for k in ('price', 'trigger_price', 'ma50')]},
                 'buy_low': {'verdict': 'wait_for_proof'}, 'risk': {'score': 3}, 'portfolio': {'locker': 'conservative'}, 'trend': {'forecast': 'cloudy'}}
        for section, spec in specs.items():
            picture, marks = draw(section, spec, WAITS, CANDLES)
            self.assertEqual(picture.size, SIZE, section)
            self.assertTrue(marks, section)
            for name, (x, y) in marks.items():
                self.assertTrue(0 <= x <= 1 and 0 <= y <= 1, (section, name, x, y))
        self.assertEqual(list(draw('figures', specs['figures'], WAITS)[1])[:3], ['price', 'trigger_price', 'ma50'])

    def test_the_ball_is_todays_price_and_the_flag_is_the_trigger(self):
        marks = draw('timing', {}, WAITS, CANDLES)[1]
        self.assertLess(marks['trigger'][1], marks['price'][1], 'a breakout trigger is above today\'s price')
        self.assertGreater(marks['floor'][1], marks['price'][1], 'the walk-away floor is below today\'s price')
        self.assertLess(marks['ma50'][1], marks['price'][1], 'the price is below the 50-day average')
        self.assertLess(marks['ma200'][1], marks['ma50'][1])
        # a pullback trigger waits for the price to fall to it
        pullback = draw('timing', {}, {**WAITS, 'trigger_price': 90.5}, CANDLES)[1]
        self.assertGreater(pullback['trigger'][1], pullback['price'][1])
        # a call that waits for news has no level: a clock
        self.assertIn('clock', draw('timing', {}, {**WAITS, 'trigger_price': None, 'trigger_type': 'event'}, CANDLES)[1])
        self.assertNotIn('trigger', draw('timing', {}, {**WAITS, 'trigger_price': None, 'trigger_type': 'event'}, CANDLES)[1])

    def test_the_call_changes_the_marker(self):
        self.assertIn('now', draw('timing', {}, BUYS, CANDLES)[1])
        self.assertIn('exit', draw('timing', {}, EXITS, CANDLES)[1])
        buys = draw('timing', {}, BUYS, CANDLES)[1]
        self.assertLess(buys['price'][1], buys['ma50'][1], 'a buy-now call sits above its averages')
        self.assertNotIn('trigger', buys)

    def test_the_summary_is_the_plan_in_three_frames(self):
        waits = draw('summary', {}, WAITS)[1]
        for name in ('price', 'trigger', 'floor'):  # now, watch for, leave if
            self.assertIn(name, waits)
        self.assertNotIn('ma50', waits, 'the averages belong to the timing picture')
        self.assertNotIn('trigger', draw('summary', {}, BUYS)[1])
        self.assertNotIn('floor', draw('summary', {}, EXITS)[1])
        cards = [{'figure_key': k, 'plain_name': k} for k in ('price', 'trigger_price', 'atr', 'confidence')]
        values = {k: sketch.figure_value(k, WAITS, WAITS['price'], WAITS['trigger_price'], WAITS['walk_away']) for k in (c['figure_key'] for c in cards)}
        self.assertEqual(values['price'], '$97.52')
        self.assertEqual(values['confidence'], '48% confident')
        self.assertEqual(values['atr'], '$7.52')
        self.assertEqual(sketch.figure_value('downside_pct', WAITS, WAITS['price'], None, WAITS['walk_away']), '7.7% down to the floor')
        self.assertEqual(sketch.figure_value('price_change_pct', WAITS, WAITS['price'], None, None), '')
        self.assertTrue(draw('figures', {'cards': cards}, WAITS)[1])

    def test_the_real_price_path_is_the_ground(self):
        with_path = draw('timing', {}, WAITS, CANDLES)[0].tobytes()
        self.assertNotEqual(with_path, draw('timing', {}, WAITS)[0].tobytes(), 'no history: the ground is drawn from tonight\'s levels')
        self.assertNotEqual(with_path, draw('timing', {}, WAITS, list(reversed(CANDLES)))[0].tobytes())

    def test_the_other_slides_follow_their_own_verdict(self):
        for verdict in sketch.VERDICTS:
            picture, marks = draw('buy_low', {'verdict': verdict}, WAITS)
            self.assertIn('price', marks, verdict)
        self.assertIn('trigger', draw('buy_low', {'verdict': 'wait_for_proof'}, WAITS)[1])
        self.assertNotIn('trigger', draw('buy_low', {'verdict': 'fair_price'}, WAITS)[1])
        self.assertIn('exit', draw('buy_low', {'verdict': 'take_profits'}, WAITS)[1])
        self.assertIn('floor', draw('buy_low', {'verdict': 'fair_price'}, WAITS)[1])
        low = draw('risk', {'score': 1}, WAITS)[1]['score']
        high = draw('risk', {'score': 5}, WAITS)[1]['score']
        self.assertLess(low[0], high[0], 'the needle moves from calm on the left to wild on the right')
        self.assertEqual(draw('risk', {'score': 5}, WAITS)[1]['score'], draw('risk', {'score': 99}, WAITS)[1]['score'], 'the dial stops at wild')
        risk = draw('risk', {'score': 3}, WAITS)[1]
        self.assertIn('floor', risk, 'the dial names how far down the walk-away floor sits')
        self.assertGreater(risk['floor'][1], 0.7, 'the floor chip sits under the dial, clear of the owl')
        self.assertLess(risk['floor'][0], 0.6, 'the owl stands on the right; the chip stays left of it')
        self.assertEqual(len(draw('portfolio', {'locker': 'aggressive'}, WAITS)[1]['locker']), 2)
        self.assertNotIn('locker', draw('portfolio', {'locker': 'zzz'}, WAITS)[1], 'an unknown locker is none of them')
        for forecast in ('sunny', 'partly_cloudy', 'cloudy', 'stormy', 'foggy'):
            self.assertEqual(draw('trend', {'forecast': forecast}, WAITS, CANDLES)[0].size, SIZE)

    def test_story_panels_are_composed_by_code(self):
        for who in ('ivy', 'cal', 'professor'):
            for action in sketch.ACTIONS:
                for name in sketch.OBJECTS:
                    panel = {'who': who, 'action': action, 'object': name}
                    picture, marks = sketch.sketch_story(panel, SIZE)
                    self.assertEqual(picture.size, SIZE, (who, action, name))
                    self.assertIn('owl', marks, (who, action, name))
                    self.assertIn('object', marks, (who, action, name))
                    self.assertEqual(marks['ground'], [0.5, 0.68], 'the ground sits high, the bubble covers the bottom below it')
                    on_ground = marks['owl'][1] < 0.68
                    self.assertTrue(on_ground, (who, action, name))
        # a panel that never chose an action or object has no picture: the old text prompt still renders it
        self.assertIsNone(sketch.sketch_story({'who': 'ivy'}, SIZE))
        self.assertIsNone(sketch.sketch_story({'who': 'ivy', 'action': 'run'}, SIZE))
        self.assertIsNone(sketch.sketch_story({'who': 'ivy', 'action': 'juggle', 'object': 'bus'}, SIZE))
        self.assertIsNone(sketch.sketch_story({'who': 'dragon', 'action': 'run', 'object': 'bus'}, SIZE))
        # the action changes the pose: a cut-out is pasted tilted when one is set
        tilt_size = (640, 384)
        sketch.set_cast({'professor': Image.new('RGBA', (120, 160), (10, 10, 10, 255)), 'professor_point': Image.new('RGBA', (120, 160), (20, 10, 10, 255))})
        plain = sketch.sketch_story({'who': 'professor', 'action': 'wait', 'object': 'flag'}, tilt_size)[0]
        leaning = sketch.sketch_story({'who': 'professor', 'action': 'reach', 'object': 'flag'}, tilt_size)[0]
        pointing = sketch.sketch_story({'who': 'professor', 'action': 'point', 'object': 'flag'}, tilt_size)[0]
        self.assertNotEqual(plain.tobytes(), leaning.tobytes(), 'a leaning pose tilts the cut-out about its feet')
        self.assertNotEqual(plain.tobytes(), pointing.tobytes(), 'a pointing pose prefers the professor_point cut-out')
        sketch.set_cast({})

    def test_the_palette_comes_from_the_profile(self):
        sketch.set_palette({'background': [10, 20, 30], 'orange': [1, 2, 3]})
        picture, _ = draw('summary', {}, WAITS)
        self.assertEqual(picture.getpixel((5, 5)), (10, 20, 30), 'the background is the profile’s colour')
        self.assertEqual(sketch.LOCKERS['aggressive'], (1, 2, 3), 'derived sets rebuild from the palette')
        sketch.set_palette(None)  # back to the module defaults for the other tests
        self.assertEqual(draw('summary', {}, WAITS)[0].getpixel((5, 5)), sketch.CREAM)

    def test_the_lockers_say_what_money_belongs_in_them(self):
        picture, marks = draw('portfolio', {'locker': 'moderate'}, WAITS)
        self.assertIn('rule', marks, 'the money that goes in no locker is named on the picture')
        self.assertIn('locker', marks)
        default = picture.tobytes()
        sketch.set_lockers({'lockers': {'moderate': {'label': 'Mid', 'holds': ['custom line one', 'custom line two']}}, 'rule': ['Never', 'rent']})
        edited = draw('portfolio', {'locker': 'moderate'}, WAITS)[0].tobytes()
        self.assertNotEqual(default, edited, 'a cloner edits the locker text in art-profiles.json')
        self.assertIn('rule', draw('portfolio', {'locker': 'none'}, WAITS)[1], 'the rule stays when no locker fits')
        sketch.set_lockers({'lockers': {'moderate': {'label': 'Steady', 'holds': ['money for goals', 'five or more years off']}}, 'rule': ['Never in any locker', 'tuition, rent, emergency money']})

    def test_the_cards_chart_places_each_figure_where_it_sits(self):
        cards = [{'figure_key': k, 'plain_name': k} for k in ('price', 'ma50', 'ma200', 'atr')]
        marks = draw('figures', {'cards': cards}, WAITS, CANDLES)[1]
        # the price path ends below both averages here, so the averages sit above the price on the chart
        self.assertLess(marks['ma200'][1], marks['ma50'][1], 'the 200-day line is above the 50-day line')
        self.assertLess(marks['ma50'][1], marks['price'][1], 'the price sits under its 50-day average')
        self.assertIn('atr', marks, 'the typical daily move is drawn around today’s price')
        # a figure with no chart position (confidence) still gets its card's mark
        self.assertIn('confidence', draw('figures', {'cards': [{'figure_key': 'confidence'}]}, WAITS)[1])
        # real history changes the chart; the caption follows the data
        self.assertNotEqual(draw('figures', {'cards': cards}, WAITS, CANDLES)[0].tobytes(), draw('figures', {'cards': cards}, WAITS)[0].tobytes())
        sketch.set_figure_text({'down': 'A cloner’s own sentence.'})
        edited = draw('figures', {'cards': cards}, WAITS, CANDLES)[0].tobytes()
        sketch.set_figure_text({'down': 'Below both averages: the recent trend is down.'})
        self.assertNotEqual(edited, draw('figures', {'cards': cards}, WAITS, CANDLES)[0].tobytes(), 'the caption is editable in art-profiles.json')

    def test_the_plan_is_a_timeline_with_a_sentence_per_step(self):
        for row in (WAITS, BUYS, EXITS, {**WAITS, 'trigger_price': 90.5}, {**WAITS, 'trigger_price': None, 'trigger_type': 'event'}):
            picture, marks = draw('summary', {}, row, CANDLES)
            self.assertEqual(picture.size, SIZE)
            self.assertIn('price', marks)
        default = draw('summary', {}, WAITS, CANDLES)[0].tobytes()
        self.assertNotEqual(default, draw('summary', {}, WAITS)[0].tobytes(), 'the real price path is the timeline')
        sketch.set_plan_text({'watch_breakout': 'A cloner’s own sentence about {trigger}.'})
        edited = draw('summary', {}, WAITS, CANDLES)[0].tobytes()
        sketch.set_plan_text({'watch_breakout': 'Act only if the price rises to {trigger}.'})
        self.assertNotEqual(default, edited, 'the step sentences are editable in art-profiles.json')

    def test_the_trend_shows_each_earlier_night_on_the_real_path(self):
        days = [f'2026-{10 + (i // 28):02d}-{1 + i % 28:02d}' for i in range(60)]
        spec = {'forecast': 'foggy', 'callouts': [{'note_index': 0, 'caption': 'The price has drifted.'}, {'note_index': 1, 'caption': 'The call has held steady.'}]}
        base = {**WAITS, 'close_dates': days, 'label': 'Buy if price reaches trigger'}
        none = draw('trend', spec, base, CANDLES)
        self.assertIn('outlook', none[1], 'the forecast is a chip that says what the weather means')
        nights = [{'date': days[i], 'price': CANDLES[i], 'label': label, 'action_now': action}
                  for i, (label, action) in zip((40, 46, 52, 56), (('Wait', 'wait'), ('Buy now', 'enter_now'), ('Exit', 'exit'), ('Keep', 'hold')))]
        with_nights = draw('trend', spec, {**base, 'nights': nights}, CANDLES)
        self.assertNotEqual(none[0].tobytes(), with_nights[0].tobytes(), 'each earlier night is a dot on the path')
        # nights outside the drawn closes, a ticker with no dated closes, and the made-up path draw no dots at all
        stray = {**base, 'nights': [{'date': '2025-01-01', 'price': 100, 'label': 'Wait'}]}
        self.assertEqual(draw('trend', spec, stray, CANDLES)[0].tobytes(), none[0].tobytes())
        undated = {**WAITS, 'label': 'Wait', 'nights': nights}
        self.assertEqual(draw('trend', spec, undated, CANDLES)[0].size, SIZE)
        self.assertEqual(draw('trend', spec, {**base, 'nights': nights}, [])[0].size, SIZE, 'no history: still a picture')
        self.assertEqual([sketch.night_kind(*pair) for pair in (('Exit', 'exit'), ('Buy now', 'enter_now'), ('Buy if price reaches trigger', 'wait_for_trigger'), ('Keep', 'hold'), ('', ''))], ['exit', 'buy', 'watch', 'hold', 'hold'])
        # the words are a cloner's to change
        sketch.set_trend_text({'forecast': {'foggy': 'a cloner’s own meaning'}})
        edited = draw('trend', spec, {**base, 'nights': nights}, CANDLES)[0].tobytes()
        sketch.set_trend_text({'forecast': {'foggy': 'too little evidence to call it'}})
        self.assertNotEqual(edited, draw('trend', spec, {**base, 'nights': nights}, CANDLES)[0].tobytes())

    def test_the_geometric_owls_come_in_three_roles(self):
        plain = sketch.sketch_story({'who': 'professor', 'action': 'wait', 'object': 'flag'}, SIZE)[0]
        ivy = sketch.sketch_story({'who': 'ivy', 'action': 'wait', 'object': 'flag'}, SIZE)[0]
        cal = sketch.sketch_story({'who': 'cal', 'action': 'wait', 'object': 'flag'}, SIZE)[0]
        self.assertNotEqual(plain.tobytes(), ivy.tobytes())
        self.assertNotEqual(plain.tobytes(), cal.tobytes())
        self.assertNotEqual(ivy.tobytes(), cal.tobytes())

    def test_panels_act_and_show_their_consequences(self):
        acted = [('reach', 'box_falling'), ('push', 'door_closed'), ('run', 'bus'), ('wait', 'clock'),
                 ('push', 'target'), ('turn_away', 'ladder'), ('run', 'stoplight_red'), ('reach', 'door_open')]
        for action, name in acted:
            idle = sketch.sketch_story({'who': 'ivy', 'action': 'point', 'object': name}, SIZE)[0]
            doing = sketch.sketch_story({'who': 'ivy', 'action': action, 'object': name}, SIZE)[0]
            self.assertNotEqual(idle.tobytes(), doing.tobytes(), f'the act leaves marks on the picture: {action} {name}')
        falling = sketch.sketch_story({'who': 'ivy', 'action': 'reach', 'object': 'box_falling'}, SIZE)[0]
        landed = sketch.sketch_story({'who': 'ivy', 'action': 'reach', 'object': 'box_grounded'}, SIZE)[0]
        self.assertNotEqual(falling.tobytes(), landed.tobytes(), 'state carries the consequence between panels')

    def test_the_proof_figure_is_drawn_into_the_picture(self):
        panel = {'who': 'professor', 'action': 'point', 'object': 'flag', 'proof': 'trigger_price'}
        bare, marks = sketch.sketch_story(panel, SIZE)
        self.assertNotIn('proof', marks)
        with_chip, marks = sketch.sketch_story(panel, SIZE, facts={'trigger_price': '$98.50'})
        self.assertIn('proof', marks, 'the real figure is drawn beside what the professor points at')
        self.assertNotEqual(bare.tobytes(), with_chip.tobytes())

    def test_unknown_values_and_empty_calls_never_raise(self):
        self.assertIsNone(draw('timing', {}, {'ticker': 'X'}), 'no price: nothing can be placed')
        self.assertTrue(draw('figures', {'cards': []}, WAITS)[1])
        self.assertIsNone(draw('nonsense', {}, WAITS))
        for section, spec in (('buy_low', {'verdict': 'zzz'}), ('portfolio', {'locker': 'zzz'}), ('risk', {'score': 'x'}), ('trend', {'forecast': 'zzz'}), ('figures', {'cards': [{'figure_key': 'eps'}]})):
            self.assertTrue(draw(section, spec, {'price': 10, 'action_now': 'hold'})[1], section)


if __name__ == '__main__':
    unittest.main()
