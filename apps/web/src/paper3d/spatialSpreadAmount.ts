/**
 * The range a spatial spread's stored amount is clamped to. The material's
 * spread mesh is built at a clamped amount (`spatialMaterialMesh`), and the
 * stored-spread reader checks a file against it
 * (`cp-workspace/folded/spatialSpreadSettings.ts`). A drawn amount, a
 * version 2 spread's times its gain, is not held to it
 * (`posedMaterialPositions`).
 */

/** Stored amounts multiply the unit displacement field, independently of the
 * slider's 0–100% range. Raising the maximum leaves saved geometry unchanged. */
export const MAX_SPATIAL_SPREAD_AMOUNT = 4;

export const clampSpatialSpreadAmount = (amount: number): number =>
  Math.max(0, Math.min(MAX_SPATIAL_SPREAD_AMOUNT, amount));
