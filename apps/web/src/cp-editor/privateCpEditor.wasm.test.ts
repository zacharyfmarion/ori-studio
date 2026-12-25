import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackCountedUse } from '../analytics';
import type { OristudioCpDocumentSnapshot } from '../engine/oristudioCpTypes';
import type { CpClient } from '../engines/cpTaskSession';
import {
  DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
  emptyOristudioCpSelection,
} from '../lib/creasePatternViewport';
import { copyCpLines, pasteCpLines } from './cpClipboard';
import { MAX_CP_HISTORY } from './cpCommandRules';
import { fetchDocumentAndGeometry } from './cpDocumentBinding';
import { wasmAvailable } from './inProcessCpKernel.testSupport';
import {
  createPrivateCpEditor,
  type CpEditorStart,
  type PrivateCpEditor,
  type PrivateCpEditorState,
} from './privateCpEditor';
import {
  engines,
  resetTestEngines,
  settled,
  square,
  starting,
} from './privateCpEditor.testSupport';

vi.mock('../engines/cpTaskSession', async () => {
  const { testTaskSession } = await import('./privateCpEditor.testSupport');
  return { createCpTaskSession: testTaskSession };
});
vi.mock('../monitoring', () => ({ reportError: vi.fn() }));
vi.mock('../analytics', () => ({ trackCountedUse: vi.fn() }));

/** One mountain from corner to corner, line 5. */
const DIAGONAL = square(['Red1', -200, -200, 200, 200]);
/** A crease that ends inside the paper, which no flat fold has. */
const STRAY = square(['Red1', -200, -200, 0, 0]);
const TEN_RIGHT = { kind: 'translate', delta: { x: 10, y: 0 } } as const;
const EVERYTHING = {
  points: [
    { x: -201, y: -201 },
    { x: 201, y: 201 },
  ],
  replace_selection: true,
};

const opened: PrivateCpEditor[] = [];
const ports = {
  viewOptions: () => DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
  keepViewOptions: vi.fn(),
};
function start(on: CpEditorStart): PrivateCpEditor {
  const editor = createPrivateCpEditor(on, ports);
  opened.push(editor);
  return editor;
}
async function open(on: OristudioCpDocumentSnapshot = DIAGONAL): Promise<PrivateCpEditor> {
  const editor = start(on);
  await settled(editor, (state) => !state.opening);
  return editor;
}
const examinedNow = ({ examined, revision }: PrivateCpEditorState) =>
  examined?.check.revision === revision;
const lines = (editor: PrivateCpEditor) =>
  editor.getState().document!.document.crease_pattern.line_segments;
const color = (editor: PrivateCpEditor) => lines(editor)[4]?.color;
const gridSize = (editor: PrivateCpEditor) =>
  editor.getState().document!.document.crease_pattern.grid.grid_size;
/** The pattern in an editor's own kernel, not the one it shows. */
const inKernel = (editor: PrivateCpEditor, engine = engines[0]!) =>
  engine.wasm.document_snapshot(editor.getState().document!.handle) as OristudioCpDocumentSnapshot;
const makeValley = (editor: PrivateCpEditor) =>
  editor.runCommand('CreaseMakeValley', { line_ids: [5] });

beforeEach(resetTestEngines);
afterEach(async () => {
  await Promise.all(opened.splice(0).map((editor) => editor.close()));
  vi.clearAllMocks();
});

describe.skipIf(!wasmAvailable)('opening', () => {
  it('shows the pattern as one just opened, with nothing to undo', async () => {
    const editor = start(DIAGONAL);
    expect(editor.getState()).toMatchObject({ document: null, opening: true, engine: 'starting' });
    await settled(editor, (state) => !state.opening);
    expect(lines(editor)).toHaveLength(5);
    expect(editor.getState()).toMatchObject({
      engine: 'running',
      loadId: 1,
      camera: null,
      past: [],
      error: null,
    });
    expect(editor.isChanged()).toBe(false);
  });

  it('waits for a pattern that has to be fetched', async () => {
    let give: (document: OristudioCpDocumentSnapshot) => void = () => undefined;
    const editor = start(() => new Promise((resolve) => (give = resolve)));
    await settled(editor, ({ engine }) => engine === 'running');
    expect(editor.getState()).toMatchObject({ opening: true, document: null });
    give(DIAGONAL);
    await settled(editor, (state) => !state.opening);
    expect(lines(editor)).toHaveLength(5);
  });

  it('lends its engine to what looks for the pattern', async () => {
    const editor = start((withKernel) =>
      withKernel(async (client) => {
        const handle = await client.loadDocument(DIAGONAL);
        await client.executeCommand(handle, 'CreaseMakeValley', { line_ids: [5] });
        return (await fetchDocumentAndGeometry(client, handle)).document;
      })
    );
    await settled(editor, (state) => !state.opening);
    expect(color(editor)).toBe('Blue2');
    expect(engines).toHaveLength(1);
  });

  it('is empty, and says why, when the pattern could not be had', async () => {
    const editor = start(() => Promise.reject(new Error('no such sheet')));
    await settled(editor, (state) => !state.opening);
    expect(editor.getState()).toMatchObject({ document: null, error: 'no such sheet' });
    expect(await editor.putPattern(DIAGONAL, 'Import')).toBe(true);
    expect(editor.getState().error).toBeNull();
  });

  it('refuses every change until there is a pattern, and throws at none', async () => {
    const editor = start(null);
    expect(editor.getState().opening).toBe(false);
    expect(await editor.runCommand('CreaseMakeValley', { line_ids: [1] })).toBe(false);
    expect(editor.getState().error).not.toBeNull();
    expect(await editor.setGridSize(3)).toBe(false);
    expect(await editor.changeGrid({ grid_size: 3 })).toBe(false);
    expect(await editor.undo()).toBe(false);
    expect(await editor.redo()).toBe(false);
    expect(await editor.hold()).toBeNull();
    expect(await editor.reopen()).toBe(false);
    expect(await editor.previewCommand('CreaseMakeValley', { line_ids: [1] })).toBeNull();
    expect(await editor.transformSelection(TEN_RIGHT)).toBe(false);
    expect(await editor.insertLines([])).toBe(false);
    editor.toggleLine(1);
    expect(editor.getState().selection).toEqual(emptyOristudioCpSelection());
    editor.clearSelection();
    editor.setActiveFinding('nothing');
    expect(editor.isChanged()).toBe(false);
    expect(editor.getState().document).toBeNull();
  });

  it('says so too when only its first call finds that out', async () => {
    const editor = start(() => new Promise(() => undefined));
    await settled(editor, ({ engine }) => engine === 'running');
    engines[0]!.unload();
    await settled(editor, ({ engine }) => engine === 'unavailable');
  });

  it('says that its engine never started', async () => {
    starting.fails = new Error('no worker');
    const editor = start(DIAGONAL);
    await settled(editor, (state) => !state.opening);
    expect(editor.getState()).toMatchObject({ engine: 'unavailable', error: 'no worker' });
    expect(await editor.putPattern(DIAGONAL, 'Import')).toBe(false);
  });
});

describe.skipIf(!wasmAvailable)('a change', () => {
  it('counts as a use of its tool, apart from Edit’s, once there is a pattern', async () => {
    await start(null).runCommand('CreaseMakeValley', { line_ids: [1] });
    expect(trackCountedUse).not.toHaveBeenCalled();
    await makeValley(await open());
    expect(vi.mocked(trackCountedUse).mock.calls).toEqual([
      [
        'cp tool used',
        { operation: 'CreaseMakeValley', group: expect.any(String), surface: 'pattern-editor' },
      ],
    ]);
  });

  it('waits for the ones asked for before it', async () => {
    const editor = await open();
    const asked = [
      makeValley(editor),
      editor.setGridSize(16),
      editor.undo(),
      editor.runCommand('CreaseMakeAux', { line_ids: [5] }),
    ];
    expect(await Promise.all(asked)).toEqual([true, true, true, true]);
    expect(gridSize(editor)).toBe(8);
    expect(color(editor)).not.toBe('Blue2');
    expect(editor.getState().past).toHaveLength(2);

    expect(await editor.undo()).toBe(true);
    expect(color(editor)).toBe('Blue2');
    expect(await editor.undo()).toBe(true);
    expect(color(editor)).toBe('Red1');
    expect(await editor.undo()).toBe(false);
    expect(inKernel(editor).crease_pattern.line_segments[4]!.color).toBe('Red1');
  });

  it('is made to the creases it was asked for, wherever the ones before it left them', async () => {
    const [low, high] = [['Red1', -100, 0, 0, 0] as const, ['Red1', -100, 50, 0, 50] as const];
    const editor = await open(square([...low], [...high]));
    const left = () => lines(editor).map(({ a }) => a.y);
    const drop = (id: number) => editor.runCommand('LineSegmentDelete', { line_ids: [id] });
    // Delete, pressed again before the first press has landed.
    await Promise.all([drop(5), drop(5)]);
    expect(left()).toEqual([200, 200, -200, -200, 50]);
    expect(editor.getState().past).toHaveLength(1);
    // Line 5 is the higher one now, and the lower one once the undo is in.
    await Promise.all([editor.undo(), drop(5)]);
    expect(left()).toEqual([200, 200, -200, -200, 0]);
  });

  it('that the kernel refuses says so, and holds up none after it', async () => {
    const editor = await open();
    const [refused, made] = [
      editor.runCommand('LengthenCrease', { points: [] }),
      makeValley(editor),
    ];
    expect(await refused).toBe(false);
    expect(editor.getState().error).not.toBeNull();
    expect(await made).toBe(true);
    expect(editor.getState().error).toBeNull();
    expect(editor.getState().past).toHaveLength(1);
  });

  it('does not bring back a selection cleared after it was asked for', async () => {
    const editor = await open();
    const selecting = editor.runCommand('CreaseSelect', EVERYTHING);
    editor.clearSelection();
    expect(await selecting).toBe(true);
    expect(editor.getState().selection).toEqual(emptyOristudioCpSelection());
    await editor.setGridSize(16);
    const selected = inKernel(editor).crease_pattern.line_segments.filter((line) => line.selected);
    expect(selected).toEqual([]);

    await editor.runCommand('CreaseSelect', EVERYTHING);
    expect(editor.getState().selection.lines).toEqual([1, 2, 3, 4, 5]);
  });

  it('gives the creases a new array only when they are new', async () => {
    const editor = await open();
    const before = lines(editor);
    await editor.runCommand('CreaseSelect', EVERYTHING);
    await editor.setGridSize(16);
    await editor.runCommand('CheckCamv');
    editor.setViewOption('gridVisible', false);
    editor.clearSelection();
    await settled(editor, examinedNow);
    expect(gridSize(editor)).toBe(16);
    expect(lines(editor)).toBe(before);
    await makeValley(editor);
    expect(lines(editor)).not.toBe(before);
  });

  it('leaves the state the same object until there is one', async () => {
    const editor = await open();
    await settled(editor, examinedNow);
    const seen = editor.getState();
    expect(editor.getState()).toBe(seen);
    const heard = vi.fn();
    const stop = editor.subscribe(heard);
    editor.setCamera({ centerX: 1, centerY: 2, zoom: 3, rotation: 0 });
    expect(heard).toHaveBeenCalledTimes(1);
    const { camera, ...rest } = editor.getState();
    expect(camera).not.toBeNull();
    for (const key of Object.keys(rest) as (keyof typeof rest)[]) {
      expect(rest[key], key).toBe(seen[key]);
    }
    stop();
    editor.setCamera(null);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe.skipIf(!wasmAvailable)('a preview', () => {
  const LINE = [
    { x: -100, y: 0 },
    { x: 100, y: 0 },
  ];
  const ofLine = (editor: PrivateCpEditor) =>
    editor.previewCommand('DrawCreaseRestricted', { points: LINE });

  it('changes nothing, and waits for no change', async () => {
    const editor = await open();
    await settled(editor, examinedNow);
    const seen = editor.getState();
    let answer: (result: unknown) => void = () => undefined;
    engines[0]!.instead.set('executeCommand', () => new Promise((resolve) => (answer = resolve)));
    const making = makeValley(editor);
    expect((await ofLine(editor))?.segments).toMatchObject([{ a: LINE[0], b: LINE[1] }]);
    expect(editor.getState()).toBe(seen);
    answer(null);
    await making;
  });

  it('that is refused is none, and leaves the error of the last change', async () => {
    const editor = await open();
    const { instead } = engines[0]!;
    instead.set('previewCommand', () => Promise.reject({ code: 'refused', message: 'refused' }));
    expect(await ofLine(editor)).toBeNull();
    expect(await editor.previewCommand('DrawCreaseRestricted', [] as never)).toBeNull();
    expect(editor.getState().error).toBeNull();

    await editor.runCommand('LengthenCrease', { points: [] });
    const { error } = editor.getState();
    expect(error).not.toBeNull();
    instead.delete('previewCommand');
    expect(await ofLine(editor)).not.toBeNull();
    expect(editor.getState().error).toBe(error);
  });
});

describe.skipIf(!wasmAvailable)('what is selected by hand', () => {
  const nothing = emptyOristudioCpSelection();

  it('is what was clicked: that alone, put in, or taken out', async () => {
    const editor = await open();
    const { revision } = editor.getState();
    editor.toggleLine(5);
    editor.togglePoint(1, true);
    editor.toggleCircle(2, true);
    const all = { ...nothing, lines: [5], points: [1], circles: [2] };
    expect(editor.getState().selection).toEqual(all);
    editor.unselectLine(4);
    expect(editor.getState().selection).toEqual(all);
    editor.toggleLine(3, true);
    editor.unselectLine(5);
    editor.togglePoint(1, true);
    expect(editor.getState().selection).toEqual({ ...nothing, lines: [3], circles: [2] });
    editor.toggleLine(5);
    expect(editor.getState().selection).toEqual({ ...nothing, lines: [5] });
    editor.setSelection(all);
    expect(editor.getState().selection).toEqual(all);
    expect(editor.getState()).toMatchObject({ revision, past: [] });
  });

  it('stays as it is while a commit has the pattern', async () => {
    const editor = await open();
    editor.toggleLine(5);
    const { release } = (await editor.hold())!;
    editor.toggleLine(4);
    editor.setSelection(nothing);
    expect(await editor.previewCommand('CreaseMakeValley', { line_ids: [5] })).toBeNull();
    expect(editor.getState().selection.lines).toEqual([5]);
    release();
    editor.toggleLine(4);
    expect(editor.getState().selection.lines).toEqual([4]);
  });

  it('goes when a change on its way makes other creases, and not when they are the same', async () => {
    const editor = await open();
    for (const [change, left] of [
      [() => editor.setGridSize(16), [5]],
      [() => makeValley(editor), []],
    ] as const) {
      const changing = change();
      editor.clearSelection();
      editor.toggleLine(5);
      expect(await changing).toBe(true);
      expect(editor.getState().selection.lines).toEqual(left);
    }
  });

  it('is moved as one undo step, and stays selected', async () => {
    const editor = await open(square(['Red1', -100, 0, 0, 0], ['Blue2', -100, 50, 0, 50]));
    editor.toggleLine(5);
    expect(await editor.transformSelection(TEN_RIGHT)).toBe(true);
    const moved = lines(editor).findIndex((line) => line.color === 'Red1');
    expect(lines(editor)[moved]).toMatchObject({ a: { x: -90, y: 0 }, b: { x: 10, y: 0 } });
    expect(lines(editor)).toHaveLength(6);
    expect(editor.getState().selection.lines).toEqual([moved + 1]);
    expect(editor.getState().past.map(({ label }) => label)).toEqual(['Move CP selection']);

    await editor.undo();
    expect(lines(editor)[4]).toMatchObject({ a: { x: -100, y: 0 } });
    expect(editor.getState().selection.lines).toEqual([5]);
    editor.clearSelection();
    expect(await editor.transformSelection(TEN_RIGHT)).toBe(false);
    expect(editor.getState().error).toMatch(/^Select one or more/);
  });

  it('is copied and pasted, in this editor or in another, as one undo step', async () => {
    const editor = await open();
    editor.toggleLine(5);
    const { clipboard } = copyCpLines(editor.getState())!;
    const another = await open(STRAY);
    expect(await pasteCpLines(clipboard, () => 0, another.insertLines)).toMatchObject({
      clipboardPasteCount: 1,
    });
    const { selection, past } = another.getState();
    expect(lines(another)).toHaveLength(6);
    expect(selection.lines.map((id) => lines(another)[id - 1])).toMatchObject([
      { color: 'Red1', a: { x: -192, y: -208 }, b: { x: 208, y: 192 } },
    ]);
    expect(past.map(({ label }) => label)).toEqual(['Paste CP lines']);

    await another.undo();
    expect(lines(another)).toHaveLength(5);
    expect(lines(editor)).toHaveLength(5);
  });
});

describe.skipIf(!wasmAvailable)("another pattern in this one's place", () => {
  it('is one undo step, seen from the start again', async () => {
    const editor = await open();
    await makeValley(editor);
    editor.setCamera({ centerX: 1, centerY: 2, zoom: 3, rotation: 0 });
    const { loadId } = editor.getState();
    expect(await editor.putPattern(STRAY, 'Import')).toBe(true);
    expect(editor.getState()).toMatchObject({ loadId: loadId + 1, camera: null });
    expect(editor.getState().past.map(({ label }) => label)).toEqual([
      'CreaseMakeValley',
      'Import',
    ]);
    expect(lines(editor)[4]!.b).toEqual({ x: 0, y: 0 });
    await editor.undo();
    expect(lines(editor)[4]).toMatchObject({ color: 'Blue2', b: { x: 200, y: 200 } });
  });

  it('gives back its origin and its view when it is undone, and again when it is redone', async () => {
    const editor = await open();
    const old = {
      loadId: 1,
      from: 'start',
      camera: { centerX: 1, centerY: 2, zoom: 3, rotation: 0 },
    };
    const file = { loadId: 2, from: 'file', camera: { ...old.camera, zoom: 5 } };
    editor.setCamera(old.camera);
    await editor.putPattern(STRAY, 'Import');
    expect(editor.getState()).toMatchObject({ ...file, camera: null });
    editor.setCamera(file.camera);
    await editor.setGridSize(16);

    await editor.undo();
    expect(editor.getState()).toMatchObject(file);
    await editor.undo();
    expect(editor.getState()).toMatchObject({ ...old, checkResult: null, examined: null });
    await editor.redo();
    expect(editor.getState()).toMatchObject(file);
    await editor.undo();
    expect(editor.getState()).toMatchObject(old);

    // Not the undone one's number: that one is not this one.
    await editor.putPattern(STRAY, 'Start', 'blank');
    expect(editor.getState()).toMatchObject({ loadId: 3, from: 'blank', camera: null });
  });

  it('is another file to the tools, back and forth too, and a changed one is not', async () => {
    const editor = await open();
    const file = () => editor.getState().document!.loadSerial;
    const old = file();
    await makeValley(editor);
    await editor.undo();
    expect(file()).toBe(old);

    await editor.putPattern(STRAY, 'Import');
    const imported = file();
    expect(imported).not.toBe(old);
    await editor.runCommand('CreaseSelect', EVERYTHING);
    // Cleared while a change is on its way, which reads the pattern from the engine again.
    const changing = editor.setGridSize(16);
    editor.clearSelection();
    await changing;
    await editor.setGridSize(8);
    expect(file()).toBe(imported);

    await editor.undo();
    await editor.undo();
    await editor.undo();
    expect(file()).toBe(imported);
    await editor.undo();
    expect(file()).toBe(old);
    await editor.redo();
    expect(file()).toBe(imported);
  });

  it('takes no change that was asked for of the one before', async () => {
    const editor = await open();
    editor.toggleLine(5);
    const copied = [lines(editor)[4]!];
    const across = { points: [-200, 200].map((x) => ({ x, y: 0 })) };
    const importing = editor.putPattern(STRAY, 'Import');
    const asked = [
      editor.runCommand('DrawCreaseFree', across),
      makeValley(editor),
      editor.insertLines(copied),
      editor.transformSelection(TEN_RIGHT),
      editor.setGridSize(16),
    ];
    expect(await importing).toBe(true);
    expect(await Promise.all(asked)).toEqual([false, false, false, false, false]);
    expect(lines(editor)).toMatchObject(STRAY.crease_pattern.line_segments.map(({ a }) => ({ a })));
    expect(gridSize(editor)).toBe(8);
    expect(editor.getState().past.map(({ label }) => label)).toEqual(['Import']);
    expect(editor.getState().refusal).toBeNull();
  });

  it('keeps its own origin once the step that put it there is too old to undo', async () => {
    const editor = await open();
    await editor.putPattern(STRAY, 'Import');
    for (let count = 0; count < MAX_CP_HISTORY; count += 1) {
      await editor.setGridSize(count % 2 === 0 ? 16 : 8);
    }
    while (await editor.undo());
    expect(editor.getState()).toMatchObject({ past: [], loadId: 2, from: 'file' });
  });

  it('is no undo step in an empty editor, and is what changes are counted from', async () => {
    const editor = start(null);
    const [first, second] = [
      editor.putPattern(DIAGONAL, 'Import'),
      editor.putPattern(STRAY, 'Import'),
    ];
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(editor.getState()).toMatchObject({ loadId: 2 });
    expect(editor.getState().past).toHaveLength(1);
    expect(editor.isChanged()).toBe(true);
    await editor.undo();
    expect(editor.isChanged()).toBe(false);
  });

  it('that the kernel refuses leaves the one there is', async () => {
    const editor = await open();
    const seen = editor.getState().document;
    const damaged = {
      ...DIAGONAL,
      crease_pattern: { ...DIAGONAL.crease_pattern, line_segments: 'none' },
    } as unknown as OristudioCpDocumentSnapshot;
    expect(await editor.putPattern(damaged, 'Import')).toBe(false);
    expect(editor.getState()).toMatchObject({ loadId: 1, past: [] });
    expect(editor.getState().document).toBe(seen);
    expect(editor.getState().error).not.toBeNull();
  });
});

describe.skipIf(!wasmAvailable)('whether it has changed', () => {
  it('asks the pattern, and nothing else', async () => {
    const editor = await open();
    await editor.runCommand('CreaseSelect', EVERYTHING);
    await editor.runCommand('CheckCamv');
    editor.setViewOption('gridVisible', false);
    editor.setCamera({ centerX: 1, centerY: 2, zoom: 3, rotation: 0 });
    expect(editor.isChanged()).toBe(false);

    await editor.setGridSize(16);
    engines[0]!.calls.length = 0;
    expect(editor.isChanged()).toBe(true);
    expect(engines[0]!.calls).toEqual([]);
    await editor.setGridSize(8);
    expect(editor.isChanged()).toBe(false);

    await makeValley(editor);
    expect(editor.isChanged()).toBe(true);
    await editor.undo();
    expect(editor.isChanged()).toBe(false);
  });
});

describe.skipIf(!wasmAvailable)('the check', () => {
  const found = (editor: PrivateCpEditor) =>
    editor.getState().examined?.check.result?.diagnostic_entries ?? [];

  it('answers for each pattern in turn, with its sheets', async () => {
    const editor = await open();
    await settled(editor, examinedNow);
    expect(found(editor)).toEqual([]);
    expect(editor.getState().examined!.drawing).toMatchObject({
      sheets: { sheetCount: 1 },
      from: 'start',
    });

    const changes = [
      () => editor.putPattern(STRAY, 'Import'),
      () => editor.setGridSize(16),
      () => editor.undo(),
      () => editor.undo(),
      () => editor.redo(),
    ];
    for (const change of changes) {
      const { revision } = editor.getState();
      editor.setActiveFinding('one of the last');
      await change();
      expect(editor.getState().revision).toBe(revision + 1);
      expect(editor.getState().activeFinding).toBeNull();
      expect(examinedNow(editor.getState())).toBe(false);
      await settled(editor, examinedNow);
    }
    expect(found(editor).length).toBeGreaterThan(0);
    const { examined, checkResult, document } = editor.getState();
    expect(checkResult).toBe(examined!.check.result);
    expect(examined!.drawing).toMatchObject({ from: 'file' });
    expect(examined!.drawing!.document).toBe(document!.document);
  });

  it('is not asked for by a selection, nor by taking one back', async () => {
    const editor = await open(STRAY);
    await settled(editor, examinedNow);
    editor.setActiveFinding('one');
    const { revision, examined } = editor.getState();
    await editor.runCommand('CreaseSelect', EVERYTHING);
    await editor.undo();
    editor.clearSelection();
    expect(editor.getState()).toMatchObject({ revision, activeFinding: 'one' });
    expect(editor.getState().examined).toBe(examined);
  });

  it('run by hand is the answer too, and shows its first finding', async () => {
    const editor = await open(STRAY);
    const frameModelBounds = vi.fn();
    const stop = editor.showIn({ frameModelBounds });
    await editor.runCommand('CheckCamv');
    expect(examinedNow(editor.getState())).toBe(true);
    expect(editor.getState().examined!.drawing!.sheets.sheetCount).toBe(1);
    const [first] = found(editor);
    expect(editor.getState().activeFinding).toBe(first!.id);
    expect(frameModelBounds).toHaveBeenCalledTimes(1);

    await editor.runCommand('CreaseSelect', EVERYTHING);
    expect(frameModelBounds).toHaveBeenCalledTimes(1);
    editor.setActiveFinding(first!.id);
    expect(frameModelBounds).toHaveBeenCalledTimes(2);
    stop();
    editor.setActiveFinding(first!.id);
    expect(frameModelBounds).toHaveBeenCalledTimes(2);
  });

  it('that could not run says so for the pattern it was asked about', async () => {
    starting.instead.set('executeCommand', () =>
      Promise.reject({ code: 'refused', message: 'refused' })
    );
    const editor = await open(STRAY);
    await settled(editor, examinedNow);
    expect(editor.getState().examined!.check.result).toBeNull();
    expect(editor.getState().examined!.drawing!.sheets.sheetCount).toBe(1);
    expect(editor.getState().checkResult).toBeNull();
  });
});

describe.skipIf(!wasmAvailable)('a view option', () => {
  it('is kept for the next opening, but for the ones that hide a finding', async () => {
    const editor = await open();
    editor.setViewOption('lineWidth', 3);
    expect(editor.getState().viewOptions.lineWidth).toBe(3);
    expect(ports.keepViewOptions).toHaveBeenLastCalledWith(editor.getState().viewOptions);
    editor.setViewOption('camvIssuesVisible', false);
    editor.setViewOption('suppressedCheckClasses', ['kawasaki']);
    expect(ports.keepViewOptions).toHaveBeenCalledTimes(1);
    expect(editor.getState().viewOptions.camvIssuesVisible).toBe(true);
  });
});

describe.skipIf(!wasmAvailable)('a hold', () => {
  it('has the changes asked for before it, and refuses the rest until it is let go', async () => {
    const editor = await open();
    const making = makeValley(editor);
    const holding = editor.hold();
    const late = editor.setGridSize(16);
    expect(await late).toBe(false);
    expect(await making).toBe(true);
    const { draft, release } = (await holding)!;
    expect(draft.document).toBe(editor.getState().document!.document);
    expect(draft.document.crease_pattern.line_segments[4]!.color).toBe('Blue2');
    expect(draft.changed).toBe(true);
    expect(draft.sheets.sheetCount).toBe(1);

    const seen = editor.getState().document;
    expect(await editor.runCommand('CreaseSelect', EVERYTHING)).toBe(false);
    expect(await editor.undo()).toBe(false);
    expect(await editor.putPattern(STRAY, 'Import')).toBe(false);
    expect(await editor.hold()).toBeNull();
    editor.clearSelection();
    await settled(editor, examinedNow);
    expect(editor.getState().document).toBe(seen);

    release();
    expect(await editor.setGridSize(16)).toBe(true);
    const next = (await editor.hold())!;
    // Letting go of the last one twice lets go of no other.
    release();
    expect(await editor.setGridSize(4)).toBe(false);
    next.release();
  });

  it("runs work on the editor's engine, which rejects once it is lost", async () => {
    const editor = await open();
    const { draft } = (await editor.hold())!;
    const load = () => draft.withKernel((client) => client.loadDocument(STRAY));
    const handle = await load();
    const loaded = engines[0]!.wasm.document_snapshot(handle) as OristudioCpDocumentSnapshot;
    expect(loaded.crease_pattern.line_segments).toHaveLength(5);
    expect(lines(editor)[4]!.b).toEqual({ x: 200, y: 200 });
    const working = load();
    engines[0]!.crash();
    await expect(working).rejects.toMatchObject({ code: 'cp_engine_lost' });
    await expect(load()).rejects.toMatchObject({ code: 'cp_engine_lost' });
  });
});

describe.skipIf(!wasmAvailable)('an engine that dies', () => {
  it('is said to be lost, and starts again with the pattern and its undo steps', async () => {
    const editor = await open();
    await makeValley(editor);
    const { revision, loadId } = editor.getState();
    const shown = lines(editor);
    const dying = editor.setGridSize(16);
    engines[0]!.crash();
    expect(await dying).toBe(false);
    await settled(editor, ({ engine }) => engine === 'lost');
    expect(editor.getState().error).not.toBeNull();
    expect(lines(editor)).toBe(shown);
    expect(editor.isChanged()).toBe(true);
    expect(await editor.setGridSize(16)).toBe(false);
    expect(await editor.hold()).toBeNull();
    expect(engines).toHaveLength(1);

    // An undo asked for at once waits for the pattern to be back.
    const [back, undone] = [editor.reopen(), editor.undo()];
    expect(await editor.reopen()).toBe(false);
    expect(await back).toBe(true);
    expect(engines).toHaveLength(2);
    expect(await undone).toBe(true);
    expect(color(editor)).toBe('Red1');
    expect(inKernel(editor, engines[1]).crease_pattern.line_segments[4]!.color).toBe('Red1');
    expect(editor.isChanged()).toBe(false);
    expect(editor.getState()).toMatchObject({
      engine: 'running',
      loadId,
      revision: revision + 1,
      error: null,
    });
    await editor.redo();
    expect(color(editor)).toBe('Blue2');
  });

  it('during a check is asked again after, over the very creases there were', async () => {
    starting.instead.set('executeCommand', () => new Promise(() => undefined));
    const editor = await open(STRAY);
    starting.instead.clear();
    const shown = lines(editor);
    const { loadSerial } = editor.getState().document!;
    await vi.waitFor(() => expect(engines[0]!.calls).toContain('executeCommand'));
    const dying = editor.setGridSize(16);
    engines[0]!.crash();
    expect(await dying).toBe(false);
    await settled(editor, ({ engine }) => engine === 'lost');
    expect(editor.getState().examined).toBeNull();
    expect(await editor.reopen()).toBe(true);
    await settled(editor, examinedNow);
    expect(editor.getState().examined!.check.result!.diagnostic_entries).not.toHaveLength(0);
    // The edit that was lost does not leave the pattern looking out of date.
    await editor.runCommand('CreaseSelect', EVERYTHING);
    expect(lines(editor)).toBe(shown);
    expect(editor.getState().document!.loadSerial).toBe(loadSerial);
  });

  it('before a cleared selection reached it does not bring the selection back', async () => {
    const editor = await open();
    await editor.runCommand('CreaseSelect', EVERYTHING);
    engines[0]!.instead.set('setSelectedLines', () => new Promise(() => undefined));
    editor.clearSelection();
    await vi.waitFor(() => expect(engines[0]!.calls).toContain('setSelectedLines'));
    engines[0]!.crash();
    await settled(editor, ({ engine }) => engine === 'lost');
    const shown = lines(editor);
    expect(await editor.reopen()).toBe(true);
    const { line_segments } = inKernel(editor, engines[1]).crease_pattern;
    expect(line_segments.filter((line) => line.selected)).toEqual([]);
    expect(lines(editor)).toBe(shown);
  });

  it('under a change a commit was waiting for hands over nothing', async () => {
    const editor = await open();
    await settled(editor, examinedNow);
    const [dying, holding] = [makeValley(editor), editor.hold()];
    engines[0]!.crash();
    expect(await dying).toBe(false);
    expect(await holding).toBeNull();
    expect(await editor.reopen()).toBe(true);
    expect(await makeValley(editor)).toBe(true);
  });

  it('under a commit is gone for it, though the editor has another', async () => {
    const editor = await open();
    const { draft, release } = (await editor.hold())!;
    engines[0]!.crash();
    await settled(editor, ({ engine }) => engine === 'lost');
    expect(await editor.reopen()).toBe(true);
    const work = vi.fn((client: CpClient) => client.loadDocument(STRAY));
    await expect(draft.withKernel(work)).rejects.toMatchObject({ code: 'cp_engine_lost' });
    release();
  });

  it('stays lost when it does not start, and can be asked again', async () => {
    const editor = await open();
    engines[0]!.crash();
    await settled(editor, ({ engine }) => engine === 'lost');
    starting.fails = new Error('no worker');
    expect(await editor.reopen()).toBe(false);
    expect(editor.getState()).toMatchObject({ engine: 'lost', error: 'no worker' });
    starting.fails = null;
    expect(await editor.reopen()).toBe(true);
    expect(await makeValley(editor)).toBe(true);
  });

  it('before the pattern was in opens it after', async () => {
    let give: (document: OristudioCpDocumentSnapshot) => void = () => undefined;
    const fetched = vi.fn(
      () => new Promise<OristudioCpDocumentSnapshot>((resolve) => (give = resolve))
    );
    const editor = start(fetched);
    await settled(editor, ({ engine }) => engine === 'running');
    engines[0]!.crash();
    give(DIAGONAL);
    await settled(editor, (state) => !state.opening);
    expect(editor.getState()).toMatchObject({ engine: 'lost', document: null });
    starting.fails = new Error('no worker');
    expect(await editor.reopen()).toBe(false);
    expect(editor.getState()).toMatchObject({ engine: 'lost', opening: false });
    starting.fails = null;

    const back = editor.reopen();
    // Not an empty editor while its engine starts: the pattern is on its way again.
    expect(editor.getState().opening).toBe(true);
    await vi.waitFor(() => expect(fetched).toHaveBeenCalledTimes(2));
    give(DIAGONAL);
    expect(await back).toBe(true);
    expect(lines(editor)).toHaveLength(5);
  });
});

describe.skipIf(!wasmAvailable)('two at once', () => {
  it('stay apart, though their patterns have the same handle', async () => {
    const [mine, theirs] = [await open(), await open(STRAY)];
    expect([mine, theirs].map((editor) => editor.getState().document!.handle)).toEqual([0, 0]);
    await settled(theirs, examinedNow);
    const [state, kernel] = [theirs.getState(), inKernel(theirs, engines[1])];
    engines[1]!.calls.length = 0;

    await makeValley(mine);
    await mine.runCommand('CreaseSelect', EVERYTHING);
    await mine.putPattern(DIAGONAL, 'Import');
    await mine.undo();
    await settled(mine, examinedNow);
    await mine.close();

    expect(engines[1]!.calls).toEqual([]);
    expect(theirs.getState()).toBe(state);
    expect(inKernel(theirs, engines[1])).toEqual(kernel);
    expect(engines.map(({ closed }) => closed)).toEqual([true, false]);
    expect(await makeValley(theirs)).toBe(true);
  });
});

describe.skipIf(!wasmAvailable)('closing', () => {
  it('ends the engine once, whatever is still running, and nothing changes after', async () => {
    const editor = await open();
    const running = [makeValley(editor), editor.undo(), editor.hold()];
    const closing = editor.close();
    const seen = editor.getState();
    expect(editor.close()).toBe(closing);
    await closing;
    expect(await Promise.all(running)).toEqual([false, false, null]);
    expect(engines[0]!.closed).toBe(true);
    expect(await makeValley(editor)).toBe(false);
    expect(await editor.reopen()).toBe(false);
    editor.setViewOption('lineWidth', 3);
    expect(editor.getState()).toBe(seen);
  });

  it('leaves no engine behind when it had not started', async () => {
    const editor = start(DIAGONAL);
    await editor.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(engines.filter(({ closed }) => !closed)).toEqual([]);
    expect(editor.getState().document).toBeNull();
  });
});
