import { cameraUniforms } from '@treemaker/origami-simulator';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import type {
  FoldOp,
  FoldPaperSide,
  FoldSequenceDocument,
  SheetPoint,
} from '../document/foldSequenceDocument';
import { isPlacedFoldScene, type FoldPlacedScene } from '../engine/foldEngineWire';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import { settle, type InProcessFoldRuntime } from '../session/foldSession.fixtures';
import { selectFoldCursorNode } from '../session/foldSessionState';
import { foldToolWindow } from '../tools/foldToolWindow';
import { createFoldTools, type FoldTools } from '../tools/foldToolState';
import { foldWindowPreview } from './foldCanvasModel';
import { sheetFaceAt } from './foldPicking';
import {
  foldHomeOrient,
  foldHomeRotation,
  foldOrbitView,
  foldPlacedCamera,
  type FoldOrbitAngles,
  type Vec3,
} from './placed/foldPlacedCamera';
import { foldMeshPivot, foldPlacedMesh } from './placed/foldPlacedMesh';
import { foldPlacedPlaneArrow } from './placed/foldPlacedArrow';
import { FRAME, lookingFrom } from './placed/foldPlacedPicks.fixtures';
import {
  clickPane,
  commitPreviewed,
  FOLD_FLOW_AVAILABLE,
  FOLD_FLOW_RADII,
  foldFlowBridge,
  FoldFlowPlacedCanvas,
  exampleStep,
  exampleThrough,
  openedExample,
  untilFlow,
  type FoldFlowPlacedSeenRef,
} from './foldToolFlow.fixtures';
import type { FoldStateView } from './useFoldStateView';
import type { FoldToolPreview } from './useFoldToolPreview';
import i18n from '../../i18n';
import { foldSentenceStepOf } from '../sequence/foldSentenceStep';
import { foldStepSentence } from '../stepSentence';

/**
 * Changing a fold that stands, and Unfold and Refold, on 3D states, end to
 * end over the real bridge (`implementation-plans/fold-3d-folds.md`,
 * "Changing a fold that stands"; Phase 3): `raise-flap-3d.osf` opened, its
 * picks read at a settled 3D frame as the canvas reads them
 * (`useFoldPlacedTools`), each click through the canvas's own hit test and
 * pick, the Fold angle row set through its verb, and each step committed as
 * Enter commits it.
 *
 * - The raised half's crease, clicked on the crease-pattern pane: the row
 *   starts where it stands, with nothing to commit; at 45° it commits a
 *   fold that stands, then at 180° from there lays the half flat.
 * - The half on the table's side of the same crease, set to 180°: the model
 *   lies flat off the table, the `needs_up` retry sends D5's side, and the
 *   standing half's side the camera saw is the side the viewer sees.
 * - The corner raised beside it (the fixture's fourth step) folded flat,
 *   then Unfold (0°) on that 3D state, one flap a step, and Refold (180°)
 *   of the precrease left, folded as a line along it is.
 * - Swap on a crease that stands picks it from its other side, whose paper
 *   lies in another plane.
 * - A click on the standing half itself, off every crease, takes its crease.
 *
 * Skipped when the bridge has not been built.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const t = i18n.t.bind(i18n);

let session: FoldSession;
let runtime: InProcessFoldRuntime;
let host: HTMLDivElement;
let root: Root;
const snapshot = () => session.store.getState();
const cursor = () => selectFoldCursorNode(snapshot());

/** An eye above the table on the half on the table's side of the hinge, in the display frame. */
const EYE: Vec3 = [-0.8, -0.7, 1.2];

/** An eye on the standing half's far side, which sees its back. */
const BEHIND: Vec3 = [0.8, -0.7, 1.2];

interface Flow {
  tools: FoldTools;
  seen: FoldFlowPlacedSeenRef;
  /** Where the 3D pane's camera looks from. */
  eye: Vec3;
}

/** The step on screen's scene. */
async function shownScene() {
  const scene = await session.withCursor((engine, at) => engine.scene(at));
  if (scene.status !== 'answered') throw new Error('no scene');
  return scene.value;
}

/** The frame the 3D pane would settle on for `scene` at an orbit. */
function settledAt(scene: FoldPlacedScene, angles: FoldOrbitAngles) {
  const built = foldPlacedMesh(scene.spatial);
  if (!built || built.kind !== 'material') throw new Error('no material mesh');
  const home = foldHomeRotation(scene.view);
  const pivot = foldMeshPivot(built, home);
  const request = foldPlacedCamera(
    FRAME,
    pivot,
    foldOrbitView(angles, foldHomeOrient(home, built.kernel))
  );
  const camera = cameraUniforms(
    request.view,
    [0, 0, 0],
    built.mesh.radius,
    request.width,
    request.height,
    request.principal
  );
  return {
    camera,
    pivot,
    turn: Math.atan2(FRAME.view.ex[1], FRAME.view.ex[0]),
    mesh: built.mesh,
    scene,
    built,
  };
}

/** The canvas over the 3D step on screen, its frame settled, and its picks' planes in. */
async function mount(flow: Flow): Promise<FoldPlacedScene> {
  const scene = await shownScene();
  if (!isPlacedFoldScene(scene)) throw new Error('a flat state on screen');
  const view = {
    cursorId: snapshot().cursor,
    placed: true,
    placedShown: true,
    placedScene: scene,
    index: null,
    markPoints: [],
    marks: [],
  } as unknown as FoldStateView;
  await act(async () => {
    root.render(
      <FoldFlowPlacedCanvas session={session} tools={flow.tools} view={view} seenRef={flow.seen} />
    );
    await settle();
  });
  await act(async () => {
    flow.seen.current?.placed.onSettled(settledAt(scene, lookingFrom(flow.eye)));
    await settle();
  });
  await untilFlow(() => flow.seen.current?.placed.picking, 'the picks');
  return scene;
}

/** The fixture opened at one of its steps, the tools fresh in Existing crease mode. */
async function openedAt(
  step: number,
  eye: Vec3 = EYE,
  example = 'raise-flap-3d.osf'
): Promise<Flow & { document: FoldSequenceDocument }> {
  const document = openedExample(example);
  const id = document.steps[step - 1]?.id ?? null;
  // Up to the step and no further, so a fold made there is appended (fold-insert-step D7).
  const shown = exampleThrough(document, id);
  useWorkspaceStore
    .getState()
    .installFoldSequences(
      [{ document: shown, readOnlyRaw: null }],
      withFoldCursor(initialFoldReaderState(shown.id), shown, id)
    );
  await untilFlow(() => {
    const node = cursor();
    if (node.status === 'broken' || node.status === 'changed')
      throw new Error(`step ${step} ${node.status}: ${JSON.stringify(node)}`);
    return snapshot().cursor === id && node.status === 'ok' && node.summary;
  }, `step ${step}`);
  const tools = createFoldTools();
  tools.selectTool('valley');
  tools.selectLineMode('crease');
  const flow: Flow = { tools, seen: { current: null }, eye };
  await mount(flow);
  return { ...flow, document };
}

/** A click on the crease-pattern pane, once the plane under it is in: what the canvas takes there. */
async function clickSheet(flow: Flow, at: SheetPoint) {
  const point = { x: at[0], y: at[1] };
  await untilFlow(
    () => flow.seen.current?.verbs.hitTest('crease-pattern', point, FOLD_FLOW_RADII)?.pick,
    `a pick at ${at}`
  );
  return clickPane(flow.seen, point, 'crease-pattern');
}

/** The preview once the reach is in: the row's angle and whether there is a step. */
function reachedPreview(flow: Flow) {
  return untilFlow(() => {
    const preview = flow.seen.current?.preview;
    return preview?.angle?.reach && preview.angle.hinge && preview;
  }, 'the reach');
}

/** Set the row's angle, and wait for that angle's own landed answer. */
async function setAngle(flow: Flow, angle: number) {
  await act(async () => {
    flow.seen.current?.verbs.setFoldAngle(angle, 'slider');
    await settle();
  });
  return untilFlow(() => {
    const preview = flow.seen.current?.preview;
    const op = preview?.step?.op;
    return preview && op && 'angle' in op && op.angle === angle && !preview.landing && preview;
  }, `the preview at ${angle}°`);
}

/** The tool window the canvas would show for `preview`. */
function windowOf(flow: Flow, preview: FoldToolPreview) {
  const state = flow.tools.store.getState();
  const verbs = {
    selectTool: () => {},
    selectLineMode: () => {},
    includeFlaps: () => {},
    foldOtherWay: () => {},
    pickFlap: () => {},
    useLine: () => {},
    swapSide: () => {},
    toggleFlap: () => {},
    cancel: () => {},
    commit: () => {},
  };
  const window = foldToolWindow(
    t,
    {
      tool: state.tool,
      lineMode: 'crease',
      readOnly: null,
      picks: state.picks.length,
      preview: foldWindowPreview(state, preview),
    },
    verbs,
    { coarse: false, alt: 'Option' }
  );
  if (!window) throw new Error('no window');
  return window;
}

/** Where the 3D pane draws a sheet point on the paper of the plane holding it. */
function onFoldedPane(flow: Flow, at: SheetPoint) {
  const map = flow.seen.current!.placed.picking!.map;
  const [face] = map.facesAt(at);
  const drawn = face === undefined ? null : map.sheetIn(map.planeOf(face), at);
  if (!drawn) throw new Error(`${at} is not drawn`);
  return drawn;
}

/** Read the crease the folded pane will draw back in the engine's working plane. */
async function expectSquashGuides(flow: Flow) {
  const guides = await untilFlow(() => {
    const value = flow.seen.current?.vertexGuides;
    return value && value.placedCreases.length > 0 && value;
  }, 'the visible squash crease');
  const { preview, placed } = flow.seen.current!;
  const analysis = preview.vertex?.answer?.analysis ?? preview.vertex?.base?.analysis;
  if (analysis?.kind !== 'squash') throw new Error('expected the squash analysis');
  const { frame } = placed.toolView.index!.placed!;
  const map = placed.picking!.map;
  expect(guides.marks?.dots).toHaveLength(1);
  expect(guides.marks?.strokes.length).toBeGreaterThan(0);
  for (const {
    line: [a, b],
    letter,
  } of guides.placedCreases) {
    expect(letter).toBe('valley');
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(1e-7);
    for (const end of [a, b]) {
      const point = map.toPlane(frame, end)!;
      const { n, d } = analysis.lower_crease;
      expect(point.x * n[0] + point.y * n[1]).toBeCloseTo(d, 5);
    }
  }
}

/** The step on screen's op, as the document stores it. */
function committedOp(): FoldOp {
  const document = useWorkspaceStore.getState().foldSequences[0]?.document;
  const step = document?.steps.find((each) => each.id === snapshot().cursor);
  if (!step || !('op' in step) || !step.op) throw new Error('no step on screen');
  return step.op;
}

describe.skipIf(!FOLD_FLOW_AVAILABLE)('changing a fold that stands through the real bridge', () => {
  beforeEach(async () => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    runtime = await foldFlowBridge();
    session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime,
    });
    session.retain();
    await settle();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    session.dispose();
  });

  it('authors a pleat beside a standing strip through four crease-pattern picks and one commit', async () => {
    const flow = await openedAt(1, EYE, 'pleat-on-standing-paper.osf');
    act(() => {
      flow.tools.selectTool('pleat');
      flow.tools.selectLineMode('free');
      flow.tools.setFreeLineSnap(false);
    });
    for (const point of [
      [0.2, 0.65],
      [0.8, 0.65],
    ] as const) {
      expect((await clickSheet(flow, point))?.pick?.placed).toBeDefined();
    }
    const first = await untilFlow(
      () => flow.seen.current?.located,
      'the mountain line on the table'
    );
    for (const point of [
      [0.2, 0.85],
      [0.8, 0.85],
    ] as const) {
      expect((await clickSheet(flow, point))?.pick?.placed).toBeDefined();
    }
    expect(flow.seen.current?.located?.length).toBeGreaterThan(first.length);
    await untilFlow(() => flow.seen.current?.preview.landedPlaced, 'the pleat landing');
    const action = await untilFlow(() => flow.seen.current?.preview.action, 'the pleat arrow');
    const index = flow.seen.current!.placed.toolView.index!;
    expect(foldPlacedPlaneArrow(action, index, 'front')?.pleat?.kinks).toBe(1);
    const before = snapshot().cursor;
    const step = await commitPreviewed(session, flow.seen);
    expect(step.op).toMatchObject({ kind: 'pleat', plane: { seen: 'front' }, resolved: [{}, {}] });
    expect(step.fingerprint).toBe(exampleStep(flow.document, 1).expect);
    act(() => {
      expect(useWorkspaceStore.getState().undoFold()).toBe(true);
    });
    await untilFlow(
      () => snapshot().cursor === before && cursor().status === 'ok',
      'undo of both legs'
    );
    act(() => {
      expect(useWorkspaceStore.getState().redoFold()).toBe(true);
    });
    await untilFlow(() => cursor().fingerprint === step.fingerprint, 'redo of both legs');
  });

  it('inside-reverses just the visible two-layer flap and lets the layer picker include either flap', async () => {
    const flow = await openedAt(3, EYE, 'stacked-reverse-on-standing-paper.osf');
    const { seen, tools } = flow;
    act(() => {
      tools.selectTool('inside-reverse');
      tools.selectLineMode('axiom-2');
      tools.setReverseKind('inside');
    });
    for (const point of [
      [1, 0],
      [0.5, 0.5],
    ] as const) {
      const drawn = onFoldedPane(flow, point);
      await untilFlow(
        () => seen.current?.verbs.hitTest('folded', drawn, FOLD_FLOW_RADII)?.pick,
        'a point on the stack'
      );
      expect((await clickPane(seen, drawn, 'folded'))?.pick?.placed).toBeDefined();
    }
    const ready = () =>
      untilFlow(() => {
        const p = seen.current?.preview;
        return p?.landedPlaced && !p.landing && !p.orderResolution?.waiting && p;
      }, 'the landed reverse fold');
    const first = await ready();
    expect(first.section?.rows).toHaveLength(4);
    const section = first.section!;
    expect(section.flaps).toHaveLength(2);
    const upper = section.rows[0]!.flap;
    const lower = section.rows[3]!.flap;
    expect(upper).not.toBe(lower);
    expect(first.seed).toEqual({ scope: 'flaps', flaps: [section.flaps[upper]] });
    expect(first.reverse?.asked?.analysis.tip).toEqual(section.flaps[upper]!.faces);
    await act(async () => {
      seen.current!.verbs.toggleFlap(lower);
      await settle();
    });
    expect((await ready()).seed).toEqual({ scope: 'all' });
    await act(async () => {
      seen.current!.verbs.toggleFlap(upper);
      await settle();
    });
    expect((await ready()).reverse?.asked?.analysis.tip).toEqual(section.flaps[lower]!.faces);
    await act(async () => {
      tools.setSeed({ scope: 'top' });
      await settle();
    });
    await ready();
    const parent = await session.withCursor((engine, at) => engine.poses(at));
    const committed = await commitPreviewed(session, seen);
    expect(committed.op).toMatchObject({
      kind: 'inside-reverse',
      seed: { scope: 'flaps', at: [section.flaps[upper]!.witness] },
    });
    const after = await session.withCursor((engine, at) => engine.poses(at));
    if (parent.status !== 'answered' || after.status !== 'answered')
      throw new Error('missing flap poses');
    for (const id of section.flaps[lower]!.faces) {
      const before = parent.value.faces.find((f) => f.id === id)!;
      const still = after.value.faces.find((f) => f.id === id)!;
      expect(still.ring).toEqual(before.ring);
      for (const [k, row] of before.pose.r.entries()) {
        row.forEach((value, j) => expect(still.pose.r[k]![j]).toBeCloseTo(value, 9));
        expect(still.pose.t[k]).toBeCloseTo(before.pose.t[k]!, 9);
      }
    }
    act(() => {
      expect(useWorkspaceStore.getState().undoFold()).toBe(true);
    });
    await untilFlow(
      () => snapshot().cursor === flow.document.steps[2]!.id,
      'undo to the stacked tips'
    );
    act(() => {
      expect(useWorkspaceStore.getState().redoFold()).toBe(true);
    });
    await untilFlow(
      () => cursor().fingerprint === committed.fingerprint,
      'replay of the selected flap'
    );
  });

  it('locates both lines of a crimp beside a standing corner and commits the preview', async () => {
    const flow = await openedAt(16, EYE, 'compound-folds-on-standing-paper.osf');
    const expected = exampleStep(flow.document, 16);
    const op = expected.op;
    if (op.kind !== 'crimp' || op.line.via !== 'free' || op.second.via !== 'free')
      throw new Error('expected two crimp lines');
    act(() => {
      flow.tools.selectTool('crimp');
      flow.tools.selectLineMode('free');
      flow.tools.setFreeLineSnap(false);
    });
    for (const p of [...op.line.through, ...op.second.through]) {
      expect((await clickSheet(flow, p))?.pick?.placed).toBeDefined();
    }
    await untilFlow(() => flow.seen.current?.preview.landedPlaced, 'the crimp landing');
    const step = await commitPreviewed(session, flow.seen);
    expect(step.op).toMatchObject({
      kind: 'crimp',
      crimp: 'inside',
      plane: { on: expect.any(Array) },
    });
    expect(step.fingerprint).toBe(expected.expect);
  });

  it('authors the squash by picking the flap on the upright panel', async () => {
    const flow = await openedAt(7, BEHIND, 'squash-on-standing-paper.osf');
    act(() => flow.tools.selectTool('squash'));
    const at = onFoldedPane(flow, [0.1, 0.9]);
    const hover = flow.seen.current!.verbs.hitTest('folded', at, FOLD_FLOW_RADII);
    act(() => flow.seen.current!.squash.onHover(hover));
    const walls = await untilFlow(
      () => flow.seen.current?.squash.placedWalls,
      'both walls under the pointer'
    );
    expect(walls).toHaveLength(2);
    const hit = await clickPane(flow.seen, at);
    expect(hit?.pick?.placed?.seen).toBe('back');
    await untilFlow(() => flow.seen.current?.preview.landedPlaced, 'the squash landing');
    await expectSquashGuides(flow);
    const action = await untilFlow(() => flow.seen.current?.preview.action, 'the squash arrows');
    const index = flow.seen.current!.placed.toolView.index!;
    const push = action.push!;
    const project = (p: { x: number; y: number }) =>
      index.placed!.toPane({ x: action.spatial?.flipped ? -p.x : p.x, y: p.y });
    expect(foldPlacedPlaneArrow(action, index, 'back')?.push).toEqual({
      at: project(push.at),
      toward: project(push.toward),
    });
    const step = await commitPreviewed(session, flow.seen);
    expect(step.op).toMatchObject({ kind: 'squash', plane: { seen: 'back' } });
    expect(step.fingerprint).toBe(exampleStep(flow.document, 7).expect);
  });

  it('squashes the small flat pocket from the folded pane while the opposite corner stands', async () => {
    const flow = await openedAt(4, EYE, 'squash-beside-raised-corner.osf');
    act(() => flow.tools.selectTool('squash'));
    const hit = await clickPane(flow.seen, onFoldedPane(flow, [0.925, 0.833]));
    expect(hit?.pick?.placed?.seen).toBe('back');
    await untilFlow(
      () => flow.seen.current?.preview.landedPlaced,
      'the pocket beside the raised corner'
    );
    await expectSquashGuides(flow);
    const step = await commitPreviewed(session, flow.seen);
    expect(step.fingerprint).toBe(exampleStep(flow.document, 6).expect);
  });

  it('starts at the crease’s angle with nothing to commit, commits 45°, then 180° lays the half flat', async () => {
    const flow = await openedAt(1);
    const hit = await clickSheet(flow, [0.503, 0.5]);
    expect(hit?.pick).toMatchObject({ kind: 'segment', placed: { on: expect.any(Array) } });
    const at = await reachedPreview(flow);
    // The row starts where the crease stands, its own letter taken up, and offers nothing to commit: no step, no refusal.
    expect(at.angle).toMatchObject({ value: 90, hinge: { unchanged: true } });
    expect(at.angle?.reach?.standing).toBe(90);
    expect(at.step).toBeNull();
    expect(at.refused).toBeNull();
    const window = windowOf(flow, at);
    // Its side and its layers are there to choose, as along a line.
    expect(window.movingSide).not.toBeNull();
    expect(window.layers).not.toBeNull();
    expect(window.footer?.commit.disabled).toBe(true);
    expect(window.kind?.options.find((option) => option.value === 'precrease')?.disabled).toBe(
      true
    );
    // Enter there commits nothing, and P keeps the fold: its crease is made already.
    const letter = flow.tools.store.getState().tool;
    let taken = true;
    await act(async () => {
      taken = flow.seen.current!.verbs.commit();
      flow.seen.current!.verbs.selectTool('precrease');
      await settle();
    });
    expect(taken).toBe(false);
    expect(flow.tools.store.getState()).toMatchObject({ tool: letter, swapped: false });
    // S picks the crease from its other side, the half on the table, whose
    // paper lies in another plane: that half turns. S again picks it from
    // the raised half, its letter as it was.
    const firstPick = () => flow.tools.store.getState().picks[0];
    for (const onTheRaisedHalf of [false, true]) {
      let swapped = false;
      await act(async () => {
        swapped = flow.seen.current!.verbs.swapSide();
        await settle();
      });
      expect(swapped).toBe(true);
      expect(firstPick()?.placed?.on?.[0] ?? NaN).toSatisfy(
        (x: number) => x > 0.5 === onTheRaisedHalf
      );
      expect(flow.tools.store.getState()).toMatchObject({ swapped: false, seed: { scope: 'top' } });
      const swappedPreview = await reachedPreview(flow);
      expect(swappedPreview.angle).toMatchObject({
        value: 90,
        hinge: { unchanged: true, made: true },
      });
    }
    expect(flow.tools.store.getState().tool).toBe(letter);

    const opened = await setAngle(flow, 45);
    expect(opened.refused).toBeNull();
    expect(opened.step?.op).toMatchObject({
      line: { via: 'crease' },
      angle: 45,
      seed: { scope: 'flaps' },
    });
    const first = await commitPreviewed(session, flow.seen);
    const stood = first.op;
    if (stood.kind !== 'valley' && stood.kind !== 'mountain') throw new Error(stood.kind);
    // The flap clicked turns: `on` and the stored moving point are on the raised half.
    expect(stood.on?.[0]).toBeGreaterThan(0.5);
    expect(stood.moving).toEqual(stood.on);
    expect(cursor().summary?.spatial).toBe(true);

    // From there, the same crease starts at 45° and folds flat at 180°.
    await mount(flow);
    await clickSheet(flow, [0.503, 0.5]);
    expect((await reachedPreview(flow)).angle).toMatchObject({
      value: 45,
      hinge: { unchanged: true },
    });
    await setAngle(flow, 180);
    const flat = await commitPreviewed(session, flow.seen);
    expect(flat.op).toMatchObject({ line: { via: 'crease' }, angle: 180 });
    expect(cursor().summary?.spatial ?? false).toBe(false);
  });

  it('lays the half on the table up flat, retried with D5’s side: the standing half’s side the camera saw faces the viewer', async () => {
    const flow = await openedAt(1);
    const scene = await shownScene();
    if (!isPlacedFoldScene(scene)) throw new Error('flat');
    const map = flow.seen.current!.placed.picking!.map;
    const [standingFace] = map.facesAt([0.75, 0.5]);
    const standingSeen: FoldPaperSide = map.seen(standingFace!);
    await clickSheet(flow, [0.497, 0.5]);
    await reachedPreview(flow);
    const preview = await setAngle(flow, 180);
    // Retried once with its up; landed flat, nothing refused.
    expect(preview.refused).toBeNull();
    expect(preview.step?.op).toHaveProperty('up');
    const committed = await commitPreviewed(session, flow.seen);
    if (committed.op.kind !== 'valley' && committed.op.kind !== 'mountain')
      throw new Error(committed.op.kind);
    expect(committed.op.on?.[0]).toBeLessThan(0.5);
    const landed = await shownScene();
    if (isPlacedFoldScene(landed)) throw new Error('3D');
    const face = sheetFaceAt(landed, [0.75, 0.5]);
    const [a, b, , d, e] = landed.face_transforms[face!]!;
    expect(a * e - b * d > 0 ? 'front' : 'back').toBe(standingSeen);
  });

  it('folds the raised corner flat, then unfolds it (0°) and refolds it (180°) on the 3D state, one flap a step', async () => {
    const flow = await openedAt(4);
    const corner: SheetPoint = [0.12, 0.12];
    await clickSheet(flow, corner);
    expect((await reachedPreview(flow)).angle?.hinge?.unchanged).toBe(true);
    await setAngle(flow, 180);
    const folded = await commitPreviewed(session, flow.seen);
    expect(folded.op).toMatchObject({ angle: 180 });
    expect(cursor().summary?.spatial).toBe(true);

    // Unfold: the corner folded flat starts at 0°, today's unfold, stored as a fold that stands.
    await mount(flow);
    await clickSheet(flow, corner);
    const unfold = await untilFlow(() => {
      const preview = flow.seen.current?.preview;
      return preview?.step && !preview.landing && preview;
    }, 'the unfold');
    expect(unfold.angle).toMatchObject({ value: 0, along: 'bend', hinge: { unchanged: false } });
    expect(unfold.refused).toBeNull();
    const unfolded = await commitPreviewed(session, flow.seen);
    expect(unfolded.op).toMatchObject({
      line: { via: 'crease' },
      angle: 0,
      seed: { scope: 'flaps' },
    });
    // Its words say the one flap it turns, as today's unfold of one flap does.
    expect(
      foldStepSentence(
        t,
        foldSentenceStepOf(unfolded.op, { report: null, parent: null, child: null })
      )
    ).toBe('Unfold the flap shown.');
    const unfoldedOp = committedOp();
    if (unfoldedOp.kind !== 'valley' && unfoldedOp.kind !== 'mountain')
      throw new Error(unfoldedOp.kind);
    expect(unfoldedOp.on && unfoldedOp.on[0] + unfoldedOp.on[1]).toBeLessThan(0.25);
    expect(cursor().summary?.spatial).toBe(true);

    // Refold: the precrease left starts at 180°, and folds as a line along
    // it does: the side with less paper, the corner, and the tools' layers,
    // here its one layer.
    await mount(flow);
    await clickSheet(flow, corner);
    const refold = await untilFlow(() => {
      const preview = flow.seen.current?.preview;
      return preview?.step && !preview.landing && preview;
    }, 'the refold');
    expect(refold.angle).toMatchObject({ value: 180, along: 'crease', hinge: { made: false } });
    expect(refold.refused).toBeNull();
    const refolded = await commitPreviewed(session, flow.seen);
    expect(refolded.op).toMatchObject({
      line: { via: 'crease' },
      angle: 180,
      seed: { scope: 'all' },
    });
    if (refolded.op.kind !== 'valley' && refolded.op.kind !== 'mountain')
      throw new Error(refolded.op.kind);
    expect(refolded.op.moving && refolded.op.moving[0] + refolded.op.moving[1]).toBeLessThan(0.25);
    expect(cursor().summary?.spatial).toBe(true);
  });

  it('takes up the letter that keeps the crease where it stands, seen from either side, and swings it through flat with the other', async () => {
    for (const [eye, letter] of [
      [EYE, 'valley'],
      [BEHIND, 'mountain'],
    ] as const) {
      const flow = await openedAt(1, eye);
      const map = flow.seen.current!.placed.picking!.map;
      const [standing] = map.facesAt([0.75, 0.5]);
      // From the far side the standing half shows its back, and its valley reads as a mountain.
      expect(map.seen(standing!)).toBe(letter === 'valley' ? 'front' : 'back');
      await clickSheet(flow, [0.503, 0.5]);
      expect(flow.tools.store.getState().tool).toBe(letter);
      expect((await reachedPreview(flow)).angle).toMatchObject({
        value: 90,
        hinge: { unchanged: true },
      });
      // The other letter keeps the row's number: the crease swung through flat to 90° on the other side.
      await act(async () => {
        flow.seen.current!.verbs.selectTool(letter === 'valley' ? 'mountain' : 'valley');
        await settle();
      });
      const swung = await untilFlow(() => {
        const preview = flow.seen.current?.preview;
        return preview?.step && preview.angle?.reach && !preview.landing && preview;
      }, 'the other letter');
      expect(swung.angle).toMatchObject({ value: 90, hinge: { unchanged: false } });
      expect(swung.step?.op).toMatchObject({ angle: 90 });
      act(() => root.unmount());
      root = createRoot(host);
    }
  });

  it('gives back the letter chosen before the pick: after the commit, on Escape, and in another line mode', async () => {
    // From behind the standing half its valley reads as a mountain: Valley in
    // hand, the pick takes up Mountain, the letter that keeps it where it stands.
    const takenUp = async () => {
      const flow = await openedAt(1, BEHIND);
      await clickSheet(flow, [0.503, 0.5]);
      expect(flow.tools.store.getState()).toMatchObject({
        tool: 'mountain',
        chosenLetter: 'valley',
        lineMode: 'crease',
      });
      await reachedPreview(flow);
      return flow;
    };
    const remount = () => {
      act(() => root.unmount());
      root = createRoot(host);
    };

    // The commit: the step stores the crease's own letter; Valley is back in hand.
    const committing = await takenUp();
    await setAngle(committing, 45);
    const committed = await commitPreviewed(session, committing.seen);
    expect(committed.op).toMatchObject({ line: { via: 'crease' }, angle: 45 });
    await untilFlow(
      () => committing.tools.store.getState().picks.length === 0,
      'the commit’s clear'
    );
    expect(committing.tools.store.getState()).toMatchObject({
      tool: 'valley',
      lineMode: 'crease',
      picks: [],
    });
    expect(committing.tools.store.getState().chosenLetter).toBeUndefined();
    remount();

    // Escape, through the canvas's own cancel.
    const escaping = await takenUp();
    let cancelled = false;
    await act(async () => {
      cancelled = escaping.seen.current!.verbs.cancel();
      await settle();
    });
    expect(cancelled).toBe(true);
    expect(escaping.tools.store.getState()).toMatchObject({
      tool: 'valley',
      lineMode: 'crease',
      picks: [],
    });
    remount();

    // Another line mode, through the canvas's verb (the rail and the keys call it).
    const leaving = await takenUp();
    await act(async () => {
      leaving.seen.current!.verbs.selectLineMode('axiom-1');
      await settle();
    });
    expect(leaving.tools.store.getState()).toMatchObject({
      tool: 'valley',
      lineMode: 'axiom-1',
      picks: [],
    });
    expect(leaving.tools.store.getState().chosenLetter).toBeUndefined();
  });

  it('takes the crease a flap stands on when the flap itself is clicked, and nothing on paper with several', async () => {
    const flow = await openedAt(4);
    const seen = flow.seen;
    const hinge = await untilFlow(
      () =>
        seen.current?.verbs.hitTest('crease-pattern', { x: 0.75, y: 0.5 }, FOLD_FLOW_RADII)?.pick,
      'the standing half’s crease'
    );
    expect(hinge).toMatchObject({
      kind: 'segment',
      sheet: [
        [0.5, expect.any(Number)],
        [0.5, expect.any(Number)],
      ],
    });
    // The half on the table has the half and the corner standing on it: no one crease.
    expect(
      seen.current?.verbs.hitTest('crease-pattern', { x: 0.3, y: 0.6 }, FOLD_FLOW_RADII)?.pick ??
        null
    ).toBeNull();
  });

  it('takes a flap clicked on the 3D pane, either half, and starts at its crease’s angle', async () => {
    for (const [sheet, raised] of [
      [[0.75, 0.5], true],
      [[0.25, 0.5], false],
    ] as const) {
      const flow = await openedAt(1);
      const at = onFoldedPane(flow, sheet as unknown as SheetPoint);
      const hit = await untilFlow(
        () => flow.seen.current?.verbs.hitTest('folded', at, FOLD_FLOW_RADII)?.pick,
        `the flap at ${sheet}`
      );
      // The crease the half stands on, at x = ½, and the half clicked is the one that turns.
      expect(hit).toMatchObject({
        kind: 'segment',
        sheet: [
          [0.5, expect.any(Number)],
          [0.5, expect.any(Number)],
        ],
      });
      expect((hit.placed?.on[0] ?? 0.5) > 0.5).toBe(raised);
      await clickPane(flow.seen, at, 'folded');
      expect((await reachedPreview(flow)).angle).toMatchObject({
        value: 90,
        hinge: { unchanged: true },
      });
      act(() => root.unmount());
      root = createRoot(host);
    }
  });

  it('reads the crease’s own angle while the reach is still asked: no 0°, nothing to commit', async () => {
    const flow = await openedAt(1);
    const point = { x: 0.503, y: 0.5 };
    await untilFlow(
      () => flow.seen.current?.verbs.hitTest('crease-pattern', point, FOLD_FLOW_RADII)?.pick,
      'the crease'
    );
    // Every engine call held: the reach cannot answer.
    runtime.hold();
    await clickPane(flow.seen, point, 'crease-pattern');
    const pending = flow.seen.current!.preview;
    expect(pending.angle).toMatchObject({ value: 90, asking: true, hinge: { unchanged: true } });
    expect(pending.step).toBeNull();
    expect(windowOf(flow, pending).footer?.commit.disabled).toBe(true);
    let taken = true;
    await act(async () => {
      taken = flow.seen.current!.verbs.commit();
      await settle();
    });
    expect(taken).toBe(false);
    await act(async () => {
      await runtime.open();
    });
    expect((await reachedPreview(flow)).angle).toMatchObject({
      value: 90,
      hinge: { unchanged: true },
    });
  });

  it('turns the corner folded flat, from whichever side of its crease it is clicked', async () => {
    const flow = await openedAt(4);
    await clickSheet(flow, [0.12, 0.12]);
    await reachedPreview(flow);
    await setAngle(flow, 180);
    await commitPreviewed(session, flow.seen);
    await mount(flow);
    // On the base's side of the crease: the base is held by the half standing on it, so the corner turns.
    const hit = await clickSheet(flow, [0.13, 0.13]);
    const on = hit?.pick?.placed?.on;
    expect(on && on[0] + on[1]).toBeLessThan(0.25);
    const unfold = await untilFlow(() => {
      const preview = flow.seen.current?.preview;
      return preview?.step && !preview.landing && preview;
    }, 'the unfold');
    expect(unfold.angle).toMatchObject({ value: 0, along: 'bend' });
    expect(unfold.refused).toBeNull();
    const unfolded = await commitPreviewed(session, flow.seen);
    if (unfolded.op.kind !== 'valley' && unfolded.op.kind !== 'mountain')
      throw new Error(unfolded.op.kind);
    expect(unfolded.op).toMatchObject({ angle: 0, seed: { scope: 'flaps' } });
    expect(unfolded.op.on && unfolded.op.on[0] + unfolded.op.on[1]).toBeLessThan(0.25);
    expect(unfolded.op.moving).toEqual(unfolded.op.on);
  });

  it('turns a flap standing on a base with others, from whichever side of its crease it is clicked', async () => {
    const flow = await openedAt(4);
    const map = flow.seen.current!.placed.picking!.map;
    const [corner] = map.facesAt([0.05, 0.05]);
    // On the base's side of the raised corner's crease: the base has the half standing on it too, so the corner turns, on its own plane.
    const hit = await clickSheet(flow, [0.13, 0.13]);
    expect(hit?.pick?.placed?.plane).toBe(map.planeOf(corner!));
    const on = hit?.pick?.placed?.on;
    expect(on && on[0] + on[1]).toBeLessThan(0.25);
    expect((await reachedPreview(flow)).angle).toMatchObject({
      value: 90,
      hinge: { unchanged: true },
    });
    const opened = await setAngle(flow, 45);
    expect(opened.refused).toBeNull();
    const stood = (await commitPreviewed(session, flow.seen)).op;
    if (stood.kind !== 'valley' && stood.kind !== 'mountain') throw new Error(stood.kind);
    expect(stood.on && stood.on[0] + stood.on[1]).toBeLessThan(0.25);
  });

  it('lays the half on the table flat against the standing one along a line, with D5’s side from the hook, seen from either side', async () => {
    for (const eye of [EYE, BEHIND]) {
      const flow = await openedAt(1, eye);
      const map = flow.seen.current!.placed.picking!.map;
      const [standing] = map.facesAt([0.75, 0.5]);
      const standingSeen = map.seen(standing!);
      act(() => flow.tools.selectLineMode('free'));
      await settle();
      // A line along the hinge, its ends clicked on the half on the table: in
      // the 3D pane from the eye on its side; from behind the standing half,
      // which hides it there, on the crease-pattern pane.
      const pane = eye === EYE ? 'folded' : 'crease-pattern';
      for (const end of [
        [0.495, 0.01],
        [0.495, 0.99],
      ] as const) {
        const point =
          pane === 'folded'
            ? onFoldedPane(flow, end as unknown as SheetPoint)
            : { x: end[0], y: end[1] };
        await untilFlow(
          () => flow.seen.current?.verbs.hitTest(pane, point, FOLD_FLOW_RADII)?.pick,
          `the end at ${end}`
        );
        await clickPane(flow.seen, point, pane);
      }
      // The line is the half on the table's, which moves.
      expect(flow.tools.store.getState().picks[0]?.placed?.on[0]).toBeLessThan(0.5);
      const located = await untilFlow(() => {
        const preview = flow.seen.current?.preview;
        return preview && (preview.step || preview.refused) && !preview.landing && preview;
      }, 'the line');
      // The half on the table moves: the side with no paper is turned round to it.
      if (located.refused?.refusal.code === 'no_moving_side') {
        act(() => void flow.seen.current!.verbs.swapSide());
        await settle();
      }
      const at90 = await setAngle(flow, 90);
      expect(at90.refused).toBeNull();
      // Retried with the side D5 names: the face at `on` moves, so it is not simply the side the first pick saw.
      expect(at90.step?.op).toMatchObject({ angle: 90, up: expect.any(String) });
      await commitPreviewed(session, flow.seen);
      const landed = await shownScene();
      if (isPlacedFoldScene(landed)) throw new Error('3D');
      const face = sheetFaceAt(landed, [0.75, 0.5]);
      const [a, b, , d, e] = landed.face_transforms[face!]!;
      expect(a * e - b * d > 0 ? 'front' : 'back').toBe(standingSeen);
      act(() => root.unmount());
      root = createRoot(host);
    }
  });

  it('keeps the letter in hand when a crease that stands is an axiom’s reference', async () => {
    for (const mode of ['axiom-3', 'axiom-4'] as const) {
      const flow = await openedAt(1);
      act(() => {
        flow.tools.selectTool('mountain');
        flow.tools.selectLineMode(mode);
      });
      await settle();
      const point = { x: 0.503, y: 0.5 };
      const hit = await untilFlow(
        () => flow.seen.current?.verbs.hitTest('crease-pattern', point, FOLD_FLOW_RADII)?.pick,
        `the reference in ${mode}`
      );
      expect(hit).toMatchObject({ kind: 'segment', placed: expect.anything() });
      await clickPane(flow.seen, point, 'crease-pattern');
      expect(flow.tools.store.getState()).toMatchObject({ tool: 'mountain', lineMode: mode });
      expect(flow.tools.store.getState().picks).toHaveLength(1);
      act(() => root.unmount());
      root = createRoot(host);
    }
  });
});
