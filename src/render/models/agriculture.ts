import * as THREE from 'three';
import {
  PAL, BASE, mat, addBox, addCyl, addCone, addIco, addOcta, addGable, rng, hash2,
} from '../prims';
import {
  makeFlag, addFence, addSack, addCrate, spawnGrazer, updateGrazers, type GrazerHandle, type GrazerSpec,
} from '../fx';
import { handle, activeOf, type ModelHandle, type ModelUpdater } from './base';

// ================================================================== crop fields

export function createField(kind: 'wheat_field' | 'barley_field', seed: number): ModelHandle {
  const g = new THREE.Group();
  const up: ModelUpdater[] = [];
  const phase = hash2(seed, 5) * 6.28;
  const isWheat = kind === 'wheat_field';
  const r = rng(seed * 131 + 7);

  // soil bed and furrows
  addBox(g, 2.86, 0.09, 1.84, mat(PAL.soilDark), 0, 0.045, 0);
  addBox(g, 2.76, 0.08, 1.72, mat(PAL.soil), 0, 0.105, 0);
  const soilTop = 0.145;

  // split-rail fence on three sides, front open for a clear view
  for (const side of [-1, 1]) addFence(g, side * 1.44, -0.94, side * 1.44, 0.94, { height: 0.32, spacing: 0.46, baseY: 0 });
  addFence(g, -1.44, -0.94, 1.44, -0.94, { height: 0.32, spacing: 0.46, baseY: 0 });

  // crop rows
  const rows: THREE.Group[] = [];
  const stalkMat = mat(isWheat ? PAL.wheat : PAL.barley);
  const headMat = mat(isWheat ? '#eac25b' : PAL.barleyHead);
  const leafMat = mat(isWheat ? PAL.wheatDark : '#99a251');
  const rowZ = [-0.56, 0, 0.56];
  for (let ri = 0; ri < 3; ri++) {
    const row = new THREE.Group();
    row.position.set(0, soilTop, rowZ[ri]);
    addBox(row, 2.68, 0.025, 0.2, mat(PAL.soilDark), 0, -0.01, 0, 0, { cast: false });
    for (let i = 0; i < 6; i++) {
      const cx = -1.05 + i * 0.42 + (r() - 0.5) * 0.06;
      const cz = (r() - 0.5) * 0.1;
      const sc = 0.88 + r() * 0.24;
      // stalk + grain head + a leaf blade
      addCone(row, 0.062, (isWheat ? 0.4 : 0.46) * sc, stalkMat, cx, (isWheat ? 0.2 : 0.23) * sc, cz, 5, 0, (r() - 0.5) * 0.12, { cast: false });
      addOcta(row, 0.062 * sc, headMat, cx, (isWheat ? 0.43 : 0.49) * sc, cz, 0.85, isWheat ? 1.75 : 2.05, 0.85, { cast: false });
      addCone(row, 0.05, 0.24 * sc, leafMat, cx + (i % 2 ? 0.055 : -0.055), 0.12 * sc, cz + 0.02, 4, 0, i % 2 ? -0.5 : 0.5, { cast: false });
    }
    g.add(row);
    rows.push(row);
  }

  // scarecrow in the back-right corner
  const scare = new THREE.Group();
  scare.position.set(1.23, soilTop, -0.7);
  addBox(scare, 0.04, 0.64, 0.04, mat(PAL.wood), 0, 0.32, 0, 0, { cast: false });
  addBox(scare, 0.4, 0.035, 0.035, mat(PAL.wood), 0, 0.47, 0, 0, { cast: false });
  addBox(scare, 0.22, 0.17, 0.07, mat(isWheat ? '#9a4f3b' : '#3f6a70'), 0, 0.43, 0, 0, { cast: false });
  addIco(scare, 0.08, mat(PAL.thatch), 0, 0.65, 0, 1, 1, 1, 0, 0, { cast: false });
  addCone(scare, 0.115, 0.14, mat(PAL.woodDark), 0, 0.76, 0, 6, 0.06, 0, { cast: false });
  g.add(scare);

  let growth = 0.85;
  up.push((dt, t, b) => {
    const act = b ? (b.active ? 1 : 0.45) : 1;
    const target = b ? (b.active ? 0.28 + 0.72 * b.progress : growth) : 0.86;
    growth += (target - growth) * Math.min(1, dt * 2.3);
    const sy = 0.3 + 0.7 * growth;
    const sxz = 0.84 + 0.16 * growth;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      row.scale.set(sxz, sy, sxz);
      row.rotation.x = Math.sin(t * 1.15 + i * 2.1 + phase) * 0.032 * act;
      row.rotation.z = Math.sin(t * 1.6 + i * 1.3 + phase) * 0.036 * act;
    }
    scare.rotation.z = Math.sin(t * 2.0 + phase) * 0.11 * (0.45 + 0.55 * act);
    scare.rotation.x = Math.sin(t * 1.4 + phase * 0.7) * 0.05;
  });

  return handle(g, up, [], () => ({
    growth, rowTilt: rows[0].rotation.z, rowScaleY: rows[0].scale.y, scareAngle: scare.rotation.z,
  }));
}

// ================================================================== windmill

export function createMill(seed: number): ModelHandle {
  const g = new THREE.Group();
  const up: ModelUpdater[] = [];
  const phase = hash2(seed, 61) * 6.28;

  // stone base ring, tapered stone tower, timber upper storey
  addCyl(g, 0.78, 0.84, 0.12, mat(PAL.stoneDark), 0, 0.06, 0, 8);
  addCyl(g, 0.64, 0.75, 1.12, mat(PAL.stone), 0, 0.68, 0, 8);
  addCyl(g, 0.67, 0.67, 0.09, mat(PAL.woodDark), 0, 1.23, 0, 8);
  addCyl(g, 0.42, 0.61, 0.98, mat(PAL.plasterWarm), 0, 1.73, 0, 8);
  addCyl(g, 0.45, 0.44, 0.08, mat(PAL.woodDark), 0, 2.21, 0, 8, 0, 0, { cast: false });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 8;
    addBox(g, 0.06, 0.94, 0.06, mat(PAL.woodDark), Math.cos(a) * 0.52, 1.73, Math.sin(a) * 0.52, -a, { cast: false });
  }
  addCone(g, 0.51, 0.6, mat(PAL.roofRed), 0, 2.52, 0, 8);
  addBox(g, 0.1, 0.1, 0.36, mat(PAL.wood), 0, 2.4, 0.42, 0, { cast: false });
  addBox(g, 0.1, 0.1, 0.36, mat(PAL.wood), 0, 2.4, -0.42, 0, { cast: false });

  // door, windows, steps
  addBox(g, 0.27, 0.5, 0.08, mat(PAL.woodDark), 0, BASE + 0.25, 0.69);
  addBox(g, 0.2, 0.42, 0.025, mat(PAL.wood), 0, BASE + 0.24, 0.735, 0, { cast: false });
  addIco(g, 0.026, mat(PAL.gold), 0.07, BASE + 0.24, 0.76, 1, 1, 1, 0, 0, { cast: false });
  addBox(g, 0.42, 0.07, 0.2, mat(PAL.stoneLight), 0, 0.095, 0.82);
  const winOn = mat(PAL.windowOn, { emissive: '#ffb347', emissiveIntensity: 1.25, roughness: 0.5 });
  addBox(g, 0.2, 0.24, 0.04, mat(PAL.woodDark), 0, 1.0, 0.652, 0, { cast: false });
  addBox(g, 0.13, 0.17, 0.05, winOn, 0, 1.0, 0.665, 0, { cast: false });
  addBox(g, 0.17, 0.2, 0.04, mat(PAL.woodDark), 0, 1.78, 0.54, 0, { cast: false });
  addBox(g, 0.11, 0.14, 0.05, winOn, 0, 1.78, 0.553, 0, { cast: false });

  // grain sacks by the door
  addSack(g, -0.5, 0.12, 0.56, 0.95);
  addSack(g, -0.31, 0.12, 0.68, 0.85, '#e8d8b4');
  addSack(g, -0.56, 0.12, 0.72, 0.8, '#d9bf8e');

  // sails
  const rotor = new THREE.Group();
  rotor.position.set(0, 2.4, 0.63);
  addCyl(rotor, 0.13, 0.13, 0.16, mat(PAL.woodDark), 0, 0, 0, 8, Math.PI / 2, 0);
  addIco(rotor, 0.07, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), 0, 0, 0.1, 1, 1, 1, 0, 0, { cast: false });
  const woodMat = mat(PAL.wood);
  const woodLightMat = mat(PAL.woodLight);
  const clothMat = mat(PAL.cream, { side: THREE.DoubleSide });
  for (let b = 0; b < 4; b++) {
    const blade = new THREE.Group();
    blade.rotation.z = (b * Math.PI) / 2;
    addBox(blade, 0.075, 1.2, 0.06, woodMat, 0, 0.6, 0);
    addBox(blade, 0.035, 0.9, 0.045, woodLightMat, -0.165, 0.72, 0, 0, { cast: false });
    addBox(blade, 0.035, 0.9, 0.045, woodLightMat, 0.165, 0.72, 0, 0, { cast: false });
    addBox(blade, 0.3, 0.82, 0.022, clothMat, 0, 0.73, 0.012, 0, { cast: false });
    for (const y of [0.34, 0.62, 0.9, 1.14]) addBox(blade, 0.36, 0.032, 0.045, woodMat, 0, y, 0, 0, { cast: false });
    rotor.add(blade);
  }
  g.add(rotor);

  let rotorAngle = 0.6 + phase;
  let rotorSpeed = 1.8;
  up.push((dt, t, b) => {
    const active = activeOf(b);
    const target = b ? (b.active ? 2.35 : 0.12) : 2.0;
    rotorSpeed += (target - rotorSpeed) * Math.min(1, dt * 1.8);
    rotorAngle += dt * rotorSpeed;
    rotor.rotation.z = rotorAngle;
    // tiny wobble in gusts, strongest when idle
    rotor.rotation.x = Math.sin(t * 0.7 + phase) * 0.015 * (1 - 0.5 * active);
  });

  return handle(g, up, [], () => ({ rotorAngle, rotorSpeed }));
}

// ================================================================== farms

function farmFence(g: THREE.Group, gap: [number, number], color: string): void {
  // perimeter at ±1.43 with a gate gap across the front (+z)
  for (const side of [-1, 1]) addFence(g, side * 1.43, -1.43, side * 1.43, 1.43, { height: 0.32, spacing: 0.5, baseY: 0, color });
  addFence(g, -1.43, -1.43, 1.43, -1.43, { height: 0.32, spacing: 0.5, baseY: 0, color });
  addFence(g, -1.43, 1.43, gap[0], 1.43, { height: 0.32, spacing: 0.5, baseY: 0, color });
  addFence(g, gap[1], 1.43, 1.43, 1.43, { height: 0.32, spacing: 0.5, baseY: 0, color });
}

export function createSheepFarm(seed: number): ModelHandle {
  const g = new THREE.Group();
  const up: ModelUpdater[] = [];
  const phase = hash2(seed, 71) * 6.28;
  const r = rng(seed * 71 + 19);
  addBox(g, 2.88, 0.1, 2.88, mat('#7fa651', { roughness: 1 }), 0, 0.05, 0, 0, { cast: false });
  // worn path and grass tufts
  addIco(g, 0.42, mat('#9c9660', { roughness: 1 }), 0.45, 0.105, 0.5, 1.15, 0.06, 0.9, 0, 0, { cast: false });
  for (let i = 0; i < 8; i++) {
    const gx = (r() - 0.5) * 2.2;
    const gz = (r() - 0.5) * 2.2;
    addCone(g, 0.045, 0.12, mat(i % 2 ? PAL.grassLight : PAL.grass), gx, 0.15, gz, 4, 0, (r() - 0.5) * 0.5, { cast: false });
  }
  farmFence(g, [-0.25, 0.5], PAL.wood);

  // lean-to shelter at the back-left
  const sx = -0.82;
  const sz = -0.92;
  for (const px of [-0.46, 0.46]) for (const pz of [-0.32, 0.32]) addBox(g, 0.065, 0.64, 0.065, mat(PAL.woodDark), sx + px, 0.1 + 0.32, sz + pz);
  addBox(g, 0.96, 0.52, 0.055, mat(PAL.plank), sx, 0.1 + 0.26, sz - 0.33);
  addGable(g, 0.84, 0.3, 1.12, mat(PAL.thatch), sx, 0.74, sz, 'x');
  // hay bales
  addCyl(g, 0.14, 0.14, 0.3, mat(PAL.wheat), sx - 0.24, 0.24, sz + 0.05, 8, 0, Math.PI / 2);
  addCyl(g, 0.12, 0.12, 0.26, mat('#d6b45e'), sx - 0.16, 0.46, sz + 0.03, 8, 0, Math.PI / 2);
  addCyl(g, 0.13, 0.13, 0.28, mat(PAL.thatch), sx + 0.27, 0.23, sz + 0.02, 8, 0, Math.PI / 2);
  // water trough
  addBox(g, 0.56, 0.13, 0.23, mat(PAL.wood), 0.62, 0.165, 0.22, 0, { cast: false });
  addBox(g, 0.48, 0.03, 0.16, mat(PAL.waterDark), 0.62, 0.235, 0.22, 0, { cast: false });
  const troughWater = addBox(g, 0.46, 0.025, 0.14, mat(PAL.water, { roughness: 0.25, metalness: 0.1, emissive: '#1f5f7a', emissiveIntensity: 0.3 }), 0.62, 0.25, 0.22, 0, { cast: false });
  addBox(g, 0.06, 0.14, 0.28, mat(PAL.woodDark), 0.32, 0.17, 0.22, 0, { cast: false });
  addBox(g, 0.06, 0.14, 0.28, mat(PAL.woodDark), 0.92, 0.17, 0.22, 0, { cast: false });

  // weather vane on the shelter roof
  const vane = new THREE.Group();
  vane.position.set(sx, 1.04, sz);
  addCyl(vane, 0.018, 0.022, 0.34, mat(PAL.iron), 0, 0.17, 0, 5, 0, 0, { cast: false });
  const vaneArm = new THREE.Group();
  vaneArm.position.y = 0.32;
  addBox(vaneArm, 0.44, 0.028, 0.028, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), 0, 0, 0, 0, { cast: false });
  addCone(vaneArm, 0.07, 0.16, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), 0.28, 0, 0, 4, 0, -Math.PI / 2, { cast: false });
  addBox(vaneArm, 0.02, 0.13, 0.03, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), -0.2, 0.04, 0, 0, { cast: false });
  addIco(vaneArm, 0.045, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), 0, 0.02, 0, 1, 1, 1, 0, 0, { cast: false });
  vane.add(vaneArm);
  g.add(vane);

  // sheep
  const specs: GrazerSpec[] = [
    { homeX: 0.18, homeZ: -0.2, rx: 0.42, rz: 0.22, speed: 0.42, phase: 0.5 + phase, baseY: 0.1 },
    { homeX: 0.56, homeZ: 0.56, rx: 0.4, rz: 0.3, speed: 0.36, phase: 1.9 + phase, baseY: 0.1 },
    { homeX: -0.2, homeZ: 0.68, rx: 0.48, rz: 0.28, speed: 0.33, phase: 3.4 + phase, baseY: 0.1 },
    { homeX: 0.1, homeZ: 1.04, rx: 0.5, rz: 0.13, speed: 0.44, phase: 5.0 + phase, baseY: 0.1 },
    { homeX: 0.78, homeZ: 0.02, rx: 0.22, rz: 0.25, speed: 0.47, phase: 2.6 + phase, baseY: 0.1 },
  ];
  const sheep: GrazerHandle[] = specs.map((s) => spawnGrazer(g, 'sheep', s));

  let smoothActive = 1;
  up.push((dt, t, b) => {
    const target = 0.3 + 0.7 * activeOf(b);
    smoothActive += (target - smoothActive) * Math.min(1, dt * 2.2);
    updateGrazers(sheep, t, smoothActive);
    vaneArm.rotation.y = phase + Math.sin(t * 0.85 + phase) * 0.75;
    troughWater.position.y = 0.252 + Math.sin(t * 2.1 + phase) * 0.006;
    troughWater.scale.x = 1 + Math.sin(t * 1.7 + phase) * 0.025;
  });

  return handle(g, up, [], () => ({ sheepX: sheep[0].group.position.x, vaneAngle: vaneArm.rotation.y, troughWaterY: troughWater.position.y }));
}

export function createCattleFarm(seed: number): ModelHandle {
  const g = new THREE.Group();
  const up: ModelUpdater[] = [];
  const phase = hash2(seed, 83) * 6.28;
  const r = rng(seed * 83 + 29);
  addBox(g, 2.88, 0.1, 2.88, mat('#8aa152', { roughness: 1 }), 0, 0.05, 0, 0, { cast: false });
  addIco(g, 0.5, mat('#a29a62', { roughness: 1 }), 0.5, 0.105, 0.2, 1.1, 0.06, 0.8, 0, 0, { cast: false });
  for (let i = 0; i < 7; i++) {
    addCone(g, 0.05, 0.14, mat(i % 2 ? PAL.grassLight : PAL.leaf), (r() - 0.5) * 2.2, 0.16, (r() - 0.5) * 2.2, 4, 0, (r() - 0.5) * 0.5, { cast: false });
  }
  farmFence(g, [0.05, 0.8], PAL.woodLight);

  // big red barn at back-left
  const bx = -0.7;
  const bz = -0.94;
  addBox(g, 1.24, 0.76, 0.82, mat('#9b553a'), bx, 0.1 + 0.38, bz);
  for (const cxs of [-1, 1]) for (const czs of [-1, 1]) addBox(g, 0.07, 0.78, 0.07, mat(PAL.cream), bx + cxs * 0.6, 0.49, bz + czs * 0.4);
  addGable(g, 1.0, 0.52, 1.4, mat(PAL.roofSlate), bx, 0.86, bz, 'x');
  addBox(g, 1.44, 0.06, 0.09, mat('#3d4652'), bx, 1.4, bz, 0, { cast: false });
  // doors with X braces and hay loft
  addBox(g, 0.54, 0.54, 0.05, mat(PAL.woodDark), bx, 0.42, bz + 0.42);
  addBox(g, 0.46, 0.46, 0.03, mat(PAL.wood), bx, 0.42, bz + 0.45, 0, { cast: false });
  for (const ang of [0.82, -0.82]) {
    const brace = addBox(g, 0.6, 0.035, 0.025, mat(PAL.cream), bx, 0.42, bz + 0.47, 0, { cast: false });
    brace.rotation.z = ang;
  }
  addBox(g, 0.28, 0.22, 0.04, mat(PAL.dark), bx, 0.96, bz + 0.41, 0, { cast: false });
  for (let i = 0; i < 4; i++) addIco(g, 0.065, mat(i % 2 ? PAL.thatch : PAL.wheat), bx - 0.1 + i * 0.07, 0.94, bz + 0.45, 1, 0.7, 0.7, 0, 0, { cast: false });
  // hay bales and feed rack
  addCyl(g, 0.14, 0.14, 0.3, mat(PAL.wheat), -0.02, 0.24, -1.02, 8, 0, Math.PI / 2);
  addCyl(g, 0.14, 0.14, 0.3, mat('#d7b45f'), 0.16, 0.24, -0.96, 8, 0, Math.PI / 2);
  addCyl(g, 0.13, 0.13, 0.28, mat(PAL.thatch), 0.07, 0.46, -0.99, 8, 0, Math.PI / 2);
  addBox(g, 0.62, 0.1, 0.22, mat(PAL.woodDark), 0.58, 0.16, 0.55, 0, { cast: false });
  for (let i = 0; i < 6; i++) addIco(g, 0.06, mat(i % 2 ? PAL.thatch : PAL.wheat), 0.34 + i * 0.09, 0.22, 0.55, 1, 0.7, 1, 0, 0, { cast: false });
  // water trough against the front-left fence
  addBox(g, 0.52, 0.12, 0.2, mat(PAL.woodDark), -0.72, 0.16, 1.18, 0, { cast: false });
  const water = addBox(g, 0.43, 0.025, 0.13, mat(PAL.water, { roughness: 0.25, metalness: 0.1, emissive: '#1f5f7a', emissiveIntensity: 0.3 }), -0.72, 0.228, 1.18, 0, { cast: false });

  // wind vane on the barn roof
  const vane = new THREE.Group();
  vane.position.set(bx, 1.4, bz);
  addCyl(vane, 0.02, 0.025, 0.36, mat(PAL.iron), 0, 0.18, 0, 5, 0, 0, { cast: false });
  const vaneArm = new THREE.Group();
  vaneArm.position.y = 0.34;
  addBox(vaneArm, 0.46, 0.03, 0.03, mat(PAL.iron), 0, 0, 0, 0, { cast: false });
  addCone(vaneArm, 0.075, 0.17, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), 0.29, 0, 0, 4, 0, -Math.PI / 2, { cast: false });
  addBox(vaneArm, 0.02, 0.15, 0.035, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), -0.21, 0.04, 0, 0, { cast: false });
  addIco(vaneArm, 0.045, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), 0, 0.02, 0, 1, 1, 1, 0, 0, { cast: false });
  vane.add(vaneArm);
  g.add(vane);

  // cattle
  const specs: GrazerSpec[] = [
    { homeX: 0.48, homeZ: 0.1, rx: 0.46, rz: 0.26, speed: 0.24, phase: 0.4 + phase, baseY: 0.1 },
    { homeX: 0.62, homeZ: 0.82, rx: 0.36, rz: 0.22, speed: 0.21, phase: 2.5 + phase, baseY: 0.1 },
    { homeX: -0.3, homeZ: 0.55, rx: 0.52, rz: 0.3, speed: 0.19, phase: 4.3 + phase, baseY: 0.1 },
  ];
  const cows: GrazerHandle[] = specs.map((s) => spawnGrazer(g, 'cow', s));

  let smoothActive = 1;
  up.push((dt, t, b) => {
    const target = 0.3 + 0.7 * activeOf(b);
    smoothActive += (target - smoothActive) * Math.min(1, dt * 2.2);
    updateGrazers(cows, t, smoothActive);
    vaneArm.rotation.y = phase * 0.5 + Math.sin(t * 0.7 + phase) * 0.8;
    water.position.y = 0.23 + Math.sin(t * 2.0 + phase) * 0.006;
  });

  return handle(g, up, [], () => ({ cowX: cows[0].group.position.x, vaneAngle: vaneArm.rotation.y, waterY: water.position.y }));
}

export function createPigFarm(seed: number): ModelHandle {
  const g = new THREE.Group();
  const up: ModelUpdater[] = [];
  const phase = hash2(seed, 97) * 6.28;
  const r = rng(seed * 97 + 37);
  addBox(g, 2.88, 0.1, 2.88, mat('#7d844f', { roughness: 1 }), 0, 0.05, 0, 0, { cast: false });
  // mud wallows
  addIco(g, 0.52, mat(PAL.mud, { roughness: 0.35, metalness: 0.05 }), 0.34, 0.11, 0.46, 1.25, 0.08, 0.92, 0, 0, { cast: false });
  addIco(g, 0.34, mat(PAL.mud, { roughness: 0.35, metalness: 0.05 }), 0.76, 0.112, 0.78, 1.1, 0.08, 0.85, 0, 0, { cast: false });
  addIco(g, 0.26, mat(PAL.soilDark, { roughness: 0.35, metalness: 0.05 }), 0.05, 0.115, 0.95, 1.15, 0.1, 0.8, 0, 0, { cast: false });
  for (let i = 0; i < 6; i++) {
    addCone(g, 0.045, 0.12, mat(i % 2 ? PAL.leaf : PAL.grassDark), (r() - 0.5) * 2.2, 0.15, (r() - 0.2) * 2.2, 4, 0, (r() - 0.5) * 0.5, { cast: false });
  }
  farmFence(g, [-0.1, 0.55], PAL.woodDark);

  // pigsty lean-to at back-left
  const sx = -0.78;
  const sz = -0.98;
  for (const px of [-0.48, 0.48]) for (const pz of [-0.34, 0.34]) addBox(g, 0.07, 0.62, 0.07, mat(PAL.woodDark), sx + px, 0.1 + 0.31, sz + pz);
  addBox(g, 0.98, 0.46, 0.055, mat(PAL.plank), sx, 0.1 + 0.23, sz - 0.35);
  addBox(g, 0.055, 0.46, 0.7, mat(PAL.plank), sx - 0.49, 0.1 + 0.23, sz);
  addGable(g, 0.9, 0.34, 1.2, mat(PAL.thatch), sx, 0.72, sz, 'x');
  for (let i = 0; i < 3; i++) addIco(g, 0.11, mat(i % 2 ? PAL.thatch : PAL.wheat), sx - 0.25 + i * 0.22, 0.16, sz - 0.06, 1.2, 0.55, 1, 0, 0, { cast: false });
  // feed trough
  addBox(g, 0.58, 0.11, 0.21, mat(PAL.woodDark), 0.72, 0.16, 1.16, 0, { cast: false });
  addBox(g, 0.48, 0.025, 0.13, mat('#8d6c3c'), 0.72, 0.222, 1.16, 0, { cast: false });

  // pinwheel on the sty corner
  addCyl(g, 0.02, 0.025, 1.36, mat(PAL.woodDark), -0.24, 0.1 + 0.68, -0.64, 5, 0, 0, { cast: false });
  const pinwheel = new THREE.Group();
  pinwheel.position.set(-0.24, 1.45, -0.6);
  addCyl(pinwheel, 0.045, 0.045, 0.05, mat(PAL.gold), 0, 0, 0, 8, Math.PI / 2, 0, { cast: false });
  const pinColors = [PAL.red, PAL.yellow, PAL.teal, PAL.cream];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    addBox(pinwheel, 0.11, 0.15, 0.02, mat(pinColors[i]), Math.cos(a + 0.78) * 0.115, Math.sin(a + 0.78) * 0.115, 0.01, 0, { cast: false });
  }
  addIco(pinwheel, 0.045, mat(PAL.gold, { metalness: 0.3, roughness: 0.5 }), 0, 0, 0.04, 1, 1, 1, 0, 0, { cast: false });
  g.add(pinwheel);

  // pigs and piglets
  const specs: Array<[GrazerSpec, 'pig' | 'piglet']> = [
    [{ homeX: 0.26, homeZ: 0.4, rx: 0.42, rz: 0.27, speed: 0.3, phase: 0.3 + phase, baseY: 0.1 }, 'pig'],
    [{ homeX: 0.16, homeZ: 0.95, rx: 0.46, rz: 0.14, speed: 0.26, phase: 2.8 + phase, baseY: 0.1 }, 'pig'],
    [{ homeX: 0.44, homeZ: 0.56, rx: 0.17, rz: 0.11, speed: 0.65, phase: 1.2 + phase, baseY: 0.1 }, 'piglet'],
    [{ homeX: 0.08, homeZ: 0.72, rx: 0.16, rz: 0.1, speed: 0.72, phase: 4.0 + phase, baseY: 0.1 }, 'piglet'],
    [{ homeX: 0.56, homeZ: 0.82, rx: 0.18, rz: 0.1, speed: 0.6, phase: 5.1 + phase, baseY: 0.1 }, 'piglet'],
  ];
  const pigs: GrazerHandle[] = specs.map(([spec, kind]) => spawnGrazer(g, kind, spec));

  let smoothActive = 1;
  let spinAngle = phase;
  up.push((dt, t, b) => {
    const target = 0.3 + 0.7 * activeOf(b);
    smoothActive += (target - smoothActive) * Math.min(1, dt * 2.2);
    updateGrazers(pigs, t, smoothActive);
    spinAngle += dt * (0.4 + 2.0 * smoothActive);
    pinwheel.rotation.z = spinAngle;
  });

  return handle(g, up, [], () => ({ pigX: pigs[0].group.position.x, pinwheelAngle: spinAngle }));
}
