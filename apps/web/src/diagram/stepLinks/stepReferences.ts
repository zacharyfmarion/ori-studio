/**
 * Finding a step number in a line of words, for it to follow its step
 * (`implementation-plans/diagram-linked-step-numbers.md`): "steps 6-9",
 * "第6-9步", "#6". A number is one because of the words round it, so "Fold 2
 * flaps" names no step.
 *
 * The words of all the app's languages, and of Arabic, are read whichever it is
 * shown in: an author writes their diagram in the language of its readers.
 *
 * Pure.
 */
import * as ARABIC from './arabicStepWords';
import { DIGIT, readNumber } from './stepDigits';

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

/** "steps", more than one, in the same languages. */
const STEPS_WORDS = 'steps|schritten?|pasos|[eé]tapes|passos|etapas|шаг(?:и|ов|ам|ами|ах)';

/** "step" in Chinese and Japanese, written with no space before the number. */
const STEP_WORDS_CJK = '步骤|步驟|ステップ|手順|工程';

/** A dash or an arrow, by itself or typed twice; Japanese has its long vowel mark for one, and Arabic the line that draws a word out. */
export const DASH = '[-‐‑‒–—−－ーـ~～〜→]{1,2}';
/** "6...9", as Russian writes a range: close on both sides, or the words only trail off. */
const DOTS = '\\.{2,3}|…';
/** "to" between two numbers. */
const TO = [
  'to|through|thru|until|till',
  'bis(?:\\s+(?:zu|einschließlich))?',
  'al?|hasta(?:\\s+(?:el|la))?',
  "(?:jusqu['’])?[àa](?:u|\\s+la)?",
  'ao|até(?:\\s+(?:a?o|[àa]))?',
  'по|до',
].join('|');
/** "6から9", "6到9", "6에서 9", with the word for a step after the first where one is written. */
const TO_CJK = '(?:の?(?:ステップ|手順|工程)|步|단계)?\\s*(?:から|到|至|에서|부터)\\s*(?:第)?';

const BETWEEN = [
  `\\s*${DASH}\\s*`,
  DOTS,
  `\\s+(?:${TO})\\s+(?:(?:${STEP_WORDS})\\s+)?`,
  `\\s*${TO_CJK}\\s*(?:(?:${STEP_WORDS_CJK})\\s*)?`,
  ARABIC.TO,
].join('|');

const NUMBERS = new RegExp(`(#*)(${DIGIT}+)(?:(${BETWEEN})(#*)(${DIGIT}+))?`, 'giu');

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

/** "step" before a number: "steps 6", "Schritt Nr. 6", "手順6". */
const WORD_BEFORE = new RegExp(
  `((?:^|[^\\p{L}])(?:${STEP_WORDS})|${STEP_WORDS_CJK})\\.?\\s*(?:(?:n[°ºo]|nr|№)\\.?\\s*)?$`,
  'iu'
);
/** "from" as well, before a range: "pasos del 6 al 9", but "un paso de 3 a 5 capas". */
const WORD_FROM_BEFORE = new RegExp(
  `(?:(?:^|[^\\p{L}])(?:${STEPS_WORDS})\\s+(?:from|vo[nm]|del?|d[ou]s?|des|со?)\\s+|(?:${STEP_WORDS_CJK})[从從])$`,
  'iu'
);

/** Korean after them, "6~9단계", and Japanese, "6〜9の手順"; "6ステップ" is a count of steps, not a step. */
const WORD_AFTER = /^(?:\s*(?:번\s*)?단계|\s*の\s*(?:手順|ステップ|工程))/u;
/** Chinese writes the word round the numbers, "第6-9步", or after a range alone, "6-9步"; "6步" is a count of steps. */
const ORDINAL_BEFORE = /第\s*$/u;
const ORDINAL_AFTER = /^\s*步/u;

/** Between two numbers of a list, "8 and 10" and "6、8", or "6, 8", where a comma may end a clause instead. */
const AND =
  /^(?:\s*[&+/・·]\s*|\s+(?:and|or|und|u\.|sowie|oder|y|e|o|u|et|ou|и|или)\s+|\s*(?:と|や|和|与|及|或|및|와|과)\s*)第?$/iu;
const COMMA = /^\s*[,;、，；]\s*(?:(?:and|or|und|u\.|oder|y|o|et|ou|e|и|или)\s+)?第?$/iu;

/** A number runs on into letters, "6th" and "6a" but not "6x3", or a fraction, "6.5". Chinese, Japanese and Korean write on after one. */
const RUNS_ON = new RegExp(
  `^(?:[.٫]${DIGIT}|(?!x${DIGIT})[\\p{Script=Latin}\\p{Script=Cyrillic}])`,
  'iu'
);

/** Times counted: "Repeat the step 3 times", "3 or 4 times", "3 more times", "3-mal", "3次"; "steps 6-9 x3" counts by its 3. */
const TIMES = new RegExp(
  '^(?:\\s+(?:or|oder|o|ou|или)\\s+\\d+)?\\s*-?(?:(?:more|weitere)\\s+)?' +
    `(?:(?:times|male?|veces|fois|reprises|vezes|раза?|[x×](?!\\s*${DIGIT}))(?!\\p{L})|[回次遍])`,
  'iu'
);
/** Things counted, where the language has a word for that: the 2 of "手順6、2枚" and "步骤6，2个角". */
const THINGS = /^\s*(?:[个個张張枚本条條层層片角度つ겹장개]|[かカヶケ箇]所)/u;

/** Whether the number of `text` that ends at `end` counts times, whatever stands before it. */
export function countsTimes(text: string, end: number): boolean {
  const after = text.slice(end);
  return TIMES.test(after) || ARABIC.TIMES.test(after);
}

/** Every number in `text`, whatever it counts, a range as one. */
export function numbersIn(text: string): NumberInText[] {
  return [...text.matchAll(NUMBERS)].map((match) => {
    const first = readNumber(match[2]!);
    return {
      start: match.index,
      end: match.index + match[0].length,
      first,
      last: match[5] === undefined ? first : readNumber(match[5]),
      between: match[3] ?? '',
      hash: match[1] !== '' || (match[4] ?? '') !== '',
    };
  });
}

/** Whether "step" stands before the number, on its own and not of a step pointed at. */
function followsWord(before: string, isRange: boolean): boolean {
  const word = WORD_BEFORE.exec(before) ?? ARABIC.WORD_BEFORE.exec(before);
  if (!word)
    return isRange && (WORD_FROM_BEFORE.test(before) || ARABIC.WORD_FROM_BEFORE.test(before));
  const upTo = before.slice(0, word.index + word[1]!.length);
  return !POINTED_AT.test(upTo) && !ARABIC.POINTED_AT.test(upTo);
}

/**
 * Whether `next` goes on with a list `number` is in: "6, 8 and 10". A comma
 * ends a clause as well, "After step 6, 2 flaps", so after one the numbers rise.
 */
function goesOn(text: string, number: NumberInText, next: NumberInText): boolean {
  const gap = text.slice(number.end, next.start);
  if (AND.test(gap) || ARABIC.AND.test(gap)) return true;
  return (COMMA.test(gap) || ARABIC.COMMA.test(gap)) && next.first > number.last;
}

/** The `numbers` of `text`, those of each list together. */
function listsIn(text: string, numbers: readonly NumberInText[]): NumberInText[][] {
  const lists: NumberInText[][] = [];
  for (const number of numbers) {
    const list = lists.at(-1);
    if (list && goesOn(text, list.at(-1)!, number)) list.push(number);
    else lists.push([number]);
  }
  return lists;
}

/** Whether the words round a list of numbers say they are steps'. */
function saysSteps(text: string, list: readonly NumberInText[]): boolean {
  const before = text.slice(0, list[0]!.start);
  const after = text.slice(list.at(-1)!.end);
  const isRange = list[0]!.between !== '';
  return (
    followsWord(before, isRange) ||
    WORD_AFTER.test(after) ||
    (ORDINAL_AFTER.test(after) && (isRange || ORDINAL_BEFORE.test(before)))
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
  return listsIn(text, numbers).flatMap((list) => {
    const says = saysSteps(text, list);
    return list.filter(({ end, hash }, index) => {
      const after = text.slice(end);
      if (RUNS_ON.test(after) || ARABIC.RUNS_ON.test(after)) return false;
      if (hash) return true;
      return says && !countsTimes(text, end) && !(index > 0 && THINGS.test(after));
    });
  });
}
