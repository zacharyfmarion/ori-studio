/**
 * A linked step's flat fold in the kernel's own layer order, held as its
 * capture's plan says (`stepHold.ts`;
 * `implementation-plans/hold-still-face.md`, D6 and build decision 11).
 *
 * Folded from the face the step holds, at its case, as a capture always
 * folded it — unless the capture moves the step to another face (its sheet's
 * spot was picked, or reset, since it was captured). Then the order it shows
 * is kept, as Edit keeps a figure's (`cp-workspace/held/heldOrder.ts`): the
 * kernel numbers its enumeration from the face it holds, and a fold from
 * scratch from a face across the paper shows another order (the kabuto: 14
 * of 22 spots). So the step is folded the way its picture was, read, held by
 * the new face through the kernel (`fold_source_held_at`, which recomputes the
 * digest), and folded again seeded with that order, every pair swapped when
 * the new face lies across the paper. A step whose fold may have another
 * order gets a record of no constraints of the one it shows, made exactly by
 * the host engine, so a later Refresh, Pose and its pager keep it. Never a
 * picture whose order nothing folds again: when that record cannot be made,
 * the move is refused, and the step keeps its picture and its face, out of
 * date ({@link HeldFlatRefusal}).
 *
 * A step with a record needs none of this: its record names faces by points
 * on the paper and pairs by FOLD's paper-relative signs, so it is restored
 * the same from any face (`captureLayerOrder.ts`).
 *
 * Store-free and React-free: the kernel and the host engine are injected.
 */
import type {
  OristudioCpFoldedFigureModel,
  OristudioCpFoldedPaperScene,
  OristudioCpFoldSource,
} from '../../engine/oristudioCpTypes';
import {
  relationsHeldBy,
  sameRelations,
  shownOrderRecord,
} from '../../cp-workspace/held/heldOrder';
import { layerOrderSceneRelations } from '../../layer-order/engine/layerOrderSceneRelations';
import type { LayerOrderLossCause } from '../../layer-order/host/layerOrderResolution';
import {
  hasFoldedLayerOrder,
  heldStartingFace,
  openFold,
  type CpFoldRuntime,
  type FoldHold,
  type FoldedFigureState,
} from '../../lib/cpFoldRuntime';
import { keptLayerOrder } from '../../lib/layerOrder/layerOrderFold';
import type { LayerOrderRecord } from '../../lib/layerOrder/layerOrderRecord';
import { layerOrderRecordFromSource } from '../../lib/layerOrder/paperFrame';
import { layerOrderSourceOf } from '../../lib/layerOrder/layerOrderSource';
import {
  diagramLayerOrderFrame,
  type CaptureLayerOrderResolve,
  type StepLayerOrder,
} from './captureLayerOrder';
import type { StepFoldPlan } from './stepHold';

/** A step's flat fold, held: the figure the caller reads and frees, where it stands, and a record a re-hold made. */
export interface HeldFlatFold {
  readonly kind: 'folded';
  readonly handle: number;
  readonly state: Omit<FoldedFigureState, 'handle'>;
  /** The kernel's layer order the step's render records. */
  readonly foldCase: number;
  /** A record of no constraints of the order a re-hold kept; null for none. */
  readonly layerOrder: StepLayerOrder | null;
}

/** The host engine, for a re-held fold's record of the order it shows; absent, none can be made. */
export interface ReheldOrderEngine {
  readonly resolve: CaptureLayerOrderResolve;
  readonly stop?: AbortSignal;
}

/**
 * Why a fold moved to another face was not drawn. Nothing is: the step keeps
 * its picture and its face, and stays out of date.
 *
 * - `refused`: the kernel would not fold the order kept, which a fold of the
 *   same creases showed.
 * - `unrecorded`: the fold may show another order, and no record of the one
 *   kept could be made (the engine showed another, the record would be past
 *   what a step can save, or there was no engine to ask). Drawn without one,
 *   nothing would fold it again: Pose, the step's Layer order dialog and a
 *   later capture fold the new face's own.
 * - `lost`: the host engine was not there to make that record.
 * - `stopped`: a Stop, while it was being made.
 */
export type HeldFlatRefusal =
  | { readonly kind: 'refused' }
  | { readonly kind: 'unrecorded' }
  | { readonly kind: 'lost'; readonly cause: LayerOrderLossCause }
  | { readonly kind: 'stopped' };

/**
 * The flat fold of `lineIds` a capture draws under `plan`, at `foldCase`
 * (past the last found, the last), with any record a move to another face
 * made of the order it kept; or why that move was not drawn
 * ({@link HeldFlatRefusal}).
 */
export async function foldHeldFlat(
  runtime: CpFoldRuntime,
  plan: Pick<StepFoldPlan, 'now' | 'was'>,
  lineIds: readonly number[],
  model: OristudioCpFoldedFigureModel,
  foldCase: number,
  engine?: ReheldOrderEngine
): Promise<HeldFlatFold | HeldFlatRefusal> {
  const face = await heldStartingFace(runtime, lineIds, plan.now);
  const was = plan.was ? await heldStartingFace(runtime, lineIds, plan.was) : null;
  if (was === null || was === face) return foldAtCase(runtime, lineIds, model, face, foldCase);
  // The order the step's picture shows, folded from the face it was held by.
  const before = await foldAtCase(runtime, lineIds, model, was, foldCase);
  let kept: KeptOrder | null;
  try {
    kept = await keptOrder(runtime, before, model, plan.now, engine);
  } finally {
    await runtime.free(before.handle);
  }
  // No order to keep (a see-through fold), or no kernel to keep it with: the new face's own.
  if (!kept || !runtime.foldWithOrder) return foldAtCase(runtime, lineIds, model, face, foldCase);
  const { record } = kept;
  // Never a picture whose order nothing folds again: one of several, with no record of it, is not drawn.
  if (record && record.kind !== 'kept') return record;
  const folded = await runtime.foldWithOrder(kept.source, kept.relations, model);
  if (folded.status === 'refused') return { kind: 'refused' };
  const { status: _folded, handle, ...state } = folded;
  return {
    kind: 'folded',
    handle,
    state,
    // Its order is the record's, or the only one there is: the first of the new face's own.
    foldCase: record ? Math.max(1, state.currentCase ?? 1) : 1,
    layerOrder: record?.layerOrder ?? null,
  };
}

/** A fold of `lineIds` from `face`, stepped to `foldCase` when that is past the first; the caller frees it. */
async function foldAtCase(
  runtime: CpFoldRuntime,
  lineIds: readonly number[],
  model: OristudioCpFoldedFigureModel,
  face: number,
  foldCase: number
): Promise<HeldFlatFold> {
  const folded = await openFold(runtime, [...lineIds], model, face);
  try {
    if (foldCase <= 1)
      return {
        kind: 'folded',
        handle: folded.handle,
        state: folded,
        foldCase: 1,
        layerOrder: null,
      };
    const state = await runtime.foldToCase(folded.handle, foldCase);
    return {
      kind: 'folded',
      handle: folded.handle,
      state,
      foldCase: Math.max(1, Math.min(foldCase, state.discoveredCases)),
      layerOrder: null,
    };
  } catch (error) {
    await runtime.free(folded.handle);
    throw error;
  }
}

/** The order a fold shows, as a fold held by another face takes it. */
interface KeptOrder {
  /** The fold's source held by the new face, digest and all. */
  readonly source: OristudioCpFoldSource;
  /** Its order, from the new face's front (`LayerOrderApplied.relations`). */
  readonly relations: Uint32Array;
  /** The record of it a fold that may show another order needs, or why none was made; null for one that needs none. */
  readonly record: ShownOrder | null;
}

/** A record of no constraints of the order a re-held fold shows, or why none was made. */
type ShownOrder =
  | { readonly kind: 'kept'; readonly layerOrder: StepLayerOrder }
  | Exclude<HeldFlatRefusal, { readonly kind: 'refused' }>;

const UNRECORDED: ShownOrder = Object.freeze({ kind: 'unrecorded' });

/**
 * The order `before` shows, carried onto its creases held by the face under
 * `now`: null for a fold with no layer order to keep, or a hold by a face
 * number, which no source is held by.
 */
async function keptOrder(
  runtime: CpFoldRuntime,
  before: HeldFlatFold,
  model: OristudioCpFoldedFigureModel,
  now: FoldHold,
  engine: ReheldOrderEngine | undefined
): Promise<KeptOrder | null> {
  if (
    now.kind !== 'spot' ||
    !runtime.source ||
    !runtime.holdSourceAt ||
    !hasFoldedLayerOrder(before.state)
  )
    return null;
  const scene = await runtime.paperScene(before.handle);
  if (!scene || scene.faces.length === 0) return null;
  const held = await runtime.holdSourceAt(await runtime.source(before.handle), now.spot);
  if (!held) return null;
  // Written from the old face's front: read from the new one, across the paper, every pair turns over.
  const relations = relationsHeldBy(layerOrderSceneRelations(scene), held.other_side);
  // Nothing stacked, or the only order there is: any fold of these creases shows it.
  const needsRecord = relations.length > 0 && mayHaveOtherOrders(before.state);
  const record = !needsRecord
    ? null
    : engine
      ? await shownOrderOn(held.source, model, scene, relations, engine)
      : UNRECORDED;
  return { source: held.source, relations, record };
}

/** Whether a fold's search may find another order than the one shown: not when it proved that one the only one. */
function mayHaveOtherOrders(
  state: Pick<FoldedFigureState, 'discoveredCases' | 'hasNext'>
): boolean {
  return !(state.discoveredCases <= 1 && state.hasNext === false);
}

/**
 * A record of no constraints of the order `scene` shows (`shownOrderRecord`),
 * restored by the host engine on the re-held `source` and kept in the step's
 * frame — only when the engine shows exactly the order `relations` seed, as
 * Edit keeps one for a figure. Otherwise why there is none: the step then
 * keeps the picture it has rather than another order, or one nothing folds
 * again.
 */
async function shownOrderOn(
  source: OristudioCpFoldSource,
  model: OristudioCpFoldedFigureModel,
  scene: OristudioCpFoldedPaperScene,
  relations: Uint32Array,
  { resolve, stop }: ReheldOrderEngine
): Promise<ShownOrder> {
  // Its points are in the crease pattern's coordinates, as the engine takes them.
  const seed = shownOrderRecord(scene);
  if (!seed) return UNRECORDED;
  const resolution = await resolve(layerOrderSourceOf(source, model), seed, stop);
  if (resolution.outcome === 'cancelled') return { kind: 'stopped' };
  if (resolution.outcome === 'lost') return { kind: 'lost', cause: resolution.cause };
  if (resolution.outcome !== 'applied' || !sameRelations(resolution.applied.relations, relations))
    return UNRECORDED;
  const layerOrder = encodedOrNull(
    layerOrderRecordFromSource(resolution.record, diagramLayerOrderFrame(scene))
  );
  return layerOrder ? { kind: 'kept', layerOrder } : UNRECORDED;
}

/** A record as the step keeps it; null for one past the budget a step can save, which it then does without. */
function encodedOrNull(record: LayerOrderRecord): StepLayerOrder | null {
  try {
    return keptLayerOrder(record);
  } catch {
    return null;
  }
}
