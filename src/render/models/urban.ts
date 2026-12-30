import * as THREE from 'three';
import {
  PAL, BASE, mat, addBox, addCyl, addCone, addIco, addGable, addPlinth, addBeamFrame, torusGeo, hash2,
} from '../prims';
import {
  makeFlag, makeBunting, makeSmoke, makeVillager, walkEllipse, addProduceCrate, addCrate, addSack,
  type VillagerRig, type FlagHandle, type BuntingHandle, type SmokeHandle,
} from '../fx';
import { handle, activeOf, type ModelHandle, type ModelUpdater } from './base';

// ------------------------------------------------------------------ helpers

/** Striped fabric awning sloping from the back edge down to the front (+Z). */
function addAwning(parent: THREE.Object3D, x0: number, x1: number, zBack: number, zFront: number, yBack: number, yFront: number, colors: string[], stripes: number, valance = true): THREE.Group {
  const grp = new THREE.Group();
  const sw = (x1 - x0) / stripes;
  const dz = zFront - zBack;
  const dy = yBack - yFront;
  const len = Math.hypot(dz, dy);
  const ang = Math.atan2(dy, dz);
  const cz = (zBack + zFront) / 2;
  const cy = (yBack + yFront) / 2;
  for (let i = 0; i < stripes; i++) {
    const color = colors[i % colors.length];
    const sx = x0 + sw * (i + 0.5);
    const stripe = addBox(grp, sw + 0.004, 0.035, len, mat(color, { roughness: 0.95, side: THREE.DoubleSide }), sx, cy, cz);
    stripe.rotation.x = ang;
    if (valance) {
      addBox(grp, sw * 0.92, 0.085, 0.022, mat(color, { roughness: 0.95, side: THREE.DoubleSide }), sx, yFront - 0.05, zFront + 0.012, 0, { cast: false });
    }
  }
  parent.add(grp);
  return grp;
}

function waveArm(rig: VillagerRig, side: 'L' | 'R', t: number, act: number, phase: number, lift = -1.95, amp = 0.32, speed = 5.0): void {
  const arm = side === 'L' ? rig.armL : rig.armR;
  arm.rotation.x = lift + Math.sin(t * speed + phase) * amp * (0.35 + 0.65 * act);
  arm.rotation.z = (side === 'L' ? 1 : -1) * (0.22 + Math.sin(t * speed * 0.5 + phase) * 0.12 * act);
}

// ================================================================== bakery

export function createBakery(seed: number): ModelHandle {
  const g = new THREE.Group();
  const up: ModelUpdater[] = [];
  const disposers: Array<() => void> = [];
  const phase = hash2(seed, 101) * 6.28;
  addPlinth(g, 1.92, 1.9, mat(PAL.stoneWarm));

  // shop body
  const cx = -0.14;
  const cz = -0.3;
  addBox(g, 1.46, 0.24, 1.0, mat(PAL.stone), cx, BASE + 0.12, cz);
  addBox(g, 1.46, 0.72, 1.0, mat(PAL.plaster), cx, BASE + 0.24 + 0.36, cz);
  addBeamFrame(g, cx, BASE + 0.24, 1.09, cz + 0.51, 1.4, { verticals: 3 });
  for (const sx of [-1, 1]) addBox(g, 0.07, 0.95, 0.07, mat(PAL.woodDark), cx + sx * 0.72, 0.62, cz + 0.48, 0, { cast: false });
  addBox(g, 1.5, 0.06, 1.04, mat(PAL.woodDark), cx, 1.06, cz, 0, { cast: false });
  addGable(g, 1.34, 0.62, 1.78, mat(PAL.roofOrange), cx, 1.09, cz, 'x');
  addBox(g, 1.82, 0.065, 0.1, mat(PAL.roofDark), cx, 1.7, cz, 0, { cast: false });

  // chimney
  addBox(g, 0.24, 0.62, 0.24, mat('#b08a6d'), 0.36, 1.56, -0.52);
  addBox(g, 0.31, 0.075, 0.31, mat(PAL.stoneDark), 0.36, 1.9, -0.52);
  const smoke = makeSmoke({ size: 0.135, rise: 1.05, count: 6, drift: 0.3, phase });
  smoke.group.position.set(0.36, 1.95, -0.52);
  g.add(smoke.group);

  // display window with loaves and a door
  const winOn = mat(PAL.windowOn, { emissive: '#ffb347', emissiveIntensity: 1.3, roughness: 0.5 });
  addBox(g, 0.54, 0.38, 0.045, mat(PAL.woodDark), -0.44, 0.86, cz + 0.515, 0, { cast: false });
  addBox(g, 0.45, 0.29, 0.05, winOn, -0.44, 0.86, cz + 0.53, 0, { cast: false });
  addBox(g, 0.025, 0.29, 0.02, mat(PAL.woodDark), -0.44, 0.86, cz + 0.56, 0, { cast: false });
  addBox(g, 0.45, 0.025, 0.02, mat(PAL.woodDark), -0.44, 0.86, cz + 0.56, 0, { cast: false });
  addBox(g, 0.5, 0.035, 0.08, mat(PAL.wood), -0.44, 0.68, cz + 0.59, 0, { cast: false });
  for (let i = 0; i < 3; i++) addIco(g, 0.06, mat(i === 1 ? '#d59a52' : '#c88a43'), -0.58 + i * 0.13, 0.73, cz + 0.6, 1.25, 0.8, 0.9, 0, 0, { cast: false });
  addBox(g, 0.27, 0.5, 0.055, mat(PAL.woodDark), 0.3, BASE + 0.25, cz + 0.515);
  addBox(g, 0.21, 0.42, 0.025, mat(PAL.wood), 0.3, BASE + 0.23, cz + 0.55, 0, { cast: false });
  addIco(g, 0.026, mat(PAL.gold), 0.37, BASE + 0.24, cz + 0.575, 1, 1, 1, 0, 0, { cast: false });

  // striped awning over door and bread table
  addAwning(g, -0.18, 0.6, 0.24, 0.7, 1.04, 0.88, [PAL.red, PAL.cream], 4);
  for (const px of [-0.16, 0.58]) addBox(g, 0.045, 0.76, 0.045, mat(PAL.woodDark), px, BASE + 0.38, 0.66);

  // stone oven with glowing mouth
  addBox(g, 0.54, 0.4, 0.44, mat(PAL.stoneWarm), -0.6, BASE + 0.2, 0.52);
  addIco(g, 0.27, mat('#b58f75'), -0.6, BASE + 0.4, 0.52, 1.05, 0.78, 0.95);
  addBox(g, 0.11, 0.24, 0.11, mat(PAL.stoneWarm), -0.6, BASE + 0.7, 0.46, 0, { cast: false });
  addBox(g, 0.28, 0.2, 0.07, mat(PAL.dark), -0.6, BASE + 0.25, 0.745);
  const glowMat = mat('#ff9d3c', { emissive: '#ff8a2a', emissiveIntensity: 1.2, unique: true });
  const glow = addBox(g, 0.21, 0.14, 0.045, glowMat, -0.6, BASE + 0.25, 0.77, 0, { cast: false });
  const ovenLight = new THREE.PointLight('#ff9a3c', 0.5, 2.3, 2);
  ovenLight.position.set(-0.6, BASE + 0.35, 0.9);
  g.add(ovenLight);
  addBox(g, 0.34, 0.035, 0.08, mat(PAL.stoneDark), -0.6, BASE + 0.37, 0.76, 0, { cast: false });
  // peels / logs by the oven
  addCyl(g, 0.035, 0.035, 0.32, mat(PAL.wood), -0.82, BASE + 0.035, 0.78, 6, 0, Math.PI / 2, { cast: false });
  addCyl(g, 0.035, 0.035, 0.3, mat(PAL.woodDark), -0.8, BASE + 0.09, 0.82, 6, 0, Math.PI / 2, { cast: false });

  // baker's table, rolling pin, loaves, baker
  addBox(g, 0.56, 0.055, 0.28, mat(PAL.woodLight), 0.4, BASE + 0.34, 0.64);
  for (const lx of [-1, 1]) for (const lz of [-1, 1]) addBox(g, 0.04, 0.34, 0.04, mat(PAL.woodDark), 0.4 + lx * 0.23, BASE + 0.17, 0.64 + lz * 0.1, 0, { cast: false });
  addIco(g, 0.085, mat('#f0deb8'), 0.28, BASE + 0.39, 0.64, 1.25, 0.62, 1.0);
  const pin = new THREE.Group();
  addCyl(pin, 0.036, 0.036, 0.24, mat(PAL.woodLight), 0, 0, 0, 8, 0, Math.PI / 2);
  addCyl(pin, 0.017, 0.017, 0.07, mat(PAL.woodDark), -0.155, 0, 0, 6, 0, Math.PI / 2, { cast: false });
  addCyl(pin, 0.017, 0.017, 0.07, mat(PAL.woodDark), 0.155, 0, 0, 6, 0, Math.PI / 2, { cast: false });
  pin.position.set(0.28, BASE + 0.45, 0.64);
  g.add(pin);
  for (let i = 0; i < 3; i++) addIco(g, 0.065, mat(i % 2 ? '#d59a52' : '#c88a43'), 0.5 + i * 0.07, BASE + 0.405, 0.63 + (i % 2) * 0.03, 1.35, 0.8, 0.85, 0, 0, { cast: false });

  const baker = makeVillager({ tunic: '#8b5a3c', apron: PAL.cream, hat: PAL.cream, hood: false, scale: 0.96 });
  baker.group.position.set(0.4, BASE, 0.35);
  g.add(baker.group);

  // hanging sign
  addBox(g, 0.035, 0.035, 0.36, mat(PAL.woodDark), 0.64, 1.1, 0.4, 0, { cast: false });
  const sign = new THREE.Group();
  sign.position.set(0.64, 1.09, 0.56);
  addBox(sign, 0.018, 0.12, 0.018, mat(PAL.woodDark), -0.1, -0.06, 0, 0, { cast: false });
  addBox(sign, 0.018, 0.12, 0.018, mat(PAL.woodDark), 0.1, -0.06, 0, 0, { cast: false });
  addBox(sign, 0.28, 0.22, 0.04, mat(PAL.wood), 0, -0.23, 0);
  addIco(sign, 0.075, mat('#e0a356'), 0, -0.23, 0.032, 1.25, 0.75, 0.45, 0, 0, { cast: false });
  addBox(sign, 0.3, 0.04, 0.05, mat(PAL.woodDark), 0, -0.12, 0, 0, { cast: false });
  g.add(sign);

  // roof flag
  const flag = makeFlag(PAL.red, { w: 0.44, h: 0.26, poleH: 0.86, phase: 0.9 });
  flag.group.position.set(-0.62, 1.67, cz);
  g.add(flag.group);
  disposers.push(flag.dispose);

  let act = 1;
  up.push((dt, t, b) => {
    const target = activeOf(b);
    act += (target - act) * Math.min(1, dt * 2.4);
    smoke.update(dt, 0.06 + 0.94 * act);
    const pulse = 0.5 + 0.5 * Math.sin(t * 6.2 + phase);
    glowMat.emissiveIntensity = 0.25 + act * (1.25 + pulse * 0.65);
    ovenLight.intensity = 0.15 + act * (1.6 + pulse * 0.8);
    const roll = Math.sin(t * 4.4 + phase) * act;
    pin.position.x = 0.28 + roll * 0.085;
    pin.rotation.x = -roll * 2.4;
    baker.body.position.y = Math.sin(t * 8.8 + phase) * 0.012 * act;
    baker.body.rotation.x = 0.12 * act + Math.sin(t * 4.4 + phase) * 0.05 * act;
    baker.armL.rotation.x = -1.0 + roll * 0.28;
    baker.armR.rotation.x = -1.0 + roll * 0.28;
    sign.rotation.x = Math.sin(t * 1.9 + phase) * (0.06 + 0.08 * act);
    flag.update(dt, 0.35 + 0.65 * act);
  });

  return handle(g, up, disposers, () => ({
    pinX: pin.position.x, ovenGlow: glowMat.emissiveIntensity, bakerArm: baker.armL.rotation.x,
    flagZ: flag.cloth.geometry.attributes.position.getZ(20), smokeVisible: smoke.group.children[0].visible,
  }));
}

// ================================================================== slaughterhouse

export function createSlaughterhouse(seed: number): ModelHandle {
  const g = new THREE.Group();
  const up: ModelUpdater[] = [];
  const phase = hash2(seed, 113) * 6.28;
  addPlinth(g, 1.92, 1.9, mat(PAL.stone));

  // stone-and-plaster butchery
  const cz = -0.32;
  addBox(g, 1.5, 0.3, 1.0, mat(PAL.stoneDark), 0, BASE + 0.15, cz);
  addBox(g, 1.46, 0.62, 0.96, mat(PAL.plasterWarm), 0, BASE + 0.3 + 0.31, cz);
  addBeamFrame(g, 0, BASE + 0.3, 1.05, cz + 0.495, 1.4, { verticals: 3 });
  addBox(g, 1.5, 0.06, 1.0, mat(PAL.woodDark), 0, 1.04, cz, 0, { cast: false });
  addGable(g, 1.32, 0.58, 1.8, mat('#74443a'), 0, 1.05, cz, 'x');
  addBox(g, 1.84, 0.06, 0.1, mat('#4d2f29'), 0, 1.62, cz, 0, { cast: false });
  // chimney
  addBox(g, 0.2, 0.52, 0.2, mat(PAL.stone), -0.42, 1.5, -0.56);
  addBox(g, 0.27, 0.07, 0.27, mat(PAL.stoneDark), -0.42, 1.8, -0.56);
  const smoke = makeSmoke({ size: 0.115, rise: 0.95, count: 5, phase: phase + 0.6 });
  smoke.group.position.set(-0.42, 1.85, -0.56);
  g.add(smoke.group);

  // door, window
  addBox(g, 0.25, 0.47, 0.055, mat(PAL.woodDark), 0.46, BASE + 0.235, cz + 0.49);
  addBox(g, 0.19, 0.4, 0.025, mat(PAL.wood), 0.46, BASE + 0.22, cz + 0.525, 0, { cast: false });
  addIco(g, 0.025, mat(PAL.gold), 0.39, BASE + 0.22, cz + 0.55, 1, 1, 1, 0, 0, { cast: false });
  const winOn = mat(PAL.windowOn, { emissive: '#ffb347', emissiveIntensity: 1.15, roughness: 0.5 });
  addBox(g, 0.23, 0.25, 0.04, mat(PAL.woodDark), -0.38, 0.84, cz + 0.492, 0, { cast: false });
  addBox(g, 0.16, 0.18, 0.05, winOn, -0.38, 0.84, cz + 0.505, 0, { cast: false });

  // rail with hooks for hanging cuts
  for (const px of [0.14, 0.76]) addBox(g, 0.06, 0.98, 0.06, mat(PAL.woodDark), px, BASE + 0.49, 0.5);
  addBox(g, 0.7, 0.055, 0.06, mat(PAL.wood), 0.45, 1.1, 0.5);
  const cuts: THREE.Group[] = [];
  const cutColors = ['#b84c3d', '#d08a7a', '#a84337'];
  for (let i = 0; i < 3; i++) {
    const cg = new THREE.Group();
    cg.position.set(0.27 + i * 0.18, 1.07, 0.5);
    addBox(cg, 0.022, 0.15, 0.022, mat('#b89b6b'), 0, -0.075, 0, 0, { cast: false });
    addIco(cg, 0.092, mat(cutColors[i]), 0, -0.25, 0, 0.95, 1.35, 0.72);
    addCyl(cg, 0.026, 0.026, 0.09, mat(PAL.cream), 0, -0.08, 0, 6, 0, 0, { cast: false });
    addIco(cg, 0.045, mat(i === 1 ? '#e7c9b8' : '#d9a08f'), 0.02, -0.4, 0.02, 1, 0.8, 1, 0, 0, { cast: false });
    g.add(cg);
    cuts.push(cg);
  }

  // chopping block and cleaver
  addCyl(g, 0.22, 0.24, 0.3, mat(PAL.wood), -0.58, BASE + 0.15, 0.6, 9);
  addCyl(g, 0.21, 0.21, 0.035, mat(PAL.woodLight), -0.58, BASE + 0.315, 0.6, 9, 0, 0, { cast: false });
  addBox(g, 0.12, 0.035, 0.07, mat('#c76455'), -0.58, BASE + 0.35, 0.6, 0.3, { cast: false });
  const cleaver = new THREE.Group();
  cleaver.position.set(-0.34, BASE + 0.54, 0.6);
  addBox(cleaver, 0.28, 0.05, 0.06, mat(PAL.woodDark), -0.12, 0, 0);
  addBox(cleaver, 0.19, 0.17, 0.035, mat(PAL.silver, { roughness: 0.35, metalness: 0.55 }), -0.3, -0.085, 0);
  addIco(cleaver, 0.032, mat(PAL.silver, { roughness: 0.35, metalness: 0.55 }), -0.395, -0.03, 0.025, 1, 1, 0.5, 0, 0, { cast: false });
  g.add(cleaver);

  // butcher
  const butcher = makeVillager({ tunic: '#6b4638', apron: PAL.cream, hat: PAL.white, hood: false, scale: 0.98 });
  butcher.group.position.set(-0.1, BASE, 0.62);
  butcher.group.rotation.y = -Math.PI / 2;
  g.add(butcher.group);

  let act = 1;
  up.push((dt, t, b) => {
    const target = activeOf(b);
    act += (target - act) * Math.min(1, dt * 2.4);
    smoke.update(dt, 0.05 + 0.95 * act);
    for (let i = 0; i < cuts.length; i++) {
      const c = cuts[i];
      c.rotation.z = Math.sin(t * 1.55 + i * 1.4 + phase) * 0.13 * (0.45 + 0.55 * act);
      c.rotation.x = Math.sin(t * 1.1 + i * 2.0 + phase) * 0.07 * (0.45 + 0.55 * act);
    }
    const swing = 0.5 + 0.5 * Math.sin(t * 5.4 + phase);
    const chop = -0.52 + swing * 0.72 * (0.25 + 0.75 * act);
    cleaver.rotation.z = chop;
    butcher.body.position.y = Math.sin(t * 10.8 + phase) * 0.01 * act;
    butcher.armL.rotation.x = -0.95 + swing * 0.55 * act;
    butcher.armR.rotation.x = -0.95 + swing * 0.55 * act;
  });

  return handle(g, up, [], () => ({
    cleaverAngle: cleaver.rotation.z, cutAngle: cuts[0].rotation.z, smokeVisible: smoke.group.children[0].visible,
  }));
}

// ================================================================== general store

export function createGeneralStore(seed: number): ModelHandle {
  const g = new THREE.Group();
  const up: ModelUpdater[] = [];
  const disposers: Array<() => void> = [];
  const phase = hash2(seed, 131) * 6.28;
  addPlinth(g, 1.92, 1.9, mat(PAL.stoneWarm));

  // shop body at the back
  const cz = -0.42;
  addBox(g, 1.56, 0.24, 0.9, mat(PAL.stone), 0, BASE + 0.12, cz);
  addBox(g, 1.56, 0.72, 0.9, mat(PAL.plaster), 0, BASE + 0.24 + 0.36, cz);
  addBeamFrame(g, 0, BASE + 0.24, 1.09, cz + 0.46, 1.5, { verticals: 3 });
  addBox(g, 1.6, 0.06, 0.94, mat(PAL.woodDark), 0, 1.06, cz, 0, { cast: false });
  addGable(g, 1.14, 0.54, 1.84, mat(PAL.roofTeal), 0, 1.08, cz, 'x');
  addBox(g, 1.86, 0.06, 0.1, mat('#34524f'), 0, 1.61, cz, 0, { cast: false });
  // small warm window on the left of the facade
  const winOn = mat(PAL.windowOn, { emissive: '#ffb347', emissiveIntensity: 1.15, roughness: 0.5 });
  addBox(g, 0.26, 0.26, 0.04, mat(PAL.woodDark), -0.54, 0.82, cz + 0.46, 0, { cast: false });
  addBox(g, 0.18, 0.18, 0.05, winOn, -0.54, 0.82, cz + 0.472, 0, { cast: false });
  addBox(g, 0.24, 0.46, 0.05, mat(PAL.woodDark), 0.52, BASE + 0.23, cz + 0.46, 0, { cast: false });
  addBox(g, 0.18, 0.4, 0.025, mat(PAL.wood), 0.52, BASE + 0.22, cz + 0.492, 0, { cast: false });

  // counter and goods
  addBox(g, 1.4, 0.38, 0.28, mat(PAL.plank), 0, BASE + 0.19, 0.5);
  addBox(g, 1.48, 0.06, 0.33, mat(PAL.woodLight), 0, BASE + 0.41, 0.5);
  for (const px of [-0.48, 0, 0.48]) addBox(g, 0.03, 0.34, 0.025, mat(PAL.woodDark), px, BASE + 0.19, 0.65, 0, { cast: false });
  const goodsY = BASE + 0.44;
  const kinds: Array<'bread' | 'veg' | 'fruit' | 'grain'> = ['bread', 'veg', 'fruit', 'grain'];
  const goods: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const c = addProduceCrate(g, -0.51 + i * 0.34, goodsY, 0.5, kinds[i], 0.29, 0.23);
    goods.push(c);
  }

  // striped awning
  addAwning(g, -0.8, 0.8, 0.06, 0.7, 1.05, 0.9, [PAL.teal, PAL.cream], 6);
  for (const px of [-0.76, 0.76]) addBox(g, 0.045, 0.76, 0.045, mat(PAL.woodDark), px, BASE + 0.38, 0.66);

  // merchant and bunting
  const merchant = makeVillager({ tunic: PAL.teal, apron: PAL.cream, hat: PAL.woodDark, scale: 0.97 });
  merchant.group.position.set(0.02, BASE, 0.2);
  g.add(merchant.group);
  const bunting: BuntingHandle = makeBunting([PAL.red, PAL.cream, PAL.gold, PAL.teal], { width: 1.36, count: 8, flagW: 0.15, flagH: 0.16, phase: 0.4 });
  bunting.group.position.set(0, 1.14, 0.28);
  g.add(bunting.group);

  // hanging sign on the awning edge
  const sign = new THREE.Group();
  sign.position.set(-0.55, 0.9, 0.74);
  addBox(sign, 0.016, 0.11, 0.016, mat(PAL.woodDark), -0.09, -0.055, 0, 0, { cast: false });
  addBox(sign, 0.016, 0.11, 0.016, mat(PAL.woodDark), 0.09, -0.055, 0, 0, { cast: false });
  addBox(sign, 0.28, 0.22, 0.04, mat(PAL.wood), 0, -0.22, 0);
  addIco(sign, 0.07, mat(PAL.gold), 0, -0.22, 0.032, 1, 1, 0.5, 0, 0, { cast: false });
  addCone(sign, 0.055, 0.1, mat(PAL.green), 0, -0.25, 0.04, 5, 0, 0, { cast: false });
  g.add(sign);

  // shoppers
  const walker = makeVillager({ tunic: '#8f5d86', hat: PAL.cream, scale: 0.92 });
  walker.group.position.set(0, 0.04, 0.82);
  g.add(walker.group);
  const stander = makeVillager({ tunic: '#b08a3e', hat: '#5d4630', hood: true, scale: 0.9 });
  stander.group.position.set(0.56, 0.05, 0.8);
  stander.group.rotation.y = Math.PI - 0.25;
  g.add(stander.group);

  // roof flag
  const flag = makeFlag(PAL.teal, { w: 0.44, h: 0.26, poleH: 0.86, phase: 1.3 });
  flag.group.position.set(-0.6, 1.58, cz);
  g.add(flag.group);
  disposers.push(flag.dispose);

  let act = 1;
  up.push((dt, t, b) => {
    const target = activeOf(b);
    act += (target - act) * Math.min(1, dt * 2.4);
    flag.update(dt, 0.4 + 0.6 * act);
    bunting.update(t, 0.4 + 0.6 * act);
    sign.rotation.x = Math.sin(t * 1.8 + phase) * (0.06 + 0.09 * act);
    for (let i = 0; i < goods.length; i++) goods[i].position.y = goodsY + Math.sin(t * 2.3 + i * 1.15) * 0.008 * (0.4 + 0.6 * act);
    merchant.body.position.y = Math.sin(t * 4.2 + phase) * 0.01 * act;
    waveArm(merchant, 'R', t, act, phase, -1.9, 0.35, 5.2);
    merchant.armL.rotation.x = -0.55 + Math.sin(t * 2.1 + phase) * 0.1;
    walkEllipse(walker, 0.0, 0.8, 0.52, 0.075, 0.72, 0.4 + phase, t, act, 0.045, 0.02);
    stander.body.position.y = Math.sin(t * 3.3 + phase) * 0.008;
    stander.armL.rotation.x = -0.3 + Math.sin(t * 2.0 + phase) * 0.12;
  });

  return handle(g, up, disposers, () => ({
    flagZ: flag.cloth.geometry.attributes.position.getZ(20), signAngle: sign.rotation.x, goodsY: goods[0].position.y,
    merchantArm: merchant.armR.rotation.x, shopperX: walker.group.position.x,
  }));
}

// ================================================================== meat market

export function createMeatMarket(seed: number): ModelHandle {
  const g = new THREE.Group();
  const up: ModelUpdater[] = [];
  const disposers: Array<() => void> = [];
  const phase = hash2(seed, 149) * 6.28;
  addPlinth(g, 1.92, 1.9, mat(PAL.stone));

  const cz = -0.42;
  addBox(g, 1.54, 0.3, 0.88, mat(PAL.stoneDark), 0, BASE + 0.15, cz);
  addBox(g, 1.5, 0.68, 0.84, mat(PAL.plasterWarm), 0, BASE + 0.3 + 0.34, cz);
  addBeamFrame(g, 0, BASE + 0.3, 1.11, cz + 0.43, 1.44, { verticals: 3 });
  addBox(g, 1.58, 0.06, 0.88, mat(PAL.woodDark), 0, 1.1, cz, 0, { cast: false });
  addGable(g, 1.12, 0.56, 1.84, mat('#6a3d36'), 0, 1.1, cz, 'x');
  addBox(g, 1.86, 0.06, 0.1, mat('#4d2a25'), 0, 1.65, cz, 0, { cast: false });

  // red striped awning
  addAwning(g, -0.82, 0.82, 0.06, 0.74, 1.06, 0.93, [PAL.red, PAL.cream], 6);
  for (const px of [-0.77, 0.77]) addBox(g, 0.05, 0.79, 0.05, mat(PAL.woodDark), px, BASE + 0.395, 0.7);

  // counter with cutting board and meat
  addBox(g, 1.34, 0.38, 0.26, mat(PAL.woodDark), 0, BASE + 0.19, 0.5);
  addBox(g, 1.42, 0.06, 0.31, mat(PAL.woodLight), 0, BASE + 0.41, 0.5);
  addBox(g, 0.62, 0.04, 0.24, mat('#d9b98a'), -0.3, BASE + 0.46, 0.5, 0, { cast: false });
  addIco(g, 0.085, mat('#b84c3d'), -0.42, BASE + 0.53, 0.5, 1.25, 0.7, 0.95);
  addIco(g, 0.075, mat('#cf7d6d'), -0.18, BASE + 0.525, 0.52, 1.15, 0.7, 0.9);
  addCyl(g, 0.02, 0.02, 0.16, mat(PAL.woodDark), 0.05, BASE + 0.5, 0.52, 5, 0, Math.PI / 2, { cast: false });
  addBox(g, 0.13, 0.1, 0.025, mat(PAL.silver), 0.11, BASE + 0.5, 0.54, 0, { cast: false });

  // rail with hams and sausages
  addBox(g, 1.5, 0.055, 0.055, mat(PAL.woodDark), 0, 1.02, 0.72, 0, { cast: false });
  const cuts: THREE.Group[] = [];
  const cutColors = ['#b84c3d', '#d18b7c', '#b05242', '#c97562'];
  for (let i = 0; i < 4; i++) {
    const cg = new THREE.Group();
    cg.position.set(-0.54 + i * 0.36, 0.99, 0.72);
    addBox(cg, 0.02, 0.13, 0.02, mat('#c5a877'), 0, -0.065, 0, 0, { cast: false });
    if (i === 1 || i === 3) {
      for (let k = 0; k < 3; k++) addCyl(cg, 0.038, 0.045, 0.11, mat(cutColors[i]), 0, -0.17 - k * 0.1, 0, 6, 0, 0, { cast: false });
    } else {
      addIco(cg, 0.09, mat(cutColors[i]), 0, -0.24, 0, 1.0, 1.35, 0.72);
      addCyl(cg, 0.025, 0.025, 0.08, mat(PAL.cream), 0, -0.07, 0, 6, 0, 0, { cast: false });
    }
    g.add(cg);
    cuts.push(cg);
  }

  // brazier at the front-right
  const brazier = new THREE.Group();
  brazier.position.set(0.62, 0.04, 0.8);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const leg = addBox(brazier, 0.035, 0.28, 0.035, mat(PAL.iron), Math.cos(a) * 0.11, 0.13, Math.sin(a) * 0.11, -a, { cast: false });
    leg.rotation.z = Math.cos(a) * 0.3;
  }
  addCyl(brazier, 0.15, 0.09, 0.11, mat(PAL.iron, { roughness: 0.55, metalness: 0.35 }), 0, 0.27, 0, 8);
  for (let i = 0; i < 4; i++) addIco(brazier, 0.045, mat(i % 2 ? PAL.coal : '#d1582f', { emissive: i % 2 ? undefined : '#ff6a25', emissiveIntensity: 0.9 }), Math.cos(i * 1.7) * 0.07, 0.335, Math.sin(i * 1.7) * 0.07, 1, 0.7, 1, 0, 0, { cast: false });
  const bFlame = new THREE.Group();
  bFlame.position.set(0, 0.36, 0);
  addCone(bFlame, 0.085, 0.22, mat(PAL.flame, { emissive: PAL.flame, emissiveIntensity: 1.2 }), 0, 0.09, 0, 5, 0, 0, { cast: false });
  addCone(bFlame, 0.045, 0.15, mat(PAL.flameCore, { emissive: PAL.flameCore, emissiveIntensity: 1.6 }), 0, 0.08, 0.012, 5, 0, 0, { cast: false });
  brazier.add(bFlame);
  g.add(brazier);
  const smoke = makeSmoke({ size: 0.075, rise: 0.6, count: 4, spread: 0.05, phase });
  smoke.group.position.set(0.62, 0.54, 0.8);
  g.add(smoke.group);

  // vendor and shoppers
  const vendor = makeVillager({ tunic: PAL.red, apron: PAL.cream, hat: PAL.white, scale: 0.96 });
  vendor.group.position.set(-0.18, BASE, 0.2);
  g.add(vendor.group);
  const walker = makeVillager({ tunic: '#5d7a49', hat: PAL.woodDark, scale: 0.92 });
  walker.group.position.set(0, 0.04, 0.84);
  g.add(walker.group);
  const stander = makeVillager({ tunic: '#41648a', hat: PAL.cream, hood: true, scale: 0.9 });
  stander.group.position.set(0.28, 0.05, 0.84);
  stander.group.rotation.y = Math.PI - 0.3;
  g.add(stander.group);

  // roof flag
  const flag = makeFlag(PAL.red, { w: 0.42, h: 0.25, poleH: 0.84, phase: 2.1 });
  flag.group.position.set(-0.6, 1.62, cz);
  g.add(flag.group);
  disposers.push(flag.dispose);

  let act = 1;
  up.push((dt, t, b) => {
    const target = activeOf(b);
    act += (target - act) * Math.min(1, dt * 2.4);
    flag.update(dt, 0.4 + 0.6 * act);
    for (let i = 0; i < cuts.length; i++) {
      cuts[i].rotation.z = Math.sin(t * 1.5 + i * 1.2 + phase) * 0.11 * (0.45 + 0.55 * act);
      cuts[i].rotation.x = Math.sin(t * 1.0 + i * 1.9 + phase) * 0.06 * (0.45 + 0.55 * act);
    }
    const flick = 0.5 + 0.5 * Math.sin(t * 9.3 + phase) * 0.5 + Math.sin(t * 13.1 + phase) * 0.25;
    bFlame.scale.set(1 + Math.sin(t * 8.1 + phase) * 0.1, (0.75 + 0.45 * flick) * (0.35 + 0.65 * act), 1 + Math.cos(t * 7.3 + phase) * 0.08);
    smoke.update(dt, 0.05 + 0.95 * act);
    vendor.body.position.y = Math.sin(t * 4.4 + phase) * 0.01 * act;
    waveArm(vendor, 'R', t, act, phase, -1.9, 0.35, 5.0);
    vendor.armL.rotation.x = -0.55 + Math.sin(t * 2.0 + phase) * 0.1;
    walkEllipse(walker, -0.25, 0.84, 0.42, 0.065, 0.78, 0.3 + phase, t, act, 0.045, 0.02);
    stander.body.position.y = Math.sin(t * 3.4 + phase) * 0.008;
    stander.armL.rotation.x = -0.25 + Math.sin(t * 2.2 + phase) * 0.12;
  });

  return handle(g, up, disposers, () => ({
    flagZ: flag.cloth.geometry.attributes.position.getZ(20), cutAngle: cuts[0].rotation.z, flameY: bFlame.scale.y,
    smokeVisible: smoke.group.children[0].visible, vendorArm: vendor.armR.rotation.x, shopperX: walker.group.position.x,
  }));
}

// ================================================================== street vendor

export function createStreetVendor(seed: number): ModelHandle {
  const g = new THREE.Group();
  const up: ModelUpdater[] = [];
  const phase = hash2(seed, 163) * 6.28;

  // cobble base
  addBox(g, 0.92, 0.035, 0.92, mat(PAL.soilLight), 0, 0.0175, 0, 0, { cast: false });
  for (let i = 0; i < 4; i++) addBox(g, 0.26, 0.025, 0.24, mat(i % 2 ? PAL.stone : PAL.stoneWarm), -0.22 + (i % 2) * 0.42, 0.045, -0.24 + Math.floor(i / 2) * 0.42, i * 0.25, { cast: false });

  // cart
  const cart = new THREE.Group();
  addBox(cart, 0.68, 0.15, 0.42, mat(PAL.wood), 0, 0.38, -0.02);
  addBox(cart, 0.71, 0.055, 0.45, mat(PAL.woodLight), 0, 0.47, -0.02);
  addBox(cart, 0.68, 0.1, 0.03, mat(PAL.woodDark), 0, 0.42, 0.205, 0, { cast: false });
  for (const sx of [-1, 1]) {
    const wheel = new THREE.Group();
    wheel.position.set(sx * 0.365, 0.17, -0.02);
    addCyl(wheel, 0.155, 0.155, 0.055, mat(PAL.woodDark), 0, 0, 0, 12, 0, Math.PI / 2);
    addCyl(wheel, 0.06, 0.06, 0.065, mat(PAL.gold, { metalness: 0.3, roughness: 0.5 }), 0, 0, 0, 8, 0, Math.PI / 2, { cast: false });
    addBox(wheel, 0.02, 0.28, 0.025, mat(PAL.woodLight), 0, 0, 0, 0, { cast: false });
    addBox(wheel, 0.025, 0.28, 0.025, mat(PAL.woodLight), 0, 0, 0.04, 0, { cast: false });
    cart.add(wheel);
  }
  for (const sx of [-1, 1]) addBox(cart, 0.035, 0.035, 0.42, mat(PAL.woodDark), sx * 0.22, 0.44, 0.34, 0, { cast: false });
  addBox(cart, 0.48, 0.035, 0.035, mat(PAL.woodDark), 0, 0.44, 0.54, 0, { cast: false });
  g.add(cart);

  // striped canopy on four posts
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const ph = sz > 0 ? 0.9 : 1.0;
    addBox(g, 0.04, ph, 0.04, mat(PAL.woodDark), sx * 0.41, ph / 2, sz > 0 ? 0.42 : -0.36);
  }
  addAwning(g, -0.45, 0.45, -0.36, 0.44, 1.05, 0.92, [PAL.red, PAL.cream], 4);
  addBox(g, 0.86, 0.045, 0.045, mat(PAL.woodDark), 0, 1.0, -0.36, 0, { cast: false });
  const bunting = makeBunting([PAL.gold, PAL.red, PAL.teal, PAL.cream], { width: 0.82, count: 5, flagW: 0.12, flagH: 0.13, phase });
  bunting.group.position.set(0, 0.93, 0.44);
  g.add(bunting.group);

  // goods
  const goodsY = 0.5;
  const goods: THREE.Group[] = [
    addProduceCrate(g, -0.21, goodsY, 0.0, 'fruit', 0.2, 0.17),
    addProduceCrate(g, 0.02, goodsY, 0.02, 'veg', 0.2, 0.17),
    addProduceCrate(g, 0.23, goodsY, -0.02, 'bread', 0.18, 0.16),
  ];

  // vendor behind the cart
  const vendor = makeVillager({ tunic: '#b2573e', apron: PAL.cream, hat: PAL.thatch, hood: false, scale: 0.88 });
  vendor.group.position.set(0, 0.06, -0.33);
  g.add(vendor.group);

  let act = 1;
  up.push((dt, t, b) => {
    const target = activeOf(b);
    act += (target - act) * Math.min(1, dt * 2.4);
    bunting.update(t, 0.4 + 0.6 * act);
    for (let i = 0; i < goods.length; i++) goods[i].position.y = goodsY + Math.sin(t * 2.5 + i * 1.2 + phase) * 0.008 * (0.4 + 0.6 * act);
    cart.position.y = Math.sin(t * 1.4 + phase) * 0.006 * act;
    cart.rotation.z = Math.sin(t * 1.1 + phase) * 0.008 * act;
    vendor.body.position.y = Math.sin(t * 4.6 + phase) * 0.012 * act;
    waveArm(vendor, 'R', t, act, phase, -1.85, 0.38, 5.4);
    vendor.armL.rotation.x = -0.5 + Math.sin(t * 2.2 + phase) * 0.12;
  });

  return handle(g, up, [], () => ({
    goodsY: goods[0].position.y, vendorArm: vendor.armR.rotation.x, cartY: cart.position.y, buntingAngle: bunting.group.children[1].rotation.x,
  }));
}

// ================================================================== community market

export function createCommunityMarket(seed: number): ModelHandle {
  const g = new THREE.Group();
  const up: ModelUpdater[] = [];
  const disposers: Array<() => void> = [];
  const phase = hash2(seed, 179) * 6.28;
  // stone paving slab
  addBox(g, 2.86, 0.07, 1.86, mat(PAL.stoneLight), 0, 0.035, 0);
  addBox(g, 2.78, 0.03, 1.78, mat(PAL.stoneWarm), 0, 0.07, 0, 0, { cast: false });
  const Y = 0.085;

  const stallX = [-0.92, 0, 0.92];
  const palettes: Array<[string, string[]]> = [
    [PAL.red, [PAL.red, PAL.cream]],
    [PAL.teal, [PAL.teal, PAL.cream]],
    [PAL.gold, [PAL.gold, PAL.cream]],
  ];
  const goodsKinds: Array<Array<'bread' | 'cake' | 'veg' | 'fruit' | 'meat' | 'grain'>> = [
    ['bread', 'cake'],
    ['veg', 'fruit'],
    ['meat', 'grain'],
  ];
  const goods: THREE.Group[] = [];
  const vendors: VillagerRig[] = [];
  let gIdx = 0;
  for (let s = 0; s < 3; s++) {
    const cx = stallX[s];
    const [tunic, colors] = palettes[s];
    // posts
    for (const sx of [-1, 1]) for (const pz of [0.06, 0.56]) {
      const ph = pz < 0.2 ? 0.98 : 0.86;
      addBox(g, 0.05, ph, 0.05, mat(PAL.woodDark), cx + sx * 0.37, Y + ph / 2, pz);
    }
    // counter and back panel
    addBox(g, 0.8, 0.36, 0.34, mat(PAL.plank), cx, Y + 0.18, 0.34);
    addBox(g, 0.86, 0.055, 0.38, mat(PAL.woodLight), cx, Y + 0.39, 0.34);
    addBox(g, 0.74, 0.22, 0.03, mat(PAL.wood), cx, Y + 0.2, 0.17, 0, { cast: false });
    // awning roof
    addAwning(g, cx - 0.43, cx + 0.43, 0.04, 0.66, 1.08, 0.93, colors, 4);
    addBox(g, 0.84, 0.045, 0.045, mat(PAL.woodDark), cx, 1.065, 0.04, 0, { cast: false });
    // goods crates
    for (let k = 0; k < 2; k++) {
      const c = addProduceCrate(g, cx - 0.2 + k * 0.4, Y + 0.42, 0.35, goodsKinds[s][k], 0.3, 0.23);
      c.userData.baseY = Y + 0.42;
      c.userData.phase = phase + gIdx * 1.3;
      goods.push(c);
      gIdx++;
    }
    // vendor behind counter
    const v = makeVillager({ tunic, apron: PAL.cream, hat: s === 1 ? PAL.cream : PAL.white, scale: 0.92 });
    v.group.position.set(cx, Y, 0.08);
    g.add(v.group);
    vendors.push(v);
  }

  // maypole and flag at the back
  addCyl(g, 0.035, 0.055, 2.24, mat(PAL.woodDark), 0, Y + 1.12, -0.7, 7);
  addCyl(g, 0.09, 0.13, 0.14, mat(PAL.stone), 0, Y + 0.07, -0.7, 7, 0, 0, { cast: false });
  addIco(g, 0.07, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), 0, Y + 2.28, -0.7, 1, 1, 1, 0, 0, { cast: false });
  const flag = makeFlag(PAL.red, { w: 0.66, h: 0.38, poleH: 2.2, phase: 0.7 });
  flag.group.position.set(0, Y, -0.7);
  g.add(flag.group);
  disposers.push(flag.dispose);

  // bunting strings from the maypole to both outer stall roofs
  const strings: BuntingHandle[] = [];
  for (const sx of [-1, 1]) {
    const start = new THREE.Vector3(0, Y + 2.02, -0.68);
    const end = new THREE.Vector3(sx * 1.24, 1.2, 0.62);
    const mid = start.clone().add(end).multiplyScalar(0.5);
    const v = end.clone().sub(start);
    const hor = Math.hypot(v.x, v.z);
    const b = makeBunting(sx < 0 ? [PAL.gold, PAL.red, PAL.cream] : [PAL.teal, PAL.gold, PAL.cream], {
      width: Math.hypot(v.x, v.y, v.z) * 0.96, count: 12, flagW: 0.15, flagH: 0.16, phase: phase + sx,
    });
    b.group.position.copy(mid);
    b.group.rotation.y = Math.atan2(-v.z, v.x);
    b.group.rotation.z = Math.atan2(v.y, hor);
    g.add(b.group);
    strings.push(b);
  }

  // shoppers in front of the stalls
  const shopperA = makeVillager({ tunic: '#7c5d94', hat: PAL.cream, scale: 0.9 });
  shopperA.group.position.set(0, Y, 0.8);
  g.add(shopperA.group);
  const shopperB = makeVillager({ tunic: '#b07a3c', hat: '#5a4030', hood: true, scale: 0.88 });
  shopperB.group.position.set(0, Y, 0.84);
  g.add(shopperB.group);

  let act = 1;
  up.push((dt, t, b) => {
    const target = activeOf(b);
    act += (target - act) * Math.min(1, dt * 2.4);
    flag.update(dt, 0.4 + 0.6 * act);
    for (const s of strings) s.update(t, 0.4 + 0.6 * act);
    for (const c of goods) {
      c.position.y = (c.userData.baseY as number) + Math.sin(t * 2.4 + (c.userData.phase as number)) * 0.008 * (0.4 + 0.6 * act);
    }
    for (let i = 0; i < vendors.length; i++) {
      const v = vendors[i];
      v.body.position.y = Math.sin(t * 4.5 + i * 1.7 + phase) * 0.012 * act;
      waveArm(v, i % 2 ? 'L' : 'R', t, act, phase + i * 2.1, -1.85, 0.36, 5.2);
      (i % 2 ? v.armR : v.armL).rotation.x = -0.55 + Math.sin(t * 2.2 + i + phase) * 0.12;
    }
    walkEllipse(shopperA, 0.03, 0.8, 1.02, 0.06, 0.62, 0.3 + phase, t, act, Y, 0.02);
    walkEllipse(shopperB, -0.12, 0.84, 0.72, 0.05, -0.78, 2.4 + phase, t, act, Y, 0.02);
  });

  return handle(g, up, disposers, () => ({
    flagZ: flag.cloth.geometry.attributes.position.getZ(20), buntingAngle: strings[0].group.children[1].rotation.x,
    vendorArm: vendors[0].armR.rotation.x, goodsY: goods[0].position.y, shopperX: shopperA.group.position.x,
  }));
}
