import { CityMap, buildBlockReason, footprintOf, getBuildingDef, repairLayout, type MapDef } from '@/game/city/CityMap';
import { levelData, type Cost } from '@/game/config/buildingData';
import type { BuildingInstance, GameState } from '@/game/config/GameState';
import type { EventBus, GameEvents } from '@/game/utils/EventBus';
import type { ResourceManager } from './ResourceManager';
import { ECON } from '@/game/systems/EconomySystem';
import mainCity from '@/data/maps/main_city.json';
import { techEffects, extraBuildingCount } from '@/game/tech/effects';

export type BuildErrorCode = 'locked' | 'max_count' | 'invalid_position' | 'not_found' | 'not_removable' | 'busy'
  | 'max_level' | 'castle_level' | 'town_hall_level' | 'builders' | 'resources' | 'not_busy';

export class BuildError extends Error {
  constructor(public code: BuildErrorCode, msg: string) { super(msg); }
}

export interface UpgradeInfo {
  nextLevel: number;
  cost: Cost;
  duration: number;
  /** 不能升级的原因（null 表示可以升级） */
  block: { code: BuildErrorCode; msg: string } | null;
}

/**
 * 建筑管理：建造、升级、移动、翻转、拆除、加速、计时。唯一允许修改 state.buildings 的模块。
 */
export class BuildingManager {
  readonly map: CityMap;
  private seq = 0;

  constructor(private state: GameState, private bus: EventBus<GameEvents>, private rm: ResourceManager, private onChange: () => void, mapDef: MapDef = mainCity as MapDef) {
    this.map = new CityMap(mapDef);
    const moved = repairLayout(this.map, state.buildings);
    if (moved > 0) { console.warn(`[Building] ${moved} 座建筑位置无效，已移到空位`); onChange(); }
  }

  get buildings() { return this.state.buildings; }
  get(id: string) { return this.state.buildings.find((b) => b.instanceId === id); }
  get castle() { return this.state.buildings.find((b) => b.buildingId === 'castle'); }
  get townLevel() { return this.castle?.level ?? 1; }

  /** 正在施工的建筑数量（建造 + 升级） */
  get busyCount() { return this.state.buildings.filter((b) => b.busyUntil != null).length; }
  get builderSlots() { return ECON.builder_slots; }

  canBuild(buildingId: string) { return buildBlockReason(this.state.buildings, buildingId, this.townLevel, extraBuildingCount(this.state, buildingId)); }
  /** 该建筑的数量上限（含“扩建许可”科技） */
  maxCount(buildingId: string) { return getBuildingDef(buildingId).max_count + extraBuildingCount(this.state, buildingId); }
  /** 施工时间（含“建筑学”科技） */
  duration(base: number) { return base > 0 ? Math.max(1, Math.round(base * techEffects(this.state).buildTime)) : 0; }

  buildCost(buildingId: string): Cost { return levelData(buildingId, 1).upgrade_cost; }

  placeNew(buildingId: string, col: number, row: number, flipped = false, now = Date.now()): BuildingInstance {
    const block = this.canBuild(buildingId);
    if (block === 'locked') throw new BuildError('locked', `需要城镇 ${getBuildingDef(buildingId).unlock_town_level} 级`);
    if (block === 'max_count') throw new BuildError('max_count', '已达到该建筑的数量上限');
    if (!this.map.checkBuilding(buildingId, col, row).ok) throw new BuildError('invalid_position', '这里不能建造');
    const dur = this.duration(levelData(buildingId, 1).upgrade_duration);
    if (dur > 0 && this.busyCount >= this.builderSlots) throw new BuildError('builders', `建造队列已满（${this.busyCount}/${this.builderSlots}），请等待当前工程完成`);
    const cost = this.buildCost(buildingId);
    if (!this.rm.canAfford(cost)) throw new BuildError('resources', this.missingText(cost));
    this.rm.spend(cost, `建造${getBuildingDef(buildingId).building_name}`);
    const b: BuildingInstance = {
      instanceId: `b_${now.toString(36)}_${(this.seq++).toString(36)}`,
      buildingId, col, row, level: 1, flipped,
      busyStart: dur > 0 ? now : null,
      busyUntil: dur > 0 ? now + dur * 1000 : null,
      busyType: dur > 0 ? 'build' : null,
    };
    this.map.place(b);
    this.state.buildings.push(b);
    this.onChange();
    if (!b.busyUntil) this.bus.emit('building.built', { buildingId, instanceId: b.instanceId });
    return b;
  }

  /** 升级信息与限制检查（UI 用来显示费用和禁用原因） */
  upgradeInfo(id: string): UpgradeInfo | null {
    const b = this.get(id);
    if (!b) return null;
    const def = getBuildingDef(b.buildingId);
    const next = b.level + 1;
    if (b.level >= def.max_level) return { nextLevel: next, cost: {}, duration: 0, block: { code: 'max_level', msg: '已达到最高等级' } };
    const ld = levelData(b.buildingId, next);
    const info: UpgradeInfo = { nextLevel: next, cost: ld.upgrade_cost, duration: this.duration(ld.upgrade_duration), block: null };
    const block = (code: BuildErrorCode, msg: string) => { info.block = { code, msg }; return info; };
    if (b.busyUntil != null) return block('busy', b.busyType === 'build' ? '建造中' : '升级中');
    if (b.buildingId === 'castle') {
      const th = this.state.buildings.find((x) => x.buildingId === 'town_hall' && x.busyType !== 'build');
      if (!th || th.level < b.level) return block('town_hall_level', `需要市政厅达到 ${b.level} 级`);
    } else if (next > this.townLevel) {
      return block('castle_level', `需要城堡达到 ${next} 级`);
    }
    if (this.busyCount >= this.builderSlots) return block('builders', `建造队列已满（${this.busyCount}/${this.builderSlots}）`);
    if (!this.rm.canAfford(ld.upgrade_cost)) return block('resources', this.missingText(ld.upgrade_cost));
    return info;
  }

  upgrade(id: string, now = Date.now()): BuildingInstance {
    const info = this.upgradeInfo(id);
    if (!info) throw new BuildError('not_found', '建筑不存在');
    if (info.block) throw new BuildError(info.block.code, info.block.msg);
    const b = this.get(id)!;
    this.rm.spend(info.cost, `升级${getBuildingDef(b.buildingId).building_name}到 ${info.nextLevel} 级`);
    b.busyType = 'upgrade';
    b.busyStart = now;
    b.busyUntil = now + info.duration * 1000;
    this.onChange();
    this.bus.emit('building.upgrade_started', { buildingId: b.buildingId, instanceId: id, level: info.nextLevel });
    return b;
  }

  /** 用宝石立即完成：每 ECON.speedup_minutes_per_gem 分钟 1 宝石，至少 1 颗 */
  speedUpCost(b: BuildingInstance, now = Date.now()) {
    if (b.busyUntil == null) return 0;
    const min = Math.max(0, (b.busyUntil - now) / 60000);
    return Math.max(1, Math.ceil(min / ECON.speedup_minutes_per_gem));
  }

  speedUp(id: string, now = Date.now()) {
    const b = this.get(id);
    if (!b) throw new BuildError('not_found', '建筑不存在');
    if (b.busyUntil == null) throw new BuildError('not_busy', '没有进行中的工程');
    const gems = this.speedUpCost(b, now);
    if (!this.rm.canAfford({ gem: gems })) throw new BuildError('resources', `宝石不足（需要 ${gems}）`);
    this.rm.spend({ gem: gems }, `加速${getBuildingDef(b.buildingId).building_name}`);
    b.busyUntil = now;
    this.tick(now);
    return gems;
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
    // 原来在这里工作的居民变为空闲
    for (const r of this.state.residents) if (r.workplace === id) { r.workplace = null; if (r.status === 'working') r.status = 'idle'; }
    this.onChange();
    this.bus.emit('building.removed', { buildingId: b.buildingId, instanceId: id });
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

  /** 下一个工程完成的时间（用于离线模拟分段） */
  nextCompletion(after: number): number | null {
    let t: number | null = null;
    for (const b of this.state.buildings) if (b.busyUntil != null && b.busyUntil > after && (t == null || b.busyUntil < t)) t = b.busyUntil;
    return t;
  }

  progress(b: BuildingInstance, now = Date.now()): number | null {
    if (b.busyUntil == null) return null;
    const start = b.busyStart ?? b.busyUntil;
    const total = Math.max(1, b.busyUntil - start);
    return Math.min(1, Math.max(0, (now - start) / total));
  }

  footprint(b: BuildingInstance) { return footprintOf(b.buildingId); }

  private missingText(cost: Cost) {
    const NAME: Record<string, string> = { wood: '木材', food: '粮食', stone: '石料', iron: '铁矿', gold: '金币', gem: '宝石' };
    const m = this.rm.missing(cost);
    return '资源不足：' + Object.entries(m).map(([k, v]) => `${NAME[k]}缺 ${Math.ceil(v!)}`).join('，');
  }
}

/** 等级 → 外观档位（1–3 级 / 4–7 级 / 8 级以上） */
export function tierForLevel(level: number): 1 | 2 | 3 {
  return level >= 8 ? 3 : level >= 4 ? 2 : 1;
}
