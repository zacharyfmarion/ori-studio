import { afterEach, describe, expect, it, vi } from 'vitest';
import { MENU_ACTION_IDS, type MenuActionId } from '../commands/menuActions';
import type { OristudioCpDocumentState } from '../engine/oristudioCpTypes';
import { emptyOristudioCpSelection } from '../lib/creasePatternViewport';
import { createStarterOristudioCpDocument } from '../lib/oristudioCpStarterDocument';
import { useWorkspaceStore } from '../store/workspaceStore';
import { fakeCpEditor } from './cpEditorController.testSupport';
import type { CpEditorState } from './cpEditorController';
import { runCpMenuCommand, type CpCommandScreen } from './cpEditorVerbs';

afterEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

/** The starter sheet's four borders, and three points of which two are the same place. */
function opened(selection: Partial<CpEditorState['selection']> = {}) {
  const document = createStarterOristudioCpDocument();
  document.crease_pattern.points = [
    { x: 10, y: 20 },
    { x: 30, y: 40 },
    { x: 10, y: 20 },
  ];
  return fakeCpEditor({
    document: { document } as OristudioCpDocumentState,
    selection: { ...emptyOristudioCpSelection(), ...selection },
  });
}

function screen(did = true) {
  return {
    pickTool: vi.fn<CpCommandScreen['pickTool']>(() => did),
    openSurface: vi.fn<CpCommandScreen['openSurface']>(() => did),
    copy: vi.fn<CpCommandScreen['copy']>(() => did),
    paste: vi.fn<CpCommandScreen['paste']>(async () => did),
  };
}

describe('which commands are a crease pattern’s', () => {
  /** They need more than a pattern: a design to build from, a region to solve, the References workspace. */
  const EDITS_OWN: MenuActionId[] = ['cp.build', 'cp.exactSolve', 'cp.analyzeReferences'];
  const CLIPBOARD_AND_SELECTION: MenuActionId[] = [
    'edit.copy',
    'edit.paste',
    'edit.delete',
    'edit.selectAll',
    'edit.deselectAll',
  ];

  it('answers those, and no other', () => {
    const answered = MENU_ACTION_IDS.filter(
      (id) => runCpMenuCommand(id, opened({ lines: [1] }), screen()) !== null
    );
    const ofAPattern = MENU_ACTION_IDS.filter(
      (id) =>
        (/^(cp|insert)\./.test(id) && !EDITS_OWN.includes(id)) ||
        CLIPBOARD_AND_SELECTION.includes(id)
    );
    expect(answered).toEqual(ofAPattern);
  });

  it('runs them on the editor it is given, and leaves Edit’s store alone', async () => {
    const before = useWorkspaceStore.getState();
    for (const id of MENU_ACTION_IDS) {
      await runCpMenuCommand(id, opened({ lines: [1], points: [1], circles: [1] }), screen());
    }
    expect(useWorkspaceStore.getState()).toBe(before);
  });
});

describe('a command on the selected creases', () => {
  it.each([
    ['cp.makeMountain', 'CreaseMakeMountain', { line_ids: [2, 3] }],
    ['cp.makeUnassigned', 'CreaseMakeUnassigned', { line_ids: [2, 3], forget_direction: true }],
    ['cp.makeUnassignedKeepDirection', 'CreaseMakeUnassigned', { line_ids: [2, 3] }],
    ['cp.deleteSelectedLines', 'LineSegmentDelete', { line_ids: [2, 3] }],
  ] as const)('%s', async (id, operation, payload) => {
    const editor = opened({ lines: [2, 3], circles: [1] });
    await expect(runCpMenuCommand(id, editor, screen())).resolves.toBe(true);
    expect(vi.mocked(editor.runCommand).mock.calls).toEqual([[operation, payload]]);

    const nothingSelected = opened({ circles: [1] });
    await expect(runCpMenuCommand(id, nothingSelected, screen())).resolves.toBe(false);
    expect(nothingSelected.runCommand).not.toHaveBeenCalled();
  });

  it('says when the editor refused it', async () => {
    const editor = opened({ lines: [1] });
    vi.mocked(editor.runCommand).mockResolvedValue(false);
    await expect(runCpMenuCommand('cp.makeValley', editor, screen())).resolves.toBe(false);
    await expect(runCpMenuCommand('edit.delete', editor, screen())).resolves.toBe(false);
  });

  it('turns and flips it', async () => {
    const editor = opened({ lines: [1] });
    await runCpMenuCommand('cp.transformRotateLeft', editor, screen());
    expect(editor.transformSelection).toHaveBeenCalledWith({ kind: 'rotate', angleDegrees: 90 });
  });
});

describe('a command that needs the screen', () => {
  it('takes a tool in hand, when something it acts on is selected', async () => {
    const asked = screen();
    await expect(runCpMenuCommand('cp.fixInaccurate', opened(), asked)).resolves.toBe(false);
    await expect(runCpMenuCommand('cp.changeCircleColor', opened(), asked)).resolves.toBe(false);
    expect(asked.pickTool).not.toHaveBeenCalled();

    await runCpMenuCommand('cp.fixInaccurate', opened({ lines: [1] }), asked);
    await runCpMenuCommand('cp.changeCircleColor', opened({ circles: [1] }), asked);
    await runCpMenuCommand('insert.text', opened(), asked);
    expect(asked.pickTool.mock.calls).toEqual([['FixInaccurate'], ['CircleChangeColor'], ['Text']]);
  });

  it('opens a surface, copies and pastes', async () => {
    const asked = screen();
    await runCpMenuCommand('cp.setActiveCreaseAngle', opened(), asked);
    expect(asked.openSurface.mock.calls).toEqual([['crease-angle']]);
    await runCpMenuCommand('edit.copy', opened(), asked);
    expect(asked.copy).toHaveBeenCalledTimes(1);
    await runCpMenuCommand('edit.paste', opened(), asked);
    expect(asked.paste).toHaveBeenCalledTimes(1);
  });

  it.each([
    'insert.text',
    'insert.image',
    'cp.setActiveCreaseAngle',
    'edit.copy',
    'edit.paste',
  ] as const)('has not run %s when the screen would not', async (id) => {
    await expect(runCpMenuCommand(id, opened(), screen(false))).resolves.toBe(false);
  });
});

describe('Delete, Select All and Deselect All', () => {
  it('deletes creases and circles in one command, then each point once', async () => {
    const editor = opened({ lines: [1], circles: [2], points: [1, 2, 3] });
    await expect(runCpMenuCommand('edit.delete', editor, screen())).resolves.toBe(true);
    expect(vi.mocked(editor.runCommand).mock.calls).toEqual([
      ['LineSegmentDelete', { line_ids: [1], circle_ids: [2] }],
      ['DeletePoint', { points: [{ x: 10, y: 20 }], selection_distance: 1 }],
      ['DeletePoint', { points: [{ x: 30, y: 40 }], selection_distance: 1 }],
    ]);
  });

  it('has nothing to delete with nothing selected', async () => {
    const editor = opened();
    await expect(runCpMenuCommand('edit.delete', editor, screen())).resolves.toBe(false);
    expect(editor.runCommand).not.toHaveBeenCalled();
  });

  it('selects every crease and nothing else, and lets go of it all', async () => {
    const editor = opened({ points: [1] });
    await expect(runCpMenuCommand('edit.selectAll', editor, screen())).resolves.toBe(true);
    expect(editor.setSelection).toHaveBeenCalledWith({
      ...emptyOristudioCpSelection(),
      lines: [1, 2, 3, 4],
    });
    await expect(runCpMenuCommand('edit.deselectAll', editor, screen())).resolves.toBe(true);
    expect(editor.clearSelection).toHaveBeenCalledTimes(1);
  });
});
