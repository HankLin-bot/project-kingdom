import type { Cost } from '@/game/config/buildingData';
import type { TechEffects } from '@/game/tech/effects';

export type SoldierId = 'infantry' | 'archer' | 'cavalry';
export interface SoldierDef {
  soldier_id: SoldierId; name: string; desc: string; order: number;
  base: SoldierStats;
  cost: Cost; train_time: number; barracks_level: number;
  upgrade: { max_level: number; per_level: number; cost: Cost[]; barracks_level: number[] };
  upkeep_food_h: number;
}
export interface SoldierStats { hp: number; attack: number; defense: number; interval: number; range: number; speed: number; block: number }

const files = import.meta.glob('../../data/soldiers/*.json', { eager: true, import: 'default' }) as Record<string, SoldierDef>;
export const SOLDIERS: SoldierDef[] = Object.values(files).sort((a, b) => a.order - b.order);
export const SOLDIER_BY_ID = Object.fromEntries(SOLDIERS.map((s) => [s.soldier_id, s])) as Record<SoldierId, SoldierDef>;
export const SOLDIER_IDS = SOLDIERS.map((s) => s.soldier_id);

/** 兵种属性：基础 × 兵种等级（每级 +12%）× 军事科技 */
export function soldierStats(id: SoldierId, level: number, fx: Pick<TechEffects, 'soldierAtk' | 'soldierDef' | 'soldierHp'>): SoldierStats {
  const d = SOLDIER_BY_ID[id];
  const m = 1 + d.upgrade.per_level * (level - 1);
  return {
    ...d.base,
    hp: Math.round(d.base.hp * m * fx.soldierHp),
    attack: Math.round(d.base.attack * m * fx.soldierAtk * 10) / 10,
    defense: Math.round(d.base.defense * m * fx.soldierDef * 10) / 10,
  };
}

/** 单个士兵战力 */
export function soldierPower(s: SoldierStats): number {
  return s.hp / 8 + (s.attack / s.interval) * 3 * (s.range > 1.2 ? 1.2 : 1) + s.defense * 1.5 + s.block * 8;
}
