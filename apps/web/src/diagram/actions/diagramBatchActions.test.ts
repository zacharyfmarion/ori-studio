import { describe, expect, it, vi } from 'vitest';
import { englishT } from '../../i18n/english.testSupport';
import { diagramStepCommand, type DiagramStepAction } from './diagramActions';
import {
  buildDiagramBatchActions,
  countedEntries,
  type DiagramBatchActionState,
} from './diagramBatchActions';
import { diagramStepMenuItems } from './diagramContextMenu';

const t = englishT();

/** Steps 6–8 and 10 of 28, two of them behind their pattern, one placed by hand. */
const BASE: DiagramBatchActionState = {
  numbers: [6, 7, 8, 10],
  turns: 0,
  lockedNumbers: [],
  lockedTurns: 0,
  stepCount: 28,
  readOnly: false,
  canDuplicate: true,
  canMoveEarlier: true,
  canMoveLater: true,
  refreshable: 2,
  poseAgain: 0,
  run: null,
  placed: true,
  takesView: true,
  foldLines: { add: true, remove: false, adding: false },
};

function build(state: Partial<DiagramBatchActionState> = {}) {
  const deps = {
    t,
    refresh: vi.fn(),
    stopRefreshing: vi.fn(),
    duplicate: vi.fn(),
    move: vi.fn(),
    moveTo: vi.fn(),
    switchFoldLines: vi.fn(),
    resetLayout: vi.fn(),
    remove: vi.fn(),
  };
  return { batch: buildDiagramBatchActions({ ...BASE, ...state }, deps), deps };
}

/** The menu's rows, as their ids: a submenu's with its rows, a rule as a dash. */
function rows(actions: readonly DiagramStepAction[]): string[] {
  return diagramStepMenuItems(actions).map((item) =>
    item.kind === 'separator'
      ? '—'
      : item.kind === 'submenu'
        ? `${item.id} › ${item.items.map((row) => (row.kind === 'separator' ? '—' : row.id)).join(', ')}`
        : item.id
  );
}

describe('the verbs on several selected steps', () => {
  it('names the selection, and offers every verb in the menu’s order (Menu.dc.html)', () => {
    const { batch } = build();
    expect(batch.title).toBe('Steps 6–8, 10');
    expect(rows(batch.actions)).toEqual([
      'refresh-picture',
      'duplicate',
      'move › move-earlier, move-later',
      'add-fold-lines',
      'reset-layout',
      '—',
      'delete',
    ]);
    const label = (id: Parameters<typeof diagramStepCommand>[1]) =>
      diagramStepCommand(batch.actions, id)?.label;
    expect(label('refresh-picture')).toBe('Refresh 2 Pictures');
    expect(label('duplicate')).toBe('Duplicate 4 Steps');
    expect(label('move-earlier')).toBe('Earlier');
    expect(label('move-later')).toBe('Later');
    expect(label('add-fold-lines')).toBe('Add Fold Lines');
    expect(label('reset-layout')).toBe('Reset Layout');
    expect(label('delete')).toBe('Delete 4 Steps');
    expect(diagramStepCommand(batch.actions, 'delete')?.danger).toBe(true);
    expect(batch.position).toMatchObject({ number: 6, count: 28, disabled: false });
    expect(batch.lockedNote).toBeNull();
  });

  it('shows each verb’s key beside it: Move’s, and Delete’s', () => {
    const { batch } = build();
    expect(diagramStepCommand(batch.actions, 'move-earlier')?.shortcutId).toBe(
      'diagram.moveStepEarlier'
    );
    expect(diagramStepCommand(batch.actions, 'move-later')?.shortcutId).toBe(
      'diagram.moveStepLater'
    );
    expect(diagramStepCommand(batch.actions, 'delete')?.shortcutId).toBe('edit.delete');
    expect(diagramStepCommand(batch.actions, 'duplicate')?.shortcutId).toBeUndefined();
  });

  it('runs each verb through its binding', () => {
    const { batch, deps } = build();
    diagramStepCommand(batch.actions, 'refresh-picture')!.run();
    diagramStepCommand(batch.actions, 'duplicate')!.run();
    diagramStepCommand(batch.actions, 'move-earlier')!.run();
    diagramStepCommand(batch.actions, 'move-later')!.run();
    diagramStepCommand(batch.actions, 'reset-layout')!.run();
    diagramStepCommand(batch.actions, 'delete')!.run();
    batch.position!.moveTo(3);
    expect(deps.refresh).toHaveBeenCalledOnce();
    expect(deps.duplicate).toHaveBeenCalledOnce();
    expect(deps.move.mock.calls).toEqual([['earlier'], ['later']]);
    expect(deps.resetLayout).toHaveBeenCalledOnce();
    expect(deps.remove).toHaveBeenCalledOnce();
    expect(deps.moveTo).toHaveBeenCalledWith(3);
  });

  it('counts one picture, one step, and steps with turns, each by its own plural', () => {
    const { batch } = build({ numbers: [14, 15], turns: 1, refreshable: 1 });
    expect(batch.title).toBe('Steps 14–15 · 1 turn');
    expect(diagramStepCommand(batch.actions, 'refresh-picture')?.label).toBe('Refresh 1 Picture');
    expect(diagramStepCommand(batch.actions, 'duplicate')?.label).toBe(
      'Duplicate 2 Steps and 1 Turn'
    );
    expect(diagramStepCommand(batch.actions, 'delete')?.label).toBe('Delete 2 Steps and 1 Turn');
    expect(countedEntries(1, 2, t)).toBe('1 Step and 2 Turns');
    expect(countedEntries(3, 0, t)).toBe('3 Steps');
  });
});

describe('what is left out', () => {
  it('leaves Move Earlier out at the start and Later at the end, and Move with neither', () => {
    expect(rows(build({ canMoveEarlier: false }).batch.actions)).toContain('move › move-later');
    expect(rows(build({ canMoveLater: false }).batch.actions)).toContain('move › move-earlier');
    const both = rows(build({ canMoveEarlier: false, canMoveLater: false }).batch.actions);
    expect(both.some((row) => row.startsWith('move'))).toBe(false);
  });

  it('leaves Refresh out with nothing behind, Reset Layout with nothing placed, and either fold lines verb with nothing to do', () => {
    const { batch } = build({
      refreshable: 0,
      placed: false,
      foldLines: { add: false, remove: false, adding: false },
    });
    expect(rows(batch.actions)).toEqual([
      'duplicate',
      'move › move-earlier, move-later',
      '—',
      'delete',
    ]);
  });

  it('names the steps Refresh leaves for Pose Again, and leaves it out when they are all it has', () => {
    const { batch } = build({ refreshable: 2, poseAgain: 1 });
    expect(diagramStepCommand(batch.actions, 'refresh-picture')).toMatchObject({
      disabled: false,
      hint: '1 step folded part way in the simulator needs Pose Again.',
    });
    expect(
      diagramStepCommand(build({ refreshable: 0, poseAgain: 3 }).batch.actions, 'refresh-picture')
    ).toBeNull();
  });

  it('leaves Duplicate out for a newer build’s step, and says what such steps can do', () => {
    const one = build({ numbers: [3, 9], lockedNumbers: [9], canDuplicate: false }).batch;
    expect(diagramStepCommand(one.actions, 'duplicate')).toBeNull();
    expect(diagramStepCommand(one.actions, 'delete')?.disabled).toBe(false);
    expect(one.lockedNote).toBe(
      'Step 9 was made with a newer Ori Studio. It can be moved or deleted here, not copied or changed.'
    );
    const two = build({ numbers: [3, 9], lockedNumbers: [3, 9], canDuplicate: false }).batch;
    expect(two.lockedNote).toBe(
      'Steps 3, 9 were made with a newer Ori Studio. They can be moved or deleted here, not copied or changed.'
    );
  });

  it('says so for a newer build’s turn too, which keeps Duplicate away as such a step does', () => {
    // Steps 3 and 4, and a turn whose kind this build does not know.
    const turn = build({ numbers: [3, 4], turns: 1, lockedTurns: 1, canDuplicate: false }).batch;
    expect(diagramStepCommand(turn.actions, 'duplicate')).toBeNull();
    expect(diagramStepCommand(turn.actions, 'delete')?.label).toBe('Delete 2 Steps and 1 Turn');
    expect(turn.lockedNote).toBe(
      '1 turn was made with a newer Ori Studio. It can be moved or deleted here, not copied or changed.'
    );
    const turns = build({ numbers: [], turns: 2, lockedTurns: 2, canDuplicate: false }).batch;
    expect(turns.lockedNote).toBe(
      '2 turns were made with a newer Ori Studio. They can be moved or deleted here, not copied or changed.'
    );
    const both = build({
      numbers: [3, 9],
      turns: 1,
      lockedNumbers: [9],
      lockedTurns: 1,
      canDuplicate: false,
    }).batch;
    expect(both.lockedNote).toBe(
      'Step 9 and 1 turn were made with a newer Ori Studio. They can be moved or deleted here, not copied or changed.'
    );
  });

  it('gives turns alone no Position and no Duplicate, and still moves and deletes them', () => {
    const { batch } = build({
      numbers: [],
      turns: 2,
      canDuplicate: false,
      refreshable: 0,
      placed: false,
      foldLines: { add: false, remove: false, adding: false },
    });
    expect(batch.title).toBe('2 turns');
    expect(batch.position).toBeNull();
    expect(rows(batch.actions)).toEqual(['move › move-earlier, move-later', '—', 'delete']);
    expect(diagramStepCommand(batch.actions, 'delete')?.label).toBe('Delete 2 Turns');
  });
});

describe('fold lines', () => {
  it('are added to the steps without and taken from those with, both offered on a mixed selection', () => {
    const { batch, deps } = build({ foldLines: { add: true, remove: true, adding: false } });
    const ids = rows(batch.actions);
    expect(ids.slice(ids.indexOf('add-fold-lines'))).toEqual([
      'add-fold-lines',
      'remove-fold-lines',
      'reset-layout',
      '—',
      'delete',
    ]);
    diagramStepCommand(batch.actions, 'add-fold-lines')!.run();
    diagramStepCommand(batch.actions, 'remove-fold-lines')!.run();
    expect(deps.switchFoldLines.mock.calls).toEqual([[true], [false]]);
  });

  it('wait, saying so, while they are worked out', () => {
    const { batch } = build({ foldLines: { add: true, remove: false, adding: true } });
    expect(diagramStepCommand(batch.actions, 'add-fold-lines')).toMatchObject({
      disabled: false,
      waiting: true,
      hint: 'Finding the folds between these steps',
    });
  });
});

describe('a diagram that opens read-only', () => {
  it('offers the verbs that would change it greyed, saying why, and Position fixed', () => {
    const { batch } = build({ readOnly: true });
    const hint = 'This diagram was made with a newer Ori Studio and opens read-only';
    for (const id of [
      'refresh-picture',
      'duplicate',
      'add-fold-lines',
      'reset-layout',
      'delete',
    ] as const) {
      expect(diagramStepCommand(batch.actions, id), id).toMatchObject({ disabled: true, hint });
    }
    const move = batch.actions.find((action) => action.kind === 'group');
    expect(move).toMatchObject({ id: 'move', disabled: true, hint });
    expect(batch.position).toMatchObject({ disabled: true, hint });
  });
});

describe('while a refresh runs', () => {
  it('offers its Stop in Refresh’s place, how far it is, whether or not this selection started it', () => {
    for (const refreshable of [2, 0]) {
      const { batch, deps } = build({ refreshable, run: { kind: 'refresh', done: 1, total: 2 } });
      expect(rows(batch.actions)[0]).toBe('stop-refreshing');
      const stop = diagramStepCommand(batch.actions, 'stop-refreshing')!;
      expect(stop).toMatchObject({ label: 'Stop Refreshing (1 of 2)', disabled: false });
      expect(diagramStepCommand(batch.actions, 'refresh-picture')).toBeNull();
      stop.run();
      expect(deps.stopRefreshing).toHaveBeenCalledOnce();
      expect(deps.refresh).not.toHaveBeenCalled();
    }
  });
});
