/**
 * What an edit does to a crease pattern, whichever editor makes it. Each takes
 * the editor's pattern and answers with what changed; the editor puts that in
 * its own state, and reads the rest of that state (its undo stack first) only
 * once it has the answer, or two edits that overlap would lose a step. A
 * refusal by the kernel rejects.
 */
import type {
  OristudioCpCommandPayload,
  OristudioCpCommandResult,
  OristudioCpDocumentState,
  OristudioCpGridMetadata,
  OristudioCpLineSegment,
} from '../engine/oristudioCpTypes';
import {
  cpSelectionSize,
  emptyOristudioCpSelection,
  toggleCpSelectionList,
  type OristudioCpSelection,
} from '../lib/creasePatternViewport';
import type { OristudioCpOperationId } from '../lib/oristudioCpCommands';
import {
  lineSelectionOf,
  NON_MUTATING_CP_OPERATIONS,
  normalizeOristudioCpGridPatch,
  oristudioCpGridEquals,
  oristudioCpSelectionAfterCommand,
  selectedLineSelectionFromDocument,
  SELECTION_ONLY_CP_OPERATIONS,
} from './cpCommandRules';
import type { CpDocumentBinding } from './cpDocumentBinding';
import {
  cpUndoEntry,
  openCpPattern,
  type CpPattern,
  type CpUndoEntry,
  type LiveCpPattern,
} from './cpUndo';

/** The pattern after an edit, and what it was that changed. */
export interface CpEdit extends CpPattern {
  /** `nothing` is a check: the creases are read again, and are the same. */
  readonly changed: 'creases' | 'grid' | 'selection' | 'nothing';
  /** The step to put on the undo stack, or null for none. */
  readonly undo: CpUndoEntry | null;
}

export interface CpCommandEdit extends CpEdit {
  /** The finding to look at: a check's first, and none after anything else. */
  readonly finding: string | null;
  /** The foldability check's result, when that is what ran. */
  readonly checked: OristudioCpCommandResult | null;
}

/** Run a command. `payload` has been through `normalizeOristudioCpCommandPayload`. */
export async function runCpCommand(
  binding: CpDocumentBinding,
  live: LiveCpPattern,
  operationId: OristudioCpOperationId,
  payload: OristudioCpCommandPayload
): Promise<CpCommandEdit> {
  const started = openCpPattern(live);
  if (SELECTION_ONLY_CP_OPERATIONS.has(operationId)) {
    const { before, after, result } = await binding.executeSelection(operationId, payload);
    return {
      document: await binding.stateAfterSelection(
        started.document,
        live()?.document ?? null,
        before,
        after,
        result
      ),
      selection: lineSelectionOf(after),
      changed: 'selection',
      undo: cpUndoEntry(started, operationId, before),
      finding: null,
      checked: null,
    };
  }
  const document = await binding.execute(operationId, payload);
  const mutates = !NON_MUTATING_CP_OPERATIONS.has(operationId);
  const result = document.lastCommandResult;
  return {
    document,
    selection: oristudioCpSelectionAfterCommand(operationId, started.selection, document.document),
    changed: mutates ? 'creases' : 'nothing',
    undo: mutates ? cpUndoEntry(started, operationId) : null,
    finding: mutates ? null : (result?.diagnostic_entries?.[0]?.id ?? null),
    checked: result?.operation === 'CheckCamv' ? result : null,
  };
}

/** An edit made of creases rather than a command: what `edit` leaves selected is selected. */
export async function editCpLines(
  live: LiveCpPattern,
  label: string,
  edit: () => Promise<OristudioCpDocumentState>
): Promise<CpEdit> {
  const started = openCpPattern(live);
  const document = await edit();
  return {
    document,
    selection: selectedLineSelectionFromDocument(document.document),
    changed: 'creases',
    undo: cpUndoEntry(started, label),
  };
}

/** Add creases, as a paste does. Null when there are none to add. */
export async function insertCpLines(
  binding: CpDocumentBinding,
  live: LiveCpPattern,
  segments: OristudioCpLineSegment[],
  label: string
): Promise<CpEdit | null> {
  if (segments.length === 0) return null;
  return editCpLines(live, label, () => binding.insertLineSegments(segments));
}

/** Put other creases in the place of some, as moving a selection does. Null with nothing to do. */
export async function replaceCpLines(
  binding: CpDocumentBinding,
  live: LiveCpPattern,
  lineIds: number[],
  segments: OristudioCpLineSegment[],
  label: string
): Promise<CpEdit | null> {
  if (lineIds.length === 0 || segments.length === 0) return null;
  return editCpLines(live, label, () => binding.replaceLineSegments(lineIds, segments));
}

/** Change the pattern's grid. Null when `patch` leaves it as it is. */
export async function changeCpGrid(
  binding: CpDocumentBinding,
  live: LiveCpPattern,
  patch: Partial<OristudioCpGridMetadata>,
  label: string
): Promise<CpEdit | null> {
  const started = openCpPattern(live);
  const { document: snapshot, source, lastCommandResult } = started.document;
  const grid = normalizeOristudioCpGridPatch(snapshot.crease_pattern.grid, patch);
  if (oristudioCpGridEquals(snapshot.crease_pattern.grid, grid)) return null;
  const document = await binding.restoreDocument(
    { ...snapshot, crease_pattern: { ...snapshot.crease_pattern, grid } },
    source,
    lastCommandResult
  );
  return {
    document,
    selection: live()?.selection ?? started.selection,
    changed: 'grid',
    undo: cpUndoEntry(started, label),
  };
}

const NO_LINES = { ids: new Uint32Array(0), values: new Int32Array(0) };

/**
 * Clear the kernel's selected lines, after the editor has cleared its own. No
 * undo step. Answers with the document state to install, or null when there is
 * none: nothing is open, or something has been selected meanwhile.
 */
export async function deselectCpLines(
  binding: CpDocumentBinding,
  live: LiveCpPattern
): Promise<OristudioCpDocumentState | null> {
  const started = live();
  if (!started) return null;
  const cleared = await binding.deselectAll();
  if (!cleared) return null;
  const document = await binding.stateAfterSelection(
    started.document,
    live()?.document ?? null,
    cleared,
    NO_LINES,
    null
  );
  const now = live();
  return now && cpSelectionSize(now.selection) === 0 ? document : null;
}

/**
 * The selection after a click on an element. The kernel hears of no click: its
 * selected lines stay as the last selection command left them.
 */
export function clickedCpSelection(
  selection: OristudioCpSelection,
  kind: 'lines' | 'points' | 'circles' | 'texts',
  id: number,
  additive: boolean
): OristudioCpSelection {
  return additive
    ? { ...selection, [kind]: toggleCpSelectionList(selection[kind], id) }
    : { ...emptyOristudioCpSelection(), [kind]: [id] };
}
