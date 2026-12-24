/**
 * The arrows of the fold a Fold tool is previewing (`fold/canvas/foldPreviewArrows.ts`
 * says what is asked), by the code that draws them in a diagram: planned and
 * laid as the step's capture lays them (`foldStepCapture.ts`,
 * `foldStepPicture.ts`), on the picture a pull makes of the state it folds
 * from, and drawn as its marks are (`annotationPrimitives.tsx`). So the step
 * committed and pulled has the same arrows, before its layers are spread.
 *
 * Pure: no React, no store, no engine.
 */
import type {
  FoldPreviewArrows,
  FoldPreviewStep,
  LayFoldPreviewArrows,
} from '../../fold/canvas/foldPreviewArrows';
import type { FoldStepNode } from '../../fold/document/foldSequenceDocument';
import type { FoldScene } from '../../fold/engine/foldEngineWire';
import { foldStateFrame } from '../../fold/sequence/foldStateFrame';
import { DIAGRAM_SINK_ARROW_INK } from '../../lib/stepDiagram/diagramInk';
import { EDGE_HOOK_REACH_MM, hookSideOf } from '../../lib/stepDiagram/hookedArrowGeometry';
import type { StepDiagramPrimitive } from '../../lib/stepDiagram/stepDiagramModel';
import { ARROW_KINDS, carryAnnotation, type PicturePoint } from '../annotate/annotationModel';
import { compiledAnnotation, underFlaps } from '../annotate/annotationPrimitives';
import { crossing, under } from '../annotate/behindFlaps';
import { INK_UNITS, mmInPictureUnits } from '../annotate/canvasInk';
import { underPaper } from '../annotate/markUnder';
import { flapsOf } from '../annotate/pictureFlaps';
import type { PictureFlap, PictureLayers } from '../annotate/pictureGeometry';
import { flatScenePicture, type CapturedPicture } from '../capture/captureFolded';
import {
  randomDiagramId,
  type DiagramAnnotationKind,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { constructedFoldOp } from './foldCreaseConstruction';
import { FOLD_PULL_RENDER } from './foldPull';
import { foldStepMarkAction } from './foldStepMarkPlan';
import {
  foldScenePattern,
  foldStepMarks,
  pictureLayers,
  pictureOnState,
  storedFoldMarks,
} from './foldStepPicture';

/** The arrows a step can have: a fold's, a push, a sink's and a pleat's. */
const STEP_ARROWS: ReadonlySet<DiagramAnnotationKind> = new Set([
  ...ARROW_KINDS,
  'push-arrow',
  'white-arrow',
  'pleat-arrow',
]);

/** Lay a previewed step's arrows. */
export const layFoldPreviewArrows: LayFoldPreviewArrows = (step, steps) => {
  const { layers, space } = picturedState(step.parent);
  if (!space) return null;
  const marks = foldPreviewMarks(step, steps);
  if (!marks.some(({ kind }) => STEP_ARROWS.has(kind))) return null;
  return {
    space,
    drawnAt: (ink, ringRadius) => {
      const primitives: StepDiagramPrimitive[] = [];
      const arrows: number[] = [];
      for (const mark of marks) {
        const isArrow = STEP_ARROWS.has(mark.kind);
        if (!isArrow && mark.kind !== 'circle') continue;
        const drawnAs = inProportion(mark, ink, layers);
        const compiled = compiledAnnotation(drawnAs);
        if (compiled?.kind !== 'mark') continue;
        const hidden =
          isArrow && layers ? underPaper(mark, { layers, marks, ink, ringRadius, drawnAs }) : null;
        if (isArrow) arrows.push(primitives.length);
        primitives.push(underFlaps(compiled.primitive, mark, hidden));
      }
      return { primitives, arrows };
    },
  };
};

/** The marks a previewed step will have in a diagram, on its picture before its layers are spread. */
export function foldPreviewMarks(
  { parent, child, op, action, follows }: FoldPreviewStep,
  steps: readonly FoldStepNode[]
): KnownDiagramAnnotation[] {
  const drawnFrom =
    child && follows !== null
      ? constructedFoldOp(steps, follows, op, foldStateFrame(parent), foldStateFrame(child))
      : op;
  const planned = foldStepMarkAction(action, { op: drawnFrom, parent, child });
  if (!planned) return [];
  const { captured } = picturedState(parent);
  const laid = foldStepMarks(
    [planned],
    captured,
    FOLD_PULL_RENDER,
    randomDiagramId,
    undefined,
    parent.subfaces
  );
  return storedFoldMarks(laid, captured, FOLD_PULL_RENDER);
}

/** A state as a pull pictures it. */
interface PicturedState {
  captured: CapturedPicture;
  layers: PictureLayers | null;
  space: FoldPreviewArrows['space'] | null;
}

/** Each state's picture, made once for every step previewed on it. */
const pictured = new WeakMap<FoldScene, PicturedState>();

function picturedState(state: FoldScene): PicturedState {
  const held = pictured.get(state);
  if (held) return held;
  const { side, rotationDeg } = FOLD_PULL_RENDER;
  const captured = flatScenePicture(foldScenePattern(state, side), rotationDeg);
  const made = {
    captured,
    layers: pictureLayers(captured, FOLD_PULL_RENDER),
    space: pictureOnState(captured),
  };
  pictured.set(state, made);
  return made;
}

/**
 * A mark as a picture drawn at `ink` shows it: one a card lays a print length
 * long is as long beside its head on a picture of any size.
 *
 * A sink's arrow, about the point it pushes, its tip as far short of it. And a
 * mountain fold's U round an edge, about the point of the edge it goes round:
 * it reaches out a print length wherever it is drawn, so between the same ends
 * on a larger picture it would be wide and flat.
 */
function inProportion(
  mark: KnownDiagramAnnotation,
  ink: number,
  layers: PictureLayers | null
): KnownDiagramAnnotation {
  const size = ink / INK_UNITS;
  if (mark.kind === 'white-arrow') return sizedAbout(mark, pushedPoint(mark), size);
  if (mark.kind !== 'mountain-arrow' || mark.hook !== true || mark.standsOn || size >= 1)
    return mark;
  return sizedAbout(mark, edgeGoneRound(mark, layers), size);
}

/** A mark `size` times as large, the point `about` where it was. */
const sizedAbout = (mark: KnownDiagramAnnotation, about: PicturePoint, size: number) =>
  carryAnnotation(mark, {
    point: ([x, y]) => [x + (about[0] - x) * (1 - size), y + (about[1] - y) * (1 - size)],
    mirrors: false,
    turnDeg: 0,
  });

/** The point a sink's arrow pushes: on past its tip, which a card stands short of it (`sinkArrowOf`). */
function pushedPoint({ from, to }: KnownDiagramAnnotation): PicturePoint {
  const on = DIAGRAM_SINK_ARROW_INK.standoff / DIAGRAM_SINK_ARROW_INK.length;
  return [to[0] + (to[0] - from[0]) * on, to[1] + (to[1] - from[1]) * on];
}

/**
 * Where a U round an edge crosses it: out from between its ends, to the end of
 * the flap its tail stands on. Between its ends where that flap goes on past it.
 */
function edgeGoneRound(
  { from, to, bend }: KnownDiagramAnnotation,
  layers: PictureLayers | null
): PicturePoint {
  const middle: PicturePoint = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const width = Math.hypot(dx, dy);
  const flap = layers && flapAt(layers, from);
  if (!flap || !(width > 0)) return middle;
  // Left of its travel as the page shows it, y down, or right.
  const reach = (hookSideOf(bend) * mmInPictureUnits(EDGE_HOOK_REACH_MM)) / width;
  const out: PicturePoint = [middle[0] + dy * reach, middle[1] - dx * reach];
  return endOfFlap(flap, middle, out) ?? middle;
}

/** The flap in front at a point. */
function flapAt(layers: PictureLayers, at: PicturePoint): PictureFlap | null {
  let front: { flap: PictureFlap; order: number } | null = null;
  for (const flap of flapsOf(layers))
    for (const face of flap.faces)
      if (under(face, at, true) && (!front || face.order > front.order))
        front = { flap, order: face.order };
  return front?.flap ?? null;
}

/** Where the way from `a` to `b` first leaves a flap; null where it does not. */
function endOfFlap({ faces }: PictureFlap, a: PicturePoint, b: PicturePoint): PicturePoint | null {
  const at = (share: number): PicturePoint => [
    a[0] + (b[0] - a[0]) * share,
    a[1] + (b[1] - a[1]) * share,
  ];
  const crossed = faces.flatMap(({ ring }) =>
    ring.flatMap((corner, i) => crossing(a, b, corner, ring[(i + 1) % ring.length]!)?.t ?? [])
  );
  let before = 0;
  for (const next of [...crossed.sort((x, y) => x - y), 1]) {
    const between = at((before + next) / 2);
    if (next - before > 1e-9 && !faces.some((face) => under(face, between, true)))
      return at(before);
    before = next;
  }
  return null;
}
