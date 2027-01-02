import type { CpClient } from '../engines/cpTaskSession';
import {
  decodeCpGeometryToSnapshot,
  type CpGeometryTransport,
} from '../engine/oristudioCpGeometry';
import { CpSheetIndex } from '../engine/oristudioCpSheetIndex';
import type {
  OristudioCpCommandPayload,
  OristudioCpCommandPreview,
  OristudioCpCommandResult,
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
  OristudioCpLineSegment,
  OristudioCpOperationDescriptor,
  OristudioCpSelectedLines,
  OristudioCpSelectionCommandResult,
} from '../engine/oristudioCpTypes';
import type { WasmErrorEnvelope } from '../engine/types';
import type { OristudioCpOperationId } from '../lib/oristudioCpCommands';
import { orieditaDocumentTitle } from '../lib/orieditaDocumentTitle';
import { mirrorSelectedLines } from './cpCommandRules';

export const NO_CP_DOCUMENT = 'No editable crease-pattern document is loaded';

type CpDocumentSource = OristudioCpDocumentState['source'];

/** The engine a binding's document lives in. */
export interface CpEngineAccess {
  /** Asked before every call, because an engine may be replaced after a crash. */
  client(): Promise<CpClient>;
  /** Whether there is an engine to free a document in. */
  isConnected(): boolean;
  /**
   * The state the editor shows, which is opened again in an engine that replaces
   * a crashed one. An editor without it opens its own.
   */
  shown?(): OristudioCpDocumentState | null;
}

export type CpDocumentBinding = ReturnType<typeof createCpDocumentBinding>;

/** The part of a binding that edits, undo and redo call. */
export type CpDocumentEditing = Pick<
  CpDocumentBinding,
  | 'deselectAll'
  | 'execute'
  | 'executeSelection'
  | 'insertLineSegments'
  | 'replaceLineSegments'
  | 'restoreDocument'
  | 'restoreGeometry'
  | 'setSelectedLines'
  | 'stateAfterSelection'
>;

export function oristudioCpError(error: unknown): WasmErrorEnvelope {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    'message' in error &&
    typeof (error as { code: unknown }).code === 'string'
  ) {
    return error as WasmErrorEnvelope;
  }
  return {
    code: 'oristudio_cp',
    message: error instanceof Error ? error.message : String(error),
  };
}

/**
 * Fetch the document for a handle via the compact geometry transport: fetch **only**
 * the compact geometry (transferable typed arrays) and build the structured snapshot
 * from it on the main thread via `decodeCpGeometryToSnapshot`, skipping the worker's
 * `document_snapshot` (its serde object-graph build + structured clone, ~140ms on a
 * dense document vs ~4ms here). The parity gate proves the decoded snapshot is
 * identical to `document_snapshot`, so every consumer, undo, and save/export are
 * unaffected. Save/export operate on the kernel handle directly, so they never need
 * `document_snapshot` either.
 */
export async function fetchDocumentAndGeometry(
  api: CpClient,
  targetHandle: number
): Promise<{ document: OristudioCpDocumentSnapshot; geometry: CpGeometryTransport }> {
  const geometry = await api.documentGeometry(targetHandle);
  return { document: decodeCpGeometryToSnapshot(geometry), geometry };
}

function stillOpen(state: OristudioCpDocumentState | null): OristudioCpDocumentState {
  if (!state) throw new Error('Editable crease-pattern document was released');
  return state;
}

/**
 * The document state to install once the kernel's selected lines went from
 * `replaced` to `current`, in a change made while `started` was the editor's.
 *
 * Normally the same snapshot and geometry, mirrored ({@link
 * mirrorSelectedLines}), in a new state object carrying `lastCommandResult`.
 * The document is fetched again instead when the editor replaced its snapshot
 * while the change was in flight, or when any other change to the document has
 * been asked for since the snapshot was read, even one that has not landed: the
 * ids may no longer name the same lines in it, and an edit or undo in flight
 * may be holding it for an undo entry.
 */
export async function cpStateAfterSelection(
  { isCurrent, refresh }: Pick<CpDocumentBinding, 'isCurrent' | 'refresh'>,
  started: OristudioCpDocumentState,
  live: OristudioCpDocumentState | null,
  replaced: OristudioCpSelectedLines,
  current: OristudioCpSelectedLines,
  lastCommandResult: OristudioCpCommandResult | null
): Promise<OristudioCpDocumentState> {
  if (live && live.document === started.document && isCurrent(live)) {
    mirrorSelectedLines(live, replaced, current);
    return { ...live, lastCommandResult };
  }
  return stillOpen(await refresh(lastCommandResult));
}

/**
 * One editor's hold on one document in the crease-pattern kernel: its handle,
 * where it came from, and what has been asked of it. Every editor has a binding
 * of its own, because handles and counters mean nothing in another's.
 */
export function createCpDocumentBinding(engine: CpEngineAccess) {
  let handle: number | null = null;
  /** The engine `handle` is in. In the one that replaces it, the same number is another document. */
  let handleEngine: CpClient | null = null;
  /** The shown document on its way into an engine that replaced the one it was in. */
  let reopening: { engine: CpClient; opened: Promise<void> } | null = null;
  let descriptors: {
    engine: CpClient;
    answer: Promise<OristudioCpOperationDescriptor[]>;
  } | null = null;
  let currentSource: CpDocumentSource | null = null;
  // Monotonic identifier for a genuine document load (open/new/import/native/
  // generate-from-tree). It advances only when a fresh kernel handle is
  // allocated, never for edits, undo/redo, or in-place restores. The CP panel
  // keys its auto-fit on this so restoring history does not read as "a new
  // document was opened" and reset the viewport.
  let documentLoadSerial = 0;
  /** The load serial of the document `handle` names, which a load that fails leaves as it was. */
  let openSerial = 0;
  /** What {@link load} opened, until the store shows it: a crash meanwhile takes that one too. */
  let loaded: OristudioCpDocumentState | null = null;
  // How many changes to the open document have been asked for: every edit,
  // in-place restore, insert, replace and merge, but not a change in which lines
  // are selected. Each state is stamped with it as it is read (`changeSerial`),
  // which is how a selection knows whether it may write into the store's
  // snapshot. A load is not counted: it installs a snapshot of its own, and a
  // selection already refuses to write into one it did not start on.
  let documentChangeSerial = 0;

  function openHandle(): number {
    if (handle === null) throw new Error(NO_CP_DOCUMENT);
    return handle;
  }

  /** The open document as it was last read, for an engine that replaces a crashed one. */
  function lastRead(): OristudioCpDocumentState | null {
    const shown = engine.shown?.();
    if (shown?.loadSerial === openSerial) loaded = null;
    return loaded ?? (shown?.loadSerial === openSerial ? shown : null);
  }

  /**
   * Open the document in `api` when that is not the engine it was in: one that
   * crashed took the document with it. The load serial stays, as this is the
   * document already open.
   */
  function reopenIn(api: CpClient): Promise<void> | null {
    const last = lastRead();
    if (handle === null || handleEngine === api) return null;
    if (reopening?.engine === api) return reopening.opened;
    if (!last) return null;
    const [lost, lostEngine] = [handle, handleEngine];
    const opened = api.loadDocument(last.document).then(async (reopened) => {
      // Closed, or another document opened, meanwhile.
      if (handle !== lost || handleEngine !== lostEngine) {
        await api.freeDocument(reopened).catch(() => undefined);
        return;
      }
      handle = reopened;
      handleEngine = api;
    });
    const attempt = { engine: api, opened };
    reopening = attempt;
    const settle = () => {
      if (reopening === attempt) reopening = null;
    };
    opened.then(settle, settle);
    return opened;
  }

  /** The engine, with the open document in it. */
  async function engineWithDocument(): Promise<CpClient> {
    const api = await engine.client();
    await reopenIn(api);
    return api;
  }

  /**
   * Count a change that a caller makes through the client itself, at the same
   * two moments as {@link change} does.
   */
  function countChange(): void {
    documentChangeSerial += 1;
  }

  /**
   * Make a change to the open document. Each change is counted twice:
   *
   * - when it is asked for, before anything is awaited. From then on the caller
   *   may hold the store's snapshot for its undo entry (an edit holds the one it
   *   replaces, an undo the one it pushes for redo), and a selection must not
   *   write into it.
   * - again right before its call is posted, with nothing awaited in between, so
   *   that a state read while it waited for the client, which is of the document
   *   before the change, is not taken for current.
   */
  async function change<T>(post: (api: CpClient) => Promise<T>): Promise<T> {
    countChange();
    const api = await engineWithDocument();
    countChange();
    return post(api);
  }

  /** Ask the kernel something about the open document that does not change it. */
  async function ask<T>(question: (api: CpClient, handle: number) => Promise<T>): Promise<T> {
    openHandle();
    const api = await engineWithDocument();
    return question(api, openHandle());
  }

  /**
   * Whether the kernel's document is still the one `state` was read from, apart
   * from which lines are selected: no edit, restore, insert, replace or merge has
   * been asked for since. Only then may a selection write the kernel's selected
   * lines into the state's snapshot in place (`mirrorSelectedLines`), because
   * only then do its line ids name the same lines, and only then is no edit or
   * undo in flight holding that snapshot for an undo entry.
   */
  function isCurrent(state: OristudioCpDocumentState): boolean {
    return state.changeSerial === documentChangeSerial;
  }

  async function operationDescriptors(): Promise<OristudioCpOperationDescriptor[]> {
    const api = await engine.client();
    if (descriptors?.engine !== api) {
      descriptors = { engine: api, answer: api.operationDescriptors() };
    }
    return descriptors.answer;
  }

  /**
   * The single constructor for a CP document state, for both loads and refreshes.
   *
   * `source` may be null, which asks for the fallback derived from the document
   * itself — only {@link refresh} needs that, and only when nothing
   * has recorded where the document came from.
   */
  async function buildDocumentState(
    api: CpClient,
    documentHandle: number,
    source: CpDocumentSource | null,
    lastCommandResult: OristudioCpCommandResult | null,
    loadSerial = openSerial
  ): Promise<OristudioCpDocumentState> {
    // Read in the tick the geometry is asked for, so a change posted after it
    // makes this state stale and one posted before it does not.
    const changeSerial = documentChangeSerial;
    const [{ document, geometry }, summary, operations] = await Promise.all([
      fetchDocumentAndGeometry(api, documentHandle),
      api.summary(documentHandle),
      operationDescriptors(),
    ]);
    // The one place a kernel summary becomes app state, so the one place to drop
    // Oriedita's "no title" placeholder. Every read site downstream already ends in
    // `|| <filename>`; they just could not tell that `"_"` means empty, and so put
    // it in the title bar and in export filenames verbatim. `document` below keeps
    // the raw value, which is what saving round-trips.
    const title = orieditaDocumentTitle(summary.title);
    return {
      handle: documentHandle,
      loadSerial,
      changeSerial,
      document,
      geometry,
      summary: { ...summary, title },
      source: source
        ? {
            format: source.format,
            filename: source.filename,
            path: source.path ?? null,
          }
        : ({
            format: 'cp',
            filename: title ? `${title}.cp` : 'Untitled.cp',
            path: null,
          } satisfies CpDocumentSource),
      operationDescriptors: operations,
      lastCommandResult,
    };
  }

  async function replaceHandle(api: CpClient, nextHandle: number) {
    if (handle !== null && handleEngine === api) {
      await api.freeDocument(handle).catch(() => undefined);
    }
    handle = nextHandle;
    handleEngine = api;
  }

  /** Open the document `post` loads, in place of the one held now. */
  async function load(
    post: (api: CpClient) => Promise<number>,
    source: CpDocumentSource,
    lastCommandResult: OristudioCpCommandResult | null = null
  ): Promise<OristudioCpDocumentState> {
    const api = await engine.client();
    const nextHandle = await post(api);

    documentLoadSerial += 1;
    const loadSerial = documentLoadSerial;
    try {
      const nextState = await buildDocumentState(
        api,
        nextHandle,
        source,
        lastCommandResult,
        loadSerial
      );
      await replaceHandle(api, nextHandle);
      openSerial = loadSerial;
      currentSource = nextState.source;
      loaded = engine.shown ? nextState : null;
      return nextState;
    } catch (error) {
      await api.freeDocument(nextHandle).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Go back to the document the store shows, when the one opened in its place
   * turned out to be no use, or close it when the store shows none.
   */
  async function returnToShown(): Promise<void> {
    const shown = engine.shown?.();
    if (!shown) return release();
    if (handle !== null && shown.loadSerial === openSerial) return;
    const api = await engine.client();
    await replaceHandle(api, await api.loadDocument(shown.document));
    openSerial = shown.loadSerial;
    currentSource = shown.source;
    loaded = null;
  }

  async function release(): Promise<void> {
    loaded = null;
    // Not connected means there is nothing to free — no engine was ever spawned,
    // or it died and took its handles with it.
    if (!engine.isConnected() || handle === null) {
      handle = null;
      return;
    }
    const staleHandle = handle;
    const staleEngine = handleEngine;
    handle = null;
    currentSource = null;
    const api = await engine.client();
    if (api !== staleEngine) return;
    await api.freeDocument(staleHandle).catch(() => undefined);
  }

  /** The open document as the kernel has it now, or null when there is none. */
  async function refresh(
    lastCommandResult: OristudioCpCommandResult | null = null
  ): Promise<OristudioCpDocumentState | null> {
    if (handle === null) return null;
    const api = await engineWithDocument();
    // Closed while the client was awaited.
    if (handle === null) return null;
    // Shares `buildDocumentState` rather than assembling the same shape again. The
    // second copy is how the loaded document ended up normalized and every
    // refreshed one did not — a refresh runs after the always-on CAMV pass, so it
    // was the copy that actually reached the store.
    return buildDocumentState(api, handle, currentSource ?? null, lastCommandResult);
  }

  /**
   * The open document after a change made in `api`, read from that engine and no
   * other: one that has replaced it has the document from before the change.
   */
  async function refreshAfterChange(
    api: CpClient,
    lastCommandResult: OristudioCpCommandResult | null
  ): Promise<OristudioCpDocumentState> {
    if (handle === null) return stillOpen(null);
    return buildDocumentState(api, handle, currentSource, lastCommandResult);
  }

  function restoreInPlace(
    post: (api: CpClient, handle: number) => Promise<void>,
    source: CpDocumentSource | undefined,
    lastCommandResult: OristudioCpCommandResult | null
  ): Promise<OristudioCpDocumentState> {
    return change(async (api) => {
      await post(api, openHandle());
      const nextSource = source ??
        currentSource ?? { format: 'cp', filename: 'Untitled.cp', path: null };
      const nextState = await buildDocumentState(api, openHandle(), nextSource, lastCommandResult);
      currentSource = nextState.source;
      return nextState;
    });
  }

  /**
   * Restore a document snapshot into the current handle in place, mirroring
   * Oriedita's in-place `foldLineSet.setSave`. Used by undo/redo and
   * whole-document edits so the handle (and thus the editor viewport) is
   * preserved. The load serial is intentionally not advanced, so the CP panel
   * does not treat the restore as a new document load. Falls back to a fresh
   * handle only if no document is currently loaded.
   */
  async function restoreDocument(
    document: OristudioCpDocumentSnapshot,
    source?: CpDocumentSource,
    lastCommandResult: OristudioCpCommandResult | null = null
  ): Promise<OristudioCpDocumentState> {
    if (handle === null) {
      return load(
        (api) => api.loadDocument(document),
        source ??
          currentSource ?? {
            format: 'cp',
            filename: document.title ? `${document.title}.cp` : 'Untitled.cp',
            path: null,
          },
        lastCommandResult
      );
    }
    return restoreInPlace(
      (api, target) => api.restoreDocument(target, document),
      source,
      lastCommandResult
    );
  }

  /**
   * {@link restoreDocument} from the compact geometry a state
   * carries, which is how undo and redo put a crease pattern back
   * (`CpUndoDocument`). The kernel decodes it itself
   * (`restore_from_compact`), so nothing the size of the document is built on
   * this thread to send it, and only typed arrays cross to the worker.
   *
   * They cross as a copy. `geometry` belongs to an undo entry that may be
   * restored again — undo, redo, undo — and a transferred buffer is left empty
   * on this side, so it must never be passed with `transfer`.
   */
  async function restoreGeometry(
    geometry: CpGeometryTransport,
    source?: CpDocumentSource,
    lastCommandResult: OristudioCpCommandResult | null = null
  ): Promise<OristudioCpDocumentState> {
    if (handle === null) {
      return restoreDocument(decodeCpGeometryToSnapshot(geometry), source, lastCommandResult);
    }
    return restoreInPlace(
      (api, target) => api.restoreFromCompact(target, geometry),
      source,
      lastCommandResult
    );
  }

  async function execute(
    operationId: OristudioCpOperationId,
    payload: OristudioCpCommandPayload = {}
  ): Promise<OristudioCpDocumentState> {
    openHandle();
    return change(async (api) =>
      refreshAfterChange(api, await api.executeCommand(openHandle(), operationId, payload))
    );
  }

  /**
   * Run a non-mutating check command (e.g. `CheckCamv`) for its result only. The
   * kernel already holds the document and the check does not mutate it, so this
   * deliberately skips the full-document snapshot that {@link execute}
   * performs — the caller keeps the current document state and only needs the
   * command's diagnostics. Used by the deferred always-on CAMV recompute.
   */
  async function runCheck(
    operationId: OristudioCpOperationId,
    payload: OristudioCpCommandPayload = {}
  ): Promise<OristudioCpCommandResult> {
    return ask((api, target) => api.executeCommand(target, operationId, payload));
  }

  async function preview(
    operationId: OristudioCpOperationId,
    payload: OristudioCpCommandPayload = {}
  ): Promise<OristudioCpCommandPreview> {
    return ask((api, target) => api.previewCommand(target, operationId, payload));
  }

  /**
   * Run a command that changes which lines are selected and nothing else (the
   * kernel refuses any other), for the selected lines before and after it.
   *
   * Deliberately not a refresh: the geometry is unchanged, so fetching and
   * decoding it again would only hand the store a new copy of the same creases —
   * on a canvas of half a million, 150 ms of decoding and a rebuild of everything
   * keyed on the old copy.
   */
  async function executeSelection(
    operationId: OristudioCpOperationId,
    payload: OristudioCpCommandPayload = {}
  ): Promise<OristudioCpSelectionCommandResult> {
    return ask((api, target) => api.executeSelectionCommand(target, operationId, payload));
  }

  /**
   * Make `lines` the kernel's selected lines exactly — undoing or redoing a
   * selection — and answer with the selected lines they replaced.
   */
  async function setSelectedLines(
    lines: OristudioCpSelectedLines
  ): Promise<OristudioCpSelectedLines> {
    return ask((api, target) => api.setSelectedLines(target, lines));
  }

  /**
   * Clear the kernel document's selection flags (a UI deselect, not an undoable
   * edit), answering with the selected lines it cleared, or null when no
   * document is loaded. The frontend selection mirror is cleared separately; this
   * keeps the kernel in sync so a later select/deselect doesn't re-derive a stale
   * selection.
   */
  async function deselectAll(): Promise<OristudioCpSelectedLines | null> {
    if (handle === null) return null;
    return setSelectedLines({ ids: new Uint32Array(0), values: new Int32Array(0) });
  }

  /** {@link cpStateAfterSelection}, of the open document. */
  function stateAfterSelection(
    started: OristudioCpDocumentState,
    live: OristudioCpDocumentState | null,
    replaced: OristudioCpSelectedLines,
    current: OristudioCpSelectedLines,
    lastCommandResult: OristudioCpCommandResult | null
  ): Promise<OristudioCpDocumentState> {
    return cpStateAfterSelection(
      { isCurrent, refresh },
      started,
      live,
      replaced,
      current,
      lastCommandResult
    );
  }

  async function insertLineSegments(
    segments: OristudioCpLineSegment[]
  ): Promise<OristudioCpDocumentState> {
    openHandle();
    return change(async (api) => {
      await api.insertLineSegments(openHandle(), segments);
      return refreshAfterChange(api, null);
    });
  }

  async function replaceLineSegments(
    lineIds: number[],
    segments: OristudioCpLineSegment[]
  ): Promise<OristudioCpDocumentState> {
    openHandle();
    return change(async (api) => {
      await api.replaceLineSegments(openHandle(), lineIds, segments);
      return refreshAfterChange(api, null);
    });
  }

  /**
   * The open document's sheets and which one each line is in (see
   * `engine/oristudioCpSheetIndex`), or `null` when no document is loaded.
   */
  async function sheetIndex(): Promise<CpSheetIndex | null> {
    if (handle === null) return null;
    return new CpSheetIndex(await ask((api, target) => api.sheetIndex(target)));
  }

  return {
    get handle(): number | null {
      return handle;
    },
    get loadSerial(): number {
      return openSerial;
    },
    setSource(source: CpDocumentSource): void {
      currentSource = source;
    },
    ask,
    engineWithDocument,
    countChange,
    deselectAll,
    execute,
    executeSelection,
    insertLineSegments,
    isCurrent,
    load,
    operationDescriptors,
    preview,
    refresh,
    refreshAfterChange,
    release,
    replaceLineSegments,
    restoreDocument,
    restoreGeometry,
    returnToShown,
    runCheck,
    setSelectedLines,
    sheetIndex,
    stateAfterSelection,
  };
}
