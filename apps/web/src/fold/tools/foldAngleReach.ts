/**
 * What the Fold angle row can offer for a located valley or mountain, read
 * off the engine's reach (`implementation-plans/fold-3d-folds.md`, "Setting
 * the angle", "Collisions"; the reach on the wire, `foldEngineReachWire.ts`):
 * the angles that fold, where the paper first meets paper ("until it
 * touches"), and what is in the way past each end.
 *
 * - Along a line the row's angle is the turn the op stores; the op's own
 *   letter's way is its reach, from the smallest whole degree to its limit.
 * - Along a crease the row's angle is the one the crease is set to, with the
 *   op's letter. Each way's limit comes as the angle the op would store
 *   (`to`) and the crease's angle now as `standing`; the row reads only
 *   those, never which way is which, so opening a valley from 90° to 45° —
 *   the reach's `mountain` way — reads as what it is.
 *
 * Pure: no React, no store, no engine.
 */
import { FOLDED_3D_FACE_ATTR_STRIDE } from '../../engine/oristudioCpTypes';
import { FOLD_MAGNITUDE_UNITS_PER_DEGREE } from '../../lib/foldAngle';
import { planeFrame } from '../../paper3d/folded3dModelReader';
import {
  foldKernelFrame,
  kernelDirectionToModel,
  kernelToModel,
} from '../canvas/placed/foldPlacedCamera';
import type { FoldPlainOp } from '../document/foldSequenceDocument';
import type { FoldReached, FoldReachStop, FoldWayReach } from '../engine/foldEngineReachWire';
import type { FoldCreaseTarget } from '../engine/foldEngineSpatialWire';
import type { FoldPlacedScene } from '../engine/foldEngineWire';
import type { FoldAngleBlocker } from './foldAngleWindow';

/** The row's whole span, as Edit and FOLD measure a fold angle: 0° open, 180° folded flat. */
export const FOLD_ANGLE_MIN = 0;
export const FOLD_ANGLE_MAX = 180;

/** Where a drag snaps, beside the touch angle. */
export const FOLD_ANGLE_DETENTS: readonly number[] = [0, 45, 90, 135, 180];

/** The smallest turn the row offers along a line, and for a Collapse: a turn of 0 folds nothing. */
export const FOLD_ANGLE_SMALLEST_TURN = 1;

/** What the row can offer, in its degrees. */
export interface FoldAngleReach {
  /** The angles that fold; null when none does (the fold is blocked at every angle). */
  range: { from: number; to: number } | null;
  /** Where the moving paper first meets paper, folding on; null where it meets none. */
  touch: number | null;
  /** Along a crease, the angle it stands at now, when it stands with the op's letter (or flat); null otherwise. */
  standing: number | null;
  /** What stops the angle below the range's start, and past its end: the moving face and the face in its way. */
  below: FoldReachStop | null;
  above: FoldReachStop | null;
}

const degrees = (units: number) => units / FOLD_MAGNITUDE_UNITS_PER_DEGREE;

/** A crease target as a signed angle, valley positive. */
const signed = (target: FoldCreaseTarget) =>
  target.kind === 'valley' ? target.angle : -target.angle;

const okWay = (way: FoldReached['valley']): (FoldWayReach & { status: 'ok' }) | null =>
  way.status === 'ok' ? way : null;

/**
 * The row's offer for `op`, the located fold the reach was asked of (its
 * letter as it stores it). Along a crease without the reach's crease fields
 * (an engine older than the reach's `to`), nothing is offered.
 */
export function foldAngleReach(
  reached: FoldReached,
  op: Pick<FoldPlainOp, 'kind' | 'line'>
): FoldAngleReach {
  return op.line.via === 'crease' ? creaseReach(reached, op.kind) : lineReach(reached, op.kind);
}

function lineReach(reached: FoldReached, kind: FoldPlainOp['kind']): FoldAngleReach {
  const way = okWay(reached[kind]);
  if (!way) return { range: null, touch: null, standing: null, below: null, above: null };
  const limit = Math.min(FOLD_ANGLE_MAX, degrees(way.limit));
  const stop = way.stop ?? way.at_limit ?? null;
  return {
    range: limit > 0 ? { from: Math.min(FOLD_ANGLE_SMALLEST_TURN, limit), to: limit } : null,
    touch: stop ? Math.min(FOLD_ANGLE_MAX, degrees(stop.detent)) : null,
    standing: null,
    below: null,
    above: way.stop && limit < FOLD_ANGLE_MAX ? way.stop : null,
  };
}

function creaseReach(reached: FoldReached, kind: FoldPlainOp['kind']): FoldAngleReach {
  const none: FoldAngleReach = {
    range: null,
    touch: null,
    standing: null,
    below: null,
    above: null,
  };
  if (!reached.standing) return none;
  const now = signed(reached.standing);
  // Each way's end, signed, and the paper it stops at: the way that ends
  // above the crease's angle now bounds it from above, whatever it is called.
  let hi = now;
  let lo = now;
  let upper: FoldReachStop | null = null;
  let lower: FoldReachStop | null = null;
  const touches: number[] = [];
  for (const way of [okWay(reached.valley), okWay(reached.mountain)]) {
    if (!way?.to) continue;
    const end = signed(way.to.limit);
    const side = Math.sign(signed(way.to.extent) - now) || Math.sign(end - now);
    if (side > 0) {
      hi = Math.max(hi, end);
      upper = way.stop;
    } else if (side < 0) {
      lo = Math.min(lo, end);
      lower = way.stop;
    }
    const met = way.stop ?? way.at_limit;
    if (met?.to) touches.push(signed(met.to));
  }
  // The row's angle with the op's letter is the signed angle ±angle.
  const sign = kind === 'valley' ? 1 : -1;
  const ends = [sign * lo, sign * hi];
  const from = Math.max(FOLD_ANGLE_MIN, Math.min(...ends));
  const to = Math.min(FOLD_ANGLE_MAX, Math.max(...ends));
  const standing = sign * now >= 0 ? sign * now : null;
  const touch = touches.map((at) => sign * at).find((at) => at >= from && at <= to) ?? null;
  const range = to >= from ? { from, to } : null;
  // Past the row's end with this letter is past the signed end on that side;
  // nothing is past an end the row's own span already ends at.
  const below = sign > 0 ? lower : upper;
  const above = sign > 0 ? upper : lower;
  return {
    range,
    touch,
    standing,
    below: !range || from > FOLD_ANGLE_MIN ? below : null,
    above: !range || to < FOLD_ANGLE_MAX ? above : null,
  };
}

/**
 * What paper a stop meets, in the row's words (`FoldAngleBlocker`): the paper
 * on the table ("the base"), paper standing off it ("a standing flap"), or
 * on flat paper or a face the scene does not hold, just paper. Read on the
 * state the fold is made from, whose faces the stop names.
 */
export function foldBlockerOf(
  stop: FoldReachStop | null,
  scene: FoldPlacedScene | null | undefined
): FoldAngleBlocker | null {
  if (!stop) return null;
  const render = scene?.spatial.render;
  const face = scene ? scene.spatial.face_ids.indexOf(stop.faces[1]) : -1;
  if (!scene || !render || face < 0) return 'paper';
  const frame = planeFrame(render, render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE] ?? -1);
  const kernel = foldKernelFrame(scene.spatial);
  const up = kernelDirectionToModel(kernel, frame.up);
  const origin = kernelToModel(kernel, frame.origin);
  const onTable = Math.abs(Math.abs(up[2]) - 1) < ON_TABLE && Math.abs(origin[2]) < ON_TABLE;
  return onTable ? 'base' : 'standing';
}

/** How near level and how near the table, in sheet units, paper is read as lying on it. */
const ON_TABLE = 1e-6;

/** A value clamped into the offer's range, or left alone when nothing is offered. */
export function clampFoldAngle(value: number, reach: FoldAngleReach | null): number {
  const range = reach?.range;
  if (!range) return value;
  return Math.min(range.to, Math.max(range.from, value));
}
