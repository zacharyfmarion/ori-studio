/**
 * The panel that Affine holds still in a picture as its author has it. Of two
 * halves that cover as much, the app keeps the one it lists first, which is not
 * the same one every time the fold is worked out: so each that it could have
 * been is tried, and the one taken that gives the outlines the picture has.
 *
 * Pure.
 */
import { facesToHold, type SpreadKeep } from '../../cp-workspace/folded/foldedLayerSpread';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import { cornersOf, sheetPlaceOf, showsFront } from '../player/layerWays';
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

/** How finely a panel is looked through for its roomiest place. */
const LOOKS = 60;

/** The place on a panel that is farthest from its edges: its middle need not be on it. */
export function placeOnPanel(paper: FoldMovingPaper, panel: number): SheetPlace {
  const corners = cornersOf(paper, panel).map((v) =>
    sheetPlaceOf(paper, [paper.sheet[2 * v]!, paper.sheet[2 * v + 1]!])
  );
  const [low, high] = [Math.min, Math.max].map((most) =>
    [0, 1].map((axis) => most(...corners.map((corner) => corner[axis]!)))
  );
  let roomiest = { at: corners[0]!, room: -1 };
  for (let i = 1; i < LOOKS; i += 1) {
    for (let j = 1; j < LOOKS; j += 1) {
      const at: SheetPlace = [
        low![0]! + ((high![0]! - low![0]!) * i) / LOOKS,
        low![1]! + ((high![1]! - low![1]!) * j) / LOOKS,
      ];
      const room = roomAt(corners, at);
      if (room > roomiest.room) roomiest = { at, room };
    }
  }
  return roomiest.at;
}

/** How far a place is from the edges of the ring it is in; below zero off it. */
function roomAt(ring: readonly SheetPlace[], [x, y]: SheetPlace): number {
  let isInside = false;
  let room = Infinity;
  ring.forEach(([bx, by], k) => {
    const [ax, ay] = ring.at(k - 1)!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) isInside = !isInside;
    const [dx, dy] = [bx - ax, by - ay];
    const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.min(1, Math.max(0, along));
    room = Math.min(room, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  });
  return isInside ? room : -room;
}
