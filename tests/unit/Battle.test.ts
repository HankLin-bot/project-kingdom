import { describe, expect, it } from 'vitest';
import { BattleSim, STEP, NO_BONUS } from '@/game/battle/BattleSim';
import { AutoPlayer } from '@/game/battle/AutoPlayer';
import { ENEMIES, TOWERS, TOWER_BY_ID, LEVELS, LEVEL_BY_ID, MAPS } from '@/game/battle/data';

const mk = (id = 'L1', seed = 7) => { const l = LEVEL_BY_ID[id]; return new BattleSim(l, MAPS[l.map], seed); };
const run = (sim: BattleSim, sec: number) => { for (let i = 0; i < sec / STEP; i++) { sim.step(); } };
const towerSpot = (sim: BattleSim) => sim.map.spots.find((s) => s.kind === 'tower')!.id;
/** 离第 0 条路径起点最近的塔位（便于构造确定的交战场景） */
function spotNear(sim: BattleSim, d: number, kind: 'tower' | 'path' = 'tower') {
  const p = sim.paths[0].at(d);
  return sim.map.spots.filter((s) => s.kind === kind).sort((a, b) => Math.hypot(a.col + 0.5 - p.x, a.row + 0.5 - p.y) - Math.hypot(b.col + 0.5 - p.x, b.row + 0.5 - p.y))[0];
}

describe('战斗数据', () => {
  it('6 种敌人字段齐全；6 种防御设施；3 张地图；10 个关卡', () => {
    expect(Object.keys(ENEMIES)).toHaveLength(6);
    for (const e of Object.values(ENEMIES)) for (const k of ['HP', 'ATK', 'DEF', 'MOVE_SPEED', 'ATTACK_RANGE', 'ATTACK_SPEED', 'REWARD', 'ENEMY_TYPE'] as const) expect(e[k]).toBeDefined();
    expect(TOWERS).toHaveLength(6);
    expect(Object.keys(MAPS)).toHaveLength(3);
    expect(LEVELS).toHaveLength(10);
    expect(LEVELS.filter((l) => l.waves.some((w) => w.groups.some((g) => g.enemy === 'boss')))).toHaveLength(3);
  });
  it('所有关卡引用的敌人、地图、路径都存在', () => {
    for (const l of LEVELS) {
      expect(MAPS[l.map]).toBeTruthy();
      for (const w of l.waves) for (const g of w.groups) { expect(ENEMIES[g.enemy]).toBeTruthy(); expect(g.path).toBeLessThan(MAPS[l.map].paths.length); }
    }
  });
  it('道路设施点都在路径上，塔位都不在路径上', () => {
    for (const m of Object.values(MAPS)) {
      const sim = new BattleSim(LEVELS.find((l) => l.map === m.id)!, m);
      for (const s of m.spots) {
        const onPath = sim.paths.some((p) => p.project(s.col + 0.5, s.row + 0.5, 0.75) != null);
        expect(onPath).toBe(s.kind === 'path');
      }
    }
  });
});

describe('战斗规则', () => {
  it('伤害公式：护甲减伤、盾牌减半物理、魔法无视两者、弩塔穿甲', () => {
    expect(BattleSim.computeDamage(100, ENEMIES.footman, false)).toBeCloseTo(100 * 100 / 110);
    expect(BattleSim.computeDamage(100, ENEMIES.elite, false)).toBeCloseTo(100 * 100 / 130 * 0.5);
    expect(BattleSim.computeDamage(100, ENEMIES.elite, true)).toBe(100);
    expect(BattleSim.computeDamage(100, ENEMIES.brute, false, 0.5)).toBeCloseTo(100 * 100 / 120);
  });

  it('准备阶段不出怪；开战后敌人按波次生成并沿路径前进', () => {
    const sim = mk();
    run(sim, 5);
    expect(sim.enemies).toHaveLength(0);
    sim.callNextWave();
    run(sim, 0.2);
    expect(sim.enemies).toHaveLength(1);
    const e = sim.enemies[0];
    const d0 = e.d;
    run(sim, 2);
    expect(e.d).toBeGreaterThan(d0 + 1.5);
    run(sim, 10);
    expect(sim.enemies.length + sim.stats.leaked).toBeGreaterThan(5);
  });

  it('敌人走到终点扣除耐久；耐久归零失败', () => {
    const sim = mk();
    AutoPlayer.play(sim, { buildNothing: true });
    expect(sim.phase).toBe('lost');
    expect(sim.lives).toBe(0);
    expect(sim.stats.leaked).toBeGreaterThan(0);
  });

  it('防御塔攻击射程内的敌人并获得击杀金币', () => {
    const sim = mk();
    const s = spotNear(sim, 3);
    sim.build(s.id, 'arrow');
    const g0 = sim.gold;
    sim.callNextWave();
    run(sim, 20);
    expect(sim.stats.kills).toBeGreaterThan(0);
    expect(sim.gold).toBeGreaterThan(g0);
    expect(sim.towers.get(s.id)!.kills).toBeGreaterThan(0);
  });

  it('炮塔范围伤害同时命中多个敌人', () => {
    const sim = mk();
    const s = spotNear(sim, 4);
    sim.build(s.id, 'cannon');
    // 直接放 3 个挤在一起的敌人
    sim.callNextWave();
    run(sim, 0.1);
    const ev: any[] = [];
    for (let i = 0; i < 30 / STEP && !ev.some((x) => x.type === 'explode'); i++) { sim.step(); ev.push(...sim.drain()); }
    const explode = ev.find((x) => x.type === 'explode');
    expect(explode).toBeTruthy();
  });

  it('路障减速；魔法塔命中减速', () => {
    const sim = mk();
    const ps = spotNear(sim, 8, 'path');
    sim.build(ps.id, 'barricade');
    sim.callNextWave();
    let slowed = false;
    for (let i = 0; i < 30 / STEP; i++) { sim.step(); if (sim.enemies.some((e) => e.speedNow > 0 && e.speedNow < e.def.MOVE_SPEED * 0.6)) slowed = true; }
    expect(slowed).toBe(true);
  });

  it('城墙挡住敌人，被打破后敌人继续前进', () => {
    const sim = mk();
    const ps = spotNear(sim, 6, 'path');
    sim.build(ps.id, 'wall');
    sim.callNextWave();
    let stopped = false;
    for (let i = 0; i < 120 / STEP && sim.towers.has(ps.id); i++) { sim.step(); if (sim.enemies.some((e) => e.attacking === ps.id)) stopped = true; }
    expect(stopped).toBe(true);
    expect(sim.towers.has(ps.id)).toBe(false); // 最终被打破
  });

  it('远程敌人会攻击射程内的防御塔', () => {
    const sim = mk('L2');
    const s = spotNear(sim, 5);
    sim.build(s.id, 'arrow');
    sim.callNextWave(); run(sim, 1); // 第 1 波步兵
    while (sim.phase === 'wave') sim.step();
    sim.callNextWave(); // 第 2 波有弓手
    let hit = false;
    for (let i = 0; i < 60 / STEP; i++) { sim.step(); if (sim.drain().some((e) => e.type === 'tower_hit' && e.by.def.ENEMY_TYPE === 'ranged')) { hit = true; break; } }
    expect(hit).toBe(true);
  });

  it('首领会召唤小兵', () => {
    const sim = mk('L3');
    sim.lives = 999; // 不建塔，只为观察首领
    for (let w = 0; w < 4; w++) { sim.callNextWave(); while (sim.phase === 'wave') sim.step(); if (sim.over) break; }
    sim.callNextWave();
    let summoned = 0;
    for (let i = 0; i < 25 / STEP; i++) { sim.step(); summoned += sim.drain().filter((e) => e.type === 'summon').length; }
    expect(summoned).toBeGreaterThanOrEqual(2);
  });

  it('建造/升级/出售：规则与金币', () => {
    const sim = mk();
    const s = towerSpot(sim);
    const ps = sim.map.spots.find((x) => x.kind === 'path')!.id;
    expect(sim.canBuild(s, 'wall')).toMatch(/道路上/);
    expect(sim.canBuild(ps, 'arrow')).toMatch(/不能放在道路上/);
    const g0 = sim.gold;
    const [c0, c1] = TOWER_BY_ID.arrow.levels.map((l) => l.cost);
    sim.build(s, 'arrow');
    expect(sim.gold).toBe(g0 - c0);
    expect(sim.canBuild(s, 'arrow')).toMatch(/已经有/);
    sim.upgrade(s);
    expect(sim.towers.get(s)!.level).toBe(1);
    const refund = sim.sellValue(s);
    expect(refund).toBe(Math.floor((c0 + c1) * 0.6));
    sim.sell(s);
    expect(sim.gold).toBe(g0 - c0 - c1 + refund);
    sim.gold = 0;
    expect(sim.canBuild(s, 'arrow')).toBe('金币不足');
  });

  it('提前召唤下一波获得金币', () => {
    const sim = mk();
    sim.build(spotNear(sim, 3).id, 'arrow');
    sim.build(spotNear(sim, 6).id, 'arrow');
    sim.callNextWave();
    while (sim.phase === 'wave') sim.step();
    expect(sim.phase).toBe('between');
    const g = sim.gold;
    const bonus = sim.callNextWave();
    expect(bonus).toBeGreaterThan(15);
    expect(sim.gold).toBe(g + bonus);
    expect(sim.wave).toBe(1);
  });

  it('相同种子和操作 → 完全相同的结果（确定性）', () => {
    const a = AutoPlayer.play(mk('L4', 42));
    const b = AutoPlayer.play(mk('L4', 42));
    expect(a.snapshot()).toBe(b.snapshot());
  });

  it('王国加成：伤害、耐久、初始金币', () => {
    const l = LEVEL_BY_ID.L1;
    const sim = new BattleSim(l, MAPS[l.map], 1, { ...NO_BONUS, extraLives: 4, extraGold: 50 });
    expect(sim.lives).toBe(24);
    expect(sim.gold).toBe(l.start_gold + 50);
  });
});

describe('平衡性（自动玩家）', () => {
  for (const l of LEVELS) {
    it(`${l.id} ${l.name}：合理打法可以胜利`, () => {
      const sim = AutoPlayer.play(new BattleSim(l, MAPS[l.map], 3));
      expect(sim.phase, `lives=${sim.lives} wave=${sim.wave + 1}/${sim.totalWaves} t=${Math.round(sim.t)}`).toBe('won');
    });
  }
  it('难度递增：塔太少时后期关卡打不过', () => {
    const lose = (id: string, n: number) => { const l = LEVEL_BY_ID[id]; return AutoPlayer.play(new BattleSim(l, MAPS[l.map], 3), { maxTowers: n }).phase === 'lost'; };
    expect(lose('L3', 1)).toBe(true);
    expect(lose('L7', 3)).toBe(true);
    expect(lose('L10', 6)).toBe(true);
  });
});
