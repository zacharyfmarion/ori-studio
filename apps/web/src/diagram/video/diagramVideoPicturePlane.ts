/**
 * A step's picture in the plane of its pose (`FoldVideoPose`): what is stored
 * of a step is in the picture's units, its longer side one and down from its
 * top left corner; the plane is in the paper's, and up.
 */
import type { FoldVideoSides } from '../../fold/video/foldVideo';
import type { PictureBox } from '../pictures/paintDiagramStep';

/** How long one of a picture's units is in the plane, for a picture that takes up `box`. */
export const pictureUnitIn = ({ left, right, bottom, top }: FoldVideoSides): number =>
  Math.max(right - left, top - bottom);

/** What a part of that picture takes up. */
export function pictureSidesIn(
  box: FoldVideoSides,
  { x, y, width, height }: PictureBox
): FoldVideoSides {
  const unit = pictureUnitIn(box);
  return {
    left: box.left + x * unit,
    right: box.left + (x + width) * unit,
    bottom: box.top - (y + height) * unit,
    top: box.top - y * unit,
  };
}
