/** 塔防静态数据读取（src/data/enemies|towers|levels，由 tools/gen_battle_data.py 生成） */

export interface EnemyDef {
  enemy_id: string;
  name: string;
  ENEMY_TYPE: 'normal' | 'fast' | 'heavy' | 'ranged' | 'elite' | 'boss';
  HP: number; ATK: number; DEF: number;
  MOVE_SPEED: number;      // 格/秒
  ATTACK_RANGE: number;    // 格
  ATTACK_SPEED: number;    // 次/秒
  REWARD: number;          // 战斗金币
  lives: number;           // 抵达城门扣除的耐久
  shield?: number;         // 物理伤害减免比例
  summon?: { enemy: string; count: number; every: number };
  desc: string;
}

export interface TowerLevel {
  cost: number; hp: number;
  damage?: number; interval?: number; range?: number;
  splash?: number; pierce_def?: number; hit_slow?: number; hit_slow_time?: number;
  slow?: number; radius?: number;
}
export interface TowerDef {
  tower_id: string; name: string;
  placement: 'tower' | 'path';
  damage_type: 'physical' | 'magic' | 'none';
  desc: string;
  levels: TowerLevel[];
}

export interface SpotDef { id: string; col: number; row: number; kind: 'tower' | 'path'; path?: number }
export interface BattleMapDef {
  id: string; name: string; theme: 'grass' | 'forest' | 'canyon';
  cols: number; rows: number; terrain: string[];
  /** 每条路径的折线（格坐标，连续值） */
  paths: number[][][];
  spots: SpotDef[];
  gate: number[];
}

export interface WaveGroup { enemy: string; count: number; interval: number; delay: number; path: number }
export interface LevelDef {
  id: string; index: number; name: string; map: string; prev: string | null;
  hp_mult: number; boss_hp_mult?: number;
  start_gold: number; lives: number; town_level: number;
  waves: Array<{ groups: WaveGroup[] }>;
  first: Record<string, number>; repeat: Record<string, number>;
}

const enemyFiles = import.meta.glob('../../data/enemies/*.json', { eager: true, import: 'default' }) as Record<string, EnemyDef>;
const towerFiles = import.meta.glob('../../data/towers/*.json', { eager: true, import: 'default' }) as Record<string, TowerDef>;
const levelFiles = import.meta.glob('../../data/levels/*.json', { eager: true, import: 'default' }) as Record<string, LevelDef>;
const mapFiles = import.meta.glob('../../data/levels/maps/*.json', { eager: true, import: 'default' }) as Record<string, BattleMapDef>;

export const ENEMIES: Record<string, EnemyDef> = Object.fromEntries(Object.values(enemyFiles).map((e) => [e.enemy_id, e]));
const TOWER_ORDER = ['arrow', 'ballista', 'cannon', 'mage', 'barricade', 'wall'];
export const TOWERS: TowerDef[] = Object.values(towerFiles).sort((a, b) => TOWER_ORDER.indexOf(a.tower_id) - TOWER_ORDER.indexOf(b.tower_id));
export const TOWER_BY_ID: Record<string, TowerDef> = Object.fromEntries(TOWERS.map((t) => [t.tower_id, t]));
export const LEVELS: LevelDef[] = Object.values(levelFiles).sort((a, b) => a.index - b.index);
export const LEVEL_BY_ID: Record<string, LevelDef> = Object.fromEntries(LEVELS.map((l) => [l.id, l]));
export const MAPS: Record<string, BattleMapDef> = Object.fromEntries(Object.values(mapFiles).map((m) => [m.id, m]));

/** 某关出现的敌人种类（用于关卡介绍） */
export function levelEnemies(l: LevelDef): string[] {
  const s = new Set<string>();
  for (const w of l.waves) for (const g of w.groups) s.add(g.enemy);
  return [...s];
}
