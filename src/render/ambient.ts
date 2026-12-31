import * as THREE from 'three';
import type { AmbientDetail } from '../settings';
import { PAL, mat, dodecaGeo, icoGeo } from './prims';
import { rng } from './prims';

export interface AmbientHandle {
  update(dt: number, elapsed: number): void;
  /** Rebuild the island, pond, decorative forest and fog/shadow extents for a map edge length in tiles. */
  setGridSize(grid: number): void;
  setShadowSize(size: number): void;
  getShadowSize(): number;
  setDetail(detail: AmbientDetail): void;
  getDetail(): AmbientDetail;
}

function roundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function makeGrassTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rnd = rng(424242);
  ctx.fillStyle = '#78994c';
  ctx.fillRect(0, 0, size, size);
  const blobs = ['#6f9045', '#84a554', '#719247', '#8bab59', '#67883f', '#93b060'];
  for (let i = 0; i < 260; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 22 + rnd() * 95;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    const col = blobs[Math.floor(rnd() * blobs.length)];
    grad.addColorStop(0, col);
    grad.addColorStop(1, 'rgba(120,153,76,0)');
    ctx.globalAlpha = 0.16 + rnd() * 0.14;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const blades = ['#5d7e3b', '#6b8d42', '#89aa58', '#93b361', '#547536', '#7fa04f'];
  for (let i = 0; i < 10500; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const len = 3 + rnd() * 8;
    const a = -Math.PI / 2 + (rnd() - 0.5) * 1.1;
    ctx.strokeStyle = blades[Math.floor(rnd() * blades.length)];
    ctx.globalAlpha = 0.35 + rnd() * 0.35;
    ctx.lineWidth = 0.8 + rnd() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const flowers = ['#f6efd9', '#f2dd7a', '#f3f0e6', '#e9b7bd'];
  for (let i = 0; i < 90; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    ctx.fillStyle = flowers[Math.floor(rnd() * flowers.length)];
    ctx.beginPath();
    ctx.arc(x, y, 1.1 + rnd() * 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d8b24e';
    ctx.beginPath();
    ctx.arc(x + 0.5, y, 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

export function createAmbient(scene: THREE.Scene, renderer: THREE.WebGLRenderer, gridSize = 28): AmbientHandle {
  scene.background = new THREE.Color('#bfd5d8');
  scene.fog = new THREE.Fog('#dcd2bd', 40, 92);

  // ---------------- sky dome (unit sphere scaled to the map in applyGridScale)
  const skyGeo = new THREE.SphereGeometry(1, 20, 12);
  const skyPos = skyGeo.attributes.position;
  const colors = new Float32Array(skyPos.count * 3);
  const cHorizon = new THREE.Color('#f3d9b8');
  const cMid = new THREE.Color('#b9d6dd');
  const cTop = new THREE.Color('#7eaecb');
  const tmpC = new THREE.Color();
  for (let i = 0; i < skyPos.count; i++) {
    const y = skyPos.getY(i);
    const t = Math.max(0, Math.min(1, y * 0.5 + 0.5));
    if (t < 0.52) tmpC.copy(cHorizon).lerp(cMid, t / 0.52);
    else tmpC.copy(cMid).lerp(cTop, (t - 0.52) / 0.48);
    colors[i * 3] = tmpC.r;
    colors[i * 3 + 1] = tmpC.g;
    colors[i * 3 + 2] = tmpC.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -10;
  sky.scale.setScalar(95);
  scene.add(sky);

  // ---------------- lights
  const hemi = new THREE.HemisphereLight(0xfff3de, 0x596a48, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe0ad, 2.55);
  sun.position.set(-14, 23, 11);
  sun.castShadow = true;
  let shadowSize = 2048;
  let detail: AmbientDetail = 'high';
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.left = -24;
  sun.shadow.camera.right = 24;
  sun.shadow.camera.top = 24;
  sun.shadow.camera.bottom = -24;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 65;
  sun.shadow.bias = -0.00045;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0xcfe2ff, 0.38);
  fill.position.set(15, 9, -13);
  scene.add(fill);

  // ---------------- island (rebuilt when the map size changes)
  let surf: THREE.PlaneGeometry | null = null;
  let sp: THREE.BufferAttribute | null = null;
  let baseRC: Array<[number, number]> = [];
  let pondMat: THREE.MeshStandardMaterial | null = null;
  let lilies: THREE.Mesh[] = [];
  let island = new THREE.Group();
  scene.add(island);

  const buildIsland = (grid: number): void => {
    scene.remove(island);
    island = new THREE.Group();
    scene.add(island);
    lilies = [];
    baseRC = [];
    const half = grid / 2;
    const size = grid + 14;
    const grassSize = size - 0.4;
    const halfG = grassSize / 2;

    const rockMat = new THREE.MeshStandardMaterial({ color: '#8a7357', roughness: 1, flatShading: true });
    const slabShape = roundedRectShape(size + 0.4, size + 0.4, 3.3);
    const slabGeo = new THREE.ExtrudeGeometry(slabShape, { depth: 2.4, bevelEnabled: false, curveSegments: 10, steps: 1 });
    slabGeo.rotateX(-Math.PI / 2);
    slabGeo.translate(0, -2.4, 0);
    const slab = new THREE.Mesh(slabGeo, rockMat);
    slab.receiveShadow = true;
    island.add(slab);

    const baseShape = roundedRectShape(size + 1.3, size + 1.3, 3.7);
    const baseGeo = new THREE.ExtrudeGeometry(baseShape, { depth: 0.9, bevelEnabled: false, curveSegments: 10, steps: 1 });
    baseGeo.rotateX(-Math.PI / 2);
    baseGeo.translate(0, -3.25, 0);
    const base = new THREE.Mesh(baseGeo, new THREE.MeshStandardMaterial({ color: '#6f604e', roughness: 1, flatShading: true }));
    island.add(base);

    const grassShape = roundedRectShape(grassSize, grassSize, 3.0);
    const grassGeo = new THREE.ShapeGeometry(grassShape, 10);
    const gp = grassGeo.attributes.position;
    const guv = grassGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < gp.count; i++) {
      guv.setXY(i, (gp.getX(i) + grassSize / 2) / grassSize, (gp.getY(i) + grassSize / 2) / grassSize);
    }
    grassGeo.rotateX(-Math.PI / 2);
    const grassTex = makeGrassTexture(renderer);
    const grass = new THREE.Mesh(grassGeo, new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, color: '#ffffff' }));
    grass.position.y = 0.02;
    grass.receiveShadow = true;
    island.add(grass);

    // ---------------- pond (outside the buildable grid)
    const pondX = half + 3.45;
    const pondZ = 2.7;
    const pondRX = 2.35;
    const pondRZ = 3.65;
    surf = new THREE.PlaneGeometry(2, 2, 14, 14);
    surf.rotateX(-Math.PI / 2);
    sp = surf.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      let x = sp.getX(i);
      let z = sp.getZ(i);
      const rr = Math.hypot(x, z);
      if (rr > 1) { x /= rr; z /= rr; }
      baseRC.push([x, z]);
      sp.setXYZ(i, x, 0, z);
    }
    pondMat = new THREE.MeshStandardMaterial({ color: PAL.water, roughness: 0.2, metalness: 0.14, flatShading: true, transparent: true, opacity: 0.93 });
    const pond = new THREE.Mesh(surf, pondMat);
    pond.scale.set(pondRX, 1, pondRZ);
    pond.position.set(pondX, 0.085, pondZ);
    pond.receiveShadow = true;
    island.add(pond);
    const prnd = rng(99117);
    const rimMats = [mat(PAL.stone), mat(PAL.stoneWarm), mat(PAL.stoneDark)];
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + prnd() * 0.15;
      const r = 0.96 + prnd() * 0.12;
      const x = pondX + Math.cos(a) * pondRX * r;
      const z = pondZ + Math.sin(a) * pondRZ * r;
      const s = 0.2 + prnd() * 0.16;
      const rock = new THREE.Mesh(dodecaGeo(1), rimMats[i % 3]);
      rock.position.set(x, 0.1 + prnd() * 0.05, z);
      rock.scale.set(s, s * 0.65, s);
      rock.rotation.y = prnd() * 3;
      rock.castShadow = true;
      rock.receiveShadow = true;
      island.add(rock);
    }
    for (let c = 0; c < 4; c++) {
      const a = 1.2 + c * 0.9 + prnd() * 0.4;
      const bx = pondX + Math.cos(a) * pondRX * 0.94;
      const bz = pondZ + Math.sin(a) * pondRZ * 0.94;
      for (let k = 0; k < 3; k++) {
        const rx = bx + (k - 1) * 0.11;
        const rz = bz + (prnd() - 0.5) * 0.15;
        const h = 0.55 + prnd() * 0.35;
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, h, 5), mat(PAL.leafDark));
        stalk.position.set(rx, 0.1 + h / 2, rz);
        stalk.castShadow = false;
        island.add(stalk);
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.17, 6), mat(PAL.woodDark));
        top.position.set(rx, 0.1 + h + 0.02, rz);
        top.castShadow = false;
        island.add(top);
      }
    }
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + 0.5;
      const lx = pondX + Math.cos(a) * pondRX * (0.25 + i * 0.11);
      const lz = pondZ + Math.sin(a) * pondRZ * (0.2 + i * 0.1);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.22 - i * 0.02, 0.22 - i * 0.02, 0.025, 10), mat(i % 2 ? PAL.leaf : PAL.leafLight));
      pad.position.set(lx, 0.1, lz);
      pad.receiveShadow = true;
      pad.castShadow = false;
      island.add(pad);
      lilies.push(pad);
    }

    // ---------------- instanced decorative forest and rocks around the buildable grid
    const insideIsland = (x: number, z: number, margin = 0) => {
      const lim = halfG - 0.2 - margin;
      const corner = 4.4;
      const ax = Math.abs(x);
      const az = Math.abs(z);
      if (ax > lim || az > lim) return false;
      if (ax > lim - corner && az > lim - corner) {
        return Math.hypot(ax - (lim - corner), az - (lim - corner)) <= corner;
      }
      return true;
    };
    const inPondZone = (x: number, z: number) => ((x - pondX) / (pondRX + 1.1)) ** 2 + ((z - pondZ) / (pondRZ + 1.1)) ** 2 < 1;
    const ringArea = size * size - grid * grid;
    const density = Math.max(0.35, ringArea / 980);
    const scatterLim = halfG + 0.35;
    const clearTree = half + 1.35;
    const clearRock = half + 1.1;

    const trnd = rng(135791);
    const pineTarget = Math.round(52 * density);
    const oakTarget = Math.round(36 * density);
    const pines: Array<{ x: number; z: number; s: number; rot: number; layerScale: number[] }> = [];
    const oaks: Array<{ x: number; z: number; s: number; rot: number; layerScale: number[] }> = [];
    let guard = 0;
    while ((pines.length < pineTarget || oaks.length < oakTarget) && guard++ < Math.round(6000 * Math.max(1, density))) {
      const x = (trnd() * 2 - 1) * scatterLim;
      const z = (trnd() * 2 - 1) * scatterLim;
      if (!insideIsland(x, z, 0.7)) continue;
      if (Math.abs(x) < clearTree && Math.abs(z) < clearTree) continue; // keep the buildable grid and its rim clear
      if (inPondZone(x, z)) continue;
      const isPine = trnd() < 0.58;
      if (isPine && pines.length < pineTarget) {
        pines.push({ x, z, s: 0.92 + trnd() * 0.55, rot: trnd() * 6.28, layerScale: [0.9 + trnd() * 0.25, 0.9 + trnd() * 0.25, 0.9 + trnd() * 0.25] });
      } else if (!isPine && oaks.length < oakTarget) {
        oaks.push({ x, z, s: 0.85 + trnd() * 0.45, rot: trnd() * 6.28, layerScale: [0.9 + trnd() * 0.3, 0.85 + trnd() * 0.3, 0.85 + trnd() * 0.3] });
      }
    }
    const dummy = new THREE.Object3D();
    const allTrees = [...pines, ...oaks];
    const trunkGeo = new THREE.CylinderGeometry(0.13, 0.2, 0.95, 6);
    const trunkInst = new THREE.InstancedMesh(trunkGeo, mat('#6d4f35'), allTrees.length);
    allTrees.forEach((t, i) => {
      dummy.position.set(t.x, 0.475 * t.s, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.set(t.s, t.s, t.s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
    });
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;
    trunkInst.frustumCulled = false;
    island.add(trunkInst);

    const pineLayers: Array<{ r: number; h: number; base: number; color: string }> = [
      { r: 1.08, h: 1.35, base: 0.62, color: '#3f6a41' },
      { r: 0.84, h: 1.18, base: 1.28, color: '#4b7947' },
      { r: 0.58, h: 0.98, base: 1.95, color: '#58894f' },
    ];
    pineLayers.forEach((layer, li) => {
      const geo = new THREE.ConeGeometry(layer.r, layer.h, 7, 1);
      const inst = new THREE.InstancedMesh(geo, mat(layer.color), pines.length);
      pines.forEach((t, i) => {
        const ls = t.layerScale[li];
        dummy.position.set(t.x, (layer.base + layer.h / 2) * t.s, t.z);
        dummy.rotation.set(0, t.rot + li * 0.4, 0);
        dummy.scale.set(t.s * ls, t.s * ls, t.s * ls);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      island.add(inst);
    });

    const oakLayers: Array<{ ox: number; oy: number; oz: number; sx: number; sy: number; sz: number; color: string }> = [
      { ox: 0, oy: 1.72, oz: 0, sx: 1.08, sy: 0.95, sz: 1.08, color: '#5d8a46' },
      { ox: 0.62, oy: 1.42, oz: 0.24, sx: 0.74, sy: 0.7, sz: 0.74, color: '#6e9b4f' },
      { ox: -0.52, oy: 1.48, oz: -0.28, sx: 0.8, sy: 0.72, sz: 0.8, color: '#7ca656' },
    ];
    oakLayers.forEach((layer, li) => {
      const geo = new THREE.IcosahedronGeometry(0.9, 1);
      const inst = new THREE.InstancedMesh(geo, mat(layer.color), oaks.length);
      oaks.forEach((t, i) => {
        const ls = t.layerScale[li] * t.s;
        dummy.position.set(t.x + layer.ox * t.s, layer.oy * t.s, t.z + layer.oz * t.s);
        dummy.rotation.set(0, t.rot + li * 0.7, 0);
        dummy.scale.set(ls * layer.sx, ls * layer.sy, ls * layer.sz);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      island.add(inst);
    });

    // rocks and bushes via instancing
    const rockTarget = Math.round(26 * density);
    const bushTarget = Math.round(34 * density);
    const rockPts: Array<{ x: number; z: number; s: number }> = [];
    const bushPts: Array<{ x: number; z: number; s: number }> = [];
    guard = 0;
    while ((rockPts.length < rockTarget || bushPts.length < bushTarget) && guard++ < Math.round(3000 * Math.max(1, density))) {
      const x = (trnd() * 2 - 1) * (halfG + 0.15);
      const z = (trnd() * 2 - 1) * (halfG + 0.15);
      if (!insideIsland(x, z, 0.6)) continue;
      if (Math.abs(x) < clearRock && Math.abs(z) < clearRock) continue;
      if (inPondZone(x, z)) {
        if (rockPts.length < rockTarget && trnd() < 0.4) rockPts.push({ x, z, s: 0.16 + trnd() * 0.16 });
        continue;
      }
      if (rockPts.length < rockTarget) rockPts.push({ x, z, s: 0.18 + trnd() * 0.3 });
      if (bushPts.length < bushTarget) bushPts.push({ x, z, s: 0.32 + trnd() * 0.3 });
    }
    const rockInst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), mat(PAL.stoneWarm), rockPts.length);
    rockPts.forEach((r, i) => {
      dummy.position.set(r.x, r.s * 0.5, r.z);
      dummy.rotation.set(trnd() * 0.5, trnd() * 6, trnd() * 0.4);
      dummy.scale.set(r.s * 1.2, r.s * 0.75, r.s);
      dummy.updateMatrix();
      rockInst.setMatrixAt(i, dummy.matrix);
    });
    rockInst.castShadow = true;
    rockInst.receiveShadow = true;
    rockInst.frustumCulled = false;
    island.add(rockInst);
    const bushMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true });
    const bushInst = new THREE.InstancedMesh(icoGeo(1, 0), bushMat, bushPts.length);
    const bushColors = ['#5c8447', '#6e9650', '#7ea457', '#4f7841'];
    const bc = new THREE.Color();
    bushPts.forEach((b, i) => {
      dummy.position.set(b.x, b.s * 0.6, b.z);
      dummy.rotation.set(0, trnd() * 6, 0);
      dummy.scale.set(b.s * 1.15, b.s * 0.8, b.s);
      dummy.updateMatrix();
      bushInst.setMatrixAt(i, dummy.matrix);
      bc.set(bushColors[i % bushColors.length]);
      bushInst.setColorAt(i, bc);
    });
    bushInst.castShadow = true;
    bushInst.receiveShadow = true;
    bushInst.frustumCulled = false;
    island.add(bushInst);
  };

  // ---------------- clouds
  const clouds: Array<{ group: THREE.Group; speed: number; bx: number; bz: number }> = [];
  const cloudMat = new THREE.MeshStandardMaterial({ color: '#faf5ea', roughness: 1, emissive: '#fff3e0', emissiveIntensity: 0.28, transparent: true, opacity: 0.94, depthWrite: false, flatShading: true });
  const cloudRnd = rng(5150);
  let cloudScale = 1;
  for (let i = 0; i < 6; i++) {
    const cg = new THREE.Group();
    const puffs = 3 + Math.floor(cloudRnd() * 2);
    for (let k = 0; k < puffs; k++) {
      const puff = new THREE.Mesh(icoGeo(1, 1), cloudMat);
      puff.position.set((k - (puffs - 1) / 2) * 1.7 + (cloudRnd() - 0.5) * 0.6, (cloudRnd() - 0.5) * 0.35, (cloudRnd() - 0.5) * 0.8);
      const s = 1.15 + cloudRnd() * 0.65;
      puff.scale.set(s * 1.25, s * 0.62, s);
      puff.castShadow = false;
      puff.receiveShadow = false;
      cg.add(puff);
    }
    const bx = -28 + cloudRnd() * 54;
    const bz = -22 + cloudRnd() * 30;
    cg.position.set(bx, 12.5 + cloudRnd() * 4.5, bz);
    cg.rotation.y = cloudRnd() * 3;
    scene.add(cg);
    clouds.push({ group: cg, speed: 0.25 + cloudRnd() * 0.28, bx, bz });
  }

  // ---------------- birds
  const birds: Array<{ group: THREE.Group; wingL: THREE.Group; wingR: THREE.Group; cx: number; cz: number; r: number; speed: number; phase: number; y: number }> = [];
  const birdMat = mat('#3d3a36', { roughness: 0.9 });
  const brnd = rng(8080);
  for (let i = 0; i < 5; i++) {
    const bg = new THREE.Group();
    addBirdBody(bg, birdMat);
    const wingL = new THREE.Group();
    const wingR = new THREE.Group();
    const wl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.12), birdMat);
    wl.position.x = -0.17;
    wingL.add(wl);
    const wr = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.12), birdMat);
    wr.position.x = 0.17;
    wingR.add(wr);
    wingL.position.x = -0.05;
    wingR.position.x = 0.05;
    bg.add(wingL, wingR);
    bg.scale.setScalar(0.85 + brnd() * 0.35);
    scene.add(bg);
    birds.push({ group: bg, wingL, wingR, cx: -2 + brnd() * 4, cz: -1 + brnd() * 4, r: 5.5 + brnd() * 5.5, speed: 0.16 + brnd() * 0.13, phase: brnd() * 6.28, y: 7.2 + brnd() * 2.8 });
  }

  const applyDetail = (): void => {
    for (const c of clouds) c.group.visible = detail !== 'low';
    for (const b of birds) b.group.visible = detail === 'high';
  };

  /** Scale fog, sky, sun shadow extents and the cloud band to a map edge length in tiles. */
  const applyGridScale = (grid: number): void => {
    const size = grid + 14;
    const half = grid / 2;
    sky.scale.setScalar(size * 2.26);
    scene.fog = new THREE.Fog('#dcd2bd', size * 0.95, size * 2.2);
    const ext = half + 10;
    sun.shadow.camera.left = -ext;
    sun.shadow.camera.right = ext;
    sun.shadow.camera.top = ext;
    sun.shadow.camera.bottom = -ext;
    sun.shadow.camera.far = 65 + (size - 42) * 1.6;
    sun.shadow.camera.updateProjectionMatrix();
    cloudScale = size / 42;
    for (const c of clouds) {
      c.group.position.x = c.bx * cloudScale;
      c.group.position.z = c.bz * cloudScale;
    }
    buildIsland(grid);
  };

  applyGridScale(gridSize);

  return {
    setGridSize(grid: number) {
      applyGridScale(grid);
    },
    setShadowSize(size: number) {
      const next = Math.max(0, Math.round(size));
      if (next === shadowSize) return;
      shadowSize = next;
      if (next <= 0) return;
      sun.shadow.mapSize.set(next, next);
      // drop the old render target so the next frame builds one at the new size
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    },
    getShadowSize() {
      return shadowSize;
    },
    setDetail(next: AmbientDetail) {
      detail = next;
      applyDetail();
    },
    getDetail() {
      return detail;
    },
    update(dt: number, elapsed: number) {
      // pond surface ripples (local vertex heights)
      if (sp && surf && pondMat) {
        for (let i = 0; i < sp.count; i++) {
          const [x, z] = baseRC[i];
          const h = Math.sin(elapsed * 1.6 + x * 4.6 + z * 3.1) * 0.032 + Math.sin(elapsed * 2.3 + x * 2.2 - z * 5.0) * 0.022;
          sp.setY(i, h);
        }
        sp.needsUpdate = true;
        surf.computeVertexNormals();
        pondMat.color.setHSL(0.54, 0.42, 0.5 + Math.sin(elapsed * 0.7) * 0.02);
      }
      for (let i = 0; i < lilies.length; i++) {
        const l = lilies[i];
        l.position.y = 0.105 + Math.sin(elapsed * 1.8 + i * 1.4) * 0.018;
        l.rotation.y = elapsed * 0.08 * (i % 2 ? 1 : -1);
      }
      if (detail !== 'low') for (const c of clouds) {
        c.group.position.x += c.speed * dt;
        const wrap = 34 * cloudScale;
        if (c.group.position.x > wrap) c.group.position.x = -wrap;
      }
      if (detail === 'high') for (const b of birds) {
        const u = elapsed * b.speed + b.phase;
        const x = b.cx + Math.cos(u) * b.r;
        const z = b.cz + Math.sin(u) * b.r;
        const dx = -Math.sin(u) * b.r;
        const dz = Math.cos(u) * b.r;
        b.group.position.set(x, b.y + Math.sin(elapsed * 0.9 + b.phase) * 0.55, z);
        b.group.rotation.y = Math.atan2(dx, dz);
        const flap = Math.sin(elapsed * 8.5 + b.phase) * 0.62;
        b.wingL.rotation.z = -flap;
        b.wingR.rotation.z = flap;
      }
    },
  };
}

function addBirdBody(g: THREE.Group, m: THREE.Material): void {
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 0), m);
  body.scale.set(0.8, 0.75, 1.7);
  body.castShadow = false;
  g.add(body);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.025, 0.2), m);
  tail.position.z = -0.18;
  g.add(tail);
}
