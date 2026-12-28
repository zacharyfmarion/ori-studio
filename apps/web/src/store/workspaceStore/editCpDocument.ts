import type { CpDocumentEditing } from '../../cp-editor/cpDocumentBinding';
import type { LiveCpPattern } from '../../cp-editor/cpUndo';
import { documentStateAfterSelection } from './cpSelectedLines';
import {
  deselectAllOristudioCp,
  executeOristudioCpCommand,
  executeOristudioCpSelectionCommand,
  insertOristudioCpLineSegments,
  replaceOristudioCpLineSegments,
  restoreOristudioCpDocumentInPlace,
  restoreOristudioCpGeometryInPlace,
  setOristudioCpSelectedLines,
} from './oristudioCpRuntime';
import type { WorkspaceState } from './types';

/**
 * Edit's one open document, as the shared edits (`cp-editor/`) call it. Made of
 * the runtime's functions and not of the binding behind them, so that a test
 * which replaces one of them replaces it here too.
 */
export const editCpDocument: CpDocumentEditing = {
  deselectAll: () => deselectAllOristudioCp(),
  execute: (operationId, payload) => executeOristudioCpCommand(operationId, payload),
  executeSelection: (operationId, payload) =>
    executeOristudioCpSelectionCommand(operationId, payload),
  insertLineSegments: (segments) => insertOristudioCpLineSegments(segments),
  replaceLineSegments: (lineIds, segments) => replaceOristudioCpLineSegments(lineIds, segments),
  restoreDocument: (document, source, lastCommandResult = null) =>
    restoreOristudioCpDocumentInPlace(document, source, lastCommandResult),
  restoreGeometry: (geometry, source, lastCommandResult = null) =>
    restoreOristudioCpGeometryInPlace(geometry, source, lastCommandResult),
  setSelectedLines: (lines) => setOristudioCpSelectedLines(lines),
  stateAfterSelection: documentStateAfterSelection,
};

/** What Edit has open, for the shared edits to read as they start and once the kernel has answered. */
export function editCpPattern(get: () => WorkspaceState): LiveCpPattern {
  return () => {
    const { oristudioCpDocument: document, oristudioCpSelection: selection } = get();
    return document && { document, selection };
  };
}
