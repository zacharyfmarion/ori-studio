import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildCpDiagnosticMarkers,
  buildCpDiagnosticWedges,
} from '../../cp-workspace/diagnostics/geometry';
import { MARKER_SHAPE, type Rgba } from '../../cp-workspace/renderer/types';
import type { OristudioCpLineSegment } from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldCreaseAngleBadgeInputs } from '../canvas/foldCreasePatternLines';
import { foldPickedDot, type FoldOverlayStroke } from '../canvas/foldPaneOverlays';
import { sheetToScene } from '../canvas/foldPicking';
import type { FoldPlacedMap } from '../canvas/placed/foldPlacedMap';
import type { FoldCanvasInks } from '../canvas/useFoldCanvasInks';
import type { SheetPoint } from '../document/foldSequenceDocument';
import type { FoldCollapseFinding } from '../engine/foldEngineIoWire';
import type { FoldEngineRefused } from '../engine/foldEngineWire';
import {
  FOLD_INSTRUCTION_WIDTH_MUL,
  foldFoldedInstructionWidthMul,
} from '../canvas/useFoldCreasePatternStrokes';
import { bookScene, stripScene } from './creaseCollapse.fixtures';
import { collapseHoldPieces } from './creaseCollapseHold';
import { collapseExistingHit, collapseNewHit } from './creaseCollapseInput';
import { collapsePieceIndex, type FoldCollapsePieceIndex } from './creaseCollapsePieces';
import type { FoldCollapsePick } from './creaseCollapsePicks';
import type { FoldCollapseHoldPlaced } from './creaseCollapsePlaced';
import { collapseSnapTargets } from './creaseCollapseSnap';
import type { FoldCollapseNewLine } from './creaseCollapseStretches';
import {
  useFoldCreaseCollapseMarks,
  type FoldCreaseCollapseMarks,
} from './useFoldCreaseCollapseMarks';
import { collapseProblem, type FoldCreaseCollapseTool } from './useFoldCreaseCollapseTool';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MOUNTAIN: Rgba = [1, 0, 0, 1];
const VALLEY: Rgba = [0, 0, 1, 1];
const OPEN: Rgba = [0, 1, 1, 1];
const DANGER: Rgba = [1, 0.5, 0, 1];
const INK: Rgba = [0.5, 0.5, 0.5, 1];
const FACE_PICK: Rgba = [0.65, 0.55, 0.98, 1];
/** Edit's marker tones, each its own. */
const TONES: FoldCanvasInks['diagnostics'] = {
  danger: [0.9, 0.1, 0.2, 1],
  warning: [0.9, 0.6, 0.1, 1],
  mountain: [1, 0.25, 0.25, 1],
  valley: [0.25, 0.5, 1, 1],
  neutral: [0.5, 0.5, 0.55, 1],
  unknown: [1, 0, 0.5, 1],
  info: [0.5, 0.7, 0.9, 1],
};
const inks: FoldCanvasInks = {
  accent: INK,
  danger: DANGER,
  facePick: FACE_PICK,
  overlay: { accent: INK, mark: INK, outline: INK, selection: INK },
  ground: 'black',
  creases: { mountain: MOUNTAIN, valley: VALLEY, open: OPEN },
  diagnostics: TONES,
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
  view: { status: 'refused' },
  held: null,
  pinning: false,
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

  it('draws the crease pattern by its letter from the front, and dots a point a refusal names', () => {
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

describe('Collapse’s marks for new creases', () => {
  const RADII = { point: 0.02, line: 0.02 };
  const book = bookScene();
  const quarters: FoldCollapseNewLine[] = [
    { a: [0, 0.5], b: [0.5, 0.5], to: 'valley', letter: 'valley' },
    { a: [0.5, 0.5], b: [1, 0.5], to: 'mountain', letter: 'mountain' },
  ];
  const tool = (over: Partial<FoldCreaseCollapseTool> = {}) =>
    ({
      picks: [],
      lines: [],
      index: collapsePieceIndex(book, book),
      marked: null,
      mode: 'new',
      to: 'valley',
      throughAll: false,
      start: null,
      view: { status: 'working' },
      held: null,
      pinning: false,
      ...over,
    }) as unknown as FoldCreaseCollapseTool;

  let shown: FoldCreaseCollapseMarks | null = null;
  function Drawn({ collapse }: { collapse: FoldCreaseCollapseTool | null }) {
    const found = useFoldCreaseCollapseMarks(collapse, book, inks);
    useEffect(() => {
      shown = found;
    });
    return null;
  }
  const render = (collapse: FoldCreaseCollapseTool | null) => {
    act(() => root.render(<Drawn collapse={collapse} />));
    return shown!;
  };
  /** Strokes in drawing order, each from its left end, to a billionth. */
  const rows = (strokes: readonly FoldOverlayStroke[] | undefined) =>
    (strokes ?? []).map(({ a, b, color, widthMul }) => {
      const [from, to] = [a, b]
        .map(({ x, y }) => [x, y].map((n) => Math.round(n * 1e9) / 1e9 + 0))
        .sort((p, q) => p[0]! - q[0]! || p[1]! - q[1]!);
      return { from, to, color, widthMul };
    });

  beforeEach(() => {
    shown = null;
    root = createRoot(document.createElement('div'));
    useWorkspaceStore.setState({ oristudioCpViewport: { ...viewport, lineWidth: 1 } });
  });

  afterEach(() => {
    act(() => root.unmount());
    useWorkspaceStore.setState({ oristudioCpViewport: viewport });
  });

  it('is the crease pattern’s instruction from the moment it is in hand, with nothing set yet', () => {
    // No lines, but Collapse's: the step's own creases are no instruction beside its creases set.
    expect(render(tool()).pending).toEqual({ folded: [], creasePattern: [], overLanded: true });
    // Put down, nothing of its own.
    expect(render(null).pending).toBeNull();
  });

  it('draws the new lines on both panes as picks are drawn', () => {
    const found = render(
      tool({ lines: quarters, index: collapsePieceIndex(book, book, quarters) })
    );
    expect(found.pending!.creasePattern).toEqual([
      { a: { x: 0, y: 0.5 }, b: { x: 0.5, y: 0.5 }, letter: 'valley' },
      { a: { x: 0.5, y: 0.5 }, b: { x: 1, y: 0.5 }, letter: 'mountain' },
    ]);
    const width = foldFoldedInstructionWidthMul(1);
    // The left half's valley, under the right half: faint and narrower. The right half's
    // mountain, on top with its back up: a valley as seen.
    expect(rows(found.folded!.strokes)).toEqual([
      { from: [0, 0.5], to: [0.5, 0.5], color: [0, 0, 1, 0.4], widthMul: width * 0.6 },
      { from: [0, 0.5], to: [0.5, 0.5], color: VALLEY, widthMul: width },
    ]);
  });

  it('draws a start, the line from it to where a click ends it, and on the other pane what it creases', () => {
    const index = collapsePieceIndex(book, book);
    const start = { pane: 'folded' as const, at: { x: -0.1, y: 0.5 } };
    const collapse = tool({ index, start, throughAll: true });
    const before = render(collapse);
    expect(before.pending!.creasePattern).toEqual([]);
    expect(before.folded!.dots).toEqual([foldPickedDot(start.at, inks.overlay)]);
    expect(before.folded!.strokes).toEqual([]);
    expect(before.creasePattern).toBeNull();

    const end = collapseNewHit(
      collapseSnapTargets(index),
      start,
      'folded',
      { x: 0.6, y: 0.5 },
      RADII,
      true
    );
    act(() => before.onFoldedHover(end));
    const aiming = shown!;
    expect(rows(aiming.folded!.strokes)).toEqual([
      {
        from: [-0.1, 0.5],
        to: [0.6, 0.5],
        color: VALLEY,
        widthMul: foldFoldedInstructionWidthMul(1),
      },
    ]);
    // Through both layers: the sheet in quarters, valley under and mountain over.
    expect(rows(aiming.creasePattern!.strokes)).toEqual([
      { from: [0, 0.5], to: [0.5, 0.5], color: VALLEY, widthMul: FOLD_INSTRUCTION_WIDTH_MUL },
      { from: [0.5, 0.5], to: [1, 0.5], color: MOUNTAIN, widthMul: FOLD_INSTRUCTION_WIDTH_MUL },
    ]);
    // The same end again draws nothing new; the pointer on the other pane takes the line away.
    act(() => aiming.onFoldedHover({ ...end }));
    expect(shown).toBe(aiming);
    act(() => aiming.onCreaseHover({ pane: 'crease-pattern', at: { x: 0.3, y: 0.3 }, pick: null }));
    expect(shown!.creasePattern).toBeNull();
    expect(shown!.folded!.strokes).toEqual([]);
  });

  it('draws nothing on the other pane for a line it would refuse', () => {
    const index = collapsePieceIndex(book, book);
    const start = { pane: 'crease-pattern' as const, at: { x: 0.25, y: 0.5 } };
    const found = render(tool({ index, start, throughAll: true }));
    act(() =>
      found.onCreaseHover(
        collapseNewHit(
          collapseSnapTargets(index),
          start,
          'crease-pattern',
          { x: 0.75, y: 0.5 },
          RADII,
          true
        )
      )
    );
    expect(shown!.creasePattern!.strokes).toHaveLength(1);
    expect(shown!.folded).toBeNull();
  });

  it('carries the angle of each crease set or line drawn short of flat on the crease pattern, which its badge reads', () => {
    const opened: FoldCollapsePick = {
      a: [0.5, 0],
      b: [0.5, 1],
      to: 'valley',
      was: 'valley',
      letter: 'valley',
      angle: 90,
    };
    const drawn: FoldCollapseNewLine[] = [
      { a: [0, 0.5], b: [0.5, 0.5], to: 'mountain', letter: 'mountain', angle: 45 },
      { a: [0.5, 0.5], b: [1, 0.5], to: 'valley', letter: 'valley' },
    ];
    const found = render(
      tool({ picks: [opened], lines: drawn, index: collapsePieceIndex(book, book, drawn) })
    );
    const instruction = found.pending!.creasePattern;
    expect(instruction).toEqual([
      { a: { x: 0.5, y: 0 }, b: { x: 0.5, y: 1 }, letter: 'valley', degrees: 90 },
      { a: { x: 0, y: 0.5 }, b: { x: 0.5, y: 0.5 }, letter: 'mountain', degrees: 45 },
      { a: { x: 0.5, y: 0.5 }, b: { x: 1, y: 0.5 }, letter: 'valley' },
    ]);
    // Badged as Edit badges a 3D state's open folds, a mountain's negative; one folded flat has none.
    const badges = foldCreaseAngleBadgeInputs(
      { creases: [], instruction: [...instruction] },
      (p) => p
    );
    expect(badges.map(({ degrees }) => degrees)).toEqual([90, -45]);
  });

  it('draws nothing of the lines on the folded pane while the Collapse previewed shows there in 3D', () => {
    const drawn: FoldCollapseNewLine[] = [
      { a: [0, 0.5], b: [0.5, 0.5], to: 'valley', letter: 'valley', angle: 90 },
    ];
    const index = collapsePieceIndex(book, book, drawn);
    const start = { pane: 'crease-pattern' as const, at: { x: 0.25, y: 0.25 } };
    const flat = render(tool({ lines: drawn, index, start, throughAll: true }));
    expect(flat.folded!.strokes.length).toBeGreaterThan(0);
    // The model itself shows the creases set; before its frame settles there is no map to place a mark with.
    const placed = render(
      tool({ lines: drawn, index, start, throughAll: true, placed: { map: null, scene: null } })
    );
    // The crease pattern as ever: the line drawn, the start.
    expect(placed.pending!.creasePattern).toEqual(flat.pending!.creasePattern);
    expect(placed.creasePattern!.dots).toEqual(flat.creasePattern!.dots);
    expect(placed.folded).toBeNull();
    // A line being drawn on the crease pattern draws there alone.
    act(() =>
      placed.onCreaseHover(
        collapseNewHit(
          collapseSnapTargets(index),
          start,
          'crease-pattern',
          { x: 0.25, y: 0.75 },
          RADII,
          true
        )
      )
    );
    expect(shown!.creasePattern!.strokes).toHaveLength(1);
    expect(shown!.folded).toBeNull();
  });

  it('lights on the other pane every layer a click through all layers sets', () => {
    const scene = stripScene(
      [
        { x0: 0, x1: 0.25, s: 1, c: 0 },
        { x0: 0.25, x1: 0.5, s: 1, c: 0 },
        { x0: 0.5, x1: 0.75, s: -1, c: 1 },
        { x0: 0.75, x1: 1, s: -1, c: 1 },
      ],
      [3, 2, 1, 0]
    );
    const index = collapsePieceIndex(scene, scene);
    const found = render(tool({ index, mode: 'existing', throughAll: true }));
    act(() =>
      found.onFoldedHover(collapseExistingHit(index, 'folded', { x: 0.25, y: 0.5 }, 0.02, true))
    );
    const lit = shown!.creasePattern!.strokes.map(({ a, b }) => (a.x + b.x) / 2).sort();
    expect(lit).toEqual([0.25, 0.75]);
    // With the toggle off a click sets the layer clicked alone, lit where the pointer is.
    const off = render(tool({ index, mode: 'existing', throughAll: false }));
    act(() =>
      off.onFoldedHover(collapseExistingHit(index, 'folded', { x: 0.25, y: 0.5 }, 0.02, false))
    );
    expect(shown!.creasePattern).toBeNull();
  });

  it('on a 3D preview lights on the model, where the frame drew each, the layers a click through all layers on the crease pattern sets', () => {
    const scene = stripScene(
      [
        { x0: 0, x1: 0.25, s: 1, c: 0 },
        { x0: 0.25, x1: 0.5, s: 1, c: 0 },
        { x0: 0.5, x1: 0.75, s: -1, c: 1 },
        { x0: 0.75, x1: 1, s: -1, c: 1 },
      ],
      [3, 2, 1, 0]
    );
    const index = collapsePieceIndex(scene, scene);
    // A picture of the four strips, each its own face, all of it seen, drawn ten units right of the sheet.
    const map = {
      planes: 0,
      facesAt: ([x]: SheetPoint) => [Math.min(3, Math.floor(x * 4))],
      visibleOn: () => true,
      sheetOn: (_face: number, [x, y]: SheetPoint) => ({ x: x + 10, y }),
    } as unknown as FoldPlacedMap;
    const hover = (found: FoldCreaseCollapseMarks) =>
      act(() =>
        found.onCreaseHover(
          collapseExistingHit(index, 'crease-pattern', { x: 0.25, y: 0.5 }, 0.02, true)
        )
      );
    hover(
      render(tool({ index, mode: 'existing', throughAll: true, placed: { map, scene: null } }))
    );
    const lit = shown!.folded!.strokes.map(({ a, b }) => (a.x + b.x) / 2).sort();
    expect(lit).toEqual([10.25, 10.75]);
    // Before the 3D pane's frame settles there is nothing to place them with.
    hover(
      render(
        tool({ index, mode: 'existing', throughAll: true, placed: { map: null, scene: null } })
      )
    );
    expect(shown!.folded).toBeNull();
  });
});

describe('Collapse’s marks for the paper held still', () => {
  const book = bookScene();
  // The book's halves, the right one held: folded over the left, back up.
  const pieces = collapseHoldPieces(book, {
    at: [0.75, 0.5],
    pieces: [[[0.25, 0.5]], [[0.75, 0.5]]],
    piece: 1,
    root: 0,
  })!;
  const tool = (over: {
    pinning: boolean;
    status: 'landed' | 'working';
    held?: unknown;
    heldPlaced?: FoldCollapseHoldPlaced;
  }) =>
    ({
      picks: [],
      lines: [],
      index: collapsePieceIndex(book, book),
      marked: [],
      mode: 'existing',
      to: 'valley',
      throughAll: false,
      start: null,
      held: pieces,
      heldPlaced: null,
      pinning: over.pinning,
      view: { status: over.status },
      ...('held' in over ? { held: over.held } : {}),
      ...(over.heldPlaced
        ? { heldPlaced: over.heldPlaced, placed: { map: over.heldPlaced.map } }
        : {}),
    }) as unknown as FoldCreaseCollapseTool;
  /**
   * The same halves read on a 3D preview's picture: faces 0 and 1 by its
   * render model, 10 and 11 by the engine, the left half held; the frame
   * draws a sheet point ten units right of it.
   */
  const rings: SheetPoint[][] = [
    [
      [0, 0],
      [0.5, 0],
      [0.5, 1],
      [0, 1],
    ],
    [
      [0.5, 0],
      [1, 0],
      [1, 1],
      [0.5, 1],
    ],
  ];
  const placedMap = {
    faceRing: (face: number) => rings[face] ?? [],
    visibleOn: () => true,
    sheetOn: (_face: number, [x, y]: SheetPoint) => ({ x: x + 10, y }),
  } as unknown as FoldPlacedMap;
  const onModel: FoldCollapseHoldPlaced = {
    map: placedMap,
    faces: [[0], [1]],
    ids: [[10], [11]],
    pieceOf: [0, 1],
    held: 0,
    heldFace: 0,
  };

  let shown: FoldCreaseCollapseMarks | null = null;
  function Drawn({ collapse }: { collapse: FoldCreaseCollapseTool }) {
    const found = useFoldCreaseCollapseMarks(collapse, book, inks);
    useEffect(() => {
      shown = found;
    });
    return null;
  }
  const render = (collapse: FoldCreaseCollapseTool) => {
    act(() => root.render(<Drawn collapse={collapse} />));
    return shown!;
  };

  beforeEach(() => {
    shown = null;
    root = createRoot(document.createElement('div'));
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it('dots the middle of the face held on both panes once it lands, in the face-pick ink ringed in the ground', () => {
    const found = render(tool({ pinning: false, status: 'landed' }));
    expect(found.regions).toBeNull();
    const dot = { radius: 4, fill: FACE_PICK, stroke: INK };
    expect(found.folded!.dots).toEqual([{ at: { x: 0.25, y: 0.5 }, ...dot }]);
    expect(found.creasePattern!.dots).toEqual([{ at: { x: 0.75, y: 0.5 }, ...dot }]);
    // Not before it lands, and not before the answer is read on the paper shown.
    expect(render(tool({ pinning: false, status: 'working' })).folded).toBeNull();
    expect(render(tool({ pinning: false, status: 'landed', held: null })).folded).toBeNull();
  });

  it('while the pin is pressed lights the pieces in place of the dot, the one held picked', () => {
    const found = render(tool({ pinning: true, status: 'landed' }));
    expect(found.folded).toBeNull();
    expect(found.creasePattern).toBeNull();
    expect(found.regions!.folded).toMatchObject({ picked: 1, ink: FACE_PICK });
    expect(found.regions!.folded!.polygons).toHaveLength(2);
    // Flat paper: nothing for the 3D pane's fills.
    expect(found.placedRegions).toBeNull();
    expect(found.regions!['crease-pattern']).toMatchObject({ picked: 1, ink: FACE_PICK });
    // The pin up again: the dot is back, the pieces dark.
    expect(render(tool({ pinning: false, status: 'landed' })).regions).toBeNull();
  });

  it('keeps one object between renders while nothing changes', () => {
    const collapse = tool({ pinning: true, status: 'landed' });
    const before = render(collapse);
    const after = render(collapse);
    expect(after).toBe(before);
    expect(after.regions).toBe(before.regions);
  });

  it('on a 3D preview lights the pieces on the model for the 3D pane’s fills, the one under its pointer lit, and on the crease pattern as ever', () => {
    const found = render(
      tool({ pinning: true, status: 'landed', held: null, heldPlaced: onModel })
    );
    // The model's, by the engine's faces: the piece held picked, nothing under the pointer yet.
    expect(found.placedRegions).toEqual({ picked: [10], hovered: [], ink: FACE_PICK });
    // The crease pattern's regions as on flat paper; none drawn flat over the model.
    expect(found.regions!.folded).toBeUndefined();
    expect(found.regions!['crease-pattern']).toMatchObject({ picked: 0, ink: FACE_PICK });
    expect(found.regions!['crease-pattern']!.polygons).toHaveLength(2);
    // The folded pane's pointer over the other half: it is lit on the model.
    const over = (piece: number | null) => ({
      pane: 'folded' as const,
      at: { x: 0, y: 0 },
      pick: null,
      collapseHold: { sheet: [0.75, 0.5] as SheetPoint, piece },
    });
    act(() => found.onFoldedHover(over(1)));
    expect(shown!.placedRegions).toEqual({ picked: [10], hovered: [11], ink: FACE_PICK });
    // Over the piece held, or off the paper: only the piece held, as picked.
    act(() => shown!.onFoldedHover(over(0)));
    expect(shown!.placedRegions!.hovered).toEqual([]);
    act(() => shown!.onFoldedHover(null));
    expect(shown!.placedRegions!.hovered).toEqual([]);
    // The pin up, landed: the face held's dot on both panes, on the model where the frame drew it.
    const landed = render(
      tool({ pinning: false, status: 'landed', held: null, heldPlaced: onModel })
    );
    expect(landed.placedRegions).toBeNull();
    const dot = { radius: 4, fill: FACE_PICK, stroke: INK };
    expect(landed.folded!.dots).toEqual([{ at: { x: 10.25, y: 0.5 }, ...dot }]);
    expect(landed.creasePattern!.dots).toEqual([{ at: { x: 0.25, y: 0.5 }, ...dot }]);
  });
});

describe('Collapse’s marks where Edit’s foldability check marks vertices', () => {
  const book = bookScene();
  const finding = (over: Partial<FoldCollapseFinding>): FoldCollapseFinding => ({
    id: 'CheckCamv-1',
    kind: 'CheckCamv',
    severity: 'error',
    ...over,
  });
  const ray = (a: Point, b: Point): OristudioCpLineSegment => ({
    a,
    b,
    color: 'Red1',
    active: 'ACTIVE_NONE_0',
    selected: 0,
    customized: 0,
    customized_color: { red: 0, green: 0, blue: 0 },
  });
  // On the left half, which the book leaves where it lies, and on the right half, folded over it.
  const triangle = finding({
    rule: 'NumberOfFolds',
    violation_color: 'NotEnoughValley',
    point: { x: 0.25, y: 0.5 },
  });
  const square = finding({
    id: 'CheckCamv-2',
    rule: 'Maekawa',
    violation_color: 'Equal',
    point: { x: 0.75, y: 0.25 },
  });
  const blb = finding({
    id: 'CheckCamv-3',
    rule: 'BigLittleBig',
    violation_color: 'Correct',
    point: { x: 0.75, y: 0.75 },
    big_little_big: [
      { segment: ray({ x: 0.75, y: 0.75 }, { x: 1, y: 0.75 }), violating: true },
      { segment: ray({ x: 0.75, y: 0.75 }, { x: 0.75, y: 1 }), violating: false },
    ],
  });
  const tool = (findings: readonly FoldCollapseFinding[], marked: SheetPoint[] = []) =>
    ({
      picks: [],
      lines: [],
      index: collapsePieceIndex(book, book),
      findings,
      marked,
      mode: 'existing',
      to: 'valley',
      throughAll: false,
      start: null,
      held: null,
      pinning: false,
      view: { status: 'refused' },
    }) as unknown as FoldCreaseCollapseTool;

  let shown: FoldCreaseCollapseMarks | null = null;
  function Drawn({ collapse }: { collapse: FoldCreaseCollapseTool }) {
    const found = useFoldCreaseCollapseMarks(collapse, book, inks);
    useEffect(() => {
      shown = found;
    });
    return null;
  }
  const render = (collapse: FoldCreaseCollapseTool) => {
    act(() => root.render(<Drawn collapse={collapse} />));
    return shown!;
  };
  const floats = (values: readonly number[]) => Array.from(Float32Array.from(values));
  const onFolded = (x: number, y: number) => {
    const at = sheetToScene(book, [x, y])!;
    return [at.x, at.y];
  };

  beforeEach(() => {
    shown = null;
    root = createRoot(document.createElement('div'));
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it('draws them on the crease pattern as Edit’s canvas does, wedges and all, and dots none of them', () => {
    const found = render(tool([triangle, square, blb]));
    const { markers, wedges } = found.diagnostics!['crease-pattern'];
    // Edit's own geometry for the same entries, in its tones: the big-little-big vertex is its wedges.
    expect(markers).toEqual(buildCpDiagnosticMarkers([triangle, square, blb], TONES));
    expect(Array.from(markers.shape)).toEqual([MARKER_SHAPE.triangle, MARKER_SHAPE.square]);
    expect(Array.from(markers.center)).toEqual(floats([0.25, 0.5, 0.75, 0.25]));
    expect(wedges).toEqual(buildCpDiagnosticWedges([blb], TONES));
    expect(wedges!.count).toBe(2);
    // The markers say where: no dot on either pane.
    expect(found.creasePattern).toBeNull();
    expect(found.folded).toBeNull();
  });

  it('draws the same markers on the folded pane where the paper shown has each vertex, without wedges', () => {
    const found = render(tool([triangle, square, blb]));
    const creasePattern = found.diagnostics!['crease-pattern'].markers;
    const { markers, wedges } = found.diagnostics!.folded;
    expect(wedges).toBeNull();
    // A big-little-big vertex with no wedges to fan is Edit's pentagon.
    expect(Array.from(markers.shape)).toEqual([
      MARKER_SHAPE.triangle,
      MARKER_SHAPE.square,
      MARKER_SHAPE.pentagon,
    ]);
    expect(Array.from(markers.center)).toEqual(
      floats([...onFolded(0.25, 0.5), ...onFolded(0.75, 0.25), ...onFolded(0.75, 0.75)])
    );
    // The right half lies over the left: its vertices are not where the sheet has them.
    expect(onFolded(0.75, 0.25)).toEqual([0.25, 0.25]);
    // Each in the crease pattern's tone: the triangle's a valley too few, the square's neutral.
    expect(Array.from(markers.stroke.slice(0, 8))).toEqual(
      Array.from(creasePattern.stroke.slice(0, 8))
    );
    expect(Array.from(markers.stroke.slice(0, 3))).toEqual(floats(TONES.valley.slice(0, 3)));
    expect(Array.from(markers.stroke.slice(4, 7))).toEqual(floats(TONES.neutral.slice(0, 3)));
  });

  it('marks a refusal Edit’s check does not cover by its rule’s shape, or Edit’s ✕, in the refusal tone', () => {
    const refused = (refusal: Record<string, unknown>) =>
      collapseProblem({ status: 'refused', refusal } as unknown as FoldEngineRefused);
    // The import's: no rule, so Edit's mark for an entry it has no shape for.
    const overlap = refused({ code: 'import_ambiguous_overlap', points: [[0.25, 0.5]] });
    const crossed = render(tool(overlap.findings, overlap.points)).diagnostics!;
    expect(Array.from(crossed['crease-pattern'].markers.shape)).toEqual([MARKER_SHAPE.cross]);
    expect(Array.from(crossed.folded.markers.shape)).toEqual([MARKER_SHAPE.cross]);
    expect(Array.from(crossed['crease-pattern'].markers.stroke.slice(0, 3))).toEqual(
      floats(TONES.danger.slice(0, 3))
    );
    expect(shown!.creasePattern).toBeNull();
    // Core's own vertex refusal: its rule's shape.
    const shapes = (rule: string) => {
      const core = refused({ code: 'collapse_not_flat_at_vertex', rule, point: [0.25, 0.5] });
      return Array.from(render(tool(core.findings)).diagnostics!.folded.markers.shape);
    };
    expect(shapes('ends')).toEqual([MARKER_SHAPE.triangle]);
    expect(shapes('maekawa')).toEqual([MARKER_SHAPE.square]);
    expect(shapes('kawasaki')).toEqual([MARKER_SHAPE.disc]);
  });

  it('marks what the 3D gate refuses with Edit’s ✕ on both panes, Edit’s vertex and the gate’s points alike', () => {
    const refused = (refusal: Record<string, unknown>) =>
      collapseProblem({ status: 'refused', refusal } as unknown as FoldEngineRefused);
    // A vertex that doesn't close at these angles, as Edit marks it; and one the gate names that Edit does not.
    const open = finding({
      id: 'SpatialClosure-1',
      kind: 'SpatialClosure',
      rule: 'Closure',
      residual_degrees: 30,
      point: { x: 0.25, y: 0.5 },
    });
    const gate = refused({
      code: 'import_not_foldable_3d',
      reason: 'vertex_closure',
      points: [
        [0.25, 0.5],
        [0.75, 0.25],
      ],
      findings: [open],
    });
    const found = render(tool(gate.findings, gate.points)).diagnostics!;
    for (const pane of ['crease-pattern', 'folded'] as const) {
      expect(Array.from(found[pane].markers.shape)).toEqual([
        MARKER_SHAPE.cross,
        MARKER_SHAPE.cross,
      ]);
      expect(Array.from(found[pane].markers.stroke.slice(0, 3))).toEqual(
        floats(TONES.danger.slice(0, 3))
      );
    }
    expect(Array.from(found['crease-pattern'].markers.center)).toEqual(
      floats([0.25, 0.5, 0.75, 0.25])
    );
    expect(Array.from(found.folded.markers.center)).toEqual(
      floats([...onFolded(0.25, 0.5), ...onFolded(0.75, 0.25)])
    );
    // The markers say where: no dot.
    expect(shown!.creasePattern).toBeNull();
    // The paper passing through itself at a vertex: Edit's own mark for that, its ✕ in the refusal tone.
    const through = finding({
      id: 'SpatialClosure-2',
      kind: 'SpatialClosure',
      rule: 'SelfIntersection',
      point: { x: 0.75, y: 0.75 },
    });
    const crossing = refused({
      code: 'import_not_foldable_3d',
      reason: 'local_crossing',
      points: [[0.75, 0.75]],
      findings: [through],
    });
    const passes = render(tool(crossing.findings, crossing.points)).diagnostics!;
    expect(Array.from(passes.folded.markers.shape)).toEqual([MARKER_SHAPE.cross]);
    expect(Array.from(passes.folded.markers.center)).toEqual(floats(onFolded(0.75, 0.75)));
    // No order at these angles marks no vertex of its own: only what Edit marks beside it.
    const order = refused({ code: 'import_3d_no_order', why: 'none' });
    expect(render(tool(order.findings, order.points)).diagnostics).toBeNull();
  });

  it('draws none for a refusal that marks no vertex, its point dotted; and keeps them between renders', () => {
    const dotted = render(tool([], [[0.25, 0.5]]));
    expect(dotted.diagnostics).toBeNull();
    expect(dotted.creasePattern!.dots).toEqual([
      expect.objectContaining({ at: { x: 0.25, y: 0.5 }, fill: DANGER }),
    ]);
    const collapse = tool([triangle]);
    const before = render(collapse);
    expect(render(collapse).diagnostics).toBe(before.diagnostics);
  });
});
