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
 * model, or none for the model, reflows nothing. With none for the crease
 * pattern, the model stands over the band's right end, centred on it, and the
 * band and the subtitle's rule run the block's width (Zach, 2026-12-15:
 * "have the title bar be full width ... the model kind of be like overlapping
 * it and centered"; {@link modelAloneParts}) — beside the words; where the art
 * stands under the title, the model alone fills its room beside the credits
 * ({@link modelAloneIn}). With none for both, the block
 * has no art and the column runs from margin to margin (Zach, 2026-12-11):
 * its words are measured again across it (`titleBlockWordsKey`). The same on
 * a left page and a right one.
 *
 * On narrow paper (Zach, 2026-12-15: "if i make the paper really narrow, the
 * header looks bad ... make it responsive somehow") the art gives way to the
 * words: it is drawn smaller, so the column keeps {@link COLUMN_BESIDE_ART_MM};
 * where that would leave it under {@link ART_LEAST_MM}, the subtitle, the
 * band and the note run the block's whole width, and between the band and
 * the note stand two columns — the credits, one to a row, and the art, drawn
 * as small as it must be to fit (Zach, 2026-12-15; {@link underTitle}).
 * Where even that leaves the art too little room, it is left out, and the
 * Pages view says so.
 *
 * Pure.
 */
import type { DiagramPageSetup } from '../document/diagramDocument';
import { TITLE_BLOCK_ART_SIZE_DEFAULTS } from '../document/pageRanges';
import type { TextSetter } from './diagramPageLayout';
import type { PageBox } from './pagePlacement';
import { blockRows, hasTitleBlock } from './pagePlan';
import { printPaper } from './printPaper';
import {
  HEADER_GAP_MM,
  setTitleBlock,
  titleBlockLookOf,
  titleBlockTextMm,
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
 * less, it stands under the title instead, beside the credits; there, where the block leaves it less room, it is
 * left out.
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
  /**
   * The model's box, in front of the pattern, on its lower-left corner; where it stands on the band (`band`), over the
   * band's right end, placed there once the band is (`setTitleBlock`); alone under the title, the art's room, or as
   * much of it as its size says ({@link modelAloneIn}).
   */
  model: PageBox;
  /**
   * Where the pattern's lower-left corner stands in the model's box, as shares of it, and so where the model's
   * picture is set in its box: the corner stands at the same shares of the picture, whatever its shape.
   */
  modelAlign: PictureAlign;
  /**
   * The text column: from the left margin to {@link HEADER_GAP_MM} short of the pattern as its size says, as tall as
   * the band; to the right margin where the block has no art ({@link TitleBlockLook.art}), or its art stands under
   * the title. The model's size never moves it: the model is drawn on top of it where they meet.
   */
  column: PageBox;
  /**
   * Where the credits are set: the column, in rows across it; where the art stands under the title, the column's
   * left, {@link HEADER_GAP_MM} short of the art's room, one credit to a row.
   */
  creditsColumn: PageBox;
  /**
   * Where the art stands: `beside` the column, at the band's top right; `under` the title, where the block is too
   * narrow for both side by side — at the right of the credits, which stand one to a row ({@link underTitle}); `cut`
   * where that leaves it under {@link ART_LEAST_MM}: none is drawn, the words are set as with none, and the Pages view
   * says so; on the `band`, where the art is the model alone and would stand beside the words ({@link modelAloneParts}).
   */
  artAt: 'beside' | 'under' | 'cut' | 'band';
  /**
   * The room the art is fitted in, its sizes shares of its height: beside the words, the band's share at its top
   * ({@link TitleBlockBand.artH}); under the title, a square at the block's right from the credits' top, as tall as
   * the block's foot leaves it (`setTitleBlock`) — none where it is cut. On the band, the band's share the model's
   * size is read from, where it would stand beside the words.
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
 * art stands under the title, beside the credits ({@link underTitle}). Where
 * the art is the model alone, it stands on the band beside the words
 * ({@link modelAloneParts}), and under the title fills the art's room
 * ({@link modelAloneIn}).
 */
export function titleBlockParts(
  band: TitleBlockBand,
  look: Pick<TitleBlockLook, 'sizes' | 'art' | 'modelOnly'>
): TitleBlockGeometry {
  const parts = artParts(band, look);
  if (!look.modelOnly || parts.artAt === 'cut') return parts;
  if (parts.artAt === 'under') return { ...parts, ...modelAloneIn(parts.artRoom, look.sizes) };
  return modelAloneParts(parts);
}

/**
 * The parts where the block's art is its model alone (`TitleBlockLook.modelOnly`; Zach, 2026-12-15) and would stand
 * beside the words: the model as large as it would stand there, over the band's right end and centred on it — the
 * band and the subtitle's rule run the block's width, and the title gives way to it (`setTitleBlock` places it once
 * the band is set). The credits and the note stand where they stand beside the art, so that a model taller than the
 * band, hanging under it, reaches none of them as the pattern would not.
 */
function modelAloneParts(parts: TitleBlockGeometry): TitleBlockGeometry {
  return { ...parts, modelAlign: { x: 1, y: 0.5 }, artAt: 'band' };
}

/**
 * The model alone in the art's `room` under the title, beside the credits (Zach, 2026-12-16: "show the model filling
 * the area in the right column next to the credits (same as we do when we are showing a crease pattern) instead of
 * putting the design in the header"): the room itself at the model's default size and over, as the pattern and the
 * model fill it at theirs; under that, smaller in proportion, its top right on the room's. Its picture stands at the
 * box's top right, as the pattern would. The pattern's square stays where it would stand, and nothing is drawn in it.
 */
function modelAloneIn(
  room: PageBox,
  sizes: TitleBlockSizes
): Pick<TitleBlockGeometry, 'pattern' | 'model' | 'modelAlign'> {
  const k = Math.min(1, sizes.modelSize / TITLE_BLOCK_ART_SIZE_DEFAULTS.modelSize);
  const [w, h] = [room.w * k, room.h * k];
  return {
    pattern: artIn(room, sizes, room.w).pattern,
    model: { x: room.x + room.w - w, y: room.y, w, h },
    modelAlign: { x: 1, y: 0 },
  };
}

/** The parts with the art at its size: beside the words, under the title, or cut ({@link titleBlockParts}). */
function artParts(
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
  if (art && widest < ART_LEAST_MM) return underTitle(band, sizes);
  const columnEnd = art ? end - Math.min(sizes.patternSize * artH, widest) - HEADER_GAP_MM : end;
  const column = { ...whole, w: Math.max(0, columnEnd - block.x) };
  return {
    ...band,
    ...artIn(share, sizes, widest),
    column,
    creditsColumn: column,
    artAt: 'beside',
    artRoom: share,
  };
}

/**
 * The parts of a block too narrow for its art beside the words (Zach,
 * 2026-12-15: "two columns under the title, left col is the credits, one per
 * row, and right col is the crease pattern + model"): the subtitle, the band
 * and the note across the block; under the band, the art's square at the
 * block's right, as wide as the band's share is tall or half the block, less
 * the gap between, whichever is less — the art at its size where that has
 * room for it, smaller where not — and the credits' column left of it,
 * {@link HEADER_GAP_MM} short. The square's top and height wait on the words:
 * `setTitleBlock` stands it on the credits' top, as tall as it is wide or as
 * the block's foot leaves it once the note has its first line, and
 * {@link layoutTitleBlock} draws the art in it then, smaller where it is
 * shorter; placed for now at the block's top. Under {@link ART_LEAST_MM}
 * across, the art is cut ({@link artCut}).
 */
function underTitle(band: TitleBlockBand, sizes: TitleBlockSizes): TitleBlockGeometry {
  const { block, artH } = band;
  const side = Math.min(artH, (block.w - HEADER_GAP_MM) / 2);
  if (side < ART_LEAST_MM) return artCut(band);
  const whole = { x: block.x, y: block.y, w: block.w, h: block.h };
  const room = { x: block.x + block.w - side, y: block.y, w: side, h: side };
  return {
    ...band,
    ...artIn(room, sizes, side),
    column: whole,
    creditsColumn: { ...whole, w: block.w - side - HEADER_GAP_MM },
    artAt: 'under',
    artRoom: room,
  };
}

/** A block with no room for its art: none drawn, and its words set across it as with none; the Pages view says so. */
function artCut(band: TitleBlockBand): TitleBlockGeometry {
  const { block } = band;
  const whole = { x: block.x, y: block.y, w: block.w, h: block.h };
  const none = { x: block.x + block.w, y: block.y, w: 0, h: 0 };
  return {
    ...band,
    pattern: none,
    model: none,
    modelAlign: { x: 0, y: 0 },
    column: whole,
    creditsColumn: whole,
    artAt: 'cut',
    artRoom: none,
  };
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
 * (`setTitleBlock`), and where the art stands under the title, the art drawn in the room the words leave it beside the
 * credits — the model alone filling it where the pattern is None ({@link modelAloneIn}) — or, where that is under
 * {@link ART_LEAST_MM}, none, and the words set again as with none ({@link artCut}).
 */
export function layoutTitleBlock(
  band: TitleBlockBand,
  titles: DiagramTitles,
  setter: TextSetter
): LayoutTitleBlock {
  const look = titleBlockLookOf(titles);
  const parts = titleBlockParts(band, look);
  const set = setTitleBlock(parts, titles, setter);
  if (parts.artAt !== 'under') return set;
  const room = set.geometry.artRoom;
  if (room.h < ART_LEAST_MM) return setTitleBlock(artCut(band), titles, setter);
  const art = look.modelOnly ? modelAloneIn(room, look.sizes) : artIn(room, look.sizes, room.w);
  return { ...set, geometry: { ...set.geometry, ...art } };
}

/** The steps the room for the block's words is measured to: an edit of them that moves it less re-packs nothing. */
export const TITLE_BLOCK_ROOM_STEP_MM = 0.5;

/**
 * The room the block's words need in `band` at J1b's sizes (`titleBlockTextMm`), up to the next half millimetre:
 * what the store keeps after an edit of them (`DiagramTitleBlockContent.room`), and what the flow's block grows to
 * past its share (`grownTitleBlockMm`). Read across the column the band's share leaves, which its growing never
 * changes: the art keeps its size. With no art, across the whole block. Where the art stands under the title, beside
 * the credits ({@link underTitle}), the room holds it too, as large as its square, so that the flow's block grows for
 * it as for them.
 */
export function titleBlockRoom(
  band: TitleBlockBand,
  titles: DiagramTitles,
  setter: TextSetter
): number {
  const words = titleBlockTextMm(titleBlockParts(band, titleBlockLookOf(titles)), titles, setter);
  return Math.ceil(words / TITLE_BLOCK_ROOM_STEP_MM - 1e-9) * TITLE_BLOCK_ROOM_STEP_MM;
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
