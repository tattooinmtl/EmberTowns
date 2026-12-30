export type BuildingType =
  | 'road' | 'wall' | 'gatehouse' | 'house' | 'town_hall' | 'school' | 'park'
  | 'wheat_field' | 'barley_field' | 'well'
  | 'mill' | 'bakery' | 'storage'
  | 'sheep_farm' | 'cattle_farm' | 'pig_farm' | 'slaughterhouse'
  | 'general_store' | 'meat_market' | 'street_vendor' | 'community_market';

export type CategoryId = 'farming' | 'production' | 'livestock' | 'markets' | 'town' | 'roads';
export type Rot = 0 | 1 | 2 | 3;

export type ResourceKey =
  | 'wheat' | 'barley' | 'flour' | 'bread' | 'cake'
  | 'meat' | 'eggs' | 'vegetables' | 'pork'
  | 'sheep' | 'cattle' | 'pigs';

export type AddonType = 'none' | 'coop' | 'garden' | 'pig_stall';
export type BuiltAddon = Exclude<AddonType, 'none'>;
export type BakeryMode = 'auto' | 'bread' | 'cake';
export type RecipeKey = ResourceKey | 'mixed' | '';
export type StatusTone = 'ok' | 'idle' | 'blocked';

export interface BuildingDef {
  type: BuildingType;
  name: string;
  icon: string;
  category: CategoryId;
  w: number;
  d: number;
  cost: number;
  jobs: number;
  needsRoad: boolean;
  needsWater: boolean;
  unique?: boolean;
  desc: string;
  anim: string;
}

export interface AddonDef {
  type: BuiltAddon;
  name: string;
  shortName: string;
  icon: string;
  cost: number;
  output: ResourceKey;
  cycle: number;
  desc: string;
}

export interface ResourceDef {
  key: ResourceKey;
  name: string;
  icon: string;
  group: 'grain' | 'food' | 'livestock';
  basePrice?: number;
}

export interface MarketDef {
  cycle: number;
  sells: ResourceKey[];
  multiplier: number;
  blurb: string;
}

export interface CellRef {
  x: number;
  z: number;
}

export type VillagerAge = 'adult' | 'child';

export interface Villager {
  id: string;
  name: string;
  age: VillagerAge;
  /** House this villager lives in. */
  homeId: string;
  /** Workplace for adults, school for children, or null when unassigned. */
  placeId: string | null;
}

export interface Building {
  id: string;
  type: BuildingType;
  gx: number;
  gz: number;
  rot: Rot;
  /** Rotated footprint width/depth in tiles. */
  w: number;
  d: number;
  addon: AddonType;
  bakeryMode: BakeryMode;
  progress: number;
  pending: boolean;
  active: boolean;
  status: string;
  tone: StatusTone;
  staff: number;
  roadOk: boolean;
  waterOk: boolean;
  residents: number;
  residentTimer: number;
  leaveTimer: number;
  recipe: RecipeKey;
  cycles: number;
  totalProduced: number;
  totalSold: number;
  income: number;
  supplied: number;
  starter: boolean;
  /** Road tile this building's connector path joins, or null when not road-connected. */
  roadLink: CellRef | null;
  /** Children attending lessons when this building is a school. */
  pupils: number;
}

export interface GoalState {
  id: string;
  title: string;
  hint: string;
  done: boolean;
}

export interface SimEvent {
  type: 'goal' | 'toast' | 'built' | 'removed' | 'sold' | 'tax';
  text?: string;
  tone?: 'ok' | 'info' | 'warn';
  id?: string;
  amount?: number;
}

export interface Snapshot {
  coins: number;
  time: number;
  day: number;
  clock: string;
  pop: number;
  capacity: number;
  jobs: number;
  staffRatio: number;
  cap: number;
  resources: Record<ResourceKey, number>;
  water: { required: number; covered: number };
  speed: number;
  paused: boolean;
  soldTotal: number;
  /** Adult villagers able to work. */
  workers: number;
  /** Children living in town. */
  children: number;
  /** Children seated in a school. */
  pupils: number;
  villagers: Villager[];
  goals: GoalState[];
  buildings: Building[];
}
