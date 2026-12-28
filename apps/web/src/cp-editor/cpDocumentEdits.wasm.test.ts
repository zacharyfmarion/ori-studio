import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CpClient } from '../engines/cpTaskSession';
import type { OristudioCpDocumentSnapshot } from '../engine/oristudioCpTypes';
import { emptyOristudioCpSelection } from '../lib/creasePatternViewport';
import { createCpDocumentBinding, type CpDocumentBinding } from './cpDocumentBinding';
import {
  changeCpGrid,
  clickedCpSelection,
  deselectCpLines,
  insertCpLines,
  replaceCpLines,
  runCpCommand,
  type CpEdit,
} from './cpDocumentEdits';
import {
  inProcessClient,
  startCpKernel,
  wasmAvailable,
  type CpWasm,
} from './inProcessCpKernel.testSupport';
import { putBackCpUndoEntry, type CpPattern } from './cpUndo';

/** A square with one mountain across it, line 5. */
const SHEET_CP = ['1 0 0 4 0', '1 4 0 4 4', '1 4 4 0 4', '1 0 4 0 0', '2 0 0 4 4'].join('\n');
const SOURCE = { format: 'cp' as const, filename: 'sheet.cp', path: null };

describe('clickedCpSelection', () => {
  const selected = { ...emptyOristudioCpSelection(), lines: [1, 2], points: [3] };

  it('takes the place of the selection, or adds to it, or takes away from it', () => {
    expect(clickedCpSelection(selected, 'lines', 4, false)).toEqual({
      ...emptyOristudioCpSelection(),
      lines: [4],
    });
    expect(clickedCpSelection(selected, 'lines', 4, true)).toEqual({
      ...selected,
      lines: [1, 2, 4],
    });
    expect(clickedCpSelection(selected, 'points', 3, true)).toEqual({ ...selected, points: [] });
  });
});

describe.skipIf(!wasmAvailable)('an edit of a crease pattern', () => {
  let wasm: CpWasm;
  let binding: CpDocumentBinding;
  let pattern: CpPattern;
  const live = () => pattern;

  beforeAll(async () => {
    wasm = await startCpKernel();
  });
  beforeEach(async () => {
    const client = inProcessClient(wasm) as unknown as CpClient;
    binding = createCpDocumentBinding({ client: async () => client, isConnected: () => true });
    pattern = {
      document: await binding.load((api) => api.loadCp(SHEET_CP, 'sheet'), SOURCE),
      // A point, so that only the undo entry can bring this selection back.
      selection: { ...emptyOristudioCpSelection(), points: [1] },
    };
  });

  const inKernel = () =>
    structuredClone(wasm.document_snapshot(pattern.document.handle)) as OristudioCpDocumentSnapshot;
  const left = () => ({ kernel: inKernel(), selection: pattern.selection });
  const land = ({ document, selection }: CpPattern) => {
    pattern = { document, selection };
  };
  const moved = () => {
    const line = pattern.document.document.crease_pattern.line_segments[4]!;
    return { ...line, a: { x: 0, y: 1 }, b: { x: 4, y: 3 } };
  };

  const edits: [string, () => Promise<CpEdit | null>][] = [
    ['a command', () => runCpCommand(binding, live, 'CreaseMakeValley', { line_ids: [5] })],
    [
      'a selection',
      () =>
        runCpCommand(binding, live, 'CreaseSelect', {
          points: [
            { x: -1, y: -1 },
            { x: 5, y: 5 },
          ],
          replace_selection: true,
        }),
    ],
    ['a paste', () => insertCpLines(binding, live, [moved()], 'Paste')],
    ['a move', () => replaceCpLines(binding, live, [5], [moved()], 'Move')],
    ['a grid change', () => changeCpGrid(binding, live, { grid_size: 13 }, 'Grid')],
  ];
  it.each(edits)('%s is undone to what was there, and redone to what it made', async (_, make) => {
    const before = left();
    const edit = (await make())!;
    land(edit);
    const after = left();
    expect(after.kernel).not.toEqual(before.kernel);

    const undone = await putBackCpUndoEntry(binding, live, edit.undo!);
    land(undone);
    expect(left()).toEqual(before);

    land(await putBackCpUndoEntry(binding, live, undone.opposite));
    expect(left()).toEqual(after);
  });

  it('is not made of no creases, or of the grid there is', async () => {
    const { grid } = pattern.document.document.crease_pattern;
    expect(await insertCpLines(binding, live, [], 'Paste')).toBeNull();
    expect(await replaceCpLines(binding, live, [5], [], 'Move')).toBeNull();
    expect(await changeCpGrid(binding, live, { grid_size: grid.grid_size }, 'Grid')).toBeNull();
  });

  it('leaves a selection made during a deselect alone', async () => {
    pattern = { ...pattern, selection: emptyOristudioCpSelection() };
    expect(await deselectCpLines(binding, live)).toMatchObject({
      document: pattern.document.document,
    });

    const deselecting = deselectCpLines(binding, live);
    pattern = {
      ...pattern,
      selection: clickedCpSelection(pattern.selection, 'lines', 5, false),
    };
    expect(await deselecting).toBeNull();
  });
});
