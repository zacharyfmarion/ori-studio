import { describe, expect, it } from 'vitest';
import { withJoinedOutlines, withOutlinesOverLayers } from './layerOutlines';
import type { PaperItem, PaperLineItem, PaperScene, ScenePoint } from './paperScene';
import { face, line, markup, sceneOf } from './paperScene.fixtures';

const rect = (x0: number, y0: number, x1: number, y1: number): ScenePoint[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/**
 * A 200 by 100 layer cut at x = 100 by an existing crease, faces 0 and 1, and
 * a flap over it, face 2: each face drawn with its crease and its outline
 * before the next, as a producer goes through them.
 */
const LEFT = {
  paper: face([rect(0, 0, 100, 100)], { face: 0 }),
  crease: line('aux', [100, 0], [100, 100], { face: 0 }),
  outline: [
    line('edge', [100, 100], [0, 100], { face: 0 }),
    line('edge', [0, 100], [0, 0], { face: 0 }),
    line('edge', [0, 0], [100, 0], { face: 0 }),
  ],
};
const RIGHT = {
  paper: face([rect(100, 0, 200, 100)], { face: 1 }),
  crease: line('aux', [100, 100], [100, 0], { face: 1 }),
  outline: [
    line('edge', [100, 0], [200, 0], { face: 1 }),
    line('edge', [200, 0], [200, 100], { face: 1 }),
    line('edge', [200, 100], [100, 100], { face: 1 }),
  ],
};
const FLAP = face([rect(150, 0, 200, 100)], { face: 2, outline: 'edge' });
const faceByFace = (): PaperItem[] => [
  LEFT.paper,
  LEFT.crease,
  ...LEFT.outline,
  RIGHT.paper,
  RIGHT.crease,
  ...RIGHT.outline,
  FLAP,
];
const layerOf = (index: number): number | undefined => [0, 0, 2][index];

describe('outlines over their layers', () => {
  it('draws a layer’s outline once all of its faces and creases are down, and before the next layer', () => {
    const scene = sceneOf(faceByFace());
    expect(withOutlinesOverLayers(scene, layerOf)).toEqual({
      ...scene,
      items: [
        LEFT.paper,
        LEFT.crease,
        RIGHT.paper,
        RIGHT.crease,
        ...LEFT.outline,
        ...RIGHT.outline,
        FLAP,
      ],
    });
  });

  it('keeps an outline beneath whatever comes between two parts of its layer', () => {
    // The flap goes in between the two faces: over the first, under the second.
    const [first, second] = [
      [LEFT.paper, LEFT.crease, ...LEFT.outline],
      [RIGHT.paper, RIGHT.crease, ...RIGHT.outline],
    ];
    const items = [...first, FLAP, ...second];
    expect(withOutlinesOverLayers(sceneOf(items), layerOf).items).toEqual(items);
  });

  it('leaves alone what lies in no layer: markup, a group, a face it cannot place', () => {
    const patch = [
      { ...LEFT.paper, group: 'patches-1' },
      { ...LEFT.outline[0]!, group: 'patches-1' },
      { ...RIGHT.paper, group: 'patches-1' },
    ];
    const items: PaperItem[] = [
      LEFT.paper,
      LEFT.outline[0]!,
      markup('<g/>'),
      ...patch,
      line('edge', [0, 0], [10, 0]),
      RIGHT.paper,
    ];
    expect(withOutlinesOverLayers(sceneOf(items), layerOf).items).toEqual(items);
    // No layer known: every item where it was.
    expect(withOutlinesOverLayers(sceneOf(faceByFace()), () => undefined).items).toEqual(
      faceByFace()
    );
  });

  it('changes nothing the second time', () => {
    const once = withOutlinesOverLayers(sceneOf(faceByFace()), layerOf);
    expect(withOutlinesOverLayers(once, layerOf)).toEqual(once);
  });
});

describe('outlines joined', () => {
  const joinsOf = (scene: PaperScene) =>
    scene.items
      .filter((item): item is PaperLineItem => item.kind === 'line')
      .map(({ joined }) => joined);

  it('joins every piece that does not say how it ends, and no existing crease', () => {
    const joined = withJoinedOutlines(sceneOf([LEFT.paper, LEFT.crease, ...LEFT.outline]));
    expect(joinsOf(joined)).toEqual([undefined, [true, true], [true, true], [true, true]]);
    const stated = line('edge', [0, 0], [100, 0], { face: 0, joined: [true, false] });
    expect(joinsOf(withJoinedOutlines(sceneOf([LEFT.paper, stated])))).toEqual([[true, false]]);
  });

  it('joins a short piece only where it ends, which the painter always draws', () => {
    const pieces = [
      line('edge', [0, 0], [5, 0], { face: 0 }),
      line('edge', [5, 0], [11, 0], { face: 0 }),
      line('edge', [11, 0], [100, 0], { face: 0 }),
    ];
    expect(joinsOf(withJoinedOutlines(sceneOf([LEFT.paper, ...pieces])))).toEqual([
      [false, true],
      [true, true],
      [true, true],
    ]);
  });
});
