/**
 * Insert's re-seat (`implementation-plans/fold-insert-step.md`, "Re-seating
 * stored points"). A step folded again under an inserted step names its
 * paper, its faces and its creases by sheet points. A point that lay inside
 * one face before can lie on the inserted crease now, where it names no one
 * face and the engine refuses it, so each such point is moved off it, onto
 * paper it named before.
 *
 * Three passes, over sheet segments — the inserted step's creases
 * ({@link insertedOf}), several where it was made on folded paper:
 *
 * 1. **Refine**, against the faces of the state the step landed before:
 *    - each axiom edge an inserted crease cuts between its ends is cut to
 *      its longer half, an edge one face still holds whole;
 *    - each stored layer order (Adjust order's and Collapse's `orderJson`,
 *      the completion, a pleat leg's completion) is recorded again on the
 *      faces the inserted creases cut: each cut face named by its parts, and
 *      each pair kept for every pair of parts that still overlap. A part
 *      keeps its face's pose and overlap is read where the parts lie, so a
 *      3D Collapse's order, its pairs in one plane, is recorded again the
 *      same way; left as stored it would no longer land, its witnesses on
 *      the crease.
 * 2. **Move**: each other point within {@link REBASE_ON} of an inserted
 *    crease, where the new parent's faces are cut along it, moves by its
 *    role (`mapFoldOpPoints`). Paper and a witness go to the middle of the
 *    larger part of the face that held them; a crease point goes along its
 *    crease to the middle of its longer part. Points that place a line are
 *    left, as is an Import CP's own pattern.
 * 3. **Reopen**: a reverse fold's or crimp's stored opening, where an
 *    inserted crease cut a face of its upper block, is chosen again among
 *    the openings the engine offers on the new parent, by the paper it
 *    raised (`foldReseatOpening.ts`): the larger part can be the piece that
 *    no longer moves. Only for a step that landed before, from the opening
 *    as stored. The one chosen replaces the witnesses the move pass left;
 *    with none chosen, they stay as it left them.
 *
 * A crease mark (a pinch, a partial precrease) cuts no face, so a point on
 * one never moves. Synchronous over the engine's calls, with states as
 * handles, so a worker can run it in one call.
 */
import { distanceToSegment } from '../../cp-workspace/picking/lineHitIndex';
import type { Point } from '../../lib/geometry';
import {
  chordOfConvex,
  clipConvex,
  flipLine,
  lineThrough,
  pointOnLine,
  polygonArea,
  polygonCentroid,
  sideOf,
  toPair,
  toPoint,
} from '../canvas/foldCanvasGeometry';
import {
  foldOpSteps,
  type FoldChoices,
  type FoldCompletionChoice,
  type FoldFaceOrder,
  type FoldModelLine,
  type FoldOp,
  type FoldPleatPlacement,
  type FoldRepeatOp,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import type { FoldCreasePose, FoldVec3 } from '../engine/foldEngineSpatialWire';
import type { RepeatSegment } from '../repeat/repeatGeometry';
import { dot, frontOf, placePoint, type RepeatPose } from '../repeat/repeatPose';
import { posesRepeatState, type RepeatCrease, type RepeatState } from '../repeat/repeatState';
import {
  mapFoldOpEdges,
  mapFoldOpPoints,
  readWitnessOrder,
  type FoldPointVisitor,
  type FoldWitnessOrder,
} from './foldOpPoints';
import { reseatFoldOpening } from './foldReseatOpening';
import { faceHolding } from './foldSameStep';

/** How near a stored point lies to an inserted crease to be on it: the engine's TOL. */
export const REBASE_ON = 1e-6;

/**
 * The creases the step that landed `state` made, as sheet segments: those of
 * its face graph (the border left out) and its crease marks, made after
 * `step − foldOpSteps(op)`. One segment for a line across flat paper; one per
 * layer it crossed on folded paper; the marks of a partial precrease.
 */
export function insertedOf(
  engine: FoldEngineCalls,
  state: number,
  op: Pick<FoldOp, 'kind'> | FoldRepeatOp
): RepeatSegment[] {
  const poses = engine.poses(state);
  const since = poses.step - foldOpSteps(op);
  return [
    ...poses.creases
      .filter((crease) => crease.kind !== 'border' && crease.made_at > since)
      .map((crease) => ({ a: crease.from, b: crease.to })),
    ...poses.marks
      .filter((mark) => mark.made_at > since)
      .map((mark) => ({ a: mark.from, b: mark.to })),
  ];
}

/**
 * A step to re-seat: its op and choices as stored; the inserted creases; the
 * states it landed from and on before the insert (null where there is none,
 * as for a step that was broken), and its parent now.
 */
export interface FoldReseatInput {
  op: FoldOp;
  choices?: FoldChoices;
  inserted: readonly RepeatSegment[];
  oldParent: number | null;
  oldResult: number | null;
  newParent: number;
}

/**
 * The step re-seated, with what was done:
 *
 * - `moved`: points moved off an inserted crease;
 * - `cut`: axiom edges cut to a half;
 * - `refined`: stored layer orders recorded again (each `orderJson` or
 *   completion once);
 * - `left`: points that name paper, a face or a crease (`paper`, `witness`,
 *   `crease`) on an inserted crease that cuts the new parent's faces, which
 *   no rule could move: in no old face, on no old crease, or on a crease
 *   that runs along the inserted one. The engine is likely to refuse them;
 * - `reopened`: 1 where the stored opening was chosen again, else 0. Its
 *   witnesses then count as neither moved nor left.
 */
export interface FoldReseated {
  op: FoldOp;
  choices?: FoldChoices;
  moved: number;
  cut: number;
  refined: number;
  left: number;
  reopened: number;
}

/** How near a crease's ends lie to an inserted line for the crease to run along it. */
const ALONG = 1e-7;
/** How far past a crease's ends, as a part of its length, a point is still on it. */
const EXTENT = 1e-9;
/** How far past an inserted line a face's vertices reach, on both sides, for the line to cut it. */
const SPLIT = 1e-9;
/** A crease whose ends lie this alike on a line runs along it. */
const PARALLEL = 1e-12;
/** Two parts' fronts this near parallel lie in parallel planes. */
const FRONTS = 1e-9;
/** How far apart two parts' planes may lie, and how far each is shrunk, to overlap. */
const PLANE = 1e-6;
/** The least area a part or an overlap has. */
const AREA = 1e-12;

/** An inserted crease, and where the new parent's faces are cut along its line. */
interface Cut {
  segment: RepeatSegment;
  line: FoldModelLine;
  /** Whether the new parent's face graph has a crease along the line at sheet point `p`. */
  creased(p: Point): boolean;
}

/** A face, or a part of one an inserted crease cut, named by a sheet point inside it. */
interface Part {
  ring: readonly Point[];
  pose: RepeatPose;
  at: SheetPoint;
}

/**
 * `input`'s step with every stored point it names that lies on an inserted
 * crease moved off it, and its stored opening chosen again where an inserted
 * crease cut its paper (see the module notes). A Repeat comes back as it is:
 * its entries are folded on states of their own. Reads only the states it
 * needs, each once.
 */
export function reseatFoldStep(
  engine: FoldEngineCalls & FoldEngineCompoundCalls,
  input: FoldReseatInput
): FoldReseated {
  const { op, choices } = input;
  const unchanged: FoldReseated = {
    op,
    choices,
    moved: 0,
    cut: 0,
    refined: 0,
    left: 0,
    reopened: 0,
  };
  if (op.kind === 'repeat') return unchanged;
  const newPoses = once(() => engine.poses(input.newParent));
  const parentCreases = once(() => newPoses().creases.filter((crease) => crease.kind !== 'border'));
  const cuts = input.inserted.flatMap((segment): Cut[] => {
    const line = lineThrough(segment.a, segment.b);
    return line ? [{ segment, line, creased: creasedAlong(line, parentCreases) }] : [];
  });
  if (cuts.length === 0) return unchanged;
  const oldResult = stateOf(engine, input.oldResult);
  const oldParent = stateOf(engine, input.oldParent);

  // The refine pass reads the faces of the old result; without one, it is not
  // run (as the witness spike's `refineStep`), and only the move pass is.
  let next: FoldOp = op;
  let nextChoices = choices;
  let cut = 0;
  let refined = 0;
  if (oldResult) {
    next = mapFoldOpEdges(next, (edge) => {
      const ends = cutEdge(toPoint(edge.a), toPoint(edge.b), cuts);
      if (!ends) return undefined;
      cut += 1;
      return { ...edge, a: toPair(ends[0]), b: toPair(ends[1]) };
    }).op;
    const refine = (order: FoldWitnessOrder) => refinedOrder(order, oldResult(), cuts);
    if (next.kind === 'adjust-order' || next.kind === 'collapse') {
      const orderJson = refinedOrderJson(next.orderJson, refine);
      if (orderJson !== next.orderJson) {
        next = { ...next, orderJson };
        refined += 1;
      }
    }
    // The first leg's completion names faces of the state between the legs,
    // which no handle here holds; it is refined against the old result's,
    // exact where the second leg leaves those faces where they lay.
    if (next.kind === 'pleat' && next.resolved) {
      const leg = (placement: FoldPleatPlacement): FoldPleatPlacement => {
        const completion = placement.completion && refinedCompletion(placement.completion, refine);
        if (!completion || completion === placement.completion) return placement;
        refined += 1;
        return { ...placement, completion };
      };
      const [first, second] = next.resolved;
      const resolved = [leg(first), leg(second)] as const;
      if (resolved[0] !== first || resolved[1] !== second) next = { ...next, resolved };
    }
    if (nextChoices?.completion) {
      const completion = refinedCompletion(nextChoices.completion, refine);
      if (completion !== nextChoices.completion) {
        nextChoices = { ...nextChoices, completion };
        refined += 1;
      }
    }
  }

  // The move pass leaves the orders the refine pass owns: `order` points and
  // every completion's witnesses. A stored opening's witnesses move as paper,
  // counted apart: the reopen pass may replace them.
  const holders = [oldResult, oldParent].filter(isReader);
  const creaseHolders = [oldParent, oldResult].filter(isReader);
  const points = { moved: 0, left: 0 };
  const witnesses = { moved: 0, left: 0 };
  const visit: FoldPointVisitor = (point, path, role) => {
    if (role === 'order' || path.includes('.completion.')) return undefined;
    if (role === 'line' || role === 'import-order') return undefined;
    const p = toPoint(point);
    const on = cuts.filter(
      (c) => distanceToSegment(p.x, p.y, c.segment.a, c.segment.b) <= REBASE_ON && c.creased(p)
    );
    if (on.length === 0) return undefined;
    const count = path.includes('.opening[') ? witnesses : points;
    const to = role === 'crease' ? alongCrease(p, on, creaseHolders) : intoFace(p, on, holders);
    if (!to || (to.x === p.x && to.y === p.y)) {
      count.left += 1;
      return undefined;
    }
    count.moved += 1;
    return toPair(to);
  };
  const reseated = mapFoldOpPoints(next, nextChoices, visit);

  // Only a step that landed before took the opening it stores, which is read
  // as stored. Chosen again, it replaces the witnesses as moved, whose moves
  // then count for nothing; kept, they stay as the move pass left them.
  const opening =
    oldParent && oldResult && input.oldParent !== null
      ? reseatFoldOpening(engine, {
          stored: op,
          op: reseated.op,
          choices,
          oldParent: { handle: input.oldParent, read: oldParent },
          newParent: { handle: input.newParent, read: once(() => posesRepeatState(newPoses())) },
          cuts: (ring) => cuts.some((c) => cutsRing(ring, c)),
        })
      : null;
  if (opening?.status === 'reopened' && reseated.choices) {
    return {
      op: reseated.op,
      choices: { ...reseated.choices, opening: opening.opening },
      moved: points.moved,
      cut,
      refined,
      left: points.left,
      reopened: 1,
    };
  }
  return {
    op: reseated.op,
    choices: reseated.choices,
    moved: points.moved + witnesses.moved,
    cut,
    refined,
    left: points.left + witnesses.left,
    reopened: 0,
  };
}

/**
 * Whether the new parent's face graph has a crease along `line` (both ends
 * within 1e-7 of it) that holds sheet point `p` between its ends, as a part
 * of its length within 1e-9. The point is projected onto the crease, not
 * tested against its line: a point the engine counts on the crease can lie
 * up to its TOL off it, more than `segmentParameter` allows. Its creases are
 * read once, at the first question.
 */
function creasedAlong(
  line: FoldModelLine,
  creases: () => readonly FoldCreasePose[]
): (p: Point) => boolean {
  let along: readonly FoldCreasePose[] | undefined;
  return (p) => {
    along ??= creases().filter(
      (c) => Math.abs(sideOf(line, c.from)) <= ALONG && Math.abs(sideOf(line, c.to)) <= ALONG
    );
    return along.some((c) => {
      const ex = c.to.x - c.from.x,
        ey = c.to.y - c.from.y,
        length2 = ex * ex + ey * ey;
      if (length2 < 1e-24) return false;
      const t = ((p.x - c.from.x) * ex + (p.y - c.from.y) * ey) / length2;
      return t > -EXTENT && t < 1 + EXTENT;
    });
  };
}

/**
 * An axiom edge `a`–`b` with each inserted crease that crosses it between
 * its ends — both more than {@link REBASE_ON} off the line, the crossing on
 * the inserted segment and cut in the new parent — cut there to its longer
 * half, in turn; null when none does.
 */
function cutEdge(a: Point, b: Point, cuts: readonly Cut[]): [Point, Point] | null {
  let from = a,
    to = b,
    changed = false;
  for (const c of cuts) {
    const sa = sideOf(c.line, from),
      sb = sideOf(c.line, to);
    if (!(Math.abs(sa) > REBASE_ON && Math.abs(sb) > REBASE_ON && sa * sb < 0)) continue;
    const t = sa / (sa - sb);
    const m = { x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) };
    if (distanceToSegment(m.x, m.y, c.segment.a, c.segment.b) > REBASE_ON || !c.creased(m))
      continue;
    if (t >= 0.5) to = m;
    else from = m;
    changed = true;
  }
  return changed ? [from, to] : null;
}

/** A stored `orderJson` refined; the same string when it is not a witness order or nothing changed. */
function refinedOrderJson(
  orderJson: string,
  refine: (order: FoldWitnessOrder) => FoldWitnessOrder | null
): string {
  const read = readWitnessOrder(orderJson);
  const order = read && refine(read.order);
  return read && order
    ? JSON.stringify({ ...read.json, faces: order.faces, orders: order.orders })
    : orderJson;
}

/** A completion refined; the same object when nothing changed. */
function refinedCompletion(
  completion: FoldCompletionChoice,
  refine: (order: FoldWitnessOrder) => FoldWitnessOrder | null
): FoldCompletionChoice {
  const order = refine(completion);
  return order ? { ...completion, faces: order.faces, orders: order.orders } : completion;
}

/**
 * A witness order over the faces of `result` recorded again on the faces
 * the inserted creases cut. Each face is the one of `result` holding its
 * witness; one the creases cut is named by each of its parts (by the part's
 * centroid), and each pair of the order is kept for every pair of parts that
 * still overlap — of two uncut faces, as it was. Nothing moves, so each part
 * lies where its face lay, on the same side of every other. Faces are
 * numbered again by first use, as the engine numbers them. Null when no face
 * is cut, or when the order names a face `result` does not hold or lists no
 * such face: it is left as it was.
 */
function refinedOrder(
  order: FoldWitnessOrder,
  result: RepeatState,
  cuts: readonly Cut[]
): FoldWitnessOrder | null {
  const parts: Part[][] = [];
  let anyCut = false;
  for (const witness of order.faces) {
    const face = faceHolding(result, toPoint(witness));
    if (!face) return null;
    const rings = cutRings(face.ring, cuts);
    if (rings) anyCut = true;
    parts.push(
      rings
        ? rings.map((ring) => ({ ring, pose: face.pose, at: toPair(polygonCentroid(ring)) }))
        : [{ ring: face.ring, pose: face.pose, at: witness }]
    );
  }
  if (!anyCut) return null;
  const faces: SheetPoint[] = [];
  const numbers = new Map<string, number>();
  const numbered = (f: number, i: number): number => {
    const key = `${f}:${i}`;
    let k = numbers.get(key);
    if (k === undefined) {
      k = faces.length;
      numbers.set(key, k);
      faces.push(parts[f]![i]!.at);
    }
    return k;
  };
  const orders: FoldFaceOrder[] = [];
  for (const [f, g, side] of order.orders) {
    const ofF = parts[f],
      ofG = parts[g];
    if (!ofF || !ofG) return null;
    const whole = ofF.length === 1 && ofG.length === 1;
    for (let i = 0; i < ofF.length; i++)
      for (let j = 0; j < ofG.length; j++)
        if (whole || partsOverlap(ofF[i]!, ofG[j]!))
          orders.push([numbered(f, i), numbered(g, j), side]);
  }
  return { faces, orders };
}

/**
 * The parts the inserted creases cut a face's ring into, by each line in
 * turn; null when none cuts it. A line cuts a ring with vertices more than
 * 1e-9 beyond it on both sides, where the middle of its chord is creased in
 * the new parent. Parts of no area are dropped.
 */
function cutRings(ring: readonly Point[], cuts: readonly Cut[]): (readonly Point[])[] | null {
  let rings: (readonly Point[])[] = [ring];
  let cutAny = false;
  for (const c of cuts) {
    rings = rings.flatMap((part) => {
      if (!cutsRing(part, c)) return [part];
      cutAny = true;
      return [clipConvex(part, c.line, 1), clipConvex(part, c.line, -1)].filter(
        (piece) => piece.length >= 3 && polygonArea(piece) > AREA
      );
    });
  }
  return cutAny ? rings : null;
}

function cutsRing(ring: readonly Point[], c: Cut): boolean {
  const sides = ring.map((v) => sideOf(c.line, v));
  if (!(Math.max(...sides) > SPLIT && Math.min(...sides) < -SPLIT)) return false;
  const chord = chordOfConvex(ring, c.line);
  return chord !== null && c.creased(pointOnLine(c.line, (chord[0] + chord[1]) / 2));
}

/**
 * Whether two parts overlap where they lie: their fronts parallel within
 * 1e-9, their planes at most 1e-6 apart, and what both hold, each shrunk by
 * 1e-6, of more than 1e-12 area. Read in the first part's plane.
 */
function partsOverlap(a: Part, b: Part): boolean {
  const front = frontOf(a.pose);
  if (Math.abs(Math.abs(dot(front, frontOf(b.pose))) - 1) > FRONTS) return false;
  const placedA = a.ring.map((v) => placePoint(a.pose, v)),
    placedB = b.ring.map((v) => placePoint(b.pose, v));
  const [a0] = placedA,
    [b0] = placedB;
  if (!a0 || !b0) return false;
  if (Math.abs(dot(front, [b0[0] - a0[0], b0[1] - a0[1], b0[2] - a0[2]])) > PLANE) return false;
  const u: FoldVec3 = [a.pose[0], a.pose[4], a.pose[8]],
    w: FoldVec3 = [a.pose[1], a.pose[5], a.pose[9]];
  const flat = (q: FoldVec3): Point => ({ x: dot(q, u), y: dot(q, w) });
  const ringA = placedA.map(flat),
    ringB = placedB.map(flat);
  let common: Point[] = ringA;
  for (const edge of [...shrunk(ringA, PLANE), ...shrunk(ringB, PLANE)]) {
    common = clipConvex(common, edge, 1);
    if (common.length < 3) return false;
  }
  return polygonArea(common) > AREA;
}

/**
 * A convex ring's edges as lines facing its inside, each moved `margin`
 * inward: what lies on the positive side of all of them is the ring shrunk
 * by `margin`. The inside is the side its centroid lies on, either winding.
 */
function shrunk(ring: readonly Point[], margin: number): FoldModelLine[] {
  const middle = polygonCentroid(ring);
  return ring.flatMap((p, i) => {
    const line = lineThrough(p, ring[(i + 1) % ring.length]!);
    if (!line) return [];
    const inward = sideOf(line, middle) >= 0 ? line : flipLine(line);
    return [{ n: inward.n, d: inward.d + margin }];
  });
}

/**
 * Paper or a witness at `p`, on the inserted creases `on`: the middle of the
 * larger part of the face that held it, cut by each crease's line in turn
 * (the larger by area, the positive side's on a tie). The face is the old
 * result's, finest, else the old parent's: a point on one of the old
 * result's creases lies in none of its faces.
 */
function intoFace(
  p: Point,
  on: readonly Cut[],
  holders: readonly (() => RepeatState)[]
): Point | null {
  const face = firstOf(holders, (state) => faceHolding(state, p));
  if (!face) return null;
  let ring: readonly Point[] = face.ring;
  for (const c of on) {
    const front = clipConvex(ring, c.line, 1),
      back = clipConvex(ring, c.line, -1);
    ring = polygonArea(front) >= polygonArea(back) ? front : back;
  }
  return polygonCentroid(ring);
}

/**
 * A crease point at `p`, on the inserted creases `on`: along the crease that
 * held it — the old parent's, else the old result's — to the middle of its
 * longer part, cut by each crease's line in turn. A single cut at `t` gives
 * `t/2` past 0.5, else `(1 + t)/2`. A line the crease runs along (its ends'
 * sides within 1e-12) or does not cross between its ends cuts nothing; null
 * when none cuts it.
 */
function alongCrease(
  p: Point,
  on: readonly Cut[],
  holders: readonly (() => RepeatState)[]
): Point | null {
  const crease = firstOf(holders, (state) => creaseHolding(state, p));
  if (!crease) return null;
  let a = crease.a,
    b = crease.b,
    changed = false;
  for (const c of on) {
    const sa = sideOf(c.line, a),
      sb = sideOf(c.line, b);
    if (Math.abs(sa - sb) < PARALLEL) continue;
    const t = sa / (sa - sb);
    if (!(t > 0 && t < 1)) continue;
    const m = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
    if (t > 0.5) b = m;
    else a = m;
    changed = true;
  }
  return changed ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
}

/**
 * The first crease or mark of `state` (the border left out) holding sheet
 * point `p`: within {@link REBASE_ON} of its line, and more than that inside
 * its ends.
 */
function creaseHolding(state: RepeatState, p: Point): RepeatCrease | undefined {
  return state.creases.find((c) => {
    if (c.border) return false;
    const ex = c.b.x - c.a.x,
      ey = c.b.y - c.a.y,
      length = Math.hypot(ex, ey);
    if (length < 1e-12) return false;
    const along = ((p.x - c.a.x) * ex + (p.y - c.a.y) * ey) / length;
    const off = Math.abs((p.x - c.a.x) * ey - (p.y - c.a.y) * ex) / length;
    return off <= REBASE_ON && along > REBASE_ON && along < length - REBASE_ON;
  });
}

/** The first answer `find` gives over the states, each read only when reached. */
function firstOf<T>(
  states: readonly (() => RepeatState)[],
  find: (state: RepeatState) => T | undefined
): T | undefined {
  for (const state of states) {
    const found = find(state());
    if (found !== undefined) return found;
  }
  return undefined;
}

/** A state read from its handle at the first question, once; null for no handle. */
function stateOf(engine: FoldEngineCalls, handle: number | null): (() => RepeatState) | null {
  if (handle === null) return null;
  const held = handle;
  return once(() => posesRepeatState(engine.poses(held)));
}

function isReader(reader: (() => RepeatState) | null): reader is () => RepeatState {
  return reader !== null;
}

function once<T>(read: () => T): () => T {
  let held: { value: T } | undefined;
  return () => (held ??= { value: read() }).value;
}
