import { h, icon } from '../components/dom';
import type { GameManager } from '@/game/managers/GameManager';
import type { ResourceType } from '@/game/config/GameState';
import { formatNum } from '@/game/utils/format';

export type NavKey = 'build' | 'hero' | 'world' | 'tech' | 'quest';
export interface HUDActions {
  onNav: (k: NavKey) => void;
  onSettings: () => void;
  onProfile: () => void;
  onEvents: () => void;
  onQuest: () => void;
  onResource: (t: ResourceType) => void;
  onResidents: () => void;
}

const RES_ROW1: ResourceType[] = ['gold', 'gem'];
const RES_ROW2: ResourceType[] = ['wood', 'food', 'stone', 'iron'];
const RES_NAME: Record<ResourceType, string> = { wood: '木材', food: '粮食', stone: '石料', iron: '铁矿', gold: '金币', gem: '宝石' };

/**
 * 主 HUD：顶部（领主 / 城镇等级 / 资源）、右侧（当前任务、事件奖励中心）、底部导航。
 * 只在事件触发时更新对应节点。
 */
export class HUD {
  readonly el: HTMLElement;
  private resEls = new Map<ResourceType, HTMLElement>();
  private nameEl!: HTMLElement;
  private levelEl!: HTMLElement;
  private townEl!: HTMLElement;
  private worldBtn!: HTMLButtonElement;
  private unsub: Array<() => void> = [];
  private idleBadge = h('span', { class: 'pk-badge pk-hidden', id: 'pk-idle-badge' });
  private queueText = h('div', { class: 'pk-queue', id: 'pk-queue-text' });

  constructor(private gm: GameManager, a: HUDActions) {
    const res = (t: ResourceType, compact = false) => {
      const val = h('span', {}, '0');
      const chip = h('div', { class: 'pk-res' + (compact ? ' compact' : ''), title: RES_NAME[t], 'data-res': t, onClick: () => a.onResource(t) }, icon(`res_${t}`, RES_NAME[t]), val);
      this.resEls.set(t, val);
      return chip;
    };

    this.nameEl = h('div', { class: 'name', id: 'pk-hud-name' });
    this.townEl = h('div', { class: 'town' });
    this.levelEl = h('div', { class: 'pk-avatar' });
    const player = h('div', { class: 'pk-player', id: 'pk-hud-player', onClick: a.onProfile }, this.levelEl, h('div', { style: 'min-width:0' }, this.nameEl, this.townEl));
    const gear = h('button', { class: 'pk-btn wood pk-round', id: 'pk-settings-btn', type: 'button', 'aria-label': '设置', onClick: a.onSettings }, icon('ui_gear', '设置'));

    const top = h('div', { class: 'pk-hud-top' },
      h('div', { class: 'pk-hud-row' }, player, ...RES_ROW1.map((t) => res(t, true)), gear),
      h('div', { class: 'pk-hud-row' }, ...RES_ROW2.map((t) => res(t))),
    );

    const side = h('div', { class: 'pk-hud-side' },
      h('div', { class: 'pk-quest-card', id: 'pk-quest-card', onClick: a.onQuest }, h('b', {}, '主线任务'), '重建家园：熟悉你的王国'),
      h('div', { class: 'pk-side-btn', id: 'pk-residents-btn', onClick: a.onResidents, title: '居民' }, icon('ui_people', '居民'), this.idleBadge),
      h('div', { class: 'pk-side-btn', id: 'pk-queue', title: '建造队列', style: 'cursor:default' }, icon('ui_clock', '建造队列')),
      this.queueText,
      h('div', { class: 'pk-side-btn', id: 'pk-events-btn', onClick: a.onEvents, title: '事件与奖励' }, icon('ui_gift', '事件与奖励')),
    );

    const navItems: Array<[NavKey, string, string]> = [
      ['build', 'nav_build', '建造'], ['hero', 'nav_hero', '英雄'], ['world', 'nav_world', '世界'], ['tech', 'nav_tech', '科技'], ['quest', 'nav_quest', '任务'],
    ];
    const nav = h('nav', { class: 'pk-nav', id: 'pk-nav' });
    for (const [k, ic, label] of navItems) {
      const b = h('button', { type: 'button', 'data-nav': k, onClick: () => a.onNav(k) }, icon(ic, label), h('span', {}, label)) as HTMLButtonElement;
      if (k === 'world') this.worldBtn = b;
      nav.append(b);
    }

    this.el = h('div', { class: 'pk-layer', id: 'pk-hud' }, top, side, nav);
    // HUD 内的触摸不穿透到地图
    for (const ev of ['pointerdown', 'wheel', 'touchstart']) {
      [top, side, nav].forEach((n) => n.addEventListener(ev, (e) => e.stopPropagation()));
    }

    this.refreshAll();
    this.unsub.push(
      gm.bus.on('resource.changed', ({ type }) => this.refreshRes(type as ResourceType)),
      gm.bus.on('player.changed', () => this.refreshPlayer()),
      gm.bus.on('building.upgraded', () => this.refreshPlayer()),
      gm.bus.on('state.loaded', () => this.refreshAll()),
      gm.bus.on('economy.tick', () => this.refreshSlow()),
      gm.bus.on('resident.changed', () => this.refreshSlow()),
    );
  }

  /** 世界地图中把「世界」按钮切换为「主城」 */
  setInWorld(inWorld: boolean) {
    this.worldBtn.replaceChildren(icon(inWorld ? 'nav_city' : 'nav_world', ''), h('span', {}, inWorld ? '主城' : '世界'));
    this.worldBtn.classList.toggle('active', inWorld);
  }

  refreshAll() {
    this.refreshPlayer();
    for (const t of this.resEls.keys()) this.refreshRes(t);
    this.refreshSlow();
  }

  /** 空闲居民数、建造队列、仓库满载提示 */
  private refreshSlow() {
    const s = this.gm.state;
    if (!s || !this.gm.buildings) return;
    const idle = s.residents.filter((r) => r.status === 'idle' || r.status === 'sick').length;
    this.idleBadge.textContent = String(idle);
    this.idleBadge.classList.toggle('pk-hidden', idle === 0);
    this.queueText.textContent = `${this.gm.buildings.busyCount}/${this.gm.buildings.builderSlots}`;
    for (const t of this.resEls.keys()) this.resEls.get(t)!.parentElement!.classList.toggle('full', this.gm.resources.isFull(t));
  }

  private refreshPlayer() {
    const s = this.gm.state;
    if (!s) return;
    this.nameEl.textContent = s.player.name;
    this.levelEl.textContent = String(s.player.level);
    this.townEl.textContent = `城镇 Lv.${this.gm.townLevel}`;
  }

  private refreshRes(t: ResourceType) {
    const s = this.gm.state;
    const el = this.resEls.get(t);
    if (!s || !el) return;
    el.textContent = formatNum(Math.floor(s.resources[t] + 1e-6));
  }

  destroy() { this.unsub.forEach((f) => f()); this.el.remove(); }
}
