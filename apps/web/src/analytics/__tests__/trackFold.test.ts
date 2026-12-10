import { beforeEach, describe, expect, it, vi } from 'vitest';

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
  foldInsertReportKind,
  foldOpKindName,
  trackFoldChoiceOffered,
  trackFoldInsertEnded,
  trackFoldStepBlocked,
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
      stopsAt?: string;
      brokenBranches?: number;
      differsBranches?: number;
    } = {}
  ) => ({
    path: {
      broken: extra.broken ? { id: extra.broken, code: 'layer_order', after: 2 } : null,
      differs: extra.differs ?? [],
      stopsAt: extra.stopsAt ?? null,
    },
    offPath: {
      brokenBranches: extra.brokenBranches ?? 0,
      differsBranches: extra.differsBranches ?? 0,
    },
    total: 12,
  });

  it('reads the worst its refold found: a break, then the Import CP stop, then a difference, another branch’s counted too', () => {
    expect(foldInsertReportKind(report())).toBe('clean');
    expect(foldInsertReportKind(report({ differs: ['c'] }))).toBe('differs');
    expect(foldInsertReportKind(report({ differsBranches: 1 }))).toBe('differs');
    expect(foldInsertReportKind(report({ differs: ['c'], stopsAt: 'd' }))).toBe('stops');
    expect(foldInsertReportKind(report({ stopsAt: 'd', broken: 'e' }))).toBe('broken');
    expect(foldInsertReportKind(report({ differs: ['c'], brokenBranches: 2 }))).toBe('broken');
  });

  it('sends how it ended, the worst found and the later steps bucketed; a cancel says where it came', () => {
    trackFoldInsertEnded({ outcome: 'inserted', report: 'clean', laterSteps: 19 });
    expect(runtime.track).toHaveBeenLastCalledWith('fold insert ended', {
      outcome: 'inserted',
      report: 'clean',
      later_steps_bucket: '<=20',
    });
    trackFoldInsertEnded({
      outcome: 'cancelled',
      report: 'differs',
      cancelledDuring: 'review',
      laterSteps: 3,
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold insert ended', {
      outcome: 'cancelled',
      report: 'differs',
      cancelled_during: 'review',
      later_steps_bucket: '<=5',
    });
    // Cancelled while it refolded: there is no report yet to say.
    trackFoldInsertEnded({
      outcome: 'cancelled',
      report: null,
      cancelledDuring: 'refolding',
      laterSteps: 480,
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold insert ended', {
      outcome: 'cancelled',
      cancelled_during: 'refolding',
      later_steps_bucket: '<=500',
    });
  });
});

describe('fold step blocked (fold-insert-step plan, D7)', () => {
  it('sends the kind of step that cannot go in part way, an enum and nothing else', () => {
    trackFoldStepBlocked('valley');
    expect(runtime.track).toHaveBeenLastCalledWith('fold step blocked', { op_kind: 'valley' });
    trackFoldStepBlocked('repeat');
    expect(runtime.track).toHaveBeenLastCalledWith('fold step blocked', { op_kind: 'repeat' });
  });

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
