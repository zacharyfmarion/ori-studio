/**
 * A source step's mirror: its inputs translated across the axis, never a
 * second folding algorithm.
 *
 * Every sheet point maps through the sheet reflection, every model-frame
 * direction and root through the frame the mirror's paper is placed in —
 * except the points that name paper: the paper a step moves, and the face a
 * step is read on (`on`), which are taken where the paper it folds holds
 * them (`mirroredWitness`).
 *
 * A step's letter — a valley or a mountain — is read one of two ways
 * (`implementation-plans/fold-3d-repeat.md`, §3):
 *
 * - **On its paper**, for a step that names its reference face (`on`): the
 *   letter is on that face's front, and the mirror takes fronts to fronts,
 *   so it is kept, and only that way is folded (R6). A step mirrored onto a
 *   3D parent, which has no viewer's letter, gains a reference face — the
 *   mirror of the first paper it moves — and its letter on that face (R7).
 * - **As the viewer sees it**, for one that does not: it turns where the
 *   viewer sees the mirrored paper from the other side — behind, or after a
 *   turn-over between the source and the repeat, but not both
 *   (`flipsView`); between states of a range that touches 3D, as the frame
 *   between the two turns the table over. That is the prediction
 *   `mirrorOperation` makes; the preparation also tries the other way
 *   (`otherDirection`) and keeps the one whose result passes Repeat's test
 *   of a mirrored step (`verifyMaterial`).
 *
 * The states are as Repeat reads them (`repeatState.ts`). Between flat
 * states an op's directions and its lines' roots are read in the plane of
 * the table (`correspondingFrame`), as they always were. In a range that
 * touches 3D, an axiom's root, which a step on a 3D parent stores in the
 * plane of its reference face, maps from the source's plane to the
 * target's (`planeFrameBetween`), and a view operation, which turns the
 * whole model, is read through the whole model's frame, never the first
 * face's (`viewFrameBetween`): it has a mirror only where that keeps the
 * line of sight (R13). The line of sight is each state's home camera's, a
 * state turned in 3D through its tilt (`displayFrameBetween`); a rotation
 * seen through a tilt has no mirror yet.
 */
import { isFoldCompoundOp, type FoldCompoundOpKind } from '../engine/foldEngineCompoundWire';
import { FOLD_MAGNITUDE_FULL, foldMagnitudeToDegrees } from '../../lib/foldAngle';
import {
  invertIsometry,
  polygonCentroid,
  toPair,
  toPoint,
  transformLine,
} from '../canvas/foldCanvasGeometry';
import type {
  FoldChoices,
  FoldDirection,
  FoldLineInput,
  FoldLocatedLine,
  FoldOp,
  FoldPleatPlacement,
  FoldRef,
  FoldSeed,
  SheetPoint,
} from '../document/foldSequenceDocument';
import type { FoldIsometry } from '../engine/foldEngineWire';
import {
  compose,
  correspondingFrame,
  displayFrameBetween,
  faceHolding,
  frameBetween,
  mappedPoint,
  mirroredWitness,
  planeFrameBetween,
  planeOfFrame,
  REPEAT_TOL,
  RepeatFailure,
  seenFromBelow,
  seenSide,
  segmentHolds,
  viewEye,
  viewFrameBetween,
  type RepeatMaterial,
  type RepeatSide,
} from './repeatGeometry';
import type { RepeatPose } from './repeatPose';
import type { RepeatCrease, RepeatState } from './repeatState';

/** A mirrored step: its op and choices, as the engine is asked to fold them. */
export interface RepeatMirrored {
  op: FoldOp;
  choices?: FoldChoices;
}

/** What a step's mirror reads besides the two states it maps between. */
export interface RepeatMirrorContext {
  /** The source step's state after it: a fold along a crease on the axis reads its turn from it (R9). */
  after?: RepeatState;
  /** Whether the paper the mirror folds is 3D: an op that needs flat paper is refused there, before folding (R12). */
  placed?: boolean;
  /**
   * In a range read through the engine's poses, the range's own mirror
   * carried from its start to the two states by their re-bases
   * (`repeatPreparation.ts`): the frame a view operation (a turn over, a
   * rotation) is read through where the paper confirms it
   * (`viewFrameBetween`, R13).
   */
  view?: RepeatPose;
}

/**
 * Whether the viewer sees the mirrored paper from the other side than the
 * source's: behind, or across a turn-over between the two states, but not
 * both. Between flat states, which keep no tilt; a range through 3D reads
 * its frame and each view's eye instead (`mirrorOperation`).
 */
export function flipsView(source: RepeatState, target: RepeatState, side: RepeatSide): boolean {
  return (side === 'behind') !== (source.view.flipped !== target.view.flipped);
}

/**
 * The same mirrored step folded the other way as the viewer sees it — a
 * valley for a mountain — or null for an op that has no way to turn: a
 * reverse fold, a crimp or a sink, whose kind is the paper's own; a turn or a
 * rotation; a pleat or a swivel by its valley and mountain, which turn by
 * trading their lines and are refused instead (`mirrorOperation`).
 */
export function otherDirection(mirrored: RepeatMirrored): RepeatMirrored | null {
  const { op } = mirrored;
  if (op.kind === 'valley' || op.kind === 'mountain')
    return { ...mirrored, op: { ...op, kind: op.kind === 'valley' ? 'mountain' : 'valley' } };
  if ('direction' in op)
    return {
      ...mirrored,
      op: { ...op, direction: op.direction === 'valley' ? 'mountain' : 'valley' },
    };
  return null;
}

/** Whether an op names the face its letter is read on (`on`): only that way of its mirror is folded (R6). */
export function readOnItsPaper(
  op: FoldOp
): op is Extract<FoldOp, { kind: 'valley' | 'mountain' | 'precrease' }> & { on: SheetPoint } {
  return (
    (op.kind === 'valley' || op.kind === 'mountain' || op.kind === 'precrease') &&
    op.on !== undefined
  );
}

/** Steps whose geometry and viewing side are saved in the first pick's plane. */
function worksInFoldPlane(
  op: FoldOp
): op is Extract<FoldOp, { kind: 'pleat' | FoldCompoundOpKind }> {
  return op.kind === 'pleat' || isFoldCompoundOp(op);
}

const other = (letter: FoldDirection): FoldDirection =>
  letter === 'valley' ? 'mountain' : 'valley';

export function mirrorOperation(
  op: FoldOp,
  choices: FoldChoices | undefined,
  source: RepeatState,
  target: RepeatState,
  map: FoldIsometry,
  side: RepeatSide,
  material?: readonly RepeatMaterial[],
  context: RepeatMirrorContext = {}
): RepeatMirrored {
  if (
    context.placed &&
    (op.kind === 'unfold' ||
      op.kind === 'refold' ||
      (op.kind === 'precrease' && op.layers === 'chosen'))
  )
    throw RepeatFailure.refused({ code: 'placed_parent', op: op.kind });
  // A range through 3D is read with the engine's poses, its flat states too (`repeatState.ts`).
  const spatial = source.reader === 'poses';
  const p = (at: SheetPoint) => mappedPoint(map, at);
  const seed = (s: FoldSeed): FoldSeed =>
    material?.length
      ? { scope: 'flaps', at: material.map((piece) => mirroredWitness(piece, target, map)) }
      : s.scope === 'flaps'
        ? { scope: 'flaps', at: s.at.map(p) }
        : s.scope === 'depth'
          ? { ...s, at: p(s.at) }
          : s;
  const ref = (r: FoldRef): FoldRef =>
    r.kind === 'edge' ? { kind: 'edge', a: p(r.a), b: p(r.b) } : { kind: 'point', at: p(r.at) };
  const line = (l: FoldLineInput): FoldLineInput =>
    l.via === 'crease'
      ? { ...l, at: p(l.at) }
      : l.via === 'free'
        ? { ...l, through: [p(l.through[0]), p(l.through[1])] }
        : { ...l, inputs: l.inputs.map(ref) };
  const linePoint = (l: FoldLineInput): SheetPoint =>
    l.via === 'crease'
      ? l.at
      : l.via === 'free'
        ? l.through[0]
        : l.inputs[0]!.kind === 'edge'
          ? l.inputs[0].a
          : l.inputs[0]!.at;
  const anchor: SheetPoint =
    worksInFoldPlane(op) && op.plane
      ? op.plane.on
      : 'line' in op
        ? linePoint(op.line)
        : 'flap' in op
          ? op.flap
          : 'petal' in op
            ? op.petal
            : 'corners' in op
              ? op.corners[0]
              : 'fold' in op
                ? op.fold
                : 'pivot' in op
                  ? op.pivot
                  : 'vertex' in op
                    ? op.vertex
                    : op.kind === 'swivel' && op.via === 'valley-mountain'
                      ? linePoint(op.valley.line)
                      : toPair(polygonCentroid(source.faces[0]!.ring));
  // The frame the mirror's paper is placed in at the anchor. Between flat
  // states, the plane isometry it always was; in a range through 3D, a frame
  // of space, read down the line of sight only where an op needs it (R13),
  // and for a view operation the whole model's, which no one face gives.
  const space = spatial
    ? op.kind === 'turn' || op.kind === 'rotate'
      ? viewFrameBetween(source, target, map, context.view)
      : frameBetween(source, target, map, anchor)
    : null;
  const flat = space ? null : correspondingFrame(source, target, map, anchor);
  const frame = (): FoldIsometry => flat ?? planeOfFrame(space!);
  // Whether the viewer sees the mirrored paper from behind: the side, or in a
  // range through 3D, a re-base before here included, whether this frame
  // turns the table over.
  const behind = space ? space[10] < 0 : side === 'behind';
  const turned = space
    ? behind !== (seenFromBelow(source.view) !== seenFromBelow(target.view))
    : flipsView(source, target, side);
  // Compound steps authored in space keep the material side of their first pick.
  // A flat step repeated onto a raised panel takes that side from its original viewer.
  const compoundPlane = (() => {
    if (!worksInFoldPlane(op) || !(op.plane || context.placed)) return null;
    const at =
      op.plane?.on ?? material?.[0]?.witness ?? ('moving' in op ? op.moving : undefined) ?? anchor;
    if (!at) throw new RepeatFailure('repeat_reference');
    const face = source.faces[faceHolding(source, at)]!;
    const on = mirroredWitness({ witness: at, pieces: [face.ring] }, target, map);
    const seen = op.plane?.seen ?? seenSide(face.pose, viewEye(source.view));
    const otherSide =
      !context.placed &&
      seen !== seenSide(target.faces[faceHolding(target, on)]!.pose, viewEye(target.view));
    return { on, seen, otherSide, frame: planeFrameBetween(source, target, map, at, on) };
  })();
  const planeFields =
    compoundPlane && context.placed
      ? { plane: { on: compoundPlane.on, seen: compoundPlane.seen } }
      : {};
  // A view operation's mirror is read from one display to the other, each the
  // model as its home camera shows it. A state turned in 3D is shown through
  // its tilt, off the table, so there the two are read in space
  // (`displayFrameBetween`); between views with none, in the plane, each
  // view's transform about the frame's plane isometry, as they always were.
  // Only 3D paper has a tilt — flat paper is never turned in 3D, and a fold
  // that lands flat is seen face on — so a tilted range is read in space.
  const throughTilt = space !== null && !!(source.view.tilt || target.view.tilt);
  const seen = (): FoldIsometry =>
    throughTilt
      ? displayFrameBetween(source.view, space!, target.view)
      : compose(target.viewTransform, compose(frame(), invertIsometry(source.viewTransform)));
  const vector = (v: SheetPoint, f = compoundPlane?.frame ?? frame()): SheetPoint => {
    return [f[0] * v[0] + f[1] * v[1], f[3] * v[0] + f[4] * v[1]];
  };
  const located = (l: FoldLocatedLine): FoldLocatedLine => ({
    line: line(l.line),
    ...(l.root
      ? {
          root: transformLine(
            compoundPlane?.frame ?? correspondingFrame(source, target, map, linePoint(l.line)),
            l.root
          ),
        }
      : {}),
  });
  const motion = <T extends { seed: FoldSeed; moving?: SheetPoint }>(o: T) => ({
    ...o,
    seed: seed(o.seed),
    ...(o.moving ? { moving: p(o.moving) } : {}),
  });
  // The face the step is read on, and where its mirror reads it (R6, R7).
  const reading = readingFace(op, source, target, map, material, context.placed === true);
  let next: FoldOp;
  switch (op.kind) {
    case 'valley':
    case 'mountain':
      next = {
        ...motion(op),
        line: line(op.line),
        ...(op.landing?.kind === 'against'
          ? { landing: { kind: 'against', targets: op.landing.targets.map(p) } }
          : {}),
      };
      break;
    case 'precrease':
      next = {
        ...motion(op),
        line: line(op.line),
        ...(op.extent
          ? {
              extent:
                op.extent.kind === 'pinch'
                  ? { ...op.extent, at: ref(op.extent.at) as Exclude<FoldRef, { kind: 'edge' }> }
                  : {
                      ...op.extent,
                      from: ref(op.extent.from) as Exclude<FoldRef, { kind: 'edge' }>,
                      to: ref(op.extent.to) as Exclude<FoldRef, { kind: 'edge' }>,
                    },
            }
          : {}),
      };
      break;
    case 'unfold':
    case 'refold':
      next = { ...motion(op), crease: p(op.crease) };
      break;
    case 'inside-reverse':
    case 'outside-reverse':
    case 'open-sink':
    case 'closed-sink':
    case 'unsink':
      next = { ...motion(op), line: line(op.line) };
      break;
    case 'pleat': {
      const placement = (value: FoldPleatPlacement): FoldPleatPlacement => ({
        landing:
          value.landing.kind === 'against'
            ? { kind: 'against', targets: value.landing.targets.map(p) }
            : value.landing,
        ...(value.completion
          ? {
              completion: { faces: value.completion.faces.map(p), orders: value.completion.orders },
            }
          : {}),
      });
      // Its first line is the mountain and its second the valley, as the
      // viewer sees them: seen from the other side they trade places, which
      // a pleat cannot store without trading its lines and moving side.
      // Which end moves (`end`) is the paper's, carried as it is.
      if (compoundPlane ? compoundPlane.otherSide : turned)
        throw new RepeatFailure('repeat_pleat_behind');
      next = {
        ...motion(op),
        line: line(op.line),
        second: line(op.second),
        ...(op.secondRoot
          ? {
              secondRoot: compoundPlane
                ? transformLine(compoundPlane.frame, op.secondRoot)
                : located({ line: op.second, root: op.secondRoot }).root,
            }
          : {}),
        ...(op.resolved
          ? { resolved: [placement(op.resolved[0]), placement(op.resolved[1])] as const }
          : {}),
      };
      break;
    }
    case 'crimp':
      next = { ...motion(op), line: line(op.line), second: line(op.second) };
      break;
    case 'tuck':
      next = {
        ...motion(op),
        line: line(op.line),
        target: p(op.target),
        ...(op.additionalTargets ? { additionalTargets: op.additionalTargets.map(p) } : {}),
      };
      break;
    case 'squash': {
      next = {
        ...op,
        flap: p(op.flap),
        ...(op.target ? { target: vector(op.target) } : {}),
        ...(op.hinge ? { hinge: located(op.hinge) } : {}),
      };
      break;
    }
    case 'petal':
      next =
        'ends' in op
          ? { ...op, petal: p(op.petal), ends: [p(op.ends[0]), p(op.ends[1])] }
          : { ...op, petal: p(op.petal), crease: p(op.crease) };
      break;
    case 'rabbit-ear':
      next = {
        ...op,
        corners: op.corners.map(p) as unknown as typeof op.corners,
        stayer: p(op.stayer),
        emergent: vector(op.emergent),
        seed: seed(op.seed),
        ...(op.ridge ? { ridge: vector(op.ridge) } : {}),
      };
      break;
    case 'swivel':
      if (!('via' in op))
        next = {
          ...op,
          vertex: p(op.vertex),
          toward: op.toward.map(p) as unknown as typeof op.toward,
          stayer: p(op.stayer),
          emergent: vector(op.emergent),
          seed: seed(op.seed),
        };
      else if (op.via === 'valley-mountain') {
        // Its letters are the viewer's, on the layer that faces them: seen
        // from the other side, its pair lies on the layer behind, which only
        // a turn over brings in front.
        if (compoundPlane ? compoundPlane.otherSide : turned)
          throw new RepeatFailure('repeat_swivel_behind');
        next = {
          ...op,
          valley: located(op.valley),
          mountain: located(op.mountain),
          // Its other end's two lines, carried as its own are, and its valley's layer.
          ...(op.otherEnd
            ? {
                otherEnd: {
                  ...op.otherEnd,
                  valley: located(op.otherEnd.valley),
                  mountain: located(op.otherEnd.mountain),
                },
              }
            : {}),
        };
      } else if ('fold' in op)
        next = {
          ...op,
          fold: p(op.fold),
          edge: p(op.edge),
          target: line(op.target) as typeof op.target,
        };
      else
        next = {
          ...op,
          pivot: p(op.pivot),
          edge: p(op.edge),
          target: line(op.target) as typeof op.target,
          seed: seed(op.seed),
          ...(op.ridge ? { ridge: vector(op.ridge) } : {}),
        };
      break;
    case 'rotate': {
      // A turn of the view about the line of sight: the mirror in the plane
      // turns its sense, and so does seeing it from the other side. Seen
      // through a 3D turn, the line of sight is off the table's up, and which
      // way a mirror turns the sense there is not designed (R13 on 3D turns,
      // deferred with L21): it has no mirror.
      if (throughTilt) throw new RepeatFailure('repeat_view_axis');
      const s = seen();
      next =
        (s[0] * s[4] - s[1] * s[3]) * (behind ? -1 : 1) < 0
          ? {
              ...op,
              rotate: { ...op.rotate, direction: op.rotate.direction === 'cw' ? 'ccw' : 'cw' },
            }
          : op;
      break;
    }
    case 'turn': {
      const s = seen();
      const v = op.axis === 'vertical' ? [s[1], s[4]] : [s[0], s[3]];
      if (Math.abs(v[0]!) < 1e-6) next = { ...op, axis: 'vertical' };
      else if (Math.abs(v[1]!) < 1e-6) next = { ...op, axis: 'horizontal' };
      else throw new RepeatFailure('repeat_view_axis');
      break;
    }
    // An Adjust order's order, chosen in the Layer order dialog, names faces
    // by their own witnesses: the mirror's faces are other faces, with no
    // order to map. A Collapse's order is stored the same way.
    case 'repeat':
    case 'cp-jump':
    case 'unfold-to':
    case 'adjust-order':
    case 'collapse':
      throw new RepeatFailure('repeat_unsupported');
    // A 3D turn of the view has no mirror until one is designed (L21): its
    // own refusal, which the preparation gives before folding anything.
    case 'rotate-3d':
      throw new RepeatFailure('repeat_turn_3d');
  }
  if (worksInFoldPlane(next) && compoundPlane) {
    const { plane: _sourcePlane, ...mirrored } = next;
    next = { ...mirrored, ...planeFields };
  }
  if (reading) {
    // On its paper: the face it is read on, and its letter there, kept.
    next = withLetter({ ...next, on: reading.on } as FoldOp, reading.letter);
  } else if (compoundPlane ? compoundPlane.otherSide : turned) {
    // Directions are the viewer's: seen from the other side, a valley on the
    // paper is a mountain. The letter on the paper stays what it was.
    next = otherDirection({ op: next })?.op ?? next;
  }
  if (
    spatial &&
    (op.kind === 'valley' || op.kind === 'mountain') &&
    op.line.via === 'crease' &&
    context.after
  )
    next = alongTheAxis(next, op.line.at, source, context.after, target, map);
  // The completion's pairs say which side of a face's front another lies on:
  // the paper's own, which a repeat on either side keeps (its mirror is
  // front to front). A reverse fold's opening, by its upper block in the
  // model, is the lower one behind; the preparation finds it (`repeatPreparation`).
  const mapped: FoldChoices = {
    ...choices,
    ...(choices?.root
      ? {
          root: transformLine(
            compoundPlane?.frame ??
              (spatial
                ? planeFrameBetween(source, target, map, reading?.at ?? anchor, reading?.on)
                : frame()),
            choices.root
          ),
        }
      : {}),
    ...(choices?.completion
      ? {
          completion: { faces: choices.completion.faces.map(p), orders: choices.completion.orders },
        }
      : {}),
    ...(choices?.opening
      ? { opening: choices.opening.map((o) => ({ upper: o.upper.map(p) })) }
      : {}),
    ...(choices?.pocket ? { pocket: [p(choices.pocket[0]), p(choices.pocket[1])] as const } : {}),
  };
  return { op: next, ...(Object.keys(mapped).length ? { choices: mapped } : {}) };
}

/** An op with its letter: a plain fold's kind, a precrease's direction; any other op as it is. */
function withLetter(op: FoldOp, letter: FoldDirection): FoldOp {
  if (op.kind === 'valley' || op.kind === 'mountain') return { ...op, kind: letter };
  if (op.kind === 'precrease') return { ...op, direction: letter };
  return op;
}

/** A plain fold's or precrease's letter: its kind, its direction. */
function letterOf(op: FoldOp): FoldDirection | null {
  if (op.kind === 'valley' || op.kind === 'mountain') return op.kind;
  if (op.kind === 'precrease') return op.direction;
  return null;
}

/**
 * The face a step's mirror is read on, and the letter there (R6, R7): where
 * the source names its reference face (`on`), the mirror of that face's
 * paper, the letter kept; where it does not and the mirror folds a 3D
 * parent, which has no viewer's letter, the mirror of the first paper the
 * step moves, its letter read on the source's face there — as the source's
 * viewer saw it, turned where they saw that face's back. `at` is the
 * source's point on that face. Null for a step read as the viewer sees it.
 */
function readingFace(
  op: FoldOp,
  source: RepeatState,
  target: RepeatState,
  map: FoldIsometry,
  material: readonly RepeatMaterial[] | undefined,
  placed: boolean
): { at: SheetPoint; on: SheetPoint; letter: FoldDirection } | null {
  const letter = letterOf(op);
  if (!letter) return null;
  if (readOnItsPaper(op)) {
    const at = op.on;
    const piece = { witness: at, pieces: [source.faces[faceHolding(source, at)]!.ring] };
    return { at, on: mirroredWitness(piece, target, map), letter };
  }
  const first = material?.[0];
  if (!placed || !first) return null;
  const seen = seenSide(
    source.faces[faceHolding(source, first.witness)]!.pose,
    viewEye(source.view)
  );
  return {
    at: first.witness,
    on: mirroredWitness(first, target, map),
    letter: seen === 'front' ? letter : other(letter),
  };
}

/** The first crease of `creases` (not the border) holding sheet point `at`, or null. */
export function creaseHolding(
  creases: readonly RepeatCrease[],
  at: SheetPoint
): RepeatCrease | null {
  const p = toPoint(at);
  return creases.find((crease) => !crease.border && segmentHolds(crease, p)) ?? null;
}

/**
 * A fold along a crease that lies on the axis (R9). The crease is its own
 * mirror: the source turned the paper on its side about it, and the mirror
 * turns the paper on the other side, from where the source left the crease.
 * A fold along a crease stores the angle the crease ends at, so kept as
 * stored the mirror would end where the crease already is — a zero turn —
 * and it ends instead at the crease's angle in the target plus the source's
 * turn, its letter that end's. A turn that would take the crease past
 * folded flat is refused as the engine refuses one (`folds_past_flat`).
 * Any other fold along a crease keeps its angle: its crease's mirror is
 * another crease, which the target holds as the source held its own.
 *
 * Every op with an angle names its reference face (`on`). A source folded on
 * flat paper as its viewer saw it names none, and its mirror then reads on
 * the face beside the crease that turns (`besideTheCrease`): the engine
 * refuses an angle with no face to read it in as bad input, not as a fold.
 */
function alongTheAxis(
  next: FoldOp,
  at: SheetPoint,
  before: RepeatState,
  after: RepeatState,
  target: RepeatState,
  map: FoldIsometry
): FoldOp {
  if (next.kind !== 'valley' && next.kind !== 'mountain') return next;
  const crease = creaseHolding(before.creases, at);
  if (!crease || crease.units === null) return next;
  const fixed = (q: { x: number; y: number }) => {
    const r = mappedPoint(map, [q.x, q.y]);
    return Math.hypot(r[0] - q.x, r[1] - q.y) < REPEAT_TOL;
  };
  if (!fixed(crease.a) || !fixed(crease.b)) return next;
  const turned = creaseHolding(after.creases, at)?.units;
  const from = creaseHolding(target.creases, mappedPoint(map, at))?.units;
  if (turned === null || turned === undefined || from === null || from === undefined) return next;
  const end = from + (turned - crease.units);
  if (Math.abs(end) > FOLD_MAGNITUDE_FULL)
    throw RepeatFailure.refused({ code: 'folds_past_flat', from, to: end });
  const seed =
    next.seed.scope === 'flaps'
      ? next.seed.at[0]
      : next.seed.scope === 'depth'
        ? next.seed.at
        : undefined;
  return {
    ...next,
    kind: end < 0 ? 'mountain' : end > 0 ? 'valley' : next.kind,
    angle: foldMagnitudeToDegrees(Math.abs(end)) + 0,
    on: next.on ?? besideTheCrease(target, crease, mappedPoint(map, at), next.moving ?? seed),
  };
}

/**
 * How far off a crease `besideTheCrease` looks for the face beside it: inside
 * any face a fold makes, the thinnest half the engine's minimum feature
 * (5e-5), and well clear of its tolerance (1e-6).
 */
const BESIDE = 2e-5;

/**
 * A point inside the face of `state` beside `crease` at sheet point `at`, on
 * the side of `toward` (the side the fold turns: its `moving`, else its
 * seed's point; either side without one). It is the face of the flap that
 * turns, as the engine reads a fold that stands
 * (`oristudio-fold/src/spatial/fold/mod.rs`, `crease_fold`). Its centroid:
 * faces are convex.
 */
function besideTheCrease(
  state: RepeatState,
  crease: RepeatCrease,
  at: SheetPoint,
  toward: SheetPoint | undefined
): SheetPoint {
  const x = crease.b.x - crease.a.x,
    y = crease.b.y - crease.a.y,
    length = Math.hypot(x, y);
  const n: SheetPoint = [-y / length, x / length];
  const side = toward && n[0] * (toward[0] - at[0]) + n[1] * (toward[1] - at[1]) < 0 ? -1 : 1;
  const off: SheetPoint = [at[0] + side * BESIDE * n[0], at[1] + side * BESIDE * n[1]];
  return toPair(polygonCentroid(state.faces[faceHolding(state, off)]!.ring));
}
