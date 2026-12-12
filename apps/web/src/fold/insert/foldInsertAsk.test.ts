import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { valleyAt } from '../document/foldSequence.fixtures';
import type { FoldRebaseReport } from '../document/foldRebase';
import type { FoldInsertDeletes } from '../document/foldSequenceEdits';
import type { FoldInsertUnderWay } from '../session/foldSessionInsert';
import {
  FOLD_INSERT_FAILED,
  FOLD_INSERT_REVIEW,
  foldInsertAsk,
  type FoldInsertAsking,
} from './foldInsertAsk';

const t = i18n.t.bind(i18n);

/** The steps as they are numbered once the fold is written after step 5: s6 is 7, s7 is 8. */
const NUMBERS: Readonly<Record<string, number>> = { s5: 6, s6: 7, s7: 8, s8: 9 };
const numberOf = (id: string): number | null => NUMBERS[id] ?? null;

const CLEAN: FoldRebaseReport = {
  path: { broken: null, differs: [], unchecked: [], stopsAt: null },
  offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0 },
  total: 4,
};

/** A valley fold going in after s4, the later steps s5–s8 folded again; the report as given. */
const underWay = (report: FoldRebaseReport | null): FoldInsertUnderWay => ({
  after: 's4',
  before: 's5',
  stepId: 'x',
  op: valleyAt(0.5),
  state: { generation: 1, id: 9 },
  fingerprint: 'fs1:x',
  done: 4,
  total: 4,
  nodes: new Map(),
  report,
});

const reviewing = (path: Partial<FoldRebaseReport['path']>): FoldInsertAsking => ({
  ...underWay({ ...CLEAN, path: { ...CLEAN.path, ...path } }),
  status: 'review',
});

const failing = (
  cause: 'broken' | 'refused',
  deletes: FoldInsertDeletes,
  report: FoldRebaseReport | null = null
): FoldInsertAsking => ({ ...underWay(report), status: 'failed', failure: { cause, deletes } });

const ask = (insert: FoldInsertAsking) => foldInsertAsk(t, { insert, numberOf, language: 'en' });

describe('foldInsertAsk: one ask for the tool window and the dialog (D9)', () => {
  it('titles a review, which deletes nothing, "Later steps change", its one answer Insert anyway', () => {
    expect(ask(reviewing({ differs: ['s5'] }))).toEqual({
      code: FOLD_INSERT_REVIEW,
      title: 'Later steps change',
      text: 'Step 6 folds differently with this fold.',
      commit: 'Insert anyway',
    });
  });

  it('titles a failure, where Insert anyway deletes steps, "Insertion failed": what broke, what it deletes, and Undo', () => {
    const broke: FoldRebaseReport = {
      ...CLEAN,
      path: { ...CLEAN.path, broken: { id: 's6', code: 'no_side' } },
    };
    expect(ask(failing('broken', { path: ['s6', 's7'], branches: 0, count: 2 }, broke))).toEqual({
      code: FOLD_INSERT_FAILED,
      title: 'Insertion failed',
      text: 'Step 7 no longer folds with this fold. Insert anyway deletes steps 7–8. Undo brings them back.',
      commit: 'Insert anyway',
    });
    // The last step alone.
    const last: FoldRebaseReport = {
      ...CLEAN,
      path: { ...CLEAN.path, broken: { id: 's8', code: 'no_side' } },
    };
    expect(ask(failing('broken', { path: ['s8'], branches: 0, count: 1 }, last)).text).toBe(
      'Step 9 no longer folds with this fold. Insert anyway deletes step 9. Undo brings it back.'
    );
  });

  it('says, before what it deletes, the steps that still fold but change', () => {
    const report: FoldRebaseReport = {
      ...CLEAN,
      path: { ...CLEAN.path, broken: { id: 's7', code: 'no_side' }, differs: ['s5'] },
    };
    expect(ask(failing('broken', { path: ['s7', 's8'], branches: 0, count: 2 }, report)).text).toBe(
      'Step 8 no longer folds with this fold. Step 6 folds differently with this fold. ' +
        'Insert anyway deletes steps 8–9. Undo brings them back.'
    );
  });

  it('says the branches it deletes steps of, with the path’s or alone', () => {
    const offPath: FoldRebaseReport = {
      ...CLEAN,
      offPath: { ...CLEAN.offPath, brokenBranches: 1 },
    };
    expect(ask(failing('broken', { path: [], branches: 1, count: 2 }, offPath)).text).toBe(
      'Steps on another branch change too. Insert anyway deletes steps on another branch. Undo brings them back.'
    );
    const both: FoldRebaseReport = {
      ...CLEAN,
      path: { ...CLEAN.path, broken: { id: 's6', code: 'no_side' } },
    };
    expect(ask(failing('broken', { path: ['s6', 's7'], branches: 2, count: 5 }, both)).text).toBe(
      'Step 7 no longer folds with this fold. Insert anyway deletes steps 7–8. ' +
        'Steps on 2 other branches are deleted too. Undo brings them back.'
    );
  });

  it('says, where the refold could not keep the later steps, that Insert anyway deletes them and makes the fold the last step', () => {
    expect(ask(failing('refused', { path: ['s5', 's6', 's7'], branches: 0, count: 3 }))).toEqual({
      code: FOLD_INSERT_FAILED,
      title: 'Insertion failed',
      text:
        'The later steps can’t be kept with this fold in place. ' +
        'Insert anyway deletes steps 6–8 and makes this fold the last step. Undo brings them back.',
      commit: 'Insert anyway',
    });
  });
});
