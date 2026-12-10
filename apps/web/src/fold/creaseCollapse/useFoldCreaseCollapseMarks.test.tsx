import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Rgba } from '../../cp-workspace/renderer/types';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { FoldCanvasInks } from '../canvas/useFoldCanvasInks';
import { foldFoldedInstructionWidthMul } from '../canvas/useFoldCreasePatternStrokes';
import type { FoldCollapsePieceIndex } from './creaseCollapsePieces';
import type { FoldCollapsePick } from './creaseCollapsePicks';
import {
  useFoldCreaseCollapseMarks,
  type FoldCreaseCollapseMarks,
} from './useFoldCreaseCollapseMarks';
import type { FoldCreaseCollapseTool } from './useFoldCreaseCollapseTool';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MOUNTAIN: Rgba = [1, 0, 0, 1];
const VALLEY: Rgba = [0, 0, 1, 1];
const OPEN: Rgba = [0, 1, 1, 1];
const DANGER: Rgba = [1, 0.5, 0, 1];
const INK: Rgba = [0.5, 0.5, 0.5, 1];
const inks: FoldCanvasInks = {
  accent: INK,
  danger: DANGER,
  overlay: { accent: INK, mark: INK, outline: INK, selection: INK },
  ground: 'black',
  creases: { mountain: MOUNTAIN, valley: VALLEY, open: OPEN },
};

/** The folded pane's picture of one image, on its own row so a stroke says which it is. */
const image = (piece: number, row: number, visible: boolean, frontUp: boolean) => ({
  piece,
  scene: [
    { x: 0, y: row },
    { x: 1, y: row },
  ],
  visible,
  frontUp,
});

/**
 * Two pieces of x = 1/2. The lower one is seen three times on the folded
 * pane: on paper showing its front, on paper showing its back, and behind
 * paper. The upper one once, front up.
 */
const index = {
  pieces: [
    {
      sheet: [
        [0.5, 0],
        [0.5, 0.5],
      ],
    },
    {
      sheet: [
        [0.5, 0.5],
        [0.5, 1],
      ],
    },
  ],
  images: [
    image(0, 0, true, true),
    image(0, 1, true, false),
    image(0, 2, false, true),
    image(1, 3, true, true),
  ],
  imagesOf: [[0, 1, 2], [3]],
  lines: [[0, 1]],
  lineOf: [0, 0],
  creasePattern: null,
  folded: null,
} as unknown as FoldCollapsePieceIndex;

const valley: FoldCollapsePick = {
  a: [0.5, 0],
  b: [0.5, 0.5],
  to: 'valley',
  was: 'open',
  letter: 'valley',
};
const opened: FoldCollapsePick = {
  a: [0.5, 0.5],
  b: [0.5, 1],
  to: 'open',
  was: 'mountain',
  letter: 'mountain',
};
const collapse = {
  picks: [valley, opened],
  index,
  marked: [[0.5, 0.5]],
} as unknown as FoldCreaseCollapseTool;

let marks: FoldCreaseCollapseMarks | null = null;

function Probe() {
  const found = useFoldCreaseCollapseMarks(collapse, null, inks);
  useEffect(() => {
    marks = found;
  });
  return null;
}

let root: Root;
const viewport = useWorkspaceStore.getState().oristudioCpViewport;
const drawn = (lineWidth: number) => {
  useWorkspaceStore.setState({ oristudioCpViewport: { ...viewport, lineWidth } });
  act(() => root.render(<Probe />));
  return marks!;
};

describe('Collapse’s marks', () => {
  beforeEach(() => {
    marks = null;
    root = createRoot(document.createElement('div'));
  });

  afterEach(() => {
    act(() => root.unmount());
    useWorkspaceStore.setState({ oristudioCpViewport: viewport });
  });

  it('draws each crease set on the model in Edit’s inks, by the letter the face shows', () => {
    const strokes = drawn(1).folded!.strokes;
    const width = foldFoldedInstructionWidthMul(1);
    // Behind paper first, then open under the folds, a mountain over a valley.
    expect(strokes.map((stroke) => stroke.a.y)).toEqual([2, 3, 0, 1]);
    const [behind, open, front, back] = strokes;
    // Behind paper: the face's own letter, faint and narrower.
    expect(behind!.color).toEqual([0, 0, 1, 0.4]);
    expect(behind!.widthMul).toBeCloseTo(width * 0.6);
    expect(open!.color).toEqual(OPEN);
    // A valley from the front reads as a valley on a face that shows the front…
    expect(front!.color).toEqual(VALLEY);
    // …and as a mountain on one that shows its back.
    expect(back!.color).toEqual(MOUNTAIN);
    for (const stroke of [open, front, back]) expect(stroke!.widthMul).toBeCloseTo(width);
  });

  it('draws them as wide as the crease pattern does, at the line width Edit is set to', () => {
    const thin = drawn(1).folded!.strokes.at(-1)!.widthMul!;
    const thick = drawn(2).folded!.strokes.at(-1)!.widthMul!;
    expect(thick).toBeCloseTo(foldFoldedInstructionWidthMul(2));
    expect(thick).toBeCloseTo(2 * thin);
  });

  it('draws the crease pattern by its letter from the front, and marks where it does not fold', () => {
    const found = drawn(1);
    expect(found.pending!.creasePattern).toEqual([
      { a: { x: 0.5, y: 0 }, b: { x: 0.5, y: 0.5 }, letter: 'valley' },
      { a: { x: 0.5, y: 0.5 }, b: { x: 0.5, y: 1 }, letter: 'mountain', open: true },
    ]);
    expect(found.creasePattern!.dots).toEqual([
      expect.objectContaining({ at: { x: 0.5, y: 0.5 }, fill: DANGER }),
    ]);
  });
});
