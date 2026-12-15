import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SETUP, type DiagramPageSetup } from '../document/diagramDocument';
import { paperSheet, paperSideEdit, paperSizeEdit, printPaper, sheetSize } from './printPaper';

/** A page setup on a custom sheet `widthMm` × `heightMm`, said in that order. */
const custom = (
  widthMm: number,
  heightMm: number,
  page: Partial<DiagramPageSetup> = {}
): DiagramPageSetup => ({
  ...DEFAULT_PAGE_SETUP,
  size: 'custom',
  customSize: { widthMm, heightMm },
  ...page,
});

describe('a custom paper size', () => {
  it('is a sheet as a named size is: upright with its shorter side across, whatever order it says them in', () => {
    expect(paperSheet(custom(180, 250))).toEqual({ widthMm: 180, heightMm: 250 });
    expect(paperSheet(custom(250, 180))).toEqual({ widthMm: 180, heightMm: 250 });
    // A named size reads the table, whatever custom size the setup keeps.
    expect(paperSheet({ ...custom(250, 180), size: 'a5' })).toEqual({
      widthMm: 148,
      heightMm: 210,
    });
  });

  it('is the named size whose sheet it is, in either order, and `custom` only for a sheet no named size has', () => {
    expect(sheetSize(custom(210, 297))).toBe('a4');
    expect(sheetSize(custom(297, 210))).toBe('a4');
    expect(sheetSize(custom(215.9, 279.4))).toBe('letter');
    expect(sheetSize(custom(257, 182))).toBe('b5-jis');
    expect(sheetSize(custom(210, 296))).toBe('custom');
    expect(sheetSize({ ...custom(210, 296), size: 'a5' })).toBe('a5');
  });

  it('is turned by the orientation, as every size is', () => {
    expect(printPaper(custom(180, 250, { orientation: 'portrait', marginMm: 10 }))).toEqual({
      widthMm: 180,
      heightMm: 250,
      marginMm: 10,
    });
    expect(printPaper(custom(180, 250, { orientation: 'landscape' }))).toMatchObject({
      widthMm: 250,
      heightMm: 180,
    });
    // A square is the same either way up.
    expect(printPaper(custom(200, 200, { orientation: 'landscape' }))).toMatchObject({
      widthMm: 200,
      heightMm: 200,
    });
  });
});

describe('choosing a paper size', () => {
  it('starts Custom from the sheet the page has, so no page moves until a side is typed', () => {
    for (const orientation of ['portrait', 'landscape'] as const) {
      for (const size of ['a4', 'a5', 'b5-jis', 'letter'] as const) {
        const page: DiagramPageSetup = { ...DEFAULT_PAGE_SETUP, size, orientation };
        const edit = paperSizeEdit(page, 'custom');
        expect(edit.size).toBe('custom');
        const chosen = { ...page, ...edit };
        expect(printPaper(chosen), `${size} ${orientation}`).toEqual(printPaper(page));
      }
    }
    // US Letter's tenths of a millimetre come through whole.
    expect(paperSizeEdit({ ...DEFAULT_PAGE_SETUP, size: 'letter' }, 'custom').customSize).toEqual({
      widthMm: 215.9,
      heightMm: 279.4,
    });
  });

  it('keeps a custom size as it is when Custom is chosen again, and leaves it be for a named size', () => {
    const page = custom(170, 240);
    expect(paperSizeEdit(page, 'custom')).toEqual({ size: 'custom' });
    expect(paperSizeEdit(page, 'a4')).toEqual({ size: 'a4' });
  });
});

describe('typing a custom side', () => {
  it('sets the side as the page prints it, the other kept', () => {
    const page = custom(180, 250);
    expect(paperSideEdit(page, 'width', 200)).toEqual({
      customSize: { widthMm: 200, heightMm: 250 },
      orientation: 'portrait',
    });
    expect(paperSideEdit(page, 'height', 300)).toEqual({
      customSize: { widthMm: 180, heightMm: 300 },
      orientation: 'portrait',
    });
  });

  it('turns the page to Landscape where the width passes the height, and back where it falls under', () => {
    const page = custom(180, 250);
    const wide = { ...page, ...paperSideEdit(page, 'width', 300) };
    expect(wide.orientation).toBe('landscape');
    expect(printPaper(wide)).toMatchObject({ widthMm: 300, heightMm: 250 });
    // Its sides as a size says them, shorter first.
    expect(wide.customSize).toEqual({ widthMm: 250, heightMm: 300 });
    const tall = { ...wide, ...paperSideEdit(wide, 'height', 320) };
    expect(tall.orientation).toBe('portrait');
    expect(printPaper(tall)).toMatchObject({ widthMm: 300, heightMm: 320 });
  });

  it('reads the sides of a landscape page across and down', () => {
    const page = custom(180, 250, { orientation: 'landscape' });
    // Printed 250 across, 180 down: a height of 200 keeps it wider than tall.
    const edited = { ...page, ...paperSideEdit(page, 'height', 200) };
    expect(edited.orientation).toBe('landscape');
    expect(printPaper(edited)).toMatchObject({ widthMm: 250, heightMm: 200 });
  });

  it('keeps a square the way up it was', () => {
    for (const orientation of ['portrait', 'landscape'] as const) {
      const page = custom(180, 250, { orientation });
      const across = printPaper(page).heightMm;
      expect(paperSideEdit(page, 'width', across).orientation).toBe(orientation);
    }
  });
});
