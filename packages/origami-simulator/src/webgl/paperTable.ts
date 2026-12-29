// A simulated mesh's triangles and the order of its finished fold, in textures, and the
// GLSL that reads them.
import { SLIPPED, type FoldedOrder } from '../foldedOrder.js';
import type { OrderedMesh } from '../orderedMesh.js';

/** The mesh's triangles, by number. After `NODES_GLSL`, in either stage. */
export const TRIANGLES_GLSL = `
// Per triangle its three nodes, and its face in the finished fold: counted from 1, less
// than 0 where its front looks down, 0 for none. From u_largest on, the same of each face's
// largest triangle.
uniform highp sampler2D u_triangles;
uniform int u_trianglesDim;
uniform int u_largest;

vec4 triangleNodes(int triangle){
  return texelFetch(u_triangles, ivec2(triangle % u_trianglesDim, triangle / u_trianglesDim), 0);
}
`;

/** `alreadyStacked` in `foldedOrder.ts`. After {@link TRIANGLES_GLSL}. */
export const STACKED_GLSL = `
struct Lie {
  vec3 middle;
  vec3 up;      // the way the face looks up in the finished fold, as long as \`twice\`
  float twice;  // twice its area
};

// How a face lies, counted from 0: as its largest triangle does.
Lie lieOf(int face){
  vec4 nodes = triangleNodes(u_largest + face);
  vec3 a = nodePosition(int(nodes.x + 0.5));
  vec3 b = nodePosition(int(nodes.y + 0.5));
  vec3 c = nodePosition(int(nodes.z + 0.5));
  // The camera is a mirror (\`camera.ts\`): the front looks where this does not point.
  vec3 back = cross(b - a, c - a);
  return Lie((a + b + c) / 3.0, nodes.w > 0.0 ? -back : back, length(back));
}

// Whether two faces the finished fold stacks already lie as it stacks them, or have only
// slipped through each other.
bool alreadyStacked(int upper, int lower){
  Lie top = lieOf(upper);
  Lie under = lieOf(lower);
  float below = dot(under.middle - top.middle, top.up + under.up) / (top.twice + under.twice);
  float closed = 0.5 + 0.5 * dot(top.up, under.up) / (top.twice * under.twice);
  return below < ${SLIPPED.toFixed(3)} * closed * sqrt(0.5 * max(top.twice, under.twice));
}
`;

/** Lets a program draw the triangles that cover a layer (`OrderedDraw`). After `NODES_GLSL`. */
export const COVER_GLSL = `
${TRIANGLES_GLSL}
${STACKED_GLSL}
// The layer whose cover is drawn: its face, counted from 1 and less than 0 as seen from
// below. 0 where paper is drawn for itself.
uniform int u_covered;

const vec4 NOWHERE = vec4(2.0, 2.0, 2.0, 1.0);

// Whether a triangle drawn as cover covers nothing: its face has yet to come round.
bool coversNothing(float layer){
  if (u_covered == 0) return false;
  int over = int(abs(layer) + 0.5) - 1;
  int under = abs(u_covered) - 1;
  return !(u_covered > 0 ? alreadyStacked(over, under) : alreadyStacked(under, over));
}
`;

/** A square data texture's contents. */
interface Texels<Data> {
  data: Data;
  /** Its width and height. */
  dim: number;
}

/** What `u_triangles` holds of a mesh. */
export function triangleTexels(
  faceIndices: Uint32Array,
  order: FoldedOrder | null
): Texels<Float32Array> {
  const count = faceIndices.length / 3;
  const dim = Math.max(1, Math.ceil(Math.sqrt(count + (order?.largest.length ?? 0))));
  const data = new Float32Array(dim * dim * 4);
  const put = (texel: number, triangle: number, face: number) => {
    data.set(faceIndices.subarray(triangle * 3, triangle * 3 + 3), texel * 4);
    if (face >= 0) data[texel * 4 + 3] = order!.frontUp[face] === 1 ? face + 1 : -face - 1;
  };
  for (let triangle = 0; triangle < count; triangle += 1) {
    put(triangle, triangle, order?.faces[triangle] ?? -1);
  }
  order?.largest.forEach((triangle, face) => put(count + face, triangle, face));
  return { data, dim };
}

/** What `u_over` holds of a fold. */
export function overTexels({ frontUp, pairs }: FoldedOrder): Texels<Uint8Array> {
  const faces = frontUp.length;
  const dim = Math.max(1, Math.ceil(Math.sqrt((faces * faces) / 32)));
  const data = new Uint8Array(dim * dim * 4);
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    const bit = pairs[i]! * faces + pairs[i + 1]!;
    data[bit >> 3]! |= 1 << (bit & 7);
  }
  return { data, dim };
}

/** What `u_covering` holds of a mesh in the order of a fold of so many faces. */
export function coveringTexels(
  { corners, sides }: Pick<OrderedMesh, 'corners' | 'sides'>,
  faces: number
): Texels<Float32Array> {
  const runs = 4 * faces;
  const dim = Math.max(1, Math.ceil(Math.sqrt((runs + corners.length / 3) / 4)));
  const data = new Float32Array(dim * dim * 4);
  for (const { face, from, over } of sides) {
    if (face < 0) continue;
    const start = runs + over.start / 3;
    data.set([start, start + over.count / 3], 4 * face + (from > 0 ? 0 : 2));
  }
  for (let i = 0; i < corners.length; i += 3) data[runs + i / 3] = corners[i]! / 3 + 1;
  return { data, dim };
}

/** The textures a line is looked up through, on the GPU. */
export interface PaperTable {
  triangles: WebGLTexture;
  trianglesDim: number;
  /** Where the largest triangles of its faces start. */
  largest: number;
  /** Null for a mesh that follows no finished fold. */
  fold: {
    faces: number;
    over: WebGLTexture;
    overDim: number;
    covering: WebGLTexture;
    coveringDim: number;
  } | null;
}

/** With the order of its finished fold and the mesh listed by it, for a mesh drawn in it. */
export function uploadPaperTable(
  gl: WebGL2RenderingContext,
  faceIndices: Uint32Array,
  ordered: { order: FoldedOrder; mesh: OrderedMesh } | null
): PaperTable {
  const triangles = triangleTexels(faceIndices, ordered?.order ?? null);
  const table: PaperTable = {
    triangles: dataTexture(gl, gl.RGBA32F, gl.RGBA, gl.FLOAT, triangles),
    trianglesDim: triangles.dim,
    largest: faceIndices.length / 3,
    fold: null,
  };
  if (ordered) {
    const faces = ordered.order.frontUp.length;
    const over = overTexels(ordered.order);
    const covering = coveringTexels(ordered.mesh, faces);
    table.fold = {
      faces,
      over: dataTexture(gl, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, over),
      overDim: over.dim,
      covering: dataTexture(gl, gl.RGBA32F, gl.RGBA, gl.FLOAT, covering),
      coveringDim: covering.dim,
    };
  }
  return table;
}

export function deletePaperTable(
  gl: WebGL2RenderingContext,
  { triangles, fold }: PaperTable
): void {
  gl.deleteTexture(triangles);
  if (!fold) return;
  gl.deleteTexture(fold.over);
  gl.deleteTexture(fold.covering);
}

function dataTexture(
  gl: WebGL2RenderingContext,
  internalFormat: number,
  format: number,
  type: number,
  { data, dim }: Texels<Float32Array | Uint8Array>
): WebGLTexture {
  return texture(gl, () =>
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, dim, dim, 0, format, type, data)
  );
}

/** A texture read by `texelFetch`, filled while it is bound. */
export function texture(gl: WebGL2RenderingContext, fill: () => void): WebGLTexture {
  const made = gl.createTexture();
  if (!made) throw new Error('Unable to create a paper texture');
  gl.bindTexture(gl.TEXTURE_2D, made);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  fill();
  gl.bindTexture(gl.TEXTURE_2D, null);
  return made;
}
