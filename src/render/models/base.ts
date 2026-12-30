import type * as THREE from 'three';
import type { Building } from '../../sim/types';

export interface ModelHandle {
  group: THREE.Group;
  update(dt: number, b: Building | null, simTime: number): void;
  dispose?: () => void;
  /** Small set of live values used by the automated animation checks. */
  probe?: () => Record<string, number | string | boolean>;
}

export type ModelUpdater = (dt: number, t: number, b: Building | null) => void;

export function activeOf(b: Building | null): number {
  return b ? (b.active ? 1 : 0) : 1;
}

export function handle(group: THREE.Group, updaters: ModelUpdater[], disposers: Array<() => void> = [], probe?: () => Record<string, number | string | boolean>): ModelHandle {
  return {
    group,
    update(dt, b, simTime) {
      for (const u of updaters) u(dt, simTime, b);
    },
    dispose: disposers.length ? () => { for (const d of disposers) d(); } : undefined,
    probe,
  };
}
