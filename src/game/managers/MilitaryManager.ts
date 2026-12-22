import type { ArmyCount, GameState, SoldierType } from '@/game/config/GameState';
import type { EventBus, GameEvents } from '@/game/utils/EventBus';
import type { ResourceManager } from './ResourceManager';
import type { Cost } from '@/game/config/buildingData';
import { ECON } from '@/game/systems/EconomySystem';
import { SOLDIERS, SOLDIER_BY_ID, SOLDIER_IDS, soldierStats, soldierPower, type SoldierStats } from '@/game/military/data';
import { techEffects } from '@/game/tech/effects';

export interface Check { cost: Cost; block: string | null }
export interface TrainInfo extends Check { duration: number }
export interface SoldierBattleInput { reserve: ArmyCount; stats: Record<SoldierType, SoldierStats> }
export interface ArmyLoss { type: SoldierType; dead: number; wounded: number; lost: number }

const NAME: Record<string, string> = { wood: '木材', food: '粮食', stone: '石料', iron: '铁矿', gold: '金币', gem: '宝石' };
const mul = (c: Cost, n: number): Cost => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v! * n]));

/**
 * 军队管理：兵营训练（一次一批，真实时间）、兵种升级、军队容量、出战编组、伤兵恢复、战斗力计算。
 */
export class MilitaryManager {
  constructor(private state: GameState, private bus: EventBus<GameEvents>, private rm: ResourceManager, private onChange: () => void) {}

  get m() { return this.state.military; }
  private bLevel(id: string) { return this.state.buildings.filter((b) => b.buildingId === id && b.busyType !== 'build').reduce((m, b) => Math.max(m, b.level), 0); }
  get barracksLevel() { return this.bLevel('barracks'); }

  /** 军队容量（健康 + 伤兵 + 训练中）：兵营每级 10 人，另加 10 */
  get armyCap() { return this.barracksLevel ? 10 + 10 * this.barracksLevel : 0; }
  /** 每场战斗可带的士兵数：4 + 兵营等级 × 2（最多 24） */
  get squadCap() { return this.barracksLevel ? Math.min(24, 4 + 2 * this.barracksLevel) : 0; }

  count(t: SoldierType) { return this.m.soldiers[t]; }
  get totalHealthy() { return SOLDIER_IDS.reduce((s, t) => s + this.m.soldiers[t], 0); }
  get totalWounded() { return SOLDIER_IDS.reduce((s, t) => s + this.m.wounded[t], 0); }
  get inTraining() { return this.m.training?.count ?? 0; }
  /** 出征中的士兵（由世界地图设置） */
  marching: () => ArmyCount = () => ({ infantry: 0, archer: 0, cavalry: 0 });
  get totalMarching() { const a = this.marching(); return a.infantry + a.archer + a.cavalry; }
  get totalArmy() { return this.totalHealthy + this.totalWounded + this.inTraining + this.totalMarching; }

  stats(t: SoldierType): SoldierStats { return soldierStats(t, this.m.levels[t], techEffects(this.state)); }
  unitPower(t: SoldierType) { return soldierPower(this.stats(t)); }
  /** 军队战力（健康士兵） */
  get power() { return Math.round(SOLDIER_IDS.reduce((s, t) => s + this.m.soldiers[t] * this.unitPower(t), 0)); }
  /** 出战编组战力 */
  get squadPower() { const sq = this.battleSquad(); return Math.round(SOLDIER_IDS.reduce((s, t) => s + sq[t] * this.unitPower(t), 0)); }

  private afford(cost: Cost): string | null {
    return this.rm.canAfford(cost) ? null : '资源不足：' + Object.entries(this.rm.missing(cost)).map(([k, v]) => `${NAME[k]}缺 ${Math.ceil(v!)}`).join('，');
  }

  /* ---------------- 训练 ---------------- */

  trainDuration(t: SoldierType, count: number) {
    const fx = techEffects(this.state);
    const b = Math.max(0.7, 1 - 0.03 * Math.max(0, this.barracksLevel - 1));
    return Math.max(1, Math.round(SOLDIER_BY_ID[t].train_time * count * fx.trainTime * b));
  }

  trainInfo(t: SoldierType, count: number): TrainInfo {
    const d = SOLDIER_BY_ID[t];
    const cost = mul(d.cost, count);
    const info: TrainInfo = { cost, duration: this.trainDuration(t, Math.max(1, count)), block: null };
    if (!this.barracksLevel) info.block = '需要先建造兵营（城镇 2 级解锁）';
    else if (this.barracksLevel < d.barracks_level) info.block = `需要兵营 ${d.barracks_level} 级`;
    else if (this.m.training) info.block = '兵营正在训练，请等待当前批次完成';
    else if (count < 1) info.block = '至少训练 1 名';
    else if (this.totalArmy + count > this.armyCap) info.block = `军队容量不足（${this.totalArmy}/${this.armyCap}），升级兵营可提高容量`;
    else info.block = this.afford(cost);
    return info;
  }

  /** 当前资源和容量下最多能训练多少 */
  maxTrainable(t: SoldierType) {
    const d = SOLDIER_BY_ID[t];
    let n = Math.max(0, this.armyCap - this.totalArmy);
    for (const [k, v] of Object.entries(d.cost)) n = Math.min(n, Math.floor(this.rm.amount(k as never) / v!));
    return Math.max(0, n);
  }

  train(t: SoldierType, count: number, now = Date.now()) {
    const i = this.trainInfo(t, count);
    if (i.block) throw new Error(i.block);
    this.rm.spend(i.cost, `训练${SOLDIER_BY_ID[t].name} ×${count}`);
    this.m.training = { soldier_id: t, count, start: now, end: now + i.duration * 1000 };
    this.changed();
  }

  /** 完成到期的训练。新兵自动补进出战编组 */
  tick(now = Date.now()): Array<{ type: SoldierType; count: number }> {
    const tr = this.m.training;
    if (!tr || tr.end > now) return [];
    this.m.training = null;
    this.m.soldiers[tr.soldier_id] += tr.count;
    this.m.stats.trained += tr.count;
    const room = this.squadCap - SOLDIER_IDS.reduce((s, t) => s + this.m.squad[t], 0);
    if (room > 0) this.m.squad[tr.soldier_id] += Math.min(room, tr.count);
    this.changed();
    this.bus.emit('military.trained', { type: tr.soldier_id, count: tr.count });
    return [{ type: tr.soldier_id, count: tr.count }];
  }

  nextCompletion(after: number): number | null {
    const tr = this.m.training;
    return tr && tr.end > after ? tr.end : null;
  }

  progress(now = Date.now()) {
    const tr = this.m.training;
    return tr ? Math.min(1, Math.max(0, (now - tr.start) / Math.max(1, tr.end - tr.start))) : null;
  }

  speedUpCost(now = Date.now()) {
    const tr = this.m.training;
    return tr ? Math.max(1, Math.ceil(Math.max(0, (tr.end - now) / 60000) / ECON.speedup_minutes_per_gem)) : 0;
  }

  speedUp(now = Date.now()) {
    if (!this.m.training) throw new Error('没有进行中的训练');
    const gems = this.speedUpCost(now);
    if (!this.rm.canAfford({ gem: gems })) throw new Error(`宝石不足（需要 ${gems}）`);
    this.rm.spend({ gem: gems }, '加速训练');
    this.m.training.end = now;
    this.tick(now);
    return gems;
  }

  /* ---------------- 兵种升级 ---------------- */

  upgradeInfo(t: SoldierType): Check {
    const d = SOLDIER_BY_ID[t];
    const lv = this.m.levels[t];
    if (lv >= d.upgrade.max_level) return { cost: {}, block: '已达最高等级' };
    const cost = d.upgrade.cost[lv - 1];
    const need = d.upgrade.barracks_level[lv - 1];
    if (this.barracksLevel < need) return { cost, block: `需要兵营 ${need} 级` };
    return { cost, block: this.afford(cost) };
  }

  upgrade(t: SoldierType) {
    const i = this.upgradeInfo(t);
    if (i.block) throw new Error(i.block);
    this.rm.spend(i.cost, `${SOLDIER_BY_ID[t].name}升到 ${this.m.levels[t] + 1} 级`);
    this.m.levels[t]++;
    this.changed();
  }

  /* ---------------- 编组 ---------------- */

  /** 设置某兵种的出战人数（受编组上限约束） */
  setSquad(t: SoldierType, n: number) {
    const others = SOLDIER_IDS.filter((x) => x !== t).reduce((s, x) => s + this.m.squad[x], 0);
    this.m.squad[t] = Math.max(0, Math.min(Math.round(n), this.squadCap - others, this.m.soldiers[t]));
    this.changed();
    return this.m.squad[t];
  }

  /** 实际出战的士兵（编组与健康士兵数取小） */
  battleSquad(): ArmyCount {
    const out = { infantry: 0, archer: 0, cavalry: 0 } as ArmyCount;
    let left = this.squadCap;
    for (const t of SOLDIER_IDS) { out[t] = Math.max(0, Math.min(this.m.squad[t], this.m.soldiers[t], left)); left -= out[t]; }
    return out;
  }

  battleInput(): SoldierBattleInput {
    return { reserve: this.battleSquad(), stats: Object.fromEntries(SOLDIER_IDS.map((t) => [t, this.stats(t)])) as Record<SoldierType, SoldierStats> };
  }

  /** 战后结算：阵亡士兵一部分变为伤兵（基础 50%，“战地医术”提高），其余永久损失 */
  applyLosses(dead: Partial<ArmyCount>): ArmyLoss[] {
    const rate = techEffects(this.state).woundedRate;
    const out: ArmyLoss[] = [];
    for (const t of SOLDIER_IDS) {
      const d = Math.min(dead[t] ?? 0, this.m.soldiers[t]);
      if (d <= 0) continue;
      const w = Math.round(d * rate);
      this.m.soldiers[t] -= d;
      this.m.wounded[t] += w;
      this.m.stats.lost += d - w;
      out.push({ type: t, dead: d, wounded: w, lost: d - w });
    }
    for (const t of SOLDIER_IDS) this.m.squad[t] = Math.min(this.m.squad[t], this.m.soldiers[t] + this.m.wounded[t]);
    if (out.length) this.changed();
    return out;
  }

  /** 出征部队返回：存活士兵归队，阵亡士兵按比例变为伤兵 */
  returnTroops(troops: ArmyCount, dead: Partial<ArmyCount>): ArmyLoss[] {
    const rate = techEffects(this.state).woundedRate;
    const out: ArmyLoss[] = [];
    for (const t of SOLDIER_IDS) {
      const d = Math.min(troops[t], dead[t] ?? 0);
      this.m.soldiers[t] += troops[t] - d;
      if (d <= 0) continue;
      const w = Math.round(d * rate);
      this.m.wounded[t] += w;
      this.m.stats.lost += d - w;
      out.push({ type: t, dead: d, wounded: w, lost: d - w });
    }
    this.changed();
    return out;
  }

  /** 全部伤兵立即恢复（精灵泉） */
  healAll() {
    let n = 0;
    for (const t of SOLDIER_IDS) { n += this.m.wounded[t]; this.m.soldiers[t] += this.m.wounded[t]; this.m.wounded[t] = 0; }
    this.m.stats.healed += n;
    if (n) this.changed();
    return n;
  }

  /* ---------------- 伤兵恢复 ---------------- */

  /** 每小时恢复的伤兵数：医务室每级 4 人（没有医务室时 1 人），“战地医术”加快 */
  get healPerHour() {
    const lv = this.state.buildings.filter((b) => b.buildingId === 'infirmary' && b.busyType !== 'build').reduce((s, b) => s + b.level, 0);
    return (lv ? 4 * lv : 1) * techEffects(this.state).healSpeed;
  }

  /** 推进伤兵恢复（离线时由 TimeManager 分段调用） */
  heal(dtSec: number): number {
    if (!this.totalWounded) { this.m.heal_progress = 0; return 0; }
    this.m.heal_progress += (this.healPerHour * dtSec) / 3600;
    let n = 0;
    while (this.m.heal_progress >= 1 && this.totalWounded > 0) {
      const t = [...SOLDIER_IDS].sort((a, b) => this.m.wounded[b] - this.m.wounded[a])[0];
      this.m.wounded[t]--; this.m.soldiers[t]++; this.m.heal_progress -= 1; n++;
    }
    if (n) {
      this.m.stats.healed += n;
      this.changed();
    }
    return n;
  }

  private changed() { this.onChange(); this.bus.emit('military.changed', {}); }

  get defs() { return SOLDIERS; }
}
