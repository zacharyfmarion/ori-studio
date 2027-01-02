import { ensureExtension } from './fileService';

/** What draws nothing: a joiner in a Persian word, a mark that sets a text's direction. Chromium saves a `_` for one. */
const UNSEEN = /\p{Default_Ignorable_Code_Point}+/gu;
/** All but the letters and digits of any script, and `.`, `_` and `-`. */
const NOT_IN_A_NAME = /[^\p{L}\p{M}\p{N}._-]+/gu;

/** A file's name takes 255 bytes at most, and a browser adds some of its own: " (1)", ".crdownload". */
const MAX_BYTES = 200;
/** How many characters stay at the end of a name that is cut: room for " step 12". */
const END_LENGTH = 24;

const bytesIn = (text: string): number => new TextEncoder().encode(text).length;

/**
 * `name` in at most `most` bytes, of which a Chinese letter takes three and an
 * Arabic one two. It is cut in its middle: its end tells one step's file from
 * the next.
 */
function shortened(name: string, most: number): string {
  if (bytesIn(name) <= most) return name;
  const letters = [...name];
  const end = letters
    .splice(-END_LENGTH)
    .join('')
    .replace(/^[\p{M}-]+/u, '');
  const start = letters.slice(0, most);
  while (bytesIn(`${start.join('')}-${end}`) > most) start.pop();
  return `${start.join('').replace(/-+$/, '')}-${end}`;
}

/**
 * A document title as a safe suggested filename: its words as they are
 * written, in any script, with a dash for what stands between them.
 *
 * One rule for every exporter: two of them producing differently-mangled names
 * from the same title is the kind of inconsistency nobody reports but everybody
 * notices.
 */
export function exportFilename(title: string, extension: string): string {
  const safe = title
    .normalize('NFC')
    .replace(UNSEEN, '')
    .replace(NOT_IN_A_NAME, '-')
    .replace(/^-+|-+$/g, '');
  const name = shortened(safe, MAX_BYTES - bytesIn(`.${extension}`));
  return ensureExtension(name || 'Untitled', extension);
}
