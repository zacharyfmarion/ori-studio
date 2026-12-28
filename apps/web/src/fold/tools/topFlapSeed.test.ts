import { describe, expect, it } from 'vitest';
import { bookScene, flatSquareLandmarks, flatSquareScene } from '../canvas/foldCanvas.fixtures';
import { foldPickIndex, type FoldPick } from '../canvas/foldPicking';
import type { FoldCrossSection, FoldCrossSectionRow, FoldFlap } from '../engine/foldEngineWire';
import type { FoldToolId } from './foldToolCatalog';
import { FOLD_TOOL_INITIAL, type FoldToolSeed, type FoldToolState } from './foldToolState';
import {
  defaultFlapFocus,
  lineSectionProbe,
  lineSideKeyOf,
  seedForTool,
  takesTopFlap,
  topFlapSeed,
} from './topFlapSeed';

const row = (faces: number[], flap: number): FoldCrossSectionRow => ({
  faces,
  spans: [[0, 1]],
  flap,
  witness: [0.5, 0.5],
  crossed: true,
  creased: false,
});
const flapA: FoldFlap = { faces: [2, 3], witness: [0.2, 0.7] };
const flapB: FoldFlap = { faces: [0, 1], witness: [0.2, 0.2] };

/** Two flaps at the line, the engine's second on top as the front shows it. */
const twoFlaps = {
  line: { n: [0, 1], d: 0.5 },
  side: 'positive',
  from: { x: 0, y: 0.5 },
  to: { x: 1, y: 0.5 },
  flaps: [flapA, flapB],
  rows: [row([1], 1), row([0], 1), row([3], 0), row([2], 0)],
  intervals: [{ start: 0, end: 1, faces: [1, 0, 3, 2], rows: [0, 1, 2, 3] }],
  order: { kind: 'layered', unordered: [] },
  layers: 4,
  joins: [],
} as unknown as FoldCrossSection;

const TOP: FoldToolSeed = { scope: 'top' };

describe('the top flap a fold takes by default (owner request, 2026-10-13)', () => {
  it('is the default of the folds that fold one flap over; a fold of a whole point takes every layer', () => {
    const takesTop: FoldToolId[] = ['valley', 'mountain', 'precrease', 'tuck'];
    const takesAll: FoldToolId[] = [
      'inside-reverse',
      'crimp',
      'open-sink',
      'closed-sink',
      'unsink',
    ];
    for (const tool of takesTop) {
      expect(takesTopFlap(tool)).toBe(true);
      expect(seedForTool(tool, TOP)).toEqual(TOP);
    }
    for (const tool of takesAll) {
      expect(takesTopFlap(tool)).toBe(false);
      expect(seedForTool(tool, TOP)).toEqual({ scope: 'all' });
    }
    // A seed the folder chose is theirs, whatever the tool.
    const picked: FoldToolSeed = { scope: 'flaps', flaps: [flapA] };
    expect(seedForTool('inside-reverse', picked)).toBe(picked);
    expect(seedForTool('valley', { scope: 'all' })).toEqual({ scope: 'all' });
    expect(
      ['squash', 'rotate', 'divide-line'].some((tool) => takesTopFlap(tool as FoldToolId))
    ).toBe(false);
  });

  it('is the flap of the section’s top row, named by the engine’s flap: the same for a mountain, the top as the front shows it', () => {
    expect(topFlapSeed(twoFlaps)).toEqual({ scope: 'flaps', flaps: [flapB] });
    const flipped = { ...twoFlaps, rows: [row([3], 0), row([2], 0), row([1], 1), row([0], 1)] };
    expect(topFlapSeed(flipped)).toEqual({ scope: 'flaps', flaps: [flapA] });
  });

  it('is every layer when the moving side is that one flap, or the section names none: the fold reads as it always did', () => {
    const one = {
      ...twoFlaps,
      flaps: [flapA],
      rows: [row([3], 0), row([2], 0)],
    } as FoldCrossSection;
    expect(topFlapSeed(one)).toEqual({ scope: 'all' });
    expect(topFlapSeed({ ...twoFlaps, rows: [] })).toEqual({ scope: 'all' });
  });
});

describe('lineSectionProbe', () => {
  const index = foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []);
  const free = (x: number, y: number): FoldPick => ({
    kind: 'free',
    pane: 'folded',
    scene: { x, y },
    sheet: [x, y],
  });
  const located = {
    ...FOLD_TOOL_INITIAL,
    lineMode: 'free' as const,
    picks: [free(0, 0.5), free(1, 0.5)],
  };

  it('asks the section of the line and side the picks locate, in the model frame, before any step', () => {
    const probe = lineSectionProbe(located, index, null);
    expect(probe).not.toBeNull();
    // An even split moves the right of the line as drawn: below it, against the normal.
    expect(probe!.side).toBe('negative');
    expect(probe!.line.n[0]).toBeCloseTo(0);
    expect(Math.abs(probe!.line.n[1])).toBeCloseTo(1);
    expect(probe!.line.d * probe!.line.n[1]).toBeCloseTo(0.5);
    expect(probe!.key).toBe(lineSideKeyOf(probe!.line, -1));
    // Swapped, the other side: another section.
    const swapped = lineSectionProbe({ ...located, swapped: true }, index, null);
    expect(swapped).toMatchObject({ side: 'positive' });
    expect(swapped!.key).not.toBe(probe!.key);
    // A tuck's line is a fold's, and so is a reverse fold's drawn between two picks.
    expect(lineSectionProbe({ ...located, tool: 'tuck' }, index, null)).toEqual(probe);
    expect(lineSectionProbe({ ...located, tool: 'inside-reverse' }, index, null)).toEqual(probe);
  });

  it('asks nothing for a fold of a whole point, a fix’s line, or a line not yet located', () => {
    // A reverse fold by a constructed line takes every layer on it, and a crimp every layer at its first.
    expect(
      lineSectionProbe({ ...located, tool: 'inside-reverse', lineMode: 'axiom-2' }, index, null)
    ).toBeNull();
    expect(lineSectionProbe({ ...located, tool: 'crimp' }, index, null)).toBeNull();
    expect(lineSectionProbe({ ...located, tool: 'squash' }, index, null)).toBeNull();
    const op = {
      kind: 'valley' as const,
      line: {
        via: 'free' as const,
        through: [
          [0, 0.4],
          [1, 0.4],
        ] as [[number, number], [number, number]],
      },
      seed: { scope: 'all' as const },
    };
    expect(lineSectionProbe({ ...located, override: { op } }, index, null)).toBeNull();
    expect(
      lineSectionProbe({ ...located, picks: located.picks.slice(0, 1) }, index, null)
    ).toBeNull();
    // An axiom's line waits for its root.
    expect(
      lineSectionProbe({ ...FOLD_TOOL_INITIAL, picks: [free(0, 0), free(1, 1)] }, index, null)
    ).toBeNull();
  });
});

describe('the top flap where the picks are (owner request, 2026-12-11)', () => {
  const left: FoldFlap = { faces: [1], witness: [0.2, 0.6] };
  const middle: FoldFlap = { faces: [2], witness: [0.6, 0.6] };
  const right: FoldFlap = { faces: [3], witness: [0.9, 0.6] };
  const spanned = (faces: number[], flap: number, span: [number, number]) => ({
    ...row(faces, flap),
    spans: [span],
  });
  /** Three flaps side by side along the line, none on top of another: the engine orders them by where they start. */
  const sideBySide = {
    ...twoFlaps,
    flaps: [left, middle, right],
    rows: [spanned([1], 0, [0, 0.3]), spanned([2], 1, [0.3, 0.7]), spanned([3], 2, [0.7, 1])],
    intervals: [
      { start: 0, end: 0.3, faces: [1], rows: [0] },
      { start: 0.3, end: 0.7, faces: [2], rows: [1] },
      { start: 0.7, end: 1, faces: [3], rows: [2] },
    ],
  } as unknown as FoldCrossSection;

  const at = (x: number, y = 0.5) => ({ x, y });
  const free = (x: number, y = 0.5): FoldPick => ({
    kind: 'free',
    pane: 'folded',
    scene: at(x, y),
    sheet: [x, y],
  });
  const point = (
    x: number,
    y = 0.5,
    pane: 'folded' | 'crease-pattern' | null = 'folded'
  ): FoldPick => ({
    kind: 'point',
    ...(pane ? { pane } : {}),
    provenance: 'free',
    sheet: [x, y],
    mark: null,
    scene: at(x, y),
  });
  const crease = (from: number, to: number): FoldPick => ({
    kind: 'segment',
    edge: 7,
    segment: 'crease',
    sheet: [
      [from, 0.5],
      [to, 0.5],
    ],
    scene: [at(from), at(to)],
  });
  const tools = (lineMode: FoldToolState['lineMode'], picks: FoldPick[], swapped = false) => ({
    ...FOLD_TOOL_INITIAL,
    tool: 'precrease' as const,
    lineMode,
    picks,
    swapped,
  });

  it('reads the stretch a free line, Axiom 1 or an existing crease lies along', () => {
    expect(defaultFlapFocus(tools('free', [free(0.75), free(0.95)]))).toEqual({
      along: [at(0.75), at(0.95)],
    });
    expect(defaultFlapFocus(tools('axiom-1', [point(0.75), point(0.95)]))).toEqual({
      along: [at(0.75), at(0.95)],
    });
    expect(defaultFlapFocus(tools('crease', [crease(0.8, 0.9)]))).toEqual({
      along: [at(0.8), at(0.9)],
    });
    // The same for the other folds that take the top flap.
    for (const tool of ['valley', 'mountain', 'tuck'] as const) {
      expect(defaultFlapFocus({ ...tools('free', [free(0.75), free(0.95)]), tool })).toEqual({
        along: [at(0.75), at(0.95)],
      });
    }
  });

  it('reads the paper a point an axiom moves is on, and with Swap the point that moves then', () => {
    // Axiom 2: the first point onto the second; swapped, the second onto the first.
    expect(defaultFlapFocus(tools('axiom-2', [point(0.8, 0.9), point(0.8, 0.1)]))).toEqual({
      material: [0.8, 0.9],
    });
    expect(defaultFlapFocus(tools('axiom-2', [point(0.8, 0.9), point(0.8, 0.1)], true))).toEqual({
      material: [0.8, 0.1],
    });
    // Axiom 5's clicks: the point to move, the pivot on the line, the line it lands on.
    const five = [point(0.8, 0.9), point(0.2), crease(0, 1)];
    expect(defaultFlapFocus(tools('axiom-5', five))).toEqual({
      material: [0.8, 0.9],
      along: [at(0.2), at(0.2)],
    });
    expect(defaultFlapFocus(tools('axiom-5', five, true))).toEqual({
      along: [at(0.2), at(0.2)],
    });
    expect(
      defaultFlapFocus(tools('axiom-7', [point(0.8, 0.9), crease(0, 1), crease(0, 1)]))
    ).toEqual({ material: [0.8, 0.9] });
    expect(
      defaultFlapFocus(tools('axiom-7', [point(0.8, 0.9), crease(0, 1), crease(0, 1)], true))
    ).toBeNull();
    // A point no pane picked names no paper.
    expect(defaultFlapFocus(tools('axiom-2', [point(0.8, 0.9, null), point(0.8, 0.1)]))).toBeNull();
  });

  it('reads the point Axiom 4 runs through, clicked after its line', () => {
    expect(defaultFlapFocus(tools('axiom-4', [crease(0, 1), point(0.8)]))).toEqual({
      along: [at(0.8), at(0.8)],
    });
  });

  it('reads nothing for another tool, a pleat, a fix’s line, Axiom 3, or picks not all in', () => {
    const drawn = tools('free', [free(0.75), free(0.95)]);
    expect(defaultFlapFocus({ ...drawn, tool: 'inside-reverse' })).toBeNull();
    expect(defaultFlapFocus({ ...drawn, tool: 'pleat' })).toBeNull();
    const op = {
      kind: 'valley' as const,
      line: {
        via: 'free' as const,
        through: [
          [0, 0.4],
          [1, 0.4],
        ] as [[number, number], [number, number]],
      },
      seed: { scope: 'all' as const },
    };
    expect(defaultFlapFocus({ ...drawn, override: { op } })).toBeNull();
    expect(defaultFlapFocus(tools('axiom-3', [crease(0, 1), crease(0, 1)]))).toBeNull();
    expect(defaultFlapFocus(tools('free', [free(0.75)]))).toBeNull();
  });

  it('defaults to the flap on top where the picks lie on the line, not the first along it', () => {
    expect(topFlapSeed(sideBySide)).toEqual({ scope: 'flaps', flaps: [left] });
    expect(topFlapSeed(sideBySide, { along: [at(0.75), at(0.95)] })).toEqual({
      scope: 'flaps',
      flaps: [right],
    });
    // A stretch over flaps side by side takes each; over all of them, every layer.
    expect(topFlapSeed(sideBySide, { along: [at(0.5), at(0.9)] })).toEqual({
      scope: 'flaps',
      flaps: [middle, right],
    });
    expect(topFlapSeed(sideBySide, { along: [at(0.1), at(0.9)] })).toEqual({ scope: 'all' });
    // Off the paper the picks name none: the first along the line, as before.
    expect(topFlapSeed(sideBySide, { along: [at(1.2), at(1.5)] })).toEqual({
      scope: 'flaps',
      flaps: [left],
    });
  });

  it('defaults to the flap holding the paper a moved point is on, over where it lies on the line', () => {
    // The book's face 2 is its right half of the sheet; its face 1 the left.
    const scene = bookScene();
    expect(topFlapSeed(sideBySide, { material: [0.8, 0.5] }, scene)).toEqual({
      scope: 'flaps',
      flaps: [middle],
    });
    expect(
      topFlapSeed(sideBySide, { material: [0.8, 0.5], along: [at(0.8), at(0.8)] }, scene)
    ).toEqual({ scope: 'flaps', flaps: [middle] });
    // Paper on no flap that moves: where it lies on the line, else the first flap.
    expect(topFlapSeed(sideBySide, { material: [5, 5], along: [at(0.8), at(0.8)] }, scene)).toEqual(
      { scope: 'flaps', flaps: [right] }
    );
    expect(topFlapSeed(sideBySide, { material: [5, 5] }, scene)).toEqual({
      scope: 'flaps',
      flaps: [left],
    });
  });
});
