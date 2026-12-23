/** Every tool in the crease pattern editor's window, held to what the same tool sends in Edit. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleMenuAction, MENU_ACTION_IDS } from '../../commands/menuActions';
import { fakeCpEditor } from '../../cp-editor/cpEditorController.testSupport';
import {
  openCpEditor,
  registerCpEditorMount,
  useCpEditorOpening,
} from '../../cp-editor/cpEditorGateway';
import type { PrivateCpEditor, PrivateCpEditorState } from '../../cp-editor/privateCpEditor';
import {
  cpToolFavoriteIds,
  toggleCpToolFavorite,
} from '../../cp-workspace/toolCatalog/cpToolFavorites';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
} from '../../engine/oristudioCpTypes';
import { installHeldModifierTracker } from '../../keyboard/heldModifiers';
import { topModalShortcuts } from '../../keyboard/dialogShortcuts';
import { installAppKeyboardListener } from '../../lib/appKeyboard';
import { writeCpToolOptions } from '../../lib/cpToolOptionPersistence';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { cpActionByOperation } from '../../lib/oristudioCpActions';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import {
  DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS,
  type OristudioCpToolOptions,
} from '../../lib/oristudioCpToolSettings';
import { PHONE_MEDIA_QUERY } from '../../platform/phoneLayout';
import { useShortcutStore } from '../../store/shortcutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { selectSelection } from '../../store/workspaceStore/designTabs';
import { queryByRole } from '../../test/roleQueries';
import {
  canvas,
  contractDocument,
  CP_TOOL_CONTRACT,
  crease,
  holdToRow,
  KernelRecorder,
  pickOnRail,
  pressKey,
  toolRail,
  type CpToolContractRow,
  type CpToolContractSurface,
} from '../panels/cpToolContract.testSupport';
import { TooltipProvider } from '../ui/Tooltip';
import { CpEditorModal } from './CpEditorModal';
import { request } from './cpEditorWindow.testSupport';

vi.mock('../../cp-workspace/CreasePatternWebglCanvas', async () => ({
  CreasePatternWebglCanvas: (await import('../panels/cpToolContract.testSupport')).CanvasStub,
}));

// Room for a busy machine: a test that times out leaves the next one half a surface.
vi.setConfig({ testTimeout: 30_000 });

function Window() {
  const opening = useCpEditorOpening();
  return opening && <CpEditorModal opening={opening} />;
}

/** What Edit's store is asked to run, which is nothing for as long as the window is open. */
const edits = new KernelRecorder();

/** The window over an editor whose state the test sets, and which only records what it is asked to run. */
function createWindowSurface(): CpToolContractSurface {
  const kernel = new KernelRecorder();
  const measure = Element.prototype.getBoundingClientRect;
  let editor = fakeCpEditor();
  const setState = (patch: Partial<PrivateCpEditorState>) => act(() => editor.setState(patch));
  const setDocument = (document: OristudioCpDocumentSnapshot) =>
    setState({
      document: { handle: 0, loadSerial: 1, document } as unknown as OristudioCpDocumentState,
    });
  const pattern = () => editor.getState().document!.document;
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  let leave: (() => void)[] = [];

  return {
    kernel,
    async mount({ toolOptions }: { toolOptions?: Partial<OristudioCpToolOptions> } = {}) {
      kernel.calls = [];
      edits.calls = [];
      writeCpToolOptions({ ...DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS, ...toolOptions });
      // The tool window does not open on a 0x0 rect, which is every rect in jsdom.
      Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
      useWorkspaceStore.setState({
        activeEditingContext: 'diagram',
        executeOristudioCpCommand: edits.execute,
        previewOristudioCpCommand: edits.preview,
      });
      const running: Partial<PrivateCpEditorState> = {
        engine: 'running',
        opening: false,
        from: 'start',
        revision: 1,
        past: [],
        future: [],
        examined: null,
        refusal: null,
      };
      editor = fakeCpEditor(running);
      setDocument(contractDocument(8));
      const window: PrivateCpEditor = {
        ...editor,
        getState: editor.getState as PrivateCpEditor['getState'],
        runCommand: kernel.execute,
        previewCommand: kernel.preview,
        undo: async () => false,
        redo: async () => false,
        putPattern: async () => false,
        isChanged: () => false,
        hold: async () => null,
        reopen: async () => false,
        showIn: () => () => {},
        close: async () => {},
      };
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
      leave = [
        registerCpEditorMount(
          () => window,
          () => () => {}
        ),
        installHeldModifierTracker(),
        installAppKeyboardListener({
          getActiveEditingContext: () => 'diagram',
          getSelection: () => selectSelection(useWorkspaceStore.getState()),
          handleMenuAction,
          selectNone: () => undefined,
          getShortcutOverrides: () => useShortcutStore.getState().overrides,
        }),
      ];
      await act(async () => {
        void openCpEditor(request());
        root!.render(
          <TooltipProvider>
            <Window />
          </TooltipProvider>
        );
      });
    },
    unmount() {
      act(() => {
        for (const each of leave) each();
        root?.unmount();
      });
      host?.remove();
      root = host = null;
      leave = [];
      Element.prototype.getBoundingClientRect = measure;
      useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
      localStorage.clear();
    },
    select: ({ lines = [], circles = [] }) =>
      setState({ selection: { ...emptyOristudioCpSelection(), lines, circles } }),
    selectedLines: () => editor.getState().selection.lines,
    setGridSize(size) {
      const { crease_pattern } = pattern();
      const grid = { ...crease_pattern.grid, grid_size: size };
      setDocument({ ...pattern(), crease_pattern: { ...crease_pattern, grid } });
    },
    setSnapToGrid: (on) =>
      setState({ viewOptions: { ...editor.getState().viewOptions, snapToGrid: on } }),
    addCrease(a, b) {
      const { crease_pattern } = pattern();
      const line_segments = [...crease_pattern.line_segments, crease(a, b, 'Red1')];
      setDocument({ ...pattern(), crease_pattern: { ...crease_pattern, line_segments } });
    },
    async armByName(operation) {
      await act(async () => topModalShortcuts()!.cpAction(cpActionByOperation(operation)!.id));
    },
  };
}

const surface = createWindowSurface();
const inHand = () => canvas().activeToolOperationId;
const named = (rows: readonly CpToolContractRow[]) => rows.map((row) => [row.name, row] as const);

afterEach(() => {
  expect(edits.calls, 'what Edit’s store was asked for').toEqual([]);
  surface.unmount();
  act(() => useShortcutStore.getState().resetAllShortcuts());
});

describe('what each tool sends from the crease pattern editor’s window', () => {
  const offered = CP_TOOL_CONTRACT.filter((row) => !row.onlyInEdit);

  it('is asked of every tool but three', () => {
    expect(CP_TOOL_CONTRACT.length - offered.length).toBe(3);
  });

  it.each(named(offered))('%s', (_name, row) => holdToRow(surface, row));
});

describe('the tools that only Edit has', () => {
  const missing = CP_TOOL_CONTRACT.filter((row) => row.onlyInEdit);

  /** Press a key the user gave this tool. */
  async function pressItsKey(operation: OristudioCpOperationId) {
    act(() =>
      useShortcutStore.setState({
        overrides: { [cpActionByOperation(operation)!.id]: [{ key: 'j' }] },
      })
    );
    await pressKey({ key: 'j', code: 'KeyJ' });
  }

  it.each(named(missing))('%s has no button here', async (_name, { tool }) => {
    await surface.mount();
    await expect(pickOnRail(tool)).rejects.toThrow('Expected one button');
    // With every group open.
    await pickOnRail('CircleDrawConcentricTwoCircleSelect');
    expect(queryByRole(toolRail(), 'button', cpActionByOperation(tool)!.label)).toBeNull();
  });

  it.each(named(missing))('%s is taken up by no key', async (_name, { tool }) => {
    await surface.mount();
    await pressItsKey(tool);
    expect(inHand()).toBe('CreaseSelect');
    await pressItsKey('DrawCreaseFree');
    expect(inHand()).toBe('DrawCreaseFree');
    await pressItsKey(tool);
    expect(inHand()).toBe('DrawCreaseFree');
  });

  it('are taken up by no command of the menus', async () => {
    await surface.mount();
    surface.select({ lines: [5], circles: [1] });
    const taken = new Set<string | null | undefined>();
    for (const id of MENU_ACTION_IDS.filter((each) => /^(cp|edit|insert)\./.test(each))) {
      await act(async () => void topModalShortcuts()!.command(id));
      taken.add(inHand());
    }
    // The menus do take up others.
    expect(taken).toContain('ReplaceLineTypeSelect');
    for (const { tool } of missing) expect(taken).not.toContain(tool);
    expect(useWorkspaceStore.getState().oristudioCpActionRequest).toBeNull();
    surface.kernel.take();
  });

  it('are no favourite here, on a phone or off it, when they are the user’s', async () => {
    for (const id of [...cpToolFavoriteIds()]) toggleCpToolFavorite(id);
    for (const { tool } of missing) toggleCpToolFavorite(cpActionByOperation(tool)!.id);
    for (const phone of [false, true]) {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: phone && query === PHONE_MEDIA_QUERY,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
      await surface.mount();
      const buttons = [...document.querySelectorAll<HTMLElement>('button')];
      for (const { tool } of missing) {
        const { label } = cpActionByOperation(tool)!;
        expect(buttons.filter((each) => each.getAttribute('aria-label') === label)).toEqual([]);
      }
      surface.unmount();
    }
    vi.unstubAllGlobals();
  });
});
