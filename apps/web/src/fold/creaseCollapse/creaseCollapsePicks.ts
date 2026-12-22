/**
 * Collapse's picks (`implementation-plans/fold-collapse-existing-creases.md`,
 * `implementation-plans/fold-collapse-new-creases.md`): which creases the
 * folder has set, and to what.
 *
 * The folder holds a letter — Valley, Mountain or Open — and an angle, and a
 * click on a piece sets it to that letter at that angle
 * (`implementation-plans/fold-collapse-fold-angles.md`, D4): 180° folds it
 * flat, as a Collapse always did; short of that it folds part way, and an
 * open crease has no angle. Only a choice that changes something is taken: a
 * click on a piece already set to the letter and angle in hand unsets it, and
 * one on a piece that already is that letter, flat (a mountain fold clicked
 * with Mountain at 180°, a precrease with Open), leaves it as it is. A fold
 * clicked with its own letter short of flat opens part way.
 *
 * A pick is a stretch of the sheet, kept by the sheet it covers rather than
 * by the piece it was set on: a piece is picked when it lies within a pick,
 * and a pick stands while the paper's pieces cover it end to end. So when a
 * new line cuts a picked piece in two, both halves stay picked, and a click
 * on one half unsets or re-letters only that half. Neighbouring picks that
 * set alike are one. Being sheet stretches, picks are the same on either pane
 * and on the step and the Collapse it previews alike.
 *
 * The letter is the paper's as the folder sees it where they click
 * (`implementation-plans/fold-collapse-lines-and-letters.md`): a valley drawn
 * on paper turned over is a mountain from the front, which is how a pick, and
 * the engine, read it (`collapseLetterOnSheet`). The angle is the same from
 * either side.
 *
 * Pure: no React, no store, no engine.
 */
import type {
  FoldCollapseCrease,
  FoldCollapseTo,
  SheetPoint,
} from '../document/foldSequenceDocument';
import type { FoldLetter } from '../engine/foldEngineWire';
import type { FoldCollapseLying, FoldCollapsePiece } from './creaseCollapsePieces';
import {
  SAME,
  cutAlong,
  foldKey,
  intervalsJoined,
  joinedStretch,
  newLinesRelettered,
  newLinesWithout,
  overlapOn,
  partOf,
  sameFold,
  stretchAlong,
  stretchBoxesMeet,
  stretchesContinue,
  stretchKey,
  stretchLength,
  type FoldCollapseNewLine,
  type FoldCollapseStretch,
} from './creaseCollapseStretches';

/** A stretch of crease set to a letter: its sheet ends, what it becomes, and what it was. */
export interface FoldCollapsePick {
  a: SheetPoint;
  b: SheetPoint;
  to: FoldCollapseTo;
  /** How far it folds, in degrees, short of flat (`collapseAngleOf`): absent folds it flat, and an open one has none. */
  angle?: number;
  /** What the crease is on the step on screen. */
  was: FoldCollapseTo;
  /** The letter it has or remembers there: what an open crease is drawn by. */
  letter: FoldLetter;
}

/** What a crease folds to: its letter as the front reads it, and its angle short of flat. */
type Fold = Pick<FoldCollapsePick, 'to' | 'angle'>;

/** `to` at `angle`: an open crease has no angle, whatever is in hand. */
const foldOf = (to: FoldCollapseTo, angle: number | undefined): Fold =>
  to === 'open' || angle === undefined ? { to } : { to, angle };

/** What a piece is on the paper: a crease the paper has folds flat or is open; a new line as it is drawn. */
const pieceFold = (piece: FoldCollapsePiece): Fold => foldOf(piece.now, piece.angle);

/** Everything Collapse holds: the creases the paper has that it sets, and the new lines it draws. */
export interface FoldCollapseHeld {
  picks: readonly FoldCollapsePick[];
  lines: readonly FoldCollapseNewLine[];
}

const stretchOf = (piece: Pick<FoldCollapsePiece, 'sheet'>): FoldCollapseStretch => ({
  a: piece.sheet[0],
  b: piece.sheet[1],
});

/** Whether a pick covers this piece: the piece lies along the pick, within its ends. */
export function picksPiece(
  pick: Pick<FoldCollapsePick, 'a' | 'b'>,
  piece: Pick<FoldCollapsePiece, 'sheet'>
): boolean {
  const piecewise = stretchOf(piece);
  if (!stretchBoxesMeet(pick, piecewise)) return false;
  const along = stretchAlong(pick, piecewise);
  return !!along && along[0] >= -SAME && along[1] <= stretchLength(pick) + SAME;
}

/** The pick covering a piece; null for none. */
export function pickOf(
  picks: readonly FoldCollapsePick[],
  piece: Pick<FoldCollapsePiece, 'sheet'>
): FoldCollapsePick | null {
  return picks.find((pick) => picksPiece(pick, piece)) ?? null;
}

/**
 * The stretches that fold once the Collapse folds: every piece by the letter
 * a pick sets it to, or else by what it is — a fold left as it is, a new line
 * by the letter it is drawn with. A flat crease, a crease mark and an
 * Auxiliary line fold nothing.
 */
export function collapseFolds(
  pieces: readonly FoldCollapsePiece[],
  picks: readonly FoldCollapsePick[]
): FoldCollapseStretch[] {
  return pieces.flatMap((piece) =>
    (pickOf(picks, piece)?.to ?? piece.now) === 'open' ? [] : [stretchOf(piece)]
  );
}

/** The pieces a pick covers, by index: what the folded pane draws it through. */
export function piecesOfPick(
  pieces: readonly Pick<FoldCollapsePiece, 'sheet'>[],
  pick: Pick<FoldCollapsePick, 'a' | 'b'>
): number[] {
  return pieces.flatMap((piece, k) => (picksPiece(pick, piece) ? [k] : []));
}

const OTHER: Readonly<Record<FoldLetter, FoldLetter>> = { mountain: 'valley', valley: 'mountain' };

/**
 * The letter in hand as the sheet's front reads it, clicked on paper that
 * shows its front (`frontUp`) or its back: turned over, a valley is a mountain
 * from the front. Open is open from either side.
 */
export function collapseLetterOnSheet(to: FoldCollapseTo, frontUp: boolean): FoldCollapseTo {
  return to === 'open' || frontUp ? to : OTHER[to];
}

/** The picks with the stretch of `piece` taken out of any that cover part of it. The same array when none does. */
function picksWithout(
  picks: readonly FoldCollapsePick[],
  piece: Pick<FoldCollapsePiece, 'sheet'>
): readonly FoldCollapsePick[] {
  const stretch = stretchOf(piece);
  let changed = false;
  const kept = picks.flatMap((pick) => {
    const cut = stretchBoxesMeet(pick, stretch) ? cutAlong(pick, stretch) : null;
    if (!cut) return [pick];
    changed = true;
    return cut.outside.map(([a, b]) => ({ ...pick, a, b }));
  });
  return changed ? kept : picks;
}

/** The picks with `pick` added, merged with the neighbours that set alike and continue it. */
function picksWith(
  picks: readonly FoldCollapsePick[],
  pick: FoldCollapsePick
): readonly FoldCollapsePick[] {
  let merged = pick;
  const rest: FoldCollapsePick[] = [];
  for (const other of picks) {
    const alike =
      sameFold(other, merged) && other.was === merged.was && other.letter === merged.letter;
    if (!alike || !stretchesContinue(merged, other)) {
      rest.push(other);
      continue;
    }
    const [a, b] = joinedStretch(merged, other);
    merged = { ...merged, a, b };
  }
  return [...rest, merged];
}

/**
 * The picks after `piece` is set to `to` at `angle` (absent: flat), as the
 * front reads it: a set, not a toggle. A piece already that on the paper
 * needs no pick; one picked otherwise is picked again. The same array when
 * nothing changes.
 */
export function setPiece(
  picks: readonly FoldCollapsePick[],
  piece: FoldCollapsePiece,
  to: FoldCollapseTo,
  angle?: number
): readonly FoldCollapsePick[] {
  const fold = foldOf(to, angle);
  const set = pickOf(picks, piece);
  if (set && sameFold(set, fold)) return picks;
  const rest = picksWithout(picks, piece);
  if (sameFold(pieceFold(piece), fold)) return rest;
  return picksWith(rest, {
    a: piece.sheet[0],
    b: piece.sheet[1],
    ...fold,
    was: piece.now,
    letter: piece.letter,
  });
}

/**
 * The picks after a click on `piece` with `to` at `angle` in hand (absent:
 * flat), as the front reads it (see the module docs): set, set again, unset,
 * or as they were.
 */
export function clickPiece(
  picks: readonly FoldCollapsePick[],
  piece: FoldCollapsePiece,
  to: FoldCollapseTo,
  angle?: number
): readonly FoldCollapsePick[] {
  const fold = foldOf(to, angle);
  const set = pickOf(picks, piece);
  // Set to it already: unset. Already it on the paper: the piece goes back to what it is.
  if ((set && sameFold(set, fold)) || sameFold(pieceFold(piece), fold))
    return picksWithout(picks, piece);
  return setPiece(picks, piece, to, angle);
}

/** What Collapse holds of one piece: a pick's fold, or a new line's own. Null when it holds nothing there. */
function heldAs(held: FoldCollapseHeld, piece: FoldCollapsePiece): Fold | null {
  return piece.line === undefined ? pickOf(held.picks, piece) : pieceFold(piece);
}

/**
 * `piece` set to `to` at `angle`, as the front reads it: a pick of a crease
 * the paper has; a new line's stretch re-lettered.
 */
function heldWithPieceSet(
  held: FoldCollapseHeld,
  piece: FoldCollapsePiece,
  to: FoldCollapseTo,
  angle: number | undefined
): FoldCollapseHeld {
  if (piece.line === undefined) {
    const picks = setPiece(held.picks, piece, to, angle);
    return picks === held.picks ? held : { ...held, picks };
  }
  const fold = foldOf(to, angle);
  if (sameFold(pieceFold(piece), fold)) return held;
  // A new line opened remembers the letter it had; folded, its letter is its fold's.
  const letter: FoldLetter = to === 'open' ? piece.letter : to;
  const lines = newLinesRelettered(held.lines, { ...stretchOf(piece), ...fold, letter });
  return lines === held.lines ? held : { ...held, lines };
}

/** What Collapse holds of `piece` let go: its pick, or its stretch of a new line. */
function heldWithPieceLetGo(held: FoldCollapseHeld, piece: FoldCollapsePiece): FoldCollapseHeld {
  if (piece.line === undefined) {
    const picks = picksWithout(held.picks, piece);
    return picks === held.picks ? held : { ...held, picks };
  }
  const lines = newLinesWithout(held.lines, stretchOf(piece));
  return lines === held.lines ? held : { ...held, lines };
}

/**
 * What Collapse holds after a click on piece `clicked` with `to` at `angle`
 * in hand (absent: flat), as the front reads it there
 * (`collapseLetterOnSheet`), for a piece of any kind:
 *
 * - **A crease the paper has** is set, set again or unset (`clickPiece`).
 * - **A new line's piece** clicked with its own letter and angle is taken out
 *   of the line, which splits there; with another, that stretch is
 *   re-lettered.
 * - **With Crease through all layers**, `lying` are the pieces lying on it in
 *   the other layers (`collapsePiecesLyingOn`). A click that sets the piece
 *   sets each of them too, to the letter in hand or, where `flip`, the other
 *   one, at the same angle; a click that unsets it unsets each that Collapse
 *   has set to its letter at that angle.
 *
 * The same object when nothing changes.
 */
export function collapseClick(
  held: FoldCollapseHeld,
  pieces: readonly FoldCollapsePiece[],
  clicked: number,
  to: FoldCollapseTo,
  lying: readonly FoldCollapseLying[] = [],
  angle?: number
): FoldCollapseHeld {
  const piece = pieces[clicked];
  if (!piece) return held;
  const each = [
    { piece, to },
    ...lying.flatMap(({ piece: k, flip }) => {
      const other = pieces[k];
      return other && k !== clicked
        ? [{ piece: other, to: flip ? collapseLetterOnSheet(to, false) : to }]
        : [];
    }),
  ];
  // Set by Collapse to the letter and angle in hand already: the click lets go, here and on every layer.
  const heldThere = (from: FoldCollapseHeld, one: (typeof each)[number]) => {
    const now = heldAs(from, one.piece);
    return now !== null && sameFold(now, foldOf(one.to, angle));
  };
  const lettingGo = heldThere(held, each[0]!);
  let next = held;
  for (const one of each) {
    if (!lettingGo) next = heldWithPieceSet(next, one.piece, one.to, angle);
    else if (heldThere(next, one)) next = heldWithPieceLetGo(next, one.piece);
  }
  return next;
}

/**
 * What a Collapse is asked for: the picks' stretches, what each becomes and,
 * short of flat, its angle. The engine merges and orders them.
 */
export function collapseStretches(picks: readonly FoldCollapsePick[]): FoldCollapseCrease[] {
  return picks.map(({ a, b, to, angle }) => ({
    a,
    b,
    to,
    ...(angle !== undefined ? { angle } : {}),
  }));
}

/** The picks as a key: one set of picks, whatever order they were made in. */
export function collapsePicksKey(picks: readonly FoldCollapsePick[]): string {
  return picks
    .map((pick) => `${stretchKey(pick)}:${foldKey(pick)}`)
    .sort()
    .join('|');
}

/** Whether the pieces of the paper's own lines cover a pick end to end. */
function covered(pick: FoldCollapsePick, pieces: readonly FoldCollapsePiece[]): boolean {
  const length = stretchLength(pick);
  const along: (readonly [number, number])[] = [];
  for (const piece of pieces) {
    if (piece.line !== undefined) continue;
    const stretch = stretchOf(piece);
    if (!stretchBoxesMeet(pick, stretch)) continue;
    const on = stretchAlong(pick, stretch);
    if (on && overlapOn(pick, on) > SAME) along.push(on);
  }
  const joined = intervalsJoined(along, SAME);
  return joined.length === 1 && joined[0]![0] <= SAME && joined[0]![1] >= length - SAME;
}

/**
 * A pick cut back to the paper's pieces that lie wholly within it, joined:
 * none of what is left ends partway along a piece, where nothing meets the
 * crease and it could not fold. The pick itself when they cover it end to
 * end; nothing when none lies within it.
 */
function wholePiecesOf(
  pick: FoldCollapsePick,
  pieces: readonly FoldCollapsePiece[]
): readonly FoldCollapsePick[] {
  const length = stretchLength(pick);
  const along: (readonly [number, number])[] = [];
  for (const piece of pieces) {
    if (piece.line !== undefined || !picksPiece(pick, piece)) continue;
    const on = stretchAlong(pick, stretchOf(piece));
    if (on) along.push([Math.max(0, on[0]), Math.min(length, on[1])]);
  }
  const joined = intervalsJoined(along, SAME);
  if (joined.length === 1 && joined[0]![0] <= SAME && joined[0]![1] >= length - SAME) return [pick];
  return joined
    .filter(([lo, hi]) => hi - lo > SAME)
    .map(([lo, hi]) => {
      const [a, b] = partOf(pick, lo, hi);
      return { ...pick, a, b };
    });
}

/**
 * The picks still standing on a state whose pieces are `pieces`: a pick the
 * paper's own pieces no longer cover end to end is let go, and one that ends
 * partway along a piece is cut back to the pieces wholly within it. That is
 * what a new line taken away leaves: the crossing a pick was cut at is gone,
 * and half a crease cannot fold — so the half set alone goes, and a pick
 * over several pieces keeps those still whole. The same array when nothing
 * changes.
 */
export function picksOn(
  picks: readonly FoldCollapsePick[],
  pieces: readonly FoldCollapsePiece[]
): readonly FoldCollapsePick[] {
  let changed = false;
  const kept = picks.flatMap((pick) => {
    const whole = covered(pick, pieces) ? wholePiecesOf(pick, pieces) : [];
    if (whole.length !== 1 || whole[0] !== pick) changed = true;
    return whole;
  });
  return changed ? kept : picks;
}
