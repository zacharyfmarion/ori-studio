/** Taking a pattern from outside the window: a file's, or a blank square. */
import { createStore } from 'zustand/vanilla';
import type { OristudioCpDocumentSnapshot } from '../engine/oristudioCpTypes';
import { CpTaskTimeoutError } from '../engines/cpTaskSession';
import { readCpFile } from '../engines/readCpFile';
import i18n from '../i18n';
import { cpPatternText, readCpPattern } from '../lib/cpPatternText';
import { CREASE_PATTERN_FILE_MAX_BYTES, creasePatternFileFormat } from '../lib/fileFormats';
import { createStarterOristudioCpDocument } from '../lib/oristudioCpStarterDocument';
import { reportError } from '../monitoring';
import { FileTooLargeError, type PickedFile } from '../platform/fileService';
import type { CpEditorCommitting } from './cpEditorCommit';
import type { PrivateCpEditor } from './privateCpEditor';

/** What came of the last file. True of the pattern at `revision` only. */
export interface CpImportNote {
  readonly revision: number;
  /** `danger` where the file was refused. */
  readonly tone: 'danger' | 'info';
  readonly title: string;
  readonly detail?: string;
}

export interface CpEditorImporting {
  /** Null with nothing to say. */
  readonly getNote: () => CpImportNote | null;
  readonly subscribe: (listener: () => void) => () => void;
  /** A file is being read, or its pattern put in. */
  readonly isBusy: () => boolean;
  /**
   * Open the first crease pattern among `files`, and give up one still being
   * read. Nothing while a commit works on the pattern, or once stopped.
   */
  readonly openFiles: (files: readonly PickedFile[]) => Promise<void>;
  readonly startBlank: () => Promise<void>;
  /** Give up on a file being read, and take no more: the window has closed. */
  readonly stop: () => void;
}

/** How long a file may be on its way before the window says so. */
const SLOW_MS = 400;

type Words = Pick<CpImportNote, 'title' | 'detail'>;

/** The file is not to be had, and why. */
class Refused extends Error {
  constructor(readonly words: Words) {
    super(words.title);
  }
}

const unopened = (name: string): Words => ({
  title: i18n.t('dialogs:cpEditor.file.unopened', '{{name}} couldn’t be opened.', { name }),
});

async function readBytes(file: PickedFile): Promise<Uint8Array> {
  const { name } = file;
  try {
    return await file.read(CREASE_PATTERN_FILE_MAX_BYTES);
  } catch (error) {
    throw new Refused({
      title:
        error instanceof FileTooLargeError
          ? i18n.t(
              'dialogs:foldImport.refusal.fileTooLarge.text',
              '{{name}} is over 64 MiB, too large to import.',
              { name }
            )
          : i18n.t(
              'dialogs:foldImport.refusal.unreadableFile.text',
              '{{name}} could not be read.',
              { name }
            ),
    });
  }
}

/** The pattern in a file, as a step stores one. */
async function readPattern(
  file: PickedFile,
  signal: AbortSignal
): Promise<{ document: OristudioCpDocumentSnapshot; leftOutLabels: boolean }> {
  const { name } = file;
  const format = creasePatternFileFormat(name);
  if (!format) {
    throw new Refused({
      title: i18n.t('dialogs:cpEditor.file.other', '{{name}} isn’t a crease pattern.', { name }),
      detail: i18n.t(
        'dialogs:cpEditor.file.otherDetail',
        'Choose a .cp, .fold, .ori or .orh file.'
      ),
    });
  }
  const bytes = await readBytes(file);
  const damaged = () =>
    new Refused({
      ...unopened(name),
      detail: i18n.t(
        'dialogs:cpEditor.file.damaged',
        'It may be damaged, or hold no crease pattern.'
      ),
    });
  const read = await readCpFile(bytes, name, format, signal).catch((error: unknown) => {
    if (!(error instanceof CpTaskTimeoutError)) throw damaged();
    const detail = i18n.t('dialogs:cpEditor.file.slow', 'It took too long.');
    throw new Refused({ ...unopened(name), detail });
  });
  const { text, leftOutLabels } = cpPatternText(read);
  const document = readCpPattern(text);
  if (!document?.crease_pattern.line_segments.length) throw damaged();
  return { document, leftOutLabels };
}

export function createCpEditorImport(
  editor: PrivateCpEditor,
  committing: Pick<CpEditorCommitting, 'getState' | 'subscribe'>
): CpEditorImporting {
  const store = createStore<{ busy: boolean; note: CpImportNote | null }>(() => ({
    busy: false,
    note: null,
  }));
  let running: AbortController | null = null;
  let startingBlank = false;
  let ended = false;

  const say = (tone: CpImportNote['tone'], words: Words): void =>
    store.setState({ note: { revision: editor.getState().revision, tone, ...words } });
  // A press on the commit button has the last word.
  committing.subscribe(() => {
    if (store.getState().note) store.setState({ note: null });
  });

  const giveUp = (): void => {
    running?.abort();
    running = null;
    store.setState({ busy: false });
  };

  const openFile = async (file: PickedFile, among: boolean, signal: AbortSignal): Promise<void> => {
    const { name } = file;
    const { document, leftOutLabels } = await readPattern(file, signal);
    if (signal.aborted) return;
    if (!(await editor.putPattern(document, 'Import crease pattern'))) {
      throw new Refused(unopened(name));
    }
    const known = [
      among &&
        i18n.t(
          'dialogs:cpEditor.file.first',
          'Opened {{name}}, the first crease pattern among the files.',
          { name }
        ),
      leftOutLabels &&
        i18n.t('dialogs:cpEditor.file.labels', 'The text labels in {{name}} were left out.', {
          name,
        }),
    ].filter((line) => line !== false);
    if (known.length > 0) say('info', { title: known.join(' ') });
  };

  return {
    getNote: () => store.getState().note,
    subscribe: (listener) => store.subscribe(() => listener()),
    isBusy: () => store.getState().busy,
    openFiles: async (files) => {
      const file = files.find(({ name }) => creasePatternFileFormat(name) !== null) ?? files[0];
      // The system's file dialog can answer after the window has moved on.
      if (!file || ended || committing.getState().busy) return;
      giveUp();
      const mine = (running = new AbortController());
      store.setState({ busy: true, note: null });
      const slow = setTimeout(() => {
        const { name } = file;
        say('info', {
          title: i18n.t('dialogs:cpEditor.file.opening', 'Opening {{name}}…', { name }),
        });
      }, SLOW_MS);
      try {
        await openFile(file, files.length > 1, mine.signal);
      } catch (error) {
        if (mine.signal.aborted) return;
        if (!(error instanceof Refused)) reportError(error, { surface: 'cp-editor:import' });
        say('danger', error instanceof Refused ? error.words : unopened(file.name));
      } finally {
        clearTimeout(slow);
        if (running === mine) giveUp();
      }
    },
    startBlank: async () => {
      // The second press of a double click would be a change to undo.
      if (startingBlank) return;
      startingBlank = true;
      giveUp();
      store.setState({ note: null });
      try {
        await editor.putPattern(createStarterOristudioCpDocument(), 'Blank square', 'blank');
      } finally {
        startingBlank = false;
      }
    },
    stop: () => {
      ended = true;
      giveUp();
    },
  };
}
