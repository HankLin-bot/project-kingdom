import type { ArmyCount, GameState, March, MarchKind, ResourceType, WorldReport, SoldierType } from '@/game/config/GameState';
import type { EventBus, GameEvents } from '@/game/utils/EventBus';
import type { ResourceManager } from './ResourceManager';
import type { MilitaryManager } from './MilitaryManager';
import type { HeroManager } from './HeroManager';
import { WORLD, NODE_BY_ID, REGION_BY_ID, isFight, type WorldNodeDef } from '@/game/world/data';
import { SOLDIER_IDS } from '@/game/military/data';
import { HERO_BY_ID, ITEM_BY_ID } from '@/game/heroes/data';
import { rng } from '@/game/battle/BattleSim';

export interface DispatchPlan { troops: Partial<ArmyCount>; heroes: string[] }
export interface DispatchPreview { block: string | null; travelSec: number; workSec: number; totalSec: number; power: number; carry: number; units: number }
export interface NodeStatus { available: boolean; reason: string | null; remaining: number | null; respawnIn: number | null; marching: boolean; locked: boolean }

const army = (): ArmyCount => ({ infantry: 0, archer: 0, cavalry: 0 });
const norm = (t: Partial<ArmyCount>): ArmyCount => ({ infantry: Math.max(0, Math.floor(t.infantry ?? 0)), archer: Math.max(0, Math.floor(t.archer ?? 0)), cavalry: Math.max(0, Math.floor(t.cavalry ?? 0)) });
const sumArmy = (a: ArmyCount) => a.infantry + a.archer + a.cavalry;

/** 字符串 → 32 位种子（战斗结果可复现） */
function seedOf(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

/**
 * 世界地图：区域解锁、据点状态、部队派遣（采集 / 进攻 / 探索）、行军计时、野外战斗结算与战报。
 * 所有计时用真实时间戳，离线时由 TimeManager 分段推进。
 */
export class WorldManager {
  constructor(private state: GameState, private bus: EventBus<GameEvents>, private rm: ResourceManager,
    private military: MilitaryManager, private heroes: HeroManager, private onChange: () => void) {
    heroes.isBusy = (id) => this.busyHeroes().has(id);
    military.marching = () => this.marchingTroops();
    this.refreshRegions(false);
  }

  get w() { return this.state.world_map; }
  get marches() { return this.w.marches; }
  get reports() { return this.w.reports; }

  /* ---------------- 区域 ---------------- */

  regionUnlocked(id: string) { return this.w.unlockedRegions.includes(id); }

  /** 按战役进度解锁区域（通关指定关卡） */
  refreshRegions(emit = true) {
    for (const r of WORLD.regions) {
      if (this.regionUnlocked(r.id)) continue;
      if (!r.unlock || this.state.battle_progress.levels[r.unlock]?.stars > 0) {
        this.w.unlockedRegions.push(r.id);
        if (emit) { this.bus.emit('world.region', { region: r.id }); this.onChange(); }
      }
    }
  }

  regionLockReason(id: string) {
    const r = REGION_BY_ID[id];
    return this.regionUnlocked(id) ? null : `通过战役第 ${r.unlock!.slice(1)} 关后解锁「${r.name}」`;
  }

  /* ---------------- 据点 ---------------- */

  nodeState(id: string) { return (this.w.nodes[id] ??= {}); }

  remaining(n: WorldNodeDef, now = Date.now()) {
    const st = this.w.nodes[n.id];
    if (!st || st.remaining == null) return n.amount ?? 0;
    if (st.respawnAt != null && st.respawnAt <= now) return n.amount ?? 0;
    return st.remaining;
  }

  status(id: string, now = Date.now()): NodeStatus {
    const n = NODE_BY_ID[id];
    const st = this.w.nodes[id] ?? {};
    const marching = this.marches.some((m) => m.target === id && !m.resolved);
    const s: NodeStatus = { available: true, reason: null, remaining: n.kind === 'resource' ? this.remaining(n, now) : null, respawnIn: null, marching, locked: false };
    const lock = this.regionLockReason(n.region);
    if (lock) { s.available = false; s.locked = true; s.reason = lock; return s; }
    if (st.done) { s.available = false; s.reason = n.kind === 'boss' ? '已被击败' : '已经探索过了'; return s; }
    if (st.respawnAt != null && st.respawnAt > now && (n.kind !== 'resource' || (st.remaining ?? 0) <= 0)) {
      s.available = false; s.respawnIn = (st.respawnAt - now) / 1000;
      s.reason = n.kind === 'resource' ? '资源已采空，正在恢复' : '已被击败，正在重新集结';
      return s;
    }
    if (marching) { s.available = false; s.reason = '已有部队前往这里'; }
    return s;
  }

  /* ---------------- 派遣 ---------------- */

  get maxMarches() {
    const castle = this.state.buildings.find((b) => b.buildingId === 'castle')?.level ?? 1;
    return castle >= 5 ? WORLD.march.max_marches_castle5 : WORLD.march.max_marches;
  }
  get activeMarches() { return this.marches.length; }

  busyHeroes(): Set<string> { return new Set(this.marches.flatMap((m) => m.heroes)); }
  marchingTroops(): ArmyCount {
    const a = army();
    for (const m of this.marches) for (const t of SOLDIER_IDS) a[t] += m.troops[t];
    return a;
  }

  distance(n: WorldNodeDef) { return Math.hypot(n.x - WORLD.home.x, n.y - WORLD.home.y); }

  /** 行军速度取最慢的单位 */
  speed(troops: ArmyCount, heroes: string[]) {
    let s = Infinity;
    for (const t of SOLDIER_IDS) if (troops[t] > 0) s = Math.min(s, this.military.stats(t).speed);
    for (const h of heroes) s = Math.min(s, this.heroes.stats(h).speed);
    return Number.isFinite(s) ? s : WORLD.march.base_speed;
  }

  travelSec(n: WorldNodeDef, troops: ArmyCount, heroes: string[]) {
    return Math.max(5, Math.round((this.distance(n) / WORLD.march.px_per_sec) * (WORLD.march.base_speed / this.speed(troops, heroes))));
  }

  carry(troops: ArmyCount, heroes: string[]) {
    const c = WORLD.march.carry;
    return SOLDIER_IDS.reduce((s, t) => s + troops[t] * c[t], 0) + heroes.length * c.hero;
  }

  power(troops: ArmyCount, heroes: string[]) {
    return Math.round(SOLDIER_IDS.reduce((s, t) => s + troops[t] * this.military.unitPower(t), 0) + heroes.reduce((s, h) => s + this.heroes.power(h), 0));
  }

  preview(target: string, plan: DispatchPlan, now = Date.now()): DispatchPreview {
    const n = NODE_BY_ID[target];
    const troops = norm(plan.troops);
    const heroes = [...new Set(plan.heroes)];
    const units = sumArmy(troops) + heroes.length;
    const travelSec = this.travelSec(n, troops, heroes);
    const workSec = n.kind === 'resource' || n.kind === 'ruins' ? n.work_sec ?? 0 : 0;
    const p: DispatchPreview = { block: null, travelSec, workSec, totalSec: travelSec * 2 + workSec, power: this.power(troops, heroes), carry: this.carry(troops, heroes), units };
    const st = this.status(target, now);
    if (!st.available) p.block = st.reason;
    else if (this.activeMarches >= this.maxMarches) p.block = `同时最多派出 ${this.maxMarches} 支部队（城堡 5 级可派 3 支）`;
    else if (n.kind === 'ruins' && !heroes.length) p.block = '探索特殊区域需要至少 1 名英雄';
    else if (!units) p.block = '请选择要派出的士兵或英雄';
    else {
      for (const t of SOLDIER_IDS) if (troops[t] > this.military.m.soldiers[t]) { p.block = '可用士兵不足'; break; }
      const busy = this.busyHeroes();
      for (const h of heroes) {
        if (!this.heroes.owned(h)) p.block = '没有这名英雄';
        else if (busy.has(h)) p.block = `${HERO_BY_ID[h].name}正在出征`;
      }
    }
    return p;
  }

  dispatch(target: string, plan: DispatchPlan, now = Date.now()): March {
    const p = this.preview(target, plan, now);
    if (p.block) throw new Error(p.block);
    const n = NODE_BY_ID[target];
    const troops = norm(plan.troops);
    for (const t of SOLDIER_IDS) this.military.m.soldiers[t] -= troops[t];
    const kind: MarchKind = n.kind === 'resource' ? 'gather' : n.kind === 'ruins' ? 'explore' : 'attack';
    const arrive = now + p.travelSec * 1000;
    const m: March = { id: `mc${++this.w.seq}`, kind, target, troops, heroes: [...new Set(plan.heroes)], start: now, arrive, end: arrive + (p.workSec + p.travelSec) * 1000, resolved: false };
    this.marches.push(m);
    this.changed();
    return m;
  }

  /** 行军阶段与进度（界面与地图动画用） */
  phase(m: March, now = Date.now()): { phase: 'outbound' | 'working' | 'returning'; progress: number; x: number; y: number } {
    const n = NODE_BY_ID[m.target];
    const back = m.end - (m.arrive - m.start);
    const lerp = (k: number) => ({ x: WORLD.home.x + (n.x - WORLD.home.x) * k, y: WORLD.home.y + (n.y - WORLD.home.y) * k });
    if (now < m.arrive) { const k = (now - m.start) / Math.max(1, m.arrive - m.start); return { phase: 'outbound', progress: k, ...lerp(k) }; }
    if (now < back) return { phase: 'working', progress: (now - m.arrive) / Math.max(1, back - m.arrive), ...lerp(1) };
    const k = (now - back) / Math.max(1, m.end - back);
    return { phase: 'returning', progress: k, ...lerp(1 - Math.min(1, k)) };
  }

  reportOf(m: March) { return m.reportId ? this.reports.find((r) => r.id === m.reportId) : undefined; }

  /* ---------------- 计时 ---------------- */

  nextCompletion(after: number): number | null {
    let t: number | null = null;
    for (const m of this.marches) for (const x of [m.resolved ? null : m.arrive, m.end]) if (x != null && x > after && (t == null || x < t)) t = x;
    return t;
  }

  /** 推进：到达的部队结算，返回的部队交付奖励 */
  tick(now = Date.now()): number {
    let changed = false;
    for (const m of this.marches) if (!m.resolved && m.arrive <= now) { this.resolve(m); changed = true; }
    const back = this.marches.filter((m) => m.resolved && m.end <= now);
    for (const m of back) { this.deliver(m); changed = true; }
    if (back.length) this.w.marches = this.marches.filter((m) => !back.includes(m));
    if (changed) this.changed();
    return back.length;
  }

  /** 到达目标：决定战斗胜负/采集量（之后不会改变） */
  private resolve(m: March) {
    m.resolved = true;
    const n = NODE_BY_ID[m.target];
    const st = this.nodeState(n.id);
    const r: WorldReport = { id: `rp${++this.w.seq}`, t: m.arrive, target: n.id, kind: m.kind, dead: army(), wounded: army(), rewards: {}, overflow: {}, heroXp: [], delivered: false };
    m.reportId = r.id;
    if (m.kind === 'gather') {
      const left = this.remaining(n, m.arrive);
      const got = Math.min(left, this.carry(m.troops, m.heroes));
      st.remaining = left - got;
      st.respawnAt = st.remaining <= 0 ? m.arrive + (n.respawn_min ?? 30) * 60_000 : null;
      if (got > 0) r.rewards[n.resource!] = got;
      r.note = got < this.carry(m.troops, m.heroes) ? '资源点已被采空' : undefined;
      for (const h of m.heroes) r.heroXp.push({ heroId: h, xp: 15 });
    } else if (m.kind === 'explore') {
      st.done = true;
      Object.assign(r.rewards, n.reward ?? {});
      if (n.heal_wounded) r.note = '泉水治愈了所有伤兵';
      for (const h of m.heroes) r.heroXp.push({ heroId: h, xp: 40 });
    } else {
      const ours = this.power(m.troops, m.heroes);
      const enemy = n.power ?? 100;
      const rand = rng(seedOf(m.id + n.id));
      const roll = 0.85 + rand() * 0.3;
      const ratio = (ours / enemy) * roll;
      const victory = ratio >= 1;
      // 损失比例：胜利时随优势减少，失败时较高
      const f = victory ? Math.min(0.6, Math.max(0.03, 0.35 / Math.pow(ratio, 1.5))) : Math.min(0.9, Math.max(0.4, 0.6 / Math.sqrt(Math.max(0.05, ratio))));
      for (const t of SOLDIER_IDS) r.dead[t] = Math.min(m.troops[t], Math.round(m.troops[t] * f));
      r.victory = victory; r.ourPower = ours; r.enemyPower = enemy;
      if (victory) {
        Object.assign(r.rewards, n.reward ?? {});
        if (n.drop && !(st.defeated ?? 0)) r.item = n.drop;
        st.defeated = (st.defeated ?? 0) + 1;
        if (n.respawn_min == null) st.done = true;
        else st.respawnAt = m.arrive + n.respawn_min * 60_000;
      }
      const xp = victory ? 20 + Math.round(enemy / 25) : 10;
      for (const h of m.heroes) r.heroXp.push({ heroId: h, xp });
      this.bus.emit('world.battle', { node: n.id, kind: n.kind, victory, kills: victory ? Math.max(3, Math.round(enemy / 40)) : 0 });
    }
    if (m.kind === 'explore') this.bus.emit('world.explored', { node: n.id });
    this.reports.unshift(r);
    if (this.reports.length > 20) this.reports.length = 20;
  }

  /** 部队返回：士兵归队（阵亡部分变伤兵）、奖励入库、英雄经验 */
  private deliver(m: March) {
    const r = this.reportOf(m);
    const n = NODE_BY_ID[m.target];
    if (!r) { for (const t of SOLDIER_IDS) this.military.m.soldiers[t] += m.troops[t]; return; }
    const loss = this.military.returnTroops(m.troops, r.dead);
    for (const l of loss) r.wounded[l.type as SoldierType] = l.wounded;
    for (const [k, v] of Object.entries(r.rewards) as Array<[ResourceType, number]>) {
      const got = this.rm.add(k, v, `${n.name}${m.kind === 'gather' ? '采集' : m.kind === 'explore' ? '探索' : '战利品'}`);
      if (got < v - 0.5) { r.overflow[k] = Math.round(v - got); r.rewards[k] = Math.round(got); }
    }
    if (r.item) this.heroes.addItem(r.item);
    for (const x of r.heroXp) this.heroes.addXp(x.heroId, x.xp);
    if (m.kind === 'explore' && n.heal_wounded) this.military.healAll();
    if (m.kind === 'gather') this.bus.emit('world.gathered', { node: n.id, amounts: { ...r.rewards } });
    r.delivered = true;
    this.bus.emit('world.returned', { reportId: r.id });
  }

  reportText(r: WorldReport) {
    const n = NODE_BY_ID[r.target];
    if (r.kind === 'gather') return `在${n.name}采集`;
    if (r.kind === 'explore') return `探索${n.name}`;
    return `进攻${n.name}：${r.victory ? '胜利' : '失败'}`;
  }
  itemName(id: string) { return ITEM_BY_ID[id]?.name ?? id; }

  /** 世界地图上可见（已解锁区域）且当前可行动的据点 */
  visibleNodes() { return WORLD.nodes.filter((n) => this.regionUnlocked(n.region)); }

  isFight = isFight;

  private changed() { this.onChange(); this.bus.emit('world.changed', {}); }
}
