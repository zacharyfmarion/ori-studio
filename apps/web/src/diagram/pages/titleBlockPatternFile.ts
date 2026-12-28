/**
 * A crease pattern read from a file for the first page's title block
 * (`implementation-plans/diagram-title-block-final-cp.md`): read in an
 * engine of its own (`engines/readCpFile.ts`) — Edit's own pattern is never
 * touched — and its lines kept as the asset the block's pattern names (`DiagramCreasePatternAsset`): every
 * line in its role, fitted to `CREASE_PATTERN_ASSET_BOX`, within what a file
 * keeps (`storedSheetThumbnail`). The original file is not kept. A file with
 * no mountain or valley fold is refused: the block draws the final folds.
 */
import { linesSheetThumbnail } from '../../cp-workspace/sheets/linesSheetThumbnail';
import { storedSheetThumbnail } from '../../cp-workspace/sheets/sheetThumbnail';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { readCpFile } from '../../engines/readCpFile';
import { creasePatternFileFormat, type ImportedCreasePatternFormat } from '../../lib/fileFormats';
import {
  CREASE_PATTERN_ASSET_BOX,
  titleBlockLine,
  type DiagramCreasePatternAsset,
} from '../document/diagramDocument';
import { thumbnailJson } from '../document/diagramFile';

/** Why a file gave no crease pattern: it did not read as one, or it has no mountain or valley fold. */
export type PatternFileRefusal = 'unreadable' | 'no-folds';

/** A crease pattern's lines as the asset the title block names. */
export interface PatternFileAsset {
  asset: DiagramCreasePatternAsset;
  /** Lines were left out to keep within what a file takes back: the shortest creases first. */
  trimmed: boolean;
}

/** What a file gave: its asset and the format it was read as, or why none. */
export type PatternFileResult =
  | ({ ok: true; format: ImportedCreasePatternFormat } & PatternFileAsset)
  | { ok: false; reason: PatternFileRefusal };

/**
 * The asset a crease pattern's lines make, by id `id`, named after the file
 * it came from — every line of the document in its role — or why it makes
 * none: no mountain or valley fold among them. Pure.
 */
export function creasePatternAsset(
  document: OristudioCpDocumentSnapshot,
  name: string,
  id: string
): ({ ok: true } & PatternFileAsset) | { ok: false; reason: 'no-folds' } {
  const ids = document.crease_pattern.line_segments.map((_, index) => index + 1);
  const fitted = linesSheetThumbnail(document, ids, CREASE_PATTERN_ASSET_BOX);
  if (!fitted?.strokes.some((stroke) => stroke.role === 'mountain' || stroke.role === 'valley')) {
    return { ok: false, reason: 'no-folds' };
  }
  const pattern = storedSheetThumbnail(fitted);
  const asset: DiagramCreasePatternAsset = {
    id,
    kind: 'crease-pattern',
    name: titleBlockLine(name),
    pattern,
    bytes: thumbnailJson(pattern).length,
  };
  return { ok: true, asset, trimmed: pattern.strokes.length < fitted.strokes.length };
}

/**
 * A file read as a crease pattern for the title block, as the asset `id`.
 * `unreadable` for a name no loader takes, a file the kernel refuses, or one
 * that takes too long.
 */
export async function readPatternFile(
  bytes: Uint8Array,
  name: string,
  id: string
): Promise<PatternFileResult> {
  const format = creasePatternFileFormat(name);
  if (!format) return { ok: false, reason: 'unreadable' };
  try {
    const made = creasePatternAsset(await readCpFile(bytes, name, format), name, id);
    return made.ok ? { ...made, format } : made;
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}
