import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldOp, FoldStepNode } from '../document/foldSequenceDocument';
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

type FoldInsertNotice = Extract<FoldPlacementNotice, { kind: 'insert' }>;

/**
 * The pane's sentence for an insert, of a crease unless a case says
 * otherwise. It folds again as many steps as come after it unless a case
 * says otherwise, as on a path with no turn and no branch below.
 */
const sayInsert = (
  notice: Omit<FoldInsertNotice, 'kind' | 'refolds' | 'subject' | 'numbered'> &
    Partial<Pick<FoldInsertNotice, 'refolds' | 'subject' | 'numbered'>>
) =>
  foldPlacementSentence(t, {
    kind: 'insert',
    refolds: notice.later.length,
    subject: 'crease',
    numbered: true,
    ...notice,
  });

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

  it('names a repeat of precreases by its creases: they go in as one step', () => {
    const repeat = (notice: Parameters<typeof sayInsert>[0]) =>
      sayInsert({ ...notice, subject: 'creases' });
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

  it('names a fold as a fold, and any other numbered step as a step (D8)', () => {
    const fold = (notice: Parameters<typeof sayInsert>[0]) =>
      sayInsert({ ...notice, subject: 'fold' });
    expect(fold({ ...AT_STEP, later: [3, 4, 5] })).toBe(
      'You are at step 2 of 5: this fold goes in as step 3, and the 3 steps after it fold again on top of it.'
    );
    expect(fold({ ...AT_SHEET, later: [1] })).toBe(
      'You are at the flat sheet: this fold goes in as step 1, and the step after it folds again on top of it.'
    );
    expect(fold({ ...AT_LAST_STEP, later: [] })).toBe(
      'You are at step 5 of 5: this fold goes in as step 6.'
    );
    const other = (notice: Parameters<typeof sayInsert>[0]) =>
      sayInsert({ ...notice, subject: 'step' });
    expect(other({ ...AT_STEP, later: [3, 4, 5] })).toBe(
      'You are at step 2 of 5: this step goes in as step 3, and the 3 steps after it fold again on top of it.'
    );
    expect(other({ ...AT_SHEET_ONLY, later: [] })).toBe(
      'You are at the flat sheet: this step goes in as step 1.'
    );
  });

  it('puts a turn in before the next step: it takes no number (D8)', () => {
    const turn = (notice: Parameters<typeof sayInsert>[0]) =>
      sayInsert({ ...notice, subject: 'step', numbered: false });
    expect(turn({ ...AT_STEP, later: [3, 4, 5] })).toBe(
      'You are at step 2 of 5: this turn goes in before the next step, and the 3 steps after it fold again.'
    );
    expect(turn({ ...AT_SHEET, later: [1] })).toBe(
      'You are at the flat sheet: this turn goes in before the next step, and the step after it folds again.'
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

  it('says a step made here goes in before the next one, with no step in hand (D8)', () => {
    expect(foldPlacementSentence(t, { kind: 'next', ...AT_STEP, later: [3, 4, 5] })).toBe(
      'You are at step 2 of 5: a step made here goes in before the next one, and the steps after it fold again on top of it.'
    );
    expect(foldPlacementSentence(t, { kind: 'next', ...AT_SHEET, later: [1, 2, 3, 4, 5] })).toBe(
      'You are at the flat sheet: a step made here goes in before the next one, and the steps after it fold again on top of it.'
    );
  });

  it('says why nothing can be made here, in the tool window’s words, and never a branch', () => {
    const blocked = (reason: 'locked' | 'read_only') =>
      foldPlacementSentence(t, { kind: 'blocked', ...AT_STEP, reason });
    expect(blocked('locked')).toBe(
      'A later step is from a newer Ori Studio, so nothing can go in before it.'
    );
    expect(blocked('read_only')).toContain('newer Ori Studio');
    for (const reason of ['locked', 'read_only'] as const)
      expect(blocked(reason)).not.toContain('branch');
  });
});

describe('the Step pane’s sentence on a path that ends in a turn', () => {
  const TURN = { kind: 'turn', axis: 'vertical' } as const;
  const PRECREASE = { kind: 'precrease' } as const;
  /** What the pane says at entry `cursor` of the path through `steps`, with `pending` being folded. */
  const sentence = (
    steps: FoldStepNode[],
    cursor: number,
    pending: FoldPlacement | undefined,
    op: Pick<FoldOp, 'kind'> = PRECREASE
  ) => {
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
      op,
      // A step goes in before a next step; at the tip, it is appended.
      here: { placement: before ? 'insert' : 'append' },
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
      'You are at step 2 of 2: a step made here goes in before the next one, and the steps after it fold again on top of it.'
    );
    // A turn alone, at the flat sheet.
    expect(sentence([step('t', null, TURN)], 0, undefined)).toBe(
      'You are at the flat sheet: a step made here goes in before the next one, and the steps after it fold again on top of it.'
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
    // A valley says the same of itself.
    expect(sentence(steps, 1, { placement: 'insert' }, { kind: 'valley' })).toBe(
      'You are at step 1 of 2: this fold goes in as step 2, and the 3 steps after it fold again on top of it.'
    );
  });
});
