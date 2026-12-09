import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildDiagramLinkedPoseActions } from '../../diagram/actions/diagramLinkedPoseActions';
import { publishOpenLinkedPose } from '../../diagram/capture/openLinkedPose';
import { publishOpenPoseTurn } from '../../diagram/capture/openPoseTurn';
import { createDiagram, type DiagramStep } from '../../diagram/document/diagramDocument';
import { cpStep, foldStepStep } from '../../diagram/document/diagramSteps.fixtures';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramStepPose } from './DiagramStepPose';

// The Fold session is not this test's: a Fold step's link is told against no replay.
vi.mock('../../diagram/fold/useFoldLinkContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/fold/useFoldLinkContext')>()),
  useFoldLinkContext: () => ({ sequences: [], replay: null }),
}));

/**
 * Turn Model's angles are the Step pane's alone (L8): the Pages view's Layers
 * inspector, which lists a step's main pose rows (`main`), never shows them,
 * whatever Turn Model and the open view say. The pane's own placing of them
 * is pinned with the pane (`panels/DiagramStepPanel.test.tsx`).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initialState = useWorkspaceStore.getInitialState();
let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  useWorkspaceStore.setState(initialState, true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  act(() => publishOpenPoseTurn(null, null));
  act(() => publishOpenLinkedPose(null, null));
});

const CAMERA = { yaw: Math.PI / 4, pitch: -0.955, zoom: 1 };
const TURN = { frontBack: 10, leftRight: 20, spin: 30 };

function show(step: DiagramStep, main: boolean) {
  act(() => {
    useWorkspaceStore.setState({
      diagram: { ...createDiagram({ newId: () => 'diagram-1' }), steps: [step] },
    });
    useWorkspaceStore.getState().setDiagramPoseTurnModel(true);
    publishOpenPoseTurn(step.id, { turn: TURN, setRing: vi.fn() });
  });
  act(() =>
    root?.render(
      <TooltipProvider>
        <DiagramStepPose step={step} actions={[]} main={main} />
      </TooltipProvider>
    )
  );
}

const angles = () => host!.querySelector('[data-fold-rotate-3d]');

it('never lists a Fold step’s 3D turn in the Layers inspector, as the Step pane does', () => {
  const step = foldStepStep('step-f3d', {
    moment: 'after',
    render: { mode: 'folded-3d', camera: CAMERA, side: 'front' },
  });
  show(step, false);
  expect(angles()).not.toBeNull();
  // Each swatch in its ring's ink on the stage, where the rings are drawn.
  expect(
    Array.from(angles()!.querySelectorAll('[data-ring]')).map((swatch) =>
      swatch.getAttribute('data-ground')
    )
  ).toEqual(['stage', 'stage', 'stage']);
  show(step, true);
  expect(angles()).toBeNull();
  // Its main rows are still there: the side it is seen from.
  expect(host!.querySelector('[aria-label="Side"]')).not.toBeNull();
});

it('never lists an Edit-linked step’s 3D turn in the Layers inspector, as the Step pane does', () => {
  const render = { mode: 'folded-3d' as const, camera: CAMERA, side: 'front' as const };
  const step = cpStep('step-3d', render);
  const t = ((_key: string, fallback: string) => fallback) as never;
  const actions = buildDiagramLinkedPoseActions(
    { render, readOnly: false, busy: false, solutions: null, turnModel: true },
    { t, pose: vi.fn() }
  );
  act(() =>
    publishOpenLinkedPose(step.id, {
      actions,
      toolbar: actions,
      layerOrder: null,
      layerOrderEdit: null,
      editLayerOrder: async () => false,
      spatial: null,
      turnModel: true,
      connected: null,
      connectedPreparing: false,
      connectedSpread: null,
      setPresentation: async () => {},
      onReveal: () => {},
      onCamera: () => {},
      registerLiveView: () => () => {},
      turn: null,
      showAs: async () => true,
      setSide: async () => true,
      setFlipCreases: async () => true,
      simulate: async () => {},
      wantsSave: () => false,
      spread: null,
      preview: null,
    })
  );
  show(step, false);
  expect(angles()).not.toBeNull();
  show(step, true);
  expect(angles()).toBeNull();
  expect(host!.querySelector('[aria-label="Side"]')).not.toBeNull();
});
