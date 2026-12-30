import * as THREE from 'three';
import { PAL, BASE, mat, addBox, addCyl, addCone, addIco, addDodeca, addGable, addSoilBase, addBeamFrame, torusGeo, rng, fract, hash2 } from '../prims';
import { makeFlag, makeBunting, makeSmoke, makeVillager, walkEllipse } from '../fx';
import { handle, activeOf, type ModelHandle, type ModelUpdater } from './base';

// ================================================================== park seating layout

export interface ParkBench { x: number; z: number; yaw: number }
export interface ParkSeat { x: number; z: number; yaw: number }

/** Park-local pond centre and radii (park footprint is 3x3 tiles, local -1.5..1.5). */
export const POND_LOCAL = { x: 0, z: -0.36, rx: 1.0, rz: 0.72 };
/** Local y of the top of the bench seats inside the park model. */
export const PARK_SEAT_TOP = 0.2775;
export const PARK_SEAT_HALF = 0.165;
const SEAT_LOCAL_Z = -0.03;

function benchAt(x: number, z: number): ParkBench {
  return { x, z, yaw: Math.atan2(POND_LOCAL.x - x, POND_LOCAL.z - z) };
}

/** The two benches placed around the pond, both facing the water. */
export const PARK_BENCHES: ParkBench[] = [benchAt(-1.02, 0.3), benchAt(1.02, 0.3)];

/** 4 seats (2 per bench) in park-local coordinates. */
export function parkSeatsLocal(): ParkSeat[] {
  const out: ParkSeat[] = [];
  for (const b of PARK_BENCHES) {
    for (const s of [-1, 1]) {
      const ox = s * PARK_SEAT_HALF;
      out.push({
        x: b.x + ox * Math.cos(b.yaw) + SEAT_LOCAL_Z * Math.sin(b.yaw),
        z: b.z - ox * Math.sin(b.yaw) + SEAT_LOCAL_Z * Math.cos(b.yaw),
        yaw: b.yaw,
      });
    }
  }
  return out;
}

/** Spots on the pond shore where extra visitors stand and watch the ducks. */
export function parkStandLocal(): ParkSeat[] {
  return [{ x: -0.46, z: 0.74 }, { x: 0.46, z: 0.74 }, { x: 0, z: 0.58 }].map((p) => ({
    x: p.x, z: p.z, yaw: Math.atan2(POND_LOCAL.x - p.x, POND_LOCAL.z - p.z),
  }));
}

// ================================================================== school

export function createSchool(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 53) * 6.28;
  const r = rng((seed + 31) * 7919);
  const up: ModelUpdater[] = [];
  const disposers: Array<() => void> = [];
  addSoilBase(g, 1.94, 1.9, seed);

  // schoolyard: packed dirt with stepping stones at the front (+z)
  addBox(g, 1.72, 0.03, 0.56, mat('#a9865a', { roughness: 1 }), 0, 0.155, 0.55, 0, { cast: false });
  for (let i = 0; i < 4; i++) {
    addCyl(g, 0.07 + r() * 0.02, 0.08 + r() * 0.02, 0.02, mat(PAL.stoneLight), -0.62 + i * 0.41, 0.18, 0.36 + (i % 2) * 0.34, 7, 0, 0, { cast: false });
  }

  // schoolhouse body (back half of the plot)
  const bz = -0.46;
  addBox(g, 1.52, 0.28, 0.84, mat(PAL.stone), 0, BASE + 0.14, bz);
  addBox(g, 1.52, 0.52, 0.84, mat(PAL.plaster), 0, BASE + 0.28 + 0.26, bz);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    addBox(g, 0.1, 0.3, 0.1, mat(PAL.stoneLight), sx * 0.72, BASE + 0.15, bz + sz * 0.38, 0, { cast: false });
  }
  addBeamFrame(g, 0, BASE + 0.28, BASE + 0.8, bz + 0.43, 1.5, { verticals: 4 });
  addBox(g, 1.6, 0.06, 0.94, mat(PAL.woodDark), 0, BASE + 0.8, bz, 0, { cast: false });
  addGable(g, 1.76, 0.54, 1.48, mat(PAL.roofSlate), 0, BASE + 0.83, bz, 'z');
  addBox(g, 0.07, 0.06, 1.5, mat(PAL.roofDark), 0, BASE + 0.83 + 0.54, bz, 0, { cast: false });

  // round gable window + clock-like school crest
  addCyl(g, 0.11, 0.11, 0.035, mat(PAL.woodDark), 0, BASE + 1.02, 0.272, 10, Math.PI / 2, 0, { cast: false });
  const winMat = mat(PAL.windowOn, { unique: true, emissive: '#ffb347', emissiveIntensity: 1.05, roughness: 0.5 });
  addCyl(g, 0.075, 0.075, 0.04, winMat, 0, BASE + 1.02, 0.284, 10, Math.PI / 2, 0, { cast: false });

  // bell cupola on the ridge
  const cupZ = -0.12;
  const roofPeak = BASE + 0.83 + 0.54;
  addBox(g, 0.36, 0.08, 0.36, mat(PAL.stoneLight), 0, roofPeak + 0.02, cupZ);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    addBox(g, 0.045, 0.34, 0.045, mat(PAL.woodDark), sx * 0.14, roofPeak + 0.24, cupZ + sz * 0.14);
  }
  addBox(g, 0.42, 0.05, 0.42, mat(PAL.woodDark), 0, roofPeak + 0.43, cupZ, 0, { cast: false });
  const cupRoof = addCone(g, 0.33, 0.3, mat(PAL.roofSlate), 0, roofPeak + 0.6, cupZ, 4);
  cupRoof.rotation.y = Math.PI / 4;
  addIco(g, 0.045, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), 0, roofPeak + 0.78, cupZ, 1, 1, 1, 0, 0, { cast: false });
  const bellPivot = new THREE.Group();
  bellPivot.position.set(0, roofPeak + 0.42, cupZ);
  addCone(bellPivot, 0.085, 0.15, mat(PAL.gold, { metalness: 0.45, roughness: 0.4 }), 0, -0.11, 0, 8);
  addCyl(bellPivot, 0.09, 0.09, 0.025, mat(PAL.bronze), 0, -0.185, 0, 8, 0, 0, { cast: false });
  addIco(bellPivot, 0.028, mat(PAL.iron), 0, -0.215, 0, 1, 1, 1, 0, 0, { cast: false });
  g.add(bellPivot);

  // door + porch canopy + steps
  addBox(g, 0.34, 0.5, 0.05, mat(PAL.woodDark), 0, BASE + 0.25, bz + 0.44);
  addBox(g, 0.27, 0.43, 0.025, mat(PAL.wood), 0, BASE + 0.235, bz + 0.468, 0, { cast: false });
  addIco(g, 0.026, mat(PAL.gold), 0.09, BASE + 0.24, bz + 0.49, 1, 1, 1, 0, 0, { cast: false });
  for (const sx of [-1, 1]) addBox(g, 0.055, 0.5, 0.055, mat(PAL.woodDark), sx * 0.3, BASE + 0.25, bz + 0.5);
  addGable(g, 0.72, 0.22, 0.32, mat(PAL.roofSlate), 0, BASE + 0.56, bz + 0.5, 'x');
  addBox(g, 0.52, 0.045, 0.16, mat(PAL.stoneLight), 0, 0.163, 0.14);
  addBox(g, 0.64, 0.03, 0.14, mat(PAL.stone), 0, 0.155, 0.26);

  // windows: two warm front windows
  const frame = mat(PAL.woodDark);
  for (const wx of [-0.5, 0.5]) {
    addBox(g, 0.25, 0.27, 0.035, frame, wx, BASE + 0.56, bz + 0.44, 0, { cast: false });
    addBox(g, 0.19, 0.21, 0.045, winMat, wx, BASE + 0.56, bz + 0.452, 0, { cast: false });
    addBox(g, 0.025, 0.21, 0.015, frame, wx, BASE + 0.56, bz + 0.48, 0, { cast: false });
    addBox(g, 0.19, 0.025, 0.015, frame, wx, BASE + 0.56, bz + 0.48, 0, { cast: false });
  }
  // hanging school sign
  addBox(g, 0.32, 0.03, 0.03, mat(PAL.iron), 0.55, BASE + 0.62, bz + 0.46, 0, { cast: false });
  const sign = new THREE.Group();
  sign.position.set(0.55, BASE + 0.6, bz + 0.5);
  addBox(sign, 0.03, 0.1, 0.03, mat(PAL.iron), 0, -0.05, 0, 0, { cast: false });
  addBox(sign, 0.3, 0.15, 0.03, mat(PAL.woodLight), 0, -0.16, 0, 0, { cast: false });
  addBox(sign, 0.24, 0.02, 0.035, mat(PAL.gold), 0, -0.16, 0.002, 0, { cast: false });
  g.add(sign);

  // flag
  const flag = makeFlag(PAL.blue, { w: 0.4, h: 0.25, poleH: 1.55, phase: phase + 0.6 });
  flag.group.position.set(-0.8, BASE, 0.42);
  g.add(flag.group);
  disposers.push(flag.dispose);

  // chimney + smoke
  addBox(g, 0.17, 0.56, 0.17, mat(PAL.stone), 0.5, 1.42, -0.82);
  addBox(g, 0.23, 0.06, 0.23, mat(PAL.stoneDark), 0.5, 1.72, -0.82);
  const smoke = makeSmoke({ size: 0.1, rise: 0.85, count: 5, phase });
  smoke.group.position.set(0.5, 1.77, -0.82);
  g.add(smoke.group);

  // playground: two pupils circle the yard during break
  const pupilA = makeVillager({ tunic: '#d9813c', hat: '#6b4a2f', scale: 0.66 });
  const pupilB = makeVillager({ tunic: '#3e638b', hat: '#a1764a', scale: 0.62 });
  g.add(pupilA.group, pupilB.group);

  up.push((dt, t, b) => {
    const active = activeOf(b);
    // yard pupils only appear while children are actually enrolled at the school
    const enrolled = b ? b.pupils : 0;
    pupilA.group.visible = enrolled >= 1;
    pupilB.group.visible = enrolled >= 2;
    bellPivot.rotation.z = Math.sin(t * 2.7 + phase) * 0.42;
    winMat.emissiveIntensity = 0.95 + 0.22 * Math.sin(t * 2.1 + phase) + 0.25 * active;
    sign.rotation.x = Math.sin(t * 1.9 + phase) * 0.16;
    flag.update(dt, active);
    smoke.update(dt, active);
    walkEllipse(pupilA, 0.02, 0.56, 0.56, 0.14, 0.6, phase, t, active, 0.17, 0.028);
    walkEllipse(pupilB, -0.04, 0.58, 0.36, 0.1, 0.85, phase + 2.4, t, active, 0.17, 0.028);
  });

  return handle(g, up, disposers, () => ({
    bellAngle: bellPivot.rotation.z,
    flagZ: flag.cloth.geometry.attributes.position.getZ(20),
    signAngle: sign.rotation.x,
    windowGlow: winMat.emissiveIntensity,
    pupilX: pupilA.group.position.x,
    pupilY: pupilA.group.position.y,
    smokeVisible: smoke.group.children[0].visible,
  }));
}

// ================================================================== park with pond + two benches

function makeDuck(bodyColor: string): THREE.Group {
  const d = new THREE.Group();
  addIco(d, 0.085, mat(bodyColor), 0, 0.04, 0, 1.15, 0.78, 1.3, 0);
  addIco(d, 0.05, mat(bodyColor), 0, 0.115, 0.085, 1, 1, 1, 0);
  addCone(d, 0.022, 0.055, mat(PAL.beak), 0, 0.108, 0.145, 5, Math.PI / 2, 0, { cast: false });
  addCone(d, 0.03, 0.08, mat(bodyColor), 0, 0.07, -0.11, 4, -0.9, 0, { cast: false });
  return d;
}

export function createPark(seed: number): ModelHandle {
  const g = new THREE.Group();
  const phase = hash2(seed, 59) * 6.28;
  const r = rng((seed + 47) * 6151);
  const up: ModelUpdater[] = [];
  const disposers: Array<() => void> = [];

  // soil kerb with loose dirt patches + mown lawn
  addBox(g, 2.98, 0.07, 2.98, mat(PAL.soilDark, { roughness: 1 }), 0, 0.035, 0, 0, { cast: false });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.3;
    const rad = 1.44;
    addBox(g, 0.16 + r() * 0.12, 0.012, 0.09 + r() * 0.07, mat(i % 2 ? PAL.soil : PAL.soilLight, { roughness: 1 }), Math.cos(a) * rad, 0.072, Math.sin(a) * rad, a, { cast: false });
  }
  addBox(g, 2.8, 0.07, 2.8, mat(PAL.grassLight, { roughness: 1 }), 0, 0.07, 0, 0, { cast: false });
  const LAWN = 0.105;

  // dirt entrance path from the front edge to the pond shore
  addBox(g, 0.52, 0.035, 1.12, mat('#b08c5c', { roughness: 1 }), 0, LAWN + 0.02, 0.93, 0, { cast: false });
  for (const sz of [0.56, 0.9, 1.24]) {
    addCyl(g, 0.12, 0.13, 0.02, mat(PAL.stoneLight), 0, LAWN + 0.045, sz, 8, 0, 0, { cast: false });
  }

  // pond: soil bank, water disc, rim stones
  const bank = addCyl(g, 1.0, 1.04, 0.09, mat(PAL.soilDark, { roughness: 1 }), 0, 0.11, POND_LOCAL.z, 24, 0, 0, { cast: false });
  bank.scale.z = POND_LOCAL.rz / POND_LOCAL.rx;
  const waterMat = mat(PAL.water, { unique: true, roughness: 0.22, metalness: 0.08, emissive: '#1f5f7a', emissiveIntensity: 0.35 });
  const water = addCyl(g, 0.885, 0.885, 0.035, waterMat, 0, 0.145, POND_LOCAL.z, 24, 0, 0, { cast: false });
  water.scale.z = POND_LOCAL.rz / POND_LOCAL.rx;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.25;
    const rx = Math.cos(a) * 0.95;
    const rz = Math.sin(a) * POND_LOCAL.rz / POND_LOCAL.rx * 0.97;
    addDodeca(g, 0.055 + r() * 0.035, mat(i % 3 === 0 ? PAL.stoneLight : PAL.stoneWarm), rx, 0.165, POND_LOCAL.z + rz, 1.1, 0.7, 1, a, { cast: false });
  }
  // lily pads + lotus
  const pads: Array<[number, number, number]> = [[0.32, 0.08, 0.11], [-0.38, -0.16, 0.09], [0.12, -0.32, 0.08], [-0.2, 0.24, 0.075], [0.52, -0.2, 0.07]];
  for (const [px, pz, pr] of pads) {
    addCyl(g, pr, pr, 0.014, mat(PAL.leaf), px, 0.168, POND_LOCAL.z + pz, 9, 0, 0, { cast: false });
  }
  addIco(g, 0.035, mat('#e8a3b8'), 0.3, 0.19, POND_LOCAL.z + 0.06, 1, 0.8, 1, 0, 0, { cast: false });
  addIco(g, 0.03, mat(PAL.cream), -0.36, 0.188, POND_LOCAL.z - 0.18, 1, 0.8, 1, 0, 0, { cast: false });
  // reeds
  for (const [cx, cz] of [[-0.74, -0.2], [0.76, -0.24], [0.66, 0.14]] as Array<[number, number]>) {
    for (let i = 0; i < 4; i++) {
      const h = 0.24 + r() * 0.18;
      const rx = cx + (r() - 0.5) * 0.12;
      const rz = POND_LOCAL.z + cz + (r() - 0.5) * 0.1;
      addCone(g, 0.016, h, mat(i % 2 ? PAL.leafDark : PAL.leaf), rx, 0.16 + h / 2, rz, 4, 0, (r() - 0.5) * 0.2, { cast: false });
      if (i === 0) addCyl(g, 0.022, 0.022, 0.09, mat(PAL.soilDark), rx, 0.16 + h + 0.02, rz, 5, 0, 0, { cast: false });
    }
  }
  // ripples
  const rippleMat = mat(PAL.waterLight, { unique: true, roughness: 0.3, emissive: '#4c9cba', emissiveIntensity: 0.3, transparent: true, opacity: 0.8 });
  const ripples: THREE.Mesh[] = [];
  for (const [rx, rz] of [[0.24, 0.06], [-0.3, -0.2]] as Array<[number, number]>) {
    const ring = new THREE.Mesh(torusGeo(0.18, 0.012, 4, 16), rippleMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(rx, 0.17, POND_LOCAL.z + rz);
    ring.castShadow = false;
    g.add(ring);
    ripples.push(ring);
  }

  // ducks
  const duckA = makeDuck(PAL.cream);
  const duckB = makeDuck(PAL.chickenBrown);
  g.add(duckA, duckB);

  // two benches around the pond (each with 2 seats)
  for (const b of PARK_BENCHES) {
    const bg = new THREE.Group();
    bg.position.set(b.x, LAWN, b.z);
    bg.rotation.y = b.yaw;
    for (const sx of [-1, 1]) addBox(bg, 0.055, 0.14, 0.28, mat(PAL.woodDark), sx * 0.24, 0.07, -0.01);
    addBox(bg, 0.62, 0.035, 0.11, mat(PAL.woodLight), 0, 0.155, 0.03);
    addBox(bg, 0.62, 0.035, 0.11, mat(PAL.wood), 0, 0.155, -0.09);
    for (const sx of [-1, 1]) addBox(bg, 0.045, 0.38, 0.045, mat(PAL.woodDark), sx * 0.24, 0.26, -0.145);
    addBox(bg, 0.62, 0.08, 0.03, mat(PAL.woodLight), 0, 0.315, -0.15);
    addBox(bg, 0.62, 0.075, 0.03, mat(PAL.wood), 0, 0.41, -0.15);
    g.add(bg);
  }

  // trees
  const canopies: THREE.Group[] = [];
  for (const [tx, tz, s] of [[-1.14, -1.12, 1.05], [1.14, -1.14, 0.95]] as Array<[number, number, number]>) {
    addCyl(g, 0.07, 0.1, 0.5, mat(PAL.woodDark), tx, LAWN + 0.25, tz, 6);
    const cg = new THREE.Group();
    cg.position.set(tx, LAWN + 0.58, tz);
    addIco(cg, 0.33 * s, mat(PAL.leaf), 0, 0.05, 0, 1, 0.95, 1, 1);
    addIco(cg, 0.24 * s, mat(PAL.leafLight), 0.13, 0.27, -0.05, 1, 1, 1, 1);
    addIco(cg, 0.2 * s, mat(PAL.grassDark), -0.14, 0.2, 0.06, 1, 1, 1, 1);
    g.add(cg);
    canopies.push(cg);
  }

  // flower beds beside the path
  const flowerCols = [PAL.red, PAL.yellow, '#e8a3b8', PAL.cream, PAL.purple];
  for (const [fx, fz] of [[-0.48, 0.7], [0.48, 0.72], [-0.5, 1.14], [0.5, 1.16]] as Array<[number, number]>) {
    addCyl(g, 0.17, 0.19, 0.022, mat(PAL.soil), fx, LAWN + 0.012, fz, 8, 0, 0, { cast: false });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + r();
      const dx = Math.cos(a) * 0.09 * r();
      const dz = Math.sin(a) * 0.09 * r();
      addIco(g, 0.035, mat(PAL.leaf), fx + dx, LAWN + 0.045, fz + dz, 1, 0.7, 1, 0, 0, { cast: false });
      addIco(g, 0.03, mat(flowerCols[(i + Math.floor(r() * 5)) % flowerCols.length]), fx + dx, LAWN + 0.085, fz + dz, 1, 1, 1, 0, 0, { cast: false });
    }
  }

  // lamp post + bunting across the entrance
  addCyl(g, 0.028, 0.04, 0.82, mat(PAL.iron), 0.72, LAWN + 0.41, 1.22, 6);
  const lampMat = mat(PAL.windowOn, { unique: true, emissive: '#ffb347', emissiveIntensity: 1.1, roughness: 0.5 });
  addBox(g, 0.11, 0.13, 0.11, lampMat, 0.72, LAWN + 0.89, 1.22);
  addCone(g, 0.1, 0.09, mat(PAL.iron), 0.72, LAWN + 1.0, 1.22, 4);
  addCyl(g, 0.03, 0.035, 0.8, mat(PAL.woodDark), -0.72, LAWN + 0.4, 1.22, 6);
  addIco(g, 0.04, mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }), -0.72, LAWN + 0.82, 1.22, 1, 1, 1, 0, 0, { cast: false });
  const bunting = makeBunting([PAL.red, PAL.yellow, PAL.teal, PAL.cream, PAL.blue], { width: 1.42, count: 9, flagW: 0.11, flagH: 0.13, phase });
  bunting.group.position.set(0, LAWN + 0.83, 1.22);
  g.add(bunting.group);

  up.push((dt, t) => {
    waterMat.emissiveIntensity = 0.32 + Math.sin(t * 1.7 + phase) * 0.09;
    for (let i = 0; i < ripples.length; i++) {
      const f = fract(t * 0.2 + phase * 0.12 + i * 0.5);
      const s = 0.4 + f * 1.5;
      ripples[i].scale.set(s, s, 1);
    }
    rippleMat.opacity = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.5 + phase));
    const aA = t * 0.34 + phase;
    duckA.position.set(Math.cos(aA) * 0.46, 0.168 + Math.sin(t * 3.1 + phase) * 0.006, POND_LOCAL.z + Math.sin(aA) * 0.27);
    duckA.rotation.y = Math.atan2(-Math.sin(aA) * 0.46, Math.cos(aA) * 0.27);
    const aB = -t * 0.28 + phase + 2.4;
    duckB.position.set(Math.cos(aB) * 0.4, 0.168 + Math.sin(t * 2.7 + phase + 1) * 0.006, POND_LOCAL.z + Math.sin(aB) * 0.24);
    duckB.rotation.y = Math.atan2(Math.sin(aB) * 0.4, -Math.cos(aB) * 0.24);
    canopies[0].rotation.z = Math.sin(t * 1.15 + phase) * 0.035;
    canopies[1].rotation.z = Math.sin(t * 1.05 + phase + 1.3) * 0.035;
    lampMat.emissiveIntensity = 1.0 + 0.35 * Math.sin(t * 2.4 + phase);
    bunting.update(t, 1);
    bunting.group.rotation.z = Math.sin(t * 1.8 + phase) * 0.03;
  });

  return handle(g, up, disposers, () => ({
    duckX: duckA.position.x,
    duckZ: duckB.position.z,
    pondRipple: ripples[0].scale.x,
    buntingAngle: bunting.group.children[1].rotation.x,
    lampGlow: lampMat.emissiveIntensity,
    treeSway: canopies[0].rotation.z,
    benchCount: PARK_BENCHES.length,
    seatCount: parkSeatsLocal().length,
  }));
}
