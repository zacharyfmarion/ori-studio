/**
 * The pictures of a step once it has been brought closer: of each, the part
 * that is on the stage, made anew as fine as it shows. All of a picture that
 * fine would be many times as large as the stage.
 */
import type { FoldVideoShot, FoldVideoSides, FoldVideoSize } from '../../fold/video/foldVideo';
import { foldVideoPlacePixel } from '../../fold/video/foldVideoProgram';
import { svgBitmap, type SvgBitmap } from './svgBitmap';

/** How much finer than it is a picture can show before that is seen. */
const ENOUGH = 1.05;
/** How far off is still as fine as it shows. */
const SAME = 0.02;
/** A plane that leans away this far shows nothing worth making: the share of its area that is left. */
const EDGE_ON = 0.02;

export type PicturePart = Pick<SvgBitmap, 'sides' | 'fine'>;

export class CloserPictures {
  private readonly parts = new Map<SvgBitmap, SvgBitmap>();
  /** Those that the last picture was drawn with, and what it lacked. */
  private readonly used = new Set<SvgBitmap>();
  private readonly lacking = new Map<SvgBitmap, PicturePart>();
  private readonly failed = new WeakSet<SvgBitmap>();
  private isMaking = false;
  private isOver = false;

  /** `onMade` is called once what was lacking has been made. */
  constructor(private readonly onMade: () => void) {}

  /** Whether anything that was drawn last shows finer than it is. */
  get isLacking(): boolean {
    return this.lacking.size > 0;
  }

  all(): ImageBitmap[] {
    return [...this.parts.values()].map(({ bitmap }) => bitmap);
  }

  /** Has `draw` ask for each of the pictures that it draws, and lets go of what it did not use. */
  drawnWith<T>(draw: () => T): T {
    this.used.clear();
    this.lacking.clear();
    const drawn = draw();
    for (const whole of this.parts.keys()) if (!this.used.has(whole)) this.letGo(whole);
    return drawn;
  }

  /** What there is of a picture to draw it with from there. */
  of(whole: SvgBitmap, shot: FoldVideoShot, size: FoldVideoSize): SvgBitmap {
    const shown = this.failed.has(whole) ? null : partOnStage(whole.sides, shot, size);
    if (!shown || shown.fine <= ENOUGH * whole.fine) return whole;
    const part = this.parts.get(whole);
    const has = part !== undefined && covers(part, shown);
    if (!has || Math.abs(part.fine / shown.fine - 1) > SAME) this.lacking.set(whole, shown);
    if (!has) return whole;
    this.used.add(whole);
    return part;
  }

  /** Makes what the last picture lacked. */
  async make(): Promise<void> {
    if (this.isMaking) return;
    this.isMaking = true;
    await Promise.all(
      [...this.lacking].map(async ([whole, { sides, fine }]) => {
        try {
          const part = await svgBitmap(whole.svg, whole.sides, fine, sides);
          this.letGo(whole);
          this.parts.set(whole, part);
        } catch {
          this.failed.add(whole);
        }
      })
    );
    this.isMaking = false;
    if (this.isOver) this.dispose();
    else this.onMade();
  }

  dispose(): void {
    this.isOver = true;
    for (const whole of this.parts.keys()) this.letGo(whole);
  }

  private letGo(whole: SvgBitmap): void {
    this.parts.get(whole)?.bitmap.close();
    this.parts.delete(whole);
  }
}

const SIDES = ['left', 'right', 'bottom', 'top'] as const;

/** Whether all that shows is in a part, give or take a pixel. */
const covers = ({ sides }: PicturePart, { sides: shown, fine }: PicturePart) =>
  SIDES.every((side) => {
    const out = side === 'left' || side === 'bottom' ? -1 : 1;
    return out * (sides[side] - shown[side]) * fine > -1;
  });

/**
 * The part of a picture that a shot of it has on the stage, out to the next
 * whole pixels, and how many of those one unit of it is there: in all no more
 * than the stage has. Null where none of it is on the stage, or only its edge.
 */
export function partOnStage(
  sides: FoldVideoSides,
  shot: FoldVideoShot,
  size: FoldVideoSize
): PicturePart | null {
  const corners = cornersOf(sides).map(([u, v]) => foldVideoPlacePixel(shot, u, v));
  const nearest = Math.min(...corners.map(([, , far]) => far));
  if (nearest <= 0) return null;
  const inside = (axis: 0 | 1, length: number) => {
    const places = corners.map((corner) => corner[axis] / corner[2] + length / 2);
    const [from, to] = [Math.floor(Math.min(...places)), Math.ceil(Math.max(...places))];
    return [Math.max(0, from) - length / 2, Math.min(length, to) - length / 2] as const;
  };
  const [[left, right], [bottom, top]] = [inside(0, size.width), inside(1, size.height)];
  if (left >= right || bottom >= top) return null;
  const places = cornersOf({ left, right, bottom, top }).map(placeUnder(shot));
  if (!places.every((place) => place !== null)) return null;

  const fine = shot.scale / nearest;
  // A plane that leans has more of it behind a stage than lies on the picture: that is left out.
  const [across, up] = [places.map(([u]) => u), places.map(([, v]) => v)];
  const part = {
    left: Math.max(Math.min(...across), sides.left - 1 / fine),
    right: Math.min(Math.max(...across), sides.right + 1 / fine),
    bottom: Math.max(Math.min(...up), sides.bottom - 1 / fine),
    top: Math.min(Math.max(...up), sides.top + 1 / fine),
  };
  const area = (part.right - part.left) * (part.top - part.bottom);
  const most = Math.sqrt((size.width * size.height) / area);
  return { sides: part, fine: Math.min(fine, most) };
}

const cornersOf = ({ left, right, bottom, top }: FoldVideoSides) =>
  [
    [left, bottom],
    [right, bottom],
    [left, top],
    [right, top],
  ] as const;

/** From a pixel, right of the stage's middle and up from it, to the place of a picture's plane that a shot has there. */
function placeUnder(shot: FoldVideoShot) {
  const [x0, y0, far0] = foldVideoPlacePixel(shot, 0, 0);
  const goesBy = (u: number, v: number) => {
    const [x, y, far] = foldVideoPlacePixel(shot, u, v);
    return [x - x0, y - y0, far - far0] as const;
  };
  const [[xu, yu, farU], [xv, yv, farV]] = [goesBy(1, 0), goesBy(0, 1)];
  return ([x, y]: readonly [number, number]): readonly [number, number] | null => {
    const [a, b, c] = [xu - x * farU, xv - x * farV, x * far0 - x0];
    const [d, e, f] = [yu - y * farU, yv - y * farV, y * far0 - y0];
    const facing = a * e - b * d;
    if (Math.abs(facing) < EDGE_ON * shot.scale ** 2) return null;
    const [u, v] = [(c * e - b * f) / facing, (a * f - c * d) / facing];
    return far0 + u * farU + v * farV > 0 ? [u, v] : null;
  };
}
