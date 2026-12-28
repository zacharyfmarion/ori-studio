import type { ScenePoint } from '../../../lib/paper/paperScene';
import type { PaperPart } from './paperParts';
import { partSeenAt, type FindingStyle, type PaperPicture } from './paperPictures';

/** The points of a picture, one every 3 px of it. */
export function pointsOf({ view }: PaperPicture): ScenePoint[] {
  const [across, down] = [Math.floor(view.width / 3), Math.floor(view.height / 3)];
  return Array.from({ length: across * down }, (_, i) => [
    view.x + 3 * (i % across),
    view.y + 3 * Math.floor(i / across),
  ]);
}

/** The parts of a style a press finds in a picture, going over all of it, each with where it does. */
export function placesIn(
  picture: PaperPicture,
  style: FindingStyle = { foldsAsEdges: false, auxShows: true }
): Map<PaperPart, ScenePoint> {
  const places = new Map<PaperPart, ScenePoint>();
  for (const point of pointsOf(picture)) {
    const part = partSeenAt(picture, style, point);
    if (part && !places.has(part)) places.set(part, point);
  }
  return places;
}
