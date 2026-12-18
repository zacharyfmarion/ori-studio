import { describe, expect, it } from 'vitest';
import { face, line, SQUARE } from '../../lib/paper/paperScene.fixtures';
import type { DiagramStep, KnownDiagramAnnotation } from '../document/diagramDocument';
import { rect, stackedStep } from '../xray/xray.fixtures';
import { nearestLine } from './nearestLine';
import { annotation, FLAT, NO_ASSETS, sceneStep, uploadStep } from './pictureSnap.fixtures';

/** A line as a sorted pair of points, whichever way it was found. */
const ends = (found: { a: readonly number[]; b: readonly number[] } | null) =>
  found &&
  [found.a, found.b].map((point) => point.map((value) => Number(value.toFixed(9)) + 0)).sort();

describe('nearestLine (15b, Revision 2)', () => {
  // The rim has a point halfway along its top side, where a crease meets it: two pieces of one edge.
  const rim = sceneStep([
    face([
      [
        [0, 0],
        [50, 0],
        [100, 0],
        [100, 100],
        [0, 100],
      ],
    ]),
    line('diagram-valley', [50, 0], [50, 40]),
  ]);

  it('takes the piece under a press, as the Angle Bisector picks it', () => {
    expect(ends(nearestLine(rim, NO_ASSETS, undefined, [0.25, 0.005], 0.02))).toEqual([
      [0, 0],
      [0.5, 0],
    ]);
    expect(nearestLine(rim, NO_ASSETS, undefined, [0.25, 0.1], 0.02)).toBeNull();
  });

  it('takes a crease pattern’s rim whole, run on through the piece where a crease meets it, and no further round a corner', () => {
    const presses: [number, number][] = [
      [0.25, 0.005],
      [0.75, 0.005],
    ];
    for (const at of presses) {
      expect(ends(nearestLine(rim, NO_ASSETS, undefined, at, 0.02, { whole: true }))).toEqual([
        [0, 0],
        [1, 0],
      ]);
    }
    // The crease that meets it is a line of its own.
    expect(
      ends(nearestLine(rim, NO_ASSETS, undefined, [0.505, 0.2], 0.02, { whole: true }))
    ).toEqual([
      [0.5, 0],
      [0.5, 0.4],
    ]);
  });

  it('takes a flat fold’s covered face’s edge whole, under the flap laid over half of it', () => {
    // The sheet, and a flap folded down over its top half: the flap's left edge
    // lies over the top half of the sheet's, and its bottom edge across the sheet.
    const flat: DiagramStep = sceneStep(
      [
        face([SQUARE], { outline: 'edge' }),
        face(
          [
            [
              [0, 0],
              [100, 0],
              [100, 50],
              [0, 50],
            ],
          ],
          { outline: 'edge' }
        ),
      ],
      FLAT
    );
    const presses: [number, number][] = [
      [0.002, 0.25],
      [0.002, 0.75],
    ];
    for (const at of presses) {
      expect(ends(nearestLine(flat, NO_ASSETS, undefined, at, 0.02, { whole: true }))).toEqual([
        [0, 0],
        [0, 1],
      ]);
    }
    expect(
      ends(nearestLine(flat, NO_ASSETS, undefined, [0.5, 0.502], 0.02, { whole: true }))
    ).toEqual([
      [0, 0.5],
      [1, 0.5],
    ]);
  });

  it('takes no flat fold edge where a layer in front hides it, and takes it where it shows', () => {
    // A layer at the back, and one in front over its right-hand strip and down
    // to 0.7: the back layer's right side runs under the front one to there.
    const flat: DiagramStep = sceneStep(
      [
        face([rect(0, 0, 60, 100)], { face: 0, outline: 'edge' }),
        face([rect(40, 0, 100, 70)], { face: 1, outline: 'edge' }),
      ],
      FLAT
    );
    const backRight = [
      [0.6, 0],
      [0.6, 1],
    ];
    expect(nearestLine(flat, NO_ASSETS, undefined, [0.605, 0.5], 0.02)).toBeNull();
    expect(nearestLine(flat, NO_ASSETS, undefined, [0.605, 0.5], 0.02, { whole: true })).toBeNull();
    // Below the front layer it shows.
    expect(ends(nearestLine(flat, NO_ASSETS, undefined, [0.605, 0.85], 0.02))).toEqual(backRight);
    // The front layer's edges show wherever it lies.
    expect(ends(nearestLine(flat, NO_ASSETS, undefined, [0.395, 0.5], 0.02))).toEqual([
      [0.4, 0],
      [0.4, 0.7],
    ]);
  });

  it('takes no side of a face the picture never strokes, as a woven patch’s, and takes a line drawn along one', () => {
    // The sheet, then a woven region's patch over its middle: the top face
    // again, cut to a subface, stroking none of its sides — they lie along
    // edges buried under it — then the one line its paint covers that shows,
    // drawn again along its right side.
    const flat: DiagramStep = sceneStep(
      [
        face([SQUARE], { face: 0, outline: 'edge' }),
        face([rect(20, 20, 60, 80)], { face: 1, group: 'patches' }),
        line('edge', [60, 20], [60, 80], { face: 1, group: 'patches' }),
      ],
      FLAT
    );
    expect(nearestLine(flat, NO_ASSETS, undefined, [0.205, 0.5], 0.02)).toBeNull();
    expect(nearestLine(flat, NO_ASSETS, undefined, [0.4, 0.205], 0.02)).toBeNull();
    expect(ends(nearestLine(flat, NO_ASSETS, undefined, [0.595, 0.5], 0.02))).toEqual([
      [0.6, 0.2],
      [0.6, 0.8],
    ]);
  });

  it('takes a crease the scene cut only along the piece it drew, not the stretch it cut away', () => {
    // The sheet, a flap over its top half, and a crease cut where the flap
    // covers it, its piece below drawn last, as a spread's capture draws ink.
    const flat: DiagramStep = sceneStep(
      [
        face([SQUARE], { face: 0, outline: 'edge' }),
        face([rect(0, 0, 100, 50)], { face: 1, outline: 'edge' }),
        line('edge', [30, 50], [30, 100], {
          face: 0,
          whole: { a: [30, 0], b: [30, 100], onBoundary: [false, false] },
        }),
      ],
      FLAT
    );
    expect(nearestLine(flat, NO_ASSETS, undefined, [0.305, 0.25], 0.02)).toBeNull();
    // Where it is drawn it is taken as the whole crease it is a piece of.
    expect(ends(nearestLine(flat, NO_ASSETS, undefined, [0.305, 0.75], 0.02))).toEqual([
      [0.3, 0],
      [0.3, 1],
    ]);
  });

  it('takes, inside an x-ray’s window, the edges of the faces it shows and none of those it takes away', () => {
    // The paper's square, a small square buried in the middle (0.3–0.5) under a larger one on top (0.2–0.6).
    const stacked = stackedStep();
    const xray: KnownDiagramAnnotation = {
      id: 'xray',
      kind: 'x-ray',
      from: [0.4, 0.4],
      to: [0.4, 0.4],
      radius: 0.3,
      depth: 1,
    };
    const windowed = { ...stacked, annotations: [xray] };
    // The buried face's left side: hidden, until the window shows it.
    expect(nearestLine(stacked, NO_ASSETS, undefined, [0.305, 0.4], 0.02)).toBeNull();
    expect(ends(nearestLine(windowed, NO_ASSETS, undefined, [0.305, 0.4], 0.02))).toEqual([
      [0.3, 0.3],
      [0.3, 0.5],
    ]);
    // The top face's left side: shown, until the window takes the face away.
    expect(ends(nearestLine(stacked, NO_ASSETS, undefined, [0.205, 0.4], 0.02))).toEqual([
      [0.2, 0.2],
      [0.2, 0.6],
    ]);
    expect(nearestLine(windowed, NO_ASSETS, undefined, [0.205, 0.4], 0.02)).toBeNull();
  });

  it('takes a line drawn on an upload, which has no lines of its own', () => {
    const { step, assets } = uploadStep();
    const drawn = annotation({ kind: 'mountain-line', from: [0.2, 0.3], to: [0.8, 0.3] });
    const annotated = { ...step, annotations: [drawn] };
    expect(
      ends(nearestLine(annotated, assets, undefined, [0.5, 0.31], 0.02, { whole: true }))
    ).toEqual([
      [0.2, 0.3],
      [0.8, 0.3],
    ]);
    expect(nearestLine(step, assets, undefined, [0.5, 0.31], 0.02, { whole: true })).toBeNull();
  });
});
