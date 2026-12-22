import type { GameState, ResourceType, Resident, BuildingInstance } from '@/game/config/GameState';
import { simulate, populationCap, ECON } from '@/game/systems/EconomySystem';
import type { ResourceManager } from './ResourceManager';
import type { BuildingManager } from './BuildingManager';
import type { TechManager } from './TechManager';
import type { MilitaryManager } from './MilitaryManager';
import type { WorldManager } from './WorldManager';
import { techEffects } from '@/game/tech/effects';
import { TECH_BY_ID } from '@/game/tech/data';
import { SOLDIER_BY_ID } from '@/game/military/data';

export interface AdvanceResult {
  /** 实际经过的时间（秒） */
  elapsedSec: number;
  /** 参与结算的时间（秒，离线上限内） */
  simulatedSec: number;
  capped: boolean;
  /** 系统时间被往回调 */
  anomaly: boolean;
  gained: Record<ResourceType, number>;
  foodEaten: number;
  starving: boolean;
  arrived: Resident[];
  completed: BuildingInstance[];
  fellSick: number;
  /** 完成的研究（文字） */
  researched: string[];
  /** 完成的训练（文字） */
  trained: string[];
  /** 恢复的伤兵 */
  healed: number;
  /** 返回的出征部队 */
  marches: number;
}

/**
 * 游戏时间：每秒结算生产，以及重新进入游戏时的离线收益。
 * 在线与离线走同一个 advance()，按建筑完工时间和 10 分钟步长分段模拟，结果一致。
 */
export class TimeManager {
  private pending: Partial<Record<ResourceType, number>> = {};
  private pendingSince = 0;

  constructor(private state: GameState, private rm: ResourceManager, private bm: BuildingManager, private tech?: TechManager, private military?: MilitaryManager, private world?: WorldManager) {}

  get offlineCapSec() { return (ECON.offline_cap_hours + techEffects(this.state).offlineHours) * 3600; }

  advance(now = Date.now(), offline = false): AdvanceResult {
    const s = this.state;
    const r: AdvanceResult = {
      elapsedSec: 0, simulatedSec: 0, capped: false, anomaly: false,
      gained: { wood: 0, food: 0, stone: 0, iron: 0, gold: 0, gem: 0 }, foodEaten: 0, starving: false, arrived: [], completed: [], fellSick: 0,
      researched: [], trained: [], healed: 0, marches: 0,
    };
    const from = s.last_tick_time || now;
    if (now < from - ECON.time_anomaly_tolerance_sec * 1000) {
      // 系统时间被往回调：不发放收益，从现在重新计时（防止来回改时间刷资源）
      r.anomaly = true;
      s.last_tick_time = now;
      return r;
    }
    if (now <= from) return r;
    r.elapsedSec = (now - from) / 1000;
    const capMs = this.offlineCapSec * 1000;
    const end = from + Math.min(now - from, capMs);
    r.capped = now - from > capMs;

    let t = from;
    while (t < end) {
      // 分段：最长一个步长，且在建筑完工时切开（完工后的新等级从完工时刻开始生效）
      let stepEnd = Math.min(end, t + ECON.simulation_step_sec * 1000);
      for (const nc of [this.bm.nextCompletion(t), this.tech?.nextCompletion(t), this.military?.nextCompletion(t), this.world?.nextCompletion(t)]) if (nc != null && nc < stepEnd) stepEnd = nc;
      // 也在新居民到来时切开：新居民从到来时刻开始吃粮和工作，与在线逐秒结算一致
      if (s.residents.length < populationCap(s)) {
        const left = Math.max(1, ECON.resident_arrival_sec - s.arrival_progress) * 1000;
        if (t + left < stepEnd) stepEnd = t + left;
      }
      const st = simulate(s, (stepEnd - t) / 1000, this.rm);
      for (const k of Object.keys(st.gained) as ResourceType[]) r.gained[k] += st.gained[k];
      r.foodEaten += st.foodEaten;
      r.starving ||= st.starving;
      r.arrived.push(...st.arrived);
      r.fellSick += st.fellSick;
      if (this.military) r.healed += this.military.heal((stepEnd - t) / 1000);
      t = stepEnd;
      this.tickTimers(t, r);
    }
    r.simulatedSec = (end - from) / 1000;
    // 超过离线上限的时间不产出资源，但工程计时照常完成
    this.tickTimers(now, r);
    s.last_tick_time = now;
    if (offline) {
      for (const [k, v] of Object.entries(r.gained) as Array<[ResourceType, number]>) if (v >= 1) this.rm.pushLog(k, v, '离线收益', now);
    } else this.logProduction(r.gained, now);
    return r;
  }

  private tickTimers(t: number, r: AdvanceResult) {
    r.completed.push(...this.bm.tick(t));
    for (const x of this.tech?.tick(t) ?? []) r.researched.push(`${TECH_BY_ID[x.tech_id].name} ${x.level} 级`);
    for (const x of this.military?.tick(t) ?? []) r.trained.push(`${SOLDIER_BY_ID[x.type].name} ×${x.count}`);
    if (this.world) r.marches += this.world.tick(t);
  }

  /** 在线生产每分钟汇总记一条资源记录，避免每秒刷屏 */
  private logProduction(g: Record<ResourceType, number>, now: number) {
    for (const [k, v] of Object.entries(g) as Array<[ResourceType, number]>) if (v > 0) this.pending[k] = (this.pending[k] ?? 0) + v;
    if (!this.pendingSince) this.pendingSince = now;
    if (now - this.pendingSince < 60_000) return;
    for (const [k, v] of Object.entries(this.pending) as Array<[ResourceType, number]>) if (v >= 1) this.rm.pushLog(k, v, '建筑生产', now);
    this.pending = {};
    this.pendingSince = now;
  }
}
