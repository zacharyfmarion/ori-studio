import { describe, expect, it } from 'vitest';
import { createFoldEngineIoCalls, type FoldWasmIoEngine } from './foldEngineIoCalls';
import type { FoldImportHeldMove } from './foldEngineIoWire';

/**
 * The boundary's checks on a held pick (`importPickLayerOrder`'s `held`,
 * `implementation-plans/hold-still-face.md`, P10) and on the side an import
 * is turned over to (`implementation-plans/fold-import-dialog-side.md`): what
 * reaches the engine, and what is turned back as the caller's mistake before
 * it does.
 */
function engineHearing() {
  const heard: unknown[][] = [];
  const engine = {
    import_turn: (...args: unknown[]) => {
      heard.push(args);
      return { side: 'front', turn_deg: args[1] };
    },
    import_pick_layer_order: (...args: unknown[]) => {
      heard.push(args);
      return {
        status: 'refused',
        refusal: { code: 'import_no_order' },
        fixes: [],
        faces: [],
        vertices: [],
      };
    },
  } as unknown as FoldWasmIoEngine;
  return { calls: createFoldEngineIoCalls(engine), heard };
}

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

const RELATIONS = Uint32Array.from([1, 0]);
const MOVED: FoldImportHeldMove = { spot: [12.5, -40], turnDeg: 270, startingFaceId: 4 };

describe('a held pick at the Fold engine’s boundary', () => {
  it('hands the engine the moved pin as it takes it, and none without one', () => {
    const { calls, heard } = engineHearing();
    calls.importPickLayerOrder(3, 'feed', RELATIONS, MOVED);
    calls.importPickLayerOrder(3, 'feed', RELATIONS);
    expect(heard).toEqual([
      [3, 'feed', RELATIONS, { spot: [12.5, -40], turnDeg: 270, startingFaceId: 4 }],
      [3, 'feed', RELATIONS, undefined],
    ]);
  });

  it('hands the engine the side a moved pin shows the new fold from', () => {
    const { calls, heard } = engineHearing();
    calls.importPickLayerOrder(3, 'feed', RELATIONS, { ...MOVED, side: 'back' });
    expect(heard).toEqual([
      [3, 'feed', RELATIONS, { spot: [12.5, -40], turnDeg: 270, startingFaceId: 4, side: 'back' }],
    ]);
  });

  it.each([
    ['a spot of one number', { ...MOVED, spot: [1] as unknown as FoldImportHeldMove['spot'] }],
    ['a spot that is no number', { ...MOVED, spot: [Number.NaN, 0] as const }],
    ['a turn that is no number', { ...MOVED, turnDeg: Number.POSITIVE_INFINITY }],
    ['a face numbered from 0', { ...MOVED, startingFaceId: 0 }],
    ['part of a face', { ...MOVED, startingFaceId: 1.5 }],
    ['a side that is neither', { ...MOVED, side: 'top' as unknown as FoldImportHeldMove['side'] }],
  ])('turns back %s before the engine hears it', (_what, held) => {
    const { calls, heard } = engineHearing();
    expect(thrown(() => calls.importPickLayerOrder(3, 'feed', RELATIONS, held))).toMatchObject({
      code: 'invalid_input',
    });
    expect(heard).toEqual([]);
  });
});

describe('an import turned at the Fold engine’s boundary', () => {
  it('hands the engine the turn and the side, and no side without one', () => {
    const { calls, heard } = engineHearing();
    calls.importTurn(3, 90, 'back');
    calls.importTurn(3, 90);
    expect(heard).toEqual([
      [3, 90, 'back'],
      [3, 90, undefined],
    ]);
  });

  it('turns back a side that is neither before the engine hears it', () => {
    const { calls, heard } = engineHearing();
    expect(
      thrown(() => calls.importTurn(3, 90, 'top' as unknown as FoldImportHeldMove['side']))
    ).toMatchObject({ code: 'invalid_input' });
    expect(heard).toEqual([]);
  });
});
