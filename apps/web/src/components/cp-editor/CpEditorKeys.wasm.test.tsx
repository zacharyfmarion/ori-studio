/** Edit's keys and menu commands in the crease pattern editor's window. */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackCountedUse } from '../../analytics';
import { handleMenuAction } from '../../commands/menuActions';
import { wasmAvailable } from '../../cp-editor/inProcessCpKernel.testSupport';
import { square } from '../../cp-editor/privateCpEditor.testSupport';
import { gesture, send } from '../../cp-workspace/editing/canvasGestures.testSupport';
import {
  modalMenuRows,
  subscribeModalMenuRows,
  topModalShortcuts,
} from '../../keyboard/dialogShortcuts';
import {
  CONTEXT_SHORTCUT_SCOPES,
  SHORTCUT_DEFINITIONS,
  shortcutMayDecline,
  type ShortcutActionId,
  type ShortcutDefinition,
  type ShortcutOverrides,
} from '../../keyboard/shortcuts';
import { installAppKeyboardListener } from '../../lib/appKeyboard';
import type { Point } from '../../lib/geometry';
import { cpActionById } from '../../lib/oristudioCpActions';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { selectSelection } from '../../store/workspaceStore/designTabs';
import {
  button,
  editor,
  editorWindow,
  inHand,
  key,
  lines,
  press,
  setUpWindow,
  tearDownWindow,
  until,
} from './cpEditorWindow.testSupport';
import { openOnNothing, openOnSquare } from './openCpEditor.testSupport';

vi.mock('../../engines/cpTaskSession', async () => {
  const { testTaskSession } = await import('../../cp-editor/privateCpEditor.testSupport');
  return { createCpTaskSession: testTaskSession };
});
vi.mock('../../monitoring', () => ({ reportError: vi.fn() }));
vi.mock('../../analytics', async (original) => ({
  ...(await original<typeof import('../../analytics')>()),
  trackCountedUse: vi.fn(),
}));
vi.mock('../../cp-workspace/renderer/reglRenderer', async () => ({
  createReglRenderer: (await import('./cpEditorWindow.testSupport')).testRenderer,
}));
vi.mock('../../cp-workspace/renderer/webglSupport', async (original) => ({
  ...(await original<typeof import('../../cp-workspace/renderer/webglSupport')>()),
  cpWebglSupport: () => ({ supported: true }),
}));

const p = (x: number, y: number): Point => ({ x, y });
const command = { ctrlKey: true };
const selected = () => editor!.getState().selection.lines;
const run = (id: string) => act(() => handleMenuAction(id));
const selectAll = () => run('edit.selectAll');

let overrides: ShortcutOverrides = {};
let stopKeys = () => {};
beforeEach(() => {
  setUpWindow();
  overrides = {};
  stopKeys = installAppKeyboardListener({
    getActiveEditingContext: () => 'diagram',
    getSelection: () => selectSelection(useWorkspaceStore.getState()),
    selectNone: vi.fn(),
    handleMenuAction,
    getShortcutOverrides: () => overrides,
  });
});
afterEach(() => {
  stopKeys();
  tearDownWindow();
  vi.clearAllMocks();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe.skipIf(!wasmAvailable)('Escape in the crease pattern editor’s window', () => {
  const open = () => editorWindow() !== null;
  const closes = () => until(() => expect(open()).toBe(false));

  it('takes back what is half done with the tool, and only then closes the window', async () => {
    await openOnSquare();
    await press('Line');
    await gesture([p(-200, -200)]);
    await key('Escape');
    expect([inHand(), open()]).toEqual(['Box Select', true]);
    await press('Line');
    await gesture([p(200, 200)]);
    expect(lines()).toHaveLength(4);
    await key('Escape');
    expect(open()).toBe(true);
    await key('Escape');
    await closes();
  });

  it('puts down the hand, and drops what is selected', async () => {
    await openOnSquare();
    await press('Line');
    await gesture([p(200, -200)]);
    await key('1');
    await gesture([p(-200, -200), p(200, 200)]);
    expect(lines()).toHaveLength(4);
    await key('Escape');
    expect(inHand()).toBe('Line');
    // From here, and not from the point placed before the hand was taken up.
    await gesture([p(-200, -200), p(200, 200)]);
    await until(() => expect(lines()).toHaveLength(5));
    expect(lines()[4].a.x).toBeCloseTo(-200);
    await selectAll();
    await key('Escape');
    expect([selected().length, open()]).toEqual([0, true]);
  });

  it('closes nothing while a button is down on the canvas', async () => {
    await openOnSquare();
    await send('pointerdown', p(0, 0), { button: 0, buttons: 1 });
    await key('Escape');
    expect(open()).toBe(true);
    await send('pointerup', p(0, 0), { button: 0 });
    await key('Escape');
    await closes();
  });

  it('never closes the window from another key that was given its work in Edit', async () => {
    overrides = { 'viewport.cancel': [{ key: 'q' }] };
    await openOnSquare();
    await press('Line');
    await key('q');
    expect(inHand()).toBe('Box Select');
    await key('q');
    await key('q');
    expect(open()).toBe(true);
  });
});

describe.skipIf(!wasmAvailable)('the keys', () => {
  it('select, delete, undo and redo in the window, and touch nothing of Edit’s', async () => {
    const edit = useWorkspaceStore.getState();
    await openOnSquare();
    await key('a', command);
    expect(selected()).toEqual([1, 2, 3, 4]);
    await key('Delete');
    await until(() => expect(lines()).toHaveLength(0));
    await key('z', command);
    await until(() => expect(lines()).toHaveLength(4));
    await key('z', { ...command, shiftKey: true });
    await until(() => expect(lines()).toHaveLength(0));
    expect(useWorkspaceStore.getState()).toEqual(edit);
  });

  it('copy to the clipboard Edit has, and paste from it', async () => {
    await openOnSquare();
    await selectAll();
    await key('c', command);
    expect(useWorkspaceStore.getState().clipboard).toMatchObject({ kind: 'cp-lines' });
    await key('v', command);
    await until(() => expect(lines()).toHaveLength(8));
  });

  it('do nothing until there is a pattern', async () => {
    openOnNothing();
    await until(() => button('Start with a blank square'));
    overrides = { 'cp.action.draw-crease': [{ key: 'q' }] };
    await key('q');
    await key('1');
    await key('a', { shiftKey: true });
    await press('Start with a blank square');
    await until(() => expect(inHand()).toBe('Box Select'));
    // With the hand on, this would move the view and select nothing.
    await gesture([p(-190, -190), p(210, 210)]);
    await until(() => expect(selected()).not.toHaveLength(0));
    // And the crease angle's window is closed.
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  });

  it('are a field’s own while it is typed in', async () => {
    await openOnSquare();
    overrides = { 'cp.action.draw-crease': [{ key: 'q' }] };
    document.querySelector<HTMLInputElement>('input[aria-label="Grid size"]')!.focus();
    await key('q');
    expect(inHand()).toBe('Box Select');
  });
});

describe.skipIf(!wasmAvailable)('the menus’ rows', () => {
  it('are of the window’s pattern, and are told apart from Edit’s when they change', async () => {
    await openOnSquare();
    const changed = vi.fn();
    const stop = subscribeModalMenuRows(changed);
    const enabled = () => modalMenuRows()!['cp.makeValley'].enabled;
    expect(enabled()).toBe(false);
    await selectAll();
    expect(enabled()).toBe(true);
    expect(changed).toHaveBeenCalledOnce();
    // Neither the camera nor another selection changes a row.
    act(() => editor!.setSelection({ ...editor!.getState().selection, lines: [1] }));
    await press('Grid');
    expect(changed).toHaveBeenCalledOnce();
    stop();
  });

  it('run nothing they show greyed out, and complain of nothing', async () => {
    openOnNothing();
    await until(() => button('Start with a blank square'));
    expect(await run('cp.checkCamv')).toBe(false);
    expect(editor!.getState().refusal).toBeNull();
    await press('Start with a blank square');
    await until(() => expect(lines()).toHaveLength(4));
    const before = editor!.getState().revision;
    expect(await run('edit.copy')).toBe(false);
    expect(await run('cp.makeValley')).toBe(false);
    await selectAll();
    expect(await run('cp.makeValley')).toBe(true);
    expect(editor!.getState().revision).toBeGreaterThan(before);
  });
});

/** Edit's commands that do nothing here, and why. */
const NOT_HERE: Partial<Record<ShortcutActionId, string>> = {
  'file.new': 'another project, behind the window',
  'file.open': 'another project, behind the window',
  'edit.cut': 'a crease pattern has none, in Edit either',
  'optimize.scale': 'a tree’s',
  'cp.build': 'a tree’s',
  'cp.action.text': 'makes a text box on Edit’s canvas',
  'cp.action.check-suppression-region-create': 'makes a region on Edit’s canvas',
  'cp.action.vertex-pin': 'pins a vertex of Edit’s',
  'cp.action.fold': 'folds on Edit’s canvas',
  'cp.action.folding-estimate': 'folds on Edit’s canvas',
  'cp.action.change-standard-face': 'acts on a folded figure of Edit’s',
  'cp.action.fold-with-layer-order': 'folds on Edit’s canvas',
  'viewport.simulateSelectionInline': 'simulates on Edit’s canvas',
};
/** The app's own, which run over the window as over any dialog. */
const APPS_OWN: readonly ShortcutActionId[] = [
  'file.save',
  'file.saveAs',
  'file.saveCopy',
  'file.printDiagram',
  'file.settings',
];

describe.skipIf(!wasmAvailable)('every command that has a key in Edit', () => {
  const scopes: readonly string[] = CONTEXT_SHORTCUT_SCOPES;
  const commands = SHORTCUT_DEFINITIONS.filter(({ scope }) => scopes.includes(scope));

  const lit = () => document.querySelector('aside [aria-pressed="true"]')?.textContent;

  async function toolAnswers(id: ShortcutActionId): Promise<boolean> {
    const answer = () => act(async () => void topModalShortcuts()!.cpAction(id as never));
    if (cpActionById(id as never)?.kind === 'line-type') {
      for (const start of ['Mountain', 'Valley']) {
        await press(start);
        const before = lit();
        await answer();
        if (lit() !== before) return true;
      }
      return false;
    }
    vi.mocked(trackCountedUse).mockClear();
    useWorkspaceStore.setState({ oristudioCpActiveToolId: null });
    await answer();
    // It waits for what was asked for before it.
    await act(() => editor!.setGridSize(8));
    return (
      useWorkspaceStore.getState().oristudioCpActiveToolId !== null ||
      vi.mocked(trackCountedUse).mock.calls.length > 0
    );
  }

  /** On a pattern all selected, with a step to undo, one to redo, and creases on the clipboard. */
  async function menuAnswers(id: ShortcutActionId): Promise<boolean> {
    const pattern = square(['Red1', -200, -200, 200, 200]);
    await act(async () => {
      await editor!.putPattern(pattern, 'Import');
      await editor!.putPattern(pattern, 'Import');
      await editor!.undo();
    });
    await selectAll();
    await run('edit.copy');
    return run(id);
  }

  async function answers({ id, target }: ShortcutDefinition): Promise<boolean> {
    if (target === 'cp-action') return toolAnswers(id);
    if (target === 'menu') return menuAnswers(id);
    let claimed = false;
    await act(async () => {
      claimed = topModalShortcuts()!.viewport(id as never);
    });
    return claimed;
  }

  it('is answered here, but for a few', async () => {
    await openOnSquare();
    const silent: string[] = [];
    for (const definition of commands) {
      if (APPS_OWN.includes(definition.id)) {
        expect(topModalShortcuts()!.command(definition.id as never)).toBeNull();
      } else if (!(await answers(definition))) silent.push(definition.id);
    }
    const expected = new Set<string>(Object.keys(NOT_HERE));
    for (const { id } of commands) {
      // Delete, the arrows and Enter pass on when there is nothing of theirs to act on, as in Edit.
      if (shortcutMayDecline(id)) expected.add(id);
      // Does nothing in Edit either.
      const tool = cpActionById(id as never);
      if (tool?.kind === 'command' && tool.command.uiStatus !== 'ready') expected.add(id);
    }
    expect(silent.sort()).toEqual([...expected].sort());
    expect(editorWindow()).not.toBeNull();
  }, 60_000);
});
