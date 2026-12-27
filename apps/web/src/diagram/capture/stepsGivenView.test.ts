import { describe, expect, it } from 'vitest';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import { DEFAULT_SIMULATED_VIEW, type DiagramCpRender } from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';
import type { PassedStepView } from './passedStepViews';
import {
  countOf,
  stepGivenView,
  stepsGivenViewAhead,
  stepsLeft,
  type StepGivenView,
} from './stepsGivenView';

const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };
const PATTERN: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };
const SPATIAL: DiagramCpRender = {
  mode: 'folded-3d',
  camera: DEFAULT_FOLDED_3D_CAMERA,
  side: 'front',
};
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

  it('is left for Pose when only that has its model, but not when it shows the view already', () => {
    const simulated = (shape?: object) =>
      cpStep('simulated', {
        mode: 'simulated',
        foldPercent: 50,
        view: DEFAULT_SIMULATED_VIEW,
        ...(shape ? { shape } : {}),
      } as DiagramCpRender);
    const kept = simulated({ sheet: 'sk1:sheet', state: 'ss1:AAAAAA==', settled: true });
    expect(stepGivenView(kept, view(false), 'current')).toBe('given');
    expect(stepGivenView(kept, view(false), 'stale')).toBe('needs-pose');
    expect(stepGivenView(simulated(), view(false), 'current')).toBe('needs-pose');
    // Its picture is right as it is: nothing would be drawn.
    expect(stepGivenView(simulated(), view(true), 'current')).toBe('same');
    expect(stepGivenView(simulated(), view(true), 'stale')).toBe('needs-pose');
    expect(stepGivenView(simulated(), view(true), 'missing')).toBe('unread');
  });

  it('is left for what no Refresh would change, whatever its link', () => {
    for (const why of ['shown-another-way', 'past-newer-card'] as const)
      for (const link of ['current', 'stale', 'missing'] as const)
        expect(stepGivenView(flat, { kind: 'left', why }, link)).toBe(why);
    expect(stepGivenView(flat, { kind: 'left', why: 'paper-size' }, 'current')).toBe('paper-size');
  });
});

describe('what several steps come to ahead of a press', () => {
  it('is each step’s view as it was passed along, its link standing as it does', () => {
    const steps = ['a', 'b', 'c', 'source'].map((id) => cpStep(id, FLAT));
    const views = new Map([
      ['a', view(false)],
      ['b', view(false)],
      ['c', view(true)],
    ]);
    const links = new Map([['b', 'stale'] as const]);
    // The one the view is taken from is given none.
    expect(stepsGivenViewAhead(steps, { status: 'passed', views }, links, null)).toEqual(
      new Map([
        ['a', 'given'],
        ['b', 'needs-refresh'],
        ['c', 'same'],
      ])
    );
  });

  it('is what the last press found of one only a press can tell, while its link holds nothing', () => {
    const steps = ['a', 'b', 'c', 'd', 'e'].map((id) => cpStep(id, SPATIAL));
    const onPress = { kind: 'on-press' } as const;
    const views = new Map([
      ['a', onPress],
      ['b', onPress],
      ['c', onPress],
      ['d', onPress],
      ['e', view(false)],
    ]);
    const found: ReadonlyMap<string, StepGivenView> = new Map([
      ['a', 'given'],
      ['b', 'too-little-kept'],
      ['c', 'given'],
      // Told without a press: what one found says nothing more.
      ['e', 'unread'],
    ]);
    const links = new Map([['c', 'stale'] as const]);
    expect(stepsGivenViewAhead(steps, { status: 'passed', views }, links, found)).toEqual(
      new Map([
        ['a', 'same'],
        ['b', 'too-little-kept'],
        ['c', 'needs-refresh'],
        // Stopped before it: still to be given.
        ['d', 'given'],
        ['e', 'given'],
      ])
    );
    expect(stepsGivenViewAhead(steps, { status: 'passed', views }, links, 'unread')).toBe('unread');
  });

  it('is not told while it is worked out, nor for a view that cannot be read', () => {
    expect(stepsGivenViewAhead([flat], null, new Map(), null)).toBeNull();
    for (const status of ['unread', 'needs-pose'] as const) {
      expect(stepsGivenViewAhead([flat], { status }, new Map(), null)).toBe(status);
      // Found by a press of a source only one can read.
      const views = new Map([['flat', { kind: 'on-press' } as const]]);
      const passed = { status: 'passed', views } as const;
      expect(stepsGivenViewAhead([flat], passed, new Map(), status)).toBe(status);
    }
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
