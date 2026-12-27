/**
 * Finding a step number in a line of words, for it to follow its step
 * (`implementation-plans/diagram-linked-step-numbers.md`): "steps 6-9",
 * "第6-9步", "#6". A number is one because of the words round it, so "Fold 2
 * flaps" names no step.
 *
 * The words of all the app's languages are read whichever it is shown in: an
 * author writes their diagram in the language of its readers.
 *
 * Pure.
 */

/** A number in a text, or two with a dash or a word between them. */
export interface NumberInText {
  /** Where it stands, with the `#` before it when it has one. */
  readonly start: number;
  readonly end: number;
  readonly first: number;
  /** The same as `first` for one number. */
  readonly last: number;
  /** What stands between the two, as typed; empty for one number. */
  readonly between: string;
  readonly hash: boolean;
}

/** "step" before a number, by language: English, German, Spanish, French, Portuguese, Russian. */
const STEP_WORDS = [
  'steps?',
  'schritt(?:e[ns]?|s)?',
  'pasos?',
  '[eé]tapes?',
  'passos?',
  'etapas?',
  'шаг(?:и|а|у|е|ом|ов|ам|ами|ах)?',
].join('|');

/** The same in Chinese and Japanese, written with no space before the number. */
const STEP_WORDS_CJK = '步骤|步驟|ステップ|手順|工程';

const DASH = '[-‐‑‒–—−~～〜]';
/** "to" between two numbers. */
const TO = 'to|through|thru|bis|al?|hasta|à|até|по|до';
/** "6から9", "6到9", "6에서 9", with the word for a step after the first where one is written. */
const TO_CJK = '(?:の?(?:ステップ|手順|工程)|步|단계)?\\s*(?:から|到|至|에서|부터)\\s*(?:第)?';

const BETWEEN = [
  `\\s*${DASH}\\s*`,
  `\\s+(?:${TO})\\s+(?:(?:${STEP_WORDS})\\s+)?`,
  `\\s*${TO_CJK}\\s*(?:(?:${STEP_WORDS_CJK})\\s*)?`,
].join('|');

const NUMBER = `#*\\d+(?:(?:${BETWEEN})#*\\d+)?`;

/** Between the numbers of a list: "6, 8 and 10". */
const LIST = [
  '\\s*[,;、，；]\\s*(?:(?:and|or|und|oder|y|o|et|ou|e|и|или)\\s+)?',
  '\\s*[&+/]\\s*',
  '\\s+(?:and|or|und|oder|y|e|o|u|et|ou|и|или)\\s+',
  '\\s*(?:と|や|和|与|及|或|및|와|과)\\s*',
].join('|');

const NUMBERS = new RegExp(`(#*)(\\d+)(?:(${BETWEEN})(#*)(\\d+))?`, 'giu');

/**
 * One step pointed at, "this step", "the last step": that names it, so a number
 * after it is another, "In this step 2 flaps". "The last steps 6-9" are not.
 */
const ONE_STEP = [
  '(?:this|that|same|last|previous|next|first|final|each|every)\\s+step',
  '(?:dies|letzt|vorig|vorherig|nächst|erst|jed)e[nmrs]?\\s+schritt(?:e?s)?',
  '(?:este|ese|mismo|último|anterior|siguiente|próximo|primer|cada)\\s+paso',
  '(?:cette|même|dernière|précédente|prochaine|première|chaque)\\s+étape',
  '(?:n?est[ea]|n?ess[ea]|mesm[oa]|últim[oa]|anterior|próxim[oa]|primeir[oa]|cada)\\s+(?:passo|etapa)',
  '(?:эт|последн|предыдущ|следующ|перв|кажд)\\p{L}{1,3}\\s+шаг(?:а|у|е|ом)?',
].join('|');

/** The same in Chinese and Japanese. */
const ONE_STEP_CJK =
  '(?:この|その|前の|次の|最後の|最初の|各|此|该|該|本|[这這每]一?[个個]?|[上下]一?[个個]?)' +
  `(?:${STEP_WORDS_CJK})`;

const POINTED_AT = new RegExp(`(?:(?:^|[^\\p{L}])(?:${ONE_STEP})|${ONE_STEP_CJK})$`, 'iu');

/** "step", then any numbers of a list before this one. */
const AFTER_WORD = new RegExp(
  `((?:^|[^\\p{L}])(?:${STEP_WORDS})|${STEP_WORDS_CJK})\\.?\\s*(?:(?:n[°ºo]|nr|№)\\.?\\s*)?` +
    `(?:(?:${NUMBER})(?:${LIST}))*$`,
  'iu'
);

/** Chinese writes the word round the numbers: "第6-9步". */
const AFTER_ORDINAL = new RegExp(`第\\s*(?:(?:${NUMBER})(?:${LIST}第?))*$`, 'iu');
const BEFORE_ORDINAL = new RegExp(`^(?:(?:${LIST}第?)(?:${NUMBER}))*\\s*步`, 'iu');

/** Korean after them, "6~9단계", and Japanese, "6〜9の手順"; "6ステップ" is a count of steps, not a step. */
const BEFORE_WORD = new RegExp(
  `^(?:(?:${LIST})(?:${NUMBER}))*(?:\\s*(?:번\\s*)?단계|\\s*の\\s*(?:手順|ステップ|工程))`,
  'iu'
);

/** A number runs on into letters, "6th" and "6a", or a fraction, "6.5". Chinese, Japanese and Korean write on after one. */
const RUNS_ON = /^(?:\.\d|[\p{Script=Latin}\p{Script=Cyrillic}])/u;

/** Times counted: "Repeat the step 3 times", "3 or 4 times", "3 more times", "3-mal", "3次". */
const TIMES =
  /^(?:\s+(?:or|oder|o|ou|или)\s+\d+)?\s*-?(?:(?:more|weitere)\s+)?(?:(?:times|x|×|male?|veces|fois|vezes|раза?)(?!\p{L})|[回次遍])/iu;

/** Whether the number of `text` that ends at `end` counts times, whatever stands before it. */
export const countsTimes = (text: string, end: number): boolean => TIMES.test(text.slice(end));

/** Every number in `text`, whatever it counts, a range as one. */
export function numbersIn(text: string): NumberInText[] {
  return [...text.matchAll(NUMBERS)].map((match) => {
    const first = Number(match[2]);
    return {
      start: match.index,
      end: match.index + match[0].length,
      first,
      last: match[5] === undefined ? first : Number(match[5]),
      between: match[3] ?? '',
      hash: match[1] !== '' || (match[4] ?? '') !== '',
    };
  });
}

/** Whether "step" stands before the number, on its own and not of a step pointed at. */
function followsWord(before: string): boolean {
  const word = AFTER_WORD.exec(before);
  return word !== null && !POINTED_AT.test(before.slice(0, word.index + word[1]!.length));
}

/** Whether the words round a number say it is a step's. */
function saysStep(text: string, { start, end, hash }: NumberInText): boolean {
  const before = text.slice(0, start);
  const after = text.slice(end);
  if (RUNS_ON.test(after)) return false;
  if (hash) return true;
  if (countsTimes(text, end)) return false;
  return (
    followsWord(before) ||
    BEFORE_WORD.test(after) ||
    (AFTER_ORDINAL.test(before) && BEFORE_ORDINAL.test(after))
  );
}

/**
 * The numbers in `text` that name steps. `alone`: a text that is only a
 * number names one too, as a repeat callout's does.
 */
export function stepReferences(text: string, alone = false): NumberInText[] {
  const numbers = numbersIn(text);
  const only = alone && numbers.length === 1 ? numbers[0]! : null;
  if (only && text.trim() === text.slice(only.start, only.end)) return [only];
  return numbers.filter((number) => saysStep(text, number));
}
