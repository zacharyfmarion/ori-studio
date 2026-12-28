import { describe, expect, it } from 'vitest';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import { layerOrderSceneRelations } from '../../layer-order/engine/layerOrderSceneRelations';
import { relationsHeldBy, sameRelations, shownOrderRecord } from './heldOrder';

/**
 * Three faces of a 4-wide strip folded in a Z: face 0 (x 0..1) at the
 * bottom, face 1 (x 1..3) over it, face 2 (x 3..4) on top, the middle face
 * showing its back. Stacked on two spots.
 */
function zScene(
  flipped = false
): Pick<OristudioCpFoldedPaperScene, 'faces' | 'subfaces' | 'sheet_points' | 'flipped'> {
  const face = (points: number[], frontUp: boolean) => ({
    outline: [],
    points,
    front_up: frontUp,
    edges: [],
  });
  return {
    flipped,
    sheet_points: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 3, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 1 },
      { x: 3, y: 1 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
    faces: [
      face([0, 1, 6, 7], !flipped),
      face([1, 2, 5, 6], flipped),
      face([2, 3, 4, 5], !flipped),
    ],
    subfaces: [
      { polygon: [], faces_top_to_bottom: flipped ? [0, 1, 2] : [2, 1, 0] },
      { polygon: [], faces_top_to_bottom: flipped ? [0, 1] : [1, 0] },
    ],
  };
}

describe('the order shown, carried onto another face', () => {
  it('swaps every pair for a face across the paper, and leaves them for one on the same side', () => {
    const relations = new Uint32Array([2, 1, 2, 0, 1, 0]);
    expect(relationsHeldBy(relations, false)).toBe(relations);
    expect(Array.from(relationsHeldBy(relations, true))).toEqual([1, 2, 0, 2, 0, 1]);
  });

  it('compares relations as pairs, whatever their order, each the same way up', () => {
    const a = new Uint32Array([2, 1, 2, 0]);
    expect(sameRelations(a, new Uint32Array([2, 0, 2, 1]))).toBe(true);
    expect(sameRelations(a, new Uint32Array([1, 2, 2, 0]))).toBe(false);
    expect(sameRelations(a, new Uint32Array([2, 1]))).toBe(false);
  });

  it('names the order a scene shows as a record of no constraints, by the paper', () => {
    const record = shownOrderRecord(zScene());
    expect(record?.constraints).toEqual([]);
    // Faces by their centroid and area on the paper, in the order first named.
    expect(record?.faces).toEqual([
      { at: [3.5, 0.5], area: 1 },
      { at: [2, 0.5], area: 2 },
      { at: [0.5, 0.5], area: 1 },
    ]);
    // Each pair once, the upper first, with FOLD's sign: on the lower face's
    // front side when the lower face shows its front to this pass's viewer.
    expect(record?.order).toEqual([
      [0, 1, -1],
      [0, 2, 1],
      [1, 2, 1],
    ]);
  });

  it('names the same order from the back, as the paper names it', () => {
    const front = shownOrderRecord(zScene());
    const back = shownOrderRecord(zScene(true));
    const pairs = (record: typeof front) =>
      (record?.order ?? []).map(([f, g, sign]) => {
        const name = (i: number) => (record?.faces[i]?.at ?? []).join(',');
        return [name(f), name(g), sign] as const;
      });
    // The same pairs, each read from the other face first: the sign of g against f.
    const flipped = pairs(back).map(([f, g, sign]) => `${f}|${g}|${sign}`);
    expect(flipped).toHaveLength(3);
    // Read from the front, 3.5 lies on the back of 2's face and on the front of 0.5's.
    expect(pairs(front)).toContainEqual(['3.5,0.5', '2,0.5', -1]);
    // The back pass stacks 0.5 on top: on 2's face's front side, which faces that viewer there.
    expect(pairs(back)).toContainEqual(['0.5,0.5', '2,0.5', 1]);
    expect(layerOrderSceneRelations(zScene(true))).toEqual(layerOrderSceneRelations(zScene()));
  });

  it('names nothing without the paper’s points, or with nothing stacked', () => {
    expect(shownOrderRecord({ ...zScene(), sheet_points: [] })).toBeNull();
    expect(shownOrderRecord({ ...zScene(), subfaces: [] })).toBeNull();
  });
});
