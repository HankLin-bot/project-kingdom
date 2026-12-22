"""塔防美术：敌人行走帧、防御塔、塔位标记、城门。
python3 tools/battle_art.py <项目根>
输出 public/assets/enemies/*.png（横向帧条）、public/assets/towers/*.png、src/data/art/battle_manifest.json
敌人帧顺序：front_0..3（向屏幕下方走）、front_atk、back_0..3（向屏幕上方走）、back_atk；向左走时水平翻转。
"""
import json, math, os, sys
import cairocffi as cairo
sys.path.insert(0, os.path.dirname(__file__))
from isokit import Canvas, hexc, lighter, darker, edge, mix

ROOT = sys.argv[1] if len(sys.argv) > 1 else '.'
S = 1.5
OUT_E = os.path.join(ROOT, 'public/assets/enemies'); os.makedirs(OUT_E, exist_ok=True)
OUT_T = os.path.join(ROOT, 'public/assets/towers'); os.makedirs(OUT_T, exist_ok=True)
OUT_H = os.path.join(ROOT, 'public/assets/heroes'); os.makedirs(OUT_H, exist_ok=True)
OUT_S = os.path.join(ROOT, 'public/assets/soldiers'); os.makedirs(OUT_S, exist_ok=True)
manifest = {'scale': S, 'enemies': {}, 'heroes': {}, 'soldiers': {}, 'towers': {}, 'markers': {}}

# ======================= 角色 =======================

class Char:
    def __init__(self, c, k):
        self.c, self.k = c, k
        c.set_line_join(cairo.LINE_JOIN_ROUND); c.set_line_cap(cairo.LINE_CAP_ROUND)

    def fill(self, color, lw=1.6):
        c = self.c
        c.set_source_rgb(*color); c.fill_preserve()
        c.set_source_rgb(*edge(color)); c.set_line_width(lw * S); c.stroke()

    def rrect(self, x, y, w, h, r):
        c, k = self.c, self.k
        x, y, w, h, r = x * k, y * k, w * k, h * k, min(r * k, w * k / 2, h * k / 2)
        c.new_sub_path()
        c.arc(x + w - r, y + r, r, -math.pi / 2, 0); c.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
        c.arc(x + r, y + h - r, r, math.pi / 2, math.pi); c.arc(x + r, y + r, r, math.pi, 1.5 * math.pi)
        c.close_path()

    def circle(self, x, y, r):
        self.c.new_sub_path(); self.c.arc(x * self.k, y * self.k, r * self.k, 0, 2 * math.pi)

    def ellipse(self, x, y, rx, ry):
        c, k = self.c, self.k
        c.save(); c.translate(x * k, y * k); c.scale(rx * k, ry * k); c.new_sub_path(); c.arc(0, 0, 1, 0, 2 * math.pi); c.restore()

    def poly(self, pts):
        c, k = self.c, self.k
        c.move_to(pts[0][0] * k, pts[0][1] * k)
        for x, y in pts[1:]: c.line_to(x * k, y * k)
        c.close_path()

    def line(self, a, b, color, w):
        c, k = self.c, self.k
        c.move_to(a[0] * k, a[1] * k); c.line_to(b[0] * k, b[1] * k)
        c.set_source_rgb(*edge(color)); c.set_line_width((w + 2.4) * k); c.stroke()
        c.move_to(a[0] * k, a[1] * k); c.line_to(b[0] * k, b[1] * k)
        c.set_source_rgb(*color); c.set_line_width(w * k); c.stroke()


def weapon(ch, kind, hx, hy, ang, color_metal=hexc('#b8bec8')):
    """武器，握把位置 (hx,hy)，角度 ang（弧度，0 = 竖直向上）"""
    def rot(px, py):
        ca, sa = math.cos(ang), math.sin(ang)
        return (hx + px * ca - py * sa, hy + px * sa + py * ca)
    wood = hexc('#7a5228')
    if kind == 'axe':
        ch.line(rot(0, 6), rot(0, -22), wood, 2.6)
        ch.poly([rot(0, -22), rot(9, -26), rot(11, -16), rot(0, -15)]); ch.fill(color_metal)
    elif kind == 'bigaxe':
        ch.line(rot(0, 8), rot(0, -34), wood, 3.4)
        ch.poly([rot(0, -34), rot(14, -40), rot(17, -24), rot(0, -22)]); ch.fill(color_metal)
        ch.poly([rot(0, -34), rot(-12, -38), rot(-14, -25), rot(0, -24)]); ch.fill(darker(color_metal, 0.15))
    elif kind == 'dagger':
        ch.line(rot(0, 3), rot(0, -4), wood, 2.2)
        ch.poly([rot(-2, -4), rot(2, -4), rot(0, -15)]); ch.fill(color_metal)
    elif kind == 'club':
        ch.line(rot(0, 6), rot(0, -10), wood, 4)
        ch.poly([rot(-5, -10), rot(5, -10), rot(7, -28), rot(0, -32), rot(-7, -28)]); ch.fill(hexc('#8a6a42'))
    elif kind == 'sword':
        ch.line(rot(0, 4), rot(0, -2), hexc('#3a2a1a'), 2.4)
        ch.line(rot(-5, -2), rot(5, -2), hexc('#c8a040'), 2.2)
        ch.poly([rot(-2, -2), rot(2, -2), rot(1.5, -24), rot(0, -27), rot(-1.5, -24)]); ch.fill(color_metal)
    elif kind == 'greatsword':
        ch.line(rot(0, 6), rot(0, -2), hexc('#3a2a1a'), 3)
        ch.line(rot(-7, -2), rot(7, -2), hexc('#c8a040'), 2.6)
        ch.poly([rot(-3, -2), rot(3, -2), rot(2.5, -34), rot(0, -38), rot(-2.5, -34)]); ch.fill(color_metal)
    elif kind == 'staff':
        ch.line(rot(0, 10), rot(0, -26), hexc('#6b4220'), 2.6)
        ch.circle(*rot(0, -29), 4.5); ch.fill(hexc('#b890ff'))
    elif kind == 'holystaff':
        ch.line(rot(0, 10), rot(0, -24), hexc('#e8d090'), 2.4)
        p = rot(0, -29)
        ch.poly([(p[0], p[1] - 6), (p[0] + 2, p[1] - 2), (p[0] + 6, p[1]), (p[0] + 2, p[1] + 2), (p[0], p[1] + 6), (p[0] - 2, p[1] + 2), (p[0] - 6, p[1]), (p[0] - 2, p[1] - 2)]); ch.fill(hexc('#ffe08a'))
    elif kind == 'twin':
        for dx in (0, -9):
            ch.line(rot(dx, 3), rot(dx, -3), hexc('#2a2a30'), 2)
            ch.poly([rot(dx - 1.8, -3), rot(dx + 1.8, -3), rot(dx, -17)]); ch.fill(hexc('#cfd4dc'))
    elif kind == 'bow':
        c, k = ch.c, ch.k
        p = [rot(0, -16), rot(7, 0), rot(0, 16)]
        c.move_to(p[0][0] * k, p[0][1] * k); c.curve_to(p[1][0] * k, p[0][1] * k, p[1][0] * k, p[2][1] * k, p[2][0] * k, p[2][1] * k)
        c.set_source_rgb(*hexc('#5a3a1c')); c.set_line_width(3 * k); c.stroke()
        ch.line(rot(0, -16), rot(0, 16), hexc('#e8e0cc'), 0.6)


SPECS = {
    'footman': dict(size=1.0, skin='#7fae4a', armor='#8a5a2b', helmet='#9aa3ad', weapon='axe', tusks=True, pants='#5a4030'),
    'runner': dict(size=0.78, skin='#a8c84a', armor='#6b4a2a', hood='#4a6a3a', weapon='dagger', ears=True, pants='#4a3a28'),
    'brute': dict(size=1.55, skin='#9a8aa8', armor='#7a5a3a', weapon='club', fat=True, tusks=True, pants='#5a4a3a'),
    'archer': dict(size=0.95, skin='#7fae4a', armor='#4a6a3a', hood='#3a5a2a', weapon='bow', tusks=True, pants='#4a3a28'),
    'elite': dict(size=1.15, skin='#3a3a44', armor='#3a3d48', helmet='#4a4d5a', weapon='sword', shield='#7a2020', knight=True, pants='#2a2a33'),
    'boss': dict(size=1.85, skin='#6f9a3a', armor='#5a2a1a', helmet='#6a6f7a', weapon='bigaxe', tusks=True, cape='#a8262a', horns=True, pants='#3a2a1a'),
}


def draw_horse(ch, c, spec, frame, back, attack):
    """正/背面视角的马：躯干椭圆 + 四条腿交替迈步 + 头（正面在前方、背面露出尾巴）"""
    coat, mane = hexc(spec['horse']), hexc(spec.get('mane', '#3a2414'))
    phase = [0, 1, 0, -1][frame] if not attack else 1
    # 后腿（远）
    for i, side in enumerate((-1, 1)):
        lift = max(0, -side * phase) * 3
        ch.rrect(side * 9 - 3, -16, 6, 16 - lift, 2.5); ch.fill(darker(coat, 0.18))
        ch.rrect(side * 9 - 3.5, -3 - lift, 7, 3.5, 1.5); ch.fill(hexc('#2a1a10'))
    # 躯干
    ch.ellipse(0, -22, 17, 11); ch.fill(coat)
    # 马鞍与马衣
    ch.rrect(-13, -30, 26, 10, 4); ch.fill(hexc(spec.get('caparison', '#2f5c9a')))
    ch.rrect(-13, -22, 26, 3, 1.5); ch.fill(hexc('#e8b33c'))
    if not back:
        # 前腿（近）
        for side in (-1, 1):
            lift = max(0, side * phase) * 3
            ch.rrect(side * 6 - 3, -14, 6, 14 - lift, 2.5); ch.fill(coat)
            ch.rrect(side * 6 - 3.5, -3 - lift, 7, 3.5, 1.5); ch.fill(hexc('#2a1a10'))
        # 马头（正面：在骑手前下方）
        hb = -26 + (1.5 if attack else abs(phase) * -0.8)
        ch.rrect(-6, hb - 4, 12, 22, 6); ch.fill(coat)
        ch.rrect(-5, hb + 12, 10, 7, 3.5); ch.fill(lighter(coat, 0.15))
        for side in (-1, 1):
            ch.poly([(side * 3, hb - 3), (side * 7, hb - 11), (side * 7.5, hb - 2)]); ch.fill(coat)
            ch.circle(side * 4, hb + 3, 1.5); c.set_source_rgb(0.08, 0.05, 0.03); c.fill()
        ch.rrect(-2, hb - 6, 4, 12, 2); ch.fill(mane)
    else:
        ch.poly([(-3, -26), (3, -26), (6, -6), (0, -2), (-6, -6)]); ch.fill(mane)


def draw_char(c, spec, frame, back, attack):
    k = 1.0 * spec['size'] * S
    ch = Char(c, k)
    skin, armor, pants = hexc(spec['skin']), hexc(spec['armor']), hexc(spec['pants'])
    fat = spec.get('fat')
    bw = 26 if fat else 20
    phase = [0, 1, 0, -1][frame] if not attack else 0
    bob = -abs(phase) * 1.2
    # 影子
    ch.ellipse(0, 0, 14 if not fat else 18, 4.5) if not spec.get('horse') else ch.ellipse(0, 0, 32, 9); c.set_source_rgba(0, 0, 0, 0.28); c.fill()
    if spec.get('horse'):
        c.save(); c.scale(1.4, 1.4); draw_horse(Char(c, k), c, spec, frame, back, attack); c.restore()
        c.translate(0, -34 * k)
    # 披风（背面在身体后画在最上层；正面画在身体后）
    if spec.get('cape') and not back:
        ch.poly([(-bw / 2, -34 + bob), (bw / 2, -34 + bob), (bw / 2 + 4, -6), (-bw / 2 - 4, -6)]); ch.fill(hexc(spec['cape']))
    # 背面：武器在身体前（被身体挡住一部分前先画）
    wx, wy = (bw / 2 + 2, -18 + bob)
    wang = (0.9 if attack else 0.25 + phase * 0.12)
    if back:
        weapon(ch, spec['weapon'], -wx, wy, -wang)
    # 腿（骑兵的腿被马挡住，只画马鞍两侧的靴子）
    for side in (-1, 1) if not spec.get('horse') else ():
        lift = max(0, side * phase) * 2.2
        x = side * (bw / 4) + side * phase * 2.2 * (1 if not back else -1)
        ch.rrect(x - 3.5, -14 + bob, 7, 14 - lift, 3); ch.fill(pants)
        ch.rrect(x - 4.5, -3.5 - lift, 9, 4, 2); ch.fill(hexc('#3a2a1a'))
    # 身体
    ch.rrect(-bw / 2, -36 + bob, bw, 24, 8 if fat else 6); ch.fill(armor)
    ch.rrect(-bw / 2, -17 + bob, bw, 4, 1.5); ch.fill(hexc('#3a2a1a'))
    if spec.get('knight'):
        ch.rrect(-bw / 2 + 2, -34 + bob, bw - 4, 8, 3); ch.fill(lighter(armor, 0.2))
    # 手臂
    for side in (-1, 1):
        sw = (phase * side * 1.5) if not attack else (-3 if side > 0 else 0)
        ch.rrect(side * (bw / 2) - 3 + sw * 0.3, -33 + bob, 6, 15, 3); ch.fill(armor if spec.get('knight') else skin)
    # 头
    hy = -44 + bob - (4 if fat else 0)
    hr = 10.5 if not fat else 11.5
    if spec.get('hood'):
        ch.circle(0, hy, hr + 1.8); ch.fill(hexc(spec['hood']))
    ch.circle(0, hy, hr); ch.fill(skin)
    if spec.get('ears'):
        for side in (-1, 1):
            ch.poly([(side * 8, hy - 2), (side * 19, hy - 7), (side * 9, hy + 3)]); ch.fill(skin)
    if not back:
        for side in (-1, 1):
            ch.circle(side * 3.8, hy + 0.5, 1.6); c.set_source_rgb(*(hexc('#ffd040') if spec.get('knight') else (0.1, 0.06, 0.02))); c.fill()
        if spec.get('tusks'):
            for side in (-1, 1):
                ch.poly([(side * 3, hy + 5), (side * 4.5, hy + 1.5), (side * 5.5, hy + 5)]); ch.fill(hexc('#f2ead0'))
    if spec.get('hair'):
        hc = hexc(spec['hair'])
        c.new_sub_path(); c.arc(0, (hy - 1) * k, (hr + 1.2) * k, math.pi * (1.0 if not back else 0.0), 2 * math.pi); c.close_path(); ch.fill(hc)
        if spec.get('longhair'):
            ch.rrect(-hr - 1, hy - 2, 5, 16, 2.5); ch.fill(hc); ch.rrect(hr - 4, hy - 2, 5, 16, 2.5); ch.fill(hc)
        if back:
            ch.circle(0, hy, hr + 0.5); ch.fill(hc)
    if spec.get('helmet'):
        c.new_sub_path(); c.arc(0, hy * k, (hr + 1) * k, math.pi, 2 * math.pi); c.close_path(); ch.fill(hexc(spec['helmet']))
    if spec.get('plume'):
        ch.poly([(-2, hy - hr), (3, hy - hr - 12), (8, hy - hr - 10), (3, hy - hr + 1)]); ch.fill(hexc(spec['plume']))
    if spec.get('hat'):
        ch.poly([(-hr - 5, hy - 3), (hr + 5, hy - 3), (4, hy - hr - 20), (-2, hy - hr - 16)]); ch.fill(hexc(spec['hat']))
        ch.rrect(-hr - 5, hy - 5, (hr + 5) * 2, 4, 2); ch.fill(darker(hexc(spec['hat']), 0.15))
    if spec.get('mask') and not back:
        ch.rrect(-hr + 1, hy + 2, hr * 2 - 2, 6, 3); ch.fill(hexc(spec['mask']))
        if spec.get('knight') and not back:
            ch.rrect(-hr, hy - 1, hr * 2, 4, 1); ch.fill(hexc(spec['helmet']))
            ch.rrect(-6, hy, 12, 2, 1); c.set_source_rgb(*hexc('#ffd040')); c.fill()
    if spec.get('horns'):
        for side in (-1, 1):
            ch.poly([(side * 8, hy - 5), (side * 20, hy - 16), (side * 15, hy - 4)]); ch.fill(hexc('#f2ead0'))
    if spec.get('hood') and back:
        ch.circle(0, hy, hr + 1.8); ch.fill(hexc(spec['hood']))
    if spec.get('cape') and back:
        ch.poly([(-bw / 2 - 1, -36 + bob), (bw / 2 + 1, -36 + bob), (bw / 2 + 5, -4), (-bw / 2 - 5, -4)]); ch.fill(hexc(spec['cape']))
    # 盾（正面在左手）
    if spec.get('shield') and not back:
        ch.poly([(-bw / 2 - 8, -34 + bob), (-bw / 2 + 4, -34 + bob), (-bw / 2 + 4, -18 + bob), (-bw / 2 - 2, -12 + bob), (-bw / 2 - 8, -18 + bob)]); ch.fill(hexc(spec['shield']))
        ch.circle(-bw / 2 - 2, -24 + bob, 2.5); c.set_source_rgb(*hexc('#e8b33c')); c.fill()
    if not back:
        weapon(ch, spec['weapon'], wx, wy, wang)


HERO_SPECS = {
    'erin': dict(size=1.05, skin='#f2c9a0', armor='#b8433a', pants='#5a3a28', hair='#c8602a', longhair=True, weapon='greatsword', cape='#7a2020'),
    'garon': dict(size=1.12, skin='#f2c9a0', armor='#7a8aa8', pants='#3a4258', helmet='#aab4c4', plume='#3e6fb0', weapon='sword', shield='#3e6fb0', knight=True, cape='#2f5c9a'),
    'lia': dict(size=0.98, skin='#f2d2b0', armor='#4f8a3a', pants='#4a3a28', hair='#e8c050', longhair=True, hood='#3a6a2a', weapon='bow'),
    'mel': dict(size=0.98, skin='#f2d2b0', armor='#6a4a9a', pants='#3a2a5a', hair='#d8e0f0', longhair=True, hat='#5a3a8a', weapon='staff', cape='#4a2a7a'),
    'toby': dict(size=0.92, skin='#f2c9a0', armor='#e8d8a8', pants='#8a6a3a', hair='#8a5a2b', weapon='holystaff', cape='#e8b33c', fat=False),
    'cyrus': dict(size=1.02, skin='#e8c0a0', armor='#2a2a33', pants='#1a1a22', hair='#1a1a22', hood='#2a2a33', mask='#1a1a22', weapon='twin', cape='#3a1a2a'),
}


SOLDIER_SPECS = {
    'infantry': dict(size=0.86, skin='#f2c9a0', armor='#3e6fb0', pants='#4a4a58', helmet='#aab4c4', weapon='sword', shield='#c8a040', knight=True),
    'archer': dict(size=0.84, skin='#f2d2b0', armor='#3e6fb0', pants='#5a4a30', hair='#6a4a2a', hood='#2f5c9a', weapon='bow'),
    'cavalry': dict(size=0.86, skin='#f2c9a0', armor='#8a96aa', pants='#4a4a58', helmet='#c8ccd4', plume='#c2433a', weapon='sword', knight=True, horse='#8a5a34', mane='#3a2414', caparison='#2f5c9a'),
}


def enemy_sheet(eid, spec, soldier=False):
    fw = int((64 * spec['size'] + 34) * S) + (int(24 * S) if spec.get('horse') else 0)
    fh = int(80 * spec['size'] * S + 12 * S) + (int(36 * spec['size'] * S) if spec.get('horse') else 0)
    frames = []
    for back in (False, True):
        for f in range(4): frames.append((f, back, False))
        frames.append((0, back, True))
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, fw * len(frames), fh)
    c = cairo.Context(surf)
    for i, (f, back, atk) in enumerate(frames):
        c.save(); c.translate(i * fw + fw / 2, fh - 6 * S)
        draw_char(c, spec, f, back, atk)
        c.restore()
    out_dir, group = (OUT_S, 'soldiers') if soldier else (OUT_H, 'heroes') if eid in HERO_SPECS else (OUT_E, 'enemies')
    surf.write_to_png(os.path.join(out_dir, f'{eid}.png'))
    manifest[group][eid] = {'frameWidth': fw, 'frameHeight': fh, 'ox': 0.5, 'oy': round((fh - 6 * S) / fh, 4), 'frames': len(frames)}


# ======================= 防御塔 =======================

def tier_h(t): return 1 + 0.15 * (t - 1)


def finish(cv, key):
    info = cv.save(os.path.join(OUT_T, key + '.png'))
    manifest['towers'][key] = info


def ballista(t):
    cv = Canvas(1, 1, top=150, S=S)
    k = tier_h(t)
    STONE, WOOD = hexc('#a7abb5'), hexc('#a8743e')
    cv.shadow(0.12, 0.12, 0.76, 0.76)
    base = STONE if t >= 2 else WOOD
    cv.box(0.15, 0.15, 0.7, 0.7, 0, 34 * k, base, texture=cv.stone_texture(base) if t >= 2 else cv.plank_texture(base, vertical=True))
    top = 34 * k
    cv.box(0.1, 0.1, 0.8, 0.8, top, 6, hexc('#7a5228'))
    # 弩：支架 + 弩身（指向右下）+ 弯曲弩臂 + 弦 + 弩箭
    dark, mid = hexc('#4a2d14'), hexc('#8a5a2b')
    cv.line((0.5, 0.5, top + 6), (0.5, 0.5, top + 22), dark, lw=cv.lw * 4)
    cv.line((0.3, 0.3, top + 22), (0.85, 0.85, top + 20), dark, lw=cv.lw * 6)
    cv.line((0.3, 0.3, top + 22), (0.85, 0.85, top + 20), mid, lw=cv.lw * 4)
    cv.line((0.72, 0.72, top + 21), (0.95, 0.3, top + 30), dark, lw=cv.lw * 4.5)
    cv.line((0.72, 0.72, top + 21), (0.3, 0.95, top + 30), dark, lw=cv.lw * 4.5)
    cv.line((0.72, 0.72, top + 21), (0.95, 0.3, top + 30), mid, lw=cv.lw * 2.6)
    cv.line((0.72, 0.72, top + 21), (0.3, 0.95, top + 30), mid, lw=cv.lw * 2.6)
    cv.line((0.95, 0.3, top + 30), (0.45, 0.45, top + 23), hexc('#f2ead0'), lw=cv.lw * 1.0)
    cv.line((0.3, 0.95, top + 30), (0.45, 0.45, top + 23), hexc('#f2ead0'), lw=cv.lw * 1.0)
    cv.line((0.45, 0.45, top + 24), (1.0, 1.0, top + 21), hexc('#cfd4dc'), lw=cv.lw * 1.8)
    if t >= 2: cv.flag(0.15, 0.85, top + 6, hexc('#3e6fb0'), pole=18, size=0.6)
    if t >= 3: cv.crenels(0.1, 0.1, 0.8, 0.8, top + 6, hexc('#c2c6ce'), n=3, size=0.12, hgt=7)
    finish(cv, f'ballista_t{t}')


def cannon(t):
    cv = Canvas(1, 1, top=130, S=S)
    k = tier_h(t)
    STONE = hexc('#9a9ea8')
    cv.shadow(0.1, 0.1, 0.8, 0.8)
    cv.cylinder(0.5, 0.5, 0.36, 0, 30 * k, STONE)
    top = 30 * k
    cv.crenels(0.18, 0.18, 0.64, 0.64, top - 2, STONE, n=3, size=0.12, hgt=8) if t >= 2 else None
    # 炮架与炮管
    cv.box(0.38, 0.4, 0.26, 0.2, top, 8, hexc('#6b4220'))
    c = cv.c
    x0, y0 = cv.P(0.5, 0.5, top + 12)
    x1, y1 = cv.P(0.92, 0.92, top + 18 + 4 * t)
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    c.move_to(x0, y0); c.line_to(x1, y1); c.set_source_rgb(0.1, 0.1, 0.12); c.set_line_width((12 + 2 * t) * S); c.stroke()
    c.move_to(x0, y0); c.line_to(x1, y1); c.set_source_rgb(*hexc('#3a3a44')); c.set_line_width((9 + 2 * t) * S); c.stroke()
    c.move_to(x0 + 2 * S, y0 - 3 * S); c.line_to(x1 - 2 * S, y1 - 3 * S); c.set_source_rgba(1, 1, 1, 0.25); c.set_line_width(2 * S); c.stroke()
    c.arc(x1, y1, (5 + t) * S, 0, 2 * math.pi); c.set_source_rgb(0.05, 0.05, 0.06); c.fill()
    for (x, y) in [(0.25, 0.75), (0.32, 0.82)]:
        cv.ellipse(x, y, top + 4, 0.05, hexc('#2a2a30'))
    if t >= 3: cv.flag(0.2, 0.2, top, hexc('#c2433a'), pole=20, size=0.6)
    finish(cv, f'cannon_t{t}')


def mage(t):
    cv = Canvas(1, 1, top=220, S=S)
    k = tier_h(t)
    PUR = hexc('#7a5aa8')
    cv.shadow(0.15, 0.15, 0.7, 0.7)
    cv.cylinder(0.5, 0.5, 0.3, 0, 70 * k, hexc('#c8c0d8'))
    for z in (20 * k, 45 * k):
        cv.ellipse(0.5, 0.5, z, 0.31, PUR, stroke=False, alpha=0.0)
    cv.window('L', (0.35, 0.35, 0.3, 0.3), 0.5, 40 * k, ww=0.4, wh=12, lit=True)
    cv.cone(0.5, 0.5, 0.36, 70 * k, 38, PUR if t < 3 else hexc('#5a3a98'))
    # 水晶球
    c = cv.c
    x, y = cv.P(0.5, 0.5, 70 * k + 50)
    r = (8 + 2 * t) * S
    g = cairo.RadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r * 2.2)
    g.add_color_stop_rgba(0, 1, 1, 1, 1); g.add_color_stop_rgba(0.35, 0.75, 0.55, 1, 0.95); g.add_color_stop_rgba(1, 0.5, 0.3, 1, 0)
    c.arc(x, y, r * 2.2, 0, 2 * math.pi); c.set_source(g); c.fill()
    c.arc(x, y, r, 0, 2 * math.pi); c.set_source_rgb(*hexc('#b890ff')); c.fill_preserve(); c.set_source_rgb(*hexc('#4a2a80')); c.set_line_width(1.5 * S); c.stroke()
    c.arc(x - r * 0.35, y - r * 0.35, r * 0.3, 0, 2 * math.pi); c.set_source_rgba(1, 1, 1, 0.8); c.fill()
    if t >= 2:
        for (u, v) in [(0.2, 0.8), (0.8, 0.2)]:
            cv.cylinder(u, v, 0.06, 0, 18, hexc('#c8c0d8'), texture=False)
            cv.ellipse(u, v, 22, 0.05, hexc('#b890ff'))
    finish(cv, f'mage_t{t}')


def barricade(t):
    """拒马：一根横木 + 交叉的尖木桩"""
    cv = Canvas(1, 1, top=80, S=S)
    wood = hexc('#9a6b3c') if t < 3 else hexc('#7a7f8a')
    n = 2 + t
    cv.ellipse(0.5, 0.5, 0, 0.42, (0, 0, 0), alpha=0.18, stroke=False)
    for i in range(n):
        u = 0.12 + i * (0.76 / (n - 1))
        w = 0.09
        cv.line((u - w, 0.5, 0), (u + w, 0.5, 34), darker(wood, 0.1), lw=cv.lw * 3)
        cv.line((u + w, 0.5, 0), (u - w, 0.5, 34), lighter(wood, 0.12), lw=cv.lw * 3)
        for x in (u - w, u + w):
            cv.ellipse(x, 0.5, 35, 0.02, hexc('#e3cfa0') if t < 3 else hexc('#e8ecf2'), stroke=False)
    cv.line((0.05, 0.5, 15), (0.95, 0.5, 15), darker(wood, 0.25), lw=cv.lw * 4)
    if t >= 2:
        for i in range(n):
            u = 0.12 + i * (0.76 / (n - 1))
            cv.line((u, 0.5, 15), (u, 0.5, 26), hexc('#cfd4dc'), lw=cv.lw * 1.4)
    finish(cv, f'barricade_t{t}')


def markers():
    cv = Canvas(1, 1, top=20, S=S)
    cv.poly([(0.12, 0.12), (0.88, 0.12), (0.88, 0.88), (0.12, 0.88)], hexc('#b8ad94'))
    cv.poly([(0.2, 0.2), (0.8, 0.2), (0.8, 0.8), (0.2, 0.8)], hexc('#cfc4a8'))
    cv.line((0.5, 0.32, 0), (0.5, 0.68, 0), hexc('#8a7a5a'), lw=cv.lw * 1.6)
    cv.line((0.32, 0.5, 0), (0.68, 0.5, 0), hexc('#8a7a5a'), lw=cv.lw * 1.6)
    manifest['markers']['spot_tower'] = cv.save(os.path.join(OUT_T, 'spot_tower.png'), crop=False)
    cv = Canvas(1, 1, top=20, S=S)
    c = cv.c
    c.set_dash([6 * S, 4 * S])
    pts = [cv.P(0.12, 0.12), cv.P(0.88, 0.12), cv.P(0.88, 0.88), cv.P(0.12, 0.88)]
    c.move_to(*pts[0]); [c.line_to(*p) for p in pts[1:]]; c.close_path()
    c.set_source_rgba(1, 0.95, 0.75, 0.9); c.set_line_width(2.2 * S); c.stroke()
    manifest['markers']['spot_path'] = cv.save(os.path.join(OUT_T, 'spot_path.png'), crop=False)
    # 城门（终点）
    cv = Canvas(1, 1, top=150, S=S)
    STONE = hexc('#a7abb5')
    for (x, y) in [(0.05, 0.4), (0.75, 0.4)]:
        cv.box(x, y, 0.22, 0.25, 0, 70, STONE, texture=cv.stone_texture(STONE))
        cv.pyramid(x - 0.02, y - 0.02, 0.26, 0.29, 70, 26, hexc('#3e6fb0'))
    cv.box(0.27, 0.42, 0.48, 0.2, 40, 18, STONE)
    cv.crenels(0.27, 0.42, 0.48, 0.2, 58, STONE, n=3, size=0.1, hgt=6)
    cv.flag(0.5, 0.52, 58, hexc('#c2433a'), pole=18, size=0.8)
    manifest['markers']['gate'] = cv.save(os.path.join(OUT_T, 'gate.png'))
    # 敌人营地（起点）
    cv = Canvas(1, 1, top=110, S=S)
    cv.pyramid(0.15, 0.2, 0.6, 0.6, 0, 50, hexc('#7a5a3a'), o=0)
    cv.door('L', (0.15, 0.2, 0.6, 0.6), 0.5, wdt=0.3, hgt=22, color=hexc('#2a1a10'))
    for (x, y) in [(0.85, 0.2), (0.15, 0.9)]:
        cv.line((x, y, 0), (x, y, 50), hexc('#5a3a1c'), lw=cv.lw * 1.6)
        cv.ellipse(x, y, 54, 0.06, hexc('#f2ead0'))
    cv.flag(0.5, 0.5, 50, hexc('#5a2a1a'), pole=18, size=0.8)
    manifest['markers']['camp'] = cv.save(os.path.join(OUT_T, 'camp.png'))


if __name__ == '__main__':
    for eid, spec in SPECS.items(): enemy_sheet(eid, spec)
    for hid, spec in HERO_SPECS.items(): enemy_sheet(hid, spec)
    for sid, spec in SOLDIER_SPECS.items(): enemy_sheet(sid, spec, soldier=True)
    for t in (1, 2, 3):
        ballista(t); cannon(t); mage(t); barricade(t)
    markers()
    out = os.path.join(ROOT, 'src/data/art'); os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, 'battle_manifest.json'), 'w') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    print('enemies', len(manifest['enemies']), 'towers', len(manifest['towers']), 'markers', len(manifest['markers']))
