/** 英雄与装备静态数据（src/data/heroes/*.json、src/data/equipment.json，由 tools/gen_hero_data.py 生成） */
import type { Cost } from '@/game/config/buildingData';
import equipment from '@/data/equipment.json';

export type HeroClass = 'warrior' | 'knight' | 'archer' | 'mage' | 'support';
export type Rarity = 'R' | 'SR' | 'SSR';

export interface SkillEffect {
  kind: 'aoe_self' | 'aoe_target' | 'buff_self' | 'heal' | 'tower_buff' | 'snipe' | 'blink_strike' | 'stun_self'
    | 'lifesteal' | 'guard' | 'crit' | 'spell_power' | 'tower_aura' | 'execute';
  [k: string]: number | string | boolean | undefined;
}
export interface SkillDef { id: string; name: string; type: 'active' | 'passive'; desc: string; cooldown?: number; effect: SkillEffect }

export interface HeroBase { hp: number; attack: number; defense: number; speed: number; interval: number; range: number; block: number; magic: boolean }
export interface HeroDef {
  hero_id: string; name: string; title: string; hero_class: HeroClass; rarity: Rarity; color: string; order: number;
  base: HeroBase;
  recruit: { cost: Cost; requires: string | null; initial?: boolean };
  /** [主动 1, 主动 2, 被动] */
  skills: [SkillDef, SkillDef, SkillDef];
  lore: string;
}

export type Slot = 'weapon' | 'armor' | 'accessory';
export interface ItemDef { item_id: string; name: string; slot: Slot; tier: number; stats: Partial<Record<'hp' | 'attack' | 'defense' | 'speed', number>>; cost: Cost; blacksmith: number }

const files = import.meta.glob('../../data/heroes/*.json', { eager: true, import: 'default' }) as Record<string, HeroDef>;
export const HEROES: HeroDef[] = Object.values(files).sort((a, b) => a.order - b.order);
export const HERO_BY_ID: Record<string, HeroDef> = Object.fromEntries(HEROES.map((h) => [h.hero_id, h]));
export const ITEMS: ItemDef[] = equipment.items as ItemDef[];
export const ITEM_BY_ID: Record<string, ItemDef> = Object.fromEntries(ITEMS.map((i) => [i.item_id, i]));
export const DROPS: Record<string, string> = equipment.drops;

export const CLASS_NAME: Record<HeroClass, string> = { warrior: '战士', knight: '骑士', archer: '射手', mage: '法师', support: '辅助' };
export const SLOT_NAME: Record<Slot, string> = { weapon: '武器', armor: '护甲', accessory: '饰品' };
export const MAX_STAR = 5;
export const MAX_SKILL_LEVEL = 5;
