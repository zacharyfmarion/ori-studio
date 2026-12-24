import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  inProcessClient,
  startCpKernel,
  unanswered,
  wasmAvailable,
  type CpWasm,
} from '../../cp-editor/inProcessCpKernel.testSupport';
import type {
  OristudioCpCommandPayload,
  OristudioCpDocumentSnapshot,
} from '../../engine/oristudioCpTypes';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import type { OristudioCpHistoryEntry } from './types';

/**
 * Selections through the store against the real CP kernel, in Node: the kernel
 * answers a selection with the selected lines, and the store keeps its
 * snapshot. Two copies of the selection have to stay right — the store's ids,
 * which the canvas draws, and the kernel's flags, which region commands read —
 * through undo, redo, the edits around them and a deselect.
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

/** Four separate mountain creases, one unit apart, ids 1-4 from the bottom. */
const PARALLEL_CP = '2 0 0 1 0\n2 0 1 1 1\n2 0 2 1 2\n2 0 3 1 3\n';

/** A box drag over the creases at heights `from..=to`. */
function boxOver(from: number, to: number, additive = false): OristudioCpCommandPayload {
  return {
    points: [
      { x: -0.5, y: from - 0.5 },
      { x: 1.5, y: to + 0.5 },
    ],
    replace_selection: !additive,
  };
}

describe.skipIf(!wasmAvailable)('selection commands against the kernel', () => {
  let wasm: CpWasm;
  let store: typeof import('./store').useWorkspaceStore;

  beforeAll(async () => {
    wasm = await startCpKernel();
    kernel.client = inProcessClient(wasm);
    store = (await import('./store')).useWorkspaceStore;
  });

  beforeEach(async () => {
    const { loadOristudioCpDocumentFromText } = await import('./oristudioCpRuntime');
    const documentState = await loadOristudioCpDocumentFromText(PARALLEL_CP, {
      format: 'cp',
      filename: 'parallel.cp',
    });
    store.setState({
      oristudioCpDocument: documentState,
      oristudioCpSelection: emptyOristudioCpSelection(),
      oristudioCpHistoryPast: [],
      oristudioCpHistoryFuture: [],
      // The Edit canvas, which is what makes undo the crease pattern's.
      activePanelId: 'crease-pattern',
      dirty: false,
    });
    expect(store.getState().activeEditingContext).toBe('crease-pattern');
  });

  const state = () => store.getState();
  const storeIds = () => state().oristudioCpSelection.lines;
  /** The kernel's own flags, read from the kernel. */
  const kernelIds = () => {
    const handle = state().oristudioCpDocument?.handle;
    if (handle === undefined) throw new Error('no document');
    const document = wasm.document_snapshot(handle) as OristudioCpDocumentSnapshot;
    return document.crease_pattern.line_segments.flatMap((line, index) =>
      line.selected === 0 ? [] : [index + 1]
    );
  };
  /** The flags on the store's snapshot, which an `.osf` save writes. */
  const snapshotIds = () =>
    (state().oristudioCpDocument?.document.crease_pattern.line_segments ?? []).flatMap(
      (line, index) => (line.selected === 0 ? [] : [index + 1])
    );
  const select = (
    payload: OristudioCpCommandPayload,
    operation: OristudioCpOperationId = 'CreaseSelect'
  ) => state().executeOristudioCpCommand(operation, payload);

  it('answers a box select with the lines it selected and keeps the document', async () => {
    const before = state().oristudioCpDocument;
    const artifactRevision = state().foldArtifactRevision;

    await expect(select(boxOver(0, 1))).resolves.toBe(true);

    expect(storeIds()).toEqual([1, 2]);
    expect(kernelIds()).toEqual([1, 2]);
    expect(snapshotIds()).toEqual([1, 2]);
    // The same creases, so the same objects: nothing keyed on them rebuilds.
    expect(state().oristudioCpDocument?.document).toBe(before?.document);
    expect(state().oristudioCpDocument?.geometry).toBe(before?.geometry);
    expect(state().foldArtifactRevision).toBe(artifactRevision);
    expect(state().dirty).toBe(true);
    // One undo step, holding what it replaced and no document at all.
    const entry = state().oristudioCpHistoryPast.at(-1);
    expect(entry?.label).toBe('CreaseSelect');
    expect(entry?.document).toBeUndefined();
    expect(Array.from(entry?.selectedLines?.ids ?? [-1])).toEqual([]);
  });

  /**
   * Pins today's behaviour, not the behaviour anyone wants: a click selects in
   * the store alone, so the kernel never hears of it, and a Shift+drag that
   * means "add" is answered from the kernel's flags, which drops the click.
   * See `cp-selection-two-sources-of-truth`; fixing it should change this test.
   */
  it('drops a clicked crease from an additive box select (the known two-copies bug)', async () => {
    state().toggleOristudioCpLineSelection(4);
    expect(storeIds()).toEqual([4]);
    expect(kernelIds()).toEqual([]);

    await select(boxOver(0, 0, true));

    expect(storeIds()).toEqual([1]);
    expect(kernelIds()).toEqual([1]);
  });

  it('undoes and redoes a selection in both the store and the kernel', async () => {
    const document = state().oristudioCpDocument?.document;
    await select(boxOver(0, 1));
    await select(boxOver(2, 2, true));
    expect(storeIds()).toEqual([1, 2, 3]);

    await state().undo();
    expect([storeIds(), kernelIds(), snapshotIds()]).toEqual([
      [1, 2],
      [1, 2],
      [1, 2],
    ]);
    await state().undo();
    expect([storeIds(), kernelIds(), snapshotIds()]).toEqual([[], [], []]);
    await state().redo();
    expect([storeIds(), kernelIds(), snapshotIds()]).toEqual([
      [1, 2],
      [1, 2],
      [1, 2],
    ]);
    await state().redo();
    expect([storeIds(), kernelIds(), snapshotIds()]).toEqual([
      [1, 2, 3],
      [1, 2, 3],
      [1, 2, 3],
    ]);
    expect(state().oristudioCpDocument?.document).toBe(document);
    expect(state().oristudioCpHistoryFuture).toHaveLength(0);
  });

  it('undoes an unselect back to the selection it narrowed', async () => {
    await select(boxOver(0, 3));
    await select(boxOver(1, 2), 'CreaseUnselect');
    expect([storeIds(), kernelIds()]).toEqual([
      [1, 4],
      [1, 4],
    ]);

    await state().undo();
    expect([storeIds(), kernelIds()]).toEqual([
      [1, 2, 3, 4],
      [1, 2, 3, 4],
    ]);
  });

  /**
   * The edit's undo entry keeps the snapshot it replaced, and puts it back into
   * the kernel: flags and all. So the selection made just before the edit has
   * to be on that snapshot, or undoing the edit would quietly clear it in the
   * kernel and the next additive select would drop it.
   */
  it('undoes an edit made after a selection back to that selection', async () => {
    await select(boxOver(0, 1));
    await expect(
      state().executeOristudioCpCommand('CreaseMakeValley', { line_ids: [1, 2] })
    ).resolves.toBe(true);

    await state().undo();
    expect([storeIds(), kernelIds()]).toEqual([
      [1, 2],
      [1, 2],
    ]);
    const colors = state().oristudioCpDocument?.document.crease_pattern.line_segments.map(
      (line) => line.color
    );
    expect(colors).toEqual(['Red1', 'Red1', 'Red1', 'Red1']);

    await select(boxOver(3, 3, true));
    expect(storeIds()).toEqual([1, 2, 4]);
  });

  it('deselects in the kernel without fetching the document again', async () => {
    await select(boxOver(0, 1));
    const document = state().oristudioCpDocument?.document;

    state().clearOristudioCpSelection();
    await vi.waitFor(() => expect(kernelIds()).toEqual([]));
    await vi.waitFor(() => expect(state().oristudioCpDocument?.lastCommandResult).toBeNull());

    expect(storeIds()).toEqual([]);
    expect(snapshotIds()).toEqual([]);
    expect(state().oristudioCpDocument?.document).toBe(document);
  });

  /**
   * An edit's undo entry holds the compact geometry the store held, not the
   * snapshot decoded from it, and undo and redo put it back with
   * `restore_from_compact`. One entry is restored as often as the user goes
   * back and forth over it, so each restore must leave it whole.
   */
  describe('compact undo entries', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const client = () => kernel.client as ReturnType<typeof inProcessClient>;
    const colors = () =>
      state().oristudioCpDocument?.document.crease_pattern.line_segments.map((line) => line.color);
    const geometryOf = (entry: OristudioCpHistoryEntry | undefined) =>
      entry?.document && 'geometry' in entry.document ? entry.document.geometry : null;

    it('keeps the geometry the store held and restores from it each time', async () => {
      const compact = vi.spyOn(client(), 'restoreFromCompact');
      const structured = vi.spyOn(client(), 'restoreDocument');
      await select(boxOver(0, 1));
      const before = state().oristudioCpDocument;
      await state().executeOristudioCpCommand('CreaseSetLineColor', {
        line_ids: [1],
        line_color: 'Cyan3',
      });

      // The very arrays the store held, with the selection written into them.
      expect(geometryOf(state().oristudioCpHistoryPast.at(-1))).toBe(before?.geometry);

      for (let round = 0; round < 3; round += 1) {
        await state().undo();
        expect(colors()).toEqual(['Red1', 'Red1', 'Red1', 'Red1']);
        expect([storeIds(), kernelIds(), snapshotIds()]).toEqual([
          [1, 2],
          [1, 2],
          [1, 2],
        ]);
        await state().redo();
        expect(colors()).toEqual(['Cyan3', 'Red1', 'Red1', 'Red1']);
        expect([storeIds(), kernelIds(), snapshotIds()]).toEqual([
          [1, 2],
          [1, 2],
          [1, 2],
        ]);
      }
      expect(compact).toHaveBeenCalledTimes(6);
      expect(structured).not.toHaveBeenCalled();
      expect(state().status).not.toBe('error');
    });

    it('keeps no document for an overlay step, either way', async () => {
      const compact = vi.spyOn(client(), 'restoreFromCompact');
      const document = state().oristudioCpDocument?.document;
      state().recordAnnotationHistory([], 'Add text');
      expect(state().oristudioCpHistoryPast.at(-1)).toMatchObject({ overlayOnly: true });
      expect(state().oristudioCpHistoryPast.at(-1)?.document).toBeUndefined();

      await state().undo();
      expect(state().oristudioCpHistoryFuture[0]).toMatchObject({ overlayOnly: true });
      expect(state().oristudioCpHistoryFuture[0]?.document).toBeUndefined();
      expect(state().oristudioCpDocument?.document).toBe(document);
      expect(compact).not.toHaveBeenCalled();
    });
  });

  /** Let every call in flight land, and whatever its answer goes on to call. */
  const settle = async () => {
    do {
      await new Promise((resolve) => setTimeout(resolve, 0));
    } while (unanswered > 0);
  };

  /**
   * A selection that lands while an edit is in flight must not write into the
   * store's snapshot: the edit has already taken that snapshot for its undo
   * entry, so undoing the edit would put the selection's flags back into the
   * kernel while the store's ids came back from the entry.
   */
  describe('while an edit is in flight', () => {
    // Edits that keep the kernel's flags, so the store's ids and the kernel's
    // flags still agree once one lands. `CreaseMakeValley` would not: Oriedita's
    // `fix2` unselects everything after it, and the store keeps its ids.
    const recolor = () =>
      state().executeOristudioCpCommand('CreaseSetLineColor', {
        line_ids: [1, 2],
        line_color: 'Cyan3',
      });
    const edits: [string, () => Promise<boolean>][] = [
      ['a command', recolor],
      ['a grid change', () => state().setOristudioCpGridSize(7)],
    ];

    it.each(edits)('a deselect leaves %s its undo snapshot', async (_, edit) => {
      await select(boxOver(0, 1));
      const editing = edit();
      state().clearOristudioCpSelection();
      await expect(editing).resolves.toBe(true);
      await settle();
      expect(state().oristudioCpHistoryPast.map((entry) => entry.label)).toHaveLength(2);

      await state().undo();
      expect(storeIds()).toEqual([1, 2]);
      expect(kernelIds()).toEqual([1, 2]);
      expect(snapshotIds()).toEqual([1, 2]);
    });

    it('a box select leaves the edit its undo snapshot', async () => {
      await select(boxOver(0, 1));
      const editing = recolor();
      const selecting = select(boxOver(2, 3));
      await Promise.all([editing, selecting]);
      await settle();
      expect([storeIds(), kernelIds(), snapshotIds()]).toEqual([
        [3, 4],
        [3, 4],
        [3, 4],
      ]);

      // Back through the select and the edit to the first select, both copies
      // agreeing at every step.
      for (const expected of [[1, 2], [1, 2], []]) {
        await state().undo();
        expect([storeIds(), kernelIds(), snapshotIds()]).toEqual([expected, expected, expected]);
      }
      expect(state().status).not.toBe('error');
    });

    it('a deselect leaves an undo its redo snapshot', async () => {
      await select(boxOver(0, 1));
      await recolor();
      const undoing = state().undo();
      state().clearOristudioCpSelection();
      await undoing;
      await settle();

      await state().redo();
      expect(storeIds()).toEqual([1, 2]);
      expect(kernelIds()).toEqual([1, 2]);
      expect(snapshotIds()).toEqual([1, 2]);
    });

    it('still selects in place once the edit has landed', async () => {
      await recolor();
      await state().undo();
      await state().redo();
      const document = state().oristudioCpDocument?.document;

      await select(boxOver(0, 1));
      expect(state().oristudioCpDocument?.document).toBe(document);
      expect([storeIds(), kernelIds(), snapshotIds()]).toEqual([
        [1, 2],
        [1, 2],
        [1, 2],
      ]);
    });
  });

  it('runs every selection-only operation through the kernel as a selection', async () => {
    const { SELECTION_ONLY_CP_OPERATIONS } = await import('./cpSelectedLines');
    const handle = state().oristudioCpDocument?.handle ?? -1;
    for (const operation of SELECTION_ONLY_CP_OPERATIONS) {
      expect(() =>
        wasm.execute_cp_selection_command(handle, operation, {
          points: [
            { x: 0.5, y: -0.5 },
            { x: 0.6, y: 3.5 },
          ],
        })
      ).not.toThrow();
    }
    expect(() =>
      wasm.execute_cp_selection_command(handle, 'CreaseMakeValley', { line_ids: [1] })
    ).toThrow();
  });
});
