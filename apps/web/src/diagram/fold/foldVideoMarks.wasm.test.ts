// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  exampleStep,
  exampleThrough,
  FOLD_FLOW_AVAILABLE,
  foldFlowBridge,
  openedExample,
} from '../../fold/canvas/foldToolFlow.fixtures';
import { initialFoldReaderState, withFoldCursor } from '../../fold/document/foldReaderState';
import { foldPathReady } from '../../fold/io/foldSessionWaits';
import { createFoldSession, type FoldSession } from '../../fold/session/foldSession';
import type { FoldVideoDrawing } from '../../fold/video/foldVideo';
import i18n from '../../i18n';
import { DEFAULT_DOCUMENT_PAPER_STYLE } from '../../lib/paper/documentPaperStyle';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { foldVideoMarks } from './foldVideoMarks';

/** What a browser was asked to draw, in place of its picture of it: jsdom draws none. */
const drawn: { svg: string; width: number; height: number }[] = [];
vi.mock('../../lib/svgToPng', () => ({
  svgToBitmap: async (svg: string, width: number, height: number) => {
    drawn.push({ svg, width, height });
    return {};
  },
}));

let session: FoldSession;

/** The marks of an example's steps, those up to and at `last` on screen, in a picture `span` of the paper's units across. */
async function marksOf(
  example: string,
  last: number,
  span = 1.5
): Promise<(FoldVideoDrawing | null)[]> {
  const whole = openedExample(example);
  const at = exampleStep(whole, last).id;
  const document = exampleThrough(whole, at);
  useWorkspaceStore
    .getState()
    .installFoldSequences(
      [{ document, readOnlyRaw: null }],
      withFoldCursor(initialFoldReaderState(document.id), document, at)
    );
  const path = await foldPathReady(session);
  if (path.status !== 'ready') throw new Error(`${example}: ${path.status}`);
  const { style } = DEFAULT_DOCUMENT_PAPER_STYLE;
  const marks: (FoldVideoDrawing | null)[] = [];
  for (const { id } of path.steps) {
    const asked = { sequence: document.id, step: id, span, style };
    marks.push(await foldVideoMarks(session, asked, i18n.t.bind(i18n)));
  }
  return marks;
}

const rounded = (values: Iterable<number>) =>
  // 0 rather than -0.
  Array.from(values, (value) => Number(value.toFixed(3)) + 0);

describe.skipIf(!FOLD_FLOW_AVAILABLE)('a step’s marks for a video, over the real engine', () => {
  beforeEach(async () => {
    drawn.length = 0;
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime: await foldFlowBridge(),
    });
    session.retain();
  });
  afterEach(() => session.dispose());

  it('lie where the paper folds, turned over or not', async () => {
    const marks = await marksOf('petal-fold.osf', 11);
    // The sheet in half, corner to corner, and in half again.
    expect(rounded(marks[0]!.lines)).toEqual([0, 1, 1, 0]);
    expect(rounded(marks[1]!.lines)).toEqual([0.5, 0.5, 0, 0]);
    // A petal's two sides and its hinge, once from each side of the paper.
    expect(rounded(marks[7]!.lines)).toEqual([
      0, 0, -0.5, 0.207, -0.207, 0.5, 0, 0, -0.5, 0.207, -0.207, 0.5,
    ]);
    expect(rounded(marks[11]!.lines)).toEqual([
      0.5, 0.207, 0, 0, 0, 0, 0.207, 0.5, 0.5, 0.207, 0.207, 0.5,
    ]);
  });

  it('are one picture that has all of them, sharper than a card draws it', async () => {
    const [first] = await marksOf('petal-fold.osf', 0);
    const { left, right, bottom, top, lines, reach } = first!;
    for (let k = 0; k < lines.length; k += 2) {
      expect(lines[k]).toBeGreaterThan(left);
      expect(lines[k]).toBeLessThan(right);
      expect(lines[k + 1]).toBeGreaterThan(bottom);
      expect(lines[k + 1]).toBeLessThan(top);
    }
    const [{ svg, width, height }] = drawn as [(typeof drawn)[0]];
    // As wide for its height on the paper as in pixels.
    expect(width / height).toBeCloseTo((right - left) / (top - bottom), 6);
    expect(width).toBeGreaterThan(1500);
    expect(Math.max(width, height)).toBeLessThanOrEqual(2048);
    // Its line and its arrow, on nothing.
    const { children } = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    expect(children.length).toBeGreaterThan(0);
    expect(svg).not.toContain('<rect');
    // Wide enough for a line to cover the crease it is drawn along, and no more.
    expect(reach).toBeGreaterThan(0.001);
    expect(reach).toBeLessThan(0.01);
  });

  it('are drawn with one pen beside the picture, however much of the paper is in it', async () => {
    /** The widest line drawn, and how near a crease lies under it, as shares of the picture. */
    const pensIn = async (span: number) => {
      drawn.length = 0;
      const [first] = await marksOf('petal-fold.osf', 0, span);
      const { left, right, reach, lines } = first!;
      const { svg } = drawn[0]!;
      const [, box] = /viewBox="([^"]+)"/.exec(svg)!;
      const units = (right - left) / Number(box!.split(' ')[2]);
      const widths = [...svg.matchAll(/stroke-width="([\d.]+)"/g)].map(([, width]) =>
        Number(width)
      );
      return {
        pen: (Math.max(...widths) * units) / span,
        reach: reach / span,
        lines: rounded(lines),
      };
    };
    const [near, far] = [await pensIn(1), await pensIn(2)];
    expect(near.pen).toBeGreaterThan(0.002);
    expect(far.pen).toBeCloseTo(near.pen, 6);
    expect(far.reach).toBeCloseTo(near.reach, 9);
    expect(far.lines).toEqual(near.lines);
  });

  it('are none where the Diagram marks no fold on flat paper', async () => {
    const turned = await marksOf('petal-fold.osf', 4);
    expect(turned.map((marks) => marks !== null)).toEqual([true, true, true, false, true]);
    // Raised off the flat sheet, then folded on where it stands.
    const standing = await marksOf('raise-flap-3d.osf', 3);
    expect(standing.map((marks) => marks !== null)).toEqual([true, false]);
    // What a Repeat does is in its words.
    const document = openedExample('../fold-regressions/repeat-behind-diagonal.osf');
    const kinds = document.steps.map((_, n) => exampleStep(document, n).op.kind);
    const repeated = await marksOf(
      '../fold-regressions/repeat-behind-diagonal.osf',
      kinds.length - 1
    );
    expect(kinds).toContain('repeat');
    expect(repeated.map((marks) => marks === null)).toEqual(
      kinds.map((kind) => kind === 'repeat' || kind === 'turn' || kind === 'rotate')
    );
  });
});
