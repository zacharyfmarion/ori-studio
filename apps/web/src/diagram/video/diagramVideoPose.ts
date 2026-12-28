/**
 * Where a step of the diagram is seen from in a video (`FoldVideoPose`): the
 * camera its own picture was drawn with, the plane that picture lies in, and
 * the outline it is seen through when it is zoomed.
 */
import {
  cameraUniforms,
  multiplyMat3,
  transposeMat3,
  viewRotationFor,
  type Mat3,
} from '@treemaker/origami-simulator';
import { boundsOf } from '../../fold/canvas/foldCanvasGeometry';
import {
  foldHomeRotation,
  foldKernelFrame,
  kernelToModel,
} from '../../fold/canvas/placed/foldPlacedCamera';
import {
  isPlacedFoldScene,
  type FoldPlacedScene,
  type FoldStateScene,
} from '../../fold/engine/foldEngineWire';
import type { FoldVideoPose, FoldVideoSides, FoldVideoWindow } from '../../fold/video/foldVideo';
import type { Point } from '../../lib/geometry';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../paper3d/folded3dFrame';
import { modelCentroid, modelRadius } from '../../paper3d/folded3dModelReader';
import { folded3dWindowView } from '../../paper3d/folded3dWindow';
import { applyMat3, FACE_ON, IDENTITY, type Vec3 } from '../../paper3d/roomCamera';
import { CAPTURE_PX_PER_UNIT } from '../capture/captureGeometry';
import {
  creasesFlipped,
  drawnInPerspective,
  posedRenderOf,
  type DiagramCpRender,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import { PATTERN_PER_SHEET_UNIT } from '../fold/foldStepPicture';
import { stepPictureSource, type StepPictureSource } from '../pictures/paintDiagramStep';
import { stepPictureFrame } from '../pictures/pictureFrame';
import { storedScene } from '../pictures/storedScene';
import type { PictureOnPaper } from '../recognise/pictureOnPaper';
import { paperSilhouette } from '../zoom/zoomEdge';
import { zoomCornerRadius, zoomEdgeOf } from '../zoom/zoomModel';
import { viewOfStep } from '../zoom/stepView';
import { pictureUnitIn } from './diagramVideoPicturePlane';

/** How large a captured picture draws a unit of the sheet, but where its own camera zooms. */
const SHEET_PX = PATTERN_PER_SHEET_UNIT * CAPTURE_PX_PER_UNIT;
/** How far off a flat fold in perspective is seen from, as a `radius`: this share of its box's diagonal (`perspectiveDrawing`). */
const PERSPECTIVE_REACH = 0.6;
/** The longer side of the paper in a capture kept as a bitmap: 80 mm at 300 dpi (`diagramCapture.ts`). */
const BITMAP_PAPER_PX = (80 / 25.4) * 300;
/** The kernel's frame to the one its cameras turn (`toSimBasis`). */
const SIM_BASIS: Mat3 = [1, 0, 0, 0, 0, 1, 0, -1, 0];

type Assets = DiagramDocument['assets'];

/** The camera a picture was drawn with, as a pose has it. */
interface PictureCamera extends Pick<FoldVideoPose, 'rotation' | 'origin' | 'radius'> {
  /** How many of the picture's px one of the paper's units is, at `origin`. */
  pxPerUnit: number;
}

/** Straight on, as a picture is seen that the video has no paper for. */
const STRAIGHT_ON: PictureCamera = {
  rotation: IDENTITY,
  origin: [0, 0, 0],
  radius: null,
  pxPerUnit: SHEET_PX,
};

/** The paper a picture was made of, as the engine has it. */
interface PicturedPaper {
  scene: FoldStateScene;
  /** Where the picture lies on it, for one made from a crease pattern. One from Fold was made from the scene itself. */
  picture?: PictureOnPaper;
}

/**
 * `shown` is null where the video has only a step's picture, not its paper. The
 * pose is null for a step with no picture at all.
 */
export function diagramVideoPose(
  step: DiagramStep,
  assets: Assets,
  shown: PicturedPaper | null
): FoldVideoPose | null {
  const source = stepPictureSource(step, assets);
  const camera = shown ? cameraOf(shown, posedRenderOf(step.source)) : STRAIGHT_ON;
  const box =
    source &&
    (capturedBox(source, camera, shown && shown.scene) ??
      uncapturedBox(stepPictureFrame(step, assets)));
  if (!box) return null;
  const { rotation, origin, radius } = camera;
  return { rotation, origin, radius, box, window: windowOf(step, assets, box) };
}

/** The pose of the symbol a turn is drawn as: straight on, the square it is drawn in one unit wide. */
export function diagramVideoTurnPose(): FoldVideoPose {
  const { rotation, origin, radius } = STRAIGHT_ON;
  return { rotation, origin, radius, box: uncapturedBox({ width: 1, height: 1 })!, window: null };
}

// ---------------------------------------------------------------------------
// The camera

function cameraOf(
  { scene, picture }: PicturedPaper,
  render: DiagramCpRender | null
): PictureCamera {
  if (picture) return { ...picture, radius: null };
  if (render?.mode === 'folded-3d' && isPlacedFoldScene(scene)) {
    return camera3d(scene, render.camera);
  }
  const flat = flatCamera(scene, render);
  if (render?.mode === 'folded-flat' && render.presentation && drawnInPerspective(render)) {
    return perspectiveCamera(scene, flat, render.presentation.camera);
  }
  return flat;
}

/** A 3D picture's, whose side is in the camera it keeps. */
function camera3d({ spatial }: FoldPlacedScene, camera: FoldedFigureCamera): PictureCamera {
  const view = folded3dWindowView(camera);
  const kernel = foldKernelFrame(spatial);
  return {
    rotation: multiplyMat3(viewRotationFor(view), multiplyMat3(SIM_BASIS, kernel.linear)),
    origin: kernelToModel(kernel, modelCentroid(spatial.render)),
    radius: modelRadius(spatial.render) / kernel.scale,
    pxPerUnit: CAPTURE_PX_PER_UNIT * view.zoom * kernel.scale,
  };
}

/**
 * A flat picture's: the state as Fold shows it, turned over for its back and
 * then turned. A crease pattern is drawn about the middle of its sheet, which
 * is the paper while that is not folded yet, however Fold has it turned.
 */
function flatCamera(shown: FoldStateScene, render: DiagramCpRender | null): PictureCamera {
  const pattern = render?.mode === 'crease-pattern' ? render : null;
  const home = (pattern && ontoSheet(shown)) ?? foldHomeRotation(shown.view);
  const flat = render?.mode === 'folded-flat' ? render : null;
  const back = flat ? flat.side === 'back' : pattern !== null && creasesFlipped(pattern);
  const turn = ((flat ?? pattern)?.rotationDeg ?? 0) * (Math.PI / 180);
  const [cos, sin, over] = [Math.cos(turn), Math.sin(turn), back ? -1 : 1];
  const turned: Mat3 = [over * cos, sin, 0, -over * sin, cos, 0, 0, 0, over];
  return {
    ...STRAIGHT_ON,
    rotation: multiplyMat3(turned, home),
    origin: pattern
      ? inState(middleOf(paperSides(shown, { ...STRAIGHT_ON, rotation: home })), home)
      : STRAIGHT_ON.origin,
  };
}

/** The frame of a state to its sheet's own, front up: null once the sheet is folded. */
function ontoSheet(shown: FoldStateScene): Mat3 | null {
  const folded =
    isPlacedFoldScene(shown) ||
    shown.subfaces.some(({ faces_top_to_bottom }) => faces_top_to_bottom.length > 1);
  if (folded) return null;
  const [a, b, , d, e] = shown.face_transforms[0]!;
  const fromSheet: Mat3 = [a, b, 0, d, e, 0, 0, 0, a * e - b * d];
  return multiplyMat3(transposeMat3(fromSheet), foldHomeRotation(shown.view));
}

/** A flat picture's in perspective: about the middle of what it draws flat. */
function perspectiveCamera(
  shown: FoldStateScene,
  flat: PictureCamera,
  camera: FoldedFigureCamera
): PictureCamera {
  const sides = paperSides(shown, flat);
  const radius = PERSPECTIVE_REACH * Math.hypot(sides.right - sides.left, sides.top - sides.bottom);
  const reach = radius * SHEET_PX;
  const { rotation, scale } = cameraUniforms(camera, [0, 0, 0], reach, 2 * reach, 2 * reach);
  return {
    rotation: multiplyMat3(rotation, multiplyMat3(FACE_ON, flat.rotation)),
    origin: inState(middleOf(sides), flat.rotation),
    radius,
    pxPerUnit: SHEET_PX * scale,
  };
}

/** A place in the plane that faces the eye, in the frame of the state seen with that rotation. */
const inState = ({ x, y }: Point, rotation: Mat3): Vec3 =>
  applyMat3(transposeMat3(rotation), [x, y, 0]);

/** What a state's paper takes up of the plane, seen from there. */
function paperSides(
  shown: FoldStateScene,
  { rotation, origin, radius }: PictureCamera
): FoldVideoSides {
  const eye = radius === null ? Infinity : radius * FOLDED_3D_CAMERA_DISTANCE_FACTOR;
  const { minX, minY, maxX, maxY } = boundsOf(
    cornersOf(shown).map((corner) => {
      const [x, y, z] = applyMat3(rotation, [
        corner[0] - origin[0],
        corner[1] - origin[1],
        corner[2] - origin[2],
      ]);
      const nearer = 1 / (1 - z / eye);
      return { x: x * nearer, y: y * nearer };
    })
  )!;
  return { left: minX, right: maxX, bottom: minY, top: maxY };
}

/** The corners of a state's paper, in the state's own frame. */
function cornersOf(shown: FoldStateScene): Vec3[] {
  if (!isPlacedFoldScene(shown)) {
    const home = transposeMat3(foldHomeRotation(shown.view));
    return shown.faces.flatMap(({ outline }) =>
      outline.map(({ x, y }) => applyMat3(home, [x, y, 0]))
    );
  }
  const kernel = foldKernelFrame(shown.spatial);
  const { cell_points: points } = shown.spatial.render;
  return Array.from({ length: points.length / 3 }, (_, k) =>
    kernelToModel(kernel, [points[3 * k]!, points[3 * k + 1]!, points[3 * k + 2]!])
  );
}

// ---------------------------------------------------------------------------
// The picture

/** What a captured picture takes up of the plane; null for one that does not say where it lies. */
function capturedBox(
  source: StepPictureSource,
  camera: PictureCamera,
  shown: FoldStateScene | null
): FoldVideoSides | null {
  const { radius, pxPerUnit } = camera;
  const paper = shown && paperSides(shown, camera);
  const placed = (x: number, y: number, width: number, height: number): FoldVideoSides =>
    centredBox(
      width / pxPerUnit,
      height / pxPerUnit,
      // Spreading its layers moves all of a picture in perspective: its middle goes back to the paper's.
      paper && radius !== null
        ? middleOf(paper)
        : { x: (x + width / 2) / pxPerUnit, y: -(y + height / 2) / pxPerUnit }
    );
  if (source.kind === 'scene') {
    const bounds = storedScene(source.picture)?.bounds;
    if (!bounds) return null;
    const { minX, minY, maxX, maxY } = bounds;
    return placed(minX, minY, maxX - minX, maxY - minY);
  }
  if (source.kind !== 'asset') return null;
  if (source.sceneFrame) return placed(...source.sceneFrame);
  // A state's picture kept as a bitmap, its paper in the middle.
  if (!paper) return null;
  const pxInBitmap = BITMAP_PAPER_PX / pictureUnitIn(paper);
  const { widthPx, heightPx } = source.asset;
  return centredBox(widthPx / pxInBitmap, heightPx / pxInBitmap, middleOf(paper));
}

/** What any other picture takes up, its longer side one unit. */
const uncapturedBox = (frame: { width: number; height: number } | null): FoldVideoSides | null =>
  frame && centredBox(frame.width, frame.height, { x: 0, y: 0 });

const middleOf = ({ left, right, bottom, top }: FoldVideoSides): Point => ({
  x: (left + right) / 2,
  y: (bottom + top) / 2,
});

const centredBox = (width: number, height: number, { x, y }: Point): FoldVideoSides => ({
  left: x - width / 2,
  right: x + width / 2,
  bottom: y - height / 2,
  top: y + height / 2,
});

/** The outline a zoomed step is seen through, which it keeps in its picture's units; null for a whole one. */
function windowOf(step: DiagramStep, assets: Assets, box: FoldVideoSides): FoldVideoWindow | null {
  const { zoom } = viewOfStep(step);
  if (!zoom) return null;
  const { frame } = zoom;
  const unit = pictureUnitIn(box);
  const corner = zoomCornerRadius(frame);
  const [width, height] = frame.size ?? [2 * corner, 2 * corner];
  return {
    centre: [box.left + frame.centre[0] * unit, box.top - frame.centre[1] * unit],
    width: width * unit,
    height: height * unit,
    corner: corner * unit,
    angle: -(frame.angle ?? 0) * (Math.PI / 180),
    // Nothing says where a picture with no paper of its own is cut.
    edge: paperSilhouette(step, assets) ? zoomEdgeOf(zoom.zoom.shape, zoom.zoom.edge) : 'whole',
  };
}
