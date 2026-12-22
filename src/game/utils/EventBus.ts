/**
 * 全局类型安全事件总线。模块之间只通过事件通信，禁止直接改对方内部状态。
 * 不依赖 Phaser，逻辑层可在 Node 中测试。
 */
export interface GameEvents {
  'game.ready': void;
  'state.loaded': { reason: 'new' | 'continue' | 'import' };
  'player.changed': { name: string; level: number };
  'settings.changed': { key: string; value: unknown };
  'scene.changed': { scene: string };
  'city.select': { instanceId: string | null };
  'city.mode': { active: boolean; kind?: 'move' | 'place'; valid?: boolean; buildingId?: string; flippable?: boolean };
  'resource.changed': { type: string; amount: number; total: number; quiet?: boolean };
  'building.built': { buildingId: string; instanceId: string };
  'building.upgraded': { buildingId: string; instanceId: string; level: number };
  'building.upgrade_started': { buildingId: string; instanceId: string; level: number };
  'building.removed': { buildingId: string; instanceId: string };
  'resident.changed': { residentId: string | null };
  'economy.tick': { at: number };
  'offline.summary': import('@/game/managers/TimeManager').AdvanceResult;
  'hero.level_up': { heroId: string; level: number };
  'hero.changed': { heroId: string | null };
  'tech.changed': { techId: string };
  'tech.completed': { techId: string; level: number };
  'military.changed': Record<string, never>;
  'military.trained': { type: string; count: number };
  'battle.completed': { levelId: string; victory: boolean; kills?: number };
  'item.crafted': { itemId: string };
  'world.changed': Record<string, never>;
  'world.region': { region: string };
  'world.gathered': { node: string; amounts: Partial<Record<string, number>> };
  'world.battle': { node: string; kind: string; victory: boolean; kills: number };
  'world.explored': { node: string };
  'world.returned': { reportId: string };
  'quest.changed': Record<string, never>;
  'quest.completed': { questId: string };
  'save.completed': { at: number };
  'save.failed': { error: string };
  'app.pause': void;
  'app.resume': void;
}

type Handler<T> = (payload: T) => void;

export class EventBus<E extends object = GameEvents> {
  private handlers = new Map<keyof E, Set<Handler<any>>>();

  on<K extends keyof E>(event: K, fn: Handler<E[K]>): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(fn);
    return () => this.off(event, fn);
  }

  once<K extends keyof E>(event: K, fn: Handler<E[K]>): () => void {
    const off = this.on(event, (p) => { off(); fn(p); });
    return off;
  }

  off<K extends keyof E>(event: K, fn: Handler<E[K]>): void {
    this.handlers.get(event)?.delete(fn);
  }

  emit<K extends keyof E>(event: K, ...payload: E[K] extends void ? [] : [E[K]]): void {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(payload[0] as E[K]); }
      catch (err) { console.error(`[EventBus] handler for "${String(event)}" failed`, err); }
    }
  }

  clear(): void { this.handlers.clear(); }
}

export const eventBus = new EventBus<GameEvents>();
