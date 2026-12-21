import type { GameState, Resident } from '@/game/config/GameState';
import type { EventBus, GameEvents } from '@/game/utils/EventBus';
import { autoAssign, healSlots, jobSlots, populationCap, workersOf, ECON } from '@/game/systems/EconomySystem';
import { getBuildingDef } from '@/game/config/buildingData';

export const PROFESSION_NAME: Record<Resident['profession'], string> = { farmer: '农民', worker: '工人', blacksmith: '铁匠', doctor: '医生', cook: '厨师', soldier: '士兵' };
export const STATUS_NAME: Record<Resident['status'], string> = { idle: '空闲', working: '工作中', resting: '休息中', sick: '生病', healing: '治疗中' };

export class PopulationError extends Error {}

/**
 * 居民管理：分配、调岗、休息、治疗。
 */
export class PopulationManager {
  constructor(private state: GameState, private bus: EventBus<GameEvents>, private onChange: () => void) {}

  get residents() { return this.state.residents; }
  get(id: string) { return this.state.residents.find((r) => r.id === id); }
  get capacity() { return populationCap(this.state); }
  get idle() { return this.state.residents.filter((r) => r.status === 'idle'); }

  freeSlots(instanceId: string) {
    const b = this.state.buildings.find((x) => x.instanceId === instanceId);
    return b ? jobSlots(b) - workersOf(this.state, instanceId).length : 0;
  }

  /** 分配 / 调岗到某建筑 */
  assign(residentId: string, instanceId: string) {
    const r = this.get(residentId);
    const b = this.state.buildings.find((x) => x.instanceId === instanceId);
    if (!r || !b) throw new PopulationError('居民或建筑不存在');
    if (r.workplace === instanceId) return;
    if (r.status === 'sick' || r.status === 'healing') throw new PopulationError(`${r.name}正在生病，需要先治疗`);
    if (r.health < ECON.health.sick_below) throw new PopulationError(`${r.name}身体太虚弱，请先休息`);
    if (this.freeSlots(instanceId) <= 0) throw new PopulationError(`${getBuildingDef(b.buildingId).building_name}没有空余岗位`);
    r.workplace = instanceId;
    r.status = 'working';
    this.changed(r);
  }

  unassign(residentId: string) {
    const r = this.get(residentId);
    if (!r) return;
    r.workplace = null;
    if (r.status === 'working') r.status = 'idle';
    this.changed(r);
  }

  rest(residentId: string) {
    const r = this.get(residentId);
    if (!r) return;
    if (r.status === 'sick' || r.status === 'healing') throw new PopulationError(`${r.name}生病了，需要治疗而不是休息`);
    r.workplace = null;
    r.status = 'resting';
    this.changed(r);
  }

  heal(residentId: string) {
    const r = this.get(residentId);
    if (!r) return;
    const slots = healSlots(this.state);
    if (slots === 0) throw new PopulationError('需要先建造医务室（城镇 2 级解锁）');
    const used = this.state.residents.filter((x) => x.status === 'healing').length;
    if (used >= slots) throw new PopulationError(`医务室床位已满（${used}/${slots}）`);
    r.workplace = null;
    r.status = 'healing';
    this.changed(r);
  }

  autoAssignIdle(): number {
    const n = autoAssign(this.state);
    if (n) { this.onChange(); this.bus.emit('resident.changed', { residentId: null }); }
    return n;
  }

  private changed(r: Resident) {
    this.onChange();
    this.bus.emit('resident.changed', { residentId: r.id });
  }
}
