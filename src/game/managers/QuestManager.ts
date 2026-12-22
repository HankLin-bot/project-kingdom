import type { GameState, ResourceType } from '@/game/config/GameState';
import type { EventBus, GameEvents } from '@/game/utils/EventBus';
import type { ResourceManager } from './ResourceManager';
import type { HeroManager } from './HeroManager';
import type { MilitaryManager } from './MilitaryManager';
import { QUESTS, QUEST_BY_ID, DAILY_COUNT, type QuestDef, type QuestType } from '@/game/quests/data';
import { TECHS } from '@/game/tech/data';

export interface QuestStatus { def: QuestDef; value: number; target: number; done: boolean; claimed: boolean }

/** 本地日期（每日任务在本地零点刷新） */
export function dayKey(now: number) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * 任务系统：主线（按顺序）、支线（主线推进到一定阶段后出现）、成就、每日任务。
 * 进度来源只有两种：
 * 1. 游戏事件累计的计数器（击杀、训练、采集、研究、升级……），由本类订阅事件自动更新；
 * 2. 当前游戏状态（建筑等级、关卡星级、英雄数量……）。
 * 每日任务的计数器进度 = 当前计数 − 当天开始时的计数。
 */
export class QuestManager {
  private offs: Array<() => void> = [];

  constructor(private state: GameState, private bus: EventBus<GameEvents>, private rm: ResourceManager,
    private heroes: HeroManager, private military: MilitaryManager, private onChange: () => void) {}

  get q() { return this.state.quests; }
  counter(k: string) { return this.q.counters[k] ?? 0; }

  /** 订阅游戏事件。返回取消订阅函数 */
  attach(now = Date.now()) {
    const b = this.bus;
    const on = <K extends keyof GameEvents>(e: K, f: (p: GameEvents[K]) => void) => this.offs.push(b.on(e, (p) => { f(p); this.check(); }));
    on('battle.completed', (p) => { this.bump('kills', p.kills ?? 0); if (p.victory) this.bump('battles_won'); });
    on('military.trained', (p) => this.bump('trained', p.count));
    on('tech.completed', () => this.bump('researched'));
    on('building.upgraded', () => this.bump('upgrades'));
    on('building.built', () => this.bump('builds'));
    on('item.crafted', () => this.bump('crafted'));
    on('world.gathered', (p) => {
      this.bump('gathers');
      for (const [k, v] of Object.entries(p.amounts)) { this.bump('gathered', v ?? 0); this.bump(`gathered_${k}`, v ?? 0); }
    });
    on('world.battle', (p) => {
      this.bump('kills', p.kills);
      if (p.victory) { this.bump('field_wins'); this.bump(`${p.kind}s`); }
    });
    on('world.explored', () => this.bump('explored'));
    for (const e of ['hero.changed', 'military.changed', 'tech.changed', 'resident.changed', 'world.changed', 'world.region', 'building.removed'] as const) on(e, () => {});
    this.offs.push(b.on('economy.tick', ({ at }) => { this.ensureDaily(at); this.check(); }));
    this.ensureDaily(now);
    this.check(false);
  }
  dispose() { this.offs.forEach((f) => f()); this.offs = []; }

  bump(k: string, n = 1) {
    if (!n) return;
    this.q.counters[k] = this.counter(k) + n;
    this.onChange();
  }

  /* ---------------- 进度 ---------------- */

  private buildingLevel(id: string) { return this.state.buildings.filter((b) => b.buildingId === id && b.busyType !== 'build').reduce((m, b) => Math.max(m, b.level), 0); }
  get stars() { return Object.values(this.state.battle_progress.levels).reduce((s, r) => s + r.stars, 0); }
  get kingdomPower() { return this.heroes.list.reduce((s, h) => s + this.heroes.power(h.hero_id), 0) + this.military.power; }

  value(d: QuestDef): { value: number; target: number } {
    const c = d.cond;
    const s = this.state;
    switch (c.kind) {
      case 'building_count': return { value: s.buildings.filter((b) => b.buildingId === c.building && b.busyType !== 'build').length, target: c.count! };
      case 'building_level': return { value: this.buildingLevel(c.building!), target: Number(c.level) };
      case 'level_clear': return { value: s.battle_progress.levels[String(c.level)]?.stars > 0 ? 1 : 0, target: 1 };
      case 'stars': return { value: this.stars, target: c.count! };
      case 'heroes': return { value: s.heroes.length, target: c.count! };
      case 'hero_level': return { value: s.heroes.reduce((m, h) => Math.max(m, h.level), 0), target: c.count! };
      case 'soldiers': return { value: this.military.totalHealthy, target: c.count! };
      case 'tech_total': return { value: TECHS.reduce((t, x) => t + (s.technologies[x.tech_id] ?? 0), 0), target: c.count! };
      case 'residents': return { value: s.residents.length, target: c.count! };
      case 'power': return { value: Math.round(this.kingdomPower), target: c.count! };
      case 'region': return { value: s.world_map.unlockedRegions.includes(c.region!) ? 1 : 0, target: 1 };
      case 'counter': {
        const base = d.type === 'daily' ? this.q.daily.baseline[c.counter!] ?? 0 : 0;
        return { value: Math.max(0, this.counter(c.counter!) - base), target: c.count! };
      }
    }
  }

  isClaimed(d: QuestDef) { return d.type === 'daily' ? this.q.daily.claimed.includes(d.id) : this.q.claimed.includes(d.id); }

  status(id: string): QuestStatus {
    const def = QUEST_BY_ID[id];
    const { value, target } = this.value(def);
    return { def, value: Math.min(value, target), target, done: value >= target, claimed: this.isClaimed(def) };
  }

  /** 已领取的主线数量（= 当前主线序号） */
  get mainIndex() { return QUESTS.filter((d) => d.type === 'main' && this.q.claimed.includes(d.id)).length; }
  get currentMain(): QuestStatus | null {
    const d = QUESTS.find((x) => x.type === 'main' && !this.q.claimed.includes(x.id));
    return d ? this.status(d.id) : null;
  }

  /** 某类任务的可见列表 */
  list(type: QuestType): QuestStatus[] {
    if (type === 'main') { const c = this.currentMain; return c ? [c] : []; }
    if (type === 'daily') return this.q.daily.ids.map((id) => this.status(id));
    const mi = this.mainIndex;
    return QUESTS.filter((d) => d.type === type && (d.type !== 'side' || mi >= (d.after ?? 0))).map((d) => this.status(d.id))
      .sort((a, b) => Number(a.claimed) - Number(b.claimed) || Number(b.done) - Number(a.done));
  }

  claimable(type?: QuestType) {
    return (['main', 'side', 'achievement', 'daily'] as QuestType[]).filter((t) => !type || t === type)
      .reduce((n, t) => n + this.list(t).filter((s) => s.done && !s.claimed).length, 0);
  }

  claim(id: string) {
    const s = this.status(id);
    if (s.claimed) throw new Error('奖励已经领取过了');
    if (!s.done) throw new Error('任务还没有完成');
    if (s.def.type === 'main' && this.currentMain?.def.id !== id) throw new Error('请先完成前面的主线任务');
    if (s.def.type === 'side' && this.mainIndex < (s.def.after ?? 0)) throw new Error('任务尚未开放');
    if (s.def.type === 'daily' && !this.q.daily.ids.includes(id)) throw new Error('不是今天的每日任务');
    const got: Partial<Record<ResourceType, number>> = {};
    for (const [k, v] of Object.entries(s.def.reward) as Array<[ResourceType, number]>) got[k] = Math.round(this.rm.add(k, v, `任务奖励：${s.def.title}`));
    if (s.def.type === 'daily') this.q.daily.claimed.push(id); else this.q.claimed.push(id);
    this.onChange();
    this.bus.emit('quest.changed', {});
    this.check();
    return got;
  }

  /* ---------------- 每日 ---------------- */

  ensureDaily(now = Date.now()) {
    const day = dayKey(now);
    if (this.q.daily.day === day) return false;
    const pool = QUESTS.filter((d) => d.type === 'daily' && d.id !== 'daily_01').map((d) => d.id);
    // 按日期确定性抽取（同一天多次打开结果一样）
    let h = 0; for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const picked: string[] = [];
    while (picked.length < DAILY_COUNT - 1 && pool.length) { h = (h * 1103515245 + 12345) >>> 0; picked.push(pool.splice(h % pool.length, 1)[0]); }
    this.q.daily = { day, baseline: { ...this.q.counters }, ids: ['daily_01', ...picked], claimed: [] };
    this.bump('logins');
    this.onChange();
    this.bus.emit('quest.changed', {});
    return true;
  }

  /* ---------------- 完成检测 ---------------- */

  /** 检查新完成的任务并发出通知（每个任务只通知一次；每日任务每天一次） */
  check(emit = true) {
    const fresh: string[] = [];
    const visible = [...this.list('main'), ...this.list('side'), ...this.list('achievement'), ...this.list('daily')];
    for (const s of visible) {
      if (!s.done || s.claimed) continue;
      const key = s.def.type === 'daily' ? `${s.def.id}@${this.q.daily.day}` : s.def.id;
      if (this.q.done.includes(key)) continue;
      this.q.done.push(key);
      fresh.push(s.def.id);
    }
    // 只保留今天的每日记录，避免无限增长
    if (fresh.length) {
      this.q.done = this.q.done.filter((k) => !k.includes('@') || k.endsWith(`@${this.q.daily.day}`));
      this.onChange();
      if (emit) for (const id of fresh) this.bus.emit('quest.completed', { questId: id });
      this.bus.emit('quest.changed', {});
    }
    return fresh;
  }
}
