"""世界地图据点图标（程序化原创绘制，128×128，透明背景）。
用法: python3 tools/world_art.py public/assets/world
"""
import cairocffi as cairo, math, sys, os, random
sys.path.insert(0, os.path.dirname(__file__))
from ui_icons import rgb, darker, lighter, shade, shadow, highlight, rrect

OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/assets/world'
os.makedirs(OUT, exist_ok=True)
S = 128


def new():
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S)
    c = cairo.Context(s); c.set_line_join(cairo.LINE_JOIN_ROUND); c.set_line_cap(cairo.LINE_CAP_ROUND)
    return s, c


def poly(pts):
    def f(c):
        c.move_to(*pts[0]); [c.line_to(*p) for p in pts[1:]]; c.close_path()
    return f


def circle(x, y, r):
    return lambda c: c.arc(x, y, r, 0, 2 * math.pi)


def ellipse(x, y, rx, ry):
    def f(c):
        c.save(); c.translate(x, y); c.scale(rx, ry); c.arc(0, 0, 1, 0, 2 * math.pi); c.restore()
    return f


def rect(x, y, w, h, r=4):
    return lambda c: rrect(c, x, y, w, h, r)


def ground(c, col='#7fae4a'):
    shadow(c, 64, 108, 50, 12)
    shade(c, ellipse(64, 100, 48, 14), rgb(col), lw=4)


def tree(c, x, y, k=1.0, col='#4f9a3a'):
    shade(c, rect(x - 4 * k, y - 10 * k, 8 * k, 16 * k, 2), rgb('#7a4a24'), lw=3)
    shade(c, circle(x, y - 22 * k, 15 * k), rgb(col), lw=4)
    highlight(c, x - 5 * k, y - 28 * k, 5 * k, 3.5 * k, 0.35)


def rocks(c, col, specks=None, seed=1):
    random.seed(seed)
    for (x, y, r) in [(44, 88, 20), (78, 90, 18), (62, 70, 22)]:
        shade(c, poly([(x - r, y + r * 0.5), (x - r * 0.7, y - r * 0.6), (x, y - r), (x + r * 0.8, y - r * 0.5), (x + r, y + r * 0.5)]), rgb(col), lw=4)
        highlight(c, x - r * 0.3, y - r * 0.45, r * 0.35, r * 0.18, 0.3)
        if specks:
            for _ in range(3):
                shade(c, circle(x + random.uniform(-r * 0.5, r * 0.5), y + random.uniform(-r * 0.4, r * 0.2), random.uniform(3, 5)), rgb(specks), lw=2)


def res_wood():
    s, c = new(); ground(c)
    tree(c, 34, 74, 1.0); tree(c, 92, 72, 1.1, '#3f8a34')
    for i, (y, x0) in enumerate([(96, 42), (96, 64), (84, 53)]):
        shade(c, rect(x0 - 12, y - 8, 30, 14, 7), rgb('#a8743e'), lw=3)
        shade(c, circle(x0 + 16, y - 1, 6.5), rgb('#e8c890'), lw=3)
    return s


def res_food():
    s, c = new(); ground(c, '#c8b45a')
    for i in range(7):
        x = 28 + i * 12; y = 96 - (i % 2) * 6
        c.move_to(x, y); c.curve_to(x - 2, y - 20, x + 3, y - 30, x + 1, y - 44)
        c.set_source_rgb(*rgb('#8a7a2a')); c.set_line_width(3); c.stroke()
        shade(c, ellipse(x + 1, y - 46, 5, 11), rgb('#e8c040'), lw=2.5)
    shade(c, rect(78, 58, 22, 34, 4), rgb('#c2433a'), lw=3)
    shade(c, poly([(74, 60), (89, 44), (104, 60)]), rgb('#8a3a2a'), lw=3)
    return s


def res_stone():
    s, c = new(); ground(c, '#9aaa6a'); rocks(c, '#a7abb5'); return s


def res_iron():
    s, c = new(); ground(c, '#8a8a6a'); rocks(c, '#5a5f6a', '#c87a3a', 3)
    shade(c, rect(84, 50, 6, 46, 2), rgb('#7a4a24'), lw=3)
    shade(c, poly([(74, 54), (100, 48), (96, 56)]), rgb('#9aa3ad'), lw=3)
    return s


def res_gold():
    s, c = new(); ground(c, '#b8a05a'); rocks(c, '#8a7a6a', '#ffd84a', 5)
    shade(c, circle(96, 92, 8), rgb('#ffd84a'), lw=3); shade(c, circle(84, 98, 6), rgb('#ffd84a'), lw=3)
    return s


def tent(c, col, flag):
    shade(c, poly([(26, 96), (64, 36), (102, 96)]), rgb(col), lw=4)
    shade(c, poly([(54, 96), (64, 64), (74, 96)]), rgb('#2a1a10'), lw=3)
    c.move_to(64, 36); c.line_to(64, 14); c.set_source_rgb(*rgb('#5a3a1c')); c.set_line_width(4); c.stroke()
    shade(c, poly([(64, 14), (86, 20), (64, 28)]), rgb(flag), lw=3)


def monster():
    s, c = new(); ground(c, '#7a9a4a')
    tent(c, '#8a6a3a', '#6fae3a')
    # 骷髅木桩
    shade(c, rect(96, 66, 6, 32, 2), rgb('#5a3a1c'), lw=3)
    shade(c, circle(99, 62, 8), rgb('#f2ead0'), lw=3)
    for dx in (-3, 3): shade(c, circle(99 + dx, 61, 1.8), (0.1, 0.06, 0.03), lw=1)
    return s


def rebel():
    s, c = new(); ground(c, '#8a8a5a')
    for i in range(7):
        x = 24 + i * 13
        shade(c, poly([(x, 100), (x, 62), (x + 5, 54), (x + 10, 62), (x + 10, 100)]), rgb('#a8743e'), lw=3)
    shade(c, rect(52, 72, 24, 28, 3), rgb('#3a2a1a'), lw=3)
    c.move_to(64, 54); c.line_to(64, 18); c.set_source_rgb(*rgb('#5a3a1c')); c.set_line_width(4); c.stroke()
    shade(c, poly([(64, 18), (92, 24), (86, 32), (92, 40), (64, 40)]), rgb('#a8262a'), lw=3)
    shade(c, poly([(72, 26), (78, 32), (72, 36)]), rgb('#1a1a1a'), lw=1.5)
    return s


def elite():
    s, c = new(); ground(c, '#6a6a5a')
    shade(c, rect(36, 70, 56, 30, 4), rgb('#7a7f8a'), lw=4)
    shade(c, poly([(42, 70), (42, 38), (50, 26), (78, 26), (86, 38), (86, 70)]), rgb('#3a3d48'), lw=4)
    shade(c, rect(48, 44, 32, 7, 2), (0.08, 0.08, 0.1), lw=2)
    for dx in (-8, 8): shade(c, circle(64 + dx, 47, 2.6), rgb('#ff4a3a'), lw=1)
    shade(c, poly([(64, 26), (60, 8), (68, 8)]), rgb('#a8262a'), lw=3)
    return s


def boss():
    s, c = new(); ground(c, '#7a4a3a')
    shade(c, rect(22, 56, 84, 44, 3), rgb('#4a3a44'), lw=4)
    for x in (22, 50, 78):
        shade(c, rect(x, 44, 28, 14, 2), rgb('#5a4a54'), lw=3)
    shade(c, poly([(40, 44), (64, 12), (88, 44)]), rgb('#2a1a2a'), lw=4)
    shade(c, circle(64, 76, 13), rgb('#f2ead0'), lw=3)
    for dx in (-5, 5): shade(c, circle(64 + dx, 74, 3), (0.12, 0.04, 0.04), lw=1)
    shade(c, rect(58, 82, 12, 6, 2), rgb('#f2ead0'), lw=2)
    for x in (30, 98): shade(c, poly([(x - 6, 56), (x, 40), (x + 6, 56)]), rgb('#ff7a2a'), lw=2)
    return s


def ruins():
    s, c = new(); ground(c, '#a8a07a')
    for (x, h, br) in [(36, 50, True), (62, 64, False), (88, 40, True)]:
        top = 96 - h
        shade(c, rect(x - 8, top, 16, h, 2), rgb('#d8d0b8'), lw=3)
        if br: shade(c, poly([(x - 10, top), (x - 2, top - 8), (x + 4, top - 2), (x + 10, top - 6), (x + 10, top + 2), (x - 10, top + 2)]), rgb('#d8d0b8'), lw=3)
        else: shade(c, rect(x - 12, top - 6, 24, 8, 2), rgb('#c8c0a8'), lw=3)
    shade(c, rect(66, 92, 36, 8, 2), rgb('#b8b098'), lw=2)
    return s


def spring():
    s, c = new(); ground(c, '#6a9a4a')
    shade(c, ellipse(64, 88, 36, 13), rgb('#6ad0ff'), lw=4)
    highlight(c, 54, 84, 12, 4, 0.6)
    for (x, y) in [(40, 52), (84, 46), (62, 34)]:
        g = cairo.RadialGradient(x, y, 0, x, y, 10); g.add_color_stop_rgba(0, 1, 1, 0.8, 1); g.add_color_stop_rgba(1, 0.6, 1, 0.8, 0)
        c.set_source(g); c.arc(x, y, 10, 0, 2 * math.pi); c.fill()
    tree(c, 24, 84, 0.8, '#3f8a64'); tree(c, 104, 82, 0.85, '#3f8a64')
    return s


def bones():
    s, c = new(); ground(c, '#a86a4a')
    shade(c, ellipse(64, 94, 36, 10), rgb('#5a3a2a'), lw=3)
    for i in range(5):
        a = math.pi * (0.15 + 0.17 * i)
        x0, y0 = 64 + math.cos(a) * 10, 92
        c.move_to(x0, y0); c.curve_to(64 + math.cos(a) * 30, 70, 64 + math.cos(a) * 34, 50, 64 + math.cos(a) * 24, 36)
        c.set_source_rgb(*rgb('#4a3a2a')); c.set_line_width(9); c.stroke_preserve()
        c.set_source_rgb(*rgb('#f2ead0')); c.set_line_width(5.5); c.stroke()
    shade(c, ellipse(30, 80, 14, 9), rgb('#f2ead0'), lw=3)
    return s


def home():
    s, c = new(); ground(c, '#8fbf5d')
    shade(c, rect(28, 54, 72, 46, 3), rgb('#c8ccd4'), lw=4)
    for x in (24, 86):
        shade(c, rect(x, 38, 18, 62, 2), rgb('#b8bcc6'), lw=3)
        shade(c, poly([(x - 3, 40), (x + 9, 18), (x + 21, 40)]), rgb('#3e6fb0'), lw=3)
    shade(c, rect(52, 74, 24, 26, 10), rgb('#5a3a1c'), lw=3)
    c.move_to(64, 54); c.line_to(64, 26); c.set_source_rgb(*rgb('#5a3a1c')); c.set_line_width(3); c.stroke()
    shade(c, poly([(64, 26), (84, 31), (64, 36)]), rgb('#c2433a'), lw=2.5)
    return s


ICONS = {'res_wood': res_wood, 'res_food': res_food, 'res_stone': res_stone, 'res_iron': res_iron, 'res_gold': res_gold,
         'monster': monster, 'rebel': rebel, 'elite': elite, 'boss': boss, 'ruins': ruins, 'spring': spring, 'bones': bones, 'home': home}
for k, f in ICONS.items():
    f().write_to_png(os.path.join(OUT, f'{k}.png'))
print('world icons', len(ICONS))
