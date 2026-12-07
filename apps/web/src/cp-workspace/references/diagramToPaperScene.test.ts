// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PAPER_PAGE, type PaperPage } from '../../lib/paper/paperPage';
import type {
  PaperFaceItem,
  PaperLineItem,
  PaperMarkupItem,
  PaperScene,
} from '../../lib/paper/paperScene';
import { DEFAULT_PAPER_STYLE, PT_TO_CSS_PX, type PaperStyle } from '../../lib/paper/paperStyle';
import {
  applyPaperStylePolicy,
  PAPER_STYLE_POLICIES,
  type PaperSurface,
} from '../../lib/paper/paperStyleResolve';
import { PT_PER_CSS_PX, mmToCssPx, pageMarginPt, paperSceneToSvg } from '../../lib/paper/paperSvg';
import { REFERENCE_COLORS } from '../../themes/applyTheme';
import { plannerSequenceWithGridFixture } from './__fixtures__/plannerSequence';
import { DIAGRAM_INK_PER_SHEET, DIAGRAM_LINE_INK, penInk } from '../../lib/stepDiagram/diagramInk';
import { createDiagramRenderContext, diagramShapes } from '../../lib/stepDiagram/DiagramPrimitives';
import { unitFrame } from './diagram/diagramFrames';
import { plannerStepDiagram } from './diagram/plannerDiagram';
import { diagramToPaperScene } from './diagramToPaperScene';
import type {
  DiagramLineStyleName,
  StepDiagramModel,
  StepDiagramPrimitive,
} from '../../lib/stepDiagram/stepDiagramModel';
import {
  DIAGRAM_PADDING,
  arcPolyline,
  createDiagramProjector,
  createOverlayProjector,
  foldArrowArc,
  withPens,
  type DiagramArc,
} from '../../lib/stepDiagram/stepDiagramGeometry';
import { referencesMarkupTokens } from './usePaperStyleTokens';

/** A References step: its style read through its policy, its markup in its workspace's tokens. */
const REFERENCES = { surface: 'references', markupTokens: referencesMarkupTokens } as const;

/** The card's box: the unit sheet at 80 px with the 10 px band round it. */
const SIZE = 100;
const SHEET_PX = SIZE * (1 - 2 * DIAGRAM_PADDING);

const UNIT = { width: 1, height: 1 };

function model(...primitives: StepDiagramPrimitive[]): StepDiagramModel {
  return { sheet: UNIT, primitives: [{ kind: 'sheet', width: 1, height: 1 }, ...primitives] };
}

function line(
  style: DiagramLineStyleName,
  from: readonly [number, number],
  to: readonly [number, number]
): StepDiagramPrimitive {
  return { kind: 'line', from, to, style };
}

function scene(
  diagram: StepDiagramModel,
  options: { style?: PaperStyle; mirrored?: boolean; ground?: string } = {}
): PaperScene {
  return diagramToPaperScene(diagram, {
    ...REFERENCES,
    style: options.style ?? DEFAULT_PAPER_STYLE,
    project: createDiagramProjector(diagram.sheet, SIZE, options.mirrored ?? false),
    ...(options.ground ? { ground: options.ground } : {}),
  });
}

/** The page that paints `result` at the screen's ratio, 0.75 pt per scene px. */
const screenPage = (result: PaperScene): PaperPage => ({
  ...DEFAULT_PAPER_PAGE,
  sheet: { mm: result.sheet / mmToCssPx(1) },
});

const faces = (result: PaperScene) =>
  result.items.filter((item): item is PaperFaceItem => item.kind === 'face');
const lines = (result: PaperScene) =>
  result.items.filter((item): item is PaperLineItem => item.kind === 'line');
/** The paper's border: the four edge lines the producer draws round the face itself, last. */
const border = (result: PaperScene) => lines(result).slice(-4);
/** The lines the model drew, which the border is painted over. */
const creases = (result: PaperScene) => lines(result).slice(0, -4);
const markups = (result: PaperScene) =>
  result.items.filter((item): item is PaperMarkupItem => item.kind === 'markup');

/** Every element of one tag in some markup, as its attribute map. */
function elements(svg: string, tag: string): Record<string, string>[] {
  return [...svg.matchAll(new RegExp(`<${tag}\\s([^>]*?)/?>`, 'g'))].map((match) =>
    Object.fromEntries([...match[1]!.matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]))
  );
}

/** The arrowheads in some markup: the paths that are filled rather than stroked. */
const heads = (svg: string) =>
  elements(svg, 'path').filter((path) => path.fill && path.fill !== 'none');

/** Two points of the card's projection, to two decimals. */
const near = (point: readonly number[], want: readonly number[]) => {
  expect(point[0]).toBeCloseTo(want[0]!, 2);
  expect(point[1]).toBeCloseTo(want[1]!, 2);
};

describe('the sheet', () => {
  it('is one unlit face of the paper’s front, its corners through the projection', () => {
    const result = scene(model());
    const [sheet] = faces(result);
    expect(faces(result)).toHaveLength(1);
    expect(sheet).toMatchObject({ face: 0, side: 'front', shade: 1, hidden: false });
    // The projector flips y: the sheet's bottom-left lands at the box's bottom-left.
    const [ring] = sheet!.rings;
    expect(ring).toHaveLength(4);
    near(ring![0]!, [10, 90]);
    near(ring![1]!, [90, 90]);
    near(ring![2]!, [90, 10]);
    near(ring![3]!, [10, 10]);
    expect(result.sheet).toBeCloseTo(SHEET_PX, 9);
    // The first item: everything else is drawn on it.
    expect(result.items[0]!.kind).toBe('face');
  });

  it('is the back when the projector is mirrored, with every fold named from that side', () => {
    const result = scene(model(line('mountain', [0, 0.5], [1, 0.5])), { mirrored: true });
    expect(faces(result)[0]!.side).toBe('back');
    expect(creases(result)[0]!.role).toBe('diagram-valley');
  });

  it('takes which face the reader is on from the caller over the projector', () => {
    // The big view's projector is onto model space, whose frame is left-handed
    // (`frame.rs`), so its flag reads `true` for the front; the panel says
    // which face the picture is of.
    const canvas = createOverlayProjector({ origin: [0, 0], ex: [80, 0], ey: [0, 80] }, 1);
    expect(canvas.mirrored).toBe(true);
    const diagram = model(line('mountain', [0, 0.5], [1, 0.5]));
    const front = diagramToPaperScene(diagram, {
      ...REFERENCES,
      style: DEFAULT_PAPER_STYLE,
      project: canvas,
      mirrored: false,
    });
    expect(faces(front)[0]!.side).toBe('front');
    expect(creases(front)[0]!.role).toBe('diagram-mountain');
    const back = diagramToPaperScene(diagram, {
      ...REFERENCES,
      style: DEFAULT_PAPER_STYLE,
      project: canvas,
      mirrored: true,
    });
    expect(faces(back)[0]!.side).toBe('back');
    expect(creases(back)[0]!.role).toBe('diagram-valley');
  });

  it('haloes a letter on the paper in the face the caller names, not the projector’s', () => {
    // A step's export is drawn through the big view's model-space projector,
    // whose handedness is the opposite of the face: a letter on the front was
    // haloed in the back's colour, a grey box on yellow paper.
    const canvas = createOverlayProjector({ origin: [0, 0], ex: [80, 0], ey: [0, 80] }, 1);
    const lettered = model(
      { kind: 'point', at: [0.5, 0.5], style: 'highlight' },
      { kind: 'label', at: [0.5, 0.5], text: 'B', style: 'highlight' }
    );
    const halo = (mirrored: boolean) => {
      const result = diagramToPaperScene(lettered, {
        ...REFERENCES,
        style: DEFAULT_PAPER_STYLE,
        project: canvas,
        mirrored,
      });
      return elements(markups(result).at(-1)!.svg, 'text')[0]!.stroke;
    };
    expect(halo(false)).toBe(DEFAULT_PAPER_STYLE.paper.front);
    expect(halo(true)).toBe(DEFAULT_PAPER_STYLE.paper.back);
    // A card's fit says the face through its own handedness, as before.
    expect(elements(markups(scene(lettered)).at(-1)!.svg, 'text')[0]!.stroke).toBe(
      DEFAULT_PAPER_STYLE.paper.front
    );
  });

  it('is drawn wherever the frame put it, and the sheet primitive is not a second one', () => {
    const placed: StepDiagramModel = {
      sheet: { width: 2, height: 1, centre: [10, 10] },
      // No sheet primitive at all: the canvas's model has the document's own border.
      primitives: [line('crease', [9, 10], [11, 10])],
    };
    const result = diagramToPaperScene(placed, {
      ...REFERENCES,
      style: DEFAULT_PAPER_STYLE,
      project: createDiagramProjector(placed.sheet, SIZE),
    });
    expect(faces(result)).toHaveLength(1);
    expect(result.sheet).toBeCloseTo(2 * createDiagramProjector(placed.sheet, SIZE).scale, 9);
    // Both ends of the crease are on the paper's edge, found round its centre.
    expect(creases(result)[0]!.onBoundary).toEqual([true, true]);
  });

  it('is a polygon sheet’s own outline, filled and bordered, measured by its extent', () => {
    // The unit square with its top-right corner cut away, and a crease from
    // its left edge to the slanted side.
    const outline = [
      [0, 0],
      [1, 0],
      [1, 0.5],
      [0.5, 1],
      [0, 1],
    ] as const;
    const pentagon: StepDiagramModel = {
      sheet: { width: 1, height: 1, outline },
      primitives: [line('crease', [0, 0.75], [0.75, 0.75])],
    };
    const project = createDiagramProjector(pentagon.sheet, SIZE);
    const result = diagramToPaperScene(pentagon, {
      ...REFERENCES,
      style: DEFAULT_PAPER_STYLE,
      project,
    });
    const [ring] = faces(result)[0]!.rings;
    expect(ring).toHaveLength(outline.length);
    ring!.forEach((corner, index) => {
      const { x, y } = project(outline[index]!);
      near(corner, [x, y]);
    });
    // One edge line for each side, over the crease; the slanted one from
    // (1, 0.5) to (0.5, 1).
    const [crease, ...edges] = lines(result);
    expect(edges.map((item) => item.role)).toEqual(outline.map(() => 'edge'));
    near(edges[2]!.a, [90, 50]);
    near(edges[2]!.b, [50, 10]);
    // Both of the crease's ends are on the paper's edge, the slanted side's included.
    expect(crease).toMatchObject({ role: 'aux', onBoundary: [true, true] });
    // The scale and the band are the extent's, as a rectangle's are.
    expect(result.sheet).toBeCloseTo(SHEET_PX, 9);
    expect(result.bounds).toEqual({ minX: 0, minY: 0, maxX: SIZE, maxY: SIZE });
  });

  it('bounds the card’s box: the sheet plus the band a letter is pushed into', () => {
    const { bounds } = scene(model());
    expect(bounds).toEqual({ minX: 0, minY: 0, maxX: SIZE, maxY: SIZE });
  });

  it('grows its bounds to hold a letter the layout pushed past the band', () => {
    // The big view's ink is a fixed number of CSS px, not a share of the
    // sheet, so a zoomed-out view has letters wider than the band. Nothing
    // holds them inside it — the page is cropped to the bounds, which take
    // them in.
    const corner = model(
      { kind: 'point', at: [0, 1], style: 'highlight' },
      { kind: 'label', at: [0, 1], text: 'A', style: 'highlight' }
    );
    const lettered = diagramToPaperScene(corner, {
      ...REFERENCES,
      style: DEFAULT_PAPER_STYLE,
      project: createOverlayProjector({ origin: [0, 0], ex: [40, 0], ey: [0, 40] }, 1),
      mirrored: false,
    });
    const [letter] = elements(markups(lettered)[0]!.svg, 'text');
    // The sheet spans 0..40 here, so the card's box alone would start at -pad.
    const pad = (40 * DIAGRAM_PADDING) / (1 - 2 * DIAGRAM_PADDING);
    expect(lettered.bounds.minX).toBeLessThan(-pad);
    expect(lettered.bounds.minX).toBeLessThanOrEqual(Number(letter!.x));
  });

  it('grows its bounds to hold every mark as drawn when asked, a Diagram page’s step, not a card’s (review 4)', () => {
    // A small sheet and the heaviest pen: the fold arrow and the ring stand far past the band a card keeps for them.
    const heavy = { ...DEFAULT_PAPER_STYLE, arrows: { ...DEFAULT_PAPER_STYLE.arrows, width: 12 } };
    const marked = model(
      {
        kind: 'fold-arrow',
        out: { center: [0.5, 0.5], radius: 0.4, from: 0.3, to: 1.2, ccw: true },
      },
      { kind: 'point', at: [0, 1], style: 'action' },
      { kind: 'line', from: [0.1, 0.1], to: [0.9, 0.1], style: 'highlight' }
    );
    const at = (marksInBounds: boolean) =>
      diagramToPaperScene(marked, {
        ...REFERENCES,
        style: heavy,
        project: createOverlayProjector({ origin: [0, 0], ex: [12, 0], ey: [0, -12] }, 1),
        mirrored: false,
        marksInBounds,
      });
    const [card, page] = [at(false), at(true)];
    // The ink as drawn, which the markup writes to a thousandth: each stroke sampled along it, half its width round it;
    // a filled head's points.
    const ink = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const take = (x: number, y: number, pad: number) => {
      ink.minX = Math.min(ink.minX, x - pad);
      ink.minY = Math.min(ink.minY, y - pad);
      ink.maxX = Math.max(ink.maxX, x + pad);
      ink.maxY = Math.max(ink.maxY, y + pad);
    };
    const svg = markups(page)[0]!.svg;
    for (const path of elements(svg, 'path')) {
      const numbers = path.d!.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g)!.map(Number);
      if (path.fill && path.fill !== 'none') {
        for (let i = 0; i + 1 < numbers.length; i += 2) take(numbers[i]!, numbers[i + 1]!, 0);
        continue;
      }
      // An arc, `M x1 y1 A r r 0 large sweep x2 y2`: its centre from its ends, as SVG finds it.
      const [x1, y1, r, , , large, sweep, x2, y2] = numbers as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      const [hx, hy] = [(x1 - x2) / 2, (y1 - y2) / 2];
      const across = Math.hypot(hx, hy);
      const radius = Math.max(r, across);
      const lift =
        (Math.sqrt(Math.max(0, radius * radius - across * across)) / across) *
        (large === sweep ? -1 : 1);
      const [cx, cy] = [(x1 + x2) / 2 + lift * hy, (y1 + y2) / 2 - lift * hx];
      const from = Math.atan2(y1 - cy, x1 - cx);
      let turn = Math.atan2(y2 - cy, x2 - cx) - from;
      if (sweep === 1 && turn < 0) turn += 2 * Math.PI;
      if (sweep === 0 && turn > 0) turn -= 2 * Math.PI;
      const half = Number(path['stroke-width']) / 2;
      for (let i = 0; i <= 2000; i += 1)
        take(
          cx + radius * Math.cos(from + (turn * i) / 2000),
          cy + radius * Math.sin(from + (turn * i) / 2000),
          half
        );
    }
    for (const circle of elements(svg, 'circle')) {
      take(
        Number(circle.cx),
        Number(circle.cy),
        Number(circle.r) + Number(circle['stroke-width'] ?? 0) / 2
      );
    }
    for (const accent of elements(svg, 'line')) {
      const half = Number(accent['stroke-width']) / 2;
      take(Number(accent.x1), Number(accent.y1), half);
      take(Number(accent.x2), Number(accent.y2), half);
    }
    // The card's own bounds leave its marks out; the page's hold them, and reach no further than they or the card do.
    expect(card.bounds.minX).toBeGreaterThan(ink.minX + 1);
    for (const side of ['minX', 'minY'] as const) {
      expect(page.bounds[side]).toBeCloseTo(Math.min(card.bounds[side], ink[side]), 2);
    }
    for (const side of ['maxX', 'maxY'] as const) {
      expect(page.bounds[side]).toBeCloseTo(Math.max(card.bounds[side], ink[side]), 2);
    }
    // Everything else as the card has it.
    expect(page.items).toEqual(
      card.items.map((item) => (item.kind === 'markup' ? { ...item, bounds: page.bounds } : item))
    );
  });

  it('places a letter where the big view does, not where a card’s box would', () => {
    // The card's layout is bounded by its viewBox and charges a letter for
    // leaving it; a page has no such edge, so the two can differ — the
    // export follows the view (`ReferencesDiagramLayer` passes no layout).
    const corner = model(
      { kind: 'point', at: [1, 0], style: 'highlight' },
      { kind: 'label', at: [1, 0], text: 'A', style: 'highlight' }
    );
    // In the style's arrow pen, as the page is: a letter keeps clear of the
    // ring, and the ring is drawn in that pen.
    const card = createDiagramProjector(UNIT, SIZE);
    const project = withPens(card, {
      ...card.pens,
      arrow: penInk(
        DEFAULT_PAPER_STYLE.arrows,
        (DEFAULT_PAPER_STYLE.arrows.width * PT_TO_CSS_PX) / card.ink
      ),
    });
    const free = createDiagramRenderContext(corner.primitives, UNIT, project);
    const placed = [...free.labels.values()][0]!;
    const [letter] = elements(markups(scene(corner))[0]!.svg, 'text');
    expect(Number(letter!.x)).toBeCloseTo(placed.x, 6);
    expect(Number(letter!.y)).toBeCloseTo(placed.y, 6);
    expect(letter!['text-anchor']).toBe(placed.anchor);
  });

  it('draws the paper’s border with the edge pen, whether or not the model has a sheet', () => {
    // A face is closed with a hairline in its own fill, so without these the
    // paper has no outline on the page at all.
    const card = scene(model());
    expect(border(card).map((item) => item.role)).toEqual(['edge', 'edge', 'edge', 'edge']);
    near(border(card)[0]!.a, [10, 90]);
    near(border(card)[0]!.b, [90, 90]);
    near(border(card)[3]!.a, [10, 10]);
    near(border(card)[3]!.b, [10, 90]);
    // The big view's model carries no sheet primitive; the border is the
    // frame's, all the same.
    const placed: StepDiagramModel = {
      sheet: { width: 2, height: 1, centre: [10, 10] },
      primitives: [line('crease', [9, 10], [11, 10])],
    };
    const view = diagramToPaperScene(placed, {
      ...REFERENCES,
      style: DEFAULT_PAPER_STYLE,
      project: createDiagramProjector(placed.sheet, SIZE),
    });
    expect(border(view).map((item) => item.role)).toEqual(['edge', 'edge', 'edge', 'edge']);
    const { svg } = paperSceneToSvg(view, DEFAULT_PAPER_STYLE, DEFAULT_PAPER_PAGE);
    const drawn = elements(svg, 'line').filter(
      (item) => item.stroke === DEFAULT_PAPER_STYLE.edges.color
    );
    expect(drawn).toHaveLength(4);
  });
});

describe('the lines', () => {
  it('take the role their style names, a step’s fold as an instruction', () => {
    const styles: Array<[DiagramLineStyleName, PaperLineItem['role']]> = [
      ['edge', 'edge'],
      ['mountain', 'diagram-mountain'],
      ['pinch-mountain', 'diagram-mountain'],
      ['valley', 'diagram-valley'],
      ['pinch-valley', 'diagram-valley'],
      ['crease', 'aux'],
      ['aux', 'aux'],
      ['dotted', 'aux'],
      ['unfolded', 'aux'],
    ];
    const result = scene(
      model(...styles.map(([style], i) => line(style, [0.1, 0.1 * (i + 1)], [0.9, 0.1 * (i + 1)])))
    );
    expect(creases(result).map((item) => item.role)).toEqual(styles.map(([, role]) => role));
    for (const item of lines(result)) expect(item).toMatchObject({ face: 0, hidden: false });
    // In scene px, through the same projection as the sheet.
    near(creases(result)[0]!.a, [18, 82]);
    near(creases(result)[0]!.b, [82, 82]);
  });

  // The creases an earlier step made are the paper as it stands; the
  // pattern's own aux lines are the References option's, the style's switch
  // until it is set.
  it('keep the made creases, and the pattern’s aux lines only when shown', () => {
    const diagram = model(line('crease', [0, 0.5], [1, 0.5]), line('aux', [0.5, 0], [0.5, 1]));
    const hidden: PaperStyle = {
      ...DEFAULT_PAPER_STYLE,
      auxCreases: { ...DEFAULT_PAPER_STYLE.auxCreases, visible: false },
    };
    const drawn = (style: PaperStyle, showAux?: boolean | null) =>
      creases(
        diagramToPaperScene(diagram, {
          ...REFERENCES,
          style,
          project: createDiagramProjector(diagram.sheet, SIZE, false),
          showAux,
        })
      ).length;
    expect(drawn(DEFAULT_PAPER_STYLE)).toBe(2);
    expect(drawn(hidden)).toBe(1);
    expect(drawn(hidden, true)).toBe(2);
    expect(drawn(DEFAULT_PAPER_STYLE, false)).toBe(1);
  });

  it('flag an aux line’s end on the sheet’s edge for erode, and nothing else’s', () => {
    const result = scene(
      model(
        line('crease', [0, 0.5], [0.6, 0.5]),
        line('crease', [0.2, 0.2], [0.7, 0.7]),
        line('valley', [0, 0.25], [1, 0.25]),
        line('edge', [0, 0], [1, 0])
      )
    );
    expect(creases(result).map((item) => item.onBoundary)).toEqual([
      [true, false],
      [false, false],
      [false, false],
      [false, false],
    ]);
  });

  it('erode on the page by the style’s share of the sheet, as the card does', () => {
    const style: PaperStyle = { ...DEFAULT_PAPER_STYLE, erode: 0.1 };
    const result = scene(model(line('crease', [0, 0.5], [1, 0.5])), { style });
    const page = { ...screenPage(result), paddingMm: 0 };
    const { svg } = paperSceneToSvg(result, style, page);
    // The crease comes first; the border's four lines are painted over it.
    const crease = elements(svg, 'line')[0];
    // 0.1 of 80 px is 8 px in from the sheet's edge at 10 px; 0.75 pt per px
    // on a page at the screen's ratio, past the stroke room a zero margin keeps.
    const room = pageMarginPt(style, page);
    expect(Number(crease!.x1)).toBeCloseTo(18 * PT_PER_CSS_PX + room, 2);
    expect(Number(crease!.x2)).toBeCloseTo(82 * PT_PER_CSS_PX + room, 2);
    expect(crease!.stroke).toBe(DEFAULT_PAPER_STYLE.auxCreases.pen.color);
  });

  it('flatten an arc with a fold style to the runs between its samples', () => {
    const arc: DiagramArc = {
      center: [0.5, 0.5],
      radius: 0.3,
      from: 0,
      to: Math.PI / 2,
      ccw: true,
    };
    const result = scene(model({ kind: 'arc', ...arc, style: 'mountain' }));
    const runs = creases(result);
    const samples = arcPolyline(arc);
    expect(runs).toHaveLength(samples.length - 1);
    const project = createDiagramProjector(UNIT, SIZE);
    runs.forEach((run, i) => {
      expect(run.role).toBe('diagram-mountain');
      const from = project(samples[i]!);
      const to = project(samples[i + 1]!);
      near(run.a, [from.x, from.y]);
      near(run.b, [to.x, to.y]);
    });
    // An arc in a style with no pen stays a symbol.
    const kept = scene(model({ kind: 'arc', ...arc, style: 'highlight' }));
    expect(creases(kept)).toHaveLength(0);
    expect(markups(kept)[0]!.svg).toContain('<path');
  });
});

describe('the markup', () => {
  const arrow = foldArrowArc([0.2, 0.5], [0.8, 0.5], [0.5, 0.5])!;
  const symbols = model(
    line('crease', [0, 0.5], [1, 0.5]),
    {
      kind: 'region',
      corners: [
        [0.2, 0],
        [0.4, 0],
        [0.4, 1],
        [0.2, 1],
      ],
    },
    line('highlight', [0.3, 0], [0.3, 1]),
    { kind: 'point', at: [0.2, 0.5], style: 'highlight' },
    { kind: 'label', at: [0.2, 0.5], text: 'A', style: 'highlight' },
    { kind: 'fold-arrow', out: arrow },
    { kind: 'turn-over', at: [0.5, 0.5] },
    line('pinch', [0.4, 0.4], [0.6, 0.6])
  );

  it('carries every symbol the painter has no word for, after the lines, with the wash under them', () => {
    const result = scene(symbols);
    const kinds = result.items.map((item) => item.kind);
    // The face, the wash, the model's one crease, the border over it, the
    // symbols.
    expect(kinds).toEqual(['face', 'markup', 'line', 'line', 'line', 'line', 'line', 'markup']);
    expect((result.items[2] as PaperLineItem).role).not.toBe('edge');
    expect(
      result.items.slice(3, 7).every((item) => item.kind === 'line' && item.role === 'edge')
    ).toBe(true);
    const [wash, over] = markups(result);
    expect(elements(wash!.svg, 'polygon')).toHaveLength(1);
    expect(wash!.svg).not.toContain('<path');
    expect(over!.svg).toContain('<circle');
    expect(over!.svg).toContain('>A</text>');
    // The highlight line, the arrow's two strokes, the glyph's, and the pinch.
    expect(elements(over!.svg, 'line')).toHaveLength(2);
    expect(elements(over!.svg, 'path').length).toBeGreaterThanOrEqual(3);
    expect(over!.bounds).toEqual(result.bounds);
    for (const item of markups(result)) expect(item.hidden).toBe(false);
  });

  it('has no class in it: every colour is an attribute, resolved from the style', () => {
    const style: PaperStyle = {
      ...DEFAULT_PAPER_STYLE,
      paper: { front: '#fff8e1', back: '#d0d0d0' },
      edges: { ...DEFAULT_PAPER_STYLE.edges, color: '#102030' },
      auxCreases: {
        visible: true,
        pen: { ...DEFAULT_PAPER_STYLE.auxCreases.pen, color: '#8090a0' },
      },
      arrows: { width: 1.5, color: '#405060', dash: null, cap: 'round' },
    };
    const result = scene(symbols, { style, ground: '#fafafa' });
    for (const item of markups(result)) {
      expect(item.svg).not.toContain('class=');
      expect(item.svg).not.toContain('var(');
    }
    const [wash, over] = markups(result);
    expect(elements(wash!.svg, 'polygon')[0]).toMatchObject({
      fill: REFERENCE_COLORS.light.input,
      'fill-opacity': '0.12',
      stroke: 'none',
    });
    // The arrowhead is the arrow pen's; the mark's ring takes the edge pen's
    // ink; the letter the accent, in a named font, with the paper it stands on
    // for its halo (the page's ground is the halo of a letter off the sheet).
    expect(heads(over!.svg).map((p) => p.fill)).toEqual(['#405060', '#405060']);
    expect(elements(over!.svg, 'circle')[0]).toMatchObject({ fill: 'none', stroke: '#102030' });
    expect(elements(over!.svg, 'text')[0]).toMatchObject({
      fill: REFERENCE_COLORS.light.input,
      stroke: '#fff8e1',
      'paint-order': 'stroke',
      'font-weight': '700',
    });
    expect(elements(over!.svg, 'text')[0]!['font-family']).toContain('Inter');
    // A pinch of no known direction keeps its grey — the aux pen's colour.
    const [highlight, pinch] = elements(over!.svg, 'line');
    expect(highlight!.stroke).toBe(REFERENCE_COLORS.light.input);
    expect(pinch!.stroke).toBe('#8090a0');
  });

  it('draws the fold arrow with the arrow pen: its width in scene px, its colour and cap', () => {
    const style: PaperStyle = {
      ...DEFAULT_PAPER_STYLE,
      arrows: { width: 1.5, color: '#405060', dash: null, cap: 'round' },
    };
    const result = scene(symbols, { style });
    const [, over] = markups(result);
    const strokes = elements(over!.svg, 'path').filter((p) => p.stroke === '#405060');
    // The arrow's two strokes and the turn-over glyph's.
    expect(strokes.length).toBe(3);
    const widthPx = 1.5 * PT_TO_CSS_PX;
    for (const stroke of strokes.slice(0, 2)) {
      expect(Number(stroke['stroke-width'])).toBeCloseTo(widthPx, 6);
      expect(stroke['stroke-linecap']).toBe('round');
    }
    // At the screen's ratio the group scales by 0.75 pt/px, so the pen is its pt.
    const { svg } = paperSceneToSvg(result, style, screenPage(result));
    const group = svg.match(/<g transform="translate\([^)]*\) scale\(([\d.]+)\)">/);
    expect(Number(group![1]) * widthPx).toBeCloseTo(1.5, 2);
    // A card's own arrow, for comparison, is the table's weight in ink.
    const ink = SHEET_PX * DIAGRAM_INK_PER_SHEET;
    expect(widthPx).not.toBeCloseTo(DIAGRAM_LINE_INK.arrow.width * ink, 3);
  });

  it('is inked from the tokens the caller hands it, from the style read through its surface', () => {
    const style: PaperStyle = {
      ...DEFAULT_PAPER_STYLE,
      arrows: { width: 1.5, color: '#405060', dash: null, cap: 'round' },
    };
    const accent = '#00a651';
    const read: PaperStyle[] = [];
    const over = (surface: PaperSurface) =>
      markups(
        diagramToPaperScene(symbols, {
          style,
          surface,
          project: createDiagramProjector(symbols.sheet, SIZE),
          markupTokens: (seen) => {
            read.push(seen);
            return { ...referencesMarkupTokens(seen), '--cp-reference-input': accent };
          },
        })
      ).at(-1)!.svg;
    // The accent handed in is every letter's ink; the arrow is the style's pen.
    const step = over('references');
    expect(read[0]).toEqual(applyPaperStylePolicy(style, PAPER_STYLE_POLICIES.references));
    expect(elements(step, 'text')[0]!.fill).toBe(accent);
    expect(heads(step).map((p) => p.fill)).toEqual(['#405060', '#405060']);
    // A surface whose policy has no arrow reads the style's as the default pen.
    const flat = over('folded-flat');
    expect(read[1]!.arrows).toEqual(DEFAULT_PAPER_STYLE.arrows);
    expect(heads(flat).map((p) => p.fill)).toEqual([
      DEFAULT_PAPER_STYLE.arrows.color,
      DEFAULT_PAPER_STYLE.arrows.color,
    ]);
  });

  it('is absent when the step has no symbols', () => {
    const result = scene(model(line('valley', [0, 0.5], [1, 0.5])));
    expect(markups(result)).toHaveLength(0);
    expect(result.items.map((item) => item.kind)).toEqual([
      'face',
      ...Array<'line'>(5).fill('line'),
    ]);
  });
});

/**
 * `leaving`'s marks on a transparent page, as `diagramToPaperScene` drew them
 * before X11 (generated at c53cc04d9): one copy of each mark, in the style's
 * inks, no clip. Regenerated when the heads took a printed diagram's slimmer,
 * concave shape and came to sit on their strokes' ends — the return stops at
 * the head's notch, and the glyph's stroke at its own — and again when the
 * rings shrank to four fifths and took the arrow's pen: the outgoing stroke
 * starts and stops on the smaller rim, and the return is built from there. And
 * again when a ring's stroke became three quarters of the arrow's, as a
 * printed diagram draws it lighter than the arrow.
 */
const BEFORE_TWO_INKS = [
  '<circle cx="34" cy="50" r="2.558333333333333" stroke-width="1.0499999999999998" fill="none" stroke="#000000"></circle>',
  '<circle cx="94" cy="50" r="2.558333333333333" stroke-width="1.0499999999999998" fill="none" stroke="#000000"></circle>',
  '<g>',
  '<path d="M 36.242 48.768 A 60 60 0 0 1 91.758 48.768" stroke-width="1.4" stroke-linecap="round" fill="none" stroke="#000000"></path>',
  '<path d="M 91.758 48.768 A 41.321 41.321 0 0 0 38.65 37.996" stroke-width="1.4" stroke-linecap="round" fill="none" stroke="#000000"></path>',
  '<path d="M 33.595 40.857 L 38.734 35.555 Q 37.54 38.624 40.786 39.181 Z" fill="#000000"></path>',
  '</g>',
  '<g transform="translate(33.2 -2.9103) scale(1.1586)">',
  '<path d="M 22.698 2.802 C 18.677 0.595 13.926 1.855 13.926 1.855 C 8.533 2.887 8.711 7.191 8.711 7.191 C 8.698 9.071 9.698 10.738 11.328 11.674 C 12.958 12.610 14.966 12.596 16.583 11.638 C 18.200 10.679 19.176 8.925 19.138 7.046 C 19.138 7.046 19.318 2.887 13.925 1.855 C 13.925 1.855 5.675 0.094 1.496 5.066" stroke-width="1.2083333333333333" stroke-linecap="round" fill="none" stroke="#000000"></path>',
  '<path d="M 25.645 4.42 L 21.471 3.504 Q 23.345 3.157 22.632 1.39 Z" fill="#000000"></path>',
  '</g>',
].join('');

describe('a letter’s halo across the sheet’s edge (rf7)', () => {
  // Three letters: A in the middle, wholly on the sheet; B hard by its right
  // edge, which its letter stands across; C at a corner, pushed off it.
  const lettered = model(
    { kind: 'label', at: [0.5, 0.5], text: 'A', style: 'highlight' },
    { kind: 'label', at: [0.93, 0.3], text: 'B', style: 'highlight' },
    { kind: 'label', at: [1, 1], text: 'C', style: 'highlight' }
  );
  const over = (result: PaperScene) => markups(result).at(-1)!.svg;
  const letters = (svg: string) =>
    Object.fromEntries(
      [...svg.matchAll(/<text\s([^>]*)>([^<]*)<\/text>/g)].map((m) => [m[2], m[1]])
    );
  const stroke = (attributes: string) => /stroke="([^"]*)"/.exec(attributes)![1];

  it('paints the halo of a letter across the edge with the sheet: its face on it, the ground off it', () => {
    for (const mirrored of [false, true]) {
      const svg = over(scene(lettered, { mirrored, ground: '#fafafa' }));
      const face = mirrored ? DEFAULT_PAPER_STYLE.paper.back : DEFAULT_PAPER_STYLE.paper.front;
      const strokes = Object.fromEntries(
        Object.entries(letters(svg)).map(([text, attributes]) => [text, stroke(attributes)])
      );
      // Wholly on and wholly off: one colour, as before.
      expect(strokes.A).toBe(face);
      expect(strokes.C).toBe('#fafafa');
      // Across: one stroke, painted by a pattern in the same markup, just before it.
      expect(strokes.B).toMatch(/^url\(#step-diagram-halo-[0-9a-f]{16}\)$/);
      const id = /^url\(#(.*)\)$/.exec(strokes.B!)![1]!;
      const [pattern] = elements(svg, 'pattern');
      expect(pattern).toMatchObject({ id, patternUnits: 'userSpaceOnUse' });
      expect(svg.indexOf(`id="${id}"`)).toBeLessThan(svg.indexOf(`url(#${id})`));
      // Its tile: the ground, with the sheet over it in its face, placed from the tile's corner.
      const [x, y] = [Number(pattern!.x), Number(pattern!.y)];
      expect(elements(svg, 'rect')[0]).toMatchObject({
        width: pattern!.width,
        height: pattern!.height,
        fill: '#fafafa',
      });
      const [sheet] = elements(svg, 'polygon');
      expect(sheet!.fill).toBe(face);
      const corners = sheet!.points!.split(' ').map((point) => {
        const [px, py] = point.split(',').map(Number);
        return `${Math.round((px! + x) * 100) / 100},${Math.round((py! + y) * 100) / 100}`;
      });
      expect(corners.sort()).toEqual(['10,10', '10,90', '90,10', '90,90']);
      // The tile is past the letter and its halo, so it never repeats under them: B's box and more.
      const bx = Number(/(?:^|\s)x="([^"]*)"/.exec(letters(svg).B!)![1]);
      expect(x).toBeLessThan(bx - 8);
      expect(x + Number(pattern!.width)).toBeGreaterThan(bx + 8);
      // Each letter is set once: one stroke under its fill, not copies clipped either side of the edge.
      expect([...svg.matchAll(/<text\s/g)]).toHaveLength(3);
    }
  });

  it('is one colour on a sheet whose face is the ground, and keeps its classes on screen', () => {
    // A white sheet on a white page: no pattern, whatever the letter stands on.
    const white = over(
      scene(lettered, {
        style: {
          ...DEFAULT_PAPER_STYLE,
          paper: { ...DEFAULT_PAPER_STYLE.paper, front: '#FFFFFF' },
        },
      })
    );
    expect(white).not.toContain('<pattern');
    expect(stroke(letters(white).B!)).toBe('#ffffff');
    // On screen the theme colours the halo, by its class: as before.
    const project = createDiagramProjector(UNIT, SIZE, false);
    const context = createDiagramRenderContext(lettered.primitives, UNIT, project);
    const screen = renderToStaticMarkup(
      createElement('svg', null, diagramShapes(lettered.primitives, context))
    );
    expect(screen).not.toContain('<pattern');
    expect(screen).not.toContain('stroke="');
    expect(screen.match(/class="[^"]*step-diagram__label[^"]*"/g)).toHaveLength(3);
  });
});

describe('a mark off the sheet, on the page', () => {
  // X11: an arrow that arcs off the sheet, the turn-over glyph beside it and a
  // ring past the edge lie on the page, and take an ink that reads there.
  const leaving = model(
    line('valley', [0.5, 0], [0.5, 1]),
    { kind: 'point', at: [0.3, 0.5], style: 'normal' },
    { kind: 'point', at: [1.05, 0.5], style: 'normal' },
    { kind: 'fold-arrow', out: foldArrowArc([0.3, 0.5], [1.05, 0.5], [0.5, 0.5])! },
    { kind: 'turn-over', at: [0.5, 1.06] }
  );
  const over = (result: PaperScene) => markups(result).at(-1)!.svg;
  const host = (svg: string) => {
    const element = document.createElement('div');
    element.innerHTML = `<svg>${svg}</svg>`;
    return element;
  };
  const clipOf = (element: Element) => element.closest('[clip-path]')?.getAttribute('clip-path');

  it('is unchanged on a transparent page, which reads as white', () => {
    const transparent = scene(leaving);
    // The markup as it was before a mark had two inks (c53cc04d9), byte for
    // byte: a page that takes the marks' own inks gets what it always got.
    expect(over(transparent)).toBe(BEFORE_TWO_INKS);
    expect(over(scene(leaving, { ground: '#ffffff' }))).toBe(BEFORE_TWO_INKS);
    // Black ink on white: one copy of each mark, in the style's ink, no clip.
    expect(over(transparent)).not.toContain('clip');
    expect(elements(over(transparent), 'circle').map((ring) => ring.stroke)).toEqual([
      DEFAULT_PAPER_STYLE.edges.color,
      DEFAULT_PAPER_STYLE.edges.color,
    ]);
    expect(heads(over(transparent)).map((head) => head.fill)).toEqual([
      DEFAULT_PAPER_STYLE.arrows.color,
      DEFAULT_PAPER_STYLE.arrows.color,
    ]);
  });

  it('lifts the marks off the sheet on a dark page, and leaves the paper’s alone', () => {
    const dark = scene(leaving, { ground: '#15181c' });
    const svg = host(over(dark));
    const [paper, ground] = [...svg.querySelectorAll('defs > clipPath')];
    // The paper is the face below: the sheet's corners through the fit.
    expect(paper!.querySelector('polygon')!.getAttribute('points')).toBe('10,90 90,90 90,10 10,10');
    expect(ground!.querySelector('path')!.getAttribute('clip-rule')).toBe('evenodd');
    const inks = (tag: string, attribute: string) =>
      [...svg.querySelectorAll(tag)]
        .filter((element) => !element.closest('defs'))
        .map((element) => [clipOf(element), element.getAttribute(attribute)]);
    const off = `url(#${ground!.id})`;
    const on = `url(#${paper!.id})`;
    // Each ring twice: white where it is off the sheet, the edge pen's ink on it.
    expect(inks('circle', 'stroke')).toEqual([
      [off, '#ffffff'],
      [on, DEFAULT_PAPER_STYLE.edges.color],
      [off, '#ffffff'],
      [on, DEFAULT_PAPER_STYLE.edges.color],
    ]);
    // The arrow's strokes and the glyph's, and both heads, the same way.
    const strokes = inks('path', 'stroke').filter(([, color]) => color !== null);
    for (const [clip, color] of strokes) {
      expect(color).toBe(clip === off ? '#ffffff' : DEFAULT_PAPER_STYLE.arrows.color);
    }
    expect(strokes).toHaveLength(6);
    const filled = inks('path', 'fill').filter(([, color]) => color !== 'none');
    expect(filled).toHaveLength(4);
    for (const [clip, color] of filled) {
      expect(color).toBe(clip === off ? '#ffffff' : DEFAULT_PAPER_STYLE.arrows.color);
    }
    // The creases are the painter's, on the paper, in their pens.
    expect(creases(dark).map((crease) => crease.role)).toEqual(['diagram-valley']);
  });

  it('keeps a style ink that already reads on the page', () => {
    const style: PaperStyle = {
      ...DEFAULT_PAPER_STYLE,
      edges: { ...DEFAULT_PAPER_STYLE.edges, color: '#f4f4f4' },
      arrows: { ...DEFAULT_PAPER_STYLE.arrows, color: '#ffd400' },
    };
    const result = scene(leaving, { style, ground: '#15181c' });
    expect(over(result)).not.toContain('clip');
    expect(heads(over(result)).map((head) => head.fill)).toEqual(['#ffd400', '#ffd400']);
  });

  it('paints through paperSceneToSvg with its clip pair inside the page', () => {
    const page = paperSceneToSvg(scene(leaving, { ground: '#15181c' }), DEFAULT_PAPER_STYLE, {
      ...DEFAULT_PAPER_PAGE,
      background: '#15181c',
    });
    const ids = [...page.svg.matchAll(/<clipPath id="([^"]+)"/g)].map((match) => match[1]);
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(page.svg).toContain(`clip-path="url(#${id})"`);
    const opened = page.svg.match(/<(g|text|clipPath|defs)\b/g)!.length;
    const closed = page.svg.match(/<\/(g|text|clipPath|defs)>/g)!.length;
    expect(opened).toBe(closed);
  });
});

describe('a whole step', () => {
  it('paints through paperSceneToSvg as a page in the style’s pens, its fold in the diagram-crease pen', () => {
    const sequence = plannerSequenceWithGridFixture();
    // The fixture's CP step: earlier creases, the references it is made
    // against, its fold arrow, the valley it makes, and the letters.
    const step = plannerStepDiagram(sequence, unitFrame(sequence), 2)!;
    expect(step.primitives.some((p) => p.kind === 'fold-arrow')).toBe(true);
    expect(step.primitives.some((p) => p.kind === 'line' && p.style === 'valley')).toBe(true);
    const style: PaperStyle = {
      ...DEFAULT_PAPER_STYLE,
      valleyDiagramCreases: { width: 0.7, color: '#123456', dash: [4, 2], cap: 'butt' },
      // The fold pen is a crease pattern's line, which a step's instruction is not.
      valleyFolds: { width: 1.2, color: '#fedcba', dash: null, cap: 'butt' },
      auxCreases: { visible: true, pen: { width: 0.3, color: '#abcdef', dash: null, cap: 'butt' } },
      erode: 0.02,
    };
    const result = scene(step, { style });
    expect(faces(result)).toHaveLength(1);
    expect(creases(result).length).toBeGreaterThan(1);
    expect(markups(result)).toHaveLength(1);

    const page = paperSceneToSvg(result, style, DEFAULT_PAPER_PAGE);
    expect(page.svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(page.svg.trimEnd().endsWith('</svg>')).toBe(true);
    expect(page.svg).not.toContain('class=');
    // Every opened tag is closed: the markup is well formed inside the page.
    const opened = page.svg.match(/<(g|text)\b/g)!.length;
    const closed = page.svg.match(/<\/(g|text)>/g)!.length;
    expect(opened).toBe(closed);
    const drawn = elements(page.svg, 'line');
    const valley = drawn.filter((l) => l.stroke === '#123456');
    expect(valley.length).toBeGreaterThan(0);
    expect(valley[0]).toMatchObject({ 'stroke-width': '0.70', 'stroke-dasharray': '2.80 1.40' });
    expect(drawn.some((l) => l.stroke === '#fedcba')).toBe(false);
    expect(drawn.some((l) => l.stroke === '#abcdef' && l['stroke-width'] === '0.30')).toBe(true);
    // The sheet is the page's first path, ahead of the markup's own.
    expect(elements(page.svg, 'path')[0]!.fill).toBe(style.paper.front);
    expect(page.svg).not.toContain('<polygon');
    // The step's own arrow and letters are in the page, in the page's group.
    expect(page.svg).toContain('<g transform="translate(');
    expect(page.svg).toContain('</text>');
  });
});
