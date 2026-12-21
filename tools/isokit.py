"""等距绘图工具包（cairo）。所有建筑/地形素材共用，保证视角、光照、描边一致。

坐标：格子空间 (cx, cy, z)
  cx 沿列方向（屏幕右下），cy 沿行方向（屏幕左下），z 为高度（像素，未缩放）。
  一个格子 = 128×64 像素菱形（乘以缩放 S）。
光源：左上方。顶面最亮，左面（朝 +cy）中等，右面（朝 +cx）最暗。
"""
import cairocffi as cairo
import math, random

TW, TH = 128, 64


def hexc(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def lighter(c, k=0.25): return mix(c, (1, 1, 1), k)
def darker(c, k=0.3): return mix(c, (0, 0, 0), k)
def edge(c): return mix(c, (0.08, 0.05, 0.02), 0.62)


class Canvas:
    """一个建筑/地形素材的画布。fw/fh 为占地格数，top 为顶部预留高度（未缩放像素）。"""

    def __init__(self, fw, fh, top=200, S=1.5, bottom=6, seed=1):
        self.fw, self.fh, self.S = fw, fh, S
        self.CW, self.CH = TW / 2 * S, TH / 2 * S
        self.ox = fh * self.CW
        self.oy = top * S
        self.W = int(math.ceil((fw + fh) * self.CW))
        self.H = int(math.ceil(self.oy + (fw + fh) * self.CH + bottom * S))
        self.surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, self.W, self.H)
        self.c = cairo.Context(self.surf)
        self.c.set_line_join(cairo.LINE_JOIN_ROUND)
        self.c.set_line_cap(cairo.LINE_CAP_ROUND)
        self.lw = 1.6 * S
        self.rnd = random.Random(seed)

    # ---------- 投影 ----------
    def P(self, cx, cy, z=0):
        return (self.ox + (cx - cy) * self.CW, self.oy + (cx + cy) * self.CH - z * self.S)

    @property
    def anchor(self):
        """落地点：占地菱形最下方的顶点"""
        return self.P(self.fw, self.fh, 0)

    # ---------- 基础图元 ----------
    def poly(self, pts3, fill, stroke=True, alpha=1.0, lw=None, grad=None):
        c = self.c
        pts = [self.P(*p) for p in pts3]
        c.move_to(*pts[0])
        for p in pts[1:]:
            c.line_to(*p)
        c.close_path()
        if grad is not None:
            c.set_source(grad)
        else:
            c.set_source_rgba(*fill, alpha)
        if stroke:
            c.fill_preserve()
            c.set_source_rgba(*edge(fill), alpha)
            c.set_line_width(lw or self.lw)
            c.stroke()
        else:
            c.fill()

    def line(self, a3, b3, color, lw=None, alpha=1.0):
        c = self.c
        c.move_to(*self.P(*a3)); c.line_to(*self.P(*b3))
        c.set_source_rgba(*color, alpha); c.set_line_width(lw or self.lw); c.stroke()

    def ellipse(self, cx, cy, z, rx_cells, color, alpha=1.0, stroke=True, ry_ratio=0.5):
        """以格子坐标为中心、在 z 高度画水平圆（等距下为椭圆）"""
        c = self.c
        x, y = self.P(cx, cy, z)
        rx = rx_cells * self.CW * math.sqrt(2)
        c.save(); c.translate(x, y); c.scale(rx, rx * ry_ratio); c.arc(0, 0, 1, 0, 2 * math.pi); c.restore()
        c.set_source_rgba(*color, alpha)
        if stroke:
            c.fill_preserve(); c.set_source_rgba(*edge(color), alpha); c.set_line_width(self.lw); c.stroke()
        else:
            c.fill()

    def shadow(self, x, y, w, h, alpha=0.22, spread=0.18):
        """地面投影（偏向右下）"""
        s = spread
        self.poly([(x - s * 0.3, y - s * 0.3), (x + w + s, y - s * 0.3), (x + w + s, y + h + s), (x - s * 0.3, y + h + s)], (0, 0, 0), stroke=False, alpha=alpha)

    # ---------- 立方体 ----------
    def box(self, x, y, w, h, z0, zh, color, top=None, texture=None, right=None, left=None):
        top = top or lighter(color, 0.22)
        left = left or color
        right = right or darker(color, 0.28)
        z1 = z0 + zh
        # 左面（朝 +cy）
        self.poly([(x, y + h, z0), (x + w, y + h, z0), (x + w, y + h, z1), (x, y + h, z1)], left)
        # 右面（朝 +cx）
        self.poly([(x + w, y, z0), (x + w, y + h, z0), (x + w, y + h, z1), (x + w, y, z1)], right)
        if texture:
            texture(self, x, y, w, h, z0, zh)
        # 顶面
        self.poly([(x, y, z1), (x + w, y, z1), (x + w, y + h, z1), (x, y + h, z1)], top)

    def lface(self, x, y, w, h, u, z):
        """左面上的点：u∈[0,1] 沿面从左顶点到底顶点"""
        return (x + u * w, y + h, z)

    def rface(self, x, y, w, h, u, z):
        """右面上的点：u∈[0,1] 从底顶点到右顶点"""
        return (x + w, y + h - u * h, z)

    def face_quad(self, face, bx, u0, u1, z0, z1, color, stroke=True, alpha=1.0):
        f = self.lface if face == 'L' else self.rface
        x, y, w, h = bx
        self.poly([f(x, y, w, h, u0, z0), f(x, y, w, h, u1, z0), f(x, y, w, h, u1, z1), f(x, y, w, h, u0, z1)], color, stroke=stroke, alpha=alpha)

    def window(self, face, bx, u, z, ww=0.14, wh=16, lit=False, frame=(0.36, 0.24, 0.12)):
        glass = hexc('#ffd76a') if lit else hexc('#2c3e55')
        self.face_quad(face, bx, u - ww / 2 - 0.02, u + ww / 2 + 0.02, z - 2, z + wh + 2, frame)
        self.face_quad(face, bx, u - ww / 2, u + ww / 2, z, z + wh, glass, stroke=False)
        if not lit:
            self.face_quad(face, bx, u - ww / 2, u - ww / 2 + ww * 0.35, z + wh * 0.45, z + wh, lighter(glass, 0.35), stroke=False, alpha=0.7)

    def door(self, face, bx, u, wdt=0.2, hgt=26, color=hexc('#5a3a1c'), arch=True):
        f = self.lface if face == 'L' else self.rface
        x, y, w, h = bx
        u0, u1 = u - wdt / 2, u + wdt / 2
        pts = [f(x, y, w, h, u0, 0), f(x, y, w, h, u1, 0), f(x, y, w, h, u1, hgt * 0.75)]
        if arch:
            for i in range(1, 8):
                t = i / 8
                pts.append(f(x, y, w, h, u1 - (u1 - u0) * t, hgt * 0.75 + math.sin(math.pi * t) * hgt * 0.25))
        else:
            pts.append(f(x, y, w, h, u1, hgt)); pts.append(f(x, y, w, h, u0, hgt))
        pts.append(f(x, y, w, h, u0, hgt * 0.75))
        self.poly(pts, color)

    # ---------- 屋顶 ----------
    def gable(self, x, y, w, h, z, rh, color, axis='x', o=0.08, ridge=None):
        """人字屋顶。axis='x' 屋脊沿列方向；'y' 屋脊沿行方向。"""
        wall = self._last_wall if hasattr(self, '_last_wall') else lighter(color, 0.4)
        if axis == 'x':
            m = y + h / 2
            back = [(x - o, y - o, z), (x + w + o, y - o, z), (x + w + o, m, z + rh), (x - o, m, z + rh)]
            front = [(x - o, m, z + rh), (x + w + o, m, z + rh), (x + w + o, y + h + o, z), (x - o, y + h + o, z)]
            self.poly(back, lighter(color, 0.18))
            self.poly([(x + w, y, z), (x + w, y + h, z), (x + w, m, z + rh)], darker(wall, 0.28))
            self.poly(front, color)
            self._roof_lines(front, color, along=True)
            if ridge: self.line((x - o, m, z + rh), (x + w + o, m, z + rh), ridge, lw=self.lw * 2.2)
        else:
            m = x + w / 2
            lft = [(x - o, y - o, z), (m, y - o, z + rh), (m, y + h + o, z + rh), (x - o, y + h + o, z)]
            rgt = [(m, y - o, z + rh), (x + w + o, y - o, z), (x + w + o, y + h + o, z), (m, y + h + o, z + rh)]
            self.poly(lft, lighter(color, 0.12))
            self.poly(rgt, darker(color, 0.25))
            self._roof_lines(rgt, darker(color, 0.25), along=False)
            self.poly([(x, y + h, z), (x + w, y + h, z), (m, y + h, z + rh)], wall)
            if ridge: self.line((m, y - o, z + rh), (m, y + h + o, z + rh), ridge, lw=self.lw * 2.2)

    def _roof_lines(self, quad, color, along=True, n=4):
        a, b, cc, d = quad
        for i in range(1, n):
            t = i / n
            p = tuple(a[k] + (d[k] - a[k]) * t for k in range(3))
            q = tuple(b[k] + (cc[k] - b[k]) * t for k in range(3))
            self.line(p, q, darker(color, 0.25), lw=self.lw * 0.7, alpha=0.6)

    def pyramid(self, x, y, w, h, z, rh, color, o=0.08, tip=None):
        a = (x + w / 2, y + h / 2, z + rh)
        c0, c1, c2, c3 = (x - o, y - o, z), (x + w + o, y - o, z), (x + w + o, y + h + o, z), (x - o, y + h + o, z)
        self.poly([c0, c1, a], lighter(color, 0.2))
        self.poly([c3, c0, a], lighter(color, 0.1))
        self.poly([c3, c2, a], color)
        self.poly([c2, c1, a], darker(color, 0.28))
        if tip: self.line(a, (a[0], a[1], a[2] + 14), tip, lw=self.lw * 1.4)

    # ---------- 圆塔 ----------
    def cylinder(self, cx, cy, r, z0, zh, color, texture=True):
        c = self.c
        rx = r * self.CW * math.sqrt(2)
        x0, y0 = self.P(cx, cy, z0)
        _, y1 = self.P(cx, cy, z0 + zh)
        g = cairo.LinearGradient(x0 - rx, 0, x0 + rx, 0)
        g.add_color_stop_rgb(0, *lighter(color, 0.15)); g.add_color_stop_rgb(0.45, *color); g.add_color_stop_rgb(1, *darker(color, 0.4))
        c.save(); c.translate(x0, y0); c.scale(rx, rx / 2); c.arc(0, 0, 1, 0, math.pi); c.restore()
        c.line_to(x0 - rx, y1); c.line_to(x0 + rx, y1); c.close_path()
        c.set_source(g); c.fill_preserve(); c.set_source_rgb(*edge(color)); c.set_line_width(self.lw); c.stroke()
        if texture:
            c.set_source_rgba(*darker(color, 0.45), 0.35); c.set_line_width(self.lw * 0.6)
            step = 9 * self.S
            yy = y1 + step
            row = 0
            while yy < y0 - 2:
                c.move_to(x0 - rx * 0.97, yy); c.line_to(x0 + rx * 0.97, yy); c.stroke()
                for k in range(-3, 4):
                    xx = x0 + (k + (0.5 if row % 2 else 0)) * rx / 3.2
                    if abs(xx - x0) < rx * 0.92:
                        c.move_to(xx, yy); c.line_to(xx, yy + step); c.stroke()
                yy += step; row += 1
        self.ellipse(cx, cy, z0 + zh, r, lighter(color, 0.18))

    def cone(self, cx, cy, r, z, rh, color, tip=None):
        c = self.c
        rx = r * self.CW * math.sqrt(2)
        x0, y0 = self.P(cx, cy, z)
        _, ya = self.P(cx, cy, z + rh)
        g = cairo.LinearGradient(x0 - rx, 0, x0 + rx, 0)
        g.add_color_stop_rgb(0, *lighter(color, 0.2)); g.add_color_stop_rgb(0.4, *color); g.add_color_stop_rgb(1, *darker(color, 0.4))
        c.save(); c.translate(x0, y0); c.scale(rx, rx / 2); c.arc(0, 0, 1, 0, math.pi); c.restore()
        c.line_to(x0, ya); c.close_path()
        c.set_source(g); c.fill_preserve(); c.set_source_rgb(*edge(color)); c.set_line_width(self.lw); c.stroke()
        if tip:
            self.line((cx, cy, z + rh), (cx, cy, z + rh + 16), tip, lw=self.lw * 1.3)

    # ---------- 装饰 ----------
    def crenels(self, x, y, w, h, z, color, n=None, size=0.16, hgt=8):
        """沿前两条边（左面上沿、右面上沿）的城垛"""
        nx = n or max(2, int(w / 0.32))
        ny = n or max(2, int(h / 0.32))
        for i in range(ny):  # 右边沿（cx = x+w）从后往前
            t = (i + 0.5) / ny
            self.box(x + w - size, y + t * h - size / 2, size, size, z, hgt, color)
        for i in range(nx):
            t = (i + 0.5) / nx
            self.box(x + t * w - size / 2, y + h - size, size, size, z, hgt, color)

    def flag(self, cx, cy, z, color, pole=30, size=1.0):
        self.line((cx, cy, z), (cx, cy, z + pole), hexc('#5a3a1c'), lw=self.lw * 1.2)
        c = self.c
        x, y = self.P(cx, cy, z + pole)
        s = self.S * size
        c.move_to(x, y)
        c.curve_to(x + 10 * s, y - 3 * s, x + 16 * s, y + 4 * s, x + 26 * s, y + 1 * s)
        c.line_to(x + 22 * s, y + 8 * s); c.line_to(x + 26 * s, y + 15 * s)
        c.curve_to(x + 16 * s, y + 18 * s, x + 10 * s, y + 11 * s, x, y + 14 * s)
        c.close_path()
        c.set_source_rgb(*color); c.fill_preserve(); c.set_source_rgb(*edge(color)); c.set_line_width(self.lw * 0.8); c.stroke()

    def stone_texture(self, base):
        """石墙砖缝纹理（作为 box 的 texture 参数）"""
        def tex(cv, x, y, w, h, z0, zh):
            col = darker(base, 0.42)
            step = 9
            rows = int(zh // step)
            for face in ('L', 'R'):
                length = w if face == 'L' else h
                bx = (x, y, w, h)
                for r in range(1, rows + 1):
                    zz = z0 + r * step
                    if zz >= z0 + zh - 1: break
                    f = cv.lface if face == 'L' else cv.rface
                    cv.line(f(*bx, 0.02, zz), f(*bx, 0.98, zz), col, lw=cv.lw * 0.55, alpha=0.5)
                    n = max(2, int(length / 0.22))
                    off = 0.5 if r % 2 else 0
                    for k in range(n):
                        u = (k + off) / n
                        if 0.04 < u < 0.96:
                            cv.line(f(*bx, u, zz), f(*bx, u, zz - step), col, lw=cv.lw * 0.5, alpha=0.4)
        return tex

    def plank_texture(self, base, vertical=False):
        def tex(cv, x, y, w, h, z0, zh):
            col = darker(base, 0.35)
            for face in ('L', 'R'):
                bx = (x, y, w, h)
                f = cv.lface if face == 'L' else cv.rface
                if vertical:
                    length = w if face == 'L' else h
                    n = max(3, int(length / 0.13))
                    for k in range(1, n):
                        u = k / n
                        cv.line(f(*bx, u, z0 + 1), f(*bx, u, z0 + zh - 1), col, lw=cv.lw * 0.55, alpha=0.55)
                else:
                    for r in range(1, int(zh // 7)):
                        zz = z0 + r * 7
                        cv.line(f(*bx, 0.02, zz), f(*bx, 0.98, zz), col, lw=cv.lw * 0.55, alpha=0.55)
        return tex

    def timber_texture(self, beam=hexc('#5a3a1c')):
        def tex(cv, x, y, w, h, z0, zh):
            for face in ('L', 'R'):
                bx = (x, y, w, h)
                f = cv.lface if face == 'L' else cv.rface
                for u in (0.03, 0.5, 0.97):
                    cv.line(f(*bx, u, z0), f(*bx, u, z0 + zh), beam, lw=cv.lw * 1.6)
                cv.line(f(*bx, 0.03, z0 + zh * 0.5), f(*bx, 0.97, z0 + zh * 0.5), beam, lw=cv.lw * 1.4)
                cv.line(f(*bx, 0.03, z0 + 1), f(*bx, 0.5, z0 + zh * 0.5), beam, lw=cv.lw * 1.1)
                cv.line(f(*bx, 0.97, z0 + 1), f(*bx, 0.5, z0 + zh * 0.5), beam, lw=cv.lw * 1.1)
        return tex

    def barrel(self, cx, cy, r=0.09, hgt=14, color=hexc('#8a5a2b')):
        self.cylinder(cx, cy, r, 0, hgt, color, texture=False)
        for t in (0.25, 0.75):
            self.ellipse(cx, cy, hgt * t, r * 1.02, darker(color, 0.4), stroke=False, alpha=0.0)
        c = self.c
        x, y = self.P(cx, cy, hgt * 0.3); rx = r * self.CW * math.sqrt(2)
        c.set_source_rgb(*hexc('#3a3a40')); c.set_line_width(self.lw)
        c.save(); c.translate(x, y); c.scale(rx, rx / 2); c.arc(0, 0, 1, 0, math.pi); c.restore(); c.stroke()

    def crate(self, x, y, s=0.16, z=0, color=hexc('#b07a3e')):
        self.box(x, y, s, s, z, s * 64, color)
        self.line((x, y + s, z + 2), (x + s, y + s, z + s * 64 - 2), darker(color, 0.35), lw=self.lw * 0.8)
        self.line((x + s, y, z + 2), (x + s, y + s, z + s * 64 - 2), darker(color, 0.45), lw=self.lw * 0.8)

    def tree(self, cx, cy, scale=1.0, color=hexc('#3f8a3a'), kind='round'):
        self.ellipse(cx + 0.05, cy + 0.05, 0, 0.28 * scale, (0, 0, 0), alpha=0.18, stroke=False)
        self.cylinder(cx, cy, 0.05 * scale, 0, 22 * scale, hexc('#6b4220'), texture=False)
        c = self.c
        if kind == 'pine':
            for i, (rr, zz) in enumerate([(0.32, 16), (0.25, 34), (0.17, 50)]):
                self.cone(cx, cy, rr * scale, zz * scale, 30 * scale, mix(color, hexc('#1f5a2a'), 0.4 + i * 0.1))
            return
        for (dx, dy, dz, rr, k) in [(0, 0, 40, 0.3, 0), (-0.12, 0.08, 52, 0.22, 0.1), (0.1, -0.06, 56, 0.2, 0.18), (0.02, 0.02, 66, 0.17, 0.28)]:
            x, y = self.P(cx + dx * scale, cy + dy * scale, dz * scale)
            rad = rr * scale * self.CW * 1.25
            g = cairo.RadialGradient(x - rad * 0.4, y - rad * 0.5, rad * 0.1, x, y, rad)
            g.add_color_stop_rgb(0, *lighter(color, 0.25 + k)); g.add_color_stop_rgb(1, *darker(color, 0.2 - k * 0.5))
            c.arc(x, y, rad, 0, 2 * math.pi); c.set_source(g); c.fill_preserve()
            c.set_source_rgb(*edge(color)); c.set_line_width(self.lw); c.stroke()

    def blob(self, cx, cy, z, r_cells, color, squash=0.75):
        """圆润的团块（灌木/岩石），左上高光"""
        c = self.c
        x, y = self.P(cx, cy, z)
        rad = r_cells * self.CW * 1.25
        g = cairo.RadialGradient(x - rad * 0.35, y - rad * 0.45 * squash, rad * 0.1, x, y, rad)
        g.add_color_stop_rgb(0, *lighter(color, 0.35)); g.add_color_stop_rgb(0.7, *color); g.add_color_stop_rgb(1, *darker(color, 0.25))
        c.save(); c.translate(x, y); c.scale(1, squash); c.arc(0, 0, rad, 0, 2 * math.pi); c.restore()
        c.set_source(g); c.fill_preserve(); c.set_source_rgb(*edge(color)); c.set_line_width(self.lw); c.stroke()

    def save(self, path, crop=True):
        """裁掉透明边缘，返回落地点在图中的归一化位置"""
        ax, ay = self.anchor
        self.surf.write_to_png(path)
        if not crop:
            return {'w': self.W, 'h': self.H, 'ox': ax / self.W, 'oy': ay / self.H}
        from PIL import Image
        im = Image.open(path)
        bbox = im.getbbox() or (0, 0, im.width, im.height)
        # 水平方向保持落地点居中所需的对称裁剪会浪费空间，这里直接裁剪并记录新的原点
        l, t, r, b = bbox
        l = max(0, l - 1); t = max(0, t - 1); r = min(im.width, r + 1); b = max(min(im.height, b + 1), int(math.ceil(ay)) + 1)
        im = im.crop((l, t, r, b))
        im.save(path)
        return {'w': im.width, 'h': im.height, 'ox': round((ax - l) / im.width, 5), 'oy': round((ay - t) / im.height, 5)}
