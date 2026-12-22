import type { GameState, ResourceType } from '@/game/config/GameState';
import type { Cost } from '@/game/config/buildingData';
import type { EventBus, GameEvents } from '@/game/utils/EventBus';
import { storageCapacity } from '@/game/systems/EconomySystem';

export const RESOURCE_TYPES: ResourceType[] = ['wood', 'food', 'stone', 'iron', 'gold', 'gem'];
export const RESOURCE_NAME: Record<ResourceType, string> = { wood: '木材', food: '粮食', stone: '石料', iron: '铁矿', gold: '金币', gem: '宝石' };
const LOG_MAX = 60;

export class InsufficientResourcesError extends Error {
  constructor(public missing: Cost) {
    super('资源不足：' + Object.entries(missing).map(([k, v]) => `${RESOURCE_NAME[k as ResourceType]}缺 ${Math.ceil(v!)}`).join('，'));
  }
}

/**
 * 所有资源修改的唯一入口。宝石没有容量上限，其余受城堡与仓库容量限制。
 * 资源内部保留小数（生产按秒累计），显示时取整。
 */
export class ResourceManager {
  constructor(private state: GameState, private bus: EventBus<GameEvents>) {}

  get(t: ResourceType) { return this.state.resources[t]; }
  /** 显示用整数 */
  amount(t: ResourceType) { return Math.floor(this.state.resources[t] + 1e-6); }

  capacity(t: ResourceType): number {
    if (t === 'gem') return Infinity;
    return storageCapacity(this.state)[t] ?? Infinity;
  }

  isFull(t: ResourceType) { return this.get(t) >= this.capacity(t) - 1e-6; }

  /**
   * 增加资源（受容量限制）。若当前已超过容量（例如拆了仓库），不会再增加，但也不会扣减。
   * 返回实际增加量。
   */
  add(t: ResourceType, amount: number, reason: string, log = true): number {
    if (!(amount > 0)) return 0;
    const cap = this.capacity(t);
    const cur = this.state.resources[t];
    const room = Math.max(0, cap - cur);
    const added = Math.min(amount, room);
    if (added <= 0) return 0;
    this.state.resources[t] = roundP(cur + added);
    if (log) this.pushLog(t, added, reason);
    this.bus.emit('resource.changed', { type: t, amount: added, total: this.state.resources[t], quiet: !log });
    return added;
  }

  /** 资源缺口（满足时返回空对象） */
  missing(cost: Cost): Cost {
    const m: Cost = {};
    for (const [k, v] of Object.entries(cost) as Array<[ResourceType, number]>) {
      const have = this.amount(k);
      if (have < v) m[k] = v - have;
    }
    return m;
  }

  canAfford(cost: Cost) { return Object.keys(this.missing(cost)).length === 0; }

  /** 扣除资源；不足时抛出 InsufficientResourcesError，且不扣任何资源 */
  spend(cost: Cost, reason: string) {
    const miss = this.missing(cost);
    if (Object.keys(miss).length) throw new InsufficientResourcesError(miss);
    for (const [k, v] of Object.entries(cost) as Array<[ResourceType, number]>) {
      if (!v) continue;
      this.state.resources[k] = roundP(this.state.resources[k] - v);
      this.pushLog(k, -v, reason);
      this.bus.emit('resource.changed', { type: k, amount: -v, total: this.state.resources[k] });
    }
  }

  /** 消耗（可以不足，扣到 0 为止），返回实际扣除量。用于居民吃粮 */
  consume(t: ResourceType, amount: number, reason: string, log = false): number {
    if (!(amount > 0)) return 0;
    const used = Math.min(amount, Math.max(0, this.state.resources[t]));
    this.state.resources[t] = roundP(this.state.resources[t] - used);
    if (log && used > 0) this.pushLog(t, -used, reason);
    if (used > 0) this.bus.emit('resource.changed', { type: t, amount: -used, total: this.state.resources[t] });
    return used;
  }

  pushLog(type: ResourceType, amount: number, reason: string, t = Date.now()) {
    const log = this.state.resource_log;
    log.push({ t, type, amount: Math.round(amount), reason });
    if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
  }
}

/** 保留 6 位小数：每秒累计的小额产量不会因舍入丢失 */
function roundP(x: number) { return Math.round(x * 1e6) / 1e6; }
