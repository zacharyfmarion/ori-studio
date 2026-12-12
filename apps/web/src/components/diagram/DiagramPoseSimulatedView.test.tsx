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
import type { DiagramSimulatedHand } from '../../diagram/capture/useDiagramSimulatedHand';
import type { SimulatorToolId } from '../../simulator/tools/types';
import { accessibleName, allByRole, byRole } from '../../test/roleQueries';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramPoseSimulatedView } from './DiagramPoseSimulatedView';

/**
 * Pose's Simulated view keeps its stage as it was: Fold's floor is the 3D
 * view's alone (`implementation-plans/pose-floor-rotation.md`, section 4).
 * A step whose saved shape this build cannot put back keeps its picture, with
 * Fold Again (`implementation-plans/diagram-outdated-simulated-shape.md`).
 * While it runs, the simulator's tools are on its canvas and its rail
 * (`implementation-plans/diagram-pose-simulator-tools.md`). The simulator is
 * this file's.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const simulated = vi.hoisted(() => ({ pose: null as DiagramSimulatedPose | null }));
vi.mock('../../diagram/capture/useDiagramSimulatedPose', () => ({
  useDiagramSimulatedPose: () => simulated.pose,
}));
const layout = vi.hoisted(() => ({ phone: false }));
vi.mock('../../platform/phoneLayout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/phoneLayout')>()),
  useIsPhoneLayout: () => layout.phone,
}));
/** What the canvas was handed of the tools. */
const canvas = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));
vi.mock('../../simulator/SimulatorViewport', () => ({
  SimulatorViewport: (props: { ariaLabel?: string; className?: string; title?: string }) => {
    canvas.props = props;
    return <canvas aria-label={props.ariaLabel} title={props.title} className={props.className} />;
  },
}));

const TOOL_INPUT = { mode: 'pin', enabled: true, onGesture: () => undefined };
const HIGHLIGHTS = { faces: [3] };

/** The tools on the canvas, `id` in hand. */
function fakeHand(id: SimulatorToolId = 'orbit', enabled = true): DiagramSimulatedHand {
  const button = (tool: SimulatorToolId, label: string) => ({
    id: tool,
    icon: tool,
    label,
    description: '',
    shortcut: `simulator.tool.${tool}`,
    active: tool === id,
    badge: false,
    select: () => undefined,
  });
  return {
    tools: { tool: { id }, enabled, toolInput: TOOL_INPUT, highlights: HIGHLIGHTS },
    actions: { rail: [button('orbit', 'Orbit'), button('pin', 'Pin'), button('pull', 'Pull')] },
    pulling: () => false,
  } as unknown as DiagramSimulatedHand;
}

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
    hand: fakeHand(),
  };
  layout.phone = false;
  canvas.props = null;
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

it('puts the simulator’s tools on its canvas: their input, the pins’ tint, and a rail on the stage', () => {
  show();
  expect(canvas.props).toMatchObject({ toolInput: TOOL_INPUT, highlights: HIGHLIGHTS });
  const rail = byRole(host, 'toolbar', 'Simulator tools');
  expect(rail.hasAttribute('data-floating')).toBe(true);
  expect(allByRole(rail, 'button').map(accessibleName)).toEqual(['Orbit', 'Pin', 'Pull']);
  // Over the stage, beside the canvas: nothing on the stage moves for it.
  expect(rail.closest('[data-status="ready"]')).not.toBeNull();
  expect(rail.contains(host.querySelector('canvas'))).toBe(false);
});

it('shows the rail only while the simulator is ready, and never on a phone', () => {
  simulated.pose = { ...simulated.pose!, status: 'loading' };
  show();
  expect(allByRole(host, 'toolbar').map(accessibleName)).not.toContain('Simulator tools');
  simulated.pose = { ...simulated.pose, status: 'ready' };
  layout.phone = true;
  show();
  expect(allByRole(host, 'toolbar').map(accessibleName)).not.toContain('Simulator tools');
});

it('says what a drag does with the tool in hand, in Pose’s own words under Orbit', () => {
  show();
  const orbitCanvas = host.querySelector('canvas')!;
  expect(orbitCanvas.getAttribute('aria-label')).toBe('Simulated model: drag to turn it');
  expect(orbitCanvas.hasAttribute('title')).toBe(false);
  simulated.pose = { ...simulated.pose!, hand: fakeHand('pin') };
  show();
  const pinCanvas = host.querySelector('canvas')!;
  expect(pinCanvas.getAttribute('aria-label')).toMatch(/pin it/);
  expect(pinCanvas.getAttribute('title')).toBe(
    'Drag a box or click a face to pin it, scroll to zoom'
  );
});
