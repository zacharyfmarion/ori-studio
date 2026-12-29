/**
 * A flat step's faces on the paper (Revision 2) for a step captured before
 * they were kept. Every flat capture keeps them now (Zach, 2026-10-06), but a
 * step captured earlier has none, and an enlarged step's frame anchors
 * nothing without them. They are fetched when they are needed — a step
 * becoming an enlarge source, or enlarged (16e) — rather than by refreshing
 * every older step.
 *
 * The faces must be the stored picture's, so they are only taken from a fold
 * that draws that picture again: the link current, and the capture painted as
 * the stored one is with its faces (`paintedAlike`). Anything else changes the
 * picture, which is Refresh's to do ("Refresh step N to anchor the frame to
 * its paper"). Whoever changes no picture and only asks how the paper lies
 * takes the faces of one that shows the same paper (`paperAlike`).
 *
 * The kernel is injected, as `captureStep`'s is: no store here.
 */
import type { HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import {
  drawnInPerspective,
  isEditLink,
  isKnownAnnotation,
  isLockedStep,
  type DiagramStep,
  type DiagramStyle,
} from '../document/diagramDocument';
import { paintedAlike, paperAlike } from '../pictures/storedScene';
import type { SanitizeEnv } from '../upload/svgSanitize';
import { knownCreasesOf } from './captureCreases';
import { captureStep, type CpCaptureRuntime } from './captureFolded';
import type { CaptureLayerOrderResolve } from './captureLayerOrder';
import { linkStatus, refreshKind, type DiagramLinkStatus } from './linkStatus';
import { keepStepHold } from './stepHold';

/**
 * A flat fold whose stored picture has no faces on the paper: captured before
 * they were kept. Refresh keeps them, so it is offered on such a step even
 * while its picture shows its pattern as it is. A fold kept as its
 * see-through development or as a bitmap has no faces to keep, nor has one
 * drawn in perspective, and a step that owns its pattern was never captured
 * without them.
 */
export function lacksPaperFaces(step: DiagramStep): boolean {
  return (
    !isLockedStep(step) &&
    isEditLink(step.source) &&
    step.source.render.mode === 'folded-flat' &&
    !drawnInPerspective(step.source.render) &&
    step.picture?.kind === 'scene' &&
    step.picture.paperFaces === undefined
  );
}

/**
 * A flat fold with an x-ray whose faces on the paper were kept before their
 * creases were (Revision 3, R3-16b B): its windows draw the faces they show
 * with none of their creases. Refresh keeps them, so it is offered on such a
 * step even while its picture shows its pattern as it is. Read off the stored
 * string, which names the field whenever a capture kept them, none or many.
 */
export function lacksXRayCreases(step: DiagramStep): boolean {
  return (
    !isLockedStep(step) &&
    isEditLink(step.source) &&
    step.source.render.mode === 'folded-flat' &&
    step.picture?.kind === 'scene' &&
    step.picture.paperFaces !== undefined &&
    !step.picture.paperFaces.includes('"creases":') &&
    step.annotations.some((mark) => isKnownAnnotation(mark) && mark.kind === 'x-ray')
  );
}

/**
 * What a Refresh of selected steps does for `step` (`refreshKind`): it also
 * takes one whose picture shows its pattern as it is but keeps no faces on
 * the paper, as that step's own Refresh does, since another step's view
 * cannot be copied to it without them. Refresh all leaves it as it is.
 */
export function selectedRefreshKind(
  step: DiagramStep,
  status: DiagramLinkStatus | undefined,
  style: DiagramStyle
): 'refresh' | 'pose' | null {
  return (
    refreshKind(step, status, style) ??
    (status === 'current' && lacksPaperFaces(step) ? 'refresh' : null)
  );
}

export type StepPaperFaces =
  /** The step, its picture with its faces on the paper; as it was, when it had them. */
  | { status: 'faces'; step: DiagramStep }
  /**
   * Nothing to anchor to: not a flat fold's scene (a crease pattern, 3D,
   * simulated, an upload, a see-through development, a bitmap), or a fold the
   * kernel names nowhere on its paper.
   */
  | { status: 'none' }
  /**
   * Its faces cannot be had without changing its picture, so Refresh is the
   * way: the link is not current (`stale`, `missing`, or `unknown` — no
   * pattern to ask, or a sheet index not ready), or the fold draws another
   * picture now (`redrawn`).
   */
  | { status: 'refresh'; why: Exclude<DiagramLinkStatus, 'current'> | 'redrawn' };

export interface StepPaperFacesRequest {
  step: DiagramStep;
  /** The crease pattern as it stands; null when none is open. */
  document: OristudioCpDocumentSnapshot | null;
  /** The sheet index; null while it is not ready. */
  sheets: CpSheetIndex | null;
  /** Every sheet's picked spot: a step held by another face than its sheet's is Refresh's (`stepHold.ts`). */
  heldSpots: readonly HeldSpotEntry[];
  style: DiagramStyle;
  env?: SanitizeEnv;
  /**
   * The host engine, for a step that keeps a layer order: its picture is
   * drawn in that order, so its faces are only had by folding in it (H7).
   * Absent, such a step's faces are Refresh's to get.
   */
  resolveLayerOrder?: CaptureLayerOrderResolve;
  /** Asked only how the paper of the picture lies: the fold may draw other lines on it now. */
  paperOnly?: boolean;
}

/** Older steps' faces, folded again from their pattern: each step with its faces, by id, where it could be given them. */
export type PaperFacesBackfill = (
  steps: readonly DiagramStep[],
  signal?: AbortSignal
) => Promise<ReadonlyMap<string, DiagramStep>>;

/**
 * `step` with its faces on the paper, folded again from its linked pattern
 * when its link is current and the fold draws its stored picture; or why not.
 * Folds nothing for a step that has its faces, or could have none.
 */
export async function stepWithPaperFaces(
  runtime: CpCaptureRuntime,
  {
    step,
    document,
    sheets,
    heldSpots,
    style,
    env,
    resolveLayerOrder,
    paperOnly = false,
  }: StepPaperFacesRequest
): Promise<StepPaperFaces> {
  const { source, picture } = step;
  if (isLockedStep(step) || !isEditLink(source) || source.render.mode !== 'folded-flat')
    return { status: 'none' };
  if (picture?.kind !== 'scene') return { status: 'none' };
  if (picture.paperFaces !== undefined) return { status: 'faces', step };
  if (!document) return { status: 'refresh', why: 'unknown' };
  const link = linkStatus(source, document, sheets, heldSpots);
  if (link !== 'current') return { status: 'refresh', why: link };
  // Its picture is in its record's order: folded in any other, it is another picture.
  if (source.layerOrder !== undefined && !resolveLayerOrder)
    return { status: 'refresh', why: 'redrawn' };
  const result = await captureStep(runtime, {
    document,
    sheets,
    scope: source.scope,
    known: knownCreasesOf(source),
    render: source.render,
    style,
    env,
    // Current, so held as its picture is: a step captured before held faces, from face 1.
    hold: keepStepHold(source),
    heldSpots,
    ...(source.layerOrder !== undefined && resolveLayerOrder
      ? {
          layerOrder: {
            kind: 'record' as const,
            json: source.layerOrder,
            resolve: resolveLayerOrder,
          },
        }
      : {}),
  });
  if (result.status === 'missing' || result.status === 'unknown')
    return { status: 'refresh', why: result.status };
  // Refused, or routed to another folder: not the stored picture.
  if (result.status !== 'captured') return { status: 'refresh', why: 'redrawn' };
  const captured = result.captured.kind === 'picture' ? result.captured.picture : null;
  if (captured?.kind !== 'scene') return { status: 'refresh', why: 'redrawn' };
  const withFaces = { ...picture, paperFaces: captured.paperFaces };
  const alike = paperOnly ? paperAlike : paintedAlike;
  if (!alike(withFaces, captured)) return { status: 'refresh', why: 'redrawn' };
  if (captured.paperFaces === undefined) return { status: 'none' };
  return { status: 'faces', step: { ...step, picture: withFaces } };
}
