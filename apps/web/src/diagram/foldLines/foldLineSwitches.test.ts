import { describe, expect, it } from 'vitest';
import type { DiagramDocument, DiagramStep } from '../document/diagramDocument';
import { foldStepStep } from '../document/diagramSteps.fixtures';
import { diagramOf, patternStep } from './foldLines.fixtures';
import { allFoldLines, setAllFoldLines, setFoldLines } from './foldLineSwitches';

/** The diagram's own switch, over four steps: `a` turned on, `b` turned off, `c` waiting and `d` never asked. */

const step = (id: string) => patternStep(id, 'blank');
const four = (foldLines?: DiagramDocument['foldLines']): DiagramDocument => ({
  ...diagramOf(['a', 'b', 'c', 'd'].map(step), { blank: [] }),
  ...(foldLines ? { foldLines } : {}),
});
const REMOVED = [[-0.5, 0, 0.5, 0]] as const;
const mixed = () => four({ steps: { a: { on: true, removed: REMOVED }, b: { on: false }, c: {} } });
const on = { on: true } as const;
const off = { on: false } as const;

describe('the diagram’s own switch', () => {
  it('turns every step on, and those to come, but one its author turned off', () => {
    const all = setAllFoldLines(mixed(), true);
    expect(all.foldLines).toEqual({
      on: true,
      // What they took away from it stays away.
      steps: { a: { on: true, removed: REMOVED }, b: off, c: on, d: on },
    });
    expect(setAllFoldLines(all, true)).toBe(all);
  });

  it('turns them all on where its author had turned every one off', () => {
    const none = setFoldLines(four(), ['a', 'b', 'c', 'd'], false);
    expect(setAllFoldLines(none, true).foldLines).toEqual({
      on: true,
      steps: { a: on, b: on, c: on, d: on },
    });
  });

  it('turns every step off, and those to come, and keeps what its author did to each', () => {
    const none = setAllFoldLines(mixed(), false);
    expect(none.foldLines).toEqual({
      on: false,
      steps: { a: { removed: REMOVED }, b: off, c: {} },
    });
    expect(setAllFoldLines(none, false)).toBe(none);
    expect(setAllFoldLines(none, true).foldLines).toEqual(setAllFoldLines(mixed(), true).foldLines);
  });

  it('says so in a diagram with no step that can have any', () => {
    const steps: DiagramStep[] = [foldStepStep('fold')];
    const document = diagramOf(steps, {});
    expect(setAllFoldLines(document, true).foldLines).toEqual({ on: true, steps: {} });
    expect(setAllFoldLines(document, false).foldLines).toEqual({ on: false, steps: {} });
  });
});

describe('what the diagram’s own switch shows', () => {
  const shown = allFoldLines;

  it('is what steps to come go by while there are none', () => {
    for (const none of [null, diagramOf([], {}), diagramOf([foldStepStep('fold')], {})]) {
      expect(shown(none, null).checked).toBe(false);
      expect(shown(none, false).checked).toBe(false);
      expect(shown(none, true).checked).toBe(true);
    }
    const own = setAllFoldLines(diagramOf([], {}), false);
    expect(shown(own, true)).toEqual({ checked: false, on: 0, of: 0 });
  });

  it('is on where every step is, but those their author turned off, and off where none is', () => {
    const every = setAllFoldLines(four(), true);
    expect(shown(every, false)).toEqual({ checked: true, on: 4, of: 4 });
    expect(shown(setFoldLines(every, ['b'], false), null)).toEqual({ checked: true, on: 3, of: 4 });
    expect(shown(setAllFoldLines(every, false), true)).toEqual({ checked: false, on: 0, of: 4 });
    expect(shown(four(), null)).toEqual({ checked: false, on: 0, of: 4 });
  });

  it('stands halfway where the steps differ, or they and the steps to come', () => {
    expect(shown(mixed(), true)).toEqual({ checked: 'mixed', on: 1, of: 4 });
    // An older diagram, the setting on: its steps have none, and new ones will.
    expect(shown(four(), true)).toEqual({ checked: 'mixed', on: 0, of: 4 });
    // Every step switched on by hand where new ones are left without.
    const each = setFoldLines(four(), ['a', 'b', 'c', 'd'], true);
    expect(shown(each, false)).toEqual({ checked: 'mixed', on: 4, of: 4 });
    expect(shown(each, null)).toEqual({ checked: true, on: 4, of: 4 });
  });
});
