import { describe, expect, it } from 'vitest';
import { ROAD_E, ROAD_N, ROAD_S, ROAD_W, roadKind, roadMask } from '../src/render/roadShape';

function maskFrom(cells: Array<[number, number]>, gx: number, gz: number): number {
  const set = new Set(cells.map(([x, z]) => x + ',' + z));
  return roadMask(gx, gz, (x, z) => set.has(x + ',' + z));
}

describe('road shape recognition', () => {
  it('maps each neighbour direction to the right bit', () => {
    expect(maskFrom([[5, 4]], 5, 5)).toBe(ROAD_N);
    expect(maskFrom([[6, 5]], 5, 5)).toBe(ROAD_E);
    expect(maskFrom([[5, 6]], 5, 5)).toBe(ROAD_S);
    expect(maskFrom([[4, 5]], 5, 5)).toBe(ROAD_W);
    expect(maskFrom([], 5, 5)).toBe(0);
    expect(maskFrom([[5, 4], [6, 5], [5, 6], [4, 5]], 5, 5)).toBe(15);
  });

  it('classifies every single tile shape', () => {
    expect(roadKind(0)).toBe('isolated');
    for (const m of [ROAD_N, ROAD_E, ROAD_S, ROAD_W]) expect(roadKind(m)).toBe('end');
    expect(roadKind(ROAD_N | ROAD_S)).toBe('straight');
    expect(roadKind(ROAD_E | ROAD_W)).toBe('straight');
    for (const m of [ROAD_N | ROAD_E, ROAD_E | ROAD_S, ROAD_S | ROAD_W, ROAD_W | ROAD_N]) expect(roadKind(m)).toBe('corner');
    for (const m of [ROAD_N | ROAD_E | ROAD_S, ROAD_E | ROAD_S | ROAD_W, ROAD_S | ROAD_W | ROAD_N, ROAD_W | ROAD_N | ROAD_E]) expect(roadKind(m)).toBe('t');
    expect(roadKind(ROAD_N | ROAD_E | ROAD_S | ROAD_W)).toBe('cross');
  });

  it('turns an existing straight road into a T-junction when a parallel road is added beside it', () => {
    // vertical road along x=8, then a side road joins from the west at z=11
    const col: Array<[number, number]> = [[8, 10], [8, 11], [8, 12]];
    expect(roadKind(maskFrom(col, 8, 11))).toBe('straight');
    const withSide: Array<[number, number]> = [...col, [7, 11]];
    expect(maskFrom(withSide, 8, 11)).toBe(ROAD_N | ROAD_S | ROAD_W);
    expect(roadKind(maskFrom(withSide, 8, 11))).toBe('t');
    expect(roadKind(maskFrom(withSide, 7, 11))).toBe('end');
  });

  it('recognises a 4-way cross when two roads cross', () => {
    const grid: Array<[number, number]> = [];
    for (let z = 8; z <= 18; z++) grid.push([4, z]);
    for (let x = 1; x <= 8; x++) grid.push([x, 14]);
    expect(maskFrom(grid, 4, 14)).toBe(15);
    expect(roadKind(maskFrom(grid, 4, 14))).toBe('cross');
    expect(roadKind(maskFrom(grid, 4, 13))).toBe('straight');
    expect(roadKind(maskFrom(grid, 4, 18))).toBe('end');
    expect(roadKind(maskFrom(grid, 8, 14))).toBe('end');
  });

  it('forms a cross when a second parallel road joins a T-junction from the opposite side', () => {
    const base: Array<[number, number]> = [[5, 4], [5, 5], [5, 6], [6, 5]];
    expect(roadKind(maskFrom(base, 5, 5))).toBe('t');
    const crossed: Array<[number, number]> = [...base, [4, 5]];
    expect(roadKind(maskFrom(crossed, 5, 5))).toBe('cross');
  });

  it('matches the starter hamlet roads', () => {
    const roads = new Set<string>();
    for (let z = 11; z <= 18; z++) roads.add('12,' + z);
    for (let x = 13; x <= 15; x++) roads.add(x + ',15');
    const m = (gx: number, gz: number) => roadMask(gx, gz, (x, z) => roads.has(x + ',' + z));
    expect(m(12, 11)).toBe(ROAD_S);
    expect(roadKind(m(12, 11))).toBe('end');
    expect(m(12, 12)).toBe(ROAD_N | ROAD_S);
    expect(roadKind(m(12, 12))).toBe('straight');
    expect(m(12, 15)).toBe(ROAD_N | ROAD_S | ROAD_E);
    expect(roadKind(m(12, 15))).toBe('t');
    expect(m(13, 15)).toBe(ROAD_E | ROAD_W);
    expect(roadKind(m(13, 15))).toBe('straight');
    expect(m(15, 15)).toBe(ROAD_W);
    expect(roadKind(m(15, 15))).toBe('end');
  });
});
