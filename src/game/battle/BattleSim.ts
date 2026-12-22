/**
 * 塔防战斗模拟器（纯逻辑、确定性）。
 * - 固定步长 1/30 秒；随机数使用种子；同样的种子 + 同样的操作 = 同样的结果。
 * - 不依赖 Phaser：渲染层读取 enemies/towers/projectiles 并消费 events。
 * - 坐标为格坐标（连续值），距离与射程单位为“格”。
 */
import { ENEMIES, TOWER_BY_ID, type BattleMapDef, type EnemyDef, type LevelDef, type TowerDef } from './data';

export const STEP = 1 / 30;
export const BETWEEN_WAVES = 12;      // 波次间隔（秒）
export const EARLY_CALL_GOLD_PER_SEC = 2;
export const SELL_REFUND = 0.6;
export const WAVE_CLEAR_GOLD = 25;
export const WAVE_CLEAR_GOLD_STEP = 10;

export interface Bonuses { towerDamage: number; extraLives: number; extraGold: number }
export const NO_BONUS: Bonuses = { towerDamage: 1, extraLives: 0, extraGold: 0 };

export type Phase = 'prep' | 'wave' | 'between' | 'won' | 'lost';

export interface Enemy {
  id: number; def: EnemyDef;
  hp: number; maxHp: number;
  path: number; d: number;
  x: number; y: number; dx: number; dy: number;
  slowUntil: number; hitSlow: number;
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

  readonly paths: PathData[];
  /** 每条路径上的道路设施点：spotId → 在该路径上的距离 */
  private pathSpots: Array<Array<{ spot: string; d: number }>>;
  private queue: Array<{ at: number; enemy: string; path: number; d?: number }> = [];
  private seq = 0;
  private acc = 0;
  private rand: () => number;

  constructor(readonly level: LevelDef, readonly map: BattleMapDef, readonly seed = 1, readonly bonus: Bonuses = NO_BONUS) {
    this.rand = rng(seed);
    this.paths = map.paths.map((p) => new PathData(p));
    this.gold = level.start_gold + bonus.extraGold;
    this.lives = this.maxLives = level.lives + bonus.extraLives;
    this.pathSpots = this.paths.map((p) => map.spots.filter((s) => s.kind === 'path')
      .map((s) => ({ spot: s.id, d: p.project(s.col + 0.5, s.row + 0.5) }))
      .filter((x): x is { spot: string; d: number } => x.d != null)
      .sort((a, b) => a.d - b.d));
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
    const t: Tower = { spot: spotId, def, level: 0, x: s.col + 0.5, y: s.row + 0.5, hp: lv.hp, maxHp: lv.hp, cooldown: 0.3, spent: lv.cost, kills: 0, aimX: 0, aimY: 1 };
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
    t.maxHp = lv.hp; t.hp = Math.max(1, Math.round(lv.hp * ratio));
    t.spent += cost;
    this.events.push({ type: 'tower_upgraded', spot: spotId, tower: t });
  }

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
    this.updateEnemies(dt);
    this.updateTowers(dt);
    this.updateProjectiles(dt);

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
      slowUntil: 0, hitSlow: 0, cooldown: 0, summonCd: def.summon?.every ?? 0, attacking: null, speedNow: def.MOVE_SPEED,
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
      // 远程敌人：射程内有防御塔时停下射击
      let shootAt: Tower | null = null;
      if (!blocked && e.def.ENEMY_TYPE === 'ranged') {
        let best = Infinity;
        for (const t of this.towers.values()) {
          if (t.def.placement !== 'tower') continue;
          const dist = Math.hypot(t.x - e.x, t.y - e.y);
          if (dist <= e.def.ATTACK_RANGE && dist < best) { best = dist; shootAt = t; }
        }
      }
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
          if (Math.hypot(t.x - e.x, t.y - e.y) <= (lv.radius ?? 1)) slow = Math.max(slow, lv.slow ?? 0);
        }
        if (this.t < e.slowUntil) slow = Math.max(slow, e.hitSlow);
        e.speedNow = e.def.MOVE_SPEED * (1 - slow) * (shootAt ? 0.7 : 1);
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
      t.cooldown -= dt;
      if (t.cooldown > 0) continue;
      // 目标：射程内走得最远（最接近城门）的敌人
      let target: Enemy | null = null;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        if (Math.hypot(e.x - t.x, e.y - t.y) > lv.range) continue;
        if (!target || this.progress(e) > this.progress(target)) target = e;
      }
      if (!target) { t.cooldown = 0; continue; }
      t.cooldown = lv.interval;
      t.aimX = target.x - t.x; t.aimY = target.y - t.y;
      const kind = t.def.tower_id;
      const speed = kind === 'arrow' ? 10 : kind === 'ballista' ? 14 : kind === 'cannon' ? 6 : 8;
      const p: Projectile = {
        id: ++this.seq, kind, from: t.spot, x: t.x, y: t.y - 0.2, targetId: target.id, tx: target.x, ty: target.y, speed,
        damage: lv.damage * this.bonus.towerDamage, magic: t.def.damage_type === 'magic', pierce: lv.pierce_def ?? 0,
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
      if (e) this.damage(e, p);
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
    if (e.hp <= 0) {
      this.gold += e.def.REWARD;
      this.stats.kills++;
      this.stats.goldEarned += e.def.REWARD;
      this.events.push({ type: 'death', enemy: e, reward: e.def.REWARD });
      const src = this.towers.get(p.from);
      if (src) src.kills++;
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
    });
  }
}
