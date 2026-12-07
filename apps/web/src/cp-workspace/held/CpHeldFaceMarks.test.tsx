import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OristudioCpDocumentState,
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedFigureSnapshot,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';

/**
 * What the selected flat figure's held face shows on Edit's canvas
 * (`implementation-plans/hold-still-face.md`, D3 and D4), read by data
 * attribute: the dot inside the face its fold holds still — a picked spot,
 * the face under the middle of the paper, or the face a figure was saved
 * with — and, while its Hold still pick is armed, the face under the pointer
 * ringed on the crease pattern and lit on the figure.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const kernel = vi.hoisted(() => ({
  index: null as unknown,
  middle: vi.fn(),
}));
vi.mock('../../store/workspaceStore/oristudioCpRuntime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/oristudioCpRuntime')>()),
  fetchOristudioCpSheetIndex: async () => kernel.index,
  getOristudioCpStartingFaceAt: kernel.middle,
}));

import { useWorkspaceStore } from '../../store/workspaceStore';
import { cpModelToSvg } from '../../lib/creasePatternViewport';
import { ringInterior } from '../../layer-order/panes/layerPaneFigure';
import { applyFoldedPlacementToPoint, foldedFigurePivot } from '../adapters/cpFoldedToScene';
import { cpOverlayViewStore } from '../cpOverlayViewStore';
import { cpLinesByIds, foldedSourceBounds } from '../folded/foldedFigureStaleness';
import { resetFoldedFlatScenes, setFoldedFlatScene } from '../folded/foldedFlatScenes';
import { foldedFigureWantsSpread } from '../folded/foldedFlatSpreadScene';
import { DEFAULT_DEPTH_SPREAD } from '../folded/layerSpreadSettings';
import { CpHeldFaceMarks } from './CpHeldFaceMarks';
import { setHeldFacePickHover } from './heldFacePickHover';
import { heldCanvas, keyedHeldSpot, LEFT, RIGHT } from './heldSpots.fixtures';
import { ownFaceDotAt } from './useHeldFaceMarks';

const at = heldCanvas(LEFT, RIGHT);

/** Model → CSS: ten px a unit, from (100, 50). */
const MODEL_VIEW = { origin: [100, 50], ex: [10, 0], ey: [0, 10] } as const;
/** User → CSS: as drawn, from (5, 5). */
const USER_VIEW = { origin: [5, 5], ex: [1, 0], ey: [0, 1] } as const;
const css = ({ x, y }: Point) => ({ x: 100 + 10 * x, y: 50 + 10 * y });

/** The left sheet's X folded: four faces from its middle out to each side, face 0 along y = 0. */
function scene(): OristudioCpFoldedPaperScene {
  const points = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 4 },
    { x: 0, y: 4 },
    { x: 2, y: 2 },
  ];
  const face = (corners: number[]) => ({
    outline: corners.map((p) => points[p]!),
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

const SNAPSHOT = {
  model: {
    front_color: { red: 255, green: 255, blue: 50 },
    back_color: { red: 233, green: 233, blue: 233 },
    line_color: { red: 0, green: 0, blue: 0 },
    scale: 1,
    rotation: 0,
    state: 'Front0',
  },
  discovered_fold_cases: 1,
  current_fold_case: 1,
  wireframe: null,
} as unknown as OristudioCpFoldedFigureSnapshot;

function figure(more: Partial<OristudioCpFoldedFigureEntry> = {}): OristudioCpFoldedFigureEntry {
  return {
    id: 'figure-1',
    title: 'Folded model 1',
    handle: 3,
    sourceKind: 'generated-from-current-cp',
    sourceCpRevision: 0,
    startingFaceId: 2,
    heldAt: null,
    displayStyle: 'Paper5',
    status: 'ready',
    snapshot: SNAPSHOT,
    renderSnapshot: null,
    placement: { offset: { x: 30, y: 0 }, scale: 2, rotation: 0 },
    sourceBounds: foldedSourceBounds(cpLinesByIds(at.document, at.left)),
    sourceLineIds: at.left,
    error: null,
    ...more,
  };
}

const initial = useWorkspaceStore.getInitialState();
let root: Root | null = null;
let host: HTMLDivElement | null = null;

async function mount(
  entry: OristudioCpFoldedFigureEntry,
  more: Partial<ReturnType<typeof useWorkspaceStore.getState>> = {}
) {
  useWorkspaceStore.setState({
    oristudioCpDocument: {
      handle: 4,
      loadSerial: 1,
      document: at.document,
    } as unknown as OristudioCpDocumentState,
    oristudioCpFoldedFigures: [entry],
    oristudioCpActiveFoldedFigureId: entry.id,
    ...more,
  });
  if (entry.snapshot) setFoldedFlatScene(entry.handle, entry.snapshot, scene());
  await act(async () => root?.render(<CpHeldFaceMarks figure={entry} />));
  // The sheet index and the kernel's answers land.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const marks = () => host!.querySelector('[data-held-face-marks]');
const dot = () => {
  const found = host!.querySelector('[data-held-face-dot]');
  return found
    ? { x: Number(found.getAttribute('cx')), y: Number(found.getAttribute('cy')) }
    : null;
};

/** The X's faces in crease-pattern coordinates: along x = 4 (face 2 from 1), and along y = 4 (face 3). */
const RIGHT_FACE: Point[] = [
  { x: 4, y: 0 },
  { x: 4, y: 4 },
  { x: 2, y: 2 },
];
const TOP_FACE: Point[] = [
  { x: 4, y: 4 },
  { x: 0, y: 4 },
  { x: 2, y: 2 },
];

beforeEach(() => {
  useWorkspaceStore.setState(initial, true);
  kernel.index = at.index;
  kernel.middle.mockReset();
  // The middle of the paper lies on the X's crossing: the kernel holds the face beside it, along y = 4.
  kernel.middle.mockResolvedValue({
    starting_face_id: 3,
    point: { x: 2, y: 3.2 },
    found: 'middle',
    ring: TOP_FACE,
  });
  cpOverlayViewStore.set({ model: MODEL_VIEW, user: USER_VIEW });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  setHeldFacePickHover(null);
  resetFoldedFlatScenes();
  useWorkspaceStore.setState(initial, true);
});

describe('the dot', () => {
  it('sits in the middle of the face under the middle of the paper, as the kernel finds it for the lines folded', async () => {
    await mount(figure());
    expect(kernel.middle).toHaveBeenCalledWith(at.left, null);
    expect(dot()).toEqual(css(ringInterior(TOP_FACE)!));
  });

  it('sits in the middle of the face the sheet’s picked spot holds, as the kernel finds it for the lines folded', async () => {
    kernel.middle.mockResolvedValue({
      starting_face_id: 2,
      point: { x: 3, y: 1.5 },
      found: 'spot',
      ring: RIGHT_FACE,
    });
    await mount(figure(), { oristudioCpHeldSpots: [keyedHeldSpot(at, at.left, { x: 3, y: 1.5 })] });
    expect(kernel.middle).toHaveBeenCalledWith(at.left, { x: 3, y: 1.5 });
    expect(dot()).toEqual(css(ringInterior(RIGHT_FACE)!));
  });

  it('sits in the face the fold holds, not on a crease drawn through the picked spot since', async () => {
    // (3, 3) is on the X's diagonal: the kernel holds the face beside it, along x = 4.
    kernel.middle.mockResolvedValue({
      starting_face_id: 2,
      point: ringInterior(RIGHT_FACE)!,
      found: 'spot',
      ring: RIGHT_FACE,
    });
    await mount(figure(), { oristudioCpHeldSpots: [keyedHeldSpot(at, at.left, { x: 3, y: 3 })] });
    expect(kernel.middle).toHaveBeenCalledWith(at.left, { x: 3, y: 3 });
    expect(dot()).not.toEqual(css({ x: 3, y: 3 }));
    expect(dot()).toEqual(css(ringInterior(RIGHT_FACE)!));
  });

  it('falls back to the point the kernel found the face by when its ring names too few corners', async () => {
    kernel.middle.mockResolvedValue({
      starting_face_id: 3,
      point: { x: 2, y: 3.2 },
      found: 'middle',
      ring: [],
    });
    await mount(figure());
    expect(dot()).toEqual(css({ x: 2, y: 3.2 }));
  });

  it('sits inside the face a figure saved before held faces was folded from', async () => {
    const { heldAt: _never, ...saved } = figure({ startingFaceId: 2 });
    await mount(saved);
    // Face 2 from 1: the scene's face 1, the X's triangle along x = 4.
    const inside = ringInterior([
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 2, y: 2 },
    ])!;
    expect(dot()).toEqual(css(inside));
    expect(ownFaceDotAt(scene(), saved)).toEqual(inside);
  });

  it('is drawn on no 3D figure', async () => {
    await mount(
      figure({ snapshot: null, folded3d: {} as OristudioCpFoldedFigureEntry['folded3d'] })
    );
    expect(marks()).toBeNull();
  });
});

describe('the Hold still pick’s marks', () => {
  it('ring the face under the pointer on the crease pattern and light it on the figure, while armed', async () => {
    const entry = figure();
    await mount(entry);
    expect(host!.querySelector('[data-held-face-ring]')).toBeNull();
    // Not armed: a face under the pointer is nothing to ring.
    await act(async () => setHeldFacePickHover({ figureId: entry.id, face: 1 }));
    expect(host!.querySelector('[data-held-face-ring]')).toBeNull();

    await act(async () => useWorkspaceStore.getState().armOristudioCpHeldFacePick(entry.id));
    await act(async () => setHeldFacePickHover({ figureId: entry.id, face: 1 }));
    const ring = host!.querySelector('[data-held-face-ring]');
    expect(ring?.getAttribute('data-held-face-ring')).toBe('1');
    // Inside the face: every corner of the ring within face 1's triangle, on screen.
    const corners = (ring?.getAttribute('points') ?? '')
      .split(' ')
      .map((pair) => pair.split(',').map(Number));
    expect(corners).toHaveLength(3);
    for (const [x, y] of corners) {
      expect(x).toBeGreaterThan(css({ x: 2, y: 2 }).x);
      expect(x).toBeLessThan(css({ x: 4, y: 0 }).x);
      expect(y).toBeGreaterThan(css({ x: 4, y: 0 }).y);
      expect(y).toBeLessThan(css({ x: 4, y: 4 }).y);
    }

    // Lit where it lies in the figure: its folded outline through the placement, onto the canvas.
    const lit = host!.querySelector('[data-held-face-lit]');
    expect(lit?.getAttribute('data-held-face-lit')).toBe('1');
    const pivot = foldedFigurePivot(entry);
    const expected = scene()
      .faces[1]!.outline.map((point) =>
        applyFoldedPlacementToPoint(cpModelToSvg(point), entry.placement, pivot)
      )
      .map(({ x, y }) => `${5 + x},${5 + y}`)
      .join(' ');
    expect(lit?.getAttribute('points')).toBe(expected);
  });

  it('light nothing on a figure whose layers are spread, whose picture is not its outlines', async () => {
    const entry = figure({
      snapshot: {
        ...SNAPSHOT,
        display_style: 'Paper5',
        outcome: 'Solved',
      } as OristudioCpFoldedFigureSnapshot,
      spread: { kind: 'record', spread: DEFAULT_DEPTH_SPREAD },
    });
    expect(foldedFigureWantsSpread(entry)).toBe(true);
    await mount(entry);
    await act(async () => useWorkspaceStore.getState().armOristudioCpHeldFacePick(entry.id));
    await act(async () => setHeldFacePickHover({ figureId: entry.id, face: 1 }));
    expect(host!.querySelector('[data-held-face-ring]')).not.toBeNull();
    expect(host!.querySelector('[data-held-face-lit]')).toBeNull();
  });
});
