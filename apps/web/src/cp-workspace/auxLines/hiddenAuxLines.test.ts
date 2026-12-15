import { describe, expect, it } from 'vitest';
import { getCpVertexPoints } from '../../lib/creasePatternViewport';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { cpErasableLine, cpEraseAuxPayload, cpHiddenAuxVertexIdx } from './hiddenAuxLines';

const edge = (ax: number, ay: number, bx: number, by: number) => ({
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  color: 'Black0',
});
const aux = (ax: number, ay: number, bx: number, by: number) => ({
  ...edge(ax, ay, bx, by),
  color: 'Cyan3',
});

/**
 * The report's square: four edges, and two aux diagonals the kernel has split
 * where they cross, so four aux segments meet at the centre.
 */
const SQUARE_WITH_AUX_DIAGONALS = [
  edge(0, 0, 1, 0),
  edge(1, 0, 1, 1),
  edge(1, 1, 0, 1),
  edge(0, 1, 0, 0),
  aux(0, 0, 0.5, 0.5),
  aux(0.5, 0.5, 1, 1),
  aux(1, 0, 0.5, 0.5),
  aux(0.5, 0.5, 0, 1),
];

/** The vertex list Edit draws dots at: every line's endpoints, deduplicated. */
function verticesOf(lines: typeof SQUARE_WITH_AUX_DIAGONALS) {
  return getCpVertexPoints({
    crease_pattern: { line_segments: lines },
  } as unknown as OristudioCpDocumentSnapshot);
}

describe('cpHiddenAuxVertexIdx', () => {
  const vertices = verticesOf(SQUARE_WITH_AUX_DIAGONALS);
  const centre = vertices.findIndex((v) => v.x === 0.5 && v.y === 0.5);

  it('hides the dot where only hidden aux lines meet, and no other', () => {
    expect(centre).toBeGreaterThanOrEqual(0);
    expect([...cpHiddenAuxVertexIdx(vertices, SQUARE_WITH_AUX_DIAGONALS, false)]).toEqual([centre]);
  });

  it('hides nothing while aux lines show', () => {
    expect(cpHiddenAuxVertexIdx(vertices, SQUARE_WITH_AUX_DIAGONALS, true).size).toBe(0);
  });

  it('keeps a pinned dot where only hidden aux lines meet', () => {
    // So the pin still shows, and Pin Vertex can still take it back.
    const hidden = cpHiddenAuxVertexIdx(
      vertices,
      SQUARE_WITH_AUX_DIAGONALS,
      false,
      new Set([centre])
    );
    expect(hidden.size).toBe(0);
  });

  it('keeps the dot where an aux line ends on a crease', () => {
    // An aux line from the bottom edge's midpoint, where the edge was split, up
    // to a point nothing else reaches.
    const lines = [edge(0, 0, 0.5, 0), edge(0.5, 0, 1, 0), aux(0.5, 0, 0.5, 0.25)];
    const points = verticesOf(lines);
    const hidden = [...cpHiddenAuxVertexIdx(points, lines, false)].map((i) => points[i]);
    expect(hidden).toEqual([{ x: 0.5, y: 0.25 }]);
  });

  it('matches a crease endpoint by the rounding the vertex list used', () => {
    // A hair off the crease's end, as float arithmetic leaves it: one vertex.
    const lines = [edge(0, 0, 1, 0), aux(1 + 1e-13, 0, 2, 0)];
    const points = verticesOf(lines);
    const hidden = [...cpHiddenAuxVertexIdx(points, lines, false)].map((i) => points[i]);
    expect(hidden).toEqual([{ x: 2, y: 0 }]);
  });

  it('hides nothing in a pattern with no aux lines', () => {
    const lines = SQUARE_WITH_AUX_DIAGONALS.slice(0, 4);
    expect(cpHiddenAuxVertexIdx(verticesOf(lines), lines, false).size).toBe(0);
  });
});

describe('cpErasableLine', () => {
  it('lets an erase take every line while aux lines show', () => {
    expect(cpErasableLine(SQUARE_WITH_AUX_DIAGONALS, true)).toBeUndefined();
  });

  it('keeps an erase off aux lines while they are hidden', () => {
    const erasable = cpErasableLine(SQUARE_WITH_AUX_DIAGONALS, false)!;
    // One-based ids: 1–4 are the edges, 5–8 the aux diagonals.
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(erasable)).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(erasable(0)).toBe(false);
    expect(erasable(9)).toBe(false);
  });
});

describe('cpEraseAuxPayload', () => {
  it('asks the kernel to skip aux lines only while they are hidden', () => {
    expect(cpEraseAuxPayload(true)).toEqual({});
    expect(cpEraseAuxPayload(false)).toEqual({ skip_auxiliary: true });
  });
});
