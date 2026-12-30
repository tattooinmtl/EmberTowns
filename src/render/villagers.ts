import * as THREE from 'three';
import { GRID, HALF_GRID } from '../sim/config';
import type { Building, BuildingType, CellRef, Villager, VillagerAge } from '../sim/types';
import { doorPointWorld } from './connectors';
import { makeVillager, type VillagerRig } from './fx';
import { PAL } from './prims';
import { PARK_SEAT_TOP, parkSeatsLocal, parkStandLocal } from './models/townlife';

/** World-space Y of a building model root (matches GameWorld.addView). */
const ROOT_Y = 0.02;
/** Top surface of the park lawn in park-local space (see createPark LAWN). */
const PARK_LAWN_LOCAL = 0.105;

const ADULT_TUNICS: string[] = [PAL.moss, PAL.blue, PAL.red, PAL.teal, PAL.purple, PAL.orange, PAL.green, PAL.bronze, '#8a6242', '#4f6b8a'];
const KID_TUNICS: string[] = ['#e4b648', '#d9813c', '#4f9d9a', '#b73b2f', '#7a5580', '#5e8c3f', '#3e638b'];
const ADULT_HATS: string[] = [PAL.woodDark, PAL.thatch, '#6b4a2f', '#7d7468', PAL.wood, PAL.roofDark];
const KID_HATS: string[] = [PAL.wood, '#a1764a', PAL.orange, PAL.teal, '#b73b2f'];
const SKINS: string[] = ['#e6b78f', '#d9a479', '#c98f63', '#f0c8a0', '#b07a54'];
const PANTS: string[] = ['#4b3b2d', '#5a4632', '#3f3a36', '#6b4a31', '#54483c'];

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function cellKey(x: number, z: number): string {
  return x + ',' + z;
}

type Phase = 'home' | 'walk' | 'inside' | 'seated' | 'play';

interface Waypoint {
  x: number;
  z: number;
  /** Road cell key for road waypoints, else null. */
  road: string | null;
  /** Building id for door waypoints, else null. */
  bId: string | null;
}

interface BuildingGeo {
  id: string;
  type: BuildingType;
  gx: number;
  gz: number;
  w: number;
  d: number;
  rot: number;
  cx: number;
  cz: number;
  link: CellRef | null;
  door: { x: number; z: number } | null;
}

interface Actor {
  id: string;
  age: VillagerAge;
  homeId: string;
  placeId: string | null;
  rig: VillagerRig;
  group: THREE.Group;
  scale: number;
  x: number;
  z: number;
  yaw: number;
  tYaw: number;
  phase: Phase;
  timer: number;
  path: Waypoint[];
  wi: number;
  dist: number;
  done: number;
  rem: number;
  off: number;
  speed: number;
  seed: number;
  atId: string | null;
  destId: string | null;
  seatKey: string | null;
  standKey: string | null;
}

export interface LifeProbe {
  count: number;
  visible: number;
  walking: number;
  seated: number;
  playing: number;
  inside: number;
  atHome: number;
  atPark: number;
  atSchool: number;
  atWork: number;
  seatsTotal: number;
  seatsTaken: number;
  sampleId: string;
  sampleX: number;
  sampleZ: number;
}

/**
 * Individual villagers with a small daily routine over the road + connector network:
 * adults walk from home to their workplace (or the park / a stroll when idle),
 * children walk to school (or the park), visitors sit on the park benches (2 seats per bench)
 * or stand along the pond, then everyone heads home again.
 */
export class VillagerSystem {
  readonly group = new THREE.Group();

  private sig = '';
  private readonly roads = new Set<string>();
  private readonly geo = new Map<string, BuildingGeo>();
  private parks: string[] = [];
  private readonly actors = new Map<string, Actor>();
  private readonly seatTaken = new Set<string>();
  private readonly standTaken = new Set<string>();
  private readonly seats = parkSeatsLocal();
  private readonly stands = parkStandLocal();

  sync(buildings: Building[], villagers: Villager[]): void {
    let sig = '';
    for (const b of buildings) {
      sig += b.id + ':' + b.type + ',' + b.gx + ',' + b.gz + ',' + b.rot + ',' + (b.roadLink ? b.roadLink.x + '.' + b.roadLink.z : '-') + ';';
    }
    sig += '|';
    for (const v of villagers) sig += v.id + ':' + v.homeId + ',' + (v.placeId ?? '') + ',' + v.age + ';';
    if (sig === this.sig) return;
    this.sig = sig;

    this.geo.clear();
    this.roads.clear();
    const parks: string[] = [];
    for (const b of buildings) {
      const cx = b.gx + b.w / 2 - HALF_GRID;
      const cz = b.gz + b.d / 2 - HALF_GRID;
      const link = b.roadLink ? { x: b.roadLink.x, z: b.roadLink.z } : null;
      const door = doorPointWorld(b);
      this.geo.set(b.id, { id: b.id, type: b.type, gx: b.gx, gz: b.gz, w: b.w, d: b.d, rot: b.rot, cx, cz, link, door });
      if (b.type === 'road' || b.type === 'paved_road') this.roads.add(cellKey(b.gx, b.gz));
      if (b.type === 'park' && link && door) parks.push(b.id);
    }
    this.parks = parks;

    const alive = new Set(villagers.map((v) => v.id));
    for (const [id, a] of [...this.actors]) {
      if (!alive.has(id)) {
        this.release(a);
        this.group.remove(a.group);
        this.actors.delete(id);
      }
    }

    for (const v of villagers) {
      let a = this.actors.get(v.id);
      if (!a) {
        a = this.createActor(v);
        this.actors.set(v.id, a);
        this.group.add(a.group);
        this.snapHome(a);
        continue;
      }
      const changed = a.placeId !== v.placeId || a.homeId !== v.homeId;
      a.placeId = v.placeId;
      a.homeId = v.homeId;
      const home = this.geo.get(v.homeId);
      if (!home || !home.door) {
        this.release(a);
        a.phase = 'home';
        a.atId = null;
        a.group.visible = false;
        continue;
      }
      if (changed || !this.pathValid(a)) this.snapHome(a);
    }
  }

  private createActor(v: Villager): Actor {
    const h1 = hashStr(v.id + '|' + v.name);
    const h2 = hashStr(v.name + '#' + v.id);
    const seed = (h1 % 1000) / 1000;
    const child = v.age === 'child';
    const tunic = child ? KID_TUNICS[h2 % KID_TUNICS.length] : ADULT_TUNICS[(h2 >>> 3) % ADULT_TUNICS.length];
    const hat = child ? KID_HATS[(h2 >>> 5) % KID_HATS.length] : ADULT_HATS[(h2 >>> 5) % ADULT_HATS.length];
    const skin = SKINS[(h2 >>> 7) % SKINS.length];
    const pants = PANTS[(h2 >>> 9) % PANTS.length];
    const apron = !child && (h2 >>> 11) % 5 < 2 ? ((h2 >>> 13) % 2 === 0 ? PAL.cream : PAL.plasterWarm) : undefined;
    const hood = !child && (h2 >>> 15) % 7 === 0;
    const scale = child ? 0.64 + ((h2 >>> 17) % 7) / 100 : 0.93 + ((h2 >>> 17) % 11) / 100;
    const rig = makeVillager({ tunic, hat, skin, pants, apron, hood, scale });
    const group = new THREE.Group();
    group.add(rig.group);
    group.visible = false;
    return {
      id: v.id,
      age: v.age,
      homeId: v.homeId,
      placeId: v.placeId,
      rig,
      group,
      scale,
      x: 0,
      z: 0,
      yaw: 0,
      tYaw: 0,
      phase: 'home',
      timer: 0,
      path: [],
      wi: 0,
      dist: seed * 10,
      done: 0,
      rem: 0,
      off: (seed - 0.5) * 0.34,
      speed: child ? 1.05 + seed * 0.16 : 1.24 + seed * 0.22,
      seed,
      atId: null,
      destId: null,
      seatKey: null,
      standKey: null,
    };
  }

  // ------------------------------------------------------------ validation

  private release(a: Actor): void {
    if (a.seatKey) {
      this.seatTaken.delete(a.seatKey);
      a.seatKey = null;
    }
    if (a.standKey) {
      this.standTaken.delete(a.standKey);
      a.standKey = null;
    }
  }

  private pathValid(a: Actor): boolean {
    if (a.phase === 'home') return true;
    if (a.phase === 'walk') {
      for (let i = a.wi; i < a.path.length; i++) {
        const wp = a.path[i];
        if (wp.road && !this.roads.has(wp.road)) return false;
        if (wp.bId) {
          const g = this.geo.get(wp.bId);
          if (!g || !g.door) return false;
        }
      }
      return true;
    }
    const g = a.atId ? this.geo.get(a.atId) : null;
    return !!g && !!g.door;
  }

  private snapHome(a: Actor): void {
    this.release(a);
    const home = this.geo.get(a.homeId);
    a.phase = 'home';
    a.atId = a.homeId;
    a.destId = null;
    a.path = [];
    a.wi = 0;
    a.done = 0;
    a.rem = 0;
    if (home) {
      if (home.door) {
        a.x = home.door.x;
        a.z = home.door.z;
      } else {
        a.x = home.cx;
        a.z = home.cz;
      }
      a.yaw = (home.rot * Math.PI) / 2;
    }
    a.rig.group.position.y = 0;
    a.group.visible = false;
    a.timer = 1.4 + a.seed * 4.5;
  }

  // ------------------------------------------------------------ routing

  private roadPath(from: CellRef, to: CellRef): CellRef[] | null {
    const start = cellKey(from.x, from.z);
    const goal = cellKey(to.x, to.z);
    if (!this.roads.has(start) || !this.roads.has(goal)) return null;
    if (start === goal) return [{ x: from.x, z: from.z }];
    const prev = new Map<string, string>();
    prev.set(start, '');
    const queue: number[] = [from.x, from.z];
    let head = 0;
    let found = false;
    while (head < queue.length && !found) {
      const x = queue[head++];
      const z = queue[head++];
      const ck = cellKey(x, z);
      const nbrs: Array<[number, number]> = [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]];
      for (const [nx, nz] of nbrs) {
        if (nx < 0 || nz < 0 || nx >= GRID || nz >= GRID) continue;
        const nk = cellKey(nx, nz);
        if (prev.has(nk) || !this.roads.has(nk)) continue;
        prev.set(nk, ck);
        if (nk === goal) {
          found = true;
          break;
        }
        queue.push(nx, nz);
      }
    }
    if (!prev.has(goal)) return null;
    const out: CellRef[] = [];
    let cur = goal;
    while (cur) {
      const parts = cur.split(',');
      out.push({ x: Number(parts[0]), z: Number(parts[1]) });
      cur = prev.get(cur) ?? '';
    }
    out.reverse();
    return out;
  }

  private roadCenter(c: CellRef): { x: number; z: number } {
    return { x: c.x + 0.5 - HALF_GRID, z: c.z + 0.5 - HALF_GRID };
  }

  private startWalk(a: Actor, fromId: string, toId: string): boolean {
    if (fromId === toId) return false;
    const from = this.geo.get(fromId);
    const to = this.geo.get(toId);
    if (!from || !to || !from.door || !to.door) return false;
    const path: Waypoint[] = [{ x: from.door.x, z: from.door.z, road: null, bId: from.id }];
    if (from.link && to.link) {
      const cells = this.roadPath(from.link, to.link);
      if (cells) {
        for (const c of cells) {
          const p = this.roadCenter(c);
          path.push({ x: p.x, z: p.z, road: cellKey(c.x, c.z), bId: null });
        }
      }
    }
    path.push({ x: to.door.x, z: to.door.z, road: null, bId: to.id });
    this.release(a);
    this.beginPath(a, path, fromId, toId);
    return true;
  }

  private beginPath(a: Actor, path: Waypoint[], fromId: string, toId: string): void {
    a.path = path;
    a.wi = 1;
    a.x = path[0].x;
    a.z = path[0].z;
    let rem = 0;
    for (let i = 1; i < path.length; i++) rem += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    a.rem = rem;
    a.done = 0;
    a.atId = fromId;
    a.destId = toId;
    a.phase = 'walk';
    const n = path[1];
    a.yaw = Math.atan2(n.x - a.x, n.z - a.z);
    a.tYaw = a.yaw;
    a.group.visible = true;
  }

  private pickPark(a: Actor): string | null {
    if (this.parks.length === 0) return null;
    const i = Math.floor(a.seed * 997) % this.parks.length;
    return this.parks[i];
  }

  // ------------------------------------------------------------ routine

  private departFromHome(a: Actor): void {
    const home = this.geo.get(a.homeId);
    if (!home || !home.door) {
      a.timer = 3;
      return;
    }
    const place = a.placeId ? this.geo.get(a.placeId) : null;
    if (place && place.door && this.startWalk(a, a.homeId, place.id)) return;
    const park = this.pickPark(a);
    if (park && this.startWalk(a, a.homeId, park)) return;
    if (this.startStroll(a)) return;
    a.timer = 2.5 + a.seed * 3;
  }

  /** Idle villagers (no job, no school, no park yet) walk out along the road and back. */
  private startStroll(a: Actor): boolean {
    const home = this.geo.get(a.homeId);
    if (!home || !home.door || !home.link) return false;
    const startKey = cellKey(home.link.x, home.link.z);
    if (!this.roads.has(startKey)) return false;
    const dist = new Map<string, number>();
    dist.set(startKey, 0);
    const queue: number[] = [home.link.x, home.link.z];
    let head = 0;
    const far: CellRef[] = [];
    while (head < queue.length) {
      const x = queue[head++];
      const z = queue[head++];
      const ck = cellKey(x, z);
      const d = dist.get(ck) ?? 0;
      if (d >= 3) far.push({ x, z });
      if (d >= 8) continue;
      const nbrs: Array<[number, number]> = [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]];
      for (const [nx, nz] of nbrs) {
        if (nx < 0 || nz < 0 || nx >= GRID || nz >= GRID) continue;
        const nk = cellKey(nx, nz);
        if (dist.has(nk) || !this.roads.has(nk)) continue;
        dist.set(nk, d + 1);
        queue.push(nx, nz);
      }
    }
    if (far.length === 0) return false;
    const target = far[Math.floor(a.seed * 9973) % far.length];
    const out = this.roadPath(home.link, target);
    if (!out || out.length < 2) return false;
    const cells = [...out, ...[...out].reverse().slice(1)];
    const path: Waypoint[] = [{ x: home.door.x, z: home.door.z, road: null, bId: home.id }];
    for (const c of cells) {
      const p = this.roadCenter(c);
      path.push({ x: p.x, z: p.z, road: cellKey(c.x, c.z), bId: null });
    }
    path.push({ x: home.door.x, z: home.door.z, road: null, bId: home.id });
    this.release(a);
    this.beginPath(a, path, a.homeId, a.homeId);
    return true;
  }

  private leave(a: Actor): void {
    const curId = a.atId;
    const cur = curId ? this.geo.get(curId) : null;
    this.release(a);
    if (!curId || !cur) {
      this.snapHome(a);
      return;
    }
    const park = this.pickPark(a);
    const wantsPark = !!park && park !== curId && (cur.type === 'school' || a.age === 'child' || a.seed > 0.45);
    if (wantsPark && park && this.startWalk(a, curId, park)) return;
    if (this.startWalk(a, curId, a.homeId)) return;
    this.snapHome(a);
  }

  private parkPoint(park: BuildingGeo, lx: number, lz: number): { x: number; z: number } {
    const th = (park.rot * Math.PI) / 2;
    const cos = Math.cos(th);
    const sin = Math.sin(th);
    return { x: park.cx + lx * cos + lz * sin, z: park.cz - lx * sin + lz * cos };
  }

  private arrive(a: Actor): void {
    const destId = a.destId;
    const dest = destId ? this.geo.get(destId) : null;
    if (!dest || !dest.door || !destId) {
      this.snapHome(a);
      return;
    }
    if (dest.type === 'house') {
      this.snapHome(a);
      return;
    }
    this.release(a);
    a.atId = destId;
    if (dest.type === 'park') {
      const th = (dest.rot * Math.PI) / 2;
      for (let i = 0; i < this.seats.length; i++) {
        const key = destId + ':' + i;
        if (this.seatTaken.has(key)) continue;
        this.seatTaken.add(key);
        a.seatKey = key;
        a.phase = 'seated';
        a.timer = 9 + a.seed * 7 + (a.age === 'child' ? 0 : 2);
        const s = this.seats[i];
        const p = this.parkPoint(dest, s.x, s.z);
        a.x = p.x;
        a.z = p.z;
        a.yaw = s.yaw + th;
        a.tYaw = a.yaw;
        return;
      }
      for (let i = 0; i < this.stands.length; i++) {
        const key = destId + ':s' + i;
        if (this.standTaken.has(key)) continue;
        this.standTaken.add(key);
        a.standKey = key;
        a.phase = 'play';
        a.timer = 5.5 + a.seed * 4.5;
        const s = this.stands[i];
        const p = this.parkPoint(dest, s.x, s.z);
        a.x = p.x;
        a.z = p.z;
        a.yaw = s.yaw + th;
        a.tYaw = a.yaw;
        return;
      }
      // park is full: head straight home
      if (this.startWalk(a, destId, a.homeId)) return;
      this.snapHome(a);
      return;
    }
    // reached work or school: go inside for a while
    a.phase = 'inside';
    a.group.visible = false;
    a.timer = dest.type === 'school' ? 9 + a.seed * 7 : 12 + a.seed * 9;
  }

  // ------------------------------------------------------------ update

  update(dt: number, simTime: number): void {
    for (const a of this.actors.values()) {
      if (dt > 0) {
        if (a.phase === 'home') {
          a.timer -= dt;
          if (a.timer <= 0) this.departFromHome(a);
        } else if (a.phase === 'walk') {
          this.advanceWalk(a, dt);
        } else {
          a.timer -= dt;
          if (a.timer <= 0) this.leave(a);
        }
      }
      if (a.group.visible) this.applyPose(a, simTime);
    }
  }

  private advanceWalk(a: Actor, dt: number): void {
    let step = a.speed * dt;
    while (step > 0 && a.wi < a.path.length) {
      const wp = a.path[a.wi];
      const dx = wp.x - a.x;
      const dz = wp.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d <= step) {
        a.x = wp.x;
        a.z = wp.z;
        a.dist += d;
        a.done += d;
        a.rem = Math.max(0, a.rem - d);
        step -= d;
        a.wi++;
        if (a.wi >= a.path.length) break;
        const nx = a.path[a.wi];
        const tdx = nx.x - a.x;
        const tdz = nx.z - a.z;
        if (tdx * tdx + tdz * tdz > 1e-8) a.tYaw = Math.atan2(tdx, tdz);
      } else {
        if (d > 1e-6) {
          a.x += (dx / d) * step;
          a.z += (dz / d) * step;
          a.tYaw = Math.atan2(dx, dz);
        }
        a.dist += step;
        a.done += step;
        a.rem = Math.max(0, a.rem - step);
        step = 0;
      }
    }
    let diff = a.tYaw - a.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    a.yaw += diff * Math.min(1, dt * 12);
    if (a.wi >= a.path.length) this.arrive(a);
  }

  private applyPose(a: Actor, t: number): void {
    const rig = a.rig;
    const g = rig.group;
    const s = a.seed;
    if (a.phase === 'walk') {
      const fade = Math.max(0, Math.min(1, a.done / 0.5, a.rem / 0.5));
      const off = a.off * fade;
      const x = a.x + Math.cos(a.yaw) * off;
      const z = a.z - Math.sin(a.yaw) * off;
      const gx = Math.floor(x + HALF_GRID);
      const gz = Math.floor(z + HALF_GRID);
      const onRoad = this.roads.has(cellKey(gx, gz));
      a.group.position.set(x, onRoad ? 0.106 : 0.06, z);
      a.group.rotation.y = a.yaw;
      const ph = a.dist * 4.4 + s * 12;
      const sw = Math.sin(ph) * 0.62;
      rig.legL.rotation.x = sw;
      rig.legR.rotation.x = -sw;
      rig.armL.rotation.x = -sw * 0.7;
      rig.armR.rotation.x = sw * 0.7;
      rig.body.rotation.y = 0;
      g.position.y = Math.abs(Math.sin(ph)) * 0.026;
    } else if (a.phase === 'seated') {
      a.group.position.set(a.x, ROOT_Y + PARK_SEAT_TOP - 0.15 * a.scale, a.z);
      a.group.rotation.y = a.yaw;
      rig.legL.rotation.x = -1.36 + Math.sin(t * 1.4 + s * 9) * 0.06;
      rig.legR.rotation.x = -1.36 - Math.sin(t * 1.1 + s * 7) * 0.06;
      rig.armL.rotation.x = -0.5;
      rig.armR.rotation.x = -0.5;
      rig.body.rotation.y = Math.sin(t * 0.8 + s * 11) * 0.14;
      g.position.y = 0;
    } else {
      // standing / playing by the pond
      a.group.position.set(a.x, ROOT_Y + PARK_LAWN_LOCAL, a.z);
      a.group.rotation.y = a.yaw;
      if (a.age === 'child') {
        const ph = t * 3.6 + s * 8;
        const hop = Math.abs(Math.sin(ph));
        g.position.y = hop * 0.085;
        rig.legL.rotation.x = -hop * 0.5;
        rig.legR.rotation.x = hop * 0.35;
        rig.armL.rotation.x = -2.3 + Math.sin(ph) * 0.35;
        rig.armR.rotation.x = -2.3 - Math.sin(ph) * 0.35;
        rig.body.rotation.y = Math.sin(t * 1.5 + s * 6) * 0.45;
      } else {
        g.position.y = 0;
        rig.legL.rotation.x = 0;
        rig.legR.rotation.x = 0;
        rig.armL.rotation.x = -0.15 + Math.sin(t * 1.2 + s * 6) * 0.08;
        rig.armR.rotation.x = -0.15 - Math.sin(t * 1.2 + s * 6) * 0.08;
        rig.body.rotation.y = Math.sin(t * 0.65 + s * 6) * 0.3;
      }
    }
  }

  probe(): LifeProbe {
    const res: LifeProbe = {
      count: this.actors.size,
      visible: 0,
      walking: 0,
      seated: 0,
      playing: 0,
      inside: 0,
      atHome: 0,
      atPark: 0,
      atSchool: 0,
      atWork: 0,
      seatsTotal: this.parks.length * this.seats.length,
      seatsTaken: this.seatTaken.size,
      sampleId: '',
      sampleX: 0,
      sampleZ: 0,
    };
    for (const a of this.actors.values()) {
      if (a.phase === 'home') {
        res.atHome++;
      } else if (a.phase === 'walk') {
        res.walking++;
      } else if (a.phase === 'inside') {
        res.inside++;
        const g = a.atId ? this.geo.get(a.atId) : null;
        if (g?.type === 'school') res.atSchool++;
        else res.atWork++;
      } else {
        res.atPark++;
        if (a.phase === 'seated') res.seated++;
        else res.playing++;
      }
      if (a.group.visible) {
        res.visible++;
        if (!res.sampleId) {
          res.sampleId = a.id;
          res.sampleX = a.group.position.x;
          res.sampleZ = a.group.position.z;
        }
      }
    }
    res.seatsTaken = this.seatTaken.size;
    return res;
  }
}
