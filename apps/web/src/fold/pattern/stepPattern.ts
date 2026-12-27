/**
 * A step's crease pattern as the crease pattern modal opens on it: the one Send
 * to Edit sends, with the creases that are not folded as auxiliary lines, as
 * Edit has them.
 */
import { fetchDocumentAndGeometry } from '../../cp-editor/cpDocumentBinding';
import type {
  OristudioCpDiagnosticEntry,
  OristudioCpDocumentSnapshot,
} from '../../engine/oristudioCpTypes';
import type { CpClient } from '../../engines/cpTaskSession';

export interface StepPattern {
  readonly document: OristudioCpDocumentSnapshot;
  /** What the foldability check finds in it. A step that folds can have some, from rounding. */
  readonly findings: readonly OristudioCpDiagnosticEntry[];
}

/** Read the FOLD text of a step's pattern (`sendToEdit`) in `client`, which keeps nothing of it. */
export async function readStepPattern(client: CpClient, text: string): Promise<StepPattern> {
  const handle = await client.loadFoldFile(text);
  try {
    let { document } = await fetchDocumentAndGeometry(client, handle);
    const unfolded = document.crease_pattern.line_segments.flatMap(({ color }, index) =>
      color === 'None' ? [index + 1] : []
    );
    if (unfolded.length > 0) {
      await client.executeCommand(handle, 'CreaseSetLineColor', {
        line_ids: unfolded,
        line_color: 'Cyan3',
      });
      ({ document } = await fetchDocumentAndGeometry(client, handle));
    }
    const { diagnostic_entries } = await client.executeCommand(handle, 'CheckCamv');
    return { document, findings: diagnostic_entries ?? [] };
  } finally {
    await client.freeDocument(handle);
  }
}
