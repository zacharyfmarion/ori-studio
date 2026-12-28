import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildDiagramLinkedPoseActions,
  type DiagramLinkedPoseAction,
} from '../../diagram/actions/diagramLinkedPoseActions';
import { publishOpenLinkedPose } from '../../diagram/capture/openLinkedPose';
import { publishOpenPoseTurn } from '../../diagram/capture/openPoseTurn';
import {
  createDiagram,
  DEFAULT_SIMULATED_VIEW,
  type DiagramCpRender,
  type DiagramSimulatedShape,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { cpStep, foldStepStep } from '../../diagram/document/diagramSteps.fixtures';
import { encodeSheetPoints } from '../../simulator/simulatorShape';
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

const t = ((_key: string, fallback: string) => fallback) as never;

/** `step` open in Pose, its verbs `actions`, Turn Model on unless said: what the pane reads of a linked pattern's pose. */
function openLinked(step: DiagramStep, actions: DiagramLinkedPoseAction[], turnModel = true) {
  act(() =>
    publishOpenLinkedPose(step.id, {
      actions,
      toolbar: actions,
      layerOrder: null,
      layerOrderEdit: null,
      editLayerOrder: async () => false,
      spatial: null,
      turnModel,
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
      simulate: async () => null,
      wantsSave: () => false,
      spread: null,
      preview: null,
    })
  );
}

it('never lists an Edit-linked step’s 3D turn in the Layers inspector, as the Step pane does', () => {
  const render = { mode: 'folded-3d' as const, camera: CAMERA, side: 'front' as const };
  const step = cpStep('step-3d', render);
  openLinked(
    step,
    buildDiagramLinkedPoseActions(
      { render, readOnly: false, busy: false, solutions: null, turnModel: true },
      { t, pose: vi.fn() }
    )
  );
  show(step, false);
  expect(angles()).not.toBeNull();
  show(step, true);
  expect(angles()).toBeNull();
  expect(host!.querySelector('[aria-label="Side"]')).not.toBeNull();
});

it('shows a Simulated step’s Folded layer order as the step keeps it, before Pose has its view up', () => {
  const checked = (kept: { foldedOrder?: true }) => {
    const step = cpStep('step-sim', {
      mode: 'simulated',
      foldPercent: 60,
      view: DEFAULT_SIMULATED_VIEW,
      ...kept,
    });
    openLinked(step, []);
    show(step, false);
    return host!
      .querySelector('[role="switch"][aria-label="Folded layer order"]')
      ?.getAttribute('aria-checked');
  };
  expect(checked({ foldedOrder: true })).toBe('true');
  expect(checked({})).toBe('false');
});

it('has a Simulated step’s turn too, under what the pane says of its picture, and never in the Layers inspector', () => {
  const render = { mode: 'simulated' as const, foldPercent: 60, view: DEFAULT_SIMULATED_VIEW };
  const step = cpStep('step-sim', render);
  const open = (turnModel: boolean) =>
    openLinked(
      step,
      buildDiagramLinkedPoseActions(
        { render, readOnly: false, busy: false, solutions: null, turnModel },
        { t, pose: vi.fn() }
      ),
      turnModel
    );
  open(true);
  show(step, false);
  expect(angles()).not.toBeNull();
  const light = host!.querySelector('[data-step-light]')!;
  expect(light.compareDocumentPosition(angles()!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  show(step, true);
  expect(angles()).toBeNull();
  open(false);
  show(step, false);
  expect(angles()).toBeNull();
});

describe('a Simulated picture’s line about what the hands left on it (D4)', () => {
  /** `count` faces pinned, at points of the sheet: what a step stores of them. */
  const pinsOf = (count: number) =>
    encodeSheetPoints(Array.from({ length: count }, (_, index) => [index / 10, 0.5, 0] as const));
  /** The step Simulated with `shape` stored, open in Pose; the pane's line, or null for none. */
  function lineFor(shape: DiagramSimulatedShape | undefined, main = false): string | null {
    const render: DiagramCpRender = {
      mode: 'simulated',
      foldPercent: 60,
      view: DEFAULT_SIMULATED_VIEW,
      ...(shape ? { shape } : {}),
    };
    const step = cpStep('step-sim', render);
    openLinked(
      step,
      buildDiagramLinkedPoseActions(
        { render, readOnly: false, busy: false, solutions: null },
        { t, pose: vi.fn() }
      ),
      false
    );
    show(step, main);
    const line = host!.querySelector('[data-simulated-hand]')?.textContent ?? null;
    if (main) {
      // Pose's alone, as a flat fold's held face is: the Layers inspector shows none of it.
      expect(host!.textContent).toBe('');
    } else {
      // Copy view from, whether its layers go in the finished fold's order, the step's light
      // (diagram-step-light D6), then the line when there is one.
      const light = host!.querySelector('[data-step-light]');
      expect(light).not.toBeNull();
      const said = `Folded layer order${light!.textContent}${line ?? ''}`;
      expect(host!.textContent!.endsWith(said)).toBe(true);
      expect(host!.textContent!.slice(0, -said.length)).toMatch(/^PoseCopy view from/);
    }
    return line;
  }
  const SHAPE = { sheet: 'sk1:sheet', state: 'ss1:AAAAAA==', settled: true };

  it('counts the pins, one face or several, and says a pull posed it', () => {
    expect(lineFor({ ...SHAPE, pins: pinsOf(3), posed: true })).toBe(
      'Pinned: 3 faces · Pulled by hand'
    );
    expect(lineFor({ ...SHAPE, pins: pinsOf(1), posed: true })).toBe(
      'Pinned: 1 face · Pulled by hand'
    );
  });

  it('says either half alone when the other is not there', () => {
    expect(lineFor({ ...SHAPE, pins: pinsOf(1) })).toBe('Pinned: 1 face');
    expect(lineFor({ ...SHAPE, pins: pinsOf(2) })).toBe('Pinned: 2 faces');
    expect(lineFor({ ...SHAPE, posed: true })).toBe('Pulled by hand');
  });

  it('has nothing to say of a picture the hands never touched, nor in the Layers inspector', () => {
    expect(lineFor({ ...SHAPE })).toBeNull();
    expect(lineFor(undefined)).toBeNull();
    // Another build's record, which Pose does not put back: nothing of it is read.
    expect(lineFor({ ...SHAPE, pins: pinsOf(2), posed: true, more: 1 })).toBeNull();
    // Pose's alone, as a flat fold's held face is.
    expect(lineFor({ ...SHAPE, pins: pinsOf(3), posed: true }, true)).toBeNull();
  });
});
