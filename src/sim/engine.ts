import {
  ADDONS, BAKERY_CYCLE, BASE_CAP, BUILDING_DEFS, DAY_SECONDS, DAY_START_HOUR, DEMOLISH_REFUND,
  FARMS, FARM_CYCLES, FIELD_CYCLE, GRID, GROW_SECONDS, HALF_GRID, HOUSE_CAPACITY, LEAVE_SECONDS,
  MARKETS, MILL_CYCLE, PARK_GROW_BONUS, RESOURCE_KEYS, RES_BY_KEY, SCHOOL_GROW_BONUS, SCHOOL_SEATS,
  SCHOOL_TAX_BONUS, SLAUGHTER_CYCLE, STARTER_STOCK, START_COINS, STORAGE_CAP, TAX_CYCLE, TAX_PER_POP,
  TOWN_HALL_CAP, WELL_RADIUS, marketPrice,
} from './config';
import type {
  AddonType, BakeryMode, Building, BuildingType, CellRef, GoalState, RecipeKey, ResourceKey, Rot, SimEvent,
  Snapshot, StatusTone, Villager,
} from './types';

const FOOD_KEYS: ResourceKey[] = ['bread', 'cake', 'meat', 'eggs', 'vegetables', 'pork'];
const ANIMALS: ResourceKey[] = ['sheep', 'cattle', 'pigs'];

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
function adjacentRoadCells(b: Building, roads: Set<string>): CellRef[] {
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

  constructor() {
    this.state = {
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
    };
    this.buildStarterTown();
    this.step(0);
    this.state.events = [];
  }

  // ---------------------------------------------------------------- setup

  private buildStarterTown(): void {
    this.addStarter('town_hall', 11, 8, 0);
    for (let z = 11; z <= 18; z++) this.addStarter('road', 12, z, 0);
    for (const x of [13, 14, 15]) this.addStarter('road', x, 15, 0);
    this.addStarter('house', 10, 12, 0, 2);
    this.addStarter('house', 13, 12, 0, 2);
    this.addStarter('well', 10, 15, 0);
  }

  private createBuilding(type: BuildingType, gx: number, gz: number, rot: Rot, starter: boolean, residents: number): Building {
    const { w, d } = footprintFor(type, rot);
    const b: Building = {
      id: 'b' + this.state.nextId++,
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
    for (let x = gx; x < gx + w; x++) for (let z = gz; z < gz + d; z++) this.state.cells.set(cellKey(x, z), b.id);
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
    if (gx < 0 || gz < 0 || gx + w > GRID || gz + d > GRID) {
      return { ...base, ok: false, reason: 'Outside the buildable land.' };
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
    this.runHouses(dt);
    this.computeWorkforce();
    this.runOtherBuildings(dt);
    this.refreshGoals();
  }

  private refreshEnvironment(): void {
    const s = this.state;
    const roads = new Set<string>();
    const wells: Building[] = [];
    for (const b of s.buildings) {
      if (b.type === 'road') roads.add(cellKey(b.gx, b.gz));
      else if (b.type === 'well') wells.push(b);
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
        b.residentTimer += dt * (1 + s.growBonus);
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
    const tax = Math.max(1, Math.round(this.state.pop * TAX_PER_POP)) + pupils * SCHOOL_TAX_BONUS;
    b.active = true;
    b.tone = 'ok';
    b.recipe = '';
    b.status = 'Collecting taxes (+' + tax + ' coins every ' + TAX_CYCLE + 's)' + (pupils > 0 ? ' · ' + pupils + ' pupils at school' : '');
    b.progress += (dt * b.staff) / TAX_CYCLE;
    if (b.progress >= 1) {
      this.state.coins += tax;
      b.income += tax;
      b.cycles += 1;
      b.progress = 0;
    }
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
    };
  }
}

void FARMS;
