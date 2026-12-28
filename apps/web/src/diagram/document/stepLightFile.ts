/**
 * A step's own light in a diagram file (`implementation-plans/diagram-step-light.md`,
 * D3): written only when the step has one, and read by the file's rules.
 *
 * - On or off, an azimuth in [0, 360), an elevation in [−90, 90] and, below
 *   full, a strength in [0, 1): kept as they are, so a file reads and writes
 *   back unchanged.
 * - A key this build has no name for, or a number past those ranges: a newer
 *   build's light, which makes the step a newer build's — carried whole and
 *   locked, never drawn in a light this build would make of it.
 * - A field missing or of the wrong type: damage. The light alone is dropped,
 *   and the step follows the diagram's.
 */
import { NEWER, finiteNumber, hasNewerKey, isRecord } from '../../lib/documentFile';
import {
  LIGHT_STRENGTH_RANGE,
  withLightStrength,
  type PaperLight,
} from '../../lib/paper/paperStyle';

/** The keys a step's light is written with ({@link writeStepLight}). */
const STEP_LIGHT_KEYS: ReadonlySet<string> = new Set([
  'enabled',
  'azimuth',
  'elevation',
  'strength',
]);

/** A step's light as written: its fields in this order, a strength only below full. */
export function writeStepLight(light: PaperLight): Record<string, unknown> {
  return {
    enabled: light.enabled,
    azimuth: light.azimuth,
    elevation: light.elevation,
    ...(light.strength !== undefined ? { strength: light.strength } : {}),
  };
}

/** A step's light from a file: the light, a newer build's ({@link NEWER}), or null for damage. */
export function readStepLight(value: unknown): PaperLight | typeof NEWER | null {
  if (!isRecord(value)) return null;
  if (hasNewerKey(value, STEP_LIGHT_KEYS)) return NEWER;
  const azimuth = finiteNumber(value.azimuth);
  const elevation = finiteNumber(value.elevation);
  const strength = value.strength === undefined ? undefined : finiteNumber(value.strength);
  if (typeof value.enabled !== 'boolean' || azimuth === null || elevation === null) return null;
  if (strength === null) return null;
  if (azimuth < 0 || azimuth >= 360 || elevation < -90 || elevation > 90) return NEWER;
  if (
    strength !== undefined &&
    (strength < LIGHT_STRENGTH_RANGE.min || strength > LIGHT_STRENGTH_RANGE.max)
  ) {
    return NEWER;
  }
  const light: PaperLight = { enabled: value.enabled, azimuth, elevation };
  // Full strength is the light without one, as every light is kept (S2).
  return strength === undefined ? light : withLightStrength(light, strength);
}
