import { describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { valleyAt } from '../document/foldSequence.fixtures';
import type { FoldPrecreaseOp } from '../document/foldSequenceDocument';
import type { FoldCrossSection } from '../engine/foldEngineWire';
import type { FoldInsertProgress, FoldInsertUnderWay } from '../session/foldSessionInsert';
import {
  foldToolWindow,
  type FoldToolWindowModel,
  type FoldToolWindowVerbs,
} from '../tools/foldToolWindow';
import { FOLD_INSERT_FAILED, FOLD_INSERT_REVIEW, foldInsertAsk } from './foldInsertAsk';
import {
  FOLD_INSERT_ANYWAY,
  foldBlockedCode,
  foldInsertWindow,
  type FoldInsertWindowView,
} from './foldInsertWindow';

const t = i18n.t.bind(i18n);

function verbs() {
  return {
    selectTool: vi.fn(),
    selectLineMode: vi.fn(),
    includeFlaps: vi.fn(),
    foldOtherWay: vi.fn(),
    pickFlap: vi.fn(),
    useLine: vi.fn(),
    swapSide: vi.fn(),
    toggleFlap: vi.fn(),
    hoverFlap: vi.fn(),
    setExtent: vi.fn(),
    cancel: vi.fn(),
    commit: vi.fn(),
  } satisfies FoldToolWindowVerbs;
}

const section: FoldCrossSection = {
  line: { n: [0, 1], d: 0.5 },
  side: 'positive',
  from: { x: 0, y: 0.5 },
  to: { x: 1, y: 0.5 },
  flaps: [{ faces: [0, 1], witness: [0.2, 0.2] }],
  rows: [
    { faces: [1], spans: [[0, 1]], flap: 0, witness: [0.8, 0.2], crossed: true },
    { faces: [0], spans: [[0, 1]], flap: 0, witness: [0.2, 0.2], crossed: true },
  ],
  intervals: [{ start: 0, end: 1, faces: [1, 0], rows: [0, 1] }],
  order: { kind: 'layered', unordered: [] },
  layers: 2,
  joins: [],
};

/** The Precrease tool's window, its line previewed. */
function precrease(calls = verbs()): FoldToolWindowModel {
  const model = foldToolWindow(
    t,
    {
      tool: 'precrease',
      lineMode: 'axiom-2',
      readOnly: null,
      picks: 2,
      preview: { section, interval: null, seed: 'all', added: [], refused: null, landing: false },
      extent: { mode: 'whole', picked: 0 },
    },
    calls,
    { coarse: false, alt: 'Alt' }
  );
  if (!model) throw new Error('no window');
  return model;
}

/** The Valley tool's window, its line previewed. */
function valley(calls = verbs()): FoldToolWindowModel {
  const model = foldToolWindow(
    t,
    {
      tool: 'valley',
      lineMode: 'axiom-2',
      readOnly: null,
      picks: 2,
      preview: { section, interval: null, seed: 'all', added: [], refused: null, landing: false },
    },
    calls,
    { coarse: false, alt: 'Alt' }
  );
  if (!model) throw new Error('no window');
  return model;
}

const PRECREASE: FoldPrecreaseOp = { ...valleyAt(0.5), kind: 'precrease', direction: 'valley' };

/** An insert under way after step 1, `done` of `total` later steps folded again. */
const underWayOf = (done: number, total: number): FoldInsertUnderWay => ({
  after: 'a',
  before: 'b',
  stepId: 'x',
  op: PRECREASE,
  state: { generation: 1, id: 9 },
  fingerprint: 'fs1:x',
  done,
  total,
  nodes: new Map(),
  report: null,
});

/** That insert in the phase asked. */
const underWay = (
  status: 'refolding' | 'review',
  done: number,
  total: number
): FoldInsertProgress => ({ ...underWayOf(done, total), status });

/** The steps as the strip numbers them once the crease goes in after step 1 (a): b is 3, c is 4. */
const numberOf = (id: string): number | null => ({ b: 3, c: 4 })[id] ?? null;

/** The same insert once it failed (D8): b broke with c after it, or the refold refused the crease. */
const failed = (cause: 'broken' | 'refused'): FoldInsertProgress => ({
  ...underWayOf(7, 7),
  status: 'failed',
  report:
    cause === 'broken'
      ? {
          path: {
            broken: { id: 'b', code: 'no_side', after: 1 },
            differs: [],
            unchecked: [],
            stopsAt: null,
          },
          offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0 },
          total: 7,
        }
      : null,
  failure: { cause, deletes: { path: ['b', 'c'], branches: 0 } },
});

/** What `insert` asks, as the binding words it. */
function asked(insert: FoldInsertProgress) {
  if (insert.status !== 'review' && insert.status !== 'failed') throw new Error('asks nothing');
  return foldInsertAsk(t, { insert, numberOf, language: 'en' });
}

function view(extra: Partial<FoldInsertWindowView> = {}): FoldInsertWindowView {
  return {
    busy: true,
    insert: { status: 'idle' },
    total: 4,
    ask: null,
    asker: 'window',
    blocked: null,
    confirm: vi.fn(),
    replace: vi.fn(),
    cancel: vi.fn(() => true),
    ...extra,
  };
}

describe('foldInsertWindow, where nothing can go in', () => {
  it('says why under a newer build’s step in a warning, its commit disabled and still named, with no way out', () => {
    const calls = verbs();
    const shown = valley(calls);
    const model = foldInsertWindow(t, shown, view({ busy: false, blocked: { reason: 'locked' } }))!;
    expect(model.refusal).toMatchObject({
      code: foldBlockedCode('locked'),
      tone: 'warning',
      title: 'Nothing can go in here',
      text: 'A later step is from a newer Ori Studio, so nothing can go in before it.',
      actions: [],
    });
    // The commit keeps its label, so nothing moves, and runs nothing.
    expect(model.footer?.commit).toMatchObject({
      label: shown.footer!.commit.label,
      disabled: true,
    });
    model.footer!.commit.run();
    expect(calls.commit).not.toHaveBeenCalled();
    // No choice of where it goes: no row.
    expect(model.footer).not.toHaveProperty('placement');
  });

  it('says why in a read-only sequence', () => {
    const readOnly = foldInsertWindow(
      t,
      valley(),
      view({ busy: false, blocked: { reason: 'read_only' } })
    )!;
    expect(readOnly.refusal).toMatchObject({ code: foldBlockedCode('read_only'), actions: [] });
    expect(readOnly.refusal?.text).toContain('newer Ori Studio');
  });

  it('leaves a fold away from the tip as the tool words it: it goes in (D8)', () => {
    const shown = valley();
    expect(foldInsertWindow(t, shown, view({ busy: false }))).toBe(shown);
  });

  it('replaces an engine refusal with the reason nothing can go in here', () => {
    const refused = foldToolWindow(
      t,
      {
        tool: 'valley',
        lineMode: 'axiom-2',
        readOnly: null,
        picks: 2,
        preview: {
          section,
          interval: null,
          seed: 'all',
          added: [],
          refused: { refusal: { code: 'nothing_stays' } as never, fixes: [] },
          landing: false,
        },
      },
      verbs(),
      { coarse: false, alt: 'Alt' }
    )!;
    const model = foldInsertWindow(
      t,
      refused,
      view({ busy: false, blocked: { reason: 'locked' } })
    )!;
    expect(model.refusal?.code).toBe(foldBlockedCode('locked'));
  });
});

describe('foldInsertWindow', () => {
  it('leaves the window as the tool words it while no insert runs, and has none to take over with no window', () => {
    const model = precrease();
    expect(foldInsertWindow(t, model, view({ busy: false }))).toBe(model);
    expect(foldInsertWindow(t, null, view())).toBeNull();
  });

  it('counts every step it will fold again on a busy commit while it waits to start, Cancel stopping it', () => {
    const calls = verbs();
    const insert = view();
    const model = foldInsertWindow(t, precrease(calls), insert)!;
    const footer = model.footer!;
    expect(footer.commit).toMatchObject({
      label: 'Refolding…',
      busy: true,
      disabled: true,
      progress: { done: 0, total: 4, said: 'Refolding 0 of 4' },
    });
    // Enter does nothing while it runs: the busy commit names no key, and takes no click.
    expect(footer.commit).not.toHaveProperty('shortcut');
    footer.commit.run();
    expect(calls.commit).not.toHaveBeenCalled();
    expect(footer.cancel).toMatchObject({
      label: 'Cancel',
      shortcut: 'viewport.cancel',
      disabled: false,
    });
    footer.cancel!.run();
    expect(insert.cancel).toHaveBeenCalledTimes(1);
    expect(calls.cancel).not.toHaveBeenCalled();
  });

  it('counts the refold’s own progress once it has begun', () => {
    const model = foldInsertWindow(t, precrease(), view({ insert: underWay('refolding', 3, 7) }))!;
    expect(model.footer?.commit).toMatchObject({
      label: 'Refolding…',
      progress: { done: 3, total: 7, said: 'Refolding 3 of 7' },
    });
    // The refold says nothing in the refusal slot.
    expect(model.refusal).toBeNull();
  });

  it('says the review as a warning titled as the dialog titles it, with no buttons, over Cancel and Insert anyway', () => {
    const review: FoldInsertProgress = {
      ...underWayOf(7, 7),
      status: 'review',
      report: {
        path: { broken: null, differs: ['b'], unchecked: [], stopsAt: null },
        offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0 },
        total: 7,
      },
    };
    const insert = view({ insert: review, ask: asked(review) });
    const model = foldInsertWindow(t, precrease(), insert)!;
    expect(model.refusal).toEqual({
      code: FOLD_INSERT_REVIEW,
      tone: 'warning',
      title: 'Later steps change',
      text: 'Step 3 folds differently with this crease.',
      actions: [],
    });
    expect(model.held).toBe(false);
    const footer = model.footer!;
    expect(footer.commit).toMatchObject({ label: 'Insert anyway', disabled: false });
    // It takes a click (D3): no key runs it, and it is no busier than Cancel.
    expect(footer.commit).not.toHaveProperty('shortcut');
    expect(footer.commit.busy).toBeUndefined();
    footer.commit.run();
    expect(insert.confirm).toHaveBeenCalledTimes(1);
    expect(insert.replace).not.toHaveBeenCalled();
    footer.cancel!.run();
    expect(insert.cancel).toHaveBeenCalledTimes(1);
  });

  it('says a review of steps it could not check as it says any review, over Cancel and Insert anyway (D8)', () => {
    const review = (unchecked: readonly string[]): FoldInsertProgress => ({
      ...underWayOf(7, 7),
      status: 'review',
      report: {
        path: { broken: null, differs: [], unchecked, stopsAt: null },
        offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0 },
        total: 7,
      },
    });
    const notice = (insert: FoldInsertProgress) =>
      foldInsertWindow(t, precrease(), view({ insert, ask: asked(insert) }))!;
    expect(notice(review(['c'])).refusal).toEqual({
      code: FOLD_INSERT_REVIEW,
      tone: 'warning',
      title: 'Later steps change',
      text: 'Step 4 couldn’t be checked: it has too many creases.',
      actions: [],
    });
    const many = notice(review(['b', 'c']));
    expect(many.refusal?.text).toBe('Steps 3–4 couldn’t be checked: they have too many creases.');
    // No Replace: nothing broke.
    expect(many.footer?.commit).toMatchObject({ label: 'Insert anyway', disabled: false });
  });

  it('says a failed insert under its title — what broke, then what Replace deletes — over Cancel and Replace (D8)', () => {
    const insert = view({ insert: failed('broken'), ask: asked(failed('broken')) });
    const model = foldInsertWindow(t, precrease(), insert)!;
    expect(model.refusal).toMatchObject({
      code: FOLD_INSERT_FAILED,
      tone: 'warning',
      title: 'Insertion failed',
      text:
        'Step 3 no longer folds with this crease. The step after it can’t be shown. ' +
        'Replace deletes steps 3–4 and makes this crease the last step.',
    });
    expect(model.held).toBe(false);
    // The refold ran: Insert anyway stays, beside the words, and inserts as the review's does.
    const actions = model.refusal!.actions;
    expect(actions.map(({ id, label }) => ({ id, label }))).toEqual([
      { id: FOLD_INSERT_ANYWAY, label: 'Insert anyway' },
    ]);
    actions[0]!.run();
    expect(insert.confirm).toHaveBeenCalledTimes(1);
    // Replace is the commit, taking a click and no key.
    const footer = model.footer!;
    expect(footer.commit).toMatchObject({ label: 'Replace', disabled: false });
    expect(footer.commit).not.toHaveProperty('shortcut');
    footer.commit.run();
    expect(insert.replace).toHaveBeenCalledTimes(1);
    expect(insert.confirm).toHaveBeenCalledTimes(1);
    footer.cancel!.run();
    expect(insert.cancel).toHaveBeenCalledTimes(1);
  });

  it('offers no Insert anyway where the refold could not keep the crease at all (D8)', () => {
    const model = foldInsertWindow(
      t,
      precrease(),
      view({ insert: failed('refused'), ask: asked(failed('refused')) })
    )!;
    expect(model.refusal).toMatchObject({
      code: FOLD_INSERT_FAILED,
      title: 'Insertion failed',
      text:
        'The later steps can’t be kept with this crease in place. ' +
        'Replace deletes steps 3–4 and makes this crease the last step.',
      actions: [],
    });
    expect(model.footer?.commit.label).toBe('Replace');
  });

  it('leaves the window busy while the insert asks in its own dialog', () => {
    const insert = view({
      insert: failed('broken'),
      ask: asked(failed('broken')),
      asker: 'dialog',
    });
    const model = foldInsertWindow(t, precrease(), insert)!;
    expect(model.refusal).toBeNull();
    expect(model.footer?.commit).toMatchObject({
      label: 'Refolding…',
      busy: true,
      disabled: true,
      progress: { done: 7, total: 7, said: 'Refolding 7 of 7' },
    });
    model.footer!.commit.run();
    expect(insert.confirm).not.toHaveBeenCalled();
    expect(insert.replace).not.toHaveBeenCalled();
  });

  it('holds what makes the crease — its kind, side, layers, extent and line mode — still while an insert runs', () => {
    // The insert writes the crease it took when it began: the window must not offer another.
    const controls = (model: FoldToolWindowModel | null) => ({
      kind: model?.kind?.disabled,
      movingSide: model?.movingSide?.disabled,
      layers: model?.layers?.disabled,
      extent: model?.extent?.disabled,
    });
    const model = precrease();
    expect(controls(model)).toEqual({
      kind: false,
      movingSide: false,
      layers: false,
      extent: false,
    });
    const held = { kind: true, movingSide: true, layers: true, extent: true };
    // While it waits to start, while it refolds, and while it asks.
    expect(controls(foldInsertWindow(t, model, view()))).toEqual(held);
    expect(
      controls(foldInsertWindow(t, model, view({ insert: underWay('refolding', 3, 7) })))
    ).toEqual(held);
    expect(
      controls(
        foldInsertWindow(t, model, view({ insert: failed('broken'), ask: asked(failed('broken')) }))
      )
    ).toEqual(held);
    // A window still locating its line holds its line mode the same way.
    const locating = foldToolWindow(
      t,
      { tool: 'precrease', lineMode: 'axiom-2', readOnly: null, picks: 0, preview: null },
      verbs(),
      { coarse: false, alt: 'Alt' }
    );
    expect(locating?.lineMode?.disabled).toBe(false);
    expect(foldInsertWindow(t, locating, view())?.lineMode?.disabled).toBe(true);
  });
});
