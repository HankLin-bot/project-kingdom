/**
 * 塔防战斗模拟器（纯逻辑、确定性）。
 * - 固定步长 1/30 秒；随机数使用种子；同样的种子 + 同样的操作 = 同样的结果。
 * - 不依赖 Phaser：渲染层读取 enemies/towers/projectiles 并消费 events。
 * - 坐标为格坐标（连续值），距离与射程单位为“格”。
 */
import { ENEMIES, TOWER_BY_ID, type BattleMapDef, type EnemyDef, type LevelDef, type TowerDef } from './data';
import { HERO_BY_ID, type HeroDef, type SkillDef } from '@/game/heroes/data';
import { skillMult, type HeroStats } from '@/game/heroes/stats';
import type { SoldierStats } from '@/game/military/data';
import type { SoldierType } from '@/game/config/GameState';

/** 每次部署的士兵数与部署冷却（秒） */
export const DEPLOY_GROUP = 3;
export const DEPLOY_COOLDOWN = 6;
export interface ArmyInput { reserve: Partial<Record<SoldierType, number>>; stats: Partial<Record<SoldierType, SoldierStats>> }
export interface SoldierUnit {
  id: number; type: SoldierType; stats: SoldierStats;
  hp: number; maxHp: number; x: number; y: number;
  cooldown: number; engaged: Set<number>; kills: number; attackedAt: number;
  aimX: number; aimY: number; alive: boolean;
}

export const HERO_RESPAWN = 12;
export interface HeroInput { hero_id: string; stats: HeroStats; skillLevels: [number, number] }

export interface HeroUnit {
  idx: number; id: string; def: HeroDef; stats: HeroStats; skillLv: [number, number];
  hp: number; maxHp: number;
  x: number; y: number; tx: number; ty: number;
  state: 'idle' | 'moving' | 'dead';
  respawnAt: number; cooldown: number; skillCd: [number, number];
  buffs: Array<{ stat: string; value: number; until: number }>;
  engaged: Set<number>;
  kills: number; damageDone: number;
  aimX: number; aimY: number; attackedAt: number;
}

export const STEP = 1 / 30;
export const BETWEEN_WAVES = 12;      // 波次间隔（秒）
export const EARLY_CALL_GOLD_PER_SEC = 2;
export const SELL_REFUND = 0.6;
export const WAVE_CLEAR_GOLD = 25;
export const WAVE_CLEAR_GOLD_STEP = 10;

export interface Bonuses { towerDamage: number; extraLives: number; extraGold: number; towerRange?: number; wallHp?: number; trapSlow?: number }
export const NO_BONUS: Bonuses = { towerDamage: 1, extraLives: 0, extraGold: 0 };

export type Phase = 'prep' | 'wave' | 'between' | 'won' | 'lost';

export interface Enemy {
  id: number; def: EnemyDef;
  hp: number; maxHp: number;
  path: number; d: number;
  x: number; y: number; dx: number; dy: number;
  slowUntil: number; hitSlow: number; stunUntil: number;
  cooldown: number; summonCd: number;
  /** 正在攻击的目标（防御设施 spotId），用于渲染攻击动作 */
  attacking: string | null;
  speedNow: number;
}

export interface Tower {
  spot: string; def: TowerDef; level: number;
  x: number; y: number;
  hp: number; maxHp: number;
  cooldown: number; spent: number; kills: number;
  buffUntil: number; buffMult: number;
  /** 最近一次攻击目标的方向（渲染用） */
  aimX: number; aimY: number;
}

export interface Projectile {
  id: number; kind: string; from: string;
  x: number; y: number;
  targetId: number; tx: number; ty: number;
  speed: number; damage: number; magic: boolean; pierce: number;
  splash: number; hitSlow: number; hitSlowTime: number;
  alive: boolean;
}

export type BattleEvent =
  | { type: 'spawn'; enemy: Enemy }
  | { type: 'death'; enemy: Enemy; reward: number }
  | { type: 'leak'; enemy: Enemy; lives: number }
  | { type: 'shot'; tower: Tower; projectile: Projectile }
  | { type: 'hit'; enemy: Enemy; damage: number; magic: boolean }
  | { type: 'explode'; x: number; y: number; radius: number }
  | { type: 'tower_built' | 'tower_upgraded' | 'tower_sold' | 'tower_destroyed'; spot: string; tower: Tower }
  | { type: 'tower_hit'; tower: Tower; damage: number; by: Enemy }
  | { type: 'summon'; enemy: Enemy }
  | { type: 'wave_start'; wave: number }
  | { type: 'wave_clear'; wave: number }
  | { type: 'skill'; hero: HeroUnit; skill: SkillDef; x: number; y: number; radius: number }
  | { type: 'hero_hit'; hero: HeroUnit; damage: number }
  | { type: 'hero_attack'; hero: HeroUnit; target: Enemy }
  | { type: 'hero_dead' | 'hero_respawn'; hero: HeroUnit }
  | { type: 'meteor'; x: number; y: number; radius: number; at: number }
  | { type: 'soldier_deploy'; units: SoldierUnit[] }
  | { type: 'soldier_attack'; unit: SoldierUnit; target: Enemy }
  | { type: 'soldier_hit'; unit: SoldierUnit; damage: number }
  | { type: 'soldier_dead'; unit: SoldierUnit }
  | { type: 'won' | 'lost' };

/** 可复现的随机数（mulberry32） */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class PathData {
  readonly pts: number[][];
  readonly cum: number[];
  readonly total: number;
  constructor(pts: number[][]) {
    this.pts = pts;
    this.cum = [0];
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.total = this.cum[this.cum.length - 1];
  }
  at(d: number) {
    d = Math.max(0, Math.min(this.total, d));
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < d) i++;
    const a = this.pts[i - 1], b = this.pts[i];
    const L = this.cum[i] - this.cum[i - 1] || 1;
    const t = (d - this.cum[i - 1]) / L;
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, dx: (b[0] - a[0]) / L, dy: (b[1] - a[1]) / L };
  }
  /** 点在路径上的投影距离（若离路径超过 maxDist 返回 null） */
  project(x: number, y: number, maxDist = 0.75): number | null {
    let best: number | null = null, bestDist = maxDist;
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1], b = this.pts[i];
      const vx = b[0] - a[0], vy = b[1] - a[1];
      const L2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / L2));
      const px = a[0] + vx * t, py = a[1] + vy * t;
      const dist = Math.hypot(x - px, y - py);
      if (dist <= bestDist) { bestDist = dist; best = this.cum[i - 1] + Math.sqrt(L2) * t; }
    }
    return best;
  }
}

export class BattleSim {
  t = 0;
  phase: Phase = 'prep';
  gold: number;
  lives: number;
  readonly maxLives: number;
  /** 当前（或最近开始的）波次，从 0 开始；未开始为 -1 */
  wave = -1;
  nextWaveAt: number | null = null;
  enemies: Enemy[] = [];
  towers = new Map<string, Tower>();
  projectiles: Projectile[] = [];
  events: BattleEvent[] = [];
  stats = { kills: 0, leaked: 0, goldEarned: 0, damage: 0 };
  heroes: HeroUnit[] = [];
  soldiers: SoldierUnit[] = [];
  /** 尚未部署的士兵 */
  reserve: Record<SoldierType, number> = { infantry: 0, archer: 0, cavalry: 0 };
  /** 阵亡士兵（战后结算伤兵/损失） */
  soldierDead: Record<SoldierType, number> = { infantry: 0, archer: 0, cavalry: 0 };
  deployCd = 0;
  private soldierStats: Partial<Record<SoldierType, SoldierStats>> = {};
  private pending: Array<{ at: number; x: number; y: number; radius: number; damage: number; magic: boolean; from: string }> = [];

  readonly paths: PathData[];
  /** 每条路径上的道路设施点：spotId → 在该路径上的距离 */
  private pathSpots: Array<Array<{ spot: string; d: number }>>;
  private queue: Array<{ at: number; enemy: string; path: number; d?: number }> = [];
  private seq = 0;
  private acc = 0;
  private rand: () => number;

  constructor(readonly level: LevelDef, readonly map: BattleMapDef, readonly seed = 1, readonly bonus: Bonuses = NO_BONUS, heroes: HeroInput[] = [], army?: ArmyInput) {
    this.rand = rng(seed);
    this.paths = map.paths.map((p) => new PathData(p));
    this.gold = level.start_gold + bonus.extraGold;
    this.lives = this.maxLives = level.lives + bonus.extraLives;
    this.pathSpots = this.paths.map((p) => map.spots.filter((s) => s.kind === 'path')
      .map((s) => ({ spot: s.id, d: p.project(s.col + 0.5, s.row + 0.5) }))
      .filter((x): x is { spot: string; d: number } => x.d != null)
      .sort((a, b) => a.d - b.d));
    if (army) {
      for (const [k, n] of Object.entries(army.reserve) as Array<[SoldierType, number]>) if (army.stats[k]) this.reserve[k] = Math.max(0, n | 0);
      this.soldierStats = army.stats;
    }
    // 英雄初始站位：主路中段，依次往前
    heroes.forEach((h, i) => {
      const p = this.paths[0].at(this.paths[0].total * (0.5 - 0.12 * i));
      const def = HERO_BY_ID[h.hero_id];
      this.heroes.push({
        idx: i, id: h.hero_id, def, stats: h.stats, skillLv: h.skillLevels,
        hp: h.stats.hp, maxHp: h.stats.hp, x: p.x, y: p.y, tx: p.x, ty: p.y, state: 'idle',
        respawnAt: 0, cooldown: 0.5, skillCd: [0, 0], buffs: [], engaged: new Set(), kills: 0, damageDone: 0, aimX: 0, aimY: 1, attackedAt: -9,
      });
    });
  }

  get totalWaves() { return this.level.waves.length; }
  get over() { return this.phase === 'won' || this.phase === 'lost'; }
  get stars(): 0 | 1 | 2 | 3 {
    if (this.phase !== 'won') return 0;
    const r = this.lives / this.maxLives;
    return r >= 0.9 ? 3 : r >= 0.5 ? 2 : 1;
  }
  /** 剩余敌人（场上 + 待出生） */
  get enemiesLeft() { return this.enemies.length + this.queue.length; }
  spot(id: string) { return this.map.spots.find((s) => s.id === id); }

  /* ================= 玩家操作 ================= */

  canBuild(spotId: string, towerId: string): string | null {
    const s = this.spot(spotId), def = TOWER_BY_ID[towerId];
    if (!s || !def) return '无效的位置';
    if (this.over) return '战斗已结束';
    if (this.towers.has(spotId)) return '这里已经有建筑';
    if (s.kind !== def.placement) return def.placement === 'path' ? `${def.name}只能放在道路上` : `${def.name}不能放在道路上`;
    if (this.gold < def.levels[0].cost) return '金币不足';
    return null;
  }

  build(spotId: string, towerId: string): Tower {
    const err = this.canBuild(spotId, towerId);
    if (err) throw new Error(err);
    const s = this.spot(spotId)!, def = TOWER_BY_ID[towerId], lv = def.levels[0];
    this.gold -= lv.cost;
    const hp0 = this.towerHp(def, 0);
    const t: Tower = { spot: spotId, def, level: 0, x: s.col + 0.5, y: s.row + 0.5, hp: hp0, maxHp: hp0, cooldown: 0.3, spent: lv.cost, kills: 0, buffUntil: 0, buffMult: 1, aimX: 0, aimY: 1 };
    this.towers.set(spotId, t);
    this.events.push({ type: 'tower_built', spot: spotId, tower: t });
    return t;
  }

  upgradeCost(spotId: string): number | null {
    const t = this.towers.get(spotId);
    if (!t || t.level >= t.def.levels.length - 1) return null;
    return t.def.levels[t.level + 1].cost;
  }

  upgrade(spotId: string) {
    const t = this.towers.get(spotId);
    const cost = this.upgradeCost(spotId);
    if (!t || cost == null) throw new Error('已经是最高等级');
    if (this.gold < cost) throw new Error('金币不足');
    this.gold -= cost;
    t.level++;
    const lv = t.def.levels[t.level];
    const ratio = t.hp / t.maxHp;
    const mh = this.towerHp(t.def, t.level);
    t.maxHp = mh; t.hp = Math.max(1, Math.round(mh * ratio));
    void lv;
    t.spent += cost;
    this.events.push({ type: 'tower_upgraded', spot: spotId, tower: t });
  }

  /** 防御设施耐久（城墙与路障受“加固工事”加成） */
  towerHp(def: TowerDef, levelIdx: number) {
    const hp = def.levels[levelIdx].hp;
    return def.placement === 'path' ? Math.round(hp * (this.bonus.wallHp ?? 1)) : hp;
  }
  /** 防御塔射程（含“瞭望术”） */
  towerRange(t: Tower) { const r = t.def.levels[t.level].range; return r ? r * (this.bonus.towerRange ?? 1) : r; }

  sellValue(spotId: string) { const t = this.towers.get(spotId); return t ? Math.floor(t.spent * SELL_REFUND) : 0; }

  sell(spotId: string) {
    const t = this.towers.get(spotId);
    if (!t) return;
    this.gold += this.sellValue(spotId);
    this.towers.delete(spotId);
    this.events.push({ type: 'tower_sold', spot: spotId, tower: t });
  }

  /** 开始下一波（准备阶段开战，或波次间隔中提前召唤并获得金币奖励） */
  callNextWave(): number {
    if (this.phase !== 'prep' && this.phase !== 'between') return 0;
    let bonus = 0;
    if (this.phase === 'between' && this.nextWaveAt != null) {
      bonus = Math.ceil(Math.max(0, this.nextWaveAt - this.t) * EARLY_CALL_GOLD_PER_SEC);
      this.gold += bonus;
    }
    this.startWave();
    return bonus;
  }

  /* ================= 推进 ================= */

  /** 按真实时间推进（内部固定步长；单次最多 15 步，避免卡顿后补算过多） */
  update(realDt: number, speed = 1) {
    this.acc += Math.min(0.5, realDt) * speed;
    let n = 0;
    while (this.acc >= STEP && n < 15 * speed) { this.step(); this.acc -= STEP; n++; }
  }

  step() {
    if (this.over) return;
    const dt = STEP;
    this.t += dt;
    if (this.phase === 'between' && this.nextWaveAt != null && this.t >= this.nextWaveAt) this.startWave();

    // 出生
    if (this.queue.length) {
      const due = this.queue.filter((q) => q.at <= this.t);
      if (due.length) {
        this.queue = this.queue.filter((q) => q.at > this.t);
        for (const q of due) this.spawn(q.enemy, q.path, q.d ?? 0);
      }
    }
    this.updateHeroes(dt);
    this.updateSoldiers(dt);
    this.updateEnemies(dt);
    this.updateTowers(dt);
    this.updateProjectiles(dt);
    this.updatePending();

    if (this.lives <= 0) { this.lives = 0; this.phase = 'lost'; this.events.push({ type: 'lost' }); return; }
    if (this.phase === 'wave' && this.queue.length === 0 && this.enemies.length === 0) {
      // 清完一波的奖励金币
      this.gold += WAVE_CLEAR_GOLD + WAVE_CLEAR_GOLD_STEP * this.wave;
      this.events.push({ type: 'wave_clear', wave: this.wave });
      if (this.wave >= this.totalWaves - 1) { this.phase = 'won'; this.events.push({ type: 'won' }); }
      else { this.phase = 'between'; this.nextWaveAt = this.t + BETWEEN_WAVES; }
    }
  }

  private startWave() {
    this.wave++;
    this.phase = 'wave';
    this.nextWaveAt = null;
    for (const g of this.level.waves[this.wave].groups) {
      for (let i = 0; i < g.count; i++) this.queue.push({ at: this.t + g.delay + i * g.interval, enemy: g.enemy, path: Math.min(g.path, this.paths.length - 1) });
    }
    this.queue.sort((a, b) => a.at - b.at);
    this.events.push({ type: 'wave_start', wave: this.wave });
  }

  private spawn(enemyId: string, path: number, d: number): Enemy {
    const def = ENEMIES[enemyId];
    const mult = def.ENEMY_TYPE === 'boss' ? (this.level.boss_hp_mult ?? 1) * this.level.hp_mult : this.level.hp_mult;
    const hp = Math.round(def.HP * mult);
    const p = this.paths[path].at(d);
    const e: Enemy = {
      id: ++this.seq, def, hp, maxHp: hp, path, d, x: p.x, y: p.y, dx: p.dx, dy: p.dy,
      slowUntil: 0, hitSlow: 0, stunUntil: 0, cooldown: 0, summonCd: def.summon?.every ?? 0, attacking: null, speedNow: def.MOVE_SPEED,
    };
    // 同一位置出生的敌人略微错开，避免完全重叠
    e.d = Math.max(0, d - this.rand() * 0.2);
    this.enemies.push(e);
    this.events.push({ type: 'spawn', enemy: e });
    return e;
  }

  private updateEnemies(dt: number) {
    const keep: Enemy[] = [];
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const path = this.paths[e.path];
      e.attacking = null;
      e.cooldown = Math.max(0, e.cooldown - dt);
      if (this.t < e.stunUntil) { e.speedNow = 0; keep.push(e); continue; }

      // 首领召唤
      if (e.def.summon) {
        e.summonCd -= dt;
        if (e.summonCd <= 0) {
          e.summonCd = e.def.summon.every;
          for (let i = 0; i < e.def.summon.count; i++) {
            const m = this.spawn(e.def.summon.enemy, e.path, Math.max(0, e.d - 0.4 - i * 0.3));
            this.events.push({ type: 'summon', enemy: m });
          }
        }
      }

      // 被城墙挡住：停下攻击城墙
      let blocked: Tower | null = null;
      for (const ps of this.pathSpots[e.path]) {
        if (ps.d < e.d - 0.05) continue;
        if (ps.d > e.d + Math.max(0.45, e.def.ATTACK_RANGE)) break;
        const t = this.towers.get(ps.spot);
        if (t && t.def.tower_id === 'wall') { blocked = t; break; }
      }
      // 被近战英雄拦住：停下与英雄交战
      const hero = blocked ? null : this.blockingHero(e);
      const sold = blocked || hero ? null : this.blockingSoldier(e);
      if (hero || sold) {
        e.attacking = hero ? `h${hero.idx}` : `s${sold!.id}`;
        e.speedNow = 0;
        if (e.cooldown <= 0) { e.cooldown = 1 / e.def.ATTACK_SPEED; if (hero) this.damageHero(hero, e.def.ATK); else this.damageSoldier(sold!, e.def.ATK); }
        const p0 = path.at(e.d); e.x = p0.x; e.y = p0.y;
        keep.push(e);
        continue;
      }
      // 远程敌人：射程内有防御塔或英雄时边走边射
      let shootAt: Tower | null = null;
      let shootHero: HeroUnit | null = null;
      let shootSoldier: SoldierUnit | null = null;
      if (!blocked && e.def.ENEMY_TYPE === 'ranged') {
        let best = Infinity;
        for (const t of this.towers.values()) {
          if (t.def.placement !== 'tower') continue;
          const dist = Math.hypot(t.x - e.x, t.y - e.y);
          if (dist <= e.def.ATTACK_RANGE && dist < best) { best = dist; shootAt = t; }
        }
        for (const h of this.heroes) {
          if (h.state === 'dead') continue;
          const dist = Math.hypot(h.x - e.x, h.y - e.y);
          if (dist <= e.def.ATTACK_RANGE && dist < best) { best = dist; shootAt = null; shootHero = h; }
        }
        for (const u of this.soldiers) {
          if (!u.alive) continue;
          const dist = Math.hypot(u.x - e.x, u.y - e.y);
          if (dist <= e.def.ATTACK_RANGE && dist < best) { best = dist; shootAt = null; shootHero = null; shootSoldier = u; }
        }
      }
      if (shootHero && e.cooldown <= 0) { e.cooldown = 1 / e.def.ATTACK_SPEED; this.damageHero(shootHero, e.def.ATK); }
      if (shootSoldier && e.cooldown <= 0) { e.cooldown = 1 / e.def.ATTACK_SPEED; this.damageSoldier(shootSoldier, e.def.ATK); }
      // 远程敌人边走边射（射击时减速到 70%）；被城墙挡住时停下攻击城墙
      if (shootAt && e.cooldown <= 0) {
        e.cooldown = 1 / e.def.ATTACK_SPEED;
        this.damageTower(shootAt, e.def.ATK, e);
      }
      if (blocked) {
        e.attacking = blocked.spot;
        e.speedNow = 0;
        if (e.cooldown <= 0) {
          e.cooldown = 1 / e.def.ATTACK_SPEED;
          this.damageTower(blocked, e.def.ATK, e);
        }
      } else {
        if (shootAt) e.attacking = shootAt.spot;
        // 减速：路障（取最强）与魔法命中减速叠加取较大值
        let slow = 0;
        for (const t of this.towers.values()) {
          if (t.def.tower_id !== 'barricade') continue;
          const lv = t.def.levels[t.level];
          if (Math.hypot(t.x - e.x, t.y - e.y) <= (lv.radius ?? 1)) slow = Math.max(slow, Math.min(0.85, (lv.slow ?? 0) + (this.bonus.trapSlow ?? 0)));
        }
        if (this.t < e.slowUntil) slow = Math.max(slow, e.hitSlow);
        e.speedNow = e.def.MOVE_SPEED * (1 - slow) * (shootAt || shootHero || shootSoldier ? 0.7 : 1);
        e.d += e.speedNow * dt;
      }
      if (e.d >= path.total) {
        this.lives -= e.def.lives;
        this.stats.leaked++;
        this.events.push({ type: 'leak', enemy: e, lives: e.def.lives });
        continue;
      }
      const p = path.at(e.d);
      e.x = p.x; e.y = p.y; e.dx = p.dx; e.dy = p.dy;
      keep.push(e);
    }
    this.enemies = keep;
  }

  private damageTower(t: Tower, dmg: number, by: Enemy) {
    t.hp -= dmg;
    this.events.push({ type: 'tower_hit', tower: t, damage: dmg, by });
    if (t.hp <= 0) {
      this.towers.delete(t.spot);
      this.events.push({ type: 'tower_destroyed', spot: t.spot, tower: t });
    }
  }

  private updateTowers(dt: number) {
    for (const t of this.towers.values()) {
      const lv = t.def.levels[t.level];
      if (!lv.damage || !lv.interval || !lv.range) continue;
      const range = this.towerRange(t)!;
      t.cooldown -= dt * (1 + this.towerAura(t));
      if (t.cooldown > 0) continue;
      // 目标：射程内走得最远（最接近城门）的敌人
      let target: Enemy | null = null;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        if (Math.hypot(e.x - t.x, e.y - t.y) > range) continue;
        if (!target || this.progress(e) > this.progress(target)) target = e;
      }
      if (!target) { t.cooldown = 0; continue; }
      t.cooldown = lv.interval;
      t.aimX = target.x - t.x; t.aimY = target.y - t.y;
      const kind = t.def.tower_id;
      const speed = kind === 'arrow' ? 10 : kind === 'ballista' ? 14 : kind === 'cannon' ? 6 : 8;
      const p: Projectile = {
        id: ++this.seq, kind, from: t.spot, x: t.x, y: t.y - 0.2, targetId: target.id, tx: target.x, ty: target.y, speed,
        damage: lv.damage * this.bonus.towerDamage * (this.t < t.buffUntil ? t.buffMult : 1), magic: t.def.damage_type === 'magic', pierce: lv.pierce_def ?? 0,
        splash: lv.splash ?? 0, hitSlow: lv.hit_slow ?? 0, hitSlowTime: lv.hit_slow_time ?? 0, alive: true,
      };
      // 炮弹打地面：瞄准敌人约 0.7 秒后的位置（简单提前量）
      if (kind === 'cannon') {
        const dist = Math.hypot(target.x - t.x, target.y - t.y);
        const lead = this.paths[target.path].at(target.d + target.speedNow * (dist / speed));
        p.tx = lead.x; p.ty = lead.y;
      }
      this.projectiles.push(p);
      this.events.push({ type: 'shot', tower: t, projectile: p });
    }
  }

  /** 敌人推进程度（不同路径按剩余距离比较） */
  private progress(e: Enemy) { return -(this.paths[e.path].total - e.d); }

  private updateProjectiles(dt: number) {
    const keep: Projectile[] = [];
    for (const p of this.projectiles) {
      if (p.kind !== 'cannon') {
        const target = this.enemies.find((e) => e.id === p.targetId && e.hp > 0);
        if (target) { p.tx = target.x; p.ty = target.y; }
        else if (p.splash <= 0) { continue; } // 目标已死，飞行物消失
      }
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const dist = Math.hypot(dx, dy);
      const move = p.speed * dt;
      if (dist <= move) {
        p.x = p.tx; p.y = p.ty; p.alive = false;
        this.impact(p);
        continue;
      }
      p.x += (dx / dist) * move; p.y += (dy / dist) * move;
      keep.push(p);
    }
    this.projectiles = keep;
  }

  private impact(p: Projectile) {
    if (p.splash > 0) {
      this.events.push({ type: 'explode', x: p.x, y: p.y, radius: p.splash });
      for (const e of this.enemies) if (e.hp > 0 && Math.hypot(e.x - p.x, e.y - p.y) <= p.splash) this.damage(e, p);
    } else {
      const e = this.enemies.find((x) => x.id === p.targetId && x.hp > 0);
      if (!e) return;
      if (p.from.startsWith('h')) { const h = this.heroes[Number(p.from.slice(1))]; if (h) this.heroHit(h, e, p.damage, { magic: p.magic }); }
      else if (p.from.startsWith('s')) this.soldierHit(Number(p.from.slice(1)), e, p.damage);
      else this.damage(e, p);
    }
  }

  /** 伤害公式：物理 = 攻击 × 100/(100+护甲×(1-穿透)) × (1-盾牌)；魔法无视护甲和盾牌 */
  static computeDamage(raw: number, def: EnemyDef, magic: boolean, pierce = 0): number {
    if (magic) return raw;
    const armor = def.DEF * (1 - pierce);
    return raw * (100 / (100 + armor)) * (1 - (def.shield ?? 0));
  }

  private damage(e: Enemy, p: Projectile) {
    const dmg = BattleSim.computeDamage(p.damage, e.def, p.magic, p.pierce);
    e.hp -= dmg;
    this.stats.damage += dmg;
    if (p.hitSlow > 0) { e.hitSlow = Math.max(this.t < e.slowUntil ? e.hitSlow : 0, p.hitSlow); e.slowUntil = this.t + p.hitSlowTime; }
    this.events.push({ type: 'hit', enemy: e, damage: dmg, magic: p.magic });
    if (e.hp <= 0) this.killEnemy(e, p.from);
  }

  /* ================= 英雄 ================= */

  private credit(from: string) {
    if (from.startsWith('h')) { const h = this.heroes[Number(from.slice(1))]; if (h) h.kills++; }
    else if (from.startsWith('s')) { const u = this.soldiers.find((x) => x.id === Number(from.slice(1))); if (u) u.kills++; }
    else { const t = this.towers.get(from); if (t) t.kills++; }
  }

  private passive(h: HeroUnit) { return h.def.skills[2].effect; }
  private buff(h: HeroUnit, stat: string) { return h.buffs.find((b) => b.stat === stat && b.until > this.t)?.value; }
  heroDefense(h: HeroUnit) { const p = this.passive(h); return h.stats.defense * (p.kind === 'guard' ? Number(p.def_mult) : 1); }
  heroBlock(h: HeroUnit) { const p = this.passive(h); return h.stats.block > 0 ? (p.kind === 'guard' ? Number(p.block) : h.stats.block) : 0; }

  /** 能拦住该敌人的近战英雄（每名英雄同时最多拦 block 个） */
  private blockingHero(e: Enemy): HeroUnit | null {
    for (const h of this.heroes) {
      if (h.state !== 'idle') continue;
      const block = this.heroBlock(h);
      if (!block) continue;
      if (Math.hypot(h.x - e.x, h.y - e.y) > 0.55) continue;
      if (h.engaged.has(e.id) || h.engaged.size < block) { h.engaged.add(e.id); return h; }
    }
    return null;
  }

  private damageHero(h: HeroUnit, raw: number) {
    if (h.state === 'dead') return;
    if (this.buff(h, 'dodge')) return;
    let dmg = raw * (100 / (100 + this.heroDefense(h)));
    const red = this.buff(h, 'dmg_reduction');
    if (red) dmg *= 1 - red;
    h.hp -= dmg;
    h.attackedAt = this.t;
    this.events.push({ type: 'hero_hit', hero: h, damage: dmg });
    if (h.hp <= 0) {
      h.hp = 0; h.state = 'dead'; h.respawnAt = this.t + HERO_RESPAWN; h.engaged.clear();
      this.events.push({ type: 'hero_dead', hero: h });
    }
  }

  /** 英雄对敌人造成伤害（含暴击、斩杀、吸血） */
  private heroHit(h: HeroUnit, e: Enemy, raw: number, opts: { magic?: boolean; pierce?: number; skill?: boolean } = {}) {
    if (e.hp <= 0) return;
    const p = this.passive(h);
    let amount = raw;
    if (opts.skill && p.kind === 'spell_power') amount *= Number(p.value);
    if (!opts.skill && p.kind === 'crit' && this.rand() < Number(p.chance)) amount *= Number(p.mult);
    if (p.kind === 'execute' && e.hp / e.maxHp < Number(p.threshold)) amount *= Number(p.mult);
    const dmg = BattleSim.computeDamage(amount, e.def, opts.magic ?? h.stats.magic, opts.pierce ?? 0);
    e.hp -= dmg;
    h.damageDone += dmg;
    this.stats.damage += dmg;
    if (p.kind === 'lifesteal') h.hp = Math.min(h.maxHp, h.hp + dmg * Number(p.value));
    this.events.push({ type: 'hit', enemy: e, damage: dmg, magic: opts.magic ?? h.stats.magic });
    if (e.hp <= 0) this.killEnemy(e, `h${h.idx}`);
  }

  private killEnemy(e: Enemy, from: string) {
    this.gold += e.def.REWARD;
    this.stats.kills++;
    this.stats.goldEarned += e.def.REWARD;
    this.events.push({ type: 'death', enemy: e, reward: e.def.REWARD });
    this.credit(from);
  }

  private towerAura(t: Tower) {
    let a = 0;
    for (const h of this.heroes) {
      if (h.state === 'dead') continue;
      const p = this.passive(h);
      if (p.kind === 'tower_aura' && Math.hypot(h.x - t.x, h.y - t.y) <= Number(p.radius)) a = Math.max(a, Number(p.value));
    }
    return a;
  }

  private updateHeroes(dt: number) {
    for (const h of this.heroes) {
      h.skillCd[0] = Math.max(0, h.skillCd[0] - dt);
      h.skillCd[1] = Math.max(0, h.skillCd[1] - dt);
      h.buffs = h.buffs.filter((b) => b.until > this.t);
      if (h.state === 'dead') {
        if (this.t >= h.respawnAt) { h.state = 'idle'; h.hp = h.maxHp; this.events.push({ type: 'hero_respawn', hero: h }); }
        continue;
      }
      // 清理已经不在身边的交战对象
      for (const id of h.engaged) {
        const e = this.enemies.find((x) => x.id === id);
        if (!e || e.hp <= 0 || Math.hypot(e.x - h.x, e.y - h.y) > 0.8) h.engaged.delete(id);
      }
      if (h.state === 'moving') {
        const dx = h.tx - h.x, dy = h.ty - h.y, dist = Math.hypot(dx, dy);
        const step = h.stats.speed * dt;
        if (dist <= step) { h.x = h.tx; h.y = h.ty; h.state = 'idle'; }
        else { h.x += (dx / dist) * step; h.y += (dy / dist) * step; h.aimX = dx; h.aimY = dy; }
        continue;
      }
      // 脱战回血：2 秒没挨打，每秒回复 3%
      if (this.t - h.attackedAt > 2) h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.03 * dt);
      h.cooldown -= dt;
      if (h.cooldown > 0) continue;
      const range = h.stats.range;
      let target: Enemy | null = null;
      for (const id of h.engaged) { const e = this.enemies.find((x) => x.id === id && x.hp > 0); if (e) { target = e; break; } }
      if (!target) {
        for (const e of this.enemies) {
          if (e.hp <= 0 || Math.hypot(e.x - h.x, e.y - h.y) > range) continue;
          if (!target || this.progress(e) > this.progress(target)) target = e;
        }
      }
      if (!target) { h.cooldown = 0; continue; }
      h.cooldown = h.stats.interval;
      h.aimX = target.x - h.x; h.aimY = target.y - h.y;
      const atk = h.stats.attack * (this.buff(h, 'atk_mult') ?? 1);
      this.events.push({ type: 'hero_attack', hero: h, target });
      if (range > 1.2) {
        const p: Projectile = {
          id: ++this.seq, kind: h.stats.magic ? 'hero_magic' : 'hero_arrow', from: `h${h.idx}`, x: h.x, y: h.y - 0.2, targetId: target.id, tx: target.x, ty: target.y,
          speed: 10, damage: atk, magic: h.stats.magic, pierce: 0, splash: 0, hitSlow: 0, hitSlowTime: 0, alive: true,
        };
        this.projectiles.push(p);
      } else this.heroHit(h, target, atk);
    }
  }

  /** 离 (x,y) 最近的道路点（1.3 格以内），没有则 null */
  roadPoint(x: number, y: number): { path: number; d: number; x: number; y: number } | null {
    let best: { path: number; d: number; x: number; y: number } | null = null, bestDist = 1.3;
    this.paths.forEach((p, i) => {
      const d = p.project(x, y, bestDist);
      if (d == null) return;
      const pt = p.at(d);
      const dist = Math.hypot(pt.x - x, pt.y - y);
      if (dist <= bestDist) { bestDist = dist; best = { path: i, d, x: pt.x, y: pt.y }; }
    });
    return best;
  }

  /* ================= 士兵 ================= */

  /** 在道路上部署一队士兵（每次最多 DEPLOY_GROUP 名，之后冷却 DEPLOY_COOLDOWN 秒）。成功返回 null */
  deploySoldiers(type: SoldierType, x: number, y: number): string | null {
    if (this.over) return '战斗已结束';
    if (!(this.reserve[type] > 0) || !this.soldierStats[type]) return '这一兵种没有可派出的士兵';
    if (this.deployCd > 0) return `部队集结中（${Math.ceil(this.deployCd)} 秒）`;
    const rp = this.roadPoint(x, y);
    if (!rp) return '士兵只能部署在道路上';
    const n = Math.min(DEPLOY_GROUP, this.reserve[type]);
    const path = this.paths[rp.path];
    const units: SoldierUnit[] = [];
    for (let i = 0; i < n; i++) {
      const pt = path.at(rp.d + (i - (n - 1) / 2) * 0.35);
      const st = this.soldierStats[type]!;
      const u: SoldierUnit = { id: ++this.seq, type, stats: st, hp: st.hp, maxHp: st.hp, x: pt.x, y: pt.y, cooldown: 0.4, engaged: new Set(), kills: 0, attackedAt: -9, aimX: 0, aimY: 1, alive: true };
      this.soldiers.push(u); units.push(u);
    }
    this.reserve[type] -= n;
    this.deployCd = DEPLOY_COOLDOWN;
    this.events.push({ type: 'soldier_deploy', units });
    return null;
  }

  /** 已部署且存活的士兵数 */
  get soldiersAlive() { return this.soldiers.filter((u) => u.alive).length; }

  private blockingSoldier(e: Enemy): SoldierUnit | null {
    for (const u of this.soldiers) {
      if (!u.alive || !u.stats.block) continue;
      if (Math.hypot(u.x - e.x, u.y - e.y) > 0.5) continue;
      if (u.engaged.has(e.id) || u.engaged.size < u.stats.block) { u.engaged.add(e.id); return u; }
    }
    return null;
  }

  private damageSoldier(u: SoldierUnit, raw: number) {
    if (!u.alive) return;
    const dmg = raw * (100 / (100 + u.stats.defense));
    u.hp -= dmg;
    u.attackedAt = this.t;
    this.events.push({ type: 'soldier_hit', unit: u, damage: dmg });
    if (u.hp <= 0) {
      u.hp = 0; u.alive = false; u.engaged.clear();
      this.soldierDead[u.type]++;
      this.events.push({ type: 'soldier_dead', unit: u });
    }
  }

  private soldierHit(id: number, e: Enemy, raw: number) {
    if (e.hp <= 0) return;
    const dmg = BattleSim.computeDamage(raw, e.def, false);
    e.hp -= dmg;
    this.stats.damage += dmg;
    this.events.push({ type: 'hit', enemy: e, damage: dmg, magic: false });
    if (e.hp <= 0) this.killEnemy(e, `s${id}`);
  }

  private updateSoldiers(dt: number) {
    this.deployCd = Math.max(0, this.deployCd - dt);
    if (!this.soldiers.length) return;
    for (const u of this.soldiers) {
      if (!u.alive) continue;
      for (const id of u.engaged) {
        const e = this.enemies.find((x) => x.id === id);
        if (!e || e.hp <= 0 || Math.hypot(e.x - u.x, e.y - u.y) > 0.8) u.engaged.delete(id);
      }
      if (this.t - u.attackedAt > 3) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.02 * dt);
      u.cooldown -= dt;
      if (u.cooldown > 0) continue;
      let target: Enemy | null = null;
      for (const id of u.engaged) { const e = this.enemies.find((x) => x.id === id && x.hp > 0); if (e) { target = e; break; } }
      if (!target) {
        for (const e of this.enemies) {
          if (e.hp <= 0 || Math.hypot(e.x - u.x, e.y - u.y) > u.stats.range) continue;
          if (!target || this.progress(e) > this.progress(target)) target = e;
        }
      }
      if (!target) { u.cooldown = 0; continue; }
      u.cooldown = u.stats.interval;
      u.aimX = target.x - u.x; u.aimY = target.y - u.y;
      this.events.push({ type: 'soldier_attack', unit: u, target });
      if (u.stats.range > 1.2) {
        this.projectiles.push({
          id: ++this.seq, kind: 'hero_arrow', from: `s${u.id}`, x: u.x, y: u.y - 0.2, targetId: target.id, tx: target.x, ty: target.y,
          speed: 10, damage: u.stats.attack, magic: false, pierce: 0, splash: 0, hitSlow: 0, hitSlowTime: 0, alive: true,
        });
      } else this.soldierHit(u.id, target, u.stats.attack);
    }
    if (this.soldiers.some((u) => !u.alive)) this.soldiers = this.soldiers.filter((u) => u.alive);
  }

  /** 移动英雄到道路上的某点（只能站在道路上） */
  moveHero(idx: number, x: number, y: number): string | null {
    const h = this.heroes[idx];
    if (!h || h.state === 'dead') return '英雄阵亡中，稍后复活';
    const best = this.roadPoint(x, y);
    if (!best) return '英雄只能站在道路上';
    h.tx = best.x; h.ty = best.y; h.state = 'moving'; h.engaged.clear();
    return null;
  }

  /** 释放主动技能。成功返回 null，否则返回原因 */
  castSkill(idx: number, si: 0 | 1): string | null {
    const h = this.heroes[idx];
    if (!h) return '没有这名英雄';
    if (h.state === 'dead') return '英雄阵亡中';
    if (h.skillCd[si] > 0) return `冷却中（${Math.ceil(h.skillCd[si])} 秒）`;
    if (this.over) return '战斗已结束';
    const skill = h.def.skills[si];
    const ef = skill.effect;
    const mult = skillMult(h.skillLv[si]);
    const atk = h.stats.attack * (this.buff(h, 'atk_mult') ?? 1);
    const magic = h.stats.magic;
    const near = (x: number, y: number, r: number) => this.enemies.filter((e) => e.hp > 0 && Math.hypot(e.x - x, e.y - y) <= r);
    let fx = h.x, fy = h.y, fr = Number(ef.radius ?? 0);
    switch (ef.kind) {
      case 'aoe_self': {
        const targets = near(h.x, h.y, Number(ef.radius));
        if (!targets.length) return '身边没有敌人';
        for (const e of targets) this.heroHit(h, e, atk * Number(ef.mult) * mult, { skill: true });
        break;
      }
      case 'aoe_target': {
        const range = Number(ef.range), r = Number(ef.radius);
        let best: Enemy | null = null, bestN = 0;
        for (const e of near(h.x, h.y, range)) { const n = near(e.x, e.y, r).length; if (n > bestN) { bestN = n; best = e; } }
        if (!best) return '射程内没有敌人';
        fx = best.x; fy = best.y;
        const dmg = atk * Number(ef.mult) * mult;
        if (ef.delay) {
          this.pending.push({ at: this.t + Number(ef.delay), x: fx, y: fy, radius: r, damage: dmg, magic, from: `h${h.idx}` });
          this.events.push({ type: 'meteor', x: fx, y: fy, radius: r, at: this.t + Number(ef.delay) });
        } else {
          for (const e of near(fx, fy, r)) {
            this.heroHit(h, e, dmg, { skill: true });
            if (ef.slow) { e.hitSlow = Number(ef.slow); e.slowUntil = this.t + Number(ef.slow_time); }
          }
        }
        break;
      }
      case 'buff_self': {
        h.buffs.push({ stat: String(ef.stat), value: Number(ef.value), until: this.t + Number(ef.duration) * (ef.stat === 'atk_mult' ? 1 : mult) });
        if (ef.slow_radius) for (const e of near(h.x, h.y, Number(ef.slow_radius))) { e.hitSlow = Number(ef.slow); e.slowUntil = this.t + Number(ef.duration); }
        if (ef.stat === 'atk_mult') h.buffs[h.buffs.length - 1].value = Number(ef.value) * mult;
        fr = 1;
        break;
      }
      case 'stun_self': {
        const targets = near(h.x, h.y, Number(ef.radius));
        if (!targets.length) return '身边没有敌人';
        for (const e of targets) { e.stunUntil = this.t + Number(ef.stun) * mult; this.heroHit(h, e, atk * Number(ef.mult) * mult, { skill: true }); }
        break;
      }
      case 'heal': {
        for (const o of this.heroes) if (o.state !== 'dead') o.hp = Math.min(o.maxHp, o.hp + o.maxHp * Number(ef.hero_pct) * mult);
        for (const t of this.towers.values()) if (Math.hypot(t.x - h.x, t.y - h.y) <= Number(ef.radius)) t.hp = Math.min(t.maxHp, t.hp + t.maxHp * Number(ef.tower_pct) * mult);
        break;
      }
      case 'tower_buff': {
        let n = 0;
        for (const t of this.towers.values()) if (Math.hypot(t.x - h.x, t.y - h.y) <= Number(ef.radius)) { t.buffUntil = this.t + Number(ef.duration); t.buffMult = 1 + (Number(ef.mult) - 1) * mult; n++; }
        if (!n) return '附近没有防御塔';
        break;
      }
      case 'snipe': {
        let target: Enemy | null = null;
        for (const e of near(h.x, h.y, Number(ef.range))) if (!target || this.progress(e) > this.progress(target)) target = e;
        if (!target) return '射程内没有敌人';
        fx = target.x; fy = target.y; fr = 0.5;
        this.heroHit(h, target, atk * Number(ef.mult) * mult, { skill: true, pierce: Number(ef.pierce) });
        break;
      }
      case 'blink_strike': {
        let target: Enemy | null = null;
        for (const e of near(h.x, h.y, Number(ef.range))) if (!target || e.hp > target.hp) target = e;
        if (!target) return '附近没有敌人';
        h.x = h.tx = target.x; h.y = h.ty = target.y; h.state = 'idle'; h.engaged.clear();
        fx = target.x; fy = target.y; fr = 0.6;
        this.heroHit(h, target, atk * Number(ef.mult) * mult, { skill: true });
        break;
      }
      default: return '被动技能不能释放';
    }
    h.skillCd[si] = Number(skill.cooldown);
    this.events.push({ type: 'skill', hero: h, skill, x: fx, y: fy, radius: fr });
    return null;
  }

  private updatePending() {
    if (!this.pending.length) return;
    const due = this.pending.filter((p) => p.at <= this.t);
    if (!due.length) return;
    this.pending = this.pending.filter((p) => p.at > this.t);
    for (const p of due) {
      const h = this.heroes[Number(p.from.slice(1))];
      this.events.push({ type: 'explode', x: p.x, y: p.y, radius: p.radius });
      for (const e of this.enemies) if (e.hp > 0 && Math.hypot(e.x - p.x, e.y - p.y) <= p.radius) {
        if (h) this.heroHit(h, e, p.damage, { magic: p.magic, skill: true });
      }
    }
  }

  /** 渲染层每帧取走事件 */
  drain(): BattleEvent[] { const ev = this.events; this.events = []; return ev; }

  /** 状态摘要（确定性测试用） */
  snapshot() {
    return JSON.stringify({
      t: Math.round(this.t * 1000), phase: this.phase, gold: Math.round(this.gold), lives: this.lives, wave: this.wave,
      enemies: this.enemies.map((e) => [e.id, e.def.enemy_id, Math.round(e.hp * 100), Math.round(e.d * 1000)]),
      towers: [...this.towers.values()].map((t) => [t.spot, t.def.tower_id, t.level, Math.round(t.hp)]),
      stats: { ...this.stats, damage: Math.round(this.stats.damage) },
      heroes: this.heroes.map((h) => [h.id, Math.round(h.hp), h.state, Math.round(h.x * 100), Math.round(h.y * 100), h.kills]),
      soldiers: this.soldiers.map((u) => [u.id, u.type, Math.round(u.hp)]), dead: this.soldierDead,
    });
  }
}
