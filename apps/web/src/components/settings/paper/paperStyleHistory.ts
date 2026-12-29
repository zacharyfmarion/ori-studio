/**
 * What has been done to the paper styles while Settings is open, to undo and redo. It is the dialog's
 * own history (`ModalFrame.history`), so the keys and the Edit menu act on it while Paper is on show.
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
  /** Hears of every `write`, and of a change from anywhere else. */
  subscribe: (onChange: () => void) => () => void;
}

/** A change to the styles: as it found them, and as it leaves them. */
interface Change {
  from: PaperStyles;
  to: PaperStyles;
}

/**
 * The styles with a change made to them. Only what it changes is taken from it: an export that is
 * still running as Settings opens saves which style it was in once it is done.
 */
function withChange(styles: PaperStyles, { from, to }: Change): PaperStyles {
  const part = <Key extends keyof PaperStyles>(key: Key): PaperStyles[Key] =>
    (to[key] === from[key] ? styles : to)[key];
  return {
    paperStyle: part('paperStyle'),
    paperExport: part('paperExport'),
    creasePatternFoldedFigureStyle: part('creasePatternFoldedFigureStyle'),
  };
}

export function createPaperStyleHistory(
  saved: StylesHolder,
  now: () => number = Date.now
): PaperStyleHistory {
  let done: Change[] = [];
  let undone: Change[] = [];
  let run: { name: string; at: number } | null = null;
  let pressed = false;
  let held: Change | null = null;
  let resting: ReturnType<typeof setTimeout> | undefined;
  /** Those to tell of what is held. The holder tells them of what is saved. */
  const listeners = new Set<() => void>();

  const styles = () => (held ? withChange(saved.read(), held) : saved.read());
  const save = (next: PaperStyles) => {
    clearTimeout(resting);
    held = null;
    saved.write(next);
  };
  const settle = () => {
    if (held) save(styles());
  };
  const hold = (change: Change) => {
    held = change;
    clearTimeout(resting);
    resting = setTimeout(settle, REST_MS);
    for (const listener of [...listeners]) listener();
  };
  /** Turns the last of `steps` around, and leaves that with the others. */
  const go = (steps: Change[], others: Change[]) => {
    const step = steps.pop();
    if (!step) return;
    const back = { from: step.to, to: step.from };
    others.push(back);
    run = null;
    save(withChange(styles(), back));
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
      const step = goesOn ? done.at(-1) : undefined;
      if (step) {
        step.to = withChange(step.to, { from: before, to: after });
        hold({ from: saved.read(), to: after });
        return false;
      }
      done = [...done.slice(1 - STEPS_KEPT), { from: before, to: after }];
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
