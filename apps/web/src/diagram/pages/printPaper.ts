/**
 * The sheet a diagram is printed on (D10): its size, which way up, and its
 * margin. Deliberately not `PaperPage`, which is the artwork's page.
 *
 * B5 is the JIS size, 182 × 257 mm, which is what a Japanese printer means by
 * B5; CSS's `B5` keyword is ISO, 176 × 250.
 *
 * A custom size is a size as the named ones are (`implementation-plans/
 * diagram-custom-paper-and-one-column.md`): two sides, which the orientation
 * turns. The Page pane shows and types them as the page prints, across and
 * down ({@link paperSideEdit}).
 *
 * Pure.
 */
import type {
  DiagramNamedPaperSize,
  DiagramPageOrientation,
  DiagramPageSetup,
  DiagramPaperSheet,
  DiagramPaperSize,
} from '../document/diagramDocument';

/** Portrait width and height, in mm. */
export const PRINT_PAPER_MM: Readonly<Record<DiagramNamedPaperSize, DiagramPaperSheet>> = {
  a4: { widthMm: 210, heightMm: 297 },
  a5: { widthMm: 148, heightMm: 210 },
  'b5-jis': { widthMm: 182, heightMm: 257 },
  letter: { widthMm: 215.9, heightMm: 279.4 },
};

export interface PrintPaper {
  widthMm: number;
  heightMm: number;
  marginMm: number;
}

/**
 * What names a sheet: a named size, or `custom` with the sides the setup
 * says. A whole page setup is one; so is a named size alone.
 */
export type PaperChoice =
  | { size: DiagramNamedPaperSize; customSize?: DiagramPaperSheet }
  | { size: 'custom'; customSize: DiagramPaperSheet };

/**
 * The sheet a setup's size names, upright: a named size's from the table, the
 * custom size's with its shorter side across, whatever order it says them in.
 */
export function paperSheet(setup: PaperChoice): DiagramPaperSheet {
  if (setup.size !== 'custom') return PRINT_PAPER_MM[setup.size];
  const { widthMm, heightMm } = setup.customSize;
  return { widthMm: Math.min(widthMm, heightMm), heightMm: Math.max(widthMm, heightMm) };
}

/**
 * The size a setup's sheet is: a named size, or a custom size whose sides
 * are a named size's (Custom chosen from it, or its sides typed back), that
 * size; any other custom sheet, `custom`. What a page is packed for is its
 * sheet, not the word that chose it (`pageSignature.ts`).
 */
export function sheetSize(setup: PaperChoice): DiagramPaperSize {
  if (setup.size !== 'custom') return setup.size;
  const sheet = paperSheet(setup);
  const named = (Object.keys(PRINT_PAPER_MM) as DiagramNamedPaperSize[]).find(
    (size) =>
      PRINT_PAPER_MM[size].widthMm === sheet.widthMm &&
      PRINT_PAPER_MM[size].heightMm === sheet.heightMm
  );
  return named ?? 'custom';
}

/** The sheet a setup prints on, turned for its orientation. */
export function printPaper(
  setup: PaperChoice & Pick<DiagramPageSetup, 'orientation' | 'marginMm'>
): PrintPaper {
  const { widthMm, heightMm } = paperSheet(setup);
  const portrait = setup.orientation === 'portrait';
  return {
    widthMm: portrait ? widthMm : heightMm,
    heightMm: portrait ? heightMm : widthMm,
    marginMm: setup.marginMm,
  };
}

/**
 * The edit that chooses `size`. Custom, chosen from a named size, starts from
 * that size's sheet, its orientation kept, so no page moves until a side is
 * typed; a named size keeps the orientation too.
 */
export function paperSizeEdit(
  page: PaperChoice,
  size: DiagramPaperSize
): Pick<DiagramPageSetup, 'size'> & Partial<Pick<DiagramPageSetup, 'customSize'>> {
  if (size !== 'custom' || page.size === 'custom') return { size };
  return { size, customSize: { ...PRINT_PAPER_MM[page.size] } };
}

/**
 * The edit that gives the custom sheet `mm` across the printed page (`width`)
 * or down it (`height`), the other side as it prints: its sides, shorter
 * first, and the orientation that prints them so — Landscape where it is
 * wider than tall, Portrait where taller, a square's as it was.
 */
export function paperSideEdit(
  page: PaperChoice & Pick<DiagramPageSetup, 'orientation'>,
  side: 'width' | 'height',
  mm: number
): Pick<DiagramPageSetup, 'customSize' | 'orientation'> {
  const printed = printPaper({ ...page, marginMm: 0 });
  const across = side === 'width' ? mm : printed.widthMm;
  const down = side === 'height' ? mm : printed.heightMm;
  const orientation: DiagramPageOrientation =
    across > down ? 'landscape' : across < down ? 'portrait' : page.orientation;
  return {
    customSize: { widthMm: Math.min(across, down), heightMm: Math.max(across, down) },
    orientation,
  };
}
