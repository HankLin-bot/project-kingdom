/**
 * 科技效果（纯函数）：从存档中的科技等级计算各系统使用的加成。
 * 经济、建筑、战斗等系统只调用这里，不直接读科技表，保证“科技升级影响对应系统”有唯一出口。
 */
import type { GameState } from '@/game/config/GameState';
import { TECH_BY_ID } from './data';

export interface TechEffects {
  prod: Record<'wood' | 'food' | 'stone' | 'iron', number>;
  storage: number; buildTime: number;
  soldierAtk: number; soldierDef: number; soldierHp: number; trainTime: number; woundedRate: number; healSpeed: number;
  towerDmg: number; towerRange: number; wallHp: number; trapSlow: number; extraLives: number;
  workEff: number; workDrain: number; popExtra: number; offlineHours: number; extraCount: number;
}

export function techLevel(state: Pick<GameState, 'technologies'>, id: string): number {
  return state.technologies?.[id] ?? 0;
}

function v(state: Pick<GameState, 'technologies'>, id: string) {
  return techLevel(state, id) * (TECH_BY_ID[id]?.effect.per_level ?? 0);
}

export function techEffects(state: Pick<GameState, 'technologies'>): TechEffects {
  return {
    prod: { wood: 1 + v(state, 'eco_wood'), food: 1 + v(state, 'eco_food'), stone: 1 + v(state, 'eco_stone'), iron: 1 + v(state, 'eco_iron') },
    storage: 1 + v(state, 'eco_storage'),
    buildTime: 1 - v(state, 'eco_build'),
    soldierAtk: 1 + v(state, 'mil_atk'),
    soldierDef: 1 + v(state, 'mil_def'),
    soldierHp: 1 + v(state, 'mil_hp'),
    trainTime: 1 - v(state, 'mil_train'),
    woundedRate: Math.min(1, 0.5 + v(state, 'mil_heal')),
    healSpeed: 1 + 2 * v(state, 'mil_heal'),
    towerDmg: 1 + v(state, 'def_atk'),
    towerRange: 1 + v(state, 'def_range'),
    wallHp: 1 + v(state, 'def_wall'),
    trapSlow: v(state, 'def_trap'),
    extraLives: v(state, 'def_castle'),
    workEff: 1 + v(state, 'dev_eff'),
    workDrain: 1 - 2 * v(state, 'dev_eff'),
    popExtra: v(state, 'dev_pop'),
    offlineHours: v(state, 'dev_offline'),
    extraCount: v(state, 'dev_unlock'),
  };
}

/** “扩建许可”影响的建筑（民居与箭塔每级 +2，其余 +1） */
const EXTRA_COUNT: Record<string, number> = { farm: 1, lumber_mill: 1, quarry: 1, iron_mine: 1, warehouse: 1, infirmary: 1, house: 2, arrow_tower: 2 };
export function extraBuildingCount(state: Pick<GameState, 'technologies'>, buildingId: string): number {
  return (EXTRA_COUNT[buildingId] ?? 0) * techEffects(state).extraCount;
}
