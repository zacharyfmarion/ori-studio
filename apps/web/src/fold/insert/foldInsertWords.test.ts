import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { FoldRebaseReport } from '../document/foldRebase';
import {
  foldInsertAnywayLabel,
  foldInsertReviewSentences,
  foldInsertReviewText,
  foldNotAtTipHint,
  foldRefoldingLabel,
  foldRepeatNotAtTipHint,
  foldToolNotAtTipHint,
} from './foldInsertWords';

const t = i18n.t.bind(i18n);

// The steps as they are numbered once the insert is written; `turn` has no number.
const NUMBERS: Readonly<Record<string, number>> = { s9: 9, s10: 10, s12: 12, s14: 14, s30: 30 };
const numberOf = (id: string): number | null => NUMBERS[id] ?? null;

const CLEAN: FoldRebaseReport = {
  path: { broken: null, differs: [], stopsAt: null },
  offPath: { brokenBranches: 0, differsBranches: 0 },
  total: 19,
};

function said(
  path: Partial<FoldRebaseReport['path']> = {},
  offPath: Partial<FoldRebaseReport['offPath']> = {}
): string[] {
  return foldInsertReviewSentences(t, {
    report: {
      ...CLEAN,
      path: { ...CLEAN.path, ...path },
      offPath: { ...CLEAN.offPath, ...offPath },
    },
    numberOf,
    language: 'en',
  });
}

describe('the words of an insert', () => {
  it('labels the commit button while the later steps fold again, and in review', () => {
    expect(foldRefoldingLabel(t, 3, 19)).toBe('Refolding 3 of 19');
    expect(foldRefoldingLabel(t, 120, 480)).toBe('Refolding 120 of 480');
    expect(foldInsertAnywayLabel(t)).toBe('Insert anyway');
  });

  it('says nothing when every later step folds as it did', () => {
    expect(said()).toEqual([]);
  });

  it('says which step no longer folds, and how many after it cannot be shown', () => {
    const broken = (after: number) => said({ broken: { id: 's14', code: 'no_side', after } });
    expect(broken(8)).toEqual([
      'Step 14 no longer folds with this crease. The 8 steps after it can’t be shown.',
    ]);
    expect(broken(1)).toEqual([
      'Step 14 no longer folds with this crease. The step after it can’t be shown.',
    ]);
    // None after it: the second sentence goes.
    expect(broken(0)).toEqual(['Step 14 no longer folds with this crease.']);
  });

  it('lists the steps that fold differently, as runs, or names the one', () => {
    expect(said({ differs: ['s9', 's10'] })).toEqual([
      'Steps 9–10 fold differently with this crease.',
    ]);
    expect(said({ differs: ['s12', 's9'] })).toEqual([
      'Steps 9 and 12 fold differently with this crease.',
    ]);
    expect(said({ differs: ['s9'] })).toEqual(['Step 9 folds differently with this crease.']);
    // A turn has no number to name.
    expect(said({ differs: ['turn', 's9'] })).toEqual([
      'Step 9 folds differently with this crease.',
    ]);
    expect(said({ differs: ['turn'] })).toEqual([]);
  });

  it('says where the crease stops, at an Import CP', () => {
    expect(said({ stopsAt: 's30' })).toEqual([
      'The crease stops at step 30, which imports a crease pattern.',
    ]);
  });

  it('counts the other branches that change, never more than do', () => {
    expect(said({}, { brokenBranches: 2 })).toEqual(['Steps on 2 other branches change too.']);
    expect(said({}, { differsBranches: 1 })).toEqual(['Steps on another branch change too.']);
    // One branch can hold a step that breaks and one that differs.
    expect(said({}, { brokenBranches: 1, differsBranches: 2 })).toEqual([
      'Steps on 2 other branches change too.',
    ]);
  });

  it('says each in order: the break, the differences, the stop, the other branches', () => {
    expect(
      said(
        { broken: { id: 's14', code: 'no_side', after: 2 }, differs: ['s9'], stopsAt: 's30' },
        { differsBranches: 3 }
      )
    ).toEqual([
      'Step 14 no longer folds with this crease. The 2 steps after it can’t be shown.',
      'Step 9 folds differently with this crease.',
      'The crease stops at step 30, which imports a crease pattern.',
      'Steps on 3 other branches change too.',
    ]);
  });

  it('names a repeat of precreases by its creases, in each sentence that names the crease (D7)', () => {
    const repeat = foldInsertReviewSentences(t, {
      report: {
        ...CLEAN,
        path: {
          broken: { id: 's14', code: 'repeat_unsupported', after: 2 },
          differs: ['s9', 's10'],
          stopsAt: 's30',
        },
      },
      numberOf,
      language: 'en',
      repeat: true,
    });
    expect(repeat).toEqual([
      'Step 14 no longer folds with these creases. The 2 steps after it can’t be shown.',
      'Steps 9–10 fold differently with these creases.',
      'The creases stop at step 30, which imports a crease pattern.',
    ]);
    const one = (path: Partial<FoldRebaseReport['path']>) =>
      foldInsertReviewSentences(t, {
        report: { ...CLEAN, path: { ...CLEAN.path, ...path } },
        numberOf,
        language: 'en',
        repeat: true,
      });
    expect(one({ broken: { id: 's14', code: 'no_side', after: 1 } })).toEqual([
      'Step 14 no longer folds with these creases. The step after it can’t be shown.',
    ]);
    expect(one({ broken: { id: 's14', code: 'no_side', after: 0 } })).toEqual([
      'Step 14 no longer folds with these creases.',
    ]);
    expect(one({ differs: ['s9'] })).toEqual(['Step 9 folds differently with these creases.']);
  });

  it('says why a tool is not offered away from the tip: one held for a step that never goes in, and Repeat with no precrease to repeat (D7)', () => {
    expect(foldToolNotAtTipHint(t, 'rotate', true)).toBe(foldNotAtTipHint(t));
    expect(foldToolNotAtTipHint(t, 'collapse', false)).toBe(foldNotAtTipHint(t));
    expect(foldToolNotAtTipHint(t, 'repeat', false)).toBe(foldRepeatNotAtTipHint(t));
    expect(foldRepeatNotAtTipHint(t)).toBe(
      'Only a repeat of precreases can go in part way through, and no precrease comes before this step. Go to the last step to repeat steps.'
    );
    // Offered: a fold's tool, whose kind control can make a precrease, and Repeat with a precrease before.
    expect(foldToolNotAtTipHint(t, 'repeat', true)).toBeNull();
    expect(foldToolNotAtTipHint(t, 'valley', false)).toBeNull();
    expect(foldToolNotAtTipHint(t, 'precrease', false)).toBeNull();
  });

  it('sets the sentences side by side for the window’s notice, as the language sets two sentences', () => {
    const report: FoldRebaseReport = {
      ...CLEAN,
      path: { broken: null, differs: ['s9'], stopsAt: 's30' },
    };
    expect(foldInsertReviewText(t, { report, numberOf, language: 'en' })).toBe(
      'Step 9 folds differently with this crease. The crease stops at step 30, which imports a crease pattern.'
    );
    // One sentence is said alone; none is nothing.
    expect(
      foldInsertReviewText(t, {
        report: { ...CLEAN, path: { ...CLEAN.path, differs: ['s9'] } },
        numberOf,
        language: 'en',
      })
    ).toBe('Step 9 folds differently with this crease.');
    expect(foldInsertReviewText(t, { report: CLEAN, numberOf, language: 'en' })).toBe('');
    // A language that sets no space between sentences says so in its catalog: the join is a key of its own.
    i18n.addResourceBundle('ja', 'tools', { fold: { insert: { then: '{{said}}{{next}}' } } }, true);
    const ja = i18n.getFixedT('ja');
    const [first, second] = foldInsertReviewSentences(ja, { report, numberOf, language: 'ja' });
    expect(foldInsertReviewText(ja, { report, numberOf, language: 'ja' })).toBe(
      `${first}${second}`
    );
  });
});
