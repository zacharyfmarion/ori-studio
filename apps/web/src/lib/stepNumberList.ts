/**
 * Step numbers listed in a sentence, the same way wherever the Diagram says
 * which steps something is about: the export dialog's notices and the Pages
 * view's, and, as runs, which enlarged steps are out of date and which an
 * Update placed. Literal `t()` calls, so the extractor sees each key.
 */
import type { TFunction } from 'i18next';

/** At most this many step numbers are named in a sentence; the rest are counted. */
export const NAMED_STEPS = 8;

/** "4, 5 and 9", or "4, 5, 6, … and 12 more": the steps a Notice sentence is about. */
export function formatStepNumbers(
  numbers: readonly number[],
  language: string,
  t: TFunction
): string {
  const named = numbers.slice(0, NAMED_STEPS).map(String);
  const more = numbers.length - named.length;
  if (more > 0) {
    named.push(
      t('dialogs:diagramExport.moreSteps', '{{count}} more', {
        count: more,
        defaultValue_one: '{{count}} more',
      })
    );
  }
  return new Intl.ListFormat(language, { type: 'conjunction' }).format(named);
}

/**
 * Step numbers as runs of steps one after another, each number once and in
 * order: `[[23, 25], [27, 27]]`.
 */
export function stepRuns(numbers: readonly number[]): [number, number][] {
  const runs: [number, number][] = [];
  for (const number of [...new Set(numbers)].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && number === last[1] + 1) last[1] = number;
    else runs.push([number, number]);
  }
  return runs;
}

/** A run of step numbers as it is read: "23–25", or "27" alone. */
export function stepRunText([from, to]: readonly [number, number]): string {
  return from === to ? `${from}` : `${from}–${to}`;
}

/**
 * "23–25 and 27": step numbers as runs listed in a sentence, steps one after
 * another read as a range, each number once and in order. What is out of
 * date since an area changed (`outOfDateLine`) and what an Update placed
 * (`updateEnlargedToast.ts`) say their steps this way.
 */
export function formatStepRuns(numbers: readonly number[], language: string): string {
  return new Intl.ListFormat(language, { type: 'conjunction' }).format(
    stepRuns(numbers).map(stepRunText)
  );
}
