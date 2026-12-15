/**
 * What the Fold tools' flow tests drive the canvas's tool pipeline with: the
 * real bridge in-process, the canvas's tool hooks mounted as `FoldCanvas`
 * mounts them (`useFoldToolPreview`, `useFoldCanvasVerbs`), the example
 * projects in `tests/fixtures/fold-examples`, and the clicks and commits a
 * folder makes — each click through the canvas's own hit test and pick.
 *
 * Shared by the swivel's flow test and the examples' flows: one harness, so
 * a change to how the canvas mounts its tools reaches both.
 */
import { useFoldVertexGuides } from './vertex/useFoldVertexGuides';
import type { FoldOverlayInks } from './foldPaneOverlays';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, useEffect, useMemo } from 'react';
import { expect } from 'vitest';
import { useStore } from 'zustand';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import {
  isLockedStep,
  type FoldOp,
  type FoldSequenceDocument,
  type FoldStep,
} from '../document/foldSequenceDocument';
import { readFoldSequences } from '../document/foldSequenceFile';
import { foldStepTree, pathTo } from '../document/foldStepTree';
import { createFoldEngineCalls, type FoldEngineCalls } from '../engine/foldEngineCalls';
import { flatScene } from '../engine/foldFlatScenes.fixtures';
import { createFoldEngineCrimpTuckCalls } from '../engine/foldEngineCrimpTuckCalls';
import { createFoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import { createFoldEngineVertexCalls } from '../engine/foldEngineSquashCalls';
import { createFoldEngineReachCalls } from '../engine/foldEngineReachCalls';
import { createFoldEnginePlaneCalls } from '../engine/foldEnginePlaneCalls';
import { createFoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import type { FoldSession } from '../session/foldSession';
import { inProcessFoldRuntime, settle } from '../session/foldSession.fixtures';
import { selectFoldCursorNode } from '../session/foldSessionState';
import type { FoldSessionSurface } from '../session/useFoldSession';
import type { FoldTools } from '../tools/foldToolState';
import { swivelReach, type FoldSwivelReachAsk } from '../tools/vertex/swivelReach';
import {
  foldPickData,
  foldPickIndex,
  type FoldHit,
  type FoldPaneId,
  type FoldPickIndex,
} from './foldPicking';
import { prepareFoldSheetBindings } from './foldPickPreparation';
import { useFoldCanvasVerbs, type FoldCanvasVerbs } from './useFoldCanvasVerbs';
import type { FoldPickingRequest } from './useFoldPickPreparation';
import { useFoldStateView, type FoldStateView } from './useFoldStateView';
import { useFoldToolPreview, type FoldToolPreview } from './useFoldToolPreview';
import { useFoldPlacedTools, type FoldPlacedTools } from './placed/useFoldPlacedTools';
import { useFoldPlacedOverlays } from './placed/useFoldPlacedOverlays';
import { useFoldSquashMarks, type FoldSquashMarks } from './vertex/useFoldSquashMarks';
import type { FoldCanvasInks } from './useFoldCanvasInks';
import {
  useFoldCreaseCollapseMarks,
  type FoldCreaseCollapseMarks,
} from '../creaseCollapse/useFoldCreaseCollapseMarks';

const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const EXAMPLES = resolve(ROOT, '../../tests/fixtures/fold-examples');

/** The bridge is built and the examples are there: a fresh worktree before `build:wasm` has no bridge. */
export const FOLD_FLOW_AVAILABLE = existsSync(WASM) && existsSync(EXAMPLES);

/** A click's reach on the folded pane, in its scene units: about a dozen pixels at the zoom the README's clicks were made at. */
export const FOLD_FLOW_RADII = { point: 0.02, line: 0.02 };

/** An example project's one sequence, read as the app opens a project. */
export function openedExample(name: string): FoldSequenceDocument {
  const project = parseNativeProjectFile(readFileSync(resolve(EXAMPLES, name), 'utf8'));
  const [held] = readFoldSequences(project.workspace.foldSequences);
  if (!held) throw new Error(`${name}: no sequence`);
  return held.document;
}

/** A document's `n`th step (0 for its first), which this build reads. */
export function exampleStep(document: FoldSequenceDocument, n: number): FoldStep {
  const node = document.steps[n];
  if (!node || isLockedStep(node)) throw new Error(`step ${n + 1} is missing or locked`);
  return node;
}

/**
 * `document` up to step `id` and no further: the steps on its path, so the
 * step is the path's tip, where a flow test folds the document's next step
 * again — a step is committed only at the tip
 * (`implementation-plans/fold-insert-step.md`, D7). The whole document for
 * the sheet (null).
 */
export function exampleThrough(
  document: FoldSequenceDocument,
  id: string | null
): FoldSequenceDocument {
  if (id === null) return { ...document, steps: [] };
  const path = pathTo(foldStepTree(document.steps), id);
  if (!path) throw new Error(`no step ${id}`);
  const kept = new Set(path.map((node) => node.id));
  return { ...document, steps: document.steps.filter((node) => kept.has(node.id)) };
}

/**
 * The worker's calls over the real bridge, in-process: the engine's, the
 * compound and vertex folds', the imports', and the swivel's reach composed
 * over the compound question as `foldSequenceWorker` composes it.
 */
export async function foldFlowBridge() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const calls = (): FoldEngineCalls => {
    const engine = new wasm.FoldEngine();
    const compound = createFoldEngineCompoundCalls(engine);
    return {
      ...createFoldEngineCalls(engine),
      ...compound,
      ...createFoldEngineCrimpTuckCalls(engine),
      ...createFoldEngineVertexCalls(engine),
      // The fold angle row's reach, as `foldSequenceWorker` composes it.
      ...createFoldEngineReachCalls(engine),
      // A 3D state's planes: their landmarks, sections and axiom roots, as the worker composes them.
      ...createFoldEnginePlaneCalls(engine),
      // Imports, which Collapse opens what it sets under (`collapseOpen`, `collapseOp`).
      ...createFoldEngineIoCalls(engine),
      swivelReach: (state: number, ask: FoldSwivelReachAsk) =>
        swivelReach((op) => compound.compoundAnalysis(state, op), ask),
    } as FoldEngineCalls;
  };
  return inProcessFoldRuntime(calls, wasm.fold_engine_version());
}

/** What `useFoldSession` hands the canvas, for this session. */
function useSurface(session: FoldSession): FoldSessionSurface {
  const cursor = useStore(session.store, selectFoldCursorNode);
  const cursorId = useStore(session.store, (snapshot) => snapshot.cursor);
  const readOnly = useStore(session.store, (snapshot) => snapshot.readOnly);
  const pending = useStore(session.store, (snapshot) => snapshot.pending);
  const analysis = useStore(session.store, (snapshot) => snapshot.analysis);
  const insert = useStore(session.store, (snapshot) => snapshot.insert);
  const error = useStore(session.store, (snapshot) => snapshot.error);
  return useMemo(
    () => ({
      cursor,
      cursorId,
      readOnly,
      pending,
      analysis,
      insert,
      error,
      analyse: session.analyse,
      preview: session.preview,
      resolveOrders: session.resolveOrders,
      axiomRoots: session.axiomRoots,
      commitStep: session.commitStep,
      commitLanded: session.commitLanded,
      insertStep: session.insertStep,
      insertLanded: session.insertLanded,
      confirmInsert: session.confirmInsert,
      cancelInsert: session.cancelInsert,
      cancel: session.cancel,
      cancelSearch: session.cancelSearch,
      withState: session.withState,
      withNode: session.withNode,
      withCursor: session.withCursor,
      query: session.query,
      peek: session.peek,
      retry: session.retry,
    }),
    [session, cursor, cursorId, readOnly, pending, analysis, insert, error]
  );
}

/** What the canvas shows of the tools, handed out after each render. */
export interface FoldFlowSeen {
  preview: FoldToolPreview;
  verbs: FoldCanvasVerbs;
}

export type FoldFlowSeenRef = { current: FoldFlowSeen | null };

/** The Fold canvas's tool pipeline, as `FoldCanvas` mounts it, with what it shows handed out. */
export function FoldFlowCanvas({
  session,
  tools,
  view,
  seenRef,
}: {
  session: FoldSession;
  tools: FoldTools;
  view: FoldStateView;
  seenRef: FoldFlowSeenRef;
}) {
  const surface = useSurface(session);
  const state = useStore(tools.store);
  const preview = useFoldToolPreview(surface, view, state);
  const { verbs } = useFoldCanvasVerbs(surface, tools, view, preview);
  useEffect(() => {
    seenRef.current = { preview, verbs };
  });
  return null;
}

/** What the canvas shows of the tools on a 3D state: its picks too, and the 3D pane's `onSettled`. */
export interface FoldFlowPlacedSeen extends FoldFlowSeen {
  placed: FoldPlacedTools;
  squash: FoldSquashMarks;
  located: ReturnType<typeof useFoldPlacedOverlays>['located'];
  /** The tool's fills on the 3D picture's mesh: none without inks. */
  faceFills: ReturnType<typeof useFoldPlacedOverlays>['faceFills'];
  /** Collapse's marks, as the canvas draws them on both panes. */
  collapseMarks: FoldCreaseCollapseMarks;
  vertexGuides: ReturnType<typeof useFoldVertexGuides>;
}

const GUIDE_INKS: FoldOverlayInks = {
  accent: [0, 0.5, 1, 1],
  outline: [0, 0, 0, 1],
  mark: [0, 0, 1, 1],
  selection: [0, 1, 0, 1],
};

export type FoldFlowPlacedSeenRef = { current: FoldFlowPlacedSeen | null };

/**
 * The Fold canvas's tool pipeline over a 3D state, as `FoldCanvas` mounts it:
 * the 3D state's picks (`useFoldPlacedTools`), the view the tools read from
 * them, the panes hit-tested through them, and what the tools draw on the
 * picture — Collapse's marks and its paper held still among them. A flat view
 * runs the same pipeline with no picks, so a tool can be taken up on a flat
 * step and its 3D preview shown after, the tools' state kept between.
 */
export function FoldFlowPlacedCanvas({
  session,
  tools,
  view,
  seenRef,
  inks = null,
}: {
  session: FoldSession;
  tools: FoldTools;
  view: FoldStateView;
  seenRef: FoldFlowPlacedSeenRef;
  /** The canvas's inks, which the marks and the 3D picture's fills are drawn in; none drawn without. */
  inks?: FoldCanvasInks | null;
}) {
  const surface = useSurface(session);
  const state = useStore(tools.store);
  const placed = useFoldPlacedTools({ session: surface, view, toolState: state });
  const preview = useFoldToolPreview(surface, placed.toolView, state);
  const { verbs } = useFoldCanvasVerbs(
    surface,
    tools,
    placed.toolView,
    preview,
    null,
    placed.picking
  );
  const squash = useFoldSquashMarks(surface, view.index, state, placed.picking);
  const collapseMarks = useFoldCreaseCollapseMarks(
    preview.creaseCollapse,
    view.scene ?? null,
    inks
  );
  const { located, faceFills } = useFoldPlacedOverlays({
    placed: true,
    scene: view.placedScene ?? null,
    picks: placed.picks,
    preview,
    hoveredFlap: null,
    squashWalls: squash.placedWalls,
    regions: collapseMarks.placedRegions,
    inks,
  });
  const vertexGuides = useFoldVertexGuides(
    placed.toolView.index,
    preview.vertex,
    state.compound.squashTarget,
    GUIDE_INKS,
    placed.toolView.placedMap ?? null
  );
  useEffect(() => {
    seenRef.current = {
      preview,
      verbs,
      placed,
      squash,
      located,
      faceFills,
      collapseMarks,
      vertexGuides,
    };
  });
  return null;
}

/**
 * The pick index's worker (`picking.worker.ts`), its body run in process, as
 * jsdom has no workers: the state view prepares its picks with one
 * (`useFoldPickPreparation`). Stub the global `Worker` with it.
 */
export class FoldFlowPickingWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  private live = true;

  postMessage(data: FoldPickingRequest) {
    setTimeout(() => {
      if (!this.live) return;
      const index = foldPickData(foldPickIndex(data.scene, data.landmarks, data.marks));
      const bindings = prepareFoldSheetBindings(data.scene, data.landmarks);
      this.onmessage?.({ data: { kind: 'ready', index, bindings } });
    });
  }

  terminate() {
    this.live = false;
  }
}

/**
 * {@link FoldFlowPlacedCanvas} over the state view the app's canvas paints
 * from (`useFoldStateView`) rather than one made by hand: the step on screen,
 * or the landing a tool previews, flat or 3D, as the panes would show it.
 * Every view it gave is handed out, in order, in `views`. It reads the app's
 * session, so `foldSession()` must be mocked to `session`, and the global
 * `Worker` stubbed with {@link FoldFlowPickingWorker}.
 */
export function FoldFlowViewedCanvas({
  session,
  tools,
  seenRef,
  views,
  inks = null,
}: {
  session: FoldSession;
  tools: FoldTools;
  seenRef: FoldFlowPlacedSeenRef;
  views: FoldStateView[];
  inks?: FoldCanvasInks | null;
}) {
  const view = useFoldStateView();
  useEffect(() => {
    views.push(view);
  });
  return (
    <FoldFlowPlacedCanvas
      session={session}
      tools={tools}
      view={view}
      seenRef={seenRef}
      inks={inks}
    />
  );
}

/** Let the session and the hooks answer until `ready` holds. */
export async function untilFlow<T>(
  ready: () => T | null | undefined | false,
  what: string
): Promise<T> {
  for (let round = 0; round < 400; round += 1) {
    const value = ready();
    if (value) return value;
    await act(async () => {
      await settle(2);
    });
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** The step on screen as the canvas indexes it: its scene and its landmarks. */
export async function shownPickIndex(session: FoldSession): Promise<FoldPickIndex> {
  const scene = await session.withCursor((engine, at) => engine.scene(at));
  const landmarks = await session.withCursor((engine, at) => engine.landmarks(at, []));
  if (scene.status !== 'answered' || landmarks.status !== 'answered') throw new Error('no scene');
  return foldPickIndex(flatScene(scene.value), landmarks.value, []);
}

/** A click on a pane where the canvas would take it: its hit test, then its pick. */
export async function clickPane(
  seen: FoldFlowSeenRef,
  at: { x: number; y: number },
  pane: FoldPaneId = 'folded'
): Promise<FoldHit | null> {
  const verbs = seen.current?.verbs;
  if (!verbs) throw new Error('no canvas');
  const hit = verbs.hitTest(pane, at, FOLD_FLOW_RADII);
  await act(async () => {
    verbs.pick(hit);
    await settle();
  });
  return hit;
}

/** Commit what the tool previews, as Enter does, and wait for the step to land on screen. */
export async function commitPreviewed(
  session: FoldSession,
  seen: FoldFlowSeenRef
): Promise<{ op: FoldOp; fingerprint: string }> {
  const snapshot = () => session.store.getState();
  const cursor = () => selectFoldCursorNode(snapshot());
  const before = snapshot().cursor;
  const verbs = seen.current?.verbs;
  if (!verbs) throw new Error('no canvas');
  let taken = false;
  await act(async () => {
    taken = seen.current?.preview.orderResolution?.required
      ? (verbs.acceptOrder?.() ?? false)
      : verbs.commit();
    await settle();
  });
  expect(taken).toBe(true);
  const fingerprint = await untilFlow(
    () => snapshot().cursor !== before && cursor().status === 'ok' && cursor().fingerprint,
    'the commit'
  );
  const held = useWorkspaceStore.getState().foldSequences[0]?.document;
  const step = held?.steps.find((each) => each.id === snapshot().cursor);
  if (!step || isLockedStep(step)) throw new Error('no step committed');
  return { op: step.op, fingerprint };
}
