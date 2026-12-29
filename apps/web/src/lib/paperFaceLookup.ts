/**
 * Which face of a paper lies under a point of it. Two accounts of one paper — a
 * step's fold and the next step's, a fold and a simulation of it — number its
 * faces apart, so what tells them that a face is the same one is where it lies.
 */

/** A point on the paper, centred on the paper's box. */
export type PaperPoint = readonly [number, number];

/** How many buckets across a paper, each way, its faces are sorted into to be looked up. */
const BUCKETS = 32;

/** The paper's extent from its points, which are centred on its box. */
export function extentOf(points: Iterable<PaperPoint>): { width: number; height: number } {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return Number.isFinite(minX)
    ? { width: maxX - minX, height: maxY - minY }
    : { width: 0, height: 0 };
}

/** Even-odd: whether a point lies in a ring. */
function inside([x, y]: PaperPoint, ring: readonly PaperPoint[]): boolean {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

/**
 * Each sample's face on a paper, or -1 off it: the faces `reads` passes,
 * bucketed by their boxes so a large fold is read fast. Where two faces
 * share a sample, the first in the paper's order has it. The paper's box is
 * centred on the origin.
 */
export function facesUnder<Face extends { ring: readonly PaperPoint[] }>(
  paper: { faces: readonly Face[]; width: number; height: number },
  samples: readonly PaperPoint[],
  reads: (face: Face) => boolean
): Int32Array {
  const [x0, y0] = [-paper.width / 2, -paper.height / 2];
  const cellOf = (value: number, start: number, size: number) =>
    Math.min(BUCKETS - 1, Math.max(0, Math.floor(((value - start) / (size || 1)) * BUCKETS)));
  const buckets: number[][] = Array.from({ length: BUCKETS * BUCKETS }, () => []);
  paper.faces.forEach((each, face) => {
    const { ring } = each;
    if (!reads(each) || ring.length < 3) return;
    const { width, height } = extentOf(ring);
    const [minX, minY] = [Math.min(...ring.map(([x]) => x)), Math.min(...ring.map(([, y]) => y))];
    for (
      let i = cellOf(minX, x0, paper.width);
      i <= cellOf(minX + width, x0, paper.width);
      i += 1
    ) {
      for (
        let j = cellOf(minY, y0, paper.height);
        j <= cellOf(minY + height, y0, paper.height);
        j += 1
      ) {
        buckets[j * BUCKETS + i].push(face);
      }
    }
  });
  const found = new Int32Array(samples.length).fill(-1);
  samples.forEach((sample, index) => {
    const bucket =
      buckets[cellOf(sample[1], y0, paper.height) * BUCKETS + cellOf(sample[0], x0, paper.width)];
    for (const face of bucket) {
      if (inside(sample, paper.faces[face].ring)) {
        found[index] = face;
        return;
      }
    }
  });
  return found;
}
