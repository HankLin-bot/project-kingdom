/**
 * 简单的自动玩家：用于平衡性测试（每一关都应该能被“合理但不完美”的打法打赢）。
 * 策略：按覆盖道路的长度给空地排序；轮流建造箭塔/炮塔/魔法塔/弩塔；中段放一个路障；钱多了就升级。
 */
import { BattleSim } from './BattleSim';
import { TOWER_BY_ID } from './data';

const PATTERN = ['arrow', 'arrow', 'cannon', 'mage', 'ballista', 'arrow', 'cannon', 'mage', 'ballista', 'arrow', 'mage', 'cannon'];

export class AutoPlayer {
  private order: string[];
  private built = 0;
  constructor(private sim: BattleSim, private maxTowers = 12) {
    // 空地按覆盖道路样本点数量排序
    const samples: Array<[number, number]> = [];
    for (const p of sim.paths) for (let d = 0; d < p.total; d += 0.5) { const a = p.at(d); samples.push([a.x, a.y]); }
    const towerSpots = sim.map.spots.filter((s) => s.kind === 'tower');
    const cover = (s: { col: number; row: number }) => samples.filter(([x, y]) => Math.hypot(x - s.col - 0.5, y - s.row - 0.5) <= 3.2).length;
    this.order = towerSpots.map((s) => ({ id: s.id, c: cover(s) })).sort((a, b) => b.c - a.c).map((x) => x.id);
  }

  act() {
    const sim = this.sim;
    if (sim.over) return;
    // 目标塔数随波次增加：先少量建塔，之后在“建新塔”和“升级”之间平衡
    const want = Math.min(this.maxTowers, 2 + Math.ceil((sim.wave + 1) * 1.6));
    const lowest = this.lowestUpgrade();
    const nextType = PATTERN[this.built % PATTERN.length];
    const buildCost = TOWER_BY_ID[nextType].levels[0].cost;
    const spot = this.order.find((id) => !sim.towers.has(id));
    // 被打掉的塔优先补建
    const lost = this.order.slice(0, this.built).find((id) => !sim.towers.has(id));
    if (lost && sim.gold >= 70) { sim.build(lost, 'arrow'); return; }
    if (sim.towers.size < want && spot) {
      if (sim.gold >= buildCost) { sim.build(spot, nextType); this.built++; }
      return; // 攒钱建塔
    }
    // 第 4 座塔之后在中段放一个路障
    if (this.built >= 4) {
      const ps = sim.map.spots.filter((s) => s.kind === 'path');
      const mid = ps[Math.floor(ps.length / 2)];
      if (mid && !sim.towers.has(mid.id) && sim.gold >= 40) { sim.build(mid.id, 'barricade'); return; }
    }
    if (lowest && sim.gold >= lowest.cost) { sim.upgrade(lowest.id); return; }
    if (!lowest && spot && sim.gold >= buildCost && this.built < this.maxTowers) { sim.build(spot, nextType); this.built++; }
  }

  private lowestUpgrade(): { id: string; cost: number } | null {
    let best: { id: string; cost: number; lv: number } | null = null;
    for (const id of this.order) {
      const t = this.sim.towers.get(id);
      if (!t || t.def.placement !== 'tower') continue;
      const cost = this.sim.upgradeCost(id);
      if (cost == null) continue;
      if (!best || t.level < best.lv) best = { id, cost, lv: t.level };
    }
    return best;
  }

  /** 完整打完一关（最多 maxSeconds 游戏秒） */
  static play(sim: BattleSim, opts: { maxSeconds?: number; maxTowers?: number; buildNothing?: boolean } = {}) {
    const ai = new AutoPlayer(sim, opts.maxTowers);
    const max = opts.maxSeconds ?? 1500;
    let next = 0;
    while (!sim.over && sim.t < max) {
      if (!opts.buildNothing && sim.t >= next) { ai.act(); next = sim.t + 0.5; }
      if (sim.phase === 'prep' && (opts.buildNothing || sim.t > 2)) sim.callNextWave();
      sim.step();
      sim.drain();
    }
    return sim;
  }
}
