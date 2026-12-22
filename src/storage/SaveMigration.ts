import { SAVE_VERSION, createNewGameState, starterBuildings, starterResidents, starterHeroes, newMilitary, newWorldState, newQuestState, type GameState } from '@/game/config/GameState';

/**
 * 存档版本迁移。每次 SAVE_VERSION +1，就在 MIGRATIONS 中加入 “从 v(n) 升到 v(n+1)” 的函数。
 * 迁移只做数据转换，不得依赖 Phaser 或平台接口。
 */
type Migration = (s: any) => any;

export const MIGRATIONS: Record<number, Migration> = {
  /**
   * v1 → v2（Phase 2）：建筑增加 flipped/busyStart/busyType；
   * v1 的主城只有一座 2×2 临时城堡，替换为新地图的起始村庄（城堡沿用原等级）。
   */
  1: (s) => {
    const old: any[] = Array.isArray(s.buildings) ? s.buildings : [];
    const onlyCastle = old.length <= 1 && old.every((b) => b.buildingId === 'castle');
    const buildings = onlyCastle
      ? starterBuildings().map((b) => (b.buildingId === 'castle' ? { ...b, level: old[0]?.level ?? 1 } : b))
      : old.map((b) => ({ busyStart: null, busyType: b.busyUntil ? 'build' : null, ...b, flipped: !!b.flipped }));
    return { ...s, buildings };
  },
  /**
   * v2 → v3（Phase 3）：加入居民、生产结算时间、资源记录。
   * 起始居民分配到已有的第一座农场和伐木场；从上次保存时间开始结算离线收益。
   */
  2: (s) => ({
    ...s,
    residents: Array.isArray(s.residents) && s.residents.length ? s.residents : starterResidents(s.buildings ?? []),
    last_tick_time: s.last_save_time ?? Date.now(),
    arrival_progress: 0,
    resident_seq: 4,
    resource_log: [],
  }),
  /** v3 → v4（Phase 4）：关卡星级记录 */
  3: (s) => {
    const cleared: string[] = s.battle_progress?.clearedLevels ?? [];
    return { ...s, battle_progress: { clearedLevels: cleared, levels: Object.fromEntries(cleared.map((id) => [id, { stars: 1, clears: 1, best_lives: 0 }])) } };
  },
  /** v4 → v5（Phase 5）：英雄、编队、装备背包。老玩家获得初始英雄艾琳 */
  4: (s) => ({ ...s, heroes: Array.isArray(s.heroes) && s.heroes.length ? s.heroes : starterHeroes(), hero_formation: ['erin'], items: [], item_seq: 0 }),
  /** v5 → v6（Phase 6）：科技研究队列、结构化的军队数据（旧版 military 是空占位） */
  /** v6 → v7（Phase 7）：世界地图据点/行军/战报、任务系统（旧版只有占位字段） */
  6: (s) => ({ ...s, world_map: { ...newWorldState(), unlockedRegions: Array.isArray(s.world_map?.unlockedRegions) ? s.world_map.unlockedRegions : ['home'] }, quests: newQuestState() }),
  5: (s) => ({ ...s, technologies: s.technologies && typeof s.technologies === 'object' ? s.technologies : {}, research: null, military: newMilitary() }),
};

export class SaveVersionError extends Error {}

export function migrateSave(raw: any, migrations: Record<number, Migration> = MIGRATIONS, target = SAVE_VERSION): GameState {
  if (!raw || typeof raw !== 'object') throw new SaveVersionError('存档不是有效对象');
  let s = raw;
  let v = Number(s.save_version);
  if (!Number.isInteger(v) || v < 1) throw new SaveVersionError(`未知存档版本: ${s.save_version}`);
  if (v > target) throw new SaveVersionError(`存档版本 v${v} 比游戏版本 v${target} 新，请更新游戏`);
  while (v < target) {
    const m = migrations[v];
    if (!m) throw new SaveVersionError(`缺少 v${v} → v${v + 1} 的迁移`);
    s = m(s);
    v += 1;
    s.save_version = v;
  }
  // 用新档默认值补全缺失字段，防止旧档缺键导致崩溃
  const base = createNewGameState(s.created_at ?? Date.now());
  return { ...base, ...s, resources: { ...base.resources, ...s.resources } } as GameState;
}

/* ---------- 统一 JSON 存档信封（跨平台导入导出 / 防损坏校验） ---------- */

export interface SaveEnvelope {
  format: 'project-kingdom-save';
  save_version: number;
  saved_at: number;
  checksum: string;
  state: GameState;
}

/** FNV-1a 32 位校验和：用于发现截断或被破坏的存档，不用于防作弊 */
export function checksum(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function encodeSave(state: GameState, now = Date.now()): string {
  const stateJson = JSON.stringify(state);
  const env: Omit<SaveEnvelope, 'state'> & { state: unknown } = {
    format: 'project-kingdom-save',
    save_version: state.save_version,
    saved_at: now,
    checksum: checksum(stateJson),
    state,
  };
  return JSON.stringify(env);
}

export class CorruptSaveError extends Error {}

export function decodeSave(text: string): GameState {
  let env: SaveEnvelope;
  try { env = JSON.parse(text); } catch { throw new CorruptSaveError('存档 JSON 解析失败'); }
  if (env?.format !== 'project-kingdom-save' || !env.state) throw new CorruptSaveError('不是 Project Kingdom 存档');
  if (checksum(JSON.stringify(env.state)) !== env.checksum) throw new CorruptSaveError('存档校验失败，可能已损坏');
  return migrateSave(env.state);
}
