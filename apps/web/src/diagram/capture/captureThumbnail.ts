/**
 * The thumbnail a linked step keeps of its pattern (D2): the corner of its
 * card, what the picker shows for a step whose pattern is gone, and the
 * creases the step before it takes its fold lines from (`foldLines/`). Drawn
 * the way the pattern pickers draw a sheet, and kept small.
 *
 * Pure.
 */
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { linesSheetThumbnail } from '../../cp-workspace/sheets/linesSheetThumbnail';
import {
  storedSheetThumbnail,
  type SheetThumbnail,
} from '../../cp-workspace/sheets/sheetThumbnail';
import type { StepCreases } from './captureCreases';

/**
 * How finely the creases are kept: a millionth of the sheet, so those of two
 * steps meet where they were drawn meeting. To a tenth of a unit, as they were
 * kept before, one line in ten was compared wrongly.
 */
const PARTS_PER_UNIT = 10_000;

/**
 * The sheet's thumbnail, as the pattern picker draws it: every line the step
 * covers, from the document its creases were chosen in — kept as every step
 * keeps one (`storedSheetThumbnail`: snapped, and within what a file takes
 * back), but finer.
 */
export function creasesThumbnail(
  document: OristudioCpDocumentSnapshot,
  creases: StepCreases
): SheetThumbnail {
  return storedSheetThumbnail(linesSheetThumbnail(document, creases.scopedLineIds), PARTS_PER_UNIT);
}
