import { describe, expect, it } from 'vitest';
import { createNewGameState, SAVE_VERSION, type GameState } from '@/game/config/GameState';
import { EventBus, type GameEvents } from '@/game/utils/EventBus';
import { ResourceManager } from '@/game/managers/ResourceManager';
import { BuildingManager } from '@/game/managers/BuildingManager';
import { TechManager } from '@/game/managers/TechManager';
import { MilitaryManager } from '@/game/managers/MilitaryManager';
import { HeroManager } from '@/game/managers/HeroManager';
import { WorldManager } from '@/game/managers/WorldManager';
import { QuestManager, dayKey } from '@/game/managers/QuestManager';
import { TimeManager } from '@/game/managers/TimeManager';
import { BattleManager } from '@/game/managers/BattleManager';
import { WORLD, NODE_BY_ID } from '@/game/world/data';
import { QUESTS } from '@/game/quests/data';
import { migrateSave } from '@/storage/SaveMigration';
import { getBuildingDef } from '@/game/config/buildingData';
import { LEVEL_BY_ID } from '@/game/battle/data';
import { AutoPlayer } from '@/game/battle/AutoPlayer';

const T0 = 1_800_000_000_000;
function setup(mut?: (s: GameState) => void) {
  const s = createNewGameState(T0);
  s.buildings.push({ instanceId: 'wh', buildingId: 'warehouse', col: 0, row: 0, level: 10, busyUntil: null, flipped: false });
  s.buildings.push({ instanceId: 'bk', buildingId: 'barracks', col: 0, row: 0, level: 3, busyUntil: null, flipped: false });
  Object.assign(s.resources, { wood: 1000, food: 1000, stone: 1000, iron: 500, gold: 1000, gem: 50 });
  Object.assign(s.military.soldiers, { infantry: 20, archer: 10, cavalry: 0 });
  mut?.(s);
  const bus = new EventBus<GameEvents>();
  const rm = new ResourceManager(s, bus);
  const bm = new BuildingManager(s, bus, rm, () => {});
  const tm = new TechManager(s, bus, rm, () => {});
  const mm = new MilitaryManager(s, bus, rm, () => {});
  const hm = new HeroManager(s, bus, rm, () => {});
  const wm = new WorldManager(s, bus, rm, mm, hm, () => {});
  const time = new TimeManager(s, rm, bm, tm, mm, wm);
  const qm = new QuestManager(s, bus, rm, hm, mm, () => {});
  s.last_tick_time = T0;
  return { s, bus, rm, bm, tm, mm, hm, wm, time, qm };
}
const clear = (s: GameState, ...ids: string[]) => { for (const id of ids) s.battle_progress.levels[id] = { stars: 3, clears: 1, best_lives: 20 }; };

describe('世界地图数据', () => {
  it('4 个区域；资源点、野怪、叛军、精英、首领、特殊区域齐全', () => {
    expect(WORLD.regions.map((r) => r.id)).toEqual(['home', 'plains', 'forest', 'canyon']);
    const kinds = new Set(WORLD.nodes.map((n) => n.kind));
    for (const k of ['resource', 'monster', 'rebel', 'elite', 'boss', 'ruins']) expect(kinds.has(k as never)).toBe(true);
    for (const n of WORLD.nodes) expect(WORLD.regions.some((r) => r.id === n.region)).toBe(true);
  });
});

describe('区域解锁', () => {
  it('通过关卡后解锁对应区域，未解锁区域的据点不能派遣', () => {
    const { s, wm, bus } = setup();
    expect(wm.regionUnlocked('home')).toBe(true);
    expect(wm.regionUnlocked('plains')).toBe(false);
    expect(wm.status('m1').locked).toBe(true);
    expect(wm.preview('m1', { troops: { infantry: 5 }, heroes: [] }).block).toContain('第 1 关');
    const got: string[] = [];
    bus.on('world.region', (p) => got.push(p.region));
    clear(s, 'L1'); wm.refreshRegions();
    expect(got).toEqual(['plains']);
    expect(wm.status('m1').available).toBe(true);
  });
});

describe('采集', () => {
  it('派遣 → 到达结算 → 返回入库；士兵出征期间不在营中；离线也能完成', () => {
    const { s, wm, time, bus } = setup();
    const n = NODE_BY_ID.r_wood1;
    const p = wm.preview('r_wood1', { troops: { infantry: 5 }, heroes: [] });
    expect(p.block).toBeNull();
    expect(p.carry).toBe(200);
    expect(p.travelSec).toBeGreaterThan(5);
    const m = wm.dispatch('r_wood1', { troops: { infantry: 5 }, heroes: [] }, T0);
    expect(s.military.soldiers.infantry).toBe(15);
    expect(wm.status('r_wood1').reason).toContain('已有部队');
    const events: any[] = [];
    bus.on('world.gathered', (e) => events.push(e));
    const wood0 = s.resources.wood;
    const r = time.advance(m.end + 1000, true);
    expect(r.marches).toBe(1);
    expect(s.military.soldiers.infantry).toBe(20);
    expect(s.resources.wood).toBeGreaterThanOrEqual(wood0 + 200);
    expect(events).toEqual([{ node: 'r_wood1', amounts: { wood: 200 } }]);
    expect(wm.remaining(n, m.end)).toBe(n.amount! - 200);
    expect(wm.marches).toHaveLength(0);
    expect(wm.reports[0]).toMatchObject({ kind: 'gather', delivered: true, rewards: { wood: 200 } });
  });
  it('采空后进入恢复，恢复后储量回满', () => {
    const { s, wm } = setup((s) => { s.military.soldiers.cavalry = 10; });
    void s;
    const m = wm.dispatch('r_wood1', { troops: { cavalry: 10 }, heroes: [] }, T0); // 700 > 600
    wm.tick(m.arrive);
    expect(wm.reports[0].rewards.wood).toBe(600);
    expect(wm.status('r_wood1', m.arrive + 1000).reason).toContain('采空');
    wm.tick(m.end);
    expect(wm.status('r_wood1', m.arrive + 21 * 60_000).available).toBe(true);
    expect(wm.remaining(NODE_BY_ID.r_wood1, m.arrive + 21 * 60_000)).toBe(600);
  });
  it('同时最多 2 支部队', () => {
    const { s, wm } = setup();
    clear(s, 'L1'); wm.refreshRegions();
    wm.dispatch('r_wood1', { troops: { infantry: 2 }, heroes: [] }, T0);
    wm.dispatch('r_food1', { troops: { infantry: 2 }, heroes: [] }, T0);
    expect(wm.preview('r_stone1', { troops: { infantry: 2 }, heroes: [] }, T0).block).toContain('最多派出 2 支');
  });
});

describe('野外战斗', () => {
  it('强大部队击败野怪：奖励、英雄经验、营地重新集结；结果可复现', () => {
    const run = () => {
      const { s, wm, hm } = setup();
      clear(s, 'L1'); wm.refreshRegions();
      const xp0 = hm.get('erin')!.experience + hm.get('erin')!.level * 1000;
      const m = wm.dispatch('m1', { troops: { infantry: 10, archer: 5 }, heroes: ['erin'] }, T0);
      expect(wm.busyHeroes().has('erin')).toBe(true);
      expect(hm.battleInput()).toHaveLength(0); // 出征中的英雄不能参加塔防
      wm.tick(m.arrive);
      const r = wm.reports[0];
      expect(r.victory).toBe(true);
      expect(wm.status('m1', m.arrive + 1).reason).toContain('重新集结');
      const gold0 = s.resources.gold;
      wm.tick(m.end);
      expect(s.resources.gold).toBe(gold0 + 60);
      expect(hm.get('erin')!.experience + hm.get('erin')!.level * 1000).toBeGreaterThan(xp0);
      expect(wm.status('m1', m.arrive + 21 * 60_000).available).toBe(true);
      return JSON.stringify(r);
    };
    expect(run()).toBe(run());
  });
  it('弱小部队会失败：损失更大，阵亡士兵一部分成为伤兵', () => {
    const { s, wm } = setup();
    clear(s, 'L1', 'L2', 'L3'); wm.refreshRegions();
    const m = wm.dispatch('rb1', { troops: { infantry: 6 }, heroes: [] }, T0);
    wm.tick(m.end);
    const r = wm.reports[0];
    expect(r.victory).toBe(false);
    expect(r.dead.infantry).toBeGreaterThanOrEqual(3);
    expect(s.military.soldiers.infantry).toBe(20 - r.dead.infantry);
    expect(s.military.wounded.infantry).toBe(Math.round(r.dead.infantry * 0.5));
    expect(r.rewards).toEqual({});
  });
  it('首领只能击败一次；精英首次击败掉落装备', () => {
    const { s, wm, hm } = setup((s) => { Object.assign(s.military.soldiers, { infantry: 60, archer: 40, cavalry: 30 }); s.military.levels = { infantry: 5, archer: 5, cavalry: 5 }; });
    clear(s, 'L1', 'L2', 'L3', 'L4', 'L5', 'L6'); wm.refreshRegions();
    const m = wm.dispatch('b1', { troops: { infantry: 30, archer: 20, cavalry: 30 }, heroes: ['erin'] }, T0);
    wm.tick(m.end);
    expect(wm.reports[0].victory).toBe(true);
    expect(wm.status('b1').reason).toBe('已被击败');
    expect(s.items.map((i) => i.item_id)).toContain('crown_gem');
    const e = wm.dispatch('e1', { troops: { infantry: 20, cavalry: 20 }, heroes: [] }, m.end);
    wm.tick(e.end);
    expect(s.items.map((i) => i.item_id)).toContain('chainmail');
    void hm;
  });
});

describe('探索', () => {
  it('需要英雄；精灵泉治愈伤兵；只能探索一次', () => {
    const { s, wm } = setup();
    clear(s, 'L1', 'L2', 'L3'); wm.refreshRegions();
    s.military.wounded.infantry = 7;
    expect(wm.preview('s2', { troops: { infantry: 3 }, heroes: [] }).block).toContain('英雄');
    const m = wm.dispatch('s2', { troops: {}, heroes: ['erin'] }, T0);
    wm.tick(m.end);
    expect(s.military.wounded.infantry).toBe(0);
    expect(s.military.soldiers.infantry).toBe(27);
    expect(wm.status('s2').reason).toBe('已经探索过了');
  });
});

describe('任务', () => {
  it('30 个主线、20 个成就、支线和每日任务', () => {
    const count = (t: string) => QUESTS.filter((q) => q.type === t).length;
    expect(count('main')).toBe(30);
    expect(count('achievement')).toBe(20);
    expect(count('side')).toBeGreaterThanOrEqual(10);
    expect(count('daily')).toBeGreaterThanOrEqual(5);
    for (const q of QUESTS) expect(Object.keys(q.reward).length).toBeGreaterThan(0);
  });
  it('主线顺序可以完成：建筑任务需要的城镇等级都由前面的城堡任务保证', () => {
    let castle = 1;
    const cleared = new Set<string>();
    for (const q of QUESTS.filter((x) => x.type === 'main')) {
      const c = q.cond;
      if (c.kind === 'building_level' && c.building === 'castle') { expect(Number(c.level)).toBeLessThanOrEqual(castle + 3); castle = Math.max(castle, Number(c.level)); continue; }
      if (c.kind === 'building_level') expect(Number(c.level), q.title).toBeLessThanOrEqual(castle);
      if (c.kind === 'building_count') expect(getBuildingDef(c.building!).unlock_town_level, q.title).toBeLessThanOrEqual(castle);
      if (c.kind === 'level_clear') { expect(LEVEL_BY_ID[String(c.level)].town_level, q.title).toBeLessThanOrEqual(castle); cleared.add(String(c.level)); }
    }
  });
  it('主线按顺序：建筑升级事件自动推进，领取奖励后出现下一个', () => {
    const { s, bus, qm, rm } = setup();
    qm.attach(T0);
    const done: string[] = [];
    bus.on('quest.completed', (p) => done.push(p.questId));
    expect(qm.currentMain!.def.id).toBe('main_01');
    expect(() => qm.claim('main_01')).toThrow('还没有完成');
    s.buildings.push({ instanceId: 'q1', buildingId: 'quarry', col: 0, row: 0, level: 1, busyUntil: null, flipped: false });
    bus.emit('building.built', { buildingId: 'quarry', instanceId: 'q1' });
    expect(done).toContain('main_01');
    expect(qm.counter('builds')).toBe(1);
    const st0 = s.resources.stone;
    qm.claim('main_01');
    expect(s.resources.stone).toBe(st0 + 120);
    expect(() => qm.claim('main_01')).toThrow('已经领取');
    expect(qm.currentMain!.def.id).toBe('main_02');
    expect(() => qm.claim('main_05')).toThrow();
    void rm;
  });
  it('计数类任务由事件推进：训练、研究、采集、野外战斗、打造、战斗击杀', () => {
    const { bus, qm } = setup();
    qm.attach(T0);
    bus.emit('military.trained', { type: 'infantry', count: 6 });
    bus.emit('tech.completed', { techId: 'eco_wood', level: 1 });
    bus.emit('world.gathered', { node: 'r_wood1', amounts: { wood: 200, iron: 50 } });
    bus.emit('world.battle', { node: 'm1', kind: 'monster', victory: true, kills: 4 });
    bus.emit('item.crafted', { itemId: 'iron_sword' });
    bus.emit('battle.completed', { levelId: 'L1', victory: true, kills: 30 });
    expect(qm.counter('trained')).toBe(6);
    expect(qm.counter('researched')).toBe(1);
    expect(qm.counter('gathers')).toBe(1);
    expect(qm.counter('gathered')).toBe(250);
    expect(qm.counter('gathered_iron')).toBe(50);
    expect(qm.counter('monsters')).toBe(1);
    expect(qm.counter('crafted')).toBe(1);
    expect(qm.counter('kills')).toBe(34);
    expect(qm.counter('battles_won')).toBe(1);
  });
  it('真实战斗结算也会推进任务（塔防胜利 → 击杀与胜场）', () => {
    const { s, bus, rm, hm, mm, wm, qm } = setup();
    qm.attach(T0);
    const bmgr = new BattleManager(s, bus, rm, () => {}, hm, mm, wm);
    const sim = AutoPlayer.play(bmgr.start('L1', 3));
    bmgr.finish(sim);
    expect(qm.counter('battles_won')).toBe(1);
    expect(qm.counter('kills')).toBe(sim.stats.kills);
    expect(wm.regionUnlocked('plains')).toBe(true);
  });
  it('每日任务：每天 5 个（含登录），按当天起点计算进度，第二天刷新', () => {
    const { bus, qm } = setup();
    qm.attach(T0);
    const day1 = qm.q.daily.day;
    expect(day1).toBe(dayKey(T0));
    expect(qm.q.daily.ids).toHaveLength(5);
    expect(qm.status('daily_01').done).toBe(true);
    qm.claim('daily_01');
    bus.emit('military.trained', { type: 'infantry', count: 5 });
    // 第二天
    const t2 = T0 + 26 * 3600_000;
    bus.emit('economy.tick', { at: t2 });
    expect(qm.q.daily.day).not.toBe(day1);
    expect(qm.q.daily.claimed).toEqual([]);
    expect(qm.value({ id: 'x', type: 'daily', category: 'military', title: '', cond: { kind: 'counter', counter: 'trained', count: 5 }, reward: {} }).value).toBe(0);
    expect(qm.status('daily_01').done).toBe(true); // 新的一天登录
    expect(qm.counter('logins')).toBe(2);
  });
  it('支线在主线推进后出现；成就可随时完成', () => {
    const { s, qm } = setup();
    qm.attach(T0);
    expect(qm.list('side').map((x) => x.def.id)).toEqual([]);
    for (let i = 1; i <= 6; i++) s.quests.claimed.push(`main_0${i}`);
    expect(qm.list('side').map((x) => x.def.id)).toEqual(expect.arrayContaining(['side_06', 'side_07']));
    s.quests.counters.kills = 120;
    expect(qm.list('achievement').find((x) => x.def.id === 'ach_01')!.done).toBe(true);
    expect(qm.claimable('achievement')).toBe(1);
  });
});

describe('存档 v7', () => {
  it('v6 存档迁移：世界地图与任务结构', () => {
    const old = createNewGameState(0) as any; old.save_version = 6; old.world_map = { unlockedRegions: ['home'] }; old.quests = {};
    const m = migrateSave(old);
    expect(m.save_version).toBe(SAVE_VERSION);
    expect(m.world_map.marches).toEqual([]);
    expect(m.quests.counters).toEqual({});
    expect(m.quests.daily.ids).toEqual([]);
  });
});
