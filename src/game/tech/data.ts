import data from '@/data/technologies.json';
import type { Cost } from '@/game/config/buildingData';

export type TechTree = 'economy' | 'military' | 'defense' | 'development';
export interface TechDef {
  tech_id: string; name: string; tree: TechTree; tier: number; max_level: number; order: number;
  effect: { stat: string; per_level: number };
  requires: Array<{ tech_id: string; level: number }>;
  academy_level: number;
  base_cost: Cost; cost_growth: number; base_time: number; time_growth: number;
  desc: string;
}

export const TREES = data.trees as Record<TechTree, string>;
export const TECHS = data.technologies as TechDef[];
export const TECH_BY_ID: Record<string, TechDef> = Object.fromEntries(TECHS.map((t) => [t.tech_id, t]));

/** 研究第 level 级的费用 */
export function techCost(t: TechDef, level: number): Cost {
  const m = Math.pow(t.cost_growth, level - 1);
  return Object.fromEntries(Object.entries(t.base_cost).map(([k, v]) => [k, Math.round((v! * m) / 5) * 5]));
}
/** 研究第 level 级的基础时间（秒，未计学院加速） */
export function techBaseTime(t: TechDef, level: number): number {
  return Math.round(t.base_time * Math.pow(t.time_growth, level - 1));
}
/** 第 level 级需要的学院等级 */
export function techAcademyNeed(t: TechDef, level: number) { return t.academy_level + level - 1; }

/** 描述文字：{p} 百分比，{p2} 百分比×2，{a} 绝对值小数→百分点，{n} 数值，{n2} 数值×2 */
export function techDesc(t: TechDef, level: number): string {
  const v = t.effect.per_level * level;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  return t.desc.replace('{p2}', pct(v * 2)).replace(/\{p\}/g, pct(v)).replace('{a}', pct(v)).replace('{n2}', String(v * 2)).replace(/\{n\}/g, String(v));
}
