/**
 * Copy and Paste of a crease pattern's creases. The app has one clipboard, which
 * these neither read nor write: they answer with what it has to keep.
 */
import {
  buildCpLineClipboardPayload,
  offsetCpLineSegmentsForPaste,
  placeCpLineSegmentsAt,
  type CpLineClipboardPayload,
} from '../lib/creasePatternClipboard';
import type { Point } from '../lib/geometry';
import type { CpEditorState, CpEditorVerbs } from './cpEditorController';

/** What the app keeps after a paste, named as its store names it. */
export interface CpPasted {
  clipboardPasteCount: number;
  error: null;
  projectMessage: string;
}

/** And after a copy. */
export interface CpCopied extends CpPasted {
  clipboard: CpLineClipboardPayload;
}

function holdsCpLines(clipboard: { kind: string } | null): clipboard is CpLineClipboardPayload {
  return clipboard?.kind === 'cp-lines';
}

/** Copy the selected creases. Null with none selected. */
export function copyCpLines({
  document,
  selection,
}: Pick<CpEditorState, 'document' | 'selection'>): CpCopied | null {
  const clipboard = buildCpLineClipboardPayload(document?.document, selection);
  if (!clipboard) return null;
  return {
    clipboard,
    clipboardPasteCount: 0,
    error: null,
    projectMessage: `Copied ${clipboard.lines.length} CP lines`,
  };
}

/**
 * Paste the clipboard's creases through `insertLines`. Null when it holds none,
 * or when the pattern would not take them.
 *
 * Two placements, and which one applies is decided by whether the caller had a
 * point at all. A right-click knows where it happened, so the paste lands there;
 * Cmd+V does not, so it cascades off the copy origin the way it always has.
 */
export async function pasteCpLines(
  clipboard: { kind: string } | null,
  pasteCount: () => number,
  insertLines: CpEditorVerbs['insertLines'],
  at?: Point
): Promise<CpPasted | null> {
  if (!holdsCpLines(clipboard) || clipboard.lines.length === 0) return null;
  const segments = at
    ? placeCpLineSegmentsAt(clipboard.lines, at)
    : offsetCpLineSegmentsForPaste(clipboard.lines, pasteCount());
  if (!(await insertLines(segments, 'Paste CP lines'))) return null;
  return {
    // The counter only advances for a cascading paste. It exists so repeats
    // do not stack, and a placed paste answers that question itself — while
    // *bumping* it would make the next Cmd+V skip a step for no reason the
    // user could see.
    clipboardPasteCount: at ? pasteCount() : pasteCount() + 1,
    error: null,
    projectMessage: `Pasted ${segments.length} CP lines`,
  };
}
