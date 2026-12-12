"""Draws the story's characters once with the host's image model and keeps the best of each as a small cut-out.

The slide pictures are drawn by code (tools/art/sketch.py), which keeps every level exactly where the real numbers
put it. These cut-outs give those pictures a properly illustrated owl instead of a code-drawn one. Each character is
generated several times on a flat bright backdrop, the backdrop is removed, and a vision model picks the first
complete one (the first clean one when no vision model answers). They are stored in data/infographics/cast/<name>.png:
derived, so they can be deleted and regenerated at any time. Without them the code-drawn owl is used.

    python tools/art/cast.py [--names professor,professor_point] [--tries 8]

Names, URLs and the image model's settings live in tools/art-profiles.json ("cast_style", "negative").
"""
import base64
import io
import json
import math

# A true owl, not a person with an owl head: describe the bird's anatomy (round feathered body, wings at its sides
# rather than arms, two taloned feet) and the clothing as small items on that body. "chibi" and bare "student" both
# steer the model to an anime kid with owl ears, so they are avoided.
_BODY = ('a single whole owl standing on two taloned bird feet, round owl body covered in feathers, two feathered '
         'wings at its sides (not arms), big round glasses, full body visible head to feet, (plain flat cream '
         'background:1.3), flat editorial vector illustration, clean corporate mascot for an adult finance course, '
         'thick even outlines, restrained navy mustard sage and cream palette, campus-professional look, no childish '
         'decoration, no baby toys')
CHARACTERS = {
    'professor': {
        'prompt': f'(cartoon owl:1.5), {_BODY}, a tiny tweed jacket and bow tie on its feathered body, wise and friendly',
        'wears': 'an owl in a jacket and glasses',
    },
    'professor_point': {
        'prompt': f'(cartoon owl:1.5), {_BODY}, a tiny tweed jacket and bow tie, one feathered wing raised and pointing to the side',
        'wears': 'an owl in a jacket and glasses',
    },
    'ivy': {
        'prompt': f'(cartoon owl:1.5), {_BODY.replace("big round glasses, ", "")}, bright orange head and chest feathers, '
                  'a canvas cross-shoulder bag strap across its chest, wide curious eyes, no glasses',
        'wears': 'an owl with orange feathers and a cross-shoulder bag',
    },
    'cal': {
        'prompt': f'(cartoon owl:1.5), {_BODY.replace("big round glasses, ", "").replace("plain flat cream", "plain flat magenta")}, '
                  'a green scarf around its neck, calm observant eyes, a slim notebook held under one wing, no glasses',
        'wears': 'an owl wearing a green scarf and carrying a notebook',
    },
}


def cutout(png, edge=26):
    """The character without its background, trimmed to its edges: an RGBA image, or None when the cut failed.
    The character is drawn in this style with a thick dark outline, so the background (any color, even a two-tone
    spotlight) is flooded from the border and stops at that outline, whatever color fills behind the owl."""
    import numpy as np
    from PIL import Image, ImageFilter
    image = Image.open(io.BytesIO(png)).convert('RGB')
    a = np.asarray(image).astype(float)
    h, w = a.shape[:2]
    # edge strength: how much each pixel differs from its right and lower neighbour (the owl's outline is a strong edge)
    gx = np.zeros((h, w)); gy = np.zeros((h, w))
    gx[:, :-1] = np.abs(a[:, 1:] - a[:, :-1]).sum(-1)
    gy[:-1, :] = np.abs(a[1:, :] - a[:-1, :]).sum(-1)
    passable = (np.maximum(gx, gy) < edge)  # a pixel the flood may cross: not on a strong edge
    # flood from the border across passable pixels; the owl's outline blocks it, so only the background is reached
    outside = np.zeros((h, w), bool)
    outside[0, :] = outside[-1, :] = True
    outside[:, 0] = outside[:, -1] = True
    outside &= True
    for _ in range(h + w):
        grown = outside.copy()
        grown[1:, :] |= outside[:-1, :]
        grown[:-1, :] |= outside[1:, :]
        grown[:, 1:] |= outside[:, :-1]
        grown[:, :-1] |= outside[:, 1:]
        grown &= passable
        grown[0, :] = grown[-1, :] = grown[:, 0] = grown[:, -1] = True  # the border is always outside
        if grown.sum() == outside.sum():
            break
        outside = grown
    keep = ~outside
    if not 0.03 < keep.mean() < 0.92:
        return None  # nothing solid, or the flood leaked through a gap in the outline and ate the owl
    alpha = Image.fromarray((keep * 255).astype('uint8'), 'L')
    # pull the matte in by one pixel so no rim of background colour is kept, then soften the edge
    alpha = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.0))
    out = Image.fromarray(np.dstack([a, np.asarray(alpha)]).astype('uint8'), 'RGBA')
    box = alpha.point(lambda v: 255 if v > 40 else 0).getbbox()
    return out.crop(box) if box else None


def flaws(png, wears, http, ollama, model):
    """True when the picture is not usable (text, a human, something cut off, or not the character); None when the vision model cannot tell."""
    if not model:
        return False
    questions = [
        'Does this picture contain any readable letters, words, numbers or signs?',
        'Is there a human being (a person, not an owl or other animal) anywhere in this picture?',
        'Is any part of the main character cut off by the edge of the picture?',
        f'Is the main character clearly an owl that is {wears}, seen in full?',
    ]
    for question in questions:
        body = {'model': model, 'stream': False, 'think': False, 'options': {'temperature': 0, 'num_predict': 8},
                'messages': [{'role': 'user', 'content': question + ' Answer with exactly one word: YES or NO.', 'images': [base64.b64encode(png).decode()]}]}
        try:
            reply = json.loads(http('POST', ollama.rstrip('/') + '/api/chat', body, timeout=120))['message']['content']
        except Exception:
            return None
        answer = reply.strip().upper().startswith('YES')
        if answer != (question is questions[-1]):
            return True
    return False


def ensure_cast(names, tries, draw_one, http, ollama='', model=''):
    """{name: RGBA image} for every character asked for that could be made. draw_one(name, seed) -> PNG bytes.
    The first picture with no flaw wins; when every try has one, the first that showed the character is kept."""
    made = {}
    for name in names:
        spec = CHARACTERS[name]
        first = None
        for attempt in range(max(1, tries)):
            try:
                png = draw_one(name, 100 + attempt)
                image = cutout(png) if png else None
            except ImportError:
                return made  # NumPy (or Pillow) is missing: no cut-outs this run; the slides use the code-drawn owl
            except Exception:
                continue
            if image is None:
                continue
            first = first or image
            if flaws(png, spec['wears'], http, ollama, model):
                continue
            made[name] = image
            break
        if name not in made and first is not None:
            made[name] = first
    return made


def scaled(image, height):
    """The cut-out at a given pixel height."""
    width = max(1, round(image.width * height / image.height))
    return image.resize((width, height))
