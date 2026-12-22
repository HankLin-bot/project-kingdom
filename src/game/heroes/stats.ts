/** 英雄属性计算（纯函数）：基础 × 等级 × 星级 + 装备 */
import { HERO_BY_ID, ITEM_BY_ID, type HeroBase } from './data';

export interface HeroState {
  hero_id: string;
  level: number;
  star_level: number;
  experience: number;
  /** 两个主动技能的等级 */
  skills: [number, number];
  /** 各部位装备的物品 uid */
  equipment: { weapon: string | null; armor: string | null; accessory: string | null };
}
export interface ItemInstance { uid: string; item_id: string }

export type HeroStats = HeroBase;

export function xpNeed(level: number) { return 60 + 40 * level; }

export function heroStats(h: HeroState, items: ItemInstance[]): HeroStats {
  const def = HERO_BY_ID[h.hero_id];
  const b = def.base;
  const lv = 1 + 0.09 * (h.level - 1);
  const star = 1 + 0.15 * (h.star_level - 1);
  const eq = { hp: 0, attack: 0, defense: 0, speed: 0 };
  for (const uid of Object.values(h.equipment)) {
    if (!uid) continue;
    const it = items.find((i) => i.uid === uid);
    const d = it && ITEM_BY_ID[it.item_id];
    if (d) for (const [k, v] of Object.entries(d.stats) as Array<[keyof typeof eq, number]>) eq[k] += v;
  }
  return {
    ...b,
    hp: Math.round(b.hp * lv * star + eq.hp),
    attack: Math.round(b.attack * lv * star + eq.attack),
    defense: Math.round(b.defense * (1 + 0.05 * (h.level - 1)) * star + eq.defense),
    speed: Math.round((b.speed + eq.speed) * 100) / 100,
  };
}

/** 战力：用于排序和展示 */
export function heroPower(s: HeroStats) { return Math.round(s.hp / 8 + s.attack * 3 * (1 / s.interval) + s.defense * 2); }

/** 技能等级倍率：每级 +20% */
export function skillMult(level: number) { return 1 + 0.2 * (level - 1); }
