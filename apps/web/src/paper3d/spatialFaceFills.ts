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
 * Faces are the mesh's material faces, the index of `SpatialMeshOrder.ranges`,
 * which are the render model's faces. A skins mesh (no `spatial`) takes the
 * same fills by the same faces, splitting its skins' draws where they tint
 * (`skinsFaceFills.ts`).
 */

export interface SpatialFaceFill {
  faces: readonly number[];
  /** Linear 0..1 RGB, as the renderer's paper colours are. */
  color: readonly [number, number, number];
  /** How far toward {@link color}, 0..1. */
  mix: number;
}

export type SpatialFaceFills = readonly SpatialFaceFill[];

/** One face's resolved tint, `[r, g, b, mix]`: what `MeshDrawOptions.tint` takes. */
export type SpatialFaceTint = readonly [number, number, number, number];

/**
 * Each face's fills composed into the one tint its draw takes, or null when
 * nothing is tinted — so a frame with no fills draws exactly as before.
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
  const premultiplied = new Map<number, [number, number, number, number]>();
  for (const fill of fills) {
    const mix = Math.min(1, Math.max(0, Number.isFinite(fill.mix) ? fill.mix : 0));
    if (mix <= 0) continue;
    for (const face of new Set(fill.faces)) {
      if (!Number.isInteger(face) || face < 0 || face >= faceCount) continue;
      const [r, g, b, a] = premultiplied.get(face) ?? [0, 0, 0, 0];
      premultiplied.set(face, [
        r * (1 - mix) + fill.color[0] * mix,
        g * (1 - mix) + fill.color[1] * mix,
        b * (1 - mix) + fill.color[2] * mix,
        a * (1 - mix) + mix,
      ]);
    }
  }
  if (premultiplied.size === 0) return null;
  const tints: (SpatialFaceTint | undefined)[] = new Array(faceCount);
  for (const [face, [r, g, b, a]] of premultiplied) tints[face] = [r / a, g / a, b / a, a];
  return tints;
}
