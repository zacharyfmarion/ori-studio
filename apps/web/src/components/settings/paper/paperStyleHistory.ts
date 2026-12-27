/**
 * What has been done to the paper styles while Settings is open, to undo and redo: the styles as
 * they were before each change. It is the dialog's own history (`ModalFrame.history`), so the keys
 * and the Edit menu act on it while Paper is on show.
 */
import type { ModalHistory } from '../../../keyboard/dialogShortcuts';
import type { PaperStyles } from '../../../lib/paperStyleList';
import { useSettingsStore } from '../../../store/settingsStore';

/** Changes of one run this close together are one step: a slider's drag, a colour picker's. */
const RUN_MS = 1200;
const STEPS_KEPT = 60;

export interface PaperStyleHistory extends ModalHistory {
  /**
   * Makes a change, and answers whether it is a step of its own to undo. `run` names what is being
   * dragged: changes with the same one, close together, are one step.
   */
  change: (edit: (styles: PaperStyles) => PaperStyles, run?: string) => boolean;
  subscribe: (onChange: () => void) => () => void;
}

interface StylesHolder {
  read: () => PaperStyles;
  write: (styles: PaperStyles) => void;
}

export function createPaperStyleHistory(
  { read, write }: StylesHolder,
  now: () => number = Date.now
): PaperStyleHistory {
  let done: PaperStyles[] = [];
  let undone: PaperStyles[] = [];
  let run: { name: string; at: number } | null = null;
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of [...listeners]) listener();
  };
  const go = (from: PaperStyles[], back: PaperStyles[]) => {
    const styles = from.pop();
    if (!styles) return;
    back.push(read());
    run = null;
    write(styles);
    changed();
  };

  return {
    change: (edit, name) => {
      const before = read();
      const after = edit(before);
      if (after === before) return false;
      const at = now();
      const goesOn = name !== undefined && run?.name === name && at - run.at < RUN_MS;
      run = name === undefined ? null : { name, at };
      write(after);
      if (goesOn) return false;
      done = [...done.slice(1 - STEPS_KEPT), before];
      undone = [];
      changed();
      return true;
    },
    undo: () => go(done, undone),
    redo: () => go(undone, done),
    canUndo: () => done.length > 0,
    canRedo: () => undone.length > 0,
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  };
}

/** What the settings store holds of the paper styles. */
export function paperStylesIn({
  paperStyle,
  paperExport,
  creasePatternFoldedFigureStyle,
}: PaperStyles): PaperStyles {
  return { paperStyle, paperExport, creasePatternFoldedFigureStyle };
}

/** A history of the app's own styles, empty: one for each time Settings opens. */
export function paperStyleHistory(): PaperStyleHistory {
  return createPaperStyleHistory({
    read: () => paperStylesIn(useSettingsStore.getState()),
    write: (styles) => useSettingsStore.getState().setPaperStyles(styles),
  });
}
