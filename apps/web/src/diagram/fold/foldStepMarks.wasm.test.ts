import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  creasePatternPaperScene,
  FOLD_PANE_DISPLAY_DEFAULT,
} from '../../fold/canvas/foldPaneScenes';
import type {
  FoldOp,
  FoldPointRef,
  FoldRef,
  FoldSeed,
} from '../../fold/document/foldSequenceDocument';
import { isLockedStep, SQUARE_PAPER } from '../../fold/document/foldSequenceDocument';
import { readFoldSequences } from '../../fold/document/foldSequenceFile';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../../fold/engine/foldEngineCompoundCalls';
import { createFoldEngineIoCalls } from '../../fold/engine/foldEngineIoCalls';
import type { FoldActionGeometry, FoldScene } from '../../fold/engine/foldEngineWire';
import { withFlatScenes } from '../../fold/engine/foldFlatScenes.fixtures';
import { foldStepCreaseDiagram } from '../../fold/io/foldStepPages';
import { prepareRepeat, type RepeatSourceStep } from '../../fold/repeat/repeatPreparation';
import { collapseCreases } from '../../fold/sequence/foldCreaseCoverage';
import { foldStateFrame, ringContains, sheetToScene } from '../../fold/sequence/foldStateFrame';
import { foldSentenceStepOf } from '../../fold/sequence/foldSentenceStep';
import i18n from '../../i18n';
import type { Point } from '../../lib/geometry';
import { arrowApex, withStandingEnds, type PicturePoint } from '../annotate/annotationModel';
import { drawnArrowPolyline } from '../annotate/annotationHit';
import { INK_UNITS, mmInPictureUnits } from '../annotate/canvasInk';
import { CANVAS_SIZES, underPaper } from '../annotate/markUnder';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import { FOLD_PULL_RENDER } from './foldPull';
import { diagramFoldConstruction } from './foldCreaseConstruction';
import { diagramCreaseWords, foldDiagramSentence } from './foldDiagramSentence';
import {
  foldStepAction,
  foldStepMarkAction,
  stepFoldedCreases,
  type FoldStepAction,
} from './foldStepMarkPlan';
import { foldStepPicture, pictureLayers, type FoldStepPicture } from './foldStepPicture';

/**
 * A Fold step's marks in the Diagram drawn from the real engine's picture of
 * it and the real states either side: a rabbit ear's every crease and the
 * flap swung over, a petal fold's every crease, the circles and arrows the axioms place and a fold set by hand
 * brings together, a Repeat's
 * every crease as its crease pattern's instruction, and a collapse's every mountain and valley. Skipped when the bridge
 * has not been built.
 */
const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
const FIXTURES = resolve(process.cwd(), '../../tests/fixtures/fold-examples');
const available = existsSync(WASM);

async function engine() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const raw = new wasm.FoldEngine();
  return withFlatScenes({
    ...createFoldEngineCalls(raw),
    ...createFoldEngineCompoundCalls(raw),
    ...createFoldEngineIoCalls(raw),
  });
}
type Engine = Awaited<ReturnType<typeof engine>>;

function landed<T extends { status: string }>(outcome: T): Extract<T, { status: 'ok' }> {
  if (outcome.status !== 'ok') throw new Error(JSON.stringify(outcome));
  return outcome as Extract<T, { status: 'ok' }>;
}

/** One step of `state`, with its picture and the states either side: an axiom's line at the root nearest `near` (a line's normal). */
function stepOf(calls: Engine, state: number, op: FoldOp, near?: readonly [number, number]) {
  let choices;
  if ('line' in op && op.line.via === 'axiom') {
    const { candidates } = landed(calls.axiomCandidates(state, op.line));
    const score = (n: readonly [number, number]) =>
      near ? Math.abs(n[0] * near[0] + n[1] * near[1]) : 0;
    choices = { root: [...candidates].sort((a, b) => score(b.line.n) - score(a.line.n))[0]!.line };
  }
  const child = landed(calls.step(state, op, choices));
  const action = landed(calls.stepAction(child.state)).action as FoldActionGeometry;
  const parent = calls.scene(state);
  return {
    state: child.state,
    parent,
    child: calls.scene(child.state),
    action,
    summary: child.summary,
  };
}

/**
 * Every step of an example project replayed from its parent with its stored
 * choices: its op, the engine's picture of it, and the states either side.
 */
function exampleSteps(calls: Engine, name: string) {
  const project = parseNativeProjectFile(readFileSync(resolve(FIXTURES, name), 'utf8'));
  const [held] = readFoldSequences(project.workspace.foldSequences);
  const sheet = landed(calls.sheet(held!.document.paper)).state;
  const states = new Map<string, number>();
  return held!.document.steps.map((node) => {
    if (isLockedStep(node)) throw new Error(`${name}: ${node.id} is locked`);
    const before = node.parent ? states.get(node.parent)! : sheet;
    const parent = calls.scene(before);
    const child = landed(calls.step(before, node.op, node.choices));
    states.set(node.id, child.state);
    const acted = calls.stepAction(child.state);
    const action = acted.status === 'ok' ? (acted.action as FoldActionGeometry | null) : null;
    return {
      op: node.op,
      parent,
      child: calls.scene(child.state),
      action: action!,
      summary: child.summary,
    };
  });
}

const pt = (x: number, y: number): FoldPointRef => ({ kind: 'point', at: [x, y] });
const edge = (a: [number, number], b: [number, number]): FoldRef => ({ kind: 'edge', a, b });
const all = { scope: 'all' } as const;
const at = (scene: FoldScene, x: number, y: number): Point => {
  const point = sheetToScene(foldStateFrame(scene), [x, y])!;
  return { x: point[0], y: point[1] };
};
const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** The point a share of the way along a run of lines. */
function pointAlong(line: readonly PicturePoint[], share: number): PicturePoint {
  const runs = line.slice(1).map((b, i) => Math.hypot(b[0] - line[i]![0], b[1] - line[i]![1]));
  let left = share * runs.reduce((sum, run) => sum + run, 0);
  for (const [i, run] of runs.entries()) {
    if (left <= run && run > 0) {
      const [a, b] = [line[i]!, line[i + 1]!];
      return [a[0] + ((b[0] - a[0]) * left) / run, a[1] + ((b[1] - a[1]) * left) / run];
    }
    left -= run;
  }
  return line[line.length - 1]!;
}

/** Where a state's picture, from the front and unturned, draws a point of its scene. */
function onPictureOf({ subfaces }: FoldScene): (point: Point) => [number, number] {
  const corners = subfaces.flatMap(({ polygon }) => polygon);
  const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
  const [minX, maxY] = [Math.min(...xs), Math.max(...ys)];
  const longer = Math.max(Math.max(...xs) - minX, maxY - Math.min(...ys));
  return ({ x, y }) => [(x - minX) / longer, (maxY - y) / longer];
}

/** What of a mark is under the paper, as the canvas draws it on the picture it came with. */
const hiddenOn = ({ captured, marks }: FoldStepPicture, mark: KnownDiagramAnnotation) =>
  underPaper(mark, {
    layers: pictureLayers(captured, FOLD_PULL_RENDER)!,
    marks,
    ...CANVAS_SIZES,
  });

/** How far a point is from a ring's edge. */
function distanceToRing(
  [x, y]: PicturePoint,
  ring: readonly (readonly [number, number])[]
): number {
  return Math.min(
    ...ring.map(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length]!;
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.max(
        0,
        Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))
      );
      return Math.hypot(x - ax - dx * t, y - ay - dy * t);
    })
  );
}

/**
 * A placed action without what its fold arrows' looks are decided by (`foldArrowLooks.ts`): read off the
 * state the step folds from, which the engine's picture of the step never carries.
 */
const withoutArrowFacts = ({
  bareSheetFold: _bareSheet,
  freeEdges: _freeEdges,
  squash: _squash,
  tails: _tails,
  movingPaper: _movingPaper,
  pocket: _pocket,
  tuckFlap: _tuckFlap,
  ...action
}: FoldStepAction) => action;

describe.skipIf(!available)('a Fold step’s marks in the Diagram, from the real engine', () => {
  /** The fish base's two ears on its precreased square: the state before the first, and each ear's step. */
  async function fishEars() {
    const calls = await engine();
    const sequence = JSON.parse(
      readFileSync(resolve(FIXTURES, 'rabbit-ear-precreased.osf'), 'utf8')
    ).workspace.foldSequences[0];
    let state = landed(calls.sheet(sequence.paper)).state;
    for (const step of sequence.steps.slice(0, 5))
      state = landed(calls.step(state, step.op, step.choices)).state;
    const first = stepOf(calls, state, sequence.steps[5].op);
    const second = stepOf(calls, first.state, sequence.steps[6].op);
    return {
      first: { ...first, op: sequence.steps[5].op as FoldOp },
      second: { ...second, op: sequence.steps[6].op as FoldOp },
    };
  }

  /** Where a picture of the flat unit square, front up and unturned, draws a sheet point: y down. */
  const onSquare = (x: number, y: number): [number, number] => [x, 1 - y];
  const apart = (a: readonly [number, number], b: readonly [number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]);
  const closeTo = (a: Point, x: number, y: number) =>
    expect(Math.hypot(a.x - x, a.y - y)).toBeLessThan(1e-3);
  const pointOf = ({ x, y }: Point): [number, number] => [x, y];

  it('draws every crease of a rabbit ear — three valley folds to the corners, the mountain fold to the edge — and an arrow for each piece that turns', async () => {
    const { first: ear } = await fishEars();
    const { op } = ear;
    if (op.kind !== 'rabbit-ear') throw new Error('a rabbit ear');
    // The engine draws one crease of it.
    expect(ear.action.spans).toHaveLength(1);
    const placed = foldStepAction(ear.action, { op, parent: ear.parent, child: ear.child });
    const directions = placed.spans.map((span) => span.direction);
    expect(directions.filter((direction) => direction === 'valley')).toHaveLength(3);
    expect(directions.filter((direction) => direction === 'mountain')).toHaveLength(1);
    expect(placed.spans.every((span) => !span.hidden)).toBe(true);
    // Every one meets the others at the incenter; each valley runs on to a corner of the triangle.
    const corners = op.corners.map(([x, y]) => at(ear.parent, x, y));
    const ends = placed.spans.flatMap((span) => [span.from, span.to]);
    const centre = ends.find((end) => ends.filter((other) => near(other, end)).length === 4)!;
    expect(centre).toBeDefined();
    for (const span of placed.spans.filter((each) => each.direction === 'valley')) {
      const far = near(span.from, centre) ? span.to : span.from;
      expect(corners.some((corner) => near(corner, far))).toBe(true);
    }
    // Two arrows, one for each piece that turns on its own valley fold, take the place of the one arrow of the
    // ear's tip swung over, which diagrams do not draw: each from a point of a leg from the tip, (1, 0), to where
    // the fold lands it. Where the incircle touches the legs, 1 − 1/√2 from the tip, both land on one point:
    // where it touches the third side, the diagonal's middle.
    expect(placed.grip).toBeNull();
    const [toBottomLeft, toTopRight] = placed.earGrips!.tangent;
    closeTo(toBottomLeft.at, Math.SQRT1_2, 0);
    closeTo(toTopRight.at, 1, 1 - Math.SQRT1_2);
    closeTo(toBottomLeft.image, 0.5, 0.5);
    closeTo(toTopRight.image, 0.5, 0.5);
    // From the legs' middles, each lands as far along the diagonal from the leg's far corner.
    const [middleBottom, middleRight] = placed.earGrips!.middle;
    closeTo(middleBottom.at, 0.5, 0);
    closeTo(middleBottom.image, 0.5 * Math.SQRT1_2, 0.5 * Math.SQRT1_2);
    closeTo(middleRight.at, 1, 0.5);
    closeTo(middleRight.image, 1 - 0.5 * Math.SQRT1_2, 1 - 0.5 * Math.SQRT1_2);
    const marks = foldStepPicture(
      {
        shown: ear.parent,
        own: { scene: ear.child, step: ear.summary.step, sheet: ear.summary.sheet },
        moment: 'before',
        action: placed,
      },
      FOLD_PULL_RENDER
    ).marks;
    // Valleys and the mountain, as Lang draws a rabbit ear.
    expect(marks.map((mark) => mark.kind).sort()).toEqual([
      'mountain-line',
      'valley-arrow',
      'valley-arrow',
      'valley-line',
      'valley-line',
      'valley-line',
    ]);
    // The step's one ear: from where the incircle touches the legs, plain arcs — a tail on an edge never loops —
    // each tail set in 3 mm square from its leg, mirrored across the ear's ridge, each head stopped short of the
    // point both land on, where the ear's creases meet, and kept 1.5 mm clear of those creases: the two moved as
    // mirror images, as far from that point each. The tail set in from the leg the ear's mountain fold meets lies on
    // that fold's line, and is moved 1.5 mm off it, sideways toward the side its arc bows to (rule 1, round 6b: no
    // tail is drawn on a crease); the other lies on no line and stays.
    const arrows = marks.filter((mark) => mark.kind === 'valley-arrow');
    expect(arrows.map((arrow) => arrow.from)).toHaveLength(2);
    const setIn = mmInPictureUnits(3);
    for (const [arrow, [x, y]] of [
      [arrows[0]!, [Math.SQRT1_2, setIn]],
      [arrows[1]!, [1 - setIn, 1 - Math.SQRT1_2 + mmInPictureUnits(1.5)]],
    ] as const) {
      expect(apart(arrow.from, onSquare(x, y))).toBeLessThan(1e-3);
      expect(apart(arrow.to, onSquare(0.5, 0.5))).toBeGreaterThan(mmInPictureUnits(1.5));
      expect(apart(arrow.to, onSquare(0.5, 0.5))).toBeLessThan(mmInPictureUnits(2.5));
      expect(arrow.hook).toBeUndefined();
    }
    expect(apart(arrows[0]!.to, onSquare(0.5, 0.5))).toBeCloseTo(
      apart(arrows[1]!.to, onSquare(0.5, 0.5)),
      6
    );
    expect(Math.sign(arrows[0]!.bend!)).toBe(-Math.sign(arrows[1]!.bend!));
  });

  it('draws two rabbit ears in one step from their legs’ middles, the heads that meet stopped short', async () => {
    const { first, second } = await fishEars();
    // The second ear is drawn in the frame the first's state is: the two states are not turned from each other.
    expect(second.parent.view_transform).toEqual(first.parent.view_transform);
    const place = (ear: typeof first) =>
      foldStepAction(ear.action, { op: ear.op, parent: ear.parent, child: ear.child });
    const marks = foldStepPicture(
      {
        shown: first.parent,
        own: { scene: second.child, step: second.summary.step, sheet: second.summary.sheet },
        moment: 'before',
        action: place(first),
        merged: [place(second)],
      },
      FOLD_PULL_RENDER
    ).marks;
    const arrows = marks.filter((mark) => mark.kind === 'valley-arrow');
    expect(arrows).toHaveLength(4);
    // Each from the middle of a leg, set in 3 mm square from it: the first ear's legs along the bottom and right
    // edges, the second's along the left and top.
    const setIn = mmInPictureUnits(3);
    const tails = [
      [0.5, setIn],
      [1 - setIn, 0.5],
      [setIn, 0.5],
      [0.5, 1 - setIn],
    ] as const;
    for (const [k, [x, y]] of tails.entries()) {
      expect(apart(arrows[k]!.from, onSquare(x, y))).toBeLessThan(1e-3);
    }
    // Their heads meet in pairs on the diagonal, where each ear's creases meet: each stopped short, and kept 1.5 mm
    // clear of those creases.
    const low = onSquare(0.5 * Math.SQRT1_2, 0.5 * Math.SQRT1_2);
    const high = onSquare(1 - 0.5 * Math.SQRT1_2, 1 - 0.5 * Math.SQRT1_2);
    for (const [k, meets] of [low, high, low, high].entries()) {
      expect(apart(arrows[k]!.to, meets)).toBeGreaterThan(mmInPictureUnits(1.5));
      expect(apart(arrows[k]!.to, meets)).toBeLessThan(mmInPictureUnits(2.5));
    }
    // Each ear, once folded, is laid over where one of its legs lands, but it is paper the same fold moves: no
    // arrow is drawn going behind it.
    for (const ear of [first, second]) {
      for (const grip of [...place(ear).earGrips!.middle, ...place(ear).earGrips!.tangent]) {
        expect(grip.hidden_image).toBe(0);
      }
    }
    expect(arrows.every((arrow) => arrow.under === undefined)).toBe(true);
    // Mirrored across the diagonal, ear to ear, and across the other diagonal within each ear.
    const side = arrows.map((arrow) => Math.sign(arrow.bend!));
    expect(side[0]).toBe(-side[2]!);
    expect(side[1]).toBe(-side[3]!);
    expect(side[0]).toBe(-side[1]!);
  });

  it('draws every crease of a petal fold — the hinge and the two kite creases its sides fold in along — and keeps the engine’s arrow', async () => {
    const calls = await engine();
    const petal = exampleSteps(calls, 'petal-fold.osf').find((step) => step.op.kind === 'petal')!;
    const { op } = petal;
    // The engine draws the hinge alone.
    expect(petal.action.spans).toHaveLength(1);
    const placed = foldStepAction(petal.action, { op, parent: petal.parent, child: petal.child });
    expect(placed.grip).toEqual(petal.action.grip);
    // The hinge a valley, as the petal lifts toward the viewer; the kite creases mountains, its sides folding in behind it.
    expect(placed.spans.map((span) => span.direction).sort()).toEqual([
      'mountain',
      'mountain',
      'valley',
    ]);
    expect(placed.spans.every((span) => !span.hidden)).toBe(true);
    const [hinge] = placed.spans.filter((span) => span.direction === 'valley');
    const kites = placed.spans.filter((span) => span.direction === 'mountain');
    // The triangle the petal lifts from: each kite crease runs from an end of the hinge to the corner the two share.
    for (const kite of kites)
      expect(
        [hinge!.from, hinge!.to].some((end) => near(end, kite.from) || near(end, kite.to))
      ).toBe(true);
    expect(
      [kites[0]!.from, kites[0]!.to].some(
        (end) => near(end, kites[1]!.from) || near(end, kites[1]!.to)
      )
    ).toBe(true);
    const marks = foldStepPicture(
      {
        shown: petal.parent,
        own: { scene: petal.child, step: petal.summary.step, sheet: petal.summary.sheet },
        moment: 'before',
        action: placed,
      },
      FOLD_PULL_RENDER
    ).marks;
    expect(marks.map((mark) => mark.kind).sort()).toEqual([
      'mountain-line',
      'mountain-line',
      'valley-arrow',
      'valley-line',
    ]);
  });

  it('draws every crease of a squash — the top layer’s, the one under it hidden there, and a hinge it folds — and keeps the engine’s arrow and push', async () => {
    const calls = await engine();
    const squashes = [
      ...exampleSteps(calls, 'petal-fold.osf'),
      ...exampleSteps(calls, 'swivel-on-edge.osf'),
    ].filter((step) => step.op.kind === 'squash');
    expect(squashes).toHaveLength(3);
    const letters: string[][] = [];
    for (const squash of squashes) {
      // The engine draws one line: where the flap's layers crease.
      expect(squash.action.spans).toHaveLength(1);
      const placed = foldStepAction(squash.action, {
        op: squash.op,
        parent: squash.parent,
        child: squash.child,
      });
      expect(placed.grip).toEqual(squash.action.grip);
      // The engine pushes it, and the push stays, drawn as the Fold pane draws one: only a sink's is the Solid Arrow.
      expect(squash.action.push).toBeDefined();
      expect(placed.push).toEqual(squash.action.push);
      expect(Object.hasOwn(placed, 'solidPush')).toBe(false);
      expect(placed.spans.every((span) => !span.hidden)).toBe(true);
      // That line is the top layer's crease, its front outside the fold: a mountain as the viewer sees it. The
      // lower layer's, a valley, lies under it there, so it is not drawn.
      const [engineLine] = squash.action.spans;
      const line = placed.spans.find((span) =>
        [span.from, span.to].every(
          (end) => near(end, engineLine!.from) || near(end, engineLine!.to)
        )
      );
      expect(line?.direction).toBe('mountain');
      letters.push(placed.spans.map((span) => span.direction!).sort());
    }
    // A hinge an earlier squash left flat is folded again: a valley.
    expect(letters).toEqual([['mountain'], ['mountain', 'valley'], ['mountain', 'valley']]);
  });

  it('runs a valley fold’s arrow from the corner of the paper that travels farthest, and keeps the engine’s where a whole edge does', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const drawn = (through: [[number, number], [number, number]], moving: [number, number]) => {
      const op: FoldOp = { kind: 'valley', line: { via: 'free', through }, moving, seed: all };
      const step = stepOf(calls, sheet, op);
      const action = foldStepAction(step.action, { op, parent: step.parent, child: step.child });
      const { marks } = foldStepPicture(
        {
          shown: step.parent,
          own: { scene: step.child, step: step.summary.step, sheet: step.summary.sheet },
          moment: 'before',
          action,
        },
        FOLD_PULL_RENDER
      );
      const arrows = marks.filter((mark) => mark.kind === 'valley-arrow');
      expect(arrows).toHaveLength(1);
      return { engine: step.action.grip!, action, arrow: arrows[0]! };
    };
    // The top-right corner to the middle: from the corner, which the engine's grip is short of, hooked round it.
    const corner = drawn(
      [
        [0.5, 1],
        [1, 0.5],
      ],
      [0.9, 0.9]
    );
    expect(length(corner.engine.at, { x: 1, y: 1 })).toBeGreaterThan(0.05);
    expect(corner.action.grip).toEqual(corner.engine);
    expect(corner.arrow.hook).toBe(true);
    expect(apart(corner.arrow.from, onSquare(1, 1))).toBeLessThan(1e-6);
    expect(apart(corner.arrow.to, onSquare(0.5, 0.5))).toBeLessThan(1e-6);
    // In half, edge to edge: across the middle of the edge that travels farthest, as far out as the engine's grip
    // — its grip, inside the half that moves — and a plain arc.
    const half = drawn(
      [
        [0.5, 0],
        [0.5, 1],
      ],
      [0.9, 0.5]
    );
    const across = half.action.tails!.grip!.front!.corner!;
    expect(across.along).toBe(true);
    expect(length(across.grip.at, half.engine.at)).toBeLessThan(1e-5);
    expect(half.arrow.hook).toBeUndefined();
    expect(apart(half.arrow.from, onSquare(half.engine.at.x, half.engine.at.y))).toBeLessThan(1e-6);
    // Along its diagonal: from the corner to the corner it lands on, a plain arc, its ends set in 3 mm so both can
    // be seen — its tail along the middle of the corner, its head short of the corner it lands on.
    const diagonal = drawn(
      [
        [0, 0],
        [1, 1],
      ],
      [0.2, 0.8]
    );
    expect(diagonal.action.bareSheetFold).toBe(true);
    expect(diagonal.arrow.hook).toBeUndefined();
    const setIn = mmInPictureUnits(3) * Math.SQRT1_2;
    expect(apart(diagonal.arrow.from, onSquare(setIn, 1 - setIn))).toBeLessThan(1e-6);
    expect(apart(diagonal.arrow.to, onSquare(1 - setIn, setIn))).toBeLessThan(1e-6);
  });

  it('runs a squash’s arrow, a plain arc, from the corner its paper travels farthest to where it lands', async () => {
    const calls = await engine();
    const squashes = [
      ...exampleSteps(calls, 'petal-fold.osf'),
      ...exampleSteps(calls, 'swivel-on-edge.osf'),
    ].filter((step) => step.op.kind === 'squash');
    expect(squashes).toHaveLength(3);
    for (const squash of squashes) {
      const placed = foldStepAction(squash.action, {
        op: squash.op,
        parent: squash.parent,
        child: squash.child,
      });
      expect(placed.squash).toBe(true);
      const { grip } = placed.tails!.grip!.front!.corner!;
      const engineGrip = squash.action.grip!;
      // The longest way its paper travels, longer than the engine's grip's.
      expect(length(grip.at, grip.image)).toBeGreaterThan(length(engineGrip.at, engineGrip.image));
      const arrowOf = (action: FoldStepAction) => {
        const { marks } = foldStepPicture(
          {
            shown: squash.parent,
            own: { scene: squash.child, step: squash.summary.step, sheet: squash.summary.sheet },
            moment: 'before',
            action,
          },
          FOLD_PULL_RENDER
        );
        // Its fold arrow; the push beside it is the engine's, and stays.
        const arrows = marks.filter(
          (mark) => mark.kind === 'valley-arrow' || mark.kind === 'mountain-arrow'
        );
        expect(arrows).toHaveLength(1);
        return arrows[0]!;
      };
      const arrow = arrowOf(placed);
      expect(arrow.hook).toBeUndefined();
      // Drawn from the corner's grip, not the engine's: the two arrows' lengths in the one picture as the grips',
      // but for their ends set in from the corners and edges they lie on, 3 mm at most each, and a head moved off
      // the edges and creases it would land on, 2.5 mm at most as a 30 mm page prints it — 4.17 mm at the frame
      // (rule 11). Judged on the arc as drawn, its tail taken on in first (round 6b), the first squash's head stops a
      // 0.25 mm step farther back than judged from its tail as set in, past the 4 mm this allowed before.
      const { tails: _tails, ...fromEngine } = placed;
      const engineArrow = arrowOf(fromEngine);
      expect(engineArrow.hook).toBeUndefined();
      const setIn = mmInPictureUnits(3);
      const headMove = mmInPictureUnits(2.5 / 0.6);
      const [drawn, engineDrawn] = [
        apart(arrow.from, arrow.to),
        apart(engineArrow.from, engineArrow.to),
      ];
      const ratio = length(grip.at, grip.image) / length(engineGrip.at, engineGrip.image);
      expect(drawn).toBeGreaterThan(engineDrawn);
      expect(drawn).toBeLessThanOrEqual(ratio * (engineDrawn + setIn + headMove) + 1e-9);
      expect(drawn).toBeGreaterThanOrEqual(ratio * engineDrawn - 2 * setIn - headMove - 1e-9);
    }
  });

  it('draws every crease of a swivel by its edge: the four meeting at its vertex, its ridge the other way', async () => {
    const calls = await engine();
    const swivels = exampleSteps(calls, 'swivel-fold.osf').filter(
      (step) => step.op.kind === 'swivel'
    );
    // Two branches: the ridge square to the edge, and toward its end.
    const ridges: Point[] = [];
    for (const swivel of swivels) {
      expect(swivel.action.spans).toHaveLength(1);
      const placed = foldStepAction(swivel.action, {
        op: swivel.op,
        parent: swivel.parent,
        child: swivel.child,
      });
      expect(placed.grip).toEqual(swivel.action.grip);
      expect(placed.spans).toHaveLength(4);
      expect(placed.spans.map((span) => span.direction).sort()).toEqual([
        'mountain',
        'valley',
        'valley',
        'valley',
      ]);
      const vertex = placed.spans[0]!.from;
      expect(placed.spans.every((span) => near(span.from, vertex) || near(span.to, vertex))).toBe(
        true
      );
      const ridge = placed.spans.find((span) => span.direction === 'mountain')!;
      ridges.push(near(ridge.from, vertex) ? ridge.to : ridge.from);
    }
    expect(ridges).toHaveLength(2);
    expect(near(ridges[0]!, ridges[1]!)).toBe(false);
  });

  it('draws a swivel on a folded edge by its valley and mountain, and the crease of the layer behind only past the one in front', async () => {
    const calls = await engine();
    // Where its creases meet on the kite's folded edge, the flap's corner and the model's tip.
    const V = { x: -0.1464466094067262, y: 0.3535533905932738 };
    const CORNER = { x: 0.2071067811865476, y: 0.2071067811865476 };
    const TIP = { x: 0, y: 0 };
    const along = (span: { from: Point; to: Point }, a: Point, b: Point) =>
      [span.from, span.to].every(
        (end) => Math.abs((end.x - a.x) * (b.y - a.y) - (end.y - a.y) * (b.x - a.x)) < 1e-9
      );
    const drawn = (name: string) => {
      const swivel = exampleSteps(calls, name).find((step) => step.op.kind === 'swivel')!;
      const placed = foldStepAction(swivel.action, {
        op: swivel.op,
        parent: swivel.parent,
        child: swivel.child,
      });
      expect(placed.grip).toEqual(swivel.action.grip);
      expect(placed.spans.every((span) => !span.hidden)).toBe(true);
      return placed.spans;
    };
    // Open: the valley to the flap's corner and the mountain toward the tip, on the layer in front; past where
    // that layer ends, the valley of the layer behind runs on to the tip. Under the mountain it is not drawn.
    const open = drawn('swivel-on-edge.osf');
    expect(open.map((span) => span.direction).sort()).toEqual(['mountain', 'valley', 'valley']);
    const corner = open.find((span) => along(span, V, CORNER))!;
    expect(corner.direction).toBe('valley');
    const toTip = open.filter((span) => along(span, V, TIP));
    const mountain = toTip.find((span) => span.direction === 'mountain')!;
    const behind = toTip.find((span) => span.direction === 'valley')!;
    const end = near(mountain.from, V) ? mountain.to : mountain.from;
    expect([behind.from, behind.to].some((point) => near(point, end))).toBe(true);
    expect([behind.from, behind.to].some((point) => near(point, TIP))).toBe(true);
    // Inside: the valley through the tip, both layers' as one line, and the mountain to the corner.
    const inside = drawn('swivel-inside.osf');
    expect(inside).toHaveLength(2);
    expect(inside.find((span) => along(span, V, TIP))?.direction).toBe('valley');
    expect(inside.find((span) => along(span, V, CORNER))?.direction).toBe('mountain');
  });

  it('draws both lines of a crimp, its mountain and its valley, and not the folded edge it turns over between them', async () => {
    const calls = await engine();
    const crimps = exampleSteps(calls, 'crimp.osf').filter((step) => step.op.kind === 'crimp');
    expect(crimps.map((step) => step.op.kind === 'crimp' && step.op.crimp)).toEqual([
      'inside',
      'outside',
    ]);
    const same = (a: { from: Point; to: Point }, b: { from: Point; to: Point }) =>
      (near(a.from, b.from) && near(a.to, b.to)) || (near(a.from, b.to) && near(a.to, b.from));
    for (const crimp of crimps) {
      // The engine's picture names the first of its two lines alone.
      expect(crimp.action.spans).toHaveLength(1);
      const first = crimp.action.spans[0]!;
      const placed = foldStepAction(crimp.action, {
        op: crimp.op,
        parent: crimp.parent,
        child: crimp.child,
      });
      // Both lines, one each way, the engine's among them as the engine folds it; its arrow kept.
      expect(placed.spans).toHaveLength(2);
      expect(placed.spans.map((span) => span.direction).sort()).toEqual(['mountain', 'valley']);
      const kept = placed.spans.find((span) => same(span, first))!;
      expect(kept.direction).toBe(crimp.action.direction);
      expect(placed.pleat).toEqual(crimp.action.pleat);
      expect(placed.pleat).toBeTruthy();
      // The crimp folds a third crease the viewer sees: the spine between the two, turned the other way. It
      // joins their ends along the paper's folded edge, and is the one left out.
      const folded = stepFoldedCreases(crimp.parent, crimp.child);
      expect(folded).toHaveLength(3);
      const spine = folded.filter((span) => !placed.spans.some((line) => same(line, span)));
      expect(spine).toHaveLength(1);
      const ends = placed.spans.flatMap((line) => [line.from, line.to]);
      for (const end of [spine[0]!.from, spine[0]!.to])
        expect(ends.some((point) => near(point, end))).toBe(true);
      expect(stepFoldedCreases(crimp.parent, crimp.child, 'left-out')).toEqual(placed.spans);
      // As marks: a mountain line, a valley line and the pleat arrow, and nothing else.
      const marks = foldStepPicture(
        {
          shown: crimp.parent,
          own: { scene: crimp.child, step: crimp.summary.step, sheet: crimp.summary.sheet },
          moment: 'before',
          action: placed,
        },
        FOLD_PULL_RENDER
      ).marks;
      expect(marks.map((mark) => mark.kind).sort()).toEqual([
        'mountain-line',
        'pleat-arrow',
        'valley-line',
      ]);
    }
  });

  it('draws a pinch as its crease and the rest of its line across the paper dotted, the two apart', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // The square folded in half along its diagonal: the bottom-right triangle, two layers.
    const half = stepOf(calls, sheet, {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0, 0],
          [1, 1],
        ],
      },
      moving: [0.1, 0.9],
      seed: all,
    });
    // Pinched where the other diagonal crosses the triangle's middle, both layers.
    const op: FoldOp = {
      kind: 'precrease',
      direction: 'valley',
      line: {
        via: 'free',
        through: [
          [1, 0],
          [0.5, 0.5],
        ],
      },
      moving: [0.9, 0.6],
      seed: all,
      extent: { kind: 'pinch', at: pt(0.75, 0.25), length: 0.1 },
    };
    const pinch = stepOf(calls, half.state, op);
    const placed = foldStepAction(pinch.action, { op, parent: pinch.parent, child: pinch.child });
    // The pinch as the engine draws it: its line is the mark.
    expect(placed.spans).toEqual(pinch.action.spans);
    const [a, b] = pinch.action.line!;
    expect(length(a, b)).toBeCloseTo(0.1, 6);
    // The rest, either side of it, across the triangle: from its edge to the diagonal, √½ in all.
    const rest = placed.uncreased!;
    expect(rest).toHaveLength(2);
    const u = { x: (b.x - a.x) / length(a, b), y: (b.y - a.y) / length(a, b) };
    const t = (p: Point) => (p.x - a.x) * u.x + (p.y - a.y) * u.y;
    for (const stretch of rest) {
      // On the pinch's line, and clear of it.
      for (const end of [stretch.from, stretch.to])
        expect(Math.abs((end.x - a.x) * u.y - (end.y - a.y) * u.x)).toBeLessThan(1e-9);
      const [lo, hi] = [t(stretch.from), t(stretch.to)].sort((x, y) => x - y) as [number, number];
      expect(hi <= 1e-9 || lo >= length(a, b) - 1e-9).toBe(true);
    }
    const total =
      rest.reduce((sum, stretch) => sum + length(stretch.from, stretch.to), 0) + length(a, b);
    expect(total).toBeCloseTo(Math.SQRT1_2, 6);
    const marks = foldStepPicture(
      {
        shown: pinch.parent,
        own: { scene: pinch.child, step: pinch.summary.step, sheet: pinch.summary.sheet },
        moment: 'before',
        action: placed,
      },
      FOLD_PULL_RENDER
    ).marks;
    expect(marks.map((mark) => mark.kind).sort()).toEqual([
      'fold-unfold-arrow',
      'uncreased-line',
      'uncreased-line',
      'valley-line',
    ]);
  });

  it('draws no crease the viewer cannot see, in any step of the examples', async () => {
    const calls = await engine();
    let lines = 0;
    for (const name of [
      'petal-fold.osf',
      'swivel-fold.osf',
      'swivel-on-edge.osf',
      'swivel-inside.osf',
      'crimp.osf',
    ]) {
      for (const step of exampleSteps(calls, name)) {
        const placed =
          step.action &&
          foldStepAction(step.action, { op: step.op, parent: step.parent, child: step.child });
        expect(placed?.spans.some((span) => span.hidden) ?? false).toBe(false);
        const marks = foldStepPicture(
          {
            shown: step.parent,
            own: { scene: step.child, step: step.summary.step, sheet: step.summary.sheet },
            moment: 'before',
            action: placed,
          },
          FOLD_PULL_RENDER
        ).marks;
        expect(
          marks.some((mark) => mark.kind === 'hidden-line'),
          `${name} step ${step.summary.step}`
        ).toBe(false);
        lines += marks.filter(
          (mark) => mark.kind === 'valley-line' || mark.kind === 'mountain-line'
        ).length;
      }
    }
    expect(lines).toBeGreaterThan(20);
  });

  it('circles a segment through two points at its ends and draws no arrow; a point onto a point circled and joined', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const segment: FoldOp = {
      kind: 'precrease',
      direction: 'valley',
      line: { via: 'axiom', axiom: 1, inputs: [pt(1, 1), pt(0.5, 0)] },
      moving: [0.9, 0.2],
      seed: all,
      extent: { kind: 'segment', from: pt(1, 1), to: pt(0.5, 0) },
    };
    const one = stepOf(calls, sheet, segment);
    const drawn = foldStepAction(one.action, { op: segment, parent: one.parent, child: one.child });
    expect(drawn.grip).toBeNull();
    expect(drawn.rings).toHaveLength(2);
    expect(drawn.rings!.some((ring) => near(ring.at, at(one.parent, 1, 1)))).toBe(true);
    expect(drawn.rings!.some((ring) => near(ring.at, at(one.parent, 0.5, 0)))).toBe(true);
    const marks = foldStepPicture(
      {
        shown: one.parent,
        own: { scene: one.child, step: 1, sheet: one.summary.sheet },
        moment: 'before',
        action: drawn,
      },
      FOLD_PULL_RENDER
    ).marks;
    expect(marks.map((mark) => mark.kind)).toEqual(['valley-line', 'circle', 'circle']);

    // The bottom-left corner onto the middle: both circled, the arrow from one to the other.
    const corner: FoldOp = {
      kind: 'valley',
      line: { via: 'axiom', axiom: 2, inputs: [pt(0, 0), pt(0.5, 0.5)] },
      seed: all,
    };
    const two = stepOf(calls, sheet, corner);
    const placed = foldStepAction(two.action, { op: corner, parent: two.parent, child: two.child });
    expect(near(placed.grip!.at, at(two.parent, 0, 0))).toBe(true);
    expect(near(placed.grip!.image, at(two.parent, 0.5, 0.5))).toBe(true);
    expect(placed.rings!.map((ring) => ring.at)).toEqual([placed.grip!.at, placed.grip!.image]);
    // The corner lands on top: nothing over it there.
    expect(placed.grip!.hidden_image).toBe(0);
  });

  /** The marks a step's picture draws on the state before it. */
  const pictureOf = (
    step: Pick<ReturnType<typeof stepOf>, 'parent' | 'child' | 'summary'>,
    action: FoldStepAction
  ) =>
    foldStepPicture(
      {
        shown: step.parent,
        own: { scene: step.child, step: step.summary.step, sheet: step.summary.sheet },
        moment: 'before',
        action,
      },
      FOLD_PULL_RENDER
    );
  const marksOf = (...args: Parameters<typeof pictureOf>) => pictureOf(...args).marks;

  it('circles both pairs a symmetric point-onto-point fold brings together, a valley arrow for each and one mountain loop; a fold in half and a precrease keep one', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // The bottom-left corner onto the middle of the left edge: the strip below y = 1/4 folded up, which brings the
    // bottom-right corner onto the middle of the right edge too.
    const line = { via: 'axiom', axiom: 2, inputs: [pt(0, 0), pt(0, 0.5)] } as const;
    for (const kind of ['valley', 'mountain'] as const) {
      const op: FoldOp = { kind, line, seed: all };
      const step = stepOf(calls, sheet, op);
      const placed = foldStepAction(step.action, { op, parent: step.parent, child: step.child });
      expect(near(placed.grip!.at, at(step.parent, 0, 0)), kind).toBe(true);
      expect(near(placed.grip!.image, at(step.parent, 0, 0.5)), kind).toBe(true);
      expect(near(placed.secondGrip!.at, at(step.parent, 1, 0)), kind).toBe(true);
      expect(near(placed.secondGrip!.image, at(step.parent, 1, 0.5)), kind).toBe(true);
      expect(placed.rings!.map((ring) => ring.at)).toEqual([
        placed.grip!.at,
        placed.grip!.image,
        placed.secondGrip!.at,
        placed.secondGrip!.image,
      ]);
      const marks = marksOf(step, placed);
      const arrows = marks.filter((mark) => mark.kind.endsWith('-arrow'));
      const circles = marks.filter((mark) => mark.kind === 'circle').map((mark) => mark.from);
      if (kind === 'mountain') {
        // All of it goes behind: the strip's one loop over the middle of its edge, its tip out of sight, however many
        // pairs of points it brings together.
        expect(circles).toHaveLength(4);
        expect(arrows).toHaveLength(1);
        expect(arrows[0]).toMatchObject({
          kind: 'mountain-arrow',
          hook: true,
          under: { to: 1, hidden: true },
        });
        const [left, right] = [circles[0]![0], circles[2]![0]];
        expect((arrows[0]!.from[0] + arrows[0]!.to[0]) / 2).toBeCloseTo((left + right) / 2, 9);
        continue;
      }
      expect(arrows.map((arrow) => arrow.kind)).toEqual(['valley-arrow', 'valley-arrow']);
      expect(circles).toEqual(arrows.flatMap((arrow) => [arrow.from, arrow.to]));
      // From a circled point a fold arrow is a plain arc. The two are a mirrored pair, laid on mirrored sides, and
      // each bows over the paper (`foldArrowLooks.ts`, rules 2 and 3).
      expect(arrows.every((arrow) => arrow.hook === undefined)).toBe(true);
      expect(arrows[0]!.bend).toBeCloseTo(-arrows[1]!.bend!, 12);
      const [left, right] = arrows.map((arrow) => arrowApex(arrow.from, arrow.to, arrow.bend!));
      expect(left![0] + right![0]).toBeCloseTo(arrows[0]!.from[0] + arrows[1]!.from[0], 9);
      expect(left![0]).toBeGreaterThan(arrows[0]!.from[0]);
      expect(right![0]).toBeLessThan(arrows[1]!.from[0]);
    }
    const scored: FoldOp = { kind: 'precrease', direction: 'valley', line, seed: all };
    const once = stepOf(calls, sheet, scored);
    const kept = foldStepAction(once.action, {
      op: scored,
      parent: once.parent,
      child: once.child,
    });
    expect(kept.secondGrip ?? null).toBeNull();
    expect(kept.rings).toHaveLength(2);
    expect(
      marksOf(once, kept)
        .filter((mark) => mark.kind.endsWith('-arrow'))
        .map((mark) => mark.kind)
    ).toEqual(['fold-unfold-arrow']);

    // The sheet folded in half by its corners, the bottom-left onto the top-left: one pair, as designers draw it.
    const halfLine = { via: 'axiom', axiom: 2, inputs: [pt(0, 0), pt(0, 1)] } as const;
    const halved: FoldOp = { kind: 'valley', line: halfLine, seed: all };
    const half = stepOf(calls, sheet, halved);
    const one = foldStepAction(half.action, { op: halved, parent: half.parent, child: half.child });
    expect(one.secondGrip ?? null).toBeNull();
    expect(one.rings).toHaveLength(2);
    expect(near(one.grip!.at, at(half.parent, 0, 0))).toBe(true);
    expect(near(one.grip!.image, at(half.parent, 0, 1))).toBe(true);

    // A fixture's own fold in half, the top-left corner onto the bottom-left: one pair too.
    const [halfway] = exampleSteps(calls, 'crimp.osf').filter(
      ({ op }) => 'line' in op && op.line.via === 'axiom' && op.line.axiom === 2
    );
    const fixtureHalf = foldStepAction(halfway!.action, {
      op: halfway!.op,
      parent: halfway!.parent,
      child: halfway!.child,
    });
    expect(fixtureHalf.secondGrip ?? null).toBeNull();
    expect(fixtureHalf.rings).toHaveLength(2);
    expect(near(fixtureHalf.grip!.at, at(halfway!.parent, 0, 1))).toBe(true);
    expect(near(fixtureHalf.grip!.image, at(halfway!.parent, 0, 0))).toBe(true);
  });

  /** The marks of a fold of `state`, an axiom's line at the root nearest `normal`. */
  const drawnFold = (calls: Engine, state: number, op: FoldOp, normal?: [number, number]) => {
    const step = stepOf(calls, state, op, normal);
    return marksOf(
      step,
      foldStepAction(step.action, { op, parent: step.parent, child: step.child })
    );
  };
  /** The one arrow among a step's marks, its numbers to a billionth of the picture. */
  const onlyArrow = (marks: readonly KnownDiagramAnnotation[]) => {
    const arrows = marks.filter((mark) => mark.kind.endsWith('-arrow'));
    expect(arrows).toHaveLength(1);
    const { id: _id, ...arrow } = arrows[0]!;
    return JSON.parse(
      JSON.stringify(arrow, (_key, value: unknown) =>
        typeof value === 'number' ? Math.round(value * 1e9) / 1e9 : value
      )
    ) as typeof arrow;
  };

  it('loops a mountain fold of a point onto a point over its corner, as the same line set by hand, both points circled', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // The top-left corner folded behind onto the bottom-right one: the whole flap goes out of sight.
    const named: FoldOp = {
      kind: 'mountain',
      line: { via: 'axiom', axiom: 2, inputs: [pt(0, 1), pt(1, 0)] },
      seed: all,
    };
    const byHand: FoldOp = {
      kind: 'mountain',
      line: {
        via: 'free',
        through: [
          [0, 0],
          [1, 1],
        ],
      },
      moving: [0.1, 0.9],
      seed: all,
    };
    const drawn = [named, byHand].map((op) => drawnFold(calls, sheet, op));
    const [loop, same] = drawn.map(onlyArrow);
    // Standing on the corner that goes behind, its tip hidden under the flap: nothing of it runs on to where that lands.
    expect(loop).toMatchObject({
      kind: 'mountain-arrow',
      hook: true,
      standsOn: [0, 0],
      under: { to: 1, hidden: true },
    });
    expect(loop).toEqual(same);
    const circled = drawn.map((marks) =>
      marks.filter((mark) => mark.kind === 'circle').map((mark) => mark.from)
    );
    expect(circled).toEqual([
      [
        [0, 0],
        [1, 1],
      ],
      [],
    ]);
  });

  it('keeps that loop off the circle on the point that moves: its ends either side of a corner, or of a point along an edge', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const loopOf = (from: [number, number], to: [number, number]) => {
      const line = { via: 'axiom', axiom: 2, inputs: [pt(...from), pt(...to)] } as const;
      const loop = onlyArrow(drawnFold(calls, sheet, { kind: 'mountain', line, seed: all }));
      expect(loop).toMatchObject({ hook: true, under: { to: 1, hidden: true } });
      return loop;
    };
    // The top-left corner, folded off its middle; its circle is 1 mm round it.
    for (const to of [
      [0.5, 0],
      [0.9, 0.6],
      [0.15, 0.6],
    ] as [number, number][]) {
      const loop = loopOf([0, 1], to);
      expect(loop.standsOn).toEqual([0, 0]);
      for (const end of [loop.from, loop.to])
        expect(Math.hypot(end[0], end[1])).toBeGreaterThan(mmInPictureUnits(2.8));
    }
    // A point of the top edge, though the fold's middle and the corner that travels farthest are elsewhere.
    for (const to of [
      [0.6, 0],
      [0.5, 0.5],
    ] as [number, number][]) {
      const loop = loopOf([0.3, 1], to);
      expect(loop.standsOn).toBeUndefined();
      expect((loop.from[0] + loop.to[0]) / 2).toBeCloseTo(0.3, 9);
    }
    // A corner that is the end of the edge folded: the loop stays over the middle of that edge.
    const half = loopOf([0, 1], [0, 0]);
    expect((half.from[0] + half.to[0]) / 2).toBeCloseTo(0.5, 9);
    // The bottom right corner folded up to the middle of the top edge leaves the bottom left one at the end of a short
    // edge: folded behind, the loop round that edge stands away from the circled end of it.
    const narrowed = stepOf(calls, sheet, {
      kind: 'valley',
      line: { via: 'axiom', axiom: 2, inputs: [pt(1, 0), pt(0.5, 1)] },
      seed: all,
    }).state;
    const marks = drawnFold(calls, narrowed, {
      kind: 'mountain',
      line: { via: 'axiom', axiom: 2, inputs: [pt(0, 0), pt(1, 0)] },
      seed: all,
    });
    const loop = onlyArrow(marks);
    expect(loop).toMatchObject({ hook: true, under: { to: 1, hidden: true } });
    const [circle] = marks.filter((mark) => mark.kind === 'circle').map((mark) => mark.from);
    for (const end of [loop.from, loop.to])
      expect(Math.hypot(end[0] - circle![0], end[1] - circle![1])).toBeGreaterThan(
        mmInPictureUnits(2)
      );
  });

  it('loops once over each of two flaps a fold between points takes behind', async () => {
    const calls = await engine();
    // The sides folded in at a slant: the top corners stand up past the top edge, apart.
    const slanted = (
      [
        [0.4, 0.15, 0.05],
        [0.6, 0.85, 0.95],
      ] as const
    ).reduce(
      (state, [low, high, moving]) =>
        stepOf(calls, state, {
          kind: 'valley',
          line: {
            via: 'free',
            through: [
              [low, 0],
              [high, 1],
            ],
          },
          moving: [moving, 0.5],
          seed: all,
        }).state,
      landed(calls.sheet(SQUARE_PAPER)).state
    );
    // One of them straight down behind its own flap, level with the top edge: the other goes with it.
    const marks = drawnFold(
      calls,
      slanted,
      {
        kind: 'mountain',
        line: {
          via: 'axiom',
          axiom: 2,
          inputs: [pt(0, 1), pt(0.03321799307958484, 0.9377162629757785)],
        },
        seed: all,
      },
      [0, 1]
    );
    const circles = marks.filter((mark) => mark.kind === 'circle').map((mark) => mark.from[0]);
    const loops = marks.filter((mark) => mark.kind.endsWith('-arrow'));
    expect(circles).toHaveLength(4);
    expect(loops.map(({ kind, hook }) => [kind, hook])).toEqual([
      ['mountain-arrow', true],
      ['mountain-arrow', true],
    ]);
    expect(loops[0]!.from[0] + loops[1]!.from[0]).toBeCloseTo(circles[0]! + circles[2]!, 9);
    expect(loops[0]!.to[0] + loops[1]!.to[0]).toBeCloseTo(circles[0]! + circles[2]!, 9);
  });

  it('loops it wherever the paper it moves shows, though the way out through a named point misses that paper or meets it covered', async () => {
    const calls = await engine();
    const onto = (
      kind: 'valley' | 'mountain',
      from: [number, number],
      to: [number, number],
      seed: FoldSeed = all
    ): FoldOp => ({
      kind,
      line: { via: 'axiom', axiom: 2, inputs: [pt(...from), pt(...to)] },
      seed,
    });
    const through = (
      a: [number, number],
      b: [number, number],
      moving: [number, number]
    ): FoldOp => ({ kind: 'valley', line: { via: 'free', through: [a, b] }, moving, seed: all });
    // The top right corner folded in, then the top down past the bottom edge: it covers the sheet's bottom left corner.
    const covered = [
      through([0.5, 1], [1, 0.5], [0.95, 0.95]),
      through([0, 0.45], [1, 0.45], [0.05, 0.95]),
    ];
    const strip: FoldSeed = { scope: 'flaps', at: [[0.95, 0.05]] };
    const folds: {
      before: FoldOp[];
      fold: FoldOp;
      normal?: [number, number];
      circles: number;
    }[] = [
      // Straight out through the corner that moves lies none of the paper that moves with it.
      {
        before: [onto('valley', [0.5, 1], [1, 0])],
        fold: onto('mountain', [0, 0], [0, 1]),
        circles: 2,
      },
      {
        before: [onto('valley', [1, 0.5], [0.5, 0]), onto('valley', [0.5, 1], [0.5, 0.5])],
        fold: onto('mountain', [1, 0], [0, 1]),
        circles: 2,
      },
      // The corner that moves is covered, and most of the strip that moves with it is not.
      { before: covered, fold: onto('mountain', [0, 0], [0, 0.3], strip), circles: 2 },
      // Two points of that strip, one covered and one not.
      {
        before: covered,
        fold: {
          kind: 'mountain',
          line: {
            via: 'axiom',
            axiom: 6,
            inputs: [
              pt(0.1, 0),
              edge([0, 0.2], [0.2, 0.4]),
              pt(0.9, 0),
              edge([0.8, 0.4], [1, 0.2]),
            ],
          },
          seed: strip,
        },
        normal: [0, 1],
        circles: 4,
      },
      // Two points either side of one corner, the middle of the fold under a flap.
      {
        before: [
          {
            kind: 'precrease',
            direction: 'valley',
            line: {
              via: 'free',
              through: [
                [0, 0],
                [1, 1],
              ],
            },
            moving: [0.9, 0.1],
            seed: all,
          },
          through([1, 0.3], [0.3, 1], [0.95, 0.95]),
        ],
        fold: onto('mountain', [0.5, 0], [0.62, 0.12], { scope: 'flaps', at: [[0.05, 0.04]] }),
        normal: [1, 1],
        circles: 4,
      },
    ];
    for (const { before, fold, normal, circles } of folds) {
      const state = before.reduce(
        (from, op) => stepOf(calls, from, op).state,
        landed(calls.sheet(SQUARE_PAPER)).state
      );
      const marks = drawnFold(calls, state, fold, normal);
      expect(onlyArrow(marks)).toMatchObject({
        kind: 'mountain-arrow',
        hook: true,
        under: { to: 1, hidden: true },
      });
      expect(marks.filter((mark) => mark.kind === 'circle')).toHaveLength(circles);
    }
  });

  it('hooks a mountain fold’s loop round the paper’s edge, not along creases that end on it', async () => {
    const calls = await engine();
    const bare = landed(calls.sheet(SQUARE_PAPER)).state;
    /** The sheet with two creases that fan from `from`, on its top edge, the fold's way between them. */
    const fanned = (from: [number, number]) =>
      [
        { to: [1, 0.3], moving: [0.95, 0.95] },
        { to: [0, 0.4], moving: [0.05, 0.95] },
      ].reduce(
        (state, { to, moving }) =>
          stepOf(calls, state, {
            kind: 'precrease',
            direction: 'valley',
            line: { via: 'free', through: [from, to as [number, number]] },
            moving: moving as [number, number],
            seed: all,
          }).state,
        bare
      );
    const topEdge: FoldOp = {
      kind: 'mountain',
      line: {
        via: 'free',
        through: [
          [0, 0.7],
          [1, 0.7],
        ],
      },
      moving: [0.5, 0.95],
      seed: all,
    };
    const named: FoldOp = {
      kind: 'mountain',
      line: { via: 'axiom', axiom: 2, inputs: [pt(0.3, 1), pt(0.6, 0.4)] },
      seed: all,
    };
    for (const [op, from] of [
      [topEdge, [0.5, 1]],
      [named, [0.3, 1]],
    ] as [FoldOp, [number, number]][]) {
      const loop = onlyArrow(drawnFold(calls, fanned(from), op));
      const [tail, tip] = [loop.from[1], loop.to[1]].map((y) => y / mmInPictureUnits(1));
      // As on the bare sheet: its ends just inside the top edge, either side of where the creases meet it.
      expect(tail).toBeCloseTo(1, 6);
      expect(tip).toBeCloseTo(0.7, 6);
      expect((loop.from[0] + loop.to[0]) / 2).toBeCloseTo(from[0], 9);
    }
  });

  /** A fold-and-unfold of the whole line through two sheet points, set by hand, the paper at `moving` folding. */
  const creaseThrough = (
    a: [number, number],
    b: [number, number],
    moving: [number, number]
  ): FoldOp => ({
    kind: 'precrease',
    direction: 'valley',
    line: { via: 'free', through: [a, b] },
    moving,
    seed: all,
  });

  /** `ops` folded in turn from the plain square: the state after the last. */
  function foldedFromSquare(calls: Engine, ops: readonly FoldOp[]): number {
    let state = landed(calls.sheet(SQUARE_PAPER)).state;
    for (const op of ops) state = stepOf(calls, state, op).state;
    return state;
  }

  it('circles the points a fold set by hand lands from along an edge onto crossings of the paper that stays still, an arrow for each pair (round 7)', async () => {
    const calls = await engine();
    // Four creases crossing in pairs at (1/4, 1/2) and (3/4, 1/2), none of them along the bottom edge's way.
    const creased = foldedFromSquare(calls, [
      creaseThrough([0, 0], [0.5, 1], [0.9, 0.1]),
      creaseThrough([0.5, 0], [0, 1], [0.9, 0.9]),
      creaseThrough([1, 0], [0.5, 1], [0.1, 0.1]),
      creaseThrough([0.5, 0], [1, 1], [0.1, 0.9]),
    ]);
    // The strip below y = 1/4 folded up along a line set by hand: the bottom edge lands on y = 1/2, its points at
    // x = 1/4 and 3/4 — no corner of the paper — exactly on the crossings.
    const op: FoldOp = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0, 0.25],
          [1, 0.25],
        ],
      },
      moving: [0.5, 0.1],
      seed: all,
    };
    const step = stepOf(calls, creased, op);
    const placed = foldStepAction(step.action, { op, parent: step.parent, child: step.child });
    const pairs = [placed.grip!, placed.secondGrip!]
      .map(({ at: from, image }) => ({ from, image }))
      .sort((a, b) => a.from.x - b.from.x);
    const expected = [0.25, 0.75].map((x) => ({
      from: at(step.parent, x, 0),
      image: at(step.parent, x, 0.5),
    }));
    for (const [k, pair] of pairs.entries()) {
      expect(near(pair.from, expected[k]!.from)).toBe(true);
      expect(near(pair.image, expected[k]!.image)).toBe(true);
    }
    expect(placed.rings!.map((ring) => ring.at)).toEqual([
      placed.grip!.at,
      placed.grip!.image,
      placed.secondGrip!.at,
      placed.secondGrip!.image,
    ]);
    // Each pair circled and joined by its own arrow, a mirrored pair.
    const marks = marksOf(step, placed);
    const arrows = marks.filter((mark) => mark.kind.endsWith('-arrow'));
    expect(arrows.map((arrow) => arrow.kind)).toEqual(['valley-arrow', 'valley-arrow']);
    const circles = marks.filter((mark) => mark.kind === 'circle').map((mark) => mark.from);
    expect(circles).toEqual(arrows.flatMap((arrow) => [arrow.from, arrow.to]));
    expect(arrows[0]!.bend).toBeCloseTo(-arrows[1]!.bend!, 12);
  });

  it('leaves bare a fold set by hand that lays an edge along a line through the crossing it lands on, or brings a corner onto one (round 7)', async () => {
    const calls = await engine();
    const across = (a: [number, number], b: [number, number]) => ({
      via: 'free' as const,
      through: [a, b] as [[number, number], [number, number]],
    });
    const diagonals = [
      creaseThrough([0, 0], [1, 1], [0.9, 0.1]),
      creaseThrough([1, 0], [0, 1], [0.1, 0.1]),
    ];
    const cases: readonly { name: string; creases: readonly FoldOp[]; fold: FoldOp }[] = [
      {
        // The bottom edge folded to the middle crease, its middle onto the crossing there.
        name: 'an edge to a crease',
        creases: [
          creaseThrough([0, 0.5], [1, 0.5], [0.5, 0.1]),
          creaseThrough([0.5, 0], [0.5, 1], [0.9, 0.5]),
        ],
        fold: { kind: 'valley', line: across([0, 0.25], [1, 0.25]), moving: [0.5, 0.1], seed: all },
      },
      {
        // A kite: the bottom edge folded to the diagonal, a point of it onto the diagonals' crossing.
        name: 'a kite',
        creases: diagonals,
        fold: {
          kind: 'valley',
          line: across([0, 0], [1, Math.tan(Math.PI / 8)]),
          moving: [0.9, 0.05],
          seed: all,
        },
      },
      {
        // The bottom-left corner onto the diagonals' crossing.
        name: 'a corner',
        creases: diagonals,
        fold: { kind: 'valley', line: across([0.5, 0], [0, 0.5]), moving: [0.1, 0.1], seed: all },
      },
    ];
    for (const { name, creases, fold } of cases) {
      const step = stepOf(calls, foldedFromSquare(calls, creases), fold);
      const placed = foldStepAction(step.action, {
        op: fold,
        parent: step.parent,
        child: step.child,
      });
      expect(placed.rings, name).toBeUndefined();
      expect(placed.secondGrip ?? null, name).toBeNull();
      const marks = marksOf(step, placed);
      expect(
        marks.filter((mark) => mark.kind.endsWith('-arrow')).map((mark) => mark.kind),
        name
      ).toEqual(['valley-arrow']);
      expect(
        marks.some((mark) => mark.kind === 'circle'),
        name
      ).toBe(false);
    }
  });

  it('draws a flap of two layers folded over going behind nothing: its own other layer, landed over the point, hides none of its way', async () => {
    const calls = await engine();
    // Each folds a half in half again, both its layers: along a free line, the engine's arrow kept, and by Axiom 2,
    // the import's own. The layer the grip is on lands under the other, which moved with it.
    for (const [name, index] of [
      ['inside-reverse-nested-pairs.osf', 1],
      ['petal-fold.osf', 1],
    ] as const) {
      const step = exampleSteps(calls, name)[index]!;
      expect(step.op.kind, name).toBe('valley');
      expect(step.action.moving, name).toHaveLength(2);
      const placed = foldStepAction(step.action, {
        op: step.op,
        parent: step.parent,
        child: step.child,
      });
      for (const grip of [step.action.grip!, placed.grip!])
        expect([grip.hidden_at, grip.hidden_image], name).toEqual([0, 0]);
      const arrows = marksOf(step, placed).filter((mark) => mark.kind === 'valley-arrow');
      expect(arrows, name).toHaveLength(1);
      expect(arrows[0]!.under, name).toBeUndefined();
    }
  });

  it('still draws an end going behind the paper that stays still: a fold behind the layers it leaves, a reverse fold in between them, a corner tucked under a flap', async () => {
    const calls = await engine();
    const arrowsOf = (step: ReturnType<typeof exampleSteps>[number]) =>
      marksOf(
        step,
        foldStepAction(step.action, { op: step.op, parent: step.parent, child: step.child })
      ).filter((mark) => mark.kind === 'valley-arrow' || mark.kind === 'mountain-arrow');
    // The kite folded in half behind: the grip's flap lands behind both layers of the half that stays, and behind
    // its own half's other layer, which is not counted. However its arrow is laid, its head goes behind.
    const behind = exampleSteps(calls, 'kite-outside-reverse.osf')[3]!;
    expect(behind.op.kind).toBe('mountain');
    expect(behind.action.grip).toMatchObject({ hidden_at: 0, hidden_image: 2 });
    const [mountain, ...others] = arrowsOf(behind);
    expect(others).toEqual([]);
    expect(mountain!.kind).toBe('mountain-arrow');
    expect(mountain!.under?.to ?? 0).toBeGreaterThan(0);
    // Reversed inside, the corner goes in between the outer layers, which stay — but a reverse fold's arrow runs
    // round the outside from its tip, and is left out where that way lies wholly over the model, as here: its line
    // says the fold alone.
    const reverse = exampleSteps(calls, 'inside-reverse-nested-pairs.osf')[2]!;
    expect(reverse.op.kind).toBe('inside-reverse');
    expect(reverse.action.grip).toMatchObject({ hidden_at: 0, hidden_image: 2 });
    expect(arrowsOf(reverse)).toEqual([]);

    // The two bottom corners folded in; then the top-left corner onto a point inside the left one's flap.
    const sequence = JSON.parse(readFileSync(resolve(FIXTURES, 'tuck-under-two-flaps.osf'), 'utf8'))
      .workspace.foldSequences[0];
    let flaps = landed(calls.sheet(sequence.paper)).state;
    for (const step of sequence.steps.slice(0, 2))
      flaps = landed(calls.step(flaps, step.op, step.choices)).state;
    for (const [landing, under] of [
      // Tucked under the flap, which stays: the head goes behind it.
      [{ kind: 'against', targets: [[0.05, 0.05]] }, 1],
      // Laid over it: behind nothing.
      [{ kind: 'outer' }, 0],
    ] as const) {
      const op: FoldOp = {
        kind: 'valley',
        line: { via: 'axiom', axiom: 2, inputs: [pt(0, 1), pt(0.15, 0.25)] },
        seed: all,
        landing,
      };
      const step = stepOf(calls, flaps, op);
      const placed = foldStepAction(step.action, { op, parent: step.parent, child: step.child });
      expect(near(placed.grip!.image, at(step.parent, 0.15, 0.25))).toBe(true);
      expect([placed.grip!.hidden_at, placed.grip!.hidden_image], landing.kind).toEqual([0, under]);
    }
  });

  it('draws a tuck’s arrow into the pocket its flap goes into, dotted from the edge it goes under to its head', async () => {
    const calls = await engine();
    const sequence = JSON.parse(readFileSync(resolve(FIXTURES, 'tuck-under-two-flaps.osf'), 'utf8'))
      .workspace.foldSequences[0];
    let flaps = landed(calls.sheet(sequence.paper)).state;
    for (const step of sequence.steps.slice(0, 2))
      flaps = landed(calls.step(flaps, step.op, step.choices)).state;
    const arrowOf = (op: FoldOp) => {
      const step = stepOf(calls, flaps, op);
      const placed = foldStepAction(step.action, { op, parent: step.parent, child: step.child });
      const picture = pictureOf(step, placed);
      const arrows = picture.marks.filter((mark) => mark.kind === 'valley-arrow');
      expect(arrows).toHaveLength(1);
      // The arrow as it would be drawn with nothing to run it into the pocket.
      const { tuckFlap: _flap, ...unmoved } = placed;
      const [kept] = marksOf(step, unmoved).filter((mark) => mark.kind === 'valley-arrow');
      const pockets = (placed.pocket?.front ?? []).map((ring) =>
        ring.map(onPictureOf(step.parent))
      );
      const arrow = arrows[0]!;
      return { pockets, arrow, kept: kept!, hidden: hiddenOn(picture, arrow) };
    };
    /** Where an arrow's one dotted stretch starts, which runs to its end and takes its head with it. */
    const goesUnder = ({ arrow, hidden }: ReturnType<typeof arrowOf>) => {
      const [[start, end], ...more] = hidden!.stretches as [readonly [number, number]];
      expect(more).toEqual([]);
      expect(end).toBe(1);
      expect(hidden!.head).toBe(true);
      return { start, at: pointAlong(drawnArrowPolyline(arrow, INK_UNITS), start) };
    };
    // A stored picture's corners are rounded: an edge is where it is to a hundredth of a millimetre.
    const onEdge = mmInPictureUnits(0.01);

    // The top folded down and tucked under both corner flaps, as the example does: two pockets, one under the
    // tip of each. The engine's arrow, down the middle, lands between them, on top: it would dot paper nothing
    // lies over. Neither top corner goes in; the top edge does, so the arrow runs from it into one of them.
    const top = arrowOf(sequence.steps[2].op);
    expect(top.pockets).toHaveLength(2);
    expect(
      Math.min(...top.pockets.map((ring) => distanceToRing(top.kept.to, ring)))
    ).toBeGreaterThan(mmInPictureUnits(5));
    const { from, to } = top.arrow;
    // From the top edge, set in 3 mm square from it, straight down to where the fold lands that point: in a
    // pocket, which its head goes into.
    expect(from[1]).toBeCloseTo(mmInPictureUnits(3), 6);
    expect(to[0]).toBeCloseTo(from[0], 6);
    const pocket = top.pockets.find((ring) => ringContains(ring, to, 1e-6))!;
    expect(pocket).toBeDefined();
    // Its head two millimetres in, at least, from where its way passes under the flap's tip.
    const way = Math.hypot(to[0] - from[0], to[1] - from[1]);
    for (const back of [mmInPictureUnits(1), mmInPictureUnits(2)]) {
      const point: [number, number] = [
        to[0] + ((from[0] - to[0]) * back) / way,
        to[1] + ((from[1] - to[1]) * back) / way,
      ];
      expect(ringContains(pocket, point, 1e-6)).toBe(true);
    }
    // Under the front flap, dotted from the pocket's edge.
    expect(top.arrow.under).toEqual({ to: 1 });
    const under = goesUnder(top);
    expect(distanceToRing(under.at, pocket)).toBeLessThan(onEdge);
    expect(under.start).toBeGreaterThan(0.5);

    // The top-left corner folded in along a line of its own, under the left flap: it lands in its pocket, so its
    // arrow is the one it always was, from the corner — a plain arc, the fold taking the corner well off the middle
    // of its angle, so its tail is set in 3 mm along that middle.
    const lands = arrowOf({
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0.069, 0.65],
          [0.769, 0.788],
        ],
      },
      moving: [0.02, 0.98],
      seed: all,
      landing: { kind: 'against', targets: [[0.05, 0.05]] },
    });
    expect(lands.pockets).toHaveLength(1);
    expect(lands.arrow.hook).toBeUndefined();
    const along = mmInPictureUnits(3) * Math.SQRT1_2;
    expect(apart(lands.arrow.from, onSquare(along, 1 - along))).toBeLessThan(1e-6);
    expect(ringContains(lands.pockets[0]!, lands.arrow.to, 1e-6)).toBe(true);
    expect(lands.arrow).toEqual({ ...lands.kept, id: lands.arrow.id });

    // The top-left corner onto a point inside the left flap's: its way there dotted from the flap's edge, which
    // stays — the corner's own paper, folded over with it, makes no pocket.
    const corner = arrowOf({
      kind: 'valley',
      line: { via: 'axiom', axiom: 2, inputs: [pt(0, 1), pt(0.15, 0.25)] },
      seed: all,
      landing: { kind: 'against', targets: [[0.05, 0.05]] },
    });
    const inside = goesUnder(corner);
    expect(inside.start).toBeGreaterThan(0.7);
    expect(Math.min(...corner.pockets.map((ring) => distanceToRing(inside.at, ring)))).toBeLessThan(
      onEdge
    );
    expect(corner.arrow).toEqual({ ...corner.kept, id: corner.arrow.id });

    // Laid over the flaps instead, it lands on top: no pocket, and its arrow as any fold's.
    const outer = arrowOf({
      kind: 'valley',
      line: { via: 'axiom', axiom: 2, inputs: [pt(0, 1), pt(0.15, 0.25)] },
      seed: all,
      landing: { kind: 'outer' },
    });
    expect(outer.pockets).toEqual([]);
    expect(outer.arrow.under).toBeUndefined();
    expect(outer.hidden).toBeNull();
  });

  it('draws both Axiom 6 alignments when any part of the fold is new and keeps the ordinary drawing on an existing crease', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    // The points at x=.2 and .8 on the bottom edge land on opposite diagonals at y=.2.
    const line = {
      via: 'axiom',
      axiom: 6,
      inputs: [pt(0.2, 0), edge([0, 0], [1, 1]), pt(0.8, 0), edge([0, 1], [1, 0])],
    } as const;
    const precrease: FoldOp = { kind: 'precrease', direction: 'valley', line, seed: all };
    const first = stepOf(calls, sheet, precrease, [0, 1]);
    const partial = stepOf(
      calls,
      sheet,
      {
        ...precrease,
        extent: { kind: 'segment', from: pt(0.25, 0.1), to: pt(0.75, 0.1) },
      },
      [0, 1]
    );
    const sentence = (op: FoldOp, step: typeof first) => {
      const parent = foldStateFrame(step.parent),
        child = foldStateFrame(step.child);
      const words = foldSentenceStepOf(op, { parent, child, report: null });
      return foldDiagramSentence(i18n.t.bind(i18n), diagramCreaseWords(words, parent, child));
    };
    for (const kind of ['valley', 'mountain'] as const) {
      const reused: FoldOp = {
        kind,
        line: { via: 'crease', at: [0.4, 0.1] },
        moving: [0.5, 0],
        seed: all,
      };
      const second = stepOf(calls, first.state, reused);
      const maker = { id: 'scored', parent: null, op: precrease };
      const node = { id: 'refolded', parent: maker.id, op: reused };
      const before = foldStateFrame(second.parent);
      const constructed = diagramFoldConstruction(
        [maker, node],
        node,
        before,
        foldStateFrame(second.child)
      );
      expect(constructed).toBe(node);
      const direct = { kind, line, seed: all };
      const standard = kind === 'valley' ? 'Valley fold.' : 'Mountain fold.';
      for (const [step, op] of [
        [second, reused],
        [stepOf(calls, first.state, direct, [0, 1]), direct],
      ] as const) {
        // The engine's picture as it is, beside what its arrow's look is decided by, which the engine never says.
        expect(
          withoutArrowFacts(
            foldStepAction(step.action, { op, parent: step.parent, child: step.child })
          )
        ).toEqual(step.action);
        expect(sentence(op, step)).toBe(standard);
      }
      for (const [step, op] of [
        [first, precrease],
        [stepOf(calls, sheet, direct, [0, 1]), direct],
        [stepOf(calls, partial.state, direct, [0, 1]), direct],
      ] as const) {
        const action = foldStepAction(step.action, { op, parent: step.parent, child: step.child });
        expect(sentence(op, step)).toContain('fold the points onto the two indicated lines.');
        for (const [i, grip] of [action.grip, action.secondGrip].entries()) {
          const x = i === 0 ? 0.2 : 0.8;
          expect(near(grip!.at, at(step.parent, x, 0))).toBe(true);
          expect(near(grip!.image, at(step.parent, x, 0.2))).toBe(true);
        }
        const { marks } = foldStepPicture(
          {
            shown: step.parent,
            own: { scene: step.child, step: step.summary.step, sheet: step.summary.sheet },
            moment: 'before',
            action,
          },
          FOLD_PULL_RENDER
        );
        const arrows = marks.filter((mark) => mark.kind.endsWith('-arrow'));
        const circles = marks.filter((mark) => mark.kind === 'circle').map((mark) => mark.from);
        if (op.kind === 'mountain') {
          // All of it goes behind: one loop over the strip's edge, and the four circles say which points meet.
          expect(arrows).toHaveLength(1);
          expect(arrows[0]).toMatchObject({ kind: 'mountain-arrow', hook: true });
          expect(circles).toHaveLength(4);
          continue;
        }
        const arrowKind = op.kind === 'precrease' ? 'fold-unfold-arrow' : 'valley-arrow';
        expect(arrows.map((arrow) => arrow.kind)).toEqual([arrowKind, arrowKind]);
        expect(circles).toEqual(arrows.flatMap((arrow) => [arrow.from, arrow.to]));
        // From a circled point, a fold arrow is a plain arc, the pair bowed apart, as it was laid: a valley
        // arrow's loop would hide the point.
        expect(arrows.every((arrow) => arrow.hook === undefined)).toBe(true);
        const [left, right] = arrows.map((arrow) => arrowApex(arrow.from, arrow.to, arrow.bend!));
        expect(left![0]).toBeLessThan(arrows[0]!.from[0]);
        expect(right![0]).toBeGreaterThan(arrows[1]!.from[0]);
      }
    }
  });

  it('uses the ordinary Axiom 6 fold arrow when two older segment precreases cover the entire line', async () => {
    const calls = await engine();
    let state = landed(calls.sheet(SQUARE_PAPER)).state;
    const score = {
      via: 'free',
      through: [
        [0, 0.1],
        [1, 0.1],
      ],
    } as const;
    for (const [start, end] of [
      [0, 0.5],
      [0.5, 1],
    ] as const) {
      state = stepOf(calls, state, {
        kind: 'precrease',
        line: score,
        seed: all,
        direction: 'valley',
        moving: [0.5, 0],
        extent: { kind: 'segment', from: pt(start, 0.1), to: pt(end, 0.1) },
      }).state;
    }
    const op: FoldOp = {
      kind: 'valley',
      seed: all,
      line: {
        via: 'axiom',
        axiom: 6,
        inputs: [pt(0.2, 0), edge([0, 0], [1, 1]), pt(0.8, 0), edge([0, 1], [1, 0])],
      },
    };
    const step = stepOf(calls, state, op, [0, 1]);
    expect(step.parent.crease_marks).toHaveLength(2);
    expect(
      withoutArrowFacts(foldStepAction(step.action, { op, parent: step.parent, child: step.child }))
    ).toEqual(step.action);
  });

  it('puts a bisector’s arrow halfway along the shorter edge, and a parallel one from line to line', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const diagonal = stepOf(calls, sheet, {
      kind: 'precrease',
      direction: 'valley',
      line: { via: 'axiom', axiom: 2, inputs: [pt(0, 0), pt(1, 1)] },
      seed: all,
    });
    // The right edge onto the diagonal from the bottom-right corner: the bisector of its 45°.
    const kite: FoldOp = {
      kind: 'precrease',
      direction: 'valley',
      line: { via: 'axiom', axiom: 3, inputs: [edge([1, 0], [1, 1]), edge([1, 0], [0, 1])] },
      moving: [0.95, 0.5],
      seed: all,
    };
    const bisector = stepOf(calls, diagonal.state, kite, [
      Math.cos(Math.PI / 8),
      Math.sin(Math.PI / 8),
    ]);
    const placed = foldStepAction(bisector.action, {
      op: kite,
      parent: bisector.parent,
      child: bisector.child,
    });
    // The edge is 1 long and the diagonal √2: halfway along the edge from the corner, onto the diagonal as far out.
    expect(near(placed.grip!.at, at(bisector.parent, 1, 0.5))).toBe(true);
    expect(
      near(placed.grip!.image, at(bisector.parent, 1 - 0.5 * Math.SQRT1_2, 0.5 * Math.SQRT1_2))
    ).toBe(true);
    expect(length(placed.grip!.at, placed.grip!.image)).toBeGreaterThan(
      length(bisector.action.grip!.at, bisector.action.grip!.image)
    );

    // The bottom edge onto the top: from one to the other, the whole way.
    const book: FoldOp = {
      kind: 'precrease',
      direction: 'valley',
      line: { via: 'axiom', axiom: 3, inputs: [edge([0, 0], [1, 0]), edge([0, 1], [1, 1])] },
      moving: [0.5, 0.1],
      seed: all,
    };
    const parallel = stepOf(calls, sheet, book);
    const across = foldStepAction(parallel.action, {
      op: book,
      parent: parallel.parent,
      child: parallel.child,
    });
    expect(length(across.grip!.at, across.grip!.image)).toBeCloseTo(1, 6);
    expect(near(across.grip!.at, at(parallel.parent, 0.5, 0))).toBe(true);
  });

  it('stands a mountain fold’s U on a tip it lands behind the paper that stays still or on its outline, loops its arrow over one it lands clear of that paper to where it lands, and hooks one round a wider corner', async () => {
    const calls = await engine();
    let state = landed(calls.sheet(SQUARE_PAPER)).state;
    // The top corners folded down to the middle of the sides: a house, its top a right angle, its eaves 135°.
    for (const [through, moving] of [
      [
        [
          [0, 0.5],
          [0.5, 1],
        ],
        [0.05, 0.95],
      ],
      [
        [
          [0.5, 1],
          [1, 0.5],
        ],
        [0.95, 0.95],
      ],
    ] as const)
      state = landed(
        calls.step(state, { kind: 'valley', line: { via: 'free', through }, moving, seed: all })
      ).state;
    const mountainFold = (
      through: readonly [readonly [number, number], readonly [number, number]],
      moving: readonly [number, number]
    ): FoldOp => ({ kind: 'mountain', line: { via: 'free', through }, moving, seed: all });
    const drawn = (op: FoldOp, render: typeof FOLD_PULL_RENDER = FOLD_PULL_RENDER) => {
      const step = stepOf(calls, state, op);
      const action = foldStepAction(step.action, { op, parent: step.parent, child: step.child });
      const { marks } = foldStepPicture(
        {
          shown: step.parent,
          own: { scene: step.child, step: step.summary.step, sheet: step.summary.sheet },
          moment: 'before',
          action,
        },
        render
      );
      return { step, action, arrows: marks.filter((mark) => mark.kind === 'mountain-arrow') };
    };

    // The roof's top folded behind onto the house, its top onto the eaves' line: the walk out from the middle of
    // the fold line leaves the paper at the top, a right angle, and the fold lands it behind the house that
    // stays. However short the way, the U stands on it. (The line through two points of the sheet that did not
    // move, where it is drawn.)
    const roof = drawn(
      mountainFold(
        [
          [0.3, 0.75],
          [0.7, 0.75],
        ],
        [0.5, 0.95]
      )
    );
    const roofEdge = roof.action.freeEdges!.grip!.front!;
    const tip = roofEdge.tip!;
    closeTo(tip.at, ...pointOf(at(roof.step.parent, 0.5, 1)));
    closeTo(tip.image, ...pointOf(at(roof.step.parent, 0.5, 0.5)));
    expect(tip.hidden_at).toBe(0);
    expect(roofEdge.landsOff).toBeUndefined();
    const [shortWay] = roof.arrows;
    expect(roof.arrows).toHaveLength(1);
    expect(shortWay).toMatchObject({ hook: true, under: { to: 1, hidden: true } });
    expect(apart(shortWay!.standsOn!, onSquare(0.5, 1))).toBeLessThan(1e-9);

    // The roof folded behind lower down, its top 0.45 from the line: the U stands on the top, its middle down
    // the walk, square to the fold line.
    const lowFold = mountainFold(
      [
        [0.3, 0.55],
        [0.7, 0.55],
      ],
      [0.5, 0.95]
    );
    const low = drawn(lowFold);
    expect(low.action.freeEdges!.grip!.front!.landsOff).toBeUndefined();
    const across = low.action.freeEdges!.grip!.front!.across!;
    closeTo(across.from, ...pointOf(at(low.step.parent, 0.5, 0.55)));
    // The two edges of the roof from its top, each as far as the fold line at least.
    const top = at(low.step.parent, 0.5, 1);
    const eaves = [at(low.step.parent, 0.05, 0.55), at(low.step.parent, 0.95, 0.55)];
    for (const [k, side] of across.sides.entries()) {
      const eave = eaves[k]!;
      const way = {
        x: (eave.x - top.x) / length(top, eave),
        y: (eave.y - top.y) / length(top, eave),
      };
      const off = (side.x - top.x) * way.y - (side.y - top.y) * way.x;
      expect(Math.abs(off)).toBeLessThan(1e-6);
      expect(length(top, side)).toBeGreaterThan(length(top, eave) - 1e-6);
    }
    const [u] = low.arrows;
    expect(low.arrows).toHaveLength(1);
    // Stored as the edge hook is, its head behind the paper it goes under.
    expect(u).toMatchObject({ hook: true, under: { to: 1, hidden: true } });
    // Standing on the top — (0.5, 0) in the picture — level at its print depth under it, where its arch rises
    // above the top as far as its ends lie apart: its tail on one roof edge, its tip 0.7 mm inside the other.
    const mm = mmInPictureUnits;
    expect(apart(u!.standsOn!, onSquare(0.5, 1))).toBeLessThan(1e-9);
    const depth = (7.35 + 0.7 * Math.SQRT2) / 3;
    expect(u!.to[1]).toBeCloseTo(u!.from[1], 9);
    expect(Math.abs(u!.to[0] - u!.from[0])).toBeCloseTo(mm(2 * depth - 0.7 * Math.SQRT2), 9);
    expect(Math.abs(u!.to[0] - u!.from[0])).toBeCloseTo(mm(7.35 - depth), 9);
    expect(u!.from[1] - onSquare(0.5, 1)[1]).toBeCloseTo(mm(depth), 9);
    const offRoof = ([x, y]: readonly [number, number]) =>
      [Math.abs(x + y - 0.5), Math.abs(x - y - 0.5)].map((off) => off / Math.SQRT2);
    const [tailOff, tipOff] = [offRoof(u!.from), offRoof(u!.to)];
    const tailEdge = tailOff[0]! < tailOff[1]! ? 0 : 1;
    expect(tailOff[tailEdge]).toBeCloseTo(0, 9);
    expect(tipOff[1 - tailEdge]).toBeCloseTo(mm(0.7), 9);
    // Pulled with its layers spread, as every step from Fold is, the U still stands on the top: the spread
    // carries the tip with the paper under it, and the ends where the canvas draws them about it — its arch
    // rising above the tip as far as they lie apart.
    const spread = drawn(lowFold, {
      ...FOLD_PULL_RENDER,
      spread: { kind: 'depth', amount: 0.2, toward: 'down' },
    });
    const [spreadU] = spread.arrows;
    expect(spread.arrows).toHaveLength(1);
    expect(spreadU!.standsOn).toBeDefined();
    const stands = spreadU!.standsOn!;
    expect(withStandingEnds(spreadU!)).toBe(spreadU);
    const [ax, ay] = spreadU!.from;
    const [bx, by] = spreadU!.to;
    const underTip =
      Math.abs((bx - ax) * (stands[1] - ay) - (by - ay) * (stands[0] - ax)) /
      apart(spreadU!.from, spreadU!.to);
    expect(apart(spreadU!.from, spreadU!.to)).toBeCloseTo(mm(7.35) - underTip, 9);

    // The roof folded behind along the eaves' line: its top lands on the house's bottom edge, on the outline of
    // the paper that stays, as folding in half lands a corner. The U stands on it.
    const inHalf = drawn(
      mountainFold(
        [
          [0.3, 0.5],
          [0.7, 0.5],
        ],
        [0.5, 0.95]
      )
    );
    const inHalfEdge = inHalf.action.freeEdges!.grip!.front!;
    closeTo(inHalfEdge.tip!.image, ...pointOf(at(inHalf.step.parent, 0.5, 0)));
    expect(inHalfEdge.landsOff).toBeUndefined();
    expect(inHalf.arrows).toHaveLength(1);
    expect(inHalf.arrows[0]).toMatchObject({ hook: true });
    expect(apart(inHalf.arrows[0]!.standsOn!, onSquare(0.5, 1))).toBeLessThan(1e-9);

    // Below the eaves, along y 0.4: the top lands 0.2 past the house's bottom edge, 10 mm clear of the paper that
    // stays, where a reader sees it land. The arrow runs from the top, looped over it, to where it lands, behind
    // the house on its way there.
    const past = drawn(
      mountainFold(
        [
          [0.3, 0.4],
          [0.7, 0.4],
        ],
        [0.5, 0.95]
      )
    );
    const pastEdge = past.action.freeEdges!.grip!.front!;
    closeTo(pastEdge.tip!.at, ...pointOf(at(past.step.parent, 0.5, 1)));
    // The paper that stays nearest where it lands: the middle of the bottom edge.
    closeTo(pastEdge.landsOff!, ...pointOf(at(past.step.parent, 0.5, 0)));
    expect(length(pastEdge.tip!.image, pastEdge.landsOff!)).toBeCloseTo(0.2, 6);
    const [clear] = past.arrows;
    expect(past.arrows).toHaveLength(1);
    expect(clear!.hook).toBe('tip');
    expect(clear!.standsOn).toBeUndefined();
    expect(apart(clear!.from, onSquare(0.5, 1))).toBeLessThan(1e-3);
    expect(apart(clear!.to, onSquare(0.5, -0.2))).toBeLessThan(mmInPictureUnits(1));
    // Behind the roof's flap, from where the loop comes back onto it, and the house beneath: solid past its edge.
    expect(clear!.under).toEqual({ to: 2 });

    // The house folded in half behind: the same walk leaves the right half at its eave, 135° — no tip. Its arrow
    // hooks round the edge.
    const half = drawn(
      mountainFold(
        [
          [0.5, 0],
          [0.5, 1],
        ],
        [0.9, 0.2]
      )
    );
    expect(half.action.freeEdges!.grip!.front).toBeDefined();
    expect(half.action.freeEdges!.grip!.front!.tip).toBeUndefined();
    expect(half.arrows.map((arrow) => arrow.hook)).toEqual([true]);
  });

  it('finds a tip a flap in front hides from the walk, walking out from the middle of the fold’s whole stretch over the paper that moves', async () => {
    const calls = await engine();
    // The bottom-left corner folded up in front, its point at (0.8, 0.8): a flap over the middle of the diagonal.
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const flap = landed(
      calls.step(sheet, {
        kind: 'valley',
        line: {
          via: 'free',
          through: [
            [0.8, 0],
            [0, 0.8],
          ],
        },
        moving: [0.05, 0.05],
        seed: all,
      })
    ).state;
    // The top-right half folded behind along the diagonal, the flap in front staying where it is. The diagonal
    // runs over the half that moves all its length, the flap over its middle, from (0.2, 0.8) to (0.8, 0.2); the
    // grip is off beside the right edge.
    const op: FoldOp = {
      kind: 'mountain',
      line: {
        via: 'free',
        through: [
          [0, 1],
          [1, 0],
        ],
      },
      moving: [0.98, 0.3],
      seed: { scope: 'depth', at: [0.98, 0.3], layers: 1 },
    };
    const step = stepOf(calls, flap, op);
    const action = foldStepAction(step.action, { op, parent: step.parent, child: step.child });
    const front = action.freeEdges!.grip!.front!;
    // The grip's own walk, over only the paper the front shows, still leaves by the right edge.
    expect(Math.abs(front.at.x - at(step.parent, 1, 0).x)).toBeLessThan(1e-6);
    // From the diagonal's middle, under the flap, the walk comes out at the top-right corner, a right angle the
    // front sees: the tip, and a U across it would be placed from the diagonal's middle.
    closeTo(front.tip!.at, ...pointOf(at(step.parent, 1, 1)));
    expect(front.tip!.hidden_at).toBe(0);
    closeTo(front.across!.from, ...pointOf(at(step.parent, 0.5, 0.5)));
    // It lands on the bottom-left corner, which the flap took away: 0.8 / √2 off the paper that stays, the
    // folded edge's middle the nearest of it.
    closeTo(front.landsOff!, ...pointOf(at(step.parent, 0.4, 0.4)));
    const { marks } = foldStepPicture(
      {
        shown: step.parent,
        own: { scene: step.child, step: step.summary.step, sheet: step.summary.sheet },
        moment: 'before',
        action,
      },
      FOLD_PULL_RENDER
    );
    const arrows = marks.filter((mark) => mark.kind === 'mountain-arrow');
    expect(arrows).toHaveLength(1);
    // Clear of the paper that stays, the arrow loops over the tip to where it lands, behind the flap and the sheet
    // beneath it from where the loop comes back onto the sheet to where its way leaves the paper.
    const [loop] = arrows;
    expect(loop).toMatchObject({ hook: 'tip', under: { to: 2 } });
    expect(apart(loop!.from, onSquare(1, 1))).toBeLessThan(1e-3);
    expect(apart(loop!.to, onSquare(0, 0))).toBeLessThan(mmInPictureUnits(1));
  });

  it('stands a mountain fold’s U on the corner that travels farthest where the walk from the middle of the fold leaves the paper across an edge short of it, and keeps a long edge’s hook', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const drawn = (
      through: readonly [readonly [number, number], readonly [number, number]],
      moving: readonly [number, number]
    ) => {
      const op: FoldOp = { kind: 'mountain', line: { via: 'free', through }, moving, seed: all };
      const step = stepOf(calls, sheet, op);
      const action = foldStepAction(step.action, { op, parent: step.parent, child: step.child });
      const { marks } = foldStepPicture(
        {
          shown: step.parent,
          own: { scene: step.child, step: step.summary.step, sheet: step.summary.sheet },
          moment: 'before',
          action,
        },
        FOLD_PULL_RENDER
      );
      const front = action.freeEdges!.grip!.front!;
      return { step, front, arrows: marks.filter((mark) => mark.kind === 'mountain-arrow') };
    };
    const middleOf = ({ from, to }: KnownDiagramAnnotation): [number, number] => [
      (from[0] + to[0]) / 2,
      (from[1] + to[1]) / 2,
    ];

    // The top-right corner folded behind along the line through (0.4, 1) and (1, 0.6). The walk out from the
    // middle of the fold, (0.7, 0.8), leaves the top edge at (5/6, 1), short of the corner, a right angle and the
    // one point of the paper that travels farthest: the tip, the walk out to it starting from its foot on the fold
    // line. The fold lands it on the paper that stays, and the U stands on it.
    const corner = drawn(
      [
        [0.4, 1],
        [1, 0.6],
      ],
      [0.95, 0.95]
    );
    expect(corner.front.farthest).toBe(true);
    closeTo(corner.front.tip!.at, ...pointOf(at(corner.step.parent, 1, 1)));
    closeTo(corner.front.tip!.image, ...pointOf(at(corner.step.parent, 8.2 / 13, 5.8 / 13)));
    closeTo(corner.front.across!.from, ...pointOf(at(corner.step.parent, 10.6 / 13, 9.4 / 13)));
    expect(corner.front.landsOff).toBeUndefined();
    expect(corner.arrows).toHaveLength(1);
    expect(corner.arrows[0]).toMatchObject({ hook: true, under: { to: 1, hidden: true } });
    expect(apart(corner.arrows[0]!.standsOn!, onSquare(1, 1))).toBeLessThan(1e-9);

    // The top strip folded behind along y 0.7: its edge travels as far all along it, no corner farther. The arrow
    // hooks round the edge where the grip's walk leaves it, at its middle.
    const strip = drawn(
      [
        [0, 0.7],
        [1, 0.7],
      ],
      [0.5, 0.95]
    );
    expect(strip.front.tip).toBeUndefined();
    expect(strip.front.farthest).toBeUndefined();
    expect(strip.arrows).toHaveLength(1);
    expect(strip.arrows[0]).toMatchObject({ hook: true, under: { to: 1, hidden: true } });
    expect(strip.arrows[0]!.standsOn).toBeUndefined();
    expect(middleOf(strip.arrows[0]!)[0]).toBeCloseTo(0.5, 6);

    // Along a line a degree off the edge, from (0, 0.7) to (1, 0.72): the top-left corner travels farthest, but
    // the top edge runs nearly square to the walk out to it, too little way under it for a U to stand on. The arrow
    // keeps the edge's hook, where the grip's walk leaves it.
    const tilted = drawn(
      [
        [0, 0.7],
        [1, 0.72],
      ],
      [0.5, 0.95]
    );
    expect(tilted.front.farthest).toBe(true);
    closeTo(tilted.front.tip!.at, ...pointOf(at(tilted.step.parent, 0, 1)));
    expect(tilted.arrows).toHaveLength(1);
    expect(tilted.arrows[0]).toMatchObject({ hook: true, under: { to: 1, hidden: true } });
    expect(tilted.arrows[0]!.standsOn).toBeUndefined();
    expect(middleOf(tilted.arrows[0]!)[0]).toBeCloseTo(tilted.front.at.x, 2);
  });

  it('keeps a mountain fold’s U round its edge where the corner that travels farthest lands on the paper, though no U stands on that corner', async () => {
    const calls = await engine();
    // The square folded in half along its diagonal, the top-left half onto the bottom-right: a triangle, its
    // right angle at (1, 0).
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const triangle = landed(
      calls.step(sheet, {
        kind: 'valley',
        line: {
          via: 'free',
          through: [
            [0, 0],
            [1, 1],
          ],
        },
        moving: [0.1, 0.9],
        seed: all,
      })
    ).state;
    // The triangle folded in half behind, from its right angle to the middle of its long edge, the half with the
    // corner at (0, 0) moving. The walk out from the middle of the fold leaves that half across its bottom edge;
    // the corner travels farthest, but its foot on the fold line is the fold's end, (0.5, 0.5): no U stands on it.
    const op: FoldOp = {
      kind: 'mountain',
      line: {
        via: 'free',
        through: [
          [1, 0],
          [0.5, 0.5],
        ],
      },
      moving: [0.3, 0.1],
      seed: all,
    };
    const step = stepOf(calls, triangle, op);
    const action = foldStepAction(step.action, { op, parent: step.parent, child: step.child });
    const front = action.freeEdges!.grip!.front!;
    expect(front.farthest).toBe(true);
    closeTo(front.tip!.at, ...pointOf(at(step.parent, 0, 0)));
    closeTo(front.tip!.image, ...pointOf(at(step.parent, 1, 1)));
    expect(front.across).toBeUndefined();
    const picture = pictureOf(step, action);
    const arrows = picture.marks.filter((mark) => mark.kind === 'mountain-arrow');
    expect(arrows).toHaveLength(1);
    // The corner lands on the paper — the other end of the long edge, on its outline — so no loop over the corner:
    // the U round the edge the walk leaves by, its head behind.
    const [u] = arrows;
    expect(u!.hook).toBe(true);
    expect(u!.standsOn).toBeUndefined();
    expect(u!.under).toEqual({ to: 1, hidden: true });
    const middle: [number, number] = [(u!.from[0] + u!.to[0]) / 2, (u!.from[1] + u!.to[1]) / 2];
    expect(apart(middle, onSquare(0.5, 0))).toBeLessThan(mmInPictureUnits(4));
    // It goes out of sight at that edge, under the front of the triangle's two layers.
    const hidden = hiddenOn(picture, u!)!;
    const [[start, end], ...more] = hidden.stretches as [readonly [number, number]];
    expect(more).toEqual([]);
    expect(end).toBe(1);
    expect(pointAlong(drawnArrowPolyline(u!, INK_UNITS), start)[1]).toBeCloseTo(1, 3);
    expect(hidden.covers!.map(({ cover }) => cover.length)).toEqual([1]);
  });

  it('draws every crease a Repeat of several operations made as the instruction of its crease pattern', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER));
    const ops: FoldOp[] = [
      {
        kind: 'valley',
        line: {
          via: 'free',
          through: [
            [0, 0.4],
            [0.4, 0],
          ],
        },
        moving: [0.05, 0.05],
        seed: all,
      },
      {
        kind: 'valley',
        line: {
          via: 'free',
          through: [
            [0.6, 0],
            [1, 0.4],
          ],
        },
        moving: [0.95, 0.05],
        seed: all,
      },
    ];
    const steps: RepeatSourceStep[] = [];
    let current = sheet.state;
    for (const [index, op] of ops.entries()) {
      const next = landed(calls.step(current, op));
      steps.push({ id: `source-${index}`, before: current, after: next.state, op });
      current = next.state;
    }
    const recipe = prepareRepeat(calls, {
      parent: current,
      steps,
      axis: { n: [0, 1], d: 0.5 },
      source: { first: 'source-0', last: 'source-1', revision: 'test' },
    });
    if (recipe.status !== 'ready') throw new Error(JSON.stringify(recipe));
    const before = calls.summary(current).step;
    const repeated = landed(calls.step(current, recipe.op));
    const scene = calls.scene(repeated.state);
    const { step } = repeated.summary;
    expect(step - before).toBe(2);
    const instructions = (since?: number) =>
      creasePatternPaperScene(scene, {
        display: FOLD_PANE_DISPLAY_DEFAULT,
        sheet: repeated.summary.sheet,
        step,
        ...(since !== undefined ? { since } : {}),
      }).items.filter((item) => item.kind === 'line' && item.role.startsWith('diagram-')).length;
    // Its last operation's crease alone, as `made_at === step` drew it; both, from the state before it.
    expect(instructions()).toBe(1);
    expect(instructions(before)).toBe(2);
    const page = foldStepCreaseDiagram(scene.creases, repeated.summary.sheet, step, before);
    expect(
      page.primitives.filter(
        (primitive) => primitive.kind === 'line' && primitive.style === 'valley'
      )
    ).toHaveLength(2);
  });
  /** A square creased with a plus, neither crease's letter given: the import's completion decides them. */
  const PLUS = JSON.stringify({
    vertices_coords: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0.5, 0],
      [1, 0.5],
      [0.5, 1],
      [0, 0.5],
      [0.5, 0.5],
    ],
    edges_vertices: [
      [0, 4],
      [4, 1],
      [1, 5],
      [5, 2],
      [2, 6],
      [6, 3],
      [3, 7],
      [7, 0],
      [4, 8],
      [8, 6],
      [7, 8],
      [8, 5],
    ],
    edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'B', 'B', 'U', 'U', 'U', 'U'],
  });

  /** `pattern` imported after `state` and its first order landed, as Import CP commits it: the step and the states either side. */
  function collapseAfter(calls: Engine, state: number, pattern: string) {
    const opened = landed(
      calls.importCp({ format: 'fold', text: pattern }, { kind: 'after', state })
    );
    const pick = landed(
      calls.importPick(
        opened.import,
        opened.components.map(() => 0)
      )
    );
    calls.releaseImports([opened.import]);
    const acted = landed(calls.stepAction(pick.state));
    return {
      op: pick.op as FoldOp,
      parent: calls.scene(state),
      child: calls.scene(pick.state),
      summary: pick.summary,
      engineAction: acted.action,
    };
  }

  /** Whether the segment a–b lies along `span`. */
  const lies = (span: { from: Point; to: Point }, a: Point, b: Point) =>
    [a, b].every((p) => {
      const d = length(span.from, span.to);
      const off =
        Math.abs(
          (p.x - span.from.x) * (span.to.y - span.from.y) -
            (p.y - span.from.y) * (span.to.x - span.from.x)
        ) / d;
      const t =
        ((p.x - span.from.x) * (span.to.x - span.from.x) +
          (p.y - span.from.y) * (span.to.y - span.from.y)) /
        (d * d);
      return off < 1e-6 && t > -1e-6 && t < 1 + 1e-6;
    });

  /** Every mountain and valley the collapse folds, each under a span of its letter, and the marks the Diagram draws from them. */
  function collapseMarks(collapse: ReturnType<typeof collapseAfter>) {
    // The engine pictures nothing of an import.
    expect(collapse.engineAction).toBeNull();
    const placed = foldStepMarkAction(null, {
      op: collapse.op,
      parent: collapse.parent,
      child: collapse.child,
    });
    expect(placed).not.toBeNull();
    expect(placed!.grip).toBeNull();
    expect(placed!.spans.every((span) => !span.hidden)).toBe(true);
    const folds = collapse.child.creases.filter(
      (crease) => crease.kind === 'fold' && crease.letter !== null
    );
    expect(folds).toHaveLength(4);
    for (const crease of folds) {
      const [a, b] = [
        at(collapse.parent, crease.from.x, crease.from.y),
        at(collapse.parent, crease.to.x, crease.to.y),
      ];
      expect(
        placed!.spans.filter((span) => span.direction === crease.letter && lies(span, a, b))
      ).toHaveLength(1);
    }
    return foldStepPicture(
      {
        shown: collapse.parent,
        own: { scene: collapse.child, step: collapse.summary.step, sheet: collapse.summary.sheet },
        moment: 'before',
        action: placed,
      },
      FOLD_PULL_RENDER
    ).marks;
  }

  it('draws every mountain and valley a collapse folds from the plain sheet as line marks, with no arrow', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const marks = collapseMarks(collapseAfter(calls, sheet, PLUS));
    // A plus folds flat three of one letter and one of the other: the line folded one way whole, the other in two halves.
    const kinds = marks.map((mark) => mark.kind);
    expect(kinds).toHaveLength(3);
    expect(new Set(kinds)).toEqual(new Set(['valley-line', 'mountain-line']));
    expect(marks.every((mark) => mark.imported === 'untouched')).toBe(true);
  });

  it('draws a collapse along creases precreased before it: each existing crease it folds becomes its mountain or valley mark', async () => {
    const calls = await engine();
    let state = landed(calls.sheet(SQUARE_PAPER)).state;
    for (const through of [
      [
        [0, 0.5],
        [1, 0.5],
      ],
      [
        [0.5, 0],
        [0.5, 1],
      ],
    ] as [number, number][][]) {
      const op: FoldOp = {
        kind: 'precrease',
        direction: 'valley',
        line: { via: 'free', through: through as [[number, number], [number, number]] },
        moving: [0.1, 0.1],
        seed: all,
      };
      state = landed(calls.step(state, op)).state;
    }
    const collapse = collapseAfter(calls, state, PLUS);
    // Before the collapse the plus is creased flat: existing creases, no fold yet.
    expect(collapse.parent.creases.filter((crease) => crease.kind === 'fold')).toHaveLength(0);
    const marks = collapseMarks(collapse);
    expect(marks.map((mark) => mark.kind)).toHaveLength(3);
    // After it, nothing more to draw.
    expect(
      foldStepMarkAction(null, { op: collapse.op, parent: collapse.child, child: collapse.child })
    ).toBeNull();
  });

  /** One free-line step of `state`: the paper at `moving` folded, or creased and unfolded, along `through`. */
  function lineStep(
    calls: Engine,
    state: number,
    kind: 'valley' | 'precrease',
    through: [[number, number], [number, number]],
    moving: [number, number]
  ) {
    const line = { via: 'free' as const, through };
    const op: FoldOp =
      kind === 'precrease'
        ? { kind, direction: 'valley', line, moving, seed: all }
        : { kind, line, moving, seed: all };
    return landed(calls.step(state, op)).state;
  }

  /**
   * The square folded in half along its diagonal, bottom left to top right, then in half again: the
   * diagonal one valley fold, whole. A pattern's y runs down, so the sheet's is this upside down.
   */
  const QUARTERED = JSON.stringify({
    vertices_coords: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0.5, 0.5],
    ],
    edges_vertices: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 4],
      [4, 2],
      [1, 4],
      [4, 3],
    ],
    edges_assignment: ['B', 'B', 'B', 'B', 'M', 'V', 'V', 'V'],
  });

  it('draws only what a collapse folds: not a fold the paper has already, which a precrease the collapse drops had cut', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE_PAPER)).state;
    const DIAGONAL: [[number, number], [number, number]] = [
      [0, 0],
      [1, 1],
    ];
    const half = lineStep(calls, sheet, 'valley', DIAGONAL, [0.1, 0.9]);
    // Across both layers of the triangle's corner, so the folded diagonal is in two pieces.
    const creased = lineStep(
      calls,
      half,
      'precrease',
      [
        [0.5, 0],
        [0.25, 0.25],
      ],
      [0.1, 0.05]
    );
    const collapse = collapseAfter(calls, creased, QUARTERED);
    const folds = (scene: FoldScene) => scene.creases.filter((crease) => crease.kind === 'fold');
    const [corner, middle, far] = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.5 },
      { x: 1, y: 1 },
    ];
    expect(folds(collapse.parent)).toHaveLength(2);
    expect(folds(collapse.parent).some((crease) => lies(crease, corner, middle))).toBe(false);
    expect(folds(collapse.child).filter((crease) => lies(crease, corner, middle))).toHaveLength(1);
    const { spans } = foldStepMarkAction(null, collapse)!;
    // The triangle folded in half, on the layer the viewer sees, and nothing along its folded edge.
    expect(spans).toHaveLength(1);
    expect(lies(spans[0]!, middle, { x: 1, y: 0 })).toBe(true);
    expect(spans.some((span) => lies(span, corner, middle) || lies(span, middle, far))).toBe(false);
    // Its crease pattern says the same on the sheet, where the triangle's fold is one through each layer.
    const { step, sheet: outline } = collapse.summary;
    const dates = { step, since: step - 1 };
    const { items } = creasePatternPaperScene(
      { creases: collapseCreases(collapse.parent, collapse.child, dates) },
      { display: FOLD_PANE_DISPLAY_DEFAULT, sheet: outline, ...dates }
    );
    const roles = items.flatMap((item) => (item.kind === 'line' ? [item.role] : []));
    expect(roles.filter((role) => role.startsWith('diagram-'))).toHaveLength(2);
    expect(roles.filter((role) => role === 'mountain' || role === 'valley')).toHaveLength(2);
  });
});
