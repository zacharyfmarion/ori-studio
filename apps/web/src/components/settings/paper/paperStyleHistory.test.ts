import { describe, expect, it, vi } from 'vitest';
import type { PaperStyles } from '../../../lib/paperStyleList';
import { useSettingsStore } from '../../../store/settingsStore';
import { createPaperStyleHistory, paperStylesIn } from './paperStyleHistory';

const START = paperStylesIn(useSettingsStore.getInitialState());

/** A history over styles held here, and a clock to move. */
function history() {
  const held = { styles: START, at: 0 };
  const steps = createPaperStyleHistory(
    {
      read: () => held.styles,
      write: (styles) => {
        held.styles = styles;
      },
    },
    () => held.at
  );
  const erode = () => held.styles.paperStyle.display.erode;
  /** Something changed about the styles that is easy to read back. */
  const to =
    (value: number) =>
    (styles: PaperStyles): PaperStyles => ({
      ...styles,
      paperStyle: {
        ...styles.paperStyle,
        display: { ...styles.paperStyle.display, erode: value },
      },
    });
  return { steps, erode, to, held };
}

describe('the history of the paper styles', () => {
  it('goes back over changes and forward again, one at a time', () => {
    const { steps, erode, to } = history();
    expect([steps.canUndo(), steps.canRedo()]).toEqual([false, false]);
    expect(steps.change(to(0.01))).toBe(true);
    expect(steps.change(to(0.02))).toBe(true);
    expect([steps.canUndo(), steps.canRedo()]).toEqual([true, false]);
    steps.undo();
    expect([erode(), steps.canUndo(), steps.canRedo()]).toEqual([0.01, true, true]);
    steps.undo();
    expect([erode(), steps.canUndo()]).toEqual([START.paperStyle.display.erode, false]);
    steps.undo();
    steps.redo();
    steps.redo();
    expect([erode(), steps.canRedo()]).toEqual([0.02, false]);
    steps.redo();
    expect(erode()).toBe(0.02);
  });

  it('takes a change that changes nothing for none', () => {
    const { steps, held } = history();
    expect(steps.change((styles) => styles)).toBe(false);
    expect(steps.canUndo()).toBe(false);
    expect(held.styles).toBe(START);
  });

  it('makes one step of a drag: changes of one name, close together', () => {
    const { steps, erode, to, held } = history();
    expect(steps.change(to(0.01), 'erode')).toBe(true);
    held.at += 1000;
    expect(steps.change(to(0.02), 'erode')).toBe(false);
    // As long as each is close to the last, however long it goes on.
    held.at += 1000;
    expect(steps.change(to(0.03), 'erode')).toBe(false);
    steps.undo();
    expect([erode(), steps.canUndo()]).toEqual([START.paperStyle.display.erode, false]);
    steps.redo();
    expect(erode()).toBe(0.03);
  });

  it('makes one step of a press, however long it rests, and another of the next', () => {
    const { steps, to, held } = history();
    steps.press(true);
    expect(steps.change(to(0.01), 'erode')).toBe(true);
    held.at += 60_000;
    expect(steps.change(to(0.02), 'erode')).toBe(false);
    steps.press(false);
    // At once, on the same control.
    steps.press(true);
    expect(steps.change(to(0.03), 'erode')).toBe(true);
    steps.press(false);
    // The keys go by the time between them.
    expect(steps.change(to(0.04), 'erode')).toBe(false);
    held.at += 1200;
    expect(steps.change(to(0.05), 'erode')).toBe(true);
  });

  it('starts another step after a pause, for another control, and after a plain change', () => {
    const { steps, to, held } = history();
    expect(steps.change(to(0.01), 'erode')).toBe(true);
    held.at += 1200;
    expect(steps.change(to(0.02), 'erode')).toBe(true);
    expect(steps.change(to(0.03), 'light')).toBe(true);
    expect(steps.change(to(0.04))).toBe(true);
    expect(steps.change(to(0.05), 'light')).toBe(true);
  });

  it('starts another step for a drag right after an undo', () => {
    const { steps, erode, to } = history();
    steps.change(to(0.01), 'erode');
    steps.undo();
    expect(steps.change(to(0.02), 'erode')).toBe(true);
    steps.undo();
    expect(erode()).toBe(START.paperStyle.display.erode);
  });

  it('forgets what was undone once something else is changed', () => {
    const { steps, erode, to } = history();
    steps.change(to(0.01));
    steps.undo();
    steps.change(to(0.02));
    expect(steps.canRedo()).toBe(false);
    steps.redo();
    expect(erode()).toBe(0.02);
  });

  it('keeps the last sixty steps', () => {
    const { steps, erode, to } = history();
    for (let step = 1; step <= 65; step += 1) steps.change(to(step / 1000));
    let undone = 0;
    while (steps.canUndo()) {
      steps.undo();
      undone += 1;
    }
    expect([undone, erode()]).toEqual([60, 0.005]);
  });

  it('says when what can be undone changes, until it is not listened to', () => {
    const { steps, to } = history();
    const changed = vi.fn();
    const stop = steps.subscribe(changed);
    steps.change(to(0.01), 'erode');
    steps.change(to(0.02), 'erode');
    expect(changed).toHaveBeenCalledTimes(1);
    steps.undo();
    steps.redo();
    expect(changed).toHaveBeenCalledTimes(3);
    stop();
    steps.undo();
    expect(changed).toHaveBeenCalledTimes(3);
  });
});
