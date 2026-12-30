import './styles.css';
import { BUILDING_DEFS, GRID, HALF_GRID } from './sim/config';
import { TownEngine, centerOfBuilding, footprintFor } from './sim/engine';
import type { AddonType, BakeryMode, Rot, Snapshot } from './sim/types';
import type { MapCamera } from './render/camera';
import { GameWorld, type Tool } from './render/world';
import { Hud, type CameraCmd, type ToastTone } from './ui/hud';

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

interface EmberDebug {
  ready: boolean;
  engine: TownEngine;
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
}

declare global {
  interface Window {
    __ember?: EmberDebug;
  }
}

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const engine = new TownEngine();
const world = new GameWorld(canvas);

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

const hud = new Hud({
  onSelectTool: (next) => setTool(next),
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

// ---------------------------------------------------------------- HUD plumbing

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
  world.sync(engine.buildings, engine.villagers);
  drainSimEvents();
  refreshHudNow();
  if (builtType !== 'road') hud.showToast(`${BUILDING_DEFS[builtType].name} built.`, 'ok');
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
  world.sync(engine.buildings, engine.villagers);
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
  world.sync(engine.buildings, engine.villagers);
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
    if (tool === 'road' || tool === 'wall') {
      painting = true;
      paintKey = cellKeyAt(e.clientX, e.clientY);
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
  if (painting && (tool === 'road' || tool === 'wall')) {
    const key = cellKeyAt(e.clientX, e.clientY);
    if (key && key !== paintKey) {
      paintKey = key;
      const a = pointerGroundAnchors(e.clientX, e.clientY);
      if (a.p && a.gx >= 0 && a.gz >= 0 && a.gx < GRID && a.gz < GRID) {
        if (!engine.getBuildingAt(a.gx, a.gz) && engine.canPlace(tool, a.gx, a.gz, rot).ok) {
          if (engine.place(tool, a.gx, a.gz, rot).ok) {
            world.sync(engine.buildings, engine.villagers);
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
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.code === 'Escape') {
    if (hud.isHelpOpen()) {
      hud.closeHelp();
      return;
    }
    if (tool) setTool(null);
    else clearSelection();
    return;
  }
  if (e.code === 'KeyH') {
    hud.toggleHelp();
    return;
  }
  if (hud.isHelpOpen()) return;
  if (e.code === 'Space') {
    e.preventDefault();
    handleSpeed(0);
    return;
  }
  if (e.code === 'KeyR') {
    if (tool && tool !== 'demolish') {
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
});

// ---------------------------------------------------------------- debug hook

const debug: EmberDebug = {
  ready: false,
  engine,
  world,
  cam: world.cam,
  snapshot: () => engine.getSnapshot(),
  advance(seconds: number): Snapshot {
    engine.advance(seconds);
    world.sync(engine.buildings, engine.villagers);
    const steps = Math.max(1, Math.min(600, Math.ceil(seconds * 20)));
    const step = seconds / steps;
    for (let i = 0; i < steps; i++) {
      simTime += step;
      realTime += step;
      world.update(step, step, simTime, realTime);
    }
    drainSimEvents();
    refreshHudNow();
    world.render();
    return engine.getSnapshot();
  },
  refresh(): void {
    world.sync(engine.buildings, engine.villagers);
    refreshHudNow();
    world.render();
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
};

window.__ember = debug;

// ---------------------------------------------------------------- frame loop

let lastFrame = performance.now();

function frame(now: number): void {
  const dtReal = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  realTime += dtReal;

  world.cam.update(dtReal, keys);
  engine.tick(dtReal);
  const snap = engine.getSnapshot();
  const simDt = snap.paused ? 0 : dtReal * snap.speed;
  simTime += simDt;

  world.sync(engine.buildings, engine.villagers);
  world.update(simDt, dtReal, simTime, realTime);
  drainSimEvents();

  if (tool && pointer.inside) {
    ghostFrameSkip = (ghostFrameSkip + 1) % 3;
    if (ghostFrameSkip === 0) computeGhost();
  }

  hudAccum += dtReal;
  if (hudAccum >= 0.12) {
    hudAccum = 0;
    refreshHudNow();
  }

  world.render();

  if (!booted) {
    booted = true;
    debug.ready = true;
    const boot = document.getElementById('boot');
    window.setTimeout(() => {
      boot?.classList.add('is-hidden');
      window.setTimeout(() => boot?.remove(), 700);
    }, 220);
  }
  requestAnimationFrame(frame);
}

refreshHudNow();
requestAnimationFrame(frame);
