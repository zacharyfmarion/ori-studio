import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OristudioCpCommandPayload } from '../../engine/oristudioCpTypes';
import { installAppKeyboardListener } from '../../lib/appKeyboard';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { creaseFoldMagnitudeDegrees } from '../../lib/foldAngle';
import { cpActionByOperation } from '../../lib/oristudioCpActions';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { selectSelection } from '../../store/workspaceStore/designTabs';
import { loadOristudioCpDocumentFromText } from '../../store/workspaceStore/oristudioCpRuntime';
import { TooltipProvider } from '../ui/Tooltip';
import { CreasePatternPanel } from './CreasePatternPanel';

/**
 * The tools whose value is picked in their window, from the keypress to the real
 * kernel: the key opens the window, and only a value picked there edits creases.
 * Skipped when the wasm bridge has not been built; CI builds it first.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WASM = resolve(process.cwd(), 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');
type CpWasm = typeof import('../../generated/oristudio-cp-wasm/oristudio_cp_wasm');

const kernel = vi.hoisted(() => ({ client: null as unknown }));

vi.mock('../../engines/engineHost', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../engines/engineHost')>();
  return {
    ...actual,
    connectEngine: async () => kernel.client,
    isEngineConnected: () => kernel.client !== null,
  };
});

/** The parts of the worker's API that loading a pattern and running a command reach. */
function inProcessClient(wasm: CpWasm) {
  return {
    operationDescriptors: async () => wasm.cp_operation_descriptors(),
    loadCp: async (text: string, title = '') => wasm.load_cp(text, title),
    documentGeometry: async (handle: number) => wasm.document_geometry(handle),
    summary: async (handle: number) => wasm.document_summary(handle),
    sheetIndex: async (handle: number) => wasm.sheet_index(handle),
    executeCommand: async (
      handle: number,
      operationId: OristudioCpOperationId,
      payload: OristudioCpCommandPayload = {}
    ) => wasm.execute_cp_command(handle, operationId, payload),
    freeDocument: async (handle: number) => wasm.free_document(handle),
  };
}

const state = () => useWorkspaceStore.getState();
const angle = () =>
  creaseFoldMagnitudeDegrees(state().oristudioCpDocument!.document.crease_pattern.line_segments[0]);

/** Run `gesture`, then wait until any command it started has landed. */
async function settled(gesture: () => unknown): Promise<void> {
  await act(async () => {
    await gesture();
    await new Promise((done) => setTimeout(done, 50));
  });
}

const run = (operation: OristudioCpOperationId, payload: OristudioCpCommandPayload) =>
  settled(() => state().executeOristudioCpCommand(operation, payload));

const keyDown = (target: EventTarget, init: KeyboardEventInit) =>
  settled(() =>
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  );

const pressShiftF = () => keyDown(document, { key: 'F', code: 'KeyF', shiftKey: true });

const toolWindow = () => document.querySelector('[aria-label="Crease pattern tool options"]');
const degreesField = () => document.querySelector<HTMLInputElement>('input[aria-label="Degrees"]')!;
const preset = (description: string) =>
  document.querySelector<HTMLButtonElement>(`button[aria-label="${description}"]`)!;

const measure = Element.prototype.getBoundingClientRect;
let root: Root | null = null;
let container: HTMLDivElement | null = null;
let uninstall: (() => void) | null = null;

/** Edit, with these creases selected, nothing to undo and the keyboard listening. */
function mount(lines: number[]): void {
  useWorkspaceStore.setState({
    oristudioCpSelection: { ...emptyOristudioCpSelection(), lines },
    oristudioCpHistoryPast: [],
    oristudioCpHistoryFuture: [],
    oristudioCpError: null,
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      <TooltipProvider>
        <CreasePatternPanel />
      </TooltipProvider>
    )
  );
  uninstall = installAppKeyboardListener({
    getActiveEditingContext: () => 'crease-pattern',
    getSelection: () => selectSelection(useWorkspaceStore.getState()),
    handleMenuAction: () => undefined,
    selectNone: () => undefined,
  });
}

describe.skipIf(!existsSync(WASM))('a tool whose window sets the value, picked by its key', () => {
  beforeAll(async () => {
    const wasm = await import('../../generated/oristudio-cp-wasm/oristudio_cp_wasm');
    wasm.initSync({ module: readFileSync(WASM) });
    kernel.client = inProcessClient(wasm);
  });

  beforeEach(async () => {
    // The tool window will not open on a 0x0 rect, which is every rect in jsdom.
    Element.prototype.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: 800,
        bottom: 600,
        width: 800,
        height: 600,
      }) as DOMRect;
    useWorkspaceStore.setState({
      activePanelId: 'crease-pattern',
      oristudioCpActiveToolId: null,
      oristudioCpDocument: await loadOristudioCpDocumentFromText('2 -100 0 100 0\n', {
        format: 'cp',
        filename: 'crease.cp',
      }),
    });
    await run('CreaseSetFoldAngle', { line_ids: [1], fold_magnitude_degrees: 90 });
    expect(angle()).toBe(90);
  });

  afterEach(() => {
    uninstall?.();
    act(() => root?.unmount());
    container?.remove();
    uninstall = root = container = null;
    Element.prototype.getBoundingClientRect = measure;
  });

  it('Shift+F shows the selected crease’s angle and leaves the pattern alone', async () => {
    mount([1]);
    const before = state().oristudioCpDocument;

    await pressShiftF();

    expect(toolWindow()?.textContent).toContain('Set fold angle');
    expect(degreesField().value).toBe('90');
    expect(state().oristudioCpDocument).toBe(before);
    expect(state().oristudioCpHistoryPast).toEqual([]);
  });

  it('a preset and a typed angle in that window each make one edit', async () => {
    mount([1]);
    await pressShiftF();

    await settled(() => preset('Full fold (classic)').click());
    expect(angle()).toBe(180);
    expect(state().oristudioCpHistoryPast).toHaveLength(1);

    const field = degreesField();
    await settled(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, '45');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await keyDown(field, { key: 'Enter' });
    expect(angle()).toBe(45);
    expect(state().oristudioCpHistoryPast).toHaveLength(2);
  });

  it('Shift+F with nothing selected opens the window without an error', async () => {
    mount([]);

    await pressShiftF();

    expect(toolWindow()?.textContent).toContain('Set fold angle');
    expect(state().oristudioCpError).toBeNull();
    expect(state().oristudioCpHistoryPast).toEqual([]);
  });

  it('the fold direction hint waits for a direction too', async () => {
    await run('CreaseMakeUnassigned', { line_ids: [1] });
    mount([1]);
    const before = state().oristudioCpDocument;

    // It has no key by default; a request by name takes the same path.
    await settled(() => state().requestOristudioCpAction('CreaseSetDirectionHint'));

    expect(state().oristudioCpActiveToolId).toBe(cpActionByOperation('CreaseSetDirectionHint')?.id);
    expect(toolWindow()?.textContent).toContain('Set fold direction hint');
    expect(state().oristudioCpError).toBeNull();
    expect(state().oristudioCpDocument).toBe(before);
    expect(state().oristudioCpHistoryPast).toEqual([]);
  });
});
