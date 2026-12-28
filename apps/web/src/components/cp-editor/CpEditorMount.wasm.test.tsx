import { act } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CpEditorPattern } from '../../cp-editor/cpEditorGateway';
import { wasmAvailable } from '../../cp-editor/inProcessCpKernel.testSupport';
import { engines, square, starting } from '../../cp-editor/privateCpEditor.testSupport';
import {
  requestCpRegionFocus,
  takeCpRegionFocus,
} from '../../cp-workspace/regions/regionFocusRequest';
import {
  registerCpCamera,
  type CpCameraHandle,
} from '../../cp-workspace/renderer/cpCameraRegistry';
import { isShiftLatched, setShiftLatched } from '../../cp-workspace/touchModifiers/shiftLatch';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { claimWheelBurst } from '../../lib/wheelBurst';
import { reportError } from '../../monitoring';
import { allByRole, byRole } from '../../test/roleQueries';
import { CpEditorMount } from './CpEditorMount';
import {
  button,
  canvas,
  editorWindow,
  open,
  press,
  setUpWindow,
  show,
  tearDownWindow,
  until,
} from './cpEditorWindow.testSupport';

vi.mock('../../engines/cpTaskSession', async () => {
  const { testTaskSession } = await import('../../cp-editor/privateCpEditor.testSupport');
  return { createCpTaskSession: testTaskSession };
});
vi.mock('../../monitoring', () => ({ reportError: vi.fn() }));
const events = vi.hoisted(() => ({ opened: vi.fn(), closed: vi.fn() }));
vi.mock('../../analytics', async (original) => ({
  ...(await original<typeof import('../../analytics')>()),
  trackPatternEditorOpened: events.opened,
  trackPatternEditorClosed: events.closed,
}));
vi.mock('../../cp-workspace/renderer/reglRenderer', async () => ({
  createReglRenderer: (await import('./cpEditorWindow.testSupport')).testRenderer,
}));
vi.mock('../../cp-workspace/renderer/webglSupport', async (original) => ({
  ...(await original<typeof import('../../cp-workspace/renderer/webglSupport')>()),
  cpWebglSupport: () => ({ supported: true }),
}));

const view = vi.hoisted(() => ({ crashes: false }));
vi.mock('./CpEditorView', async (original) => {
  const { CpEditorView } = await original<typeof import('./CpEditorView')>();
  return {
    CpEditorView: (props: Parameters<typeof CpEditorView>[0]) => {
      if (view.crashes) throw new Error('drawn wrong');
      return <CpEditorView {...props} />;
    },
  };
});

const DIAGONAL = square(['Red1', -200, -200, 200, 200]);
const from = (document: OristudioCpDocumentSnapshot) => ({
  start: { kind: 'previous', document, byline: 'from step 4' } as const,
});
const finding = (find: () => Promise<CpEditorPattern | null>) => ({
  start: { kind: 'previous', find } as const,
});

let said: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  setUpWindow();
  view.crashes = false;
  said = vi.spyOn(toast, 'error').mockReturnValue('');
});
afterEach(tearDownWindow);

describe.skipIf(!wasmAvailable)('the crease pattern editor’s window', () => {
  it('shows the pattern it was opened on, and says what it is for', async () => {
    show(<CpEditorMount />);
    const opened = open(from(DIAGONAL));
    await until(() => expect(canvas()).not.toBeNull());
    expect(editorWindow()!.textContent).toMatch(/Draw pattern.*Step 5.*from step 4/);
    expect(opened.outcome).toBeNull();
  });

  it('answers cancelled to Cancel, ends its engine and gives focus back', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    show(<CpEditorMount />);
    const opened = open({ ...from(DIAGONAL), returnFocus: () => opener });
    await until(() => expect(canvas()).not.toBeNull());
    expect(editorWindow()!.contains(document.activeElement)).toBe(true);
    await press('Cancel');
    expect(opened.outcome).toBe('cancelled');
    expect(editorWindow()).toBeNull();
    expect(engines.map(({ closed }) => closed)).toEqual([true]);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('starts one engine for each opening, and ends it', async () => {
    show(<CpEditorMount />);
    for (let count = 1; count <= 5; count += 1) {
      const opened = open(from(DIAGONAL));
      await until(() => expect(canvas()).not.toBeNull());
      await press('Close Draw pattern');
      expect(opened.outcome).toBe('cancelled');
      expect(engines.map(({ closed }) => closed)).toEqual(Array(count).fill(true));
    }
  });

  it('refuses a second one, and leaves the first as it was', async () => {
    show(<CpEditorMount />);
    const first = open(from(DIAGONAL));
    const second = open();
    await until(() => expect(canvas()).not.toBeNull());
    expect([first.outcome, second.outcome]).toEqual([null, 'busy']);
    expect(engines).toHaveLength(1);
  });

  it('is the start screen when it opens on nothing', async () => {
    show(<CpEditorMount />);
    open();
    await until(() => expect(engines).toHaveLength(1));
    expect(document.querySelector('[data-cp-editor-empty]')).not.toBeNull();
    expect(allByRole(document, 'alert')).toEqual([]);
    expect(canvas()).toBeNull();
    expect(button('Cancel')).toBeTruthy();
  });

  it('is there while its pattern is looked for, and can be left', async () => {
    show(<CpEditorMount />);
    const opened = open(finding(() => new Promise(() => undefined)));
    await until(() => expect(engines).toHaveLength(1));
    expect(editorWindow()!.textContent).toContain('Opening the crease pattern…');
    await press('Cancel');
    expect(opened.outcome).toBe('cancelled');
    expect(engines[0]!.closed).toBe(true);
  });

  it('says where the pattern it found is from, once it is there', async () => {
    show(<CpEditorMount />);
    let found = (_pattern: CpEditorPattern) => {};
    open(finding(() => new Promise((resolve) => (found = resolve))));
    await until(() => expect(engines).toHaveLength(1));
    expect(editorWindow()!.textContent).not.toContain('from step');
    found({ document: DIAGONAL, byline: 'from step 2' });
    await until(() => expect(canvas()).not.toBeNull());
    expect(editorWindow()!.textContent).toContain('from step 2');
  });

  it('is the start screen, with nothing wrong, when there turns out to be no pattern', async () => {
    show(<CpEditorMount />);
    open(finding(() => Promise.resolve(null)));
    await until(() => expect(button('Start with a blank square')).toBeTruthy());
    expect(allByRole(document, 'alert')).toEqual([]);
    expect(editorWindow()!.textContent).not.toContain('Opening the crease pattern…');
    await press('Start with a blank square');
    await until(() => expect(canvas()).not.toBeNull());
    expect(reportError).not.toHaveBeenCalled();
    await press('Cancel');
    expect(events.closed.mock.lastCall![0].start).toBe('blank');
  });

  it('is the start screen, and says why, when its pattern could not be had', async () => {
    show(<CpEditorMount />);
    const gone = new Error('no such step');
    open(finding(() => Promise.reject(gone)));
    await until(() =>
      expect(byRole(document, 'alert', 'This crease pattern couldn’t be opened.')).toBeTruthy()
    );
    expect(button('Start with a blank square')).toBeTruthy();
    expect(reportError).toHaveBeenCalledExactlyOnceWith(gone, { surface: 'cp-editor:start' });
  });

  it('counts each opening, and how it ended', async () => {
    show(<CpEditorMount />);
    open(from(DIAGONAL));
    await until(() => expect(canvas()).not.toBeNull());
    await press('Cancel');
    open();
    await until(() => expect(engines).toHaveLength(2));
    await press('Start with a blank square');
    await until(() => expect(button('Add step').getAttribute('aria-disabled')).toBeNull());
    await press('Add step');
    await until(() => expect(editorWindow()).toBeNull());
    starting.fails = new Error('no worker');
    open();
    await until(() => expect(events.closed).toHaveBeenCalledTimes(3));
    expect(events.opened.mock.calls).toEqual([
      [{ surface: 'diagram', start: 'previous' }],
      [{ surface: 'diagram', start: 'empty' }],
      [{ surface: 'diagram', start: 'empty' }],
    ]);
    const surface = 'diagram';
    expect(events.closed.mock.calls).toEqual([
      [{ surface, outcome: 'cancelled', gate: expect.toBeOneOf([null, 'ok']), start: 'previous' }],
      [{ surface, outcome: 'committed', gate: 'ok', start: 'blank' }],
      [{ surface, outcome: 'failed', gate: null, start: 'none' }],
    ]);
  });

  it('answers unavailable, once and out loud, when its engine does not start', async () => {
    starting.fails = new Error('no worker');
    show(<CpEditorMount />);
    const opened = open(from(DIAGONAL));
    await until(() => expect(opened.outcome).toBe('unavailable'));
    expect(editorWindow()).toBeNull();
    expect(said).toHaveBeenCalledOnce();
  });

  it('does not open over Edit’s canvas', async () => {
    show(<CpEditorMount />);
    const leave = registerCpCamera({} as CpCameraHandle);
    const opened = open(from(DIAGONAL));
    await until(() => expect(opened.outcome).toBe('unavailable'));
    leave();
    expect(engines).toHaveLength(0);
    expect(said).toHaveBeenCalledOnce();
  });

  it('takes up nothing that was meant for the canvas before it', async () => {
    requestCpRegionFocus({ minX: 0, minY: 0, maxX: 1, maxY: 1 });
    claimWheelBurst(document.head);
    setShiftLatched(true);
    show(<CpEditorMount />);
    open();
    await until(() => expect(engines).toHaveLength(1));
    expect(takeCpRegionFocus()).toBeNull();
    expect(claimWheelBurst(document.body).owner).toBe(document.body);
    // Shift is latched only for a finger.
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(isShiftLatched()).toBe(false);
    vi.unstubAllGlobals();
  });

  it('leaves nothing held for the canvas after it', async () => {
    show(<CpEditorMount />);
    const opened = open(from(DIAGONAL));
    await until(() => expect(engines).toHaveLength(1));
    act(() => setShiftLatched(true));
    claimWheelBurst(document.head);
    await press('Cancel');
    expect(opened.outcome).toBe('cancelled');
    expect(claimWheelBurst(document.body).owner).toBe(document.body);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(isShiftLatched()).toBe(false);
    vi.unstubAllGlobals();
  });

  it('answers unavailable where nothing shows it', async () => {
    const opened = open(from(DIAGONAL));
    await until(() => expect(opened.outcome).toBe('unavailable'));
    expect(said).toHaveBeenCalledOnce();
  });

  it('answers cancelled when it crashes, leaves a notice, and opens again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    view.crashes = true;
    show(<CpEditorMount />);
    const crashed = open(from(DIAGONAL));
    await until(() => expect(crashed.outcome).toBe('cancelled'));
    expect(events.closed.mock.lastCall![0].outcome).toBe('failed');
    expect(engines[0]!.closed).toBe(true);
    expect(document.body.textContent).toContain('This dialog stopped working');
    view.crashes = false;
    open(from(DIAGONAL));
    await until(() => expect(canvas()).not.toBeNull());
    expect(document.body.textContent).not.toContain('This dialog stopped working');
  });

  it('closes with the page it was opened on', async () => {
    const pages = [{ path: '/', element: <CpEditorMount />, children: [{ path: '*' }] }];
    const router = createMemoryRouter(pages, { initialEntries: ['/edit', '/diagram'] });
    show(<RouterProvider router={router} />);
    const opened = open(from(DIAGONAL));
    await until(() => expect(canvas()).not.toBeNull());
    await act(() => router.navigate(-1));
    expect(opened.outcome).toBe('cancelled');
    expect(editorWindow()).toBeNull();
  });

  it('closes with the app around it', async () => {
    show(<CpEditorMount />);
    const opened = open(from(DIAGONAL));
    show(null);
    await until(() => expect(opened.outcome).toBe('cancelled'));
  });

  it('keeps the pattern on screen when its engine dies, and carries on', async () => {
    show(<CpEditorMount />);
    const opened = open(from(DIAGONAL));
    await until(() => expect(canvas()).not.toBeNull());
    act(() => engines[0]!.crash());
    await until(() => expect(button('Keep editing')).toBeTruthy());
    expect(byRole(document, 'status', /Your crease pattern is still here/)).toBeTruthy();
    expect(canvas()).not.toBeNull();
    act(() => button('Keep editing').focus());
    await press('Keep editing');
    expect(editorWindow()!.contains(document.activeElement)).toBe(true);
    await until(() => expect(engines[1]!.calls).toContain('loadDocument'));
    expect(allByRole(document, 'status')).toEqual([]);
    expect(opened.outcome).toBeNull();
  });

  it('can be left, or asked again, when its engine dies before the pattern was in', async () => {
    show(<CpEditorMount />);
    let found = (_pattern: CpEditorPattern) => {};
    const opened = open(finding(() => new Promise((resolve) => (found = resolve))));
    await until(() => expect(engines).toHaveLength(1));
    act(() => engines[0]!.crash());
    await act(async () => found({ document: DIAGONAL }));
    await until(() => expect(button('Try again')).toBeTruthy());
    await press('Try again');
    await until(() => expect(engines).toHaveLength(2));
    await act(async () => found({ document: DIAGONAL }));
    await until(() => expect(canvas()).not.toBeNull());
    expect(opened.outcome).toBeNull();
  });
});
