import type { CpGeometryTransport } from '../engine/oristudioCpGeometry';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
  OristudioCpSelectedLines,
} from '../engine/oristudioCpTypes';
import type { OristudioCpSelection } from '../lib/creasePatternViewport';
import { MAX_CP_HISTORY } from './cpCommandRules';
import { NO_CP_DOCUMENT, type CpDocumentEditing } from './cpDocumentBinding';

/** What an editor has open: the pattern as the kernel gave it, and what is selected on it. */
export interface CpPattern {
  readonly document: OristudioCpDocumentState;
  readonly selection: OristudioCpSelection;
}

/**
 * The editor's pattern now, or null with none open. A function, because an edit
 * reads it as it starts and again once the kernel has answered: another change
 * may have landed in between.
 */
export type LiveCpPattern = () => CpPattern | null;

/** The editor's pattern as a change starts. */
export function openCpPattern(live: LiveCpPattern): CpPattern {
  const pattern = live();
  if (!pattern) throw new Error(NO_CP_DOCUMENT);
  return pattern;
}

/**
 * A pattern to put back: the editor's own compact arrays, shared and not copied,
 * or the snapshot of a state read without them. Nothing writes into either once
 * an entry holds it (`CpDocumentBinding.isCurrent`). The arrays are 26 MiB for
 * 489k creases, and the snapshot several times that.
 */
export type CpUndoDocument =
  { geometry: CpGeometryTransport } | { snapshot: OristudioCpDocumentSnapshot };

/**
 * One step of an editor's undo stack, as far as the pattern goes. An editor may
 * keep more in its entries: Edit's also hold what else is on its canvas.
 */
export interface CpUndoEntry {
  /** The pattern before the change. Not on a selection's entry, which left it alone. */
  readonly document?: CpUndoDocument;
  /** The kernel's selected lines before a change that was only a selection. */
  readonly selectedLines?: OristudioCpSelectedLines;
  readonly selection: OristudioCpSelection;
  readonly label: string;
  readonly timestamp: string;
}

/** The entry for a change to `before`, or for a selection that replaced `replacedLines` in it. */
export function cpUndoEntry(
  before: CpPattern,
  label: string,
  replacedLines?: OristudioCpSelectedLines
): CpUndoEntry {
  const { document } = before;
  return {
    ...(replacedLines
      ? { selectedLines: replacedLines }
      : {
          document: document.geometry
            ? { geometry: document.geometry }
            : { snapshot: document.document },
        }),
    selection: before.selection,
    label,
    timestamp: new Date().toISOString(),
  };
}

export interface CpUndoStacks<Entry extends CpUndoEntry = CpUndoEntry> {
  readonly past: readonly Entry[];
  readonly future: readonly Entry[];
}

/**
 * The undo stack with `entry` on top, at most {@link MAX_CP_HISTORY} deep. A new
 * edit also empties the redo stack, which is the editor's to do. `dropped` hears
 * of each entry the cap takes off the bottom.
 */
export function withCpUndoEntry<Entry extends CpUndoEntry>(
  past: readonly Entry[],
  entry: Entry,
  dropped?: (entry: Entry) => void
): Entry[] {
  const grown = [...past, entry];
  const kept = grown.slice(-MAX_CP_HISTORY);
  if (dropped) for (const gone of grown.slice(0, grown.length - kept.length)) dropped(gone);
  return kept;
}

/** The stacks once the top of `past` has been undone, with `opposite` to redo it. */
export function undoneCpStacks<Entry extends CpUndoEntry>(
  { past, future }: CpUndoStacks<Entry>,
  opposite: Entry
): { past: Entry[]; future: Entry[] } {
  return { past: past.slice(0, -1), future: [opposite, ...future].slice(0, MAX_CP_HISTORY) };
}

/** The stacks once the front of `future` has been redone, with `opposite` to undo it. */
export function redoneCpStacks<Entry extends CpUndoEntry>(
  { past, future }: CpUndoStacks<Entry>,
  opposite: Entry
): { past: Entry[]; future: Entry[] } {
  return { past: [...past, opposite].slice(-MAX_CP_HISTORY), future: future.slice(1) };
}

/** A pattern put back, and the entry that goes the other way. */
export interface CpUndoStep extends CpPattern {
  readonly changed: 'creases' | 'selection';
  readonly opposite: CpUndoEntry;
}

/**
 * Undo or redo: put back the pattern `entry` holds.
 *
 * A selection's entry changed nothing but which lines are selected, so only
 * those go back into the kernel, and the editor keeps its snapshot and geometry
 * (`mirrorSelectedLines`). Any other entry restores its whole document.
 */
export async function putBackCpUndoEntry(
  binding: CpDocumentEditing,
  live: LiveCpPattern,
  entry: CpUndoEntry
): Promise<CpUndoStep> {
  const started = openCpPattern(live);
  if (entry.selectedLines) {
    const replaced = await binding.setSelectedLines(entry.selectedLines);
    return {
      document: await binding.stateAfterSelection(
        started.document,
        live()?.document ?? null,
        replaced,
        entry.selectedLines,
        null
      ),
      selection: entry.selection,
      changed: 'selection',
      opposite: cpUndoEntry(started, entry.label, replaced),
    };
  }
  if (!entry.document) throw new Error(`The undo step "${entry.label}" holds no crease pattern`);
  const { source } = started.document;
  return {
    document: await ('geometry' in entry.document
      ? binding.restoreGeometry(entry.document.geometry, source)
      : binding.restoreDocument(entry.document.snapshot, source)),
    selection: entry.selection,
    changed: 'creases',
    opposite: cpUndoEntry(started, entry.label),
  };
}
