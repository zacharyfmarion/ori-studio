import { describe, expect, it, vi } from 'vitest';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFoldSource,
  OristudioCpFoldedFigureModel,
  OristudioCpFoldedPaperScene,
  OristudioCpFoldedRenderSnapshot,
} from '../engine/oristudioCpTypes';
import type { FoldDocument } from '../engine/types';
import { FACE_ONE, holdAt, MIDDLE_OF_THE_PAPER } from './cpFoldRuntime';
import { segmentFoldDocument } from './creasePatternSegmentation';
import {
  applyCpModelToFold,
  cpModelToFoldTransform,
  foldableLineIdsForSegment,
  foldSegmentForExport,
  foldSegmentInOrderForExport,
  type CpFoldRuntime,
  type CreaseExportFoldRuntime,
} from './creaseExportFold';
import type { LayerOrderRecord } from './layerOrder/layerOrderRecord';

/** Two disjoint squares, matching the document below line for line. */
function twoPatternFold(): FoldDocument {
  return {
    vertices_coords: [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [30, 0],
      [40, 0],
      [40, 10],
      [30, 10],
    ],
    edges_vertices: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 2],
      [4, 5],
      [5, 6],
      [6, 7],
      [7, 4],
      [4, 6],
    ],
    edges_assignment: ['B', 'B', 'B', 'B', 'M', 'B', 'B', 'B', 'B', 'V'],
    faces_vertices: [
      [0, 1, 2],
      [0, 2, 3],
      [4, 5, 6],
      [4, 6, 7],
    ],
  };
}

function line(ax: number, ay: number, bx: number, by: number, color: 'Black0' | 'Red1' | 'Cyan4') {
  return { a: { x: ax, y: ay }, b: { x: bx, y: by }, color };
}

function document(): OristudioCpDocumentSnapshot {
  return {
    crease_pattern: {
      line_segments: [
        // Pattern 1 (ids 1-5).
        line(0, 0, 10, 0, 'Black0'),
        line(10, 0, 10, 10, 'Black0'),
        line(10, 10, 0, 10, 'Black0'),
        line(0, 10, 0, 0, 'Black0'),
        line(0, 0, 10, 10, 'Red1'),
        // Pattern 2 (ids 6-10).
        line(30, 0, 40, 0, 'Black0'),
        line(40, 0, 40, 10, 'Black0'),
        line(40, 10, 30, 10, 'Black0'),
        line(30, 10, 30, 0, 'Black0'),
        line(30, 0, 40, 10, 'Red1'),
        // An auxiliary line inside pattern 1: drawn, but not foldable.
        line(2, 2, 8, 8, 'Cyan4'),
      ],
    },
    metadata: {},
  } as unknown as OristudioCpDocumentSnapshot;
}

function snapshot(): OristudioCpFoldedRenderSnapshot {
  return {
    schema_version: 1,
    fixture: null,
    pass: null,
    primitives: [
      {
        sequence: 0,
        kind: 'fill_polygon',
        style: {
          paint: { kind: 'color', color: { red: 255, green: 255, blue: 255, alpha: 255 } },
          stroke: { kind: 'none' },
          antialias: 'default',
        },
        geometry: {
          kind: 'polygon',
          points: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
          ],
        },
      },
    ],
  };
}

/** The kernel's paper scene for the same fold: one face, the sheet as it is. */
function paperScene(): OristudioCpFoldedPaperScene {
  const outline = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
  ];
  return {
    schema_version: 2,
    sheet_points: [],
    flipped: false,
    sheet: 1,
    faces: [
      {
        outline,
        points: [0, 1, 2],
        front_up: true,
        edges: outline.map((from, index) => ({
          from,
          to: outline[(index + 1) % outline.length]!,
          kind: 'border' as const,
        })),
      },
    ],
    subfaces: [{ polygon: outline, faces_top_to_bottom: [0] }],
    aux_lines: [],
  };
}

function runtime(overrides: Partial<CreaseExportFoldRuntime> = {}): CreaseExportFoldRuntime {
  return {
    fold: vi.fn(async () => ({ handle: 7, discoveredCases: 1, displayStyle: 'Paper5' as const })),
    // Traces no faces: a fold of the middle holds face 1.
    startingFaceAt: vi.fn(async () => null),
    foldToCase: vi.fn(async () => ({
      discoveredCases: 3,
      // Advancing a case can leave the estimate at a lower style.
      displayStyle: 'Transparent3' as const,
    })),
    renderSnapshot: vi.fn(async () => snapshot()),
    paperScene: vi.fn(async () => paperScene()),
    free: vi.fn(async () => {}),
    ...overrides,
  };
}

describe('foldableLineIdsForSegment', () => {
  it('picks the foldable lines of one pattern', () => {
    const segments = segmentFoldDocument(twoPatternFold());
    expect(segments).toHaveLength(2);

    const first = foldableLineIdsForSegment(document(), segments[0]!);
    const second = foldableLineIdsForSegment(document(), segments[1]!);

    // The auxiliary line (id 11) sits inside pattern 1 but is not foldable.
    expect(first).toEqual([1, 2, 3, 4, 5]);
    expect(second).toEqual([6, 7, 8, 9, 10]);
  });

  it('takes every foldable line when no segment is given', () => {
    expect(foldableLineIdsForSegment(document(), null)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});

/**
 * The same two squares after the import pipeline's rescale into the unit
 * square — what a freshly opened file hands the export dialog.
 */
function importedTwoPatternFold(): FoldDocument {
  const fold = twoPatternFold();
  // normalizePoints: uniform scale by the larger span, then centre.
  const scale = 1 / 40;
  const offsetY = (1 - 10 / 40) / 2;
  return {
    ...fold,
    vertices_coords: fold.vertices_coords.map(([x, y]) => [x! * scale, y! * scale + offsetY]),
  };
}

describe('cpModelToFoldTransform', () => {
  it('is the identity when the fold already carries kernel coordinates', () => {
    const transform = cpModelToFoldTransform(twoPatternFold(), document());

    expect(transform.scale).toBeCloseTo(1, 10);
    expect(transform.offsetX).toBeCloseTo(0, 10);
    expect(transform.offsetY).toBeCloseTo(0, 10);
  });

  it('recovers the import pipeline rescale', () => {
    const transform = cpModelToFoldTransform(importedTwoPatternFold(), document());

    expect(transform.scale).toBeCloseTo(1 / 40, 10);
    expect(applyCpModelToFold({ x: 0, y: 0 }, transform)).toEqual({
      x: expect.closeTo(0, 10),
      y: expect.closeTo((1 - 10 / 40) / 2, 10),
    });
  });
});

describe('foldableLineIdsForSegment across coordinate spaces', () => {
  it('attributes creases to a pattern of an imported fold', () => {
    const fold = importedTwoPatternFold();
    const segments = segmentFoldDocument(fold);
    const transform = cpModelToFoldTransform(fold, document());

    // Without the transform the document's creases are nowhere near the
    // segment, which is what refused the fold on a freshly opened file.
    expect(foldableLineIdsForSegment(document(), segments[1]!)).toEqual([]);
    expect(foldableLineIdsForSegment(document(), segments[1]!, transform)).toEqual([
      6, 7, 8, 9, 10,
    ]);
  });
});

describe('foldSegmentForExport', () => {
  it('folds the segment and frees the handle', async () => {
    const segments = segmentFoldDocument(twoPatternFold());
    const api = runtime();

    await expect(
      foldSegmentForExport(api, document(), segments[1]!, MIDDLE_OF_THE_PAPER)
    ).resolves.toMatchObject({
      snapshot: { primitives: expect.any(Array) },
      scene: { faces: expect.any(Array), subfaces: expect.any(Array) },
      discoveredCases: 1,
    });

    expect(api.fold).toHaveBeenCalledWith(1, 'Order5', undefined, [6, 7, 8, 9, 10]);
    expect(api.paperScene).toHaveBeenCalledWith(7);
    expect(api.free).toHaveBeenCalledWith(7);
  });

  it('carries a null scene when the kernel has no paper picture for the fold', async () => {
    const api = runtime({ paperScene: vi.fn(async () => null) });

    await expect(
      foldSegmentForExport(api, document(), null, MIDDLE_OF_THE_PAPER)
    ).resolves.toMatchObject({
      snapshot: { primitives: expect.any(Array) },
      scene: null,
    });
    expect(api.free).toHaveBeenCalledWith(7);
  });

  it('frees the handle when reading the scene fails', async () => {
    const api = runtime({
      paperScene: vi.fn(async () => {
        throw new Error('no such handle');
      }),
    });

    await expect(foldSegmentForExport(api, document(), null, MIDDLE_OF_THE_PAPER)).rejects.toThrow(
      'no such handle'
    );
    expect(api.free).toHaveBeenCalledWith(7);
  });

  it('frees the handle when rendering fails', async () => {
    const api = runtime({
      renderSnapshot: vi.fn(async () => {
        throw new Error('kernel exploded');
      }),
    });

    await expect(foldSegmentForExport(api, document(), null, MIDDLE_OF_THE_PAPER)).rejects.toThrow(
      'kernel exploded'
    );
    expect(api.free).toHaveBeenCalledWith(7);
  });

  it('frees the handle when the figure draws nothing', async () => {
    const api = runtime({ renderSnapshot: vi.fn(async () => null) });

    await expect(foldSegmentForExport(api, document(), null, MIDDLE_OF_THE_PAPER)).rejects.toThrow(
      /nothing to draw/
    );
    expect(api.free).toHaveBeenCalledWith(7);
  });

  it('advances to a later fold case before rendering', async () => {
    const api = runtime();

    await expect(
      foldSegmentForExport(api, document(), null, MIDDLE_OF_THE_PAPER, undefined, 3)
    ).resolves.toMatchObject({ discoveredCases: 3 });

    expect(api.foldToCase).toHaveBeenCalledWith(7, 3);
    expect(api.renderSnapshot).toHaveBeenCalledWith(7, 'Transparent3');
    expect(api.free).toHaveBeenCalledWith(7);
  });

  it('renders at the style the estimate reached, not always Paper5', async () => {
    const api = runtime({
      fold: vi.fn(async () => ({
        handle: 7,
        discoveredCases: 1,
        displayStyle: 'Transparent3' as const,
      })),
    });

    await foldSegmentForExport(api, document(), null, MIDDLE_OF_THE_PAPER);

    expect(api.renderSnapshot).toHaveBeenCalledWith(7, 'Transparent3');
  });

  it('reads no scene for a fold that did not reach Paper5', async () => {
    // `Transparent3` after an `Order5` request is the kernel's own downgrade:
    // no layer ordering, or a contradiction. The scene is the `Paper5`
    // picture, so asking for it would at best repeat the failed search and at
    // worst re-raise the contradiction the fold concluded gracefully with.
    const api = runtime({
      fold: vi.fn(async () => ({
        handle: 7,
        discoveredCases: 1,
        displayStyle: 'Transparent3' as const,
      })),
    });

    await expect(
      foldSegmentForExport(api, document(), null, MIDDLE_OF_THE_PAPER)
    ).resolves.toMatchObject({
      snapshot: { primitives: expect.any(Array) },
      scene: null,
    });
    expect(api.paperScene).not.toHaveBeenCalled();
    expect(api.free).toHaveBeenCalledWith(7);
  });

  it('refuses to fold a pattern with no foldable creases', async () => {
    const api = runtime();
    const auxOnly = {
      crease_pattern: { line_segments: [line(0, 0, 1, 1, 'Cyan4')] },
      metadata: {},
    } as unknown as OristudioCpDocumentSnapshot;

    await expect(foldSegmentForExport(api, auxOnly, null, MIDDLE_OF_THE_PAPER)).rejects.toThrow(
      /no foldable creases/
    );
    expect(api.fold).not.toHaveBeenCalled();
  });
});

const MODEL = {
  state: 'Front0',
  front_color: { red: 255, green: 255, blue: 50 },
  back_color: { red: 233, green: 233, blue: 233 },
} as unknown as OristudioCpFoldedFigureModel;

function kernelSource(): OristudioCpFoldSource {
  return {
    segments: [
      {
        ...line(0, 0, 10, 10, 'Red1'),
        active: 'ACTIVE_0',
        selected: 0,
        customized: 0,
        customized_color: { red: 0, green: 0, blue: 0 },
      },
    ],
    starting_face_id: 1,
    aux_segments: [],
    digest: 'fnv:abc',
  };
}

describe('the export fold’s Layer order source', () => {
  it('reads what the fold was made from before freeing it, with the model it folded with', async () => {
    const calls: string[] = [];
    const api = runtime({
      free: vi.fn(async () => {
        calls.push('free');
      }),
    });
    const withSource = {
      ...api,
      source: vi.fn(async () => {
        calls.push('source');
        return kernelSource();
      }),
    };

    const result = await foldSegmentForExport(
      withSource,
      document(),
      null,
      MIDDLE_OF_THE_PAPER,
      MODEL
    );

    expect(calls).toEqual(['source', 'free']);
    expect(withSource.source).toHaveBeenCalledWith(7);
    expect(result.source).toEqual({
      segments: kernelSource().segments,
      startingFaceId: 1,
      auxSegments: [],
      model: MODEL,
      digest: 'fnv:abc',
    });
  });

  it('says where the fold stands among its layer orders, and whether it has one', async () => {
    const api = {
      ...runtime({
        fold: vi.fn(async () => ({
          handle: 7,
          discoveredCases: 2,
          displayStyle: 'Paper5' as const,
          outcome: 'Solved' as const,
          currentCase: 1,
          hasNext: true,
        })),
      }),
      source: vi.fn(async () => kernelSource()),
    };
    await expect(
      foldSegmentForExport(api, document(), null, MIDDLE_OF_THE_PAPER, MODEL)
    ).resolves.toMatchObject({
      discoveredCases: 2,
      currentCase: 1,
      hasNext: true,
      ordered: true,
    });
    const seeThrough = runtime({
      fold: vi.fn(async () => ({
        handle: 7,
        discoveredCases: 0,
        displayStyle: 'Transparent3' as const,
      })),
    });
    await expect(
      foldSegmentForExport(seeThrough, document(), null, MIDDLE_OF_THE_PAPER, MODEL)
    ).resolves.toMatchObject({
      ordered: false,
      source: null,
    });
  });

  it('folds through the same kernel calls as before: Order5 from the face held, then the case', async () => {
    const api = runtime();
    await foldSegmentForExport(api, document(), null, MIDDLE_OF_THE_PAPER, MODEL, 3);
    expect(api.fold).toHaveBeenCalledWith(1, 'Order5', MODEL, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(api.foldToCase).toHaveBeenCalledWith(7, 3);
  });
});

describe('the face an export fold holds still', () => {
  /** The kernel's answer for a held face: face `id`, under the spot asked about. */
  const heldFace = (id: number) => ({
    starting_face_id: id,
    point: { x: 0, y: 0 },
    found: 'spot' as const,
    ring: [],
  });

  it('asks the kernel for the face under the spot, on the very lines it folds, and folds from it', async () => {
    const api = runtime({ startingFaceAt: vi.fn(async () => heldFace(4)) });
    const segments = segmentFoldDocument(twoPatternFold());

    await foldSegmentForExport(api, document(), segments[1]!, holdAt({ x: 35, y: 5 }), MODEL);

    expect(api.startingFaceAt).toHaveBeenCalledWith([6, 7, 8, 9, 10], { x: 35, y: 5 });
    expect(api.fold).toHaveBeenCalledWith(4, 'Order5', MODEL, [6, 7, 8, 9, 10]);
  });

  it('asks it for the middle of the paper folded when no spot is picked', async () => {
    const api = runtime({ startingFaceAt: vi.fn(async () => heldFace(2)) });

    await foldSegmentForExport(api, document(), null, MIDDLE_OF_THE_PAPER, MODEL);

    expect(api.startingFaceAt).toHaveBeenCalledWith([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], null);
    expect(api.fold).toHaveBeenCalledWith(2, 'Order5', MODEL, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('asks nothing for a face named by its number', async () => {
    const api = runtime();

    await foldSegmentForExport(api, document(), null, FACE_ONE, MODEL);

    expect(api.startingFaceAt).not.toHaveBeenCalled();
    expect(api.fold).toHaveBeenCalledWith(1, 'Order5', MODEL, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('keeps the spot in the crease pattern’s coordinates when the export’s fold is in others', async () => {
    const api = runtime({ startingFaceAt: vi.fn(async () => heldFace(3)) });
    const fold = importedTwoPatternFold();
    const transform = cpModelToFoldTransform(fold, document());

    await foldSegmentForExport(
      api,
      document(),
      segmentFoldDocument(fold)[1]!,
      holdAt({ x: 35, y: 5 }),
      MODEL,
      1,
      transform
    );

    // The segment is found through the transform; the spot never goes through it.
    expect(api.startingFaceAt).toHaveBeenCalledWith([6, 7, 8, 9, 10], { x: 35, y: 5 });
  });
});

describe('foldSegmentInOrderForExport', () => {
  const record: LayerOrderRecord = { faces: [], constraints: [], order: [] };
  const relations = new Uint32Array([1, 0]);
  const source = {
    segments: kernelSource().segments,
    startingFaceId: 1,
    auxSegments: [],
    model: MODEL,
    digest: 'fnv:abc',
  };

  function orderedRuntime(foldWithOrder: CpFoldRuntime['foldWithOrder']): CpFoldRuntime {
    return {
      ...runtime(),
      setModel: vi.fn(),
      foldAnother: vi.fn(),
      foldWithOrder,
    } as CpFoldRuntime;
  }

  it('folds the relations on the source with the current model, reads the picture and frees it', async () => {
    const back = { ...MODEL, state: 'Back1' } as OristudioCpFoldedFigureModel;
    const foldWithOrder = vi.fn(async () => ({
      status: 'folded' as const,
      handle: 9,
      discoveredCases: 1,
      displayStyle: 'Paper5' as const,
    }));
    const api = orderedRuntime(foldWithOrder);

    const folded = await foldSegmentInOrderForExport(api, { record, relations, source }, back);

    expect(foldWithOrder).toHaveBeenCalledWith(
      { segments: source.segments, starting_face_id: 1, aux_segments: [], digest: 'fnv:abc' },
      relations,
      back
    );
    expect(api.renderSnapshot).toHaveBeenCalledWith(9, 'Paper5');
    expect(api.paperScene).toHaveBeenCalledWith(9);
    expect(api.free).toHaveBeenCalledWith(9);
    expect(folded).toMatchObject({
      status: 'folded',
      result: { chosenOrder: true, source, scene: { faces: [expect.anything()] } },
    });
  });

  it('refuses with no figure when the kernel will not draw the order', async () => {
    const api = orderedRuntime(
      vi.fn(async () => ({
        status: 'refused' as const,
        refusal: { code: 'digest_mismatch' } as never,
      }))
    );

    await expect(
      foldSegmentInOrderForExport(api, { record, relations, source }, MODEL)
    ).resolves.toEqual({
      status: 'refused',
    });
    expect(api.renderSnapshot).not.toHaveBeenCalled();
    expect(api.free).not.toHaveBeenCalled();
  });
});
