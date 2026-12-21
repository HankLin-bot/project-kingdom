"""绘制 15 种建筑 × 3 档外观，以及地形、装饰、脚手架。
输出：public/assets/buildings/*.png、public/assets/maps/*.png、src/data/art/manifest.json
用法：python3 tools/buildings.py <项目根目录>
"""
import json, os, sys, math
sys.path.insert(0, os.path.dirname(__file__))
from isokit import Canvas, hexc, lighter, darker, mix

ROOT = sys.argv[1] if len(sys.argv) > 1 else '.'
S = 1.5
OUT_B = os.path.join(ROOT, 'public/assets/buildings')
OUT_M = os.path.join(ROOT, 'public/assets/maps')
os.makedirs(OUT_B, exist_ok=True); os.makedirs(OUT_M, exist_ok=True)

STONE = hexc('#a7abb5'); STONE_D = hexc('#8c919c'); WOOD = hexc('#a8743e'); WOOD_D = hexc('#7a5228')
PLASTER = hexc('#efe3c8'); RED = hexc('#c2433a'); BLUE = hexc('#3e6fb0'); GREEN = hexc('#4f9a32')
GOLD = hexc('#e8b33c'); DARK = hexc('#4a4650'); THATCH = hexc('#d9a94e'); BROWN_ROOF = hexc('#8a4b2a')

manifest = {'scale': S, 'buildings': {}, 'tiles': {}, 'decor': {}, 'overlays': {}}


def smoke_offset(cv, p3):
    x, y = cv.P(*p3); ax, ay = cv.anchor
    return [round((x - ax) / S, 1), round((y - ay) / S, 1)]


def finish(cv, key, smoke=None):
    info = cv.save(os.path.join(OUT_B, key + '.png'))
    if smoke: info['smoke'] = smoke
    manifest['buildings'][key] = info


def ground(cv, color=hexc('#b89a6a'), inset=0.04):
    """建筑地基（夯土/石板）"""
    w, h = cv.fw, cv.fh
    cv.poly([(inset, inset), (w - inset, inset), (w - inset, h - inset), (inset, h - inset)], color, alpha=0.9)


def tier_h(t): return 1 + 0.14 * (t - 1)


# ---------------- 1. 城堡 3×3 ----------------
def castle(t):
    cv = Canvas(3, 3, top=330, S=S)
    k = tier_h(t)
    ground(cv, hexc('#a89878'))
    cv.shadow(0.2, 0.2, 2.6, 2.6)
    wall_h = 40 * k
    tower_r, tower_h = 0.32, 70 * k
    roof = RED if t < 3 else hexc('#b0302a')
    # 后塔
    cv.cylinder(0.32, 0.32, tower_r, 0, tower_h, STONE_D); cv.cone(0.32, 0.32, tower_r + 0.06, tower_h, 46, roof, tip=GOLD if t >= 2 else None)
    # 后侧两段城墙（较低，先画）
    cv.box(0.3, 0.2, 2.4, 0.3, 0, wall_h, STONE, texture=cv.stone_texture(STONE))
    cv.box(0.2, 0.3, 0.3, 2.4, 0, wall_h, STONE, texture=cv.stone_texture(STONE))
    # 主堡
    kx, ky, kw = 0.85, 0.85, 1.3
    keep_h = 92 * k
    cv.box(kx, ky, kw, kw, 0, keep_h, hexc('#b5b9c2'), texture=cv.stone_texture(hexc('#b5b9c2')))
    for u in (0.3, 0.7):
        cv.window('L', (kx, ky, kw, kw), u, keep_h * 0.55, lit=True)
        cv.window('R', (kx, ky, kw, kw), u, keep_h * 0.55, lit=False)
    cv.crenels(kx, ky, kw, kw, keep_h, hexc('#b5b9c2'))
    cv.pyramid(kx + 0.25, ky + 0.25, kw - 0.5, kw - 0.5, keep_h, 50 * k, BLUE if t < 3 else hexc('#2f5c9a'), tip=GOLD)
    if t >= 2: cv.flag(kx + kw / 2, ky + kw / 2, keep_h + 50 * k, RED, pole=26, size=1.1)
    # 左右塔
    for (tx, ty) in [(2.68, 0.32), (0.32, 2.68)]:
        cv.cylinder(tx, ty, tower_r, 0, tower_h, STONE_D); cv.cone(tx, ty, tower_r + 0.06, tower_h, 46, roof, tip=GOLD if t >= 2 else None)
    # 前侧城墙 + 城门
    cv.box(2.5, 0.5, 0.3, 2.0, 0, wall_h, STONE, texture=cv.stone_texture(STONE))
    cv.crenels(2.5, 0.5, 0.3, 2.0, wall_h, STONE, n=6, size=0.13)
    cv.box(0.5, 2.5, 2.0, 0.3, 0, wall_h, STONE, texture=cv.stone_texture(STONE))
    cv.crenels(0.5, 2.5, 2.0, 0.3, wall_h, STONE, n=6, size=0.13)
    cv.door('L', (0.5, 2.5, 2.0, 0.3), 0.5, wdt=0.22, hgt=34, color=hexc('#4a2d14'))
    if t >= 3:
        cv.flag(1.0, 2.65, wall_h, BLUE, pole=22, size=0.8); cv.flag(2.65, 1.0, wall_h, BLUE, pole=22, size=0.8)
    # 前塔
    cv.cylinder(2.68, 2.68, tower_r + 0.02, 0, tower_h + 6, STONE_D)
    cv.cone(2.68, 2.68, tower_r + 0.08, tower_h + 6, 50, roof, tip=GOLD if t >= 2 else None)
    for (tx, ty) in [(2.68, 0.32), (0.32, 2.68), (2.68, 2.68)]:
        cv.window('L', (tx - 0.1, ty - 0.1, 0.2, 0.2), 0.5, tower_h * 0.6, ww=0.4, wh=10, lit=True)
    finish(cv, f'castle_t{t}', smoke=None)


# ---------------- 2. 市政厅 2×2 ----------------
def town_hall(t):
    cv = Canvas(2, 2, top=240, S=S)
    k = tier_h(t)
    ground(cv, hexc('#c2b08a'))
    cv.shadow(0.15, 0.15, 1.7, 1.7)
    b = (0.2, 0.3, 1.6, 1.4)
    cv.box(*b, 0, 26 * k, STONE, texture=cv.stone_texture(STONE))
    cv.box(*b, 26 * k, 30 * k, PLASTER, texture=cv.timber_texture())
    for u in (0.2, 0.5, 0.8):
        cv.window('L', b, u, 26 * k + 10, lit=t >= 2)
    for u in (0.3, 0.7):
        cv.window('R', b, u, 26 * k + 10)
    cv.door('L', b, 0.5, wdt=0.16, hgt=22)
    cv._last_wall = PLASTER
    cv.gable(*b, 56 * k, 34 * k, BLUE, axis='x', ridge=GOLD if t >= 3 else None)
    # 钟楼
    cv.box(0.85, 0.85, 0.32, 0.32, 56 * k + 10, 30 * k, PLASTER)
    cv.window('L', (0.85, 0.85, 0.32, 0.32), 0.5, 56 * k + 22, ww=0.45, wh=12, lit=True)
    cv.pyramid(0.85, 0.85, 0.32, 0.32, 56 * k + 10 + 30 * k, 26, BLUE, tip=GOLD)
    if t >= 2: cv.flag(1.01, 1.01, 56 * k + 66 * k, GOLD if t >= 3 else RED, pole=20)
    finish(cv, f'town_hall_t{t}')


# ---------------- 3. 伐木场 2×2 ----------------
def lumber_mill(t):
    cv = Canvas(2, 2, top=180, S=S)
    k = tier_h(t)
    ground(cv, hexc('#a88a5a'))
    cv.shadow(0.1, 0.1, 1.1, 1.0)
    b = (0.1, 0.1, 1.05, 0.95)
    cv.box(*b, 0, 30 * k, WOOD, texture=cv.plank_texture(WOOD, vertical=True))
    cv.door('L', b, 0.55, wdt=0.3, hgt=24, arch=False, color=hexc('#4a2d14'))
    cv.window('R', b, 0.5, 14)
    cv._last_wall = WOOD
    cv.gable(*b, 30 * k, 24 * k, BROWN_ROOF, axis='y')
    # 烟囱
    cv.box(0.25, 0.3, 0.14, 0.14, 30 * k, 28 * k, STONE_D)
    smoke = smoke_offset(cv, (0.32, 0.37, 58 * k + 4))
    # 原木堆（端面朝右下，显示年轮色）
    logs = [(1.2, 1.15, 0), (1.2, 1.32, 0), (1.2, 1.49, 0), (1.2, 1.24, 11), (1.2, 1.41, 11)]
    if t >= 2: logs += [(1.2, 1.66, 0), (1.2, 1.58, 11), (1.2, 1.32, 22)]
    for (lx, ly, z) in logs:
        cv.box(lx, ly, 0.6, 0.15, z, 11, WOOD_D, right=hexc('#e3b877'), top=lighter(WOOD_D, 0.2))
    # 木桩与斧头
    cv.cylinder(0.55, 1.5, 0.12, 0, 10, WOOD_D, texture=False)
    cv.ellipse(0.55, 1.5, 10, 0.12, hexc('#e3b877'))
    cv.line((0.55, 1.5, 10), (0.62, 1.42, 26), hexc('#6b4220'), lw=cv.lw * 1.5)
    if t >= 3:
        cv.flag(0.15, 1.0, 0, GREEN, pole=40, size=0.8)
    finish(cv, f'lumber_mill_t{t}', smoke=smoke)


# ---------------- 4. 农场 2×2 ----------------
def farm(t):
    cv = Canvas(2, 2, top=170, S=S)
    k = tier_h(t)
    # 田地
    cv.poly([(0.05, 0.05), (1.95, 0.05), (1.95, 1.95), (0.05, 1.95)], hexc('#8a6a3a'))
    crop = hexc('#e8c24a') if t >= 2 else hexc('#a6c84a')
    for i in range(7):
        y = 0.95 + i * 0.14
        cv.poly([(0.12, y), (1.88, y), (1.88, y + 0.07), (0.12, y + 0.07)], crop, alpha=1)
        for j in range(12):
            x = 0.18 + j * 0.14
            cv.line((x, y + 0.035, 0), (x, y + 0.035, 7), darker(crop, 0.25), lw=cv.lw * 1.3)
    # 谷仓
    b = (0.1, 0.1, 0.8, 0.75)
    cv.shadow(*b)
    cv.box(*b, 0, 30 * k, hexc('#b8433a'), texture=cv.plank_texture(hexc('#b8433a'), vertical=True))
    cv.door('L', b, 0.5, wdt=0.4, hgt=24, arch=False, color=hexc('#f2e6c4'))
    cv.line(cv.lface(*b, 0.3, 0), cv.lface(*b, 0.7, 24), hexc('#b8433a'), lw=cv.lw * 1.2)
    cv.line(cv.lface(*b, 0.7, 0), cv.lface(*b, 0.3, 24), hexc('#b8433a'), lw=cv.lw * 1.2)
    cv._last_wall = hexc('#b8433a')
    cv.gable(*b, 30 * k, 24 * k, hexc('#6b4a3a'), axis='y')
    # 篱笆
    for i in range(9):
        u = 0.1 + i * 0.22
        cv.line((1.95, u, 0), (1.95, u, 10), WOOD_D, lw=cv.lw * 1.3)
    cv.line((1.95, 0.1, 7), (1.95, 1.86, 7), WOOD, lw=cv.lw * 1.2)
    # 水井 / 草垛
    cv.cylinder(1.4, 0.45, 0.16, 0, 14, hexc('#e3b877') if t >= 2 else STONE_D, texture=t < 2)
    if t >= 2: cv.cone(1.4, 0.45, 0.17, 14, 16, THATCH)
    if t >= 3: cv.flag(0.95, 0.15, 0, GOLD, pole=36, size=0.8)
    finish(cv, f'farm_t{t}')


# ---------------- 5. 采石场 2×2 ----------------
def quarry(t):
    cv = Canvas(2, 2, top=160, S=S)
    k = tier_h(t)
    cv.poly([(0.05, 0.05), (1.95, 0.05), (1.95, 1.95), (0.05, 1.95)], hexc('#9a917f'))
    # 采石坑
    cv.poly([(0.25, 0.2), (1.2, 0.2), (1.2, 1.0), (0.25, 1.0)], hexc('#6f6a60'))
    cv.box(0.25, 0.2, 0.95, 0.12, 0, 22 * k, STONE_D, texture=cv.stone_texture(STONE_D))
    cv.box(0.25, 0.2, 0.12, 0.8, 0, 22 * k, STONE_D)
    # 石块
    blocks = [(1.35, 1.3), (1.6, 1.3), (1.35, 1.55), (1.48, 1.42, 12)] + ([(1.6, 1.55), (1.35, 1.75)] if t >= 2 else [])
    for bl in blocks:
        z = bl[2] if len(bl) > 2 else 0
        cv.box(bl[0], bl[1], 0.2, 0.2, z, 12, hexc('#c9ccd3'))
    # 木吊架
    cv.line((0.4, 1.3, 0), (0.4, 1.3, 60 * k), WOOD_D, lw=cv.lw * 2.2)
    cv.line((0.4, 1.3, 60 * k), (1.0, 0.7, 50 * k), WOOD_D, lw=cv.lw * 1.8)
    cv.line((1.0, 0.7, 50 * k), (1.0, 0.7, 20), hexc('#3a3a40'), lw=cv.lw * 0.8)
    cv.box(0.93, 0.63, 0.14, 0.14, 8, 12, hexc('#c9ccd3'))
    # 工棚
    b = (0.2, 1.4, 0.7, 0.45)
    cv.box(*b, 0, 22, WOOD, texture=cv.plank_texture(WOOD))
    cv._last_wall = WOOD
    cv.gable(*b, 22, 14, THATCH, axis='x')
    if t >= 3: cv.flag(1.9, 1.9, 0, STONE_D, pole=36, size=0.8)
    finish(cv, f'quarry_t{t}')


# ---------------- 6. 铁矿场 2×2 ----------------
def iron_mine(t):
    cv = Canvas(2, 2, top=170, S=S)
    k = tier_h(t)
    cv.poly([(0.05, 0.05), (1.95, 0.05), (1.95, 1.95), (0.05, 1.95)], hexc('#8a7a64'))
    # 山体
    hill = hexc('#7a6a58')
    cv.pyramid(0.05, 0.05, 1.5, 1.4, 0, 70 * k, hill, o=0)
    # 矿洞口（左面）
    b = (0.35, 0.95, 0.8, 0.4)
    cv.box(*b, 0, 34, hexc('#6b4220'))
    cv.door('L', b, 0.5, wdt=0.5, hgt=28, color=hexc('#1c1410'))
    cv.line(cv.lface(*b, 0.22, 0), cv.lface(*b, 0.22, 30), WOOD, lw=cv.lw * 2)
    cv.line(cv.lface(*b, 0.78, 0), cv.lface(*b, 0.78, 30), WOOD, lw=cv.lw * 2)
    cv.line(cv.lface(*b, 0.18, 30), cv.lface(*b, 0.82, 30), WOOD, lw=cv.lw * 2.4)
    # 铁轨与矿车
    for o in (-0.06, 0.06):
        cv.line((0.75 + o, 1.35, 0), (0.75 + o, 1.95, 0), hexc('#4a4650'), lw=cv.lw)
    cv.box(0.6, 1.5, 0.3, 0.3, 4, 14, hexc('#5a5a66'))
    for (x, y) in [(0.65, 1.55), (0.78, 1.6), (0.7, 1.68)]:
        cv.ellipse(x, y, 20, 0.05, hexc('#c46a3a'))
    # 矿石堆
    cv.pyramid(1.35, 1.3, 0.5, 0.5, 0, 18, hexc('#9a5a3a'), o=0)
    if t >= 2:
        cv.box(1.5, 0.3, 0.35, 0.35, 0, 24, WOOD, texture=cv.plank_texture(WOOD)); cv._last_wall = WOOD
        cv.gable(1.5, 0.3, 0.35, 0.35, 24, 14, BROWN_ROOF, axis='x')
    if t >= 3: cv.flag(1.9, 1.0, 0, hexc('#c46a3a'), pole=40, size=0.8)
    finish(cv, f'iron_mine_t{t}')


# ---------------- 7. 仓库 2×2 ----------------
def warehouse(t):
    cv = Canvas(2, 2, top=200, S=S)
    k = tier_h(t)
    ground(cv, hexc('#b89a6a'))
    cv.shadow(0.1, 0.15, 1.6, 1.3)
    b = (0.1, 0.15, 1.55, 1.25)
    cv.box(*b, 0, 12, STONE, texture=cv.stone_texture(STONE))
    cv.box(*b, 12, 30 * k, WOOD, texture=cv.plank_texture(WOOD, vertical=True))
    cv.door('L', b, 0.5, wdt=0.32, hgt=30, arch=False, color=hexc('#5a3a1c'))
    cv.line(cv.lface(*b, 0.34, 0), cv.lface(*b, 0.66, 30), WOOD, lw=cv.lw * 1.2)
    cv.window('R', b, 0.5, 26)
    cv._last_wall = WOOD
    cv.gable(*b, 12 + 30 * k, 30 * k, hexc('#7a5a3a') if t < 3 else hexc('#5a6a7a'), axis='y')
    # 货物
    cv.crate(1.72, 1.3); cv.crate(1.72, 1.55); cv.crate(1.72, 1.42, z=10.2)
    cv.barrel(1.55, 1.75); cv.barrel(1.3, 1.78)
    if t >= 2: cv.crate(1.05, 1.62); cv.barrel(0.8, 1.75)
    if t >= 3: cv.flag(1.65, 0.15, 12 + 30 * k, GOLD, pole=22, size=0.8)
    finish(cv, f'warehouse_t{t}')


# ---------------- 8. 民居 1×1 ----------------
def house(t):
    cv = Canvas(1, 1, top=150, S=S)
    k = tier_h(t)
    cv.shadow(0.12, 0.12, 0.8, 0.8)
    b = (0.12, 0.12, 0.76, 0.72)
    if t == 1:
        cv.box(*b, 0, 28, PLASTER, texture=cv.timber_texture())
    else:
        cv.box(*b, 0, 14, STONE, texture=cv.stone_texture(STONE))
        cv.box(*b, 14, 22 * k, PLASTER, texture=cv.timber_texture())
    top = 28 if t == 1 else 14 + 22 * k
    cv.door('L', b, 0.35, wdt=0.22, hgt=20)
    cv.window('L', b, 0.75, 12, ww=0.2, lit=True)
    cv.window('R', b, 0.5, 12, ww=0.22)
    cv.box(0.62, 0.2, 0.12, 0.12, top, 26, STONE_D)
    smoke = smoke_offset(cv, (0.68, 0.26, top + 30))
    cv._last_wall = PLASTER
    cv.gable(*b, top, 26, RED if t < 3 else hexc('#a8382f'), axis='x')
    if t >= 3:
        cv.ellipse(0.95, 0.4, 0, 0.08, hexc('#d84a8a')); cv.ellipse(0.95, 0.6, 0, 0.08, hexc('#f2c230'))
    finish(cv, f'house_t{t}', smoke=smoke)


# ---------------- 9. 兵营 2×2 ----------------
def barracks(t):
    cv = Canvas(2, 2, top=200, S=S)
    k = tier_h(t)
    ground(cv, hexc('#b8a47a'))
    cv.shadow(0.1, 0.1, 1.3, 1.1)
    b = (0.1, 0.1, 1.3, 1.05)
    cv.box(*b, 0, 40 * k, STONE, texture=cv.stone_texture(STONE))
    cv.door('L', b, 0.5, wdt=0.2, hgt=26)
    for u in (0.2, 0.8): cv.window('L', b, u, 18, ww=0.1)
    cv.window('R', b, 0.5, 18, ww=0.12)
    cv.crenels(*b, 40 * k, STONE)
    cv.box(0.4, 0.35, 0.6, 0.5, 40 * k, 16, STONE_D)
    cv._last_wall = STONE_D
    cv.gable(0.4, 0.35, 0.6, 0.5, 40 * k + 16, 18, GREEN, axis='x')
    cv.flag(0.12, 1.12, 40 * k + 8, GREEN, pole=28)
    # 训练场：木人桩、兵器架
    for (x, y) in [(1.6, 1.5), (1.2, 1.7)]:
        cv.line((x, y, 0), (x, y, 28), WOOD_D, lw=cv.lw * 2.2)
        cv.line((x - 0.1, y + 0.1, 20), (x + 0.1, y - 0.1, 20), WOOD_D, lw=cv.lw * 1.8)
        cv.ellipse(x, y, 30, 0.06, hexc('#e3b877'))
    cv.line((1.75, 0.5, 0), (1.75, 1.0, 0), WOOD_D, lw=cv.lw)
    for i in range(4):
        y = 0.55 + i * 0.12
        cv.line((1.75, y, 0), (1.75, y, 26), hexc('#7a7f8a'), lw=cv.lw * 1.2)
    if t >= 2: cv.flag(1.42, 0.12, 40 * k + 8, RED, pole=28)
    if t >= 3: cv.flag(0.12, 0.12, 40 * k + 8, GOLD, pole=36)
    finish(cv, f'barracks_t{t}')


# ---------------- 10. 铁匠铺 2×2 ----------------
def blacksmith(t):
    cv = Canvas(2, 2, top=200, S=S)
    k = tier_h(t)
    ground(cv, hexc('#a89878'))
    cv.shadow(0.1, 0.1, 1.2, 1.2)
    b = (0.1, 0.1, 1.2, 1.15)
    cv.box(*b, 0, 34 * k, hexc('#8c8478'), texture=cv.stone_texture(hexc('#8c8478')))
    cv.door('L', b, 0.4, wdt=0.3, hgt=24, color=hexc('#2a1a10'))
    # 炉火
    cv.face_quad('L', b, 0.3, 0.5, 2, 14, hexc('#ff8a2a'), stroke=False, alpha=0.9)
    cv.window('R', b, 0.5, 16, lit=True)
    cv._last_wall = hexc('#8c8478')
    cv.gable(*b, 34 * k, 26, DARK, axis='y')
    cv.box(0.2, 0.25, 0.22, 0.22, 34 * k, 44, hexc('#7a6a5a'), texture=cv.stone_texture(hexc('#7a6a5a')))
    smoke = smoke_offset(cv, (0.31, 0.36, 34 * k + 48))
    # 遮棚 + 铁砧
    cv.line((1.85, 1.35, 0), (1.85, 1.35, 30), WOOD_D, lw=cv.lw * 2)
    cv.line((1.85, 1.85, 0), (1.85, 1.85, 30), WOOD_D, lw=cv.lw * 2)
    cv.box(1.4, 1.5, 0.25, 0.15, 0, 10, hexc('#3a3a40'))
    cv.box(1.36, 1.5, 0.33, 0.15, 10, 6, hexc('#4a4a55'))
    cv.poly([(1.3, 1.3, 30), (1.9, 1.3, 30), (1.9, 1.9, 26), (1.3, 1.9, 26)], hexc('#7a5a3a'))
    cv.barrel(1.65, 1.75, color=hexc('#5a6a7a'))
    if t >= 2:
        for i in range(3): cv.line((1.92, 0.4 + i * 0.12, 0), (1.92, 0.4 + i * 0.12, 24), hexc('#9aa3ad'), lw=cv.lw * 1.3)
    if t >= 3: cv.flag(1.3, 0.12, 34 * k, hexc('#ff8a2a'), pole=30)
    finish(cv, f'blacksmith_t{t}', smoke=smoke)


# ---------------- 11. 学院 2×2 ----------------
def academy(t):
    cv = Canvas(2, 2, top=250, S=S)
    k = tier_h(t)
    ground(cv, hexc('#cfc3a8'))
    cv.shadow(0.1, 0.1, 1.7, 1.7)
    b = (0.1, 0.3, 1.45, 1.4)
    cv.box(*b, 0, 44 * k, hexc('#ece6d8'), texture=cv.stone_texture(hexc('#ece6d8')))
    for u in (0.2, 0.5, 0.8):
        cv.window('L', b, u, 22, ww=0.1, wh=18, lit=True)
    cv.window('R', b, 0.3, 22, ww=0.1, wh=18); cv.window('R', b, 0.7, 22, ww=0.1, wh=18)
    cv.door('L', b, 0.5, wdt=0.14, hgt=20)
    cv._last_wall = hexc('#ece6d8')
    cv.gable(*b, 44 * k, 30, BLUE, axis='x', ridge=GOLD if t >= 3 else None)
    # 观星塔
    cv.cylinder(1.6, 0.4, 0.26, 0, 80 * k, hexc('#ece6d8'))
    cv.window('L', (1.5, 0.3, 0.2, 0.2), 0.5, 50 * k, ww=0.5, wh=14, lit=True)
    cv.cone(1.6, 0.4, 0.32, 80 * k, 50, BLUE, tip=GOLD)
    if t >= 2:
        cv.line((1.6, 0.4, 80 * k + 30), (1.85, 0.25, 80 * k + 42), hexc('#b8860b'), lw=cv.lw * 2.5)
    # 书本招牌
    cv.box(1.75, 1.5, 0.12, 0.12, 0, 24, WOOD_D)
    cv.poly([(1.7, 1.65, 18), (1.95, 1.65, 18), (1.95, 1.65, 30), (1.7, 1.65, 30)], hexc('#f2e6c4'))
    if t >= 3: cv.flag(0.12, 1.72, 44 * k, BLUE, pole=26)
    finish(cv, f'academy_t{t}')


# ---------------- 12. 英雄大厅 2×2 ----------------
def hero_hall(t):
    cv = Canvas(2, 2, top=230, S=S)
    k = tier_h(t)
    cv.poly([(0.05, 0.05), (1.95, 0.05), (1.95, 1.95), (0.05, 1.95)], hexc('#d8ccb0'))
    cv.box(0.08, 0.08, 1.84, 1.84, 0, 6, hexc('#d8d2c4'))
    cv.shadow(0.2, 0.2, 1.6, 1.4)
    b = (0.25, 0.25, 1.45, 1.2)
    cv.box(*b, 6, 46 * k, hexc('#e8e0cc'), texture=cv.stone_texture(hexc('#e8e0cc')))
    cv.door('L', b, 0.5, wdt=0.22, hgt=30, color=hexc('#6a2a1a'))
    # 柱廊
    for u in (0.12, 0.3, 0.7, 0.88):
        x, y, z = cv.lface(*b, u, 6)
        cv.cylinder(x, y + 0.12, 0.05, 6, 44 * k, hexc('#f6f0e2'), texture=False)
    cv.poly([(0.2, 1.45, 6 + 44 * k), (1.75, 1.45, 6 + 44 * k), (1.75, 1.62, 6 + 44 * k), (0.2, 1.62, 6 + 44 * k)], hexc('#f6f0e2'))
    cv._last_wall = hexc('#e8e0cc')
    cv.gable(0.2, 0.2, 1.55, 1.42, 6 + 44 * k, 30, hexc('#a8382f'), axis='y', ridge=GOLD)
    # 旗帜
    for (x, y) in [(0.15, 1.85), (1.85, 1.85)]:
        cv.flag(x, y, 6, RED if t < 3 else GOLD, pole=46, size=0.9)
    if t >= 2:
        cv.cylinder(1.0, 1.85, 0.09, 6, 10, hexc('#d8d2c4'), texture=False)
        cv.cylinder(1.0, 1.85, 0.05, 16, 22, GOLD, texture=False)
    finish(cv, f'hero_hall_t{t}')


# ---------------- 13. 医务室 1×1 ----------------
def infirmary(t):
    cv = Canvas(1, 1, top=150, S=S)
    k = tier_h(t)
    cv.shadow(0.12, 0.12, 0.8, 0.8)
    b = (0.12, 0.12, 0.76, 0.72)
    cv.box(*b, 0, 30 * k, hexc('#f6f3ec'), texture=cv.plank_texture(hexc('#f6f3ec')))
    cv.door('L', b, 0.3, wdt=0.22, hgt=20, color=hexc('#4a7aa8'))
    # 红十字
    cx = 0.7
    cv.face_quad('L', b, cx - 0.12, cx + 0.12, 13, 19, RED, stroke=False)
    cv.face_quad('L', b, cx - 0.04, cx + 0.04, 7, 25, RED, stroke=False)
    cv.window('R', b, 0.5, 12, ww=0.2)
    cv._last_wall = hexc('#f6f3ec')
    cv.gable(*b, 30 * k, 22, hexc('#4a7aa8'), axis='x')
    if t >= 2: cv.ellipse(0.95, 0.35, 0, 0.07, hexc('#7ac46a')); cv.ellipse(0.95, 0.55, 0, 0.07, hexc('#7ac46a'))
    if t >= 3: cv.flag(0.15, 0.85, 30 * k, hexc('#ffffff'), pole=20, size=0.7)
    finish(cv, f'infirmary_t{t}')


# ---------------- 14. 防御塔 1×1 ----------------
def arrow_tower(t):
    cv = Canvas(1, 1, top=230, S=S)
    k = tier_h(t)
    cv.shadow(0.15, 0.15, 0.7, 0.7)
    b = (0.2, 0.2, 0.6, 0.6)
    base = STONE if t >= 2 else WOOD
    tex = cv.stone_texture(STONE) if t >= 2 else cv.plank_texture(WOOD, vertical=True)
    cv.box(*b, 0, 80 * k, base, texture=tex)
    cv.window('L', b, 0.5, 40 * k, ww=0.12, wh=16)
    cv.window('R', b, 0.5, 40 * k, ww=0.12, wh=16)
    cv.box(0.12, 0.12, 0.76, 0.76, 80 * k, 8, WOOD_D)
    cv.crenels(0.12, 0.12, 0.76, 0.76, 88 * k - 8 * (k - 1), WOOD if t < 2 else STONE, n=3, size=0.14, hgt=10)
    for (x, y) in [(0.15, 0.15), (0.85, 0.15), (0.15, 0.85), (0.85, 0.85)]:
        cv.line((x, y, 88 * k), (x, y, 116 * k), WOOD_D, lw=cv.lw * 1.6)
    cv.pyramid(0.08, 0.08, 0.84, 0.84, 116 * k, 30, RED if t < 3 else BLUE, tip=GOLD if t >= 3 else None)
    if t >= 2: cv.flag(0.5, 0.5, 146 * k, RED, pole=16, size=0.7)
    finish(cv, f'arrow_tower_t{t}')


# ---------------- 15. 城墙 1×1 ----------------
def wall(t):
    cv = Canvas(1, 1, top=110, S=S)
    k = tier_h(t)
    col = WOOD if t == 1 else (STONE if t == 2 else hexc('#c2c6ce'))
    if t == 1:
        for i in range(6):
            x = 0.12 + i * 0.15
            cv.cylinder(x, 0.5, 0.07, 0, 40, WOOD, texture=False)
            cv.cone(x, 0.5, 0.07, 40, 10, WOOD_D)
    else:
        cv.shadow(0, 0.3, 1, 0.4)
        cv.box(0, 0.32, 1, 0.36, 0, 42 * k, col, texture=cv.stone_texture(col))
        for i in range(3):
            cv.box(0.08 + i * 0.33, 0.32, 0.18, 0.36, 42 * k, 10, col)
    finish(cv, f'wall_t{t}')


# ---------------- 脚手架（建造/升级中） ----------------
def scaffold(n):
    cv = Canvas(n, n, top=60 + 50 * n, S=S)
    hgt = 40 + 30 * n
    pole = hexc('#9a6b3c')
    pts = [(0.08, n - 0.08), (n - 0.08, n - 0.08), (n - 0.08, 0.08)]
    for (x, y) in pts:
        cv.line((x, y, 0), (x, y, hgt), pole, lw=cv.lw * 2)
    for z in (hgt * 0.33, hgt * 0.66, hgt):
        cv.line((0.08, n - 0.08, z), (n - 0.08, n - 0.08, z), pole, lw=cv.lw * 1.6)
        cv.line((n - 0.08, n - 0.08, z), (n - 0.08, 0.08, z), pole, lw=cv.lw * 1.6)
        cv.poly([(0.08, n - 0.25, z), (n - 0.08, n - 0.25, z), (n - 0.08, n - 0.08, z), (0.08, n - 0.08, z)], hexc('#c79a5a'))
    cv.line((0.08, n - 0.08, 0), (n - 0.08, n - 0.08, hgt * 0.66), pole, lw=cv.lw * 1.2)
    cv.line((n - 0.08, n - 0.08, 0), (n - 0.08, 0.08, hgt * 0.66), pole, lw=cv.lw * 1.2)
    info = cv.save(os.path.join(OUT_B, f'scaffold_{n}.png'))
    manifest['overlays'][f'scaffold_{n}'] = info


def foundation(n):
    cv = Canvas(n, n, top=20, S=S)
    cv.poly([(0.05, 0.05), (n - 0.05, 0.05), (n - 0.05, n - 0.05), (0.05, n - 0.05)], hexc('#b89a6a'))
    for i in range(1, n * 2):
        t = i / (n * 2) * n
        cv.line((t, 0.05, 0), (t, n - 0.05, 0), hexc('#9a7a4a'), lw=cv.lw * 0.6, alpha=0.6)
    cv.box(0.15, n - 0.4, 0.25, 0.25, 0, 10, STONE); cv.box(0.45, n - 0.35, 0.2, 0.2, 0, 8, STONE_D)
    info = cv.save(os.path.join(OUT_B, f'foundation_{n}.png'))
    manifest['overlays'][f'foundation_{n}'] = info


# ---------------- 地形 ----------------
def tile(key, draw, top=10):
    cv = Canvas(1, 1, top=top, S=S, bottom=0)
    draw(cv)
    info = cv.save(os.path.join(OUT_M, key + '.png'), crop=False)
    manifest['tiles'][key] = info


def grass(seed, base):
    def d(cv):
        cv.rnd.seed(seed)
        cv.poly([(0, 0), (1, 0), (1, 1), (0, 1)], base, stroke=False)
        for _ in range(18):
            x, y = cv.rnd.uniform(0.08, 0.92), cv.rnd.uniform(0.08, 0.92)
            col = lighter(base, 0.25) if cv.rnd.random() < 0.6 else darker(base, 0.15)
            cv.line((x, y, 0), (x + 0.02, y - 0.01, 4), col, lw=cv.lw * 0.8, alpha=0.8)
        cv.line((0, 0, 0), (1, 0, 0), darker(base, 0.12), lw=cv.lw * 0.5, alpha=0.35)
        cv.line((0, 0, 0), (0, 1, 0), darker(base, 0.12), lw=cv.lw * 0.5, alpha=0.35)
    return d


def water(cv):
    base = hexc('#3f8fc9')
    cv.poly([(0, 0), (1, 0), (1, 1), (0, 1)], base, stroke=False)
    for (x, y) in [(0.3, 0.3), (0.65, 0.55), (0.35, 0.75)]:
        cv.line((x - 0.1, y, 0), (x + 0.1, y, 0), lighter(base, 0.45), lw=cv.lw * 0.9, alpha=0.8)


def sand(cv):
    base = hexc('#e3cf96')
    cv.poly([(0, 0), (1, 0), (1, 1), (0, 1)], base, stroke=False)
    for _ in range(10):
        x, y = cv.rnd.uniform(0.1, 0.9), cv.rnd.uniform(0.1, 0.9)
        cv.ellipse(x, y, 0, 0.015, darker(base, 0.15), stroke=False)


def road(cv):
    base = hexc('#c9a46a')
    cv.poly([(0, 0), (1, 0), (1, 1), (0, 1)], base, stroke=False)
    for _ in range(8):
        x, y = cv.rnd.uniform(0.1, 0.9), cv.rnd.uniform(0.1, 0.9)
        cv.ellipse(x, y, 0, cv.rnd.uniform(0.03, 0.06), mix(base, hexc('#9a9a9a'), 0.5), alpha=0.9)


def highlight(color, alpha):
    def d(cv):
        cv.poly([(0.03, 0.03), (0.97, 0.03), (0.97, 0.97), (0.03, 0.97)], color, alpha=alpha, lw=cv.lw * 1.5)
    return d


def decor(key, draw, top=110):
    cv = Canvas(1, 1, top=top, S=S)
    draw(cv)
    manifest['decor'][key] = cv.save(os.path.join(OUT_M, key + '.png'))


if __name__ == '__main__':
    for t in (1, 2, 3):
        for f in (castle, town_hall, lumber_mill, farm, quarry, iron_mine, warehouse, house, barracks,
                  blacksmith, academy, hero_hall, infirmary, arrow_tower, wall):
            f(t)
    for n in (1, 2, 3):
        scaffold(n); foundation(n)
    tile('grass_1', grass(1, hexc('#7fbf4d'))); tile('grass_2', grass(2, hexc('#86c653'))); tile('grass_3', grass(3, hexc('#79b848')))
    tile('water', water); tile('sand', sand); tile('road', road)
    tile('hl_ok', highlight(hexc('#8fff6a'), 0.45)); tile('hl_bad', highlight(hexc('#ff5a4a'), 0.5)); tile('hl_sel', highlight(hexc('#ffe08a'), 0.45))
    decor('tree_1', lambda cv: cv.tree(0.5, 0.5, 1.0))
    decor('tree_2', lambda cv: cv.tree(0.5, 0.5, 0.85, hexc('#4f9a3a')))
    decor('pine_1', lambda cv: cv.tree(0.5, 0.5, 1.0, hexc('#2f7a3a'), kind='pine'), top=140)
    def rocks(cv):
        cv.ellipse(0.55, 0.55, 0, 0.36, (0, 0, 0), alpha=0.18, stroke=False)
        cv.blob(0.4, 0.42, 14, 0.3, hexc('#9a9ea8'), squash=0.7)
        cv.blob(0.68, 0.6, 8, 0.2, hexc('#8a8e98'), squash=0.7)
        cv.blob(0.38, 0.72, 5, 0.14, hexc('#a7abb5'), squash=0.7)
    decor('rock_1', rocks, top=60)
    def bush(cv):
        cv.ellipse(0.52, 0.52, 0, 0.26, (0, 0, 0), alpha=0.16, stroke=False)
        for (dx, dy, z, r) in [(-0.1, -0.06, 10, 0.16), (0.12, -0.1, 10, 0.15), (0.0, 0.08, 9, 0.17), (0.02, -0.02, 18, 0.14)]:
            cv.blob(0.5 + dx, 0.5 + dy, z, r, hexc('#4f9a3a'))
    decor('bush_1', bush, top=50)
    decor('flowers_1', lambda cv: [cv.ellipse(x, y, 2, 0.035, c, stroke=False) for (x, y, c) in [(0.3, 0.4, hexc('#ff6a8a')), (0.6, 0.35, hexc('#ffd84a')), (0.45, 0.6, hexc('#ffffff')), (0.7, 0.65, hexc('#ff6a8a')), (0.35, 0.7, hexc('#9a7aff'))]], top=20)
    out = os.path.join(ROOT, 'src/data/art'); os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    print('buildings', len(manifest['buildings']), 'tiles', len(manifest['tiles']), 'decor', len(manifest['decor']), 'overlays', len(manifest['overlays']))
