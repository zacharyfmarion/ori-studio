import { describe, expect, it } from 'vitest';
import { face, line, sceneOf, SQUARE } from '../../lib/paper/paperScene.fixtures';
import type { ScenePoint } from '../../lib/paper/paperScene';
import {
  createStep,
  type DiagramCpRender,
  type DiagramScenePicture,
} from '../document/diagramDocument';
import { storedSceneJson } from '../document/diagramFile';
import { cpStep, scenePicture } from '../document/diagramSteps.fixtures';
import { storedPaperFaces } from '../document/paperFacesFile';
import { storedSceneStep } from './captureGeometry';
import {
  foldTurnMeasure,
  rotationStops,
  stopsNeedHeldFold,
  strongestDirections,
} from './rotationStops';

/** A point turned clockwise on screen (y down) by `degrees` about the origin, as a pose turns its picture. */
function turned([x, y]: ScenePoint, degrees: number): ScenePoint {
  const r = (degrees * Math.PI) / 180;
  return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
}

/** A right isosceles triangle, legs along the axes from the corner at the origin: a square folded on its diagonal. */
const TRIANGLE: ScenePoint[] = [
  [0, 0],
  [100, 0],
  [0, 100],
];

const flat = (rotationDeg: number, spread?: boolean): DiagramCpRender => ({
  mode: 'folded-flat',
  side: 'front',
  rotationDeg,
  foldCase: 1,
  ...(spread ? { spread: { kind: 'depth', amount: 0.05, toward: 'down-right' } } : {}),
});

/** A flat fold's step, its faces kept on the paper as its pose draws them. */
function flatStep(ring: ScenePoint[], rotationDeg: number) {
  const posed = ring.map((point) => turned(point, rotationDeg));
  const paperFaces = storedPaperFaces({
    points: ring.map(([x, y], index) => [x, y, posed[index]![0], posed[index]![1]]),
    rings: [ring.map((_, index) => index)],
    levels: [0],
  })!;
  return cpStep('flat', flat(rotationDeg), { ...scenePicture(), paperFaces });
}

/**
 * A flat fold's step as a capture keeps it: its posed places to the stored
 * scene's step (`storedSceneStep` of the sheet, drawn at a scale of 1), as
 * `flatPaperFaces` rounds them — a symmetric fold's points no longer mirror
 * onto each other to a millionth.
 */
function keptFlatStep(ring: ScenePoint[], rotationDeg: number) {
  const step = storedSceneStep(100);
  const kept = (value: number) => Number((Math.round(value / step) * step).toPrecision(12)) + 0;
  const posed = ring.map((point) => turned(point, rotationDeg));
  const paperFaces = storedPaperFaces({
    points: ring.map(([x, y], index) => [x, y, kept(posed[index]![0]), kept(posed[index]![1])]),
    rings: [ring.map((_, index) => index)],
    levels: [0],
  })!;
  return cpStep('flat', flat(rotationDeg), { ...scenePicture(), paperFaces });
}

/** A step whose stored scene is `items`, posed as `render` says. */
function sceneStep(render: DiagramCpRender, items: Parameters<typeof sceneOf>[0]) {
  const picture: DiagramScenePicture = {
    ...scenePicture(),
    sceneJson: storedSceneJson(sceneOf(items))!,
  };
  return cpStep('scene', render, picture);
}

describe('rotationStops', () => {
  it('stands each of a flat fold’s edge directions straight, measured on its faces as posed', () => {
    // Posed at 30°: the legs stand straight at 0° and every quarter turn on, the long side 45° from them.
    expect(rotationStops(flatStep(TRIANGLE, 30)).straight).toEqual([
      0, 45, 90, 135, 180, 225, 270, 315,
    ]);
  });

  it('stands a symmetric fold upright on its mirror axis, either way up, as Upright does', () => {
    // The axis runs through the right angle at 45° unturned: vertical at 45° and at 225°.
    expect(rotationStops(flatStep(TRIANGLE, 30)).upright).toEqual([45, 225]);
    // A fold with no symmetry stands nowhere upright.
    const lopsided: ScenePoint[] = [
      [0, 0],
      [100, 0],
      [30, 60],
    ];
    expect(rotationStops(flatStep(lopsided, 0)).upright).toEqual([]);
  });

  it('reads a fold whose faces were kept turned as the fold it is: upright where it was, a whole turn at 0°', () => {
    // A kite, symmetric about its long diagonal: kept at 160°, its points are a step off where they
    // mirror, and its axis — vertical unturned — still stands it upright at 0° and 180°.
    const kite: ScenePoint[] = [
      [0, -60],
      [25, 0],
      [0, 40],
      [-25, 0],
    ];
    // At 10° its points miss by more than the kernel's millionth; at 160° the axis comes out a thousandth off.
    for (const turn of [10, 160]) {
      const stops = rotationStops(keptFlatStep(kite, turn));
      expect(stops.upright).toHaveLength(2);
      // A whole turn is 0°, never a few thousandths either side of it.
      expect(stops.upright[0]).toBe(0);
      expect(stops.upright[1]).toBeCloseTo(180, 2);
      expect(stops.straight.every((stop) => stop === 0 || (stop > 0.05 && stop < 359.95))).toBe(
        true
      );
    }
    // A fold with no symmetry still stands nowhere upright.
    const lopsided: ScenePoint[] = [
      [0, 0],
      [100, 0],
      [30, 60],
    ];
    expect(rotationStops(keptFlatStep(lopsided, 160)).upright).toEqual([]);
  });

  it('reads an unspread flat fold with no faces on the paper from its drawing', () => {
    const step = sceneStep(flat(0), [face([TRIANGLE])]);
    expect(rotationStops(step).straight).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
    expect(rotationStops(step).upright).toEqual([45, 225]);
  });

  it('reads a spread drawing with no faces on the paper on the fold Pose holds, never on the drawing', () => {
    const step = sceneStep(flat(0, true), [face([TRIANGLE])]);
    expect(stopsNeedHeldFold(step)).toBe(true);
    expect(rotationStops(step)).toEqual({ straight: [], upright: [] });
    // Measured before any turn: a direction at 30° stands straight at 330°, an axis at 75° upright at 15°.
    expect(rotationStops(step, { directions: [30], axes: [75] })).toEqual({
      straight: [60, 150, 240, 330],
      upright: [15, 195],
    });
    // A picture that is the fold says for itself.
    expect(stopsNeedHeldFold(flatStep(TRIANGLE, 30))).toBe(false);
    expect(rotationStops(flatStep(TRIANGLE, 30), { directions: [7], axes: [] }).upright).toEqual([
      45, 225,
    ]);
  });

  it('measures a held fold on its faces as the kernel read them, before any turn', () => {
    const read = {
      snapshot: {},
      scene: { faces: [{ outline: TRIANGLE.map(([x, y]) => ({ x, y })) }] },
    } as unknown as Parameters<typeof foldTurnMeasure>[0];
    const measured = foldTurnMeasure(read);
    expect(measured.directions.map((direction) => Math.round(direction * 1000) / 1000)).toEqual([
      0, 45,
    ]);
    expect(measured.axes).toEqual([45]);
    // Read once per figure read.
    expect(foldTurnMeasure(read)).toBe(measured);
  });

  it('reads a crease pattern on its lines and paper, and stands it nowhere upright', () => {
    // A 22.5° crease across the square, long enough to count beside its rim.
    const step = sceneStep({ mode: 'crease-pattern', rotationDeg: 0 }, [
      face([SQUARE]),
      line('valley', [0, 0], [100, 41.421356]),
    ]);
    expect(rotationStops(step)).toEqual({
      straight: [0, 67.5, 90, 157.5, 180, 247.5, 270, 337.5],
      upright: [],
    });
  });

  it('leaves out a direction under a fifth of the strongest, and keeps the strongest three', () => {
    const shortCrease = sceneStep({ mode: 'crease-pattern', rotationDeg: 0 }, [
      face([SQUARE]),
      line('valley', [0, 0], [40, 23.094]),
    ]);
    expect(rotationStops(shortCrease).straight).toEqual([0, 90, 180, 270]);
    const angles = [10, 20, 30, 40];
    expect(
      strongestDirections(
        angles.map((angle, index) => {
          const r = (angle * Math.PI) / 180;
          // Each longer than the one before: 40° the strongest, 10° the weakest.
          const length = 100 + index * 10;
          return [
            { x: 0, y: 0 },
            { x: length * Math.cos(r), y: length * Math.sin(r) },
          ] as const;
        })
      ).map((direction) => Math.round(direction * 1000) / 1000)
    ).toEqual([40, 30, 20]);
  });

  it('takes directions within a degree as one, at their length-weighted mean', () => {
    const at = (angle: number, length: number) => {
      const r = (angle * Math.PI) / 180;
      return [
        { x: 0, y: 0 },
        { x: length * Math.cos(r), y: length * Math.sin(r) },
      ] as const;
    };
    const [direction] = strongestDirections([at(20, 300), at(20.8, 100)]);
    expect(direction).toBeCloseTo(20.2, 6);
  });

  it('has no stops for a step with no fold to measure', () => {
    expect(rotationStops(createStep(() => 'empty'))).toEqual({ straight: [], upright: [] });
  });
});
