// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import { PT_PER_MM } from '../../lib/paper/paperSvg';
import {
  createDiagram,
  insertSteps,
  PAGE_SETTINGS,
  setPageSetup,
  setTitleBlockContent,
  type DiagramDocument,
} from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';
import { diagramPdfInput } from '../export/diagramPdf';
import {
  arabicFixtureFonts,
  fixtureShaper,
  fixtureSubsetter,
} from '../fonts/diagramFonts.fixtures';
import type { DiagramFonts } from '../fonts/diagramFonts';
import type { FontShaper } from '../fonts/fontShaper';
import type { FontSubsetter } from '../fonts/fontSubset';
import type { SetLine } from './diagramPageLayout';
import { diagramFontTexts, preparedPages } from './diagramPages';
import { partBox } from './pagePlacement';
import { STEP_TEXT_SIZE_MM } from './stepType';

/** A diagram in Arabic on its pages (`implementation-plans/diagram-arabic-text.md`), in the bundled font. */
let shaper: FontShaper;
let fonts: DiagramFonts;
let subsetter: FontSubsetter;
beforeAll(async () => {
  [shaper, subsetter] = await Promise.all([fixtureShaper(), fixtureSubsetter()]);
  fonts = arabicFixtureFonts(shaper);
});

const FOLD = 'اطوِ الزاوية اليسرى إلى الحافة اليمنى بحيث تكون حافة اللسان العلوية أفقية.';
const MARKS = /[\u202b\u202c]/g;
const pt = (mm: number) => mm * PT_PER_MM;
const parse = (svg: string) => new DOMParser().parseFromString(svg, 'image/svg+xml');

/** Two linked steps on a grid of three columns, with no title block. */
function diagram(captions: readonly [string, string], title = 'كوب'): DiagramDocument {
  const steps = captions.map((text, index) => ({ ...cpStep(`step-${index + 1}`), text }));
  const document = insertSteps(createDiagram({ title, hanStyle: 'sc' }), steps, 0);
  return setPageSetup(document, {
    titleBlock: PAGE_SETTINGS.titleBlock.legacy,
    layout: 'grid',
    columns: 3,
  });
}
/** The captions' `<text>`s in a step's group: those after its number. */
const captionTexts = (svg: string, step: number) =>
  [...parse(svg).querySelectorAll('svg > g')[step]!.querySelectorAll(':scope > text')].slice(1);
const xOf = (text: Element) => Number(text.querySelector('tspan')!.getAttribute('x'));
/** How wide a font sets a line at the captions' size, mm. */
const widthIn = (id: string, bytes: Uint8Array, text: string) =>
  (shaper.advances(id, bytes, text).reduce((sum, each) => sum + each, 0) * STEP_TEXT_SIZE_MM) /
  1000;

describe('a caption in Arabic', () => {
  it('starts each line at the right of its measure, a text of its own, between the marks that say which way it goes', () => {
    const pages = preparedPages(diagram([FOLD, 'اقلب النموذج.']), fonts, subsetter);
    expect(pages.missing).toEqual([]);
    const { text } = pages.layout.pages[0]!.cells[0]!;
    expect(text.lines.length).toBeGreaterThan(1);
    const drawn = captionTexts(pages.compose(0).svg, 0);
    expect(drawn).toHaveLength(text.lines.length);
    drawn.forEach((element, index) => {
      const line = text.lines[index]!;
      expect(element.querySelectorAll('tspan')).toHaveLength(1);
      expect(element.textContent).toBe(`\u202b${line.text}\u202c`);
      expect(element.querySelector('tspan')!.getAttribute('font-family')).toBe(
        "'Noto Sans Arabic', sans-serif"
      );
      expect(xOf(element) + pt(line.widthMm)).toBeCloseTo(pt(text.x + text.widthMm), 2);
    });
  });

  it('writes a line of it that has only Latin letters and digits by itself too, at the right', () => {
    const text = 'اطوِ A1 B2 C3 D4 E5 F6 G7 H8 I9 J10 K11 L12 M13 N14 O15 P16 Q17 R18 S19 T20.';
    const pages = preparedPages(diagram([text, 'Fold.']), fonts, subsetter);
    const { lines, x, widthMm } = pages.layout.pages[0]!.cells[0]!.text;
    const drawn = captionTexts(pages.compose(0).svg, 0);
    expect(lines.length).toBeGreaterThan(2);
    expect(drawn.map((element) => element.textContent)).toEqual(
      lines.map((line) => `\u202b${line.text}\u202c`)
    );
    drawn.forEach((element, index) => {
      expect(xOf(element) + pt(lines[index]!.widthMm)).toBeCloseTo(pt(x + widthMm), 2);
    });
  });

  it('is taken hold of where its lines stand', () => {
    const { layout } = preparedPages(diagram([FOLD, 'اقلب النموذج.']), fonts, subsetter);
    const cell = layout.pages[0]!.cells[1]!;
    const box = partBox(cell, 'text');
    expect(box.x + box.w).toBeCloseTo(cell.text.x + cell.text.widthMm, 9);
    expect(box.w).toBeCloseTo(cell.text.lines[0]!.widthMm, 9);
    expect(box.x).toBeGreaterThan(cell.text.x);
  });

  it('sets a line that reads from left to right at the left, in the text it always was', () => {
    const pages = preparedPages(
      diagram(['Unfold.\nTurn over.\nاقلب النموذج.\nFold in half.', 'Fold.']),
      fonts,
      subsetter
    );
    const { text } = pages.layout.pages[0]!.cells[0]!;
    const drawn = captionTexts(pages.compose(0).svg, 0);
    expect(drawn.map((element) => element.textContent!.replace(MARKS, ''))).toEqual([
      'Unfold.Turn over.',
      'اقلب النموذج.',
      'Fold in half.',
    ]);
    expect(xOf(drawn[0]!)).toBeCloseTo(pt(text.x), 2);
    expect(xOf(drawn[2]!)).toBeCloseTo(pt(text.x), 2);
  });
});

describe('the Arabic font of a page', () => {
  it('is loaded for an Arabic text, and joins its letters cut to them, on the page and in the PDF', () => {
    const document = diagram([FOLD, 'Fold.']);
    expect(diagramFontTexts(document)).toContainEqual({ text: FOLD, weight: 400 });
    const prepared = preparedPages(document, fonts, subsetter);
    const { lines } = prepared.layout.pages[0]!.cells[0]!.text;
    const embedded = /font-family:'Noto Sans Arabic';font-weight:400;[^}]*base64,([^)]*)\)/.exec(
      prepared.compose(0).svg
    )![1]!;
    const inPage = Uint8Array.from(atob(embedded), (character) => character.charCodeAt(0));
    const { fonts: handed, missing } = diagramPdfInput(document, fonts, subsetter, 'home');
    expect(missing).toEqual([]);
    // Noto Sans Arabic Regular and Bold, for the title, then Noto Sans's two: the writer's order is the faces'.
    expect(handed).toHaveLength(4);
    for (const [id, bytes] of [
      ['page', inPage],
      ['pdf', handed[0]!],
    ] as const) {
      for (const line of lines) {
        expect(widthIn(id, bytes, line.text), `${id}: ${line.text}`).toBeCloseTo(line.widthMm, 9);
      }
    }
  });
});

describe('the title block in Arabic', () => {
  const block = () => {
    const made = insertSteps(
      createDiagram({ title: 'كوب', hanStyle: 'sc' }),
      [{ ...cpStep('step-1'), text: 'اطوِ إلى نصفين.' }],
      0
    );
    let document: DiagramDocument = {
      ...made,
      page: { ...made.page, layout: 'flow', titleBlock: { enabled: true, heightShare: 0.4 } },
    };
    document = setTitleBlockContent(document, {
      subtitle: 'نموذج للمبتدئين',
      credits: { op: 'add', credit: { label: 'الورق', value: '15 × 15 سم' } },
      note: 'تحتاج إلى ورقة مربّعة واحدة.\n  - لا مقص.',
    });
    const pages = preparedPages(document, fonts, subsetter);
    return { set: pages.layout.pages[0]!.titleBlock!, svg: pages.compose(0).svg, pages };
  };
  /** The page's text that prints `line`: where its right end is, mm, and its letter spacing. */
  const printed = (svg: string, line: SetLine) => {
    const text = [...parse(svg).querySelectorAll('svg > text')].find(
      (element) => element.textContent!.replace(MARKS, '') === line.text
    )!;
    expect(text, line.text).toBeDefined();
    return {
      right: xOf(text) / PT_PER_MM + line.widthMm,
      spacing: text.getAttribute('letter-spacing'),
    };
  };

  it('sets the title and the subtitle at the band’s right, the subtitle’s rule before it', () => {
    const { set, svg, pages } = block();
    expect(pages.missing).toEqual([]);
    const { band, title, subtitle } = set;
    const inset = title!.x - band.x;
    expect(printed(svg, title!.lines[0]!).right).toBeCloseTo(band.x + band.w - inset, 2);
    expect(printed(svg, subtitle!.line).right).toBeCloseTo(band.x + band.w, 2);
    expect(subtitle!.rule!.x1).toBe(band.x);
    const start = band.x + band.w - subtitle!.line.widthMm;
    expect(subtitle!.rule!.x2).toBeLessThan(start);
    expect(start - subtitle!.rule!.x2).toBeLessThan(5);
  });

  it('sets a credit’s label over its value’s right end, and spaces no joined letters apart', () => {
    const { set, svg } = block();
    const [credit] = set.credits!.columns;
    const label = printed(svg, credit!.label);
    expect(label.right).toBeCloseTo(credit!.x + credit!.w, 2);
    expect(printed(svg, credit!.value).right).toBeCloseTo(credit!.x + credit!.w, 2);
    expect(label.spacing).toBeNull();
    const { line, sizeMm } = set.subtitle!;
    expect(printed(svg, line).spacing).toBeNull();
    const units = fonts.font('arabic', 700)!.metrics.joined!(line.text);
    expect(line.widthMm).toBeCloseTo((units.reduce((sum, each) => sum + each) * sizeMm) / 1000, 9);
  });

  it('starts the note’s lines at the right of the widest, no nearer the art than any other note’s', () => {
    const { set, svg } = block();
    const { note, geometry } = set;
    const widest = Math.max(...note!.lines.map((line) => line.widthMm));
    expect(note!.lines).toHaveLength(2);
    expect(widest).toBeLessThan(geometry.column.w);
    expect(printed(svg, note!.lines[0]!).right).toBeCloseTo(geometry.column.x + widest, 2);
  });
});
