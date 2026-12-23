/** Leaving the window with the browser's Back, and what every other way of closing leaves in its history. */
import { act } from 'react';
import { createBrowserRouter, Outlet, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CpEditorRequest } from '../../cp-editor/cpEditorGateway';
import { wasmAvailable } from '../../cp-editor/inProcessCpKernel.testSupport';
import { engines, starting } from '../../cp-editor/privateCpEditor.testSupport';
import { navigateTo, setAppRouter } from '../../routing/appRouter';
import { listenBeforeRouter } from '../../routing/movesFirst';
import { useWelcomeDiscardGuard } from '../../routing/useWelcomeDiscardGuard';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { PHONE, stubDevice } from '../../test/device';
import { queryByRole } from '../../test/roleQueries';
import { CommandDialogModal } from '../CommandDialogModal';
import { CpEditorMount } from './CpEditorMount';
import {
  button,
  canvas,
  EditorOnScreen,
  editorWindow,
  key,
  open,
  press,
  setUpWindow,
  show,
  tearDownWindow,
  until,
} from './cpEditorWindow.testSupport';
import { drawDiagonal } from './openCpEditor.testSupport';

vi.mock('../../engines/cpTaskSession', async () => {
  const { testTaskSession } = await import('../../cp-editor/privateCpEditor.testSupport');
  return { createCpTaskSession: testTaskSession };
});
vi.mock('../../monitoring', () => ({ reportError: vi.fn() }));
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

function App() {
  useWelcomeDiscardGuard();
  return (
    <>
      <Outlet />
      <CpEditorMount />
      <EditorOnScreen />
      <CommandDialogModal />
    </>
  );
}

let router: ReturnType<typeof createBrowserRouter> | null = null;
/** What happens on the next move of the browser's history, before the app hears of it. */
let beforeTheApp: (() => void) | null = null;
window.addEventListener('popstate', () => {
  const happens = beforeTheApp;
  beforeTheApp = null;
  happens?.();
});
const here = () => router!.state.location.pathname;
/** A window's entry is on top. */
const inWindow = () => router!.state.location.state !== null;
const question = () =>
  queryByRole(document, 'dialog', 'Discard unsaved changes?') ??
  queryByRole(document, 'alertdialog', 'Discard unsaved changes?');

/** Every turn of the browser's history that is due, one after the other, and what the app makes of each. */
const settle = async () => {
  for (let turn = 0; turn < 6; turn += 1) {
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));
  }
};
const back = async () => {
  act(() => window.history.back());
  await settle();
};
const go = async (path: string) => {
  act(() => void navigateTo(path));
  await settle();
};

/** The window open on a square, from the Diagram, which was opened from `/fold`. */
async function openWindow(given: Partial<CpEditorRequest> = {}) {
  const opened = open(given);
  await until(() => button('Start with a blank square'));
  await press('Start with a blank square');
  await until(() => expect(canvas()).not.toBeNull());
  await settle();
  expect(inWindow()).toBe(true);
  return opened;
}

beforeEach(async () => {
  setUpWindow();
  view.crashes = false;
  window.history.pushState(null, '', '/fold');
  listenBeforeRouter();
  router = createBrowserRouter([
    { path: '/', element: <App />, children: [{ path: '*', element: null }] },
  ]);
  setAppRouter(router);
  show(<RouterProvider router={router} />);
  await go('/diagram');
});
afterEach(async () => {
  tearDownWindow();
  // A window that was left open takes its entry back.
  await settle();
  router?.dispose();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  useLayoutStore.setState(useLayoutStore.getInitialState(), true);
});

/** The next Back leaves the Diagram: the window has left nothing in between. */
async function expectNothingLeft() {
  await settle();
  expect(editorWindow()).toBeNull();
  expect([here(), inWindow()]).toEqual(['/diagram', false]);
  await back();
  expect(here()).toBe('/fold');
}

describe.skipIf(!wasmAvailable)('the browser’s Back in the editor’s window', () => {
  it('closes it, and leaves the Diagram on screen', async () => {
    const before = window.history.length;
    const opened = await openWindow();
    expect(window.history.length).toBe(before + 1);
    await back();
    expect(opened.outcome).toBe('cancelled');
    expect(question()).toBeNull();
    await expectNothingLeft();
  });

  it('asks about a pattern that has changed, and goes on once it is let go', async () => {
    const opened = await openWindow();
    await drawDiagonal();
    await back();
    expect(question()).not.toBeNull();
    expect(inWindow()).toBe(true);
    await press('Discard');
    await settle();
    expect(opened.outcome).toBe('cancelled');
    await expectNothingLeft();
  });

  it('is “Keep editing” to its own question, and can be asked again', async () => {
    const opened = await openWindow();
    await drawDiagonal();
    await back();
    await press('Keep editing');
    await settle();
    expect([opened.outcome, inWindow()]).toEqual([null, true]);
    await back();
    expect(question()).not.toBeNull();
    await back();
    expect(question()).toBeNull();
    expect([opened.outcome, inWindow()]).toEqual([null, true]);
  });

  it('is one Back, pressed twice while the page was busy', async () => {
    const opened = await openWindow();
    await drawDiagonal();
    // The second is on its way before the app has made anything of the first.
    beforeTheApp = () => window.history.back();
    await back();
    expect(question()).not.toBeNull();
    await press('Keep editing');
    await settle();
    expect([opened.outcome, inWindow(), window.location.pathname]).toEqual([
      null,
      true,
      '/diagram',
    ]);
    await back();
    await press('Discard');
    await settle();
    expect(opened.outcome).toBe('cancelled');
    await expectNothingLeft();
  });

  it('goes on, once, when the window goes while it waits for the answer', async () => {
    const opened = await openWindow();
    await drawDiagonal();
    await back();
    expect(question()).not.toBeNull();
    act(() => useLayoutStore.setState({ activeWorkspace: 'fold' }));
    await settle();
    expect(question()).toBeNull();
    expect(opened.outcome).toBe('cancelled');
    await expectNothingLeft();
  });

  it('closes a sheet first', async () => {
    stubDevice(PHONE);
    const opened = await openWindow();
    await press('Tools');
    expect(queryByRole(document, 'dialog', 'Tools')).not.toBeNull();
    await back();
    expect(queryByRole(document, 'dialog', 'Tools')).toBeNull();
    expect([opened.outcome, inWindow()]).toEqual([null, true]);
    await back();
    expect(opened.outcome).toBe('cancelled');
  });

  it('stops the step on its way, as Cancel does', async () => {
    let signal: AbortSignal | null = null;
    const opened = await openWindow({
      commit: (_draft, given) => {
        signal = given;
        return new Promise(() => undefined);
      },
    });
    await drawDiagonal();
    await until(() => expect(button('Add step').getAttribute('aria-disabled')).toBeNull());
    await press('Add step');
    await until(() => expect(signal).not.toBeNull());
    await back();
    expect(signal!.aborted).toBe(true);
    expect(question()).toBeNull();
    expect([opened.outcome, inWindow()]).toEqual([null, true]);
  });
});

describe.skipIf(!wasmAvailable)('the entry of the editor’s window', () => {
  it.each([
    ['Cancel', () => press('Cancel')],
    ['Escape', () => key('Escape')],
    ['its close button', () => press('Close Draw pattern')],
    [
      'Add step',
      async () => {
        await until(() => expect(button('Add step').getAttribute('aria-disabled')).toBeNull());
        await press('Add step');
      },
    ],
  ])('goes with %s', async (_how, close) => {
    await openWindow();
    await close();
    await expectNothingLeft();
  });

  it('goes with a changed pattern that is let go, and nothing asks twice', async () => {
    await openWindow();
    await drawDiagonal();
    await press('Cancel');
    await press('Discard');
    await settle();
    expect(question()).toBeNull();
    await expectNothingLeft();
  });

  it('goes with a crash', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    view.crashes = true;
    const opened = open();
    await until(() => button('Start with a blank square'));
    await press('Start with a blank square');
    await until(() => expect(opened.outcome).toBe('cancelled'));
    await expectNothingLeft();
  });

  it('goes with an engine that does not start', async () => {
    starting.fails = new Error('no worker');
    const opened = open();
    await until(() => expect(opened.outcome).toBe('unavailable'));
    await expectNothingLeft();
  });

  it('is there again for a window opened as the last one closes', async () => {
    await openWindow();
    await press('Cancel');
    const opened = open();
    await until(() => expect(engines).toHaveLength(2));
    await settle();
    expect(inWindow()).toBe(true);
    await back();
    expect(opened.outcome).toBe('cancelled');
    await expectNothingLeft();
  });
});

describe.skipIf(!wasmAvailable)('leaving the Diagram with the editor’s window open', () => {
  it('closes it, and takes nothing back from under the new page', async () => {
    const opened = await openWindow();
    await go('/edit');
    expect([opened.outcome, here()]).toEqual(['cancelled', '/edit']);
  });

  it('asks first about a pattern that has changed', async () => {
    const opened = await openWindow();
    await drawDiagonal();
    await go('/edit');
    expect(question()).not.toBeNull();
    await press('Keep editing');
    await settle();
    expect([opened.outcome, here()]).toEqual([null, '/diagram']);
    await go('/edit');
    await press('Discard');
    await settle();
    expect([opened.outcome, here()]).toEqual(['cancelled', '/edit']);
  });

  it('asks about the project after the pattern, on the way to the start screen', async () => {
    const opened = await openWindow();
    await drawDiagonal();
    act(() => useWorkspaceStore.setState({ dirty: true }));
    await go('/welcome');
    expect(question()!.textContent).toContain('Your changes will be lost.');
    await press('Discard');
    await settle();
    expect(question()!.textContent).toContain('Return to the start screen');
    await press('Discard');
    await settle();
    expect([opened.outcome, here()]).toEqual(['cancelled', '/welcome']);
  });
});
