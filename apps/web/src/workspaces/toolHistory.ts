/**
 * A tool's own Undo and Redo, asked before its workspace's document history.
 *
 * A tool that holds work of its own between clicks — Fold's Collapse, with
 * its creases set and lines drawn — answers Undo and Redo first while it
 * holds any: the document's history would change the step that work was done
 * on, and drop it. One registers per editing context; every undo path (keys,
 * the menu bar, the native menu, the touch pills) reaches the Edit menu's
 * undo arm (`commands/menuActions.ts`), which asks it before anything else
 * runs, as a dialog's history is asked (`keyboard/dialogShortcuts.ts`,
 * `registerModalHistory`); the capabilities ask it too, so Undo is offered
 * while the tool has a step and the document has none.
 *
 * Store-free and React-free.
 */
import type { EditingContext } from './editingContext';

export type ToolHistoryVerb = 'undo' | 'redo';

/**
 * How a tool answers Undo or Redo: `run` steps its own history; `hold` has
 * nothing of its own to step but holds work the document's would drop, so
 * neither runs; `pass` leaves it to the document.
 */
export type ToolHistoryAnswer = 'run' | 'hold' | 'pass';

export interface ToolHistory {
  answer(verb: ToolHistoryVerb): ToolHistoryAnswer;
  run(verb: ToolHistoryVerb): void;
  /**
   * The tool passed `verb` and the document is about to take it. A tool
   * keeping steps for its own Redo forgets them on a passed Undo: the
   * document's step back now comes after them, so Redo must reach the
   * document first, and a replay of the tool's would put its work back in
   * the document's place. Only an Undo the document can take gets here
   * (`commands/menuActions.ts` runs no disabled action).
   */
  passed?(verb: ToolHistoryVerb): void;
}

/** Each context's histories, the latest registered last: the one asked. */
const histories = new Map<EditingContext, ToolHistory[]>();
const listeners = new Set<() => void>();
let version = 0;

/** Tell whoever shows Undo and Redo (`useWorkspaceCapabilities`) that an answer may have changed. */
export function toolHistoryChanged(): void {
  version += 1;
  for (const listener of [...listeners]) listener();
}

/** Ask `history` first for Undo and Redo while `context` is the one edited; the returned function stops. */
export function registerToolHistory(context: EditingContext, history: ToolHistory): () => void {
  histories.set(context, [...(histories.get(context) ?? []), history]);
  toolHistoryChanged();
  return () => {
    const left = (histories.get(context) ?? []).filter((each) => each !== history);
    if (left.length > 0) histories.set(context, left);
    else histories.delete(context);
    toolHistoryChanged();
  };
}

/** How the tool registered for `context` answers `verb`; `pass` with none. */
export function toolHistoryAnswer(
  context: EditingContext,
  verb: ToolHistoryVerb
): ToolHistoryAnswer {
  return histories.get(context)?.at(-1)?.answer(verb) ?? 'pass';
}

/**
 * Undo or Redo through the tool registered for `context`: whether the tool
 * took it — ran it, or held it — so the document's must not run. A tool that
 * passes is told so (`ToolHistory.passed`) before the document steps.
 */
export function runToolHistory(context: EditingContext, verb: ToolHistoryVerb): boolean {
  const history = histories.get(context)?.at(-1);
  const answer = history?.answer(verb) ?? 'pass';
  if (answer === 'run') history?.run(verb);
  else if (answer === 'pass') history?.passed?.(verb);
  return answer !== 'pass';
}

export function subscribeToolHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A number that changes whenever an answer may have: a snapshot for `useSyncExternalStore`. */
export function toolHistoryVersion(): number {
  return version;
}
