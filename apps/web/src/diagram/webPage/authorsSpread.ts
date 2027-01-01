/**
 * How the author of a step has the layers in its picture, in the terms that a
 * page opens its paper in (`diagram/player/layerWays.ts`): what holds still is
 * on top, or at the bottom, as somebody sees the picture, and how far the layers
 * go is a share of the model as Fold shows it.
 *
 * Pure.
 */
import {
  foldedModelSize,
  type LayerSpreadOptions,
} from '../../cp-workspace/folded/foldedLayerSpread';
import { boundsOf } from '../../fold/canvas/foldCanvasGeometry';
import { perspectiveSpread } from '../../layer-spread/presentation';
import {
  drawnInPerspective,
  posedRenderOf,
  spreadFailedOf,
  type DiagramStep,
} from '../document/diagramDocument';
import type { PlanePoint } from '../player/recordedDiagram';
import type { DrawnCorner } from './drawnFaces';
import { verticesInPicture, type PicturedPaper } from './picturedPaper';
import type { StateSpreads } from './recordLayers';

/** Null for a picture whose layers lie as they are folded. */
export function authorsSpread(
  { source, picture }: DiagramStep,
  faces: readonly (readonly DrawnCorner[])[],
  { front, scene, solved }: StateSpreads,
  pictured: Omit<PicturedPaper, 'own'>
): LayerSpreadOptions | null {
  const render = posedRenderOf(source);
  if (render?.mode !== 'folded-flat' || !render.spread || spreadFailedOf(picture)) return null;
  const { spread, side, rotationDeg } = render;
  if (spread.kind === 'affine') {
    // The app keeps what is on top of the paper's front, which is at the bottom of a picture from behind.
    const isTurnedOver = source?.kind === 'fold-step' && scene.flipped;
    if (isTurnedOver === (side === 'back')) return spread;
    return { ...spread, keep: spread.keep === 'top' ? 'bottom' : 'top' };
  }
  const corners = verticesInPicture({ ...pictured, own: null }, () => null);
  const perUnit = front.sheet / scene.sheet;
  if (spread.kind === 'depth') {
    // A share of the model as it lies before its picture is turned.
    const inPicture = longerSide(corners, (rotationDeg * Math.PI) / 180);
    return { ...spread, amount: (spread.amount * inPicture * perUnit) / foldedModelSize(front) };
  }
  const own = drawnInPerspective(render) ? perspectiveSpread(spread) : spread;
  const along = directionOf(faces[0] ?? []);
  if (along === null || !solved) return own;
  // The solver measures the model along its first edge, which is not the same one in every copy of it.
  const inPicture = longerSide(corners, -along);
  const inFold = (2 * Math.hypot(...solved.source.frame.ex)) / perUnit;
  return { ...own, amount: (own.amount * inPicture) / inFold };
}

/** The longer side of what these take up, once they are turned by so much. */
function longerSide(corners: readonly PlanePoint[], turn: number): number {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const turned = corners.map(([x, y]) => ({ x: x * cos - y * sin, y: x * sin + y * cos }));
  const { minX, minY, maxX, maxY } = boundsOf(turned)!;
  return Math.max(maxX - minX, maxY - minY);
}

/** Which way the first edge of a face goes; null for a face that has none. */
function directionOf([first, ...others]: readonly DrawnCorner[]): number | null {
  const [x, y] = first?.folded ?? [0, 0];
  const end = others.find(({ folded: [u, v] }) => Math.hypot(u - x, v - y) > 0);
  return end ? Math.atan2(end.folded[1] - y, end.folded[0] - x) : null;
}
