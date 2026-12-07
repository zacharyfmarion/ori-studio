import '../../layer-spread/captureWorker.testSupport';
/**
 * The Held face row's Reset (`implementation-plans/hold-still-face.md`, P6,
 * P7): a step holding a face picked for it alone, put back on its sheet's —
 * the capture it asks for, with the store's capture stubbed; and what it
 * lands, through the store over the capture fixtures' kernel.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import type { LayerOrderSource } from '../../lib/layerOrder/layerOrderRequest';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { DiagramCaptureOutcome } from '../../store/workspaceStore/diagramCapture';
import {
  setLinkedLayerOrder,
  stepById,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramHeldFace,
} from '../document/diagramDocument';
import { stepsIn } from '../document/diagramSteps.fixtures';
import {
  cpDocument,
  fakeCaptureRuntime,
  fakeLayerOrderResolutions,
  STEP_LAYER_ORDER_IN_SOURCE,
  stepLayerOrderJson,
  twoSquaresIndex,
} from './capture.fixtures';
import { knownCreasesOf } from './captureCreases';
import type { CpCaptureRuntime } from './captureFolded';
import { stepLayerOrderOf } from './captureLayerOrder';
import { RESET_HELD_FACE_LABEL, resetStepHeldFace } from './stepHeldFaceActions';
import { NEW_LINK_HOLD } from './stepHold';

const bindings = vi.hoisted(() => ({ runtime: null as CpCaptureRuntime | null }));
vi.mock('../../store/workspaceStore/cpFoldRuntimeBindings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/cpFoldRuntimeBindings')>()),
  createCpCaptureRuntime: () => bindings.runtime,
}));
vi.mock('../../cp-workspace/sheets/cpSheetIndex', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../cp-workspace/sheets/cpSheetIndex')>()),
  ensureCpSheetIndex: vi.fn(async () => sheets),
  peekCpSheetIndex: vi.fn(() => sheets),
}));
const hostEngine = vi.hoisted(() => ({ resolveLayerOrder: vi.fn() }));
vi.mock('../../layer-order/host/hostEngineGateway', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../layer-order/host/hostEngineGateway')>()),
  resolveLayerOrder: hostEngine.resolveLayerOrder,
}));
const analytics = vi.hoisted(() => ({ trackHeldFaceChanged: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), message: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

const sheets = twoSquaresIndex();
const [, right] = sheetRegions(sheets);
const initialState = useWorkspaceStore.getInitialState();
const state = () => useWorkspaceStore.getState();
/** Turned and from the back, its layers spread: a pose a reset starts over, keeping its spread. */
const POSED: DiagramCpRender = {
  mode: 'folded-flat',
  side: 'back',
  rotationDeg: 120,
  foldCase: 1,
  spread: DEFAULT_CONNECTED_SPREAD,
};
/** A face picked for the step alone, on the right square (its least corner at (150, 0)). */
const OWN: DiagramHeldFace = { at: [50, 30], own: true };
const json = stepLayerOrderJson();

const source = (stepId: string) => stepById(state().diagram!, stepId)!.source as DiagramCpSource;

/**
 * A step linked to the right square in `render`, holding `held` (null: captured before held faces), with
 * the record a pin's Apply saves.
 */
async function heldStep(
  render: DiagramCpRender = POSED,
  held: DiagramHeldFace | null = OWN
): Promise<string> {
  const stepId = state().addDiagramStep()!;
  await state().captureDiagramStep(stepId, {
    scope: { kind: 'segment', region: regionReferenceFor(right!) },
    render,
    kind: 'diagram-capture',
    label: 'Link pattern',
    hold: NEW_LINK_HOLD,
  });
  const diagram = setLinkedLayerOrder(state().diagram!, stepId, json);
  useWorkspaceStore.setState({
    diagram: {
      ...diagram,
      steps: stepsIn(diagram).map((entry) => {
        if (entry.id !== stepId || entry.source?.kind !== 'cp') return entry;
        const { held: _held, ...rest } = entry.source;
        return { ...entry, source: held === null ? rest : { ...rest, held } };
      }),
    },
  });
  return stepId;
}

/** The store's capture, stubbed with `outcome`. */
function answer(outcome: DiagramCaptureOutcome) {
  const capture = vi.fn(async () => outcome);
  useWorkspaceStore.setState({ captureDiagramStep: capture });
  return capture;
}

const CAPTURED: DiagramCaptureOutcome = {
  status: 'captured',
  changed: true,
  render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
  noLayerOrder: false,
  tooDetailed: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceStore.setState(initialState, true);
  useWorkspaceStore.setState({
    oristudioCpDocument: {
      handle: 1,
      document: cpDocument(),
      geometry: null,
    } as unknown as OristudioCpDocumentState,
  });
  bindings.runtime = fakeCaptureRuntime();
  hostEngine.resolveLayerOrder.mockImplementation(async (asked: LayerOrderSource) =>
    fakeLayerOrderResolutions.applied(STEP_LAYER_ORDER_IN_SOURCE, asked)
  );
});

describe('the Held face row’s Reset', () => {
  it('asks for one capture back on the sheet’s face: from the front at 0°, its spread kept, its order by its record', async () => {
    const stepId = await heldStep();
    const linked = source(stepId);
    const capture = answer(CAPTURED);
    expect(await resetStepHeldFace(stepId)).toBe(true);
    expect(capture).toHaveBeenCalledOnce();
    expect(capture).toHaveBeenCalledWith(stepId, {
      scope: linked.scope,
      known: knownCreasesOf(linked),
      render: { ...POSED, side: 'front', rotationDeg: 0 },
      kind: 'diagram-capture',
      label: 'Hold the same face as Edit',
      // Its spot read as one that follows the sheet: the plan moves it to the sheet's face from its own.
      hold: { follow: 'sheet', held: { at: [50, 30] } },
      layerOrder: json,
    });
    expect(RESET_HELD_FACE_LABEL).toBe('Hold the same face as Edit');
    // Counted once, with no side: a record's restore folds nothing to compare.
    expect(analytics.trackHeldFaceChanged).toHaveBeenCalledOnce();
    expect(analytics.trackHeldFaceChanged).toHaveBeenCalledWith({ via: 'diagram_step_reset' });
  });

  it.each([
    ['changed nothing', { ...CAPTURED, changed: false }],
    ['was refused', { status: 'order-not-kept' } as const],
    ['found the step busy', { status: 'busy' } as const],
  ])('counts nothing when the capture %s', async (_case, outcome) => {
    const stepId = await heldStep();
    answer(outcome as DiagramCaptureOutcome);
    await resetStepHeldFace(stepId);
    expect(analytics.trackHeldFaceChanged).not.toHaveBeenCalled();
  });

  it('says why a reset was refused, in the words every capture uses', async () => {
    const stepId = await heldStep();
    answer({ status: 'order-not-kept' });
    expect(await resetStepHeldFace(stepId)).toBe(false);
    expect(toasts.error).toHaveBeenCalledOnce();
  });

  it.each([
    ['follows its sheet already', POSED, { at: [50, 30] }],
    ['holds the middle', POSED, 'middle'],
    ['was captured before held faces', POSED, null],
    ['shows no flat fold', { mode: 'crease-pattern', rotationDeg: 0 }, OWN],
  ] as const)('does nothing for a step that %s', async (_case, render, held) => {
    const stepId = await heldStep(render as DiagramCpRender, held as DiagramHeldFace | null);
    const capture = answer(CAPTURED);
    expect(await resetStepHeldFace(stepId)).toBe(false);
    expect(capture).not.toHaveBeenCalled();
  });

  it('lands as one undo step: the sheet’s hold, its pose started over, its order restored', async () => {
    const stepId = await heldStep();
    const before = stepById(state().diagram!, stepId)!;
    const spots = state().oristudioCpHeldSpots;
    const entries = state().diagramHistory.past.length;
    expect(await resetStepHeldFace(stepId)).toBe(true);
    // The sheet holds the middle of its paper: the step follows it again.
    expect(source(stepId).held).toBe('middle');
    expect(source(stepId).render).toMatchObject({
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 0,
    });
    expect(source(stepId).render).toMatchObject({ spread: DEFAULT_CONNECTED_SPREAD });
    // Restored from its record, on the face the sheet holds, and kept.
    expect(hostEngine.resolveLayerOrder).toHaveBeenCalledOnce();
    expect(stepLayerOrderOf(source(stepId).layerOrder)).not.toBeNull();
    expect(
      state()
        .diagramHistory.past.slice(entries)
        .map((entry) => entry.label)
    ).toEqual(['Hold the same face as Edit']);
    expect(state().oristudioCpHeldSpots).toBe(spots);
    expect(analytics.trackHeldFaceChanged).toHaveBeenCalledWith({ via: 'diagram_step_reset' });
    state().undoDiagram();
    expect(stepById(state().diagram!, stepId)).toEqual(before);
  });
});
