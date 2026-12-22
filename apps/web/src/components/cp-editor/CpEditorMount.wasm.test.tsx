import { act } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wasmAvailable } from '../../cp-editor/inProcessCpKernel.testSupport';
import { engines, square, starting } from '../../cp-editor/privateCpEditor.testSupport';
import {
  registerCpCamera,
  type CpCameraHandle,
} from '../../cp-workspace/renderer/cpCameraRegistry';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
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
const from = (
  document: OristudioCpDocumentSnapshot | (() => Promise<OristudioCpDocumentSnapshot>)
) => ({ start: { kind: 'previous', document, byline: 'from step 4' } as const });

let said: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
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

  it('has nothing to press but its own ways out when it opens on nothing', async () => {
    show(<CpEditorMount />);
    open();
    await until(() => expect(engines).toHaveLength(1));
    expect(document.querySelector('[data-cp-editor-empty]')!.textContent).toBe('');
    expect(canvas()).toBeNull();
    expect(button('Cancel')).toBeTruthy();
  });

  it('is there while its pattern is fetched, and can be left', async () => {
    show(<CpEditorMount />);
    const opened = open(from(() => new Promise(() => undefined)));
    await until(() => expect(engines).toHaveLength(1));
    expect(editorWindow()!.textContent).toContain('Opening the crease pattern…');
    await press('Cancel');
    expect(opened.outcome).toBe('cancelled');
    expect(engines[0]!.closed).toBe(true);
  });

  it('is empty, and says so, when its pattern could not be had', async () => {
    show(<CpEditorMount />);
    open(from(() => Promise.reject(new Error('no such step'))));
    await until(() =>
      expect(document.querySelector('[data-cp-editor-empty]')?.textContent).toBe(
        'This crease pattern couldn’t be opened.'
      )
    );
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
    await until(() => expect(button('Carry on')).toBeTruthy());
    expect(byRole(document, 'status', /nothing is lost/)).toBeTruthy();
    expect(canvas()).not.toBeNull();
    act(() => button('Carry on').focus());
    await press('Carry on');
    expect(editorWindow()!.contains(document.activeElement)).toBe(true);
    await until(() => expect(engines[1]!.calls).toContain('loadDocument'));
    expect(allByRole(document, 'status')).toEqual([]);
    expect(opened.outcome).toBeNull();
  });

  it('can be left, or asked again, when its engine dies before the pattern was in', async () => {
    show(<CpEditorMount />);
    let give: (document: OristudioCpDocumentSnapshot) => void = () => undefined;
    const opened = open(
      from(
        () =>
          new Promise((resolve) => {
            give = resolve;
          })
      )
    );
    await until(() => expect(engines).toHaveLength(1));
    act(() => engines[0]!.crash());
    await act(async () => give(DIAGONAL));
    await until(() => expect(button('Try again')).toBeTruthy());
    await press('Try again');
    await until(() => expect(engines).toHaveLength(2));
    await act(async () => give(DIAGONAL));
    await until(() => expect(canvas()).not.toBeNull());
    expect(opened.outcome).toBeNull();
  });
});
