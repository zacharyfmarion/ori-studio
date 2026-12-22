/**
 * A step that owns its pattern, with a pattern of the same outline open in
 * Edit: nothing about it is read there, and nothing pressed on it draws what
 * is open there — except Link Pattern…, which is asked to.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_HELD_SPOTS } from '../../cp-workspace/held/heldSpots';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { takeCpRegionFocus } from '../../cp-workspace/regions/regionFocusRequest';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import {
  createDiagram,
  insertSteps,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramStep,
} from '../document/diagramDocument';
import { cpDocumentAsset, cpStep, scenePicture, stepsIn } from '../document/diagramSteps.fixtures';
import { cpDocument, fakeCaptureRuntime, TWO_SQUARES, twoSquaresIndex } from './capture.fixtures';
import type { CpCaptureRuntime } from './captureFolded';
import { refreshAllDiagramSteps } from './captureQueue';
import { flipCreasePatternCreases, showCreasePatternSide } from './creasePatternSide';
import {
  duplicateLinkedStepAs,
  linkDiagramStep,
  openDiagramStepInEdit,
  refreshDiagramStep,
  showLinkedStepAs,
} from './stepCaptureActions';
import { resetStepHeldFace } from './stepHeldFaceActions';
import { NEW_LINK_HOLD } from './stepHold';
import { openDiagramStepLayerOrder } from './stepLayerOrderActions';
import { stepLightHost } from './stepLightActions';
import { lacksPaperFaces, lacksXRayCreases, stepWithPaperFaces } from './stepPaperFaces';
import { stepSheetNow } from './stepSheetNow';
import { stepViewNow } from './stepViewModels';
import { linkedSheet, type DiagramPatternSheet } from './useDiagramPatternSheets';
import { linkStatusNow } from './useLinkStatus';

const bindings = vi.hoisted(() => ({
  runtime: null as CpCaptureRuntime | null,
}));
vi.mock('../../store/workspaceStore/cpFoldRuntimeBindings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/cpFoldRuntimeBindings')>()),
  createCpCaptureRuntime: () => bindings.runtime,
}));
vi.mock('../../cp-workspace/sheets/cpSheetIndex', async (importOriginal) => {
  const { twoSquaresIndex: index } = await import('./capture.fixtures');
  const sheets = index();
  return {
    ...(await importOriginal<typeof import('../../cp-workspace/sheets/cpSheetIndex')>()),
    peekCpSheetIndex: (document: unknown) => (document ? sheets : null),
    ensureCpSheetIndex: async () => sheets,
  };
});
const dialog = vi.hoisted(() => ({ openLayerOrderDialog: vi.fn() }));
vi.mock('../../layer-order/dialog/layerOrderDialogGateway', () => dialog);
const toasts = vi.hoisted(() => ({ error: vi.fn(), message: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

const initialState = useWorkspaceStore.getInitialState();
const state = () => useWorkspaceStore.getState();
const sheets = twoSquaresIndex();
const [left] = sheetRegions(sheets);
const STEP = 'step-1';
const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };
const step = (): DiagramStep => stepsIn(state().diagram!)[0]!;

/** The pattern open in Edit: the two squares, or with the left one's diagonal turned valley. */
function editHolds(which: 'as drawn' | 'edited' | 'nothing') {
  const lines = TWO_SQUARES.map((line, i): (typeof TWO_SQUARES)[number] =>
    which === 'edited' && i === 7 ? [line[0], line[1], line[2], line[3], 'Blue2'] : line
  );
  useWorkspaceStore.setState({
    oristudioCpDocument:
      which === 'nothing'
        ? null
        : ({
            handle: 1,
            document: cpDocument(lines),
            geometry: null,
          } as unknown as OristudioCpDocumentState),
  });
}

/** One step showing the left square as its crease pattern: linked to Edit's, or owning the same pattern. */
async function given(whose: 'linked' | 'owned') {
  useWorkspaceStore.setState({
    diagram: insertSteps(
      createDiagram({ title: 'Squares' }),
      [{ ...cpStep(STEP, undefined, null), source: null }],
      0
    ),
  });
  await state().captureDiagramStep(STEP, {
    scope: { kind: 'segment', region: regionReferenceFor(left!) },
    render: { mode: 'crease-pattern', rotationDeg: 0 },
    kind: 'diagram-capture',
    label: 'Link pattern',
    hold: NEW_LINK_HOLD,
  });
  if (whose === 'owned') own();
  useWorkspaceStore.setState({ diagramHistory: { past: [], future: [] } });
}

/** The step's pattern made its own, kept in the file with the fingerprints its picture was drawn from. */
function own(patch: Partial<DiagramCpSource> = {}, picture = step().picture) {
  const source = step().source as DiagramCpSource;
  const asset = {
    ...cpDocumentAsset('asset-own'),
    fingerprint: source.fingerprint,
    drawnFingerprint: source.fingerprint,
  };
  useWorkspaceStore.setState({
    diagram: {
      ...state().diagram!,
      assets: { [asset.id]: asset },
      steps: [{ ...step(), picture, source: { ...source, ...patch, pattern: asset.id } }],
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceStore.setState(initialState, true);
  useLayoutStore.setState({ activeWorkspace: 'diagram' });
  takeCpRegionFocus();
  bindings.runtime = fakeCaptureRuntime();
  editHolds('as drawn');
});

describe('a step that owns its pattern, beside a pattern of the same outline in Edit', () => {
  it('stands by its own pattern, whatever Edit does', async () => {
    await given('linked');
    editHolds('edited');
    expect(linkStatusNow(step())).toBe('stale');

    editHolds('as drawn');
    await given('owned');
    for (const which of ['as drawn', 'edited', 'nothing'] as const) {
      editHolds(which);
      expect(linkStatusNow(step()), which).toBe('current');
    }
  });

  const presses: [string, () => unknown][] = [
    ['Refresh Picture', () => refreshDiagramStep(STEP)],
    ['Refresh all', () => refreshAllDiagramSteps()],
    ['Show As', () => showLinkedStepAs(STEP, 'folded', 'card')],
    ['Duplicate As', () => duplicateLinkedStepAs(STEP, 'folded')],
    ['Side', () => showCreasePatternSide(STEP, 'back')],
  ];
  it.each(presses)('is not changed by %s, which a linked step is', async (_name, press) => {
    await given('linked');
    editHolds('edited');
    const linked = state().diagram;
    await press();
    expect(state().diagram).not.toBe(linked);

    editHolds('as drawn');
    await given('owned');
    editHolds('edited');
    const owned = state().diagram;
    await press();
    expect(state().diagram).toBe(owned);
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('is not turned over by Flip creases, nor put on Edit’s held face, nor opened in the Layer order dialog', async () => {
    await given('owned');
    own({ render: { mode: 'crease-pattern', rotationDeg: 0, side: 'back' } });
    const onItsBack = state().diagram;
    expect(await flipCreasePatternCreases(STEP, true)).toBe(false);
    expect(state().diagram).toBe(onItsBack);
    own({ render: FLAT, held: { at: [0.25, 0.75], own: true } });
    const before = state().diagram;
    expect(await resetStepHeldFace(STEP)).toBe(false);
    expect(await openDiagramStepLayerOrder(STEP, 'edit')).toBe(false);
    expect(dialog.openLayerOrderDialog).not.toHaveBeenCalled();
    expect(state().diagram).toBe(before);
    expect(bindings.runtime!.fold).not.toHaveBeenCalled();
  });

  it('leads nowhere in Edit', async () => {
    await given('linked');
    openDiagramStepInEdit(STEP);
    expect(takeCpRegionFocus()).not.toBeNull();
    const patterns = sheetRegions(sheets).map(
      (sheet) => ({ sheet }) as unknown as DiagramPatternSheet
    );
    const document = state().oristudioCpDocument!.document;
    expect(stepSheetNow(step().source as DiagramCpSource)).toEqual(left);
    expect(linkedSheet(step(), patterns, document, sheets)).toBe(patterns[0]);

    useLayoutStore.setState({ activeWorkspace: 'diagram' });
    own();
    openDiagramStepInEdit(STEP);
    expect(takeCpRegionFocus()).toBeNull();
    expect(useLayoutStore.getState().activeWorkspace).toBe('diagram');
    expect(stepSheetNow(step().source as DiagramCpSource)).toBeNull();
    expect(linkedSheet(step(), patterns, document, sheets)).toBeNull();
  });

  it('refuses a capture that does not say it links Edit’s pattern', async () => {
    await given('owned');
    const before = state().diagram;
    const source = step().source as DiagramCpSource;
    const request = {
      scope: source.scope,
      render: source.render,
      kind: 'diagram-capture' as const,
      label: 'Adjust pose',
      hold: NEW_LINK_HOLD,
    };
    for (const which of ['edited', 'nothing'] as const) {
      editHolds(which);
      expect(await state().captureDiagramStep(STEP, request)).toEqual({ status: 'own-pattern' });
    }
    expect(state().diagram).toBe(before);
    expect(state().diagramCaptures).toEqual({});
  });

  it('is linked by Link Pattern… as a new link, letting go of its own pattern in one undo step', async () => {
    await given('owned');
    own({ remembered: { folded: FLAT } });
    const before = state().diagram!;
    expect(await linkDiagramStep(STEP, left!, 'crease-pattern')).toBe(true);
    const source = step().source as DiagramCpSource;
    expect('pattern' in source).toBe(false);
    // How its own pattern was last folded is not how Edit's was.
    expect(source.remembered).toBeUndefined();
    expect(state().diagram!.assets).toEqual({});
    expect(state().diagramHistory.past.map((entry) => entry.label)).toEqual(['Link pattern']);
    state().undoDiagram();
    expect(state().diagram!.steps).toEqual(before.steps);
    expect(state().diagram!.assets).toEqual(before.assets);
  });

  it('is asked nothing that takes a fold of Edit’s pattern to answer', async () => {
    await given('owned');
    // A flat scene with no faces kept, x-rayed: what a linked step is offered a Refresh for.
    const faceless = { ...cpStep(STEP, FLAT, scenePicture()) };
    const mark = { kind: 'x-ray', id: 'mark-1' } as unknown as DiagramStep['annotations'][number];
    const faced: DiagramStep = {
      ...faceless,
      picture: { ...scenePicture(), paperFaces: '{}' },
      annotations: [mark],
    };
    const owns = (of: DiagramStep): DiagramStep => ({
      ...of,
      source: { ...(of.source as DiagramCpSource), pattern: 'asset-own' },
    });
    expect([lacksPaperFaces(faceless), lacksPaperFaces(owns(faceless))]).toEqual([true, false]);
    expect([lacksXRayCreases(faced), lacksXRayCreases(owns(faced))]).toEqual([true, false]);
    const { oristudioCpDocument } = state();
    expect(
      await stepWithPaperFaces(bindings.runtime!, {
        step: owns(faceless),
        document: oristudioCpDocument!.document,
        sheets,
        heldSpots: NO_HELD_SPOTS,
        style: state().diagram!.style,
      })
    ).toEqual({ status: 'none' });

    const spatial = cpStep(STEP, {
      mode: 'folded-3d',
      side: 'front',
      camera: DEFAULT_FOLDED_3D_CAMERA,
    });
    expect([stepLightHost(spatial), stepLightHost(owns(spatial))]).toEqual(['linked-3d', null]);
    // Copy view from, either way round: folded beside its picture for a linked step alone.
    for (const role of ['source', 'target'] as const) {
      expect(stepViewNow(spatial, role)).toEqual({ status: 'on-press' });
      expect(stepViewNow(owns(spatial), role)).toEqual({ status: 'unread' });
    }
    expect(stepViewNow(faceless, 'target')).toEqual({ status: 'on-press' });
    expect(stepViewNow(owns(faceless), 'target')).toEqual({ status: 'unread' });
  });
});
