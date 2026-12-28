/**
 * Whether a step folded again after Insert put a precrease above it "folds
 * as it did" (`implementation-plans/fold-insert-step.md`, "Folds as it did").
 *
 * Two tests, the cheaper first:
 *
 * - {@link samePlacement}, the absolute one: the state it lands now is the
 *   state it landed before with the inserted creases added. Every face lies
 *   where the old face holding its middle lay, every overlapping pair keeps
 *   its side, every crease off the inserted creases is what it was, and the
 *   view is the same. It holds only where the paper above was placed as
 *   before.
 * - `verifySameStep`, the relative one: Repeat's material test with the
 *   identity map, which measures the paper the step moves from where its
 *   parent now lies. It is asked only where the parent landed elsewhere.
 *
 * States are read from the engine's poses (`posesRepeatState`), flat and 3D
 * alike. Synchronous over {@link FoldEngineCalls}, with states as handles,
 * so a worker can run it in one call.
 */
import { distanceToSegment } from '../../cp-workspace/picking/lineHitIndex';
import type { Point } from '../../lib/geometry';
import { insideConvex, polygonCentroid } from '../canvas/foldCanvasGeometry';
import { canonicalJson, type FoldStateFingerprint } from '../document/foldDigest';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import {
  RepeatFailure,
  segmentHolds,
  sideOf as sideOfPair,
  type RepeatSegment,
} from '../repeat/repeatGeometry';
import { composePose, invertPose, placedApart } from '../repeat/repeatPose';
import {
  posesRepeatState,
  type RepeatCrease,
  type RepeatFace,
  type RepeatState,
} from '../repeat/repeatState';
import { verifySameStep } from '../repeat/repeatVerification';

/** What of a step's landing changed, the first that did, in the order {@link samePlacement} asks. */
export type FoldSameStepAspect = 'placement' | 'moved_whole' | 'order' | 'creases' | 'view';

export type FoldSamePlacement = { same: true } | { same: false; aspect: FoldSameStepAspect };

/** A step's two landings: before Insert (`old`, from `oldParent`) and now (`now`, from `newParent`). */
export interface FoldCompareInput {
  oldParent: number | null;
  old: number;
  oldFingerprint: FoldStateFingerprint;
  newParent: number | null;
  now: number;
  nowFingerprint: FoldStateFingerprint;
  /** The creases the inserted step made, on the sheet (`insertedOf`). */
  inserted: readonly RepeatSegment[];
  /** Whether the step's parent passed {@link samePlacement} (or its fingerprint was the same). */
  parentPlaced: boolean;
}

/**
 * The answer: the same, placed as before (by fingerprint or by placement) or
 * relative to a parent that moved; different, with the first aspect or
 * Repeat failure that told; or not asked, with why.
 */
export type FoldStepComparison =
  | { outcome: 'same'; placed: boolean; by: 'fingerprint' | 'placement' | 'relative' }
  | { outcome: 'differs'; placed: false; code: string }
  | { outcome: 'unchecked'; placed: false; code: 'repeat_limit' | 'no_parent' };

/** How near a face lies to where it lay, and how near a pose puts a vertex: the engine's TOL. */
const PLACED = 1e-6;
/** How far inside every edge of a face a sheet point must lie to be held by it. */
const HELD = 1e-9;
/** How near a crease or a sample lies to an inserted crease to be part of it. */
const ALONG = 1e-7;
/** Where each crease is read, as parts of its length. */
const SAMPLES = [0.3, 0.7] as const;

/**
 * Whether `now` is `old` with the `inserted` creases added, placed as it was
 * (the witness spike's `compareAbs`, the inserted creases a set of segments
 * rather than one line). The first aspect that fails, in this order:
 *
 * 1. **Placement.** Each face of `now` is matched to the face of `old` that
 *    holds its centroid ({@link faceInsideOrNull}), and every vertex must lie
 *    within 1e-6 of where the old face's pose put it. A face with no match —
 *    its middle on an old crease, as where a crease is no longer made — is
 *    `placement`; so is any other misplaced face, unless one rigid motion,
 *    taken from the first matched pair, puts every vertex of every face
 *    where it lies now: `moved_whole`.
 * 2. **Order**, only when both states hold their order as sides: each pair of
 *    `now` keeps its side for the two old faces it matched, read the other
 *    way round as the two fronts look (`repeatGeometry`'s `sideOf`). A pair
 *    whose faces match one old face (two halves of a face the insert cut),
 *    or two old faces `old` holds no side for, is not compared.
 * 3. **Creases.** Every crease and mark of either state, but the border and
 *    those along an inserted segment (both ends within 1e-7 of one), is read
 *    at 0.3 and 0.7 of its length, skipping a point within 1e-7 of an
 *    inserted segment, and must have the same values there in both.
 * 4. **View**: the same home camera.
 */
export function samePlacement(
  old: RepeatState,
  now: RepeatState,
  inserted: readonly RepeatSegment[]
): FoldSamePlacement {
  const matched = now.faces.map((face) => faceInsideOrNull(old, polygonCentroid(face.ring)));
  const misplaced = now.faces.some((face, j) => {
    const holder = matched[j];
    if (holder === null || holder === undefined) return true;
    const was = old.faces[holder]!;
    return face.ring.some((v) => placedApart(face.pose, was.pose, v) > PLACED);
  });
  if (misplaced)
    return { same: false, aspect: movedWhole(old, now, matched) ? 'moved_whole' : 'placement' };
  if (!orderKept(old, now, matched)) return { same: false, aspect: 'order' };
  if (!creasesKept(old, now, inserted)) return { same: false, aspect: 'creases' };
  if (canonicalJson(old.view) !== canonicalJson(now.view)) return { same: false, aspect: 'view' };
  return { same: true };
}

/**
 * Whether the step that landed `now` (from `newParent`) folds as the step
 * that landed `old` (from `oldParent`) did. In order:
 *
 * 1. Equal fingerprints: the same, placed. No state is read.
 * 2. {@link samePlacement} passes: the same, placed.
 * 3. Otherwise, when the parent was placed as before: different, by the
 *    aspect that failed.
 * 4. Otherwise the parent moved, and the step is measured from it:
 *    `verifySameStep`. It passes: the same, not placed. It fails: different,
 *    by its code — unless it is `repeat_limit`, too many creases to compare,
 *    which leaves the step unchecked, as a missing parent does.
 *
 * Throws what is not a Repeat failure: an engine error, a handle it does
 * not hold.
 */
export function compareFoldSteps(
  engine: FoldEngineCalls,
  input: FoldCompareInput
): FoldStepComparison {
  if (input.oldFingerprint === input.nowFingerprint)
    return { outcome: 'same', placed: true, by: 'fingerprint' };
  const old = posesRepeatState(engine.poses(input.old));
  const now = posesRepeatState(engine.poses(input.now));
  const placement = samePlacement(old, now, input.inserted);
  if (placement.same) return { outcome: 'same', placed: true, by: 'placement' };
  if (input.parentPlaced) return { outcome: 'differs', placed: false, code: placement.aspect };
  if (input.oldParent === null || input.newParent === null)
    return { outcome: 'unchecked', placed: false, code: 'no_parent' };
  try {
    verifySameStep(
      posesRepeatState(engine.poses(input.oldParent)),
      old,
      posesRepeatState(engine.poses(input.newParent)),
      now
    );
    return { outcome: 'same', placed: false, by: 'relative' };
  } catch (error) {
    if (!(error instanceof RepeatFailure)) throw error;
    if (error.code === 'repeat_limit')
      return { outcome: 'unchecked', placed: false, code: 'repeat_limit' };
    return { outcome: 'differs', placed: false, code: error.code };
  }
}

/**
 * The first face of `state` holding sheet point `p` more than 1e-9 inside
 * every edge, as the witness spike tests a face; null where none does, as
 * for a point on a crease. Shared with the re-seat, which looks a stored
 * point up so. The shared `insideConvex` reads a margin the other way — it
 * takes a point that far outside — so it is asked only whether `p` is
 * inside, and the margin is measured to each edge here.
 */
export function faceInsideOrNull(state: RepeatState, p: Point): number | null {
  const f = state.faces.findIndex(
    ({ ring }) =>
      insideConvex(ring, p) &&
      ring.every((a, i) => distanceToSegment(p.x, p.y, a, ring[(i + 1) % ring.length]!) > HELD)
  );
  return f < 0 ? null : f;
}

/**
 * The face {@link faceInsideOrNull} finds, itself (`faceHoldingOrNull` takes
 * a point up to 1e-6 outside a face): how the re-seat and the opening's
 * re-seat look a sheet point up. A point on one of `state`'s creases lies in
 * none.
 */
export function faceHolding(state: RepeatState, p: Point): RepeatFace | undefined {
  const f = faceInsideOrNull(state, p);
  return f === null ? undefined : state.faces[f];
}

/**
 * Whether one rigid motion takes every old face to where its match lies now:
 * the whole model landed elsewhere. Every face must have a match; the motion
 * is the first pair's.
 */
function movedWhole(
  old: RepeatState,
  now: RepeatState,
  matched: readonly (number | null)[]
): boolean {
  const first = now.faces[0];
  const firstHolder = matched[0];
  if (!first || firstHolder === null || firstHolder === undefined) return false;
  if (matched.some((holder) => holder === null)) return false;
  const motion = composePose(first.pose, invertPose(old.faces[firstHolder]!.pose));
  return now.faces.every((face, j) => {
    const moved = composePose(motion, old.faces[matched[j]!]!.pose);
    return face.ring.every((v) => placedApart(face.pose, moved, v) <= PLACED);
  });
}

/** Whether every overlapping pair of `now` keeps the side its two matched old faces had. */
function orderKept(
  old: RepeatState,
  now: RepeatState,
  matched: readonly (number | null)[]
): boolean {
  const was = old.order(),
    is = now.order();
  if (was.by !== 'sides' || is.by !== 'sides') return true;
  for (const [key, side] of is.pairs) {
    const [a, b] = key.split(':').map(Number) as [number, number];
    const f = matched[a],
      g = matched[b];
    if (f === null || f === undefined || g === null || g === undefined || f === g) continue;
    const held = sideOfPair(old, was.pairs, f, g);
    if (held !== undefined && held !== side) return false;
  }
  return true;
}

/** Whether every crease off the inserted ones reads in `now` as it read in `old`. */
function creasesKept(
  old: RepeatState,
  now: RepeatState,
  inserted: readonly RepeatSegment[]
): boolean {
  const near = (p: Point) => inserted.some((s) => distanceToSegment(p.x, p.y, s.a, s.b) <= ALONG);
  const along = (c: RepeatCrease) =>
    inserted.some(
      (s) =>
        distanceToSegment(c.a.x, c.a.y, s.a, s.b) <= ALONG &&
        distanceToSegment(c.b.x, c.b.y, s.a, s.b) <= ALONG
    );
  for (const crease of [...old.creases, ...now.creases]) {
    if (crease.border || along(crease)) continue;
    for (const t of SAMPLES) {
      const p = {
        x: crease.a.x + t * (crease.b.x - crease.a.x),
        y: crease.a.y + t * (crease.b.y - crease.a.y),
      };
      if (near(p)) continue;
      if (valuesAt(old.creases, p) !== valuesAt(now.creases, p)) return false;
    }
  }
  return true;
}

/**
 * What a state's creases and marks hold at sheet point `p`, the border left
 * out: each value once, sorted. Read through `segmentHolds`, as Repeat's own
 * crease test reads a crease.
 */
function valuesAt(creases: readonly RepeatCrease[], p: Point): string {
  const values = creases.filter((c) => !c.border && segmentHolds(c, p)).map((c) => c.value);
  return [...new Set(values)].sort().join('|');
}
