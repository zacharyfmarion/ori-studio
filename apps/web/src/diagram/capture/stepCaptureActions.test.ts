import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { DiagramCaptureOutcome } from '../../store/workspaceStore/diagramCapture';
import { twoSquaresIndex } from './capture.fixtures';
import { cpStep, stepsIn } from '../document/diagramSteps.fixtures';
import { insertSteps, createDiagram, type DiagramHeldFace } from '../document/diagramDocument';
import { takeCpRegionFocus } from '../../cp-workspace/regions/regionFocusRequest';
import { useLayoutStore } from '../../store/layoutStore';
import {
  duplicateLinkedStepAs,
  linkDiagramStep,
  openDiagramStepInEdit,
  pickerShowAs,
  refreshDiagramStep,
  showLinkedStepAs,
} from './stepCaptureActions';
import { publishOpenLinkedPose } from './openLinkedPose';
import { NEW_LINK_HOLD } from './stepHold';
import type { DiagramLinkedPose } from './useDiagramLinkedPose';

const analytics = vi.hoisted(() => ({
  trackDiagramPictureCaptured: vi.fn(),
  trackDiagramSourceOpened: vi.fn(),
  trackDiagramStepAdded: vi.fn(),
  trackDiagramStepShownAs: vi.fn(),
}));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));
const toasts = vi.hoisted(() => ({ error: vi.fn(), message: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
/** Where a linked step's sheet is now: none, as with no pattern open, unless a test says. */
const sheetNow = vi.hoisted(() => ({ of: null as null | ((source: unknown) => unknown) }));
vi.mock('./stepSheetNow', () => ({
  stepSheetNow: (source: unknown) => sheetNow.of?.(source) ?? null,
}));

const initialState = useWorkspaceStore.getInitialState();
const state = () => useWorkspaceStore.getState();
const [left, right] = sheetRegions(twoSquaresIndex());

function withSteps() {
  const diagram = insertSteps(
    createDiagram({ title: 'Linked' }),
    [
      { ...cpStep('step-empty', undefined, null), source: null },
      cpStep('step-flat', { mode: 'folded-flat', side: 'back', rotationDeg: 0, foldCase: 1 }),
    ],
    0
  );
  useWorkspaceStore.setState({ diagram });
}

function answer(outcome: DiagramCaptureOutcome) {
  const capture = vi.fn(async () => outcome);
  useWorkspaceStore.setState({ captureDiagramStep: capture });
  return capture;
}

beforeEach(() => {
  vi.clearAllMocks();
  sheetNow.of = null;
  useWorkspaceStore.setState(initialState, true);
  withSteps();
});

const CAPTURED: DiagramCaptureOutcome = {
  status: 'captured',
  changed: true,
  render: { mode: 'crease-pattern', rotationDeg: 0 },
  noLayerOrder: false,
  tooDetailed: false,
};

describe('linkDiagramStep', () => {
  it('links an empty step as a crease pattern, and closes the picker when it is in', async () => {
    const capture = answer(CAPTURED);
    useWorkspaceStore.setState({ diagramPatternPicker: 'step-empty' });
    expect(await linkDiagramStep('step-empty', left!)).toBe(true);
    expect(capture).toHaveBeenCalledWith(
      'step-empty',
      expect.objectContaining({
        render: { mode: 'crease-pattern', rotationDeg: 0 },
        kind: 'diagram-capture',
        label: 'Link pattern',
        scope: expect.objectContaining({ kind: 'segment' }),
      })
    );
    expect(state().diagramPatternPicker).toBeNull();
    expect(analytics.trackDiagramPictureCaptured).toHaveBeenCalledWith(
      'crease_pattern',
      'ok',
      'link'
    );
  });

  it('relinks a linked step keeping how it shows its pattern', async () => {
    const capture = answer({
      ...CAPTURED,
      render: { mode: 'folded-flat', side: 'back', rotationDeg: 0, foldCase: 1 },
    });
    await linkDiagramStep('step-flat', left!);
    expect(capture).toHaveBeenCalledWith(
      'step-flat',
      expect.objectContaining({
        render: { mode: 'folded-flat', side: 'back', rotationDeg: 0, foldCase: 1 },
        label: 'Relink pattern',
      })
    );
    expect(analytics.trackDiagramPictureCaptured).toHaveBeenCalledWith('flat', 'ok', 'relink');
  });

  it('relinks a step folded part way in the simulator at 0%, from the camera it had', async () => {
    const view = { yaw: 0.4, pitch: -0.7, zoom: 1.6 };
    useWorkspaceStore.setState({
      diagram: insertSteps(
        createDiagram({ title: 'Simulated' }),
        [cpStep('step-sim', { mode: 'simulated', foldPercent: 40, view })],
        0
      ),
    });
    const capture = answer({ ...CAPTURED, render: { mode: 'simulated', foldPercent: 0, view } });
    expect(await linkDiagramStep('step-sim', left!, 'simulated')).toBe(true);
    expect(capture).toHaveBeenCalledWith(
      'step-sim',
      expect.objectContaining({
        render: { mode: 'simulated', foldPercent: 0, view },
        label: 'Relink pattern',
      })
    );
    expect(toasts.message).not.toHaveBeenCalled();
  });

  describe('an enlarged step’s first link (16h; review fix 3)', () => {
    const zoom = {
      from: 'area-head',
      shape: 'circle' as const,
      frame: { centre: [0.4, 0.3] as [number, number], radius: 0.1 },
    };
    /** A flat step turned 158° and enlarged, then an empty step enlarged after it — as Insert Step After seeds one — and a whole one. */
    function afterTurned(render: Parameters<typeof cpStep>[1], seeded = 1) {
      const diagram = insertSteps(
        createDiagram({ title: 'Crane' }),
        [
          { ...cpStep('step-turned', render), zoom },
          ...Array.from({ length: seeded }, (_, index) => ({
            ...cpStep(index === 0 ? 'step-seeded' : `step-seeded-${index + 1}`, undefined, null),
            source: null,
            zoom,
          })),
          { ...cpStep('step-whole', undefined, null), source: null },
        ],
        0
      );
      useWorkspaceStore.setState({ diagram });
    }
    const asked = (capture: ReturnType<typeof answer>) =>
      (capture.mock.calls.at(-1) as unknown as [string, { render: unknown }])[1].render;

    it('starts in its source’s turn shown as its source is; another way it starts whole, at no turn, as a whole step does', async () => {
      afterTurned({ mode: 'folded-flat', side: 'front', rotationDeg: 158, foldCase: 2 });
      const capture = answer(CAPTURED);
      await linkDiagramStep('step-seeded', left!, 'folded');
      expect(asked(capture)).toEqual({
        mode: 'folded-flat',
        side: 'front',
        rotationDeg: 158,
        foldCase: 1,
        spread: expect.objectContaining({ kind: 'connected' }),
      });
      await linkDiagramStep('step-seeded', left!, 'crease-pattern');
      expect(asked(capture)).toEqual({ mode: 'crease-pattern', rotationDeg: 0 });
      await linkDiagramStep('step-whole', left!, 'folded');
      expect(asked(capture)).toMatchObject({ mode: 'folded-flat', side: 'front', rotationDeg: 0 });
    });

    it('from a flat fold seen from the back: that side folded', async () => {
      afterTurned({ mode: 'folded-flat', side: 'back', rotationDeg: 30, foldCase: 1 });
      const capture = answer(CAPTURED);
      await linkDiagramStep('step-seeded', left!, 'folded');
      expect(asked(capture)).toMatchObject({ mode: 'folded-flat', side: 'back', rotationDeg: 30 });
    });

    it('from a crease pattern’s run: its turn as a crease pattern; folded, it starts whole at no turn', async () => {
      afterTurned({ mode: 'crease-pattern', rotationDeg: 90 });
      const capture = answer(CAPTURED);
      await linkDiagramStep('step-seeded', left!, 'crease-pattern');
      expect(asked(capture)).toEqual({ mode: 'crease-pattern', rotationDeg: 90 });
      await linkDiagramStep('step-seeded', left!, 'folded');
      expect(asked(capture)).toMatchObject({ mode: 'folded-flat', side: 'front', rotationDeg: 0 });
    });

    it('from a crease pattern turned over: turned over as a crease pattern; from an area on one, folded as its front lies', async () => {
      const over = {
        mode: 'crease-pattern' as const,
        rotationDeg: 45,
        side: 'back' as const,
        flipCreases: true as const,
      };
      afterTurned(over);
      const capture = answer(CAPTURED);
      await linkDiagramStep('step-seeded', left!, 'crease-pattern');
      expect(asked(capture)).toEqual(over);
      const area = {
        id: 'area-head',
        kind: 'zoom' as const,
        from: [0.4, 0.3] as [number, number],
        to: [0.4, 0.3] as [number, number],
        radius: 0.1,
      };
      useWorkspaceStore.setState({
        diagram: insertSteps(
          createDiagram({ title: 'Crane' }),
          [
            { ...cpStep('step-area', over), annotations: [area] },
            { ...cpStep('step-own', undefined, null), source: null, zoom },
          ],
          0
        ),
      });
      // The turn of the pattern before it was turned over: 315°, the crane's step 4.
      await linkDiagramStep('step-own', left!, 'folded');
      expect(asked(capture)).toMatchObject({
        mode: 'folded-flat',
        side: 'front',
        rotationDeg: 315,
      });
    });

    it('after an empty step seeded before it, in the turn of the step the run is enlarged from', async () => {
      afterTurned({ mode: 'folded-flat', side: 'front', rotationDeg: 158, foldCase: 2 }, 2);
      const capture = answer(CAPTURED);
      await linkDiagramStep('step-seeded-2', left!, 'folded');
      expect(asked(capture)).toMatchObject({
        mode: 'folded-flat',
        side: 'front',
        rotationDeg: 158,
      });
    });

    it('starting a run from an area, in the turn of the area’s step, whichever way it is linked', async () => {
      const area = {
        id: 'area-head',
        kind: 'zoom' as const,
        from: [0.4, 0.3] as [number, number],
        to: [0.4, 0.3] as [number, number],
        radius: 0.1,
      };
      const diagram = insertSteps(
        createDiagram({ title: 'Crane' }),
        [
          {
            ...cpStep('step-area', { mode: 'crease-pattern', rotationDeg: 90 }),
            annotations: [area],
          },
          { ...cpStep('step-own', undefined, null), source: null, zoom },
        ],
        0
      );
      useWorkspaceStore.setState({ diagram });
      const capture = answer(CAPTURED);
      await linkDiagramStep('step-own', left!, 'folded');
      expect(asked(capture)).toMatchObject({ mode: 'folded-flat', side: 'front', rotationDeg: 90 });
      await linkDiagramStep('step-own', left!, 'crease-pattern');
      expect(asked(capture)).toEqual({ mode: 'crease-pattern', rotationDeg: 90 });
    });

    it('relinked, keeps its own pose', async () => {
      afterTurned({ mode: 'crease-pattern', rotationDeg: 90 });
      const diagram = state().diagram!;
      const own = { ...cpStep('step-seeded', { mode: 'crease-pattern', rotationDeg: 45 }), zoom };
      useWorkspaceStore.setState({
        diagram: {
          ...diagram,
          steps: diagram.steps.map((entry) => (entry.id === 'step-seeded' ? own : entry)),
        },
      });
      const capture = answer(CAPTURED);
      await linkDiagramStep('step-seeded', left!);
      expect(asked(capture)).toEqual({ mode: 'crease-pattern', rotationDeg: 45 });
    });

    // A face held for one step (hold-still-face P3–P5): the turn a first link copies is relative to it.
    it('holds the face its run’s source holds for itself on the same sheet, with its turn; else its sheet’s', async () => {
      const heldBy = (capture: ReturnType<typeof answer>) =>
        (capture.mock.calls.at(-1) as unknown as [string, { hold: unknown }])[1].hold;
      /** The run's source holding `held`. */
      const sourceHolds = (held: DiagramHeldFace) => {
        const diagram = state().diagram!;
        const steps = stepsIn(diagram).map((entry) =>
          entry.id === 'step-turned' && entry.source?.kind === 'cp'
            ? { ...entry, source: { ...entry.source, held } }
            : entry
        );
        useWorkspaceStore.setState({ diagram: { ...diagram, steps } });
      };
      const own: DiagramHeldFace = { at: [0.25, 0.75], own: true };
      afterTurned({ mode: 'folded-flat', side: 'front', rotationDeg: 158, foldCase: 2 });
      // Every linked step's sheet is the left square now.
      sheetNow.of = () => left;
      const capture = answer(CAPTURED);

      sourceHolds(own);
      await linkDiagramStep('step-seeded', left!, 'folded');
      expect(asked(capture)).toMatchObject({
        mode: 'folded-flat',
        side: 'front',
        rotationDeg: 158,
      });
      expect(heldBy(capture)).toEqual({ follow: 'step', held: own });
      // A source that follows its sheet holds the face a link made now holds.
      sourceHolds({ at: [0.25, 0.75] });
      await linkDiagramStep('step-seeded', left!, 'folded');
      expect(heldBy(capture)).toEqual(NEW_LINK_HOLD);
      // Linked to another sheet, the face picked is the old sheet's.
      sourceHolds(own);
      await linkDiagramStep('step-seeded', right!, 'folded');
      expect(heldBy(capture)).toEqual(NEW_LINK_HOLD);
    });
  });

  describe('on the extra step', () => {
    const ids = () => stepsIn(state().diagram!).map((step) => step.id);
    const past = () => state().diagramHistory.past;
    /** The extra step after a crease pattern, its picker open. */
    function onExtra() {
      const steps = [cpStep('step-cp', { mode: 'crease-pattern', rotationDeg: 0 })];
      const document = insertSteps(createDiagram({ title: 'Linked' }), steps, 0);
      state().installDiagram({ document, readOnly: false, raw: {} });
      const { id } = state().diagramExtraStep;
      state().openDiagramPatternPicker(id);
      return id;
    }

    it('adds it, the capture joining the undo step that did, and counts it', async () => {
      const id = onExtra();
      const capture = answer(CAPTURED);
      expect(pickerShowAs(state().diagram, state().diagramExtraStep)).toBe('crease-pattern');
      expect(await linkDiagramStep(id, left!, 'crease-pattern')).toBe(true);
      expect(ids()).toEqual(['step-cp', id]);
      expect(past()).toHaveLength(1);
      expect(capture).toHaveBeenCalledWith(
        id,
        expect.objectContaining({ label: 'Link pattern', joinEntry: past()[0] })
      );
      expect(state().diagramPatternPicker).toBeNull();
      expect(state().diagramSelectedStepId).toBe(id);
      expect(analytics.trackDiagramStepAdded).toHaveBeenCalledExactlyOnceWith('empty', 'grid');
    });

    it.each(['unavailable', 'stopped'] as const)(
      'leaves nothing behind when the picture is %s: it is the extra step still, its picker open',
      async (status) => {
        const id = onExtra();
        answer({ status });
        expect(await linkDiagramStep(id, left!, 'folded')).toBe(false);
        expect(ids()).toEqual(['step-cp']);
        expect(past()).toHaveLength(0);
        expect(state().diagramExtraStep.id).toBe(id);
        expect(state().diagramSelectedStepId).toBe(id);
        expect(state().diagramPatternPicker).toBe(id);
        expect(analytics.trackDiagramStepAdded).not.toHaveBeenCalled();
      }
    );

    it('keeps the step when something was done with it while its picture was taken', async () => {
      const id = onExtra();
      const capture = vi.fn(async () => {
        state().setDiagramStepText(id, 'Fold in half.');
        return { status: 'stopped' } as const;
      });
      useWorkspaceStore.setState({ captureDiagramStep: capture });
      expect(await linkDiagramStep(id, left!, 'folded')).toBe(false);
      expect(ids()).toEqual(['step-cp', id]);
    });

    it('links nothing on a diagram that cannot change', async () => {
      const id = onExtra();
      useWorkspaceStore.setState({ diagramReadOnly: true });
      const capture = answer(CAPTURED);
      expect(await linkDiagramStep(id, left!)).toBe(false);
      expect(capture).not.toHaveBeenCalled();
      expect(ids()).toEqual(['step-cp']);
    });
  });

  it('keeps the picker open, and says why, when the link fails', async () => {
    answer({ status: 'failed', code: 'oristudio_cp', message: 'kernel says no' });
    useWorkspaceStore.setState({ diagramPatternPicker: 'step-empty' });
    expect(await linkDiagramStep('step-empty', left!)).toBe(false);
    expect(state().diagramPatternPicker).toBe('step-empty');
    expect(toasts.error).toHaveBeenCalledWith('The picture couldn’t be captured', {
      description: 'kernel says no',
    });
    expect(analytics.trackDiagramPictureCaptured).toHaveBeenCalledWith(
      'crease_pattern',
      'failed',
      'link'
    );
  });
});

describe('showLinkedStepAs', () => {
  const openPose = (landed: boolean): DiagramLinkedPose => ({
    actions: [],
    toolbar: [],
    layerOrder: null,
    layerOrderEdit: null,
    editLayerOrder: async () => false,
    spatial: null,
    connected: null,
    connectedPreparing: false,
    connectedSpread: null,
    setPresentation: async () => {},
    onReveal: () => {},
    onCamera: () => {},
    registerLiveView: () => () => {},
    turn: null,
    showAs: vi.fn(async () => landed),
    setSide: vi.fn(async () => landed),
    setFlipCreases: vi.fn(async () => landed),
    simulate: async () => {},
    wantsSave: () => false,
    spread: null,
    preview: null,
  });

  it('goes through the open step’s Pose, and counts it only when the step now shows that way', async () => {
    const refused = openPose(false);
    publishOpenLinkedPose('step-flat', refused);
    expect(await showLinkedStepAs('step-flat', 'crease-pattern', 'pane')).toBe(false);
    expect(refused.showAs).toHaveBeenCalledWith('crease-pattern');
    expect(analytics.trackDiagramStepShownAs).not.toHaveBeenCalled();

    const shown = openPose(true);
    publishOpenLinkedPose('step-flat', shown);
    expect(await showLinkedStepAs('step-flat', 'crease-pattern', 'pane')).toBe(true);
    expect(analytics.trackDiagramStepShownAs).toHaveBeenCalledExactlyOnceWith(
      'crease_pattern',
      'pane'
    );
    publishOpenLinkedPose(null, null);
  });

  it('replaces a saved Defox view when Folded is chosen, rather than calling it shown already', async () => {
    useWorkspaceStore.setState({
      diagram: insertSteps(
        state().diagram!,
        [cpStep('step-defox', { mode: 'defox', snapshot: '{}' })],
        2
      ),
    });
    const pose = openPose(true);
    publishOpenLinkedPose('step-defox', pose);
    expect(await showLinkedStepAs('step-defox', 'folded', 'pane')).toBe(true);
    expect(pose.showAs).toHaveBeenCalledWith('folded');
    publishOpenLinkedPose(null, null);
  });
});

describe('duplicateLinkedStepAs', () => {
  const ids = () => stepsIn(state().diagram!).map((step) => step.id);

  it('keeps the copy shown the other way, as one undo step, and counts it', async () => {
    answer({ ...CAPTURED, render: { mode: 'crease-pattern', rotationDeg: 0 } });
    const past = state().diagramHistory.past.length;
    const copy = await duplicateLinkedStepAs('step-flat', 'crease-pattern');
    expect(copy).not.toBeNull();
    expect(ids()).toEqual(['step-empty', 'step-flat', copy]);
    expect(state().diagramHistory.past.length).toBe(past + 1);
    expect(analytics.trackDiagramStepShownAs).toHaveBeenCalledExactlyOnceWith(
      'crease_pattern',
      'duplicate'
    );
  });

  it('takes the copy away again when its picture cannot be shown that way, and counts nothing', async () => {
    answer({ status: 'unavailable' });
    const past = state().diagramHistory.past.length;
    expect(await duplicateLinkedStepAs('step-flat', 'simulated')).toBeNull();
    expect(ids()).toEqual(['step-empty', 'step-flat']);
    expect(state().diagramHistory.past.length).toBe(past);
    expect(toasts.error).toHaveBeenCalled();
    expect(analytics.trackDiagramStepShownAs).not.toHaveBeenCalled();
  });

  it('captures a Defox view’s copy Folded, rather than copying the saved view', async () => {
    useWorkspaceStore.setState({
      diagram: insertSteps(
        state().diagram!,
        [cpStep('step-defox', { mode: 'defox', snapshot: '{}' })],
        2
      ),
    });
    const capture = answer({
      ...CAPTURED,
      render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
    });
    expect(await duplicateLinkedStepAs('step-defox', 'folded')).not.toBeNull();
    expect(capture).toHaveBeenCalled();
  });

  it('is a plain duplicate shown the same way: nothing captured or counted as a way', async () => {
    const capture = answer(CAPTURED);
    const copy = await duplicateLinkedStepAs('step-flat', 'folded');
    expect(ids()).toEqual(['step-empty', 'step-flat', copy]);
    expect(capture).not.toHaveBeenCalled();
    expect(analytics.trackDiagramStepShownAs).not.toHaveBeenCalled();
  });
});

describe('refreshDiagramStep', () => {
  it('captures a linked step again as it is shown, and says when its layers have no order', async () => {
    const capture = answer({
      ...CAPTURED,
      noLayerOrder: true,
      render: { mode: 'folded-flat', side: 'back', rotationDeg: 0, foldCase: 1 },
    });
    expect(await refreshDiagramStep('step-flat')).toBe(true);
    expect(capture).toHaveBeenCalledWith(
      'step-flat',
      expect.objectContaining({ kind: 'diagram-refresh', label: 'Refresh picture' })
    );
    expect(toasts.message).toHaveBeenCalledOnce();
    expect(analytics.trackDiagramPictureCaptured).toHaveBeenCalledWith(
      'flat',
      'no_layer_order',
      'refresh'
    );
  });

  it('says once that a step’s layers couldn’t be spread, with the kinds to try, and counts it each time', async () => {
    const render = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 } as const;
    answer({ ...CAPTURED, spreadFailed: 'new', render });
    expect(await refreshDiagramStep('step-flat')).toBe(true);
    expect(toasts.message).toHaveBeenCalledWith(
      'Its layers couldn’t be spread by Default, so the step shows them unspread. Try Affine or Depth instead.'
    );
    expect(toasts.error).not.toHaveBeenCalled();
    expect(analytics.trackDiagramPictureCaptured).toHaveBeenCalledWith(
      'flat',
      'spread_failed',
      'refresh'
    );
    // Refreshed again, its layers still can’t be spread: nothing new to say, but counted.
    toasts.message.mockClear();
    answer({ ...CAPTURED, spreadFailed: 'again', render });
    expect(await refreshDiagramStep('step-flat')).toBe(true);
    expect(toasts.message).not.toHaveBeenCalled();
    expect(analytics.trackDiagramPictureCaptured).toHaveBeenLastCalledWith(
      'flat',
      'spread_failed',
      'refresh'
    );
  });

  it('does nothing for a step that is not linked, and counts nothing it did not try', async () => {
    const capture = answer(CAPTURED);
    expect(await refreshDiagramStep('step-empty')).toBe(false);
    expect(capture).not.toHaveBeenCalled();
    answer({ status: 'discarded' });
    await refreshDiagramStep('step-flat');
    expect(analytics.trackDiagramPictureCaptured).not.toHaveBeenCalled();
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('counts a Stop, and says nothing about it', async () => {
    answer({ status: 'stopped' });
    await refreshDiagramStep('step-flat');
    expect(analytics.trackDiagramPictureCaptured).toHaveBeenCalledWith(
      'flat',
      'stopped',
      'refresh'
    );
    expect(toasts.error).not.toHaveBeenCalled();
  });

  // Crane step 9: its sheet was edited after it was captured and no longer
  // folds flat. The kernel's verdict reaches the reader in Edit's words, not
  // as the Rust value it was raised as.
  it('says in words why a pattern that does not fold flat could not be refreshed', async () => {
    answer({
      status: 'failed',
      code: 'fold_same_parity',
      message:
        'WorkerOverlap(Setup(InitialHierarchy(SameParityAdjacentFaces { line: 10, first_face: 5, second_face: 6 })))',
    });
    expect(await refreshDiagramStep('step-flat')).toBe(false);
    expect(toasts.error).toHaveBeenCalledWith('The picture couldn’t be captured', {
      description:
        "This crease pattern can't be folded flat: two faces meet with the same orientation across a crease.",
    });
    expect(analytics.trackDiagramPictureCaptured).toHaveBeenCalledWith('flat', 'failed', 'refresh');
  });
});

describe('openDiagramStepInEdit', () => {
  it('frames the step’s pattern in Edit, and counts the way back', () => {
    useLayoutStore.setState({ activeWorkspace: 'diagram' });
    takeCpRegionFocus();
    openDiagramStepInEdit('step-flat');
    expect(useLayoutStore.getState().activeWorkspace).toBe('edit');
    const step = stepsIn(state().diagram!)[1]!;
    expect(takeCpRegionFocus()).toEqual(
      step.source?.kind === 'cp' && step.source.scope.kind === 'segment'
        ? step.source.scope.region.bounds
        : null
    );
    expect(analytics.trackDiagramSourceOpened).toHaveBeenCalledWith('edit');
  });

  it('does nothing for a step with no pattern', () => {
    useLayoutStore.setState({ activeWorkspace: 'diagram' });
    openDiagramStepInEdit('step-empty');
    expect(useLayoutStore.getState().activeWorkspace).toBe('diagram');
    expect(analytics.trackDiagramSourceOpened).not.toHaveBeenCalled();
  });
});
