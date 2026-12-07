/**
 * Capturing an enlarged step's frame (Revision 2, Z2, Z7, Z8): from the
 * nearest earlier step with an area or a frame, at one moment, onto a step
 * that owns it from then on. Nothing here is a live link: a capture reads the
 * diagram as it is and returns what the step would store, and the step's
 * provenance — the area's id — is only ever read to say where it came from
 * and which steps Update and Update All capture again — and the area as it was
 * then (`areaWas`, review fix 4), which says when the area has changed.
 *
 * Pure: no store. The verbs that store a capture are in `zoomFrames.ts`.
 */
import { PICTURE_REACH, withinReach, type PicturePoint } from '../annotate/annotationModel';
import {
  isKnownAnnotation,
  isLockedStep,
  isPosedSource,
  isTurn,
  showAsOf,
  stepById,
  stepIndex,
  posedRenderOf,
  type DiagramCpRender,
  type DiagramDocument,
  type DiagramLayerSpread,
  type DiagramPosedSource,
  type DiagramShowAs,
  type DiagramStep,
  type DiagramStepZoom,
  type DiagramZoomAreaWas,
  type DiagramZoomEdge,
  type DiagramZoomOutline,
  type DiagramZoomShape,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import {
  anchorPoint,
  defaultAnchor,
  faceAt,
  facePlacement,
  imprintFrame,
  landFrame,
  offSpread,
  paperFacesOf,
  toPicture,
  toScene,
  type StepFaces,
} from './zoomImprint';
import { zoomOutlineOf, zoomShapeOf } from './zoomModel';

/** An enlarged step's stored imprint: the frame on the paper, and the anchor's point there. */
export type ZoomImprint = NonNullable<DiagramStepZoom['imprint']>;

/** Where a capture is taken from: an area drawn on an earlier step, or an earlier enlarged step's frame. */
export type ZoomSource =
  | { step: DiagramStep; area: KnownDiagramAnnotation }
  | { step: DiagramStep; zoom: DiagramStepZoom };

/** A step's enlarge areas, in their order. */
export function zoomAreas(step: DiagramStep): KnownDiagramAnnotation[] {
  return step.annotations.filter(
    (annotation): annotation is KnownDiagramAnnotation =>
      isKnownAnnotation(annotation) && annotation.kind === 'zoom'
  );
}

/**
 * The step a capture onto `stepId` is taken from: the nearest earlier one
 * that holds an area — its first, in its annotations' order — or is enlarged,
 * turns passed and a newer build's locked step passed over. Null when there
 * is none.
 */
export function captureSource(document: DiagramDocument, stepId: string): ZoomSource | null {
  for (let index = stepIndex(document, stepId) - 1; index >= 0; index -= 1) {
    const entry = document.steps[index]!;
    if (isTurn(entry) || isLockedStep(entry)) continue;
    if (entry.zoom) return { step: entry, zoom: entry.zoom };
    const [area] = zoomAreas(entry);
    if (area) return { step: entry, area };
  }
  return null;
}

/**
 * The area with this id and the step it is on: what Update and Update All
 * capture from (Z7, review fix 4), wherever the steps it enlarged now sit. Null when the
 * area is gone, or is on a newer build's locked step.
 */
export function areaSource(document: DiagramDocument, areaId: string): ZoomSource | null {
  for (const entry of document.steps) {
    if (isTurn(entry) || isLockedStep(entry)) continue;
    const area = zoomAreas(entry).find((each) => each.id === areaId);
    if (area) return { step: entry, area };
  }
  return null;
}

/** What a capture takes from its source, besides where the frame lies. */
interface SourceFrame {
  from: string;
  shape: DiagramZoomShape;
  scale?: number;
  edge?: DiagramZoomEdge;
  /** The frame in its step's picture units: on an enlarged step with no picture yet, the one it copied. */
  frame?: DiagramZoomOutline;
  /** A picked anchor, copied by every capture. */
  picked?: PicturePoint;
  /** An enlarged step's stored imprint, for one with no picture to imprint from. */
  imprint?: ZoomImprint;
  /** The area as the frame was captured from it (review fix 4). */
  areaWas?: DiagramZoomAreaWas;
}

/**
 * An area as a capture from it records it (review fix 4): its step, its
 * outline there, a picked anchor, and the Size and Edge the capture copies —
 * what a later hand edit of the area is told by (`areaStatus.ts`), and what
 * tells a Size or Edge set on the step from one it took (`areaRecord.ts`).
 */
export function areaWasOf(stepId: string, area: KnownDiagramAnnotation): DiagramZoomAreaWas {
  return {
    stepId,
    outline: zoomOutlineOf(area),
    ...(area.anchor !== undefined
      ? { anchor: [area.anchor[0], area.anchor[1]] as [number, number] }
      : {}),
    ...(area.scale !== undefined ? { scale: area.scale } : {}),
    ...(area.edge !== undefined ? { edge: area.edge } : {}),
  };
}

function sourceFrame(source: ZoomSource): SourceFrame {
  if ('area' in source) {
    const { area } = source;
    const frame = zoomOutlineOf(area);
    return {
      from: area.id,
      shape: zoomShapeOf(frame),
      frame,
      ...(area.scale !== undefined ? { scale: area.scale } : {}),
      ...(area.edge !== undefined ? { edge: area.edge } : {}),
      ...(area.anchor !== undefined ? { picked: area.anchor } : {}),
      areaWas: areaWasOf(source.step.id, area),
    };
  }
  // Through an enlarged step, the area as that step's frame was captured from it: a step after it is as
  // out of date as it is. One with no record — a file's from before it — passes none on.
  const { zoom } = source;
  return {
    from: zoom.from,
    shape: zoom.shape,
    ...(zoom.frame ? { frame: zoom.frame } : {}),
    ...(zoom.scale !== undefined ? { scale: zoom.scale } : {}),
    ...(zoom.edge !== undefined ? { edge: zoom.edge } : {}),
    ...(zoom.imprint?.picked ? { picked: zoom.imprint.on } : {}),
    ...(zoom.imprint ? { imprint: zoom.imprint } : {}),
    ...(zoom.areaWas ? { areaWas: zoom.areaWas } : {}),
  };
}

/**
 * The anchor of a frame drawn on a step whose faces are `faces` (the frame in
 * scene px, as drawn): a picked point's face, when its paper holds it; else a
 * crease pattern's one face at the frame's centre on the paper; else the
 * default rule's face at its pole. Null with no face to anchor to.
 */
export function anchorOf(
  faces: StepFaces,
  drawn: DiagramZoomOutline,
  picked?: PicturePoint
): { face: number; on: PicturePoint; picked: boolean } | null {
  const pickedFace = picked ? faceAt(faces, picked) : null;
  if (picked && pickedFace !== null)
    return { face: pickedFace, on: [picked[0], picked[1]], picked: true };
  if (faces.kind === 'crease-pattern') {
    const placement = facePlacement(faces, 0);
    return placement
      ? {
          face: 0,
          on: placement.invert(offSpread(faces, drawn.centre)),
          picked: false,
        }
      : null;
  }
  const face = defaultAnchor(faces, drawn);
  const on = face === null ? null : anchorPoint(faces, face);
  return face === null || !on ? null : { face, on, picked: false };
}

/**
 * Steps 1–3 of a capture: a frame on its step (picture units) imprinted on
 * the paper through its anchor face, with the anchor's point. Null when the
 * step has no faces.
 */
export function imprintOn(
  step: DiagramStep,
  frame: DiagramZoomOutline,
  picked?: PicturePoint
): ZoomImprint | null {
  const faces = paperFacesOf(step);
  if (!faces) return null;
  const drawn = toScene(faces, frame);
  const anchor = anchorOf(faces, drawn, picked);
  const imprint = anchor && imprintFrame(faces, anchor.face, drawn);
  if (!anchor || !imprint) return null;
  return {
    ...imprint,
    on: anchor.on,
    ...(anchor.picked ? { picked: true as const } : {}),
  };
}

/**
 * Where a capture's frame is imprinted from on its source step: its frame
 * imprinted afresh through its anchor face, on a step with faces; the imprint
 * it holds, on an enlarged step with no picture yet, whose frame beside it is
 * only what it copied. None on a step whose picture has no faces: its frame,
 * as it shows it, is copied in picture units ("Where faces are missing").
 */
function sourceImprint(step: DiagramStep, taken: SourceFrame): ZoomImprint | undefined {
  if (!step.picture) return taken.imprint;
  return (taken.frame && imprintOn(step, taken.frame, taken.picked)) || undefined;
}

/**
 * How a capture placed its frame: through an anchor face (`face`), through a
 * crease pattern's sheet (`sheet`), copied in picture units (`picture`), or
 * not yet, on a step with no picture (null).
 */
export type ZoomPlaced = 'face' | 'sheet' | 'picture' | null;

/**
 * A frame as a step stores it: its centre within reach, where the file
 * reader takes it as this build's — a frame landed far off its picture, by an
 * anchor far from what it frames, is held at reach's edge as an area is.
 */
export function heldFrame(frame: DiagramZoomOutline): DiagramZoomOutline {
  const centre = withinReach(frame.centre, PICTURE_REACH);
  return centre[0] === frame.centre[0] && centre[1] === frame.centre[1]
    ? frame
    : { ...frame, centre };
}

/**
 * An imprint landed on a step's picture, in its picture units, and how; the
 * frame copied in picture units where the step has no faces, or its paper
 * does not hold the anchor's point. A step with no picture yet keeps the
 * copy, for a first picture the imprint cannot land on.
 */
export function placeOn(
  step: DiagramStep,
  imprint: ZoomImprint | undefined,
  copied: DiagramZoomOutline | undefined
): { frame: DiagramZoomOutline | undefined; placed: ZoomPlaced } {
  if (!step.picture) return { frame: copied, placed: null };
  const faces = paperFacesOf(step);
  const landed = faces && imprint ? landFrame(faces, imprint, imprint.on) : null;
  if (faces && landed)
    return {
      frame: heldFrame(toPicture(faces, landed)),
      placed: faces.kind === 'crease-pattern' ? 'sheet' : 'face',
    };
  return { frame: copied, placed: 'picture' };
}

/** A capture: what the step would store, how its frame was placed, and its anchor. */
export interface ZoomCaptured {
  zoom: DiagramStepZoom;
  placed: ZoomPlaced;
  anchor: 'auto' | 'picked' | 'none';
}

/**
 * The frame a step would get if it were enlarged now (Z2): captured from
 * `source` — {@link captureSource} unless said, the nearest earlier step with
 * an area or a frame — imprinted on the paper through its anchor face there,
 * landed through the face of this step's paper that holds the anchor's point,
 * then onto its spread; with the source's shape, Size, Edge, a picked anchor,
 * and its provenance: an area's id, or an enlarged step's own. A step with no
 * picture yet keeps the imprint for its first picture to land, and the frame
 * copied for one it cannot land on; where either step has no faces, the frame
 * is copied in picture units. Null for a step that is gone, locked, or the
 * source itself, or has nothing to capture from.
 */
export function capture(
  document: DiagramDocument,
  stepId: string,
  source: ZoomSource | null = captureSource(document, stepId)
): ZoomCaptured | null {
  const step = stepById(document, stepId);
  if (!step || isLockedStep(step) || !source || source.step.id === stepId) return null;
  const taken = sourceFrame(source);
  const imprint = sourceImprint(source.step, taken);
  const { frame, placed } = placeOn(step, imprint, taken.frame);
  const zoom: DiagramStepZoom = {
    from: taken.from,
    shape: taken.shape,
    ...(frame ? { frame } : {}),
    ...(imprint ? { imprint } : {}),
    ...(taken.scale !== undefined ? { scale: taken.scale } : {}),
    ...(taken.edge !== undefined ? { edge: taken.edge } : {}),
    ...(taken.areaWas ? { areaWas: taken.areaWas } : {}),
  };
  const anchor =
    placed === 'face' || placed === 'sheet' ? (imprint?.picked ? 'picked' : 'auto') : 'none';
  return { zoom, placed, anchor };
}

/**
 * The steps enlarged from an area, which Update and Update All capture again
 * (Z7, review fix 4): every step
 * with its provenance, wherever it sits now, in the diagram's order.
 */
export function stepsFrom(document: DiagramDocument, areaId: string): string[] {
  return document.steps
    .filter((entry) => !isTurn(entry) && entry.zoom?.from === areaId)
    .map((entry) => entry.id);
}

/**
 * What a new empty step starts with (Z2, "yeah sounds right"): enlarged,
 * captured at creation, when the step before it — turns passed — is
 * enlarged. It keeps the imprint for its first picture to land, and the frame
 * copied in picture units for a first picture with no faces (`placed` null
 * until then); a first picture of another type than its run starts it whole
 * (review fix 3). Null otherwise.
 */
export function seededCapture(document: DiagramDocument, stepId: string): ZoomCaptured | null {
  const source = seedSource(document, stepId);
  return source && capture(document, stepId, source);
}

/** Where {@link seededCapture} captures from: the nearest earlier source, when the step before, turns passed, is enlarged. */
export function seedSource(document: DiagramDocument, stepId: string): ZoomSource | null {
  for (let index = stepIndex(document, stepId) - 1; index >= 0; index -= 1) {
    const entry = document.steps[index]!;
    if (isTurn(entry)) continue;
    // A newer build's step shows its frame, but is no run this build continues.
    return entry.zoom && !isLockedStep(entry) ? captureSource(document, stepId) : null;
  }
  return null;
}

/** What a new step starts with: {@link seededCapture}'s frame. */
export function seededZoom(document: DiagramDocument, stepId: string): DiagramStepZoom | null {
  return seededCapture(document, stepId)?.zoom ?? null;
}

/**
 * Where a step's frame comes from, for its run (review fix 3): the source it
 * is captured from ({@link captureSource}), past enlarged steps with no
 * picture yet — an empty step seeded before it, whose frame only passes on
 * the one it copied — to an enlarged step with a picture, whose run the step
 * continues, or to an area, where its run starts. Null when there is none.
 */
function runOrigin(document: DiagramDocument, stepId: string): ZoomSource | null {
  let source = captureSource(document, stepId);
  // Each step's capture source is earlier than it: this walks back, and ends.
  while (source && 'zoom' in source && !source.step.picture)
    source = captureSource(document, source.step.id);
  return source;
}

/**
 * The step whose run of enlarged steps a step continues, or would continue
 * (review fix 3): the enlarged step with a picture its frame comes from
 * ({@link runOrigin}). Null for a step that starts a run — its frame is
 * captured from an area, directly or past empty enlarged steps, so the run
 * shows no picture yet — or has nothing to be enlarged from.
 */
export function runSource(document: DiagramDocument, stepId: string): DiagramStep | null {
  const origin = runOrigin(document, stepId);
  return origin && 'zoom' in origin ? origin.step : null;
}

/**
 * The run's picture type (review fix 3): the way its source
 * ({@link runSource}) shows its pattern — Crease Pattern, Folded or
 * Simulated. Only a step linked that way continues the run enlarged
 * (`landSeededFrame`). Null when the source is not a linked pattern — an
 * upload, a References card — and when the step continues no run.
 */
export function runShowAs(document: DiagramDocument, stepId: string): DiagramShowAs | null {
  const source = runSource(document, stepId)?.source;
  return source?.kind === 'cp' ? showAsOf(source.render) : null;
}

/** An enlarged step's first pose ({@link firstLinkPose}), and the source of the step it is taken from. */
export interface FirstLinkPose {
  readonly render: DiagramCpRender;
  /** The step its frame comes from: the run's source, or the step its area is on. */
  readonly from: DiagramPosedSource;
}

/**
 * The pose an enlarged step's first link starts in (16h), linked shown as
 * `way`: the turn of the step its frame comes from ({@link runOrigin}) — the
 * run's source, or the step its area is on for a step that starts a run — so
 * what its frame shows of the paper faces the way it does there: the
 * source's rotation, which holds an Upright, and, from a flat fold, the side
 * it shows, or from a crease pattern its side and whether it is turned over
 * (Flip creases); a flat fold starts with `spread`, as every new flat pose does. A
 * step whose frame was captured before it had a pattern would otherwise start
 * at no turn, and its head point elsewhere. A step that continues a run but
 * is linked another way starts whole (review fix 3), and so at no turn, as a
 * whole step's first link always does. A step that starts a run keeps its
 * frame however it is linked, and its link takes this turn to its own way
 * (`renderToShowAs`). With the pose, the source it is taken from, whose
 * held face the turn belongs to (`linkDiagramStep`). Null for a step linked
 * already, one not enlarged, one continuing a run linked another way, or one
 * whose source is not a linked crease pattern or flat fold.
 */
export function firstLinkPose(
  document: DiagramDocument,
  stepId: string,
  way: DiagramShowAs,
  spread?: DiagramLayerSpread
): FirstLinkPose | null {
  const step = stepById(document, stepId);
  // A Fold step's pose is a linked pattern's (`posedRenderOf`): either starts the run's turn.
  if (!step?.zoom || posedRenderOf(step.source)) return null;
  const origin = runOrigin(document, stepId);
  const from = origin?.step.source;
  if (!origin || !isPosedSource(from)) return null;
  const { render } = from;
  if ('zoom' in origin && showAsOf(render) !== way) return null;
  switch (render.mode) {
    case 'crease-pattern':
      // Its side and Flip creases too: a pattern turned over faces the other way.
      return { render, from };
    case 'folded-flat':
      return {
        render: {
          mode: 'folded-flat',
          side: render.side,
          rotationDeg: render.rotationDeg,
          foldCase: 1,
          ...(spread ? { spread } : {}),
        },
        from,
      };
    case 'folded-3d':
    case 'simulated':
    case 'defox':
      return null;
  }
}
