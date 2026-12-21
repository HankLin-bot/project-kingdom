import { describe, expect, it } from 'vitest';
import { BuildingManager, BuildError, tierForLevel } from '@/game/managers/BuildingManager';
import { createNewGameState } from '@/game/config/GameState';
import { ResourceManager } from '@/game/managers/ResourceManager';
import { EventBus, type GameEvents } from '@/game/utils/EventBus';

function setup() {
  const state = createNewGameState(0);
  const bus = new EventBus<GameEvents>();
  let changes = 0;
  const rm = new ResourceManager(state, bus);
  const bm = new BuildingManager(state, bus, rm, () => changes++);
  return { state, bus, bm, changes: () => changes };
}

describe('BuildingManager', () => {
  it('放置新建筑：进入建造状态，计时结束后完成并发出事件', () => {
    const { bm, bus } = setup();
    const spot = bm.map.findFreeSpot(1, 1, 12, 16)!;
    const built: string[] = [];
    bus.on('building.built', (e) => built.push(e.buildingId));
    const b = bm.placeNew('house', spot.col, spot.row, false, 1000);
    expect(b.busyType).toBe('build');
    expect(b.busyUntil).toBe(1000 + 10_000);
    expect(bm.progress(b, 6000)).toBeCloseTo(0.5);
    expect(bm.tick(5000)).toHaveLength(0);
    expect(bm.tick(11_000)).toHaveLength(1);
    expect(b.busyUntil).toBeNull();
    expect(built).toEqual(['house']);
  });

  it('非法位置、锁定、数量上限都会拒绝', () => {
    const { bm } = setup();
    expect(() => bm.placeNew('house', 0, 0)).toThrow(BuildError);           // 森林
    expect(() => bm.placeNew('iron_mine', 3, 16)).toThrowError(/城镇 2 级/); // 锁定
    expect(() => bm.placeNew('castle', 3, 16)).toThrowError(/上限/);
  });

  it('移动与翻转；不能移到非法位置', () => {
    const { bm } = setup();
    const farm = bm.buildings.find((b) => b.buildingId === 'farm')!;
    const spot = bm.map.findFreeSpot(2, 2, 4, 16, farm.instanceId)!;
    bm.move(farm.instanceId, spot.col, spot.row, true);
    expect([farm.col, farm.row, farm.flipped]).toEqual([spot.col, spot.row, true]);
    expect(() => bm.move(farm.instanceId, 0, 0)).toThrow(BuildError);
    expect([farm.col, farm.row]).toEqual([spot.col, spot.row]);
  });

  it('拆除普通建筑，核心建筑不可拆除', () => {
    const { bm } = setup();
    const house = bm.buildings.find((b) => b.buildingId === 'house')!;
    const n = bm.buildings.length;
    bm.remove(house.instanceId);
    expect(bm.buildings).toHaveLength(n - 1);
    expect(bm.map.occupant(house.col, house.row)).toBeNull();
    expect(() => bm.remove('b_castle')).toThrowError(/核心/);
  });

  it('每次修改都通知保存', () => {
    const { bm, changes } = setup();
    const spot = bm.map.findFreeSpot(1, 1, 12, 16)!;
    bm.placeNew('wall', spot.col, spot.row, true, 0);
    expect(changes()).toBeGreaterThan(0);
  });

  it('外观档位', () => {
    expect([1, 3, 4, 7, 8, 20].map(tierForLevel)).toEqual([1, 1, 2, 2, 3, 3]);
  });
});
