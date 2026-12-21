import { describe, expect, it } from 'vitest';
import { CityMap, repairLayout, buildBlockReason, footprintOf, type MapDef } from '@/game/city/CityMap';
import { isoSort, inFront } from '@/game/city/isoSort';
import { createNewGameState, SAVE_VERSION, type BuildingInstance } from '@/game/config/GameState';
import { migrateSave, encodeSave, decodeSave } from '@/storage/SaveMigration';
import mainCity from '@/data/maps/main_city.json';

const tiny: MapDef = {
  id: 'tiny', cols: 6, rows: 5, start_buildings: [],
  terrain: [
    '......',
    '..~...',
    '......',
    '....T.',
    '=.....',
  ],
};
const B = (id: string, buildingId: string, col: number, row: number): BuildingInstance =>
  ({ instanceId: id, buildingId, col, row, level: 1, busyUntil: null, flipped: false });

describe('CityMap 占地与放置', () => {
  it('合法位置可放置，越界/水/树/道路不可放置', () => {
    const m = new CityMap(tiny);
    expect(m.check(2, 2, 3, 0).ok).toBe(true);
    expect(m.check(2, 2, 5, 0).reason).toBe('out_of_bounds');
    expect(m.check(2, 2, 1, 0).reason).toBe('terrain');   // (2,1) 是水
    expect(m.check(1, 1, 4, 3).reason).toBe('terrain');   // 树
    expect(m.check(1, 1, 0, 4).reason).toBe('terrain');   // 道路
    expect(m.check(1, 1, -1, 0).reason).toBe('out_of_bounds');
  });

  it('逐格返回合法性，用于红/绿高亮', () => {
    const m = new CityMap(tiny);
    const c = m.check(2, 2, 1, 0);
    expect(c.cells).toHaveLength(4);
    expect(c.cells.filter((x) => !x.ok)).toEqual([{ col: 2, row: 1, ok: false }]);
  });

  it('不能与其他建筑重叠；移动时忽略自身', () => {
    const m = new CityMap(tiny);
    const farm = B('f', 'farm', 3, 0);
    m.place(farm);
    expect(m.checkBuilding('house', 4, 1).reason).toBe('occupied');
    expect(m.checkBuilding('farm', 4, 0, 'f').ok).toBe(true);
    expect(m.move(farm, 4, 0)).toBe(true);
    expect(m.occupant(3, 0)).toBeNull();
    expect(m.occupant(5, 1)).toBe('f');
    expect(m.move(farm, 4, 2)).toBe(false); // (4,3) 是树
    expect(farm.col).toBe(4);
    expect(() => m.place(B('h', 'house', 5, 0))).toThrow();
  });

  it('拆除后格子空出', () => {
    const m = new CityMap(tiny);
    const h = B('h', 'house', 0, 0);
    m.place(h); m.remove(h);
    expect(m.occupant(0, 0)).toBeNull();
  });

  it('空位搜索从指定位置向外扩展', () => {
    const m = new CityMap(tiny);
    m.place(B('f', 'farm', 3, 0));
    const spot = m.findFreeSpot(2, 2, 3, 0)!;
    expect(m.check(2, 2, spot.col, spot.row).ok).toBe(true);
    expect(Math.max(Math.abs(spot.col - 3), Math.abs(spot.row - 0))).toBeLessThanOrEqual(2);
    expect(m.findFreeSpot(10, 10, 0, 0)).toBeNull();
  });

  it('修复布局：重叠/非法的建筑被移到空位', () => {
    const m = new CityMap(tiny);
    const list = [B('a', 'farm', 3, 0), B('b', 'farm', 3, 0), B('c', 'house', 2, 1)];
    const moved = repairLayout(m, list);
    expect(moved).toBe(2);
    const cells = new Set<string>();
    for (const b of list) {
      const { w, h } = footprintOf(b.buildingId);
      for (let r = b.row; r < b.row + h; r++) for (let c = b.col; c < b.col + w; c++) {
        expect(cells.has(`${c},${r}`)).toBe(false); cells.add(`${c},${r}`);
        expect(m.isBuildableTerrain(c, r)).toBe(true);
      }
    }
  });
});

describe('主城地图配置', () => {
  it('尺寸正确，起始建筑全部合法且不重叠', () => {
    expect(mainCity.terrain).toHaveLength(mainCity.rows);
    for (const row of mainCity.terrain) expect(row).toHaveLength(mainCity.cols);
    const m = new CityMap(mainCity as MapDef);
    const s = createNewGameState();
    for (const b of s.buildings) expect(() => m.place(b)).not.toThrow();
    expect(s.buildings.find((b) => b.buildingId === 'castle')).toBeTruthy();
  });
  it('有足够的空地建造', () => {
    const m = new CityMap(mainCity as MapDef);
    m.rebuild(createNewGameState().buildings);
    let free = 0;
    for (let r = 0; r < m.rows; r++) for (let c = 0; c < m.cols; c++) if (m.isBuildableTerrain(c, r) && !m.occupant(c, r)) free++;
    expect(free).toBeGreaterThan(200);
  });
});

describe('数量上限与解锁', () => {
  it('城镇等级不足时锁定，达到数量上限时禁止', () => {
    const list = [B('c', 'castle', 0, 0)];
    expect(buildBlockReason(list, 'iron_mine', 1)).toBe('locked');
    expect(buildBlockReason(list, 'iron_mine', 2)).toBeNull();
    expect(buildBlockReason(list, 'castle', 5)).toBe('max_count');
    const houses = Array.from({ length: 8 }, (_, i) => B('h' + i, 'house', i, 0));
    expect(buildBlockReason(houses, 'house', 1)).toBe('max_count');
  });
});

describe('等距遮挡排序', () => {
  const it3 = (id: string, col: number, row: number, w = 1, h = 1) => ({ id, col, row, w, h });
  it('紧贴 3×3 城堡右侧的 1×1 房子画在城堡之后（落地点排序会出错的情况）', () => {
    const castle = it3('castle', 0, 0, 3, 3), house = it3('house', 3, 0);
    expect(inFront(house, castle)).toBe(true);
    expect(isoSort([house, castle])).toEqual(['castle', 'house']);
  });
  it('左下方的物体在前，右上方无关物体不互相约束', () => {
    const a = it3('a', 0, 3), b = it3('b', 0, 0, 2, 2), far = it3('far', 6, -3);
    const order = isoSort([a, b, far]);
    expect(order.indexOf('b')).toBeLessThan(order.indexOf('a'));
  });
  it('任意布局下排序满足所有前后关系', () => {
    const items = [it3('c', 9, 9, 3, 3), it3('h1', 8, 13), it3('h2', 13, 13), it3('f', 6, 9, 2, 2), it3('l', 13, 7, 2, 2), it3('t1', 12, 9), it3('t2', 9, 12), it3('t3', 5, 5)];
    const order = isoSort(items);
    const pos = new Map(order.map((id, i) => [id, i]));
    for (const a of items) for (const b of items) if (a !== b && inFront(a, b)) expect(pos.get(a.id)!).toBeGreaterThan(pos.get(b.id)!);
  });
});

describe('存档 v1 → v2 迁移', () => {
  it('只有临时城堡的 v1 存档换成起始村庄，保留城堡等级和其他数据', () => {
    const v1 = { save_version: 1, created_at: 1, last_save_time: 2, player: { name: '老玩家', level: 3, exp: 5 },
      resources: { wood: 1, food: 2, stone: 3, iron: 4, gold: 5, gem: 6 },
      buildings: [{ instanceId: 'b_castle', buildingId: 'castle', col: 9, row: 9, level: 2, busyUntil: null }] };
    const s = migrateSave(v1);
    expect(s.save_version).toBe(SAVE_VERSION);
    expect(s.player.name).toBe('老玩家');
    expect(s.resources.gold).toBe(5);
    expect(s.buildings.length).toBeGreaterThan(1);
    expect(s.buildings.find((b) => b.buildingId === 'castle')!.level).toBe(2);
    expect(s.buildings.every((b) => b.flipped === false)).toBe(true);
  });
  it('v2 存档编码解码往返不变', () => {
    const s = createNewGameState(); s.buildings[1].flipped = true;
    expect(decodeSave(encodeSave(s)).buildings[1].flipped).toBe(true);
  });
});
