/**
 * A linked step's Held face row in the Step pane's Pose section
 * (`implementation-plans/hold-still-face.md`, P6): Auto or Picked, in the
 * Diagram's Picked/Auto row, after Side; Pick opens the step's Layer order
 * dialog with the Hold still pin pressed, through the open step's Pose;
 * Reset asks for the capture that puts the step back on its sheet's face.
 * Found by the row's label, its buttons by their words and data attribute.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDiagramLinkedPoseActions } from '../../diagram/actions/diagramLinkedPoseActions';
import { buildDiagramStepHeldFaceRow } from '../../diagram/actions/diagramStepHeldFaceActions';
import { publishOpenLinkedPose } from '../../diagram/capture/openLinkedPose';
import type { DiagramLinkedPose } from '../../diagram/capture/useDiagramLinkedPose';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import {
  createDiagram,
  DEFAULT_LAYER_SPREAD,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramHeldFace,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { cpStep } from '../../diagram/document/diagramSteps.fixtures';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { DiagramCaptureOutcome } from '../../store/workspaceStore/diagramCapture';
import { DiagramStepPose } from '../diagram/DiagramStepPose';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramStepPanel } from './DiagramStepPanel';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initialState = useWorkspaceStore.getInitialState();
const state = () => useWorkspaceStore.getState();
const t = ((_key: string, fallback: string) => fallback) as never;
const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'back', rotationDeg: 30, foldCase: 1 };
const OWN: DiagramHeldFace = { at: [0.25, 0.75], own: true };

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  useWorkspaceStore.setState(initialState, true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => publishOpenLinkedPose(null, null));
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  vi.unstubAllGlobals();
});

/** One linked step shown `render`, holding `held` (none: following its sheet since before held faces). */
function linkedStep(render: DiagramCpRender, held?: DiagramHeldFace): DiagramStep {
  const step = cpStep('step-f', render);
  const source = step.source as DiagramCpSource;
  return { ...step, source: held === undefined ? source : { ...source, held } };
}

/** The step open in Pose, its Pose published as its controller would, with `editLayerOrder` a spy. */
function openInPose(step: DiagramStep) {
  const editLayerOrder = vi.fn(async () => false);
  const render = (step.source as DiagramCpSource).render;
  act(() => {
    useWorkspaceStore.setState({
      diagram: { ...createDiagram({ newId: () => 'diagram-1' }), steps: [step] },
    });
    state().openDiagramStep(step.id);
    const actions = buildDiagramLinkedPoseActions(
      { render, readOnly: false, busy: false, solutions: { discovered: 1, hasNext: false } },
      { t, pose: vi.fn() }
    );
    const pose: DiagramLinkedPose = {
      actions,
      toolbar: actions,
      layerOrder: { count: '1' },
      layerOrderEdit: null,
      editLayerOrder,
      spatial: null,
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
    };
    publishOpenLinkedPose(step.id, pose);
  });
  act(() =>
    root?.render(
      <TooltipProvider>
        <DiagramStepPanel />
      </TooltipProvider>
    )
  );
  return editLayerOrder;
}

const rows = () => [...host!.querySelectorAll<HTMLElement>('[data-field-row]')];
const rowLabelled = (label: string) =>
  rows().find((row) => row.querySelector('[data-field-label]')?.textContent === label) ?? null;
const heldFaceRow = () => rowLabelled('Held face');
const verb = (id: string) =>
  heldFaceRow()?.querySelector<HTMLButtonElement>(`button[data-zoom-action="${id}"]`) ?? null;

describe('the Held face row', () => {
  it('reads Auto for a step that follows its sheet: Pick alone, on the row after Side', () => {
    openInPose(linkedStep(FLAT, 'middle'));
    const row = heldFaceRow()!;
    expect(row).not.toBeNull();
    expect(row.textContent).toContain('Auto');
    expect(row.querySelector('[title="Holds the same face as Edit"]')).not.toBeNull();
    expect([...row.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
      'Pick',
    ]);
    expect(verb('pick-held-face')!.title).toBe(
      'Choose the face that stays put, in the Layer order dialog'
    );
    // In Pose's order: Rotation, Side, Held face, Layer order.
    const labels = rows().map((each) => each.querySelector('[data-field-label]')?.textContent);
    expect(labels.indexOf('Held face')).toBe(labels.indexOf('Side') + 1);
    expect(labels.indexOf('Layer order')).toBeGreaterThan(labels.indexOf('Held face'));
  });

  it('reads Picked for a step holding a face of its own, with Reset after Pick', () => {
    openInPose(linkedStep(FLAT, OWN));
    const row = heldFaceRow()!;
    expect(row.textContent).toContain('Picked');
    expect(row.querySelector('[title="Holds a face picked for this step"]')).not.toBeNull();
    expect([...row.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
      'Pick',
      'Reset',
    ]);
    expect(verb('reset-held-face')!.title).toBe('Hold the same face as Edit again');
  });

  it('Pick opens the step’s Layer order dialog through its Pose, with the Hold still pin pressed', () => {
    const editLayerOrder = openInPose(linkedStep(FLAT, 'middle'));
    act(() => verb('pick-held-face')!.click());
    expect(editLayerOrder).toHaveBeenCalledOnce();
    expect(editLayerOrder).toHaveBeenCalledWith('edit', 'diagram_step', { armHold: true });
  });

  it('Reset asks for the capture that holds the same face as Edit again', () => {
    const step = linkedStep(FLAT, OWN);
    openInPose(step);
    const capture = vi.fn(async (): Promise<DiagramCaptureOutcome> => ({ status: 'busy' }));
    act(() => useWorkspaceStore.setState({ captureDiagramStep: capture }));
    act(() => verb('reset-held-face')!.click());
    expect(capture).toHaveBeenCalledOnce();
    expect(capture).toHaveBeenCalledWith(
      'step-f',
      expect.objectContaining({
        render: { ...FLAT, side: 'front', rotationDeg: 0 },
        kind: 'diagram-capture',
        label: 'Hold the same face as Edit',
        hold: { follow: 'sheet', held: { at: [0.25, 0.75] } },
      })
    );
  });

  it('holds both verbs on a read-only diagram and while a capture of the step runs', () => {
    const editLayerOrder = openInPose(linkedStep(FLAT, OWN));
    const capture = vi.fn(async (): Promise<DiagramCaptureOutcome> => ({ status: 'busy' }));
    act(() => useWorkspaceStore.setState({ captureDiagramStep: capture, diagramReadOnly: true }));
    for (const id of ['pick-held-face', 'reset-held-face']) {
      expect(verb(id)!.getAttribute('aria-disabled'), id).toBe('true');
      expect(verb(id)!.title, id).toBe(
        'This diagram was made with a newer Ori Studio and opens read-only'
      );
      act(() => verb(id)!.click());
    }
    act(() =>
      useWorkspaceStore.setState({
        diagramReadOnly: false,
        diagramCaptures: { 'step-f': { runId: null } },
      })
    );
    for (const id of ['pick-held-face', 'reset-held-face']) {
      expect(verb(id)!.getAttribute('aria-disabled'), id).toBe('true');
      expect(verb(id)!.getAttribute('aria-busy'), id).toBe('true');
      expect(verb(id)!.title, id).toBe('Its picture is being captured');
      act(() => verb(id)!.click());
    }
    expect(editLayerOrder).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
  });

  it.each([
    ['folded in 3D', { mode: 'folded-3d', side: 'front', camera: { yaw: 0, pitch: 0, zoom: 1 } }],
    ['shown as its crease pattern', { mode: 'crease-pattern', rotationDeg: 0 }],
  ] as const)('is not there for a step %s', (_case, render) => {
    openInPose(linkedStep(render as DiagramCpRender, OWN));
    expect(rowLabelled('Side') ?? rowLabelled('Rotation')).not.toBeNull();
    expect(heldFaceRow()).toBeNull();
  });

  it('is not there in Perspective, where its pose is the camera and Rotation and Side are hidden too', () => {
    const perspective: DiagramCpRender = {
      ...FLAT,
      spread: DEFAULT_LAYER_SPREAD,
      presentation: { kind: 'perspective', camera: DEFAULT_FOLDED_3D_CAMERA, orderSide: 'front' },
    };
    openInPose(linkedStep(perspective, OWN));
    expect(rowLabelled('Layer order')).not.toBeNull();
    expect([rowLabelled('Rotation'), rowLabelled('Side'), heldFaceRow()]).toEqual([
      null,
      null,
      null,
    ]);
  });

  it('is not one of the main rows the Pages view’s Layers inspector shows', () => {
    const step = linkedStep(FLAT, OWN);
    openInPose(step);
    const heldFace = buildDiagramStepHeldFaceRow(
      { render: FLAT, picked: true, readOnly: false, busy: false, seeThrough: false },
      { t, pick: vi.fn(), reset: vi.fn() }
    );
    act(() =>
      root?.render(
        <TooltipProvider>
          <DiagramStepPose step={step} actions={[]} heldFace={heldFace} main />
        </TooltipProvider>
      )
    );
    expect(rowLabelled('Side')).not.toBeNull();
    expect(heldFaceRow()).toBeNull();
  });
});
