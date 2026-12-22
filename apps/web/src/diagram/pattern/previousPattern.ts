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

interface PatternToFetch {
  /** Rejects with a {@link PreviousPatternLost} when the pattern cannot be had after all. */
  readonly document: () => Promise<OristudioCpDocumentSnapshot>;
  /** Not known before Edit's sheets are; asked again then, {@link previousPattern} says. */
  readonly changed: null;
}

export type PreviousPattern = {
  readonly stepId: string;
  /** The number the diagram shows for the step. */
  readonly number: number;
} & (FoundPattern | PatternToFetch);

/** Why a pattern that had to be fetched did not come. */
export class PreviousPatternLost extends Error {
  constructor(
    /** The step's sheet is gone from Edit's pattern, or Edit's sheets could not be found. */
    readonly reason: 'sheet-gone' | 'no-sheets'
  ) {
    super(`The previous pattern cannot be had: ${reason}`);
    this.name = 'PreviousPatternLost';
  }
}

/** The nearest pattern before `place`; `edit` is the pattern open in Edit, or null. */
export function previousPattern(
  diagram: DiagramDocument | null,
  place: DiagramPatternPlace,
  edit: EditSheets | null
): PreviousPattern | null {
  if (!diagram) return null;
  // Asked of a copy with the step in it, so that where it lands is one rule.
  const placed = placePatternStep(diagram, place, createStep());
  if (!placed) return null;
  const before = placed.document.steps.slice(0, stepIndex(placed.document, placed.stepId));
  for (const entry of before.reverse()) {
    if (isTurn(entry) || isLockedStep(entry)) continue;
    const { source } = entry;
    let found: FoundPattern | PatternToFetch | null = null;
    if (ownsPattern(source)) found = ownPattern(source, diagram);
    else if (isEditLink(source) && edit) found = editPatternOf(source, edit);
    if (found) return { stepId: entry.id, number: stepNumber(diagram, entry.id)!, ...found };
  }
  return null;
}

function ownPattern(source: DiagramOwnedCpSource, diagram: DiagramDocument): FoundPattern | null {
  const asset = diagram.assets[source.pattern];
  const document = isCpDocumentAsset(asset) ? cpDocumentOf(asset) : null;
  return document && { document, changed: false };
}

function editPatternOf(
  source: DiagramEditCpSource,
  edit: EditSheets
): FoundPattern | PatternToFetch | null {
  const { document } = edit;
  const sheets = edit.sheetsNow();
  if (sheets) return linkedPattern(source, document, sheets);
  return {
    changed: null,
    document: async () => {
      const fetched = await edit.sheets();
      if (!fetched) throw new PreviousPatternLost('no-sheets');
      const found = linkedPattern(source, document, fetched);
      if (!found) throw new PreviousPatternLost('sheet-gone');
      return found.document;
    },
  };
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
