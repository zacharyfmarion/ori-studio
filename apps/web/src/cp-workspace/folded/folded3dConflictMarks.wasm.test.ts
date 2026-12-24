/**
 * The red of real 3D folds, over the built bridge: strips of paper creased
 * straight across, whose cross section is a path you can draw. Each panel is a
 * step and each crease turns it by its angle, so where the paper ends up is
 * plain arithmetic.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFold3dFoldResult,
  OristudioCpFolded3dRenderModel,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import { initCpWasm } from '../../engine/oristudioCpTestSupport';
import {
  document_snapshot,
  folded_figure_fold_3d,
  free_document,
  free_folded_figure,
  load_fold,
} from '../../generated/oristudio-cp-wasm/oristudio_cp_wasm';
import type { Point } from '../../lib/geometry';
import { folded3dMesh, toSimBasis } from '../../paper3d/folded3dMesh';
import { modelCentroid } from '../../paper3d/folded3dModelReader';
import { cpConflictFaceFills } from '../adapters/cpFoldedToScene';
import { foldConflictOutlines } from './foldConflictFaces';
import { folded3dConflictFills, folded3dConflictLines } from './folded3dConflictMarks';
import { resetFolded3dRenderModels, setFolded3dRenderModel } from './folded3dRenderModels';

const WASM = resolve(process.cwd(), 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');

/** Panels of the given lengths, one wide, with a crease of each angle between them. */
function strip(lengths: readonly number[], degrees: readonly number[]): string {
  const ends = lengths.reduce((all, length) => [...all, all.at(-1)! + length], [0]);
  const edges: [number, number][] = [];
  const assignment: string[] = [];
  const angle: number[] = [];
  const add = (a: number, b: number, degreesAcross = 0) => {
    edges.push([a, b]);
    assignment.push(degreesAcross > 0 ? 'V' : degreesAcross < 0 ? 'M' : 'B');
    angle.push(degreesAcross);
  };
  ends.forEach((_, at) => {
    add(2 * at, 2 * at + 1, degrees[at - 1] ?? 0);
    if (at + 1 < ends.length) for (const side of [0, 1]) add(2 * at + side, 2 * at + 2 + side);
  });
  return JSON.stringify({
    file_spec: 1.1,
    frame_classes: ['creasePattern'],
    vertices_coords: ends.flatMap((y) => [
      [0, y],
      [1, y],
    ]),
    edges_vertices: edges,
    edges_assignment: assignment,
    edges_foldAngle: angle,
  });
}

interface Folded {
  figure: OristudioCpFoldedFigureEntry;
  render: OristudioCpFolded3dRenderModel;
  /** How far along the strip a point of the crease pattern is, 0 to 1. */
  along: (point: Point) => number;
}

function fold(lengths: readonly number[], degrees: readonly number[]): Folded {
  const document = load_fold(strip(lengths, degrees), 'strip');
  try {
    const { line_segments: lines } = (document_snapshot(document) as OristudioCpDocumentSnapshot)
      .crease_pattern;
    const result = folded_figure_fold_3d(
      document,
      lines.map((_, index) => index + 1),
      1,
      null,
      0
    ) as OristudioCpFold3dFoldResult;
    if (result.status !== 'placed') throw new Error(`refused: ${JSON.stringify(result.refusal)}`);
    const { handle, snapshot, render } = result;
    free_folded_figure(handle);
    setFolded3dRenderModel(handle, render);
    const ys = lines.flatMap(({ a, b }) => [a.y, b.y]);
    const [low, high] = [Math.min(...ys), Math.max(...ys)];
    return {
      figure: { handle, folded3d: snapshot, snapshot: null } as OristudioCpFoldedFigureEntry,
      render,
      along: ({ y }) => (y - low) / (high - low),
    };
  } finally {
    free_document(document);
  }
}

/** Each outlined face as the stretch of the strip it covers, in order. */
function outlinedStretches({ figure, along }: Folded): [number, number][] {
  return foldConflictOutlines(figure)
    .map((ring): [number, number] => {
      const at = ring.map(along);
      return [Math.min(...at), Math.max(...at)];
    })
    .sort((a, b) => a[0] - b[0]);
}

const close = (a: readonly number[], b: readonly number[], within: number) =>
  a.every((value, at) => Math.abs(value - b[at]) < within);

describe.skipIf(!existsSync(WASM))('the red of a real 3D fold', () => {
  beforeAll(async () => {
    await initCpWasm();
  });
  afterEach(() => resetFolded3dRenderModels());

  it('marks both panels and the line, where one goes straight through the other', () => {
    // Up, over and down through the first panel, two thirds of the way along it.
    const folded = fold([3, 1, 1, 3], [90, 90, 90]);
    const { figure, render, along } = folded;
    expect(figure.folded3d!.verdict).toEqual({ verdict: 'face_crossing', crossings: 1 });

    // On the crease pattern: its first and last three eighths, filled.
    const stretches = outlinedStretches(folded);
    expect(stretches).toHaveLength(2);
    expect(close(stretches[0], [0, 3 / 8], 1e-9)).toBe(true);
    expect(close(stretches[1], [5 / 8, 1], 1e-9)).toBe(true);
    expect(cpConflictFaceFills([figure]).count).toBe(2 * 2 * 3);

    // On the figure: the same two faces, and one line across the first panel.
    const { sheet, positions, faces } = render.material!;
    const spans = (face: number) =>
      faces[face].map((v) => along({ x: sheet[v][0], y: sheet[v][1] }));
    const [{ faces: tinted }] = folded3dConflictFills(render)!;
    expect(tinted.map((face) => Math.min(...spans(face)) < 0.5).sort()).toEqual([false, true]);

    const lines = folded3dConflictLines(render)!;
    expect(lines).toHaveLength(6);
    const built = folded3dMesh(render);
    if (built.kind !== 'mesh') throw new Error('a strip fits the budget');
    const centre = toSimBasis(modelCentroid(render));
    const inMesh = (vertex: number) => toSimBasis(positions[vertex]).map((v, k) => v - centre[k]);
    // The panel's corners, which the mesh itself has a vertex at.
    const first = faces[tinted.find((face) => Math.min(...spans(face)) < 1e-9)!];
    const corner = (end: number, side: number) => {
      const x = [...new Set(first.map((v) => sheet[v][0]))].sort((a, b) => a - b)[side];
      const vertex = first.find(
        (v) => sheet[v][0] === x && Math.abs(along({ x, y: sheet[v][1] }) - end) < 1e-9
      )!;
      const at = inMesh(vertex);
      const drawn = Array.from({ length: built.mesh.positions.length / 3 }, (_, k) => [
        ...built.mesh.positions.subarray(k * 3, k * 3 + 3),
      ]);
      expect(drawn.some((point) => close(point, at, 1e-3))).toBe(true);
      return at;
    };
    const want = [0, 1].map((side) => {
      const [near, far] = [corner(0, side), corner(3 / 8, side)];
      return near.map((value, k) => value + ((far[k] - value) * 2) / 3);
    });
    const ends = [[...lines.subarray(0, 3)], [...lines.subarray(3, 6)]];
    if (!close(ends[0], want[0], 1e-3)) ends.reverse();
    expect(close(ends[0], want[0], 1e-3) && close(ends[1], want[1], 1e-3)).toBe(true);
  });

  it('marks two layers that each have to lie above the other, and draws no line', () => {
    // Folded in half and bent the wrong way.
    const folded = fold([1, 1, 1, 1], [90, 180, 90]);
    expect(folded.figure.folded3d!.verdict).toMatchObject({
      verdict: 'no_layer_order',
      reason: { code: 'contradictory_seeds' },
    });
    expect(outlinedStretches(folded).map(([from]) => Math.round(from * 4))).toEqual([1, 2]);
    expect(folded3dConflictFills(folded.render)![0].faces).toHaveLength(2);
    expect(folded3dConflictLines(folded.render)).toBeNull();
  });

  it('marks nothing on a strip whose last panel stops short', () => {
    const { figure, render } = fold([3, 1, 1, 0.8], [90, 90, 90]);
    expect(figure.folded3d!.verdict).toEqual({ verdict: 'folded' });
    expect(foldConflictOutlines(figure)).toEqual([]);
    expect(folded3dConflictFills(render)).toBeNull();
    expect(folded3dConflictLines(render)).toBeNull();
    expect(cpConflictFaceFills([figure]).count).toBe(0);
  });

  it('has nothing to mark until a reopened figure’s geometry is back', () => {
    const { figure } = fold([3, 1, 1, 3], [90, 90, 90]);
    expect(foldConflictOutlines({ ...figure, handle: null })).toEqual([]);
  });
});
