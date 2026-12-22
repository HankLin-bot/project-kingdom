import { describe, expect, it } from 'vitest';
import { createNewGameState, SAVE_VERSION, type GameState } from '@/game/config/GameState';
import { EventBus, type GameEvents } from '@/game/utils/EventBus';
import { ResourceManager } from '@/game/managers/ResourceManager';
import { BuildingManager } from '@/game/managers/BuildingManager';
import { TechManager } from '@/game/managers/TechManager';
import { MilitaryManager } from '@/game/managers/MilitaryManager';
import { TimeManager } from '@/game/managers/TimeManager';
import { BattleManager } from '@/game/managers/BattleManager';
import { TECHS, TREES, techCost } from '@/game/tech/data';
import { techEffects } from '@/game/tech/effects';
import { SOLDIERS } from '@/game/military/data';
import { buildingOutput, storageCapacity, populationCap, rates } from '@/game/systems/EconomySystem';
import { BattleSim, STEP, NO_BONUS, DEPLOY_COOLDOWN } from '@/game/battle/BattleSim';
import { LEVEL_BY_ID, MAPS } from '@/game/battle/data';
import { migrateSave } from '@/storage/SaveMigration';

function setup(mut?: (s: GameState) => void) {
  const s = createNewGameState(0);
  Object.assign(s.resources, { wood: 5000, food: 5000, stone: 5000, iron: 2000, gold: 5000, gem: 200 });
  s.buildings.push({ instanceId: 'wh', buildingId: 'warehouse', col: 0, row: 0, level: 10, busyUntil: null, flipped: false });
  mut?.(s);
  const bus = new EventBus<GameEvents>();
  const rm = new ResourceManager(s, bus);
  const bm = new BuildingManager(s, bus, rm, () => {});
  const tm = new TechManager(s, bus, rm, () => {});
  const mm = new MilitaryManager(s, bus, rm, () => {});
  const time = new TimeManager(s, rm, bm, tm, mm);
  return { s, bus, rm, bm, tm, mm, time };
}
const add = (s: GameState, id: string, level = 1) => s.buildings.push({ instanceId: `x_${id}`, buildingId: id, col: 30, row: 30, level, busyUntil: null, flipped: false });
const run = (b: BattleSim, sec: number) => { for (let i = 0; i < sec / STEP && !b.over; i++) b.step(); };

describe('科技数据', () => {
  it('20 项科技，4 棵树，前置条件都指向存在的科技且层级更低', () => {
    expect(TECHS).toHaveLength(20);
    expect(Object.keys(TREES)).toEqual(['economy', 'military', 'defense', 'development']);
    const ids = new Set(TECHS.map((t) => t.tech_id));
    for (const t of TECHS) {
      for (const r of t.requires) {
        expect(ids.has(r.tech_id)).toBe(true);
        expect(TECHS.find((x) => x.tech_id === r.tech_id)!.tier).toBeLessThan(t.tier);
      }
      expect(techCost(t, 2).wood ?? techCost(t, 2).gold ?? 0).toBeGreaterThan(techCost(t, 1).wood ?? techCost(t, 1).gold ?? 0);
    }
  });
  it('3 种兵种', () => expect(SOLDIERS.map((s) => s.soldier_id)).toEqual(['infantry', 'archer', 'cavalry']));
});

describe('科技研究', () => {
  it('没有学院不能研究；前置与学院等级限制；一次一项；按时间完成（含离线）', () => {
    const { s, tm, time } = setup();
    expect(tm.info('eco_wood').block).toContain('学院');
    add(s, 'academy', 1);
    expect(tm.info('eco_wood').block).toBeNull();
    expect(tm.info('eco_stone').block).toContain('伐木技术');
    tm.start('eco_wood', 1000);
    expect(tm.info('eco_food').block).toContain('一次只能研究一项');
    expect(s.resources.wood).toBe(5000 - 120);
    const end = s.research!.end;
    s.last_tick_time = 1000;
    const r = time.advance(end + 60_000, true);
    expect(r.researched).toEqual(['伐木技术 1 级']);
    expect(tm.level('eco_wood')).toBe(1);
    expect(s.research).toBeNull();
    // 学院 1 级时第 2 级仍可研究（需要学院 2 级 → 不行）
    expect(tm.info('eco_wood').block).toBe('需要学院 2 级');
  });
  it('学院等级限制：二层科技需要学院 2 级', () => {
    const { s, tm } = setup((s) => { s.technologies.eco_wood = 1; });
    add(s, 'academy', 1);
    expect(tm.info('eco_stone').block).toBe('需要学院 2 级');
    s.buildings.find((b) => b.buildingId === 'academy')!.level = 2;
    expect(tm.info('eco_stone').block).toBeNull();
    expect(tm.nodeState('eco_stone')).toBe('available');
    expect(tm.nodeState('eco_iron')).toBe('locked');
  });
  it('宝石加速研究', () => {
    const { s, tm } = setup();
    add(s, 'academy', 3);
    tm.start('mil_atk', 0);
    const gems = tm.speedUpCost(0);
    expect(gems).toBeGreaterThan(0);
    tm.speedUp(0);
    expect(tm.level('mil_atk')).toBe(1);
    expect(s.resources.gem).toBe(200 - gems);
  });
});

describe('科技影响对应系统', () => {
  it('经济：产量、仓库、人口、建造时间、离线上限、建筑数量', () => {
    const { s, bm, time } = setup();
    const mill = s.buildings.find((b) => b.buildingId === 'lumber_mill')!;
    const before = buildingOutput(s, mill).perHour;
    const cap0 = storageCapacity(s).wood!;
    const pop0 = populationCap(s);
    const dur0 = bm.upgradeInfo(mill.instanceId)!.duration;
    const off0 = time.offlineCapSec;
    const max0 = bm.maxCount('farm');
    Object.assign(s.technologies, { eco_wood: 3, eco_storage: 2, dev_pop: 2, eco_build: 5, dev_offline: 1, dev_unlock: 1 });
    expect(buildingOutput(s, mill).perHour).toBeCloseTo(before * 1.3, 5);
    expect(storageCapacity(s).wood).toBe(Math.round(cap0 * 1.2));
    expect(populationCap(s)).toBe(pop0 + 4);
    expect(bm.upgradeInfo(mill.instanceId)!.duration).toBe(Math.round(dur0 * 0.6));
    expect(time.offlineCapSec).toBe(off0 + 2 * 3600);
    expect(bm.maxCount('farm')).toBe(max0 + 1);
    expect(bm.maxCount('house')).toBe(8 + 2);
  });
  it('发展：居民效率提高没满效的产量', () => {
    const { s } = setup();
    for (const r of s.residents) r.happiness = 40;
    const farm = s.buildings.find((b) => b.buildingId === 'farm')!;
    const a = buildingOutput(s, farm).perHour;
    s.technologies.dev_eff = 4;
    expect(buildingOutput(s, farm).perHour).toBeGreaterThan(a);
  });
  it('防御：塔伤害、射程、城墙耐久、路障减速、城镇耐久', () => {
    const { s, bus, rm } = setup();
    const bmgr = new BattleManager(s, bus, rm, () => {});
    const b0 = bmgr.bonuses();
    Object.assign(s.technologies, { def_atk: 5, def_range: 5, def_wall: 2, def_trap: 2, def_castle: 3 });
    const b1 = bmgr.bonuses();
    expect(b1.towerDamage).toBeCloseTo(b0.towerDamage * 1.3, 5);
    expect(b1.extraLives).toBe(b0.extraLives + 6);
    expect(b1.towerRange).toBeCloseTo(1.2, 5);
    const l = LEVEL_BY_ID.L1;
    const plain = new BattleSim(l, MAPS[l.map], 1, NO_BONUS), tech = new BattleSim(l, MAPS[l.map], 1, b1);
    plain.gold = tech.gold = 9999;
    const pathSpot = MAPS[l.map].spots.find((x) => x.kind === 'path')!.id;
    const towerSpot = MAPS[l.map].spots.find((x) => x.kind === 'tower')!.id;
    expect(tech.build(pathSpot, 'wall').maxHp).toBe(Math.round(plain.build(pathSpot, 'wall').maxHp * 1.3));
    expect(tech.towerRange(tech.build(towerSpot, 'arrow'))).toBeCloseTo(plain.towerRange(plain.build(towerSpot, 'arrow'))! * 1.2, 5);
  });
  it('防御科技让同一场战斗打得更好', () => {
    const { s, bus, rm } = setup();
    const bmgr = new BattleManager(s, bus, rm, () => {});
    const play = (bonus: any) => {
      const l = LEVEL_BY_ID.L3; const b = new BattleSim(l, MAPS[l.map], 7, bonus);
      const spots = MAPS[l.map].spots.filter((x) => x.kind === 'tower').slice(0, 3);
      for (const sp of spots) b.build(sp.id, 'arrow');
      b.callNextWave(); run(b, 400); while (!b.over) { if (b.phase === 'between') b.callNextWave(); b.step(); }
      return b;
    };
    const a = play(bmgr.bonuses());
    Object.assign(s.technologies, { def_atk: 5, def_range: 5 });
    const b = play(bmgr.bonuses());
    expect(b.stats.kills).toBeGreaterThanOrEqual(a.stats.kills);
    expect(b.stats.leaked).toBeLessThan(a.stats.leaked);
  });
  it('军事：士兵属性与训练时间', () => {
    const { s, mm } = setup();
    add(s, 'barracks', 1);
    const st = mm.stats('infantry'), t0 = mm.trainDuration('infantry', 5);
    Object.assign(s.technologies, { mil_atk: 5, mil_def: 5, mil_hp: 5, mil_train: 5 });
    const st2 = mm.stats('infantry');
    expect(st2.attack).toBeCloseTo(st.attack * 1.4, 1);
    expect(st2.hp).toBe(Math.round(st.hp * 1.4));
    expect(st2.defense).toBeCloseTo(st.defense * 1.4, 1);
    expect(mm.trainDuration('infantry', 5)).toBe(Math.round(t0 * 0.5));
  });
});

describe('军队', () => {
  it('没有兵营不能训练；兵种需要兵营等级；容量；按时间完成并补进编组', () => {
    const { s, mm, time } = setup();
    expect(mm.trainInfo('infantry', 5).block).toContain('兵营');
    add(s, 'barracks', 1);
    expect(mm.armyCap).toBe(20);
    expect(mm.trainInfo('archer', 1).block).toBe('需要兵营 2 级');
    expect(mm.trainInfo('infantry', 21).block).toContain('军队容量不足');
    mm.train('infantry', 5, 1000);
    expect(s.resources.food).toBe(5000 - 100);
    expect(mm.trainInfo('infantry', 1).block).toContain('正在训练');
    s.last_tick_time = 1000;
    const r = time.advance(s.military.training!.end + 1, true);
    expect(r.trained).toEqual(['步兵 ×5']);
    expect(s.military.soldiers.infantry).toBe(5);
    expect(s.military.squad.infantry).toBe(5); // squadCap = 6
    mm.train('infantry', 3, 0); mm.speedUp(0);
    expect(s.military.squad.infantry).toBe(6);
    expect(mm.battleSquad()).toEqual({ infantry: 6, archer: 0, cavalry: 0 });
  });
  it('士兵吃粮', () => {
    const { s } = setup();
    const f0 = rates(s).consumption.food;
    s.military.soldiers.infantry = 10; s.military.wounded.archer = 4;
    expect(rates(s).consumption.food).toBeCloseTo(f0 + 7, 5);
  });
  it('兵种升级提高属性与战力', () => {
    const { s, mm } = setup();
    add(s, 'barracks', 1);
    expect(mm.upgradeInfo('infantry').block).toBe('需要兵营 2 级');
    s.buildings.find((b) => b.buildingId === 'barracks')!.level = 2;
    const p0 = mm.unitPower('infantry');
    mm.upgrade('infantry');
    expect(s.military.levels.infantry).toBe(2);
    expect(mm.unitPower('infantry')).toBeGreaterThan(p0);
  });
  it('编组上限与战斗力', () => {
    const { s, mm } = setup();
    add(s, 'barracks', 3);
    Object.assign(s.military.soldiers, { infantry: 20, archer: 10, cavalry: 0 });
    expect(mm.squadCap).toBe(10);
    expect(mm.setSquad('infantry', 8)).toBe(8);
    expect(mm.setSquad('archer', 5)).toBe(2);
    expect(mm.setSquad('cavalry', 3)).toBe(0);
    expect(mm.power).toBeGreaterThan(mm.squadPower);
    expect(mm.squadPower).toBeGreaterThan(0);
  });
  it('战后伤兵与损失；伤兵在医务室恢复（离线也恢复）', () => {
    const { s, mm, time } = setup();
    add(s, 'barracks', 2);
    s.military.soldiers.infantry = 10; s.military.squad.infantry = 8;
    const loss = mm.applyLosses({ infantry: 4 });
    expect(loss).toEqual([{ type: 'infantry', dead: 4, wounded: 2, lost: 2 }]);
    expect(s.military.soldiers.infantry).toBe(6);
    expect(s.military.wounded.infantry).toBe(2);
    s.technologies.mil_heal = 5;
    expect(mm.applyLosses({ infantry: 2 })[0].wounded).toBe(2);
    add(s, 'infirmary', 1);
    s.last_tick_time = 1000;
    const r = time.advance(1000 + 3600_000, true);
    expect(r.healed).toBe(4);
    expect(s.military.wounded.infantry).toBe(0);
    expect(s.military.soldiers.infantry).toBe(8);
  });
});

describe('战斗中的士兵', () => {
  const mk = (reserve: any, seed = 1, level = 'L1') => {
    const { mm } = setup();
    const l = LEVEL_BY_ID[level];
    return new BattleSim(l, MAPS[l.map], seed, NO_BONUS, [], { reserve, stats: { infantry: mm.stats('infantry'), archer: mm.stats('archer'), cavalry: mm.stats('cavalry') } });
  };
  it('只能部署在道路上，每次 3 名，有冷却', () => {
    const b = mk({ infantry: 5, archer: 0 });
    expect(b.deploySoldiers('infantry', 29, 1)).toBe('士兵只能部署在道路上');
    const p = b.paths[0].at(b.paths[0].total * 0.6);
    expect(b.deploySoldiers('archer', p.x, p.y)).toContain('没有可派出');
    expect(b.deploySoldiers('infantry', p.x, p.y)).toBeNull();
    expect(b.soldiers).toHaveLength(3);
    expect(b.reserve.infantry).toBe(2);
    expect(b.deploySoldiers('infantry', p.x, p.y)).toContain('集结中');
    run(b, DEPLOY_COOLDOWN + 0.1);
    expect(b.deploySoldiers('infantry', p.x, p.y)).toBeNull();
    expect(b.reserve.infantry).toBe(0);
  });
  it('步兵拦截并杀敌；阵亡计入伤亡', () => {
    const b = mk({ infantry: 6 });
    const p = b.paths[0].at(b.paths[0].total * 0.35);
    b.deploySoldiers('infantry', p.x, p.y);
    b.callNextWave(); run(b, 90);
    const kills = b.soldiers.reduce((s, u) => s + u.kills, 0) + b.soldierDead.infantry;
    expect(b.stats.kills).toBeGreaterThan(0);
    expect(kills).toBeGreaterThan(0);
  });
  it('带兵比不带兵漏怪更少', () => {
    const none = mk({}, 3), army = mk({ infantry: 9, archer: 0 }, 3);
    for (const b of [none, army]) b.callNextWave();
    const p = army.paths[0].at(army.paths[0].total * 0.5);
    for (let k = 0; k < 3; k++) { army.deploySoldiers('infantry', p.x, p.y); run(army, DEPLOY_COOLDOWN + 0.1); }
    run(none, 3 * (DEPLOY_COOLDOWN + 0.1));
    run(none, 60); run(army, 60);
    expect(army.stats.leaked).toBeLessThan(none.stats.leaked);
  });
  it('确定性', () => {
    const play = () => { const b = mk({ infantry: 6, archer: 6 }, 5, 'L2'); b.callNextWave(); const p = b.paths[0].at(b.paths[0].total * 0.5); for (let i = 0; i < 2400; i++) { if (i === 30) b.deploySoldiers('infantry', p.x, p.y); if (i === 300) b.deploySoldiers('archer', p.x + 0.3, p.y); b.step(); } return b.snapshot(); };
    expect(play()).toBe(play());
  });
  it('战后结算扣除阵亡士兵', () => {
    const { s, bus, rm, mm } = setup();
    add(s, 'barracks', 4);
    s.military.soldiers.infantry = 9; s.military.squad.infantry = 9;
    const bmgr = new BattleManager(s, bus, rm, () => {}, undefined, mm);
    const b = bmgr.start('L1', 2);
    expect(b.reserve.infantry).toBe(9);
    b.soldierDead.infantry = 3; b.phase = 'lost';
    const r = bmgr.finish(b);
    expect(r.army[0]).toMatchObject({ type: 'infantry', dead: 3 });
    expect(s.military.soldiers.infantry).toBe(6);
  });
});

describe('存档 v6', () => {
  it('v5 存档迁移：加入研究队列与军队', () => {
    const old = createNewGameState(0) as any; old.save_version = 5; old.military = {}; delete old.research; old.technologies = { eco_wood: 2 };
    const m = migrateSave(old);
    expect(m.save_version).toBe(SAVE_VERSION);
    expect(m.research).toBeNull();
    expect(m.military.levels).toEqual({ infantry: 1, archer: 1, cavalry: 1 });
    expect(m.technologies.eco_wood).toBe(2);
    expect(techEffects(m).prod.wood).toBeCloseTo(1.2, 5);
  });
});
