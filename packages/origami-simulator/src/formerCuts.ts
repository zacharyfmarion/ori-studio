/**
 * The mesh a pose saved before quads had a tie rule was made on, and how to put
 * that pose on today's.
 *
 * Where a four-cornered face's two cuts are equally good, as on every rectangle,
 * `triangulateQuad` takes the one from its leftmost corner. It used to take
 * whichever the last digit of `Math.hypot` and `Math.acos` favoured, which each
 * JavaScript engine rounds its own way. A pose a diagram keeps is kept only for
 * the very mesh it was made on (`simulatorSheetKey` in apps/web), so those saved
 * by v0.11.0 to v0.14.0, and on the site until the rule, name a mesh that is no
 * longer built. Its nodes are where they were, though, so the pose still fits:
 *
 * - `prepareFoldModel` marks each diagonal this engine used to cut the other way
 *   ({@link PreparedOrigamiModel.edgesRecut}),
 * - {@link formerMeshOf} turns those back, which gives the mesh to recognise, and
 * - {@link shapeFromFormerMesh} moves the pose from it.
 *
 * Only in the engine that saved it, as ever: another's rounding is not to be had
 * here. A pose saved since needs none of this, so the file can go, with its three
 * uses, once those older ones need not open.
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
 * Whether the former rule cut a face, by its corners in order, from the first to
 * the third. Its last digit is what decided, so the functions and the order of
 * the arithmetic stay exactly as they were: tidied, it names other meshes.
 */
export function formerlyCutAcross02(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const [ab, bc, cd, da] = [side(a, b), side(b, c), side(c, d), side(d, a)];
  const [ac, bd] = [side(a, c), side(b, d)];
  return (
    Math.min(smallestAngle(ab, bc, ac), smallestAngle(ac, cd, da)) >=
    Math.min(smallestAngle(ab, bd, da), smallestAngle(bc, cd, bd))
  );
}

/** The angle opposite a triangle's shortest side, via the law of cosines. */
function smallestAngle(...sides: [number, number, number]): number {
  const [shortest, mid, longest] = sides.sort((x, y) => x - y) as [number, number, number];
  const cosine = (mid ** 2 + longest ** 2 - shortest ** 2) / (2 * mid * longest);
  return Math.acos(Math.max(-1, Math.min(1, cosine)));
}

/**
 * The triangles and edges `prepared` had under the former rule, or null when it
 * had the same ones. Nodes, edges and creases keep their numbers: a re-cut face's
 * two triangles and its diagonal are turned in place.
 */
export function formerMeshOf(
  prepared: PreparedOrigamiModel
): Pick<PreparedOrigamiModel, 'indices' | 'edgesVertices'> | null {
  if (!prepared.edgesRecut) return null;
  const indices = prepared.indices.slice();
  const edgesVertices = prepared.edgesVertices.slice();
  prepared.edgesRecut.forEach((recut, edge) => {
    const [first, second] = prepared.edgesFaces[edge] ?? [];
    if (!recut || first === undefined || second === undefined) return;
    const diagonal = prepared.edgesVertices[edge]!;
    // Each triangle from its corner off the diagonal, round the way it winds.
    // The two run along the diagonal in opposite directions, so `u` and `v` are
    // the face's other corners in both.
    const [p, u, v] = fromApex(prepared.indices, first, diagonal);
    const [q] = fromApex(prepared.indices, second, diagonal);
    indices.set([p, u, q], first * 3);
    indices.set([q, v, p], second * 3);
    edgesVertices[edge] = [p, q];
  });
  return { indices, edgesVertices };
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
 * A shape of {@link formerMeshOf}, for `model`'s solver. Every node stays where
 * the shape has it. A crease's angle is between two triangles, so the angles
 * along a re-cut face, its sides' and its diagonal's, are measured again on the
 * triangles it has now: a kept pose rests at its angles, and would creep off
 * toward the old ones.
 */
export function shapeFromFormerMesh(model: OrigamiModel, shape: SolverShape): SolverShape {
  const { creaseParams, edgesFaces, edgesRecut } = model.prepared;
  const recutTriangles = new Set(edgesFaces.filter((_, edge) => edgesRecut?.[edge]).flat());
  const theta = shape.theta.slice();
  creaseParams.forEach((crease, index) => {
    if (!recutTriangles.has(crease.face1) && !recutTriangles.has(crease.face2)) return;
    const angle = creaseAngle(model, shape.offsets, crease);
    // On the turn nearest the angle kept, so a side folded past ±π stays there.
    // The diagonal has none to be near: what is kept is the other one's bend.
    const kept = edgesRecut?.[crease.edge] ? angle : theta[index]!;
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
