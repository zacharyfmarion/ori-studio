/**
 * A recorded picture as pixels: an SVG of its own, drawn as fine as it is asked
 * for, all of it or a part.
 */
import type { FoldVideoSides } from '../../fold/video/foldVideo';
import { embeddedPartsDrawn } from '../../lib/svgImage';

/** A picture in its plane, and the pixels of it. */
export interface SvgBitmap {
  svg: string;
  /** What of the plane the pixels cover. */
  sides: FoldVideoSides;
  /** How many of them one unit of the plane is. */
  fine: number;
  bitmap: ImageBitmap;
}

/** The photos in a picture, and its letters, which are in a font of its own. */
const COME_LATE = /<(image|text)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g;

export const svgDataUrl = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** `svg` takes up `sides` of its plane; `part` of that is made, its sides in whole pixels where it is not all. */
export async function svgBitmap(
  svg: string,
  sides: FoldVideoSides,
  fine: number,
  part: FoldVideoSides = sides
): Promise<SvgBitmap> {
  const image = await opened(svg);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(acrossOf(part) * fine));
  canvas.height = Math.max(1, Math.round(upOf(part) * fine));
  const [across, up] = [canvas.width / acrossOf(part), canvas.height / upOf(part)];
  canvas
    .getContext('2d')!
    .drawImage(
      image,
      (sides.left - part.left) * across,
      (part.top - sides.top) * up,
      acrossOf(sides) * across,
      upOf(sides) * up
    );
  return { svg, sides: part, fine, bitmap: await createImageBitmap(canvas) };
}

const acrossOf = ({ left, right }: FoldVideoSides) => right - left;
const upOf = ({ top, bottom }: FoldVideoSides) => top - bottom;

/** Ready to be drawn, with the photos and letters in it, which Safari 17 lets come later than it says. */
async function opened(svg: string): Promise<HTMLImageElement> {
  const image = await imageOf(svg);
  const without = svg.replace(COME_LATE, '');
  if (without === svg) return image;
  const { naturalWidth: width, naturalHeight: height } = image;
  await embeddedPartsDrawn(image, await imageOf(without), { width, height });
  return image;
}

async function imageOf(svg: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = svgDataUrl(svg);
  await image.decode();
  return image;
}
