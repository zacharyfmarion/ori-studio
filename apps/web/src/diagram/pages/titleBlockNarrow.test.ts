import { describe, expect, it } from 'vitest';
import {
  createDiagram,
  DEFAULT_PAGE_SETUP,
  defaultTitleBlockContent,
  insertSteps,
  PAGE_MARGIN_MM_RANGE,
  setPageSetup,
  setTitleBlockContent,
  stepById,
  TITLE_BLOCK_ART_SIZE_DEFAULTS,
  TITLE_BLOCK_ART_SIZE_RANGE,
  type DiagramDocument,
  type DiagramPageSetup,
  type DiagramPaperSize,
  type DiagramTitleBlockContentPatch,
} from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';
import { FIXTURE_FONTS } from '../fonts/diagramFonts.fixtures';
import { FOOTER_MM, HEADER_MM, type DiagramPagesLayout } from './diagramPageLayout';
import { layoutDiagram } from './diagramPages';
import { fontTextSetter } from './fontTextSetter';
import type { PageBox } from './pagePlacement';
import { PRINT_PAPER_MM } from './printPaper';
import { CAP_HEIGHT, DESCENT, HEADER_GAP_MM, wordsFoot } from './titleBlockColumn';
import { missingTitleBlockParts, modelRoom, resolveTitleBlock } from './titleBlockContent';
import { emptyStep, uploadStep } from './titleBlock.fixtures';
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
 * {@link COLUMN_BESIDE_ART_MM}; where even that leaves it too little, under
 * the title in a column of its own beside the credits, which stand one to a
 * row ("two columns under the title"); left out, and said so, where the block
 * leaves it no room.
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
  titleBlockParts(titleBlockBand(page, HEADER_MM, FOOTER_MM)!, {
    sizes: SIZES,
    art: true,
    modelOnly: false,
  });

/**
 * Twelve linked steps with credits and a long note, or `content`'s, on `page`, as the Page pane leaves them: the
 * paper's edit marks the block's words to be measured again (`noteTitleBlockEdit`).
 */
function diagramOn(
  page: DiagramPageSetup,
  content: DiagramTitleBlockContentPatch = {}
): DiagramDocument {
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
    { note: NOTE, ...content }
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

  it('sets the subtitle, the band and the note across a block too narrow for both, and between them the credits one to a row beside the art', () => {
    const block = firstBlock(
      layoutDiagram(diagramOn(custom(100, 1000, { layout: 'grid', columns: 1, rows: 6 })), setter)
    );
    const { geometry, credits, note } = block;
    expect(geometry.artAt).toBe('under');
    expect(geometry.column).toEqual(geometry.block);
    // The title whole, on the block's whole width.
    expect(block.band.w).toBe(geometry.block.w);
    expect(block.title!.lines.map((line) => line.text).join(' ')).toBe('Dragon Precreasing Guide');
    // The art's square at the block's right, half the block less the gap between; the credits' column left of it.
    const room = geometry.artRoom;
    expect(room.w).toBeCloseTo((geometry.block.w - HEADER_GAP_MM) / 2, 9);
    expect(room.h).toBeCloseTo(room.w, 9);
    expect(right(room)).toBeCloseTo(right(geometry.block), 9);
    expect(geometry.creditsColumn.x).toBe(geometry.block.x);
    expect(right(geometry.creditsColumn)).toBeCloseTo(room.x - HEADER_GAP_MM, 9);
    // One credit to a row, from the column's left, no divider between; the art's top on the first one's.
    const { columns } = credits!;
    expect(columns.map(({ value }) => value.text)).toEqual([
      'Your name here',
      '12',
      '30 cm × 30 cm',
    ]);
    expect(columns.every(({ x }) => x === geometry.block.x)).toBe(true);
    expect(columns[0]!.top).toBeLessThan(columns[1]!.top);
    expect(columns[1]!.top).toBeLessThan(columns[2]!.top);
    expect(credits!.dividers).toEqual([]);
    expect(room.y).toBeCloseTo(columns[0]!.top, 9);
    // The art in its square, clear of the credits.
    expect(geometry.pattern.y).toBeCloseTo(room.y, 9);
    inside(geometry.pattern, room);
    inside(geometry.model, room);
    expect(geometry.model.x).toBeGreaterThanOrEqual(right(geometry.creditsColumn) + HEADER_GAP_MM);
    // The note under the two, across the block.
    expect(note!.top).toBeGreaterThanOrEqual(foot(room));
    expect(note!.top).toBeGreaterThan(columns[2]!.valueBaseline);
    expect(Math.max(...note!.lines.map((line) => line.widthMm))).toBeGreaterThan(
      geometry.creditsColumn.w
    );
  });

  it('fills the art’s room beside the credits with a model alone, the pattern None, at its default size and over, and draws it smaller under that (Zach, 2026-12-16)', () => {
    const page = custom(100, 300, { layout: 'flow' });
    const none = { kind: 'none' } as const;
    const { min, max } = TITLE_BLOCK_ART_SIZE_RANGE;
    for (const modelSize of [SIZES.modelSize, max, min]) {
      const label = String(modelSize);
      const content = resolveTitleBlock(diagramOn(page, { pattern: none, modelSize }));
      expect(content.pattern.scene).toBeNull();
      const block = firstBlock(
        layoutDiagram(diagramOn(page, { pattern: none, modelSize }), setter)
      );
      // The words where they stand with a pattern drawn: the band across the block, the credits one to a row.
      const shown = firstBlock(layoutDiagram(diagramOn(page, { modelSize }), setter));
      const { geometry } = block;
      expect(geometry.artAt, label).toBe('under');
      expect(geometry.artRoom, label).toEqual(shown.geometry.artRoom);
      for (const words of ['band', 'title', 'credits', 'note'] as const)
        expect(block[words], words).toEqual(shown[words]);
      expect(right(block.band)).toBeCloseTo(right(geometry.block), 9);
      expect(block.credits!.dividers).toEqual([]);
      // The model in the room, its picture at its box's top right: the room itself at the default size and over.
      const room = geometry.artRoom;
      const { box, align } = modelRoom(geometry, content);
      expect(box).toEqual(geometry.model);
      expect(align).toEqual({ x: 1, y: 0 });
      const share = Math.min(1, modelSize / SIZES.modelSize);
      expect(box.w, label).toBeCloseTo(room.w * share, 9);
      expect(box.h, label).toBeCloseTo(room.h * share, 9);
      expect(right(box)).toBeCloseTo(right(room), 9);
      expect(box.y).toBeCloseTo(block.credits!.columns[0]!.top, 9);
      expect(box.x).toBeGreaterThanOrEqual(right(geometry.creditsColumn) + HEADER_GAP_MM - 1e-9);
      expect(block.note!.top).toBeGreaterThanOrEqual(foot(box));
    }
    // A model asked for that no step gives: the Pages view says so in its box.
    const document = diagramOn(page, { pattern: none });
    const pictureless = setTitleBlockContent(insertSteps(document, [emptyStep('e1')], 12), {
      model: { kind: 'step', stepId: 'e1' },
    });
    noteTitleBlockEdit(document, pictureless);
    const empty = firstBlock(layoutDiagram(pictureless, setter));
    expect(missingTitleBlockParts(empty, resolveTitleBlock(pictureless), null)).toEqual([
      {
        room: 'model',
        key: 'model',
        box: empty.geometry.artRoom,
        missing: [{ part: 'model', step: stepById(pictureless, 'e1'), number: 13 }],
      },
    ]);
  });

  it('marks a missing pattern clear of the model and the words where the pattern is asked for and no step gives one', () => {
    const page = custom(100, 300, { layout: 'flow' });
    // A pattern chosen from a step that has none: the Pages view says so where nothing prints, in the art's room.
    const chosen = setTitleBlockContent(insertSteps(diagramOn(page), [uploadStep('u1')], 12), {
      pattern: { kind: 'step', stepId: 'u1' },
    });
    const marked = firstBlock(layoutDiagram(chosen, setter));
    const missing = resolveTitleBlock(chosen);
    expect(missing.pattern.scene).toBeNull();
    const drawn = modelRoom(marked.geometry, missing).box;
    const [mark, ...rest] = missingTitleBlockParts(marked, missing, drawn);
    expect(rest).toEqual([]);
    expect(mark!.room).toBe('square');
    expect(Math.min(mark!.box.w, mark!.box.h)).toBeGreaterThanOrEqual(10);
    const apart = (a: PageBox, b: PageBox) =>
      right(a) <= b.x + 1e-9 ||
      right(b) <= a.x + 1e-9 ||
      foot(a) <= b.y + 1e-9 ||
      foot(b) <= a.y + 1e-9;
    expect(apart(mark!.box, drawn)).toBe(true);
    expect(mark!.box.x).toBeGreaterThanOrEqual(right(marked.geometry.creditsColumn) - 1e-9);
    expect(foot(mark!.box)).toBeLessThanOrEqual(marked.note!.top + 1e-9);
  });

  it('sets a value wider than the credits’ column smaller, down to half, cut past that, its label as the others', () => {
    const long = '35 cm × 35 cm double tissue';
    let document = diagramOn(custom(100, 1000, { layout: 'grid', columns: 1, rows: 6 }));
    document = setTitleBlockContent(document, { credits: { op: 'set', at: 2, value: long } });
    document = setTitleBlockContent(document, {
      credits: {
        op: 'set',
        at: 0,
        value:
          'Your name here, after an older design, with thanks to all who folded the test models',
      },
    });
    const { geometry, credits } = firstBlock(layoutDiagram(document, setter));
    const [author, steps, paper] = credits!.columns;
    const full = credits!.valueSizeMm;
    // Too long even at half its size: at half, and cut.
    expect(author!.valueSizeMm).toBeCloseTo(full / 2, 9);
    expect(author!.value.ellipsis).toBe(true);
    // Long: whole, as large as fits.
    expect(paper!.value.text).toBe(long);
    expect(paper!.valueSizeMm).toBeLessThan(full);
    expect(paper!.valueSizeMm).toBeGreaterThan(full / 2);
    expect(paper!.value.widthMm).toBeCloseTo(geometry.creditsColumn.w, 6);
    expect(steps!.valueSizeMm).toBe(full);
    // The labels one size, and every value as far under its label's baseline as one at full size is.
    for (const credit of [author!, steps!, paper!]) {
      expect(credit.labelSizeMm).toBe(credits!.labelSizeMm);
      expect(credit.value.widthMm).toBeLessThanOrEqual(geometry.creditsColumn.w + 1e-9);
      expect(
        credit.valueBaseline - credit.labelBaseline - CAP_HEIGHT * credit.valueSizeMm
      ).toBeCloseTo(steps!.valueBaseline - steps!.labelBaseline - CAP_HEIGHT * full, 9);
    }
  });

  it('grows the flow’s block for the art beside the credits, as for the words, and the note under both', () => {
    const layout = layoutDiagram(diagramOn(custom(100, 300, { layout: 'flow' })), setter);
    const block = firstBlock(layout);
    const { geometry, note } = block;
    expect(geometry.artAt).toBe('under');
    expect(geometry.artRoom.h).toBeCloseTo(geometry.artRoom.w, 9);
    expect(note!.top).toBeGreaterThanOrEqual(foot(geometry.artRoom));
    expect(note!.cut).toBe(false);
    // The room measured is what the words and the art stand in, to the next half millimetre.
    const words = wordsFoot(block) - geometry.block.y;
    expect(layout.titleBlockRoom).toBeGreaterThanOrEqual(words - 1e-6);
    expect(layout.titleBlockRoom).toBeLessThan(words + 0.5);
    expect(geometry.block.h).toBe(layout.titleBlockRoom);
    // With no note, the art is the lowest: the block ends under it.
    const bare = layoutDiagram(
      diagramOn(custom(100, 300, { layout: 'flow' }), { note: '' }),
      setter
    );
    const art = firstBlock(bare).geometry.artRoom;
    expect(bare.titleBlockRoom).toBeGreaterThanOrEqual(
      foot(art) - firstBlock(bare).geometry.block.y - 1e-6
    );
    expect(bare.titleBlockRoom).toBeLessThan(foot(art) - firstBlock(bare).geometry.block.y + 0.5);
  });

  it('keeps the note its first line in a short block, as beside the art, the art beside the credits drawn smaller for it', () => {
    // One row of five on a sheet 100 mm across: the words and a line of the note need more than the block's row.
    const block = firstBlock(
      layoutDiagram(diagramOn(custom(100, 300, { layout: 'grid', columns: 1, rows: 5 })), setter)
    );
    const { geometry, note, scale } = block;
    expect(geometry.artAt).toBe('under');
    // The words as small as keeps the note's first line, cut with "…", inside the block.
    expect(scale).toBeLessThan(1);
    expect(note!.lines).toHaveLength(1);
    expect(note!.cut).toBe(true);
    expect(note!.firstBaseline + DESCENT * note!.sizeMm).toBeLessThanOrEqual(
      foot(geometry.block) + 1e-9
    );
    // The art over the note, its room shorter than it is wide, and drawn in it.
    const room = geometry.artRoom;
    expect(room.h).toBeLessThan(room.w);
    expect(room.h).toBeGreaterThanOrEqual(ART_LEAST_MM);
    expect(foot(room)).toBeLessThanOrEqual(note!.top + 1e-9);
    inside(geometry.pattern, room);
    inside(geometry.model, room);
    expect(geometry.pattern.h).toBeLessThan(geometry.pattern.w + 1e-9);
  });

  it('leaves a model alone out where the art’s room under the title is too small, as it leaves out the pattern and the model, and says so', () => {
    for (const page of [
      // One row of five on a sheet 100 mm across and 200 down: with a line of the note, the room is under 20 mm.
      custom(100, 200, { layout: 'grid', columns: 1, rows: 5 }),
      // 40 mm across: no art, as with a pattern.
      custom(100, 300, { layout: 'grid', columns: 1, rows: 3, marginMm: 30 }),
    ]) {
      const document = diagramOn(page, { pattern: { kind: 'none' } });
      const block = firstBlock(layoutDiagram(document, setter));
      expect(block.geometry.artAt).toBe('cut');
      expect(block.geometry.column).toEqual(block.geometry.block);
      const marks = missingTitleBlockParts(block, resolveTitleBlock(document), null);
      expect(marks.map(({ room }) => room)).toEqual(['cut']);
      expect(marks[0]!.missing.filter(({ part }) => part !== 'credits')).toEqual([
        { part: 'model', step: null, number: null, cut: true },
      ]);
    }
  });

  it('leaves the art out where the note’s first line leaves it under the least it is drawn at', () => {
    // One row of five on a sheet 100 mm across and 200 down: with a line of the note, the art would be under 20 mm.
    const page = custom(100, 200, { layout: 'grid', columns: 1, rows: 5 });
    const block = firstBlock(layoutDiagram(diagramOn(page), setter));
    expect(block.geometry.artAt).toBe('cut');
    expect(block.note!.lines.length).toBeGreaterThanOrEqual(1);
    // With no note, the same row has room for it.
    const bare = firstBlock(layoutDiagram(diagramOn(page, { note: '' }), setter));
    expect(bare.geometry.artAt).toBe('under');
    expect(bare.geometry.artRoom.h).toBeGreaterThanOrEqual(ART_LEAST_MM);
  });

  it('leaves the art out where the block is too narrow or too short for it, sets the words as with none, and says so on the Pages view', () => {
    for (const page of [
      // 40 mm across: half of it less the gap is under the least the art is drawn at.
      custom(100, 300, { layout: 'grid', columns: 1, rows: 3, marginMm: 30 }),
      // 150 mm down in four rows: under the band, the block's row leaves the art less than that.
      custom(100, 150, { layout: 'grid', columns: 1, rows: 4 }),
    ]) {
      const document = diagramOn(page);
      const block = firstBlock(layoutDiagram(document, setter));
      expect(block.geometry.artAt).toBe('cut');
      expect(block.geometry.column).toEqual(block.geometry.block);
      expect(block.geometry.creditsColumn).toEqual(block.geometry.block);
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
    }
  });
});
