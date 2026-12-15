import { act, useLayoutEffect, type MutableRefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from 'zustand';
import type { FoldOp, FoldPlainOp, SheetPoint } from '../../document/foldSequenceDocument';
import { axiomRootsWithSections } from '../../engine/foldEngineRoots';
import type { FoldAnalysis, FoldEngineRefused } from '../../engine/foldEngineWire';
import type { FoldStateCall, FoldSessionWorker } from '../../session/foldSession';
import type { FoldSessionSurface } from '../../session/useFoldSession';
import { axiomLineOfPicks, buildFoldStep, type FoldStepBuild } from '../../tools/foldStepBuilder';
import {
  createFoldTools,
  FOLD_EVERY_LAYER,
  FOLD_TOOL_INITIAL,
  locatesLineAfterFirst,
  type FoldTools,
  type FoldToolState,
} from '../../tools/foldToolState';
import {
  resolveFoldPick,
  sameSheet,
  type FoldHit,
  type FoldMarkPoint,
  type FoldPaneId,
  type FoldPick,
  type FoldPickIndex,
  type FoldSegmentPick,
} from '../foldPicking';
import { foldFlapHinge } from '../foldStandingCreases';
import { useFoldCanvasVerbs, type FoldCanvasVerbs } from '../useFoldCanvasVerbs';
import type { FoldCanvasInks } from '../useFoldCanvasInks';
import type { FoldStateView } from '../useFoldStateView';
import type { FoldToolPreview } from '../useFoldToolPreview';
import type { FoldPaperAt } from './foldPlacedMap';
import {
  foldPlacedHitTest,
  foldPlacedOpenPlanes,
  foldPlacedPickStamp,
  foldPlacedStamped,
} from './foldPlacedPicking';
import {
  PRECREASE_ACROSS,
  RADII,
  RAISE,
  STANDING_POINT,
  TABLE_POINT,
  available,
  bridgeWorker,
  lookingFrom,
  planeOfPoint,
  raised,
  type Raised,
} from './foldPlacedPicks.fixtures';
import { kernelToModel, type FoldOrbitAngles } from './foldPlacedCamera';
import {
  foldPlacedDimFills,
  foldPlacedLocatedLine,
  foldPlacedLocatedLines,
} from './foldPlacedOverlays';
import { inPlaneFrame } from './foldPlaneScene';
import type { Point } from '../../../lib/geometry';
import { useFoldPlacedOverlays, type FoldPlacedOverlays } from './useFoldPlacedOverlays';
import { useFoldPlacedTools, type FoldPlacedTools } from './useFoldPlacedTools';

/**
 * A 3D state's picks as the canvas mounts them (`useFoldPlacedTools`, then
 * `useFoldPlacedOverlays`), over the real bridge: the session's state
 * queries answered by the engine in process, the frame the 3D pane settled
 * on set as the pane sets it. What the canvas hands its panes and its tools
 * from them, on the fixture's state and two others like it.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The bottom half folded flat onto the top, then the right half of both layers raised: the standing plane holds two layers. */
const FOLD_UP: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0, 0.5],
      [1, 0.5],
    ],
  },
  moving: [0.5, 0.25],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};
const RAISE_STACK: FoldPlainOp = {
  ...RAISE,
  line: {
    via: 'free',
    through: [
      [0.5, 0.5],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.75],
  on: [0.75, 0.75],
};
/**
 * The right quarter folded flat onto the next, then the right half raised:
 * the quarter's corner (1, 0) stands where the hinge meets the edge, at the
 * table's corner (½, 0), joined to no paper of the table there.
 */
const FOLD_QUARTER: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.75, 0],
      [0.75, 1],
    ],
  },
  moving: [0.875, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};
const RAISE_FOLDED: FoldPlainOp = { ...RAISE, moving: [0.625, 0.5], on: [0.625, 0.5] };
const POINTS = { snap: 'point', edges: false, free: false } as const;

interface Asked {
  marks: SheetPoint[][];
  analyses: number;
}

/** The session as the hooks read it: the state on screen, its queries answered by the bridge, every landmarks ask recorded. */
function sessionOver(r: Raised, asked: Asked): FoldSessionSurface {
  const worker = bridgeWorker(r.e);
  const recording: FoldSessionWorker = {
    ...worker,
    planeLandmarks: async (state, on, seen, marks) => {
      asked.marks.push(marks.map((mark) => [mark[0], mark[1]] as SheetPoint));
      return worker.planeLandmarks(state, on, seen, marks);
    },
    analyse: async (state, op, choices) => {
      asked.analyses += 1;
      return worker.analyse(state, op, choices);
    },
  };
  return {
    cursor: { state: { generation: 1, id: r.state } },
    query: async <T,>(state: { id: number }, call: FoldStateCall<T>) => ({
      status: 'answered' as const,
      value: await call(recording, state.id),
    }),
    peek: () => null,
  } as unknown as FoldSessionSurface;
}

function viewOf(
  r: Raised,
  markPoints: readonly FoldMarkPoint[] = [],
  placed = true
): FoldStateView {
  return {
    placed,
    placedShown: placed,
    placedScene: r.scene,
    index: null,
    markPoints,
    marks: [],
  } as unknown as FoldStateView;
}

const INKS: FoldCanvasInks = {
  accent: [0, 0, 1, 1],
  danger: [1, 0, 0, 1],
  facePick: [0.65, 0.55, 0.98, 1],
  ground: '#000000',
  overlay: {
    accent: [0, 0, 1, 1],
    mark: [0, 1, 0, 1],
    outline: [1, 1, 1, 1],
    selection: [1, 1, 0, 1],
  },
  creases: { mountain: [1, 0, 0, 1], valley: [0, 0, 1, 1], open: [0, 1, 1, 1] },
  diagnostics: {
    danger: [1, 0, 0, 1],
    warning: [1, 0.5, 0, 1],
    mountain: [1, 0, 0, 1],
    valley: [0, 0, 1, 1],
    neutral: [0.5, 0.5, 0.5, 1],
    unknown: [1, 0, 1, 1],
    info: [0, 0.5, 1, 1],
  },
};

interface Mounted {
  tools: FoldPlacedTools;
  overlays: FoldPlacedOverlays;
}

interface HarnessInput {
  session: FoldSessionSurface;
  view: FoldStateView;
  toolState: FoldToolState;
  refused?: FoldEngineRefused | null;
  /** What the located fold moves, as the engine analysed it. */
  analysis?: FoldAnalysis | null;
  /** The fold the tools located; unlocated when absent. */
  build?: FoldStepBuild;
}

/** The hooks as `FoldCanvas` mounts them, what they answer handed out after each render. */
function Harness({
  input,
  outRef,
}: {
  input: HarnessInput;
  outRef: MutableRefObject<Mounted | null>;
}) {
  const tools = useFoldPlacedTools(input);
  const overlays = useFoldPlacedOverlays({
    placed: input.view.placed === true,
    scene: input.view.placedScene ?? null,
    picks: tools.picks,
    preview: {
      build: input.build ?? { status: 'unlocated' },
      refused: input.refused ?? null,
      analysis: input.analysis ?? null,
      section: null,
      tuck: null,
    },
    hoveredFlap: null,
    inks: INKS,
  });
  useLayoutEffect(() => {
    outRef.current = { tools, overlays };
  });
  return null;
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;
const out: MutableRefObject<Mounted | null> = { current: null };

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  out.current = null;
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function render(input: HarnessInput) {
  act(() => root?.render(<Harness input={input} outRef={out} />));
}

/** The settled frame at an orbit, as the 3D pane reports it. */
function settle(r: Raised, angles: FoldOrbitAngles) {
  act(() => out.current?.tools.onSettled({ ...r.drawnAt(angles), scene: r.scene, built: r.built }));
}

async function until<T>(ready: () => T | null | undefined | false, what: string): Promise<T> {
  for (let round = 0; round < 200; round += 1) {
    const value = ready();
    if (value) return value;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  throw new Error(`timed out waiting for ${what}`);
}

const tools = (
  picks: readonly FoldPick[] = [],
  over: Partial<FoldToolState> = {}
): FoldToolState => ({
  ...FOLD_TOOL_INITIAL,
  tool: 'valley',
  lineMode: 'free',
  picks: picks as FoldToolState['picks'],
  ...over,
});

/** A click on the folded pane at a sheet point's place, as the canvas's hit test takes it. */
function clickOn(
  sheet: SheetPoint,
  picks: readonly FoldPick[] = [],
  rule: Parameters<typeof resolveFoldPick>[4] = { snap: 'free', edges: false, free: false }
): FoldPick {
  const picking = out.current!.tools.picking!;
  const at = picking.map.sheet(sheet)!;
  const hit = foldPlacedHitTest(picking, 'folded', at, picks, RADII.point, (index) => ({
    pane: 'folded',
    at,
    pick: resolveFoldPick(index, 'folded', at, RADII, rule),
  }));
  if (!hit?.pick) throw new Error(`nothing taken at ${sheet}`);
  return hit.pick;
}

/** A click on `pane` at `at` (its own frame) as the canvas's hit test takes it, with the tools' picks so far. */
function hitOn(
  pane: FoldPaneId,
  at: Point,
  toolState: FoldToolState,
  rule: Parameters<typeof resolveFoldPick>[4] = POINTS
): FoldHit | null {
  const picking = out.current!.tools.picking!;
  const resolve = (index: FoldPickIndex): FoldHit => ({
    pane,
    at,
    pick: resolveFoldPick(index, pane, at, RADII, rule),
  });
  return foldPlacedHitTest(
    picking,
    pane,
    at,
    toolState.picks,
    RADII.point,
    resolve,
    locatesLineAfterFirst(toolState)
  );
}

const stacks = (index: FoldPickIndex) =>
  index.scene.subfaces.map((cell) => cell.faces_top_to_bottom.join(','));

/** A fold the engine refuses as holding paper, as the panes and the verbs read it. */
const HELD_PAPER = {
  status: 'refused',
  refusal: { code: 'fold_paper_held' },
  fixes: [],
  faces: [],
  vertices: [],
} as unknown as FoldEngineRefused;

interface VerbsMounted {
  placed: FoldPlacedTools;
  verbs: FoldCanvasVerbs;
}

/** The canvas's verbs over a 3D state's picks, as `FoldCanvas` mounts them, with the preview a test hands them. */
function VerbsHarness({
  session,
  view,
  tools: foldTools,
  preview,
  outRef,
}: {
  session: FoldSessionSurface;
  view: FoldStateView;
  tools: FoldTools;
  preview: FoldToolPreview;
  outRef: MutableRefObject<VerbsMounted | null>;
}) {
  const toolState = useStore(foldTools.store);
  const placed = useFoldPlacedTools({ session, view, toolState });
  const { verbs } = useFoldCanvasVerbs(
    session,
    foldTools,
    placed.toolView,
    preview,
    null,
    placed.picking
  );
  useLayoutEffect(() => {
    outRef.current = { placed, verbs };
  });
  return null;
}

/** A located fold's preview as the verbs read it: its step, and why it is refused. */
const located = (refused: FoldEngineRefused | null): FoldToolPreview =>
  ({
    candidates: null,
    build: { status: 'unlocated' },
    seed: { scope: 'all' },
    step: { op: RAISE, key: 'raise' },
    analysis: null,
    section: null,
    action: null,
    landed: null,
    refused,
    landing: false,
    reverse: null,
    crimp: null,
    tuck: null,
    vertex: null,
    sink: null,
    extent: null,
    turned: null,
  }) as FoldToolPreview;

describe.skipIf(!available)('a 3D state’s picks as the canvas mounts them', () => {
  it('reads the planes at the frame the camera settled on, and hands the panes and the tools what they read', async () => {
    const r = await raised();
    const asked: Asked = { marks: [], analyses: 0 };
    const session = sessionOver(r, asked);
    const view = viewOf(r);
    render({ session, view, toolState: tools() });
    // No frame yet: nothing to pick on.
    expect(out.current!.tools.picking).toBeNull();
    settle(r, r.defaultView);
    const picking = await until(() => out.current!.tools.picking, 'the picking');
    const standing = planeOfPoint(picking.map, STANDING_POINT);
    await until(
      () => picking.index(standing) ?? out.current!.tools.picking?.index(standing),
      'the standing plane’s landmarks'
    );
    // Before a pick the tools read no plane; the first pick fixes it, and the tools read its index.
    expect(out.current!.tools.toolView.index).toBeNull();
    const first = clickOn([0.75, 0.3]);
    render({ session, view, toolState: tools([first]) });
    expect(out.current!.tools.toolView.index?.placed?.plane).toBe(standing);
    // A flat state hands the panes nothing to hit-test through, and the tools the view as it is.
    const flat = viewOf(r, [], false);
    render({ session, view: flat, toolState: tools([first]) });
    expect(out.current!.tools.picking).toBeNull();
    expect(out.current!.tools.toolView).toBe(flat);
  });

  it('asks the planes’ landmarks of the state the picture shows, a tool’s landed preview, not of the step on screen', async () => {
    const r = await raised();
    const asked: Asked = { marks: [], analyses: 0 };
    const over = sessionOver(r, asked);
    // The step on screen and the preview the picture shows: two handles, which the engine answers alike here.
    const shown = { generation: 2, id: r.state };
    const states: unknown[] = [];
    const ask = over.query as (state: unknown, call: unknown) => Promise<unknown>;
    const session = {
      ...over,
      query: (state: unknown, call: unknown) => {
        states.push(state);
        return ask(state, call);
      },
    } as unknown as FoldSessionSurface;
    render({
      session,
      view: { ...viewOf(r), shownState: shown } as FoldStateView,
      toolState: tools(),
    });
    settle(r, r.defaultView);
    const picking = await until(() => out.current!.tools.picking, 'the picking');
    const standing = planeOfPoint(picking.map, STANDING_POINT);
    await until(
      () => out.current!.tools.picking?.index(standing),
      'the standing plane’s landmarks'
    );
    expect(asked.marks.length).toBeGreaterThan(0);
    expect(states.length).toBeGreaterThan(0);
    expect(states.every((state) => state === shown)).toBe(true);
  });

  it('asks a plane’s landmarks again when a mark is made or cleared, and offers the mark as a target', async () => {
    const r = await raised();
    const asked: Asked = { marks: [], analyses: 0 };
    const session = sessionOver(r, asked);
    render({ session, view: viewOf(r), toolState: tools() });
    settle(r, r.defaultView);
    const map = (await until(() => out.current!.tools.picking, 'the picking')).map;
    const standing = planeOfPoint(map, STANDING_POINT);
    await until(() => out.current!.tools.picking?.index(standing), 'the landmarks');
    expect(asked.marks.every((marks) => marks.length === 0)).toBe(true);
    const mark: FoldMarkPoint = { at: [0.875, 1], mark: 'm1' } as FoldMarkPoint;
    render({ session, view: viewOf(r, [mark]), toolState: tools() });
    const marked = await until(
      () => out.current!.tools.picking?.index(standing),
      'the landmarks with the mark'
    );
    expect(
      asked.marks.some(
        (marks) => marks.length === 1 && marks[0]![0] === 0.875 && marks[0]![1] === 1
      )
    ).toBe(true);
    expect(
      marked.folded.points.some(
        (point) => point.provenance === 'mark' && point.sheet[0] === 0.875 && point.sheet[1] === 1
      )
    ).toBe(true);
    // Cleared: asked again without it, and it is no target.
    const before = asked.marks.length;
    render({ session, view: viewOf(r, []), toolState: tools() });
    const cleared = await until(
      () => out.current!.tools.picking?.index(standing),
      'the landmarks without the mark'
    );
    expect(asked.marks.length).toBeGreaterThan(before);
    expect(cleared.folded.points.some((point) => point.provenance === 'mark')).toBe(false);
  });

  it('keeps the fixed plane as the first pick saw it after the model turns to its other side, without asking again', async () => {
    const r = await raised([FOLD_UP], RAISE_STACK);
    const asked: Asked = { marks: [], analyses: 0 };
    const session = sessionOver(r, asked);
    render({ session, view: viewOf(r), toolState: tools() });
    settle(r, r.defaultView);
    const map = (await until(() => out.current!.tools.picking, 'the picking')).map;
    const standing = planeOfPoint(map, [0.75, 0.75]);
    const seenFirst = await until(
      () => out.current!.tools.picking?.index(standing),
      'the standing plane'
    );
    const first = clickOn([0.75, 0.8]);
    expect(first.placed?.plane).toBe(standing);
    // The first pick's plane and side were asked already: its index is there at once.
    const asks = asked.marks.length;
    render({ session, view: viewOf(r), toolState: tools([first]) });
    const fixed = out.current!.tools.toolView.index;
    expect(fixed).not.toBeNull();
    expect(asked.marks.length).toBe(asks);
    expect(stacks(fixed!)).toEqual(stacks(seenFirst));
    // Turned to the plane's other side: its own index there reads the stacks the other way up, the tools' still as first seen.
    settle(r, lookingFrom([1, 0, 0.6]));
    const behind = await until(() => {
      const picking = out.current!.tools.picking;
      return picking && picking.map !== map && picking.index(standing);
    }, 'the plane from behind');
    expect(stacks(behind)).not.toEqual(stacks(seenFirst));
    expect(stacks(out.current!.tools.toolView.index!)).toEqual(stacks(seenFirst));
  });

  it('asks nothing more of a landing kept on show while the next preview is on its way, which the engine has let go', async () => {
    const r = await raised([FOLD_UP], RAISE_STACK);
    const asked: Asked = { marks: [], analyses: 0 };
    const session = sessionOver(r, asked);
    render({ session, view: viewOf(r), toolState: tools() });
    settle(r, r.defaultView);
    const map = (await until(() => out.current!.tools.picking, 'the picking')).map;
    const standing = planeOfPoint(map, [0.75, 0.75]);
    const seenFirst = await until(
      () => out.current!.tools.picking?.index(standing),
      'the standing plane'
    );
    // The next preview asked for: the landing stays on show, let go. What it answered is read still.
    const asks = asked.marks.length;
    render({
      session,
      view: { ...viewOf(r), shownLetGo: true } as FoldStateView,
      toolState: tools(),
    });
    expect(stacks(out.current!.tools.picking!.index(standing)!)).toEqual(stacks(seenFirst));
    // Turned to the plane's other side, never asked: it is not asked now, and has no index.
    settle(r, lookingFrom([1, 0, 0.6]));
    const turned = await until(() => {
      const picking = out.current!.tools.picking;
      return picking && picking.map !== map && picking;
    }, 'the frame turned');
    for (let tick = 0; tick < 5; tick += 1) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
    expect(asked.marks.length).toBe(asks);
    expect(turned.index(standing)).toBeNull();
    // A state the engine holds again (the next landing, or the step on screen): the side seen is asked.
    render({ session, view: viewOf(r), toolState: tools() });
    const behind = await until(
      () => out.current!.tools.picking?.index(standing),
      'the plane from behind'
    );
    expect(asked.marks.length).toBeGreaterThan(asks);
    expect(stacks(behind)).not.toEqual(stacks(seenFirst));
  });

  it('judges Existing crease mode’s lines: one the engine refuses both ways is not offered, the hinge is, and no other mode judges', async () => {
    const r = await raised([PRECREASE_ACROSS] as FoldOp[], {
      ...RAISE,
      moving: [0.75, 0.6],
      on: [0.75, 0.6],
    });
    const asked: Asked = { marks: [], analyses: 0 };
    const session = sessionOver(r, asked);
    render({ session, view: viewOf(r), toolState: tools([], { lineMode: 'free' }) });
    settle(r, r.defaultView);
    const map = (await until(() => out.current!.tools.picking, 'the picking')).map;
    const standing = planeOfPoint(map, STANDING_POINT);
    await until(() => out.current!.tools.picking?.index(standing), 'the landmarks');
    // Free line: nothing judged, nothing kept from lighting.
    expect(out.current!.tools.picking!.refuses).toBeUndefined();
    expect(asked.analyses).toBe(0);
    render({ session, view: viewOf(r), toolState: tools([], { lineMode: 'crease' }) });
    const index = out.current!.tools.picking!.index(standing)!;
    const across = index.folded.segments.find(
      ({ sheet: [a, b] }) => Math.abs(a[1] - 0.5) < 1e-9 && Math.abs(b[1] - 0.5) < 1e-9
    )!;
    const hinge = index.folded.segments.find(
      ({ sheet: [a, b], segment }) =>
        segment !== 'raw_edge' && Math.abs(a[0] - 0.5) < 1e-9 && Math.abs(b[0] - 0.5) < 1e-9
    )!;
    const refuses = (line: FoldSegmentPick) =>
      out.current!.tools.picking!.refuses?.(standing, line) === true;
    await until(() => refuses(across), 'the refused line judged');
    expect(asked.analyses).toBeGreaterThan(0);
    // Once the engine has answered every line asked, the hinge is still offered: it folds one way or the other.
    let answered = -1;
    await until(() => {
      const settledNow = asked.analyses === answered;
      answered = asked.analyses;
      return settledNow;
    }, 'every line judged');
    expect(refuses(hinge)).toBe(false);
    // The canvas's hit test takes nothing on the refused crease.
    const picking = out.current!.tools.picking!;
    const at = picking.map.sheet([0.8, 0.5])!;
    const hit = foldPlacedHitTest(picking, 'folded', at, [], RADII.point, (each) => ({
      pane: 'folded',
      at,
      pick: resolveFoldPick(each, 'folded', at, RADII, {
        snap: 'crease-required',
        edges: false,
        free: false,
      }),
    }));
    expect(hit?.pick ?? null).toBeNull();
  });

  it('draws a 3D state’s overlays: the crease pattern’s echo, other planes dimmed, and a refused fold’s held crease and faces', async () => {
    const r = await raised();
    const asked: Asked = { marks: [], analyses: 0 };
    const session = sessionOver(r, asked);
    render({ session, view: viewOf(r), toolState: tools() });
    settle(r, r.defaultView);
    const map = (await until(() => out.current!.tools.picking, 'the picking')).map;
    const standing = planeOfPoint(map, STANDING_POINT);
    const table = planeOfPoint(map, TABLE_POINT);
    await until(() => out.current!.tools.picking?.index(standing), 'the landmarks');
    // The crease pattern's hover, echoed on the picture.
    const echo: FoldPick = {
      kind: 'point',
      provenance: 'vertex',
      sheet: [1, 1],
      mark: null,
      scene: null,
    };
    act(() =>
      out.current!.overlays.onCreaseHover({
        pane: 'crease-pattern',
        at: { x: 1, y: 1 },
        pick: echo,
      })
    );
    expect(out.current!.overlays.echo).toEqual(echo);
    // Nothing dimmed before a pick; after it, the table's faces.
    expect(out.current!.overlays.faceFills).toBeNull();
    const first = clickOn([0.75, 0.3]);
    render({ session, view: viewOf(r), toolState: tools([first]) });
    const render3d = r.scene.spatial.render;
    const onTable = Array.from({ length: render3d.face_count }, (_, face) => face).filter(
      (face) => map.planeOf(face) === table
    );
    expect(out.current!.overlays.faceFills).toEqual([expect.objectContaining({ faces: onTable })]);
    // A refused fold: the line in refused ink, the hinge marked on both panes, its faces inked over the dimming.
    const hingeId = r.scene.creases.find(
      (crease) => crease.from.x === 0.5 && crease.to.x === 0.5
    )!.id;
    const standingIds = Array.from({ length: render3d.face_count }, (_, face) => face)
      .filter((face) => map.planeOf(face) === standing)
      .map((face) => r.scene.spatial.face_ids[face]!);
    const refused = {
      status: 'refused',
      refusal: { code: 'fold_paper_held' },
      fixes: [],
      faces: standingIds,
      vertices: [],
      edges: [hingeId],
    } as unknown as FoldEngineRefused;
    render({ session, view: viewOf(r), toolState: tools([first]), refused });
    const overlays = out.current!.overlays;
    expect(overlays.locatedInk).toEqual(INKS.danger);
    expect(overlays.held?.['crease-pattern'].lines).toEqual([
      [
        { x: 0.5, y: 0 },
        { x: 0.5, y: 1 },
      ],
    ]);
    expect(overlays.held?.folded.lines).toHaveLength(1);
    expect(overlays.held?.folded.ink).toEqual(INKS.danger);
    expect(overlays.faceFills).toHaveLength(2);
    expect(overlays.faceFills![1]).toMatchObject({ color: [1, 0, 0] });
    // On a flat state, none of it.
    render({ session, view: viewOf(r, [], false), toolState: tools([first]), refused });
    expect(out.current!.overlays.echo).toBeNull();
    expect(out.current!.overlays.faceFills).toBeNull();
  });

  it('offers an axiom’s second point on every plane the first point touches, and takes the first again on the plane of the second', async () => {
    const r = await raised([FOLD_QUARTER], RAISE_FOLDED);
    const asked: Asked = { marks: [], analyses: 0 };
    const session = sessionOver(r, asked);
    const axiom = (picks: readonly FoldPick[] = []) =>
      tools(picks, { tool: 'precrease', lineMode: 'axiom-1' });
    render({ session, view: viewOf(r), toolState: axiom() });
    settle(r, r.defaultView);
    const map = (await until(() => out.current!.tools.picking, 'the picking')).map;
    const standing = planeOfPoint(map, [0.625, 0.5]);
    const table = planeOfPoint(map, TABLE_POINT);
    await until(() => out.current!.tools.picking?.index(standing), 'the standing plane');
    // The folded quarter's corner, picked on the crease pattern: standing paper, where the table's corner is.
    const first = hitOn('crease-pattern', { x: 1, y: 0 }, axiom())!.pick!;
    expect(first).toMatchObject({ kind: 'point', sheet: [1, 0], placed: { plane: standing } });
    const one = axiom([first]);
    render({ session, view: viewOf(r), toolState: one });
    // Both planes are open, and neither's paper is dimmed.
    expect(out.current!.tools.picks.planes).toEqual([standing, table]);
    expect(out.current!.overlays.faceFills).toBeNull();
    // The table's far corner: offered once the table's landmarks are in, as the first pick saw the table.
    const tableCorner = map.sheet([0, 1])!;
    const hit = await until(
      () => (hitOn('folded', tableCorner, one)?.pick ? hitOn('folded', tableCorner, one) : null),
      'the table’s corner offered'
    );
    expect(hit.pick).toMatchObject({ kind: 'point', sheet: [0, 1], placed: { plane: table } });
    // Taken there, the first pick is that same place on the table's paper: its corner (½, 0).
    expect(hit.retaken).toHaveLength(1);
    expect(hit.retaken![0]).toMatchObject({
      kind: 'point',
      sheet: [0.5, 0],
      placed: { plane: table },
    });
    expect(map.planeOf(map.facesAt(hit.retaken![0]!.placed!.on)[0]!)).toBe(table);
    // The standing plane's own targets are offered as before, the first pick as it is.
    const standingHit = hitOn('folded', map.sheet([0.75, 1])!, one);
    expect(standingHit?.pick).toMatchObject({ sheet: [0.75, 1], placed: { plane: standing } });
    expect(standingHit?.retaken).toBeUndefined();
    // The line the two make is one the engine creases, in the table's plane, as the tools then read it. (A
    // mountain: a valley would swing the corner it cuts off up through the standing half, as any line there would.)
    const picks = [...hit.retaken!, hit.pick!];
    render({ session, view: viewOf(r), toolState: axiom(picks) });
    const index = out.current!.tools.toolView.index!;
    expect(index.placed?.plane).toBe(table);
    expect(out.current!.tools.picks.planes).toEqual([table]);
    // Located, the paper of every other plane is dimmed; refused, the last point may be made again on each
    // plane the first touches, as it might have been: their paper is not.
    const dimmedBut = (lit: readonly number[]) => foldPlacedDimFills(r.scene, lit, INKS.ground);
    expect(out.current!.tools.picks.retakePlanes).toEqual([table, standing]);
    expect(out.current!.overlays.faceFills).toEqual(dimmedBut([table]));
    const heldPaper = {
      status: 'refused',
      refusal: { code: 'fold_paper_held' },
      fixes: [],
      faces: [],
      vertices: [],
    } as unknown as FoldEngineRefused;
    render({ session, view: viewOf(r), toolState: axiom(picks), refused: heldPaper });
    expect(out.current!.overlays.faceFills).toEqual(dimmedBut([table, standing]));
    render({ session, view: viewOf(r), toolState: axiom(picks) });
    const calls = { ...r.e.calls, ...r.e.plane };
    const roots = axiomRootsWithSections(
      calls,
      r.state,
      axiomLineOfPicks('axiom-1', picks)!,
      null,
      picks[0]!.placed!.on
    );
    if (roots.candidates.status !== 'ok')
      throw new Error(`refused: ${JSON.stringify(roots.candidates)}`);
    const built = buildFoldStep(
      {
        kind: 'precrease',
        precreaseDirection: 'mountain',
        lineMode: 'axiom-1',
        picks,
        candidate: roots.candidates.candidates[0]!,
        swapped: false,
        seed: FOLD_EVERY_LAYER,
      },
      index
    );
    if (built.status !== 'built') throw new Error(built.status);
    expect(r.e.calls.step(r.state, built.op, built.choices).status).toBe('ok');
    // Not taken again, the corner (1, 0) is no point of the table's paper: the line would be refused.
    const asPicked = axiomRootsWithSections(
      calls,
      r.state,
      axiomLineOfPicks('axiom-1', [first, hit.pick!])!,
      null,
      picks[0]!.placed!.on
    );
    expect(asPicked.candidates.status).not.toBe('ok');
    // Where the hinge meets the edge, the sheet's own point is both planes' paper: kept as it is on each.
    const hingeEnd = hitOn('crease-pattern', { x: 0.5, y: 1 }, axiom())!.pick!;
    const open = foldPlacedOpenPlanes(map, [hingeEnd])!;
    expect(new Set(open.map(({ plane }) => plane))).toEqual(new Set([standing, table]));
    expect(open[1]!.papers?.[0]?.sheet).toEqual([0.5, 1]);
    // Picked there on the table, the standing half's paper at that place is the hinge's end and, folded onto
    // it, the quarter's corner (1, 1): neither is offered, as each would be the first pick again.
    const onTable: FoldPick = {
      ...hingeEnd,
      placed: foldPlacedPickStamp(map, 'crease-pattern', { x: 0.5, y: 1 }, hingeEnd, table)!,
    };
    const standingPlaces = foldPlacedOpenPlanes(map, [onTable])!.find(
      ({ plane }) => plane === standing
    )!.places![0]!;
    expect(standingPlaces.some(([x, y]) => Math.hypot(x - 1, y - 1) < 1e-9)).toBe(true);
    const fromTable = axiom([onTable]);
    render({ session, view: viewOf(r), toolState: fromTable });
    const foldEnd = { x: 0.75, y: 1 };
    const along = await until(
      () =>
        hitOn('crease-pattern', foldEnd, fromTable)?.pick
          ? hitOn('crease-pattern', foldEnd, fromTable)
          : null,
      'the standing half offered'
    );
    expect(along.pick).toMatchObject({ sheet: [0.75, 1], placed: { plane: standing } });
    expect(along.retaken?.[0]).toMatchObject({ sheet: [0.5, 1], placed: { plane: standing } });
    expect(hitOn('crease-pattern', { x: 1, y: 1 }, fromTable)?.pick ?? null).toBeNull();
    // A line, or a free line's end, is in its own plane: nothing opens.
    expect(
      foldPlacedOpenPlanes(map, [
        {
          kind: 'free',
          pane: 'folded',
          scene: { x: 0, y: 0 },
          sheet: [1, 0],
          placed: first.placed!,
        },
      ])
    ).toBeNull();
  });

  it('says which paper touches a point where it lies: joined there, or only in contact, and none off the face', async () => {
    const r = await raised([FOLD_QUARTER], RAISE_FOLDED);
    const map = r.mapAt(r.defaultView);
    const standing = planeOfPoint(map, [0.625, 0.5]);
    const table = planeOfPoint(map, TABLE_POINT);
    const faceOn = (sheet: SheetPoint, plane: number) =>
      map.facesAt(sheet).find((face) => map.planeOf(face) === plane)!;
    const onTable = (papers: readonly FoldPaperAt[]) =>
      papers.filter(({ face }) => map.planeOf(face) === table);
    // The hinge's end: the table's paper holds the same sheet point, joined to the standing half there.
    const joined = onTable(map.touching(faceOn([0.5, 1], standing), [0.5, 1]));
    expect(joined.length).toBeGreaterThan(0);
    expect(joined.every(({ sheet }) => sameSheet(sheet, [0.5, 1]))).toBe(true);
    // The folded quarter's corner stands where the table's corner is: only in contact, at the table's own point (½, 0).
    const contact = onTable(map.touching(faceOn([1, 0], standing), [1, 0]));
    expect(contact.length).toBeGreaterThan(0);
    expect(contact.every(({ sheet }) => Math.hypot(sheet[0] - 0.5, sheet[1]) < 1e-9)).toBe(true);
    // The standing half's middle, up off the table, touches none of it; a face asked of a point it does not hold, nothing.
    expect(onTable(map.touching(faceOn([0.625, 0.5], standing), [0.625, 0.5]))).toEqual([]);
    expect(map.touching(faceOn(TABLE_POINT, table), [0.75, 0.5])).toEqual([]);
  });

  it('keeps a target two open planes offer at one place on the first pick’s plane, and opens Axiom 5’s line on another plane the points touch', async () => {
    const r = await raised([FOLD_QUARTER], RAISE_FOLDED);
    const session = sessionOver(r, { marks: [], analyses: 0 });
    const axiom5 = (picks: readonly FoldPick[] = []) =>
      tools(picks, { tool: 'precrease', lineMode: 'axiom-5' });
    render({ session, view: viewOf(r), toolState: axiom5() });
    settle(r, r.defaultView);
    const map = (await until(() => out.current!.tools.picking, 'the picking')).map;
    const standing = planeOfPoint(map, [0.625, 0.5]);
    const table = planeOfPoint(map, TABLE_POINT);
    await until(() => out.current!.tools.picking?.index(standing), 'the standing plane');
    // The point to move: the folded quarter's corner, on the standing plane, where the table's corner is.
    const first = hitOn('crease-pattern', { x: 1, y: 0 }, axiom5())!.pick!;
    expect(first).toMatchObject({ kind: 'point', sheet: [1, 0], placed: { plane: standing } });
    const one = axiom5([first]);
    render({ session, view: viewOf(r), toolState: one });
    expect(out.current!.tools.picks.planes).toEqual([standing, table]);
    // The hinge's end is both planes' paper, drawn at one place on the crease pattern: each plane offers it, the
    // first pick's keeps it, and the first pick stays as it is.
    const tableFrom = foldPlacedOpenPlanes(map, [first])!.find(
      ({ plane }) => plane === table
    )!.from;
    const tableIndex = await until(
      () => out.current!.tools.picking?.index(table, tableFrom),
      'the table as the first pick saw it'
    );
    const standingIndex = out.current!.tools.picking!.index(standing, first.placed)!;
    const hingeEnd = { x: 0.5, y: 1 };
    expect(resolveFoldPick(tableIndex, 'crease-pattern', hingeEnd, RADII, POINTS)).toMatchObject({
      sheet: [0.5, 1],
    });
    expect(resolveFoldPick(standingIndex, 'crease-pattern', hingeEnd, RADII, POINTS)).toMatchObject(
      { sheet: [0.5, 1] }
    );
    const tie = hitOn('crease-pattern', hingeEnd, one)!;
    expect(tie.pick).toMatchObject({ kind: 'point', sheet: [0.5, 1], placed: { plane: standing } });
    expect(tie.retaken).toBeUndefined();
    // Axiom 5's line, after the pivot: the table touches both points, so it is open; its far edge is offered there,
    // and taken, the points are taken again on the table's paper — the corner at its own point (½, 0).
    const two = axiom5([first, tie.pick!]);
    render({ session, view: viewOf(r), toolState: two });
    expect(out.current!.tools.picks.planes).toEqual([standing, table]);
    const LINES = { snap: 'crease-required', edges: true, free: false } as const;
    const edge = hitOn('crease-pattern', { x: 0, y: 0.5 }, two, LINES)!;
    expect(edge.pick).toMatchObject({ kind: 'segment', placed: { plane: table } });
    expect(edge.retaken).toHaveLength(2);
    expect(edge.retaken![0]).toMatchObject({
      kind: 'point',
      sheet: [0.5, 0],
      placed: { plane: table },
    });
    expect(edge.retaken![1]).toMatchObject({
      kind: 'point',
      sheet: [0.5, 1],
      placed: { plane: table },
    });
  });

  it('picks the layers under a click on a refused crease’s flap in Existing crease mode, never a crease in its place', async () => {
    const r = await raised([FOLD_QUARTER], RAISE_FOLDED);
    const depth = vi.fn(() => Promise.resolve({ status: 'stale' as const }));
    const session = {
      ...sessionOver(r, { marks: [], analyses: 0 }),
      cursor: { status: 'ok', state: { generation: 1, id: r.state } },
      cursorId: null,
      readOnly: false,
      withCursor: depth,
    } as unknown as FoldSessionSurface;
    const foldTools = createFoldTools({ ...FOLD_TOOL_INITIAL, tool: 'valley', lineMode: 'crease' });
    const view = viewOf(r);
    const shown: MutableRefObject<VerbsMounted | null> = { current: null };
    const mount = (preview: FoldToolPreview) =>
      act(() =>
        root?.render(
          <VerbsHarness
            session={session}
            view={view}
            tools={foldTools}
            preview={preview}
            outRef={shown}
          />
        )
      );
    mount(located(null));
    act(() =>
      shown.current?.placed.onSettled({
        ...r.drawnAt(r.defaultView),
        scene: r.scene,
        built: r.built,
      })
    );
    const picking = await until(() => shown.current?.placed.picking, 'the picking');
    const standing = planeOfPoint(picking.map, [0.625, 0.5]);
    const index = await until(
      () => shown.current?.placed.picking?.index(standing),
      'the standing plane'
    );
    // The quarter's crease, folded flat on the standing half, picked on the crease pattern: located, and refused.
    const at = { x: 0.75, y: 0.5 };
    const crease = resolveFoldPick(index, 'crease-pattern', at, RADII, {
      snap: 'crease-required',
      edges: false,
      free: false,
    });
    if (crease?.kind !== 'segment') throw new Error('no crease');
    act(() =>
      foldTools.pick(foldPlacedStamped(picking.map, 'crease-pattern', at, crease, standing))
    );
    const picks = foldTools.store.getState().picks;
    expect(picks).toHaveLength(1);
    mount(located(HELD_PAPER));
    await until(() => shown.current?.placed.toolView.index, 'the fold’s plane');
    // The quarter, the paper that crease moves, off every crease. A first click there takes the hinge the half
    // it lies on stands on (`foldFlapHinge`), another crease than the refused one — never in the refused one's place.
    const quarter = { x: 0.875, y: 0.5 };
    expect(foldFlapHinge(r.scene, index, 'crease-pattern', quarter)).toMatchObject({
      kind: 'segment',
      sheet: [
        [0.5, 0],
        [0.5, 1],
      ],
    });
    expect(shown.current!.verbs.hitTest('crease-pattern', quarter, RADII)?.pick ?? null).toBeNull();
    // On the folded pane, a click on the quarter picks the layers there.
    const flap = shown.current!.placed.picking!.map.sheet([0.875, 0.5])!;
    const hit = shown.current!.verbs.hitTest('folded', flap, RADII);
    expect(hit).not.toBeNull();
    expect(hit?.pick ?? null).toBeNull();
    act(() => shown.current!.verbs.pick(hit));
    expect(depth).toHaveBeenCalledTimes(1);
    expect(foldTools.store.getState().picks).toEqual(picks);
  });

  it('lays what a fold on a standing flap of two layers moves on the mesh, cut at its line, the same at every frame the camera settles on', async () => {
    const r = await raised([FOLD_UP], RAISE_STACK);
    const asked: Asked = { marks: [], analyses: 0 };
    const session = sessionOver(r, asked);
    render({ session, view: viewOf(r), toolState: tools() });
    settle(r, r.defaultView);
    const map = (await until(() => out.current!.tools.picking, 'the picking')).map;
    const standing = planeOfPoint(map, [0.75, 0.75]);
    await until(() => out.current!.tools.picking?.index(standing), 'the standing plane');
    const first = clickOn([0.9, 0.8]);
    // A valley along x = 0.8 across the standing flap, its far part moving: the engine's own analysis on the 3D state.
    const op: FoldPlainOp = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0.8, 0.5],
          [0.8, 1],
        ],
      },
      moving: [0.9, 0.75],
      seed: { scope: 'all' },
      landing: { kind: 'outer' },
      on: [0.9, 0.75],
    };
    const analysed = r.e.calls.analyse(r.state, op);
    if (analysed.status !== 'ok') throw new Error(`refused: ${JSON.stringify(analysed)}`);
    render({ session, view: viewOf(r), toolState: tools([first]), analysis: analysed.analysis });
    const index = out.current!.tools.toolView.index!;
    // The index's plane frame is the analysis's: the line the clip is made from is read in it.
    expect(index.placed?.plane).toBe(analysed.spatial?.plane);
    expect(index.placed?.frame).toEqual(analysed.spatial?.frame);
    const fills = out.current!.overlays.faceFills!;
    const render3d = r.scene.spatial.render;
    const movingFaces = analysed.analysis.moving.map((id) => r.scene.spatial.face_ids.indexOf(id));
    const clipped = fills.find((fill) => fill.clip);
    expect(clipped).toBeDefined();
    expect(new Set(clipped!.faces)).toEqual(
      new Set(movingFaces.filter((face) => map.planeOf(face) === standing))
    );
    // At rest, every corner of the plane's faces lies on the clip's side the line puts it on, read in the plane's frame.
    const [nx, ny, nz, w] = clipped!.clip!;
    const { line, side } = analysed.analysis;
    const sign = side === 'positive' ? 1 : -1;
    const frame = analysed.spatial!.frame;
    const positions = r.built.mesh.positions;
    const material = render3d.material!;
    let checked = 0;
    for (const face of map.planeFaces(standing)) {
      for (const v of material.faces[face]!) {
        const at = [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!] as const;
        const model = kernelToModel(r.built.kernel, [
          at[0] + r.built.centroid[0],
          -at[2] + r.built.centroid[1],
          at[1] + r.built.centroid[2],
        ]);
        const planar = inPlaneFrame(frame, model);
        const flat = sign * (line.n[0] * planar.x + line.n[1] * planar.y - line.d);
        const cut = nx * at[0] + ny * at[1] + nz * at[2] + w;
        if (Math.abs(flat) > 1e-6) {
          expect(Math.sign(cut)).toBe(Math.sign(flat));
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(4);
    // Turned to another view: the picks' map is rebuilt there, the fills on the mesh are the same.
    settle(r, lookingFrom([1, 0.4, 0.6]));
    await until(
      () => out.current!.tools.picking?.map !== map && out.current!.tools.picking,
      'the turned frame'
    );
    expect(out.current!.overlays.faceFills).toEqual(fills);
  });

  it('lays the located line on the paper as the frame drew it, face by face, where a spread moved it off the plane at rest', async () => {
    const r = await raised([FOLD_UP], RAISE_STACK);
    const asked: Asked = { marks: [], analyses: 0 };
    const session = sessionOver(r, asked);
    render({ session, view: viewOf(r), toolState: tools() });
    // The paper drawn off the plane at rest, as a spread draws its layers: moved along the standing flap's normal.
    const restMap = r.mapAt(r.defaultView);
    const standing = planeOfPoint(restMap, [0.75, 0.75]);
    const material = r.scene.spatial.render.material!;
    const rest = r.built.mesh.positions;
    const [p, q, s] = material.faces[restMap.planeFaces(standing)[0]!]!.slice(0, 3).map((v) => [
      rest[3 * v]!,
      rest[3 * v + 1]!,
      rest[3 * v + 2]!,
    ]);
    const u = [q![0]! - p![0]!, q![1]! - p![1]!, q![2]! - p![2]!];
    const v = [s![0]! - p![0]!, s![1]! - p![1]!, s![2]! - p![2]!];
    const normal = [
      u[1]! * v[2]! - u[2]! * v[1]!,
      u[2]! * v[0]! - u[0]! * v[2]!,
      u[0]! * v[1]! - u[1]! * v[0]!,
    ];
    const length = Math.hypot(...normal);
    const shift = normal.map((n) => (0.12 * r.built.mesh.radius * n) / length);
    const spread = {
      ...r.built.mesh,
      positions: Float32Array.from(rest, (value, i) => value + shift[i % 3]!),
    };
    act(() =>
      out.current?.tools.onSettled({
        ...r.drawnAt(r.defaultView),
        mesh: spread,
        scene: r.scene,
        built: r.built,
      })
    );
    const map = (await until(() => out.current!.tools.picking, 'the picking')).map;
    await until(() => out.current!.tools.picking?.index(standing), 'the standing plane');
    const first = clickOn([0.9, 0.8]);
    // A valley along x = 0.8 across the standing flap's two layers, located.
    const op: FoldPlainOp = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0.8, 0.5],
          [0.8, 1],
        ],
      },
      moving: [0.9, 0.75],
      seed: { scope: 'all' },
      landing: { kind: 'outer' },
      on: [0.9, 0.75],
    };
    const analysed = r.e.calls.analyse(r.state, op);
    if (analysed.status !== 'ok') throw new Error(`refused: ${JSON.stringify(analysed)}`);
    const line = analysed.analysis.line;
    const build: FoldStepBuild = {
      status: 'built',
      op,
      sceneLine: line,
      movingSign: 1,
      via: 'free',
      scope: 'all',
    };
    render({
      session,
      view: viewOf(r),
      toolState: tools([first]),
      analysis: analysed.analysis,
      build,
    });
    const index = out.current!.tools.toolView.index!;
    const located = out.current!.overlays.located!;
    // Face by face: a piece across each cell of the plane the line crosses, each where the frame drew its face.
    expect(located).toEqual(foldPlacedLocatedLines(index, map, line));
    expect(located.length).toBeGreaterThan(0);
    // On the paper drawn there: under each piece's middle, the standing flap's paper, at the line's place on the sheet.
    const middle = ([a, b]: readonly [Point, Point]): Point => ({
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    });
    for (const piece of located) {
      const paper = map.paperAt(middle(piece));
      expect(paper?.plane).toBe(standing);
      expect(paper!.sheet[0]).toBeCloseTo(0.8, 4);
    }
    // Across the plane at rest, the line would stand off that paper, by what the spread moved it.
    const atRest = foldPlacedLocatedLine(index, line)!;
    const away = (point: Point, [a, b]: readonly [Point, Point]) =>
      Math.abs((b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x)) /
      Math.hypot(b.x - a.x, b.y - a.y);
    expect(Math.min(...located.map((piece) => away(middle(atRest), piece)))).toBeGreaterThan(0.01);
  });
});
