import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldStepNode } from '../document/foldSequenceDocument';
import {
  foldInsertRefoldCount,
  foldPlacementNotice,
  type FoldCommitPlacement,
  type FoldPlacementNotice,
} from '../insert/foldInsertPlacement';
import { FOLD_PENDING_NODE } from '../session/foldSessionState';
import { foldPathEntries } from './foldSequencePath';
import { foldPlacementSentence, pendingTag } from './foldSequenceWords';

const t = i18n.t.bind(i18n);

/**
 * The pane's sentence for `notice`. An insert folds again as many steps as
 * come after it unless a case says otherwise, as on a path with no turn and
 * no branch below.
 */
const say = (notice: Omit<FoldPlacementNotice, 'refolds'> & { refolds?: number }) =>
  foldPlacementSentence(t, { refolds: notice.later.length, ...notice }, 'en');

/** At step 2 of 5, where the next step takes 3. */
const AT_STEP = { at: 2, total: 5, next: 3 };
/** At the flat sheet. */
const AT_SHEET = { at: 0, total: 5, next: 1 };
/** At step 5 of 5, with only a turn after it: the next step takes 6. */
const AT_LAST_STEP = { at: 5, total: 5, next: 6 };
/** At the flat sheet, with only a turn after it. */
const AT_SHEET_ONLY = { at: 0, total: 0, next: 1 };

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

  it('counts the steps an insert folds again as its refold counts them, turns and other branches too', () => {
    // Steps 3 and 4, a turn between them, and two steps on a branch under step 3.
    expect(say({ kind: 'insert', ...AT_STEP, later: [3, 4], refolds: 5 })).toBe(
      'You are at step 2 of 5: this crease goes in as step 3, and the 5 steps after it fold again on top of it.'
    );
  });

  it('names no step after the crease where only turns follow, which have no number', () => {
    expect(say({ kind: 'insert', ...AT_LAST_STEP, later: [] })).toBe(
      'You are at step 5 of 5: this crease goes in as step 6.'
    );
    expect(say({ kind: 'insert', ...AT_SHEET_ONLY, later: [] })).toBe(
      'You are at the flat sheet: this crease goes in as step 1.'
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

  it('says both ways, naming no step that is not there, where only turns follow', () => {
    expect(say({ kind: 'insertAny', ...AT_LAST_STEP, later: [] })).toBe(
      'You are at step 5 of 5: a precrease here goes in as step 6. Any other fold starts a new branch.'
    );
    expect(say({ kind: 'insertAny', ...AT_SHEET_ONLY, later: [] })).toBe(
      'You are at the flat sheet: a precrease here goes in as step 1. Any other fold starts a new branch.'
    );
  });
});

describe('the Step pane’s sentence on a path that ends in a turn', () => {
  const TURN = { kind: 'turn', axis: 'vertical' } as const;
  /** What the pane says at entry `cursor` of the path through `steps`, with `pending` being folded. */
  const sentence = (
    steps: FoldStepNode[],
    cursor: number,
    pending: FoldCommitPlacement | undefined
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
      // Insert chosen, where a precrease can go in before a next step.
      precrease: before ? 'insert' : null,
      refolds: foldInsertRefoldCount(
        document,
        before ? { status: 'insert', before } : { status: 'append' }
      ),
    });
    return notice && say(notice);
  };

  it('says the crease goes in as the next number, and no step after it that is not there', () => {
    // Steps 1 and 2, then a turn over, step 2 on screen.
    const steps = [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('t', 'b', TURN),
    ];
    expect(sentence(steps, 2, 'insert')).toBe(
      'You are at step 2 of 2: this crease goes in as step 3.'
    );
    expect(sentence(steps, 2, undefined)).toBe(
      'You are at step 2 of 2: a precrease here goes in as step 3. Any other fold starts a new branch.'
    );
    // A turn alone, at the flat sheet.
    expect(sentence([step('t', null, TURN)], 0, undefined)).toBe(
      'You are at the flat sheet: a precrease here goes in as step 1. Any other fold starts a new branch.'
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
    expect(sentence(steps, 1, 'insert')).toBe(
      'You are at step 1 of 2: this crease goes in as step 2, and the 3 steps after it fold again on top of it.'
    );
  });
});
