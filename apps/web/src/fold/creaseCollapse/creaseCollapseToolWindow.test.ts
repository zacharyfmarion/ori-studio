import { describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { foldAngleControl } from '../tools/foldAngleWindow';
import {
  foldToolWindow,
  type FoldToolWindowModel,
  type FoldToolWindowVerbs,
  type FoldToolWindowView,
} from '../tools/foldToolWindow';
import type { FoldCreaseCollapseWindowView } from './creaseCollapseToolWindow';
import type { FoldCollapseConstraints } from './useFoldCreaseCollapseConstraints';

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
      setAngle: vi.fn(),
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
  angle: 180,
  throughAll: false,
  creases: 0,
  starting: false,
  status: 'empty',
  problem: null,
  findings: [],
  refusedLine: null,
  orders: null,
  spatial: false,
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

/** Edit layer order… as the canvas gives it: another order to choose, the one on screen landed. */
const layerOrder = (over: Partial<FoldCollapseConstraints> = {}): FoldCollapseConstraints => ({
  ready: true,
  busy: false,
  failed: null,
  open: vi.fn(() => true),
  prefetch: vi.fn(),
  ...over,
});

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
      meta: '4 settings',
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
    expect(model.meta).toBe('5 settings');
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
      { creases: 3, status: 'landed' as const, orders: 2, layerOrder: layerOrder() },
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

  it('opens the Layer order dialog on the order on screen, while there is another to choose', () => {
    const order = layerOrder();
    const landed = { creases: 3, status: 'landed' as const, orders: 1 };
    const button = (
      collapse: Partial<FoldCreaseCollapseWindowView>,
      extra: Partial<FoldToolWindowView> = {}
    ) => foldToolWindow(t, view(collapse, extra), verbs(), HOST)!.footer!.layerOrder!;
    // The creases keep one order, and stack in others too: the words say no more than before.
    const kept = button({ ...landed, layerOrder: order });
    expect(kept).toMatchObject({ label: 'Edit layer order…', disabled: false });
    expect(status({ ...landed, layerOrder: order })?.status).toBe('Folds flat.');
    kept.open();
    expect(order.open).toHaveBeenCalledTimes(1);
    kept.prefetch?.();
    expect(order.prefetch).toHaveBeenCalledTimes(1);
    // Greyed in its place: nothing set, being worked out, refused, one order only, or in 3D.
    for (const collapse of [
      {},
      { creases: 1, status: 'working' as const },
      { creases: 1, status: 'refused' as const, problem: 'vertex' as const },
      landed,
      { ...landed, layerOrder: null },
      { ...landed, spatial: true },
      // The order on screen has not landed, or the dialog is open on it.
      { ...landed, layerOrder: layerOrder({ ready: false }) },
      { ...landed, layerOrder: layerOrder({ busy: true }) },
    ]) {
      expect(button(collapse)).toMatchObject({ label: 'Edit layer order…', disabled: true });
    }
    expect(button({ ...landed, layerOrder: order }, { readOnly: 'locked' }).disabled).toBe(true);
  });

  it('says why the Layer order dialog did not open, or its order was not added, and still collapses', () => {
    const landed = { creases: 3, status: 'landed' as const, orders: 1 };
    const failed = (at: FoldCollapseConstraints['failed']) =>
      foldToolWindow(
        t,
        view({ ...landed, layerOrder: layerOrder({ failed: at }) }),
        verbs(),
        HOST
      )!;
    expect(failed('open').creaseCollapse).toMatchObject({
      status: 'The Layer order dialog can’t read this step’s layers.',
      refused: true,
    });
    expect(failed('apply').creaseCollapse).toMatchObject({
      status: 'That order could not be added as a step. Open the dialog and try again.',
      refused: true,
    });
    // The order on screen is still the one Collapse adds, and the dialog can be asked again.
    expect(failed('apply').footer).toMatchObject({
      layerOrder: { disabled: false },
      commit: { disabled: false },
    });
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

  it('holds the angle a click folds to in Fold’s own Fold angle row, with no reach', () => {
    const bound = verbs();
    const angle = foldToolWindow(t, view({ angle: 90 }), bound, HOST)!.creaseCollapse!.angle;
    expect(angle).toMatchObject({
      label: 'Fold angle',
      value: 90,
      min: 0,
      max: 180,
      step: 1,
      bigStep: 15,
      // 1° to 180°, as along a line: at 0° nothing folds, and Auxiliary is the letter for that.
      range: { from: 1, to: 180 },
      blocked: {},
      disabled: false,
      exact: {
        label: 'Exact fold angle, in degrees',
        title: 'Type an exact angle',
        widest: 179.99,
      },
    });
    expect(angle.detents).toEqual([0, 45, 90, 135, 180].map((value) => ({ value })));
    // Said as a valley's is: one concept, one control.
    const valleys = foldAngleControl(t, { value: 45.123, reach: null }, { commit: vi.fn() }, false);
    expect([angle.format(45.123), angle.exact.text(45.123)]).toEqual([
      valleys.format(45.123),
      valleys.exact.text(45.123),
    ]);
    expect(angle.format(45.123)).toBe('45.12°');
    angle.set(45, 'typed');
    expect(bound.creaseCollapse.setAngle.mock.lastCall?.[0]).toBe(45);
    // Enter on its slider collapses, as a valley's commits its fold.
    angle.commit();
    expect(bound.commit).toHaveBeenCalledTimes(1);
  });

  it('keeps the Fold angle row in its place, disabled, with Auxiliary in hand and when nothing can change', () => {
    expect(status({ to: 'open' })?.angle.disabled).toBe(true);
    expect(status({ to: 'mountain' })?.angle.disabled).toBe(false);
    const locked = foldToolWindow(t, view({}, { readOnly: 'locked' }), verbs(), HOST)!;
    expect(locked.creaseCollapse?.angle.disabled).toBe(true);
  });

  it('says a Collapse folded short of flat folds in 3D, with no orders to count', () => {
    const spatial = foldToolWindow(
      t,
      view({ creases: 1, status: 'landed', orders: 1, spatial: true }),
      verbs(),
      HOST
    )!;
    expect(spatial.creaseCollapse).toMatchObject({ status: 'Folds in 3D.', refused: false });
    expect(spatial.footer?.commit.disabled).toBe(false);
    expect(spatial.footer?.lead?.disabled).toBe(false);
  });

  it('says why the creases set do not fold in 3D: Edit’s sentence for one vertex, counted for several', () => {
    const closure = (over: Record<string, unknown> = {}) => ({
      id: 'CheckCamv-1',
      kind: 'SpatialClosure',
      severity: 'error',
      point: { x: 0.5, y: 0.5 },
      rule: 'Closure',
      residual_degrees: 30,
      ...over,
    });
    const refused = (
      findings: FoldCreaseCollapseWindowView['findings'],
      problem: FoldCreaseCollapseWindowView['problem'] = 'closure'
    ) => status({ creases: 2, status: 'refused', problem, findings });
    expect(refused([closure()])).toMatchObject({
      status: 'The creases here do not close up: 30° off.',
      refused: true,
    });
    // Edit's ✕ beside the words, as beside a flat vertex's.
    expect(refused([closure()])?.glyphs.map((glyph) => glyph.id)).toEqual(['CheckCamv-1']);
    // Edit says every crease at a rigid vertex must lie flat: a Collapse's can't fold part way.
    expect(refused([closure({ rule: 'Rigid' })])?.status).toBe(
      'The creases at the marked point can’t fold part way.'
    );
    expect(refused([closure(), closure({ id: 'CheckCamv-2', rule: 'Rigid' })])?.status).toBe(
      'The creases at the 2 marked points don’t fold to these angles.'
    );
    // A vertex the gate names that Edit does not mark is Edit's ✕, with no sentence of Edit's.
    const gates = {
      id: 'import_not_foldable_3d-1',
      kind: 'import_not_foldable_3d',
      severity: 'error',
      point: { x: 0.5, y: 0.5 },
    };
    expect(refused([gates])?.status).toBe(
      'The creases at the marked point don’t fold to these angles.'
    );
    expect(refused([gates], 'crossing')).toMatchObject({
      status: 'At these angles the paper passes through itself.',
      glyphs: [],
    });
    expect(refused([gates], 'shape')?.status).toBe(
      'At these angles the creases don’t make a shape paper can take.'
    );
    expect(refused([], 'order-3d')?.status).toBe(
      'No way was found to stack the layers at these angles.'
    );
    expect(refused([], 'order-3d-slow')?.status).toBe(
      'Working out how the layers stack at these angles took too long.'
    );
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
    expect(locked.creaseCollapse?.angle.disabled).toBe(true);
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
