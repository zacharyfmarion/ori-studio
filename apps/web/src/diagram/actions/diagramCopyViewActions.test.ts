import { describe, expect, it, vi } from 'vitest';
import { englishT } from '../../i18n/english.testSupport';
import type { CopyViewGives, CopyViewSource } from '../capture/copyViewSources';
import type { StepLeftWhy } from '../capture/passedStepViews';
import {
  buildDiagramCopyViewRow,
  stepsLeftLines,
  type DiagramCopyViewState,
} from './diagramCopyViewActions';

/** The English defaults, their `{{names}}` filled in as i18next fills them. */
const t = ((_key: string, fallback: string, values?: Record<string, unknown>) =>
  fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(values?.[name]))) as never;

const source = (id: string, number: number, gives: CopyViewGives = { kind: 'view' }) =>
  ({ id, number, gives }) satisfies CopyViewSource;

function state(patch: Partial<DiagramCopyViewState> = {}): DiagramCopyViewState {
  return {
    target: 'folded-flat',
    sources: { previous: source('b', 2), listed: [source('a', 1), source('b', 2), source('d', 4)] },
    chosen: { kind: 'previous' },
    apply: { kind: 'ready' },
    readOnly: false,
    busy: false,
    applying: false,
    ...patch,
  };
}

function row(patch: Partial<DiagramCopyViewState> = {}) {
  const deps = { t, choose: vi.fn(), apply: vi.fn() };
  return { deps, row: buildDiagramCopyViewRow(state(patch), deps) };
}

describe('the Copy view from row', () => {
  it('offers Previous step first, then every step that gives its view, Previous step chosen', () => {
    const { row: built } = row();
    expect(built.entries).toEqual([
      { value: 'previous', label: 'Previous step (2)', stepId: 'b', disabled: false },
      { value: 'step:a', label: 'Step 1', stepId: 'a', disabled: false },
      { value: 'step:b', label: 'Step 2', stepId: 'b', disabled: false },
      { value: 'step:d', label: 'Step 4', stepId: 'd', disabled: false },
    ]);
    expect(built).toMatchObject({
      value: 'previous',
      placeholder: 'Choose a step',
      locked: false,
      reason: null,
      chosen: { stepId: 'b', from: 'previous' },
      apply: {
        label: 'Apply',
        hint: 'Give this step the view and layer spread of step 2',
        disabled: false,
        waiting: false,
      },
    });
  });

  it('says Apply gives a folded step the spread with the view, in 3D the light too, and a crease pattern its view', () => {
    expect(row({ target: 'folded-flat' }).row.apply.hint).toBe(
      'Give this step the view and layer spread of step 2'
    );
    expect(row({ target: 'folded-3d' }).row.apply.hint).toBe(
      'Give this step the view, layer spread and light of step 2'
    );
    expect(row({ target: 'crease-pattern' }).row.apply.hint).toBe(
      'Give this step the view of step 2'
    );
  });

  it('chooses an entry by its value, and names the step it copies from', () => {
    const { row: built, deps } = row();
    built.choose('step:d');
    built.choose('previous');
    expect(deps.choose.mock.calls).toEqual([
      [{ kind: 'step', stepId: 'd' }],
      [{ kind: 'previous' }],
    ]);
    expect(row({ chosen: { kind: 'step', stepId: 'd' } }).row).toMatchObject({
      value: 'step:d',
      chosen: { stepId: 'd', from: 'step' },
      apply: { hint: 'Give this step the view and layer spread of step 4' },
    });
  });

  it('applies once ready, and waits, keeping its say, while a capture or a read runs', () => {
    const ready = row();
    ready.row.apply.run();
    expect(ready.deps.apply).toHaveBeenCalledOnce();

    const capturing = row({ busy: true });
    expect(capturing.row.apply).toMatchObject({
      disabled: false,
      waiting: true,
      hint: 'Its picture is being captured',
    });
    capturing.row.apply.run();
    expect(capturing.deps.apply).not.toHaveBeenCalled();

    // Its own Apply running: no other choice until it lands, so what it finds is said for its own.
    const applying = row({ applying: true }).row;
    expect(applying.apply.waiting).toBe(true);
    expect(applying).toMatchObject({ choiceHeld: true, locked: false, value: 'previous' });
    expect(capturing.row.choiceHeld).toBe(false);
    const reading = row({ apply: { kind: 'reading' } });
    expect(reading.row.apply).toMatchObject({ waiting: true, disabled: false });
    expect(reading.row.reason).toBeNull();
  });

  it('holds Previous step, saying why, when the step before cannot give its view', () => {
    const shown3d = row({
      sources: {
        previous: source('b', 2, { kind: 'shown-as', mode: 'folded-3d' }),
        listed: [source('a', 1)],
      },
    }).row;
    expect(shown3d.entries[0]).toEqual({
      value: 'previous',
      label: 'Previous step (2)',
      stepId: 'b',
      disabled: true,
      description: 'Step 2 is in 3D',
    });
    expect(shown3d).toMatchObject({
      value: null,
      chosen: null,
      reason: 'Step 2 is in 3D',
      apply: { disabled: true, hint: 'Step 2 is in 3D' },
    });

    const first = row({ sources: { previous: null, listed: [source('a', 2)] } }).row;
    expect(first.entries[0]).toMatchObject({
      label: 'Previous step',
      stepId: null,
      disabled: true,
      description: 'This is the first step',
    });
    expect(first.reason).toBe('This is the first step');

    const reasons = (gives: CopyViewGives) =>
      row({ sources: { previous: source('b', 2, gives), listed: [source('a', 1)] } }).row.reason;
    expect(reasons({ kind: 'shown-as', mode: 'crease-pattern' })).toBe(
      'Step 2 is a crease pattern'
    );
    expect(reasons({ kind: 'shown-as', mode: 'folded-flat' })).toBe('Step 2 is flat');
    expect(reasons({ kind: 'no-view' })).toBe('Step 2 has no view to copy');
    // A picture alone: no Refresh would give it faces, so none is promised.
    expect(reasons({ kind: 'picture-only' })).toBe('Step 2 has no view to copy');
    expect(reasons({ kind: 'no-faces' })).toBe('Refresh step 2 to copy its view');
    expect(reasons({ kind: 'past-newer-card' })).toBe(
      'Step 2 is past a turn from a newer Ori Studio'
    );
  });

  it('holds Apply with what the press would find', () => {
    const held = (apply: DiagramCopyViewState['apply']) => {
      const { row: built, deps } = row({ apply });
      built.apply.run();
      expect(deps.apply).not.toHaveBeenCalled();
      expect(built.apply).toMatchObject({ disabled: true, waiting: false, hint: built.reason });
      return built.reason;
    };
    expect(held({ kind: 'same' })).toBe('Same view as step 2');
    expect(held({ kind: 'not-carried', why: 'too-little-kept' })).toBe(
      'Too little of the paper lines up with step 2'
    );
    expect(held({ kind: 'not-carried', why: 'paper-size' })).toBe('Step 2’s paper is another size');
    expect(held({ kind: 'not-carried', why: 'different-mode' })).toBe(
      'Step 2 is shown another way'
    );
    expect(held({ kind: 'unread', whose: 'source' })).toBe('Step 2’s view couldn’t be read');
    expect(held({ kind: 'unread', whose: 'target' })).toBe('This step’s view couldn’t be read');
    expect(held({ kind: 'refresh-target' })).toBe('Refresh this step to copy a view onto it');
  });

  it('locks the dropdown, empty, with the reason, when no step can be chosen', () => {
    const none = (target: DiagramCopyViewState['target'], gives?: CopyViewGives) =>
      row({
        target,
        sources: {
          previous: source('b', 2, gives ?? { kind: 'shown-as', mode: 'folded-3d' }),
          listed: [],
        },
      }).row;
    const flat = none('folded-flat');
    expect(flat).toMatchObject({
      entries: [],
      value: null,
      locked: true,
      reason: 'No other step is shown flat',
      chosen: null,
      apply: { disabled: true, hint: 'No other step is shown flat' },
    });
    expect(none('folded-3d').reason).toBe('No other step is shown in 3D');
    expect(none('crease-pattern').reason).toBe('No other step is shown as a crease pattern');
    // The step before shown this way, but unable to give its view: its own reason says what to do.
    expect(none('folded-flat', { kind: 'no-faces' }).reason).toBe(
      'Refresh step 2 to copy its view'
    );
    expect(none('folded-flat', { kind: 'picture-only' }).reason).toBe('Step 2 has no view to copy');
    expect(none('folded-flat', { kind: 'past-newer-card' }).reason).toBe(
      'Step 2 is past a turn from a newer Ori Studio'
    );
  });

  it('is held whole in Perspective, whatever the steps', () => {
    expect(row({ target: 'perspective' }).row).toMatchObject({
      entries: [],
      locked: true,
      reason: 'Not for Perspective 3D yet',
      apply: { disabled: true },
    });
  });

  it('takes no choice on a read-only diagram, and says why on Apply', () => {
    const { row: built, deps } = row({ readOnly: true });
    expect(built).toMatchObject({
      locked: true,
      choiceHeld: true,
      apply: {
        disabled: true,
        hint: 'This diagram was made with a newer Ori Studio and opens read-only',
      },
    });
    built.apply.run();
    expect(deps.apply).not.toHaveBeenCalled();
  });

  it('has no choice when the step chosen is no longer listed, and asks for one', () => {
    expect(row({ chosen: { kind: 'step', stepId: 'gone' } }).row).toMatchObject({
      value: null,
      chosen: null,
      reason: null,
      apply: { disabled: true, hint: 'Choose a step' },
    });
  });
});

describe('the steps a view left as they were', () => {
  const english = englishT();

  it('says why in a line for each reason, the steps named as a selection of them is', () => {
    expect(
      stepsLeftLines(
        english,
        'folded-flat',
        new Map([
          ['shown-another-way', [35, 36, 37, 42]],
          ['needs-refresh', [40]],
        ])
      )
    ).toEqual(['Steps 35–37, 42 aren’t shown flat', 'Step 40 needs a Refresh first']);
    expect(stepsLeftLines(english, 'folded-flat', new Map())).toEqual([]);
  });

  it('has its words for every reason, for one step and for several', () => {
    const said = (why: Parameters<typeof stepsLeftLines>[2]) =>
      (['folded-flat', 'folded-3d', 'crease-pattern'] as const).map(
        (mode) => stepsLeftLines(english, mode, why)[0]
      );
    expect(said(new Map([['shown-another-way', [7]]]))).toEqual([
      'Step 7 isn’t shown flat',
      'Step 7 isn’t shown in 3D',
      'Step 7 isn’t shown as a crease pattern',
    ]);
    expect(said(new Map([['shown-another-way', [7, 8]]]))).toEqual([
      'Steps 7–8 aren’t shown flat',
      'Steps 7–8 aren’t shown in 3D',
      'Steps 7–8 aren’t shown as a crease pattern',
    ]);
    const flat = (why: StepLeftWhy) =>
      [[7], [7, 8]].map(
        (numbers) => stepsLeftLines(english, 'folded-flat', new Map([[why, numbers]]))[0]
      );
    expect(flat('needs-refresh')).toEqual([
      'Step 7 needs a Refresh first',
      'Steps 7–8 need a Refresh first',
    ]);
    expect(flat('unread')).toEqual(['Step 7 couldn’t be read', 'Steps 7–8 couldn’t be read']);
    expect(flat('paper-size')).toEqual([
      'Step 7 has paper of another size',
      'Steps 7–8 have paper of another size',
    ]);
    expect(flat('too-little-kept')).toEqual([
      'Step 7 shares too little of the paper',
      'Steps 7–8 share too little of the paper',
    ]);
    expect(flat('past-newer-card')).toEqual([
      'Step 7 is past a turn from a newer Ori Studio',
      'Steps 7–8 are past a turn from a newer Ori Studio',
    ]);
  });
});
