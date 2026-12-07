import { describe, expect, it, vi } from 'vitest';

const source = vi.hoisted(() => ({
  segments: [],
  starting_face_id: 1,
  aux_segments: [],
  digest: '0123456789abcdef',
}));
const kernel = vi.hoisted(() => {
  const snapshot = {
    discovered_fold_cases: 2,
    current_fold_case: 1,
    find_another_overlap_valid: true,
    display_style: 'Paper5',
    outcome: 'Solved',
  };
  return {
    foldOristudioCpDocument: vi.fn(async () => ({ handle: 9, snapshot })),
    foldOristudioCpFigureToCase: vi.fn(async () => ({ snapshot })),
    foldOristudioCpFigureAnother: vi.fn(async () => ({ ...snapshot, outcome: 'NoSolutions' })),
    setOristudioCpFoldedFigureModel: vi.fn(async () => snapshot),
    getOristudioCpFoldedFigureRenderSnapshot: vi.fn(async () => null),
    getOristudioCpFoldedFigurePaperScene: vi.fn(async () => null),
    freeOristudioCpFoldedFigure: vi.fn(async () => {}),
    getOristudioCpFoldedFigureSource: vi.fn(async () => source),
    foldOristudioCpWithOrder: vi.fn(async () => ({
      status: 'folded',
      handle: 11,
      snapshot: { ...snapshot, discovered_fold_cases: 1, find_another_overlap_valid: false },
    })),
    getOristudioCpStartingFaceAt: vi.fn(async () => ({
      starting_face_id: 4,
      point: { x: 1, y: 2 },
      found: 'spot',
      ring: [],
    })),
    holdOristudioCpFoldSourceAt: vi.fn(async () => null),
    fold3dOristudioCpDocument: vi.fn(async () => ({
      status: 'refused',
      refusal: { code: 'self_intersection' },
    })),
    fold3dWithOrderOristudioCpDocument: vi.fn(async () => ({
      status: 'refused',
      refusal: { code: 'self_intersection' },
    })),
    fold3dOristudioCpFigureAnother: vi.fn(),
    getOristudioCpFolded3dAuxLines: vi.fn(),
  };
});
vi.mock('./oristudioCpRuntime', () => kernel);

import type { OristudioCpFold3dGivenOrder } from '../../engine/oristudioCpTypes';
import type { CpClient } from '../../engines/cpTaskSession';
import {
  createBoundCpCaptureRuntime,
  createCpCaptureRuntime,
  createCpFoldRuntime,
} from './cpFoldRuntimeBindings';

/** An order Fold sent with the creases (a 3D Send to Edit). */
const SENT_ORDER: OristudioCpFold3dGivenOrder = {
  faces: [
    [1, 2],
    [3, 4],
  ],
  orders: [[0, 1, 1]],
};

// `implementation-plans/hold-still-face.md`, build decision 10: every fold names the face it holds.
describe('the face a fold holds still, through the runtimes', () => {
  it('asks the loaded document which face, and holds a source by another, as Edit asks them', async () => {
    const runtime = createCpFoldRuntime(42);
    expect(await runtime.startingFaceAt([3, 4], { x: 1, y: 2 })).toMatchObject({
      starting_face_id: 4,
    });
    expect(kernel.getOristudioCpStartingFaceAt).toHaveBeenCalledWith([3, 4], { x: 1, y: 2 });
    await runtime.holdSourceAt?.(source, null);
    expect(kernel.holdOristudioCpFoldSourceAt).toHaveBeenCalledWith(source, null);
  });

  it('folds a capture’s 3D figure from the face it is given, never face 1 unasked', async () => {
    await createCpCaptureRuntime(42, null).fold3d([3, 4], undefined, 7);
    expect(kernel.fold3dOristudioCpDocument).toHaveBeenCalledWith([3, 4], 7, undefined, 42);
  });

  it('folds a capture’s 3D figure in the order Fold sent from the face it is given too', async () => {
    await createCpCaptureRuntime(42, null).fold3dWithOrder?.([3, 4], SENT_ORDER, undefined, 7);
    expect(kernel.fold3dWithOrderOristudioCpDocument).toHaveBeenCalledWith(
      [3, 4],
      7,
      SENT_ORDER,
      undefined,
      42
    );
  });

  it('asks a document of its own, by its handle, in a bound runtime', async () => {
    const refused = async () => ({ status: 'refused', refusal: { code: 'self_intersection' } });
    const client = {
      startingFaceAt: vi.fn(async () => null),
      foldSourceHeldAt: vi.fn(async () => null),
      fold3d: vi.fn(refused),
      fold3dWithOrder: vi.fn(refused),
    } as unknown as CpClient;
    const bound = createBoundCpCaptureRuntime(client, 5, 9);
    await bound.startingFaceAt([1, 2], null);
    await bound.holdSourceAt?.(source, { x: 3, y: 4 });
    await bound.fold3d([1, 2], undefined, 6);
    await bound.fold3dWithOrder?.([1, 2], SENT_ORDER, undefined, 6);
    expect(client.startingFaceAt).toHaveBeenCalledWith(5, [1, 2], null);
    expect(client.foldSourceHeldAt).toHaveBeenCalledWith(source, { x: 3, y: 4 });
    expect(client.fold3d).toHaveBeenCalledWith(5, [1, 2], 6, undefined, 9);
    expect(client.fold3dWithOrder).toHaveBeenCalledWith(5, [1, 2], 6, SENT_ORDER, undefined, 9);
  });
});

describe('createCpFoldRuntime', () => {
  it('binds every fold call to its run, so a Stop aimed at the run reaches each', async () => {
    const runtime = createCpFoldRuntime(42);
    await runtime.fold(1, 'Order5', undefined, [3, 4]);
    await runtime.foldToCase(9, 2);
    await runtime.foldAnother(9);
    expect(kernel.foldOristudioCpDocument).toHaveBeenCalledWith(1, 'Order5', undefined, [3, 4], 42);
    expect(kernel.foldOristudioCpFigureToCase).toHaveBeenCalledWith(9, 2, 'Order5', 42);
    expect(kernel.foldOristudioCpFigureAnother).toHaveBeenCalledWith(9, 42);
  });

  it('reports what each fold left the figure in: outcome, the case shown, and whether another can be found', async () => {
    const runtime = createCpFoldRuntime(0);
    expect(await runtime.fold(1, 'Order5', undefined, [3])).toEqual({
      handle: 9,
      discoveredCases: 2,
      displayStyle: 'Paper5',
      outcome: 'Solved',
      currentCase: 1,
      hasNext: true,
    });
    expect((await runtime.foldAnother(9)).outcome).toBe('NoSolutions');
    expect(await runtime.setModel(9, {} as never)).toMatchObject({ displayStyle: 'Paper5' });
  });

  it('reads the case shown as the discovered count for a figure that predates backwards navigation', async () => {
    kernel.foldOristudioCpFigureAnother.mockResolvedValueOnce({
      discovered_fold_cases: 3,
      display_style: 'Paper5',
      find_another_overlap_valid: false,
    } as never);
    expect(await createCpFoldRuntime(0).foldAnother(9)).toMatchObject({
      currentCase: 3,
      hasNext: false,
    });
  });

  it('folds a given layer order into a new handle on the same run, and reads the source it folds', async () => {
    const runtime = createCpFoldRuntime(42);
    const relations = Uint32Array.of(3, 1, 0, 2);

    expect(await runtime.source?.(9)).toBe(source);
    expect(kernel.getOristudioCpFoldedFigureSource).toHaveBeenCalledWith(9);
    expect(await runtime.foldWithOrder?.(source, relations, undefined)).toEqual({
      status: 'folded',
      handle: 11,
      discoveredCases: 1,
      displayStyle: 'Paper5',
      outcome: 'Solved',
      currentCase: 1,
      hasNext: false,
    });
    expect(kernel.foldOristudioCpWithOrder).toHaveBeenCalledWith(source, relations, undefined, 42);
  });

  it('passes a refusal through, with no handle', async () => {
    const refusal = { code: 'against_letters', upper_face: 2, lower_face: 5 };
    kernel.foldOristudioCpWithOrder.mockResolvedValueOnce({ status: 'refused', refusal } as never);
    expect(
      await createCpFoldRuntime(0).foldWithOrder?.(source, Uint32Array.of(2, 5), undefined)
    ).toEqual({
      status: 'refused',
      refusal,
    });
  });
});
