/**
 * 动态游戏状态（唯一真相来源）。静态内容（建筑表、英雄表等）放在 src/data/*.json。
 * 存档 = 序列化后的 GameState。字段改动必须提升 SAVE_VERSION 并在 SaveMigration 中写迁移。
 */
export const SAVE_VERSION = 1;

export type ResourceType = 'wood' | 'food' | 'stone' | 'iron' | 'gold' | 'gem';

export interface BuildingInstance {
  instanceId: string;
  buildingId: string;
  col: number;
  row: number;
  level: number;
  /** 正在建造/升级时的完成时间戳（ms），否则 null */
  busyUntil: number | null;
}

export interface GameState {
  save_version: number;
  created_at: number;
  last_save_time: number;
  player: { name: string; level: number; exp: number };
  resources: Record<ResourceType, number>;
  buildings: BuildingInstance[];
  residents: unknown[];
  heroes: unknown[];
  technologies: Record<string, number>;
  military: Record<string, number>;
  quests: Record<string, { progress: number; done: boolean }>;
  world_map: { unlockedRegions: string[] };
  battle_progress: { clearedLevels: string[] };
}

export function createNewGameState(now = Date.now()): GameState {
  return {
    save_version: SAVE_VERSION,
    created_at: now,
    last_save_time: now,
    player: { name: '领主', level: 1, exp: 0 },
    resources: { wood: 500, food: 500, stone: 200, iron: 50, gold: 300, gem: 20 },
    buildings: [
      { instanceId: 'b_castle', buildingId: 'castle', col: 9, row: 9, level: 1, busyUntil: null },
    ],
    residents: [],
    heroes: [],
    technologies: {},
    military: {},
    quests: {},
    world_map: { unlockedRegions: ['home'] },
    battle_progress: { clearedLevels: [] },
  };
}
