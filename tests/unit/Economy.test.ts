import { describe, expect, it } from 'vitest';
import { createNewGameState, SAVE_VERSION, type GameState } from '@/game/config/GameState';
import { EventBus, type GameEvents } from '@/game/utils/EventBus';
import { ResourceManager, InsufficientResourcesError } from '@/game/managers/ResourceManager';
import { BuildingManager, BuildError } from '@/game/managers/BuildingManager';
import { PopulationManager, PopulationError } from '@/game/managers/PopulationManager';
import { TimeManager } from '@/game/managers/TimeManager';
import { buildingOutput, rates, storageCapacity, populationCap, simulate, efficiency, ECON, professionFor, residentName } from '@/game/systems/EconomySystem';
import { levelData, allBuildingDefs } from '@/game/config/buildingData';
import { migrateSave } from '@/storage/SaveMigration';

const T0 = 1_800_000_000_000;
function setup(mut?: (s: GameState) => void) {
  const s = createNewGameState(T0);
  mut?.(s);
  const bus = new EventBus<GameEvents>();
  const rm = new ResourceManager(s, bus);
  const bm = new BuildingManager(s, bus, rm, () => {});
  const pm = new PopulationManager(s, bus, () => {});
  const tm = new TimeManager(s, rm, bm);
  return { s, bus, rm, bm, pm, tm };
}
const byType = (s: GameState, id: string) => s.buildings.find((b) => b.buildingId === id)!;

describe('建筑配置文件', () => {
  it('15 个独立配置，每级数据完整且费用/时间递增', () => {
    expect(allBuildingDefs).toHaveLength(15);
    for (const d of allBuildingDefs) {
      expect(d.levels).toHaveLength(d.max_level);
      for (const k of ['building_id', 'building_name', 'category', 'max_level', 'width', 'height', 'footprint', 'unlock_condition', 'sprite_id'] as const) expect(d[k]).toBeDefined();
      for (let i = 2; i < d.levels.length; i++) {
        expect(d.levels[i].upgrade_duration).toBeGreaterThan(d.levels[i - 1].upgrade_duration);
        expect(d.levels[i].production_rate).toBeGreaterThanOrEqual(d.levels[i - 1].production_rate);
      }
    }
  });
  it('开局可以推进：不需要锁定建筑的产出就能升级城堡到 2 级', () => {
    const castle2 = levelData('castle', 2).upgrade_cost;
    expect(castle2.iron ?? 0).toBe(0);
    expect(allBuildingDefs.find((d) => d.building_id === 'quarry')!.unlock_town_level).toBe(1);
  });
});

describe('ResourceManager', () => {
  it('增加受容量限制，宝石无上限', () => {
    const { s, rm } = setup();
    expect(rm.capacity('wood')).toBe(1000);
    expect(rm.add('wood', 800, 't')).toBe(500);
    expect(s.resources.wood).toBe(1000);
    expect(rm.add('wood', 10, 't')).toBe(0);
    expect(rm.capacity('gem')).toBe(Infinity);
    rm.add('gem', 99999, 't');
    expect(s.resources.gem).toBe(20 + 99999);
  });
  it('资源不足时扣除失败且不扣任何资源', () => {
    const { s, rm } = setup();
    expect(() => rm.spend({ wood: 100, stone: 9999 }, 't')).toThrow(InsufficientResourcesError);
    expect(s.resources.wood).toBe(500);
    rm.spend({ wood: 100, stone: 50 }, '测试');
    expect([s.resources.wood, s.resources.stone]).toEqual([400, 150]);
    expect(s.resource_log.slice(-1)[0]).toMatchObject({ type: 'stone', amount: -50, reason: '测试' });
  });
  it('仓库提高容量；新建中的仓库不算', () => {
    const { s, bm, rm } = setup();
    const spot = bm.map.findFreeSpot(2, 2, 12, 16)!;
    const w = bm.placeNew('warehouse', spot.col, spot.row, false, T0);
    expect(rm.capacity('wood')).toBe(1000);
    bm.tick(w.busyUntil!);
    expect(rm.capacity('wood')).toBe(1000 + 1500);
    expect(storageCapacity(s).gold).toBe(2000 + 500);
  });
});

describe('建造与升级', () => {
  it('建造扣费；资源不足时拒绝', () => {
    const { s, bm } = setup((s) => { s.resources.wood = 50; });
    const spot = bm.map.findFreeSpot(1, 1, 12, 16)!;
    expect(() => bm.placeNew('house', spot.col, spot.row)).toThrowError(/木材缺 10/);
    s.resources.wood = 60;
    bm.placeNew('house', spot.col, spot.row, false, T0);
    expect([s.resources.wood, s.resources.stone]).toEqual([0, 180]);
  });
  it('普通建筑等级不能超过城堡；城堡需要市政厅', () => {
    const { s, bm } = setup((s) => { s.resources.wood = 1000; s.resources.stone = 1000; s.resources.gold = 2000; });
    const farm = byType(s, 'farm');
    expect(bm.upgradeInfo(farm.instanceId)!.block?.code).toBe('castle_level');
    expect(bm.upgradeInfo('b_castle')!.block?.code).toBe('town_hall_level');
    const spot = bm.map.findFreeSpot(2, 2, 12, 16)!;
    const th = bm.placeNew('town_hall', spot.col, spot.row, false, T0);
    bm.tick(th.busyUntil!);
    expect(bm.upgradeInfo('b_castle')!.block).toBeNull();
    bm.upgrade('b_castle', T0);
    const castle = byType(s, 'castle');
    expect(castle.busyType).toBe('upgrade');
    bm.tick(castle.busyUntil!);
    expect(castle.level).toBe(2);
    expect(bm.upgradeInfo(farm.instanceId)!.block).toBeNull();
  });
  it('同时施工数量受建造队列限制', () => {
    const { bm } = setup((s) => { s.resources.wood = 1000; });
    const a = bm.map.findFreeSpot(1, 1, 12, 16)!; bm.placeNew('house', a.col, a.row, false, T0);
    const b = bm.map.findFreeSpot(1, 1, 12, 17)!; bm.placeNew('house', b.col, b.row, false, T0);
    const c = bm.map.findFreeSpot(1, 1, 12, 18)!;
    expect(() => bm.placeNew('house', c.col, c.row, false, T0)).toThrowError(/队列已满/);
  });
  it('宝石加速：按剩余时间计费并立即完成', () => {
    const { s, bm } = setup();
    const spot = bm.map.findFreeSpot(2, 2, 12, 16)!;
    const th = bm.placeNew('town_hall', spot.col, spot.row, false, T0); // 30 秒
    expect(bm.speedUpCost(th, T0)).toBe(1);
    bm.speedUp(th.instanceId, T0);
    expect(th.busyUntil).toBeNull();
    expect(s.resources.gem).toBe(19);
    s.resources.gem = 0;
    const spot2 = bm.map.findFreeSpot(2, 2, 6, 16)!;
    const q = bm.placeNew('quarry', spot2.col, spot2.row, false, T0);
    expect(() => bm.speedUp(q.instanceId, T0)).toThrow(BuildError);
  });
  it('拆除生产建筑后工人变为空闲', () => {
    const { s, bm } = setup();
    const farm = byType(s, 'farm');
    bm.remove(farm.instanceId);
    expect(s.residents.filter((r) => r.workplace === farm.instanceId)).toHaveLength(0);
    expect(s.residents.filter((r) => r.status === 'idle')).toHaveLength(2);
  });
});

describe('生产与居民', () => {
  it('满员满效率产量 = 配置值；没有工人时只有 20%', () => {
    const { s, pm } = setup((s) => s.residents.forEach((r) => { r.happiness = 100; }));
    const farm = byType(s, 'farm');
    // 2 名农民（对口加成 1.25，封顶 100%）
    expect(buildingOutput(s, farm).perHour).toBeCloseTo(140);
    for (const r of s.residents.filter((r) => r.workplace === farm.instanceId)) pm.unassign(r.id);
    expect(buildingOutput(s, farm).perHour).toBeCloseTo(140 * ECON.output_without_workers);
  });
  it('效率受健康、幸福度和职业影响', () => {
    const { s } = setup();
    const r = s.residents[0];
    r.health = 100; r.happiness = 100;
    expect(efficiency(r, 'farm')).toBeCloseTo(1.25);
    expect(efficiency(r, 'lumber_mill')).toBeCloseTo(1);
    r.health = 50; r.happiness = 0;
    expect(efficiency(r, 'lumber_mill')).toBeCloseTo(0.3);
  });
  it('升级中的建筑暂停生产', () => {
    const { s } = setup();
    const farm = byType(s, 'farm');
    farm.busyType = 'upgrade'; farm.busyStart = T0; farm.busyUntil = T0 + 1000;
    expect(buildingOutput(s, farm).perHour).toBe(0);
  });
  it('一小时模拟：产出、吃粮符合速率', () => {
    const { s, rm } = setup();
    const before = { ...s.resources };
    const rt = rates(s);
    simulate(s, 3600, rm);
    expect(s.resources.wood - before.wood).toBeCloseTo(rt.production.wood, 0);
    expect(s.resources.food - before.food).toBeCloseTo(rt.production.food - 4 * ECON.food_per_resident_hour, 0);
  });
  it('没有粮食时幸福度下降、不会有新居民', () => {
    const { s, rm } = setup((s) => { s.resources.food = 0; s.buildings = s.buildings.filter((b) => b.buildingId !== 'farm'); s.residents.forEach((r) => { if (r.workplace && !s.buildings.some((b) => b.instanceId === r.workplace)) { r.workplace = null; r.status = 'idle'; } }); });
    const r = simulate(s, 3 * 3600, rm);
    expect(r.starving).toBe(true);
    expect(s.residents.every((x) => x.happiness < 40)).toBe(true);
    expect(s.residents).toHaveLength(4);
  });
  it('有空房和粮食时每 2 分钟来一位新居民，并自动安排工作', () => {
    const { s, rm } = setup();
    expect(populationCap(s)).toBe(4 + 2 * 4);
    const r = simulate(s, ECON.resident_arrival_sec * 3 + 1, rm);
    expect(r.arrived).toHaveLength(3);
    expect(s.residents).toHaveLength(7);
    expect(new Set(s.residents.map((x) => x.id)).size).toBe(7);
  });
  it('长时间工作会生病；医务室治疗；休息恢复', () => {
    const { s, rm, pm } = setup();
    const w = s.residents[0];
    w.health = 30;
    simulate(s, 3 * 3600, rm);
    expect(w.status).toBe('sick');
    expect(w.workplace).toBeNull();
    expect(() => pm.heal(w.id)).toThrow(PopulationError); // 没有医务室
    expect(() => pm.assign(w.id, byType(s, 'farm').instanceId)).toThrow(PopulationError);
    const r2 = s.residents[1];
    pm.rest(r2.id);
    r2.health = 50;
    simulate(s, 3600 * 5, rm);
    expect(r2.status).toBe('idle');
    expect(r2.health).toBe(100);
  });
  it('分配：岗位满时拒绝，调岗成功', () => {
    const { s, pm } = setup();
    const farm = byType(s, 'farm'), mill = byType(s, 'lumber_mill');
    const millWorker = s.residents.find((r) => r.workplace === mill.instanceId)!;
    expect(() => pm.assign(millWorker.id, farm.instanceId)).toThrowError(/没有空余岗位/);
    const farmer = s.residents.find((r) => r.workplace === farm.instanceId)!;
    pm.unassign(farmer.id);
    pm.assign(millWorker.id, farm.instanceId);
    expect(millWorker.workplace).toBe(farm.instanceId);
  });
  it('新居民名字和职业确定性生成', () => {
    expect(residentName(5)).toBe(residentName(5));
    expect(professionFor(9)).toBe(professionFor(9));
    const counts: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) counts[professionFor(i)] = (counts[professionFor(i)] ?? 0) + 1;
    expect(Object.keys(counts).length).toBe(6);
  });
});

describe('离线收益', () => {
  it('离线 2 小时：按速率结算', () => {
    const { s, tm } = setup();
    const wood0 = s.resources.wood;
    const rate = rates(s).production.wood;
    const r = tm.advance(T0 + 2 * 3600_000, true);
    expect(r.capped).toBe(false);
    expect(r.simulatedSec).toBe(7200);
    expect(s.resources.wood - wood0).toBeCloseTo(Math.min(2 * rate, 1000 - wood0), 0);
    expect(s.resource_log.some((l) => l.reason === '离线收益')).toBe(true);
  });
  it('超过 12 小时只结算 12 小时；仓库满了就不再增加', () => {
    const { s, tm } = setup();
    const r = tm.advance(T0 + 30 * 3600_000, true);
    expect(r.capped).toBe(true);
    expect(r.simulatedSec).toBe(12 * 3600);
    expect(s.resources.wood).toBe(1000);
    expect(s.last_tick_time).toBe(T0 + 30 * 3600_000);
  });
  it('离线期间完工的建筑从完工时刻开始按新等级生产', () => {
    const { s, tm, bm } = setup((s) => { s.resources.wood = 0; s.resources.food = 900; });
    const farm = byType(s, 'farm');
    farm.busyType = 'upgrade'; farm.busyStart = T0; farm.busyUntil = T0 + 3600_000;
    const r = tm.advance(T0 + 2 * 3600_000, true);
    expect(r.completed.map((b) => b.instanceId)).toContain(farm.instanceId);
    expect(farm.level).toBe(2);
    // 第一小时升级中不产粮，第二小时按 2 级产量
    const l2 = levelData('farm', 2).production_rate;
    expect(r.gained.food).toBeGreaterThan(l2 * 0.5);
    expect(r.gained.food).toBeLessThan(l2 * 1.05);
    expect(bm.busyCount).toBe(0);
  });
  it('系统时间往回调：不发放收益', () => {
    const { s, tm } = setup();
    s.last_tick_time = T0 + 10 * 3600_000; // 存档记录的时间在“未来”
    const wood0 = s.resources.wood;
    const r = tm.advance(T0, true);
    expect(r.anomaly).toBe(true);
    expect(s.resources.wood).toBe(wood0);
    expect(s.last_tick_time).toBe(T0);
  });
  it('在线每秒结算与一次性离线结算结果一致', () => {
    const a = setup(), b = setup();
    for (let i = 1; i <= 600; i++) a.tm.advance(T0 + i * 1000);
    b.tm.advance(T0 + 600_000, true);
    for (const k of ['wood', 'food', 'gold'] as const) expect(a.s.resources[k]).toBeCloseTo(b.s.resources[k], 1);
  });
});

describe('存档 v2 → v3', () => {
  it('加入起始居民（分配到已有农场和伐木场）和结算时间', () => {
    const v2 = { save_version: 2, created_at: 1, last_save_time: 12345, player: { name: 'p', level: 1, exp: 0 },
      resources: { wood: 1, food: 2, stone: 3, iron: 4, gold: 5, gem: 6 },
      buildings: [
        { instanceId: 'b_castle', buildingId: 'castle', col: 9, row: 9, level: 1, busyUntil: null, flipped: false },
        { instanceId: 'x1', buildingId: 'farm', col: 6, row: 9, level: 1, busyUntil: null, flipped: false },
      ] };
    const s = migrateSave(v2);
    expect(s.save_version).toBe(SAVE_VERSION);
    expect(s.residents).toHaveLength(4);
    expect(s.residents.filter((r) => r.workplace === 'x1')).toHaveLength(2);
    expect(s.residents.filter((r) => r.workplace === null && r.status === 'idle')).toHaveLength(2);
    expect(s.last_tick_time).toBe(12345);
  });
});
