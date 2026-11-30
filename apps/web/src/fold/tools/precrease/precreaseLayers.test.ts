import { describe, expect, it } from 'vitest';
import type { FoldCrossSection, FoldCrossSectionRow } from '../../engine/foldEngineWire';
import { FOLD_TOP_FLAP, type FoldToolSeed } from '../foldToolState';
import {
  choosesLayers,
  chosenRows,
  extentStretch,
  layerOfRow,
  offeredRows,
  toggledFlapLayers,
  toggledLayer,
} from './precreaseLayers';

const row = (faces: number[], spans: [number, number][], flap: number, crossed = true): FoldCrossSectionRow => ({
  faces,
  spans,
  flap,
  witness: [faces[0]! / 10, 0.5],
  crossed,
});

/**
 * Four rows along a line 1 long: a two-layer flap across all of it (flap 0),
 * a layer of flap 1 across its second half, and a layer the line only runs
 * along (flap 1).
 */
const section: Pick<FoldCrossSection, 'rows' | 'from' | 'to'> = {
  from: { x: 0, y: 0 },
  to: { x: 1, y: 0 },
  rows: [row([1], [[0, 1]], 0), row([2], [[0, 1]], 0), row([3], [[0.5, 1]], 1), row([4, 5], [[0, 1]], 1, false)],
};

const layers = (...rows: number[]): FoldToolSeed => ({ scope: 'layers', layers: rows.map((r) => layerOfRow(section.rows[r]!)) });

describe('a precrease through chosen layers', () => {
  it('chooses layers once the folder picks layers or a depth; the default carries', () => {
    expect(choosesLayers('precrease', layers(0))).toBe(true);
    expect(choosesLayers('precrease', { scope: 'depth' })).toBe(true);
    expect(choosesLayers('precrease', FOLD_TOP_FLAP)).toBe(false);
    expect(choosesLayers('precrease', { scope: 'flaps' })).toBe(false);
    expect(choosesLayers('precrease', { scope: 'all' })).toBe(false);
    expect(choosesLayers('valley', layers(0))).toBe(false);
  });

  it('offers only the rows the line crosses, within the extent when there is one', () => {
    expect(offeredRows(section, null)).toEqual([true, true, true, false]);
    // A pinch at a quarter of the way along misses flap 1's layer.
    const pinch = extentStretch(section, { kind: 'pinch', at: { x: 0.25, y: 0.3 }, length: 0.1 });
    expect(pinch).toEqual([0.2, 0.3]);
    expect(offeredRows(section, pinch)).toEqual([true, true, false, false]);
    // A segment that only touches it at its start does not cross it either.
    const segment = extentStretch(section, { kind: 'segment', from: { x: 0.5, y: 0 }, to: { x: 0.1, y: 0 } });
    expect(segment).toEqual([0.1, 0.5]);
    expect(offeredRows(section, segment)).toEqual([true, true, false, false]);
  });

  it('toggles a row, and goes back to the default when the last is let go', () => {
    const one = toggledLayer(FOLD_TOP_FLAP, layerOfRow(section.rows[0]!));
    expect(one).toEqual(layers(0));
    const two = toggledLayer(one, layerOfRow(section.rows[2]!));
    expect(two).toEqual(layers(0, 2));
    expect(toggledLayer(two, layerOfRow(section.rows[0]!))).toEqual(layers(2));
    expect(toggledLayer(layers(2), layerOfRow(section.rows[2]!))).toBe(FOLD_TOP_FLAP);
  });

  it('toggles a flap’s chip as every layer of it the line crosses', () => {
    const offered = offeredRows(section, null);
    expect(toggledFlapLayers(FOLD_TOP_FLAP, section, 0, offered)).toEqual(layers(0, 1));
    // A flap partly chosen gets the rest; one wholly chosen is let go.
    expect(toggledFlapLayers(layers(1), section, 0, offered)).toEqual(layers(1, 0));
    expect(toggledFlapLayers(layers(0, 1, 2), section, 0, offered)).toEqual(layers(2));
    expect(toggledFlapLayers(layers(0, 1), section, 0, offered)).toBe(FOLD_TOP_FLAP);
    // Flap 1's layer the line only runs along is never chosen.
    expect(toggledFlapLayers(FOLD_TOP_FLAP, section, 1, offered)).toEqual(layers(2));
  });

  it('reads the rows chosen and creased: a join on the line creases its partner too', () => {
    // Row 0 chosen; the engine creased faces 1 and 2 — row 1 joined to it.
    expect(chosenRows(section, layers(0), [1, 2])).toEqual({ chosen: [0], creased: [0, 1] });
    // Before the engine answers, the chosen rows read as creased.
    expect(chosenRows(section, layers(2), null)).toEqual({ chosen: [2], creased: [2] });
    // A depth names no rows of its own: what it creases reads as chosen.
    const depth: FoldToolSeed = { scope: 'depth', at: [0.1, 0.5], scene: { x: 0.1, y: 0.5 }, choice: 1 };
    expect(chosenRows(section, depth, [1, 2])).toEqual({ chosen: [0, 1], creased: [0, 1] });
    expect(chosenRows(section, FOLD_TOP_FLAP, [1, 2])).toEqual({ chosen: [], creased: [0, 1] });
  });
});
