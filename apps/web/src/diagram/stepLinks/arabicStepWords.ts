/**
 * The Arabic words round a step's number, for `stepReferences.ts`: each pattern
 * here is what the one of its name there is to the other languages.
 *
 * A word is typed with its vowel marks or without, and often without the hamza
 * of an alef or the dots of its last letter: "إلى", "الى" and "إلي" are one.
 * They are spelt without here, and {@link spelt} matches them all. Small words
 * are written against the next: "and", "by" and "the" before "step", and "and"
 * before a number, "6 و7". Numbers often stand in brackets, "(6) و(7)".
 *
 * Pure.
 */
import { DIGIT } from './stepDigits';

const TYPED_AS: Readonly<Record<string, string>> = {
  ا: '[اأإآ]',
  ى: '[ىي]',
  ة: '[ةه]',
  ه: '[هة]',
};
/** Letters with their vowel marks, and the line (ـ) that may draw one out to the next. */
const LETTERS = '[ء-ي\\p{M}]';

/** Any of `words`, however it is typed. */
const spelt = (...words: readonly string[]): string => {
  const typed = words.map((word) =>
    word.replace(/[ء-ي]/g, (letter) => `${TYPED_AS[letter] ?? letter}[\\p{M}ـ]*`)
  );
  return `(?:${typed.join('|')})`;
};

const AND_WORD = spelt('و');
const OR_WORD = spelt('او');
const FROM = spelt('من');
/** "No.", before a number or two. */
const NUMBER = `(?:${spelt('رقم', 'رقمى', 'ارقام')}\\s*)?`;

/** "Step", at the end of a word: what is written against it is small words, as no other word ends so. */
const STEP = spelt('خطوة');
/** "Steps", or two of them, and which: Arabic says that after the word, "the previous steps 6-9". */
const STEPS =
  spelt('خطوات', 'خطوتين', 'خطوتان') +
  `(?:\\s+(?:${spelt('ال')}${LETTERS}{3,}|${spelt('نفسها')}))?`;

/** "To" and "until", for between a range's two numbers. */
export const TO =
  `\\)?\\s*(?:${AND_WORD})?(?:${spelt('الى')}(?:\\s+${spelt('غاية')})?|${spelt('حتى', 'لغاية')})\\s*` +
  `(?:${LETTERS}*${STEP}\\s*)?${NUMBER}\\(?`;

export const WORD_BEFORE = new RegExp(`(${STEP}|${STEPS})\\s*${NUMBER}\\(?\\s*$`, 'u');
export const WORD_FROM_BEFORE = new RegExp(`${STEPS}\\s*\\(?${FROM}\\s+${NUMBER}\\(?$`, 'u');
/** "This", "that", "the same", "each", "the last" and "the first step", with what is written against them. */
export const POINTED_AT = new RegExp(
  `(?:^|[^\\p{L}\\p{M}])(?:${spelt('و', 'ف')})?(?:${spelt('ب', 'ك', 'ل')})?` +
    `${spelt('هذه', 'تلك', 'نفس', 'ذات', 'كل', 'اخر', 'اول')}\\s+${LETTERS}*${STEP}$`,
  'u'
);

/** "And from" too, before another range. */
export const AND = new RegExp(`^\\)?\\s*(?:${AND_WORD}|${OR_WORD})\\s*(?:${FROM}\\s+)?\\(?$`, 'u');
export const COMMA = new RegExp(`^\\)?\\s*[,;،؛]\\s*(?:${AND_WORD}\\s*)?\\(?$`, 'u');
export const TIMES = new RegExp(
  `^(?:\\)?\\s*${OR_WORD}\\s*\\(?${DIGIT}+)?\\)?\\s*${spelt('مرات', 'مرة')}(?!\\p{L})`,
  'u'
);
/** But not into the "and" of "6و7". */
export const RUNS_ON = new RegExp(
  `^(?!${AND_WORD}\\s*\\(?${DIGIT})(?=\\p{L})\\p{Script=Arabic}`,
  'u'
);
