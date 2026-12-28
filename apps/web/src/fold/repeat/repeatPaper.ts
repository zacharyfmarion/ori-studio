/**
 * Which paper a Repeat folds, as its analytics say it (`repeat_paper`,
 * `implementation-plans/fold-3d-repeat.md` §8, R19): `3d` where it folds
 * from, passes through or lands a 3D state, else `flat`.
 *
 * Read from the states its preparation reads — the step it is added after,
 * the state before its range and each step of the range, the ones that
 * choose its reader (`repeatReader`) — so a refusal, met before anything is
 * folded, says it alike. A repeat that lands folds its range mirrored onto
 * the step it is added after: through 3D where the range goes through 3D,
 * and on 3D paper where that step is 3D. A state whose summary is not known
 * yet counts as flat.
 *
 * Pure.
 */
import type { FoldRepeatPaper } from '../../analytics/events';
import { isPlacedFoldState } from '../engine/foldEngineWire';
import type { FoldPathEntry } from '../sequence/foldSequencePath';
import type { RepeatRange } from './repeatRange';

/** The paper a Repeat of `range`, added after `entries[cursor]`, folds. */
export function repeatPaper(
  entries: readonly FoldPathEntry[],
  range: Pick<RepeatRange, 'start' | 'end'>,
  cursor: number
): FoldRepeatPaper {
  const read = [entries[cursor], ...entries.slice(range.start - 1, range.end + 1)];
  return read.some((entry) => entry?.session.summary && isPlacedFoldState(entry.session.summary))
    ? '3d'
    : 'flat';
}
