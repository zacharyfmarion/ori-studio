import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PostHogClientLike } from '../../analytics/bootstrap';
import { AnalyticsRuntimeProvider } from '../../analytics/runtime';
import type { KnownCreases } from '../../diagram/capture/captureCreases';
import type { DiagramSimulatedPose } from '../../diagram/capture/useDiagramSimulatedPose';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_SIMULATED_VIEW,
  type DiagramCpScope,
} from '../../diagram/document/diagramDocument';
import { accessibleName, allByRole, byRole } from '../../test/roleQueries';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramPoseSimulatedView } from './DiagramPoseSimulatedView';

/**
 * Pose's Simulated view keeps its stage as it was: Fold's floor is the 3D
 * view's alone (`implementation-plans/pose-floor-rotation.md`, section 4).
 * A step whose saved shape this build cannot put back keeps its picture, with
 * Fold Again (`implementation-plans/diagram-outdated-simulated-shape.md`).
 * The simulator is this file's.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const simulated = vi.hoisted(() => ({ pose: null as DiagramSimulatedPose | null }));
vi.mock('../../diagram/capture/useDiagramSimulatedPose', () => ({
  useDiagramSimulatedPose: () => simulated.pose,
}));
vi.mock('../../simulator/SimulatorViewport', () => ({
  SimulatorViewport: (props: { ariaLabel?: string; className?: string }) => (
    <canvas aria-label={props.ariaLabel} className={props.className} />
  ),
}));

const PROPS: ComponentProps<typeof DiagramPoseSimulatedView> = {
  stepId: 'step-1',
  scope: {} as DiagramCpScope,
  known: {} as KnownCreases,
  render: { foldPercent: 100, view: DEFAULT_SIMULATED_VIEW },
  style: DEFAULT_DIAGRAM_STYLE,
  annotations: null,
  onSave: async () => undefined,
  wantsSave: () => false,
  fallback: <img src="fallback.svg" alt="" />,
  // The transport goes to the detail's Pose bar: here a toolbar of its own.
  toolbar: (transport) => <div role="toolbar">{transport}</div>,
};

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  simulated.pose = {
    status: 'ready',
    error: null,
    viewportRef: { current: null },
    runtime: { gpuActive: true, setRenderSettings: () => undefined },
    pushCamera: () => undefined,
    view: DEFAULT_SIMULATED_VIEW,
    size: null,
    atStored: true,
    held: false,
    resume: () => undefined,
    foldAgain: () => undefined,
    playing: false,
    foldPercent: 100,
    togglePlay: () => undefined,
    step: () => undefined,
    scrub: () => undefined,
    rewind: () => undefined,
  };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function fakeClient() {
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

function shown(client: ReturnType<typeof fakeClient>): number {
  return client.capture.mock.calls.filter((call) => call[0] === 'diagram outdated shape shown')
    .length;
}

/** The view, its analytics going to `client`, and the bar's tooltips provided. */
function show(client: PostHogClientLike | null = null) {
  act(() =>
    root.render(
      <AnalyticsRuntimeProvider client={client}>
        <TooltipProvider>
          <DiagramPoseSimulatedView {...PROPS} />
        </TooltipProvider>
      </AnalyticsRuntimeProvider>
    )
  );
}

it('lays nothing under its canvas: no floor on the Simulated view’s stage', () => {
  show();
  expect(host.querySelector('[data-status="ready"] canvas')).not.toBeNull();
  expect(host.querySelector('[data-under]')).toBeNull();
  expect(host.querySelector('[data-fold-floor]')).toBeNull();
});

it('keeps the picture of a step whose saved shape this build cannot put back, with Fold Again', () => {
  const foldAgain = vi.fn();
  simulated.pose = { ...simulated.pose!, status: 'outdated', foldAgain };
  const client = fakeClient();
  show(client);
  // The stored picture shows; the paused model stays laid out, hidden, for Fold Again.
  expect(host.querySelector('img[src="fallback.svg"]')).not.toBeNull();
  expect(host.querySelector('[data-status="outdated"]')?.hasAttribute('data-hidden')).toBe(true);
  expect(byRole(host, 'status', /can’t put it back/).textContent).toBe(
    'An earlier version saved its shape, and this one can’t put it back. Its picture stays as it is.'
  );
  // The transport waits for Fold Again.
  expect(byRole(host, 'button', 'Play').hasAttribute('disabled')).toBe(true);
  // Counted once per showing, not per render.
  expect(shown(client)).toBe(1);
  show(client);
  expect(shown(client)).toBe(1);

  act(() => byRole(host, 'button', 'Fold Again').click());
  expect(foldAgain).toHaveBeenCalledOnce();
});

it('offers Fold Again only beside that line', () => {
  simulated.pose = { ...simulated.pose!, status: 'no-gpu' };
  const client = fakeClient();
  show(client);
  expect(byRole(host, 'status', /needs WebGL2/)).toBeTruthy();
  expect(allByRole(host, 'button').map(accessibleName)).not.toContain('Fold Again');
  expect(shown(client)).toBe(0);
});
