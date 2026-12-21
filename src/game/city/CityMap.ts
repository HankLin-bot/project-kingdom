/**
 * 主城地图逻辑（纯 TypeScript，不依赖 Phaser，可单元测试）。
 * 负责：地形查询、占地表、放置合法性、移动、空位搜索、数量上限。
 */
import buildingDefs from '@/data/buildings/buildings.json';
import type { BuildingInstance } from '@/game/config/GameState';

export type Terrain = '.' | 'b' | 'f' | '~' | ':' | '=' | 'T' | 'P' | 'R';
export interface MapDef { id: string; cols: number; rows: number; terrain: string[]; start_buildings: Array<{ buildingId: string; col: number; row: number }> }
export type BuildingDef = (typeof buildingDefs)[number];

const BUILDABLE = new Set(['.', 'b', 'f']);
const DEFS = new Map(buildingDefs.map((d) => [d.building_id, d]));

export function getBuildingDef(id: string): BuildingDef {
  const d = DEFS.get(id);
  if (!d) throw new Error(`未知建筑: ${id}`);
  return d;
}
export const allBuildingDefs = buildingDefs;

export function footprintOf(buildingId: string): { w: number; h: number } {
  const [w, h] = getBuildingDef(buildingId).footprint;
  return { w, h };
}

export type PlaceFailReason = 'out_of_bounds' | 'terrain' | 'occupied';
export interface PlaceCheck {
  ok: boolean;
  reason?: PlaceFailReason;
  cells: Array<{ col: number; row: number; ok: boolean }>;
}

export class CityMap {
  readonly cols: number;
  readonly rows: number;
  private terrain: string[];
  /** 每格被哪个建筑实例占用 */
  private occ: (string | null)[];

  constructor(readonly def: MapDef) {
    this.cols = def.cols; this.rows = def.rows; this.terrain = def.terrain;
    this.occ = new Array(this.cols * this.rows).fill(null);
  }

  inBounds(col: number, row: number) { return col >= 0 && row >= 0 && col < this.cols && row < this.rows; }
  terrainAt(col: number, row: number): Terrain { return (this.terrain[row]?.[col] ?? 'T') as Terrain; }
  isBuildableTerrain(col: number, row: number) { return this.inBounds(col, row) && BUILDABLE.has(this.terrainAt(col, row)); }
  occupant(col: number, row: number): string | null { return this.inBounds(col, row) ? this.occ[row * this.cols + col] : null; }

  /** 用存档中的建筑重建占地表 */
  rebuild(buildings: BuildingInstance[]) {
    this.occ.fill(null);
    for (const b of buildings) this.mark(b, b.instanceId);
  }

  private mark(b: { buildingId: string; col: number; row: number }, value: string | null) {
    const { w, h } = footprintOf(b.buildingId);
    for (let r = b.row; r < b.row + h; r++) for (let c = b.col; c < b.col + w; c++) {
      if (this.inBounds(c, r)) this.occ[r * this.cols + c] = value;
    }
  }

  /** 检查占地 w×h 放在 (col,row) 是否合法。ignoreId：移动时忽略自身占地 */
  check(w: number, h: number, col: number, row: number, ignoreId?: string): PlaceCheck {
    const cells: PlaceCheck['cells'] = [];
    let reason: PlaceFailReason | undefined;
    for (let r = row; r < row + h; r++) for (let c = col; c < col + w; c++) {
      let ok = true;
      if (!this.inBounds(c, r)) { ok = false; reason ??= 'out_of_bounds'; }
      else if (!BUILDABLE.has(this.terrainAt(c, r))) { ok = false; reason ??= 'terrain'; }
      else { const o = this.occ[r * this.cols + c]; if (o && o !== ignoreId) { ok = false; reason ??= 'occupied'; } }
      cells.push({ col: c, row: r, ok });
    }
    return { ok: !reason, reason, cells };
  }

  checkBuilding(buildingId: string, col: number, row: number, ignoreId?: string) {
    const { w, h } = footprintOf(buildingId);
    return this.check(w, h, col, row, ignoreId);
  }

  place(b: BuildingInstance) {
    const chk = this.checkBuilding(b.buildingId, b.col, b.row);
    if (!chk.ok) throw new Error(`无法放置: ${chk.reason}`);
    this.mark(b, b.instanceId);
  }

  remove(b: BuildingInstance) { this.mark(b, null); }

  /** 移动建筑（成功时修改 b 的坐标） */
  move(b: BuildingInstance, col: number, row: number): boolean {
    if (!this.checkBuilding(b.buildingId, col, row, b.instanceId).ok) return false;
    this.mark(b, null);
    b.col = col; b.row = row;
    this.mark(b, b.instanceId);
    return true;
  }

  /** 从 (nearCol,nearRow) 向外螺旋搜索可放置位置 */
  findFreeSpot(w: number, h: number, nearCol: number, nearRow: number, ignoreId?: string): { col: number; row: number } | null {
    const maxR = Math.max(this.cols, this.rows);
    for (let rad = 0; rad <= maxR; rad++) {
      for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
        const c = nearCol + dc, r = nearRow + dr;
        if (this.check(w, h, c, r, ignoreId).ok) return { col: c, row: r };
      }
    }
    return null;
  }

  /** 查找某格上的建筑实例 id */
  buildingAt(col: number, row: number) { return this.occupant(col, row); }
}

/* ---------------- 数量与解锁 ---------------- */

export function countBuildings(buildings: BuildingInstance[], buildingId: string) {
  return buildings.filter((b) => b.buildingId === buildingId).length;
}

export type BuildBlock = 'locked' | 'max_count' | null;
export function buildBlockReason(buildings: BuildingInstance[], buildingId: string, townLevel: number): BuildBlock {
  const d = getBuildingDef(buildingId);
  if (d.unlock_town_level > townLevel) return 'locked';
  if (countBuildings(buildings, buildingId) >= d.max_count) return 'max_count';
  return null;
}

/**
 * 修复存档中的建筑位置（地图改版、旧存档迁移后可能出现越界或重叠）。
 * 非法位置的建筑会被移到最近的空位；实在放不下的保留原位但不占格（不会发生在正常数据中）。
 * 返回被移动的建筑数量。
 */
export function repairLayout(map: CityMap, buildings: BuildingInstance[]): number {
  map.rebuild([]);
  let moved = 0;
  // 城堡优先，其次大建筑
  const order = [...buildings].sort((a, b) => (a.buildingId === 'castle' ? -1 : b.buildingId === 'castle' ? 1 : 0)
    || footprintOf(b.buildingId).w * footprintOf(b.buildingId).h - footprintOf(a.buildingId).w * footprintOf(a.buildingId).h);
  for (const b of order) {
    if (map.checkBuilding(b.buildingId, b.col, b.row).ok) { map.place(b); continue; }
    const { w, h } = footprintOf(b.buildingId);
    const spot = map.findFreeSpot(w, h, b.col, b.row);
    if (spot) { b.col = spot.col; b.row = spot.row; map.place(b); moved++; }
  }
  return moved;
}
