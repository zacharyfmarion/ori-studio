/**
 * The panel that Affine holds still in a picture as its author has it. Of two
 * halves that cover as much, the app keeps the one it lists first, which is not
 * the same one every time the fold is worked out: so each that it could have
 * been is tried, and the one taken that gives the outlines the picture has.
 *
 * Pure.
 */
import { facesToHold, type SpreadKeep } from '../../cp-workspace/folded/foldedLayerSpread';
import { placeOnPanel, showsFront } from '../player/layerWays';
import type { PlanePoint, SheetPlace } from '../player/recordedDiagram';
import { pictureUnitIn } from '../video/diagramVideoPicturePlane';
import type { DrawnCorner } from './drawnFaces';
import { verticesInPicture, type PicturedPaper } from './picturedPaper';
import { panelOn, type StateSpreads } from './recordLayers';

export interface HeldPanel {
  panel: number;
  /** A place on it, which tells it on any paper of this state, however that is creased. */
  at: SheetPlace;
}

/** As far apart as one corner can be in the picture and on the paper, as a share of the picture. */
const SAME_PLACE = 1e-3;
/** As much better as another panel has to fit than the one the app would hold now. */
const SAME_FIT = 1e-6;

/** Null where the picture is not opened that way, or does not say what it draws. */
export function heldInPicture(
  faces: readonly (readonly DrawnCorner[])[],
  spreads: StateSpreads,
  pictured: PicturedPaper
): HeldPanel | null {
  const { own, paper, layers, pose } = pictured;
  if (own?.kind !== 'affine' || faces.length === 0) return null;
  const size = pictureUnitIn(pose.box);
  const folded = verticesInPicture({ ...pictured, own: null }, () => null);
  // Flat creases give a face corners that the paper does not have, and a fold that is to come the other way round.
  const shared = folded.flatMap((place, vertex) => {
    const there = faces.flat().filter((corner) => apart(corner.folded, place) < SAME_PLACE * size);
    return there.length > 0 ? [{ vertex, drawn: there.map(({ drawn }) => drawn) }] : [];
  });
  // On top in the picture is at the bottom of a model seen from behind.
  const isFront = showsFront({ layers, rotation: pose.rotation });
  const keep: SpreadKeep = isFront === (own.keep === 'top') ? 'top' : 'bottom';
  let best: { panel: number; off: number } | null = null;
  for (const face of facesToHold(spreads.front, keep)) {
    const panel = panelOn(spreads, paper, face);
    if (panel === null) continue;
    const opened = verticesInPicture(pictured, () => panel);
    const off = Math.max(
      ...shared.map(({ vertex, drawn }) =>
        // Which of the layers there it is a corner of, the picture does not say.
        Math.min(...drawn.map((at) => apart(at, opened[vertex]!)))
      )
    );
    if (!best || off < best.off - SAME_FIT * size) best = { panel, off };
  }
  return best && { panel: best.panel, at: placeOnPanel(paper, best.panel) };
}

const apart = ([x, y]: PlanePoint, [u, v]: PlanePoint) => Math.hypot(u - x, v - y);
