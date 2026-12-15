/**
 * Where the first page's title block goes, and its art (`implementation-plans/
 * diagram-title-block.md`, sections 2 and 3, and Phase 1c), in mm from the
 * page's top left.
 *
 * Two answers, kept apart. The band ({@link titleBlockBand}) is layout: a
 * band across the top of the first page, from margin to margin, as tall as
 * the page setup says (`DiagramPageSetup.titleBlock`) — in the flow, its
 * share of the printable height; on a grid, the whole rows nearest that share
 * ({@link blockRows}) and the header's room above them, so that every page
 * keeps one cell. In the flow it grows past its share where its words need
 * the room ({@link grownTitleBlockBand}, Zach, 2026-10-15). The first page's
 * steps start under it, and nothing else here moves them.
 *
 * The parts ({@link titleBlockParts}) are look, which may change for every
 * file, at the band's share whatever its words grew it to: the crease
 * pattern a square at the band's top right, the finished
 * model standing on its lower-left corner, each as large as the content's
 * sizes say ({@link fittedArtSizes}), and the text column from the left
 * margin to the pattern, {@link HEADER_GAP_MM} short of it
 * (`titleBlockColumn.ts` sets it). The model is drawn on top of the column
 * where it reaches it, and never moves a word (Zach, 2026-10-15). They read
 * the band and the sizes, never what the block shows, so choosing another
 * model, or none for one part, reflows nothing. With none for both, the block
 * has no art and the column runs from margin to margin (Zach, 2026-12-11):
 * its words are measured again across it (`titleBlockWordsKey`). The same on
 * a left page and a right one.
 *
 * On narrow paper (Zach, 2026-12-15: "if i make the paper really narrow, the
 * header looks bad ... make it responsive somehow") the art gives way to the
 * words: it is drawn smaller, so the column keeps {@link COLUMN_BESIDE_ART_MM};
 * where that would leave it under {@link ART_LEAST_MM}, the words run the
 * block's whole width and the art stands under them, in the room their foot
 * leaves (`setTitleBlock`), or is left out where that is too little.
 *
 * Pure.
 */
import type { DiagramPageSetup } from '../document/diagramDocument';
import type { TextSetter } from './diagramPageLayout';
import type { PageBox } from './pagePlacement';
import { blockRows, hasTitleBlock } from './pagePlan';
import { printPaper } from './printPaper';
import {
  HEADER_GAP_MM,
  setTitleBlock,
  titleBlockLookOf,
  titleBlockTextMm,
  wordsFoot,
  type DiagramTitles,
  type LayoutTitleBlock,
  type TitleBlockLook,
} from './titleBlockColumn';

/** Neither the crease pattern's square nor the model's box is wider than this share of the band: a grid of two rows gives the band half the page. */
const ART_WIDTH_SHARE = 0.45;
/**
 * The narrowest the words' column stands beside the art, mm: where the art at its size would leave it less, the art
 * is drawn narrower. No named size's block at the default margin comes near it: A5's column is 87 mm.
 */
export const COLUMN_BESIDE_ART_MM = 60;
/**
 * The smallest the art is drawn, mm: beside the words, where a column of {@link COLUMN_BESIDE_ART_MM} would leave it
 * less, it stands under them instead; under them, where their foot leaves it less room, it is left out.
 */
export const ART_LEAST_MM = 20;
/** The model's box: at most this many times as wide as tall (J1b's crane is 1.1). */
const MODEL_ASPECT = 1.1;
/** Where the pattern's lower-left corner stands in the model's box, as shares of it from its top left: J1b's. */
const MODEL_ANCHOR: PictureAlign = { x: 0.27, y: 0.66 };
/**
 * How far inside the model's picture the pattern's corner stays at the least, as a share of the picture from each
 * side: the sizes that leave it less ({@link fittedArtSizes}) are not drawn, nor offered ({@link artSizeLimits}).
 */
export const MODEL_COVER = 0.2;

/** The band: layout, read from the page setup alone. */
export interface TitleBlockBand {
  /** From margin to margin and down from the top margin. */
  block: PageBox;
  /** How many of a grid's rows it takes; none in the flow. */
  rows: number;
  /**
   * How tall its share makes it: what the art's sizes are shares of, and stand in from the block's top. The block
   * itself is taller where its words grew it ({@link grownTitleBlockBand}); the art stays as it was.
   */
  artH: number;
}

/** The model's height and the pattern's side, each a share of the band's height (`titleBlockArtSizes`). */
export interface TitleBlockSizes {
  modelSize: number;
  patternSize: number;
}

/** Where a picture stands in a box larger than it, as shares of the room it leaves: 0 at the box's left or top, 1 at its right or foot. */
export interface PictureAlign {
  x: number;
  y: number;
}

/** The band and the parts in it. */
export interface TitleBlockGeometry extends TitleBlockBand {
  /** The crease pattern's square, at the band's top right. */
  pattern: PageBox;
  /** The model's box, in front of the pattern, on its lower-left corner. */
  model: PageBox;
  /**
   * Where the pattern's lower-left corner stands in the model's box, as shares of it, and so where the model's
   * picture is set in its box: the corner stands at the same shares of the picture, whatever its shape.
   */
  modelAlign: PictureAlign;
  /**
   * The text column: from the left margin to {@link HEADER_GAP_MM} short of the pattern as its size says, as tall as
   * the band; to the right margin where the block has no art ({@link TitleBlockLook.art}), or its art stands under
   * the words. The model's size never moves it: the model is drawn on top of it where they meet.
   */
  column: PageBox;
  /**
   * Where the art stands: `beside` the column, at the band's top right; `under` it, where the block is too narrow
   * for both side by side — the words across the whole block, the art in the room their foot leaves
   * (`setTitleBlock`); `cut` where that room is under {@link ART_LEAST_MM}: none is drawn, and the Pages view says so.
   */
  artAt: 'beside' | 'under' | 'cut';
  /**
   * The room the art is fitted in, its sizes shares of its height: beside the words, the band's share at its top
   * ({@link TitleBlockBand.artH}); under them, the room under their foot, as tall as the art is drawn — none where
   * it is cut.
   */
  artRoom: PageBox;
}

/**
 * The first page's title block band under `setup`, with the header and
 * footer the layout keeps on every page (`headMm`, `footMm`), which a grid's
 * rows are cut under; null where the page has none ({@link hasTitleBlock}).
 */
export function titleBlockBand(
  setup: DiagramPageSetup,
  headMm: number,
  footMm: number
): TitleBlockBand | null {
  if (!hasTitleBlock(setup)) return null;
  const { widthMm: W, heightMm: H, marginMm: m } = printPaper(setup);
  const rows = setup.layout === 'flow' ? 0 : blockRows(setup);
  const printable = H - 2 * m;
  const height =
    setup.layout === 'flow'
      ? setup.titleBlock.heightShare * printable
      : headMm + (rows * (printable - headMm - footMm)) / setup.rows;
  return { block: { x: m, y: m, w: W - 2 * m, h: height }, rows, artH: height };
}

/** `band` grown to `heightMm` (`grownTitleBlockMm`), its art where it was; as it is where that is none. */
export function grownTitleBlockBand(band: TitleBlockBand, heightMm: number | null): TitleBlockBand {
  return heightMm === null ? band : { ...band, block: { ...band.block, h: heightMm } };
}

/**
 * The parts of a band at `look`'s sizes, as {@link fittedArtSizes} draws them: the
 * art in the band's share ({@link TitleBlockBand.artH}, {@link artIn}), no
 * wider than {@link ART_WIDTH_SHARE} of the band nor than leaves the column
 * {@link COLUMN_BESIDE_ART_MM}; and the text column, the block's height, to
 * {@link HEADER_GAP_MM} short of the pattern as `sizes` says it. Where a
 * pair the sliders do not offer draws the pattern smaller, the column still
 * ends at the pattern said, so that nothing of the model's moves a word.
 * Where the block has no art, the column is the block's width: the pattern's
 * and the model's boxes are where they would stand, and nothing is drawn in
 * them. Where the column would leave the art under {@link ART_LEAST_MM}, the
 * column is the block's width and the art stands under the words, where
 * `setTitleBlock` puts it ({@link artUnder}).
 */
export function titleBlockParts(
  band: TitleBlockBand,
  { sizes, art }: Pick<TitleBlockLook, 'sizes' | 'art'>
): TitleBlockGeometry {
  const { block, artH } = band;
  const end = block.x + block.w;
  const whole = { x: block.x, y: block.y, w: block.w, h: block.h };
  const share = { x: block.x, y: block.y, w: block.w, h: artH };
  // With no art, its boxes stand where they would at its share of the band, and nothing is drawn in them.
  const widest = art
    ? Math.min(block.w * ART_WIDTH_SHARE, block.w - COLUMN_BESIDE_ART_MM - HEADER_GAP_MM)
    : block.w * ART_WIDTH_SHARE;
  // Placed for now at the block's top: `setTitleBlock` puts it under the words once they are set.
  if (art && widest < ART_LEAST_MM) return artUnder({ ...band, column: whole }, block.y, sizes);
  const columnEnd = art ? end - Math.min(sizes.patternSize * artH, widest) - HEADER_GAP_MM : end;
  return {
    ...band,
    ...artIn(share, sizes, widest),
    column: { ...whole, w: Math.max(0, columnEnd - block.x) },
    artAt: 'beside',
    artRoom: share,
  };
}

/**
 * The art of a block too narrow for it beside the words, under them: their
 * foot at `wordsFoot`, the art {@link HEADER_GAP_MM} under it in a room as
 * tall as the band's share, the room left in the block, or the block's width,
 * whichever is least ({@link artIn}, at the block's right); cut where that is
 * under {@link ART_LEAST_MM}.
 */
export function artUnder(
  geometry: TitleBlockBand & Pick<TitleBlockGeometry, 'column'>,
  wordsFoot: number,
  sizes: TitleBlockSizes
): TitleBlockGeometry {
  const { block, artH } = geometry;
  const top = wordsFoot + HEADER_GAP_MM;
  const side = Math.min(artH, block.y + block.h - top, block.w);
  const room = { x: block.x, y: top, w: block.w, h: Math.max(0, side) };
  if (side < ART_LEAST_MM) {
    const none = { x: block.x + block.w, y: top, w: 0, h: 0 };
    return {
      ...geometry,
      pattern: none,
      model: none,
      modelAlign: { x: 0, y: 0 },
      artAt: 'cut',
      artRoom: { ...room, h: 0 },
    };
  }
  return { ...geometry, ...artIn(room, sizes, block.w), artAt: 'under', artRoom: room };
}

/**
 * The art in `room`, at `sizes`' shares of its height as {@link fittedArtSizes}
 * draws them: the pattern's square, `patternSize` of it on a side, its top on
 * the room's and its right on the room's; the model's box, `modelSize` of it
 * tall and at most {@link MODEL_ASPECT} times as wide, standing on the
 * pattern's lower-left corner — the corner {@link MODEL_ANCHOR} into it, or
 * as near that as keeps the box in the room. Neither wider than `widest`.
 */
function artIn(
  room: PageBox,
  sizes: TitleBlockSizes,
  widest: number
): Pick<TitleBlockGeometry, 'pattern' | 'model' | 'modelAlign'> {
  const foot = room.y + room.h;
  const end = room.x + room.w;
  const { modelSize, patternSize } = fittedArtSizes(sizes);
  const side = Math.max(0, Math.min(patternSize * room.h, widest));
  const pattern = { x: end - side, y: room.y, w: side, h: side };
  const corner = { x: pattern.x, y: pattern.y + side };
  const h = modelSize * room.h;
  const w = Math.max(0, Math.min(h * MODEL_ASPECT, widest));
  const x = clamp(corner.x - MODEL_ANCHOR.x * w, room.x, end - w);
  const y = clamp(corner.y - MODEL_ANCHOR.y * h, room.y, foot - h);
  const model = { x, y, w, h };
  const modelAlign = { x: (corner.x - x) / w, y: (corner.y - y) / h };
  return { pattern, model, modelAlign };
}

/**
 * The block as the first page prints it, in `band`: its parts ({@link titleBlockParts}) with its words set in them
 * (`setTitleBlock`), and where the block is too narrow for its art beside the words, the art under them
 * ({@link artUnder}).
 */
export function layoutTitleBlock(
  band: TitleBlockBand,
  titles: DiagramTitles,
  setter: TextSetter
): LayoutTitleBlock {
  const look = titleBlockLookOf(titles);
  const parts = titleBlockParts(band, look);
  const set = setTitleBlock(parts, titles, setter);
  return parts.artAt === 'beside'
    ? set
    : { ...set, geometry: artUnder(parts, wordsFoot(set), look.sizes) };
}

/** The steps the room for the block's words is measured to: an edit of them that moves it less re-packs nothing. */
export const TITLE_BLOCK_ROOM_STEP_MM = 0.5;

/**
 * The room the block's words need in `band` at J1b's sizes (`titleBlockTextMm`), up to the next half millimetre:
 * what the store keeps after an edit of them (`DiagramTitleBlockContent.room`), and what the flow's block grows to
 * past its share (`grownTitleBlockMm`). Read across the column the band's share leaves, which its growing never
 * changes: the art keeps its size. With no art, across the whole block. Where the art stands under the words
 * ({@link artUnder}), the room holds it too, as large as it is drawn there with room to spare, so that the flow's
 * block grows for it as for them.
 */
export function titleBlockRoom(
  band: TitleBlockBand,
  titles: DiagramTitles,
  setter: TextSetter
): number {
  const { column, artAt, block, artH } = titleBlockParts(band, titleBlockLookOf(titles));
  const words = titleBlockTextMm(column, titles, setter);
  const art = artAt === 'beside' ? 0 : HEADER_GAP_MM + Math.min(artH, block.w);
  return Math.ceil((words + art) / TITLE_BLOCK_ROOM_STEP_MM - 1e-9) * TITLE_BLOCK_ROOM_STEP_MM;
}

/**
 * The sizes as the block draws them: as said, unless the pattern is so tall
 * that the model, kept in the band, would leave its lower-left corner less
 * than {@link MODEL_COVER} of its height above its foot — then the pattern
 * is drawn as tall as leaves it that ({@link artSizeLimits}).
 */
export function fittedArtSizes(sizes: TitleBlockSizes): TitleBlockSizes {
  return {
    modelSize: sizes.modelSize,
    patternSize: Math.min(sizes.patternSize, artSizeLimits(sizes).patternSize),
  };
}

/**
 * The largest each size may be with the other as it is, so that the model
 * covers the pattern's lower-left corner: the pattern's foot at least
 * {@link MODEL_COVER} of the model's height above the band's.
 */
export function artSizeLimits(sizes: TitleBlockSizes): TitleBlockSizes {
  return {
    modelSize: Math.min(1, (1 - sizes.patternSize) / MODEL_COVER),
    patternSize: Math.min(1, 1 - MODEL_COVER * sizes.modelSize),
  };
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}
