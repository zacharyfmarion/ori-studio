/**
 * The pattern a drawn step goes on from: the nearest one before the place it
 * will land.
 *
 * A step has one when its lines can be had exactly: it owns its pattern, or it
 * is linked to a sheet that is still in the pattern open in Edit. Every other
 * entry is passed over. Pure: Edit is asked through the pattern it is given,
 * and nothing is changed.
 */
import { cutSheet } from '../../cp-workspace/sheets/cutSheet';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import {
  placePatternStep,
  type DiagramPatternPlace,
} from '../../store/workspaceStore/diagramPatternStep';
import { knownCreasesOf } from '../capture/captureCreases';
import { sourceSheet, stepLinkStatus } from '../capture/linkStatus';
import type { DiagramPattern } from '../capture/patternSource';
import { cpDocumentOf } from '../document/cpDocumentAsset';
import {
  createStep,
  isCpDocumentAsset,
  isEditLink,
  isLockedStep,
  isTurn,
  ownsPattern,
  stepIndex,
  stepNumber,
  type DiagramDocument,
  type DiagramEditCpSource,
  type DiagramOwnedCpSource,
} from '../document/diagramDocument';

/** What is asked of Edit's pattern. */
export type EditSheets = Pick<DiagramPattern, 'document' | 'sheets' | 'sheetsNow'>;

interface FoundPattern {
  /** Shared with others who read it, so not to be changed. */
  readonly document: OristudioCpDocumentSnapshot;
  /** Edit's lines for the step's sheet are no longer the ones its picture shows. */
  readonly changed: boolean;
}

export interface PreviousPattern extends FoundPattern {
  readonly stepId: string;
  /** The number the diagram shows for the step. */
  readonly number: number;
}

/**
 * The nearest pattern before `place`; `edit` is the pattern open in Edit, or
 * null. `unsettled` while it depends on Edit's sheets and they are not known
 * ({@link settledPreviousPattern} waits for them).
 */
export function previousPattern(
  diagram: DiagramDocument | null,
  place: DiagramPatternPlace,
  edit: EditSheets | null
): PreviousPattern | 'unsettled' | null {
  if (!diagram) return null;
  // Asked of a copy with the step in it, so that where it lands is one rule.
  const placed = placePatternStep(diagram, place, createStep());
  if (!placed) return null;
  const before = placed.document.steps.slice(0, stepIndex(placed.document, placed.stepId));
  for (const entry of before.reverse()) {
    if (isTurn(entry) || isLockedStep(entry)) continue;
    const { source } = entry;
    let found: FoundPattern | null = null;
    if (ownsPattern(source)) {
      const document = ownPattern(source, diagram);
      found = document && { document, changed: false };
    } else if (isEditLink(source) && edit) {
      const sheets = edit.sheetsNow();
      if (!sheets) return 'unsettled';
      found = linkedPattern(source, edit.document, sheets);
    }
    if (found) return { stepId: entry.id, number: stepNumber(diagram, entry.id)!, ...found };
  }
  return null;
}

/** The same, once Edit's sheets are known. Without them no linked step has a pattern to give. */
export async function settledPreviousPattern(
  diagram: DiagramDocument | null,
  place: DiagramPatternPlace,
  edit: EditSheets | null
): Promise<PreviousPattern | null> {
  const sheets = edit && (await edit.sheets());
  const found = previousPattern(diagram, place, sheets && { ...edit, sheetsNow: () => sheets });
  return found === 'unsettled' ? null : found;
}

/**
 * The pattern a step owns, as the file keeps it; null for one that is not in
 * it, or does not read. Shared with others who read it, so not to be changed.
 */
export function ownPattern(
  source: DiagramOwnedCpSource,
  diagram: DiagramDocument
): OristudioCpDocumentSnapshot | null {
  const asset = diagram.assets[source.pattern];
  return isCpDocumentAsset(asset) ? cpDocumentOf(asset) : null;
}

function linkedPattern(
  source: DiagramEditCpSource,
  document: OristudioCpDocumentSnapshot,
  sheets: CpSheetIndex
): FoundPattern | null {
  const sheet = sourceSheet(source, document, sheets);
  if (!sheet) return null;
  // The lines alone: the step's own status also reads out of date when only its held face changed.
  const lines = stepLinkStatus(
    source.scope,
    knownCreasesOf(source),
    document,
    sheets,
    source.drawnFingerprint
  );
  return { document: cutSheet(document, sheets, sheet.id), changed: lines === 'stale' };
}
