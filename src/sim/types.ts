export type BuildingType =
  | 'road' | 'paved_road' | 'wall' | 'gatehouse' | 'house' | 'town_hall' | 'school' | 'park' | 'manor'
  | 'wheat_field' | 'barley_field' | 'well'
  | 'mill' | 'bakery' | 'storage'
  | 'sheep_farm' | 'cattle_farm' | 'pig_farm' | 'slaughterhouse'
  | 'lumber_camp' | 'stonecutter_camp' | 'forester_camp' | 'gathering_hut' | 'fishing_hut' | 'hunting_camp'
  | 'general_store' | 'meat_market' | 'street_vendor' | 'community_market';

export type CategoryId = 'farming' | 'extraction' | 'production' | 'livestock' | 'markets' | 'town' | 'roads' | 'zones' | 'land';
export type Rot = 0 | 1 | 2 | 3;

export type ResourceKey =
  | 'wheat' | 'barley' | 'flour' | 'bread' | 'cake'
  | 'meat' | 'eggs' | 'vegetables' | 'pork'
  | 'sheep' | 'cattle' | 'pigs'
  | 'wood' | 'stone' | 'berries' | 'fish';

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
  /** Extraction camps must be placed so their footprint covers a resource node of this type. */
  needsNode?: NodeType;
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
  group: 'grain' | 'food' | 'livestock' | 'materials';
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
  /** True when the linked road tile is a paved road (+10% growth for houses). */
  pavedRoad: boolean;
  /** True when the house was raised automatically by a residential zone. */
  zoned: boolean;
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
  /** Resource node this camp is bound to (camps harvest only their bound node), or null. */
  nodeId: string | null;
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

// ---------------------------------------------------------------- zones, nodes, parcels

export type ZoneType = 'residential' | 'woodcutting' | 'reforestation' | 'foraging' | 'fishing' | 'patrol';

export interface ZoneDef {
  id: ZoneType;
  name: string;
  icon: string;
  /** Overlay / swatch colour. */
  color: string;
  /** Short one-line description used on the card and in the tool hint. */
  desc: string;
}

export interface ZoneCell {
  x: number;
  z: number;
  zone: ZoneType;
}

export type NodeType = 'forest' | 'stone' | 'berries' | 'fish' | 'game';

/** Game pack species stored on a `game` node's `variant`. */
export const GAME_SPECIES = ['rabbit', 'turkey', 'boar'] as const;

export interface NodeDef {
  type: NodeType;
  name: string;
  icon: string;
  /** Resource produced when harvested. */
  resource: ResourceKey;
  /** Units produced (and taken from the node) per work cycle. */
  yield: number;
  /** Seconds per work cycle for a camp harvesting this node. */
  cycle: number;
  /** Starting (and maximum) amount stored on the node. */
  amount: number;
  /** Seconds to regenerate 1 unit; 0 means the node never regrows and is removed when depleted. */
  regrowEvery: number;
  desc: string;
}

export interface ResourceNode {
  id: string;
  type: NodeType;
  gx: number;
  gz: number;
  amount: number;
  max: number;
  regrowTimer: number;
  /** Species index (GAME_SPECIES) for `game` nodes; undefined for other types. */
  variant?: number;
}

export type ParcelId = 'north' | 'east' | 'south' | 'west';

export interface ParcelDef {
  id: ParcelId;
  name: string;
  icon: string;
  cost: number;
  /** Bonus resource nodes revealed when the parcel is surveyed. */
  nodes: Array<{ type: NodeType; at: number }>;
  desc: string;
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
  nodes: ResourceNode[];
  zones: ZoneCell[];
  zoneCounts: Record<ZoneType, number>;
  parcels: Record<ParcelId, boolean>;
  manor: { radius: number; houses: number; houseIds: string[] };
  /** Map edge length in tiles (28, 44 or 64). */
  grid: number;
  /** Seconds of game time until the next resource node spawns. */
  nodeSpawnIn: number;
}
