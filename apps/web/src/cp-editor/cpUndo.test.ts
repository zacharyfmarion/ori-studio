import { describe, expect, it, vi } from 'vitest';
import type { OristudioCpDocumentState } from '../engine/oristudioCpTypes';
import { emptyOristudioCpSelection } from '../lib/creasePatternViewport';
import { MAX_CP_HISTORY } from './cpCommandRules';
import type { CpDocumentBinding } from './cpDocumentBinding';
import {
  putBackCpUndoEntry,
  redoneCpStacks,
  undoneCpStacks,
  withCpUndoEntry,
  type CpPattern,
  type CpUndoEntry,
} from './cpUndo';

const entry = (label: string): CpUndoEntry => ({
  selection: emptyOristudioCpSelection(),
  label,
  timestamp: '',
});
const entries = (count: number, name: string) =>
  Array.from({ length: count }, (_, index) => entry(`${name} ${index}`));
const labels = (stack: readonly CpUndoEntry[]) => stack.map(({ label }) => label);

describe('the undo stacks', () => {
  it('drops the oldest step at the cap, and says which', () => {
    const full = entries(MAX_CP_HISTORY, 'edit');
    const dropped = vi.fn();
    const stack = withCpUndoEntry(full, entry('newest'), dropped);
    expect(labels(stack)).toEqual([...labels(full).slice(1), 'newest']);
    expect(dropped.mock.calls).toEqual([[full[0]]]);

    dropped.mockClear();
    expect(labels(withCpUndoEntry(entries(1, 'edit'), entry('newest'), dropped))).toEqual([
      'edit 0',
      'newest',
    ]);
    expect(dropped).not.toHaveBeenCalled();
  });

  it('moves a step across, and holds the other stack to the cap', () => {
    const past = entries(3, 'past');
    const future = entries(2, 'future');
    const undone = undoneCpStacks({ past, future }, entry('back'));
    expect(labels(undone.past)).toEqual(['past 0', 'past 1']);
    expect(labels(undone.future)).toEqual(['back', 'future 0', 'future 1']);
    const redone = redoneCpStacks({ past, future }, entry('forth'));
    expect(labels(redone.past)).toEqual(['past 0', 'past 1', 'past 2', 'forth']);
    expect(labels(redone.future)).toEqual(['future 1']);

    const full = entries(MAX_CP_HISTORY, 'full');
    expect(undoneCpStacks({ past, future: full }, entry('back')).future).toHaveLength(
      MAX_CP_HISTORY
    );
    expect(labels(redoneCpStacks({ past: full, future }, entry('forth')).past)).toEqual([
      ...labels(full).slice(1),
      'forth',
    ]);
  });
});

describe('putBackCpUndoEntry', () => {
  const restored = {} as OristudioCpDocumentState;
  const document = {
    document: {},
    source: { format: 'cp', filename: 'case.cp', path: null },
  } as unknown as OristudioCpDocumentState;
  const pattern: CpPattern = { document, selection: emptyOristudioCpSelection() };
  const restoreDocument = vi.fn(async () => restored);
  const binding = { restoreDocument } as unknown as CpDocumentBinding;

  it('puts a pattern held as a snapshot back, and holds the one it replaces the same way', async () => {
    const snapshot = document.document;
    const step = await putBackCpUndoEntry(binding, () => pattern, {
      ...entry('Paste'),
      document: { snapshot },
    });
    expect(restoreDocument).toHaveBeenCalledWith(snapshot, document.source);
    expect(step.document).toBe(restored);
    expect(step.opposite).toMatchObject({ document: { snapshot }, label: 'Paste' });
  });

  it('refuses with nothing open, and for a step that holds no pattern', async () => {
    await expect(putBackCpUndoEntry(binding, () => null, entry('Paste'))).rejects.toThrow(
      /No editable crease-pattern/
    );
    await expect(putBackCpUndoEntry(binding, () => pattern, entry('Paste'))).rejects.toThrow(
      /"Paste" holds no crease pattern/
    );
  });
});
