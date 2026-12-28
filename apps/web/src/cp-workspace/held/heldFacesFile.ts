/**
 * The sheets' held spots in the project file (`implementation-plans/hold-still-face.md`,
 * D7 and build decision 4): in the crease pattern's `extensions` bag, under
 * one key, as Edit's folded figures' layer orders are
 * (`cp-workspace/folded/foldedFigureLayerOrders.ts`).
 *
 * Every build since v0.2.0 reads that bag, holds it and writes it back as it
 * came, so no build drops a spot and the reader version does not move. An
 * older build folds from the face its figure stored (`startingFaceId`, which
 * this build always writes as the face it folded from), so it shows the same
 * pose and ignores the spots it carries.
 *
 * ```json
 * "extensions": {
 *   "oristudio.heldFaces": {
 *     "sheets": [
 *       { "region": { "boundary": [[…]], "bounds": {…}, "segmentIdHint": 0 }, "fingerprint": "rc2:…", "at": { "x": 137.5, "y": 212.25 } }
 *     ]
 *   }
 * }
 * ```
 *
 * Read by the rules every document in the project file keeps
 * (`lib/documentFile`):
 *
 * - **Damage is dropped:** an entry that is not one, or whose region,
 *   fingerprint or spot does not read.
 * - **A newer build's is carried:** an entry with a field this build has no
 *   name for, a region with one, or a fingerprint that is not a relative one
 *   (`rc2:`, or `rc1:` from before it), is held as it came (`kind: 'newer'`),
 *   never resolved, and written back unchanged. So are the value's own fields beside `sheets`.
 * - **Zero bytes by default:** with no spot, the key is left out, and a bag
 *   with no key is written as it came, the very object, so a project with no
 *   spot saves the bytes it always did.
 *
 * At install the spots leave the bag ({@link linkHeldSpots}), into the store
 * (`oristudioCpHeldSpots`), where history can reach them; the key stays where
 * it was, holding the value's other fields, so a project opened and saved
 * again writes it in the same place. A value this build cannot read at all
 * (not an object) is left as it came, and gives way to the spots this build
 * holds once it picks one, as the layer orders' value does.
 *
 * Pure: no store, no kernel.
 */
import { hasNewerKey, isRecord } from '../../lib/documentFile';
import type { Point } from '../../lib/geometry';
import { isRelativeFingerprint } from '../regions/regionIdentity';
import { readRegionReference } from '../regions/regionReference';
import type { HeldSpot, HeldSpotEntry } from './heldSpots';

/** The crease pattern's extensions key the sheets' held spots are saved under. */
export const HELD_FACES_KEY = 'oristudio.heldFaces';

/** An entry's fields; another makes it a newer build's. */
const SPOT_KEYS: ReadonlySet<string> = new Set(['region', 'fingerprint', 'at']);
/** A region's fields, as a Diagram link's (`diagram/document/diagramFile.ts`). */
const REGION_KEYS: ReadonlySet<string> = new Set(['boundary', 'bounds', 'segmentIdHint']);
/** A spot's fields. */
const POINT_KEYS: ReadonlySet<string> = new Set(['x', 'y']);

/** The spots taken out of a bag at install, and the bag that is left. */
export interface LinkedHeldSpots {
  heldSpots: HeldSpotEntry[];
  extensions: Record<string, unknown>;
}

/**
 * Take the spots out of `extensions`, at install. The bag keeps the key where
 * it was, holding the value's other fields; a bag with no key, or a value
 * that is not an object, is returned as it came, the very object.
 */
export function linkHeldSpots(extensions: Record<string, unknown>): LinkedHeldSpots {
  const value = extensions[HELD_FACES_KEY];
  if (!isRecord(value)) return { heldSpots: [], extensions };
  const { sheets, ...rest } = value;
  return {
    heldSpots: (Array.isArray(sheets) ? sheets : []).flatMap(readHeldSpotEntry),
    extensions: { ...extensions, [HELD_FACES_KEY]: rest },
  };
}

/**
 * The bag to write: `extensions` with `heldSpots` under the key, beside the
 * value's other fields. With none of either, the key is left out; and a bag
 * with no key and no spot is returned as it came, the very object.
 */
export function withHeldSpots(
  extensions: Record<string, unknown>,
  heldSpots: readonly HeldSpotEntry[]
): Record<string, unknown> {
  const sheets = heldSpots.map(writtenHeldSpotEntry);
  const value = extensions[HELD_FACES_KEY];
  if (!isRecord(value)) {
    if (sheets.length === 0) return extensions;
    // A value this build cannot read gives way to the spots it holds.
    return { ...extensions, [HELD_FACES_KEY]: { sheets } };
  }
  // A bag handed in as a file holds it (`linkHeldSpots` took it out of the session's): ours replace it.
  const { sheets: _readAtInstall, ...rest } = value;
  const ours = { ...(sheets.length > 0 ? { sheets } : {}), ...rest };
  if (Object.keys(ours).length > 0) return { ...extensions, [HELD_FACES_KEY]: ours };
  return Object.fromEntries(Object.entries(extensions).filter(([key]) => key !== HELD_FACES_KEY));
}

/** One saved entry: this build's spot, a newer build's entry as it came, or nothing for damage. */
function readHeldSpotEntry(value: unknown): HeldSpotEntry[] {
  if (!isRecord(value)) return [];
  if (isNewerEntry(value)) return [{ kind: 'newer', saved: value }];
  const region = readRegionReference(value.region);
  const fingerprint = typeof value.fingerprint === 'string' ? value.fingerprint : null;
  const at = readPoint(value.at);
  if (!region || !fingerprint || !at) return [];
  return [{ kind: 'spot', spot: { region, fingerprint, at } }];
}

/** A field this build has no name for, anywhere in the entry, or a fingerprint by another rule. */
function isNewerEntry(value: Record<string, unknown>): boolean {
  if (hasNewerKey(value, SPOT_KEYS)) return true;
  if (isRecord(value.region) && hasNewerKey(value.region, REGION_KEYS)) return true;
  if (isRecord(value.at) && hasNewerKey(value.at, POINT_KEYS)) return true;
  return (
    typeof value.fingerprint === 'string' &&
    value.fingerprint.length > 0 &&
    !isRelativeFingerprint(value.fingerprint)
  );
}

function readPoint(value: unknown): Point | null {
  if (!isRecord(value)) return null;
  const { x, y } = value;
  return typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y)
    ? { x, y }
    : null;
}

/** An entry as the bag saves it: this build's spot in a fixed field order, a newer build's as it came. */
function writtenHeldSpotEntry(entry: HeldSpotEntry): Readonly<Record<string, unknown>> {
  return entry.kind === 'newer' ? entry.saved : writtenHeldSpot(entry.spot);
}

function writtenHeldSpot({ region, fingerprint, at }: HeldSpot): Record<string, unknown> {
  return {
    region: {
      boundary: region.boundary.map((ring) => ring.map(({ x, y }) => ({ x, y }))),
      bounds: {
        minX: region.bounds.minX,
        minY: region.bounds.minY,
        maxX: region.bounds.maxX,
        maxY: region.bounds.maxY,
      },
      segmentIdHint: region.segmentIdHint,
    },
    fingerprint,
    at: { x: at.x, y: at.y },
  };
}
