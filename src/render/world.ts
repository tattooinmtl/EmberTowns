import * as THREE from 'three';
import { GRID, HALF_GRID, WELL_RADIUS } from '../sim/config';
import { shadowMapSize, type GraphicsSettings, type ToneMappingMode } from '../settings';
import { centerOfBuilding } from '../sim/engine';
import type { Building, BuildingType, Rot, Villager } from '../sim/types';
import { createAmbient, type AmbientHandle } from './ambient';
import { MapCamera } from './camera';
import { TrafficSystem } from './traffic';
import { buildConnectorLayer } from './connectors';
import { VillagerSystem, type LifeProbe } from './villagers';
import { createBuildingModel, type ModelHandle } from './models';
import { addBox, boxGeo } from './prims';
import { ROAD_N, ROAD_S, roadKind, roadMask } from './roadShape';

export type Tool = BuildingType | 'demolish';

function threeToneMapping(mode: ToneMappingMode): THREE.ToneMapping {
  if (mode === 'reinhard') return THREE.ReinhardToneMapping;
  if (mode === 'linear') return THREE.LinearToneMapping;
  return THREE.ACESFilmicToneMapping;
}

export interface GhostUpdate {
  gx: number;
  gz: number;
  w: number;
  d: number;
  rot: Rot;
  valid: boolean;
}

interface BuildingView {
  id: string;
  type: BuildingType;
  root: THREE.Group;
  model: ModelHandle;
  /** Shape variant the model was built for (-1 for non-road buildings). */
  variant: number;
}

export class GameWorld {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly cam: MapCamera;
  private readonly canvas: HTMLCanvasElement;
  private readonly ambient: AmbientHandle;
  private readonly traffic = new TrafficSystem();
  private readonly villagers = new VillagerSystem();
  private readonly connectors = new THREE.Group();
  private connectorSig = '';
  private connectorCount = 0;
  private readonly buildingsRoot = new THREE.Group();
  private readonly ghostLayer = new THREE.Group();
  private readonly overlayLayer = new THREE.Group();
  private readonly views = new Map<string, BuildingView>();
  private buildingMap = new Map<string, Building>();
  private roadSig = '';
  private roadSet = new Set<string>();

  // ghost placement
  private ghostTool: Tool | null = null;
  private ghostRoot: THREE.Group | null = null;
  private ghostModel: ModelHandle | null = null;
  private ghostVariant = -1;
  private ghostMeshes: THREE.Mesh[] = [];
  private ghostShown = false;
  private readonly ghostMatValid = new THREE.MeshStandardMaterial({ color: '#69dd88', emissive: '#2b8f52', emissiveIntensity: 0.55, transparent: true, opacity: 0.56, depthWrite: false, flatShading: true });
  private readonly ghostMatInvalid = new THREE.MeshStandardMaterial({ color: '#ee6a5b', emissive: '#a9362a', emissiveIntensity: 0.6, transparent: true, opacity: 0.56, depthWrite: false, flatShading: true });

  // selection and coverage overlays
  private readonly selectionRoot = new THREE.Group();
  private readonly selMat = new THREE.MeshBasicMaterial({ color: '#ffd76a', transparent: true, opacity: 0.9, depthWrite: false, depthTest: false });
  private readonly coverageGroup = new THREE.Group();
  private readonly covFillMat = new THREE.MeshBasicMaterial({ color: '#66c7f2', transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide });
  private readonly covRingMat = new THREE.LineBasicMaterial({ color: '#a8e3ff', transparent: true, opacity: 0.9, depthWrite: false, depthTest: false });
  private selected: Building | null = null;

  // picking
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly hitPoint = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    // preserveDrawingBuffer lets the frame-generation overlay copy finished WebGL frames to a 2D canvas
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    const cam = new THREE.PerspectiveCamera(36, 16 / 10, 0.5, 180);
    this.cam = new MapCamera(cam);
    this.ambient = createAmbient(this.scene, this.renderer);

    this.scene.add(this.traffic.group);
    this.scene.add(this.connectors);
    this.scene.add(this.buildingsRoot);
    this.scene.add(this.villagers.group);
    this.scene.add(this.ghostLayer);
    this.scene.add(this.overlayLayer);
    this.overlayLayer.add(this.selectionRoot);
    this.overlayLayer.add(this.coverageGroup);
    this.selectionRoot.visible = false;
    this.buildCoverage();
    this.coverageGroup.visible = false;
    this.resize();
  }

  private buildCoverage(): void {
    const fillGeo = new THREE.CircleGeometry(WELL_RADIUS, 72);
    fillGeo.rotateX(-Math.PI / 2);
    const fill = new THREE.Mesh(fillGeo, this.covFillMat);
    fill.position.y = 0.052;
    fill.renderOrder = 1;
    this.coverageGroup.add(fill);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * WELL_RADIUS, 0.068, Math.sin(a) * WELL_RADIUS));
    }
    const ringGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const ring = new THREE.LineLoop(ringGeo, this.covRingMat);
    ring.renderOrder = 6;
    this.coverageGroup.add(ring);
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.cam.setViewport(w, h);
  }

  /** Apply a graphics preset / custom settings object to the live renderer and scene. */
  applyGraphics(g: GraphicsSettings): void {
    const renderer = this.renderer;
    const ratio = Math.min(window.devicePixelRatio || 1, g.maxPixelRatio) * g.resolutionScale;
    renderer.setPixelRatio(Math.max(0.25, ratio));
    renderer.toneMappingExposure = g.exposure;
    renderer.toneMapping = threeToneMapping(g.toneMapping);

    const wantShadows = g.shadows !== 'off';
    // Three r188 removed PCFSoftShadowMap (it warns and falls back to PCF), so every enabled level uses PCF.
    const wantType = THREE.PCFShadowMap;
    const shadowStateChanged = renderer.shadowMap.enabled !== wantShadows || renderer.shadowMap.type !== wantType;
    renderer.shadowMap.enabled = wantShadows;
    renderer.shadowMap.type = wantType;
    if (shadowStateChanged) {
      renderer.shadowMap.needsUpdate = true;
      // shadow map type / enabled are baked into compiled materials, so they must recompile
      this.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) if (m) m.needsUpdate = true;
      });
    }
    this.ambient.setShadowSize(shadowMapSize(g.shadows));
    this.ambient.setDetail(g.ambientDetail);
    this.resize();
  }

  /** Unmasked WebGL renderer string (or a safe fallback) for the GPU detection button. */
  getGpuInfo(): string {
    try {
      const gl = this.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) {
        const s = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
        if (typeof s === 'string' && s.trim()) return s.trim();
      }
      const s = gl.getParameter(gl.RENDERER);
      return typeof s === 'string' && s.trim() ? s.trim() : 'Unknown GPU';
    } catch {
      return 'Unknown GPU';
    }
  }

  /** Live renderer state used by the debug API to verify that settings actually took effect. */
  getGraphicsProbe(): {
    pixelRatio: number;
    shadowsEnabled: boolean;
    shadowSize: number;
    ambientDetail: string;
    toneMapping: 'aces' | 'reinhard' | 'linear' | 'other';
    exposure: number;
    gpu: string;
    preserveDrawingBuffer: boolean;
  } {
    const tm = this.renderer.toneMapping;
    const toneMapping = tm === THREE.ACESFilmicToneMapping ? 'aces' : tm === THREE.ReinhardToneMapping ? 'reinhard' : tm === THREE.LinearToneMapping ? 'linear' : 'other';
    return {
      pixelRatio: this.renderer.getPixelRatio(),
      shadowsEnabled: this.renderer.shadowMap.enabled,
      shadowSize: this.ambient.getShadowSize(),
      ambientDetail: this.ambient.getDetail(),
      toneMapping,
      exposure: this.renderer.toneMappingExposure,
      gpu: this.getGpuInfo(),
      preserveDrawingBuffer: this.renderer.getContext().getContextAttributes()?.preserveDrawingBuffer ?? false,
    };
  }

  // ------------------------------------------------------------ buildings

  sync(buildings: Building[], villagers: Villager[] = []): void {
    this.roadSet = new Set<string>();
    for (const b of buildings) if (b.type === 'road') this.roadSet.add(b.gx + ',' + b.gz);
    const alive = new Set<string>();
    for (const b of buildings) {
      alive.add(b.id);
      if (!this.views.has(b.id)) this.addView(b);
    }
    for (const [id, v] of [...this.views]) {
      if (!alive.has(id)) {
        this.buildingsRoot.remove(v.root);
        v.model.dispose?.();
        this.views.delete(id);
      }
    }
    this.buildingMap = new Map(buildings.map((b) => [b.id, b]));

    const roads = buildings.filter((b) => b.type === 'road').map((b) => b.gx + ',' + b.gz).join('|');
    if (roads !== this.roadSig) {
      this.roadSig = roads;
      this.traffic.sync(buildings.filter((b) => b.type === 'road').map((b) => ({ x: b.gx, z: b.gz })));
      // re-shape every road tile whose neighbour mask changed (straight -> T, T -> cross, ...)
      for (const [id, v] of this.views) {
        if (v.type !== 'road') continue;
        const b = this.buildingMap.get(id);
        if (!b) continue;
        const mask = this.roadMaskAt(b.gx, b.gz);
        if (mask === v.variant) continue;
        const model = createBuildingModel('road', this.seedFor(b), mask);
        v.root.remove(v.model.group);
        v.model.dispose?.();
        v.root.add(model.group);
        v.model = model;
        v.variant = mask;
        v.root.rotation.y = 0;
      }
    }

    // connector paths from every road-linked building's edge to its road tile
    let cSig = '';
    for (const b of buildings) cSig += b.id + ':' + (b.roadLink ? b.roadLink.x + '.' + b.roadLink.z : '-') + ';';
    if (cSig !== this.connectorSig) {
      this.connectorSig = cSig;
      this.connectors.clear();
      const layer = buildConnectorLayer(buildings);
      this.connectors.add(layer.group);
      this.connectorCount = layer.count;
    }

    this.villagers.sync(buildings, villagers);
  }

  private seedFor(b: Pick<Building, 'gx' | 'gz' | 'rot'>): number {
    return (Math.abs(Math.imul(b.gx + 3, 73856093) ^ Math.imul(b.gz + 5, 19349663) ^ Math.imul(b.rot + 1, 83492791)) % 99991) + 1;
  }

  /** Bitmask of road neighbours for a grid cell, from the latest synced road set. */
  private roadMaskAt(gx: number, gz: number): number {
    return roadMask(gx, gz, (x, z) => this.roadSet.has(x + ',' + z));
  }

  private addView(b: Building): void {
    const isRoad = b.type === 'road';
    const variant = isRoad ? this.roadMaskAt(b.gx, b.gz) : -1;
    const model = createBuildingModel(b.type, this.seedFor(b), variant);
    const root = new THREE.Group();
    const c = centerOfBuilding(b);
    root.position.set(c.x, 0.02, c.z);
    // road tiles encode their world directions in the model itself, so they stay unrotated
    root.rotation.y = isRoad ? 0 : (b.rot * Math.PI) / 2;
    root.add(model.group);
    root.userData.buildingId = b.id;
    this.buildingsRoot.add(root);
    this.views.set(b.id, { id: b.id, type: b.type, root, model, variant });
  }

  updateBuildingState(): void {
    // views read the live Building objects each frame
  }

  // ------------------------------------------------------------ ghost

  setGhostTool(tool: Tool | null): void {
    this.clearGhost();
    this.ghostTool = tool;
    this.ghostShown = false;
    if (!tool) {
      this.refreshCoverage();
      return;
    }
    if (tool === 'demolish') {
      const root = new THREE.Group();
      const box = new THREE.Mesh(boxGeo(1, 1, 1), this.ghostMatInvalid);
      box.position.y = 0.5;
      box.renderOrder = 5;
      root.add(box);
      this.ghostMeshes = [box];
      this.ghostRoot = root;
      root.visible = false;
      this.ghostLayer.add(root);
    } else {
      this.buildGhostModel(tool, tool === 'road' ? ROAD_N | ROAD_S : -1);
    }
    this.refreshCoverage();
  }

  /** Build (or rebuild) the translucent ghost preview for a building type and shape variant. */
  private buildGhostModel(tool: BuildingType, variant: number): void {
    const model = createBuildingModel(tool, 4242 + tool.length * 17, variant);
    this.ghostModel = model;
    this.ghostVariant = variant;
    const hide = (o: THREE.Object3D): void => {
      if (o.userData.noGhost) {
        o.visible = false;
        return;
      }
      for (const c of o.children) hide(c);
    };
    hide(model.group);
    const meshes: THREE.Mesh[] = [];
    model.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if ((mesh as unknown as { isMesh?: boolean }).isMesh) {
        mesh.material = this.ghostMatValid;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.renderOrder = 5;
        meshes.push(mesh);
      }
    });
    this.ghostMeshes = meshes;
    const root = new THREE.Group();
    root.add(model.group);
    root.visible = false;
    this.ghostRoot = root;
    this.ghostLayer.add(root);
  }

  private discardGhostModel(): void {
    if (this.ghostRoot) this.ghostLayer.remove(this.ghostRoot);
    this.ghostModel?.dispose?.();
    this.ghostModel = null;
    this.ghostRoot = null;
    this.ghostMeshes = [];
    this.ghostVariant = -1;
  }

  private clearGhost(): void {
    this.discardGhostModel();
    this.ghostShown = false;
  }

  updateGhost(update: GhostUpdate | null): void {
    if (!this.ghostRoot || !this.ghostTool) return;
    if (!update) {
      this.ghostRoot.visible = false;
      this.ghostShown = false;
      this.refreshCoverage();
      return;
    }
    const cx = update.gx + update.w / 2 - HALF_GRID;
    const cz = update.gz + update.d / 2 - HALF_GRID;
    if (this.ghostTool === 'demolish') {
      this.ghostRoot.position.set(cx, 0.06, cz);
      this.ghostRoot.rotation.y = 0;
      const box = this.ghostMeshes[0];
      box.scale.set(update.w * 0.96, 0.9, update.d * 0.96);
      box.position.y = 0.45;
      this.ghostRoot.visible = true;
    } else {
      // the road ghost previews the junction shape it would become against the existing roads
      if (this.ghostTool === 'road') {
        const mask = this.roadMaskAt(update.gx, update.gz);
        if (mask !== this.ghostVariant) {
          this.discardGhostModel();
          this.buildGhostModel('road', mask);
        }
      }
      if (this.ghostRoot) {
        this.ghostRoot.position.set(cx, 0.03, cz);
        this.ghostRoot.rotation.y = this.ghostTool === 'road' ? 0 : (update.rot * Math.PI) / 2;
        const m = update.valid ? this.ghostMatValid : this.ghostMatInvalid;
        for (const mesh of this.ghostMeshes) mesh.material = m;
        this.ghostRoot.visible = true;
      }
    }
    this.ghostShown = true;
    if (this.ghostTool === 'well') {
      this.coverageGroup.position.set(cx, 0, cz);
      this.coverageGroup.visible = true;
    } else {
      this.refreshCoverage();
    }
  }

  private refreshCoverage(): void {
    if (this.ghostTool === 'well' && this.ghostShown && this.ghostRoot) {
      this.coverageGroup.position.set(this.ghostRoot.position.x, 0, this.ghostRoot.position.z);
      this.coverageGroup.visible = true;
      return;
    }
    if (this.selected && this.selected.type === 'well') {
      const c = centerOfBuilding(this.selected);
      this.coverageGroup.position.set(c.x, 0, c.z);
      this.coverageGroup.visible = true;
    } else {
      this.coverageGroup.visible = false;
    }
  }

  // ------------------------------------------------------------ selection

  setSelection(b: Building | null): void {
    this.selected = b;
    this.selectionRoot.clear();
    if (!b) {
      this.selectionRoot.visible = false;
      this.refreshCoverage();
      return;
    }
    const c = centerOfBuilding(b);
    this.selectionRoot.position.set(c.x, 0, c.z);
    const w = b.w;
    const d = b.d;
    const t = 0.075;
    const h = 0.06;
    const y = 0.17;
    addBox(this.selectionRoot, w, h, t, this.selMat, 0, y, d / 2 - t / 2, 0, { cast: false, receive: false });
    addBox(this.selectionRoot, w, h, t, this.selMat, 0, y, -d / 2 + t / 2, 0, { cast: false, receive: false });
    addBox(this.selectionRoot, t, h, d, this.selMat, w / 2 - t / 2, y, 0, 0, { cast: false, receive: false });
    addBox(this.selectionRoot, t, h, d, this.selMat, -w / 2 + t / 2, y, 0, 0, { cast: false, receive: false });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      addBox(this.selectionRoot, 0.11, 0.2, 0.11, this.selMat, sx * (w / 2 - 0.055), 0.1, sz * (d / 2 - 0.055), 0, { cast: false, receive: false });
    }
    this.selectionRoot.visible = true;
    this.refreshCoverage();
  }

  // ------------------------------------------------------------ picking

  private setRay(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.cam.camera);
  }

  pointerToGround(clientX: number, clientY: number): { x: number; z: number } | null {
    this.setRay(clientX, clientY);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.hitPoint);
    if (!hit) return null;
    return { x: this.hitPoint.x, z: this.hitPoint.z };
  }

  pickBuildingId(clientX: number, clientY: number): string | null {
    this.setRay(clientX, clientY);
    const hits = this.raycaster.intersectObjects(this.buildingsRoot.children, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o) {
        if (typeof o.userData.buildingId === 'string') return o.userData.buildingId;
        o = o.parent;
      }
    }
    return null;
  }

  pickCell(clientX: number, clientY: number): { gx: number; gz: number } | null {
    const p = this.pointerToGround(clientX, clientY);
    if (!p) return null;
    const gx = Math.floor(p.x + HALF_GRID);
    const gz = Math.floor(p.z + HALF_GRID);
    if (gx < 0 || gz < 0 || gx >= GRID || gz >= GRID) return null;
    return { gx, gz };
  }

  // ------------------------------------------------------------ frame

  update(dtSim: number, dtReal: number, simTime: number, realTime: number): void {
    this.ambient.update(dtReal, realTime);
    this.traffic.update(dtSim, simTime);
    this.villagers.update(dtSim, simTime);
    for (const [id, v] of this.views) {
      const b = this.buildingMap.get(id) ?? null;
      v.model.update(dtSim, b, simTime);
    }
    this.selMat.opacity = 0.72 + 0.23 * Math.sin(realTime * 5.2);
    this.covRingMat.opacity = 0.75 + 0.2 * Math.sin(realTime * 3.2);
  }

  render(): void {
    this.renderer.render(this.scene, this.cam.camera);
  }

  getProbes(): { views: Record<string, Record<string, number | string | boolean>>; traffic: { x: number; z: number; visible: number }; connectors: { count: number }; life: LifeProbe; viewCount: number; ghostVisible: boolean; ghost: { visible: boolean; roadMask: number | null; roadKind: string | null }; coverageVisible: boolean; selected: string | null } {
    const views: Record<string, Record<string, number | string | boolean>> = {};
    for (const [id, v] of this.views) {
      views[id] = { type: v.type, ...(v.model.probe?.() ?? {}) };
    }
    // shape variant of the translucent road ghost currently on screen (null when no road ghost is shown)
    const ghostRoadMask = this.ghostTool === 'road' && this.ghostShown && this.ghostRoot ? this.ghostVariant : null;
    return {
      views,
      traffic: this.traffic.probe(),
      connectors: { count: this.connectorCount },
      life: this.villagers.probe(),
      viewCount: this.views.size,
      ghostVisible: this.ghostShown,
      ghost: { visible: this.ghostShown, roadMask: ghostRoadMask, roadKind: ghostRoadMask === null ? null : roadKind(ghostRoadMask) },
      coverageVisible: this.coverageGroup.visible,
      selected: this.selected?.id ?? null,
    };
  }
}
