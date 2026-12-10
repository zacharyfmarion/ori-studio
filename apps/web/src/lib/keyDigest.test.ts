import { describe, expect, it } from 'vitest';

import { KEY_DIGEST_EMPTY, keyDigest, keyDigestAfter, keyDigestOf } from './keyDigest';

describe('keyDigest', () => {
  // Project files store these digests (crease fingerprints, Fold paths), so a value may never change.
  it('spells every digest as it always has', () => {
    expect(keyDigest([], 'p:')).toBe('p:811c9dc59dc5811c');
    expect(keyDigest([''], 'p:')).toBe('p:3e0cb6da9b42c14d');
    expect(keyDigest(['ab', 'c'], 'p:')).toBe('p:b99146e1bbb9e90a');
    expect(keyDigest(['90°', 'Fold in half…', '🦊 fox'], 'cs1:')).toBe('cs1:dc55e19dfc2956ae');
    expect(keyDigest(['x'.repeat(100_000), 'yyy'], 'fh1:')).toBe('fh1:973d1260b24fe16b');
  });

  it('separates its keys, so the same characters split another way digest differently', () => {
    expect(keyDigest(['a', 'bc'], 'p:')).toBe('p:9997b85ba985c838');
    expect(keyDigest(['a', 'bc'], 'p:')).not.toBe(keyDigest(['ab', 'c'], 'p:'));
  });

  it('carries on from where an earlier digest stopped', () => {
    const keys = ['paper', 'first step', '', 'second step'];
    let stream = KEY_DIGEST_EMPTY;
    for (const key of keys) stream = keyDigestAfter(stream, key);
    expect(keyDigestOf(stream, 'p:')).toBe(keyDigest(keys, 'p:'));
    // Part way along, the streams stand at the digest of the keys so far.
    const paper = keyDigestAfter(KEY_DIGEST_EMPTY, 'paper');
    expect(keyDigestOf(paper, 'p:')).toBe(keyDigest(['paper'], 'p:'));
    expect(keyDigestOf(KEY_DIGEST_EMPTY, 'p:')).toBe(keyDigest([], 'p:'));
  });
});
