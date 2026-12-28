/**
 * The 3D pose carry (`implementation-plans/diagram-copy-step-view.md`): the
 * flat pose carry's vote (`paperVote.ts`) over a 3D model. Each sample of the
 * paper sits on a face in both steps' models; each face's frame in each model
 * implies the rotation from one model to the other; the rotation most of the
 * paper agrees on is the one the view is carried by.
 *
 * A camera looks at its model through `viewRotationFor(camera) · SIM`, the
 * kernel's frame turned into the sim basis the camera turns (`toSimBasis`).
 * With `p_T ≈ Q · p_S` on the shared paper, the target's camera shows that
 * paper as the source's does when `viewRotation(T) · Q_sim = viewRotation(S)`,
 * `Q_sim = SIM · Q · SIMᵀ`. Each frame centres on its model's centroid and
 * sizes from its radius, so only the rotation is carried.
 *
 * The cards between the two steps turn the model on the table as the reader
 * of the source step sees it (`carriedSpatialCamera`): about the table's
 * axes as that step's camera lays them out on screen, each rotation the way
 * its card says as seen from the eye, from above the table or below it. At
 * the top view, that is Pose's Turn Model (`poseTurn.ts`) and Fold's own
 * turn of a state (`foldHomeRotation`: H' = G·H).
 *
 * Pure: no React, no store, no engine.
 */
import {
  IDENTITY_MAT3,
  multiplyMat3,
  transposeMat3,
  viewRotation,
  viewRotationFor,
  type Mat3,
} from '@treemaker/origami-simulator';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import { extentOf, type PaperPoint } from '../../lib/paperFaceLookup';
import { turnRotationDegrees, withTurnDirection, type TurnKind } from '../../lib/steps/turn';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import {
  faceFrame,
  nearestRotation,
  rotationApart,
  rotationsWithin,
} from '../../paper3d/rotationFit';
import { paperVote, type PaperVoteRule } from './paperVote';

/** One face: its outline on the paper, and its frame in the model; null when it cannot be fitted. */
interface FramedFace {
  ring: readonly PaperPoint[];
  frame: Mat3 | null;
}

/**
 * A 3D model's paper: each face's outline on the paper, and its frame in the
 * model — the rotation that carries the paper's axes (x, y and the front's
 * normal) onto the face's in the coordinates the step's camera looks at, or
 * null for a face that cannot be fitted.
 */
export interface SpatialPaperMap {
  faces: readonly FramedFace[];
  /** The paper's extent: its box is centred on the origin. */
  width: number;
  height: number;
}

/** The rotation a 3D carry turns the view by, or why there is none. */
export type SpatialPaperRotation =
  | {
      status: 'carried';
      /** `Q`, with `p_T ≈ Q · p_S` on the paper the two share, in the kernel's frame. */
      rotation: Mat3;
      /** The share of the paper it keeps where it was, 0–1. */
      kept: number;
    }
  | {
      status: 'not-carried';
      why: 'paper-size' | 'too-little-kept';
      kept: number;
    };

/** Two rotations within this angle, in radians, are one: a degree, as two flat poses are. */
const SAME_ROTATION = Math.PI / 180;

/** Below this angle, in radians, a carried rotation is rounding: none. */
const NO_ROTATION = 1e-9;

/** Two views whose whole rotations are within this angle, in radians, are one view: a hundredth of a degree. */
const SAME_VIEW = (0.01 * Math.PI) / 180;

/** The sim basis the camera turns (`toSimBasis`): the kernel's `(x, y, z)` to `(x, z, −y)`. */
const SIM_BASIS: Mat3 = [1, 0, 0, 0, 0, 1, 0, -1, 0];

/**
 * A folded model's paper (`material`: each vertex on the sheet and in the
 * model, and each face's ring), or null for a model kept without it. The
 * rings are centred on the paper's box, as a flat page's are; a face that
 * names a vertex the model does not have keeps no ring.
 */
export function spatialPaperMapOf(model: OristudioCpFolded3dRenderModel): SpatialPaperMap | null {
  const { material } = model;
  if (!material) return null;
  const { sheet, positions } = material;
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of sheet) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const [cx, cy] = Number.isFinite(minX) ? [(minX + maxX) / 2, (minY + maxY) / 2] : [0, 0];
  const paper = sheet.map(([x, y]): PaperPoint => [x - cx, y - cy]);
  const faces = material.faces.map((face): FramedFace => {
    const named = face.every(
      (index) =>
        Number.isInteger(index) && index >= 0 && index < paper.length && index < positions.length
    );
    if (!named || face.length < 3) return { ring: [], frame: null };
    const ring = face.map((index) => paper[index]);
    return {
      ring,
      frame: faceFrame(
        ring,
        face.map((index) => positions[index])
      ),
    };
  });
  return { faces, ...extentOf(paper) };
}

const addMat3 = (a: Mat3, b: Mat3): Mat3 => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
  a[3] + b[3],
  a[4] + b[4],
  a[5] + b[5],
  a[6] + b[6],
  a[7] + b[7],
  a[8] + b[8],
];

/**
 * The 3D carry's pose for one sample: on the source's face `was` and the
 * target's face `is`, the rotation `Q_i = F_T · F_Sᵀ` that carries the one
 * face onto the other. Two within {@link SAME_ROTATION} are one, told with
 * no matrix made: the vote asks once for each sample and group.
 */
const SPATIAL_POSE_RULE: PaperVoteRule<FramedFace, Mat3> = {
  reads: (face) => face.frame !== null,
  poseOf: (was, is) => multiplyMat3(is.frame!, transposeMat3(was.frame!)),
  same: rotationsWithin(SAME_ROTATION),
};

/**
 * The rotation that keeps the most paper where `source` has it, in `target`:
 * the samples' rotations most of them agree on (`paperVote`), averaged — the
 * rotation nearest their sum. One within {@link NO_ROTATION} of none is none,
 * exactly.
 */
export function spatialPaperRotation(
  source: SpatialPaperMap,
  target: SpatialPaperMap
): SpatialPaperRotation {
  const vote = paperVote(source, target, SPATIAL_POSE_RULE);
  if (vote.status === 'not-voted') return { status: 'not-carried', why: vote.why, kept: vote.kept };
  const sum = vote.poses.reduce(addMat3, [0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const mean = nearestRotation(sum) ?? vote.poses[0];
  return {
    status: 'carried',
    rotation: rotationApart(mean, IDENTITY_MAT3) <= NO_ROTATION ? IDENTITY_MAT3 : mean,
    kept: vote.kept,
  };
}

/**
 * What a card does to the model on the table, in the table's axes as a
 * camera level with it lays them out (x right, y up the screen, z the table's
 * normal, toward an eye above it): a turn-over a half turn about the line on
 * the table it names — vertical, y; horizontal, x — and a rotation a turn
 * about the table's normal, clockwise as seen from above. The gimbal's angles
 * for the same turns (`turnMatrix`): left/right 180, front/back 180, and
 * spin, counterclockwise positive (`foldTurn3dKind`).
 */
export function cardOnTable(card: TurnKind): Mat3 {
  if (card.kind === 'turn-over') {
    return card.axis === 'vertical' ? [-1, 0, 0, 0, 1, 0, 0, 0, -1] : [1, 0, 0, 0, -1, 0, 0, 0, -1];
  }
  const degrees = turnRotationDegrees(card.rotate);
  const radians = ((card.rotate.direction === 'cw' ? -degrees : degrees) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
  return [cos, -sin, 0, sin, cos, 0, 0, 0, 1];
}

/** The cards' turn of the model on the table, each after the one before: `C = C_n ⋯ C_1`. */
export function cardsOnTable(cards: readonly TurnKind[]): Mat3 {
  return cards.reduce<Mat3>(
    (turned, card) => multiplyMat3(cardOnTable(card), turned),
    IDENTITY_MAT3
  );
}

/**
 * The cards as the eye of a camera at `pitch` sees them done: as they are
 * from above the table, and from below it each rotation the other way about
 * the table's normal, which points away from the eye there — so a clockwise
 * card turns the model clockwise on screen from either side. A turn-over is
 * a half turn about a line on the table, the same turn from either side.
 */
function cardsAsSeen(cards: readonly TurnKind[], pitch: number): readonly TurnKind[] {
  if (Math.cos(pitch) >= 0) return cards;
  return cards.map((card): TurnKind =>
    card.kind === 'turn-over'
      ? card
      : {
          kind: 'rotate',
          rotate: withTurnDirection(card.rotate, card.rotate.direction === 'cw' ? 'ccw' : 'cw'),
        }
  );
}

/**
 * The camera that shows `target`'s 3D model as `source` shows its own, the
 * model between them turned by `rotation` (`Q`, `spatialPaperRotation`, in the
 * kernel's frame) and then by `cards`: {@link carriedCamera}, by `Q_sim`.
 */
export function carriedSpatialCamera(
  source: FoldedFigureCamera,
  target: FoldedFigureCamera,
  rotation: Mat3,
  cards: readonly TurnKind[]
): FoldedFigureCamera {
  const inSim = multiplyMat3(SIM_BASIS, multiplyMat3(rotation, transposeMat3(SIM_BASIS)));
  return carriedCamera(source, target, inSim, cards);
}

/**
 * The camera that shows `target`'s model as `source` shows its own, the model
 * between them turned by `rotation` (`Q_sim`, in the frame the camera turns)
 * and then by `cards` as the reader of the source step sees them: the source's
 * yaw and pitch, the target's own zoom, and the orientation
 *
 *   orient_T = V0ᵀ · C · V0 · orient_S · Q_simᵀ,   V0 = viewRotation(yaw_S, 0),
 *
 * `C` the cards on the table (`cardsOnTable`) as the source's eye sees them
 * (`cardsAsSeen`). `V0` lays the table's axes out as the source's camera
 * does, level with the table: x right, y up the screen, z its normal. So
 *
 *   viewRotation(T) · Q_sim = P · C · Pᵀ · viewRotation(S),
 *
 * `P` the tilt of the source's pitch about the screen's x axis: the cards
 * turn the picture the source shows, whatever its yaw and orientation — a
 * turn-over about the table's line that runs up the screen (vertical) or
 * across it (horizontal), a rotation about the table's normal, its card's way
 * as seen from the eye. At yaw 0 `V0` is `FACE_ON`, and from above the table
 * the cards are Pose's and Fold's turn of the model (`poseTurnOrient`,
 * `foldHomeRotation`); from below, a rotation now turns the card's way on
 * screen, which is Fold's turn the other way. The orientation is made a
 * rotation again, as a product of rotations drifts from one. When neither the
 * paper nor the cards turn the model (to {@link NO_ROTATION}), the camera is
 * the source's yaw, pitch and orientation, bit for bit, with no orientation
 * where it had none.
 */
export function carriedCamera(
  source: FoldedFigureCamera,
  target: FoldedFigureCamera,
  rotation: Mat3,
  cards: readonly TurnKind[]
): FoldedFigureCamera {
  const { yaw, pitch, orient } = source;
  const { zoom } = target;
  const turn = cardsOnTable(cardsAsSeen(cards, pitch));
  if (
    rotationApart(rotation, IDENTITY_MAT3) <= NO_ROTATION &&
    rotationApart(turn, IDENTITY_MAT3) <= NO_ROTATION
  ) {
    return orient
      ? { yaw, pitch, zoom, orient: [...orient] as unknown as Mat3 }
      : { yaw, pitch, zoom };
  }
  const level = viewRotation(yaw, 0);
  const turned = multiplyMat3(
    transposeMat3(level),
    multiplyMat3(
      turn,
      multiplyMat3(level, multiplyMat3(orient ?? IDENTITY_MAT3, transposeMat3(rotation)))
    )
  );
  return { yaw, pitch, zoom, orient: nearestRotation(turned) ?? turned };
}

/**
 * Whether two cameras show a model alike: their whole view rotations within
 * {@link SAME_VIEW} (`rotationApart`), whatever their yaw, pitch and
 * orientation say apart. Zoom is not a view: each model fills its own window.
 */
export function sameSpatialView(a: FoldedFigureCamera, b: FoldedFigureCamera): boolean {
  return rotationApart(viewRotationFor(a), viewRotationFor(b)) <= SAME_VIEW;
}
