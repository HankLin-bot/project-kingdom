/**
 * 建筑配置读取。每栋建筑一个 JSON 文件（src/data/buildings/<id>.json，由 tools/gen_building_data.py 生成）。
 */
import type { ResourceType } from './GameState';

export type Cost = Partial<Record<ResourceType, number>>;

export interface LevelData {
  level: number;
  upgrade_cost: Cost;
  upgrade_duration: number;
  production_type: ResourceType | null;
  production_rate: number;
  workers?: number;
  storage?: Partial<Record<ResourceType, number>>;
  population?: number;
  heal_slots?: number;
}

export interface BuildingConfig {
  building_id: string;
  building_name: string;
  category: string;
  width: number;
  height: number;
  footprint: [number, number];
  max_level: number;
  max_count: number;
  removable: boolean;
  unlock_town_level: number;
  unlock_condition: { town_level: number };
  sprite_id: string;
  build_time: number;
  desc: string;
  levels: LevelData[];
}

const files = import.meta.glob('../../data/buildings/*.json', { eager: true, import: 'default' }) as Record<string, BuildingConfig>;

/** 建造列表中的显示顺序 */
const ORDER = ['castle', 'town_hall', 'lumber_mill', 'farm', 'quarry', 'iron_mine', 'warehouse', 'house',
  'barracks', 'blacksmith', 'academy', 'hero_hall', 'infirmary', 'arrow_tower', 'wall'];

export const allBuildingDefs: BuildingConfig[] = Object.values(files)
  .sort((a, b) => ORDER.indexOf(a.building_id) - ORDER.indexOf(b.building_id));

const BY_ID = new Map(allBuildingDefs.map((d) => [d.building_id, d]));

export function getBuildingDef(id: string): BuildingConfig {
  const d = BY_ID.get(id);
  if (!d) throw new Error(`未知建筑: ${id}`);
  return d;
}

/** 某建筑某等级的数据（超出范围时取边界） */
export function levelData(id: string, level: number): LevelData {
  const d = getBuildingDef(id);
  return d.levels[Math.max(1, Math.min(level, d.max_level)) - 1];
}
