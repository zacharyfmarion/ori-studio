/**
 * What it takes to draw a 3D folded figure as a window rather than as a picture
 * in the crease-pattern scene.
 *
 * Pure and React-free: the camera, the appearance and the worker payload.
 * Which figures get a window is the crease-pattern workspace's question
 * (`folded3dWindowFigures.ts` there).
 */

import { fitExtent, type OrbitView, type RenderSettings } from '@treemaker/origami-simulator';
import type { OristudioCpFoldedFigureDisplayStyle } from '../engine/oristudioCpTypes';
import type { Folded3dMeshPayload } from './foldedMeshSource';
import type { PaperStyle } from '../lib/paper/paperStyle';
import { PAPER_STYLE_POLICIES, resolvePaperStyle } from '../lib/paper/paperStyleResolve';
import { clampSimulatorZoom } from './orbit/simulatorOrbit';
import { packFolded3dPositionTexture, type Folded3dMesh } from './folded3dMesh';
import { FOLDED_3D_SILHOUETTE_FACTOR } from './folded3dFrame';
import { UNDETERMINED_FACE_ALPHA, folded3dStylePlan } from './folded3dStyle';
import { DEFAULT_FOLDED_3D_CAMERA, type FoldedFigureCamera } from './folded3dCamera';

/**
 * Zoom that makes the model exactly fill the window it is drawn in.
 *
 * `cameraUniforms` fits a model to `fitExtent`, which is the short edge less 8%
 * on each side — right for a resizable viewport, wrong for a window whose size
 * *is* the model's frame. A figure's frame is `2 · folded3dFrameHalfSide` and
 * the window is sized from it, so the bounding circle's perspective
 * silhouette already touches the edge; leaving the padding in would draw
 * every existing 3D figure about 16% smaller inside the same box, which is a
 * visible change nobody asked for.
 *
 * The silhouette factor divides out for the same reason: `cameraUniforms`
 * fits the sphere's *radius* to the extent, and the frame is the silhouette,
 * so fitting the radius to the whole short edge would draw the model 5%
 * larger than its frame's units say and let its silhouette leave the box.
 *
 * The figure's own zoom multiplies this rather than replacing it, so zoom 1
 * means "fills the window" at any window size.
 *
 * Derived from `fitExtent` rather than from its constant, so it stays exact if
 * the padding is ever retuned.
 */
export function folded3dFrameFillZoom(width: number, height: number): number {
  const shortEdge = Math.min(width, height);
  const extent = fitExtent(width, height);
  return extent > 0 ? shortEdge / extent / FOLDED_3D_SILHOUETTE_FACTOR : 1;
}

/**
 * The figure's viewpoint as the mesh renderer's orbit view.
 *
 * All three fields, including `zoom` — this is the one place a folded figure's
 * zoom is honoured. The frame it is drawn in is the model's bounding sphere and
 * does not move with the eye (`folded3dFrameRadius`), so zooming makes the
 * model bigger *inside* a window of fixed size, and the window's `overflow`
 * crops whatever leaves it. The window's own size is the canvas handles. Those
 * two scales are the split an inline simulation already has between its wheel
 * and its resize handles, and keeping them apart is what stops a zoom from
 * turning into a resize.
 *
 * Clamped to the range the simulator viewport's own wheel clamps to, so a stored
 * camera cannot put a figure somewhere its gestures could not.
 */
export function folded3dWindowView(camera: FoldedFigureCamera | null | undefined): OrbitView {
  const source = camera ?? DEFAULT_FOLDED_3D_CAMERA;
  return {
    yaw: source.yaw,
    pitch: source.pitch,
    zoom: clampSimulatorZoom(source.zoom),
    orient: source.orient,
  };
}

/**
 * How far toward the viewer a crease is pushed, in NDC z.
 *
 * A tie-break and nothing more. A crease is drawn from its own layer's ring, and
 * an opaque figure draws one layer per cell, so the only thing a crease is ever
 * coincident with is **the single face it lies on**. It has to beat zero, not a
 * stack.
 *
 * It does **not** have to clear another plane that meets this one along a fold
 * line, which is the job it kept being handed and kept failing at: a fold line
 * lies in both planes at once, so no epsilon separates them at every camera.
 * That is settled by drawing the planes far-to-near and letting the nearer one's
 * paper cover the farther one's linework — see `folded3dDrawPasses`.
 *
 * So all this has left to beat is the *slope* of its own face across the width of
 * the crease ribbon, which is why it can be this small: `2e-5 · radius` of world
 * depth, still 84 units of a 24-bit depth buffer. On a 16-bit one it is a third
 * of a unit, which is what `Folded3dMeshRuntime.shallowDepthBuffer` reports.
 */
export const FOLDED_3D_CREASE_DEPTH_BIAS = 1e-5;

/**
 * How a 3D figure's paper is drawn, as the settings every renderer takes.
 *
 * Built from the figure's **effective paper style** — the app's display style
 * with the figure's own pins on top (`effectiveObjectPaperStyle`) — through
 * the `folded-3d` policy: paper colours, the edge and aux pens, erode and the
 * light. A 3D figure draws every fold as an edge (D6): its borders and its
 * folds in the edge pen, width included, and a 0° fold in the aux pen when the
 * style shows aux creases (`surfacePaperStyle`).
 *
 * The pens' widths reach the GPU in device pixels through the resolver
 * (`ptToDevicePx`), and the frame shrink below the reference edge is the
 * viewport's to apply (`creaseWidthReferenceEdge`, see `Folded3dWindowLayer`).
 * The light direction is data from the style, shared with the simulator, so
 * the two surfaces are lit from the same place.
 */
export function folded3dWindowRenderSettings(options: {
  style: PaperStyle;
  displayStyle: OristudioCpFoldedFigureDisplayStyle;
  devicePixelRatio: number;
}): RenderSettings {
  const plan = folded3dStylePlan(options.displayStyle);
  return {
    ...resolvePaperStyle(options.style, PAPER_STYLE_POLICIES['folded-3d'], {
      dpr: options.devicePixelRatio,
      // Never painted: the window sits on the crease pattern, and an opaque
      // backdrop reads as a hole punched in the drawing rather than a view onto
      // it. The viewport re-asserts this from `transparentBackground` anyway.
      background: [0, 0, 0],
      backgroundAlpha: 0,
      faceAlpha: plan.faceAlpha,
      colorMode: 'paper',
      strainClip: 0,
      showFaces: plan.fills,
      showEdges: plan.strokes,
    }),
    creaseDepthBias: FOLDED_3D_CREASE_DEPTH_BIAS,
    // A nearer plane's paper has to be able to cover a farther plane's creases
    // where the two meet along a fold line — see `RenderSettings`.
    creaseWritesDepth: false,
  };
}

/** The part of a mesh that drawing it takes. */
export type Folded3dMeshDrawing = Pick<
  Folded3dMesh,
  | 'positions'
  | 'topology'
  | 'center'
  | 'radius'
  | 'sheet'
  | 'skins'
  | 'spatial'
  | 'displacement'
  | 'translucent'
  | 'undetermined'
  | 'faceRuns'
  | 'perspectiveDepth'
>;

/**
 * The mesh in the form the worker takes it, with the buffers to transfer.
 *
 * Every buffer is a **copy**. Transferring the mesh's own arrays would detach
 * them, and the mesh has to survive: an evicted figure reloads from it, and
 * Phase 6's vector export reads the same positions.
 */
export function folded3dMeshPayload(mesh: Folded3dMeshDrawing): {
  payload: Folded3dMeshPayload;
  transferables: ArrayBuffer[];
} {
  const positions = packFolded3dPositionTexture(mesh.positions, mesh.topology.textureDim);
  const faceIndices = mesh.topology.faceIndices.slice();
  const edgeIndices = mesh.topology.edgeIndices.slice();
  const edgeAssignments = mesh.topology.edgeAssignments.slice();
  const auxEnds = mesh.topology.auxEnds?.slice() ?? new Uint8Array(edgeAssignments.length);
  // A skins mesh's faces per run of indices, which its per-face fills split
  // draws by, when it was built for fills (Fold's pane): none otherwise.
  const faceRuns =
    !mesh.spatial && mesh.faceRuns
      ? {
          start: mesh.faceRuns.start.slice().buffer as ArrayBuffer,
          face: mesh.faceRuns.face.slice().buffer as ArrayBuffer,
        }
      : undefined;
  const payload: Folded3dMeshPayload = {
    positions: positions.buffer as ArrayBuffer,
    textureDim: mesh.topology.textureDim,
    vertexCount: Math.floor(mesh.positions.length / 3),
    faceIndices: faceIndices.buffer as ArrayBuffer,
    edgeIndices: edgeIndices.buffer as ArrayBuffer,
    edgeAssignments: edgeAssignments.buffer as ArrayBuffer,
    auxEnds: auxEnds.buffer as ArrayBuffer,
    center: mesh.center,
    radius: mesh.radius,
    sheet: mesh.sheet,
    skins: mesh.skins,
    spatial: mesh.spatial,
    displacement: mesh.displacement
      ? (packFolded3dPositionTexture(mesh.displacement, mesh.topology.textureDim)
          .buffer as ArrayBuffer)
      : undefined,
    translucent: mesh.translucent,
    undetermined: mesh.undetermined,
    undeterminedFaceAlpha: UNDETERMINED_FACE_ALPHA,
    ...(faceRuns ? { faceRuns } : {}),
    ...(mesh.perspectiveDepth ? { perspectiveDepth: true } : {}),
  };
  return {
    payload,
    transferables: [
      payload.positions,
      payload.faceIndices,
      payload.edgeIndices,
      payload.edgeAssignments,
      payload.auxEnds,
      ...(payload.displacement ? [payload.displacement] : []),
      ...(faceRuns ? [faceRuns.start, faceRuns.face] : []),
    ],
  };
}
