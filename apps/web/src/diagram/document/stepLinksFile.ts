/**
 * A diagram's linked step numbers in its file (`stepLinks`,
 * `diagram/stepLinks/`), by the id of the instruction's step or of the mark
 * they are in: the text they were placed in, and for each where it stands and
 * every step it names, in order.
 *
 * - Every step of a range is written, not its ends alone. A build that does
 *   not know links carries them past its own edits, and may delete a step at
 *   an end or drag it away: the range is then what is left of it (`fitted`).
 * - The text is written for the same reason. Where it is no longer the text of
 *   the step or the mark, its links follow what changed.
 * - A link that does not stand at a number, or names no steps as a list, is
 *   damage, and is dropped alone; its number stays, as plain text.
 * - An entry with a field this build has no name for is a newer build's: its
 *   numbers are plain here, and it is written back until one is linked here.
 */
import { isRecord } from '../../lib/documentFile';
import { fitted, LINK_GONE, type LinkedText, type StepLink } from '../stepLinks/stepLinkText';
import { numbersIn } from '../stepLinks/stepReferences';

const ENTRY_KEYS: ReadonlySet<string> = new Set(['text', 'links']);
const LINK_KEYS: ReadonlySet<string> = new Set(['at', 'steps']);

const hasUnnamed = (value: Record<string, unknown>, known: ReadonlySet<string>): boolean =>
  Object.keys(value).some((key) => !known.has(key));

const isNewer = (entry: Record<string, unknown>): boolean =>
  hasUnnamed(entry, ENTRY_KEYS) ||
  (Array.isArray(entry.links) &&
    entry.links.some((link) => isRecord(link) && hasUnnamed(link, LINK_KEYS)));

/** A link as read, in a text of a diagram whose steps are `order`; null for damage. */
function readLink(value: unknown, text: string, order: readonly string[]): StepLink | null {
  if (!isRecord(value) || !Array.isArray(value.at) || !Array.isArray(value.steps)) return null;
  const [start, end] = value.at as unknown[];
  if (typeof start !== 'number' || typeof end !== 'number') return null;
  const number = numbersIn(text).find((each) => each.start === start && each.end === end);
  if (!number && text.slice(start, end) !== LINK_GONE) return null;
  const named = value.steps.filter((id): id is string => typeof id === 'string');
  return { start, end, steps: fitted(named, order), between: number?.between ?? '' };
}

function readEntry(entry: Record<string, unknown>, order: readonly string[]): LinkedText | null {
  if (typeof entry.text !== 'string' || !Array.isArray(entry.links)) return null;
  const { text } = entry;
  let at = 0;
  const links = entry.links
    .map((link) => readLink(link, text, order))
    .filter((link) => link !== null)
    .sort((a, b) => a.start - b.start)
    .filter((link) => {
      const clear = link.start >= at;
      if (clear) at = link.end;
      return clear;
    });
  return links.length > 0 ? { text, links } : null;
}

/** The linked texts of a file whose steps are `order`, before they are renumbered. */
export function readStepLinks(
  value: unknown,
  order: readonly string[]
): { stepLinks?: Record<string, LinkedText>; newer?: Record<string, unknown> } {
  if (!isRecord(value)) return {};
  const stepLinks: [string, LinkedText][] = [];
  const newer: [string, unknown][] = [];
  for (const [id, entry] of Object.entries(value)) {
    if (!isRecord(entry)) continue;
    if (isNewer(entry)) {
      newer.push([id, entry]);
      continue;
    }
    const linked = readEntry(entry, order);
    if (linked) stepLinks.push([id, linked]);
  }
  return {
    ...(stepLinks.length > 0 ? { stepLinks: Object.fromEntries(stepLinks) } : {}),
    ...(newer.length > 0 ? { newer: Object.fromEntries(newer) } : {}),
  };
}

/** The field as written, for a diagram whose steps are `order`; undefined when no number is linked. */
export function writeStepLinks(
  stepLinks: Readonly<Record<string, LinkedText>> | undefined,
  newer: Readonly<Record<string, unknown>> | undefined,
  order: readonly string[]
): Record<string, unknown> | undefined {
  if (!stepLinks && !newer) return undefined;
  const named = ({ steps }: StepLink): readonly string[] => {
    if (!steps) return [];
    const ends = [order.indexOf(steps.from), order.indexOf(steps.to)];
    return order.slice(Math.max(0, Math.min(...ends)), Math.max(...ends) + 1);
  };
  return {
    ...newer,
    ...Object.fromEntries(
      Object.entries(stepLinks ?? {}).map(([id, { text, links }]) => [
        id,
        {
          text,
          links: links.map((link) => ({ at: [link.start, link.end], steps: named(link) })),
        },
      ])
    ),
  };
}
