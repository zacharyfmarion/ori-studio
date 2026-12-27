/**
 * What has been done to the paper styles while Settings is open, to undo and redo: the styles as
 * they were before each change. It is the dialog's own history (`ModalFrame.history`), so the keys
 * and the Edit menu act on it while Paper is on show.
 *
 * Whatever is behind Settings draws itself again with each style that is saved, and a drag makes one
 * at every move. So past its first change a drag is held here, for Settings alone, until it rests.
 */
import { shallow } from 'zustand/shallow';
import type { ModalHistory } from '../../../keyboard/dialogShortcuts';
import type { PaperStyles } from '../../../lib/paperStyleList';
import { useSettingsStore } from '../../../store/settingsStore';

/** Changes of one run this close together are one step: a slider's from the keys, a colour picker's. */
const RUN_MS = 1200;
/** How long a run pauses before what is held of it is saved. A press that ends saves it at once. */
const REST_MS = 250;
const STEPS_KEPT = 60;

export interface LivePaperStyles {
  /** The styles as of now, with what is held of a drag. */
  styles: () => PaperStyles;
  /** Hears of every change to the styles, held or saved, here or elsewhere. */
  subscribe: (onChange: () => void) => () => void;
}

export interface PaperStyleHistory extends ModalHistory, LivePaperStyles {
  /**
   * Makes a change, and answers whether it is a step of its own to undo. `run` names what is being
   * dragged: changes with the same one are one step, as long as they are of one press or, where
   * nothing is pressed, close together.
   */
  change: (edit: (styles: PaperStyles) => PaperStyles, run?: string) => boolean;
  /** Something is pressed, or let go of. */
  press: (down: boolean) => void;
  /** Saves what is held of a drag, now. */
  settle: () => void;
}

interface StylesHolder {
  /** The same object until they change. */
  read: () => PaperStyles;
  write: (styles: PaperStyles) => void;
  subscribe: (onChange: () => void) => () => void;
}

export function createPaperStyleHistory(
  saved: StylesHolder,
  now: () => number = Date.now
): PaperStyleHistory {
  let done: PaperStyles[] = [];
  let undone: PaperStyles[] = [];
  let run: { name: string; at: number } | null = null;
  let pressed = false;
  let held: PaperStyles | null = null;
  let resting: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const styles = () => held ?? saved.read();
  const changed = () => {
    for (const listener of [...listeners]) listener();
  };
  const save = (next: PaperStyles) => {
    clearTimeout(resting);
    held = null;
    saved.write(next);
    changed();
  };
  const settle = () => {
    if (held) save(held);
  };
  const hold = (next: PaperStyles) => {
    held = next;
    clearTimeout(resting);
    resting = setTimeout(settle, REST_MS);
    changed();
  };
  const go = (from: PaperStyles[], back: PaperStyles[]) => {
    const next = from.pop();
    if (!next) return;
    back.push(styles());
    run = null;
    save(next);
  };

  return {
    styles,
    change: (edit, name) => {
      const before = styles();
      const after = edit(before);
      if (after === before) return false;
      const at = now();
      const goesOn = name !== undefined && run?.name === name && (pressed || at - run.at < RUN_MS);
      run = name === undefined ? null : { name, at };
      if (goesOn) {
        hold(after);
        return false;
      }
      done = [...done.slice(1 - STEPS_KEPT), before];
      undone = [];
      save(after);
      return true;
    },
    press: (down) => {
      pressed = down;
      if (down) run = null;
      settle();
    },
    settle,
    undo: () => go(done, undone),
    redo: () => go(undone, done),
    canUndo: () => done.length > 0,
    canRedo: () => undone.length > 0,
    subscribe: (onChange) => {
      const stop = saved.subscribe(onChange);
      listeners.add(onChange);
      return () => {
        stop();
        listeners.delete(onChange);
      };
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
  let last = paperStylesIn(useSettingsStore.getState());
  return createPaperStyleHistory({
    read: () => {
      const next = paperStylesIn(useSettingsStore.getState());
      if (!shallow(last, next)) last = next;
      return last;
    },
    write: (styles) => useSettingsStore.getState().setPaperStyles(styles),
    subscribe: useSettingsStore.subscribe,
  });
}
