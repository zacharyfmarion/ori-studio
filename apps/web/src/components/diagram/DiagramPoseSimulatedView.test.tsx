import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { KnownCreases } from '../../diagram/capture/captureCreases';
import type { DiagramSimulatedPose } from '../../diagram/capture/useDiagramSimulatedPose';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_SIMULATED_VIEW,
  type DiagramCpScope,
} from '../../diagram/document/diagramDocument';
import { DiagramPoseSimulatedView } from './DiagramPoseSimulatedView';

/**
 * Pose's Simulated view keeps its stage as it was: Fold's floor is the 3D
 * view's alone (`implementation-plans/pose-floor-rotation.md`, section 4).
 * The simulator is this file's, running.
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

it('lays nothing under its canvas: no floor on the Simulated view’s stage', () => {
  const props: ComponentProps<typeof DiagramPoseSimulatedView> = {
    stepId: 'step-1',
    scope: {} as DiagramCpScope,
    known: {} as KnownCreases,
    render: { foldPercent: 100, view: DEFAULT_SIMULATED_VIEW },
    style: DEFAULT_DIAGRAM_STYLE,
    annotations: null,
    onSave: async () => undefined,
    wantsSave: () => false,
    fallback: <img src="fallback.svg" alt="" />,
    // The transport goes to the detail's Pose bar, which is not this test's.
    toolbar: () => null,
  };
  act(() => root.render(<DiagramPoseSimulatedView {...props} />));
  expect(host.querySelector('[data-status="ready"] canvas')).not.toBeNull();
  expect(host.querySelector('[data-under]')).toBeNull();
  expect(host.querySelector('[data-fold-floor]')).toBeNull();
});
