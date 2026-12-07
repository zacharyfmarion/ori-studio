import { AUX_LINES_KEY } from '@treemaker/origami-simulator';
import type { FoldDocument } from '../engine/types';
import { dropPerEdgeArrays } from './foldEdgeArrays';
import type { SheetUvFailure } from './sheetUvs';

/**
 * Serializers for the simulator's folded 3D result.
 *
 * The simulator is the only part of the app that produces folded geometry, and
 * until now it could not hand it anywhere. These take the settled mesh (the
 * solver's triangles plus its current vertex positions) and write the formats
 * upstream Origami Simulator exports: a folded-form FOLD frame, OBJ, and STL.
 *
 * Pure string/byte builders with no DOM or store dependency, so they are
 * testable and reusable by the desktop shell.
 */

export interface FoldedMesh {
  /** xyz per vertex. */
  positions: Float32Array;
  /** 3 vertex indices per triangle. */
  triangles: Uint32Array;
  /** Fold percent the snapshot was taken at, recorded in FOLD metadata. */
  foldPercent: number;
  /**
   * The aux lines drawn on the paper (`auxOverlay`), where the fold holds
   * them: two xyz ends per cut. Lines that are not mesh edges, so the folded
   * form only keeps them if they are written out.
   */
  auxLines?: Float32Array;
}

/**
 * Why a captured mesh cannot be written. `needs-refold` is a folded figure's
 * reopened from its file with no fold to read, which cannot be folded again as
 * it is drawn: its creases moved, or its layer order was set by hand.
 */
export type FoldedObjUnavailableReason =
  SheetUvFailure | 'invalid-mesh' | 'expired-snapshot' | 'needs-refold';

/** A mesh that cannot be written, found only once it was asked for: the reason, for the reader's locale. */
export class FoldedObjUnavailableError extends Error {
  constructor(readonly reason: FoldedObjUnavailableReason) {
    super(`The folded mesh cannot be written: ${reason}`);
    this.name = 'FoldedObjUnavailableError';
  }
}

/** No truncation or invented zero coordinates in an exported mesh. */
export function validFoldedMesh(mesh: Pick<FoldedMesh, 'positions' | 'triangles'>): boolean {
  const { positions, triangles } = mesh;
  return (
    positions.length >= 9 &&
    positions.length % 3 === 0 &&
    positions.every(Number.isFinite) &&
    triangles.length >= 3 &&
    triangles.length % 3 === 0 &&
    triangles.every((index) => index < positions.length / 3)
  );
}

/** Decimals kept in text formats: plenty for print, and keeps files small. */
const PRECISION = 6;

function round(value: number): number {
  return Number(value.toFixed(PRECISION));
}

/**
 * A FOLD document of the folded form. `frame_classes: ['foldedForm']` is what
 * marks it as folded rather than a crease pattern, per the FOLD spec, and the
 * source pattern's edge assignments are carried over so the file still says which
 * creases are mountains and valleys.
 */
export function foldedFoldDocument(source: FoldDocument, mesh: FoldedMesh): FoldDocument {
  const vertexCount = Math.floor(mesh.positions.length / 3);
  const vertices: number[][] = [];
  for (let i = 0; i < vertexCount; i += 1) {
    vertices.push([
      round(mesh.positions[i * 3] ?? 0),
      round(mesh.positions[i * 3 + 1] ?? 0),
      round(mesh.positions[i * 3 + 2] ?? 0),
    ]);
  }

  const faces: number[][] = [];
  for (let i = 0; i + 2 < mesh.triangles.length; i += 3) {
    faces.push([mesh.triangles[i]!, mesh.triangles[i + 1]!, mesh.triangles[i + 2]!]);
  }

  const folded: FoldDocument = {
    ...source,
    frame_classes: ['foldedForm'],
    frame_title: `${source.frame_title ?? 'Folded form'} (${Math.round(mesh.foldPercent)}%)`,
    vertices_coords: vertices,
    faces_vertices: faces,
  };

  // The simulator triangulates, so the source's edge lists no longer index the
  // same vertices; keep assignments only when the vertex set still lines up.
  // Otherwise emit no edges rather than edges pointing at the wrong vertices --
  // the faces still carry the full geometry. Every per-edge array goes with
  // them, including the namespaced colour extensions the spread carried in:
  // keeping those would assert colours for edges this document no longer has.
  const sourceVertexCount = source.vertices_coords?.length ?? 0;
  if (sourceVertexCount !== vertexCount) {
    dropPerEdgeArrays(folded);
    folded.edges_vertices = [];
  }
  // Rebuilt by consumers from the new faces; stale copies would contradict them.
  delete folded.faces_edges;
  delete folded.edges_faces;
  delete folded.face_orders;
  // The lines' flat-sheet coordinates mean nothing in a folded form.
  delete folded[AUX_LINES_KEY];
  return withAuxLineEdges(folded, mesh.auxLines);
}

/**
 * The folded form with each drawn-on aux line cut as an `F` edge on two new
 * vertices where the fold holds it, as an aux line folded into the mesh used
 * to be written. The namespaced per-edge arrays describe the mesh's edges
 * only, so they go rather than misalign.
 */
function withAuxLineEdges(folded: FoldDocument, auxLines: Float32Array | undefined): FoldDocument {
  const cuts = Math.floor((auxLines?.length ?? 0) / 6);
  if (!auxLines || cuts === 0) return folded;
  const vertices = [...folded.vertices_coords];
  const edges = [...(folded.edges_vertices ?? [])];
  const assignment = folded.edges_assignment ? [...folded.edges_assignment] : null;
  const foldAngle = folded.edges_foldAngle ? [...folded.edges_foldAngle] : null;
  for (let cut = 0; cut < cuts; cut += 1) {
    const first = vertices.length;
    for (let end = 0; end < 2; end += 1) {
      const at = cut * 6 + end * 3;
      vertices.push([round(auxLines[at]!), round(auxLines[at + 1]!), round(auxLines[at + 2]!)]);
    }
    edges.push([first, first + 1]);
    assignment?.push('F');
    foldAngle?.push(0);
  }
  const next: FoldDocument = { ...folded, vertices_coords: vertices, edges_vertices: edges };
  for (const key of Object.keys(next)) {
    if (key.includes(':edges_')) delete next[key];
  }
  next.edges_assignment =
    assignment ??
    edges.map((_, index) => (index < (folded.edges_vertices?.length ?? 0) ? 'U' : 'F'));
  if (foldAngle) next.edges_foldAngle = foldAngle;
  return next;
}

/** Wavefront OBJ. Indices are 1-based, which is the classic off-by-one here. */
export function foldedObj(mesh: FoldedMesh, name = 'folded', uvs?: Float32Array): string {
  if (!validFoldedMesh(mesh)) throw new Error('Invalid folded mesh');
  if (uvs && (uvs.length !== (mesh.positions.length / 3) * 2 || !uvs.every(Number.isFinite))) {
    throw new Error('Texture coordinates do not match the folded mesh');
  }
  const lines: string[] = [
    `# Ori Studio folded form (${Math.round(mesh.foldPercent)}%)`,
    `o ${name}`,
  ];
  const vertexCount = Math.floor(mesh.positions.length / 3);
  for (let i = 0; i < vertexCount; i += 1) {
    lines.push(
      `v ${round(mesh.positions[i * 3] ?? 0)} ${round(mesh.positions[i * 3 + 1] ?? 0)} ${round(
        mesh.positions[i * 3 + 2] ?? 0
      )}`
    );
  }
  if (uvs) {
    for (let i = 0; i < uvs.length; i += 2) {
      lines.push(`vt ${round(uvs[i]!)} ${round(uvs[i + 1]!)}`);
    }
    lines.push('s off');
  }
  const corner = (index: number) => (uvs ? `${index + 1}/${index + 1}` : String(index + 1));
  for (let i = 0; i + 2 < mesh.triangles.length; i += 3) {
    lines.push(
      `f ${corner(mesh.triangles[i]!)} ${corner(mesh.triangles[i + 1]!)} ${corner(mesh.triangles[i + 2]!)}`
    );
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Binary STL. Chosen over ASCII because a folded model is tens of thousands of
 * triangles and the text form is several times larger for no benefit. Facet
 * normals are computed from the winding; STL has no vertex sharing, so each
 * triangle repeats its vertices.
 */
export function foldedStl(mesh: FoldedMesh): Uint8Array {
  const triangleCount = Math.floor(mesh.triangles.length / 3);
  const buffer = new ArrayBuffer(84 + triangleCount * 50);
  const view = new DataView(buffer);
  const header = new TextEncoder().encode('Ori Studio folded form');
  new Uint8Array(buffer, 0, Math.min(80, header.length)).set(header.subarray(0, 80));
  view.setUint32(80, triangleCount, true);

  const point = (index: number): [number, number, number] => [
    mesh.positions[index * 3] ?? 0,
    mesh.positions[index * 3 + 1] ?? 0,
    mesh.positions[index * 3 + 2] ?? 0,
  ];

  let offset = 84;
  for (let i = 0; i < triangleCount; i += 1) {
    const a = point(mesh.triangles[i * 3]!);
    const b = point(mesh.triangles[i * 3 + 1]!);
    const c = point(mesh.triangles[i * 3 + 2]!);
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    // A degenerate triangle has no normal; zero is the conventional STL filler.
    if (length > 0) {
      nx /= length;
      ny /= length;
      nz /= length;
    } else {
      nx = 0;
      ny = 0;
      nz = 0;
    }
    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);
    for (const [j, vertex] of [a, b, c].entries()) {
      view.setFloat32(offset + 12 + j * 12, vertex[0], true);
      view.setFloat32(offset + 16 + j * 12, vertex[1], true);
      view.setFloat32(offset + 20 + j * 12, vertex[2], true);
    }
    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }
  return new Uint8Array(buffer);
}
