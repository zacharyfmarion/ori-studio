import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCpDocumentBinding } from '../../cp-editor/cpDocumentBinding';
import {
  changeCpGrid,
  clickedCpSelection,
  deselectCpLines,
  insertCpLines,
  replaceCpLines,
  runCpCommand,
  type CpEdit,
} from '../../cp-editor/cpDocumentEdits';
import {
  putBackCpUndoEntry,
  redoneCpStacks,
  undoneCpStacks,
  withCpUndoEntry,
  type CpPattern,
  type CpUndoEntry,
} from '../../cp-editor/cpUndo';
import {
  inProcessClient,
  startCpKernel,
  unanswered,
  wasmAvailable,
  type CpWasm,
} from '../../cp-editor/inProcessCpKernel.testSupport';
import type { CpClient } from '../../engines/cpTaskSession';
import type {
  OristudioCpCommandPayload,
  OristudioCpCommandResult,
  OristudioCpDocumentState,
  OristudioCpGridMetadata,
  OristudioCpLineColor,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';

/**
 * The same edits, made through Edit's store and made with the functions in
 * `cp-editor/` that a second editor uses, against the real kernel. Both have to
 * leave the same pattern, in the editor and in the kernel, and the same undo
 * stack, after every one of them.
 */
const kernel = vi.hoisted(() => ({ client: null as unknown }));

vi.mock('../../engines/engineHost', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../engines/engineHost')>();
  return {
    ...actual,
    connectEngine: async () => kernel.client,
    isEngineConnected: () => kernel.client !== null,
  };
});

/** A 4 x 4 sheet whose middle vertex has five creases, which no fold can close. */
const SHEET_CP = [
  '1 0 0 4 0',
  '1 4 0 4 4',
  '1 4 4 0 4',
  '1 0 4 0 0',
  '2 0 0 2 2',
  '2 4 4 2 2',
  '3 4 0 2 2',
  '2 0 4 2 2',
  '3 2 0 2 2',
].join('\n');
const SOURCE = { format: 'cp' as const, filename: 'sheet.cp', path: null };

/** What the script does to a crease pattern, over either editor. */
interface ScriptedEditor {
  command(operationId: OristudioCpOperationId, payload?: OristudioCpCommandPayload): Promise<void>;
  insert(segments: OristudioCpLineSegment[]): Promise<void>;
  replace(lineIds: number[], segments: OristudioCpLineSegment[]): Promise<void>;
  grid(patch: Partial<OristudioCpGridMetadata>): Promise<void>;
  click(id: number, additive?: boolean): void;
  deselect(): void;
  undo(): Promise<void>;
  redo(): Promise<void>;
  /** Everything the pattern's edits leave behind. */
  left(): {
    document: OristudioCpDocumentState;
    selection: CpPattern['selection'];
    past: readonly CpUndoEntry[];
    future: readonly CpUndoEntry[];
    finding: string | null;
    checked: OristudioCpCommandResult | null;
    /** How often the background check was asked for. */
    rechecks: number;
  };
}

function editThroughStore(store: typeof import('./store').useWorkspaceStore): ScriptedEditor {
  const recheck = vi.fn();
  store.setState({ scheduleOristudioCamvRefresh: recheck });
  const state = () => store.getState();
  return {
    command: async (operationId, payload = {}) =>
      void (await state().executeOristudioCpCommand(operationId, payload)),
    insert: async (segments) =>
      void (await state().insertOristudioCpLineSegments(segments, 'Insert')),
    replace: async (lineIds, segments) =>
      void (await state().replaceOristudioCpLineSegments(lineIds, segments, 'Replace')),
    grid: async (patch) => void (await state().updateOristudioCpGrid(patch, 'Grid')),
    click: (id, additive) => state().toggleOristudioCpLineSelection(id, additive),
    deselect: () => state().clearOristudioCpSelection(),
    undo: () => state().undo(),
    redo: () => state().redo(),
    left: () => ({
      document: state().oristudioCpDocument!,
      selection: state().oristudioCpSelection,
      past: state().oristudioCpHistoryPast,
      future: state().oristudioCpHistoryFuture,
      finding: state().oristudioCpActiveDiagnosticId,
      checked: state().oristudioCpCamvResult,
      rechecks: recheck.mock.calls.length,
    }),
  };
}

/** The least an editor needs around the shared functions. */
async function editWithSharedFunctions(client: CpClient): Promise<ScriptedEditor> {
  const binding = createCpDocumentBinding({ client: async () => client, isConnected: () => true });
  let pattern: CpPattern = {
    document: await binding.load((api) => api.loadCp(SHEET_CP, 'sheet'), SOURCE),
    selection: emptyOristudioCpSelection(),
  };
  let stacks: { past: CpUndoEntry[]; future: CpUndoEntry[] } = { past: [], future: [] };
  let finding: string | null = null;
  let checked: OristudioCpCommandResult | null = null;
  let rechecks = 0;
  const live = () => pattern;

  const apply = (edit: CpEdit) => {
    pattern = { document: edit.document, selection: edit.selection };
    if (edit.undo) stacks = { past: withCpUndoEntry(stacks.past, edit.undo), future: [] };
    if (edit.changed === 'creases') {
      rechecks += 1;
      finding = null;
    }
  };
  const putBack = async (entry: CpUndoEntry, land: typeof undoneCpStacks) => {
    const step = await putBackCpUndoEntry(binding, live, entry);
    pattern = { document: step.document, selection: step.selection };
    stacks = land(stacks, step.opposite);
    if (step.changed === 'creases') rechecks += 1;
    finding = null;
  };
  return {
    // A refused command leaves everything as it was.
    command: (operationId, payload = {}) =>
      runCpCommand(binding, live, operationId, payload).then(
        (edit) => {
          apply(edit);
          finding = edit.finding;
          checked = edit.checked ?? checked;
        },
        () => undefined
      ),
    insert: async (segments) => {
      const edit = await insertCpLines(binding, live, segments, 'Insert');
      if (edit) apply(edit);
    },
    replace: async (lineIds, segments) => {
      const edit = await replaceCpLines(binding, live, lineIds, segments, 'Replace');
      if (edit) apply(edit);
    },
    grid: async (patch) => {
      const edit = await changeCpGrid(binding, live, patch, 'Grid');
      if (edit) apply(edit);
    },
    click: (id, additive = false) => {
      const selection = clickedCpSelection(pattern.selection, 'lines', id, additive);
      pattern = { ...pattern, selection };
    },
    deselect: () => {
      pattern = { ...pattern, selection: emptyOristudioCpSelection() };
      void deselectCpLines(binding, live).then((document) => {
        if (document) pattern = { ...pattern, document };
      });
    },
    undo: () => putBack(stacks.past.at(-1)!, undoneCpStacks),
    redo: () => putBack(stacks.future[0]!, redoneCpStacks),
    left: () => ({ ...pattern, ...stacks, finding, checked, rechecks }),
  };
}

function crease(
  [ax, ay]: [number, number],
  [bx, by]: [number, number],
  color: OristudioCpLineColor
): OristudioCpLineSegment {
  return {
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    active: 'Inactive0',
    color,
    selected: 2,
    customized: 0,
    customized_color: { red: 0, green: 0, blue: 0 },
  };
}

const box = (from: [number, number], to: [number, number], add = false) => ({
  points: [
    { x: from[0], y: from[1] },
    { x: to[0], y: to[1] },
  ],
  replace_selection: !add,
});
const recolour = (editor: ScriptedEditor, line_ids: number[]) =>
  editor.command('CreaseSetLineColor', { line_ids, line_color: 'Cyan3' });

const SCRIPT: [string, (editor: ScriptedEditor) => unknown][] = [
  ['a box select', (editor) => editor.command('CreaseSelect', box([-1, -1], [3, 3]))],
  ['a box that adds', (editor) => editor.command('CreaseSelect', box([1, 1], [5, 5], true))],
  ['a box that takes away', (editor) => editor.command('CreaseUnselect', box([1, 1], [5, 5]))],
  ['a recolour', (editor) => recolour(editor, [5, 6])],
  ['a click', (editor) => editor.click(7)],
  ['a click that adds', (editor) => editor.click(5, true)],
  ['a click that takes away', (editor) => editor.click(7, true)],
  ['make valley', (editor) => editor.command('CreaseMakeValley', { line_ids: [5] })],
  ['a paste', (editor) => editor.insert([crease([1, 0], [1, 4], 'Red1')])],
  ['a paste of nothing', (editor) => editor.insert([])],
  ['a check', (editor) => editor.command('CheckCamv')],
  ['a grid change', (editor) => editor.grid({ grid_size: 7, grid_angle: 200 })],
  ['the same grid again', (editor) => editor.grid({ grid_size: 7 })],
  ['a move', (editor) => editor.replace([5], [crease([0, 0], [3, 1], 'Blue2')])],
  ['a move of nothing', (editor) => editor.replace([], [])],
  ['a box select of it all', (editor) => editor.command('CreaseSelect', box([-1, -1], [5, 5]))],
  [
    'a split of a selected crease',
    (editor) => editor.command('VertexInsertOnCreases', { points: [{ x: 3, y: 0 }] }),
  ],
  [
    'a command the kernel refuses',
    (editor) => editor.command('NoSuchCommand' as OristudioCpOperationId),
  ],
  ['a deselect', (editor) => editor.deselect()],
  ['a deletion', (editor) => editor.command('LineSegmentDelete', { line_ids: [6, 7] })],
  // Two at once: each has to keep its undo step, and leave the other's alone.
  ['two edits', (editor) => Promise.all([recolour(editor, [1]), recolour(editor, [2])])],
  [
    'a select during an edit',
    (editor) =>
      Promise.all([recolour(editor, [3]), editor.command('CreaseSelect', box([-1, -1], [5, 5]))]),
  ],
  [
    'a deselect during an edit',
    (editor) => {
      const editing = recolour(editor, [4]);
      editor.deselect();
      return editing;
    },
  ],
  ['another select', (editor) => editor.command('CreaseSelect', box([-1, -1], [5, 5]))],
  [
    'a click during a deselect',
    (editor) => {
      editor.deselect();
      editor.click(2);
    },
  ],
  [
    'a deselect during an undo',
    (editor) => {
      const undoing = editor.undo();
      editor.deselect();
      return undoing;
    },
  ],
  ['a redo', (editor) => editor.redo()],
];

describe.skipIf(!wasmAvailable)("the shared edits, beside Edit's", () => {
  let wasm: CpWasm;
  let store: typeof import('./store').useWorkspaceStore;
  let editors: { edit: ScriptedEditor; shared: ScriptedEditor };

  beforeAll(async () => {
    wasm = await startCpKernel();
    kernel.client = inProcessClient(wasm);
    store = (await import('./store')).useWorkspaceStore;
    // Loading the whole store can take more than the usual 10 s on a busy machine.
  }, 60_000);

  beforeEach(async () => {
    const { loadOristudioCpDocumentFromText } = await import('./oristudioCpRuntime');
    store.setState({
      oristudioCpDocument: await loadOristudioCpDocumentFromText(SHEET_CP, {
        format: 'cp',
        filename: 'sheet.cp',
      }),
      oristudioCpSelection: emptyOristudioCpSelection(),
      oristudioCpHistoryPast: [],
      oristudioCpHistoryFuture: [],
      activePanelId: 'crease-pattern',
    });
    editors = {
      edit: editThroughStore(store),
      shared: await editWithSharedFunctions(kernel.client as CpClient),
    };
  });

  /** Let every call in flight land, and whatever its answer goes on to call. */
  const settle = async () => {
    do {
      await new Promise((resolve) => setTimeout(resolve, 0));
    } while (unanswered > 0);
  };

  const entryLeft = ({ document, selectedLines, selection, label }: CpUndoEntry) => ({
    document,
    selectedLines,
    selection,
    label,
  });
  /** What an editor holds that must not depend on which one it is. */
  const comparable = (editor: ScriptedEditor) => {
    const { document, past, future, ...rest } = editor.left();
    const { handle, loadSerial: _load, changeSerial: _change, ...pattern } = document;
    return {
      ...rest,
      pattern,
      kernel: wasm.document_snapshot(handle),
      past: past.map(entryLeft),
      future: future.map(entryLeft),
    };
  };

  it('leaves the same pattern and the same undo stack after every edit', async () => {
    /** Runs a step in both, and says whether each kept its snapshot and shares it with its new entry. */
    const run = async (name: string, step: (editor: ScriptedEditor) => unknown) => {
      const identity = [];
      for (const editor of [editors.edit, editors.shared]) {
        const before = editor.left();
        await step(editor);
        await settle();
        const after = editor.left();
        const entry = after.past.length > before.past.length ? after.past.at(-1) : null;
        identity.push({
          keptSnapshot: after.document.document === before.document.document,
          keptGeometry: after.document.geometry === before.document.geometry,
          sharesGeometry:
            entry?.document && 'geometry' in entry.document
              ? entry.document.geometry === before.document.geometry
              : null,
        });
      }
      expect(identity[1], name).toEqual(identity[0]);
      expect(comparable(editors.shared), name).toEqual(comparable(editors.edit));
    };

    for (const [name, step] of SCRIPT) await run(name, step);

    const depth = editors.edit.left().past.length;
    expect(depth).toBeGreaterThan(12);
    expect(editors.edit.left().checked?.diagnostic_entries?.length).toBeGreaterThan(0);
    for (const direction of ['undo', 'redo', 'undo'] as const) {
      for (let step = 0; step < depth; step += 1) {
        await run(`${direction} ${step + 1}`, (editor) => editor[direction]());
      }
    }
    // Back at the sheet as it was opened.
    const opened = wasm.document_snapshot(wasm.load_cp(SHEET_CP, 'sheet'));
    for (const editor of [editors.edit, editors.shared]) {
      expect(wasm.document_snapshot(editor.left().document.handle)).toEqual(opened);
      expect(editor.left().past).toHaveLength(0);
    }
  });
});
