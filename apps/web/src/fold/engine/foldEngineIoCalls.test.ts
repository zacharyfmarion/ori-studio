import { describe, expect, it } from 'vitest';
import type { FoldCollapseNamed } from '../document/foldSequenceDocument';
import { createFoldEngineIoCalls, type FoldWasmIoEngine } from './foldEngineIoCalls';
import type { FoldImportHeldMove } from './foldEngineIoWire';

/**
 * The boundary's checks on a held pick (`importPickLayerOrder`'s `held`,
 * `implementation-plans/hold-still-face.md`, P10), on the side an import
 * is turned over to (`implementation-plans/fold-import-dialog-side.md`) and
 * on what a Collapse asks: what reaches the engine, and what is turned back
 * as the caller's mistake before it does.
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
    collapse_open: (...args: unknown[]) => {
      heard.push(args);
      return { status: 'refused', refusal: { code: 'collapse_empty' } };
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

/** `implementation-plans/fold-collapse-new-creases.md`: what a Collapse asks reaches the engine whole. */
describe('a Collapse opened at the Fold engine’s boundary', () => {
  const NAMED: FoldCollapseNamed = {
    creases: [{ a: [0, 0], b: [1, 1], to: 'valley' }],
    newCreases: [{ a: [0, 0.5], b: [1, 0.5], to: 'mountain' }],
    newMarks: [{ a: [0.5, 0], b: [0.5, 1], letter: 'valley' }],
  };

  it('hands the engine every list, each entry field by field, and the limits', () => {
    const { calls, heard } = engineHearing();
    calls.collapseOpen(3, NAMED, { perComponent: 64 });
    calls.collapseOpen(3, { creases: [], newCreases: [], newMarks: NAMED.newMarks });
    expect(heard).toEqual([
      [
        3,
        {
          creases: [{ a: [0, 0], b: [1, 1], to: 'valley' }],
          newCreases: [{ a: [0, 0.5], b: [1, 0.5], to: 'mountain' }],
          newMarks: [{ a: [0.5, 0], b: [0.5, 1], letter: 'valley' }],
        },
        { perComponent: 64 },
        undefined,
        undefined,
      ],
      [
        3,
        {
          creases: [],
          newCreases: [],
          newMarks: [{ a: [0.5, 0], b: [0.5, 1], letter: 'valley' }],
        },
        undefined,
        undefined,
        undefined,
      ],
    ]);
  });

  /** `implementation-plans/fold-collapse-hold-still.md`: the point whose paper holds still, or none. */
  it('hands the engine the point held, and none for the most paper', () => {
    const { calls, heard } = engineHearing();
    calls.collapseOpen(3, NAMED, undefined, [0.25, 0.75]);
    calls.collapseOpen(3, NAMED, undefined, null);
    calls.collapseOpen(3, NAMED);
    expect(heard.map((args) => args[3])).toEqual([[0.25, 0.75], undefined, undefined]);
  });

  it('hands the engine whether to keep the state’s layer order', () => {
    const { calls, heard } = engineHearing();
    calls.collapseOpen(3, NAMED, undefined, null, true);
    calls.collapseOpen(3, NAMED);
    expect(heard.map((args) => args[4])).toEqual([true, undefined]);
  });

  it.each([
    ['a point of one number', [1]],
    ['a point that is no number', [Number.NaN, 0]],
    ['a point that is no list', { x: 0, y: 0 }],
  ])('turns back %s held before the engine hears it', (_what, held) => {
    const { calls, heard } = engineHearing();
    expect(
      thrown(() => calls.collapseOpen(3, NAMED, undefined, held as unknown as [number, number]))
    ).toMatchObject({ code: 'invalid_input' });
    expect(heard).toEqual([]);
  });

  it('leaves behind what an entry carries beyond its fields, which the engine would refuse', () => {
    const { calls, heard } = engineHearing();
    const carried = {
      creases: [],
      newCreases: [{ a: [0, 0.5, 9], b: [1, 0.5], to: 'valley', id: 4 }],
      newMarks: [{ a: [0.5, 0], b: [0.5, 1], letter: 'mountain', layers: 'all' }],
      tool: 'collapse',
    } as unknown as FoldCollapseNamed;
    calls.collapseOpen(3, carried);
    expect(heard[0]![1]).toEqual({
      creases: [],
      newCreases: [{ a: [0, 0.5], b: [1, 0.5], to: 'valley' }],
      newMarks: [{ a: [0.5, 0], b: [0.5, 1], letter: 'mountain' }],
    });
  });

  /** `implementation-plans/fold-collapse-fold-angles.md`: a fold's angle short of flat reaches the engine. */
  it('hands the engine a fold’s angle when it has one, and none when it folds flat', () => {
    const { calls, heard } = engineHearing();
    calls.collapseOpen(3, {
      creases: [
        { a: [0.5, 0], b: [0.5, 1], to: 'valley', angle: 90 },
        { a: [0, 0], b: [1, 1], to: 'open' },
      ],
      newCreases: [
        { a: [0, 0.5], b: [0.5, 0.5], to: 'mountain', angle: 45.5 },
        { a: [0.5, 0.5], b: [1, 0.5], to: 'mountain' },
      ],
      newMarks: [],
    });
    expect(heard[0]![1]).toEqual({
      creases: [
        { a: [0.5, 0], b: [0.5, 1], to: 'valley', angle: 90 },
        { a: [0, 0], b: [1, 1], to: 'open' },
      ],
      newCreases: [
        { a: [0, 0.5], b: [0.5, 0.5], to: 'mountain', angle: 45.5 },
        { a: [0.5, 0.5], b: [1, 0.5], to: 'mountain' },
      ],
      newMarks: [],
    });
    // No key at all on a flat fold, not even `angle: undefined`.
    const sent = heard[0]![1] as { creases: object[]; newCreases: object[] };
    expect('angle' in sent.creases[1]!).toBe(false);
    expect('angle' in sent.newCreases[1]!).toBe(false);
  });

  it.each([
    ['no request', undefined],
    ['a request with no new folds', { creases: [], newMarks: [] }],
    ['a request whose new marks are no list', { creases: [], newCreases: [], newMarks: {} }],
  ])('turns back %s before the engine hears it', (_what, named) => {
    const { calls, heard } = engineHearing();
    expect(
      thrown(() => calls.collapseOpen(3, named as unknown as FoldCollapseNamed))
    ).toMatchObject({ code: 'invalid_input' });
    expect(heard).toEqual([]);
  });
});
