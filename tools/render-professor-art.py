"""Draws the owl-professor illustration for each infographic slide with the host's ComfyUI or Forge.

Reads the night's rows (read only), writes data/infographics/<date>/<ticker>/<section>.webp and manifest.json.
The art is derived and can be regenerated at any time; the ledger is never touched. With no image backend
listening it prints a line and exits 0, so it can never fail a night.

    python tools/render-professor-art.py --date 2026-12-04 [--tickers NVDA,KO] [--rows rows.json] [--profile cloud]

Names, URLs and ports live only in tools/art-profiles.json (override in the gitignored art-profiles.local.json).
"""
import argparse
import base64
import hashlib
import io
import json
import os
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SECTIONS = ('summary', 'timing', 'figures', 'buy_low', 'risk', 'portfolio', 'trend')
TICKER_RE = re.compile(r'^[A-Z][A-Z0-9.\-]{0,9}$')
DATE_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
PROBE = {'comfyui': '/system_stats', 'forge': '/sdapi/v1/options'}


def http_call(method, url, body=None, timeout=10):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(url, data=data, method=method, headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def load_profile(path=ROOT / 'tools' / 'art-profiles.json'):
    profile = json.loads(Path(path).read_text(encoding='utf-8-sig'))
    local = Path(path).with_name('art-profiles.local.json')
    if local.exists():
        override = json.loads(local.read_text(encoding='utf-8-sig'))
        for name, settings in override.pop('backends', {}).items():
            profile['backends'].setdefault(name, {}).update(settings)
        profile.update(override)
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


def story_prompt(profile, panel):
    """One comic panel: the cast member's look and the scene dropped into the story style."""
    cast = profile.get('cast', {}).get(panel.get('who'), '')
    # Image models turn 'students' into human kids; the cast are owls.
    scene = re.sub(r'\bstudents?\b', lambda m: 'owls' if m.group().endswith('s') else 'owl', str(panel['scene']).strip(), flags=re.I)
    return profile['story_style'].replace('{cast}', cast).replace('{scene}', scene)


def seed_for(ticker, date, section):
    return int(hashlib.sha256(f'{ticker}|{date}|{section}'.encode()).hexdigest()[:8], 16)


def cache_key(profile, backend, prompt, seed):
    checkpoint = profile['backends'][backend].get('checkpoint', '')
    size = f"{profile['width']}x{profile['height']}>{profile['out_width']}"
    parts = [profile['style_version'], prompt, profile['negative'], seed, backend, checkpoint, size]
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


def generate_forge(profile, prompt, seed, http):
    s = profile['backends']['forge']
    body = {'prompt': prompt, 'negative_prompt': profile['negative'], 'seed': seed, 'steps': s['steps'], 'cfg_scale': s['cfg'],
            'sampler_name': s['sampler'], 'width': profile['width'], 'height': profile['height']}
    if not placeholder(s.get('checkpoint')):
        body['override_settings'] = {'sd_model_checkpoint': s['checkpoint']}
    reply = json.loads(http('POST', s['url'] + '/sdapi/v1/txt2img', body, timeout=profile['timeout_s']))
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


def draw(profile, backend, prompt, seed, http, checker):
    """One image; when it shows text, try again on the next seeds. (bytes, ext), or None if every try showed text."""
    settings = profile.get('text_check') or {}
    for attempt in range(max(1, settings.get('attempts', 3)) if checker['on'] else 1):
        png = GENERATE[backend](profile, prompt, (seed + attempt) % 2 ** 32, http)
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


def render(rows, date, out_dir, profile, http=http_call, model_profile='', ollama='http://127.0.0.1:11434'):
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
                jobs.append((ticker, s, full_prompt(profile, spec['art_prompt'])))
            panels = (spec.get('story') or {}).get('panels') or []
            if profile.get('story_style') and len(panels) == 3:
                jobs += [(ticker, f'{s}-{n}', story_prompt(profile, p)) for n, p in enumerate(panels, 1) if p.get('scene')]
    if not jobs:
        print('ART: nothing to draw')
        return
    backend = pick_backend(profile, http)
    if not backend:
        print('ART: skipped (no image backend)')
        return
    if model_profile in ('local', 'hybrid'):
        free_vram(ollama.rstrip('/'), http)

    out_dir = Path(out_dir)
    cache = out_dir / 'cache'
    cache.mkdir(parents=True, exist_ok=True)
    manifests, made, reused, failed = {}, 0, 0, 0
    if profile.get('text_check'):
        profile = {**profile, 'text_check': {'url': ollama, **profile['text_check']}}
    checker = {'on': bool((profile.get('text_check') or {}).get('model'))}
    for ticker, section, prompt in jobs:
        seed = seed_for(ticker, date, section)
        key = cache_key(profile, backend, prompt, seed)
        started = time.monotonic()
        hit = next((p for p in (cache / f'{key}.webp', cache / f'{key}.png') if p.exists()), None)
        if hit:
            reused += 1
        elif made >= profile['max_images_per_night']:
            continue
        else:
            try:
                drawn = draw(profile, backend, prompt, seed, http, checker)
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
        manifests.setdefault(folder, {})[section] = {
            'file': f'{section}{hit.suffix}', 'key': key, 'backend': backend, 'seconds': round(time.monotonic() - started, 1)}
    for folder, manifest in manifests.items():
        (folder / 'manifest.json').write_text(json.dumps(manifest, indent=1), encoding='utf-8')
    print(f'ART: {backend}: {made} drawn, {reused} from cache, {failed} failed')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--date', required=True)
    parser.add_argument('--tickers', default='', help='comma separated; default every ticker of the night')
    parser.add_argument('--rows', help='a JSON array or JSON-lines file; default data/ledger/decisions.jsonl')
    parser.add_argument('--profile', default='', help='model profile of the run; local and hybrid free VRAM first')
    args = parser.parse_args(argv)
    source = Path(args.rows) if args.rows else ROOT / 'data' / 'ledger' / 'decisions.jsonl'
    if not source.exists():
        print(f'ART: skipped (no rows at {source.name})')
        return 0
    tickers = [t.strip().upper() for t in args.tickers.split(',') if t.strip()]
    render(load_rows(source, args.date, tickers), args.date, ROOT / 'data' / 'infographics', load_profile(),
           model_profile=args.profile, ollama=os.environ.get('OLLAMA_HOST_URL', 'http://127.0.0.1:11434'))
    return 0


if __name__ == '__main__':
    sys.exit(main())
