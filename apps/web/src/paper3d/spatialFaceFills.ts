/**
 * Colour laid over chosen faces of a spatial (material) mesh: what a tool
 * preview tints — the paper a fold moves, the flap under the pointer — and
 * paper a fold refuses, in the danger colour ("refused ink").
 *
 * Over the paper, never in place of it: each fill mixes its faces toward its
 * colour by `mix` after the paper is lit, the GPU highlight's rule and the
 * flat painter's overlay alike (an overlay at alpha `mix` over the paper is
 * `mix(paper, color, mix)`). Fills are listed bottom to top, so a later one is
 * laid over an earlier one where they share a face — the flap under the
 * pointer over the moving set.
 *
 * A fill may reach only part of its faces: the side of a plane (`clip`), as a
 * fold's moving side is cut at its line across the faces the line crosses.
 * The plane is the mesh's own basis at rest, so the GPU tests each point of
 * the paper where it lies before any spread moves it, and the cut stays on
 * the paper wherever a spread puts the face.
 *
 * Faces are the mesh's material faces, the index of `SpatialMeshOrder.ranges`,
 * which are the render model's faces. A skins mesh (no `spatial`) takes the
 * same fills by the same faces, splitting its skins' draws where they tint
 * (`skinsFaceFills.ts`). The vector picture (the main-thread drawer's) takes
 * them too: its faces cut at the clips' planes (`folded3dPaperScene`'s
 * `clips`), each piece inked with its side's tint.
 */

/**
 * A plane in the mesh's own basis at rest (the renderer's: the sim basis,
 * about the mesh's centroid), `[nx, ny, nz, w]`: a clipped fill reaches the
 * points `p` of its faces where `n·p + w > 0`.
 */
export type SpatialFaceClip = readonly [number, number, number, number];

/**
 * Where a point of the paper at rest lies against a clip's plane: positive
 * where the clip reaches it. The face shader's own test, `dot(plane.xyz,
 * rest) + plane.w > 0` (pinned in the simulator's `meshRendererDraw.test.ts`),
 * which the vector picture cuts its faces by.
 */
export function spatialFaceClipSide(
  plane: SpatialFaceClip,
  x: number,
  y: number,
  z: number
): number {
  return plane[0] * x + plane[1] * y + plane[2] * z + plane[3];
}

/**
 * Faces cut at planes through the paper at rest, for a picture drawn on the
 * CPU (`folded3dPaperScene`'s `clips`): each face's plane, as
 * {@link resolveSpatialFaceClips} gives a face one, and the mesh's positions
 * at rest — the GPU's `originalPosition`, which a spread's displacement is
 * added to — so a posed mesh is cut where the GPU cuts it.
 */
export interface SpatialFaceCuts {
  /** The mesh's positions before any displacement, by the same vertices as the mesh drawn. */
  rest: Float32Array;
  /** Per face (as fills name faces), the plane its pieces are cut at; absent for a face none reaches. */
  planes: readonly (SpatialFaceClip | undefined)[];
}

export interface SpatialFaceFill {
  faces: readonly number[];
  /** Linear 0..1 RGB, as the renderer's paper colours are. */
  color: readonly [number, number, number];
  /** How far toward {@link color}, 0..1. */
  mix: number;
  /** Only the part of each face on this plane's positive side; the whole face when absent. */
  clip?: SpatialFaceClip;
}

export type SpatialFaceFills = readonly SpatialFaceFill[];

/** One face's resolved tint, `[r, g, b, mix]`: what `MeshDrawOptions.tint` takes. */
export type SpatialFaceTint = readonly [number, number, number, number];

/**
 * Where a clipped fill reaches a face: its plane, and the tint the face takes
 * on that side, every fill on the face composed there in order — what
 * `MeshDrawOptions.tintClip` takes. The other side takes the face's own tint
 * ({@link resolveSpatialFaceTints}).
 */
export interface SpatialFaceClipTint {
  plane: SpatialFaceClip;
  tint: SpatialFaceTint;
}

/** Premultiplied colour and coverage, composed fill by fill. */
type Composite = [number, number, number, number];

function laid(under: Composite | undefined, fill: SpatialFaceFill, mix: number): Composite {
  const [r, g, b, a] = under ?? [0, 0, 0, 0];
  return [
    r * (1 - mix) + fill.color[0] * mix,
    g * (1 - mix) + fill.color[1] * mix,
    b * (1 - mix) + fill.color[2] * mix,
    a * (1 - mix) + mix,
  ];
}

const tintOf = ([r, g, b, a]: Composite): SpatialFaceTint => [r / a, g / a, b / a, a];

const samePlane = (a: SpatialFaceClip, b: SpatialFaceClip) =>
  a === b || a.every((value, i) => value === b[i]);

/** Each fill's mix clamped to 0..1, a fill of 0 dropped, and each face it names once, in the mesh. */
function eachFill(
  fills: SpatialFaceFills,
  faceCount: number,
  visit: (fill: SpatialFaceFill, mix: number, face: number) => void
): void {
  for (const fill of fills) {
    const mix = Math.min(1, Math.max(0, Number.isFinite(fill.mix) ? fill.mix : 0));
    if (mix <= 0) continue;
    for (const face of new Set(fill.faces)) {
      if (!Number.isInteger(face) || face < 0 || face >= faceCount) continue;
      visit(fill, mix, face);
    }
  }
}

/**
 * Each face's fills composed into the one tint its draw takes over the whole
 * face, or null when nothing is tinted — so a frame with no fills draws
 * exactly as before. A clipped fill is not in it: it reaches only its side
 * ({@link resolveSpatialFaceClips}).
 *
 * Exact, not approximate: laying `(c₁, a₁)` and then `(c₂, a₂)` over paper `p`
 * is `p·(1 − a₁)(1 − a₂) + c₁·a₁(1 − a₂) + c₂·a₂`, which is one mix toward
 * `T` by `A = 1 − (1 − a₁)(1 − a₂)` with `T = (c₁·a₁(1 − a₂) + c₂·a₂) / A`,
 * whatever `p` is. Faces outside the mesh and mixes of 0 are dropped; mixes
 * are clamped to 0..1.
 */
export function resolveSpatialFaceTints(
  fills: SpatialFaceFills | null | undefined,
  faceCount: number
): (SpatialFaceTint | undefined)[] | null {
  if (!fills?.length) return null;
  // Per face, the composite so far as premultiplied colour and coverage.
  const premultiplied = new Map<number, Composite>();
  eachFill(fills, faceCount, (fill, mix, face) => {
    if (!fill.clip) premultiplied.set(face, laid(premultiplied.get(face), fill, mix));
  });
  if (premultiplied.size === 0) return null;
  const tints: (SpatialFaceTint | undefined)[] = new Array(faceCount);
  for (const [face, composite] of premultiplied) tints[face] = tintOf(composite);
  return tints;
}

/**
 * Where clipped fills reach each face: the plane, and the tint on its side —
 * every fill on the face, clipped or not, composed in order, as
 * {@link resolveSpatialFaceTints} composes them — or null when no clipped
 * fill reaches any face. A face takes one plane: a later fill clipped at
 * another plane does not reach a face an earlier plane cut.
 */
export function resolveSpatialFaceClips(
  fills: SpatialFaceFills | null | undefined,
  faceCount: number
): (SpatialFaceClipTint | undefined)[] | null {
  if (!fills?.some((fill) => fill.clip)) return null;
  const planes = new Map<number, SpatialFaceClip>();
  eachFill(fills, faceCount, (fill, _mix, face) => {
    if (fill.clip && !planes.has(face)) planes.set(face, fill.clip);
  });
  if (planes.size === 0) return null;
  const inside = new Map<number, { plane: SpatialFaceClip; composite: Composite }>();
  eachFill(fills, faceCount, (fill, mix, face) => {
    const plane = planes.get(face);
    if (!plane || (fill.clip && !samePlane(fill.clip, plane))) return;
    inside.set(face, { plane, composite: laid(inside.get(face)?.composite, fill, mix) });
  });
  const clips: (SpatialFaceClipTint | undefined)[] = new Array(faceCount);
  for (const [face, { plane, composite }] of inside)
    clips[face] = { plane, tint: tintOf(composite) };
  return clips;
}

/** Whether two faces' clipped tints set the same uniforms: none, or equal values. */
export function sameSpatialFaceClip(
  a: SpatialFaceClipTint | undefined,
  b: SpatialFaceClipTint | undefined
): boolean {
  return (
    a === b ||
    (!!a && !!b && samePlane(a.plane, b.plane) && a.tint.every((value, i) => value === b.tint[i]))
  );
}
