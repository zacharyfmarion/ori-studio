import { describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import {
  buildFoldActions,
  foldCommand,
  foldSendToEditSource,
  type FoldAction,
  type FoldActionContext,
  type FoldActionDeps,
  type FoldChoice,
} from './foldActions';

const t = i18n.t.bind(i18n);

function deps(): FoldActionDeps {
  return {
    t,
    setFoldKind: vi.fn(),
    turn: vi.fn(),
    rotate: vi.fn(),
    unfold: vi.fn(),
    deleteStep: vi.fn(),
    drawPattern: vi.fn(),
    importCp: vi.fn(),
    sendToEdit: vi.fn(),
    sendToDiagram: vi.fn(),
    exportFold: vi.fn(),
    exportSteps: vi.fn(),
    exportVideo: vi.fn(),
  };
}

const CONTEXT: FoldActionContext = {
  step: { id: 'step-2', followers: 0 },
  state: 'ready',
  path: 'ready',
  atTip: true,
  laterLocked: false,
  readOnly: false,
  foldKind: 'valley',
  stepCount: 2,
};

const at = (overrides: Partial<FoldActionContext>) => ({ ...CONTEXT, ...overrides });

/** The command, or a failure naming it. */
function command(actions: readonly FoldAction[], id: Parameters<typeof foldCommand>[1]) {
  const found = foldCommand(actions, id);
  if (!found) throw new Error(`no ${id}`);
  return found;
}

function choice(actions: readonly FoldAction[]): FoldChoice {
  const found = actions.find((action): action is FoldChoice => action.kind === 'choice');
  if (!found) throw new Error('no fold-kind choice');
  return found;
}

describe('buildFoldActions', () => {
  it('orders the verbs by intent, destructive last', () => {
    const actions = buildFoldActions(CONTEXT, deps());
    expect(actions.map((action) => (action.kind === 'separator' ? '—' : action.id))).toEqual([
      'fold-kind',
      '—',
      'turn-over',
      'rotate',
      'unfold-last',
      'unfold-to',
      'repeat',
      '—',
      'draw-pattern',
      'import-cp',
      '—',
      'send-to-edit',
      'send-to-diagram',
      'send-path-to-diagram',
      'export-fold',
      'export-steps',
      'export-video',
      '—',
      'delete-step',
    ]);
  });

  it('sends the step in context, or the steps to it, to the Diagram, and nothing from the flat sheet (D17)', () => {
    const bound = deps();
    const actions = buildFoldActions(CONTEXT, bound);
    command(actions, 'send-to-diagram').run();
    command(actions, 'send-path-to-diagram').run();
    expect(bound.sendToDiagram).toHaveBeenNthCalledWith(1, 'step');
    expect(bound.sendToDiagram).toHaveBeenNthCalledWith(2, 'path');
    const sheet = buildFoldActions({ ...CONTEXT, step: null }, deps());
    expect(command(sheet, 'send-to-diagram')).toMatchObject({
      disabled: true,
      hint: expect.stringContaining('flat sheet'),
    });
    const replaying = buildFoldActions({ ...CONTEXT, state: 'replaying' }, deps());
    expect(command(replaying, 'send-path-to-diagram').disabled).toBe(true);
  });

  it('offers the three fold kinds, the armed one checked, each setting itself', () => {
    const bound = deps();
    const kinds = choice(buildFoldActions(at({ foldKind: 'mountain' }), bound));
    expect(kinds.options.map((option) => [option.label, option.checked])).toEqual([
      ['Valley fold', false],
      ['Mountain fold', true],
      ['Precrease', false],
    ]);
    kinds.options[2]?.run();
    expect(bound.setFoldKind).toHaveBeenCalledWith('precrease');
    // Another tool in hand — a squash, a sink — arms no plain fold: none reads as chosen.
    const none = choice(buildFoldActions(at({ foldKind: null }), bound));
    expect(none.options.map((option) => option.checked)).toEqual([false, false, false]);
  });

  it('names Turn over as its card does and adds it at once, and takes the Rotate tool for a rotation', () => {
    const bound = deps();
    const actions = buildFoldActions(CONTEXT, bound);
    expect(command(actions, 'turn-over').label).toBe('Turn over, side to side');
    // A rotation has an amount and a direction to choose: the verb takes the tool, which previews it.
    expect(command(actions, 'rotate')).toMatchObject({
      label: 'Rotate…',
      icon: 'rotate',
      disabled: false,
    });
    command(actions, 'turn-over').run();
    command(actions, 'rotate').run();
    expect(bound.turn).toHaveBeenCalledTimes(1);
    expect(bound.turn).toHaveBeenCalledWith({ kind: 'turn-over', axis: 'vertical' });
    expect(bound.rotate).toHaveBeenCalledTimes(1);
  });

  it('offers every verb that adds a step anywhere along the path, as at the tip: it goes in before the next step (D8)', () => {
    const ids = [
      'turn-over',
      'rotate',
      'unfold-last',
      'unfold-to',
      'draw-pattern',
      'import-cp',
      'repeat',
    ] as const;
    const bound = { ...deps(), repeat: vi.fn() };
    const tip = buildFoldActions(CONTEXT, bound);
    for (const id of ids) expect(command(tip, id)).toMatchObject({ disabled: false });
    const inside = buildFoldActions(at({ atTip: false }), bound);
    for (const id of ids) {
      expect(command(inside, id)).toMatchObject({ disabled: false });
      expect(command(inside, id).hint).toBeUndefined();
    }
    // No row says it starts a branch: none does.
    expect(inside.some((action) => 'note' in action)).toBe(false);
    expect(choice(inside).disabled).toBe(false);
    // Taking the sequence out, or deleting a step, adds none.
    expect(command(inside, 'send-to-edit').disabled).toBe(false);
    expect(command(inside, 'delete-step').disabled).toBe(false);
  });

  it('adds no step where the state cannot be folded from, and says why', () => {
    const cases = [
      [at({ state: 'replaying' }), 'Still folding the steps before this one.'],
      [at({ state: 'broken' }), 'This step no longer folds.'],
      [at({ state: 'locked' }), 'This step was made with a newer Ori Studio.'],
      [at({ readOnly: true }), 'Made with a newer Ori Studio: this sequence opens read-only.'],
    ] as const;
    for (const [context, hint] of cases) {
      const actions = buildFoldActions(context, deps());
      expect(choice(actions)).toMatchObject({ disabled: true, hint });
      for (const id of ['turn-over', 'rotate', 'draw-pattern', 'import-cp'] as const) {
        expect(command(actions, id)).toMatchObject({ disabled: true, hint });
      }
    }
  });

  it('deletes a broken or locked step, which is all such a step offers (plan D6)', () => {
    for (const state of ['broken', 'locked'] as const) {
      const bound = deps();
      const remove = command(buildFoldActions(at({ state }), bound), 'delete-step');
      expect(remove.disabled).toBe(false);
      remove.run();
      expect(bound.deleteStep).toHaveBeenCalledWith('step-2');
    }
  });

  it('says what a delete takes with it', () => {
    expect(command(buildFoldActions(CONTEXT, deps()), 'delete-step')).toMatchObject({
      label: 'Delete this step',
      danger: true,
    });
    expect(
      command(buildFoldActions(at({ step: { id: 'step-2', followers: 3 } }), deps()), 'delete-step')
        .label
    ).toBe('Delete this step and what follows');
  });

  it('has nothing to delete at the flat sheet, and nothing to change in a read-only sequence', () => {
    const bound = deps();
    const sheet = command(buildFoldActions(at({ step: null }), bound), 'delete-step');
    expect(sheet).toMatchObject({
      disabled: true,
      hint: 'The flat sheet is where the steps start: there is no step to delete.',
    });
    sheet.run();
    expect(bound.deleteStep).not.toHaveBeenCalled();
    expect(command(buildFoldActions(at({ readOnly: true }), deps()), 'delete-step').disabled).toBe(
      true
    );
  });

  it('folds from the flat sheet like any ready state', () => {
    const actions = buildFoldActions(at({ step: null }), deps());
    expect(choice(actions).disabled).toBe(false);
    expect(command(actions, 'turn-over').disabled).toBe(false);
  });

  it('imports a crease pattern after any step, whatever the sheet (plan D16)', () => {
    // A polygon sheet takes a pattern of its own shape, as a square does; the engine refuses another.
    expect(command(buildFoldActions(at({ stepCount: 0 }), deps()), 'import-cp').disabled).toBe(
      false
    );
    expect(command(buildFoldActions(at({ stepCount: 1 }), deps()), 'import-cp').disabled).toBe(
      false
    );
    expect(command(buildFoldActions(at({ readOnly: true }), deps()), 'import-cp').disabled).toBe(
      true
    );
  });

  it('exports the active path once it has folded, read-only or not', () => {
    const bound = deps();
    const actions = buildFoldActions(at({ readOnly: true, state: 'broken' }), bound);
    const out = ['export-fold', 'export-steps', 'export-video'] as const;
    expect(out.map((id) => [command(actions, id).label, command(actions, id).disabled])).toEqual([
      ['Export FOLD…', false],
      ['Export steps…', false],
      ['Export video…', false],
    ]);
    for (const id of out) command(actions, id).run();
    expect(bound.exportFold).toHaveBeenCalledOnce();
    expect(bound.exportSteps).toHaveBeenCalledOnce();
    expect(bound.exportVideo).toHaveBeenCalledOnce();

    const cases = [
      ['replaying', 'Still folding the steps.'],
      ['broken', 'A step on this path no longer folds.'],
      ['locked', 'A step on this path was made with a newer Ori Studio.'],
    ] as const;
    for (const [path, hint] of cases) {
      const blocked = buildFoldActions(at({ path }), deps());
      for (const id of out) expect(command(blocked, id)).toMatchObject({ disabled: true, hint });
    }
    // The flat sheet alone has nothing to carry, as the menu's capability says.
    const empty = buildFoldActions(at({ stepCount: 0 }), deps());
    for (const id of out)
      expect(command(empty, id)).toMatchObject({ disabled: true, hint: 'Fold a step first' });
  });

  it('sends the ready selected state to Edit regardless of later steps or read-only status', () => {
    const bound = deps();
    for (const path of ['ready', 'replaying', 'broken', 'locked'] as const) {
      const send = command(buildFoldActions(at({ path, readOnly: true }), bound), 'send-to-edit');
      expect(send).toMatchObject({ label: 'Send to Edit', disabled: false });
    }
    command(buildFoldActions(CONTEXT, bound), 'send-to-edit').run();
    expect(bound.sendToEdit).toHaveBeenCalledOnce();
  });

  it('blocks Send to Edit when the selected state is unavailable, or the sequence has no steps', () => {
    const cases = [
      ['replaying', 'Still folding the steps before this one.'],
      ['broken', 'This step no longer folds.'],
      ['locked', 'This step was made with a newer Ori Studio.'],
    ] as const;
    for (const [state, hint] of cases) {
      expect(command(buildFoldActions(at({ state }), deps()), 'send-to-edit')).toMatchObject({
        disabled: true,
        hint,
      });
    }
    expect(command(buildFoldActions(at({ stepCount: 0 }), deps()), 'send-to-edit')).toMatchObject({
      disabled: true,
      hint: 'Fold a step first',
    });
    expect(command(buildFoldActions(at({ step: null }), deps()), 'send-to-edit').disabled).toBe(
      false
    );
  });

  it('draws a pattern through its binding, and says what that is', () => {
    const bound = deps();
    const draw = command(buildFoldActions(CONTEXT, bound), 'draw-pattern');
    expect(draw).toMatchObject({
      label: 'Draw pattern…',
      title: 'Draw the next step’s whole crease pattern',
    });
    draw.run();
    expect(bound.drawPattern).toHaveBeenCalledOnce();
  });

  it('draws no pattern before a newer build’s step, which nothing can go in before', () => {
    const actions = buildFoldActions(at({ atTip: false, laterLocked: true }), deps());
    expect(command(actions, 'draw-pattern')).toMatchObject({
      disabled: true,
      hint: 'A step on this path was made with a newer Ori Studio.',
    });
    expect(command(actions, 'import-cp').disabled).toBe(false);
  });

  it('opens Import CP through its binding', () => {
    const bound = deps();
    command(buildFoldActions(CONTEXT, bound), 'import-cp').run();
    expect(bound.importCp).toHaveBeenCalledOnce();
  });

  it('takes Repeat in hand wherever a step can be added, a 3D step among them, and says why where one cannot (fold-3d-repeat R1)', () => {
    const bound = { ...deps(), repeat: vi.fn() };
    const repeat = command(buildFoldActions(CONTEXT, bound), 'repeat');
    expect(repeat).toMatchObject({
      label: 'Repeat…',
      icon: 'repeat',
      disabled: false,
      hint: undefined,
    });
    repeat.run();
    expect(bound.repeat).toHaveBeenCalledOnce();
    // Gated as every verb that adds a step, in the same words: the catalog knows nothing of 3D.
    const cases = [
      [at({ state: 'replaying' }), 'Still folding the steps before this one.'],
      [at({ state: 'broken' }), 'This step no longer folds.'],
      [at({ state: 'locked' }), 'This step was made with a newer Ori Studio.'],
      [at({ readOnly: true }), 'Made with a newer Ori Studio: this sequence opens read-only.'],
    ] as const;
    for (const [context, hint] of cases) {
      expect(command(buildFoldActions(context, bound), 'repeat')).toMatchObject({
        disabled: true,
        hint,
      });
    }
    // The flat sheet has no step to repeat; away from the tip, a repeat of any steps goes in (D8).
    expect(command(buildFoldActions(at({ step: null }), bound), 'repeat').disabled).toBe(true);
    expect(command(buildFoldActions(at({ atTip: false }), bound), 'repeat').disabled).toBe(false);
  });
});

describe('foldSendToEditSource', () => {
  it('gives the shared Send to Edit button Fold’s own tooltip and no caret: precreases always go as aux lines', () => {
    expect(foldSendToEditSource(t)).toEqual({
      title: 'Send the active step’s crease pattern to the Edit canvas',
    });
  });
});
