import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { chooseRegionCreases, fingerprintLike } from '../../cp-workspace/regions/regionCreases';
import { keyDigest } from '../../lib/keyDigest';
import { canonicalJson } from '../document/foldDigest';
import type { FoldCpJumpOp } from '../document/foldSequenceDocument';

/** Geometry and assignments, including guides and angle hints; selection,
 * viewport, names and editor annotations cannot stale a Collapse. */
export function projectCpRevision(document: OristudioCpDocumentSnapshot): string {
  const lines = [
    ...document.crease_pattern.line_segments,
    ...document.crease_pattern.aux_line_segments,
  ];
  return keyDigest(
    lines
      .map(({ a, b, color, fold_magnitude, fold_direction_hint }) =>
        canonicalJson({ a, b, color, fold_magnitude, fold_direction_hint })
      )
      .sort(),
    'collapse-cp1:'
  );
}

/**
 * The revision a Collapse imported from `source` would save now, to tell
 * whether its pattern changed since: the whole pattern's
 * ({@link projectCpRevision}), or for a sheet, the fingerprint of every line
 * it draws, found in the sheet index every link is made in and taken by the
 * rule the saved one was (`fingerprintLike`). So an import kept from before
 * the drawing's fingerprint (`rc1:`) does not read as changed for that alone.
 * Null for a sheet not found, or before the index is ready.
 */
export function linkedCpRevision(
  document: OristudioCpDocumentSnapshot,
  source: NonNullable<FoldCpJumpOp['source']>,
  sheets: CpSheetIndex | null
): string | null {
  if (!source.region) return projectCpRevision(document);
  const known = { fingerprint: source.revision, drawn: true };
  const choice = chooseRegionCreases(
    document,
    { kind: 'segment', region: source.region },
    sheets,
    known
  );
  return choice.status === 'found' ? fingerprintLike(choice.creases, known) : null;
}
