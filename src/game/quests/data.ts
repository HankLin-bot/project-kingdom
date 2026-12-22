import data from '@/data/quests.json';
import type { Cost } from '@/game/config/buildingData';

export type QuestType = 'main' | 'side' | 'achievement' | 'daily';
export interface QuestCond {
  kind: 'building_count' | 'building_level' | 'level_clear' | 'counter' | 'stars' | 'heroes' | 'hero_level' | 'soldiers' | 'tech_total' | 'residents' | 'power' | 'region';
  building?: string; count?: number; level?: string | number; counter?: string; region?: string;
}
export interface QuestDef { id: string; type: QuestType; category: string; title: string; cond: QuestCond; reward: Cost; after?: number }

export const DAILY_COUNT = data.daily_count;
export const QUESTS = data.quests as QuestDef[];
export const QUEST_BY_ID: Record<string, QuestDef> = Object.fromEntries(QUESTS.map((q) => [q.id, q]));
export const CATEGORY_NAME: Record<string, string> = { building: '建筑', battle: '战斗', collect: '收集', hero: '英雄', military: '军事', tech: '科技' };
