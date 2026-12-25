/**
 * A flat fold's flaps, which a mark's Depth counts (`markDepth.ts`): its faces
 * joined across every crease it leaves flat, so a flap is one however many
 * creases cross it.
 *
 * Pure.
 */
import { joinedLayers } from '../pictures/paperLayers';
import { pointToPicture, ringArea, type StepFaces } from '../zoom/zoomImprint';
import type { PictureCover, PictureFlap, PictureLayers } from './pictureGeometry';

/**
 * The flaps of a fold whose faces on the paper are kept, each face where the
 * picture draws it: a flap is a layer of the paper ({@link joinedLayers}).
 */
export function pictureFlaps(faces: StepFaces): PictureFlap[] {
  const { paper, unspread, drawn, levels } = faces;
  const layerOf = joinedLayers(
    paper.map((ring) => ring.map(String)),
    paper.map((ring, face) => Math.sign(ringArea(ring) * ringArea(unspread[face]!)))
  );
  const flaps = new Map<number, PictureCover[]>();
  paper.forEach((ring, face) => {
    if (ring.length < 3) return;
    const at = drawn[face]?.length === ring.length ? drawn[face] : unspread[face]!;
    const flap = layerOf[face]!;
    const own = flaps.get(flap) ?? [];
    own.push(
      pictureCover(
        at.map((point) => pointToPicture(faces, point)),
        -levels[face]!
      )
    );
    flaps.set(flap, own);
  });
  return [...flaps.values()].map((each) => ({ faces: each }));
}

/** A face from its ring and its place in the paint order. */
export function pictureCover(ring: PictureCover['ring'], order: number): PictureCover {
  const [xs, ys] = [ring.map(([x]) => x), ring.map(([, y]) => y)];
  return { ring, order, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
}

/** `layers` with the flaps `read` finds, read once and only when a mark asks for them. */
export function withFlaps(
  layers: PictureLayers,
  read: () => readonly PictureFlap[] | null
): PictureLayers {
  let flaps: readonly PictureFlap[] | null | undefined;
  return {
    ...layers,
    flaps: () => {
      if (flaps === undefined) flaps = read();
      return flaps;
    },
  };
}

/** A picture's flaps: where its capture kept no faces on the paper, each face as painted is its own. */
export function flapsOf(layers: PictureLayers): readonly PictureFlap[] {
  return layers.flaps?.() ?? layers.covers.map((face) => ({ faces: [face] }));
}
