/**
 * The digits a step's number is written in: 6, or ٦ as much of the Arab world
 * writes it, or Persian's ۶. A number keeps the ones its author typed.
 *
 * Pure.
 */

/** A digit, for a pattern. */
export const DIGIT = '[0-9٠-٩۰-۹]';
const ONE = new RegExp(DIGIT);
const EACH = new RegExp(DIGIT, 'g');

/** A digit's value is the last four bits of its code, whichever it is one of. */
const VALUE_BITS = 0xf;

/** The number `digits` are written for. */
export const readNumber = (digits: string): number =>
  Number(digits.replace(/\D/g, (digit) => String(digit.charCodeAt(0) & VALUE_BITS)));

/** `number` in digits of the kind `like` has first, or of 6's where it has none. */
export function writeNumber(number: number, like: string): string {
  const digit = ONE.exec(like)?.[0] ?? '0';
  const zero = digit.charCodeAt(0) & ~VALUE_BITS;
  return String(number).replace(/\d/g, (each) => String.fromCharCode(zero + Number(each)));
}

/** The last digit of `text` before `at`, or the first after it; empty in a text without one. */
export const digitNear = (text: string, at: number): string =>
  text.slice(0, at).match(EACH)?.at(-1) ?? ONE.exec(text.slice(at))?.[0] ?? '';
