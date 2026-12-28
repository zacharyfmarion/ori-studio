import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaperStyles } from '../../../lib/paperStyleList';
import { useSettingsStore } from '../../../store/settingsStore';
import { createPaperStyleHistory, paperStylesIn } from './paperStyleHistory';

const START = paperStylesIn(useSettingsStore.getInitialState());

/** A history over styles that are saved here, and a clock to move. */
function history() {
  const saved = { styles: START, times: 0, at: 0 };
  const listeners = new Set<() => void>();
  const steps = createPaperStyleHistory(
    {
      read: () => saved.styles,
      write: (styles) => {
        saved.styles = styles;
        saved.times += 1;
        listeners.forEach((listener) => listener());
      },
      subscribe: (onChange) => {
        listeners.add(onChange);
        return () => listeners.delete(onChange);
      },
    },
    () => saved.at
  );
  const erodeOf = (styles: PaperStyles) => styles.paperStyle.display.erode;
  const erode = () => erodeOf(steps.styles());
  const savedErode = () => erodeOf(saved.styles);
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
  return { steps, erode, savedErode, to, saved };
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
    const { steps, saved } = history();
    expect(steps.change((styles) => styles)).toBe(false);
    expect(steps.canUndo()).toBe(false);
    expect([saved.styles, saved.times]).toEqual([START, 0]);
  });

  it('makes one step of a drag: changes of one name, close together', () => {
    const { steps, erode, to, saved } = history();
    expect(steps.change(to(0.01), 'erode')).toBe(true);
    saved.at += 1000;
    expect(steps.change(to(0.02), 'erode')).toBe(false);
    // As long as each is close to the last, however long it goes on.
    saved.at += 1000;
    expect(steps.change(to(0.03), 'erode')).toBe(false);
    steps.undo();
    expect([erode(), steps.canUndo()]).toEqual([START.paperStyle.display.erode, false]);
    steps.redo();
    expect(erode()).toBe(0.03);
  });

  it('makes one step of a press, however long it rests, and another of the next', () => {
    const { steps, to, saved } = history();
    steps.press(true);
    expect(steps.change(to(0.01), 'erode')).toBe(true);
    saved.at += 60_000;
    expect(steps.change(to(0.02), 'erode')).toBe(false);
    steps.press(false);
    // At once, on the same control.
    steps.press(true);
    expect(steps.change(to(0.03), 'erode')).toBe(true);
    steps.press(false);
    // The keys go by the time between them.
    expect(steps.change(to(0.04), 'erode')).toBe(false);
    saved.at += 1200;
    expect(steps.change(to(0.05), 'erode')).toBe(true);
  });

  it('starts another step after a pause, for another control, and after a plain change', () => {
    const { steps, to, saved } = history();
    expect(steps.change(to(0.01), 'erode')).toBe(true);
    saved.at += 1200;
    expect(steps.change(to(0.02), 'erode')).toBe(true);
    expect(steps.change(to(0.03), 'light')).toBe(true);
    expect(steps.change(to(0.04))).toBe(true);
    expect(steps.change(to(0.05), 'light')).toBe(true);
  });

  it('starts another step for a drag right after an undo', () => {
    const { steps, erode, to } = history();
    steps.change(to(0.005));
    steps.change(to(0.01), 'erode');
    steps.undo();
    expect(steps.change(to(0.02), 'erode')).toBe(true);
    steps.undo();
    expect(erode()).toBe(0.005);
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

  it('says of every change, held, saved or made elsewhere, until it is not listened to', () => {
    const { steps, erode, to, saved } = history();
    const heard: number[] = [];
    const stop = steps.subscribe(() => heard.push(erode()));
    const since = () => [...new Set(heard.splice(0))];
    steps.change(to(0.01), 'erode');
    expect(since()).toEqual([0.01]);
    steps.change(to(0.02), 'erode');
    expect(since()).toEqual([0.02]);
    steps.undo();
    expect(since()).toEqual([START.paperStyle.display.erode]);
    steps.redo();
    expect(since()).toEqual([0.02]);
    stop();
    steps.undo();
    expect([since(), saved.styles]).toEqual([[], START]);
  });

  it('changes nothing but what a step does: what is saved elsewhere meanwhile stays', () => {
    const { steps, erode, to, saved } = history();
    const figure = () => steps.styles().creasePatternFoldedFigureStyle;
    /** An export that is done says which style it was in. */
    const exported = (style: PaperStyles['creasePatternFoldedFigureStyle']) => {
      saved.styles = { ...saved.styles, creasePatternFoldedFigureStyle: style };
    };
    steps.change(to(0.01), 'erode');
    steps.change(to(0.02), 'erode');
    exported('builtin:diagram');
    expect([erode(), figure()]).toEqual([0.02, 'builtin:diagram']);
    steps.change(to(0.03), 'erode');
    exported('builtin:default');
    steps.settle();
    expect([erode(), figure()]).toEqual([0.03, 'builtin:default']);
    steps.undo();
    expect([erode(), figure()]).toEqual([START.paperStyle.display.erode, 'builtin:default']);
    exported('builtin:diagram');
    steps.redo();
    expect([erode(), figure()]).toEqual([0.03, 'builtin:diagram']);

    // One that does change it takes it back as well.
    steps.change((styles) => ({ ...styles, creasePatternFoldedFigureStyle: 'user:Kraft' }));
    steps.undo();
    expect([erode(), figure()]).toEqual([0.03, 'builtin:diagram']);
    steps.redo();
    expect(figure()).toBe('user:Kraft');
  });
});

describe('a drag, held until it rests', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is seen here at every move, and saved as it starts and once it rests', () => {
    const { steps, erode, savedErode, to, saved } = history();
    for (const value of [0.01, 0.02, 0.03, 0.04]) {
      steps.change(to(value), 'erode');
      vi.advanceTimersByTime(200);
      expect(erode()).toBe(value);
    }
    expect([savedErode(), saved.times]).toEqual([0.01, 1]);
    vi.advanceTimersByTime(50);
    expect([erode(), savedErode(), saved.times]).toEqual([0.04, 0.04, 2]);
    vi.advanceTimersByTime(5000);
    expect(saved.times).toBe(2);
  });

  it('is saved at once as the press that drags it ends, and before another one starts', () => {
    const { steps, savedErode, to } = history();
    steps.press(true);
    steps.change(to(0.01), 'erode');
    steps.change(to(0.02), 'erode');
    steps.press(false);
    expect(savedErode()).toBe(0.02);
    // By the keys, and then a press on something else.
    steps.change(to(0.03), 'erode');
    expect(savedErode()).toBe(0.02);
    steps.press(true);
    expect(savedErode()).toBe(0.03);
  });

  it('is saved when it is asked for, and only what is held is', () => {
    const { steps, savedErode, to, saved } = history();
    steps.change(to(0.01), 'erode');
    steps.change(to(0.02), 'erode');
    steps.settle();
    expect([savedErode(), saved.times]).toEqual([0.02, 2]);
    steps.settle();
    vi.advanceTimersByTime(1000);
    expect(saved.times).toBe(2);
  });

  it('goes back and forward again as one step, with what was held of it', () => {
    const { steps, savedErode, to } = history();
    steps.change(to(0.01), 'erode');
    steps.change(to(0.02), 'erode');
    steps.undo();
    expect(savedErode()).toBe(START.paperStyle.display.erode);
    // What was held does not come back by itself.
    vi.advanceTimersByTime(1000);
    expect(savedErode()).toBe(START.paperStyle.display.erode);
    steps.redo();
    expect(savedErode()).toBe(0.02);
  });

  it('is part of whatever is changed next, and is not lost', () => {
    const { steps, savedErode, to, saved } = history();
    steps.change(to(0.01), 'erode');
    steps.change(to(0.02), 'erode');
    const before: PaperStyles[] = [];
    steps.change((styles) => {
      before.push(styles);
      return { ...styles };
    });
    expect(before.map((styles) => styles.paperStyle.display.erode)).toEqual([0.02]);
    expect([savedErode(), saved.times]).toEqual([0.02, 2]);
    steps.undo();
    expect(savedErode()).toBe(0.02);
  });
});
