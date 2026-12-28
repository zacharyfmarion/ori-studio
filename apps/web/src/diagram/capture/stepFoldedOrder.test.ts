import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SIMULATED_VIEW, type DiagramCpRender } from '../document/diagramDocument';
import {
  cpDocument,
  halfFoldKernelScene,
  halfFoldOnSheetKernelScene,
  LEFT_FOLD_LINE_IDS,
} from './capture.fixtures';
import type { CaptureSession } from './captureSession';
import {
  finishedFoldCase,
  foldedOrderOfScene,
  readFinishedFold,
  type FinishedFold,
} from './stepFoldedOrder';

describe('foldedOrderOfScene', () => {
  // A 100 by 100 sheet folded in half, its near half (face 0) front up over its far one.
  const halved = {
    width: 100,
    height: 100,
    faces: [
      {
        frontUp: true,
        ring: [
          [-50, -50],
          [50, -50],
          [50, 0],
          [-50, 0],
        ],
      },
      {
        frontUp: false,
        ring: [
          [-50, 50],
          [50, 50],
          [50, 0],
          [-50, 0],
        ],
      },
    ],
    pairs: Uint32Array.of(0, 1),
  };

  it('names each face by its outline on the paper, and what lies over what', () => {
    expect(foldedOrderOfScene(halfFoldOnSheetKernelScene())).toEqual(halved);
  });

  it('reads one order from either side of the fold', () => {
    expect(foldedOrderOfScene(halfFoldOnSheetKernelScene({ flipped: true }))).toEqual(halved);
  });

  it('is the other one where the kernel stacks them the other way', () => {
    const order = foldedOrderOfScene(halfFoldOnSheetKernelScene({ farOver: true }));
    expect(order).toEqual({ ...halved, pairs: Uint32Array.of(1, 0) });
  });

  it('has none for a fold that names nothing on its paper', () => {
    expect(foldedOrderOfScene(halfFoldKernelScene())).toBeNull();
  });
});

describe('finishedFoldCase', () => {
  const simulated: DiagramCpRender = {
    mode: 'simulated',
    foldPercent: 80,
    view: DEFAULT_SIMULATED_VIEW,
  };
  const flat: DiagramCpRender = {
    mode: 'folded-flat',
    side: 'back',
    rotationDeg: 45,
    foldCase: 3,
  };

  it('is the order the step’s flat pose was left in', () => {
    expect(finishedFoldCase({ render: simulated, remembered: { folded: flat } })).toBe(3);
    expect(finishedFoldCase({ render: flat })).toBe(3);
  });

  it('is the first for a step never shown folded, or shown folded in 3D', () => {
    expect(finishedFoldCase({ render: simulated })).toBe(1);
    const spatial = { mode: 'folded-3d' } as DiagramCpRender;
    expect(finishedFoldCase({ render: simulated, remembered: { folded: spatial } })).toBe(1);
  });
});

describe('readFinishedFold', () => {
  const fold: FinishedFold = {
    document: cpDocument(),
    lineIds: LEFT_FOLD_LINE_IDS,
    startingFace: 2,
    foldCase: 3,
    layerOrder: null,
  };
  /** A pose session whose fold has a layer order, unless told otherwise. */
  const sessionWith = (noLayerOrder = false) => ({
    flat: vi.fn(async () => ({ noLayerOrder }) as Awaited<ReturnType<CaptureSession['flat']>>),
    flatPaperScene: vi.fn(async () => halfFoldOnSheetKernelScene()),
    dispose: vi.fn(),
  });

  it('folds the creases from the front, held and ordered as asked, and lets go of the fold', async () => {
    const session = sessionWith();
    expect(await readFinishedFold(session, fold)).toEqual({
      kind: 'order',
      order: foldedOrderOfScene(halfFoldOnSheetKernelScene()),
    });
    expect(session.flat).toHaveBeenCalledWith(
      fold.document,
      LEFT_FOLD_LINE_IDS,
      2,
      'front',
      3,
      undefined,
      null
    );
    expect(session.dispose).toHaveBeenCalledOnce();
  });

  it('reads no paper of a fold with no layer order', async () => {
    const session = sessionWith(true);
    expect(await readFinishedFold(session, fold)).toEqual({ kind: 'no-order', why: 'none' });
    expect(session.flatPaperScene).not.toHaveBeenCalled();
    expect(session.dispose).toHaveBeenCalledOnce();
  });

  it('folds nothing for creases that fold in 3D, or for none', async () => {
    const session = sessionWith();
    const partial = cpDocument(undefined, (cp, id) =>
      id === 8 ? { ...cp, fold_magnitude: 90 } : cp
    );
    expect(await readFinishedFold(session, { ...fold, document: partial })).toEqual({
      kind: 'no-order',
      why: 'spatial',
    });
    expect(await readFinishedFold(session, { ...fold, lineIds: [] })).toEqual({
      kind: 'no-order',
      why: 'none',
    });
    expect(session.flat).not.toHaveBeenCalled();
  });

  it('lets go of a fold it could not read, and says why', async () => {
    const session = sessionWith();
    session.flatPaperScene.mockRejectedValue(new Error('stopped'));
    await expect(readFinishedFold(session, fold)).rejects.toThrow('stopped');
    expect(session.dispose).toHaveBeenCalledOnce();
  });
});
