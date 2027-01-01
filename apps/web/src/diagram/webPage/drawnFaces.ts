/**
 * The faces of a captured picture, in the plane that the picture is in: where
 * each corner lies as the paper is folded, and where the picture has it with its
 * layers opened.
 *
 * Pure.
 */
import type { FoldVideoPose } from '../../fold/video/foldVideo';
import type { ScenePoint } from '../../lib/paper/paperScene';
import type { DiagramPicture } from '../document/diagramDocument';
import { NEWER_PAPER_FACES, readPaperFaces } from '../document/paperFacesFile';
import { storedScene } from '../pictures/storedScene';
import type { PlanePoint } from '../player/recordedDiagram';
import { pictureUnitIn } from '../video/diagramVideoPicturePlane';

export interface DrawnCorner {
  folded: PlanePoint;
  drawn: PlanePoint;
}

/** Each face's corners in the app's own order; none for a picture that does not say how its paper lies. */
export function drawnFaces(picture: DiagramPicture, { box }: FoldVideoPose): DrawnCorner[][] {
  if (picture.kind !== 'scene') return [];
  const scene = storedScene(picture);
  const faces = readPaperFaces(picture.paperFaces);
  if (!scene || !faces || faces === NEWER_PAPER_FACES) return [];
  const { minX, minY, maxX, maxY } = scene.bounds;
  const unit = pictureUnitIn(box) / Math.max(maxX - minX, maxY - minY);
  const inPlane = (x: number, y: number): PlanePoint => [
    box.left + (x - minX) * unit,
    box.top - (y - minY) * unit,
  ];
  const whole = new Map<number, readonly ScenePoint[]>();
  for (const item of scene.items) {
    // All of a face is drawn first, and then what shows of it in pieces.
    if (item.kind === 'face' && !whole.has(item.face)) whole.set(item.face, item.rings[0]!);
  }
  const { points, rings, drawn } = faces.faces;
  return rings.map((ring, face) => {
    const seen = drawn?.[face] ?? whole.get(face);
    return ring.flatMap((point, k) => {
      const [, , x, y] = points[point]!;
      const at = seen?.[k];
      return at ? [{ folded: inPlane(x, y), drawn: inPlane(...at) }] : [];
    });
  });
}
