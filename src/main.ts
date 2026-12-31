import './styles.css';
import { BUILDING_DEFS, HALF_GRID, MAP_SIZES, type MapSize } from './sim/config';
import { TownEngine, centerOfBuilding, footprintFor } from './sim/engine';
import type { AddonType, BakeryMode, ParcelId, Rot, Snapshot } from './sim/types';
import type { MapCamera } from './render/camera';
import { GameWorld, isZoneTool, zoneOfTool, type Tool } from './render/world';
import { loadSettings, type GraphicsSettings } from './settings';
import { Hud, type CameraCmd, type ToastTone } from './ui/hud';
import { MenuUI } from './ui/menu';
import { readSave, writeSave, type SaveMeta } from './save';

interface GhostDebug {
  tool: Tool;
  gx: number;
  gz: number;
  w: number;
  d: number;
  rot: Rot;
  valid: boolean;
  shown: boolean;
  reason?: string;
}

interface SettingsDebug extends GraphicsSettings {
  fps: number;
  renderFps: number;
  generatedFrames: number;
  frameGenActive: boolean;
  menuOpen: boolean;
  settingsOpen: boolean;
  helpOpen: boolean;
  runtime: ReturnType<GameWorld['getGraphicsProbe']>;
}

interface EmberDebug {
  ready: boolean;
  readonly engine: TownEngine;
  mapSize(): MapSize;
  newGame(grid: number): void;
  continueFromSave(): boolean;
  saveNow(): boolean;
  saveMeta(): SaveMeta | null;
  world: GameWorld;
  cam: MapCamera;
  snapshot(): Snapshot;
  advance(seconds: number): Snapshot;
  refresh(): void;
  screenOfCell(gx: number, gz: number, y?: number): { x: number; y: number };
  screenOfWorld(x: number, z: number, y?: number): { x: number; y: number };
  screenOfBuilding(id: string, y?: number): { x: number; y: number } | null;
  probes(): ReturnType<GameWorld['getProbes']>;
  ghost(): GhostDebug | null;
  pointerCell(): { gx: number; gz: number } | null;
  tool(): Tool | null;
  rot(): Rot;
  select(id: string | null): void;
  setTool(tool: Tool | null): void;
  settings(): SettingsDebug;
}

declare global {
  interface Window {
    __ember?: EmberDebug;
  }
}

const canvas = document.getElementById('scene') as HTMLCanvasElement;
let engine = new TownEngine(MAP_SIZES.small);
const world = new GameWorld(canvas);
let settings: GraphicsSettings = loadSettings();

let inMenu = true;
let tool: Tool | null = null;
let rot: Rot = 0;
let selectedId: string | null = null;
const keys = new Set<string>();
const pointer = { x: 0, y: 0, inside: false };
let lastGhost: GhostDebug | null = null;
let demolishTargetId: string | null = null;
let simTime = 0;
let realTime = 0;
let hudAccum = 0;
let ghostFrameSkip = 0;
let booted = false;
let saveAccum = 0;
const AUTOSAVE_SECONDS = 8;

// ---------------------------------------------------------------- frame generation + FPS

const fgOverlay = document.getElementById('fg-overlay') as HTMLCanvasElement;
const fgOverlayCtx = fgOverlay.getContext('2d');
const fpsCounter = document.getElementById('fps-counter') as HTMLElement;
const EMPTY_KEYS = new Set<string>();

interface FgBuf {
  c: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

function makeFgBuf(): FgBuf | null {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  return ctx ? { c, ctx } : null;
}

let fgPrev: FgBuf | null = makeFgBuf();
let fgCur: FgBuf | null = makeFgBuf();
let fgActive = false;
/** 0: next presented tick renders 3D; 1: next presented tick presents a synthesized in-between frame. */
let fgToggle = 0;
let generatedFrames = 0;
const presentTimes: number[] = [];
const renderTimes: number[] = [];
let lastFpsDomAt = 0;

function pruneAndCount(times: number[], now: number): number {
  while (times.length && times[0] < now - 1000) times.shift();
  return times.length;
}

function updateFpsDom(now: number, force = false): void {
  if (!force && now - lastFpsDomAt < 220) return;
  lastFpsDomAt = now;
  const fps = pruneAndCount(presentTimes, now);
  const renderFps = pruneAndCount(renderTimes, now);
  const fg = settings.frameGen === '2x' && fgActive;
  fpsCounter.textContent = fg ? `${fps} FPS · ${renderFps} 3D · FG 2×` : `${fps} FPS`;
  fpsCounter.title = fg
    ? `Displayed frames: ${fps}/s · 3D renders: ${renderFps}/s · generated frames: ${generatedFrames}`
    : `Displayed frames per second: ${fps}`;
  fpsCounter.dataset.fps = String(fps);
  fpsCounter.dataset.renderFps = String(renderFps);
  fpsCounter.dataset.generated = String(generatedFrames);
}

/** Match the 2D overlay + scratch buffers to the WebGL drawing buffer and force the next tick to be a real render. */
function syncFgSize(): void {
  const w = canvas.width;
  const h = canvas.height;
  if (w <= 0 || h <= 0) return;
  if (fgOverlay.width !== w || fgOverlay.height !== h) {
    fgOverlay.width = w;
    fgOverlay.height = h;
  }
  for (const b of [fgPrev, fgCur]) {
    if (b && (b.c.width !== w || b.c.height !== h)) {
      b.c.width = w;
      b.c.height = h;
    }
  }
  fgOverlay.hidden = true;
  fgToggle = 0;
}

/** Copy the finished WebGL frame into the current 2D scratch buffer, making the previous buffer the new "prev". */
function captureFrame(): void {
  if (!fgPrev || !fgCur) return;
  if (canvas.width <= 0 || canvas.height <= 0) return;
  const swap = fgPrev;
  fgPrev = fgCur;
  fgCur = swap;
  if (fgCur.c.width !== canvas.width || fgCur.c.height !== canvas.height) {
    fgCur.c.width = canvas.width;
    fgCur.c.height = canvas.height;
  }
  fgCur.ctx.globalAlpha = 1;
  fgCur.ctx.globalCompositeOperation = 'copy';
  fgCur.ctx.drawImage(canvas, 0, 0, fgCur.c.width, fgCur.c.height);
  fgCur.ctx.globalCompositeOperation = 'source-over';
}

/** Blend the last two real 3D frames 50/50 onto the 2D overlay canvas. Returns false when a real render is needed. */
function presentGeneratedFrame(): boolean {
  if (!fgActive || !fgOverlayCtx || !fgPrev || !fgCur) return false;
  const w = fgOverlay.width;
  const h = fgOverlay.height;
  if (w <= 0 || h <= 0) return false;
  if (fgCur.c.width !== w || fgCur.c.height !== h || fgPrev.c.width !== w || fgPrev.c.height !== h) {
    fgToggle = 0;
    return false;
  }
  fgOverlayCtx.globalCompositeOperation = 'source-over';
  fgOverlayCtx.globalAlpha = 1;
  fgOverlayCtx.drawImage(fgPrev.c, 0, 0, w, h);
  fgOverlayCtx.globalAlpha = 0.5;
  fgOverlayCtx.drawImage(fgCur.c, 0, 0, w, h);
  fgOverlayCtx.globalAlpha = 1;
  fgOverlay.hidden = false;
  generatedFrames++;
  return true;
}

function applyGraphicsSettings(next: GraphicsSettings): void {
  settings = next;
  world.applyGraphics(settings);
  syncFgSize();
  fgActive = settings.frameGen === '2x' && !!fgPrev && !!fgCur && !!fgOverlayCtx;
  if (!fgActive) {
    fgOverlay.hidden = true;
    fgToggle = 0;
  }
  fpsCounter.hidden = !settings.showFps;
  if (settings.showFps) updateFpsDom(performance.now(), true);
}

/** Debug/manual renders: show the fresh WebGL frame and keep frame-gen buffers in step. */
function renderImmediately(): void {
  world.render();
  renderTimes.push(performance.now());
  if (settings.frameGen === '2x' && fgActive) {
    captureFrame();
    fgToggle = 1;
  }
  fgOverlay.hidden = true;
}

function startGame(): void {
  if (!inMenu) return;
  inMenu = false;
  menu.hideStart();
  // HUD was display:none behind the menu — let observers re-measure the top bar, ledger and dock
  window.dispatchEvent(new Event('resize'));
  world.cam.reset();
  world.cam.settle();
  keys.clear();
  pointer.inside = false;
  lastFrame = performance.now();
  saveAccum = 0;
  writeSave(engine);
  refreshHudNow();
}

/** Swap the live preview town behind the start menu when the player picks another map size. */
function previewMapSize(size: MapSize): void {
  if (!inMenu) return;
  const grid = MAP_SIZES[size];
  if (engine.grid === grid) return;
  engine = new TownEngine(grid);
  world.resetForMap();
  syncWorld();
  refreshHudNow();
}

/** Resume the town stored in this browser's localStorage (map size included) and start the game. */
function continueFromSave(): boolean {
  const file = readSave();
  if (!file) {
    menu.setSaveInfo(null);
    return false;
  }
  try {
    engine = TownEngine.load(file.town);
  } catch {
    menu.setSaveInfo(null);
    return false;
  }
  selectedId = null;
  tool = null;
  rot = 0;
  world.resetForMap();
  world.setGhostTool(null);
  hud.setActiveTool(null);
  syncWorld();
  refreshHudNow();
  startGame();
  return true;
}

const hud = new Hud({
  onSelectTool: (next) => setTool(next),
  onBuyParcel: (id) => handleBuyParcel(id),
  onAddon: (id, addon) => handleAddon(id, addon),
  onBakeryMode: (id, mode) => handleBakeryMode(id, mode),
  onDemolish: (id) => handleDemolish(id),
  onCloseInspector: () => clearSelection(),
  onSpeed: (speed) => handleSpeed(speed),
  onCamera: (cmd) => handleCamera(cmd),
  onToggleHelp: (open) => {
    if (open) keys.clear();
  },
});

const menu = new MenuUI(
  {
    onPlay: () => startGame(),
    onContinue: () => {
      continueFromSave();
    },
    onMapSize: (size) => previewMapSize(size),
    onOpenHelp: () => {
      keys.clear();
      hud.openHelp();
    },
    onSettingsChange: (next) => applyGraphicsSettings(next),
    getGpu: () => world.getGpuInfo(),
  },
  settings,
);
menu.setGpuInfo(world.getGpuInfo());
menu.setSaveInfo(readSave()?.meta ?? null);
applyGraphicsSettings(settings);

// ---------------------------------------------------------------- HUD plumbing

/** Push the full simulation state (buildings, villagers, nodes, zones, territory) into the 3D world. */
function syncWorld(): void {
  world.sync(engine.buildings, engine.villagers);
  world.syncNodes(engine.nodes);
  world.syncZones(engine.zoneCells);
  world.syncTerritory(engine.parcels);
}

function refreshHudNow(): void {
  const snap = engine.getSnapshot();
  let selected = selectedId ? engine.getBuilding(selectedId) ?? null : null;
  if (selectedId && !selected) {
    selectedId = null;
    world.setSelection(null);
    selected = null;
  }
  hud.update(snap, selected);
}

function drainSimEvents(): void {
  for (const ev of engine.drainEvents()) {
    if (ev.type === 'goal' && ev.text) hud.showToast(`🎉 Request complete: ${ev.text}`, 'goal');
    else if (ev.type === 'toast' && ev.text) hud.showToast(ev.text, (ev.tone ?? 'info') as ToastTone);
  }
}

// ---------------------------------------------------------------- selection + tools

function clearSelection(): void {
  if (!selectedId) return;
  selectedId = null;
  world.setSelection(null);
  refreshHudNow();
}

function selectBuilding(id: string | null): void {
  const b = id ? engine.getBuilding(id) ?? null : null;
  selectedId = b ? b.id : null;
  world.setSelection(b);
  refreshHudNow();
}

function setTool(next: Tool | null): void {
  tool = next;
  rot = 0;
  demolishTargetId = null;
  world.setGhostTool(tool);
  hud.setActiveTool(tool);
  canvas.classList.toggle('is-tool', !!tool);
  if (tool) clearSelection();
  computeGhost();
}

function computeGhost(): void {
  if (!tool) {
    lastGhost = null;
    return;
  }
  if (!pointer.inside) {
    lastGhost = null;
    world.updateGhost(null);
    return;
  }
  if (isZoneTool(tool)) {
    const p = world.pointerToGround(pointer.x, pointer.y);
    if (!p) {
      lastGhost = null;
      world.updateGhost(null);
      return;
    }
    const gx = Math.floor(p.x + HALF_GRID);
    const gz = Math.floor(p.z + HALF_GRID);
    const zone = zoneOfTool(tool);
    const inTerr = engine.inTerritory(gx, gz);
    const occupied = !!engine.getBuildingAt(gx, gz);
    const cur = engine.zoneAt(gx, gz);
    const valid = inTerr && !occupied && (zone === 'none' ? !!cur : cur !== zone);
    const reason = !inTerr
      ? 'Outside EmberTowns territory — survey that parcel first.'
      : occupied ? 'That cell is occupied by a building.' : undefined;
    lastGhost = { tool, gx, gz, w: 1, d: 1, rot: 0, valid, shown: true, reason };
    world.updateGhost({ gx, gz, w: 1, d: 1, rot: 0, valid });
    return;
  }
  if (tool === 'demolish') {
    let id = world.pickBuildingId(pointer.x, pointer.y);
    if (!id) {
      const cell = world.pickCell(pointer.x, pointer.y);
      if (cell) id = engine.getBuildingAt(cell.gx, cell.gz)?.id ?? null;
    }
    const b = id ? engine.getBuilding(id) : undefined;
    if (!b) {
      demolishTargetId = null;
      lastGhost = null;
      world.updateGhost(null);
      return;
    }
    demolishTargetId = b.id;
    lastGhost = { tool, gx: b.gx, gz: b.gz, w: b.w, d: b.d, rot: b.rot, valid: false, shown: true };
    world.updateGhost({ gx: b.gx, gz: b.gz, w: b.w, d: b.d, rot: b.rot, valid: false });
    return;
  }
  const p = world.pointerToGround(pointer.x, pointer.y);
  if (!p) {
    lastGhost = null;
    world.updateGhost(null);
    return;
  }
  const { w, d } = footprintFor(tool, rot);
  const gx = Math.round(p.x + HALF_GRID - w / 2);
  const gz = Math.round(p.z + HALF_GRID - d / 2);
  const check = engine.canPlace(tool, gx, gz, rot);
  lastGhost = { tool, gx, gz, w, d, rot, valid: check.ok, shown: true, reason: check.reason };
  world.updateGhost({ gx, gz, w, d, rot, valid: check.ok });
}

/** Paint or erase one zone cell under the pointer (drag-paint friendly: blocked cells are simply skipped). */
function paintZoneAt(gx: number, gz: number): void {
  if (!isZoneTool(tool)) return;
  const res = engine.paintZone(zoneOfTool(tool), gx, gz);
  if (res.ok && res.changed) {
    world.syncZones(engine.zoneCells);
    refreshHudNow();
  }
  computeGhost();
}

function pointerGroundAnchors(clientX: number, clientY: number): { p: { x: number; z: number } | null; gx: number; gz: number; w: number; d: number } {
  const w = 1;
  const d = 1;
  const p = world.pointerToGround(clientX, clientY);
  if (!p) return { p: null, gx: 0, gz: 0, w, d };
  return {
    p,
    gx: Math.round(p.x + HALF_GRID - w / 2),
    gz: Math.round(p.z + HALF_GRID - d / 2),
    w,
    d,
  };
}

function tryPlaceAtPointer(): void {
  if (!tool) return;
  if (isZoneTool(tool)) {
    const p = world.pointerToGround(pointer.x, pointer.y);
    if (!p) return;
    paintZoneAt(Math.floor(p.x + HALF_GRID), Math.floor(p.z + HALF_GRID));
    return;
  }
  if (tool === 'demolish') {
    const id = demolishTargetId ?? world.pickBuildingId(pointer.x, pointer.y);
    if (!id) {
      hud.showToast('Nothing to demolish there.', 'info');
      return;
    }
    handleDemolish(id);
    return;
  }
  const p = world.pointerToGround(pointer.x, pointer.y);
  if (!p) return;
  const { w, d } = footprintFor(tool, rot);
  const gx = Math.round(p.x + HALF_GRID - w / 2);
  const gz = Math.round(p.z + HALF_GRID - d / 2);
  const res = engine.place(tool, gx, gz, rot);
  if (!res.ok) {
    hud.showToast(res.reason ?? 'Cannot build there.', 'warn');
    computeGhost();
    return;
  }
  const builtType = tool;
  syncWorld();
  drainSimEvents();
  refreshHudNow();
  if (builtType !== 'road' && builtType !== 'paved_road') hud.showToast(`${BUILDING_DEFS[builtType].name} built.`, 'ok');
  computeGhost();
}

function handleBuyParcel(id: ParcelId): void {
  const res = engine.buyParcel(id);
  if (!res.ok) {
    hud.showToast(res.reason ?? 'Cannot survey that parcel.', 'warn');
    return;
  }
  syncWorld();
  drainSimEvents();
  refreshHudNow();
  computeGhost();
}

function handleAddon(id: string, addon: AddonType): void {
  const b = engine.getBuilding(id);
  if (!b) return;
  if (b.type === 'house' && b.addon === addon) return;
  const res = engine.setAddon(id, addon);
  if (!res.ok) {
    hud.showToast(res.reason ?? 'Cannot add that yard.', 'warn');
    return;
  }
  syncWorld();
  drainSimEvents();
  refreshHudNow();
}

function handleBakeryMode(id: string, mode: BakeryMode): void {
  const res = engine.setBakeryMode(id, mode);
  if (!res.ok) {
    hud.showToast(res.reason ?? 'Cannot change recipe.', 'warn');
    return;
  }
  refreshHudNow();
}

function handleDemolish(id: string): void {
  const b = engine.getBuilding(id);
  if (!b) return;
  const name = BUILDING_DEFS[b.type].name;
  const res = engine.remove(id);
  if (!res.ok) {
    hud.showToast(res.reason ?? 'Cannot demolish that building.', 'warn');
    drainSimEvents();
    refreshHudNow();
    computeGhost();
    return;
  }
  if (selectedId === id) {
    selectedId = null;
    world.setSelection(null);
  }
  hud.showToast(res.refund > 0 ? `${name} demolished · +${res.refund} 🪙 refund` : `${name} demolished.`, res.refund > 0 ? 'ok' : 'info');
  drainSimEvents();
  syncWorld();
  refreshHudNow();
  computeGhost();
}

function handleSpeed(v: number): void {
  if (v === 0) engine.togglePause();
  else {
    engine.setSpeed(v);
    engine.setPaused(false);
  }
  refreshHudNow();
}

function handleCamera(cmd: CameraCmd): void {
  const cam = world.cam;
  if (cmd === 'rotl') cam.rotateBy(-0.4, 0);
  else if (cmd === 'rotr') cam.rotateBy(0.4, 0);
  else if (cmd === 'zoomin') cam.zoomBy(0.84);
  else if (cmd === 'zoomout') cam.zoomBy(1 / 0.84);
  else cam.reset();
  computeGhost();
}

function handleCanvasClick(x: number, y: number): void {
  let id = world.pickBuildingId(x, y);
  if (!id) {
    const cell = world.pickCell(x, y);
    if (cell) id = engine.getBuildingAt(cell.gx, cell.gz)?.id ?? null;
  }
  selectBuilding(id);
}

// ---------------------------------------------------------------- pointer input

type DragMode = 'none' | 'pan' | 'rotate' | 'panMiddle';
let dragMode: DragMode = 'none';
let dragPointerId = -1;
let dragLastX = 0;
let dragLastY = 0;
let dragMoved = 0;
let painting = false;
let paintKey = '';

function cellKeyAt(clientX: number, clientY: number): string {
  const a = pointerGroundAnchors(clientX, clientY);
  return `${a.gx},${a.gz}`;
}

canvas.addEventListener('pointerdown', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.inside = true;
  if (e.button === 0 && tool) {
    computeGhost();
    tryPlaceAtPointer();
    if (tool === 'road' || tool === 'wall' || tool === 'paved_road' || isZoneTool(tool)) {
      painting = true;
      paintKey = isZoneTool(tool) ? '' : cellKeyAt(e.clientX, e.clientY);
      dragPointerId = e.pointerId;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* pointer capture is best-effort */
      }
    }
    return;
  }
  dragLastX = e.clientX;
  dragLastY = e.clientY;
  dragMoved = 0;
  dragPointerId = e.pointerId;
  dragMode = e.button === 0 ? 'pan' : e.button === 2 ? 'rotate' : e.button === 1 ? 'panMiddle' : 'none';
  if (dragMode !== 'none') {
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* pointer capture is best-effort */
    }
    canvas.classList.add('is-panning');
    e.preventDefault();
  }
});

canvas.addEventListener('pointermove', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.inside = true;
  if (dragMode !== 'none' && e.pointerId === dragPointerId) {
    const dx = e.clientX - dragLastX;
    const dy = e.clientY - dragLastY;
    dragLastX = e.clientX;
    dragLastY = e.clientY;
    dragMoved += Math.abs(dx) + Math.abs(dy);
    if (dragMode === 'pan' || dragMode === 'panMiddle') world.cam.panByScreen(dx, dy);
    else world.cam.rotateBy(dx * 0.006, dy * 0.004);
    return;
  }
  if (painting && isZoneTool(tool)) {
    const p = world.pointerToGround(e.clientX, e.clientY);
    if (p) {
      const gx = Math.floor(p.x + HALF_GRID);
      const gz = Math.floor(p.z + HALF_GRID);
      const key = gx + ',' + gz;
      if (key !== paintKey) {
        paintKey = key;
        paintZoneAt(gx, gz);
      }
    }
    return;
  }
  if (painting && (tool === 'road' || tool === 'wall' || tool === 'paved_road')) {
    const key = cellKeyAt(e.clientX, e.clientY);
    if (key && key !== paintKey) {
      paintKey = key;
      const a = pointerGroundAnchors(e.clientX, e.clientY);
      if (a.p && engine.inTerritory(a.gx, a.gz)) {
        if (!engine.getBuildingAt(a.gx, a.gz) && engine.canPlace(tool, a.gx, a.gz, rot).ok) {
          if (engine.place(tool, a.gx, a.gz, rot).ok) {
            syncWorld();
            drainSimEvents();
          }
        }
      }
    }
    return;
  }
  // Keep the placement ghost glued to the cursor without waiting for the next frame.
  if (tool) computeGhost();
});

canvas.addEventListener('pointerup', (e) => {
  if (dragPointerId === e.pointerId) {
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }
  if (dragMode !== 'none') {
    const mode = dragMode;
    const wasDrag = dragMoved >= 6;
    dragMode = 'none';
    dragPointerId = -1;
    canvas.classList.remove('is-panning');
    if (!wasDrag && mode === 'pan') {
      handleCanvasClick(e.clientX, e.clientY);
    } else if (!wasDrag && mode === 'rotate') {
      if (tool) setTool(null);
      else clearSelection();
    }
    computeGhost();
    return;
  }
  if (painting) {
    painting = false;
    paintKey = '';
    dragPointerId = -1;
    computeGhost();
  }
});

canvas.addEventListener('pointercancel', () => {
  dragMode = 'none';
  dragPointerId = -1;
  painting = false;
  paintKey = '';
  canvas.classList.remove('is-panning');
});

canvas.addEventListener('pointerenter', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.inside = true;
  if (tool) computeGhost();
});

canvas.addEventListener('pointerleave', () => {
  if (dragMode !== 'none' || painting) return;
  pointer.inside = false;
  if (tool) {
    lastGhost = null;
    world.updateGhost(null);
  }
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const delta = Math.max(-160, Math.min(160, e.deltaY));
    world.cam.zoomBy(Math.exp(delta * 0.0015));
    computeGhost();
  },
  { passive: false },
);

// ---------------------------------------------------------------- keyboard

window.addEventListener('keydown', (e) => {
  const tgt = e.target as HTMLElement | null;
  const tag = tgt?.tagName;
  if (e.code === 'Escape') {
    if (hud.isHelpOpen()) {
      hud.closeHelp();
      return;
    }
    if (menu.isSettingsOpen()) {
      menu.closeSettings();
      return;
    }
    if (inMenu) return;
    if (tool) setTool(null);
    else clearSelection();
    return;
  }
  if (hud.isHelpOpen()) {
    if (e.code === 'KeyH') hud.closeHelp();
    return;
  }
  // while the start menu or options dialog is up, game hotkeys stay inactive
  if (inMenu || menu.isSettingsOpen()) return;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.code === 'KeyH') {
    hud.toggleHelp();
    return;
  }
  if (e.code === 'KeyG') {
    menu.openSettings();
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    handleSpeed(0);
    return;
  }
  if (e.code === 'KeyR') {
    if (tool && tool !== 'demolish' && !isZoneTool(tool)) {
      rot = ((rot + 1) % 4) as Rot;
      computeGhost();
    }
    return;
  }
  if (e.code === 'KeyX') {
    setTool(tool === 'demolish' ? null : 'demolish');
    return;
  }
  if (e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') e.preventDefault();
  keys.add(e.code);
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('blur', () => {
  keys.clear();
  dragMode = 'none';
  dragPointerId = -1;
  painting = false;
  canvas.classList.remove('is-panning');
});

window.addEventListener('resize', () => {
  world.resize();
  syncFgSize();
});

// ---------------------------------------------------------------- debug hook

const debug: EmberDebug = {
  ready: false,
  get engine() {
    return engine;
  },
  mapSize: () => menu.getMapSize(),
  newGame(grid: number): void {
    if (!inMenu) return;
    engine = new TownEngine(grid);
    world.resetForMap();
    syncWorld();
    refreshHudNow();
  },
  continueFromSave: () => continueFromSave(),
  saveNow: () => writeSave(engine),
  saveMeta: () => readSave()?.meta ?? null,
  world,
  cam: world.cam,
  snapshot: () => engine.getSnapshot(),
  advance(seconds: number): Snapshot {
    engine.advance(seconds);
    syncWorld();
    const steps = Math.max(1, Math.min(600, Math.ceil(seconds * 20)));
    const step = seconds / steps;
    for (let i = 0; i < steps; i++) {
      simTime += step;
      realTime += step;
      world.update(step, step, simTime, realTime);
    }
    drainSimEvents();
    refreshHudNow();
    renderImmediately();
    return engine.getSnapshot();
  },
  refresh(): void {
    syncWorld();
    refreshHudNow();
    renderImmediately();
  },
  screenOfCell(gx: number, gz: number, y = 0.15): { x: number; y: number } {
    return world.cam.toScreen(gx + 0.5 - HALF_GRID, y, gz + 0.5 - HALF_GRID);
  },
  screenOfWorld(x: number, z: number, y = 0.15): { x: number; y: number } {
    return world.cam.toScreen(x, y, z);
  },
  screenOfBuilding(id: string, y = 1.0): { x: number; y: number } | null {
    const b = engine.getBuilding(id);
    if (!b) return null;
    const c = centerOfBuilding(b);
    return world.cam.toScreen(c.x, y, c.z);
  },
  probes: () => world.getProbes(),
  ghost: () => lastGhost,
  pointerCell(): { gx: number; gz: number } | null {
    if (!pointer.inside) return null;
    return world.pickCell(pointer.x, pointer.y);
  },
  tool: () => tool,
  rot: () => rot,
  select: (id: string | null) => selectBuilding(id),
  setTool: (next: Tool | null) => setTool(next),
  settings(): SettingsDebug {
    const now = performance.now();
    return {
      ...settings,
      fps: pruneAndCount(presentTimes, now),
      renderFps: pruneAndCount(renderTimes, now),
      generatedFrames,
      frameGenActive: settings.frameGen === '2x' && fgActive,
      menuOpen: inMenu,
      settingsOpen: menu.isSettingsOpen(),
      helpOpen: hud.isHelpOpen(),
      runtime: world.getGraphicsProbe(),
    };
  },
};

window.__ember = debug;

// ---------------------------------------------------------------- frame loop

let lastFrame = performance.now();
let lastPresentAt = -1000;

function frame(now: number): void {
  requestAnimationFrame(frame);

  // frame-rate cap: skip display ticks until the next allowed presentation slot
  if (settings.frameRateCap > 0) {
    const minInterval = 1000 / settings.frameRateCap;
    if (now - lastPresentAt < minInterval - 2) return;
  }

  const dtReal = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  realTime += dtReal;
  lastPresentAt = now;

  if (inMenu) {
    // The town stays frozen in time while the start menu is open, drifting slowly behind the card.
    // On wide screens the card sits on the left, so the camera slides the town to the right of it.
    const df = world.cam.getDefaultFraming();
    const shift = window.innerWidth >= 1000 ? 5.0 : 0;
    world.cam.tx = df.tx - shift * Math.cos(df.yaw);
    world.cam.tz = df.tz + shift * Math.sin(df.yaw);
    world.cam.yaw = df.yaw + Math.sin(realTime * 0.11) * 0.2;
    world.cam.pitch = df.pitch + Math.sin(realTime * 0.07) * 0.035;
    world.cam.dist = df.dist + Math.sin(realTime * 0.09) * 1.1;
    world.cam.update(dtReal, EMPTY_KEYS);
    syncWorld();
    world.update(0, dtReal, simTime, realTime);
  } else {
    world.cam.update(dtReal, keys);
    engine.tick(dtReal);
    const snap = engine.getSnapshot();
    const simDt = snap.paused ? 0 : dtReal * snap.speed;
    simTime += simDt;

    syncWorld();
    world.update(simDt, dtReal, simTime, realTime);
    drainSimEvents();

    // browser autosave: a full town snapshot into localStorage every few seconds of play
    saveAccum += dtReal;
    if (saveAccum >= AUTOSAVE_SECONDS) {
      saveAccum = 0;
      writeSave(engine);
    }

    if (tool && pointer.inside) {
      ghostFrameSkip = (ghostFrameSkip + 1) % 3;
      if (ghostFrameSkip === 0) computeGhost();
    }

    hudAccum += dtReal;
    if (hudAccum >= 0.12) {
      hudAccum = 0;
      refreshHudNow();
    }
  }

  // present a real 3D render, or an in-between blended frame when Frame Generation 2× is on
  const fgOn = settings.frameGen === '2x' && fgActive;
  if (fgOn && fgToggle === 1 && presentGeneratedFrame()) {
    fgToggle = 0;
  } else {
    world.render();
    renderTimes.push(now);
    if (fgOn) {
      captureFrame();
      fgOverlay.hidden = true;
      fgToggle = 1;
    } else {
      if (!fgOverlay.hidden) fgOverlay.hidden = true;
      fgToggle = 0;
    }
  }
  presentTimes.push(now);
  updateFpsDom(now);

  if (!booted) {
    booted = true;
    debug.ready = true;
    const boot = document.getElementById('boot');
    window.setTimeout(() => {
      boot?.classList.add('is-hidden');
      window.setTimeout(() => boot?.remove(), 700);
    }, 220);
  }
}

// flush the latest town when the tab is hidden or closed so Continue picks up exactly where you left off
window.addEventListener('pagehide', () => {
  if (!inMenu) writeSave(engine);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && !inMenu) writeSave(engine);
});

refreshHudNow();
requestAnimationFrame(frame);
