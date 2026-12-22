"""生成塔防数据：敌人、防御设施、战斗地图、关卡。
python3 tools/gen_battle_data.py .

地图采用“竖屏友好”的斜带布局：等距网格中 |col-row| ≤ K 的斜带在屏幕上是竖直的长条，
敌人从屏幕上方出生，沿道路走到下方的城门。
坐标：u = col - row（屏幕水平方向），v = col + row（屏幕竖直方向）。
"""
import json, math, os, random, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else '.'
D = lambda *p: os.path.join(ROOT, 'src/data', *p)


def dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)


# ---------------- 敌人（字段名按需求文档） ----------------
ENEMIES = {
    'footman': dict(name='兽人步兵', ENEMY_TYPE='normal', HP=80, ATK=8, DEF=10, MOVE_SPEED=1.0, ATTACK_RANGE=0.6, ATTACK_SPEED=1.0, REWARD=8, lives=1,
                    desc='最常见的敌人，数量多'),
    'runner': dict(name='哥布林斥候', ENEMY_TYPE='fast', HP=50, ATK=5, DEF=0, MOVE_SPEED=1.9, ATTACK_RANGE=0.6, ATTACK_SPEED=1.2, REWARD=7, lives=1,
                   desc='移动很快，血量低'),
    'brute': dict(name='食人魔', ENEMY_TYPE='heavy', HP=320, ATK=30, DEF=40, MOVE_SPEED=0.6, ATTACK_RANGE=0.7, ATTACK_SPEED=0.7, REWARD=25, lives=2,
                  desc='血厚、护甲高，适合用弩塔和魔法塔对付'),
    'archer': dict(name='兽人弓手', ENEMY_TYPE='ranged', HP=70, ATK=7, DEF=5, MOVE_SPEED=0.9, ATTACK_RANGE=2.6, ATTACK_SPEED=0.5, REWARD=10, lives=1,
                   desc='会停下来射击射程内的防御塔'),
    'elite': dict(name='黑铁骑士', ENEMY_TYPE='elite', HP=260, ATK=24, DEF=30, MOVE_SPEED=0.9, ATTACK_RANGE=0.7, ATTACK_SPEED=1.0, REWARD=28, lives=2,
                  shield=0.5, desc='重盾：物理伤害减半，魔法伤害不受影响'),
    'boss': dict(name='兽人军阀', ENEMY_TYPE='boss', HP=2600, ATK=60, DEF=35, MOVE_SPEED=0.5, ATTACK_RANGE=0.8, ATTACK_SPEED=0.8, REWARD=200, lives=10,
                 summon={'enemy': 'footman', 'count': 2, 'every': 10}, desc='首领：每 10 秒召唤两名步兵，抵达城门扣 10 点耐久'),
}

# ---------------- 防御设施 ----------------
TOWERS = {
    'arrow': dict(name='箭塔', placement='tower', damage_type='physical', desc='单体远程攻击，射速快',
                  levels=[dict(cost=60, damage=17, interval=0.8, range=3.2, hp=310), dict(cost=60, damage=27, interval=0.75, range=3.4, hp=420), dict(cost=90, damage=39, interval=0.7, range=3.7, hp=560)]),
    'ballista': dict(name='弩塔', placement='tower', damage_type='physical', desc='高伤害、射程远、射速慢，专克重甲',
                     levels=[dict(cost=110, damage=67, interval=2.0, range=4.2, hp=340, pierce_def=0.5), dict(cost=90, damage=105, interval=1.9, range=4.5, hp=450, pierce_def=0.5), dict(cost=130, damage=161, interval=1.8, range=4.8, hp=590, pierce_def=0.5)]),
    'cannon': dict(name='炮塔', placement='tower', damage_type='physical', desc='范围伤害，适合对付成群的敌人',
                   levels=[dict(cost=130, damage=42, interval=2.4, range=3.0, splash=1.1, hp=360), dict(cost=110, damage=67, interval=2.3, range=3.2, splash=1.25, hp=480), dict(cost=150, damage=101, interval=2.2, range=3.4, splash=1.4, hp=630)]),
    'mage': dict(name='魔法塔', placement='tower', damage_type='magic', desc='魔法伤害无视护甲和盾牌，命中后减速',
                 levels=[dict(cost=120, damage=31, interval=1.4, range=3.0, hp=280, hit_slow=0.25, hit_slow_time=1.2), dict(cost=100, damage=48, interval=1.3, range=3.2, hp=380, hit_slow=0.3, hit_slow_time=1.4), dict(cost=140, damage=73, interval=1.2, range=3.5, hp=500, hit_slow=0.35, hit_slow_time=1.6)]),
    'barricade': dict(name='路障', placement='path', damage_type='none', desc='放在道路上，经过的敌人大幅减速',
                      levels=[dict(cost=40, slow=0.45, radius=0.9, hp=1), dict(cost=40, slow=0.55, radius=1.0, hp=1), dict(cost=60, slow=0.65, radius=1.1, hp=1)]),
    'wall': dict(name='城墙', placement='path', damage_type='none', desc='放在道路上挡住敌人，敌人必须先把它打破',
                 levels=[dict(cost=60, hp=300), dict(cost=60, hp=520), dict(cost=90, hp=820)]),
}

# ---------------- 地图 ----------------
N = 30
K = 5  # 斜带半宽（格）


def uv_to_cr(u, v):
    return ((v + u) / 2, (v - u) / 2)


def dist_point_seg(p, a, b):
    (px, py), (ax, ay), (bx, by) = p, a, b
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
    qx, qy = ax + t * dx, ay + t * dy
    return math.hypot(px - qx, py - qy)


def make_map(mid, name, theme, paths_uv, vmax, seed, gate_uv):
    rnd = random.Random(seed)
    paths = [[list(uv_to_cr(u, v)) for (u, v) in p] for p in paths_uv]
    grid = [['X' for _ in range(N)] for _ in range(N)]  # X = 地图外（森林/悬崖）
    base = {'grass': '.', 'forest': '.', 'canyon': ':'}[theme]
    for r in range(N):
        for c in range(N):
            u, v = c - r, c + r + 1  # 格中心
            if abs(u) <= K and 1 <= v <= vmax:
                grid[r][c] = base
    on_path = set()
    for r in range(N):
        for c in range(N):
            if grid[r][c] == 'X': continue
            p = (c + 0.5, r + 0.5)
            d = min(dist_point_seg(p, a, b) for path in paths for a, b in zip(path, path[1:]))
            if d < 0.62:
                grid[r][c] = '='; on_path.add((c, r))
    # 防御塔空地：离道路 0.9–1.9 格
    cands = []
    for r in range(N):
        for c in range(N):
            if grid[r][c] not in '.:': continue
            p = (c + 0.5, r + 0.5)
            d = min(dist_point_seg(p, a, b) for path in paths for a, b in zip(path, path[1:]))
            if 0.9 <= d <= 1.75: cands.append((c, r, d))
    rnd.shuffle(cands)
    cands.sort(key=lambda x: x[2])
    spots = []
    for (c, r, d) in cands:
        if all(math.hypot(c - s['col'], r - s['row']) >= 2.2 for s in spots):
            spots.append({'id': f't{len(spots)}', 'col': c, 'row': r, 'kind': 'tower'})
    # 道路上的设施点：每条路沿途 4 个（跳过起点和终点附近）
    pspots = []
    for pi, path in enumerate(paths):
        segs = list(zip(path, path[1:]))
        total = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in segs)
        for k in range(1, 5):
            target = total * (0.18 + k * 0.16)
            acc = 0
            for a, b in segs:
                L = math.hypot(b[0] - a[0], b[1] - a[1])
                if acc + L >= target:
                    t = (target - acc) / L
                    x, y = a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])
                    c, r = int(x), int(y)
                    if (c, r) in on_path and all(math.hypot(c - s['col'], r - s['row']) >= 1.5 for s in pspots):
                        pspots.append({'id': f'p{len(pspots)}', 'col': c, 'row': r, 'kind': 'path', 'path': pi})
                    break
                acc += L
    # 装饰
    for r in range(N):
        for c in range(N):
            if grid[r][c] in '.:' and (c, r) not in {(s['col'], s['row']) for s in spots}:
                near = min(math.hypot(c - s['col'], r - s['row']) for s in spots + pspots) if spots else 9
                if near > 1.2 and rnd.random() < (0.10 if theme != 'canyon' else 0.08):
                    grid[r][c] = 'R' if theme == 'canyon' or rnd.random() < 0.2 else rnd.choice('bfT')
    gate = list(uv_to_cr(*gate_uv))
    return {'id': mid, 'name': name, 'theme': theme, 'cols': N, 'rows': N, 'terrain': [''.join(row) for row in grid],
            'paths': [[[round(x, 3), round(y, 3)] for x, y in p] for p in paths], 'spots': spots + pspots, 'gate': gate}


MAPS = [
    make_map('plains', '翡翠平原', 'grass', [[(0, 1), (0, 6), (3.5, 10), (3.5, 15), (-3.5, 21), (-3.5, 27), (2.5, 32), (2.5, 37), (0, 41), (0, 46)]], 46, 11, (0, 46)),
    make_map('forest', '暗影森林', 'forest', [
        [(-3.5, 1), (-3.5, 7), (0, 12), (0, 18), (3.5, 23), (3.5, 29), (-1, 35), (-1, 40), (0, 44), (0, 48)],
        [(3.5, 1), (3.5, 7), (0, 12)]], 48, 22, (0, 48)),
    make_map('canyon', '赤岩峡谷', 'canyon', [
        [(-3.5, 1), (-3.5, 6), (3.5, 11), (3.5, 15), (-3.5, 21), (-3.5, 26), (3, 31), (3, 36), (-2, 41), (-2, 45), (0, 48), (0, 52)],
        [(3.5, 1), (3.5, 6), (-3.5, 11), (-3.5, 15), (3.5, 21)]], 52, 33, (0, 52)),
]
# 第二条路与主路汇合后共用主路的后半段
for m in MAPS:
    if len(m['paths']) > 1:
        main = m['paths'][0]
        join = m['paths'][1][-1]
        # 找到主路上与汇合点重合的折点
        idx = min(range(len(main)), key=lambda i: math.hypot(main[i][0] - join[0], main[i][1] - join[1]))
        m['paths'][1] = m['paths'][1][:-1] + main[idx:]


# ---------------- 关卡 ----------------
def g(enemy, count, interval=1.2, delay=0, path=0):
    return {'enemy': enemy, 'count': count, 'interval': interval, 'delay': delay, 'path': path}


LEVELS = [
    dict(id='L1', name='边境哨所', map='plains', hp_mult=1.0, start_gold=260, lives=20, town_level=1,
         waves=[[g('footman', 6, 1.6)], [g('footman', 8, 1.3), g('runner', 3, 1.0, 6)], [g('footman', 10, 1.1), g('runner', 5, 0.9, 4)]],
         first=dict(gold=200, wood=200, stone=100, gem=5), repeat=dict(gold=60, wood=60, stone=30)),
    dict(id='L2', name='麦田守卫', map='plains', hp_mult=1.05, start_gold=300, lives=20, town_level=1,
         waves=[[g('footman', 8, 1.3)], [g('archer', 4, 1.6), g('footman', 6, 1.2, 3)], [g('runner', 8, 0.8)], [g('footman', 10, 1.0), g('archer', 5, 1.4, 5)]],
         first=dict(gold=250, wood=250, stone=150, gem=5), repeat=dict(gold=75, wood=75, stone=45)),
    dict(id='L3', name='军阀先锋', map='plains', hp_mult=1.15, start_gold=360, lives=20, town_level=1,
         waves=[[g('footman', 10, 1.1)], [g('brute', 2, 4.0), g('footman', 8, 1.0, 2)], [g('archer', 6, 1.2), g('runner', 8, 0.8, 4)], [g('footman', 12, 0.9), g('brute', 3, 3.0, 6)],
                [g('boss', 1, 1, 0), g('footman', 8, 1.5, 4)]],
         boss_hp_mult=0.45, first=dict(gold=400, wood=300, stone=200, iron=50, gem=10), repeat=dict(gold=120, wood=90, stone=60)),
    dict(id='L4', name='林间伏击', map='forest', hp_mult=1.25, start_gold=420, lives=20, town_level=2,
         waves=[[g('footman', 8, 1.2, 0, 0), g('footman', 8, 1.2, 0, 1)], [g('runner', 8, 0.8, 0, 1), g('archer', 5, 1.4, 2, 0)], [g('brute', 3, 3.0, 0, 0), g('footman', 10, 1.0, 2, 1)],
                [g('archer', 8, 1.1, 0, 0), g('runner', 10, 0.7, 3, 1)], [g('brute', 4, 2.5, 0, 1), g('footman', 14, 0.8, 0, 0)]],
         first=dict(gold=450, wood=400, stone=250, iron=80, gem=10), repeat=dict(gold=130, wood=120, stone=75, iron=20)),
    dict(id='L5', name='黑铁来袭', map='forest', hp_mult=1.35, start_gold=480, lives=20, town_level=2,
         waves=[[g('footman', 12, 1.0, 0, 0)], [g('elite', 2, 3.0, 0, 1), g('footman', 8, 1.0, 2, 0)], [g('runner', 12, 0.6, 0, 0), g('archer', 6, 1.2, 0, 1)],
                [g('elite', 4, 2.5, 0, 0), g('brute', 2, 3.5, 3, 1)], [g('footman', 16, 0.7, 0, 1), g('elite', 3, 2.5, 6, 0)]],
         first=dict(gold=500, wood=450, stone=300, iron=100, gem=10), repeat=dict(gold=150, wood=130, stone=90, iron=30)),
    dict(id='L6', name='沼泽长夜', map='forest', hp_mult=1.45, start_gold=540, lives=20, town_level=2,
         waves=[[g('runner', 10, 0.75, 0, 0), g('runner', 6, 0.75, 3, 1)], [g('brute', 4, 2.5, 0, 0), g('archer', 6, 1.2, 0, 1)], [g('elite', 4, 2.0, 0, 1), g('footman', 12, 0.8, 0, 0)],
                [g('archer', 10, 1.0, 0, 0), g('brute', 3, 3.0, 2, 1)], [g('elite', 5, 2.0, 0, 0), g('runner', 14, 0.5, 3, 1)], [g('brute', 6, 2.0, 0, 0), g('footman', 16, 0.7, 0, 1)]],
         first=dict(gold=550, wood=500, stone=350, iron=120, gem=15), repeat=dict(gold=165, wood=150, stone=105, iron=35)),
    dict(id='L7', name='森林之王', map='forest', hp_mult=1.55, start_gold=600, lives=20, town_level=3,
         waves=[[g('footman', 14, 0.9, 0, 0), g('archer', 6, 1.2, 0, 1)], [g('elite', 4, 2.0, 0, 0), g('brute', 3, 3.0, 2, 1)], [g('runner', 16, 0.5, 0, 1), g('archer', 8, 1.0, 2, 0)],
                [g('brute', 5, 2.2, 0, 0), g('elite', 4, 2.2, 2, 1)], [g('footman', 20, 0.6, 0, 0), g('runner', 12, 0.5, 3, 1)],
                [g('boss', 1, 1, 0, 0), g('elite', 3, 3.0, 5, 1), g('footman', 10, 1.2, 6, 0)]],
         boss_hp_mult=0.75, first=dict(gold=700, wood=600, stone=450, iron=150, gem=20), repeat=dict(gold=210, wood=180, stone=135, iron=45)),
    dict(id='L8', name='峡谷入口', map='canyon', hp_mult=1.65, start_gold=660, lives=20, town_level=3,
         waves=[[g('footman', 12, 0.9, 0, 0), g('footman', 12, 0.9, 0, 1)], [g('archer', 10, 1.0, 0, 1), g('brute', 3, 3.0, 2, 0)], [g('elite', 5, 1.8, 0, 0), g('runner', 12, 0.5, 2, 1)],
                [g('brute', 6, 2.0, 0, 1), g('archer', 8, 1.0, 0, 0)], [g('runner', 20, 0.4, 0, 0), g('elite', 4, 2.0, 2, 1)], [g('brute', 6, 1.8, 0, 0), g('elite', 6, 1.8, 0, 1)]],
         first=dict(gold=750, wood=650, stone=500, iron=180, gem=20), repeat=dict(gold=225, wood=195, stone=150, iron=55)),
    dict(id='L9', name='赤岩要塞', map='canyon', hp_mult=1.65, start_gold=720, lives=20, town_level=4,
         waves=[[g('footman', 16, 0.8, 0, 0), g('archer', 8, 1.0, 0, 1)], [g('elite', 4, 2.0, 0, 1), g('brute', 4, 2.4, 2, 0)], [g('runner', 22, 0.4, 0, 0), g('runner', 12, 0.4, 2, 1)],
                [g('brute', 8, 1.8, 0, 0), g('archer', 10, 0.9, 0, 1)], [g('elite', 8, 1.5, 0, 0), g('footman', 16, 0.7, 0, 1)], [g('brute', 6, 1.6, 0, 1), g('elite', 6, 1.6, 0, 0)],
                [g('runner', 20, 0.4, 0, 0), g('brute', 6, 1.6, 2, 1), g('elite', 6, 1.6, 4, 0)]],
         first=dict(gold=850, wood=750, stone=600, iron=220, gem=25), repeat=dict(gold=255, wood=225, stone=180, iron=65)),
    dict(id='L10', name='军阀决战', map='canyon', hp_mult=1.75, start_gold=800, lives=20, town_level=4,
         waves=[[g('footman', 18, 0.7, 0, 0), g('footman', 12, 0.8, 0, 1)], [g('elite', 6, 1.6, 0, 0), g('archer', 10, 0.9, 0, 1)], [g('brute', 8, 1.8, 0, 1), g('runner', 16, 0.5, 0, 0)],
                [g('elite', 8, 1.4, 0, 0), g('brute', 6, 1.8, 0, 1)], [g('runner', 24, 0.35, 0, 0), g('archer', 12, 0.8, 0, 1)], [g('brute', 10, 1.4, 0, 0), g('elite', 8, 1.4, 0, 1)],
                [g('boss', 1, 1, 0, 0), g('elite', 6, 2.0, 4, 1), g('brute', 4, 3.0, 8, 0), g('footman', 16, 0.8, 10, 1)]],
         boss_hp_mult=1.0, first=dict(gold=1200, wood=1000, stone=800, iron=300, gem=50), repeat=dict(gold=360, wood=300, stone=240, iron=90)),
]

if __name__ == '__main__':
    for d in ('enemies', 'towers', 'levels'):
        p = D(d)
        if os.path.isdir(p):
            for f in os.listdir(p):
                if f.endswith('.json'): os.remove(os.path.join(p, f))
    for k, v in ENEMIES.items(): dump(D('enemies', f'{k}.json'), {'enemy_id': k, **v})
    for k, v in TOWERS.items(): dump(D('towers', f'{k}.json'), {'tower_id': k, **v})
    for m in MAPS: dump(D('levels', 'maps', f"{m['id']}.json"), m)
    for i, l in enumerate(LEVELS):
        l = dict(l)
        l['index'] = i + 1
        l['prev'] = LEVELS[i - 1]['id'] if i else None
        l['waves'] = [{'groups': w} for w in l['waves']]
        dump(D('levels', f"{l['id']}.json"), l)
    for m in MAPS:
        print(m['id'], 'spots', sum(1 for s in m['spots'] if s['kind'] == 'tower'), 'path spots', sum(1 for s in m['spots'] if s['kind'] == 'path'))
        rows = m['terrain']
        # 预览：只打印斜带部分
        for r in range(0, N, 2):
            print('   ', rows[r])
        break
