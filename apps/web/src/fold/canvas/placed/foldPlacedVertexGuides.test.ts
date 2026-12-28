import { expect, it } from 'vitest';
import type { Point } from '../../../lib/geometry';
import type { SheetPoint } from '../../document/foldSequenceDocument';
import type { FoldPickIndex } from '../foldPicking';
import type { FoldPlacedMap } from './foldPlacedMap';
import { foldPlacedVertexGuides } from './foldPlacedVertexGuides';

it('stops the crease at the flap edge and leaves a gap where standing paper covers the spread flap', () => {
  const rectangle = (left: number, right: number): Point[] => [
    { x: left, y: 0 },
    { x: right, y: 0 },
    { x: right, y: 1 },
    { x: left, y: 1 },
  ];
  // Two pocket walls, another face in the same plane, then a narrow wall in front.
  const rings = [rectangle(0, 0.5), rectangle(0, 0.5), rectangle(0.5, 1), rectangle(0.213, 0.217)];
  const index = {
    scene: {
      lineage: [8, 12, 16, 18].map((id) => ({ id })),
      face_transforms: rings.map(() => [1, 0, 0, 0, 1, 0]),
      faces: rings.map((outline) => ({ outline })),
    },
  } as unknown as FoldPickIndex;
  const map = {
    planes: 2,
    planeFaces: (plane: number) => (plane === 0 ? [0, 1, 2] : [3]),
    faceRing: (face: number) => rings[face]!.map((p) => [p.x, p.y]),
    sheetOn: (_face: number, [x, y]: SheetPoint) => ({ x, y: y + 0.1 }),
    visibleOn: (face: number, [x]: SheetPoint) => face === 0 && (x < 0.213 || x > 0.217),
  } as unknown as FoldPlacedMap;
  const line = [
    { x: 0.1, y: 0.5 },
    { x: 1, y: 0.5 },
  ] as const;
  const picture = foldPlacedVertexGuides(index, map, [8, 12], [{ line, letter: 'valley' }], null);
  expect(picture.creases).toHaveLength(2);
  for (const [i, expected] of [
    [0.1, 0.213],
    [0.217, 0.5],
  ].entries()) {
    const {
      line: [from, to],
      letter,
    } = picture.creases[i]!;
    expect(letter).toBe('valley');
    expect(from.x).toBeCloseTo(expected[0]!, 9);
    expect(to.x).toBeCloseTo(expected[1]!, 9);
    expect(from.y).toBeCloseTo(0.6, 9);
    expect(to.y).toBeCloseTo(0.6, 9);
  }
});
