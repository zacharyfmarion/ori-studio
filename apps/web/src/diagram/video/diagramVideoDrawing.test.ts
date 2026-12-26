import { describe, expect, it, vi } from 'vitest';
import type { FoldVideoDrawing } from '../../fold/video/foldVideo';
import { DEFAULT_DOCUMENT_PAPER_STYLE } from '../../lib/paper/documentPaperStyle';
import { face, line, SQUARE } from '../../lib/paper/paperScene.fixtures';
import { PT_TO_CSS_PX, type PaperStyle } from '../../lib/paper/paperStyle';
import { mmToCssPx } from '../../lib/paper/paperSvg';
import { INLINE_LABEL_FONT } from '../../lib/stepDiagram/DiagramPrimitives';
import { annotation, NO_ASSETS, sceneStep } from '../annotate/pictureSnap.fixtures';
import { createTurn, isTurn, type DiagramEntry } from '../document/diagramDocument';
import { referencesStep } from '../document/diagramSteps.fixtures';
import { diagramVideoDrawing, type DiagramVideoDrawingRequest } from './diagramVideoDrawing';
import { diagramVideoPose, diagramVideoTurnPose } from './diagramVideoPose';

/** What a browser is asked to draw, in place of its picture of it: Node draws none. */
interface Asked {
  svg: string;
  width: number;
  height: number;
}
vi.mock('../../lib/svgToPng', () => ({
  svgToBitmap: async (svg: string, width: number, height: number) => ({ svg, width, height }),
}));
vi.mock('../fonts/browserFontSource', async () => {
  const { FIXTURE_FONTS } = await import('../fonts/diagramFonts.fixtures');
  const latin = async (weight: 400 | 700) => FIXTURE_FONTS.font('latin', weight)!.bytes.buffer;
  return { browserFontSource: { latin } };
});
vi.mock('../fonts/browserFontSubsetter', async () => ({
  browserFontSubsetter: (await import('../fonts/diagramFonts.fixtures')).fixtureSubsetter,
}));

type Drawn = Omit<FoldVideoDrawing, 'paper' | 'marks'> & {
  paper: Asked | null;
  marks: Asked | null;
};

const { style } = DEFAULT_DOCUMENT_PAPER_STYLE;
/** How many of a captured picture's px one unit of the sheet is. */
const PX_PER_UNIT = 588;
/** A sheet 100 px across, creased across its middle. */
const CREASED = sceneStep([face([SQUARE]), line('mountain', [0, 50], [100, 50], { face: 0 })]);
/** Along the left half of the crease. */
const VALLEY = annotation({ kind: 'valley-line', from: [0, 0.5], to: [0.5, 0.5] });
const LABEL = annotation({ kind: 'label', from: [0.5, 0.2], to: [0.5, 0.2], text: 'A' });

/** As a video draws it whose picture shows a quarter of a unit of the paper. */
async function drawingOf(
  entry: DiagramEntry,
  asked: Partial<DiagramVideoDrawingRequest> = {}
): Promise<Drawn | null> {
  const drawing = await diagramVideoDrawing({
    entry,
    assets: NO_ASSETS,
    pose: (!isTurn(entry) && diagramVideoPose(entry, NO_ASSETS, null)) || diagramVideoTurnPose(),
    span: 0.25,
    style,
    hanStyle: 'sc',
    ...asked,
  });
  return drawing as Drawn | null;
}

const numbersIn = (text: string, pattern: RegExp) => pattern.exec(text)?.slice(1).map(Number);

/** The lines one of its pictures has, in the px of the step's own picture. */
function linesIn({ left, right, top }: Drawn, { svg }: Asked) {
  const [x, y, width] = numbersIn(svg, /viewBox="(\S+) (\S+) (\S+) /) as [number, number, number];
  // The paper is a document inside this one, in units of its own.
  const [innerX, innerY, innerWidth, units] = (numbersIn(
    svg,
    /<svg x="(\S+)" y="(\S+)" width="(\S+)" .* viewBox="0 0 (\S+) \S+" role/s
  ) ?? [0, 0, 1, 1]) as [number, number, number, number];
  const inner = innerWidth / units;
  const px = ((right - left) * PX_PER_UNIT) / width;
  return [...svg.matchAll(/<line .*?\/>/g)].map(([drawn]) => {
    const at = (name: string) => numbersIn(drawn, new RegExp(` ${name}="(\\S+)"`))![0]! * inner;
    const place = (across: string, down: string) => [
      left * PX_PER_UNIT + (innerX + at(across) - x) * px,
      -top * PX_PER_UNIT + (innerY + at(down) - y) * px,
    ];
    return { from: place('x1', 'y1'), to: place('x2', 'y2'), pen: at('stroke-width') * px };
  });
}

describe('a step’s drawing for a video', () => {
  it('has the paper and the marks where the picture has them, over one part of the plane', async () => {
    const drawing = (await drawingOf({ ...CREASED, annotations: [VALLEY] }))!;
    const { left, right, bottom, top, paper, marks, lines, reach } = drawing;
    const near = (...place: number[]) => place.map((at) => expect.closeTo(at, 1) as number);
    const pen = expect.any(Number) as number;
    expect(linesIn(drawing, marks!)).toEqual([{ from: near(0, 50), to: near(50, 50), pen }]);
    // Of the crease, what the mark does not lie along.
    expect(linesIn(drawing, paper!)).toEqual([{ from: near(50, 50), to: near(100, 50), pen }]);
    expect([paper!.width, paper!.height]).toEqual([marks!.width, marks!.height]);
    expect(paper!.width / paper!.height).toBeCloseTo((right - left) / (top - bottom), 6);
    // Its own paper leaves out what lies under its marks.
    expect([lines.length, reach]).toEqual([0, 0]);
  });

  it('has the pens of the style asked for, as heavy however much paper the video’s picture shows', async () => {
    const asked: PaperStyle = {
      ...style,
      mountainFolds: { ...style.mountainFolds, width: 0.6 },
      valleyDiagramCreases: { ...style.valleyDiagramCreases, width: 1.2 },
    };
    for (const span of [0.2, 0.5]) {
      const drawing = (await drawingOf(
        { ...CREASED, annotations: [VALLEY] },
        { span, style: asked }
      ))!;
      const share = (picture: Asked) => linesIn(drawing, picture)[0]!.pen / (span * PX_PER_UNIT);
      expect(share(drawing.paper!)).toBeCloseTo((0.6 * PT_TO_CSS_PX) / 540, 5);
      // As on a card, 50 mm across, that is three quarters of it.
      expect(share(drawing.marks!)).toBeCloseTo((0.75 * 1.2 * PT_TO_CSS_PX) / mmToCssPx(50), 5);
    }
  });

  it('has the pixels of a 4K video, but no more than 2048 however far its marks reach', async () => {
    const { left, right, paper } = (await drawingOf({ ...CREASED, annotations: [VALLEY] }))!;
    expect((paper!.width / (right - left)) * 0.25).toBeGreaterThan(2160);
    const far = { ...LABEL, from: [4, 0.5], to: [4, 0.5] } satisfies typeof LABEL;
    const wide = (await drawingOf({ ...CREASED, annotations: [far] }))!;
    expect(wide.right).toBeGreaterThan(400 / PX_PER_UNIT);
    expect(wide.marks!.width).toBe(2048);
  });

  it('has its words in the fonts the exports embed', async () => {
    const embedded = "@font-face{font-family:'Noto Sans'";
    const { paper, marks } = (await drawingOf({ ...CREASED, annotations: [LABEL] }))!;
    expect(marks!.svg).toContain(embedded);
    expect(paper!.svg).not.toContain('@font-face');
    // A References picture's letters are in the app's own font.
    const card = (await drawingOf(referencesStep('card')))!;
    expect(card.paper!.svg).toContain(embedded);
    expect(card.paper!.svg).not.toContain(INLINE_LABEL_FONT);
  });

  it('is of a turn its symbol alone, on its square, and nothing of a step without a picture', async () => {
    const turn = createTurn({ kind: 'turn-over', axis: 'vertical' });
    const { left, right, bottom, top, paper, marks } = (await drawingOf(turn, { span: 1.3 }))!;
    expect(paper).toBeNull();
    expect(marks!.svg).toContain('<path');
    const square = [-0.5, 0.5, -0.5, 0.5].map((at) => expect.closeTo(at, 2) as number);
    expect([left, right, bottom, top]).toEqual(square);
    expect(await drawingOf({ ...CREASED, picture: null })).toBeNull();
  });
});
