"""生成世界地图（src/data/world.json）与任务（src/data/quests.json）。改数值后重新运行。"""
import json, math, os
ROOT = os.path.join(os.path.dirname(__file__), '..')

HOME = (1200, 1720)
# 战役关卡节点位置（与 WorldMapScene 一致，用来避免重叠）
NODES = {'L1': (1180, 1560), 'L2': (980, 1440), 'L3': (1180, 1300), 'L4': (1420, 1180), 'L5': (1580, 1020), 'L6': (1380, 900),
         'L7': (1160, 800), 'L8': (940, 700), 'L9': (1120, 560), 'L10': (1200, 400)}

REGIONS = [
    # id, 名称, 解锁关卡, 区域中心, 半径（迷雾范围）, 底色
    ('home',   '王国领地', None,  (1200, 1660), (430, 170), '#8fbf5d'),
    ('plains', '翡翠平原', 'L1',  (1000, 1380), (480, 200), '#9fcf6d'),
    ('forest', '暗影森林', 'L3',  (1460, 1000), (480, 230), '#3f7a3a'),
    ('canyon', '赤岩峡谷', 'L6',  (1000, 560),  (520, 260), '#c8784a'),
]

# 资源点：id, 名称, 区域, 位置, 资源, 储量, 采集秒数, 枯竭后恢复分钟
RES = [
    ('r_wood1', '林场', 'home', (930, 1700), 'wood', 600, 60, 20),
    ('r_food1', '麦田', 'home', (1480, 1690), 'food', 600, 60, 20),
    ('r_stone1', '碎石坡', 'plains', (760, 1420), 'stone', 900, 90, 30),
    ('r_wood2', '橡树林', 'plains', (1340, 1460), 'wood', 1200, 90, 30),
    ('r_gold1', '小金矿', 'plains', (820, 1280), 'gold', 500, 120, 40),
    ('r_iron1', '铁矿脉', 'forest', (1700, 1100), 'iron', 450, 120, 40),
    ('r_wood3', '古木林', 'forest', (1220, 1040), 'wood', 2000, 120, 40),
    ('r_food2', '蘑菇谷', 'forest', (1640, 860), 'food', 1600, 120, 40),
    ('r_iron2', '赤铁矿', 'canyon', (700, 640), 'iron', 900, 150, 60),
    ('r_gold2', '沙金河', 'canyon', (1340, 640), 'gold', 1200, 150, 60),
    ('r_stone2', '岩石场', 'canyon', (840, 820), 'stone', 2000, 150, 60),
]
# 战斗目标：id, 名称, 类型, 区域, 位置, 敌方战力, 奖励, 恢复分钟（None = 只能击败一次）, 掉落装备
FIGHT = [
    ('m1', '哥布林营地', 'monster', 'plains', (1380, 1600), 140, {'wood': 200, 'food': 200, 'gold': 60}, 20, None),
    ('m2', '狼人巢穴', 'monster', 'plains', (720, 1560), 260, {'wood': 300, 'stone': 200, 'gold': 100}, 20, None),
    ('m3', '蜘蛛洞', 'monster', 'forest', (1760, 1260), 420, {'food': 400, 'iron': 60, 'gold': 150}, 25, None),
    ('m4', '树精林', 'monster', 'forest', (1180, 900), 600, {'wood': 600, 'iron': 80, 'gold': 200}, 25, None),
    ('m5', '石像鬼崖', 'monster', 'canyon', (1440, 760), 950, {'stone': 600, 'iron': 120, 'gold': 300}, 30, None),
    ('rb1', '叛军营寨', 'rebel', 'forest', (1560, 1160), 720, {'gold': 400, 'iron': 100, 'gem': 5}, 60, None),
    ('rb2', '叛军要塞', 'rebel', 'canyon', (640, 480), 1300, {'gold': 700, 'iron': 200, 'gem': 10}, 60, None),
    ('e1', '黑铁骑士', 'elite', 'forest', (1820, 960), 1050, {'gold': 500, 'gem': 15}, 120, 'chainmail'),
    ('e2', '巨魔酋长', 'elite', 'canyon', (960, 380), 1700, {'gold': 800, 'gem': 20}, 120, 'silver_ring'),
    ('b1', '峡谷魔王', 'boss', 'canyon', (1420, 330), 2600, {'gold': 2000, 'iron': 400, 'gem': 100}, None, 'crown_gem'),
]
# 特殊区域（派英雄探索，只能一次）：id, 名称, 区域, 位置, 探索秒数, 奖励, 说明
SPECIAL = [
    ('s1', '古代遗迹', 'plains', (600, 1300), 120, {'gem': 30, 'gold': 300}, '残破的石柱间也许埋着先王的宝藏'),
    ('s2', '精灵泉', 'forest', (1880, 1120), 180, {'gem': 30, 'food': 800}, '泉水能治愈所有伤兵'),
    ('s3', '龙骨坑', 'canyon', (560, 780), 240, {'gem': 50, 'iron': 300}, '传说中巨龙倒下的地方'),
]

pts = [('home', HOME)] + list(NODES.items())
nodes = []
for (i, n, reg, p, res, amt, sec, rsp) in RES:
    nodes.append({'id': i, 'name': n, 'kind': 'resource', 'region': reg, 'x': p[0], 'y': p[1], 'resource': res, 'amount': amt, 'work_sec': sec, 'respawn_min': rsp})
for (i, n, k, reg, p, pw, rw, rsp, drop) in FIGHT:
    nodes.append({'id': i, 'name': n, 'kind': k, 'region': reg, 'x': p[0], 'y': p[1], 'power': pw, 'reward': rw, 'respawn_min': rsp, 'drop': drop})
for (i, n, reg, p, sec, rw, desc) in SPECIAL:
    nodes.append({'id': i, 'name': n, 'kind': 'ruins', 'region': reg, 'x': p[0], 'y': p[1], 'work_sec': sec, 'reward': rw, 'desc': desc, 'heal_wounded': i == 's2'})
# 不允许重叠
allp = pts + [(n['id'], (n['x'], n['y'])) for n in nodes]
for a in range(len(allp)):
    for b in range(a + 1, len(allp)):
        d = math.dist(allp[a][1], allp[b][1])
        assert d >= 95, (allp[a][0], allp[b][0], d)

world = {
    'home': {'x': HOME[0], 'y': HOME[1]},
    'regions': [{'id': i, 'name': n, 'unlock': u, 'x': c[0], 'y': c[1], 'rx': r[0], 'ry': r[1], 'color': col} for (i, n, u, c, r, col) in REGIONS],
    'nodes': nodes,
    'march': {'px_per_sec': 9, 'base_speed': 1.2, 'max_marches': 2, 'max_marches_castle5': 3,
              'carry': {'infantry': 40, 'archer': 30, 'cavalry': 70, 'hero': 100}},
    'kind_names': {'resource': '资源点', 'monster': '野怪营地', 'rebel': '叛军营地', 'elite': '精英敌人', 'boss': '首领', 'ruins': '特殊区域'},
}
json.dump(world, open(os.path.join(ROOT, 'src/data/world.json'), 'w'), ensure_ascii=False, indent=1)

# ---------------- 任务 ----------------
def q(id, type, cat, title, cond, reward, **kw):
    d = {'id': id, 'type': type, 'category': cat, 'title': title, 'cond': cond, 'reward': reward}
    d.update(kw); return d
B = lambda b, n: {'kind': 'building_count', 'building': b, 'count': n}
BL = lambda b, n: {'kind': 'building_level', 'building': b, 'level': n}
C = lambda c, n: {'kind': 'counter', 'counter': c, 'count': n}
LV = lambda l: {'kind': 'level_clear', 'level': l}
S = lambda k, n: {'kind': k, 'count': n}

main = [
    ('建造', '建造一座采石场', B('quarry', 1), {'stone': 120, 'gold': 50}),
    ('建造', '建造第 3 座民居', B('house', 3), {'wood': 200, 'food': 100}),
    ('建造', '建造市政厅', B('town_hall', 1), {'gold': 150, 'gem': 5}),
    ('战斗', '通过战役第 1 关', LV('L1'), {'gold': 100, 'gem': 10}),
    ('建造', '城堡升到 2 级', BL('castle', 2), {'wood': 300, 'stone': 200, 'gem': 10}),
    ('建造', '把农场升到 2 级', BL('farm', 2), {'wood': 150, 'food': 150}),
    ('建造', '建造仓库', B('warehouse', 1), {'wood': 200, 'stone': 150}),
    ('英雄', '建造英雄大厅', B('hero_hall', 1), {'gold': 300}),
    ('战斗', '通过战役第 2 关', LV('L2'), {'gold': 200, 'gem': 10}),
    ('英雄', '招募第 2 名英雄', S('heroes', 2), {'food': 300, 'gold': 200}),
    ('军事', '建造兵营', B('barracks', 1), {'food': 300, 'wood': 200}),
    ('军事', '训练 10 名士兵', C('trained', 10), {'food': 300, 'iron': 50}),
    ('收集', '在世界地图采集一次资源', C('gathers', 1), {'gold': 200, 'gem': 5}),
    ('战斗', '击败 1 个野怪营地', C('monsters', 1), {'iron': 80, 'gem': 10}),
    ('建造', '城堡升到 3 级', BL('castle', 3), {'stone': 400, 'iron': 80, 'gem': 15}),
    ('科技', '建造学院', B('academy', 1), {'gold': 300}),
    ('科技', '完成 3 次科技研究', C('researched', 3), {'gold': 300, 'gem': 10}),
    ('战斗', '通过战役第 3 关（解锁暗影森林）', LV('L3'), {'gold': 300, 'gem': 15}),
    ('英雄', '建造铁匠铺', B('blacksmith', 1), {'iron': 120}),
    ('英雄', '打造 1 件装备', C('crafted', 1), {'gold': 300, 'gem': 10}),
    ('英雄', '任意英雄达到 10 级', S('hero_level', 10), {'gold': 400, 'gem': 15}),
    ('收集', '在世界地图累计采集 3000 资源', C('gathered', 3000), {'gold': 400, 'gem': 15}),
    ('战斗', '通过战役第 5 关', LV('L5'), {'gold': 500, 'gem': 20}),
    ('战斗', '击败 1 个叛军营地', C('rebels', 1), {'iron': 200, 'gem': 20}),
    ('建造', '城堡升到 5 级', BL('castle', 5), {'stone': 800, 'iron': 200, 'gem': 30}),
    ('建造', '居民达到 25 人', S('residents', 25), {'food': 800, 'gem': 20}),
    ('战斗', '通过战役第 7 关', LV('L7'), {'gold': 800, 'gem': 30}),
    ('战斗', '击败 1 个精英敌人', C('elites', 1), {'gold': 800, 'gem': 30}),
    ('战斗', '通过战役第 10 关', LV('L10'), {'gold': 1500, 'gem': 50}),
    ('战斗', '击败峡谷魔王', C('bosses', 1), {'gold': 3000, 'gem': 100}),
]
CAT = {'建造': 'building', '战斗': 'battle', '收集': 'collect', '英雄': 'hero', '军事': 'military', '科技': 'tech'}
quests = [q(f'main_{i + 1:02d}', 'main', CAT[c], t, cond, r) for i, (c, t, cond, r) in enumerate(main)]

side = [
    ('收集', '探索一处特殊区域', C('explored', 1), {'gem': 20}, 13),
    ('战斗', '击败 5 个野怪营地', C('monsters', 5), {'gold': 500, 'gem': 15}, 14),
    ('战斗', '累计获得 15 颗战役星', S('stars', 15), {'gem': 30}, 9),
    ('科技', '完成 10 次科技研究', C('researched', 10), {'gold': 600, 'gem': 20}, 17),
    ('军事', '拥有 30 名健康士兵', S('soldiers', 30), {'food': 600, 'gem': 15}, 12),
    ('建造', '建造 4 座箭塔', B('arrow_tower', 4), {'stone': 400, 'gem': 10}, 6),
    ('建造', '升级建筑 20 次', C('upgrades', 20), {'gold': 500, 'gem': 15}, 6),
    ('英雄', '拥有 4 名英雄', S('heroes', 4), {'gold': 800, 'gem': 20}, 10),
    ('收集', '在世界地图采集 500 铁矿', C('gathered_iron', 500), {'iron': 300, 'gem': 15}, 18),
    ('收集', '解锁赤岩峡谷', {'kind': 'region', 'region': 'canyon'}, {'gold': 600, 'gem': 20}, 18),
]
quests += [q(f'side_{i + 1:02d}', 'side', CAT[c], t, cond, r, after=after) for i, (c, t, cond, r, after) in enumerate(side)]

ach = [
    ('战斗', '初露锋芒：击败 100 个敌人', C('kills', 100), {'gem': 10}),
    ('战斗', '百战老兵：击败 1000 个敌人', C('kills', 1000), {'gem': 30}),
    ('战斗', '传奇统帅：击败 5000 个敌人', C('kills', 5000), {'gem': 80}),
    ('战斗', '常胜将军：赢得 10 场塔防战斗', C('battles_won', 10), {'gem': 15}),
    ('战斗', '战无不胜：赢得 50 场塔防战斗', C('battles_won', 50), {'gem': 40}),
    ('战斗', '完美防守：30 颗战役星（全部三星）', S('stars', 30), {'gem': 60}),
    ('战斗', '猎手：击败 20 个野怪营地', C('monsters', 20), {'gem': 30}),
    ('战斗', '屠魔者：击败 5 个精英敌人', C('elites', 5), {'gem': 40}),
    ('收集', '勤劳的王国：世界地图采集 10000 资源', C('gathered', 10000), {'gem': 20}),
    ('收集', '富甲一方：世界地图采集 50000 资源', C('gathered', 50000), {'gem': 50}),
    ('收集', '探险家：探索全部 3 处特殊区域', C('explored', 3), {'gem': 30}),
    ('军事', '练兵有方：累计训练 100 名士兵', C('trained', 100), {'gem': 20}),
    ('军事', '王国之盾：王国总战力达到 5000', S('power', 5000), {'gem': 50}),
    ('科技', '博学：科技总等级达到 30', S('tech_total', 30), {'gem': 40}),
    ('英雄', '群英荟萃：拥有全部 6 名英雄', S('heroes', 6), {'gem': 50}),
    ('英雄', '传奇英雄：任意英雄达到 30 级', S('hero_level', 30), {'gem': 40}),
    ('英雄', '工匠：打造 5 件装备', C('crafted', 5), {'gem': 20}),
    ('建造', '王都：城堡升到 10 级', BL('castle', 10), {'gem': 100}),
    ('建造', '人丁兴旺：居民达到 50 人', S('residents', 50), {'gem': 40}),
    ('建造', '大兴土木：升级建筑 100 次', C('upgrades', 100), {'gem': 40}),
]
quests += [q(f'ach_{i + 1:02d}', 'achievement', CAT[c], t, cond, r) for i, (c, t, cond, r) in enumerate(ach)]

daily = [
    ('建造', '每日登录', C('logins', 1), {'gold': 100}),
    ('战斗', '赢得 1 场塔防战斗', C('battles_won', 1), {'gold': 150, 'gem': 3}),
    ('建造', '升级 1 次建筑', C('upgrades', 1), {'wood': 200, 'stone': 100}),
    ('军事', '训练 5 名士兵', C('trained', 5), {'food': 200}),
    ('收集', '在世界地图采集 1 次', C('gathers', 1), {'gold': 150}),
    ('战斗', '击败 1 个野怪营地', C('monsters', 1), {'gem': 5}),
    ('科技', '完成 1 次科技研究', C('researched', 1), {'gold': 150, 'gem': 2}),
    ('战斗', '击败 50 个敌人', C('kills', 50), {'gold': 200}),
]
quests += [q(f'daily_{i + 1:02d}', 'daily', CAT[c], t, cond, r) for i, (c, t, cond, r) in enumerate(daily)]
json.dump({'daily_count': 5, 'quests': quests}, open(os.path.join(ROOT, 'src/data/quests.json'), 'w'), ensure_ascii=False, indent=1)
print('nodes', len(nodes), 'quests', {t: sum(1 for x in quests if x['type'] == t) for t in ('main', 'side', 'achievement', 'daily')})
