"""Sketches: each slide's picture, drawn by code from the night's real numbers (the owl mascot is an illustrated
cut-out from tools/art/cast.py, pasted in by owl(); everything else — layout, levels, numbers — is code-drawn).

The ground is the stock's real price path, the ball is today's price, the flag or clock is the trigger, the red
line is the walk-away floor, and the other slides have a staircase, a risk dial, lockers or cards. The real numbers
are written next to what they name, so nothing has to be trusted to an image model. The story panels are drawn here
too (sketch_story): one owl and one object the model chose, so a panel never needs an image model. The model is
still used for slides when this drawing is switched off.

    sketch_slide(section, spec, row, closes, size) -> (PIL image, marks) | None
    sketch_story(panel, size) -> (PIL image, marks) | None

marks maps a name (price, trigger, floor, ma50 ...) to its position in the picture as [x, y] fractions of the
width and height, so the app can add to what is already drawn.
"""
import math
import textwrap
from PIL import Image, ImageDraw, ImageFont, ImageFilter

# Illustrated owl cut-outs keyed by role ('professor', 'ivy', 'cal'), set once per run by the renderer. When a role
# has one, owl() pastes it instead of drawing the geometric owl; empty means every owl is code-drawn.
CAST = {}


def set_cast(images):
    """images: {role: RGBA PIL image}. Replaces the cut-outs owl() will paste."""
    global CAST
    CAST = dict(images or {})


# The palette is cloner-editable: art-profiles.json "palette" maps these same keys, and set_palette() swaps the
# module colours in place and rebuilds the colour sets derived from them (the risk dial, the lockers).
PALETTE_KEYS = ['background', 'paper', 'white', 'ink', 'ink_soft', 'tweed', 'mustard', 'sage', 'sage_light', 'green', 'red', 'orange', 'grey', 'lit']


def set_palette(palette):
    """palette: {key: [r, g, b]} as art-profiles.json spells it, or None/empty to restore the module defaults."""
    global PALETTE_KEYS, DIAL, LOCKERS
    defaults = dict(zip(PALETTE_KEYS, (CREAM, PALE, WHITE, NAVY, DARK, TWEED, MUSTARD, SAGE, SAGE_LIGHT, GREEN, RED, ORANGE, GREY, LIT)))
    if palette:
        for key, value in palette.items():
            if key in defaults and isinstance(value, (list, tuple)) and len(value) == 3:
                defaults[key] = tuple(int(c) for c in value)
    globals().update(CREAM=defaults['background'], PALE=defaults['paper'], WHITE=defaults['white'], NAVY=defaults['ink'], DARK=defaults['ink_soft'],
                     TWEED=defaults['tweed'], MUSTARD=defaults['mustard'], SAGE=defaults['sage'], SAGE_LIGHT=defaults['sage_light'],
                     GREEN=defaults['green'], RED=defaults['red'], ORANGE=defaults['orange'], GREY=defaults['grey'], LIT=defaults['lit'])
    DIAL = (SAGE, SAGE, MUSTARD, ORANGE, RED)
    LOCKERS = {'conservative': SAGE, 'moderate': (186, 168, 112), 'aggressive': ORANGE, 'none': RED}

CREAM = (243, 236, 222)
PALE = (252, 248, 238)
WHITE = (255, 255, 255)
NAVY = (28, 44, 78)
DARK = (84, 96, 110)
TWEED = (124, 96, 70)
WING = (100, 76, 54)
MUSTARD = (214, 158, 46)
SAGE = (138, 162, 138)
SAGE_LIGHT = (170, 190, 170)
GREEN = (92, 160, 96)
RED = (196, 70, 60)
ORANGE = (236, 120, 40)
GREY = (150, 150, 150)
LIT = (255, 238, 176)
PANEL = 0.77  # the column of number cards starts here, as a fraction of the width

"""The lockers use the risk dial's three names; the fourth holds ideas too speculative for any of them."""
LOCKERS = {'conservative': SAGE, 'moderate': (186, 168, 112), 'aggressive': ORANGE, 'none': RED}
# buy_low verdicts: (shape of the stairs, the step the ball sits on, the step with a flag and its color)
VERDICTS = {
    'wait_for_proof': ('up', 1, (5, MUSTARD)),
    'cheap_can_get_cheaper': ('down', 3, None),
    'strength_can_continue': ('up', 4, (5, GREEN)),
    'take_profits': ('peak', 3, None),
    'fair_price': ('flat', 2, None),
}
DIAL = (SAGE, SAGE, MUSTARD, ORANGE, RED)
ICONS = {
    'price': 'magnifier', 'trigger_price': 'target', 'walk_away': 'door', 'ma50': 'calendar', 'ma200': 'calendar',
    'atr': 'wave', 'confidence': 'check', 'downside_pct': 'gap', 'trigger_gap_pct': 'gap', 'price_change_pct': 'arrow',
    'nights_tracked': 'moon',
}
FONT_ORDER = (('seguisb.ttf', 'segoeuib.ttf', 'arialbd.ttf'), ('segoeui.ttf', 'arial.ttf', 'DejaVuSans.ttf'))


def number(value):
    """A positive number, or None for anything else (missing, zero, text)."""
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    return n if n > 0 and math.isfinite(n) else None


def money(value):
    return f'${value:,.2f}'


def trigger_kind(trigger, price, stated):
    """breakout (the price must rise to it), pullback (fall to it), event (no price) or None."""
    if not trigger or not price:
        return stated if stated == 'event' else (None if not trigger else 'breakout')
    return 'breakout' if trigger >= price else 'pullback'


class Canvas:
    def __init__(self, size):
        self.w, self.h = size
        self.u = self.w / 640.0  # line widths, type sizes and small parts are sized for a 640-wide picture
        self.im = Image.new('RGB', size, CREAM)
        self.d = ImageDraw.Draw(self.im)
        self.marks = {}
        self.fonts = {}

    def lw(self, n):
        return max(1, round(n * self.u))

    def box(self, x0, y0, x1, y1):
        """A pixel box from fractions of the width and height."""
        return [x0 * self.w, y0 * self.h, x1 * self.w, y1 * self.h]

    def mark(self, name, x, y):
        """Note where something was drawn, as fractions of the width and height."""
        self.marks[name] = [round(x, 3), round(y, 3)]

    def font(self, size, bold=False):
        key = (size, bold)
        if key not in self.fonts:
            names = FONT_ORDER[0] if bold else FONT_ORDER[1]
            for name in names + ('segoeuib.ttf',):
                try:
                    self.fonts[key] = ImageFont.truetype(name, max(8, round(size * self.u)))
                    break
                except OSError:
                    continue
            else:
                self.fonts[key] = ImageFont.load_default(size=max(8, round(size * self.u)))
        return self.fonts[key]

    def text(self, fx, fy, s, size=13, bold=False, fill=NAVY, anchor='la', max_width=None):
        """One line; with max_width (a fraction of the width) its size shrinks until the line fits."""
        px = size
        font = self.font(px, bold)
        if max_width:
            while px > 8 and self.d.textlength(s, font=font) > max_width * self.w:
                px -= 1
                font = self.font(px, bold)
        self.d.text((fx * self.w, fy * self.h), s, font=font, fill=fill, anchor=anchor)

    def chip(self, fx, fy, title, value, color, width=0.21):
        """A small card with a colored dot, the name of a level and its real value. Left edge fx, middle fy."""
        x, y, wd, h = fx * self.w, fy * self.h, width * self.w, 40 * self.u
        self.d.rounded_rectangle([x, y - h / 2, x + wd, y + h / 2], radius=8 * self.u, fill=WHITE, outline=NAVY, width=self.lw(1.5))
        self.d.ellipse([x + 7 * self.u, y - 4 * self.u, x + 15 * self.u, y + 4 * self.u], fill=color)
        if title is None:
            self.text(fx + 0.031, fy, value, 14, True, anchor='lm', max_width=width - 0.04)
        else:
            self.text(fx + 0.031, fy - 8 * self.u / self.h, title, 10, fill=DARK, anchor='lm', max_width=width - 0.04)
            self.text(fx + 0.031, fy + 9 * self.u / self.h, value, 15, True, anchor='lm', max_width=width - 0.04)

    def panel(self, items, leader_from=0.745):
        """Number cards down the right-hand column, each beside the height of its own level and nudged apart
        where two would touch; a thin line leads from the picture to each card."""
        ch, gap = 40 * self.u, 6 * self.u
        top, bottom = ch / 2 + 6 * self.u, self.h - ch / 2 - 6 * self.u
        rows = sorted((item for item in items if item[3] in self.marks), key=lambda item: self.marks[item[3]][1])
        ys = []
        for item in rows:
            wanted = min(max(self.marks[item[3]][1] * self.h, top), bottom)
            ys.append(max(wanted, ys[-1] + ch + gap) if ys else wanted)
        if ys and ys[-1] > bottom:  # ran off the bottom: slide the column up
            ys = [y - (ys[-1] - bottom) for y in ys]
        for (title, value, color, name), y in zip(rows, ys):
            my = self.marks[name][1] * self.h
            self.d.line([(leader_from * self.w, my), ((PANEL + 0.008) * self.w, y)], fill=color, width=self.lw(1.5))
            self.chip(PANEL + 0.008, y / self.h, title, value, color)

    def finish(self):
        return self.im, self.marks


def owl(c, fx, fy, role='professor', height=None, pose=None):
    """One owl standing on the ground at (fx, fy). Pastes the illustrated cut-out for its role when one is set
    (sized so the geometric and illustrated owls occupy the same space; a pointing professor prefers the
    professor_point cut-out, and a lean or run pose tilts the cut-out about its feet), otherwise draws the
    geometric owl in the role's colours."""
    R = 30 * c.u
    x, ground = fx * c.w, fy * c.h
    cut = CAST.get(role)
    if cut is not None and role == 'professor' and pose == 'point':
        cut = CAST.get('professor_point') or cut
    if role == 'professor_point' and cut is None:
        cut = CAST.get('professor')
    if cut is not None:
        tilt = {'lean': 8, 'run': 12}.get(pose or 'stand', 0)
        if tilt:
            cut = cut.rotate(-tilt, resample=Image.BICUBIC, center=(cut.width / 2, cut.height), fillcolor=(0, 0, 0, 0))
        px = max(1, round((height or 3.5 * R)))
        owl_img = cut.resize((max(1, round(cut.width * px / cut.height)), px))
        left, top = round(x - owl_img.width / 2), round(ground - owl_img.height)
        shadow = Image.new('RGBA', c.im.size, (0, 0, 0, 0))
        sr = owl_img.width * 0.33
        ImageDraw.Draw(shadow).ellipse([x - sr, ground - 0.06 * px, x + sr, ground + 0.05 * px], fill=(28, 44, 78, 70))
        c.im.paste(Image.alpha_composite(c.im.convert('RGBA'), shadow.filter(ImageFilter.GaussianBlur(c.lw(5)))))
        c.im.paste(owl_img, (left, top), owl_img)
        c.d = ImageDraw.Draw(c.im)
        c.mark('owl', fx, (ground - owl_img.height * 0.5) / c.h)
        return x, ground - owl_img.height * 0.6
    body, feather = TWEED, CREAM
    if role == 'ivy':  # Impatient Ivy: orange feathers, big excited eyes, no glasses
        body, feather = ORANGE, ORANGE
    elif role == 'cal':  # Cautious Cal: a green scarf, calm eyes, no glasses
        body, feather = SAGE, CREAM
    c.d.rectangle([x - 0.75 * R, ground - 1.5 * R, x + 0.75 * R, ground], fill=body, outline=NAVY, width=c.lw(3))
    hy = ground - 2.25 * R
    for sign in (-1, 1):  # ear tufts
        c.d.polygon([(x + sign * 0.3 * R, hy - 0.7 * R), (x + sign * 0.55 * R, hy - 1.2 * R), (x + sign * 0.8 * R, hy - 0.55 * R)], fill=body, outline=NAVY)
    c.d.ellipse([x - 0.85 * R, hy - 0.85 * R, x + 0.85 * R, hy + 0.85 * R], fill=feather, outline=NAVY, width=c.lw(3))
    ey = hy - 0.22 * R
    if role in ('ivy', 'cal'):  # students: round eyes, wide for Ivy
        for dx in (-0.36, 0.36):
            gx = x + dx * R
            c.d.ellipse([gx - (0.3 if role == 'ivy' else 0.24) * R, ey - 0.3 * R, gx + (0.3 if role == 'ivy' else 0.24) * R, ey + 0.3 * R], fill=WHITE, outline=NAVY, width=c.lw(2))
            c.d.ellipse([gx - 0.09 * R, ey - 0.04 * R, gx + 0.09 * R, ey + 0.14 * R], fill=NAVY)
        if role == 'cal':  # the scarf
            c.d.line([(x - 0.6 * R, hy + 0.2 * R), (x + 0.6 * R, hy + 0.2 * R)], fill=GREEN, width=c.lw(6))
    else:  # the professor: round glasses
        for dx in (-0.36, 0.36):
            gx = x + dx * R
            c.d.ellipse([gx - 0.3 * R, ey - 0.3 * R, gx + 0.3 * R, ey + 0.3 * R], outline=NAVY, width=c.lw(2))
            c.d.ellipse([gx - 0.08 * R, ey - 0.08 * R, gx + 0.08 * R, ey + 0.08 * R], fill=NAVY)
        c.d.line([(x - 0.06 * R, ey), (x + 0.06 * R, ey)], fill=NAVY, width=c.lw(2))
        if pose == 'point':  # the pointing wing
            c.d.line([(x + 0.75 * R, hy + 0.55 * R), (x + 1.45 * R, hy + 0.35 * R)], fill=body, width=c.lw(7))
    if role == 'professor':  # the tweed jacket line
        c.d.line([(x - 0.75 * R, hy + 0.05 * R), (x + 0.75 * R, hy + 0.05 * R)], fill=NAVY, width=c.lw(2))
    c.d.polygon([(x - 0.12 * R, hy + 0.08 * R), (x + 0.12 * R, hy + 0.08 * R), (x, hy + 0.4 * R)], fill=MUSTARD)
    c.mark('owl', fx, hy / c.h)
    return x, hy


def ball(c, fx, fy, name='price', color=ORANGE):
    """Today's price as a ball resting on the ground at (fx, fy)."""
    r = 0.032 * c.w
    x, y = fx * c.w, fy * c.h
    c.d.ellipse([x - r, y - 2 * r, x + r, y], fill=color, outline=NAVY, width=c.lw(3))
    c.mark(name, fx, (y - r) / c.h)


def flag(c, fx, top, base, color, name):
    """A flag on a pole that stands on the ground at fy = base and reaches up to fy = top."""
    x, y0, y1 = fx * c.w, top * c.h, base * c.h
    c.d.line([(x, y1), (x, y0)], fill=NAVY, width=c.lw(5))
    c.d.polygon([(x, y0), (x + 0.04 * c.w, y0 + 0.03 * c.h), (x, y0 + 0.06 * c.h)], fill=color, outline=NAVY)
    c.mark(name, fx, top)


def symbol(c, name, cx, cy, r, mark=None):
    """One level as an object at pixel (cx, cy) with radius r: a ball, a flag, a target, a clock, a door or an up arrow.
    The door is noted as `mark` (the floor by default)."""
    x, y = cx * c.w, cy * c.h
    if name == 'ball':
        c.d.ellipse([x - r * 0.8, y - r * 0.8, x + r * 0.8, y + r * 0.8], fill=ORANGE, outline=NAVY, width=c.lw(3))
        c.mark('price', cx, cy)
    elif name == 'flag':
        c.d.line([(x, y + r), (x, y - r * 0.7)], fill=NAVY, width=c.lw(5))
        c.d.polygon([(x, y - r * 0.7), (x + 1.5 * r, y - r * 0.35), (x, y)], fill=MUSTARD, outline=NAVY)
        c.mark('trigger', cx, cy)
    elif name == 'target':
        c.d.ellipse([x - r * 0.9, y - r * 0.9, x + r * 0.9, y + r * 0.9], outline=NAVY, width=c.lw(4))
        c.d.ellipse([x - r * 0.45, y - r * 0.45, x + r * 0.45, y + r * 0.45], outline=MUSTARD, width=c.lw(5))
        c.d.ellipse([x - r * 0.15, y - r * 0.15, x + r * 0.15, y + r * 0.15], fill=MUSTARD)
        c.mark('trigger', cx, cy)
    elif name == 'clock':
        c.d.ellipse([x - r * 0.9, y - r * 0.9, x + r * 0.9, y + r * 0.9], fill=WHITE, outline=NAVY, width=c.lw(3))
        c.d.line([(x, y), (x, y - r * 0.6)], fill=NAVY, width=c.lw(4))
        c.d.line([(x, y), (x + r * 0.5, y + r * 0.2)], fill=NAVY, width=c.lw(4))
        c.mark('clock', cx, cy)
    elif name == 'door':
        c.d.rectangle([x - r * 0.7, y - r, x + r * 0.7, y + r], fill=PALE, outline=NAVY, width=c.lw(4))
        c.d.ellipse([x + r * 0.25, y - r * 0.1, x + r * 0.45, y + r * 0.1], fill=NAVY)
        c.mark(mark or 'floor', cx, cy)
    else:  # an up arrow
        c.d.line([(x, y + r), (x, y - r * 0.4)], fill=GREEN, width=c.lw(7))
        c.d.polygon([(x, y - r), (x - r * 0.6, y - r * 0.35), (x + r * 0.6, y - r * 0.35)], fill=GREEN)


def figure_value(key, row, price, trigger, floor):
    """The real value of one figure in words a student can read; '' when the call has no such number."""
    named = {'trigger_price': 'trigger_price', 'walk_away': 'walk_away'}.get(key, key)
    value = number(row.get(named))
    if key in ('price', 'trigger_price', 'walk_away', 'ma50', 'ma200', 'atr') and value:
        return money(value)
    if key == 'confidence' and value:
        return f'{round(value * 100)}% confident'
    if key == 'downside_pct' and floor and price:
        return f'{(price - floor) / price:.1%} down to the floor'
    if key == 'trigger_gap_pct' and trigger and price:
        return f'{trigger / price - 1:+.1%} up to the trigger'
    return ''


PLAN_TEXT = {
    'now_buy': 'Buy today at {price}.',
    'now_exit': 'Get out today.',
    'now_wait': 'Do nothing yet. The price is {price}.',
    'watch_breakout': 'Act only if the price rises to {trigger}.',
    'watch_pullback': 'Act only if the price falls to {trigger}.',
    'watch_event': 'Wait for news, not a price.',
    'watch_none': 'No price level yet. Keep watching.',
    'watch_buy': 'Check that the price keeps rising.',
    'watch_exit': 'Look for a change in the facts.',
    'leave_floor': 'If the price falls to {floor}, drop the idea.',
    'leave_none': 'If the reason to own it breaks, drop the idea.',
    'caption': 'Read it left to right: today, the signal to watch, and the exit.',
}


def set_plan_text(info):
    """info: {key: sentence} from art-profiles.json 'plan_text'; {price}, {trigger} and {floor} are filled in."""
    global PLAN_TEXT
    PLAN_TEXT = dict(PLAN_TEXT)
    for key, text in (info or {}).items():
        if key in PLAN_TEXT and isinstance(text, str):
            PLAN_TEXT[key] = text


def workflow(c, row, price, trigger, kind, floor, closes=()):
    """The game plan as a timeline on the stock's real price path: today's price as the ball, what to watch for in a
    shaded 'what could happen next' zone, and the exit as the red floor. The same numbers sit on three cards below,
    each with a plain sentence saying what to do."""
    action = row.get('action_now')
    x0, x1, y0, y1 = 0.05, 0.95, 0.09, 0.52
    now_x = 0.58
    levels = {'ma50': None, 'ma200': None, 'trigger': trigger, 'floor': floor}
    path = path_for(closes, price, levels, action)
    n = len(path)
    xs = [x0 + i * (now_x - x0) / (n - 1) for i in range(n)]
    known = [v for v in [*path, trigger, floor] if v]
    lo, hi = min(known), max(known)
    pad = ((hi - lo) or abs(hi) * 0.1 or 1) * 0.15

    def fy(v):
        return y1 - (v - lo + pad) / (hi - lo + 2 * pad) * (y1 - y0)

    c.d.rounded_rectangle(c.box(x0 - 0.01, y0 - 0.02, x1 + 0.01, y1 + 0.02), radius=0.015 * c.w, fill=PALE, outline=NAVY, width=c.lw(2))
    c.d.rectangle(c.box(now_x, y0 - 0.015, x1, y1 + 0.015), fill=LIT)  # what could happen next
    c.text((now_x + x1) / 2, y0 + 0.012, 'what could happen next', 11, fill=DARK, anchor='mm')
    pts = [(x * c.w, fy(v) * c.h) for x, v in zip(xs, path)]
    c.d.polygon([(xs[0] * c.w, (y1 + 0.02) * c.h), *pts, (xs[-1] * c.w, (y1 + 0.02) * c.h)], fill=SAGE_LIGHT)
    c.d.line(pts, fill=NAVY, width=c.lw(4), joint='curve')
    now_y = fy(price)
    marks = {}
    if floor:  # the exit: a red line across the whole chart
        y = fy(floor)
        c.d.line([(x0 * c.w, y * c.h), (x1 * c.w, y * c.h)], fill=RED, width=c.lw(3))
        marks['floor'] = (x0 + 0.03, y)
    watch_text = 'watch_buy' if action == 'enter_now' else 'watch_exit' if action == 'exit' else 'watch_none'
    if action == 'exit':
        symbol(c, 'door', now_x + 0.10, now_y - 0.02, 26 * c.u, 'exit')
        marks['exit'] = (now_x + 0.10, now_y - 0.02)
    elif action == 'enter_now':
        symbol(c, 'arrow', now_x + 0.12, now_y + 0.03, 30 * c.u)
        marks['watch'] = (now_x + 0.12, now_y + 0.03)
    elif trigger:
        y = fy(trigger)
        for k in range(8):  # the signal level, dashed into the future
            xa = now_x + 0.01 + k * 0.045
            c.d.line([(xa * c.w, y * c.h), (min(xa + 0.025, x1 - 0.02) * c.w, y * c.h)], fill=MUSTARD, width=c.lw(3))
        flag_x = 0.84
        if kind == 'breakout':
            c.d.line([(flag_x * c.w, y * c.h), (flag_x * c.w, (y - 0.12) * c.h)], fill=NAVY, width=c.lw(5))
            c.d.polygon([(flag_x * c.w, (y - 0.12) * c.h), ((flag_x + 0.045) * c.w, (y - 0.095) * c.h), (flag_x * c.w, (y - 0.07) * c.h)], fill=MUSTARD, outline=NAVY)
            watch_text = 'watch_breakout'
        else:
            r = 0.025 * c.w
            c.d.ellipse([flag_x * c.w - r, y * c.h - r, flag_x * c.w + r, y * c.h + r], outline=MUSTARD, width=c.lw(4))
            c.d.ellipse([flag_x * c.w - 0.35 * r, y * c.h - 0.35 * r, flag_x * c.w + 0.35 * r, y * c.h + 0.35 * r], fill=MUSTARD)
            watch_text = 'watch_pullback'
        marks['trigger'] = (flag_x, y)
    else:
        symbol(c, 'clock', (now_x + x1) / 2, 0.30, 34 * c.u)
        marks['clock'] = ((now_x + x1) / 2, 0.30)
        watch_text = 'watch_event' if kind == 'event' else 'watch_none'
    c.d.ellipse([(now_x - 0.013) * c.w, now_y * c.h - 0.013 * c.w, (now_x + 0.013) * c.w, now_y * c.h + 0.013 * c.w], fill=ORANGE, outline=NAVY, width=c.lw(2))
    marks['price'] = (now_x, now_y)
    for key, (fx, fyy) in marks.items():
        c.mark(key, fx, fyy)
    steps = [
        ('1', 'NOW', ORANGE, PLAN_TEXT['now_exit' if action == 'exit' else 'now_buy' if action == 'enter_now' else 'now_wait'], (now_x, now_y - 0.05)),
        ('2', 'WATCH FOR', MUSTARD, PLAN_TEXT[watch_text], marks.get('trigger') or marks.get('watch') or marks.get('clock')),
        ('3', 'LEAVE IF', RED, PLAN_TEXT['leave_floor' if floor else 'leave_none'], marks.get('floor')),
    ]
    fill = {'price': money(price) if price else '', 'trigger': money(trigger) if trigger else '', 'floor': money(floor) if floor else ''}
    top, bottom = 0.58, 0.82
    for i, (number, title, color, text, anchor) in enumerate(steps):
        cx0 = 0.05 + i * 0.31
        c.d.rounded_rectangle(c.box(cx0, top, cx0 + 0.29, bottom), radius=0.02 * c.w, fill=PALE, outline=color, width=c.lw(3))
        c.d.rectangle(c.box(cx0 + 0.006, top + 0.008, cx0 + 0.284, top + 0.07), fill=color)
        c.text(cx0 + 0.145, top + 0.039, f'{number}  {title}', 14, True, fill=WHITE, anchor='mm')
        body = text.replace('{price}', fill['price']).replace('{trigger}', fill['trigger']).replace('{floor}', fill['floor'])
        for k, line in enumerate(textwrap.wrap(body, 27)[:3]):
            c.text(cx0 + 0.145, top + 0.115 + k * 0.045, line, 13, fill=NAVY, anchor='mm', max_width=0.27)
        if anchor:  # a step with nothing to point at on the chart (an exit has no signal to watch) gets no badge
            badge(c, anchor[0], anchor[1], number, color)
    c.text(0.05, 0.955, PLAN_TEXT['caption'], 12, fill=DARK, anchor='lm', max_width=0.72)
    owl(c, 0.94, 0.985, height=0.15 * c.h, pose='point')


def dashed(c, y, color, x0=0.01, x1=PANEL - 0.015, width=3):
    for x in [x0 + i * 0.05 for i in range(int((x1 - x0) / 0.05))]:
        c.d.line([(x * c.w, y * c.h), (min(x + 0.028, x1) * c.w, y * c.h)], fill=color, width=c.lw(width))


def cloud(c, fx, fy, s, fill=WHITE, outline=GREY):
    r = 0.035 * c.w * s
    x, y = fx * c.w, fy * c.h
    for dx, dy, k in ((-0.5, 0, 1.0), (0.15, -0.25, 1.25), (0.8, 0.05, 0.85)):
        cx, cy, rr = x + dx * r, y + dy * r, r * k
        c.d.ellipse([cx - rr, cy - rr * 0.8, cx + rr, cy + rr * 0.8], fill=fill, outline=outline, width=c.lw(3))


def sky(c, forecast):
    """The forecast's weather above the ground."""
    if forecast in ('sunny', 'partly_cloudy'):
        x, y, r = 0.10 * c.w, 0.13 * c.h, 0.04 * c.w
        c.d.ellipse([x - r, y - r, x + r, y + r], fill=MUSTARD, outline=NAVY, width=c.lw(3))
        for k in range(8):
            a = k * math.pi / 4
            c.d.line([(x + 1.25 * r * math.cos(a), y + 1.25 * r * math.sin(a)), (x + 1.7 * r * math.cos(a), y + 1.7 * r * math.sin(a))], fill=NAVY, width=c.lw(3))
    if forecast in ('partly_cloudy', 'cloudy'):
        cloud(c, 0.32, 0.15, 1)
        if forecast == 'cloudy':
            cloud(c, 0.56, 0.22, 0.8)
    if forecast == 'stormy':
        cloud(c, 0.36, 0.14, 1.1, fill=GREY, outline=NAVY)
        x, y = 0.36 * c.w, 0.24 * c.h
        c.d.polygon([(x, y), (x + 0.03 * c.w, y + 0.05 * c.h), (x + 0.005 * c.w, y + 0.05 * c.h), (x + 0.035 * c.w, y + 0.12 * c.h), (x, y + 0.06 * c.h), (x - 0.03 * c.w, y + 0.06 * c.h)], fill=MUSTARD, outline=NAVY)
    if forecast == 'foggy':
        for fy in (0.14, 0.24, 0.34):
            c.d.line([(0.03 * c.w, fy * c.h), (0.70 * c.w, fy * c.h)], fill=GREY, width=c.lw(7))


def path_for(closes, price, levels, action):
    """The price path a slide draws: the last 60 real closes ending at today's price; with none usable, a shelf at
    the average farthest from today's price and a straight slide to it. Shared by the ground and the mini chart."""
    path = list(closes[-60:])
    if path and abs(path[-1] - price) > 0.15 * price:
        path = []  # tonight's price is nowhere near the last close (a split, or a stale quote): the closes cannot be drawn with it
    elif not path or abs(path[-1] - price) > 0.005 * price:
        path.append(price)
    if len(path) < 3:
        far = [v for v in (levels['ma200'], levels['ma50']) if v]
        start = max(far, key=lambda v: abs(v - price)) if far else price * (1.2 if action == 'wait_for_trigger' else 0.85)
        path = [start] * 6 + [start + (price - start) * i / 8 for i in range(1, 9)]
    return path


def terrain(c, closes, price, levels, action, stated, top, forecast=None, with_owl=True):
    """The stock's real price path as ground seen from the side, with today's price, the call's levels and their numbers."""
    path = path_for(closes, price, levels, action)
    n = len(path)
    xs = [i * 0.66 / (n - 1) for i in range(n)]  # oldest close at the left edge, tonight at two thirds
    bottom = 0.80
    known = [v for v in [*path, *(levels[k] for k in ('ma50', 'ma200', 'trigger', 'floor') if levels[k])] if v]
    lo, hi = min(known), max(known)
    pad = ((hi - lo) or abs(hi) * 0.1 or 1) * 0.08

    def fy(v):
        return bottom - (v - lo + pad) / (hi - lo + 2 * pad) * (bottom - top)

    ground = fy(price)
    if forecast:
        sky(c, forecast)
    pts = [(x * c.w, fy(v) * c.h) for x, v in zip(xs, path)]
    c.d.polygon([(0, bottom * c.h), *pts, (PANEL - 0.015) * c.w, pts[-1][1], (PANEL - 0.015) * c.w, c.h, (0, c.h)], fill=SAGE)
    c.d.polygon([(px, py + 12 * c.u) for px, py in pts] + list(reversed(pts)), fill=SAGE_LIGHT)  # a lighter band just under the surface
    c.d.line([(0, pts[0][1]), *pts, ((PANEL - 0.015) * c.w, pts[-1][1])], fill=NAVY, width=c.lw(4), joint='curve')
    c.text(0.005, bottom + 0.02, 'older', 11, fill=DARK, anchor='la')  # the ground's time axis
    c.text(xs[-1] - 0.02, bottom + 0.02, 'tonight', 11, fill=DARK, anchor='ra')
    for k in ('ma50', 'ma200'):  # the two averages as dashed lines; where they sit against the ground is the call
        if levels[k]:
            dashed(c, fy(levels[k]), NAVY)
            c.mark(k, 0.5, fy(levels[k]))
    if levels['floor']:
        c.d.line([(0.01 * c.w, fy(levels['floor']) * c.h), ((PANEL - 0.015) * c.w, fy(levels['floor']) * c.h)], fill=RED, width=c.lw(5))
        c.mark('floor', 0.5, fy(levels['floor']))

    ball(c, xs[-1], ground)
    if with_owl:
        owl(c, xs[-1] - 0.075, ground)
    cards = [('Now', money(price), ORANGE, 'price')]
    if levels['floor']:
        cards.append(('Floor (walk away)', money(levels['floor']), RED, 'floor'))
    for k, label in (('ma50', '50-day average'), ('ma200', '200-day average')):
        if levels[k]:
            cards.append((label, money(levels[k]), NAVY, k))

    kind = trigger_kind(levels['trigger'], price, stated)
    if kind == 'breakout':
        # The pole reaches the trigger level, but never so short that the flag would sit on the ground
        flag(c, 0.735, min(fy(levels['trigger']), ground - 0.1), ground, MUSTARD, 'trigger')
        cards.append(('Trigger (buy above)', money(levels['trigger']), MUSTARD, 'trigger'))
    elif kind == 'pullback':  # a target ring below today's price: the price has to fall to it
        x, y, r = 0.735 * c.w, fy(levels['trigger']) * c.h, 0.03 * c.w
        c.d.ellipse([x - r, y - r, x + r, y + r], outline=MUSTARD, width=c.lw(4))
        c.d.ellipse([x - 0.3 * r, y - 0.3 * r, x + 0.3 * r, y + 0.3 * r], fill=MUSTARD)
        c.mark('trigger', 0.735, fy(levels['trigger']))
        cards.append(('Trigger (buy below)', money(levels['trigger']), MUSTARD, 'trigger'))
    if kind in (None, 'event') and action == 'wait_for_trigger':  # a call that waits for news or for a level we do not have: a clock
        x, y, r = 0.735 * c.w, (ground - 0.07) * c.h, 0.035 * c.w
        c.d.ellipse([x - r, y - r, x + r, y + r], fill=WHITE, outline=NAVY, width=c.lw(3))
        c.d.line([(x, y), (x, y - 0.7 * r)], fill=NAVY, width=c.lw(3))
        c.d.line([(x, y), (x + 0.6 * r, y + 0.2 * r)], fill=NAVY, width=c.lw(3))
        c.mark('clock', 0.735, ground - 0.07)
        cards.append(('Next step', 'Wait for news' if kind == 'event' else 'No price level', GREY, 'clock'))
    if action in ('enter_now', 'exit'):  # a green flag beside the ball for a buy today, a red one to leave
        flag(c, xs[-1] + 0.05, ground - 0.17, ground, GREEN if action == 'enter_now' else RED, 'now' if action == 'enter_now' else 'exit')
        cards.append(('Today', 'Buy now' if action == 'enter_now' else 'Exit', GREEN if action == 'enter_now' else RED, 'now' if action == 'enter_now' else 'exit'))
    c.panel(cards)
    real = len(closes) >= 2 and abs(closes[-1] - price) <= 0.15 * price  # drawn from real closes, not the made-up shelf
    return {'xs': xs, 'fy': fy, 'path': path, 'real': real}


def stairs(c, verdict, floor, price, trigger):
    """The 'buy low, sell high' verdict as a staircase with today's price on it. The steps are the verdict's idea,
    not real prices, so the picture is labelled illustrative."""
    shape, on, with_flag = VERDICTS.get(verdict, ('up', 2, None))
    c.text(0.03, 0.035, 'Illustrative: the steps are ideas, not prices', 12, fill=DARK, anchor='lm')
    heights = {
        'up': [0.10 * (i + 1) for i in range(6)],
        'down': [0.10 * (6 - i) for i in range(6)],
        'flat': [0.30] * 6,
        'peak': [0.10 * (i + 1) if i <= 3 else 0.10 * (6 - i) for i in range(6)],
    }[shape]
    base = 0.84
    tops = []
    for i, h in enumerate(heights):
        x = 0.05 + i * 0.15
        c.d.rectangle(c.box(x, base - h, x + 0.15, base), fill=SAGE, outline=NAVY, width=c.lw(3))
        tops.append((x, base - h))
    x, top = tops[on]
    ball(c, x + 0.105, top)
    owl(c, x + 0.04, top)
    c.chip(x + 0.095, top - 0.075, None, f'Now {money(price)}', ORANGE)  # above the ball
    if with_flag:
        step, color = with_flag
        flag(c, tops[step][0] + 0.075, tops[step][1] - 0.15, tops[step][1], color, 'trigger')
        value = money(trigger) if trigger else 'Proof of strength'
        c.chip(tops[step][0] + 0.075 - 0.23, tops[step][1] - 0.2, 'Trigger' if trigger else 'Buy only after', value, color)
    if shape == 'flat':  # a fair price: the ball sits level with the rest
        dashed(c, top, MUSTARD, x0=0.05, x1=0.95)
    if shape == 'peak':  # profits are taken: the way out leads down
        c.d.line([((x + 0.16) * c.w, (top - 0.03) * c.h), (0.9 * c.w, (base - 0.04) * c.h)], fill=RED, width=c.lw(6))
        c.d.polygon([(0.93 * c.w, (base - 0.02) * c.h), (0.88 * c.w, (base - 0.02) * c.h), (0.9 * c.w, (base - 0.1) * c.h)], fill=RED)
        c.mark('exit', 0.9, base - 0.06)
    if floor:
        c.d.line([(0.02 * c.w, 0.95 * c.h), (0.98 * c.w, 0.95 * c.h)], fill=RED, width=c.lw(5))
        c.mark('floor', 0.5, 0.95)
        c.chip(0.77, 0.895, None, f'Floor {money(floor)}', RED)


def gauge(c, score, level, price=None, floor=None):
    """The risk score as a readable dial. One scale for band and needle: they share the top half of a circle, so
    the needle lands inside its level's band — conservative on the left, moderate up top, aggressive on the right.
    The owl points at the needle, and the walk-away floor shows as a chip beside it."""
    score = min(5, max(1, int(number(score) or 3)))
    cx, cy, r = 0.5 * c.w, 0.62 * c.h, 0.34 * c.w

    def at(fraction, length):
        theta = math.radians(180 + fraction * 180)  # the dial sweeps 9 o'clock clockwise over the top to 3
        return cx + length * math.cos(theta), cy + length * math.sin(theta)

    box = [cx - r, cy - r, cx + r, cy + r]
    for i, color in enumerate(DIAL):  # conservative (1-2), moderate (3), aggressive (4-5)
        c.d.pieslice(box, 180 + i * 36, 180 + (i + 1) * 36, fill=color, outline=NAVY, width=c.lw(2))
    c.d.line([(cx - 1.06 * r, cy), (cx - 0.98 * r, cy)], fill=NAVY, width=c.lw(3))
    c.d.line([(cx + 0.98 * r, cy), (cx + 1.06 * r, cy)], fill=NAVY, width=c.lw(3))
    tip = at((score - 1) / 4, 0.8 * r)
    c.d.line([(cx, cy), tip], fill=NAVY, width=c.lw(6))
    c.d.ellipse([cx - 0.05 * r, cy - 0.05 * r, cx + 0.05 * r, cy + 0.05 * r], fill=NAVY)
    for i in range(5):  # the scores themselves, one tick each
        x0, y0 = at(i / 4, 0.86 * r)
        x1, y1 = at(i / 4, 1.0 * r)
        c.d.line([(x0, y0), (x1, y1)], fill=NAVY, width=c.lw(2))
    c.mark('score', tip[0] / c.w, tip[1] / c.h)
    c.text(0.08, cy / c.h - 0.30, 'Calm', 12, fill=DARK, anchor='mm')
    c.text(0.92, cy / c.h - 0.30, 'Wild', 12, fill=DARK, anchor='mm')
    c.text(0.235, cy / c.h + 0.055, 'conservative', 11, fill=DARK, anchor='ma', max_width=0.2)
    c.text(0.5, cy / c.h + 0.055, 'moderate', 11, fill=DARK, anchor='ma')
    c.text(0.765, cy / c.h + 0.055, 'aggressive', 11, fill=DARK, anchor='ma', max_width=0.2)
    value = f'{score} of 5' + (f', {str(level).lower()}' if level else '')
    c.chip(0.5 - 0.105, 0.05, 'Risk of this idea', value, DIAL[score - 1])
    down = ''
    if price and floor:
        down = f'{(price - floor) / price:.1%} down to the floor'
    if down:
        c.chip(0.36, 0.83, None, down, RED, width=0.27)
        c.mark('floor', 0.36, 0.83)
    c.text(0.03, 0.93, 'The walk-away floor keeps a bad day small.', 11, fill=DARK, anchor='lm')
    c.d.line([(0.03 * c.w, 0.96 * c.h), (0.97 * c.w, 0.96 * c.h)], fill=SAGE, width=c.lw(5))
    owl(c, 0.9, 0.96, role='professor', pose='point')


LOCKER_INFO = {
    'conservative': ('Careful', ['slow, steady money', 'for goals years off']),
    'moderate': ('Steady', ['money for goals', 'five or more years off']),
    'aggressive': ('Bold', ['spare money you can', 'leave alone for years']),
    'none': ('None yet', ['not ready: wait', 'or skip this one']),
}
LOCKER_RULE = ('Never in any locker', 'tuition, rent, emergency money')


def set_lockers(info):
    """info: {'lockers': {name: {'label': str, 'holds': [two short lines]}}, 'rule': [title, what]} from
    art-profiles.json; anything missing keeps the module default."""
    global LOCKER_INFO, LOCKER_RULE
    LOCKER_INFO = dict(LOCKER_INFO)
    for name, entry in ((info or {}).get('lockers') or {}).items():
        if name in LOCKER_INFO and isinstance(entry, dict):
            label, holds = LOCKER_INFO[name]
            LOCKER_INFO[name] = (str(entry.get('label') or label), [str(s) for s in (entry.get('holds') or holds)][:3])
    rule = (info or {}).get('rule')
    if isinstance(rule, (list, tuple)) and len(rule) == 2:
        LOCKER_RULE = (str(rule[0]), str(rule[1]))


def lockers(c, chosen):
    """Four lockers, each saying what money belongs in it; the one this idea belongs in stands open and lit. A rule
    chip names the money that goes in none of them: tuition, rent and emergency money are never put at risk."""
    for i, (name, color) in enumerate(LOCKERS.items()):
        x0 = 0.05 + i * 0.235
        label, holds = LOCKER_INFO.get(name, (name.capitalize(), []))
        door = tuple(round(v + (255 - v) * 0.6) for v in color)
        c.d.rectangle(c.box(x0, 0.22, x0 + 0.2, 0.70), fill=door, outline=NAVY, width=c.lw(3))
        c.d.rectangle(c.box(x0, 0.22, x0 + 0.2, 0.285), fill=color, outline=NAVY, width=c.lw(2))
        if name == chosen:
            c.d.rectangle(c.box(x0 + 0.015, 0.31, x0 + 0.185, 0.685), fill=LIT, outline=NAVY, width=c.lw(2))
            for k in range(3):  # coins stacked on the shelf: the money this locker holds
                cy = 0.62 - k * 0.028
                c.d.ellipse(c.box(x0 + 0.06, cy, x0 + 0.14, cy + 0.025), fill=MUSTARD, outline=NAVY, width=c.lw(2))
        else:
            c.d.rectangle(c.box(x0 + 0.16, 0.46, x0 + 0.18, 0.50), fill=NAVY)
        for k, line in enumerate(holds[:3]):
            c.text(x0 + 0.1, 0.35 + k * 0.045, line, 10, bold=(name == chosen), fill=NAVY if name == chosen else DARK, anchor='mm', max_width=0.185)
        c.text(x0 + 0.1, 0.2525, label, 13, bold=True, fill=NAVY, anchor='mm')
    c.d.line([(0.02 * c.w, 0.975 * c.h), (0.98 * c.w, 0.975 * c.h)], fill=NAVY, width=c.lw(3))
    c.chip(0.52, 0.06, LOCKER_RULE[0], LOCKER_RULE[1], RED, width=0.44)
    c.mark('rule', 0.52, 0.06)
    if chosen in LOCKERS:
        i = list(LOCKERS).index(chosen)
        x = 0.05 + i * 0.235 + 0.1
        c.mark('locker', x, 0.55)
        c.chip(0.03, 0.06, 'This idea goes in', LOCKER_INFO.get(chosen, (chosen.capitalize(),))[0], LOCKERS[chosen], width=0.44)
        owl(c, x, 0.975, pose='point')
    else:
        c.chip(0.03, 0.06, 'This idea', 'Too risky for any locker right now', RED, width=0.44)
        owl(c, 0.5, 0.975)


def icon(c, name, x, y, r):
    """One figure as a simple object: its center is (x, y) in pixels, r its radius."""
    w = c.lw(5)
    if name == 'magnifier':
        c.d.ellipse([x - 0.9 * r, y - 0.9 * r, x + 0.5 * r, y + 0.5 * r], outline=NAVY, width=w)
        c.d.line([(x + 0.35 * r, y + 0.35 * r), (x + r, y + r)], fill=NAVY, width=w)
    elif name == 'target':
        c.d.ellipse([x - r, y - r, x + r, y + r], outline=NAVY, width=w)
        c.d.ellipse([x - 0.55 * r, y - 0.55 * r, x + 0.55 * r, y + 0.55 * r], outline=NAVY, width=w)
        c.d.ellipse([x - 0.2 * r, y - 0.2 * r, x + 0.2 * r, y + 0.2 * r], fill=MUSTARD)
    elif name == 'door':
        c.d.rectangle([x - 0.7 * r, y - r, x + 0.7 * r, y + r], outline=NAVY, width=w)
        c.d.ellipse([x + 0.25 * r, y + 0.05 * r, x + 0.45 * r, y + 0.25 * r], fill=NAVY)
    elif name == 'calendar':
        c.d.rectangle([x - r, y - 0.85 * r, x + r, y + 0.85 * r], fill=PALE, outline=NAVY, width=w)
        c.d.rectangle([x - r, y - 0.85 * r, x + r, y - 0.35 * r], fill=NAVY)
        for dx in (-0.5, 0, 0.5):
            for dy in (0.05, 0.5):
                c.d.ellipse([x + dx * r - 0.1 * r, y + dy * r - 0.1 * r, x + dx * r + 0.1 * r, y + dy * r + 0.1 * r], fill=NAVY)
    elif name == 'wave':
        c.d.line([(x + k * 0.2 * r, y + math.sin(k / 2.5 * math.pi) * 0.5 * r) for k in range(-5, 6)], fill=NAVY, width=w, joint='curve')
    elif name == 'check':
        c.d.line([(x - 0.6 * r, y), (x - 0.15 * r, y + 0.45 * r), (x + 0.7 * r, y - 0.5 * r)], fill=GREEN, width=c.lw(7), joint='curve')
    elif name == 'gap':
        for dx in (-0.8, 0.8):
            c.d.line([(x + dx * r, y - 0.8 * r), (x + dx * r, y + 0.8 * r)], fill=NAVY, width=w)
        c.d.line([(x - 0.4 * r, y), (x + 0.3 * r, y)], fill=MUSTARD, width=w)
        c.d.polygon([(x + 0.55 * r, y), (x + 0.15 * r, y - 0.25 * r), (x + 0.15 * r, y + 0.25 * r)], fill=MUSTARD)
    elif name == 'arrow':
        c.d.line([(x - 0.5 * r, y + 0.8 * r), (x - 0.5 * r, y - 0.3 * r)], fill=GREEN, width=w)
        c.d.line([(x + 0.5 * r, y - 0.8 * r), (x + 0.5 * r, y + 0.3 * r)], fill=RED, width=w)
        c.d.polygon([(x - 0.5 * r, y - r), (x - 0.85 * r, y - 0.3 * r), (x - 0.15 * r, y - 0.3 * r)], fill=GREEN)
        c.d.polygon([(x + 0.5 * r, y + r), (x + 0.85 * r, y + 0.3 * r), (x + 0.15 * r, y + 0.3 * r)], fill=RED)
    elif name == 'moon':
        c.d.ellipse([x - r, y - r, x + r, y + r], fill=MUSTARD, outline=NAVY, width=w)
        c.d.ellipse([x - 0.5 * r, y - 0.75 * r, x + 1.1 * r, y + 0.85 * r], fill=PALE)
    else:
        c.d.polygon([(x, y - r), (x + r, y), (x, y + r), (x - r, y)], fill=MUSTARD, outline=NAVY)


FIGURE_TEXT = {
    'up': 'Above both averages: the recent trend is up.',
    'down': 'Below both averages: the recent trend is down.',
    'mixed': 'Between the averages: the trend is mixed.',
    'none': 'Averages smooth out daily noise; the daily move shows how bumpy the ride is.',
    'move': 'A typical day moves about {atr}, so swings of that size are normal.',
}
def chart_color(key):
    """The colour a figure wears on the chart and on its card, from the current palette."""
    return {'price': ORANGE, 'ma50': NAVY, 'ma200': NAVY, 'atr': MUSTARD, 'trigger_price': MUSTARD, 'walk_away': RED}.get(key, NAVY)


def set_figure_text(info):
    """info: {'up'|'down'|'mixed'|'none'|'move': sentence} from art-profiles.json 'figure_text'; {atr} is the dollar move."""
    global FIGURE_TEXT
    FIGURE_TEXT = dict(FIGURE_TEXT)
    for key, text in (info or {}).items():
        if key in FIGURE_TEXT and isinstance(text, str):
            FIGURE_TEXT[key] = text


def mini_chart(c, closes, price, levels, atr, action):
    """The stock's real price path with the figures drawn where they sit: the two averages as dashed lines, today's
    price as the ball, and the typical daily move as a bracket around it. Returns {key: (fx, fy)} of what it drew so
    each card can point at the thing it measures."""
    x0, x1, y0, y1 = 0.05, 0.93, 0.10, 0.54
    path = path_for(closes, price, levels, action)
    n = len(path)
    xs = [x0 + i * 0.70 * (x1 - x0) / (n - 1) for i in range(n)]  # tonight at 70% of the width: room for labels beside it
    known = [v for v in [*path, *(levels[k] for k in ('ma50', 'ma200', 'trigger', 'floor') if levels[k])] if v]
    if atr:
        known += [price + atr, price - atr]
    lo, hi = min(known), max(known)
    pad = ((hi - lo) or abs(hi) * 0.1 or 1) * 0.1

    def fy(v):
        return y1 - (v - lo + pad) / (hi - lo + 2 * pad) * (y1 - y0)

    now_x, now_y = xs[-1], fy(price)
    c.d.rounded_rectangle(c.box(x0 - 0.01, y0 - 0.02, x1 + 0.01, y1 + 0.02), radius=0.015 * c.w, fill=PALE, outline=NAVY, width=c.lw(2))
    pts = [(x * c.w, fy(v) * c.h) for x, v in zip(xs, path)]
    c.d.polygon([(xs[0] * c.w, (y1 + 0.02) * c.h), *pts, (xs[-1] * c.w, (y1 + 0.02) * c.h)], fill=SAGE_LIGHT)
    c.d.line(pts, fill=NAVY, width=c.lw(4), joint='curve')
    seen = {}
    for key, label in (('ma50', '50-day average'), ('ma200', '200-day average')):
        if levels[key]:
            y = fy(levels[key])
            for k in range(int((x1 - x0) / 0.04)):
                xa = x0 + k * 0.04
                c.d.line([(xa * c.w, y * c.h), (min(xa + 0.022, x1) * c.w, y * c.h)], fill=NAVY, width=c.lw(2))
            c.text(x1 - 0.005, y - 0.018, label, 10, fill=DARK, anchor='rm')
            seen[key] = (x0 + 0.03, y)
    if levels['floor']:
        y = fy(levels['floor'])
        c.d.line([(x0 * c.w, y * c.h), (x1 * c.w, y * c.h)], fill=RED, width=c.lw(3))
        c.text(x1 - 0.005, y - 0.018, 'walk-away floor', 10, fill=RED, anchor='rm')
        seen['walk_away'] = (x0 + 0.03, y)
    if levels['trigger']:
        y = fy(levels['trigger'])
        for k in range(int((now_x - x0) / 0.05) + 1):
            xa = x0 + k * 0.05
            c.d.line([(xa * c.w, y * c.h), (min(xa + 0.025, now_x + 0.02) * c.w, y * c.h)], fill=MUSTARD, width=c.lw(3))
        seen['trigger_price'] = (x0 + 0.03, y)
    if atr:  # the typical daily move: a bracket one ATR above and below today's price
        top_y, bot_y = fy(price + atr), fy(price - atr)
        bx = now_x + 0.035
        c.d.rectangle([bx * c.w, top_y * c.h, (bx + 0.012) * c.w, bot_y * c.h], fill=LIT, outline=MUSTARD, width=c.lw(2))
        c.text(bx + 0.02, top_y - 0.012, 'typical daily move', 10, fill=DARK, anchor='lm')
        seen['atr'] = (bx + 0.006, top_y)
    c.d.ellipse([(now_x - 0.012) * c.w, (now_y * c.h - 0.012 * c.w), (now_x + 0.012) * c.w, (now_y * c.h + 0.012 * c.w)], fill=ORANGE, outline=NAVY, width=c.lw(2))
    seen['price'] = (now_x - 0.035, now_y - 0.04)
    return seen


def badge(c, fx, fy, number, color):
    """A small numbered disc: the same number sits on the chart and on the card that explains it."""
    r = 0.013 * c.w
    x, y = fx * c.w, fy * c.h
    c.d.ellipse([x - r, y - r, x + r, y + r], fill=color, outline=WHITE, width=c.lw(2))
    c.text(fx, fy, str(number), 11, True, fill=WHITE, anchor='mm')


def tiles(c, cards, values, closes=(), price=None, levels=None, atr=None, action=None):
    """The figures slide as a lesson in how they relate: the stock's real price path on top with the averages and
    the typical daily move drawn where they sit, then a card per figure carrying the same number as its place on the
    chart, and one plain sentence about what the averages say about the trend."""
    levels = levels or {'ma50': None, 'ma200': None, 'trigger': None, 'floor': None}
    cards = [card for card in cards if card.get('figure_key') in ICONS][:5] or [{'figure_key': 'price', 'plain_name': 'Price now'}]
    chart = mini_chart(c, closes, price, levels, atr, action) if price else {}
    side, gap, n = 0.13, 0.035, len(cards)
    top, bottom = 0.61, 0.79
    for i, card in enumerate(cards):
        x0 = 0.05 + i * (side + gap)
        key = card['figure_key']
        cx = x0 + side / 2
        c.d.rounded_rectangle(c.box(x0, top, x0 + side, bottom), radius=0.02 * c.w, fill=PALE, outline=chart_color(key), width=c.lw(3))
        icon(c, ICONS[key], cx * c.w, (top + bottom) / 2 * c.h, 0.035 * c.w)
        c.mark(key, *(chart.get(key) or (cx, (top + bottom) / 2)))
        if key in chart:  # the same number on the chart and on the card
            badge(c, *chart[key], i + 1, chart_color(key))
            badge(c, x0 + 0.012, top + 0.02, i + 1, chart_color(key))
        name = str(card.get('plain_name') or key.replace('_', ' ')).strip()
        value = values.get(key, '')
        c.text(cx, bottom + 0.04, name, 12, True, anchor='mm', max_width=side)
        if value:
            c.text(cx, bottom + 0.085, value, 13, fill=ORANGE if key == 'price' else DARK, anchor='mm', max_width=side)
    for key, position in chart.items():  # figures the cards do not show still have a place the app can point at
        if key not in c.marks:
            c.mark(key, *position)
    ma50, ma200 = levels.get('ma50'), levels.get('ma200')
    if price and ma50 and ma200:
        read = 'up' if price >= ma50 and price >= ma200 else 'down' if price < ma50 and price < ma200 else 'mixed'
    else:
        read = 'none'
    sentence = FIGURE_TEXT[read]
    if atr:
        sentence = f"{sentence} {FIGURE_TEXT['move'].replace('{atr}', money(atr))}"
    c.text(0.05, 0.955, sentence, 12, fill=DARK, anchor='lm', max_width=0.75)
    owl(c, 0.92, 0.985, height=0.2 * c.h, pose='point')


# A story panel's choices (mirrors ACTIONS and OBJECTS in the TS contract), and how an action poses the owl.
ACTIONS = ('reach', 'push', 'run', 'wait', 'point', 'turn_away')
OBJECTS = ('door_closed', 'door_open', 'box_falling', 'box_grounded', 'knife', 'flag', 'clock', 'target', 'wall', 'ladder', 'wave',
           'stoplight_red', 'stoplight_green', 'bus')
PANEL_POSE = {'reach': 'lean', 'push': 'lean', 'run': 'run', 'wait': 'stand', 'point': 'point', 'turn_away': 'stand'}
GROUND = 0.68  # the speech bubble covers the bottom, so the ground sits high


def story_object(c, name, fx, ground, r=0.07, action=None, who='professor'):
    """The one object of a story panel, drawn beside the owl on the ground — large enough to read, with the state
    of the story painted on it: what is falling casts a shadow, what has landed is dented, a stoplight shows which
    lamp is lit, an open door spills light. The engine draws nothing; these marks ARE the content."""
    x, s, gy = fx * c.w, r * c.w, ground * c.h
    if name == 'door_closed':
        c.d.rectangle([x - 0.5 * s, gy - 1.7 * s, x + 0.5 * s, gy], fill=PALE, outline=NAVY, width=c.lw(4))
        c.d.ellipse([x + 0.2 * s, gy - 0.9 * s, x + 0.34 * s, gy - 0.7 * s], fill=NAVY)
    elif name == 'door_open':
        c.d.line([(x - 0.5 * s, gy - 1.7 * s), (x - 0.5 * s, gy)], fill=NAVY, width=c.lw(4))
        c.d.polygon([(x - 0.5 * s, gy - 1.7 * s), (x + 1.3 * s, gy - 2.9 * s), (x + 2.3 * s, gy - 0.8 * s), (x + 0.7 * s, gy)], fill=LIT, outline=NAVY)
    elif name == 'knife':  # the falling knife: a blade tumbling point-down, its own shadow far below
        c.d.ellipse([x - 0.5 * s, gy + 0.08 * s, x + 0.6 * s, gy + 0.3 * s], fill=(168, 178, 168))
        c.d.polygon([(x - 0.12 * s, gy - 2.0 * s), (x + 0.5 * s, gy - 2.55 * s), (x + 0.75 * s, gy - 2.15 * s), (x + 0.25 * s, gy - 1.65 * s)], fill=(196, 198, 202), outline=NAVY, width=c.lw(4))
        c.d.line([(x - 0.02 * s, gy - 1.95 * s), (x + 0.6 * s, gy - 2.42 * s)], fill=WHITE, width=c.lw(2))
        c.d.polygon([(x - 0.12 * s, gy - 2.0 * s), (x - 0.55 * s, gy - 1.5 * s), (x + 0.25 * s, gy - 1.65 * s)], fill=(150, 110, 60), outline=NAVY, width=c.lw(4))
        for i in range(3):
            c.d.line([(x + i * 0.25 * s, gy - 2.9 * s - i * 0.18 * s), (x + i * 0.25 * s, gy - 3.5 * s - i * 0.18 * s)], fill=GREY, width=c.lw(3))
    elif name == 'box_falling':
        c.d.ellipse([x - 0.9 * s, gy + 0.08 * s, x + 1.0 * s, gy + 0.3 * s], fill=(168, 178, 168))  # where it will land, a gap of air above it
        c.d.polygon([(x - 0.9 * s, gy - 2.6 * s), (x + 0.7 * s, gy - 2.3 * s), (x + 1.0 * s, gy - 1.3 * s), (x - 0.6 * s, gy - 1.6 * s)], fill=(186, 168, 112), outline=NAVY, width=c.lw(4))
        for i in range(3):  # speed streaks: it is moving, fast
            c.d.line([(x - 0.2 * s + i * 0.3 * s, gy - 2.9 * s - i * 0.2 * s), (x - 0.2 * s + i * 0.3 * s, gy - 3.5 * s - i * 0.2 * s)], fill=GREY, width=c.lw(3))
    elif name == 'box_grounded':
        c.d.rectangle([x - 0.8 * s, gy - 1.5 * s, x + 0.8 * s, gy], fill=(186, 168, 112), outline=NAVY, width=c.lw(4))
        c.d.line([(x - 0.8 * s, gy - 1.1 * s), (x + 0.8 * s, gy - 1.1 * s)], fill=NAVY, width=c.lw(2))
        for dx, dy in ((-0.7, -1.6), (0.1, -1.8), (0.7, -1.5)):  # the impact, still ringing
            c.d.line([(x + dx * s, gy + dy * s), (x + (dx + 0.35) * s, gy + (dy - 0.4) * s)], fill=ORANGE, width=c.lw(4))
    elif name == 'flag':
        c.d.line([(x, gy), (x, gy - 3 * s)], fill=NAVY, width=c.lw(5))
        c.d.polygon([(x, gy - 3 * s), (x + 1.4 * s, gy - 2.6 * s), (x, gy - 2.2 * s)], fill=MUSTARD, outline=NAVY)
    elif name == 'clock':
        c.d.ellipse([x - s, gy - 2 * s, x + s, gy], fill=WHITE, outline=NAVY, width=c.lw(4))
        c.d.line([(x, gy - s), (x, gy - 1.6 * s)], fill=NAVY, width=c.lw(3))
        c.d.line([(x, gy - s), (x + 0.55 * s, gy - 0.8 * s)], fill=NAVY, width=c.lw(3))
    elif name == 'target':
        for k, color in ((1.0, WHITE), (0.6, RED), (0.22, MUSTARD)):
            rr = s * k
            c.d.ellipse([x - rr, gy - rr * 2, x + rr, gy], fill=color, outline=NAVY, width=c.lw(3))
    elif name == 'wall':
        c.d.rectangle([x - 1.1 * s, gy - 1.5 * s, x + 1.1 * s, gy], fill=SAGE_LIGHT, outline=NAVY, width=c.lw(4))
        for yy in (-1.1, -0.5):
            c.d.line([(x - 1.1 * s, gy + yy * s), (x + 1.1 * s, gy + yy * s)], fill=NAVY, width=c.lw(2))
    elif name == 'ladder':
        c.d.line([(x - 0.5 * s, gy), (x - 0.1 * s, gy - 3 * s)], fill=NAVY, width=c.lw(4))
        c.d.line([(x + 0.9 * s, gy), (x + 0.5 * s, gy - 3 * s)], fill=NAVY, width=c.lw(4))
        for i in range(4):
            y = gy - (i + 0.6) * 0.75 * s
            c.d.line([(x - 0.48 * s + i * 0.04 * s, y), (x + 0.88 * s - i * 0.04 * s, y)], fill=NAVY, width=c.lw(3))
    elif name == 'wave':
        for i in range(3):
            off = i * 0.9 * s
            c.d.arc([x - 1.6 * s + off, gy - 1.4 * s, x + 0.4 * s + off, gy - 0.5 * s], 200, 340, fill=NAVY, width=c.lw(5))
    elif name.startswith('stoplight'):
        c.d.line([(x, gy), (x, gy - 3 * s)], fill=NAVY, width=c.lw(5))
        c.d.rounded_rectangle([x - 0.45 * s, gy - 4 * s, x + 0.45 * s, gy - 2 * s], radius=0.25 * s, fill=PALE, outline=NAVY, width=c.lw(3))
        for i, color in enumerate((RED, (214, 158, 46), GREEN)):
            lit = (name == 'stoplight_red' and i == 0) or (name == 'stoplight_green' and i == 2)
            yy = gy - 3.65 * s + i * 0.65 * s
            c.d.ellipse([x - 0.28 * s, yy - 0.28 * s, x + 0.28 * s, yy + 0.28 * s], fill=color if lit else SAGE_LIGHT, outline=NAVY, width=c.lw(2))
        if action == 'run' and name == 'stoplight_red':  # the mistake in the act: skid marks under the owl
            for dx in (0.0, 0.35):
                c.d.arc([x - 3.2 * s + dx * s, gy - 0.8 * s, x - 1.4 * s + dx * s, gy], 20, 160, fill=GREY, width=c.lw(4))
    elif name == 'bus':
        c.d.rounded_rectangle([x - 1.4 * s, gy - 1.7 * s, x + 1.4 * s, gy - 0.25 * s], radius=0.3 * s, fill=MUSTARD, outline=NAVY, width=c.lw(4))
        for dx in (-0.9, -0.2, 0.5):
            c.d.rectangle([x + dx * s, gy - 1.35 * s, x + (dx + 0.6) * s, gy - 0.85 * s], fill=PALE, outline=NAVY, width=c.lw(2))
        for dx in (-0.8, 0.8):
            c.d.ellipse([x + dx * s - 0.28 * s, gy - 0.35 * s, x + dx * s + 0.28 * s, gy + 0.2 * s], fill=DARK, outline=NAVY, width=c.lw(2))
        c.d.rectangle([x + 0.5 * s, gy - 1.35 * s, x + 0.62 * s, gy - 0.85 * s], fill=GREEN, outline=NAVY, width=c.lw(1))  # the open door of the bus
    c.mark('object', fx, (gy - 1.2 * s) / c.h)


def sketch_story(panel, size, facts=None):
    """One comic panel for the storybook, composed by code from the model's choice: ONE owl, its action's pose and
    ONE object on a plain ground. (picture, marks), or None when the panel has no action and object to compose from.
    `facts` holds the proof figure's real value as {key: words}, drawn beside what the professor points at."""
    who, action, name = panel.get('who'), panel.get('action'), panel.get('object')
    if who not in ('ivy', 'cal', 'professor') or action not in ACTIONS or name not in OBJECTS:
        return None
    pose = PANEL_POSE[action]
    c = Canvas(size)
    gy, s = GROUND * c.h, 0.07 * c.w
    c.d.rectangle([0.02 * c.w, gy, 0.98 * c.w, min(0.78 * c.h, gy + 0.1 * c.h)], fill=SAGE_LIGHT)  # a ground band, not a hairline
    c.d.line([(0.03 * c.w, gy), (0.97 * c.w, gy)], fill=SAGE, width=c.lw(6))
    owl_x, object_x = 0.25, 0.66
    owl(c, owl_x, GROUND, role=who, height=0.3 * c.h, pose=pose)
    # the relation between the two: how the owl's act touches what it acts on
    if action in ('reach', 'point'):
        c.d.line([((owl_x + 0.03) * c.w, gy - (2.1 * s if action == 'reach' else 2.8 * s)), ((object_x - 0.05) * c.w, gy - 1.2 * s)], fill=NAVY, width=c.lw(3))
        if action == 'point':  # the eye is drawn to what the lesson names
            c.d.ellipse([((object_x - 0.08) * c.w), gy - 3.4 * s, (object_x + 0.12) * c.w, gy + 0.3 * s], outline=MUSTARD, width=c.lw(3))
    elif action == 'push':
        for i in range(3):  # the shove, and its streaks
            c.d.line([((owl_x + 0.12 + i * 0.06) * c.w, gy - (0.8 + i * 0.4) * s), ((owl_x + 0.3 + i * 0.06) * c.w, gy - (0.8 + i * 0.4) * s)], fill=GREY, width=c.lw(3))
    elif action == 'run':
        for i in range(3):  # dust behind the runner
            c.d.ellipse([((owl_x - 0.06 - i * 0.03) * c.w, gy - (0.25 + i * 0.12) * s), ((owl_x + 0.02 - i * 0.03) * c.w, gy - (0.05 + i * 0.12) * s)], fill=GREY)
    elif action == 'wait':
        for i in range(3):  # time passing, in ticks
            c.d.line([((owl_x - 0.05 - i * 0.05) * c.w, gy - 0.3 * s - i * 0.2 * s), ((owl_x - 0.05 - i * 0.05) * c.w, gy - 0.1 * s - i * 0.2 * s)], fill=GREY, width=c.lw(3))
    elif action == 'turn_away':  # the owl no longer faces it: a small leaving-arc, and the object is behind the owl
        c.d.arc([(owl_x + 0.06) * c.w, gy - 3.4 * s, (owl_x + 0.16) * c.w, gy - 2.4 * s], 240, 20, fill=GREY, width=c.lw(4))
    story_object(c, name, object_x, GROUND, action=action, who=who)
    proof = (facts or {}).get(str(panel.get('proof') or ''))
    if proof:  # the panel's lesson, in the very picture: the figure that settles the point
        c.chip(object_x - 0.31, GROUND - 0.26, None, proof, NAVY, width=0.24)
        c.mark('proof', object_x - 0.19, GROUND - 0.26)
    c.mark('ground', 0.5, GROUND)
    return c.finish()


TREND_TEXT = {
    'forecast': {
        'sunny': 'the signals agree and point up',
        'partly_cloudy': 'the signals mostly agree, with one doubt',
        'cloudy': 'mixed signals, no clear direction',
        'stormy': 'the signals clash; expect a bumpy ride',
        'foggy': 'too little evidence to call it',
    },
    'legend': {'buy': 'bought', 'watch': 'waiting for a signal', 'exit': 'exit', 'hold': 'held'},
    'heading': 'The call each night:',
    'notes': 'What the notes say:',
}


def set_trend_text(info):
    """info: {'forecast': {weather: meaning}, 'legend': {kind: word}, 'heading': str, 'notes': str} from art-profiles.json 'trend_text'."""
    global TREND_TEXT
    TREND_TEXT = {k: (dict(v) if isinstance(v, dict) else v) for k, v in TREND_TEXT.items()}
    for key, value in (info or {}).items():
        if key in ('forecast', 'legend') and isinstance(value, dict):
            TREND_TEXT[key].update({k: str(v) for k, v in value.items() if k in TREND_TEXT[key]})
        elif key in ('heading', 'notes') and isinstance(value, str):
            TREND_TEXT[key] = value


def night_kind(label, action):
    """What a night's call was, in four kinds: bought, waiting for a signal, exit, or held."""
    s = str(label or '').lower()
    if action == 'exit' or s.startswith(('exit', 'sell', 'short')):
        return 'exit'
    if action == 'enter_now' or s.startswith('buy now'):
        return 'buy'
    if 'trigger' in s or 'wait' in s:
        return 'watch'
    return 'hold'


def night_color(kind):
    return {'buy': GREEN, 'watch': MUSTARD, 'exit': RED}.get(kind, GREY)


def trend_marks(c, geom, row, closes):
    """One dot on the real price path for each earlier night the ledger holds, coloured by that night's call.
    Returns ({kind: count} including tonight's call, number of dots drawn); nothing is drawn when the closes carry
    no dates or the path is not made of real closes."""
    seen = {night_kind(row.get('label'), row.get('action_now')): 1}
    dates = list(row.get('close_dates') or [])
    window = dates[-60:] if len(dates) == len(closes) else []
    if not (geom and geom['real'] and window):
        return seen, 0
    drawn = 0
    for night in row.get('nights') or []:
        d = night.get('date')
        if d not in window:
            continue
        i = window.index(d)
        x, y = geom['xs'][i] * c.w, geom['fy'](geom['path'][i]) * c.h
        kind = night_kind(night.get('label'), night.get('action_now'))
        r = 0.0065 * c.w
        c.d.ellipse([x - r, y - r, x + r, y + r], fill=night_color(kind), outline=NAVY, width=c.lw(1.5))
        seen[kind] = seen.get(kind, 0) + 1
        drawn += 1
    return seen, drawn


def trend_caption(c, spec, seen, had_nights):
    """A caption panel under the ground: the legend of the dots, then the model's own notes in short lines."""
    callouts = [str(item.get('caption') or '').strip() for item in (spec.get('callouts') or []) if isinstance(item, dict)][:2]
    legend = [k for k in ('buy', 'watch', 'exit', 'hold') if had_nights and k in seen]
    if not callouts and not legend:
        return
    top = 0.862
    c.d.rounded_rectangle(c.box(0.01, top, PANEL - 0.015, 0.985), radius=0.012 * c.w, fill=PALE, outline=NAVY, width=c.lw(2))
    y = top + 0.028
    if legend:
        heading = TREND_TEXT['heading']
        x = 0.025
        c.text(x, y, heading, 11, True, anchor='lm')
        x += c.d.textlength(heading, font=c.font(11, True)) / c.w + 0.015
        for kind in legend:
            r = 0.008 * c.w
            c.d.ellipse([x * c.w - r, y * c.h - r, x * c.w + r, y * c.h + r], fill=night_color(kind), outline=NAVY, width=c.lw(1.5))
            word = TREND_TEXT['legend'][kind]
            c.text(x + 0.012, y, word, 11, fill=DARK, anchor='lm')
            x += 0.012 + c.d.textlength(word, font=c.font(11)) / c.w + 0.02
        y += 0.036
    elif callouts:
        c.text(0.025, y, TREND_TEXT['notes'], 11, True, anchor='lm')
        y += 0.036
    for caption in callouts:
        c.text(0.025, y, f'• {caption}', 11, fill=NAVY, anchor='lm', max_width=0.72)
        y += 0.036


def sketch_slide(section, spec, row, closes, size):
    """(picture, marks) for one slide, or None when the call has no price to place."""
    price = number(row.get('price'))
    if not price:
        return None
    c = Canvas(size)
    levels = {
        'ma50': number(row.get('ma50')), 'ma200': number(row.get('ma200')),
        'trigger': number(row.get('trigger_price')) if row.get('action_now') == 'wait_for_trigger' else None,
        'floor': number(row.get('walk_away')),
    }
    stated = str(row.get('trigger_type') or '').lower() or None
    kind = trigger_kind(levels['trigger'], price, stated)
    if section == 'summary':
        workflow(c, row, price, levels['trigger'], kind, levels['floor'], closes)
    elif section in ('timing', 'trend'):
        forecast = spec.get('forecast') if section == 'trend' else None
        geom = terrain(c, closes, price, levels, row.get('action_now'), stated, top=0.36 if section == 'trend' else 0.16, forecast=forecast, with_owl=(section != 'trend'))
        if forecast:
            name = str(forecast)
            meaning = TREND_TEXT['forecast'].get(name, '')
            color = {'sunny': GREEN, 'partly_cloudy': MUSTARD, 'cloudy': GREY, 'stormy': RED, 'foggy': SAGE}.get(name, GREY)
            c.chip(0.40, 0.05, f'Outlook: {name.replace("_", " ")}', meaning or name.replace('_', ' '), color, width=0.36)
            c.mark('outlook', 0.46, 0.05)
            seen, drawn = trend_marks(c, geom, row, closes)
            trend_caption(c, spec, seen, had_nights=drawn > 0)
    elif section == 'buy_low':
        stairs(c, spec.get('verdict'), levels['floor'], price, levels['trigger'])
    elif section == 'risk':
        gauge(c, spec.get('score'), spec.get('level'), price=price, floor=levels['floor'])
    elif section == 'portfolio':
        lockers(c, spec.get('locker'))
    elif section == 'figures':
        cards = spec.get('cards') or []
        values = {card['figure_key']: figure_value(card['figure_key'], row, price, levels['trigger'], levels['floor']) for card in cards}
        tiles(c, cards, values, closes, price, levels, number(row.get('atr')), row.get('action_now'))
    else:
        return None
    return c.finish()
