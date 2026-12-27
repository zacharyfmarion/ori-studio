/**
 * The crease pattern a step's picture was made from, line by line: the one the
 * diagram keeps for it, or the sheet of Edit's it is linked to. Only while the
 * picture still is of that (`capture/linkStatus.ts`).
 *
 * Pure.
 */
import { cpLinesByIds } from '../../cp-workspace/folded/foldedFigureStaleness';
import type { OristudioCpLineSegment } from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import {
  linkedCreases,
  linkStatus,
  ownedPatternStatus,
  type DiagramLinkContext,
  type DiagramLinkStatus,
} from '../capture/linkStatus';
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

/** How a step's picture stands against its crease pattern. */
export function stepPatternStatus(
  source: DiagramCpSource,
  { cp, assets }: StepPatterns
): DiagramLinkStatus {
  return ownsPattern(source)
    ? ownedPatternStatus(source, assets)
    : linkStatus(source, cp.document, cp.sheets, cp.heldSpots);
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
  return (
    pattern && {
      lines: pattern.crease_pattern.line_segments,
      sheet: source.scope.region.boundary,
    }
  );
}

const documentIn = (asset: DiagramAsset | undefined) =>
  isCpDocumentAsset(asset) ? cpDocumentOf(asset) : null;
