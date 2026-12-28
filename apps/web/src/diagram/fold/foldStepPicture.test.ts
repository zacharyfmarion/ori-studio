import { describe, expect, it } from 'vitest';

import { FOLD_USER_PER_UNIT } from '../../fold/canvas/foldCanvasGeometry';
import { FOLD_PANE_DISPLAY_DEFAULT, foldedPaneScene } from '../../fold/canvas/foldPaneScenes';
import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import type { FoldActionGeometry } from '../../fold/engine/foldEngineWire';
import { diagonalHalfScene, squareScene } from '../../fold/sequence/foldScene.fixtures';
import type { PaperLineItem, PaperScene } from '../../lib/paper/paperScene';
import { withCarriedAnnotations } from '../annotate/annotationCarry';
import { arrowApex, defaultBend } from '../annotate/annotationModel';
import type {
  DiagramCpRender,
  DiagramIdFactory,
  DiagramScenePicture,
  DiagramStep,
  KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { readPaperFaces } from '../document/paperFacesFile';
import { storedScene } from '../pictures/storedScene';
import { flatScenePicture, type CapturedPicture } from '../capture/captureFolded';
import { CAPTURE_PX_PER_UNIT } from '../capture/captureGeometry';
import { foldStepAction, type FoldStepAction } from './foldStepMarkPlan';
import { drawnPathLength, SHORTEST_ARROW_PATH } from './foldArrowLooks';
import { isSolidArrow, PUSH_REACH } from '../annotate/annotationModel';
import { INK_UNITS, mmInPictureUnits } from '../annotate/canvasInk';
import { DIAGRAM_SINK_ARROW_INK } from '../../lib/stepDiagram/diagramInk';
import { valleyHookCubic } from '../../lib/stepDiagram/hookedArrowGeometry';
import {
  foldScenePattern,
  foldStepPicture,
  offTheTurn,
  PATTERN_PER_SHEET_UNIT,
  type FoldStepPictureInput,
} from './foldStepPicture';

const SQUARE = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;

function sequentialIds(): DiagramIdFactory {
  let next = 0;
  return (prefix) => `${prefix}-${(next += 1)}`;
}

/** The diagonal valley fold of the unit square: its line across the square, the top-left corner swung onto the bottom-right. */
const VALLEY: FoldActionGeometry = {
  kind: 'fold',
  direction: 'valley',
  line: [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ],
  spans: [{ from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, hidden: false }],
  moving: [0],
  grip: { at: { x: 0.25, y: 0.75 }, image: { x: 0.75, y: 0.25 }, hidden_at: 0, hidden_image: 1 },
};

/** Step 1 of a square: the diagonal valley, seen before it folds (the flat sheet) or after. */
function input(
  moment: 'before' | 'after',
  action: FoldStepAction | null = VALLEY
): FoldStepPictureInput {
  return {
    shown: moment === 'before' ? squareScene() : diagonalHalfScene(),
    own: { scene: diagonalHalfScene(), step: 1, sheet: SQUARE },
    moment,
    action: moment === 'before' ? action : null,
  };
}

const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };

function sceneOf(captured: CapturedPicture): { picture: DiagramScenePicture; scene: PaperScene } {
  if (captured.kind !== 'picture' || captured.picture.kind !== 'scene')
    throw new Error('a scene picture');
  return { picture: captured.picture, scene: storedScene(captured.picture)! };
}

const lines = (scene: PaperScene) =>
  scene.items.filter((item): item is PaperLineItem => item.kind === 'line');

describe('a Fold step’s picture (D11, D17)', () => {
  it('keeps both pleat line assignments and its editable arrow under back and rotated poses', () => {
    const action: FoldActionGeometry = {
      ...VALLEY,
      direction: 'mountain',
      grip: null,
      spans: [
        { from: { x: 0.1, y: 0.6 }, to: { x: 0.9, y: 0.6 }, hidden: false },
        { from: { x: 0.2, y: 0.4 }, to: { x: 0.8, y: 0.4 }, hidden: false, direction: 'valley' },
      ],
      pleat: { from: { x: 0.6, y: 0.7 }, to: { x: 0.6, y: 0.3 }, kinks: 1 },
    };
    for (const side of ['front', 'back'] as const) {
      for (const rotationDeg of [0, 90]) {
        const result = foldStepPicture(
          input('before', action),
          { ...FLAT, side, rotationDeg },
          sequentialIds()
        );
        expect(result.marks.map((mark) => mark.kind)).toEqual(
          side === 'front'
            ? ['mountain-line', 'valley-line', 'pleat-arrow']
            : ['valley-line', 'mountain-line', 'pleat-arrow']
        );
        expect(result.marks.every((mark) => mark.imported === 'untouched')).toBe(true);
        const arrow = result.marks[2]!;
        expect(arrow.from[rotationDeg === 0 ? 0 : 1]).toBeCloseTo(
          arrow.to[rotationDeg === 0 ? 0 : 1]
        );
      }
    }
  });

  it('draws a push as Lang’s fishtail at its own length, its tip where the engine puts it', () => {
    // The engine's push: a long way down onto the middle of the top edge.
    const action: FoldActionGeometry = {
      ...VALLEY,
      grip: null,
      push: { at: { x: 0.5, y: 1.6 }, toward: { x: 0.5, y: 1 } },
    };
    const [push] = foldStepPicture(input('before', action), FLAT, sequentialIds()).marks.filter(
      (mark) => mark.kind === 'push-arrow'
    );
    if (push?.kind !== 'push-arrow') throw new Error('a push arrow');
    expect(push.look).toBe('fishtail');
    expect(push.imported).toBe('untouched');
    // The tip on the top edge's middle, the arrow coming straight down onto it, as the engine's did.
    expect(push.to[0]).toBeCloseTo(0.5, 9);
    expect(push.to[1]).toBeCloseTo(0, 9);
    expect(push.from[0]).toBeCloseTo(0.5, 9);
    expect(push.from[1]).toBeCloseTo(-PUSH_REACH.fishtail, 9);
  });

  it('draws a sink as its pushed-in paper, toned first in Auto’s colour as the side shown sees it, and its push, solid', () => {
    // The top two fifths of the square pushed in, seen from the front; from the back, the left fifth.
    const top = [
      { x: 0, y: 0.6 },
      { x: 1, y: 0.6 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    const left = [
      { x: 0, y: 0 },
      { x: 0.2, y: 0 },
      { x: 0.2, y: 1 },
      { x: 0, y: 1 },
    ];
    // The engine's picture of it, with a line and a fold arrow, as the mark plan places it for a sink.
    const engine: FoldActionGeometry = {
      ...VALLEY,
      direction: 'mountain',
      line: [
        { x: 0, y: 0.6 },
        { x: 1, y: 0.6 },
      ],
      spans: [{ from: { x: 0, y: 0.6 }, to: { x: 1, y: 0.6 }, hidden: false }],
      push: { at: { x: 0.5, y: 1.4 }, toward: { x: 0.5, y: 1 } },
    };
    const sink: FoldOp = {
      kind: 'open-sink',
      line: {
        via: 'free',
        through: [
          [0, 0.6],
          [1, 0.6],
        ],
      },
      seed: { scope: 'all' },
    };
    const action: FoldStepAction = {
      ...foldStepAction(engine, { op: sink, parent: squareScene() }),
      sunk: { front: [top], back: [left] },
    };
    const marks = (side: 'front' | 'back') =>
      foldStepPicture(input('before', action), { ...FLAT, side }, sequentialIds()).marks;
    const front = marks('front');
    // No line, and no fold arrow: the tone's edge is where it sinks, and the push says the move.
    expect(front.map((mark) => mark.kind)).toEqual(['shade', 'white-arrow']);
    // The Solid Arrow, coming the way the engine's push comes, its tip stood off the point the engine's pushes,
    // at its own length.
    const arrow = front[1]!;
    expect(isSolidArrow(arrow)).toBe(true);
    expect(arrow.imported).toBe('untouched');
    const { length, standoff } = DIAGRAM_SINK_ARROW_INK;
    expect(arrow.to[1]).toBeCloseTo(-standoff * INK_UNITS, 9);
    expect(arrow.from[1]).toBeCloseTo(-(standoff + length) * INK_UNITS, 9);
    expect(arrow.from[0]).toBeCloseTo(arrow.to[0], 9);
    const [shade] = front;
    expect(shade?.imported).toBe('untouched');
    expect(shade?.color).toBeUndefined();
    // The sheet's top in the picture's frame, y down: the picture's top two fifths.
    const ys = shade!.points!.map(([, y]) => y);
    expect(Math.min(...ys)).toBeCloseTo(0, 9);
    expect(Math.max(...ys)).toBeCloseTo(0.4, 9);
    expect(shade!.from).toEqual(shade!.points![0]);
    // From the back, the back's own paper, mirrored as the picture is.
    const back = marks('back');
    expect(back.map((mark) => mark.kind)).toEqual(['shade', 'white-arrow']);
    const xs = back[0]!.points!.map(([x]) => x);
    expect(Math.min(...xs)).toBeCloseTo(0.8, 9);
    expect(Math.max(...xs)).toBeCloseTo(1, 9);
  });

  it('lays a fishtail its own length even when the engine’s tail is nearly on its tip', () => {
    const action: FoldActionGeometry = {
      ...VALLEY,
      grip: null,
      push: { at: { x: 0.5, y: 1.001 }, toward: { x: 0.5, y: 1 } },
    };
    const [push] = foldStepPicture(input('before', action), FLAT, sequentialIds()).marks.filter(
      (mark) => mark.kind === 'push-arrow'
    );
    if (push?.kind !== 'push-arrow') throw new Error('a push arrow');
    expect(Math.hypot(push.to[0] - push.from[0], push.to[1] - push.from[1])).toBeCloseTo(
      PUSH_REACH.fishtail,
      9
    );
  });

  it('draws its crease pattern before the step with the step’s creases as its instruction, and after it as folds', () => {
    const before = sceneOf(
      foldStepPicture(input('before'), { mode: 'crease-pattern', rotationDeg: 0 }).captured
    ).scene;
    expect(
      lines(before)
        .map((line) => line.role)
        .sort()
    ).toEqual(['diagram-valley', 'edge', 'edge', 'edge', 'edge']);
    const after = sceneOf(
      foldStepPicture(input('after'), { mode: 'crease-pattern', rotationDeg: 0 }).captured
    ).scene;
    expect(lines(after).map((line) => line.role)).toContain('valley');
    expect(lines(after).map((line) => line.role)).not.toContain('diagram-valley');
  });

  it('draws the sheet the size Edit draws its paper, about its middle, turned, on the side’s colour', () => {
    const { picture, scene } = sceneOf(
      foldStepPicture(input('after'), { mode: 'crease-pattern', rotationDeg: 90, side: 'back' })
        .captured
    );
    const span = scene.bounds.maxX - scene.bounds.minX;
    expect(span / picture.paperScale!).toBeCloseTo(PATTERN_PER_SHEET_UNIT, 6);
    expect(scene.bounds.minX).toBeCloseTo(-scene.bounds.maxX, 6);
    expect(scene.items.find((item) => item.kind === 'face')).toMatchObject({ side: 'back' });
  });

  it('turns its crease pattern over with Flip creases on the back: mirrored side to side, mountains and valleys swapped', () => {
    const back: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0, side: 'back' };
    const flip: DiagramCpRender = { ...back, flipCreases: true };
    const instruction = (scene: PaperScene) =>
      lines(scene).find((line) => line.role.startsWith('diagram-'))!;
    const plain = instruction(sceneOf(foldStepPicture(input('before'), back).captured).scene);
    const flipped = instruction(sceneOf(foldStepPicture(input('before'), flip).captured).scene);
    expect(plain.role).toBe('diagram-valley');
    expect(flipped.role).toBe('diagram-mountain');
    // The diagonal, mirrored about the sheet's vertical middle: the other diagonal.
    for (const end of ['a', 'b'] as const) {
      expect(flipped[end][0]).toBeCloseTo(-plain[end][0], 6);
      expect(flipped[end][1]).toBeCloseTo(plain[end][1], 6);
    }
    expect(plain.a[0] * plain.a[1]).not.toBeCloseTo(0, 6);
    // After the step, its fold the other way, and the paper still on the back's colour.
    const after = sceneOf(foldStepPicture(input('after'), flip).captured).scene;
    expect(lines(after).map((line) => line.role)).toContain('mountain');
    expect(lines(after).map((line) => line.role)).not.toContain('valley');
    expect(after.items.find((item) => item.kind === 'face')).toMatchObject({ side: 'back' });
    // Kept on the front, where it draws nothing.
    const front: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };
    expect(
      sceneOf(foldStepPicture(input('before'), { ...front, flipCreases: true }).captured).scene
    ).toEqual(sceneOf(foldStepPicture(input('before'), front).captured).scene);
  });

  it('draws the state it shows folded, with its faces on the paper for an enlarged step to anchor to', () => {
    const { picture, scene } = sceneOf(foldStepPicture(input('after'), FLAT).captured);
    expect(scene.items.some((item) => item.kind === 'face')).toBe(true);
    const faces = readPaperFaces(picture.paperFaces);
    expect(faces && typeof faces !== 'symbol' ? faces.faces.rings.length : 0).toBe(2);
  });

  it('draws only the stretches of a fold’s line the viewer sees, none under a layer that stays', () => {
    const action: FoldActionGeometry = {
      ...VALLEY,
      spans: [
        { from: { x: 0, y: 0 }, to: { x: 0.5, y: 0.5 }, hidden: false },
        { from: { x: 0.5, y: 0.5 }, to: { x: 1, y: 1 }, hidden: true },
      ],
    };
    const marks = foldStepPicture(input('before', action), FLAT, sequentialIds()).marks;
    expect(marks.map((mark) => mark.kind)).toEqual(['valley-line', 'valley-arrow']);
    // Every stretch hidden: no line at all, the arrow alone.
    const covered = { ...action, spans: action.spans.map((span) => ({ ...span, hidden: true })) };
    expect(
      foldStepPicture(input('before', covered), FLAT, sequentialIds()).marks.map(
        (mark) => mark.kind
      )
    ).toEqual(['valley-arrow']);
  });

  it('brings the fold’s line and arrow, tagged as the source’s, before a fold — and none after it', () => {
    const before = foldStepPicture(input('before'), FLAT, sequentialIds());
    expect(before.marks.map((mark) => mark.kind)).toEqual(['valley-line', 'valley-arrow']);
    expect(before.marks.every((mark) => mark.imported === 'untouched')).toBe(true);
    // Its tip lands under the layer the fold leaves over it.
    expect(before.marks[1]).toMatchObject({ under: { to: 1 } });
    expect(typeof before.marks[1]!.bend).toBe('number');
    // Every point inside the picture's frame.
    for (const mark of before.marks) {
      for (const [u, v] of [mark.from, mark.to]) {
        expect(u).toBeGreaterThanOrEqual(-1e-9);
        expect(v).toBeGreaterThanOrEqual(-1e-9);
        expect(u).toBeLessThanOrEqual(1 + 1e-9);
        expect(v).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
    expect(foldStepPicture(input('after'), FLAT).marks).toEqual([]);
    expect(
      foldStepPicture(input('before'), { mode: 'crease-pattern', rotationDeg: 0 }).marks
    ).toEqual([]);
  });

  it('names the fold from the back on the back, and puts no end behind there', () => {
    const back = foldStepPicture(input('before'), { ...FLAT, side: 'back' }, sequentialIds()).marks;
    expect(back.map((mark) => mark.kind)).toEqual(['mountain-line', 'mountain-arrow']);
    expect(back[1]!.under).toBeUndefined();
    const front = foldStepPicture(input('before'), FLAT, sequentialIds()).marks;
    // Mirrored left to right: the arrow's tail is on the other side of the picture.
    expect(back[1]!.from[0]).toBeCloseTo(1 - front[1]!.from[0], 6);
  });

  it('draws a precrease’s arrow coming back', () => {
    const precrease = foldStepPicture(
      input('before', { ...VALLEY, kind: 'precrease' }),
      FLAT
    ).marks;
    expect(precrease.map((mark) => mark.kind)).toEqual(['valley-line', 'fold-unfold-arrow']);
  });

  it('circles the points the step names with the Diagram’s point circle, dotted under the layers over it', () => {
    const rings = [
      { at: { x: 0, y: 1 }, behind: 0 },
      { at: { x: 1, y: 0 }, behind: 2 },
    ];
    const marks = foldStepPicture(
      input('before', { ...VALLEY, rings }),
      FLAT,
      sequentialIds()
    ).marks;
    expect(marks.map((mark) => mark.kind)).toEqual([
      'valley-line',
      'circle',
      'circle',
      'valley-arrow',
    ]);
    const [first, second] = marks.filter((mark) => mark.kind === 'circle');
    // The fixed-size point marker References' rings lift to: a centre, no radius.
    expect(first).toMatchObject({ from: [0, 0], to: [0, 0], imported: 'untouched' });
    expect(first!.radius).toBeUndefined();
    expect(first!.under).toBeUndefined();
    // Two layers lie over it in the fold, of which the picture, the flat square, has one.
    expect(second).toMatchObject({ from: [1, 1], under: { from: 1 } });
    // Seen from the back, no end is put behind.
    const back = foldStepPicture(
      input('before', { ...VALLEY, rings }),
      { ...FLAT, side: 'back' },
      sequentialIds()
    ).marks;
    expect(
      back.filter((mark) => mark.kind === 'circle').every((mark) => mark.under === undefined)
    ).toBe(true);
  });

  it('bows an arrow along the paper’s edge over the paper, not off it', () => {
    // Along the bottom edge: bowed away from the picture's middle, as a new arrow is, it would leave the paper.
    const alongEdge: FoldActionGeometry = {
      ...VALLEY,
      kind: 'precrease',
      grip: {
        at: { x: 0.1, y: 0.04 },
        image: { x: 0.9, y: 0.04 },
        hidden_at: 0,
        hidden_image: null,
      },
    };
    const arrow = foldStepPicture(input('before', alongEdge), FLAT, sequentialIds()).marks.find(
      (mark) => mark.kind === 'fold-unfold-arrow'
    )!;
    const apex = arrowApex(arrow.from, arrow.to, arrow.bend!);
    expect(apex[1]).toBeLessThan(1);
    expect(apex[1]).toBeLessThan(arrow.from[1]);
    expect(arrow.bend).toBe(-defaultBend(arrow.from, arrow.to, { width: 1, height: 1 }));
  });

  it('draws every crease a Repeat made as its crease pattern’s instruction, not only its last operation’s', () => {
    // Two creases made by a Repeat of two operations: the state before it was step 0.
    const scene = diagonalHalfScene();
    scene.creases = [
      ...scene.creases.filter((crease) => crease.kind === 'border'),
      {
        id: 4,
        vertices: [0, 0],
        from: { x: 0, y: 0 },
        to: { x: 1, y: 1 },
        kind: 'fold',
        letter: 'valley',
        made_at: 1,
      },
      {
        id: 5,
        vertices: [0, 0],
        from: { x: 0, y: 1 },
        to: { x: 1, y: 0 },
        kind: 'flat',
        letter: 'mountain',
        made_at: 2,
      },
    ];
    const own = { scene, step: 2, sheet: SQUARE };
    const drawn = (since?: number) =>
      lines(
        sceneOf(
          foldStepPicture(
            { ...input('before'), own: { ...own, ...(since !== undefined ? { since } : {}) } },
            { mode: 'crease-pattern', rotationDeg: 0 }
          ).captured
        ).scene
      ).filter((line) => line.role.startsWith('diagram-'));
    expect(
      drawn(0)
        .map((line) => line.role)
        .sort()
    ).toEqual(['diagram-mountain', 'diagram-valley']);
    // A step of one operation, as before: its own crease alone.
    expect(drawn().map((line) => line.role)).toEqual(['diagram-mountain']);
  });

  it('draws a collapse’s crease pattern from the creases dated for it, its thumbnail from its state', () => {
    const asked = input('before');
    // The diagonal as a fold the paper had, where the engine dates it as the step's.
    const creases = asked.own.scene.creases.map((crease) => ({ ...crease, made_at: 0 }));
    const drawn = (own: FoldStepPictureInput['own']) =>
      foldStepPicture({ ...asked, own }, { mode: 'crease-pattern', rotationDeg: 0 });
    const roles = (own: FoldStepPictureInput['own']) =>
      lines(sceneOf(drawn(own).captured).scene).map((line) => line.role);
    expect(roles(asked.own)).toContain('diagram-valley');
    expect(roles({ ...asked.own, creases }).sort()).toEqual([
      'edge',
      'edge',
      'edge',
      'edge',
      'valley',
    ]);
    expect(drawn({ ...asked.own, creases }).thumbnail).toEqual(drawn(asked.own).thumbnail);
  });

  it('spreads the state’s layers, and carries the fold’s marks onto them as a spread pose would', () => {
    const layered: FoldStepPictureInput = { ...input('before'), shown: diagonalHalfScene() };
    const spread = { kind: 'depth' as const, amount: 0.2, toward: 'down' as const };
    const flat = foldStepPicture(layered, FLAT, sequentialIds());
    const spreadOut = foldStepPicture(layered, { ...FLAT, spread }, sequentialIds());
    expect(sceneOf(spreadOut.captured).scene).not.toEqual(sceneOf(flat.captured).scene);
    // The same marks, Fold's, each carried with the paper it lies on — as a
    // step pulled unspread and spread in the Diagram afterwards has them.
    expect(spreadOut.marks.map((mark) => [mark.kind, mark.imported])).toEqual(
      flat.marks.map((mark) => [mark.kind, mark.imported])
    );
    const step = (
      render: DiagramCpRender,
      picture: DiagramScenePicture,
      annotations: KnownDiagramAnnotation[]
    ): DiagramStep => ({
      id: 'step-a',
      revision: 0,
      source: {
        kind: 'fold-step',
        sequence: 'fold-a',
        step: 'fstep-a',
        moment: 'before',
        path: 'fh1:a',
        state: 'fs1:a',
        engine: 1,
        thumbnail: flat.thumbnail,
        render,
      },
      picture,
      annotations,
      annotatedPictureKey: picture.key,
      text: '',
      breakBefore: false,
    });
    const posed = withCarriedAnnotations(
      step(FLAT, sceneOf(flat.captured).picture, flat.marks),
      step({ ...FLAT, spread }, sceneOf(spreadOut.captured).picture, flat.marks),
      {}
    );
    expect(spreadOut.marks).toEqual(posed.annotations);
    expect(spreadOut.marks).not.toEqual(flat.marks);
  });

  it('gives a mark the Depths of the picture its step shows: spread, a layer that lies hidden flat peeks out', () => {
    // Swung in behind both layers of the square folded in half, from their open edge.
    const edge = { from: { x: 0, y: 0 }, to: { x: 1, y: 0 } };
    const behindBoth: FoldActionGeometry = {
      ...VALLEY,
      direction: 'mountain',
      line: [edge.from, edge.to],
      spans: [{ ...edge, hidden: false }],
      grip: {
        at: { x: 0.75, y: -0.25 },
        image: { x: 0.75, y: 0.25 },
        hidden_at: 0,
        hidden_image: 2,
      },
    };
    const layered: FoldStepPictureInput = {
      ...input('before', behindBoth),
      shown: diagonalHalfScene(),
    };
    const underOf = (render: DiagramCpRender) =>
      foldStepPicture(layered, render, sequentialIds()).marks.find(
        (mark) => mark.kind === 'mountain-arrow'
      )!.under;
    expect(underOf(FLAT)).toEqual({ to: 1 });
    const spread = { kind: 'depth' as const, amount: 0.2, toward: 'down' as const };
    expect(underOf({ ...FLAT, spread })).toEqual({ to: 2 });
  });

  it('draws a state as Fold’s folded pane does with the same spread: one picture, at another scale', () => {
    const spread = {
      kind: 'affine' as const,
      amount: 0.2,
      keep: 'top' as const,
      skew: 1,
      axisDeg: 30,
    };
    const diagram = sceneOf(
      flatScenePicture(foldScenePattern(diagonalHalfScene(), 'front'), 0, spread)
    ).scene;
    const fold = foldedPaneScene(diagonalHalfScene(), FOLD_PANE_DISPLAY_DEFAULT, undefined, spread);
    const facesOf = (scene: PaperScene, unit: number) =>
      scene.items.flatMap((item) =>
        item.kind === 'face' ? [item.rings[0]!.map(([x, y]) => [x / unit, y / unit] as const)] : []
      );
    const [ours, theirs] = [
      facesOf(diagram, PATTERN_PER_SHEET_UNIT * CAPTURE_PX_PER_UNIT),
      facesOf(fold, FOLD_USER_PER_UNIT),
    ];
    expect(ours).toHaveLength(theirs.length);
    ours.forEach((ring, face) =>
      ring.forEach(([x, y], corner) => {
        expect(x).toBeCloseTo(theirs[face]![corner]![0], 3);
        expect(y).toBeCloseTo(theirs[face]![corner]![1], 3);
      })
    );
    // And it is spread: the layer under the top one has moved off where it lies flat.
    const unspread = facesOf(
      foldedPaneScene(diagonalHalfScene(), FOLD_PANE_DISPLAY_DEFAULT),
      FOLD_USER_PER_UNIT
    );
    expect(theirs).not.toEqual(unspread);
  });

  it('keeps the step’s crease pattern as its thumbnail', () => {
    const { thumbnail } = foldStepPicture(input('before'), FLAT);
    expect(thumbnail.strokes.map((stroke) => stroke.role)).toContain('valley');
  });
});

describe('a Fold step’s fold arrows, laid as diagrams draw them', () => {
  const all = { scope: 'all' } as const;
  const TAN_22_5 = Math.tan(Math.PI / 8);
  /** Where the bottom edge's middle lands folded onto the diagonal from the bottom-left corner. */
  const ON_DIAGONAL = { x: 0.5 * Math.SQRT1_2, y: 0.5 * Math.SQRT1_2 };

  /** Where a picture of the flat unit square, front up and unturned, draws a sheet point: y down. */
  const onSquare = (x: number, y: number): [number, number] => [x, 1 - y];
  const near = (a: readonly [number, number], b: readonly [number, number]) =>
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-6);
  /** A grip's tail on an edge of the paper that moves, as the front sees it. */
  const ON_EDGE = { grip: { front: { onEdge: true as const } } };

  /** A valley fold of the flat square along `from`–`to`, its grip from `at` to `image`, on an edge of the paper. */
  function valleyOf(
    from: { x: number; y: number },
    to: { x: number; y: number },
    at: { x: number; y: number },
    image: { x: number; y: number }
  ): FoldStepAction {
    return {
      kind: 'fold',
      direction: 'valley',
      line: [from, to],
      spans: [{ from, to, hidden: false }],
      moving: [0],
      grip: { at, image, hidden_at: 0, hidden_image: 0 },
      tails: ON_EDGE,
    };
  }

  const arrowsOf = (marks: readonly KnownDiagramAnnotation[]) =>
    marks.filter((mark) => mark.kind.endsWith('-arrow'));

  /** How far a plain arc's ends are set in from a corner or an edge: 3 mm. */
  const SET_IN = mmInPictureUnits(3);
  /** That along the diagonal of the square, each way: how far a plain arc's ends are set in from its corners. */
  const SET_IN_ALONG = SET_IN * Math.SQRT1_2;

  it('draws a fold’s valley arrow whose tail lies on an edge of the paper it moves as a plain arc, its tail set in square from the edge, and one from inside a face as a plain arc', () => {
    // Said, for the test, to lie on an edge whose paper is to its right.
    const tails = { grip: { front: { onEdge: true as const, inward: { x: 1, y: 0 } } } };
    const [fromEdge] = arrowsOf(
      foldStepPicture(input('before', { ...VALLEY, tails }), FLAT, sequentialIds()).marks
    );
    expect(fromEdge).toMatchObject({ kind: 'valley-arrow' });
    expect(fromEdge!.hook).toBeUndefined();
    near(fromEdge!.from, onSquare(0.25 + SET_IN, 0.75));
    near(fromEdge!.to, onSquare(0.75, 0.25));
    const [inside] = arrowsOf(foldStepPicture(input('before'), FLAT, sequentialIds()).marks);
    expect(inside).toMatchObject({ kind: 'valley-arrow' });
    expect(inside!.hook).toBeUndefined();
    near(inside!.from, onSquare(0.25, 0.75));
  });

  const freeValley = (from: [number, number], to: [number, number]): FoldOp => ({
    kind: 'valley',
    line: { via: 'free', through: [from, to] },
    seed: all,
  });

  it('runs a valley arrow from the corner of the paper that travels farthest to where it lands, hooked round the corner off the paper', () => {
    // The top-right corner folded to the middle, the engine's grip partway out to it.
    const engine: FoldActionGeometry = {
      ...VALLEY,
      line: [
        { x: 0.5, y: 1 },
        { x: 1, y: 0.5 },
      ],
      spans: [{ from: { x: 0.5, y: 1 }, to: { x: 1, y: 0.5 }, hidden: false }],
      grip: {
        at: { x: 0.85, y: 0.85 },
        image: { x: 0.65, y: 0.65 },
        hidden_at: 0,
        hidden_image: 0,
      },
    };
    const placed = foldStepAction(engine, {
      op: freeValley([0.5, 1], [1, 0.5]),
      parent: squareScene(),
    });
    const [arrow] = arrowsOf(foldStepPicture(input('before', placed), FLAT, sequentialIds()).marks);
    expect(arrow).toMatchObject({ kind: 'valley-arrow', hook: true });
    near(arrow!.from, onSquare(1, 1));
    near(arrow!.to, onSquare(0.5, 0.5));
    // Its loop, behind the tail, lies past the corner: off the paper.
    const [p0, p1, p2, p3] = valleyHookCubic(
      { x: arrow!.from[0], y: arrow!.from[1] },
      { x: arrow!.to[0], y: arrow!.to[1] },
      arrow!.bend! > 0 ? 1 : -1,
      INK_UNITS
    )!;
    const behind: [number, number][] = [];
    for (let k = 1; k <= 64; k += 1) {
      const t = k / 64;
      const [a, b, c, d] = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3];
      const point: [number, number] = [
        a * p0.x + b * p1.x + c * p2.x + d * p3.x,
        a * p0.y + b * p1.y + c * p2.y + d * p3.y,
      ];
      // Behind the tail: back from it, away from the head.
      if ((point[0] - 1) * (0.5 - 1) + point[1] * 0.5 < 0) behind.push(point);
    }
    expect(behind.length).toBeGreaterThan(0);
    expect(behind.every(([u, v]) => u > 1 || v < 0)).toBe(true);
  });

  it('draws a bare sheet’s fold along its diagonal as a plain arc, from corner to corner, its ends set in', () => {
    const placed = foldStepAction(VALLEY, {
      op: freeValley([0, 0], [1, 1]),
      parent: squareScene(),
    });
    expect(placed.bareSheetFold).toBe(true);
    const [arrow] = arrowsOf(foldStepPicture(input('before', placed), FLAT, sequentialIds()).marks);
    expect(arrow!.kind).toBe('valley-arrow');
    expect(arrow!.hook).toBeUndefined();
    // The moving half's corner, the farthest of it from the diagonal, onto the one it lands on: its tail 3 mm in
    // along the middle of the corner, its head stopped 3 mm short of the corner it lands on.
    near(arrow!.from, onSquare(SET_IN_ALONG, 1 - SET_IN_ALONG));
    near(arrow!.to, onSquare(1 - SET_IN_ALONG, SET_IN_ALONG));
  });

  it('keeps the engine’s grip for a bare sheet folded in half edge to edge: no tail on an edge folded to an edge', () => {
    const engine: FoldActionGeometry = {
      ...VALLEY,
      line: [
        { x: 0.5, y: 0 },
        { x: 0.5, y: 1 },
      ],
      spans: [{ from: { x: 0.5, y: 0 }, to: { x: 0.5, y: 1 }, hidden: false }],
      grip: { at: { x: 0.15, y: 0.5 }, image: { x: 0.85, y: 0.5 }, hidden_at: 0, hidden_image: 1 },
    };
    const placed = foldStepAction(engine, {
      op: freeValley([0.5, 0], [0.5, 1]),
      parent: squareScene(),
    });
    const [arrow] = arrowsOf(foldStepPicture(input('before', placed), FLAT, sequentialIds()).marks);
    expect(arrow!.hook).toBeUndefined();
    near(arrow!.from, onSquare(0.15, 0.5));
    near(arrow!.to, onSquare(0.85, 0.5));
  });

  it('draws a squash’s arrow as a plain arc from the corner it moves farthest to where it lands', () => {
    // The states either side of a fold along the diagonal stand in for a squash's.
    const placed = foldStepAction(VALLEY, {
      op: { kind: 'squash', flap: [0.25, 0.75], direction: 'valley' },
      parent: squareScene(),
      child: diagonalHalfScene(),
    });
    expect(placed.squash).toBe(true);
    const [arrow] = arrowsOf(foldStepPicture(input('before', placed), FLAT, sequentialIds()).marks);
    expect(arrow).toMatchObject({ kind: 'valley-arrow' });
    expect(arrow!.hook).toBeUndefined();
    near(arrow!.from, onSquare(SET_IN_ALONG, 1 - SET_IN_ALONG));
    near(arrow!.to, onSquare(1 - SET_IN_ALONG, SET_IN_ALONG));
  });

  /**
   * One of two flaps sharing their tip, (0.5, 1): a triangle down to y = 0.6 on one side of x = 0.5, out to `side`,
   * its fold's grip at `at` landing on `image`, the tip landing on `lands`, its fold along `line`.
   */
  const sharedTipFlap = (
    side: number,
    line: readonly [{ x: number; y: number }, { x: number; y: number }],
    at: { x: number; y: number },
    image: { x: number; y: number },
    lands: { x: number; y: number }
  ): FoldStepAction => ({
    ...valleyOf(line[0], line[1], at, image),
    tails: {
      grip: {
        front: {
          onEdge: true,
          corner: {
            grip: { at: { x: 0.5, y: 1 }, image: lands, hidden_at: 0, hidden_image: 0 },
            flap: [
              [
                { x: 0.5, y: 1 },
                { x: side, y: 0.6 },
                { x: 0.5, y: 0.6 },
              ],
            ],
          },
        },
      },
    },
  });

  it('runs each of two flaps’ arrows from the tip they share where they fan out from it, as plain arcs, set in along its own flap so the tails stand apart', () => {
    // Each flap folded out to its own side, along a line from (0.5, 0.6) through (0.5 ∓ 0.15, 0.8): the tip lands
    // on (0.116, 0.712) and on its mirror image.
    const out = (way: number) =>
      sharedTipFlap(
        0.5 + way * 0.3,
        [
          { x: 0.5, y: 0.6 },
          { x: 0.5 + way * 0.15, y: 0.8 },
        ],
        { x: 0.5 + way * 0.05, y: 0.85 },
        { x: 0.5 + way * 0.226, y: 0.718 },
        { x: 0.5 + way * 0.384, y: 0.712 }
      );
    const arrows = arrowsOf(
      foldStepPicture({ ...input('before', out(-1)), merged: [out(1)] }, FLAT, sequentialIds())
        .marks
    );
    expect(arrows).toHaveLength(2);
    for (const [arrow, way] of [
      [arrows[0]!, -1],
      [arrows[1]!, 1],
    ] as const) {
      expect(arrow.hook).toBeUndefined();
      // 3 mm in from the tip along the middle of its flap's corner there, which runs down and out.
      const length = Math.hypot(0.6, 1.8);
      near(arrow.from, [0.5 + (way * 0.6 * SET_IN) / length, (1.8 * SET_IN) / length]);
      // To where the fold lands the tip, inside the paper.
      near(arrow.to, onSquare(0.5 + way * 0.384, 0.712));
    }
    // One of them alone runs from the tip too, its fold taking it along an edge of its flap: a plain arc.
    const [alone] = arrowsOf(
      foldStepPicture(input('before', out(-1)), FLAT, sequentialIds()).marks
    );
    expect(alone!.hook).toBeUndefined();
    expect(Math.hypot(alone!.from[0] - 0.5, alone!.from[1])).toBeCloseTo(SET_IN, 12);
  });

  it('keeps each fold’s grip where two flaps that share a tip land it together: one arrow drawn twice would be a lens', () => {
    // Both halves folded down together along y = 0.6: the tip lands on (0.5, 0.2) for each.
    const down = (way: number) =>
      sharedTipFlap(
        0.5 + way * 0.3,
        [
          { x: 0, y: 0.6 },
          { x: 1, y: 0.6 },
        ],
        { x: 0.5 + way * 0.1, y: 0.9 },
        { x: 0.5 + way * 0.1, y: 0.3 },
        { x: 0.5, y: 0.2 }
      );
    const arrows = arrowsOf(
      foldStepPicture({ ...input('before', down(-1)), merged: [down(1)] }, FLAT, sequentialIds())
        .marks
    );
    expect(arrows).toHaveLength(2);
    for (const [arrow, way] of [
      [arrows[0]!, -1],
      [arrows[1]!, 1],
    ] as const) {
      // Each from its own fold's grip, on its own flap, to where its fold lands that: plain, apart.
      expect(arrow.hook).toBeUndefined();
      near(arrow.from, onSquare(0.5 + way * 0.1, 0.9));
      near(arrow.to, onSquare(0.5 + way * 0.1, 0.3));
    }
  });

  it('draws a short arrow, one from behind a flap and one from a circled point as plain arcs', () => {
    // 4.8 mm across: short of the 5 mm a hook needs, its path, 5.0 mm, long enough to draw.
    const short = {
      ...VALLEY,
      tails: ON_EDGE,
      grip: { ...VALLEY.grip!, at: { x: 0.466, y: 0.534 }, image: { x: 0.534, y: 0.466 } },
    };
    const behind = { ...VALLEY, tails: ON_EDGE, grip: { ...VALLEY.grip!, hidden_at: 1 } };
    const circled = { ...VALLEY, tails: ON_EDGE, rings: [{ at: VALLEY.grip!.at, behind: 0 }] };
    for (const action of [short, behind, circled]) {
      const [arrow] = arrowsOf(
        foldStepPicture(input('before', action), FLAT, sequentialIds()).marks
      );
      expect(arrow!.kind).toBe('valley-arrow');
      expect(arrow!.hook).toBeUndefined();
    }
  });

  /** The diagonal valley, its grip `reach` either side of the square's middle, its tail on an edge. */
  const gripped = (reach: number, tails: FoldStepAction['tails'] = ON_EDGE): FoldStepAction => ({
    ...VALLEY,
    tails,
    grip: {
      ...VALLEY.grip!,
      at: { x: 0.5 - reach, y: 0.5 + reach },
      image: { x: 0.5 + reach, y: 0.5 - reach },
    },
  });
  /** The higher cut round 7 tried and put back: 1.75 of the arrow's 2.81 mm head, 4.92 mm. */
  const HIGHER_CUT = mmInPictureUnits(1.75 * 2.81);

  it('leaves out an arrow drawn under 1.5 of its head, its line saying the fold alone', () => {
    // 3.68 mm across, its path 3.85 mm: under 1.5 of its 2.81 mm head, 4.22 mm.
    const marks = foldStepPicture(input('before', gripped(0.026)), FLAT, sequentialIds()).marks;
    expect(marks.map((mark) => mark.kind)).toEqual(['valley-line']);
  });

  it('draws an arrow over 1.5 of its head though under 1.75 of it (round 7)', () => {
    // 4.38 mm across, its path 4.59 mm: over 1.5 of its head, 4.22 mm, and under the 4.92 mm of the higher cut round 7
    // tried and put back.
    const [arrow, ...others] = arrowsOf(
      foldStepPicture(input('before', gripped(0.031)), FLAT, sequentialIds()).marks
    );
    expect(others).toHaveLength(0);
    expect(arrow!.kind).toBe('valley-arrow');
    expect(drawnPathLength(arrow!)).toBeGreaterThanOrEqual(SHORTEST_ARROW_PATH);
    expect(drawnPathLength(arrow!)).toBeLessThan(HIGHER_CUT);
  });

  it('leaves out an arrow its set-in takes under 1.5 of its head, not set in less to keep it drawn (round 7)', () => {
    // Said, for the test, to lie on an edge square to the arrow, its paper toward the head, as a strip's tail does.
    const square = {
      grip: { front: { onEdge: true as const, inward: { x: Math.SQRT1_2, y: -Math.SQRT1_2 } } },
    };
    // 4.53 mm across, its path 4.74 mm: long enough to draw as it stands. Its tail set in a fifth of it, 0.9 mm, along
    // the way in, its path is 3.79 mm: under 4.22 mm, so the step leaves it out, as round 6b, which set it in less to
    // keep it drawn, did not.
    const marks = foldStepPicture(
      input('before', gripped(0.032, square)),
      FLAT,
      sequentialIds()
    ).marks;
    expect(marks.map((mark) => mark.kind)).toEqual(['valley-line']);
  });

  it('draws a kite’s two arrows as plain arcs, mirrored across the diagonal, each tail set in square from its edge', () => {
    // The bottom edge, then the left, folded onto the diagonal: one step drawn of the two. Each grip on an edge, the
    // way into the paper square from it said, as the mark plan says it.
    const fromEdge = (action: FoldStepAction, inward: { x: number; y: number }) => ({
      ...action,
      tails: { grip: { front: { onEdge: true as const, inward } } },
    });
    const bottom = fromEdge(
      valleyOf({ x: 0, y: 0 }, { x: 1, y: TAN_22_5 }, { x: 0.5, y: 0 }, ON_DIAGONAL),
      { x: 0, y: 1 }
    );
    const left = fromEdge(
      valleyOf({ x: 0, y: 0 }, { x: TAN_22_5, y: 1 }, { x: 0, y: 0.5 }, ON_DIAGONAL),
      { x: 1, y: 0 }
    );
    const marks = foldStepPicture(
      { ...input('before', bottom), merged: [left] },
      FLAT,
      sequentialIds()
    ).marks;
    const [up, across] = arrowsOf(marks);
    expect(up).toMatchObject({ kind: 'valley-arrow' });
    expect(across).toMatchObject({ kind: 'valley-arrow' });
    // A tail on an edge never loops.
    expect([up!.hook, across!.hook]).toEqual([undefined, undefined]);
    expect(Math.sign(up!.bend!)).toBe(-Math.sign(across!.bend!));
    // Each tail 3 mm in from its edge, square to it: mirror images across the diagonal still.
    near(up!.from, onSquare(0.5, SET_IN));
    near(across!.from, onSquare(SET_IN, 0.5));
    // The two heads land on one point, and each stops 0.6 mm short of it.
    const apart = Math.hypot(up!.to[0] - across!.to[0], up!.to[1] - across!.to[1]);
    expect(apart).toBeGreaterThan(mmInPictureUnits(0.6));
    expect(apart).toBeLessThanOrEqual(mmInPictureUnits(1.2) + 1e-12);
  });

  describe('a turn of folds whose grips the engine does not all turn', () => {
    type SheetPoint = { x: number; y: number };
    /** A quarter turn of the square about its middle, `k` times. */
    const turned = ({ x, y }: SheetPoint, k: number): SheetPoint =>
      k === 0 ? { x, y } : turned({ x: 1 - y, y: x }, k - 1);
    /**
     * The flat square's bottom-right corner folded to the middle, turned `k` quarters, its arrow from the
     * engine's grip at `at` — no corner said, as where the step's folds share the one that travels farthest.
     */
    function cornerIn(k: number, at: SheetPoint): FoldStepAction {
      const [from, to] = [turned({ x: 0.5, y: 0 }, k), turned({ x: 1, y: 0.5 }, k)];
      const [dx, dy] = [to.x - from.x, to.y - from.y];
      const t = ((at.x - from.x) * dx + (at.y - from.y) * dy) / (dx * dx + dy * dy);
      // Where the fold lands the grip: its mirror image in the line.
      const image = { x: 2 * (from.x + dx * t) - at.x, y: 2 * (from.y + dy * t) - at.y };
      const engine: FoldActionGeometry = {
        ...VALLEY,
        line: [from, to],
        spans: [{ from, to, hidden: false }],
        grip: { at, image, hidden_at: 0, hidden_image: 0 },
      };
      const { tails: _tails, ...placed } = foldStepAction(engine, {
        op: freeValley([from.x, from.y], [to.x, to.y]),
        parent: squareScene(),
      });
      return placed;
    }
    // Three grips one turned onto the next; the fourth fold's grip the mirror image of its turned copy, (0.05, 0.15).
    const GRIP = { x: 0.85, y: 0.05 };
    const step = (folds: readonly FoldStepAction[]) =>
      arrowsOf(
        foldStepPicture(
          { ...input('before', folds[0]!), merged: folds.slice(1) },
          FLAT,
          sequentialIds()
        ).marks
      );
    const folds = [0, 1, 2].map((k) => cornerIn(k, turned(GRIP, k)));
    const odd = cornerIn(3, { x: 0.15, y: 0.05 });

    it('draws the fourth arrow as its neighbour’s turned, landed by its own fold, all four on one side', () => {
      const arrows = step([...folds, odd]);
      expect(arrows).toHaveLength(4);
      near(arrows[3]!.from, onSquare(0.05, 0.15));
      near(arrows[3]!.to, onSquare(0.35, 0.45));
      expect(new Set(arrows.map((arrow) => Math.sign(arrow.bend!))).size).toBe(1);
      // The other three stay where they were.
      for (const [k, arrow] of arrows.slice(0, 3).entries()) {
        const at = turned(GRIP, k);
        near(arrow.from, onSquare(at.x, at.y));
      }
    });

    it('leaves it where its copy’s tail is off the paper its fold moves as the picture shows it', () => {
      // Each fold's moving paper seen only at its corner's tip: no grip on it, the copy's neither.
      const tip = (k: number) =>
        [
          { x: 0.9, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 0.1 },
        ].map((point) => turned(point, k));
      const hidden = [...folds, odd].map((fold, k) => ({
        ...fold,
        movingPaper: { front: [tip(k)] },
      }));
      const arrows = step(hidden);
      near(arrows[3]!.from, onSquare(0.15, 0.05));
      near(arrows[3]!.to, onSquare(0.45, 0.35));
    });

    it('leaves it where the picture shows the fourth fold moving other paper than the rest: no turn of folds', () => {
      // Its flap seen only near its corner, the rest under paper that stays.
      const covered = {
        ...odd,
        movingPaper: {
          front: [
            [
              { x: 0, y: 0 },
              { x: 0.3, y: 0 },
              { x: 0, y: 0.3 },
            ],
          ],
        },
      };
      const arrows = step([...folds, covered]);
      near(arrows[3]!.from, onSquare(0.15, 0.05));
      near(arrows[3]!.to, onSquare(0.45, 0.35));
    });

    /** A grip's mirror image across its own corner's flap, the line from its corner through the middle. */
    const acrossFlap = ({ x, y }: SheetPoint, k: number): SheetPoint =>
      k % 2 === 0 ? { x: 1 - y, y: 1 - x } : { x: y, y: x };
    /** Two mirrored pairs: the first two grips `GRIP` turned and the other two the mirror images of theirs, or the other way round. */
    const pairs = (firstTurned: boolean) =>
      [0, 1, 2, 3].map((k) => {
        const turnedGrip = k < 2 ? firstTurned : !firstTurned;
        return cornerIn(k, turnedGrip ? turned(GRIP, k) : acrossFlap(turned(GRIP, k), k));
      });

    it('draws two mirrored pairs of one turn as one pinwheel: the pair the first fold is not in as its arrow turned', () => {
      const arrows = step(pairs(true));
      expect(arrows).toHaveLength(4);
      // Every tail the first's turned, the first pair's where they were; each head where its own fold lands it.
      for (const [k, arrow] of arrows.entries()) {
        const at = turned(GRIP, k);
        near(arrow.from, onSquare(at.x, at.y));
      }
      near(arrows[2]!.to, onSquare(0.45, 0.65));
      near(arrows[3]!.to, onSquare(0.35, 0.45));
      expect(new Set(arrows.map((arrow) => Math.sign(arrow.bend!))).size).toBe(1);
      // The first fold's pair mirrored instead: the other pair is drawn as that, the other pinwheel.
      const mirrored = step(pairs(false));
      for (const [k, arrow] of mirrored.entries()) {
        const at = acrossFlap(turned(GRIP, k), k);
        near(arrow.from, onSquare(at.x, at.y));
      }
      expect(new Set(mirrored.map((arrow) => Math.sign(arrow.bend!))).size).toBe(1);
      expect(Math.sign(mirrored[0]!.bend!)).toBe(-Math.sign(arrows[0]!.bend!));
    });

    it('redraws, of a turn’s arrows sorted into halves of turned copies, only one off it or an even half', () => {
      /** Arrows in the halves `of` names: turned copies of one another where in one half. */
      const halves =
        (...of: number[]) =>
        (n: number, m: number) =>
          of[n] === of[m];
      // All turned copies, or split some other way: none.
      expect(offTheTurn(4, halves(0, 0, 0, 0), 0)).toEqual([]);
      expect(offTheTurn(6, halves(0, 0, 0, 0, 1, 1), 0)).toEqual([]);
      expect(offTheTurn(6, halves(0, 0, 1, 1, 2, 2), 0)).toEqual([]);
      // One arrow short: that one, as the one before it, or after it where it is first.
      expect(offTheTurn(4, halves(0, 0, 0, 1), 0)).toEqual([[3, 2]]);
      expect(offTheTurn(4, halves(1, 0, 0, 0), 0)).toEqual([[0, 1]]);
      // Split evenly: the half the first fold is not in, as the first fold's.
      expect(offTheTurn(4, halves(0, 0, 1, 1), 0)).toEqual([
        [2, 0],
        [3, 0],
      ]);
      expect(offTheTurn(4, halves(0, 0, 1, 1), 3)).toEqual([
        [0, 3],
        [1, 3],
      ]);
    });

    it('leaves two mirrored pairs as they are where a copy’s tail is off the paper its fold moves', () => {
      const tip = (k: number) =>
        [
          { x: 0.9, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 0.1 },
        ].map((point) => turned(point, k));
      const hidden = pairs(true).map((fold, k) => ({ ...fold, movingPaper: { front: [tip(k)] } }));
      const arrows = step(hidden);
      for (const [k, arrow] of arrows.entries()) {
        const at = k < 2 ? turned(GRIP, k) : acrossFlap(turned(GRIP, k), k);
        near(arrow.from, onSquare(at.x, at.y));
      }
    });
  });

  describe('a tuck’s arrow run into its pocket', () => {
    /**
     * The square's top half folded down along y = 0.5 and tucked: the engine's grip, from (0.5, 0.9) to
     * (0.5, 0.1), lands off its pocket, a box under paper that stays, x 0.1 to 0.3 from `low` to `low` + 0.1;
     * of the flap as drawn, only its corner `corner` goes in.
     */
    function tuck(low: number, corner: { x: number; y: number }): FoldStepAction {
      const [from, to] = [
        { x: 0, y: 0.5 },
        { x: 1, y: 0.5 },
      ];
      const box = [
        { x: 0.1, y: low },
        { x: 0.3, y: low },
        { x: 0.3, y: low + 0.1 },
        { x: 0.1, y: low + 0.1 },
      ];
      return {
        kind: 'fold',
        direction: 'valley',
        line: [from, to],
        spans: [{ from, to, hidden: false }],
        moving: [0],
        grip: { at: { x: 0.5, y: 0.9 }, image: { x: 0.5, y: 0.1 }, hidden_at: 0, hidden_image: 0 },
        pocket: { front: [box], back: [] },
        tuckFlap: { front: { corners: [corner], edges: [] } },
      };
    }
    const arrowOf = (action: FoldStepAction) =>
      arrowsOf(foldStepPicture(input('before', action), FLAT, sequentialIds()).marks)[0]!;

    it('runs from the paper that goes in where that keeps most of the length of the fold’s own arrow', () => {
      // From near the top: 0.7 of the grip's 0.8, dotted from the fold line, where it goes into the pocket.
      const arrow = arrowOf(tuck(0.1, { x: 0.2, y: 0.85 }));
      near(arrow.from, onSquare(0.2, 0.85));
      near(arrow.to, onSquare(0.2, 0.15));
      expect(arrow.under).toEqual({ to: 1 });
    });

    it('keeps the fold’s own arrow, solid, where only a sliver by the fold line goes in: a stub', () => {
      // From just above the line: 0.2 of 0.8. The grip's arrow stays, drawn as any fold's: in front.
      const arrow = arrowOf(tuck(0.35, { x: 0.2, y: 0.6 }));
      near(arrow.from, onSquare(0.5, 0.9));
      near(arrow.to, onSquare(0.5, 0.1));
      expect(arrow.under).toBeUndefined();
    });
  });

  /** The flat square's top strip folded along y = 0.75, the grip in the middle of it. */
  function stripFold(kind: 'valley' | 'mountain') {
    const line = [
      { x: 0, y: 0.75 },
      { x: 1, y: 0.75 },
    ] as const;
    const engine: FoldActionGeometry = {
      kind: 'fold',
      direction: kind,
      line: [line[0], line[1]],
      spans: [{ from: line[0], to: line[1], hidden: false }],
      moving: [0],
      grip: {
        at: { x: 0.5, y: 0.875 },
        image: { x: 0.5, y: 0.625 },
        hidden_at: 0,
        hidden_image: 1,
      },
    };
    const op: FoldOp = {
      kind,
      line: {
        via: 'free',
        through: [
          [0, 0.75],
          [1, 0.75],
        ],
      },
      seed: all,
    };
    return foldStepAction(engine, { op, parent: squareScene() });
  }

  it('hooks a mountain fold’s arrow round the free edge of the paper it moves, its tip tucked under and hidden', () => {
    const [arrow] = arrowsOf(
      foldStepPicture(input('before', stripFold('mountain')), FLAT, sequentialIds()).marks
    );
    expect(arrow).toMatchObject({
      kind: 'mountain-arrow',
      hook: true,
      under: { to: 1, hidden: true },
    });
    // Round the top edge, at its middle: 4 mm wide, the tail 1 mm and the tip 0.7 mm inside the edge.
    expect(arrow!.from[1]).toBeCloseTo(mmInPictureUnits(1), 9);
    expect(arrow!.to[1]).toBeCloseTo(mmInPictureUnits(0.7), 9);
    expect(Math.abs(arrow!.to[0] - arrow!.from[0])).toBeCloseTo(mmInPictureUnits(4), 9);
    expect((arrow!.to[0] + arrow!.from[0]) / 2).toBeCloseTo(0.5, 9);
  });

  it('loops once over a flap folded behind that brings two pairs of points together, and once over each of two flaps', () => {
    const strip = stripFold('mountain');
    const edge = strip.freeEdges!.grip!.front!;
    const marksOf = (action: FoldStepAction) =>
      foldStepPicture(input('before', action), FLAT, sequentialIds()).marks;
    const middle = ({ from, to }: KnownDiagramAnnotation) => (from[0] + to[0]) / 2;
    // The strip's two corners, each onto its side of the square, both pairs circled.
    const [left, right] = [0, 1].map((x) => ({
      at: { x, y: 1 },
      image: { x, y: 0.5 },
      hidden_at: 0,
      hidden_image: 1,
    }));
    // Between named points an arrow is not the paper's that travels farthest.
    const { tails: _tails, ...named } = strip;
    const twoPairs: FoldStepAction = {
      ...named,
      grip: left!,
      secondGrip: right!,
      rings: [left!, right!]
        .flatMap(({ at, image }) => [at, image])
        .map((at) => ({ at, behind: 0 })),
      freeEdges: { grip: { front: edge }, secondGrip: { front: edge } },
    };
    const marks = marksOf(twoPairs);
    expect(marks.filter((mark) => mark.kind === 'circle')).toHaveLength(4);
    const [alone] = arrowsOf(marksOf(strip));
    const loops = arrowsOf(marks);
    expect(loops).toHaveLength(1);
    expect(loops[0]).toMatchObject({ hook: true, under: { to: 1, hidden: true } });
    expect(middle(loops[0]!)).toBeCloseTo(middle(alone!), 9);
    // Two flaps with a gap between them, a corner of each circled: a loop over the middle of each.
    const flap = (x: number) => ({
      ...edge,
      from: { x, y: 0.75 },
      at: { x, y: 1 },
      ends: [
        { x: x - 0.2, y: 1 },
        { x: x + 0.2, y: 1 },
      ] as const,
    });
    const apart = arrowsOf(
      marksOf({
        ...twoPairs,
        freeEdges: { grip: { front: flap(0.2) }, secondGrip: { front: flap(0.8) } },
      })
    );
    expect(apart.map(({ hook }) => hook)).toEqual([true, true]);
    expect(middle(apart[0]!)).toBeCloseTo(0.2, 9);
    expect(middle(apart[1]!)).toBeCloseTo(0.8, 9);
    // Paper out of sight from the front has no edge there to loop over: its arrow joins its points.
    const ends = ([one, two]: KnownDiagramAnnotation[]) => [one!.from, two!.from];
    const circles = marks.filter((mark) => mark.kind === 'circle');
    const unseen = marksOf({ ...twoPairs, freeEdges: { grip: { back: edge } } });
    expect(arrowsOf(unseen).map(({ hook }) => hook)).toEqual([undefined, undefined]);
    expect(arrowsOf(unseen).map(({ from, to }) => [from, to])).toEqual([
      ends(circles.slice(0, 2)),
      ends(circles.slice(2)),
    ]);
    const oneSeen = arrowsOf(marksOf({ ...twoPairs, freeEdges: { grip: { front: flap(0.2) } } }));
    expect(oneSeen.map(({ hook }) => hook)).toEqual([true, undefined]);
    expect([oneSeen[1]!.from, oneSeen[1]!.to]).toEqual(ends(circles.slice(2)));
  });

  it('hooks the arrow of a fold seen from the back as a mountain fold round its edge, and puts nothing behind there', () => {
    const marks = foldStepPicture(
      input('before', stripFold('valley')),
      { ...FLAT, side: 'back' },
      sequentialIds()
    ).marks;
    const [arrow] = arrowsOf(marks);
    expect(arrow).toMatchObject({ kind: 'mountain-arrow', hook: true });
    expect(arrow!.under).toBeUndefined();
    expect(arrow!.from[1]).toBeCloseTo(mmInPictureUnits(1), 9);
    // Seen from the front it is the valley fold it is: an edge folded to an edge, its tail the engine's, inside
    // the strip — a plain arc.
    const [front] = arrowsOf(
      foldStepPicture(input('before', stripFold('valley')), FLAT, sequentialIds()).marks
    );
    expect(front).toMatchObject({ kind: 'valley-arrow' });
    expect(front!.hook).toBeUndefined();
  });

  /**
   * The flat square's top-right corner folded behind along x + y = 1.5, as the mark plan gives the tip it
   * finds: the tip, where the fold lands it, what a U across it is placed by, and, `off` from where it lands
   * along the diagonal, the nearest point of the paper that stays still — none where it lands on that paper.
   */
  function cornerBehind(off?: number): FoldStepAction {
    const line = [
      { x: 0.5, y: 1 },
      { x: 1, y: 0.5 },
    ] as const;
    const tip = { at: { x: 1, y: 1 }, image: { x: 0.5, y: 0.5 }, hidden_at: 0, hidden_image: 1 };
    const sides = [
      { x: 1, y: 0.5 },
      { x: 0.5, y: 1 },
    ] as const;
    const landsOff =
      off === undefined ? null : { x: 0.5 - off * Math.SQRT1_2, y: 0.5 - off * Math.SQRT1_2 };
    return {
      kind: 'fold',
      direction: 'mountain',
      line: [line[0], line[1]],
      spans: [{ from: line[0], to: line[1], hidden: false }],
      moving: [0],
      grip: tip,
      freeEdges: {
        grip: {
          front: {
            from: { x: 0.75, y: 0.75 },
            at: { x: 1, y: 1 },
            ends: sides,
            tip,
            across: { from: { x: 0.75, y: 0.75 }, sides },
            ...(landsOff ? { landsOff } : {}),
          },
        },
      },
    };
  }

  it('stands a mountain fold’s U on a tip it lands behind the paper that stays still or within 1 mm of it, and loops its arrow to where it lands farther clear', () => {
    const mm = mmInPictureUnits;
    const arrowOf = (action: FoldStepAction) =>
      arrowsOf(foldStepPicture(input('before', action), FLAT, sequentialIds()).marks)[0]!;
    for (const action of [cornerBehind(), cornerBehind(mm(0.9))]) {
      const u = arrowOf(action);
      expect(u).toMatchObject({
        kind: 'mountain-arrow',
        hook: true,
        under: { to: 1, hidden: true },
      });
      near(u.standsOn!, onSquare(1, 1));
    }
    const loop = arrowOf(cornerBehind(mm(1.1)));
    expect(loop).toMatchObject({ kind: 'mountain-arrow', hook: 'tip', under: { to: 1 } });
    expect(loop.standsOn).toBeUndefined();
    near(loop.from, onSquare(1, 1));
    near(loop.to, onSquare(0.5, 0.5));
  });

  /** Out from the line through (0.4, 1) and (1, 0.6) toward the top-right corner, and the corner's distance from it. */
  const OUT_TO_CORNER = { x: 2 / Math.sqrt(13), y: 3 / Math.sqrt(13) };
  const CORNER_FAR = 1.2 / Math.sqrt(13);

  /**
   * The flat square's top-right corner folded behind along the line through (0.4, 1) and (1, 0.6), as the mark
   * plan gives it: the walk out from the middle of the fold, (0.7, 0.8), leaves the top edge at (5/6, 1), short of
   * the corner, which travels farthest — the tip, the walk out to it starting from its foot on the fold line.
   * `sides`, its two edges as the plan reads them; `off` from where it lands, the nearest point of the paper that
   * stays still — none where it lands on that paper.
   */
  function farthestCornerBehind({
    off,
    sides = [
      { x: 1, y: 0.6 },
      { x: 0.4, y: 1 },
    ],
  }: {
    off?: number;
    sides?: readonly [{ x: number; y: number }, { x: number; y: number }];
  } = {}): FoldStepAction {
    const line = [
      { x: 0.4, y: 1 },
      { x: 1, y: 0.6 },
    ] as const;
    const across = (by: number) => ({
      x: 1 - OUT_TO_CORNER.x * by,
      y: 1 - OUT_TO_CORNER.y * by,
    });
    const tip = {
      at: { x: 1, y: 1 },
      image: across(2 * CORNER_FAR),
      hidden_at: 0,
      hidden_image: 1,
    };
    const landsOff = off === undefined ? null : across(2 * CORNER_FAR + off);
    return {
      kind: 'fold',
      direction: 'mountain',
      line: [line[0], line[1]],
      spans: [{ from: line[0], to: line[1], hidden: false }],
      moving: [0],
      grip: { at: { x: 0.8, y: 0.95 }, image: { x: 0.6, y: 0.65 }, hidden_at: 0, hidden_image: 1 },
      freeEdges: {
        grip: {
          front: {
            from: { x: 0.7, y: 0.8 },
            at: { x: 5 / 6, y: 1 },
            ends: [
              { x: 0.4, y: 1 },
              { x: 1, y: 1 },
            ],
            tip,
            farthest: true,
            across: { from: across(CORNER_FAR), sides },
            ...(landsOff ? { landsOff } : {}),
          },
        },
      },
    };
  }

  it('stands a mountain fold’s U on the corner that travels farthest past where the walk from the middle of the fold leaves the paper, and keeps the edge’s hook where it lands clear or no U stands on it', () => {
    const mm = mmInPictureUnits;
    const arrowOf = (action: FoldStepAction) =>
      arrowsOf(foldStepPicture(input('before', action), FLAT, sequentialIds()).marks)[0]!;
    const u = arrowOf(farthestCornerBehind());
    expect(u).toMatchObject({ kind: 'mountain-arrow', hook: true, under: { to: 1, hidden: true } });
    near(u.standsOn!, onSquare(1, 1));
    // Its chord square to the walk out from the corner's foot, so its middle runs square to the fold line.
    const chord = [u.to[0] - u.from[0], u.to[1] - u.from[1]];
    expect(chord[0] * OUT_TO_CORNER.x - chord[1] * OUT_TO_CORNER.y).toBeCloseTo(0, 9);
    // Landing clear of the paper that stays, it does not loop as a tip the walk finds does: the arrow hooks round
    // the top edge where the walk leaves it. So it does where the corner's edges are too narrow for a U.
    const narrow = [10, -10].map((turn) => {
      const by = (turn * Math.PI) / 180;
      const [x, y] = [-OUT_TO_CORNER.x, -OUT_TO_CORNER.y];
      return {
        x: 1 + 0.4 * (x * Math.cos(by) - y * Math.sin(by)),
        y: 1 + 0.4 * (x * Math.sin(by) + y * Math.cos(by)),
      };
    }) as [{ x: number; y: number }, { x: number; y: number }];
    for (const action of [
      farthestCornerBehind({ off: mm(1.1) }),
      farthestCornerBehind({ sides: narrow }),
    ]) {
      const hook = arrowOf(action);
      expect(hook).toMatchObject({
        kind: 'mountain-arrow',
        hook: true,
        under: { to: 1, hidden: true },
      });
      expect(hook.standsOn).toBeUndefined();
      expect((hook.from[0] + hook.to[0]) / 2).toBeCloseTo(5 / 6, 2);
      expect(Math.max(hook.from[1], hook.to[1])).toBeLessThan(mm(2));
    }
  });
});

describe('a Fold state as the kernel’s paper scene', () => {
  it('turns over as the kernel’s back pass: mirrored, every stack from the other end, every face’s other side up', () => {
    const front = foldScenePattern(diagonalHalfScene(), 'front');
    const back = foldScenePattern(diagonalHalfScene(), 'back');
    expect(back.subfaces[0]!.faces_top_to_bottom).toEqual(
      [...front.subfaces[0]!.faces_top_to_bottom].reverse()
    );
    expect(back.faces.map((face) => face.front_up)).toEqual(
      front.faces.map((face) => !face.front_up)
    );
    expect(back.faces[0]!.outline.map((point) => point.x)).toEqual(
      front.faces[0]!.outline.map((point) => -point.x)
    );
    // The paper is the paper, whichever side shows.
    expect(back.sheet_points).toEqual(front.sheet_points);
    expect(front.sheet).toBe(PATTERN_PER_SHEET_UNIT);
    // y down, as Edit's model is.
    expect(front.sheet_points[3]).toEqual({ x: 0, y: -PATTERN_PER_SHEET_UNIT });
  });
});
