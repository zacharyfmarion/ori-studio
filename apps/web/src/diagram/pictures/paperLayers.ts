/**
 * The layers of a flat capture's paper, read off its stored faces: faces
 * joined across every crease the fold leaves flat, so a layer is one however
 * many creases cross it — the display layers its capture drew it by
 * (`foldedDisplayLayers.ts`), which a file does not keep.
 *
 * Pure.
 */
import { ringArea } from '../../cp-workspace/folded/foldedDisplayLayers';
import type { DiagramPaperFaces } from '../document/diagramDocument';

/**
 * Per face, its layer: the least face of it. `corners` names each face's
 * corners in order round it, one name to a place on the paper, and `wayUp`
 * says which side of each shows. Two faces that share a side of the paper are
 * one layer when they lie the same way up: folded along that side, one is
 * turned over.
 */
export function joinedLayers(
  corners: readonly (readonly (string | number)[])[],
  wayUp: readonly number[]
): number[] {
  const joinedTo = corners.map((_, face) => face);
  const layerOf = (face: number): number => {
    let at = face;
    while (joinedTo[at] !== at) {
      joinedTo[at] = joinedTo[joinedTo[at]!]!;
      at = joinedTo[at]!;
    }
    return at;
  };
  const faceBeside = new Map<string, number>();
  corners.forEach((ring, face) => {
    ring.forEach((corner, i) => {
      const side = [corner, ring[(i + 1) % ring.length]!].map(String).sort().join(' ');
      const other = faceBeside.get(side);
      if (other === undefined) {
        faceBeside.set(side, face);
        return;
      }
      if (wayUp[other] !== wayUp[face]) return;
      const [a, b] = [layerOf(face), layerOf(other)];
      joinedTo[Math.max(a, b)] = Math.min(a, b);
    });
  });
  return corners.map((_, face) => layerOf(face));
}

/** Per stored face, its layer ({@link joinedLayers}). */
export function paperLayers({ points, rings }: DiagramPaperFaces): number[] {
  const wayUp = rings.map((ring) => {
    const onPaper = ringArea(ring.map((index) => ({ x: points[index]![0], y: points[index]![1] })));
    const onPicture = ringArea(
      ring.map((index) => ({ x: points[index]![2], y: points[index]![3] }))
    );
    return Math.sign(onPaper * onPicture);
  });
  return joinedLayers(rings, wayUp);
}
