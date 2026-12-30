import * as THREE from 'three';
import { HALF_GRID } from '../sim/config';
import type { Building } from '../sim/types';
import { PAL, mat, addBox, addCyl, addDodeca } from './prims';

/** World-space point on a building's footprint edge facing the road tile its connector joins. */
export function doorPointWorld(b: Building): { x: number; z: number } | null {
  if (!b.roadLink) return null;
  const cx = b.roadLink.x + 0.5;
  const cz = b.roadLink.z + 0.5;
  const bx = Math.min(Math.max(cx, b.gx), b.gx + b.w);
  const bz = Math.min(Math.max(cz, b.gz), b.gz + b.d);
  return { x: bx - HALF_GRID, z: bz - HALF_GRID };
}

export interface ConnectorBuild {
  group: THREE.Group;
  count: number;
}

/**
 * Dirt connector paths from every road-linked building's edge to the road tile it joins.
 * They are what villagers walk on between home, work, school and the park, and where carts load goods.
 */
export function buildConnectorLayer(buildings: Building[]): ConnectorBuild {
  const group = new THREE.Group();
  const verge = mat('#8c6c47', { roughness: 1 });
  const dirt = mat('#b3915f', { roughness: 1 });
  const dirtLight = mat('#c29f6b', { roughness: 1 });
  const stone = mat(PAL.stoneLight);
  const stoneWarm = mat(PAL.stoneWarm);
  let count = 0;
  for (const b of buildings) {
    const door = doorPointWorld(b);
    if (!door || !b.roadLink) continue;
    const rx = b.roadLink.x + 0.5 - HALF_GRID;
    const rz = b.roadLink.z + 0.5 - HALF_GRID;
    const dx = rx - door.x;
    const dz = rz - door.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) continue;
    const yaw = Math.atan2(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    // start slightly inside the building edge, end inside the road tile so there is never a gap
    const start = -0.1;
    const end = len + 0.08;
    const mid = (start + end) / 2;
    const span = end - start;
    const mx = door.x + ux * mid;
    const mz = door.z + uz * mid;
    addBox(group, 0.44, 0.04, span, verge, mx, 0.024, mz, yaw, { cast: false });
    addBox(group, 0.36, 0.046, span, dirt, mx, 0.029, mz, yaw, { cast: false });
    addBox(group, 0.16, 0.048, span * 0.86, dirtLight, mx, 0.031, mz, yaw, { cast: false });
    // stepping stones + small threshold stone at the doorway
    const n = Math.max(2, Math.round(len / 0.34));
    for (let i = 0; i < n; i++) {
      const t = start + ((i + 0.5) / n) * span;
      addCyl(group, 0.085, 0.095, 0.016, i % 2 === 0 ? stone : stoneWarm, door.x + ux * t, 0.058, door.z + uz * t, 7, 0, 0, { cast: false });
    }
    addBox(group, 0.5, 0.05, 0.09, stoneWarm, door.x + ux * 0.02, 0.03, door.z + uz * 0.02, yaw, { cast: false });
    // a couple of pebbles on the sides
    addDodeca(group, 0.045, verge, door.x + ux * (len * 0.45) - uz * 0.24, 0.045, door.z + uz * (len * 0.45) + ux * 0.24, 1.2, 0.7, 1, yaw, { cast: false });
    addDodeca(group, 0.035, stoneWarm, door.x + ux * (len * 0.72) + uz * 0.24, 0.04, door.z + uz * (len * 0.72) - ux * 0.24, 1.2, 0.7, 1, yaw, { cast: false });
    count++;
  }
  return { group, count };
}
