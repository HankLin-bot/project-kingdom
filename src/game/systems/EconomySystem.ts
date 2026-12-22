/**
 * 经济系统：容量、人口、产量、居民状态变化的纯计算与模拟步进。
 * 不依赖 Phaser；离线收益与在线每秒结算使用同一套 simulate()，保证结果一致。
 */
import type { BuildingInstance, GameState, Resident, ResourceType } from '@/game/config/GameState';
import { levelData, getBuildingDef } from '@/game/config/buildingData';
import economy from '@/data/economy.json';
import { techEffects } from '@/game/tech/effects';
import { SOLDIER_BY_ID } from '@/game/military/data';

export const ECON = economy;
const STORABLE: ResourceType[] = ['wood', 'food', 'stone', 'iron', 'gold'];

/** 建筑是否处于可发挥作用的状态（新建中的建筑不生效；升级中按当前等级生效但不生产） */
const active = (b: BuildingInstance) => b.busyType !== 'build';

export function storageCapacity(state: GameState): Partial<Record<ResourceType, number>> {
  const cap: Partial<Record<ResourceType, number>> = {};
  for (const t of STORABLE) cap[t] = 0;
  for (const b of state.buildings) {
    if (!active(b)) continue;
    const st = levelData(b.buildingId, b.level).storage;
    if (st) for (const t of STORABLE) cap[t]! += st[t] ?? 0;
  }
  const m = techEffects(state).storage;
  if (m !== 1) for (const t of STORABLE) cap[t] = Math.round(cap[t]! * m);
  return cap;
}

export function populationCap(state: GameState): number {
  let n = 0;
  for (const b of state.buildings) if (active(b)) n += levelData(b.buildingId, b.level).population ?? 0;
  return n + techEffects(state).popExtra;
}

export function jobSlots(b: BuildingInstance): number {
  if (b.busyType === 'build') return 0;
  return levelData(b.buildingId, b.level).workers ?? 0;
}

export function healSlots(state: GameState): number {
  let n = 0;
  for (const b of state.buildings) if (active(b) && b.buildingId === 'infirmary') n += levelData(b.buildingId, b.level).heal_slots ?? 0;
  return n;
}

export function prefers(r: Resident, buildingId: string): boolean {
  return (ECON.preferred_profession as Record<string, string>)[buildingId] === r.profession;
}

/** 居民在某建筑的工作效率 */
export function efficiency(r: Resident, buildingId: string | null): number {
  if (r.status !== 'working') return 0;
  const base = (r.health / 100) * (0.6 + 0.4 * (r.happiness / 100));
  return base * (buildingId && prefers(r, buildingId) ? ECON.profession_bonus : 1);
}

export function workersOf(state: GameState, instanceId: string): Resident[] {
  return state.residents.filter((r) => r.workplace === instanceId);
}

export interface BuildingOutput { type: ResourceType | null; perHour: number; slots: number; workers: number; factor: number; paused: boolean }

/** 建筑当前每小时产量 */
export function buildingOutput(state: GameState, b: BuildingInstance): BuildingOutput {
  const ld = levelData(b.buildingId, b.level);
  const slots = jobSlots(b);
  const ws = workersOf(state, b.instanceId);
  const paused = b.busyUntil != null;
  if (!ld.production_type || ld.production_rate <= 0) return { type: null, perHour: 0, slots, workers: ws.length, factor: 0, paused };
  let factor = 1;
  const fx = techEffects(state);
  if (slots > 0) {
    const eff = ws.reduce((s, r) => s + Math.min(1.25, efficiency(r, b.buildingId) * fx.workEff), 0);
    factor = ECON.output_without_workers + (1 - ECON.output_without_workers) * Math.min(1, eff / slots);
  }
  const tm = fx.prod[ld.production_type as keyof typeof fx.prod] ?? 1;
  return { type: ld.production_type, perHour: paused ? 0 : ld.production_rate * factor * tm, slots, workers: ws.length, factor, paused };
}

export interface Rates { production: Record<ResourceType, number>; consumption: Record<ResourceType, number> }

export function rates(state: GameState): Rates {
  const z = () => ({ wood: 0, food: 0, stone: 0, iron: 0, gold: 0, gem: 0 });
  const production = z(), consumption = z();
  for (const b of state.buildings) {
    const o = buildingOutput(state, b);
    if (o.type) production[o.type] += o.perHour;
  }
  consumption.food = state.residents.length * ECON.food_per_resident_hour + armyUpkeep(state);
  return { production, consumption };
}

/** 军队口粮（每小时）：健康士兵与伤兵都要吃 */
export function armyUpkeep(state: GameState): number {
  const m = state.military;
  if (!m?.soldiers) return 0;
  let n = 0;
  for (const [k, c] of Object.entries(m.soldiers)) n += (c + (m.wounded?.[k as keyof typeof m.wounded] ?? 0)) * (SOLDIER_BY_ID[k as keyof typeof SOLDIER_BY_ID]?.upkeep_food_h ?? 0);
  return n;
}

/** 资源变化接口（由 ResourceManager 实现；测试可替换） */
export interface ResourceSink {
  add(t: ResourceType, amount: number, reason: string, log?: boolean): number;
  consume(t: ResourceType, amount: number, reason: string, log?: boolean): number;
  get(t: ResourceType): number;
}

export interface StepResult {
  gained: Record<ResourceType, number>;
  foodEaten: number;
  starving: boolean;
  arrived: Resident[];
  fellSick: number;
  recovered: number;
}

const NAMES_A = ['艾', '布', '卡', '戴', '埃', '弗', '格', '汉', '伊', '杰', '凯', '莉', '玛', '尼', '奥', '佩', '罗', '萨', '托', '维', '薇', '泽'];
const NAMES_B = ['伦', '娜', '克', '丝', '尔', '恩', '米', '莎', '琳', '德', '雅', '特', '奥', '拉', '洛', '妮', '斯', '安', '芙', '思'];

export function residentName(seq: number): string {
  const a = NAMES_A[(seq * 7) % NAMES_A.length];
  const b = NAMES_B[(seq * 13 + 3) % NAMES_B.length];
  const c = seq % 3 === 0 ? NAMES_B[(seq * 5 + 1) % NAMES_B.length] : '';
  return a + b + c;
}

/** 按权重确定新居民职业（用编号做确定性伪随机，离线与在线结果一致） */
export function professionFor(seq: number): Resident['profession'] {
  const w = ECON.profession_weights as Record<Resident['profession'], number>;
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  let x = ((seq * 2654435761) >>> 0) % total;
  for (const [k, v] of Object.entries(w) as Array<[Resident['profession'], number]>) { if (x < v) return k; x -= v; }
  return 'worker';
}

/** 把空闲居民分配到有空位的生产建筑（优先对口职业）。返回分配人数 */
export function autoAssign(state: GameState, onlyIds?: Set<string>): number {
  let n = 0;
  const free = state.buildings
    .filter((b) => jobSlots(b) > 0)
    .map((b) => ({ b, room: jobSlots(b) - workersOf(state, b.instanceId).length }))
    .filter((x) => x.room > 0);
  const idle = state.residents.filter((r) => r.status === 'idle' && r.health >= ECON.health.sick_below && (!onlyIds || onlyIds.has(r.id)));
  for (const r of idle) {
    free.sort((x, y) => Number(prefers(r, y.b.buildingId)) - Number(prefers(r, x.b.buildingId)));
    const slot = free.find((x) => x.room > 0);
    if (!slot) break;
    r.workplace = slot.b.instanceId; r.status = 'working'; slot.room--; n++;
  }
  return n;
}

/**
 * 模拟 dtSec 秒：生产 → 吃粮 → 居民健康/幸福 → 生病/治疗 → 人口增长。
 * 产量在步长内视为恒定，因此离线时按 ECON.simulation_step_sec 分段调用。
 */
export function simulate(state: GameState, dtSec: number, res: ResourceSink): StepResult {
  const h = dtSec / 3600;
  const out: StepResult = { gained: { wood: 0, food: 0, stone: 0, iron: 0, gold: 0, gem: 0 }, foodEaten: 0, starving: false, arrived: [], fellSick: 0, recovered: 0 };
  if (h <= 0) return out;

  // 1. 生产
  for (const b of state.buildings) {
    const o = buildingOutput(state, b);
    if (o.type && o.perHour > 0) out.gained[o.type] += res.add(o.type, o.perHour * h, getBuildingDef(b.buildingId).building_name, false);
  }

  // 2. 吃粮
  const need = (state.residents.length * ECON.food_per_resident_hour + armyUpkeep(state)) * h;
  out.foodEaten = res.consume('food', need, '居民口粮');
  out.starving = need > 0 && out.foodEaten < need - 1e-6;

  // 3. 居民状态
  const H = ECON.health;
  const drain = techEffects(state).workDrain;
  const target = out.starving ? ECON.happiness.starving_target : ECON.happiness.fed_target;
  const infirmaryDoctors = state.buildings.filter((b) => b.buildingId === 'infirmary' && active(b))
    .reduce((n, b) => n + workersOf(state, b.instanceId).filter((r) => r.status === 'working').length, 0);
  for (const r of state.residents) {
    const d = target - r.happiness;
    r.happiness = clamp(r.happiness + Math.sign(d) * Math.min(Math.abs(d), ECON.happiness.drift_h * h));
    switch (r.status) {
      case 'working':
        r.health = clamp(r.health - H.work_drain_h * drain * h);
        if (r.health < H.sick_below) { r.status = 'sick'; r.workplace = null; out.fellSick++; }
        break;
      case 'idle':
        r.health = clamp(r.health + H.idle_gain_h * h);
        break;
      case 'resting':
        r.health = clamp(r.health + H.rest_gain_h * h);
        if (r.health >= 100) { r.status = 'idle'; out.recovered++; }
        break;
      case 'healing':
        r.health = clamp(r.health + H.heal_gain_h * (infirmaryDoctors > 0 ? H.doctor_heal_bonus : 1) * h);
        if (r.health >= 100) { r.status = 'idle'; out.recovered++; }
        break;
      case 'sick':
        break;
    }
  }
  // 医务室有空位时，病人自动入院
  let slots = healSlots(state) - state.residents.filter((r) => r.status === 'healing').length;
  for (const r of state.residents) if (r.status === 'sick' && slots > 0) { r.status = 'healing'; slots--; }
  // 医务室被拆除：治疗中的居民回到生病状态
  if (healSlots(state) === 0) for (const r of state.residents) if (r.status === 'healing') r.status = 'sick';

  // 4. 人口：超出容量时最后到来的空闲居民离开；有空房、有粮、心情好时新居民到来
  const cap = populationCap(state);
  while (state.residents.length > cap) {
    const idx = findLastIndex(state.residents, (r) => r.status !== 'working') ?? state.residents.length - 1;
    state.residents.splice(idx, 1);
  }
  const avgHappy = state.residents.length ? state.residents.reduce((s, r) => s + r.happiness, 0) / state.residents.length : 100;
  if (state.residents.length < cap && res.get('food') > 0 && avgHappy >= ECON.arrival_min_happiness) {
    state.arrival_progress += dtSec;
    while (state.arrival_progress >= ECON.resident_arrival_sec && state.residents.length < cap) {
      state.arrival_progress -= ECON.resident_arrival_sec;
      const seq = ++state.resident_seq;
      const r: Resident = { id: `r${seq}`, name: residentName(seq), profession: professionFor(seq), health: 100, happiness: 70, workplace: null, status: 'idle' };
      state.residents.push(r);
      out.arrived.push(r);
    }
    if (out.arrived.length) autoAssign(state, new Set(out.arrived.map((r) => r.id)));
  } else {
    state.arrival_progress = 0;
  }
  return out;
}

function clamp(x: number) { return Math.max(0, Math.min(100, Math.round(x * 100) / 100)); }
function findLastIndex<T>(a: T[], f: (x: T) => boolean): number | null {
  for (let i = a.length - 1; i >= 0; i--) if (f(a[i])) return i;
  return null;
}
