import { mirrorSelectedLines } from '../../cp-editor/cpCommandRules';
import type {
  OristudioCpCommandResult,
  OristudioCpDocumentState,
  OristudioCpSelectedLines,
} from '../../engine/oristudioCpTypes';
import {
  isCurrentOristudioCpDocumentState,
  refreshOristudioCpDocument,
} from './oristudioCpRuntime';

export {
  lineSelectionOf,
  mirrorSelectedLines,
  SELECTION_ONLY_CP_OPERATIONS,
} from '../../cp-editor/cpCommandRules';

/**
 * The document state to install once the kernel's selected lines went from
 * `replaced` to `current`, in a change made while `started` was the store's.
 *
 * Normally the same snapshot and geometry, mirrored ({@link
 * mirrorSelectedLines}), in a new state object carrying `lastCommandResult`.
 * The document is fetched again instead when the store replaced its snapshot
 * while the change was in flight, or when any other change to the document has
 * been asked for since the snapshot was read, even one that has not landed: the
 * ids may no longer name the same lines in it, and an edit or undo in flight
 * may be holding it for an undo entry.
 */
export async function documentStateAfterSelection(
  started: OristudioCpDocumentState,
  live: OristudioCpDocumentState | null,
  replaced: OristudioCpSelectedLines,
  current: OristudioCpSelectedLines,
  lastCommandResult: OristudioCpCommandResult | null
): Promise<OristudioCpDocumentState> {
  if (live && live.document === started.document && isCurrentOristudioCpDocumentState(live)) {
    mirrorSelectedLines(live, replaced, current);
    return { ...live, lastCommandResult };
  }
  const refreshed = await refreshOristudioCpDocument(lastCommandResult);
  if (!refreshed) throw new Error('Editable crease-pattern document was released');
  return refreshed;
}
