import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../../components/ui/Tooltip';
import { DiagramImportDialogHost } from './DiagramImportDialog';
import { useImportDialogStore } from './importDialogStore';

const mocks = vi.hoisted(() => ({
  folder: vi.fn(),
  files: vi.fn(),
  run: vi.fn(),
  target: {} as object,
}));
vi.mock('../../platform/fileService', async (original) => ({
  ...(await original<typeof import('../../platform/fileService')>()),
  getFileService: () => ({ openBinaryFiles: mocks.files }),
  pickImportFolder: mocks.folder,
}));
vi.mock('../../store/workspaceStore/diagramBatchImport', () => ({
  importTarget: () => mocks.target,
}));
vi.mock('./importJob', async (original) => ({
  ...(await original<typeof import('./importJob')>()),
  runImportJob: mocks.run,
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
const file = { name: '1.cp', type: '', size: 1, read: async () => new Uint8Array() };
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((el) => el.textContent === label)!;
/** The switch for fold lines; none where no crease pattern is to be imported. */
const foldLines = () =>
  document.querySelector<HTMLButtonElement>('[role=switch][aria-label="Draw fold lines"]');
/** What the import was run with. */
const ran = () => mocks.run.mock.lastCall![2] as unknown;
beforeEach(async () => {
  vi.clearAllMocks();
  mocks.run.mockReset();
  mocks.target = {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  mocks.folder.mockResolvedValue(vi.fn(async () => [file]));
  mocks.files.mockResolvedValue([file]);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    useImportDialogStore.getState().open();
    root.render(
      <TooltipProvider>
        <DiagramImportDialogHost />
      </TooltipProvider>
    );
  });
});
afterEach(() => {
  act(() => {
    root.unmount();
    useImportDialogStore.getState().close();
  });
  host.remove();
  vi.unstubAllGlobals();
});
it('uses the shared toggle for recursive folder picking and offers the fold limit after selection', async () => {
  const toggle = document.querySelector<HTMLButtonElement>('[role=switch]')!;
  expect(toggle.getAttribute('aria-checked')).toBe('false');
  await act(async () => toggle.click());
  await act(async () => button('Choose folder…').click());
  const list = await mocks.folder.mock.results[0]!.value;
  expect(list).toHaveBeenLastCalledWith(true);
  // A picked folder is listed again as the toggle changes, as a dropped one is.
  await act(async () => toggle.click());
  expect(list).toHaveBeenLastCalledWith(false);
  // How long a fold may take is all there is to set: nothing is laid out in Edit.
  const fields = document.querySelectorAll('input:not([aria-hidden=true])');
  expect([...fields].map((field) => field.ariaLabel)).toEqual(['Max seconds per fold']);
  expect(document.body.textContent).not.toContain('Edit');
  expect(document.body.textContent).not.toContain('Auto');
  expect(document.querySelector('button[title=Reset]')).toBeNull();
  expect(document.querySelector('input[type=checkbox]:not([aria-hidden=true])')).toBeNull();
});
it('ignores Escape while importing; Cancel ends the import and says nothing was added', async () => {
  mocks.run.mockImplementation(
    (_files, _target, _options, signal: AbortSignal) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error())))
  );
  await act(async () => button('Choose files…').click());
  await act(async () => button('Import').click());
  expect(mocks.run).toHaveBeenCalledOnce();
  await act(async () =>
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  );
  // A stray Escape or backdrop click must not throw a long run away.
  expect(document.querySelector('[role=dialog]')).not.toBeNull();
  await act(async () => button('Cancel').click());
  expect(document.querySelector('[role=alert]')?.textContent).toContain('Import cancelled');
  await act(async () => button('Close').click());
  expect(useImportDialogStore.getState().target).toBeNull();
});

it('releases the modal after publication fails so the user can close or retry', async () => {
  mocks.run.mockImplementation(async (_files, _target, _options, _signal, _foldSignal, publish) => {
    publish({ phase: 'placing', done: 1, total: 1, name: '', failures: [], notices: [] });
    throw new Error('The destination changed while importing.');
  });
  await act(async () => button('Choose files…').click());
  await act(async () => button('Import').click());
  expect(document.querySelector('[role=alert]')?.textContent).toContain('The destination changed');
  expect(button('Import').disabled).toBe(false);
  expect(button('Close').disabled).toBe(false);
  await act(async () => button('Close').click());
  expect(document.querySelector('[role=dialog]')).toBeNull();
});

it('says at the end how many steps came with fold lines, where any did', async () => {
  const finish = async (lined: number) => {
    mocks.run.mockImplementation(async (_files, _target, _options, _signal, _folds, publish) =>
      publish({
        phase: 'done',
        done: 1,
        total: 1,
        name: '',
        failures: [],
        notices: [],
        added: 205,
        lined,
      })
    );
    await act(async () => button('Choose files…').click());
    await act(async () => button('Import').click());
    return document.querySelector('[role=status]')?.textContent;
  };
  expect(await finish(137)).toBe('Steps added: 205Steps with fold lines: 137');
  await act(async () => {
    useImportDialogStore.getState().close();
  });
  await act(async () => useImportDialogStore.getState().open());
  expect(await finish(0)).toBe('Steps added: 205');
});

it('draws fold lines unless they are switched off, however the last import had them', async () => {
  await act(async () => button('Choose files…').click());
  expect(foldLines()!.getAttribute('aria-checked')).toBe('true');
  await act(async () => button('Import').click());
  expect(ran()).toEqual({ foldTimeoutMs: 5000, foldLines: true });
  await act(async () => foldLines()!.click());
  await act(async () => button('Import').click());
  expect(ran()).toEqual({ foldTimeoutMs: 5000, foldLines: false });

  await act(async () => useImportDialogStore.getState().close());
  await act(async () => useImportDialogStore.getState().open([file]));
  expect(foldLines()!.getAttribute('aria-checked')).toBe('true');
});

it('starts without fold lines in a diagram that has them switched off', async () => {
  await act(async () => useImportDialogStore.getState().close());
  mocks.target = { diagram: { foldLines: { on: false, steps: {} } } };
  await act(async () => useImportDialogStore.getState().open([file]));
  expect(foldLines()!.getAttribute('aria-checked')).toBe('false');
});

it('says nothing of fold lines where only pictures are imported', async () => {
  mocks.files.mockResolvedValue([{ ...file, name: '1.png' }]);
  await act(async () => button('Choose files…').click());
  expect(foldLines()).toBeNull();
  await act(async () => button('Import').click());
  expect(ran()).toEqual({ foldTimeoutMs: 5000, foldLines: null });
});
