import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Fold's code, as the gateway imports it. */
vi.mock('../../workspaces/foldEntry', async () => {
  const { PreviewDialogPage } = await import('../ui/PreviewDialog');
  return {
    DiagramVideoExportPage: ({ active, close }: { active: boolean; close: () => void }) => (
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
const gateway = vi.hoisted(() => ({ loadFold: vi.fn() }));
vi.mock('../../workspaces/foldGateway', async (original) => {
  const own = await original<typeof import('../../workspaces/foldGateway')>();
  gateway.loadFold.mockImplementation(own.loadFold);
  return { ...own, loadFold: gateway.loadFold };
});

import { byRole } from '../../test/roleQueries';
import { resetFoldForTest } from '../../workspaces/foldGateway';
import { PreviewDialogFrame } from '../ui/PreviewDialog';
import { DiagramVideoPage } from './DiagramVideoPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const close = vi.fn();

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  resetFoldForTest();
  vi.clearAllMocks();
});

const render = () =>
  act(() =>
    root.render(
      <PreviewDialogFrame title="Export diagram" icon={null} returnFocus={null}>
        <DiagramVideoPage active close={close} />
      </PreviewDialogFrame>
    )
  );
const settle = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  });
const button = (name: string) => byRole(host, 'button', name) as HTMLButtonElement;

describe('the Diagram’s Video tab', () => {
  it('is there before what makes a video has come, and can be closed', async () => {
    render();
    expect(button('Export video').getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[role="alert"]')).toBeNull();
    act(() => button('Cancel').click());
    expect(close).toHaveBeenCalledOnce();
    await settle();
    expect(host.textContent).toContain('The video');
  });

  it('says so when that does not come, and leaves the reload that fetches it to a press', async () => {
    gateway.loadFold.mockImplementationOnce(() => Promise.reject(new Error('offline')));
    render();
    await settle();
    expect(gateway.loadFold).toHaveBeenCalledExactlyOnceWith({ reload: false });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      'The video export couldn’t be loaded. Check your connection, then reload Ori Studio.'
    );
    expect(button('Reload')).not.toBeNull();
    expect(button('Cancel').disabled).toBe(false);
  });
});
