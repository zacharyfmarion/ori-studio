import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleMenuAction } from '../../commands/menuActions';
import { collapseAction } from '../../diagram/fold/foldStepMarkPlan';
import i18n from '../../i18n';
import type { Point } from '../../lib/geometry';
import { useLayoutStore } from '../../store/layoutStore';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { initialFoldReaderState } from '../document/foldReaderState';
import { createFoldSequence, type FoldOp, type SheetPoint } from '../document/foldSequenceDocument';
import { TINT } from '../../cp-workspace/renderer/fillTint';
import type { Rgba } from '../../cp-workspace/renderer/types';
import { isPlacedFoldScene, type FoldScene } from '../engine/foldEngineWire';
import { flatScene } from '../engine/foldFlatScenes.fixtures';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import { settle } from '../session/foldSession.fixtures';
import { sameFoldState, selectFoldCursorNode } from '../session/foldSessionState';
import { FOLD_STEP_SUMMARY_QUERY } from '../session/foldStateQueries';
import { foldCreaseDiff } from '../sequence/foldStepDiff';
import { creaseDiffLines } from '../stepWords';
import { FOLD_TOOL_INITIAL, foldTools } from '../tools/foldToolState';
import { foldPickIndex, sheetToScene, type FoldPaneId } from './foldPicking';
import {
  clickPane,
  commitPreviewed,
  FOLD_FLOW_AVAILABLE,
  FOLD_FLOW_RADII,
  foldFlowBridge,
  FoldFlowCanvas,
  FoldFlowPickingWorker,
  FoldFlowViewedCanvas,
  type FoldFlowPlacedSeenRef,
  type FoldFlowSeenRef,
} from './foldToolFlow.fixtures';
import type { Vec3 } from './placed/foldPlacedCamera';
import { foldSettledAt, lookingFrom } from './placed/foldPlacedPicks.fixtures';
import type { FoldCanvasInks } from './useFoldCanvasInks';
import type { FoldStateView } from './useFoldStateView';

/**
 * Collapse drawing new creases over the real engine
 * (`implementation-plans/fold-collapse-new-creases.md`): each click through
 * the canvas's own hit test and pick, on either pane, the engine collapsing
 * what is drawn, and the step it lands committed as Enter commits it. Undo
 * and Redo through the Edit menu's own arm, and Escape through the canvas's.
 *
 * Skipped when the bridge has not been built.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let session: FoldSession;
// The app's one session is this test's: Collapse asks it for the step on screen's own scene.
vi.mock('../../store/workspaceStore/foldSession', async (original) => ({
  ...(await original<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => session,
}));
/** The steps `fold step added` counted, by their details: enums and buckets alone. */
const stepsAdded = vi.hoisted(() => [] as unknown[][]);
vi.mock('../../analytics', async (original) => ({
  ...(await original<typeof import('../../analytics')>()),
  trackFoldStepAdded: (...args: unknown[]) => {
    stepsAdded.push(args);
  },
}));
/** Errors a hook caught and reported rather than threw: none is expected. */
const reported = vi.hoisted(() => [] as string[]);
vi.mock('../../monitoring', async (original) => ({
  ...(await original<typeof import('../../monitoring')>()),
  reportError: (error: unknown, context?: { surface?: string }) => {
    reported.push(
      `${context?.surface ?? ''}: ${error instanceof Error ? error.message : JSON.stringify(error)}`
    );
  },
}));
let host: HTMLDivElement;
let root: Root;
const snapshot = () => session.store.getState();
const cursor = () => selectFoldCursorNode(snapshot());
const held = () => foldTools().store.getState();

/** A valley fold of everything on `moving`'s side of the vertical line x = `x`. */
const valleyAt = (x: number, movingX: number): FoldOp => ({
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [x, 0],
      [x, 1],
    ],
  },
  moving: [movingX, 0.5],
  seed: { scope: 'all' },
});
/** The right half folded over onto the left: the left half where it lay, the right half over it, its back up. */
const BOOK = [valleyAt(0.5, 0.9)];
/** The square precreased along y = ½ through every layer. */
const ACROSS: FoldOp = {
  kind: 'precrease',
  direction: 'valley',
  line: {
    via: 'free',
    through: [
      [0, 0.5],
      [1, 0.5],
    ],
  },
  moving: [0.5, 0.75],
  seed: { scope: 'all' },
};
/**
 * A letter fold: the right third over the middle, then the left third over
 * both. Top to bottom: the left third, back up; the right third, back up;
 * the middle third, front up — a flap of three layers, joined at its long
 * folded edges.
 */
const LETTER = [valleyAt(2 / 3, 0.9), valleyAt(1 / 3, 0.1)];

/** A flap from the left over the middle, then one from the right over the first one's end. */
const FLAPS = [valleyAt(0.375, 0.1), valleyAt(0.75, 0.9)];

/** The stack of `scene`'s tallest cell, top to bottom, each face named by the strip of `FLAPS`' sheet it is. */
function tallestStack(scene: FoldScene): string[] {
  const stacked = scene.subfaces.map((cell) => cell.faces_top_to_bottom);
  const tallest = stacked.reduce((a, b) => (b.length > a.length ? b : a), []);
  return tallest.map((face) => {
    const corners = scene.faces[face]!.points.map((vertex) => scene.sheet_points[vertex]!);
    const x = corners.reduce((sum, corner) => sum + corner.x, 0) / corners.length;
    return x < 0.375 ? 'left' : x < 0.75 ? 'middle' : 'right';
  });
}

/** Waits, in real time, for the session, the engine and the hooks until `ready` holds. */
async function until<T>(ready: () => T | null | undefined | false, what: string): Promise<T> {
  const end = Date.now() + 15_000;
  for (;;) {
    const value = ready();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await act(async () => {
      await new Promise((done) => setTimeout(done, 5));
      await settle(2);
    });
  }
}

/** `ops` folded from the blank square, the last one on screen. */
async function folded(ops: readonly FoldOp[]): Promise<void> {
  const document = createFoldSequence({ shape: { kind: 'square' }, startSide: 'front' });
  useWorkspaceStore
    .getState()
    .installFoldSequences([{ document, readOnlyRaw: null }], initialFoldReaderState(document.id));
  await until(() => cursor().status === 'ok', 'the sheet');
  for (const op of ops) {
    expect(await session.commitStep(op)).toMatchObject({ status: 'committed' });
    await settle();
  }
  await until(() => cursor().status === 'ok', 'the folds');
}

/** The step on screen as the panes show it: its scene, and what is picked on it. */
async function onScreen(): Promise<{ scene: FoldScene; view: FoldStateView }> {
  const scene = await session.withCursor((engine, at) => engine.scene(at));
  const landmarks = await session.withCursor((engine, at) => engine.landmarks(at, []));
  if (scene.status !== 'answered' || landmarks.status !== 'answered') throw new Error('no scene');
  const flat = flatScene(scene.value);
  const view = { index: foldPickIndex(flat, landmarks.value, []), scene: flat } as FoldStateView;
  return { scene: flat, view };
}

/** The canvas's tool pipeline over the step on screen, and Collapse taken up on it. */
async function collapseOn(
  view: FoldStateView,
  mode: 'existing' | 'new',
  throughAll: boolean
): Promise<FoldFlowSeenRef> {
  const seen: FoldFlowSeenRef = { current: null };
  await act(async () => {
    root.render(
      <FoldFlowCanvas session={session} tools={foldTools()} view={view} seenRef={seen} />
    );
    await settle();
  });
  // After the canvas is up: it starts the tools over for the step on screen as it mounts.
  act(() => {
    foldTools().selectTool('collapse');
    foldTools().setCollapseMode(mode);
    foldTools().setCollapseThroughAll(throughAll);
  });
  // Its pieces are indexed once the step on screen's own scene is in, as a click finds them.
  await until(() => seen.current?.preview.creaseCollapse?.index, 'the pieces Collapse can set');
  return seen;
}

/** A line drawn by its two ends, a click each, on one pane. */
async function draw(seen: FoldFlowSeenRef, from: Point, to: Point, pane: FoldPaneId = 'folded') {
  await clickPane(seen, from, pane);
  expect(held().collapseStart, 'the first click places a start').not.toBeNull();
  await clickPane(seen, to, pane);
}

/** Where the folded pane shows a sheet point, and a point `t` of the way on from `p` to `q` there. */
function onFolded(scene: FoldScene) {
  const at = (sheet: SheetPoint): Point => {
    const point = sheetToScene(scene, sheet);
    if (!point) throw new Error(`no paper at ${sheet.join(', ')}`);
    return point;
  };
  const past = (p: Point, q: Point, t: number): Point => ({
    x: p.x + (q.x - p.x) * t,
    y: p.y + (q.y - p.y) * t,
  });
  return { at, past };
}

/** The step on screen as the Step pane words what it changed, and the state it lands. */
async function stepRead(): Promise<{ words: string[]; child: FoldScene }> {
  const summarised = await session.withCursor(FOLD_STEP_SUMMARY_QUERY);
  const landed = await session.withCursor((engine, at) => engine.scene(at));
  if (summarised.status !== 'answered' || landed.status !== 'answered')
    throw new Error('no step on screen');
  const child = flatScene(landed.value);
  const summary = summarised.value.summary;
  const diff = summary
    ? foldCreaseDiff(summary, new Map(child.creases.map((crease) => [crease.id, crease])))
    : null;
  return { words: diff ? creaseDiffLines(i18n.t.bind(i18n), diff) : [], child };
}

/** Collapse's answer, once the engine has given one for what is held now: never a failure. */
const answered = (seen: FoldFlowSeenRef) => {
  const collapse = seen.current?.preview.creaseCollapse;
  if (collapse?.view.status === 'failed') throw new Error(`failed: ${reported.join('; ')}`);
  return collapse && collapse.view.status !== 'working' && collapse.view.status !== 'empty'
    ? collapse
    : null;
};

/** The Collapse previewed as landed, its step on screen in the preview. */
const landedPreview = (seen: FoldFlowSeenRef) =>
  until(() => {
    const preview = seen.current?.preview;
    return (
      preview?.creaseCollapse?.view.status === 'landed' &&
      preview.landed &&
      !preview.landing &&
      preview
    );
  }, 'the Collapse landing');

const rounded = (n: number) => Math.round(n * 1e9) / 1e9 + 0;
/** Creases or lines whatever their order and the way each runs, to a billionth. */
const plain = (creases: readonly { a: SheetPoint; b: SheetPoint; to: string }[] | undefined) =>
  (creases ?? [])
    .map(({ a, b, to }) => {
      const [p, q] = [a, b]
        .map(([x, y]) => [rounded(x), rounded(y)] as const)
        .sort((m, n) => m[0] - n[0] || m[1] - n[1]);
      return { a: p, b: q, to };
    })
    .sort((m, n) => m.a[0] - n.a[0] || m.a[1] - n.a[1]);

/** The book in quarters: a valley on the left half, a mountain on the right half, as the sheet's front reads them. */
const QUARTERS = [
  { a: [0, 0.5], b: [0.5, 0.5], to: 'valley' },
  { a: [0.5, 0.5], b: [1, 0.5], to: 'mountain' },
];

/** An eye above the table, off the folded edge's side: it sees both halves of the 3D preview. */
const EYE: Vec3 = [-0.8, -0.7, 1.2];
/** A face picked, as every surface picks one: the paper held still. */
const FACE_PICK: Rgba = [0.65, 0.55, 0.98, 1];
const INK: Rgba = [0.5, 0.5, 0.5, 1];
/** The canvas's inks, each its own so a fill or a marker says which it is. */
const INKS: FoldCanvasInks = {
  accent: [0.2, 0.5, 0.9, 0.8],
  danger: [1, 0.5, 0, 1],
  facePick: FACE_PICK,
  overlay: { accent: INK, mark: INK, outline: INK, selection: INK },
  ground: '#000000',
  creases: { mountain: [1, 0, 0, 1], valley: [0, 0, 1, 1], open: [0, 1, 1, 1] },
  diagnostics: {
    danger: [0.9, 0.1, 0.2, 1],
    warning: [0.9, 0.6, 0.1, 1],
    mountain: [1, 0.25, 0.25, 1],
    valley: [0.25, 0.5, 1, 1],
    neutral: [0.5, 0.5, 0.55, 1],
    unknown: [1, 0, 0.5, 1],
    info: [0.5, 0.7, 0.9, 1],
  },
};

/** How far `p` lies from the segment `a`–`b`. */
function offSegment(p: Point, [a, b]: readonly [Point, Point]): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** Every cell of a landed figure stacks `layers` faces. */
function stacks(scene: FoldScene, layers: number): boolean {
  return scene.subfaces.every((cell) => cell.faces_top_to_bottom.length === layers);
}

// Each case waits on the engine several times over, and Collapse waits a moment after each click before it asks.
describe.skipIf(!FOLD_FLOW_AVAILABLE)(
  'Collapse drawing new creases, over the real engine',
  { timeout: 30_000 },
  () => {
    beforeEach(async () => {
      useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
      // Collapse's clicks reach the tools' one store, as on the app's canvas.
      foldTools().store.setState(FOLD_TOOL_INITIAL, true);
      session = createFoldSession({
        document: foldSessionDocumentSource(useWorkspaceStore),
        runtime: await foldFlowBridge(),
      });
      session.retain();
      await settle();
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
      reported.length = 0;
      stepsAdded.length = 0;
    });

    afterEach(() => {
      act(() => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
      session.dispose();
      foldTools().store.setState(FOLD_TOOL_INITIAL, true);
      useLayoutStore.setState(useLayoutStore.getInitialState(), true);
      expect(reported).toEqual([]);
    });

    it('folds the book in quarters with a valley drawn across it through all layers, and commits it', async () => {
      await folded(BOOK);
      const { scene, view } = await onScreen();
      const seen = await collapseOn(view, 'new', true);
      const { at, past } = onFolded(scene);
      // From off the paper past the raw edges, across the folded figure, to off it past the fold.
      const edge = at([0, 0.5]);
      const fold = at([0.5, 0.5]);
      await draw(seen, past(fold, edge, 1.2), past(edge, fold, 1.2));
      expect(plain(held().collapseLines)).toEqual(QUARTERS);
      expect(held().collapseUse).toEqual({ throughAll: true, folded: true, creasePattern: false });

      const preview = await landedPreview(seen);
      // The sheet in quarters: four faces, stacked four deep everywhere.
      expect(preview.landed!.summary.faces).toBe(4);
      expect(stacks(preview.landed!.scene as FoldScene, 4)).toBe(true);
      const { op } = await commitPreviewed(session, seen);
      if (op.kind !== 'collapse') throw new Error(`committed ${op.kind}`);
      expect(op.creases).toEqual([]);
      expect(plain(op.newCreases)).toEqual(QUARTERS);
      expect(op.newMarks).toBeUndefined();
      // A Collapse is one step: committed, it is put down, and what it held let go.
      expect(held()).toMatchObject({ collapseLines: [], collapseStart: null });
      expect(held().tool).not.toBe('collapse');

      // The Step pane words the step from the engine's summary of it: the creases it adds.
      const { words, child } = await stepRead();
      expect(words).toEqual(['Adds 2 creases (1 M, 1 V)']);
      // The Diagram draws the creases it folds on the picture it folds from, where they are seen:
      // the valley drawn across the top layer, the left half's under it hidden.
      const spans = collapseAction(scene, child)?.spans.map(({ from, to, direction, hidden }) => ({
        from: [rounded(from.x), rounded(from.y)],
        to: [rounded(to.x), rounded(to.y)],
        direction,
        hidden,
      }));
      expect(spans).toEqual([
        { from: [0.5, 0.5], to: [0, 0.5], direction: 'valley', hidden: false },
      ]);
    });

    it('folds the flat sheet in half along a valley drawn across it, Existing chosen but with nothing to set', async () => {
      await folded([]);
      const { scene, view } = await onScreen();
      // Existing is the mode chosen; the sheet has no crease for it, so the clicks are New's.
      const seen = await collapseOn(view, 'existing', false);
      expect(seen.current!.preview.creaseCollapse!.view).toMatchObject({
        mode: 'new',
        creased: false,
      });
      expect(held().collapseMode).toBe('existing');
      const { at, past } = onFolded(scene);
      const bottom = at([0.5, 0]);
      const top = at([0.5, 1]);
      await draw(seen, past(top, bottom, 1.2), past(bottom, top, 1.2));
      const HALF = [{ a: [0.5, 0], b: [0.5, 1], to: 'valley' }];
      expect(plain(held().collapseLines)).toEqual(HALF);

      const preview = await landedPreview(seen);
      // The sheet in half: two faces, stacked two deep everywhere.
      expect(preview.landed!.summary.faces).toBe(2);
      expect(stacks(preview.landed!.scene as FoldScene, 2)).toBe(true);
      const { op } = await commitPreviewed(session, seen);
      if (op.kind !== 'collapse') throw new Error(`committed ${op.kind}`);
      expect(op.creases).toEqual([]);
      expect(plain(op.newCreases)).toEqual(HALF);
      // The step is the sequence's first, and the mode chosen is kept for the next Collapse.
      expect(useWorkspaceStore.getState().foldSequences[0]?.document.steps).toHaveLength(1);
      expect(held().collapseMode).toBe('existing');
    });

    it('opens the book’s far half to 90° with a line drawn across it at that angle: it lands in 3D and commits with its angle', async () => {
      await folded(BOOK);
      const { scene, view } = await onScreen();
      const seen = await collapseOn(view, 'new', true);
      // The angle in hand (`implementation-plans/fold-collapse-fold-angles.md`): every line drawn takes it.
      act(() => seen.current!.preview.creaseCollapse!.verbs.setAngle(90));
      expect(held().collapseAngle).toBe(90);
      const { at, past } = onFolded(scene);
      const edge = at([0, 0.5]);
      const fold = at([0.5, 0.5]);
      await draw(seen, past(fold, edge, 1.2), past(edge, fold, 1.2));
      expect(plain(held().collapseLines)).toEqual(QUARTERS);
      expect(held().collapseLines.map(({ angle }) => angle)).toEqual([90, 90]);

      // In 3D: one half of the doubled paper on the table, the other standing, one order. The
      // folded pane shows the step landed (`useFoldStateView`); no flat landing is previewed.
      const preview = await until(() => {
        const shown = seen.current?.preview;
        return shown?.creaseCollapse?.view.status === 'landed' && !shown.landing && shown;
      }, 'the Collapse landing');
      const pending = snapshot().pending;
      expect(pending.status === 'landed' && pending.summary.spatial).toBe(true);
      expect(preview.landed).toBeNull();
      expect(preview.creaseCollapse!.view).toMatchObject({ spatial: true, orders: 1 });
      const { op } = await commitPreviewed(session, seen);
      if (op.kind !== 'collapse') throw new Error(`committed ${op.kind}`);
      expect(plain(op.newCreases)).toEqual(QUARTERS);
      expect(op.newCreases?.map(({ angle }) => angle)).toEqual([90, 90]);
      // Counted by how many of its folds stop short of flat, never the angle.
      expect(stepsAdded.at(-1)).toEqual([
        'collapse',
        { collapse: expect.objectContaining({ newCreases: 2, openCreases: 2 }) },
        'append',
      ]);
      // Committed, it is put down with its angle back at flat (D3), and its step lands in 3D.
      expect(held()).toMatchObject({ collapseLines: [], collapseAngle: 180 });
      expect(cursor().summary?.spatial).toBe(true);
    });

    it('on its 3D preview picks and lights a crease where the folded pane draws it, lights the paper the pin picks on the model, keeps that preview on the panes while a click asks again, and goes back to the flat step with its markers once refused', async () => {
      await folded(BOOK);
      const { scene } = await onScreen();
      const onStep = cursor().state!;
      // One canvas throughout, over the app's own state view as `FoldCanvas` paints from it: the
      // step on screen, then the Collapse previewed, flat or 3D. The tools are not started over.
      vi.stubGlobal('Worker', FoldFlowPickingWorker);
      const seen: FoldFlowPlacedSeenRef = { current: null };
      const views: FoldStateView[] = [];
      await act(async () => {
        root.render(
          <FoldFlowViewedCanvas
            session={session}
            tools={foldTools()}
            seenRef={seen}
            views={views}
            inks={INKS}
          />
        );
        await settle();
      });
      act(() => {
        foldTools().selectTool('collapse');
        foldTools().setCollapseMode('new');
        foldTools().setCollapseThroughAll(true);
      });
      await until(() => seen.current?.preview.creaseCollapse?.index, 'the pieces Collapse can set');
      act(() => seen.current!.preview.creaseCollapse!.verbs.setAngle(90));
      const { at, past } = onFolded(scene);
      const edge = at([0, 0.5]);
      const fold = at([0.5, 0.5]);
      await draw(seen, past(fold, edge, 1.2), past(edge, fold, 1.2));
      // The state view shows the Collapse landed in 3D: its picture, with its frame settled from above.
      const shown = await until(() => {
        const view = views.at(-1);
        return (
          seen.current?.preview.creaseCollapse?.view.status === 'landed' &&
          view?.placed &&
          view.placedScene &&
          view
        );
      }, 'the Collapse landing in 3D');
      const placedScene = shown.placedScene!;
      expect(isPlacedFoldScene(placedScene)).toBe(true);
      await act(async () => {
        seen.current!.placed.onSettled(foldSettledAt(placedScene, lookingFrom(EYE)));
        await settle();
      });
      const map = await until(
        () => seen.current?.preview.creaseCollapse?.placed?.map,
        'the 3D picture read'
      );
      // The book's fold on the half the eye sees: one half of the doubled paper stands, and from
      // here it hides the other's stretch of fold. Which half holds still is the engine's to say.
      const seenOn = (p: SheetPoint) => map.facesAt(p).find((face) => map.visibleOn(face, p));
      const y = [0.25, 0.75].find((half) => seenOn([0.5, half]) !== undefined);
      if (y === undefined) throw new Error('no stretch of the fold in sight');
      const plane = map.planeOf(seenOn([0.5, y])!);
      const [lo, hi] = y < 0.5 ? [0, 0.5] : [0.5, 1];
      const pieces = seen.current!.preview.creaseCollapse!.index!.pieces;
      // The book's fold from `from` to `to` up the sheet, as the line drawn across it cuts it.
      const ofFold = (from: number, to: number) =>
        pieces.findIndex(
          ({ sheet: [a, b] }) =>
            rounded(a[0]) === 0.5 &&
            rounded(b[0]) === 0.5 &&
            rounded(Math.min(a[1], b[1])) === from &&
            rounded(Math.max(a[1], b[1])) === to
        );
      const bookFold = ofFold(lo, hi);
      const otherFold = y < 0.5 ? ofFold(0.5, 1) : ofFold(0, 0.5);
      expect(bookFold).toBeGreaterThanOrEqual(0);
      expect(otherFold).toBeGreaterThanOrEqual(0);
      const drawn: [Point, Point] = [
        map.sheetIn(plane, [0.5, lo])!,
        map.sheetIn(plane, [0.5, hi])!,
      ];

      // Existing mode: the pointer on the fold where the pane draws it takes it, on its plane, lit there.
      act(() => foldTools().setCollapseMode('existing'));
      const onFold = map.sheetIn(plane, [0.5, y])!;
      const hit = await until(() => {
        const found = seen.current?.verbs.hitTest('folded', onFold, FOLD_FLOW_RADII);
        return found?.collapse ? found : null;
      }, 'a crease on the 3D picture');
      expect(hit.collapse!.piece).toBe(bookFold);
      expect(hit.pick?.placed?.plane).toBe(plane);
      expect(hit.collapse!.lit.length).toBeGreaterThan(0);
      for (const [a, b] of hit.collapse!.lit)
        expect(Math.max(offSegment(a, drawn), offSegment(b, drawn))).toBeLessThan(1e-6);
      // Where paper in front hides the other stretch, the pointer finds that paper, not the fold behind it.
      const [otherFace] = map.facesAt([0.5, 1 - y]);
      expect(otherFace, 'the other stretch of the fold, on paper').toBeDefined();
      expect(seenOn([0.5, 1 - y]), 'hidden from the eye').toBeUndefined();
      const behind = map.sheetIn(map.planeOf(otherFace!), [0.5, 1 - y])!;
      const front = map.paperAt(behind);
      expect(front, 'paper in front of it').not.toBeNull();
      expect(front!.plane, 'on another plane').not.toBe(map.planeOf(otherFace!));
      const found = seen.current!.verbs.hitTest('folded', behind, FOLD_FLOW_RADII);
      expect(found).not.toBeNull();
      expect(found!.collapse?.piece).not.toBe(otherFold);

      // The pin pressed: the paper under the pointer on the model, the piece held picked and that one lit.
      act(() => seen.current!.preview.creaseCollapse!.verbs.setPinning(true));
      // There too it is the paper in front that the pin reads, not the stretch behind it.
      const pinnedFront = await until(
        () => seen.current?.verbs.hitTest('folded', behind, FOLD_FLOW_RADII)?.collapseHold,
        'the paper in front under the pin'
      );
      expect(pinnedFront.sheet[0]).toBeCloseTo(front!.sheet[0], 6);
      expect(pinnedFront.sheet[1]).toBeCloseTo(front!.sheet[1], 6);
      // Either layer of that half, whichever faces the eye there.
      const layers: SheetPoint[] = [
        [0.25, y],
        [0.75, y],
      ];
      const corner = layers.find((p) => seenOn(p) !== undefined);
      if (!corner) throw new Error('no paper in sight');
      const onPaper = map.sheetIn(plane, corner)!;
      const pinned = await until(() => {
        const found = seen.current?.verbs.hitTest('folded', onPaper, FOLD_FLOW_RADII);
        return typeof found?.collapseHold?.piece === 'number' ? found : null;
      }, 'the paper under the pin');
      act(() => seen.current!.collapseMarks.onFoldedHover(pinned));
      const heldPlaced = seen.current!.preview.creaseCollapse!.heldPlaced!;
      const under = pinned.collapseHold!.piece!;
      const ink = [FACE_PICK[0], FACE_PICK[1], FACE_PICK[2]];
      const pinLit = (seen.current!.faceFills ?? []).filter(({ color }) =>
        color.every((c, k) => c === ink[k])
      );
      expect(pinLit).toEqual([
        { faces: heldPlaced.faces[heldPlaced.held], color: ink, mix: TINT.picked },
        ...(under === heldPlaced.held
          ? []
          : [{ faces: heldPlaced.faces[under], color: ink, mix: TINT.hover }]),
      ]);
      // On the crease pattern the pieces as ever; nothing drawn flat over the model.
      expect(seen.current!.collapseMarks.regions!['crease-pattern']).toBeDefined();
      expect(seen.current!.collapseMarks.regions!.folded).toBeUndefined();
      // A click there holds that paper, by its point on the sheet, and asks the Collapse again. Until
      // that lands the panes keep the Collapse on show, in 3D: the session keeps its preview rather
      // than let it go, so they never turn to the flat step on screen and back between.
      const statuses: string[] = [];
      const stop = session.store.subscribe(({ pending }) => statuses.push(pending.status));
      const from = views.length;
      await clickPane(seen, onPaper, 'folded');
      const stored = held().collapseHold!;
      expect(stored[0]).toBeCloseTo(corner[0], 6);
      expect(stored[1]).toBeCloseTo(corner[1], 6);
      expect(held().collapsePinning).toBe(false);
      await until(() => {
        const pending = snapshot().pending;
        const op = pending.status === 'landed' ? pending.request.op : null;
        return (
          op?.kind === 'collapse' &&
          op.heldAt !== undefined &&
          Math.hypot(op.heldAt[0] - corner[0], op.heldAt[1] - corner[1]) < 1e-6
        );
      }, 'the Collapse held as picked, landed');
      stop();
      expect(statuses).toContain('working');
      expect(statuses).not.toContain('idle');
      const since = views.slice(from);
      expect(since.length).toBeGreaterThan(0);
      expect(since.every((view) => view.placed)).toBe(true);
      expect(since.some((view) => sameFoldState(view.shownState ?? null, onStep))).toBe(false);

      // Half the book's fold let open, on the crease pattern: the other half folded flat across a
      // line folded part way does not fold, and the Collapse is refused. Nothing it previewed
      // stays, so the state view shows the step on screen (it keeps a landing only while one is
      // landed or on its way): flat, with Edit's markers.
      act(() => foldTools().setCollapseTo('open'));
      await until(() => answered(seen), 'the Collapse held as picked');
      await clickPane(seen, { x: 0.5, y: 0.75 }, 'crease-pattern');
      const refused = await until(() => {
        const collapse = seen.current?.preview.creaseCollapse;
        return collapse?.view.status === 'refused' && collapse;
      }, 'the refusal');
      expect(refused.findings.length).toBeGreaterThan(0);
      await until(() => snapshot().pending.status === 'idle', 'the preview let go');
      const flat = await until(() => {
        const view = views.at(-1);
        return view && !view.placed && view.scene && view;
      }, 'the step on screen, flat');
      expect(sameFoldState(flat.shownState ?? null, onStep)).toBe(true);
      expect(seen.current!.preview.creaseCollapse!.placed).toBeNull();
      // The markers on both panes, the folded pane's where the flat step has the vertex.
      const marked = (markers: { center: ArrayLike<number> }, p: Point) =>
        Array.from({ length: markers.center.length / 2 }, (_, k) => k).some(
          (k) =>
            Math.abs(markers.center[2 * k]! - p.x) < 1e-6 &&
            Math.abs(markers.center[2 * k + 1]! - p.y) < 1e-6
        );
      const diagnostics = seen.current!.collapseMarks.diagnostics!;
      const vertex = sheetToScene(scene, [0.5, 0.5])!;
      expect(marked(diagnostics['crease-pattern'].markers, { x: 0.5, y: 0.5 })).toBe(true);
      expect(marked(diagnostics.folded.markers, vertex)).toBe(true);
    });

    it('draws Auxiliary lines through all layers that fold nothing: the step adds them as crease marks', async () => {
      await folded(BOOK);
      const { scene, view } = await onScreen();
      const seen = await collapseOn(view, 'new', true);
      act(() => foldTools().setCollapseTo('open'));
      const { at, past } = onFolded(scene);
      const edge = at([0, 0.5]);
      const fold = at([0.5, 0.5]);
      await draw(seen, past(fold, edge, 1.2), past(edge, fold, 1.2));
      // Left flat, each remembering the letter it would fold in, as the sheet's front reads it.
      expect(held().collapseLines.every(({ to }) => to === 'open')).toBe(true);
      const remembered = (lines: readonly { a: SheetPoint; b: SheetPoint; letter: string }[]) =>
        plain(lines.map(({ a, b, letter }) => ({ a, b, to: letter })));
      expect(remembered(held().collapseLines)).toEqual(QUARTERS);

      await landedPreview(seen);
      const { op } = await commitPreviewed(session, seen);
      if (op.kind !== 'collapse') throw new Error(`committed ${op.kind}`);
      expect(op.newCreases).toBeUndefined();
      expect(remembered(op.newMarks ?? [])).toEqual(QUARTERS);
      // The Step pane counts them as crease marks; the Diagram draws no fold for a step that folds nothing.
      const { words, child } = await stepRead();
      expect(words).toEqual(['Adds 2 crease marks']);
      expect(collapseAction(scene, child)).toBeNull();
    });

    it('with Crease through all layers off creases the top layer up to the fold, and is refused there: a T', async () => {
      await folded(BOOK);
      const { scene, view } = await onScreen();
      const seen = await collapseOn(view, 'new', false);
      const { at, past } = onFolded(scene);
      const edge = at([0, 0.5]);
      const fold = at([0.5, 0.5]);
      await draw(seen, past(fold, edge, 1.2), past(edge, fold, 1.2));
      // The right half is on top, its back up: a valley seen is a mountain on the sheet, stopped at the fold.
      expect(plain(held().collapseLines)).toEqual([QUARTERS[1]]);
      const collapse = await until(() => answered(seen), 'the engine’s answer');
      expect(collapse.view.status).toBe('refused');
      // Two folds and one crease meeting at the fold: the paper cannot lie flat there. Edit's
      // foldability check marks it, an odd number of folds, and nothing else is dotted.
      expect(collapse.view.problem).toBe('vertex');
      expect(
        collapse.findings.map(({ rule, point }) => [rule, rounded(point!.x), rounded(point!.y)])
      ).toEqual([['NumberOfFolds', 0.5, 0.5]]);
      expect(collapse.marked).toEqual([]);
    });

    it('on the crease pattern creases as drawn, through all layers the half lying on it too, and refuses a line that folds onto itself', async () => {
      await folded(BOOK);
      const { view } = await onScreen();
      const seen = await collapseOn(view, 'new', true);
      // Across the fold through all layers: the line lands on itself needing both letters.
      await draw(seen, { x: 0.25, y: 0.5 }, { x: 0.75, y: 0.5 }, 'crease-pattern');
      expect(held()).toMatchObject({
        collapseRefused: 'folds-onto-itself',
        collapseLines: [],
        collapseStart: null,
      });
      expect(seen.current!.preview.creaseCollapse!.view.refusedLine).toBe('folds-onto-itself');
      // Inside the left half through all layers: both halves creased, each ending inside the paper.
      await draw(seen, { x: 0.1, y: 0.5 }, { x: 0.4, y: 0.5 }, 'crease-pattern');
      expect(held().collapseRefused).toBeNull();
      expect(plain(held().collapseLines)).toEqual([
        { a: [0.1, 0.5], b: [0.4, 0.5], to: 'valley' },
        { a: [0.6, 0.5], b: [0.9, 0.5], to: 'mountain' },
      ]);
      const ends = await until(() => answered(seen), 'the engine’s answer');
      expect(ends.view.status).toBe('refused');
      expect(ends.view.problem).toBe('new-ends');
      // Undone, and drawn again from off the paper to the fold's middle, where the end snaps.
      act(() => {
        foldTools().undoCollapse();
      });
      expect(held().collapseLines).toEqual([]);
      await draw(seen, { x: -0.1, y: 0.5 }, { x: 0.505, y: 0.497 }, 'crease-pattern');
      expect(plain(held().collapseLines)).toEqual(QUARTERS);
      expect(held().collapseUse).toEqual({ throughAll: true, folded: false, creasePattern: true });
      await landedPreview(seen);

      // With the toggle off, as drawn alone: across the whole sheet, a valley either side of a valley fold.
      act(() => {
        foldTools().clearCollapse();
        foldTools().setCollapseThroughAll(false);
      });
      await draw(seen, { x: -0.1, y: 0.5 }, { x: 1.1, y: 0.5 }, 'crease-pattern');
      expect(plain(held().collapseLines)).toEqual([{ a: [0, 0.5], b: [1, 0.5], to: 'valley' }]);
      const across = await until(() => answered(seen), 'the engine’s answer');
      expect(across.view.status).toBe('refused');
      expect(across.view.problem).toBe('vertex');
    });

    it('in Existing mode through all layers sets the crease lying under the one clicked, and folds the book in quarters', async () => {
      await folded([ACROSS, ...BOOK]);
      const { scene, view } = await onScreen();
      const seen = await collapseOn(view, 'existing', true);
      const { at } = onFolded(scene);
      // The precrease on the right half, on top with its back up, over the left half's.
      const hit = await clickPane(seen, at([0.75, 0.5]));
      expect(hit?.collapse?.lying).toHaveLength(1);
      const picks = held().collapsePicks.map(({ a, b, to }) => ({
        x: rounded((a[0] + b[0]) / 2),
        to,
      }));
      expect(picks.sort((p, q) => p.x - q.x)).toEqual([
        { x: 0.25, to: 'valley' },
        { x: 0.75, to: 'mountain' },
      ]);
      const preview = await landedPreview(seen);
      expect(preview.landed!.summary.faces).toBe(4);
      const { op } = await commitPreviewed(session, seen);
      if (op.kind !== 'collapse') throw new Error(`committed ${op.kind}`);
      expect(op.newCreases).toBeUndefined();
      expect(plain(op.creases)).toEqual(QUARTERS);
    });

    it('rabbit-ears a flap of three layers, each line drawn once through all layers, and lands flat', async () => {
      await folded(LETTER);
      const { scene, view } = await onScreen();
      const seen = await collapseOn(view, 'new', true);
      const { at } = onFolded(scene);
      // The rabbit ear on the flap's corner triangle, as the middle third lies on the sheet:
      // its right angle O on the folded edge's foot, P the flap's other corner, Q up the folded
      // edge, I where the angles' bisectors meet, and D below it on the raw edge, O to P.
      const third = 1 / 3;
      const r = third * (1 - Math.SQRT2 / 2);
      const O: SheetPoint = [third, 0];
      const P: SheetPoint = [2 * third, 0];
      const Q: SheetPoint = [third, third];
      const I: SheetPoint = [third + r, r];
      const D: SheetPoint = [third + r, 0];
      const lines: [SheetPoint, SheetPoint, 'valley' | 'mountain'][] = [
        [O, I, 'valley'],
        [P, I, 'valley'],
        [Q, I, 'valley'],
        [I, D, 'mountain'],
      ];
      for (const [from, to, letter] of lines) {
        act(() => foldTools().setCollapseTo(letter));
        await draw(seen, at(from), at(to));
      }
      // Four lines, each in three layers.
      expect(held().collapseLines).toHaveLength(12);
      const outcome = await until(() => answered(seen), 'the engine’s answer');
      if (outcome.view.status !== 'landed') {
        throw new Error(
          `refused: ${JSON.stringify({
            problem: outcome.view.problem,
            findings: outcome.findings,
            at: outcome.marked,
            newCreases: held().collapseLines,
          })}`
        );
      }
      const preview = await landedPreview(seen);
      // The ear's layers stack several ways (a dozen, as the engine counts them today): Enter
      // opens their review, and accepting adds the order shown.
      expect(outcome.view.orders).toBeGreaterThan(1);
      expect(preview.orderResolution?.required).toBe(true);
      // The Hold still pin pressed: reviewing the orders picks nothing, so it comes up.
      act(() => seen.current!.preview.creaseCollapse!.verbs.setPinning(true));
      expect(held().collapsePinning).toBe(true);
      await act(async () => {
        expect(seen.current!.verbs.commit()).toBe(true);
        await settle();
      });
      await until(() => seen.current?.preview.orderResolution?.active, 'the orders’ review');
      await until(() => !held().collapsePinning, 'the pin let go');
      expect(seen.current!.preview.creaseCollapse!.view.pinning).toBe(false);
      const { op } = await commitPreviewed(session, seen);
      if (op.kind !== 'collapse') throw new Error(`committed ${op.kind}`);
      expect(op.newCreases).toHaveLength(12);
      expect(cursor().status).toBe('ok');
      expect(cursor().summary?.spatial).toBeUndefined();
    });

    it('keeps the layers of the paper that did not move, adds the step without asking, and has the other orders one press away', async () => {
      await folded(FLAPS);
      const { scene, view } = await onScreen();
      expect(tallestStack(scene)).toEqual(['right', 'left', 'middle']);
      const seen = await collapseOn(view, 'new', true);
      // Folded in half, across every layer: the flaps could weave between one another's halves.
      const { at, past } = onFolded(scene);
      const [from, to] = [at([0.375, 0.5]), at([0.75, 0.5])];
      await draw(seen, past(to, from, 1.2), past(from, to, 1.2));
      const preview = await landedPreview(seen);
      expect(preview.creaseCollapse!.view.orders).toBe(1);
      expect(preview.orderResolution).toMatchObject({ required: false, count: 1, exact: true });
      // Each half has them as they were, the half folded over turned upside down on the other.
      const half = ['right', 'left', 'middle'];
      const turned = [...half].reverse();
      const kept = [
        [...half, ...turned],
        [...turned, ...half],
      ];
      expect(kept).toContainEqual(tallestStack(preview.landed!.scene as FoldScene));
      // Those that weave are left out, and Edit layer order… has them: it opens on this one,
      // which is the import's only order, so nothing of it is chosen.
      expect(preview.creaseCollapse!.orderShown).toMatchObject({ choice: [] });
      await commitPreviewed(session, seen);
      expect(stepsAdded.at(-1)).toEqual([
        'collapse',
        { collapse: expect.objectContaining({ orders: 1 }) },
        'append',
      ]);
      const { child } = await stepRead();
      expect(kept).toContainEqual(tallestStack(child));
    });

    it('holds the paper picked with the Hold still pin where the book has it, one step of its Undo, and stores the point', async () => {
      await folded(BOOK);
      const { scene, view } = await onScreen();
      const seen = await collapseOn(view, 'new', true);
      const { at, past } = onFolded(scene);
      const edge = at([0, 0.5]);
      const fold = at([0.5, 0.5]);
      await draw(seen, past(fold, edge, 1.2), past(edge, fold, 1.2));
      const first = await landedPreview(seen);
      const where = (landed: FoldScene, p: SheetPoint) => {
        const point = sheetToScene(landed, p);
        if (!point) throw new Error(`no paper at ${p.join(', ')}`);
        return [rounded(point.x), rounded(point.y)];
      };
      const still = (landed: FoldScene, p: SheetPoint) =>
        expect(where(landed, p)).toEqual(where(scene, p));
      // The valley across folds one half of the book onto the other: one half lies where the
      // book has it, the other moves. Which one held by default is the engine's to say.
      const halves: SheetPoint[] = [
        [0.25, 0.25],
        [0.25, 0.75],
      ];
      const landedFirst = first.landed!.scene as FoldScene;
      const moved = halves.filter(
        (p) => JSON.stringify(where(landedFirst, p)) !== JSON.stringify(where(scene, p))
      );
      expect(moved).toHaveLength(1);
      expect(seen.current!.preview.creaseCollapse!.hold).not.toBe('picked');
      const steps = held().collapseHistory.undo.length;

      // The pin pressed, a click on the crease pattern on the half that moved holds it still.
      act(() => seen.current!.preview.creaseCollapse!.verbs.setPinning(true));
      expect(seen.current!.preview.creaseCollapse!.view.pinning).toBe(true);
      const hit = await clickPane(seen, { x: moved[0]![0], y: moved[0]![1] }, 'crease-pattern');
      expect(hit?.collapseHold?.sheet).toEqual(moved[0]);
      expect(held()).toMatchObject({ collapseHold: moved[0], collapsePinning: false });
      expect(held().collapseHistory.undo).toHaveLength(steps + 1);
      const holding = await until(() => {
        const preview = seen.current?.preview;
        return (
          preview?.creaseCollapse?.view.status === 'landed' &&
          preview.landed &&
          !preview.landing &&
          preview.landed.scene !== first.landed!.scene &&
          preview
        );
      }, 'the Collapse holding the half picked');
      still(holding.landed!.scene as FoldScene, moved[0]!);
      expect(holding.creaseCollapse!.hold).toBe('picked');

      // Undo lets go of it, and the half it held moves again; Redo holds it again.
      act(() => {
        expect(foldTools().undoCollapse()).toBe(true);
      });
      expect(held()).toMatchObject({ collapseHold: null, collapsePinning: false });
      expect(plain(held().collapseLines)).toEqual(QUARTERS);
      act(() => {
        expect(foldTools().redoCollapse()).toBe(true);
      });
      expect(held().collapseHold).toEqual(moved[0]);

      // On the folded pane a click takes the paper on top: the book's right half, back up.
      act(() => seen.current!.preview.creaseCollapse!.verbs.setPinning(true));
      const top = await clickPane(seen, at([0.75, 0.75]), 'folded');
      const sheet = top?.collapseHold?.sheet.map(rounded);
      expect(sheet).toEqual([0.75, 0.75]);
      act(() => {
        expect(foldTools().undoCollapse()).toBe(true);
      });
      expect(held().collapseHold).toEqual(moved[0]);

      const landed = await until(() => {
        const preview = seen.current?.preview;
        return (
          preview?.creaseCollapse?.view.status === 'landed' &&
          preview.creaseCollapse.hold === 'picked' &&
          preview.landed &&
          !preview.landing &&
          preview
        );
      }, 'the Collapse holding the half picked again');
      still(landed.landed!.scene as FoldScene, moved[0]!);
      const { op } = await commitPreviewed(session, seen);
      if (op.kind !== 'collapse') throw new Error(`committed ${op.kind}`);
      expect(op.heldAt).toEqual(moved[0]);
      expect(plain(op.newCreases)).toEqual(QUARTERS);
      // Counted by what it held, never where; at the tip, so appended (`placement`, Fold Insert).
      expect(stepsAdded.at(-1)).toEqual([
        'collapse',
        { collapse: expect.objectContaining({ hold: 'picked' }) },
        'append',
      ]);
      // Replayed, the step holds the half picked where the book has it.
      const replayed = await session.withCursor((engine, state) => engine.scene(state));
      if (replayed.status !== 'answered') throw new Error('no scene');
      still(flatScene(replayed.value), moved[0]!);
    });

    it('steps Undo and Redo through its own edits while it holds any, then reaches the document; Escape steps back', async () => {
      await folded(BOOK);
      const { scene, view } = await onScreen();
      const bookStep = snapshot().cursor;
      expect(bookStep).not.toBeNull();
      act(() => useLayoutStore.getState().activateWorkspace('fold'));
      expect(useWorkspaceStore.getState().activeEditingContext).toBe('fold');
      const seen = await collapseOn(view, 'new', true);
      const { at, past } = onFolded(scene);
      const edge = at([0, 0.5]);
      const fold = at([0.5, 0.5]);
      await draw(seen, past(fold, edge, 1.2), past(edge, fold, 1.2));
      const quartered = held().collapseLines;
      expect(plain(quartered)).toEqual(QUARTERS);
      // A second edit: the right half's stretch taken out, in Existing mode, by its own letter seen
      // (the toggle off: on, the left half's lying under it would go with it).
      act(() => {
        foldTools().setCollapseMode('existing');
        foldTools().setCollapseThroughAll(false);
      });
      await clickPane(seen, at([0.75, 0.5]));
      expect(plain(held().collapseLines)).toEqual([QUARTERS[0]]);

      const undo = async (verb: 'edit.undo' | 'edit.redo') => {
        let ran = false;
        await act(async () => {
          ran = await handleMenuAction(verb);
          await settle();
        });
        return ran;
      };
      expect(await undo('edit.undo')).toBe(true);
      expect(held().collapseLines).toBe(quartered);
      expect(snapshot().cursor).toBe(bookStep);
      expect(await undo('edit.redo')).toBe(true);
      expect(plain(held().collapseLines)).toEqual([QUARTERS[0]]);
      expect(await undo('edit.undo')).toBe(true);
      expect(await undo('edit.undo')).toBe(true);
      // Holding nothing, and the document's step still on screen.
      expect(held()).toMatchObject({ tool: 'collapse', collapseLines: [], collapsePicks: [] });
      expect(snapshot().cursor).toBe(bookStep);

      // Escape: a start placed goes first; then everything set, which Undo brings back; then Collapse.
      act(() => foldTools().setCollapseMode('new'));
      expect(await undo('edit.redo')).toBe(true);
      await clickPane(seen, at([0.1, 0.2]));
      expect(held().collapseStart).not.toBeNull();
      act(() => {
        expect(seen.current!.verbs.cancel()).toBe(true);
      });
      expect(held()).toMatchObject({ collapseStart: null, collapseLines: quartered });
      act(() => {
        expect(seen.current!.verbs.cancel()).toBe(true);
      });
      expect(held()).toMatchObject({ tool: 'collapse', collapseLines: [] });
      expect(await undo('edit.undo')).toBe(true);
      expect(held().collapseLines).toBe(quartered);
      // Undone to nothing: Undo is the document's again, and takes the book back.
      expect(await undo('edit.undo')).toBe(true);
      expect(held().collapseLines).toEqual([]);
      expect(await undo('edit.undo')).toBe(true);
      await until(() => snapshot().cursor !== bookStep && cursor().status === 'ok', 'the undo');
      expect(snapshot().cursor).toBeNull();
      // Collapse holds nothing on the sheet: Redo is the document's, and brings the book back.
      expect(await undo('edit.redo')).toBe(true);
      await until(() => snapshot().cursor === bookStep && cursor().status === 'ok', 'the redo');
      act(() => {
        expect(seen.current!.verbs.cancel()).toBe(true);
      });
      expect(held().tool).not.toBe('collapse');
    });
  }
);
