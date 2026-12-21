import { CityMap, buildBlockReason, footprintOf, getBuildingDef, repairLayout, type MapDef } from '@/game/city/CityMap';
import type { BuildingInstance, GameState } from '@/game/config/GameState';
import type { EventBus, GameEvents } from '@/game/utils/EventBus';
import mainCity from '@/data/maps/main_city.json';

export class BuildError extends Error {
  constructor(public code: 'locked' | 'max_count' | 'invalid_position' | 'not_found' | 'not_removable' | 'busy', msg: string) { super(msg); }
}

/**
 * 建筑管理：放置、移动、翻转、拆除、建造计时。唯一允许修改 state.buildings 的模块。
 * Phase 2：建造暂不消耗资源（Phase 3 接入 ResourceManager 与升级费用）。
 */
export class BuildingManager {
  readonly map: CityMap;
  private seq = 0;

  constructor(private state: GameState, private bus: EventBus<GameEvents>, private onChange: () => void, mapDef: MapDef = mainCity as MapDef) {
    this.map = new CityMap(mapDef);
    const moved = repairLayout(this.map, state.buildings);
    if (moved > 0) { console.warn(`[Building] ${moved} 座建筑位置无效，已移到空位`); onChange(); }
  }

  get buildings() { return this.state.buildings; }
  get(id: string) { return this.state.buildings.find((b) => b.instanceId === id); }
  get townLevel() { return this.state.buildings.find((b) => b.buildingId === 'castle')?.level ?? 1; }

  canBuild(buildingId: string) { return buildBlockReason(this.state.buildings, buildingId, this.townLevel); }

  placeNew(buildingId: string, col: number, row: number, flipped = false, now = Date.now()): BuildingInstance {
    const block = this.canBuild(buildingId);
    if (block === 'locked') throw new BuildError('locked', `需要城镇 ${getBuildingDef(buildingId).unlock_town_level} 级`);
    if (block === 'max_count') throw new BuildError('max_count', '已达到该建筑的数量上限');
    if (!this.map.checkBuilding(buildingId, col, row).ok) throw new BuildError('invalid_position', '这里不能建造');
    const def = getBuildingDef(buildingId);
    const b: BuildingInstance = {
      instanceId: `b_${now.toString(36)}_${(this.seq++).toString(36)}`,
      buildingId, col, row, level: 1, flipped,
      busyStart: def.build_time > 0 ? now : null,
      busyUntil: def.build_time > 0 ? now + def.build_time * 1000 : null,
      busyType: def.build_time > 0 ? 'build' : null,
    };
    this.map.place(b);
    this.state.buildings.push(b);
    this.onChange();
    if (!b.busyUntil) this.bus.emit('building.built', { buildingId, instanceId: b.instanceId });
    return b;
  }

  move(id: string, col: number, row: number, flipped?: boolean) {
    const b = this.get(id);
    if (!b) throw new BuildError('not_found', '建筑不存在');
    if (!this.map.move(b, col, row)) throw new BuildError('invalid_position', '这里不能放置');
    if (flipped !== undefined) b.flipped = flipped;
    this.onChange();
    return b;
  }

  remove(id: string) {
    const b = this.get(id);
    if (!b) throw new BuildError('not_found', '建筑不存在');
    if (!getBuildingDef(b.buildingId).removable) throw new BuildError('not_removable', '核心建筑不能拆除');
    this.map.remove(b);
    this.state.buildings = this.state.buildings.filter((x) => x !== b);
    this.onChange();
  }

  /** 推进计时：完成到期的建造/升级。返回完成的建筑 */
  tick(now = Date.now()): BuildingInstance[] {
    const done: BuildingInstance[] = [];
    for (const b of this.state.buildings) {
      if (b.busyUntil != null && b.busyUntil <= now) {
        const type = b.busyType;
        b.busyUntil = null; b.busyStart = null; b.busyType = null;
        if (type === 'upgrade') { b.level += 1; this.bus.emit('building.upgraded', { buildingId: b.buildingId, instanceId: b.instanceId, level: b.level }); }
        else this.bus.emit('building.built', { buildingId: b.buildingId, instanceId: b.instanceId });
        done.push(b);
      }
    }
    if (done.length) this.onChange();
    return done;
  }

  /** 建造进度 0–1；空闲返回 null */
  progress(b: BuildingInstance, now = Date.now()): number | null {
    if (b.busyUntil == null) return null;
    const start = b.busyStart ?? b.busyUntil;
    const total = Math.max(1, b.busyUntil - start);
    return Math.min(1, Math.max(0, (now - start) / total));
  }

  footprint(b: BuildingInstance) { return footprintOf(b.buildingId); }
}

/** 等级 → 外观档位（1–3 级 / 4–7 级 / 8 级以上） */
export function tierForLevel(level: number): 1 | 2 | 3 {
  return level >= 8 ? 3 : level >= 4 ? 2 : 1;
}
