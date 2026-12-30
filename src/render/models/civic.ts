import * as THREE from 'three';
import {
  PAL, BASE, mat, addBox, addCyl, addCone, addIco, addDodeca, addGable, addPlinth, addBeamFrame,
  torusGeo, rng, fract, smoothstep, hash2,
} from '../prims';
import {
  makeFlag, makeBanner, makeSmoke, makeCritter, spawnGrazer, updateGrazers, addFence, addCrate, addBarrel,
  addSack, type GrazerHandle, type GrazerSpec, type SmokeHandle, type FlagHandle,
} from '../fx';
import { handle, activeOf, type ModelHandle, type ModelUpdater } from './base';
import { ROAD_E, ROAD_N, ROAD_S, ROAD_W, roadKind } from '../roadShape';

// ================================================================== road

export function createRoad(seed: number, mask: number = ROAD_N | ROAD_S): ModelHandle {
  // Packed dirt road tile whose shape follows its neighbouring roads:
  // isolated patch, dead-end, straight, corner, T-junction or a 4-way cross with open hub discs so streets truly connect.
  const g = new THREE.Group();
  const r = rng((seed + 17) * 9973);
  const m = mask & 15;
  const kind = roadKind(m);
  const hasN = (m & ROAD_N) !== 0;
  const hasE = (m & ROAD_E) !== 0;
  const hasS = (m & ROAD_S) !== 0;
  const hasW = (m & ROAD_W) !== 0;
  const wornMat = mat('#bd9c6c', { roughness: 1 });
  const rutMat = mat('#87673f', { roughness: 1 });

  // full-tile base so neighbouring tiles never leave a seam
  addBox(g, 0.995, 0.05, 0.995, mat('#8f6f49', { roughness: 1 }), 0, 0.025, 0, 0, { cast: false });
  // dirt reaches the tile edge so adjoining road tiles read as one continuous street
  addBox(g, 0.998, 0.03, 0.998, mat('#aa885c', { roughness: 1 }), 0, 0.052, 0, 0, { cast: false });
  // dirt patches spilling over the edges soften the outline against the grass
  for (let i = 0; i < 4; i++) {
    const a = r() * Math.PI * 2;
    addBox(g, 0.18 + r() * 0.1, 0.02, 0.15 + r() * 0.09, mat(r() > 0.5 ? '#a58358' : '#9c7b51', { roughness: 1 }), Math.cos(a) * 0.4, 0.064, Math.sin(a) * 0.4, a, { cast: false });
  }

  const arms: Array<[number, number]> = [];
  if (hasN) arms.push([0, -1]);
  if (hasE) arms.push([1, 0]);
  if (hasS) arms.push([0, 1]);
  if (hasW) arms.push([-1, 0]);

  if (kind === 'straight') {
    // one unbroken run across the tile with two wheel ruts
    const ns = hasN || hasS;
    addBox(g, ns ? 0.34 : 0.998, 0.012, ns ? 0.998 : 0.34, wornMat, 0, 0.07, 0, 0, { cast: false });
    for (const s of [-1, 1]) {
      addBox(g, ns ? 0.09 : 0.998, 0.014, ns ? 0.998 : 0.09, rutMat, ns ? s * 0.215 : 0, 0.072, ns ? 0 : s * 0.215, 0, { cast: false });
    }
  } else if (kind === 'isolated') {
    addCyl(g, 0.33, 0.35, 0.012, wornMat, 0, 0.072, 0, 16, 0, 0, { cast: false });
    addCyl(g, 0.17, 0.17, 0.011, mat('#b59464', { roughness: 1 }), 0, 0.0735, 0, 12, 0, 0, { cast: false });
  } else {
    // junction tile: an open hub disc plus a worn arm and ruts towards every connected neighbour
    const hubR = arms.length === 4 ? 0.34 : arms.length === 3 ? 0.32 : arms.length === 2 ? 0.31 : 0.30;
    addCyl(g, hubR, hubR, 0.014, wornMat, 0, 0.0735, 0, 20, 0, 0, { cast: false });
    addCyl(g, hubR * 0.52, hubR * 0.52, 0.012, mat('#b59464', { roughness: 1 }), 0, 0.075, 0, 14, 0, 0, { cast: false });
    const a0 = hubR - 0.10;
    const armLen = 0.5 - a0;
    const armMid = (0.5 + a0) / 2;
    for (const [dx, dz] of arms) {
      const horizontal = dz === 0;
      // worn band from under the hub to the tile edge
      addBox(g, horizontal ? armLen : 0.34, 0.012, horizontal ? 0.34 : armLen, wornMat, dx * armMid, 0.07, dz * armMid, 0, { cast: false });
      // two wheel ruts, their inner ends tucked under the hub disc
      for (const s of [-1, 1]) {
        const lat = s * 0.215;
        addBox(g, horizontal ? 0.26 : 0.09, 0.014, horizontal ? 0.09 : 0.26, rutMat, horizontal ? dx * 0.37 : lat, 0.072, horizontal ? lat : dz * 0.37, 0, { cast: false });
      }
    }
  }

  // low earth berms along sides that face open ground instead of another road
  const bermMat = mat('#7e6040', { roughness: 1 });
  const sides: Array<[boolean, number, number]> = [
    [hasN, 0, -1], [hasE, 1, 0], [hasS, 0, 1], [hasW, -1, 0],
  ];
  for (const [connected, sx, sz] of sides) {
    if (connected) continue;
    const alongX = sz !== 0;
    addBox(g, alongX ? 0.82 : 0.075, 0.022, alongX ? 0.075 : 0.82, bermMat, sx * 0.445, 0.07, sz * 0.445, 0, { cast: false });
  }

  // pebbles and cart debris
  const pebCols = [PAL.stoneWarm, PAL.stone, PAL.stoneLight, '#7d6a50'];
  for (let i = 0; i < 6; i++) {
    const px = (r() - 0.5) * 0.76;
    const pz = (r() - 0.5) * 0.76;
    addDodeca(g, 0.022 + r() * 0.026, mat(pebCols[Math.floor(r() * pebCols.length)]), px, 0.082, pz, 1.2, 0.6, 1, r() * 3, { cast: false });
  }
  // straw wisps
  for (let i = 0; i < 2; i++) {
    addBox(g, 0.15, 0.01, 0.028, mat(PAL.wheat), (r() - 0.5) * 0.5, 0.081, (r() - 0.5) * 0.6, r() * 3, { cast: false });
  }
  // grass tufts creeping in along the sides that face open ground
  const tuftCands: Array<[number, number]> = [];
  if (!hasN) tuftCands.push([-0.36, -0.44], [0.36, -0.44]);
  if (!hasS) tuftCands.push([-0.36, 0.44], [0.36, 0.44]);
  if (!hasW) tuftCands.push([-0.44, -0.36], [-0.44, 0.36]);
  if (!hasE) tuftCands.push([0.44, -0.36], [0.44, 0.36]);
  for (const [tx, tz] of tuftCands) {
    if (r() > 0.62) continue;
    addCone(g, 0.038, 0.1, mat(PAL.grassDark), tx, 0.08, tz, 4, 0, (r() - 0.5) * 0.4, { cast: false });
    addCone(g, 0.028, 0.075, mat(PAL.grass), tx + 0.035, 0.067, tz - 0.028, 4, 0, (r() - 0.5) * 0.4, { cast: false });
  }

  return handle(g, [], [], () => ({ roadKind: kind, roadMask: m, roadArms: arms.length }));
}

// ================================================================== stone wall

export function createWall(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 3) * 6.28;
  addBox(g, 0.94, 0.08, 0.48, mat(PAL.stoneDark), 0, 0.04, 0);
  addBox(g, 0.86, 0.82, 0.36, mat(PAL.stone), 0, 0.49, 0);
  addBox(g, 0.94, 0.1, 0.44, mat(PAL.stoneLight), 0, 0.95, 0);
  for (const x of [-0.3, 0, 0.3]) addBox(g, 0.18, 0.2, 0.4, mat(PAL.stone), x, 1.1, 0);
  // buttress posts and brick accents
  addBox(g, 0.13, 0.88, 0.46, mat(PAL.stoneDark), -0.39, 0.5, 0);
  addBox(g, 0.13, 0.88, 0.46, mat(PAL.stoneDark), 0.39, 0.5, 0);
  for (let i = 0; i < 4; i++) {
    addBox(g, 0.18, 0.1, 0.02, mat(i % 2 ? PAL.stoneLight : PAL.stoneWarm), -0.24 + i * 0.16, 0.3 + (i % 2) * 0.26, 0.185, 0, { cast: false });
  }
  // torch bracket & flame
  addBox(g, 0.05, 0.05, 0.16, mat(PAL.woodDark), 0.27, 0.68, 0.24, 0, { cast: false });
  addCyl(g, 0.028, 0.035, 0.26, mat(PAL.wood), 0.27, 0.77, 0.31, 6, 0, 0, { cast: false });
  const flame = new THREE.Group();
  flame.position.set(0.27, 0.93, 0.31);
  addCone(flame, 0.07, 0.2, mat(PAL.flame, { emissive: PAL.flame, emissiveIntensity: 1.2 }), 0, 0.07, 0, 5, 0, 0, { cast: false });
  addCone(flame, 0.036, 0.13, mat(PAL.flameCore, { emissive: PAL.flameCore, emissiveIntensity: 1.6 }), 0, 0.05, 0.005, 5, 0, 0, { cast: false });
  g.add(flame);
  const up: ModelUpdater[] = [
    (_dt, t) => {
      const f = 1 + Math.sin(t * 9.3 + phase) * 0.1;
      flame.scale.set(1 + Math.sin(t * 7.1 + phase) * 0.08, f + Math.sin(t * 13.7 + phase) * 0.1, 1);
      flame.rotation.z = Math.sin(t * 5.3 + phase) * 0.12;
    },
  ];
  return handle(g, up, [], () => ({ flameY: flame.scale.y }));
}

// ================================================================== gatehouse

export function createGatehouse(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 11) * 6.28;
  const up: ModelUpdater[] = [];
  const flags: FlagHandle[] = [];

  // passage floor and dark interior
  addBox(g, 0.9, 0.05, 0.9, mat(PAL.soilLight), 0, 0.06, 0, 0, { cast: false });
  addBox(g, 0.86, 1.1, 0.06, mat(PAL.dark), 0, 0.66, -0.38, 0, { cast: false });

  const flamePos: Array<[number, number, number]> = [];
  for (const sx of [-1, 1]) {
    const tx = sx * 0.72;
    addBox(g, 0.5, 0.12, 0.9, mat(PAL.stoneDark), tx, 0.06, 0);
    addBox(g, 0.46, 1.62, 0.84, mat(PAL.stone), tx, 0.95, 0);
    addBox(g, 0.54, 0.08, 0.92, mat(PAL.stoneDark), tx, 1.8, 0);
    for (const mx of [-1, 1]) for (const mz of [-1, 1]) addBox(g, 0.15, 0.18, 0.15, mat(PAL.stone), tx + mx * 0.17, 1.93, mz * 0.34);
    addBox(g, 0.07, 0.24, 0.03, mat(PAL.dark), tx, 1.15, 0.425, 0, { cast: false });
    addBox(g, 0.07, 0.24, 0.03, mat(PAL.dark), tx, 0.58, 0.425, 0, { cast: false });
    for (let i = 0; i < 3; i++) addBox(g, 0.16, 0.09, 0.025, mat(i % 2 ? PAL.stoneLight : PAL.stoneWarm), tx + (i - 1) * 0.12, 0.4 + (i % 2) * 0.2, 0.426, 0, { cast: false });
    // flag
    const fl = makeFlag(sx < 0 ? PAL.red : PAL.gold, { w: 0.34, h: 0.21, poleH: 1.0, phase: sx + 0.4 });
    fl.group.position.set(tx, 1.98, -0.25);
    fl.group.rotation.y = sx < 0 ? Math.PI : 0;
    g.add(fl.group);
    flags.push(fl);
    // torch
    addBox(g, 0.05, 0.05, 0.14, mat(PAL.woodDark), sx * 0.86, 0.86, 0.46, 0, { cast: false });
    addCyl(g, 0.025, 0.032, 0.24, mat(PAL.wood), sx * 0.86, 0.94, 0.53, 6, 0, 0, { cast: false });
    flamePos.push([sx * 0.86, 1.09, 0.53]);
  }

  // central gate room and roof
  addBox(g, 0.98, 0.16, 0.74, mat(PAL.stoneDark), 0, 1.33, -0.05);
  addBox(g, 0.98, 0.36, 0.8, mat(PAL.stone), 0, 1.59, -0.05);
  addBox(g, 0.16, 0.2, 0.08, mat(PAL.stoneLight), 0, 1.33, 0.33);
  addGable(g, 0.86, 0.5, 0.98, mat(PAL.roofRed), 0, 1.77, -0.05, 'x');
  addBox(g, 1.02, 0.07, 0.1, mat(PAL.roofDark), 0, 2.27, -0.05);
  // two narrow dark slits on the gate room (arrow loops)
  addBox(g, 0.22, 0.05, 0.03, mat(PAL.dark), -0.28, 1.6, 0.36, 0, { cast: false });
  addBox(g, 0.22, 0.05, 0.03, mat(PAL.dark), 0.28, 1.6, 0.36, 0, { cast: false });

  // portcullis
  const port = new THREE.Group();
  port.position.set(0, 0.68, 0.12);
  const iron = mat(PAL.iron, { roughness: 0.55, metalness: 0.35 });
  const wood = mat(PAL.woodDark);
  for (let i = -2; i <= 2; i++) {
    addBox(port, 0.055, 1.12, 0.055, i % 2 === 0 ? iron : wood, i * 0.19, 0, 0);
    addCone(port, 0.05, 0.12, iron, i * 0.19, -0.62, 0, 4, Math.PI, 0);
  }
  addBox(port, 0.9, 0.06, 0.06, iron, 0, 0.34, 0.01);
  addBox(port, 0.9, 0.06, 0.06, iron, 0, -0.2, 0.01);
  addBox(port, 0.9, 0.06, 0.06, wood, 0, 0.1, 0.01);
  g.add(port);

  const flames: THREE.Group[] = flamePos.map(([x, y, z]) => {
    const f = new THREE.Group();
    f.position.set(x, y, z);
    addCone(f, 0.062, 0.18, mat(PAL.flame, { emissive: PAL.flame, emissiveIntensity: 1.2 }), 0, 0.06, 0, 5, 0, 0, { cast: false });
    addCone(f, 0.032, 0.11, mat(PAL.flameCore, { emissive: PAL.flameCore, emissiveIntensity: 1.6 }), 0, 0.045, 0.006, 5, 0, 0, { cast: false });
    g.add(f);
    return f;
  });

  up.push((dt, t) => {
    const u = fract(t / 10 + phase);
    const open = smoothstep(0.1, 0.27, u) - smoothstep(0.58, 0.75, u);
    port.position.y = 0.68 + open * 0.86;
    const fl = 0.85 + 0.15 * (open > 0.1 ? 1 : 0.2);
    for (const f of flags) f.update(dt, fl);
    for (let i = 0; i < flames.length; i++) {
      const f = flames[i];
      f.scale.set(1 + Math.sin(t * 8.1 + i * 2.1 + phase) * 0.08, 1 + Math.sin(t * 11.3 + i + phase) * 0.16, 1);
    }
  });

  return handle(g, up, flags.map((f) => f.dispose), () => ({ portcullisY: port.position.y }));
}

// ================================================================== water well

export function createWell(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 23) * 6.28;
  addCyl(g, 0.35, 0.4, 0.44, mat(PAL.stone), 0, 0.22, 0, 10);
  addCyl(g, 0.29, 0.29, 0.05, mat(PAL.stoneDark), 0, 0.45, 0, 10, 0, 0, { cast: false });
  const waterMat = mat(PAL.water, { roughness: 0.25, metalness: 0.1, emissive: '#1f5f7a', emissiveIntensity: 0.35 });
  const water = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.255, 0.03, 12), waterMat);
  water.position.y = 0.475;
  water.receiveShadow = true;
  g.add(water);
  const rippleMat = mat(PAL.waterLight, { roughness: 0.3, emissive: '#4c9cba', emissiveIntensity: 0.3 });
  const ripple = new THREE.Mesh(torusGeo(0.15, 0.016, 4, 16), rippleMat);
  ripple.rotation.x = Math.PI / 2;
  ripple.position.y = 0.495;
  g.add(ripple);

  // ring of rough stones
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.2;
    addDodeca(g, 0.1 + (i % 2) * 0.02, mat(i % 3 === 0 ? PAL.stoneLight : PAL.stoneWarm), Math.cos(a) * 0.38, 0.075, Math.sin(a) * 0.38, 1, 0.75, 1, a, { cast: false });
  }
  // posts, beam, roof
  for (const sx of [-1, 1]) addBox(g, 0.07, 0.9, 0.07, mat(PAL.woodDark), sx * 0.3, 0.57, 0);
  addBox(g, 0.74, 0.07, 0.08, mat(PAL.wood), 0, 0.98, 0);
  addGable(g, 0.68, 0.31, 0.9, mat(PAL.roofRed), 0, 1.0, 0, 'x');
  addBox(g, 0.92, 0.055, 0.08, mat(PAL.roofDark), 0, 1.31, 0);

  // crank
  const crank = new THREE.Group();
  crank.position.set(0.365, 0.74, 0);
  addCyl(crank, 0.025, 0.025, 0.14, mat(PAL.iron), 0, 0, 0, 6, 0, Math.PI / 2);
  addBox(crank, 0.035, 0.16, 0.035, mat(PAL.woodDark), 0.09, 0.07, 0, 0, { cast: false });
  addCyl(crank, 0.025, 0.025, 0.1, mat(PAL.woodLight), 0.09, 0.15, 0.04, 6, Math.PI / 2, 0, { cast: false });
  g.add(crank);

  // bucket & rope
  const bucket = new THREE.Group();
  addCyl(bucket, 0.085, 0.068, 0.13, mat(PAL.woodLight), 0, 0, 0, 8);
  addCyl(bucket, 0.088, 0.088, 0.028, mat(PAL.iron), 0, 0.03, 0, 8, 0, 0, { cast: false });
  addBox(bucket, 0.18, 0.022, 0.022, mat(PAL.iron), 0, 0.075, 0, 0, { cast: false });
  g.add(bucket);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 1, 5), mat(PAL.thatchDark));
  rope.castShadow = false;
  g.add(rope);

  const up: ModelUpdater[] = [
    (dt, t) => {
      const s = 0.5 + 0.5 * Math.sin(t * 1.55 + phase);
      const by = 0.52 + s * 0.25;
      bucket.position.set(0, by, 0);
      bucket.rotation.z = Math.sin(t * 1.1 + phase) * 0.1 * s;
      const ropeTop = 0.95;
      const ropeLen = Math.max(0.05, ropeTop - (by + 0.075));
      rope.position.set(0, ropeTop - ropeLen / 2, 0);
      rope.scale.y = ropeLen;
      crank.rotation.x = -s * Math.PI * 2 * 1.1;
      water.position.y = 0.475 + Math.sin(t * 2.1 + phase) * 0.006;
      const rs = 0.82 + 0.28 * ((t * 0.45 + phase) % 1);
      ripple.scale.set(rs, rs, 1);
      ripple.position.y = 0.5 + Math.sin(t * 2.4 + phase) * 0.004;
      waterMat.emissiveIntensity = 0.32 + Math.sin(t * 1.8 + phase) * 0.08;
    },
  ];
  return handle(g, up, [], () => ({ bucketY: bucket.position.y }));
}

// ================================================================== house with three yards

export function createHouse(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 31) * 6.28;
  const up: ModelUpdater[] = [];
  const disposers: Array<() => void> = [];
  addPlinth(g, 1.94, 1.9, mat(PAL.stoneWarm));

  // cottage body (left/back half of the plot)
  const cx = -0.39;
  addBox(g, 1.06, 0.24, 0.9, mat(PAL.stone), cx, BASE + 0.12, -0.43);
  addBox(g, 1.06, 0.68, 0.9, mat(PAL.plaster), cx, BASE + 0.24 + 0.34, -0.43);
  addBeamFrame(g, cx, BASE + 0.24, 1.04, 0.028, 1.0, { verticals: 2 });
  addBox(g, 0.06, 0.9, 0.06, mat(PAL.woodDark), -0.9, 0.59, 0.015, 0, { cast: false });
  addBox(g, 0.06, 0.9, 0.06, mat(PAL.woodDark), 0.12, 0.59, 0.015, 0, { cast: false });
  addBox(g, 1.08, 0.055, 0.95, mat(PAL.woodDark), cx, 0.995, -0.43, 0, { cast: false });
  addGable(g, 1.3, 0.62, 1.14, mat(PAL.roofRed), cx, 1.03, -0.47, 'z');
  // half-timbered front gable overlay
  addGable(g, 0.96, 0.45, 0.035, mat(PAL.plaster), cx, 1.055, 0.114, 'z');
  addBox(g, 0.055, 0.46, 0.045, mat(PAL.woodDark), cx, 1.27, 0.142, 0, { cast: false });
  addBox(g, 0.92, 0.055, 0.045, mat(PAL.woodDark), cx, 1.08, 0.142, 0, { cast: false });
  addBox(g, 1.2, 0.06, 0.07, mat(PAL.roofDark), cx, 1.65, -0.47, 0, { cast: false });

  // door and windows
  addBox(g, 0.25, 0.42, 0.045, mat(PAL.woodDark), -0.6, BASE + 0.21, 0.035);
  addBox(g, 0.19, 0.36, 0.02, mat(PAL.wood), -0.6, BASE + 0.21, 0.062, 0, { cast: false });
  addIco(g, 0.025, mat(PAL.gold), -0.53, BASE + 0.21, 0.08, 1, 1, 1, 0, 0, { cast: false });
  addBox(g, 0.36, 0.05, 0.16, mat(PAL.stoneLight), -0.6, 0.1, 0.13);

  const windowOff = mat(PAL.windowOff, { roughness: 0.3, metalness: 0.15 });
  const windowOn = mat(PAL.windowOn, { emissive: '#ffb347', emissiveIntensity: 1.35, roughness: 0.5 });
  const windows: THREE.Mesh[] = [];
  const winPos: Array<[number, number, number, number]> = [
    [-0.26, 0.72, 0.035, 0.17], [-0.82, 0.72, 0.035, 0.14],
    [-0.86, 0.55, -0.88, 0.13],
  ];
  for (const [wx, wy, wz, ws] of winPos) {
    addBox(g, ws + 0.07, ws + 0.07, 0.03, mat(PAL.woodDark), wx, wy, wz + (wz > 0 ? -0.012 : 0.012), 0, { cast: false });
    const mesh = addBox(g, ws, ws, 0.04, windowOff, wx, wy, wz, 0, { cast: false });
    addBox(g, 0.022, ws, 0.012, mat(PAL.woodDark), wx, wy, wz + 0.028, 0, { cast: false });
    addBox(g, ws, 0.022, 0.012, mat(PAL.woodDark), wx, wy, wz + 0.028, 0, { cast: false });
    windows.push(mesh);
  }
  // flower box under the front window
  addBox(g, 0.22, 0.07, 0.09, mat(PAL.wood), -0.26, 0.58, 0.09, 0, { cast: false });
  addIco(g, 0.04, mat(PAL.green), -0.32, 0.63, 0.1, 1, 1, 1, 0, 0, { cast: false });
  addIco(g, 0.04, mat(PAL.red), -0.26, 0.64, 0.11, 1, 1, 1, 0, 0, { cast: false });
  addIco(g, 0.04, mat(PAL.yellow), -0.2, 0.63, 0.1, 1, 1, 1, 0, 0, { cast: false });

  // chimney & smoke
  addBox(g, 0.19, 0.55, 0.19, mat(PAL.stone), -0.72, 1.64, -0.6);
  addBox(g, 0.25, 0.07, 0.25, mat(PAL.stoneDark), -0.72, 1.935, -0.6);
  const smoke = makeSmoke({ size: 0.105, rise: 0.8, count: 5, phase });
  smoke.group.position.set(-0.72, 1.98, -0.6);
  g.add(smoke.group);

  // ---------------- yard add-ons (right/front corner of the plot)
  const yard = new THREE.Group();
  g.add(yard);
  let lastLit: boolean | null = null;
  const litSet = (lit: boolean) => {
    if (lastLit === lit) return;
    lastLit = lit;
    for (const w of windows) w.material = lit ? windowOn : windowOff;
  };

  // --- chicken coop
  const coop = new THREE.Group();
  yard.add(coop);
  addFence(coop, 0.16, 0.06, 0.16, 0.93, { height: 0.24, spacing: 0.42, baseY: BASE });
  addFence(coop, 0.94, 0.06, 0.94, 0.93, { height: 0.24, spacing: 0.42, baseY: BASE });
  addFence(coop, 0.16, 0.93, 0.94, 0.93, { height: 0.24, spacing: 0.42, baseY: BASE });
  addBox(coop, 0.38, 0.23, 0.26, mat(PAL.woodLight), 0.56, BASE + 0.115, 0.2);
  addGable(coop, 0.34, 0.17, 0.46, mat(PAL.roofRed), 0.56, BASE + 0.23, 0.2, 'x');
  addBox(coop, 0.11, 0.14, 0.03, mat(PAL.dark), 0.56, BASE + 0.09, 0.335, 0, { cast: false });
  addBox(coop, 0.11, 0.02, 0.22, mat(PAL.wood), 0.56, BASE + 0.035, 0.42, 0, { cast: false });
  for (let i = 0; i < 4; i++) addIco(coop, 0.025, mat(PAL.wheat), 0.42 + (i % 2) * 0.24, BASE + 0.012, 0.55 + Math.floor(i / 2) * 0.16, 1, 0.4, 1, 0, 0, { cast: false });
  const chickenSpecs: Array<[GrazerSpec, 'chicken' | 'chicken_brown']> = [
    [{ homeX: 0.52, homeZ: 0.64, rx: 0.2, rz: 0.1, speed: 0.62, phase: 0.2 + phase, baseY: BASE }, 'chicken'],
    [{ homeX: 0.68, homeZ: 0.7, rx: 0.15, rz: 0.1, speed: 0.74, phase: 2.1 + phase, baseY: BASE }, 'chicken_brown'],
    [{ homeX: 0.38, homeZ: 0.72, rx: 0.13, rz: 0.08, speed: 0.53, phase: 4.0 + phase, baseY: BASE }, 'chicken'],
  ];
  const chickens: GrazerHandle[] = chickenSpecs.map(([spec, kind]) => spawnGrazer(coop, kind, spec));

  // --- vegetable garden
  const garden = new THREE.Group();
  yard.add(garden);
  addBox(garden, 0.74, 0.08, 0.62, mat(PAL.soil), 0.53, BASE + 0.04, 0.52);
  for (const [bw, bd, bx, bz] of [[0.78, 0.05, 0.53, 0.2], [0.78, 0.05, 0.53, 0.84], [0.05, 0.66, 0.15, 0.52], [0.05, 0.66, 0.91, 0.52]] as const) {
    addBox(garden, bw, 0.1, bd, mat(PAL.wood), bx, BASE + 0.05, bz, 0, { cast: false });
  }
  addFence(garden, 0.16, 0.08, 0.16, 0.2, { height: 0.2, baseY: BASE });
  const plants: THREE.Group[] = [];
  for (let ix = 0; ix < 3; ix++) {
    for (let iz = 0; iz < 3; iz++) {
      const px = 0.29 + ix * 0.24;
      const pz = 0.32 + iz * 0.2;
      const p = new THREE.Group();
      p.position.set(px, BASE + 0.08, pz);
      p.userData.phase = phase + ix * 1.3 + iz * 2.1;
      p.userData.baseY = BASE + 0.08;
      if ((ix + iz) % 2 === 0) {
        addIco(p, 0.07, mat((ix + iz) % 4 === 0 ? '#7fae56' : '#6b9a49'), 0, 0.07, 0, 1.05, 0.9, 1.05, 0, 0, { cast: false });
        addIco(p, 0.04, mat('#93be68'), 0.03, 0.11, 0.03, 1, 1, 1, 0, 0, { cast: false });
      } else {
        addCone(p, 0.045, 0.13, mat(PAL.orange), 0, 0.035, 0, 5, Math.PI, 0, { cast: false });
        addCone(p, 0.035, 0.14, mat(PAL.leaf), 0, 0.14, 0, 5, 0, 0.15, { cast: false });
        addCone(p, 0.03, 0.12, mat(PAL.leafLight), 0.025, 0.13, 0.02, 5, 0, -0.2, { cast: false });
      }
      garden.add(p);
      plants.push(p);
    }
  }
  const scare = new THREE.Group();
  scare.position.set(0.84, BASE, 0.1);
  addBox(scare, 0.035, 0.55, 0.035, mat(PAL.wood), 0, 0.275, 0, 0, { cast: false });
  addBox(scare, 0.34, 0.03, 0.03, mat(PAL.wood), 0, 0.4, 0, 0, { cast: false });
  addIco(scare, 0.07, mat(PAL.thatch), 0, 0.55, 0, 1, 1, 1, 0, 0, { cast: false });
  addCone(scare, 0.09, 0.11, mat(PAL.woodDark), 0, 0.65, 0, 6, 0, 0, { cast: false });
  garden.add(scare);

  // --- pig stall
  const pigstall = new THREE.Group();
  yard.add(pigstall);
  addBox(pigstall, 0.78, 0.05, 0.8, mat(PAL.mud, { roughness: 1 }), 0.54, BASE + 0.025, 0.52, 0, { cast: false });
  addIco(pigstall, 0.18, mat(PAL.soilDark, { roughness: 0.45, metalness: 0.1 }), 0.42, BASE + 0.055, 0.7, 1.1, 0.12, 0.9, 0, 0, { cast: false });
  addFence(pigstall, 0.16, 0.08, 0.16, 0.92, { height: 0.27, spacing: 0.42, baseY: BASE });
  addFence(pigstall, 0.92, 0.08, 0.92, 0.92, { height: 0.27, spacing: 0.42, baseY: BASE });
  addFence(pigstall, 0.16, 0.92, 0.92, 0.92, { height: 0.27, spacing: 0.42, baseY: BASE });
  addBox(pigstall, 0.56, 0.3, 0.045, mat(PAL.wood), 0.54, BASE + 0.15, 0.1);
  addBox(pigstall, 0.07, 0.56, 0.07, mat(PAL.woodDark), 0.28, BASE + 0.28, 0.12);
  addBox(pigstall, 0.07, 0.56, 0.07, mat(PAL.woodDark), 0.8, BASE + 0.28, 0.12);
  addBox(pigstall, 0.72, 0.05, 0.38, mat(PAL.roofGreen), 0.54, BASE + 0.59, 0.19, 0, { cast: false });
  addBox(pigstall, 0.34, 0.1, 0.15, mat(PAL.wood), 0.54, BASE + 0.07, 0.36, 0, { cast: false });
  addBox(pigstall, 0.27, 0.03, 0.1, mat('#8b6a3c'), 0.54, BASE + 0.13, 0.36, 0, { cast: false });
  const yardPig = spawnGrazer(pigstall, 'pig', { homeX: 0.56, homeZ: 0.7, rx: 0.16, rz: 0.1, speed: 0.42, phase: 1.4 + phase, baseY: BASE });
  yardPig.group.scale.setScalar(0.78);
  const piglet = spawnGrazer(pigstall, 'piglet', { homeX: 0.64, homeZ: 0.82, rx: 0.08, rz: 0.05, speed: 0.62, phase: 3.2 + phase, baseY: BASE });

  coop.visible = false;
  garden.visible = false;
  pigstall.visible = false;

  let smoothedActive = 0.5;
  up.push((dt, t, b) => {
    const lit = b ? b.residents > 0 : true;
    litSet(lit);
    smoke.update(dt, b ? (lit ? 0.95 : 0.04) : 0.5);
    const addon = b ? b.addon : 'none';
    coop.visible = addon === 'coop';
    garden.visible = addon === 'garden';
    pigstall.visible = addon === 'pig_stall';
    const targetActive = b ? (b.active ? 1 : 0.3) : 0.5;
    smoothedActive += (targetActive - smoothedActive) * Math.min(1, dt * 3);
    if (coop.visible) updateGrazers(chickens, t, smoothedActive);
    if (garden.visible) {
      for (const p of plants) {
        const ph = p.userData.phase as number;
        p.rotation.z = Math.sin(t * 2.1 + ph) * 0.13 * (0.4 + 0.6 * smoothedActive);
        p.position.y = (p.userData.baseY as number) + Math.sin(t * 1.7 + ph) * 0.008;
      }
      scare.rotation.z = Math.sin(t * 2.0 + phase) * 0.11 * (0.4 + 0.6 * smoothedActive);
    }
    if (pigstall.visible) updateGrazers([yardPig, piglet], t, smoothedActive);
  });

  return handle(g, up, disposers, () => ({
    addon: 'visible',
    coopVisible: coop.visible,
    gardenVisible: garden.visible,
    pigVisible: pigstall.visible,
    chickenX: chickens[0].group.position.x,
    plantedZ: plants[0].rotation.z,
    pigX: yardPig.group.position.x,
    smokeVisible: smoke.group.children[0].visible,
  }));
}

// ================================================================== town hall

export function createTownHall(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 41) * 6.28;
  const up: ModelUpdater[] = [];
  const disposers: Array<() => void> = [];
  addPlinth(g, 3.86, 2.74, mat(PAL.stoneLight));

  // front steps
  addBox(g, 1.5, 0.1, 0.16, mat(PAL.stone), 0, 0.05, 1.33);
  addBox(g, 1.9, 0.06, 0.12, mat(PAL.stoneLight), 0, 0.03, 1.42);

  // main hall: stone ground floor, plastered upper floor
  addBox(g, 3.3, 0.62, 1.8, mat(PAL.stone), 0, BASE + 0.31, -0.2);
  addBox(g, 3.46, 0.62, 1.92, mat(PAL.plaster), 0, 0.76 + 0.31, -0.18);
  // stone quoins and ground-floor trim
  addBox(g, 3.36, 0.07, 1.86, mat(PAL.stoneDark), 0, 0.73, -0.2, 0, { cast: false });
  for (const sx of [-1, 1]) {
    addBox(g, 0.13, 0.62, 0.13, mat(PAL.stoneLight), sx * 1.64, 0.46, 0.68, 0, { cast: false });
    addBox(g, 0.13, 0.62, 0.13, mat(PAL.stoneLight), sx * 1.64, 0.46, -1.08, 0, { cast: false });
  }
  // upper timbering: front & back plates/posts
  for (const z of [0.79, -1.15]) {
    addBox(g, 3.5, 0.065, 0.07, mat(PAL.woodDark), 0, 0.77, z, 0, { cast: false });
    addBox(g, 3.5, 0.065, 0.07, mat(PAL.woodDark), 0, 1.36, z, 0, { cast: false });
    for (const x of [-1.72, -1.18, 0.62, 1.18, 1.72]) addBox(g, 0.065, 0.6, 0.065, mat(PAL.woodDark), x, 1.07, z, 0, { cast: false });
  }
  for (const sx of [-1, 1]) {
    addBox(g, 0.065, 0.6, 0.065, mat(PAL.woodDark), sx * 1.72, 1.07, -0.18, 0, { cast: false });
    addBox(g, 0.065, 0.065, 1.95, mat(PAL.woodDark), sx * 1.725, 1.36, -0.18, 0, { cast: false });
    addBox(g, 0.065, 0.065, 1.95, mat(PAL.woodDark), sx * 1.725, 0.77, -0.18, 0, { cast: false });
  }
  // roof
  addGable(g, 2.32, 0.82, 3.84, mat(PAL.roofRed), 0, 1.38, -0.16, 'x');
  addBox(g, 3.88, 0.075, 0.12, mat(PAL.roofDark), 0, 2.19, -0.16, 0, { cast: false });
  addBox(g, 3.88, 0.06, 0.1, mat(PAL.roofDark), 0, 1.39, 0.97, 0, { cast: false });
  addBox(g, 3.88, 0.06, 0.1, mat(PAL.roofDark), 0, 1.39, -1.29, 0, { cast: false });

  // chimneys and smoke
  const smokes: SmokeHandle[] = [];
  for (const sx of [-1, 1]) {
    addBox(g, 0.21, 0.54, 0.21, mat(PAL.stone), sx * 1.28, 1.96, -0.74);
    addBox(g, 0.28, 0.075, 0.28, mat(PAL.stoneDark), sx * 1.28, 2.26, -0.74);
    const sm = makeSmoke({ size: 0.12, rise: 0.95, count: 5, phase: phase + sx });
    sm.group.position.set(sx * 1.28, 2.3, -0.74);
    g.add(sm.group);
    smokes.push(sm);
  }

  // warm ground-floor windows
  const winOn = mat(PAL.windowOn, { emissive: '#ffb347', emissiveIntensity: 1.25, roughness: 0.5 });
  const winFrame = mat(PAL.woodDark);
  for (const wx of [-1.28, -0.86, 0.86, 1.28]) {
    addBox(g, 0.23, 0.31, 0.035, winFrame, wx, 0.46, 0.7, 0, { cast: false });
    addBox(g, 0.16, 0.24, 0.045, winOn, wx, 0.46, 0.713, 0, { cast: false });
    addBox(g, 0.025, 0.24, 0.015, winFrame, wx, 0.46, 0.74, 0, { cast: false });
    addBox(g, 0.16, 0.025, 0.015, winFrame, wx, 0.46, 0.74, 0, { cast: false });
  }

  // hanging banners on the upper facade
  const bannerA = makeBanner(PAL.blue, 0.34, 0.52, { trim: PAL.gold, phase: 0.4 });
  bannerA.group.position.set(-0.95, 1.32, 0.835);
  g.add(bannerA.group);
  const bannerB = makeBanner(PAL.red, 0.34, 0.52, { trim: PAL.gold, phase: 2.1 });
  bannerB.group.position.set(0.95, 1.32, 0.835);
  g.add(bannerB.group);
  disposers.push(bannerA.dispose, bannerB.dispose);

  // ---- central tower
  const tz = 0.82;
  addBox(g, 0.98, 0.62, 0.72, mat(PAL.stone), 0, BASE + 0.31, tz);
  addBox(g, 1.02, 0.07, 0.76, mat(PAL.stoneDark), 0, 0.74, tz, 0, { cast: false });
  addBox(g, 0.98, 1.0, 0.72, mat(PAL.plaster), 0, 1.26, tz);
  addBox(g, 1.02, 0.065, 0.76, mat(PAL.woodDark), 0, 1.38, tz, 0, { cast: false });
  for (const sx of [-1, 1]) {
    addBox(g, 0.07, 1.0, 0.07, mat(PAL.woodDark), sx * 0.46, 1.26, tz + 0.35, 0, { cast: false });
    addBox(g, 0.07, 1.0, 0.07, mat(PAL.woodDark), sx * 0.46, 1.26, tz - 0.35, 0, { cast: false });
  }
  // double door
  addBox(g, 0.5, 0.53, 0.05, mat(PAL.woodDark), 0, BASE + 0.265, tz + 0.365);
  addBox(g, 0.2, 0.46, 0.025, mat(PAL.wood), -0.11, BASE + 0.24, tz + 0.395, 0, { cast: false });
  addBox(g, 0.2, 0.46, 0.025, mat(PAL.wood), 0.11, BASE + 0.24, tz + 0.395, 0, { cast: false });
  addIco(g, 0.028, mat(PAL.gold), -0.04, BASE + 0.25, tz + 0.415, 1, 1, 1, 0, 0, { cast: false });
  addIco(g, 0.028, mat(PAL.gold), 0.04, BASE + 0.25, tz + 0.415, 1, 1, 1, 0, 0, { cast: false });
  addBox(g, 0.62, 0.08, 0.1, mat(PAL.stoneLight), 0, BASE + 0.56, tz + 0.36, 0, { cast: false });

  // clock
  const clockY = 1.4;
  addCyl(g, 0.3, 0.3, 0.055, mat(PAL.cream), 0, clockY, tz + 0.385, 18, Math.PI / 2, 0, { cast: false });
  const rim = new THREE.Mesh(torusGeo(0.3, 0.038, 6, 22), mat(PAL.gold, { metalness: 0.45, roughness: 0.4 }));
  rim.position.set(0, clockY, tz + 0.42);
  rim.castShadow = false;
  g.add(rim);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    addBox(g, 0.022, i % 3 === 0 ? 0.065 : 0.04, 0.02, mat(PAL.dark), Math.sin(a) * 0.235, clockY + Math.cos(a) * 0.235, tz + 0.42, 0, { cast: false });
  }
  const handHour = new THREE.Group();
  handHour.position.set(0, clockY, tz + 0.435);
  addBox(handHour, 0.036, 0.16, 0.026, mat(PAL.dark), 0, 0.07, 0, 0, { cast: false });
  g.add(handHour);
  const handMinute = new THREE.Group();
  handMinute.position.set(0, clockY, tz + 0.46);
  addBox(handMinute, 0.026, 0.23, 0.026, mat(PAL.dark), 0, 0.1, 0, 0, { cast: false });
  g.add(handMinute);
  addCyl(g, 0.04, 0.04, 0.035, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), 0, clockY, tz + 0.475, 8, Math.PI / 2, 0, { cast: false });

  // open belfry
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    addBox(g, 0.1, 0.54, 0.1, mat(PAL.woodDark), sx * 0.39, 2.03, tz + sz * 0.29);
  }
  addBox(g, 1.04, 0.1, 0.8, mat(PAL.woodDark), 0, 2.33, tz);
  addBox(g, 0.06, 0.44, 0.06, mat(PAL.wood), 0, 2.08, tz);
  const bell = new THREE.Group();
  bell.position.set(0, 2.29, tz);
  addCyl(bell, 0.055, 0.15, 0.25, mat(PAL.bronze, { roughness: 0.4, metalness: 0.5 }), 0, -0.18, 0, 8);
  addCyl(bell, 0.17, 0.17, 0.055, mat(PAL.bronze, { roughness: 0.4, metalness: 0.5 }), 0, -0.32, 0, 8);
  addIco(bell, 0.05, mat(PAL.iron), 0, -0.4, 0, 1, 1, 1, 0, 0, { cast: false });
  g.add(bell);

  // steeple roof
  const steeple = addCone(g, 0.74, 0.74, mat(PAL.roofDark), 0, 2.73, tz, 4);
  steeple.rotation.y = Math.PI / 4;
  addIco(g, 0.065, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), 0, 3.12, tz, 1, 1, 1, 0, 0, { cast: false });

  // tower flag
  const flag = makeFlag(PAL.red, { w: 0.62, h: 0.36, poleH: 0.95, phase: 0.5 });
  flag.group.position.set(0, 3.06, tz);
  flag.group.rotation.y = 0.35;
  g.add(flag.group);
  disposers.push(flag.dispose);

  // torches flanking the front steps
  const flames: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    addCyl(g, 0.024, 0.034, 0.62, mat(PAL.woodDark), sx * 0.64, 0.5, 1.36, 6, 0, 0, { cast: false });
    addBox(g, 0.13, 0.05, 0.13, mat(PAL.iron), sx * 0.64, 0.83, 1.36, 0, { cast: false });
    const f = new THREE.Group();
    f.position.set(sx * 0.64, 0.88, 1.36);
    addCone(f, 0.062, 0.19, mat(PAL.flame, { emissive: PAL.flame, emissiveIntensity: 1.2 }), 0, 0.07, 0, 5, 0, 0, { cast: false });
    addCone(f, 0.034, 0.12, mat(PAL.flameCore, { emissive: PAL.flameCore, emissiveIntensity: 1.6 }), 0, 0.05, 0.006, 5, 0, 0, { cast: false });
    g.add(f);
    flames.push(f);
  }

  up.push((dt, t, b) => {
    const active = 0.35 + 0.65 * activeOf(b);
    flag.update(dt, active);
    bannerA.update(dt, active);
    bannerB.update(dt, active);
    for (let i = 0; i < smokes.length; i++) smokes[i].update(dt, 0.55 + 0.35 * active);
    bell.rotation.z = Math.sin(t * 2.3 + phase) * 0.26 * active;
    bell.rotation.x = Math.sin(t * 1.4 + phase) * 0.08 * active;
    handHour.rotation.z = -t * 0.1;
    handMinute.rotation.z = -t * 0.85;
    for (let i = 0; i < flames.length; i++) {
      flames[i].scale.set(1 + Math.sin(t * 8.7 + i * 1.9) * 0.08, 1 + Math.sin(t * 11.9 + i) * 0.15, 1);
    }
  });

  return handle(g, up, disposers, () => ({
    bellAngle: bell.rotation.z,
    handAngle: handMinute.rotation.z,
    flagVertZ: flag.cloth.geometry.attributes.position.getZ(20),
  }));
}

// ================================================================== storage

export function createStorage(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 53) * 6.28;
  const up: ModelUpdater[] = [];
  const disposers: Array<() => void> = [];
  addPlinth(g, 1.92, 1.9, mat(PAL.stone));

  // barn body
  addBox(g, 1.58, 0.24, 1.18, mat(PAL.stone), 0, BASE + 0.12, -0.14);
  addBox(g, 1.56, 0.8, 1.14, mat(PAL.plank), 0, BASE + 0.24 + 0.4, -0.14);
  for (const x of [-0.64, -0.32, 0, 0.32, 0.64]) {
    addBox(g, 0.028, 0.78, 0.025, mat(PAL.woodDark), x, 0.83, 0.432, 0, { cast: false });
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(g, 0.085, 0.82, 0.085, mat(PAL.woodDark), sx * 0.75, 0.83, -0.14 + sz * 0.54);
  addGable(g, 1.46, 0.62, 1.86, mat(PAL.thatch), 0, 1.1, -0.14, 'x');
  addBox(g, 1.9, 0.07, 0.1, mat(PAL.thatchDark), 0, 1.72, -0.14, 0, { cast: false });
  // roof battens
  for (const z of [-0.68, -0.36, 0.08, 0.4]) {
    addBox(g, 1.88, 0.035, 0.06, mat(PAL.thatchDark), 0, 1.42, z, 0, { cast: false });
  }
  // double doors
  for (const sx of [-1, 1]) {
    addBox(g, 0.34, 0.56, 0.055, mat(PAL.woodDark), sx * 0.18, BASE + 0.3, 0.44);
    addBox(g, 0.28, 0.48, 0.025, mat(PAL.wood), sx * 0.18, BASE + 0.3, 0.475, 0, { cast: false });
    addBox(g, 0.035, 0.42, 0.035, mat(PAL.iron), sx * 0.18, BASE + 0.3, 0.495, 0, { cast: false });
    addBox(g, 0.3, 0.04, 0.035, mat(PAL.iron), sx * 0.21, BASE + 0.13, 0.495, 0, { cast: false });
    addBox(g, 0.3, 0.04, 0.035, mat(PAL.iron), sx * 0.21, BASE + 0.47, 0.495, 0, { cast: false });
  }
  addBox(g, 0.05, 0.54, 0.065, mat(PAL.woodDark), 0, BASE + 0.3, 0.47, 0, { cast: false });
  // hay loft opening + hay
  addBox(g, 0.28, 0.22, 0.04, mat(PAL.dark), 0, 0.98, 0.445, 0, { cast: false });
  for (let i = 0; i < 4; i++) addIco(g, 0.07, mat(i % 2 ? PAL.thatch : PAL.wheat), -0.11 + i * 0.075, 0.95, 0.48 - (i % 2) * 0.02, 1, 0.7, 0.7, 0, 0, { cast: false });

  // crates, barrels, sacks
  addCrate(g, -0.68, BASE, 0.5, 0.25, 0.21, 0.25, PAL.woodLight);
  addCrate(g, -0.7, BASE + 0.21, 0.5, 0.2, 0.16, 0.2, PAL.wood);
  addCrate(g, -0.42, BASE, 0.72, 0.2, 0.16, 0.2, PAL.woodLight);
  addBarrel(g, -0.7, BASE, 0.78, 0.95);
  addSack(g, 0.1, BASE, 0.74, 0.95);
  addSack(g, -0.08, BASE, 0.8, 0.9, '#e3d2ad');

  // hoist
  addBox(g, 0.085, 1.42, 0.085, mat(PAL.woodDark), 0.62, BASE + 0.71, 0.45);
  addBox(g, 0.075, 0.075, 0.5, mat(PAL.woodDark), 0.62, 1.5, 0.63);
  const pulley = new THREE.Group();
  pulley.position.set(0.62, 1.44, 0.84);
  addCyl(pulley, 0.075, 0.075, 0.045, mat(PAL.iron, { roughness: 0.5, metalness: 0.3 }), 0, 0, 0, 10, 0, Math.PI / 2);
  addBox(pulley, 0.025, 0.09, 0.09, mat(PAL.wood), 0, 0, 0, 0, { cast: false });
  g.add(pulley);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 5), mat(PAL.thatchDark));
  rope.castShadow = false;
  g.add(rope);
  const sack = addSack(g, 0.62, 0.44, 0.84, 0.82);

  // flag on the roof ridge
  const flag = makeFlag(PAL.blue, { w: 0.44, h: 0.26, poleH: 0.95, phase: 0.8 });
  flag.group.position.set(-0.55, 1.68, -0.14);
  g.add(flag.group);
  disposers.push(flag.dispose);

  let smoothActive = 1;
  up.push((dt, t, b) => {
    const target = activeOf(b);
    smoothActive += (target - smoothActive) * Math.min(1, dt * 2.2);
    const s = 0.5 + 0.5 * Math.sin(t * 1.35 + phase);
    const sy = 0.4 + s * 0.27 * (0.25 + 0.75 * smoothActive);
    sack.position.y = sy;
    sack.rotation.z = Math.sin(t * 1.1 + phase) * 0.08;
    const top = 1.4;
    const len = Math.max(0.04, top - (sy + 0.2));
    rope.position.set(0.62, top - len / 2, 0.84);
    rope.scale.y = len;
    pulley.rotation.x = t * 1.2 * (0.25 + 0.75 * smoothActive);
    flag.update(dt, 0.4 + 0.6 * smoothActive);
  });

  return handle(g, up, disposers, () => ({ hoistY: sack.position.y, flagZ: flag.cloth.geometry.attributes.position.getZ(20) }));
}
