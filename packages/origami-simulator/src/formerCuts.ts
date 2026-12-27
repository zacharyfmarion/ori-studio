/**
 * The meshes a pose saved before quads had a tie rule may be of, and how to put
 * that pose on today's.
 *
 * Where a four-cornered face's two cuts are equally good, as on every rectangle,
 * `triangulateQuad` takes the one from its leftmost corner. It used to take
 * whichever the last digit of `Math.hypot` favoured, which each JavaScript engine
 * rounds its own way. A pose a diagram keeps is kept only for the very mesh it
 * was made on (`simulatorSheetKey` in apps/web), so those saved by v0.11.0 to
 * v0.14.0, and on the site until the rule, name a mesh that is no longer built.
 * Its nodes are where they were, though, so the pose still fits:
 *
 * - `prepareFoldModel` marks each diagonal that any of those engines cut the
 *   other way ({@link PreparedOrigamiModel.edgesRecut}),
 * - {@link formerMeshesOf} turns each engine's back, which gives the meshes to
 *   recognise, and
 * - {@link shapeFromFormerMesh} moves the pose from the one it is of.
 *
 * A pose saved since needs none of this, so the file can go, and the marks with
 * it, once those older ones need not open.
 */
import type { OrigamiModel } from './model.js';
import type { SolverShape } from './solverBackend.js';
import type { CreaseParameter, PreparedOrigamiModel } from './types.js';

type Point = readonly [number, number, number];

/**
 * Per-edge extension key the marks ride on the document under, for the reason
 * the facet flags do (`EDGES_FACET_KEY`): the app prepares a document more than
 * once, and only the first pass sees its four-cornered faces.
 */
export const EDGES_RECUT_KEY = 'oristudio:edges_recut';

/**
 * `Math.hypot` as the engines that saved poses round it. All but the first are
 * worked out in arithmetic that rounds alike everywhere, so that each engine
 * opens what another saved: on 484 real patterns they give the very meshes those
 * made. The last digit is the whole point, so none of them can be simplified.
 */
const FORMER_ENGINES: readonly ((x: number, y: number, z: number) => number)[] = [
  // This one, whichever it is: a browser not worked out here still opens its own.
  (x, y, z) => Math.hypot(x, y, z),
  // Chrome. Firefox has a formula of its own, and made the same meshes of them all.
  chromeHypot,
  // Safari where a square is added in one step, as on Apple's chips,
  (x, y, z) => Math.sqrt(plusSquare(plusSquare(y * y, x), z)),
  // and where that takes two, as in its Intel build.
  (x, y, z) => Math.sqrt(x * x + y * y + z * z),
];

/** Scaled by the longest side, and summed with each step's rounding made up for in the next. */
function chromeHypot(x: number, y: number, z: number): number {
  const longest = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  if (longest === 0) return 0;
  let sum = 0;
  let excess = 0;
  for (const side of [x, y, z]) {
    const scaled = side / longest;
    const term = scaled * scaled - excess;
    const next = sum + term;
    excess = next - sum - term;
    sum = next;
  }
  return Math.sqrt(sum) * longest;
}

/**
 * `sum + side * side` in one step: rounded once at the end, and not after the
 * product too. The product and the sum are each taken with what their own
 * rounding leaves out.
 */
function plusSquare(sum: number, side: number): number {
  const square = side * side;
  const split = 134217729 * side; // 2 ** 27 + 1, which parts the side's digits in two
  const high = split - (split - side);
  const low = side - high;
  const squareRest = high * high - square + 2 * high * low + low * low;
  const total = square + sum;
  const added = total - square;
  const totalRest = square - (total - added) + (sum - added);
  return total + (totalRest + squareRest);
}

/**
 * Which of the {@link FORMER_ENGINES}, a bit for each, cut a face the other way
 * from `cutAcross02`: whether it is cut from its first corner to its third, the
 * corners in order.
 */
export function enginesThatCutOtherwise(
  [a, b, c, d]: readonly [Point, Point, Point, Point],
  cutAcross02: boolean
): number {
  let engines = 0;
  FORMER_ENGINES.forEach((hypot, engine) => {
    const side = (p: Point, q: Point) => hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    const [ab, bc, cd, da] = [side(a, b), side(b, c), side(c, d), side(d, a)];
    const [ac, bd] = [side(a, c), side(b, d)];
    const formerly =
      Math.max(smallestAngleCosine(ab, bc, ac), smallestAngleCosine(ac, cd, da)) <=
      Math.max(smallestAngleCosine(ab, bd, da), smallestAngleCosine(bc, cd, bd));
    if (formerly !== cutAcross02) engines |= 1 << engine;
  });
  return engines;
}

/**
 * The cosine of the angle opposite a triangle's shortest side, by the law of
 * cosines. The angle itself was compared, which comes to the same: where two
 * cuts tie it is 45 degrees at most, and there an angle's last digit is finer
 * than its cosine's.
 */
function smallestAngleCosine(p: number, q: number, r: number): number {
  const shortest = Math.min(p, q, r);
  const mid = Math.max(Math.min(p, q), Math.min(Math.max(p, q), r));
  const longest = Math.max(p, q, r);
  return (mid * mid + longest * longest - shortest * shortest) / (2 * mid * longest);
}

/** A mesh a sheet had under the former rule, and which of its edges are diagonals turned since. */
export interface FormerMesh extends Pick<PreparedOrigamiModel, 'indices' | 'edgesVertices'> {
  recut: readonly number[];
}

/**
 * Each mesh `prepared` had under the former rule, in one engine or another, but
 * for the one it has. Nodes, edges and creases keep their numbers: a re-cut
 * face's two triangles and its diagonal are turned in place.
 */
export function formerMeshesOf(prepared: PreparedOrigamiModel): FormerMesh[] {
  const { edgesRecut } = prepared;
  if (!edgesRecut) return [];
  const meshes = new Map<string, FormerMesh>();
  FORMER_ENGINES.forEach((_, engine) => {
    const recut = edgesRecut.flatMap((engines, edge) => (engines & (1 << engine) ? [edge] : []));
    const name = recut.join();
    if (recut.length > 0 && !meshes.has(name)) meshes.set(name, meshTurnedBack(prepared, recut));
  });
  return [...meshes.values()];
}

function meshTurnedBack(prepared: PreparedOrigamiModel, recut: readonly number[]): FormerMesh {
  const indices = prepared.indices.slice();
  const edgesVertices = prepared.edgesVertices.slice();
  for (const edge of recut) {
    const [first, second] = prepared.edgesFaces[edge] ?? [];
    if (first === undefined || second === undefined) continue;
    const diagonal = prepared.edgesVertices[edge]!;
    // Each triangle from its corner off the diagonal, round the way it winds.
    // The two run along the diagonal in opposite directions, so `u` and `v` are
    // the face's other corners in both.
    const [p, u, v] = fromApex(prepared.indices, first, diagonal);
    const [q] = fromApex(prepared.indices, second, diagonal);
    indices.set([p, u, q], first * 3);
    indices.set([q, v, p], second * 3);
    edgesVertices[edge] = [p, q];
  }
  return { indices, edgesVertices, recut };
}

function fromApex(
  indices: Uint32Array,
  triangle: number,
  [a, b]: readonly [number, number]
): [number, number, number] {
  const corners = [0, 1, 2].map((corner) => indices[triangle * 3 + corner]!);
  const at = corners.findIndex((node) => node !== a && node !== b);
  return [corners[at]!, corners[(at + 1) % 3]!, corners[(at + 2) % 3]!];
}

/**
 * A shape of `mesh`, one of {@link formerMeshesOf}, for `model`'s solver. Every
 * node stays where the shape has it. A crease's angle is between two triangles,
 * so the angles along a re-cut face, its sides' and its diagonal's, are measured
 * again on the triangles it has now: a kept pose rests at its angles, and would
 * creep off toward the old ones.
 */
export function shapeFromFormerMesh(
  model: OrigamiModel,
  mesh: FormerMesh,
  shape: SolverShape
): SolverShape {
  const { creaseParams, edgesFaces } = model.prepared;
  const recutEdges = new Set(mesh.recut);
  const recutTriangles = new Set(mesh.recut.flatMap((edge) => edgesFaces[edge] ?? []));
  const theta = shape.theta.slice();
  creaseParams.forEach((crease, index) => {
    if (!recutTriangles.has(crease.face1) && !recutTriangles.has(crease.face2)) return;
    const angle = creaseAngle(model, shape.offsets, crease);
    // On the turn nearest the angle kept, so a side folded past ±π stays there.
    // The diagonal has none to be near: what is kept is the other one's bend.
    const kept = recutEdges.has(crease.edge) ? angle : theta[index]!;
    theta[index] = angle + 2 * Math.PI * Math.round((kept - angle) / (2 * Math.PI));
  });
  return { offsets: shape.offsets, theta };
}

/** A crease's angle where `offsets` has its nodes, as `ReferenceSolver`'s `thetaCalc` measures it. */
function creaseAngle(
  { prepared, originalPositions }: OrigamiModel,
  offsets: Float32Array,
  crease: CreaseParameter
): number {
  const at = (node: number): Point => {
    const [x, y, z] = [0, 1, 2].map((axis) => node * 3 + axis) as [number, number, number];
    return [
      originalPositions[x]! + offsets[x]!,
      originalPositions[y]! + offsets[y]!,
      originalPositions[z]! + offsets[z]!,
    ];
  };
  const normal = (triangle: number): Point => {
    const [a, b, c] = [0, 1, 2].map((corner) => at(prepared.indices[triangle * 3 + corner]!));
    return unit(cross(minus(b!, a!), minus(c!, a!)));
  };
  const [from, to] = prepared.edgesVertices[crease.edge]!;
  const normal1 = normal(crease.face1);
  const normal2 = normal(crease.face2);
  return Math.atan2(
    dot(cross(normal1, unit(minus(at(to), at(from)))), normal2),
    dot(normal1, normal2)
  );
}

function minus(a: Point, b: Point): Point {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot(a: Point, b: Point): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Point, b: Point): Point {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function unit(vector: Point): Point {
  const length = Math.sqrt(dot(vector, vector)) || 1;
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}
