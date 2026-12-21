/**
 * 等距坐标转换（2:1 菱形，Tile 128 × 64）。
 *
 * 三套坐标：
 *  - 格子坐标 (col,row)：逻辑地图坐标，整数为格子，小数为格内位置。
 *  - 世界坐标 (x,y)：Phaser 世界中的像素位置，格子 (0,0) 的菱形顶点位于 originX/originY。
 *  - 屏幕坐标：手指位置。由 Phaser 相机 getWorldPoint() 转成世界坐标后再反向映射到格子。
 *
 * 纯函数，不依赖 Phaser，可直接单元测试。
 */
export const TILE_W = 128;
export const TILE_H = 64;

export interface Point { x: number; y: number }
export interface Cell { col: number; row: number }

export interface IsoOrigin { originX: number; originY: number }

const HALF_W = TILE_W / 2;
const HALF_H = TILE_H / 2;

/** 格子 → 世界坐标（返回菱形顶部顶点；格中心为 y + HALF_H） */
export function cellToWorld(col: number, row: number, o: IsoOrigin = { originX: 0, originY: 0 }): Point {
  return {
    x: o.originX + (col - row) * HALF_W,
    y: o.originY + (col + row) * HALF_H,
  };
}

/** 格子中心 → 世界坐标 */
export function cellCenterToWorld(col: number, row: number, o?: IsoOrigin): Point {
  const p = cellToWorld(col, row, o);
  return { x: p.x, y: p.y + HALF_H };
}

/** 世界坐标 → 连续格子坐标（cellToWorld 的逆运算） */
export function worldToCellFloat(x: number, y: number, o: IsoOrigin = { originX: 0, originY: 0 }): Cell {
  const dx = (x - o.originX) / HALF_W;
  const dy = (y - o.originY) / HALF_H;
  return { col: (dy + dx) / 2, row: (dy - dx) / 2 };
}

/** 世界坐标（例如点击位置）→ 所在格子（整数） */
export function worldToCell(x: number, y: number, o?: IsoOrigin): Cell {
  const c = worldToCellFloat(x, y, o);
  return { col: Math.floor(c.col), row: Math.floor(c.row) };
}

/**
 * 深度排序值（Y-Sorting）。
 * 以物体“落地点”的世界 y 为主键；同一 y 时用 x 打破平局，保证稳定。
 * 多格建筑应传入其最靠前（col+row 最大）那一格的落地点。
 */
export function depthFor(worldFootY: number, worldX = 0): number {
  return worldFootY * 10 + worldX * 0.001;
}

/** 多格建筑占地：以 (col,row) 为左上角，返回覆盖的全部格子 */
export function footprintCells(col: number, row: number, w: number, h: number): Cell[] {
  const cells: Cell[] = [];
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) cells.push({ col: col + c, row: row + r });
  return cells;
}

/** 地图（cols × rows）在世界坐标中的包围盒，用于相机边界 */
export function mapBounds(cols: number, rows: number, o: IsoOrigin = { originX: 0, originY: 0 }) {
  const left = cellToWorld(0, rows, o).x;
  const right = cellToWorld(cols, 0, o).x;
  const top = o.originY;
  const bottom = cellToWorld(cols, rows, o).y;
  return { x: left, y: top, width: right - left, height: bottom - top };
}
