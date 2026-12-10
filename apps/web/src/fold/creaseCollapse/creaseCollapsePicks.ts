/**
 * Collapse's picks (`implementation-plans/fold-collapse-existing-creases.md`):
 * which pieces the folder has set, and to what.
 *
 * The folder holds a letter — Valley, Mountain or Open — and a click sets a
 * line to it: every piece of the line (`collapseLines`), or with Alt the
 * piece clicked alone. Only a choice that changes something is taken: a
 * click on a line already set to the letter in hand unsets it, and pieces
 * that already are that letter (a mountain fold clicked with Mountain, a
 * precrease with Open) stay as they are. A pick is named by its sheet ends,
 * so it is the same pick on either pane and on the step and the Collapse it
 * previews alike.
 *
 * The letter is the paper's as the folder sees it where they click
 * (`implementation-plans/fold-collapse-lines-and-letters.md`): a valley drawn
 * on paper turned over is a mountain from the front, which is how a pick, and
 * the engine, read it (`collapseLetterOnSheet`).
 *
 * Pure: no React, no store, no engine.
 */
import type {
  FoldCollapseCrease,
  FoldCollapseTo,
  SheetPoint,
} from '../document/foldSequenceDocument';
import type { FoldLetter } from '../engine/foldEngineWire';
import type { FoldCollapseLines, FoldCollapsePiece } from './creaseCollapsePieces';

/** A piece set to a letter: its sheet ends, what it becomes, and what it was. */
export interface FoldCollapsePick {
  a: SheetPoint;
  b: SheetPoint;
  to: FoldCollapseTo;
  /** What the piece is on the step on screen. */
  was: FoldCollapseTo;
  /** The letter it has or remembers there: what an open crease is drawn by. */
  letter: FoldLetter;
}

const SAME = 1e-7;

const near = (p: SheetPoint, q: SheetPoint) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= SAME;

/** Whether a pick names this piece. */
export function picksPiece(
  pick: Pick<FoldCollapsePick, 'a' | 'b'>,
  piece: FoldCollapsePiece
): boolean {
  const [a, b] = piece.sheet;
  return (near(pick.a, a) && near(pick.b, b)) || (near(pick.a, b) && near(pick.b, a));
}

/** The pick on a piece; null for none. */
export function pickOf(
  picks: readonly FoldCollapsePick[],
  piece: FoldCollapsePiece
): FoldCollapsePick | null {
  return picks.find((pick) => picksPiece(pick, piece)) ?? null;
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

/**
 * The picks after a click on a line — `line`, its pieces — with `to` in hand,
 * as the front reads it (see the module docs): the pieces that are not `to`
 * already all set to it, or, when every one of them is set to it already,
 * all let go. A piece that is `to` on the paper is let go too: it goes back
 * to what it is.
 */
export function clickLine(
  picks: readonly FoldCollapsePick[],
  line: readonly FoldCollapsePiece[],
  to: FoldCollapseTo
): readonly FoldCollapsePick[] {
  const others = picks.filter((pick) => !line.some((piece) => picksPiece(pick, piece)));
  const changing = line.filter((piece) => piece.now !== to);
  const set = changing.every((piece) => pickOf(picks, piece)?.to === to);
  if (set) return others.length === picks.length ? picks : others;
  return [
    ...others,
    ...changing.map((piece) => ({
      a: piece.sheet[0],
      b: piece.sheet[1],
      to,
      was: piece.now,
      letter: piece.letter,
    })),
  ];
}

/**
 * How many creases the picks set, as the folder sees them: a run of pieces
 * one after another along a line, set to one letter, is one crease — a line
 * clicked whole is one, however many flat creases cross it.
 */
export function collapseCreaseCount(
  picks: readonly FoldCollapsePick[],
  index: FoldCollapseLines & { pieces: readonly FoldCollapsePiece[] }
): number {
  if (picks.length === 0) return 0;
  let count = 0;
  let found = 0;
  for (const line of index.lines) {
    let before: FoldCollapseTo | null = null;
    for (const k of line) {
      const piece = index.pieces[k];
      const to = piece ? (pickOf(picks, piece)?.to ?? null) : null;
      if (to !== null) {
        found += 1;
        if (to !== before) count += 1;
      }
      before = to;
    }
  }
  // A pick on no piece of these (one a moment from being let go) counts alone.
  return count + Math.max(0, picks.length - found);
}

/** What a Collapse is asked for: the picks' stretches and what each becomes. The engine merges and orders them. */
export function collapseStretches(picks: readonly FoldCollapsePick[]): FoldCollapseCrease[] {
  return picks.map(({ a, b, to }) => ({ a, b, to }));
}

/** The picks as a key: one set of picks, whatever order they were made in. */
export function collapsePicksKey(picks: readonly FoldCollapsePick[]): string {
  return picks
    .map(({ a, b, to }) => {
      const [p, q] = a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? [a, b] : [b, a];
      return `${p[0].toFixed(9)},${p[1].toFixed(9)};${q[0].toFixed(9)},${q[1].toFixed(9)}:${to}`;
    })
    .sort()
    .join('|');
}

/** The picks still standing on a state whose pieces are `pieces`: a pick no piece names any more is let go. */
export function picksOn(
  picks: readonly FoldCollapsePick[],
  pieces: readonly FoldCollapsePiece[]
): readonly FoldCollapsePick[] {
  const kept = picks.filter((pick) => pieces.some((piece) => picksPiece(pick, piece)));
  return kept.length === picks.length ? picks : kept;
}
