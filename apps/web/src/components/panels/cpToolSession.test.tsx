import { act } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEXT } from '../../cp-workspace/canvasObjects/canvasObjectKinds.fixtures';
import {
  registerCpCamera,
  type CpCameraHandle,
} from '../../cp-workspace/renderer/cpCameraRegistry';
import { resetShiftLatch, setShiftLatched } from '../../cp-workspace/touchModifiers/shiftLatch';
import type {
  OristudioCpCommandPreview,
  OristudioCpCommandResult,
} from '../../engine/oristudioCpTypes';
import { SHORTCUT_DEFINITIONS } from '../../keyboard/shortcuts';
import { useShortcutStore } from '../../store/shortcutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  EMPTY_PREVIEW,
  MOUNTAIN_LINE,
  SECOND_MOUNTAIN_LINE,
  VALLEY_LINE,
  canvas,
  createEditSurface,
  pickOnRail,
  pressInToolWindow,
  pressKey,
  releaseKey,
  toolWindow,
} from './cpToolContract.testSupport';
import { CreasePatternPanel } from './CreasePatternPanel';

/**
 * What happens around the tools: which is in hand, what is refused or answered
 * late, what Escape and the view keys do. `cpToolContract.test.tsx` holds what
 * each tool sends.
 */
vi.mock('../../cp-workspace/CreasePatternWebglCanvas', async () => ({
  CreasePatternWebglCanvas: (await import('./cpToolContract.testSupport')).CanvasStub,
}));

const folds = vi.hoisted(() => ({ plain: vi.fn(), withLayerOrder: vi.fn(), holdStill: vi.fn() }));
vi.mock('../../cp-workspace/folded/foldedFigureVerbs', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  foldCreases: folds.plain,
}));
vi.mock('../../cp-workspace/folded/foldSelectionWithLayerOrder', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  foldSelectionWithLayerOrder: folds.withLayerOrder,
}));
vi.mock('../../cp-workspace/held/heldFacePick', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  holdStillSelectedFigure: folds.holdStill,
}));

// Room for a busy machine: a test that times out leaves the next one half a surface.
vi.setConfig({ testTimeout: 30_000 });

const surface = createEditSurface(CreasePatternPanel);
const { kernel } = surface;

afterEach(() => surface.unmount());

const inHand = () => canvas().activeToolOperationId;
const asked = () => kernel.take().map(({ kind, operation }) => `${kind} ${operation}`);

const A = { x: -100, y: -50 };
const B = { x: 50, y: 25 };
const C = { x: 75, y: 100 };

async function commit(gesture: Parameters<ReturnType<typeof canvas>['onToolCommit']>[0]) {
  await act(async () => canvas().onToolCommit(gesture));
}

async function click(line: number, shift = false) {
  await act(async () => canvas().onSelect({ kind: 'line', id: line }, shift));
}

/** An answer the kernel has not given yet. */
function laterPreview() {
  let give!: (preview: OristudioCpCommandPreview | null) => void;
  const promise = new Promise<OristudioCpCommandPreview | null>((resolve) => (give = resolve));
  return { promise, give: (preview: OristudioCpCommandPreview) => act(async () => give(preview)) };
}

/** A preview that draws one crease from the origin to `x`, so the shown one can be told by it. */
function previewTo(x: number): OristudioCpCommandPreview {
  const [border] =
    useWorkspaceStore.getState().oristudioCpDocument!.document.crease_pattern.line_segments;
  return {
    ...EMPTY_PREVIEW,
    segments: [{ ...border, a: { x: 0, y: 0 }, b: { x, y: 0 }, color: 'Red1' }],
  };
}
const shownPreview = () => canvas().toolCommandPreviewSegments.map((segment) => segment.b.x);

describe('the tool Edit opens with', () => {
  it('is Box Select', async () => {
    await surface.mount();
    expect(inHand()).toBe('CreaseSelect');
  });

  it('is the one the file was saved with', async () => {
    await surface.mount({ fileMouseMode: 'DRAW_CREASE_FREE_1' });
    expect(inHand()).toBe('DrawCreaseFree');
  });

  it('is the one that was in hand, whatever the file says', async () => {
    await surface.mount({ savedTool: 'SquareBisector', fileMouseMode: 'DRAW_CREASE_FREE_1' });
    expect(inHand()).toBe('SquareBisector');
  });

  it('asks the kernel for nothing', async () => {
    await surface.mount({ savedTool: 'VoronoiCreate' });
    expect(asked()).toEqual([]);
  });
});

describe('points half placed', () => {
  // The canvas starts a tool over when it is handed a new list of steps.
  it('wait through a change of selection, line type or snapping', async () => {
    await surface.mount();
    await pickOnRail('PerpendicularDraw');
    const steps = canvas().activeToolStepKinds;
    expect(steps).toHaveLength(2);
    surface.select({ lines: [MOUNTAIN_LINE] });
    expect(canvas().selectedLineIds).toEqual([MOUNTAIN_LINE]);
    await pressKey({ key: 's' });
    surface.setSnapToGrid(false);
    expect(canvas().activeToolStepKinds).toBe(steps);
  });
});

describe('a command that acts at once', () => {
  it('leaves the tool in hand where it was', async () => {
    await surface.mount();
    await pickOnRail('DrawCreaseFree');
    await pickOnRail('DeleteExtraVertices');
    expect(asked()).toEqual(['runs DeleteExtraVertices']);
    expect(inHand()).toBe('DrawCreaseFree');
  });
});

describe('a command the kernel refuses', () => {
  it.each([
    ['DrawCreaseFree', { points: [A, B] }],
    ['ParallelDraw', { points: [A, B, C] }],
    ['CreaseMove', { points: [A, B] }],
  ] as const)('keeps %s in hand, ready to try again', async (operation, gesture) => {
    await surface.mount();
    await pickOnRail(operation);
    surface.select({ lines: [MOUNTAIN_LINE] });
    kernel.accepts = false;

    await commit(gesture);
    expect(inHand()).toBe(operation);
    expect(surface.selectedLines()).toEqual([MOUNTAIN_LINE]);

    kernel.accepts = true;
    await commit(gesture);
    expect(asked()).toEqual([`runs ${operation}`, `runs ${operation}`]);
  });
});

describe('a foldability issue', () => {
  it('has no marker while its class is hidden', async () => {
    await surface.mount();
    act(() =>
      useWorkspaceStore.setState({
        oristudioCpCamvResult: {
          operation: 'CheckCamv',
          status: 'OracleTested',
          diagnostics: ['1 issue'],
          diagnostic_entries: [
            {
              id: 'finding',
              kind: 'CheckCamv',
              severity: 'error',
              message: '',
              rule: 'Angles',
              point: { x: 0, y: 0 },
            },
          ],
        } as unknown as OristudioCpCommandResult,
      })
    );
    const markers = () => canvas().diagnosticMarkers?.count ?? 0;
    expect(markers()).toBe(1);
    const hide = useWorkspaceStore.getState().setOristudioCpViewportOption;
    act(() => hide('suppressedCheckClasses', ['kawasaki']));
    expect(markers()).toBe(0);
  });
});

describe('a preview', () => {
  const move = (x: number) =>
    act(async () => canvas().onToolPreviewInput([A, { x, y: 0 }], [MOUNTAIN_LINE]));

  beforeEach(async () => {
    await surface.mount();
    await pickOnRail('FishBoneDraw');
  });

  it('is shown when it is answered', async () => {
    kernel.answerPreview = async () => previewTo(10);
    await move(10);
    expect(shownPreview()).toEqual([10]);
  });

  it('answered after a newer one is not shown', async () => {
    const [first, second] = [laterPreview(), laterPreview()];
    const answers = [first.promise, second.promise];
    kernel.answerPreview = () => answers.shift()!;
    await move(10);
    await move(20);

    await second.give(previewTo(20));
    expect(shownPreview()).toEqual([20]);
    await first.give(previewTo(10));
    expect(shownPreview()).toEqual([20]);
  });

  it('answered after the pointer has left is not shown', async () => {
    const late = laterPreview();
    kernel.answerPreview = () => late.promise;
    await move(10);
    await act(async () => canvas().onToolPreviewInput([], []));
    await late.give(previewTo(10));
    expect(shownPreview()).toEqual([]);
  });

  it('answered after another tool is picked is not shown', async () => {
    const late = laterPreview();
    kernel.answerPreview = () => late.promise;
    await move(10);
    await pickOnRail('DrawCreaseFree');
    await late.give(previewTo(10));
    expect(shownPreview()).toEqual([]);
  });
});

describe('a click on a crease', () => {
  it('selects it with a select tool, and Shift adds and takes away', async () => {
    await surface.mount();
    await click(MOUNTAIN_LINE);
    expect(surface.selectedLines()).toEqual([MOUNTAIN_LINE]);
    await click(VALLEY_LINE, true);
    expect(surface.selectedLines()).toEqual([MOUNTAIN_LINE, VALLEY_LINE]);
    await click(MOUNTAIN_LINE, true);
    expect(surface.selectedLines()).toEqual([VALLEY_LINE]);
    await act(async () => canvas().onSelect(null, false));
    expect(surface.selectedLines()).toEqual([]);
    expect(asked()).toEqual([]);
  });

  it('only takes it away with a deselect tool', async () => {
    await surface.mount();
    await pickOnRail('CreaseUnselect');
    surface.select({ lines: [MOUNTAIN_LINE, VALLEY_LINE] });
    await click(MOUNTAIN_LINE);
    await click(SECOND_MOUNTAIN_LINE);
    expect(surface.selectedLines()).toEqual([VALLEY_LINE]);
    expect(asked()).toEqual([]);
  });

  it('selects it in the next file too, after points were left waiting in the last one', async () => {
    await surface.mount({ fileMouseMode: 'VORONOI_CREATE_62' });
    await act(async () => canvas().onVoronoiSeedsChange([A, B]));
    const open = useWorkspaceStore.getState().oristudioCpDocument!;
    act(() =>
      useWorkspaceStore.setState({
        oristudioCpDocument: {
          ...open,
          handle: open.handle + 1,
          loadSerial: open.loadSerial + 1,
          document: { ...open.document, metadata: {} },
        },
      })
    );
    expect(inHand()).toBe('CreaseSelect');
    await click(MOUNTAIN_LINE);
    expect(surface.selectedLines()).toEqual([MOUNTAIN_LINE]);
  });

  it('is how a point and a circle are selected too, but not with a tool that draws', async () => {
    await surface.mount();
    const selected = () => {
      const { points, circles } = useWorkspaceStore.getState().oristudioCpSelection;
      return { points, circles };
    };
    const clickBoth = () =>
      act(async () => {
        canvas().onSelect({ kind: 'point', id: 1 }, true);
        canvas().onSelect({ kind: 'circle', id: 2 }, true);
      });
    await clickBoth();
    expect(selected()).toEqual({ points: [1], circles: [2] });
    await pickOnRail('DrawCreaseFree');
    await clickBoth();
    expect(selected()).toEqual({ points: [1], circles: [2] });
  });

  it('flips that crease and no other with Flip Mountain/Valley', async () => {
    await surface.mount();
    await pickOnRail('CreaseToggleMv');
    surface.select({ lines: [VALLEY_LINE] });
    await click(MOUNTAIN_LINE);
    const [call] = kernel.take();
    expect(call).toMatchObject({ operation: 'CreaseToggleMv', payload: { line_ids: [5] } });
    expect(call?.payload.points).toBeUndefined();
  });

  it('erases what the Eraser is on: a crease, a circle or a box', async () => {
    await surface.mount();
    await pickOnRail('LineSegmentDelete');
    surface.select({ lines: [VALLEY_LINE], circles: [1] });
    const erase = async (gesture: () => unknown) => {
      await act(async () => void gesture());
      const [call, ...more] = kernel.take();
      expect(more).toEqual([]);
      expect(call?.operation).toBe('LineSegmentDelete');
      const { line_ids, circle_ids, points } = call!.payload;
      return { line_ids, circle_ids, points };
    };
    expect(await erase(() => canvas().onEraseLine(MOUNTAIN_LINE))).toEqual({ line_ids: [5] });
    expect(await erase(() => canvas().onEraseCircle?.(2))).toEqual({ circle_ids: [2] });
    expect(await erase(() => canvas().onEraseBox([A, B]))).toEqual({
      line_ids: [],
      points: [A, B],
    });
  });
});

describe('a box drawn with no tool on the canvas', () => {
  it('selects what is in it, and Shift adds to that', async () => {
    await surface.mount();
    await surface.armByName('CreaseSetFoldAngle');
    const box = (lines: number[], shift: boolean) =>
      act(async () => canvas().onBoxSelect({ lines, points: [], circles: [] }, shift));
    await box([MOUNTAIN_LINE], false);
    expect(surface.selectedLines()).toEqual([MOUNTAIN_LINE]);
    await box([VALLEY_LINE], true);
    expect(surface.selectedLines()).toEqual([MOUNTAIN_LINE, VALLEY_LINE]);
    await box([SECOND_MOUNTAIN_LINE], false);
    expect(surface.selectedLines()).toEqual([SECOND_MOUNTAIN_LINE]);
    expect(asked()).toEqual([]);
  });
});

describe('the keys that change what a tool sends', () => {
  it('a line type’s key picks it and keeps the tool', async () => {
    await surface.mount();
    await pickOnRail('DrawCreaseFree');
    await pressKey({ key: 's' });
    await commit({ points: [A, B] });
    expect(kernel.take()).toMatchObject([
      { operation: 'DrawCreaseFree', payload: { line_color: 'Blue2' } },
    ]);
  });

  it('Shift adds to the selection', async () => {
    await surface.mount();
    await commit({ points: [A, B], additive: true });
    expect(kernel.take()[0]?.payload.replace_selection).toBe(false);
  });

  it('the Shift button does the same on a touch screen', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      addEventListener() {},
      removeEventListener() {},
    }));
    try {
      await surface.mount();
      act(() => setShiftLatched(true));
      await commit({ points: [A, B] });
      expect(kernel.take()[0]?.payload.replace_selection).toBe(false);
      await click(MOUNTAIN_LINE);
      await click(VALLEY_LINE);
      expect(surface.selectedLines()).toEqual([MOUNTAIN_LINE, VALLEY_LINE]);
    } finally {
      act(() => resetShiftLatch());
      vi.unstubAllGlobals();
    }
  });

  it('Control draws in the other line type while it is held', async () => {
    await surface.mount();
    await pickOnRail('DrawCreaseFree');
    const drawn = async () => {
      await commit({ points: [A, B] });
      return kernel.take()[0]?.payload.line_color;
    };
    expect(await drawn()).toBe('Red1');
    await pressKey({ key: 'Control', ctrlKey: true });
    expect(await drawn()).toBe('Blue2');
    await releaseKey({ key: 'Control', ctrlKey: false });
    expect(await drawn()).toBe('Red1');
  });
});

describe('a pinned vertex', () => {
  it.each(['CreaseMove', 'CreaseMove4p', 'LengthenCrease', 'LengthenCreaseSameColor'] as const)(
    'goes with %s, which must leave it where it is',
    async (operation) => {
      await surface.mount({ toolOptions: { lengthenColorMode: 'active' } });
      await pickOnRail('VertexPin');
      await commit({ points: [A] });
      expect(asked()).toEqual([]);
      await surface.armByName(operation);
      await commit({ points: [A, B, C] });
      expect(kernel.take()).toMatchObject([
        { kind: 'runs', operation, payload: { pinned_points: [A] } },
      ]);
    }
  );

  it('does not go with a tool that moves nothing', async () => {
    await surface.mount();
    await pickOnRail('VertexPin');
    await commit({ points: [A] });
    await pickOnRail('DrawCreaseFree');
    await commit({ points: [A, B] });
    expect(kernel.take()[0]?.payload).not.toHaveProperty('pinned_points');
  });
});

describe('a measurement', () => {
  beforeEach(async () => {
    await surface.mount();
    await pickOnRail('DisplayLengthBetweenPoints1');
    let measurement = 0;
    kernel.answerPreview = async () => ({ ...EMPTY_PREVIEW, measurement: (measurement += 100) });
  });

  /** The last reading, as the tool window shows it. */
  const reading = () => {
    const shown = toolWindow()!.querySelector<HTMLButtonElement>('button[aria-live="polite"]')!;
    return shown.disabled ? null : shown.textContent;
  };

  it('is only ever asked for, and Backspace drops the last one', async () => {
    expect(reading()).toBeNull();
    await commit({ points: [A, B] });
    const first = reading();
    expect(first).toMatch(/\d/);
    await commit({ lineIds: [MOUNTAIN_LINE] });
    expect(kernel.take()).toMatchObject([
      { kind: 'previews', payload: { points: [A, B] } },
      // One crease is measured between its ends.
      {
        kind: 'previews',
        payload: {
          points: [
            { x: -100, y: 0 },
            { x: 100, y: 0 },
          ],
        },
      },
    ]);
    expect(reading()).toMatch(/\d/);
    expect(reading()).not.toBe(first);
    await pressKey({ key: 'Backspace' });
    expect(reading()).toBe(first);
    expect(asked()).toEqual([]);
  });

  it('is not what Backspace takes while creases are selected', async () => {
    await commit({ points: [A, B] });
    const shown = reading();
    surface.select({ lines: [MOUNTAIN_LINE] });
    await pressKey({ key: 'Backspace' });
    expect(reading()).toBe(shown);
  });

  // A selected text box is out of the measure tool's reach, so one Backspace never has to choose.
  it('is what Backspace takes with the tool in hand, and a selected text box without it', async () => {
    const texts = () => useWorkspaceStore.getState().oristudioCpAnnotations.length;
    await commit({ points: [A, B] });
    act(() =>
      useWorkspaceStore.setState({
        oristudioCpAnnotations: [TEXT],
        oristudioCpSelectedAnnotationId: TEXT.id,
      })
    );
    await pressKey({ key: 'Backspace' });
    expect(reading()).toBeNull();
    expect(texts()).toBe(1);

    await pressKey({ key: 'Escape' });
    expect(inHand()).toBe('CreaseSelect');
    act(() => useWorkspaceStore.setState({ oristudioCpSelectedAnnotationId: TEXT.id }));
    await pressKey({ key: 'Backspace' });
    expect(texts()).toBe(0);
  });

  it('goes with the tool', async () => {
    await commit({ points: [A, B] });
    await pickOnRail('DrawCreaseFree');
    await pickOnRail('DisplayLengthBetweenPoints1');
    expect(reading()).toBeNull();
  });
});

describe('Solve Fold Angles', () => {
  const picks = [MOUNTAIN_LINE, VALLEY_LINE, SECOND_MOUNTAIN_LINE];
  const answers = (count: number) => async () => ({ ...previewTo(10), candidate_count: count });

  beforeEach(async () => {
    await surface.mount({ toolOptions: { solveMode: 'three' } });
    await pickOnRail('VertexSolveFoldAngles');
  });

  it('applies the only answer on the third pick', async () => {
    kernel.answerPreview = answers(1);
    await commit({ lineIds: picks });
    expect(kernel.take()).toMatchObject([
      { kind: 'previews', operation: 'VertexSolveFoldAngles' },
      {
        kind: 'runs',
        operation: 'VertexSolveFoldAngles',
        payload: { line_ids: picks, candidate_index: 0 },
      },
    ]);
  });

  it('waits with more than one: arrows look at them, Enter applies the one shown', async () => {
    kernel.answerPreview = answers(3);
    await commit({ lineIds: picks });
    expect(asked()).toEqual(['previews VertexSolveFoldAngles']);

    for (const [key, index] of [
      ['ArrowRight', 1],
      ['ArrowRight', 2],
      ['ArrowLeft', 1],
    ] as const) {
      await pressKey({ key });
      expect(kernel.take()).toMatchObject([
        { kind: 'previews', payload: { line_ids: picks, candidate_index: index } },
      ]);
    }

    await pressKey({ key: 'Enter' });
    expect(kernel.take()).toMatchObject([
      { kind: 'runs', payload: { line_ids: picks, candidate_index: 1 } },
    ]);
    await pressKey({ key: 'Enter' });
    expect(asked()).toEqual([]);
  });
});

describe('Solve Undecided Creases', () => {
  const draft = async () => ({
    ...previewTo(10),
    propagation_creases: [{ line_id: VALLEY_LINE, degrees: 90 }],
  });

  beforeEach(async () => {
    await surface.mount();
    await pickOnRail('PropagateFoldAngles');
    surface.select({ lines: [MOUNTAIN_LINE] });
    kernel.answerPreview = draft;
  });

  it('shows what a click would change, and Enter applies that click', async () => {
    await commit({ points: [A] });
    const [preview, ...rest] = kernel.take();
    expect(rest).toEqual([]);
    expect(preview).toMatchObject({ kind: 'previews', payload: { points: [A] } });
    // The selection is another way to ask, so it must not go with a click.
    expect(preview?.payload).not.toHaveProperty('line_ids');
    expect(canvas().toolReplacedLineIds).toEqual([VALLEY_LINE]);

    await pressKey({ key: 'Enter' });
    const [run] = kernel.take();
    expect(run).toMatchObject({ kind: 'runs', payload: { points: [A] } });
    expect(run?.payload).not.toHaveProperty('line_ids');
  });

  it('works in the selection from its button', async () => {
    await pressInToolWindow('Solve in selection');
    expect(kernel.take()).toMatchObject([
      { kind: 'previews', payload: { line_ids: [MOUNTAIN_LINE] } },
    ]);
    await pressKey({ key: 'Enter' });
    expect(kernel.take()).toMatchObject([{ kind: 'runs', payload: { line_ids: [MOUNTAIN_LINE] } }]);
  });
});

/** One Escape does one thing; `escapeStopsFold.test.tsx` has the step above these. */
describe('Escape', () => {
  const escape = () => pressKey({ key: 'Escape' });

  beforeEach(() => surface.mount());

  it('leaves the text being typed, and keeps its tool', async () => {
    await pickOnRail('Text');
    const view = { origin: [400, 300], ex: [1, 0], ey: [0, 1] } as const;
    act(() => canvas().onViewChange?.({ model: view, user: view }));
    await act(async () => canvas().onTextCreate?.(A));
    const typing = () => document.querySelector('[contenteditable="true"]') !== null;
    expect(typing()).toBe(true);
    await escape();
    expect(typing()).toBe(false);
    expect(canvas().activeToolInputMode).toBe('text');
  });

  it('puts the hand down before it clears the selection', async () => {
    await pickOnRail('DrawCreaseFree');
    surface.select({ lines: [MOUNTAIN_LINE] });
    await pressKey({ key: '1' });
    expect(canvas().panToolActive).toBe(true);

    await escape();
    expect(canvas().panToolActive).toBe(false);
    expect(surface.selectedLines()).toEqual([MOUNTAIN_LINE]);

    await escape();
    expect(surface.selectedLines()).toEqual([]);
    expect(inHand()).toBe('DrawCreaseFree');

    await escape();
    expect(inHand()).toBe('CreaseSelect');
  });

  it('gives up a gesture before the selection', async () => {
    await pickOnRail('ParallelDraw');
    surface.select({ lines: [MOUNTAIN_LINE] });
    await act(async () => canvas().onToolPickProgress(1));
    await escape();
    expect(inHand()).toBe('CreaseSelect');
    expect(surface.selectedLines()).toEqual([MOUNTAIN_LINE]);
  });

  it('turns down fold angles still to be chosen, and keeps the tool', async () => {
    await pickOnRail('VertexSolveFoldAngles');
    kernel.answerPreview = async () => ({ ...previewTo(10), candidate_count: 2 });
    await commit({ lineIds: [MOUNTAIN_LINE, VALLEY_LINE, SECOND_MOUNTAIN_LINE] });
    expect(shownPreview()).toEqual([10]);
    await escape();
    expect(shownPreview()).toEqual([]);
    expect(inHand()).toBe('VertexSolveFoldAngles');
    await pressKey({ key: 'Enter' });
    expect(asked()).toEqual(['previews VertexSolveFoldAngles']);
  });

  it('turns down solved creases, and keeps the tool and the selection', async () => {
    await pickOnRail('PropagateFoldAngles');
    surface.select({ lines: [MOUNTAIN_LINE] });
    kernel.answerPreview = async () => ({
      ...previewTo(10),
      propagation_creases: [{ line_id: VALLEY_LINE, degrees: 90 }],
    });
    await commit({ points: [A] });
    expect(canvas().toolReplacedLineIds).toEqual([VALLEY_LINE]);
    await escape();
    expect(canvas().toolReplacedLineIds).toEqual([]);
    expect(inHand()).toBe('PropagateFoldAngles');
    expect(surface.selectedLines()).toEqual([MOUNTAIN_LINE]);
  });

  it('puts down the hand when nothing else is going on, and stays on Box Select', async () => {
    await escape();
    expect(inHand()).toBe('CreaseSelect');
    expect(asked()).toEqual([]);
  });
});

describe('the view keys', () => {
  const CAMERA_KEYS: readonly [string, KeyboardEventInit, string][] = [
    ['viewport.zoomIn', { key: '6' }, 'zoomIn()'],
    ['viewport.zoomIn', { key: '=', metaKey: true, ctrlKey: true }, 'zoomIn()'],
    ['viewport.zoomOut', { key: '5' }, 'zoomOut()'],
    ['viewport.zoomOut', { key: '-', metaKey: true, ctrlKey: true }, 'zoomOut()'],
    ['viewport.fit', { key: '0', metaKey: true, ctrlKey: true }, 'fit()'],
    ['viewport.actualSize', { key: '1', metaKey: true, ctrlKey: true }, 'setZoomPercent(100)'],
    ['viewport.rotateCcw', { key: '3' }, `rotateBy(${-Math.PI / 16})`],
    ['viewport.rotateCw', { key: '4' }, `rotateBy(${Math.PI / 16})`],
    ['viewport.resetRotation', { key: 'F9' }, 'rotateReset()'],
  ];
  /** The ones that do something else: each has its own test in this file. */
  const OTHER_KEYS: readonly string[] = [
    'viewport.pan',
    'viewport.cancel',
    'viewport.delete',
    'viewport.solveAnglesPrevious',
    'viewport.solveAnglesNext',
    'viewport.solveAnglesApply',
    'viewport.contextMenu',
    'viewport.simulateSelectionInline',
  ];

  it('are all accounted for', () => {
    const all = SHORTCUT_DEFINITIONS.map(({ id }) => id).filter((id) => id.startsWith('viewport.'));
    expect([...new Set([...CAMERA_KEYS.map(([id]) => id), ...OTHER_KEYS])].sort()).toEqual(
      [...all].sort()
    );
  });

  let moves: string[] = [];
  let unregister = () => {};
  beforeEach(async () => {
    moves = [];
    const record =
      (name: string) =>
      (...args: number[]) =>
        void moves.push(`${name}(${args.join(', ')})`);
    unregister = registerCpCamera({
      zoomIn: record('zoomIn'),
      zoomOut: record('zoomOut'),
      fit: record('fit'),
      setZoomPercent: record('setZoomPercent'),
      rotateBy: record('rotateBy'),
      rotateTo: record('rotateTo'),
      rotateReset: record('rotateReset'),
      frameModelBounds: () => undefined,
    } satisfies CpCameraHandle);
    await surface.mount();
    // It has no key until the user gives it one.
    useShortcutStore.setState({ overrides: { 'viewport.resetRotation': [{ key: 'f9' }] } });
  });
  afterEach(() => {
    unregister();
    useShortcutStore.setState({ overrides: {} });
  });

  it.each(CAMERA_KEYS)('%s', async (_id, key, move) => {
    await pickOnRail('DrawCreaseFree');
    await pressKey(key);
    expect(moves).toEqual([move]);
    expect(inHand()).toBe('DrawCreaseFree');
  });

  it('1 picks the hand up and puts it down, and the tool stays', async () => {
    await pickOnRail('DrawCreaseFree');
    for (const up of [true, false]) {
      await pressKey({ key: '1' });
      expect(canvas().panToolActive).toBe(up);
      expect(inHand()).toBe('DrawCreaseFree');
    }
  });

  it('Shift+S simulates the selection, and says so when it is no region', async () => {
    const said = vi.spyOn(toast, 'error').mockReturnValue('');
    await pressKey({ key: 'S', shiftKey: true });
    expect(said).toHaveBeenCalledWith('Select a closed region to simulate.');
    said.mockRestore();
  });

  it('Shift+F10 opens the selection’s menu', async () => {
    surface.select({ lines: [MOUNTAIN_LINE] });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    await pressKey({ key: 'F10', shiftKey: true });
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
  });
});

describe('the keys that fold', () => {
  const HOLD_STILL = 'cp.action.change-standard-face';
  beforeEach(async () => {
    vi.clearAllMocks();
    // It has no key until the user gives it one.
    useShortcutStore.setState({ overrides: { [HOLD_STILL]: [{ alt: true, key: 'h' }] } });
    await surface.mount();
    await pickOnRail('DrawCreaseFree');
    surface.select({ lines: [MOUNTAIN_LINE] });
  });
  afterEach(() => useShortcutStore.setState({ overrides: {} }));

  it.each([
    ['G folds the selection', { key: 'g' }, 'plain'],
    ['Shift+G folds it with a layer order', { key: 'G', shiftKey: true }, 'withLayerOrder'],
    ['Hold still’s picks the face', { key: 'h', code: 'KeyH', altKey: true }, 'holdStill'],
  ] as const)('%s, and the tool stays', async (_name, key, does) => {
    await pressKey(key);
    for (const [name, fold] of Object.entries(folds)) {
      expect([name, fold.mock.calls.length]).toEqual([name, name === does ? 1 : 0]);
    }
    if (does !== 'holdStill') expect(folds[does].mock.calls[0][0]).toEqual([MOUNTAIN_LINE]);
    expect(inHand()).toBe('DrawCreaseFree');
  });
});

describe('picking another tool', () => {
  it('leaves nothing of the last one on the canvas', async () => {
    await surface.mount();
    await pickOnRail('VoronoiCreate');
    await act(async () => canvas().onVoronoiSeedsChange([A, B]));
    expect(canvas().voronoiSeeds).toEqual([A, B]);
    await pickOnRail('DrawCreaseFree');
    expect(canvas().voronoiSeeds).toEqual([]);
    expect(inHand()).toBe('DrawCreaseFree');
  });
});

describe('Voronoi’s points', () => {
  it('stay behind when another file is opened, with what was drawn for them', async () => {
    await surface.mount();
    kernel.answerPreview = async () => ({ ...previewTo(20), points: [A, B] });
    await pickOnRail('VoronoiCreate');
    await act(async () => canvas().onVoronoiSeedsChange([A, B]));
    expect(shownPreview()).toEqual([20]);
    act(() =>
      useWorkspaceStore.setState(({ oristudioCpDocument: open }) => ({
        oristudioCpDocument: { ...open!, loadSerial: open!.loadSerial + 1 },
      }))
    );
    expect(inHand()).toBe('VoronoiCreate');
    expect(canvas().voronoiSeeds).toEqual([]);
    expect(shownPreview()).toEqual([]);
    expect(canvas().toolCommandPreviewPoints).toEqual([]);
    expect(toolWindow()?.textContent).not.toContain('Clear seeds');
  });

  it('go with their button, and the tool stays', async () => {
    await surface.mount();
    await pickOnRail('VoronoiCreate');
    await act(async () => canvas().onVoronoiSeedsChange([A, B]));
    await pressInToolWindow('Clear seeds');
    expect(canvas().voronoiSeeds).toEqual([]);
    expect(inHand()).toBe('VoronoiCreate');
  });
});
