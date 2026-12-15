/**
 * Shift's angle steps for a line (implementation-plans/annotate-angle-steps.md):
 * a line drawn, or a line's end Select drags, held to the ways a diagram is
 * drawn in — every 22.5° from the paper, and straight on along any line its
 * start lies on — its end landing exactly where that way meets a line or a
 * point. ⌘ (Ctrl) with Shift, or the Snap switch off, keeps the way and lands
 * on nothing.
 *
 * Pure: no DOM, no store.
 */
import type { IndexedSegment } from '../../cp-workspace/picking/lineHitIndex';
import {
  drawnInPerspective,
  posedRenderOf,
  type DiagramAnnotationKind,
  type DiagramStep,
} from '../document/diagramDocument';
import type { PlacedPoint, SnapContext } from './annotateSnap';
import type { PicturePoint } from './annotationModel';
import { PICTURE_POINT_EPSILON } from './pictureGeometry';
import { linesThrough, nearestTarget, pictureSnapCandidates, type SnapTarget } from './pictureSnap';

/** A sixteenth of a turn: the step Edit's Angle Restricted Line takes by default. */
export const ANGLE_STEP_DEG = 22.5;

const STEPS = Math.round(360 / ANGLE_STEP_DEG);

/** A line this near a step replaces it, so a line drawn on from one follows it exactly. */
const SAME_WAY_SIN = Math.sin((1 * Math.PI) / 180);

/**
 * How near the way a line is held to a point lies on it, as a share of the
 * snap radius: about a screen px, as the radius is about fifteen.
 */
const ON_THE_WAY = 1 / 16;

/** How a line held by Shift found its way: one of the steps, or straight on along a line through its start. */
export type AngleStepWay = 'step' | 'straight-on';

/** Where a line's end held by Shift lands, and how its way was found. */
export interface SteppedEnd extends PlacedPoint {
  way: AngleStepWay;
}

/** A unit direction, and how it was found. */
interface Way {
  d: PicturePoint;
  way: AngleStepWay;
}

/**
 * Whether Shift holds a mark of `kind` to the steps as it is drawn, and as
 * Select drags its end: every line. Not an arrow, drawn where it is drawn
 * (decision 9), nor a mark with Shift steps of its own — a right angle's 45°,
 * an eye's 15° — nor equal divisions, laid on a line. A switch, so a new kind
 * has to say.
 */
export function takesAngleSteps(kind: DiagramAnnotationKind): boolean {
  switch (kind) {
    case 'valley-line':
    case 'mountain-line':
    case 'hidden-line':
    case 'uncreased-line':
    case 'solid-line':
      return true;
    case 'valley-arrow':
    case 'mountain-arrow':
    case 'fold-unfold-arrow':
    case 'pleat-arrow':
    case 'push-arrow':
    case 'white-arrow':
    case 'turn-over':
    case 'rotate':
    case 'label':
    case 'circle':
    case 'star':
    case 'right-angle':
    case 'callout':
    case 'angle-mark':
    case 'divisions':
    case 'close-up':
    case 'zoom':
    case 'eye':
    case 'oval':
    case 'rectangle':
    case 'x-ray':
      return false;
  }
}

/**
 * The way the steps start from on a step's picture, in degrees clockwise from
 * the page's +x (y down, as the picture's units run): the paper's own +x as
 * the picture draws it. A crease pattern and a flat fold are drawn mirrored
 * first, if at all, then turned clockwise by the step's turn
 * (`creasePatternScene`, `flatScenePicture`, `foldScenePattern`), and a
 * mirror takes every 22.5° onto another, so the steps are the turn's. A
 * picture with no paper to read the way from — through a camera (3D,
 * Simulated, a flat fold drawn in perspective), an upload, a References
 * card, its sheet upright already — steps from the page's.
 */
export function paperTurnOf(step: DiagramStep): number {
  const render = posedRenderOf(step.source);
  if (!render) return 0;
  switch (render.mode) {
    case 'crease-pattern':
      return render.rotationDeg;
    case 'folded-flat':
      return drawnInPerspective(render) ? 0 : render.rotationDeg;
    case 'folded-3d':
    case 'simulated':
    case 'defox':
      return 0;
  }
}

/**
 * Where Shift puts the end of a line from `start`, the pointer at `pointer`:
 * on the way nearest the pointer's — one of the steps from the paper
 * ({@link paperTurnOf}), or straight on along a line `start` lies on, or with
 * Select along the line itself (`own`, its end as Select took hold of it) —
 * as far along it as the pointer is, or exactly where it meets a line or a
 * point within the snap radius. `free` (⌘ held), or the switch off, keeps the
 * way and lands on nothing. `ignore` is the annotation in hand.
 */
export function steppedEnd(
  context: SnapContext,
  start: PicturePoint,
  pointer: PicturePoint,
  { free, ignore, own }: { free: boolean; ignore?: string; own?: PicturePoint }
): SteppedEnd {
  const dx = pointer[0] - start[0];
  const dy = pointer[1] - start[1];
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return { at: pointer, target: null, way: 'step' };
  let best: Way | null = null;
  let bestDot = -Infinity;
  for (const candidate of waysFrom(context, start, { ignore, own })) {
    const dot = (candidate.d[0] * dx + candidate.d[1] * dy) / length;
    if (dot > bestDot) {
      best = candidate;
      bestDot = dot;
    }
  }
  // Sixteen steps round: one is always within 11.25° of the pointer.
  const { d, way } = best!;
  const far = dx * d[0] + dy * d[1];
  const along: PicturePoint = [start[0] + d[0] * far, start[1] + d[1] * far];
  if (!context.enabled || free) return { at: along, target: null, way };
  const target = landing(context, start, d, along, far, ignore);
  return target ? { at: target.at, target, way } : { at: along, target: null, way };
}

/**
 * The ways a line from `start` can be held to: the sixteen steps, each a
 * line through `start` replaces when it runs within 1° of it, and straight on
 * either way along every line through `start` — the line itself among them
 * when Select drags its end (`own`) — that runs along no step.
 */
function waysFrom(
  context: SnapContext,
  start: PicturePoint,
  { ignore, own }: { ignore?: string; own?: PicturePoint }
): Way[] {
  const turn = (paperTurnOf(context.step) * Math.PI) / 180;
  const ways: Way[] = Array.from({ length: STEPS }, (_, k) => {
    const angle = turn + (k * 2 * Math.PI) / STEPS;
    return { d: [Math.cos(angle), Math.sin(angle)], way: 'step' };
  });
  const lines: IndexedSegment[] = linesThrough(
    context.step,
    context.assets,
    start,
    onTheWay(context),
    {
      annotations: context.annotations,
      ignore,
      style: context.style,
    }
  );
  if (own) {
    lines.push({ id: -1, a: { x: start[0], y: start[1] }, b: { x: own[0], y: own[1] } });
  }
  for (const { a, b } of lines) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(length > PICTURE_POINT_EPSILON)) continue;
    for (const sense of [1, -1]) {
      const d: PicturePoint = [(sense * (b.x - a.x)) / length, (sense * (b.y - a.y)) / length];
      const step = ways.find(
        (candidate) =>
          candidate.way === 'step' &&
          candidate.d[0] * d[0] + candidate.d[1] * d[1] > 0 &&
          Math.abs(candidate.d[0] * d[1] - candidate.d[1] * d[0]) <= SAME_WAY_SIN
      );
      if (step) step.d = d;
      else ways.push({ d, way: 'straight-on' });
    }
  }
  return ways;
}

/**
 * What the end of a line from `start` held to `d` lands on, `along` the
 * point the pointer gives on it, `far` along: what ordinary snapping would
 * land on near there (`pictureSnap.ts`), the line in hand crossing the
 * picture's lines and the drawn ones, that lies on the way ahead of `start`.
 */
function landing(
  context: SnapContext,
  start: PicturePoint,
  d: PicturePoint,
  along: PicturePoint,
  far: number,
  ignore: string | undefined
): SnapTarget | null {
  const { radius } = context;
  const reach = far + 2 * radius;
  const line: IndexedSegment = {
    id: -1,
    a: { x: start[0], y: start[1] },
    b: { x: start[0] + d[0] * reach, y: start[1] + d[1] * reach },
  };
  const off = onTheWay(context);
  const onIt = pictureSnapCandidates(context.step, context.assets, along, radius, {
    annotations: context.annotations,
    ignore,
    style: context.style,
    through: line,
  }).filter(({ at }) => {
    const x = at[0] - start[0];
    const y = at[1] - start[1];
    return x * d[0] + y * d[1] > PICTURE_POINT_EPSILON && Math.abs(x * d[1] - y * d[0]) <= off;
  });
  return nearestTarget(onIt, along, radius);
}

/** How near a point lies to a way, or a line to a start, to be on it, in picture units. */
function onTheWay({ radius }: SnapContext): number {
  return Math.max(radius * ON_THE_WAY, 2 * PICTURE_POINT_EPSILON);
}
