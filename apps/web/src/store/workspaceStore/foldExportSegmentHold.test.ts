import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import type { FoldDocument } from '../../engine/types';
import { keyedHeldSpot, heldCanvas, LEFT, RIGHT } from '../../cp-workspace/held/heldSpots.fixtures';
import type { CpFoldRuntime } from '../../lib/cpFoldRuntime';
import { DEFAULT_CREASE_EXPORT_FOLDED_FIGURE } from '../../lib/creaseExport';
import { foldableLineIdsForSegment } from '../../lib/creaseExportFold';
import type { CpSegment } from '../../lib/creasePatternSegmentation';
import { squareRenderSnapshot } from '../../diagram/capture/capture.fixtures';
import { useWorkspaceStore } from './store';

const kernel = vi.hoisted(() => ({
  runtime: null as CpFoldRuntime | null,
  index: null as CpSheetIndex | null,
}));

vi.mock('./cpFoldRuntimeBindings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./cpFoldRuntimeBindings')>()),
  createCpFoldRuntime: () => kernel.runtime,
}));
vi.mock('../../cp-workspace/sheets/cpSheetIndex', () => ({
  peekCpSheetIndex: vi.fn(() => null),
  ensureCpSheetIndex: vi.fn(async () => kernel.index),
}));

/**
 * The export preview's fold — the Export dialog's, a sheet's export's and
 * the Share card's all fold through `foldExportSegment` — holds still the
 * face its sheet's folds hold in Edit
 * (`implementation-plans/hold-still-face.md`, build decision 10): the spot
 * picked on the sheet, read from the store as it folds, else the middle.
 */
describe('the Share card’s fold, and the face it holds still', () => {
  const at = heldCanvas(LEFT, RIGHT);
  /** Each sheet as the share draft's fold segments it: the document's own coordinates. */
  const segmentOf = (id: number, x: number): CpSegment => ({
    id,
    faceIndices: [],
    boundary: [
      [
        { x, y: 0 },
        { x: x + 4, y: 0 },
        { x: x + 4, y: 4 },
        { x, y: 4 },
      ],
    ],
    bounds: { minX: x, minY: 0, maxX: x + 4, maxY: 4 },
  });
  const initial = useWorkspaceStore.getInitialState();
  const heldFace = (id: number) => ({
    starting_face_id: id,
    point: { x: 0, y: 0 },
    found: 'spot' as const,
    ring: [],
  });

  beforeEach(() => {
    kernel.index = at.index;
    kernel.runtime = {
      fold: vi.fn(async () => ({
        handle: 7,
        discoveredCases: 1,
        displayStyle: 'Transparent3' as const,
      })),
      startingFaceAt: vi.fn(async () => heldFace(3)),
      foldToCase: vi.fn(),
      setModel: vi.fn(),
      foldAnother: vi.fn(),
      renderSnapshot: vi.fn(async () => squareRenderSnapshot()),
      paperScene: vi.fn(async () => null),
      free: vi.fn(async () => {}),
    };
    useWorkspaceStore.setState({
      oristudioCpDocument: {
        handle: 1,
        document: at.document,
        geometry: null,
      } as unknown as OristudioCpDocumentState,
      oristudioCpShareDraft: {
        segmentId: 0,
        payload: 'payload',
        fold: { vertices_coords: [] } as unknown as FoldDocument,
        segments: [segmentOf(0, LEFT.x), segmentOf(1, RIGHT.x)],
        grid: null,
        url: null,
      },
    });
  });

  afterEach(() => {
    useWorkspaceStore.setState(initial, true);
  });

  it('holds the spot picked on its sheet, in the crease pattern’s coordinates', async () => {
    useWorkspaceStore.setState({
      oristudioCpHeldSpots: [keyedHeldSpot(at, at.left, { x: 1, y: 3 })],
    });
    await useWorkspaceStore
      .getState()
      .foldOristudioCpShareFigure(DEFAULT_CREASE_EXPORT_FOLDED_FIGURE);
    const folded = foldableLineIdsForSegment(at.document, segmentOf(0, LEFT.x));
    expect(folded.every((id) => at.left.includes(id))).toBe(true);
    expect(kernel.runtime!.startingFaceAt).toHaveBeenCalledWith(folded, { x: 1, y: 3 });
    expect(kernel.runtime!.fold).toHaveBeenCalledWith(3, 'Order5', expect.anything(), folded);
  });

  it('holds the middle of its paper when its sheet has no spot, another one’s picked or none', async () => {
    useWorkspaceStore.setState({
      oristudioCpHeldSpots: [keyedHeldSpot(at, at.right, { x: 11, y: 1 })],
    });
    await useWorkspaceStore
      .getState()
      .foldOristudioCpShareFigure(DEFAULT_CREASE_EXPORT_FOLDED_FIGURE);
    expect(vi.mocked(kernel.runtime!.startingFaceAt).mock.calls[0]![1]).toBeNull();
    useWorkspaceStore.setState({ oristudioCpHeldSpots: [] });
    await useWorkspaceStore
      .getState()
      .foldOristudioCpShareFigure(DEFAULT_CREASE_EXPORT_FOLDED_FIGURE);
    expect(vi.mocked(kernel.runtime!.startingFaceAt).mock.calls[1]![1]).toBeNull();
    expect(vi.mocked(kernel.runtime!.fold).mock.calls.map(([face]) => face)).toEqual([3, 3]);
  });
});
