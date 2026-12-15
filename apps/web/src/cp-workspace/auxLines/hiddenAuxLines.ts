import type { OristudioCpCommandPayload } from '../../engine/oristudioCpTypes';
import { cpLineStyleColorKind, cpVertexId } from '../../lib/creasePatternViewport';
import type { ModelPoint } from '../renderer/types';

// What hiding Edit's aux lines takes along with their strokes: the vertex dots
// only they make, and their place under the eraser.

/** A line as Edit holds it: its two ends and its colour. */
export interface CpViewLine {
  a: ModelPoint;
  b: ModelPoint;
  color: string;
}

function isAuxLine(line: CpViewLine): boolean {
  return cpLineStyleColorKind(line.color) === 'aux';
}

/**
 * The vertices whose dot hides with the aux lines: those no other line ends
 * at. Oriedita draws a vertex's mark as part of each line that ends there, so a
 * line it does not draw takes its marks along, and a vertex a crease also ends
 * at keeps its dot. So does a pinned one (`pinned`): a pin is about that vertex
 * in particular, the way a selected hidden aux line still shows, and Pin Vertex
 * has to be able to take it back.
 *
 * The one answer to "is this dot drawn": the point buffer leaves these out and
 * Move Vertex and Pin Vertex cannot grab them. Indices into `vertices`, so every
 * other index keeps its meaning. Empty while aux lines show. Keyed by
 * {@link cpVertexId}, the same rounding the vertex list was deduplicated by.
 */
export function cpHiddenAuxVertexIdx(
  vertices: readonly ModelPoint[],
  lines: readonly CpViewLine[],
  auxVisible: boolean,
  pinned: ReadonlySet<number> = new Set()
): ReadonlySet<number> {
  const hidden = new Set<number>();
  if (auxVisible || !lines.some(isAuxLine)) return hidden;
  const drawn = new Set<string>();
  for (const line of lines) {
    if (isAuxLine(line)) continue;
    drawn.add(cpVertexId(line.a));
    drawn.add(cpVertexId(line.b));
  }
  vertices.forEach((vertex, index) => {
    if (!pinned.has(index) && !drawn.has(cpVertexId(vertex))) hidden.add(index);
  });
  return hidden;
}

/**
 * Which lines an erase click may land on, by one-based id: every line, or,
 * while aux lines are hidden, only the ones Edit draws. A click beside a hidden
 * aux line then erases the crease next to it rather than something nobody can
 * see. `undefined` when every line counts, which spares the hit test a call per
 * candidate.
 */
export function cpErasableLine(
  lines: readonly CpViewLine[],
  auxVisible: boolean
): ((id: number) => boolean) | undefined {
  if (auxVisible) return undefined;
  return (id) => {
    const line = lines[id - 1];
    return line !== undefined && !isAuxLine(line);
  };
}

/**
 * What an erase box from Edit tells the kernel about aux lines: nothing while
 * they show, and to leave them in place while they are hidden. The kernel finds
 * what a box holds, so it is the one that has to skip them; a click never picks
 * a hidden one in the first place ({@link cpErasableLine}).
 */
export function cpEraseAuxPayload(
  auxVisible: boolean
): Pick<OristudioCpCommandPayload, 'skip_auxiliary'> {
  return auxVisible ? {} : { skip_auxiliary: true };
}
