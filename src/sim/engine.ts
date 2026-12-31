import {
  ADDONS, BAKERY_CYCLE, BASE_CAP, BUILDING_DEFS, CAMP_RADIUS, CAMP_ZONE_RADIUS, DAY_SECONDS, DAY_START_HOUR,
  DEMOLISH_REFUND, FARMS, FARM_CYCLES, FIELD_CYCLE, FORESTER_PLANT_CYCLE, FORESTER_SMALL_RADIUS, GRID, GROW_SECONDS,
  HALF_GRID, HOUSE_CAPACITY, LEAVE_SECONDS, MANOR_GROW_BONUS, MANOR_RADIUS, MANOR_TAX_BONUS, MAP_SIZES, MARKETS, MILL_CYCLE,
  NODE_DEFS, NODE_ORDER, NODE_RESPAWN_CAP_MULT, NODE_RESPAWN_SECONDS, NODE_SCATTER, NODE_STARTER_MARGIN, PARCEL_DEFS, PARCEL_ORDER, PARK_GROW_BONUS,
  PAVED_ROAD_GROW_BONUS, RESOURCE_KEYS, RES_BY_KEY, SCHOOL_GROW_BONUS, SCHOOL_SEATS, SCHOOL_TAX_BONUS,
  SLAUGHTER_CYCLE, STARTER_STOCK, START_COINS, STORAGE_CAP, TAX_CYCLE, TAX_PER_POP, TOWN_HALL_CAP, WELL_RADIUS,
  ZONE_BUILD_INTERVAL, isRoadType, marketPrice, parcelAtCell, parcelCell, setGridSize,
} from './config';
import type {
  AddonType, BakeryMode, Building, BuildingType, CellRef, GoalState, NodeType, ParcelId, RecipeKey, ResourceKey,
  ResourceNode, Rot, SimEvent, Snapshot, StatusTone, Villager, ZoneCell, ZoneType,
} from './types';

const FOOD_KEYS: ResourceKey[] = ['bread', 'cake', 'meat', 'eggs', 'vegetables', 'pork', 'berries', 'fish'];
const ANIMALS: ResourceKey[] = ['sheep', 'cattle', 'pigs'];

/** Small deterministic PRNG (one step) so resource nodes land on the same cells every new game. State lives in EngineState so it saves with the town. */
function nextRandom(state: { rngState: number }): number {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let t = state.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Plain-JSON snapshot of a whole town, used by the localStorage save system. */
export interface SerializedTown {
  v: 1;
  grid: number;
  coins: number;
  time: number;
  speed: number;
  resources: Record<ResourceKey, number>;
  buildings: Building[];
  nextId: number;
  soldTotal: number;
  completedGoals: string[];
  villagers: Villager[];
  nextVillagerId: number;
  nodes: ResourceNode[];
  nextNodeId: number;
  zones: Array<[string, ZoneType]>;
  parcels: Record<ParcelId, boolean>;
  zoneTimer: number;
  rngState: number;
  nodeSpawnTimer: number;
}

function emptyZoneCounts(): Record<ZoneType, number> {
  return { residential: 0, woodcutting: 0, reforestation: 0, foraging: 0, fishing: 0, patrol: 0 };
}

export interface PlaceCheck {
  ok: boolean;
  reason?: string;
  w: number;
  d: number;
  cost: number;
}

interface EngineState {
  coins: number;
  time: number;
  speed: number;
  paused: boolean;
  resources: Record<ResourceKey, number>;
  buildings: Building[];
  cells: Map<string, string>;
  nextId: number;
  soldTotal: number;
  events: SimEvent[];
  completedGoals: Set<string>;
  pop: number;
  capacity: number;
  jobs: number;
  staffRatio: number;
  cap: number;
  waterRequired: number;
  waterCovered: number;
  villagers: Villager[];
  nextVillagerId: number;
  workers: number;
  children: number;
  pupils: number;
  growBonus: number;
  nodes: ResourceNode[];
  nextNodeId: number;
  zones: Map<string, ZoneType>;
  parcels: Record<ParcelId, boolean>;
  zoneTimer: number;
  manorHouses: string[];
  manorSet: Set<string>;
  grid: number;
  rngState: number;
  nodeSpawnTimer: number;
}

const VILLAGER_NAMES = [
  'Alden', 'Mira', 'Rowan', 'Elsie', 'Bram', 'Tilda', 'Oswin', 'Nessa', 'Garrick', 'Wren', 'Pip', 'Sable',
  'Hollis', 'Juna', 'Tobin', 'Marlow', 'Bettina', 'Ewan', 'Cora', 'Fenn', 'Isolde', 'Wat', 'Lark', 'Odell',
];
/** The first two residents of a house are adults; the next two are children. */
const ADULT_SLOTS = 2;

export function cellKey(x: number, z: number): string {
  return x + ',' + z;
}

export function footprintFor(type: BuildingType, rot: Rot): { w: number; d: number } {
  const def = BUILDING_DEFS[type];
  const odd = rot % 2 === 1;
  return odd ? { w: def.d, d: def.w } : { w: def.w, d: def.d };
}

export function centerOfBuilding(b: Pick<Building, 'gx' | 'gz' | 'w' | 'd'>): { x: number; z: number } {
  return { x: b.gx + b.w / 2 - HALF_GRID, z: b.gz + b.d / 2 - HALF_GRID };
}

export function buildingsCoveredByWell(buildings: Building[], well: Building): Building[] {
  const wc = centerOfBuilding(well);
  return buildings.filter((o) => {
    if (o.id === well.id) return false;
    if (!BUILDING_DEFS[o.type].needsWater) return false;
    const c = centerOfBuilding(o);
    return Math.hypot(c.x - wc.x, c.z - wc.z) <= WELL_RADIUS + 1e-6;
  });
}

/** Direction the front (door side) of a building faces, in grid coordinates. */
export function frontDir(rot: Rot): CellRef {
  return rot === 0 ? { x: 0, z: 1 } : rot === 1 ? { x: 1, z: 0 } : rot === 2 ? { x: 0, z: -1 } : { x: -1, z: 0 };
}

/** Road tiles touching the four edges of a footprint (corners do not count). */
function adjacentRoadCells(b: Pick<Building, 'gx' | 'gz' | 'w' | 'd'>, roads: Set<string>): CellRef[] {
  const out: CellRef[] = [];
  for (let x = b.gx; x < b.gx + b.w; x++) {
    for (const z of [b.gz - 1, b.gz + b.d]) {
      if (z >= 0 && z < GRID && roads.has(cellKey(x, z))) out.push({ x, z });
    }
  }
  for (let z = b.gz; z < b.gz + b.d; z++) {
    for (const x of [b.gx - 1, b.gx + b.w]) {
      if (x >= 0 && x < GRID && roads.has(cellKey(x, z))) out.push({ x, z });
    }
  }
  return out;
}

/** Pick the road tile a building's connector joins, preferring the side nearest its front. */
function pickRoadLink(b: Building, roads: Set<string>): CellRef | null {
  const cands = adjacentRoadCells(b, roads);
  if (cands.length === 0) return null;
  const c = centerOfBuilding(b);
  const f = frontDir(b.rot);
  const ax = c.x + f.x * 0.9;
  const az = c.z + f.z * 0.9;
  let best = cands[0];
  let bestD = Infinity;
  for (const cell of cands) {
    const d = Math.hypot(cell.x + 0.5 - HALF_GRID - ax, cell.z + 0.5 - HALF_GRID - az);
    if (d < bestD - 1e-9) {
      bestD = d;
      best = cell;
    }
  }
  return { x: best.x, z: best.z };
}

export class TownEngine {
  private state: EngineState;

  constructor(grid: number = MAP_SIZES.small) {
    const size = Math.max(16, Math.round(grid));
    setGridSize(size);
    this.state = {
      grid: size,
      rngState: 0xe3b3a7,
      nodeSpawnTimer: 0,
      coins: START_COINS,
      time: 0,
      speed: 1,
      paused: false,
      resources: { ...STARTER_STOCK },
      buildings: [],
      cells: new Map(),
      nextId: 1,
      soldTotal: 0,
      events: [],
      completedGoals: new Set(),
      pop: 0,
      capacity: 0,
      jobs: 0,
      staffRatio: 1,
      cap: BASE_CAP + TOWN_HALL_CAP,
      waterRequired: 0,
      waterCovered: 0,
      villagers: [],
      nextVillagerId: 1,
      workers: 0,
      children: 0,
      pupils: 0,
      growBonus: 0,
      nodes: [],
      nextNodeId: 1,
      zones: new Map(),
      parcels: { north: false, east: false, south: false, west: false },
      zoneTimer: 0,
      manorHouses: [],
      manorSet: new Set(),
    };
    this.buildStarterTown();
    this.scatterNodes();
    this.step(0);
    this.state.events = [];
  }

  /** Edge length of this town's map in tiles. */
  get grid(): number {
    return this.state.grid;
  }

  /** Node count of each type scattered at the start of a game of this map size. */
  static scatterCounts(grid: number): Record<NodeType, number> {
    const areaFactor = (grid * grid) / (MAP_SIZES.small * MAP_SIZES.small);
    const out = {} as Record<NodeType, number>;
    for (const t of NODE_ORDER) out[t] = Math.max(1, Math.round(NODE_SCATTER[t] * areaFactor));
    return out;
  }

  /** Scatter the island's starting resource nodes outside the starter hamlet. */
  private scatterNodes(): void {
    const starter = this.state.buildings;
    const blocked = new Set<string>();
    for (const b of starter) {
      for (let x = b.gx - NODE_STARTER_MARGIN; x < b.gx + b.w + NODE_STARTER_MARGIN; x++) {
        for (let z = b.gz - NODE_STARTER_MARGIN; z < b.gz + b.d + NODE_STARTER_MARGIN; z++) {
          blocked.add(cellKey(x, z));
        }
      }
    }
    const counts = TownEngine.scatterCounts(this.state.grid);
    const taken = new Set<string>();
    for (const type of NODE_ORDER) {
      let placed = 0;
      let guard = 0;
      while (placed < counts[type] && guard++ < 8000) {
        const gx = Math.floor(nextRandom(this.state) * GRID);
        const gz = Math.floor(nextRandom(this.state) * GRID);
        const key = cellKey(gx, gz);
        if (blocked.has(key) || this.state.cells.has(key) || taken.has(key)) continue;
        taken.add(key);
        this.addNode(type, gx, gz);
        placed++;
      }
    }
  }

  private addNode(type: NodeType, gx: number, gz: number, variant?: number): ResourceNode {
    const def = NODE_DEFS[type];
    const node: ResourceNode = {
      id: 'n' + this.state.nextNodeId++,
      type, gx, gz,
      amount: def.amount,
      max: def.amount,
      regrowTimer: 0,
    };
    if (type === 'game') node.variant = variant ?? (Math.floor(nextRandom(this.state) * 3) % 3);
    this.state.nodes.push(node);
    return node;
  }

  /** True when some camp already harvests this node. */
  private nodeBound(id: string): boolean {
    return this.state.buildings.some((b) => b.nodeId === id);
  }

  // ---------------------------------------------------------------- setup

  private buildStarterTown(): void {
    // keep the hamlet around the middle of whatever map size is chosen
    const ox = Math.floor((this.state.grid - 28) / 2);
    this.addStarter('town_hall', 11 + ox, 8 + ox, 0);
    for (let z = 11; z <= 18; z++) this.addStarter('road', 12 + ox, z + ox, 0);
    for (const x of [13, 14, 15]) this.addStarter('road', x + ox, 15 + ox, 0);
    this.addStarter('house', 10 + ox, 12 + ox, 0, 2);
    this.addStarter('house', 13 + ox, 12 + ox, 0, 2);
    this.addStarter('well', 10 + ox, 15 + ox, 0);
  }

  private createBuilding(type: BuildingType, gx: number, gz: number, rot: Rot, starter: boolean, residents: number): Building {
    const { w, d } = footprintFor(type, rot);
    const def = BUILDING_DEFS[type];
    // extraction camps bind to a matching resource node inside their footprint and keep it alive
    const inFoot = (n: ResourceNode): boolean => n.gx >= gx && n.gx < gx + w && n.gz >= gz && n.gz < gz + d;
    const boundNode = def.needsNode
      ? this.state.nodes.find((n) => n.type === def.needsNode && inFoot(n) && !this.nodeBound(n.id)) ?? null
      : null;
    const b: Building = {
      id: 'b' + this.state.nextId++,
      nodeId: boundNode ? boundNode.id : null,
      type, gx, gz, rot, w, d,
      addon: 'none',
      bakeryMode: 'auto',
      progress: 0,
      pending: false,
      active: false,
      status: '',
      tone: 'idle',
      staff: 1,
      roadOk: true,
      waterOk: true,
      pavedRoad: false,
      zoned: false,
      residents,
      residentTimer: 0,
      leaveTimer: 0,
      recipe: '',
      cycles: 0,
      totalProduced: 0,
      totalSold: 0,
      income: 0,
      supplied: 0,
      starter,
      roadLink: null,
      pupils: 0,
    };
    this.state.buildings.push(b);
    for (let x = gx; x < gx + w; x++) {
      for (let z = gz; z < gz + d; z++) {
        const key = cellKey(x, z);
        this.state.cells.set(key, b.id);
        // buildings clear resource nodes on their footprint; only houses keep a zone painted under them
        if (type !== 'house') this.state.zones.delete(key);
      }
    }
    const boundId = b.nodeId;
    const covers = (n: ResourceNode): boolean => n.id !== boundId && inFoot(n);
    if (this.state.nodes.some(covers)) this.state.nodes = this.state.nodes.filter((n) => !covers(n));
    return b;
  }

  private addStarter(type: BuildingType, gx: number, gz: number, rot: Rot, residents = 0): Building {
    return this.createBuilding(type, gx, gz, rot, true, residents);
  }

  // ---------------------------------------------------------------- queries

  get buildings(): Building[] {
    return this.state.buildings;
  }

  get villagers(): Villager[] {
    return this.state.villagers;
  }

  get nodes(): ResourceNode[] {
    return this.state.nodes;
  }

  get parcels(): Record<ParcelId, boolean> {
    return this.state.parcels;
  }

  get zoneCells(): ZoneCell[] {
    const out: ZoneCell[] = [];
    for (const [k, zone] of this.state.zones) {
      const i = k.indexOf(',');
      out.push({ x: Number(k.slice(0, i)), z: Number(k.slice(i + 1)), zone });
    }
    return out;
  }

  zoneAt(gx: number, gz: number): ZoneType | undefined {
    return this.state.zones.get(cellKey(gx, gz));
  }

  /** True when (gx, gz) is inside the original island or a surveyed rim parcel. */
  inTerritory(gx: number, gz: number): boolean {
    if (gx >= 0 && gx < GRID && gz >= 0 && gz < GRID) return true;
    const p = parcelAtCell(gx, gz);
    return p !== null && this.state.parcels[p];
  }

  getBuilding(id: string): Building | undefined {
    return this.state.buildings.find((b) => b.id === id);
  }

  getBuildingAt(gx: number, gz: number): Building | undefined {
    const id = this.state.cells.get(cellKey(gx, gz));
    return id ? this.getBuilding(id) : undefined;
  }

  getRefund(id: string): number {
    const b = this.getBuilding(id);
    if (!b || b.type === 'town_hall') return 0;
    if (b.starter) return 0;
    return Math.round(BUILDING_DEFS[b.type].cost * DEMOLISH_REFUND);
  }

  private has(type: BuildingType): boolean {
    return this.state.buildings.some((b) => b.type === type);
  }

  private room(key: ResourceKey, amount: number): boolean {
    return this.state.resources[key] + amount <= this.state.cap;
  }

  private addRes(key: ResourceKey, amount: number): void {
    this.state.resources[key] = Math.min(this.state.cap, this.state.resources[key] + amount);
  }

  private setStall(b: Building, status: string, tone: StatusTone): void {
    b.active = false;
    b.status = status;
    b.tone = tone;
  }

  // ---------------------------------------------------------------- commands

  canPlace(type: BuildingType, gx: number, gz: number, rot: Rot): PlaceCheck {
    const def = BUILDING_DEFS[type];
    const { w, d } = footprintFor(type, rot);
    const base = { w, d, cost: def.cost };
    let locked = false;
    for (let x = gx; x < gx + w; x++) {
      for (let z = gz; z < gz + d; z++) {
        if (this.inTerritory(x, z)) continue;
        if (parcelAtCell(x, z) !== null) locked = true;
        else return { ...base, ok: false, reason: 'Outside the buildable land.' };
      }
    }
    if (locked) return { ...base, ok: false, reason: 'Outside EmberTowns territory — survey that parcel first.' };
    if (def.needsNode) {
      const need = def.needsNode;
      const hasNode = this.state.nodes.some((n) => n.type === need && !this.nodeBound(n.id) && n.gx >= gx && n.gx < gx + w && n.gz >= gz && n.gz < gz + d);
      if (!hasNode) {
        return { ...base, ok: false, reason: 'Must be placed on ' + NODE_DEFS[need].name.toLowerCase() + ' — cover one of its tiles with the camp.' };
      }
    }
    for (let x = gx; x < gx + w; x++) {
      for (let z = gz; z < gz + d; z++) {
        if (this.state.cells.has(cellKey(x, z))) return { ...base, ok: false, reason: 'That ground is already occupied.' };
      }
    }
    if (def.unique && this.has(type)) {
      return { ...base, ok: false, reason: 'EmberTowns already has a ' + def.name + '.' };
    }
    if (this.state.coins < def.cost) {
      return { ...base, ok: false, reason: 'Not enough coins — need ' + def.cost + '.' };
    }
    return { ...base, ok: true };
  }

  place(type: BuildingType, gx: number, gz: number, rot: Rot): PlaceCheck & { building?: Building } {
    const r = (rot & 3) as Rot;
    const check = this.canPlace(type, gx, gz, r);
    if (!check.ok) return check;
    this.state.coins -= BUILDING_DEFS[type].cost;
    const b = this.createBuilding(type, gx, gz, r, false, 0);
    this.step(0);
    this.state.events.push({ type: 'built', id: b.id, text: BUILDING_DEFS[type].name + ' built.' });
    return { ...check, ok: true, building: b };
  }

  remove(id: string): { ok: boolean; refund: number; reason?: string } {
    const idx = this.state.buildings.findIndex((b) => b.id === id);
    if (idx < 0) return { ok: false, refund: 0, reason: 'Building not found.' };
    const b = this.state.buildings[idx];
    if (b.type === 'town_hall') return { ok: false, refund: 0, reason: 'The Town Hall cannot be demolished.' };
    const refund = this.getRefund(id);
    for (let x = b.gx; x < b.gx + b.w; x++) {
      for (let z = b.gz; z < b.gz + b.d; z++) this.state.cells.delete(cellKey(x, z));
    }
    this.state.buildings.splice(idx, 1);
    this.state.coins += refund;
    this.step(0);
    this.state.events.push({ type: 'removed', id, amount: refund, text: BUILDING_DEFS[b.type].name + ' demolished.' });
    return { ok: true, refund };
  }

  setAddon(id: string, addon: AddonType): { ok: boolean; reason?: string } {
    const b = this.getBuilding(id);
    if (!b || b.type !== 'house') return { ok: false, reason: 'Only houses can add a yard.' };
    if (b.addon === addon) return { ok: false, reason: 'That yard is already part of this house.' };
    const cost = addon === 'none' ? 0 : ADDONS[addon].cost;
    if (this.state.coins < cost) return { ok: false, reason: 'Not enough coins — need ' + cost + '.' };
    this.state.coins -= cost;
    b.addon = addon;
    b.progress = 0;
    b.recipe = '';
    this.step(0);
    const label = addon === 'none' ? 'yard cleared' : ADDONS[addon].name + ' added';
    this.state.events.push({ type: 'toast', tone: 'ok', text: label.charAt(0).toUpperCase() + label.slice(1) + '.' });
    return { ok: true };
  }

  setBakeryMode(id: string, mode: BakeryMode): { ok: boolean; reason?: string } {
    const b = this.getBuilding(id);
    if (!b || b.type !== 'bakery') return { ok: false, reason: 'Not a bakery.' };
    b.bakeryMode = mode;
    if (!b.pending) b.progress = 0;
    this.step(0);
    return { ok: true };
  }

  /** Paint (or clear, with zone === 'none') one cell of a zone. */
  paintZone(zone: ZoneType | 'none', gx: number, gz: number): { ok: boolean; changed: boolean; reason?: string } {
    if (!this.inTerritory(gx, gz)) {
      const reason = parcelAtCell(gx, gz) !== null ? 'Outside EmberTowns territory — survey that parcel first.' : 'Outside the buildable land.';
      return { ok: false, changed: false, reason };
    }
    const key = cellKey(gx, gz);
    const cur = this.state.zones.get(key);
    if (zone === 'none') {
      // clearing is always allowed, even under a building (so a house in a residential zone can be removed from it)
      if (!cur) return { ok: true, changed: false };
      this.state.zones.delete(key);
      return { ok: true, changed: true };
    }
    if (this.state.cells.has(key)) return { ok: false, changed: false, reason: 'That cell is occupied by a building.' };
    if (cur === zone) return { ok: true, changed: false };
    this.state.zones.set(key, zone);
    return { ok: true, changed: true };
  }

  /** Buy a rim parcel: expands the buildable territory and reveals its resource nodes. */
  buyParcel(id: ParcelId): { ok: boolean; reason?: string; parcel?: ParcelId; nodes?: ResourceNode[] } {
    const def = PARCEL_DEFS[id];
    if (!def) return { ok: false, reason: 'Unknown parcel.' };
    if (this.state.parcels[id]) return { ok: false, reason: def.name + ' is already surveyed.' };
    if (this.state.coins < def.cost) return { ok: false, reason: 'Not enough coins — need ' + def.cost + '.' };
    this.state.coins -= def.cost;
    this.state.parcels[id] = true;
    const added: ResourceNode[] = [];
    for (const entry of def.nodes) {
      const [gx, gz] = parcelCell(id, entry.at);
      if (this.state.cells.has(cellKey(gx, gz))) continue;
      if (this.state.nodes.some((n) => n.gx === gx && n.gz === gz)) continue;
      added.push(this.addNode(entry.type, gx, gz));
    }
    this.step(0);
    this.state.events.push({
      type: 'toast', tone: 'ok',
      text: def.name + ' surveyed — ' + added.length + ' resource site' + (added.length === 1 ? '' : 's') + ' and new land added.',
    });
    return { ok: true, parcel: id, nodes: added };
  }

  setSpeed(speed: number): void {
    this.state.speed = speed === 4 ? 4 : speed === 2 ? 2 : 1;
  }

  togglePause(): boolean {
    this.state.paused = !this.state.paused;
    return this.state.paused;
  }

  setPaused(paused: boolean): void {
    this.state.paused = paused;
  }

  drainEvents(): SimEvent[] {
    const out = this.state.events;
    this.state.events = [];
    return out;
  }

  // ---------------------------------------------------------------- simulation

  tick(dtReal: number): void {
    if (this.state.paused || dtReal <= 0) return;
    let remaining = Math.min(dtReal, 0.25) * this.state.speed;
    while (remaining > 1e-9) {
      const step = Math.min(remaining, 0.1);
      this.step(step);
      remaining -= step;
    }
  }

  /** Fast-forward simulation, ignoring pause/speed (used by tests and the debug hook). */
  advance(seconds: number): void {
    let remaining = seconds;
    while (remaining > 1e-9) {
      const step = Math.min(remaining, 0.05);
      this.step(step);
      remaining -= step;
    }
  }

  private step(dt: number): void {
    this.state.time += dt;
    this.refreshEnvironment();
    this.runZones(dt);
    this.runNodeSpawn(dt);
    this.runHouses(dt);
    this.computeWorkforce();
    this.runOtherBuildings(dt);
    this.refreshGoals();
  }

  /** Every NODE_RESPAWN_SECONDS of game time a new node of a random type appears on a free tile. */
  private runNodeSpawn(dt: number): void {
    const s = this.state;
    s.nodeSpawnTimer += dt;
    while (s.nodeSpawnTimer >= NODE_RESPAWN_SECONDS) {
      s.nodeSpawnTimer -= NODE_RESPAWN_SECONDS;
      this.spawnRandomNode();
    }
  }

  private spawnRandomNode(): void {
    const s = this.state;
    const counts = TownEngine.scatterCounts(s.grid);
    const startTotal = NODE_ORDER.reduce((a, t) => a + counts[t], 0);
    if (s.nodes.length >= Math.round(startTotal * NODE_RESPAWN_CAP_MULT)) return;
    let roll = nextRandom(s) * NODE_ORDER.reduce((a, t) => a + NODE_SCATTER[t], 0);
    let type: NodeType = NODE_ORDER[0];
    for (const t of NODE_ORDER) {
      roll -= NODE_SCATTER[t];
      if (roll <= 0) { type = t; break; }
    }
    const taken = new Set(s.nodes.map((n) => cellKey(n.gx, n.gz)));
    for (let attempt = 0; attempt < 160; attempt++) {
      const gx = Math.floor(nextRandom(s) * s.grid);
      const gz = Math.floor(nextRandom(s) * s.grid);
      const key = cellKey(gx, gz);
      if (s.cells.has(key) || taken.has(key) || s.zones.has(key)) continue;
      const node = this.addNode(type, gx, gz);
      s.events.push({
        type: 'toast', tone: 'info',
        text: NODE_DEFS[type].icon + ' New ' + NODE_DEFS[type].name.toLowerCase() + ' appeared at (' + node.gx + ', ' + node.gz + ').',
      });
      return;
    }
  }

  /** Node regrowth plus automatic house building inside painted residential zones. */
  private runZones(dt: number): void {
    const s = this.state;
    for (const n of s.nodes) {
      const def = NODE_DEFS[n.type];
      if (def.regrowEvery > 0 && n.amount < n.max) {
        n.regrowTimer += dt;
        if (n.regrowTimer >= def.regrowEvery) {
          n.regrowTimer -= def.regrowEvery;
          n.amount = Math.min(n.max, n.amount + 1);
        }
      }
    }
    let residential = 0;
    for (const z of s.zones.values()) if (z === 'residential') residential++;
    if (residential < 4) {
      s.zoneTimer = 0;
      return;
    }
    s.zoneTimer += dt;
    if (s.zoneTimer < ZONE_BUILD_INTERVAL) return;
    const cost = BUILDING_DEFS.house.cost;
    if (s.coins < cost) return;
    const roads = new Set<string>();
    const wells: Building[] = [];
    for (const b of s.buildings) {
      if (isRoadType(b.type)) roads.add(cellKey(b.gx, b.gz));
      else if (b.type === 'well') wells.push(b);
    }
    const spot = this.findResidentialSpot(roads, wells);
    if (!spot) return;
    s.zoneTimer = 0;
    s.coins -= cost;
    const house = this.createBuilding('house', spot.gx, spot.gz, 0, false, 0);
    house.zoned = true;
    this.refreshEnvironment();
    s.events.push({ type: 'built', id: house.id, text: 'House raised in the residential zone.' });
  }

  /** First 2x2 block of residential zone cells that touches a road and is covered by a well. */
  private findResidentialSpot(roads: Set<string>, wells: Building[]): { gx: number; gz: number } | null {
    const s = this.state;
    const cells: Array<{ x: number; z: number }> = [];
    for (const [k, zone] of s.zones) {
      if (zone !== 'residential') continue;
      const i = k.indexOf(',');
      cells.push({ x: Number(k.slice(0, i)), z: Number(k.slice(i + 1)) });
    }
    cells.sort((a, b) => a.z - b.z || a.x - b.x);
    for (const c of cells) {
      const gx = c.x;
      const gz = c.z;
      let ok = true;
      for (let x = gx; x < gx + 2 && ok; x++) {
        for (let z = gz; z < gz + 2 && ok; z++) {
          if (!this.inTerritory(x, z)) ok = false;
          else if (s.zones.get(cellKey(x, z)) !== 'residential') ok = false;
          else if (s.cells.has(cellKey(x, z))) ok = false;
        }
      }
      if (!ok) continue;
      if (adjacentRoadCells({ gx, gz, w: 2, d: 2 }, roads).length === 0) continue;
      const ctr = centerOfBuilding({ gx, gz, w: 2, d: 2 });
      const covered = wells.some((w) => {
        const wc = centerOfBuilding(w);
        return Math.hypot(ctr.x - wc.x, ctr.z - wc.z) <= WELL_RADIUS + 1e-6;
      });
      if (!covered) continue;
      return { gx, gz };
    }
    return null;
  }

  private refreshEnvironment(): void {
    const s = this.state;
    const roads = new Set<string>();
    const paved = new Set<string>();
    const wells: Building[] = [];
    for (const b of s.buildings) {
      if (isRoadType(b.type)) {
        roads.add(cellKey(b.gx, b.gz));
        if (b.type === 'paved_road') paved.add(cellKey(b.gx, b.gz));
      } else if (b.type === 'well') wells.push(b);
    }
    const waterUsers: Building[] = [];
    let jobs = 0;
    let storageCount = 0;
    let hasHall = false;
    let hasOpenPark = false;
    let hasOpenSchool = false;
    for (const b of s.buildings) {
      const def = BUILDING_DEFS[b.type];
      b.roadLink = def.needsRoad ? pickRoadLink(b, roads) : null;
      b.roadOk = !def.needsRoad || b.roadLink !== null;
      b.pavedRoad = !!(b.roadLink && paved.has(cellKey(b.roadLink.x, b.roadLink.z)));
      if (def.needsWater) {
        const c = centerOfBuilding(b);
        b.waterOk = wells.some((w) => {
          const wc = centerOfBuilding(w);
          return Math.hypot(c.x - wc.x, c.z - wc.z) <= WELL_RADIUS + 1e-6;
        });
        waterUsers.push(b);
      } else {
        b.waterOk = true;
      }
      if (def.jobs > 0 && b.roadOk && b.waterOk) jobs += def.jobs;
      if (b.type === 'storage') storageCount++;
      if (b.type === 'town_hall') hasHall = true;
      if (b.type === 'park' && b.roadOk) hasOpenPark = true;
      if (b.type === 'school' && b.roadOk && b.waterOk) hasOpenSchool = true;
    }
    for (const w of wells) w.supplied = buildingsCoveredByWell(s.buildings, w).length;

    // Manor House monuments project growth and tax influence over nearby houses
    s.manorHouses = [];
    s.manorSet.clear();
    const manors = s.buildings.filter((b) => b.type === 'manor' && b.roadOk);
    if (manors.length) {
      for (const h of s.buildings) {
        if (h.type !== 'house') continue;
        const hc = centerOfBuilding(h);
        for (const m of manors) {
          const mc = centerOfBuilding(m);
          if (Math.hypot(hc.x - mc.x, hc.z - mc.z) <= MANOR_RADIUS + 1e-6) {
            s.manorHouses.push(h.id);
            s.manorSet.add(h.id);
            break;
          }
        }
      }
    }

    s.cap = BASE_CAP + (hasHall ? TOWN_HALL_CAP : 0) + storageCount * STORAGE_CAP;
    for (const k of RESOURCE_KEYS) {
      if (s.resources[k] > s.cap) s.resources[k] = s.cap;
    }
    s.jobs = jobs;
    s.waterRequired = waterUsers.length;
    s.waterCovered = waterUsers.filter((b) => b.waterOk).length;
    s.growBonus = (hasOpenPark ? PARK_GROW_BONUS : 0) + (hasOpenSchool ? SCHOOL_GROW_BONUS : 0);
  }

  private runHouses(dt: number): void {
    const s = this.state;
    const res = s.resources;
    const foodAvailable = FOOD_KEYS.some((k) => res[k] > 0);
    for (const b of s.buildings) {
      if (b.type !== 'house') continue;

      if (b.roadOk && b.waterOk && foodAvailable && b.residents < HOUSE_CAPACITY) {
        const bonus = s.growBonus + (s.manorSet.has(b.id) ? MANOR_GROW_BONUS : 0) + (b.pavedRoad ? PAVED_ROAD_GROW_BONUS : 0);
        b.residentTimer += dt * (1 + bonus);
        if (b.residentTimer >= GROW_SECONDS) {
          b.residentTimer -= GROW_SECONDS;
          b.residents += 1;
        }
      } else if (b.residents >= HOUSE_CAPACITY) {
        b.residentTimer = 0;
      }
      if (!b.roadOk || !b.waterOk) {
        b.leaveTimer += dt;
        if (b.leaveTimer >= LEAVE_SECONDS && b.residents > 0) {
          b.leaveTimer = 0;
          b.residents -= 1;
        }
      } else {
        b.leaveTimer = 0;
      }

      if (b.addon === 'none') {
        b.progress = 0;
        b.recipe = '';
        if (!b.roadOk) this.setStall(b, 'Needs a road connection', 'blocked');
        else if (!b.waterOk) this.setStall(b, 'Needs water well coverage', 'blocked');
        else if (b.residents > 0) {
          b.active = true;
          b.tone = 'ok';
          b.status = 'Home to ' + b.residents + ' villager' + (b.residents === 1 ? '' : 's');
        } else this.setStall(b, 'Waiting for residents', 'idle');
        continue;
      }

      const ad = ADDONS[b.addon];
      b.recipe = ad.output;
      if (!b.roadOk) this.setStall(b, 'Needs a road connection', 'blocked');
      else if (!b.waterOk) this.setStall(b, 'Needs water well coverage', 'blocked');
      else if (b.residents <= 0) this.setStall(b, ad.shortName + ' waiting for residents', 'idle');
      else if (!this.room(ad.output, 1)) this.setStall(b, 'Storage full — waiting for room', 'blocked');
      else {
        b.active = true;
        b.tone = 'ok';
        b.status = ad.shortName + ': producing ' + RES_BY_KEY[ad.output].name.toLowerCase();
        b.progress += dt / ad.cycle;
        if (b.progress >= 1) {
          this.addRes(ad.output, 1);
          b.progress = 0;
          b.cycles++;
          b.totalProduced++;
        }
      }
    }
  }

  private computeWorkforce(): void {
    const s = this.state;
    let pop = 0;
    let houses = 0;
    for (const b of s.buildings) {
      if (b.type === 'house') {
        pop += b.residents;
        houses++;
      }
    }
    s.pop = pop;
    s.capacity = houses * HOUSE_CAPACITY;
    this.syncVillagers();
    let workers = 0;
    let children = 0;
    for (const v of s.villagers) {
      if (v.age === 'adult') workers++;
      else children++;
    }
    s.workers = workers;
    s.children = children;
    s.staffRatio = s.jobs > 0 ? Math.min(1, workers / s.jobs) : 1;
    for (const b of s.buildings) {
      b.staff = BUILDING_DEFS[b.type].jobs > 0 ? s.staffRatio : 1;
    }
  }

  /**
   * Keep the villager roster in step with the houses: two adults then two children per house.
   * Adults are assigned to the nearest workplace with a free slot (schools first, so classes
   * always get a teacher); children take the nearest free seat in a staffed school.
   */
  private syncVillagers(): void {
    const s = this.state;
    const houses = s.buildings.filter((b) => b.type === 'house');
    const houseIds = new Set(houses.map((b) => b.id));
    if (s.villagers.some((v) => !houseIds.has(v.homeId))) {
      s.villagers = s.villagers.filter((v) => houseIds.has(v.homeId));
    }
    for (const h of houses) {
      const members = s.villagers.filter((v) => v.homeId === h.id);
      if (members.length > h.residents) {
        const drop = new Set(members.slice(h.residents).map((v) => v.id));
        s.villagers = s.villagers.filter((v) => !drop.has(v.id));
      } else {
        for (let slot = members.length; slot < h.residents; slot++) {
          const n = s.nextVillagerId++;
          s.villagers.push({
            id: 'v' + n,
            name: VILLAGER_NAMES[(n - 1) % VILLAGER_NAMES.length],
            age: slot < ADULT_SLOTS ? 'adult' : 'child',
            homeId: h.id,
            placeId: null,
          });
        }
      }
    }

    const byId = new Map(s.buildings.map((b) => [b.id, b]));
    for (const b of s.buildings) b.pupils = 0;
    for (const v of s.villagers) v.placeId = null;

    // Workplaces with road + water access; schools are served first.
    const workplaces = s.buildings
      .filter((b) => BUILDING_DEFS[b.type].jobs > 0 && b.roadOk && b.waterOk)
      .sort((a, b) => (a.type === 'school' ? 0 : 1) - (b.type === 'school' ? 0 : 1));
    const freeAdults = s.villagers.filter((v) => v.age === 'adult');
    const staffedSchools = new Set<string>();
    for (const w of workplaces) {
      const wc = centerOfBuilding(w);
      const slots = BUILDING_DEFS[w.type].jobs;
      let got = 0;
      for (let i = 0; i < slots; i++) {
        let bi = -1;
        let bd = Infinity;
        for (let k = 0; k < freeAdults.length; k++) {
          const home = byId.get(freeAdults[k].homeId);
          if (!home) continue;
          const hc = centerOfBuilding(home);
          const d = Math.hypot(hc.x - wc.x, hc.z - wc.z);
          if (d < bd - 1e-9) {
            bd = d;
            bi = k;
          }
        }
        if (bi < 0) break;
        const v = freeAdults.splice(bi, 1)[0];
        v.placeId = w.id;
        got++;
      }
      if (w.type === 'school' && got > 0) staffedSchools.add(w.id);
    }

    // School seats: each child takes the nearest staffed school with room.
    const schools = s.buildings.filter((b) => b.type === 'school' && b.roadOk && b.waterOk && staffedSchools.has(b.id));
    const seats = new Map(schools.map((sc) => [sc.id, SCHOOL_SEATS]));
    let pupils = 0;
    for (const v of s.villagers) {
      if (v.age !== 'child' || schools.length === 0) continue;
      const home = byId.get(v.homeId);
      if (!home) continue;
      const hc = centerOfBuilding(home);
      let best: Building | null = null;
      let bd = Infinity;
      for (const sc of schools) {
        const left = seats.get(sc.id) ?? 0;
        if (left <= 0) continue;
        const sc_c = centerOfBuilding(sc);
        const d = Math.hypot(hc.x - sc_c.x, hc.z - sc_c.z);
        if (d < bd - 1e-9) {
          bd = d;
          best = sc;
        }
      }
      if (!best) continue;
      v.placeId = best.id;
      best.pupils += 1;
      seats.set(best.id, (seats.get(best.id) ?? 1) - 1);
      pupils++;
    }
    s.pupils = pupils;
  }

  private envBlocked(b: Building): string | null {
    if (!b.roadOk) return 'Needs a road connection';
    if (!b.waterOk) return 'Needs water well coverage';
    if (BUILDING_DEFS[b.type].jobs > 0 && b.staff < 0.02) return 'No villagers available to work';
    return null;
  }

  private runOtherBuildings(dt: number): void {
    for (const b of this.state.buildings) {
      if (b.type === 'house') continue;
      switch (b.type) {
        case 'road':
          b.active = true; b.tone = 'ok'; b.status = 'Packed dirt road'; b.progress = 0; break;
        case 'paved_road':
          b.active = true; b.tone = 'ok'; b.status = 'Paved stone road'; b.progress = 0; break;
        case 'manor': {
          b.progress = 0;
          b.recipe = '';
          if (!b.roadOk) this.setStall(b, 'Needs a road connection', 'blocked');
          else {
            b.active = true;
            b.tone = 'ok';
            const n = this.state.manorHouses.length;
            b.status = n > 0
              ? 'Estate seat — ' + n + ' house' + (n === 1 ? '' : 's') + ' in influence (+' + Math.round(MANOR_GROW_BONUS * 100) + '% growth, +' + n * MANOR_TAX_BONUS + ' coins per tax)'
              : 'Estate seat — no houses within ' + MANOR_RADIUS + ' tiles yet';
          }
          break;
        }
        case 'wall':
          b.active = true; b.tone = 'ok'; b.status = 'Wall torch burning'; b.progress = 0; break;
        case 'gatehouse':
          b.active = true; b.tone = 'ok'; b.status = 'Gatehouse standing watch'; b.progress = 0; break;
        case 'park': {
          b.progress = 0;
          b.recipe = '';
          if (!b.roadOk) this.setStall(b, 'Needs a road connection', 'blocked');
          else {
            b.active = true;
            b.tone = 'ok';
            b.status = 'Open — 2 benches (4 seats) around the duck pond';
          }
          break;
        }
        case 'well': {
          b.active = true; b.tone = 'ok'; b.progress = 0;
          b.status = 'Supplying ' + b.supplied + ' building' + (b.supplied === 1 ? '' : 's') + ' within ' + WELL_RADIUS + ' tiles';
          break;
        }
        default:
          this.runWorkBuilding(b, dt);
      }
    }
  }

  private runWorkBuilding(b: Building, dt: number): void {
    const def = BUILDING_DEFS[b.type];
    const block = this.envBlocked(b);
    if (block) {
      b.active = false;
      b.status = block;
      b.tone = block === 'No villagers available to work' ? 'idle' : 'blocked';
      return;
    }
    switch (b.type) {
      case 'wheat_field': this.runField(b, dt, 'wheat'); break;
      case 'barley_field': this.runField(b, dt, 'barley'); break;
      case 'mill': this.runMill(b, dt); break;
      case 'bakery': this.runBakery(b, dt); break;
      case 'storage':
        b.active = true; b.tone = 'ok'; b.progress = 0; b.status = 'Stocking supplies (+' + STORAGE_CAP + ' capacity)';
        break;
      case 'sheep_farm': this.runFarm(b, dt, 'sheep'); break;
      case 'cattle_farm': this.runFarm(b, dt, 'cattle'); break;
      case 'pig_farm': this.runFarm(b, dt, 'pigs'); break;
      case 'slaughterhouse': this.runSlaughter(b, dt); break;
      case 'general_store':
      case 'meat_market':
      case 'street_vendor':
      case 'community_market':
        this.runMarket(b, dt); break;
      case 'school': this.runSchool(b); break;
      case 'town_hall': this.runTownHall(b, dt); break;
      case 'lumber_camp': this.runCamp(b, dt, 'forest', 'woodcutting'); break;
      case 'stonecutter_camp': this.runCamp(b, dt, 'stone', null); break;
      case 'gathering_hut': this.runCamp(b, dt, 'berries', 'foraging'); break;
      case 'fishing_hut': this.runCamp(b, dt, 'fish', 'fishing'); break;
      case 'hunting_camp': this.runCamp(b, dt, 'game', null); break;
      case 'forester_camp': this.runForester(b, dt); break;
      default:
        if (def.jobs > 0) this.setStall(b, 'Waiting', 'idle');
    }
  }

  private runField(b: Building, dt: number, key: ResourceKey): void {
    if (!this.room(key, 2)) {
      this.setStall(b, 'Storage full — waiting for room', 'blocked');
      return;
    }
    b.active = true; b.tone = 'ok'; b.recipe = key;
    b.status = key === 'wheat' ? 'Growing wheat' : 'Growing barley';
    b.progress += (dt * b.staff) / FIELD_CYCLE;
    if (b.progress >= 1) {
      this.addRes(key, 2);
      b.cycles++;
      b.totalProduced += 2;
      b.progress = 0;
    }
  }

  private runFarm(b: Building, dt: number, output: ResourceKey): void {
    const cycle = FARM_CYCLES[b.type as 'sheep_farm' | 'cattle_farm' | 'pig_farm'];
    if (!this.room(output, 1)) {
      this.setStall(b, 'Storage full — waiting for room', 'blocked');
      return;
    }
    b.active = true; b.tone = 'ok'; b.recipe = output;
    b.status = 'Raising ' + RES_BY_KEY[output].name.toLowerCase();
    b.progress += dt * b.staff / cycle;
    if (b.progress >= 1) {
      this.addRes(output, 1);
      b.cycles++;
      b.totalProduced++;
      b.progress = 0;
    }
  }

  private runMill(b: Building, dt: number): void {
    const res = this.state.resources;
    if (!b.pending) {
      if (!this.room('flour', 2)) { this.setStall(b, 'Storage full — waiting for room', 'blocked'); b.progress = 0; return; }
      if (res.wheat + res.barley < 2) { this.setStall(b, 'Waiting for 2 grain (wheat or barley)', 'idle'); b.progress = 0; b.recipe = ''; return; }
      let takeW = 0;
      let takeB = 0;
      if (res.wheat >= 2) takeW = 2;
      else if (res.barley >= 2) takeB = 2;
      else { takeW = 1; takeB = 1; }
      res.wheat -= takeW;
      res.barley -= takeB;
      b.recipe = takeW === 2 ? 'wheat' : takeB === 2 ? 'barley' : 'mixed';
      b.pending = true;
      b.progress = 0;
    }
    if (!this.room('flour', 2)) { this.setStall(b, 'Storage full — waiting for room', 'blocked'); return; }
    b.active = true; b.tone = 'ok';
    const grain = b.recipe === 'wheat' ? 'wheat' : b.recipe === 'barley' ? 'barley' : 'wheat & barley';
    b.status = 'Milling ' + grain;
    b.progress += (dt * b.staff) / MILL_CYCLE;
    if (b.progress >= 1) {
      this.addRes('flour', 2);
      b.progress = 0;
      b.pending = false;
      b.cycles++;
      b.totalProduced += 2;
    }
  }

  private runBakery(b: Building, dt: number): void {
    const res = this.state.resources;
    const mode = b.bakeryMode;
    if (!b.pending) {
      const roomCake = this.room('cake', 1);
      const roomBread = this.room('bread', 2);
      const canCake = res.flour >= 1 && res.eggs >= 1 && roomCake;
      const canBread = res.flour >= 2 && roomBread;
      let recipe: 'bread' | 'cake' | null = null;
      if (mode === 'cake') {
        if (canCake) recipe = 'cake';
        else if (res.flour < 1 && res.eggs < 1) { this.setStall(b, 'Waiting for flour and eggs', 'idle'); b.progress = 0; return; }
        else if (res.flour < 1) { this.setStall(b, 'Waiting for flour', 'idle'); b.progress = 0; return; }
        else if (res.eggs < 1) { this.setStall(b, 'Waiting for eggs', 'idle'); b.progress = 0; return; }
        else { this.setStall(b, 'Storage full — waiting for room', 'blocked'); b.progress = 0; return; }
      } else if (mode === 'bread') {
        if (canBread) recipe = 'bread';
        else if (res.flour < 2) { this.setStall(b, 'Waiting for 2 flour', 'idle'); b.progress = 0; return; }
        else { this.setStall(b, 'Storage full — waiting for room', 'blocked'); b.progress = 0; return; }
      } else {
        if (res.flour >= 1 && res.eggs >= 2 && roomCake) recipe = 'cake';
        else if (canBread) recipe = 'bread';
        else if (res.flour < 2) { this.setStall(b, 'Waiting for 2 flour (or 1 flour + 2 eggs for cake)', 'idle'); b.progress = 0; return; }
        else { this.setStall(b, 'Storage full — waiting for room', 'blocked'); b.progress = 0; return; }
      }
      if (recipe === 'cake') { res.flour -= 1; res.eggs -= 1; }
      else { res.flour -= 2; }
      b.recipe = recipe;
      b.pending = true;
      b.progress = 0;
    }
    const outKey: ResourceKey = b.recipe === 'cake' ? 'cake' : 'bread';
    const outAmt = b.recipe === 'cake' ? 1 : 2;
    if (!this.room(outKey, outAmt)) { this.setStall(b, 'Storage full — waiting for room', 'blocked'); return; }
    b.active = true; b.tone = 'ok';
    b.status = b.recipe === 'cake' ? 'Baking cake' : 'Baking bread';
    b.progress += (dt * b.staff) / BAKERY_CYCLE;
    if (b.progress >= 1) {
      this.addRes(outKey, outAmt);
      b.progress = 0;
      b.pending = false;
      b.cycles++;
      b.totalProduced += outAmt;
    }
  }

  private runSlaughter(b: Building, dt: number): void {
    const res = this.state.resources;
    if (!b.pending) {
      if (!this.room('meat', 2)) { this.setStall(b, 'Storage full — waiting for room', 'blocked'); b.progress = 0; return; }
      let best: ResourceKey | null = null;
      for (const k of ANIMALS) {
        if (res[k] >= 1 && (!best || res[k] > res[best])) best = k;
      }
      if (!best) { this.setStall(b, 'Waiting for livestock from farms', 'idle'); b.progress = 0; b.recipe = ''; return; }
      res[best] -= 1;
      b.recipe = best;
      b.pending = true;
      b.progress = 0;
    }
    if (!this.room('meat', 2)) { this.setStall(b, 'Storage full — waiting for room', 'blocked'); return; }
    b.active = true; b.tone = 'ok';
    b.status = 'Butchering ' + (b.recipe ? RES_BY_KEY[b.recipe as ResourceKey].name.toLowerCase() : 'livestock');
    b.progress += (dt * b.staff) / SLAUGHTER_CYCLE;
    if (b.progress >= 1) {
      this.addRes('meat', 2);
      b.progress = 0;
      b.pending = false;
      b.cycles++;
      b.totalProduced += 2;
    }
  }

  private bestMarketItem(sellable: ResourceKey[], type: BuildingType): ResourceKey {
    const res = this.state.resources;
    let best = sellable[0];
    for (const k of sellable) {
      const pK = marketPrice(type, k);
      const pBest = marketPrice(type, best);
      if (res[k] > res[best] || (res[k] === res[best] && pK > pBest)) best = k;
    }
    return best;
  }

  private runMarket(b: Building, dt: number): void {
    const md = MARKETS[b.type];
    if (!md) return;
    const res = this.state.resources;
    const sellable = md.sells.filter((k) => res[k] > 0);
    if (sellable.length === 0) {
      b.recipe = '';
      this.setStall(b, 'Waiting for goods to sell', 'idle');
      return;
    }
    b.active = true;
    b.tone = 'ok';
    const pick = this.bestMarketItem(sellable, b.type);
    b.recipe = pick;
    b.status = 'Selling ' + RES_BY_KEY[pick].name.toLowerCase() + ' for ' + marketPrice(b.type, pick) + ' coins';
    b.progress += (dt * b.staff) / md.cycle;
    if (b.progress >= 1) {
      const avail = md.sells.filter((k) => res[k] > 0);
      if (avail.length === 0) { b.progress = 1; return; }
      const item = this.bestMarketItem(avail, b.type);
      res[item] -= 1;
      const price = marketPrice(b.type, item);
      this.state.coins += price;
      b.income += price;
      b.totalSold += 1;
      b.cycles += 1;
      this.state.soldTotal += 1;
      b.progress = 0;
    }
  }

  private runSchool(b: Building): void {
    b.active = true;
    b.tone = 'ok';
    b.progress = 0;
    b.recipe = '';
    b.status = b.pupils > 0
      ? 'Teaching ' + b.pupils + ' pupil' + (b.pupils === 1 ? '' : 's') + ' of ' + SCHOOL_SEATS
      : 'School open — waiting for children';
  }

  private runTownHall(b: Building, dt: number): void {
    const pupils = this.state.pupils;
    const manor = this.state.manorHouses.length;
    const tax = Math.max(1, Math.round(this.state.pop * TAX_PER_POP)) + pupils * SCHOOL_TAX_BONUS + manor * MANOR_TAX_BONUS;
    b.active = true;
    b.tone = 'ok';
    b.recipe = '';
    b.status = 'Collecting taxes (+' + tax + ' coins every ' + TAX_CYCLE + 's)' + (pupils > 0 ? ' · ' + pupils + ' pupils at school' : '') + (manor > 0 ? ' · +' + manor * MANOR_TAX_BONUS + ' from the Manor House' : '');
    b.progress += (dt * b.staff) / TAX_CYCLE;
    if (b.progress >= 1) {
      this.state.coins += tax;
      b.income += tax;
      b.cycles += 1;
      b.progress = 0;
    }
  }

  /** The node a camp is bound to (null when it was removed or never bound). */
  private findBoundNode(b: Building, nodeType: NodeType): ResourceNode | null {
    if (!b.nodeId) return null;
    const n = this.state.nodes.find((o) => o.id === b.nodeId);
    return n && n.type === nodeType ? n : null;
  }

  /** Replacement node for a camp whose own node is gone: nearest unbound node within reach (matching zone preferred within 12 tiles). */
  private findRebindNode(camp: Building, nodeType: NodeType, zone: ZoneType | null): ResourceNode | null {
    const c = centerOfBuilding(camp);
    let best: ResourceNode | null = null;
    let bestZoned = false;
    let bestD = Infinity;
    for (const n of this.state.nodes) {
      if (n.type !== nodeType || n.amount <= 0) continue;
      if (this.nodeBound(n.id)) continue;
      const nx = n.gx + 0.5 - HALF_GRID;
      const nz = n.gz + 0.5 - HALF_GRID;
      const d = Math.hypot(nx - c.x, nz - c.z);
      const zoned = zone !== null && this.state.zones.get(cellKey(n.gx, n.gz)) === zone && d <= CAMP_ZONE_RADIUS + 1e-6;
      const near = d <= CAMP_RADIUS + 1e-6;
      if (!zoned && !near) continue;
      if (zoned && !bestZoned) {
        best = n; bestZoned = true; bestD = d;
        continue;
      }
      if (zoned === bestZoned && d < bestD - 1e-9) {
        best = n; bestD = d;
      }
    }
    return best;
  }

  private runCamp(b: Building, dt: number, nodeType: NodeType, zone: ZoneType | null): void {
    const def = NODE_DEFS[nodeType];
    const out = def.resource;
    if (!this.room(out, def.yield)) {
      this.setStall(b, 'Storage full — waiting for room', 'blocked');
      return;
    }
    let node = this.findBoundNode(b, nodeType);
    if (!node) {
      node = this.findRebindNode(b, nodeType, zone);
      if (node) b.nodeId = node.id;
    }
    if (!node) {
      b.nodeId = null;
      b.recipe = '';
      const wait = zone === null
        ? 'Waiting for ' + def.name.toLowerCase() + ' within ' + CAMP_RADIUS + ' tiles'
        : 'Waiting for ' + def.name.toLowerCase() + ' within ' + CAMP_RADIUS + ' tiles (or a ' + zone + ' zone within ' + CAMP_ZONE_RADIUS + ')';
      this.setStall(b, wait, 'idle');
      return;
    }
    if (node.amount <= 0) {
      // regrowing node that is currently picked bare / netted empty / hunted out
      b.recipe = '';
      this.setStall(b, 'Waiting for the ' + def.name.toLowerCase() + ' to regrow', 'idle');
      return;
    }
    const verb = nodeType === 'forest' ? 'Felling forest' : nodeType === 'stone' ? 'Quarrying stone' : nodeType === 'berries' ? 'Picking berries' : nodeType === 'fish' ? 'Netting fish' : 'Hunting game';
    b.active = true;
    b.tone = 'ok';
    b.recipe = out;
    b.status = verb + ' at (' + node.gx + ', ' + node.gz + ')';
    b.progress += (dt * b.staff) / def.cycle;
    if (b.progress < 1) return;
    b.progress = 0;
    const take = Math.min(def.yield, node.amount);
    node.amount -= take;
    this.addRes(out, take);
    b.cycles += 1;
    b.totalProduced += take;
    if (node.amount <= 0 && def.regrowEvery <= 0) {
      this.state.nodes = this.state.nodes.filter((n) => n.id !== node.id);
      b.nodeId = null;
    }
  }

  private runForester(b: Building, dt: number): void {
    const s = this.state;
    const c = centerOfBuilding(b);
    const hasNode = new Set(s.nodes.map((n) => cellKey(n.gx, n.gz)));
    const freeAt = (x: number, z: number): boolean => {
      const key = cellKey(x, z);
      return this.inTerritory(x, z) && !s.cells.has(key) && !hasNode.has(key);
    };
    const zoned: Array<{ x: number; z: number; d: number }> = [];
    for (const [k, zone] of s.zones) {
      if (zone !== 'reforestation') continue;
      const i = k.indexOf(',');
      const x = Number(k.slice(0, i));
      const z = Number(k.slice(i + 1));
      if (!freeAt(x, z)) continue;
      const d = Math.hypot(x + 0.5 - HALF_GRID - c.x, z + 0.5 - HALF_GRID - c.z);
      if (d <= CAMP_ZONE_RADIUS + 1e-6) zoned.push({ x, z, d });
    }
    zoned.sort((a, b) => a.d - b.d || a.z - b.z || a.x - b.x);
    let cell: { x: number; z: number } | null = zoned.length ? { x: zoned[0].x, z: zoned[0].z } : null;
    let inZone = cell !== null;
    if (!cell) {
      const cx = b.gx + b.w / 2;
      const cz = b.gz + b.d / 2;
      let bestD = Infinity;
      for (let z = b.gz - FORESTER_SMALL_RADIUS; z < b.gz + b.d + FORESTER_SMALL_RADIUS; z++) {
        for (let x = b.gx - FORESTER_SMALL_RADIUS; x < b.gx + b.w + FORESTER_SMALL_RADIUS; x++) {
          if (!freeAt(x, z)) continue;
          const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
          if (d <= FORESTER_SMALL_RADIUS + 1e-6 && d < bestD - 1e-9) {
            bestD = d;
            cell = { x, z };
          }
        }
      }
    }
    if (!cell) {
      b.recipe = '';
      const hasZones = zoned.length === 0 && [...s.zones.values()].includes('reforestation');
      this.setStall(b, hasZones ? 'Reforestation zone fully planted' : 'Waiting for a Reforestation zone (or free ground within ' + FORESTER_SMALL_RADIUS + ' tiles)', 'idle');
      return;
    }
    b.active = true;
    b.tone = 'ok';
    b.recipe = 'wood';
    b.status = (inZone ? 'Planting saplings in the reforestation zone' : 'Planting saplings near camp') + ' (' + cell.x + ', ' + cell.z + ')';
    b.progress += (dt * b.staff) / FORESTER_PLANT_CYCLE;
    if (b.progress < 1) return;
    b.progress = 0;
    this.addNode('forest', cell.x, cell.z);
    b.cycles += 1;
  }

  // ---------------------------------------------------------------- goals

  private refreshGoals(): void {
    for (const g of this.goalList()) {
      if (g.done && !this.state.completedGoals.has(g.id)) {
        this.state.completedGoals.add(g.id);
        this.state.events.push({ type: 'goal', id: g.id, tone: 'ok', text: g.title });
      }
    }
  }

  private goalList(): GoalState[] {
    const counts = new Map<BuildingType, number>();
    let hasAddon = false;
    for (const b of this.state.buildings) {
      counts.set(b.type, (counts.get(b.type) ?? 0) + 1);
      if (b.type === 'house' && b.addon !== 'none') hasAddon = true;
    }
    const fields = (counts.get('wheat_field') ?? 0) + (counts.get('barley_field') ?? 0);
    const houses = counts.get('house') ?? 0;
    return [
      { id: 'field', title: 'Sow a crop field', hint: 'Build a Wheat Field or Barley Field', done: fields >= 1 },
      { id: 'mill_bakery', title: 'Raise a Mill and a Bakery', hint: 'Grind flour, then bake bread', done: (counts.get('mill') ?? 0) >= 1 && (counts.get('bakery') ?? 0) >= 1 },
      { id: 'first_sale', title: 'Sell goods to the town', hint: 'Build a market or street vendor', done: this.state.soldTotal >= 1 },
      { id: 'addon', title: 'Add a yard to a house', hint: 'Click a house, then pick a coop, garden or pig stall', done: hasAddon },
      { id: 'growth', title: 'Grow EmberTowns to 3 houses', hint: 'Build another house', done: houses >= 3 },
      { id: 'school', title: 'Send the children to school', hint: 'Build a School so the children can walk there and learn', done: (counts.get('school') ?? 0) >= 1 },
      { id: 'park', title: 'Open a park with a pond', hint: 'Build a Park: a duck pond with 2 benches for the villagers', done: (counts.get('park') ?? 0) >= 1 },
    ];
  }

  // ---------------------------------------------------------------- snapshot

  private clockInfo(): { day: number; clock: string } {
    const total = DAY_START_HOUR + (this.state.time / DAY_SECONDS) * 24;
    const day = Math.floor(total / 24) + 1;
    const hourF = total % 24;
    const hh = Math.floor(hourF);
    const mm = Math.floor((hourF - hh) * 60);
    return { day, clock: String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0') };
  }

  getSnapshot(): Snapshot {
    const s = this.state;
    const { day, clock } = this.clockInfo();
    return {
      coins: s.coins,
      time: s.time,
      day,
      clock,
      pop: s.pop,
      capacity: s.capacity,
      jobs: s.jobs,
      staffRatio: s.staffRatio,
      cap: s.cap,
      resources: { ...s.resources },
      water: { required: s.waterRequired, covered: s.waterCovered },
      speed: s.speed,
      paused: s.paused,
      soldTotal: s.soldTotal,
      workers: s.workers,
      children: s.children,
      pupils: s.pupils,
      villagers: s.villagers,
      goals: this.goalList(),
      buildings: s.buildings,
      nodes: s.nodes,
      zones: this.zoneCells,
      zoneCounts: this.zoneCounts(),
      parcels: { ...s.parcels },
      manor: { radius: MANOR_RADIUS, houses: s.manorHouses.length, houseIds: [...s.manorHouses] },
      grid: s.grid,
      nodeSpawnIn: Math.max(0, NODE_RESPAWN_SECONDS - s.nodeSpawnTimer),
    };
  }

  // ---------------------------------------------------------------- save / load

  /** Plain-JSON snapshot of the whole town for the browser save system. */
  serialize(): SerializedTown {
    const s = this.state;
    return {
      v: 1,
      grid: s.grid,
      coins: s.coins,
      time: s.time,
      speed: s.speed,
      resources: { ...s.resources },
      buildings: s.buildings.map((b) => ({ ...b, roadLink: b.roadLink ? { ...b.roadLink } : null })),
      nextId: s.nextId,
      soldTotal: s.soldTotal,
      completedGoals: [...s.completedGoals],
      villagers: s.villagers.map((v) => ({ ...v })),
      nextVillagerId: s.nextVillagerId,
      nodes: s.nodes.map((n) => ({ ...n })),
      nextNodeId: s.nextNodeId,
      zones: [...s.zones.entries()],
      parcels: { ...s.parcels },
      zoneTimer: s.zoneTimer,
      rngState: s.rngState,
      nodeSpawnTimer: s.nodeSpawnTimer,
    };
  }

  /** Rebuild a town from a SerializedTown snapshot (map size is restored too). */
  static load(data: SerializedTown): TownEngine {
    const size = Math.max(16, Math.round(data.grid));
    setGridSize(size);
    const e = Object.create(TownEngine.prototype) as TownEngine;
    const buildings = data.buildings.map((b) => ({ ...b, roadLink: b.roadLink ? { ...b.roadLink } : null }));
    const cells = new Map<string, string>();
    for (const b of buildings) {
      for (let x = b.gx; x < b.gx + b.w; x++) {
        for (let z = b.gz; z < b.gz + b.d; z++) cells.set(cellKey(x, z), b.id);
      }
    }
    e.state = {
      grid: size,
      rngState: data.rngState,
      nodeSpawnTimer: data.nodeSpawnTimer,
      coins: data.coins,
      time: data.time,
      speed: data.speed === 4 ? 4 : data.speed === 2 ? 2 : 1,
      paused: false,
      resources: { ...data.resources },
      buildings,
      cells,
      nextId: data.nextId,
      soldTotal: data.soldTotal,
      events: [],
      completedGoals: new Set(data.completedGoals),
      pop: 0,
      capacity: 0,
      jobs: 0,
      staffRatio: 1,
      cap: BASE_CAP + TOWN_HALL_CAP,
      waterRequired: 0,
      waterCovered: 0,
      villagers: data.villagers.map((v) => ({ ...v })),
      nextVillagerId: data.nextVillagerId,
      workers: 0,
      children: 0,
      pupils: 0,
      growBonus: 0,
      nodes: data.nodes.map((n) => ({ ...n })),
      nextNodeId: data.nextNodeId,
      zones: new Map(data.zones),
      parcels: { ...data.parcels },
      zoneTimer: data.zoneTimer,
      manorHouses: [],
      manorSet: new Set(),
    };
    e.step(0);
    e.state.events = [];
    return e;
  }

  private zoneCounts(): Record<ZoneType, number> {
    const counts = emptyZoneCounts();
    for (const z of this.state.zones.values()) counts[z]++;
    return counts;
  }
}

void FARMS;
