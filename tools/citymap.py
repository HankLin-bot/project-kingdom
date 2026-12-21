"""生成主城地图（确定性随机）。输出 src/data/maps/main_city.json
地形字符：. 草地  b 灌木  f 花  ~ 水  : 沙滩  = 道路  T 阔叶树  P 松树  R 岩石
可建造：. b f（灌木和花被建筑覆盖时隐藏）
"""
import json, random, sys, os, math

ROOT = sys.argv[1] if len(sys.argv) > 1 else '.'
N = 24
rnd = random.Random(20261221)
g = [['.' for _ in range(N)] for _ in range(N)]

# 森林边界（厚度 1–3 格，不规则）
for r in range(N):
    for c in range(N):
        d = min(r, c, N - 1 - r, N - 1 - c)
        depth = 1.6 + 1.2 * math.sin(r * 0.7 + c * 0.4) + rnd.random() * 0.8
        if d < depth:
            g[r][c] = 'P' if rnd.random() < 0.45 else 'T'

# 湖（右上方：列大、行小）
lc, lr = 18.0, 5.0
for r in range(N):
    for c in range(N):
        dist = math.hypot((c - lc) / 3.4, (r - lr) / 2.6)
        if dist < 1.0: g[r][c] = '~'
        elif dist < 1.35 and g[r][c] not in '~': g[r][c] = ':'

# 道路：城堡城门（左面，行方向）向左下延伸；另一条沿列方向
for r in range(13, N):
    g[r][11] = '='
for c in range(13, N):
    g[11][c] = '='
g[12][11] = '='
g[11][12] = '='

# 零散岩石、灌木、花
for _ in range(10):
    c, r = rnd.randrange(3, N - 3), rnd.randrange(3, N - 3)
    if g[r][c] == '.' and not (8 <= c <= 14 and 8 <= r <= 14): g[r][c] = 'R'
for _ in range(26):
    c, r = rnd.randrange(2, N - 2), rnd.randrange(2, N - 2)
    if g[r][c] == '.': g[r][c] = rnd.choice('bff')

# 起始建筑（左上角坐标）
start = [
    {'buildingId': 'castle', 'col': 9, 'row': 9},
    {'buildingId': 'house', 'col': 8, 'row': 13},
    {'buildingId': 'house', 'col': 13, 'row': 13},
    {'buildingId': 'farm', 'col': 6, 'row': 9},
    {'buildingId': 'lumber_mill', 'col': 13, 'row': 7},
]
for s in start:  # 起始建筑下方清理为草地
    w = 3 if s['buildingId'] == 'castle' else (1 if s['buildingId'] == 'house' else 2)
    for r in range(s['row'], s['row'] + w):
        for c in range(s['col'], s['col'] + w):
            assert g[r][c] != '=', (s, c, r)
            g[r][c] = '.'

out = {'id': 'main_city', 'cols': N, 'rows': N, 'terrain': [''.join(row) for row in g], 'start_buildings': start}
os.makedirs(os.path.join(ROOT, 'src/data/maps'), exist_ok=True)
with open(os.path.join(ROOT, 'src/data/maps/main_city.json'), 'w') as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print('\n'.join(out['terrain']))
