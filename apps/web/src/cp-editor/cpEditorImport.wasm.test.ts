import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OristudioCpDocumentSnapshot } from '../engine/oristudioCpTypes';
import { CpTaskTimeoutError } from '../engines/cpTaskSession';
import { DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS } from '../lib/creasePatternViewport';
import { CREASE_PATTERN_FILE_MAX_BYTES } from '../lib/fileFormats';
import { createStarterOristudioCpDocument } from '../lib/oristudioCpStarterDocument';
import { FileTooLargeError, type PickedFile } from '../platform/fileService';
import { createCpEditorImport, type CpEditorImporting } from './cpEditorImport';
import { startCpKernel, wasmAvailable } from './inProcessCpKernel.testSupport';
import { createPrivateCpEditor, type CpEditorStart, type PrivateCpEditor } from './privateCpEditor';
import {
  closing,
  engines,
  resetTestEngines,
  settled,
  square,
  starting,
} from './privateCpEditor.testSupport';

vi.mock('../engines/cpTaskSession', async (original) => ({
  ...(await original<typeof import('../engines/cpTaskSession')>()),
  createCpTaskSession: (await import('./privateCpEditor.testSupport')).testTaskSession,
}));
vi.mock('../monitoring', () => ({ reportError: vi.fn() }));

/** Six lines, of four kinds, and a label. */
const DRAWN: OristudioCpDocumentSnapshot = (() => {
  const document = square(['Red1', -200, -200, 200, 200], ['Blue2', -200, 200, 200, -200]);
  const texts = [{ x: 0, y: 0, text: 'head' }];
  return { ...document, crease_pattern: { ...document.crease_pattern, texts } };
})();
/** `DRAWN` in each format, as the kernel writes it. */
const written = { cp: '', fold: '', ori: '', orh: '' };
beforeAll(async () => {
  if (!wasmAvailable) return;
  const kernel = await startCpKernel();
  const handle = kernel.load_document(DRAWN);
  written.cp = kernel.export_cp(handle);
  written.fold = kernel.export_fold_file(handle, new Uint32Array(0));
  written.ori = kernel.export_ori(handle);
  written.orh = kernel.export_orh(handle);
});

function file(name: string, text: string, given: Partial<PickedFile> = {}): PickedFile {
  const bytes = new TextEncoder().encode(text);
  return { name, type: '', size: bytes.length, read: vi.fn(async () => bytes), ...given };
}

let editor: PrivateCpEditor;
let importing: CpEditorImporting;
/** Plays a press on the commit button. */
let commits: () => void;
/** The commit works on the pattern. */
let committing: boolean;
async function open(on: CpEditorStart): Promise<void> {
  editor = createPrivateCpEditor(on, {
    viewOptions: () => DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
    keepViewOptions: vi.fn(),
  });
  committing = false;
  importing = createCpEditorImport(editor, {
    getState: () => ({ busy: committing, instead: false, note: null }),
    subscribe: (listener) => {
      commits = listener;
      return () => undefined;
    },
  });
  await settled(editor, ({ engine, opening }) => engine === 'running' && !opening);
}
const lines = () => editor.getState().document?.document.crease_pattern.line_segments;

beforeEach(resetTestEngines);
afterEach(async () => {
  vi.useRealTimers();
  importing.stop();
  await editor.close();
});

describe.skipIf(!wasmAvailable)('a file', () => {
  it.each(['cp', 'fold', 'ori', 'orh'] as const)('.%s opens with every line', async (format) => {
    await open(null);
    await importing.openFiles([file(`Star.${format}`, written[format])]);
    // The kernel ends an .orh with a blank line of no length, as Oriedita does.
    const drawn = lines()!.filter(({ a, b }) => a.x !== b.x || a.y !== b.y);
    const colors = drawn.map(({ color }) => color).sort();
    expect(colors).toEqual(['Black0', 'Black0', 'Black0', 'Black0', 'Blue2', 'Red1']);
    expect(editor.getState()).toMatchObject({ from: 'file', past: [] });
    expect(editor.isChanged()).toBe(false);
    expect(engines.map(({ closed }) => closed)).toEqual([false, true]);
  });

  it('is judged the same in every format', async () => {
    await open(null);
    const verdicts = [];
    for (const format of ['cp', 'fold', 'ori', 'orh'] as const) {
      await importing.openFiles([file(`Star.${format}`, written[format])]);
      await settled(editor, ({ examined, revision }) => examined?.check.revision === revision);
      const { check, drawing } = editor.getState().examined!;
      verdicts.push({ result: check.result, sheetCount: drawing?.sheets.sheetCount });
    }
    for (const verdict of verdicts) expect(verdict).toEqual(verdicts[0]);
  });

  it('takes the place of the pattern there is, as one undo step', async () => {
    await open(square());
    await importing.openFiles([file('Star.cp', written.cp)]);
    expect(lines()).toHaveLength(6);
    expect(editor.isChanged()).toBe(true);
    expect(importing.getNote()).toBeNull();
    await editor.undo();
    expect(lines()).toHaveLength(4);
    expect(editor.isChanged()).toBe(false);
    expect(editor.getState().from).toBe('start');
  });

  it('that had text labels opens without them, and says so', async () => {
    await open(null);
    await importing.openFiles([file('Star.ori', written.ori)]);
    expect(editor.getState().document!.document.crease_pattern.texts).toEqual([]);
    expect(importing.getNote()).toEqual({
      revision: editor.getState().revision,
      tone: 'info',
      title: 'The text labels in Star.ori were left out.',
    });
  });

  it('among several is the first crease pattern, and it says so', async () => {
    await open(null);
    const [notes, star, other] = [
      file('notes.txt', ''),
      file('Star.CP', written.cp),
      file('Other.cp', written.cp),
    ];
    await importing.openFiles([notes, star, other]);
    expect(lines()).toHaveLength(6);
    expect(
      [notes.read, star.read, other.read].map((read) => vi.mocked(read).mock.calls.length)
    ).toEqual([0, 1, 0]);
    expect(importing.getNote()!.title).toBe(
      'Opened Star.CP, the first crease pattern among the files.'
    );
  });

  it.each<[string, () => PickedFile, string, string | undefined]>([
    [
      'of another kind',
      () => file('notes.txt', ''),
      'notes.txt isn’t a crease pattern.',
      'Choose a .cp, .fold, .ori or .orh file.',
    ],
    [
      'that is too large',
      () => file('Big.cp', '', { read: () => Promise.reject(new FileTooLargeError()) }),
      'Big.cp is over 64 MiB, too large to import.',
      undefined,
    ],
    [
      'that cannot be read',
      () => file('Gone.cp', '', { read: () => Promise.reject(new Error('gone')) }),
      'Gone.cp could not be read.',
      undefined,
    ],
    [
      'the kernel refuses',
      () => file('Bad.fold', '{'),
      'Bad.fold couldn’t be opened.',
      'It may be damaged, or hold no crease pattern.',
    ],
    [
      'with no lines',
      () => file('Empty.cp', ''),
      'Empty.cp couldn’t be opened.',
      'It may be damaged, or hold no crease pattern.',
    ],
  ])('%s changes nothing, and says why', async (_name, refused, title, detail) => {
    await open(square());
    await editor.setGridSize(16);
    await settled(editor, ({ examined, revision }) => examined?.check.revision === revision);
    const before = editor.getState();
    await importing.openFiles([refused()]);
    expect(importing.getNote()).toEqual({
      revision: before.revision,
      tone: 'danger',
      title,
      detail,
    });
    expect(importing.isBusy()).toBe(false);
    expect(editor.getState()).toEqual(before);
    expect(engines[0]!.closed).toBe(false);
    commits();
    expect(importing.getNote()).toBeNull();
  });

  it('is read no further than the limit', async () => {
    await open(null);
    const star = file('Star.cp', written.cp);
    await importing.openFiles([star]);
    expect(star.read).toHaveBeenCalledExactlyOnceWith(CREASE_PATTERN_FILE_MAX_BYTES);
  });

  it('that takes too long is given up, and says so', async () => {
    await open(square());
    starting.fails = new CpTaskTimeoutError();
    await importing.openFiles([file('Star.cp', written.cp)]);
    expect(importing.getNote()).toMatchObject({
      title: 'Star.cp couldn’t be opened.',
      detail: 'It took too long.',
    });
    expect(lines()).toHaveLength(4);
  });
});

describe.skipIf(!wasmAvailable)('a file on its way', () => {
  /** A file whose bytes come when told to. */
  function late(name: string) {
    let give: () => void = () => undefined;
    const bytes = new TextEncoder().encode(written.cp);
    const read = () =>
      new Promise<Uint8Array>((resolve) => {
        give = () => resolve(bytes);
      });
    return { file: file(name, '', { read }), give: () => give() };
  }

  it('is said to be opening only once that takes a while', async () => {
    await open(null);
    vi.useFakeTimers();
    const star = late('Star.cp');
    void importing.openFiles([star.file]);
    expect(importing.isBusy()).toBe(true);
    expect(importing.getNote()).toBeNull();
    vi.advanceTimersByTime(400);
    expect(importing.getNote()).toMatchObject({ tone: 'info', title: 'Opening Star.cp…' });
  });

  it('gives way to the next one', async () => {
    await open(null);
    const star = late('Star.cp');
    const first = importing.openFiles([star.file]);
    await importing.openFiles([file('notes.txt', '')]);
    star.give();
    await first;
    expect(lines()).toBeUndefined();
    expect(importing.getNote()!.title).toBe('notes.txt isn’t a crease pattern.');
  });

  it('is given up when it is stopped', async () => {
    await open(square());
    const star = late('Star.cp');
    const opening = importing.openFiles([star.file]);
    importing.stop();
    expect(importing.isBusy()).toBe(false);
    star.give();
    await opening;
    expect(lines()).toHaveLength(4);
    expect(importing.getNote()).toBeNull();
  });

  it('is given up even once it has been read', async () => {
    await open(square());
    closing.meanwhile = () => importing.stop();
    await importing.openFiles([file('Star.cp', written.cp)]);
    expect(engines.map(({ closed }) => closed)).toEqual([false, true]);
    expect(lines()).toHaveLength(4);
  });

  it.each([
    ['the window has closed', () => importing.stop()],
    ['a commit has begun', () => (committing = true)],
  ])('is not read when it is picked after %s', async (_name, meanwhile) => {
    await open(square());
    const star = file('Star.cp', written.cp);
    meanwhile();
    await importing.openFiles([star]);
    expect(star.read).not.toHaveBeenCalled();
    expect(lines()).toHaveLength(4);
    expect(importing.getNote()).toBeNull();
  });
});

describe.skipIf(!wasmAvailable)('a blank square', () => {
  it('is the one Edit starts from, and no change', async () => {
    await open(null);
    await importing.startBlank();
    const { line_segments, grid } = createStarterOristudioCpDocument().crease_pattern;
    const pattern = editor.getState().document!.document.crease_pattern;
    expect(pattern.line_segments).toEqual(line_segments);
    expect(pattern.grid).toEqual(grid);
    expect(editor.getState()).toMatchObject({ from: 'blank', past: [] });
    expect(editor.isChanged()).toBe(false);
  });

  it('is put in once by a double click', async () => {
    await open(null);
    await Promise.all([importing.startBlank(), importing.startBlank()]);
    expect(editor.getState()).toMatchObject({ from: 'blank', past: [] });
  });
});
