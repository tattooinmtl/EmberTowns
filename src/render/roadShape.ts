/**
 * Road tile shape recognition.
 *
 * A road tile's model is chosen from which of its four direct neighbours are also roads:
 *   N = grid z-1, E = grid x+1, S = grid z+1, W = grid x-1
 * which matches world axes: model local +x points East and local +z points South (road roots are never rotated).
 */
export const ROAD_N = 1;
export const ROAD_E = 2;
export const ROAD_S = 4;
export const ROAD_W = 8;

export type RoadKind = 'isolated' | 'end' | 'straight' | 'corner' | 't' | 'cross';

/** Bitmask of the road neighbours around (gx, gz). */
export function roadMask(gx: number, gz: number, isRoad: (gx: number, gz: number) => boolean): number {
  let mask = 0;
  if (isRoad(gx, gz - 1)) mask |= ROAD_N;
  if (isRoad(gx + 1, gz)) mask |= ROAD_E;
  if (isRoad(gx, gz + 1)) mask |= ROAD_S;
  if (isRoad(gx - 1, gz)) mask |= ROAD_W;
  return mask;
}

/** Classify a road tile from its neighbour mask. */
export function roadKind(mask: number): RoadKind {
  const m = mask & 15;
  const n = (m & ROAD_N ? 1 : 0) + (m & ROAD_E ? 2 : 0) + (m & ROAD_S ? 4 : 0) + (m & ROAD_W ? 8 : 0);
  const count = ((n & 1) ? 1 : 0) + ((n & 2) ? 1 : 0) + ((n & 4) ? 1 : 0) + ((n & 8) ? 1 : 0);
  if (count === 0) return 'isolated';
  if (count === 1) return 'end';
  if (count === 2) {
    const ns = (m & (ROAD_N | ROAD_S)) === (ROAD_N | ROAD_S);
    const ew = (m & (ROAD_E | ROAD_W)) === (ROAD_E | ROAD_W);
    return ns || ew ? 'straight' : 'corner';
  }
  if (count === 3) return 't';
  return 'cross';
}
