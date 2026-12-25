/**
 * Which steps have the app draw their fold lines, in a diagram file
 * (`foldLines`), read by the file's rules.
 *
 * - A switch that says something other than on or off is damage: the step
 *   reads as one never asked. One that says neither waits. A place a line was
 *   taken from that is not four numbers is dropped alone.
 * - A field this build has no name for, beside the switches or in one, is a
 *   newer build's: kept apart ({@link DiagramNewerFields.foldLines}) and
 *   written back with them.
 */
import { finiteNumber, isRecord } from '../../lib/documentFile';
import type {
  DiagramFoldLines,
  DiagramNewerFields,
  DiagramSheetStretch,
  DiagramStepFoldLines,
} from './diagramDocument';

const FIELD_KEYS: ReadonlySet<string> = new Set(['on', 'steps']);
const SWITCH_KEYS: ReadonlySet<string> = new Set(['on', 'removed']);

/** The fields of `value` with no name in `known`; null for none. */
function unnamed(
  value: Record<string, unknown>,
  known: ReadonlySet<string>
): Record<string, unknown> | null {
  const fields = Object.entries(value).filter(([key]) => !known.has(key));
  return fields.length > 0 ? Object.fromEntries(fields) : null;
}

function readStretch(value: unknown): DiagramSheetStretch | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  const ends = value.map(finiteNumber).filter((each) => each !== null);
  return ends.length === 4 ? [ends[0]!, ends[1]!, ends[2]!, ends[3]!] : null;
}

function readSwitch(value: unknown): DiagramStepFoldLines | null {
  if (!isRecord(value)) return null;
  const { on } = value;
  if (on !== undefined && typeof on !== 'boolean') return null;
  const removed = Array.isArray(value.removed)
    ? value.removed.map(readStretch).filter((each) => each !== null)
    : [];
  return switchOf(on, removed.length > 0 ? removed : undefined);
}

/** A switch with only what it says. */
const switchOf = (
  on: boolean | undefined,
  removed: readonly DiagramSheetStretch[] | undefined
): DiagramStepFoldLines => ({
  ...(on === undefined ? {} : { on }),
  ...(removed ? { removed } : {}),
});

export function readFoldLines(value: unknown): {
  foldLines?: DiagramFoldLines;
  newer?: DiagramNewerFields['foldLines'];
} {
  if (!isRecord(value)) return {};
  const steps: [string, DiagramStepFoldLines][] = [];
  const stepFields: [string, Record<string, unknown>][] = [];
  for (const [id, entry] of Object.entries(isRecord(value.steps) ? value.steps : {})) {
    const read = readSwitch(entry);
    if (!read) continue;
    steps.push([id, read]);
    const fields = unnamed(entry as Record<string, unknown>, SWITCH_KEYS);
    if (fields) stepFields.push([id, fields]);
  }
  const fields = unnamed(value, FIELD_KEYS);
  const on = typeof value.on === 'boolean' ? value.on : undefined;
  return {
    ...(on !== undefined || steps.length > 0
      ? {
          foldLines: { ...(on === undefined ? {} : { on }), steps: Object.fromEntries(steps) },
        }
      : {}),
    ...(fields || stepFields.length > 0
      ? {
          newer: {
            ...(fields ? { fields } : {}),
            ...(stepFields.length > 0 ? { steps: Object.fromEntries(stepFields) } : {}),
          },
        }
      : {}),
  };
}

/** The field as written; undefined when there is nothing to say in it. */
export function writeFoldLines(
  foldLines: DiagramFoldLines | undefined,
  newer: DiagramNewerFields['foldLines']
): Record<string, unknown> | undefined {
  if (!foldLines && !newer?.fields) return undefined;
  const fieldsOf = (id: string) =>
    newer?.steps && Object.hasOwn(newer.steps, id) ? newer.steps[id] : undefined;
  return {
    ...newer?.fields,
    ...(foldLines?.on === undefined ? {} : { on: foldLines.on }),
    steps: Object.fromEntries(
      Object.entries(foldLines?.steps ?? {}).map(([id, { on, removed }]) => [
        id,
        { ...fieldsOf(id), ...switchOf(on, removed) },
      ])
    ),
  };
}
