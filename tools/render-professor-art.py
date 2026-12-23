"""Draws the owl-professor illustration for each infographic slide with the host's ComfyUI or Forge.

The layout of each slide's picture is drawn by code from the night's real numbers (tools/art/sketch.py: the ground
is the stock's price path, the ball is today's price, the flag is the trigger). Forge then redraws that sketch in
the illustration style (img2img). Without a sketch (ComfyUI, or no Pillow) the picture comes from the text prompt.

Reads the night's rows (read only), writes data/infographics/<date>/<ticker>/<section>.webp and manifest.json.
The art is derived and can be regenerated at any time; the ledger is never touched. With no image backend
listening it prints a line and exits 0, so it can never fail a night.

    python tools/render-professor-art.py --date 2026-12-04 [--tickers NVDA,KO] [--rows rows.json] [--profile cloud]

Names, URLs and ports live only in tools/art-profiles.json (override in the gitignored docker/secrets/art-profiles.json).
"""
import argparse
import base64
import hashlib
import importlib.util
import io
import json
import os
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request
from datetime import date as _date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from endpoints import endpoint, fill  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SECTIONS = ('summary', 'timing', 'figures', 'buy_low', 'risk', 'portfolio', 'trend')
TICKER_RE = re.compile(r'^[A-Z][A-Z0-9.\-]{0,9}$')
DATE_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
PROBE = {'comfyui': '/system_stats', 'forge': '/sdapi/v1/options'}
SKETCH_BACKENDS = ('forge',)  # the backends that can redraw a sketch

try:
    _spec = importlib.util.spec_from_file_location('art_sketch', ROOT / 'tools' / 'art' / 'sketch.py')
    sketch = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(sketch)
    _cspec = importlib.util.spec_from_file_location('art_cast', ROOT / 'tools' / 'art' / 'cast.py')
    cast = importlib.util.module_from_spec(_cspec)
    _cspec.loader.exec_module(cast)
except ImportError:  # Pillow is not installed: pictures come from the text prompt
    sketch = cast = None


def http_call(method, url, body=None, timeout=10):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(url, data=data, method=method, headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def load_profile(path=ROOT / 'tools' / 'art-profiles.json', local=ROOT / 'docker' / 'secrets' / 'art-profiles.json'):
    profile = json.loads(Path(path).read_text(encoding='utf-8-sig'))
    local = Path(local)
    if local.exists():
        override = json.loads(local.read_text(encoding='utf-8-sig'))
        for name, settings in override.pop('backends', {}).items():
            profile['backends'].setdefault(name, {}).update(settings)
        profile.update(override)
    for owner, key in [(profile, 'history_url')] + [(settings, 'url') for settings in profile['backends'].values()]:
        if owner.get(key):
            owner[key] = fill(owner[key])
    return profile


def load_rows(path, date, tickers):
    """The rows for one night; a later line for the same ticker replaces the earlier one."""
    text = Path(path).read_text(encoding='utf-8-sig')
    try:
        parsed = json.loads(text)
        records = parsed if isinstance(parsed, list) else [parsed]
    except ValueError:
        records = []
        for line in text.splitlines():
            try:
                records.append(json.loads(line))
            except ValueError:
                continue
    latest = {}
    for r in records:
        if isinstance(r, dict) and r.get('date') == date and (not tickers or r.get('ticker') in tickers):
            latest[r.get('ticker')] = r
    return list(latest.values())


def full_prompt(profile, art_prompt):
    """The style with the slide's scene dropped in at {scene}; a style without it just gets the scene appended."""
    scene = art_prompt.strip()
    style = profile['style']
    return style.replace('{scene}', scene) if '{scene}' in style else f'{style}, {scene}'


def render_prompt(profile, art_prompt):
    """The prompt for redrawing a code-drawn sketch: what the owl does goes in at {scene}."""
    style = profile.get('render_style', '')
    scene = art_prompt.strip()
    return style.replace('{scene}', scene) if '{scene}' in style else f'{style}, {scene}'.strip(', ')


def load_dated_closes(profile, ticker, date, http):
    """Recent daily closes as [(date, close)], oldest first, from the price-history service: empty when it is not
    configured or fails."""
    template = profile.get('history_url')
    if not template:
        return []
    end = _date.fromisoformat(date)
    url = template.format(ticker=urllib.parse.quote(ticker), start=(end - timedelta(days=profile.get('history_days', 90))).isoformat(), end=end.isoformat())
    try:
        lines = http('GET', url, timeout=10).decode('utf-8-sig').splitlines()
    except Exception as error:
        print(f'ART: no price history for {ticker} ({error}); the ground is drawn from tonight\'s levels only')
        return []
    closes = []
    for line in lines:
        parts = line.split(',')
        if len(parts) > 4 and DATE_RE.match(parts[0]):
            try:
                value = float(parts[4])
            except ValueError:
                continue
            if value > 0:
                closes.append((parts[0], value))
    return closes


def load_closes(profile, ticker, date, http):
    """Recent daily closes, oldest first, without their dates."""
    return [value for _, value in load_dated_closes(profile, ticker, date, http)]


def load_nights(path, tickers, date, limit=40):
    """The earlier nights of each ticker from the ledger (read only): {ticker: [{date, price, label, action_now}]},
    oldest first, a later line for the same night replacing the earlier one. {} when the file cannot be read."""
    try:
        text = Path(path).read_text(encoding='utf-8-sig')
    except OSError:
        return {}
    try:
        parsed = json.loads(text)
        records = parsed if isinstance(parsed, list) else [parsed]
    except ValueError:
        records = []
        for line in text.splitlines():
            try:
                records.append(json.loads(line))
            except ValueError:
                continue
    by = {}
    for r in records:
        if not isinstance(r, dict):
            continue
        ticker, day = r.get('ticker'), r.get('date')
        try:
            price = float(r.get('price'))
        except (TypeError, ValueError):
            continue
        if (tickers and ticker not in tickers) or not (isinstance(day, str) and DATE_RE.match(day) and day < date) or price <= 0:
            continue
        by.setdefault(ticker, {})[day] = {'date': day, 'price': price, 'label': str(r.get('label') or ''), 'action_now': str(r.get('action_now') or '')}
    return {ticker: [nights[d] for d in sorted(nights)][-limit:] for ticker, nights in by.items()}


def sketch_for(row, section, closes, size):
    """(picture, marks) for a slide's layout, or None when it cannot be drawn."""
    if not sketch:
        return None
    spec = ((row.get('educational_infographics') or {}).get('sections') or {}).get(section) or {}
    try:
        return sketch.sketch_slide(section, spec, row, closes, size)
    except Exception as error:
        print(f'ART: sketch failed for {row.get("ticker")} {section}: {error}')
        return None


def load_or_make_cast(profile, out_dir, backend, http, ollama, roles=('professor',)):
    """{role: RGBA cut-out} for the illustrated owls the code-drawn slides paste in. For each role, in order: a
    machine-local cut-out at <out_dir>/cast/<role>.png (regenerated here); the mascot bundled with the repo at
    tools/art/cast/<role>.png (so a clone with Pillow but no image backend still shows the owl); otherwise, only
    when an image backend is up, one is generated, its background removed, and cached under <out_dir>/cast. A role
    with none of these is left out and its slide falls back to the code-drawn owl. Any failure here is non-fatal:
    the worst case is the code-drawn owl, so a missing Pillow/NumPy or a backend error never stops the night."""
    if not sketch:
        return {}
    from PIL import Image
    cached = out_dir / 'cast'
    bundled = ROOT / 'tools' / 'art' / 'cast'
    have, missing = {}, []
    for role in roles:
        try:
            for folder in (cached, bundled):
                picture = folder / f'{role}.png'
                if picture.exists():
                    have[role] = Image.open(picture).convert('RGBA')
                    break
            else:
                if backend == 'forge' and cast:
                    missing.append(role)
                else:
                    print(f'ART: no cast owl for {role}; its slides use the code-drawn owl')
        except Exception as error:
            print(f'ART: cast {role} could not be loaded ({error}); its slides use the code-drawn owl')
    if missing:
        cached.mkdir(parents=True, exist_ok=True)
        settings = profile.get('cast_art', {})

        def draw_one(role, seed):
            return generate_cast(profile, cast.CHARACTERS[role]['prompt'], seed, http)

        checker = profile.get('text_check') or {}
        try:
            made = cast.ensure_cast(missing, settings.get('tries', 8), draw_one, http,
                                    ollama=ollama, model=checker.get('model', '') if checker else '')
        except Exception as error:  # a missing NumPy or a backend error: the slides use the code-drawn owl
            print(f'ART: cast generation failed ({error}); those slides use the code-drawn owl')
            made = {}
        for role in missing:
            if role in made:
                made[role].save(cached / f'{role}.png')
                have[role] = made[role]
                print(f'ART: cast {role} drawn')
            else:
                print(f'ART: cast {role} not made; its slides use the code-drawn owl')
    return have


def generate_cast(profile, prompt, seed, http):
    """One portrait of a character on a plain backdrop, for a cut-out (txt2img, taller than a slide)."""
    s = profile['backends']['forge']
    cast_cfg = profile.get('cast_art', {})
    negative = profile['negative'] + (', human, human body, human arms, human hands, human legs, human torso, person, '
                                      'shoulders, trousers, anime girl, chibi kid, owl ears on a human, cropped, cut off, '
                                      'out of frame, border, frame, two owls, second owl, owl on head, multiple characters, '
                                      'multiple owls, flock, '
                                      'scenery, landscape, shadow')
    body = {'prompt': prompt, 'negative_prompt': negative, 'seed': seed, 'steps': s['steps'], 'cfg_scale': cast_cfg.get('cfg', 7),
            'sampler_name': s['sampler'], 'width': cast_cfg.get('width', 512), 'height': cast_cfg.get('height', 640)}
    if not placeholder(s.get('checkpoint')):
        body['override_settings'] = {'sd_model_checkpoint': s['checkpoint']}
    reply = json.loads(http('POST', s['url'] + '/sdapi/v1/txt2img', body, timeout=profile['timeout_s']))
    return base64.b64decode(reply['images'][0].split(',')[-1])


def story_prompt(profile, panel):
    """One comic panel: the cast member's look and the scene dropped into the story style."""
    cast = profile.get('cast', {}).get(panel.get('who'), '')
    # Image models turn 'students' into human kids; the cast are owls.
    scene = re.sub(r'\bstudents?\b', lambda m: 'owls' if m.group().endswith('s') else 'owl', str(panel['scene']).strip(), flags=re.I)
    return profile['story_style'].replace('{cast}', cast).replace('{scene}', scene)


# Words the panel's own scene uses, in the order the pictures want them: the story text is data, not backdrop.
ACTION_HINTS = (('run', ('run', 'sprint', 'zoom', 'rush', 'race', 'dash', 'chase', 'hurrying', 'stumbling')),
                ('reach', ('reach', 'grab', 'catch', 'snatch', 'holding onto', 'holding', 'hugging')),
                ('wait', ('wait', 'watch', 'sits', 'sitting', 'stands', 'standing', 'calm', 'patien')),
                ('push', ('push', 'shov', 'shoving through')),
                ('turn_away', ('walking away', 'walk away', 'leaving', 'faces away')))


def infer_object(scene, default):
    """The object the scene itself names, or the section's default from art-profiles.json."""
    s = scene.lower()
    if 'stoplight' in s or 'traffic light' in s:
        if 'red' in s or 'red lamp' in s:
            return 'stoplight_red'
        if 'green' in s:
            return 'stoplight_green'
        return 'stoplight_red'
    for needle, obj in (('door', 'door_open'), ('box', 'box_falling'), ('knife', 'knife'), ('clock', 'clock'),
                        ('flag', 'flag'), ('target', 'target'), ('wall', 'wall'), ('ladder', 'ladder'),
                        ('wave', 'wave'), ('bus', 'bus')):
        if needle in s:
            if obj == 'door_open' and 'closed' in s:
                return 'door_closed'
            return obj
    return default


def infer_action(scene, who, default):
    """The act the scene describes; the Professor always points, the students read themselves."""
    if who == 'professor':
        return 'point'
    s = scene.lower()
    for action, needles in ACTION_HINTS:
        if any(n in s for n in needles):
            return action
    return default


def fill_panel(profile, panel, section):
    """One typed panel for an old night that only wrote who/scene: the scene names the act and the object, the
    section's default (panel_defaults_by_section in art-profiles.json, editable) fills what is left. Keeps the
    choice out of code and the picture true to the story it was written to tell."""
    who = str(panel.get('who') or '')
    scene = str(panel.get('scene') or '')
    eff = dict(panel)
    eff.setdefault('action', infer_action(scene, who, 'point' if who == 'professor' else 'reach' if who == 'ivy' else 'wait'))
    eff.setdefault('object', infer_object(scene, (profile.get('panel_defaults_by_section') or {}).get(section, 'box_falling')))
    return eff


def panel_prompt(profile, panel):
    """The fully detailed prompt for one typed story panel, generated from what the model chose: the engine never
    decides what the picture is. The character, the action's sentence, the object's description and the panel's
    scene are slotted into story_template (art-profiles.json, all cloner-editable); a night with different choices
    gets a different prompt without any change here."""
    cast = profile.get('cast', {}).get(panel.get('who'), '')
    pose = (profile.get('panel_actions') or {}).get(panel.get('action') or '', '')
    focus = (profile.get('panel_objects') or {}).get(panel.get('object') or '', '')
    template = profile.get('story_template') or ''
    if not (template and pose and focus):
        return story_prompt(profile, panel)
    scene = re.sub(r'\bstudents?\b', lambda m: 'owls' if m.group().endswith('s') else 'owl', str(panel['scene']).strip(), flags=re.I)
    return template.replace('{cast}', cast).replace('{pose}', pose).replace('{focus}', focus).replace('{scene}', scene)


def story_facts(row, panel):
    """The panel's proof figure in words a reader sees, {key: value} for the chip drawn into the picture."""
    key = (panel or {}).get('proof')
    if not key or not sketch:
        return None
    price = sketch.number(row.get('price'))
    trigger = sketch.number(row.get('trigger_price')) if row.get('action_now') == 'wait_for_trigger' else None
    floor = sketch.number(row.get('walk_away'))
    text = sketch.figure_value(key, row, price, trigger, floor)
    return {key: text} if text else None


def seed_for(ticker, date, section):
    return int(hashlib.sha256(f'{ticker}|{date}|{section}'.encode()).hexdigest()[:8], 16)


def cache_key(profile, backend, prompt, seed, plan=None):
    checkpoint = profile['backends'].get(backend, {}).get('checkpoint', '')
    size = f"{profile['width']}x{profile['height']}>{profile['out_width']}"
    # A sketch goes in the key too: the same prompt redraws a different picture when the price path differs.
    plan_id = f"sketch:{hashlib.sha256(plan[0].tobytes()).hexdigest()}" if plan else 'text'
    parts = [profile['style_version'], prompt, profile['negative'], seed, backend, checkpoint, size, plan_id]
    return hashlib.sha256(json.dumps(parts).encode()).hexdigest()


def placeholder(name):
    return not name or name.startswith('<')


def pick_backend(profile, http):
    """The configured default if it answers, else the other one; None when neither does."""
    names = sorted(profile['backends'], key=lambda n: n != profile.get('default'))
    for name in names:
        settings = profile['backends'][name]
        # ComfyUI needs a checkpoint name in its graph; Forge can use whatever it has loaded.
        if name == 'comfyui' and placeholder(settings.get('checkpoint')):
            continue
        try:
            http('GET', settings['url'] + PROBE[name], timeout=5)
            return name
        except Exception:
            continue
    return None


def generate_forge(profile, prompt, seed, http, plan=None):
    s = profile['backends']['forge']
    body = {'prompt': prompt, 'negative_prompt': profile['negative'], 'seed': seed, 'steps': s['steps'], 'cfg_scale': s['cfg'],
            'sampler_name': s['sampler'], 'width': profile['width'], 'height': profile['height']}
    if not placeholder(s.get('checkpoint')):
        body['override_settings'] = {'sd_model_checkpoint': s['checkpoint']}
    if plan is None:
        endpoint, payload = '/txt2img', {}
    else:  # start from the code-drawn sketch; how far it may wander from it is the denoise strength
        png = io.BytesIO()
        plan[0].save(png, 'PNG')
        endpoint = '/img2img'
        payload = {'init_images': [base64.b64encode(png.getvalue()).decode()], 'denoising_strength': profile.get('sketch', {}).get('denoise', 0.7)}
    reply = json.loads(http('POST', s['url'] + '/sdapi/v1' + endpoint, {**body, **payload}, timeout=profile['timeout_s']))
    return base64.b64decode(reply['images'][0].split(',')[-1])


def generate_comfyui(profile, prompt, seed, http):
    s = profile['backends']['comfyui']
    graph = json.loads((ROOT / s['workflow']).read_text(encoding='utf-8'))
    graph['1']['inputs']['ckpt_name'] = s['checkpoint']
    graph['2']['inputs']['text'] = prompt
    graph['3']['inputs']['text'] = profile['negative']
    graph['4']['inputs'].update(width=profile['width'], height=profile['height'])
    graph['5']['inputs'].update(seed=seed, steps=s['steps'], cfg=s['cfg'])
    queued = json.loads(http('POST', s['url'] + '/prompt', {'prompt': graph}, timeout=30))['prompt_id']
    deadline = time.monotonic() + profile['timeout_s']
    while time.monotonic() < deadline:
        done = json.loads(http('GET', f"{s['url']}/history/{queued}", timeout=10)).get(queued)
        if done:
            image = next(i for node in done['outputs'].values() for i in node.get('images', []))
            query = urllib.parse.urlencode({k: image.get(k, '') for k in ('filename', 'subfolder', 'type')})
            return http('GET', f"{s['url']}/view?{query}", timeout=30)
        time.sleep(1)
    raise TimeoutError('ComfyUI did not finish in time')


GENERATE = {'forge': generate_forge, 'comfyui': generate_comfyui}


def shrink(png, width):
    """Resized WebP bytes and its extension; the PNG as it came when Pillow is not installed."""
    try:
        from PIL import Image
    except ImportError:
        return png, 'png'
    image = Image.open(io.BytesIO(png)).convert('RGB')
    if image.width > width:
        image = image.resize((width, round(image.height * width / image.width)))
    out = io.BytesIO()
    image.save(out, 'WEBP', quality=82)
    return out.getvalue(), 'webp'


def final_art(plan, width):
    """The code-drawn sketch as the picture itself: a WebP at the sketch's own size when Pillow is there, else a PNG."""
    png = io.BytesIO()
    plan[0].save(png, 'PNG')
    return shrink(png.getvalue(), width)


QUESTIONS = (
    'Does this picture contain any readable letters, words, numbers or signs? Answer with exactly one word: YES or NO.',
    'Is there a human being (a person, not an owl or other animal) anywhere in this picture? Answer with exactly one word: YES or NO.',
)


def has_flaw(settings, png, http, question):
    """True when a vision model answers YES to a question about a flaw (text, a human). None when it cannot tell."""
    body = {'model': settings['model'], 'stream': False, 'think': False, 'options': {'temperature': 0, 'num_predict': 8},
            'messages': [{'role': 'user', 'content': question, 'images': [base64.b64encode(png).decode()]}]}
    try:
        reply = json.loads(http('POST', settings['url'].rstrip('/') + '/api/chat', body, timeout=120))['message']['content']
    except Exception as error:
        print(f'ART: text check unavailable ({error}); images are kept unchecked')
        return None
    return reply.strip().upper().startswith('YES')


def draw(profile, backend, prompt, seed, http, checker, plan=None):
    """One image; when it shows text, try again on the next seeds. (bytes, ext), or None if every try showed text."""
    settings = profile.get('text_check') or {}
    for attempt in range(max(1, settings.get('attempts', 3)) if checker['on'] else 1):
        png = GENERATE[backend](profile, prompt, (seed + attempt) % 2 ** 32, http, plan) if backend in SKETCH_BACKENDS else GENERATE[backend](profile, prompt, (seed + attempt) % 2 ** 32, http)
        found = False
        for question in QUESTIONS if checker['on'] else ():
            found = has_flaw(settings, png, http, question)
            if found is None:
                checker['on'] = False
            if found is not False:
                break
        if not found:  # clean, or the check is unavailable
            return shrink(png, profile['out_width'])
    return None


def free_vram(ollama, http):
    """Ask Ollama to unload its local models so the image model fits on the card."""
    try:
        for model in json.loads(http('GET', ollama + '/api/ps', timeout=5)).get('models', []):
            http('POST', ollama + '/api/generate', {'model': model['name'], 'keep_alive': 0}, timeout=30)
    except Exception as error:
        print(f'ART: could not unload Ollama models ({error})')


def render(rows, date, out_dir, profile, http=http_call, model_profile='', ollama='', nights=None):
    if not DATE_RE.match(date):
        raise ValueError('date must be YYYY-MM-DD')
    jobs = []
    for r in rows:
        ticker = str(r.get('ticker', ''))
        sections = (r.get('educational_infographics') or {}).get('sections') or {}
        if not TICKER_RE.match(ticker):
            continue
        for s in SECTIONS:
            spec = sections.get(s) or {}
            if spec.get('art_prompt'):
                jobs.append((ticker, r, s, spec))
            panels = (spec.get('story') or {}).get('panels') or []
            if profile.get('story_style') and len(panels) == 3:
                jobs += [(ticker, r, f'{s}-{n}', {'story_panel': p}) for n, p in enumerate(panels, 1) if p.get('scene')]
    if not jobs:
        print('ART: nothing to draw')
        return
    final = bool(sketch and profile.get('sketch', {}).get('final'))  # the code-drawn sketch is the picture itself
    backend = pick_backend(profile, http)
    if not backend and not final:
        print('ART: skipped (no image backend)')
        return
    if backend is None:
        print('ART: story panels and slides without a sketch skipped (no image backend)')
    elif model_profile in ('local', 'hybrid'):
        free_vram(ollama.rstrip('/'), http)

    out_dir = Path(out_dir)
    cache = out_dir / 'cache'
    cache.mkdir(parents=True, exist_ok=True)
    if final and sketch:  # the code-drawn slides take their colours and cast from the profile
        sketch.set_palette(profile.get('palette'))
        sketch.set_lockers(profile.get('locker_text'))
        sketch.set_figure_text(profile.get('figure_text'))
        sketch.set_plan_text(profile.get('plan_text'))
        sketch.set_trend_text(profile.get('trend_text'))
        roles = profile.get('cast_art', {}).get('roles') or ['professor']
        sketch.set_cast(load_or_make_cast(profile, out_dir, backend, http, ollama, roles=roles))
    manifests, made, reused, failed = {}, 0, 0, 0
    if profile.get('text_check'):
        profile = {**profile, 'text_check': {'url': ollama, **profile['text_check']}}
    checker = {'on': bool((profile.get('text_check') or {}).get('model'))}
    history = {}  # each ticker's dated closes are fetched once, and only when a sketch needs them
    size = (profile.get('sketch', {}).get('width', profile['width']), profile.get('sketch', {}).get('height', profile['height']))

    def dated(ticker, row):
        if ticker not in history:
            history[ticker] = load_dated_closes(profile, ticker, str(row.get('date', '')), http)
        return history[ticker]

    def closes(ticker, row):
        return [value for _, value in dated(ticker, row)]

    def sketch_row(ticker, row):
        """The row the code-drawn slides see: tonight's call plus the dates of the closes and the ticker's earlier nights."""
        return {**row, 'close_dates': [day for day, _ in dated(ticker, row)], 'nights': (nights or {}).get(ticker, [])}

    for ticker, row, section, spec in jobs:
        if 'story_panel' in spec:
            panel = fill_panel(profile, spec['story_panel'], section.split('-')[0])
            plan = None
            if final and sketch and panel.get('action') and panel.get('object'):
                try:
                    plan = sketch.sketch_story(panel, size, facts=story_facts(row, panel))
                except Exception as error:
                    print(f'ART: {ticker} {section} story sketch failed: {error}')
            prompt = None if plan else panel_prompt(profile, panel)
        else:
            prompt = full_prompt(profile, spec['art_prompt'])
            plan = None
            if sketch and (final or backend in SKETCH_BACKENDS):
                plan = sketch_for(sketch_row(ticker, row), section, closes(ticker, row), size)
                if plan and not final:
                    prompt = render_prompt(profile, spec['art_prompt'])
        seed = seed_for(ticker, date, section)
        key = cache_key(profile, backend or 'code', prompt, seed, plan)
        started = time.monotonic()
        hit = next((p for p in (cache / f'{key}.webp', cache / f'{key}.png') if p.exists()), None)
        if hit:
            reused += 1
        elif made >= profile['max_images_per_night']:
            continue
        elif final and plan:
            data, ext = final_art(plan, profile.get('sketch', {}).get('out_width', size[0]))
            hit = cache / f'{key}.{ext}'
            hit.write_bytes(data)
            made += 1
        else:
            try:
                drawn = draw(profile, backend, prompt, seed, http, checker, plan)
            except Exception as error:
                failed += 1
                print(f'ART: {ticker} {section} failed: {error}')
                continue
            if drawn is None:
                failed += 1
                print(f'ART: {ticker} {section} dropped: every try showed text')
                continue
            data, ext = drawn
            hit = cache / f'{key}.{ext}'
            hit.write_bytes(data)
            made += 1
        folder = out_dir / date / ticker
        folder.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(hit, folder / f'{section}{hit.suffix}')
        entry = {'file': f'{section}{hit.suffix}', 'key': key, 'backend': backend or 'code', 'seconds': round(time.monotonic() - started, 1)}
        if plan:
            entry.update(mode='sketch', marks=plan[1])  # where each level sits, for anything the app adds
        manifests.setdefault(folder, {})[section] = entry
    for folder, manifest in manifests.items():
        (folder / 'manifest.json').write_text(json.dumps(manifest, indent=1), encoding='utf-8')
    print(f'ART: {backend}: {made} drawn, {reused} from cache, {failed} failed')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--date', required=True)
    parser.add_argument('--tickers', default='', help='comma separated; default every ticker of the night')
    parser.add_argument('--rows', help='a JSON array or JSON-lines file; default data/ledger/decisions.jsonl')
    parser.add_argument('--history', help='the ledger to read earlier nights from (read only); default the rows file')
    parser.add_argument('--profile', default='', help='model profile of the run; local and hybrid free VRAM first')
    args = parser.parse_args(argv)
    source = Path(args.rows) if args.rows else ROOT / 'data' / 'ledger' / 'decisions.jsonl'
    if not source.exists():
        print(f'ART: skipped (no rows at {source.name})')
        return 0
    tickers = [t.strip().upper() for t in args.tickers.split(',') if t.strip()]
    ledger = Path(args.history) if args.history else source
    render(load_rows(source, args.date, tickers), args.date, ROOT / 'data' / 'infographics', load_profile(),
           model_profile=args.profile, ollama=endpoint('OLLAMA_HOST_URL'),
           nights=load_nights(ledger, tickers, args.date))
    return 0


if __name__ == '__main__':
    sys.exit(main())
