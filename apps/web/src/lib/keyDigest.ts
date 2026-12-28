/**
 * 64 bits over a sequence of string keys, as two FNV-1a streams with different
 * bases and primes, prefixed with the caller's name for the algorithm.
 *
 * The crease fingerprints that are written into project files share it: a
 * folded figure's source (`foldedSourceFingerprint`, `cs1:`) and a References
 * plan's sheet (`sheetFingerprint`, `ps1:`). They differ in which creases they
 * take and how each is spelled; the digest over the result is one function.
 *
 * Two streams rather than one because a single 32-bit word leaves a 2^-32
 * chance that an edit reads as "unchanged", and the cost of that is a stale
 * answer that never says so. Consumed incrementally rather than over a joined
 * string, so it never materialises megabyte-scale text. A separator follows
 * each key, or `["ab", "c"]` and `["a", "bc"]` would be the same byte stream.
 *
 * The streams part way through are a value of their own (`KeyDigestStream`),
 * so a digest of keys that extend an earlier digest's carries on from it
 * rather than hashing the earlier keys again: a Fold path's `fh1` from its
 * parent's.
 *
 * The prefix names the algorithm in the value itself, so a stored value can be
 * told apart from one a later build would produce.
 */

/** Both streams after some keys: where the next key carries on from. */
export interface KeyDigestStream {
  readonly h1: number;
  readonly h2: number;
}

/** The streams before any key. */
export const KEY_DIGEST_EMPTY: KeyDigestStream = { h1: 0x811c9dc5, h2: 0x9dc5811c };

const SEPARATOR = 0x3b;

/** The streams after `key` and the separator that follows it. */
export function keyDigestAfter(stream: KeyDigestStream, key: string): KeyDigestStream {
  // Locals, not variables a closure captures: Chrome runs the loop about ten times faster.
  let { h1, h2 } = stream;
  for (let i = 0; i < key.length; i += 1) {
    const code = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ code, 0x85ebca6b);
  }
  h1 = Math.imul(h1 ^ SEPARATOR, 0x01000193);
  h2 = Math.imul(h2 ^ SEPARATOR, 0x85ebca6b);
  return { h1, h2 };
}

const hex = (h: number) => (h >>> 0).toString(16).padStart(8, '0');

/** The digest the streams stand at, under the caller's `prefix`. */
export function keyDigestOf(stream: KeyDigestStream, prefix: string): string {
  return `${prefix}${hex(stream.h1)}${hex(stream.h2)}`;
}

export function keyDigest(keys: Iterable<string>, prefix: string): string {
  let stream = KEY_DIGEST_EMPTY;
  for (const key of keys) stream = keyDigestAfter(stream, key);
  return keyDigestOf(stream, prefix);
}
