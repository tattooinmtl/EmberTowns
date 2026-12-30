import { describe, expect, it } from 'vitest';
import { TownEngine } from '../src/sim/engine';
import { ADDONS, BUILDING_DEFS, START_COINS, WELL_RADIUS } from '../src/sim/config';
import type { BuildingType, Rot } from '../src/sim/types';

function place(engine: TownEngine, type: BuildingType, gx: number, gz: number, rot: Rot = 0) {
  const r = engine.place(type, gx, gz, rot);
  expect(r.ok, type + ' at ' + gx + ',' + gz + ': ' + r.reason).toBe(true);
  return r.building!;
}

function drainCoinsWithStorage(e: TownEngine, count: number) {
  const spots: Array<[number, number]> = [[0, 22], [2, 22], [4, 22], [6, 22], [8, 22], [10, 22]];
  for (let i = 0; i < count; i++) place(e, 'storage', spots[i][0], spots[i][1]);
}

describe('starter town', () => {
  it('creates the hamlet with covered starter houses and a working town hall', () => {
    const e = new TownEngine();
    const s = e.getSnapshot();
    expect(s.coins).toBe(START_COINS);
    expect(s.buildings.filter((b) => b.type === 'town_hall')).toHaveLength(1);
    expect(s.buildings.filter((b) => b.type === 'house')).toHaveLength(2);
    expect(s.buildings.filter((b) => b.type === 'well')).toHaveLength(1);
    expect(s.pop).toBe(4);
    expect(s.capacity).toBe(8);
    expect(s.jobs).toBe(1);
    expect(s.water).toEqual({ required: 2, covered: 2 });
    expect(s.cap).toBe(80);
    const well = s.buildings.find((b) => b.type === 'well')!;
    expect(well.supplied).toBe(2);
  });

  it('rejects blocked, occupied, unaffordable and duplicate placements', () => {
    const e = new TownEngine();
    expect(e.canPlace('house', -1, 0, 0).ok).toBe(false);
    expect(e.canPlace('house', 27, 27, 0).ok).toBe(false);
    expect(e.canPlace('house', 10, 12, 0).reason).toContain('occupied');
    expect(e.canPlace('town_hall', 2, 2, 0).reason).toContain('already has');
    drainCoinsWithStorage(e, 6);
    expect(e.getSnapshot().coins).toBe(START_COINS - 6 * BUILDING_DEFS.storage.cost);
    const broke = e.canPlace('house', 13, 16, 0);
    expect(broke.ok).toBe(false);
    expect(broke.reason).toContain('Not enough coins');
  });

  it('requires road adjacency and well coverage for houses', () => {
    const e = new TownEngine();
    const house = place(e, 'house', 2, 21);
    expect(house.roadOk).toBe(false);
    expect(house.waterOk).toBe(false);
    expect(house.status).toContain('road');
    place(e, 'road', 4, 21);
    e.advance(0.1);
    expect(house.roadOk).toBe(true);
    expect(house.waterOk).toBe(false);
    expect(house.status).toContain('water');
  });

  it('rotates non-square footprints', () => {
    const e = new TownEngine();
    const gate = place(e, 'gatehouse', 2, 12, 1);
    expect(gate.w).toBe(1);
    expect(gate.d).toBe(2);
    expect(e.canPlace('road', 2, 14, 0).ok).toBe(true);
    expect(e.canPlace('road', 2, 13, 0).ok).toBe(false);
  });
});

describe('crop, well and baking chain', () => {
  it('fields need well coverage and produce the right crop', () => {
    const e = new TownEngine();
    const near = place(e, 'wheat_field', 6, 16);
    expect(near.waterOk).toBe(true);
    const far = place(e, 'wheat_field', 13, 6);
    expect(far.waterOk).toBe(false);
    const barley = place(e, 'barley_field', 7, 12);
    expect(barley.waterOk).toBe(true);
    e.advance(10);
    const s = e.getSnapshot();
    expect(s.resources.wheat).toBe(8 + 2);
    expect(s.resources.barley).toBe(8 + 2);
    expect(far.cycles).toBe(0);
    expect(far.progress).toBe(0);
    expect(far.status).toContain('water');
    expect(near.cycles).toBeGreaterThanOrEqual(1);
  });

  it('water wells are coverage only', () => {
    const e = new TownEngine();
    const s0 = e.getSnapshot();
    e.advance(30);
    const s1 = e.getSnapshot();
    expect(Object.keys(s1.resources)).not.toContain('water');
    expect(s1.resources.wheat).toBe(s0.resources.wheat);
    const well = s1.buildings.find((b) => b.type === 'well')!;
    expect(well.status).toContain('Supplying 2 buildings');
    expect(WELL_RADIUS).toBe(6);
  });

  it('wheat/barley -> mill -> bakery -> general store runs and earns coins', () => {
    const e = new TownEngine();
    place(e, 'wheat_field', 6, 16);
    place(e, 'barley_field', 7, 12);
    const mill = place(e, 'mill', 13, 16);
    const bakery = place(e, 'bakery', 13, 18);
    const store = place(e, 'general_store', 10, 18);
    expect(mill.roadOk && bakery.roadOk && store.roadOk).toBe(true);
    const coinsAfterBuild = e.getSnapshot().coins;
    expect(coinsAfterBuild).toBe(START_COINS - 50 - 50 - 120 - 140 - 100);
    e.advance(90);
    const s = e.getSnapshot();
    expect(mill.cycles).toBeGreaterThan(0);
    expect(bakery.cycles).toBeGreaterThan(0);
    expect(bakery.totalProduced).toBeGreaterThan(0);
    expect(s.resources.cake).toBeGreaterThanOrEqual(1);
    expect(store.totalSold).toBeGreaterThan(0);
    expect(s.soldTotal).toBeGreaterThan(0);
    expect(s.coins).toBeGreaterThan(coinsAfterBuild);
    expect(s.pop).toBeGreaterThan(4);
  });

  it('mill accepts wheat, barley or a mix', () => {
    const e = new TownEngine();
    const mill = place(e, 'mill', 13, 16);
    e.advance(12);
    expect(mill.cycles).toBeGreaterThan(0);
    expect(['wheat', 'barley', 'mixed']).toContain(mill.recipe);
    expect(mill.totalProduced).toBeGreaterThan(0);
  });

  it('bakery auto, cake and bread modes behave as specified', () => {
    const e = new TownEngine();
    const bakery = place(e, 'bakery', 13, 18);
    // Auto: starter flour 4 + eggs 2 -> first batch is a cake (1 flour + 1 egg)
    e.advance(6.5);
    let s = e.getSnapshot();
    expect(bakery.cycles).toBe(1);
    expect(s.resources.cake).toBe(1);
    expect(s.resources.eggs).toBe(1);
    expect(s.resources.bread).toBe(6);
    // Auto: with only 1 egg left, the next batch is bread (2 flour -> 2 bread)
    e.advance(7);
    s = e.getSnapshot();
    expect(bakery.cycles).toBe(2);
    expect(s.resources.bread).toBe(8);
    expect(bakery.recipe).toBe('bread');
    // one flour and one egg remain: explicit cake mode uses them for a second cake
    e.setBakeryMode(bakery.id, 'cake');
    e.advance(6.5);
    s = e.getSnapshot();
    expect(bakery.cycles).toBe(3);
    expect(s.resources.cake).toBe(2);
    expect(s.resources.flour).toBe(0);
    expect(s.resources.eggs).toBe(0);
    e.advance(0.5);
    expect(bakery.status).toContain('Waiting for flour and eggs');
    // bread mode now waits for 2 flour
    e.setBakeryMode(bakery.id, 'bread');
    e.advance(1);
    expect(bakery.status).toContain('Waiting for 2 flour');
    // add a mill: flour arrives and bread mode resumes
    const mill = place(e, 'mill', 13, 16);
    e.advance(30);
    s = e.getSnapshot();
    expect(mill.cycles).toBeGreaterThan(0);
    expect(bakery.cycles).toBeGreaterThan(3);
    expect(s.resources.bread).toBeGreaterThan(8);
  });
});

describe('house yards', () => {
  it('supports all three add-ons, charges coins and produces goods', () => {
    const e = new TownEngine();
    const house = e.buildings.find((b) => b.type === 'house')!;
    e.advance(0.1);
    const eggs0 = e.getSnapshot().resources.eggs;
    expect(e.setAddon(house.id, 'coop').ok).toBe(true);
    expect(e.getSnapshot().coins).toBe(START_COINS - ADDONS.coop.cost);
    e.advance(9);
    expect(e.getSnapshot().resources.eggs).toBe(eggs0 + 1);
    expect(house.totalProduced).toBe(1);

    const coinsBefore = e.getSnapshot().coins;
    expect(e.setAddon(house.id, 'garden').ok).toBe(true);
    expect(e.getSnapshot().coins).toBe(coinsBefore - ADDONS.garden.cost);
    const veg0 = e.getSnapshot().resources.vegetables;
    e.advance(7.5);
    expect(e.getSnapshot().resources.vegetables).toBe(veg0 + 1);

    const coins2 = e.getSnapshot().coins;
    expect(e.setAddon(house.id, 'pig_stall').ok).toBe(true);
    expect(e.getSnapshot().coins).toBe(coins2 - ADDONS.pig_stall.cost);
    const pork0 = e.getSnapshot().resources.pork;
    e.advance(10);
    expect(e.getSnapshot().resources.pork).toBe(pork0 + 1);

    expect(e.setAddon(house.id, 'pig_stall').ok).toBe(false);
    expect(e.setAddon(house.id, 'none').ok).toBe(true);
    expect(house.addon).toBe('none');

    e.advance(15);
    const eggsAfterClear = e.getSnapshot().resources.eggs;
    e.advance(10);
    expect(e.getSnapshot().resources.eggs).toBe(eggsAfterClear);
  });

  it('rejects add-ons when coins are short and when the target is not a house', () => {
    const e = new TownEngine();
    const mill = place(e, 'mill', 13, 16);
    expect(e.setAddon(mill.id, 'coop').ok).toBe(false);
    drainCoinsWithStorage(e, 5); // 480 - 450 = 30
    place(e, 'road', 0, 2); // 30 - 4 = 26
    expect(e.getSnapshot().coins).toBe(26);
    const house = e.buildings.find((b) => b.type === 'house')!;
    const r = e.setAddon(house.id, 'pig_stall');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('Not enough coins');
    expect(e.setAddon(house.id, 'garden').ok).toBe(true); // 26 - 20 = 6
    expect(e.getSnapshot().coins).toBe(6);
  });

  it('pauses yard production when a house loses its road', () => {
    const e = new TownEngine();
    const house = e.buildings.find((b) => b.type === 'house')!;
    expect(e.setAddon(house.id, 'coop').ok).toBe(true);
    e.advance(2);
    const roadKey = e.buildings.find((b) => b.type === 'road' && b.gz === 12)!;
    // House A only borders road tiles at (12,12) and (12,13); remove both plus nearby roads
    for (const b of [...e.buildings]) {
      if (b.type === 'road' && ((b.gx === 12 && (b.gz === 12 || b.gz === 13)) || (b.gx === 12 && b.gz === 14))) {
        e.remove(b.id);
      }
      if (b.type === 'road' && b.gx === 12 && b.gz >= 11 && b.gz <= 13) e.remove(b.id);
    }
    void roadKey;
    e.advance(0.1);
    expect(house.roadOk).toBe(false);
    expect(house.status).toContain('road');
    expect(house.active).toBe(false);
  });
});

describe('livestock chain', () => {
  it('sheep farm -> slaughterhouse -> meat market earns money', () => {
    const e = new TownEngine();
    place(e, 'well', 17, 13);
    const farm = place(e, 'sheep_farm', 16, 14);
    expect(farm.roadOk).toBe(true);
    expect(farm.waterOk).toBe(true);
    place(e, 'road', 15, 17);
    place(e, 'road', 16, 17);
    place(e, 'road', 17, 17);
    place(e, 'road', 18, 17);
    const slaughter = place(e, 'slaughterhouse', 15, 18);
    const market = place(e, 'meat_market', 18, 18);
    expect(slaughter.roadOk).toBe(true);
    expect(market.roadOk).toBe(true);
    const coinsAfterBuild = e.getSnapshot().coins;
    e.advance(90);
    const s = e.getSnapshot();
    expect(farm.cycles).toBeGreaterThan(0);
    expect(slaughter.cycles).toBeGreaterThan(0);
    expect(market.totalSold).toBeGreaterThan(0);
    expect(market.income).toBeGreaterThan(0);
    expect(s.coins).toBeGreaterThan(coinsAfterBuild);
  });

  it('farms without water stay idle', () => {
    const e = new TownEngine();
    place(e, 'road', 15, 17);
    place(e, 'road', 16, 17);
    const farm = place(e, 'pig_farm', 16, 14);
    expect(farm.roadOk).toBe(true);
    expect(farm.waterOk).toBe(false);
    e.advance(20);
    expect(farm.cycles).toBe(0);
    expect(e.getSnapshot().resources.pigs).toBe(0);
    expect(farm.status).toContain('water');
  });
});

describe('civic, storage and demolition', () => {
  it('storage raises every resource cap and town hall collects taxes', () => {
    const e = new TownEngine();
    const hall = e.buildings.find((b) => b.type === 'town_hall')!;
    const store = place(e, 'storage', 10, 18);
    expect(e.getSnapshot().cap).toBe(80 + 90);
    const coins = e.getSnapshot().coins;
    e.advance(12.5);
    expect(hall.cycles).toBeGreaterThanOrEqual(1);
    expect(hall.income).toBeGreaterThanOrEqual(6);
    expect(e.getSnapshot().coins).toBeGreaterThan(coins);

    const refund = e.remove(store.id);
    expect(refund.ok).toBe(true);
    expect(refund.refund).toBe(Math.round(BUILDING_DEFS.storage.cost * 0.4));
    expect(e.getSnapshot().cap).toBe(80);
  });

  it('demolition refunds 40%, frees tiles, removes residents and protects the town hall', () => {
    const e = new TownEngine();
    const hall = e.buildings.find((b) => b.type === 'town_hall')!;
    const house = e.buildings.find((b) => b.type === 'house')!;
    expect(e.remove(hall.id).ok).toBe(false);
    expect(e.remove(house.id).refund).toBe(0);
    expect(e.getSnapshot().pop).toBe(2);
    const house2 = place(e, 'house', 10, 12);
    expect(house2.gx).toBe(10);
    const mill = place(e, 'mill', 13, 16);
    const coins = e.getSnapshot().coins;
    const r = e.remove(mill.id);
    expect(r.refund).toBe(48);
    expect(e.getSnapshot().coins).toBe(coins + 48);
  });

  it('goals progress as the town grows', () => {
    const e = new TownEngine();
    e.drainEvents();
    place(e, 'wheat_field', 6, 16);
    expect(e.getSnapshot().goals.find((g) => g.id === 'field')!.done).toBe(true);
    expect(e.drainEvents().some((ev) => ev.type === 'goal' && ev.id === 'field')).toBe(true);
    place(e, 'house', 10, 18);
    expect(e.getSnapshot().goals.find((g) => g.id === 'growth')!.done).toBe(true);
  });
});

describe('dirt roads, connectors and road links', () => {
  it('auto-connects road-side buildings to the road tile nearest their front', () => {
    const e = new TownEngine();
    e.advance(0.1);
    const houses = e.buildings.filter((b) => b.type === 'house');
    expect(houses).toHaveLength(2);
    for (const h of houses) expect(h.roadLink).toEqual({ x: 12, z: 13 });
    const road = e.buildings.find((b) => b.type === 'road')!;
    expect(road.status).toContain('dirt road');
    expect(road.roadLink).toBeNull();
  });

  it('paints a road up to an existing building to connect it', () => {
    const e = new TownEngine();
    const house = place(e, 'house', 2, 21);
    e.advance(0.1);
    expect(house.roadLink).toBeNull();
    expect(house.roadOk).toBe(false);
    place(e, 'road', 4, 21);
    e.advance(0.1);
    expect(house.roadLink).toEqual({ x: 4, z: 21 });
    expect(house.roadOk).toBe(true);
    // demolishing the road tile drops the link again
    const road = e.getBuildingAt(4, 21)!;
    expect(e.remove(road.id).ok).toBe(true);
    e.advance(0.1);
    expect(house.roadLink).toBeNull();
    expect(house.roadOk).toBe(false);
  });
});

describe('villagers, school and park', () => {
  it('starts with 4 adult villagers and assigns a worker to the town hall', () => {
    const e = new TownEngine();
    const s = e.getSnapshot();
    expect(s.villagers).toHaveLength(4);
    expect(s.workers).toBe(4);
    expect(s.children).toBe(0);
    expect(s.pupils).toBe(0);
    expect(s.villagers.every((v) => v.age === 'adult')).toBe(true);
    const hall = e.buildings.find((b) => b.type === 'town_hall')!;
    expect(s.villagers.filter((v) => v.placeId === hall.id)).toHaveLength(1);
    expect(new Set(s.villagers.map((v) => v.name)).size).toBe(4);
  });

  it('grows children in houses, sends them to school and taxes pupils', () => {
    const e = new TownEngine();
    e.advance(18.5);
    let s = e.getSnapshot();
    expect(s.pop).toBe(8);
    expect(s.workers).toBe(4);
    expect(s.children).toBe(4);
    expect(s.pupils).toBe(0);
    expect(s.villagers.filter((v) => v.age === 'child').every((v) => v.placeId === null)).toBe(true);
    const school = place(e, 'school', 13, 16);
    e.advance(0.1);
    s = e.getSnapshot();
    expect(school.roadOk).toBe(true);
    expect(school.waterOk).toBe(true);
    expect(school.pupils).toBe(4);
    expect(s.pupils).toBe(4);
    expect(school.status).toContain('Teaching 4 pupils of 6');
    const kids = s.villagers.filter((v) => v.age === 'child');
    expect(kids.every((v) => v.placeId === school.id)).toBe(true);
    const adults = s.villagers.filter((v) => v.age === 'adult');
    expect(adults.filter((v) => v.placeId !== null)).toHaveLength(2); // town hall + school teacher
    expect(adults.filter((v) => v.placeId === school.id)).toHaveLength(1);
    expect(e.getSnapshot().goals.find((g) => g.id === 'school')!.done).toBe(true);
    const hall = e.buildings.find((b) => b.type === 'town_hall')!;
    const cycles0 = hall.cycles;
    const income0 = hall.income;
    e.advance(12.5);
    const k = hall.cycles - cycles0;
    expect(k).toBeGreaterThanOrEqual(1);
    expect(hall.income - income0).toBe((12 + 4) * k); // pop 8 -> 12 coins, plus 4 pupils x 1
    expect(hall.status).toContain('4 pupils at school');
    // demolishing the school releases the children and drops the bonus
    expect(e.remove(school.id).ok).toBe(true);
    e.advance(0.1);
    s = e.getSnapshot();
    expect(s.pupils).toBe(0);
    expect(s.villagers.filter((v) => v.age === 'child').every((v) => v.placeId === null)).toBe(true);
  });

  it('park with pond benches speeds household growth and needs a road', () => {
    const withPark = new TownEngine();
    const park = place(withPark, 'park', 9, 16);
    withPark.advance(0.1);
    expect(park.roadOk).toBe(true);
    expect(park.status).toContain('2 benches (4 seats)');
    expect(withPark.getSnapshot().goals.find((g) => g.id === 'park')!.done).toBe(true);
    const baseline = new TownEngine();
    withPark.advance(7.6);
    baseline.advance(7.6);
    expect(withPark.getSnapshot().pop).toBe(6); // 7.6s x 1.25 = 9.5 >= 9s growth per house
    expect(baseline.getSnapshot().pop).toBe(4); // 7.6s < 9s
    expect(withPark.getSnapshot().villagers.filter((v) => v.age === 'child')).toHaveLength(2);

    const stray = new TownEngine();
    const strayPark = place(stray, 'park', 2, 20);
    stray.advance(8);
    expect(strayPark.roadOk).toBe(false);
    expect(strayPark.status).toContain('Needs a road connection');
    expect(stray.getSnapshot().pop).toBe(4);
  });

  it('house demolition removes its villagers', () => {
    const e = new TownEngine();
    e.advance(18.5);
    expect(e.getSnapshot().villagers).toHaveLength(8);
    const house = e.buildings.find((b) => b.type === 'house')!;
    expect(e.remove(house.id).ok).toBe(true);
    e.advance(0.05);
    const s = e.getSnapshot();
    expect(s.villagers).toHaveLength(4);
    expect(s.villagers.every((v) => v.homeId !== house.id)).toBe(true);
    expect(s.pop).toBe(4);
  });
});
