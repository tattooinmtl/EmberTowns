import { describe, expect, it } from 'vitest';
import { TownEngine, centerOfBuilding } from '../src/sim/engine';
import {
  BUILDING_DEFS, BUILD_ORDER, CAMP_RADIUS, CATEGORIES, GRID, HALF_GRID, MANOR_RADIUS, MAP_SIZES, MAP_SIZE_ORDER,
  NODE_DEFS, NODE_ORDER, NODE_RESPAWN_CAP_MULT, NODE_RESPAWN_SECONDS, NODE_SCATTER, PARCEL_DEFS, START_COINS, ZONE_ORDER,
} from '../src/sim/config';
import type { BuildingType, NodeType, ResourceNode, Rot, ZoneType } from '../src/sim/types';
import { mapSizeOfGrid } from '../src/save';

function place(engine: TownEngine, type: BuildingType, gx: number, gz: number, rot: Rot = 0) {
  const r = engine.place(type, gx, gz, rot);
  expect(r.ok, type + ' at ' + gx + ',' + gz + ': ' + r.reason).toBe(true);
  return r.building!;
}

function grant(engine: TownEngine, coins: number): void {
  (engine as unknown as { state: { coins: number } }).state.coins += coins;
}

function roadAdjacent(e: TownEngine, gx: number, gz: number, w: number, d: number): boolean {
  for (const b of e.buildings) {
    if (b.type !== 'road' && b.type !== 'paved_road') continue;
    const touchX = (b.gx === gx - 1 || b.gx === gx + w) && b.gz >= gz && b.gz < gz + d;
    const touchZ = (b.gz === gz - 1 || b.gz === gz + d) && b.gx >= gx && b.gx < gx + w;
    if (touchX || touchZ) return true;
  }
  return false;
}

const ROAD_SPOTS = (gx: number, gz: number): Array<[number, number]> => [
  [gx, gz - 1], [gx + 1, gz - 1], [gx - 1, gz], [gx + 2, gz], [gx, gz + 2], [gx + 1, gz + 2],
];

/** Camps only work beside a road: add a road tile next to the footprint when none touches it yet. */
function ensureRoad(e: TownEngine, gx: number, gz: number): void {
  if (roadAdjacent(e, gx, gz, 2, 2)) return;
  for (const [x, z] of ROAD_SPOTS(gx, gz)) {
    if (e.canPlace('road', x, z, 0).ok) {
      place(e, 'road', x, z);
      return;
    }
  }
  throw new Error('no road spot beside the camp at ' + gx + ',' + gz);
}

function placeCamp(e: TownEngine, type: BuildingType, gx: number, gz: number) {
  ensureRoad(e, gx, gz);
  return place(e, type, gx, gz);
}

function findCampSpot(e: TownEngine, campType: BuildingType, nodeType: NodeType, nodeId?: string) {
  for (let gz = 0; gz < GRID - 1; gz++) {
    for (let gx = 0; gx < GRID - 1; gx++) {
      if (!e.canPlace(campType, gx, gz, 0).ok) continue;
      if (!roadAdjacent(e, gx, gz, 2, 2) && !ROAD_SPOTS(gx, gz).some(([x, z]) => e.canPlace('road', x, z, 0).ok)) continue;
      const node = e.nodes.find((n) => n.type === nodeType
        && n.gx >= gx && n.gx < gx + 2 && n.gz >= gz && n.gz < gz + 2
        && (!nodeId || n.id === nodeId));
      if (node) return { gx, gz, node };
    }
  }
  return null;
}

/** Reach the private engine internals needed to stage deterministic node layouts. */
function engineState(e: TownEngine) {
  return (e as unknown as {
    state: { nodes: ResourceNode[] };
    addNode(t: NodeType, gx: number, gz: number): ResourceNode;
  });
}

/** A free cell near the camp footprint (not under the camp and not on another node). */
function freeNear(e: TownEngine, gx: number, gz: number, maxDist: number): { x: number; z: number } {
  const c = centerOfBuilding({ gx, gz, w: 2, d: 2 });
  for (let z = gz - maxDist; z <= gz + 1 + maxDist; z++) {
    for (let x = gx - maxDist; x <= gx + 1 + maxDist; x++) {
      if (x >= gx && x <= gx + 1 && z >= gz && z <= gz + 1) continue;
      if (x < 0 || z < 0 || x >= GRID || z >= GRID) continue;
      if (e.getBuildingAt(x, z)) continue;
      if (e.nodes.some((n) => n.gx === x && n.gz === z)) continue;
      const d = Math.hypot(x + 0.5 - HALF_GRID - c.x, z + 0.5 - HALF_GRID - c.z);
      if (d <= maxDist) return { x, z };
    }
  }
  throw new Error('no free cell near camp');
}

describe('resource nodes and zones', () => {
  it('scatters deterministic nodes on free land and clears them when built over', () => {
    const a = new TownEngine();
    const b = new TownEngine();
    expect(a.nodes.length).toBe(Object.values(TownEngine.scatterCounts(GRID)).reduce((x, y) => x + y, 0));
    const sig = (e: TownEngine) => e.nodes.map((n) => n.type + '@' + n.gx + ',' + n.gz).join('|');
    expect(sig(a)).toBe(sig(b));
    for (const t of Object.keys(NODE_SCATTER) as NodeType[]) {
      expect(a.nodes.filter((n) => n.type === t)).toHaveLength(NODE_SCATTER[t]);
      for (const n of a.nodes) {
        expect(n.amount).toBe(NODE_DEFS[n.type].amount);
        expect(n.max).toBe(n.amount);
      }
    }
    // every node sits on a unique cell and none under a starter building
    expect(new Set(a.nodes.map((n) => n.gx + ',' + n.gz)).size).toBe(a.nodes.length);
    for (const n of a.nodes) expect(a.getBuildingAt(n.gx, n.gz)).toBeUndefined();

    const snap0 = a.getSnapshot();
    expect(snap0.nodes.length).toBe(a.nodes.length);
    expect(snap0.parcels).toEqual({ north: false, east: false, south: false, west: false });
    expect(snap0.manor).toEqual({ radius: MANOR_RADIUS, houses: 0, houseIds: [] });
    expect(Object.values(snap0.zoneCounts).every((v) => v === 0)).toBe(true);

    // building over a node clears it
    const target = a.nodes[0];
    const r = a.place('road', target.gx, target.gz, 0);
    expect(r.ok, r.reason).toBe(true);
    expect(a.nodes.some((n) => n.id === target.id)).toBe(false);
    expect(a.getSnapshot().nodes.length).toBe(snap0.nodes.length - 1);
  });

  it('paints, overwrites and clears zones and rejects occupied or locked cells', () => {
    const e = new TownEngine();
    let r = e.paintZone('residential', 2, 2);
    expect(r).toMatchObject({ ok: true, changed: true });
    expect(e.zoneAt(2, 2)).toBe('residential');
    r = e.paintZone('residential', 2, 2);
    expect(r).toMatchObject({ ok: true, changed: false });
    r = e.paintZone('woodcutting', 2, 2);
    expect(r).toMatchObject({ ok: true, changed: true });
    expect(e.zoneAt(2, 2)).toBe('woodcutting');
    expect(e.paintZone('foraging', 3, 2).changed).toBe(true);
    expect(e.getSnapshot().zoneCounts).toMatchObject({ residential: 0, woodcutting: 1, foraging: 1 });
    expect(e.getSnapshot().zones).toHaveLength(2);

    // occupied starter road cell cannot be painted
    r = e.paintZone('patrol', 12, 11);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('occupied');
    expect(e.zoneAt(12, 11)).toBeUndefined();
    // rim parcel cells stay locked until surveyed
    r = e.paintZone('patrol', 5, -1);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('territory');
    r = e.paintZone('patrol', 40, 5);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('buildable land');

    // clear zone
    expect(e.paintZone('none', 2, 2)).toMatchObject({ ok: true, changed: true });
    expect(e.zoneAt(2, 2)).toBeUndefined();
    expect(e.paintZone('none', 2, 2)).toMatchObject({ ok: true, changed: false });
    expect(e.getSnapshot().zoneCounts.woodcutting).toBe(0);
  });
});

describe('residential zones raise houses automatically', () => {
  it('places a zoned house on a road-side, well-covered 2x2 spot for 80 coins after 2.5s', () => {
    const e = new TownEngine();
    // (13..14, 16..17) is free, touches the starter roads at (13,15)/(14,15) and is within 6 tiles of the starter well
    for (const [x, z] of [[13, 16], [14, 16], [13, 17], [14, 17]] as Array<[number, number]>) {
      expect(e.paintZone('residential', x, z).ok).toBe(true);
    }
    e.advance(2.2);
    expect(e.buildings.filter((b) => b.type === 'house')).toHaveLength(2);
    const coinsBefore = e.getSnapshot().coins;
    e.advance(0.5);
    const houses = e.buildings.filter((b) => b.type === 'house');
    expect(houses).toHaveLength(3);
    const raised = houses[houses.length - 1];
    expect(raised.zoned).toBe(true);
    expect(raised.gx).toBe(13);
    expect(raised.gz).toBe(16);
    expect(raised.roadOk).toBe(true);
    expect(raised.waterOk).toBe(true);
    expect(e.getSnapshot().coins).toBe(coinsBefore - BUILDING_DEFS.house.cost);
    // the painted zone stays under the house so a demolished house is rebuilt
    expect(e.zoneAt(13, 16)).toBe('residential');

    // no second free 2x2 spot: nothing more is built
    e.advance(3);
    expect(e.buildings.filter((b) => b.type === 'house')).toHaveLength(3);

    // a new block waits until it is affordable
    for (const [x, z] of [[15, 16], [16, 16], [15, 17], [16, 17]] as Array<[number, number]>) {
      expect(e.paintZone('residential', x, z).ok).toBe(true);
    }
    const st = (e as unknown as { state: { coins: number } }).state;
    const saved = st.coins;
    st.coins = 10;
    e.advance(3);
    expect(e.buildings.filter((b) => b.type === 'house')).toHaveLength(3);
    st.coins = saved;
    e.advance(0.2);
    expect(e.buildings.filter((b) => b.type === 'house')).toHaveLength(4);
    const second = e.buildings.filter((b) => b.type === 'house')[3];
    expect([second.gx, second.gz]).toEqual([15, 16]);
    expect(second.zoned).toBe(true);

    // demolish the first zoned house: the zone raises a replacement
    const r = e.remove(raised.id);
    expect(r.ok).toBe(true);
    e.advance(3);
    const after = e.buildings.filter((b) => b.type === 'house');
    expect(after).toHaveLength(4);
    expect(after.some((h) => h.zoned && h.gx === 13 && h.gz === 16 && h.id !== raised.id)).toBe(true);

    // clearing the zone stops automatic building
    for (const [x, z] of [[15, 16], [16, 16], [15, 17], [16, 17]] as Array<[number, number]>) e.paintZone('none', x, z);
    const secondNow = after.find((h) => h.zoned && h.gx === 15 && h.gz === 16)!;
    expect(secondNow).toBeTruthy();
    expect(e.remove(secondNow.id).ok).toBe(true);
    e.advance(3);
    expect(e.buildings.filter((b) => b.type === 'house')).toHaveLength(3);
  });

  it('does not place houses in residential zones without a road or well coverage', () => {
    const e = new TownEngine();
    // free 2x2 far from roads and wells
    for (const [x, z] of [[24, 2], [25, 2], [24, 3], [25, 3]] as Array<[number, number]>) {
      e.paintZone('residential', x, z);
    }
    e.advance(6);
    expect(e.buildings.filter((b) => b.type === 'house')).toHaveLength(2);
    expect(e.getSnapshot().coins).toBe(START_COINS);
    // road side but still no well coverage
    for (const [x, z] of [[22, 21], [23, 21], [22, 22], [23, 22]] as Array<[number, number]>) {
      e.paintZone('residential', x, z);
    }
    place(e, 'road', 23, 20);
    e.advance(6);
    expect(e.buildings.filter((b) => b.type === 'house')).toHaveLength(2);
  });
});

describe('paved roads', () => {
  it('counts as a road for connections and marks the link as paved', () => {
    const e = new TownEngine();
    const house = place(e, 'house', 2, 21);
    e.advance(0.1);
    expect(house.roadOk).toBe(false);
    place(e, 'paved_road', 4, 21);
    e.advance(0.1);
    expect(house.roadOk).toBe(true);
    expect(house.roadLink).toEqual({ x: 4, z: 21 });
    expect(house.pavedRoad).toBe(true);
    const paved = e.getBuildingAt(4, 21)!;
    expect(paved.status).toBe('Paved stone road');

    const house2 = place(e, 'house', 2, 24);
    place(e, 'road', 4, 24);
    e.advance(0.1);
    expect(house2.roadOk).toBe(true);
    expect(house2.pavedRoad).toBe(false);
  });

  it('houses linked to a paved road grow 10% faster than houses on dirt roads', () => {
    const pavedEng = new TownEngine();
    const dirtEng = new TownEngine();
    for (const eng of [pavedEng, dirtEng]) {
      const starterRoad = eng.getBuildingAt(12, 13);
      expect(starterRoad).toBeTruthy();
      expect(eng.remove(starterRoad!.id).ok).toBe(true);
    }
    place(pavedEng, 'paved_road', 12, 13);
    place(dirtEng, 'road', 12, 13);
    pavedEng.advance(0.2);
    dirtEng.advance(0.2);
    const housesP = pavedEng.buildings.filter((b) => b.type === 'house');
    expect(housesP.every((h) => h.pavedRoad)).toBe(true);
    expect(dirtEng.buildings.filter((b) => b.type === 'house').every((h) => !h.pavedRoad)).toBe(true);
    // 8.2s is below the 9s growth step, but x1.10 pushes it past 9
    pavedEng.advance(8.0);
    dirtEng.advance(8.0);
    expect(pavedEng.getSnapshot().pop).toBe(6);
    expect(dirtEng.getSnapshot().pop).toBe(4);
  });
});

describe('extraction camps and resource nodes', () => {
  it('requires a camp to cover a matching node and binds it to that node only', () => {
    const e = new TownEngine();
    grant(e, 2000);
    let rejected: string | null = null;
    for (let gz = 0; gz < GRID - 1 && !rejected; gz++) {
      for (let gx = 0; gx < GRID - 1 && !rejected; gx++) {
        const cells = [[gx, gz], [gx + 1, gz], [gx, gz + 1], [gx + 1, gz + 1]];
        if (cells.some(([x, z]) => e.getBuildingAt(x, z))) continue;
        const hasForest = e.nodes.some((n) => n.type === 'forest' && n.gx >= gx && n.gx < gx + 2 && n.gz >= gz && n.gz < gz + 2);
        if (hasForest) continue;
        const r = e.canPlace('lumber_camp', gx, gz, 0);
        if (!r.ok && (r.reason ?? '').indexOf('Must be placed on forest') >= 0) rejected = r.reason!;
      }
    }
    expect(rejected, 'a camp on bare ground without a forest node').toBeTruthy();

    const spot = findCampSpot(e, 'lumber_camp', 'forest');
    expect(spot, 'a free 2x2 block covering a forest node').toBeTruthy();
    const camp = placeCamp(e, 'lumber_camp', spot!.gx, spot!.gz);
    expect(camp.nodeId).toBe(spot!.node.id);
    // the bound forest stays in the world: the renderer draws it in the camp's corner
    expect(e.nodes.some((n) => n.id === spot!.node.id)).toBe(true);
    e.advance(0.2);
    expect(camp.status).toContain('Felling forest at (' + spot!.node.gx + ', ' + spot!.node.gz + ')');
    expect(camp.recipe).toBe('wood');
    const wood0 = e.getSnapshot().resources.wood;
    const amt0 = spot!.node.amount;
    e.advance(5.1);
    expect(e.getSnapshot().resources.wood).toBe(wood0 + NODE_DEFS.forest.yield);
    expect(spot!.node.amount).toBe(amt0 - NODE_DEFS.forest.yield);
    expect(camp.cycles).toBeGreaterThanOrEqual(1);
  });

  it('lumber camp loses its tree when the forest is depleted, waits, then re-binds to a nearby forest', () => {
    const e = new TownEngine();
    grant(e, 2000);
    const spot = findCampSpot(e, 'lumber_camp', 'forest');
    expect(spot).toBeTruthy();
    const st = engineState(e);
    // keep only this forest so the camp has nothing to re-bind to at first
    st.state.nodes = st.state.nodes.filter((n) => n.type !== 'forest' || n.id === spot!.node.id);
    const camp = placeCamp(e, 'lumber_camp', spot!.gx, spot!.gz);
    let guard = 0;
    while (e.nodes.some((n) => n.id === spot!.node.id) && guard++ < 3000) e.advance(0.1);
    expect(e.nodes.some((n) => n.id === spot!.node.id)).toBe(false);
    expect(camp.nodeId).toBeNull();
    e.advance(0.2);
    expect(camp.status).toContain('Waiting for forest within ' + CAMP_RADIUS + ' tiles');
    expect(camp.recipe).toBe('');
    // a new forest appears within reach: the idle camp binds to it and fells it
    const cell = freeNear(e, spot!.gx, spot!.gz, 4);
    const fresh = st.addNode('forest', cell.x, cell.z);
    e.advance(0.2);
    expect(camp.nodeId).toBe(fresh.id);
    expect(camp.status).toContain('Felling forest at (' + cell.x + ', ' + cell.z + ')');
  });

  it('stonecutter camp quarries its bound stone node and goes bare when the outcrop is spent', () => {
    const e = new TownEngine();
    grant(e, 2000);
    const spot = findCampSpot(e, 'stonecutter_camp', 'stone');
    expect(spot).toBeTruthy();
    const st = engineState(e);
    st.state.nodes = st.state.nodes.filter((n) => n.type !== 'stone' || n.id === spot!.node.id);
    const camp = placeCamp(e, 'stonecutter_camp', spot!.gx, spot!.gz);
    e.advance(0.2);
    expect(camp.status).toContain('Quarrying stone at (' + spot!.node.gx + ', ' + spot!.node.gz + ')');
    expect(camp.recipe).toBe('stone');
    const stone0 = e.getSnapshot().resources.stone;
    e.advance(6.1);
    expect(e.getSnapshot().resources.stone).toBe(stone0 + NODE_DEFS.stone.yield);
    let guard = 0;
    while (e.nodes.some((n) => n.id === spot!.node.id) && guard++ < 3000) e.advance(0.2);
    expect(e.nodes.some((n) => n.id === spot!.node.id)).toBe(false);
    expect(camp.nodeId).toBeNull();
    e.advance(0.2);
    expect(camp.status).toContain('Waiting for stone outcrop within ' + CAMP_RADIUS + ' tiles');
  });

  it('gathering hut picks its own berries, hides the bushes when bare and they grow back', () => {
    const e = new TownEngine();
    grant(e, 2000);
    const spot = findCampSpot(e, 'gathering_hut', 'berries');
    expect(spot).toBeTruthy();
    const hut = placeCamp(e, 'gathering_hut', spot!.gx, spot!.gz);
    expect(hut.nodeId).toBe(spot!.node.id);
    e.advance(0.2);
    expect(hut.status).toContain('Picking berries at (' + spot!.node.gx + ', ' + spot!.node.gz + ')');
    expect(hut.recipe).toBe('berries');
    const b0 = spot!.node.amount;
    e.advance(4.1);
    expect(e.getSnapshot().resources.berries).toBe(1);
    expect(spot!.node.amount).toBe(b0 - 1);
    // pick the bush bare: the node stays bound at 0 while the decoration is gone
    let guard = 0;
    while (spot!.node.amount > 0 && guard++ < 2000) e.advance(0.1);
    expect(spot!.node.amount).toBe(0);
    e.advance(0.05);
    expect(e.nodes.some((n) => n.id === spot!.node.id)).toBe(true);
    expect(hut.nodeId).toBe(spot!.node.id);
    expect(hut.status).toContain('Waiting for the berry bushes to regrow');
    const snap = e.getSnapshot();
    expect(snap.nodes.some((n) => n.id === spot!.node.id && n.amount === 0)).toBe(true);
    // regrowth brings the bushes back (decoration returns) and the hut resumes picking
    const picked = hut.totalProduced;
    let regrow = 0;
    while (spot!.node.amount === 0 && regrow++ < 400) e.advance(0.05);
    expect(spot!.node.amount).toBeGreaterThan(0);
    expect(hut.status).toContain('Picking berries at (');
    e.advance(20);
    expect(hut.totalProduced).toBeGreaterThan(picked);
  });

  it('fishing hut nets its bound shoal and waits for it to restock when empty', () => {
    const e = new TownEngine();
    grant(e, 2000);
    const spot = findCampSpot(e, 'fishing_hut', 'fish');
    expect(spot).toBeTruthy();
    const hut = placeCamp(e, 'fishing_hut', spot!.gx, spot!.gz);
    expect(hut.nodeId).toBe(spot!.node.id);
    e.advance(0.2);
    expect(hut.status).toContain('Netting fish at (' + spot!.node.gx + ', ' + spot!.node.gz + ')');
    const f0 = spot!.node.amount;
    e.advance(5.1);
    expect(e.getSnapshot().resources.fish).toBe(1);
    expect(spot!.node.amount).toBe(f0 - 1);
    let guard = 0;
    while (spot!.node.amount > 0 && guard++ < 2000) e.advance(0.1);
    expect(spot!.node.amount).toBe(0);
    e.advance(0.05);
    expect(hut.nodeId).toBe(spot!.node.id);
    expect(hut.status).toContain('Waiting for the fish shoal to regrow');
    const netted = hut.totalProduced;
    let regrow = 0;
    while (spot!.node.amount === 0 && regrow++ < 500) e.advance(0.05);
    expect(spot!.node.amount).toBeGreaterThan(0);
    expect(hut.status).toContain('Netting fish at (');
    e.advance(20);
    expect(hut.totalProduced).toBeGreaterThan(netted);
  });

  it('hunting camp hunts its bound game pack for meat and the pen empties until the pack regrows', () => {
    const e = new TownEngine();
    grant(e, 2000);
    const spot = findCampSpot(e, 'hunting_camp', 'game');
    expect(spot).toBeTruthy();
    const camp = placeCamp(e, 'hunting_camp', spot!.gx, spot!.gz);
    expect(camp.nodeId).toBe(spot!.node.id);
    e.advance(0.2);
    expect(camp.status).toContain('Hunting game at (' + spot!.node.gx + ', ' + spot!.node.gz + ')');
    expect(camp.recipe).toBe('meat');
    const a0 = spot!.node.amount;
    const meat0 = e.getSnapshot().resources.meat;
    e.advance(4.6);
    expect(e.getSnapshot().resources.meat).toBe(meat0 + NODE_DEFS.game.yield);
    expect(spot!.node.amount).toBe(a0 - NODE_DEFS.game.yield);
    // hunt the pack out: node stays bound at 0, animals leave the pen
    let guard = 0;
    while (spot!.node.amount > 0 && guard++ < 2000) e.advance(0.1);
    expect(spot!.node.amount).toBe(0);
    e.advance(0.05);
    expect(e.nodes.some((n) => n.id === spot!.node.id)).toBe(true);
    expect(camp.nodeId).toBe(spot!.node.id);
    expect(camp.status).toContain('Waiting for the game pack to regrow');
    expect(camp.recipe).toBe('');
    // the pack regrows (animals return to the pen) and the hunt resumes
    const hunted = camp.totalProduced;
    let regrow = 0;
    while (spot!.node.amount === 0 && regrow++ < 500) e.advance(0.05);
    expect(spot!.node.amount).toBeGreaterThan(0);
    expect(camp.status).toContain('Hunting game at (');
    expect(camp.recipe).toBe('meat');
    e.advance(20);
    expect(camp.totalProduced).toBeGreaterThan(hunted);
  });

  it('spawns a random node on a free tile every 60s of game time and stops at the map cap', () => {
    const e = new TownEngine();
    const start = e.nodes.length;
    const cap = Math.round(start * NODE_RESPAWN_CAP_MULT);
    expect(e.getSnapshot().nodeSpawnIn).toBeGreaterThan(NODE_RESPAWN_SECONDS - 1);
    e.advance(NODE_RESPAWN_SECONDS - 5);
    expect(e.nodes.length).toBe(start);
    e.advance(5.2);
    expect(e.nodes.length).toBe(start + 1);
    const fresh = e.nodes[e.nodes.length - 1];
    expect(NODE_ORDER).toContain(fresh.type);
    expect(e.getBuildingAt(fresh.gx, fresh.gz)).toBeUndefined();
    expect(e.zoneAt(fresh.gx, fresh.gz)).toBeUndefined();
    expect(e.nodes.filter((n) => n.gx === fresh.gx && n.gz === fresh.gz)).toHaveLength(1);
    expect(e.getSnapshot().nodeSpawnIn).toBeLessThan(NODE_RESPAWN_SECONDS);
    // keep playing: one spawn per minute until the cap is reached, then it stays flat
    for (let i = 0; i < 20 && e.nodes.length < cap; i++) e.advance(NODE_RESPAWN_SECONDS);
    expect(e.nodes.length).toBe(cap);
    e.advance(NODE_RESPAWN_SECONDS * 3);
    expect(e.nodes.length).toBe(cap);
  });
});

describe('Manor House monument and territory parcels', () => {
  it('projects influence: houses within 7 tiles grow 25% faster and add +1 coin per tax', () => {
    const withManor = new TownEngine();
    const baseline = new TownEngine();
    const manor = place(withManor, 'manor', 13, 16); // 3x3 free block beside the starter road at z=15
    withManor.advance(0.1);
    expect(manor.roadOk).toBe(true);
    expect(BUILDING_DEFS.manor.unique).toBe(true);
    const snap = withManor.getSnapshot();
    expect(snap.manor.radius).toBe(MANOR_RADIUS);
    expect(snap.manor.houses).toBe(2);
    const starterHouses = withManor.buildings.filter((b) => b.type === 'house' && b.starter);
    expect(snap.manor.houseIds.sort()).toEqual(starterHouses.map((h) => h.id).sort());
    expect(manor.status).toContain('Estate seat');
    expect(manor.status).toContain('2 houses in influence');

    // a second Manor House is rejected (unique)
    const dup = withManor.canPlace('manor', 2, 15, 0);
    expect(dup.ok).toBe(false);
    expect(dup.reason).toContain('already has');

    // a house outside the 7-tile radius is not influenced
    const farHouse = place(withManor, 'house', 2, 21);
    withManor.advance(0.1);
    expect(withManor.getSnapshot().manor.houseIds).not.toContain(farHouse.id);
    // ...but placing that house inside the radius would be: the starter houses are already in it
    expect(withManor.getSnapshot().manor.houses).toBe(2);

    // growth: influenced houses reach 4 residents at 14.4s; baseline houses only reach 3 at 9s and 4 at 18s
    withManor.advance(14.4);
    baseline.advance(14.6);
    const manorPop = withManor.getSnapshot();
    const basePop = baseline.getSnapshot();
    const manorStarter = withManor.buildings.filter((b) => b.type === 'house' && b.starter);
    const baseStarter = baseline.buildings.filter((b) => b.type === 'house' && b.starter);
    expect(manorStarter.every((h) => h.residents === 4)).toBe(true);
    expect(baseStarter.every((h) => h.residents === 3)).toBe(true);
    expect(manorPop.pop).toBeGreaterThan(basePop.pop);

    // tax: at the 12s collection the harvest is round(pop*1.5) + houses in influence, with the same pop
    const hallM = withManor.buildings.find((b) => b.type === 'town_hall')!;
    const hallB = baseline.buildings.find((b) => b.type === 'town_hall')!;
    expect(hallM.income - hallB.income).toBe(2);
    expect(hallM.status).toContain('+2 from the Manor House');
  });

  it('locks rim parcels until surveyed, then unlocks cells and reveals bonus nodes', () => {
    const e = new TownEngine();
    const nodes0 = e.nodes.length;
    // rim cells locked, corners never buildable
    let c = e.canPlace('road', 5, -1, 0);
    expect(c.ok).toBe(false);
    expect(c.reason).toContain('survey');
    c = e.canPlace('house', 27, 10, 0); // footprint spills onto the locked east rim
    expect(c.ok).toBe(false);
    expect(c.reason).toContain('survey');
    c = e.canPlace('road', -1, -1, 0);
    expect(c.ok).toBe(false);
    expect(c.reason).toContain('buildable land');

    // survey North Ridge
    const coins0 = e.getSnapshot().coins;
    const r = e.buyParcel('north');
    expect(r.ok).toBe(true);
    expect(r.nodes).toHaveLength(4);
    expect(e.getSnapshot().coins).toBe(coins0 - PARCEL_DEFS.north.cost);
    const snap = e.getSnapshot();
    expect(snap.parcels).toEqual({ north: true, east: false, south: false, west: false });
    expect(snap.nodes.length).toBe(nodes0 + 4);
    expect(snap.nodes.some((n) => n.type === 'forest' && n.gx === 4 && n.gz === -1)).toBe(true);
    expect(snap.nodes.some((n) => n.type === 'stone' && n.gx === 15 && n.gz === -1)).toBe(true);
    expect(snap.nodes.some((n) => n.type === 'berries' && n.gx === 21 && n.gz === -1)).toBe(true);

    // now a cell on the north rim is buildable and paintable
    expect(e.canPlace('road', 5, -1, 0).ok).toBe(true);
    expect(e.paintZone('patrol', 6, -1).ok).toBe(true);
    const road = place(e, 'road', 5, -1);
    expect(road.gz).toBe(-1);
    expect(e.getBuildingAt(5, -1)?.id).toBe(road.id);
    // the east rim is still locked
    expect(e.canPlace('house', 27, 10, 0).ok).toBe(false);
    expect(e.buyParcel('north').ok).toBe(false);

    // affordable check
    const st = (e as unknown as { state: { coins: number } }).state;
    st.coins = 10;
    const broke = e.buyParcel('east');
    expect(broke.ok).toBe(false);
    expect(broke.reason).toContain('Not enough coins');
    st.coins = PARCEL_DEFS.east.cost + BUILDING_DEFS.house.cost;
    expect(e.buyParcel('east').ok).toBe(true);
    const h = place(e, 'house', 27, 10);
    expect(h.gx).toBe(27);
    expect(e.getBuildingAt(28, 10)?.id).toBe(h.id);
    expect(e.getSnapshot().parcels.east).toBe(true);
  });
});

describe('Phase 1 catalog integrity', () => {
  it('defines every building type in order, in a known category, with a positive cost', () => {
    const cats = new Set(CATEGORIES.map((c) => c.id));
    expect(Object.keys(BUILDING_DEFS).sort()).toEqual([...BUILD_ORDER].sort());
    for (const t of BUILD_ORDER) {
      const def = BUILDING_DEFS[t];
      expect(def.type).toBe(t);
      expect(cats.has(def.category), t + ' category ' + def.category).toBe(true);
      expect(def.cost).toBeGreaterThan(0);
    }
    // new Phase 1 buildings
    for (const t of ['paved_road', 'lumber_camp', 'stonecutter_camp', 'forester_camp', 'gathering_hut', 'fishing_hut', 'manor'] as BuildingType[]) {
      expect(BUILDING_DEFS[t]).toBeTruthy();
    }
    expect(BUILDING_DEFS.paved_road.needsRoad).toBe(false);
    expect(BUILDING_DEFS.manor.unique).toBe(true);
    expect(new Set(ZONE_ORDER)).toEqual(new Set<ZoneType>(['residential', 'woodcutting', 'reforestation', 'foraging', 'fishing', 'patrol']));
  });
});

describe('map sizes', () => {
  it('builds 28, 44 and 64 tile islands with area-scaled nodes and a centered starter hamlet', () => {
    for (const key of MAP_SIZE_ORDER) {
      const grid = MAP_SIZES[key];
      const e = new TownEngine(grid);
      expect(e.grid).toBe(grid);
      const snap = e.getSnapshot();
      expect(snap.grid).toBe(grid);
      const counts = TownEngine.scatterCounts(grid);
      for (const t of NODE_ORDER) expect(e.nodes.filter((n) => n.type === t)).toHaveLength(counts[t]);
      for (const n of e.nodes) {
        expect(n.gx).toBeGreaterThanOrEqual(0);
        expect(n.gz).toBeGreaterThanOrEqual(0);
        expect(n.gx).toBeLessThan(grid);
        expect(n.gz).toBeLessThan(grid);
      }
      // starter hamlet sits near the middle of every island
      const hall = e.buildings.find((b) => b.type === 'town_hall')!;
      expect(Math.abs(hall.gx + hall.w / 2 - grid / 2)).toBeLessThanOrEqual(8);
      expect(Math.abs(hall.gz + hall.d / 2 - grid / 2)).toBeLessThanOrEqual(8);
      // new corners are buildable territory, outside the grid is not
      expect(e.canPlace('road', 1, 1, 0).ok).toBe(true);
      expect(e.canPlace('road', grid - 2, grid - 2, 0).ok).toBe(true);
      expect(e.canPlace('road', grid, 1, 0).ok).toBe(false);
      expect(mapSizeOfGrid(grid)).toBe(key);
    }
    const total = (grid: number) => Object.values(TownEngine.scatterCounts(grid)).reduce((a, b) => a + b, 0);
    expect(total(MAP_SIZES.small)).toBe(34);
    expect(total(MAP_SIZES.large) / total(MAP_SIZES.small)).toBeGreaterThan(4.5);
    expect(new TownEngine().grid).toBe(MAP_SIZES.small); // later tests expect the small map
  });
});

describe('save and load', () => {
  it('round-trips a medium town with its camp binding, nodes, zones and spawn timers', () => {
    const e = new TownEngine(MAP_SIZES.medium);
    grant(e, 2000);
    const spot = findCampSpot(e, 'hunting_camp', 'game');
    expect(spot).toBeTruthy();
    const camp = placeCamp(e, 'hunting_camp', spot!.gx, spot!.gz);
    expect(e.paintZone('foraging', 2, 2).ok).toBe(true);
    e.advance(7.3);
    const before = e.getSnapshot();
    const data = JSON.parse(JSON.stringify(e.serialize())) as ReturnType<TownEngine['serialize']>;
    const loaded = TownEngine.load(data);
    expect(loaded.grid).toBe(MAP_SIZES.medium);
    expect(mapSizeOfGrid(loaded.grid)).toBe('medium');
    const after = loaded.getSnapshot();
    expect(after.grid).toBe(before.grid);
    expect(after.coins).toBe(before.coins);
    expect(after.resources).toEqual(before.resources);
    expect(after.zones).toEqual(before.zones);
    expect(after.parcels).toEqual(before.parcels);
    expect(after.day).toBe(before.day);
    expect(after.clock).toBe(before.clock);
    expect(after.nodeSpawnIn).toBeCloseTo(before.nodeSpawnIn, 3);
    expect(after.nodes.map((n) => n.id + ':' + n.type + '@' + n.gx + ',' + n.gz + ':' + n.amount)).toEqual(
      before.nodes.map((n) => n.id + ':' + n.type + '@' + n.gx + ',' + n.gz + ':' + n.amount),
    );
    const loadedCamp = loaded.buildings.find((b) => b.id === camp.id)!;
    expect(loadedCamp.nodeId).toBe(spot!.node.id);
    expect(loadedCamp.nodeId).toBe(camp.nodeId);
    // both towns keep simulating in lockstep after the reload
    e.advance(60.2);
    loaded.advance(60.2);
    expect(loaded.getSnapshot().resources).toEqual(e.getSnapshot().resources);
    expect(loaded.nodes.length).toBe(e.nodes.length);
    expect(loaded.getSnapshot().coins).toBe(e.getSnapshot().coins);
    expect(new TownEngine().grid).toBe(MAP_SIZES.small);
  });
});
