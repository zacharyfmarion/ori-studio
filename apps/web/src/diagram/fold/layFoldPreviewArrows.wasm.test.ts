// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FoldArrowSizes, FoldPreviewStep } from '../../fold/canvas/foldPreviewArrows';
import {
  exampleThrough,
  FOLD_FLOW_AVAILABLE,
  foldFlowBridge,
  openedExample,
  untilFlow,
} from '../../fold/canvas/foldToolFlow.fixtures';
import { initialFoldReaderState, withFoldCursor } from '../../fold/document/foldReaderState';
import {
  createFoldSequence,
  isLockedStep,
  type FoldChoices,
  type FoldOp,
  type FoldSequenceDocument,
  type SheetPoint,
} from '../../fold/document/foldSequenceDocument';
import { foldPreviewWants } from '../../fold/engine/foldEnginePreview';
import { isPlacedFoldScene } from '../../fold/engine/foldEngineWire';
import { createFoldSession, type FoldSession } from '../../fold/session/foldSession';
import { selectFoldCursorNode } from '../../fold/session/foldSessionState';
import { FOLD_SCENE_QUERY, FOLD_STEP_ACTION_QUERY } from '../../fold/session/foldStateQueries';
import i18n from '../../i18n';
import { documentPaperStyleOf } from '../../lib/paper/documentPaperStyle';
import { PT_TO_CSS_PX, type Pen } from '../../lib/paper/paperStyle';
import type { StepDiagramPrimitive } from '../../lib/stepDiagram/stepDiagramModel';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { isArrowKind } from '../annotate/annotationModel';
import { annotationDrawing } from '../annotate/annotationPrimitives';
import { CARD_FRAME_PX } from '../annotate/canvasInk';
import { CANVAS_SIZES } from '../annotate/markUnder';
import {
  DEFAULT_DIAGRAM_STYLE,
  isKnownAnnotation,
  sentStep,
  type DiagramAnnotation,
  type DiagramAnnotationKind,
  type DiagramStep,
} from '../document/diagramDocument';
import { viewGeometry, viewOfStep } from '../zoom/stepView';
import { captureFoldTarget, FOLD_PULL_RENDER, sentFoldStep } from './foldPull';
import { foldPreviewMarks, layFoldPreviewArrows } from './layFoldPreviewArrows';

/**
 * The arrows of a fold a tool previews are those of the step it makes: every
 * step of the example projects made from flat paper, previewed in the real
 * session from the state it folds from, then committed there and pulled into
 * the Diagram. Skipped when the bridge has not been built.
 */
const EXAMPLES = [
  'chain-fish-base-outside-reverse',
  'chain-tuck-turn-fold',
  'closed-squash-on-standing-paper',
  'compound-folds-on-standing-paper',
  'crimp-lines-meet-on-fold',
  'crimp',
  'inside-reverse-nested-pairs',
  'kite-outside-reverse',
  'petal-fold',
  'pleat-on-standing-paper',
  'pockets-on-standing-paper',
  'rabbit-ear-precreased',
  'raise-flap-3d',
  'sinks-on-standing-paper',
  'squash-beside-raised-corner',
  'squash-on-standing-paper',
  'squash-precreased-flap',
  'stacked-reverse-on-standing-paper',
  'swivel-fold',
  'swivel-inside',
  'swivel-on-edge',
  'tuck-under-two-flaps',
];

/** The examples whose steps have more than a fold's own arrows to compare: a squash's push, a crimp's pleat. */
const BESIDE_FOLD_ARROWS: Readonly<Record<string, readonly string[]>> = {
  'compound-folds-on-standing-paper': ['push-arrow'],
  crimp: ['pleat-arrow'],
  'crimp-lines-meet-on-fold': ['pleat-arrow'],
  'petal-fold': ['push-arrow'],
  'squash-beside-raised-corner': ['push-arrow'],
  'squash-precreased-flap': ['push-arrow'],
  'swivel-inside': ['push-arrow'],
  'swivel-on-edge': ['push-arrow'],
};

let session: FoldSession;
const snapshot = () => session.store.getState();
const cursor = () => selectFoldCursorNode(snapshot());

/** A sequence on screen at its last step, or at its sheet. */
async function show(document: FoldSequenceDocument, at: string | null) {
  const reader = initialFoldReaderState(document.id);
  useWorkspaceStore
    .getState()
    .installFoldSequences(
      [{ document, readOnlyRaw: null }],
      at === null ? reader : withFoldCursor(reader, document, at)
    );
  await untilFlow(() => snapshot().cursor === at && cursor().status === 'ok', 'the state');
}

/** A step as a tool previews it on the state on screen; null where that is 3D, or the step has no picture. */
async function previewed(op: FoldOp, choices?: FoldChoices): Promise<FoldPreviewStep | null> {
  const { state } = cursor();
  if (!state || !foldPreviewWants(op).action) return null;
  const parent = await session.query(state, FOLD_SCENE_QUERY);
  if (parent.status !== 'answered') throw new Error('no scene');
  if (isPlacedFoldScene(parent.value)) return null;
  const outcome = await session.preview(op, choices);
  if (outcome.status !== 'landed') throw new Error(`${op.kind}: ${JSON.stringify(outcome)}`);
  // In with the landing, as the canvas reads them on the render that brings it.
  const child = session.peek(outcome.state, FOLD_SCENE_QUERY)!.value;
  const action = session.peek(outcome.state, FOLD_STEP_ACTION_QUERY)!.value;
  if (!action) return null;
  return {
    parent: parent.value,
    child: isPlacedFoldScene(child) ? null : child,
    op,
    action,
    follows: snapshot().cursor,
  };
}

/** The step on screen as a pull adds it, its layers not spread. */
async function pulled(): Promise<DiagramStep> {
  const { sequence, cursor: step } = snapshot();
  const captured = await captureFoldTarget(
    session,
    sequence!.id,
    { kind: 'step', step: step!, moment: 'before' },
    FOLD_PULL_RENDER,
    { t: i18n.t.bind(i18n) }
  );
  const sent = sentFoldStep(captured);
  if (!sent) throw new Error(JSON.stringify(captured).slice(0, 200));
  return sentStep(sent).step;
}

const withoutIds = (marks: readonly DiagramAnnotation[]) =>
  marks.map(({ id: _id, ...mark }) => mark);

/** Every arrow a card can draw a step with. */
const ARROWS: ReadonlySet<StepDiagramPrimitive['kind']> = new Set([
  'fold-arrow',
  'one-way-arrow',
  'path-arrow',
  'push-arrow',
  'white-arrow',
  'pleat-arrow',
]);

/** The sizes a card draws them at. */
const CARD_SIZES: FoldArrowSizes = (() => {
  const { edges, valleyDiagramCreases, mountainDiagramCreases, arrows } =
    documentPaperStyleOf(DEFAULT_DIAGRAM_STYLE);
  const onCard = ({ width, color }: Pen) => ({
    width: (width * PT_TO_CSS_PX) / CARD_FRAME_PX,
    color,
  });
  return {
    ...CANVAS_SIZES,
    pens: {
      edge: onCard(edges),
      valley: onCard(valleyDiagramCreases),
      mountain: onCard(mountainDiagramCreases),
      arrow: onCard(arrows),
    },
  };
})();

/** A pulled step's arrows as its card draws them. */
function drawnOnCard(step: DiagramStep) {
  const { layers } = viewGeometry(viewOfStep(step), {}, DEFAULT_DIAGRAM_STYLE);
  const { primitives } = annotationDrawing(
    step.annotations,
    { width: 1, height: 1 },
    CARD_FRAME_PX,
    DEFAULT_DIAGRAM_STYLE,
    layers
  );
  return primitives.filter(({ kind }) => ARROWS.has(kind));
}

/**
 * A step previewed on the state on screen, then committed there and pulled:
 * the arrows are the same, as laid and as a card draws them. The kinds of the
 * marks it has in the diagram, or null for a step with nothing to compare.
 */
async function comparedMarks(op: FoldOp, choices?: FoldChoices) {
  const shown = await previewed(op, choices);
  if (!shown) return null;
  const { steps } = snapshot().sequence!;
  const marks = foldPreviewMarks(shown, steps);
  const laid = layFoldPreviewArrows(shown, steps);
  const drawn = laid?.drawnAt(CARD_SIZES);
  const committed = await session.commitStep(op, choices);
  expect(committed.status).toBe('committed');
  await untilFlow(() => cursor().status === 'ok', 'the commit');
  const made = await pulled();
  expect(withoutIds(marks), op.kind).toEqual(withoutIds(made.annotations));
  expect(drawn?.arrows.map((i) => drawn.primitives[i]) ?? [], op.kind).toEqual(drawnOnCard(made));
  if (laid) {
    // The picture's top-left corner and its longer side, on the state: a picture rounds them.
    const { x, y } = boxOf(shown.parent.subfaces.flatMap(({ polygon }) => polygon));
    const { origin, unit } = laid.space;
    expect(origin.x).toBeCloseTo(x[0], 5);
    expect(origin.y).toBeCloseTo(y[1], 5);
    expect(unit).toBeCloseTo(Math.max(x[1] - x[0], y[1] - y[0]), 5);
  }
  return made.annotations.filter(isKnownAnnotation).map(({ kind }) => kind);
}

/** The least and the greatest of the points' coordinates. */
function boxOf(points: readonly { x: number; y: number }[]) {
  const span = (values: number[]) => [Math.min(...values), Math.max(...values)] as const;
  return { x: span(points.map(({ x }) => x)), y: span(points.map(({ y }) => y)) };
}

describe.skipIf(!FOLD_FLOW_AVAILABLE)('a previewed fold’s arrows, over the real engine', () => {
  beforeEach(async () => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime: await foldFlowBridge(),
    });
    session.retain();
  });

  afterEach(() => session.dispose());

  it.each(EXAMPLES)('%s: the arrows each step has once made and pulled', async (name) => {
    const example = openedExample(`${name}.osf`);
    const compared: DiagramAnnotationKind[][] = [];
    for (const step of example.steps) {
      if (isLockedStep(step)) throw new Error(`${name}: ${step.id} is locked`);
      await show(exampleThrough(example, step.parent), step.parent);
      const kinds = await comparedMarks(step.op, step.choices);
      if (kinds) compared.push(kinds);
    }
    expect(compared.length).toBeGreaterThan(0);
    const beside = (['push-arrow', 'white-arrow', 'pleat-arrow'] as const).filter((kind) =>
      compared.flat().includes(kind)
    );
    expect(beside).toEqual(BESIDE_FOLD_ARROWS[name] ?? []);
  });

  it('pushes a sink on flat paper with the solid arrow its card has', async () => {
    // The example sinks a model stood up; the same sink on the model it stood up from.
    const example = openedExample('sinks-on-standing-paper.osf');
    const [flat, , sink] = example.steps;
    if (!flat || !sink || isLockedStep(sink) || sink.op.kind !== 'open-sink')
      throw new Error('the sink');
    await show(exampleThrough(example, flat.id), flat.id);
    expect(await comparedMarks(sink.op)).toContain('white-arrow');
  });

  it('draws a fold that runs an earlier crease on through more layers from the references the crease was made by', async () => {
    await show(createFoldSequence(), null);
    const point = (...at: SheetPoint) => ({ kind: 'point', at }) as const;
    const edge = (a: SheetPoint, b: SheetPoint) => ({ kind: 'edge', a, b }) as const;
    // The square folded in half, its top brought down over its bottom.
    await comparedMarks({
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0, 0.5],
          [1, 0.5],
        ],
      },
      moving: [0.5, 0.75],
      seed: { scope: 'all' },
    });
    // The top layer creased alone: two points of its free edge onto the lines from that edge's ends to the middle.
    const line = {
      via: 'axiom',
      axiom: 6,
      inputs: [point(0.2, 1), edge([0, 1], [0.5, 0.5]), point(0.8, 1), edge([1, 1], [0.5, 0.5])],
    } as const;
    const roots = await session.withCursor((engine, at) => engine.axiomCandidates(at, line));
    if (roots.status !== 'answered' || roots.value.status !== 'ok') throw new Error('no roots');
    const level = roots.value.candidates.find(({ line: { n } }) => Math.abs(n[1]) > 0.999);
    const creased = await comparedMarks(
      {
        kind: 'precrease',
        direction: 'valley',
        line,
        seed: { scope: 'depth', at: [0.5, 0.95], layers: 1 },
      },
      { root: level!.line }
    );
    // Then both layers folded along it.
    const folded = await comparedMarks({
      kind: 'valley',
      line: { via: 'crease', at: [0.4, 0.9] },
      moving: [0.5, 0.95],
      seed: { scope: 'all' },
    });
    expect(creased?.filter(isArrowKind)).toEqual(['fold-unfold-arrow', 'fold-unfold-arrow']);
    // As many: drawn from the crease clicked alone, it would have one.
    expect(folded?.filter(isArrowKind)).toEqual(['valley-arrow', 'valley-arrow']);
  });
});
