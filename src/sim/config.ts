import type {
  AddonDef, BakeryMode, BuildingDef, BuildingType, CategoryId, MarketDef, ResourceDef, ResourceKey,
} from './types';

export const GRID = 28;
export const HALF_GRID = GRID / 2;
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
};

export const CATEGORIES: Array<{ id: CategoryId; name: string; icon: string }> = [
  { id: 'farming', name: 'Farming', icon: '🌾' },
  { id: 'production', name: 'Production', icon: '⚙️' },
  { id: 'livestock', name: 'Livestock', icon: '🐄' },
  { id: 'markets', name: 'Markets', icon: '🏪' },
  { id: 'town', name: 'Town', icon: '🏘️' },
  { id: 'roads', name: 'Roads & Walls', icon: '🧱' },
];

export const BUILD_ORDER: BuildingType[] = [
  'wheat_field', 'barley_field', 'well',
  'mill', 'bakery', 'storage',
  'sheep_farm', 'cattle_farm', 'pig_farm', 'slaughterhouse',
  'general_store', 'meat_market', 'street_vendor', 'community_market',
  'house', 'school', 'park', 'town_hall',
  'road', 'wall', 'gatehouse',
];

export const BUILDING_DEFS: Record<BuildingType, BuildingDef> = {
  road: {
    type: 'road', name: 'Road', icon: '🛣️', category: 'roads', w: 1, d: 1, cost: 4, jobs: 0,
    needsRoad: false, needsWater: false,
    desc: 'Packed dirt road. Click or drag to paint a road; every road-side building gets a connector path so villagers can walk to work, school and the park, and carts can haul goods.',
    anim: 'Villagers, children and produce carts travel along connected dirt roads and their connector paths.',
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
