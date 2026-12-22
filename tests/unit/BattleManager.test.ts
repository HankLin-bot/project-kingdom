import { describe, expect, it } from 'vitest';
import { createNewGameState } from '@/game/config/GameState';
import { EventBus, type GameEvents } from '@/game/utils/EventBus';
import { ResourceManager } from '@/game/managers/ResourceManager';
import { BattleManager } from '@/game/managers/BattleManager';
import { AutoPlayer } from '@/game/battle/AutoPlayer';
import { migrateSave } from '@/storage/SaveMigration';

function setup() {
  const s = createNewGameState(0);
  const bus = new EventBus<GameEvents>();
  const rm = new ResourceManager(s, bus);
  const bm = new BattleManager(s, bus, rm, () => {});
  return { s, bus, rm, bm };
}

describe('BattleManager', () => {
  it('第一关开放，后面的关卡需要先通过前一关', () => {
    const { bm } = setup();
    expect(bm.status('L1').unlocked).toBe(true);
    expect(bm.status('L2').reason).toMatch(/边境哨所/);
    expect(() => bm.start('L2')).toThrow();
  });

  it('胜利：首次通关奖励入库（受仓库容量限制），记录星级，解锁下一关', () => {
    const { s, bm, bus } = setup();
    const done: any[] = [];
    bus.on('battle.completed', (e) => done.push(e));
    const sim = AutoPlayer.play(bm.start('L1', 5));
    expect(sim.phase).toBe('won');
    s.resources.wood = 950; // 容量 1000，奖励 200 只能放 50
    const r = bm.finish(sim);
    expect(r.won && r.firstClear).toBe(true);
    expect(r.rewards.wood).toBe(50);
    expect(r.overflow.wood).toBe(150);
    expect(r.rewards.gem).toBe(5);
    expect(s.battle_progress.levels.L1.stars).toBe(sim.stars);
    expect(bm.status('L2').unlocked).toBe(true);
    expect(done).toEqual([expect.objectContaining({ levelId: 'L1', victory: true })]);
    // 再打一次只有重复奖励
    const r2 = bm.finish(AutoPlayer.play(bm.start('L1', 6)));
    expect(r2.firstClear).toBe(false);
    expect(r2.rewards.gem ?? 0).toBe(0);
    expect(s.battle_progress.levels.L1.clears).toBe(2);
  });

  it('失败没有奖励，不解锁', () => {
    const { s, bm } = setup();
    const gold = s.resources.gold;
    const r = bm.finish(AutoPlayer.play(bm.start('L1'), { buildNothing: true }));
    expect(r.won).toBe(false);
    expect(s.resources.gold).toBe(gold);
    expect(bm.status('L2').unlocked).toBe(false);
  });

  it('需要城镇等级的关卡', () => {
    const { s, bm } = setup();
    s.battle_progress.levels.L3 = { stars: 3, clears: 1, best_lives: 20 };
    expect(bm.status('L4').reason).toMatch(/城镇 2 级/);
    s.buildings.find((b) => b.buildingId === 'castle')!.level = 2;
    expect(bm.status('L4').unlocked).toBe(true);
  });

  it('王国加成来自主城防御塔、城堡和市政厅', () => {
    const { s, bm } = setup();
    expect(bm.bonuses()).toMatchObject({ towerDamage: 1, extraLives: 0, extraGold: 0, towerRange: 1, wallHp: 1, trapSlow: 0 });
    s.buildings.find((b) => b.buildingId === 'castle')!.level = 3;
    s.buildings.push({ instanceId: 'x', buildingId: 'arrow_tower', col: 0, row: 0, level: 2, busyUntil: null, flipped: false });
    s.buildings.push({ instanceId: 'y', buildingId: 'town_hall', col: 0, row: 0, level: 2, busyUntil: null, flipped: false });
    const b = bm.bonuses();
    expect(b.towerDamage).toBeCloseTo(1.06);
    expect(b.extraLives).toBe(4);
    expect(b.extraGold).toBe(30);
  });

  it('存档 v3 → v4：关卡记录', () => {
    const s = createNewGameState(0) as any;
    s.save_version = 3; s.battle_progress = { clearedLevels: ['L1'] };
    const m = migrateSave(s);
    expect(m.battle_progress.levels.L1.stars).toBe(1);
  });
});
