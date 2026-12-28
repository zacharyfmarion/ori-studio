import { existsSync, readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Point } from '../lib/geometry';
import type {
  OristudioCpDocumentSummary,
  OristudioCpFoldedFigureResult,
  OristudioCpFoldedPaperScene,
  OristudioCpFoldSource,
  OristudioCpFoldWithOrderResult,
  OristudioCpHeldFace,
  OristudioCpHeldSource,
} from './oristudioCpTypes';

/**
 * The held face (`implementation-plans/hold-still-face.md`, build decisions
 * 1 and 2) through the built CP bridge, in Node: `starting_face_at` and
 * `fold_source_held_at` give the native kernel's answers
 * (`crates/oristudio-cp/tests/held_face.rs`) on the same two fixtures, in the
 * shape `OristudioCpHeldFace` and `OristudioCpHeldSource` describe.
 *
 * The strip (`oristudio-cp/pleated-strip.cp`, synthetic) holds face 9 under
 * its middle; the kabuto's middle is a vertex, where the tie-break picks face
 * 1. Re-held from face 1, the kabuto's faces 2, 3, 5, 8 and 18 lie across the
 * paper and 13 does not (measured on the folds).
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */
const WASM = resolve(process.cwd(), 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');
const wasmAvailable = existsSync(WASM);
type CpWasm = typeof import('../generated/oristudio-cp-wasm/oristudio_cp_wasm');

const FIXTURES = resolve(process.cwd(), '../../tests/fixtures');
const STRIP = 'oristudio-cp/pleated-strip.cp';
const KABUTO = 'flat-folder/kabuto.fold';

/** Open a fixture as the worker opens a file: a new document handle. */
function open(wasm: CpWasm, relative: string): number {
  const text = readFileSync(resolve(FIXTURES, relative), 'utf8');
  switch (extname(relative)) {
    case '.cp':
      return wasm.load_cp(text, '');
    case '.fold':
      return wasm.load_fold(text, '');
    default:
      throw new Error(`no loader for ${relative}`);
  }
}

/** Every line, as Edit's whole-sheet fold names them. */
function everyLine(wasm: CpWasm, document: number): number[] {
  const summary = wasm.document_summary(document) as OristudioCpDocumentSummary;
  return Array.from({ length: summary.line_segments }, (_, index) => index + 1);
}

/** Each face's ring on the sheet, in kernel face order, from a fold's paper scene. */
function sheetRings(wasm: CpWasm, document: number, lines: number[]): Point[][] {
  const figure = wasm.folded_figure_fold_selected(
    document,
    lines,
    1,
    'Order5',
    null,
    0
  ) as OristudioCpFoldedFigureResult;
  const scene = wasm.folded_figure_paper_scene(
    figure.handle,
    document
  ) as OristudioCpFoldedPaperScene;
  wasm.free_folded_figure(figure.handle);
  return scene.faces.map((face) => face.points.map((point) => scene.sheet_points[point]!));
}

function centroid(ring: Point[]): Point {
  let twiceArea = 0;
  let x = 0;
  let y = 0;
  ring.forEach((a, index) => {
    const b = ring[(index + 1) % ring.length]!;
    const cross = a.x * b.y - b.x * a.y;
    twiceArea += cross;
    x += (a.x + b.x) * cross;
    y += (a.y + b.y) * cross;
  });
  return { x: x / (3 * twiceArea), y: y / (3 * twiceArea) };
}

function expectClose(actual: Point, expected: Point) {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.y).toBeCloseTo(expected.y, 9);
}

describe.skipIf(!wasmAvailable)('the CP bridge, holding a face still', () => {
  let wasm: CpWasm;

  beforeAll(async () => {
    wasm = await import('../generated/oristudio-cp-wasm/oristudio_cp_wasm');
    wasm.initSync({ module: readFileSync(WASM) });
  });

  function heldAt(document: number, spot: Point | null | undefined): OristudioCpHeldFace {
    const held = wasm.starting_face_at(
      document,
      everyLine(wasm, document),
      spot
    ) as OristudioCpHeldFace | null;
    if (!held) throw new Error('the lines trace no faces');
    return held;
  }

  it('holds the face under the middle of the paper, or under a spot', () => {
    const document = open(wasm, STRIP);
    const middle = heldAt(document, null);
    expect(Object.keys(middle).sort()).toEqual(['found', 'point', 'ring', 'starting_face_id']);
    expect(middle.starting_face_id).toBe(9);
    expect(middle.found).toBe('middle');
    expectClose(middle.point, { x: 0, y: 0 });
    const rings = sheetRings(wasm, document, everyLine(wasm, document));
    expect(middle.ring).toHaveLength(rings[8]!.length);
    middle.ring.forEach((corner, index) => expectClose(corner, rings[8]![index]!));
    expect(heldAt(document, undefined)).toEqual(middle);

    for (const [spot, face] of [
      [{ x: -80, y: -120 }, 1],
      [{ x: 40, y: 40 }, 10],
    ] as const) {
      const held = heldAt(document, spot);
      expect(held.starting_face_id).toBe(face);
      expect(held.found).toBe('spot');
      expect(held.point).toEqual(spot);
    }

    const off = heldAt(document, { x: 500, y: 500 });
    expect(off.starting_face_id).toBe(9);
    expect(off.found).toBe('middle');
    wasm.free_document(document);
  });

  it('breaks the tie at a vertex as the native kernel does', () => {
    const document = open(wasm, KABUTO);
    const held = heldAt(document, null);
    expect(held.starting_face_id).toBe(1);
    expect(held.found).toBe('middle');
    expect(held.ring.some((corner) => Math.abs(corner.x) < 1e-9 && Math.abs(corner.y) < 1e-9)).toBe(
      true
    );
    wasm.free_document(document);
  });

  it('holds a source by another face, with a digest the order path accepts', () => {
    const document = open(wasm, KABUTO);
    const lines = everyLine(wasm, document);
    const source = wasm.fold_source_of_selection(document, lines, 1) as OristudioCpFoldSource;
    const rings = sheetRings(wasm, document, lines);
    for (const [face, otherSide] of [
      [2, true],
      [3, true],
      [5, true],
      [8, true],
      [18, true],
      [13, false],
      [1, false],
    ] as const) {
      const held = wasm.fold_source_held_at(
        source,
        centroid(rings[face - 1]!)
      ) as OristudioCpHeldSource | null;
      if (!held) throw new Error('the source traces no faces');
      expect(Object.keys(held).sort()).toEqual(['held', 'other_side', 'source']);
      expect(held.held.starting_face_id).toBe(face);
      expect(held.held.found).toBe('spot');
      expect(held.other_side, `face ${face}`).toBe(otherSide);
      expect(held.source.starting_face_id).toBe(face);
      expect(held.source.segments).toEqual(source.segments);
      expect(held.source.aux_segments).toEqual(source.aux_segments);
      expect(held.source.digest).toBe(
        (wasm.fold_source_of_selection(document, lines, face) as OristudioCpFoldSource).digest
      );
      const folded = wasm.folded_figure_fold_with_order(
        held.source,
        new Uint32Array(0),
        null,
        0
      ) as OristudioCpFoldWithOrderResult;
      if (folded.status !== 'folded')
        throw new Error(`face ${face} refused: ${JSON.stringify(folded.refusal)}`);
      wasm.free_folded_figure(folded.handle);
    }
    wasm.free_document(document);
  });

  it('refuses a source whose digest is not its creases’', () => {
    const document = open(wasm, KABUTO);
    const source = wasm.fold_source_of_selection(
      document,
      everyLine(wasm, document),
      1
    ) as OristudioCpFoldSource;
    for (const drifted of [
      { ...source, digest: '0000000000000000' },
      { ...source, starting_face_id: 2 },
    ]) {
      let thrown: unknown = null;
      try {
        wasm.fold_source_held_at(drifted, null);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toMatchObject({ code: 'fold_source_digest_mismatch' });
    }
    wasm.free_document(document);
  });
});
