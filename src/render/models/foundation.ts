import * as THREE from 'three';
import {
  PAL, mat, addBox, addCyl, addCone, addIco, addDodeca, addGable, addBeamFrame, addSoilBase, rng, hash2, BASE, torusGeo,
} from '../prims';
import { ROAD_N, ROAD_E, ROAD_S, ROAD_W, roadKind } from '../roadShape';
import type { ResourceNode } from '../../sim/types';
import { handle, type ModelHandle, type ModelUpdater } from './base';

// ---------------------------------------------------------------- paved road (shares junction masks with dirt roads)

export function createPavedRoad(seed: number, mask: number = ROAD_N | ROAD_S): ModelHandle {
  const g = new THREE.Group();
  const r = rng((seed + 29) * 7919);
  const m = mask & 15;
  const kind = roadKind(m);
  const hasN = (m & ROAD_N) !== 0;
  const hasE = (m & ROAD_E) !== 0;
  const hasS = (m & ROAD_S) !== 0;
  const hasW = (m & ROAD_W) !== 0;
  const slabMats = [mat('#c3bbaa', { roughness: 0.95 }), mat('#b4ab99', { roughness: 0.95 }), mat('#cec6b4', { roughness: 0.95 }), mat('#bdb4a1', { roughness: 0.95 })];
  const gutterMat = mat('#7d786c', { roughness: 1 });
  const kerbMat = mat('#9d968a', { roughness: 0.95 });

  // base bed + mortar surface reaching the tile edge so adjoining tiles read as one paved street
  addBox(g, 0.995, 0.05, 0.995, mat('#8b8579', { roughness: 1 }), 0, 0.025, 0, 0, { cast: false });
  addBox(g, 0.998, 0.022, 0.998, mat('#6f6a60', { roughness: 1 }), 0, 0.05, 0, 0, { cast: false });

  const arms: Array<[number, number]> = [];
  if (hasN) arms.push([0, -1]);
  if (hasE) arms.push([1, 0]);
  if (hasS) arms.push([0, 1]);
  if (hasW) arms.push([-1, 0]);

  // worn stone slabs laid in a 2x2 grid, tinted slightly differently
  for (let i = 0; i < 4; i++) {
    const sx = i % 2 === 0 ? -1 : 1;
    const sz = i < 2 ? -1 : 1;
    addBox(g, 0.43, 0.016, 0.43, slabMats[Math.floor(r() * slabMats.length)], sx * 0.235, 0.066, sz * 0.235, 0, { cast: false });
    addBox(g, 0.19, 0.014, 0.19, slabMats[(i + 2) % slabMats.length], sx * 0.24 + (r() - 0.5) * 0.05, 0.07, sz * 0.24 + (r() - 0.5) * 0.05, r() * 0.2, { cast: false });
  }
  // hub disc + centre gutter towards each connected arm
  if (arms.length > 0) {
    const hubR = arms.length === 4 ? 0.26 : arms.length === 3 ? 0.24 : arms.length === 2 ? 0.23 : 0.22;
    addCyl(g, hubR, hubR, 0.02, mat('#aaa291', { roughness: 0.95 }), 0, 0.078, 0, 16, 0, 0, { cast: false });
    addCyl(g, hubR * 0.4, hubR * 0.4, 0.018, gutterMat, 0, 0.084, 0, 10, 0, 0, { cast: false });
    for (const [dx, dz] of arms) {
      const horizontal = dz === 0;
      const a0 = hubR - 0.04;
      const len = 0.5 - a0;
      const mid = (0.5 + a0) / 2;
      addBox(g, horizontal ? len : 0.07, 0.016, horizontal ? 0.07 : len, gutterMat, dx * mid, 0.08, dz * mid, 0, { cast: false });
    }
  }
  // kerb stones along sides that face open ground (the paved counterpart of the dirt road's earth berm)
  const sides: Array<[boolean, number, number]> = [
    [hasN, 0, -1], [hasE, 1, 0], [hasS, 0, 1], [hasW, -1, 0],
  ];
  for (const [connected, sx, sz] of sides) {
    if (connected) continue;
    const alongX = sz !== 0;
    for (let k = -1; k <= 1; k++) {
      const len = 0.24;
      const off = k * 0.27;
      addBox(
        g, alongX ? len : 0.085, 0.05, alongX ? 0.085 : len, kerbMat,
        alongX ? off : sx * 0.44, 0.075, alongX ? sz * 0.44 : off, 0, { cast: false },
      );
    }
  }
  // a few moss tufts / straw wisps in the joints
  for (let i = 0; i < 3; i++) {
    const a = r() * Math.PI * 2;
    addBox(g, 0.07, 0.02, 0.05, mat(PAL.moss, { roughness: 1 }), Math.cos(a) * 0.42, 0.062, Math.sin(a) * 0.42, a, { cast: false });
  }
  return handle(g, [], [], () => ({ roadKind: kind, roadMask: m, roadArms: arms.length }));
}

// ---------------------------------------------------------------- extraction camps

function addCampBase(g: THREE.Group, seed: number, size = 1.92): void {
  addSoilBase(g, size, size, seed);
}

function addFire(g: THREE.Group, phase: number, x: number, z: number): { flame: THREE.Mesh; emberMat: THREE.MeshStandardMaterial } {
  addCyl(g, 0.16, 0.19, 0.03, mat(PAL.stoneDark), x, 0.155, z, 8, 0, 0, { cast: false });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    addDodeca(g, 0.045, mat(PAL.coal), x + Math.cos(a) * 0.1, 0.17, z + Math.sin(a) * 0.1, 1, 0.7, 1, a, { cast: false });
  }
  const emberMat = mat(PAL.flame, { unique: true, emissive: PAL.flame, emissiveIntensity: 1.4, roughness: 0.6 });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.26, 6), emberMat);
  flame.position.set(x, 0.3, z);
  g.add(flame);
  addCyl(g, 0.05, 0.06, 0.1, mat(PAL.flameCore, { emissive: PAL.flameCore, emissiveIntensity: 1.6 }), x, 0.25, z, 6, 0, 0, { cast: false });
  return { flame, emberMat };
}

export function createLumberCamp(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 41) * 6.28;
  addCampBase(g, seed);
  // open timber shelter: four posts + mono-pitch plank roof
  const postMat = mat(PAL.woodDark);
  for (const [px, pz, h] of [[-0.72, -0.6, 1.02], [0.05, -0.6, 1.02], [-0.72, 0.1, 0.82], [0.05, 0.1, 0.82]] as Array<[number, number, number]>) {
    addBox(g, 0.075, h, 0.075, postMat, px, BASE + h / 2, pz);
  }
  const roof = new THREE.Group();
  roof.position.set(-0.34, 1.13, -0.26);
  roof.rotation.z = -0.2;
  roof.rotation.x = 0.06;
  addBox(roof, 1.12, 0.07, 1.0, mat(PAL.plank), 0, 0, 0);
  for (let i = 0; i < 4; i++) addBox(roof, 1.14, 0.025, 0.12, mat(i % 2 ? PAL.woodLight : PAL.wood), 0, 0.05, -0.36 + i * 0.24, 0, { cast: false });
  g.add(roof);

  // saw horse + log being cut: the saw slides back and forth
  addBox(g, 0.56, 0.05, 0.16, mat(PAL.woodLight), -0.34, 0.5, 0.24);
  for (const sx of [-0.2, 0.2]) {
    addBox(g, 0.06, 0.34, 0.06, postMat, -0.34 + sx, 0.32, 0.24 + 0.06);
    addBox(g, 0.06, 0.34, 0.06, postMat, -0.34 + sx, 0.32, 0.24 - 0.06);
  }
  addCyl(g, 0.085, 0.095, 0.72, mat(PAL.wood), -0.34, 0.585, 0.24, 8, 0, Math.PI / 2);
  for (const sx of [-0.36, 0.36]) addCyl(g, 0.088, 0.088, 0.03, mat(PAL.thatch), -0.34 + sx, 0.585, 0.24, 8, 0, Math.PI / 2, { cast: false });
  const saw = new THREE.Group();
  saw.position.set(-0.34, 0.64, 0.24);
  addBox(saw, 0.035, 0.14, 0.5, mat(PAL.silver, { metalness: 0.5, roughness: 0.4 }), 0, 0.05, 0);
  addBox(saw, 0.06, 0.16, 0.1, mat(PAL.woodDark), 0, 0.13, 0.28);
  addBox(saw, 0.06, 0.16, 0.1, mat(PAL.woodDark), 0, 0.13, -0.28);
  g.add(saw);

  // stacked logs waiting to be sawn
  let k = 0;
  for (const [lx, ly, lz] of [[0.45, 0.245, -0.55], [0.45, 0.245, -0.28], [0.45, 0.245, -0.01], [0.58, 0.425, -0.5], [0.58, 0.425, -0.23], [0.48, 0.6, -0.36]] as Array<[number, number, number]>) {
    addCyl(g, 0.085, 0.09, 0.62, mat(k % 2 ? PAL.wood : PAL.woodLight), lx, ly, lz, 8, Math.PI / 2, 0);
    addCyl(g, 0.065, 0.065, 0.02, mat('#d9c393'), lx, ly, lz - 0.315, 8, Math.PI / 2, 0, { cast: false });
    k++;
  }
  // chopping block with axe
  addCyl(g, 0.14, 0.16, 0.24, mat(PAL.wood), 0.5, 0.26, 0.52, 9);
  addBox(g, 0.035, 0.3, 0.035, mat(PAL.woodLight), 0.56, 0.48, 0.54, 0, { cast: false }).rotation.z = -0.5;
  addBox(g, 0.13, 0.09, 0.03, mat(PAL.iron, { metalness: 0.4, roughness: 0.5 }), 0.45, 0.57, 0.54, 0, { cast: false }).rotation.z = -0.5;
  // wood chips around the saw horse
  const r = rng((seed + 7) * 331);
  for (let i = 0; i < 6; i++) addBox(g, 0.05, 0.018, 0.03, mat(PAL.thatch), -0.34 + (r() - 0.5) * 0.5, 0.16, 0.24 + 0.14 + r() * 0.14, r() * 3, { cast: false });

  const fire = addFire(g, phase, -0.55, 0.62);
  const up: ModelUpdater[] = [
    (dt, t) => {
      saw.position.x = -0.34 + Math.sin(t * 4.2 + phase) * 0.17;
      saw.position.z = 0.24 + Math.sin(t * 4.2 + phase) * 0.02;
      const f = 0.86 + 0.22 * Math.sin(t * 9.1 + phase) + 0.1 * Math.sin(t * 15.7 + phase);
      fire.flame.scale.set(0.9 + 0.1 * Math.sin(t * 11 + phase), f, 0.9);
      fire.flame.rotation.y = t * 2.2;
      fire.emberMat.emissiveIntensity = 1.2 + 0.35 * Math.sin(t * 8.3 + phase);
    },
  ];
  return handle(g, up, [], () => ({ sawX: saw.position.x, flameY: fire.flame.scale.y }));
}

export function createStonecutterCamp(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 53) * 6.28;
  addCampBase(g, seed);
  // rock face in the back corner
  addDodeca(g, 0.46, mat(PAL.stone), -0.46, 0.44, -0.46, 1.1, 0.95, 1, 0.5);
  addDodeca(g, 0.32, mat(PAL.stoneLight), -0.08, 0.36, -0.62, 1, 0.9, 1.05, 1.4);
  addDodeca(g, 0.26, mat(PAL.stoneWarm), -0.62, 0.3, -0.05, 1.1, 0.8, 0.9, 2.2);
  addDodeca(g, 0.2, mat(PAL.stoneDark), -0.2, 0.26, -0.2, 1.2, 0.7, 1, 0.9);
  // timber hoist frame with a pulley wheel
  for (const sx of [-1, 1]) addBox(g, 0.075, 1.05, 0.075, mat(PAL.woodDark), 0.5 + sx * 0.3, BASE + 0.52, -0.58);
  addBox(g, 0.84, 0.08, 0.09, mat(PAL.wood), 0.5, 1.2, -0.58);
  addBox(g, 0.09, 0.08, 0.46, mat(PAL.wood), 0.5, 1.17, -0.4);
  const pulley = new THREE.Group();
  pulley.position.set(0.5, 1.06, -0.3);
  addCyl(pulley, 0.1, 0.1, 0.05, mat(PAL.woodLight), 0, 0, 0, 10, 0, Math.PI / 2);
  addCyl(pulley, 0.03, 0.03, 0.08, mat(PAL.iron), 0, 0, 0, 6, 0, Math.PI / 2);
  g.add(pulley);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 5), mat(PAL.thatchDark));
  rope.castShadow = false;
  g.add(rope);
  // block of quarried stone swinging on the rope
  const block = new THREE.Group();
  addBox(block, 0.3, 0.24, 0.3, mat(PAL.stoneLight), 0, 0, 0);
  addBox(block, 0.32, 0.04, 0.32, mat(PAL.stoneDark), 0, 0.12, 0, 0, { cast: false });
  g.add(block);

  // stonecutter with swinging pick
  addBox(g, 0.16, 0.34, 0.12, mat(PAL.blue), 0.05, 0.36, 0.42);
  addIco(g, 0.085, mat(PAL.cream), 0.05, 0.6, 0.42, 1, 1, 1, 1, 0, { cast: false });
  const pick = new THREE.Group();
  pick.position.set(0.05, 0.5, 0.32);
  addBox(pick, 0.035, 0.42, 0.035, mat(PAL.woodLight), 0, 0.16, 0);
  addBox(pick, 0.34, 0.06, 0.05, mat(PAL.iron, { metalness: 0.4, roughness: 0.5 }), 0, 0.36, 0);
  g.add(pick);

  // cut blocks stacked ready to cart away
  let i = 0;
  for (const [bx, bz] of [[0.52, 0.4], [0.52, 0.12], [0.24, 0.4]]) {
    addBox(g, 0.24, 0.16, 0.22, mat(i % 2 ? PAL.stoneLight : PAL.stoneWarm), bx, 0.22, bz);
    addBox(g, 0.2, 0.14, 0.2, mat(i % 2 ? PAL.stoneWarm : PAL.stoneLight), bx + 0.01, 0.37, bz + 0.01);
    i++;
  }
  const chips = new THREE.Group();
  for (let c = 0; c < 7; c++) {
    const a = (c / 7) * Math.PI * 2;
    addDodeca(chips, 0.03, mat(PAL.stone), -0.28 + Math.cos(a) * 0.22, 0.16, -0.28 + Math.sin(a) * 0.22, 1, 0.6, 1, a, { cast: false });
  }
  g.add(chips);

  const up: ModelUpdater[] = [
    (dt, t) => {
      const sw = Math.sin(t * 2.6 + phase);
      pick.rotation.x = -0.35 + sw * 0.55;
      pulley.rotation.x = t * 1.6;
      const lift = 0.72 + (0.5 + 0.5 * Math.sin(t * 0.9 + phase)) * 0.22;
      block.position.set(0.5, lift, -0.3);
      block.rotation.y = Math.sin(t * 0.7 + phase) * 0.25;
      const top = 1.0;
      const len = Math.max(0.06, top - (lift + 0.12));
      rope.position.set(0.5, top - len / 2, -0.3);
      rope.scale.y = len;
    },
  ];
  return handle(g, up, [], () => ({ pickAngle: pick.rotation.x, pulleyAngle: pulley.rotation.x }));
}

export function createForesterCamp(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 61) * 6.28;
  addCampBase(g, seed);
  // small plank hut with a green roof
  addBox(g, 0.86, 0.16, 0.7, mat(PAL.stone), -0.42, BASE + 0.08, -0.5);
  addBox(g, 0.8, 0.52, 0.64, mat(PAL.plank), -0.42, BASE + 0.42, -0.5);
  for (let i = 0; i < 4; i++) addBox(g, 0.82, 0.03, 0.64, mat(PAL.woodDark), -0.42, BASE + 0.2 + i * 0.12, -0.5, 0, { cast: false });
  addGable(g, 0.94, 0.36, 0.82, mat(PAL.roofGreen), -0.42, BASE + 0.68, -0.5, 'x');
  addBox(g, 0.22, 0.34, 0.05, mat(PAL.woodDark), -0.42, BASE + 0.3, -0.17);
  addBox(g, 0.34, 0.36, 0.05, mat(PAL.windowOn, { emissive: PAL.windowOn, emissiveIntensity: 0.5 }), -0.12, BASE + 0.46, -0.5, 0, { cast: false }).rotation.y = Math.PI / 2;
  // chimney puff
  addBox(g, 0.12, 0.42, 0.12, mat(PAL.stoneWarm), -0.72, BASE + 0.95, -0.68);

  // sapling nursery rows (sway)
  const saplings: THREE.Group[] = [];
  const rows: Array<[number, number]> = [[0.32, -0.5], [0.62, -0.5], [0.32, -0.12], [0.62, -0.12], [0.32, 0.26], [0.62, 0.26], [0.05, 0.02], [0.05, 0.42]];
  for (let i = 0; i < rows.length; i++) {
    const s = new THREE.Group();
    s.position.set(rows[i][0], 0.15, rows[i][1]);
    addCyl(s, 0.018, 0.024, 0.28 + (i % 2) * 0.06, mat(PAL.wood), 0, 0.14 + (i % 2) * 0.03, 0, 5);
    addCone(s, 0.1, 0.24, mat(i % 2 ? PAL.leaf : PAL.leafLight), 0, 0.38 + (i % 2) * 0.05, 0, 6);
    addBox(s, 0.26, 0.025, 0.22, mat(PAL.mud), 0, 0.012, 0, 0, { cast: false });
    g.add(s);
    saplings.push(s);
  }
  // watering can + stack of pots
  const can = new THREE.Group();
  can.position.set(-0.3, 0.36, 0.42);
  addCyl(can, 0.09, 0.1, 0.2, mat(PAL.teal, { metalness: 0.2, roughness: 0.6 }), 0, 0, 0, 8);
  addCyl(can, 0.022, 0.03, 0.26, mat(PAL.teal), 0.16, 0.03, 0, 6, 0, -0.8);
  addBox(can, 0.04, 0.12, 0.12, mat(PAL.teal), -0.1, 0.04, 0, 0, { cast: false });
  g.add(can);
  for (let i = 0; i < 3; i++) addCyl(g, 0.07, 0.055, 0.13, mat(PAL.roofOrange), 0.02 - i * 0.14, 0.21, 0.62, 7);
  // bundle of saplings leaning on the hut
  for (let i = 0; i < 4; i++) addCyl(g, 0.012, 0.016, 0.62, mat(PAL.woodLight), -0.12 + i * 0.03, 0.42, -0.05, 5, 0.18, 0.12, { cast: false });

  const up: ModelUpdater[] = [
    (dt, t) => {
      for (let i = 0; i < saplings.length; i++) {
        saplings[i].rotation.z = Math.sin(t * 1.6 + phase + i * 0.7) * 0.08;
      }
      can.rotation.z = -0.25 + Math.sin(t * 1.3 + phase) * 0.3;
    },
  ];
  return handle(g, up, [], () => ({ saplingTilt: saplings[0].rotation.z, canTilt: can.rotation.z }));
}

export function createGatheringHut(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 67) * 6.28;
  addCampBase(g, seed);
  // round thatched hut
  addCyl(g, 0.48, 0.52, 0.2, mat(PAL.stoneWarm), -0.34, BASE + 0.1, -0.34, 10);
  addCyl(g, 0.44, 0.47, 0.5, mat(PAL.plasterWarm), -0.34, BASE + 0.45, -0.34, 10);
  addCone(g, 0.62, 0.5, mat(PAL.thatch), -0.34, BASE + 0.95, -0.34, 10);
  addCone(g, 0.66, 0.16, mat(PAL.thatchDark), -0.34, BASE + 0.76, -0.34, 10);
  addBox(g, 0.2, 0.34, 0.06, mat(PAL.woodDark), -0.34, BASE + 0.32, 0.1);
  addBox(g, 0.16, 0.16, 0.05, mat(PAL.windowOn, { emissive: PAL.windowOn, emissiveIntensity: 0.55 }), 0.07, BASE + 0.56, -0.32, 0, { cast: false }).rotation.y = Math.PI / 2;
  addCyl(g, 0.07, 0.08, 0.3, mat(PAL.stone), -0.52, BASE + 0.98, -0.62, 7);

  // berry bushes around the edge with little berries
  const bushes: THREE.Group[] = [];
  const berryMat = mat(PAL.purple);
  const spots: Array<[number, number, number]> = [[0.42, 0.5, 0.19], [0.66, 0.1, 0.15], [0.14, 0.62, 0.16]];
  for (let b = 0; b < spots.length; b++) {
    const bush = new THREE.Group();
    bush.position.set(spots[b][0], 0.15, spots[b][1]);
    const s = spots[b][2];
    addIco(bush, s, mat(b % 2 ? PAL.leaf : PAL.leafLight), 0, s * 0.8, 0, 1.15, 0.85, 1.1, 1, b);
    addIco(bush, s * 0.7, mat(PAL.leafDark), s * 0.7, s * 0.65, s * 0.3, 1.1, 0.85, 1, 1, b + 1);
    const r = rng((seed + b * 13 + 5) * 97);
    for (let k = 0; k < 6; k++) {
      const a = r() * Math.PI * 2;
      const yy = s * (0.7 + r() * 0.8);
      addIco(bush, 0.032, berryMat, Math.cos(a) * s * 0.95, yy, Math.sin(a) * s * 0.85, 1, 1, 1, 0, 0, { cast: false });
    }
    g.add(bush);
    bushes.push(bush);
  }
  // gathering basket on a stump, bobbing as it fills
  addCyl(g, 0.13, 0.15, 0.18, mat(PAL.wood), -0.1, 0.24, 0.38, 8);
  const basket = new THREE.Group();
  basket.position.set(-0.1, 0.38, 0.38);
  addCyl(basket, 0.14, 0.1, 0.14, mat(PAL.thatch), 0, 0.07, 0, 9);
  addCyl(basket, 0.145, 0.145, 0.03, mat(PAL.thatchDark), 0, 0.135, 0, 9, 0, 0, { cast: false });
  addIco(basket, 0.05, berryMat, 0, 0.15, 0, 1, 0.8, 1, 0, 0, { cast: false });
  g.add(basket);

  const up: ModelUpdater[] = [
    (dt, t) => {
      basket.position.y = 0.38 + Math.sin(t * 2.2 + phase) * 0.025;
      basket.rotation.y = Math.sin(t * 0.8 + phase) * 0.2;
      for (let i = 0; i < bushes.length; i++) bushes[i].rotation.z = Math.sin(t * 1.7 + phase + i * 1.3) * 0.05;
    },
  ];
  return handle(g, up, [], () => ({ basketY: basket.position.y, bushSway: bushes[0].rotation.z }));
}

export function createFishingHut(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 71) * 6.28;
  addCampBase(g, seed);
  // stilt hut on the back-left corner
  for (const [sx, sz] of [[-0.78, -0.7], [-0.24, -0.7], [-0.78, -0.2], [-0.24, -0.2]] as Array<[number, number]>) {
    addCyl(g, 0.035, 0.045, 0.32, mat(PAL.woodDark), sx, 0.26, sz, 6);
  }
  addBox(g, 0.72, 0.06, 0.66, mat(PAL.plank), -0.51, 0.44, -0.45);
  addBox(g, 0.62, 0.44, 0.56, mat(PAL.plaster), -0.51, 0.7, -0.45);
  addBeamFrame(g, -0.51, 0.48, 0.93, -0.45, 0.58, { verticals: 2, color: PAL.woodDark });
  addGable(g, 0.74, 0.3, 0.68, mat(PAL.roofTeal), -0.51, 0.93, -0.45, 'z');
  addBox(g, 0.2, 0.32, 0.05, mat(PAL.woodDark), -0.51, 0.66, -0.16);
  addBox(g, 0.16, 0.14, 0.05, mat(PAL.windowOn, { emissive: PAL.windowOn, emissiveIntensity: 0.5 }), -0.28, 0.76, -0.45, 0, { cast: false }).rotation.y = Math.PI / 2;

  // little jetty with a fishing rod: rod tip bobs and the float dips
  addBox(g, 0.42, 0.05, 0.3, mat(PAL.plank), 0.28, 0.2, 0.46);
  for (const [px, pz] of [[0.12, 0.34], [0.46, 0.34], [0.12, 0.6], [0.46, 0.6]] as Array<[number, number]>) {
    addCyl(g, 0.03, 0.035, 0.3, mat(PAL.woodDark), px, 0.14, pz, 6);
  }
  const rod = new THREE.Group();
  rod.position.set(0.3, 0.24, 0.42);
  addCyl(rod, 0.012, 0.018, 0.95, mat(PAL.woodLight), 0, 0.42, 0.24, 5, 0.55);
  g.add(rod);
  const floatGroup = new THREE.Group();
  addCyl(floatGroup, 0.03, 0.04, 0.1, mat(PAL.red), 0, 0, 0, 6);
  addCyl(floatGroup, 0.012, 0.012, 0.07, mat(PAL.white), 0, 0.08, 0, 5, 0, 0, { cast: false });
  g.add(floatGroup);
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 4), mat(PAL.cream));
  line.castShadow = false;
  g.add(line);

  // drying rack with fish
  addBox(g, 0.06, 0.8, 0.06, mat(PAL.woodDark), 0.58, 0.54, -0.5);
  addBox(g, 0.06, 0.8, 0.06, mat(PAL.woodDark), 0.58, 0.54, -0.08);
  addBox(g, 0.05, 0.05, 0.52, mat(PAL.wood), 0.58, 0.9, -0.29);
  const fish = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    addIco(fish, 0.06, mat(i % 2 ? PAL.silver : '#8fb6c4', { metalness: 0.2, roughness: 0.6 }), 0.58, 0.83, -0.45 + i * 0.15, 0.45, 1.4, 0.8, 0, 0, { cast: false });
    addBox(fish, 0.015, 0.02, 0.06, mat(PAL.blue), 0.58, 0.755, -0.45 + i * 0.15, 0, { cast: false });
  }
  g.add(fish);

  // a little water tub with ripples next to the hut
  addCyl(g, 0.2, 0.22, 0.14, mat(PAL.wood), -0.02, 0.22, 0.12, 10);
  const tubWater = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 12), mat(PAL.water, { roughness: 0.25, metalness: 0.1 }));
  tubWater.position.set(-0.02, 0.295, 0.12);
  g.add(tubWater);

  const up: ModelUpdater[] = [
    (dt, t) => {
      const dip = Math.sin(t * 2.4 + phase);
      rod.rotation.x = -0.06 + dip * 0.05;
      floatGroup.position.set(0.72, 0.19 + Math.sin(t * 3.1 + phase) * 0.025, 0.58);
      const tipX = 0.3, tipY = 0.24 + 0.42 + 0.24 * Math.cos(0.55) * 0 + 0.42;
      const fx = floatGroup.position.x;
      const fy = floatGroup.position.y + 0.05;
      const tx = tipX + 0.18;
      const ty = 0.98;
      const len = Math.hypot(fx - tx, fy - ty);
      line.position.set((fx + tx) / 2, (fy + ty) / 2, 0.58);
      line.scale.y = Math.max(0.05, len);
      line.rotation.z = Math.atan2(fx - tx, ty - fy);
      fish.rotation.z = Math.sin(t * 2.6 + phase) * 0.08;
    },
  ];
  return handle(g, up, [], () => ({ rodAngle: rod.rotation.x, floatY: floatGroup.position.y }));
}

// ---------------------------------------------------------------- Manor House monument

export function createManor(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 83) * 6.28;
  const up: ModelUpdater[] = [];
  addSoilBase(g, 2.9, 2.9, seed, 0.16);
  const y0 = 0.16;

  // stone ground floor + jettied timber upper floor
  addBox(g, 2.0, 0.32, 1.5, mat(PAL.stone), -0.1, y0 + 0.16, -0.34);
  addBox(g, 1.96, 0.54, 1.46, mat(PAL.plaster), -0.1, y0 + 0.32 + 0.27, -0.34);
  addBox(g, 2.12, 0.1, 1.6, mat(PAL.woodDark), -0.1, y0 + 0.9, -0.34);
  addBox(g, 2.06, 0.52, 1.54, mat(PAL.plasterWarm), -0.1, y0 + 0.95 + 0.26, -0.34);
  addBeamFrame(g, -0.1, y0 + 0.95, y0 + 1.47, 0.3, 0.78, { verticals: 5, color: PAL.woodDark });
  // steep slate roof with two cross gables
  addGable(g, 2.24, 0.72, 1.72, mat(PAL.roofSlate), -0.1, y0 + 1.47, -0.34, 'x');
  addGable(g, 0.86, 0.44, 0.72, mat(PAL.roofSlate), -0.72, y0 + 1.1, 0.42, 'z');
  addGable(g, 0.86, 0.44, 0.72, mat(PAL.roofSlate), 0.5, y0 + 1.1, 0.42, 'z');
  // windows glowing
  const winMat = mat(PAL.windowOn, { unique: true, emissive: PAL.windowOn, emissiveIntensity: 0.75 });
  for (const wx of [-0.72, -0.2, 0.32, 0.8]) {
    addBox(g, 0.16, 0.24, 0.05, winMat, wx, y0 + 0.62, 0.4, 0, { cast: false });
    addBox(g, 0.14, 0.2, 0.05, winMat, wx, y0 + 1.18, 0.46, 0, { cast: false });
  }
  for (const wz of [-0.72, -0.34, 0.04]) {
    addBox(g, 0.05, 0.22, 0.14, winMat, 0.93, y0 + 0.62, wz, 0, { cast: false });
    addBox(g, 0.05, 0.2, 0.13, winMat, 0.93, y0 + 1.18, wz, 0, { cast: false });
  }
  // arched door + steps
  addBox(g, 0.36, 0.52, 0.08, mat(PAL.woodDark), -0.1, y0 + 0.5, 0.4);
  addCyl(g, 0.18, 0.18, 0.08, mat(PAL.woodDark), -0.1, y0 + 0.76, 0.4, 10, Math.PI / 2);
  addBox(g, 0.62, 0.06, 0.24, mat(PAL.stoneLight), -0.1, 0.19, 0.58);
  addBox(g, 0.48, 0.05, 0.16, mat(PAL.stoneWarm), -0.1, 0.24, 0.52);

  // corner tower with conical roof and pennant
  addCyl(g, 0.34, 0.38, 1.5, mat(PAL.stoneLight), -0.94, y0 + 0.75, -0.86, 10);
  addCyl(g, 0.38, 0.36, 0.12, mat(PAL.stoneDark), -0.94, y0 + 1.52, -0.86, 10);
  addCone(g, 0.44, 0.6, mat(PAL.roofRed), -0.94, y0 + 1.88, -0.86, 10);
  addCyl(g, 0.016, 0.016, 0.45, mat(PAL.iron), -0.94, y0 + 2.34, -0.86, 5, 0, 0, { cast: false });
  // flag
  const flag = new THREE.Group();
  flag.position.set(-0.94, y0 + 2.46, -0.86);
  const fgeo = new THREE.PlaneGeometry(0.42, 0.24, 6, 2);
  const cloth = new THREE.Mesh(fgeo, mat(PAL.roofRed, { side: THREE.DoubleSide }));
  cloth.position.x = 0.21;
  cloth.castShadow = true;
  flag.add(cloth);
  g.add(flag);
  const baseFz = Float32Array.from(Array.from(fgeo.attributes.position.array));

  // chimney + smoke puffs
  addBox(g, 0.22, 0.7, 0.22, mat(PAL.stoneWarm), 0.66, y0 + 1.9, -0.5);
  addBox(g, 0.28, 0.08, 0.28, mat(PAL.stoneDark), 0.66, y0 + 2.26, -0.5);
  const smokeMat = new THREE.MeshStandardMaterial({ color: '#e8e2d6', transparent: true, opacity: 0.55, depthWrite: false, flatShading: true });
  const puffs: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 0), smokeMat.clone());
    g.add(puff);
    puffs.push(puff);
  }

  // weather vane on the roof ridge: spins slowly
  const vane = new THREE.Group();
  vane.position.set(0.25, y0 + 2.28, -0.34);
  addCyl(vane, 0.012, 0.012, 0.34, mat(PAL.iron), 0, 0.1, 0, 5);
  addBox(vane, 0.03, 0.09, 0.28, mat(PAL.gold, { metalness: 0.4, roughness: 0.45 }), 0, 0.26, 0.05);
  addBox(vane, 0.14, 0.07, 0.02, mat(PAL.gold), 0, 0.26, -0.12);
  g.add(vane);

  // lantern posts either side of the door
  const lamps: THREE.MeshStandardMaterial[] = [];
  for (const lx of [-0.62, 0.42]) {
    addBox(g, 0.05, 0.62, 0.05, mat(PAL.woodDark), lx, 0.45, 0.66);
    const lm = mat(PAL.windowOn, { unique: true, emissive: PAL.windowOn, emissiveIntensity: 1.1 });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.15, 0.11), lm);
    lamp.position.set(lx, 0.82, 0.66);
    g.add(lamp);
    lamps.push(lm);
  }
  // garden beds + low stone wall by the front
  for (const [gx, gz, c] of [[0.72, 0.86, PAL.leaf], [1.0, 0.86, PAL.leafLight], [0.72, 1.08, PAL.leafLight], [1.0, 1.08, PAL.leaf]] as Array<[number, number, string]>) {
    addBox(g, 0.22, 0.05, 0.18, mat(PAL.mud), gx, 0.17, gz, 0, { cast: false });
    addIco(g, 0.085, mat(c), gx, 0.25, gz, 1.1, 0.8, 1.1, 1, 3, { cast: false });
    addIco(g, 0.035, mat(PAL.red), gx + 0.04, 0.32, gz - 0.02, 1, 1, 1, 0, 0, { cast: false });
  }
  addBox(g, 0.72, 0.2, 0.09, mat(PAL.stoneLight), -0.95, 0.26, 0.98);
  addBox(g, 0.09, 0.2, 0.5, mat(PAL.stoneLight), -0.59, 0.26, 0.78);

  up.push((dt, t) => {
    const pos = fgeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = baseFz[i * 3];
      const wave = Math.sin(t * 4.6 + phase + x * 9) * 0.05 * (x + 0.21);
      pos.setZ(i, wave);
    }
    pos.needsUpdate = true;
    fgeo.computeVertexNormals();
    vane.rotation.y = t * 0.5 + phase;
    winMat.emissiveIntensity = 0.66 + Math.sin(t * 2.1 + phase) * 0.12;
    for (let i = 0; i < lamps.length; i++) lamps[i].emissiveIntensity = 0.95 + Math.sin(t * 7.3 + phase + i * 1.7) * 0.25;
    for (let i = 0; i < puffs.length; i++) {
      const u = ((t * 0.28 + i / puffs.length + phase * 0.05) % 1 + 1) % 1;
      puffs[i].position.set(0.66 + Math.sin(u * 5 + i) * 0.08, y0 + 2.34 + u * 0.8, -0.5 + Math.cos(u * 4 + i) * 0.06);
      const s = 0.6 + u * 1.1;
      puffs[i].scale.setScalar(s);
      (puffs[i].material as THREE.MeshStandardMaterial).opacity = 0.5 * (1 - u);
      puffs[i].visible = u < 0.94;
    }
  });
  return handle(g, up, [() => { fgeo.dispose(); for (const p of puffs) { p.geometry.dispose(); (p.material as THREE.Material).dispose(); } }], () => ({
    flagZ: fgeo.attributes.position.getZ(20),
    vaneAngle: vane.rotation.y,
    lanternGlow: lamps[0].emissiveIntensity,
    smokeVisible: puffs.some((p) => p.visible),
  }));
}

// ---------------------------------------------------------------- resource nodes

export interface NodeModelHandle {
  group: THREE.Group;
  update(dt: number, simTime: number, node: ResourceNode): void;
  probe?: () => Record<string, number | string | boolean>;
}

export function createNodeModel(type: ResourceNode['type'], seed = 1): NodeModelHandle {
  const g = new THREE.Group();
  const r = rng((seed + 11) * 4993);
  const phase = hash2(seed, 19) * 6.28;

  if (type === 'forest') {
    // a clump of low-poly pines and oaks inside the tile
    const trees: THREE.Group[] = [];
    const count = 4 + (seed % 2);
    for (let i = 0; i < count; i++) {
      const t = new THREE.Group();
      const a = (i / count) * Math.PI * 2 + r() * 0.6;
      const rad = i === 0 ? 0.06 : 0.2 + r() * 0.16;
      t.position.set(Math.cos(a) * rad, 0.05, Math.sin(a) * rad);
      const s = i === 0 ? 1.05 : 0.72 + r() * 0.3;
      const pine = i % 3 !== 1;
      addCyl(t, 0.05 * s, 0.075 * s, 0.34 * s, mat(PAL.wood), 0, 0.17 * s, 0, 6);
      if (pine) {
        addCone(t, 0.3 * s, 0.44 * s, mat(PAL.leafDark), 0, 0.56 * s, 0, 7);
        addCone(t, 0.23 * s, 0.38 * s, mat(PAL.leaf), 0, 0.82 * s, 0, 7);
        addCone(t, 0.15 * s, 0.3 * s, mat(PAL.leafLight), 0, 1.05 * s, 0, 7);
      } else {
        addIco(t, 0.27 * s, mat(PAL.leaf), 0, 0.68 * s, 0, 1.15, 1, 1.1, 1, i);
        addIco(t, 0.17 * s, mat(PAL.leafLight), 0.16 * s, 0.78 * s, 0.08 * s, 1.1, 0.9, 1, 1, i + 1);
        addIco(t, 0.15 * s, mat(PAL.leafDark), -0.15 * s, 0.72 * s, -0.08 * s, 1.1, 0.9, 1, 1, i + 2);
      }
      g.add(t);
      trees.push(t);
    }
    // ferns / tufts at the base
    for (let i = 0; i < 4; i++) {
      const a = r() * Math.PI * 2;
      addCone(g, 0.07, 0.2, mat(PAL.leafDark), Math.cos(a) * 0.36, 0.15, Math.sin(a) * 0.36, 5, 0, 0, { cast: false });
    }
    return {
      group: g,
      update(dt, t, node) {
        const ratio = node.max > 0 ? node.amount / node.max : 0;
        const scale = 0.82 + 0.18 * ratio;
        for (let i = 0; i < trees.length; i++) {
          trees[i].rotation.z = Math.sin(t * 1.1 + phase + i * 1.3) * 0.022;
          trees[i].scale.setScalar(scale);
        }
      },
      probe: () => ({ trees: trees.length, sway: trees[0].rotation.z }),
    };
  }

  if (type === 'stone') {
    const rocks: THREE.Mesh[] = [];
    const spots: Array<[number, number, number, string]> = [
      [0.02, -0.02, 0.34, PAL.stone],
      [-0.24, 0.16, 0.2, PAL.stoneLight],
      [0.22, 0.16, 0.18, PAL.stoneWarm],
      [0.16, -0.24, 0.15, PAL.stoneDark],
      [-0.2, -0.18, 0.12, PAL.stoneLight],
    ];
    for (let i = 0; i < spots.length; i++) {
      const [x, z, rad, col] = spots[i];
      const rock = addDodeca(g, rad, mat(col), x, 0.05 + rad * 0.62, z, 1.1, 0.82, 1, i * 1.3);
      rocks.push(rock);
    }
    for (let i = 0; i < 5; i++) {
      const a = r() * Math.PI * 2;
      addDodeca(g, 0.045, mat(PAL.stoneWarm), Math.cos(a) * 0.36, 0.08, Math.sin(a) * 0.36, 1, 0.7, 1, a, { cast: false });
    }
    return {
      group: g,
      update(dt, t, node) {
        const ratio = node.max > 0 ? node.amount / node.max : 0;
        const s = 0.72 + 0.28 * ratio;
        for (let i = 0; i < rocks.length; i++) rocks[i].scale.set(s * 1.1, s * 0.82, s);
      },
      probe: () => ({ rocks: rocks.length, scale: rocks[0].scale.x }),
    };
  }

  if (type === 'berries') {
    const bushes: THREE.Group[] = [];
    const berries: THREE.Mesh[] = [];
    const bmat = mat(PAL.purple);
    const rmat = mat(PAL.red);
    const spots: Array<[number, number, number]> = [[-0.2, -0.16, 0.2], [0.22, -0.08, 0.17], [0.02, 0.24, 0.16]];
    for (let b = 0; b < spots.length; b++) {
      const bush = new THREE.Group();
      bush.position.set(spots[b][0], 0.05, spots[b][1]);
      const s = spots[b][2];
      addIco(bush, s, mat(b % 2 ? PAL.leaf : PAL.leafLight), 0, s * 0.85, 0, 1.1, 0.9, 1.05, 1, b);
      addIco(bush, s * 0.72, mat(PAL.leafDark), s * 0.65, s * 0.68, s * 0.28, 1.05, 0.88, 1, 1, b + 2);
      for (let k = 0; k < 5; k++) {
        const a = r() * Math.PI * 2;
        const berry = new THREE.Mesh(new THREE.IcosahedronGeometry(0.036, 0), k % 3 === 0 ? rmat : bmat);
        berry.position.set(Math.cos(a) * s * 0.95, s * (0.75 + r() * 0.75), Math.sin(a) * s * 0.85);
        berry.castShadow = false;
        bush.add(berry);
        berries.push(berry);
      }
      g.add(bush);
      bushes.push(bush);
    }
    return {
      group: g,
      update(dt, t, node) {
        const ratio = node.max > 0 ? node.amount / node.max : 0;
        const bs = 0.35 + 0.65 * ratio;
        for (const berry of berries) {
          berry.visible = ratio > 0.05;
          berry.scale.setScalar(bs);
        }
        for (let i = 0; i < bushes.length; i++) bushes[i].rotation.z = Math.sin(t * 1.5 + phase + i * 1.2) * 0.04;
      },
      probe: () => ({ bushes: bushes.length, berries: berries.length, sway: bushes[0].rotation.z }),
    };
  }

  // fish shoal: a small clear pond with reeds, lily pads, ripples and two darting fish
  const waterMat = new THREE.MeshStandardMaterial({ color: PAL.water, roughness: 0.2, metalness: 0.12, transparent: true, opacity: 0.9, flatShading: true });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.49, 0.03, 18), waterMat);
  disc.position.y = 0.055;
  disc.receiveShadow = true;
  disc.castShadow = false;
  g.add(disc);
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.02, 14), mat(PAL.waterLight, { roughness: 0.25, metalness: 0.08, transparent: true, opacity: 0.55 }));
  inner.position.y = 0.066;
  g.add(inner);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.2;
    addDodeca(g, 0.06 + (i % 3) * 0.015, mat(i % 3 === 0 ? PAL.stoneLight : PAL.stoneWarm), Math.cos(a) * 0.47, 0.07, Math.sin(a) * 0.47, 1, 0.7, 1, a, { cast: false });
  }
  for (let c = 0; c < 2; c++) {
    const baseA = 1.1 + c * 2.2;
    for (let k = 0; k < 3; k++) {
      const a = baseA + (k - 1) * 0.14;
      const h = 0.36 + r() * 0.18;
      addCyl(g, 0.012, 0.016, h, mat(PAL.leafDark), Math.cos(a) * 0.39, 0.07 + h / 2, Math.sin(a) * 0.39, 5, 0, 0, { cast: false });
      addCyl(g, 0.028, 0.028, 0.1, mat(PAL.woodDark), Math.cos(a) * 0.39, 0.07 + h + 0.02, Math.sin(a) * 0.39, 5, 0, 0, { cast: false });
    }
  }
  const pads: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const a = i * 1.9 + 0.4;
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.014, 9), mat(i % 2 ? PAL.leaf : PAL.leafLight));
    pad.position.set(Math.cos(a) * 0.24, 0.082, Math.sin(a) * 0.22);
    pad.castShadow = false;
    g.add(pad);
    pads.push(pad);
  }
  const rippleMat = new THREE.MeshBasicMaterial({ color: '#d7f1f8', transparent: true, opacity: 0.6, depthWrite: false });
  const ripple = new THREE.Mesh(torusGeo(0.2, 0.012, 4, 20), rippleMat);
  ripple.rotation.x = Math.PI / 2;
  ripple.position.y = 0.082;
  g.add(ripple);
  const fish: THREE.Group[] = [];
  for (let i = 0; i < 2; i++) {
    const f = new THREE.Group();
    addIco(f, 0.05, mat(i === 0 ? PAL.orange : PAL.silver, { roughness: 0.5 }), 0, 0, 0, 0.55, 0.8, 1.5, 0, 0, { cast: false });
    addBox(f, 0.02, 0.05, 0.05, mat(PAL.orange), 0, 0, -0.075, 0, { cast: false });
    f.position.y = 0.1;
    g.add(f);
    fish.push(f);
  }
  return {
    group: g,
    update(dt, t, node) {
      const ratio = node.max > 0 ? node.amount / node.max : 0;
      const u = ((t * 0.45 + phase) % 1 + 1) % 1;
      const rs = 0.55 + u * 0.95;
      ripple.scale.set(rs, rs, 1);
      rippleMat.opacity = 0.55 * (1 - u) * (0.35 + 0.65 * ratio);
      for (let i = 0; i < fish.length; i++) {
        const a = t * (0.7 + i * 0.25) + phase + i * 2.6;
        const rad = 0.2 + i * 0.1;
        fish[i].position.set(Math.cos(a) * rad, 0.1 + Math.sin(t * 3 + i) * 0.008, Math.sin(a) * rad * 0.85);
        fish[i].rotation.y = -a + Math.PI / 2;
        fish[i].visible = ratio > 0.05;
      }
      waterMat.opacity = 0.84 + Math.sin(t * 1.7 + phase) * 0.05;
    },
    probe: () => ({ ripple: ripple.scale.x, fishX: fish[0].position.x, fishVisible: fish[0].visible }),
  };
}
