/**
 * The layers of a sheet's finished flat fold, and which of a simulated sheet's
 * triangles each is (`implementation-plans/simulated-folded-order.md`). The fold is
 * the crease pattern kernel's and the triangles are the solver's: they number their
 * faces apart, so the two are matched by where each lies on the paper.
 */
import { largestTriangles, type FoldedOrder } from '@treemaker/origami-simulator';
import { facesUnder, type PaperPoint } from '../lib/paperFaceLookup';

/** A face of a finished flat fold. */
export interface SheetFoldFace {
  /** Its outline on the paper, centred on the paper's box, y down as a crease pattern's is. */
  ring: readonly (readonly [number, number])[];
  /** The front of its paper looks up in the finished fold. */
  frontUp: boolean;
}

/** The layers of a sheet's finished flat fold, for a simulation of it to be drawn in the order of. */
export interface SheetFoldedOrder {
  faces: readonly SheetFoldFace[];
  /** The paper's extent, in the units of the outlines. */
  width: number;
  height: number;
  /** The faces the fold stacks, two by two: `[upper, lower, …]`. */
  pairs: Uint32Array;
}

/** A solver's flat sheet: xyz per vertex, and three vertices per triangle. */
interface SolverSheet {
  flat: Float32Array;
  triangles: Uint32Array;
}

/** Two papers whose proportions are this close, relatively, are one sheet. */
const SAME_PROPORTIONS = 0.005;

/**
 * The fold's layers for a simulation to be drawn in: each triangle of its sheet with
 * the face it is part of, or -1 where it lies on none. A sheet of other proportions is
 * not the paper that was folded, and none of it is matched.
 */
export function foldedOrderOf(order: SheetFoldedOrder, sheet: SolverSheet): FoldedOrder {
  const middles = middlesOnPaper(order, sheet);
  const faces = middles
    ? facesUnder(order, middles, () => true)
    : new Int32Array(sheet.triangles.length / 3).fill(-1);
  const flat = { positions: sheet.flat, faceIndices: sheet.triangles };
  return {
    faces,
    frontUp: Uint8Array.from(order.faces, ({ frontUp }) => (frontUp ? 1 : 0)),
    pairs: order.pairs,
    largest: largestTriangles(faces, order.faces.length, flat),
  };
}

/**
 * Where the middle of each triangle lies on the paper that was folded, the solver's
 * sheet laid over it box on box. The sheet is in x and z there, z the crease pattern's
 * y turned up. Null where the two boxes are not of one shape.
 */
function middlesOnPaper(
  paper: { width: number; height: number },
  { flat, triangles }: SolverSheet
): PaperPoint[] | null {
  // Of the triangles alone: the ends of an aux line are vertices too, and can lie off
  // the paper.
  let [minX, minZ, maxX, maxZ] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const vertex of triangles) {
    const [x, z] = [flat[vertex * 3], flat[vertex * 3 + 2]];
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxZ = Math.max(maxZ, z);
  }
  const scale = paper.width / (maxX - minX);
  const apart = Math.abs((maxZ - minZ) * scale - paper.height);
  if (!(apart <= SAME_PROPORTIONS * paper.height)) return null;

  const [centreX, centreZ] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  const middles: PaperPoint[] = [];
  for (let first = 0; first < triangles.length; first += 3) {
    const [a, b, c] = triangles.subarray(first, first + 3);
    const x = (flat[a * 3] + flat[b * 3] + flat[c * 3]) / 3;
    const z = (flat[a * 3 + 2] + flat[b * 3 + 2] + flat[c * 3 + 2]) / 3;
    middles.push([(x - centreX) * scale, (centreZ - z) * scale]);
  }
  return middles;
}
