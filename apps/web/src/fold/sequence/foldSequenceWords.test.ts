import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { FoldPlacementNotice } from '../insert/foldInsertPlacement';
import { foldPlacementSentence, pendingTag } from './foldSequenceWords';

const t = i18n.t.bind(i18n);

const say = (notice: FoldPlacementNotice) => foldPlacementSentence(t, notice, 'en');

/** At step 2 of 5, where the next step takes 3. */
const AT_STEP = { at: 2, total: 5, next: 3 };
/** At the flat sheet. */
const AT_SHEET = { at: 0, total: 5, next: 1 };

describe('pendingTag', () => {
  it('names where the step being folded goes once committed', () => {
    expect(pendingTag(t, 'append')).toBe('Next');
    expect(pendingTag(t, 'insert')).toBe('Insert');
    expect(pendingTag(t, 'branch')).toBe('New branch');
    // A step rebuilt in place replaces its own: it is the next step there.
    expect(pendingTag(t, null)).toBe('Next');
    expect(pendingTag(t, 'replace')).toBe('Next');
  });
});

describe('foldPlacementSentence', () => {
  it('says where an inserted crease goes, and how many steps fold again on it', () => {
    expect(say({ kind: 'insert', ...AT_STEP, later: [3, 4, 5] })).toBe(
      'You are at step 2 of 5: this crease goes in as step 3, and the 3 steps after it fold again on top of it.'
    );
    expect(say({ kind: 'insert', ...AT_STEP, later: [3] })).toBe(
      'You are at step 2 of 5: this crease goes in as step 3, and the step after it folds again on top of it.'
    );
    expect(say({ kind: 'insert', ...AT_SHEET, later: [1, 2, 3, 4, 5] })).toBe(
      'You are at the flat sheet: this crease goes in as step 1, and the 5 steps after it fold again on top of it.'
    );
    expect(say({ kind: 'insert', ...AT_SHEET, later: [1] })).toBe(
      'You are at the flat sheet: this crease goes in as step 1, and the step after it folds again on top of it.'
    );
  });

  it('counts a turn after the insert, which has no number, as the step that folds again', () => {
    expect(say({ kind: 'insert', ...AT_STEP, later: [] })).toBe(
      'You are at step 2 of 5: this crease goes in as step 3, and the step after it folds again on top of it.'
    );
  });

  it('says a new branch as before, then the steps it leaves where they are', () => {
    expect(say({ kind: 'branch', ...AT_STEP, later: [3, 4, 5] })).toBe(
      'You are at step 2 of 5: folding here starts a new branch. Steps 3–5 stay on the branch they are on.'
    );
    expect(say({ kind: 'branch', ...AT_STEP, later: [3, 5] })).toBe(
      'You are at step 2 of 5: folding here starts a new branch. Steps 3 and 5 stay on the branch they are on.'
    );
    expect(say({ kind: 'branch', ...AT_STEP, later: [3] })).toBe(
      'You are at step 2 of 5: folding here starts a new branch. Step 3 stays on the branch it is on.'
    );
    expect(say({ kind: 'branch', ...AT_SHEET, later: [1, 2, 3, 4, 5] })).toBe(
      'You are at the flat sheet: folding here starts a new branch. Steps 1–5 stay on the branch they are on.'
    );
  });

  it('says only what it said before Insert where nothing can go in', () => {
    expect(say({ kind: 'branch', ...AT_STEP, later: [] })).toBe(
      'You are at step 2 of 5: folding here starts a new branch.'
    );
    expect(say({ kind: 'branch', ...AT_SHEET, later: [] })).toBe(
      'You are at the flat sheet: folding here starts a new branch.'
    );
  });

  it('says both ways with no fold in hand, where a precrease could go in', () => {
    expect(say({ kind: 'insertAny', ...AT_STEP, later: [3, 4, 5] })).toBe(
      'You are at step 2 of 5: a precrease here goes in before step 3. Any other fold starts a new branch.'
    );
    expect(say({ kind: 'insertAny', ...AT_SHEET, later: [1, 2, 3, 4, 5] })).toBe(
      'You are at the flat sheet: a precrease here goes in before step 1. Any other fold starts a new branch.'
    );
  });
});
