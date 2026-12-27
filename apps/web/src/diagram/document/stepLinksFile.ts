/**
 * A diagram's linked step numbers in its file (`stepLinks`,
 * `diagram/stepLinks/`):
 *
 * - `texts`, by the id of the instruction's step or of the mark each is in:
 *   the text its links were placed in, and for each link where it stands and
 *   every step it names, in order;
 * - `order`, every step of the diagram as it was written.
 *
 * It says more than this build needs, for one that does not know links. That
 * build carries the field past its own edits, and may reword a text or add,
 * delete and drag steps: the links then follow what changed in the text, a
 * range is what is left of it (`fitted`), and the order says which steps were
 * dragged (`movedBetween`).
 *
 * - A link that does not stand at a number, or names no steps there, is
 *   damage, and is dropped alone; its number stays, as plain text.
 * - An entry with a field this build has no name for is a newer build's. So is
 *   one in a newer build's step or mark, whose words nothing here may change.
 *   Its numbers are plain here, and it is written back as it came until one is
 *   linked in that text here.
 */
import { hasNewerKey, isRecord, newerFields } from '../../lib/documentFile';
import {
  fitted,
  LINK_GONE,
  movedBetween,
  type LinkedText,
  type StepLink,
} from '../stepLinks/stepLinkText';
import { stepOrder } from '../stepLinks/stepLinks';
import { numbersIn } from '../stepLinks/stepReferences';
import {
  isKnownAnnotation,
  isLockedStep,
  stepsOf,
  type DiagramDocument,
  type DiagramNewerFields,
  type DiagramStep,
} from './diagramDocument';

const FIELD_KEYS: ReadonlySet<string> = new Set(['order', 'texts']);
const ENTRY_KEYS: ReadonlySet<string> = new Set(['text', 'links']);
const LINK_KEYS: ReadonlySet<string> = new Set(['at', 'steps']);

const isNewer = (entry: Record<string, unknown>): boolean =>
  hasNewerKey(entry, ENTRY_KEYS) ||
  (Array.isArray(entry.links) &&
    entry.links.some((link) => isRecord(link) && hasNewerKey(link, LINK_KEYS)));

const idsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

/** The texts of `steps` this build can change, by id, and whether there are others. */
function textsIn(steps: readonly DiagramStep[]): { own: ReadonlySet<string>; others: boolean } {
  const own = new Set<string>();
  let others = false;
  for (const step of steps) {
    if (isLockedStep(step)) {
      others = true;
      continue;
    }
    own.add(step.id);
    for (const annotation of step.annotations) {
      if (isKnownAnnotation(annotation)) own.add(annotation.id);
      else others = true;
    }
  }
  return { own, others };
}

/** What reading a link takes: the steps now, and which of them were dragged since it was written. */
interface StepsNow {
  readonly order: readonly string[];
  readonly moved: ReadonlySet<string>;
}

/** A link as read, in `text`; null for damage. */
function readLink(value: unknown, text: string, { order, moved }: StepsNow): StepLink | null {
  if (!isRecord(value) || !Array.isArray(value.at)) return null;
  const [start, end] = value.at as unknown[];
  if (typeof start !== 'number' || typeof end !== 'number') return null;
  const number = numbersIn(text).find((each) => each.start === start && each.end === end);
  const named = idsIn(value.steps);
  // Only one whose steps were gone by then names none.
  if (number ? named.length === 0 : text.slice(start, end) !== LINK_GONE) return null;
  return { start, end, steps: fitted(named, order, moved), between: number?.between ?? '' };
}

function readEntry(entry: Record<string, unknown>, now: StepsNow): LinkedText | null {
  if (typeof entry.text !== 'string' || !Array.isArray(entry.links)) return null;
  const { text } = entry;
  let at = 0;
  const links = entry.links
    .map((link) => readLink(link, text, now))
    .filter((link) => link !== null)
    .sort((a, b) => a.start - b.start)
    .filter((link) => {
      const clear = link.start >= at;
      if (clear) at = link.end;
      return clear;
    });
  return links.length > 0 ? { text, links } : null;
}

/** The linked texts of a file whose steps are `steps`, before they are renumbered. */
export function readStepLinks(
  value: unknown,
  steps: readonly DiagramStep[]
): { stepLinks?: Record<string, LinkedText>; newer?: DiagramNewerFields['stepLinks'] } {
  if (!isRecord(value)) return {};
  const order = steps.map(({ id }) => id);
  const now = { order, moved: movedBetween(idsIn(value.order), order) };
  const { own, others } = textsIn(steps);
  const stepLinks: [string, LinkedText][] = [];
  const newer: [string, unknown][] = [];
  for (const [id, entry] of Object.entries(isRecord(value.texts) ? value.texts : {})) {
    if (!isRecord(entry)) continue;
    if (own.has(id) ? isNewer(entry) : others) {
      newer.push([id, entry]);
      continue;
    }
    const linked = own.has(id) ? readEntry(entry, now) : null;
    if (linked) stepLinks.push([id, linked]);
  }
  const fields = newerFields(value, FIELD_KEYS);
  return {
    ...(stepLinks.length > 0 ? { stepLinks: Object.fromEntries(stepLinks) } : {}),
    ...(fields || newer.length > 0
      ? {
          newer: {
            ...(fields ? { fields } : {}),
            ...(newer.length > 0 ? { texts: Object.fromEntries(newer) } : {}),
          },
        }
      : {}),
  };
}

/** The field as written; undefined when no number is linked. */
export function writeStepLinks(document: DiagramDocument): Record<string, unknown> | undefined {
  const { fields, texts: carried = {} } = document.newer?.stepLinks ?? {};
  const order = stepOrder(document);
  const { own, others } = textsIn(stepsOf(document));
  const named = ({ steps }: StepLink): readonly string[] => {
    if (!steps) return [];
    const ends = [order.indexOf(steps.from), order.indexOf(steps.to)];
    return order.slice(Math.max(0, Math.min(...ends)), Math.max(...ends) + 1);
  };
  const texts = [
    // One whose step or mark was deleted here goes with it.
    ...Object.entries(carried).filter(([id]) => others || own.has(id)),
    ...Object.entries(document.stepLinks ?? {}).map(([id, { text, links }]) => [
      id,
      {
        text,
        links: links.map((link) => ({ at: [link.start, link.end], steps: named(link) })),
      },
    ]),
  ];
  if (texts.length === 0 && !fields) return undefined;
  return { ...fields, order, texts: Object.fromEntries(texts) };
}
