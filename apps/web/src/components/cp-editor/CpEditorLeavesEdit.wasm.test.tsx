/**
 * Edit, with a pattern open and work of its own, while a step's pattern is
 * drawn in the window over the Diagram: every field of its store, the state its
 * modules keep outside the store, and its engine. Real kernels on both sides.
 * The Shift latch and the wheel, which every canvas has, are in `CpEditorMount.wasm.test.tsx`.
 */
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CpEditorRequest } from '../../cp-editor/cpEditorGateway';
import {
  inProcessClient,
  startCpKernel,
  wasmAvailable,
} from '../../cp-editor/inProcessCpKernel.testSupport';
import { engines, square } from '../../cp-editor/privateCpEditor.testSupport';
import { cpOverlayViewStore } from '../../cp-workspace/cpOverlayViewStore';
import { cpTransformPreviewStore } from '../../cp-workspace/cpTransformPreviewStore';
import { cpSurfaceGestures } from '../../cp-workspace/gestures/cpSurfaceGestures';
import { gesture, send } from '../../cp-workspace/editing/canvasGestures.testSupport';
import { cpSurfacePress } from '../../cp-workspace/picking/cpSurfacePressRegistry';
import { cpCamera } from '../../cp-workspace/renderer/cpCameraRegistry';
import { ensureCpSheetIndex, peekCpSheetIndex } from '../../cp-workspace/sheets/cpSheetIndex';
import {
  cpToolSurface,
  publishCpToolSurface,
  type CpToolSurface,
} from '../../cp-workspace/toolCatalog/cpToolSurface';
import { createDiagram, createStep, insertSteps } from '../../diagram/document/diagramDocument';
import { commitPattern } from '../../diagram/pattern/commitPattern';
import type { OristudioCpFoldedFigureEntry } from '../../engine/oristudioCpTypes';
import { hasModalShortcuts } from '../../keyboard/dialogShortcuts';
import {
  handleShortcutRuntimeKeyDown,
  registerCpActionShortcutExecutor,
  registerViewportShortcutExecutor,
  releaseShortcutViewportSurface,
  setActiveShortcutViewportSurface,
} from '../../keyboard/shortcutRuntime';
import { installAppKeyboardListener } from '../../lib/appKeyboard';
import type { Point } from '../../lib/geometry';
import { hasUnsavedWork } from '../../lib/unsavedWork';
import { handleMenuAction } from '../../commands/menuActions';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { selectSelection } from '../../store/workspaceStore/designTabs';
import { diagramPatternTarget } from '../../store/workspaceStore/diagramPatternStep';
import {
  exportOristudioCpDocumentAsCp,
  isCurrentOristudioCpDocumentState,
  lastOristudioCpImportAddPlacement,
  restoreOristudioCpDocument,
} from '../../store/workspaceStore/oristudioCpRuntime';
import type { WorkspaceState } from '../../store/workspaceStore/types';
import { CommandDialogModal } from '../CommandDialogModal';
import { CpEditorMount } from './CpEditorMount';
import {
  button,
  canvas,
  editor,
  EditorOnScreen,
  editorWindow,
  inHand,
  key,
  lines,
  open,
  press,
  setUpWindow,
  show,
  tearDownWindow,
  until,
} from './cpEditorWindow.testSupport';

const edit = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('../../engines/engineHost', async (original) => ({
  ...(await original<typeof import('../../engines/engineHost')>()),
  connectEngine: async () => edit.client,
  isEngineConnected: () => edit.client !== null,
}));
vi.mock('../../engines/cpTaskSession', async (original) => ({
  ...(await original<typeof import('../../engines/cpTaskSession')>()),
  createCpTaskSession: (await import('../../cp-editor/privateCpEditor.testSupport'))
    .testTaskSession,
}));
vi.mock('../../monitoring', () => ({ reportError: vi.fn() }));
vi.mock('../../cp-workspace/renderer/reglRenderer', async () => ({
  createReglRenderer: (await import('./cpEditorWindow.testSupport')).testRenderer,
}));
vi.mock('../../cp-workspace/renderer/webglSupport', async (original) => ({
  ...(await original<typeof import('../../cp-workspace/renderer/webglSupport')>()),
  cpWebglSupport: () => ({ supported: true }),
}));

const p = (x: number, y: number): Point => ({ x, y });
const state = () => useWorkspaceStore.getState();
const command = { ctrlKey: true };

/** What Edit's engine was asked for, by the method. */
const asked: string[] = [];
const FIGURE = {
  id: 'figure-1',
  title: 'Folded 1',
  handle: 9,
  status: 'ready',
  snapshot: {},
} as unknown as OristudioCpFoldedFigureEntry;
const LINE = 'cp.action.draw-crease';

/** A pattern open in Edit, worked on: an undo stack, a selection, a tool, a view and a pick of its own. */
async function workInEdit(): Promise<void> {
  const document = await restoreOristudioCpDocument(square(['Red1', -200, -200, 200, 200]), {
    format: 'cp',
    filename: 'Mine.cp',
    path: null,
  });
  useWorkspaceStore.setState({
    oristudioCpDocument: document,
    activePanelId: 'crease-pattern',
  });
  const [edge] = document.document.crease_pattern.line_segments;
  const crease = { ...edge!, a: p(-200, 200), b: p(0, 0), color: 'Blue2' };
  await state().insertOristudioCpLineSegments([crease], 'Draw');
  await state().insertOristudioCpLineSegments([{ ...crease, b: p(0, 100) }], 'Draw');
  await state().undo();
  state().setOristudioCpSelection({ ...state().oristudioCpSelection, lines: [5] });
  state().setOristudioCpViewportOption('gridVisible', false);
  state().setOristudioCpViewportOption('snapToLines', false);
  const step = createStep(() => 'before');
  useWorkspaceStore.setState({
    oristudioCpActiveToolId: LINE,
    oristudioCpFoldedFigures: [FIGURE],
    oristudioCpActiveFoldedFigureId: FIGURE.id,
    diagram: insertSteps(createDiagram({ title: 'Drawn', newId: () => 'diagram' }), [step], 0),
    diagramSelectedStepId: step.id,
    diagramSelectedStepIds: [step.id],
    activePanelId: 'diagram',
  });
  state().armOristudioCpHeldFacePick(FIGURE.id);
  await ensureCpSheetIndex(state().oristudioCpDocument!.document);
  await vi.waitFor(() => expect(state().oristudioCpCamvResult).not.toBeNull());
}

/** The fields of the store that are not the very object they were in `before`. */
const changed = (before: WorkspaceState) => {
  const now = state();
  return (Object.keys(now) as (keyof WorkspaceState)[])
    .filter((field) => !Object.is(now[field], before[field]))
    .sort();
};

/** Open the window, to add a step after the one there is. */
async function openWindow(given: Partial<CpEditorRequest> = {}) {
  show(
    <>
      <CpEditorMount />
      <EditorOnScreen />
      <CommandDialogModal />
    </>
  );
  const target = diagramPatternTarget(state(), { kind: 'after', stepId: 'before' });
  const opened = open({
    start: { kind: 'previous', document: square() },
    // As the Diagram lands it, but for the fold, which has an engine of its own.
    commit: (draft, signal) => commitPattern(draft, signal, target, 'crease-pattern'),
    ...given,
  });
  await until(() => expect(canvas()).not.toBeNull());
  return opened;
}

const drop = (name: string, text: string) =>
  act(async () => {
    const event = new Event('drop', { bubbles: true, cancelable: true });
    const dataTransfer = { types: ['Files'], items: [], files: [new File([text], name)] };
    Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
    editorWindow()!.dispatchEvent(event);
  });

let stopKeys = () => {};
beforeAll(async () => {
  if (!wasmAvailable) return;
  edit.client = new Proxy(inProcessClient(await startCpKernel()), {
    get(target, name: string) {
      const method = target[name as keyof typeof target];
      if (typeof method !== 'function') return undefined;
      return (...given: never[]) => {
        asked.push(name);
        return (method as (...args: never[]) => unknown)(...given);
      };
    },
  });
});
beforeEach(async () => {
  setUpWindow();
  stopKeys = installAppKeyboardListener({
    getActiveEditingContext: () => 'diagram',
    getSelection: () => selectSelection(state()),
    selectNone: vi.fn(),
    handleMenuAction,
    getShortcutOverrides: () => ({}),
  });
  if (wasmAvailable) await workInEdit();
  asked.length = 0;
});
afterEach(() => {
  stopKeys();
  tearDownWindow();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

/** The tool last picked is the app's, and Edit's Hold still pick goes down with a change of it. */
const TOOL = ['oristudioCpActiveToolId', 'oristudioCpHeldFacePick'] as const;
/** What a copy or a paste writes: the clipboard is the app's, and so is the status line. */
const COPIED = ['clipboard', 'projectMessage'] as const;

describe.skipIf(!wasmAvailable)('Edit’s store under the crease pattern editor’s window', () => {
  it.each(['Add step', 'Discard'])(
    'is the very same, field by field, through everything done there, and after %s',
    async (ending) => {
      const before = state();
      const stack = (entries: { label: string }[]) => entries.map(({ label }) => label);
      expect(stack(before.oristudioCpHistoryPast)).toEqual(['Draw']);
      expect(stack(before.oristudioCpHistoryFuture)).toEqual(['Draw']);
      expect(before.oristudioCpHeldFacePick).not.toBeNull();
      const mine: string[] = [];
      const left = (...more: string[]) => {
        mine.push(...more);
        expect(changed(before)).toEqual([...mine].sort());
      };

      const opened = await openWindow();
      expect(inHand()).toBe('Line');
      left();
      await gesture([p(-200, -200), p(200, 200)]);
      await until(() => expect(lines()).toHaveLength(5));
      left();
      await press('Mountain');
      left();
      await press('Box Select');
      left(...TOOL);
      await gesture([p(-190, -190), p(190, 190)]);
      await gesture([p(100, 100)]);
      await until(() => expect(editor!.getState().selection.lines).toEqual([5]));
      left();
      // The selection, and then the line.
      await key('z', command);
      await until(() => expect(editor!.getState().selection.lines).toEqual([]));
      await key('z', command);
      await until(() => expect(lines()).toHaveLength(4));
      left();
      await key('z', { ...command, shiftKey: true });
      await until(() => expect(lines()).toHaveLength(5));
      left();
      await key('a', command);
      await key('c', command);
      left(...COPIED);
      await key('v', command);
      await until(() => expect(lines()).toHaveLength(10));
      left('clipboardPasteCount');
      await key('z', command);
      await until(() => expect(lines()).toHaveLength(5));
      left();
      await press('Grid');
      await press('Snapping');
      await press('Increase Grid size');
      await until(() =>
        expect(editor!.getState().document!.document.crease_pattern.grid.grid_size).toBe(9)
      );
      left();
      engines[0]!.instead.set('executeCommand', () =>
        Promise.reject({ code: 'refused', message: 'refused' })
      );
      await key('a', command);
      await key('Delete');
      await until(() => expect(editor!.getState().refusal).not.toBeNull());
      left();
      engines[0]!.instead.clear();
      await drop('Theirs.cp', '1 0 0 1 0\n1 1 0 1 1\n1 1 1 0 1\n1 0 1 0 0\n2 0 0 1 1\n');
      await until(() => expect(editor!.getState().from).toBe('file'));
      left();

      if (ending === 'Add step') {
        await until(() => expect(button('Add step').getAttribute('aria-disabled')).toBeNull());
        await press('Add step');
        await until(() => expect(opened.outcome).toBe('committed'));
        const landed = changed(before).filter((field) => !mine.includes(field));
        expect(landed.filter((field) => /diagram/i.test(field))).toEqual(landed);
      } else {
        await press('Cancel');
        await press('Discard');
        await until(() => expect(opened.outcome).toBe('cancelled'));
        left();
      }
      expect(asked).toEqual([]);
    },
    20_000
  );
});

describe.skipIf(!wasmAvailable)('what Edit keeps outside its store, after the window', () => {
  /** Draw, import and close, leaving the pattern. */
  async function workInWindow(meanwhile: () => unknown = () => {}): Promise<void> {
    const opened = await openWindow();
    await gesture([p(-200, -200), p(200, 200)]);
    await until(() => expect(lines()).toHaveLength(5));
    await drop('Theirs.cp', '1 0 0 1 0\n1 1 0 1 1\n1 1 1 0 1\n1 0 1 0 0\n2 0 0 1 1\n');
    await until(() => expect(editor!.getState().from).toBe('file'));
    await meanwhile();
    await press('Cancel');
    await press('Discard');
    await until(() => expect(opened.outcome).toBe('cancelled'));
  }

  it('is its document in the engine, whose handle and count of changes still stand', async () => {
    const mine = state().oristudioCpDocument!;
    const text = await exportOristudioCpDocumentAsCp();
    const placement = lastOristudioCpImportAddPlacement();
    asked.length = 0;
    await workInWindow();
    expect(asked).toEqual([]);
    expect(isCurrentOristudioCpDocumentState(mine)).toBe(true);
    expect(lastOristudioCpImportAddPlacement()).toBe(placement);
    expect(await exportOristudioCpDocumentAsCp()).toBe(text);
  });

  it('is the sheet index it has built, which its next look finds and does not ask for again', async () => {
    const { document } = state().oristudioCpDocument!;
    const index = peekCpSheetIndex(document);
    expect(index).not.toBeNull();
    await workInWindow();
    expect(peekCpSheetIndex(document)).toBe(index);
  });

  it('is a place for its canvas: no camera, overlay view, press or preview is left there', async () => {
    let there: unknown[] = [];
    const places = () => [cpCamera(), cpOverlayViewStore.get(), cpSurfacePress()];
    await workInWindow(() => (there = places()));
    expect(there).not.toContain(null);
    expect([...places(), cpTransformPreviewStore.get()]).toEqual([null, null, null, null]);
  });

  it('is its count of fingers, though one was down as the window closed', async () => {
    const finger = { pointerType: 'touch', pointerId: 7, button: 0, buttons: 1 };
    await workInWindow(async () => {
      await send('pointerdown', p(0, 0), finger);
      expect(cpSurfaceGestures.contactCount()).toBe(1);
    });
    expect(cpSurfaceGestures.contactCount()).toBe(0);
  });

  it('is the claim on the view’s keys and every handler there was, none of them run meanwhile', async () => {
    const ran: string[] = [];
    const executor = (name: string) => (id: string) => {
      ran.push(`${name} ${id}`);
      return true;
    };
    const undo = [
      registerViewportShortcutExecutor('diagram', executor('diagram')),
      registerViewportShortcutExecutor('crease-pattern', executor('edit')),
      registerCpActionShortcutExecutor(executor('tool') as never),
      () => releaseShortcutViewportSurface('diagram'),
    ];
    setActiveShortcutViewportSurface('diagram');
    await workInWindow(async () => {
      await key('1');
      await key('0', command);
      await key('m');
    });
    expect(ran).toEqual([]);
    const fit = () => new KeyboardEvent('keydown', { key: '0', ctrlKey: true });
    const context = (activeEditingContext: 'diagram' | 'crease-pattern') => ({
      context: { activeEditingContext },
      menu: () => true,
    });
    handleShortcutRuntimeKeyDown(fit(), context('diagram'));
    // Edit claims it with the first press on its canvas.
    setActiveShortcutViewportSurface('crease-pattern');
    handleShortcutRuntimeKeyDown(fit(), context('crease-pattern'));
    expect(ran).toEqual(['diagram viewport.fit', 'edit viewport.fit']);
    setActiveShortcutViewportSurface('diagram');
    undo.forEach((take) => take());
  });

  it('is what a phone’s Tools button reads, and picks for', async () => {
    const surface: CpToolSurface = {
      activeActionId: LINE,
      activeOperationId: null,
      activeLineColor: 'Red1',
      onSelectAction: vi.fn(),
    };
    const unpublish = publishCpToolSurface(surface);
    await workInWindow(async () => {
      await press('Rabbit Ear');
      expect(cpToolSurface()).toBe(surface);
    });
    expect(cpToolSurface()).toBe(surface);
    expect(surface.onSelectAction).not.toHaveBeenCalled();
    unpublish();
  });

  it('is the app’s answer to closing, and its menus, which the window no longer gives', async () => {
    useWorkspaceStore.setState({ dirty: false });
    await workInWindow(() => {
      expect([hasUnsavedWork(), hasModalShortcuts()]).toEqual([true, true]);
    });
    expect([hasUnsavedWork(), hasModalShortcuts()]).toEqual([false, false]);
  });
});
