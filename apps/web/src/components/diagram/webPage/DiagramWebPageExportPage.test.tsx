import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sceneStep } from '../../../diagram/annotate/pictureSnap.fixtures';
import { createDiagram, createTurn } from '../../../diagram/document/diagramDocument';
import { DEFAULT_DIAGRAM_EXPORT_SETTINGS } from '../../../diagram/export/diagramExportSettings';
import { STRIP_PATTERNS } from '../../../diagram/webPage/page/diagramPage.testSupport';
import { COVER } from '../../../diagram/webPage/page/pageData';
import { unpackPage } from '../../../diagram/webPage/page/pagePack';
import { previewAsked } from '../../../diagram/webPage/page/pagePreview';
import { recordedStrip } from '../../../diagram/player/recordedDiagram.testSupport';
import type { DiagramReading } from '../../../diagram/webPage/readDiagram';
import { fileHead, pageBody } from '../../../diagram/webPage/webPageFile';
import type { WebPageServices } from '../../../diagram/webPage/webPageServices';
import { builtInPaperPreset } from '../../../lib/paper/paperPresets';
import { face, SQUARE } from '../../../lib/paper/paperScene.fixtures';
import type { FileService } from '../../../platform/fileService';
import { useSettingsStore } from '../../../store/settingsStore';
import { allByRole, byRole, queryByRole } from '../../../test/roleQueries';
import { PreviewDialogFrame } from '../../ui/PreviewDialog';
import { TooltipProvider } from '../../ui/Tooltip';
import { DiagramWebPageExportPage } from './DiagramWebPageExportPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { track, toastSuccess, reportError, openUrl } = vi.hoisted(() => ({
  track: vi.fn(),
  toastSuccess: vi.fn(),
  reportError: vi.fn(),
  openUrl: vi.fn(async () => undefined),
}));
vi.mock('../../../monitoring', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../monitoring')>()),
  reportError,
}));
vi.mock('../../../analytics/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../analytics/runtime')>()),
  track,
}));
vi.mock('sonner', () => ({ toast: { success: toastSuccess, error: vi.fn() } }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl }));
// What a step is drawn as is the recorder's (`recordDiagram.test.ts`).
vi.mock('../../../diagram/webPage/recordDrawing', () => ({ recordDrawing: async () => null }));

/** Steps 1 to 4, with a turn after the first; the first two have crease patterns. */
function strip(): DiagramReading {
  const { script, steps } = recordedStrip();
  return {
    script,
    steps: steps.map(({ read, folds, apart, spread, isTurn }, k) => ({
      entry: isTurn
        ? { ...createTurn({ kind: 'turn-over', axis: 'vertical' }), id: `step-${k}` }
        : { ...sceneStep([face([SQUARE])]), id: `step-${k}` },
      ...{ read: { ...read, pattern: STRIP_PATTERNS[k] }, folds, apart, spread },
      opens: null,
      footings: null,
    })),
  };
}

const withoutPatterns = (reading: DiagramReading): DiagramReading => ({
  ...reading,
  steps: reading.steps.map(({ read, ...step }) => ({
    ...step,
    read: { ...read, pattern: undefined },
  })),
});

interface Reading {
  tell: (share: number) => void;
  resolve: (reading: DiagramReading) => void;
  reject: (cause: Error) => void;
}

let host: HTMLDivElement;
let root: Root;
let readings: Reading[];
let services: WebPageServices;
const saveBinaryFile = vi.fn();
const loadPage = vi.fn<WebPageServices['loadPage']>();
const close = vi.fn();

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
});

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  useSettingsStore.setState({ diagramExport: DEFAULT_DIAGRAM_EXPORT_SETTINGS });
  readings = [];
  services = {
    document: createDiagram({ title: 'Strip' }),
    read: (_signal, tell) =>
      new Promise((resolve, reject) => readings.push({ tell, resolve, reject })),
    loadPage,
    write: async (page, script) => {
      const body = pageBody(page);
      return { file: new Blob([fileHead(page, script), body]), body };
    },
    fileService: () => ({ saveBinaryFile }) as unknown as FileService,
  };
  saveBinaryFile.mockImplementation(async ({ suggestedName }: { suggestedName: string }) => ({
    name: suggestedName,
    path: null,
  }));
  loadPage.mockImplementation(async () => ({
    script: 'run()',
    scriptHash: 'sha256-abc=',
    scriptUrl: 'blob:http://localhost/page',
    style: 'p { color: red }',
  }));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const tick = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
/** Goes on until it holds. */
async function until(holds: () => boolean) {
  for (let tries = 0; tries < 200; tries += 1) {
    if (holds()) return;
    await tick();
  }
  throw new Error(`It did not come to that; the dialog says: ${host.textContent}`);
}

const button = (name: string) => byRole(host, 'button', name);
const exportButton = () => button('Export web page');
const canExport = () => exportButton().getAttribute('aria-disabled') === null;
const alert = () => host.querySelector('[role="alert"]')?.textContent;
const field = (name: string) =>
  [...host.querySelectorAll('label')].find((label) => label.textContent === name)!
    .control as HTMLInputElement;
const press = (element: HTMLElement) => act(async () => element.click());
const isLoading = () => host.querySelector('[data-picture-loading]') !== null;
/** The one frame there is, once the page in it has loaded. */
const frame = () => host.querySelector<HTMLIFrameElement>('iframe:not([data-coming])')!;
const ready = () =>
  until(() => canExport() && host.querySelectorAll('iframe').length === 1 && frame() !== null);

function render() {
  act(() =>
    root.render(
      <TooltipProvider>
        <PreviewDialogFrame title="Export diagram" icon={null} returnFocus={null}>
          <DiagramWebPageExportPage active close={close} servicesOf={() => services} />
        </PreviewDialogFrame>
      </TooltipProvider>
    )
  );
}

async function open(reading = strip()) {
  render();
  await act(async () => readings.at(-1)!.resolve(reading));
  await ready();
}

/** What has been saved last. */
function saved() {
  const { bytes, ...options } = saveBinaryFile.mock.calls.at(-1)![0] as { bytes: Uint8Array };
  const page = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'text/html');
  return { options, page, data: unpackPage(page.querySelector('[data-packed]')!.textContent!) };
}

/** Goes to a place in the page on show, as its reader does. */
function go(place: string, hasPattern = false) {
  const { body } = frame().contentDocument!;
  const shown = body.querySelector<HTMLElement>('[data-place]') ?? document.createElement('div');
  shown.dataset.place = place;
  shown.toggleAttribute('data-pattern', hasPattern);
  body.append(shown);
}
// jsdom loads no page from `srcdoc`.
const opensAt = () => previewAsked(new DOMParser().parseFromString(frame().srcdoc, 'text/html'));

async function commit(name: string, value: string) {
  const input = field(name);
  await act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => input.blur());
}

async function choosePaperStyle(name: string) {
  const enter = (element: HTMLElement) =>
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  act(() => void enter(byRole(host, 'combobox', 'Paper style')));
  await act(async () => void enter(byRole(document, 'option', name)));
}

describe('the Web page tab', () => {
  it('says how far the page is, shows it, and saves it under the diagram’s title', async () => {
    render();
    const progress = () => Number(byRole(host, 'progressbar', 'Making the page').ariaValueNow);
    expect(progress()).toBe(0);
    expect(canExport()).toBe(false);
    act(() => readings[0]!.tell(0.5));
    expect(progress()).toBe(37);
    await act(async () => readings[0]!.resolve(strip()));
    await ready();
    expect(queryByRole(host, 'progressbar', 'Making the page')).toBeNull();
    expect(frame().title).toBe('Export preview');
    expect(opensAt()).toEqual({ place: COVER, hasPattern: false });
    expect(host.textContent).toMatch(/Strip\.html · \d+ KB/);

    await press(exportButton());
    const { options, page, data } = saved();
    expect(options).toMatchObject({
      suggestedName: 'Strip.html',
      extensions: ['html'],
      mimeType: 'text/html',
    });
    expect(page.querySelector('head script')!.textContent).toBe('run()');
    expect(previewAsked(page)).toBeNull();
    expect(data.diagram.steps).toHaveLength(5);
    expect(data.diagram.patterns!.steps.filter(Boolean)).toHaveLength(2);
    expect(track).toHaveBeenCalledWith('diagram web page exported', {
      scope: 'all',
      pattern: 'on',
      style: 'diagram',
      style_changed: 'no',
      step_count_bucket: '<=5',
      size_kb_bucket: '<=500',
    });
    expect(useSettingsStore.getState().diagramExport.kind).toBe('web-page');
    expect(toastSuccess).toHaveBeenCalledWith('Exported Strip.html');
    expect(close).toHaveBeenCalledOnce();
    expect(readings).toHaveLength(1);
  });

  it('has its spinner until the page has opened, and not only until it is made', async () => {
    const shows = () => ({ spinner: isLoading(), page: frame() !== null });
    const hold = (event: Event) => event.stopImmediatePropagation();
    host.addEventListener('load', hold, true);
    render();
    expect(shows()).toEqual({ spinner: true, page: false });
    await act(async () => readings[0]!.resolve(strip()));
    await until(canExport);
    expect(shows()).toEqual({ spinner: true, page: false });
    host.removeEventListener('load', hold, true);
    await act(async () => host.querySelector('iframe')!.dispatchEvent(new Event('load')));
    expect(shows()).toEqual({ spinner: false, page: true });
  });

  it('has the steps that are asked for, from a number through another', async () => {
    await open();
    await press(button('Some steps'));
    expect([field('From step').value, field('To step').value]).toEqual(['1', '4']);
    await commit('From step', '2');
    await commit('To step', '3');
    await ready();
    await press(exportButton());
    const { options, data } = saved();
    expect(options).toMatchObject({ suggestedName: 'Strip-steps-2-3.html' });
    // Without the turn that comes before the second.
    expect(data.diagram.script.steps.map(({ number }) => number)).toEqual([2, 3]);
    expect(track).toHaveBeenCalledWith(
      'diagram web page exported',
      expect.objectContaining({ scope: 'some', step_count_bucket: '<=5' })
    );
  });

  it('leaves the crease patterns out where its author does, says what that is worth, and remembers it', async () => {
    await open();
    expect(host.textContent).not.toContain('Someone could still');
    await press(byRole(host, 'switch', 'Crease pattern'));
    expect(host.textContent).toContain('Someone could still work it out from the file.');
    await ready();
    await press(exportButton());
    expect(saved().data.diagram.patterns).toBeNull();
    expect(useSettingsStore.getState().diagramExport.creasePatterns).toBe(false);
    expect(track).toHaveBeenCalledWith(
      'diagram web page exported',
      expect.objectContaining({ pattern: 'off' })
    );
    expect(readings).toHaveLength(1);
  });

  it('asks nothing of crease patterns for a diagram without one', async () => {
    // Left out of another diagram before.
    useSettingsStore.setState({
      diagramExport: { ...DEFAULT_DIAGRAM_EXPORT_SETTINGS, creasePatterns: false },
    });
    await open(withoutPatterns(strip()));
    expect(queryByRole(host, 'switch', 'Crease pattern')).toBeNull();
    await press(exportButton());
    expect(track).toHaveBeenCalledWith(
      'diagram web page exported',
      expect.objectContaining({ pattern: 'none' })
    );
  });

  it('is drawn in the paper style that is chosen for it', async () => {
    await open();
    await choosePaperStyle('Default');
    await ready();
    await press(exportButton());
    expect(saved().data.diagram.style).toEqual(builtInPaperPreset('default').style);
    expect(track).toHaveBeenCalledWith(
      'diagram web page exported',
      expect.objectContaining({ style: 'default', style_changed: 'yes' })
    );
  });

  it('opens each page at the step that showed, and at the cover where it does not have that', async () => {
    await open();
    go('3', true);
    await choosePaperStyle('Default');
    await ready();
    expect(opensAt()).toEqual({ place: 3, hasPattern: true });
    await press(button('Some steps'));
    await ready();
    go('3', true);
    await commit('From step', '2');
    await ready();
    // The third step, now the second.
    expect(opensAt()).toEqual({ place: 1, hasPattern: true });
    go('1');
    await commit('To step', '2');
    await ready();
    expect(opensAt()).toEqual({ place: COVER, hasPattern: false });
  });

  it('shows the crease patterns as they are put in', async () => {
    useSettingsStore.setState({
      diagramExport: { ...DEFAULT_DIAGRAM_EXPORT_SETTINGS, creasePatterns: false },
    });
    await open();
    go('2');
    await press(byRole(host, 'switch', 'Crease pattern'));
    await ready();
    expect(opensAt()).toEqual({ place: 2, hasPattern: true });
  });

  it('is a phone’s or a computer’s page without another being made', async () => {
    await open();
    const width = () => frame().parentElement!.style.getPropertyValue('--width');
    expect(width()).toBe('1200px');
    const shown = frame();
    await press(button('Phone'));
    expect(width()).toBe('390px');
    expect(frame()).toBe(shown);
  });

  it('closes on Escape from inside the page, but for one that the page used', async () => {
    await open();
    const escape = () => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      const page = frame().contentDocument!;
      act(() => void page.dispatchEvent(event));
    };
    const use = (event: Event) => event.preventDefault();
    const page = frame().contentDocument!;
    page.addEventListener('keydown', use, true);
    escape();
    expect(close).not.toHaveBeenCalled();
    page.removeEventListener('keydown', use, true);
    escape();
    expect(close).toHaveBeenCalledOnce();
    expect(track).toHaveBeenCalledWith('diagram web page export dismissed', { last_save: 'none' });
  });

  it('opens the page’s links as the app’s own: on the desktop, in the browser', async () => {
    await open();
    const page = frame().contentDocument!;
    const link = page.createElement('a');
    link.href = 'https://oristudio.dev/';
    const words = link.appendChild(page.createElement('b'));
    page.body.append(link);
    const isLeftToBrowser = (type: string, button: number) =>
      words.dispatchEvent(new MouseEvent(type, { button, bubbles: true, cancelable: true }));
    // jsdom would follow it.
    page.defaultView!.addEventListener('click', (event) => event.preventDefault());

    expect(isLeftToBrowser('auxclick', 1)).toBe(true);
    expect(openUrl).not.toHaveBeenCalled();

    vi.stubGlobal('__TAURI_INTERNALS__', {});
    expect(isLeftToBrowser('auxclick', 1)).toBe(false);
    await until(() => openUrl.mock.calls.length === 1);
    expect(isLeftToBrowser('click', 0)).toBe(false);
    await until(() => openUrl.mock.calls.length === 2);
    expect(openUrl.mock.calls).toEqual([['https://oristudio.dev/'], ['https://oristudio.dev/']]);
    page.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await tick();
    expect(openUrl).toHaveBeenCalledTimes(2);
  });

  it('says that there is nothing to export, of the diagram or of the steps asked for', async () => {
    const reading = strip();
    const gap: DiagramReading = {
      ...reading,
      // The third step is not there.
      script: { ...reading.script, steps: reading.script.steps.filter((_, k) => k !== 3) },
      steps: reading.steps.filter((_, k) => k !== 3),
    };
    await open(gap);
    await press(button('Some steps'));
    await commit('From step', '3');
    await commit('To step', '3');
    await until(() => alert() === 'None of these steps has a picture.');
    expect(canExport()).toBe(false);
    await commit('To step', '4');
    await ready();
    expect(alert()).toBeUndefined();

    act(() => root.render(null));
    render();
    // Turns alone are no more of a model than no steps are.
    const turns = {
      script: { ...reading.script, steps: [reading.script.steps[1]!] },
      steps: [reading.steps[1]!],
    };
    await act(async () => readings.at(-1)!.resolve(turns));
    expect(alert()).toBe('No step has a picture yet: there is nothing to export.');
    expect(canExport()).toBe(false);
    expect(queryByRole(host, 'progressbar', 'Making the page')).toBeNull();
  });

  it('can be tried again where the paper’s motion was not worked out', async () => {
    render();
    await act(async () => readings[0]!.reject(new Error('The engine stopped.')));
    expect(alert()).toContain('Couldn’t make the page.');
    expect(track).toHaveBeenCalledWith('diagram web page export failed', { stage: 'read' });
    expect(reportError).toHaveBeenCalledWith(expect.any(Error), {
      surface: 'diagram:web-page-export',
      tags: { stage: 'read' },
    });
    await press(button('Try again'));
    expect(alert()).toBeUndefined();
    await act(async () => readings[1]!.resolve(strip()));
    await ready();
  });

  it('offers the reload that alone helps where the page’s own code cannot be loaded', async () => {
    loadPage.mockRejectedValueOnce(new Error('offline'));
    render();
    await until(() => alert() !== undefined);
    expect(alert()).toContain('The web page export couldn’t be loaded.');
    expect(allByRole(host, 'button').map((one) => one.textContent)).toContain('Reload');
    expect(track).toHaveBeenCalledWith('diagram web page export failed', { stage: 'load' });
  });

  it('stays open where the file was not saved, and says why', async () => {
    saveBinaryFile.mockResolvedValueOnce(null);
    await open();
    await press(exportButton());
    expect(close).not.toHaveBeenCalled();
    expect(alert()).toBeUndefined();
    saveBinaryFile.mockRejectedValueOnce(new Error('The disk is full.'));
    await press(exportButton());
    expect(alert()).toBe('Couldn’t export: The disk is full.');
    expect(track).toHaveBeenCalledWith('diagram web page export failed', { stage: 'save' });
    expect(track).not.toHaveBeenCalledWith('diagram web page exported', expect.anything());
    await press(button('Cancel'));
    expect(track).toHaveBeenCalledWith('diagram web page export dismissed', {
      last_save: 'failed',
    });
    expect(close).toHaveBeenCalledOnce();
  });
});
