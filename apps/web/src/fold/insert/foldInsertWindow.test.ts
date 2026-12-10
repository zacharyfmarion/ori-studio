import { describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { valleyAt } from '../document/foldSequence.fixtures';
import type { FoldPrecreaseOp } from '../document/foldSequenceDocument';
import type { FoldCrossSection } from '../engine/foldEngineWire';
import type { FoldInsertProgress } from '../session/foldSessionInsert';
import {
  foldToolWindow,
  type FoldToolWindowModel,
  type FoldToolWindowVerbs,
} from '../tools/foldToolWindow';
import {
  FOLD_INSERT_REVIEW,
  foldInsertChoice,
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

/** The Precrease tool's window, its line previewed, Insert chosen in its row. */
function precrease(calls = verbs(), set = vi.fn()): FoldToolWindowModel {
  const model = foldToolWindow(
    t,
    {
      tool: 'precrease',
      lineMode: 'axiom-2',
      readOnly: null,
      picks: 2,
      preview: { section, interval: null, seed: 'all', added: [], refused: null, landing: false },
      extent: { mode: 'whole', picked: 0 },
      placement: foldInsertChoice(t, 'insert', set),
    },
    calls,
    { coarse: false, alt: 'Alt' }
  );
  if (!model) throw new Error('no window');
  return model;
}

const PRECREASE: FoldPrecreaseOp = { ...valleyAt(0.5), kind: 'precrease', direction: 'valley' };

const underWay = (
  status: 'refolding' | 'review',
  done: number,
  total: number
): FoldInsertProgress => ({
  status,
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

function view(extra: Partial<FoldInsertWindowView> = {}): FoldInsertWindowView {
  return {
    busy: true,
    insert: { status: 'idle' },
    total: 4,
    review: null,
    confirm: vi.fn(),
    cancel: vi.fn(() => true),
    ...extra,
  };
}

describe('foldInsertChoice', () => {
  it('names the row, offers Insert and New branch with what each does, shows the choice, and passes a pick on', () => {
    const set = vi.fn();
    const row = foldInsertChoice(t, 'branch', set);
    expect(row).toMatchObject({
      label: 'Where the crease goes',
      value: 'branch',
      disabled: false,
      note: null,
    });
    expect(row.options.map((option) => [option.value, option.short, option.disabled])).toEqual([
      ['insert', 'Insert', false],
      ['branch', 'New branch', false],
    ]);
    // Each says what it does in its tooltip.
    expect(row.options.map((option) => option.label)).toEqual([
      'The crease goes in before the next step, and the steps after it fold again on top of it.',
      'The crease starts a new branch here. The steps after it stay on the branch they are on.',
    ]);
    row.set('insert');
    expect(set).toHaveBeenCalledWith('insert');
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
      label: 'Refolding 0 of 4',
      busy: true,
      disabled: true,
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

  it('counts the refold’s own progress once it has begun, and holds the row still where it was', () => {
    const set = vi.fn();
    const model = foldInsertWindow(
      t,
      precrease(verbs(), set),
      view({ insert: underWay('refolding', 3, 7) })
    )!;
    expect(model.footer?.commit.label).toBe('Refolding 3 of 7');
    expect(model.footer?.placement).toMatchObject({ value: 'insert', disabled: true });
    expect(model.footer?.placement?.options.map((option) => option.value)).toEqual([
      'insert',
      'branch',
    ]);
    // The refold says nothing in the refusal slot.
    expect(model.refusal).toBeNull();
  });

  it('says the review as a warning with no title and no buttons, over Cancel and Insert anyway', () => {
    const insert = view({
      insert: underWay('review', 7, 7),
      review: 'Step 3 no longer folds with this crease.',
    });
    const model = foldInsertWindow(t, precrease(), insert)!;
    expect(model.refusal).toEqual({
      code: FOLD_INSERT_REVIEW,
      tone: 'warning',
      title: '',
      text: 'Step 3 no longer folds with this crease.',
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
    expect(footer.placement?.disabled).toBe(true);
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
    // While it waits to start, while it refolds, and while its review waits.
    expect(controls(foldInsertWindow(t, model, view()))).toEqual(held);
    expect(
      controls(foldInsertWindow(t, model, view({ insert: underWay('refolding', 3, 7) })))
    ).toEqual(held);
    expect(
      controls(
        foldInsertWindow(t, model, view({ insert: underWay('review', 7, 7), review: 'Step 3.' }))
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
