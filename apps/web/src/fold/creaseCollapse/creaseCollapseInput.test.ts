import { describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
import type { FoldHit, FoldHitRadii, FoldPaneId } from '../canvas/foldPicking';
import type { SheetPoint } from '../document/foldSequenceDocument';
import { bookScene, flatSquare, precreasedSquare, stripScene } from './creaseCollapse.fixtures';
import { FOLD_COLLAPSE_UNUSED, type FoldCollapseStart } from './creaseCollapseHistory';
import {
  collapseClicked,
  collapseEndOf,
  collapseExistingHit,
  collapseLitOn,
  collapseModeOn,
  collapseNewHit,
  collapsePaperCreased,
  type FoldCollapseClick,
  type FoldCollapseInputState,
} from './creaseCollapseInput';
import { collapsePieceIndex, type FoldCollapsePieceIndex } from './creaseCollapsePieces';
import type { FoldCollapsePick } from './creaseCollapsePicks';
import { collapseSnapTargets } from './creaseCollapseSnap';
import type { FoldCollapseNewLine } from './creaseCollapseStretches';

const RADII: FoldHitRadii = { point: 0.02, line: 0.02 };

const state = (over: Partial<FoldCollapseInputState> = {}): FoldCollapseInputState => ({
  collapseMode: 'new',
  collapseTo: 'valley',
  collapseAngle: 180,
  collapseThroughAll: false,
  collapsePicks: [],
  collapseLines: [],
  collapseStart: null,
  collapseUse: FOLD_COLLAPSE_UNUSED,
  ...over,
});

/** Lines and picks compared whatever their order and the way each runs, to a billionth. */
const rounded = (n: number) => Math.round(n * 1e9) / 1e9 + 0;
const ends = (a: SheetPoint, b: SheetPoint) =>
  [a, b]
    .map(([x, y]) => [rounded(x), rounded(y)] as const)
    .sort((m, n) => m[0] - n[0] || m[1] - n[1]);
const plain = (lines: readonly (FoldCollapseNewLine | FoldCollapsePick)[]) =>
  lines
    .map(({ a, b, to }) => ({ ends: ends(a, b), to }))
    .sort((m, n) => m.ends[0]![0] - n.ends[0]![0] || m.ends[0]![1] - n.ends[0]![1]);

/** The edit a click makes; it fails the test when the click makes none. */
function edited(click: FoldCollapseClick) {
  if (click.kind !== 'edit') throw new Error(`no edit: ${JSON.stringify(click)}`);
  return click.edit;
}

/** A free end at `at`: no snapping, as with Option held. */
function freeEnd(
  index: FoldCollapsePieceIndex,
  start: FoldCollapseStart | null,
  pane: FoldPaneId,
  at: Point
): FoldHit {
  return collapseNewHit(collapseSnapTargets(index), start, pane, at, RADII, true);
}

/**
 * The book with a precrease through both halves where they lie on one
 * another: x = 0.25 on the left half, under, and x = 0.75 on the right half,
 * over it with its back up.
 */
const precreasedBook = () =>
  stripScene(
    [
      { x0: 0, x1: 0.25, s: 1, c: 0 },
      { x0: 0.25, x1: 0.5, s: 1, c: 0 },
      { x0: 0.5, x1: 0.75, s: -1, c: 1 },
      { x0: 0.75, x1: 1, s: -1, c: 1 },
    ],
    [3, 2, 1, 0]
  );

describe('Collapse drawing a new crease', () => {
  const index = collapsePieceIndex(bookScene(), bookScene());

  it('places a start with the first click, lets go of it clicked again, and starts on the other pane there', () => {
    const at = { x: 0.2, y: 0.3 };
    expect(collapseClicked(state(), index, freeEnd(index, null, 'folded', at))).toEqual({
      kind: 'start',
      start: { pane: 'folded', at },
    });
    const start: FoldCollapseStart = { pane: 'folded', at };
    // Within a point's reach of the start, snapped or not: that is the start, and the click lets go of it.
    const again = collapseNewHit(
      collapseSnapTargets(index),
      start,
      'folded',
      { x: 0.21, y: 0.3 },
      RADII,
      false
    );
    expect(collapseEndOf(again)).toEqual(at);
    expect(collapseClicked(state({ collapseStart: start }), index, again)).toEqual({
      kind: 'start',
      start: null,
    });
    const there = { x: 0.7, y: 0.3 };
    expect(
      collapseClicked(
        state({ collapseStart: start }),
        index,
        freeEnd(index, start, 'crease-pattern', there)
      )
    ).toEqual({ kind: 'start', start: { pane: 'crease-pattern', at: there } });
  });

  it('snaps an end to the paper’s points while Snap to points is on, and puts it anywhere when free', () => {
    const targets = collapseSnapTargets(index);
    const near = { x: 0.51, y: 0.004 };
    const snapped = collapseNewHit(targets, null, 'crease-pattern', near, RADII, false);
    expect(collapseEndOf(snapped)).toEqual({ x: 0.5, y: 0 });
    expect(snapped.pick).toMatchObject({ kind: 'free', snapped: true, sheet: [0.5, 0] });
    const free = collapseNewHit(targets, null, 'crease-pattern', near, RADII, true);
    expect(collapseEndOf(free)).toEqual(near);
    expect(free.pick).not.toHaveProperty('snapped');
    // On the folded pane an end has no one sheet point: nothing is echoed on the crease pattern.
    expect(collapseNewHit(targets, null, 'folded', near, RADII, false).pick).toMatchObject({
      kind: 'free',
      sheet: null,
    });
  });

  it('through all layers on the folded pane folds the book in quarters, in one edit that says how', () => {
    // From off the paper to off it, across the whole folded figure.
    const start: FoldCollapseStart = { pane: 'folded', at: { x: -0.1, y: 0.5 } };
    const edit = edited(
      collapseClicked(
        state({ collapseStart: start, collapseThroughAll: true }),
        index,
        freeEnd(index, start, 'folded', { x: 0.6, y: 0.5 })
      )
    );
    expect(plain(edit.lines)).toEqual([
      {
        ends: [
          [0, 0.5],
          [0.5, 0.5],
        ],
        to: 'valley',
      },
      {
        ends: [
          [0.5, 0.5],
          [1, 0.5],
        ],
        to: 'mountain',
      },
    ]);
    expect(edit.picks).toEqual([]);
    expect(edit.use).toEqual({ throughAll: true, folded: true, creasePattern: false });
  });

  it('with the toggle off on the folded pane creases the top layer where it starts, up to the fold', () => {
    const start: FoldCollapseStart = { pane: 'folded', at: { x: 0.1, y: 0.5 } };
    const edit = edited(
      collapseClicked(
        state({ collapseStart: start }),
        index,
        freeEnd(index, start, 'folded', { x: 0.7, y: 0.5 })
      )
    );
    // The right half is on top, its back up: a valley seen is a mountain on the sheet.
    expect(plain(edit.lines)).toEqual([
      {
        ends: [
          [0.5, 0.5],
          [0.9, 0.5],
        ],
        to: 'mountain',
      },
    ]);
    expect(edit.use).toEqual({ throughAll: false, folded: true, creasePattern: false });
  });

  it('on the crease pattern creases as drawn, and refuses a line through all layers that folds onto itself', () => {
    const start: FoldCollapseStart = { pane: 'crease-pattern', at: { x: 0.25, y: 0.5 } };
    const end = freeEnd(index, start, 'crease-pattern', { x: 0.75, y: 0.5 });
    expect(
      collapseClicked(state({ collapseStart: start, collapseThroughAll: true }), index, end)
    ).toEqual({ kind: 'refused', reason: 'folds-onto-itself' });
    const edit = edited(collapseClicked(state({ collapseStart: start }), index, end));
    expect(plain(edit.lines)).toEqual([
      {
        ends: [
          [0.25, 0.5],
          [0.75, 0.5],
        ],
        to: 'valley',
      },
    ]);
    expect(edit.use).toEqual({ throughAll: false, folded: false, creasePattern: true });
  });

  it('keeps how the earlier edits were made: Crease through all layers once on stays on', () => {
    const start: FoldCollapseStart = { pane: 'crease-pattern', at: { x: 0.1, y: 0.2 } };
    const edit = edited(
      collapseClicked(
        state({
          collapseStart: start,
          collapseUse: { throughAll: true, folded: true, creasePattern: false },
        }),
        index,
        freeEnd(index, start, 'crease-pattern', { x: 0.3, y: 0.2 })
      )
    );
    expect(edit.use).toEqual({ throughAll: true, folded: true, creasePattern: true });
  });
});

describe('Collapse on paper with no crease of its own', () => {
  it('draws new creases on the flat sheet whichever mode is chosen, and keeps the mode for creased paper', () => {
    const sheet = collapsePieceIndex(flatSquare(), flatSquare());
    expect(collapsePaperCreased(sheet)).toBe(false);
    expect(collapseModeOn('existing', sheet)).toBe('new');
    // Existing chosen: the first click places a start all the same, and the second draws the line.
    const existing = state({ collapseMode: 'existing' });
    const corner = { x: 0, y: 0 };
    expect(
      collapseClicked(existing, sheet, freeEnd(sheet, null, 'crease-pattern', corner))
    ).toEqual({ kind: 'start', start: { pane: 'crease-pattern', at: corner } });
    const start: FoldCollapseStart = { pane: 'crease-pattern', at: corner };
    const edit = edited(
      collapseClicked(
        { ...existing, collapseStart: start },
        sheet,
        freeEnd(sheet, start, 'crease-pattern', { x: 1, y: 1 })
      )
    );
    expect(plain(edit.lines)).toEqual([
      {
        ends: [
          [0, 0],
          [1, 1],
        ],
        to: 'valley',
      },
    ]);
    // A line drawn is no crease of the paper's own: the next click is New's still.
    const drawn = collapsePieceIndex(flatSquare(), flatSquare(), edit.lines);
    expect(collapsePaperCreased(drawn)).toBe(false);
    expect(collapseModeOn('existing', drawn)).toBe('new');
    // Creased paper, or none known yet, keeps the mode chosen.
    const creased = collapsePieceIndex(precreasedSquare(), precreasedSquare());
    expect(collapsePaperCreased(creased)).toBe(true);
    expect(collapseModeOn('existing', creased)).toBe('existing');
    expect(collapseModeOn('new', creased)).toBe('new');
    expect(collapseModeOn('existing', null)).toBe('existing');
  });
});

describe('Collapse setting the creases the paper has', () => {
  it('with Crease through all layers sets every layer lying on the crease clicked, and lights them on both panes', () => {
    const scene = precreasedBook();
    const index = collapsePieceIndex(scene, scene);
    // On the folded pane, the right half's precrease is on top, its back up.
    const hit = collapseExistingHit(index, 'folded', { x: 0.25, y: 0.5 }, 0.02, true);
    expect(hit.collapse).toMatchObject({ frontUp: false, lying: [{ flip: true }] });
    const vertical = (lit: readonly (readonly [Point, Point])[]) =>
      lit.map(([a, b]) => rounded((a.x + b.x) / 2)).sort((p, q) => p - q);
    // The other pane lights the precrease on both halves, where the sheet has them.
    expect(
      vertical(collapseLitOn(index, 'crease-pattern', hit.collapse!.piece, hit.collapse!.lying))
    ).toEqual([0.25, 0.75]);
    // The pane under the pointer: both layers lie in one place, lit once, where it is seen.
    expect(vertical(hit.collapse!.lit)).toEqual([0.25]);

    const on = edited(
      collapseClicked(state({ collapseMode: 'existing', collapseThroughAll: true }), index, hit)
    );
    // A valley as seen: the half showing its back takes a mountain on the sheet.
    expect(plain(on.picks)).toEqual([
      {
        ends: [
          [0.25, 0],
          [0.25, 1],
        ],
        to: 'valley',
      },
      {
        ends: [
          [0.75, 0],
          [0.75, 1],
        ],
        to: 'mountain',
      },
    ]);
    expect(on.use).toEqual({ throughAll: true, folded: false, creasePattern: false });

    // With the toggle off, the layer clicked alone, and nothing lit but it.
    const alone = collapseExistingHit(index, 'folded', { x: 0.25, y: 0.5 }, 0.02, false);
    expect(alone.collapse).not.toHaveProperty('lying');
    const off = edited(collapseClicked(state({ collapseMode: 'existing' }), index, alone));
    expect(plain(off.picks)).toEqual([
      {
        ends: [
          [0.75, 0],
          [0.75, 1],
        ],
        to: 'mountain',
      },
    ]);
    expect(off.use).toEqual(FOLD_COLLAPSE_UNUSED);
  });

  it('cuts a pick back to whole creases once the line that cut it is taken away', () => {
    const scene = precreasedSquare();
    const blank = collapsePieceIndex(scene, scene);
    // A line across the precrease, on the crease pattern, cuts it in two.
    const start: FoldCollapseStart = { pane: 'crease-pattern', at: { x: -0.1, y: 0.5 } };
    const drawn = edited(
      collapseClicked(
        state({ collapseStart: start }),
        blank,
        freeEnd(blank, start, 'crease-pattern', { x: 1.1, y: 0.5 })
      )
    );
    const existing = (
      held: { picks: readonly FoldCollapsePick[]; lines: readonly FoldCollapseNewLine[] },
      to: 'valley' | 'mountain' = 'valley'
    ) =>
      state({
        collapseMode: 'existing',
        collapseTo: to,
        collapsePicks: held.picks,
        collapseLines: held.lines,
      });
    const click = (
      held: { picks: readonly FoldCollapsePick[]; lines: readonly FoldCollapseNewLine[] },
      at: Point,
      to: 'valley' | 'mountain'
    ) => {
      const index = collapsePieceIndex(scene, scene, held.lines);
      return edited(
        collapseClicked(
          existing(held, to),
          index,
          collapseExistingHit(index, 'crease-pattern', at, 0.02, false)
        )
      );
    };
    // Only the lower half of the precrease set: the half alone goes with the line's crossing.
    const lower = click(drawn, { x: 0.5, y: 0.25 }, 'mountain');
    expect(plain(lower.picks)).toEqual([
      {
        ends: [
          [0.5, 0],
          [0.5, 0.5],
        ],
        to: 'mountain',
      },
    ]);
    // Half the line taken away: it still ends where the pick does.
    const half = click(lower, { x: 0.25, y: 0.5 }, 'valley');
    expect(plain(half.lines)).toEqual([
      {
        ends: [
          [0.5, 0.5],
          [1, 0.5],
        ],
        to: 'valley',
      },
    ]);
    expect(half.picks).toEqual(lower.picks);
    const none = click(half, { x: 0.75, y: 0.5 }, 'valley');
    expect(none).toMatchObject({ picks: [], lines: [] });

    // Both halves set, they are one pick: it stands once the line is gone.
    const both = click(lower, { x: 0.5, y: 0.75 }, 'mountain');
    expect(plain(both.picks)).toEqual([
      {
        ends: [
          [0.5, 0],
          [0.5, 1],
        ],
        to: 'mountain',
      },
    ]);
    const whole = click(click(both, { x: 0.25, y: 0.5 }, 'valley'), { x: 0.75, y: 0.5 }, 'valley');
    expect(whole.lines).toEqual([]);
    expect(plain(whole.picks)).toEqual([
      {
        ends: [
          [0.5, 0],
          [0.5, 1],
        ],
        to: 'mountain',
      },
    ]);
  });
});

describe('Collapse at the angle in hand', () => {
  /** What each stretch folds to, by where it runs across the sheet: its letter and its angle, if any. */
  const folds = (lines: readonly (FoldCollapseNewLine | FoldCollapsePick)[]) =>
    lines
      .map(({ a, b, to, angle }) => ({ x: rounded((a[0] + b[0]) / 2), to, angle }))
      .sort((m, n) => m.x - n.x);

  it('sets every layer through all layers at that angle: the letter flips where the paper shows its back, never the angle', () => {
    const scene = precreasedBook();
    const index = collapsePieceIndex(scene, scene);
    const hit = collapseExistingHit(index, 'folded', { x: 0.25, y: 0.5 }, 0.02, true);
    const at = (collapseAngle: number) =>
      edited(
        collapseClicked(
          state({ collapseMode: 'existing', collapseThroughAll: true, collapseAngle }),
          index,
          hit
        )
      ).picks;
    expect(folds(at(90))).toEqual([
      { x: 0.25, to: 'valley', angle: 90 },
      { x: 0.75, to: 'mountain', angle: 90 },
    ]);
    // At 180° they fold flat, as a Collapse always did: no angle is kept.
    expect(folds(at(180))).toEqual([
      { x: 0.25, to: 'valley', angle: undefined },
      { x: 0.75, to: 'mountain', angle: undefined },
    ]);
    // Auxiliary takes no angle: the precreases are open already, whatever the angle in hand.
    expect(
      collapseClicked(
        state({
          collapseMode: 'existing',
          collapseTo: 'open',
          collapseThroughAll: true,
          collapseAngle: 90,
        }),
        index,
        hit
      )
    ).toEqual({ kind: 'none' });
  });

  it('draws a new line at that angle, through all layers too', () => {
    const index = collapsePieceIndex(bookScene(), bookScene());
    const start: FoldCollapseStart = { pane: 'folded', at: { x: -0.1, y: 0.5 } };
    const edit = edited(
      collapseClicked(
        state({ collapseStart: start, collapseThroughAll: true, collapseAngle: 90 }),
        index,
        freeEnd(index, start, 'folded', { x: 0.6, y: 0.5 })
      )
    );
    expect(folds(edit.lines)).toEqual([
      { x: 0.25, to: 'valley', angle: 90 },
      { x: 0.75, to: 'mountain', angle: 90 },
    ]);
    // Drawn with Auxiliary: flat, with no angle.
    const flat = edited(
      collapseClicked(
        state({ collapseStart: start, collapseTo: 'open', collapseAngle: 90 }),
        index,
        freeEnd(index, start, 'folded', { x: 0.6, y: 0.5 })
      )
    );
    expect(flat.lines.length).toBeGreaterThan(0);
    expect(flat.lines.every((line) => line.to === 'open' && line.angle === undefined)).toBe(true);
  });
});
