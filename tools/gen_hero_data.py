"""英雄与装备数据。python3 tools/gen_hero_data.py .
技能效果类型（BattleSim 实现）：
  主动：aoe_self 以自身为中心范围伤害 | aoe_target 以敌群为中心范围伤害（可延迟、减速、眩晕）
        buff_self 自身增益 | heal 治疗英雄和修复防御塔 | tower_buff 防御塔增伤 | snipe 远距离狙击
        blink_strike 瞬移到血最多的敌人身边重击 | stun_self 以自身为中心眩晕
  被动：lifesteal 吸血 | guard 护甲加成 + 多阻挡 | crit 暴击 | spell_power 技能增伤
        tower_aura 附近防御塔攻速 | execute 斩杀
"""
import json, os, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else '.'


def dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f: json.dump(obj, f, ensure_ascii=False, indent=1)


def active(sid, name, desc, cooldown, effect):
    return {'id': sid, 'name': name, 'type': 'active', 'desc': desc, 'cooldown': cooldown, 'effect': effect}


def passive(sid, name, desc, effect):
    return {'id': sid, 'name': name, 'type': 'passive', 'desc': desc, 'effect': effect}


HEROES = [
    dict(hero_id='erin', name='艾琳', title='狂刃战士', hero_class='warrior', rarity='R', color='#c2433a',
         base=dict(hp=420, attack=28, defense=20, speed=1.5, interval=0.9, range=0.8, block=3, magic=False),
         recruit=dict(cost={}, requires=None, initial=True),
         skills=[active('whirlwind', '旋风斩', '对身边所有敌人造成 2.2 倍攻击的伤害', 12, {'kind': 'aoe_self', 'radius': 1.3, 'mult': 2.2}),
                 active('warcry', '战吼', '8 秒内攻击力翻倍', 20, {'kind': 'buff_self', 'stat': 'atk_mult', 'value': 2.0, 'duration': 8}),
                 passive('bloodlust', '嗜血', '造成伤害的 12% 转化为生命', {'kind': 'lifesteal', 'value': 0.12})],
         lore='边境长大的佣兵，双手巨刃从不离身。'),
    dict(hero_id='garon', name='加隆', title='铁壁骑士', hero_class='knight', rarity='SR', color='#3e6fb0',
         base=dict(hp=680, attack=18, defense=45, speed=1.2, interval=1.1, range=0.8, block=3, magic=False),
         recruit=dict(cost={'gold': 1000, 'gem': 10}, requires='L2'),
         skills=[active('shieldwall', '盾墙', '6 秒内受到的伤害减少 70%', 16, {'kind': 'buff_self', 'stat': 'dmg_reduction', 'value': 0.7, 'duration': 6}),
                 active('charge', '震地冲锋', '眩晕身边的敌人 2 秒并造成 1.5 倍伤害', 18, {'kind': 'stun_self', 'radius': 1.6, 'mult': 1.5, 'stun': 2.0}),
                 passive('guardian', '守护者', '护甲 +30%，可同时阻挡 5 个敌人', {'kind': 'guard', 'def_mult': 1.3, 'block': 5})],
         lore='王国最后一位重骑兵，誓言守住每一道城门。'),
    dict(hero_id='lia', name='莉亚', title='风行射手', hero_class='archer', rarity='SR', color='#4f9a32',
         base=dict(hp=260, attack=22, defense=8, speed=1.8, interval=0.7, range=3.6, block=1, magic=False),
         recruit=dict(cost={'gold': 1000, 'gem': 10}, requires='L3'),
         skills=[active('arrowrain', '箭雨', '向敌群射出箭雨，范围内造成 2.5 倍伤害', 14, {'kind': 'aoe_target', 'radius': 1.5, 'mult': 2.5, 'range': 4.5}),
                 active('pierce', '穿云箭', '狙击离城门最近的敌人，造成 6 倍伤害并无视护甲', 16, {'kind': 'snipe', 'mult': 6.0, 'range': 7.0, 'pierce': 1.0}),
                 passive('hawkeye', '鹰眼', '20% 几率暴击，造成 2.2 倍伤害', {'kind': 'crit', 'chance': 0.2, 'mult': 2.2})],
         lore='森林里长大的猎手，据说能射中百步外的一片落叶。'),
    dict(hero_id='mel', name='梅尔', title='霜火法师', hero_class='mage', rarity='SSR', color='#7a5aa8',
         base=dict(hp=240, attack=30, defense=6, speed=1.3, interval=1.3, range=3.0, block=1, magic=True),
         recruit=dict(cost={'gold': 2000, 'gem': 30}, requires='L5'),
         skills=[active('frostnova', '冰霜新星', '冻住敌群（减速 80%，3 秒）并造成 1.5 倍魔法伤害', 15, {'kind': 'aoe_target', 'radius': 1.6, 'mult': 1.5, 'range': 3.5, 'slow': 0.8, 'slow_time': 3}),
                 active('meteor', '陨石术', '1 秒后陨石砸向敌群，范围内造成 5 倍魔法伤害', 24, {'kind': 'aoe_target', 'radius': 1.4, 'mult': 5.0, 'range': 4.0, 'delay': 1.0}),
                 passive('arcane', '奥术精通', '技能伤害 +30%（普攻本就无视护甲）', {'kind': 'spell_power', 'value': 1.3})],
         lore='学院最年轻的大法师，同时驾驭冰与火。'),
    dict(hero_id='toby', name='托比', title='吟游牧师', hero_class='support', rarity='R', color='#e8b33c',
         base=dict(hp=300, attack=12, defense=12, speed=1.4, interval=1.2, range=2.6, block=1, magic=True),
         recruit=dict(cost={'gold': 400}, requires=None),
         skills=[active('heal', '治愈之光', '为所有英雄恢复 40% 生命，并修复附近防御塔 30% 耐久', 18, {'kind': 'heal', 'hero_pct': 0.4, 'tower_pct': 0.3, 'radius': 3.5}),
                 active('blessing', '战歌祝福', '附近防御塔 8 秒内伤害 +50%', 20, {'kind': 'tower_buff', 'radius': 3.5, 'mult': 1.5, 'duration': 8}),
                 passive('aura', '激励光环', '附近防御塔攻击速度 +15%', {'kind': 'tower_aura', 'radius': 2.8, 'value': 0.15})],
         lore='走遍王国的吟游诗人，琴声能让士兵忘记疲惫。'),
    dict(hero_id='cyrus', name='赛勒斯', title='影刃', hero_class='warrior', rarity='SSR', color='#3a3a44',
         base=dict(hp=380, attack=34, defense=15, speed=1.9, interval=0.6, range=0.8, block=2, magic=False),
         recruit=dict(cost={'gold': 2200, 'gem': 30}, requires='L7'),
         skills=[active('shadowstrike', '影袭', '瞬移到附近血量最多的敌人身边，造成 4 倍伤害', 10, {'kind': 'blink_strike', 'range': 4.0, 'mult': 4.0}),
                 active('smoke', '烟幕', '周围敌人减速 50%，自身 4 秒内闪避所有攻击', 18, {'kind': 'buff_self', 'stat': 'dodge', 'value': 1.0, 'duration': 4, 'slow_radius': 1.6, 'slow': 0.5}),
                 passive('execute', '致命', '对生命低于 30% 的敌人造成 1.8 倍伤害', {'kind': 'execute', 'threshold': 0.3, 'mult': 1.8})],
         lore='来历不明的剑客，只在夜里出现。'),
]

EQUIPMENT = [
    dict(item_id='iron_sword', name='铁剑', slot='weapon', tier=1, stats={'attack': 8}, cost={'iron': 30, 'wood': 20, 'gold': 60}, blacksmith=1),
    dict(item_id='steel_sword', name='精钢剑', slot='weapon', tier=2, stats={'attack': 18}, cost={'iron': 100, 'gold': 220}, blacksmith=4),
    dict(item_id='dragon_blade', name='龙纹剑', slot='weapon', tier=3, stats={'attack': 32, 'speed': 0.1}, cost={'iron': 240, 'gold': 520, 'gem': 10}, blacksmith=7),
    dict(item_id='leather_armor', name='皮甲', slot='armor', tier=1, stats={'hp': 80, 'defense': 5}, cost={'wood': 40, 'food': 40, 'gold': 50}, blacksmith=1),
    dict(item_id='chainmail', name='锁子甲', slot='armor', tier=2, stats={'hp': 200, 'defense': 14}, cost={'iron': 120, 'gold': 200}, blacksmith=4),
    dict(item_id='holy_plate', name='圣铠', slot='armor', tier=3, stats={'hp': 420, 'defense': 28}, cost={'iron': 260, 'gold': 480, 'gem': 10}, blacksmith=7),
    dict(item_id='charm', name='幸运护符', slot='accessory', tier=1, stats={'attack': 4, 'hp': 40}, cost={'stone': 40, 'gold': 80}, blacksmith=1),
    dict(item_id='silver_ring', name='银戒', slot='accessory', tier=2, stats={'attack': 10, 'hp': 90, 'defense': 5}, cost={'iron': 60, 'gold': 260}, blacksmith=4),
    dict(item_id='crown_gem', name='王冠宝石', slot='accessory', tier=3, stats={'attack': 18, 'hp': 180, 'defense': 10}, cost={'iron': 120, 'gold': 600, 'gem': 15}, blacksmith=7),
]

# 关卡首通掉落装备（让没有铁匠铺的早期玩家也能体验装备）
DROPS = {'L2': 'iron_sword', 'L4': 'leather_armor', 'L6': 'charm'}

if __name__ == '__main__':
    d = os.path.join(ROOT, 'src/data/heroes')
    if os.path.isdir(d):
        for f in os.listdir(d):
            if f.endswith('.json'): os.remove(os.path.join(d, f))
    for i, h in enumerate(HEROES):
        dump(os.path.join(d, f"{h['hero_id']}.json"), {**h, 'order': i})
    dump(os.path.join(ROOT, 'src/data/equipment.json'), {'items': EQUIPMENT, 'drops': DROPS})
    print('heroes', len(HEROES), 'equipment', len(EQUIPMENT))
