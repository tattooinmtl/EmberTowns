import * as THREE from 'three';
import { HALF_GRID } from '../sim/config';
import type { Building } from '../sim/types';
import { PAL, mat, addBox, addDodeca } from './prims';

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
 * Dirt driveways from every road-linked building's opening to the road tile it joins:
 * a packed-earth track with a worn centre, two wheel ruts, soil shoulders and a dirt apron
 * that breaks the building's soil base edge, so a connected road visibly opens into the building.
 */
export function buildConnectorLayer(buildings: Building[]): ConnectorBuild {
  const group = new THREE.Group();
  const shoulder = mat('#8a6845', { roughness: 1 });
  const dirt = mat('#a9855a', { roughness: 1 });
  const worn = mat('#bd9c6c', { roughness: 1 });
  const rut = mat('#87673f', { roughness: 1 });
  const soil = mat(PAL.soil, { roughness: 1 });
  const soilLight = mat(PAL.soilLight, { roughness: 1 });
  const apronSide = mat('#7a5a3a', { roughness: 1 });
  const pebble = mat(PAL.stoneWarm);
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
    // lateral unit vector (the driveway's local +x in world space)
    const lx = Math.cos(yaw);
    const lz = -Math.sin(yaw);
    // run from under the building's soil base edge right into the road tile centre so there is never a gap
    const start = -0.2;
    const end = len + 0.14;
    const mid = (start + end) / 2;
    const span = end - start;
    const mx = door.x + ux * mid;
    const mz = door.z + uz * mid;
    // driveway cross-section: earth shoulder, packed dirt, worn centre strip and two wheel ruts
    addBox(group, 0.8, 0.036, span, shoulder, mx, 0.022, mz, yaw, { cast: false });
    addBox(group, 0.66, 0.042, span, dirt, mx, 0.026, mz, yaw, { cast: false });
    addBox(group, 0.36, 0.044, span, worn, mx, 0.029, mz, yaw, { cast: false });
    for (const s of [-1, 1]) {
      addBox(group, 0.075, 0.046, span, rut, mx + lx * s * 0.19, 0.03, mz + lz * s * 0.19, yaw, { cast: false });
    }
    // stepped earth ramp apron that breaks the building's soil base edge so the driveway opens into it
    const edgeLen = Math.abs(ux) > Math.abs(uz) ? b.d : b.w;
    const apronW = Math.min(0.95, edgeLen * 0.56);
    const ax = door.x + ux * 0.04;
    const az = door.z + uz * 0.04;
    addBox(group, apronW + 0.1, 0.07, 0.5, apronSide, ax, 0.035, az, yaw, { cast: false });
    addBox(group, apronW, 0.085, 0.38, dirt, ax + ux * 0.03, 0.1125, az + uz * 0.03, yaw, { cast: false });
    addBox(group, Math.max(0.3, apronW * 0.42), 0.014, 0.32, worn, ax + ux * 0.05, 0.157, az + uz * 0.05, yaw, { cast: false });
    // loose soil spilling over the shoulders and a few pebbles
    for (let i = 0; i < 4; i++) {
      const t = start + 0.3 + ((i + 0.5) / 4) * Math.max(0.1, span - 0.5);
      const s = i % 2 === 0 ? 1 : -1;
      const off = s * (0.38 + (i % 3) * 0.03);
      const px = door.x + ux * t + lx * off;
      const pz = door.z + uz * t + lz * off;
      if (i === 3) {
        addDodeca(group, 0.05, pebble, px, 0.045, pz, 1.2, 0.65, 1, yaw, { cast: false });
      } else {
        addBox(group, 0.2 + (i % 2) * 0.08, 0.024, 0.16 + (i % 3) * 0.03, i % 2 === 0 ? soil : soilLight, px, 0.02, pz, yaw + (i - 1.5) * 0.35, { cast: false });
      }
    }
    count++;
  }
  return { group, count };
}
