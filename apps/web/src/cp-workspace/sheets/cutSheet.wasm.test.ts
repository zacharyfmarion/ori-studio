import { beforeAll, describe, expect, it } from 'vitest';
import { CpSheetIndex, type CpSheetIndexTransport } from '../../engine/oristudioCpSheetIndex';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { cutSheet, cutSheets } from './cutSheet';
import {
  type CpWasm,
  corpus,
  loadCpWasm,
  loadFile,
  wasmAvailable,
  where,
} from './sheetsWasmTestSupport';

/**
 * Each sheet of a canvas, cut out and loaded into the real kernel again: it has
 * to be exactly one sheet, with the outline it had on the canvas.
 */
let wasm: CpWasm;

/** `[ax, ay, bx, by]`, a border unless a colour is given. */
type Line = [number, number, number, number, string?];

interface Canvas {
  document: OristudioCpDocumentSnapshot;
  index: CpSheetIndex;
}

function canvas(lines: readonly Line[]): Canvas {
  const starter = createStarterOristudioCpDocument();
  const [like] = starter.crease_pattern.line_segments;
  starter.crease_pattern.line_segments = lines.map(([ax, ay, bx, by, color = 'Black0']) => ({
    ...like!,
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    color,
  }));
  return load(starter);
}

/** The document, and the sheets the kernel finds in it. */
function load(document: OristudioCpDocumentSnapshot): Canvas {
  const handle = wasm.load_document(document);
  try {
    return { document, index: new CpSheetIndex(wasm.sheet_index(handle) as CpSheetIndexTransport) };
  } finally {
    wasm.free_document(handle);
  }
}

function square(x: number, y: number, side: number): Line[] {
  return [
    [x, y, x + side, y],
    [x + side, y, x + side, y + side],
    [x + side, y + side, x, y + side],
    [x, y + side, x, y],
  ];
}

const endsOf = (document: OristudioCpDocumentSnapshot): Line[] =>
  document.crease_pattern.line_segments.map(({ a, b, color }) => [
    a.x,
    a.y,
    b.x,
    b.y,
    ...(color === 'Black0' ? ([] as const) : ([color] as const)),
  ]);

/** How far apart two outlines' corners are, each held against the other's in turn; Infinity when they have not as many. */
function apart(one: readonly Point[], other: readonly Point[]): number {
  if (one.length !== other.length) return Infinity;
  const nearest = (point: Point, among: readonly Point[]) =>
    Math.min(...among.map((candidate) => Math.hypot(candidate.x - point.x, candidate.y - point.y)));
  return Math.max(...one.map((p) => nearest(p, other)), ...other.map((p) => nearest(p, one)));
}

/** What is wrong with the cuts of a canvas's sheets, in words. */
function wrongCuts({ document, index }: Canvas, tolerance: number): string[] {
  const { documents } = cutSheets(document, index);
  expect(documents).toHaveLength(index.sheetCount);
  return documents.flatMap((cut, sheet) => {
    const outline = index.outline(sheet);
    const again = load(cut).index;
    if (again.sheetCount !== 1)
      return [`${where(outline)} came back as ${again.sheetCount} sheets`];
    const off = apart(outline, again.outline(0));
    return off <= tolerance ? [] : [`${where(outline)} came back ${off} away`];
  });
}

describe.skipIf(!wasmAvailable)('a sheet cut out of a canvas', () => {
  beforeAll(async () => {
    wasm = await loadCpWasm();
  });

  /** A plain copy of a sheet's own lines, which is what the cut is instead of. */
  const plainCopy = ({ document, index }: Canvas, sheet: number) =>
    load({
      ...document,
      crease_pattern: {
        ...document.crease_pattern,
        line_segments: index
          .lines(sheet)
          .map((id) => document.crease_pattern.line_segments[id - 1]!),
      },
    }).index.sheetCount;

  it.each<[string, Line[], number]>([
    [
      'two apart, with their creases',
      [...square(0, 0, 4), [0, 0, 4, 4, 'Red1'], ...square(10, 0, 4)],
      2,
    ],
    // Its middle is still on the edge, so the line is the sheet's own.
    ['an edge a little past its corner', [...square(0, 0, 4).slice(0, 3), [0, 4, 0, -1]], 1],
    ['an edge far past its corner', [...square(0, 0, 4).slice(0, 3), [0, 4, 0, -30]], 1],
    ['an edge past both of its corners', [...square(0, 0, 4).slice(0, 3), [0, 7, 0, -30]], 1],
    [
      'a border in pieces that overlap',
      [[0, 0, 3, 0], [1, 0, 4, 0], [4, 0, 4, 1], [4, 1, 4, 4], ...square(0, 0, 4).slice(2)],
      1,
    ],
    [
      'one line under two sheets',
      [...square(0, 0, 4).slice(1), ...square(10, 0, 4).slice(1), [0, 0, 14, 0]],
      2,
    ],
    [
      'one line under two sheets of different sizes, one holding its middle',
      [...square(0, 0, 40).slice(1), ...square(50, 0, 4).slice(1), [0, 0, 54, 0]],
      2,
    ],
    [
      'one line through the corner two sheets touch at',
      [
        [0, 0, 2, 0],
        [2, 0, 2, 4],
        [0, 2, 0, 0],
        [4, 2, 4, 4],
        [4, 4, 2, 4],
        [0, 2, 4, 2],
      ],
      2,
    ],
    [
      'an L whose notch runs on inside as a wall',
      [
        [0, 0, 4, 0],
        [4, 0, 4, 2],
        [0, 2, 4, 2],
        [2, 2, 2, 4],
        [2, 4, 0, 4],
        [0, 4, 0, 0],
      ],
      1,
    ],
    [
      'an L whose notch runs on inside and out of the far side',
      [
        [0, 0, 4, 0],
        [4, 0, 4, 2],
        [-30, 2, 4, 2],
        [2, 2, 2, 4],
        [2, 4, 0, 4],
        [0, 4, 0, 0],
      ],
      1,
    ],
    ['a hole', [...square(0, 0, 10), ...square(3, 3, 4), [0, 0, 3, 3, 'Red1']], 1],
    ['an edge drawn twice', [...square(0, 0, 4), [0, 0, 4, 0]], 1],
    ['an edge drawn twice, once backwards and too long', [...square(0, 0, 4), [30, 0, 0, 0]], 1],
    [
      'a slanted sheet with long edges',
      [
        [0, 0, 6, 2],
        [3, 1, 2, 4],
        [2, 4, -1, 3],
        [0, 0, -3, 9],
      ],
      1,
    ],
  ])('comes back as it was: %s', (_, lines, sheets) => {
    const drawn = canvas(lines);
    expect(drawn.index.sheetCount).toBe(sheets);
    expect(wrongCuts(drawn, 1e-12)).toEqual([]);
  });

  it('comes back as it was: corners that miss each other by less than the kernel can tell', () => {
    // Each line is off by its own part of the tolerance, either side of the edge.
    const drawn = canvas([
      [0.0001, 0.0001, 2, -0.0001],
      [2.0001, 0.0001, 4.0002, 0.0001],
      [4, 0, 4.0001, 4],
      [4, 4.0001, -0.0001, 4],
      [0, 4.0001, 0.0001, -30],
    ]);
    expect(drawn.index.sheetCount).toBe(1);
    expect(plainCopy(drawn, 0)).toBe(0);
    expect(wrongCuts(drawn, 0.00025)).toEqual([]);
  });

  it('ends a line that is too long on the corner itself, and leaves its other end alone', () => {
    // No corner here is a round number, so a corner worked out again would show.
    const [x, y] = [0.1 + 0.2, 1 / 3];
    const drawn = canvas([
      [x, y, 4.7, y],
      [4.7, y, 4.7, 5.1],
      [4.7, 5.1, x, 5.1],
      [x, 5.1 + 1e-5, x, -30.7],
    ]);
    const cut = cutSheet(drawn.document, drawn.index, 0);
    expect(endsOf(cut)).toEqual([
      [x, y, 4.7, y],
      [4.7, y, 4.7, 5.1],
      [4.7, 5.1, x, 5.1],
      [x, 5.1 + 1e-5, x, y],
    ]);
  });

  it('keeps the point that splits an edge, and everything else about a line it clips', () => {
    const drawn = canvas([
      [0, 0, 1, 0],
      [1, 0, 30, 0],
      ...square(0, 0, 4).slice(1),
      [1, 0, 1, 4, 'Red1'],
    ]);
    const clipped: Partial<OristudioCpLineSegment> = {
      customized: 1,
      customized_color: { red: 1, green: 2, blue: 3 },
      active: 'ActiveA1',
      fold_magnitude: 5,
    };
    Object.assign(drawn.document.crease_pattern.line_segments[1]!, clipped, { selected: 2 });
    const cut = cutSheet(drawn.document, drawn.index, 0);
    expect(drawn.index.outline(0)).toHaveLength(4);
    expect(endsOf(cut)).toEqual([
      [0, 0, 1, 0],
      [1, 0, 4, 0],
      ...square(0, 0, 4).slice(1),
      [1, 0, 1, 4, 'Red1'],
    ]);
    expect(cut.crease_pattern.line_segments[1]).toEqual({
      ...drawn.document.crease_pattern.line_segments[1],
      b: { x: 4, y: 0 },
      selected: 0,
    });
  });

  it('keeps the part of an edge that runs on inside the sheet, as a wall', () => {
    const notched: Line[] = [
      [0, 0, 4, 0],
      [4, 0, 4, 2],
      [2, 2, 2, 4],
      [2, 4, 0, 4],
      [0, 4, 0, 0],
    ];
    const wallOf = (line: Line) => {
      const drawn = canvas([...notched, line]);
      return endsOf(cutSheet(drawn.document, drawn.index, 0)).at(-1);
    };
    // The wall ends inside, or crosses the far side, either way round.
    expect(wallOf([1, 2, 30, 2])).toEqual([1, 2, 4, 2]);
    expect(wallOf([30, 2, 1, 2])).toEqual([4, 2, 1, 2]);
    expect(wallOf([-30, 2, 4, 2])).toEqual([0, 2, 4, 2]);
    expect(wallOf([4, 2, -30, 2])).toEqual([4, 2, 0, 2]);
  });

  it('knows an edge whose joint is off the outline by more than one tolerance', () => {
    // The first line's end is off the straight edge, and the second's as far again off that.
    const drawn = canvas([
      [0, 0, 2, 0.00024],
      [2, 0.00045, 30, -0.0058],
      ...square(0, 0, 4).slice(1),
    ]);
    expect(drawn.index.outline(0)).toHaveLength(4);
    expect(plainCopy(drawn, 0)).toBe(0);
    expect(wrongCuts(drawn, 0.00025)).toEqual([]);
  });

  it('gives each sheet its part of a line they share, once, where the canvas has it', () => {
    const drawn = canvas([
      ...square(0, 0, 40).slice(1),
      [0, 0, 54, 0],
      ...square(50, 0, 4).slice(1),
      // Drawn again, it is another line of the author's.
      [0, 0, 40, 0],
    ]);
    const { documents, leftOut } = cutSheets(drawn.document, drawn.index);
    expect(documents.map(endsOf)).toEqual([
      [...square(0, 0, 40).slice(1), [0, 0, 40, 0], [0, 0, 40, 0]],
      [[50, 0, 54, 0], ...square(50, 0, 4).slice(1)],
    ]);
    expect(leftOut).toBe(0);
    expect(documents).toEqual([0, 1].map((sheet) => cutSheet(drawn.document, drawn.index, sheet)));
  });

  it('counts the lines that went into no sheet', () => {
    const drawn = canvas([
      ...square(0, 0, 4).slice(0, 3),
      // Clipped, so not left out.
      [0, 4, 0, -30],
      // A border and a crease outside, a border that only touches the corner, and a crease along an edge.
      [20, 0, 24, 0],
      [20, 1, 24, 1, 'Blue2'],
      [4, 4, 9, 9],
      [2, 4, 30, 4, 'Red1'],
    ]);
    const { documents, leftOut } = cutSheets(drawn.document, drawn.index);
    expect(leftOut).toBe(4);
    expect(documents[0]!.crease_pattern.line_segments).toHaveLength(4);
  });

  it('takes the grid along, and what belongs to no line only from a canvas of one sheet', () => {
    const extras = {
      circles: [
        {
          x: 1,
          y: 1,
          r: 1,
          color: 'Cyan3',
          customized: 0,
          customized_color: { red: 0, green: 0, blue: 0 },
        },
      ],
      points: [{ x: 1, y: 2 }],
      texts: [{ x: 1, y: 1, text: 'a label' }],
    };
    const withExtras = ({ document, index }: Canvas): Canvas => ({
      index,
      document: {
        ...document,
        title: 'A file',
        metadata: { source: 'the whole file again' },
        crease_pattern: {
          ...document.crease_pattern,
          ...extras,
          aux_line_segments: [{ ...document.crease_pattern.line_segments[0]!, selected: 2 }],
        },
      },
    });
    const one = withExtras(canvas(square(0, 0, 4)));
    const [alone] = cutSheets(one.document, one.index).documents;
    const { grid } = one.document.crease_pattern;
    expect(alone).toEqual({
      crease_pattern: {
        line_segments: one.document.crease_pattern.line_segments,
        aux_line_segments: [one.document.crease_pattern.line_segments[0]],
        circles: extras.circles,
        points: extras.points,
        texts: [],
        grid,
      },
      metadata: {},
    });

    const two = withExtras(canvas([...square(0, 0, 4), ...square(10, 0, 4)]));
    for (const cut of cutSheets(two.document, two.index).documents) {
      expect(cut.crease_pattern).toMatchObject({
        aux_line_segments: [],
        circles: [],
        points: [],
        texts: [],
        grid,
      });
    }
  });

  it('changes nothing it is given', () => {
    const drawn = canvas([
      ...square(0, 0, 4).slice(0, 3),
      [0, 4, 0, -30],
      [0, 0, 4, 4, 'Red1'],
      ...square(10, 0, 4),
    ]);
    for (const line of drawn.document.crease_pattern.line_segments) line.selected = 2;
    const before = JSON.stringify(drawn.document);
    cutSheets(drawn.document, drawn.index);
    expect(JSON.stringify(drawn.document)).toBe(before);
  });

  it('is nothing for a canvas with no sheet, whose lines are all left out', () => {
    const drawn = canvas(square(0, 0, 4).slice(1));
    expect(cutSheets(drawn.document, drawn.index)).toEqual({ documents: [], leftOut: 3 });
  });

  // Real files outside the repository (`CP_SHEET_INDEX_CORPUS`), named here by their place in the list.
  describe.skipIf(corpus.length === 0)('of real patterns', () => {
    const read = (file: string): Canvas => {
      const handle = loadFile(wasm, file);
      const document = wasm.document_snapshot(handle) as OristudioCpDocumentSnapshot;
      wasm.free_document(handle);
      return load(document);
    };

    it('comes back as it was, from every file', () => {
      let sheets = 0;
      const wrong = corpus.flatMap((file, at) => {
        const drawn = read(file);
        sheets += drawn.index.sheetCount;
        return wrongCuts(drawn, 0.00025).map((words) => `file ${at}: ${words}`);
      });
      console.log(`${corpus.length} files, ${sheets} sheets`);
      expect(wrong).toEqual([]);
    }, 600_000);

    it('comes back as it was, from files laid out in rows with one long border line under each', () => {
      let sheets = 0;
      let copiesLost = 0;
      const wrong: string[] = [];
      for (let first = 0; first < corpus.length; first += 12) {
        const drawn = load(
          inRows(corpus.slice(first, first + 12).map((file) => read(file).document))
        );
        sheets += drawn.index.sheetCount;
        for (let sheet = 0; sheet < drawn.index.sheetCount; sheet += 1) {
          if (plainCopy(drawn, sheet) !== 1) copiesLost += 1;
        }
        wrong.push(...wrongCuts(drawn, 0.00025).map((words) => `files from ${first}: ${words}`));
      }
      console.log(`${sheets} sheets, ${copiesLost} of which a plain copy would lose`);
      expect(copiesLost).toBeGreaterThan(0);
      expect(wrong).toEqual([]);
    }, 600_000);
  });
});

/**
 * Patterns on one canvas, four to a row, standing on one border line that runs
 * past both ends of the row: the edges along it are the ones it stands in for.
 */
function inRows(documents: readonly OristudioCpDocumentSnapshot[]): OristudioCpDocumentSnapshot {
  const [like] = documents;
  const lines: OristudioCpLineSegment[] = [];
  const pitch = 1000;
  documents.forEach((document, at) => {
    const drawn = document.crease_pattern.line_segments;
    const left = Math.min(...drawn.map(({ a, b }) => Math.min(a.x, b.x)));
    const floor = Math.max(...drawn.map(({ a, b }) => Math.max(a.y, b.y)));
    const dx = (at % 4) * pitch - left;
    const dy = Math.floor(at / 4) * pitch - floor;
    const onFloor = (y: number) => Math.abs(y - floor) < 1e-6;
    for (const line of drawn) {
      if (line.color === 'Black0' && onFloor(line.a.y) && onFloor(line.b.y)) continue;
      lines.push({
        ...line,
        a: { x: line.a.x + dx, y: line.a.y + dy },
        b: { x: line.b.x + dx, y: line.b.y + dy },
      });
    }
  });
  const border = lines.find((line) => line.color === 'Black0')!;
  for (let row = 0; row * 4 < documents.length; row += 1) {
    const y = row * pitch;
    lines.push({ ...border, a: { x: -300, y }, b: { x: 4 * pitch, y } });
  }
  return { ...like!, crease_pattern: { ...like!.crease_pattern, line_segments: lines } };
}
