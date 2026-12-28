import { edgeKey } from './geometry.js';

/** What {@link trianglesBesideEdges} reads of a mesh; a full `MeshTopology` satisfies it. */
interface EdgeBesideTopology {
  faceIndices: Uint32Array;
  edgeIndices: Uint32Array;
  /** The triangle each drawn-on aux line lies on, -1 for a mesh edge. */
  edgeTriangles?: Int32Array;
}

/**
 * The triangles each edge lies on: the one on either side of a mesh edge, and a
 * drawn-on aux line's own.
 */
export function trianglesBesideEdges(topology: EdgeBesideTopology): number[][] {
  const { faceIndices, edgeIndices, edgeTriangles } = topology;
  const beside: number[][] = Array.from({ length: edgeIndices.length / 2 }, () => []);
  const edgeAt = new Map<number, number[]>();
  beside.forEach((triangles, edge) => {
    const drawnOn = edgeTriangles?.[edge] ?? -1;
    if (drawnOn >= 0) triangles.push(drawnOn);
    else edgeAt.set(edgeKey(edgeIndices[edge * 2]!, edgeIndices[edge * 2 + 1]!), triangles);
  });
  for (let i = 0; i < faceIndices.length; i += 1) {
    const triangle = Math.floor(i / 3);
    const next = i % 3 === 2 ? i - 2 : i + 1;
    const triangles = edgeAt.get(edgeKey(faceIndices[i]!, faceIndices[next]!));
    if (triangles && triangles.length < 2) triangles.push(triangle);
  }
  return beside;
}
