/**
 * Edit's side of a 3D Send to Edit: the creases the merge added, the order's
 * witnesses moved as the merge moved them, and one fold of those creases
 * with that order. The store and the fold verb are stood in for; the kernels
 * are `fold/io/foldSendToEdit3d.wasm.test.ts`'s.
 */
import type { TFunction } from 'i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  placement: vi.fn(),
  lineCount: 0,
  fold: vi.fn(),
}));

vi.mock('../../store/workspaceStore/oristudioCpRuntime', () => ({
  lastOristudioCpImportAddPlacement: mocks.placement,
}));
vi.mock('../../store/workspaceStore', () => ({
  useWorkspaceStore: {
    getState: () => ({
      oristudioCpDocument: {
        document: { crease_pattern: { line_segments: Array.from({ length: mocks.lineCount }) } },
      },
    }),
  },
}));
vi.mock('./foldedFigureVerbs', () => ({ foldCreasesWithGivenOrder: mocks.fold }));

import {
  openSentFoldedFigure,
  placedSentOrder,
  sentLineIds,
  type SentFoldedFigure,
} from './openSentFoldedFigure';

const t = ((_key: string, english: string) => english) as unknown as TFunction;

const SENT: SentFoldedFigure = {
  order: {
    faces: [
      [-100, 50],
      [100, -50],
    ],
    orders: [
      [0, 1, 1],
      [1, 0, -1],
    ],
  },
  bounds: [-200, -200, 200, 200],
};

beforeEach(() => {
  mocks.placement.mockReset();
  mocks.fold.mockReset().mockResolvedValue(true);
  mocks.lineCount = 0;
});

describe('placedSentOrder', () => {
  it('moves every witness as the merge moved the lines, and keeps the pairs', () => {
    const placed = placedSentOrder(SENT.order, SENT.bounds, {
      minX: 300,
      minY: -150,
      maxX: 700,
      maxY: 250,
    });
    expect(placed).toEqual({
      faces: [
        [400, 100],
        [600, 0],
      ],
      orders: SENT.order.orders,
    });
    expect(placed.orders).not.toBe(SENT.order.orders);
  });

  it('moves every cell’s outline with the witnesses, and keeps its faces', () => {
    const cells: [number[], [number, number][]][] = [
      [
        [0, 1],
        [
          [-150, 0],
          [-50, 0],
          [-100, 80],
        ],
      ],
    ];
    const placed = placedSentOrder({ ...SENT.order, cells }, SENT.bounds, {
      minX: 300,
      minY: -150,
      maxX: 700,
      maxY: 250,
    });
    expect(placed.cells).toEqual([
      [
        [0, 1],
        [
          [350, 50],
          [450, 50],
          [400, 130],
        ],
      ],
    ]);
    expect(placed.cells![0]![0]).not.toBe(cells[0]![0]);
    expect(cells[0]![1][0]).toEqual([-150, 0]);
  });
});

describe('sentLineIds', () => {
  it('names the lines after the ones the canvas held', () => {
    expect(sentLineIds(5, 9)).toEqual([6, 7, 8, 9]);
    expect(sentLineIds(0, 3)).toEqual([1, 2, 3]);
    expect(sentLineIds(4, 4)).toEqual([]);
  });
});

describe('openSentFoldedFigure', () => {
  it('folds the added creases with the order moved beside the canvas', async () => {
    mocks.placement.mockReturnValue({
      bounds: { minX: 300, minY: -200, maxX: 700, maxY: 200 },
      centered: false,
      addedFrom: 5,
    });
    mocks.lineCount = 9;
    await expect(openSentFoldedFigure(SENT, t)).resolves.toBe(true);
    expect(mocks.fold).toHaveBeenCalledExactlyOnceWith(
      [6, 7, 8, 9],
      {
        faces: [
          [400, 50],
          [600, -50],
        ],
        orders: SENT.order.orders,
      },
      t
    );
  });

  it('folds every line of a blank canvas, centred where the merge centred it', async () => {
    mocks.placement.mockReturnValue({
      bounds: { minX: -200, minY: -200, maxX: 200, maxY: 200 },
      centered: true,
      addedFrom: 0,
    });
    mocks.lineCount = 3;
    await expect(openSentFoldedFigure(SENT, t)).resolves.toBe(true);
    expect(mocks.fold).toHaveBeenCalledExactlyOnceWith([1, 2, 3], SENT.order, t);
  });

  it('folds nothing when the merge placed nothing, and says so when the fold made no figure', async () => {
    mocks.placement.mockReturnValue(null);
    mocks.lineCount = 3;
    await expect(openSentFoldedFigure(SENT, t)).resolves.toBe(false);
    mocks.placement.mockReturnValue({ bounds: null, centered: true, addedFrom: 0 });
    await expect(openSentFoldedFigure(SENT, t)).resolves.toBe(false);
    expect(mocks.fold).not.toHaveBeenCalled();
    mocks.placement.mockReturnValue({
      bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
      centered: false,
      addedFrom: 0,
    });
    mocks.fold.mockResolvedValueOnce(undefined);
    await expect(openSentFoldedFigure(SENT, t)).resolves.toBe(false);
  });
});
