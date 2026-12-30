import * as THREE from 'three';
import { GRID, HALF_GRID } from '../sim/config';
import { PAL, mat, addBox, addCyl, addCone, addIco, addGable, rng } from './prims';
import { makeVillager, type VillagerRig } from './fx';

export const WALK_SURFACE_Y = 0.112;

interface Cell {
  x: number;
  z: number;
}

interface Walker {
  kind: 'villager' | 'cart';
  group: THREE.Group;
  rig: VillagerRig;
  wheels: THREE.Group[];
  cur: Cell;
  next: Cell;
  prev: Cell | null;
  t: number;
  speed: number;
  yaw: number;
  roll: number;
  wheelR: number;
  hasCart: boolean;
}

const key = (c: Cell) => c.x + ',' + c.z;
const center = (c: Cell): [number, number] => [c.x + 0.5 - HALF_GRID, c.z + 0.5 - HALF_GRID];
const DIRS: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function makeWheel(r: number, width: number): THREE.Group {
  const g = new THREE.Group();
  addCyl(g, r, r, width, mat(PAL.woodDark), 0, 0, 0, 12, 0, Math.PI / 2);
  addCyl(g, r * 0.35, r * 0.35, width + 0.03, mat(PAL.gold, { metalness: 0.3, roughness: 0.5 }), 0, 0, 0, 8, 0, Math.PI / 2, { cast: false });
  for (let i = 0; i < 2; i++) addBox(g, width + 0.02, 0.025, r * 1.7, mat(PAL.woodLight), 0, 0, 0, 0, { cast: false }).rotation.x = i * Math.PI * 0.5;
  return g;
}

export class TrafficSystem {
  readonly group = new THREE.Group();
  private roads = new Set<string>();
  private roadList: Cell[] = [];
  private walkers: Walker[] = [];
  private rnd = rng(90817);
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();

  constructor() {
    const tunics = [PAL.moss, '#8d5a7c', '#a2633c', '#456b8a', '#6f7c46', '#9a763d'];
    const hats = [PAL.woodDark, PAL.cream, '#5c4030', PAL.teal, PAL.thatchDark, '#6a4b36'];
    for (let i = 0; i < 6; i++) {
      const hasCart = i === 2 || i === 5;
      const group = new THREE.Group();
      const rig = makeVillager({ tunic: tunics[i], hat: hats[i], hood: i % 3 === 1, scale: hasCart ? 0.85 : 0.9 + (i % 2) * 0.05 });
      rig.group.position.set(0, 0, hasCart ? -0.28 : 0);
      group.add(rig.group);
      const wheels: THREE.Group[] = [];
      if (hasCart) {
        // handcart with crate and handle bars
        addBox(group, 0.36, 0.16, 0.48, mat(PAL.wood), 0, 0.3, 0.02);
        addBox(group, 0.39, 0.045, 0.52, mat(PAL.woodLight), 0, 0.395, 0.02);
        addBox(group, 0.34, 0.12, 0.03, mat(PAL.woodDark), 0, 0.32, 0.265, 0, { cast: false });
        addBox(group, 0.32, 0.13, 0.26, mat(PAL.woodLight), 0, 0.48, 0.0);
        addBox(group, 0.26, 0.035, 0.03, mat(PAL.woodDark), 0, 0.53, 0.132, 0, { cast: false });
        addIco(group, 0.075, mat(i === 2 ? PAL.wheat : PAL.red), -0.07, 0.58, 0.0, 1.1, 0.7, 1.2, 0, 0, { cast: false });
        addIco(group, 0.07, mat(i === 2 ? PAL.barleyHead : PAL.green), 0.07, 0.58, 0.0, 1.1, 0.7, 1.2, 0.6, 0, { cast: false });
        for (const sx of [-1, 1]) addBox(group, 0.03, 0.03, 0.36, mat(PAL.woodDark), sx * 0.14, 0.42, 0.36, 0, { cast: false });
        for (const sx of [-1, 1]) {
          const wg = makeWheel(0.115, 0.05);
          wg.position.set(sx * 0.235, 0.115, -0.05);
          group.add(wg);
          wheels.push(wg);
        }
        rig.armL.rotation.x = -1.15;
        rig.armR.rotation.x = -1.15;
      } else if (i % 2 === 1) {
        // shoulder basket
        addBox(group, 0.18, 0.16, 0.13, mat(PAL.thatch), 0, 0.42, -0.16, 0.2, { cast: false });
        addIco(group, 0.05, mat(PAL.green), 0.03, 0.52, -0.17, 1, 1, 1, 0, 0, { cast: false });
        addIco(group, 0.05, mat(PAL.red), -0.03, 0.52, -0.19, 1, 1, 1, 0, 0, { cast: false });
      }
      const cell = { x: 0, z: 0 };
      this.walkers.push({
        kind: hasCart ? 'cart' : 'villager', group, rig, wheels, cur: cell, next: cell, prev: null, t: 0,
        speed: hasCart ? 0.82 : 1.05 + (i % 3) * 0.07, yaw: 0, roll: 0, wheelR: 0.115, hasCart,
      });
      group.visible = false;
      this.group.add(group);
    }
  }

  private activeTarget(): number {
    if (this.roads.size === 0) return 0;
    return Math.min(this.walkers.length, Math.max(1, Math.floor(this.roads.size / 4)));
  }

  private neighbors(c: Cell): Cell[] {
    const out: Cell[] = [];
    for (const [dx, dz] of DIRS) {
      const n = { x: c.x + dx, z: c.z + dz };
      if (n.x >= 0 && n.z >= 0 && n.x < GRID && n.z < GRID && this.roads.has(key(n))) out.push(n);
    }
    return out;
  }

  private pickNext(w: Walker): Cell {
    const opts = this.neighbors(w.cur).filter((n) => !w.prev || n.x !== w.prev.x || n.z !== w.prev.z);
    const pool = opts.length > 0 ? opts : this.neighbors(w.cur);
    if (pool.length === 0) return { ...w.cur };
    return pool[Math.floor(this.rnd() * pool.length)];
  }

  private respawn(w: Walker): void {
    if (this.roadList.length === 0) return;
    const start = this.roadList[Math.floor(this.rnd() * this.roadList.length)];
    w.cur = { ...start };
    w.prev = null;
    w.next = this.pickNext(w);
    w.t = this.rnd() * 0.6;
  }

  /** Update the road network. Accepts road cells; walkers on removed roads respawn. */
  sync(roads: Cell[]): void {
    this.roadList = roads.map((c) => ({ x: c.x, z: c.z }));
    this.roads = new Set(this.roadList.map(key));
    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      if (this.roads.size === 0 || !this.roads.has(key(w.cur))) this.respawn(w);
    }
  }

  get activeWalkers(): number {
    return this.activeTarget();
  }

  update(dtSim: number, simTime: number): void {
    const n = this.activeTarget();
    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      const on = i < n && this.roads.size > 0;
      w.group.visible = on;
      if (!on) continue;
      if (!this.roads.has(key(w.cur))) this.respawn(w);
      if (!this.roads.has(key(w.next))) w.next = this.pickNext(w);
      if (w.next.x === w.cur.x && w.next.z === w.cur.z) {
        const nb = this.pickNext(w);
        w.next = nb;
      }
      const [ax, az] = center(w.cur);
      const [bx, bz] = center(w.next);
      const dist = Math.hypot(bx - ax, bz - az);
      if (dist > 1e-4) {
        w.t += (dtSim * w.speed) / dist;
        if (w.t >= 1) {
          w.prev = { ...w.cur };
          w.cur = { ...w.next };
          w.t = 0;
          w.next = this.pickNext(w);
        }
      }
      const [cx, cz] = center(w.cur);
      const [nx, nz] = center(w.next);
      const tt = Math.min(1, Math.max(0, w.t));
      const x = cx + (nx - cx) * tt;
      const z = cz + (nz - cz) * tt;
      const moving = dtSim > 0 && dist > 1e-4;
      if (nx !== cx || nz !== cz) w.yaw = Math.atan2(nx - cx, nz - cz);
      w.group.position.set(x, WALK_SURFACE_Y, z);
      w.group.rotation.y = w.yaw;

      // local motion phases use accumulated distance for walkers so speed scales cleanly
      if (moving) w.roll += (dtSim * w.speed) / w.wheelR;
      const ph = w.roll * 0.42 + i * 1.7;
      const swing = moving ? Math.sin(ph) * (w.hasCart ? 0.34 : 0.55) : 0;
      if (w.hasCart) {
        w.rig.legL.rotation.x = swing;
        w.rig.legR.rotation.x = -swing;
        w.rig.armL.rotation.x = -1.12 + Math.sin(ph) * 0.06;
        w.rig.armR.rotation.x = -1.12 - Math.sin(ph) * 0.06;
        w.rig.group.position.y = moving ? Math.abs(Math.sin(ph)) * 0.015 : 0;
        for (const wh of w.wheels) wh.rotation.x = -w.roll;
      } else {
        w.rig.legL.rotation.x = swing;
        w.rig.legR.rotation.x = -swing;
        w.rig.armL.rotation.x = -swing * 0.7;
        w.rig.armR.rotation.x = swing * 0.7;
        w.rig.group.position.y = moving ? Math.abs(Math.sin(ph)) * 0.02 : 0;
      }
      // gentle walking bob for cart body? the whole group is placed via y=WALK_SURFACE_Y, so add tiny z sway instead
      w.group.rotation.z = moving ? Math.sin(ph * 0.5) * (w.hasCart ? 0.018 : 0.006) : 0;
    }
  }

  /** Average horizontal position of the first active walker, for probes. */
  probe(): { x: number; z: number; visible: number } {
    let sx = 0;
    let sz = 0;
    let n = 0;
    for (const w of this.walkers) {
      if (!w.group.visible) continue;
      sx += w.group.position.x;
      sz += w.group.position.z;
      n++;
    }
    return { x: n ? sx / n : 0, z: n ? sz / n : 0, visible: n };
  }
}
