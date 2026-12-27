import { describe, expect, it } from 'vitest';
import type { PaperCanvasContext } from '../../../lib/paper/paperCanvas';
import { DEFAULT_PAPER_STYLE, PT_TO_CSS_PX, type PaperStyle } from '../../../lib/paper/paperStyle';
import stored from './paperPictures.json';
import {
  drawPicture,
  PAPER_PICTURE_IDS,
  PAPER_PICTURES,
  pictureLayers,
  pictureShows,
  pictureTargets,
  type PaperPictureId,
} from './paperPictures';
import { colorOf, penOf, withPen, type PaperPart } from './paperParts';

const { pattern, simulation, folded, step } = PAPER_PICTURES;

/** A style whose every part has a colour of its own, in no light. */
const PLAIN: PaperStyle = {
  ...DEFAULT_PAPER_STYLE,
  paper: { front: '#110000', back: '#220000' },
  edges: { ...DEFAULT_PAPER_STYLE.edges, color: '#330000' },
  mountainFolds: { ...DEFAULT_PAPER_STYLE.mountainFolds, color: '#440000' },
  valleyFolds: { ...DEFAULT_PAPER_STYLE.valleyFolds, color: '#550000' },
  mountainDiagramCreases: { ...DEFAULT_PAPER_STYLE.mountainDiagramCreases, color: '#660000' },
  valleyDiagramCreases: { ...DEFAULT_PAPER_STYLE.valleyDiagramCreases, color: '#770000' },
  arrows: { ...DEFAULT_PAPER_STYLE.arrows, color: '#880000' },
  auxCreases: {
    visible: true,
    pen: { ...DEFAULT_PAPER_STYLE.auxCreases.pen, color: '#990000' },
  },
  light: { ...DEFAULT_PAPER_STYLE.light, enabled: false },
  foldsAsEdges: false,
};

const COLORED: PaperPart[] = [
  'front',
  'back',
  'edges',
  'mountainFolds',
  'valleyFolds',
  'auxCreases',
  'mountainDiagramCreases',
  'valleyDiagramCreases',
  'arrows',
];

/** The colours the paper itself is filled in: a line's round end is a filled circle. */
const paperFills = (markup: string) =>
  new Set([...markup.matchAll(/<path [^>]*fill="(#[0-9a-f]{6})"/g)].map(([, color]) => color));
const all = (id: PaperPictureId, style: PaperStyle, pointedOut: PaperPart | null = null) =>
  pictureLayers(PAPER_PICTURES[id], style, pointedOut)
    .map(({ markup }) => markup)
    .join('');

describe('the file of the pictures', () => {
  it('gives away the paper that shows and nothing else of its design', () => {
    // The folded figure is another person's design. What is under the paper that shows, which way
    // a crease of it folds and its crease pattern all stay out.
    expect(Object.keys(stored).sort()).toEqual(['pictures', 'size', 'version']);
    const { sheet, rims, items, ...rest } = stored.pictures.folded;
    expect(rest).toEqual({});
    expect([typeof sheet, rims.length]).toEqual(['number', 2]);
    for (const item of items as unknown[][]) {
      const [kind, ...values] = item;
      if (typeof kind === 'number') {
        // A side of the paper, the way it is turned, and its outline in the picture.
        expect([0, 1]).toContain(kind);
        expect(values.length).toBeGreaterThanOrEqual(2);
      } else {
        // The outline of a layer: its ends in the picture, and how they meet others.
        expect([kind, values.length]).toEqual(['edge', 3]);
      }
    }
  });

  it('says nothing in words: no file, nobody’s name', () => {
    const words = new Set<string>();
    JSON.parse(JSON.stringify(stored), (_key, value: unknown) => {
      if (typeof value === 'string' && /[^MLZ\d., -]/.test(value)) words.add(value);
      return value;
    });
    expect([...words].sort()).toEqual([
      'aux',
      'diagram-mountain',
      'diagram-valley',
      'edge',
      'mountain',
      'valley',
      'valley-arrow',
    ]);
  });
});

describe('the pictures', () => {
  it('show every part of a style between them, each what it is a picture of', () => {
    const shows = Object.fromEntries(
      PAPER_PICTURE_IDS.map((id) => [id, [...PAPER_PICTURES[id].shows].sort()])
    );
    expect(shows).toEqual({
      pattern: ['auxCreases', 'edges', 'front', 'mountainFolds', 'valleyFolds'],
      simulation: ['auxCreases', 'back', 'edges', 'front', 'light', 'mountainFolds', 'valleyFolds'],
      folded: ['back', 'edges', 'front', 'light'],
      step: [
        'arrows',
        'auxCreases',
        'back',
        'edges',
        'mountainDiagramCreases',
        'valleyDiagramCreases',
      ],
    });
  });

  it.each(PAPER_PICTURE_IDS)('keep to their frame: the %s', (id) => {
    const { size, items } = PAPER_PICTURES[id];
    const points = items.flatMap(({ item }) =>
      item.kind === 'face' ? item.rings.flat() : [item.a, item.b]
    );
    expect(points.length).toBeGreaterThan(0);
    for (const [x, y] of points) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(size.width);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(size.height);
    }
  });

  it.each(PAPER_PICTURE_IDS)('draw each part in its own colour and no other’s: the %s', (id) => {
    const layers = pictureLayers(PAPER_PICTURES[id], PLAIN);
    for (const { part, markup } of layers) {
      const colors = COLORED.filter((other) =>
        markup.includes(colorOf(PLAIN, other as Exclude<PaperPart, 'light'>))
      );
      expect(colors).toEqual([part]);
    }
    const parts = new Set<PaperPart>(layers.map(({ part }) => part));
    expect(parts).toEqual(
      new Set([...PAPER_PICTURES[id].shows].filter((part) => part !== 'light'))
    );
  });

  it('shade folded paper by the style’s light, and never the sheet', () => {
    const lit = { ...PLAIN, light: { ...DEFAULT_PAPER_STYLE.light, enabled: true } };
    const weak = { ...lit, light: { ...lit.light, strength: 0.2 } };
    for (const id of ['simulation', 'folded'] as const) {
      // Two flat colours in no light, and each of them in more than one shade in some.
      expect(paperFills(all(id, PLAIN))).toEqual(new Set(['#110000', '#220000']));
      expect(paperFills(all(id, lit)).size).toBeGreaterThan(2);
      expect(all(id, weak)).not.toBe(all(id, lit));
    }
    for (const id of ['pattern', 'step'] as const) expect(all(id, lit)).toBe(all(id, PLAIN));
  });

  it('draw the lines that are pointed out half a point wider, and all else as it was', () => {
    const pen = penOf(PLAIN, 'mountainFolds');
    const wider = withPen(PLAIN, 'mountainFolds', { ...pen, width: pen.width + 0.5 });
    expect(all('pattern', wider)).not.toBe(all('pattern', PLAIN));
    expect(pictureLayers(pattern, PLAIN, 'mountainFolds')).toEqual(pictureLayers(pattern, wider));
    // The paper is pointed out by its rim, not by its drawing.
    expect(all('pattern', PLAIN, 'front')).toBe(all('pattern', PLAIN));
  });

  it('leave out auxiliary creases a style hides, but for the ones in the paper of a step', () => {
    const hidden = { ...PLAIN, auxCreases: { ...PLAIN.auxCreases, visible: false } };
    const drawn = (id: PaperPictureId, style: PaperStyle) =>
      pictureLayers(PAPER_PICTURES[id], style).some(({ part }) => part === 'auxCreases');
    const pressed = (id: PaperPictureId, style: PaperStyle) =>
      pictureTargets(PAPER_PICTURES[id], style).some(({ part }) => part === 'auxCreases');
    for (const id of ['pattern', 'simulation', 'step'] as const) {
      expect([drawn(id, PLAIN), pressed(id, PLAIN)]).toEqual([true, true]);
      const still = id === 'step';
      expect([drawn(id, hidden), pressed(id, hidden)]).toEqual([still, still]);
    }
  });

  it('draw a simulation’s folds as edges where the style says so, and nobody else’s', () => {
    const asEdges = { ...PLAIN, foldsAsEdges: true };
    for (const fold of ['mountainFolds', 'valleyFolds'] as const) {
      expect(pictureShows(simulation, PLAIN, fold)).toBe(true);
      expect(pictureShows(simulation, asEdges, fold)).toBe(false);
      expect(pictureShows(pattern, asEdges, fold)).toBe(true);
      expect(all('simulation', asEdges)).not.toContain(colorOf(PLAIN, fold));
      expect(pictureTargets(simulation, asEdges).map(({ part }) => part)).not.toContain(fold);
    }
  });

  it('have arrows only on the step, in the pen of arrows', () => {
    expect([pattern, simulation, folded].map(({ marks }) => marks)).toEqual([null, null, null]);
    expect(step.marks?.annotations).toHaveLength(3);
    expect(pictureLayers(step, PLAIN).at(-1)?.part).toBe('arrows');
  });

  it('come out the same on a canvas', () => {
    const filled: string[] = [];
    const nothing = () => {};
    const context: PaperCanvasContext = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      lineDashOffset: 0,
      beginPath: nothing,
      moveTo: nothing,
      lineTo: nothing,
      closePath: nothing,
      arc: nothing,
      stroke: nothing,
      setLineDash: nothing,
      fill: () => filled.push(String(context.fillStyle)),
    };
    drawPicture(context, folded, DEFAULT_PAPER_STYLE, {
      project: (point) => point,
      unitsPerPt: PT_TO_CSS_PX,
    });
    expect(filled.length).toBeGreaterThan(0);
    expect(new Set(filled)).toEqual(paperFills(all('folded', DEFAULT_PAPER_STYLE)));
  });
});
