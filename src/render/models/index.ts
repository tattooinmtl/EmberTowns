import type { BuildingType } from '../../sim/types';
import type { ModelHandle } from './base';
import {
  createGatehouse, createHouse, createRoad, createStorage, createTownHall, createWall, createWell,
} from './civic';
import { createPark, createSchool } from './townlife';
import { createCattleFarm, createField, createMill, createPigFarm, createSheepFarm } from './agriculture';
import {
  createBakery, createCommunityMarket, createGeneralStore, createMeatMarket, createSlaughterhouse, createStreetVendor,
} from './urban';
import {
  createFishingHut, createForesterCamp, createGatheringHut, createHuntingCamp, createLumberCamp, createManor, createNodeModel,
  createPavedRoad, createStonecutterCamp,
} from './foundation';

export interface CampModelOpts {
  /** Show the corner resource decoration (default true); false is the bare base camp. */
  hasResource?: boolean;
  /** Game pack species shown in the hunting camp pen: 0 rabbit, 1 turkey, 2 boar. */
  species?: number;
}

export type { ModelHandle } from './base';
export { createNodeModel, type NodeModelHandle } from './foundation';

/** Create the procedural low-poly model (with its animation handle) for a building type. */
export function createBuildingModel(type: BuildingType, seed = 1, variant = -1, camp: CampModelOpts = {}): ModelHandle {
  const has = camp.hasResource !== false;
  const species = camp.species ?? 0;
  switch (type) {
    // roads take their neighbour bitmask as the variant so the tile shape matches its connections
    case 'road': return createRoad(seed, variant < 0 ? undefined : variant);
    case 'paved_road': return createPavedRoad(seed, variant < 0 ? undefined : variant);
    case 'lumber_camp': return createLumberCamp(seed, has);
    case 'stonecutter_camp': return createStonecutterCamp(seed, has);
    case 'forester_camp': return createForesterCamp(seed);
    case 'gathering_hut': return createGatheringHut(seed, has);
    case 'fishing_hut': return createFishingHut(seed, has);
    case 'hunting_camp': return createHuntingCamp(seed, species, has);
    case 'manor': return createManor(seed);
    case 'wall': return createWall(seed);
    case 'gatehouse': return createGatehouse(seed);
    case 'well': return createWell(seed);
    case 'house': return createHouse(seed);
    case 'town_hall': return createTownHall(seed);
    case 'school': return createSchool(seed);
    case 'park': return createPark(seed);
    case 'storage': return createStorage(seed);
    case 'wheat_field': return createField('wheat_field', seed);
    case 'barley_field': return createField('barley_field', seed);
    case 'mill': return createMill(seed);
    case 'sheep_farm': return createSheepFarm(seed);
    case 'cattle_farm': return createCattleFarm(seed);
    case 'pig_farm': return createPigFarm(seed);
    case 'bakery': return createBakery(seed);
    case 'slaughterhouse': return createSlaughterhouse(seed);
    case 'general_store': return createGeneralStore(seed);
    case 'meat_market': return createMeatMarket(seed);
    case 'street_vendor': return createStreetVendor(seed);
    case 'community_market': return createCommunityMarket(seed);
  }
}

/** List of building types; used by tools and tests to confirm every type has a model. */
export const ALL_BUILDING_TYPES: BuildingType[] = [
  'road', 'paved_road', 'wall', 'gatehouse', 'house', 'town_hall', 'school', 'park', 'manor',
  'wheat_field', 'barley_field', 'well',
  'mill', 'bakery', 'storage', 'sheep_farm', 'cattle_farm', 'pig_farm', 'slaughterhouse',
  'lumber_camp', 'stonecutter_camp', 'forester_camp', 'gathering_hut', 'fishing_hut', 'hunting_camp',
  'general_store', 'meat_market', 'street_vendor', 'community_market',
];
