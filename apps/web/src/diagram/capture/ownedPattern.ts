/**
 * A drawn pattern made into one a step can own: the asset the file keeps it
 * in, and what a capture of it is asked with; or why it cannot be.
 *
 * Pure: no store, no kernel.
 */
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { creasesOfSheet } from '../../cp-workspace/regions/regionCreases';
import { cpPatternText, readCpPattern } from '../../lib/cpPatternText';
import {
  CP_DOCUMENT_MAX_BYTES,
  cpDocumentOf,
  sameCpDocumentAsset,
} from '../document/cpDocumentAsset';
import {
  randomDiagramId,
  type DiagramAsset,
  type DiagramCpDocumentAsset,
  type DiagramCpScope,
  type DiagramIdFactory,
} from '../document/diagramDocument';

/** A pattern as it was drawn, and the kernel's sheet index of it. */
export interface PatternDraft {
  document: OristudioCpDocumentSnapshot;
  sheets: CpSheetIndex;
}

export type OwnedPattern =
  | {
      status: 'ready';
      asset: DiagramCpDocumentAsset;
      /** The pattern's one sheet. */
      scope: DiagramCpScope;
      /**
       * The pattern as the asset keeps it, which is what to capture from: the
       * draft can say more (a file's active marks) that a fingerprint reads.
       * Shared, so not to be changed.
       */
      document: OristudioCpDocumentSnapshot;
    }
  /** No closed border: there is no paper to show. */
  | { status: 'no-sheet' }
  | { status: 'several-sheets'; count: number }
  | { status: 'too-large'; bytes: number; limit: number };

/**
 * The asset for a draft: the one among `assets` that already holds this very
 * pattern, else a new one. A changed pattern is always a new asset, so an edit
 * to one step never reaches another that shares its pattern.
 */
export function ownedPattern(
  draft: PatternDraft,
  assets: Readonly<Record<string, DiagramAsset>>,
  newId: DiagramIdFactory = randomDiagramId
): OwnedPattern {
  const count = draft.sheets.sheetCount;
  if (count > 1) return { status: 'several-sheets', count };
  const { text } = cpPatternText(draft.document);
  if (text.length > CP_DOCUMENT_MAX_BYTES) {
    return { status: 'too-large', bytes: text.length, limit: CP_DOCUMENT_MAX_BYTES };
  }
  const existing = sameCpDocumentAsset(assets, text);
  const document = existing ? cpDocumentOf(existing) : readCpPattern(text);
  // The index counts the draft's lines: with one left out, its numbers are other lines'.
  if (
    document?.crease_pattern.line_segments.length !==
    draft.document.crease_pattern.line_segments.length
  ) {
    throw new Error('The pattern does not read back as it was drawn');
  }
  const creases = creasesOfSheet(document, draft.sheets, 0);
  if (!creases) return { status: 'no-sheet' };
  const asset: DiagramCpDocumentAsset = existing ?? {
    id: newId('asset'),
    kind: 'cp-document',
    document: text,
    fingerprint: creases.fingerprint,
    drawnFingerprint: creases.drawnFingerprint,
    bytes: text.length,
  };
  return {
    status: 'ready',
    asset,
    scope: { kind: 'segment', region: regionReferenceFor(creases.sheet) },
    document,
  };
}
