import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import {
  FOLD_INSERT_IDLE,
  type FoldInsertOutcome,
  type FoldInsertPhase,
  type FoldInsertProgress,
} from '../../fold/session/foldSessionInsert';

/**
 * The Fold events' shapes as the owner reads them in PostHog: enums and
 * buckets only, each property name meaning one thing across the project.
 */

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const {
  foldInsertEndedOf,
  foldInsertOpKind,
  foldInsertReportKind,
  foldOpKindName,
  trackFoldChoiceOffered,
  trackFoldInsertEnded,
  trackFoldLineRetried,
  trackFoldMarkAdded,
  trackFoldOrderResolved,
  trackFoldOrdersSearched,
  trackFoldRefused,
  trackFoldRepeatRebuilt,
  trackFoldSheetChanged,
} = await import('../trackFold');
const { trackFoldCpImported } = await import('../trackFoldIo');

beforeEach(() => {
  runtime.track.mockClear();
});

it('names the choice offered as `choice_kind`, never the bare `kind` other events already use', () => {
  trackFoldChoiceOffered('placement', 12);
  expect(runtime.track).toHaveBeenCalledWith('fold choice offered', {
    choice_kind: 'placement',
    count_bucket: '>8',
  });
});

describe('trackFoldRefused', () => {
  it('sends a canvas tool’s refusal as its code alone', () => {
    trackFoldRefused('layer_order');
    expect(runtime.track).toHaveBeenCalledWith('fold refused', { code: 'layer_order' });
  });

  it('names a Repeat’s refusal by its op, since the steps it mirrors refuse in the tools’ codes', () => {
    trackFoldRefused('repeat_axis', 'repeat');
    expect(runtime.track).toHaveBeenCalledWith('fold refused', {
      code: 'repeat_axis',
      op_kind: 'repeat',
    });
  });

  it('says the paper a Repeat’s refusal would have folded, as its step added says it', () => {
    trackFoldRefused('repeat_material', 'repeat', '3d');
    expect(runtime.track).toHaveBeenLastCalledWith('fold refused', {
      code: 'repeat_material',
      op_kind: 'repeat',
      repeat_paper: '3d',
    });
    trackFoldRefused('fold_sweeps_through_paper', 'repeat', 'flat');
    expect(runtime.track).toHaveBeenLastCalledWith('fold refused', {
      code: 'fold_sweeps_through_paper',
      op_kind: 'repeat',
      repeat_paper: 'flat',
    });
  });
});

it('sends a refused line tried again as the tool in hand and the refusal’s code, nothing of where it was clicked', () => {
  trackFoldLineRetried('inside-reverse', 'fold_paper_held');
  expect(runtime.track).toHaveBeenCalledExactlyOnceWith('fold line retried', {
    tool: 'inside-reverse',
    code: 'fold_paper_held',
  });
});

it('spells a cancelled order review as every other event does', () => {
  trackFoldOrderResolved('canceled', 'tool', 3);
  expect(runtime.track).toHaveBeenCalledWith('fold order resolved', {
    result: 'cancelled',
    source: 'tool',
    count_bucket: '<=3',
  });
});

it('says how an order accepted on the canvas was chosen, and nothing of it otherwise', () => {
  trackFoldOrderResolved('accepted', 'tool', 2000, 'dialog');
  expect(runtime.track).toHaveBeenLastCalledWith('fold order resolved', {
    result: 'accepted',
    source: 'tool',
    count_bucket: '>8',
    via: 'dialog',
  });
  // From Collapse's own window, which listed one order and asked nothing.
  trackFoldOrderResolved('accepted', 'tool', 1, 'window');
  expect(runtime.track).toHaveBeenLastCalledWith('fold order resolved', {
    result: 'accepted',
    source: 'tool',
    count_bucket: '<=2',
    via: 'window',
  });
  trackFoldOrderResolved('accepted', 'cp', 2);
  expect(runtime.track).toHaveBeenLastCalledWith('fold order resolved', {
    result: 'accepted',
    source: 'cp',
    count_bucket: '<=2',
  });
});

it('says how a press of Find more orders ended and whether it found more, never which orders', () => {
  trackFoldOrdersSearched('exhausted', false, 1);
  expect(runtime.track).toHaveBeenLastCalledWith('fold orders searched', {
    result: 'exhausted',
    found: 'none',
    count_bucket: '<=2',
  });
  trackFoldOrdersSearched('stopped', true, 9);
  expect(runtime.track).toHaveBeenLastCalledWith('fold orders searched', {
    result: 'stopped',
    found: 'more',
    count_bucket: '>8',
  });
});

describe('fold insert ended', () => {
  /** A refold's report, clean unless `extra` says otherwise. */
  const report = (
    extra: {
      broken?: string;
      differs?: readonly string[];
      unchecked?: readonly string[];
      stopsAt?: string;
      brokenBranches?: number;
      differsBranches?: number;
      uncheckedBranches?: number;
    } = {}
  ) => ({
    path: {
      broken: extra.broken ? { id: extra.broken, code: 'layer_order' } : null,
      differs: extra.differs ?? [],
      unchecked: extra.unchecked ?? [],
      stopsAt: extra.stopsAt ?? null,
    },
    offPath: {
      brokenBranches: extra.brokenBranches ?? 0,
      differsBranches: extra.differsBranches ?? 0,
      uncheckedBranches: extra.uncheckedBranches ?? 0,
    },
    total: 12,
  });

  it('reads the worst its refold found: a break, then the Import CP stop, then a difference, then a step it could not check, another branch’s counted too', () => {
    expect(foldInsertReportKind(report())).toBe('clean');
    expect(foldInsertReportKind(report({ differs: ['c'] }))).toBe('differs');
    expect(foldInsertReportKind(report({ differsBranches: 1 }))).toBe('differs');
    expect(foldInsertReportKind(report({ differs: ['c'], stopsAt: 'd' }))).toBe('stops');
    expect(foldInsertReportKind(report({ stopsAt: 'd', broken: 'e' }))).toBe('broken');
    expect(foldInsertReportKind(report({ differs: ['c'], brokenBranches: 2 }))).toBe('broken');
    // A step that folds but could not be checked (D8): below a difference, never clean.
    expect(foldInsertReportKind(report({ unchecked: ['c'] }))).toBe('unchecked');
    expect(foldInsertReportKind(report({ uncheckedBranches: 1 }))).toBe('unchecked');
    expect(foldInsertReportKind(report({ unchecked: ['c'], differs: ['d'] }))).toBe('differs');
    expect(foldInsertReportKind(report({ unchecked: ['c'], stopsAt: 'd' }))).toBe('stops');
  });

  it('sends how it ended, what it asked, the worst found and the later steps bucketed; a cancel says where it came', () => {
    trackFoldInsertEnded({
      outcome: 'inserted',
      asked: 'none',
      opKind: 'valley',
      report: 'clean',
      laterSteps: 19,
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold insert ended', {
      outcome: 'inserted',
      asked: 'none',
      op_kind: 'valley',
      report: 'clean',
      later_steps_bucket: '<=20',
    });
    trackFoldInsertEnded({
      outcome: 'cancelled',
      asked: 'review',
      opKind: 'precrease',
      report: 'differs',
      cancelledDuring: 'review',
      laterSteps: 3,
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold insert ended', {
      outcome: 'cancelled',
      asked: 'review',
      op_kind: 'precrease',
      report: 'differs',
      cancelled_during: 'review',
      later_steps_bucket: '<=5',
    });
    // Cancelled while it refolded: there is no report yet to say.
    trackFoldInsertEnded({
      outcome: 'cancelled',
      asked: 'none',
      report: null,
      cancelledDuring: 'refolding',
      laterSteps: 480,
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold insert ended', {
      outcome: 'cancelled',
      asked: 'none',
      cancelled_during: 'refolding',
      later_steps_bucket: '<=500',
    });
  });

  it('sends why a failed insert failed, how many steps Insert anyway deleted, bucketed, and an Import CP’s as `import_cp` (D8, D9)', () => {
    trackFoldInsertEnded({
      outcome: 'inserted',
      asked: 'failed',
      reason: 'refused',
      opKind: 'import_cp',
      report: null,
      laterSteps: 7,
      deleted: 7,
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold insert ended', {
      outcome: 'inserted',
      asked: 'failed',
      reason: 'refused',
      op_kind: 'import_cp',
      later_steps_bucket: '<=10',
      deleted_bucket: '<=10',
    });
    // The deleted steps bucket as the later steps do.
    trackFoldInsertEnded({
      outcome: 'inserted',
      asked: 'failed',
      reason: 'broken',
      opKind: 'valley',
      report: 'broken',
      laterSteps: 40,
      deleted: 1,
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold insert ended', {
      outcome: 'inserted',
      asked: 'failed',
      reason: 'broken',
      op_kind: 'valley',
      report: 'broken',
      later_steps_bucket: '<=50',
      deleted_bucket: '<=1',
    });
  });

  it('sends `deleted_bucket` only where Insert anyway deleted steps: never for a cancel, nor for none (D9)', () => {
    trackFoldInsertEnded({
      outcome: 'cancelled',
      asked: 'failed',
      reason: 'broken',
      opKind: 'valley',
      report: 'broken',
      cancelledDuring: 'failed',
      laterSteps: 4,
    });
    expect(runtime.track.mock.lastCall?.[1]).not.toHaveProperty('deleted_bucket');
    trackFoldInsertEnded({
      outcome: 'inserted',
      asked: 'none',
      opKind: 'valley',
      report: 'clean',
      laterSteps: 4,
      deleted: 0,
    });
    expect(runtime.track.mock.lastCall?.[1]).not.toHaveProperty('deleted_bucket');
  });

  describe('foldInsertEndedOf: what the event says of how an insert ended (D8, D9)', () => {
    const VALLEY: FoldOp = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0.5, 0],
          [0.5, 1],
        ],
      },
      moving: [0.75, 0.5],
      seed: { scope: 'all' },
    } as FoldOp;
    const underWay = (op: FoldOp = VALLEY) => ({
      after: 'a',
      before: 'b',
      stepId: 'x',
      op,
      state: { id: 1, generation: 1 },
      fingerprint: 'fs1:x',
      done: 4,
      total: 4,
      nodes: new Map(),
    });
    const deletes = { path: ['b', 'c'], branches: 0, count: 2 };
    const refolding = { ...underWay(), report: null, status: 'refolding' } as FoldInsertProgress;
    const reviewed = {
      ...underWay(),
      report: report({ differs: ['c'] }),
      status: 'review',
    } as FoldInsertProgress;
    const broke = {
      ...underWay(),
      report: report({ broken: 'c' }),
      status: 'failed',
      failure: { cause: 'broken', deletes },
    } as FoldInsertProgress;
    const refused = {
      ...underWay(),
      report: null,
      status: 'failed',
      failure: { cause: 'refused', deletes },
    } as FoldInsertProgress;
    const inserted = (found = report()): FoldInsertOutcome => ({
      status: 'inserted',
      stepId: 'x',
      fingerprint: 'fs1:x',
      report: { ...found, total: 4 },
    });

    it('tells a clean insert from one written after its review, and from one inserted anyway once it failed', () => {
      expect(foldInsertEndedOf(inserted(), refolding)).toEqual({
        outcome: 'inserted',
        asked: 'none',
        opKind: 'valley',
        report: 'clean',
        laterSteps: 4,
      });
      expect(foldInsertEndedOf(inserted(report({ differs: ['c'] })), reviewed)).toEqual({
        outcome: 'inserted',
        asked: 'review',
        opKind: 'valley',
        report: 'differs',
        laterSteps: 4,
      });
      // Inserted anyway: it deleted the steps its failure named (D9).
      expect(foldInsertEndedOf(inserted(report({ broken: 'c' })), broke)).toEqual({
        outcome: 'inserted',
        asked: 'failed',
        reason: 'broken',
        opKind: 'valley',
        report: 'broken',
        laterSteps: 4,
        deleted: 2,
      });
    });

    it('says an insert kept after a review of a step it could not check was unchecked, never clean (D8)', () => {
      const asked = { ...underWay(), report: report({ unchecked: ['c'] }), status: 'review' };
      expect(
        foldInsertEndedOf(inserted(report({ unchecked: ['c'] })), asked as FoldInsertProgress)
      ).toEqual({
        outcome: 'inserted',
        asked: 'review',
        opKind: 'valley',
        report: 'unchecked',
        laterSteps: 4,
      });
    });

    it('says an insert made the last step on Insert anyway, where the refold could not keep it, was written, with no report, and the steps it deleted (D9)', () => {
      expect(
        foldInsertEndedOf(
          { status: 'inserted', stepId: 'x', fingerprint: 'fs1:x', report: null },
          refused
        )
      ).toEqual({
        outcome: 'inserted',
        asked: 'failed',
        reason: 'refused',
        opKind: 'valley',
        report: null,
        laterSteps: 4,
        deleted: 2,
      });
    });

    it('says where a cancel came, the report once the refold finished, and an Import CP’s step as `import_cp`', () => {
      const cancelled = (during: FoldInsertPhase): FoldInsertOutcome => ({
        status: 'cancelled',
        by: 'user',
        during,
      });
      expect(foldInsertEndedOf(cancelled('refolding'), refolding)).toEqual({
        outcome: 'cancelled',
        asked: 'none',
        opKind: 'valley',
        report: null,
        cancelledDuring: 'refolding',
        laterSteps: 4,
      });
      expect(foldInsertEndedOf(cancelled('review'), reviewed)).toMatchObject({
        asked: 'review',
        report: 'differs',
        cancelledDuring: 'review',
      });
      expect(foldInsertEndedOf(cancelled('failed'), broke)).toMatchObject({
        asked: 'failed',
        reason: 'broken',
        report: 'broken',
        cancelledDuring: 'failed',
      });
      // Cancelled, it deleted nothing.
      expect(foldInsertEndedOf(cancelled('failed'), broke)).not.toHaveProperty('deleted');
      const imported = {
        ...underWay({ kind: 'cp-jump' } as FoldOp),
        report: null,
        status: 'failed',
        failure: { cause: 'refused', deletes },
      } as FoldInsertProgress;
      expect(foldInsertEndedOf(cancelled('failed'), imported)).toEqual({
        outcome: 'cancelled',
        asked: 'failed',
        reason: 'refused',
        opKind: 'import_cp',
        report: null,
        cancelledDuring: 'failed',
        laterSteps: 4,
      });
    });

    it('says nothing of an insert stopped before it refolded, nor of one that ended otherwise', () => {
      expect(
        foldInsertEndedOf(
          { status: 'cancelled', by: 'user', during: 'refolding' },
          FOLD_INSERT_IDLE
        )
      ).toBeNull();
      for (const outcome of [
        { status: 'blocked', code: 'insert_target_moved' },
        { status: 'stale' },
      ] as FoldInsertOutcome[])
        expect(foldInsertEndedOf(outcome, refolding)).toBeNull();
    });
  });
});

describe('the op kind Fold events name', () => {
  it('names an op’s kind as every Fold event does: snake_case, and Import CP’s never', () => {
    expect(foldOpKindName('valley')).toBe('valley');
    expect(foldOpKindName('repeat')).toBe('repeat');
    expect(foldOpKindName('inside-reverse')).toBe('inside_reverse');
    expect(foldOpKindName('rabbit-ear')).toBe('rabbit_ear');
    expect(foldOpKindName('closed-sink')).toBe('closed_sink');
    expect(foldOpKindName('unfold-to')).toBe('unfold_to');
    expect(foldOpKindName('rotate-3d')).toBe('rotate_3d');
    expect(foldOpKindName('adjust-order')).toBe('adjust_order');
    expect(foldOpKindName('cp-jump')).toBeNull();
  });

  it('names the step an insert put in the same way, Import CP’s as `import_cp`', () => {
    expect(foldInsertOpKind('rabbit-ear')).toBe('rabbit_ear');
    expect(foldInsertOpKind('cp-jump')).toBe('import_cp');
  });
});

it('counts a Repeat updated in place apart from a step added, with nothing about it', () => {
  trackFoldRepeatRebuilt();
  expect(runtime.track).toHaveBeenCalledWith('fold repeat rebuilt');
});

it('counts a Divide line mark by how it divided, never the parts or the ratio', () => {
  trackFoldMarkAdded('ratio');
  expect(runtime.track).toHaveBeenCalledWith('fold mark added', { divide_mode: 'ratio' });
});

it('counts a sheet change by the setting and the sheet’s kind after it, never its size', () => {
  trackFoldSheetChanged('shape', { shape: 'polygon', startSide: 'back' });
  expect(runtime.track).toHaveBeenCalledWith('fold sheet changed', {
    setting: 'shape',
    sheet_shape: 'polygon',
    start_side: 'back',
  });
});

it('says whether an Import CP added a step or updated a Collapse in place, and whether it landed flat or in 3D', () => {
  trackFoldCpImported('sample');
  expect(runtime.track).toHaveBeenLastCalledWith('fold cp imported', {
    origin: 'sample',
    action: 'insert',
    fold_state: 'flat',
  });
  trackFoldCpImported('project_cp', 'update');
  expect(runtime.track).toHaveBeenLastCalledWith('fold cp imported', {
    origin: 'project_cp',
    action: 'update',
    fold_state: 'flat',
  });
  trackFoldCpImported('fold', 'insert', '3d');
  expect(runtime.track).toHaveBeenLastCalledWith('fold cp imported', {
    origin: 'fold',
    action: 'insert',
    fold_state: '3d',
  });
});
