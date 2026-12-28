/**
 * A flat fold's outlines, kept whole where existing creases end on them.
 *
 * An existing crease cuts one layer of a flat fold into faces, and the layer's
 * outline into pieces that meet where the crease ends on it. The painter lays
 * each face over what was drawn before it, a hairline past the face's own edge
 * (`SEAM_STROKE_WIDTH_PT`). Drawn a face at a time — its paper, its creases,
 * its outline — the next face of the layer took a paper-coloured notch out of
 * the outline piece that ends at their crease.
 *
 * So a layer's outline is drawn once all of the layer's paper is down
 * ({@link withOutlinesOverLayers}), and its pieces are joined where they meet,
 * as one face's outline is ({@link withJoinedOutlines}): a crease leaves the
 * outline as it would be without it.
 *
 * Pure.
 */
import type { PaperItem, PaperLineItem, PaperScene } from './paperScene';

/**
 * `scene` with each layer's outline after all of that layer's faces and
 * creases. `layerOf` names the layer a face lies in, or nothing for a face
 * whose layer is not known, whose lines stay where they are.
 *
 * An outline passes over its own layer's items and no others. A layer's faces
 * lie side by side, so none covers another's outline, and every other layer
 * stays before or after it as it was: nothing buried comes up, and nothing on
 * top goes under. Items written as one group are left together.
 */
export function withOutlinesOverLayers(
  scene: PaperScene,
  layerOf: (face: number) => number | undefined
): PaperScene {
  const items: PaperItem[] = [];
  let outline: PaperLineItem[] = [];
  let layer: number | undefined;
  const drawOutline = () => {
    for (const line of outline) items.push(line);
    outline = [];
  };
  for (const item of scene.items) {
    const own = layerOfItem(item, layerOf);
    if (own !== layer) {
      drawOutline();
      layer = own;
    }
    if (own !== undefined && isOutlineLine(item)) outline.push(item);
    else items.push(item);
  }
  drawOutline();
  return { ...scene, items };
}

/**
 * How long an outline piece must be to be joined at both ends, as a share of
 * the picture's longer side: 2.75 mm of a picture 50 mm long, several pens
 * wide. The painter draws nothing for a piece joined at both ends and shorter
 * than its pen, since the pieces either side reach over it, and two such
 * pieces side by side would leave a hole. A share no grid gives, so that a
 * length stays on its side of it when a file rounds it.
 */
const JOINED_AT_BOTH_ENDS_FROM = 0.055;

/**
 * `scene` with its outline pieces joined where they meet: each one that does
 * not say how it ends. A face's outline goes round it, so where one piece ends
 * the next begins, and a join at every piece's end closes them all. A long
 * piece is joined where it begins as well, which a file writes as one line
 * with round caps; a piece joined at one end takes a dot of its own.
 */
export function withJoinedOutlines(scene: PaperScene): PaperScene {
  const { minX, minY, maxX, maxY } = scene.bounds;
  const long = JOINED_AT_BOTH_ENDS_FROM * Math.max(maxX - minX, maxY - minY);
  return {
    ...scene,
    items: scene.items.map((item) => {
      if (!isOutlineLine(item) || item.joined) return item;
      const length = Math.hypot(item.b[0] - item.a[0], item.b[1] - item.a[1]);
      return { ...item, joined: [length > long, true] };
    }),
  };
}

/** A piece of a face's outline drawn as a line of its own: a fold or the paper's edge, never a flat crease. */
function isOutlineLine(item: PaperItem): item is PaperLineItem {
  return item.kind === 'line' && item.role === 'edge';
}

function layerOfItem(
  item: PaperItem,
  layerOf: (face: number) => number | undefined
): number | undefined {
  if (item.kind === 'markup' || item.group !== undefined || item.face === undefined)
    return undefined;
  return layerOf(item.face);
}
