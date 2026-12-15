import { describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import {
  foldToolWindow,
  type FoldToolWindowModel,
  type FoldToolWindowVerbs,
  type FoldToolWindowView,
} from '../tools/foldToolWindow';
import type { FoldCreaseCollapseWindowView } from './creaseCollapseToolWindow';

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
    cancel: vi.fn(),
    commit: vi.fn(),
    setFreeLineSnap: vi.fn(),
    creaseCollapse: {
      setTo: vi.fn(),
      setMode: vi.fn(),
      setThroughAll: vi.fn(),
      setPinning: vi.fn(),
    },
  } satisfies FoldToolWindowVerbs;
}

const EMPTY: FoldCreaseCollapseWindowView = {
  mode: 'existing',
  creased: true,
  to: 'valley',
  throughAll: false,
  creases: 0,
  starting: false,
  status: 'empty',
  problem: null,
  findings: [],
  refusedLine: null,
  orders: null,
  pinning: false,
};

const view = (
  collapse: Partial<FoldCreaseCollapseWindowView> = {},
  extra: Partial<FoldToolWindowView> = {}
): FoldToolWindowView => ({
  tool: 'collapse',
  lineMode: 'axiom-2',
  readOnly: null,
  picks: 0,
  preview: null,
  freeLineSnap: true,
  creaseCollapse: { ...EMPTY, ...collapse },
  ...extra,
});

const HOST = { coarse: false, alt: 'Option' };

const status = (collapse: Partial<FoldCreaseCollapseWindowView>) =>
  foldToolWindow(t, view(collapse), verbs(), HOST)!.creaseCollapse;

/** Everything the window draws below the Crease row, which a change of mode must leave as it is. */
function belowModeRow(model: FoldToolWindowModel) {
  const { mode, ...rows } = model.creaseCollapse!;
  return { options: mode.options, rows, footer: model.footer };
}

describe('the Collapse tool’s window', () => {
  it('sets the paper’s creases by default: its rows, words and buttons while nothing is set', () => {
    const bound = verbs();
    const model = foldToolWindow(t, view(), bound, HOST)!;
    expect(model).toMatchObject({
      title: 'Collapse',
      meta: '3 settings',
      lineMode: null,
      kind: null,
      movingSide: null,
      layers: null,
      refusal: null,
    });
    // Snap to points is a new crease's: nothing snaps when a crease is clicked.
    expect(model.freeLineSnap).toBeUndefined();
    expect(model.instructions.items).toEqual(['Click a crease to set it to the letter below.']);
    expect(model.instructions.current).toBe(0);
    expect(model.instructions.notes).toEqual(['Enter collapses; Esc lets go of the creases set.']);
    const controls = model.creaseCollapse!;
    expect(controls.mode).toMatchObject({ label: 'Crease', value: 'existing', disabled: false });
    expect(
      controls.mode.options.map((option) => [option.value, option.label, option.tooltip])
    ).toEqual([
      ['existing', 'Existing', 'Existing crease'],
      ['new', 'New', 'New crease'],
    ]);
    expect(controls.letter).toMatchObject({ label: 'Set to', value: 'valley', disabled: false });
    expect(controls.letter.options.map((option) => [option.value, option.label])).toEqual([
      ['valley', 'Valley'],
      ['mountain', 'Mountain'],
      ['open', 'Auxiliary'],
    ]);
    expect(controls.throughAll).toMatchObject({
      label: 'Crease through all layers',
      checked: false,
      disabled: false,
    });
    expect(controls).toMatchObject({ count: '0 creases set', status: null, refused: false });
    controls.mode.set('new');
    expect(bound.creaseCollapse.setMode).toHaveBeenCalledWith('new');
    controls.letter.set('open');
    expect(bound.creaseCollapse.setTo).toHaveBeenCalledWith('open');
    controls.throughAll.set(true);
    expect(bound.creaseCollapse.setThroughAll).toHaveBeenCalledWith(true);
    // Nothing set: nothing to cancel, nothing to collapse.
    expect(model.footer?.cancel?.disabled).toBe(true);
    expect(model.footer?.commit).toMatchObject({
      label: 'Collapse',
      shortcut: 'fold.commit',
      disabled: true,
    });
  });

  it('draws new creases by their two ends, with Snap to points above its rows', () => {
    const bound = verbs();
    const model = foldToolWindow(t, view({ mode: 'new' }), bound, HOST)!;
    expect(model.meta).toBe('4 settings');
    expect(model.instructions.items).toEqual([
      'Click where the new crease starts.',
      'Click where it ends.',
    ]);
    expect(model.instructions.current).toBe(0);
    expect(model.instructions.notes).toEqual([
      'Hold Option to put an end anywhere.',
      'Enter collapses; Esc lets go of the creases set.',
    ]);
    expect(model.freeLineSnap).toMatchObject({
      label: 'Snap to points',
      checked: true,
      disabled: false,
    });
    model.freeLineSnap?.set(false);
    expect(bound.setFreeLineSnap).toHaveBeenCalledWith(false);
    expect(model.creaseCollapse?.mode.value).toBe('new');
    // A start placed: the next click ends the line, and Esc has something to let go of.
    const starting = foldToolWindow(t, view({ mode: 'new', starting: true }), verbs(), HOST)!;
    expect(starting.instructions.current).toBe(1);
    expect(starting.footer?.cancel?.disabled).toBe(false);
    expect(starting.footer?.commit.disabled).toBe(true);
  });

  it('draws new creases on paper with none of its own, Existing greyed and saying why', () => {
    // The flat sheet: the hook gives the window New, whatever mode was chosen.
    const model = foldToolWindow(t, view({ mode: 'new', creased: false }), verbs(), HOST)!;
    expect(model.instructions.items).toEqual([
      'Click where the new crease starts.',
      'Click where it ends.',
    ]);
    const { mode } = model.creaseCollapse!;
    expect(mode).toMatchObject({ value: 'new', disabled: false });
    expect(mode.options.map((option) => [option.value, option.tooltip, option.disabled])).toEqual([
      ['existing', 'The paper has no creases yet.', true],
      ['new', 'New crease', false],
    ]);
  });

  it('changes nothing below the Crease row when the mode changes', () => {
    const bound = verbs();
    for (const held of [
      {},
      { creases: 3, status: 'landed' as const, orders: 2 },
      { creases: 1, status: 'refused' as const, problem: 'vertex' as const },
      { creases: 2, refusedLine: 'creases-nothing' as const, throughAll: true },
    ]) {
      const existing = foldToolWindow(t, view(held), bound, HOST)!;
      const drawing = foldToolWindow(t, view({ ...held, mode: 'new' }), bound, HOST)!;
      expect(belowModeRow(drawing)).toEqual(belowModeRow(existing));
    }
  });

  it('counts the creases set and the lines drawn together', () => {
    expect(status({ creases: 1, status: 'working' })?.count).toBe('1 crease set');
    expect(status({ creases: 3, status: 'working' })?.count).toBe('3 creases set');
  });

  it('says where the creases set stand, in words, and collapses only what lands', () => {
    const working = foldToolWindow(t, view({ creases: 1, status: 'working' }), verbs(), HOST)!;
    expect(working.creaseCollapse).toMatchObject({ status: 'Working out the fold…' });
    expect(working.footer?.commit.disabled).toBe(true);
    const one = foldToolWindow(
      t,
      view({ creases: 3, status: 'landed', orders: 1 }),
      verbs(),
      HOST
    )!;
    expect(one.creaseCollapse?.status).toBe('Folds flat.');
    expect(one.footer?.commit.disabled).toBe(false);
    expect(one.footer?.cancel?.disabled).toBe(false);
    expect(status({ creases: 3, status: 'landed', orders: 17 })?.status).toBe(
      'Folds flat, 17 layer orders.'
    );
  });

  it('says why the creases set do not fold, and refuses to collapse them', () => {
    const vertex = foldToolWindow(
      t,
      view({ creases: 2, status: 'refused', problem: 'vertex' }),
      verbs(),
      HOST
    )!;
    expect(vertex.creaseCollapse).toMatchObject({
      status: 'The creases at the marked point can’t fold flat with these letters.',
      refused: true,
    });
    expect(vertex.footer?.commit.disabled).toBe(true);
    const words = (problem: FoldCreaseCollapseWindowView['problem']) =>
      status({ creases: 2, status: 'refused', problem })?.status;
    expect(words('ends')).toBe('A crease ends inside the paper here.');
    expect(words('new-ends')).toBe('A new crease ends inside the paper here.');
    expect(words('order')).toBe('No layer order fits these letters.');
    expect(words('on-line')).toBe(
      'A new crease this Collapse adds runs along a crease or the paper’s edge.'
    );
    expect(words('twice')).toBe('Two new creases overlap here.');
    expect(words('other')).toBe('These creases can’t collapse as set.');
  });

  it('counts the vertices marked, beside one glyph of each shape and tone they are marked with', () => {
    const finding = (id: string, rule: string, violation_color: string) => ({
      id,
      kind: 'CheckCamv',
      severity: 'error',
      point: { x: 0.5, y: 0.5 },
      rule,
      violation_color,
    });
    const findings = [
      finding('CheckCamv-1', 'NumberOfFolds', 'NotEnoughValley'),
      finding('CheckCamv-2', 'Maekawa', 'Equal'),
      finding('CheckCamv-3', 'NumberOfFolds', 'NotEnoughValley'),
      finding('CheckCamv-4', 'NumberOfFolds', 'NotEnoughMountain'),
    ];
    const refused = (over: Partial<FoldCreaseCollapseWindowView>) =>
      status({ creases: 2, status: 'refused', problem: 'vertex', findings, ...over });
    expect(refused({})).toMatchObject({
      status: 'The creases at the 4 marked points can’t fold flat with these letters.',
      refused: true,
    });
    // As they first appear: a triangle for a valley missing, the square, a triangle for a mountain missing.
    expect(refused({})?.glyphs.map((glyph) => glyph.id)).toEqual([
      'CheckCamv-1',
      'CheckCamv-2',
      'CheckCamv-4',
    ]);
    // One vertex: the sentence it always was.
    expect(refused({ findings: findings.slice(0, 1) })).toMatchObject({
      status: 'The creases at the marked point can’t fold flat with these letters.',
      glyphs: [findings[0]],
    });
    // Beside no other words: a crease ending inside the paper, or a line drawn that added nothing.
    expect(refused({ problem: 'new-ends' })?.glyphs).toEqual([]);
    expect(refused({ mode: 'new', refusedLine: 'creases-nothing' })?.glyphs).toEqual([]);
    expect(status({ creases: 2, status: 'working', findings })?.glyphs).toEqual([]);
  });

  it('says why a line drawn added nothing, over whatever the creases set do', () => {
    const onItself = status({
      mode: 'new',
      creases: 2,
      status: 'landed',
      orders: 1,
      refusedLine: 'folds-onto-itself',
    });
    expect(onItself).toMatchObject({
      status:
        'This line folds onto itself. Draw it on one side of the fold, or turn off Crease through all layers.',
      refused: true,
    });
    expect(status({ mode: 'new', refusedLine: 'creases-nothing' })).toMatchObject({
      status: 'This line crosses no paper it can crease.',
      refused: true,
    });
  });

  it('changes nothing on a sequence that cannot change, and names no key on a touch screen', () => {
    const locked = foldToolWindow(
      t,
      view({ creases: 2, status: 'landed', orders: 1 }, { readOnly: 'locked' }),
      verbs(),
      HOST
    )!;
    expect(locked.creaseCollapse?.mode.disabled).toBe(true);
    expect(locked.creaseCollapse?.letter.disabled).toBe(true);
    expect(locked.creaseCollapse?.throughAll.disabled).toBe(true);
    expect(locked.footer?.commit.disabled).toBe(true);
    const touch = { ...HOST, coarse: true };
    expect(foldToolWindow(t, view(), verbs(), touch)!.instructions.notes).toEqual([]);
    const drawing = foldToolWindow(t, view({ mode: 'new' }), verbs(), touch)!;
    expect(drawing.instructions.items).toEqual([
      'Tap where the new crease starts.',
      'Tap where it ends.',
    ]);
    expect(drawing.instructions.notes).toEqual([]);
  });

  describe('the Hold still pin', () => {
    it('leads the footer always, by the Layer order dialog’s name, and is offered once the creases set fold', () => {
      for (const held of [
        {},
        { creases: 1, status: 'working' as const },
        { creases: 2, status: 'refused' as const, problem: 'vertex' as const },
        { creases: 2, status: 'failed' as const },
      ]) {
        const footer = foldToolWindow(t, view(held), verbs(), HOST)!.footer;
        expect(footer?.lead).toMatchObject({
          icon: 'pin',
          label: 'Hold still',
          pressed: false,
          disabled: true,
        });
      }
      const landed = foldToolWindow(
        t,
        view({ creases: 2, status: 'landed', orders: 1 }),
        verbs(),
        HOST
      )!;
      expect(landed.footer?.lead).toMatchObject({ pressed: false, disabled: false });
      // Cancel and Collapse stay beside it.
      expect(landed.footer?.cancel?.label).toBe('Cancel');
      expect(landed.footer?.commit.label).toBe('Collapse');
    });

    it('is pressed while armed, and a click asks for the other state', () => {
      const bound = verbs();
      const up = foldToolWindow(t, view({ creases: 2, status: 'landed', orders: 1 }), bound, HOST)!;
      up.footer?.lead?.set(!up.footer.lead.pressed);
      expect(bound.creaseCollapse.setPinning).toHaveBeenLastCalledWith(true);
      const armed = foldToolWindow(
        t,
        view({ creases: 2, status: 'landed', orders: 1, pinning: true }),
        bound,
        HOST
      )!;
      expect(armed.footer?.lead).toMatchObject({ pressed: true, disabled: false });
      armed.footer?.lead?.set(!armed.footer.lead.pressed);
      expect(bound.creaseCollapse.setPinning).toHaveBeenLastCalledWith(false);
    });

    it('says what the next click picks while armed, after the clicks that set the creases', () => {
      const armed = foldToolWindow(
        t,
        view({ creases: 2, status: 'landed', orders: 1, pinning: true }),
        verbs(),
        HOST
      )!;
      expect(armed.instructions.items).toEqual([
        'Click a crease to set it to the letter below.',
        'Pick the face that stays put',
      ]);
      expect(armed.instructions.current).toBe(1);
      const drawing = foldToolWindow(
        t,
        view({ mode: 'new', creases: 1, status: 'landed', orders: 1, pinning: true }),
        verbs(),
        HOST
      )!;
      expect(drawing.instructions.items.at(-1)).toBe('Pick the face that stays put');
      expect(drawing.instructions.current).toBe(2);
      // Up again, the instructions are the clicks' alone.
      const up = foldToolWindow(
        t,
        view({ creases: 2, status: 'landed', orders: 1 }),
        verbs(),
        HOST
      )!;
      expect(up.instructions.items).toEqual(['Click a crease to set it to the letter below.']);
      expect(up.instructions.current).toBe(1);
    });

    it('is not offered on a sequence that cannot change', () => {
      const locked = foldToolWindow(
        t,
        view({ creases: 2, status: 'landed', orders: 1 }, { readOnly: 'locked' }),
        verbs(),
        HOST
      )!;
      expect(locked.footer?.lead?.disabled).toBe(true);
    });
  });
});
