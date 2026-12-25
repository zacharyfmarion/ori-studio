/**
 * The crease each aux edge of a 3D figure is a piece of.
 *
 * A figure's meshes hold a crease in pieces: a zero-degree crease one per face
 * beside it and per cell of the stack, an aux line one per face it crosses and
 * per cell. Which of them are one crease is not a question about the folded
 * shape. It is the unfolded sheet's, where each face is in its own place, and
 * pieces that meet there in a straight line are one crease as long as no paper
 * edge or fold runs between them (`creaseJoins`).
 *
 * Found once per sheet, from the model alone. The renderer measures and erodes
 * each crease as it is seen (`MeshTopology.auxRuns`).
 */
import { runOver, type CreaseRun, type Vec3 } from '@treemaker/origami-simulator';
import type {
  OristudioCpFolded3dAuxLines,
  OristudioCpFolded3dRenderModel,
} from '../engine/oristudioCpTypes';
import type { ScenePoint } from '../lib/paper/paperScene';
import {
  creaseJoins,
  joinedCreases,
  runAlong,
  type CreaseStretch,
} from '../lib/paper/wholeCreases';
import { cross, dot } from './roomCamera';

export interface Folded3dCreaseRuns {
  /**
   * The crease the stretch from `p` to `q` of model edge `edge` is a piece of,
   * both on it in the model's coordinates; null for a paper edge or a fold.
   */
  onEdge(edge: number, p: Vec3, q: Vec3): CreaseRun | null;
  /** The crease a stretch of aux piece `piece` is a piece of, `from` and `to` parameters along it. */
  onPiece(piece: number, from: number, to: number): CreaseRun | null;
}

type Material = NonNullable<OristudioCpFolded3dRenderModel['material']>;

/** How near two ends on the sheet are to be one place, as a share of its longer side. */
const SAME_PLACE = 1e-5;

/** A model that does not say what sheet it was folded from: each of its edges is a crease of its own. */
const UNKNOWN: Folded3dCreaseRuns = { onEdge: () => null, onPiece: () => null };

export function folded3dCreaseRuns(
  { material, span }: OristudioCpFolded3dRenderModel,
  aux?: OristudioCpFolded3dAuxLines | null
): Folded3dCreaseRuns {
  if (!material) return UNKNOWN;
  const { edges, positions } = material;
  const { ofEdge, ofPiece } = sheetRuns(material, span * SAME_PLACE, aux ?? NO_LINES);
  return {
    onEdge(edge, p, q) {
      const run = ofEdge.get(edge);
      if (!run) return null;
      const [a, b] = edges[edge]!.map((v) => positions[v]!) as [Vec3, Vec3];
      return runOver(run, along(a, b, p), along(a, b, q));
    },
    onPiece(piece, from, to) {
      const run = ofPiece[piece];
      return run ? runOver(run, from, to) : null;
    },
  };
}

/** The crease each flat edge of a sheet is a piece of, and each aux piece on it. */
interface SheetRuns {
  ofEdge: ReadonlyMap<number, CreaseRun>;
  ofPiece: readonly CreaseRun[];
}

const NO_LINES: OristudioCpFolded3dAuxLines = { faces: [], points: [] };

/**
 * The runs last read off each sheet, and the pieces they are of. A pose turns
 * faces in space and moves nothing on the sheet, so a model posed again on
 * every frame of a drag (`foldReposedScene`) keeps its sheet, which face each
 * piece is on, and its runs.
 */
const lastRead = new WeakMap<Material['sheet'], { pieces: readonly number[]; runs: SheetRuns }>();

function sheetRuns(material: Material, near: number, aux: OristudioCpFolded3dAuxLines): SheetRuns {
  const last = lastRead.get(material.sheet);
  if (last && last.pieces === aux.faces) return last.runs;
  const runs = readSheetRuns(material, near, aux);
  lastRead.set(material.sheet, { pieces: aux.faces, runs });
  return runs;
}

function readSheetRuns(
  material: Material,
  near: number,
  aux: OristudioCpFolded3dAuxLines
): SheetRuns {
  const { edges, sheet, fold_degrees: degrees } = material;
  const flat = edges.flatMap((_, edge) => (degrees[edge] === 0 ? [edge] : []));
  const outline = new Set(edges.flatMap((ends, edge) => (degrees[edge] === 0 ? [] : ends)));
  const faces = facesOnSheet(material, near);
  const stretches: CreaseStretch[] = flat.map((edge) => {
    const [u, v] = edges[edge]!;
    return {
      a: sheet[u]!,
      b: sheet[v]!,
      onBoundary: [outline.has(u), outline.has(v)],
      layer: undefined,
    };
  });
  aux.faces.forEach((id, piece) => {
    const face = faces(id);
    const [a, b] = [0, 3].map((k) =>
      face.onSheet(aux.points.slice(6 * piece + k, 6 * piece + k + 3) as Vec3)
    ) as [ScenePoint, ScenePoint];
    stretches.push({
      a,
      b,
      onBoundary: [face.onOutline(a), face.onOutline(b)],
      layer: undefined,
    });
  });
  const runs = joinedCreases(stretches, creaseJoins(stretches, near)).map((crease, k) =>
    runAlong(stretches[k]!, crease)
  );
  return {
    ofEdge: new Map(flat.map((edge, k) => [edge, runs[k]!])),
    ofPiece: runs.slice(flat.length),
  };
}

/** Per face, asked for once: where its folded points are on the sheet, and which of those are on its outline. */
function facesOnSheet({ edges, faces, fold_degrees, positions, sheet }: Material, near: number) {
  const key = (u: number, v: number) => (u < v ? `${u}:${v}` : `${v}:${u}`);
  const flat = new Set(
    edges.flatMap(([u, v], edge) => (fold_degrees[edge] === 0 ? [key(u, v)] : []))
  );
  const made = new Map<number, ReturnType<typeof read>>();
  const read = (face: number) => {
    const ring = faces[face] ?? [];
    const sides = ring.flatMap((u, i): [ScenePoint, ScenePoint][] => {
      const v = ring[(i + 1) % ring.length]!;
      return flat.has(key(u, v)) ? [] : [[sheet[u]!, sheet[v]!]];
    });
    return {
      onSheet: placing(
        ring.map((v) => positions[v]!),
        ring.map((v) => sheet[v]!)
      ),
      onOutline: (point: ScenePoint) => sides.some(([a, b]) => offSide(a, b, point) <= near),
    };
  };
  return (face: number) => {
    let found = made.get(face);
    if (!found) made.set(face, (found = read(face)));
    return found;
  };
}

/**
 * The map that takes a flat face's corners `from`, in space, to `onto`, on the
 * sheet: read off its first corner, the one farthest from that, and the one
 * farthest from the line through both.
 */
function placing(from: readonly Vec3[], onto: readonly ScenePoint[]): (point: Vec3) => ScenePoint {
  const [origin, start] = [from[0], onto[0]];
  if (!origin || !start) return () => [0, 0];
  const out = from.map((point) => minus(point, origin));
  const most = (size: (corner: Vec3) => number) =>
    out.reduce((best, corner, i) => (size(corner) > size(out[best]!) ? i : best), 0);
  const i = most((corner) => dot(corner, corner));
  const j = most((corner) => dot(cross(out[i]!, corner), cross(out[i]!, corner)));
  const [e, f] = [out[i]!, out[j]!];
  const [ee, ef, ff] = [dot(e, e), dot(e, f), dot(f, f)];
  const determinant = ee * ff - ef * ef;
  if (!(determinant > 0)) return () => start;
  return (point) => {
    const side = minus(point, origin);
    const [pe, pf] = [dot(side, e), dot(side, f)];
    const s = (ff * pe - ef * pf) / determinant;
    const t = (ee * pf - ef * pe) / determinant;
    const place = (axis: 0 | 1) =>
      start[axis] + s * (onto[i]![axis] - start[axis]) + t * (onto[j]![axis] - start[axis]);
    return [place(0), place(1)];
  };
}

/** How far along `a` to `b` the point `p` on it is, from 0 to 1. */
function along(a: Vec3, b: Vec3, p: Vec3): number {
  const side = minus(b, a);
  const length2 = dot(side, side);
  return length2 > 0 ? Math.min(1, Math.max(0, dot(minus(p, a), side) / length2)) : 0;
}

/** How far `point` is from the side `a`–`b`. */
function offSide(a: ScenePoint, b: ScenePoint, point: ScenePoint): number {
  const t = along([...a, 0], [...b, 0], [...point, 0]);
  return apart(point, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
}

function apart(a: ScenePoint, b: ScenePoint): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function minus(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
