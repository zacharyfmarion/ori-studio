import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostHogClientLike } from '../bootstrap';
import { AnalyticsRuntimeProvider } from '../runtime';
import { trackFoldViewOrbited } from '../trackFold';
import { useFold3dViewShownEvent } from '../useFold3dViewShownEvent';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeFakeClient() {
  return {
    init: vi.fn(),
    register: vi.fn(),
    opt_in_capturing: vi.fn(),
    opt_out_capturing: vi.fn(),
    identify: vi.fn(),
    capture: vi.fn(),
    reset: vi.fn(),
  } satisfies PostHogClientLike;
}

const events = (client: ReturnType<typeof makeFakeClient>, name: string) =>
  client.capture.mock.calls.filter((call) => call[0] === name).map((call) => call[1]);

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

/** The folded pane's 3D view, as it mounts: `step` is the 3D state on screen, `drawer` who draws it. */
function View({ step, drawer = 'gpu' }: { step: string; drawer?: 'gpu' | 'cpu' | null }) {
  useFold3dViewShownEvent(drawer);
  return createElement('span', { 'data-step': step });
}

function render(client: PostHogClientLike, node: ReactNode) {
  act(() => {
    root.render(createElement(AnalyticsRuntimeProvider, { client, children: node }));
  });
}

describe('useFold3dViewShownEvent', () => {
  it('fires once as the 3D view mounts, saying only who draws it, and not again across 3D steps', () => {
    const client = makeFakeClient();
    render(client, createElement(View, { step: 's1' }));
    render(client, createElement(View, { step: 's2' }));
    const shown = events(client, 'fold 3d view shown');
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ drawer: 'gpu' });
    expect(shown[0] ?? {}).not.toHaveProperty('yaw');
  });

  it('waits for the worker’s answer, and carries the first one: the pane’s own canvas where the worker cannot draw', () => {
    const client = makeFakeClient();
    render(client, createElement(View, { step: 's1', drawer: null }));
    expect(events(client, 'fold 3d view shown')).toHaveLength(0);
    render(client, createElement(View, { step: 's1', drawer: 'cpu' }));
    // A mesh the worker failed to load later does not count the view again.
    render(client, createElement(View, { step: 's2', drawer: 'gpu' }));
    const shown = events(client, 'fold 3d view shown');
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ drawer: 'cpu' });
  });

  it('fires again each time the pane goes 3D after being flat', () => {
    const client = makeFakeClient();
    render(client, createElement(View, { step: 's1' }));
    render(client, null);
    render(client, createElement(View, { step: 's3' }));
    expect(events(client, 'fold 3d view shown')).toHaveLength(2);
  });
});

describe('trackFoldViewOrbited', () => {
  it('sends `fold view orbited` with no angle', () => {
    const client = makeFakeClient();
    render(client, null);
    trackFoldViewOrbited();
    const orbited = client.capture.mock.calls.filter((call) => call[0] === 'fold view orbited');
    expect(orbited).toHaveLength(1);
    expect(
      Object.keys((orbited[0]?.[1] as Record<string, unknown> | undefined) ?? {}).filter(
        (key) => !key.startsWith('$')
      )
    ).toEqual(expect.not.arrayContaining(['yaw', 'pitch', 'angle']));
  });
});
