/**
 * The face an export preview's fold holds still — the Export crease pattern
 * dialog's, a sheet's export's and the Share card's, which all fold through
 * `foldExportSegment` (`implementation-plans/hold-still-face.md`, build
 * decision 10): the picked spot of the sheet the folded lines lie on, found
 * as Edit's folds find it (`foldedSheetCreases`, `heldPointOfSheet`), else the
 * middle of the paper folded, which the kernel resolves itself. A fold across
 * sheets holds that middle too.
 *
 * Spots are kept and asked in the crease pattern's coordinates: an export
 * folds the document's own lines, so the export fold's coordinates
 * (`CpModelToFoldTransform`) never come into it.
 *
 * Store-free: the spots are the caller's (`oristudioCpHeldSpots`), read as it
 * folds.
 */
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { holdAt, MIDDLE_OF_THE_PAPER, type FoldHold } from '../../lib/cpFoldRuntime';
import { heldPointOfSheet, type HeldSpotEntry } from '../held/heldSpots';
import { foldedSheetCreases } from '../regions/layerOrderRegion';
import { ensureCpSheetIndex, peekCpSheetIndex } from '../sheets/cpSheetIndex';

/** The face a fold of `lineIds` (1-based) holds still: its sheet's picked spot among `entries`, or the middle. */
export async function exportFoldHold(
  document: OristudioCpDocumentSnapshot,
  lineIds: readonly number[],
  entries: readonly HeldSpotEntry[]
): Promise<FoldHold> {
  // No spot picked on any sheet, the usual case: nothing to look for.
  if (lineIds.length === 0 || !entries.some((entry) => entry.kind === 'spot'))
    return MIDDLE_OF_THE_PAPER;
  const index = peekCpSheetIndex(document) ?? (await ensureCpSheetIndex(document));
  const creases = index ? foldedSheetCreases(document, index, lineIds) : null;
  return holdAt(
    index && creases ? heldPointOfSheet(document, index, creases.sheet.id, entries) : null
  );
}
