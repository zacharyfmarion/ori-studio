import { describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import type { FoldCrossSection } from '../engine/foldEngineWire';
import { FOLD_DIVIDE_DEFAULT, type FoldDivideSettings } from './foldToolState';
import {
  foldToolWindow,
  type FoldPlacementWindowView,
  type FoldPreview,
  type FoldToolHost,
  type FoldToolWindowVerbs,
  type FoldToolWindowView,
} from './foldToolWindow';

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
    cancel: vi.fn(),
    commit: vi.fn(),
  } satisfies FoldToolWindowVerbs;
}

const mouse: FoldToolHost = { coarse: false, alt: 'Option' };
const finger: FoldToolHost = { coarse: true, alt: 'Alt' };

const view = (extra: Partial<FoldToolWindowView> = {}): FoldToolWindowView => ({
  tool: 'valley',
  lineMode: 'axiom-2',
  readOnly: null,
  picks: 0,
  preview: null,
  ...extra,
});

/** Two flaps of two layers each at the line: the square folded in half twice. */
const section: FoldCrossSection = {
  line: { n: [0, 1], d: 0.5 },
  side: 'positive',
  from: { x: 0, y: 0.5 },
  to: { x: 1, y: 0.5 },
  flaps: [
    { faces: [2, 3], witness: [0.2, 0.7] },
    { faces: [0, 1], witness: [0.2, 0.2] },
  ],
  rows: [
    { faces: [3], spans: [[0, 1]], flap: 0, witness: [0.2, 0.7], crossed: true },
    { faces: [2], spans: [[0, 1]], flap: 0, witness: [0.8, 0.7], crossed: true },
    { faces: [1], spans: [[0, 1]], flap: 1, witness: [0.8, 0.2], crossed: true },
    { faces: [0], spans: [[0, 1]], flap: 1, witness: [0.2, 0.2], crossed: true },
  ],
  intervals: [{ start: 0, end: 1, faces: [3, 2, 1, 0], rows: [0, 1, 2, 3] }],
  order: { kind: 'layered', unordered: [] },
  layers: 4,
  joins: [{ upper: 0, lower: 1, at: 1 }],
};

const preview = (extra: Partial<FoldPreview> = {}): FoldPreview => ({
  section,
  interval: null,
  seed: 'all',
  added: [],
  refused: null,
  landing: false,
  ...extra,
});

describe('foldToolWindow while the line is located', () => {
  it('numbers the line mode’s clicks, marks the one in hand, and ends on picking the fold', () => {
    const model = foldToolWindow(t, view({ picks: 1 }), verbs(), mouse);
    expect(model?.phase).toBe('locate');
    expect(model?.title).toBe('Valley fold');
    expect(model?.meta).toBe('1 setting');
    expect(model?.instructions.items).toEqual([
      'Click the point to move.',
      'Click where it should land.',
      'Pick the fold and the layers, then press Enter.',
    ]);
    expect(model?.instructions.current).toBe(1);
    expect(model?.instructions.notes).toEqual([
      'Points snap to corners, marks, crease crossings, midpoints and edges.',
      'Hold Option to put a point down anywhere, without snapping.',
      'Esc clears the picks.',
    ]);
    expect(model?.kind).toBeNull();
    expect(model?.footer).toBeNull();
  });

  it('gives every line mode its own steps, in click order', () => {
    const steps = (lineMode: FoldToolWindowView['lineMode']) =>
      foldToolWindow(t, view({ lineMode }), verbs(), mouse)?.instructions.items.length;
    expect(steps('axiom-1')).toBe(3);
    expect(steps('axiom-5')).toBe(4);
    expect(steps('axiom-6')).toBe(5);
    expect(steps('free')).toBe(3);
    expect(steps('crease')).toBe(2);
  });

  it('offers no keys to a finger, and names the button it will tap', () => {
    const model = foldToolWindow(t, view({ tool: 'mountain' }), verbs(), finger);
    expect(model?.instructions.items.at(-1)).toBe(
      'Pick the fold and the layers, then tap Mountain fold.'
    );
    expect(model?.instructions.notes).toEqual([
      'Points snap to corners, marks, crease crossings, midpoints and edges.',
    ]);
    const free = foldToolWindow(t, view({ lineMode: 'free' }), verbs(), finger);
    expect(free?.instructions.notes).toEqual([
      'No snapping: the line runs exactly through the points you tap.',
    ]);
  });

  it('says tap to a finger, at every step and in every note, and click to a mouse', () => {
    const words = (host: typeof finger, lineMode: FoldToolWindowView['lineMode']) => {
      const model = foldToolWindow(t, view({ lineMode }), verbs(), host);
      return [...(model?.instructions.items ?? []), ...(model?.instructions.notes ?? [])].join(' ');
    };
    for (const lineMode of [
      'axiom-1',
      'axiom-2',
      'axiom-3',
      'axiom-4',
      'axiom-5',
      'axiom-6',
      'axiom-7',
      'free',
      'crease',
    ] as const) {
      expect(words(finger, lineMode), lineMode).not.toMatch(/\bclick/i);
      expect(words(finger, lineMode), lineMode).toMatch(/\bTap\b/);
      expect(words(mouse, lineMode), lineMode).not.toMatch(/\btap\b/i);
    }
    expect(
      foldToolWindow(t, view({ lineMode: 'axiom-2' }), verbs(), finger)?.instructions.items.slice(
        0,
        2
      )
    ).toEqual(['Tap the point to move.', 'Tap where it should land.']);
    // The layers' help, once there is a fold to pick them for.
    expect(foldToolWindow(t, view({ preview: preview() }), verbs(), finger)?.layers?.help).toMatch(
      /^Tap a layer/
    );
    expect(foldToolWindow(t, view({ preview: preview() }), verbs(), mouse)?.layers?.help).toMatch(
      /^Click a layer/
    );
  });

  it('says when a line drawn on the crease pattern runs through its points as they lie folded', () => {
    const across = foldToolWindow(
      t,
      view({ lineMode: 'free', picks: 2, preview: preview({ acrossLayers: true }) }),
      verbs(),
      mouse
    );
    expect(across?.instructions.notes).toEqual([
      'These points lie on layers that are folded apart, so the line runs through them where they lie in the folded form. The crease pattern shows the creases it makes.',
    ]);
    const drawn = foldToolWindow(
      t,
      view({ lineMode: 'free', picks: 2, preview: preview() }),
      verbs(),
      mouse
    );
    expect(drawn?.instructions.notes).toEqual([]);
  });

  it('keeps the step in hand inside the list once every reference is picked', () => {
    expect(foldToolWindow(t, view({ picks: 9 }), verbs(), mouse)?.instructions.current).toBe(2);
  });

  it('offers every line mode in the select, and passes on a choice that is one', () => {
    const calls = verbs();
    const select = foldToolWindow(t, view(), calls, mouse)?.lineMode;
    expect(select?.label).toBe('Locate line');
    expect(select?.value).toBe('axiom-2');
    expect(select?.options.map((option) => option.label)).toEqual([
      'Axiom 1: through two points',
      'Axiom 2: point onto point',
      'Axiom 3: edge onto edge',
      'Axiom 4: perpendicular through a point',
      'Axiom 5: point onto a line, through a point',
      'Axiom 6: two points onto two lines',
      'Axiom 7: point onto a line, perpendicular',
      'Free line',
      'Existing crease',
    ]);
    select?.set('crease');
    select?.set('not-a-mode');
    expect(calls.selectLineMode.mock.calls).toEqual([['crease']]);
  });
});

describe('foldToolWindow with a fold under preview', () => {
  it('shows the kind, the moving side, the layers and the footer, and binds each', () => {
    const calls = verbs();
    const model = foldToolWindow(t, view({ preview: preview() }), calls, mouse);
    expect(model?.phase).toBe('preview');
    expect(model?.meta).toBe('3 settings');
    expect(model?.instructions.items).toEqual(['Pick which layers move.', 'Press Enter to fold.']);
    expect(model?.lineMode).toBeNull();

    expect(model?.kind?.value).toBe('valley');
    expect(model?.kind?.options.map((option) => option.label)).toEqual([
      'Valley fold',
      'Mountain fold',
      'Precrease',
    ]);
    model?.kind?.set('precrease');
    expect(calls.selectTool).toHaveBeenCalledWith('precrease');

    expect(model?.movingSide?.swapLabel).toBe('Swap');
    model?.movingSide?.swap();
    expect(calls.swapSide).toHaveBeenCalledTimes(1);

    expect(model?.layers?.summary).toBe('4 of 4 layers moving');
    expect(model?.layers?.picker?.rows.map((row) => row.state)).toEqual([
      'picked',
      'picked',
      'picked',
      'picked',
    ]);
    expect(model?.layers?.chips.map((chip) => chip.pressed)).toEqual([true, true]);
    model?.layers?.toggle(1);
    model?.layers?.hover(0);
    expect(calls.toggleFlap).toHaveBeenCalledWith(1);
    expect(calls.hoverFlap).toHaveBeenCalledWith(0);

    expect(model?.footer?.cancel?.label).toBe('Cancel');
    expect(model?.footer?.cancel?.shortcut).toBe('viewport.cancel');
    expect(model?.footer?.commit).toMatchObject({
      label: 'Valley fold',
      shortcut: 'fold.commit',
      disabled: false,
    });
    model?.footer?.commit.run();
    model?.footer?.cancel?.run();
    expect(calls.commit).toHaveBeenCalledTimes(1);
    expect(calls.cancel).toHaveBeenCalledTimes(1);
    expect(model?.refusal).toBeNull();
  });

  it('reads a narrowed seed and what the fold moved besides', () => {
    const model = foldToolWindow(
      t,
      view({ preview: preview({ seed: [1], added: [] }) }),
      verbs(),
      mouse
    );
    expect(model?.layers?.summary).toBe('2 of 4 layers moving');
    expect(model?.layers?.chips.map((chip) => chip.pressed)).toEqual([false, true]);
    const anyway = foldToolWindow(
      t,
      view({ preview: preview({ seed: [1], added: [0] }) }),
      verbs(),
      mouse
    );
    expect(anyway?.layers?.summary).toBe('4 of 4 layers moving');
    expect(anyway?.layers?.chips.map((chip) => chip.added)).toEqual([true, false]);
  });

  it('says it is still finding the layers until the section arrives', () => {
    const model = foldToolWindow(t, view({ preview: preview({ section: null }) }), verbs(), mouse);
    expect(model?.layers?.picker).toBeNull();
    expect(model?.layers?.summary).toBeNull();
    expect(model?.layers?.finding).toBe('Finding the layers at the line…');
    expect(model?.layers?.chips).toEqual([]);
  });

  it('refuses to commit while the fold is landing, refused or read-only, and offers the fixes', () => {
    const commit = (extra: Partial<FoldToolWindowView>) =>
      foldToolWindow(t, view(extra), verbs(), mouse)?.footer?.commit.disabled;
    expect(commit({ preview: preview({ landing: true }) })).toBe(true);
    expect(commit({ preview: preview(), readOnly: 'locked' })).toBe(true);

    const calls = verbs();
    const refused = foldToolWindow(
      t,
      view({
        preview: preview({
          seed: [1],
          refused: {
            refusal: { code: 'closure_adds_flaps', added: [0] },
            fixes: [{ fix: 'include_flaps', flaps: [0] }, { fix: 'opposite_direction' }],
          },
        }),
      }),
      calls,
      mouse
    );
    expect(refused?.footer?.commit.disabled).toBe(true);
    expect(refused?.refusal?.title).toBe('More flaps would move');
    // The engine's flap 0 is the top flap at the line: Flap 1 on screen, as its chip says.
    expect(refused?.refusal?.actions.map((action) => action.label)).toEqual([
      'Include flap 1',
      'Mountain fold instead',
    ]);
    expect(refused?.layers?.chips.map((chip) => [chip.name, chip.needed])).toEqual([
      ['Flap 1', true],
      ['Flap 2', false],
    ]);
    refused?.refusal?.actions[0]?.run();
    expect(calls.includeFlaps).toHaveBeenCalledWith([0]);
  });

  it('says under a refusal how to try the line again, by what its last click picked, and holds a replaced line’s fixes', () => {
    const refused = {
      refusal: { code: 'closure_adds_flaps' as const, added: [0] },
      fixes: [{ fix: 'include_flaps' as const, flaps: [0] }],
    };
    const shown = (
      extra: Partial<FoldPreview>,
      host: FoldToolHost = mouse,
      readOnly: FoldToolWindowView['readOnly'] = null
    ) =>
      foldToolWindow(
        t,
        view({ picks: 2, readOnly, preview: preview({ seed: [1], refused, ...extra }) }),
        verbs(),
        host
      )?.refusal;
    expect(shown({ retry: 'point' })?.retry).toBe(
      'Click another point to use it instead of the last one. Esc clears the picks.'
    );
    expect(shown({ retry: 'line' })?.retry).toBe(
      'Click another edge or crease to use it instead of the last one. Esc clears the picks.'
    );
    expect(shown({ retry: 'crease' })?.retry).toBe(
      'Click another crease or folded edge to fold along it instead. Esc clears the picks.'
    );
    // A free line's end that snaps to nothing: a click there picks layers, so only Esc starts over.
    expect(shown({ retry: 'free' })?.retry).toBe('Esc clears the picks.');
    expect(shown({ retry: 'point' }, finger)?.retry).toBe(
      'Tap another point to use it instead of the last one, or tap Cancel to start over.'
    );
    expect(shown({ retry: 'crease' }, finger)?.retry).toBe(
      'Tap another crease or folded edge to fold along it instead, or tap Cancel to start over.'
    );
    expect(shown({ retry: 'free' }, finger)?.retry).toBe('Tap Cancel to start over.');
    // Nothing can be clicked on a read-only sequence, and nothing is retried without a refusal.
    expect(shown({ retry: 'point' }, mouse, 'newer')?.retry).toBeUndefined();
    expect(
      foldToolWindow(t, view({ picks: 2, preview: preview({ retry: 'point' }) }), verbs(), mouse)
        ?.refusal
    ).toBeNull();
    // Its fixes are the line's on show: a replaced line's, held while this one is answered, cannot be taken.
    expect(shown({ retry: 'point' })?.actions.every((action) => !action.disabled)).toBe(true);
    const held = shown({ retry: 'point', held: true, retaken: true, landing: true });
    expect(held?.actions.length).toBeGreaterThan(0);
    expect(held?.actions.every((action) => action.disabled)).toBe(true);
    expect(held?.retry).toBe(
      'Click another point to use it instead of the last one. Esc clears the picks.'
    );
  });

  it('holds the controls on a read-only sequence', () => {
    const model = foldToolWindow(
      t,
      view({ preview: preview(), readOnly: 'newer' }),
      verbs(),
      mouse
    );
    expect(model?.kind?.disabled).toBe(true);
    expect(model?.movingSide?.disabled).toBe(true);
    expect(model?.layers?.disabled).toBe(true);
    expect(model?.footer?.cancel?.disabled).toBe(false);
    expect(foldToolWindow(t, view({ readOnly: 'newer' }), verbs(), mouse)?.lineMode?.disabled).toBe(
      true
    );
  });
});

describe('foldToolWindow’s row for where a precrease goes', () => {
  const inserting: FoldPlacementWindowView = { placement: 'insert', row: { value: 'insert' } };
  const placing = () => ({ ...verbs(), setPlacement: vi.fn() });
  const precrease = (extra: Partial<FoldToolWindowView> = {}) =>
    view({ tool: 'precrease', picks: 2, preview: preview(), placement: inserting, ...extra });

  it('offers Insert and New branch above the pair, the choice shown, and passes a pick on', () => {
    const calls = placing();
    const footer = foldToolWindow(t, precrease(), calls, mouse)?.footer;
    expect(footer?.placement).toMatchObject({
      label: 'Where the crease goes',
      value: 'insert',
      disabled: false,
      note: null,
    });
    expect(
      footer?.placement?.options.map((option) => [option.value, option.short, option.disabled])
    ).toEqual([
      ['insert', 'Insert', false],
      ['branch', 'New branch', false],
    ]);
    // Each says what it does in its tooltip.
    expect(footer?.placement?.options.every((option) => option.label.length > 0)).toBe(true);
    footer?.placement?.set('branch');
    expect(calls.setPlacement).toHaveBeenCalledWith('branch');
    // The pair is as it was.
    expect([footer?.cancel?.label, footer?.commit.label]).toEqual(['Cancel', 'Precrease']);
    const branching = foldToolWindow(
      t,
      precrease({ placement: { placement: 'branch', row: { value: 'branch' } } }),
      calls,
      mouse
    );
    expect(branching?.footer?.placement?.value).toBe('branch');
  });

  it('offers no row where the placement gives none, for any other fold, while the line is located, or with no verb', () => {
    const calls = placing();
    // At the tip, above a locked step, on a read-only sequence: one way only.
    for (const placement of [
      { placement: 'append', row: null },
      { placement: 'branch', row: null },
    ] satisfies FoldPlacementWindowView[]) {
      expect(foldToolWindow(t, precrease({ placement }), calls, mouse)?.footer).not.toHaveProperty(
        'placement'
      );
    }
    // A valley branches: the row is a precrease's alone (plan D2).
    expect(
      foldToolWindow(t, precrease({ tool: 'valley' }), calls, mouse)?.footer
    ).not.toHaveProperty('placement');
    // No footer until the line previews.
    expect(
      foldToolWindow(t, precrease({ picks: 1, preview: null }), calls, mouse)?.footer
    ).toBeNull();
    expect(foldToolWindow(t, precrease(), verbs(), mouse)?.footer).not.toHaveProperty('placement');
  });

  it('holds the row in place, disabled, while it is asked to', () => {
    const model = foldToolWindow(
      t,
      precrease({ placement: { ...inserting, disabled: true } }),
      placing(),
      mouse
    );
    expect(model?.footer?.placement).toMatchObject({ value: 'insert', disabled: true });
  });
});

describe('foldToolWindow for the other tools', () => {
  it('says how to use the Divide line', () => {
    const model = foldToolWindow(t, view({ tool: 'divide-line' }), verbs(), mouse);
    expect(model?.phase).toBe('divide');
    expect(model?.title).toBe('Divide line');
    expect(model?.meta).toBe('Instructions');
    expect(model?.instructions.items).toEqual([
      'Click an edge or crease to divide it.',
      'Use the new points as references for any fold.',
    ]);
    // The step says what can be divided: no note says it again.
    expect(model?.instructions.notes).toEqual([]);
  });

  it('locates the reverse fold’s line, then names the window for the kind it folds', () => {
    const locating = foldToolWindow(t, view({ tool: 'inside-reverse' }), verbs(), mouse);
    expect(locating).toMatchObject({ phase: 'locate', title: 'Reverse fold', kind: null });
    expect(locating?.lineMode?.value).toBe('axiom-2');
    // Once the line is in, the flaps that reverse are picked: no plain fold's kind.
    expect(locating?.instructions.items.at(-1)).toBe('Pick which flaps reverse, then press Enter.');
    const reverse = {
      kind: 'outside' as const,
      kinds: ['outside' as const],
      known: true,
      ways: 0,
      way: 0,
      orders: 0,
      order: 0,
    };
    const previewing = foldToolWindow(
      t,
      view({ tool: 'inside-reverse', preview: preview(), reverse }),
      verbs(),
      mouse
    );
    expect(previewing).toMatchObject({
      phase: 'preview',
      title: 'Outside reverse fold',
      kind: null,
    });
    // Only the outside fits: the title names it, and there is no kind to choose.
    expect(previewing?.compound?.kind).toBeNull();
    expect(previewing?.meta).toBe('2 settings');
    expect(previewing?.compound?.opening).toBeNull();
    expect(previewing?.footer?.commit.label).toBe('Outside reverse fold');
    // Both fit: the kind is the folder's to choose.
    const both = foldToolWindow(
      t,
      view({
        tool: 'inside-reverse',
        preview: preview(),
        reverse: { ...reverse, kinds: ['inside', 'outside'] },
      }),
      verbs(),
      mouse
    );
    expect(both?.compound?.kind?.options.map((option) => [option.value, option.disabled])).toEqual([
      ['inside', false],
      ['outside', false],
    ]);
    expect(both?.compound?.kind?.note).toBe('Both kinds fit here: choose which way the tip goes.');
  });

  it('names the flaps a refused tip can open by their chips, when the engine lists only those', () => {
    const reverse = {
      kind: 'inside' as const,
      kinds: ['inside' as const],
      known: true,
      ways: 0,
      way: 0,
      orders: 0,
      order: 0,
    };
    const bottom = section.flaps[1]!;
    const refused = {
      refusal: { code: 'reverse_no_opening' as const, faces: [2], cause: 'no_spine' as const },
      fixes: [{ fix: 'pick_flap' as const, flaps: [bottom] }],
    };
    const bound = verbs();
    const model = foldToolWindow(
      t,
      view({ tool: 'inside-reverse', preview: preview({ refused }), reverse }),
      bound,
      mouse
    );
    // The chips read Flap 1 for the top flap, Flap 2 for the bottom one: the one the fix lists.
    expect(model?.layers?.chips.map((chip) => chip.name)).toEqual(['Flap 1', 'Flap 2']);
    expect(model?.refusal?.actions.map((action) => action.label)).toEqual(['Reverse flap 2 only']);
    model?.refusal?.actions[0]?.run();
    expect(bound.pickFlap).toHaveBeenCalledWith(bottom);
  });

  it('offers the Divide line’s count, its exact ratio, and clearing the marks made here', () => {
    const setDivide = vi.fn();
    const clearMarks = vi.fn();
    const divide = (settings: Partial<FoldDivideSettings>, marks = 2) => ({
      settings: { ...FOLD_DIVIDE_DEFAULT, ...settings },
      marks,
    });
    const bound = { ...verbs(), setDivide, clearMarks };
    const counted = foldToolWindow(
      t,
      view({ tool: 'divide-line', divide: divide({}) }),
      bound,
      mouse
    )?.divide;
    expect(counted?.parts).toMatchObject({ value: 2, min: 2, max: 32 });
    expect(counted?.ratio).toBeNull();
    expect(counted?.clear).toMatchObject({ label: 'Clear the 2 marks made here', disabled: false });
    counted?.clear.run();
    expect(clearMarks).toHaveBeenCalled();

    const ratio = foldToolWindow(
      t,
      view({ tool: 'divide-line', divide: divide({ mode: 'ratio' }, 0) }),
      bound,
      mouse
    )?.divide;
    expect(ratio?.parts).toBeNull();
    expect(ratio?.ratio?.readout).toBe('Computed ratio 1 : 1');
    expect(ratio?.clear.disabled).toBe(true);
    // Edit's ratio fields' spelling: a radical is accepted, nonsense is not.
    expect(ratio?.ratio?.right.set('sqrt(2)')).toBe(true);
    expect(setDivide).toHaveBeenLastCalledWith({ ratio: { a: 1, b: 0, c: 0, d: 0, e: 1, f: 2 } });
    expect(ratio?.ratio?.left.set('two')).toBe(false);
    // Without the verbs, a surface offers none.
    expect(
      foldToolWindow(t, view({ tool: 'divide-line', divide: divide({}) }), verbs(), mouse)?.divide
    ).toBeNull();
  });
});

describe('foldToolWindow for a precrease of part of its line', () => {
  const precrease = (extra: Partial<FoldToolWindowView> = {}) =>
    view({ tool: 'precrease', extent: { mode: 'pinch', picked: 0 }, ...extra });
  const withExtent = () => ({ ...verbs(), setExtent: vi.fn() });

  it('offers the extent from the start, and adds its clicks along the line to the steps', () => {
    const calls = withExtent();
    const model = foldToolWindow(t, precrease(), calls, {
      ...mouse,
      keyLabel: (id) => (id === 'fold.cycleExtent' ? 'E' : undefined),
    });
    expect(model?.meta).toBe('2 settings');
    expect(model?.extent).toMatchObject({ label: 'Extent', value: 'pinch' });
    expect(model?.extent?.options.map((option) => option.short)).toEqual([
      'Whole line',
      'Segment',
      'Pinch',
    ]);
    // The key that steps through the extents is said under them, not in the instructions above the Fold row.
    expect(model?.extent?.note).toBe(
      'Crease only a short mark, centred on a point you click along the line. Press E to step through the extents.'
    );
    expect(model?.instructions.items).toEqual([
      'Click the point to move.',
      'Click where it should land.',
      'Click where to pinch along the line.',
      'Pick the fold and the layers, then press Enter.',
    ]);
    expect(model?.instructions.notes).not.toContain('Press E to step through the extents.');
    model?.extent?.set('segment');
    expect(calls.setExtent).toHaveBeenCalledWith('segment');
    // The whole line says nothing more, and another tool has no extent.
    const whole = foldToolWindow(
      t,
      precrease({ extent: { mode: 'whole', picked: 0 } }),
      calls,
      mouse
    );
    expect(whole?.extent?.note).toBeNull();
    expect(whole?.instructions.items).toHaveLength(3);
    expect(
      foldToolWindow(t, view({ extent: { mode: 'pinch', picked: 0 } }), calls, mouse)?.extent
    ).toBeUndefined();
  });

  it('says the same above the Fold row as a valley, its key under Extent, so switching between them moves nothing above it', () => {
    const keys = {
      ...mouse,
      keyLabel: (id: string) => (id === 'fold.cycleExtent' ? 'E' : undefined),
    } as FoldToolHost;
    const calls = withExtent();
    const angle = {
      value: 180,
      reach: { range: { from: 1, to: 180 }, touch: null, standing: null, below: null, above: null },
    };
    for (const picks of [0, 2]) {
      const shown = picks > 0 ? preview({ angle }) : null;
      const precreased = foldToolWindow(
        t,
        precrease({ picks, extent: { mode: 'whole', picked: 0 }, preview: shown }),
        calls,
        keys
      );
      const valley = foldToolWindow(
        t,
        view({ picks, preview: shown, extent: { mode: 'whole', picked: 0 } }),
        calls,
        keys
      );
      expect(precreased?.instructions).toEqual(valley?.instructions);
      if (picks > 0) expect(precreased?.meta).toBe(valley?.meta);
      expect(precreased?.extent?.note).toBe('Press E to step through the extents.');
    }
  });

  it('marks the click along the line in hand and holds the commit until every point is in', () => {
    const model = foldToolWindow(
      t,
      precrease({
        picks: 2,
        extent: { mode: 'segment', picked: 1 },
        preview: preview({ incomplete: true }),
      }),
      withExtent(),
      mouse
    );
    expect(model?.phase).toBe('preview');
    expect(model?.meta).toBe('4 settings');
    expect(model?.instructions.items).toEqual([
      'Click where the crease starts along the line.',
      'Click where it ends.',
      'Pick which layers move.',
      'Press Enter to fold.',
    ]);
    expect(model?.instructions.current).toBe(1);
    expect(model?.instructions.notes).toEqual([
      'Points snap to where the line crosses creases, edges and marks, to points on it, and to its middle.',
      'Hold Option to put a point down anywhere, without snapping.',
      'Esc takes back the last point.',
    ]);
    expect(model?.footer?.commit).toMatchObject({ label: 'Precrease', disabled: true });
    // Every point in: the layers are next, and a pinch is committed by its own name.
    const pinched = foldToolWindow(
      t,
      precrease({ picks: 2, extent: { mode: 'pinch', picked: 1 }, preview: preview() }),
      withExtent(),
      finger
    );
    expect(pinched?.instructions.current).toBe(1);
    expect(pinched?.instructions.items.at(-1)).toBe('Tap Pinch to fold.');
    expect(pinched?.instructions.notes).toEqual([]);
    expect(pinched?.footer?.commit).toMatchObject({ label: 'Pinch', disabled: false });
  });

  it('words a partial precrease’s refusal, with the fixes the tool can make', () => {
    const calls = {
      ...withExtent(),
      useWholeLine: vi.fn(),
      pinchInstead: vi.fn(),
      throughAllLayers: vi.fn(),
    };
    const refused = (code: string, mode: 'segment' | 'pinch', seed: FoldPreview['seed'] = 'all') =>
      foldToolWindow(
        t,
        precrease({
          picks: 2,
          extent: { mode, picked: mode === 'segment' ? 2 : 1 },
          preview: preview({ seed, refused: { refusal: { code } as never, fixes: [] } }),
        }),
        calls,
        mouse
      )?.refusal;
    const short = refused('extent_too_short', 'segment');
    expect(short?.title).toBe('Too short to crease');
    expect(short?.actions.map((action) => action.label)).toEqual([
      'Pinch there instead',
      'Use the whole line',
    ]);
    short?.actions[0]?.run();
    expect(calls.pinchInstead).toHaveBeenCalled();
    const layers = refused('extent_misses_layers', 'pinch', [0]);
    expect(layers?.title).toBe('No layer to crease there');
    expect(layers?.actions.map((action) => action.label)).toEqual([
      'Crease through all layers',
      'Use the whole line',
    ]);
    layers?.actions[0]?.run();
    expect(calls.throughAllLayers).toHaveBeenCalled();
    // Through every layer already: only the whole line.
    expect(refused('extent_misses_layers', 'pinch')?.actions.map((action) => action.label)).toEqual(
      ['Use the whole line']
    );
    expect(refused('mark_on_crease', 'pinch')?.actions).toEqual([]);
  });
});

describe('foldToolWindow for a precrease through chosen layers', () => {
  // Layers 1 and 2 are one piece folded where the line crosses; 3 and 4 are each alone.
  const picks = [
    { rows: [0, 1], faces: [3, 2], joins: [] },
    { rows: [0, 1], faces: [3, 2], joins: [] },
    { rows: [2], faces: [1], joins: [] },
    { rows: [3], faces: [0], joins: [] },
  ];
  const layersOf = (chosen: number[], hovered: number | null = null): FoldPreview['layers'] => ({
    offered: [true, true, true, true],
    picks,
    chosen,
    creased: chosen,
    hovered,
  });
  const layered = (layers: FoldPreview['layers'], calls = verbs()) =>
    foldToolWindow(
      t,
      view({
        tool: 'precrease',
        lineMode: 'axiom-2',
        picks: 2,
        preview: preview({ seed: [], layers }),
      }),
      { ...calls, toggleLayer: vi.fn(), hoverLayer: vi.fn() },
      mouse
    )!.layers!;

  it('selects the layers picked as one, counts them, and says why they crease together', () => {
    const section = layered(layersOf([0, 1]));
    expect(section.picker?.rows.map((row) => row.state)).toEqual([
      'picked',
      'picked',
      'excluded',
      'excluded',
    ]);
    expect(section.summary).toBe('2 of 4 layers moving');
    expect(section.joined).toBe(
      'Layers 1 and 2 are joined by a fold the line crosses, so they crease together.'
    );
  });

  it('explains the pick under the pointer, else the one chosen, and says nothing of a layer alone', () => {
    // Hovering layer 1 explains it before it is picked.
    expect(layered(layersOf([], 0)).joined).toBe(
      'Layers 1 and 2 are joined by a fold the line crosses, so they crease together.'
    );
    // A layer alone, chosen or hovered, needs no reason.
    expect(layered(layersOf([2], 3)).joined).toBeNull();
    expect(layered(layersOf([])).joined).toBeNull();
    // Hovering a lone layer keeps the chosen pair's reason.
    expect(layered(layersOf([0, 1], 3)).joined).toBe(
      'Layers 1 and 2 are joined by a fold the line crosses, so they crease together.'
    );
  });

  it('hands a row’s pick and the row under the pointer to the canvas', () => {
    const calls = { ...verbs(), toggleLayer: vi.fn(), hoverLayer: vi.fn() };
    const section = foldToolWindow(
      t,
      view({
        tool: 'precrease',
        lineMode: 'axiom-2',
        picks: 2,
        preview: preview({ seed: [], layers: layersOf([]) }),
      }),
      calls,
      mouse
    )!.layers!;
    section.toggleLayer?.(1);
    section.hoverLayer?.(1);
    section.hoverLayer?.(null);
    expect(calls.toggleLayer).toHaveBeenCalledWith(1);
    expect(calls.hoverLayer.mock.calls).toEqual([[1], [null]]);
  });

  it('on a 3D state picks flaps, and says only flat paper creases chosen layers alone', () => {
    const calls = { ...verbs(), toggleLayer: vi.fn(), hoverLayer: vi.fn() };
    const section = foldToolWindow(
      t,
      view({
        tool: 'precrease',
        lineMode: 'axiom-2',
        picks: 2,
        preview: preview({ seed: [0], layersFlatOnly: true }),
      }),
      calls,
      mouse
    )!.layers!;
    expect(section.flatOnly).toBe(
      'Creasing only the layers you pick needs flat paper. On a 3D model, each pick creases its whole flap.'
    );
    expect(section.joined).toBeNull();
    // Its rows pick their flaps, as every fold's do: no layer is picked alone.
    expect(section.toggleLayer).toBeUndefined();
    expect(section.hoverLayer).toBeUndefined();
    section.toggle(0);
    expect(calls.toggleFlap).toHaveBeenCalledWith(0);
    // Flat paper's precrease says nothing of it.
    expect(layered(layersOf([])).flatOnly).toBeNull();
  });
});

it('offers every construction separately for the mountain and valley lines of a pleat', () => {
  const calls = { ...verbs(), setSecondLineMode: vi.fn() };
  const model = foldToolWindow(
    t,
    view({ tool: 'pleat', lineMode: 'free', secondLineMode: 'free', picks: 2 }),
    calls,
    mouse
  )!;
  expect(model.secondLine?.options.map((option) => option.id)).toEqual(
    model.lineMode?.options.map((option) => option.id)
  );
  expect(model.secondLine?.options).toHaveLength(9);
  model.secondLine?.set('axiom-4');
  expect(calls.setSecondLineMode).toHaveBeenCalledWith('axiom-4');
  model.lineMode?.set('axiom-1');
  expect(calls.selectLineMode).toHaveBeenCalledWith('axiom-1', 'first');
});

it('names the end of a pleat that folds back: the valley’s, or with Swap the mountain’s', () => {
  const pleat = {
    tool: 'pleat',
    lineMode: 'free',
    secondLineMode: 'free',
    picks: 4,
    preview: preview(),
  } as const;
  expect(foldToolWindow(t, view(pleat), verbs(), mouse)!.instructions.items[0]).toBe(
    'Choose the flap to pleat. The end beyond the valley line folds back.'
  );
  expect(
    foldToolWindow(t, view({ ...pleat, pleatEnd: 'mountain' }), verbs(), mouse)!.instructions
      .items[0]
  ).toBe('Choose the flap to pleat. The end beyond the mountain line folds back.');
});

it('says while a pleat’s layer orders are searched for, beside the Escape that stops it, and that a confirmation made meanwhile waits', () => {
  const pleat = { tool: 'pleat', lineMode: 'free', secondLineMode: 'free', picks: 4 } as const;
  const found = foldToolWindow(t, view({ ...pleat, preview: preview() }), verbs(), mouse)!;
  expect(found.instructions.notes).toContain('Esc clears the picks.');
  const searching = foldToolWindow(
    t,
    view({ ...pleat, preview: preview({ searching: true, queued: true }) }),
    verbs(),
    mouse
  )!;
  expect(searching.instructions.notes).toEqual([
    ...found.instructions.notes,
    'Working out how the pleat’s layers can stack…',
    'Folding as soon as the preview is ready…',
  ]);
  expect(searching.footer?.cancel?.shortcut).toBe('viewport.cancel');
});

describe('foldToolWindow for a fold along a crease of a 3D state', () => {
  const reach = {
    range: { from: 0, to: 180 },
    touch: null,
    standing: 90,
    below: null,
    above: null,
  };
  const stands = (unchanged: boolean, extra: Partial<FoldPreview> = {}, made = true) =>
    view({
      lineMode: 'crease',
      picks: 1,
      preview: preview({
        angle: { value: unchanged ? 90 : 45, reach, hinge: { unchanged, made } },
        ...extra,
      }),
    });

  it('asks a crease folded already for its angle first, with its moving side and layers, and Precrease disabled with why', () => {
    const calls = verbs();
    const model = foldToolWindow(t, stands(false), calls, mouse)!;
    expect(model.phase).toBe('preview');
    expect(model.movingSide?.swapLabel).toBe('Swap');
    model.movingSide?.swap();
    expect(calls.swapSide).toHaveBeenCalled();
    expect(model.layers).not.toBeNull();
    expect(model.foldAngle?.value).toBe(45);
    expect(model.meta).toBe('4 settings');
    expect(model.instructions.items).toEqual(['Set the fold angle.', 'Press Enter to fold.']);
    expect(model.kind?.options.map((option) => [option.value, option.disabled ?? false])).toEqual([
      ['valley', false],
      ['mountain', false],
      ['precrease', true],
    ]);
    expect(model.kind?.options.find((option) => option.value === 'precrease')?.reason).toBe(
      'The crease is made already'
    );
    model.kind?.set('precrease');
    expect(calls.selectTool).not.toHaveBeenCalled();
    model.kind?.set('mountain');
    expect(calls.selectTool).toHaveBeenCalledWith('mountain');
    expect(model.footer?.commit.disabled).toBe(false);
  });

  it('folds a precrease of a 3D state as a line: its moving side, its layers, Precrease and the usual steps', () => {
    const calls = verbs();
    const model = foldToolWindow(t, stands(false, {}, false), calls, mouse)!;
    expect(model.movingSide).not.toBeNull();
    expect(model.layers).not.toBeNull();
    expect(model.meta).toBe('4 settings');
    expect(model.kind?.options.every((option) => option.disabled === undefined)).toBe(true);
    model.kind?.set('precrease');
    expect(calls.selectTool).toHaveBeenCalledWith('precrease');
    const line = foldToolWindow(
      t,
      view({ lineMode: 'crease', picks: 1, preview: preview({ angle: { value: 180, reach } }) }),
      verbs(),
      mouse
    )!;
    expect(model.instructions.items).toEqual(line.instructions.items);
  });

  it('offers nothing to commit at the angle it stands at, and no refusal', () => {
    const model = foldToolWindow(t, stands(true), verbs(), mouse)!;
    expect(model.foldAngle?.value).toBe(90);
    expect(model.footer?.commit.disabled).toBe(true);
    expect(model.footer?.cancel?.disabled).toBe(false);
    expect(model.refusal).toBeNull();
  });

  it('leaves a fold along a line, and flat paper, as they were', () => {
    const line = foldToolWindow(
      t,
      view({ lineMode: 'crease', picks: 1, preview: preview({ angle: { value: 180, reach } }) }),
      verbs(),
      mouse
    )!;
    expect(line.movingSide).not.toBeNull();
    expect(line.layers).not.toBeNull();
    expect(line.meta).toBe('4 settings');
    expect(line.kind?.options.every((option) => option.disabled === undefined)).toBe(true);
  });
});
