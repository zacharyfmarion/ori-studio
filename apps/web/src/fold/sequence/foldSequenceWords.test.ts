import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldStepNode } from '../document/foldSequenceDocument';
import {
  foldInsertRefoldCount,
  foldPlacementNotice,
  type FoldPlacement,
  type FoldPlacementNotice,
} from '../insert/foldInsertPlacement';
import { FOLD_PENDING_NODE } from '../session/foldSessionState';
import { foldPathEntries } from './foldSequencePath';
import { foldPlacementSentence, pendingBadge, pendingTag } from './foldSequenceWords';

const t = i18n.t.bind(i18n);

/**
 * The pane's sentence for an insert. It folds again as many steps as come
 * after it unless a case says otherwise, as on a path with no turn and no
 * branch below.
 */
const sayInsert = (
  notice: Omit<Extract<FoldPlacementNotice, { kind: 'insert' }>, 'kind' | 'refolds'> & {
    refolds?: number;
  }
) => foldPlacementSentence(t, { kind: 'insert', refolds: notice.later.length, ...notice });

/** At step 2 of 5, where the next step takes 3. */
const AT_STEP = { at: 2, total: 5, next: 3 };
/** At the flat sheet. */
const AT_SHEET = { at: 0, total: 5, next: 1 };
/** At step 5 of 5, with only a turn after it: the next step takes 6. */
const AT_LAST_STEP = { at: 5, total: 5, next: 6 };
/** At the flat sheet, with only a turn after it. */
const AT_SHEET_ONLY = { at: 0, total: 0, next: 1 };

describe('pendingTag', () => {
  it('names where the step being folded goes once committed: never a new branch (D7)', () => {
    expect(pendingTag(t, 'append')).toBe('Next');
    expect(pendingTag(t, 'insert')).toBe('Insert');
    // A step rebuilt in place replaces its own: it is the next step there.
    expect(pendingTag(t, null)).toBe('Next');
    expect(pendingTag(t, 'replace')).toBe('Next');
  });
});

describe('pendingBadge', () => {
  it('says Blocked for a step that cannot be made as asked, or where it is asked, else Preview', () => {
    expect(pendingBadge(t, false)).toBe('Preview');
    expect(pendingBadge(t, true)).toBe('Blocked');
  });
});

describe('foldPlacementSentence', () => {
  it('says where an inserted crease goes, and how many steps fold again on it', () => {
    expect(sayInsert({ ...AT_STEP, later: [3, 4, 5] })).toBe(
      'You are at step 2 of 5: this crease goes in as step 3, and the 3 steps after it fold again on top of it.'
    );
    expect(sayInsert({ ...AT_STEP, later: [3] })).toBe(
      'You are at step 2 of 5: this crease goes in as step 3, and the step after it folds again on top of it.'
    );
    expect(sayInsert({ ...AT_SHEET, later: [1, 2, 3, 4, 5] })).toBe(
      'You are at the flat sheet: this crease goes in as step 1, and the 5 steps after it fold again on top of it.'
    );
    expect(sayInsert({ ...AT_SHEET, later: [1] })).toBe(
      'You are at the flat sheet: this crease goes in as step 1, and the step after it folds again on top of it.'
    );
  });

  it('counts the steps an insert folds again as its refold counts them, turns and other branches too', () => {
    // Steps 3 and 4, a turn between them, and two steps on a branch under step 3.
    expect(sayInsert({ ...AT_STEP, later: [3, 4], refolds: 5 })).toBe(
      'You are at step 2 of 5: this crease goes in as step 3, and the 5 steps after it fold again on top of it.'
    );
  });

  it('names a repeat of precreases by its creases: they go in as one step (D7)', () => {
    const repeat = (notice: Parameters<typeof sayInsert>[0]) =>
      sayInsert({ ...notice, repeat: true });
    expect(repeat({ ...AT_STEP, later: [3, 4, 5] })).toBe(
      'You are at step 2 of 5: these creases go in as step 3, and the 3 steps after it fold again on top of them.'
    );
    expect(repeat({ ...AT_STEP, later: [3] })).toBe(
      'You are at step 2 of 5: these creases go in as step 3, and the step after it folds again on top of them.'
    );
    expect(repeat({ ...AT_SHEET, later: [1, 2] })).toBe(
      'You are at the flat sheet: these creases go in as step 1, and the 2 steps after it fold again on top of them.'
    );
    expect(repeat({ ...AT_LAST_STEP, later: [] })).toBe(
      'You are at step 5 of 5: these creases go in as step 6.'
    );
    expect(repeat({ ...AT_SHEET_ONLY, later: [] })).toBe(
      'You are at the flat sheet: these creases go in as step 1.'
    );
  });

  it('names no step after the crease where only turns follow, which have no number', () => {
    expect(sayInsert({ ...AT_LAST_STEP, later: [] })).toBe(
      'You are at step 5 of 5: this crease goes in as step 6.'
    );
    expect(sayInsert({ ...AT_SHEET_ONLY, later: [] })).toBe(
      'You are at the flat sheet: this crease goes in as step 1.'
    );
  });

  it('says where a precrease goes with no fold in hand, and that other folds are made at the last step', () => {
    expect(foldPlacementSentence(t, { kind: 'precrease', ...AT_STEP, later: [3, 4, 5] })).toBe(
      'You are at step 2 of 5: a precrease here goes in before step 3. Other folds are made at the last step.'
    );
    expect(
      foldPlacementSentence(t, { kind: 'precrease', ...AT_SHEET, later: [1, 2, 3, 4, 5] })
    ).toBe(
      'You are at the flat sheet: a precrease here goes in before step 1. Other folds are made at the last step.'
    );
  });

  it('names no step that is not there, where only turns follow', () => {
    expect(foldPlacementSentence(t, { kind: 'precrease', ...AT_LAST_STEP, later: [] })).toBe(
      'You are at step 5 of 5: a precrease here goes in as step 6. Other folds are made at the last step.'
    );
    expect(foldPlacementSentence(t, { kind: 'precrease', ...AT_SHEET_ONLY, later: [] })).toBe(
      'You are at the flat sheet: a precrease here goes in as step 1. Other folds are made at the last step.'
    );
  });

  it('says why the step in hand cannot be made here, in the tool window’s words, and never a branch', () => {
    const blocked = (reason: 'not_insertable' | 'locked' | 'read_only', repeat = false) =>
      foldPlacementSentence(t, { kind: 'blocked', ...AT_STEP, reason, repeat });
    expect(blocked('not_insertable')).toBe(
      'Only a precrease can go in part way through. Go to the last step to make this fold.'
    );
    expect(blocked('not_insertable', true)).toBe(
      'Only a repeat of precreases can go in part way through. Go to the last step to repeat these steps.'
    );
    expect(blocked('locked')).toBe(
      'A later step is from a newer Ori Studio, so nothing can go in before it.'
    );
    expect(blocked('read_only')).toContain('newer Ori Studio');
    for (const reason of ['not_insertable', 'locked', 'read_only'] as const)
      expect(blocked(reason)).not.toContain('branch');
  });
});

describe('the Step pane’s sentence on a path that ends in a turn', () => {
  const TURN = { kind: 'turn', axis: 'vertical' } as const;
  /** What the pane says at entry `cursor` of the path through `steps`, with `pending` being folded. */
  const sentence = (steps: FoldStepNode[], cursor: number, pending: FoldPlacement | undefined) => {
    const document = sequenceOf(steps);
    const entries = foldPathEntries(
      document,
      steps.map((each) => each.id),
      FOLD_PENDING_NODE,
      new Map(),
      FOLD_PENDING_NODE
    );
    const before = entries[cursor + 1]?.id;
    const notice = foldPlacementNotice({
      entries,
      cursor,
      pending,
      // A precrease goes in before a next step; at the tip, it is appended.
      precrease: { placement: before ? 'insert' : 'append' },
      refolds: foldInsertRefoldCount(
        document,
        before ? { status: 'insert', before } : { status: 'append' }
      ),
    });
    return notice && foldPlacementSentence(t, notice);
  };

  it('says the crease goes in as the next number, and no step after it that is not there', () => {
    // Steps 1 and 2, then a turn over, step 2 on screen.
    const steps = [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('t', 'b', TURN),
    ];
    expect(sentence(steps, 2, { placement: 'insert' })).toBe(
      'You are at step 2 of 2: this crease goes in as step 3.'
    );
    expect(sentence(steps, 2, undefined)).toBe(
      'You are at step 2 of 2: a precrease here goes in as step 3. Other folds are made at the last step.'
    );
    // A turn alone, at the flat sheet.
    expect(sentence([step('t', null, TURN)], 0, undefined)).toBe(
      'You are at the flat sheet: a precrease here goes in as step 1. Other folds are made at the last step.'
    );
  });

  it('counts every step that folds again, the turns among them, as the refold counts them', () => {
    // Step 1, a turn, step 2, a turn: step 1 on screen, and the three steps after it fold again.
    const steps = [
      step('a', null, valleyAt(0.5)),
      step('t', 'a', TURN),
      step('b', 't', valleyAt(0.25)),
      step('u', 'b', TURN),
    ];
    expect(sentence(steps, 1, { placement: 'insert' })).toBe(
      'You are at step 1 of 2: this crease goes in as step 2, and the 3 steps after it fold again on top of it.'
    );
  });
});
