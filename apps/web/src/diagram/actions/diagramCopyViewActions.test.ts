import { describe, expect, it, vi } from 'vitest';
import { englishT } from '../../i18n/english.testSupport';
import type { CopyViewGives, CopyViewSource, CopyViewSources } from '../capture/copyViewSources';
import type { StepLeftWhy } from '../capture/passedStepViews';
import type { StepGivenView } from '../capture/stepsGivenView';
import {
  buildDiagramBatchCopyViewRow,
  buildDiagramCopyViewRow,
  stepsLeftLines,
  type DiagramBatchCopyViewState,
  type DiagramCopyViewRow,
  type DiagramCopyViewState,
} from './diagramCopyViewActions';

/** The English defaults, their `{{names}}` filled in as i18next fills them. */
const t = ((_key: string, fallback: string, values?: Record<string, unknown>) =>
  fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(values?.[name]))) as never;

const source = (id: string, number: number, gives: CopyViewGives = { kind: 'view' }) =>
  ({ id, number, gives }) satisfies CopyViewSource;

const NEEDS_POSE = { kind: 'needs-pose' } as const;

/** The step before, and the steps listed; with none, the one there is to open in Pose first. */
const sources = (
  previous: CopyViewSource | null,
  ...listed: readonly CopyViewSource[]
): CopyViewSources => ({ previous, listed, toPose: null });
const noneListed = (
  previous: CopyViewSource | null,
  toPose: CopyViewSource | null = null
): CopyViewSources => ({ previous, listed: [], toPose });

function state(patch: Partial<DiagramCopyViewState> = {}): DiagramCopyViewState {
  return {
    target: 'folded-flat',
    sources: sources(source('b', 2), source('a', 1), source('b', 2), source('d', 4)),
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
    // Lit, with no layers to spread.
    expect(row({ target: 'simulated' }).row.apply.hint).toBe(
      'Give this step the view and light of step 2'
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
      sources: sources(source('b', 2, { kind: 'shown-as', mode: 'folded-3d' }), source('a', 1)),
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

    const first = row({ sources: sources(null, source('a', 2)) }).row;
    expect(first.entries[0]).toMatchObject({
      label: 'Previous step',
      stepId: null,
      disabled: true,
      description: 'This is the first step',
    });
    expect(first.reason).toBe('This is the first step');

    const reasons = (gives: CopyViewGives) =>
      row({ sources: sources(source('b', 2, gives), source('a', 1)) }).row.reason;
    expect(reasons({ kind: 'shown-as', mode: 'crease-pattern' })).toBe(
      'Step 2 is a crease pattern'
    );
    expect(reasons({ kind: 'shown-as', mode: 'folded-flat' })).toBe('Step 2 is flat');
    expect(reasons({ kind: 'shown-as', mode: 'simulated' })).toBe('Step 2 is Simulated');
    expect(reasons({ kind: 'no-view' })).toBe('Step 2 has no view to copy');
    // A picture alone: no Refresh would give it faces, so none is promised.
    expect(reasons({ kind: 'picture-only' })).toBe('Step 2 has no view to copy');
    expect(reasons({ kind: 'no-faces' })).toBe('Refresh step 2 to copy its view');
    expect(reasons(NEEDS_POSE)).toBe('Open step 2 in Pose to copy its view');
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
    expect(held({ kind: 'pose-source' })).toBe('Open step 2 in Pose to copy its view');
    expect(held({ kind: 'refresh-target' })).toBe('Refresh this step to copy a view onto it');
    // Simulated: named as what puts it right is, out of Pose and in it.
    expect(held({ kind: 'pose-target' })).toBe('Open this step in Pose to copy a view onto it');
    expect(held({ kind: 'fold-again' })).toBe('Fold this step again to copy a view onto it');
  });

  it('locks the dropdown, empty, with the reason, when no step can be chosen', () => {
    const none = (
      target: DiagramCopyViewState['target'],
      gives: CopyViewGives = { kind: 'shown-as', mode: 'folded-3d' },
      toPose: CopyViewSource | null = null
    ) => row({ target, sources: noneListed(source('b', 2, gives), toPose) }).row;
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
    expect(none('simulated').reason).toBe('No other step is Simulated');
    // The step before shown this way, but unable to give its view: its own reason says what to do.
    expect(none('folded-flat', { kind: 'no-faces' }).reason).toBe(
      'Refresh step 2 to copy its view'
    );
    expect(none('folded-flat', { kind: 'picture-only' }).reason).toBe('Step 2 has no view to copy');
    expect(none('folded-flat', { kind: 'past-newer-card' }).reason).toBe(
      'Step 2 is past a turn from a newer Ori Studio'
    );
  });

  it('names the step to open in Pose first, the one before or one further off, when no other can give its view', () => {
    const none = (previous: CopyViewSource | null, toPose: CopyViewSource) =>
      row({ target: 'simulated', sources: noneListed(previous, toPose) }).row;
    const before = none(source('b', 2, NEEDS_POSE), source('b', 2, NEEDS_POSE));
    expect(before).toMatchObject({
      entries: [],
      locked: true,
      reason: 'Open step 2 in Pose to copy its view',
      apply: { disabled: true, hint: 'Open step 2 in Pose to copy its view' },
    });
    const further = source('d', 4, NEEDS_POSE);
    const pattern = source('b', 2, { kind: 'shown-as', mode: 'crease-pattern' });
    for (const previous of [pattern, null])
      expect(none(previous, further).reason).toBe('Open step 4 in Pose to copy its view');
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

describe('the Copy view from row for several steps', () => {
  const english = englishT();
  const NUMBERS = new Map(['a', 'b', 'c', 'd', 'e', 'f'].map((id, at) => [id, at + 1]));
  /** What the steps after `b`, whose view is given, come to. */
  const comesTo = (...given: StepGivenView[]) =>
    new Map(given.map((each, at) => [['c', 'd', 'e', 'f'][at]!, each]));

  /** `b` to `f` selected, `b` chosen. */
  function batch(patch: Partial<DiagramBatchCopyViewState> = {}) {
    const deps = { t: english, choose: vi.fn(), apply: vi.fn(), stop: vi.fn() };
    const built = buildDiagramBatchCopyViewRow(
      {
        alone: null,
        sources: sources(source('a', 1), source('a', 1), source('b', 2), source('c', 3)),
        chosen: { kind: 'step', stepId: 'b' },
        mode: 'folded-flat',
        came: comesTo('given', 'given', 'given', 'given'),
        numbers: NUMBERS,
        needRefresh: 0,
        run: null,
        readOnly: false,
        busy: false,
        ...patch,
      },
      deps
    );
    return { deps, row: built };
  }

  it('has the one-step row’s list, and an Apply that says how many steps it gives the view', () => {
    const { row: built, deps } = batch();
    expect(built.entries).toEqual([
      { value: 'previous', label: 'Previous step (1)', stepId: 'a', disabled: false },
      { value: 'step:a', label: 'Step 1', stepId: 'a', disabled: false },
      { value: 'step:b', label: 'Step 2', stepId: 'b', disabled: false },
      { value: 'step:c', label: 'Step 3', stepId: 'c', disabled: false },
    ]);
    expect(built).toMatchObject({
      value: 'step:b',
      locked: false,
      choiceHeld: false,
      reason: null,
      chosen: { stepId: 'b', from: 'step' },
      apply: {
        label: 'Apply',
        otherLabel: 'Stop',
        hint: 'Give 4 steps the view and layer spread of step 2',
        disabled: false,
        waiting: false,
      },
    });
    built.choose('previous');
    expect(deps.choose).toHaveBeenCalledWith({ kind: 'previous' });
    built.apply.run();
    expect(deps.apply).toHaveBeenCalledOnce();

    const hint = (mode: DiagramBatchCopyViewState['mode'], ...given: StepGivenView[]) =>
      batch({ mode, came: comesTo(...given) }).row.apply.hint;
    expect(hint('folded-3d', 'given', 'given')).toBe(
      'Give 2 steps the view, layer spread and light of step 2'
    );
    expect(hint('crease-pattern', 'given', 'same')).toBe('Give 1 step the view of step 2');
    expect(hint('simulated', 'given', 'same')).toBe('Give 1 step the view and light of step 2');
    expect(hint('simulated', 'given', 'given')).toBe('Give 2 steps the view and light of step 2');
  });

  it('counts the steps that cannot take it, never holding Apply for the others', () => {
    const { row: built } = batch({
      came: comesTo('given', 'shown-another-way', 'given', 'shown-another-way'),
    });
    expect(built).toMatchObject({
      reason: '2 steps aren’t shown flat',
      reasonInFull: 'Steps 4, 6 aren’t shown flat',
      apply: { hint: 'Give 2 steps the view and layer spread of step 2', disabled: false },
    });
    // For more than one reason, only how many: which and why is the tooltip's.
    expect(
      batch({ came: comesTo('given', 'needs-refresh', 'too-little-kept', 'too-little-kept') }).row
    ).toMatchObject({
      reason: '3 steps can’t take it',
      reasonInFull: 'Step 4 needs a Refresh first\nSteps 5–6 share too little of the paper',
      apply: { disabled: false },
    });
  });

  it('holds Apply when it would change nothing, and says why', () => {
    const held = (patch: Partial<DiagramBatchCopyViewState>) => {
      const { row: built, deps } = batch(patch);
      expect(built.apply).toMatchObject({ label: 'Apply', disabled: true, waiting: false });
      built.apply.run();
      expect(deps.apply).not.toHaveBeenCalled();
      return [built.reason, built.apply.hint];
    };
    expect(held({ came: comesTo('same', 'same', 'same', 'same') })).toEqual([
      'Same view as step 2',
      'Same view as step 2',
    ]);
    expect(held({ came: comesTo('same', 'needs-refresh', 'same', 'needs-refresh') })).toEqual([
      '2 steps need a Refresh first',
      'Same view as step 2\nSteps 4, 6 need a Refresh first',
    ]);
    expect(held({ came: comesTo('unread', 'unread', 'unread', 'unread') })).toEqual([
      '4 steps couldn’t be read',
      'Steps 3–6 couldn’t be read',
    ]);
    expect(held({ came: 'unread' })).toEqual([
      'Step 2’s view couldn’t be read',
      'Step 2’s view couldn’t be read',
    ]);
    expect(held({ came: 'needs-pose', mode: 'simulated' })).toEqual([
      'Open step 2 in Pose to copy its view',
      'Open step 2 in Pose to copy its view',
    ]);
  });

  it('is Stop while it captures, says how far that is, and takes no other choice', () => {
    const { row: built, deps } = batch({
      run: { kind: 'view', total: 17, done: 7 },
      came: null,
      busy: true,
    });
    expect(built).toMatchObject({
      reason: '7 of 17',
      value: 'step:b',
      locked: false,
      choiceHeld: true,
      apply: {
        label: 'Stop',
        otherLabel: 'Apply',
        stops: true,
        hint: 'Stop applying the view',
        disabled: false,
        waiting: false,
      },
    });
    expect(built.reasonInFull).toBeUndefined();
    built.apply.run();
    expect(deps.stop).toHaveBeenCalledOnce();
    expect(deps.apply).not.toHaveBeenCalled();

    // Pressed on another selection, whatever this one could be given.
    expect(
      batch({ run: { kind: 'view', total: 3, done: 0 }, sources: noneListed(null) }).row
    ).toMatchObject({ reason: '0 of 3', locked: true, apply: { label: 'Stop', disabled: false } });
  });

  it('waits, its line as it was, until there is something to stop', () => {
    const { row: built, deps } = batch({
      run: { kind: 'view', total: 0, done: 0 },
      came: comesTo('given', 'needs-refresh', 'given', 'given'),
    });
    expect(built).toMatchObject({
      reason: '1 step needs a Refresh first',
      choiceHeld: true,
      apply: { label: 'Apply', disabled: false, waiting: true },
    });
    built.apply.run();
    expect(deps.apply).not.toHaveBeenCalled();
  });

  it('is held while a Refresh goes, its list still open to a choice', () => {
    expect(batch({ run: { kind: 'refresh', total: 9, done: 2 } }).row).toMatchObject({
      reason: null,
      choiceHeld: false,
      apply: {
        label: 'Apply',
        disabled: true,
        hint: 'Steps are being refreshed. Wait for that to finish, or stop it.',
      },
    });
  });

  it('says nothing it does not know yet: which step it starts on, or what the steps come to', () => {
    expect(batch({ chosen: null, mode: null, came: null }).row).toMatchObject({
      value: null,
      placeholder: '',
      reason: null,
      locked: false,
      apply: { hint: '', disabled: false, waiting: true },
    });
    expect(batch({ came: null }).row).toMatchObject({
      value: 'step:b',
      reason: null,
      apply: { hint: '', disabled: false, waiting: true },
    });
    expect(batch({ busy: true }).row.apply).toMatchObject({
      hint: 'A picture is being captured',
      disabled: false,
      waiting: true,
    });
  });

  it('says why Previous step cannot be chosen', () => {
    const chosen = { kind: 'previous' } as const;
    const listed = source('b', 2);
    const previous = (gives: CopyViewGives) =>
      batch({
        chosen,
        mode: null,
        came: null,
        sources: sources(source('a', 1, gives), listed),
      }).row;
    expect(previous({ kind: 'no-faces' })).toMatchObject({
      value: null,
      placeholder: 'Choose a step',
      reason: 'Refresh step 1 to copy its view',
      apply: { disabled: true, hint: 'Refresh step 1 to copy its view' },
    });
    const first = batch({
      chosen,
      mode: null,
      came: null,
      sources: sources(null, listed),
    }).row;
    expect(first.entries[0]).toMatchObject({ description: 'No step comes before these' });
    expect(first.reason).toBe('No step comes before these');
    // A step chosen that is there no more is no choice.
    expect(
      batch({ chosen: { kind: 'step', stepId: 'gone' }, mode: null, came: null }).row
    ).toMatchObject({
      value: null,
      reason: null,
      apply: { disabled: true, hint: 'Choose a step' },
    });
  });

  it('says what is in the way when no step can be chosen', () => {
    const none = (
      previous: CopyViewSource | null,
      needRefresh = 0,
      toPose: CopyViewSource | null = null
    ) =>
      batch({
        chosen: { kind: 'previous' },
        mode: null,
        came: null,
        sources: noneListed(previous, toPose),
        needRefresh,
      }).row;
    const otherwise = none(source('a', 1, { kind: 'shown-as', mode: 'folded-3d' }));
    expect(otherwise).toMatchObject({
      entries: [],
      locked: true,
      reason: 'No other step is shown the same way',
      apply: { disabled: true, hint: 'No other step is shown the same way' },
    });
    expect(none(null).reason).toBe('No other step is shown the same way');
    expect(none(source('a', 1, { kind: 'no-faces' })).reason).toBe(
      'Refresh step 1 to copy its view'
    );
    // The selected steps' own pictures are what is in the way: what the pane's Refresh is for.
    expect(none(source('a', 1, { kind: 'no-faces' }), 3).reason).toBe(
      '3 steps need a Refresh first'
    );
    // Simulated steps that keep no model: the one to open in Pose, among them or not.
    expect(none(null, 0, source('c', 3, NEEDS_POSE)).reason).toBe(
      'Open step 3 in Pose to copy its view'
    );
  });

  it('takes no choice on a read-only diagram, and says why on Apply', () => {
    expect(batch({ readOnly: true }).row).toMatchObject({
      locked: true,
      apply: {
        disabled: true,
        waiting: false,
        hint: 'This diagram was made with a newer Ori Studio and opens read-only',
      },
    });
  });
});

describe('the Copy view from row for one step selected, out of Pose', () => {
  /** What `patch` makes of the step's row, step 2 before it chosen. */
  function alone(patch: Partial<DiagramBatchCopyViewState> = {}) {
    const deps = { t, choose: vi.fn(), apply: vi.fn(), stop: vi.fn() };
    const built = buildDiagramBatchCopyViewRow(
      {
        alone: 'folded-flat',
        sources: state().sources,
        chosen: { kind: 'previous' },
        mode: 'folded-flat',
        came: new Map([['c', 'given']]),
        numbers: new Map(),
        needRefresh: 0,
        run: null,
        readOnly: false,
        busy: false,
        ...patch,
      },
      deps
    );
    return { deps, row: built };
  }
  /** What a row shows, its presses aside. */
  const shown = ({ choose: _choose, apply, ...rest }: DiagramCopyViewRow) => {
    const { run: _run, otherLabel: _other, ...says } = apply;
    return { ...rest, apply: says };
  };

  it('is Pose’s row, word for word, whatever Apply comes to', () => {
    const left = (why: StepLeftWhy): Partial<DiagramBatchCopyViewState> => ({
      came: new Map([['c', why]]),
    });
    const same: [Partial<DiagramBatchCopyViewState>, Partial<DiagramCopyViewState>][] = [
      [{}, {}],
      [{ alone: 'folded-3d' }, { target: 'folded-3d' }],
      [{ alone: 'crease-pattern' }, { target: 'crease-pattern' }],
      [{ alone: 'simulated' }, { target: 'simulated' }],
      [{ chosen: { kind: 'step', stepId: 'd' } }, { chosen: { kind: 'step', stepId: 'd' } }],
      [{ came: null }, { apply: { kind: 'reading' } }],
      [{ came: 'unread' }, { apply: { kind: 'unread', whose: 'source' } }],
      [{ came: 'needs-pose' }, { apply: { kind: 'pose-source' } }],
      [{ came: new Map([['c', 'same']]) }, { apply: { kind: 'same' } }],
      [left('needs-refresh'), { apply: { kind: 'refresh-target' } }],
      [left('needs-pose'), { apply: { kind: 'pose-target' } }],
      [left('too-little-kept'), { apply: { kind: 'not-carried', why: 'too-little-kept' } }],
      [left('paper-size'), { apply: { kind: 'not-carried', why: 'paper-size' } }],
      [left('shown-another-way'), { apply: { kind: 'not-carried', why: 'different-mode' } }],
      [left('unread'), { apply: { kind: 'unread', whose: 'target' } }],
      [{ busy: true }, { busy: true }],
      [{ readOnly: true }, { readOnly: true }],
      ...[
        sources(null, source('d', 4)),
        noneListed(null),
        noneListed(source('b', 2, { kind: 'no-faces' })),
        noneListed(null, source('d', 4, NEEDS_POSE)),
      ].map((from): [object, object] => [
        { sources: from, mode: null, came: null },
        { sources: from },
      ]),
    ];
    for (const [patch, inPose] of same)
      expect(shown(alone(patch).row), JSON.stringify(patch)).toEqual(shown(row(inPose).row));
    // Named so none of the above can pass by both saying nothing.
    expect(alone().row.apply.hint).toBe('Give this step the view and layer spread of step 2');
    expect(alone(left('needs-refresh')).row.reason).toBe(
      'Refresh this step to copy a view onto it'
    );
  });

  it('applies on a press, and takes a choice', () => {
    const { row: built, deps } = alone();
    built.apply.run();
    expect(deps.apply).toHaveBeenCalledOnce();
    built.choose('step:a');
    expect(deps.choose).toHaveBeenCalledWith({ kind: 'step', stepId: 'a' });
  });

  it('is Stop while its picture is captured again, with nothing to count', () => {
    const { row: built, deps } = alone({ run: { kind: 'view', total: 1, done: 0 }, busy: true });
    expect(built).toMatchObject({
      reason: null,
      choiceHeld: true,
      apply: { label: 'Stop', otherLabel: 'Apply', disabled: false, waiting: false },
    });
    built.apply.run();
    expect(deps.stop).toHaveBeenCalledOnce();
    expect(deps.apply).not.toHaveBeenCalled();
    // Selected while several others are given a view: how far that is.
    expect(alone({ run: { kind: 'view', total: 17, done: 7 } }).row).toMatchObject({
      reason: '7 of 17',
      apply: { label: 'Stop' },
    });
  });

  it('is held while steps are refreshed', () => {
    const { row: built, deps } = alone({ run: { kind: 'refresh', total: 9, done: 2 } });
    expect(built.apply).toMatchObject({
      label: 'Apply',
      disabled: true,
      waiting: false,
      hint: 'Steps are being refreshed. Wait for that to finish, or stop it.',
    });
    built.apply.run();
    expect(deps.apply).not.toHaveBeenCalled();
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
      (['folded-flat', 'folded-3d', 'crease-pattern', 'simulated'] as const).map(
        (mode) => stepsLeftLines(english, mode, why)[0]
      );
    expect(said(new Map([['shown-another-way', [7]]]))).toEqual([
      'Step 7 isn’t shown flat',
      'Step 7 isn’t shown in 3D',
      'Step 7 isn’t shown as a crease pattern',
      'Step 7 isn’t Simulated',
    ]);
    expect(said(new Map([['shown-another-way', [7, 8]]]))).toEqual([
      'Steps 7–8 aren’t shown flat',
      'Steps 7–8 aren’t shown in 3D',
      'Steps 7–8 aren’t shown as a crease pattern',
      'Steps 7–8 aren’t Simulated',
    ]);
    const flat = (why: StepLeftWhy) =>
      [[7], [7, 8]].map(
        (numbers) => stepsLeftLines(english, 'folded-flat', new Map([[why, numbers]]))[0]
      );
    expect(flat('needs-refresh')).toEqual([
      'Step 7 needs a Refresh first',
      'Steps 7–8 need a Refresh first',
    ]);
    expect(flat('needs-pose')).toEqual([
      'Step 7 must be opened in Pose first',
      'Steps 7–8 must be opened in Pose first',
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
