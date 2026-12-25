import { describe, expect, it } from 'vitest';
import { CP_MODEL_TO_CSS } from '../../cp-workspace/snapRadius';
import {
  CP_COARSE_POINTER_SNAP_RADIUS,
  CP_DEFAULT_SNAP_RADIUS,
} from '../../lib/cpSnapRadiusSetting';
import {
  placeOnGuide,
  placePoint,
  snapOutcome,
  snapRadiusCss,
  snapRadiusUnits,
  snapsEnd,
  snapsWhenPlaced,
  type SnapContext,
} from './annotateSnap';
import { DEFAULT_DIAGRAM_STYLE } from '../document/diagramDocument';
import { ANNOTATION_KINDS, PICTURE_REACH } from './annotationModel';
import { guideAcross, type DrawnGuide } from './pictureGeometry';
import { annotation, uploadStep } from './pictureSnap.fixtures';
import { pointOntoPointLine } from './axiomLine';

describe('the snap radius (decision 10)', () => {
  it('is Edit’s setting as Edit reaches at 100%, in CSS px: 14.7 for a mouse, 22 for a finger', () => {
    expect(snapRadiusCss(CP_DEFAULT_SNAP_RADIUS)).toBeCloseTo(14.7, 1);
    expect(snapRadiusCss(CP_COARSE_POINTER_SNAP_RADIUS)).toBeCloseTo(22.05, 2);
    expect(snapRadiusCss(1)).toBe(CP_MODEL_TO_CSS);
  });

  it('reaches as far on screen at any zoom: half as many picture units at twice the zoom', () => {
    // A 1000 px frame at 100% and at 200%.
    expect(snapRadiusUnits(10, 1000)).toBeCloseTo(0.0147, 4);
    expect(snapRadiusUnits(10, 2000)).toBeCloseTo(snapRadiusUnits(10, 1000) / 2, 12);
    // Not laid out: nothing to reach.
    expect(snapRadiusUnits(10, 0)).toBe(0);
    expect(snapRadiusUnits(10, Number.NaN)).toBe(0);
  });
});

describe('what snaps (decision 9)', () => {
  it('is a circle, a star, a right angle’s corner, a line’s ends, a callout’s point, an angle mark’s points, the ends equal divisions measure and a shade’s corners, never an arrow, a sign or a label', () => {
    const snapping = ANNOTATION_KINDS.filter(snapsWhenPlaced);
    expect([...snapping].sort()).toEqual(
      // A pinch's uncreased rest, a Fold step's mark, snaps as a line's ends do when one is dragged.
      [
        'angle-mark',
        'callout',
        'circle',
        'star',
        'divisions',
        'right-angle',
        'hidden-line',
        'uncreased-line',
        'mountain-line',
        'solid-line',
        'valley-line',
        'shade',
      ].sort()
    );
    // An arrow is drawn where it is drawn (Zach, 2026-10-05).
    for (const arrow of [
      'valley-arrow',
      'mountain-arrow',
      'fold-unfold-arrow',
      'push-arrow',
      'white-arrow',
    ] as const) {
      expect(snapsWhenPlaced(arrow), arrow).toBe(false);
    }
  });

  it('snaps a callout’s point, never its box, and either end of anything else that snaps', () => {
    expect(snapsEnd('callout', 'from')).toBe(true);
    expect(snapsEnd('callout', 'to')).toBe(false);
    for (const kind of ANNOTATION_KINDS.filter((each) => each !== 'callout')) {
      expect(snapsEnd(kind, 'from'), kind).toBe(snapsWhenPlaced(kind));
      expect(snapsEnd(kind, 'to'), kind).toBe(snapsWhenPlaced(kind));
    }
  });
});

describe('placePoint', () => {
  const line = annotation({ kind: 'valley-line', from: [0.2, 0.2], to: [0.6, 0.2] });
  const upload = uploadStep();
  const context = (overrides: Partial<SnapContext> = {}): SnapContext => ({
    step: upload.step,
    assets: upload.assets,
    annotations: [line],
    enabled: true,
    radius: 0.02,
    style: DEFAULT_DIAGRAM_STYLE,
    ...overrides,
  });

  it('lands on the nearest target within the radius, and where it was put past it', () => {
    expect(placePoint(context(), [0.61, 0.21], { free: false })).toEqual({
      at: [0.6, 0.2],
      target: { at: [0.6, 0.2], kind: 'annotation' },
    });
    expect(placePoint(context(), [0.63, 0.21], { free: false })).toEqual({
      at: [0.63, 0.21],
      target: null,
    });
  });

  it('lands a line’s end on a point dividing equal divisions, as the sketch’s valley starts from the first quarter (Revision 2)', () => {
    const divisions = annotation({
      kind: 'divisions',
      from: [0.2, 0.5],
      to: [0.6, 0.5],
      parts: 4,
      offset: 2.5,
    });
    expect(
      placePoint(context({ annotations: [divisions] }), [0.305, 0.51], { free: false })
    ).toEqual({
      at: [0.3, 0.5],
      target: { at: [0.3, 0.5], kind: 'annotation' },
    });
  });

  it('lands where it was put with ⌘ held, with the switch off, or on the annotation in hand', () => {
    expect(placePoint(context(), [0.61, 0.21], { free: true }).target).toBeNull();
    expect(
      placePoint(context({ enabled: false }), [0.61, 0.21], { free: false }).target
    ).toBeNull();
    expect(
      placePoint(context(), [0.61, 0.21], { free: false, ignore: [line.id] }).target
    ).toBeNull();
  });
});

describe('placeOnGuide', () => {
  // On an upload, a line across it: the guide x + y = 0.5 crosses it at (0.3, 0.2).
  const line = annotation({ kind: 'valley-line', from: [0, 0.2], to: [1, 0.2] });
  const upload = uploadStep();
  const guide = guideAcross(pointOntoPointLine([0, 0], [0.5, 0.5])!, PICTURE_REACH);
  const context = (overrides: Partial<SnapContext> = {}): SnapContext => ({
    step: upload.step,
    assets: upload.assets,
    annotations: [line],
    enabled: true,
    radius: 0.05,
    style: DEFAULT_DIAGRAM_STYLE,
    ...overrides,
  });
  const near = ([x, y]: [number, number]) => [expect.closeTo(x, 9), expect.closeTo(y, 9)];

  it('lands an end on the nearest target on the line, else on the pointer’s foot on it', () => {
    expect(placeOnGuide(context(), guide, [0.33, 0.21], { free: false })).toEqual({
      at: near([0.3, 0.2]),
      target: { at: near([0.3, 0.2]), kind: 'crossing' },
    });
    // Nothing on the line near the foot: the foot, on the line however far off it the pointer was.
    expect(placeOnGuide(context(), guide, [0.3, 0.6], { free: false })).toEqual({
      at: near([0.1, 0.4]),
      target: null,
    });
  });

  it('lands on the foot with ⌘ held or the switch off', () => {
    expect(placeOnGuide(context(), guide, [0.33, 0.21], { free: true })).toEqual({
      at: near([0.31, 0.19]),
      target: null,
    });
    expect(placeOnGuide(context({ enabled: false }), guide, [0.33, 0.21], { free: false })).toEqual(
      { at: near([0.31, 0.19]), target: null }
    );
  });

  it('keeps the foot on the guide as drawn: at the end of its run past it, on the run nearer the pointer', () => {
    const reach = { min: [-1, -1] as [number, number], max: [1, 1] as [number, number] };
    const across = guideAcross(pointOntoPointLine([0, 0], [0.5, 0.5])!, reach);
    expect(placeOnGuide(context(), across, [3, -2], { free: true })).toEqual({
      at: near([1, -0.5]),
      target: null,
    });
    // A guide that steps, as Spread layers draw one: x + y = 0.5 to (0.2, 0.3), then x + y = 0.6 on from (0.25, 0.35).
    const stepped: DrawnGuide = [
      [
        [0, 0.5],
        [0.2, 0.3],
      ],
      [
        [0.25, 0.35],
        [0.6, 0],
      ],
    ];
    expect(placeOnGuide(context(), stepped, [0.26, 0.24], { free: true })).toEqual({
      at: near([0.31, 0.29]),
      target: null,
    });
    // Nothing drawn: where the pointer is.
    expect(placeOnGuide(context(), [], [0.26, 0.24], { free: true })).toEqual({
      at: [0.26, 0.24],
      target: null,
    });
  });
});

describe('snapOutcome', () => {
  it('says a mark snapped before it says how it did not, and a sign never snaps', () => {
    expect(snapOutcome('circle', { enabled: true, free: false, snapped: true })).toBe('snapped');
    expect(snapOutcome('valley-line', { enabled: true, free: true, snapped: true })).toBe(
      'snapped'
    );
    expect(snapOutcome('valley-line', { enabled: true, free: true, snapped: false })).toBe('free');
    expect(snapOutcome('valley-line', { enabled: false, free: true, snapped: false })).toBe('off');
    expect(snapOutcome('hidden-line', { enabled: true, free: false, snapped: false })).toBe(
      'nothing_near'
    );
    expect(snapOutcome('label', { enabled: true, free: false, snapped: false })).toBe('none');
    expect(snapOutcome('push-arrow', { enabled: true, free: false, snapped: false })).toBe('none');
  });
});
