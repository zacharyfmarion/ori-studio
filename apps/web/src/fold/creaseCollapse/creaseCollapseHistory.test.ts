import { describe, expect, it } from 'vitest';
import {
  FOLD_COLLAPSE_NO_HISTORY,
  FOLD_COLLAPSE_UNUSED,
  collapseDrawnOn,
  collapseEdited,
  collapseHistoryAnswer,
  collapseHolds,
  collapseRedone,
  collapseUndone,
  sameCollapseHold,
  type FoldCollapseEdit,
  type FoldCollapseHolding,
} from './creaseCollapseHistory';
import type { FoldCollapseNewLine } from './creaseCollapseStretches';

const line = (y: number): FoldCollapseNewLine => ({
  a: [0, y],
  b: [1, y],
  to: 'valley',
  letter: 'valley',
});

const holding = (lines: number): FoldCollapseEdit => ({
  picks: [],
  lines: Array.from({ length: lines }, (_, k) => line((k + 1) / 8)),
  use: FOLD_COLLAPSE_UNUSED,
  hold: null,
});

describe("Collapse's own history", () => {
  it('brings back what it held before each edit, and makes the edit again', () => {
    const none = holding(0);
    const one = holding(1);
    const two = holding(2);
    let history = collapseEdited(FOLD_COLLAPSE_NO_HISTORY, none);
    history = collapseEdited(history, one);
    expect(history).toEqual({ undo: [none, one], redo: [] });

    const undone = collapseUndone(history, two);
    expect(undone).toEqual({ edit: one, history: { undo: [none], redo: [two] } });
    const again = collapseUndone(undone!.history, one);
    expect(again).toEqual({ edit: none, history: { undo: [], redo: [two, one] } });
    expect(collapseUndone(again!.history, none)).toBeNull();

    const redone = collapseRedone(again!.history, none);
    expect(redone).toEqual({ edit: one, history: { undo: [none], redo: [two] } });
    // A new edit made after an undo leaves nothing to redo.
    expect(collapseEdited(redone!.history, one)).toEqual({ undo: [none, one], redo: [] });
    expect(collapseRedone(FOLD_COLLAPSE_NO_HISTORY, none)).toBeNull();
  });

  it('answers Undo and Redo while it holds anything or has an edit to step, and leaves them to the document after', () => {
    const state = (over: Partial<FoldCollapseHolding> = {}): FoldCollapseHolding => ({
      tool: 'collapse',
      collapseStart: null,
      collapsePicks: [],
      collapseLines: [],
      collapseHistory: FOLD_COLLAPSE_NO_HISTORY,
      ...over,
    });
    const answers = (over: Partial<FoldCollapseHolding>) => [
      collapseHistoryAnswer(state(over), 'undo'),
      collapseHistoryAnswer(state(over), 'redo'),
    ];
    const edited = collapseEdited(FOLD_COLLAPSE_NO_HISTORY, holding(0));
    const start = { pane: 'folded' as const, at: { x: 0.2, y: 0.3 } };

    // Holding nothing, with nothing to step: the document's, as without Collapse.
    expect(answers({})).toEqual(['pass', 'pass']);
    // A line drawn: Undo takes it back; Redo has nothing, but must not drop it.
    expect(answers({ collapseLines: [line(0.5)], collapseHistory: edited })).toEqual([
      'run',
      'hold',
    ]);
    // A start placed: Undo lets go of it first.
    expect(answers({ collapseStart: start })).toEqual(['run', 'hold']);
    // Everything let go by Esc, an edit of its own: Undo brings it back.
    expect(answers({ collapseHistory: edited })).toEqual(['run', 'hold']);
    // Undone to nothing: Redo makes it again, and Undo reaches the document.
    expect(answers({ collapseHistory: { undo: [], redo: [holding(1)] } })).toEqual(['pass', 'run']);
    // Held without an edit to step (the pieces' own healing is not one): neither runs.
    expect(answers({ collapsePicks: [{}] })).toEqual(['hold', 'hold']);
    // Another tool in hand: always the document's.
    expect(
      answers({ tool: 'valley', collapseLines: [line(0.5)], collapseHistory: edited })
    ).toEqual(['pass', 'pass']);
    expect(collapseHolds(state({ collapseStart: start }))).toBe(true);
    expect(collapseHolds(state({ collapseHistory: edited }))).toBe(false);
  });

  it('names the panes its lines were drawn on', () => {
    expect(collapseDrawnOn(FOLD_COLLAPSE_UNUSED)).toBe('none');
    expect(collapseDrawnOn({ throughAll: true, folded: true, creasePattern: false })).toBe(
      'folded'
    );
    expect(collapseDrawnOn({ throughAll: false, folded: false, creasePattern: true })).toBe(
      'crease_pattern'
    );
    expect(collapseDrawnOn({ throughAll: false, folded: true, creasePattern: true })).toBe('both');
  });

  it('tells one point held from another by where it is, and none from any', () => {
    expect(sameCollapseHold(null, null)).toBe(true);
    expect(sameCollapseHold([0.25, 0.5], [0.25, 0.5])).toBe(true);
    expect(sameCollapseHold([0.25, 0.5], [0.25, 0.75])).toBe(false);
    expect(sameCollapseHold([0.25, 0.5], null)).toBe(false);
    expect(sameCollapseHold(null, [0.25, 0.5])).toBe(false);
  });
});
