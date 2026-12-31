import { MAP_SIZES, type MapSize } from './sim/config';
import type { TownEngine, SerializedTown } from './sim/engine';

const SAVE_KEY = 'embertowns.save.v1';

export interface SaveMeta {
  day: number;
  clock: string;
  coins: number;
  buildings: number;
  grid: number;
  mapSize: MapSize;
  savedAt: number;
}

export interface SaveFileV1 {
  v: 1;
  savedAt: number;
  meta: SaveMeta;
  town: SerializedTown;
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function mapSizeOfGrid(grid: number): MapSize {
  if (grid >= MAP_SIZES.large) return 'large';
  if (grid >= MAP_SIZES.medium) return 'medium';
  return 'small';
}

/** Days/clocks mirror the engine clock so the menu can describe a save without loading it. */
function makeMeta(engine: TownEngine, savedAt: number): SaveMeta {
  const snap = engine.getSnapshot();
  return {
    day: snap.day,
    clock: snap.clock,
    coins: snap.coins,
    buildings: snap.buildings.length,
    grid: snap.grid,
    mapSize: mapSizeOfGrid(snap.grid),
    savedAt,
  };
}

export function writeSave(engine: TownEngine): boolean {
  const store = storage();
  if (!store) return false;
  try {
    const file: SaveFileV1 = { v: 1, savedAt: Date.now(), meta: makeMeta(engine, Date.now()), town: engine.serialize() };
    store.setItem(SAVE_KEY, JSON.stringify(file));
    return true;
  } catch {
    // quota exceeded or storage disabled — the game keeps running without a save
    return false;
  }
}

/** Read and validate the stored save. Returns null when missing, corrupt or from an unknown version. */
export function readSave(): SaveFileV1 | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<SaveFileV1>;
    if (!data || data.v !== 1 || !data.town || typeof data.town !== 'object') return null;
    const t = data.town;
    if (typeof t.grid !== 'number' || typeof t.coins !== 'number' || typeof t.time !== 'number') return null;
    if (!Array.isArray(t.buildings) || !Array.isArray(t.nodes) || !Array.isArray(t.zones)) return null;
    if (!t.resources || !t.parcels) return null;
    return data as SaveFileV1;
  } catch {
    return null;
  }
}

export function clearSave(): void {
  const store = storage();
  try {
    store?.removeItem(SAVE_KEY);
  } catch {
    /* ignore */
  }
}
