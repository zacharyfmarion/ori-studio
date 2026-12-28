import { describe, expect, it } from 'vitest';
import {
  NO_LIST_SELECTION,
  extendListSelection,
  pressListEntry,
  pruneListSelection,
  sameIds,
  sameListSelection,
  selectAllEntries,
  selectEntries,
  singleListSelection,
  listSelectionOf,
  type ListSelection,
} from './listSelection';

/** Steps and turns, as a Diagram orders them: `t1` and `t2` are turns, selected as steps are. */
const ORDER = ['s1', 't1', 's2', 's3', 's4', 't2', 's5', 's6'];

const plain = { toggle: false, range: false };
const toggle = { toggle: true, range: false };
const range = { toggle: false, range: true };
const addRange = { toggle: true, range: true };

const press = (selection: ListSelection, id: string, how = plain) =>
  pressListEntry(selection, ORDER, id, how);

describe('pressListEntry', () => {
  it('selects the pressed entry alone on a plain press, as primary and anchor', () => {
    const many: ListSelection = { ids: ['s1', 's2', 's3'], primary: 's3', anchor: 's1' };
    expect(press(many, 's5')).toEqual({ ids: ['s5'], primary: 's5', anchor: 's5' });
    // On one of several selected too: the press collapses them to it.
    expect(press(many, 's2')).toEqual({ ids: ['s2'], primary: 's2', anchor: 's2' });
    // A turn is selected as a step is.
    expect(press(NO_LIST_SELECTION, 't1')).toEqual(singleListSelection('t1'));
  });

  it('adds an entry with Cmd, in the sequence’s order, making it primary and anchor', () => {
    const one = singleListSelection('s4');
    expect(press(one, 's2', toggle)).toEqual({ ids: ['s2', 's4'], primary: 's2', anchor: 's2' });
    expect(press(NO_LIST_SELECTION, 's2', toggle)).toEqual(singleListSelection('s2'));
  });

  it('takes an entry away with Cmd: the anchor moves to it, and the one still selected nearest it takes a primary’s place', () => {
    const three: ListSelection = { ids: ['s1', 's3', 's5'], primary: 's3', anchor: 's3' };
    // Not the primary: it stays.
    expect(press(three, 's5', toggle)).toEqual({ ids: ['s1', 's3'], primary: 's3', anchor: 's5' });
    // The primary: the entry still selected nearest it takes its place, the later of two as near.
    expect(press(three, 's3', toggle)).toEqual({ ids: ['s1', 's5'], primary: 's5', anchor: 's3' });
    const spread: ListSelection = { ids: ['s1', 's2', 's3', 's6'], primary: 's2', anchor: 's2' };
    expect(press(spread, 's2', toggle)).toEqual({
      ids: ['s1', 's3', 's6'],
      primary: 's3',
      anchor: 's2',
    });
    const last: ListSelection = { ids: ['s1', 's5', 's6'], primary: 's6', anchor: 's6' };
    expect(press(last, 's6', toggle).primary).toBe('s5');
    // The only one: nothing is selected, and a Shift range still reaches from it.
    const none = press(singleListSelection('s2'), 's2', toggle);
    expect(none).toEqual({ ids: [], primary: null, anchor: 's2' });
    expect(press(none, 's4', range)).toEqual({
      ids: ['s2', 's3', 's4'],
      primary: 's4',
      anchor: 's2',
    });
  });

  it('selects the range from the anchor with Shift, either way, turns included; the anchor stays', () => {
    const at = singleListSelection('s2');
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
    const picked: ListSelection = { ids: ['s1', 's5'], primary: 's5', anchor: 's5' };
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
    expect(press(NO_LIST_SELECTION, 's3', range)).toEqual(singleListSelection('s3'));
    const gone: ListSelection = { ids: ['s2'], primary: 's2', anchor: 'deleted' };
    expect(press(gone, 's4', range)).toEqual(singleListSelection('s4'));
    // Cmd+Shift with no anchor adds the one entry, as Cmd does.
    expect(press(singleListSelection('s1'), 's4', addRange)).toEqual(
      press(singleListSelection('s1'), 's4', range)
    );
  });

  it('leaves the selection as it is for an id the sequence does not hold', () => {
    const one = singleListSelection('s2');
    expect(press(one, 'missing')).toBe(one);
  });
});

describe('extendListSelection', () => {
  it('extends one entry later or earlier from the primary, the range reaching from the anchor', () => {
    let selection = singleListSelection('s2');
    selection = extendListSelection(selection, ORDER, 'later');
    expect(selection).toEqual({ ids: ['s2', 's3'], primary: 's3', anchor: 's2' });
    selection = extendListSelection(selection, ORDER, 'later');
    expect(selection).toEqual({ ids: ['s2', 's3', 's4'], primary: 's4', anchor: 's2' });
    // Back past the anchor: the range turns round it.
    selection = extendListSelection(selection, ORDER, 'earlier');
    selection = extendListSelection(selection, ORDER, 'earlier');
    selection = extendListSelection(selection, ORDER, 'earlier');
    expect(selection).toEqual({ ids: ['t1', 's2'], primary: 't1', anchor: 's2' });
  });

  it('holds at either end', () => {
    const last = singleListSelection('s6');
    expect(extendListSelection(last, ORDER, 'later')).toEqual(last);
    const first = singleListSelection('s1');
    expect(extendListSelection(first, ORDER, 'earlier')).toEqual(first);
  });

  it('starts from the first entry going later, and the last going earlier, with nothing selected', () => {
    expect(extendListSelection(NO_LIST_SELECTION, ORDER, 'later')).toEqual(
      singleListSelection('s1')
    );
    expect(extendListSelection(NO_LIST_SELECTION, ORDER, 'earlier')).toEqual(
      singleListSelection('s6')
    );
    expect(extendListSelection(NO_LIST_SELECTION, [], 'later')).toBe(NO_LIST_SELECTION);
  });

  it('goes on from the focused entry with nothing selected, as a plain arrow does', () => {
    // Escape left nothing selected and no anchor: the entry beside the focused one, alone.
    expect(extendListSelection(NO_LIST_SELECTION, ORDER, 'later', 's3')).toEqual(
      singleListSelection('s4')
    );
    expect(extendListSelection(NO_LIST_SELECTION, ORDER, 'earlier', 's3')).toEqual(
      singleListSelection('s2')
    );
    expect(extendListSelection(NO_LIST_SELECTION, ORDER, 'later', 's6')).toEqual(
      singleListSelection('s6')
    );
    // The only one taken away with Cmd: the range reaches from the anchor it
    // left, as a Shift press does.
    const none: ListSelection = { ids: [], primary: null, anchor: 's2' };
    expect(extendListSelection(none, ORDER, 'later', 's2')).toEqual({
      ids: ['s2', 's3'],
      primary: 's3',
      anchor: 's2',
    });
    // A selection is what grows; the focus is only a way in with none.
    expect(extendListSelection(singleListSelection('s2'), ORDER, 'later', 's5')).toEqual({
      ids: ['s2', 's3'],
      primary: 's3',
      anchor: 's2',
    });
    // A focused entry the sequence does not hold: from the ends, as with no focus.
    expect(extendListSelection(NO_LIST_SELECTION, ORDER, 'later', 'missing')).toEqual(
      singleListSelection('s1')
    );
  });

  it('keeps a Cmd-picked set’s anchor: the range replaces it', () => {
    const picked: ListSelection = { ids: ['s1', 's5'], primary: 's5', anchor: 's5' };
    expect(extendListSelection(picked, ORDER, 'later')).toEqual({
      ids: ['s5', 's6'],
      primary: 's6',
      anchor: 's5',
    });
  });
});

describe('selectAllEntries', () => {
  it('selects every entry, keeping the primary, the anchor the first', () => {
    expect(selectAllEntries(singleListSelection('s3'), ORDER)).toEqual({
      ids: ORDER,
      primary: 's3',
      anchor: 's1',
    });
    // With nothing selected, the last entry is the primary.
    expect(selectAllEntries(NO_LIST_SELECTION, ORDER)).toEqual({
      ids: ORDER,
      primary: 's6',
      anchor: 's1',
    });
    expect(selectAllEntries(NO_LIST_SELECTION, [])).toBe(NO_LIST_SELECTION);
  });
});

describe('pruneListSelection', () => {
  it('keeps the selection as it is when every entry is still there', () => {
    const picked: ListSelection = { ids: ['s1', 's5'], primary: 's5', anchor: 's1' };
    expect(pruneListSelection(picked, ORDER)).toBe(picked);
    expect(pruneListSelection(NO_LIST_SELECTION, ORDER)).toBe(NO_LIST_SELECTION);
  });

  it('drops the entries that went; a primary that went gives its place to the last still selected', () => {
    const picked: ListSelection = { ids: ['s1', 's3', 's5'], primary: 's5', anchor: 's1' };
    const without = ORDER.filter((id) => id !== 's5' && id !== 's1');
    expect(pruneListSelection(picked, without)).toEqual({
      ids: ['s3'],
      primary: 's3',
      anchor: 's3',
    });
    expect(pruneListSelection(picked, ['s2'])).toEqual({ ids: [], primary: null, anchor: null });
  });

  it('puts the entries kept back in the sequence’s order when an undo or a redo moved them', () => {
    // Selected after a move put s5 and s6 first, then undone: the set reads in the order restored.
    const picked: ListSelection = { ids: ['s5', 's6', 's1'], primary: 's1', anchor: 's1' };
    expect(pruneListSelection(picked, ORDER)).toEqual({
      ids: ['s1', 's5', 's6'],
      primary: 's1',
      anchor: 's1',
    });
    // Their last is the last in that order: a primary that went gives its place to it.
    const gone: ListSelection = { ids: ['s5', 's6', 's1'], primary: 'x', anchor: 's1' };
    expect(pruneListSelection(gone, ORDER).primary).toBe('s6');
  });
});

describe('listSelectionOf', () => {
  it('makes a stored selection whole: the set holds the primary, and nothing has none', () => {
    expect(listSelectionOf('s2', [], 's2')).toEqual(singleListSelection('s2'));
    expect(listSelectionOf('s2', ['s1', 's2'], 's1')).toEqual({
      ids: ['s1', 's2'],
      primary: 's2',
      anchor: 's1',
    });
    // A set without its primary: the primary alone.
    expect(listSelectionOf('s3', ['s1', 's2'], 's1').ids).toEqual(['s3']);
    expect(listSelectionOf(null, ['s1'], 's1')).toEqual({ ids: [], primary: null, anchor: 's1' });
  });
});

describe('selectEntries', () => {
  it('selects the entries named, in the list’s order and each once: the last the primary and the anchor', () => {
    expect(selectEntries(ORDER, ['s5', 's1', 's3', 's1', 'gone'])).toEqual({
      ids: ['s1', 's3', 's5'],
      primary: 's5',
      anchor: 's5',
    });
    expect(selectEntries(ORDER, ['gone'])).toBe(NO_LIST_SELECTION);
    expect(selectEntries(ORDER, [])).toBe(NO_LIST_SELECTION);
  });

  it('keeps the anchor given, while it is one of them', () => {
    expect(selectEntries(ORDER, ['s2', 's4'], 's2').anchor).toBe('s2');
    expect(selectEntries(ORDER, ['s2', 's4'], 's6').anchor).toBe('s4');
  });
});

describe('sameIds and sameListSelection', () => {
  it('tell the same ids in the same order, and the same primary and anchor, from any others', () => {
    expect(sameIds(['s1', 's2'], ['s1', 's2'])).toBe(true);
    expect(sameIds(['s1', 's2'], ['s2', 's1'])).toBe(false);
    expect(sameIds(['s1'], ['s1', 's2'])).toBe(false);
    const picked: ListSelection = { ids: ['s1', 's2'], primary: 's2', anchor: 's1' };
    expect(sameListSelection(picked, { ...picked, ids: ['s1', 's2'] })).toBe(true);
    expect(sameListSelection(picked, { ...picked, primary: 's1' })).toBe(false);
    expect(sameListSelection(picked, { ...picked, anchor: 's2' })).toBe(false);
    expect(sameListSelection(picked, { ...picked, ids: ['s2'] })).toBe(false);
  });
});
