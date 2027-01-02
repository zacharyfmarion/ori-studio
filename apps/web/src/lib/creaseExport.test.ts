import { describe, expect, it } from 'vitest';
import { normalizePoint } from '@treemaker/origami-simulator';
import type { FoldDocument } from '../engine/types';
import { segmentFoldDocument } from './creasePatternSegmentation';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFoldedPaperScene,
  OristudioCpFoldedRenderSnapshot,
} from '../engine/oristudioCpTypes';
import {
  buildCreaseExportArtwork,
  clampCreaseExportLineWidth,
  clampCreaseExportPointSize,
  composeCreaseExportSvg,
  CREASE_EXPORT_MIN_LINE_WIDTH,
  CREASE_EXPORT_SIZE_STEP,
  creaseExportGridSource,
  creaseExportPngSize,
  creaseExportPngSizes,
  creaseExportPaperStyle,
  foldProjector,
  serializeCreasePatternSvg,
  layoutCreaseExport,
  wrapExportText,
  CREASE_EXPORT_PALETTES,
  DEFAULT_CREASE_EXPORT_FOLDED_FIGURE,
  DEFAULT_CREASE_EXPORT_OPTIONS,
  type CreaseExportCaption,
  type CreaseExportGridSource,
  type CreaseExportOptions,
} from './creaseExport';
import { DEFAULT_PAPER_STYLE, PT_TO_CSS_PX } from './paper/paperStyle';
import {
  cpLineStyleDashPatterns,
  ORIEDITA_DASH_ONE_DOT,
  ORIEDITA_DASH_TWO_DOT,
  ORIEDITA_DASH_VALLEY,
  ORISTUDIO_DASH_HINT,
  ORISTUDIO_DASH_UNASSIGNED,
  UNASSIGNED_DASH_SLOT,
} from './oristudioCpLineStyle';
import { hexToRgbColor, mixHexColors } from './rgbColor';
import {
  ORISTUDIO_CP_LINE_STYLES,
  ORISTUDIO_CP_MAX_LINE_WIDTH,
  ORISTUDIO_CP_MAX_POINT_SIZE,
} from './creasePatternViewport';
import { APPLE_MOBILE_PNG_CANVAS_LIMIT, DESKTOP_PNG_CANVAS_LIMIT } from './paper/pngCanvasLimits';

const countLines = (svg: string) => svg.match(/<line /g)?.length ?? 0;

// A square (border) split by a mountain and a valley diagonal, plus a second
// disjoint square, so segmentation yields two crease patterns.
function twoPatternFold(): FoldDocument {
  return {
    vertices_coords: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0.5, 0.5],
      [3, 0],
      [4, 0],
      [4, 1],
      [3, 1],
    ],
    edges_vertices: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 4],
      [4, 2],
      [1, 4],
      [4, 3],
      [5, 6],
      [6, 7],
      [7, 8],
      [8, 5],
    ],
    edges_assignment: ['B', 'B', 'B', 'B', 'M', 'M', 'V', 'V', 'B', 'B', 'B', 'B'],
    faces_vertices: [
      [0, 1, 4],
      [1, 2, 4],
      [2, 3, 4],
      [3, 0, 4],
      [5, 6, 7, 8],
    ],
  };
}

describe('crease pattern export', () => {
  it('serializes a fold to SVG with lines and background facets', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const svg = serializeCreasePatternSvg(fold, segments, DEFAULT_CREASE_EXPORT_OPTIONS);

    expect(svg).toContain('<svg');
    expect(svg).toContain('<line');
    expect(svg).toContain('<polygon'); // background facets
  });

  it('colors creases by assignment in the color line style', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const svg = serializeCreasePatternSvg(fold, segments, {
      ...DEFAULT_CREASE_EXPORT_OPTIONS,
      lineStyle: 'color',
    });

    expect(svg).toContain('stroke="#ff4d5d"'); // mountain
    expect(svg).toContain('stroke="#60a5fa"'); // valley
    expect(svg).toContain('stroke="#111417"'); // border
  });

  it('draws mountains and edges black, valleys grey, in the black-white style', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const svg = serializeCreasePatternSvg(fold, segments, {
      ...DEFAULT_CREASE_EXPORT_OPTIONS,
      lineStyle: 'black-white',
    });

    // Oriedita's SvgExporter: BLACK_0/RED_1 -> black, BLUE_2 -> #A2A2A2, solid.
    expect(svg).toContain('stroke="#000000"');
    expect(svg).toContain(`stroke="${CREASE_EXPORT_PALETTES.light.monochromeValley}"`);
    expect(svg).not.toContain('stroke="#ff4d5d"');
    expect(svg).not.toContain('stroke-dasharray');
  });

  it('dashes mountains and valleys with the Oriedita patterns', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    // The export viewBox is scaled up from the editable canvas, so the dash runs
    // are the upstream device-px pattern times that same factor.
    const scaled = (pattern: readonly number[]) =>
      pattern.map((run) => (run * (1024 / 720)).toFixed(2)).join(' ');

    const oneDot = serializeCreasePatternSvg(fold, segments, {
      ...DEFAULT_CREASE_EXPORT_OPTIONS,
      lineStyle: 'color-and-shape',
    });
    expect(oneDot).toContain(`stroke-dasharray="${scaled(ORIEDITA_DASH_ONE_DOT)}"`);
    expect(oneDot).toContain(`stroke-dasharray="${scaled(ORIEDITA_DASH_VALLEY)}"`);
    // "Color + shape" keeps every crease its own colour.
    expect(oneDot).toContain('stroke="#ff4d5d"');

    const twoDot = serializeCreasePatternSvg(fold, segments, {
      ...DEFAULT_CREASE_EXPORT_OPTIONS,
      lineStyle: 'black-two-dot',
    });
    expect(twoDot).toContain(`stroke-dasharray="${scaled(ORIEDITA_DASH_TWO_DOT)}"`);
    expect(twoDot).not.toContain('stroke="#ff4d5d"');
  });

  it('dots an undecided crease under every line style, as the canvas does', () => {
    // One square with a diagonal nobody has assigned yet — the state the whole
    // "never report silence" work exists for. The export has to look like the
    // canvas here or the picture a user shares claims a pattern is finished when
    // the app they exported it from does not.
    const fold: FoldDocument = {
      vertices_coords: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
        [0, 2],
      ],
      edges_assignment: ['B', 'B', 'B', 'B', 'U'],
      faces_vertices: [
        [0, 1, 2],
        [0, 2, 3],
      ],
    };
    const segments = segmentFoldDocument(fold);
    const scaled = (pattern: readonly number[]) =>
      pattern.map((run) => (run * (1024 / 720)).toFixed(2)).join(' ');

    for (const lineStyle of ORISTUDIO_CP_LINE_STYLES) {
      const svg = serializeCreasePatternSvg(fold, segments, {
        ...DEFAULT_CREASE_EXPORT_OPTIONS,
        lineStyle,
      });
      expect(svg).toContain(`stroke-dasharray="${scaled(ORISTUDIO_DASH_UNASSIGNED)}"`);
      // The four borders around it stay solid under the solid styles, so the
      // dash is the undecided crease's and not something the style did.
      if (lineStyle === 'color' || lineStyle === 'black-white') {
        expect(svg.match(/stroke-dasharray/g)).toHaveLength(1);
      }
    }
  });

  /**
   * A dash array is not a picture.
   *
   * Every assertion above this point reads the runs the export *emits*, and that
   * is how an undecided crease came to export as a solid line while all of them
   * passed: the runs were right at every line width, and the file rasterized
   * with no gap in it from width 5 up. `stroke-linecap="round"` adds half the
   * stroke width past each end of each mark, so a dash's marks grow by the
   * stroke width and its gaps shrink by it — a cap is decoration on two ends of
   * a stroke until a dash gives the stroke 2n of them, and then it is the
   * pattern. The line width reaches 8, where the stroke is 17.07 units against
   * the undecided dash's 9.96-unit gaps.
   *
   * So what is swept here is what a renderer paints, at every width the export
   * offers. The model is the SVG cap rule and nothing else — painted mark = run +
   * extend, painted gap = gap - extend, extend = the stroke width under a round
   * cap and zero under butt — and it was checked against Chromium rasterizing
   * these very files at 1024 px: 100% ink at widths 5-8 under the round cap,
   * and 31.5% (the pattern's 30%, plus antialiasing) at every width under butt.
   */
  describe('what the export paints, not what it emits', () => {
    // Every width the export's stepper lands on: each quarter from the thinnest to the widest.
    const LINE_WIDTHS = Array.from(
      {
        length:
          (ORISTUDIO_CP_MAX_LINE_WIDTH - CREASE_EXPORT_MIN_LINE_WIDTH) / CREASE_EXPORT_SIZE_STEP +
          1,
      },
      (_, index) => CREASE_EXPORT_MIN_LINE_WIDTH + index * CREASE_EXPORT_SIZE_STEP
    );

    /** One of every dash the export can draw: mountain, valley, undecided, hint. */
    function everyDashFold(): FoldDocument {
      return {
        vertices_coords: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0.5, 0],
          [1, 0.5],
          [0.5, 1],
          [0, 0.5],
        ],
        edges_vertices: [
          [0, 4],
          [4, 1],
          [1, 5],
          [5, 2],
          [2, 6],
          [6, 3],
          [3, 7],
          [7, 0],
          [4, 6],
          [7, 5],
          [0, 2],
          [1, 3],
        ],
        edges_assignment: [...['B', 'B', 'B', 'B', 'B', 'B', 'B', 'B'], 'M', 'V', 'U', 'U'],
        'oristudio:edges_fold_direction_hint': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2],
        faces_vertices: [[0, 4, 1, 5, 2, 6, 3, 7]],
      } as FoldDocument;
    }

    interface PaintedStroke {
      stroke: string;
      runs: number[];
      /** Smallest gap surviving between two marks once the caps have had theirs. */
      minGap: number;
      /** Fraction of the crease this stroke inks. */
      inkFraction: number;
      /** Length of the crease it is drawn on, and of one pattern repeat. */
      length: number;
      period: number;
    }

    function paintedStrokes(svg: string): PaintedStroke[] {
      return [...svg.matchAll(/<line ([^>]*)\/>/g)].flatMap(([, attrs]) => {
        const runs = /stroke-dasharray="([^"]+)"/.exec(attrs)?.[1]?.split(' ').map(Number);
        if (!runs) return [];
        const width = Number(/stroke-width="([\d.]+)"/.exec(attrs)?.[1]);
        const extend = /stroke-linecap="round"/.test(attrs) ? width : 0;
        const ends = /x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/.exec(attrs) ?? [];
        const [x1, y1, x2, y2] = ends.slice(1).map(Number) as number[];
        const period = runs.reduce((sum, run) => sum + run, 0);
        return [
          {
            stroke: /stroke="([^"]+)"/.exec(attrs)?.[1] ?? '',
            runs,
            minGap: Math.min(...runs.filter((_, i) => i % 2 === 1).map((gap) => gap - extend)),
            inkFraction:
              runs.filter((_, i) => i % 2 === 0).reduce((sum, run) => sum + run + extend, 0) /
              period,
            length: Math.hypot((x2 ?? 0) - (x1 ?? 0), (y2 ?? 0) - (y1 ?? 0)),
            period,
          },
        ];
      });
    }

    const svgAt = (lineStyle: CreaseExportOptions['lineStyle'], lineWidth: number) => {
      const fold = everyDashFold();
      return serializeCreasePatternSvg(fold, segmentFoldDocument(fold), {
        ...DEFAULT_CREASE_EXPORT_OPTIONS,
        lineStyle,
        lineWidth,
      });
    };

    it('leaves a gap in every dash it draws, at every width the stepper offers', () => {
      // The one that would have caught it. An undecided crease that paints
      // solid is a shared picture claiming a crease the user has not decided;
      // the same closure takes the mountain chain from width 2, where a
      // mountain becomes indistinguishable from a paper edge.
      for (const lineStyle of ORISTUDIO_CP_LINE_STYLES) {
        for (const lineWidth of LINE_WIDTHS) {
          for (const painted of paintedStrokes(svgAt(lineStyle, lineWidth))) {
            const at = { lineStyle, lineWidth, runs: painted.runs };
            expect({ ...at, gapped: painted.minGap > 0 }).toEqual({ ...at, gapped: true });
          }
        }
      }
    });

    it('inks an undecided crease at the fraction the canvas inks it, at every width', () => {
      // Not merely "some gap survives": the whole argument for these runs is
      // that sparse ink reads as less than a crease (see
      // `ORISTUDIO_DASH_UNASSIGNED`), and a picture at 45% ink where the canvas
      // shows 30% has spent half of that. The hint's 15% goes the same way.
      const fraction = (pattern: readonly number[]) =>
        pattern.filter((_, i) => i % 2 === 0).reduce((sum, run) => sum + run, 0) /
        pattern.reduce((sum, run) => sum + run, 0);
      const { unassigned, valley } = CREASE_EXPORT_PALETTES.light;

      for (const lineWidth of LINE_WIDTHS) {
        const painted = paintedStrokes(svgAt('color', lineWidth));
        const inkOf = (stroke: string) =>
          Number(painted.find((entry) => entry.stroke === stroke)?.inkFraction.toFixed(2));
        expect({ lineWidth, base: inkOf(unassigned), hint: inkOf(valley) }).toEqual({
          lineWidth,
          base: Number(fraction(ORISTUDIO_DASH_UNASSIGNED).toFixed(2)),
          hint: Number(fraction(ORISTUDIO_DASH_HINT).toFixed(2)),
        });
      }
    });

    it('keeps the round cap where a cap is still decoration: on a solid crease', () => {
      // Butting every stroke would trade one defect for another. On a solid
      // crease the two half-discs are just its ends, and they fill the notch
      // where several creases meet a vertex — there is no pattern for them to
      // eat. The split is the fix; "no round caps anywhere" is not.
      const caps = (svg: string, stroke: string) =>
        [...svg.matchAll(/<line ([^>]*)\/>/g)]
          .map(([, attrs]) => attrs)
          .filter((attrs) => attrs.includes(`stroke="${stroke}"`))
          .map((attrs) => ({
            dashed: attrs.includes('stroke-dasharray'),
            cap: /stroke-linecap="([a-z]+)"/.exec(attrs)?.[1],
          }));
      const svg = svgAt('color', ORISTUDIO_CP_MAX_LINE_WIDTH);

      expect(caps(svg, CREASE_EXPORT_PALETTES.light.border)).toContainEqual({
        dashed: false,
        cap: 'round',
      });
      expect(caps(svg, CREASE_EXPORT_PALETTES.light.unassigned)).toContainEqual({
        dashed: true,
        cap: 'butt',
      });
    });

    it('dashes at a rate the document sets, which the canvas has no term for', () => {
      // Deliberate, not incidental — the reasoning is on `edgeAppearance`, and
      // this is here so the divergence is a decision on the record rather than
      // something a later reader discovers. The export fits the drawn
      // document's bounding box to the page, so widening that box shrinks
      // everything in it: the *same* crease, unchanged, carries a quarter of
      // the marks once a second pattern four times as wide shares the file.
      // Nothing on the canvas does this — `cpModelToSvg` is one fixed affine,
      // so that crease is the same length on screen either way.
      const diagonal = (extra: number[][], extraEdges: number[][]): FoldDocument =>
        ({
          vertices_coords: [[0, 0], [1, 0], [1, 1], [0, 1], ...extra],
          edges_vertices: [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], ...extraEdges],
          edges_assignment: ['B', 'B', 'B', 'B', 'U', ...extraEdges.map(() => 'B')],
          faces_vertices: [
            [0, 1, 2],
            [0, 2, 3],
          ],
        }) as FoldDocument;

      const alone = diagonal([], []);
      // A second square out at x = 3..4, which widens the bounding box 4x and
      // touches nothing else.
      const beside = diagonal(
        [
          [3, 0],
          [4, 0],
          [4, 1],
          [3, 1],
        ],
        [
          [4, 5],
          [5, 6],
          [6, 7],
          [7, 4],
        ]
      );
      const marks = (fold: FoldDocument) => {
        const painted = paintedStrokes(
          serializeCreasePatternSvg(fold, segmentFoldDocument(fold), {
            ...DEFAULT_CREASE_EXPORT_OPTIONS,
            lineStyle: 'color',
          })
        );
        const dash = painted[0]!;
        return dash.length / dash.period;
      };

      expect(marks(alone) / marks(beside)).toBeCloseTo(4, 1);
    });
  });

  /**
   * A hinted crease is the undecided dash with every other mark taken in the
   * direction's own colour. Where those marks land is swept over crease length
   * in `oristudioCpLineStyle.test.ts`; that sweep speaks for the export only
   * while the export hands SVG the same run list unaltered, so what is checked
   * here is that it does — the array verbatim, and no phase on top of it.
   */
  describe('a hinted undecided crease', () => {
    const scaled = (pattern: readonly number[]) =>
      pattern.map((run) => (run * (1024 / 720)).toFixed(2)).join(' ');

    function hintedFold(hint: number): FoldDocument {
      return {
        vertices_coords: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        edges_vertices: [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 0],
          [0, 2],
        ],
        edges_assignment: ['B', 'B', 'B', 'B', 'U'],
        'oristudio:edges_fold_direction_hint': [0, 0, 0, 0, hint],
        faces_vertices: [
          [0, 1, 2],
          [0, 2, 3],
        ],
      } as FoldDocument;
    }

    const svgFor = (hint: number, lineStyle: CreaseExportOptions['lineStyle']) => {
      const fold = hintedFold(hint);
      return serializeCreasePatternSvg(fold, segmentFoldDocument(fold), {
        ...DEFAULT_CREASE_EXPORT_OPTIONS,
        lineStyle,
      });
    };

    it('draws the direction at full strength, not washed toward the grey', () => {
      // The wash this replaced put the stroke somewhere between the two, which
      // read as faded. Nothing between them may appear.
      const svg = svgFor(1, 'color');
      expect(svg).toContain(`stroke="${CREASE_EXPORT_PALETTES.light.mountain}"`);
      expect(svg).toContain(`stroke="${CREASE_EXPORT_PALETTES.light.unassigned}"`);
    });

    it('takes the alternate marks of the dash the crease already has', () => {
      const svg = svgFor(2, 'color');
      expect(svg).toContain(`stroke-dasharray="${scaled(ORISTUDIO_DASH_UNASSIGNED)}"`);
      expect(svg).toContain(`stroke-dasharray="${scaled(ORISTUDIO_DASH_HINT)}"`);
      expect(svg).toContain(`stroke="${CREASE_EXPORT_PALETTES.light.valley}"`);
    });

    it('starts both strokes at the crease, so a short crease keeps its direction', () => {
      // A phase here would be a hint that vanishes rather than a hint that
      // shifts: the export's dash is in paper units, so any crease shorter than
      // the offset would draw its grey and drop its colour. Nothing may wind
      // either stroke forward.
      expect(svgFor(1, 'color')).not.toContain('stroke-dashoffset');
      expect(scaled(ORISTUDIO_DASH_HINT).startsWith('0.00')).toBe(false);
    });

    it('is a second line over the first, not a line beside it', () => {
      const hinted = svgFor(1, 'color');
      const plain = svgFor(0, 'color');
      expect(countLines(hinted)).toBe(countLines(plain) + 1);
      // Same endpoints: whatever the two strokes say, they say it about one
      // crease. Both lines carry the diagonal's coordinates.
      const diagonal = /x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/g;
      const ends = [...hinted.matchAll(diagonal)].map((m) => m[0]);
      expect(new Set(ends).size).toBe(ends.length - 1);
    });

    it('says nothing under the styles that ink every crease the same', () => {
      // The black-dot styles paint mountain, valley and undecided as one ink, so
      // an overlay would repaint the crease in its own colour. The canvas
      // declines for exactly this reason; see `appendDirectionHintDash`.
      for (const lineStyle of ['black-one-dot', 'black-two-dot'] as const) {
        expect(countLines(svgFor(1, lineStyle))).toBe(countLines(svgFor(0, lineStyle)));
      }
    });

    it('leaves an unhinted undecided crease exactly as it was', () => {
      const plain = svgFor(0, 'color');
      expect(plain).toContain(`stroke-dasharray="${scaled(ORISTUDIO_DASH_UNASSIGNED)}"`);
      expect(plain).not.toContain(`stroke-dasharray="${scaled(ORISTUDIO_DASH_HINT)}"`);
      expect(plain).not.toContain(`stroke="${CREASE_EXPORT_PALETTES.light.mountain}"`);
    });
  });

  it('takes the undecided dots from the same slot the canvas reads', () => {
    // The canvas resolves a slot index into this table; the export resolves the
    // pattern directly. They agree only while the slot the export's colour maps
    // to holds the pattern the export draws.
    for (const style of ORISTUDIO_CP_LINE_STYLES) {
      expect(cpLineStyleDashPatterns(style)[UNASSIGNED_DASH_SLOT - 1]).toBe(
        ORISTUDIO_DASH_UNASSIGNED
      );
    }
  });

  it('exports a single segment when a segmentId is given', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const all = serializeCreasePatternSvg(fold, segments, DEFAULT_CREASE_EXPORT_OPTIONS);
    const one = serializeCreasePatternSvg(fold, segments, {
      ...DEFAULT_CREASE_EXPORT_OPTIONS,
      segmentId: segments[0]!.id,
    });

    // The whole document has more lines than a single pattern.
    expect(segments).toHaveLength(2);
    expect(countLines(one)).toBeLessThan(countLines(all));
  });

  it('hides vertex points when point size is zero', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const withPoints = serializeCreasePatternSvg(fold, segments, {
      ...DEFAULT_CREASE_EXPORT_OPTIONS,
      pointSize: 2,
    });
    const noPoints = serializeCreasePatternSvg(fold, segments, {
      ...DEFAULT_CREASE_EXPORT_OPTIONS,
      pointSize: 0,
    });

    expect(withPoints).toContain('<circle');
    expect(noPoints).not.toContain('<circle');
  });
});

/**
 * A unit-square fold with the Oriedita grid behind it: `scale` and the offsets
 * are what `cpModelToFoldTransform` recovers when a document drawn on the
 * 400-unit Oriedita sheet has been rescaled into [0,1] by the import pipeline,
 * so the paper's corners land on the fold's.
 */
const GRID_SOURCE: CreaseExportGridSource = {
  metadata: {
    interval_grid_size: 4,
    grid_size: 8,
    grid_xa: 1,
    grid_xb: 0,
    grid_xc: 1,
    grid_ya: 1,
    grid_yb: 0,
    grid_yc: 1,
    grid_angle: 90,
    base_state: 'WithinPaper',
    vertical_scale_position: 0,
    horizontal_scale_position: 0,
    draw_diagonal_gridlines: false,
  },
  transform: { scale: 1 / 400, offsetX: 0.5, offsetY: 0.5 },
};

/** One sheet filling the [0,1] square the transform above places the grid on. */
function unitSquareFold(): FoldDocument {
  return {
    vertices_coords: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0.5, 0.5],
    ],
    edges_vertices: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 4],
      [4, 2],
      [1, 4],
      [4, 3],
    ],
    edges_assignment: ['B', 'B', 'B', 'B', 'M', 'M', 'V', 'V'],
    faces_vertices: [
      [0, 1, 4],
      [1, 2, 4],
      [2, 3, 4],
      [3, 0, 4],
    ],
  };
}

/**
 * A regular hexagon on the Oriedita sheet, with the 60° triangular grid a
 * hexagonal tessellation is drawn on. Its bounding box is visibly larger than
 * the paper, which is what makes it the case a box clip gets wrong.
 */
function hexagonFold(): FoldDocument {
  const corners: [number, number][] = [
    [-200, 26.794919243112275],
    [-100, -146.41016151377545],
    [100, -146.41016151377545],
    [200, 26.794919243112275],
    [100, 200],
    [-100, 200],
  ];
  return {
    vertices_coords: [...corners, [0, 26.794919243112272]],
    edges_vertices: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 0],
      [0, 6],
      [1, 6],
      [2, 6],
      [3, 6],
      [4, 6],
      [5, 6],
    ],
    edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'M', 'M', 'V', 'M', 'M', 'V'],
    faces_vertices: [
      [0, 6, 1],
      [1, 6, 2],
      [2, 6, 3],
      [3, 6, 4],
      [4, 6, 5],
      [5, 6, 0],
    ],
  };
}

const HEX_GRID_SOURCE: CreaseExportGridSource = {
  metadata: {
    ...GRID_SOURCE.metadata,
    interval_grid_size: 2,
    grid_angle: 60,
    draw_diagonal_gridlines: true,
  },
  // Already in the document's own coordinates.
  transform: { scale: 1, offsetX: 0, offsetY: 0 },
};

function gridSvg(
  patch: Partial<CreaseExportOptions> = {},
  content: { grid: CreaseExportGridSource | null } = { grid: GRID_SOURCE },
  fold: FoldDocument = unitSquareFold()
): string {
  return serializeCreasePatternSvg(
    fold,
    segmentFoldDocument(fold),
    { ...DEFAULT_CREASE_EXPORT_OPTIONS, showGrid: true, ...patch },
    { foldedFigure: null, ...content }
  );
}

function countStroke(svg: string, color: string): number {
  return svg.split(`stroke="${color}"`).length - 1;
}

/** The vertex loops of the grid's clip path, as projected page points. */
function clipLoops(svg: string): { x: number; y: number }[][] {
  const path = /<clipPath id="cp-export-grid-clip"><path d="([^"]+)"/.exec(svg);
  if (!path) return [];
  return path[1]!
    .split('M ')
    .filter(Boolean)
    .map((loop) =>
      loop
        .replace(/\s*Z\s*$/, '')
        .split(' L ')
        .map((pair) => {
          const [x, y] = pair.trim().split(',');
          return { x: Number(x), y: Number(y) };
        })
    );
}

describe('crease pattern export line width and point size', () => {
  it('takes a typed width to the nearest quarter, from a quarter to the widest', () => {
    expect(CREASE_EXPORT_SIZE_STEP).toBe(0.25);
    expect(clampCreaseExportLineWidth(0.3)).toBe(0.25);
    expect(clampCreaseExportLineWidth(0.4)).toBe(0.5);
    expect(clampCreaseExportLineWidth(1.4)).toBe(1.5);
    expect(clampCreaseExportLineWidth(0)).toBe(CREASE_EXPORT_MIN_LINE_WIDTH);
    expect(clampCreaseExportLineWidth(99)).toBe(ORISTUDIO_CP_MAX_LINE_WIDTH);
    expect(clampCreaseExportLineWidth(Number.NaN)).toBe(DEFAULT_CREASE_EXPORT_OPTIONS.lineWidth);
  });

  it('takes a typed point size to the nearest quarter, from none to the largest', () => {
    expect(clampCreaseExportPointSize(0.3)).toBe(0.25);
    expect(clampCreaseExportPointSize(2.6)).toBe(2.5);
    expect(clampCreaseExportPointSize(-1)).toBe(0);
    expect(clampCreaseExportPointSize(99)).toBe(ORISTUDIO_CP_MAX_POINT_SIZE);
    expect(clampCreaseExportPointSize(Number.NaN)).toBe(0);
  });

  it('draws every quarter thinner than the one above it, down to 0.53 units', () => {
    // The stroke has a floor of half a unit: the quarters are the widths above it.
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const mountainWidth = (lineWidth: number) => {
      const svg = serializeCreasePatternSvg(fold, segments, {
        ...DEFAULT_CREASE_EXPORT_OPTIONS,
        lineStyle: 'color',
        lineWidth,
      });
      return Number(/stroke="#ff4d5d" stroke-width="([\d.]+)"/.exec(svg)?.[1]);
    };
    expect([0.25, 0.5, 0.75, 1].map(mountainWidth)).toEqual([0.53, 1.07, 1.6, 2.13]);
  });

  it('draws a point at a quarter size, smaller than one at a half', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const pointRadius = (pointSize: number) => {
      const svg = serializeCreasePatternSvg(fold, segments, {
        ...DEFAULT_CREASE_EXPORT_OPTIONS,
        pointSize,
      });
      return Number(/<circle [^>]*r="([\d.]+)"/.exec(svg)?.[1]);
    };
    expect(pointRadius(0.25)).toBeGreaterThan(0);
    expect(pointRadius(0.25)).toBeLessThan(pointRadius(0.5));
  });
});

describe('crease pattern PNG size', () => {
  const square = { width: 1024, height: 1024 };

  it('saves at twice the page’s size unless another size is picked', () => {
    expect(
      creaseExportPngSize(square, DESKTOP_PNG_CANVAS_LIMIT, DEFAULT_CREASE_EXPORT_OPTIONS.pngScale)
    ).toEqual({ width: 2048, height: 2048, scale: 2 });
    // The page's own size, the image the export used to make, is still offered.
    expect(creaseExportPngSize(square, DESKTOP_PNG_CANVAS_LIMIT, 1)).toEqual({
      width: 1024,
      height: 1024,
      scale: 1,
    });
    expect(creaseExportPngSize(square, DESKTOP_PNG_CANVAS_LIMIT, 4)).toEqual({
      width: 4096,
      height: 4096,
      scale: 4,
    });
  });

  it('offers every size up to four times where the canvas has room', () => {
    expect(
      creaseExportPngSizes(square, DESKTOP_PNG_CANVAS_LIMIT).map((size) => size.width)
    ).toEqual([1024, 2048, 3072, 4096]);
    // An iPhone's or iPad's canvas holds a plain page at four times too.
    expect(
      creaseExportPngSizes(square, APPLE_MOBILE_PNG_CANVAS_LIMIT).map((size) => size.scale)
    ).toEqual([1, 2, 3, 4]);
  });

  it('offers only what the canvas holds, and saves a larger pick at the largest of those', () => {
    // A captioned page is taller than it is wide: at four times it is past an
    // iPhone's area, at three it fits.
    const captioned = { width: 1024, height: 1300 };
    expect(
      creaseExportPngSizes(captioned, APPLE_MOBILE_PNG_CANVAS_LIMIT).map((size) => size.scale)
    ).toEqual([1, 2, 3]);
    expect(creaseExportPngSize(captioned, APPLE_MOBILE_PNG_CANVAS_LIMIT, 4)).toEqual({
      width: 3072,
      height: 3900,
      scale: 3,
    });
    expect(creaseExportPngSize(captioned, DESKTOP_PNG_CANVAS_LIMIT, 4).scale).toBe(4);
    // A folded figure beside the pattern doubles the page's width.
    const withFigure = { width: 2100, height: 1300 };
    expect(creaseExportPngSize(withFigure, APPLE_MOBILE_PNG_CANVAS_LIMIT, 4).scale).toBe(2);
  });

  it('always offers the page’s own size, which every page has been saved at', () => {
    const tiny = { maxSide: 1500, maxArea: 1500 * 1500 };
    expect(creaseExportPngSizes(square, tiny).map((size) => size.scale)).toEqual([1]);
    expect(creaseExportPngSize(square, tiny, 4)).toEqual({ width: 1024, height: 1024, scale: 1 });
  });
});

describe('crease pattern export grid', () => {
  it('draws the document grid when asked', () => {
    const svg = gridSvg();

    // 8 divisions over the sheet is 9 lines each way.
    expect(countStroke(svg, CREASE_EXPORT_PALETTES.light.grid)).toBe(18);
  });

  it('draws one weight, so no grid line can be mistaken for a crease', () => {
    // `interval_grid_size: 4` marks every fourth line as an interval line, which
    // the canvas draws heavier. At export size that reads as a crease, so the
    // lattice is deliberately uniform: one stroke width, one colour.
    const pattern = new RegExp(
      `stroke="${CREASE_EXPORT_PALETTES.light.grid}" stroke-width="([\\d.]+)"`,
      'g'
    );
    const widths = new Set(Array.from(gridSvg().matchAll(pattern), (match) => match[1]));

    expect(widths.size).toBe(1);
  });

  it('draws nothing without the option, and nothing without a grid', () => {
    expect(gridSvg({ showGrid: false })).not.toContain(CREASE_EXPORT_PALETTES.light.grid);
    expect(gridSvg({}, { grid: null })).not.toContain(CREASE_EXPORT_PALETTES.light.grid);
  });

  it('is off by default, so an untouched export is what it always was', () => {
    expect(DEFAULT_CREASE_EXPORT_OPTIONS.showGrid).toBe(false);
    const fold = unitSquareFold();
    const segments = segmentFoldDocument(fold);
    expect(
      serializeCreasePatternSvg(fold, segments, DEFAULT_CREASE_EXPORT_OPTIONS, {
        foldedFigure: null,
        grid: GRID_SOURCE,
      })
    ).toBe(serializeCreasePatternSvg(fold, segments, DEFAULT_CREASE_EXPORT_OPTIONS));
  });

  it('takes its colours from the export theme', () => {
    const svg = gridSvg({ theme: 'dark' });

    expect(svg).toContain(`stroke="${CREASE_EXPORT_PALETTES.dark.grid}"`);
    expect(svg).not.toContain(`stroke="${CREASE_EXPORT_PALETTES.light.grid}"`);
  });

  it('draws under every crease, so the pattern still reads first', () => {
    const svg = gridSvg();

    expect(svg.indexOf(`stroke="${CREASE_EXPORT_PALETTES.light.grid}"`)).toBeLessThan(
      svg.indexOf(`stroke="${CREASE_EXPORT_PALETTES.light.mountain}"`)
    );
    // And over the paper, which would otherwise cover it.
    expect(svg.indexOf('<polygon')).toBeLessThan(
      svg.indexOf(`stroke="${CREASE_EXPORT_PALETTES.light.grid}"`)
    );
  });

  it('clips the lattice to the sheet, not to its box', () => {
    // A hexagon is the case a bounding box gets wrong: four corners of ruling
    // would float outside the paper with nothing under them.
    const loops = clipLoops(gridSvg({}, { grid: HEX_GRID_SOURCE }, hexagonFold()));

    expect(loops).toHaveLength(1);
    expect(loops[0]).toHaveLength(6);
  });

  it('follows the sheet on a square too, corner for corner', () => {
    const loops = clipLoops(gridSvg());
    const projector = foldProjector(unitSquareFold());

    expect(loops).toHaveLength(1);
    expect(loops[0]).toHaveLength(4);
    // The projected sheet, so no ruling reaches the export's margin.
    expect(Math.min(...loops[0]!.map((point) => point.y))).toBeCloseTo(projector.contentTop, 1);
    expect(Math.max(...loops[0]!.map((point) => point.y))).toBeCloseTo(
      projector.contentTop + projector.contentHeight,
      1
    );
  });

  it('projects a lifted simulation fold exactly as it projects the base fold', () => {
    // `foldProjector` takes either — a base fold in model space, or one that has
    // been through `prepareFoldModel` and so lifted into XZ with y negated. An
    // export must not depend on which arrives, and reading `coord[2]` raw would
    // have flipped the picture top for bottom.
    const base = unitSquareFold();
    const lifted = {
      ...base,
      vertices_coords: (base.vertices_coords ?? []).map((coord) => normalizePoint(coord)),
    } as FoldDocument;

    const fromBase = foldProjector(base);
    const fromLifted = foldProjector(lifted);
    const corners = (base.vertices_coords ?? []).map((_, index) => index);
    expect(corners.map((index) => fromLifted.project(index))).toEqual(
      corners.map((index) => fromBase.project(index))
    );
  });

  it('keeps disjoint patterns as separate loops', () => {
    // Two squares: one box around both would rule the empty gap between them.
    const svg = serializeCreasePatternSvg(
      twoPatternFold(),
      segmentFoldDocument(twoPatternFold()),
      { ...DEFAULT_CREASE_EXPORT_OPTIONS, showGrid: true },
      { foldedFigure: null, grid: GRID_SOURCE }
    );

    expect(clipLoops(svg)).toHaveLength(2);
  });

  it('falls back to the pattern box when the fold has no faces', () => {
    const faceless: FoldDocument = { ...unitSquareFold(), faces_vertices: [] };
    const svg = serializeCreasePatternSvg(
      faceless,
      segmentFoldDocument(faceless),
      { ...DEFAULT_CREASE_EXPORT_OPTIONS, showGrid: true },
      { foldedFigure: null, grid: GRID_SOURCE }
    );

    expect(svg).toContain(`<clipPath id="cp-export-grid-clip"><rect `);
  });

  it('draws a grid the document itself is hiding', () => {
    // Upstream keeps grid visibility in the same tri-state as its extent, so a
    // hidden document grid must not turn the export option into a dead switch.
    expect(
      gridSvg(
        {},
        { grid: { ...GRID_SOURCE, metadata: { ...GRID_SOURCE.metadata, base_state: 'Hidden' } } }
      )
    ).toContain(`stroke="${CREASE_EXPORT_PALETTES.light.grid}"`);
  });
});

describe('creaseExportGridSource', () => {
  const document = {
    crease_pattern: {
      line_segments: [
        { a: { x: -200, y: -200 }, b: { x: 200, y: -200 }, color: 'Black0' },
        { a: { x: 200, y: -200 }, b: { x: 200, y: 200 }, color: 'Black0' },
        { a: { x: 200, y: 200 }, b: { x: -200, y: 200 }, color: 'Black0' },
        { a: { x: -200, y: 200 }, b: { x: -200, y: -200 }, color: 'Black0' },
      ],
      grid: GRID_SOURCE.metadata,
    },
  } as unknown as OristudioCpDocumentSnapshot;

  it('is null without a document to take a grid from', () => {
    expect(creaseExportGridSource(twoPatternFold(), null)).toBeNull();
  });

  it('carries the grid and the transform onto a rescaled fold', () => {
    const source = creaseExportGridSource(twoPatternFold(), document);

    expect(source?.metadata).toBe(GRID_SOURCE.metadata);
    // twoPatternFold spans 4 units wide against the document's 400, and its
    // centre sits at (2, 0.5) rather than the sheet's origin.
    expect(source?.transform.scale).toBeCloseTo(1 / 100, 6);
    expect(source?.transform.offsetX).toBeCloseTo(2, 6);
    expect(source?.transform.offsetY).toBeCloseTo(0.5, 6);
  });
});

describe('crease pattern export theme', () => {
  it('paints the page and creases from the dark palette', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const svg = serializeCreasePatternSvg(fold, segments, {
      ...DEFAULT_CREASE_EXPORT_OPTIONS,
      theme: 'dark',
    });

    expect(svg).toContain(`fill="${CREASE_EXPORT_PALETTES.dark.canvas}"`);
    expect(svg).toContain(`fill="${CREASE_EXPORT_PALETTES.dark.paper}"`);
    expect(svg).toContain(`stroke="${CREASE_EXPORT_PALETTES.dark.mountain}"`);
    expect(svg).not.toContain(`fill="${CREASE_EXPORT_PALETTES.light.canvas}"`);
  });

  it('inverts the monochrome styles so creases stay visible on a dark page', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const svg = serializeCreasePatternSvg(fold, segments, {
      ...DEFAULT_CREASE_EXPORT_OPTIONS,
      theme: 'dark',
      lineStyle: 'black-white',
    });

    expect(svg).toContain(`stroke="${CREASE_EXPORT_PALETTES.dark.monochromeInk}"`);
    expect(svg).not.toContain('stroke="#000000"');
  });
});

describe('crease pattern export fold angles', () => {
  const LIGHT = CREASE_EXPORT_PALETTES.light;

  /** {@link twoPatternFold} with fold angles: borders at 0, and the diagonals as given. */
  function foldWithAngles(mountain: number | null, valley: number | null): FoldDocument {
    const fold = twoPatternFold();
    // Borders carry 0 by construction, which is exactly the trap: read without the
    // assignment they look like fully-unfolded creases.
    fold.edges_foldAngle = [0, 0, 0, 0, mountain, mountain, valley, valley, 0, 0, 0, 0];
    return fold;
  }

  const exported = (fold: FoldDocument, options: Partial<CreaseExportOptions> = {}): string =>
    serializeCreasePatternSvg(fold, segmentFoldDocument(fold), {
      ...DEFAULT_CREASE_EXPORT_OPTIONS,
      ...options,
    });

  const strokes = (svg: string): string[] =>
    [...svg.matchAll(/stroke="(#[0-9a-f]{6})"/g)].map((match) => match[1]);

  /**
   * A stroke within one 8-bit step of `expected`, per channel.
   *
   * The export blends in floats and {@link mixHexColors} in integers, so a channel
   * landing on exactly .5 can round either way — `#9d76f4` against `#9d76f5`. One
   * step is imperceptible, and which way it went is not what these tests are about.
   */
  const expectStrokeNear = (svg: string, expected: string): void => {
    const want = hexToRgbColor(expected);
    const found = strokes(svg).some((stroke) => {
      const got = hexToRgbColor(stroke);
      return (
        Math.abs(got.red - want.red) <= 1 &&
        Math.abs(got.green - want.green) <= 1 &&
        Math.abs(got.blue - want.blue) <= 1
      );
    });
    expect(found, `no stroke near ${expected}; found ${strokes(svg).join(', ')}`).toBe(true);
  };

  it('shifts a partial fold toward the anchor hue in the color mode', () => {
    const svg = exported(foldWithAngles(-90, 90), { foldAngleDisplay: 'color' });

    // Half a fold is half the distance to the anchor — the same lerp the canvas runs,
    // reached here through `foldAngleInk` rather than a second implementation.
    expectStrokeNear(svg, mixHexColors(LIGHT.mountain, LIGHT.foldAngleAnchor, 0.5));
    expectStrokeNear(svg, mixHexColors(LIGHT.valley, LIGHT.foldAngleAnchor, 0.5));
    expect(svg).not.toContain(`stroke="${LIGHT.mountain}"`);
    expect(svg).not.toContain(`stroke="${LIGHT.valley}"`);
    // Colour spends hue, never alpha.
    expect(svg).not.toContain('stroke-opacity');
  });

  it('fades a partial fold in the opacity mode, leaving mountain and valley their own colours', () => {
    const svg = exported(foldWithAngles(-90, 90), { foldAngleDisplay: 'opacity' });

    // The point of this mode: a 90-degree mountain is still plain mountain red.
    expect(svg).toContain(`stroke="${LIGHT.mountain}"`);
    expect(svg).toContain(`stroke="${LIGHT.valley}"`);
    // FOLD_ANGLE_MIN_OPACITY + (MAX - MIN) * 0.5 = 0.2 + 0.6 * 0.5.
    expect(svg).toContain('stroke-opacity="0.500"');
  });

  it('draws the two modes differently, so neither is a no-op', () => {
    const fold = foldWithAngles(-90, 90);
    expect(exported(fold, { foldAngleDisplay: 'color' })).not.toEqual(
      exported(fold, { foldAngleDisplay: 'opacity' })
    );
  });

  it('leaves borders and auxiliary creases alone, though both carry an angle of 0', () => {
    for (const foldAngleDisplay of ['color', 'opacity'] as const) {
      const svg = exported(foldWithAngles(-90, 90), { foldAngleDisplay });
      // Every border in the fixture is at 0. Fading the sheet outline to the opacity
      // floor is the obvious way to get this wrong.
      expect(svg).toContain(`stroke="${LIGHT.border}"`);

      // The four diagonals become auxiliary (Oriedita CYAN_3), which round-trips
      // through FOLD as `F` and carries an angle of 0.
      const auxiliary = foldWithAngles(-180, 180);
      auxiliary.edges_assignment = ['B', 'B', 'B', 'B', 'F', 'F', 'F', 'F', 'B', 'B', 'B', 'B'];
      auxiliary.edges_foldAngle = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      const auxiliarySvg = exported(auxiliary, { foldAngleDisplay });
      expect(auxiliarySvg).toContain(`stroke="${LIGHT.flat}"`);
      expect(auxiliarySvg).not.toContain('stroke-opacity');
    }
  });

  it('treats a 180 that arrived as 179.9999999 as a full fold', () => {
    // Angles reach FOLD through the kernel's unit conversion. Without the epsilon this
    // lands one tick below a full fold and steps *every* crease down to the ceiling.
    for (const foldAngleDisplay of ['color', 'opacity'] as const) {
      const svg = exported(foldWithAngles(-179.9999999, 179.9999999), { foldAngleDisplay });
      expect(svg).toContain(`stroke="${LIGHT.mountain}"`);
      expect(svg).toContain(`stroke="${LIGHT.valley}"`);
      expect(svg).not.toContain('stroke-opacity');
    }
  });

  it('renders a classic pattern identically in both modes, and identically to before', () => {
    // The regression pin: a document with no partial folds must serialize byte-for-byte
    // what it did when the export knew nothing about fold angles.
    const classic = exported(foldWithAngles(-180, 180), { foldAngleDisplay: 'color' });
    expect(exported(foldWithAngles(-180, 180), { foldAngleDisplay: 'opacity' })).toEqual(classic);
    // `twoPatternFold` carries no `edges_foldAngle` at all — an absent angle is classic.
    expect(exported(twoPatternFold())).toEqual(classic);
  });

  it('fades rather than recolours under a monochrome line style, in the opacity mode', () => {
    // The interaction that makes this mode worth offering: `color` would turn a
    // black-and-white export's creases magenta.
    const svg = exported(foldWithAngles(-90, 90), {
      foldAngleDisplay: 'opacity',
      lineStyle: 'black-white',
    });
    expect(svg).toContain(`stroke="${LIGHT.monochromeInk}"`);
    expect(svg).toContain('stroke-opacity="0.500"');
  });

  it('leaves an undecided crease and its direction hint alone in both modes', () => {
    // The two features meet here. A hint is only ever carried by an *unassigned*
    // crease (`fold_direction_hint` is absent otherwise), and only `M`/`V` are ever
    // encoded — so the hint overlay must come out at full strength whatever the
    // fold-angle mode says, and the grey underneath it must not fade.
    const fold = {
      vertices_coords: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
        [0, 2],
      ],
      edges_assignment: ['B', 'B', 'B', 'B', 'U'],
      // A hinted crease still carries an angle of 0, which is exactly the shape
      // that would fade if the encoding read the angle without the assignment.
      edges_foldAngle: [0, 0, 0, 0, 0],
      'oristudio:edges_fold_direction_hint': [0, 0, 0, 0, 1],
      faces_vertices: [
        [0, 1, 2],
        [0, 2, 3],
      ],
    } as FoldDocument;

    for (const foldAngleDisplay of ['color', 'opacity'] as const) {
      const svg = exported(fold, { foldAngleDisplay });
      expect(svg).toContain(`stroke="${LIGHT.unassigned}"`);
      expect(svg).toContain(`stroke="${LIGHT.mountain}"`);
      expect(svg).not.toContain('stroke-opacity');
    }
  });

  it('uses the same anchor on a dark page', () => {
    // `--fold-angle-anchor` is defined once at :root with no per-theme override, so the
    // export's two palettes carry the same value on purpose.
    const dark = CREASE_EXPORT_PALETTES.dark;
    expect(dark.foldAngleAnchor).toEqual(LIGHT.foldAngleAnchor);
    const svg = exported(foldWithAngles(-90, 90), {
      foldAngleDisplay: 'color',
      theme: 'dark',
    });
    expectStrokeNear(svg, mixHexColors(dark.mountain, dark.foldAngleAnchor, 0.5));
  });
});

describe('crease pattern export captions', () => {
  const caption = (patch: Partial<CreaseExportCaption>): CreaseExportOptions => ({
    ...DEFAULT_CREASE_EXPORT_OPTIONS,
    caption: { title: '', subtitle: '', description: '', ...patch },
  });

  it('leaves an uncaptioned export at the bare content box', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const svg = serializeCreasePatternSvg(fold, segments, DEFAULT_CREASE_EXPORT_OPTIONS);

    expect(svg).toContain('viewBox="0 0 1024.00 1024.00"');
    expect(svg).not.toContain('<text');
    expect(svg).not.toContain('<g transform');
  });

  it('draws title, subtitle and description and grows the page', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const svg = serializeCreasePatternSvg(
      fold,
      segments,
      caption({ title: 'Crane', subtitle: 'Traditional', description: 'Folded from a square.' })
    );

    expect(svg).toContain('>Crane</text>');
    expect(svg).toContain('>Traditional</text>');
    expect(svg).toContain('>Folded from a square.</text>');
    // The crease pattern is pushed below the header block.
    expect(svg).toContain('<g transform="translate(0.00, ');
    expect(svg).not.toContain('viewBox="0 0 1024.00 1024.00"');
  });

  it('escapes caption text', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const svg = serializeCreasePatternSvg(fold, segments, caption({ title: 'Bird & <base>' }));

    expect(svg).toContain('>Bird &amp; &lt;base&gt;</text>');
    expect(svg).not.toContain('<base>');
  });
});

describe('folded figure placement', () => {
  /** A figure four times the height of the paper it was folded from. */
  function tallFigure(): OristudioCpFoldedRenderSnapshot {
    return {
      schema_version: 1,
      fixture: null,
      pass: null,
      primitives: [
        {
          sequence: 0,
          kind: 'fill_polygon',
          style: {
            paint: { kind: 'color', color: { red: 255, green: 255, blue: 255, alpha: 255 } },
            stroke: { kind: 'none' },
            antialias: 'default',
          },
          geometry: {
            kind: 'polygon',
            points: [
              { x: 0, y: 0 },
              { x: 1, y: 0 },
              { x: 1, y: 4 },
              { x: 0, y: 4 },
            ],
          },
        },
      ],
    };
  }

  /**
   * The same figure as the kernel's paper scene: the 1 × 4 sheet folded in
   * half across its width, so face 0 (the top half, turned over) lies on face
   * 1 and both fill the same 1 × 2 rectangle. Face 1 is buried.
   */
  function tallScene(): OristudioCpFoldedPaperScene {
    const rectangle = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 2 },
      { x: 0, y: 2 },
    ];
    const edges = (kinds: Array<'border' | 'fold'>) =>
      rectangle.map((from, index) => ({
        from,
        to: rectangle[(index + 1) % 4]!,
        kind: kinds[index]!,
      }));
    return {
      schema_version: 2,
      sheet_points: [],
      flipped: false,
      sheet: 4,
      faces: [
        {
          outline: rectangle,
          points: [0, 1, 2, 3],
          front_up: false,
          edges: edges(['border', 'border', 'fold', 'border']),
        },
        {
          outline: rectangle,
          points: [4, 5, 2, 3],
          front_up: true,
          edges: edges(['border', 'border', 'fold', 'border']),
        },
      ],
      subfaces: [{ polygon: rectangle, faces_top_to_bottom: [0, 1] }],
      aux_lines: [],
    };
  }

  /** The painter's faces, each one `<path>`, back to front. */
  const faceFills = (svg: string) =>
    [...svg.matchAll(/<path [^>]*fill="(#[0-9a-f]{6})"/g)].map((match) => match[1]);
  /** The snapshot serializer's fills, which stay polygons. */
  const polygonFills = (svg: string) =>
    [...svg.matchAll(/<polygon [^>]*fill="(#[0-9a-f]{6})"/g)].map((match) => match[1]);

  it('fits the figure between the top and bottom of the drawn pattern', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const artwork = buildCreaseExportArtwork(
      fold,
      segments,
      { ...DEFAULT_CREASE_EXPORT_OPTIONS, includeFoldedFigure: true },
      { foldedFigure: tallFigure() }
    );
    const layout = layoutCreaseExport(
      { title: '', subtitle: '', description: '' },
      artwork.palette,
      artwork.foldedBox,
      artwork.inset
    );

    // The figure's box ends exactly where the crease pattern's drawing does.
    expect(layout.folded!.height).toBe(layout.cp.height - artwork.inset.bottom);
    // Its aspect ratio survives the fit: four times as tall as it is wide.
    const drawnHeight = layout.folded!.height - artwork.inset.top;
    expect(artwork.foldedBox!.width).toBeCloseTo(drawnHeight / 4, 6);
  });

  it('paints the kernel’s scene in place of the snapshot when the fold has one', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const options: CreaseExportOptions = {
      ...DEFAULT_CREASE_EXPORT_OPTIONS,
      includeFoldedFigure: true,
      foldedFigure: {
        ...DEFAULT_CREASE_EXPORT_FOLDED_FIGURE,
        frontColor: '#123456',
        backColor: '#654321',
      },
    };
    const style = {
      ...DEFAULT_PAPER_STYLE,
      edges: { ...DEFAULT_PAPER_STYLE.edges, width: 1.5, color: '#0000ff' },
    };
    const artwork = buildCreaseExportArtwork(fold, segments, options, {
      foldedFigure: tallFigure(),
      foldedFigureScene: tallScene(),
      paper: { style },
    });

    // Every layer, back to front — the buried face 1 (front up) under face 0
    // (turned over) — in the dialog's colours over the export style, not the
    // snapshot's single white fill.
    expect(faceFills(artwork.folded!)).toEqual(['#123456', '#654321']);
    expect(artwork.folded).not.toContain('#ffffff');
    // Each face strokes its own outline, so no line repeats an edge of one.
    expect(artwork.folded).not.toContain('<line');
    // The edge pen in the page's px: 1.5 pt at 4/3 CSS px per pt, at the
    // export's scale over the on-screen view.
    const [, width] = /stroke="#0000ff" stroke-width="([\d.]+)"/.exec(artwork.folded!)!;
    expect(Number(width)).toBeCloseTo(1.5 * PT_TO_CSS_PX * (1024 / 720), 2);
    // Fitted like the snapshot: the box ends where the pattern's drawing does,
    // and the 1 × 2 figure keeps its aspect.
    const layout = layoutCreaseExport(
      { title: '', subtitle: '', description: '' },
      artwork.palette,
      artwork.foldedBox,
      artwork.inset
    );
    expect(layout.folded!.height).toBe(layout.cp.height - artwork.inset.bottom);
    expect(artwork.foldedBox!.width).toBeCloseTo(
      (layout.folded!.height - artwork.inset.top) / 2,
      6
    );
    // Composed with round joins, as the painter's own page is.
    const { svg } = composeCreaseExportSvg(artwork, { title: '', subtitle: '', description: '' });
    expect(svg).toMatch(/<g transform="translate\([\d.]+, [\d.]+\)" stroke-linejoin="round">/);
  });

  it('keeps every layer: the paper it is handed has no hidden-face option', () => {
    // The inset is a figure beside its pattern, not a drawing to peel apart:
    // the option belongs to the paper dialog (X12, E10).
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const artwork = buildCreaseExportArtwork(
      fold,
      segments,
      { ...DEFAULT_CREASE_EXPORT_OPTIONS, includeFoldedFigure: true },
      {
        foldedFigure: tallFigure(),
        foldedFigureScene: tallScene(),
        paper: { style: DEFAULT_PAPER_STYLE },
      }
    );

    expect(faceFills(artwork.folded!)).toHaveLength(2);
  });

  it('keeps the snapshot path for a fold with no scene, and when the figure is left out', () => {
    const fold = twoPatternFold();
    const segments = segmentFoldDocument(fold);
    const withoutScene = buildCreaseExportArtwork(
      fold,
      segments,
      { ...DEFAULT_CREASE_EXPORT_OPTIONS, includeFoldedFigure: true },
      { foldedFigure: tallFigure(), foldedFigureScene: null }
    );
    expect(polygonFills(withoutScene.folded!)).toEqual(['#ffffff']);

    const excluded = buildCreaseExportArtwork(
      fold,
      segments,
      { ...DEFAULT_CREASE_EXPORT_OPTIONS, includeFoldedFigure: false },
      { foldedFigure: tallFigure(), foldedFigureScene: tallScene() }
    );
    expect(excluded.folded).toBeNull();
    expect(excluded.foldedBox).toBeNull();
  });
});

describe('creaseExportPaperStyle', () => {
  it('pins the dialog’s colours over the export style’s paper, through the flat policy', () => {
    const style = creaseExportPaperStyle(
      {
        ...DEFAULT_PAPER_STYLE,
        paper: { front: '#101010', back: '#202020' },
        edges: { ...DEFAULT_PAPER_STYLE.edges, color: '#0000ff' },
        mountainFolds: { ...DEFAULT_PAPER_STYLE.mountainFolds, color: '#ff0000' },
        light: { ...DEFAULT_PAPER_STYLE.light, enabled: true },
      },
      { frontColor: '#ABCDEF', backColor: '#fedcba' }
    );
    expect(style.paper).toEqual({ front: '#abcdef', back: '#fedcba' });
    expect(style.edges.color).toBe('#0000ff');
    // The flat figure draws every crease with the edge pen and no light.
    expect(style.mountainFolds).toEqual(style.edges);
    expect(style.light.enabled).toBe(DEFAULT_PAPER_STYLE.light.enabled);
  });

  it('leaves the style’s own paper for a colour it cannot take', () => {
    const style = creaseExportPaperStyle(
      { ...DEFAULT_PAPER_STYLE, paper: { front: '#101010', back: '#202020' } },
      { frontColor: 'red', backColor: '' }
    );
    expect(style.paper).toEqual({ front: '#101010', back: '#202020' });
  });
});

describe('export text wrapping', () => {
  it('wraps on words and keeps hard breaks', () => {
    const lines = wrapExportText('alpha beta\ngamma', 60, 20);

    expect(lines.length).toBeGreaterThan(1);
    expect(lines.at(-1)).toBe('gamma');
  });

  it('returns nothing for blank text', () => {
    expect(wrapExportText('   ', 500, 20)).toEqual([]);
  });

  it('splits a word wider than the line rather than overflowing', () => {
    const lines = wrapExportText('x'.repeat(60), 100, 20);

    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => line.length <= 60)).toBe(true);
  });
});

describe('export layout', () => {
  const emptyCaption = { title: '', subtitle: '', description: '' };
  const palette = CREASE_EXPORT_PALETTES.light;

  it('is exactly the content box with no caption and no folded figure', () => {
    const layout = layoutCreaseExport(emptyCaption, palette);

    expect(layout).toMatchObject({ width: 1024, height: 1024 });
    expect(layout.cp).toEqual({ x: 0, y: 0, width: 1024, height: 1024 });
    expect(layout.folded).toBeNull();
  });

  it('places the folded figure to the right of the crease pattern', () => {
    const layout = layoutCreaseExport(emptyCaption, palette, { width: 600, height: 800 });

    expect(layout.folded).not.toBeNull();
    // The figure starts where the crease pattern's box ends — that box's own
    // margin is the gap — and the page adds a matching margin on the outside.
    expect(layout.folded!.x).toBe(layout.cp.x + layout.cp.width);
    expect(layout.folded!.y).toBe(layout.cp.y);
    expect(layout.width).toBeGreaterThan(layout.cp.width + layout.folded!.width);
  });

  it("counts the pattern's own margin toward the gap under the caption", () => {
    const captioned = { ...emptyCaption, title: 'Crane' };
    const noInset = layoutCreaseExport(captioned, palette, null, { top: 0, bottom: 0 });
    const inset = layoutCreaseExport(captioned, palette, null, { top: 48, bottom: 48 });

    // The drawn pattern sits the same distance below the title either way — the
    // inset is absorbed, not added on top.
    expect(inset.cp.y + 48).toBe(noInset.cp.y);
  });

  it('grows the page when the folded figure is taller than the pattern', () => {
    const layout = layoutCreaseExport(emptyCaption, palette, { width: 600, height: 1400 });

    expect(layout.height).toBe(1400);
  });
  it('keeps exported images the same way up as the editor', () => {
    // FOLD coordinates are y-down: the CP editor's model space is y-down
    // (cpModelToSvg never flips) and the TreeMaker engine
    // converts its internal y-up vertices on the way out (to_fold_document emits
    // `paper_height - loc.y`). Projecting with a flip mirrored every export
    // relative to what the user drew.
    const projector = foldProjector({
      vertices_coords: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
      ],
      edges_assignment: ['B', 'B', 'B', 'B'],
      faces_vertices: [[0, 1, 2, 3]],
    });

    const top = projector.projectPoint({ x: 0, y: 0 });
    const bottom = projector.projectPoint({ x: 0, y: 10 });
    // Smaller fold y must land at a smaller SVG y (nearer the top of the image).
    expect(top.y).toBeLessThan(bottom.y);
  });
});
