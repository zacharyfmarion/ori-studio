/**
 * A flat fold's Layer order source, and a fold in a chosen order, for every
 * host that folds through the CP kernel's runtime (`CpFoldRuntime`) rather
 * than holding an Edit figure: the Diagram's capture and Pose (rows H7, H8),
 * and the crease-pattern export and share card
 * (`implementation-plans/spread-and-layer-order-in-edit-export-share.md`).
 * Moved here from the Diagram's capture (`diagram/capture/captureLayerOrder.ts`),
 * which binds its step's paper frame; the export binds Edit's, the crease
 * pattern's own coordinates.
 *
 * - **The source** is read from the fold the host made, before it is freed,
 *   never re-derived from the document: the dialog's faces are then the
 *   host's, one for one (approach 2).
 * - **A chosen order** is folded again with its relations, into a new figure
 *   (`fold_with_order`), never a change to a fold the host already holds; a
 *   kernel that cannot draw it refuses with no figure (approach 4).
 * - **A chosen order held anew**, after the dialog's Hold still pin moved the
 *   face it holds, is folded from that face (`foldAppliedOrderHeldAt`).
 *
 * Store-free and React-free: the kernel is injected.
 */
import { relationsHeldBy } from '../../cp-workspace/held/heldOrder';
import type {
  OristudioCpFoldedFigureModel,
  OristudioCpFoldedPaperScene,
  OristudioCpFoldSource,
} from '../../engine/oristudioCpTypes';
import type { LayerOrderLossCause } from '../../layer-order/host/hostEngineGateway';
import { withLayerOrderAttention } from '../../layer-order/host/layerOrderResolution';
import { openFold, type CpFoldRuntime, type FoldedFigureState } from '../cpFoldRuntime';
import type { Point } from '../geometry';
import {
  encodeLayerOrderRecord,
  type LayerOrderAttention,
  type LayerOrderRecord,
} from './layerOrderRecord';
import type { LayerOrderApplied, LayerOrderSource } from './layerOrderRequest';
import { kernelFoldSourceOf, layerOrderSourceOf } from './layerOrderSource';
import { layerOrderRecordFromSource, type PaperFrame } from './paperFrame';

/** A record as a host holds it: read, and as it saves it. */
export interface HeldLayerOrder {
  readonly record: LayerOrderRecord;
  readonly json: string;
}

/** The record a host keeps, encoded once; a record past the budget is no answer a host can keep. */
export function keptLayerOrder(record: LayerOrderRecord): HeldLayerOrder {
  const encoded = encodeLayerOrderRecord(record);
  if (!encoded.ok) throw new Error(`The step's layer order cannot be saved (${encoded.reason})`);
  return { record, json: encoded.json };
}

/** `layerOrder` with its summary set (or cleared, for null), as its holder keeps it. */
export function flaggedLayerOrder(
  layerOrder: HeldLayerOrder,
  attention: LayerOrderAttention | null
): HeldLayerOrder {
  return keptLayerOrder(withLayerOrderAttention(layerOrder.record, attention));
}

/**
 * Where a host keeps its record's points (`paperFrame.ts`), for a fold it
 * just read: from the fold's paper scene, or from the creases the kernel
 * folded when it drew no paper scene of it.
 */
export type PaperFrameOf = (
  paper: OristudioCpFoldedPaperScene | null,
  kernel: OristudioCpFoldSource
) => PaperFrame;

/** What a fold was made from, as the host engine and the dialog take it. */
export interface FoldSource {
  readonly source: LayerOrderSource;
  /** The host's paper frame, for its record's points. */
  readonly frame: PaperFrame;
  /** The kernel's paper scene of the fold, in the order asked for; null for one it drew none of. */
  readonly scene: OristudioCpFoldedPaperScene | null;
}

/** Which fold of some creases a host reads: the face it holds still, and the kernel's layer order it shows. */
export interface FoldAt {
  /** The face held still, from 1, as the host resolved it (`heldStartingFace`). */
  readonly startingFace: number;
  /** The kernel's layer order the host shows, 1-based; the first when left out. */
  readonly foldCase?: number;
}

/**
 * Fold creases as a capture does — from the face `at` holds still, stepped
 * to its `foldCase`, the kernel's layer order the host shows, when that is
 * past the first — read what the fold was made from and the paper it lies on
 * ({@link heldFoldSource}), and free it. A fold's source is the same at every
 * case; its scene is the case's.
 */
export async function stepFoldSource(
  runtime: CpFoldRuntime,
  lineIds: readonly number[],
  model: OristudioCpFoldedFigureModel,
  frameOf: PaperFrameOf,
  { startingFace, foldCase = 1 }: FoldAt
): Promise<FoldSource> {
  if (!runtime.source) throw new Error('This crease kernel cannot say what a fold was made from');
  const folded = await openFold(runtime, [...lineIds], model, startingFace);
  try {
    if (foldCase > 1) await runtime.foldToCase(folded.handle, foldCase);
    return await heldFoldSource(runtime, folded.handle, model, frameOf);
  } finally {
    await runtime.free(folded.handle);
  }
}

/**
 * What a flat fold someone holds was made from, and the paper it lies on, as
 * it stands — Pose's held fold (H8), in the kernel's order at its case or in a
 * record's (`fold_with_order` folds exactly the source it is given, so its
 * source is the plain fold's). `model` is the one it was folded or last set
 * with; `scene`, its paper scene when the holder has read it already.
 */
export async function heldFoldSource(
  runtime: CpFoldRuntime,
  handle: number,
  model: OristudioCpFoldedFigureModel,
  frameOf: PaperFrameOf,
  scene?: OristudioCpFoldedPaperScene | null
): Promise<FoldSource> {
  if (!runtime.source) throw new Error('This crease kernel cannot say what a fold was made from');
  const kernel = await runtime.source(handle);
  const paper = scene === undefined ? await runtime.paperScene(handle) : scene;
  return { source: layerOrderSourceOf(kernel, model), frame: frameOf(paper, kernel), scene: paper };
}

/** Why a record's order was not drawn: the host engine's answer, or the kernel refusing to draw it. */
export type LayerOrderKeptOutcome = 'clash' | 'timed_out' | 'refused';

/** A fold in a record's order, or why the host keeps its picture. */
export type LayerOrderShown =
  /**
   * Drawn: the new figure, which the caller owns and frees; the record of
   * the order it shows (the host engine's save of it), and its summary.
   */
  | {
      readonly kind: 'shown';
      readonly state: FoldedFigureState;
      readonly layerOrder: HeldLayerOrder;
      readonly attention: LayerOrderAttention | null;
    }
  /** Not drawn (D10): the host keeps its picture, and this record, flagged. */
  | {
      readonly kind: 'kept';
      readonly layerOrder: HeldLayerOrder;
      readonly attention: LayerOrderAttention;
      readonly outcome: LayerOrderKeptOutcome;
    }
  /**
   * The host engine was not there to answer — offline, or it crashed. Nothing
   * was checked, so nothing is kept: the host stays as it was, its record
   * unflagged. `cause` is the host engine's, `load` when the browser did not
   * load it (`isLayerOrderLoadFailure`).
   */
  | { readonly kind: 'lost'; readonly cause: LayerOrderLossCause }
  /** A Stop: nothing to keep. */
  | { readonly kind: 'cancelled' };

/** An applied order, folded or not: what a fold with no host engine to ask comes to. */
export type AppliedOrderShown = Exclude<LayerOrderShown, { kind: 'lost' | 'cancelled' }>;

/**
 * Fold an order the dialog applied, or the host engine restored, into a new
 * figure: `applied.relations` on `applied.source`, exactly what was analysed.
 * Its record is kept in the host's frame, with the summary it came with —
 * encoded first, so a record that cannot be saved never leaves a figure
 * behind. A kernel that cannot draw the order refuses (a typed refusal, no
 * figure): `kept`, the record flagged with every constraint, which a restore
 * keeps and the dialog's Apply does not.
 */
export async function foldAppliedOrder(
  runtime: CpFoldRuntime,
  applied: LayerOrderApplied,
  model: OristudioCpFoldedFigureModel,
  frame: PaperFrame
): Promise<AppliedOrderShown> {
  if (!runtime.foldWithOrder) throw new Error('This crease kernel cannot fold a given layer order');
  const layerOrder = keptLayerOrder(layerOrderRecordFromSource(applied.record, frame));
  const folded = await runtime.foldWithOrder(
    kernelFoldSourceOf(applied.source),
    applied.relations,
    model
  );
  if (folded.status === 'refused') {
    const attention: LayerOrderAttention = {
      reason: 'unresolved',
      count: applied.record.constraints.length,
    };
    return {
      kind: 'kept',
      layerOrder: flaggedLayerOrder(layerOrder, attention),
      attention,
      outcome: 'refused',
    };
  }
  const { status: _folded, ...state } = folded;
  return { kind: 'shown', state, layerOrder, attention: applied.record.attention ?? null };
}

/** Where the dialog's Hold still pin moved a fold's hold: a spot inside the face picked, in the crease pattern's coordinates. */
export interface AppliedHold {
  readonly spot: Point;
  /** The face picked, as the kernel numbers the applied source's faces (from 1): the face the spot must hold. */
  readonly startingFaceId: number;
}

/** An applied order whose creases the kernel could not hold by the spot picked: nothing was folded. */
export interface AppliedOrderUnheld {
  readonly kind: 'unheld';
}

const UNHELD: AppliedOrderUnheld = Object.freeze({ kind: 'unheld' });

/**
 * Fold an order the dialog applied after its Hold still pin moved the face
 * the fold holds (`implementation-plans/hold-still-face.md`, P5):
 * `applied.source` held by the face under `held.spot` through the kernel
 * (`fold_source_held_at`, which recomputes the digest), its relations each
 * swapped when that face lies across the paper from the source's own — the
 * kernel's `other_side`, as Edit lands a pin, never the dialog's guess —
 * then folded and kept as {@link foldAppliedOrder} folds any applied order.
 * The order on screen is kept (D6). Its record goes through `frame` as it
 * came: a record names faces by points on the paper and pairs by FOLD's
 * paper-relative signs, so it reads the same from any face. `unheld` when
 * the runtime cannot hold a source anew, the kernel traces no faces under
 * the spot, or it holds the spot by another face than `held.startingFaceId`
 * (a sliver whose middle lies within the kernel's tolerance of an edge
 * resolves to a neighbour): nothing was folded.
 */
export async function foldAppliedOrderHeldAt(
  runtime: CpFoldRuntime,
  applied: LayerOrderApplied,
  model: OristudioCpFoldedFigureModel,
  frame: PaperFrame,
  held: AppliedHold
): Promise<AppliedOrderShown | AppliedOrderUnheld> {
  const pinned = await runtime.holdSourceAt?.(kernelFoldSourceOf(applied.source), held.spot);
  // Only the face the dialog held and showed, never one beside it.
  if (!pinned || pinned.source.starting_face_id !== held.startingFaceId) return UNHELD;
  return foldAppliedOrder(
    runtime,
    {
      record: applied.record,
      relations: relationsHeldBy(applied.relations, pinned.other_side),
      source: layerOrderSourceOf(pinned.source, applied.source.model),
    },
    model,
    frame
  );
}
