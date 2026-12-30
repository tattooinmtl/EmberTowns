import * as THREE from 'three';
import {
  PAL, mat, addBox, addCyl, addCone, addIco, cylGeo, icoGeo, planeGeo,
} from './prims';

// ------------------------------------------------------------------ flags & cloth

export interface FlagOptions {
  w?: number;
  h?: number;
  poleH?: number;
  poleColor?: string;
  phase?: number;
  amp?: number;
  segmentsX?: number;
  segmentsY?: number;
}

export interface FlagHandle {
  group: THREE.Group;
  cloth: THREE.Mesh;
  update(dt: number, intensity?: number): void;
  dispose(): void;
}

/** Pole with a vertex-animated cloth. Cloth extends along +X from the pole. */
export function makeFlag(color: string, opts: FlagOptions = {}): FlagHandle {
  const { w = 0.46, h = 0.28, poleH = 1.2, poleColor = PAL.woodDark, phase = 0, amp = 0.075, segmentsX = 6, segmentsY = 3 } = opts;
  const group = new THREE.Group();
  const pole = new THREE.Mesh(cylGeo(0.022, 0.03, poleH, 6), mat(poleColor));
  pole.position.y = poleH / 2;
  pole.castShadow = true;
  group.add(pole);
  const finial = new THREE.Mesh(icoGeo(0.05, 0), mat(PAL.gold, { metalness: 0.4, roughness: 0.4 }));
  finial.position.y = poleH + 0.02;
  finial.castShadow = false;
  group.add(finial);

  const geo = new THREE.PlaneGeometry(w, h, segmentsX, segmentsY);
  geo.translate(w / 2, 0, 0);
  const base = Float32Array.from(geo.attributes.position.array as ArrayLike<number>);
  const clothMat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, side: THREE.DoubleSide, flatShading: true });
  const cloth = new THREE.Mesh(geo, clothMat);
  cloth.position.set(0.025, poleH - h / 2 - 0.04, 0);
  cloth.castShadow = false;
  cloth.receiveShadow = false;
  group.add(cloth);

  let time = 0;
  let level = 0.8;
  return {
    group,
    cloth,
    update(dt: number, intensity = 1) {
      level += (intensity - level) * Math.min(1, dt * 2.5);
      time += dt * (0.35 + 0.65 * level);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = base[i * 3];
        const y = base[i * 3 + 1];
        const k = Math.pow(Math.max(0, x) / w, 0.85);
        const z = (Math.sin(x * 7.5 - time * 5.2 + phase) * amp + Math.sin(y * 9 + time * 3.1 + phase) * amp * 0.25) * (0.15 + 0.85 * k) * (0.4 + 0.6 * level);
        pos.setZ(i, z);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    },
    dispose() {
      geo.dispose();
      clothMat.dispose();
    },
  };
}

/** A hanging cloth without a pole, e.g. a facade banner. Extends along X centered on origin, hangs down from y=0. */
export function makeBanner(color: string, w: number, h: number, opts: { phase?: number; amp?: number; trim?: string } = {}): FlagHandle {
  const group = new THREE.Group();
  const geo = new THREE.PlaneGeometry(w, h, 4, 8);
  geo.translate(0, -h / 2, 0);
  const base = Float32Array.from(geo.attributes.position.array as ArrayLike<number>);
  const clothMat = new THREE.MeshStandardMaterial({ color, roughness: 0.88, side: THREE.DoubleSide, flatShading: true });
  const cloth = new THREE.Mesh(geo, clothMat);
  cloth.castShadow = false;
  group.add(cloth);
  if (opts.trim) {
    const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.03, 0.03), mat(opts.trim, { metalness: 0.3, roughness: 0.5 }));
    trim.position.set(0, 0.01, 0);
    group.add(trim);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(w * 0.42, h * 0.28, 4), mat(opts.trim, { metalness: 0.3, roughness: 0.5 }));
    tail.rotation.x = Math.PI;
    tail.rotation.y = Math.PI / 4;
    tail.position.set(0, -h - h * 0.12, 0);
    tail.scale.set(1, 1, 0.15);
    trim.parent?.add(tail);
  }
  const amp = opts.amp ?? 0.045;
  const phase = opts.phase ?? 0;
  let time = 0;
  return {
    group,
    cloth,
    update(dt: number, intensity = 1) {
      time += dt * (0.4 + 0.6 * intensity);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = base[i * 3];
        const y = base[i * 3 + 1];
        const k = Math.min(1, Math.abs(y) / h);
        pos.setZ(i, Math.sin(y * 8 - time * 4 + phase) * amp * (0.2 + 0.8 * k) + Math.sin(x * 10 + time * 2.5 + phase) * amp * 0.4 * k);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    },
    dispose() {
      geo.dispose();
      clothMat.dispose();
    },
  };
}

export interface BuntingHandle {
  group: THREE.Group;
  update(t: number, intensity?: number): void;
}

/** A row of triangular pennants hanging from a rope. Centered on the origin, along X. */
export function makeBunting(colors: string[], opts: { width?: number; count?: number; flagW?: number; flagH?: number; phase?: number } = {}): BuntingHandle {
  const { width = 1.2, count = 6, flagW = 0.14, flagH = 0.16, phase = 0 } = opts;
  const group = new THREE.Group();
  addBox(group, width + 0.08, 0.018, 0.018, mat(PAL.woodDark), 0, 0.01, 0, 0, { cast: false, receive: false });
  const shape = new THREE.Shape();
  shape.moveTo(-flagW / 2, 0);
  shape.lineTo(flagW / 2, 0);
  shape.lineTo(0, -flagH);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  const flags: Array<{ mesh: THREE.Mesh; x: number; tilt: number }> = [];
  const step = width / count;
  for (let i = 0; i < count; i++) {
    const color = colors[i % colors.length];
    const mesh = new THREE.Mesh(geo, mat(color, { side: THREE.DoubleSide, roughness: 0.85 }));
    mesh.position.set(-width / 2 + (i + 0.5) * step, -0.005, 0);
    mesh.castShadow = false;
    group.add(mesh);
    flags.push({ mesh, x: 0, tilt: Math.sin(i * 1.7 + phase) * 0.08 });
  }
  return {
    group,
    update(t: number, intensity = 1) {
      for (let i = 0; i < flags.length; i++) {
        const f = flags[i];
        f.mesh.rotation.x = f.tilt + Math.sin(t * 3.6 + i * 0.9 + phase) * 0.32 * (0.35 + 0.65 * intensity);
        f.mesh.rotation.z = Math.sin(t * 2.3 + i * 1.1 + phase) * 0.08;
      }
    },
  };
}

// ------------------------------------------------------------------ smoke

export interface SmokeOptions {
  count?: number;
  size?: number;
  rise?: number;
  drift?: number;
  spread?: number;
  color?: string;
  opacity?: number;
  speed?: number;
  phase?: number;
}

export interface SmokeHandle {
  group: THREE.Group;
  update(dt: number, intensity?: number): void;
}

/** Stylized rising low-poly puffs. parent it at the chimney mouth. Marked noGhost for placement previews. */
export function makeSmoke(opts: SmokeOptions = {}): SmokeHandle {
  const { count = 5, size = 0.12, rise = 0.85, drift = 0.25, spread = 0.08, color = '#ece8df', opacity = 0.7, speed = 0.26, phase = 0 } = opts;
  const group = new THREE.Group();
  group.userData.noGhost = true;
  const smokeMat = mat(color, { transparent: true, opacity, roughness: 1, depthWrite: false, unique: true });
  const geo = icoGeo(1, 0);
  const puffs: THREE.Mesh[] = [];
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(geo, smokeMat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 2;
    group.add(mesh);
    puffs.push(mesh);
  }
  let localT = 0;
  let level = 0.8;
  return {
    group,
    update(dt: number, intensity = 1) {
      level += (intensity - level) * Math.min(1, dt * 2.2);
      localT += dt * (0.3 + 0.7 * level);
      const on = level > 0.03;
      for (let i = 0; i < count; i++) {
        const puff = puffs[i];
        puff.visible = on;
        if (!on) continue;
        const u = ((i / count) + localT * speed + phase) % 1;
        const env = Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.5);
        const s = size * (0.35 + 0.95 * u) * env * (0.3 + 0.7 * level);
        puff.position.set(
          drift * u + Math.sin(i * 2.3 + localT * 0.8 + phase) * spread * (0.3 + u),
          u * rise,
          Math.cos(i * 1.9 + localT * 0.7 + phase) * spread * 0.7 * (0.3 + u),
        );
        puff.scale.set(s, s * 0.92, s);
        puff.rotation.y = localT * 0.4 + i;
        puff.rotation.x = i * 0.8 + localT * 0.2;
      }
    },
  };
}

// ------------------------------------------------------------------ villagers

export interface VillagerOptions {
  tunic?: string;
  pants?: string;
  hat?: string;
  skin?: string;
  apron?: string;
  hood?: boolean;
  scale?: number;
}

export interface VillagerRig {
  group: THREE.Group;
  body: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}

/** Simple low-poly villager, feet at local origin, facing +Z, about 0.62 tall. */
export function makeVillager(opts: VillagerOptions = {}): VillagerRig {
  const { tunic = PAL.moss, pants = '#4b3b2d', hat = PAL.woodDark, skin = '#e6b78f', apron, hood = false, scale = 1 } = opts;
  const group = new THREE.Group();
  const tunicMat = mat(tunic);
  const skinMat = mat(skin);
  const pantsMat = mat(pants);
  const legL = new THREE.Group();
  legL.position.set(-0.055, 0.17, 0);
  addBox(legL, 0.06, 0.17, 0.07, pantsMat, 0, -0.085, 0, 0, { cast: false });
  addBox(legL, 0.065, 0.035, 0.1, mat(PAL.dark), 0, -0.155, 0.015, 0, { cast: false });
  group.add(legL);
  const legR = legL.clone();
  legR.position.x = 0.055;
  group.add(legR);

  const body = new THREE.Group();
  group.add(body);
  addCyl(body, 0.09, 0.145, 0.25, tunicMat, 0, 0.32, 0, 6);
  addBox(body, 0.2, 0.03, 0.165, mat(PAL.woodDark), 0, 0.255, 0, 0, { cast: false });
  if (apron) addBox(body, 0.155, 0.2, 0.02, mat(apron), 0, 0.27, 0.115, 0, { cast: false });
  addIco(body, 0.073, skinMat, 0, 0.505, 0, 1, 1, 1, 1, 0, { cast: false });
  if (hood) addCone(body, 0.105, 0.17, mat(hat), 0, 0.6, -0.01, 6, 0, 0, { cast: false });
  else {
    addCyl(body, 0.078, 0.1, 0.055, mat(hat), 0, 0.572, 0, 7, 0, 0, { cast: false });
    addCyl(body, 0.13, 0.13, 0.018, mat(hat), 0, 0.548, 0, 8, 0, 0, { cast: false });
  }

  const armL = new THREE.Group();
  armL.position.set(-0.132, 0.415, 0);
  addBox(armL, 0.052, 0.19, 0.055, tunicMat, 0, -0.085, 0, 0, { cast: false });
  addIco(armL, 0.032, skinMat, 0, -0.19, 0, 1, 1, 1, 0, 0, { cast: false });
  body.add(armL);
  const armR = armL.clone();
  armR.position.x = 0.132;
  body.add(armR);

  if (scale !== 1) group.scale.setScalar(scale);
  return { group, body, armL, armR, legL, legR };
}

/** Move a rig around an ellipse; heading follows the tangent. baseY is the local ground. */
export function walkEllipse(rig: VillagerRig, cx: number, cz: number, rx: number, rz: number, speed: number, phase: number, t: number, active: number, baseY = 0, bob = 0.018): void {
  const pace = 0.35 + 0.65 * active;
  const u = phase + t * speed * pace;
  const x = cx + Math.cos(u) * rx;
  const z = cz + Math.sin(u) * rz;
  const dx = -Math.sin(u) * rx;
  const dz = Math.cos(u) * rz;
  const moving = active > 0.05;
  rig.group.position.set(x, baseY + (moving ? Math.abs(Math.sin(u * 6 + phase)) * bob : 0), z);
  rig.group.rotation.y = Math.atan2(dx, dz);
  const swing = moving ? Math.sin(u * 6 + phase) * 0.55 : 0;
  rig.legL.rotation.x = swing;
  rig.legR.rotation.x = -swing;
  rig.armL.rotation.x = -swing * 0.7;
  rig.armR.rotation.x = swing * 0.7;
}

// ------------------------------------------------------------------ critters

export type CritterKind = 'sheep' | 'cow' | 'pig' | 'piglet' | 'chicken' | 'chicken_brown';

export function makeCritter(kind: CritterKind): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'chicken' || kind === 'chicken_brown') {
    const bodyColor = kind === 'chicken_brown' ? PAL.chickenBrown : PAL.chicken;
    const bodyMat = mat(bodyColor);
    addIco(g, 0.095, bodyMat, 0, 0.16, 0, 1.0, 0.95, 1.15);
    addIco(g, 0.058, bodyMat, 0, 0.265, 0.075, 1, 1, 1, 1, 0, { cast: false });
    addBox(g, 0.026, 0.055, 0.055, mat(PAL.comb), 0, 0.332, 0.068, 0, { cast: false });
    addBox(g, 0.024, 0.038, 0.03, mat(PAL.comb), 0, 0.232, 0.12, 0, { cast: false });
    addCone(g, 0.026, 0.07, mat(PAL.beak), 0, 0.262, 0.145, 4, Math.PI / 2, 0, { cast: false });
    addCone(g, 0.05, 0.14, bodyMat, 0, 0.235, -0.135, 4, -0.85, 0, { cast: false });
    for (const sx of [-1, 1]) {
      addBox(g, 0.022, 0.09, 0.022, mat(PAL.beak), sx * 0.036, 0.045, 0, 0, { cast: false });
      addBox(g, 0.055, 0.016, 0.075, mat(PAL.beak), sx * 0.036, 0.008, 0.02, 0, { cast: false });
    }
    return g;
  }
  if (kind === 'sheep') {
    const face = mat(PAL.sheepFace);
    const wool = mat(PAL.sheep);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(g, 0.05, 0.18, 0.05, face, sx * 0.1, 0.09, sz * 0.14, 0, { cast: false });
    addIco(g, 0.2, wool, 0, 0.31, 0, 1.05, 0.95, 1.28);
    addIco(g, 0.11, wool, 0, 0.43, -0.05, 1, 1, 0.95, 0, 0, { cast: false });
    addIco(g, 0.1, wool, 0.1, 0.37, 0.08, 1, 1, 1, 0, 0, { cast: false });
    addIco(g, 0.1, wool, -0.09, 0.36, -0.1, 1, 1, 1, 0, 0, { cast: false });
    addIco(g, 0.105, face, 0, 0.34, 0.27, 1, 1, 1.05, 1, 0, { cast: false });
    addBox(g, 0.11, 0.035, 0.055, face, -0.105, 0.385, 0.25, 0, { cast: false });
    addBox(g, 0.11, 0.035, 0.055, face, 0.105, 0.385, 0.25, 0, { cast: false });
    addIco(g, 0.078, wool, 0, 0.42, 0.235, 1, 0.9, 1, 0, 0, { cast: false });
    return g;
  }
  if (kind === 'cow') {
    const hide = mat(PAL.cow);
    const cream = mat(PAL.cowCream);
    const dark = mat(PAL.cowDark);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(g, 0.075, 0.26, 0.075, dark, sx * 0.14, 0.13, sz * 0.2, 0, { cast: false });
    addIco(g, 0.26, hide, 0, 0.43, 0, 1.02, 0.86, 1.36);
    addIco(g, 0.1, cream, -0.17, 0.47, -0.1, 0.45, 0.95, 1.15, 0, 0, { cast: false });
    addIco(g, 0.09, cream, 0.16, 0.52, 0.12, 0.45, 0.9, 1.1, 0, 0, { cast: false });
    addIco(g, 0.145, hide, 0, 0.55, 0.36, 1, 1, 1, 1, 0, { cast: false });
    addBox(g, 0.15, 0.1, 0.12, cream, 0, 0.49, 0.5, 0, { cast: false });
    addBox(g, 0.085, 0.03, 0.025, dark, 0, 0.5, 0.565, 0, { cast: false });
    addBox(g, 0.13, 0.045, 0.07, dark, -0.16, 0.6, 0.32, 0, { cast: false });
    addBox(g, 0.13, 0.045, 0.07, dark, 0.16, 0.6, 0.32, 0, { cast: false });
    addCone(g, 0.032, 0.13, cream, -0.1, 0.69, 0.34, 5, 0, 0.5, { cast: false });
    addCone(g, 0.032, 0.13, cream, 0.1, 0.69, 0.34, 5, 0, -0.5, { cast: false });
    addBox(g, 0.035, 0.3, 0.035, dark, 0, 0.38, -0.35, 0, { cast: false });
    addIco(g, 0.048, dark, 0, 0.23, -0.39, 1, 1.2, 1, 0, 0, { cast: false });
    return g;
  }
  // pig / piglet
  const pig = mat(PAL.pig);
  const pigDark = mat(PAL.pigDark);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(g, 0.06, 0.14, 0.06, pigDark, sx * 0.1, 0.07, sz * 0.14, 0, { cast: false });
  addIco(g, 0.2, pig, 0, 0.27, 0, 1.0, 0.9, 1.32);
  addIco(g, 0.14, pig, 0, 0.295, 0.27, 1, 1, 1, 1, 0, { cast: false });
  addCyl(g, 0.065, 0.078, 0.09, pigDark, 0, 0.265, 0.4, 6, Math.PI / 2, 0, { cast: false });
  addCone(g, 0.055, 0.12, pig, -0.095, 0.4, 0.23, 4, 0, 0.45, { cast: false });
  addCone(g, 0.055, 0.12, pig, 0.095, 0.4, 0.23, 4, 0, -0.45, { cast: false });
  addIco(g, 0.036, pigDark, 0, 0.32, -0.28, 1, 1, 1, 0, 0, { cast: false });
  if (kind === 'piglet') g.scale.setScalar(0.62);
  return g;
}

export interface GrazerSpec {
  homeX: number;
  homeZ: number;
  rx: number;
  rz: number;
  speed: number;
  phase: number;
  baseY?: number;
  peck?: number;
}

export interface GrazerHandle {
  group: THREE.Group;
  kind: CritterKind;
  spec: GrazerSpec;
}

export function spawnGrazer(parent: THREE.Object3D, kind: CritterKind, spec: GrazerSpec): GrazerHandle {
  const group = makeCritter(kind);
  parent.add(group);
  return { group, kind, spec };
}

/** Wandering animals: elliptical paths around a home point with grazing pecks and heading along the tangent. */
export function updateGrazers(list: GrazerHandle[], t: number, active: number): void {
  for (const h of list) {
    const s = h.spec;
    const pace = 0.32 + 0.68 * active;
    const u = t * s.speed * pace + s.phase;
    const x = s.homeX + Math.cos(u) * s.rx;
    const z = s.homeZ + Math.sin(u) * s.rz;
    const dx = -Math.sin(u) * s.rx * s.speed * pace;
    const dz = Math.cos(u) * s.rz * s.speed * pace;
    const bob = Math.abs(Math.sin(u * 5 + s.phase)) * 0.013;
    h.group.position.set(x, (s.baseY ?? 0) + bob, z);
    h.group.rotation.y = Math.atan2(dx, dz);
    const peckAmp = s.peck ?? (h.kind === 'chicken' || h.kind === 'chicken_brown' ? 0.24 : h.kind === 'pig' || h.kind === 'piglet' ? 0.05 : 0.045);
    const peck = Math.max(0, Math.sin(t * 2.7 * pace + s.phase * 4.3));
    h.group.rotation.x = peck * peckAmp;
  }
}

// ------------------------------------------------------------------ props

export function addFence(parent: THREE.Object3D, ax: number, az: number, bx: number, bz: number, opts: { height?: number; color?: string; spacing?: number; baseY?: number } = {}): void {
  const { height = 0.38, color = PAL.wood, spacing = 0.5, baseY = 0 } = opts;
  const m = mat(color);
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return;
  const posts = Math.max(2, Math.round(len / spacing) + 1);
  for (let i = 0; i < posts; i++) {
    const u = i / (posts - 1);
    addBox(parent, 0.055, height, 0.055, m, ax + dx * u, baseY + height / 2, az + dz * u, 0, { cast: false });
  }
  const ry = Math.atan2(-dz, dx);
  addBox(parent, len, 0.035, 0.03, m, (ax + bx) / 2, baseY + height * 0.45, (az + bz) / 2, ry, { cast: false });
  addBox(parent, len, 0.035, 0.03, m, (ax + bx) / 2, baseY + height * 0.82, (az + bz) / 2, ry, { cast: false });
}

export function addCrate(parent: THREE.Object3D, x: number, y: number, z: number, w = 0.2, h = 0.16, d = 0.2, color: string = PAL.woodLight): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  addBox(g, w, h, d, mat(color), 0, h / 2, 0, 0, { cast: false });
  addBox(g, w + 0.02, 0.025, 0.03, mat(PAL.woodDark), 0, h * 0.82, d / 2 + 0.006, 0, { cast: false });
  addBox(g, w + 0.02, 0.025, 0.03, mat(PAL.woodDark), 0, h * 0.82, -d / 2 - 0.006, 0, { cast: false });
  addBox(g, 0.03, h * 0.9, d + 0.02, mat(PAL.woodDark), w / 2 + 0.004, h * 0.5, 0, 0, { cast: false });
  addBox(g, 0.03, h * 0.9, d + 0.02, mat(PAL.woodDark), -w / 2 - 0.004, h * 0.5, 0, 0, { cast: false });
  parent.add(g);
  return g;
}

export function addBarrel(parent: THREE.Object3D, x: number, y: number, z: number, s = 1, color: string = PAL.wood): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(s);
  addCyl(g, 0.105, 0.125, 0.27, mat(color), 0, 0.135, 0, 8, 0, 0, { cast: false });
  addCyl(g, 0.128, 0.128, 0.028, mat(PAL.iron), 0, 0.075, 0, 8, 0, 0, { cast: false });
  addCyl(g, 0.112, 0.112, 0.028, mat(PAL.iron), 0, 0.21, 0, 8, 0, 0, { cast: false });
  parent.add(g);
  return g;
}

export function addSack(parent: THREE.Object3D, x: number, y: number, z: number, s = 1, color: string = PAL.cream): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(s);
  addIco(g, 0.11, mat(color), 0, 0.125, 0, 1, 1.18, 0.9, 0, 0, { cast: false });
  addCone(g, 0.045, 0.07, mat(PAL.woodDark), 0, 0.27, 0, 5, 0, 0, { cast: false });
  parent.add(g);
  return g;
}

export type ProduceKind = 'bread' | 'veg' | 'fruit' | 'meat' | 'cake' | 'grain' | 'dairy';

export function addProduceCrate(parent: THREE.Object3D, x: number, y: number, z: number, kind: ProduceKind, w = 0.25, d = 0.2, ry = 0): THREE.Group {
  const g = addCrate(parent, x, y, z, w, 0.1, d, PAL.woodLight);
  g.rotation.y = ry;
  const top = 0.1;
  if (kind === 'bread') {
    for (let i = -1; i <= 1; i++) addIco(g, 0.055, mat('#c98b46'), i * 0.07, top + 0.045, 0, 1.25, 0.85, 0.85, 0, 0, { cast: false });
  } else if (kind === 'veg') {
    for (let i = -1; i <= 1; i++) {
      addIco(g, 0.05, mat(i === 0 ? PAL.green : i > 0 ? '#7da34d' : PAL.orange), i * 0.072, top + 0.045, 0.01, 1, 1, 1, 0, 0, { cast: false });
    }
  } else if (kind === 'fruit') {
    for (let i = -1; i <= 1; i++) addIco(g, 0.05, mat(i === 0 ? PAL.yellow : i > 0 ? PAL.red : '#7da34d'), i * 0.072, top + 0.045, 0.01, 1, 1, 1, 0, 0, { cast: false });
  } else if (kind === 'meat') {
    for (let i = -1; i <= 1; i++) addIco(g, 0.055, mat(i === 0 ? '#b84c3d' : '#c76a58'), i * 0.072, top + 0.045, 0, 1.2, 0.8, 0.95, 0, 0, { cast: false });
  } else if (kind === 'cake') {
    for (let i = -1; i <= 1; i += 2) {
      addCyl(g, 0.052, 0.052, 0.07, mat(PAL.cream), i * 0.062, top + 0.045, 0, 8, 0, 0, { cast: false });
      addIco(g, 0.022, mat(PAL.red), i * 0.062, top + 0.092, 0, 1, 1, 1, 0, 0, { cast: false });
    }
  } else if (kind === 'grain') {
    for (let i = -1; i <= 1; i++) addIco(g, 0.055, mat(i === 0 ? PAL.wheat : '#cdb15e'), i * 0.072, top + 0.035, 0, 1, 0.85, 1, 0, 0, { cast: false });
  } else {
    for (let i = -1; i <= 1; i += 2) addCyl(g, 0.045, 0.05, 0.11, mat(PAL.cream), i * 0.06, top + 0.06, 0, 7, 0, 0, { cast: false });
  }
  return g;
}
