/**
 * Insert's re-seat of a stored opening (`implementation-plans/fold-insert-step.md`,
 * "Re-seating a stored opening"). A reverse fold or a crimp stores, per flap
 * of its tip that opens more than one way, the opening it took: its upper
 * block, one witness per face, the face's centroid on the sheet
 * (`FoldOpeningChoice`). Replay finds the face holding each witness and takes
 * the one offered opening whose block holds them all (`Tip::choose` and
 * `Tip::named`, `crates/oristudio-fold/src/compound/reverse.rs`). An inserted
 * crease that cuts a face of that block in two can leave only one piece in
 * the tip, and the old centroid can lie on the other: the stored opening then
 * names a face outside the tip and the step is refused (`choice_broken`,
 * `opening`), though the paper and the fold are as they were.
 *
 * So the opening is chosen again on the new parent, among the openings the
 * engine offers there, by the paper it raised:
 *
 * 1. **The opening stored.** On the old parent, per stored opening, the
 *    offered one whose own witnesses are the stored ones, within 1e-9;
 *    failing that, the one whose upper block holds every face a stored
 *    witness lies in, where no offered lower block holds them all too (the
 *    engine reads a lower block when no upper one names the faces). One
 *    each, of distinct flaps, every flap that opens more than one way among
 *    them. A file can also name the one opening of a flap that opens one
 *    way, which the engine takes as it takes any (`Tip::named` reads every
 *    flap's openings), so every flap's are read here too. U: their upper
 *    faces.
 * 2. **Only where it was cut.** An inserted crease cuts a face of U, as the
 *    re-seat decides it (`cuts`). A step it did not cut keeps what it stores.
 * 3. **The openings offered now**, asked of the new parent with no opening
 *    named: as many flaps opening more than one way as before.
 * 4. **The pieces.** T: the new tip's faces that are pieces of a face of U.
 *    The inserted creases are flat, so each new face lies in one old face:
 *    the one holding its centroid more than 1e-9 inside (the re-seat's
 *    `faceHolding`), which must hold its every vertex. Each face of U keeps
 *    a piece in the tip.
 * 5. **The match.** Per stored opening, the one offered opening whose upper
 *    block is its T, of distinct flaps, every flap that opens more than one
 *    way among them; each stored by its own witnesses, in the new parent's
 *    flap order.
 *
 * Never a guess: anything short of exactly one answer at each step keeps what
 * the step stores, and `reseatFoldStep` keeps the witnesses as its move pass
 * left them, as it did before this re-seat: the step folds, or breaks, as it
 * did. Both parents are asked with the step's root, which places an axiom's
 * line, and without its completion, which no analysis reads.
 *
 * Pure and synchronous over the engine's calls, with states as handles and as
 * their caller reads them, once.
 */
import type { Point } from '../../lib/geometry';
import { insideConvex, polygonCentroid, toPoint } from '../canvas/foldCanvasGeometry';
import type {
  FoldChoices,
  FoldOp,
  FoldOpeningChoice,
  SheetPoint,
} from '../document/foldSequenceDocument';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import type { FoldEngineCompoundOp } from '../engine/foldEngineCompoundWire';
import type { FoldOpening, FoldTipFlap } from '../engine/foldEngineReverseWire';
import type { RepeatFace, RepeatState } from '../repeat/repeatState';
import { faceHolding } from './foldSameStep';

/** How near the engine's own witnesses lie to the stored ones to be them. */
const SAME_WITNESS = 1e-9;
/** How far outside the old face holding it a new face's vertex may lie: the engine's TOL. */
const PIECE = 1e-6;

/** A parent of the step: its handle, which the engine is asked of, and its faces, read once by the caller. */
export interface FoldOpeningParent {
  handle: number;
  read: () => RepeatState;
}

/** A step whose stored opening may be chosen again. */
export interface FoldOpeningReseatInput {
  /** The op as stored: what landed on the old parent. */
  stored: FoldOp;
  /** The op re-seated around the inserted creases: what folds on the new parent. */
  op: FoldOp;
  /** Its choices, their opening as stored. */
  choices: FoldChoices | undefined;
  /** The state the step landed from before the insert. */
  oldParent: FoldOpeningParent;
  newParent: FoldOpeningParent;
  /** Whether an inserted crease cuts a face, by its ring on the sheet: the re-seat's own test. */
  cuts(ring: readonly Point[]): boolean;
}

/**
 * Why a stored opening is kept, by the first rule with no one answer:
 *
 * - `none`: no opening stored, or no reverse fold or crimp;
 * - `unasked`: the engine refused the analysis on a parent;
 * - `unnamed`: on the old parent, a stored opening names no one offered
 *   opening, or two name one flap's, or a flap that opens more than one way
 *   has none named;
 * - `uncut`: no inserted crease cuts a face of their upper blocks;
 * - `flaps`: the new parent has another number of flaps opening more than
 *   one way;
 * - `pieces`: a face of the new tip lies in no one old face, or a face of an
 *   upper block keeps no piece in the tip;
 * - `unmatched`: a block's pieces are no offered upper block, or several, or
 *   two blocks' pieces are blocks of one flap, or a flap that opens more than
 *   one way is matched by none;
 * - `same`: the openings matched store what the step stores, point for
 *   point.
 */
export type FoldOpeningKept =
  'none' | 'unasked' | 'unnamed' | 'uncut' | 'flaps' | 'pieces' | 'unmatched' | 'same';

/**
 * The opening chosen again, each flap's by the engine's own witnesses; or
 * why the stored one is kept, and it, the same object.
 */
export type FoldOpeningReseated =
  | { status: 'reopened'; opening: readonly FoldOpeningChoice[] }
  | { status: 'kept'; why: FoldOpeningKept; opening: readonly FoldOpeningChoice[] | undefined };

/** An offered opening, with the flap it opens. */
interface Offered {
  flap: number;
  opening: FoldOpening;
}

/** A tip as the analysis gives it: its faces, and each flap's openings. */
interface AskedTip {
  tip: readonly number[];
  flaps: readonly FoldTipFlap[];
}

/** The stored opening of `input`'s step chosen again on its new parent (see the module notes). */
export function reseatFoldOpening(
  engine: FoldEngineCompoundCalls,
  input: FoldOpeningReseatInput
): FoldOpeningReseated {
  const { stored, op, choices } = input;
  const opening = choices?.opening;
  const kept = (why: FoldOpeningKept): FoldOpeningReseated => ({ status: 'kept', why, opening });
  if (!opening?.length || !opensFlaps(stored) || !opensFlaps(op)) return kept('none');

  // 1. The opening stored, and U, its upper faces on the old parent.
  const before = tipAsked(engine, input.oldParent.handle, stored, choices);
  if (!before) return kept('unasked');
  const old = input.oldParent.read();
  const named = namedOpenings(opening, before.flaps, old);
  if (!named || !namesEvery(choosing(before), named)) return kept('unnamed');
  const oldFaces = facesById(old);
  const blocks: RepeatFace[][] = [];
  for (const { opening: block } of named) {
    const faces = block.upper.map((id) => oldFaces.get(id));
    if (!faces.every(isFace)) return kept('unnamed');
    blocks.push(faces);
  }
  // 2. Only where an inserted crease cut it.
  if (!blocks.some((faces) => faces.some((face) => input.cuts(face.ring)))) return kept('uncut');

  // 3. The openings offered now.
  const after = tipAsked(engine, input.newParent.handle, op, choices);
  if (!after) return kept('unasked');
  if (choosing(after).length !== choosing(before).length) return kept('flaps');
  const holders = pieceHolders(after.tip, input.newParent.read(), old);
  if (!holders) return kept('pieces');

  // 4 and 5. Per stored opening, T, and the one offered opening raising it.
  const chosen = new Map<number, Offered>();
  for (const faces of blocks) {
    const upper = new Set(faces.map((face) => face.id));
    const pieces = new Set<number>();
    const withPiece = new Set<number>();
    for (const [id, holder] of holders) {
      if (!upper.has(holder)) continue;
      pieces.add(id);
      withPiece.add(holder);
    }
    if (withPiece.size !== upper.size) return kept('pieces');
    const match = only(offered(after.flaps, (each) => sameFaces(each.upper, pieces)));
    if (!match || chosen.has(match.flap)) return kept('unmatched');
    chosen.set(match.flap, match);
  }
  if (!namesEvery(choosing(after), [...chosen.values()])) return kept('unmatched');
  const reopened = after.flaps.flatMap((flap) => {
    const picked = chosen.get(flap.index);
    return picked ? [picked.opening.stored] : [];
  });
  if (sameOpenings(reopened, opening)) return kept('same');
  return { status: 'reopened', opening: reopened };
}

/** Whether every flap of `flaps` has an opening among `named`. */
function namesEvery(flaps: readonly FoldTipFlap[], named: readonly Offered[]): boolean {
  return flaps.every((flap) => named.some((each) => each.flap === flap.index));
}

/** Whether `op` stores an opening per flap: a reverse fold, either kind, or a crimp. */
function opensFlaps(op: FoldOp): boolean {
  return op.kind === 'inside-reverse' || op.kind === 'outside-reverse' || op.kind === 'crimp';
}

/**
 * The tip `op` folds from `state` and how each flap opens, as the engine
 * offers it with no opening named: a reverse fold's analysis, or a crimp's at
 * its first line. Asked with the step's root alone; null when refused.
 */
function tipAsked(
  engine: FoldEngineCompoundCalls,
  state: number,
  op: FoldOp,
  choices: FoldChoices | undefined
): AskedTip | null {
  const asked = engine.compoundAnalysis(
    state,
    op as FoldEngineCompoundOp,
    choices?.root ? { root: choices.root } : undefined
  );
  if (asked.status !== 'ok') return null;
  if (asked.family === 'reverse') return asked.analysis;
  if (asked.family === 'crimp') return asked.analysis.tip;
  return null;
}

/** The flaps of a tip that open more than one way, in its order: those the engine stores an opening for. */
function choosing(tip: AskedTip): FoldTipFlap[] {
  return tip.flaps.filter((flap) => flap.openings.length > 1);
}

/**
 * Per stored opening, the offered one it names on the old parent, among
 * every flap's (see the module notes, step 1); null unless each names one,
 * and no two one flap's.
 */
function namedOpenings(
  stored: readonly FoldOpeningChoice[],
  flaps: readonly FoldTipFlap[],
  old: RepeatState
): Offered[] | null {
  const named = new Map<number, Offered>();
  for (const { upper } of stored) {
    const exact = offered(flaps, (each) => sameWitnesses(each.stored.upper, upper));
    const one = exact.length > 0 ? only(exact) : heldBlock(upper, flaps, old);
    if (!one || named.has(one.flap)) return null;
    named.set(one.flap, one);
  }
  return [...named.values()];
}

/**
 * The one offered opening whose upper block holds every face of `old` a
 * witness lies in, where no offered lower block holds them all; null for a
 * witness in no face, or no such opening, or several.
 */
function heldBlock(
  witnesses: readonly SheetPoint[],
  flaps: readonly FoldTipFlap[],
  old: RepeatState
): Offered | null {
  const faces: number[] = [];
  for (const witness of witnesses) {
    const face = faceHolding(old, toPoint(witness));
    if (!face) return null;
    faces.push(face.id);
  }
  const holds = (block: readonly number[]) => faces.every((id) => block.includes(id));
  if (offered(flaps, (each) => holds(each.lower)).length > 0) return null;
  return only(offered(flaps, (each) => holds(each.upper)));
}

/**
 * Each face of the new tip, by id, with the old face it is a piece of: the
 * one holding its centroid more than 1e-9 inside, which holds its every
 * vertex within 1e-6. Null when a face is not read, or is no one old face's
 * piece.
 */
function pieceHolders(
  tip: readonly number[],
  now: RepeatState,
  old: RepeatState
): Map<number, number> | null {
  const faces = facesById(now);
  const holders = new Map<number, number>();
  for (const id of tip) {
    const face = faces.get(id);
    const holder = face && faceHolding(old, polygonCentroid(face.ring));
    if (!face || !holder || !face.ring.every((v) => insideConvex(holder.ring, v, PIECE)))
      return null;
    holders.set(id, holder.id);
  }
  return holders;
}

/** Every offered opening of `flaps` that passes `test`. */
function offered(
  flaps: readonly FoldTipFlap[],
  test: (opening: FoldOpening) => boolean
): Offered[] {
  return flaps.flatMap((flap) =>
    flap.openings.filter(test).map((opening) => ({ flap: flap.index, opening }))
  );
}

/** The one item of `list`; null for none or several. */
function only<T>(list: readonly T[]): T | null {
  return list.length === 1 ? (list[0] ?? null) : null;
}

/** Whether two lists of witnesses name the same points, in any order, each within 1e-9. */
function sameWitnesses(a: readonly SheetPoint[], b: readonly SheetPoint[]): boolean {
  const near = (p: SheetPoint) => (q: SheetPoint) =>
    Math.abs(p[0] - q[0]) <= SAME_WITNESS && Math.abs(p[1] - q[1]) <= SAME_WITNESS;
  return (
    a.length === b.length && a.every((p) => b.some(near(p))) && b.every((q) => a.some(near(q)))
  );
}

/** Whether two openings store the same points, in the same order. */
function sameOpenings(a: readonly FoldOpeningChoice[], b: readonly FoldOpeningChoice[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (block, i) =>
        block.upper.length === b[i]?.upper.length &&
        block.upper.every((p, j) => p[0] === b[i]?.upper[j]?.[0] && p[1] === b[i]?.upper[j]?.[1])
    )
  );
}

/** Whether a block of face ids is exactly the set `faces`. */
function sameFaces(block: readonly number[], faces: ReadonlySet<number>): boolean {
  return block.length === faces.size && block.every((id) => faces.has(id));
}

function facesById(state: RepeatState): Map<number, RepeatFace> {
  return new Map(state.faces.map((face) => [face.id, face]));
}

function isFace(face: RepeatFace | undefined): face is RepeatFace {
  return face !== undefined;
}
