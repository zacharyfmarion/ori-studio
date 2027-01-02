import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CpClient } from '../engines/cpTaskSession';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
} from '../engine/oristudioCpTypes';
import { createStarterOristudioCpDocument } from '../lib/oristudioCpStarterDocument';
import { createCpDocumentBinding, type CpDocumentBinding } from './cpDocumentBinding';
import {
  inProcessClient,
  startCpKernel,
  wasmAvailable,
  type CpWasm,
} from './inProcessCpKernel.testSupport';

const SOURCE = { format: 'cp' as const, filename: 'case.cp', path: null };
const NO_LINES = { ids: new Uint32Array(0), values: new Int32Array(0) };

/** An editor over a kernel of its own: a client that counts its calls, and a binding on it. */
function editorOver(wasm: CpWasm) {
  const calls: string[] = [];
  const client = new Proxy(inProcessClient(wasm), {
    get(target, name: string) {
      const method = target[name as keyof typeof target];
      if (typeof method !== 'function') return undefined;
      return (...args: never[]) => {
        calls.push(name);
        return (method as (...given: never[]) => unknown)(...args);
      };
    },
  }) as unknown as CpClient;
  const connect = vi.fn(async () => client);
  const binding = createCpDocumentBinding({ client: connect, isConnected: () => true });
  return { wasm, calls, client, connect, binding };
}

type Editor = ReturnType<typeof editorOver>;

const open = (editor: Editor, title = 'case') =>
  editor.binding.load((api) => api.loadDocument(createStarterOristudioCpDocument(title)), SOURCE);
const colors = (document: OristudioCpDocumentSnapshot) =>
  document.crease_pattern.line_segments.map((line) => line.color);
const inKernel = (editor: Editor, handle: number) =>
  editor.wasm.document_snapshot(handle) as OristudioCpDocumentSnapshot;

describe.skipIf(!wasmAvailable)('createCpDocumentBinding', () => {
  let wasm: CpWasm;

  beforeAll(async () => {
    wasm = await startCpKernel();
  });

  let editor: Editor;
  beforeEach(() => {
    editor = editorOver(wasm);
  });

  type Call = [string, (binding: CpDocumentBinding, state: OristudioCpDocumentState) => unknown];
  const line = (state: OristudioCpDocumentState) => state.document.crease_pattern.line_segments[0]!;
  const changes: Call[] = [
    ['a command', (binding) => binding.execute('CreaseMakeValley', { line_ids: [1] })],
    ['an insert', (binding, state) => binding.insertLineSegments([line(state)])],
    ['a replace', (binding, state) => binding.replaceLineSegments([1], [line(state)])],
    ['a restore', (binding, state) => binding.restoreDocument(state.document)],
    ['a compact restore', (binding, state) => binding.restoreGeometry(state.geometry!)],
  ];
  const questions: Call[] = [
    ['a preview', (binding) => binding.preview('CreaseMakeValley', { line_ids: [1] })],
    ['a check', (binding) => binding.runCheck('CheckCamv')],
    ['a selection', (binding) => binding.setSelectedLines(NO_LINES)],
    ['a deselect', (binding) => binding.deselectAll()],
    ['the sheets', (binding) => binding.sheetIndex()],
    ['a refresh', (binding) => binding.refresh()],
  ];

  it('keeps two editors apart whose handles are the same number', async () => {
    // Kernels of their own, so that each gives its first document the same handle.
    vi.resetModules();
    editor = editorOver(await startCpKernel());
    vi.resetModules();
    const other = editorOver(await startCpKernel());
    const [mine, theirs] = [await open(editor), await open(other)];
    expect([mine.handle, theirs.handle]).toEqual([0, 0]);
    other.calls.length = 0;
    const before = inKernel(other, 0);

    for (const [, ask] of [...changes, ...questions]) await ask(editor.binding, mine);
    await editor.binding.execute('CreaseMakeValley', { line_ids: [1] });
    editor.binding.setSource({ ...SOURCE, filename: 'mine.cp' });

    expect(colors(inKernel(editor, 0))).toContain('Blue2');
    expect(other.calls).toEqual([]);
    expect(inKernel(other, 0)).toEqual(before);
    // Nor does an edit in one look like an edit in the other.
    expect(editor.binding.isCurrent(mine)).toBe(false);
    expect(other.binding.isCurrent(theirs)).toBe(true);
    expect((await other.binding.refresh())?.source.filename).toBe('case.cp');

    // Closing one frees its own document and nobody else's.
    await editor.binding.release();
    expect(editor.binding.handle).toBeNull();
    expect(() => inKernel(editor, 0)).toThrow();
    expect(other.calls).not.toContain('freeDocument');
    expect((await other.binding.refresh())?.document).toEqual(theirs.document);
  });

  it.each(changes)('takes a state out of date the moment %s is asked for', async (_, change) => {
    const state = await open(editor);
    expect(editor.binding.isCurrent(state)).toBe(true);
    const changing = change(editor.binding, state);
    expect(editor.binding.isCurrent(state)).toBe(false);
    const changed = (await changing) as OristudioCpDocumentState;
    expect(editor.binding.isCurrent(changed)).toBe(true);
    expect(changed.loadSerial).toBe(state.loadSerial);
    expect(changed.handle).toBe(state.handle);
  });

  /**
   * The change is held at the engine's door while a refresh goes in and reads the
   * pattern as it was. Taken for current, that state would let a selection write
   * into it by ids the change moves.
   */
  it.each(changes)('counts %s again as it goes out', async (_, change) => {
    const state = await open(editor);
    let letIn: () => void = () => undefined;
    editor.connect.mockImplementationOnce(
      () => new Promise((resolve) => (letIn = () => resolve(editor.client)))
    );
    const changing = change(editor.binding, state);
    const readMeanwhile = await editor.binding.refresh();
    letIn();
    await changing;
    expect(editor.binding.isCurrent(readMeanwhile!)).toBe(false);
  });

  it.each(questions)('leaves a state current through %s', async (_, ask) => {
    const state = await open(editor);
    await ask(editor.binding, state);
    expect(editor.binding.isCurrent(state)).toBe(true);
  });

  it('frees the document a load replaces, and only once the new one is read', async () => {
    const first = await open(editor, 'first');
    const second = await open(editor, 'second');
    expect(second.loadSerial).toBe(first.loadSerial + 1);
    expect(editor.binding.handle).toBe(second.handle);
    expect(() => inKernel(editor, first.handle)).toThrow();

    const unreadable = editorOver(wasm);
    await open(unreadable, 'kept');
    const kept = unreadable.binding.handle;
    await expect(unreadable.binding.load(async () => 9999, SOURCE)).rejects.toMatchObject({
      code: 'invalid_handle',
    });
    expect(unreadable.binding.handle).toBe(kept);
    expect(unreadable.calls.at(-1)).toBe('freeDocument');
  });

  it('opens the pattern again in an engine that replaced the one it was in', async () => {
    // Kernels of their own, so that the new one gives the pattern the old one's handle.
    vi.resetModules();
    editor = editorOver(await startCpKernel());
    vi.resetModules();
    const replacement = editorOver(await startCpKernel());
    const state = await open(editor);
    editor.connect.mockImplementation(async () => replacement.client);

    const reopened = await editor.binding.load(
      (api) => api.loadDocument(state.document),
      state.source
    );
    expect(reopened.handle).toBe(state.handle);
    expect((await editor.binding.refresh())?.document).toEqual(state.document);
  });

  it('frees nothing in an engine that replaced the one its document was in', async () => {
    await open(editor);
    const replacement = editorOver(wasm);
    editor.connect.mockResolvedValue(replacement.client);
    await editor.binding.release();
    expect(replacement.calls).toEqual([]);
  });

  describe('in an engine that replaced a crashed one', () => {
    let replacement: Editor;
    let shown: OristudioCpDocumentState | null;
    let binding: CpDocumentBinding;
    const crash = () => editor.connect.mockImplementation(async () => replacement.client);
    const load = (title: string) =>
      binding.load((api) => api.loadDocument(createStarterOristudioCpDocument(title)), SOURCE);

    beforeEach(async () => {
      // Kernels of their own: the new one has nothing the old one held.
      vi.resetModules();
      editor = editorOver(await startCpKernel());
      vi.resetModules();
      replacement = editorOver(await startCpKernel());
      binding = createCpDocumentBinding({
        client: editor.connect,
        isConnected: () => true,
        shown: () => shown,
      });
      await load('the first');
      shown = await load('case');
      shown = await binding.execute('CreaseMakeValley', { line_ids: [1] });
    });

    it.each([...changes, ...questions])('carries on with %s', async (_, call) => {
      const kept = structuredClone(shown!.document);
      crash();
      await call(binding, shown!);
      expect(replacement.calls.filter((name) => name === 'loadDocument')).toHaveLength(1);
      expect(replacement.calls[0]).toBe('loadDocument');
      expect(binding.handle).toBe(0);

      const undone = await binding.restoreDocument(kept);
      expect(undone.document).toEqual(kept);
      expect(undone.loadSerial).toBe(shown!.loadSerial);
    });

    it('opens the pattern once for calls made together', async () => {
      crash();
      const [state] = await Promise.all([binding.refresh(), binding.sheetIndex()]);
      expect(state?.document).toEqual(shown!.document);
      expect(replacement.calls.filter((name) => name === 'loadDocument')).toHaveLength(1);
    });

    it('keeps nothing of a pattern closed as it was opened again', async () => {
      const { client } = replacement;
      const closedMeanwhile = Object.assign(Object.create(client) as CpClient, {
        loadDocument: async (document: OristudioCpDocumentSnapshot) => {
          const opened = await client.loadDocument(document);
          await binding.release();
          return opened;
        },
      });
      editor.connect.mockImplementation(async () => closedMeanwhile);
      await expect(binding.refresh()).resolves.toBeNull();
      expect(replacement.calls).toEqual(['loadDocument', 'freeDocument']);
      expect(binding.handle).toBeNull();
    });

    it('still has the pattern it shows when opening another crashed', async () => {
      const failing = {
        ...inProcessClient(editor.wasm),
        documentGeometry: () => Promise.reject(new Error('The engine was lost')),
      } as unknown as CpClient;
      editor.connect.mockImplementation(async () => failing);
      await expect(load('another')).rejects.toThrow('The engine was lost');
      crash();
      expect((await binding.refresh())?.document).toEqual(shown!.document);
    });

    it.each(changes.slice(0, 3))(
      'does not take the pattern from before %s for the one after it',
      async (_, call) => {
        // The kernel makes the change, and crashes before it is read.
        const { client } = editor;
        const lost = () => Promise.reject(new Error('The engine was lost'));
        const makes =
          <A extends unknown[]>(change: (...args: A) => Promise<unknown>) =>
          async (...args: A) => {
            const answer = await change(...args);
            crash();
            return answer;
          };
        editor.connect.mockImplementation(
          async () =>
            ({
              executeCommand: makes(client.executeCommand),
              insertLineSegments: makes(client.insertLineSegments),
              replaceLineSegments: makes(client.replaceLineSegments),
              loadDocument: client.loadDocument,
              documentGeometry: lost,
              summary: lost,
              operationDescriptors: lost,
            }) as unknown as CpClient
        );
        await expect(call(binding, shown!)).rejects.toThrow('The engine was lost');
        expect((await binding.refresh())?.document).toEqual(shown!.document);
      }
    );

    it('has the one just opened when that is not shown yet', async () => {
      const opened = await load('another');
      crash();
      expect((await binding.refresh())?.document).toEqual(opened.document);
      expect(binding.loadSerial).toBe(opened.loadSerial);
    });

    it('goes back to the one shown, when the one opened in its place is no use', async () => {
      await load('another');
      crash();
      await binding.returnToShown();
      const state = await binding.execute('CreaseMakeValley', { line_ids: [2] });
      expect(state).toMatchObject({ loadSerial: shown!.loadSerial, source: shown!.source });
      expect(colors(state.document).slice(0, 2)).toEqual(['Blue2', 'Blue2']);
    });

    it('closes the one opened when nothing is shown', async () => {
      shown = null;
      await binding.returnToShown();
      expect(binding.handle).toBeNull();
    });

    it('tries again after a pattern that would not open', async () => {
      const refuses = {
        ...inProcessClient(replacement.wasm),
        loadDocument: vi.fn(() => Promise.reject(new Error('Not this time'))),
      };
      editor.connect.mockImplementation(async () => refuses as unknown as CpClient);
      await expect(binding.refresh()).rejects.toThrow('Not this time');
      await expect(binding.refresh()).rejects.toThrow('Not this time');
      expect(refuses.loadDocument).toHaveBeenCalledTimes(2);
      crash();
      expect((await binding.refresh())?.document).toEqual(shown!.document);
    });
  });

  it('opens in a new engine after one that was lost as it opened', async () => {
    editor.connect.mockResolvedValue({
      ...inProcessClient(wasm),
      operationDescriptors: () => Promise.reject(new Error('The engine was lost')),
    } as unknown as CpClient);
    await expect(open(editor)).rejects.toThrow('The engine was lost');

    editor.connect.mockResolvedValue(editor.client);
    expect((await open(editor)).operationDescriptors.length).toBeGreaterThan(0);
  });

  it('refuses every call but a refresh with no document open', async () => {
    const state = await open(editor);
    const closed = editorOver(wasm).binding;
    await expect(closed.execute('CreaseMakeValley')).rejects.toThrow(/No editable crease-pattern/);
    await expect(closed.preview('CreaseMakeValley')).rejects.toThrow(/No editable crease-pattern/);
    await expect(closed.refresh()).resolves.toBeNull();
    await expect(closed.deselectAll()).resolves.toBeNull();
    // Putting a pattern back opens it: there may be no document left to put it in.
    const restored = await closed.restoreGeometry(state.geometry!, SOURCE);
    expect(restored.document).toEqual(state.document);
    expect(closed.handle).toBe(restored.handle);
  });
});
