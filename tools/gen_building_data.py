"""生成每栋建筑的独立配置文件 src/data/buildings/<building_id>.json。
数值由公式生成，调整平衡时改这里的参数后重新运行：python3 tools/gen_building_data.py .

字段（每个等级）：
  level, upgrade_cost{资源:数量}（升到该级的费用，1 级 = 建造费用）, upgrade_duration（秒）,
  production_type, production_rate（每小时，满员满效率）, workers（工作岗位）,
  storage{资源:容量}, population（居住容量）, heal_slots（同时治疗人数）
"""
import json, os, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else '.'
OUT = os.path.join(ROOT, 'src/data/buildings')

COST_GROWTH = 1.5
TIME_GROWTH = 1.65
RATE_GROWTH = 1.22


def r(x, step=5):
    return int(round(x / step) * step) if x >= 20 else int(round(x))


B = {
    # id: 名称, 类别, 占地, 解锁城镇等级, 数量上限, 可拆除, 最高等级, 1级建造时间(秒), 1级费用, 描述, 额外
    'castle':      ('城堡', 'core', 3, 1, 1, False, 10, 0, {}, '王国核心，等级决定城镇等级和其他建筑的等级上限',
                    {'storage': (1000, 1.3), 'gold_storage': (2000, 1.3), 'population': (4, 0), 'production': ('gold', 30), 'upgrade_base': {'wood': 400, 'stone': 250, 'gold': 200}, 'iron_from': (3, 50), 'upgrade_time': 60}),
    'town_hall':   ('市政厅', 'core', 2, 1, 1, False, 10, 30, {'wood': 200, 'stone': 100, 'gold': 50}, '征收税金（金币），升级城堡需要市政厅达到要求等级',
                    {'production': ('gold', 60), 'workers': 1}),
    'lumber_mill': ('伐木场', 'resource', 2, 1, 2, True, 10, 20, {'wood': 50, 'stone': 20}, '生产木材，需要工人',
                    {'production': ('wood', 120), 'workers': 2}),
    'farm':        ('农场', 'resource', 2, 1, 2, True, 10, 20, {'wood': 80, 'stone': 10}, '生产粮食，居民每小时都要吃粮食',
                    {'production': ('food', 140), 'workers': 2}),
    'quarry':      ('采石场', 'resource', 2, 1, 2, True, 10, 30, {'wood': 120, 'food': 40}, '生产石料，需要工人',
                    {'production': ('stone', 90), 'workers': 2}),
    'iron_mine':   ('铁矿场', 'resource', 2, 2, 2, True, 10, 40, {'wood': 200, 'stone': 120}, '生产铁矿，需要工人',
                    {'production': ('iron', 50), 'workers': 2}),
    'warehouse':   ('仓库', 'economy', 2, 1, 2, True, 10, 25, {'wood': 150, 'stone': 80}, '提高木材、粮食、石料、铁矿和金币的存储上限',
                    {'storage': (1500, 1.35), 'gold_storage': (500, 1.35)}),
    'house':       ('民居', 'economy', 1, 1, 8, True, 10, 10, {'wood': 60, 'stone': 20}, '增加人口容量，有空房时新居民会陆续搬来',
                    {'population': (4, 2)}),
    'barracks':    ('兵营', 'military', 2, 2, 1, True, 10, 40, {'wood': 250, 'stone': 150, 'iron': 30}, '训练步兵、弓箭手、骑兵，升级可提高军队容量和出战人数', {}),
    'blacksmith':  ('铁匠铺', 'military', 2, 3, 1, True, 10, 40, {'wood': 200, 'stone': 200, 'iron': 60}, '制造装备（Phase 5 开放）', {'workers': 1}),
    'academy':     ('学院', 'development', 2, 3, 1, True, 10, 45, {'wood': 300, 'stone': 250, 'gold': 100}, '研究经济、军事、防御、发展四类科技，等级越高能研究的科技越多、越快', {}),
    'hero_hall':   ('英雄大厅', 'development', 2, 2, 1, True, 10, 45, {'wood': 300, 'stone': 200, 'gold': 150}, '招募与培养英雄（Phase 5 开放）', {}),
    'infirmary':   ('医务室', 'economy', 1, 2, 2, True, 10, 20, {'wood': 120, 'stone': 60, 'food': 50}, '治疗生病的居民，需要医生',
                    {'workers': 1, 'heal_slots': True}),
    'arrow_tower': ('防御塔', 'defense', 1, 2, 6, True, 10, 25, {'wood': 150, 'stone': 80}, '城镇防御（Phase 4 塔防战斗中使用）', {}),
    'wall':        ('城墙', 'defense', 1, 1, 40, True, 10, 5, {'wood': 10, 'stone': 20}, '阻挡敌人，可翻转方向', {}),
}

os.makedirs(OUT, exist_ok=True)
for f in os.listdir(OUT):
    if f.endswith('.json'): os.remove(os.path.join(OUT, f))

for bid, (name, cat, fp, unlock, maxc, removable, maxlv, t1, cost1, desc, ex) in B.items():
    levels = []
    for lv in range(1, maxlv + 1):
        if bid == 'castle':
            cost = {} if lv == 1 else {k: r(v * COST_GROWTH ** (lv - 2)) for k, v in ex['upgrade_base'].items()}
            ilv, ibase = ex['iron_from']
            if lv >= ilv: cost['iron'] = r(ibase * COST_GROWTH ** (lv - ilv))
            dur = 0 if lv == 1 else int(ex['upgrade_time'] * TIME_GROWTH ** (lv - 2))
        else:
            cost = {k: r(v * COST_GROWTH ** (lv - 1)) for k, v in cost1.items()}
            dur = int(max(5, t1) * TIME_GROWTH ** (lv - 1)) if lv > 1 else t1
        d = {'level': lv, 'upgrade_cost': cost, 'upgrade_duration': dur}
        if 'production' in ex:
            typ, base = ex['production']
            d['production_type'] = typ
            d['production_rate'] = r(base * RATE_GROWTH ** (lv - 1))
        else:
            d['production_type'] = None
            d['production_rate'] = 0
        if 'workers' in ex:
            d['workers'] = ex['workers'] + (lv - 1) // 2 if ex['workers'] > 1 else ex['workers'] + (lv - 1) // 4
        if 'storage' in ex:
            base, g = ex['storage']
            gb, gg = ex['gold_storage']
            s = r(base * g ** (lv - 1), 50)
            d['storage'] = {'wood': s, 'food': s, 'stone': s, 'iron': s, 'gold': r(gb * gg ** (lv - 1), 50)}
        if 'population' in ex:
            base, inc = ex['population']
            d['population'] = base + inc * (lv - 1) + (2 * (lv - 1) if bid == 'castle' else 0)
        if ex.get('heal_slots'):
            d['heal_slots'] = 1 + lv
        levels.append(d)
    cfg = {
        'building_id': bid, 'building_name': name, 'category': cat,
        'width': fp, 'height': fp, 'footprint': [fp, fp],
        'max_level': maxlv, 'max_count': maxc, 'removable': removable,
        'unlock_town_level': unlock,
        'unlock_condition': {'town_level': unlock},
        'sprite_id': bid,
        'build_time': t1,
        'desc': desc,
        'levels': levels,
    }
    with open(os.path.join(OUT, f'{bid}.json'), 'w') as fh:
        json.dump(cfg, fh, ensure_ascii=False, indent=1)
print('wrote', len(B), 'files')
print(json.dumps(json.load(open(os.path.join(OUT, 'farm.json')))['levels'][:3], ensure_ascii=False))
