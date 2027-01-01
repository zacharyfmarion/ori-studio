import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { FoldVideoFilm } from '../../fold/video/foldVideoFilm';
import { legOf } from '../../fold/video/foldVideoPaper.fixtures';
import { DEFAULT_DOCUMENT_PAPER_STYLE } from '../../lib/paper/documentPaperStyle';
import { face, line, sceneOf, SQUARE } from '../../lib/paper/paperScene.fixtures';
import { annotation, NO_ASSETS, sceneStep, uploadStep } from '../annotate/pictureSnap.fixtures';
import {
  createTurn,
  isTurn,
  type DiagramEntry,
  type DiagramStep,
  type DiagramSvgAsset,
} from '../document/diagramDocument';
import { withPaperColor } from '../player/paperFills';
import { patternScene } from '../player/recordedPatterns';
import { NO_SPREAD } from '../player/recordedDiagram.testSupport';
import { diagramVideoDrawing } from '../video/diagramVideoDrawing';
import { diagramVideoPose, diagramVideoTurnPose } from '../video/diagramVideoPose';
import type { MarkFootings } from './markFootings';
import type { DiagramReading, StepReading } from './readDiagram';
import { recordDiagram, type RecordDiagramOptions } from './recordDiagram';

vi.mock('../../lib/svgToPng', () => ({ svgToBitmap: async (svg: string) => ({ svg }) }));
vi.mock('../fonts/browserFontSource', async () => {
  const { FIXTURE_FONTS } = await import('../fonts/diagramFonts.fixtures');
  const latin = async (weight: 400 | 700) => FIXTURE_FONTS.font('latin', weight)!.bytes.buffer;
  return { browserFontSource: { latin } };
});
vi.mock('../fonts/browserFontSubsetter', async () => ({
  browserFontSubsetter: (await import('../fonts/diagramFonts.fixtures')).fixtureSubsetter,
}));

const { style } = DEFAULT_DOCUMENT_PAPER_STYLE;
const document = { assets: NO_ASSETS, hanStyle: 'sc' } as const;
/** A sheet 100 px across, creased across its middle. */
const CREASED = sceneStep([face([SQUARE]), line('mountain', [0, 50], [100, 50], { face: 0 })]);
/** Along the left half of the crease, and letters well above it. */
const VALLEY = annotation({ kind: 'valley-line', from: [0, 0.5], to: [0.5, 0.5] });
const LABEL = annotation({ kind: 'label', from: [0.5, 0.2], to: [0.5, 0.2], text: 'A & B' });
const MARKED: DiagramStep = { ...CREASED, annotations: [LABEL, VALLEY] };
const POSE = diagramVideoPose(CREASED, NO_ASSETS, null)!;

/** Steps that stand still, each shown as its picture. */
const readingOf = (
  entries: readonly DiagramEntry[],
  footings: MarkFootings | null = null
): DiagramReading => ({
  script: { steps: entries.map((_, k) => ({ number: k + 1, folds: [] })) },
  steps: entries.map((entry): StepReading => ({
    entry,
    read: {
      opening: null,
      legs: [legOf()],
      words: '',
      pose: isTurn(entry) ? diagramVideoTurnPose() : POSE,
    },
    folds: [],
    apart: false,
    spread: NO_SPREAD,
    opens: null,
    footings,
  })),
});

async function recordingOf(
  reading: DiagramReading,
  of: RecordDiagramOptions['document'] = document
) {
  const signal = new AbortController().signal;
  const onProgress = () => undefined;
  return (await recordDiagram(reading, { document: of, style, signal, onProgress }))!;
}

describe('a diagram drawn for a page', () => {
  it('has each mark apart, and with the others takes up what the video’s drawing does', async () => {
    const reading = readingOf([MARKED]);
    const { diagram } = await recordingOf(reading);
    const { paper, marks, ...sides } = diagram.steps[0]!.drawing!;
    const film = new FoldVideoFilm(reading.script);
    film.addStep(0, reading.steps[0]!.read);
    const video = await diagramVideoDrawing({
      entry: MARKED,
      assets: NO_ASSETS,
      pose: POSE,
      span: film.spans()[0]!,
      style,
      hanStyle: 'sc',
    });
    for (const side of ['left', 'right', 'bottom', 'top'] as const)
      expect(sides[side]).toBeCloseTo(video![side], 3);
    expect(paper).toContain('data-paper="front 100"');
    // Words go over lines, and do not turn with what they are on.
    const [valley, label] = marks;
    expect(marks).toHaveLength(2);
    expect([valley!.turns, label!.turns]).toEqual([true, false]);
    expect(label!.svg).toContain('A &amp; B');
    expect(label!.svg).toContain('@font-face');
    expect(valley!.svg).not.toContain('@font-face');
    // The line it is drawn along, in the plane of the picture.
    const { left, right, top, bottom } = POSE.box;
    const [middle, across] = [(left + right) / 2, (top + bottom) / 2];
    expect(valley!.points).toEqual([
      [left, across],
      [middle, across],
    ]);
    expect(valley!.line).toEqual([left, across, middle, across]);
    expect(label!.line).toBeNull();
  });

  it('has the crease patterns of its steps apart from them', async () => {
    const pattern = sceneOf([face([SQUARE]), line('valley', [0, 50], [100, 50])]);
    const reading = readingOf([CREASED, CREASED]);
    const [first, second] = reading.steps as [StepReading, StepReading];
    const steps = [first, { ...second, read: { ...second.read, pattern } }];
    const { diagram } = await recordingOf({ ...reading, steps });
    expect(diagram.steps.some(({ read }) => 'pattern' in read)).toBe(false);
    expect(diagram.patterns!.steps.map((step) => step !== null)).toEqual([false, true]);
    expect(patternScene(diagram.patterns!, 1)).toEqual(pattern);
    expect((await recordingOf(reading)).diagram.patterns).toBeNull();
  });

  it('says what each mark is on, where the layers under it are known', async () => {
    const asked = vi.fn<MarkFootings>(({ points }) => points.map((at) => ({ at, sheet: [0, 1] })));
    const { diagram } = await recordingOf(readingOf([MARKED], asked));
    const [valley, label] = diagram.steps[0]!.drawing!.marks;
    expect(asked.mock.calls.map(([{ isLine }]) => isLine)).toEqual([true, false]);
    expect(valley!.on).toEqual(valley!.points.map((at) => ({ at, sheet: [0, 1] })));
    expect(label!.on).toHaveLength(label!.points.length);
    const unknown = await recordingOf(readingOf([MARKED]));
    expect(unknown.diagram.steps[0]!.drawing!.marks[0]!.on).toEqual([null, null]);
  });

  it('has a picture of every step as its card has it, its letters with it', async () => {
    const empty: DiagramStep = { ...CREASED, picture: null };
    const { cards, diagram } = await recordingOf(
      readingOf([MARKED, createTurn({ kind: 'turn-over', axis: 'vertical' }), empty])
    );
    const [card, turn, none] = cards;
    const svg = decodeURIComponent(card!.replace('data:image/svg+xml;charset=utf-8,', ''));
    expect(svg).toMatch(/^<svg\b.*<style>@font-face.*A &amp; B.*<\/svg>$/s);
    // What an attribute cannot hold is written otherwise.
    expect(card).not.toMatch(/["<>&#]/);
    expect(turn).toMatch(/^data:image\/svg\+xml/);
    expect(none).toBeNull();
    // A turn with no paper to turn is its symbol.
    expect(diagram.steps[1]!.drawing!.marks).toHaveLength(1);
    expect(diagram.steps[2]!.drawing).toMatchObject({ paper: null, marks: [] });
  });

  it('has the paper in each picture told from the rest, for a reader to color', async () => {
    const { step: uploaded, assets } = uploadStep();
    const [asset] = Object.values(assets) as [DiagramSvgAsset];
    const teal = '<path fill="#008080" d="M0 0h9v9z"/>';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9">${teal}</svg>`;
    const { cards, diagram } = await recordingOf(readingOf([MARKED, uploaded]), {
      ...document,
      assets: { [asset.id]: { ...asset, svg } },
    });
    const [drawn, upload] = cards.map((card) => decodeURIComponent(card!));
    expect(withPaperColor(drawn!, 'front', '#4f9e63')).toContain('fill="#4f9e63"');
    for (const own of [upload, diagram.steps[1]!.drawing!.paper]) {
      expect(own).toContain('fill="#008080"');
      expect(own).not.toContain('data-paper');
    }
  });

  it('goes on in a window that is hidden, where browsers slow every timer down', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    onTestFinished(() => void vi.useRealTimers());
    // Nothing here lets those timers run.
    expect((await recordingOf(readingOf([MARKED, MARKED]))).cards).toHaveLength(2);
  });

  it('comes to nothing once it is stopped', async () => {
    const stopping = new AbortController();
    const recording = recordDiagram(readingOf([MARKED, MARKED]), {
      document,
      style,
      signal: stopping.signal,
      onProgress: () => stopping.abort(),
    });
    expect(await recording).toBeNull();
  });
});
