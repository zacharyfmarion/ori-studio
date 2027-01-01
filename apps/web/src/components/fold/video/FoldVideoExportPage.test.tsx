import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FOLD_TURNTABLE } from '../../../fold/canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW } from '../../../fold/canvas/placed/foldPlacedViews';
import type {
  FoldVideoDrawingsRequest,
  FoldVideoPicture,
  FoldVideoReading,
  FoldVideoReadRequest,
  FoldVideoRecording,
  FoldVideoSize,
  FoldVideoStudio,
  ReadFoldVideo,
  ReadFoldVideoDrawings,
} from '../../../fold/video/foldVideo';
import {
  FOLD_VIDEO_END_MS,
  FOLD_VIDEO_LEAD_MS,
  FOLD_VIDEO_REST_MS,
  foldVideoMomentAt,
  planFoldVideo,
} from '../../../fold/video/foldVideoPlan';
import type { FoldVideoServices } from '../../../fold/video/foldVideoServices';
import {
  DEFAULT_FOLD_VIDEO_SETTINGS,
  type FoldVideoSettings,
  type FoldVideoSource,
} from '../../../fold/video/foldVideoSettings';
import { installFocusOriginTracker } from '../../../keyboard/focusOrigin';
import { FakeFoldClock } from '../../../lib/foldMotion/foldTransport.fixtures';
import { DEFAULT_DOCUMENT_PAPER_STYLE } from '../../../lib/paper/documentPaperStyle';
import { builtInPaperPreset } from '../../../lib/paper/paperPresets';
import type { FileService } from '../../../platform/fileService';
import { useSettingsStore } from '../../../store/settingsStore';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { allByRole, byRole, queryByRole } from '../../../test/roleQueries';
import { PreviewDialogFrame } from '../../ui/PreviewDialog';
import { TooltipProvider } from '../../ui/Tooltip';
import { FoldVideoExportPage, type FoldVideoSubject } from './FoldVideoExportPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { track, toastSuccess, reportError } = vi.hoisted(() => ({
  track: vi.fn(),
  toastSuccess: vi.fn(),
  reportError: vi.fn(),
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

/** Three steps of one second's fold. */
const READING: FoldVideoReading = {
  script: { steps: [1, 2, 3].map((number) => ({ number, folds: [1000] })) },
  style: DEFAULT_DOCUMENT_PAPER_STYLE,
  shown: 1,
  posed: false,
  draws: true,
};
const ALL = { first: 0, last: 2 };
/** How long each of them plays at normal speed, and all of it. */
const STEP_MS = FOLD_VIDEO_LEAD_MS + 1000 + FOLD_VIDEO_REST_MS;
const LENGTH_MS = 3 * STEP_MS + FOLD_VIDEO_END_MS;
const planAt = (rate: number) => planFoldVideo(READING.script.steps, { rate, diagram: 0 });
/** The Diagram draws nothing on the second. */
const MARKED = [true, false, true];
const planWithDiagrams = (rate: number, diagram: number) =>
  planFoldVideo(
    READING.script.steps.map((step, k) => ({ ...step, marked: MARKED[k] })),
    { rate, diagram }
  );

/** Draws at once, and makes a file when the test says so. */
class StandInStudio implements FoldVideoStudio {
  readonly pictures: FoldVideoPicture[] = [];
  readonly recordings: FoldVideoRecording[] = [];
  drawFails = false;
  /** Whether the browser can make a file of that size. */
  records: (size: FoldVideoSize) => boolean = () => true;
  private making: {
    tell: (share: number) => void;
    resolve: (bytes: Uint8Array | null) => void;
    reject: (cause: Error) => void;
  } | null = null;

  open = async () => true;
  addStep = async () => undefined;
  spans = async () => [1, 1, 1];
  addDrawing = async () => undefined;
  canRecord = async (size: FoldVideoSize) => this.records(size);
  draw = async (picture: FoldVideoPicture) => {
    this.pictures.push(picture);
    if (this.drawFails) throw new Error('The context was lost.');
    return { width: 2, height: 2, close: () => undefined } as ImageBitmap;
  };
  record = (recording: FoldVideoRecording, tell: (share: number) => void) => {
    this.recordings.push(recording);
    return new Promise<Uint8Array | null>((resolve, reject) => {
      this.making = { tell, resolve, reject };
    });
  };
  stop = async () => this.making?.resolve(null);

  progress = (share: number) => act(() => this.making?.tell(share));
  finish = () => act(async () => this.making?.resolve(new Uint8Array([1, 2, 3])));
  fail = (message: string) => act(async () => this.making?.reject(new Error(message)));

  /** The picture asked for last. */
  get picture(): FoldVideoPicture {
    const last = this.pictures.at(-1);
    if (!last) throw new Error('No picture has been asked for.');
    return last;
  }
}

/** Reads a sequence or a diagram as far as the test says. */
class StandInReader {
  requests: FoldVideoReadRequest[] = [];
  private reading = READING;
  private settle: { resolve: () => void; reject: (cause: Error) => void } | null = null;

  read: ReadFoldVideo = (request) => {
    this.requests.push(request);
    return new Promise((resolve, reject) => {
      this.settle = { resolve, reject };
    });
  };

  open = (reading: Partial<FoldVideoReading> = {}) => {
    this.reading = { ...READING, ...reading };
    act(() => this.requests.at(-1)?.onOpen(this.reading));
  };
  /** A step is in; `cut`, its paper jumps. */
  step = (step: number, cut = false) => {
    const { folds } = this.reading.script.steps[step]!;
    act(() => this.requests.at(-1)?.onStep(step, { folds, cut: cut ? 'crossing' : null }));
  };
  finish = () => act(async () => this.settle?.resolve());
  fail = (message: string) => act(async () => this.settle?.reject(new Error(message)));
}

/** Draws the diagrams when the test says so. */
class StandInDiagrams {
  requests: FoldVideoDrawingsRequest[] = [];
  private settle: { resolve: () => void; reject: (cause: Error) => void } | null = null;

  read: ReadFoldVideoDrawings = (request) => {
    this.requests.push(request);
    return new Promise((resolve, reject) => {
      this.settle = { resolve, reject };
    });
  };

  finish = () =>
    act(async () => {
      MARKED.forEach((marked, step) => this.requests.at(-1)?.onStep(step, marked));
      this.settle?.resolve();
    });
  fail = (message: string) => act(async () => this.settle?.reject(new Error(message)));
}

let host: HTMLDivElement;
let root: Root;
let clock: FakeFoldClock;
let studio: StandInStudio;
let reader: StandInReader;
let diagrams: StandInDiagrams;
let startStudio: ReturnType<typeof vi.fn<FoldVideoServices['startStudio']>>;
let end: ReturnType<typeof vi.fn<() => void>>;
let saveBinaryFile: ReturnType<typeof vi.fn<FileService['saveBinaryFile']>>;
let stopTrackingFocus: () => void;
/** What the window that is open is of; null for none. */
let subject: FoldVideoSubject | null = null;

beforeAll(() => {
  // jsdom has none of what an open list asks for.
  Element.prototype.hasPointerCapture ??= () => false;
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
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    transferFromImageBitmap: () => undefined,
  } as unknown as ImageBitmapRenderingContext);
  stopTrackingFocus = installFocusOriginTracker();
  clock = new FakeFoldClock();
  studio = new StandInStudio();
  reader = new StandInReader();
  diagrams = new StandInDiagrams();
  end = vi.fn();
  startStudio = vi.fn(() => ({ studio, end }));
  saveBinaryFile = vi.fn(async ({ suggestedName }) => ({ name: suggestedName, path: null }));
  useSettingsStore.setState({ foldVideoExport: DEFAULT_FOLD_VIDEO_SETTINGS });
  useWorkspaceStore.setState({ workspaceTitle: 'Box' });
  subject = null;
  for (const mock of [track, toastSuccess, reportError]) mock.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  stopTrackingFocus();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The choices of the last video saved, of a sequence unless it says otherwise. */
const remember = (settings: Partial<FoldVideoSettings>, source: FoldVideoSource = 'fold') =>
  useSettingsStore.setState({
    foldVideoExport: {
      ...DEFAULT_FOLD_VIDEO_SETTINGS,
      [source]: { ...DEFAULT_FOLD_VIDEO_SETTINGS[source], ...settings },
    },
  });
const remembered = (source: FoldVideoSource = 'fold') =>
  useSettingsStore.getState().foldVideoExport[source];

/** The window with the page alone in it, on show or behind another tab. */
function show(active: boolean): void {
  act(() =>
    root.render(
      <TooltipProvider>
        <PreviewDialogFrame title="Export video" icon={null} returnFocus={null}>
          <FoldVideoExportPage subject={subject!} active={active} close={close} />
        </PreviewDialogFrame>
      </TooltipProvider>
    )
  );
}
function close(): void {
  subject = null;
  act(() => root.render(null));
}
const isOpen = () => subject !== null;

/** The window as it opens: nothing read. */
function open(source: FoldVideoSource = 'fold', style = READING.style): void {
  const services: FoldVideoServices = {
    startStudio,
    read: reader.read,
    readDrawings: diagrams.read,
    fileService: () => ({ saveBinaryFile }) as unknown as FileService,
    clock,
  };
  subject = {
    source,
    title: (state) => state.workspaceTitle,
    style: () => style,
    services: () => services,
  };
  show(true);
}

/** Every step is in, and the first picture up. */
async function readAll(
  reading: Partial<FoldVideoReading> = {},
  cuts: readonly number[] = []
): Promise<void> {
  reader.open(reading);
  (reading.script ?? READING.script).steps.forEach((_, step) =>
    reader.step(step, cuts.includes(step))
  );
  await reader.finish();
  await act(async () => {});
}

async function ready(...read: Parameters<typeof readAll>): Promise<void> {
  open();
  await readAll(...read);
}

const button = (name: string) => byRole(host, 'button', name) as HTMLButtonElement;
const exportButton = () => host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
const isOff = (control: HTMLButtonElement | HTMLInputElement) =>
  control.disabled || control.getAttribute('aria-disabled') === 'true';
const click = (control: HTMLElement) => act(async () => control.click());
const choose = (name: string) => click(button(name));
const toggle = (name: string) => click(byRole(host, 'switch', name));
const isChosen = (name: string) => button(name).getAttribute('aria-pressed') === 'true';
/** Picks from a list as the keyboard does. */
async function pick(list: string, name: string): Promise<void> {
  const enter = (control: HTMLElement) =>
    act(async () => {
      control.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
  await enter(byRole(host, 'combobox', list));
  await enter(byRole(document, 'option', name));
}
const field = (name: string) =>
  host.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
/** Puts a value in a field, as typing it does; a number is taken once focus leaves it. */
async function fill(name: string, value: string): Promise<void> {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  const input = field(name);
  await act(async () => {
    input.focus();
    setValue?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => input.blur());
}
const slider = () => field('Position in the video');
/** The file's size, as the window says it. */
const pixels = () => / · (\d+ × \d+)/.exec(host.textContent)?.[1];
const canvas = () => byRole(host, 'img', 'Export preview');
const alert = () => allByRole(host, 'alert')[0]?.textContent ?? null;
/** The time shown, and the whole of it. */
const time = () => /\d+:\d\d \/ \d+:\d\d/.exec(host.textContent)?.[0];
/** The picture asked for last is that of a time in the video, at normal speed. */
function expectPictureOf(ms: number, range = ALL): void {
  const { step, fold, progress, camera } = foldVideoMomentAt(planAt(1), range, ms);
  const { moment } = studio.picture;
  expect(studio.picture.range).toEqual(range);
  expect(moment).toMatchObject({ step, fold, camera: { from: camera.from, to: camera.to } });
  expect(moment.progress).toBeCloseTo(progress, 9);
  expect(moment.camera.settled).toBeCloseTo(camera.settled, 9);
}

async function press(key: string, init: KeyboardEventInit = {}): Promise<KeyboardEvent> {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  await act(async () => (document.activeElement ?? document.body).dispatchEvent(event));
  return event;
}

/** The clock moves on, and whatever it asked for is drawn. */
const playFor = (ms: number) => act(async () => clock.frame(ms));

async function drag(right: number, down: number): Promise<void> {
  const picture = canvas();
  // jsdom has no pointer capture.
  Object.assign(picture, { setPointerCapture: () => {}, releasePointerCapture: () => {} });
  const at = (type: string, x: number, y: number) =>
    picture.dispatchEvent(
      new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, button: 0, bubbles: true })
    );
  await act(async () => {
    at('pointerdown', 100, 100);
    at('pointermove', 100 + right, 100 + down);
    at('pointerup', 100 + right, 100 + down);
  });
}

describe('opening the window', () => {
  it('is there before anything is read, its choices open and Export off', () => {
    open();
    expect(byRole(document, 'dialog', 'Export video')).toBeDefined();
    expect(host.textContent).toContain('Working out the motion…');
    expect(isOff(exportButton())).toBe(true);
    expect(isOff(button('Play'))).toBe(true);
    for (const name of ['4K', 'Slow']) expect(isOff(button(name))).toBe(false);
    expect(studio.pictures).toEqual([]);
  });

  it('counts the steps in, then names the file and its size', async () => {
    open();
    reader.open();
    expect(host.textContent).toContain('Working out the motion… 0 of 3');
    // How long it will be is known at once.
    expect(time()).toBe('0:00 / 0:06');
    reader.step(0);
    reader.step(1);
    expect(host.textContent).toContain('Working out the motion… 2 of 3');
    expect(isOff(exportButton())).toBe(true);
    reader.step(2);
    await reader.finish();
    expect(host.textContent).toContain('Box.mp4 · 1080 × 1080');
    expect(isOff(exportButton())).toBe(false);
  });

  it('says which steps jump once they are all in, of the ones it plays', async () => {
    open();
    reader.open();
    reader.step(0);
    reader.step(1, true);
    expect(host.textContent).toContain('Drag the picture to choose the angle.');
    expect(host.textContent).not.toContain('Step 2 cuts');
    reader.step(2);
    await reader.finish();
    expect(host.textContent).toContain('Step 2 cuts to its result; everything else moves.');
    await choose('This step');
    expect(host.textContent).toContain('Step 2 cuts to its result.');
    expect(host.textContent).not.toContain('everything else moves');
  });

  it('stands still behind another tab, and goes on from there as it was', async () => {
    await ready();
    await choose('Slow');
    await playFor(2000);
    const at = time();
    const asked = studio.pictures.length;
    show(false);
    await playFor(3000);
    expect(studio.pictures).toHaveLength(asked);
    show(true);
    await act(async () => {});
    expect(time()).toBe(at);
    expect(button('Pause')).toBeDefined();
    expect(isChosen('Slow')).toBe(true);
    expect(startStudio).toHaveBeenCalledOnce();
    expect(reader.requests).toHaveLength(1);
  });

  it('reads on behind another tab, and starts playing when it is back', async () => {
    open();
    show(false);
    await readAll();
    expect(studio.pictures).toEqual([]);
    show(true);
    await act(async () => {});
    expectPictureOf(0);
    expect(button('Pause')).toBeDefined();
    expect(isOff(exportButton())).toBe(false);
  });

  it('has no step to export alone while the flat sheet is on screen, and says why', async () => {
    await ready({ shown: null });
    expect(isOff(button('This step'))).toBe(true);
    await choose('This step');
    expect(studio.picture.range).toEqual(ALL);
    act(() => button('This step').focus());
    expect(document.body.textContent).toContain('The flat sheet is on screen.');
  });

  it('says so when the browser cannot draw the model, and reads no further', async () => {
    open();
    reader.open({ draws: false });
    expect(alert()).toContain('can’t draw the model in 3D');
    expect(reader.requests[0]?.signal.aborted).toBe(true);
    expect(isOff(exportButton())).toBe(true);
    expect(host.textContent).not.toContain('Drag the picture');
  });

  it('plays, but does not export, where the browser cannot make a video', async () => {
    studio.records = () => false;
    await ready();
    expect(alert()).toContain('can’t make MP4 videos');
    expect(isOff(exportButton())).toBe(true);
    expect(button('Pause')).toBeDefined();
  });

  it.each([
    ['draw the model', false],
    ['make a video', true],
  ])('sends the desktop app’s user to a browser where it cannot %s', async (_name, draws) => {
    vi.stubGlobal('isTauri', true);
    studio.records = () => false;
    await ready({ draws });
    expect(alert()).toContain('try Ori Studio in Chrome or Firefox');
    expect(alert()).not.toContain('This browser');
  });
});

describe('the preview', () => {
  it('plays by itself once every step is in, and stays on its last picture', async () => {
    await ready();
    expectPictureOf(0);
    await playFor(3000);
    expectPictureOf(3000);
    expect(time()).toBe('0:03 / 0:06');
    await playFor(9000);
    expectPictureOf(LENGTH_MS);
    expect(button('Play')).toBeDefined();
    expect(clock.pendingFrames).toBe(0);
    await choose('Play');
    expectPictureOf(0);
    expect(button('Pause')).toBeDefined();
  });

  it('waits to be played where the system asks for less motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    await ready();
    expect(studio.pictures).toHaveLength(1);
    expect(button('Play')).toBeDefined();
    await choose('Play');
    await playFor(1000);
    expectPictureOf(1000);
  });

  it('goes where the slider is put, and stands still there', async () => {
    await ready();
    await fill('Position in the video', '60');
    expectPictureOf(2000);
    expect(time()).toBe('0:02 / 0:06');
    expect(button('Play')).toBeDefined();
    expect(slider().getAttribute('aria-valuetext')).toBe('0:02 of 0:06');
  });

  it('plays and pauses on Space, and steps on the arrows', async () => {
    await ready();
    expect((await press(' ')).defaultPrevented).toBe(true);
    expect(button('Play')).toBeDefined();
    await press('ArrowRight');
    expectPictureOf(STEP_MS);
    await press('ArrowRight');
    await press('ArrowLeft');
    expectPictureOf(STEP_MS);
    expect(button('Play')).toBeDefined();
    await press(' ');
    expect(button('Pause')).toBeDefined();
    // A chord is not the player's.
    await press('ArrowRight', { altKey: true });
    expectPictureOf(STEP_MS);
  });

  it('leaves Space to a button or a color the keyboard is on, and the arrows to the slider', async () => {
    await ready();
    await press('Tab');
    for (const control of [button('Slow'), field('Background')]) {
      act(() => control.focus());
      expect((await press(' ')).defaultPrevented).toBe(false);
      expect(button('Pause')).toBeDefined();
    }
    act(() => slider().focus());
    expect((await press('ArrowRight')).defaultPrevented).toBe(false);
    expectPictureOf(0);
    expect((await press(' ')).defaultPrevented).toBe(true);
    expect(button('Play')).toBeDefined();
  });

  it('leaves every key to a list that is open', async () => {
    await ready();
    await press('Tab');
    act(() => byRole(host, 'combobox', 'Size').focus());
    await press('Enter');
    expect(document.activeElement).toBe(byRole(document, 'option', 'Square · 1:1'));
    await press('ArrowRight');
    expectPictureOf(0);
    await press('Escape');
    expect(allByRole(document, 'option')).toEqual([]);
    expect(isOpen()).toBe(true);
    await press('Enter');
    await press(' ');
    expect(allByRole(document, 'option')).toEqual([]);
    expect(button('Pause')).toBeDefined();
  });

  it('takes Space back from a button that was only clicked', async () => {
    await ready();
    act(() => {
      button('Slow').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      button('Slow').focus();
    });
    expect((await press(' ')).defaultPrevented).toBe(true);
    expect(button('Play')).toBeDefined();
  });

  it('turns the model as the picture is dragged, held by the turntable', async () => {
    await ready();
    expect(studio.picture.look.orbit).toEqual(FOLD_TURN_VIEW);
    expect(queryByRole(host, 'button', 'Reset view')).toBeNull();
    await drag(80, 0);
    const { orbit } = studio.picture.look;
    expect(orbit.yaw).not.toBeCloseTo(FOLD_TURN_VIEW.yaw);
    expect(orbit.pitch).toBeCloseTo(FOLD_TURN_VIEW.pitch);
    await drag(0, 5000);
    const { pitch } = studio.picture.look.orbit;
    expect(pitch).toBeGreaterThanOrEqual(FOLD_TURNTABLE.minPitch);
    expect(pitch).toBeLessThanOrEqual(FOLD_TURNTABLE.maxPitch);
    expect(button('Pause')).toBeDefined();
  });

  it('puts the angle back on Reset view or a double-click', async () => {
    await ready();
    await drag(80, 30);
    await choose('Reset view');
    expect(studio.picture.look.orbit).toEqual(FOLD_TURN_VIEW);
    expect(queryByRole(host, 'button', 'Reset view')).toBeNull();
    await drag(80, 30);
    await act(async () =>
      canvas().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    );
    expect(studio.picture.look.orbit).toEqual(FOLD_TURN_VIEW);
  });

  it('says when a picture cannot be drawn, once, and starts over in another studio when asked', async () => {
    remember({ diagrams: true });
    await ready();
    await diagrams.finish();
    studio.drawFails = true;
    await playFor(1000);
    expect(alert()).toBe('Couldn’t draw the preview.Try again');
    expect(button('Play')).toBeDefined();
    expect(reportError).toHaveBeenCalledOnce();
    // It may still make the file.
    expect(isOff(exportButton())).toBe(false);

    studio.drawFails = false;
    await choose('Try again');
    expect(end).toHaveBeenCalledOnce();
    expect(startStudio).toHaveBeenCalledTimes(2);
    expect(alert()).toBeNull();
    expect(isOff(exportButton())).toBe(true);
    await readAll();
    expect(diagrams.requests).toHaveLength(2);
    await diagrams.finish();
    expect(alert()).toBeNull();
    expect(button('Pause')).toBeDefined();
    expect(isOff(exportButton())).toBe(false);
  });

  it('is no failure when the window closes as a picture is being drawn', async () => {
    let giveUp = (_reason: Error) => {};
    studio.draw = () => new Promise((_, reject) => (giveUp = reject));
    end.mockImplementation(() => giveUp(new DOMException('The video was closed.', 'AbortError')));
    await ready();
    await act(async () => root.render(null));
    expect(end).toHaveBeenCalledOnce();
    expect(reportError).not.toHaveBeenCalled();
  });
});

describe('the choices', () => {
  it('keep the place and go on playing, whatever they change of the picture', async () => {
    await ready();
    await playFor(2000);
    await pick('Size', 'Reels and Shorts · 9:16');
    expect(host.textContent).toContain('Box.mp4 · 1080 × 1920');
    expect(canvas().style.getPropertyValue('--picture-aspect')).toBe(String(1080 / 1920));
    await toggle('Captions');
    await fill('Background', '#102030');
    expect(canvas().style.getPropertyValue('--picture-background')).toBe('#102030');
    expectPictureOf(2000);
    expect(studio.picture.look).toMatchObject({ captions: false, background: '#102030' });
    await choose('Fast');
    expectPictureOf(2000);
    expect(time()).toBe('0:01 / 0:03');
    expect(button('Pause')).toBeDefined();
    await playFor(1000);
    expectPictureOf(3700);
  });

  it('start over for other steps', async () => {
    await ready();
    await playFor(2000);
    await choose('This step');
    expectPictureOf(0, { first: 1, last: 1 });
    expect(time()).toBe('0:00 / 0:03');
    expect(host.textContent).toContain('Box-step-2.mp4');
    expect(button('Pause')).toBeDefined();
  });

  it('are what the file is made of', async () => {
    await ready();
    await pick('Size', 'YouTube video · 16:9');
    await choose('720p');
    await choose('Custom');
    await fill('Custom speed', '2');
    await toggle('Captions');
    await fill('Background', '#102030');
    await toggle('Diagram first');
    await diagrams.finish();
    await fill('Shown for', '3.5');
    await drag(80, 30);
    await click(exportButton());
    const { orbit } = studio.picture.look;
    expect(studio.recordings).toEqual([
      {
        range: ALL,
        plan: planWithDiagrams(2, 3500),
        look: {
          captions: false,
          diagrams: true,
          pattern: null,
          phone: false,
          background: '#102030',
          style: DEFAULT_DOCUMENT_PAPER_STYLE.style,
          orbit,
        },
        size: { width: 1280, height: 720 },
      },
    ]);
    expect(studio.picture.look).toEqual(studio.recordings[0]?.look);
    await studio.finish();
    expect(saveBinaryFile).toHaveBeenCalledWith(
      expect.objectContaining({
        bytes: new Uint8Array([1, 2, 3]),
        suggestedName: 'Box.mp4',
        mimeType: 'video/mp4',
      })
    );
  });

  it('open as they were for the last video saved, but for the steps and the angle', async () => {
    await ready();
    await choose('This step');
    await pick('Size', 'Reels and Shorts · 9:16');
    await choose('Slow');
    await drag(80, 30);
    await click(exportButton());
    await studio.finish();
    expect(isOpen()).toBe(false);

    await ready();
    expect(studio.picture).toMatchObject({
      range: ALL,
      look: { captions: true, orbit: FOLD_TURN_VIEW },
    });
    expect(host.textContent).toContain('Box.mp4 · 1080 × 1920');
    const saved = remembered();
    expect(saved).toMatchObject({ size: 'reels', resolution: '1080p', speed: 'slow' });
    await pick('Size', 'Custom');
    await choose('Fast');
    await toggle('Diagram first');
    await choose('Cancel');
    expect(remembered()).toBe(saved);
  });

  it('of a speed or a diagram have a number only while it counts, right under them', async () => {
    await ready();
    expect(host.textContent).not.toMatch(/Custom speed|Shown for/);
    await choose('Custom');
    await toggle('Diagram first');
    expect(host.textContent).toMatch(/Speed.*Custom speed.*Captions.*Diagram first.*Shown for/);
    await choose('Normal');
    await toggle('Diagram first');
    expect(host.textContent).not.toMatch(/Custom speed|Shown for/);
  });

  it('keep the room of a row that goes away, where their column is scrolled', async () => {
    await ready();
    await toggle('Diagram first');
    const options = byRole(host, 'switch', 'Diagram first').closest('section')!.parentElement!;
    const column = options.parentElement!;
    Object.defineProperty(column, 'clientHeight', { value: 400 });
    column.scrollTop = 120;
    await toggle('Diagram first');
    expect(options.style.minHeight).toBe('520px');
    column.scrollTop = 0;
    await toggle('Captions');
    expect(options.style.minHeight).toBe('');
  });

  it('of a custom speed start from the speed it was, and hold it to hundredths', async () => {
    await ready();
    await choose('Fast');
    await choose('Custom');
    expect(field('Custom speed').value).toBe('1.7');
    expect(time()).toBe('0:00 / 0:03');
    await fill('Custom speed', '0.333');
    expect(field('Custom speed').value).toBe('0.33');
    expect(time()).toBe('0:00 / 0:19');
    // It is custom already.
    await choose('Custom');
    expect(field('Custom speed').value).toBe('0.33');
    await fill('Custom speed', '99');
    expect(field('Custom speed').value).toBe('4');
  });
});

describe('the diagram of each step', () => {
  /** Where the preview is: the step, and how much of its marks is up. */
  const at = () => {
    const { moment, look } = studio.picture;
    return { step: moment.step, marks: moment.marks, diagrams: look.diagrams };
  };

  it('is drawn once it is asked for, and joins a video that goes on', async () => {
    await ready();
    await playFor(2000);
    await toggle('Diagram first');
    expect(host.textContent).toContain('Drawing the diagrams…');
    expect(isOff(exportButton())).toBe(true);
    expect(time()).toBe('0:02 / 0:06');
    expect(at()).toEqual({ step: 1, marks: 0, diagrams: false });
    expect(button('Pause')).toBeDefined();

    await diagrams.finish();
    expect(host.textContent).toContain('Box.mp4 · 1080 × 1080');
    expect(isOff(exportButton())).toBe(false);
    // Two seconds and the fade, for the two steps that have one.
    expect(time()).toBe('0:04 / 0:10');
    expect(button('Pause')).toBeDefined();
  });

  it('is drawn only once, however often it is turned off and on', async () => {
    await ready();
    await toggle('Diagram first');
    await diagrams.finish();
    await toggle('Diagram first');
    expect(time()).toBe('0:00 / 0:06');
    expect(at().diagrams).toBe(false);
    await toggle('Diagram first');
    expect(time()).toBe('0:00 / 0:10');
    expect(isOff(exportButton())).toBe(false);
    expect(diagrams.requests).toHaveLength(1);
  });

  it('is waited for on the first picture where it was wanted last time', async () => {
    remember({ diagrams: true });
    await ready();
    expect(host.textContent).toContain('Drawing the diagrams…');
    expect(studio.pictures).toHaveLength(1);
    // How long it is depends on which steps have a diagram.
    expect(time()).toBe('0:00 / 0:00');
    expect(isOff(button('Play'))).toBe(true);
    await press(' ');
    await playFor(500);
    expect(studio.pictures).toHaveLength(1);

    await diagrams.finish();
    expect(button('Pause')).toBeDefined();
    expect(time()).toBe('0:00 / 0:10');
    await playFor(1000);
    expect(at()).toEqual({ step: 0, marks: 1, diagrams: true });
  });

  it('says when it cannot be drawn, plays without, and tries again when asked', async () => {
    remember({ diagrams: true });
    await ready();
    await diagrams.fail('The step’s marks could not be read.');
    expect(alert()).toBe('Couldn’t draw the diagrams.Try again');
    expect(isOff(exportButton())).toBe(true);
    expect(button('Pause')).toBeDefined();
    expect(at().diagrams).toBe(false);

    await choose('Try again');
    expect(alert()).toBeNull();
    await diagrams.finish();
    expect(isOff(exportButton())).toBe(false);
    expect(at().diagrams).toBe(true);
  });

  it('keeps nothing from being exported without it', async () => {
    remember({ diagrams: true });
    await ready();
    const signal = diagrams.requests[0]?.signal;
    await toggle('Diagram first');
    expect(signal?.aborted).toBe(true);
    expect(isOff(exportButton())).toBe(false);
    expect(button('Pause')).toBeDefined();
  });
});

describe('the paper style', () => {
  const shown = () => byRole(host, 'combobox', 'Paper style').textContent;
  const PLAIN = builtInPaperPreset('default').style;

  it.each<[FoldVideoSource, string]>([
    ['fold', 'This sequence’s own'],
    ['diagram', 'This diagram’s own'],
  ])('says which it is as the window opens, one of its own too: %s', async (source, name) => {
    const style = { style: { ...PLAIN, paper: { ...PLAIN.paper, front: '#123456' } } };
    open(source, style);
    expect(shown()).toBe(name);
    await readAll({ style });
    expect(shown()).toBe(name);
    // Another in its place can be put back.
    await pick('Paper style', 'Default');
    await pick('Paper style', name);
    expect(shown()).toBe(name);
    expect(studio.picture.look.style).toEqual(style.style);
  });

  it('opens as the sequence’s own, and is another for one video alone', async () => {
    await ready();
    expect(shown()).toBe('Diagram');
    await playFor(2000);
    await pick('Paper style', 'Default');
    expect(shown()).toBe('Default');
    expectPictureOf(2000);
    expect(button('Pause')).toBeDefined();
    await click(exportButton());
    expect(studio.recordings[0]?.look.style).toEqual(PLAIN);
    await studio.finish();
    expect(track).toHaveBeenLastCalledWith(
      'fold video exported',
      expect.objectContaining({ style: 'default', style_changed: 'yes' })
    );

    await ready();
    expect(shown()).toBe('Diagram');
    expect(studio.picture.look.style).toEqual(DEFAULT_DOCUMENT_PAPER_STYLE.style);
  });

  it('has the diagrams drawn again, while the video plays on in it and Export waits', async () => {
    remember({ diagrams: true });
    await ready();
    await diagrams.finish();
    await playFor(3000);
    await pick('Paper style', 'Default');
    expect(diagrams.requests).toHaveLength(2);
    expect(diagrams.requests[1]).toMatchObject({ style: PLAIN, all: true });
    expect(host.textContent).toContain('Drawing the diagrams…');
    expect(isOff(exportButton())).toBe(true);
    await playFor(1000);
    expect(time()).toBe('0:04 / 0:10');
    expect(studio.picture.look).toMatchObject({ diagrams: true, style: PLAIN });

    await diagrams.finish();
    expect(host.textContent).toContain('Box.mp4 · 1080 × 1080');
    expect(isOff(exportButton())).toBe(false);
    expect(time()).toBe('0:04 / 0:10');
    expect(button('Pause')).toBeDefined();
  });

  it('put back before that is done has them drawn as they were: some had made way', async () => {
    remember({ diagrams: true });
    await ready();
    await diagrams.finish();
    await pick('Paper style', 'Default');
    await pick('Paper style', 'Diagram');
    expect(diagrams.requests[1]?.signal.aborted).toBe(true);
    expect(diagrams.requests).toHaveLength(3);
    expect(isOff(exportButton())).toBe(true);
    await diagrams.finish();
    expect(isOff(exportButton())).toBe(false);
  });

  it('follows a style that is changed in Settings meanwhile, and is its own again without it', async () => {
    const { paperStyle } = useSettingsStore.getState();
    const inFront = (front: string) => ({ ...PLAIN, paper: { ...PLAIN.paper, front } });
    const save = (...fronts: string[]) => {
      const presets = fronts.map((front) => ({
        version: 1 as const,
        name: 'Mine',
        style: inFront(front),
      }));
      return act(async () => useSettingsStore.setState({ paperStyle: { ...paperStyle, presets } }));
    };
    await save('#123456');
    await ready();
    await pick('Paper style', 'Mine');
    await save('#654321');
    expect(shown()).toBe('Mine');
    expect(studio.picture.look.style).toEqual(inFront('#654321'));
    await save();
    expect(shown()).toBe('Diagram');
    expect(studio.picture.look.style).toEqual(DEFAULT_DOCUMENT_PAPER_STYLE.style);
    act(() => useSettingsStore.setState({ paperStyle }));
  });

  it('is a way on where the diagrams could not be drawn in another', async () => {
    remember({ diagrams: true });
    await ready();
    await diagrams.fail('The step’s marks could not be read.');
    await pick('Paper style', 'Default');
    expect(alert()).toBeNull();
    await diagrams.finish();
    expect(isOff(exportButton())).toBe(false);
  });
});

describe('the crease pattern of each step', () => {
  const pattern = () => queryByRole(host, 'switch', 'Crease pattern');

  it('is offered under all the rest, where the picture has room for it', async () => {
    await ready();
    expect(pattern()).toBeNull();
    await pick('Size', 'Reels and Shorts · 9:16');
    expect(pattern()).toBe(allByRole(host, 'switch').at(-1));
    expect(byRole(host, 'button', /crease pattern above the model/)).toBeDefined();
    await pick('Size', 'Instagram post · 4:5');
    expect(pattern()).toBeNull();
    await pick('Size', 'YouTube video · 16:9');
    expect(pattern()).toBe(allByRole(host, 'switch').at(-1));
    expect(byRole(host, 'button', /crease pattern to the right of the model/)).toBeDefined();
    await pick('Size', 'Custom');
    await fill('Width', '1200');
    expect(pattern()).toBeNull();
    await fill('Height', '2040');
    expect(pattern()).not.toBeNull();
  });

  it('has its place by the size of the file: the preview’s pixels are only nearly that', async () => {
    await ready();
    await pick('Size', 'Custom');
    // As tall as a picture for a phone is at the least.
    await fill('Height', '1836');
    await toggle('Crease pattern');
    const { look, size } = studio.picture;
    expect(size.height / size.width).toBeLessThan(1.7);
    expect(look).toMatchObject({ pattern: 'above', phone: true });
    await fill('Height', '1834');
    expect(studio.picture.look).toMatchObject({ pattern: null, phone: false });
  });

  it('shows where the video goes on, and is remembered through a size without room for it', async () => {
    await ready();
    await pick('Size', 'Reels and Shorts · 9:16');
    await playFor(2000);
    expect(studio.picture.look.pattern).toBeNull();
    await toggle('Crease pattern');
    expect(studio.picture.look.pattern).toBe('above');
    expectPictureOf(2000);
    await pick('Size', 'Square · 1:1');
    expect(studio.picture.look.pattern).toBeNull();
    await click(exportButton());
    expect(studio.recordings[0]?.look.pattern).toBeNull();
    await studio.finish();
    expect(track).toHaveBeenLastCalledWith(
      'fold video exported',
      expect.objectContaining({ pattern: 'off' })
    );
    expect(remembered().pattern).toBe(true);
  });

  it('is in the file of a YouTube video too, beside the model', async () => {
    await ready();
    await pick('Size', 'YouTube video · 16:9');
    await toggle('Crease pattern');
    expect(studio.picture.look).toMatchObject({ pattern: 'beside', phone: false });
    await click(exportButton());
    expect(studio.recordings[0]?.look.pattern).toBe('beside');
    await studio.finish();
    expect(track).toHaveBeenLastCalledWith(
      'fold video exported',
      expect.objectContaining({ size: 'youtube', pattern: 'on' })
    );
  });
});

describe('a diagram’s video', () => {
  /** A card that stands, one that folds, a turn between steps, and a picture of something else. */
  const CARDS: Partial<FoldVideoReading> = {
    script: {
      steps: [
        { number: 1, folds: [] },
        { number: 2, folds: [1000] },
        { number: null, folds: [] },
        { number: 3, folds: [] },
      ],
    },
    shown: 2,
    posed: true,
  };
  async function readyDiagram(...read: Parameters<typeof readAll>): Promise<void> {
    open('diagram');
    await readAll(...read);
    await diagrams.finish();
  }

  it('is seen as its steps are drawn: nothing turns it, or says that it can be turned', async () => {
    open('diagram');
    expect(host.textContent).not.toContain('Drag the picture');
    await readAll(CARDS);
    await diagrams.finish();
    await drag(80, 30);
    await act(async () =>
      canvas().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    );
    expect(studio.picture.look.orbit).toEqual(FOLD_TURN_VIEW);
    expect(canvas().hasAttribute('data-turnable')).toBe(false);
    expect(queryByRole(host, 'button', 'Reset view')).toBeNull();
    expect(host.textContent).not.toContain('Drag the picture');
    expect(button('Pause')).toBeDefined();
  });

  it('opens on its diagrams, and remembers its choices apart from a sequence’s', async () => {
    remember({ size: 'reels' });
    await readyDiagram(CARDS);
    expect(pixels()).toBe('1080 × 1080');
    expect(studio.picture.look.diagrams).toBe(true);
    await toggle('Diagram first');
    await choose('Slow');
    await click(exportButton());
    await studio.finish();
    expect(remembered('diagram')).toMatchObject({ diagrams: false, speed: 'slow' });
    expect(remembered()).toMatchObject({ size: 'reels', speed: 'normal' });
    expect(track).toHaveBeenLastCalledWith(
      'fold video exported',
      expect.objectContaining({ workspace: 'diagram', turned: 'no', step_count_bucket: '<=5' })
    );
  });

  it('says which of its steps jump and names one alone, whether they move or have a number', async () => {
    await readyDiagram(CARDS, [1]);
    expect(host.textContent).toContain('Step 2 cuts to its result');
    await choose('This step');
    expect(host.textContent).not.toContain('cuts to');
    expect(host.textContent).toContain('Box-turn.mp4');
    expect(isOff(exportButton())).toBe(false);
  });

  it('says which of its steps are out of date, before the rest is said of them', async () => {
    const steps = CARDS.script!.steps.map((step, k) => ({ ...step, outdated: k === 0 || k === 3 }));
    open('diagram');
    reader.open({ ...CARDS, script: { steps } });
    const note = 'Steps 1 and 3 are out of date, so they stand still.';
    expect(host.textContent).toContain(note);
    await readAll({ ...CARDS, script: { steps } }, [1]);
    await diagrams.finish();
    expect(host.textContent).toContain(`${note} Step 2 cuts to its result.`);
    // The turn alone.
    await choose('This step');
    expect(host.textContent).not.toContain('out of date');
  });

  it('is one also where nothing in it moves', async () => {
    const steps = [1, 2].map((number) => ({ number, folds: [] }));
    await readyDiagram({ ...CARDS, script: { steps }, shown: 0 });
    expect(time()).toBe('0:00 / 0:07');
    await playFor(3000);
    expect(studio.picture.moment.step).toBe(1);
    await click(exportButton());
    expect(studio.recordings[0]?.range).toEqual({ first: 0, last: 1 });
  });

  it('fades into a step that turns out to start on paper of its own', async () => {
    const steps = [1, 2].map((number) => ({ number, folds: [] }));
    for (const apart of [false, true]) {
      open('diagram');
      reader.open({ ...CARDS, script: { steps }, shown: 0 });
      act(() => reader.requests.at(-1)?.onStep(0, { folds: [], cut: null }));
      act(() =>
        reader.requests.at(-1)?.onStep(1, { folds: [], cut: null, ...(apart && { apart }) })
      );
      await reader.finish();
      await diagrams.finish();
      await playFor(3000);
      expect(studio.picture.moment).toMatchObject({ step: 1 });
      expect(studio.picture.moment.fading?.step).toBe(apart ? 0 : undefined);
      close();
    }
  });

  it('asks for its picture again with each drawing that comes, and plays once it has them all', async () => {
    open('diagram');
    await readAll(CARDS);
    const asked = studio.pictures.length;
    for (const step of [0, 1]) {
      await act(async () => diagrams.requests[0]?.onStep(step, true));
      expect(studio.pictures).toHaveLength(asked + step + 1);
      expect(studio.picture.moment.step).toBe(0);
      expect(button('Play')).toBeDefined();
    }
    await diagrams.finish();
    expect(button('Pause')).toBeDefined();
  });

  it('waits for the pictures that are all a step has, though it shows no diagrams', async () => {
    remember({ diagrams: false }, 'diagram');
    open('diagram');
    await readAll(CARDS);
    expect(diagrams.requests[0]?.all).toBe(false);
    expect(host.textContent).toContain('Drawing the diagrams…');
    expect(isOff(exportButton())).toBe(true);
    await diagrams.fail('The picture could not be read.');
    expect(alert()).toBe('Couldn’t draw the diagrams.Try again');
    expect(reportError).toHaveBeenLastCalledWith(expect.any(Error), {
      surface: 'diagram:video-export',
      tags: { stage: 'diagrams' },
    });
    await choose('Try again');
    await diagrams.finish();
    expect(isOff(exportButton())).toBe(false);
    expect(studio.picture.look.diagrams).toBe(false);
    expect(button('Pause')).toBeDefined();
  });

  it('says why there is no step to export alone, or none at all', async () => {
    await readyDiagram({ ...CARDS, shown: null });
    act(() => button('This step').focus());
    expect(document.body.textContent).toContain('Select a step that has a picture');
    await choose('Cancel');

    await readyDiagram({ ...CARDS, script: { steps: [] }, shown: null });
    expect(alert()).toBe('No step has a picture yet: there is nothing to export.');
    expect(host.textContent).not.toContain('Box.mp4');
    for (const control of [exportButton(), button('Play')]) expect(isOff(control)).toBe(true);
  });
});

describe('the size', () => {
  /** No side longer than 1440p’s. */
  const upTo1440p = ({ width, height }: FoldVideoSize) => Math.max(width, height) <= 2560;

  it('is that of what the video is for, as sharp as it is chosen', async () => {
    await ready();
    expect(pixels()).toBe('1080 × 1080');
    await pick('Size', 'YouTube video · 16:9');
    expect(pixels()).toBe('1920 × 1080');
    await choose('4K');
    expect(pixels()).toBe('3840 × 2160');
    await pick('Size', 'Instagram post · 4:5');
    expect(pixels()).toBe('2160 × 2700');
    await choose('720p');
    expect(pixels()).toBe('720 × 900');
  });

  it('starts from the pixels it was once it is custom, its sides in place of the resolution', async () => {
    await ready();
    await pick('Size', 'Reels and Shorts · 9:16');
    await choose('720p');
    await pick('Size', 'Custom');
    expect(queryByRole(host, 'group', 'Resolution')).toBeNull();
    expect([field('Width').value, field('Height').value]).toEqual(['720', '1280']);
    expect(pixels()).toBe('720 × 1280');
    // Even, and no more pixels than 4K has.
    await fill('Width', '1001');
    expect(pixels()).toBe('1002 × 1280');
    await fill('Height', '9999');
    await fill('Width', '9999');
    expect(pixels()).toBe('2160 × 3840');
    await fill('Width', '1');
    expect(pixels()).toBe('240 × 3840');
    await pick('Size', 'Square · 1:1');
    expect(pixels()).toBe('720 × 720');
  });

  it('is never one this browser cannot make, and says why', async () => {
    studio.records = upTo1440p;
    await ready();
    await choose('4K');
    expect(pixels()).toBe('2160 × 2160');
    await pick('Size', 'YouTube video · 16:9');
    expect(pixels()).toBe('2560 × 1440');
    expect(isChosen('1440p')).toBe(true);
    expect(isOff(button('4K'))).toBe(true);
    act(() => button('4K').focus());
    expect(document.body.textContent).toContain('This device can’t make a video of this size.');
    await choose('4K');
    expect(pixels()).toBe('2560 × 1440');
    // What was asked for is still wanted where it can be had.
    await pick('Size', 'Square · 1:1');
    expect(pixels()).toBe('2160 × 2160');
  });

  it('stays remembered as it was where it cannot be made, until a video is saved', async () => {
    remember({ size: 'youtube', resolution: '4k' });
    studio.records = upTo1440p;
    await ready();
    expect(pixels()).toBe('2560 × 1440');
    await choose('Cancel');
    expect(remembered().resolution).toBe('4k');
    await ready();
    await click(exportButton());
    expect(studio.recordings[0]?.size).toEqual({ width: 2560, height: 1440 });
    await studio.finish();
    expect(remembered().resolution).toBe('1440p');
  });

  it('says when a custom one cannot be made, and exports none', async () => {
    studio.records = upTo1440p;
    await ready();
    await pick('Size', 'Custom');
    await fill('Width', '2562');
    expect(alert()).toBe('This device can’t make a video of this size.');
    expect(isOff(exportButton())).toBe(true);
    await fill('Width', '2560');
    expect(alert()).toBeNull();
    expect(isOff(exportButton())).toBe(false);
  });

  it.each([
    ['only once the first picture is up', '1080p', 1],
    ['at once where the one chosen is refused', '4k', 16],
  ] as const)('has the browser asked about every other, %s', async (_name, resolution, atFirst) => {
    const asked = new Set<string>();
    studio.canRecord = async (size) => {
      asked.add(`${size.width} × ${size.height}`);
      return upTo1440p(size);
    };
    remember({ size: 'youtube', resolution });
    open();
    reader.open();
    await act(async () => {});
    expect(asked.size).toBe(atFirst);
    READING.script.steps.forEach((_, step) => reader.step(step));
    await reader.finish();
    await act(async () => {});
    expect(asked.size).toBe(16);
  });

  it('refuses nothing before the browser has', async () => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    studio.canRecord = async (size) => {
      await answered;
      return upTo1440p(size);
    };
    remember({ size: 'youtube', resolution: '4k' });
    await ready();
    expect(pixels()).toBe('3840 × 2160');
    expect(isOff(button('4K'))).toBe(false);
    expect(isOff(exportButton())).toBe(true);
    await act(async () => answer());
    expect(pixels()).toBe('2560 × 1440');
    expect(isOff(exportButton())).toBe(false);

    // Of another custom size too: until then it is as it was.
    await pick('Size', 'Custom');
    studio.canRecord = () => new Promise(() => {});
    await fill('Width', '2000');
    expect(alert()).toBeNull();
    expect(isOff(exportButton())).toBe(false);
  });
});

describe('exporting', () => {
  it('holds the preview, and shows how far it is', async () => {
    await ready();
    await playFor(2000);
    await click(exportButton());
    expect(clock.pendingFrames).toBe(0);
    for (const control of [button('Play'), slider()]) expect(isOff(control)).toBe(true);
    const asked = studio.pictures.length;
    studio.progress(0.426);
    const bar = byRole(host, 'progressbar', 'Making the video');
    expect(bar.getAttribute('aria-valuenow')).toBe('42');
    expect(exportButton().textContent).toContain('42%');
    await press(' ');
    expect(studio.pictures).toHaveLength(asked);
    await studio.finish();
    expect(toastSuccess).toHaveBeenCalledWith('Exported Box.mp4');
    expect(isOpen()).toBe(false);
  });

  it.each<[string, Partial<FoldVideoSettings>]>([
    ['with names', {}],
    ['that are custom', { size: 'custom', height: 2000, speed: 'custom', diagrams: true }],
  ])('holds every choice, of ones %s', async (_name, settings) => {
    // What a row means can still be read.
    const controls = () => [
      ...byRole(host, 'switch', 'Captions')
        .closest('section')!
        .querySelectorAll<HTMLButtonElement | HTMLInputElement>(
          'button:not([data-field-help]), input'
        ),
    ];
    remember(settings);
    await ready();
    if (settings.diagrams) await diagrams.finish();
    expect(controls().filter(isOff)).toEqual([]);
    await click(exportButton());
    expect(controls().filter((control) => !isOff(control))).toEqual([]);
  });

  it('ends on Stop, and leaves the window as it was', async () => {
    await ready();
    await playFor(2000);
    await click(exportButton());
    studio.progress(0.5);
    await choose('Stop');
    expect(saveBinaryFile).not.toHaveBeenCalled();
    expect(isOpen()).toBe(true);
    expect(time()).toBe('0:02 / 0:06');
    expect(host.textContent).toContain('Box.mp4 · 1080 × 1080');
    expect(queryByRole(host, 'progressbar', 'Making the video')).toBeNull();
    expect(alert()).toBeNull();
    await choose('Play');
    await playFor(1000);
    expectPictureOf(3000);
    // And can be started again.
    await click(exportButton());
    expect(studio.recordings).toHaveLength(2);
  });

  it('stops on Escape or the close button, which close it when it is not exporting', async () => {
    await ready();
    for (const ends of [() => press('Escape'), () => choose('Close Export video')]) {
      await click(exportButton());
      await ends();
      expect(isOpen()).toBe(true);
      expect(isOff(exportButton())).toBe(false);
    }
    // A press beside the window is no way to end minutes of work.
    await click(exportButton());
    const dialog = byRole(document, 'dialog', 'Export video');
    await act(async () => dialog.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(host.textContent).toContain('Stop');
    await choose('Stop');
    await press('Escape');
    expect(isOpen()).toBe(false);
  });

  it('keeps the finished video when it was not saved, until something that changes it does', async () => {
    saveBinaryFile.mockResolvedValue(null);
    await ready();
    await click(exportButton());
    await studio.finish();
    expect(isOpen()).toBe(true);
    expect(isOff(exportButton())).toBe(false);
    await click(exportButton());
    expect(studio.recordings).toHaveLength(1);
    expect(saveBinaryFile).toHaveBeenCalledTimes(2);
    expect(saveBinaryFile.mock.calls[1]?.[0].bytes).toEqual(new Uint8Array([1, 2, 3]));

    await choose('Slow');
    await click(exportButton());
    expect(studio.recordings).toHaveLength(2);
  });

  it('says why a video could not be made, or saved', async () => {
    await ready();
    await click(exportButton());
    await studio.fail('The encoder stopped answering.');
    expect(alert()).toContain('Couldn’t export: The encoder stopped answering.');
    expect(isOff(exportButton())).toBe(false);

    saveBinaryFile.mockRejectedValueOnce(new Error('The disk is full.'));
    await click(exportButton());
    expect(alert()).toBeNull();
    await studio.finish();
    expect(alert()).toContain('Couldn’t export: The disk is full.');
    // It is made: only the saving is left to do.
    await click(exportButton());
    expect(studio.recordings).toHaveLength(2);
    expect(isOpen()).toBe(false);
  });

  it('says so no longer once a choice is another', async () => {
    await ready();
    for (const change of [
      () => pick('Size', 'YouTube video · 16:9'),
      () => toggle('Captions'),
      () => choose('This step'),
    ]) {
      await click(exportButton());
      await studio.fail('The encoder stopped answering.');
      expect(alert()).not.toBeNull();
      await change();
      expect(alert()).toBeNull();
      expect(isOff(exportButton())).toBe(false);
    }
    // Nor once it is what it was.
    await choose('All steps');
    expect(alert()).toBeNull();
  });

  it('goes on saying so when the browser has answered about another size', async () => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    studio.canRecord = async (size) => {
      if (size.width !== 1080 || size.height !== 1080) await answered;
      return true;
    };
    await ready();
    await click(exportButton());
    await studio.fail('The encoder stopped answering.');
    await act(async () => answer());
    expect(alert()).toBe('Couldn’t export: The encoder stopped answering.');
  });

  it('says it is the size, where Export was pressed before the browser had refused it', async () => {
    await ready();
    await pick('Size', 'Custom');
    let refuse = () => {};
    studio.canRecord = () => new Promise((resolve) => (refuse = () => resolve(false)));
    await fill('Width', '2000');
    await click(exportButton());
    await studio.fail('This browser cannot encode a 2000 × 1080 video.');
    expect(alert()).toContain('Couldn’t export');
    await act(async () => refuse());
    expect(alert()).toBe('This device can’t make a video of this size.');
  });

  it('offers to start over where the studio that failed can draw no more either', async () => {
    await ready();
    await click(exportButton());
    studio.drawFails = true;
    await studio.fail('Out of memory.');
    expect(alert()).toBe('Couldn’t export: Out of memory.Try again');
    studio.drawFails = false;
    await choose('Try again');
    expect(startStudio).toHaveBeenCalledTimes(2);
    await readAll();
    expect(alert()).toBeNull();
    expect(isOff(exportButton())).toBe(false);
  });

  it('says when the steps could not be read, even if the studio opens after that', async () => {
    open();
    await reader.fail('The engine stopped.');
    reader.open();
    expect(alert()).toBe('Couldn’t work out how the paper moves.Try again');
  });

  it('says when the steps could not be read, and reads them again when asked', async () => {
    open();
    reader.open();
    await reader.fail('The engine stopped.');
    expect(alert()).toContain('Couldn’t work out how the paper moves.');
    expect(isOff(exportButton())).toBe(true);
    await choose('Try again');
    expect(end).toHaveBeenCalledOnce();
    expect(startStudio).toHaveBeenCalledTimes(2);
    expect(alert()).toBeNull();
    reader.open();
    await reader.finish();
    expect(isOff(exportButton())).toBe(false);
  });

  it('ends the studio and what it is reading as the window closes', async () => {
    open();
    reader.open();
    const signal = reader.requests[0]?.signal;
    expect(signal?.aborted).toBe(false);
    await choose('Cancel');
    expect(isOpen()).toBe(false);
    expect(signal?.aborted).toBe(true);
    expect(end).toHaveBeenCalledOnce();
  });
});

describe('what is counted', () => {
  it('a video saved, by its choices', async () => {
    await ready({}, [2]);
    await pick('Size', 'YouTube video · 16:9');
    await drag(80, 30);
    await click(exportButton());
    clock.wait(12_000);
    await studio.finish();
    expect(track).toHaveBeenCalledExactlyOnceWith('fold video exported', {
      workspace: 'fold',
      scope: 'all',
      size: 'youtube',
      resolution: '1080p',
      speed: 'normal',
      captions: 'on',
      background: 'white',
      style: 'diagram',
      style_changed: 'no',
      diagrams: 'off',
      pattern: 'off',
      turned: 'yes',
      cuts: 'some',
      recognised: 'no_patterns',
      step_count_bucket: expect.any(String),
      encode_ms_bucket: expect.any(String),
    });
  });

  it('a window closed without a video, by how the last press of Export went', async () => {
    const dismissed = (last_save: string, scope = 'all') =>
      expect(track).toHaveBeenLastCalledWith('fold video export dismissed', {
        workspace: 'fold',
        scope,
        last_save,
      });

    await ready();
    await choose('This step');
    await choose('Cancel');
    dismissed('none', 'this');

    await ready();
    await click(exportButton());
    await choose('Stop');
    await press('Escape');
    dismissed('stopped');

    saveBinaryFile.mockResolvedValueOnce(null);
    await ready();
    await click(exportButton());
    await studio.finish();
    await choose('Cancel');
    dismissed('cancelled');

    await ready();
    await click(exportButton());
    await studio.fail('The encoder stopped answering.');
    await choose('Cancel');
    dismissed('failed');
  });

  it('a failure, by its stage, with the error to the crash reports', async () => {
    const failed = (stage: string) => {
      expect(track).toHaveBeenLastCalledWith('fold video export failed', {
        workspace: 'fold',
        stage,
      });
      expect(reportError).toHaveBeenLastCalledWith(expect.any(Error), {
        surface: 'fold:video-export',
        tags: { stage },
      });
    };
    open();
    await reader.fail('The engine stopped.');
    failed('read');

    studio.drawFails = true;
    await choose('Try again');
    reader.open();
    await reader.finish();
    failed('draw');

    await toggle('Diagram first');
    await diagrams.fail('The step’s marks could not be read.');
    failed('diagrams');
    await toggle('Diagram first');

    await click(exportButton());
    await studio.fail('The encoder stopped answering.');
    failed('encode');

    saveBinaryFile.mockRejectedValueOnce(new Error('The disk is full.'));
    await click(exportButton());
    await studio.finish();
    failed('save');
  });
});
