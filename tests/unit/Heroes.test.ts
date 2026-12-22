import { describe, expect, it } from 'vitest';
import { createNewGameState, SAVE_VERSION, type GameState } from '@/game/config/GameState';
import { EventBus, type GameEvents } from '@/game/utils/EventBus';
import { ResourceManager } from '@/game/managers/ResourceManager';
import { HeroManager } from '@/game/managers/HeroManager';
import { BattleManager } from '@/game/managers/BattleManager';
import { HEROES, ITEMS } from '@/game/heroes/data';
import { heroStats, xpNeed } from '@/game/heroes/stats';
import { BattleSim, STEP, NO_BONUS, HERO_RESPAWN } from '@/game/battle/BattleSim';
import { AutoPlayer } from '@/game/battle/AutoPlayer';
import { LEVEL_BY_ID, MAPS } from '@/game/battle/data';
import { migrateSave } from '@/storage/SaveMigration';

function setup(mut?: (s: GameState) => void) {
  const s = createNewGameState(0);
  Object.assign(s.resources, { wood: 900, food: 900, stone: 900, iron: 900, gold: 1900, gem: 200 });
  mut?.(s);
  const bus = new EventBus<GameEvents>();
  const rm = new ResourceManager(s, bus);
  const hm = new HeroManager(s, bus, rm, () => {});
  return { s, bus, rm, hm };
}
const addBuilding = (s: GameState, id: string, level = 1) => s.buildings.push({ instanceId: `x_${id}`, buildingId: id, col: 0, row: 0, level, busyUntil: null, flipped: false });
const input = (hm: HeroManager, id: string) => ({ hero_id: id, stats: hm.stats(id), skillLevels: [...hm.get(id)!.skills] as [number, number] });
const sim = (level: string, heroes: any[] = [], seed = 1) => { const l = LEVEL_BY_ID[level]; return new BattleSim(l, MAPS[l.map], seed, NO_BONUS, heroes); };
const run = (s: BattleSim, sec: number) => { for (let i = 0; i < sec / STEP && !s.over; i++) s.step(); };

describe('英雄数据', () => {
  it('6 名原创英雄，5 种职业，每人 2 个主动 + 1 个被动；9 件装备', () => {
    expect(HEROES).toHaveLength(6);
    expect(new Set(HEROES.map((h) => h.hero_class)).size).toBe(5);
    for (const h of HEROES) {
      expect(h.skills.map((s) => s.type)).toEqual(['active', 'active', 'passive']);
      for (const k of ['hero_id', 'name', 'rarity', 'base'] as const) expect(h[k]).toBeTruthy();
    }
    expect(ITEMS).toHaveLength(9);
  });
  it('新存档自带艾琳并已编入队伍；v4 存档迁移获得艾琳', () => {
    const s = createNewGameState(0);
    expect(s.heroes.map((h) => h.hero_id)).toEqual(['erin']);
    expect(s.hero_formation).toEqual(['erin']);
    const old = createNewGameState(0) as any; old.save_version = 4; old.heroes = []; delete old.hero_formation; delete old.items;
    const m = migrateSave(old);
    expect(m.save_version).toBe(SAVE_VERSION);
    expect(m.heroes[0].hero_id).toBe('erin');
    expect(m.items).toEqual([]);
  });
});

describe('属性计算', () => {
  it('等级、星级、装备都会提高属性', () => {
    const { hm, s } = setup();
    const base = hm.stats('erin');
    hm.get('erin')!.level = 10;
    const l10 = hm.stats('erin');
    expect(l10.attack).toBeGreaterThan(base.attack * 1.7);
    hm.get('erin')!.star_level = 3;
    expect(hm.stats('erin').hp).toBeGreaterThan(l10.hp * 1.25);
    const it = hm.addItem('steel_sword');
    const before = hm.stats('erin').attack;
    hm.equip('erin', it.uid);
    expect(hm.stats('erin').attack).toBe(before + 18);
    expect(heroStats(s.heroes[0], s.items).attack).toBe(before + 18);
  });
});

describe('招募 / 升级 / 升星 / 技能', () => {
  it('招募需要英雄大厅和战役进度，扣费后加入并自动上阵', () => {
    const { hm, s } = setup();
    expect(hm.recruitInfo('toby').block).toMatch(/英雄大厅/);
    addBuilding(s, 'hero_hall');
    expect(hm.recruitInfo('toby').block).toBeNull();
    expect(hm.recruitInfo('garon').block).toMatch(/第 2 关/);
    hm.recruit('toby');
    expect(s.resources.gold).toBe(1500);
    expect(hm.formation).toEqual(['erin', 'toby']);
    s.battle_progress.levels.L2 = { stars: 1, clears: 1, best_lives: 5 };
    hm.recruit('garon');
    expect(s.resources.gem).toBe(190);
    expect(hm.formation).toHaveLength(2); // 编队满了不会自动加入
  });
  it('经验升级、等级上限受英雄大厅限制', () => {
    const { hm, s, bus } = setup();
    const ups: number[] = []; bus.on('hero.level_up', (e) => ups.push(e.level));
    expect(hm.addXp('erin', xpNeed(1) + xpNeed(2) + 5)).toBe(2);
    expect(hm.get('erin')!.level).toBe(3);
    expect(ups).toEqual([3]);
    hm.addXp('erin', 999999);
    expect(hm.get('erin')!.level).toBe(10); // 没有大厅：上限 10
    addBuilding(s, 'hero_hall', 2);
    expect(hm.levelCap).toBe(18);
    hm.addXp('erin', 999999);
    expect(hm.get('erin')!.level).toBe(18);
  });
  it('训练消耗金币粮食获得经验', () => {
    const { hm, s } = setup();
    expect(hm.trainInfo('erin').block).toMatch(/英雄大厅/);
    addBuilding(s, 'hero_hall');
    const g = s.resources.gold;
    hm.train('erin');
    expect(s.resources.gold).toBe(g - 40);
    expect(hm.get('erin')!.experience).toBe(Math.ceil(xpNeed(1) / 2));
  });
  it('升星需要等级，技能升级需要等级', () => {
    const { hm } = setup();
    expect(hm.starInfo('erin').block).toMatch(/10 级/);
    hm.get('erin')!.level = 10;
    hm.starUp('erin');
    expect(hm.get('erin')!.star_level).toBe(2);
    expect(hm.skillInfo('erin', 0).block).toBeNull();
    hm.skillUp('erin', 0);
    expect(hm.get('erin')!.skills).toEqual([2, 1]);
    hm.get('erin')!.skills[0] = 2;
    expect(hm.skillInfo('erin', 0).block).toBeNull(); // 需要 10 级
    hm.get('erin')!.level = 9;
    expect(hm.skillInfo('erin', 0).block).toMatch(/10 级/);
  });
});

describe('装备与编队', () => {
  it('打造需要铁匠铺等级；装备会从别的英雄身上转移', () => {
    const { hm, s } = setup();
    expect(hm.craftInfo('iron_sword').block).toMatch(/铁匠铺/);
    addBuilding(s, 'blacksmith', 1);
    expect(hm.craftInfo('steel_sword').block).toMatch(/4 级/);
    const it = hm.craft('iron_sword');
    addBuilding(s, 'hero_hall'); hm.recruit('toby');
    hm.equip('erin', it.uid);
    hm.equip('toby', it.uid);
    expect(hm.get('erin')!.equipment.weapon).toBeNull();
    expect(hm.get('toby')!.equipment.weapon).toBe(it.uid);
  });
  it('编队人数受限', () => {
    const { hm, s } = setup();
    addBuilding(s, 'hero_hall');
    hm.recruit('toby');
    s.battle_progress.levels.L2 = { stars: 1, clears: 1, best_lives: 5 };
    hm.recruit('garon');
    expect(() => hm.setFormation(['erin', 'toby', 'garon'])).toThrow(/最多/);
    hm.toggleFormation('erin');
    hm.toggleFormation('garon');
    expect(hm.formation).toEqual(['toby', 'garon']);
  });
});

describe('战斗中的英雄', () => {
  it('近战英雄拦住敌人并攻击；阵亡后按时复活', () => {
    const { hm } = setup();
    const b = sim('L1', [input(hm, 'erin')]);
    b.callNextWave();
    let blocked = false;
    for (let i = 0; i < 40 / STEP; i++) { b.step(); if (b.enemies.some((e) => e.attacking === 'h0')) blocked = true; }
    expect(blocked).toBe(true);
    expect(b.heroes[0].kills).toBeGreaterThan(0);
    const h = b.heroes[0];
    h.hp = 1; (b as any).damageHero(h, 999);
    expect(h.state).toBe('dead');
    run(b, HERO_RESPAWN + 0.2);
    expect(h.state).toBe('idle');
    expect(h.hp).toBe(h.maxHp);
  });
  it('回归：敌人不会从还有阻挡余量的英雄身上直接走过去', () => {
    const { hm } = setup();
    const b = sim('L1', [input(hm, 'erin')], 1);
    const h = b.heroes[0];
    const heroD = b.paths[0].project(h.x, h.y)!;
    const passed = new Set<number>();
    b.callNextWave();
    for (let i = 0; i < 30 * 40; i++) {
      const before = new Map(b.enemies.map((e) => [e.id, e.d]));
      const free = h.state === 'idle' && h.engaged.size < b.heroBlock(h);
      b.step();
      for (const e of b.enemies) {
        const d0 = before.get(e.id);
        if (free && d0 != null && d0 < heroD - 0.3 && e.d >= heroD) passed.add(e.id);
      }
    }
    expect(b.heroBlock(h)).toBe(3);
    expect([...passed]).toEqual([]);
    expect(h.kills).toBeGreaterThanOrEqual(4);
  });
  it('远程英雄站在路上也会拦住并反击敌人', () => {
    const { s, hm } = setup();
    s.resources.gold = 9999; s.resources.gem = 999;
    s.buildings.push({ instanceId: 'hh', buildingId: 'hero_hall', col: 0, row: 0, level: 1, busyUntil: null, flipped: false });
    for (const id of ['L1', 'L2', 'L3']) s.battle_progress.levels[id] = { stars: 3, clears: 1, best_lives: 20 };
    hm.recruit('lia');
    const b = sim('L1', [input(hm, 'lia')], 1);
    b.callNextWave(); run(b, 40);
    expect(b.heroes[0].kills).toBeGreaterThan(0);
    expect(b.heroBlock(b.heroes[0])).toBe(1);
  });
  it('只能移动到道路上', () => {
    const { hm } = setup();
    const b = sim('L1', [input(hm, 'erin')]);
    expect(b.moveHero(0, 29, 1)).toMatch(/道路/);
    const p = b.paths[0].at(5);
    expect(b.moveHero(0, p.x + 0.2, p.y)).toBeNull();
    run(b, 30);
    expect(Math.hypot(b.heroes[0].x - p.x, b.heroes[0].y - p.y)).toBeLessThan(0.3);
  });
  it('主动技能：冷却、无目标不消耗、伤害生效', () => {
    const { hm } = setup();
    const b = sim('L1', [input(hm, 'erin')]);
    expect(b.castSkill(0, 0)).toMatch(/没有敌人/);
    expect(b.heroes[0].skillCd[0]).toBe(0);
    b.castSkill(0, 1); // 战吼不需要目标
    expect(b.heroes[0].skillCd[1]).toBe(20);
    expect(b.castSkill(0, 1)).toMatch(/冷却/);
  });
  it('每个英雄的技能都有实际效果', () => {
    const { hm, s } = setup((s) => { s.battle_progress.levels = Object.fromEntries(['L2', 'L3', 'L5', 'L7'].map((k) => [k, { stars: 1, clears: 1, best_lives: 1 }])); });
    addBuilding(s, 'hero_hall', 5);
    for (const h of HEROES) if (!hm.owned(h.hero_id)) { s.resources.gold = 9999; s.resources.gem = 999; hm.recruit(h.hero_id); }
    for (const h of HEROES) {
      for (const si of [0, 1] as const) {
        const b = sim('L1', [input(hm, h.hero_id)]);
        b.gold = 9999;
        // 在英雄附近建两座塔，开战并等敌人靠近
        const hero = b.heroes[0];
        const spots = b.map.spots.filter((x) => x.kind === 'tower').sort((a, c) => Math.hypot(a.col - hero.x, a.row - hero.y) - Math.hypot(c.col - hero.x, c.row - hero.y)).slice(0, 2);
        spots.forEach((x) => b.build(x.id, 'arrow'));
        b.callNextWave();
        let err: string | null = 'x';
        for (let i = 0; i < 60 / STEP && err; i++) { b.step(); if (i % 15 === 0) err = b.castSkill(0, si); }
        expect(err, `${h.name} ${h.skills[si].name}`).toBeNull();
        expect(b.drain().some((e) => e.type === 'skill')).toBe(true);
      }
    }
  });
  it('英雄成长真实影响战斗：高等级英雄单独守住更多敌人', () => {
    const weak = setup(), strong = setup();
    strong.hm.get('erin')!.level = 20; strong.hm.get('erin')!.star_level = 3;
    const it = strong.hm.addItem('dragon_blade'); strong.hm.equip('erin', it.uid);
    const a = sim('L1', [input(weak.hm, 'erin')], 4), b = sim('L1', [input(strong.hm, 'erin')], 4);
    for (const x of [a, b]) { x.callNextWave(); run(x, 60); }
    expect(b.heroes[0].kills).toBeGreaterThan(a.heroes[0].kills);
    expect(b.stats.leaked).toBeLessThan(a.stats.leaked);
  });
  it('带英雄的战斗同样确定性可复现', () => {
    const { hm } = setup();
    const play = () => { const b = sim('L2', [input(hm, 'erin')], 9); b.callNextWave(); for (let i = 0; i < 2000; i++) { b.step(); if (i === 300) b.castSkill(0, 1); if (i === 600) b.castSkill(0, 0); } return b.snapshot(); };
    expect(play()).toBe(play());
  });
});

describe('战后结算', () => {
  it('参战英雄获得经验，首通掉落装备', () => {
    const { s, bus, rm, hm } = setup();
    const bm = new BattleManager(s, bus, rm, () => {}, hm);
    s.battle_progress.levels.L1 = { stars: 3, clears: 1, best_lives: 20 };
    const b = AutoPlayer.play(bm.start('L2', 3));
    expect(b.heroes).toHaveLength(1);
    const r = bm.finish(b);
    expect(r.won).toBe(true);
    expect(r.heroXp[0].xp).toBeGreaterThan(90);
    expect(hm.get('erin')!.level).toBeGreaterThan(1);
    expect(r.drop).toBe('铁剑');
    expect(s.items.map((i) => i.item_id)).toEqual(['iron_sword']);
  });
});
