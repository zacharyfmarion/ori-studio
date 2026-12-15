import { describe, expect, it } from 'vitest';
import {
  createDiagram,
  DEFAULT_PAGE_SETUP,
  defaultTitleBlockContent,
  insertSteps,
  PAGE_MARGIN_MM_RANGE,
  setPageSetup,
  setTitleBlockContent,
  TITLE_BLOCK_ART_SIZE_DEFAULTS,
  type DiagramDocument,
  type DiagramPageSetup,
  type DiagramPaperSize,
} from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';
import { FIXTURE_FONTS } from '../fonts/diagramFonts.fixtures';
import { FOOTER_MM, HEADER_MM, type DiagramPagesLayout } from './diagramPageLayout';
import { layoutDiagram } from './diagramPages';
import { fontTextSetter } from './fontTextSetter';
import type { PageBox } from './pagePlacement';
import { PRINT_PAPER_MM } from './printPaper';
import { HEADER_GAP_MM, wordsFoot } from './titleBlockColumn';
import { missingTitleBlockParts, modelRoom, resolveTitleBlock } from './titleBlockContent';
import { noteTitleBlockEdit } from './titleBlockEdits';
import {
  ART_LEAST_MM,
  COLUMN_BESIDE_ART_MM,
  titleBlockBand,
  titleBlockParts,
} from './titleBlockGeometry';

/**
 * The title block on narrow paper (Zach, 2026-12-15: "if i make the paper
 * really narrow, the header looks bad ... make it responsive somehow"): the
 * art gives way to the words — drawn narrower beside a column of
 * {@link COLUMN_BESIDE_ART_MM}, then under the words where even that leaves
 * it too little, then left out, and said so, where they leave it no room.
 */

const setter = fontTextSetter(
  (key, weight) => FIXTURE_FONTS.font(key, weight)?.metrics ?? null,
  'sc'
);
const ON = { enabled: true, heightShare: 0.23 };
const SIZES = TITLE_BLOCK_ART_SIZE_DEFAULTS;
const NOTE = [
  'This model is my first creation. The general structure was inspired by an older design, especially its toes.',
  'As my first model it is not optimised and I made some mistakes, but I will try to improve it next time.',
  'I hope you will enjoy folding it. Feel free to contact me for feedback!',
].join(' ');

const right = (box: PageBox) => box.x + box.w;
const foot = (box: PageBox) => box.y + box.h;
const inside = (box: PageBox, around: PageBox) => {
  expect(box.x).toBeGreaterThanOrEqual(around.x - 1e-9);
  expect(box.y).toBeGreaterThanOrEqual(around.y - 1e-9);
  expect(right(box)).toBeLessThanOrEqual(right(around) + 1e-9);
  expect(foot(box)).toBeLessThanOrEqual(foot(around) + 1e-9);
};

/** A page setup with the block on, on a custom sheet `widthMm` × `heightMm`. */
const custom = (
  widthMm: number,
  heightMm: number,
  page: Partial<DiagramPageSetup> = {}
): DiagramPageSetup => ({
  ...DEFAULT_PAGE_SETUP,
  size: 'custom',
  customSize: { widthMm, heightMm },
  titleBlock: ON,
  ...page,
});

/** The parts of the block on `page`, with art. */
const partsOn = (page: DiagramPageSetup) =>
  titleBlockParts(titleBlockBand(page, HEADER_MM, FOOTER_MM)!, { sizes: SIZES, art: true });

/**
 * Twelve linked steps with credits and a long note, on `page`, as the Page pane leaves them: the paper's edit marks
 * the block's words to be measured again (`noteTitleBlockEdit`).
 */
function diagramOn(page: DiagramPageSetup): DiagramDocument {
  const steps = Array.from({ length: 12 }, (_, index) => cpStep(`s${index}`));
  const made = setTitleBlockContent(
    insertSteps(
      createDiagram({
        title: 'Dragon Precreasing Guide',
        newId: () => 'diagram-1',
        titleBlockContent: defaultTitleBlockContent({
          subtitle: 'Origami diagram',
          author: 'Author',
          authorName: 'Your name here',
          steps: 'Steps',
          recommendedPaper: 'Recommended paper',
          paperSize: '30 cm × 30 cm',
        }),
      }),
      steps,
      0
    ),
    { note: NOTE }
  );
  const next = setPageSetup(made, page);
  noteTitleBlockEdit(made, next);
  return next;
}

const firstBlock = (layout: DiagramPagesLayout) => layout.pages[0]!.titleBlock!;

describe('the title block on narrow paper', () => {
  it('leaves every named size’s block at the default margin as it was, and its art beside the words at every margin', () => {
    for (const size of Object.keys(PRINT_PAPER_MM) as DiagramPaperSize[]) {
      for (const orientation of ['portrait', 'landscape'] as const) {
        for (const layout of [{ layout: 'flow' as const }, { layout: 'grid' as const, rows: 3 }]) {
          const page = { ...DEFAULT_PAGE_SETUP, size, orientation, ...layout, titleBlock: ON };
          const label = JSON.stringify({ size, orientation, ...layout });
          const band = titleBlockBand(page, HEADER_MM, FOOTER_MM)!;
          const parts = partsOn(page);
          expect(parts.artAt, label).toBe('beside');
          // As before narrow paper was offered: the pattern at its size, no wider than 45% of the block.
          const side = Math.min(SIZES.patternSize * band.artH, 0.45 * band.block.w);
          expect(parts.column.w, label).toBeCloseTo(band.block.w - side - HEADER_GAP_MM, 9);
          for (const marginMm of [PAGE_MARGIN_MM_RANGE.min, PAGE_MARGIN_MM_RANGE.max])
            expect(partsOn({ ...page, marginMm }).artAt, label).toBe('beside');
        }
      }
    }
  });

  it('keeps the words’ column 60 mm wide beside the art, the art drawn narrower, until that leaves it too little', () => {
    for (let widthMm = 100; widthMm <= 200; widthMm += 2) {
      for (const layout of [{ layout: 'flow' as const }, { layout: 'grid' as const, rows: 3 }]) {
        const page = custom(widthMm, 300, layout);
        const { block } = titleBlockBand(page, HEADER_MM, FOOTER_MM)!;
        const parts = partsOn(page);
        if (block.w >= COLUMN_BESIDE_ART_MM + HEADER_GAP_MM + ART_LEAST_MM) {
          expect(parts.artAt).toBe('beside');
          expect(parts.column.w).toBeGreaterThanOrEqual(COLUMN_BESIDE_ART_MM - 1e-9);
          expect(parts.pattern.w).toBeGreaterThanOrEqual(ART_LEAST_MM - 1e-9);
          expect(parts.pattern.x).toBeCloseTo(right(parts.column) + HEADER_GAP_MM, 9);
        } else {
          expect(parts.artAt).not.toBe('beside');
          expect(parts.column).toEqual(block);
        }
      }
    }
    // 120 mm across: a 96 mm block, its column held at 60.
    expect(partsOn(custom(120, 300)).column.w).toBeCloseTo(COLUMN_BESIDE_ART_MM, 9);
  });

  it('runs the words across a block too narrow for both, and stands the art under them at its right', () => {
    const block = firstBlock(
      layoutDiagram(diagramOn(custom(100, 1000, { layout: 'grid', columns: 1, rows: 6 })), setter)
    );
    const { geometry } = block;
    expect(geometry.artAt).toBe('under');
    expect(geometry.column).toEqual(geometry.block);
    // The title whole, on the block's whole width.
    expect(block.title!.lines.map((line) => line.text).join(' ')).toBe('Dragon Precreasing Guide');
    expect(geometry.artRoom.y).toBeCloseTo(wordsFoot(block) + HEADER_GAP_MM, 9);
    expect(geometry.artRoom.h).toBeGreaterThanOrEqual(ART_LEAST_MM);
    expect(right(geometry.pattern)).toBeCloseTo(right(geometry.block), 9);
    expect(geometry.pattern.y).toBeCloseTo(geometry.artRoom.y, 9);
    inside(geometry.pattern, geometry.artRoom);
    inside(geometry.model, geometry.artRoom);
    inside(geometry.artRoom, geometry.block);
  });

  it('grows the flow’s block for the art under the words, as for the words', () => {
    const layout = layoutDiagram(diagramOn(custom(100, 300, { layout: 'flow' })), setter);
    const block = firstBlock(layout);
    const { geometry } = block;
    expect(geometry.artAt).toBe('under');
    // Past the words' foot, the art: as tall as the block's share or its width, or what half the page leaves it.
    expect(geometry.artRoom.h).toBeGreaterThanOrEqual(ART_LEAST_MM);
    expect(foot(geometry.artRoom)).toBeLessThanOrEqual(foot(geometry.block) + 1e-9);
    expect(layout.titleBlockRoom).toBeGreaterThan(
      wordsFoot(block) - geometry.block.y + ART_LEAST_MM
    );
  });

  it('leaves the art out where the words leave it no room, draws none of it, and says so on the Pages view', () => {
    const document = diagramOn(custom(100, 300, { layout: 'grid', columns: 1, rows: 3 }));
    const block = firstBlock(layoutDiagram(document, setter));
    expect(block.geometry.artAt).toBe('cut');
    const content = resolveTitleBlock(document);
    expect(content.pattern.scene).not.toBeNull();
    expect(modelRoom(block.geometry, content).box.w).toBe(0);
    const marks = missingTitleBlockParts(block, content, null);
    expect(marks.map(({ room }) => room)).toEqual(['cut']);
    expect(marks[0]!.missing).toEqual([
      { part: 'pattern', step: null, number: null, cut: true },
      { part: 'model', step: null, number: null, cut: true },
    ]);
    // The tag hangs under the block's foot, over nothing it prints.
    expect(marks[0]!.box.y).toBeCloseTo(foot(block.geometry.column), 9);
  });
});
