/**
 * What Edit's Held face row says of a flat folded figure
 * (`implementation-plans/hold-still-face.md`, D9 and build decisions 6, 9,
 * 14): which face it holds, whether a face can be picked for it, and the spot
 * a dot marks.
 *
 * - **Picked**: its sheet holds a picked spot.
 * - **Middle of the paper**: its sheet holds none, and the figure follows its
 *   sheet (`heldAt` present).
 * - **Its own face**: a figure saved before held faces, which keeps the face
 *   it was folded from until its sheet gets a picked spot (`heldAt` absent).
 *
 * A 3D figure has no row (its pose is its camera), nor a figure that is gone.
 * A fold of lines on no one sheet cannot key a spot, so it holds the middle
 * and Pick says why ({@link heldFaceNoSheetReason}).
 *
 * Pure: the sheet index is the caller's (`peekCpSheetIndex`, or awaited with
 * `ensureCpSheetIndex` once before the row is shown).
 */
import type { TFunction } from 'i18next';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import { foldedFigureLayerOrderHold } from '../folded/foldedFigureLayerOrderState';
import { reselectFoldableLineIds } from '../folded/foldedFigureStaleness';
import { foldedSheetCreases } from '../regions/layerOrderRegion';
import { peekCpSheetIndex } from '../sheets/cpSheetIndex';
import { heldSpotOfSheet, type HeldSpotEntry } from './heldSpots';

/** Which face a figure holds, as its row reads it. */
export type HeldFaceHold = 'picked' | 'middle' | 'own-face';

/**
 * Why Pick is refused: a fold of lines on no one sheet (decision 6), a figure
 * not ready (folding, failed), one a newer build's layer order holds, or a
 * sheet index not built yet (the caller awaits `ensureCpSheetIndex`).
 */
export type HeldFaceRowReason = 'no-sheet' | 'not-ready' | 'blocked' | 'no-index';

export interface HeldFaceRow {
  held: HeldFaceHold;
  canPick: boolean;
  /** Set exactly when `canPick` is false. */
  reason?: HeldFaceRowReason;
  /** The picked spot, in crease-pattern coordinates, for the dot; null for the middle or its own face. */
  spot: Point | null;
}

/** The disabled reason of a fold of lines on no one sheet (build decision 14). */
export function heldFaceNoSheetReason(t: TFunction): string {
  return t(
    'panels:cpProperties.folded.heldFaceNoSheet',
    'Fold one sheet to pick the face that holds still'
  );
}

/**
 * Whether a newer build's layer order holds `figure`: that build's to fold
 * again, so no face is held for it here. A figure with no layer order (drawn
 * see-through) is held all the same: there is no order to keep.
 */
export function heldFaceBlocked(figure: OristudioCpFoldedFigureEntry): boolean {
  return foldedFigureLayerOrderHold(figure) === 'newer';
}

/** The lines figure `figure` folds now: reselected from its region, or the ids it folded for a figure from before regions. */
export function heldFaceLinesOf(
  document: OristudioCpDocumentSnapshot,
  figure: Pick<OristudioCpFoldedFigureEntry, 'sourceBounds' | 'sourceLineIds'>
): number[] {
  return figure.sourceBounds
    ? reselectFoldableLineIds(document, figure.sourceBounds)
    : [...(figure.sourceLineIds ?? [])];
}

/**
 * Figure `figure`'s Held face row in `document`, with the sheet index
 * `index` (null while it is not built) and the sheets' spots `entries`. Null
 * for a 3D figure, which has no row.
 */
export function heldFaceRowOf(
  document: OristudioCpDocumentSnapshot,
  index: CpSheetIndex | null,
  entries: readonly HeldSpotEntry[],
  figure: OristudioCpFoldedFigureEntry
): HeldFaceRow | null {
  if ((figure.folded3d ?? null) !== null) return null;
  const creases = index
    ? foldedSheetCreases(document, index, heldFaceLinesOf(document, figure))
    : null;
  const picked =
    index && creases ? heldSpotOfSheet(document, index, creases.sheet.id, entries) : null;
  const held: HeldFaceHold = picked
    ? 'picked'
    : figure.heldAt === undefined
      ? 'own-face'
      : 'middle';
  const spot = picked?.point ?? null;
  const reason: HeldFaceRowReason | null =
    figure.status !== 'ready' || !figure.snapshot
      ? 'not-ready'
      : heldFaceBlocked(figure)
        ? 'blocked'
        : !index
          ? 'no-index'
          : !creases
            ? 'no-sheet'
            : null;
  return reason ? { held, canPick: false, reason, spot } : { held, canPick: true, spot };
}

/**
 * Figure `figureId`'s Held face row in the store's state, with the sheet
 * index as far as it is built (`peekCpSheetIndex`: until it is, Pick reads
 * `no-index`, and a caller showing the row awaits `ensureCpSheetIndex` once).
 * Null with no document, no such figure, or a 3D one. A new object per call:
 * a hook reads it with `useShallow`, or compares fields.
 */
export function selectHeldFaceRow(
  state: {
    oristudioCpDocument: { document: OristudioCpDocumentSnapshot } | null;
    oristudioCpFoldedFigures: readonly OristudioCpFoldedFigureEntry[];
    oristudioCpHeldSpots: readonly HeldSpotEntry[];
  },
  figureId: string
): HeldFaceRow | null {
  const document = state.oristudioCpDocument?.document;
  const figure = state.oristudioCpFoldedFigures.find((candidate) => candidate.id === figureId);
  if (!document || !figure) return null;
  return heldFaceRowOf(document, peekCpSheetIndex(document), state.oristudioCpHeldSpots, figure);
}
