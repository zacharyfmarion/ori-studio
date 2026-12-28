import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { valleyAt } from '../../fold/document/foldSequence.fixtures';
import type { FoldPrecreaseOp } from '../../fold/document/foldSequenceDocument';
import type { FoldCrossSection } from '../../fold/engine/foldEngineWire';
import {
  FOLD_INSERT_FAILED,
  FOLD_INSERT_REVIEW,
  type FoldInsertAsk,
} from '../../fold/insert/foldInsertAsk';
import { foldInsertWindow, type FoldInsertWindowView } from '../../fold/insert/foldInsertWindow';
import type { FoldInsertProgress, FoldInsertUnderWay } from '../../fold/session/foldSessionInsert';
import type { FoldShortcutId } from '../../fold/tools/foldToolCatalog';
import {
  foldToolWindow,
  type FoldPreview,
  type FoldToolWindowModel,
  type FoldToolWindowVerbs,
  type FoldToolWindowView,
} from '../../fold/tools/foldToolWindow';
import { accessibleName, allByRole, byRole, queryByRole } from '../../test/roleQueries';
import { TooltipProvider } from '../ui/Tooltip';
import type { FoldOrderResolution } from '../../fold/orders/useFoldOrderResolution';
import { FoldToolWindow } from './FoldToolWindow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = i18n.t.bind(i18n);

let host: HTMLDivElement;
let root: Root;
let viewport: HTMLDivElement;

beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  viewport = document.createElement('div');
  viewport.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 764, bottom: 700, width: 764, height: 700 }) as DOMRect;
  document.body.appendChild(viewport);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  viewport.remove();
  localStorage.clear();
});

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
    { faces: [3], spans: [[0, 1]], flap: 0, witness: [0.2, 0.7], crossed: true, creased: false },
    { faces: [2], spans: [[0, 1]], flap: 0, witness: [0.8, 0.7], crossed: true, creased: false },
    { faces: [1], spans: [[0, 1]], flap: 1, witness: [0.8, 0.2], crossed: true, creased: false },
    { faces: [0], spans: [[0, 1]], flap: 1, witness: [0.2, 0.2], crossed: true, creased: false },
  ],
  intervals: [{ start: 0, end: 1, faces: [3, 2, 1, 0], rows: [0, 1, 2, 3] }],
  order: { kind: 'layered', unordered: [] },
  layers: 4,
  joins: [],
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

function render(
  view: Partial<FoldToolWindowView>,
  calls = verbs(),
  keyLabel?: (id: FoldShortcutId) => string | undefined
) {
  const model = foldToolWindow(
    t,
    { tool: 'valley', lineMode: 'axiom-2', readOnly: null, picks: 0, preview: null, ...view },
    calls,
    { coarse: false, alt: 'Alt' }
  );
  act(() =>
    root.render(
      <TooltipProvider delayDuration={0}>
        <FoldToolWindow container={viewport} model={model} keyLabel={keyLabel} />
      </TooltipProvider>
    )
  );
  return calls;
}

/** A model as the canvas would build it, drawn as it is: what a later lane sets on it (busy, a review's tone). */
function show(
  model: FoldToolWindowModel | null,
  keyLabel?: (id: FoldShortcutId) => string | undefined
) {
  act(() =>
    root.render(
      <TooltipProvider delayDuration={0}>
        <FoldToolWindow container={viewport} model={model} keyLabel={keyLabel} />
      </TooltipProvider>
    )
  );
}

/** The Precrease tool's window with its line previewed, as the canvas builds it. */
function precreaseWindow(calls = verbs()) {
  return foldToolWindow(
    t,
    {
      tool: 'precrease',
      lineMode: 'axiom-2',
      readOnly: null,
      picks: 2,
      preview: preview(),
    },
    calls,
    { coarse: false, alt: 'Alt' }
  );
}

/** No insert under way, and nothing blocked: the window as the tools made it. */
const IDLE_INSERT: FoldInsertWindowView = {
  busy: false,
  insert: { status: 'idle' },
  total: 0,
  ask: null,
  asker: null,
  blocked: null,
  confirm: () => undefined,
  cancel: () => false,
};

/** What an insert in review asks, as `foldInsertAsk` words it. */
const reviewAsk = (text: string): FoldInsertAsk => ({
  code: FOLD_INSERT_REVIEW,
  title: 'Later steps change',
  text,
  commit: 'Insert anyway',
});

/** What a failed insert asks (D9): Insert anyway, which deletes what no longer folds. */
const failedAsk = (text: string): FoldInsertAsk => ({
  code: FOLD_INSERT_FAILED,
  title: 'Insertion failed',
  text,
  commit: 'Insert anyway',
});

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

/** The same insert once it failed (D9): step b broke, and Insert anyway would delete b and c. */
const failedUnderWay = (done: number, total: number): FoldInsertProgress => ({
  ...underWayOf(done, total),
  status: 'failed',
  failure: { cause: 'broken', deletes: { path: ['b', 'c'], branches: 0, count: 2 } },
});

const fold = () => document.querySelector<HTMLElement>('[aria-label="Fold tool options"]');

describe('FoldToolWindow', () => {
  it('keeps the layer picker and tool confirmation visible until order review starts', () => {
    const calls = verbs();
    const model = foldToolWindow(
      t,
      { tool: 'mountain', lineMode: 'free', readOnly: null, picks: 2, preview: preview() },
      calls,
      { coarse: false, alt: 'Alt' }
    );
    const resolution: FoldOrderResolution = {
      key: 'order',
      inputKey: 'input',
      active: false,
      required: true,
      waiting: false,
      searching: false,
      searched: false,
      failed: false,
      index: 0,
      count: 2,
      exact: true,
      canSearch: false,
      step: vi.fn(),
      search: vi.fn(),
      stop: vi.fn(),
      back: vi.fn(),
      resume: vi.fn(),
    };
    const show = (active: boolean) =>
      act(() =>
        root.render(
          <TooltipProvider>
            <FoldToolWindow
              container={viewport}
              model={model}
              resolution={{ ...resolution, active }}
            />
          </TooltipProvider>
        )
      );
    show(false);
    expect(fold()).not.toBeNull();
    expect(document.querySelector('[aria-label="Choose layer order"]')).toBeNull();
    const confirm = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Mountain fold'
    );
    expect(confirm).toBeDefined();
    act(() => confirm!.click());
    expect(calls.commit).toHaveBeenCalledOnce();
    const chip = document.querySelector<HTMLButtonElement>('button[aria-pressed]');
    expect(chip).not.toBeNull();
    show(true);
    expect(fold()).toBeNull();
    expect(document.querySelector('[aria-label="Choose layer order"]')).not.toBeNull();
  });

  it('offers an accessible snapping switch for Free line and reflects its state', () => {
    const calls = { ...verbs(), setFreeLineSnap: vi.fn() };
    render({ lineMode: 'free', freeLineSnap: true }, calls);
    expect(byRole(fold()!, 'switch', 'Snap to points').getAttribute('aria-checked')).toBe('true');
    act(() => byRole(fold()!, 'switch', 'Snap to points').click());
    expect(calls.setFreeLineSnap).toHaveBeenCalledWith(false);
    render({ lineMode: 'free', freeLineSnap: false }, calls);
    expect(byRole(fold()!, 'switch', 'Snap to points').getAttribute('aria-checked')).toBe('false');
    expect(fold()!.textContent).toContain('No snapping');
    render({ lineMode: 'axiom-2', freeLineSnap: true }, calls);
    expect(queryByRole(fold()!, 'switch', 'Snap to points')).toBeNull();
  });

  it('locates the reverse fold’s line as every fold does', () => {
    render({ tool: 'inside-reverse', picks: 1 });
    const window = fold()!;
    expect(byRole(window, 'button', /^Reverse fold/).getAttribute('aria-expanded')).toBe('true');
    expect(byRole(window, 'combobox', 'Locate line')).toBeTruthy();
    expect(queryByRole(window, 'group', 'Kind')).toBeNull();
  });

  it('opens the Locate line list as tall as the window allows, so every construction shows without a scroll', () => {
    render({ lineMode: 'axiom-1' });
    const trigger = byRole(fold()!, 'combobox', 'Locate line');
    act(() => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    const list = document.querySelector('[role="listbox"]');
    expect(list?.querySelectorAll('[role="option"]').length).toBe(9);
    expect(list?.closest('[data-fit]')?.getAttribute('data-fit')).toBe('available');
  });

  it('offers Automatic, Inside and Outside before a line is located', () => {
    const calls = { ...verbs(), setReverseKind: vi.fn() };
    render({ tool: 'inside-reverse', picks: 1 }, calls);
    const select = byRole(fold()!, 'combobox', 'Reverse kind');
    expect(select.textContent).toContain('Automatic');
    // The descriptor binds the menu options to the same intent verb.
    const model = foldToolWindow(
      t,
      { tool: 'inside-reverse', lineMode: 'free', readOnly: null, picks: 0, preview: null },
      calls,
      { coarse: false, alt: 'Alt' }
    );
    if (!model) throw new Error('reverse window missing');
    expect(model.reversePreference?.options.map((o) => o.value)).toEqual([
      'auto',
      'inside',
      'outside',
    ]);
    model.reversePreference?.set('outside');
    expect(calls.setReverseKind).toHaveBeenLastCalledWith('outside');
    model.reversePreference?.set('auto');
    expect(calls.setReverseKind).toHaveBeenLastCalledWith(null);
  });

  it('selects additional stationary tuck targets and disables their controls for a locked sequence', () => {
    const calls = { ...verbs(), toggleTuckPinned: vi.fn() };
    const tuck = {
      direction: 'valley' as const,
      known: true,
      targets: 3,
      target: 0,
      faces: [2, 5, 6],
      pinned: [5],
      orders: 0,
      order: 0,
    };
    const view = { tool: 'tuck' as const, picks: 2, preview: preview(), tuck };
    render(view, calls);
    const checked = byRole(fold()!, 'switch', 'Also tuck under layer 2');
    expect(checked.getAttribute('aria-checked')).toBe('true');
    act(() => byRole(fold()!, 'switch', 'Also tuck under layer 3').click());
    expect(calls.toggleTuckPinned).toHaveBeenCalledWith(6);
    render({ ...view, readOnly: 'newer' }, calls);
    expect(byRole(fold()!, 'switch', 'Also tuck under layer 3').hasAttribute('disabled')).toBe(
      true
    );
  });

  it('takes the reverse fold’s kind that fits, offers a kind only when both fit, and steps its choices', () => {
    const calls = {
      ...verbs(),
      setReverseKind: vi.fn(),
      stepOpening: vi.fn(),
      stepOrder: vi.fn(),
      otherKind: vi.fn(),
    } satisfies FoldToolWindowVerbs;
    const reverse = {
      kind: 'outside' as const,
      kinds: ['outside' as const],
      known: true,
      ways: 0,
      way: 0,
      orders: 3,
      order: 1,
    };
    render({ tool: 'inside-reverse', preview: preview(), reverse }, calls);
    let window = fold()!;
    // Named for the kind folded: the only one that fits here, so no kind to choose.
    expect(
      byRole(window, 'button', /^Outside reverse fold \d settings/).getAttribute('aria-expanded')
    ).toBe('true');
    expect(
      byRole(window.querySelector<HTMLElement>('[data-footer]')!, 'button', 'Outside reverse fold')
    ).toBeTruthy();
    expect(queryByRole(window, 'group', 'Kind')).toBeNull();
    expect(window.querySelector('[data-fold-reverse-kind]')).toBeNull();
    expect(window.textContent).toContain('Tip side');
    // One of three orders: a stepper, and no opening to choose.
    expect(window.textContent).toContain('2 of 3');
    expect(queryByRole(window, 'button', 'Opening: Next')).toBeNull();
    act(() => byRole(window, 'button', 'Layer order: Next').click());
    expect(calls.stepOrder).toHaveBeenCalledWith(1);

    // Both fit: either can be taken.
    render(
      {
        tool: 'inside-reverse',
        preview: preview(),
        reverse: { ...reverse, kinds: ['inside', 'outside'], orders: 0, ways: 2 },
      },
      calls
    );
    window = fold()!;
    act(() => byRole(byRole(window, 'group', 'Kind'), 'button', 'Inside').click());
    expect(calls.setReverseKind).toHaveBeenCalledWith('inside');
    act(() => byRole(window, 'button', 'Opening: Previous').click());
    expect(calls.stepOpening).toHaveBeenCalledWith(-1);

    // A kind that does not fit is refused with the other as its fix.
    render(
      {
        tool: 'inside-reverse',
        preview: preview({
          refused: {
            refusal: { code: 'reverse_kind_infeasible', kind: 'inside', faces: [1] },
            fixes: [{ fix: 'other_kind', kind: 'outside' }],
          },
        }),
        reverse: { ...reverse, kind: 'inside', kinds: [], known: true },
      },
      calls
    );
    const alert = byRole(fold()!, 'alert', /^It cannot go inside/);
    act(() => byRole(alert, 'button', 'Outside reverse fold instead').click());
    expect(calls.otherKind).toHaveBeenCalledWith('outside');
  });

  it('locates a crimp’s two lines, its second line’s mode beside its first’s', () => {
    const calls = { ...verbs(), setSecondLineMode: vi.fn() } satisfies FoldToolWindowVerbs;
    render({ tool: 'crimp', lineMode: 'free', secondLineMode: 'free', picks: 2 }, calls);
    const window = fold()!;
    expect(byRole(window, 'button', /^Crimp 2 settings/).getAttribute('aria-expanded')).toBe(
      'true'
    );
    expect(byRole(window, 'combobox', 'First line')).toBeTruthy();
    expect(byRole(window, 'combobox', 'Second line')).toBeTruthy();
    // The step in hand: the second line's first click.
    expect(window.querySelector('[aria-current="step"]')?.textContent).toBe(
      'Click where the second line starts, beyond the first toward the tip: where the flap turns back out.'
    );
    // What a crimp is, above the steps, before any click.
    expect(window.textContent).toContain(
      'Turns a flap’s end in along one line and back out along a second.'
    );
  });

  it('previews a crimp under its kind’s name, and offers a kind only when both fit', () => {
    const calls = { ...verbs(), setReverseKind: vi.fn() } satisfies FoldToolWindowVerbs;
    const crimp = {
      kind: 'inside' as const,
      kinds: ['inside' as const],
      known: true,
      ways: 0,
      way: 0,
      orders: 0,
      order: 0,
    };
    render({ tool: 'crimp', lineMode: 'free', picks: 4, preview: preview(), crimp }, calls);
    let window = fold()!;
    expect(
      byRole(window.querySelector<HTMLElement>('[data-footer]')!, 'button', 'Inside crimp')
    ).toBeTruthy();
    expect(queryByRole(window, 'group', 'Kind')).toBeNull();
    expect(queryByRole(window, 'combobox', 'Second line')).toBeNull();
    render(
      {
        tool: 'crimp',
        lineMode: 'free',
        picks: 4,
        preview: preview(),
        crimp: { ...crimp, kinds: ['inside', 'outside'] },
      },
      calls
    );
    window = fold()!;
    act(() => byRole(byRole(window, 'group', 'Kind'), 'button', 'Outside').click());
    expect(calls.setReverseKind).toHaveBeenCalledWith('outside');
  });

  it('previews a tuck with the layers it can go against, stepped through, and its direction', () => {
    const calls = {
      ...verbs(),
      setTuckDirection: vi.fn(),
      stepTuckTarget: vi.fn(),
    } satisfies FoldToolWindowVerbs;
    const tuck = {
      direction: 'valley' as const,
      known: true,
      targets: 3,
      target: 1,
      faces: [2, 5, 6],
      orders: 0,
      order: 0,
    };
    render(
      { tool: 'tuck', lineMode: 'free', picks: 2, preview: preview({ seed: [1] }), tuck },
      calls
    );
    const window = fold()!;
    const section = window.querySelector<HTMLElement>('[data-fold-tuck]')!;
    expect(section.textContent).toContain(
      '3 layers here take the tuck under them: the folded paper lights each.'
    );
    expect(section.textContent).toContain('2 of 3');
    act(() => byRole(section, 'button', 'Tuck under: Next').click());
    expect(calls.stepTuckTarget).toHaveBeenCalledWith(1);
    act(() => byRole(byRole(window, 'group', 'Fold'), 'button', 'Mountain fold and tuck').click());
    expect(calls.setTuckDirection).toHaveBeenCalledWith('mountain');
    expect(
      byRole(window.querySelector<HTMLElement>('[data-footer]')!, 'button', 'Valley fold and tuck')
    ).toBeTruthy();
  });

  it('draws a swivel on a folded edge’s kind while the other lands, each kind acting', () => {
    const calls = {
      ...verbs(),
      setSwivelKind: vi.fn(),
      setVertexDirection: vi.fn(),
    } satisfies FoldToolWindowVerbs;
    const vertex = {
      tool: 'swivel' as const,
      direction: 'valley' as const,
      described: true,
      known: true,
      target: 'hinge' as const,
      fourths: 0,
      fourth: 0,
      layers: 0,
      fanLayers: null,
      orders: 0,
      order: 0,
      lineBy: 'crease' as const,
      onFold: true,
      directions: [true, false],
      swivelKind: 'open' as const,
      swivelKinds: ['open', 'inside'] as const,
    };
    render(
      { tool: 'swivel', lineMode: 'crease', picks: 3, preview: preview({ section: null }), vertex },
      calls
    );
    let window = fold()!;
    const kind = byRole(window, 'group', 'Kind');
    expect(byRole(kind, 'button', 'Open').getAttribute('aria-pressed')).toBe('true');
    act(() => byRole(kind, 'button', 'Inside').click());
    expect(calls.setSwivelKind).toHaveBeenCalledWith('inside');
    // One way lands: no direction to choose.
    expect(queryByRole(window, 'group', 'Direction')).toBeNull();
    // Only the kind asked lands: no kind to choose either.
    render(
      {
        tool: 'swivel',
        lineMode: 'crease',
        picks: 3,
        preview: preview({ section: null }),
        vertex: { ...vertex, swivelKinds: ['open'] },
      },
      calls
    );
    window = fold()!;
    expect(queryByRole(window, 'group', 'Kind')).toBeNull();
    // Only the other lands: offered, the kind asked shown refused, never switched for the folder.
    render(
      {
        tool: 'swivel',
        lineMode: 'crease',
        picks: 3,
        preview: preview({ section: null }),
        vertex: { ...vertex, swivelKinds: ['inside'] },
      },
      calls
    );
    window = fold()!;
    const offered = byRole(window, 'group', 'Kind');
    expect(byRole(offered, 'button', 'Open').getAttribute('aria-disabled')).toBe('true');
    expect(byRole(offered, 'button', 'Open').getAttribute('aria-pressed')).toBe('true');
    expect(byRole(offered, 'button', 'Inside').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('draws a vertex fold’s direction, its precondition and its choices, each acting', () => {
    const calls = {
      ...verbs(),
      stepOrder: vi.fn(),
      setVertexDirection: vi.fn(),
      stepEmergent: vi.fn(),
      stepFanLayers: vi.fn(),
      resetSquashTarget: vi.fn(),
    } satisfies FoldToolWindowVerbs;
    const vertex = {
      tool: 'rabbit-ear' as const,
      direction: 'valley' as const,
      described: true,
      known: true,
      target: 'hinge' as const,
      // Of three candidates, two land: only they are offered.
      fourths: 2,
      fourth: 0,
      layers: 2,
      fanLayers: null,
      orders: 0,
      order: 0,
    };
    render(
      {
        tool: 'rabbit-ear',
        lineMode: 'crease',
        picks: 4,
        preview: preview({ section: null }),
        vertex,
      },
      calls
    );
    let window = fold()!;
    expect(byRole(window, 'button', /^Rabbit ear \d settings/).getAttribute('aria-expanded')).toBe(
      'true'
    );
    // The direction, and the precondition said beneath it.
    const direction = byRole(window, 'group', 'Direction');
    expect(byRole(direction, 'button', 'Valley').getAttribute('aria-pressed')).toBe('true');
    act(() => byRole(direction, 'button', 'Mountain').click());
    expect(calls.setVertexDirection).toHaveBeenCalledWith('mountain');
    expect(window.querySelector('[data-fold-vertex-note]')?.textContent).toMatch(/incenter/);
    // No moving side, no layer picker: a vertex fold has neither.
    expect(window.textContent).not.toContain('Moving side');
    // The region fixes the hinge; only the layer count is stepped.
    expect(window.textContent).not.toContain('Fourth crease');
    expect(window.textContent).toContain('All 2');
    expect(window.querySelector('[data-reserved]')?.textContent).toBe(
      'The hinge crease lies in the selected region.'
    );
    expect(queryByRole(window, 'button', 'Fourth crease: Next')).toBeNull();
    expect(calls.stepEmergent).not.toHaveBeenCalled();
    act(() => byRole(window, 'button', 'Layers: Previous').click());
    expect(calls.stepFanLayers).toHaveBeenCalledWith(-1);
    expect(queryByRole(window, 'group', 'Ridge')).toBeNull();
    expect(window.textContent).not.toContain('Ridge');

    // A squash aimed off its hinge: the way back to it.
    render(
      {
        tool: 'squash',
        lineMode: 'crease',
        picks: 1,
        preview: preview({ section: null }),
        vertex: { ...vertex, tool: 'squash', target: 'point', fourths: 0, layers: 0 },
      },
      calls
    );
    window = fold()!;
    expect(window.textContent).toContain('The point clicked');
    act(() => byRole(window, 'button', 'Back to the hinge').click());
    expect(calls.resetSquashTarget).toHaveBeenCalledTimes(1);

    // A petal fold and a swivel say what they are in a line above their
    // steps, before the first click, and nothing again under the direction;
    // how they name their line, in a control of its own. A swivel offers no
    // direction while its clicks are made: the canvas offers only what lands.
    const setVertexLineBy = vi.fn();
    const withLineBy = { ...calls, setVertexLineBy };
    for (const [tool, intro, first, heading, other] of [
      [
        'petal',
        'Lifts a flap’s point up along a hinge.',
        'Click the hinge: a precrease across the flap.',
        'Hinge',
        'Two endpoints',
      ],
      [
        'swivel',
        'Swings an edge of the paper onto a line.',
        'Click the folded edge the creases meet on, anywhere along it. On flat paper, click where they meet, or hold Alt for any point.',
        'Lands on',
        'Two points',
      ],
    ] as const) {
      render(
        {
          tool,
          lineMode: 'crease',
          picks: 0,
          vertex: { ...vertex, tool, lineBy: 'crease', described: false, known: false },
        },
        withLineBy
      );
      window = fold()!;
      const text = window.textContent ?? '';
      expect(text.indexOf(intro), tool).toBeGreaterThan(-1);
      expect(text.indexOf(intro), tool).toBeLessThan(text.indexOf(first));
      expect(window.querySelector('[aria-current="step"]')?.textContent, tool).toBe(first);
      expect(window.querySelector('[data-fold-vertex-note]'), tool).toBeNull();
      expect(queryByRole(window, 'group', 'Direction') !== null, tool).toBe(tool === 'petal');
      // Nothing under the steps but the key that clears them: no section left empty.
      expect(window.querySelector('[data-fold-vertex]') !== null, tool).toBe(tool === 'petal');
      const lineBy = window.querySelector<HTMLElement>('[data-fold-line-by]');
      expect(lineBy?.textContent, tool).toContain(heading);
      act(() => byRole(byRole(window, 'group', heading), 'button', other).click());
      expect(setVertexLineBy).toHaveBeenLastCalledWith('points');
    }
  });

  it('shows hinge-region status even with one layer, without a fourth-crease selector', () => {
    const calls = {
      ...verbs(),
      setVertexDirection: vi.fn(),
      stepEmergent: vi.fn(),
    } satisfies FoldToolWindowVerbs;
    const vertex = {
      tool: 'rabbit-ear' as const,
      direction: 'valley' as const,
      described: true,
      known: true,
      target: 'hinge' as const,
      fourths: 2,
      fourth: 1,
      layers: 1,
      fanLayers: null,
      orders: 0,
      order: 0,
    };
    const shape = (window: HTMLElement) => {
      const choices = window.querySelector<HTMLElement>('[data-fold-choices]');
      return {
        rows: [...(choices?.children ?? [])].map((row) => row.tagName),
        note: choices?.querySelector('[data-reserved]')?.textContent ?? null,
        value: choices?.querySelector('[data-fold-choice="Fourth crease"]')?.textContent ?? null,
        arrows: allByRole(choices ?? window, 'button').map(
          (button) => (button as HTMLButtonElement).disabled
        ),
      };
    };
    render(
      {
        tool: 'rabbit-ear',
        lineMode: 'crease',
        picks: 4,
        preview: preview({ section: null }),
        vertex,
      },
      calls
    );
    const two = shape(fold()!);
    expect(two).toMatchObject({ value: null, arrows: [] });

    render(
      {
        tool: 'rabbit-ear',
        lineMode: 'crease',
        picks: 4,
        preview: preview({ section: null }),
        vertex: { ...vertex, fourths: 1, fourth: 0 },
      },
      calls
    );
    const one = shape(fold()!);
    expect(one).toMatchObject({
      value: null,
      note: 'The hinge crease lies in the selected region.',
      arrows: [],
    });

    // None lands: nothing to fold, said in the same place, with the change that helps.
    render(
      {
        tool: 'rabbit-ear',
        lineMode: 'crease',
        picks: 4,
        preview: preview({ section: null }),
        vertex: { ...vertex, fourths: 0, fourth: 0, known: false },
      },
      calls
    );
    const window = fold()!;
    const none = shape(window);
    expect(none).toMatchObject({
      value: null,
      note: 'This hinge region cannot fold with these layers. Click another region or change the layers.',
      arrows: [],
    });
    // The same rows in the same order each time: nothing moves.
    expect(one.rows).toEqual(two.rows);
    expect(none.rows).toEqual(two.rows);
    expect(window.querySelector('[role="alert"]')).toBeNull();
    expect(
      byRole(
        window.querySelector<HTMLElement>('[data-footer]')!,
        'button',
        'Rabbit ear'
      ).hasAttribute('disabled')
    ).toBe(true);
  });

  it('draws a sink’s kind while there is a choice, its depth, its pocket, and a refusal whose fixes act', () => {
    const calls = {
      ...verbs(),
      otherSink: vi.fn(),
      stepPocket: vi.fn(),
      stepOrder: vi.fn(),
    } satisfies FoldToolWindowVerbs;
    const sink = {
      tool: 'open-sink' as const,
      known: true,
      openRefusal: 'sink_line_tilted' as const,
      pocketsFound: 2,
      pockets: 0,
      pocket: 0,
      pocketName: null,
      orders: 0,
      order: 0,
      depth: 0.3,
      sunk: 0,
    };
    const square = {
      fix: 'use_line' as const,
      line: { n: [0, 1] as [number, number], d: 0.4 },
      side: 'positive' as const,
    };
    render(
      {
        tool: 'open-sink',
        preview: preview({
          refused: {
            refusal: { code: 'sink_line_tilted', offset: 0.02, faces: [1] },
            fixes: [square, { fix: 'other_sink', kind: 'closed' }],
          },
        }),
        sink,
      },
      calls
    );
    let window = fold()!;
    const kinds = byRole(window, 'group', 'Sink');
    expect(byRole(kinds, 'button', 'Open').getAttribute('aria-pressed')).toBe('true');
    expect(byRole(kinds, 'button', 'Open').getAttribute('aria-disabled')).toBe('true');
    act(() => byRole(kinds, 'button', 'Closed').click());
    expect(calls.selectTool).toHaveBeenCalledWith('closed-sink');
    expect(window.querySelector('[data-fold-sink-depth]')?.textContent).toBe('0.3 from the tip');
    const alert = byRole(window, 'alert', /^The line is not square to the point/);
    act(() => byRole(alert, 'button', 'Use the square line').click());
    expect(calls.useLine).toHaveBeenCalledWith(square);
    act(() => byRole(alert, 'button', 'Closed sink instead').click());
    expect(calls.otherSink).toHaveBeenCalledWith('closed');

    // A closed sink's front and back pockets, stepped through.
    render(
      {
        tool: 'closed-sink',
        preview: preview(),
        sink: { ...sink, tool: 'closed-sink', openRefusal: null, pockets: 2, pocketName: 'front' },
      },
      calls
    );
    window = fold()!;
    expect(window.querySelector('[data-fold-choice="Pocket"]')?.textContent).toContain('Front');
    act(() => byRole(window, 'button', 'Pocket: Next').click());
    expect(calls.stepPocket).toHaveBeenCalledWith(1);
  });

  it('says a commit asked for before the preview landed is waiting for it, and nothing once none is', () => {
    render({ preview: preview({ landing: true, queued: true }) });
    expect(fold()!.textContent).toContain('Folding as soon as the preview is ready…');
    // Asked for before the step was built: still waiting.
    render({ preview: preview({ landing: false, queued: true }) });
    expect(fold()!.textContent).toContain('Folding as soon as the preview is ready…');
    render({ preview: preview({ landing: true }) });
    expect(fold()!.textContent).not.toContain('Folding as soon as the preview is ready…');
  });

  it('keeps to a third of a phone’s height, so the paper it folds stays in view', async () => {
    const { PHONE_MEDIA_QUERY } = await import('../../platform/phoneLayout');
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === PHONE_MEDIA_QUERY,
        addEventListener: () => {},
        removeEventListener: () => {},
      }))
    );
    try {
      render({ preview: preview() });
      expect(fold()?.getAttribute('data-height')).toBe('capped');
    } finally {
      vi.unstubAllGlobals();
    }
    render({ preview: preview() });
    expect(fold()?.hasAttribute('data-height')).toBe(false);
  });

  it('numbers the steps to locate the line, marks the one in hand, and offers the line modes', () => {
    render({ picks: 1 });
    const window = fold()!;
    expect(byRole(window, 'button', /^Valley fold/).getAttribute('aria-expanded')).toBe('true');
    expect(window.textContent).toContain('1 setting');
    const steps = [...window.querySelectorAll('ol li')];
    expect(steps.map((step) => step.textContent)).toEqual([
      'Click the point to move.',
      'Click where it should land.',
      'Pick the fold and the layers, then press Enter.',
    ]);
    expect(steps.map((step) => step.getAttribute('aria-current'))).toEqual([null, 'step', null]);
    expect(window.textContent).toContain(
      'Hold Alt to put a point down anywhere, without snapping.'
    );
    expect(byRole(window, 'combobox', 'Locate line').textContent).toContain(
      'Axiom 2: point onto point'
    );
    // Not yet: the fold's own controls come with the preview.
    expect(queryByRole(window, 'group', 'Fold')).toBeNull();
    expect(queryByRole(window, 'button', 'Cancel')).toBeNull();
  });

  it('offers a precrease’s extent under its own heading, says what the one chosen creases, and switches it', () => {
    const calls = { ...verbs(), setExtent: vi.fn() };
    render(
      {
        tool: 'precrease',
        picks: 2,
        extent: { mode: 'pinch', picked: 0 },
        preview: preview({ incomplete: true }),
      },
      calls
    );
    const window = fold()!;
    const extent = byRole(window, 'group', 'Extent');
    expect(
      allByRole(extent, 'button').map((button) => [
        button.textContent,
        button.getAttribute('aria-pressed'),
      ])
    ).toEqual([
      ['Whole line', 'false'],
      ['Segment', 'false'],
      ['Pinch', 'true'],
    ]);
    expect(window.textContent).toContain(
      'Crease only a short mark, centred on a point you click along the line.'
    );
    act(() => byRole(extent, 'button', 'Segment').click());
    expect(calls.setExtent).toHaveBeenCalledWith('segment');
    // Its point along the line still to click: nothing to commit, and the commit is the pinch's.
    const commit = allByRole(window, 'button')
      .filter((button) => button.textContent === 'Pinch')
      .at(-1);
    expect(commit?.getAttribute('title')).toBe('Pinch');
    expect(commit?.hasAttribute('disabled')).toBe(true);
    // Any other fold has none.
    render(
      { tool: 'valley', picks: 2, extent: { mode: 'pinch', picked: 0 }, preview: preview() },
      calls
    );
    expect(queryByRole(fold()!, 'group', 'Extent')).toBeNull();
  });

  it('puts the Fold angle in Extent’s slot for Valley and Mountain once the line is located, and sets the angle', () => {
    const calls = { ...verbs(), setFoldAngle: vi.fn(), dragFoldAngle: vi.fn(), setExtent: vi.fn() };
    const angle = {
      value: 180,
      reach: {
        range: { from: 1, to: 134.9999999 },
        touch: 134.9999999,
        standing: null,
        below: null,
        above: 'base' as const,
      },
    };
    render({ tool: 'valley', picks: 2, preview: preview({ angle }) }, calls);
    const row = fold()!.querySelector('[data-fold-angle]');
    expect(row).not.toBeNull();
    // The section right under the Fold row, where Extent sits for Precrease.
    expect(row?.previousElementSibling?.contains(byRole(fold()!, 'group', 'Fold'))).toBe(true);
    const slider = row?.querySelector<HTMLInputElement>('input[type="range"]');
    expect(slider?.getAttribute('aria-label')).toBe('Fold angle');
    expect(slider?.value).toBe('180');
    expect(slider?.disabled).toBe(false);
    expect(row?.querySelector('[data-slider-blocked="above"]')?.getAttribute('title')).toBe(
      'The base is in the way'
    );
    // Typed: clamped to where paper touches, stored once per value.
    act(() => byRole(row as HTMLElement, 'button', 'Exact fold angle, in degrees: 180°').click());
    const field = row?.querySelector<HTMLInputElement>('[data-slider-exact="field"]');
    if (!field) throw new Error('no exact field');
    expect(field.getAttribute('aria-label')).toBe('Exact fold angle, in degrees');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, '150');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(calls.setFoldAngle).toHaveBeenCalledWith(134.9999999, 'typed');
    // Mountain the same; Precrease has Extent there instead, and while locating there is none.
    render({ tool: 'mountain', picks: 2, preview: preview({ angle }) }, calls);
    expect(fold()!.querySelector('[data-fold-angle]')).not.toBeNull();
    render(
      {
        tool: 'precrease',
        picks: 2,
        extent: { mode: 'whole', picked: 0 },
        preview: preview({ angle }),
      },
      calls
    );
    expect(fold()!.querySelector('[data-fold-angle]')).toBeNull();
    expect(fold()!.querySelector('[data-fold-extent]')).not.toBeNull();
    render({ tool: 'valley', picks: 1, preview: null }, calls);
    expect(fold()!.querySelector('[data-fold-angle]')).toBeNull();
  });

  it('draws Rotate’s amount, exact angle and direction, each setting the turn, and applies it as Rotate', () => {
    const calls = { ...verbs(), setRotation: vi.fn() };
    const rotation = { amount: 'quarter', direction: 'cw' } as const;
    render({ tool: 'rotate', preview: preview({ section: null }), rotate: { rotation } }, calls);
    const window = fold()!;
    const amount = byRole(window, 'group', 'Amount');
    expect(
      allByRole(amount, 'button').map((button) => [
        button.textContent,
        button.getAttribute('aria-pressed'),
      ])
    ).toEqual([
      ['1/8', 'false'],
      ['1/4', 'true'],
      ['1/2', 'false'],
    ]);
    act(() => byRole(amount, 'button', '1/8').click());
    expect(calls.setRotation).toHaveBeenLastCalledWith({ amount: 'eighth', direction: 'cw' });
    const direction = byRole(window, 'group', 'Direction');
    act(() => byRole(direction, 'button', 'Counterclockwise').click());
    expect(calls.setRotation).toHaveBeenLastCalledWith({ amount: 'quarter', direction: 'ccw' });
    // The exact angle: what a preset turns by, and a typed angle normalised.
    const angle = window.querySelector<HTMLInputElement>('input[aria-label="Exact angle"]')!;
    expect(angle.value).toBe('90');
    act(() => {
      angle.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(angle, '30');
      angle.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => angle.blur());
    expect(calls.setRotation).toHaveBeenLastCalledWith({
      amount: 'degrees',
      degrees: 30,
      direction: 'cw',
    });
    // A number that names no turn leaves it as it was.
    calls.setRotation.mockClear();
    act(() => {
      angle.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(angle, '0');
      angle.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => angle.blur());
    expect(calls.setRotation).not.toHaveBeenCalled();
    expect(angle.value).toBe('90');
    // No line to locate, no layers to pick: Cancel and Rotate.
    expect(queryByRole(window, 'combobox', 'Locate line')).toBeNull();
    const apply = allByRole(window, 'button')
      .filter((button) => button.textContent === 'Rotate')
      .at(-1)!;
    act(() => apply.click());
    expect(calls.commit).toHaveBeenCalled();
    // An exact angle chooses no preset.
    render(
      {
        tool: 'rotate',
        preview: preview({ section: null }),
        rotate: { rotation: { amount: 'degrees', degrees: 30, direction: 'cw' } },
      },
      calls
    );
    expect(
      allByRole(byRole(fold()!, 'group', 'Amount'), 'button').map((button) =>
        button.getAttribute('aria-pressed')
      )
    ).toEqual(['false', 'false', 'false']);
  });

  it('draws Rotate on a 3D state: a field per ring by its ring’s colour, and Set upright above Cancel and Apply, Apply waiting for a turn', () => {
    const calls = {
      ...verbs(),
      setRotation: vi.fn(),
      rotate3d: { setRing: vi.fn(), setUpright: vi.fn() },
    };
    const shown = (applicable: boolean) =>
      render(
        {
          tool: 'rotate',
          preview: preview({ section: null }),
          rotate: { rotation: { amount: 'eighth', direction: 'cw' } },
          rotate3d: {
            turn: { frontBack: applicable ? 12 : 0, leftRight: 0, spin: 0 },
            applicable,
            dragging: false,
            uprightOffered: true,
          },
        },
        calls
      );
    shown(false);
    const window = fold()!;
    // The flat window's amount and direction are not offered: the rings turn the model.
    expect(queryByRole(window, 'group', 'Amount')).toBeNull();
    expect(queryByRole(window, 'group', 'Direction')).toBeNull();
    const fields = window.querySelector('[data-fold-rotate-3d]')!;
    const inputs = ['Tilt front/back', 'Tilt left/right', 'Spin'].map((label) =>
      fields.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
    );
    expect(inputs.map((input) => input.value)).toEqual(['0', '0', '0']);
    // Each field beside its ring's swatch, in the rings' order, in the pane's ring colours.
    expect(
      Array.from(fields.querySelectorAll('[data-ring]')).map((swatch) =>
        swatch.getAttribute('data-ring')
      )
    ).toEqual(['frontBack', 'leftRight', 'spin']);
    expect(
      Array.from(fields.querySelectorAll('[data-ring]')).map((swatch) =>
        swatch.getAttribute('data-ground')
      )
    ).toEqual(['pane', 'pane', 'pane']);
    // A typed angle sets its ring; Enter there settles the field and blurs it.
    act(() => {
      inputs[0]!.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(inputs[0], '12');
      inputs[0]!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      inputs[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(calls.rotate3d.setRing).toHaveBeenLastCalledWith('frontBack', 12);
    expect(document.activeElement).not.toBe(inputs[0]);
    expect(calls.commit).not.toHaveBeenCalled();

    const footer = window.querySelector<HTMLElement>('[data-footer]')!;
    expect(
      allByRole(footer, 'button').map((button) => [
        button.textContent,
        (button as HTMLButtonElement).disabled,
      ])
    ).toEqual([
      ['Set upright', false],
      ['Cancel', false],
      ['Apply', true],
    ]);
    // Edit's icon for Set upright, and its own row: the pair below never moves.
    const upright = footer.querySelector<HTMLButtonElement>('[data-fold-window-aside="upright"]')!;
    expect(upright.querySelector('svg')).not.toBeNull();
    act(() => upright.click());
    expect(calls.rotate3d.setUpright).toHaveBeenCalledTimes(1);
    // A turn pending: Apply adds it.
    shown(true);
    const apply = allByRole(fold()!.querySelector<HTMLElement>('[data-footer]')!, 'button').at(-1)!;
    expect((apply as HTMLButtonElement).disabled).toBe(false);
    act(() => apply.click());
    expect(calls.commit).toHaveBeenCalledTimes(1);
  });

  it('switches the kind, swaps the side and picks layers through the model', () => {
    const calls = render({ preview: preview({ seed: [0] }) });
    const window = fold()!;
    const kinds = byRole(window, 'group', 'Fold');
    expect(
      allByRole(kinds, 'button').map((button) => [
        button.getAttribute('aria-label'),
        button.getAttribute('aria-pressed'),
      ])
    ).toEqual([
      ['Valley fold', 'true'],
      ['Mountain fold', 'false'],
      ['Precrease', 'false'],
    ]);
    act(() => byRole(kinds, 'button', 'Mountain fold').click());
    expect(calls.selectTool).toHaveBeenCalledWith('mountain');

    act(() => byRole(window, 'button', 'Swap').click());
    expect(calls.swapSide).toHaveBeenCalledTimes(1);

    expect(window.textContent).toContain('2 of 4 layers moving');
    const layers = byRole(window, 'listbox', 'Layers at the fold line, top to bottom');
    act(() => byRole(layers, 'option', 'Layer 3, Flap 2').click());
    act(() => byRole(window, 'button', 'Flap 1, 2 layers').click());
    expect(calls.toggleFlap.mock.calls).toEqual([[1], [0]]);
  });

  it('keeps a flap the reverse fold cannot land without picked: its chip and rows do not unpick it, and say why', () => {
    const reverse = {
      kind: 'inside' as const,
      kinds: ['inside' as const],
      known: true,
      ways: 0,
      way: 0,
      orders: 0,
      order: 0,
    };
    // Both flaps picked; the second (Flap 2 on screen) is locked.
    const calls = render({
      tool: 'inside-reverse',
      lineMode: 'free',
      picks: 2,
      preview: preview({ locked: [1] }),
      reverse,
    });
    const window = fold()!;
    const locked = byRole(window, 'button', 'Flap 2, 2 layers, can’t be left out');
    expect(locked.getAttribute('aria-pressed')).toBe('true');
    expect(locked.getAttribute('aria-disabled')).toBe('true');
    // Not `disabled`: it keeps its tab stop and its tooltip.
    expect(locked.hasAttribute('disabled')).toBe(false);
    act(() => locked.click());
    const layers = byRole(window, 'listbox', 'Layers at the fold line, top to bottom');
    const row = byRole(layers, 'option', 'Layer 3, Flap 2, can’t be left out');
    expect(row.getAttribute('aria-disabled')).toBe('true');
    act(() => row.click());
    expect(calls.toggleFlap).not.toHaveBeenCalled();
    // The other flap is free to leave out.
    act(() => byRole(window, 'button', 'Flap 1, 2 layers').click());
    act(() => byRole(layers, 'option', 'Layer 1, Flap 1').click());
    expect(calls.toggleFlap.mock.calls).toEqual([[0], [0]]);
    // Its tooltip says why it stays.
    act(() => {
      locked.focus();
    });
    const tip = document.querySelector('[role="tooltip"]');
    expect(tip?.textContent).toBe('Flap 2 can’t be left out: the fold doesn’t land without it.');
  });

  it('commits and cancels from its footer, naming their keys, and refuses a commit while refused', () => {
    const keys = (id: FoldShortcutId) =>
      ({ 'fold.commit': 'Enter', 'viewport.cancel': 'Esc', 'fold.swapSide': 'S' })[id as string];
    // The footer's commit is named for the fold, as the V / M / P control's option is.
    const footer = () => fold()!.querySelector<HTMLElement>('[data-footer]')!;
    let calls = render({ preview: preview() }, verbs(), keys);
    let window = fold()!;
    const commit = byRole(footer(), 'button', 'Valley fold');
    expect(commit.getAttribute('title')).toBe('Valley fold (Enter)');
    expect(byRole(footer(), 'button', 'Cancel').getAttribute('title')).toBe('Cancel (Esc)');
    expect(byRole(window, 'button', 'Swap').getAttribute('title')).toBe('Swap (S)');
    act(() => commit.click());
    act(() => byRole(footer(), 'button', 'Cancel').click());
    expect(calls.commit).toHaveBeenCalledTimes(1);
    expect(calls.cancel).toHaveBeenCalledTimes(1);

    calls = render({
      preview: preview({
        refused: { refusal: { code: 'layer_order' }, fixes: [{ fix: 'opposite_direction' }] },
      }),
    });
    window = fold()!;
    expect((byRole(footer(), 'button', 'Valley fold') as HTMLButtonElement).disabled).toBe(true);
    const alert = byRole(window, 'alert', /^Collision/);
    act(() => byRole(alert, 'button', 'Mountain fold instead').click());
    expect(calls.foldOtherWay).toHaveBeenCalledTimes(1);
    // The refusal and the footer are docked together, clear of the scrolling rest.
    const dock = window.querySelector('[data-fold-window-dock]');
    expect(dock?.contains(alert)).toBe(true);
    expect(dock?.contains(footer())).toBe(true);
    expect(dock?.contains(byRole(window, 'button', 'Swap'))).toBe(false);
  });

  it('offers no choice of where a step goes: only Cancel and the commit (D7)', () => {
    show(foldInsertWindow(t, precreaseWindow(), IDLE_INSERT));
    const footer = fold()!.querySelector<HTMLElement>('[data-footer]')!;
    expect(allByRole(footer, 'button').map((button) => button.textContent)).toEqual([
      'Cancel',
      'Precrease',
    ]);
    expect(queryByRole(fold()!, 'group', 'Where the crease goes')).toBeNull();
  });

  it('says why nothing can go in under a newer build’s step, its commit disabled, with no way out', () => {
    const calls = verbs();
    const valley = foldToolWindow(
      t,
      { tool: 'valley', lineMode: 'axiom-2', readOnly: null, picks: 2, preview: preview() },
      calls,
      { coarse: false, alt: 'Alt' }
    )!;
    const label = valley.footer!.commit.label;
    // Away from the tip with nothing in the way, a fold is committed as at the tip (D8).
    show(foldInsertWindow(t, valley, IDLE_INSERT));
    const open = fold()!.querySelector<HTMLElement>('[data-footer]')!;
    expect((byRole(open, 'button', label) as HTMLButtonElement).disabled).toBe(false);

    show(foldInsertWindow(t, valley, { ...IDLE_INSERT, blocked: { reason: 'locked' } }));
    const window = fold()!;
    const notice = byRole(window, 'status', /from a newer Ori Studio/);
    expect(notice.getAttribute('data-tone')).toBe('warning');
    expect(notice.textContent).toContain('Nothing can go in here');
    expect(allByRole(notice, 'button')).toEqual([]);
    // The commit keeps its name, so nothing moves, and takes no press.
    const footer = window.querySelector<HTMLElement>('[data-footer]')!;
    const commit = byRole(footer, 'button', label) as HTMLButtonElement;
    expect(commit.disabled).toBe(true);
    act(() => commit.click());
    expect(calls.commit).not.toHaveBeenCalled();
  });

  it('counts the later steps on a busy commit while an insert refolds, and stops it on Cancel', () => {
    const calls = verbs();
    const insert = { confirm: vi.fn(), cancel: vi.fn(() => true) };
    const keys = (id: FoldShortcutId) =>
      ({ 'fold.commit': 'Enter', 'viewport.cancel': 'Esc' })[id as string];
    const busy = (progress: FoldInsertProgress) =>
      show(
        foldInsertWindow(t, precreaseWindow(calls), {
          ...insert,
          busy: true,
          insert: progress,
          total: 5,
          ask: null,
          asker: 'window',
          blocked: null,
        }),
        keys
      );
    // Waiting for the replay, its step still landing: at 0 of every step it will fold again.
    busy({ status: 'idle' });
    const footer = () => fold()!.querySelector<HTMLElement>('[data-footer]')!;
    const waiting = byRole(footer(), 'button', 'Refolding 0 of 5') as HTMLButtonElement;
    expect([waiting.getAttribute('aria-busy'), waiting.disabled]).toEqual(['true', true]);
    const fill = (button: HTMLElement) =>
      button.querySelector<HTMLElement>('[data-busy-fill]')?.style.width;
    expect(fill(waiting)).toBe('0%');

    busy(underWay('refolding', 2, 5));
    const refolding = byRole(footer(), 'button', 'Refolding 2 of 5') as HTMLButtonElement;
    expect([refolding.getAttribute('aria-busy'), refolding.disabled]).toEqual(['true', true]);
    // Its face says what it does, short enough for its column; its fill, how far it has come.
    expect(refolding.textContent).toBe('Refolding…');
    expect(fill(refolding)).toBe('40%');
    // Enter does nothing while it refolds: the busy commit names no key.
    expect(refolding.title).toBe('Refolding 2 of 5');
    // Cancel stops the insert, not the tool, and Escape is its key.
    const cancel = byRole(footer(), 'button', 'Cancel');
    expect(cancel.getAttribute('title')).toBe('Cancel (Esc)');
    act(() => cancel.click());
    expect(insert.cancel).toHaveBeenCalledTimes(1);
    expect(calls.cancel).not.toHaveBeenCalled();
    act(() => refolding.click());
    expect(calls.commit).not.toHaveBeenCalled();
    expect(insert.confirm).not.toHaveBeenCalled();
  });

  it('takes no press on what makes the crease while an insert runs: its kind, Swap, its layers, its extent', () => {
    const calls = { ...verbs(), setExtent: vi.fn() };
    const model = foldToolWindow(
      t,
      {
        tool: 'precrease',
        lineMode: 'axiom-2',
        readOnly: null,
        picks: 2,
        preview: preview({ seed: [0] }),
        extent: { mode: 'whole', picked: 0 },
      },
      calls,
      { coarse: false, alt: 'Alt' }
    );
    show(
      foldInsertWindow(t, model, {
        busy: true,
        insert: underWay('review', 5, 5),
        total: 5,
        ask: reviewAsk('Step 3 folds differently with this crease.'),
        asker: 'window',
        blocked: null,
        confirm: vi.fn(),
        cancel: vi.fn(() => true),
      })
    );
    const window = fold()!;
    const kinds = allByRole(byRole(window, 'group', 'Fold'), 'button') as HTMLButtonElement[];
    const extents = allByRole(byRole(window, 'group', 'Extent'), 'button') as HTMLButtonElement[];
    const swap = byRole(window, 'button', 'Swap') as HTMLButtonElement;
    const chip = byRole(window, 'button', /^Flap 1/) as HTMLButtonElement;
    const layers = byRole(window, 'listbox', 'Layers at the fold line, top to bottom');
    expect([...kinds, ...extents, swap, chip].every((button) => button.disabled)).toBe(true);
    expect(layers.getAttribute('aria-disabled')).toBe('true');
    // Pressed anyway, none reaches the tool.
    act(() => {
      for (const button of [kinds[0], extents[1], swap, chip]) button?.click();
      byRole(layers, 'option', 'Layer 3, Flap 2').click();
    });
    expect(
      [calls.selectTool, calls.setExtent, calls.swapSide, calls.toggleFlap].map(
        (verb) => verb.mock.calls.length
      )
    ).toEqual([0, 0, 0, 0]);
  });

  it('takes no press on Collapse’s own controls while an insert runs, its Hold still pin still first in the row', () => {
    const own = {
      setTo: vi.fn(),
      setAngle: vi.fn(),
      setMode: vi.fn(),
      setThroughAll: vi.fn(),
      setPinning: vi.fn(),
    };
    const layerOrder = {
      ready: true,
      busy: false,
      failed: null,
      open: vi.fn(() => true),
      prefetch: vi.fn(),
    };
    const model = foldToolWindow(
      t,
      {
        tool: 'collapse',
        lineMode: 'axiom-2',
        readOnly: null,
        picks: 0,
        preview: null,
        creaseCollapse: {
          mode: 'existing',
          creased: true,
          to: 'valley',
          angle: 180,
          throughAll: false,
          creases: 2,
          starting: false,
          status: 'landed',
          problem: null,
          findings: [],
          refusedLine: null,
          orders: 1,
          layerOrder,
          spatial: false,
          pinning: false,
        },
      },
      { ...verbs(), creaseCollapse: own },
      { coarse: false, alt: 'Alt' }
    );
    show(
      foldInsertWindow(t, model, {
        busy: true,
        insert: underWay('refolding', 2, 5),
        total: 5,
        ask: null,
        asker: 'window',
        blocked: null,
        confirm: vi.fn(),
        cancel: vi.fn(() => true),
      })
    );
    const window = fold()!;
    const footer = window.querySelector<HTMLElement>('[data-footer]')!;
    // Each keeps its place before Cancel and the busy commit, as when no insert runs.
    expect(allByRole(footer, 'button').map((button) => accessibleName(button))).toEqual([
      'Hold still',
      'Edit layer order…',
      'Cancel',
      'Refolding 2 of 5',
    ]);
    const rows = window.querySelector<HTMLElement>('[data-fold-collapse]')!;
    const pressable = [
      byRole(footer, 'button', 'Hold still'),
      byRole(footer, 'button', 'Edit layer order…'),
      ...allByRole(rows, 'button'),
      ...allByRole(rows, 'switch'),
      ...rows.querySelectorAll('input[type="range"]'),
    ] as HTMLButtonElement[];
    // The pin, Edit layer order…, Existing and New, the three letters, the Fold angle's exact
    // field and slider, and Crease through all layers.
    expect(pressable).toHaveLength(10);
    expect(pressable.every((control) => control.disabled)).toBe(true);
    // Pressed anyway, none reaches the tool.
    act(() => {
      for (const control of pressable) control.click();
    });
    expect(Object.values(own).map((verb) => verb.mock.calls.length)).toEqual([0, 0, 0, 0, 0]);
    expect(layerOrder.open).not.toHaveBeenCalled();
  });

  it('says the review as a warning with no buttons of its own, over Cancel and Insert anyway, which takes a click', () => {
    const calls = verbs();
    const insert = { confirm: vi.fn(), cancel: vi.fn(() => true) };
    const keys = (id: FoldShortcutId) =>
      ({ 'fold.commit': 'Enter', 'viewport.cancel': 'Esc' })[id as string];
    show(
      foldInsertWindow(t, precreaseWindow(calls), {
        ...insert,
        busy: true,
        insert: underWay('review', 5, 5),
        total: 5,
        ask: reviewAsk('Step 3 no longer folds with this crease.'),
        asker: 'window',
        blocked: null,
      }),
      keys
    );
    const window = fold()!;
    // Titled as the dialog titles it, its sentences under the title.
    const notice = byRole(window, 'status', /^Later steps change Step 3 no longer folds/);
    expect(notice.getAttribute('data-tone')).toBe('warning');
    expect(queryByRole(window, 'alert', /no longer folds/)).toBeNull();
    expect(allByRole(notice, 'button')).toEqual([]);
    const footer = window.querySelector<HTMLElement>('[data-footer]')!;
    expect(window.querySelector('[data-fold-window-dock]')?.contains(notice)).toBe(true);
    // Cancel, and Insert anyway, which no key runs.
    expect(allByRole(footer, 'button').map((button) => button.textContent)).toEqual([
      'Cancel',
      'Insert anyway',
    ]);
    const anyway = byRole(footer, 'button', 'Insert anyway') as HTMLButtonElement;
    expect([anyway.disabled, anyway.hasAttribute('aria-busy'), anyway.title]).toEqual([
      false,
      false,
      'Insert anyway',
    ]);
    act(() => anyway.click());
    expect(insert.confirm).toHaveBeenCalledTimes(1);
    act(() => byRole(footer, 'button', 'Cancel').click());
    expect(insert.cancel).toHaveBeenCalledTimes(1);
    expect([calls.commit, calls.cancel].map((verb) => verb.mock.calls.length)).toEqual([0, 0]);
  });

  it('says a failed insert under its title, over Cancel and Insert anyway, and no other button anywhere (D9)', () => {
    const calls = verbs();
    const insert = { confirm: vi.fn(), cancel: vi.fn(() => true) };
    const text =
      'Step 3 no longer folds with this crease. Insert anyway deletes steps 3–5. Undo brings them back.';
    show(
      foldInsertWindow(t, precreaseWindow(calls), {
        ...insert,
        busy: true,
        insert: failedUnderWay(5, 5),
        total: 5,
        ask: failedAsk(text),
        asker: 'window',
        blocked: null,
      })
    );
    const window = fold()!;
    const notice = byRole(window, 'status', /^Insertion failed/);
    expect(notice.getAttribute('data-tone')).toBe('warning');
    expect(notice.textContent).toContain(text);
    // The notice has no answer of its own.
    expect(allByRole(notice, 'button')).toEqual([]);
    const footer = window.querySelector<HTMLElement>('[data-footer]')!;
    // Insert anyway is the commit; Cancel stops the insert; neither names a key.
    expect(allByRole(footer, 'button').map((button) => button.textContent)).toEqual([
      'Cancel',
      'Insert anyway',
    ]);
    const anyway = byRole(footer, 'button', 'Insert anyway') as HTMLButtonElement;
    expect([anyway.disabled, anyway.title]).toEqual([false, 'Insert anyway']);
    act(() => anyway.click());
    expect(insert.confirm).toHaveBeenCalledTimes(1);
    act(() => byRole(footer, 'button', 'Cancel').click());
    expect(insert.cancel).toHaveBeenCalledTimes(1);
    expect([calls.commit, calls.cancel].map((verb) => verb.mock.calls.length)).toEqual([0, 0]);
  });

  it('leaves the commit busy while the insert asks in its own dialog instead', () => {
    const insert = { confirm: vi.fn(), cancel: vi.fn(() => true) };
    show(
      foldInsertWindow(t, precreaseWindow(verbs()), {
        ...insert,
        busy: true,
        insert: failedUnderWay(5, 5),
        total: 5,
        ask: failedAsk('Step 3 no longer folds with this step in place.'),
        asker: 'dialog',
        blocked: null,
      })
    );
    const window = fold()!;
    expect(queryByRole(window, 'status', /Insertion failed/)).toBeNull();
    const footer = window.querySelector<HTMLElement>('[data-footer]')!;
    const busy = byRole(footer, 'button', 'Refolding 5 of 5') as HTMLButtonElement;
    expect([busy.getAttribute('aria-busy'), busy.disabled]).toEqual(['true', true]);
  });

  it('draws a busy commit with a spinner before its whole label, which takes no click', () => {
    const calls = verbs();
    const model = foldToolWindow(
      t,
      { tool: 'precrease', lineMode: 'axiom-2', readOnly: null, picks: 2, preview: preview() },
      calls,
      { coarse: false, alt: 'Alt' }
    )!;
    const footer = model.footer!;
    show({
      ...model,
      footer: {
        ...footer,
        commit: { ...footer.commit, label: 'Refolding 120 of 480', busy: true },
      },
    });
    const dock = fold()!.querySelector<HTMLElement>('[data-footer]')!;
    const busy = byRole(dock, 'button', 'Refolding 120 of 480') as HTMLButtonElement;
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(busy.disabled).toBe(true);
    // The spinner first, decoration beside the words.
    const spinner = busy.firstElementChild;
    expect(spinner?.matches('svg[data-spinner]')).toBe(true);
    expect(spinner?.getAttribute('aria-hidden')).toBe('true');
    // Its title says the label whole, which may be cut short on screen.
    expect(busy.title).toBe('Refolding 120 of 480');
    act(() => busy.click());
    expect(calls.commit).not.toHaveBeenCalled();
    // Cancel is no busier: it stops the refold.
    const cancel = byRole(dock, 'button', 'Cancel') as HTMLButtonElement;
    expect([cancel.disabled, cancel.hasAttribute('aria-busy')]).toEqual([false, false]);
    expect(cancel.querySelector('[data-spinner]')).toBeNull();
  });

  it('says a notice in the warning tone it asks for, not as an alert', () => {
    const model = foldToolWindow(
      t,
      { tool: 'precrease', lineMode: 'axiom-2', readOnly: null, picks: 2, preview: preview() },
      verbs(),
      { coarse: false, alt: 'Alt' }
    )!;
    show({
      ...model,
      refusal: {
        code: 'insert_review',
        title: 'Some later steps change',
        text: 'Steps 9–10 fold differently with this crease.',
        actions: [],
        tone: 'warning',
      },
    });
    const window = fold()!;
    expect(queryByRole(window, 'alert', /later steps/)).toBeNull();
    const notice = byRole(window, 'status', /^Some later steps change/);
    expect(notice.getAttribute('data-tone')).toBe('warning');
    expect(allByRole(notice, 'button')).toEqual([]);
    expect(window.querySelector('[data-fold-window-dock]')?.contains(notice)).toBe(true);
  });

  it('leads Collapse’s footer with the Hold still pin, offered once the creases fold, pressed while armed', () => {
    const calls = {
      ...verbs(),
      creaseCollapse: {
        setTo: vi.fn(),
        setAngle: vi.fn(),
        setMode: vi.fn(),
        setThroughAll: vi.fn(),
        setPinning: vi.fn(),
      },
    };
    const collapse = (over: { status: 'working' | 'landed'; pinning: boolean }) =>
      render(
        {
          tool: 'collapse',
          creaseCollapse: {
            mode: 'existing',
            creased: true,
            to: 'valley',
            angle: 180,
            throughAll: false,
            creases: 2,
            starting: false,
            problem: null,
            findings: [],
            refusedLine: null,
            orders: over.status === 'landed' ? 1 : null,
            spatial: false,
            ...over,
          },
        },
        calls
      );
    const footer = () => fold()!.querySelector<HTMLElement>('[data-footer]')!;
    const pin = () => byRole(footer(), 'button', 'Hold still') as HTMLButtonElement;
    collapse({ status: 'working', pinning: false });
    // In the row from the start, before Cancel and Collapse: offering it moves neither.
    expect(allByRole(footer(), 'button').map((button) => accessibleName(button))).toEqual([
      'Hold still',
      'Edit layer order…',
      'Cancel',
      'Collapse',
    ]);
    expect(pin().disabled).toBe(true);
    expect(pin().getAttribute('aria-pressed')).toBe('false');

    collapse({ status: 'landed', pinning: false });
    expect(pin().disabled).toBe(false);
    act(() => pin().click());
    expect(calls.creaseCollapse.setPinning).toHaveBeenLastCalledWith(true);

    collapse({ status: 'landed', pinning: true });
    expect(pin().getAttribute('aria-pressed')).toBe('true');
    expect(fold()!.textContent).toContain('Pick the face that stays put');
    act(() => pin().click());
    expect(calls.creaseCollapse.setPinning).toHaveBeenLastCalledWith(false);
  });

  it('has Edit layer order… beside the pin, greyed until there is another order to choose', () => {
    const layerOrder = {
      ready: true,
      busy: false,
      failed: null,
      open: vi.fn(() => true),
      prefetch: vi.fn(),
    };
    const collapse = (order: typeof layerOrder | null) =>
      render({
        tool: 'collapse',
        creaseCollapse: {
          mode: 'existing',
          creased: true,
          to: 'valley',
          angle: 180,
          throughAll: false,
          creases: 2,
          starting: false,
          status: 'landed',
          problem: null,
          findings: [],
          refusedLine: null,
          orders: 1,
          spatial: false,
          pinning: false,
          layerOrder: order,
        },
      });
    const button = () =>
      byRole(
        fold()!.querySelector<HTMLElement>('[data-footer]')!,
        'button',
        'Edit layer order…'
      ) as HTMLButtonElement;
    collapse(null);
    expect(button().disabled).toBe(true);
    collapse(layerOrder);
    expect(button().disabled).toBe(false);
    // No toggle, as the pin beside it is: a press opens the dialog.
    expect(button().hasAttribute('aria-pressed')).toBe(false);
    // The dialog's code is on its way before the press.
    act(() => button().focus());
    expect(layerOrder.prefetch).toHaveBeenCalledTimes(1);
    act(() => button().click());
    expect(layerOrder.open).toHaveBeenCalledTimes(1);
  });

  it('puts Collapse’s Fold angle under Set to, sets the angle in hand, and keeps it in place with Auxiliary', () => {
    const calls = {
      ...verbs(),
      creaseCollapse: {
        setTo: vi.fn(),
        setAngle: vi.fn(),
        setMode: vi.fn(),
        setThroughAll: vi.fn(),
        setPinning: vi.fn(),
      },
    };
    const collapse = (to: 'valley' | 'open') =>
      render(
        {
          tool: 'collapse',
          creaseCollapse: {
            mode: 'existing',
            creased: true,
            to,
            angle: 90,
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
          },
        },
        calls
      );
    collapse('valley');
    const row = () => fold()!.querySelector<HTMLElement>('[data-fold-collapse-angle]')!;
    // Right under the letters.
    expect(row().previousElementSibling?.contains(byRole(fold()!, 'group', 'Set to'))).toBe(true);
    const slider = () => row().querySelector<HTMLInputElement>('input[type="range"]')!;
    expect(slider().getAttribute('aria-label')).toBe('Fold angle');
    expect([slider().value, slider().disabled]).toEqual(['90', false]);
    act(() => byRole(row(), 'button', 'Exact fold angle, in degrees: 90°').click());
    const field = row().querySelector<HTMLInputElement>('[data-slider-exact="field"]');
    if (!field) throw new Error('no exact field');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, '45');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(calls.creaseCollapse.setAngle.mock.lastCall?.[0]).toBe(45);
    // Auxiliary in hand: the row stays where it was, disabled.
    collapse('open');
    expect(slider().disabled).toBe(true);
    expect(row().previousElementSibling?.contains(byRole(fold()!, 'group', 'Set to'))).toBe(true);
  });

  it('sets the shapes Collapse marks the vertices with ahead of the words that count them', () => {
    const finding = (id: string, rule: string, violation_color: string) => ({
      id,
      kind: 'CheckCamv',
      severity: 'error',
      point: { x: 0.5, y: 0.5 },
      rule,
      violation_color,
    });
    render({
      tool: 'collapse',
      creaseCollapse: {
        mode: 'existing',
        creased: true,
        to: 'valley',
        angle: 180,
        throughAll: false,
        creases: 2,
        starting: false,
        status: 'refused',
        problem: 'vertex',
        findings: [
          finding('CheckCamv-1', 'NumberOfFolds', 'NotEnoughValley'),
          finding('CheckCamv-2', 'Maekawa', 'Equal'),
        ],
        refusedLine: null,
        orders: null,
        spatial: false,
        pinning: false,
      },
    });
    // Edit's glyphs, named by Edit's legend, read ahead of the words.
    const status = byRole(fold()!, 'status', /marked points/);
    expect(accessibleName(status)).toBe(
      'Incorrect (odd) number of folds Incorrect fold types The creases at the 2 marked points can’t fold flat with these letters.'
    );
    // In the tones the panes mark them in.
    const glyphs = allByRole(status, 'img');
    expect(glyphs.map((glyph) => accessibleName(glyph))).toEqual([
      'Incorrect (odd) number of folds',
      'Incorrect fold types',
    ]);
    expect(glyphs.map((glyph) => glyph.getAttribute('data-tone'))).toEqual(['valley', 'neutral']);
  });

  it('says it is finding the layers until the section arrives', () => {
    render({ preview: preview({ section: null, landing: true }) });
    const window = fold()!;
    expect(byRole(window, 'status', 'Finding the layers at the line…')).toBeTruthy();
    expect(queryByRole(window, 'listbox', /Layers/)).toBeNull();
  });

  it('keeps its collapsed state apart from the other workspaces’ windows', () => {
    render({});
    act(() => fold()?.querySelector<HTMLButtonElement>('button[aria-expanded]')?.click());
    expect(localStorage.getItem('oristudio:fold-tool-hint-collapsed')).toBe('true');
    expect(localStorage.getItem('oristudio:simulator-tool-hint-collapsed')).toBeNull();
  });
});
