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

# The wording follows the tuned slide style: leading with the owl is what keeps the model from drawing a person with an owl head.
CHARACTERS = {
    'professor': {
        'prompt': '(cute cartoon owl:1.4), (owl professor wearing round glasses:1.3) and a tweed jacket, an owl standing on the ground '
                  'facing the viewer, whole owl from head to feet, (solid flat bright green background:1.3), flat vector illustration, thick '
                  'clean outlines, warm muted palette of navy mustard sage and cream, children\'s book style',
        'wears': 'wearing round glasses and a jacket',
    },
    'professor_point': {
        'prompt': '(cute cartoon owl:1.4), (owl professor wearing round glasses:1.3) and a tweed jacket, an owl standing on the ground facing '
                  'the viewer with one wing raised and pointing to the right, whole owl from head to feet, (solid flat bright green background:1.3), '
                  'flat vector illustration, thick clean outlines, warm muted palette of navy mustard sage and cream, children\'s book style',
        'wears': 'wearing round glasses and a jacket',
    },
    'ivy': {
        'prompt': '(cute cartoon owl:1.4), (young owl student with bright orange head feathers:1.3) and a small orange backpack, an owl '
                  'standing on the ground facing the viewer with wide excited eyes, whole owl from head to feet, (solid flat bright green '
                  'background:1.3), flat vector illustration, thick clean outlines, warm muted palette of navy mustard sage and cream, children\'s book style',
        'wears': 'an owl with orange feathers',
    },
    'cal': {
        'prompt': '(cute cartoon owl:1.4), (young owl student wearing a green scarf:1.3), an owl standing on the ground facing the viewer '
                  'with calm eyes and a small notebook under one wing, whole owl from head to feet, (solid flat bright magenta background:1.3), '
                  'flat vector illustration, thick clean outlines, warm muted palette of navy mustard sage and cream, children\'s book style',
        'wears': 'an owl wearing a green scarf',
    },
}


def cutout(png):
    """The character without its backdrop, trimmed to its edges: an RGBA image, or None when nothing solid is left.
    The backdrop is whatever flat color fills the corners (the model is asked for a bright green or magenta one
    but often paints a muted one), removed by its distance from that corner color; inside closed outlines nothing is removed."""
    import numpy as np
    from PIL import Image, ImageFilter
    image = Image.open(io.BytesIO(png)).convert('RGB')
    a = np.asarray(image).astype(float)
    h, w = a.shape[:2]
    strip = 4
    corners = np.concatenate([a[:strip, :strip].reshape(-1, 3), a[:strip, -strip:].reshape(-1, 3), a[-strip:, :strip].reshape(-1, 3), a[-strip:, -strip:].reshape(-1, 3)])
    spread = float(np.abs(corners - corners.mean(axis=0)).max())
    if spread > 28:
        return None  # not a flat backdrop: the model drew a scene
    distance = np.sqrt(((a - corners.mean(axis=0)) ** 2).sum(axis=-1))
    far = distance > 34
    # flood from the border over the near-backdrop pixels, so only the outside is taken (a lazy sweep, edge after edge)
    outside = np.zeros((h, w), bool)
    outside[0, :] = outside[-1, :] = True
    outside[:, 0] = outside[:, -1] = True
    near = ~far
    for _ in range(w + h):
        grown = outside.copy()
        grown[1:, :] |= outside[:-1, :]
        grown[:-1, :] |= outside[1:, :]
        grown[:, 1:] |= outside[:, :-1]
        grown[:, :-1] |= outside[:, 1:]
        new = grown & near & ~outside
        if not new.any():
            break
        outside = grown
    keep = ~outside
    if keep.mean() < 0.04 or keep.mean() > 0.9:
        return None
    spill = keep & ~far  # soft edges: fade them out instead of keeping a rim of the backdrop's color
    alpha = np.where(far, 255.0, 0.0)
    alpha[spill] = np.clip((distance[spill] - 8) / 34, 0, 1) * 255
    rgba = np.dstack([a, alpha]).astype('uint8')
    out = Image.fromarray(rgba, 'RGBA')
    out.putalpha(out.getchannel('A').filter(ImageFilter.GaussianBlur(0.8)))
    box = out.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox()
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
            png = draw_one(name, 100 + attempt)
            image = cutout(png) if png else None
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
