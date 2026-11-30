import { NEWER, hasNewerKey, isRecord } from '../../lib/documentFile';
import { MAX_SPATIAL_SPREAD_AMOUNT } from '../../paper3d/spatialSpreadAmount';
import type { SpatialSpread } from './foldedFigureSpread';

/** The amount Spread layers turns a 3D figure's spread on at, and its Amount's reset: 25%. */
export const DEFAULT_SPATIAL_SPREAD_AMOUNT = 1;

export const spatialSpreadPercent = (amount: number): number =>
  (amount / MAX_SPATIAL_SPREAD_AMOUNT) * 100;

export const spatialSpreadFromPercent = (percent: number): number =>
  (percent / 100) * MAX_SPATIAL_SPREAD_AMOUNT;

export function readSpatialSpread(
  value: unknown
): SpatialSpread | undefined | null | typeof NEWER {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;
  if (
    hasNewerKey(value, new Set(['kind', 'version', 'amount'])) ||
    value.kind !== 'spatial' ||
    value.version !== 1
  )
    return NEWER;
  if (
    typeof value.amount !== 'number' ||
    !Number.isFinite(value.amount) ||
    value.amount < 0
  )
    return null;
  if (value.amount > MAX_SPATIAL_SPREAD_AMOUNT) return NEWER;
  return { kind: 'spatial', version: 1, amount: value.amount };
}
