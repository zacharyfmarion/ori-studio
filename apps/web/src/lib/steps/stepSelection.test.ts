import { describe, expect, it } from 'vitest';
import {
  NO_STEP_SELECTION,
  extendStepSelection,
  pressStep,
  pruneStepSelection,
  selectAllSteps,
  singleStepSelection,
  stepSelectionOf,
  type StepSelection,
} from './stepSelection';

/** Steps and turns, as a Diagram orders them: `t1` and `t2` are turns, selected as steps are. */
const ORDER = ['s1', 't1', 's2', 's3', 's4', 't2', 's5', 's6'];

const plain = { toggle: false, range: false };
const toggle = { toggle: true, range: false };
const range = { toggle: false, range: true };
const addRange = { toggle: true, range: true };

const press = (selection: StepSelection, id: string, how = plain) =>
  pressStep(selection, ORDER, id, how);

describe('pressStep', () => {
  it('selects the pressed entry alone on a plain press, as primary and anchor', () => {
    const many: StepSelection = { ids: ['s1', 's2', 's3'], primary: 's3', anchor: 's1' };
    expect(press(many, 's5')).toEqual({ ids: ['s5'], primary: 's5', anchor: 's5' });
    // On one of several selected too: the press collapses them to it.
    expect(press(many, 's2')).toEqual({ ids: ['s2'], primary: 's2', anchor: 's2' });
    // A turn is selected as a step is.
    expect(press(NO_STEP_SELECTION, 't1')).toEqual(singleStepSelection('t1'));
  });

  it('adds an entry with Cmd, in the sequence’s order, making it primary and anchor', () => {
    const one = singleStepSelection('s4');
    expect(press(one, 's2', toggle)).toEqual({ ids: ['s2', 's4'], primary: 's2', anchor: 's2' });
    expect(press(NO_STEP_SELECTION, 's2', toggle)).toEqual(singleStepSelection('s2'));
  });

  it('takes an entry away with Cmd: the anchor moves to it, and the one still selected nearest it takes a primary’s place', () => {
    const three: StepSelection = { ids: ['s1', 's3', 's5'], primary: 's3', anchor: 's3' };
    // Not the primary: it stays.
    expect(press(three, 's5', toggle)).toEqual({ ids: ['s1', 's3'], primary: 's3', anchor: 's5' });
    // The primary: the entry still selected nearest it takes its place, the later of two as near.
    expect(press(three, 's3', toggle)).toEqual({ ids: ['s1', 's5'], primary: 's5', anchor: 's3' });
    const spread: StepSelection = { ids: ['s1', 's2', 's3', 's6'], primary: 's2', anchor: 's2' };
    expect(press(spread, 's2', toggle)).toEqual({
      ids: ['s1', 's3', 's6'],
      primary: 's3',
      anchor: 's2',
    });
    const last: StepSelection = { ids: ['s1', 's5', 's6'], primary: 's6', anchor: 's6' };
    expect(press(last, 's6', toggle).primary).toBe('s5');
    // The only one: nothing is selected, and a Shift range still reaches from it.
    const none = press(singleStepSelection('s2'), 's2', toggle);
    expect(none).toEqual({ ids: [], primary: null, anchor: 's2' });
    expect(press(none, 's4', range)).toEqual({
      ids: ['s2', 's3', 's4'],
      primary: 's4',
      anchor: 's2',
    });
  });

  it('selects the range from the anchor with Shift, either way, turns included; the anchor stays', () => {
    const at = singleStepSelection('s2');
    expect(press(at, 's5', range)).toEqual({
      ids: ['s2', 's3', 's4', 't2', 's5'],
      primary: 's5',
      anchor: 's2',
    });
    expect(press(at, 's1', range)).toEqual({
      ids: ['s1', 't1', 's2'],
      primary: 's1',
      anchor: 's2',
    });
    // Another Shift press re-draws the range from the same anchor: what it left goes.
    const longer = press(at, 's6', range);
    expect(press(longer, 's3', range)).toEqual({ ids: ['s2', 's3'], primary: 's3', anchor: 's2' });
  });

  it('adds the range with Cmd+Shift, keeping what was selected', () => {
    const picked: StepSelection = { ids: ['s1', 's5'], primary: 's5', anchor: 's5' };
    expect(press(picked, 's6', addRange)).toEqual({
      ids: ['s1', 's5', 's6'],
      primary: 's6',
      anchor: 's5',
    });
    expect(press(picked, 's3', addRange)).toEqual({
      ids: ['s1', 's3', 's4', 't2', 's5'],
      primary: 's3',
      anchor: 's5',
    });
  });

  it('treats a Shift press with no anchor in the sequence as a plain one', () => {
    expect(press(NO_STEP_SELECTION, 's3', range)).toEqual(singleStepSelection('s3'));
    const gone: StepSelection = { ids: ['s2'], primary: 's2', anchor: 'deleted' };
    expect(press(gone, 's4', range)).toEqual(singleStepSelection('s4'));
    // Cmd+Shift with no anchor adds the one entry, as Cmd does.
    expect(press(singleStepSelection('s1'), 's4', addRange)).toEqual(
      press(singleStepSelection('s1'), 's4', range)
    );
  });

  it('leaves the selection as it is for an id the sequence does not hold', () => {
    const one = singleStepSelection('s2');
    expect(press(one, 'missing')).toBe(one);
  });
});

describe('extendStepSelection', () => {
  it('extends one entry later or earlier from the primary, the range reaching from the anchor', () => {
    let selection = singleStepSelection('s2');
    selection = extendStepSelection(selection, ORDER, 'later');
    expect(selection).toEqual({ ids: ['s2', 's3'], primary: 's3', anchor: 's2' });
    selection = extendStepSelection(selection, ORDER, 'later');
    expect(selection).toEqual({ ids: ['s2', 's3', 's4'], primary: 's4', anchor: 's2' });
    // Back past the anchor: the range turns round it.
    selection = extendStepSelection(selection, ORDER, 'earlier');
    selection = extendStepSelection(selection, ORDER, 'earlier');
    selection = extendStepSelection(selection, ORDER, 'earlier');
    expect(selection).toEqual({ ids: ['t1', 's2'], primary: 't1', anchor: 's2' });
  });

  it('holds at either end', () => {
    const last = singleStepSelection('s6');
    expect(extendStepSelection(last, ORDER, 'later')).toEqual(last);
    const first = singleStepSelection('s1');
    expect(extendStepSelection(first, ORDER, 'earlier')).toEqual(first);
  });

  it('starts from the first entry going later, and the last going earlier, with nothing selected', () => {
    expect(extendStepSelection(NO_STEP_SELECTION, ORDER, 'later')).toEqual(
      singleStepSelection('s1')
    );
    expect(extendStepSelection(NO_STEP_SELECTION, ORDER, 'earlier')).toEqual(
      singleStepSelection('s6')
    );
    expect(extendStepSelection(NO_STEP_SELECTION, [], 'later')).toBe(NO_STEP_SELECTION);
  });

  it('goes on from the focused entry with nothing selected, as a plain arrow does', () => {
    // Escape left nothing selected and no anchor: the entry beside the focused one, alone.
    expect(extendStepSelection(NO_STEP_SELECTION, ORDER, 'later', 's3')).toEqual(
      singleStepSelection('s4')
    );
    expect(extendStepSelection(NO_STEP_SELECTION, ORDER, 'earlier', 's3')).toEqual(
      singleStepSelection('s2')
    );
    expect(extendStepSelection(NO_STEP_SELECTION, ORDER, 'later', 's6')).toEqual(
      singleStepSelection('s6')
    );
    // The only one taken away with Cmd: the range reaches from the anchor it
    // left, as a Shift press does.
    const none: StepSelection = { ids: [], primary: null, anchor: 's2' };
    expect(extendStepSelection(none, ORDER, 'later', 's2')).toEqual({
      ids: ['s2', 's3'],
      primary: 's3',
      anchor: 's2',
    });
    // A selection is what grows; the focus is only a way in with none.
    expect(extendStepSelection(singleStepSelection('s2'), ORDER, 'later', 's5')).toEqual({
      ids: ['s2', 's3'],
      primary: 's3',
      anchor: 's2',
    });
    // A focused entry the sequence does not hold: from the ends, as with no focus.
    expect(extendStepSelection(NO_STEP_SELECTION, ORDER, 'later', 'missing')).toEqual(
      singleStepSelection('s1')
    );
  });

  it('keeps a Cmd-picked set’s anchor: the range replaces it', () => {
    const picked: StepSelection = { ids: ['s1', 's5'], primary: 's5', anchor: 's5' };
    expect(extendStepSelection(picked, ORDER, 'later')).toEqual({
      ids: ['s5', 's6'],
      primary: 's6',
      anchor: 's5',
    });
  });
});

describe('selectAllSteps', () => {
  it('selects every entry, keeping the primary, the anchor the first', () => {
    expect(selectAllSteps(singleStepSelection('s3'), ORDER)).toEqual({
      ids: ORDER,
      primary: 's3',
      anchor: 's1',
    });
    // With nothing selected, the last entry is the primary.
    expect(selectAllSteps(NO_STEP_SELECTION, ORDER)).toEqual({
      ids: ORDER,
      primary: 's6',
      anchor: 's1',
    });
    expect(selectAllSteps(NO_STEP_SELECTION, [])).toBe(NO_STEP_SELECTION);
  });
});

describe('pruneStepSelection', () => {
  it('keeps the selection as it is when every entry is still there', () => {
    const picked: StepSelection = { ids: ['s1', 's5'], primary: 's5', anchor: 's1' };
    expect(pruneStepSelection(picked, ORDER)).toBe(picked);
    expect(pruneStepSelection(NO_STEP_SELECTION, ORDER)).toBe(NO_STEP_SELECTION);
  });

  it('drops the entries that went; a primary that went gives its place to the last still selected', () => {
    const picked: StepSelection = { ids: ['s1', 's3', 's5'], primary: 's5', anchor: 's1' };
    const without = ORDER.filter((id) => id !== 's5' && id !== 's1');
    expect(pruneStepSelection(picked, without)).toEqual({
      ids: ['s3'],
      primary: 's3',
      anchor: 's3',
    });
    expect(pruneStepSelection(picked, ['s2'])).toEqual({ ids: [], primary: null, anchor: null });
  });

  it('puts the entries kept back in the sequence’s order when an undo or a redo moved them', () => {
    // Selected after a move put s5 and s6 first, then undone: the set reads in the order restored.
    const picked: StepSelection = { ids: ['s5', 's6', 's1'], primary: 's1', anchor: 's1' };
    expect(pruneStepSelection(picked, ORDER)).toEqual({
      ids: ['s1', 's5', 's6'],
      primary: 's1',
      anchor: 's1',
    });
    // Their last is the last in that order: a primary that went gives its place to it.
    const gone: StepSelection = { ids: ['s5', 's6', 's1'], primary: 'x', anchor: 's1' };
    expect(pruneStepSelection(gone, ORDER).primary).toBe('s6');
  });
});

describe('stepSelectionOf', () => {
  it('makes a stored selection whole: the set holds the primary, and nothing has none', () => {
    expect(stepSelectionOf('s2', [], 's2')).toEqual(singleStepSelection('s2'));
    expect(stepSelectionOf('s2', ['s1', 's2'], 's1')).toEqual({
      ids: ['s1', 's2'],
      primary: 's2',
      anchor: 's1',
    });
    // A set without its primary: the primary alone.
    expect(stepSelectionOf('s3', ['s1', 's2'], 's1').ids).toEqual(['s3']);
    expect(stepSelectionOf(null, ['s1'], 's1')).toEqual({ ids: [], primary: null, anchor: 's1' });
  });
});
