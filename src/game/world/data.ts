import data from '@/data/world.json';
import type { Cost } from '@/game/config/buildingData';
import type { ResourceType } from '@/game/config/GameState';

export type NodeKind = 'resource' | 'monster' | 'rebel' | 'elite' | 'boss' | 'ruins';
export interface WorldNodeDef {
  id: string; name: string; kind: NodeKind; region: string; x: number; y: number;
  resource?: ResourceType; amount?: number; work_sec?: number; respawn_min?: number | null;
  power?: number; reward?: Cost; drop?: string | null; desc?: string; heal_wounded?: boolean;
}
export interface RegionDef { id: string; name: string; unlock: string | null; x: number; y: number; rx: number; ry: number; color: string }

export const WORLD = data as unknown as {
  home: { x: number; y: number };
  regions: RegionDef[];
  nodes: WorldNodeDef[];
  march: { px_per_sec: number; base_speed: number; max_marches: number; max_marches_castle5: number; carry: Record<string, number> };
  kind_names: Record<NodeKind, string>;
};
export const NODE_BY_ID: Record<string, WorldNodeDef> = Object.fromEntries(WORLD.nodes.map((n) => [n.id, n]));
export const REGION_BY_ID: Record<string, RegionDef> = Object.fromEntries(WORLD.regions.map((r) => [r.id, r]));
export const isFight = (k: NodeKind) => k === 'monster' || k === 'rebel' || k === 'elite' || k === 'boss';
