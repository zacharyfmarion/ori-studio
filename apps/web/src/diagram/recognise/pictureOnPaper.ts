/**
 * Where a step's picture lies on its paper once the engine has folded that:
 * the picture was made from the same crease pattern, but not by that engine,
 * which has the paper in a frame of its own.
 *
 * Pure.
 */
import { transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import {
  applyIsometry,
  boundsOf,
  insideConvex,
  toPoint,
} from '../../fold/canvas/foldCanvasGeometry';
import { applyMat3, foldHomeRotation, type Vec3 } from '../../fold/canvas/placed/foldPlacedCamera';
import type { FoldRecognised } from '../../fold/engine/foldEngineRecogniseWire';
import { flatSceneOf, type FoldStateScene } from '../../fold/engine/foldEngineWire';
import { sheetRing } from '../../fold/repeat/repeatState';
import type { StepPaper } from './stepPaper';

/** The camera a picture was drawn with, straight on. */
export interface PictureOnPaper {
  /** The state's frame to the picture's: x right, y up, z toward the eye. */
  rotation: Mat3;
  /** What is drawn at the picture's origin, in the state's frame. */
  origin: Vec3;
  /** How many px of the picture a unit of the sheet is. */
  pxPerUnit: number;
}

/** How far apart two places of the paper may put the picture, in sheet units: further, and it is not a picture of this paper. */
const APART = 0.01;

/** `scene` is what the step's pattern folds to, `laid` where the pattern is on its sheet. Null where the picture is not of that. */
export function pictureOnPaper(
  { scale, places }: Pick<StepPaper, 'scale' | 'places'>,
  laid: FoldRecognised['laid'],
  scene: FoldStateScene
): PictureOnPaper | null {
  const flat = flatSceneOf(scene);
  if (!flat) return null;
  const pxPerUnit = scale / Math.hypot(laid[0], laid[3]);
  const origins = places.flatMap(({ at, seen }) => {
    const onSheet = applyIsometry(laid, toPoint(at));
    const face = flat.faces.findIndex((_, k) => insideConvex(sheetRing(flat, k), onSheet));
    if (face < 0) return [];
    const { x, y } = applyIsometry(flat.face_transforms[face]!, onSheet);
    return [{ x: x - seen[0] / pxPerUnit, y: y + seen[1] / pxPerUnit }];
  });
  const box = boundsOf(origins);
  if (!box || Math.hypot(box.maxX - box.minX, box.maxY - box.minY) > APART) return null;
  const rotation = foldHomeRotation(flat.view);
  const origin: Vec3 = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2, 0];
  return { rotation, origin: applyMat3(transposeMat3(rotation), origin), pxPerUnit };
}
