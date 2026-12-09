/**
 * A Repeat's preparation: each source step's mirror folded on the parent in
 * turn, and kept only where Repeat's test of a mirrored step passes
 * (`repeatVerification.ts`). Flat and 3D ranges alike
 * (`implementation-plans/fold-3d-repeat.md`, §4):
 *
 * - **One reader per range** (R2): a flat state's scene while every state
 *   the range compares lies flat, so its numbers stay the plane's to the
 *   last bit; the engine's poses, for every state alike, where any stands
 *   up out of flat. Each state is read once.
 * - **Re-bases undone** (R11): a step that lays the model flat off the
 *   table moves the model frame (D5). Each step is compared in its parent's
 *   frame, the source's re-bases as its session holds them, the mirror's
 *   from its own answer, a return's composed along the run. The same frames
 *   carry the range's mirror from its start to a view operation (R13) and
 *   the parent's card camera to a fold that needs `up` (R8).
 * - **Steps that are their own mirror** (R10): a step whose mirrored op is
 *   the op itself — the same line, the same moving paper turned the same
 *   way, the same angle — is left out where the paper it would fold still
 *   holds what the step did. On a range read through the poses both are
 *   read before folding, the mirror in the state the step was folded from
 *   (`ownMirror`), the paper at the range's end (`stillHeld`); on an
 *   all-flat range, as it always was, from the engine refusing a fold along
 *   a crease as a zero turn, which it does only where the crease already
 *   holds that angle.
 */
import { sameJson } from '../../lib/documentFile/values';
import type { Point } from '../../lib/geometry';
import type {
  FoldChoices,
  FoldModelLine,
  FoldOp,
  FoldOpKind,
  FoldPaperSide,
  FoldPlainOp,
  FoldRepeatEntry,
  FoldRepeatOp,
  SheetPoint,
} from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import type { FoldRigidMotion, FoldVec3 } from '../engine/foldEngineSpatialWire';
import {
  flatSceneOf,
  isPlacedFoldState,
  type FoldAnalysed,
  type FoldIsometry,
  type FoldRefusalBody,
} from '../engine/foldEngineWire';
import { foldReturnHistory } from '../document/foldReturn';
import { FoldSearchStopped, runFoldSearch, type FoldSearch } from '../engine/foldSearch';
import {
  applyIsometry,
  insideConvex,
  invertIsometry,
  lineThrough,
  pointOnLine,
  polygonArea,
  sideOf,
  toPoint,
  transformLine,
} from '../canvas/foldCanvasGeometry';
import type { FoldEngineCompoundOp } from '../engine/foldEngineCompoundWire';
import {
  faceHolding,
  faceHoldingOrNull,
  flapMaterial,
  overlap,
  reflection,
  REPEAT_TOL,
  RepeatFailure,
  repeatSymmetries,
  seenSide,
  segmentHolds,
  segmentParameter,
  verifiedSymmetryFrame,
  viewEye,
  type RepeatMaterial,
  type RepeatSegment,
  type RepeatSide,
  type RepeatSymmetry,
} from './repeatGeometry';
import {
  creaseHolding,
  mirrorOperation,
  otherDirection,
  readOnItsPaper,
  type RepeatMirrored,
} from './repeatOperation';
import {
  composePose,
  dot,
  frameAfter,
  frontOf,
  IDENTITY_POSE,
  invertPose,
  turnVector,
  type RepeatPose,
} from './repeatPose';
import {
  flatRepeatState,
  movedState,
  posesRepeatState,
  type RepeatFace,
  type RepeatReader,
  type RepeatState,
} from './repeatState';
import { movingMaterial, verifyMaterial } from './repeatVerification';

export interface RepeatSourceStep {
  id: string;
  before: number;
  after: number;
  op: FoldOp;
  choices?: FoldChoices;
  /**
   * How the step moved the model frame (`FoldStepLanded.rebase`, D5), as its
   * session node holds it: a 3D fold that laid the model flat off the
   * table. Absent where it moved none; a return reports none, landing in
   * its target's frame.
   */
  rebase?: FoldRigidMotion;
}
export interface RepeatRequest {
  parent: number;
  source: FoldRepeatOp['source'];
  steps: readonly RepeatSourceStep[];
  axis: FoldModelLine;
  /** Document node immediately before the source range; null is the sheet. */
  baseline?: string | null;
  /** Fingerprints explicitly accepted at a previous ambiguity in this preparation. */
  selections?: Readonly<Record<number, string>>;
  /**
   * Where the parent's card camera looks from, in its model frame: a 3D
   * parent's default view's eye (`foldDefaultEye`). A mirrored fold that
   * lays the model flat off the table, where its source said no `up`, sends
   * the side of the face at `on` this eye sees once it lands (R8). Absent,
   * the eye straight down the parent's line of sight, a flat parent's card
   * camera.
   */
  eye?: FoldVec3;
}
/**
 * How a preparation reads its range: by the reader its states call for
 * unless told (`repeatReader`). The before-and-after harness reads an
 * all-flat range through the poses too, to count where the two readers'
 * rules would part (`implementation-plans/fold-3d-repeat.md`, R4's shadow
 * count); nothing else does.
 */
export interface RepeatPreparationOptions {
  reader?: RepeatReader;
}
export type RepeatPrepared =
  /**
   * `matched`: per source operation, which way of its mirror passed — 0 the
   * predicted one, else the one `mirrorVariants` lists at that index; 0 for
   * a step left out as its own mirror (R10).
   */
  | { status: 'ready'; op: FoldRepeatOp; matched: readonly number[] }
  | { status: 'choice'; step: number; prefix: FoldRepeatOp; candidates: FoldRepeatEntry[] }
  /**
   * Stopped at source step `step`: by Repeat's own code, or by the engine's
   * refusal of that step's mirror — the refusal, and the kind of step it was,
   * so Repeat's window words it as the folding tool's window would.
   */
  | {
      status: 'blocked';
      step: number;
      code: string;
      refusal?: FoldRefusalBody;
      op?: FoldOpKind;
      prefix?: FoldRepeatOp;
    };

/**
 * How long a preparation may run. Every range of the design fixtures
 * prepares within 0.11 s (1,082 ranges, `engine/foldSearchTiming.wasm.test.ts`);
 * a synthetic range of sixteen precreases on a 136-face model takes 1.1 s,
 * and the longest the caps allow, 128 turn-overs of a 256-face grid, 11.7 s,
 * nearly all of it this module's own geometry. Five seconds is over four
 * times the slowest realistic range; past it the range is refused as too
 * long, whose words say to try a shorter one.
 */
export const REPEAT_PREPARATION_MS = 5000;

/** Transactional preparation, run to the end within {@link REPEAT_PREPARATION_MS}: for the synchronous calls. */
export function prepareRepeat(
  engine: FoldEngineCalls & FoldEngineCompoundCalls,
  request: RepeatRequest,
  options?: RepeatPreparationOptions
): RepeatPrepared {
  return runFoldSearch(prepareRepeatSearch(engine, request, options), REPEAT_PREPARATION_MS);
}

/**
 * Which reader reads a range (`implementation-plans/fold-3d-repeat.md`, R2),
 * from the summaries: a flat state's scene while the range's start, every
 * state in it and the parent lie flat; else the engine's poses.
 */
export function repeatReader(
  engine: FoldEngineCalls,
  request: Pick<RepeatRequest, 'parent' | 'steps'>
): RepeatReader {
  const states = new Set([
    request.parent,
    ...request.steps.flatMap((step) => [step.before, step.after]),
  ]);
  return [...states].some((state) => isPlacedFoldState(engine.summary(state))) ? 'poses' : 'scene';
}

/**
 * A state as Repeat reads it (`repeatState.ts`), by its range's reader. A
 * range read through scenes lies flat throughout: a mirrored step of it that
 * stands up out of flat lands its paper where no mirror of a flat step
 * does (`repeat_material`).
 */
function readState(engine: FoldEngineCalls, state: number, reader: RepeatReader): RepeatState {
  if (reader === 'poses') return posesRepeatState(engine.poses(state));
  const scene = flatSceneOf(engine.scene(state));
  if (!scene) throw new RepeatFailure('repeat_material');
  return flatRepeatState(scene);
}

/**
 * The axes Repeat offers at a state, the worker's `repeatAxes`: the sheet
 * outline's mirror lines that are symmetries of the folded state, read as a
 * range from it would be — a flat state through its scene, a 3D one through
 * its poses (`implementation-plans/fold-3d-repeat.md`, §4, "Axes").
 */
export function repeatAxesAt(engine: FoldEngineCalls, state: number): RepeatSymmetry[] {
  const summary = engine.summary(state);
  if (isPlacedFoldState(summary))
    return repeatSymmetries(posesRepeatState(engine.poses(state)), summary.sheet);
  const scene = flatSceneOf(engine.scene(state));
  return scene ? repeatSymmetries(scene, summary.sheet) : [];
}

/**
 * `after` placed in its parent's frame, `parent`: the step's own motion of
 * the model frame undone (R11); as it is where it moved none. Frames come
 * from `frameAfter`, or a return's target's (it lands in that frame and
 * reports none), so a run no re-base reaches never moves a state.
 */
function inFrame(after: RepeatState, parent: RepeatPose, own: RepeatPose): RepeatState {
  return parent === own ? after : movedState(after, composePose(parent, invertPose(own)));
}

/**
 * The source's states' frames, by position — the range's start, then after
 * each step — each a motion out of the start's frame (R11): a step moves it
 * on by its re-base (`frameAfter`, the very object where it reports none), a
 * return lands in its target's. Null from a return the range holds no target
 * for, which the preparation refuses when it reaches it.
 */
function sourceFramesOf(request: RepeatRequest): (RepeatPose | null)[] {
  const frames: (RepeatPose | null)[] = [IDENTITY_POSE];
  for (const [index, step] of request.steps.entries()) {
    if (step.op.kind !== 'unfold-to') {
      const from = frames[index] ?? null;
      frames.push(from && frameAfter(from, step.rebase));
      continue;
    }
    const target = returnIndex(request, index);
    frames.push(target === null ? null : (frames[target] ?? null));
  }
  return frames;
}

/** Where the return at `index` lands in the range: 0 its start, else after the step it names; null where none is. */
function returnIndex(request: RepeatRequest, index: number): number | null {
  const op = request.steps[index]!.op;
  if (op.kind !== 'unfold-to') return null;
  if (op.target === request.baseline) return 0;
  const found = request.steps.slice(0, index).findIndex((step) => step.id === op.target);
  return found < 0 ? null : found + 1;
}

/**
 * The side of the face at `on` to send as `up` when a mirrored fold lays
 * the model flat off the table and its source, which did not, said none
 * (R8). D5's rule (`tools/needsUpRetry.ts`): the side of that face which,
 * once the fold has landed, faces the camera — here the parent's card
 * camera, `eye`, carried by the Repeat's re-bases so far and the fold's own
 * (`frame`, out of the parent's frame). The engine reads `up` on that face
 * after landing, so the fold is made with its front up and the side read
 * where it lands, `landed`: whichever side is sent, the fold is the same,
 * laid on the table another way up.
 */
function upSeen(
  landed: RepeatState,
  on: SheetPoint,
  frame: RepeatPose,
  eye: FoldVec3
): FoldPaperSide {
  return seenSide(landed.faces[faceHolding(landed, on)]!.pose, turnVector(frame, eye));
}

/** What `ownMirror` reads a step's mirror against: the state the source step was folded from, as its range's reader reads it. */
interface OwnMirrorReading {
  /** The source step's state before it, where both the step and its mirror are read. */
  before: RepeatState;
  map: FoldIsometry;
  /** The paper the source step moves (`flapMaterial`), each piece with its face of `before`. */
  material: readonly RepeatMaterial[];
  /** The source step's analysis on `before`: the line an axiom gave. */
  analysed: FoldAnalysed | null;
}

/**
 * Whether a plain fold's mirror is the fold itself (R10), both read in the
 * state the source step was folded from, `before`: the same line, the same
 * moving paper turned the same way, the same angle, to within Repeat's
 * tolerance. T1's raise across y = ½, an axis that crosses its line at a
 * right angle; the box's wall across the diagonal through it
 * (`implementation-plans/fold-3d-repeat.md`, T3 and T3b).
 *
 * Read from the geometry, before folding: whatever the engine would answer
 * for folding it again — along a crease a zero turn, along a free line a
 * turn on by the same angle, the raised wing folded on to 180° — no answer
 * is the step's mirror. Whether the paper the mirror would fold still holds
 * what the step did is another question (`stillHeld`).
 *
 * - **The line**: the source's line on the sheet is its own mirror. A free
 *   line's two points, the crease the step names, or the line an axiom gave
 *   on the face its letter is read on (`on`).
 * - **The moving paper**: each piece of the paper the source's analysis
 *   moves has its mirror covered by pieces of its plane that face the way it
 *   faces (`ownPaper`). Across a mirror that turns the paper over — the two
 *   layers of a book across its spine, behind — a piece's mirror faces the
 *   other way, and the same letter turns it the other way: such a step is
 *   never its own mirror, whatever later steps do to the paper at its `on`.
 * - **The letter**: the step and its mirror turn their paper the same way,
 *   read on the faces of `before` they name (`on`), or as its viewer sees
 *   it where the source names none — a mirror that gained a face (R7)
 *   included (`lettersAlike`).
 * - **The rest** — the angle, `up`, the landing, the choices but the root —
 *   the source's, to within the tolerance.
 */
function ownMirror(
  item: RepeatSourceStep,
  mirrored: RepeatMirrored,
  read: OwnMirrorReading
): boolean {
  const source = item.op;
  const { op } = mirrored;
  if (
    (source.kind !== 'valley' && source.kind !== 'mountain') ||
    (op.kind !== 'valley' && op.kind !== 'mountain')
  )
    return false;
  if (op.up !== source.up || Math.abs((op.angle ?? 180) - (source.angle ?? 180)) > REPEAT_TOL)
    return false;
  if (
    !sameLanding(op, source) ||
    !sameJson(unrooted(mirrored.choices), unrooted(item.choices), REPEAT_TOL)
  )
    return false;
  return lettersAlike(read.before, source, op) && ownLine(source, read) && ownPaper(read);
}

/** A plain fold's choices but the root, which `ownLine` reads as the line it gave. */
function unrooted(choices: FoldChoices | undefined): Omit<FoldChoices, 'root'> {
  const { root: _root, ...rest } = choices ?? {};
  return rest;
}

/** Whether two plain folds land alike: outermost, or against the same layers, by their points. */
function sameLanding(a: FoldPlainOp, b: FoldPlainOp): boolean {
  const targets = (op: FoldPlainOp) => (op.landing?.kind === 'against' ? op.landing.targets : null);
  const [x, y] = [targets(a), targets(b)];
  if (!x || !y) return x === y;
  return (
    x.length === y.length &&
    x.every((p) => y.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < REPEAT_TOL))
  );
}

/**
 * Which way a plain fold read in `state` turns the paper it moves: toward
 * the front of the face it is read on (`on`) for a valley, away from it for
 * a mountain, in that face's plane; where it names none, toward the state's
 * viewer for a valley, as they see it. Null where no face holds its `on`.
 */
function turning(
  state: RepeatState,
  op: FoldPlainOp
): { toward: FoldVec3; plane: number | null } | null {
  const sign = op.kind === 'valley' ? 1 : -1;
  if (op.on === undefined) {
    const [x, y, z] = viewEye(state.view);
    return { toward: [sign * x, sign * y, sign * z], plane: null };
  }
  const face = faceHoldingOrNull(state, op.on);
  if (face === null) return null;
  const { pose, plane } = state.faces[face]!;
  const [x, y, z] = frontOf(pose);
  return { toward: [sign * x, sign * y, sign * z], plane };
}

/**
 * Whether two plain folds read in `state` turn their paper the same way
 * (`turning`): read on faces, in one plane; a letter read as the viewer
 * sees it, against one read on a face lying square to their line of sight.
 */
function lettersAlike(state: RepeatState, a: FoldPlainOp, b: FoldPlainOp): boolean {
  const [x, y] = [turning(state, a), turning(state, b)];
  if (!x || !y || (x.plane !== null && y.plane !== null && x.plane !== y.plane)) return false;
  return dot(x.toward, y.toward) > 1 - REPEAT_TOL;
}

/** Whether a plain fold's line is its own mirror on the sheet (`ownMirror`). */
function ownLine(source: FoldPlainOp, { before, map, analysed }: OwnMirrorReading): boolean {
  const { line } = source;
  switch (line.via) {
    case 'free':
      return fixedLine(map, toPoint(line.through[0]), toPoint(line.through[1]));
    case 'crease': {
      const crease = creaseHolding(before.creases, line.at);
      return crease !== null && fixedLine(map, crease.a, crease.b);
    }
    case 'axiom': {
      // The line it gave, in the plane of the face it is read on, taken back to that face's paper.
      const at = source.on === undefined ? null : faceHoldingOrNull(before, source.on);
      const face = at === null ? undefined : before.faces[at];
      if (!face || !analysed || (analysed.spatial && analysed.spatial.plane !== face.plane))
        return false;
      const sheet = transformLine(invertIsometry(face.inPlane), analysed.analysis.line);
      const length = Math.hypot(sheet.n[0], sheet.n[1]);
      if (!(length > REPEAT_TOL)) return false;
      const unit: FoldModelLine = {
        n: [sheet.n[0] / length, sheet.n[1] / length],
        d: sheet.d / length,
      };
      return fixedLine(map, pointOnLine(unit, 0), pointOnLine(unit, 1));
    }
  }
}

/** Whether the line through sheet points `a` and `b` is its own mirror: both their mirrors lie on it. */
function fixedLine(map: FoldIsometry, a: Point, b: Point): boolean {
  const line = lineThrough(a, b);
  return (
    line !== null &&
    [a, b].every((p) => Math.abs(sideOf(line, applyIsometry(map, p))) <= REPEAT_TOL)
  );
}

/**
 * Whether the paper a step moves is its own mirror, as it lies in `before`:
 * each piece's mirror is covered, to the area, by pieces of its plane whose
 * fronts look the way its own does, so the same letter turns each the same
 * way. To within Repeat's tolerance on the sheet, as the line is read
 * (`fixedLine`): a sliver along a piece's rim no wider than
 * {@link REPEAT_TOL} is no paper missing. Pieces are parts of distinct
 * faces, so none is counted twice. No paper is no mirror of any.
 */
function ownPaper({ before, map, material }: OwnMirrorReading): boolean {
  const pieces: { ring: readonly Point[]; face: RepeatFace }[] = [];
  for (const { pieces: rings, faces } of material)
    for (const [k, ring] of rings.entries()) {
      const face = faces?.[k];
      if (face === undefined) return false;
      pieces.push({ ring, face: before.faces[face]! });
    }
  return (
    pieces.length > 0 &&
    pieces.every(({ ring, face }) => {
      const mirrored = ring.map((p) => applyIsometry(map, p));
      let covered = 0;
      for (const other of pieces) {
        if (
          other.face.plane !== face.plane ||
          dot(frontOf(other.face.pose), frontOf(face.pose)) <= 0
        )
          continue;
        const area = Math.abs(polygonArea(overlap(mirrored, other.ring)));
        if (area >= 1e-12) covered += area;
      }
      return Math.abs(covered - Math.abs(polygonArea(ring))) <= rimLength(ring) * REPEAT_TOL;
    })
  );
}

/** The length of a ring's rim. */
function rimLength(ring: readonly Point[]): number {
  return ring.reduce((sum, p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return sum + Math.hypot(q.x - p.x, q.y - p.y);
  }, 0);
}

/**
 * Whether the paper a step's mirror would fold, `current`, still holds what
 * the step did, as its range left it (R10): along each crease the step
 * changed — where its angles before the step and after it differ — `current`
 * holds the angles the range's last state, `end`, holds. A Repeat is added
 * after the step on screen, which can be later than the range: a raise its
 * own mirror, laid flat again before that step, is not held there, and its
 * mirror is folded like any other step's. A step undone by a later step of
 * the range itself is read as held, and left out
 * (`implementation-plans/fold-3d-repeat.md`, Later).
 */
function stillHeld(
  before: RepeatState,
  after: RepeatState,
  current: RepeatState,
  end: RepeatState
): boolean {
  const changed = [...after.creases, ...before.creases].filter(
    (crease) => !crease.border && !sameAnglesAlong(before, after, crease)
  );
  return changed.every((crease) => sameAnglesAlong(current, end, crease));
}

/**
 * Whether two states hold the same angles all along sheet segment `s`: at
 * the middle of each piece that the ends of either state's creases on it cut
 * it into, the angle each holds there along `s` (`angleAlong`).
 */
function sameAnglesAlong(a: RepeatState, b: RepeatState, s: RepeatSegment): boolean {
  const cuts = [0, 1];
  for (const state of [a, b])
    for (const crease of state.creases)
      for (const end of [crease.a, crease.b]) {
        const t = segmentParameter(s, end);
        if (t !== null && t > 0 && t < 1) cuts.push(t);
      }
  cuts.sort((x, y) => x - y);
  for (let k = 1; k < cuts.length; k++) {
    const [from, to] = [cuts[k - 1]!, cuts[k]!];
    if (to - from < 1e-7) continue;
    const t = (from + to) / 2;
    const p = { x: s.a.x + t * (s.b.x - s.a.x), y: s.a.y + t * (s.b.y - s.a.y) };
    if (angleAlong(a, s, p) !== angleAlong(b, s, p)) return false;
  }
  return true;
}

/**
 * The angle `state` holds at sheet point `p` along segment `s`: its crease
 * there that runs along `s`, else 0, the paper uncreased. A crease mark lies
 * flat.
 */
function angleAlong(state: RepeatState, s: RepeatSegment, p: Point): number {
  const crease = state.creases.find(
    (c) =>
      !c.border &&
      segmentHolds(c, p) &&
      segmentParameter(s, c.a) !== null &&
      segmentParameter(s, c.b) !== null
  );
  return crease?.units ?? 0;
}

/**
 * Whether a mirrored step on an all-flat range is its source step itself,
 * refused as the zero turn it is (R10, as it always was there): a fold along
 * a crease that is its own mirror, which the paper it folds already holds
 * where the source left it. Flat rows stay as they were; a range read
 * through the poses asks `ownMirror` instead.
 *
 * Its points are the source's reflected, so they match to within the
 * tolerance, not to the bit. A seed names its flaps by a point inside each,
 * which the mirror picks afresh inside the mirrored flaps (`flapMaterial`'s
 * witnesses), so only how many flaps it names is compared.
 */
function refusedAsOwnMirror(
  item: RepeatSourceStep,
  mirrored: RepeatMirrored,
  refusal: FoldRefusalBody
): boolean {
  const { op } = mirrored;
  const flapsCounted = (each: FoldOp): unknown =>
    'seed' in each && each.seed.scope === 'flaps'
      ? { ...each, seed: { scope: 'flaps', flaps: each.seed.at.length } }
      : each;
  return (
    (op.kind === 'valley' || op.kind === 'mountain') &&
    op.line.via === 'crease' &&
    refusal.code === 'invalid_turn' &&
    'units' in refusal &&
    refusal.units === 0 &&
    sameJson(
      { op: flapsCounted(op), ...(mirrored.choices ? { choices: mirrored.choices } : {}) },
      { op: flapsCounted(item.op), ...(item.choices ? { choices: item.choices } : {}) },
      REPEAT_TOL
    )
  );
}

/**
 * Transactional preparation, as a search (`engine/foldSearch.ts`) that yields
 * between engine calls. The caller owns source states; this owns and
 * releases all trial states, however it ends. Out of time, it is blocked as
 * too long (`repeat_limit`) at the source operation it had reached.
 */
export function* prepareRepeatSearch(
  engine: FoldEngineCalls & FoldEngineCompoundCalls,
  request: RepeatRequest,
  options?: RepeatPreparationOptions
): FoldSearch<RepeatPrepared> {
  const owned: number[] = [];
  let index = 0;
  let recipe: FoldRepeatOp | undefined;
  const entries: FoldRepeatEntry[] = [];
  /** Per source operation, the variant of its mirror that passed: 0 the predicted one (`mirrorVariants`). */
  const matched: number[] = [];
  try {
    if (!request.steps.length || request.steps.length > 128)
      throw new RepeatFailure('repeat_limit');
    // A 3D turn of the view has no mirror yet (L21): refused at the turn, before anything is folded.
    const turn3d = request.steps.findIndex((step) => step.op.kind === 'rotate-3d');
    if (turn3d >= 0) {
      index = turn3d;
      throw new RepeatFailure('repeat_turn_3d');
    }
    const reader = options?.reader ?? repeatReader(engine, request);
    const read = new Map<number, RepeatState>();
    // Each state once: handles are never reused while the preparation holds them.
    const readOnce = (state: number): RepeatState => {
      let found = read.get(state);
      if (!found) read.set(state, (found = readState(engine, state, reader)));
      return found;
    };
    const verified = verifiedSymmetryFrame(readOnce(request.steps[0]!.before), request.axis);
    if (!verified) throw new RepeatFailure('repeat_axis');
    const { side } = verified.symmetry;
    const map = reflection(request.axis);
    recipe = {
      kind: 'repeat',
      axis: request.axis,
      // Said, never folded: the steps are mirrored already. A tilted mirror is stored as the same side is (R5).
      ...(side === 'behind' ? { side } : {}),
      source: request.source,
      parentState: engine.fingerprint(request.parent),
      steps: [],
    };
    const sourceFrames = sourceFramesOf(request);
    // The parent's frame out of the range's start, as far as the range says:
    // the range end's. Onto a later state, steps between that moved the frame
    // are not sent; what this carries there, no paper confirms (`viewFrameBetween`).
    const parentFrame = sourceFrames.at(-1) ?? null;
    // The parent's card camera (R8), read when a mirrored fold first needs it.
    let eye: FoldVec3 | undefined;
    const parentEye = (): FoldVec3 =>
      (eye ??= request.eye ?? viewEye(readOnce(request.parent).view));
    // The states the entries kept land, the parent first, and each one's frame.
    const states: number[] = [request.parent];
    const frames: RepeatPose[] = [IDENTITY_POSE];
    // Per source position, the kept state it corresponds to: a step left out lands none (R10).
    const keptAt: number[] = [0];
    let current = request.parent;
    for (index = 0; index < request.steps.length; index++) {
      yield;
      const item = request.steps[index]!;
      const frame = frames.at(-1)!;
      const before = readOnce(item.before),
        target = readOnce(current);
      if (item.op.kind === 'unfold-to') {
        const targetIndex = returnIndex(request, index);
        if (targetIndex === null) throw new RepeatFailure('repeat_return_target');
        const kept = keptAt[targetIndex]!;
        const targetState = states[kept]!;
        const returned = engine.returnTo(current, targetState, foldReturnHistory(states, kept));
        if (returned.status !== 'ok') throw RepeatFailure.refused(returned.refusal);
        owned.push(returned.state);
        const after = inFrame(readOnce(item.after), sourceFrames[index]!, sourceFrames[index + 1]!);
        verifyMaterial(
          before,
          after,
          target,
          inFrame(readOnce(returned.state), frame, frames[kept]!),
          map,
          side
        );
        matched.push(0);
        entries.push({
          op: {
            ...item.op,
            source: {
              path: request.source.revision,
              state: engine.fingerprint(current),
              targetState: engine.fingerprint(targetState),
            },
          },
          returnTo: kept,
          expect: returned.fingerprint,
          sourceStep: item.id,
        });
        current = returned.state;
        states.push(current);
        frames.push(frames[kept]!);
        keptAt.push(states.length - 1);
        continue;
      }
      const after = inFrame(readOnce(item.after), sourceFrames[index]!, sourceFrames[index + 1]!);
      let material: RepeatMaterial[] = movingMaterial(before, after);
      let analysed: FoldAnalysed | null = null;
      if (
        item.op.kind === 'valley' ||
        item.op.kind === 'mountain' ||
        item.op.kind === 'precrease' ||
        item.op.kind === 'unfold' ||
        item.op.kind === 'refold'
      ) {
        const answer = engine.analyse(item.before, item.op, item.choices);
        if (answer.status !== 'ok') throw RepeatFailure.refused(answer.refusal);
        analysed = answer;
        material = flapMaterial(before, answer.analysis, answer.spatial?.plane);
      }
      // Onto a 3D parent, an op that needs flat paper is refused before folding (R12).
      const placed = reader === 'poses' && isPlacedFoldState(engine.summary(current));
      // A view operation turns the whole model: the range's mirror, carried
      // from its start to these two states, is the frame it is read through
      // where the paper confirms it (R13).
      const view =
        reader === 'poses' && (item.op.kind === 'turn' || item.op.kind === 'rotate') && parentFrame
          ? composePose(
              frame,
              composePose(
                parentFrame,
                composePose(verified.frame, invertPose(sourceFrames[index]!))
              )
            )
          : undefined;
      const predicted = mirrorOperation(
        item.op,
        item.choices,
        before,
        target,
        map,
        side,
        material,
        {
          after,
          placed,
          ...(view ? { view } : {}),
        }
      );
      if (
        reader === 'poses' &&
        ownMirror(item, predicted, { before, map, material, analysed }) &&
        stillHeld(before, after, target, readOnce(request.steps.at(-1)!.after))
      ) {
        // Left out before folding (R10): its mirror is the step itself, and the paper it would fold still holds
        // what the step did, as the range left it. Its returns count the entries kept.
        matched.push(0);
        keptAt.push(states.length - 1);
        continue;
      }
      // The mirror as predicted, then the ways it could turn as the viewer
      // sees it: each is folded and tested (`verifyMaterial`), and only one
      // way may pass.
      const variants = mirrorVariants(engine, current, target, predicted, side);
      const candidates: {
        entry: FoldRepeatEntry;
        state: number;
        variant: number;
        frame: RepeatPose;
      }[] = [];
      /** Why the predicted mirror failed: the reason a refusal gives. */
      let predictedReason: RepeatFailure | null = null;
      /** On an all-flat range, the predicted mirror is the source step itself, refused as a zero turn (R10). */
      let unchanged = false;
      for (const [variant, mapped] of variants.entries()) {
        let reason = new RepeatFailure('repeat_order');
        let unresolved = false;
        const tryCandidate = (asked: FoldOp, choices?: FoldChoices) => {
          let op = asked;
          let result = engine.step(current, op, choices);
          // The source said no `up`, needing none; its mirror lays the model flat off the table and does (R8).
          if (
            result.status !== 'ok' &&
            result.refusal.code === 'needs_up' &&
            (op.kind === 'valley' || op.kind === 'mountain') &&
            op.on !== undefined &&
            op.up === undefined
          ) {
            const on = op.on;
            op = { ...op, up: 'front' };
            result = engine.step(current, op, choices);
            if (result.status === 'ok') {
              const trial = result;
              let up: FoldPaperSide;
              try {
                up = upSeen(
                  readOnce(trial.state),
                  on,
                  frameAfter(frame, trial.rebase),
                  parentEye()
                );
              } catch (error) {
                engine.release([trial.state]);
                throw error;
              }
              if (up === 'back') {
                engine.release([trial.state]);
                op = { ...op, up };
                result = engine.step(current, op, choices);
              }
            }
          }
          if (result.status !== 'ok') {
            if (
              reader === 'scene' &&
              variant === 0 &&
              refusedAsOwnMirror(
                item,
                { op: asked, ...(choices ? { choices } : {}) },
                result.refusal
              )
            )
              unchanged = true;
            reason = RepeatFailure.refused(result.refusal);
            // Native replay refuses unresolved choices; it never chooses an order.
            unresolved =
              (result.refusal.code === 'choice_needed' && result.refusal.choice === 'completion') ||
              (result.refusal.code === 'choice_broken' && result.refusal.broken === 'not_unique');
            return;
          }
          owned.push(result.state);
          const landed = frameAfter(frame, result.rebase);
          try {
            verifyMaterial(
              before,
              after,
              target,
              inFrame(readOnce(result.state), frame, landed),
              map,
              side
            );
          } catch (error) {
            if (error instanceof RepeatFailure) {
              reason = error;
              engine.release([result.state]);
              owned.pop();
              return;
            }
            throw error;
          }
          if (!candidates.some((c) => c.entry.expect === result.fingerprint))
            candidates.push({
              state: result.state,
              variant,
              frame: landed,
              entry: {
                op,
                ...(choices ? { choices } : {}),
                expect: result.fingerprint,
                sourceStep: item.id,
              },
            });
          else {
            engine.release([result.state]);
            owned.pop();
          }
        };
        // The landing/opening already chosen in the source is part of the
        // operation. A successful native replay has a unique result under those
        // choices. Do not enumerate alternate tuck positions or moving sets.
        // The other ways of the mirror are folded in the predicted one's slice.
        if (variant === 0) yield;
        tryCandidate(mapped.op, mapped.choices);
        if (!candidates.some((c) => c.variant === variant) && unresolved) {
          // Inserted M/V is resolved by the bridge through this same public tuck
          // operation. Query its remaining orders with the saved targets fixed;
          // the general M/V authoring query intentionally searches all landings.
          const queryOp: FoldOp =
            (mapped.op.kind === 'valley' || mapped.op.kind === 'mountain') &&
            mapped.op.landing?.kind === 'against'
              ? {
                  kind: 'tuck',
                  direction: mapped.op.kind,
                  line: mapped.op.line,
                  seed: mapped.op.seed,
                  moving: mapped.op.moving,
                  target: mapped.op.landing.targets[0]!,
                  additionalTargets: mapped.op.landing.targets.slice(1),
                }
              : mapped.op;
          let first = engine.orderSelection(current, queryOp, mapped.choices, {
            index: 0,
            batch: 0,
          });
          for (let batch = 1; first.status === 'ok' && !first.count.exact && batch <= 8; batch++) {
            yield;
            first = engine.orderSelection(current, queryOp, mapped.choices, { index: 0, batch });
          }
          // This way of the mirror has no order: it does not land.
          if (first.status !== 'ok') reason = RepeatFailure.refused(first.refusal);
          // Orders past the cap could hold a match: no way of the mirror can be ruled in or out.
          else if (!first.count.exact || first.count.orders > 64)
            throw new RepeatFailure('repeat_order_limit');
          else
            for (let n = 0; n < first.count.orders; n++) {
              yield;
              const order =
                n === 0
                  ? first
                  : engine.orderSelection(current, queryOp, mapped.choices, { index: n, batch: 8 });
              if (order.status !== 'ok') throw RepeatFailure.refused(order.refusal);
              const choices: FoldChoices = {
                ...mapped.choices,
                ...(order.completion ? { completion: order.completion } : {}),
              };
              tryCandidate(
                mapped.op.kind === 'pleat' && order.pleat
                  ? { ...mapped.op, resolved: order.pleat }
                  : mapped.op,
                Object.keys(choices).length ? choices : undefined
              );
            }
        }
        engine.releaseOrderSearch?.(current);
        if (variant === 0) predictedReason = reason;
      }
      if (!candidates.length && unchanged) {
        // Left out: the paper already holds it, and its returns count the entries kept.
        matched.push(0);
        keptAt.push(states.length - 1);
        continue;
      }
      if (!candidates.length) throw predictedReason ?? new RepeatFailure('repeat_order');
      // Two ways of turning the mirror both pass, landing differently: which
      // one the source means is not known, and Repeat does not guess.
      if (new Set(candidates.map((c) => c.variant)).size > 1)
        throw new RepeatFailure('repeat_ambiguous');
      matched.push(candidates[0]!.variant);
      const selected = candidates.find((c) => c.entry.expect === request.selections?.[index]);
      if (candidates.length > 1 && !selected)
        return {
          status: 'choice',
          step: index,
          prefix: { ...recipe, steps: entries },
          candidates: candidates.map((c) => c.entry),
        };
      const chosen = selected ?? candidates[0]!;
      for (const candidate of candidates)
        if (candidate !== chosen) {
          engine.release([candidate.state]);
          owned.splice(owned.indexOf(candidate.state), 1);
        }
      entries.push(chosen.entry);
      current = chosen.state;
      states.push(current);
      frames.push(chosen.frame);
      keptAt.push(states.length - 1);
    }
    // Every step its own mirror — a precrease along the axis, a wall across
    // the diagonal through it — leaves the model as it was: nothing to add.
    if (!entries.length || entries.at(-1)!.expect === recipe.parentState)
      throw new RepeatFailure('repeat_nothing');
    return { status: 'ready', op: { ...recipe, steps: entries }, matched };
  } catch (error) {
    const failure =
      error instanceof FoldSearchStopped && error.reason === 'budget'
        ? new RepeatFailure('repeat_limit')
        : error;
    if (failure instanceof RepeatFailure)
      return {
        status: 'blocked',
        step: index,
        code: failure.code,
        ...(failure.refusal ? { refusal: failure.refusal, op: request.steps[index]?.op.kind } : {}),
        ...(recipe && entries.length ? { prefix: { ...recipe, steps: entries } } : {}),
      };
    throw error;
  } finally {
    engine.releaseOrderSearch?.(request.parent);
    engine.release(owned);
  }
}

/**
 * The ways a source step's mirror may be folded, the predicted one first
 * (`mirrorOperation`). A mirror read on its paper — one that names its
 * reference face, `on` — is folded only that way: its letter is on the
 * paper, which the mirror keeps (R6). Any other is also folded the other
 * direction, as the viewer sees it (`otherDirection`); and behind, a reverse
 * fold's or crimp's openings by the upper block the target's analysis lists
 * over the mirrored source's (in the model, the source's upper block is the
 * lower one behind). The preparation folds each and keeps the one Repeat's
 * test passes.
 */
export function mirrorVariants(
  engine: FoldEngineCompoundCalls,
  state: number,
  target: RepeatState,
  predicted: RepeatMirrored,
  side: RepeatSide
): RepeatMirrored[] {
  if (
    readOnItsPaper(predicted.op) ||
    ((predicted.op.kind === 'squash' || predicted.op.kind === 'pleat') && predicted.op.plane)
  )
    return [predicted];
  const variants = [predicted];
  const other = otherDirection(predicted);
  if (other) variants.push(other);
  if (side === 'behind') {
    const lowered = openingsBehind(engine, state, target, predicted);
    if (lowered) variants.push(lowered);
  }
  return variants;
}

/**
 * A reverse fold's or crimp's openings behind: per opening stored, the one
 * opening of the target's whose lower block holds the mirrored witnesses of
 * the source's upper block, and whose upper block holds none; null when the
 * step stores none, or any has no such opening, or more than one.
 */
function openingsBehind(
  engine: FoldEngineCompoundCalls,
  state: number,
  target: RepeatState,
  mirrored: RepeatMirrored
): RepeatMirrored | null {
  const { op, choices } = mirrored;
  if (
    !choices?.opening?.length ||
    (op.kind !== 'inside-reverse' && op.kind !== 'outside-reverse' && op.kind !== 'crimp')
  )
    return null;
  const { opening: stored, ...rest } = choices;
  const asked = engine.compoundAnalysis(
    state,
    op as FoldEngineCompoundOp,
    Object.keys(rest).length ? rest : undefined
  );
  if (asked.status !== 'ok') return null;
  const flaps =
    asked.family === 'reverse'
      ? asked.analysis.flaps
      : asked.family === 'crimp'
        ? asked.analysis.tip.flaps
        : null;
  if (!flaps) return null;
  const at = new Map(target.faces.map((face, index) => [face.id, index]));
  const holds = (faces: readonly number[], point: SheetPoint) =>
    faces.some((id) => {
      const index = at.get(id);
      return (
        index !== undefined && insideConvex(target.faces[index]!.ring, toPoint(point), REPEAT_TOL)
      );
    });
  const openings = flaps.flatMap((flap) => flap.openings);
  const lowered = [];
  for (const { upper } of stored ?? []) {
    const matching = openings.filter(
      (each) => upper.every((p) => holds(each.lower, p)) && !upper.some((p) => holds(each.upper, p))
    );
    if (matching.length !== 1) return null;
    lowered.push(matching[0]!.stored);
  }
  return { op, choices: { ...rest, opening: lowered } };
}
