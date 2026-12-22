import type { GameState } from '@/game/config/GameState';
import type { EventBus, GameEvents } from '@/game/utils/EventBus';
import type { ResourceManager } from './ResourceManager';
import type { Cost } from '@/game/config/buildingData';
import { HEROES, HERO_BY_ID, ITEM_BY_ID, DROPS, MAX_STAR, MAX_SKILL_LEVEL, type Slot } from '@/game/heroes/data';
import { heroStats, heroPower, xpNeed, type HeroState, type HeroStats } from '@/game/heroes/stats';

export interface Check { cost: Cost; block: string | null }
export interface HeroBattleInput { hero_id: string; stats: HeroStats; skillLevels: [number, number] }

/**
 * 英雄管理：招募、经验与等级、训练、升星、技能升级、装备打造与穿戴、编队、属性计算。
 */
export class HeroManager {
  constructor(private state: GameState, private bus: EventBus<GameEvents>, private rm: ResourceManager, private onChange: () => void) {}

  get list() { return this.state.heroes; }
  get(id: string) { return this.state.heroes.find((h) => h.hero_id === id); }
  owned(id: string) { return !!this.get(id); }

  private building(id: string) { return this.state.buildings.filter((b) => b.buildingId === id && b.busyType !== 'build').reduce((m, b) => Math.max(m, b.level), 0); }
  get hallLevel() { return this.building('hero_hall'); }
  get smithLevel() { return this.building('blacksmith'); }

  /** 等级上限：没有英雄大厅时 10 级；大厅每级 +4，最高 50 */
  get levelCap() { return this.hallLevel ? Math.min(50, 10 + 4 * this.hallLevel) : 10; }
  /** 编队人数：2 人；英雄大厅 5 级起 3 人 */
  get formationSlots() { return this.hallLevel >= 5 ? 3 : 2; }

  stats(id: string): HeroStats { return heroStats(this.get(id)!, this.state.items); }
  power(id: string) { return heroPower(this.stats(id)); }

  private check(cost: Cost, block: string | null): Check {
    if (!block && !this.rm.canAfford(cost)) {
      const NAME: Record<string, string> = { wood: '木材', food: '粮食', stone: '石料', iron: '铁矿', gold: '金币', gem: '宝石' };
      block = '资源不足：' + Object.entries(this.rm.missing(cost)).map(([k, v]) => `${NAME[k]}缺 ${Math.ceil(v!)}`).join('，');
    }
    return { cost, block };
  }

  /* ---------------- 招募 ---------------- */

  recruitInfo(id: string): Check {
    const d = HERO_BY_ID[id];
    if (this.owned(id)) return { cost: {}, block: '已经拥有' };
    if (!this.hallLevel) return { cost: d.recruit.cost, block: '需要先建造英雄大厅（城镇 2 级解锁）' };
    if (d.recruit.requires && !(this.state.battle_progress.levels[d.recruit.requires]?.stars > 0)) return { cost: d.recruit.cost, block: `需要通过战役第 ${d.recruit.requires.slice(1)} 关` };
    return this.check(d.recruit.cost, null);
  }

  recruit(id: string): HeroState {
    const c = this.recruitInfo(id);
    if (c.block) throw new Error(c.block);
    this.rm.spend(c.cost, `招募${HERO_BY_ID[id].name}`);
    const h = newHero(id);
    this.state.heroes.push(h);
    if (this.state.hero_formation.length < this.formationSlots) this.state.hero_formation.push(id);
    this.changed(id);
    return h;
  }

  /* ---------------- 经验与等级 ---------------- */

  /** 增加经验，自动升级（受等级上限限制，到上限后经验不再累积）。返回升了几级 */
  addXp(id: string, xp: number): number {
    const h = this.get(id);
    if (!h || xp <= 0) return 0;
    let gained = 0;
    h.experience += Math.round(xp);
    while (h.level < this.levelCap && h.experience >= xpNeed(h.level)) {
      h.experience -= xpNeed(h.level);
      h.level++; gained++;
    }
    if (h.level >= this.levelCap) h.experience = Math.min(h.experience, xpNeed(h.level) - 1);
    if (gained) this.bus.emit('hero.level_up', { heroId: id, level: h.level });
    this.changed(id);
    return gained;
  }

  /** 训练：在英雄大厅花费金币和粮食，获得半级经验 */
  trainInfo(id: string): Check & { xp: number } {
    const h = this.get(id)!;
    const xp = Math.ceil(xpNeed(h.level) / 2);
    const cost = { gold: 30 + 10 * h.level, food: 30 + 10 * h.level };
    if (!this.hallLevel) return { cost, xp, block: '需要英雄大厅' };
    if (h.level >= this.levelCap) return { cost, xp, block: `已达等级上限 ${this.levelCap}（升级英雄大厅可提高）` };
    return { ...this.check(cost, null), xp };
  }

  train(id: string) {
    const c = this.trainInfo(id);
    if (c.block) throw new Error(c.block);
    this.rm.spend(c.cost, `训练${HERO_BY_ID[id].name}`);
    return this.addXp(id, c.xp);
  }

  /* ---------------- 升星 / 技能 ---------------- */

  starInfo(id: string): Check {
    const h = this.get(id)!;
    const s = h.star_level;
    const cost = { gold: 600 * s, gem: 10 * s };
    if (s >= MAX_STAR) return { cost: {}, block: '已经是最高星级' };
    if (h.level < 10 * s) return { cost, block: `需要英雄达到 ${10 * s} 级` };
    return this.check(cost, null);
  }

  starUp(id: string) {
    const c = this.starInfo(id);
    if (c.block) throw new Error(c.block);
    this.rm.spend(c.cost, `${HERO_BY_ID[id].name}升星`);
    this.get(id)!.star_level++;
    this.changed(id);
  }

  skillInfo(id: string, i: 0 | 1): Check {
    const h = this.get(id)!;
    const lv = h.skills[i];
    const cost = { gold: 150 * lv };
    if (lv >= MAX_SKILL_LEVEL) return { cost: {}, block: '技能已满级' };
    if (h.level < 5 * lv) return { cost, block: `需要英雄达到 ${5 * lv} 级` };
    return this.check(cost, null);
  }

  skillUp(id: string, i: 0 | 1) {
    const c = this.skillInfo(id, i);
    if (c.block) throw new Error(c.block);
    this.rm.spend(c.cost, `${HERO_BY_ID[id].name}技能升级`);
    this.get(id)!.skills[i]++;
    this.changed(id);
  }

  /* ---------------- 装备 ---------------- */

  craftInfo(itemId: string): Check {
    const d = ITEM_BY_ID[itemId];
    if (!this.smithLevel) return { cost: d.cost, block: '需要先建造铁匠铺（城镇 3 级解锁）' };
    if (this.smithLevel < d.blacksmith) return { cost: d.cost, block: `需要铁匠铺 ${d.blacksmith} 级` };
    return this.check(d.cost, null);
  }

  craft(itemId: string) {
    const c = this.craftInfo(itemId);
    if (c.block) throw new Error(c.block);
    this.rm.spend(c.cost, `打造${ITEM_BY_ID[itemId].name}`);
    const it = this.addItem(itemId);
    this.bus.emit('item.crafted', { itemId });
    return it;
  }

  addItem(itemId: string) {
    const it = { uid: `i${++this.state.item_seq}`, item_id: itemId };
    this.state.items.push(it);
    this.changed(null);
    return it;
  }

  /** 谁装备着这件物品 */
  holder(uid: string) { return this.state.heroes.find((h) => Object.values(h.equipment).includes(uid)) ?? null; }

  equip(heroId: string, uid: string) {
    const h = this.get(heroId);
    const it = this.state.items.find((i) => i.uid === uid);
    if (!h || !it) throw new Error('英雄或装备不存在');
    const slot = ITEM_BY_ID[it.item_id].slot;
    const other = this.holder(uid);
    if (other) other.equipment[slot] = null; // 从别的英雄身上取下
    h.equipment[slot] = uid;
    this.changed(heroId);
  }

  unequip(heroId: string, slot: Slot) {
    const h = this.get(heroId);
    if (!h) return;
    h.equipment[slot] = null;
    this.changed(heroId);
  }

  /* ---------------- 编队 ---------------- */

  get formation() { return this.state.hero_formation.filter((id) => this.owned(id)); }

  setFormation(ids: string[]) {
    const uniq = [...new Set(ids)].filter((id) => this.owned(id));
    if (uniq.length > this.formationSlots) throw new Error(`最多上阵 ${this.formationSlots} 名英雄`);
    this.state.hero_formation = uniq;
    this.changed(null);
  }

  toggleFormation(id: string) {
    const f = this.formation;
    if (f.includes(id)) this.setFormation(f.filter((x) => x !== id));
    else this.setFormation([...f, id]);
  }

  /** 出征中的英雄（由世界地图设置），不能参加塔防战斗 */
  isBusy: (id: string) => boolean = () => false;

  battleInput(): HeroBattleInput[] {
    return this.formation.filter((id) => !this.isBusy(id)).map((id) => ({ hero_id: id, stats: this.stats(id), skillLevels: [...this.get(id)!.skills] as [number, number] }));
  }

  /** 战后经验：胜利 = 40 + 关卡序号×30，失败 20；每击杀 +3 */
  battleXp(won: boolean, levelIndex: number, kills: number) { return (won ? 40 + levelIndex * 30 : 20) + kills * 3; }

  grantDrop(levelId: string) {
    const itemId = DROPS[levelId];
    return itemId ? this.addItem(itemId) : null;
  }

  private changed(heroId: string | null) {
    this.onChange();
    this.bus.emit('hero.changed', { heroId });
  }
}

export function newHero(id: string): HeroState {
  return { hero_id: id, level: 1, star_level: 1, experience: 0, skills: [1, 1], equipment: { weapon: null, armor: null, accessory: null } };
}

export const INITIAL_HEROES = HEROES.filter((h) => h.recruit.initial).map((h) => h.hero_id);
