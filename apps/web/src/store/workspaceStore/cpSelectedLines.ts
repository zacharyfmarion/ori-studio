import { cpStateAfterSelection } from '../../cp-editor/cpDocumentBinding';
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

/** {@link cpStateAfterSelection}, of Edit's document. */
export function documentStateAfterSelection(
  started: OristudioCpDocumentState,
  live: OristudioCpDocumentState | null,
  replaced: OristudioCpSelectedLines,
  current: OristudioCpSelectedLines,
  lastCommandResult: OristudioCpCommandResult | null
): Promise<OristudioCpDocumentState> {
  return cpStateAfterSelection(
    { isCurrent: isCurrentOristudioCpDocumentState, refresh: refreshOristudioCpDocument },
    started,
    live,
    replaced,
    current,
    lastCommandResult
  );
}
