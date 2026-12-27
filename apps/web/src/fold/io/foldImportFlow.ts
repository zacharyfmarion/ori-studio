/**
 * Import CP and "Start from Edit's folded figure" as one flow (plan D16): a
 * file, a sample or Edit's figure in; a `cp-jump` step out, appended through
 * the session after the step on screen — or, for an empty sequence, one that
 * adopts the pattern's sheet: a square, a rectangle or a polygon of up to
 * `FOLD_POLYGON_MAX_SIDES` corners (more would open the file read-only, so
 * such a sheet is refused, as Import starting sheet refuses it).
 *
 * - **Open, choose, commit.** Opening reads the file with the CP kernel's
 *   loader and completes its layer order from its letters, a true ‹ n of m ›
 *   held in the engine. One order lands and commits at once; several wait
 *   for a choice. Edit's figure brings its own order and commits at once.
 * - **The choice is the Layer order dialog's** (`implementation-plans/layer-order-dialog.md`,
 *   row H10), when the app hands one in (`chooseLayerOrder`): the engine
 *   opens the import onto the dialog's faces, the dialog opens on the order
 *   the import would land by default, and its answer decides — Apply lands
 *   the order it chose (exactly: the engine seeds the import with it),
 *   an Apply that changed nothing lands that default, Cancel cancels the
 *   import. When the dialog can't take it (another is open, its code didn't
 *   load, or the engine can't open this import onto its faces), the import
 *   keeps its own chooser: one listed order per independent component, each
 *   order pictured by the state it lands (a preview, landed and let go).
 *   The dialog never outlives the import: a reset, a dispose (the dialog's
 *   Import CP leaving the screen), a newer request or a move of the step it
 *   goes after withdraws it, and it closes.
 * - **A pattern with creases folded short of flat lands in 3D**
 *   (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with fold
 *   angles): the engine finds its one order as it opens — the one the source
 *   carries, one that keeps the layers of the paper that did not move, the
 *   only one, or the first Edit's search finds — so it commits at once, as a
 *   pattern with one order does, and the pane turns 3D on it. When its search
 *   had others, `onImported` says so.
 * - **The step lands once.** The pick that is committed is the state the
 *   session's replay then takes (`commitLanded`); nothing is folded twice.
 * - **The engine is held while the flow lives**, so a menu or a drop can
 *   import with no Fold surface mounted; the import is let go when a new one
 *   opens, the flow is reset, or it is disposed.
 * - **Latest wins.** A new request, a reset or a dispose drops whatever an
 *   earlier one was still waiting for.
 * - **One request at a time.** Several files are imported one after another
 *   by `foldImportQueue`, which opens each in turn with the batch they share:
 *   their steps are one undo step.
 * - **A spot picked in Edit holds its face still** where the pattern lands on
 *   the flat sheet (`implementation-plans/hold-still-face.md`, build decision
 *   12): Edit's sheet and Edit's figure bring the spot they are held by, and
 *   an import onto the sheet — the first of an empty sequence, a branch from
 *   its sheet, or an update of a step that folds from it — sends it with its
 *   target; the step keeps it (`FoldCpJumpOp.heldAt`). After a step the model
 *   continues from that step, so none is sent. With no spot, the face under
 *   the middle of the sheet holds still, as in Edit.
 * - **The Layer order dialog's Hold still pin** picks that face for an import
 *   landing on the flat sheet (the same plan, P8–P11): the engine's opening
 *   offers it, and an Apply after a pick lands holding the face picked in
 *   one engine call, its turn travelling with it; the step keeps the spot.
 *   Edit's sheet is not changed.
 *
 * Pure: no React, no store, no wasm. The session and Edit's figure are
 * handed in.
 */

import type { RegionReference } from '../../cp-workspace/regions/regionReference';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import type { WasmErrorEnvelope } from '../../engine/types';
import type {
  FoldCpJumpOp,
  FoldCpOrigin,
  FoldPaperShape,
  FoldPaperSide,
} from '../document/foldSequenceDocument';
import type { FoldOrbitAngles } from '../canvas/placed/foldPlacedCamera';
import { FOLD_POLYGON_MAX_SIDES, rectangleShape } from '../document/foldSequenceDocument';
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import type { FoldSampleId } from '../engine/foldEngineIoSamples';
import type {
  FoldHeldOnPaper,
  FoldImportFingerprinted,
  FoldImportHeldMove,
  FoldImportLayerOpening,
  FoldImportLimits,
  FoldImportOpened,
  FoldImportOpenedSpatial,
  FoldImportSource,
  FoldImportTarget,
} from '../engine/foldEngineIoWire';
import {
  flatSceneOf,
  type FoldEngineOutcome,
  type FoldEngineRefused,
  type FoldScene,
} from '../engine/foldEngineWire';
import type { FoldLandedStep, FoldSession, FoldSessionWorker } from '../session/foldSession';
import type { FoldInsertOutcome } from '../session/foldSessionInsert';
import { foldImportFaceCapRefusal, foldOverFaceCap } from '../foldFaceCap';
import { foldPathInsertTarget } from '../insert/foldInsertPlacement';
import { foldSample, foldSampleSource } from './foldImportFiles';
import {
  unreadFileCode,
  type FoldImportLocalCode,
  type FoldImportRefusal,
} from './foldImportRefusal';
import {
  sameFoldState,
  selectFoldCursorAtTip,
  selectFoldCursorNode,
} from '../session/foldSessionState';
import { foldCursorReady, type FoldCursorReady } from './foldSessionWaits';
import { foldImportViewedSide } from './foldImportUp';

/** What is imported: a file the user picked or dropped, a sample, or Edit's folded figure. */
export type FoldImportRequest =
  | {
      readonly kind: 'file';
      /** Shown in the dialog and its refusals; never stored, never sent. */
      readonly name: string;
      /** Null for a file whose extension names no format the kernel reads, or that could not be read. */
      readonly source: FoldImportSource | null;
      /** The platform could not read the file. */
      readonly unreadable?: boolean;
      /** The file is past what Import CP reads (`CREASE_PATTERN_FILE_MAX_BYTES`), so it was never read. */
      readonly tooLarge?: boolean;
      /** What its step says it came from, where that is not a file: a pattern drawn for the step (`fold/pattern`). */
      readonly origin?: FoldCpOrigin;
    }
  | { readonly kind: 'sample'; readonly sample: FoldSampleId }
  | { readonly kind: 'edit-folded-figure' }
  | { readonly kind: 'project-cp'; readonly stepId?: string; readonly region?: RegionReference };

/** Captured project CP and transaction guard, supplied by the app adapter. */
export interface FoldProjectCpImport {
  source: FoldImportSource;
  link: NonNullable<FoldCpJumpOp['source']>;
  at?: string | null;
  current: () => boolean;
  replace?: (landed: FoldImportFingerprinted) => boolean;
  /** The sheet's picked spot, as an import names it; absent when the sheet holds the middle of its paper. */
  held?: FoldHeldOnPaper;
  /** The side the existing linked step landed on when updating it. */
  up?: FoldPaperSide;
}

/** Edit's folded figure as an import takes it: the kernel's paper scene of it, and the spot it is held by. */
export interface FoldEditFigureImport {
  scene: OristudioCpFoldedPaperScene;
  /** The spot its sheet's folds hold still, as an import names it; absent when it holds the middle of its paper. */
  held?: FoldHeldOnPaper;
}

/** What the flow asks the Layer order dialog: the import, and the engine's opening of it onto the dialog's faces. */
export interface FoldImportLayerOrderAsk {
  readonly request: FoldImportRequest;
  readonly opening: FoldImportLayerOpening;
}

/**
 * How the Layer order dialog answered an import, as the flow acts on it:
 * Apply's order (`relations` over the faces of the opening's source, whose
 * digest is `digest`); an Apply that changed nothing; Cancel; or no dialog
 * (`fallback`: another one is open, or its code didn't load), and the
 * import keeps its own chooser. Apply carries `turnDeg` when the dialog's
 * Rotate turned the import, in its opening's `look` terms, and `side` when
 * the dialog showed it from the other side than the look's
 * (`implementation-plans/fold-import-dialog-side.md`): the step lands turned
 * and turned over so.
 *
 * After the Hold still pin moved the face held (the opening offered it,
 * `FoldImportLayerOpening.held`), Apply carries `held`, and `turnDeg` is
 * then always there and in the new face's terms, as `side` is when there:
 * the import lands holding that face (`implementation-plans/hold-still-face.md`,
 * P10).
 */
export type FoldImportLayerOrderAnswer =
  | {
      readonly kind: 'applied';
      readonly relations: Uint32Array;
      readonly digest: string;
      readonly turnDeg?: number;
      readonly side?: FoldPaperSide;
      readonly held?: undefined;
    }
  | {
      readonly kind: 'applied';
      readonly relations: Uint32Array;
      readonly digest: string;
      readonly turnDeg: number;
      readonly side?: FoldPaperSide;
      readonly held: FoldImportHeldPick;
    }
  | { readonly kind: 'unchanged'; readonly turnDeg?: number; readonly side?: FoldPaperSide }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'fallback' };

/**
 * The face the Layer order dialog's Hold still pin moved the hold to: the
 * spot picked, in the coordinates of the opening's source; the face under
 * it, as the source numbers its faces (from 1); and whether it lies across
 * the paper from the face the source starts from. The relations stay read
 * from that face, as the engine takes them.
 */
export interface FoldImportHeldPick {
  readonly spot: { readonly x: number; readonly y: number };
  readonly startingFaceId: number;
  readonly sideChanged: boolean;
}

/** One order's picture: the folded state it lands. */
export type FoldOrderPreview =
  | { readonly status: 'working' }
  | { readonly status: 'ready'; readonly scene: FoldScene }
  | { readonly status: 'failed' };

export type FoldImportFlowState =
  | { readonly phase: 'idle' }
  /** Reading the file, completing its order, or landing and committing it. */
  | { readonly phase: 'working'; readonly request: FoldImportRequest }
  | {
      readonly phase: 'refused';
      readonly request: FoldImportRequest;
      readonly refusal: FoldImportRefusal;
      readonly searchLimited?: boolean;
    }
  /** The Layer order dialog is choosing the import's order: the import's own dialog steps aside. */
  | { readonly phase: 'ordering'; readonly request: FoldImportRequest }
  /**
   * The landed step goes in before the next step on the path, and the steps
   * after it fold again (`insertLanded`, `implementation-plans/fold-insert-step.md`
   * D8): the import's own dialog steps aside, and the insert asks what it
   * must in its own. Cancelled there, the import ends (`idle`).
   */
  | { readonly phase: 'inserting'; readonly request: FoldImportRequest }
  | {
      readonly phase: 'failed';
      readonly request: FoldImportRequest;
      readonly error: WasmErrorEnvelope;
    }
  | {
      readonly phase: 'choosing';
      readonly request: FoldImportRequest;
      readonly opened: FoldImportOpened;
      /** One listed order per component. */
      readonly choice: readonly number[];
      /** By {@link foldOrderChoiceKey}. */
      readonly previews: ReadonlyMap<string, FoldOrderPreview>;
      /** The choice is being landed and committed. */
      readonly committing: boolean;
      readonly searching?: boolean;
      readonly searchFailed?: boolean;
      readonly searchLimited?: boolean;
      /** Last completed preview stays visible while the next candidate loads. */
      readonly displayed?: FoldScene;
      readonly confirmed: readonly boolean[];
      readonly component: number;
    }
  | {
      readonly phase: 'done';
      readonly request: FoldImportRequest;
      readonly stepId: string;
      readonly origin: FoldCpOrigin;
    };

/**
 * What an imported step landed: a flat state, or a 3D one for a pattern with
 * creases folded short of flat (`implementation-plans/fold-3d-folds.md`,
 * Import CP of a pattern with fold angles), which takes one layer order —
 * `firstOfSeveral` when a search found it first among others, which the app
 * says.
 */
export interface FoldImportLandedAs {
  readonly state: 'flat' | '3d';
  readonly firstOfSeveral?: true;
}

export interface FoldImportFlowOptions {
  session: FoldSession;
  /**
   * Put a landed step in before the next step on the path, from a step that
   * is not the tip (D8): the session's `insertLanded`, run as the app runs
   * every insert (`runFoldInsert`, for its analytics). Left out, the
   * session's own.
   */
  insertLanded?: (landed: FoldLandedStep) => Promise<FoldInsertOutcome>;
  orbitOf?: (sequenceId: string) => FoldOrbitAngles | null;
  /** Edit's chosen flat folded figure as the CP kernel's paper scene, with its held spot, or null when Edit has none. */
  editFoldedFigure: () => Promise<FoldEditFigureImport | null>;
  projectCp?: (stepId?: string, region?: RegionReference) => Promise<FoldProjectCpImport | null>;
  /** A step was imported: the analytics event, by the step's closed origin, and what it landed. */
  onImported?: (
    origin: FoldCpOrigin,
    action: 'insert' | 'update',
    landed: FoldImportLandedAs
  ) => void;
  /** The chooser asks about a part with `orders` layer orders: once per such part, as the import opens. */
  onChoiceOffered?: (orders: number) => void;
  onOrderResolved?: (result: 'accepted' | 'canceled', count: number) => void;
  /** An import was refused: the dialog now says why. Once per refusal, whichever step of the flow made it. */
  onRefused?: (refusal: FoldImportRefusal) => void;
  /**
   * Ask the Layer order dialog for the order of an import with several
   * (row H10). Left out, the import's own chooser asks, as before the dialog.
   * `signal` aborts when the flow lets the import go while the dialog is open
   * (a reset, a dispose, a newer request, or the step it goes after moved):
   * the dialog closes then, and its answer lands nothing.
   */
  chooseLayerOrder?: (
    ask: FoldImportLayerOrderAsk,
    signal: AbortSignal
  ) => Promise<FoldImportLayerOrderAnswer>;
  /**
   * An import reported several orders, so `chooseLayerOrder` is about to be
   * asked: the dialog's code can start loading beside the engine's opening.
   * Never for a pattern with one order.
   */
  prefetchLayerOrder?: () => void;
  /**
   * The Layer order dialog's Hold still pin moved the face an import holds,
   * and the step holding it was committed: the analytics event, with whether
   * that face lies across the paper from the one the import held. Once per
   * such step.
   */
  onHeldFaceChanged?: (sideChanged: boolean) => void;
}

/** How a request is opened: on its own, or as one file of a batch. */
export interface FoldImportOpenOptions {
  /** The batch it belongs to: steps of one batch are one undo step (`FoldLandedStep.batch`). */
  readonly batch?: number;
  /** What its layer-order search may spend; left out, the engine's own bound. */
  readonly limits?: FoldImportLimits;
}

export interface FoldImportFlow {
  readonly store: StoreApi<FoldImportFlowState>;
  /** Import `request`, after the step on screen. */
  open(request: FoldImportRequest, options?: FoldImportOpenOptions): Promise<void>;
  /** Pick order `order` of component `component` (the chooser's cards). */
  choose(component: number, order: number): void;
  /** Land the chosen orders as a step and commit it. */
  commit(): Promise<void>;
  accept(component: number): Promise<void>;
  region(component: number): void;
  /** A refused search, asked again with a larger budget. */
  searchLonger(): Promise<void>;
  /** Land an edge-on anchor with this paper side facing up. */
  chooseUp(side: FoldPaperSide): Promise<void>;
  /** Back to choosing what to import; an opened import is let go. */
  reset(): void;
  /** Let the import and the engine go. */
  dispose(): void;
}

/** How much more a "Search longer" spends than the search that ran out. */
const SEARCH_LONGER_FACTOR = 8;
/** The most it spends. */
const MAX_SEARCH_NODES = 12_800_000;

/**
 * What "Search longer" asks the layer-order search again with, after `refusal`
 * (`import_budget_exceeded`) of the search with `last`; null once that was the
 * longest there is.
 */
export function longerFoldSearch(
  refusal: FoldEngineRefused['refusal'],
  last?: FoldImportLimits
): FoldImportLimits | null {
  if ((last?.maxNodes ?? 0) >= MAX_SEARCH_NODES) return null;
  const spent = (refusal as Readonly<Record<string, unknown>>).nodes;
  const nodes = typeof spent === 'number' && spent > 0 ? spent : 1;
  const maxNodes = Math.ceil(Math.max(nodes, last?.maxNodes ?? 0) * SEARCH_LONGER_FACTOR);
  return { ...last, maxNodes: Math.min(MAX_SEARCH_NODES, maxNodes) };
}

/** A choice's key in the previews. */
export function foldOrderChoiceKey(choice: readonly number[]): string {
  return choice.join(',');
}

/** `choice` with component `component` at `order`. */
export function withFoldOrder(
  choice: readonly number[],
  component: number,
  order: number
): number[] {
  return choice.map((value, index) => (index === component ? order : value));
}

/** How many components the chooser has to ask about: the ones with more than one order. */
export function foldOrderChoices(opened: Pick<FoldImportOpened, 'components'>): number {
  return opened.components.filter((component) => component.orders > 1 || component.truncated)
    .length;
}

/**
 * The sheet a state's outline is, as the document stores its shape: an
 * axis-aligned rectangle is a square when its sides agree and a rectangle
 * otherwise; any other outline is a polygon of its points (the engine's
 * outline, counter-clockwise in the unit sheet frame); null for an outline
 * with no area. What an import of Edit's figure into an empty sequence adopts,
 * since that call says no sheet of its own.
 */
export function foldShapeOfOutline(
  outline: readonly (readonly [number, number])[]
): FoldPaperShape | null {
  if (outline.length < 3) return null;
  const xs = outline.map(([x]) => x);
  const ys = outline.map(([, y]) => y);
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  if (!(width > 0 && height > 0)) return null;
  const tolerance = 1e-9 * Math.max(width, height);
  const onBox = ([x, y]: readonly [number, number]) =>
    (Math.abs(x - Math.min(...xs)) <= tolerance || Math.abs(x - Math.max(...xs)) <= tolerance) &&
    (Math.abs(y - Math.min(...ys)) <= tolerance || Math.abs(y - Math.max(...ys)) <= tolerance);
  if (outline.length !== 4 || !outline.every(onBox)) {
    return { kind: 'polygon', points: outline.map(([x, y]) => [x, y] as const) };
  }
  if (Math.abs(width - height) <= tolerance) return { kind: 'square' };
  return rectangleShape(width, height);
}

/** How many corners an adopted polygon has when the document cannot keep that many; null otherwise. */
function sidesOverCap(adopt: FoldPaperShape | null): number | null {
  return adopt?.kind === 'polygon' && adopt.points.length > FOLD_POLYGON_MAX_SIDES
    ? adopt.points.length
    : null;
}

function errorEnvelope(error: unknown): WasmErrorEnvelope {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    const message = 'message' in error ? String(error.message) : error.code;
    return { code: error.code, message };
  }
  return { code: 'fold_import', message: error instanceof Error ? error.message : String(error) };
}

/** An import the engine holds, where it was opened, and the batch it was opened in. */
interface Held {
  readonly handle: number;
  readonly where: FoldCursorReady;
  readonly opened: FoldImportOpened;
  readonly project?: FoldProjectCpImport;
  readonly batch?: number;
}

/** The paper and source already picked when a raised anchor needs a side. */
interface RaisedImport {
  readonly where: FoldCursorReady;
  readonly project?: FoldProjectCpImport;
  readonly figure?: FoldEditFigureImport;
  readonly up?: FoldPaperSide;
}

const IDLE: FoldImportFlowState = { phase: 'idle' };

export function createFoldImportFlow({
  session,
  insertLanded,
  orbitOf,
  editFoldedFigure,
  projectCp,
  onImported,
  onChoiceOffered,
  onOrderResolved,
  onRefused,
  chooseLayerOrder,
  prefetchLayerOrder,
  onHeldFaceChanged,
}: FoldImportFlowOptions): FoldImportFlow {
  const store = createStore<FoldImportFlowState>(() => IDLE);
  // Every refusal is a new state, set once: heard here rather than at each place that sets one.
  const unsubscribeRefused = store.subscribe((next, before) => {
    if (next.phase === 'refused' && next !== before) onRefused?.(next.refusal);
  });
  const releaseHold = session.retain();
  let disposed = false;
  /** Bumped by every request, reset and dispose: work for an older one lands nothing. */
  let ticket = 0;
  let held: Held | null = null;
  let previewRunning = false;
  /** The limits the last request was opened with, for "Search longer". */
  let lastLimits: FoldImportLimits | undefined;
  /** The batch the last request was opened in, kept by "Search longer". */
  let lastBatch: number | undefined;
  /** A side choice or a longer search resumes the same raised import. */
  let raised: RaisedImport | undefined;
  let context: { cursor: string | null; state: FoldEngineStateHandle | null } | null = null;
  /** The Layer order dialog's ask while it is open (`ordering`): aborted, it closes the dialog. */
  let asking: AbortController | null = null;
  /** Close the Layer order dialog, if it is open for this flow: its answer then lands nothing. */
  const withdraw = () => {
    asking?.abort();
    asking = null;
  };
  // The step the import goes after moved (an undo, a branch picked): a choice in hand, the
  // chooser's or the dialog's, would land somewhere else, so it is let go, the dialog closed.
  const unsubscribe = session.store.subscribe((snapshot) => {
    const now = store.getState();
    const choosing = now.phase === 'choosing' && !now.committing;
    if ((!choosing && now.phase !== 'ordering') || !context) return;
    if (
      snapshot.cursor === context.cursor &&
      sameFoldState(selectFoldCursorNode(snapshot).state, context.state)
    )
      return;
    ticket += 1;
    withdraw();
    letGo();
    if (now.phase === 'choosing') onOrderResolved?.('canceled', now.opened.count.orders);
    store.setState(IDLE, true);
  });

  const local = (
    request: FoldImportRequest,
    code: FoldImportLocalCode,
    sides?: number
  ): FoldImportFlowState => ({
    phase: 'refused',
    request,
    refusal: {
      kind: 'local',
      code,
      ...(request.kind === 'file' ? { name: request.name } : {}),
      ...(sides === undefined ? {} : { sides }),
    },
  });

  /** Ask the engine with `state` as the call's anchor; null when the state is no longer held. */
  const ask = async <T>(
    state: FoldEngineStateHandle,
    call: (engine: FoldSessionWorker, id: number) => Promise<T>
  ) => {
    const answer = await session.withState(state, call);
    return answer.status === 'answered' ? answer.value : null;
  };

  const letGo = () => {
    const import_ = held;
    held = null;
    if (!import_) return;
    void ask(import_.where.state, (engine) => engine.releaseImports([import_.handle])).catch(
      () => {}
    );
  };

  /**
   * Why an import after the step on screen cannot go in part way along the
   * path, or null where it can (at the tip it is appended): a file of
   * several (`batch`) goes in only at the tip, as inserts are one at a time
   * (D5), and nothing goes in under a newer build's step.
   */
  const partWayRefusal = (batch: number | undefined): FoldImportLocalCode | null => {
    const { sequence, activePath, cursor } = session.store.getState();
    const target = foldPathInsertTarget(sequence, activePath, cursor);
    if (target.status === 'append') return null;
    if (target.status === 'locked') return 'locked';
    return batch === undefined ? null : 'several_part_way';
  };

  /**
   * Where an import after `where` lands, holding `held` when it lands on the
   * flat sheet (see the module docs): after a step the model continues.
   */
  const targetOf = (where: FoldCursorReady, held?: FoldHeldOnPaper): FoldImportTarget => {
    const holding = held && where.cursor === null ? { held } : {};
    return where.empty
      ? { kind: 'empty', startSide: where.paper.startSide, ...holding }
      : { kind: 'after', state: where.state.id, ...holding };
  };

  /**
   * Commit a landed step after `where`; the flow's state says how it went.
   * Whether the step was committed (appended, or put in place of the step
   * it updates).
   */
  const commitLandedStep = async (
    request: FoldImportRequest,
    where: FoldCursorReady,
    landed: FoldImportFingerprinted,
    adopt: FoldPaperShape | null,
    mine: number,
    project?: FoldProjectCpImport,
    batch?: number,
    spatial?: FoldImportOpenedSpatial
  ): Promise<boolean> => {
    const landedAs: FoldImportLandedAs = landed.op.spatial
      ? {
          state: '3d',
          ...(spatial?.others ? { firstOfSeveral: true } : {}),
        }
      : { state: 'flat' };
    const over = where.empty ? sidesOverCap(adopt) : null;
    if (over !== null) {
      // A sheet the document cannot keep: nothing lands.
      await ask(where.state, (engine) => engine.release([landed.state]));
      if (mine !== ticket) return false;
      store.setState(local(request, 'sheet_sides', over), true);
      return false;
    }
    if (project) {
      landed = { ...landed, op: { ...landed.op, origin: 'project_cp', source: project.link } };
      if (!project.current() || project.replace) {
        await ask(where.state, (engine) => engine.release([landed.state]));
        if (mine !== ticket) return false;
        if (!project.current() || !project.replace?.(landed)) {
          store.setState(local(request, 'changed'), true);
          return false;
        }
        letGo();
        store.setState(
          {
            phase: 'done',
            request,
            stepId: request.kind === 'project-cp' ? request.stepId! : '',
            origin: 'project_cp',
          },
          true
        );
        onImported?.('project_cp', 'update', landedAs);
        return true;
      }
    }
    if (request.kind === 'file' && request.origin) {
      landed = { ...landed, op: { ...landed.op, origin: request.origin } };
    }
    const step: FoldLandedStep = {
      state: { generation: where.state.generation, id: landed.state },
      parent: where.empty ? null : where.state,
      op: landed.op,
      fingerprint: landed.fingerprint,
      summary: landed.summary,
      ...(landed.rebase ? { rebase: landed.rebase } : {}),
      ...(where.empty && adopt ? { adopt } : {}),
      ...(batch === undefined ? {} : { batch }),
    };
    // At the path's tip it is appended; anywhere else it goes in before the next step, the
    // steps after it folding again on top of it (D8), while this dialog steps aside.
    const { activePath, cursor } = session.store.getState();
    const atTip = where.empty || selectFoldCursorAtTip({ activePath, cursor });
    if (!atTip) store.setState({ phase: 'inserting', request }, true);
    const outcome = atTip
      ? await session.commitLanded(step)
      : await (insertLanded ? insertLanded(step) : session.insertLanded(step));
    if (mine !== ticket) return false;
    switch (outcome.status) {
      // Put in, any later step that no longer folded deleted with what follows it (D9).
      case 'committed':
      case 'inserted':
        letGo();
        store.setState(
          { phase: 'done', request, stepId: outcome.stepId, origin: landed.op.origin },
          true
        );
        onImported?.(landed.op.origin, 'insert', landedAs);
        return true;
      case 'refused':
        store.setState(
          { phase: 'refused', request, refusal: { kind: 'engine', refused: outcome.refused } },
          true
        );
        return false;
      case 'failed':
        store.setState({ phase: 'failed', request, error: outcome.error }, true);
        return false;
      case 'cancelled':
        // Cancelled in the insert's own dialog: the import ends there, and Import CP closes.
        if (outcome.by === 'user') {
          letGo();
          store.setState(IDLE, true);
        } else store.setState(local(request, 'changed'), true);
        return false;
      case 'blocked':
        store.setState(
          local(request, outcome.code === 'insert_locked_later' ? 'locked' : 'changed'),
          true
        );
        return false;
      // A redo put a step back after the step on screen while the pattern landed (`not-at-tip`):
      // it no longer goes where it was landed, as after any other change.
      case 'stale':
      case 'not-at-tip':
        store.setState(local(request, 'changed'), true);
        return false;
      case 'unavailable':
        store.setState(
          local(request, outcome.reason === 'read-only' ? 'read_only' : 'no_state'),
          true
        );
        return false;
    }
  };

  /**
   * Land the order `land` picks of the held import and commit it. A refusal
   * of the order the Layer order dialog chose says so (`via`): its words are
   * its own, with nothing to search again. Whether the step was committed.
   */
  const landAndCommit = async (
    request: FoldImportRequest,
    import_: Held,
    land: (engine: FoldSessionWorker) => Promise<FoldEngineOutcome<FoldImportFingerprinted>>,
    mine: number,
    via?: 'layer_order'
  ): Promise<boolean> => {
    const picked = await ask(import_.where.state, land);
    if (mine !== ticket) {
      if (picked?.status === 'ok') {
        void ask(import_.where.state, (engine) => engine.release([picked.state])).catch(() => {});
      }
      return false;
    }
    if (!picked) {
      store.setState(local(request, 'no_state'), true);
      return false;
    }
    if (picked.status !== 'ok') {
      const refusal: FoldImportRefusal = {
        kind: 'engine',
        refused: picked,
        ...(via ? { via } : {}),
      };
      store.setState({ phase: 'refused', request, refusal }, true);
      return false;
    }
    return commitLandedStep(
      request,
      import_.where,
      picked,
      import_.opened.paper,
      mine,
      import_.project,
      import_.batch,
      import_.opened.spatial
    );
  };

  /**
   * A land that shows the held import first as the dialog showed it at
   * Apply, on the same ask: turned to its `turnDeg` (the opening's turn when
   * Rotate left it), from its `side` (the opening's side when the Side
   * control did). The step it lands stores both, so it is drawn so with no
   * Turn over or rotate step after it. As it was with neither.
   */
  const shownFirst = <T>(
    import_: Held,
    opening: FoldImportLayerOpening,
    answer: { readonly turnDeg?: number; readonly side?: FoldPaperSide },
    land: (engine: FoldSessionWorker) => Promise<T>
  ): ((engine: FoldSessionWorker) => Promise<T>) => {
    const { turnDeg, side } = answer;
    if (turnDeg === undefined && side === undefined) return land;
    return async (engine) => {
      await engine.importTurn(import_.handle, turnDeg ?? opening.look.turn_deg, side);
      return land(engine);
    };
  };

  /** Land `choice` of the held import and commit it. */
  const pickAndCommit = (
    request: FoldImportRequest,
    import_: Held,
    choice: readonly number[],
    mine: number
  ) => landAndCommit(request, import_, (engine) => engine.importPick(import_.handle, choice), mine);

  /**
   * Choose the held import's order in the Layer order dialog (row H10), and
   * act on its answer. Whether the dialog took the import (it committed,
   * cancelled, was refused, or a newer request took over); false hands it
   * to the import's own chooser, with nothing changed.
   */
  const chooseInDialog = async (
    choose: NonNullable<FoldImportFlowOptions['chooseLayerOrder']>,
    request: FoldImportRequest,
    import_: Held,
    choice: readonly number[],
    mine: number
  ): Promise<boolean> => {
    const opening = await ask(import_.where.state, (engine) =>
      engine.importLayerOpening(import_.handle, choice)
    ).catch(() => null);
    if (mine !== ticket) return true;
    // The engine can't open this import onto the dialog's faces: its own chooser can.
    if (opening?.status !== 'ok') return false;
    const snapshot = session.store.getState();
    context = { cursor: snapshot.cursor, state: selectFoldCursorNode(snapshot).state };
    const asked = new AbortController();
    asking = asked;
    store.setState({ phase: 'ordering', request }, true);
    const answer = await choose({ request, opening }, asked.signal);
    if (asking === asked) asking = null;
    // Withdrawn (a reset, a dispose, a newer request, the step it goes after moved): nothing lands.
    if (mine !== ticket || asked.signal.aborted) return true;
    switch (answer.kind) {
      case 'fallback':
        return false;
      case 'cancelled':
        letGo();
        store.setState(IDLE, true);
        return true;
      case 'unchanged': {
        // The dialog opened on the default choice and Apply kept it, turned as its Rotate left it.
        store.setState({ phase: 'working', request }, true);
        const land = shownFirst(import_, opening, answer, (engine) =>
          engine.importPick(import_.handle, choice)
        );
        await landAndCommit(request, import_, land, mine);
        return true;
      }
      case 'applied': {
        store.setState({ phase: 'working', request }, true);
        const { digest, relations } = answer;
        if (answer.held) {
          // The pin moved the face held: the engine lands the import holding that face, turned
          // and from the side as the dialog left it, in one call, so no turn goes first.
          const { held, turnDeg, side } = answer;
          const moved: FoldImportHeldMove = {
            spot: [held.spot.x, held.spot.y],
            turnDeg,
            startingFaceId: held.startingFaceId,
            ...(side ? { side } : {}),
          };
          const pick = (engine: FoldSessionWorker) =>
            engine.importPickLayerOrder(import_.handle, digest, relations, moved);
          if (await landAndCommit(request, import_, pick, mine, 'layer_order'))
            onHeldFaceChanged?.(held.sideChanged);
          return true;
        }
        const pick = (engine: FoldSessionWorker) =>
          engine.importPickLayerOrder(import_.handle, digest, relations);
        await landAndCommit(
          request,
          import_,
          shownFirst(import_, opening, answer, pick),
          mine,
          'layer_order'
        );
        return true;
      }
    }
  };

  /** Picture the orders the chooser shows, one at a time, the newest choice's first. */
  const runPreviews = async () => {
    if (previewRunning) return;
    previewRunning = true;
    try {
      for (;;) {
        const now = store.getState();
        const import_ = held;
        if (disposed || now.phase !== 'choosing' || !import_) return;
        const next = now.previews.has(foldOrderChoiceKey(now.choice)) ? null : [...now.choice];
        if (!next) return;
        const key = foldOrderChoiceKey(next);
        const mine = ticket;
        setPreview(key, { status: 'working' });
        const scene = await ask(import_.where.state, async (engine) => {
          const picked = await engine.importPick(import_.handle, next);
          if (picked.status !== 'ok') return null;
          try {
            // An import lands flat paper, after a 3D state too (plan D5, D6).
            return flatSceneOf(await engine.scene(picked.state));
          } finally {
            await engine.release([picked.state]);
          }
        }).catch(() => null);
        if (mine !== ticket) continue;
        setPreview(key, scene ? { status: 'ready', scene } : { status: 'failed' });
      }
    } finally {
      previewRunning = false;
    }
  };

  const setPreview = (key: string, preview: FoldOrderPreview) => {
    const now = store.getState();
    if (now.phase !== 'choosing') return;
    const previews = new Map(now.previews);
    previews.set(key, preview);
    if (previews.size > 16) previews.delete(previews.keys().next().value!);
    store.setState(
      {
        ...now,
        previews,
        ...(preview.status === 'ready' && key === foldOrderChoiceKey(now.choice)
          ? { displayed: preview.scene }
          : {}),
      },
      true
    );
  };

  const open = async (
    request: FoldImportRequest,
    limits?: FoldImportLimits,
    batch?: number,
    captured?: RaisedImport
  ): Promise<void> => {
    if (disposed) return;
    const mine = ++ticket;
    withdraw();
    letGo();
    lastLimits = limits;
    lastBatch = batch;
    raised = captured;
    store.setState({ phase: 'working', request }, true);
    if (request.kind === 'file' && request.source === null) {
      store.setState(local(request, unreadFileCode(request)), true);
      return;
    }
    try {
      if (captured?.project && !captured.project.current()) {
        store.setState(local(request, 'changed'), true);
        return;
      }
      const project =
        request.kind === 'project-cp'
          ? (captured?.project ?? (await projectCp?.(request.stepId, request.region)))
          : undefined;
      if (mine !== ticket) return;
      if (request.kind === 'project-cp' && !project) {
        store.setState(local(request, 'no_project_cp'), true);
        return;
      }
      const where = captured?.where ?? (await foldCursorReady(session, project?.at));
      if (mine !== ticket) return;
      if (where.status !== 'ready') {
        store.setState(
          local(request, where.reason === 'read-only' ? 'read_only' : 'no_state'),
          true
        );
        return;
      }
      // Part way along the path a step goes in before the next one (D8), refused before
      // anything is read or landed where it cannot: one step at a time (D5), so not a file of
      // several, and never under a newer build's step. A Collapse updated from its source
      // crease pattern is updated in place.
      const partWay = project?.replace ? null : partWayRefusal(batch);
      if (partWay) {
        store.setState(local(request, partWay), true);
        return;
      }

      // Only a raised anchor needs an up. Let the engine decide, so imports
      // on the table keep the same saved step and do no camera or pose work.
      const atTarget = async <T>(
        heldSpot: FoldHeldOnPaper | undefined,
        read: (
          engine: FoldSessionWorker,
          target: FoldImportTarget
        ) => Promise<FoldEngineOutcome<T>>,
        figure?: FoldEditFigureImport
      ) => {
        const target = targetOf(where, heldSpot);
        const savedSide = captured?.up;
        if (savedSide && target.kind === 'after')
          return ask(where.state, (engine) => read(engine, { ...target, up: savedSide }));
        const snapshot = session.store.getState();
        const askedAt = { cursor: snapshot.cursor, state: selectFoldCursorNode(snapshot).state };
        const first = await ask(where.state, (engine) => read(engine, target));
        if (
          mine !== ticket ||
          target.kind !== 'after' ||
          first?.status !== 'refused' ||
          first.refusal.code !== 'import_needs_up'
        )
          return first;
        const up = project?.up ?? (await foldImportViewedSide(session, where, orbitOf));
        if (mine !== ticket) return first;
        raised = {
          where,
          ...(project && { project }),
          ...(figure && { figure }),
          ...(up && { up }),
        };
        if (!up) {
          context = askedAt;
          return first;
        }
        return ask(where.state, (engine) => read(engine, { ...target, up }));
      };

      if (request.kind === 'edit-folded-figure') {
        const figure = captured?.figure ?? (await editFoldedFigure());
        if (mine !== ticket) return;
        if (!figure) {
          store.setState(local(request, 'no_folded_figure'), true);
          return;
        }
        const { scene } = figure;
        // Its faces are the import's: over the cap, refused here as the
        // engine would refuse it, before the figure crosses to the worker.
        const over = foldOverFaceCap(scene.faces.length);
        if (over) {
          store.setState(
            {
              phase: 'refused',
              request,
              refusal: { kind: 'engine', refused: { refusal: foldImportFaceCapRefusal(over) } },
            },
            true
          );
          return;
        }
        const landed = await atTarget(
          figure.held,
          (engine, target) => engine.importEditFoldedFigure(scene, target, limits),
          figure
        );
        if (mine !== ticket) {
          if (landed?.status === 'ok')
            void ask(where.state, (engine) => engine.release([landed.state])).catch(() => {});
          return;
        }
        if (!landed) {
          store.setState(local(request, 'no_state'), true);
          return;
        }
        if (landed.status !== 'ok') {
          store.setState(
            { phase: 'refused', request, refusal: { kind: 'engine', refused: landed } },
            true
          );
          return;
        }
        await commitLandedStep(
          request,
          where,
          landed,
          foldShapeOfOutline(landed.summary.sheet),
          mine,
          undefined,
          batch
        );
        return;
      }

      const source =
        request.kind === 'sample'
          ? sampleSource(request.sample)
          : request.kind === 'project-cp'
            ? project?.source
            : request.source;
      if (!source) {
        store.setState(local(request, 'unsupported_file'), true);
        return;
      }
      const opened = await atTarget(project?.held, (engine, target) =>
        engine.importCp(source, target, limits)
      );
      if (mine !== ticket || disposed) {
        if (opened?.status === 'ok') {
          void ask(where.state, (engine) => engine.releaseImports([opened.import])).catch(() => {});
        }
        return;
      }
      if (!opened) {
        store.setState(local(request, 'no_state'), true);
        return;
      }
      if (opened.status !== 'ok') {
        store.setState(
          {
            phase: 'refused',
            request,
            refusal: { kind: 'engine', refused: opened },
            searchLimited: (limits?.maxNodes ?? 0) >= MAX_SEARCH_NODES,
          },
          true
        );
        return;
      }
      // Said before any order is chosen: a sheet the document cannot keep never lands.
      const over = where.empty ? sidesOverCap(opened.paper) : null;
      if (over !== null) {
        void ask(where.state, (engine) => engine.releaseImports([opened.import])).catch(() => {});
        store.setState(local(request, 'sheet_sides', over), true);
        return;
      }
      const import_: Held = {
        handle: opened.import,
        where,
        opened,
        ...(project ? { project } : {}),
        ...(batch === undefined ? {} : { batch }),
      };
      held = import_;
      const choice = opened.components.map(() => 0);
      if (foldOrderChoices(opened) === 0 && opened.count.exact) {
        await pickAndCommit(request, import_, choice, mine);
        return;
      }
      if (chooseLayerOrder) prefetchLayerOrder?.();
      if (
        chooseLayerOrder &&
        (await chooseInDialog(chooseLayerOrder, request, import_, choice, mine))
      )
        return;
      if (mine !== ticket) return;
      for (const component of opened.components)
        if (component.orders > 1) onChoiceOffered?.(component.orders);
      const snapshot = session.store.getState();
      context = { cursor: snapshot.cursor, state: selectFoldCursorNode(snapshot).state };
      store.setState(
        {
          phase: 'choosing',
          request,
          opened,
          choice,
          previews: new Map(),
          committing: false,
          confirmed: opened.components.map((c) => c.orders === 1 && !c.truncated),
          component: Math.max(
            0,
            opened.components.findIndex((c) => c.orders > 1 || c.truncated)
          ),
        },
        true
      );
      void runPreviews();
    } catch (error) {
      if (mine === ticket)
        store.setState({ phase: 'failed', request, error: errorEnvelope(error) }, true);
    }
  };

  return {
    store,
    open: (request, options) => open(request, options?.limits, options?.batch),

    choose(component, order) {
      const now = store.getState();
      if (now.phase !== 'choosing' || now.committing || now.searching) return;
      const listed = now.opened.components[component]?.orders ?? 0;
      if (
        !Number.isInteger(order) ||
        order < 0 ||
        order >= listed ||
        now.choice[component] === order
      )
        return;
      store.setState(
        {
          ...now,
          choice: withFoldOrder(now.choice, component, order),
          confirmed: now.confirmed.map((value, i) => (i === component ? false : value)),
          component,
        },
        true
      );
      void runPreviews();
    },

    region(component) {
      const now = store.getState();
      if (
        now.phase !== 'choosing' ||
        now.committing ||
        now.searching ||
        !now.opened.components[component]
      )
        return;
      store.setState({ ...now, component }, true);
    },

    async accept(component) {
      const now = store.getState();
      if (
        now.phase !== 'choosing' ||
        now.committing ||
        now.searching ||
        now.component !== component ||
        now.previews.get(foldOrderChoiceKey(now.choice))?.status !== 'ready'
      )
        return;
      onOrderResolved?.('accepted', now.opened.components[component]?.orders ?? 1);
      const confirmed = now.confirmed.map((value, i) => value || i === component);
      const next = confirmed.findIndex((value) => !value);
      store.setState({ ...now, confirmed, component: next < 0 ? component : next }, true);
      if (next < 0) await this.commit();
    },

    async commit() {
      const now = store.getState();
      const import_ = held;
      if (
        now.phase !== 'choosing' ||
        now.committing ||
        now.searching ||
        !import_ ||
        now.confirmed.some((value) => !value) ||
        now.previews.get(foldOrderChoiceKey(now.choice))?.status !== 'ready'
      )
        return;
      const mine = ticket;
      store.setState({ ...now, committing: true }, true);
      try {
        await pickAndCommit(now.request, import_, now.choice, mine);
      } catch (error) {
        if (mine === ticket)
          store.setState(
            { phase: 'failed', request: now.request, error: errorEnvelope(error) },
            true
          );
      }
    },

    async chooseUp(side) {
      const now = store.getState();
      if (
        now.phase !== 'refused' ||
        now.refusal.kind !== 'engine' ||
        now.refusal.refused.refusal.code !== 'import_needs_up'
      )
        return;
      const snapshot = session.store.getState();
      if (
        !raised ||
        !context ||
        context.cursor !== snapshot.cursor ||
        !sameFoldState(context.state, selectFoldCursorNode(snapshot).state)
      ) {
        store.setState(local(now.request, 'changed'), true);
        return;
      }
      await open(now.request, lastLimits, lastBatch, { ...raised, up: side });
    },

    async searchLonger() {
      const now = store.getState();
      if (now.phase === 'choosing' && !now.committing && !now.opened.count.exact) {
        const import_ = held;
        if (!import_ || now.searching || now.searchLimited) return;
        const limits = {
          perComponent: Math.min(64_000, (lastLimits?.perComponent ?? 1000) * 4),
          maxNodes: Math.min(MAX_SEARCH_NODES, (lastLimits?.maxNodes ?? 200_000) * 4),
        };
        const mine = ticket;
        const searchLimited = limits.perComponent >= 64_000 && limits.maxNodes >= MAX_SEARCH_NODES;
        lastLimits = limits;
        store.setState({ ...now, searching: true, searchFailed: false, searchLimited }, true);
        try {
          const result = await ask(import_.where.state, (engine) =>
            engine.importSearch(import_.handle, now.choice, limits)
          );
          if (mine !== ticket) return;
          if (!result || result.status !== 'ok') {
            store.setState({ ...now, searching: false, searchFailed: true, searchLimited }, true);
            return;
          }
          lastLimits = limits;
          held = { ...import_, opened: result.opened };
          const previous = now.previews.get(foldOrderChoiceKey(now.choice));
          store.setState(
            {
              ...now,
              opened: result.opened,
              choice: result.choice,
              previews: new Map(previous ? [[foldOrderChoiceKey(result.choice), previous]] : []),
              searching: false,
              searchLimited,
            },
            true
          );
          void runPreviews();
        } catch {
          if (mine === ticket)
            store.setState({ ...now, searching: false, searchFailed: true, searchLimited }, true);
        }
        return;
      }
      // The Layer order dialog's order refused has nothing to search again: the order was the dialog's.
      if (
        now.phase !== 'refused' ||
        now.searchLimited ||
        now.refusal.kind !== 'engine' ||
        now.refusal.via
      )
        return;
      const { refusal } = now.refusal.refused;
      if (refusal.code !== 'import_budget_exceeded') return;
      const longer = longerFoldSearch(refusal, lastLimits);
      if (longer) await open(now.request, longer, lastBatch, raised);
    },

    reset() {
      ticket += 1;
      raised = undefined;
      withdraw();
      letGo();
      store.setState(IDLE, true);
    },

    dispose() {
      if (disposed) return;
      const now = store.getState();
      if (now.phase === 'choosing') onOrderResolved?.('canceled', now.opened.count.orders);
      disposed = true;
      ticket += 1;
      raised = undefined;
      // The Layer order dialog goes with the import it was choosing for (the browser's Back, a
      // workspace switch): an Apply then would land nothing, and say nothing.
      withdraw();
      letGo();
      unsubscribe();
      unsubscribeRefused();
      releaseHold();
    },
  };
}

/** A sample as the engine imports it; null for an id this build does not ship. */
function sampleSource(id: FoldSampleId): FoldImportSource | null {
  const sample = foldSample(id);
  return sample ? foldSampleSource(sample) : null;
}
