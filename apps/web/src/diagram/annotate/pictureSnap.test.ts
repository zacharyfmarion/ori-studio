import { describe, expect, it } from 'vitest';
import type { StepDiagramModel } from '../../lib/stepDiagram/stepDiagramModel';
import type { ScenePoint } from '../../lib/paper/paperScene';
import { face, line, SQUARE } from '../../lib/paper/paperScene.fixtures';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { referencesStep, stepDiagramPicture } from '../document/diagramSteps.fixtures';
import { PICTURE_REACH } from './annotationModel';
import { guideAcross, pictureGeometry, type DrawnGuide, type GuideLine } from './pictureGeometry';
import { annotationSnapPoints, guideSnapTarget, ON_GUIDE, pictureSnapTarget } from './pictureSnap';
import { pointOntoPointLine } from './axiomLine';
import {
  annotation,
  FLAT,
  IN_3D,
  NO_ASSETS,
  PATTERN,
  sceneStep,
  uploadStep,
} from './pictureSnap.fixtures';
import {
  DEFAULT_DIAGRAM_STYLE,
  type DiagramCpRender,
  type DiagramStyle,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { rect, stackedStep } from '../xray/xray.fixtures';
import { defaultSpreadStep } from '../zoom/zoom.fixtures';

const crease = (a: ScenePoint, b: ScenePoint) => line('diagram-valley', a, b);

/** The unit square with one diagonal, from its top-left corner. */
const DIAGONAL = [face([SQUARE]), crease([0, 0], [100, 100])];
/** The square with both diagonals, each whole: they cross at the middle, unsplit. */
const CROSSED = [...DIAGONAL, crease([100, 0], [0, 100])];

describe('pictureSnapTarget on a crease pattern', () => {
  const step = sceneStep(DIAGONAL);

  it('snaps to the paper’s corner, where the diagonal also ends', () => {
    expect(pictureSnapTarget(step, NO_ASSETS, [0.02, 0.01], 0.05)).toEqual({
      at: [0, 0],
      kind: 'corner',
    });
    expect(pictureSnapTarget(step, NO_ASSETS, [0.97, 1.02], 0.05)).toEqual({
      at: [1, 1],
      kind: 'corner',
    });
  });

  it('leaves a point with nothing within the radius where it is', () => {
    // On the diagonal, but a line is not a point to land on.
    expect(pictureSnapTarget(step, NO_ASSETS, [0.5, 0.5], 0.05)).toBeNull();
    expect(pictureSnapTarget(step, NO_ASSETS, [0.02, 0.01], 0.01)).toBeNull();
    expect(pictureSnapTarget(step, NO_ASSETS, [0, 0], 0)).toBeNull();
  });

  it('finds where two whole lines cross, though neither is split there', () => {
    expect(pictureSnapTarget(sceneStep(CROSSED), NO_ASSETS, [0.53, 0.49], 0.05)).toEqual({
      at: [0.5, 0.5],
      kind: 'crossing',
    });
  });

  it('calls a point on a side of the paper a vertex, and a line meeting nothing an end', () => {
    const scene = sceneStep([
      // The rim has a point halfway along its top side, where a crease meets it.
      face([
        [
          [0, 0],
          [50, 0],
          [100, 0],
          [100, 100],
          [0, 100],
        ],
      ]),
      crease([50, 0], [50, 40]),
      // A pinch, meeting nothing at either end.
      crease([20, 70], [40, 70]),
    ]);
    expect(pictureSnapTarget(scene, NO_ASSETS, [0.51, 0.01], 0.05)).toEqual({
      at: [0.5, 0],
      kind: 'vertex',
    });
    expect(pictureSnapTarget(scene, NO_ASSETS, [0.5, 0.41], 0.05)).toEqual({
      at: [0.5, 0.4],
      kind: 'end',
    });
    expect(pictureSnapTarget(scene, NO_ASSETS, [0.21, 0.7], 0.05)).toEqual({
      at: [0.2, 0.7],
      kind: 'end',
    });
  });

  it('calls a line’s end on another line, which runs on through it, a vertex', () => {
    const tee = sceneStep([
      face([SQUARE]),
      crease([0, 50], [100, 50]),
      crease([50, 50], [50, 100]),
    ]);
    expect(pictureSnapTarget(tee, NO_ASSETS, [0.5, 0.52], 0.05)).toEqual({
      at: [0.5, 0.5],
      kind: 'vertex',
    });
  });

  it('takes the nearest of every kind', () => {
    // A line's end a little nearer than the corner.
    const line = annotation({ kind: 'valley-line', from: [0.5, 0.2], to: [0.05, 0.03] });
    expect(pictureSnapTarget(step, NO_ASSETS, [0.06, 0.04], 0.1, { annotations: [line] })).toEqual({
      at: [0.05, 0.03],
      kind: 'annotation',
    });
    expect(pictureSnapTarget(step, NO_ASSETS, [0.02, 0.01], 0.1, { annotations: [line] })).toEqual({
      at: [0, 0],
      kind: 'corner',
    });
  });

  it('takes the corner a free arrow’s end was drawn beside, though the end is nearer (Zach)', () => {
    // Drawn where it was drawn, a few px off the corner: no point to land on.
    const arrow = annotation({ kind: 'valley-arrow', from: [0.03, 0.02], to: [0.5, 0.2] });
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.035, 0.025], 0.1, { annotations: [arrow] })
    ).toEqual({
      at: [0, 0],
      kind: 'corner',
    });
  });
});

describe('pictureSnapTarget on annotations', () => {
  const step = sceneStep(DIAGONAL);

  it('reports the picture’s own point where an annotation was snapped onto it', () => {
    const line = annotation({ kind: 'valley-line', from: [0, 0], to: [0.4, 0.6] });
    expect(pictureSnapTarget(step, NO_ASSETS, [0.01, 0.01], 0.05, { annotations: [line] })).toEqual(
      {
        at: [0, 0],
        kind: 'corner',
      }
    );
  });

  it('snaps to a line’s ends, never to an arrow’s, a sign’s or a letter’s place', () => {
    const marks = [
      annotation({ kind: 'hidden-line', from: [0.7, 0.6], to: [0.7, 0.8] }),
      annotation({ kind: 'push-arrow', from: [0.3, 0.6], to: [0.3, 0.8] }),
      annotation({ kind: 'label', from: [0.6, 0.3], to: [0.6, 0.3], text: 'A' }),
      annotation({ kind: 'turn-over', from: [0.8, 0.4], to: [0.8, 0.4] }),
    ];
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.71, 0.79], 0.05, { annotations: marks })
    ).toMatchObject({
      at: [0.7, 0.8],
      kind: 'annotation',
    });
    // An arrow is drawn where it is drawn, so its ends name no point (Zach, 2026-10-05).
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.31, 0.79], 0.05, { annotations: marks })
    ).toBeNull();
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.31, 0.61], 0.05, { annotations: marks })
    ).toBeNull();
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.6, 0.31], 0.05, { annotations: marks })
    ).toBeNull();
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.8, 0.41], 0.05, { annotations: marks })
    ).toBeNull();
    for (const kind of ['valley-arrow', 'mountain-arrow', 'fold-unfold-arrow'] as const) {
      const arrow = annotation({ kind, from: [0.3, 0.6], to: [0.3, 0.8] });
      expect(
        pictureSnapTarget(step, NO_ASSETS, [0.31, 0.79], 0.05, { annotations: [arrow] }),
        kind
      ).toBeNull();
    }
  });

  it('snaps to the ends of the line equal divisions measure and to each point dividing it — not on a picture through a camera (Revision 2)', () => {
    const divisions = annotation({
      kind: 'divisions',
      from: [0, 0],
      to: [1, 0],
      parts: 4,
      offset: 2.5,
      mirrored: true,
    });
    // The first quarter, where the sketch's dashed valley starts.
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.26, 0.02], 0.05, { annotations: [divisions] })
    ).toEqual({
      at: [0.25, 0],
      kind: 'annotation',
    });
    expect(annotationSnapPoints(divisions)).toEqual([
      [0, 0],
      [0.25, 0],
      [0.5, 0],
      [0.75, 0],
      [1, 0],
    ]);
    // Equal on the page is not equal on the paper through a camera: its ends alone.
    const projected = sceneStep(
      [line('edge', [0, 0], [100, 0]), line('valley', [0, 100], [100, 100])],
      IN_3D
    );
    expect(
      pictureSnapTarget(projected, NO_ASSETS, [0.26, 0.02], 0.05, { annotations: [divisions] })
    ).toBeNull();
    expect(annotationSnapPoints(divisions, { divisionPoints: false })).toEqual([
      [0, 0],
      [1, 0],
    ]);
    // Short dividers (Revision 3) reach none of the points between the ends, which are snapped to all the same.
    const short = { ...divisions, offset: 10, shortDividers: true as const };
    expect(annotationSnapPoints(short)).toEqual(annotationSnapPoints(divisions));
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.26, 0.02], 0.05, { annotations: [short] })
    ).toEqual({ at: [0.25, 0], kind: 'annotation' });
  });

  it('never snaps to a white arrow’s tail, its tip or a point along its path', () => {
    const white = annotation({
      kind: 'white-arrow',
      from: [0.3, 0.6],
      to: [0.7, 0.6],
      path: [
        { at: [0.3, 0.6], out: [0.4, 0.3] },
        { at: [0.7, 0.6], in: [0.6, 0.3] },
      ],
      width: 'regular',
      tail: 'pointed',
    });
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.69, 0.61], 0.05, { annotations: [white] })
    ).toBeNull();
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.31, 0.59], 0.05, { annotations: [white] })
    ).toBeNull();
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.4, 0.3], 0.05, { annotations: [white] })
    ).toBeNull();
  });

  // At a picture point's rank (17d): a ring lifted from a References card snaps as the card's point did.
  it('snaps to a circle’s centre, as a point the picture marks', () => {
    const circle = annotation({ kind: 'circle', from: [0.45, 0.35], to: [0.45, 0.35] });
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.46, 0.34], 0.05, { annotations: [circle] })
    ).toEqual({
      at: [0.45, 0.35],
      kind: 'point',
    });
    // Not when it is the one being moved.
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.46, 0.34], 0.05, {
        annotations: [circle],
        ignore: [circle.id],
      })
    ).toBeNull();
  });

  it('snaps to a star’s centre, as a point the picture marks, as a circle’s (Revision 3, R3-24 A)', () => {
    const star = annotation({
      kind: 'star',
      from: [0.45, 0.35],
      to: [0.45, 0.35],
      fill: 'black',
      angle: 20,
      scale: 2,
    });
    expect(pictureSnapTarget(step, NO_ASSETS, [0.46, 0.34], 0.05, { annotations: [star] })).toEqual(
      { at: [0.45, 0.35], kind: 'point' }
    );
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.46, 0.34], 0.05, {
        annotations: [star],
        ignore: [star.id],
      })
    ).toBeNull();
  });

  it('never snaps to an eye: it stands where the viewer does, put down freely (Revision 3, R3-24 A)', () => {
    const eye = annotation({ kind: 'eye', from: [0.45, 0.35], to: [0.45, 0.35], angle: 180 });
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.46, 0.34], 0.05, { annotations: [eye] })
    ).toBeNull();
  });

  it('snaps to the corner a right angle marks, not to the way it opens', () => {
    const square = annotation({ kind: 'right-angle', from: [0.45, 0.35], to: [0.47, 0.35] });
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.46, 0.34], 0.05, { annotations: [square] })
    ).toEqual({
      at: [0.45, 0.35],
      kind: 'annotation',
    });
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.47, 0.35], 0.01, { annotations: [square] })
    ).toBeNull();
  });

  it('never snaps to the annotation being drawn or dragged', () => {
    const line = annotation({ kind: 'mountain-line', from: [0.3, 0.6], to: [0.7, 0.6] });
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.7, 0.61], 0.05, {
        annotations: [line],
        ignore: [line.id],
      })
    ).toBeNull();
  });

  it('reads the step’s own annotations when none are given', () => {
    const line = annotation({ kind: 'hidden-line', from: [0.3, 0.6], to: [0.7, 0.6] });
    expect(
      pictureSnapTarget({ ...step, annotations: [line] }, NO_ASSETS, [0.71, 0.6], 0.05)
    ).toMatchObject({
      kind: 'annotation',
    });
  });

  it('finds where a drawn line crosses the picture’s lines, and another drawn line', () => {
    const across = annotation({ kind: 'valley-line', from: [0, 0.6], to: [1, 0.6] });
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.62, 0.61], 0.05, { annotations: [across] })
    ).toEqual({
      at: [0.6, 0.6],
      kind: 'crossing',
    });
  });
});

describe('pictureSnapTarget along a line drawn on a crease', () => {
  /** A stored scene's coordinate: to 0.01 px, as `storableScene` keeps it. */
  const stored = (value: number) => Math.round(value * 100) / 100;

  it('finds no crossing where a drawn line runs along a split crease, whatever its angle', () => {
    for (const degrees of [15, 22.5, 37]) {
      // From the square's bottom-left corner up across it, split where other creases meet it.
      const rise = 100 * Math.tan((degrees * Math.PI) / 180);
      const along = (x: number): ScenePoint => [stored(x), stored(100 - (rise * x) / 100)];
      const splits = [0, 15.25, 42.5, 75, 100];
      const pieces = splits.slice(1).map((x, i) => crease(along(splits[i]!), along(x)));
      const step = sceneStep([face([SQUARE]), ...pieces]);
      const drawn = annotation({ kind: 'valley-line', from: [0, 1], to: [1, 1 - rise / 100] });
      for (let x = 0.2; x < 0.95; x += 0.01) {
        // Clear of every split, a little off the line.
        if (splits.some((split) => Math.abs(split / 100 - x) < 0.04)) continue;
        const pointer: [number, number] = [x, 1 - (rise * x) / 100 + 0.003];
        const target = pictureSnapTarget(step, NO_ASSETS, pointer, 0.02, { annotations: [drawn] });
        expect(target?.kind, `${degrees}° at ${x.toFixed(2)}`).not.toBe('crossing');
      }
    }
  });
});

describe('pictureSnapTarget by kind of picture', () => {
  it('reads a flat fold’s rings as vertices, and finds no crossings among its own lines (v1)', () => {
    const flat = sceneStep(CROSSED, FLAT);
    expect(pictureSnapTarget(flat, NO_ASSETS, [0.98, 0.01], 0.05)).toEqual({
      at: [1, 0],
      kind: 'vertex',
    });
    expect(pictureSnapTarget(flat, NO_ASSETS, [0.51, 0.5], 0.05)).toBeNull();
  });

  it('takes a cut crease’s whole ends on a flat fold, not where it was cut', () => {
    const cut = line('aux', [20, 50], [60, 50], {
      whole: { a: [0, 50], b: [100, 50], onBoundary: [true, true] },
    });
    const flat = sceneStep([face([SQUARE], { outline: 'edge' }), cut], FLAT);
    expect(pictureSnapTarget(flat, NO_ASSETS, [0.6, 0.51], 0.05)).toBeNull();
    expect(pictureSnapTarget(flat, NO_ASSETS, [0.01, 0.51], 0.05)).toEqual({
      at: [0, 0.5],
      kind: 'vertex',
    });
  });

  it('counts a crease cut in pieces once: its free end an end, its line one segment', () => {
    // Two pieces of one aux crease, each carrying the whole of it, which meets nothing at either end.
    const whole = {
      a: [10, 50] as ScenePoint,
      b: [90, 50] as ScenePoint,
      onBoundary: [false, false] as [boolean, boolean],
    };
    const pieces = [
      line('aux', [20, 50], [40, 50], { whole }),
      line('aux', [60, 50], [80, 50], { whole }),
    ];
    const flat = sceneStep([face([SQUARE], { outline: 'edge' }), ...pieces], FLAT);
    expect(pictureSnapTarget(flat, NO_ASSETS, [0.11, 0.51], 0.05)).toEqual({
      at: [0.1, 0.5],
      kind: 'end',
    });
    const along = pictureGeometry(flat, NO_ASSETS).segments.filter(
      ({ a, b }) => a.y === 0.5 && b.y === 0.5
    );
    expect(along).toHaveLength(1);
  });

  it('snaps a 3D picture to its lines’ ends, the projected vertices, and not to its faces’ corners', () => {
    // A face whose ring a painter's cut left with a corner at (50, 50).
    const step = sceneStep(
      [
        face([
          [
            [0, 0],
            [100, 0],
            [50, 50],
          ],
        ]),
        line('edge', [0, 0], [100, 0]),
        line('valley', [0, 100], [100, 100]),
      ],
      IN_3D
    );
    expect(pictureSnapTarget(step, NO_ASSETS, [0.99, 0.01], 0.05)).toEqual({
      at: [1, 0],
      kind: 'end',
    });
    expect(pictureSnapTarget(step, NO_ASSETS, [0.5, 0.49], 0.05)).toBeNull();
  });

  it('snaps an upload only to its annotations, and to where their lines cross', () => {
    const { step: upload, assets } = uploadStep();
    expect(pictureGeometry(upload, assets).kind).toBe('none');
    expect(pictureSnapTarget(upload, assets, [0.5, 0.5], 0.2)).toBeNull();
    const lines = [
      annotation({ kind: 'valley-line', from: [0.2, 0.2], to: [0.8, 0.8] }),
      {
        ...annotation({ kind: 'mountain-line', from: [0.8, 0.2], to: [0.2, 0.8] }),
        id: 'annotation-2',
      },
    ];
    expect(pictureSnapTarget(upload, assets, [0.21, 0.19], 0.05, { annotations: lines })).toEqual({
      at: [0.2, 0.2],
      kind: 'annotation',
    });
    expect(pictureSnapTarget(upload, assets, [0.52, 0.5], 0.05, { annotations: lines })).toEqual({
      at: [0.5, 0.5],
      kind: 'crossing',
    });
  });
});

describe('pictureSnapTarget on a References step', () => {
  /** A crease across the sheet, a valley up it at a fifth, a mark where they cross. */
  const MODEL: StepDiagramModel = {
    sheet: { width: 1, height: 1 },
    primitives: [
      { kind: 'sheet', width: 1, height: 1 },
      { kind: 'line', from: [0, 0.5], to: [1, 0.5], style: 'crease' },
      { kind: 'line', from: [0.2, 0], to: [0.2, 1], style: 'valley' },
      { kind: 'point', at: [0.2, 0.25], style: 'highlight' },
      {
        kind: 'fold-arrow',
        out: { center: [0.5, 0.5], radius: 0.3, from: 0.4, to: 1.4, ccw: true },
      },
      { kind: 'label', at: [0.9, 0.9], text: 'A', style: 'normal' },
    ],
  };
  const front = { ...referencesStep('step-front'), picture: stepDiagramPicture(false, MODEL) };
  const back = {
    ...referencesStep('step-back', { side: 'back' }),
    picture: stepDiagramPicture(true, MODEL),
  };

  it('maps its model y up into the picture y down, and mirrors it on the back', () => {
    // The crossing at (0.2, 0.5) in the model.
    expect(pictureSnapTarget(front, NO_ASSETS, [0.21, 0.52], 0.05)).toEqual({
      at: [0.2, 0.5],
      kind: 'crossing',
    });
    expect(pictureSnapTarget(back, NO_ASSETS, [0.79, 0.52], 0.05)).toEqual({
      at: [0.8, 0.5],
      kind: 'crossing',
    });
    // The mark at (0.2, 0.25), a quarter up: three quarters down the picture.
    expect(pictureSnapTarget(front, NO_ASSETS, [0.2, 0.74], 0.05)).toEqual({
      at: [0.2, 0.75],
      kind: 'point',
    });
    expect(pictureSnapTarget(back, NO_ASSETS, [0.8, 0.74], 0.05)).toEqual({
      at: [0.8, 0.75],
      kind: 'point',
    });
  });

  it('snaps to the sheet’s corners and to where a line meets its edge', () => {
    expect(pictureSnapTarget(back, NO_ASSETS, [0.02, 0.97], 0.05)).toEqual({
      at: [0, 1],
      kind: 'corner',
    });
    // The valley's foot, at (0.2, 0) in the model: the bottom edge, mirrored.
    expect(pictureSnapTarget(back, NO_ASSETS, [0.81, 0.99], 0.05)).toEqual({
      at: [0.8, 1],
      kind: 'vertex',
    });
  });

  it('never snaps to an arrow or a letter of its drawing', () => {
    expect(pictureSnapTarget(front, NO_ASSETS, [0.9, 0.1], 0.05)).toBeNull();
  });
});

describe('pictureGeometry', () => {
  it('reads a picture once, for as long as the picture object lives', () => {
    const step = sceneStep(CROSSED);
    const first = pictureGeometry(step, NO_ASSETS);
    expect(pictureGeometry({ ...step, annotations: [] }, NO_ASSETS)).toBe(first);
    // The same picture shown another way is read again rather than misread.
    const flat = pictureGeometry({ ...step, source: sceneStep(CROSSED, FLAT).source }, NO_ASSETS);
    expect(flat).not.toBe(first);
    expect(flat.kind).toBe('flat-fold');
  });

  it('holds a fold’s aux creases as its painters draw them: none the style leaves out, none too short to read', () => {
    // On a sheet of 100, a crease 0.6 long, and the 0.3 that shows of one 40 long.
    const items = [
      face([SQUARE], { outline: 'edge' }),
      line('aux', [20, 20], [20.6, 20]),
      line('aux', [60, 60], [60.3, 60], {
        whole: { a: [60, 60], b: [100, 60], onBoundary: [false, true] },
      }),
    ];
    const heldBy = (render: DiagramCpRender, style?: DiagramStyle) =>
      pictureGeometry(sceneStep(items, render), NO_ASSETS, style)
        .segments.filter(({ a, b }) => a.y === b.y && a.y > 0 && a.y < 1)
        .map(({ a }) => a.y);
    expect(heldBy(FLAT, DEFAULT_DIAGRAM_STYLE)).toEqual([0.6]);
    expect(heldBy(FLAT)).toEqual([0.2, 0.6]);
    // A crease pattern draws every line it holds.
    expect(heldBy(PATTERN, DEFAULT_DIAGRAM_STYLE)).toEqual([0.2, 0.6]);
    const { auxCreases } = DEFAULT_PAPER_STYLE;
    const without = {
      style: { ...DEFAULT_PAPER_STYLE, auxCreases: { ...auxCreases, visible: false } },
    };
    expect(heldBy(FLAT, without)).toEqual([]);
  });

  it('says whether a picture’s angles are the paper’s', () => {
    expect(pictureGeometry(sceneStep(DIAGONAL), NO_ASSETS).trueAngles).toBe(true);
    expect(pictureGeometry(sceneStep(DIAGONAL, FLAT), NO_ASSETS).trueAngles).toBe(true);
    expect(pictureGeometry(sceneStep(DIAGONAL, IN_3D), NO_ASSETS).trueAngles).toBe(false);
  });
});

describe('snapping inside an x-ray’s window (Revision 3, R3-22 B)', () => {
  // Three layers (`xray.fixtures.ts`): the paper's square, a small square buried under a larger one on top.
  const step = stackedStep();
  const xray: KnownDiagramAnnotation = {
    id: 'xray',
    kind: 'x-ray',
    from: [0.4, 0.4],
    to: [0.4, 0.4],
    radius: 0.3,
    depth: 1,
  };

  it('stops snapping to the corners of the face it takes away, and snaps to the corners of the face it shows beneath', () => {
    // The top face's corner, inside the window: the picture's, until the window takes the face away.
    expect(pictureSnapTarget(step, NO_ASSETS, [0.2, 0.2], 0.02)).toMatchObject({ at: [0.2, 0.2] });
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.2, 0.2], 0.02, { annotations: [xray] })
    ).toBeNull();
    // The buried face's corner: none of the picture's, a target in the window.
    expect(pictureSnapTarget(step, NO_ASSETS, [0.3, 0.3], 0.02)).toBeNull();
    expect(pictureSnapTarget(step, NO_ASSETS, [0.3, 0.3], 0.02, { annotations: [xray] })).toEqual({
      at: [0.3, 0.3],
      kind: 'vertex',
    });
  });

  it('snaps a line drawn across the window to the edges of the faces it shows there, and to none of the faces it takes away (review of 18e)', () => {
    // A valley line across the buried face, inside the window: it crosses that face's left edge at (0.3, 0.4).
    const across: KnownDiagramAnnotation = {
      id: 'across',
      kind: 'valley-line',
      from: [0.25, 0.4],
      to: [0.55, 0.4],
    };
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.305, 0.405], 0.02, { annotations: [across] })
    ).toBeNull();
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.305, 0.405], 0.02, { annotations: [across, xray] })
    ).toEqual({
      at: [expect.closeTo(0.3, 9), expect.closeTo(0.4, 9)],
      kind: 'crossing',
    });
    // Where it crosses the face the window takes away, nothing: that edge is not drawn there.
    const top: KnownDiagramAnnotation = {
      id: 'top',
      kind: 'valley-line',
      from: [0.15, 0.4],
      to: [0.25, 0.4],
    };
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.2, 0.4], 0.02, { annotations: [top] })
    ).toMatchObject({ kind: 'crossing' });
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.2, 0.4], 0.02, { annotations: [top, xray] })
    ).toBeNull();
  });

  it('snaps to a point of the picture outside the window though a nearer one inside it is taken away (review of 18e)', () => {
    // The top face's corner (0.2, 0.2) is nearer, inside the window and taken away; the paper's corner is outside it.
    expect(pictureSnapTarget(step, NO_ASSETS, [0.12, 0.12], 0.2)).toMatchObject({ at: [0.2, 0.2] });
    expect(
      pictureSnapTarget(step, NO_ASSETS, [0.12, 0.12], 0.2, { annotations: [xray] })
    ).toMatchObject({ at: [0, 0] });
  });

  it('snaps to the creases a window draws on the face it shows: a crease’s end, and where a line crosses it (R3-16b B)', () => {
    // A Default spread's fold in half, its buried half's crease drawn at x = 0.18 from y = 0.28 down to its edge.
    const spread = defaultSpreadStep({ creases: [[1, 20, 30, 20, 48, 2]] });
    const window: KnownDiagramAnnotation = {
      id: 'xray',
      kind: 'x-ray',
      from: [0.25, 0.25],
      to: [0.25, 0.25],
      radius: 0.15,
      depth: 1,
    };
    // Its end, inside the window: no point of the picture, a target once the window shows the face it is on.
    expect(pictureSnapTarget(spread, NO_ASSETS, [0.185, 0.285], 0.02)).toBeNull();
    expect(
      pictureSnapTarget(spread, NO_ASSETS, [0.185, 0.285], 0.02, { annotations: [window] })
    ).toEqual({
      at: [expect.closeTo(0.18, 9), expect.closeTo(0.28, 9)],
      kind: 'vertex',
    });
    // A line drawn across it in the window snaps where the two cross.
    const across: KnownDiagramAnnotation = {
      id: 'across',
      kind: 'valley-line',
      from: [0.1, 0.35],
      to: [0.3, 0.35],
    };
    expect(
      pictureSnapTarget(spread, NO_ASSETS, [0.185, 0.355], 0.02, { annotations: [across, window] })
    ).toEqual({
      at: [expect.closeTo(0.18, 9), expect.closeTo(0.35, 9)],
      kind: 'crossing',
    });
  });

  it('leaves the picture’s targets outside every window as they were', () => {
    const small: KnownDiagramAnnotation = { ...xray, radius: 0.05 };
    expect(pictureSnapTarget(step, NO_ASSETS, [0.2, 0.2], 0.02, { annotations: [small] })).toEqual(
      pictureSnapTarget(step, NO_ASSETS, [0.2, 0.2], 0.02)
    );
  });
});

describe('guideSnapTarget: an end put down along an Axiom 2 line', () => {
  /** A line as a picture drawn as the paper lies draws it: one run across the reach. */
  const drawn = (line: GuideLine) => guideAcross(line, PICTURE_REACH);
  // The line that folds the top-left corner onto the middle, x + y = 0.5: it crosses the paper's top edge at
  // (0.5, 0), its left edge at (0, 0.5), and the diagonal at (0.25, 0.25).
  const guide = drawn(pointOntoPointLine([0, 0], [0.5, 0.5])!);
  const step = sceneStep(DIAGONAL);
  const near = ([x, y]: [number, number]) => [expect.closeTo(x, 9), expect.closeTo(y, 9)];

  it('snaps to where the line crosses the paper’s edge and the picture’s lines', () => {
    expect(guideSnapTarget(step, NO_ASSETS, guide, [0.48, 0.03], 0.05)).toEqual({
      at: near([0.5, 0]),
      kind: 'crossing',
    });
    expect(guideSnapTarget(step, NO_ASSETS, guide, [0.02, 0.47], 0.05)).toEqual({
      at: near([0, 0.5]),
      kind: 'crossing',
    });
    expect(guideSnapTarget(step, NO_ASSETS, guide, [0.27, 0.24], 0.05)).toEqual({
      at: near([0.25, 0.25]),
      kind: 'crossing',
    });
  });

  it('reaches from the pointer’s foot on the line, however far off the line the pointer is', () => {
    // 0.14 off the line, its foot on the top edge's crossing.
    expect(guideSnapTarget(step, NO_ASSETS, guide, [0.6, 0.1], 0.05)).toEqual({
      at: near([0.5, 0]),
      kind: 'crossing',
    });
    // Nothing on the line near the foot.
    expect(guideSnapTarget(step, NO_ASSETS, guide, [0.4, 0.1], 0.05)).toBeNull();
    expect(guideSnapTarget(step, NO_ASSETS, guide, [0.6, 0.1], 0)).toBeNull();
  });

  it('snaps to a point of the picture on the line, and to nothing where a crease runs along it', () => {
    // The bottom-left corner onto the top-right: the line is the diagonal, through two corners.
    const diagonal = drawn(pointOntoPointLine([0, 1], [1, 0])!);
    expect(guideSnapTarget(step, NO_ASSETS, diagonal, [0.03, 0.01], 0.05)).toEqual({
      at: [0, 0],
      kind: 'corner',
    });
    expect(guideSnapTarget(step, NO_ASSETS, diagonal, [0.5, 0.52], 0.05)).toBeNull();
  });

  it('lands on a point a hair off the line, as worked out from a stored picture, and on none farther off', () => {
    // Through the middle, a little off the diagonal: the corner 3e-4 off it.
    const hair = drawn({ at: [0.5, 0.5], along: [1, 1 + 8e-4] });
    expect(guideSnapTarget(step, NO_ASSETS, hair, [0.02, 0.02], 0.05)).toEqual({
      at: [0, 0],
      kind: 'corner',
    });
    // 3.5e-3 off: past ON_GUIDE, the corner is no point on it — where it crosses the top edge beside it is.
    const off = drawn({ at: [0.5, 0.5], along: [1, 1.01] });
    expect(0.5 * 0.01 * Math.SQRT1_2).toBeGreaterThan(ON_GUIDE);
    expect(guideSnapTarget(step, NO_ASSETS, off, [0.02, 0.02], 0.05)).toMatchObject({
      kind: 'crossing',
    });
  });

  it('snaps to an annotation’s point on the line, and where the line crosses a drawn line', () => {
    const ring = annotation({ kind: 'circle', from: [0.1, 0.4], to: [0.1, 0.4] });
    expect(
      guideSnapTarget(step, NO_ASSETS, guide, [0.12, 0.4], 0.05, { annotations: [ring] })
    ).toEqual({ at: [0.1, 0.4], kind: 'point' });
    const upright = annotation({ kind: 'valley-line', from: [0.2, 0], to: [0.2, 1] });
    expect(
      guideSnapTarget(step, NO_ASSETS, guide, [0.21, 0.31], 0.03, { annotations: [upright] })
    ).toEqual({ at: near([0.2, 0.3]), kind: 'crossing' });
    // A drawn line ending on it: its end, not a crossing worked out there.
    const ending = annotation({ kind: 'valley-line', from: [0.6, 0.9], to: [0.35, 0.15] });
    expect(
      guideSnapTarget(step, NO_ASSETS, guide, [0.36, 0.15], 0.03, { annotations: [ending] })
    ).toEqual({ at: [0.35, 0.15], kind: 'annotation' });
  });

  it('snaps where it crosses a flat fold’s line only where the line is drawn and shows', () => {
    // The sheet, a flap over its top half, a woven patch over the lower right
    // that strokes none of its sides, and a crease cut where the flap covers
    // it, its piece below drawn last, as a spread's capture draws ink.
    const flat = sceneStep(
      [
        face([SQUARE], { face: 0, outline: 'edge' }),
        face([rect(0, 0, 100, 50)], { face: 1, outline: 'edge' }),
        face([rect(60, 60, 90, 90)], { face: 0, group: 'patches' }),
        line('edge', [30, 50], [30, 100], {
          face: 0,
          whole: { a: [30, 0], b: [30, 100], onBoundary: [false, false] },
        }),
      ],
      FLAT
    );
    const across = (y: number) => drawn({ at: [0.5, y], along: [1, 0] });
    // The crease under the flap, where the scene cut it away.
    expect(guideSnapTarget(flat, NO_ASSETS, across(0.25), [0.31, 0.25], 0.05)).toBeNull();
    // Below the flap, where it is drawn.
    expect(guideSnapTarget(flat, NO_ASSETS, across(0.75), [0.31, 0.75], 0.05)).toEqual({
      at: near([0.3, 0.75]),
      kind: 'crossing',
    });
    // The patch's side, which nothing draws.
    expect(guideSnapTarget(flat, NO_ASSETS, across(0.75), [0.61, 0.75], 0.05)).toBeNull();
  });

  it('snaps along a guide that steps, as Spread layers draw one: on its runs, never past them', () => {
    // x + y = 0.5 as far as (0.2, 0.3), then a step to x + y = 0.6 from (0.25, 0.35) to the top edge.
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
    // On the second run, where it crosses the diagonal; where the first run's line would cross it is on no run.
    expect(guideSnapTarget(step, NO_ASSETS, stepped, [0.31, 0.29], 0.05)).toEqual({
      at: near([0.3, 0.3]),
      kind: 'crossing',
    });
    // The foot on the run nearer the pointer.
    expect(guideSnapTarget(step, NO_ASSETS, stepped, [0.26, 0.24], 0.05)).toEqual({
      at: near([0.3, 0.3]),
      kind: 'crossing',
    });
    // Where the first run's line would cross the diagonal, (0.25, 0.25), lies on no run: nothing, though it is near.
    expect(guideSnapTarget(step, NO_ASSETS, stepped, [0.23, 0.26], 0.08)).toBeNull();
    // A run's end on the paper's edge, where the line leaves it.
    expect(guideSnapTarget(step, NO_ASSETS, stepped, [0.02, 0.47], 0.05)).toEqual({
      at: near([0, 0.5]),
      kind: 'crossing',
    });
    expect(guideSnapTarget(step, NO_ASSETS, stepped, [0.58, 0.03], 0.05)).toEqual({
      at: near([0.6, 0]),
      kind: 'crossing',
    });
    expect(guideSnapTarget(step, NO_ASSETS, [], [0.3, 0.3], 0.05)).toBeNull();
  });

  it('snaps an upload only to its annotations, and to where the line crosses theirs', () => {
    const { step: upload, assets } = uploadStep();
    expect(guideSnapTarget(upload, assets, guide, [0.48, 0.03], 0.05)).toBeNull();
    const across = annotation({ kind: 'solid-line', from: [0, 0.1], to: [1, 0.1] });
    expect(
      guideSnapTarget(upload, assets, guide, [0.41, 0.1], 0.05, { annotations: [across] })
    ).toEqual({ at: near([0.4, 0.1]), kind: 'crossing' });
  });

  describe('inside an x-ray’s window, as every snap reads it (Revision 3, R3-22 B)', () => {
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
    // Along the diagonal: through the top face's corner (0.2, 0.2) and the buried face's (0.3, 0.3).
    const diagonal = drawn(pointOntoPointLine([0, 1], [1, 0])!);

    it('takes the corners of the face it takes away from the line, and gives it those of the face it shows', () => {
      expect(guideSnapTarget(stacked, NO_ASSETS, diagonal, [0.21, 0.2], 0.02)).toMatchObject({
        at: [0.2, 0.2],
      });
      expect(
        guideSnapTarget(stacked, NO_ASSETS, diagonal, [0.21, 0.2], 0.02, { annotations: [xray] })
      ).toBeNull();
      expect(guideSnapTarget(stacked, NO_ASSETS, diagonal, [0.31, 0.3], 0.02)).toBeNull();
      expect(
        guideSnapTarget(stacked, NO_ASSETS, diagonal, [0.31, 0.3], 0.02, { annotations: [xray] })
      ).toEqual({ at: near([0.3, 0.3]), kind: 'vertex' });
    });

    it('crosses the edges of the face it shows', () => {
      // x + y = 0.75 meets the buried face's left edge at (0.3, 0.45).
      const across = drawn(pointOntoPointLine([0, 0], [0.75, 0.75])!);
      expect(
        guideSnapTarget(stacked, NO_ASSETS, across, [0.31, 0.45], 0.02, { annotations: [xray] })
      ).toEqual({ at: near([0.3, 0.45]), kind: 'crossing' });
      expect(guideSnapTarget(stacked, NO_ASSETS, across, [0.31, 0.45], 0.02)).toBeNull();
    });
  });
});
