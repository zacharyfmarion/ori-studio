# Fold path digests: hash each step once

## Goal

In a large sequence, each Fold commit, delete, undo or redo freezes the page
until the work is done. A user's file has 346 steps and 81 Import CP steps.
Each of those Import CP steps stores its crease pattern and a layer order of
up to 341 KB. On that file every edit froze the main thread for 6.7 s on an
M-series Mac and about 18 s on the user's laptop, where Chrome showed "Page
Unresponsive". Commits should cost the new step, not the whole history, and
every `fh1` must stay exactly as it is spelled today, because files store it
(a Diagram link's `path`, an import's and a Repeat's `source`).

## Approach

The cause is `foldPathDigest`. A step's `fh1` is `keyDigest` over the paper's
key followed by each step key from the sheet down to that step. Every replay
starts by digesting every step from scratch, so one replay hashes
Σ(steps × depth × key size). That is 425M characters for the user's file, and
93% of it is Import CP keys hashed again for every step below them.

- `keyDigest` is a streaming hash: two FNV-1a streams fed one key at a time.
  Expose that stream (`KeyDigestStream`, `KEY_DIGEST_EMPTY`, `keyDigestAfter`,
  `keyDigestOf`), so a digest can carry on from an earlier one. `keyDigest`
  becomes a loop over the stream with the same output. The inner loop keeps
  its two words in locals rather than in a closure's captured variables,
  which Chrome runs about 10× faster. Every caller gets that speed-up with
  values unchanged.
- `foldPathDigest` continues the stream from the parent's state instead of
  starting at the sheet. Two memos make that cheap: the sheet's state per
  paper object, and each node's state per node object. The node's memo is
  valid only while its parent's state is the same object it was built from.
  An ancestor rewritten in place (an import's or a Repeat's refresh, a rebuilt
  return, a new paper), or a node digested along a different path, therefore
  hashes again rather than reusing a stale state. Documents never mutate nodes
  or papers, and the memos are weak, so they go with their documents.
- Callers need no change. The replay, `foldProgressStillValid`,
  `foldLandedAhead`, the Diagram's link status and the Repeat controls all go
  through `foldPathDigest`, so every one of them goes from re-hashing the whole
  path to O(depth) map lookups, plus the hashing of new steps.

## Affected Areas

- `apps/web/src/lib/keyDigest.ts`: the stream, and the faster inner loop.
- `apps/web/src/fold/document/foldDigest.ts`: the chained, memoised `fh1`.
- Tests: `lib/keyDigest.test.ts` (new) and `fold/document/foldDigest.test.ts`.

## Checklist

- [x] Pin today's `keyDigest` and `fh1` values before changing anything
- [x] Streaming `keyDigest`, same output, inner loop on locals
- [x] Chained, memoised `foldPathDigest`
- [x] Tests: values unchanged; chained equals whole-path for every node of a
      branching tree; an ancestor rewritten in place or a new paper re-hashes;
      each step's key is hashed once however many paths run through it
- [x] Before/after on the user's file: digest passes, entering Fold, Rotate,
      undo, redo
- [x] Lint, typecheck, relevant tests
- [x] Draft PR with the perf results
