import { describe, expect, it } from 'vitest';
import { TownEngine, centerOfBuilding } from '../src/sim/engine';
import {
  BUILDING_DEFS, BUILD_ORDER, CAMP_RADIUS, CAMP_ZONE_RADIUS, CATEGORIES, GRID, HALF_GRID, MANOR_RADIUS,
  NODE_DEFS, NODE_SCATTER, PARCEL_DEFS, START_COINS, ZONE_ORDER,
} from '../src/sim/config';
import type { BuildingType, NodeType, Rot, ZoneType } from '../src/sim/types';

function place(engine: TownEngine, type: BuildingType, gx: number, gz: number, rot: Rot = 0) {
  const r = engine.place(type, gx, gz, rot);
  expect(r.ok, type + ' at ' + gx + ',' + gz + ': ' + r.reason).toBe(true);
  return r.building!;
}

function grant(engine: TownEngine, coins: number): void {
  (engine as unknown as { state: { coins: number } }).state.coins += coins;
}

function nodeDist(engine: TownEngine, n: { gx: number; gz: number }, c: { x: number; z: number }): number {
  return Math.hypot(n.gx + 0.5 - HALF_GRID - c.x, n.gz + 0.5 - HALF_GRID - c.z);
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

/** Deterministically search free, road-adjacent 2x2 blocks for one with a node of the type in [minD, maxD]. */
function findCampSetup(e: TownEngine, campType: BuildingType, nodeType: NodeType, minD = 0, maxD = CAMP_ZONE_RADIUS) {
  for (let gz = 0; gz < GRID - 1; gz++) {
    for (let gx = 0; gx < GRID - 1; gx++) {
      if (!e.canPlace(campType, gx, gz, 0).ok) continue;
      if (!roadAdjacent(e, gx, gz, 2, 2)) continue;
      const c = centerOfBuilding({ gx, gz, w: 2, d: 2 });
      for (const n of e.nodes) {
        if (n.type !== nodeType) continue;
        const d = nodeDist(e, n, c);
        if (d > minD && d <= maxD) return { gx, gz, node: n, center: c, dist: d };
      }
    }
  }
  return null;
}

describe('resource nodes and zones', () => {
  it('scatters deterministic nodes on free land and clears them when built over', () => {
    const a = new TownEngine();
    const b = new TownEngine();
    expect(a.nodes.length).toBe(NODE_SCATTER.forest + NODE_SCATTER.stone + NODE_SCATTER.berries + NODE_SCATTER.fish);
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
  it('lumber camp fells forest for wood and prefers a woodcutting zone up to 12 tiles away', () => {
    const e = new TownEngine();
    const setup = findCampSetup(e, 'lumber_camp', 'forest', CAMP_RADIUS, CAMP_ZONE_RADIUS);
    expect(setup, 'a road-side camp spot with a forest node 6-12 tiles away').toBeTruthy();
    const camp = place(e, 'lumber_camp', setup!.gx, setup!.gz);
    e.advance(0.1);
    expect(camp.roadOk).toBe(true);
    expect(camp.waterOk).toBe(true);
    // out of reach: the far node is neither within 6 tiles nor zoned
    expect(e.paintZone('woodcutting', setup!.node.gx, setup!.node.gz).ok).toBe(true);
    e.advance(0.1);
    expect(camp.status).toContain('Felling forest at (' + setup!.node.gx + ', ' + setup!.node.gz + ')');
    expect(camp.recipe).toBe('wood');
    const wood0 = e.getSnapshot().resources.wood;
    const amt0 = setup!.node.amount;
    e.advance(5.3);
    const snap = e.getSnapshot();
    expect(snap.resources.wood).toBe(wood0 + NODE_DEFS.forest.yield);
    expect(camp.cycles).toBeGreaterThanOrEqual(1);
    expect(camp.totalProduced).toBeGreaterThanOrEqual(NODE_DEFS.forest.yield);
    // either the zoned node (preferred) or the same node was felled
    const felled = setup!.node.amount < amt0;
    expect(felled).toBe(true);
  });

  it('lumber camp is idle when no forest is within 6 tiles and no woodcutting zone is in range', () => {
    const e = new TownEngine();
    // build a road stub far from every forest node, then place a camp beside it
    const noForest = { ...e };
    void noForest;
    let spot: { gx: number; gz: number } | null = null;
    for (let gz = 2; gz < GRID - 3 && !spot; gz++) {
      for (let gx = 2; gx < GRID - 3 && !spot; gx++) {
        // free 2x2 with a free road cell above it
        const cells = [[gx, gz], [gx + 1, gz], [gx, gz + 1], [gx + 1, gz + 1], [gx, gz - 1]];
        if (!cells.every(([x, z]) => e.canPlace('road', x, z, 0).ok)) continue;
        if (!e.canPlace('lumber_camp', gx, gz, 0).ok) continue;
        const c = centerOfBuilding({ gx, gz, w: 2, d: 2 });
        const near = e.nodes.some((n) => n.type === 'forest' && nodeDist(e, n, c) <= CAMP_RADIUS + 0.5);
        if (near) continue;
        place(e, 'road', gx, gz - 1);
        spot = { gx, gz };
      }
    }
    expect(spot, 'a free 2x2 spot far from forests').toBeTruthy();
    const camp = place(e, 'lumber_camp', spot!.gx, spot!.gz);
    e.advance(6);
    expect(camp.cycles).toBe(0);
    expect(e.getSnapshot().resources.wood).toBe(0);
    expect(camp.status).toContain('Waiting for forest');
  });

  it('stonecutter camp quarries stone outcrops and removes them when depleted', () => {
    const e = new TownEngine();
    let setup = findCampSetup(e, 'stonecutter_camp', 'stone', 0, CAMP_RADIUS);
    if (!setup) {
      // build a road stub beside a 2x2 block near a stone node when no starter road is close enough
      for (const n of e.nodes.filter((o) => o.type === 'stone')) {
        for (let gz = 0; gz < GRID - 1 && !setup; gz++) {
          for (let gx = 0; gx < GRID - 1 && !setup; gx++) {
            if (!e.canPlace('stonecutter_camp', gx, gz, 0).ok) continue;
            const c = centerOfBuilding({ gx, gz, w: 2, d: 2 });
            if (nodeDist(e, n, c) > CAMP_RADIUS - 0.5) continue;
            const roadSpots = [[gx, gz - 1], [gx + 1, gz - 1], [gx - 1, gz], [gx + 2, gz], [gx, gz + 2], [gx + 1, gz + 2]];
            const rs = roadSpots.find(([x, z]) => e.canPlace('road', x, z, 0).ok);
            if (!rs) continue;
            place(e, 'road', rs[0], rs[1]);
            setup = { gx, gz, node: n, center: c, dist: nodeDist(e, n, c) };
          }
        }
        if (setup) break;
      }
    }
    expect(setup, 'a camp spot beside a stone node').toBeTruthy();
    const camp = place(e, 'stonecutter_camp', setup!.gx, setup!.gz);
    e.advance(6.3);
    expect(camp.cycles).toBeGreaterThanOrEqual(1);
    expect(e.getSnapshot().resources.stone).toBeGreaterThanOrEqual(NODE_DEFS.stone.yield);
    // quarry the node dry
    const nodeId = setup!.node.id;
    const before = e.getSnapshot().resources.stone;
    for (let i = 0; i < 30 && e.nodes.some((n) => n.id === nodeId); i++) {
      e.advance(6.1);
    }
    expect(e.nodes.some((n) => n.id === nodeId)).toBe(false);
    expect(e.getSnapshot().resources.stone).toBeGreaterThan(before);
    e.advance(0.5);
    if (!e.nodes.some((n) => n.type === 'stone' && nodeDist(e, n, setup!.center) <= CAMP_RADIUS)) {
      expect(camp.status).toContain('Waiting for a stone outcrop');
    }
  });

  it('forester camp plants forest nodes inside a reforestation zone up to 12 tiles away', () => {
    const e = new TownEngine();
    const spot = findCampSetup(e, 'forester_camp', 'forest', 0, 1);
    void spot;
    // find any free road-side 2x2 block
    let block: { gx: number; gz: number } | null = null;
    for (let gz = 0; gz < GRID - 1 && !block; gz++) {
      for (let gx = 0; gx < GRID - 1 && !block; gx++) {
        if (e.canPlace('forester_camp', gx, gz, 0).ok && roadAdjacent(e, gx, gz, 2, 2)) block = { gx, gz };
      }
    }
    expect(block, 'free road-side block for the forester').toBeTruthy();
    const camp = place(e, 'forester_camp', block!.gx, block!.gz);
    const c = centerOfBuilding(camp);
    // two free cells between 5 and 11 tiles away from the camp
    const targets: Array<{ x: number; z: number }> = [];
    for (let z = 0; z < GRID && targets.length < 2; z++) {
      for (let x = 0; x < GRID && targets.length < 2; x++) {
        if (e.getBuildingAt(x, z)) continue;
        if (e.nodes.some((n) => n.gx === x && n.gz === z)) continue;
        const d = Math.hypot(x + 0.5 - HALF_GRID - c.x, z + 0.5 - HALF_GRID - c.z);
        if (d > 5 && d <= 11) targets.push({ x, z });
      }
    }
    expect(targets).toHaveLength(2);
    for (const t of targets) expect(e.paintZone('reforestation', t.x, t.z).ok).toBe(true);
    const forest0 = e.nodes.filter((n) => n.type === 'forest').length;
    e.advance(0.2);
    expect(camp.status).toContain('Planting saplings in the reforestation zone');
    e.advance(5.2);
    expect(e.nodes.filter((n) => n.type === 'forest')).toHaveLength(forest0 + 1);
    const atTarget = (t: { x: number; z: number }) => e.nodes.find((n) => n.type === 'forest' && n.gx === t.x && n.gz === t.z);
    const plantedA = targets.map(atTarget).filter(Boolean);
    expect(plantedA).toHaveLength(1);
    expect(plantedA[0]!.amount).toBe(NODE_DEFS.forest.amount);
    e.advance(5.1);
    expect(e.nodes.filter((n) => n.type === 'forest')).toHaveLength(forest0 + 2);
    expect(targets.map(atTarget).filter(Boolean)).toHaveLength(2);
    expect(camp.cycles).toBeGreaterThanOrEqual(2);
  });

  it('gathering hut picks berries and bushes regrow over time', () => {
    const e = new TownEngine();
    const setup = findCampSetup(e, 'gathering_hut', 'berries');
    expect(setup, 'a berry bush within 12 tiles of a road-side block').toBeTruthy();
    e.paintZone('foraging', setup!.node.gx, setup!.node.gz);
    const hut = place(e, 'gathering_hut', setup!.gx, setup!.gz);
    e.advance(0.2);
    expect(hut.status).toContain('Picking berries at (' + setup!.node.gx + ', ' + setup!.node.gz + ')');
    const b0 = setup!.node.amount;
    e.advance(4.3);
    expect(e.getSnapshot().resources.berries).toBe(1);
    expect(setup!.node.amount).toBe(b0 - 1);
    // three picks (t=4.2, 8.4, 12.6) and one regrow (t=9) by t=13.4
    e.advance(4.1);
    e.advance(4.1);
    e.advance(0.8);
    expect(e.getSnapshot().resources.berries).toBe(3);
    expect(setup!.node.amount).toBe(b0 - 3 + 1);
    // berries count as food: households keep growing
    expect(e.getSnapshot().pop).toBeGreaterThanOrEqual(4);
  });

  it('fishing hut nets fish from a shoal within 12 tiles of a fishing zone', () => {
    const e = new TownEngine();
    const setup = findCampSetup(e, 'fishing_hut', 'fish');
    expect(setup, 'a fish shoal within 12 tiles of a road-side block').toBeTruthy();
    e.paintZone('fishing', setup!.node.gx, setup!.node.gz);
    const hut = place(e, 'fishing_hut', setup!.gx, setup!.gz);
    e.advance(0.2);
    expect(hut.status).toContain('Netting fish at (' + setup!.node.gx + ', ' + setup!.node.gz + ')');
    const f0 = setup!.node.amount;
    e.advance(5.3);
    expect(e.getSnapshot().resources.fish).toBe(1);
    expect(setup!.node.amount).toBe(f0 - 1);
    expect(e.getSnapshot().resources.fish).toBeLessThanOrEqual(80);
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
