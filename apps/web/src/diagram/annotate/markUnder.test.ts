import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { measurePath, pathPointAt } from '../../lib/cubicBezier';
import { documentPaperStyleOf } from '../../lib/paper/documentPaperStyle';
import { PT_TO_CSS_PX } from '../../lib/paper/paperStyle';
import { PT_PER_MM } from '../../lib/paper/paperSvg';
import { pathArrowPath, projectPath } from '../../lib/stepDiagram/stepDiagramGeometry';
import type { GoingUnder, PaperCover } from '../../lib/stepDiagram/stepDiagramModel';
import {
  DEFAULT_DIAGRAM_STYLE,
  type DiagramStyle,
  type DiagramUnder,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { pictureInk } from '../pages/pictureInk';
import { annotationDrawing, annotationMarks } from './annotationPrimitives';
import { BEHIND_CASES, BEHIND_LAYERS } from './behindMarks.cases';
import { mmInPictureUnits } from './canvasInk';
import { CANVAS_SIZES, depthsShown, markDepths, underPaper } from './markUnder';
import { CARD_FRAME_PX, paintAnnotations } from './paintAnnotations';
import { flapsOf, pictureCover } from './pictureFlaps';
import type { PictureCover, PictureLayers } from './pictureGeometry';
import { intoBox } from '../zoom/zoomFrames';
import { withUnder, type PicturePoint } from './annotationModel';
import { distanceToEdge, shareShown, tuckedArcHead, underAny } from './tuckedHead.testSupport';

const FRAME = { width: 1, height: 0.75 };
const CARD = { x: 0, y: 0, width: 400, height: 300 };
const PAGE = { x: 12, y: 30, width: 283.46, height: 212.6 };

/** The sheet, a flap folded over it, and a small flap over that one that reaches past it. */
const FLAP = BEHIND_LAYERS.covers[1]!;
const on = (marks: readonly KnownDiagramAnnotation[] = []) => ({
  layers: BEHIND_LAYERS,
  marks,
  ...CANVAS_SIZES,
});
/** Half the pen the paper's edges are drawn in, in mm. */
const HALF_EDGE = documentPaperStyleOf(DEFAULT_DIAGRAM_STYLE).edges.width / PT_PER_MM / 2;
/** Where some paper starts and ends, across the page. */
const acrossOf = (paper: PaperCover) => {
  const xs = paper.flat().map(([x]) => x);
  return [Math.min(...xs), Math.max(...xs)];
};

/** A valley arrow from the sheet to under the flap. */
const INTO_FLAP: KnownDiagramAnnotation = {
  id: 'into-flap',
  kind: 'valley-arrow',
  from: [0.12, 0.3],
  to: [0.45, 0.35],
  bend: 0.2,
};
/** One along the sheet, below the flap, both its ends on it. */
const ALONG_SHEET: KnownDiagramAnnotation = {
  id: 'along-sheet',
  kind: 'valley-arrow',
  from: [0.1, 0.62],
  to: [0.9, 0.62],
  bend: 0.02,
};
/** A fold-and-unfold arrow from under the flap out onto the sheet, its head beside its tail. */
const FROM_FLAP: KnownDiagramAnnotation = {
  id: 'from-flap',
  kind: 'fold-unfold-arrow',
  from: [0.45, 0.35],
  to: [0.88, 0.5],
  bend: 0.2,
};
const at = (mark: KnownDiagramAnnotation, under: DiagramUnder) => ({ ...mark, under });
const drawingOf = (marks: readonly KnownDiagramAnnotation[]) =>
  annotationDrawing(marks, FRAME, CARD_FRAME_PX, DEFAULT_DIAGRAM_STYLE, BEHIND_LAYERS);
const primitiveOf = (mark: KnownDiagramAnnotation) => drawingOf([mark]).primitives[0]!;
/** The paper over the one stretch of a mark that is under it, as it is drawn on a card. */
const paperOver = (mark: KnownDiagramAnnotation) => {
  const { goesUnder } = primitiveOf(mark) as { goesUnder?: readonly GoingUnder[] };
  expect(goesUnder).toHaveLength(1);
  expect(goesUnder![0]!.edge).toBeCloseTo(mmInPictureUnits(HALF_EDGE), 9);
  return goesUnder![0]!.cover;
};

describe('a mark at its Depths', () => {
  it('is dotted where it is under the paper, its head too where that is', () => {
    const { stretches } = underPaper(at(INTO_FLAP, { to: 1 }), on())!;
    expect(stretches).toHaveLength(1);
    expect(stretches[0]![1]).toBe(1);
    const drawn = primitiveOf(at(INTO_FLAP, { to: 1 }));
    expect(drawn).toMatchObject({ kind: 'one-way-arrow', hidden: stretches, headDotted: true });
    expect(drawn).not.toHaveProperty('leftOut');
    // Its tail’s side alone: the head stays solid.
    const tail = primitiveOf(at(INTO_FLAP, { from: 1 }));
    expect(tail).toMatchObject({ hidden: [[0, expect.any(Number)]] });
    expect(tail).not.toHaveProperty('headDotted');
  });

  it('has its ink go over the line it stops at only where that is of much the same colour', () => {
    const pen = (color: string, width = 0.01) => ({ width, color });
    const [black, grey, blue] = ['#000000', '#222222', '#0033cc'].map((color) => pen(color)) as [
      ReturnType<typeof pen>,
      ReturnType<typeof pen>,
      ReturnType<typeof pen>,
    ];
    const inBlack = { edge: black, valley: black, mountain: black, arrow: black };
    const lapOf = (mark: KnownDiagramAnnotation, pens = {}, marks = [mark]) =>
      underPaper(mark, { ...on(marks), pens: { ...inBlack, ...pens } })!.covers![0]!.lap;
    // Half of half its pen, at a flap's edge.
    const into = at(INTO_FLAP, { to: 1 });
    expect(lapOf(into)).toBeCloseTo(0.0025, 9);
    expect(lapOf(into, { edge: grey })).toBeCloseTo(0.0025, 9);
    expect(lapOf(into, { edge: blue })).toBe(0);
    expect(lapOf(into, { arrow: blue })).toBe(0);
    // A line in its own pen, or in the colour it was given.
    const line = (mark: Partial<KnownDiagramAnnotation>) =>
      ({ ...INTO_FLAP, ...mark, under: { from: 1 } }) as KnownDiagramAnnotation;
    const valley = line({ kind: 'valley-line' });
    expect(lapOf(valley)).toBeCloseTo(0.0025, 9);
    expect(lapOf(valley, { valley: blue })).toBe(0);
    expect(lapOf(line({ kind: 'solid-line' }))).toBeCloseTo(0.0025, 9);
    expect(lapOf(line({ kind: 'solid-line', color: '#cc2200' }))).toBe(0);
    // At the step's fold line, that line, but no further than at an edge.
    const fold: KnownDiagramAnnotation = {
      id: 'fold',
      kind: 'mountain-line',
      from: [0.5, 0.55],
      to: [0.5, 0.7],
    };
    const cut = at(ALONG_SHEET, { to: 1 });
    expect(lapOf(cut, { mountain: pen('#000000', 0.006) }, [cut, fold])).toBeCloseTo(0.0015, 9);
    expect(lapOf(cut, { mountain: pen('#000000', 0.03) }, [cut, fold])).toBeCloseTo(0.0025, 9);
    expect(lapOf(cut, { mountain: blue }, [cut, fold])).toBe(0);
  });

  it('is hidden along the line it is drawn on, where that is not the one it was laid on', () => {
    const laid = at(INTO_FLAP, { to: 1 });
    const drawnAs = { ...laid, from: [0.2, 0.3] as [number, number] };
    const drawn = underPaper(laid, { ...on(), drawnAs });
    expect(drawn!.stretches).not.toEqual(underPaper(laid, on())!.stretches);
    expect(drawn).toEqual(underPaper(drawnAs, on()));
  });

  it('has a fold-and-unfold arrow’s head under the paper with its tail', () => {
    expect(primitiveOf(at(FROM_FLAP, { from: 1 }))).toMatchObject({
      kind: 'fold-arrow',
      headDotted: true,
    });
    expect(primitiveOf(at(FROM_FLAP, { to: 1 }))).not.toHaveProperty('headDotted');
  });

  it('goes under the flap, as far as the outside of the line its edge is drawn in, dotted there or left out', () => {
    const [{ box: flap }, { box: small }] = BEHIND_LAYERS.covers.slice(1) as [
      PictureCover,
      PictureCover,
    ];
    /** How far past an edge some paper reaches. */
    const past = (to: number, edge: number) =>
      expect(Math.abs(to - edge)).toBeCloseTo(mmInPictureUnits(HALF_EDGE), 9);
    const into = at(INTO_FLAP, { to: 1 });
    // Where it leaves the flap, the small one over that hides the edge.
    const from = at(FROM_FLAP, { from: 1 });
    for (const hidden of [undefined, true] as const) {
      const [one, two] = [into, from].map((mark) => at(mark, { ...mark.under, hidden }));
      for (const mark of [one!, two!]) {
        expect(primitiveOf(mark)).toMatchObject(hidden ? { leftOut: true } : { headDotted: true });
        expect(primitiveOf(mark)).not.toHaveProperty(hidden ? 'headDotted' : 'leftOut');
      }
      past(acrossOf(paperOver(one!))[0]!, flap[0]);
      const both = paperOver(two!);
      expect(both).toHaveLength(2);
      past(acrossOf([both[0]!])[1]!, flap[2]);
      past(acrossOf([both[1]!])[1]!, small[2]);
    }
  });

  it('goes under at the fold line with nothing there to hide it, so that left out its head is whole', () => {
    const parted = at(ALONG_SHEET, { to: 1 });
    expect(acrossOf(paperOver(parted))[0]).toBeCloseTo(0.5, 2);
    const left = at(ALONG_SHEET, { to: 1, hidden: true });
    expect(primitiveOf(left)).toMatchObject({
      leftOut: true,
      hidden: [[expect.closeTo(0.5, 2), 1]],
    });
    expect(paperOver(left)).toEqual([]);
  });

  it('is under no paper said where it was saved with its ends behind a flap, as it always was drawn', () => {
    for (const mark of BEHIND_CASES) {
      const [drawn] = drawingOf([mark]).primitives;
      if (drawn) expect(drawn, mark.id).not.toHaveProperty('goesUnder');
    }
  });

  it('parts an arrow on one flap at the step’s fold line', () => {
    const line: KnownDiagramAnnotation = {
      id: 'fold',
      kind: 'valley-line',
      from: [0.3, 0.56],
      to: [0.3, 0.69],
    };
    const [drawn] = drawingOf([at(ALONG_SHEET, { to: 1 }), line]).primitives;
    expect(drawn).toMatchObject({ hidden: [[expect.closeTo(0.25, 3), 1]] });
  });

  it('is dotted at each end of a pleat arrow alone', () => {
    const pleat: KnownDiagramAnnotation = {
      id: 'pleat',
      kind: 'pleat-arrow',
      from: [0.15, 0.4],
      to: [0.45, 0.4],
    };
    expect(markDepths(pleat, on())!.most).toEqual({ from: 1, to: 1 });
    const tip = primitiveOf(at(pleat, { to: 1 }));
    expect(tip).toMatchObject({ hidden: [[expect.closeTo(0.5, 6), 1]], headDotted: true });
    expect(primitiveOf(at(pleat, { from: 1 }))).toMatchObject({
      hidden: [[0, expect.closeTo(0.5, 6)]],
    });
  });

  it('is one Depth for a line and a circle, which lie on one layer of the paper', () => {
    const line: KnownDiagramAnnotation = {
      id: 'line',
      kind: 'valley-line',
      from: [0.1, 0.32],
      to: [0.9, 0.32],
    };
    const circle: KnownDiagramAnnotation = {
      id: 'circle',
      kind: 'circle',
      from: [0.6, 0.5],
      to: [0.6, 0.5],
      radius: 0.02,
    };
    expect(markDepths(line, on())!.most).toEqual({ from: 3, to: 0 });
    const share = (x: number) => expect.closeTo((x - 0.1) / 0.8, 6);
    const hides = (from: number) => underPaper(at(line, { from }), on())!.stretches;
    // The small flap, then the one beneath, then the sheet they both lie on.
    expect(hides(1)).toEqual([[share(0.5), share(0.7)]]);
    expect(hides(2)).toEqual([[share(0.3), share(0.7)]]);
    expect(hides(3)).toEqual([[0, 1]]);
    expect(underPaper(at(circle, { from: 1 }), on())!.stretches).toEqual([
      [expect.closeTo(0.25, 2), expect.closeTo(0.75, 2)],
    ]);
  });

  it('hides on an enlarged step just what it does on the whole picture, however near an edge comes to it there', () => {
    // One flap over its right half; another over the last 0.2 mm of the line, and 0.5 mm off the arrow’s tip.
    const box = (x: number, order: number) =>
      pictureCover(
        [
          [x, 0.2],
          [1.1, 0.2],
          [1.1, 0.8],
          [x, 0.8],
        ],
        order
      );
    const covers = [box(0.5, 1), box(0.9 - mmInPictureUnits(0.2), 2)];
    const window = { x: 0.6, y: 0.4, width: 0.15, height: 0.1 };
    const whole: PictureLayers = { orders: [], covers };
    const enlarged = { ...whole, covers: [], flaps: () => flapsOf(whole), window };
    const marks: KnownDiagramAnnotation[] = [
      { id: 'line', kind: 'valley-line', from: [0.1, 0.5], to: [0.9, 0.5] },
      {
        id: 'arrow',
        kind: 'mountain-arrow',
        from: [0.1, 0.5],
        to: [0.9 - mmInPictureUnits(0.7), 0.5],
      },
      { id: 'circle', kind: 'circle', from: [0.5, 0.5], to: [0.5, 0.5], radius: 0.1 },
      // One of the size every circle is in print, on the flap’s corner: a quarter of it is under the flap.
      { id: 'ring', kind: 'circle', from: [0.5, 0.2], to: [0.5, 0.2] },
    ];
    for (const mark of marks) {
      const inside = {
        ...mark,
        from: intoBox(window, mark.from),
        to: intoBox(window, mark.to),
        ...(mark.radius ? { radius: mark.radius / window.width } : {}),
      };
      const [all, close] = [
        markDepths(mark, { ...on(), layers: whole })!,
        markDepths(inside, { ...on(), layers: enlarged })!,
      ];
      expect(close.most).toEqual(all.most);
      const end = mark.kind === 'mountain-arrow' ? 'to' : 'from';
      for (let deep = 1; deep <= all.most[end]; deep += 1) {
        const [there, here] = [all.hidden({ [end]: deep }), close.hidden({ [end]: deep })];
        expect(here.head).toBe(there.head);
        expect(here.stretches).toHaveLength(there.stretches.length);
        here.stretches.flat().forEach((share, i) => {
          expect(share).toBeCloseTo(there.stretches.flat()[i]!, 9);
        });
      }
      // The paper over it is where the step draws it, as near to it as at the step's own size.
      const unit = Math.max(window.width, window.height);
      const sized = {
        ...on(),
        layers: whole,
        ink: CANVAS_SIZES.ink * unit,
        ringRadius: CANVAS_SIZES.ringRadius * unit,
      };
      const [there, here] = [markDepths(mark, sized)!, close].map((depths) =>
        depths.covers({ [end]: 1 }).map(({ cover }) => cover)
      );
      expect(here!.map((cover) => cover.length)).toEqual(there!.map((cover) => cover.length));
      const corners = there!.flat(2).map((corner) => intoBox(window, corner));
      here!.flat(2).forEach((corner, i) => {
        for (const axis of [0, 1] as const) expect(corner[axis]).toBeCloseTo(corners[i]![axis], 6);
      });
    }
    const [line, arrow, , ring] = marks.map((mark) =>
      markDepths(mark, { ...on(), layers: whole })!
    );
    expect([line!.most.from, arrow!.most.to, ring!.most.from]).toEqual([1, 2, 1]);
    expect(arrow!.hidden({ to: 1 }).stretches).toEqual([[1, 1]]);
  });

  it('draws in front, exactly, on a picture that knows no layers, and a mark that has no Depth anywhere', () => {
    const painted = (mark: KnownDiagramAnnotation) =>
      paintAnnotations([mark], CARD, CARD_FRAME_PX, DEFAULT_DIAGRAM_STYLE);
    expect(painted(at(INTO_FLAP, { to: 1, hidden: true }))).toEqual(painted(INTO_FLAP));
    const push: KnownDiagramAnnotation = {
      id: 'push',
      kind: 'push-arrow',
      from: [0.2, 0.3],
      to: [0.4, 0.3],
    };
    expect(markDepths(push, on())).toBeNull();
  });
});

describe('a white or solid arrow at its Depths', () => {
  /** Straight across the sheet, 18 mm, its last 7 mm over the flap. */
  const WHITE: KnownDiagramAnnotation = {
    id: 'white',
    kind: 'white-arrow',
    from: [0.08, 0.35],
    to: [0.44, 0.35],
    path: [{ at: [0.08, 0.35] }, { at: [0.44, 0.35] }],
    width: 'regular',
    tail: 'pointed',
  };
  const SOLID: KnownDiagramAnnotation = { ...WHITE, id: 'solid', tail: 'square', fill: 'black' };
  const underOf = (mark: KnownDiagramAnnotation) => {
    const primitive = primitiveOf(mark);
    if (primitive.kind !== 'white-arrow') throw new Error('a white arrow is drawn as one');
    return primitive.under;
  };
  const EDGE = FLAP.box[0];
  const edgeAt = (EDGE - 0.08) / 0.36;

  it.each([WHITE, SOLID])('goes under the flap at its edge, dotted or left out: $id', (mark) => {
    // Under the flap, then the sheet too: from the arrow’s middle, with no fold line.
    expect(markDepths(mark, on())!.most).toEqual({ from: 1, to: 2 });
    expect(underOf(mark)).toBeUndefined();
    const dotted = underOf(at(mark, { to: 1 }))!;
    const half = mmInPictureUnits(HALF_EDGE);
    expect(dotted).toEqual({
      papers: [
        {
          cover: expect.anything(),
          edge: expect.closeTo(half, 9),
          lap: expect.closeTo(half / 2, 9),
          part: [0, 1],
        },
      ],
      tip: expect.closeTo(edgeAt, 6),
    });
    // What is over it starts with the outside of the line the flap’s edge is drawn in.
    expect(EDGE - acrossOf(dotted.papers[0]!.cover)[0]!).toBeCloseTo(half, 9);
    expect(underOf(at(mark, { to: 1, hidden: true }))).toEqual({ ...dotted, leftOut: true });
  });

  it('is cut at the step’s fold line on the sheet, and in front where nothing is over it', () => {
    const line: KnownDiagramAnnotation = {
      id: 'fold',
      kind: 'mountain-line',
      from: [0.17, 0.1],
      to: [0.17, 0.6],
    };
    const [drawn] = drawingOf([at(WHITE, { to: 2 }), line]).primitives;
    expect(drawn).toMatchObject({ under: { tip: expect.closeTo(0.09 / 0.36, 6) } });
    const off: KnownDiagramAnnotation = { ...WHITE, from: [-0.5, 0.35], to: [-0.2, 0.35] };
    delete (off as { path?: unknown }).path;
    expect(primitiveOf(at(off, { from: 1, to: 1 }))).toEqual(primitiveOf(off));
  });

  it('goes under at the same place on a card, a page and an enlarged step', () => {
    const under = { to: 1, hidden: true } as const;
    for (const framePx of [CARD_FRAME_PX, 283.46, 60]) {
      const [drawn] = annotationDrawing(
        [at(SOLID, under)],
        FRAME,
        framePx,
        DEFAULT_DIAGRAM_STYLE,
        BEHIND_LAYERS
      ).primitives;
      expect(drawn).toMatchObject({ under: { tip: expect.closeTo(edgeAt, 3), leftOut: true } });
    }
    const window = { x: 0.05, y: 0.2, width: 0.5, height: 0.375 };
    const close = (point: PicturePoint) => intoBox(window, point);
    const [from, to] = [close(SOLID.from), close(SOLID.to)];
    const inside = at({ ...SOLID, from, to, path: [{ at: from }, { at: to }] }, under);
    const layers = { ...BEHIND_LAYERS, covers: [], flaps: () => flapsOf(BEHIND_LAYERS), window };
    const [here, there] = [
      underPaper(inside, { ...on(), layers })!,
      underPaper(at(SOLID, under), on())!,
    ];
    expect(here.tip).toBeCloseTo(there.tip!, 9);
    // The flap’s edge where the enlarged picture has it.
    expect(acrossOf(here.covers![0]!.cover)[0]).toBeCloseTo(close([EDGE, 0])[0], 9);
  });

  it('is drawn as it always was in front, and on a picture that knows no layers', () => {
    const painted = (mark: KnownDiagramAnnotation, layers?: PictureLayers) =>
      paintAnnotations([mark], CARD, CARD_FRAME_PX, DEFAULT_DIAGRAM_STYLE, layers);
    for (const mark of [WHITE, SOLID]) {
      const front = painted(mark);
      expect(painted(mark, BEHIND_LAYERS)).toEqual(front);
      expect(painted(at(mark, { from: 1, to: 1, hidden: true }))).toEqual(front);
      expect(front!.markup).not.toMatch(/clip-path="url\(#step-diagram-tuck|stroke-dasharray/);
    }
  });

  it('is measured on a page as far as it is drawn', () => {
    const reach = (mark: KnownDiagramAnnotation) =>
      pictureInk(
        paintAnnotations([mark], PAGE, 283.46, DEFAULT_DIAGRAM_STYLE, BEHIND_LAYERS)!.markup
      ).bounds!.maxX;
    const edge = (PAGE.x + EDGE * PAGE.width) / PT_PER_MM;
    const [front, dotted, left] = [
      SOLID,
      at(SOLID, { to: 1 }),
      at(SOLID, { to: 1, hidden: true }),
    ].map(reach);
    expect(dotted).toBeCloseTo(front!, 1);
    // As far as the line that edge is drawn in, and none of its head past it.
    expect(left).toBeGreaterThan(edge - HALF_EDGE);
    expect(left).toBeLessThan(edge);
  });
});

describe('a line under the paper', () => {
  /** Along the sheet, under the flap in its middle. */
  const line = (kind: KnownDiagramAnnotation['kind'], under?: DiagramUnder) =>
    ({
      id: 'line',
      kind,
      from: [0.1, 0.5],
      to: [0.9, 0.5],
      ...(under ? { under } : {}),
    }) as KnownDiagramAnnotation;
  const roles = (mark: KnownDiagramAnnotation) => drawingOf([mark]).lines.map(({ role }) => role);

  it.each([
    ['valley-line', 'diagram-valley'],
    ['mountain-line', 'diagram-mountain'],
  ] as const)('is dotted in its own pen: a %s', (kind, role) => {
    const under = line(kind, { from: 1, ownPen: true });
    expect(roles(under)).toEqual([role, `${role}-hidden`, role]);
    // One saved before is drawn as it was, a hidden line under the flap.
    expect(roles(line(kind, { from: 1 }))).toEqual([role, 'diagram-hidden', role]);
    const saved = { ...line(kind), to: [0.45, 0.5], behind: { to: 1 } } as KnownDiagramAnnotation;
    expect(roles(saved)).toEqual([role, 'diagram-hidden']);
  });

  it('takes the colour and width the paper settings give its own kind', () => {
    const style: DiagramStyle = {
      style: {
        ...documentPaperStyleOf(DEFAULT_DIAGRAM_STYLE),
        edges: { width: 0.9, color: '#111111', dash: null, cap: 'butt' },
        valleyDiagramCreases: { width: 1.5, color: '#0033cc', dash: [4, 2], cap: 'butt' },
        mountainDiagramCreases: { width: 2, color: '#cc2200', dash: [8, 2, 1, 2], cap: 'butt' },
      },
    };
    /**
     * The line where it is in front, and where the flap is over it: the colour
     * each is filled in, and the boxes of its dashes, or its dots, in pt.
     */
    const drawn = (mark: KnownDiagramAnnotation) => {
      const { markup } = paintAnnotations([mark], CARD, CARD_FRAME_PX, style, BEHIND_LAYERS)!;
      return [...markup.matchAll(/<path d="([^"]+)" fill="([^"]+)"/g)]
        .slice(0, 2)
        .map(([, d, color]) => ({
          color,
          boxes: d!
            .split('M')
            .slice(1)
            .map((ring) => {
              const at = ring.match(/-?[\d.]+/g)!.map((each) => Number(each) / PT_TO_CSS_PX);
              const [xs, ys] = [0, 1].map((axis) => at.filter((_, i) => i % 2 === axis));
              return {
                x: Math.min(...xs!),
                wide: Math.max(...xs!) - Math.min(...xs!),
                high: Math.max(...ys!) - Math.min(...ys!),
              };
            }),
        }));
    };
    const near = (value: number) => expect.closeTo(value, 1);
    for (const [kind, color, width] of [
      ['valley-line', '#0033cc', 1.5],
      ['mountain-line', '#cc2200', 2],
    ] as const) {
      const [front, dots] = drawn(line(kind, { from: 1, ownPen: true }));
      expect([front!.color, dots!.color]).toEqual([color, color]);
      for (const { high } of front!.boxes) expect(high).toEqual(near(width));
      expect(dots!.boxes.length).toBeGreaterThan(5);
      // As wide as the line and as long, and about twice that apart.
      dots!.boxes.forEach(({ x, wide, high }, i) => {
        expect([wide, high]).toEqual([near(width), near(width)]);
        const next = dots!.boxes[i + 1];
        if (next) expect((next.x - x) / width).toBeCloseTo(3, 0);
      });
      // One saved before keeps the edges’ dots.
      const [, saved] = drawn(line(kind, { from: 1 }));
      expect(saved!.color).toBe('#111111');
      expect(saved!.boxes[0]!.high).toEqual(near(0.9));
    }
  });
});

describe('a loop over an arrow’s tip', () => {
  it.each([
    ['a card', CARD_FRAME_PX],
    ['a page four times its size', 4 * CARD_FRAME_PX],
  ])('goes under where it comes back over the paper’s edge, drawn on %s', (_, framePx) => {
    // A mountain fold's arrow looped over the flap's top, landing it on the sheet: folded halfway down it.
    const loop: KnownDiagramAnnotation = {
      id: 'loop',
      kind: 'mountain-arrow',
      from: [0.45, 0.1],
      to: [0.45, 0.6],
      bend: -0.134,
      hook: 'tip',
      under: { to: 2 },
    };
    const line: KnownDiagramAnnotation = {
      id: 'fold',
      kind: 'mountain-line',
      from: [0.3, 0.35],
      to: [0.6, 0.35],
    };
    const drawing = annotationDrawing(
      [loop, line],
      FRAME,
      framePx,
      DEFAULT_DIAGRAM_STYLE,
      BEHIND_LAYERS
    );
    const [primitive] = drawing.primitives;
    if (primitive?.kind !== 'path-arrow') throw new Error('a loop is a path arrow');
    const [[start, end], ...rest] = primitive.hidden!;
    expect([rest, end]).toEqual([[], 1]);
    // At the flap's top edge, above the fold line. Its loop is near a print size, a share of the arrow that
    // changes with the size it is drawn at.
    const { project } = drawing.context;
    const measure = measurePath(projectPath(pathArrowPath(primitive, project), project));
    const [, y] = pathPointAt(measure, start * measure.length);
    expect(y / framePx).toBeCloseTo(0.15, 3);
  });
});

describe('the Depths shown for a mark', () => {
  const shown = (mark: KnownDiagramAnnotation) => depthsShown(mark, markDepths(mark, on())!, on());

  it('are its own, as deep as the paper there goes', () => {
    // Its head under both flaps.
    const deeper: KnownDiagramAnnotation = { ...INTO_FLAP, to: [0.55, 0.35] };
    expect(shown(deeper)).toEqual({ from: 0, to: 0 });
    expect(shown(at(deeper, { to: 2 }))).toEqual({ from: 0, to: 2 });
    expect(shown(at(deeper, { from: 9, to: 9 }))).toEqual({ from: 1, to: 2 });
  });

  it('are none for one in front, without a look at what each would hide, which in a deep pile is many', () => {
    const depths = markDepths(INTO_FLAP, on())!;
    const hidden = vi.fn(depths.hidden);
    expect(depthsShown(INTO_FLAP, { ...depths, hidden }, on())).toEqual({ from: 0, to: 0 });
    expect(hidden).not.toHaveBeenCalled();
  });

  it('are, for one saved with an end behind a flap, those that draw it most nearly as it is drawn', () => {
    const saved: KnownDiagramAnnotation = { ...INTO_FLAP, behind: { to: 1 } };
    const before = primitiveOf(saved);
    // Dotted from the flap’s edge, its head solid, as it was before it had Depths.
    expect(before).not.toHaveProperty('headDotted');
    expect(shown(saved)).toEqual({ from: 0, to: 1 });
    const after = primitiveOf(withUnder(saved, shown(saved)));
    const [was, now] = [before, after].map(
      (each) => (each as { hidden: readonly (readonly [number, number])[] }).hidden[0]!
    );
    expect(now![0]).toBeCloseTo(was![0], 6);
    for (const mark of BEHIND_CASES) {
      const { from, to } = shown(mark);
      expect(from + to, mark.id).toBeGreaterThan(0);
    }
  });

  it('are never all 0 for one drawn dotted where no Depth takes it, just inside the edge of the paper', () => {
    // A fifth of a millimetre of it on the sheet, less than a Depth hides.
    const saved: KnownDiagramAnnotation = {
      id: 'at-the-edge',
      kind: 'valley-line',
      from: [-0.2, 0.1],
      to: [0.054, 0.1],
      behind: { to: 1 },
    };
    expect(markDepths(saved, on())!.most).toEqual({ from: 0, to: 0 });
    expect(underPaper(saved, on())!.stretches).toHaveLength(1);
    expect(shown(saved)).toEqual({ from: 1, to: 0 });
    const line = { id: 'pleat', kind: 'pleat-arrow', from: [-0.2, 0.1], to: [0.054, 0.1] } as const;
    const arrow: KnownDiagramAnnotation = { ...line, from: [0.054, 0.1], to: [-0.2, 0.1] };
    expect(shown({ ...arrow, behind: { from: 1 } })).toEqual({ from: 1, to: 0 });
  });
});

describe('a fold arrow drawn going under the paper (Behind: Hidden)', () => {
  const TIP_UNDER = at(INTO_FLAP, { to: 1, hidden: true });
  const TAIL_UNDER = at(FROM_FLAP, { from: 1, hidden: true });

  it.each([TIP_UNDER, TAIL_UNDER])(
    'keeps $id’s head clipped by the flap it goes under on a card, a page and the canvas',
    (annotation) => {
      const card = paintAnnotations(
        [annotation],
        CARD,
        CARD_FRAME_PX,
        DEFAULT_DIAGRAM_STYLE,
        BEHIND_LAYERS
      )!.markup;
      const page = paintAnnotations(
        [annotation],
        PAGE,
        283.46,
        DEFAULT_DIAGRAM_STYLE,
        BEHIND_LAYERS
      )!.markup;
      const canvas = renderToStaticMarkup(
        createElement('svg', null, annotationMarks(drawingOf([annotation])))
      );
      for (const markup of [card, page, canvas]) {
        const id =
          /<clipPath id="(step-diagram-tuck-[^"]+)"><path d="[^"]+" clip-rule="evenodd">/.exec(
            markup
          )?.[1];
        expect(id).toBeDefined();
        expect(markup).toContain(`<g clip-path="url(#${id})">`);
        expect(markup).not.toContain('stroke-dasharray');
      }
    }
  );

  it('stops where it goes under the flap’s edge, the flap hiding only its head’s point', () => {
    const { head, cover, goesUnder, mm } = tuckedArcHead(drawingOf([TIP_UNDER]))!;
    expect(underAny(head.tip, cover)).toBe(true);
    expect(shareShown(head, cover)).toBeGreaterThan(0.75);
    // Half the pen of that edge past the flap itself.
    expect(distanceToEdge(goesUnder, cover) / mm).toBeCloseTo(HALF_EDGE, 2);
  });

  it('is measured on a page as far as it is drawn, its head as far as the line of the flap it goes under', () => {
    const ink = (annotation: KnownDiagramAnnotation) =>
      pictureInk(
        paintAnnotations([annotation], PAGE, 283.46, DEFAULT_DIAGRAM_STYLE, BEHIND_LAYERS)!.markup
      ).bounds!;
    const left = ink(TIP_UNDER);
    // The flap's edge the arrow goes under, in mm on the page.
    const edge = (PAGE.x + FLAP!.box[0] * PAGE.width) / PT_PER_MM;
    expect(ink(at(INTO_FLAP, { to: 1 })).maxX).toBeGreaterThan(left.maxX + 10);
    expect(left.maxX).toBeGreaterThan(edge - HALF_EDGE);
    expect(left.maxX).toBeLessThan(edge);
  });

  it('goes under the same flaps on every picture, though a loop keeps its print size and lands elsewhere', () => {
    // Standing on a right-angled tip left of the flap: a page that prints the frame at half the size slides its ends
    // out twice as far as the canvas does, and one at twice the size half as far.
    const depth = mmInPictureUnits((7.35 + 0.7 * Math.SQRT2) / 3);
    const loop = (tip: PicturePoint): KnownDiagramAnnotation => ({
      id: 'u',
      kind: 'mountain-arrow',
      from: [tip[0] - depth, tip[1] + depth],
      to: [tip[0] + depth - mmInPictureUnits(0.7 * Math.SQRT2), tip[1] + depth],
      bend: 0.1,
      hook: true,
      standsOn: tip,
      under: { to: 1, hidden: true },
    });
    const edge = FLAP!.box[0];
    const landsAt = ({ standsOn, to }: KnownDiagramAnnotation, size: number) =>
      standsOn![0] + (to[0] - standsOn![0]) / size;
    const goesUnderFlap = (mark: KnownDiagramAnnotation) =>
      [1, 0.5, 2].map((size) => {
        const [drawn] = annotationDrawing(
          [mark],
          FRAME,
          size * CARD_FRAME_PX,
          DEFAULT_DIAGRAM_STYLE,
          BEHIND_LAYERS
        ).primitives;
        const { goesUnder = [] } = drawn as { goesUnder?: readonly GoingUnder[] };
        const half = mmInPictureUnits(HALF_EDGE) / size;
        return goesUnder
          .at(-1)!
          .cover.some((ring) => Math.abs((edge - acrossOf([ring])[0]!) / half - 1) < 0.01);
      });
    const short = loop([0.25, 0.2]);
    expect([landsAt(short, 1) < edge, landsAt(short, 0.5) < edge]).toEqual([true, false]);
    expect(goesUnderFlap(short)).toEqual([false, false, false]);
    const over = loop([0.27, 0.2]);
    expect([landsAt(over, 1) > edge, landsAt(over, 2) > edge]).toEqual([true, false]);
    expect(goesUnderFlap(over)).toEqual([true, true, true]);
  });
});
