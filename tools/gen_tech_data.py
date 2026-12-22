"""生成科技树（src/data/technologies.json）与兵种（src/data/soldiers/*.json）。改数值后重新运行。"""
import json, os
ROOT = os.path.join(os.path.dirname(__file__), '..')

# (id, 名称, 科技树, 层级, 最高等级, 效果, 每级数值, 前置[(id,等级)], 基础费用, 描述（{v} = 当前总效果）)
T = [
  # 经济
  ('eco_wood',    '伐木技术', 'economy', 1, 5, 'prod_wood',  0.10, [], {'wood': 120, 'food': 80}, '木材产量 +{p}'),
  ('eco_food',    '轮作耕种', 'economy', 1, 5, 'prod_food',  0.10, [], {'wood': 100, 'food': 100}, '粮食产量 +{p}'),
  ('eco_stone',   '采石工艺', 'economy', 2, 5, 'prod_stone', 0.10, [('eco_wood', 1)], {'wood': 160, 'food': 120, 'stone': 60}, '石料产量 +{p}'),
  ('eco_storage', '仓储管理', 'economy', 2, 5, 'storage',    0.10, [('eco_food', 1)], {'wood': 200, 'stone': 100}, '仓库容量 +{p}'),
  ('eco_iron',    '冶炼技术', 'economy', 3, 5, 'prod_iron',  0.10, [('eco_stone', 1)], {'wood': 220, 'stone': 160, 'iron': 40}, '铁矿产量 +{p}'),
  ('eco_build',   '建筑学',   'economy', 3, 5, 'build_time', 0.08, [('eco_wood', 2), ('eco_storage', 1)], {'wood': 260, 'stone': 200, 'gold': 80}, '建造与升级时间 -{p}'),
  # 军事
  ('mil_atk',   '锋利兵刃', 'military', 1, 5, 'soldier_atk',   0.08, [], {'iron': 40, 'gold': 80}, '士兵攻击 +{p}'),
  ('mil_def',   '坚固盾甲', 'military', 2, 5, 'soldier_def',   0.08, [('mil_atk', 1)], {'iron': 60, 'gold': 100}, '士兵护甲 +{p}'),
  ('mil_hp',    '体能训练', 'military', 2, 5, 'soldier_hp',    0.08, [('mil_atk', 1)], {'food': 200, 'gold': 100}, '士兵生命 +{p}'),
  ('mil_train', '军事操典', 'military', 3, 5, 'train_time',    0.10, [('mil_def', 1)], {'wood': 200, 'gold': 150}, '训练时间 -{p}'),
  ('mil_heal',  '战地医术', 'military', 3, 5, 'wounded_rate',  0.10, [('mil_hp', 1)], {'food': 250, 'gold': 150}, '阵亡士兵变为伤兵的比例 +{p}，伤兵恢复速度 +{p2}'),
  # 防御
  ('def_atk',    '精准射击', 'defense', 1, 5, 'tower_dmg',   0.06, [], {'wood': 150, 'gold': 60}, '防御塔伤害 +{p}'),
  ('def_range',  '瞭望术',   'defense', 2, 5, 'tower_range', 0.04, [('def_atk', 1)], {'wood': 200, 'stone': 80, 'gold': 80}, '防御塔射程 +{p}'),
  ('def_wall',   '加固工事', 'defense', 2, 5, 'wall_hp',     0.15, [('def_atk', 1)], {'stone': 200, 'gold': 60}, '城墙与路障耐久 +{p}'),
  ('def_trap',   '陷阱改良', 'defense', 3, 5, 'trap_slow',   0.06, [('def_wall', 1)], {'wood': 240, 'iron': 40, 'gold': 100}, '路障减速效果 +{a}（绝对值）'),
  ('def_castle', '城防体系', 'defense', 3, 5, 'extra_lives', 2,    [('def_wall', 2)], {'stone': 300, 'iron': 60, 'gold': 120}, '战斗中城镇耐久 +{n}'),
  # 发展
  ('dev_eff',     '劳动分工', 'development', 1, 5, 'work_eff',      0.05, [], {'food': 150, 'gold': 60}, '居民工作效率 +{p}，工作疲劳 -{p2}'),
  ('dev_pop',     '城市规划', 'development', 2, 5, 'pop_extra',     2,    [('dev_eff', 1)], {'wood': 220, 'stone': 120}, '人口上限 +{n}'),
  ('dev_offline', '自治管理', 'development', 2, 5, 'offline_hours', 2,    [('dev_eff', 1)], {'food': 200, 'gold': 120}, '离线收益上限 +{n} 小时'),
  ('dev_unlock',  '扩建许可', 'development', 3, 3, 'extra_count',   1,    [('dev_pop', 1)], {'wood': 400, 'stone': 300, 'gold': 200}, '农场、伐木场、采石场、铁矿场、仓库、医务室可多建 {n} 座，民居与箭塔可多建 {n2} 座'),
]
TIME = {1: 120, 2: 240, 3: 420}
techs = []
for i, (tid, name, tree, tier, mx, stat, per, req, cost, desc) in enumerate(T):
    techs.append({
        'tech_id': tid, 'name': name, 'tree': tree, 'tier': tier, 'max_level': mx, 'order': i,
        'effect': {'stat': stat, 'per_level': per},
        'requires': [{'tech_id': r, 'level': l} for r, l in req],
        'academy_level': tier,  # 第 L 级需要学院等级 ≥ academy_level + L - 1
        'base_cost': cost, 'cost_growth': 1.6,
        'base_time': TIME[tier], 'time_growth': 1.75,
        'desc': desc,
    })
json.dump({'trees': {'economy': '经济', 'military': '军事', 'defense': '防御', 'development': '发展'}, 'technologies': techs},
          open(os.path.join(ROOT, 'src/data/technologies.json'), 'w'), ensure_ascii=False, indent=1)

S = [
  # id, 名称, 说明, hp, atk, def, 攻击间隔, 射程, 移速, 阻挡, 费用, 训练秒, 兵营等级, 战力权重
  ('infantry', '步兵', '持盾近战，站在道路上拦住敌人', 150, 12, 10, 1.0, 0.9, 1.2, 1, {'food': 20, 'wood': 10}, 15, 1),
  ('archer',   '弓箭手', '远程射击，不能拦截敌人，要躲在步兵或英雄后面', 80, 11, 3, 1.1, 2.6, 1.2, 0, {'food': 15, 'wood': 25}, 20, 2),
  ('cavalry',  '骑兵', '高生命、高攻击，移动最快', 260, 22, 8, 1.2, 0.9, 2.2, 1, {'food': 40, 'iron': 15, 'gold': 20}, 35, 4),
]
for i, (sid, name, desc, hp, atk, df, iv, rng, spd, blk, cost, t, bl) in enumerate(S):
    json.dump({
        'soldier_id': sid, 'name': name, 'desc': desc, 'order': i,
        'base': {'hp': hp, 'attack': atk, 'defense': df, 'interval': iv, 'range': rng, 'speed': spd, 'block': blk},
        'cost': cost, 'train_time': t, 'barracks_level': bl,
        'upgrade': {'max_level': 5, 'per_level': 0.12,
                    'cost': [{'iron': 40 * l, 'gold': 120 * l} for l in range(1, 5)],
                    'barracks_level': [2, 4, 6, 8]},
        'upkeep_food_h': 0.5,
    }, open(os.path.join(ROOT, f'src/data/soldiers/{sid}.json'), 'w'), ensure_ascii=False, indent=1)
print('ok', len(techs), 'techs')
