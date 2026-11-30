/**
 * What the Repeat tool repeats, and across which axis (plans
 * `fold-sequence-tools`, `repeat-range-end`): the range — from a step the
 * folder chooses through another, by default the step on screen, or the
 * range a Repeat on screen repeated — the state before it, which its
 * symmetry axes are found on, and which of those axes is taken. Wherever the
 * range ends, the repeat is added after the step on screen: a range repeated
 * once can be repeated again, across another axis. A drawn axis is
 * `repeatDrawn`'s.
 *
 * Pure.
 */
import { foldPathPlaced } from '../canvas/placed/foldNodePlaced';
import type { FoldModelLine } from '../document/foldSequenceDocument';
import type { FoldPathEntry } from '../sequence/foldSequencePath';
import { REPEAT_TOL, type RepeatSymmetry } from './repeatGeometry';

export interface RepeatRange {
  /**
   * The steps the range may start with, in path order: each step from the
   * first through the one on screen whose state, and whose parent's, have
   * landed — the only starts a repeat can be prepared from.
   */
  starts: readonly FoldPathEntry[];
  /**
   * The steps the range may end with, in path order: its first step, and each
   * after it through the step on screen while every step up to it has landed.
   */
  ends: readonly FoldPathEntry[];
  /** The range's first step. */
  first: FoldPathEntry;
  /** Its index in the path. */
  start: number;
  /** The range's last step: by default the step on screen, or the last one a Repeat on screen repeated. */
  last: FoldPathEntry;
  /** Its index in the path. */
  end: number;
  /** The state before the range — the flat sheet, or a step — on which its axes are found. */
  baseline: FoldPathEntry;
  /** How many operations the range holds, first through last. */
  count: number;
  /**
   * The landed steps through the one on screen that cannot start a range,
   * for being 3D (`placed`) or folding from a 3D state (`placed-parent`):
   * Repeat's checks are flat (`implementation-plans/fold-3d-folds.md`, D6),
   * so they are offered as no choice, saying why.
   */
  placedStarts: readonly RepeatPlacedEntry[];
  /** The 3D step the range's ends stop before, from its first step; null when none stops them. */
  placedEnd: FoldPathEntry | null;
}

/** A step a range cannot start with, and why: it is 3D, or it folds from a 3D state. */
export interface RepeatPlacedEntry {
  entry: FoldPathEntry;
  why: 'placed' | 'placed-parent';
}

/**
 * The range from `chosenFirst` — while it is one of the starts — or else from
 * the step on screen, through `chosenLast` — while it is one of the ends — or
 * else through the step on screen; null at the flat sheet, and while the step
 * on screen has not landed, which the repeat is added after.
 *
 * A Repeat in a range is refused (`repeat_unsupported`), so with a Repeat on
 * screen and no start chosen, the range is the one it repeated, its first
 * step through its last (`repeatedRange`): the same steps again, across
 * another axis.
 *
 * Repeat runs on flat paper only (`implementation-plans/fold-3d-folds.md`,
 * D6): from a flat state, over a range whose states are all flat. A 3D step
 * on screen has no range; a range neither starts at nor passes through a 3D
 * state, so it ends before the first one after its start, and where the step
 * on screen is past one, the range ends where it must and starts, by
 * default, at the last step it can start from.
 */
export function repeatRange(
  entries: readonly FoldPathEntry[],
  cursor: number,
  chosenFirst: string | null,
  chosenLast: string | null
): RepeatRange | null {
  if (cursor < 1 || cursor >= entries.length) return null;
  const here = entries[cursor]!;
  if (here.session.state === null) return null;
  const placed = foldPathPlaced(entries);
  if (placed[cursor]) return null;
  const startable = (k: number) => entries[k]!.session.state !== null && entries[k - 1]!.session.state !== null;
  const starts: FoldPathEntry[] = [];
  const placedStarts: RepeatPlacedEntry[] = [];
  for (let k = 1; k <= cursor; k++) {
    if (!startable(k)) continue;
    if (placed[k]) placedStarts.push({ entry: entries[k]!, why: 'placed' });
    else if (placed[k - 1]) placedStarts.push({ entry: entries[k]!, why: 'placed-parent' });
    else starts.push(entries[k]!);
  }
  const chosen = starts.find((entry) => entry.id === chosenFirst);
  const repeated = chosen ? null : repeatedRange(entries, cursor, starts, placed);
  const herePlaced = placedStarts.some((each) => each.entry === here);
  const first = chosen ?? repeated?.first ?? (starts.includes(here) ? here : herePlaced ? (starts.at(-1) ?? null) : null);
  if (!first) return null;
  const start = entries.indexOf(first);
  const { ends, placedEnd } = endsFrom(entries, start, cursor, placed);
  // A last step before the first, or off the path, gives way to the default: the Repeat's own, or the step on screen,
  // or the last the range reaches before a 3D step.
  const last =
    ends.find((entry) => entry.id === chosenLast) ??
    repeated?.last ??
    (ends.includes(here) ? here : placedEnd ? (ends.at(-1) ?? null) : null);
  if (!last) return null;
  const end = entries.indexOf(last);
  return {
    starts,
    ends,
    first,
    start,
    last,
    end,
    baseline: entries[start - 1]!,
    count: end - start + 1,
    placedStarts,
    placedEnd,
  };
}

/**
 * Whether the step on screen has no range for a 3D state alone (D6): it is
 * 3D, or every landed step through it that could start a range is 3D or
 * folds from a 3D state. What Repeat's window says in place of a range.
 */
export function repeatRangePlaced(entries: readonly FoldPathEntry[], cursor: number): boolean {
  if (cursor < 1 || cursor >= entries.length || entries[cursor]!.session.state === null) return false;
  const placed = foldPathPlaced(entries);
  if (placed[cursor]) return true;
  let blocked = false;
  for (let k = 1; k <= cursor; k++) {
    if (entries[k]!.session.state === null || entries[k - 1]!.session.state === null) continue;
    if (!placed[k] && !placed[k - 1]) return false;
    blocked = true;
  }
  return blocked;
}

/**
 * The steps a range from `start` may end with: it, and each after it through
 * the step on screen while every step up to it has landed and is flat; and
 * the 3D step that stopped them, if one did.
 */
function endsFrom(
  entries: readonly FoldPathEntry[],
  start: number,
  cursor: number,
  placed: readonly boolean[]
): { ends: FoldPathEntry[]; placedEnd: FoldPathEntry | null } {
  const ends: FoldPathEntry[] = [];
  for (let at = start; at <= cursor && entries[at]!.session.state !== null; at++) {
    if (placed[at]) return { ends, placedEnd: entries[at]! };
    ends.push(entries[at]!);
  }
  return { ends, placedEnd: null };
}

/**
 * The range the Repeat on screen repeated, first step through last, while it
 * is one Repeat could start now: its first among `starts`, its last among the
 * ends from there. Null for any other step, and for a Repeat whose steps are
 * gone from the path or have not landed.
 */
function repeatedRange(
  entries: readonly FoldPathEntry[],
  cursor: number,
  starts: readonly FoldPathEntry[],
  placed: readonly boolean[]
): { first: FoldPathEntry; last: FoldPathEntry } | null {
  const op = entries[cursor]!.node?.op;
  if (op?.kind !== 'repeat') return null;
  const first = starts.find((entry) => entry.id === op.source.first);
  const last = first
    ? endsFrom(entries, entries.indexOf(first), cursor, placed).ends.find((entry) => entry.id === op.source.last)
    : undefined;
  return first && last ? { first, last } : null;
}

/** Two lines alike, whichever way each is written: Repeat's tolerance on its normal and offset. */
export function sameRepeatLine(a: FoldModelLine, b: FoldModelLine): boolean {
  const sign = a.n[0] * b.n[0] + a.n[1] * b.n[1] >= 0 ? 1 : -1;
  return (
    Math.hypot(a.n[0] - sign * b.n[0], a.n[1] - sign * b.n[1]) < REPEAT_TOL &&
    Math.abs(a.d - sign * b.d) < REPEAT_TOL
  );
}

/**
 * The axis Repeat takes among the range's verified axes: the one the folder
 * last chose or drew (`remembered`, its sheet line) while the range has it,
 * else the first; -1 when there is none. A remembered axis the range lacks
 * is not forgotten: the next range that has it takes it again.
 */
export function repeatAxisIndex(axes: readonly RepeatSymmetry[], remembered: FoldModelLine | null): number {
  const known = remembered ? axes.findIndex((axis) => sameRepeatLine(axis.sheet, remembered)) : -1;
  return known >= 0 ? known : axes.length > 0 ? 0 : -1;
}
