import { describe, expect, it } from 'vitest';
import type {
  FoldCrossSection,
  FoldCrossSectionRow,
  FoldLayerGroup,
  FoldLayerJoin,
} from '../../engine/foldEngineWire';
import { FOLD_TOP_FLAP, type FoldToolSeed } from '../foldToolState';
import {
  choosesLayers,
  chosenRows,
  extentStretch,
  flapLayerRows,
  hoveredLayerPick,
  layerOfRow,
  layerPicks,
  offeredRows,
  picksLayers,
  toggledRows,
} from './precreaseLayers';

const row = (
  faces: number[],
  spans: [number, number][],
  flap: number,
  crossed = true,
  creased = false
): FoldCrossSectionRow => ({
  faces,
  spans,
  flap,
  witness: [faces[0]! / 10, 0.5],
  crossed,
  creased,
});

/**
 * Four rows along a line 1 long: a two-layer flap across all of it (flap 0),
 * a layer of flap 1 across its second half, and a layer the line only runs
 * along (flap 1).
 */
const section: Pick<FoldCrossSection, 'rows' | 'from' | 'to'> = {
  from: { x: 0, y: 0 },
  to: { x: 1, y: 0 },
  rows: [
    row([1], [[0, 1]], 0),
    row([2], [[0, 1]], 0),
    row([3], [[0.5, 1]], 1),
    row([4, 5], [[0, 1]], 1, false),
  ],
};

const layers = (...rows: number[]): FoldToolSeed => ({
  scope: 'layers',
  layers: rows.map((r) => layerOfRow(section.rows[r]!)),
});

const first = { kind: 'free', pane: 'folded', scene: { x: 0, y: 0 }, sheet: [0.5, 0.5] } as const;
const placed = {
  ...first,
  placed: { plane: 1, on: [0.75, 0.5] as [number, number], seen: 'front' as const },
};
const flat = { tool: 'precrease', picks: [first] } as const;

describe('a precrease through chosen layers', () => {
  it('chooses layers once the folder picks layers or a depth; the default carries', () => {
    expect(choosesLayers(flat, layers(0))).toBe(true);
    expect(choosesLayers(flat, { scope: 'depth' })).toBe(true);
    expect(choosesLayers(flat, FOLD_TOP_FLAP)).toBe(false);
    expect(choosesLayers(flat, { scope: 'flaps' })).toBe(false);
    expect(choosesLayers(flat, { scope: 'all' })).toBe(false);
    expect(choosesLayers({ tool: 'valley', picks: [first] }, layers(0))).toBe(false);
  });

  it('is flat paper’s alone: on a 3D state a pick is carried, and the Layers section picks flaps', () => {
    expect(choosesLayers({ tool: 'precrease', picks: [placed] }, layers(0))).toBe(false);
    expect(choosesLayers({ tool: 'precrease', picks: [placed] }, { scope: 'depth' })).toBe(false);
    expect(picksLayers({ tool: 'precrease', picks: [first] })).toBe(true);
    expect(picksLayers({ tool: 'precrease', picks: [] })).toBe(true);
    expect(picksLayers({ tool: 'precrease', picks: [placed] })).toBe(false);
    expect(picksLayers({ tool: 'valley', picks: [first] })).toBe(false);
  });

  it('offers only the rows the line crosses, within the extent when there is one', () => {
    expect(offeredRows(section, null)).toEqual([true, true, true, false]);
    // A pinch at a quarter of the way along misses flap 1's layer.
    const pinch = extentStretch(section, { kind: 'pinch', at: { x: 0.25, y: 0.3 }, length: 0.1 });
    expect(pinch).toEqual([0.2, 0.3]);
    expect(offeredRows(section, pinch)).toEqual([true, true, false, false]);
    // A segment that only touches it at its start does not cross it either.
    const segment = extentStretch(section, {
      kind: 'segment',
      from: { x: 0.5, y: 0 },
      to: { x: 0.1, y: 0 },
    });
    expect(segment).toEqual([0.1, 0.5]);
    expect(offeredRows(section, segment)).toEqual([true, true, false, false]);
  });

  it('offers a layer creased along the line already, and its flap’s chip takes it with the rest (owner request, 2026-12-11)', () => {
    // Flap 1 is two layers: one the line crosses, one it runs along an earlier precrease of.
    // A third layer only runs along the line at a folded edge.
    const creased: Pick<FoldCrossSection, 'rows' | 'from' | 'to'> = {
      from: { x: 0, y: 0 },
      to: { x: 1, y: 0 },
      rows: [
        row([1], [[0, 0.4]], 0),
        row([2], [[0.4, 1]], 1),
        row([3, 4], [[0.4, 1]], 1, false, true),
        row([5], [[0, 1]], 1, false),
      ],
    };
    expect(offeredRows(creased, null)).toEqual([true, true, true, false]);
    const picks = layerPicks(creased, null, offeredRows(creased, null));
    expect(picks.map((pick) => pick.rows)).toEqual([[0], [1], [2], []]);
    expect(flapLayerRows(creased, 1, picks)).toEqual([1, 2]);
    // The engine's groups name it by the faces that turn about its crease.
    const grouped = layerPicks(
      creased,
      [
        { faces: [1], joins: [] },
        { faces: [2], joins: [] },
        { faces: [4], joins: [] },
      ],
      offeredRows(creased, null)
    );
    expect(grouped[2]).toEqual({ rows: [2], faces: [4], joins: [] });
    expect(flapLayerRows(creased, 1, grouped)).toEqual([1, 2]);
    // Within an extent, only where it meets the line.
    expect(offeredRows(creased, [0.1, 0.3])).toEqual([true, false, false, false]);
  });

  it('toggles rows picked as one, and goes back to the default when the last is let go', () => {
    const one = toggledRows(FOLD_TOP_FLAP, section, [0]);
    expect(one).toEqual(layers(0));
    const two = toggledRows(one, section, [2]);
    expect(two).toEqual(layers(0, 2));
    expect(toggledRows(two, section, [0])).toEqual(layers(2));
    expect(toggledRows(layers(2), section, [2])).toBe(FOLD_TOP_FLAP);
    // Rows picked as one: all taken while any is not, all let go once all are.
    expect(toggledRows(layers(1), section, [0, 1])).toEqual(layers(1, 0));
    expect(toggledRows(layers(0, 1, 2), section, [0, 1])).toEqual(layers(2));
    expect(toggledRows(FOLD_TOP_FLAP, section, [])).toBe(FOLD_TOP_FLAP);
  });

  it('picks each row the line crosses alone while the engine’s groups are on their way', () => {
    const picks = layerPicks(section, null, offeredRows(section, null));
    expect(picks.map((pick) => pick.rows)).toEqual([[0], [1], [2], []]);
    expect(picks[3]).toEqual({ rows: [], faces: [], joins: [] });
    // A chip takes every layer of its flap the line crosses; flap 1's layer it only runs along is never chosen.
    expect(flapLayerRows(section, 0, picks)).toEqual([0, 1]);
    expect(flapLayerRows(section, 1, picks)).toEqual([2]);
  });

  it('picks the layers a fold the line crosses joins as one, and lights only what that pick creases', () => {
    const bend: FoldLayerJoin = {
      edge: 7,
      from: { x: 0.5, y: 0 },
      to: { x: 0.5, y: 1 },
      sheet: [
        [0.5, 0],
        [0.5, 1],
      ],
    };
    // Rows 0 and 2 are one piece folded where the line crosses; row 1 is on its own.
    const groups: FoldLayerGroup[] = [
      { faces: [1, 3], joins: [bend] },
      { faces: [2], joins: [] },
    ];
    const picks = layerPicks(section, groups, offeredRows(section, null));
    expect(picks.map((pick) => pick.rows)).toEqual([[0, 2], [1], [0, 2], []]);
    expect(picks[0]).toEqual({ rows: [0, 2], faces: [1, 3], joins: [bend] });
    // Picking either selects both; picking it again lets both go.
    const both = toggledRows(FOLD_TOP_FLAP, section, picks[2]!.rows);
    expect(both).toEqual(layers(0, 2));
    expect(toggledRows(both, section, picks[0]!.rows)).toBe(FOLD_TOP_FLAP);
    // Flap 0's chip brings flap 1's layer joined to it.
    expect(flapLayerRows(section, 0, picks)).toEqual([0, 1, 2]);
    // The row under the pointer lights its group's faces, not its whole flap; a chip lights its rows' groups.
    expect(hoveredLayerPick(section, picks, { row: 1, flap: null })).toEqual({
      rows: [1],
      faces: [2],
      joins: [],
    });
    expect(hoveredLayerPick(section, picks, { row: null, flap: 0 })).toEqual({
      rows: [0, 1, 2],
      faces: [1, 3, 2],
      joins: [bend],
    });
    expect(hoveredLayerPick(section, picks, { row: null, flap: null })).toBeNull();
  });

  it('reads the rows chosen and creased: a join on the line creases its partner too', () => {
    // Row 0 chosen; the engine creased faces 1 and 2 — row 1 joined to it.
    expect(chosenRows(section, layers(0), [1, 2])).toEqual({ chosen: [0], creased: [0, 1] });
    // Before the engine answers, the chosen rows read as creased.
    expect(chosenRows(section, layers(2), null)).toEqual({ chosen: [2], creased: [2] });
    // A depth names no rows of its own: what it creases reads as chosen.
    const depth: FoldToolSeed = {
      scope: 'depth',
      at: [0.1, 0.5],
      scene: { x: 0.1, y: 0.5 },
      choice: 1,
    };
    expect(chosenRows(section, depth, [1, 2])).toEqual({ chosen: [0, 1], creased: [0, 1] });
    expect(chosenRows(section, FOLD_TOP_FLAP, [1, 2])).toEqual({ chosen: [], creased: [0, 1] });
  });
});
