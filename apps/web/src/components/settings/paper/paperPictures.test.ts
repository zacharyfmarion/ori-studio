import { distanceToSegment } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import type { ScenePoint } from '../../../lib/paper/paperScene';
import { DEFAULT_PAPER_STYLE, PT_TO_CSS_PX, type PaperStyle } from '../../../lib/paper/paperStyle';
import stored from './paperPictures.json';
import {
  drawPicture,
  isInPicture,
  PAPER_PICTURE_IDS,
  PAPER_PICTURES,
  partSeenAt,
  pictureMarks,
  pictureShows,
  shownAt,
  showOn,
  STEP_TEXT,
  STEPPED_BACK,
  type PaperPicture,
  type PaperPictureId,
} from './paperPictures';
import { placesIn, pointsOf } from './paperPictures.testSupport';
import {
  isPaperLinePart,
  isPaperSidePart,
  PAPER_SIDE_PARTS,
  penOf,
  type PaperLinePart,
  type PaperPart,
  type PaperSidePart,
} from './paperParts';

const { pattern, simulation, folded, step } = PAPER_PICTURES;

/** A style whose every part has a colour and a width of its own, in no light. */
const PLAIN: PaperStyle = {
  ...DEFAULT_PAPER_STYLE,
  paper: { front: '#110000', back: '#220000' },
  edges: { ...DEFAULT_PAPER_STYLE.edges, color: '#330000', width: 1.1 },
  mountainFolds: { ...DEFAULT_PAPER_STYLE.mountainFolds, color: '#440000', width: 1.2 },
  valleyFolds: { ...DEFAULT_PAPER_STYLE.valleyFolds, color: '#550000', width: 1.3 },
  mountainDiagramCreases: {
    ...DEFAULT_PAPER_STYLE.mountainDiagramCreases,
    color: '#660000',
    width: 1.4,
  },
  valleyDiagramCreases: {
    ...DEFAULT_PAPER_STYLE.valleyDiagramCreases,
    color: '#770000',
    width: 1.5,
  },
  arrows: { ...DEFAULT_PAPER_STYLE.arrows, color: '#880000', width: 1.6 },
  auxCreases: {
    visible: true,
    pen: { ...DEFAULT_PAPER_STYLE.auxCreases.pen, color: '#990000', width: 0.7 },
  },
  light: { ...DEFAULT_PAPER_STYLE.light, enabled: false },
  foldsAsEdges: false,
};

const COLORED = [
  'front',
  'back',
  'edges',
  'mountainFolds',
  'valleyFolds',
  'auxCreases',
  'mountainDiagramCreases',
  'valleyDiagramCreases',
  'arrows',
] as const satisfies (PaperSidePart | PaperLinePart)[];

/** Something a picture fills or strokes. */
interface Paint {
  color: string;
  /** How wide it is stroked; null for a fill. */
  width: number | null;
  alpha: number;
  path: string;
}

/** All that a picture paints of its paper, in order. */
function painted(
  id: PaperPictureId,
  style: PaperStyle,
  options?: Parameters<typeof drawPicture>[3]
): Paint[] {
  const paints: Paint[] = [];
  let path = '';
  const add = (color: unknown, width: number | null) =>
    paints.push({ color: String(color), width, alpha: context.globalAlpha, path });
  const context: Parameters<typeof drawPicture>[0] = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    globalAlpha: 1,
    beginPath: () => {
      path = '';
    },
    moveTo: (x, y) => {
      path += `M${x} ${y}`;
    },
    lineTo: (x, y) => {
      path += `L${x} ${y}`;
    },
    closePath: () => {
      path += 'Z';
    },
    arc: (x, y, radius) => {
      path += `O${x} ${y} ${radius}`;
    },
    setLineDash: () => {},
    fill: () => add(context.fillStyle, null),
    stroke: () => add(context.strokeStyle, context.lineWidth),
  };
  drawPicture(context, PAPER_PICTURES[id], style, options);
  return paints;
}

/** Whose colour something is painted in, in the plain style. */
const partIn = (color: string) =>
  COLORED.find(
    (part) => (isPaperSidePart(part) ? PLAIN.paper[part] : penOf(PLAIN, part).color) === color
  );
const partsPainted = (paints: Paint[]) =>
  new Set(paints.map(({ color }) => partIn(color) ?? color));
/** The colours the paper is filled in. A line's round end is a filled circle. */
const paperFills = (paints: Paint[]) =>
  new Set(
    paints
      .filter(({ width, path }) => width === null && path.endsWith('Z'))
      .map((each) => each.color)
  );
/** What a picture's paper and lines are drawn from. Its arrows are drawn over them. */
const drawnOf = (id: PaperPictureId): Set<PaperPart> =>
  new Set([...PAPER_PICTURES[id].shows].filter((part) => part !== 'light' && part !== 'arrows'));

type Line = readonly [ScenePoint, ScenePoint];

/** The sides of a ring. */
const sidesOf = (ring: ScenePoint[]) => ring.map((a, i): Line => [a, ring[(i + 1) % ring.length]!]);

const lengthOf = ([a, b]: Line) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Whether a point is in paper of these rings, which are filled even-odd. */
const holds = (rings: ScenePoint[][], [x, y]: ScenePoint) =>
  rings
    .flatMap(sidesOf)
    .filter(
      ([[ax, ay], [bx, by]]) => ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax
    ).length %
    2 ===
  1;

/** The point part of the way along a line, some px off to a side of it. */
const pointOf = (line: Line, along: number, off = 0): ScenePoint => {
  const [[ax, ay], [bx, by]] = line;
  const across = off / lengthOf(line);
  return [ax + along * (bx - ax) - across * (by - ay), ay + along * (by - ay) + across * (bx - ax)];
};

/** The points off the middle of a line, on either side of it. */
const besideOf = (line: Line, off = 1) => [off, -off].map((each) => pointOf(line, 0.5, each));

/** The paper of a picture, from the one on top down. */
const facesOf = ({ items }: PaperPicture) =>
  items
    .flatMap(({ item, normal }) => (item.kind === 'face' ? [{ ...item, normal }] : []))
    .reverse();

/** The face on top somewhere, of faces from the one on top down. */
const faceAt = (faces: ReturnType<typeof facesOf>, at: ScenePoint) =>
  faces.find(({ rings }) => holds(rings, at));

/** The lines of SVG path data that has only lines. */
const linesOf = (path: string) =>
  path.split('M').flatMap((run) => {
    if (!run) return [];
    const points = run
      .replace('Z', '')
      .split('L')
      .map((point) => point.split(' ').map(Number) as unknown as ScenePoint);
    if (run.endsWith('Z')) points.push(points[0]!);
    return points.slice(1).map((to, i): Line => [points[i]!, to]);
  });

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
      // Its paper is white in every style: only its lines are drawn.
      pattern: ['auxCreases', 'edges', 'mountainFolds', 'valleyFolds'],
      simulation: ['back', 'edges', 'front', 'light', 'mountainFolds', 'valleyFolds'],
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

  it.each(PAPER_PICTURE_IDS)('keep to what is on show of them: the %s', (id) => {
    const { view, items } = PAPER_PICTURES[id];
    const points = items.flatMap(({ item }) =>
      item.kind === 'face' ? item.rings.flat() : [item.a, item.b]
    );
    expect(points.length).toBeGreaterThan(0);
    for (const [x, y] of points) {
      expect(x).toBeGreaterThanOrEqual(view.x);
      expect(x).toBeLessThanOrEqual(view.x + view.width);
      expect(y).toBeGreaterThanOrEqual(view.y);
      // A step has its text under it.
      expect(y).toBeLessThanOrEqual(id === 'step' ? STEP_TEXT.y : view.y + view.height);
    }
  });

  it.each(PAPER_PICTURE_IDS)('draw each part in its own colour: the %s', (id) => {
    expect(partsPainted(painted(id, PLAIN))).toEqual(drawnOf(id));
  });

  it.each(PAPER_PICTURE_IDS)(
    'draw each line exactly as wide as its pen, whatever is pointed out: the %s',
    (id) => {
      const widths = (paints: Paint[]) => {
        const found = new Map<PaperPart, Set<number>>();
        for (const { color, width } of paints) {
          const part = partIn(color)!;
          if (width === null || !isPaperLinePart(part)) continue;
          found.set(part, (found.get(part) ?? new Set()).add(width));
        }
        return found;
      };
      const lines = [...drawnOf(id)].filter(isPaperLinePart);
      const own = new Map(
        lines.map((part) => [part, new Set([penOf(PLAIN, part).width * PT_TO_CSS_PX])])
      );
      for (const pointedOut of [null, ...PAPER_PICTURES[id].shows]) {
        expect(widths(painted(id, PLAIN, { pointedOut }))).toEqual(own);
      }
    }
  );

  it.each(PAPER_PICTURE_IDS)(
    'point out a kind of line by the others stepping back, and nothing else: the %s',
    (id) => {
      const plain = painted(id, PLAIN);
      expect(new Set(plain.map(({ alpha }) => alpha))).toEqual(new Set([1]));
      for (const pointedOut of [...drawnOf(id)].filter(isPaperLinePart)) {
        const pointing = painted(id, PLAIN, { pointedOut });
        expect(pointing.map((paint) => ({ ...paint, alpha: 1 }))).toEqual(plain);
        for (const { color, alpha } of pointing) {
          const part = partIn(color)!;
          expect(alpha).toBe(isPaperLinePart(part) && part !== pointedOut ? STEPPED_BACK : 1);
        }
      }
      // The paper is pointed out by its rim, and the light by nothing.
      for (const pointedOut of ['front', 'back', 'light'] as const) {
        expect(painted(id, PLAIN, { pointedOut })).toEqual(plain);
      }
    }
  );

  it.each(PAPER_SIDE_PARTS)('outline the %s all along where it ends, and nowhere else', (side) => {
    for (const picture of Object.values(PAPER_PICTURES)) {
      const faces = facesOf(picture);
      const shows = (at: ScenePoint) => faceAt(faces, at)?.side === side;
      /** Whether the side shows on one hand of a line and not on the other. */
      const endsAlong = (line: Line) =>
        [0.8, 1.2].every((off) => new Set(besideOf(line, off).map(shows)).size === 2);
      const outline = linesOf(picture.rims[side]);
      expect(outline.filter((line) => !endsAlong(line))).toEqual([]);
      const missed = faces
        .flatMap(({ rings }) => rings.flatMap(sidesOf))
        .filter((line) => lengthOf(line) > 3 && endsAlong(line))
        .map((line) => pointOf(line, 0.5))
        .filter((at) => outline.every(([a, b]) => distanceToSegment(at, a, b) > 1));
      expect(missed).toEqual([]);
    }
  });

  it('draw no more of a simulation’s lines than shows, or a wide pen comes out past the paper over them', () => {
    simulation.items.forEach(({ item }, index) => {
      if (item.kind !== 'line') return;
      const line: Line = [item.a, item.b];
      const over = facesOf({ ...simulation, items: simulation.items.slice(index + 1) });
      // Paper that ends along the line hides none of it.
      const isSeen = (along: number) =>
        [-0.2, 0, 0.2].some(
          (off) => !over.some(({ rings }) => holds(rings, pointOf(line, along, off)))
        );
      const steps = Math.ceil(lengthOf(line) * 4);
      const seen = Array.from({ length: steps + 1 }, (_, i) => i / steps).filter(isSeen);
      const hidden = [0, ...seen].map((from, i) => ([...seen, 1][i]! - from) * lengthOf(line));
      // It goes on under paper by a little, for the end of a wide pen to be under it as well.
      expect(Math.max(...hidden), String(line)).toBeLessThan(6.5);
      expect((seen.length / steps) * lengthOf(line), String(line)).toBeGreaterThanOrEqual(1);
    });
  });

  it.each(['simulation', 'folded'] as const)(
    'have a line wherever a face of the paper ends in sight: the %s',
    (id) => {
      const faces = facesOf(PAPER_PICTURES[id]);
      const lines = PAPER_PICTURES[id].items.flatMap(({ item }) =>
        item.kind === 'line' ? [item] : []
      );
      /** What shows somewhere, by its side and its tilt: a face may be in parts, for what is between them. */
      const seen = (at: ScenePoint) => {
        const face = faceAt(faces, at);
        return face && String([face.side, face.normal]);
      };
      const bare = faces
        .flatMap(({ rings }) => rings.flatMap(sidesOf))
        .flatMap((side) => {
          const parts = Math.floor(lengthOf(side) / 4);
          const along = Array.from({ length: parts }, (_, i) => (i + 0.5) / parts);
          return along
            .filter((t) =>
              [0.8, 1.2].every(
                (off) => seen(pointOf(side, t, off)) !== seen(pointOf(side, t, -off))
              )
            )
            .map((t) => pointOf(side, t));
        })
        .filter((at) => lines.every(({ a, b }) => distanceToSegment(at, a, b) > 1));
      expect(bare).toEqual([]);
    }
  );

  it.each(['simulation', 'folded'] as const)(
    'fill one face of the paper in one go, or the page shows as a hairline inside it: the %s',
    (id) => {
      const faces = facesOf(PAPER_PICTURES[id]);
      for (const line of faces.flatMap(({ rings }) => rings.flatMap(sidesOf))) {
        const beside = besideOf(line);
        const [a, b] = beside.map((at) => faceAt(faces, at));
        if (!a || !b || a.side !== b.side || String(a.normal) !== String(b.normal)) continue;
        const inOne = faces.some(
          ({ side, normal, rings }) =>
            side === a.side &&
            String(normal) === String(a.normal) &&
            beside.every((at) => holds(rings, at))
        );
        expect(inOne, String(line)).toBe(true);
      }
    }
  );

  it('shade folded paper by the style’s light, and never the sheet', () => {
    const lit = { ...PLAIN, light: { ...DEFAULT_PAPER_STYLE.light, enabled: true } };
    const weak = { ...lit, light: { ...lit.light, strength: 0.2 } };
    for (const id of ['simulation', 'folded'] as const) {
      // Two flat colours in no light, and each of them in more than one shade in some.
      expect(paperFills(painted(id, PLAIN))).toEqual(new Set(['#110000', '#220000']));
      expect(paperFills(painted(id, lit)).size).toBeGreaterThan(2);
      expect(painted(id, weak)).not.toEqual(painted(id, lit));
    }
    for (const id of ['pattern', 'step'] as const) {
      expect(painted(id, lit)).toEqual(painted(id, PLAIN));
    }
  });

  it('leave out auxiliary creases a style hides, but for the ones in the paper of a step', () => {
    const hidden = { ...PLAIN, auxCreases: { ...PLAIN.auxCreases, visible: false } };
    const drawn = (id: PaperPictureId, style: PaperStyle) =>
      partsPainted(painted(id, style)).has('auxCreases');
    const pressed = (id: PaperPictureId, auxShows: boolean) =>
      placesIn(PAPER_PICTURES[id], { foldsAsEdges: false, auxShows }).has('auxCreases');
    const found = (id: PaperPictureId, auxShows: boolean) =>
      isInPicture(PAPER_PICTURES[id], { foldsAsEdges: false, auxShows }, 'auxCreases');
    for (const id of ['pattern', 'step'] as const) {
      expect([drawn(id, PLAIN), pressed(id, true), found(id, true)]).toEqual([true, true, true]);
      const still = id === 'step';
      expect([drawn(id, hidden), pressed(id, false), found(id, false)]).toEqual([
        still,
        still,
        still,
      ]);
      // It is where they would be, so it is on show while that is being changed.
      expect(pictureShows(PAPER_PICTURES[id], hidden, 'auxCreases')).toBe(true);
    }
  });

  it('draw a simulation’s folds as edges where the style says so, and nobody else’s', () => {
    const asEdges = { ...PLAIN, foldsAsEdges: true };
    for (const fold of ['mountainFolds', 'valleyFolds'] as const) {
      expect(pictureShows(simulation, PLAIN, fold)).toBe(true);
      expect(pictureShows(simulation, asEdges, fold)).toBe(false);
      expect(pictureShows(pattern, asEdges, fold)).toBe(true);
      expect(partsPainted(painted('simulation', asEdges))).not.toContain(fold);
      expect(placesIn(simulation, { foldsAsEdges: true, auxShows: true })).not.toContain(fold);
    }
  });

  it.each(PAPER_PICTURE_IDS)('are pressed on what is seen there: the %s', (id) => {
    const picture = PAPER_PICTURES[id];
    const partAt = (at: ScenePoint) =>
      partSeenAt(picture, { foldsAsEdges: false, auxShows: true }, at);
    const arrows = (picture.marks?.curves ?? []).flatMap((curve) =>
      curve.slice(1).map((b, i) => ({ a: curve[i]!, b }))
    );
    expect(new Set(placesIn(picture).keys())).toEqual(
      new Set([...drawnOf(id), ...(arrows.length > 0 ? ['arrows'] : [])])
    );
    // On a line that shows it is that line, however near it another one runs, or an arrow.
    const others = picture.items.flatMap(({ item, part }, index) => {
      if (item.kind !== 'line') return [];
      const over = picture.items.slice(index + 1).map((each) => each.item);
      return [0.23, 0.41, 0.62, 0.84]
        .map((t): ScenePoint => [
          item.a[0] + t * (item.b[0] - item.a[0]),
          item.a[1] + t * (item.b[1] - item.a[1]),
        ])
        .filter((at) => !over.some((each) => each.kind === 'face' && holds(each.rings, at)))
        .map((at) => ({ at, part, found: partAt(at) }))
        .filter(({ found }) => found !== part);
    });
    expect(others).toEqual([]);
    // Away from all of them it is the side of the paper on top, or nothing.
    const faces = facesOf(picture);
    const lines = picture.items.flatMap(({ item }) => (item.kind === 'line' ? [item] : []));
    const away = pointsOf(picture).filter((at) =>
      [...lines, ...arrows].every(({ a, b }) => distanceToSegment(at, a, b) > 6)
    );
    expect(away.map(partAt)).toEqual(away.map((at) => faceAt(faces, at)?.side ?? null));
  });

  it('have arrows only on the step, in the pen of arrows', () => {
    expect([pattern, simulation, folded].map(({ marks }) => marks)).toEqual([null, null, null]);
    expect([pattern, simulation, folded].map((each) => pictureMarks(each, PLAIN.arrows))).toEqual([
      '',
      '',
      '',
    ]);
    expect(step.marks?.annotations).toHaveLength(3);
    const colors = pictureMarks(step, PLAIN.arrows).match(/#[0-9a-f]{6}/gu);
    expect(new Set(colors)).toEqual(new Set([PLAIN.arrows.color]));
  });

  it('have heavier lines on a card, where they are small', () => {
    const [edge] = painted('folded', PLAIN, { penScale: 2 }).filter(
      ({ color }) => color === PLAIN.edges.color
    );
    expect(edge?.width).toBeCloseTo(2 * PLAIN.edges.width * PT_TO_CSS_PX, 12);
  });

  it('are shown whole and in the middle, whatever the shape of the canvas', () => {
    const at = { x: 0, y: 0, scale: 1 };
    const context = {
      translate: (x: number, y: number) => {
        at.x += x * at.scale;
        at.y += y * at.scale;
      },
      scale: (by: number) => {
        at.scale *= by;
      },
    };
    const box = { x: 10, y: 20, width: 100, height: 50 };
    showOn(context, box, 400, 400);
    const place = (x: number, y: number) => [at.x + x * at.scale, at.y + y * at.scale];
    expect([place(10, 20), place(110, 70)]).toEqual([
      [0, 100],
      [400, 300],
    ]);
    // And back, for a press.
    expect([shownAt([0, 100], box, 400, 400), shownAt([400, 300], box, 400, 400)]).toEqual([
      [10, 20],
      [110, 70],
    ]);
  });
});
