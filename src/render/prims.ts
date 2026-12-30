import * as THREE from 'three';

/** Shared medieval palette. */
export const PAL = {
  grass: '#7a9a4e', grassDark: '#648242', grassLight: '#90ac5c',
  soil: '#6b4a31', soilDark: '#543826', soilLight: '#86603f', mud: '#5f4a36',
  stone: '#a39b8c', stoneLight: '#c1b9a8', stoneDark: '#7a7468', stoneWarm: '#b6a68e',
  wood: '#7a5534', woodDark: '#553a24', woodLight: '#a1764a', plank: '#8f6740',
  plaster: '#e7d7b6', plasterWarm: '#dcc49b', cream: '#f2e6cd', white: '#f6f1e6',
  roofRed: '#b04e31', roofOrange: '#c26b3a', roofDark: '#8b3c29', roofSlate: '#5c6677',
  roofTeal: '#4d746f', roofGreen: '#5e7c59', thatch: '#c19a55', thatchDark: '#9e7b3f',
  gold: '#e2b24b', bronze: '#b1813f', iron: '#4d4e52', silver: '#c7cdd2', dark: '#2b241e',
  water: '#4f9bb8', waterDark: '#357690', waterLight: '#86c9dc',
  wheat: '#d9ae46', wheatDark: '#b88b34', barley: '#bcc064', barleyHead: '#dfd58a', leaf: '#5e8c3f', leafDark: '#477237', leafLight: '#78a453',
  sheep: '#efe9da', sheepFace: '#3f3530', cow: '#9a6845', cowCream: '#eadfc9', cowDark: '#6d4a33',
  pig: '#d99b91', pigDark: '#b97b72', chicken: '#f4efe2', chickenBrown: '#b9854f', comb: '#c93c2f', beak: '#e39a3a',
  red: '#b73b2f', blue: '#3e638b', teal: '#3d7773', yellow: '#e4b648', green: '#4f7d4a', purple: '#7a5580', orange: '#d9813c', moss: '#6f8a4a',
  windowOff: '#3f5566', windowOn: '#ffc866', flame: '#ff9a3c', flameCore: '#ffd56b', coal: '#3a2e2a',
} as const;

export interface MatOpts {
  roughness?: number;
  metalness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  map?: THREE.Texture | null;
  unique?: boolean;
  depthWrite?: boolean;
  flatShading?: boolean;
}

function buildMat(color: string, o: MatOpts): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness: o.roughness ?? 0.9,
    metalness: o.metalness ?? 0,
    flatShading: o.flatShading !== false,
  });
  if (o.emissive) {
    m.emissive.set(o.emissive);
    m.emissiveIntensity = o.emissiveIntensity ?? 1;
  }
  if (o.transparent) {
    m.transparent = true;
    m.opacity = o.opacity ?? 1;
  }
  if (o.depthWrite === false) m.depthWrite = false;
  if (o.side !== undefined) m.side = o.side;
  if (o.map) m.map = o.map;
  return m;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();

/** Cached flat-shaded standard material. Use { unique: true } for materials you will animate. */
export function mat(color: string, o: MatOpts = {}): THREE.MeshStandardMaterial {
  if (o.unique) return buildMat(color, o);
  const key = [
    color, o.roughness ?? 0.9, o.metalness ?? 0, o.emissive ?? '', o.emissiveIntensity ?? 1,
    o.transparent ? 1 : 0, o.opacity ?? 1, o.side ?? THREE.FrontSide, o.map?.uuid ?? '',
    o.depthWrite === false ? 0 : 1, o.flatShading === false ? 0 : 1,
  ].join('|');
  let m = matCache.get(key);
  if (!m) {
    m = buildMat(color, o);
    matCache.set(key, m);
  }
  return m;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
function cachedGeo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = geoCache.get(key) as T | undefined;
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

export const boxGeo = (w: number, h: number, d: number) => cachedGeo('b|' + w + '|' + h + '|' + d, () => new THREE.BoxGeometry(w, h, d));
export const cylGeo = (rt: number, rb: number, h: number, seg = 8) => cachedGeo('c|' + rt + '|' + rb + '|' + h + '|' + seg, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1));
export const coneGeo = (r: number, h: number, seg = 6) => cachedGeo('k|' + r + '|' + h + '|' + seg, () => new THREE.ConeGeometry(r, h, seg, 1));
export const icoGeo = (r: number, detail = 1) => {
  // Three's PolyhedronGeometry needs an integer subdivision count; guard against fractional detail.
  const d = Math.max(0, Math.min(3, Math.floor(detail)));
  return cachedGeo('i|' + r + '|' + d, () => new THREE.IcosahedronGeometry(r, d));
};
export const octaGeo = (r = 1) => cachedGeo('o|' + r, () => new THREE.OctahedronGeometry(r, 0));
export const dodecaGeo = (r = 1) => cachedGeo('d|' + r, () => new THREE.DodecahedronGeometry(r, 0));
export const torusGeo = (r: number, tube: number, radial = 6, tubular = 16) => cachedGeo('t|' + r + '|' + tube + '|' + radial + '|' + tubular, () => new THREE.TorusGeometry(r, tube, radial, tubular));
export const planeGeo = (w: number, h: number, ws = 1, hs = 1) => cachedGeo('p|' + w + '|' + h + '|' + ws + '|' + hs, () => new THREE.PlaneGeometry(w, h, ws, hs));

export function gableGeo(span: number, height: number, length: number): THREE.BufferGeometry {
  return cachedGeo('g|' + span + '|' + height + '|' + length, () => {
    const shape = new THREE.Shape();
    shape.moveTo(-span / 2, 0);
    shape.lineTo(span / 2, 0);
    shape.lineTo(0, height);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, steps: 1 });
    geo.translate(0, 0, -length / 2);
    return geo;
  });
}

export interface ShapeOpts {
  cast?: boolean;
  receive?: boolean;
}

function finish<T extends THREE.Mesh>(mesh: T, parent: THREE.Object3D | null, o: ShapeOpts = {}): T {
  mesh.castShadow = o.cast !== false;
  mesh.receiveShadow = o.receive !== false;
  if (parent) parent.add(mesh);
  return mesh;
}

export function addBox(parent: THREE.Object3D | null, w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, ry = 0, o: ShapeOpts = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(boxGeo(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  return finish(mesh, parent, o);
}

export function addCyl(parent: THREE.Object3D | null, rt: number, rb: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 8, rx = 0, rz = 0, o: ShapeOpts = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(cylGeo(rt, rb, h, seg), m);
  mesh.position.set(x, y, z);
  mesh.rotation.x = rx;
  mesh.rotation.z = rz;
  return finish(mesh, parent, o);
}

export function addCone(parent: THREE.Object3D | null, r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 6, rx = 0, rz = 0, o: ShapeOpts = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(coneGeo(r, h, seg), m);
  mesh.position.set(x, y, z);
  mesh.rotation.x = rx;
  mesh.rotation.z = rz;
  return finish(mesh, parent, o);
}

export function addIco(parent: THREE.Object3D | null, r: number, m: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, detail = 1, ry = 0, o: ShapeOpts = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(icoGeo(r, detail), m);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  mesh.rotation.y = ry;
  return finish(mesh, parent, o);
}

export function addOcta(parent: THREE.Object3D | null, r: number, m: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, o: ShapeOpts = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(octaGeo(r), m);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  return finish(mesh, parent, o);
}

export function addDodeca(parent: THREE.Object3D | null, r: number, m: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, ry = 0, o: ShapeOpts = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(dodecaGeo(r), m);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  mesh.rotation.y = ry;
  return finish(mesh, parent, o);
}

/** Gable roof. ridge 'x' runs the roof ridge along X; ridge 'z' runs it along Z. y is the base of the roof. */
export function addGable(parent: THREE.Object3D | null, span: number, height: number, length: number, m: THREE.Material, x = 0, y = 0, z = 0, ridge: 'x' | 'z' = 'x', o: ShapeOpts = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(gableGeo(span, height, length), m);
  mesh.position.set(x, y, z);
  if (ridge === 'x') mesh.rotation.y = Math.PI / 2;
  return finish(mesh, parent, o);
}

/** Ground-soil building base: dark packed-earth rim, soil body, loose dirt patches, pebbles and grass tufts. Top sits at y = h (BASE by default). */
export function addSoilBase(parent: THREE.Object3D, w: number, d: number, seed = 1, h = 0.14): void {
  const r = rng((seed + 41) * 7919 + Math.round(w * 100) * 17 + Math.round(d * 100));
  // dark compacted earth rim at ground level
  addBox(parent, w - 0.02, 0.045, d - 0.02, mat(PAL.soilDark, { roughness: 1 }), 0, 0.0225, 0, 0, { cast: false });
  // packed soil body, top at h
  const bodyH = h - 0.045;
  addBox(parent, w - 0.08, bodyH, d - 0.08, mat(PAL.soil, { roughness: 1 }), 0, 0.045 + bodyH / 2, 0, 0, { cast: false });
  // loose dirt and soil patches across the top so the ground reads as earth, not a flat slab
  const patchCols = [PAL.soilLight, '#7a5a3c', '#5f412c', '#8d6841', '#6b4a31'];
  const patches = Math.max(6, Math.round(w * d * 2.4));
  for (let i = 0; i < patches; i++) {
    const px = (r() - 0.5) * (w - 0.4);
    const pz = (r() - 0.5) * (d - 0.4);
    addBox(parent, 0.14 + r() * 0.3, 0.01, 0.12 + r() * 0.26, mat(patchCols[Math.floor(r() * patchCols.length)], { roughness: 1 }), px, h - 0.004, pz, r() * 3, { cast: false });
  }
  // soil clods, pebbles and stray grass tufts around the edges
  const clods = Math.max(5, Math.round((w + d) * 1.2));
  for (let i = 0; i < clods; i++) {
    const edge = i % 4;
    const along = r() - 0.5;
    const px = edge === 0 ? (w / 2 - 0.15) : edge === 1 ? -(w / 2 - 0.15) : along * (w - 0.36);
    const pz = edge === 2 ? (d / 2 - 0.15) : edge === 3 ? -(d / 2 - 0.15) : along * (d - 0.36);
    if (i % 3 === 2) {
      addCone(parent, 0.032, 0.075, mat(i % 2 ? PAL.grassDark : PAL.grass), px, h + 0.036, pz, 4, 0, (r() - 0.5) * 0.4, { cast: false });
    } else {
      addDodeca(parent, 0.022 + r() * 0.02, mat(i % 2 ? PAL.stone : '#6d6355', { roughness: 1 }), px, h + 0.006, pz, 1.3, 0.55, 1.1, r() * 3, { cast: false });
    }
  }
}

export const BASE = 0.14; // top surface of plinths

/** Deterministic pseudo-random from a seed. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x: number, z: number): number {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function fract(x: number): number {
  return x - Math.floor(x);
}

/** Add timber framing lines to a facade plane. */
export function addBeamFrame(parent: THREE.Object3D, x: number, yBottom: number, yTop: number, z: number, width: number, opts: { verticals?: number; color?: string; thick?: number } = {}): void {
  const m = mat(opts.color ?? PAL.woodDark);
  const t = opts.thick ?? 0.055;
  const h = yTop - yBottom;
  addBox(parent, width + 0.03, t, t, m, x, yBottom, z, 0, { cast: false });
  addBox(parent, width + 0.03, t, t, m, x, yTop, z, 0, { cast: false });
  const n = opts.verticals ?? 2;
  for (let i = 0; i <= n + 1; i++) {
    const px = x - width / 2 + (width * i) / (n + 1);
    addBox(parent, t, h, t, m, px, yBottom + h / 2, z, 0, { cast: false });
  }
}
