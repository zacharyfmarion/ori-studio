import { describe, expect, it } from 'vitest';
import type { DiagramCpRender } from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';
import type { PassedStepView } from './passedStepViews';
import { countOf, stepGivenView, stepsLeft, type StepGivenView } from './stepsGivenView';

const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };
const PATTERN: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };
const flat = cpStep('flat', FLAT);
const pattern = cpStep('pattern', PATTERN);

const view = (same: boolean): PassedStepView => ({
  kind: 'view',
  render: { ...FLAT, rotationDeg: 90 },
  light: undefined,
  same,
});

describe('what a step given a view comes to', () => {
  it('takes it, shows it already, or may take it, told only by a press', () => {
    expect(stepGivenView(flat, view(false), 'current')).toBe('given');
    expect(stepGivenView(flat, view(true), 'current')).toBe('same');
    expect(stepGivenView(flat, { kind: 'on-press' }, 'current')).toBe('given');
    // A link that cannot be told yet is the press's to find out.
    expect(stepGivenView(flat, view(false), 'unknown')).toBe('given');
    expect(stepGivenView(flat, view(false), null)).toBe('given');
  });

  it('is left for its link first: a pattern that is gone, or one that changed', () => {
    for (const passed of [view(false), view(true), { kind: 'on-press' } as const]) {
      expect(stepGivenView(flat, passed, 'missing')).toBe('unread');
      expect(stepGivenView(flat, passed, 'stale')).toBe('needs-refresh');
    }
    expect(stepGivenView(flat, { kind: 'left', why: 'too-little-kept' }, 'stale')).toBe(
      'needs-refresh'
    );
    // A crease pattern behind its own is captured from it as it is now.
    expect(stepGivenView(pattern, view(false), 'stale')).toBe('given');
  });

  it('is left for what no Refresh would change, whatever its link', () => {
    for (const why of ['shown-another-way', 'past-newer-card'] as const)
      for (const link of ['current', 'stale', 'missing'] as const)
        expect(stepGivenView(flat, { kind: 'left', why }, link)).toBe(why);
    expect(stepGivenView(flat, { kind: 'left', why: 'paper-size' }, 'current')).toBe('paper-size');
  });
});

describe('what several steps came to', () => {
  const came = new Map<string, StepGivenView>([
    ['a', 'given'],
    ['b', 'shown-another-way'],
    ['c', 'needs-refresh'],
    ['d', 'same'],
    ['e', 'shown-another-way'],
    ['deleted since', 'unread'],
  ]);

  it('gathers the steps left by why, by their numbers', () => {
    const numbers = new Map(['a', 'b', 'c', 'd', 'e'].map((id, index) => [id, index + 1]));
    expect([...stepsLeft(came, numbers)]).toEqual([
      ['shown-another-way', [2, 5]],
      ['needs-refresh', [3]],
    ]);
  });

  it('counts what they came to', () => {
    expect(countOf(came, 'given')).toBe(1);
    expect(countOf(came, 'shown-another-way')).toBe(2);
    expect(countOf(came, 'paper-size')).toBe(0);
  });
});
