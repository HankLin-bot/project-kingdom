"""程序化绘制 UI 图标（统一风格：左上光源、加深描边、卡通高光）。
用法: python3 ui_icons.py <输出目录>
"""
import cairocffi as cairo, math, sys, os

OUT = sys.argv[1] if __name__ == '__main__' else None
if OUT: os.makedirs(OUT, exist_ok=True)
S = 128


def rgb(h):
    h = h.lstrip('#'); return tuple(int(h[i:i+2], 16) / 255 for i in (0, 2, 4))


def darker(c, k=0.55):
    return tuple(x * k for x in c)


def lighter(c, k=0.45):
    return tuple(x + (1 - x) * k for x in c)


def new():
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S)
    c = cairo.Context(s)
    c.set_line_join(cairo.LINE_JOIN_ROUND); c.set_line_cap(cairo.LINE_CAP_ROUND)
    return s, c


def shade(c, path_fn, color, lw=6, grad=True):
    """填充 + 竖向渐变 + 深色描边"""
    path_fn(c)
    x1, y1, x2, y2 = c.fill_extents()
    if grad:
        g = cairo.LinearGradient(x1, y1, x2 * 0.3 + x1 * 0.7, y2)
        g.add_color_stop_rgb(0, *lighter(color, 0.35)); g.add_color_stop_rgb(1, *darker(color, 0.85))
        c.set_source(g)
    else:
        c.set_source_rgb(*color)
    c.fill_preserve()
    c.set_source_rgb(*darker(color, 0.45)); c.set_line_width(lw); c.stroke()


def shadow(c, cx=64, cy=112, rx=40, ry=9):
    c.save(); c.translate(cx, cy); c.scale(rx, ry); c.arc(0, 0, 1, 0, 2 * math.pi); c.restore()
    c.set_source_rgba(0, 0, 0, 0.25); c.fill()


def highlight(c, x, y, w, h, a=0.45):
    c.save(); c.translate(x, y); c.scale(w, h); c.arc(0, 0, 1, 0, 2 * math.pi); c.restore()
    c.set_source_rgba(1, 1, 1, a); c.fill()


def rrect(c, x, y, w, h, r):
    c.new_sub_path()
    c.arc(x + w - r, y + r, r, -math.pi / 2, 0); c.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    c.arc(x + r, y + h - r, r, math.pi / 2, math.pi); c.arc(x + r, y + r, r, math.pi, 1.5 * math.pi)
    c.close_path()


def save(s, name):
    s.write_to_png(os.path.join(OUT, name + '.png'))

# ---------------- 资源图标 ----------------

def wood():
    s, c = new(); shadow(c)
    for (x, y, ang) in [(64, 84, -0.35), (64, 62, 0.3)]:
        c.save(); c.translate(x, y); c.rotate(ang)
        shade(c, lambda c: rrect(c, -46, -15, 92, 30, 13), rgb('#a8703a'))
        shade(c, lambda c: (c.save(), c.translate(40, 0), c.scale(11, 15), c.arc(0, 0, 1, 0, 2 * math.pi), c.restore()), rgb('#e3b877'), 4, False)
        c.set_source_rgb(*rgb('#a8703a')); c.set_line_width(2.5)
        c.save(); c.translate(40, 0); c.scale(5, 7); c.arc(0, 0, 1, 0, 2 * math.pi); c.restore(); c.stroke()
        c.set_source_rgba(0, 0, 0, 0.18); c.set_line_width(3)
        c.move_to(-34, -4); c.line_to(16, -4); c.stroke(); c.move_to(-24, 5); c.line_to(22, 5); c.stroke()
        c.restore()
    save(s, 'res_wood')


def food():
    s, c = new(); shadow(c)
    # 麦穗
    for dx, ang in [(-14, -0.35), (14, 0.35), (0, 0)]:
        c.save(); c.translate(64 + dx, 108); c.rotate(ang)
        c.set_source_rgb(*rgb('#8a6a1e')); c.set_line_width(5); c.move_to(0, 0); c.line_to(0, -46); c.stroke()
        for i in range(4):
            for side in (-1, 1):
                def grain(c, i=i, side=side):
                    c.save(); c.translate(side * 8, -48 - i * 11); c.rotate(side * 0.5); c.scale(8, 12); c.arc(0, 0, 1, 0, 2 * math.pi); c.restore()
                shade(c, grain, rgb('#f0c445'), 3)
        shade(c, lambda c: (c.save(), c.translate(0, -94), c.scale(6, 11), c.arc(0, 0, 1, 0, 2 * math.pi), c.restore()), rgb('#f0c445'), 3)
        c.restore()
    shade(c, lambda c: rrect(c, 44, 82, 40, 12, 5), rgb('#c0392b'), 4)
    save(s, 'res_food')


def stone():
    s, c = new(); shadow(c)
    def rock(c, pts):
        c.move_to(*pts[0]); [c.line_to(*p) for p in pts[1:]]; c.close_path()
    shade(c, lambda c: rock(c, [(20, 104), (26, 70), (50, 54), (78, 60), (88, 86), (80, 106)]), rgb('#9ea3af'))
    shade(c, lambda c: rock(c, [(62, 106), (70, 78), (94, 66), (114, 80), (112, 104)]), rgb('#8c919c'))
    highlight(c, 44, 66, 12, 6, 0.5); highlight(c, 92, 76, 9, 5, 0.5)
    save(s, 'res_stone')


def iron():
    s, c = new(); shadow(c)
    def ingot(c, y):
        c.move_to(22, y + 24); c.line_to(34, y); c.line_to(94, y); c.line_to(106, y + 24); c.close_path()
    shade(c, lambda c: ingot(c, 80), rgb('#6f7f92'))
    shade(c, lambda c: ingot(c, 52), rgb('#7e90a6'))
    c.set_source_rgba(1, 1, 1, 0.45); c.set_line_width(4); c.move_to(38, 58); c.line_to(88, 58); c.stroke()
    save(s, 'res_iron')


def gold():
    s, c = new(); shadow(c)
    for (x, y) in [(46, 80), (82, 78), (64, 56)]:
        shade(c, lambda c, x=x, y=y: (c.arc(x, y, 24, 0, 2 * math.pi)), rgb('#f2c230'))
        c.set_source_rgb(*rgb('#b8860b')); c.set_line_width(3); c.arc(x, y, 15, 0, 2 * math.pi); c.stroke()
        highlight(c, x - 8, y - 9, 7, 4, 0.6)
    save(s, 'res_gold')


def gem():
    s, c = new(); shadow(c)
    col = rgb('#3fb8e0')
    def g(c):
        c.move_to(30, 50); c.line_to(46, 30); c.line_to(82, 30); c.line_to(98, 50); c.line_to(64, 104); c.close_path()
    shade(c, g, col)
    c.set_source_rgba(1, 1, 1, 0.5); c.set_line_width(3)
    for a, b in [((30, 50), (98, 50)), ((46, 30), (54, 50)), ((82, 30), (74, 50)), ((54, 50), (64, 104)), ((74, 50), (64, 104))]:
        c.move_to(*a); c.line_to(*b); c.stroke()
    c.move_to(46, 30); c.line_to(54, 50); c.line_to(36, 50); c.close_path(); c.set_source_rgba(1, 1, 1, 0.5); c.fill()
    save(s, 'res_gem')

# ---------------- 导航图标 ----------------

def nav_build():
    s, c = new(); shadow(c, cy=114)
    c.save(); c.translate(64, 64); c.rotate(-0.7)
    shade(c, lambda c: rrect(c, -7, -10, 14, 66, 6), rgb('#a8703a'))
    shade(c, lambda c: rrect(c, -30, -36, 60, 26, 7), rgb('#9aa3ad'))
    c.restore()
    save(s, 'nav_build')


def nav_hero():
    s, c = new(); shadow(c)
    # 头盔
    def helm(c):
        c.move_to(28, 96); c.curve_to(22, 40, 50, 22, 64, 22); c.curve_to(78, 22, 106, 40, 100, 96); c.close_path()
    shade(c, helm, rgb('#9ea7b3'))
    shade(c, lambda c: rrect(c, 40, 56, 48, 10, 4), rgb('#2d2d36'), 3, False)
    shade(c, lambda c: rrect(c, 60, 14, 8, 40, 3), rgb('#c0392b'), 3)
    shade(c, lambda c: (c.move_to(28, 96), c.line_to(100, 96), c.line_to(96, 106), c.line_to(32, 106), c.close_path()), rgb('#e8c66a'), 4)
    highlight(c, 46, 40, 8, 5, 0.5)
    save(s, 'nav_hero')


def nav_world():
    s, c = new(); shadow(c)
    def scroll(c):
        c.move_to(20, 34); c.line_to(48, 26); c.line_to(80, 36); c.line_to(108, 28); c.line_to(108, 96); c.line_to(80, 104); c.line_to(48, 94); c.line_to(20, 102); c.close_path()
    shade(c, scroll, rgb('#ead7a6'))
    c.set_source_rgba(0, 0, 0, 0.15); c.move_to(48, 26); c.line_to(48, 94); c.move_to(80, 36); c.line_to(80, 104); c.set_line_width(3); c.stroke()
    c.set_source_rgb(*rgb('#7fae4b')); c.arc(42, 58, 12, 0, 2 * math.pi); c.fill()
    c.set_source_rgb(*rgb('#c0392b')); c.set_line_width(5)
    c.move_to(80, 60); c.line_to(94, 74); c.move_to(94, 60); c.line_to(80, 74); c.stroke()
    c.set_source_rgb(*rgb('#8a5a2b')); c.set_line_width(3); c.set_dash([5, 5])
    c.move_to(50, 66); c.curve_to(60, 84, 70, 80, 82, 72); c.stroke(); c.set_dash([])
    save(s, 'nav_world')


def nav_tech():
    s, c = new(); shadow(c)
    # 书
    shade(c, lambda c: rrect(c, 22, 30, 84, 70, 8), rgb('#3e6fb0'))
    shade(c, lambda c: rrect(c, 30, 36, 68, 56, 4), rgb('#f2e6c4'), 3, False)
    c.set_source_rgb(*rgb('#3e6fb0')); c.set_line_width(4); c.move_to(64, 36); c.line_to(64, 92); c.stroke()
    c.set_source_rgba(0, 0, 0, 0.25); c.set_line_width(3)
    for y in (48, 58, 68, 78):
        c.move_to(36, y); c.line_to(58, y); c.move_to(70, y); c.line_to(92, y)
    c.stroke()
    # 星
    c.save(); c.translate(98, 30)
    c.move_to(0, -16)
    for i in range(1, 10):
        r = 16 if i % 2 == 0 else 7; a = -math.pi / 2 + i * math.pi / 5
        c.line_to(r * math.cos(a), r * math.sin(a))
    c.close_path(); c.set_source_rgb(*rgb('#f2c230')); c.fill_preserve(); c.set_source_rgb(*rgb('#9a6b0a')); c.set_line_width(3); c.stroke(); c.restore()
    save(s, 'nav_tech')


def nav_quest():
    s, c = new(); shadow(c)
    shade(c, lambda c: rrect(c, 30, 22, 68, 86, 6), rgb('#ead7a6'))
    for y in (22, 108):
        shade(c, lambda c, y=y: rrect(c, 22, y - 8, 84, 16, 8), rgb('#c79a5a'), 4)
    c.set_source_rgb(*rgb('#3a9a3a')); c.set_line_width(6)
    for y in (46, 70):
        c.move_to(40, y); c.line_to(46, y + 7); c.line_to(56, y - 6); c.stroke()
    c.set_source_rgba(0, 0, 0, 0.3); c.set_line_width(4)
    for y in (48, 72, 92):
        c.move_to(62, y); c.line_to(88, y)
    c.stroke()
    save(s, 'nav_quest')


def nav_city():
    s, c = new(); shadow(c)
    shade(c, lambda c: c.rectangle(34, 54, 60, 50), rgb('#9ea3af'))
    for x in (24, 84):
        shade(c, lambda c, x=x: c.rectangle(x, 40, 20, 64), rgb('#8c919c'))
        shade(c, lambda c, x=x: (c.move_to(x - 5, 42), c.line_to(x + 25, 42), c.line_to(x + 10, 16), c.close_path()), rgb('#c2433a'), 4)
    shade(c, lambda c: (c.arc(64, 90, 10, math.pi, 0), c.line_to(74, 104), c.line_to(54, 104), c.close_path()), rgb('#4a2f18'), 3, False)
    save(s, 'nav_city')


def ui_gear():
    s, c = new()
    c.translate(64, 64)
    def g(c):
        n = 8
        for i in range(n * 2):
            a = i * math.pi / n; r = 46 if i % 2 == 0 else 36
            a1, a2 = a - math.pi / n / 2, a + math.pi / n / 2
            if i == 0: c.move_to(r * math.cos(a1), r * math.sin(a1))
            else: c.line_to(r * math.cos(a1), r * math.sin(a1))
            c.line_to(r * math.cos(a2), r * math.sin(a2))
        c.close_path(); c.new_sub_path(); c.arc_negative(0, 0, 15, 2 * math.pi, 0)
    c.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
    shade(c, g, rgb('#b8bec8'))
    save(s, 'ui_gear')


def ui_gift():
    s, c = new(); shadow(c)
    shade(c, lambda c: rrect(c, 26, 56, 76, 52, 6), rgb('#c2433a'))
    shade(c, lambda c: rrect(c, 20, 42, 88, 20, 6), rgb('#d9564c'))
    shade(c, lambda c: c.rectangle(56, 42, 16, 66), rgb('#f2c230'), 3)
    for sx in (-1, 1):
        shade(c, lambda c, sx=sx: (c.save(), c.translate(64 + sx * 14, 34), c.rotate(sx * 0.5), c.scale(16, 9), c.arc(0, 0, 1, 0, 2 * math.pi), c.restore()), rgb('#f2c230'), 4)
    save(s, 'ui_gift')


def ui_people():
    s, c = new(); shadow(c)
    for (x, y, col, sc) in [(84, 40, '#3e6fb0', 0.85), (46, 46, '#c2433a', 1.0)]:
        k = sc
        shade(c, lambda c, x=x, y=y, k=k: (c.move_to(x - 30 * k, y + 64 * k), c.curve_to(x - 30 * k, y + 30 * k, x + 30 * k, y + 30 * k, x + 30 * k, y + 64 * k), c.close_path()), rgb(col))
        shade(c, lambda c, x=x, y=y, k=k: c.arc(x, y + 8 * k, 18 * k, 0, 2 * math.pi), rgb('#f2c9a0'))
        highlight(c, x - 6 * k, y, 5 * k, 3 * k, 0.6)
    save(s, 'ui_people')


def ui_queue():
    s, c = new(); shadow(c)
    shade(c, lambda c: c.arc(64, 62, 44, 0, 2 * math.pi), rgb('#ead7a6'))
    c.set_source_rgb(*rgb('#6b4220')); c.set_line_width(8)
    c.move_to(64, 62); c.line_to(64, 32); c.stroke(); c.move_to(64, 62); c.line_to(86, 74); c.stroke()
    c.arc(64, 62, 5, 0, 2 * math.pi); c.fill()
    save(s, 'ui_clock')


TIER = {1: ('#9aa3ad', '#8a5a2b'), 2: ('#cfd8e4', '#3e6fb0'), 3: ('#f2c230', '#a8262a')}


def eq_weapon(t, name):
    metal, accent = TIER[t]
    s, c = new(); shadow(c, cy=116)
    c.save(); c.translate(64, 64); c.rotate(-0.78)
    shade(c, lambda c: (c.move_to(-7, -44), c.line_to(0, -56), c.line_to(7, -44), c.line_to(7, 14), c.line_to(-7, 14), c.close_path()), rgb(metal))
    c.set_source_rgba(1, 1, 1, 0.5); c.set_line_width(2.5); c.move_to(-2, -44); c.line_to(-2, 10); c.stroke()
    shade(c, lambda c: rrect(c, -20, 12, 40, 9, 4), rgb(accent))
    shade(c, lambda c: rrect(c, -5, 21, 10, 22, 3), rgb('#5a3a1c'))
    shade(c, lambda c: c.arc(0, 47, 6, 0, 2 * math.pi), rgb(accent))
    if t == 3:
        shade(c, lambda c: c.arc(0, -18, 5, 0, 2 * math.pi), rgb('#c2433a'), 3)
    c.restore()
    save(s, name)


def eq_armor(t, name):
    metal, accent = TIER[t]
    s, c = new(); shadow(c)
    def body(c):
        c.move_to(30, 30); c.line_to(48, 22); c.curve_to(56, 34, 72, 34, 80, 22); c.line_to(98, 30)
        c.line_to(104, 58); c.line_to(90, 62); c.line_to(90, 104); c.line_to(38, 104); c.line_to(38, 62); c.line_to(24, 58); c.close_path()
    shade(c, body, rgb(metal if t > 1 else '#a8743e'))
    if t >= 2:
        c.set_source_rgba(0, 0, 0, 0.25); c.set_line_width(3)
        for y in (60, 74, 88):
            c.move_to(42, y); c.line_to(86, y); c.stroke()
    shade(c, lambda c: rrect(c, 40, 92, 48, 10, 4), rgb(accent))
    if t == 3:
        c.move_to(64, 44); c.line_to(64, 80); c.move_to(52, 56); c.line_to(76, 56)
        c.set_source_rgb(*rgb('#f2c230')); c.set_line_width(6); c.stroke()
    save(s, name)


def eq_accessory(t, name):
    metal, accent = TIER[t]
    s, c = new(); shadow(c)
    if t == 1:
        c.set_source_rgb(*rgb('#8a5a2b')); c.set_line_width(4)
        c.arc(64, 44, 26, math.pi * 1.1, math.pi * 1.9); c.stroke()
        shade(c, lambda c: (c.move_to(64, 62), c.curve_to(40, 46, 46, 30, 64, 44), c.curve_to(82, 30, 88, 46, 64, 62 + 34), c.close_path()), rgb('#4f9a32'))
    elif t == 2:
        c.set_line_width(14); c.set_source_rgb(*rgb('#3a3a44')); c.arc(64, 74, 30, 0, 2 * math.pi); c.stroke()
        c.set_line_width(10); c.set_source_rgb(*rgb(metal)); c.arc(64, 74, 30, 0, 2 * math.pi); c.stroke()
        shade(c, lambda c: (c.move_to(64, 26), c.line_to(78, 42), c.line_to(64, 58), c.line_to(50, 42), c.close_path()), rgb('#3fb8e0'))
    else:
        shade(c, lambda c: (c.move_to(24, 92), c.line_to(28, 40), c.line_to(46, 62), c.line_to(64, 30), c.line_to(82, 62), c.line_to(100, 40), c.line_to(104, 92), c.close_path()), rgb(metal))
        for x in (40, 64, 88):
            shade(c, lambda c, x=x: c.arc(x, 80, 6, 0, 2 * math.pi), rgb(accent), 3)
        shade(c, lambda c: (c.move_to(64, 36), c.line_to(70, 46), c.line_to(64, 56), c.line_to(58, 46), c.close_path()), rgb('#3fb8e0'), 3)
    save(s, name)


def equipment_icons():
    for t, n in [(1, 'iron_sword'), (2, 'steel_sword'), (3, 'dragon_blade')]: eq_weapon(t, 'eq_' + n)
    for t, n in [(1, 'leather_armor'), (2, 'chainmail'), (3, 'holy_plate')]: eq_armor(t, 'eq_' + n)
    for t, n in [(1, 'charm'), (2, 'silver_ring'), (3, 'crown_gem')]: eq_accessory(t, 'eq_' + n)


if __name__ == '__main__':
    for f in [wood, food, stone, iron, gold, gem, nav_build, nav_hero, nav_world, nav_tech, nav_quest, nav_city, ui_gear, ui_gift, ui_people, ui_queue, equipment_icons]:
        f()
    print('done', len(os.listdir(OUT)))
