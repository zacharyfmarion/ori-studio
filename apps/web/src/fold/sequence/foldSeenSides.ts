/**
 * Which side of the paper a step's picture shows at a sheet point: what a 3D
 * step's words read its letter by (`implementation-plans/fold-3d-folds.md`
 * §4, D4).
 *
 * A step on 3D paper stores its letter on the paper (D4): Valley or Mountain
 * read on the front of the face at `on`, so it replays the same whatever the
 * camera. Its words read it as the reader sees that face in the step's
 * picture, as every flat step's words always have ("as seen in the view"),
 * and as the folder read it when they picked the line (§3, "Valley means
 * towards you"): the stored letter where the picture shows the face's front,
 * the other where it shows its back. The picture is the parent's — the state
 * the fold is made on — in its view on flat paper, at its default view in 3D
 * (`foldStateDefaultView`, the view its card is drawn at), which is straight
 * on for a state a 3D turn landed (`implementation-plans/fold-3d-hold-still.md`,
 * L28; {@link foldCardEye}). So a flat sheet turned over reads a Valley
 * raised from it as a Valley, as its flat fold would read, not as the
 * Mountain it is from the front.
 *
 * Pure: no React, no store, no engine.
 */
import { transposeMat3 } from '@treemaker/origami-simulator';
import type { FoldPaperSide, SheetPoint } from '../document/foldSequenceDocument';
import type { FoldVec3 } from '../engine/foldEngineSpatialWire';
import {
  isPlacedFoldScene,
  type FoldPlacedScene,
  type FoldStateScene,
} from '../engine/foldEngineWire';
import {
  applyMat3,
  dot,
  FOLD_FRONT_VIEW,
  foldHomeRotation,
  foldKernelFrame,
  kernelDirectionToModel,
  kernelToModel,
  type Vec3,
} from '../canvas/placed/foldPlacedCamera';
import { foldEyeDirection, foldStateDefaultView } from '../canvas/placed/foldPlacedViews';
import { ringContains, type FoldStateFrame } from './foldStateFrame';

/** A 3D state's faces as its default view shows them: each face's ring on the sheet, and the side the eye sees. */
export interface FoldPlacedSides {
  readonly faces: readonly {
    readonly sheet: readonly SheetPoint[];
    readonly seen: FoldPaperSide | null;
  }[];
}

/** Below this the eye looks along the face: neither side is shown. */
const EDGE_ON = 1e-6;

/** The paper side facing the eye, or null when the face is edge on. */
export function foldFacingSide(normal: Vec3, eye: Vec3): FoldPaperSide | null {
  const facing = dot(normal, eye);
  return facing > EDGE_ON ? 'front' : facing < -EDGE_ON ? 'back' : null;
}

/** The side of the face at `on` a flat state's picture shows: its front where the face's map to the screen keeps the sheet's turn. */
export function flatSeenSide(frame: FoldStateFrame, on: SheetPoint): FoldPaperSide | null {
  const face = frame.faces.find((each) => ringContains(each.sheet, on));
  if (!face) return null;
  const [a, b, , d, e] = face.toScene;
  return a * e - b * d > 0 ? 'front' : 'back';
}

/**
 * Where the front view looks from, straight at the held face
 * (`FOLD_FRONT_VIEW`), in the display frame: the eye of a card drawn straight
 * on, which reads its letters there (`implementation-plans/fold-3d-hold-still.md`, L20).
 */
export const FOLD_FRONT_EYE: Vec3 = foldEyeDirection(FOLD_FRONT_VIEW);

/**
 * A 3D state's faces as an eye sees them — by default its default view's,
 * the view its card is drawn at; a card drawn elsewhere passes its own, as one
 * drawn straight on does ({@link FOLD_FRONT_EYE}). Each face's ring in Fold's
 * sheet points (the picture's material, through the payload's frame) and
 * whether the eye sees its front (its normal toward the eye) or its back. The
 * eye is in the display frame (`foldEyeDirection`). Null where the picture
 * carries no material.
 */
export function foldPlacedSides(scene: FoldPlacedScene, eye?: Vec3): FoldPlacedSides | null {
  const { render } = scene.spatial;
  const material = render.material;
  if (!material) return null;
  const kernel = foldKernelFrame(scene.spatial);
  const home = foldHomeRotation(scene.view);
  const seenFrom = eye ?? foldEyeDirection(foldStateDefaultView(scene, home));
  const faces = material.faces.map((ring, face) => {
    const sheet = ring.map((v): SheetPoint => {
      const [x, y] = material.sheet[v] ?? [0, 0];
      const model = kernelToModel(kernel, [x, y, 0]);
      return [model[0], model[1]];
    });
    const normal = applyMat3(
      home,
      kernelDirectionToModel(kernel, [
        render.face_normals[face * 3] ?? 0,
        render.face_normals[face * 3 + 1] ?? 0,
        render.face_normals[face * 3 + 2] ?? 0,
      ])
    );
    return { sheet, seen: foldFacingSide(normal, seenFrom) };
  });
  return { faces };
}

/**
 * The eye a 3D state's card is drawn from, and its letters read at, in the
 * display frame: straight on ({@link FOLD_FRONT_EYE}) for a state a 3D turn
 * landed (`straightOn`, `foldStepLandsStraightOn`; L28), else its default
 * view's, which {@link foldPlacedSides} takes by default.
 */
export function foldCardEye(straightOn: boolean): Vec3 | undefined {
  return straightOn ? FOLD_FRONT_EYE : undefined;
}

/**
 * Where a 3D state's default view — its card's camera — looks from, in the
 * model frame the engine places its faces in; null for a flat state, whose
 * card looks straight down its view. What a Repeat onto the state reads the
 * side a fold laying the model flat lies up by (`RepeatRequest.eye`, R8).
 * `straightOn`: a 3D turn landed the state, so its card is drawn straight on
 * (`foldStateDefaultView`).
 */
export function foldDefaultEye(scene: FoldStateScene, straightOn = false): FoldVec3 | null {
  if (!isPlacedFoldScene(scene)) return null;
  const home = foldHomeRotation(scene.view);
  return applyMat3(
    transposeMat3(home),
    foldEyeDirection(foldStateDefaultView(scene, home, straightOn))
  );
}

/** The side of the face at `on` a 3D state's default view shows; null off its paper or edge on. */
export function placedSeenSide(sides: FoldPlacedSides, on: SheetPoint): FoldPaperSide | null {
  return sides.faces.find((face) => ringContains(face.sheet, on))?.seen ?? null;
}
