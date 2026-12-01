/**
 * Per-face fills on the skins mesh: the fallback a state the material path
 * refuses draws (`implementation-plans/fold-3d-folds.md`, "The 3D paper
 * core"), tinted as the material mesh is (`spatialFaceFills.ts`) — the paper
 * of other planes dimmed after the first pick, a refusal's faces in refused
 * ink.
 *
 * A skins mesh draws whole skins, not faces: one draw per plane's visible
 * side (`folded3dDrawPasses`). Its index buffer knows which kernel face each
 * stretch draws (`Folded3dFaceRuns`), so a fill splits a draw at the faces it
 * tints, the rest drawn as before: the same triangles in the same order,
 * faces before the pass's creases, which is the same picture with the tint
 * mixed over the lit paper. With no fills nothing is split and no draw takes
 * a tint, so a frame costs exactly what it did.
 *
 * Pure: no GL, so the whole decision is testable as the passes are.
 */
import type { Folded3dFaceRuns } from './folded3dMesh';
import type { Folded3dDrawPass } from './foldedMeshSource';
import { resolveSpatialFaceTints, type SpatialFaceFills, type SpatialFaceTint } from './spatialFaceFills';

/**
 * The stretches of a skins mesh's index buffer a fill tints: run `i` is
 * indices `[start[i], end[i])` tinted `tints[i]`, ascending and disjoint,
 * neighbours with one tint merged. What a frame splits its draws by.
 */
export interface SkinsTintRuns {
  start: Uint32Array;
  end: Uint32Array;
  tints: readonly SpatialFaceTint[];
}

/**
 * The tinted stretches of a skins mesh whose index buffer draws `runs`, for
 * `fills` (faces by kernel face id, as `PaperFaceItem.face` and the material
 * mesh's faces are). Null when nothing it draws is tinted: no fills, or none
 * on a face it draws.
 */
export function skinsTintRuns(
  runs: Folded3dFaceRuns | null | undefined,
  fills: SpatialFaceFills | null | undefined
): SkinsTintRuns | null {
  if (!runs || !fills?.length) return null;
  const tints = resolveSpatialFaceTints(fills, skinsFaceCount(runs.face));
  if (!tints) return null;
  const start: number[] = [];
  const end: number[] = [];
  const runTints: SpatialFaceTint[] = [];
  for (let run = 0; run < runs.face.length; run += 1) {
    const tint = tints[runs.face[run]!];
    const from = runs.start[run]!;
    const to = runs.start[run + 1]!;
    if (!tint || to <= from) continue;
    const last = runTints.length - 1;
    if (last >= 0 && end[last] === from && sameTint(runTints[last]!, tint)) {
      end[last] = to;
      continue;
    }
    start.push(from);
    end.push(to);
    runTints.push(tint);
  }
  return runTints.length > 0 ? { start: Uint32Array.from(start), end: Uint32Array.from(end), tints: runTints } : null;
}

/** How many kernel faces a skins mesh names: one past the largest face it draws. */
export function skinsFaceCount(faces: ArrayLike<number>): number {
  let count = 0;
  for (let i = 0; i < faces.length; i += 1) count = Math.max(count, faces[i]! + 1);
  return count;
}

/**
 * `passes` with their faces split where `runs` tint them (see the module
 * notes): each face range drawn in pieces, untinted or tinted, the first
 * piece clearing if the pass did, then the pass's creases alone. A pass no
 * tint touches is kept as it is, and with no runs `passes` itself is returned.
 */
export function tintedDrawPasses(passes: Folded3dDrawPass[], runs: SkinsTintRuns | null): Folded3dDrawPass[] {
  if (!runs) return passes;
  const out: Folded3dDrawPass[] = [];
  for (const pass of passes) {
    const pieces = pass.faceRange ? piecesOf(pass.faceRange, runs) : [];
    if (pieces.length === 0 || (pieces.length === 1 && !pieces[0]!.tint)) {
      out.push(pass);
      continue;
    }
    pieces.forEach((piece, i) =>
      out.push({
        clear: i === 0 && pass.clear,
        showEdges: false,
        faceAlpha: pass.faceAlpha,
        faceRange: { start: piece.start, count: piece.count },
        edgeRange: { start: 0, count: 0 },
        ...(piece.tint ? { tint: piece.tint } : {}),
      })
    );
    // The pass's creases after all of its paper, as one draw drew them.
    if (pass.showEdges && (pass.edgeRange === null || pass.edgeRange.count > 0)) {
      out.push({
        clear: false,
        showEdges: true,
        faceAlpha: pass.faceAlpha,
        faceRange: { start: 0, count: 0 },
        edgeRange: pass.edgeRange,
      });
    }
  }
  return out;
}

/** A face range cut where tinted runs begin and end: each piece with its tint, or none. */
function piecesOf(
  range: { start: number; count: number },
  runs: SkinsTintRuns
): { start: number; count: number; tint?: SpatialFaceTint }[] {
  const pieces: { start: number; count: number; tint?: SpatialFaceTint }[] = [];
  const end = range.start + range.count;
  const n = runs.tints.length;
  // The first tinted run that ends past the range's start.
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (runs.end[mid]! <= range.start) lo = mid + 1;
    else hi = mid;
  }
  let at = range.start;
  let run = lo;
  while (at < end) {
    if (run < n && runs.start[run]! <= at) {
      const to = Math.min(end, runs.end[run]!);
      pieces.push({ start: at, count: to - at, tint: runs.tints[run]! });
      at = to;
      run += 1;
    } else {
      const to = run < n ? Math.min(end, runs.start[run]!) : end;
      pieces.push({ start: at, count: to - at });
      at = to;
    }
  }
  return pieces;
}

/** Whether two tints are one: the same values, so one draw takes both. */
function sameTint(a: SpatialFaceTint, b: SpatialFaceTint): boolean {
  return a === b || a.every((value, i) => value === b[i]);
}
