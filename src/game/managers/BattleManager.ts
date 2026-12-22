import type { GameState, ResourceType } from '@/game/config/GameState';
import type { EventBus, GameEvents } from '@/game/utils/EventBus';
import type { ResourceManager } from './ResourceManager';
import type { HeroManager } from './HeroManager';
import type { MilitaryManager, ArmyLoss } from './MilitaryManager';
import type { WorldManager } from './WorldManager';
import { techEffects } from '@/game/tech/effects';
import { ITEM_BY_ID, HERO_BY_ID } from '@/game/heroes/data';
import { BattleSim, type Bonuses } from '@/game/battle/BattleSim';
import { LEVELS, LEVEL_BY_ID, MAPS, type LevelDef } from '@/game/battle/data';

export interface LevelStatus {
  level: LevelDef;
  unlocked: boolean;
  /** 未解锁原因 */
  reason: string | null;
  stars: number;
  clears: number;
}

export interface BattleResult {
  levelId: string;
  won: boolean;
  stars: number;
  firstClear: boolean;
  /** 实际入库的奖励 */
  rewards: Partial<Record<ResourceType, number>>;
  /** 因仓库容量不足损失的奖励 */
  overflow: Partial<Record<ResourceType, number>>;
  kills: number;
  livesLeft: number;
  /** 参战英雄获得的经验 */
  heroXp: Array<{ heroId: string; name: string; xp: number; levels: number; kills: number }>;
  /** 首次通关掉落的装备名 */
  drop: string | null;
  /** 士兵损失 */
  army: ArmyLoss[];
}

/**
 * 战斗管理：关卡解锁、王国加成、创建战斗、结算奖励与星级。
 */
export class BattleManager {
  current: BattleSim | null = null;

  constructor(private state: GameState, private bus: EventBus<GameEvents>, private rm: ResourceManager, private onChange: () => void, private heroes?: HeroManager, private military?: MilitaryManager, private world?: WorldManager) {}

  private record(id: string) { return this.state.battle_progress.levels[id]; }

  status(id: string): LevelStatus {
    const level = LEVEL_BY_ID[id];
    const rec = this.record(id);
    const town = this.state.buildings.find((b) => b.buildingId === 'castle')?.level ?? 1;
    let reason: string | null = null;
    if (level.prev && !(this.record(level.prev)?.stars > 0)) reason = `先通过「${LEVEL_BY_ID[level.prev].name}」`;
    else if (town < level.town_level) reason = `需要城镇 ${level.town_level} 级`;
    return { level, unlocked: !reason, reason, stars: rec?.stars ?? 0, clears: rec?.clears ?? 0 };
  }

  all(): LevelStatus[] { return LEVELS.map((l) => this.status(l.id)); }
  get totalStars() { return Object.values(this.state.battle_progress.levels).reduce((s, r) => s + r.stars, 0); }

  /**
   * 王国加成：
   * - 主城防御塔：每 1 级 +3% 防御设施伤害（最多 +60%）
   * - 城堡：每升 1 级 +2 城镇耐久
   * - 市政厅：每 1 级 +15 战斗初始金币
   * - 防御科技：防御塔伤害/射程、城墙与路障耐久、路障减速、城镇耐久
   */
  bonuses(): Bonuses {
    const fx = techEffects(this.state);
    const lv = (id: string) => this.state.buildings.filter((b) => b.buildingId === id && b.busyType !== 'build').reduce((s, b) => s + b.level, 0);
    const castle = this.state.buildings.find((b) => b.buildingId === 'castle')?.level ?? 1;
    return {
      towerDamage: (1 + Math.min(0.6, lv('arrow_tower') * 0.03)) * fx.towerDmg,
      extraLives: (castle - 1) * 2 + fx.extraLives,
      extraGold: lv('town_hall') * 15,
      towerRange: fx.towerRange,
      wallHp: fx.wallHp,
      trapSlow: fx.trapSlow,
    };
  }

  start(id: string, seed = Date.now() % 2147483647): BattleSim {
    const st = this.status(id);
    if (!st.unlocked) throw new Error(st.reason ?? '关卡未解锁');
    const level = st.level;
    this.current = new BattleSim(level, MAPS[level.map], seed, this.bonuses(), this.heroes?.battleInput() ?? [], this.military?.battleInput());
    return this.current;
  }

  /** 战斗结束结算（胜利发奖励、记录星级）。重复调用无效 */
  finish(sim: BattleSim): BattleResult {
    const id = sim.level.id;
    const won = sim.phase === 'won';
    const prev = this.record(id);
    const firstClear = won && !(prev?.stars > 0);
    const result: BattleResult = { levelId: id, won, stars: sim.stars, firstClear, rewards: {}, overflow: {}, kills: sim.stats.kills, livesLeft: sim.lives, heroXp: [], drop: null, army: [] };
    if (won) {
      const table = firstClear ? sim.level.first : sim.level.repeat;
      for (const [k, v] of Object.entries(table) as Array<[ResourceType, number]>) {
        const got = this.rm.add(k, v, `${sim.level.name}${firstClear ? '首次通关' : '通关'}奖励`);
        if (got > 0) result.rewards[k] = Math.round(got);
        if (got < v - 0.5) result.overflow[k] = Math.round(v - got);
      }
      this.state.battle_progress.levels[id] = { stars: Math.max(prev?.stars ?? 0, sim.stars), clears: (prev?.clears ?? 0) + 1, best_lives: Math.max(prev?.best_lives ?? 0, sim.lives) };
      if (!this.state.battle_progress.clearedLevels.includes(id)) this.state.battle_progress.clearedLevels.push(id);
      if (firstClear && this.heroes) { const it = this.heroes.grantDrop(id); if (it) result.drop = ITEM_BY_ID[it.item_id].name; }
    }
    // 参战英雄获得经验（失败也有少量经验）
    if (this.heroes) for (const h of sim.heroes) {
      const xp = this.heroes.battleXp(won, sim.level.index, h.kills);
      const levels = this.heroes.addXp(h.id, xp);
      result.heroXp.push({ heroId: h.id, name: HERO_BY_ID[h.id].name, xp, levels, kills: h.kills });
    }
    if (this.military) result.army = this.military.applyLosses(sim.soldierDead);
    this.world?.refreshRegions();
    this.current = null;
    this.onChange();
    this.bus.emit('battle.completed', { levelId: id, victory: won, kills: sim.stats.kills });
    return result;
  }
}
