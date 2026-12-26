import { unzipSync } from 'fflate';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initialFoldReaderState, withFoldCursor } from '../../../fold/document/foldReaderState';
import { sequenceOf, step, valleyAt } from '../../../fold/document/foldSequence.fixtures';
import type { FoldSequenceDocument } from '../../../fold/document/foldSequenceDocument';
import type { FoldEngineCalls } from '../../../fold/engine/foldEngineCalls';
import type { FoldScene } from '../../../fold/engine/foldEngineWire';
import type { FoldFilePicture } from '../../../fold/io/foldFilePicture';
import { createFoldSession, type FoldSession } from '../../../fold/session/foldSession';
import {
  fakeFoldEngine,
  inProcessFoldRuntime,
  memoryFoldDocument,
} from '../../../fold/session/foldSession.fixtures';
import type { FileService } from '../../../platform/fileService';
import { useFoldExportUiStore, type FoldExportTab } from '../../../store/foldExportUiStore';
import { useSettingsStore } from '../../../store/settingsStore';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { accessibleName, allByRole, byRole } from '../../../test/roleQueries';
import { TooltipProvider } from '../../ui/Tooltip';
import type { FoldVideoSubject } from '../video/FoldVideoExportPage';
import { FoldExportModal } from './FoldExportModal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { app, offer, service, foldFilePicture, track, reportError, toastSuccess } = vi.hoisted(
  () => ({
    app: { session: null as FoldSession | null },
    offer: { exports: [] as FoldExportTab[] },
    service: { saveTextFile: vi.fn(), saveBinaryFile: vi.fn() },
    foldFilePicture: vi.fn(),
    track: vi.fn(),
    reportError: vi.fn(),
    toastSuccess: vi.fn(),
  })
);
vi.mock('../../../store/workspaceStore/foldSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../store/workspaceStore/foldSession')>()),
  foldSession: () => app.session!,
}));
// Every export on offer, also while the app holds some back.
vi.mock('../../../store/foldExportUiStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../store/foldExportUiStore')>()),
  get FOLD_EXPORTS_ON_OFFER() {
    return offer.exports;
  },
}));
vi.mock('../../../platform/fileService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../platform/fileService')>()),
  getFileService: () => service as unknown as FileService,
}));
vi.mock('../../../fold/io/foldFilePicture', () => ({ foldFilePicture }));
vi.mock('../../../monitoring', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../monitoring')>()),
  reportError,
}));
vi.mock('../../../analytics/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../analytics/runtime')>()),
  track,
}));
vi.mock('sonner', () => ({ toast: { success: toastSuccess, error: vi.fn() } }));
// Its own tests are `FoldVideoExportPage.test.tsx`.
vi.mock('../video/FoldVideoExportPage', async () => {
  const { PreviewDialogPage } = await import('../../ui/PreviewDialog');
  return {
    FoldVideoExportPage: ({ active, close }: { active: boolean; close: () => void }) => (
      <PreviewDialogPage
        active={active}
        onClose={close}
        onSubmit={() => undefined}
        busy={false}
        preview={<p>The video</p>}
        options={null}
        footer={null}
      />
    ),
  };
});

const PICTURE: FoldFilePicture = {
  pattern: 'data:image/svg+xml,pattern',
  model: 'data:image/svg+xml,model',
};

/** a → b (a turn) → c: two steps that fold. */
const CRANE = sequenceOf([
  step('a', null, valleyAt(0.5)),
  step('b', 'a', { kind: 'turn', axis: 'vertical' }),
  step('c', 'b', valleyAt(0.25)),
]);

let host: HTMLDivElement;
let root: Root;
/** What the engine answers the FOLD export. */
let exportFold: ReturnType<typeof vi.fn<() => unknown>>;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  offer.exports = ['video', 'steps', 'fold'];
  exportFold = vi.fn(() => ({ status: 'ok', text: '{"frames":4}' }));
  foldFilePicture.mockReset().mockResolvedValue(PICTURE);
  const saved = async ({ suggestedName }: { suggestedName: string }) => ({
    name: suggestedName,
    path: null,
  });
  service.saveTextFile.mockReset().mockImplementation(saved);
  service.saveBinaryFile.mockReset().mockImplementation(saved);
  for (const mock of [track, reportError, toastSuccess]) mock.mockClear();
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  useWorkspaceStore.setState({ workspaceTitle: 'Crane', foldSequences: [], foldLoadId: 3 });
  useFoldExportUiStore.setState({ request: null, held: false });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  app.session?.dispose();
  app.session = null;
  host.remove();
  vi.unstubAllGlobals();
});

/** The window over `document`, the reader at `cursor`. */
async function open(
  tab?: FoldExportTab,
  { document = CRANE, cursor = 'c', scope = 'all' as 'all' | 'this' } = {} as {
    document?: FoldSequenceDocument;
    cursor?: string | null;
    scope?: 'all' | 'this';
  }
): Promise<void> {
  app.session = createFoldSession({
    document: memoryFoldDocument({
      held: { document, readOnlyRaw: null },
      reader: withFoldCursor(initialFoldReaderState(document.id), document, cursor),
    }),
    runtime: inProcessFoldRuntime(
      () =>
        Object.assign(fakeFoldEngine(), {
          exportFold,
          scene: () => ({ creases: [] }) as unknown as FoldScene,
        }) as FoldEngineCalls
    ),
  });
  act(() => useFoldExportUiStore.getState().open({ returnFocus: null, loadId: 3, tab, scope }));
  act(() =>
    root.render(
      <TooltipProvider>
        <FoldExportModal video={{} as FoldVideoSubject} />
      </TooltipProvider>
    )
  );
  await settle();
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  });
const isOpen = () => useFoldExportUiStore.getState().request !== null;
const tab = (name: string) => byRole(host, 'tab', name) as HTMLButtonElement;
const shownTab = () => host.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
async function choose(name: string): Promise<void> {
  await act(async () => {
    tab(name).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  });
  await settle();
}
/** The page on show; another tab's stays behind it. */
const page = () => host.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])')!;
const button = (name: string) =>
  [...page().querySelectorAll('button')].find((each) => each.textContent === name)!;
const exportButton = () => page().querySelector<HTMLButtonElement>('button[type="submit"]')!;
const alert = () => page().querySelector('[role="alert"]')?.textContent ?? null;
async function press(control: HTMLElement): Promise<void> {
  await act(async () => control.click());
  await settle();
}

describe('Fold’s export window', () => {
  it('opens on the video, beside the step files and the FOLD file, which wait to be looked at', async () => {
    await open();
    expect(byRole(document, 'dialog', 'Export sequence')).toBeDefined();
    expect(allByRole(host, 'tab').map(accessibleName)).toEqual(['Video', 'Step files', 'FOLD']);
    expect(shownTab()).toBe('Video');
    expect(page().textContent).toContain('The video');
    expect(host.querySelectorAll('[role="tabpanel"]')).toHaveLength(1);
    expect(foldFilePicture).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });

  it('opens on the tab it is asked for, and turns to another asked for while it is open', async () => {
    await open('fold');
    expect(shownTab()).toBe('FOLD');
    act(() => useFoldExportUiStore.getState().open({ returnFocus: null, loadId: 3, tab: 'steps' }));
    await settle();
    expect(shownTab()).toBe('Step files');
    await press(button('Cancel'));
    expect(isOpen()).toBe(false);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it('has a tab only for what is on offer, and none for one alone', async () => {
    offer.exports = ['video', 'fold'];
    await open();
    expect(allByRole(host, 'tab').map(accessibleName)).toEqual(['Video', 'FOLD']);
    offer.exports = ['video'];
    await open();
    expect(allByRole(host, 'tab')).toEqual([]);
    expect(byRole(document, 'dialog', 'Export sequence').textContent).toContain('The video');
  });

  it('has no step files of a sequence that only turns the paper', async () => {
    await open(undefined, {
      document: sequenceOf([step('t', null, { kind: 'turn', axis: 'vertical' })]),
      cursor: 't',
    });
    expect(allByRole(host, 'tab').map(accessibleName)).toEqual(['Video', 'FOLD']);
  });

  it('goes with the sequence it was opened on', async () => {
    await open();
    act(() => useWorkspaceStore.setState({ foldLoadId: 4 }));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(isOpen()).toBe(false);
  });
});

describe('› Step files', () => {
  it('draws every step, and writes them into one ZIP named after the sequence', async () => {
    await open('steps');
    expect(page().textContent).toContain('A picture of each step, for a layout of your own.');
    expect(page().textContent).toContain('Crane-steps.zip');
    expect(track).toHaveBeenCalledExactlyOnceWith('paper export opened', {
      surface: 'fold',
      scope: 'all',
    });
    await press(exportButton());
    const { bytes, suggestedName } = service.saveBinaryFile.mock.calls[0]![0];
    expect(suggestedName).toBe('Crane-steps.zip');
    expect(Object.keys(unzipSync(bytes))).toEqual(['1-step-1.svg', '2-step-2.svg']);
    expect(isOpen()).toBe(false);
  });

  it('starts on the step on screen where that was asked for', async () => {
    await open('steps', { cursor: 'c', scope: 'this' });
    expect(button('This step').getAttribute('aria-pressed')).toBe('true');
    expect(page().textContent).toContain('Crane-step-2.svg');
  });

  it('cannot choose the step on screen where that is the flat sheet, and says why', async () => {
    await open('steps', { cursor: null, scope: 'this' });
    expect(button('This step').getAttribute('aria-disabled')).toBe('true');
    expect(button('All steps').getAttribute('aria-pressed')).toBe('true');
    expect(page().textContent).toContain(
      'The flat sheet is on screen. Go to a step to export it alone.'
    );
  });

  it('keeps its choices while another tab is looked at', async () => {
    await open('steps');
    await press(button('PNG'));
    await choose('FOLD');
    await choose('Step files');
    expect(button('PNG').getAttribute('aria-pressed')).toBe('true');
    expect(track.mock.calls.filter(([event]) => event === 'paper export opened')).toHaveLength(1);
  });
});

describe('› FOLD', () => {
  it('shows the finished model and its pattern, and saves every step in one file', async () => {
    await open('fold');
    expect([...page().querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
      PICTURE.pattern,
      PICTURE.model,
    ]);
    const { textContent } = page();
    expect(textContent).toContain('Every step in one file, starting from the flat sheet.');
    expect(textContent).toContain('2 steps · 1 file');
    expect(textContent).toContain('Crane.fold');
    expect(exportButton().textContent).toBe('Export FOLD');

    await press(exportButton());
    expect(service.saveTextFile).toHaveBeenCalledExactlyOnceWith({
      title: 'Export sequence',
      contents: '{"frames":4}',
      suggestedName: 'Crane.fold',
      extensions: ['fold'],
    });
    expect(toastSuccess).toHaveBeenCalledExactlyOnceWith('Exported Crane.fold');
    expect(track).toHaveBeenCalledExactlyOnceWith('fold sequence exported', {
      step_count_bucket: '<=5',
    });
    expect(isOpen()).toBe(false);
  });

  it('does not wait for the picture, which may not come', async () => {
    foldFilePicture.mockReturnValue(new Promise(() => {}));
    await open('fold');
    expect(document.activeElement).toBe(exportButton());
    expect(exportButton().disabled).toBe(false);

    act(() =>
      useFoldExportUiStore.getState().closeRequest(useFoldExportUiStore.getState().request!.id)
    );
    foldFilePicture.mockRejectedValue(new Error('The engine stopped.'));
    await open('fold');
    expect(page().textContent).toContain('Couldn’t draw the preview.');
    expect(reportError).toHaveBeenCalledExactlyOnceWith(expect.any(Error), {
      surface: 'fold:export-preview',
    });
    expect(exportButton().disabled).toBe(false);
  });

  it('stays, uncounted, when the save dialog is dismissed', async () => {
    service.saveTextFile.mockResolvedValueOnce(null);
    await open('fold');
    await press(exportButton());
    expect(isOpen()).toBe(true);
    expect(track).not.toHaveBeenCalled();
    expect(exportButton().disabled).toBe(false);
  });

  it('says why a file was not made, or not saved, until the next try', async () => {
    exportFold.mockReturnValueOnce({
      status: 'refused',
      refusal: { code: 'fold_export_too_large' },
      fixes: [],
      faces: [],
      vertices: [],
    });
    await open('fold');
    await press(exportButton());
    expect(alert()).toBe('This sequence is too large to export as one FOLD file.');
    expect(reportError).not.toHaveBeenCalled();
    expect(service.saveTextFile).not.toHaveBeenCalled();

    service.saveTextFile.mockRejectedValueOnce(new Error('The disk is full.'));
    await press(exportButton());
    expect(alert()).toBe('Couldn’t export: The disk is full.');
    expect(reportError).toHaveBeenCalledExactlyOnceWith(expect.any(Error), {
      surface: 'fold:export',
    });
    await press(exportButton());
    expect(isOpen()).toBe(false);
  });

  it('holds its tab while the file is made and saved, and offers none that was closed on', async () => {
    let save: (saved: { name: string; path: null } | null) => void = () => {};
    service.saveTextFile.mockImplementation(() => new Promise((resolve) => (save = resolve)));
    await open('fold');
    await press(exportButton());
    expect(tab('Video').disabled).toBe(true);
    expect(button('Cancel').disabled).toBe(true);
    await act(async () => save(null));
    expect(tab('Video').disabled).toBe(false);

    // Closed before the engine has answered.
    service.saveTextFile.mockClear();
    act(() => exportButton().click());
    expect(button('Cancel').disabled).toBe(false);
    act(() => button('Cancel').click());
    expect(isOpen()).toBe(false);
    await settle();
    expect(service.saveTextFile).not.toHaveBeenCalled();
  });
});
