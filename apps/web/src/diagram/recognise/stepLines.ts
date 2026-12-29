/**
 * The crease pattern a step's picture was made from, line by line: the one the
 * diagram keeps for it, or the sheet of Edit's it is linked to. Only while the
 * picture still is of that (`capture/linkStatus.ts`).
 *
 * Pure.
 */
import { cpLinesByIds } from '../../cp-workspace/folded/foldedFigureStaleness';
import type { OristudioCpLineSegment } from '../../engine/oristudioCpTypes';
import { pointInSegment, pointOnSegmentBoundary } from '../../lib/creasePatternSegmentation';
import type { Point } from '../../lib/geometry';
import { linkedCreases, ownedPatternStatus, type DiagramLinkContext } from '../capture/linkStatus';
import { cpDocumentOf } from '../document/cpDocumentAsset';
import {
  isCpDocumentAsset,
  ownsPattern,
  type DiagramAsset,
  type DiagramCpSource,
} from '../document/diagramDocument';

/** Where the patterns of a diagram's steps are: the one open in Edit, and those the diagram keeps. */
export type StepPatterns = Pick<DiagramLinkContext, 'cp' | 'assets'>;

export interface StepLines {
  lines: readonly OristudioCpLineSegment[];
  /** The outline of the sheet they are drawn on, and of any hole in it. */
  sheet: readonly (readonly Point[])[];
}

/** The lines of a step's crease pattern; null where its picture is not, or not known to be, of what that is now. */
export function stepLinesOf(
  source: DiagramCpSource,
  { cp, assets }: StepPatterns
): StepLines | null {
  if (!ownsPattern(source)) {
    const creases = linkedCreases(source, cp.document, cp.sheets, cp.heldSpots);
    if (typeof creases === 'string') return null;
    return {
      lines: cpLinesByIds(cp.document, creases.scopedLineIds),
      sheet: creases.sheet.boundary,
    };
  }
  if (ownedPatternStatus(source, assets) !== 'current') return null;
  const pattern = documentIn(assets[source.pattern]);
  const { region } = source.scope;
  return (
    pattern && {
      lines: linesOf(region, pattern.crease_pattern.line_segments),
      sheet: region.boundary,
    }
  );
}

/** How far off a sheet's edge a line on it can be: the kernel takes points this close for one (`Epsilon::POINT`). */
const ON_EDGE = 0.00025;

/**
 * The lines that are on a sheet, by their middles, as the kernel tells
 * (`oristudio-cp/src/sheets.rs`): a key can be drawn beside it, or a line left
 * lying there.
 */
const linesOf = (
  sheet: DiagramCpSource['scope']['region'],
  lines: readonly OristudioCpLineSegment[]
) =>
  lines.filter(({ a, b }) => {
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return pointInSegment(sheet, middle) || pointOnSegmentBoundary(sheet, middle, ON_EDGE);
  });

const documentIn = (asset: DiagramAsset | undefined) =>
  isCpDocumentAsset(asset) ? cpDocumentOf(asset) : null;
