/**
 * The editor of a crease pattern that belongs to nobody else: a controller that
 * holds its own state, over an engine of its own that starts with it and ends
 * when it is closed.
 */
import { createStore } from 'zustand/vanilla';
import { trackCountedUse } from '../analytics';
import type { CpCheckAnswer } from '../cp-workspace/diagnostics/checkGate';
import { NO_CP_CHECK_SUPPRESSION } from '../cp-workspace/diagnostics/checkSuppression';
import { diagnosticEntryBounds } from '../cp-workspace/diagnostics/geometry';
import {
  visibleCpDiagnosticEntries,
  visibleCpDiagnosticEntry,
} from '../cp-workspace/diagnostics/visibleEntries';
import type { CpCameraHandle } from '../cp-workspace/renderer/cpCameraRegistry';
import type { CpSheetIndex } from '../engine/oristudioCpSheetIndex';
import type {
  OristudioCpCommandResult,
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
} from '../engine/oristudioCpTypes';
import type { WasmErrorEnvelope } from '../engine/types';
import { isCpEngineLost, openCpLongSession, type CpLongSession } from '../engines/cpLongSession';
import { cpPatternText } from '../lib/cpPatternText';
import {
  cpSelectionTransformLabel,
  selectedCpLineSegments,
  transformCpLineSegments,
} from '../lib/creasePatternClipboard';
import {
  cpSelectionSize,
  emptyOristudioCpSelection,
  type OristudioCpViewportOptions,
} from '../lib/creasePatternViewport';
import { normalizeOristudioCpCommandPayload } from '../lib/oristudioCpCommandPayloads';
import { cpCommandByOperation } from '../lib/oristudioCpCommands';
import { reportError } from '../monitoring';
import { createCpCheckRunner } from './cpCheckRunner';
import { selectedLineSelectionFromDocument } from './cpCommandRules';
import { createCpDocumentBinding, NO_CP_DOCUMENT, oristudioCpError } from './cpDocumentBinding';
import {
  changeCpGrid,
  clickedCpSelection,
  deselectCpLines,
  editCpLines,
  insertCpLines,
  replaceCpLines,
  runCpCommand,
  type CpEdit,
} from './cpDocumentEdits';
import type { CpEditorController, CpEditorState } from './cpEditorController';
import type { CpEditorDraft, CpEditorDrawing, WithCpKernel } from './cpEditorGateway';
import { cpPayloadNow } from './cpPayloadNow';
import {
  openCpPattern,
  putBackCpUndoEntry,
  redoneCpStacks,
  undoneCpStacks,
  withCpUndoEntry,
  type CpPattern,
  type CpUndoEntry,
  type CpUndoStacks,
  type LiveCpPattern,
} from './cpUndo';

/** What an editor takes from the app around it, which it does not know. */
export interface CpEditorPorts {
  /** The view options to open with. */
  viewOptions(): OristudioCpViewportOptions;
  /** Keep them for the next opening. */
  keepViewOptions(options: OristudioCpViewportOptions): void;
}

/** What an editor opens on: a pattern, a function that looks for one, or nothing. */
export type CpEditorStart =
  | OristudioCpDocumentSnapshot
  | ((withKernel: WithCpKernel) => Promise<OristudioCpDocumentSnapshot | null>)
  | null;

/** What a commit button is decided on: the pattern at `check.revision`, and what the check said of it. */
export interface CpExamination {
  readonly check: CpCheckAnswer;
  /** Null when its sheets could not be read. */
  readonly drawing: CpEditorDrawing | null;
}

/** Where a pattern came from: the one the editor opened on, a file, or a blank square. */
export type CpPatternOrigin = 'start' | 'file' | 'blank';

/** How a pattern was opened, and where it was last looked at. */
interface CpPatternOpened extends Pick<CpEditorState, 'loadId' | 'camera'> {
  /** Null with nothing open. */
  readonly from: CpPatternOrigin | null;
}

/** `opened` is there where the step put another pattern in this one's place. */
interface PrivateCpUndoEntry extends CpUndoEntry {
  readonly opened?: CpPatternOpened;
}

type PrivateCpUndoStacks = CpUndoStacks<PrivateCpUndoEntry>;

/** `past` and `future` say whether there is anything to undo and redo. */
export interface PrivateCpEditorState extends CpEditorState, CpPatternOpened, PrivateCpUndoStacks {
  /** `unavailable` never started. `lost` was running, and starts again when asked to (`reopen`). */
  readonly engine: 'starting' | 'running' | 'lost' | 'unavailable';
  /** The pattern it opens on is on its way. If it could not be had, `error` says why. */
  readonly opening: boolean;
  /** Moves with every change to the pattern, and never with a selection. */
  readonly revision: number;
  /** The last answers. For any other `revision` they are out of date. */
  readonly examined: CpExamination | null;
  /**
   * The last command that could not be run, for the window to say: another
   * object each time. An engine that stopped, and a pattern that could not be
   * opened or handed over, are none: whoever asked for that says it.
   */
  readonly refusal: WasmErrorEnvelope | null;
}

/** The pattern standing still, for as long as a commit works on it. */
export interface CpEditorHold {
  readonly draft: CpEditorDraft;
  release(): void;
}

export interface PrivateCpEditor extends CpEditorController {
  readonly getState: () => PrivateCpEditorState;
  readonly undo: () => Promise<boolean>;
  readonly redo: () => Promise<boolean>;
  /**
   * Put a pattern in this one's place, as one undo step, which undone brings back
   * this one's origin and view too. The first one into an empty editor makes none.
   */
  readonly putPattern: (
    document: OristudioCpDocumentSnapshot,
    label: string,
    from?: Exclude<CpPatternOrigin, 'start'>
  ) => Promise<boolean>;
  /** Whether the pattern differs from the first one it had. Asks the engine nothing. */
  readonly isChanged: () => boolean;
  /**
   * Refuse every change from now on, and answer with the pattern once those
   * already asked for are in. Null when there is none to hand over; `error`
   * says why if it could not be read.
   */
  readonly hold: () => Promise<CpEditorHold | null>;
  /** Start a lost engine again, with the pattern as it last stood. */
  readonly reopen: () => Promise<boolean>;
  /** The view that moves to a finding. Answers with what takes it away again. */
  readonly showIn: (view: Pick<CpCameraHandle, 'frameModelBounds'>) => () => void;
  /** Ends its engine, whatever is still running. Nothing changes after. */
  readonly close: () => Promise<void>;
}

/** What a change leaves, for the state to take. */
interface Landing extends CpPattern {
  readonly changed: CpEdit['changed'];
  readonly also: Partial<PrivateCpEditorState>;
}

const SOURCE = { format: 'cp', filename: 'pattern.cp', path: null } as const;

const REFUSED = {
  closed: 'The crease pattern editor is closed.',
  held: {
    code: 'cp_being_saved',
    message: 'The crease pattern can’t change while it is being saved.',
  },
  lost: 'The crease pattern engine has stopped.',
  opening: 'The crease pattern is still opening.',
  unselected: 'Select one or more crease-pattern lines first',
};
type Refusal = string | typeof REFUSED.held;

const texts = new WeakMap<OristudioCpDocumentSnapshot, string>();

function textOf(document: OristudioCpDocumentSnapshot): string {
  let text = texts.get(document);
  if (text === undefined) {
    ({ text } = cpPatternText(document));
    texts.set(document, text);
  }
  return text;
}

/** `now`, which has the creases `was` had, with the very array they were in. */
function withSameCreases(
  now: OristudioCpDocumentState,
  was: OristudioCpDocumentState
): OristudioCpDocumentState {
  const { line_segments } = was.document.crease_pattern;
  const crease_pattern = { ...now.document.crease_pattern, line_segments };
  return { ...now, document: { ...now.document, crease_pattern } };
}

export function createPrivateCpEditor(start: CpEditorStart, ports: CpEditorPorts): PrivateCpEditor {
  const store = createStore<PrivateCpEditorState>(() => ({
    document: null,
    selection: emptyOristudioCpSelection(),
    viewOptions: ports.viewOptions(),
    checkResult: null,
    suppressionRules: NO_CP_CHECK_SUPPRESSION,
    activeFinding: null,
    camera: null,
    loadId: 0,
    from: null,
    error: null,
    engine: 'starting',
    opening: start !== null,
    revision: 0,
    past: [],
    future: [],
    examined: null,
    refusal: null,
  }));
  const { getState } = store;
  const closing = new AbortController();
  const checks = createCpCheckRunner();
  /** What it opens on, until that is open or turns out not to be a pattern. */
  let pending = start;
  /** The text of the first pattern, as the kernel answered it. */
  let baseline: string | null = null;
  /** How many patterns were opened, undone ones too: no two may share a `loadId`. */
  let loads = 0;
  let held = false;
  /** How often the selection was cleared: a change asked for before that must not bring it back. */
  let clears = 0;
  let view: Pick<CpCameraHandle, 'frameModelBounds'> | null = null;
  let session: Promise<CpLongSession>;
  let ended: Promise<void> | null = null;

  const set = (patch: Partial<PrivateCpEditorState>): void => {
    if (closing.signal.aborted) return;
    const { document, loadId = getState().loadId } = patch;
    // To the tools another `loadSerial` is another pattern. The engine's own stays when one is put
    // in another's place, and moves when a lost engine starts again with the same one.
    store.setState(document ? { ...patch, document: { ...document, loadSerial: loadId } } : patch);
  };
  const fail = (error: unknown): false => {
    set({ error: oristudioCpError(error).message });
    return false;
  };
  /** As `fail`, of a command somebody gave. */
  const refuse = (error: unknown): false => {
    const { code, message } = oristudioCpError(error);
    const { engine } = getState();
    const lost = engine === 'lost' || (isCpEngineLost(error) && engine !== 'unavailable');
    set({ error: message, ...(lost ? {} : { refusal: { code, message } }) });
    return false;
  };

  const startEngine = (otherwise: 'unavailable' | 'lost'): void => {
    session = openCpLongSession(closing.signal);
    session.then(
      ({ lost }) => {
        set({ engine: 'running' });
        void lost.then(({ reason, message }) =>
          // Where nothing waits for the worker to load, one that never did is only known now.
          set({ engine: reason === 'unloaded' ? otherwise : 'lost', error: message })
        );
      },
      (error: unknown) => {
        set({ engine: otherwise });
        fail(error);
      }
    );
  };
  const client = async () => (await session).client;
  const withKernel: WithCpKernel = async (work) => work(await client());
  const binding = createCpDocumentBinding({
    client,
    isConnected: () => getState().engine === 'running',
  });
  const live: LiveCpPattern = () => {
    const { document, selection } = getState();
    return document && { document, selection };
  };

  /** Run `work` once everything asked for before it is done, however that ended. */
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const turn = last.then(work);
    last = turn.catch(() => undefined);
    return turn;
  };

  const answered = (
    revision: number,
    result: OristudioCpCommandResult | null,
    sheets: CpSheetIndex | null
  ): Partial<PrivateCpEditorState> => {
    const { document, from } = getState();
    const drawing = document && from && sheets && { document: document.document, sheets, from };
    return { checkResult: result, examined: { check: { revision, result }, drawing } };
  };

  /** Check the pattern and read its sheets, in one turn, so that both are of one pattern. */
  const examine = (): void => {
    const { revision } = getState();
    let sheets: CpSheetIndex | null = null;
    checks.schedule({
      subject: () => getState().revision,
      run: () =>
        inTurn(async () => {
          const reading = binding.sheetIndex().then(
            (index) => {
              sheets = index;
            },
            () => undefined
          );
          try {
            return await binding.runCheck('CheckCamv');
          } finally {
            await reading;
          }
        }),
      landed: (result) => set(answered(revision, result, sheets)),
      // A lost engine says nothing about the pattern: `reopen` asks again.
      failed: (error) => {
        if (!isCpEngineLost(error)) set(answered(revision, null, sheets));
      },
    });
  };

  const sheetsNow = async (): Promise<CpSheetIndex | null> => {
    const { examined, revision } = getState();
    const known = examined?.check.revision === revision ? examined.drawing?.sheets : null;
    return known ?? binding.sheetIndex();
  };

  const frameFinding = (): void => {
    const { activeFinding, checkResult, document } = getState();
    const found = visibleCpDiagnosticEntry(
      visibleCpDiagnosticEntries(checkResult, document?.lastCommandResult ?? null, true),
      activeFinding
    );
    const bounds = found && diagnosticEntryBounds(found);
    if (bounds) view?.frameModelBounds(bounds);
  };

  /** Why no pattern may be put in now, or null. */
  const refusal = (): Refusal | null => {
    if (closing.signal.aborted) return REFUSED.closed;
    if (held) return REFUSED.held;
    const { engine, opening } = getState();
    if (engine === 'lost') return REFUSED.lost;
    return opening ? REFUSED.opening : null;
  };
  /** Why the pattern may not change now, or null. */
  const editRefusal = (): Refusal | null =>
    refusal() ?? (getState().document ? null : NO_CP_DOCUMENT);

  /** Put a change in the state. `asked` is what `clears` was when it was asked for. */
  const land = ({ document, selection, changed, also }: Landing, asked: number): void => {
    const was = getState();
    const moves = changed === 'creases' || changed === 'grid';
    const sameCreases = changed === 'grid' || changed === 'nothing';
    // What was clicked since may be another crease among the new ones.
    const since = changed === 'creases' ? emptyOristudioCpSelection() : was.selection;
    set({
      document: sameCreases && was.document ? withSameCreases(document, was.document) : document,
      selection: clears === asked ? selection : since,
      error: null,
      ...(moves ? { revision: was.revision + 1, activeFinding: null } : {}),
      ...also,
    });
    if (moves) examine();
  };

  /** Make a change when its turn comes, unless it is refused. `make` answers null when it changes nothing. */
  const change = (
    refused: Refusal | null,
    make: () => Promise<Landing | null>,
    failed = refuse
  ): Promise<boolean> => {
    if (refused !== null) return Promise.resolve(failed(refused));
    const asked = clears;
    return inTurn(async () => {
      const landing = await make();
      if (landing) land(landing, asked);
      else set({ error: null });
      return !closing.signal.aborted;
    }).catch(failed);
  };

  /** {@link change} the pattern there is now. False if another has taken its place when its turn comes. */
  const edit = async (make: () => Promise<Landing | null>): Promise<boolean> => {
    const { loadId } = getState();
    let gone = false;
    const settled = await change(editRefusal(), async () => {
      gone = getState().loadId !== loadId;
      return gone ? null : make();
    });
    return settled && !gone;
  };

  const undoable = (edit: CpEdit & { undo: PrivateCpUndoEntry | null }): Landing => ({
    ...edit,
    also: edit.undo ? { past: withCpUndoEntry(getState().past, edit.undo), future: [] } : {},
  });

  const changeGrid: PrivateCpEditor['changeGrid'] = (patch, label = 'Update grid') =>
    edit(async () => {
      const changed = await changeCpGrid(binding, live, patch, label);
      return changed && undoable(changed);
    });

  /** Select as a click does, which the engine never hears of. */
  const select = (
    next: (selection: CpEditorState['selection']) => CpEditorState['selection']
  ): void => {
    if (editRefusal() === null) set({ selection: next(getState().selection) });
  };
  const click =
    (kind: 'lines' | 'points' | 'circles') =>
    (id: number, additive = false): void =>
      select((selection) => clickedCpSelection(selection, kind, id, additive));

  const openedNow = (): CpPatternOpened => {
    const { loadId, camera, from } = getState();
    return { loadId, camera, from };
  };
  /** What goes with a pattern that is not the last one changed: what was found in that is not in this. */
  const another = (opened: CpPatternOpened): Partial<PrivateCpEditorState> => ({
    opening: false,
    ...opened,
    checkResult: null,
    examined: null,
  });
  const anew = (from: CpPatternOrigin): Partial<PrivateCpEditorState> =>
    another({ loadId: (loads += 1), camera: null, from });

  /** Undo or redo. False with nothing to go to once its turn comes. */
  const step = async (
    entryOf: (stacks: PrivateCpUndoStacks) => PrivateCpUndoEntry | undefined,
    moved: typeof undoneCpStacks<PrivateCpUndoEntry>
  ): Promise<boolean> => {
    let went = false;
    const settled = await change(editRefusal(), async () => {
      const entry = entryOf(getState());
      if (!entry) return null;
      const { opposite, ...pattern } = await putBackCpUndoEntry(binding, live, entry);
      went = true;
      if (!entry.opened) return { ...pattern, also: moved(getState(), opposite) };
      const back = { ...opposite, opened: openedNow() };
      return { ...pattern, also: { ...moved(getState(), back), ...another(entry.opened) } };
    });
    return settled && went;
  };

  /** Load the first pattern, which is what the others are compared with. */
  const openFirst = async (
    first: OristudioCpDocumentSnapshot,
    from: CpPatternOrigin
  ): Promise<Landing> => {
    const document = await binding.load((api) => api.loadDocument(first), SOURCE);
    baseline = textOf(document.document);
    return {
      document,
      selection: selectedLineSelectionFromDocument(document.document),
      changed: 'creases',
      also: anew(from),
    };
  };

  const openStart = async (): Promise<boolean> => {
    if (!pending) return true;
    set({ opening: true });
    try {
      const first = typeof pending === 'function' ? await pending(withKernel) : pending;
      if (first) land(await openFirst(first, 'start'), clears);
      else set({ opening: false });
      pending = null;
      return true;
    } catch (error) {
      // Not the pattern's fault when the engine went: `reopen` tries it again.
      const { engine } = getState();
      const lost = isCpEngineLost(error) || engine === 'lost' || engine === 'unavailable';
      if (engine === 'running' && !lost) pending = null;
      if (!lost && !closing.signal.aborted) reportError(error, { surface: 'cp-editor:start' });
      set({ opening: false });
      return fail(error);
    }
  };

  const reopen = (): Promise<boolean> => {
    if (closing.signal.aborted || getState().engine !== 'lost') return Promise.resolve(false);
    const opening = getState().document === null && pending !== null;
    set({ engine: 'starting', opening, error: null });
    startEngine('lost');
    return inTurn(async () => {
      const { document } = getState();
      if (!document) {
        await session;
        return openStart();
      }
      const { source, lastCommandResult } = document;
      const loaded = await binding.load(
        (api) => api.loadDocument(document.document),
        source,
        lastCommandResult
      );
      set({ document: withSameCreases(loaded, document), error: null });
      const { examined, revision, selection } = getState();
      if (cpSelectionSize(selection) === 0) {
        // The engine may have died before a cleared selection was cleared in it.
        const cleared = await deselectCpLines(binding, live);
        if (cleared) set({ document: { ...cleared, lastCommandResult } });
      }
      if (examined?.check.revision !== revision || !examined.drawing) examine();
      return true;
    }).catch((error: unknown) => {
      // An engine without the pattern is of no use to anyone.
      void session.then((opened) => opened.close()).catch(() => undefined);
      set({ engine: 'lost', opening: false });
      return fail(error);
    });
  };

  const isChanged = (): boolean => {
    const { document } = getState();
    return document !== null && textOf(document.document) !== baseline;
  };

  const hold = async (): Promise<CpEditorHold | null> => {
    if (editRefusal() !== null) return null;
    held = true;
    let mine = true;
    const release = () => {
      if (mine) held = false;
      mine = false;
    };
    try {
      const [sheets, engine] = await inTurn(
        async () => [await sheetsNow(), await session] as const
      );
      const { document, from } = getState();
      // An engine that went meanwhile took a change asked for before this with it.
      if (sheets && document && from && engine.isOpen() && !closing.signal.aborted) {
        const draft: CpEditorDraft = {
          document: document.document,
          sheets,
          from,
          changed: isChanged(),
          withKernel: async (work) => work(engine.client),
        };
        return { draft, release };
      }
    } catch (error) {
      fail(error);
    }
    release();
    return null;
  };

  startEngine('unavailable');
  void inTurn(openStart);

  return {
    getState,
    subscribe: (listener) => store.subscribe(() => listener()),
    runCommand: (operationId, payload) => {
      const validation = normalizeOristudioCpCommandPayload(payload);
      if (!validation.ok) return Promise.resolve(refuse(validation.error));
      const asked = getState().document;
      let found = false;
      return edit(async () => {
        const { document } = openCpPattern(live).document;
        const given = cpPayloadNow(validation.payload, asked?.document ?? document, document);
        if (!given) return null;
        // As Edit counts its own, which name no surface.
        trackCountedUse('cp tool used', {
          operation: operationId,
          group: cpCommandByOperation(operationId)?.group ?? 'other',
          surface: 'pattern-editor',
        });
        const ran = await runCpCommand(binding, live, operationId, given);
        if (ran.changed !== 'nothing') return undoable(ran);
        const { checked, finding: activeFinding } = ran;
        found = activeFinding !== null;
        if (!checked) return { ...ran, also: { activeFinding } };
        // It is the answer the background check is waiting to ask for.
        checks.cancel();
        const sheets = await sheetsNow().catch(() => null);
        return {
          ...ran,
          also: { activeFinding, ...answered(getState().revision, checked, sheets) },
        };
      }).then((ran) => {
        if (found) frameFinding();
        return ran;
      });
    },
    setGridSize: (gridSize) => changeGrid({ grid_size: gridSize }, 'Set grid size'),
    changeGrid,
    previewCommand: async (operationId, payload) => {
      // Asked at every move of the pointer: a refusal is no news, and no failed change either.
      const validation = normalizeOristudioCpCommandPayload(payload);
      if (!validation.ok || editRefusal() !== null) return null;
      return binding.preview(operationId, validation.payload).catch(() => null);
    },
    toggleLine: click('lines'),
    togglePoint: click('points'),
    toggleCircle: click('circles'),
    unselectLine: (id) =>
      select(({ lines, ...others }) => ({ ...others, lines: lines.filter((line) => line !== id) })),
    setSelection: (selection) => select(() => selection),
    transformSelection: (transform) =>
      edit(async () => {
        const { document, selection } = openCpPattern(live);
        const selected = selectedCpLineSegments(document.document, selection);
        if (selected.length === 0) throw new Error(REFUSED.unselected);
        const moved = await replaceCpLines(
          binding,
          live,
          selection.lines,
          transformCpLineSegments(selected, transform),
          cpSelectionTransformLabel(transform)
        );
        return moved && undoable(moved);
      }),
    insertLines: (segments, label = 'Insert creases') =>
      edit(async () => {
        const inserted = await insertCpLines(binding, live, segments, label);
        return inserted && undoable(inserted);
      }),
    clearSelection: () => {
      if (editRefusal() !== null) return;
      clears += 1;
      if (cpSelectionSize(getState().selection) > 0) {
        set({ selection: emptyOristudioCpSelection() });
      }
      void inTurn(async () => {
        const document = await deselectCpLines(binding, live);
        if (document) set({ document });
      }).catch(() => undefined);
    },
    setViewOption: (key, value) => {
      // A finding out of sight would still block the commit.
      if (key === 'camvIssuesVisible' || key === 'suppressedCheckClasses') return;
      const viewOptions = { ...getState().viewOptions, [key]: value };
      set({ viewOptions });
      ports.keepViewOptions(viewOptions);
    },
    setActiveFinding: (activeFinding) => {
      set({ activeFinding });
      frameFinding();
    },
    setCamera: (camera) => set({ camera }),
    undo: () => step(({ past }) => past.at(-1), undoneCpStacks),
    redo: () => step(({ future }) => future[0], redoneCpStacks),
    putPattern: (document, label, from = 'file') =>
      change(
        refusal(),
        async () => {
          if (!getState().document) return openFirst(document, from);
          const { undo, ...pattern } = await editCpLines(live, label, () =>
            binding.restoreDocument(document, SOURCE)
          );
          const landing = undoable({ ...pattern, undo: undo && { ...undo, opened: openedNow() } });
          return { ...landing, also: { ...landing.also, ...anew(from) } };
        },
        from === 'file' ? fail : refuse
      ),
    isChanged,
    hold,
    reopen,
    showIn: (next) => {
      view = next;
      return () => {
        if (view === next) view = null;
      };
    },
    close: () => {
      ended ??= (async () => {
        checks.cancel();
        closing.abort();
        await session.then((opened) => opened.close()).catch(() => undefined);
      })();
      return ended;
    },
  };
}
