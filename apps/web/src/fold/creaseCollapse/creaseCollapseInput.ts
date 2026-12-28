/**
 * What a pointer and a click do with Collapse in hand, on either pane
 * (`implementation-plans/fold-collapse-new-creases.md`, "What a click and a
 * line do" and "Drawing a new crease"):
 *
 * - **Existing**: the piece under the pointer. A click sets it to the letter
 *   in hand as the paper there reads it, at the angle in hand
 *   (`collapseAngleOf`), or lets it go; a new line's piece is taken out of
 *   its line or re-lettered (`collapseClick`). With Crease through all layers
 *   on, every piece lying on it is set with it, and the hover lights them all.
 * - **New**: where an end goes, snapped while Snap to points is on
 *   (`collapseSnap`), else where the pointer is. The first click places the
 *   start; the start clicked again lets go of it; a click on the other pane
 *   starts there instead; the second click draws the line
 *   (`collapseLineOnFolded`, `collapseLineOnCreasePattern`) — or, refused,
 *   adds nothing.
 *
 * Paper with no crease of its own, such as the flat sheet, takes New's
 * clicks whichever mode is chosen (`collapseModeOn`).
 *
 * A click that changes what the lines are cuts the picks back to the pieces
 * left (`picksOn`): a line taken away leaves no half of a pick ending where
 * nothing meets it.
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../lib/geometry';
import { toPoint } from '../canvas/foldCanvasGeometry';
import type { FoldHit, FoldHitRadii, FoldPaneId, FoldPick } from '../canvas/foldPicking';
import type { FoldCollapseTo } from '../document/foldSequenceDocument';
import type {
  FoldCollapseCreaseEdit,
  FoldCollapseMode,
  FoldCollapseStart,
  FoldCollapseUse,
} from './creaseCollapseHistory';
import {
  collapseApplyLine,
  collapseLineOnCreasePattern,
  collapseLineOnFolded,
  type FoldCollapseDrawn,
  type FoldCollapseLineRefusal,
} from './creaseCollapseNewCrease';
import {
  collapsePieceAt,
  collapsePieces,
  collapsePiecesLyingOn,
  type FoldCollapsePieceIndex,
} from './creaseCollapsePieces';
import {
  collapseClick,
  collapseLetterOnSheet,
  picksOn,
  type FoldCollapseHeld,
  type FoldCollapsePick,
} from './creaseCollapsePicks';
import { collapseSnap, type FoldCollapseSnapTargets } from './creaseCollapseSnap';
import {
  FOLD_COLLAPSE_FLAT,
  SAME,
  collapseAngleOf,
  type FoldCollapseNewLine,
} from './creaseCollapseStretches';

/** What Collapse's clicks read of the tools' state. */
export interface FoldCollapseInputState {
  collapseMode: FoldCollapseMode;
  collapseTo: FoldCollapseTo;
  /** The angle in hand, in degrees: 180 folds flat. */
  collapseAngle: number;
  collapseThroughAll: boolean;
  collapsePicks: readonly FoldCollapsePick[];
  collapseLines: readonly FoldCollapseNewLine[];
  collapseStart: FoldCollapseStart | null;
  collapseUse: FoldCollapseUse;
}

/** What a click does: nothing, place or let go of a start, an edit, or a line refused. */
export type FoldCollapseClick =
  | { kind: 'none' }
  | { kind: 'start'; start: FoldCollapseStart | null }
  | { kind: 'edit'; edit: FoldCollapseCreaseEdit }
  | { kind: 'refused'; reason: FoldCollapseLineRefusal };

/** Unlike any edge: a hover over a piece follows the piece. */
const PIECE_EDGE = -1_000_000;

/** Whether the paper on screen has a crease or crease mark of its own: what Existing sets. */
export function collapsePaperCreased(index: FoldCollapsePieceIndex): boolean {
  return index.pieces.some((piece) => piece.line === undefined);
}

/**
 * The mode Collapse's clicks are in: the one chosen, or New on paper with no
 * crease of its own, such as the flat sheet, where Existing has nothing to
 * set. The choice is kept, and comes back on creased paper.
 */
export function collapseModeOn(
  chosen: FoldCollapseMode,
  index: FoldCollapsePieceIndex | null
): FoldCollapseMode {
  return index !== null && !collapsePaperCreased(index) ? 'new' : chosen;
}

/**
 * The piece's segments where a pane draws it: on the sheet, or every image
 * seen of it — on a 3D preview, the stretches of each the eye sees, where
 * the picture draws them (`FoldCollapseImage.drawn`).
 */
function pieceOnPane(
  index: FoldCollapsePieceIndex,
  pane: FoldPaneId,
  piece: number
): (readonly [Point, Point])[] {
  const found = index.pieces[piece];
  if (!found) return [];
  if (pane === 'crease-pattern') return [[toPoint(found.sheet[0]), toPoint(found.sheet[1])]];
  return (index.imagesOf[piece] ?? []).flatMap((n) => {
    const image = index.images[n];
    return image?.visible ? (image.drawn ?? [image.scene]) : [];
  });
}

/**
 * Where a pane draws what a click on `piece` sets, with `lying` the pieces
 * set with it: the hover's light on the pane under the pointer, and the
 * other pane's while Crease through all layers sets several.
 */
export function collapseLitOn(
  index: FoldCollapsePieceIndex,
  pane: FoldPaneId,
  piece: number,
  lying: readonly { piece: number }[] = []
): (readonly [Point, Point])[] {
  const each = [piece, ...lying.map((one) => one.piece).filter((k) => k !== piece)];
  return each.flatMap((k) => pieceOnPane(index, pane, k));
}

/** In Existing mode: the piece under the pointer, what a click there sets, lit (see the module docs). */
export function collapseExistingHit(
  index: FoldCollapsePieceIndex,
  pane: FoldPaneId,
  at: Point,
  radius: number,
  throughAll: boolean
): FoldHit {
  const found = collapsePieceAt(index, pane, at, radius);
  const piece = found ? index.pieces[found.piece] : undefined;
  if (!found || !piece) return { pane, at, pick: null };
  const lying = throughAll ? collapsePiecesLyingOn(index, found) : [];
  return {
    pane,
    at,
    pick: {
      kind: 'segment',
      edge: PIECE_EDGE - found.piece,
      segment: 'crease',
      sheet: piece.sheet,
      scene: found.scene ?? [toPoint(piece.sheet[0]), toPoint(piece.sheet[1])],
    },
    collapse: {
      piece: found.piece,
      frontUp: found.frontUp,
      lit: collapseLitOn(index, pane, found.piece, lying),
      ...(lying.length > 0 ? { lying } : {}),
    },
  };
}

/** An end at `at` on `pane`, as a free pick: its sheet point on the crease pattern; none on the folded pane, so nothing is echoed there. */
function endPick(pane: FoldPaneId, at: Point, snapped: boolean): FoldPick {
  return {
    kind: 'free',
    pane,
    scene: at,
    sheet: pane === 'crease-pattern' ? [at.x, at.y] : null,
    ...(snapped ? { snapped: true as const } : {}),
  };
}

/**
 * In New mode: where a click at `at` on `pane` would put an end — the
 * start, within a point's reach of it, so a click there lets go of it; else
 * the snap, or the pointer itself when `free`.
 */
export function collapseNewHit(
  targets: FoldCollapseSnapTargets,
  start: FoldCollapseStart | null,
  pane: FoldPaneId,
  at: Point,
  radii: FoldHitRadii,
  free: boolean
): FoldHit {
  if (start?.pane === pane && Math.hypot(start.at.x - at.x, start.at.y - at.y) <= radii.point)
    return { pane, at, pick: endPick(pane, start.at, true) };
  const snap = collapseSnap(targets, pane, at, radii, free);
  return { pane, at, pick: endPick(pane, snap.at, snap.kind !== 'free') };
}

/** Where a New-mode hit puts an end, in its pane's frame; null for any other hit. */
export function collapseEndOf(hit: FoldHit): Point | null {
  const pick = hit.pick;
  if (pick?.kind !== 'free') return null;
  return hit.pane === 'crease-pattern' && pick.sheet ? toPoint(pick.sheet) : pick.scene;
}

/**
 * What a line from the start to `end`, on the start's pane, creases with the
 * letter and the angle in hand (`collapseAngle`, degrees: 180 folds flat).
 */
export function collapseLineFrom(
  index: FoldCollapsePieceIndex,
  start: FoldCollapseStart,
  end: Point,
  to: FoldCollapseTo,
  throughAll: boolean,
  collapseAngle = FOLD_COLLAPSE_FLAT
): FoldCollapseDrawn {
  const angle = collapseAngleOf(to, collapseAngle);
  return start.pane === 'folded'
    ? collapseLineOnFolded(index, start.at, end, to, throughAll, angle)
    : collapseLineOnCreasePattern(index, start.at, end, to, throughAll, angle);
}

/** `next`, its picks cut back to the pieces its lines leave when the lines changed. */
function healed(
  index: FoldCollapsePieceIndex,
  held: FoldCollapseHeld,
  next: FoldCollapseHeld,
  use: FoldCollapseUse
): FoldCollapseCreaseEdit {
  const picks =
    next.lines === held.lines
      ? next.picks
      : picksOn(next.picks, collapsePieces(index.parent, next.lines));
  return { picks, lines: next.lines, use };
}

/** What a click on `hit` does with Collapse in hand (see the module docs). */
export function collapseClicked(
  state: FoldCollapseInputState,
  index: FoldCollapsePieceIndex,
  hit: FoldHit
): FoldCollapseClick {
  const held: FoldCollapseHeld = { picks: state.collapsePicks, lines: state.collapseLines };
  const throughAll = state.collapseThroughAll;
  if (collapseModeOn(state.collapseMode, index) === 'existing') {
    const found = hit.collapse;
    if (!found) return { kind: 'none' };
    // The letter flips where the paper shows its back; the angle never does.
    const to = collapseLetterOnSheet(state.collapseTo, found.frontUp);
    const next = collapseClick(
      held,
      index.pieces,
      found.piece,
      to,
      throughAll ? (found.lying ?? []) : [],
      collapseAngleOf(to, state.collapseAngle)
    );
    if (next === held) return { kind: 'none' };
    const use = { ...state.collapseUse, throughAll: state.collapseUse.throughAll || throughAll };
    return { kind: 'edit', edit: healed(index, held, next, use) };
  }
  const end = collapseEndOf(hit);
  if (!end) return { kind: 'none' };
  const start = state.collapseStart;
  if (start?.pane !== hit.pane) return { kind: 'start', start: { pane: hit.pane, at: end } };
  if (Math.hypot(start.at.x - end.x, start.at.y - end.y) <= SAME)
    return { kind: 'start', start: null };
  const drawn = collapseLineFrom(
    index,
    start,
    end,
    state.collapseTo,
    throughAll,
    state.collapseAngle
  );
  if (drawn.refused) return { kind: 'refused', reason: drawn.refused };
  const next = collapseApplyLine(held, index, drawn);
  // A line that changes nothing — along creases already set so — is drawn and gone.
  if (next === held) return { kind: 'start', start: null };
  const use: FoldCollapseUse = {
    throughAll: state.collapseUse.throughAll || throughAll,
    folded: state.collapseUse.folded || hit.pane === 'folded',
    creasePattern: state.collapseUse.creasePattern || hit.pane === 'crease-pattern',
  };
  return { kind: 'edit', edit: healed(index, held, next, use) };
}
