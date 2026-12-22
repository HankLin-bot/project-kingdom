import type { GameState } from '@/game/config/GameState';
import type { EventBus, GameEvents } from '@/game/utils/EventBus';
import type { ResourceManager } from './ResourceManager';
import type { Cost } from '@/game/config/buildingData';
import { ECON } from '@/game/systems/EconomySystem';
import { TECHS, TECH_BY_ID, techCost, techBaseTime, techAcademyNeed, type TechDef } from '@/game/tech/data';
import { techLevel } from '@/game/tech/effects';

export interface ResearchInfo { nextLevel: number; cost: Cost; duration: number; block: string | null; maxed: boolean }
export type TechNodeState = 'maxed' | 'researching' | 'available' | 'locked';

const NAME: Record<string, string> = { wood: '木材', food: '粮食', stone: '石料', iron: '铁矿', gold: '金币', gem: '宝石' };

/**
 * 科技管理：学院中研究科技（一次一项，按真实时间完成，离线照常推进），前置条件与学院等级限制。
 * 科技效果由 tech/effects.ts 统一计算，各系统读取。
 */
export class TechManager {
  constructor(private state: GameState, private bus: EventBus<GameEvents>, private rm: ResourceManager, private onChange: () => void) {}

  level(id: string) { return techLevel(this.state, id); }
  get research() { return this.state.research; }
  get academyLevel() {
    return this.state.buildings.filter((b) => b.buildingId === 'academy' && b.busyType !== 'build').reduce((m, b) => Math.max(m, b.level), 0);
  }
  /** 学院每级研究速度 +4%（最多 -40% 时间） */
  get speedFactor() { return Math.max(0.6, 1 - 0.04 * Math.max(0, this.academyLevel - 1)); }

  duration(t: TechDef, level: number) { return Math.max(1, Math.round(techBaseTime(t, level) * this.speedFactor)); }

  /** 未满足的前置条件文字（空表示满足） */
  missingPrereq(t: TechDef): string | null {
    const miss = t.requires.filter((r) => this.level(r.tech_id) < r.level);
    return miss.length ? '需要先研究：' + miss.map((r) => `${TECH_BY_ID[r.tech_id].name} ${r.level} 级`).join('、') : null;
  }

  info(id: string): ResearchInfo {
    const t = TECH_BY_ID[id];
    const lv = this.level(id);
    const next = lv + 1;
    if (lv >= t.max_level) return { nextLevel: next, cost: {}, duration: 0, block: '已研究到最高等级', maxed: true };
    const cost = techCost(t, next);
    const r: ResearchInfo = { nextLevel: next, cost, duration: this.duration(t, next), block: null, maxed: false };
    const pre = this.missingPrereq(t);
    if (!this.academyLevel) r.block = '需要先建造学院（城镇 3 级解锁）';
    else if (pre) r.block = pre;
    else if (this.academyLevel < techAcademyNeed(t, next)) r.block = `需要学院 ${techAcademyNeed(t, next)} 级`;
    else if (this.state.research) r.block = this.state.research.tech_id === id ? '正在研究中' : `正在研究「${TECH_BY_ID[this.state.research.tech_id].name}」，一次只能研究一项`;
    else if (!this.rm.canAfford(cost)) r.block = '资源不足：' + Object.entries(this.rm.missing(cost)).map(([k, v]) => `${NAME[k]}缺 ${Math.ceil(v!)}`).join('，');
    return r;
  }

  nodeState(id: string): TechNodeState {
    const t = TECH_BY_ID[id];
    if (this.state.research?.tech_id === id) return 'researching';
    if (this.level(id) >= t.max_level) return 'maxed';
    if (this.missingPrereq(t) || !this.academyLevel || this.academyLevel < techAcademyNeed(t, this.level(id) + 1)) return 'locked';
    return 'available';
  }

  start(id: string, now = Date.now()) {
    const i = this.info(id);
    if (i.block) throw new Error(i.block);
    const t = TECH_BY_ID[id];
    this.rm.spend(i.cost, `研究${t.name} ${i.nextLevel} 级`);
    this.state.research = { tech_id: id, level: i.nextLevel, start: now, end: now + i.duration * 1000 };
    this.onChange();
    this.bus.emit('tech.changed', { techId: id });
  }

  /** 完成到期的研究。返回完成的科技 */
  tick(now = Date.now()): Array<{ tech_id: string; level: number }> {
    const r = this.state.research;
    if (!r || r.end > now) return [];
    this.state.technologies[r.tech_id] = Math.max(this.level(r.tech_id), r.level);
    this.state.research = null;
    this.onChange();
    this.bus.emit('tech.completed', { techId: r.tech_id, level: r.level });
    this.bus.emit('tech.changed', { techId: r.tech_id });
    return [{ tech_id: r.tech_id, level: r.level }];
  }

  nextCompletion(after: number): number | null {
    const r = this.state.research;
    return r && r.end > after ? r.end : null;
  }

  progress(now = Date.now()) {
    const r = this.state.research;
    if (!r) return null;
    return Math.min(1, Math.max(0, (now - r.start) / Math.max(1, r.end - r.start)));
  }

  speedUpCost(now = Date.now()) {
    const r = this.state.research;
    if (!r) return 0;
    return Math.max(1, Math.ceil(Math.max(0, (r.end - now) / 60000) / ECON.speedup_minutes_per_gem));
  }

  speedUp(now = Date.now()) {
    if (!this.state.research) throw new Error('没有进行中的研究');
    const gems = this.speedUpCost(now);
    if (!this.rm.canAfford({ gem: gems })) throw new Error(`宝石不足（需要 ${gems}）`);
    this.rm.spend({ gem: gems }, `加速研究${TECH_BY_ID[this.state.research.tech_id].name}`);
    this.state.research.end = now;
    this.tick(now);
    return gems;
  }

  /** 已研究的总等级（用于统计） */
  get totalLevels() { return TECHS.reduce((s, t) => s + this.level(t.tech_id), 0); }
}
