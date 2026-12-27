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
import { foldBlockedCode, foldInsertWindow, type FoldInsertWindowView } from './foldInsertWindow';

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
    { faces: [1], spans: [[0, 1]], flap: 0, witness: [0.8, 0.2], crossed: true, creased: false },
    { faces: [0], spans: [[0, 1]], flap: 0, witness: [0.2, 0.2], crossed: true, creased: false },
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

/**
 * The same insert once it failed (D8, D9): b broke, and Insert anyway
 * deletes it with c after it; or the refold refused the crease, and Insert
 * anyway deletes both to make it the last step.
 */
const failed = (cause: 'broken' | 'refused'): FoldInsertProgress => ({
  ...underWayOf(7, 7),
  status: 'failed',
  report:
    cause === 'broken'
      ? {
          path: {
            broken: { id: 'b', code: 'no_side' },
            differs: [],
            unchecked: [],
            stopsAt: null,
          },
          offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0 },
          total: 7,
        }
      : null,
  failure: { cause, deletes: { path: ['b', 'c'], branches: 0, count: 2 } },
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
    expect(many.footer?.commit).toMatchObject({ label: 'Insert anyway', disabled: false });
  });

  it('says a failed insert under its title — what broke, then what Insert anyway deletes — over Cancel and Insert anyway, and nothing else (D9)', () => {
    const insert = view({ insert: failed('broken'), ask: asked(failed('broken')) });
    const model = foldInsertWindow(t, precrease(), insert)!;
    expect(model.refusal).toEqual({
      code: FOLD_INSERT_FAILED,
      tone: 'warning',
      title: 'Insertion failed',
      text:
        'Step 3 no longer folds with this crease. ' +
        'Insert anyway deletes steps 3–4. Undo brings them back.',
      // No second answer beside the words: Insert anyway is the commit.
      actions: [],
    });
    expect(model.held).toBe(false);
    // Insert anyway takes the commit's place, taking a click and no key.
    const footer = model.footer!;
    expect(footer.commit).toMatchObject({ label: 'Insert anyway', disabled: false });
    expect(footer.commit).not.toHaveProperty('shortcut');
    footer.commit.run();
    expect(insert.confirm).toHaveBeenCalledTimes(1);
    expect(footer.cancel).toMatchObject({ label: 'Cancel', disabled: false });
    footer.cancel!.run();
    expect(insert.cancel).toHaveBeenCalledTimes(1);
  });

  it('offers Insert anyway to make the crease the last step where the refold could not keep the later steps (D9)', () => {
    const insert = view({ insert: failed('refused'), ask: asked(failed('refused')) });
    const model = foldInsertWindow(t, precrease(), insert)!;
    expect(model.refusal).toEqual({
      code: FOLD_INSERT_FAILED,
      tone: 'warning',
      title: 'Insertion failed',
      text:
        'The later steps can’t be kept with this crease in place. ' +
        'Insert anyway deletes steps 3–4 and makes this crease the last step. ' +
        'Undo brings them back.',
      actions: [],
    });
    expect(model.footer?.commit).toMatchObject({ label: 'Insert anyway', disabled: false });
    model.footer!.commit.run();
    expect(insert.confirm).toHaveBeenCalledTimes(1);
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

  it('holds Collapse’s own controls still while an insert runs, the Hold still pin kept at the head of its row', () => {
    // A letter or an angle set would change what the tools hold, and so stop the insert; the pin
    // would pick other paper to hold still; the dialog's Apply would add the step a second time.
    // None may change the step the insert writes.
    const open = vi.fn(() => true);
    const model = foldToolWindow(
      t,
      {
        tool: 'collapse',
        lineMode: 'axiom-2',
        readOnly: null,
        picks: 0,
        preview: null,
        freeLineSnap: true,
        creaseCollapse: {
          mode: 'new',
          creased: true,
          to: 'valley',
          angle: 90,
          throughAll: true,
          creases: 2,
          starting: false,
          status: 'landed',
          problem: null,
          findings: [],
          refusedLine: null,
          orders: 1,
          layerOrder: { ready: true, busy: false, failed: null, open, prefetch: vi.fn() },
          spatial: false,
          pinning: false,
        },
      },
      {
        ...verbs(),
        setFreeLineSnap: vi.fn(),
        creaseCollapse: {
          setTo: vi.fn(),
          setAngle: vi.fn(),
          setMode: vi.fn(),
          setThroughAll: vi.fn(),
          setPinning: vi.fn(),
        },
      },
      { coarse: false, alt: 'Alt' }
    )!;
    const controls = (shown: FoldToolWindowModel | null) => ({
      mode: shown?.creaseCollapse?.mode.disabled,
      letter: shown?.creaseCollapse?.letter.disabled,
      angle: shown?.creaseCollapse?.angle.disabled,
      throughAll: shown?.creaseCollapse?.throughAll.disabled,
      pin: shown?.footer?.lead?.disabled,
      layerOrder: shown?.footer?.layerOrder?.disabled,
    });
    expect(controls(model)).toEqual({
      mode: false,
      letter: false,
      angle: false,
      throughAll: false,
      pin: false,
      layerOrder: false,
    });
    // While it waits to start, while it refolds, and while it asks.
    for (const insert of [
      view(),
      view({ insert: underWay('refolding', 3, 7) }),
      view({ insert: failed('broken'), ask: asked(failed('broken')) }),
    ]) {
      const shown = foldInsertWindow(t, model, insert);
      expect(controls(shown)).toEqual({
        mode: true,
        letter: true,
        angle: true,
        throughAll: true,
        pin: true,
        layerOrder: true,
      });
      // Still in their places, pressed or not: Cancel and the commit beside them never move.
      expect(Object.keys(shown!.footer!)).toEqual(['lead', 'layerOrder', 'cancel', 'commit']);
      expect(shown!.footer!.lead).toMatchObject({ icon: 'pin', pressed: false });
      expect(shown!.footer!.layerOrder).toMatchObject({ label: 'Edit layer order…' });
      shown!.footer!.layerOrder!.open();
    }
    // Nor where the step cannot be made: the commit takes no click there, and neither does it.
    const blocked = foldInsertWindow(
      t,
      model,
      view({ busy: false, blocked: { reason: 'locked' } })
    )!;
    expect(blocked.footer).toMatchObject({
      layerOrder: { disabled: true },
      commit: { disabled: true },
    });
    blocked.footer!.layerOrder!.open();
    expect(open).not.toHaveBeenCalled();
  });
});
