/**
 * 动态游戏状态（唯一真相来源）。静态内容（建筑表、英雄表等）放在 src/data/*.json。
 * 存档 = 序列化后的 GameState。字段改动必须提升 SAVE_VERSION 并在 SaveMigration 中写迁移。
 */
import mainCity from '@/data/maps/main_city.json';
import type { HeroState, ItemInstance } from '@/game/heroes/stats';

export const SAVE_VERSION = 7;

export type ResourceType = 'wood' | 'food' | 'stone' | 'iron' | 'gold' | 'gem';

export interface BuildingInstance {
  instanceId: string;
  buildingId: string;
  col: number;
  row: number;
  level: number;
  /** 正在建造/升级时的完成时间戳（ms），否则 null */
  busyUntil: number | null;
  /** 建造/升级开始时间（用于进度条），v2 新增 */
  busyStart?: number | null;
  /** 'build' 新建中 / 'upgrade' 升级中 */
  busyType?: 'build' | 'upgrade' | null;
  /** 水平镜像（城墙等可改变方向），v2 新增 */
  flipped: boolean;
}

export type SoldierType = 'infantry' | 'archer' | 'cavalry';
export type ArmyCount = Record<SoldierType, number>;
export interface MilitaryState {
  /** 健康的士兵 */
  soldiers: ArmyCount;
  /** 伤兵（需要恢复后才能出战） */
  wounded: ArmyCount;
  /** 兵种等级 */
  levels: ArmyCount;
  /** 出战编组：每种兵带多少人 */
  squad: ArmyCount;
  /** 训练队列（一次一批） */
  training: { soldier_id: SoldierType; count: number; start: number; end: number } | null;
  /** 伤兵恢复累计进度（人） */
  heal_progress: number;
  stats: { trained: number; lost: number; healed: number };
}
const army = (n = 0): ArmyCount => ({ infantry: n, archer: n, cavalry: n });
export function newMilitary(): MilitaryState {
  return { soldiers: army(), wounded: army(), levels: army(1), squad: army(), training: null, heal_progress: 0, stats: { trained: 0, lost: 0, healed: 0 } };
}

export interface WorldNodeState {
  /** 资源点剩余储量 */
  remaining?: number;
  /** 被击败/采空后恢复的时间戳 */
  respawnAt?: number | null;
  /** 击败次数 */
  defeated?: number;
  /** 特殊区域/首领：已完成（不再出现） */
  done?: boolean;
}
export type MarchKind = 'gather' | 'attack' | 'explore';
export interface March {
  id: string; kind: MarchKind; target: string;
  troops: ArmyCount; heroes: string[];
  start: number; arrive: number; end: number;
  /** 到达后已结算 */
  resolved: boolean;
  reportId?: string;
}
export interface WorldReport {
  id: string; t: number; target: string; kind: MarchKind;
  victory?: boolean; ourPower?: number; enemyPower?: number;
  dead: ArmyCount; wounded: ArmyCount;
  rewards: Partial<Record<ResourceType, number>>;
  overflow: Partial<Record<ResourceType, number>>;
  item?: string | null;
  heroXp: Array<{ heroId: string; xp: number }>;
  note?: string;
  /** 部队已返回、奖励已入库 */
  delivered: boolean;
}
export interface WorldState {
  unlockedRegions: string[];
  nodes: Record<string, WorldNodeState>;
  marches: March[];
  reports: WorldReport[];
  seq: number;
}
export function newWorldState(): WorldState { return { unlockedRegions: ['home'], nodes: {}, marches: [], reports: [], seq: 0 }; }

export interface QuestState {
  counters: Record<string, number>;
  done: string[];
  claimed: string[];
  daily: { day: string; baseline: Record<string, number>; ids: string[]; claimed: string[] };
}
export function newQuestState(): QuestState { return { counters: {}, done: [], claimed: [], daily: { day: '', baseline: {}, ids: [], claimed: [] } }; }

/** 起始英雄：艾琳 */
export function starterHeroes(): HeroState[] {
  return [{ hero_id: 'erin', level: 1, star_level: 1, experience: 0, skills: [1, 1], equipment: { weapon: null, armor: null, accessory: null } }];
}

/** 起始居民：两名农民在农场、两名工人在伐木场 */
export function starterResidents(buildings: BuildingInstance[] = starterBuildings()): Resident[] {
  const farm = buildings.find((b) => b.buildingId === 'farm')?.instanceId ?? null;
  const mill = buildings.find((b) => b.buildingId === 'lumber_mill')?.instanceId ?? null;
  const mk = (i: number, name: string, profession: Profession, workplace: string | null): Resident =>
    ({ id: `r${i}`, name, profession, health: 100, happiness: 70, workplace, status: workplace ? 'working' : 'idle' });
  return [mk(1, '艾伦', 'farmer', farm), mk(2, '玛莎', 'farmer', farm), mk(3, '布鲁诺', 'worker', mill), mk(4, '汉斯', 'worker', mill)];
}

/** 新游戏的起始建筑（来自主城地图配置） */
export function starterBuildings(): BuildingInstance[] {
  return mainCity.start_buildings.map((s, i) => ({
    instanceId: s.buildingId === 'castle' ? 'b_castle' : `b_start_${i}`,
    buildingId: s.buildingId, col: s.col, row: s.row, level: 1,
    busyUntil: null, busyStart: null, busyType: null, flipped: false,
  }));
}

export type Profession = 'farmer' | 'worker' | 'blacksmith' | 'doctor' | 'cook' | 'soldier';
export type ResidentStatus = 'idle' | 'working' | 'resting' | 'sick' | 'healing';

export interface Resident {
  id: string;
  name: string;
  profession: Profession;
  /** 0–100 */
  health: number;
  /** 0–100 */
  happiness: number;
  /** 工作地点（建筑 instanceId） */
  workplace: string | null;
  status: ResidentStatus;
}

export interface ResourceLogEntry { t: number; type: ResourceType; amount: number; reason: string }

export interface GameState {
  save_version: number;
  created_at: number;
  last_save_time: number;
  player: { name: string; level: number; exp: number };
  resources: Record<ResourceType, number>;
  buildings: BuildingInstance[];
  residents: Resident[];
  /** v3：上次结算生产的时间（ms） */
  last_tick_time: number;
  /** v3：新居民到来的累计进度（秒） */
  arrival_progress: number;
  /** v3：居民编号序列 */
  resident_seq: number;
  /** v3：资源获取/消耗记录（最近 60 条） */
  resource_log: ResourceLogEntry[];
  /** v5：拥有的英雄 */
  heroes: HeroState[];
  /** v5：出战编队（hero_id） */
  hero_formation: string[];
  /** v5：装备背包 */
  items: ItemInstance[];
  item_seq: number;
  /** 科技等级（tech_id → 等级） */
  technologies: Record<string, number>;
  /** v6：进行中的研究 */
  research: { tech_id: string; level: number; start: number; end: number } | null;
  /** v6：军队 */
  military: MilitaryState;
  /** v7：任务（计数器、已完成、已领取、每日任务） */
  quests: QuestState;
  /** v7：世界地图（区域、据点状态、行军、战报） */
  world_map: WorldState;
  /** v4：每关星级与通关次数 */
  battle_progress: { clearedLevels: string[]; levels: Record<string, { stars: number; clears: number; best_lives: number }> };
}

export function createNewGameState(now = Date.now()): GameState {
  return {
    save_version: SAVE_VERSION,
    created_at: now,
    last_save_time: now,
    player: { name: '领主', level: 1, exp: 0 },
    resources: { wood: 500, food: 500, stone: 200, iron: 50, gold: 300, gem: 20 },
    buildings: starterBuildings(),
    residents: starterResidents(),
    last_tick_time: now,
    arrival_progress: 0,
    resident_seq: 4,
    resource_log: [],
    heroes: starterHeroes(),
    hero_formation: ['erin'],
    items: [],
    item_seq: 0,
    technologies: {},
    research: null,
    military: newMilitary(),
    quests: newQuestState(),
    world_map: newWorldState(),
    battle_progress: { clearedLevels: [], levels: {} },
  };
}
