/**
 * Where a Fold step's marks go on the Diagram's picture of it, by the
 * conventions of published diagrams (Yoshizawa–Randlett, as Lang's
 * diagramming conventions set them out), from what the step names: the
 * engine's picture of the step (`FoldActionGeometry`) — its line, the spans
 * of it the moving paper is creased along, an arrow from a grip on the
 * moving paper to where it lands — with its arrow placed by the references
 * the step was made from, and the points it names circled.
 *
 * - **Through two points** (O1), a segment: the two points circled and the
 *   line between them say it all; no arrow. A segment's ends are otherwise
 *   left uncircled (owner, 2026-10-20).
 * - **Point onto point** (O2): both points circled, the arrow from the one
 *   that moves to the one it lands on.
 * - **Two points onto two lines** (O6): one arrow per alignment, with both
 *   its endpoints circled on the picture before the fold. A fully precreased
 *   line keeps the engine's single arrow.
 * - **Line onto line** (O3): the arrow from the line that moves to the one
 *   it lands on. Lines that meet — a bisector — take it halfway along the
 *   shorter of the two edges brought together, as far out from the corner
 *   as the edges allow; parallel lines take it from one to the other, as
 *   long as an arrow between them can be.
 * - **A rabbit ear** draws every crease it folds: the three valley folds
 *   along the bisectors and the short mountain fold to the edge, each in
 *   its own line, read off the states either side of it
 *   ({@link stepFoldedCreases}), and the arrow of the flap swung over, from
 *   the ear's tip to where the fold lays it.
 * - **A petal fold, a squash and a swivel** draw every crease they fold the
 *   same way, where the engine's picture names one line of several: a
 *   petal's hinge and the two kite creases its sides fold in along, a
 *   squash's crease on each layer and its spine, a swivel's creases meeting
 *   at its vertex — each in its own line. Their arrows, and a squash's
 *   push, are the engine's (owner, 2026-12-16: a squash keeps its push
 *   beside its arrow).
 * - **A crimp** draws both of its lines, the mountain and the valley, where
 *   the engine's picture names the first alone, under the engine's pleat
 *   arrow across the two. The spine between them, which a crimp turns the
 *   other way, is the paper's folded edge and takes no line
 *   ({@link stepFoldedCreases}, `turned`).
 * - **A pinch, or a precrease of a segment of its line,** draws its crease
 *   as the engine does, and the rest of its line across the paper it folds
 *   dotted ({@link uncreasedStretches}): the fold is made across the paper
 *   and pressed only at the mark.
 * - **A collapse** — a crease pattern imported folded — has no picture of
 *   the engine's: it draws every crease it folds the same way, each mountain
 *   and valley in its own line, and no arrow ({@link collapseAction}). The
 *   pattern holds the folds the paper had already, too: those take no line.
 * - **An open or a closed sink** draws its push and tones the paper it
 *   pushes in, as Kato's and Kamiya's diagrams do (`sunkArea`), and nothing
 *   else (owner, 2026-12-16): the tone's edge is where it sinks, so no line,
 *   and the push says the move, so no fold arrow. An unsink, pulled rather
 *   than pushed, keeps the engine's picture.
 * - **A reverse fold,** inside or outside, draws its line and its fold
 *   arrow, and no push, as Kamiya's key and his diagrams draw one (owner,
 *   2026-12-16: "follow how kamiya does it"): the arrow says the move. One
 *   the engine gives no fold arrow keeps its push, so that no step is left
 *   without one.
 *
 * A sink's push is the Solid Arrow (`solidPush`), as Kamiya pushes a sink
 * with his solid "push paper in" (owner, 2026-12-17: the Solid Arrow tool's
 * own arrow, not a look of the push arrow's); any other push is Lang's
 * fishtail, as the Fold pane and Annotate's tool draw it.
 *
 * Anything else keeps the engine's picture. Every point is in the scene
 * frame of the state the step folds from — the picture's, before it is
 * posed — as the engine's are.
 *
 * Pure: no React, no store, no engine.
 */

import {
  alongLine,
  applyIsometry,
  insideConvex,
  invertIsometry,
  lineThrough,
  sideOf,
} from '../../fold/canvas/foldCanvasGeometry';
import { compose } from '../../fold/repeat/repeatGeometry';
import type { FoldOp, FoldRef, SheetPoint } from '../../fold/document/foldSequenceDocument';
import type {
  FoldActionGeometry,
  FoldGrip,
  FoldLetter,
  FoldLineSpan,
  FoldScene,
  FoldSceneCrease,
} from '../../fold/engine/foldEngineWire';
import {
  foldStateFrame,
  ringContains,
  sheetToScene,
  type FoldStateFrame,
} from '../../fold/sequence/foldStateFrame';
import type { Point } from '../../lib/geometry';
import {
  entirelyPrecreased,
  HAIRLINE,
  stretchesBetween,
  uncoveredStretches,
  type Ends,
  type Stretch,
} from './foldCreaseCoverage';
import { sunkArea, type FoldSunkArea } from './foldSunkArea';

/** A point a step's picture circles, and how many layers lie over it as the viewer sees them. */
export interface FoldStepRing {
  at: Point;
  behind: number;
}

/** The engine's picture of a step, as the Diagram draws its marks: its arrow placed, the points it names circled. */
export interface FoldStepAction extends FoldActionGeometry {
  /** O6 moves two points along the same fold. Each has its own fold arrow. */
  secondGrip?: FoldGrip;
  /** In the scene frame, as the rest; none when it names no point. */
  rings?: readonly FoldStepRing[];
  /**
   * A partial precrease's fold where it is not creased: the stretches of its
   * whole line across the paper it folds that the viewer sees, outside the
   * crease ({@link uncreasedStretches}). In the scene frame; none for any
   * other step.
   */
  uncreased?: readonly { from: Point; to: Point }[];
  /**
   * An open or a closed sink's pushed-in paper, toned on its picture
   * ({@link sunkArea}). In the scene frame; none for any other step.
   */
  sunk?: FoldSunkArea;
  /** Its push drawn as the Solid Arrow, as a sink's is; unsaid, as Lang's fishtail push arrow. */
  solidPush?: true;
}

/** What a step's marks are placed by: its stored operation, and the states either side of it. */
export interface FoldStepMarkContext {
  /** Null for a step a newer build made, whose references this build cannot read. */
  op: FoldOp | null;
  /** The state the step folds from: the frame its picture is drawn in. */
  parent: FoldScene;
  /** The state it lands, when known: what a rabbit ear's creases and an arrow's landed cover are read from. */
  child?: FoldScene | null;
}

/** Below this, in sheet units, two points are one and a length is none. */
const EPSILON = 1e-7;

const toPoint = ([x, y]: readonly [number, number]): Point => ({ x, y });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (v: Point): Point | null => {
  const length = Math.hypot(v.x, v.y);
  return length > EPSILON ? { x: v.x / length, y: v.y / length } : null;
};
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
/** The point `t` of the way from `a` to `b`: each end exactly, at 0 and 1. */
const between = (a: Point, b: Point, t: number): Point =>
  t === 1 ? b : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
/** A stretch of a segment, as a segment. */
const cutOf = ({ from, to }: Ends, [start, end]: Stretch): Ends => ({
  from: between(from, to, start),
  to: between(from, to, end),
});
const along = (from: Point, direction: Point, by: number): Point => ({
  x: from.x + direction.x * by,
  y: from.y + direction.y * by,
});

/**
 * The steps drawn by every crease they fold, read off the states either side (see the module docs), every form
 * of each: and what each does with a crease folded before that it turns the other way ({@link stepFoldedCreases}).
 */
const DRAWN_BY_FOLDED_CREASES: ReadonlyMap<FoldOp['kind'], TurnedCreases> = new Map([
  ['rabbit-ear', 'drawn'],
  ['petal', 'drawn'],
  ['squash', 'drawn'],
  ['swivel', 'drawn'],
  ['crimp', 'left-out'],
]);

/**
 * What a step's marks are drawn from: the engine's picture of it placed by
 * its references ({@link foldStepAction}), or for a collapse, which the engine
 * draws none of, the creases it folds ({@link collapseAction}); null for a
 * step that brings no marks — a turn, a rotation, a sheet.
 */
export function foldStepMarkAction(
  action: FoldActionGeometry | null,
  context: FoldStepMarkContext
): FoldStepAction | null {
  if (action) return foldStepAction(action, context);
  if ((context.op?.kind === 'cp-jump' || context.op?.kind === 'collapse') && context.child) {
    return collapseAction(context.parent, context.child);
  }
  return null;
}

/**
 * A collapse's picture: every crease it folds, as the state it folds from
 * shows it ({@link stepFoldedCreases}) — the mountain and valley folds the
 * reader collapses the paper along, existing precreases among them, and not
 * those of its pattern the paper is folded along already.
 * No line of its own and no arrow; null when it folds nothing new.
 */
export function collapseAction(parent: FoldScene, child: FoldScene): FoldStepAction | null {
  const spans = stepFoldedCreases(parent, child);
  if (spans.length === 0) return null;
  return {
    kind: 'fold',
    direction: spans[0]!.direction ?? 'valley',
    line: null,
    spans,
    moving: [],
    grip: null,
  };
}

/** `action` with its marks placed by the step's own references (see the module docs). */
export function foldStepAction(
  action: FoldActionGeometry,
  context: FoldStepMarkContext
): FoldStepAction {
  const { op, parent } = context;
  if (!op) return action;
  const frame = foldStateFrame(parent);
  let placed: FoldStepAction = action;
  const turned = DRAWN_BY_FOLDED_CREASES.get(op.kind);
  if (turned && context.child) {
    const creases = stepFoldedCreases(parent, context.child, turned);
    if (creases.length > 0) placed = { ...placed, spans: creases };
  }
  if (op.kind === 'rabbit-ear' && context.child) {
    const swung = earSwung(op.corners, frame, parent, context.child);
    if (swung) placed = { ...placed, grip: swung };
  }
  if (
    (op.kind === 'valley' || op.kind === 'mountain' || op.kind === 'precrease') &&
    op.line.via === 'axiom'
  ) {
    placed = axiomPlaced(placed, op, frame, context);
  }
  // A pinch alone: a segment is the crease it says, with no rest drawn.
  if (op.kind === 'precrease' && op.extent?.kind === 'pinch') {
    const uncreased = uncreasedStretches(action, parent);
    if (uncreased.length > 0) placed = { ...placed, uncreased };
  }
  // A sink: its push, solid, and its pushed-in paper toned. A sink the engine gives no push keeps its picture, so
  // that no step is left without marks.
  if ((op.kind === 'open-sink' || op.kind === 'closed-sink') && action.push) {
    const sunk = sunkArea(action, parent);
    placed = {
      ...placed,
      line: null,
      spans: [],
      grip: null,
      solidPush: true,
      ...(sunk ? { sunk } : {}),
    };
  }
  // A reverse fold: its line and its fold arrow, which says the move, and no push. One with no fold arrow keeps
  // its push.
  if (
    (op.kind === 'inside-reverse' || op.kind === 'outside-reverse') &&
    placed.grip &&
    placed.push
  ) {
    const { push: _saidByTheArrow, ...rest } = placed;
    placed = rest;
  }
  return placed;
}

/**
 * A partial precrease's fold line where it is not creased, as diagrams draw
 * a pinch — the fold made across the paper, pressed only at the mark: its
 * whole line, read off the state it folds from, along each stack of layers
 * whose top one the fold moves — the paper it folds, as the viewer sees it,
 * as the engine's spans are — less the stretch it creases (the engine's
 * line, the extent's).
 */
export function uncreasedStretches(
  action: FoldActionGeometry,
  parent: FoldScene
): { from: Point; to: Point }[] {
  if (!action.line) return [];
  const [a, b] = action.line;
  const length = distance(a, b);
  const direction = unit({ x: b.x - a.x, y: b.y - a.y });
  if (!direction) return [];
  const moving = new Set(action.moving);
  const seen: [number, number][] = [];
  for (const { polygon, faces_top_to_bottom: stack } of parent.subfaces) {
    const top = stack[0];
    const id = top === undefined ? undefined : parent.lineage[top]?.id;
    if (id === undefined || !moving.has(id)) continue;
    const through = clippedAlong(polygon, a, direction);
    if (through) seen.push(through);
  }
  seen.sort((x, y) => x[0] - y[0]);
  const stretches: { from: Point; to: Point }[] = [];
  const keep = (lo: number, hi: number) => {
    if (hi - lo > 1e-6)
      stretches.push({ from: along(a, direction, lo), to: along(a, direction, hi) });
  };
  let run: [number, number] | null = null;
  const flush = () => {
    if (!run) return;
    // Less the crease, from 0 to its length along the line.
    keep(run[0], Math.min(run[1], 0));
    keep(Math.max(run[0], length), run[1]);
  };
  for (const [lo, hi] of seen) {
    if (run && lo <= run[1] + 1e-9) run[1] = Math.max(run[1], hi);
    else {
      flush();
      run = [lo, hi];
    }
  }
  flush();
  return stretches;
}

/** Where the line through `origin` the way `direction` runs crosses a convex polygon, along it; null when it misses. */
function clippedAlong(
  polygon: readonly Point[],
  origin: Point,
  direction: Point
): [number, number] | null {
  let [lo, hi] = [-Infinity, Infinity];
  // Each edge's inside, as the polygon winds: the side its centroid is on.
  const centroid = polygon.reduce(
    (sum, p) => ({ x: sum.x + p.x / polygon.length, y: sum.y + p.y / polygon.length }),
    { x: 0, y: 0 }
  );
  for (const [index, p] of polygon.entries()) {
    const q = polygon[(index + 1) % polygon.length]!;
    const normal = { x: -(q.y - p.y), y: q.x - p.x };
    const inward = Math.sign(dot(normal, { x: centroid.x - p.x, y: centroid.y - p.y }));
    if (inward === 0) continue;
    // inward · (origin + t·direction − p) ≥ 0
    const start = inward * dot(normal, { x: origin.x - p.x, y: origin.y - p.y });
    const rate = inward * dot(normal, direction);
    if (Math.abs(rate) < 1e-12) {
      if (start < -1e-12) return null;
      continue;
    }
    const t = -start / rate;
    if (rate > 0) lo = Math.max(lo, t);
    else hi = Math.min(hi, t);
  }
  return hi - lo > 1e-9 ? [lo, hi] : null;
}

/**
 * A rabbit ear's arrow: the ear's tip — the corner of the triangle the ear
 * is made from, the one the fold carries farthest; its ridge, a valley fold,
 * runs to it — swung over to where the fold lays it, the flap's motion as
 * diagrams draw it. Null when the states do not say.
 */
function earSwung(
  corners: readonly [SheetPoint, SheetPoint, SheetPoint],
  frame: FoldStateFrame,
  parent: FoldScene,
  child: FoldScene
): FoldGrip | null {
  const landedFrame = foldStateFrame(child);
  // The state it lands, in the frame of the one before: the views differ by the model's turn at most.
  const toParent = compose(parent.view_transform, invertIsometry(child.view_transform));
  let tip: { corner: SheetPoint; at: Point; image: Point; landed: Point; moved: number } | null =
    null;
  for (const corner of corners) {
    const [at, landed] = [scenePoint(frame, corner), scenePoint(landedFrame, corner)];
    if (!at || !landed) continue;
    const image = applyIsometry(toParent, landed);
    const moved = distance(at, image);
    if (moved > EPSILON && (!tip || moved > tip.moved)) tip = { corner, at, image, landed, moved };
  }
  if (!tip) return null;
  return {
    at: tip.at,
    image: tip.image,
    hidden_at: layersOver(parent, frame, tip.corner, tip.at),
    hidden_image: landedCover(child, tip.corner, tip.landed),
  };
}

/** `action` with `rings` added, none twice. */
function withRings(action: FoldStepAction, rings: readonly FoldStepRing[]): FoldStepAction {
  const all = [...(action.rings ?? [])];
  for (const ring of rings)
    if (!all.some((had) => distance(had.at, ring.at) < 1e-6)) all.push(ring);
  return all.length > 0 ? { ...action, rings: all } : action;
}

/** The arrow and the circles of a plain fold or a precrease whose line an axiom located. */
function axiomPlaced(
  action: FoldStepAction,
  op: Extract<FoldOp, { kind: 'valley' | 'mountain' | 'precrease' }>,
  frame: FoldStateFrame,
  { parent, child }: FoldStepMarkContext
): FoldStepAction {
  if (op.line.via !== 'axiom') return action;
  const fold = action.line ? lineThrough(action.line[0], action.line[1]) : null;
  if (!fold) return action;
  const { axiom, inputs } = op.line;
  // Through two points, a segment: the two points circled and the line between them; an arrow would add nothing.
  if (axiom === 1 && op.kind === 'precrease' && op.extent?.kind === 'segment') {
    const points = inputs.flatMap((input) => {
      if (input.kind === 'edge') return [];
      const at = scenePoint(frame, input.at);
      return at ? [{ at, behind: layersOver(parent, frame, input.at, at) }] : [];
    });
    return withRings({ ...action, grip: null }, points);
  }
  // Which side of the line moves: the engine's grip is on the moving paper; the op's own moving point otherwise.
  const movingPoint = action.grip?.at ?? (op.moving ? scenePoint(frame, op.moving) : null);
  const moving = movingPoint ? Math.sign(sideOf(fold, movingPoint)) : 0;
  const precrease = op.kind === 'precrease';
  const grip = (at: Point, sheet: SheetPoint | null, image: Point): FoldGrip => ({
    at,
    image,
    hidden_at: sheet ? layersOver(parent, frame, sheet, at) : 0,
    // A precrease unfolds again: nothing lands.
    hidden_image: precrease || !child || !sheet ? null : landedCover(child, sheet, image),
  });
  if (axiom === 2) {
    const placed = pointOntoPoint(inputs, frame, fold, moving);
    if (!placed) return action;
    const { mover, target } = placed;
    return withRings(
      { ...action, grip: grip(mover.scene, mover.sheet, target.scene) },
      [mover, target].map(({ scene, sheet }) => ({
        at: scene,
        behind: layersOver(parent, frame, sheet, scene),
      }))
    );
  }
  if (axiom === 3) {
    // A segment's arrow crosses the line where it is creased.
    const extent = op.kind === 'precrease' && op.extent ? action.line : null;
    const placed = lineOntoLine(inputs, frame, fold, moving, extent);
    return placed ? { ...action, grip: grip(placed.at, placed.sheet, placed.image) } : action;
  }
  if (axiom === 6) {
    if (child && entirelyPrecreased(parent, child)) return action;
    const grips: FoldGrip[] = [];
    const rings: FoldStepRing[] = [];
    // Axiom order is point, line, point, line. Reflect in the chosen root:
    // the landing need not be the nearest point of the target line.
    for (const slot of [0, 2]) {
      const point = inputs[slot];
      const edge = placedSegment(frame, inputs[slot + 1]);
      if (!point || point.kind === 'edge' || !edge) return action;
      const at = scenePoint(frame, point.at);
      if (!at) return action;
      const image = reflect(fold, at);
      const alongEdge = dot({ x: image.x - edge.a.x, y: image.y - edge.a.y }, edge.direction);
      const target = sheetAlong(edge, alongEdge);
      rings.push(
        { at, behind: layersOver(parent, frame, point.at, at) },
        { at: image, behind: layersOver(parent, frame, target, image) }
      );
      // Swap can move the line onto the point, independently for each pair.
      grips.push(
        moving && Math.sign(sideOf(fold, at)) !== moving
          ? grip(image, target, at)
          : grip(at, point.at, image)
      );
    }
    return withRings({ ...action, grip: grips[0]!, secondGrip: grips[1]! }, rings);
  }
  return action;
}

/**
 * The point `by` of the stretch `lo`–`hi` an arrow can start from: its
 * middle, or — for a crease of part of the line, `extent` its ends — the
 * middle of the part whose arrow crosses the fold line within it, where
 * there is one. `foot(by)` is where the arrow from `by` crosses the line,
 * along it (`alongLine`), linear in `by`.
 */
function startAlong(
  lo: number,
  hi: number,
  foot: (by: number) => number,
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  extent: readonly [Point, Point] | null
): number {
  const middle = (lo + hi) / 2;
  if (!extent) return middle;
  const [f0, f1] = [foot(lo), foot(hi)];
  if (!(Math.abs(f1 - f0) > EPSILON)) return middle;
  const [e0, e1] = extent.map((end) => alongLine(fold, end)).sort((a, b) => a - b) as [
    number,
    number,
  ];
  const [x0, x1] = [Math.max(Math.min(f0, f1), e0), Math.min(Math.max(f0, f1), e1)];
  if (!(x1 - x0 > EPSILON)) return middle;
  return lo + ((hi - lo) * ((x0 + x1) / 2 - f0)) / (f1 - f0);
}

/** A reference point where the state shows it, and the sheet point it is. */
interface PlacedPoint {
  scene: Point;
  sheet: SheetPoint;
}

function scenePoint(frame: FoldStateFrame, sheet: SheetPoint): Point | null {
  const at = sheetToScene(frame, sheet);
  return at ? toPoint(at) : null;
}

/** O2's two points where the state shows them, the one on the moving side first. */
function pointOntoPoint(
  inputs: readonly FoldRef[],
  frame: FoldStateFrame,
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  moving: number
): { mover: PlacedPoint; target: PlacedPoint } | null {
  const [p, q] = inputs;
  if (!p || !q || p.kind === 'edge' || q.kind === 'edge') return null;
  const [P, Q] = [scenePoint(frame, p.at), scenePoint(frame, q.at)];
  if (!P || !Q || distance(P, Q) < EPSILON) return null;
  const first = { scene: P, sheet: p.at };
  const second = { scene: Q, sheet: q.at };
  const qMoves =
    moving !== 0 && Math.sign(sideOf(fold, Q)) === moving && Math.sign(sideOf(fold, P)) !== moving;
  return qMoves ? { mover: second, target: first } : { mover: first, target: second };
}

/** One of O3's lines where the state shows it: an edge or a crease, by its ends. */
interface PlacedSegment {
  a: Point;
  b: Point;
  sheet: readonly [SheetPoint, SheetPoint];
  direction: Point;
  length: number;
}

function placedSegment(frame: FoldStateFrame, ref: FoldRef | undefined): PlacedSegment | null {
  if (!ref || ref.kind !== 'edge') return null;
  const [a, b] = [scenePoint(frame, ref.a), scenePoint(frame, ref.b)];
  if (!a || !b) return null;
  const direction = unit({ x: b.x - a.x, y: b.y - a.y });
  return direction ? { a, b, sheet: [ref.a, ref.b], direction, length: distance(a, b) } : null;
}

/** The sheet point `by` along a placed segment from its first end, its two ends' map being affine along it. */
function sheetAlong(segment: PlacedSegment, by: number): SheetPoint {
  const t = by / segment.length;
  const [a, b] = segment.sheet;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function reflect(fold: NonNullable<ReturnType<typeof lineThrough>>, p: Point): Point {
  const s = sideOf(fold, p);
  return { x: p.x - 2 * s * fold.n[0], y: p.y - 2 * s * fold.n[1] };
}

function reflectDirection(fold: NonNullable<ReturnType<typeof lineThrough>>, v: Point): Point {
  const s = v.x * fold.n[0] + v.y * fold.n[1];
  return { x: v.x - 2 * s * fold.n[0], y: v.y - 2 * s * fold.n[1] };
}

/**
 * O3's arrow: from a point of the line that moves to where the fold puts it
 * on the other. Lines that meet: halfway along the stretch both edges cover
 * out from where they meet — for two edges from one corner, halfway along
 * the shorter. Parallel lines: from one to the other, halfway along the
 * stretch they face each other. A crease of part of the line, `extent` its
 * ends, takes its arrow across that part where it can.
 */
function lineOntoLine(
  inputs: readonly FoldRef[],
  frame: FoldStateFrame,
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  moving: number,
  extent: readonly [Point, Point] | null
): { at: Point; image: Point; sheet: SheetPoint } | null {
  const lines = [placedSegment(frame, inputs[0]), placedSegment(frame, inputs[1])];
  const [first, second] = lines;
  if (!first || !second) return null;
  const onMovingSide = (p: Point) => moving === 0 || Math.sign(sideOf(fold, p)) === moving;
  const cross = first.direction.x * second.direction.y - first.direction.y * second.direction.x;
  if (Math.abs(cross) < 1e-6) {
    // Parallel: the stretch of the moving line facing the other one's image.
    for (const [mover, target] of [
      [first, second],
      [second, first],
    ] as const) {
      const middle = along(mover.a, mover.direction, mover.length / 2);
      if (!onMovingSide(middle)) continue;
      const images = [reflect(fold, target.a), reflect(fold, target.b)].map((p) =>
        dot({ x: p.x - mover.a.x, y: p.y - mover.a.y }, mover.direction)
      );
      const lo = Math.max(0, Math.min(...images));
      const hi = Math.min(mover.length, Math.max(...images));
      if (!(hi - lo > EPSILON)) continue;
      const by = startAlong(
        lo,
        hi,
        (t) => alongLine(fold, along(mover.a, mover.direction, t)),
        fold,
        extent
      );
      const at = along(mover.a, mover.direction, by);
      return { at, image: reflect(fold, at), sheet: sheetAlong(mover, by) };
    }
    return null;
  }
  // Meeting at a corner: each ray of each line out from it, paired with its image along the other.
  const t =
    ((second.a.x - first.a.x) * second.direction.y -
      (second.a.y - first.a.y) * second.direction.x) /
    cross;
  const corner = along(first.a, first.direction, t);
  const reach = (segment: PlacedSegment, direction: Point): [number, number] | null => {
    const ends = [segment.a, segment.b].map((p) =>
      dot({ x: p.x - corner.x, y: p.y - corner.y }, direction)
    );
    const lo = Math.max(0, Math.min(...ends));
    const hi = Math.max(...ends);
    return hi - lo > EPSILON ? [lo, hi] : null;
  };
  let best: { by: number; out: Point; back: Point; mover: PlacedSegment; covered: number } | null =
    null;
  for (const [mover, target] of [
    [first, second],
    [second, first],
  ] as const) {
    for (const sign of [1, -1]) {
      const out = { x: mover.direction.x * sign, y: mover.direction.y * sign };
      const own = reach(mover, out);
      if (!own || !onMovingSide(along(corner, out, (own[0] + own[1]) / 2))) continue;
      const back = reflectDirection(fold, out);
      // The image of the ray must run along the other line.
      if (Math.abs(dot(back, target.direction)) < 1 - 1e-6) continue;
      const other = reach(target, back);
      if (!other) continue;
      const [lo, hi] = [Math.max(own[0], other[0]), Math.min(own[1], other[1])];
      if (!(hi - lo > EPSILON) || (best && best.covered >= hi - lo)) continue;
      const by = startAlong(lo, hi, (t) => alongLine(fold, along(corner, out, t)), fold, extent);
      best = { by, out, back, mover, covered: hi - lo };
    }
  }
  if (!best) return null;
  const at = along(corner, best.out, best.by);
  const fromStart = dot(
    { x: at.x - best.mover.a.x, y: at.y - best.mover.a.y },
    best.mover.direction
  );
  return { at, image: along(corner, best.back, best.by), sheet: sheetAlong(best.mover, fromStart) };
}

/** The face holding a sheet point in a state's frame, or −1 off the paper. */
function faceOf(frame: FoldStateFrame, sheet: SheetPoint): number {
  return frame.faces.findIndex((face) => ringContains(face.sheet, sheet));
}

/**
 * How many layers lie over a sheet point at the scene point `at`, as the
 * viewer sees them: over the highest of the faces holding it — a corner or
 * the middle of the sheet is a vertex of many, all folded to one place; 0
 * when none can say.
 */
function layersOver(scene: FoldScene, frame: FoldStateFrame, sheet: SheetPoint, at: Point): number {
  const faces = frame.faces.flatMap((face, index) =>
    ringContains(face.sheet, sheet) ? [index] : []
  );
  let over = Infinity;
  for (const cell of scene.subfaces) {
    if (!insideConvex(cell.polygon, at, 1e-9)) continue;
    for (const face of faces) {
      const depth = cell.faces_top_to_bottom.indexOf(face);
      if (depth >= 0) over = Math.min(over, depth);
    }
  }
  return Number.isFinite(over) ? over : 0;
}

/** How many layers lie over a sheet point where a fold lands it at `image`, in the state it lands; null unless it lands there. */
function landedCover(child: FoldScene, sheet: SheetPoint, image: Point): number | null {
  const frame = foldStateFrame(child);
  const face = faceOf(frame, sheet);
  const transform = face < 0 ? undefined : child.face_transforms[face];
  if (!transform) return null;
  const landed = applyIsometry(transform, { x: sheet[0], y: sheet[1] });
  if (distance(landed, image) > 1e-6) return null;
  return layersOver(child, frame, sheet, image);
}

/**
 * What becomes of a crease folded before that a step folds the other way: drawn, as a
 * swivel's ridge is, in its new letter; or left out, as the spine between a crimp's two
 * lines is, which lies along the paper's folded edge.
 */
export type TurnedCreases = 'drawn' | 'left-out';

/** A crease's letter on the paper's other side. */
const OTHER_LETTER: Record<FoldLetter, FoldLetter> = { valley: 'mountain', mountain: 'valley' };

/** A crease folded in its state, by its letter. */
const isFolded = (crease: FoldSceneCrease): crease is FoldSceneCrease & { letter: FoldLetter } =>
  crease.kind === 'fold' && crease.letter !== null;

/**
 * Every crease a step folds, as the state it folds from shows it: each crease
 * folded in the state it lands that was not folded — flat, or not there — in
 * the state before, where that state puts it, in the letter the viewer sees
 * (a face showing its back shows a crease's other letter), and only where
 * the viewer sees it: a stretch a layer covers is not drawn. Read off the
 * two states' scenes, so a fold along creases precreased before — a rabbit
 * ear's bisectors, often — is drawn whole, not only along the crease it
 * made. Read by the stretch, not the crease: the two states can cut one
 * fold into different pieces, as where a precrease that met it is dropped; a
 * crease can be new for part of its length; and one that crosses folds of
 * the state before lies there in as many places. One folded before the other
 * way is `turned`'s.
 */
export function stepFoldedCreases(
  parent: FoldScene,
  child: FoldScene,
  turned: TurnedCreases = 'drawn'
): FoldLineSpan[] {
  const state = boxedState(parent);
  const folded = parent.creases.filter(isFolded);
  const spans: FoldLineSpan[] = [];
  for (const crease of child.creases) {
    if (!isFolded(crease)) continue;
    // Folded before, the same way: not this step's.
    const before = folded.filter(({ letter }) => letter === crease.letter || turned === 'left-out');
    for (const stretch of uncoveredStretches(crease, before, HAIRLINE)) {
      const fresh = cutOf(crease, stretch);
      for (const piece of stretchesBetween(fresh, folded, HAIRLINE)) {
        for (const { frontUp, ...seen } of seenStretches(state, cutOf(fresh, piece))) {
          const direction = frontUp ? crease.letter : OTHER_LETTER[crease.letter];
          spans.push({ ...seen, direction, hidden: false });
        }
      }
    }
  }
  // A speck is no line: what is left of a crease that ends just past a fold of the state before.
  return joinedSpans(spans).filter(({ from, to }) => distance(from, to) > HAIRLINE);
}

/** A box: its least x and y, its greatest. */
type Box = readonly [number, number, number, number];

/**
 * How far a box reaches past what it bounds: more than a point's tolerance
 * on a face's ring (`ringContains`), so a point a face holds is always in
 * its box, and a stretch that meets a stack always meets its box.
 */
const BOX_PAD = 1e-4;

function boxOf(points: readonly (readonly [number, number])[]): Box {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [minX - BOX_PAD, minY - BOX_PAD, maxX + BOX_PAD, maxY + BOX_PAD];
}

const inBox = ([minX, minY, maxX, maxY]: Box, x: number, y: number) =>
  x >= minX && x <= maxX && y >= minY && y <= maxY;

/**
 * A state with its faces boxed on the sheet and its stacks in the scene, so
 * a point or a stretch is tested only against those it can touch: a
 * collapse reads every crease of a pattern against a sheet precreased into
 * as many faces. Finds what the unboxed tests find, in the same order.
 */
interface BoxedState {
  scene: FoldScene;
  frame: FoldStateFrame;
  faces: Box[];
  stacks: { box: Box; edges: Ends[] }[];
}

function boxedState(scene: FoldScene): BoxedState {
  const frame = foldStateFrame(scene);
  return {
    scene,
    frame,
    faces: frame.faces.map((face) => boxOf(face.sheet)),
    stacks: scene.subfaces.map(({ polygon }) => ({
      box: boxOf(polygon.map(({ x, y }) => [x, y] as const)),
      edges: polygon.map((from, index) => ({ from, to: polygon[(index + 1) % polygon.length]! })),
    })),
  };
}

/** {@link faceOf}, through the boxes. */
function boxedFaceOf(state: BoxedState, sheet: SheetPoint): number {
  return state.frame.faces.findIndex(
    (face, index) =>
      inBox(state.faces[index]!, sheet[0], sheet[1]) && ringContains(face.sheet, sheet)
  );
}

/** Whether the segment a–b of the sheet covers c–d: c and d both on it. */
function covers(a: Point, b: Point, c: Point, d: Point): boolean {
  const length = distance(a, b);
  if (!(length > EPSILON)) return false;
  const on = (p: Point) => {
    const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (length * length);
    const off = Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / length;
    return off < 1e-6 && t > -1e-6 && t < 1 + 1e-6;
  };
  return on(c) && on(d);
}

/** A stretch of a crease the viewer sees, where the state puts it, and which side of its paper they see it on. */
interface SeenStretch extends Ends {
  frontUp: boolean;
}

/**
 * What the viewer sees of `segment`, a segment of the sheet no fold of the
 * state crosses, in order along it: split where it crosses the edge of a
 * stack of layers, each stretch seen where its paper is on top beside the
 * stretch's middle, on either side of it — a crease lies where two faces
 * meet, or across a flat crease's two. So a crease a layer covers only part
 * of — a swivel's on the layer behind, past where the layer in front ends —
 * is behind only there, and one along the paper's folded edge is seen on the
 * layer in front.
 */
function seenStretches(state: BoxedState, segment: Ends): SeenStretch[] {
  const { scene } = state;
  const length = distance(segment.from, segment.to);
  if (!(length > EPSILON)) return [];
  const middle = between(segment.from, segment.to, 0.5);
  const holding = boxedFaceOf(state, [middle.x, middle.y]);
  const transform = holding < 0 ? undefined : scene.face_transforms[holding];
  if (!transform) return [];
  const placed: Ends = {
    from: applyIsometry(transform, segment.from),
    to: applyIsometry(transform, segment.to),
  };
  const span = boxOf([
    [placed.from.x, placed.from.y],
    [placed.to.x, placed.to.y],
  ]);
  const edges = state.stacks
    .filter(
      ({ box }) => box[0] <= span[2] && span[0] <= box[2] && box[1] <= span[3] && span[1] <= box[3]
    )
    .flatMap((stack) => stack.edges);
  const normal = {
    x: -(segment.to.y - segment.from.y) / length,
    y: (segment.to.x - segment.from.x) / length,
  };
  const step = Math.min(1e-4, length / 8);
  /** Whether the paper on top beside the point `t` along it has its front up; null where that is another layer. */
  const seenAt = (t: number): boolean | null => {
    const on = between(segment.from, segment.to, t);
    for (const side of [step, -step]) {
      const sheet: SheetPoint = [on.x + normal.x * side, on.y + normal.y * side];
      const face = boxedFaceOf(state, sheet);
      const own = face < 0 ? undefined : scene.face_transforms[face];
      if (!own) continue;
      const at = applyIsometry(own, { x: sheet[0], y: sheet[1] });
      const cell = scene.subfaces.find(
        (each, index) =>
          inBox(state.stacks[index]!.box, at.x, at.y) && insideConvex(each.polygon, at, 1e-12)
      );
      if (cell?.faces_top_to_bottom[0] === face) return scene.faces[face]!.front_up;
    }
    return null;
  };
  const stretches: { start: number; end: number; frontUp: boolean | null }[] = [];
  for (const [start, end] of stretchesBetween(placed, edges)) {
    // A stretch shorter than a feature is where two cuts are one.
    if ((end - start) * length < 1e-6) continue;
    const frontUp = seenAt((start + end) / 2);
    const last = stretches.at(-1);
    if (last && last.frontUp === frontUp) last.end = end;
    else stretches.push({ start: last ? last.end : start, end, frontUp });
  }
  return stretches.flatMap(({ start, end, frontUp }) =>
    frontUp === null ? [] : [{ ...cutOf(placed, [start, end]), frontUp }]
  );
}

/**
 * The seen stretches as lines to draw: those that lie end to end on one line
 * in one letter joined into one, and one along another drawn once.
 */
function joinedSpans(spans: readonly FoldLineSpan[]): FoldLineSpan[] {
  const lines: FoldLineSpan[] = [];
  for (const span of spans) {
    if (lines.some((had) => covers(had.from, had.to, span.from, span.to))) continue;
    const joined = lines.findIndex(
      (had) => had.direction === span.direction && endToEnd(had, span)
    );
    if (joined < 0) {
      lines.push({ ...span });
      continue;
    }
    lines[joined] = joinedLine(lines[joined]!, span);
  }
  return lines;
}

/** Whether two spans lie on one line and share an end. */
function endToEnd(a: FoldLineSpan, b: FoldLineSpan): boolean {
  const line = lineThrough(a.from, a.to);
  if (!line || Math.abs(sideOf(line, b.from)) > 1e-6 || Math.abs(sideOf(line, b.to)) > 1e-6)
    return false;
  return [a.from, a.to].some((p) => [b.from, b.to].some((q) => distance(p, q) < 1e-6));
}

/** Two spans end to end on one line, as one: from the end of one the other does not share, to the other's. */
function joinedLine(a: FoldLineSpan, b: FoldLineSpan): FoldLineSpan {
  const ends = [a.from, a.to, b.from, b.to];
  let [from, to] = [a.from, a.to];
  let longest = -1;
  for (const p of ends) {
    for (const q of ends) {
      const d = distance(p, q);
      if (d > longest) [longest, from, to] = [d, p, q];
    }
  }
  return { ...a, from, to };
}
