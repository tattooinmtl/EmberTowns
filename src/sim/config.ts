import type {
  AddonDef, BakeryMode, BuildingDef, BuildingType, CategoryId, MarketDef, NodeDef, NodeType, ParcelDef, ParcelId,
  ResourceDef, ResourceKey, ZoneDef, ZoneType,
} from './types';

/** Selectable map edge lengths at game start (tiles). */
export const MAP_SIZES = { small: 28, medium: 44, large: 64 } as const;
export type MapSize = keyof typeof MAP_SIZES;
export const MAP_SIZE_ORDER: MapSize[] = ['small', 'medium', 'large'];
export const MAP_SIZE_LABEL: Record<MapSize, string> = { small: 'Small', medium: 'Medium', large: 'Large' };

/** Current map edge length. Mutable so a new game can pick Small/Medium/Large (see setGridSize). */
export let GRID: number = MAP_SIZES.small;
export let HALF_GRID: number = GRID / 2;
export function setGridSize(size: number): void {
  GRID = Math.max(16, Math.round(size));
  HALF_GRID = GRID / 2;
}

export const WORLD_ROOT_Y = 0.02;

export const START_COINS = 600;
export const BASE_CAP = 50;
export const STORAGE_CAP = 90;
export const TOWN_HALL_CAP = 30;
export const HOUSE_CAPACITY = 4;
export const GROW_SECONDS = 9;
export const LEAVE_SECONDS = 18;
export const WELL_RADIUS = 6;
export const SCHOOL_SEATS = 6;
export const SCHOOL_TAX_BONUS = 1;
export const SCHOOL_GROW_BONUS = 0.15;
export const PARK_GROW_BONUS = 0.25;
export const PARK_BENCHES = 2;
export const PARK_BENCH_SEATS = 2;
export const DEMOLISH_REFUND = 0.4;
export const TAX_CYCLE = 12;
export const TAX_PER_POP = 1.5;
export const DAY_SECONDS = 180;
export const DAY_START_HOUR = 7;

// Foundation-style systems (grid-native)
export const MANOR_RADIUS = 7;
export const MANOR_GROW_BONUS = 0.25;
export const MANOR_TAX_BONUS = 1;
export const PAVED_ROAD_GROW_BONUS = 0.1;
export const ZONE_BUILD_INTERVAL = 2.5;
export const CAMP_RADIUS = 6;
export const CAMP_ZONE_RADIUS = 12;
export const FORESTER_PLANT_CYCLE = 5;
export const FORESTER_SMALL_RADIUS = 4;

export const FIELD_CYCLE = 7;
export const MILL_CYCLE = 5;
export const BAKERY_CYCLE = 6;
export const SLAUGHTER_CYCLE = 5.5;
export const FARM_CYCLES: Record<'sheep_farm' | 'cattle_farm' | 'pig_farm', number> = {
  sheep_farm: 11, cattle_farm: 12.5, pig_farm: 11,
};

export const STARTER_STOCK: Record<ResourceKey, number> = {
  wheat: 8, barley: 8, flour: 4, bread: 6, cake: 0, meat: 2,
  eggs: 2, vegetables: 2, pork: 0, sheep: 0, cattle: 0, pigs: 0,
  wood: 0, stone: 0, berries: 0, fish: 0,
};

export const CATEGORIES: Array<{ id: CategoryId; name: string; icon: string }> = [
  { id: 'farming', name: 'Farming', icon: '🌾' },
  { id: 'extraction', name: 'Extraction', icon: '⛏️' },
  { id: 'production', name: 'Production', icon: '⚙️' },
  { id: 'livestock', name: 'Livestock', icon: '🐄' },
  { id: 'markets', name: 'Markets', icon: '🏪' },
  { id: 'town', name: 'Town', icon: '🏘️' },
  { id: 'roads', name: 'Roads & Walls', icon: '🧱' },
  { id: 'zones', name: 'Zones', icon: '🗺️' },
  { id: 'land', name: 'Land', icon: '🏞️' },
];

export const BUILD_ORDER: BuildingType[] = [
  'wheat_field', 'barley_field', 'well',
  'lumber_camp', 'stonecutter_camp', 'forester_camp', 'gathering_hut', 'fishing_hut', 'hunting_camp',
  'mill', 'bakery', 'storage',
  'sheep_farm', 'cattle_farm', 'pig_farm', 'slaughterhouse',
  'general_store', 'meat_market', 'street_vendor', 'community_market',
  'house', 'school', 'park', 'town_hall', 'manor',
  'road', 'paved_road', 'wall', 'gatehouse',
];

/** Both packed dirt roads and paved roads count as roads for connections and junctions. */
export function isRoadType(type: BuildingType): boolean {
  return type === 'road' || type === 'paved_road';
}

export const BUILDING_DEFS: Record<BuildingType, BuildingDef> = {
  road: {
    type: 'road', name: 'Road', icon: '🛣️', category: 'roads', w: 1, d: 1, cost: 4, jobs: 0,
    needsRoad: false, needsWater: false,
    desc: 'Packed dirt road. Click or drag to paint a road; every road-side building gets a connector path so villagers can walk to work, school and the park, and carts can haul goods.',
    anim: 'Villagers, children and produce carts travel along connected dirt roads and their connector paths.',
  },
  paved_road: {
    type: 'paved_road', name: 'Paved Road', icon: '🛤️', category: 'roads', w: 1, d: 1, cost: 9, jobs: 0,
    needsRoad: false, needsWater: false,
    desc: 'Dressed stone road. Counts as a road for every connection and auto-shapes junctions with dirt and paved neighbours; houses linked to it grow 10% faster.',
    anim: 'Cobbles, kerb stones and a centre gutter; carts roll over the stone slabs.',
  },
  wall: {
    type: 'wall', name: 'Stone Wall', icon: '🧱', category: 'roads', w: 1, d: 1, cost: 8, jobs: 0,
    needsRoad: false, needsWater: false,
    desc: 'A battlemented exterior wall piece with a flickering torch. Rotate before placing to turn it.',
    anim: 'Wall torch flame flickers.',
  },
  gatehouse: {
    type: 'gatehouse', name: 'Gatehouse', icon: '🏰', category: 'roads', w: 2, d: 1, cost: 60, jobs: 0,
    needsRoad: false, needsWater: false,
    desc: 'Arched town entrance flanked by two towers. The portcullis raises and lowers for travellers.',
    anim: 'Portcullis rises and falls; banners wave; torches flicker.',
  },
  house: {
    type: 'house', name: 'House', icon: '🏠', category: 'town', w: 2, d: 2, cost: 80, jobs: 0,
    needsRoad: true, needsWater: true,
    desc: 'Homes up to 4 villagers. Click a built house to add one of three yards: chicken coop, garden or pig stall.',
    anim: 'Chimney smoke and warm windows when inhabited; the chosen yard has its own life.',
  },
  town_hall: {
    type: 'town_hall', name: 'Town Hall', icon: '🏛️', category: 'town', w: 4, d: 3, cost: 300, jobs: 1,
    needsRoad: true, needsWater: false, unique: true,
    desc: 'Heart of EmberTowns. Collects taxes, adds 30 storage and must stand next to a road.',
    anim: 'Clock hands turn, the bell swings, banners and flag wave, lanterns flicker and chimneys smoke.',
  },
  manor: {
    type: 'manor', name: 'Manor House', icon: '🏡', category: 'town', w: 3, d: 3, cost: 220, jobs: 1,
    needsRoad: true, needsWater: false, unique: true,
    desc: 'Monument of the estate. While it stands beside a road, houses within 7 tiles grow 25% faster and each adds +1 coin to every tax collection.',
    anim: 'Banners wave, chimney smokes, weather vane turns and lanterns flicker.',
  },
  school: {
    type: 'school', name: 'School', icon: '🏫', category: 'town', w: 2, d: 2, cost: 120, jobs: 1,
    needsRoad: true, needsWater: true,
    desc: 'Children walk to school along the roads and sit in class (6 seats). Every pupil adds +1 coin to each tax collection and households grow 15% faster.',
    anim: 'School bell swings, pupils play in the yard at break, the pennant waves and the chimney smokes.',
  },
  park: {
    type: 'park', name: 'Park', icon: '🏞️', category: 'town', w: 3, d: 3, cost: 90, jobs: 0,
    needsRoad: true, needsWater: false,
    desc: 'Green park with a duck pond and two benches (2 seats each) around the water. Households grow 25% faster while a park is open; villagers and children come here to sit and play.',
    anim: 'Ducks paddle across the pond, ripples spread, bunting sways and villagers sit on the benches.',
  },
  lumber_camp: {
    type: 'lumber_camp', name: 'Lumber Camp', icon: '🪓', category: 'extraction', w: 2, d: 2, cost: 60, jobs: 1,
    needsRoad: true, needsWater: false, needsNode: 'forest',
    desc: 'Must be placed on a forest node: the camp holds the tree in its corner and fells its own node for 2 wood every 5s. When that forest is exhausted the tree leaves the camp and it waits for a new forest within 6 tiles (or a Woodcutting zone up to 12 tiles away).',
    anim: 'Two-man saw works a log on the trestle, wood chips fly and the campfire smokes; the corner tree sways while the forest lasts.',
  },
  stonecutter_camp: {
    type: 'stonecutter_camp', name: 'Stonecutter Camp', icon: '⛏️', category: 'extraction', w: 2, d: 2, cost: 80, jobs: 1,
    needsRoad: true, needsWater: false, needsNode: 'stone',
    desc: 'Must be placed on a stone outcrop: the camp holds the rock pile in its corner and quarries its own node for 2 stone every 6s. When the outcrop is exhausted the rock leaves the camp and it waits for a new outcrop within 6 tiles.',
    anim: 'Pick swings at the rock face, chips scatter and the hoist pulley turns; the corner rock pile crumbles as it is quarried.',
  },
  forester_camp: {
    type: 'forester_camp', name: 'Forester Camp', icon: '🌱', category: 'extraction', w: 2, d: 2, cost: 70, jobs: 1,
    needsRoad: true, needsWater: false,
    desc: 'Plants a new forest node every 5s on a free cell inside a Reforestation zone up to 12 tiles away (or on free ground within 4 tiles of the camp). Pair it with a Lumber Camp for renewable wood.',
    anim: 'Forester swings a hoe, saplings sway and the watering can tips.',
  },
  gathering_hut: {
    type: 'gathering_hut', name: 'Gathering Hut', icon: '🧺', category: 'extraction', w: 2, d: 2, cost: 55, jobs: 1,
    needsRoad: true, needsWater: false, needsNode: 'berries',
    desc: 'Must be placed on berry bushes: the hut holds the bushes in its corner and picks its own node for 1 berry every 4s. Bushes regrow over time; when picked bare the bushes vanish from the hut until they grow back. Berries feed your households.',
    anim: 'Basket swings, the corner berry bushes rustle and the hut chimney smokes.',
  },
  fishing_hut: {
    type: 'fishing_hut', name: 'Fishing Hut', icon: '🎣', category: 'extraction', w: 2, d: 2, cost: 65, jobs: 1,
    needsRoad: true, needsWater: false, needsNode: 'fish',
    desc: 'Must be placed on a fish shoal: the hut keeps a pond in its corner and nets its own shoal for 1 fish every 5s. Shoals restock over time; when netted empty the pond vanishes from the hut until fish return. Fish feed your households.',
    anim: 'Fishing rod casts and bobs, the float dips and fish leap in the corner pond.',
  },
  hunting_camp: {
    type: 'hunting_camp', name: 'Hunting Camp', icon: '🏹', category: 'extraction', w: 2, d: 2, cost: 75, jobs: 1,
    needsRoad: true, needsWater: false, needsNode: 'game',
    desc: 'Must be placed on a game pack (rabbits, turkeys or boars): the camp keeps a pen of that game in its corner and hunts its own pack for 1 meat every 4.5s. Packs regrow over time; when hunted empty the animals leave the pen until the pack returns.',
    anim: 'Rabbits hop, turkeys strut and boars root in the corner pen; the campfire smokes and meat hangs on the drying rack.',
  },
  wheat_field: {
    type: 'wheat_field', name: 'Wheat Field', icon: '🌾', category: 'farming', w: 3, d: 2, cost: 50, jobs: 1,
    needsRoad: false, needsWater: true,
    desc: 'Grows 2 wheat every 7s for the mill. Must be covered by a water well.',
    anim: 'Wheat stalks sway and grow between harvests; the scarecrow rocks.',
  },
  barley_field: {
    type: 'barley_field', name: 'Barley Field', icon: '🌿', category: 'farming', w: 3, d: 2, cost: 50, jobs: 1,
    needsRoad: false, needsWater: true,
    desc: 'Grows 2 barley every 7s for the mill. Must be covered by a water well.',
    anim: 'Pale barley rows sway and grow between harvests; the scarecrow rocks.',
  },
  well: {
    type: 'well', name: 'Water Well', icon: '💧', category: 'farming', w: 1, d: 1, cost: 40, jobs: 0,
    needsRoad: false, needsWater: false,
    desc: 'Coverage only: supplies houses, crop fields and livestock farms within 6 tiles. No water resource is stored.',
    anim: 'Bucket rises and falls, crank turns, water ripples.',
  },
  mill: {
    type: 'mill', name: 'Mill', icon: '🌬️', category: 'production', w: 2, d: 2, cost: 120, jobs: 2,
    needsRoad: true, needsWater: false,
    desc: 'Grinds 2 grain (wheat, barley or one of each) into 2 flour every 5s.',
    anim: 'Windmill sails spin while grinding and slow to a stop when idle.',
  },
  bakery: {
    type: 'bakery', name: 'Bakery', icon: '🥖', category: 'production', w: 2, d: 2, cost: 140, jobs: 2,
    needsRoad: true, needsWater: false,
    desc: 'Bread: 2 flour → 2 bread. Cake: 1 flour + 1 egg → 1 cake. Auto bakes cake when 2+ eggs are stored, otherwise bread.',
    anim: 'Oven glows, chimney smokes, baker rolls dough and the hanging sign sways.',
  },
  storage: {
    type: 'storage', name: 'Storage', icon: '📦', category: 'production', w: 2, d: 2, cost: 90, jobs: 0,
    needsRoad: true, needsWater: false,
    desc: 'Adds +90 storage capacity to every resource. Must be next to a road.',
    anim: 'Hoist pulley lifts sacks, flag waves.',
  },
  sheep_farm: {
    type: 'sheep_farm', name: 'Sheep Farm', icon: '🐑', category: 'livestock', w: 3, d: 3, cost: 130, jobs: 2,
    needsRoad: true, needsWater: true,
    desc: 'Raises 1 sheep every 11s for the slaughterhouse. Needs road and well coverage.',
    anim: 'Sheep graze and wander, trough water ripples, weather vane spins.',
  },
  cattle_farm: {
    type: 'cattle_farm', name: 'Cattle Farm', icon: '🐄', category: 'livestock', w: 3, d: 3, cost: 150, jobs: 2,
    needsRoad: true, needsWater: true,
    desc: 'Raises 1 head of cattle every 12.5s for the slaughterhouse. Needs road and well coverage.',
    anim: 'Cattle roam the pasture, barn vane turns, grass tufts sway.',
  },
  pig_farm: {
    type: 'pig_farm', name: 'Pig Farm', icon: '🐖', category: 'livestock', w: 3, d: 3, cost: 130, jobs: 2,
    needsRoad: true, needsWater: true,
    desc: 'Raises 1 pig every 11s for the slaughterhouse. Needs road and well coverage.',
    anim: 'Pigs root around the mud wallow, mud bubbles, pinwheel spins.',
  },
  slaughterhouse: {
    type: 'slaughterhouse', name: 'Slaughterhouse', icon: '🔪', category: 'livestock', w: 2, d: 2, cost: 150, jobs: 2,
    needsRoad: true, needsWater: false,
    desc: 'Turns 1 livestock animal (sheep, cattle or pig) into 2 meat every 5.5s.',
    anim: 'Cleaver chops, hanging cuts sway, steam rises while butchering.',
  },
  general_store: {
    type: 'general_store', name: 'General Store', icon: '🏪', category: 'markets', w: 2, d: 2, cost: 100, jobs: 1,
    needsRoad: true, needsWater: false,
    desc: 'Sells any stored goods at base price (1 item per 3.2s), always starting with the most plentiful goods.',
    anim: 'Bunting flutters, merchant waves, shoppers bustle, goods bob.',
  },
  meat_market: {
    type: 'meat_market', name: 'Meat Market', icon: '🥩', category: 'markets', w: 2, d: 2, cost: 110, jobs: 1,
    needsRoad: true, needsWater: false,
    desc: 'Sells meat for 10 coins each (1 every 2.4s). The best buyer for a slaughterhouse.',
    anim: 'Hanging cuts sway, brazier flame flickers, smoke rises, butcher waves.',
  },
  street_vendor: {
    type: 'street_vendor', name: 'Street Vendor', icon: '🛒', category: 'markets', w: 1, d: 1, cost: 45, jobs: 1,
    needsRoad: true, needsWater: false,
    desc: 'Tiny stall selling eggs, vegetables, bread or cake at 20% above base price (1 per 4.2s).',
    anim: 'Canopy pennants flutter, goods bob, vendor waves from behind the cart.',
  },
  community_market: {
    type: 'community_market', name: 'Community Market', icon: '🎪', category: 'markets', w: 3, d: 2, cost: 180, jobs: 2,
    needsRoad: true, needsWater: false,
    desc: 'Three busy stalls selling any goods at 25% above base price (1 per 2s).',
    anim: 'Maypole flag and bunting wave, awnings flap, vendors wave, shoppers circle.',
  },
};

export const ADDONS: Record<Exclude<AddonDef['type'], never>, AddonDef> = {
  coop: {
    type: 'coop', name: 'Chicken Coop', shortName: 'Coop', icon: '🐔', cost: 30, output: 'eggs', cycle: 8,
    desc: 'Produces 1 egg every 8s while the house has residents. Eggs go into cakes or to market.',
  },
  garden: {
    type: 'garden', name: 'Vegetable Garden', shortName: 'Garden', icon: '🥕', cost: 20, output: 'vegetables', cycle: 6.5,
    desc: 'Produces 1 vegetable every 6.5s while the house has residents.',
  },
  pig_stall: {
    type: 'pig_stall', name: 'Pig Stall', shortName: 'Pig Stall', icon: '🐖', cost: 35, output: 'pork', cycle: 9,
    desc: 'Produces 1 pork every 9s while the house has residents.',
  },
};
export const ADDON_ORDER: Array<keyof typeof ADDONS> = ['coop', 'garden', 'pig_stall'];

export const RESOURCES: ResourceDef[] = [
  { key: 'wheat', name: 'Wheat', icon: '🌾', group: 'grain' },
  { key: 'barley', name: 'Barley', icon: '🌿', group: 'grain' },
  { key: 'flour', name: 'Flour', icon: '🥣', group: 'grain' },
  { key: 'bread', name: 'Bread', icon: '🍞', group: 'food', basePrice: 6 },
  { key: 'cake', name: 'Cake', icon: '🎂', group: 'food', basePrice: 11 },
  { key: 'meat', name: 'Meat', icon: '🥩', group: 'food', basePrice: 9 },
  { key: 'eggs', name: 'Eggs', icon: '🥚', group: 'food', basePrice: 4 },
  { key: 'vegetables', name: 'Vegetables', icon: '🥕', group: 'food', basePrice: 4 },
  { key: 'pork', name: 'Pork', icon: '🥓', group: 'food', basePrice: 7 },
  { key: 'sheep', name: 'Sheep', icon: '🐑', group: 'livestock' },
  { key: 'cattle', name: 'Cattle', icon: '🐄', group: 'livestock' },
  { key: 'pigs', name: 'Pigs', icon: '🐖', group: 'livestock' },
  { key: 'wood', name: 'Wood', icon: '🪵', group: 'materials' },
  { key: 'stone', name: 'Stone', icon: '🪨', group: 'materials' },
  { key: 'berries', name: 'Berries', icon: '🫐', group: 'food', basePrice: 4 },
  { key: 'fish', name: 'Fish', icon: '🐟', group: 'food', basePrice: 5 },
];
export const RESOURCE_KEYS = RESOURCES.map((r) => r.key);
export const RES_BY_KEY: Record<ResourceKey, ResourceDef> = Object.fromEntries(
  RESOURCES.map((r) => [r.key, r]),
) as Record<ResourceKey, ResourceDef>;

export const MARKETS: Partial<Record<BuildingType, MarketDef>> = {
  general_store: {
    cycle: 3.2, multiplier: 1, sells: ['bread', 'cake', 'meat', 'eggs', 'vegetables', 'pork'],
    blurb: 'Any goods at base price',
  },
  meat_market: {
    cycle: 2.4, multiplier: 1.15, sells: ['meat'],
    blurb: 'Meat only, premium price',
  },
  street_vendor: {
    cycle: 4.2, multiplier: 1.2, sells: ['eggs', 'vegetables', 'bread', 'cake'],
    blurb: 'Small goods, +20% price',
  },
  community_market: {
    cycle: 2, multiplier: 1.25, sells: ['bread', 'cake', 'meat', 'eggs', 'vegetables', 'pork'],
    blurb: 'Any goods, +25% price',
  },
};

export const FARMS: Partial<Record<BuildingType, { output: ResourceKey; label: string }>> = {
  sheep_farm: { output: 'sheep', label: 'sheep' },
  cattle_farm: { output: 'cattle', label: 'cattle' },
  pig_farm: { output: 'pigs', label: 'pigs' },
};

export function marketPrice(type: BuildingType, item: ResourceKey): number {
  const md = MARKETS[type];
  const base = RES_BY_KEY[item].basePrice ?? 0;
  return Math.round(base * (md?.multiplier ?? 1));
}

export const BAKERY_MODE_LABEL: Record<BakeryMode, string> = {
  auto: 'Auto', bread: 'Bread', cake: 'Cake',
};

// ---------------------------------------------------------------- resource nodes (Phase 1)

export const NODE_ORDER: NodeType[] = ['forest', 'stone', 'berries', 'fish', 'game'];

export const NODE_DEFS: Record<NodeType, NodeDef> = {
  forest: {
    type: 'forest', name: 'Forest', icon: '🌲', resource: 'wood', yield: 2, cycle: 5, amount: 24, regrowEvery: 0,
    desc: 'A stand of trees. Lumber Camps fell it for wood; Forester Camps plant new forest.',
  },
  stone: {
    type: 'stone', name: 'Stone Outcrop', icon: '🪨', resource: 'stone', yield: 2, cycle: 6, amount: 20, regrowEvery: 0,
    desc: 'Weathered rock. Stonecutter Camps quarry it for stone.',
  },
  berries: {
    type: 'berries', name: 'Berry Bushes', icon: '🫐', resource: 'berries', yield: 1, cycle: 4, amount: 8, regrowEvery: 9,
    desc: 'Wild berry bushes. Gathering Huts pick them; the bushes regrow over time.',
  },
  fish: {
    type: 'fish', name: 'Fish Shoal', icon: '🐟', resource: 'fish', yield: 1, cycle: 5, amount: 8, regrowEvery: 11,
    desc: 'A spring-fed shoal. Fishing Huts net fish; the shoal restocks over time.',
  },
  game: {
    type: 'game', name: 'Game Pack', icon: '🐗', resource: 'meat', yield: 1, cycle: 4.5, amount: 8, regrowEvery: 12,
    desc: 'A pack of wild game — rabbits, turkeys or boars. Hunting Camps hunt it for meat; the pack regrows over time.',
  },
};

/** How many nodes the island scatters at the start of a new game on the Small (28×28) map. */
export const NODE_SCATTER: Record<NodeType, number> = { forest: 12, stone: 6, berries: 7, fish: 4, game: 5 };
/** A new node of a random type appears on a free tile every this many seconds of game time. */
export const NODE_RESPAWN_SECONDS = 60;
/** Node spawns pause while the map holds this many nodes (relative to its starting scatter). */
export const NODE_RESPAWN_CAP_MULT = 1.25;
/** Cells within this Chebyshev distance of the starter buildings stay free of nodes. */
export const NODE_STARTER_MARGIN = 2;

// ---------------------------------------------------------------- zones (Phase 1)

export const ZONE_ORDER: ZoneType[] = ['residential', 'woodcutting', 'reforestation', 'foraging', 'fishing', 'patrol'];

export const ZONE_DEFS: Record<ZoneType, ZoneDef> = {
  residential: {
    id: 'residential', name: 'Residential', icon: '🏘️', color: '#e8b04b',
    desc: 'Paint homes here: houses rise automatically on road-side 2x2 spots inside the zone that are within 6 tiles of a well (80 coins each).',
  },
  woodcutting: {
    id: 'woodcutting', name: 'Woodcutting', icon: '🪵', color: '#b9773a',
    desc: 'Mark forest to fell: a Lumber Camp whose own forest is exhausted looks for a new forest in a Woodcutting zone up to 12 tiles away.',
  },
  reforestation: {
    id: 'reforestation', name: 'Reforestation', icon: '🌱', color: '#5f9f58',
    desc: 'Plant here: Forester Camps plant new forest nodes on empty cells in a Reforestation zone up to 12 tiles away.',
  },
  foraging: {
    id: 'foraging', name: 'Foraging', icon: '🫐', color: '#a070c0',
    desc: 'Gathering ground: a Gathering Hut whose bushes were built over looks for new bushes in a Foraging zone up to 12 tiles away.',
  },
  fishing: {
    id: 'fishing', name: 'Fishing', icon: '🐟', color: '#5b93cc',
    desc: 'Fishing water: a Fishing Hut whose shoal was built over looks for new shoals in a Fishing zone up to 12 tiles away.',
  },
  patrol: {
    id: 'patrol', name: 'Patrol', icon: '🛡️', color: '#cc6152',
    desc: 'Patrol beat for the town watch: painted cells are reserved for guards and gatehouse patrols (light and heavy fortification arrive with walls in Phase 5).',
  },
};

// ---------------------------------------------------------------- territory parcels (Phase 1)

export const PARCEL_ORDER: ParcelId[] = ['north', 'east', 'south', 'west'];

export const PARCEL_DEFS: Record<ParcelId, ParcelDef> = {
  north: {
    id: 'north', name: 'North Ridge', icon: '🌲', cost: 110,
    nodes: [{ type: 'forest', at: 4 }, { type: 'forest', at: 9 }, { type: 'stone', at: 15 }, { type: 'berries', at: 21 }],
    desc: 'Survey the ridge along the north rim: +28 buildable tiles and 2 forest sites, a stone outcrop and berry bushes.',
  },
  east: {
    id: 'east', name: 'East Glebe', icon: '🪨', cost: 130,
    nodes: [{ type: 'stone', at: 4 }, { type: 'forest', at: 9 }, { type: 'stone', at: 15 }, { type: 'berries', at: 21 }],
    desc: 'Survey the glebe along the east rim: +28 buildable tiles, 2 stone outcrops, a forest site and berry bushes.',
  },
  south: {
    id: 'south', name: 'South Meadow', icon: '🫐', cost: 150,
    nodes: [{ type: 'berries', at: 5 }, { type: 'forest', at: 10 }, { type: 'berries', at: 16 }, { type: 'fish', at: 22 }],
    desc: 'Survey the meadow along the south rim: +28 buildable tiles, berry bushes, a forest site and a fish shoal.',
  },
  west: {
    id: 'west', name: 'West Croft', icon: '🌊', cost: 170,
    nodes: [{ type: 'forest', at: 5 }, { type: 'fish', at: 11 }, { type: 'forest', at: 16 }, { type: 'berries', at: 22 }],
    desc: 'Survey the croft along the west rim: +28 buildable tiles, 2 forest sites, a fish shoal and berry bushes.',
  },
};

/** True when (x, z) is one of the 28 rim cells of a surveyable parcel (not a corner). */
export function parcelAtCell(x: number, z: number): ParcelId | null {
  if (z === -1 && x >= 0 && x < GRID) return 'north';
  if (z === GRID && x >= 0 && x < GRID) return 'south';
  if (x === -1 && z >= 0 && z < GRID) return 'west';
  if (x === GRID && z >= 0 && z < GRID) return 'east';
  return null;
}

/** The grid cell of a parcel's bonus node / rim tile at offset `at` along its side. */
export function parcelCell(id: ParcelId, at: number): [number, number] {
  if (id === 'north') return [at, -1];
  if (id === 'east') return [GRID, at];
  if (id === 'south') return [at, GRID];
  return [-1, at];
}
