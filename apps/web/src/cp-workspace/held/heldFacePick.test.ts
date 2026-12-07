// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TFunction } from 'i18next';
import type {
  OristudioCpDocumentState,
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedFigureSnapshot,
  OristudioCpFoldedPaperScene,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import type { OristudioCpHoldOutcome } from '../../store/workspaceStore/types';

/**
 * Edit's Hold still pick (`implementation-plans/hold-still-face.md`, D3),
 * through the store it is armed in: one figure at a time, the face under the
 * pointer found on its paper, a click on a face holding it still through the
 * verb (one entry, which keeps the face's inside) and turning the pick off
 * once it has, a click off the paper ignored, a refused hold said and the
 * pick kept armed; and everything that ends its figure's selection turning
 * it off, never Esc.
 */

const runtime = vi.hoisted(() => ({ index: null as unknown }));
vi.mock('../../store/workspaceStore/oristudioCpRuntime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/oristudioCpRuntime')>()),
  fetchOristudioCpSheetIndex: async () => runtime.index,
}));

const verbs = vi.hoisted(() => ({
  hold: vi.fn<(...args: unknown[]) => Promise<OristudioCpHoldOutcome | undefined>>(async () => ({
    status: 'held',
    sideChanged: false,
    left: 0,
  })),
  release: vi.fn<(...args: unknown[]) => Promise<OristudioCpHoldOutcome | undefined>>(async () => ({
    status: 'held',
    sideChanged: false,
    left: 0,
  })),
}));
vi.mock('../folded/foldedFigureVerbs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../folded/foldedFigureVerbs')>()),
  holdFoldedFigureFaceAsEntry: verbs.hold,
  releaseFoldedFigureFaceAsEntry: verbs.release,
}));

const toasts = vi.hoisted(() => ({ message: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    error: toasts.error,
    success: vi.fn(),
    message: toasts.message,
    dismiss: vi.fn(),
  }),
}));

import { useWorkspaceStore } from '../../store/workspaceStore';
import { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { cpLinesByIds, foldedSourceBounds } from '../folded/foldedFigureStaleness';
import { resetFoldedFlatScenes, setFoldedFlatScene } from '../folded/foldedFlatScenes';
import { heldFacePickHolds } from '../../store/workspaceStore/heldFacePickLifetime';
import {
  heldFacePickArmed,
  heldFacePickClaimsAt,
  holdStillSelectedFigure,
  hoverHeldFacePickAt,
  pickHeldFaceAt,
  releaseHeldFace,
  toggleHeldFacePick,
} from './heldFacePick';
import { heldFacePickHover, subscribeHeldFacePickHover } from './heldFacePickHover';

const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;

function line(a: Point, b: Point, color: string): OristudioCpLineSegment {
  return {
    a,
    b,
    color,
    active: 'Inactive0',
    selected: 0,
    customized: 0,
    customized_color: { red: 0, green: 0, blue: 0 },
  } as unknown as OristudioCpLineSegment;
}

/** One 4-square sheet with an X: its four borders, a mountain and a valley. */
const LINES = [
  line({ x: 0, y: 0 }, { x: 4, y: 0 }, 'Black0'),
  line({ x: 4, y: 0 }, { x: 4, y: 4 }, 'Black0'),
  line({ x: 4, y: 4 }, { x: 0, y: 4 }, 'Black0'),
  line({ x: 0, y: 4 }, { x: 0, y: 0 }, 'Black0'),
  line({ x: 0, y: 0 }, { x: 4, y: 4 }, 'Red1'),
  line({ x: 4, y: 0 }, { x: 0, y: 4 }, 'Blue2'),
];
const ALL = [1, 2, 3, 4, 5, 6];

function cpState(): OristudioCpDocumentState {
  const document = createStarterOristudioCpDocument();
  return {
    handle: 4,
    loadSerial: 1,
    document: { ...document, crease_pattern: { ...document.crease_pattern, line_segments: LINES } },
    geometry: null,
    summary: null,
    source: { format: 'cp', filename: 'Untitled.cp', path: null },
  } as unknown as OristudioCpDocumentState;
}

/** The X's four faces, from the middle out to each side: face 0 is the one along y = 0. */
function scene(): OristudioCpFoldedPaperScene {
  const points = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 4 },
    { x: 0, y: 4 },
    { x: 2, y: 2 },
  ];
  const face = (corners: number[]) => ({
    outline: corners.map((at) => points[at]!),
    points: corners,
    front_up: true,
    edges: [],
  });
  return {
    schema_version: 3,
    flipped: false,
    sheet: 4,
    faces: [face([0, 1, 4]), face([1, 2, 4]), face([2, 3, 4]), face([3, 0, 4])],
    subfaces: [],
    aux_lines: [],
    sheet_points: points,
  };
}

/** A snapshot whose colours are the default style's, so the paper mirror writes nothing. */
function snapshot(): OristudioCpFoldedFigureSnapshot {
  return {
    model: {
      front_color: { red: 255, green: 255, blue: 50 },
      back_color: { red: 233, green: 233, blue: 233 },
      line_color: { red: 0, green: 0, blue: 0 },
      scale: 1,
      rotation: 0,
      anti_alias: true,
      display_shadows: false,
      state: 'Front0',
      folded_cases: 1,
      transparent_transparency: 16,
      transparency_color: false,
    },
    estimation_step: 'Step5',
    display_style: 'Paper5',
    discovered_fold_cases: 1,
    current_fold_case: 1,
    find_another_overlap_valid: false,
    text_result: '',
    wireframe: null,
  } as unknown as OristudioCpFoldedFigureSnapshot;
}

function figure(
  id: string,
  handle: number,
  overrides: Partial<OristudioCpFoldedFigureEntry> = {}
): OristudioCpFoldedFigureEntry {
  return {
    id,
    title: id,
    handle,
    sourceKind: 'generated-from-current-cp',
    sourceCpRevision: 0,
    startingFaceId: 1,
    heldAt: null,
    displayStyle: 'Paper5',
    status: 'ready',
    placement: { offset: { x: 0, y: 0 }, scale: 1, rotation: 0 },
    snapshot: snapshot(),
    renderSnapshot: null,
    sourceBounds: foldedSourceBounds(cpLinesByIds(cpState().document, ALL)),
    sourceLineIds: ALL,
    error: null,
    ...overrides,
  };
}

const state = () => useWorkspaceStore.getState();
const initial = useWorkspaceStore.getInitialState();

/** The figures, the first selected, its scene where the canvas's table keeps it. */
function seed(...figures: OristudioCpFoldedFigureEntry[]) {
  useWorkspaceStore.setState({
    oristudioCpDocument: cpState(),
    oristudioCpFoldedFigures: figures,
    oristudioCpActiveFoldedFigureId: figures[0]?.id ?? null,
  });
  for (const entry of figures) {
    if (entry.snapshot) setFoldedFlatScene(entry.handle, entry.snapshot, scene());
  }
}

beforeEach(() => {
  useWorkspaceStore.setState(initial, true);
  runtime.index = new CpSheetIndex({
    bounds: new Float64Array([0, 0, 4, 4]),
    outlineOffsets: new Uint32Array([0, 4]),
    outlineCoords: new Float64Array([0, 0, 4, 0, 4, 4, 0, 4]),
    lineCounts: new Uint32Array([6]),
    lineSheet: new Int32Array([0, 0, 0, 0, 0, 0]),
  });
  verbs.hold.mockClear();
  verbs.release.mockClear();
  toasts.message.mockClear();
  toasts.error.mockClear();
});

afterEach(() => {
  useWorkspaceStore.setState(initial, true);
  resetFoldedFlatScenes();
});

describe('arming the pick', () => {
  it('is one toggle per figure, armed on the fold it has now', () => {
    seed(figure('a', 3));
    toggleHeldFacePick('a');
    expect(state().oristudioCpHeldFacePick).toEqual({ figureId: 'a', handle: 3 });
    expect(heldFacePickArmed()).toBe(true);
    toggleHeldFacePick('a');
    expect(state().oristudioCpHeldFacePick).toBeNull();
    expect(heldFacePickArmed()).toBe(false);
  });
});

describe('the face under the pointer', () => {
  it('is the face of the armed figure’s paper there, said only when it changes', () => {
    seed(figure('a', 3));
    const heard = vi.fn();
    const off = subscribeHeldFacePickHover(heard);
    try {
      // Not armed: nothing is under the pointer.
      hoverHeldFacePickAt({ x: 2, y: 0.5 });
      expect(heldFacePickHover()).toBeNull();
      toggleHeldFacePick('a');
      hoverHeldFacePickAt({ x: 2, y: 0.5 });
      expect(heldFacePickHover()).toEqual({ figureId: 'a', face: 0 });
      hoverHeldFacePickAt({ x: 2.2, y: 0.6 });
      expect(heard).toHaveBeenCalledTimes(1);
      hoverHeldFacePickAt({ x: 3.5, y: 2 });
      expect(heldFacePickHover()).toEqual({ figureId: 'a', face: 1 });
      // Off the paper.
      hoverHeldFacePickAt({ x: 9, y: 9 });
      expect(heldFacePickHover()).toBeNull();
      expect(heard).toHaveBeenCalledTimes(3);
    } finally {
      off();
    }
  });

  it('is forgotten as the pick turns off', () => {
    seed(figure('a', 3));
    toggleHeldFacePick('a');
    hoverHeldFacePickAt({ x: 2, y: 0.5 });
    expect(heldFacePickHover()).not.toBeNull();
    toggleHeldFacePick('a');
    expect(heldFacePickHover()).toBeNull();
  });
});

describe('a click while the pick is armed', () => {
  it('holds the face under it still through the verb, with the click, and turns the pick off once it has', async () => {
    seed(figure('a', 3));
    toggleHeldFacePick('a');
    const picked = pickHeldFaceAt({ x: 3.5, y: 2 });
    // Armed while the hold folds; a second click waits for it, and holds nothing more.
    expect(state().oristudioCpHeldFacePick).toEqual({ figureId: 'a', handle: 3 });
    await pickHeldFaceAt({ x: 3.5, y: 2 });
    await picked;
    expect(verbs.hold).toHaveBeenCalledTimes(1);
    expect(verbs.hold).toHaveBeenCalledWith('a', { x: 3.5, y: 2 }, expect.any(Function));
    expect(state().oristudioCpHeldFacePick).toBeNull();
  });

  it('turns the pick off for a face held already', async () => {
    seed(figure('a', 3));
    toggleHeldFacePick('a');
    verbs.hold.mockResolvedValueOnce({ status: 'unchanged' });
    await pickHeldFaceAt({ x: 3.5, y: 2 });
    expect(state().oristudioCpHeldFacePick).toBeNull();
    expect(toasts.message).not.toHaveBeenCalled();
  });

  it('is ignored off the figure’s paper, and the pick stays armed', async () => {
    seed(figure('a', 3));
    toggleHeldFacePick('a');
    await pickHeldFaceAt({ x: 9, y: 9 });
    expect(verbs.hold).not.toHaveBeenCalled();
    expect(state().oristudioCpHeldFacePick).toEqual({ figureId: 'a', handle: 3 });
  });

  it('goes to the kernel, which finds the face, while the figure’s faces are not known', async () => {
    seed(figure('a', 3));
    resetFoldedFlatScenes();
    toggleHeldFacePick('a');
    await pickHeldFaceAt({ x: 9, y: 9 });
    expect(verbs.hold).toHaveBeenCalledWith('a', { x: 9, y: 9 }, expect.any(Function));
  });

  it('stays armed, saying nothing, for a click the kernel finds off the paper', async () => {
    seed(figure('a', 3));
    resetFoldedFlatScenes();
    toggleHeldFacePick('a');
    verbs.hold.mockResolvedValueOnce({ status: 'refused', reason: 'off-paper' });
    await pickHeldFaceAt({ x: 9, y: 9 });
    expect(verbs.hold).toHaveBeenCalledWith('a', { x: 9, y: 9 }, expect.any(Function));
    expect(state().oristudioCpHeldFacePick).toEqual({ figureId: 'a', handle: 3 });
    expect(toasts.message).not.toHaveBeenCalled();
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('stays armed and says why when the hold is refused, once', async () => {
    seed(figure('a', 3));
    toggleHeldFacePick('a');
    verbs.hold.mockResolvedValueOnce({ status: 'refused', reason: 'not-drawn' });
    await pickHeldFaceAt({ x: 3.5, y: 2 });
    expect(toasts.error).toHaveBeenLastCalledWith(
      'The model couldn’t be folded holding that face still, so nothing changed.'
    );
    expect(state().oristudioCpHeldFacePick).toEqual({ figureId: 'a', handle: 3 });
    verbs.hold.mockResolvedValueOnce({ status: 'refused', reason: 'not-ready' });
    await pickHeldFaceAt({ x: 3.5, y: 2 });
    expect(toasts.message).toHaveBeenLastCalledWith(
      'This folded model isn’t ready, so no face was held still.'
    );
    // A fault the store reported says why itself, as an error: not again here.
    verbs.hold.mockImplementationOnce(async () => {
      useWorkspaceStore.setState({
        error: { code: 'invalid_operation', message: 'the kernel said no' },
      });
      return { status: 'refused', reason: 'not-drawn' };
    });
    await pickHeldFaceAt({ x: 3.5, y: 2 });
    expect(toasts.error).toHaveBeenCalledTimes(1);
    expect(state().oristudioCpHeldFacePick).toEqual({ figureId: 'a', handle: 3 });
  });

  it('says why when the order shown could not be kept, or the layer order engine was not there, and stays armed', async () => {
    seed(figure('a', 3));
    toggleHeldFacePick('a');
    verbs.hold.mockResolvedValueOnce({ status: 'refused', reason: 'order-not-kept' });
    await pickHeldFaceAt({ x: 3.5, y: 2 });
    expect(toasts.error).toHaveBeenLastCalledWith(
      'This model’s layer order couldn’t be kept with another face held still, so nothing changed.'
    );
    verbs.hold.mockResolvedValueOnce({
      status: 'refused',
      reason: 'layer-order-lost',
      offline: true,
    });
    await pickHeldFaceAt({ x: 3.5, y: 2 });
    // Only a reload retries a load that failed, so the toast offers one.
    expect(toasts.error).toHaveBeenLastCalledWith(
      'Layer order couldn’t load, so nothing changed. Reload Ori Studio to try again.',
      {
        action: expect.objectContaining({ onClick: expect.any(Function) }),
      }
    );
    verbs.hold.mockResolvedValueOnce({
      status: 'refused',
      reason: 'layer-order-lost',
      offline: false,
    });
    await pickHeldFaceAt({ x: 3.5, y: 2 });
    expect(toasts.error).toHaveBeenLastCalledWith(
      'Layer order stopped unexpectedly, so nothing changed.'
    );
    expect(state().oristudioCpHeldFacePick).toEqual({ figureId: 'a', handle: 3 });
  });

  it('does nothing while no pick is armed', async () => {
    seed(figure('a', 3));
    await pickHeldFaceAt({ x: 3.5, y: 2 });
    expect(verbs.hold).not.toHaveBeenCalled();
  });
});

describe('the Held face row’s reset', () => {
  it('holds the middle as one entry, and says why when it is refused, as a pick does', async () => {
    seed(figure('a', 3));
    await releaseHeldFace('a', t);
    expect(verbs.release).toHaveBeenCalledWith('a', t);
    expect(toasts.error).not.toHaveBeenCalled();
    verbs.release.mockResolvedValueOnce({ status: 'refused', reason: 'order-not-kept' });
    await releaseHeldFace('a', t);
    expect(toasts.error).toHaveBeenLastCalledWith(
      'This model’s layer order couldn’t be kept with another face held still, so nothing changed.'
    );
    // A fault the store reported says why itself.
    verbs.release.mockImplementationOnce(async () => {
      useWorkspaceStore.setState({
        error: { code: 'invalid_operation', message: 'the kernel said no' },
      });
      return { status: 'refused', reason: 'not-drawn' };
    });
    await releaseHeldFace('a', t);
    expect(toasts.error).toHaveBeenCalledTimes(1);
  });
});

describe('what the pick claims from a layer over the crease pattern', () => {
  it('is a primary press on its figure’s paper, while it is armed', () => {
    seed(figure('a', 3));
    expect(heldFacePickClaimsAt({ x: 2, y: 0.5 })).toBe(false);
    toggleHeldFacePick('a');
    expect(heldFacePickClaimsAt({ x: 2, y: 0.5 })).toBe(true);
    expect(heldFacePickClaimsAt({ x: 9, y: 9 })).toBe(false);
    expect(heldFacePickClaimsAt(null)).toBe(false);
  });
});

describe('what turns the pick off', () => {
  it('holds while its figure is selected, flat, ready and the fold it was armed on', () => {
    const a = figure('a', 3);
    const base = { oristudioCpActiveFoldedFigureId: 'a', oristudioCpFoldedFigures: [a] };
    const pick = { figureId: 'a', handle: 3 };
    expect(heldFacePickHolds(base, pick)).toBe(true);
    expect(heldFacePickHolds({ ...base, oristudioCpActiveFoldedFigureId: null }, pick)).toBe(false);
    expect(heldFacePickHolds({ ...base, oristudioCpFoldedFigures: [] }, pick)).toBe(false);
    expect(
      heldFacePickHolds({ ...base, oristudioCpFoldedFigures: [{ ...a, status: 'loading' }] }, pick)
    ).toBe(false);
    expect(
      heldFacePickHolds({ ...base, oristudioCpFoldedFigures: [{ ...a, handle: 9 }] }, pick)
    ).toBe(false);
    const spatial = {
      ...a,
      snapshot: null,
      folded3d: {} as OristudioCpFoldedFigureEntry['folded3d'],
    };
    expect(heldFacePickHolds({ ...base, oristudioCpFoldedFigures: [spatial] }, pick)).toBe(false);
  });

  it('ends with the selection, a fold, a delete, an undo’s other fold, or a tool armed', () => {
    const cases: [string, () => void][] = [
      ['deselected', () => state().setOristudioCpActiveFoldedFigure(null)],
      [
        'another selected',
        () => useWorkspaceStore.setState({ oristudioCpActiveFoldedFigureId: 'b' }),
      ],
      [
        'folding',
        () =>
          useWorkspaceStore.setState({
            oristudioCpFoldedFigures: [figure('a', 3, { status: 'loading' }), figure('b', 5)],
          }),
      ],
      [
        'folded again',
        () =>
          useWorkspaceStore.setState({
            oristudioCpFoldedFigures: [figure('a', 7), figure('b', 5)],
          }),
      ],
      ['deleted', () => useWorkspaceStore.setState({ oristudioCpFoldedFigures: [figure('b', 5)] })],
      ['a tool armed', () => state().setOristudioCpActiveToolId('cp.action.draw-crease-free')],
    ];
    for (const [what, act] of cases) {
      seed(figure('a', 3), figure('b', 5));
      toggleHeldFacePick('a');
      expect(state().oristudioCpHeldFacePick, what).not.toBeNull();
      act();
      expect(state().oristudioCpHeldFacePick, what).toBeNull();
    }
  });

  it('stays through a change that leaves its figure as it was', () => {
    seed(figure('a', 3), figure('b', 5));
    toggleHeldFacePick('a');
    useWorkspaceStore.setState({
      oristudioCpFoldedFigures: [figure('a', 3), figure('b', 5, { status: 'loading' })],
    });
    expect(state().oristudioCpHeldFacePick).toEqual({ figureId: 'a', handle: 3 });
  });

  it('ends with the document', async () => {
    seed(figure('a', 3));
    toggleHeldFacePick('a');
    await state().clearOristudioCpDocument();
    expect(state().oristudioCpHeldFacePick).toBeNull();
  });
});

describe('the Hold still command', () => {
  it('arms the selected flat figure’s pick, and turns it off again', async () => {
    seed(figure('a', 3));
    await holdStillSelectedFigure(t);
    expect(state().oristudioCpHeldFacePick).toEqual({ figureId: 'a', handle: 3 });
    await holdStillSelectedFigure(t);
    expect(state().oristudioCpHeldFacePick).toBeNull();
    expect(toasts.message).not.toHaveBeenCalled();
  });

  it('says why when no flat figure is selected, and arms nothing', async () => {
    seed(figure('a', 3));
    useWorkspaceStore.setState({ oristudioCpActiveFoldedFigureId: null });
    await holdStillSelectedFigure(t);
    expect(toasts.message).toHaveBeenLastCalledWith(
      'Select a flat folded model to pick the face that holds still'
    );
    const spatial = figure('s', 8, {
      snapshot: null,
      folded3d: {} as OristudioCpFoldedFigureEntry['folded3d'],
    });
    seed(spatial);
    await holdStillSelectedFigure(t);
    expect(toasts.message).toHaveBeenCalledTimes(2);
    expect(state().oristudioCpHeldFacePick).toBeNull();
  });

  it('says why when no face of the selected figure can be picked', async () => {
    seed(figure('a', 3, { status: 'loading' }));
    await holdStillSelectedFigure(t);
    expect(toasts.message).toHaveBeenLastCalledWith('Folding…');
    expect(state().oristudioCpHeldFacePick).toBeNull();
  });
});
