import { describe, expect, it } from 'vitest';
import { cellCenterToWorld, cellToWorld, depthFor, footprintCells, mapBounds, worldToCell, worldToCellFloat, TILE_W, TILE_H } from '@/game/utils/IsoMath';

describe('IsoMath', () => {
  it('格子 (0,0) 位于原点，(1,0) 向右下，(0,1) 向左下', () => {
    expect(cellToWorld(0, 0)).toEqual({ x: 0, y: 0 });
    expect(cellToWorld(1, 0)).toEqual({ x: TILE_W / 2, y: TILE_H / 2 });
    expect(cellToWorld(0, 1)).toEqual({ x: -TILE_W / 2, y: TILE_H / 2 });
  });

  it('正向与反向转换互逆（含原点偏移）', () => {
    const o = { originX: 300, originY: 120 };
    for (let c = -5; c < 25; c += 3) for (let r = -5; r < 25; r += 4) {
      const p = cellToWorld(c, r, o);
      const back = worldToCellFloat(p.x, p.y, o);
      expect(back.col).toBeCloseTo(c, 9);
      expect(back.row).toBeCloseTo(r, 9);
    }
  });

  it('点击格子中心与菱形内部点映射到同一格', () => {
    const o = { originX: 0, originY: 0 };
    const center = cellCenterToWorld(7, 3, o);
    expect(worldToCell(center.x, center.y, o)).toEqual({ col: 7, row: 3 });
    // 靠近四个顶点内侧
    expect(worldToCell(center.x + TILE_W / 2 - 4, center.y, o)).toEqual({ col: 7, row: 3 });
    expect(worldToCell(center.x - TILE_W / 2 + 4, center.y, o)).toEqual({ col: 7, row: 3 });
    expect(worldToCell(center.x, center.y - TILE_H / 2 + 2, o)).toEqual({ col: 7, row: 3 });
    expect(worldToCell(center.x, center.y + TILE_H / 2 - 2, o)).toEqual({ col: 7, row: 3 });
  });

  it('菱形外的点落到相邻格子', () => {
    const c = cellCenterToWorld(5, 5);
    expect(worldToCell(c.x + TILE_W / 2 - 2, c.y - TILE_H / 2 + 2)).toEqual({ col: 5, row: 4 }); // 右上 → row-1
    expect(worldToCell(c.x - TILE_W / 2 + 2, c.y + TILE_H / 2 - 2)).toEqual({ col: 5, row: 6 }); // 左下 → row+1
  });

  it('深度：越靠下（y 越大）越靠前', () => {
    expect(depthFor(100)).toBeLessThan(depthFor(101));
    expect(depthFor(100, 5)).toBeGreaterThan(depthFor(100, 1));
  });

  it('多格占地', () => {
    expect(footprintCells(2, 3, 2, 2)).toEqual([
      { col: 2, row: 3 }, { col: 3, row: 3 }, { col: 2, row: 4 }, { col: 3, row: 4 },
    ]);
  });

  it('地图包围盒', () => {
    const b = mapBounds(10, 10);
    expect(b.width).toBe(10 * TILE_W);
    expect(b.height).toBe(10 * TILE_H);
  });
});
