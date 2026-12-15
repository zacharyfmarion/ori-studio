/**
 * Enlarge arrows where a page prints them (Revision 2, Z3): the layout's
 * places (`placeTurns`), and one more step only the page can take, since
 * only it knows where each picture lands in its room — an arrow standing
 * alone in the gutter of a row it shares with the area's step is lifted to
 * the area's printed height, its box kept inside both pictures' vertical
 * overlap and below both steps' numbers. Beside a turn, or across a row or a
 * page, it stays where the layout put it; so does one the lift would stand on
 * a step's number, picture or caption it stood clear of, as a flow page's
 * lane can stand it over a picture's width, above it (the whale, 2026-12-09).
 *
 * The composer lifts them from the pictures it draws; the Pages view, for
 * their hit targets, through {@link liftedZoomArrows}, from the same two.
 *
 * Pure: no DOM, no store.
 */
import { PT_PER_MM } from '../../lib/paper/paperSvg';
import {
  isKnownAnnotation,
  type DiagramAsset,
  type DiagramStep,
  type DiagramStyle,
} from '../document/diagramDocument';
import type { LayoutPage, LayoutZoomArrow } from './diagramPageLayout';
import { cellHasPart, partBox, type PageBox } from './pagePlacement';
import { cellPicture, type CellPicture, type PictureText } from './pagePictures';

/** An enlarge arrow as its page prints it: the layout's, lifted to its area where it stands alone beside it. */
export type PlacedZoomArrow = LayoutZoomArrow;

/**
 * The page's arrows, each lifted where it may be: `pictureOf` gives the
 * picture a page cell (by its index on the page) draws, as the page places it.
 */
export function placedZoomArrows(
  page: LayoutPage,
  steps: ReadonlyMap<string, DiagramStep>,
  pictureOf: (cellIndex: number) => CellPicture | null
): PlacedZoomArrow[] {
  return page.zoomArrows.map((arrow) => {
    if (!arrow.liftable) return arrow;
    const areaIndex = page.cells.findIndex((cell) => cell.stepId === arrow.areaStepId);
    const nextIndex = page.cells.findIndex((cell) => cell.stepId === arrow.beforeStepId);
    const area = steps
      .get(arrow.areaStepId)
      ?.annotations.find(
        (annotation) => annotation.id === arrow.areaId && isKnownAnnotation(annotation)
      );
    if (areaIndex < 0 || nextIndex < 0 || !area || !isKnownAnnotation(area)) return arrow;
    const [areaPicture, nextPicture] = [pictureOf(areaIndex), pictureOf(nextIndex)];
    if (!areaPicture || !nextPicture) return arrow;
    const { framePt } = areaPicture;
    // The area's centre as it prints: on its step's frame, as every mark is.
    const centre = (framePt.y + area.from[1] * Math.max(framePt.width, framePt.height)) / PT_PER_MM;
    const mm = (picture: CellPicture) => ({
      top: picture.boundsPt.y / PT_PER_MM,
      bottom: (picture.boundsPt.y + picture.boundsPt.height) / PT_PER_MM,
    });
    const [a, b] = [mm(areaPicture), mm(nextPicture)];
    // Both pictures' overlap, below both numbers — the top of a picture box, which stands under its number — the
    // one at the gutter's side either step's, by which way the row reads.
    const pair = [page.cells[areaIndex]!, page.cells[nextIndex]!];
    const numbers = Math.max(
      ...pair.map((cell) =>
        cell.placed && cellHasPart(cell, 'number')
          ? partBox(cell, 'number').y + partBox(cell, 'number').h
          : cell.pictureMm.y
      )
    );
    const top = Math.max(a.top, b.top, numbers);
    const bottom = Math.min(a.bottom, b.bottom);
    const half = arrow.box.h / 2;
    // A step placed by hand may leave no overlap to hold it: it stays where the layout put it.
    if (bottom < top + arrow.box.h && pair.some((cell) => cell.placed)) return arrow;
    // Clear of the numbers first, where the overlap is too short to hold it.
    const y = Math.max(top + half, Math.min(centre, bottom - half));
    if (!Number.isFinite(y)) return arrow;
    // Where lifted it would stand on a step's number, picture or caption, kept where the layout put it: on any, where
    // a step is placed by hand; on every page, on one it stood clear of there.
    const boxAt = (middle: number) => ({
      x: arrow.at.x - arrow.box.w / 2,
      y: middle - half,
      ...arrow.box,
    });
    const [lifted, laid] = [boxAt(y), boxAt(arrow.at.y)];
    const handPlaced = page.cells.some((cell) => cell.placed);
    const blocked = page.cells.some((cell) =>
      (['number', 'picture', 'text'] as const).some((part) => {
        const b = partBox(cell, part);
        return overlaps(lifted, b) && (handPlaced || !overlaps(laid, b));
      })
    );
    return blocked ? arrow : { ...arrow, at: { x: arrow.at.x, y } };
  });
}

/** Whether `g` overlaps `b`, a box with an area: boxes that only touch do not. */
function overlaps(g: PageBox, b: PageBox): boolean {
  return (
    b.w > 0 && b.h > 0 && g.x < b.x + b.w && g.x + g.w > b.x && g.y < b.y + b.h && g.y + g.h > b.y
  );
}

/**
 * The page's arrows as {@link placedZoomArrows} lifts them, each lifted one's
 * two pictures drawn as the page draws them: for a surface that shows where
 * the arrows print without composing the page.
 */
export function liftedZoomArrows(
  page: LayoutPage,
  steps: ReadonlyMap<string, DiagramStep>,
  assets: Readonly<Record<string, DiagramAsset>>,
  style: DiagramStyle,
  text: PictureText
): PlacedZoomArrow[] {
  if (!page.zoomArrows.some((arrow) => arrow.liftable)) return page.zoomArrows;
  const pictures = new Map<number, CellPicture | null>();
  return placedZoomArrows(page, steps, (index) => {
    if (!pictures.has(index)) {
      const cell = page.cells[index]!;
      const step = steps.get(cell.stepId);
      pictures.set(index, step ? cellPicture(step, assets, style, cell, `c${index}-`, text) : null);
    }
    return pictures.get(index)!;
  });
}
