import { describe, expect, it, vi } from 'vitest';
import { chosenValue, MIXED, sharedNumber, sharedValue, switchedValue } from './sharedValue';

describe('sharedValue', () => {
  it('is the value every one has, one alone sharing its own, and MIXED where any differs', () => {
    const read = ({ kind }: { kind: string }) => kind;
    expect(sharedValue([{ kind: 'valley' }], read)).toBe('valley');
    expect(sharedValue([{ kind: 'valley' }, { kind: 'valley' }], read)).toBe('valley');
    expect(sharedValue([{ kind: 'valley' }, { kind: 'valley' }, { kind: 'hidden' }], read)).toBe(
      MIXED
    );
  });

  it('tells having none alike from not being alike', () => {
    const own = (value: string | null) => value;
    expect(sharedValue([null, null], own)).toBeNull();
    expect(sharedValue([null, '#e03131'], own)).toBe(MIXED);
    expect(sharedValue([false, false], (value) => value)).toBe(false);
  });
});

describe('what a control shows of it', () => {
  it('is no choice for a segmented row or a select, and halfway for a switch', () => {
    expect([chosenValue('arc'), chosenValue(MIXED)]).toEqual(['arc', null]);
    expect([switchedValue(true), switchedValue(false), switchedValue(MIXED)]).toEqual([
      true,
      false,
      'mixed',
    ]);
  });
});

describe('sharedNumber', () => {
  interface Line {
    deep: number;
    most: number;
  }
  /** What each of `lines` is made by the row, by a commit or a step. */
  function rowOf(lines: readonly Line[]) {
    const onChange = vi.fn();
    const row = sharedNumber(
      lines,
      ({ deep }) => deep,
      (deepOf) => onChange(lines.map(deepOf)),
      (deep, { most }) => Math.min(most, deep)
    );
    return { row, onChange };
  }
  const up = (value: number) => value + 1;
  const down = (value: number) => Math.max(0, value - 1);

  it('is one thing’s own number, with nothing said of several', () => {
    const { row, onChange } = rowOf([{ deep: 2, most: 3 }]);
    expect(row.value).toBe(2);
    expect(row).not.toHaveProperty('several');
    row.onCommit(3);
    expect(onChange).toHaveBeenLastCalledWith([3]);
  });

  it('is the number several share, and none where they differ', () => {
    expect(rowOf([1, 1].map((deep) => ({ deep, most: 9 }))).row.value).toBe(1);
    expect(rowOf([1, 2].map((deep) => ({ deep, most: 9 }))).row.value).toBeNull();
  });

  it('sets one typed on every one, each held to bounds of its own', () => {
    const { row, onChange } = rowOf([
      { deep: 0, most: 4 },
      { deep: 1, most: 1 },
    ]);
    row.onCommit(3);
    expect(onChange).toHaveBeenCalledExactlyOnceWith([3, 1]);
  });

  it('steps each from its own, and says when a step would move none of them', () => {
    const { row, onChange } = rowOf([
      { deep: 0, most: 1 },
      { deep: 3, most: 3 },
    ]);
    expect([row.several!.canStep(up), row.several!.canStep(down)]).toEqual([true, true]);
    row.several!.onStep(up);
    expect(onChange).toHaveBeenLastCalledWith([1, 3]);
    row.several!.onStep(down);
    expect(onChange).toHaveBeenLastCalledWith([0, 2]);
    const deepest = rowOf([
      { deep: 1, most: 1 },
      { deep: 3, most: 3 },
    ]).row.several!;
    expect([deepest.canStep(up), deepest.canStep(down)]).toEqual([false, true]);
  });
});
