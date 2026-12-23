import '../../layer-spread/captureWorker.testSupport';
// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { viewRotationFor } from '@treemaker/origami-simulator';
import { foldPlacedCardCamera } from '../../fold/canvas/placed/foldPlacedPicture';
import { foldPlacedMesh } from '../../fold/canvas/placed/foldPlacedMesh';
import { initialFoldReaderState, withFoldCursor } from '../../fold/document/foldReaderState';
import { sequenceOf, step } from '../../fold/document/foldSequence.fixtures';
import {
  SQUARE_PAPER,
  type FoldPlainOp,
  type FoldSequenceDocument,
  type FoldStepNode,
} from '../../fold/document/foldSequenceDocument';
import { readFoldSequences } from '../../fold/document/foldSequenceFile';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { createFoldEngineIoCalls } from '../../fold/engine/foldEngineIoCalls';
import { isPlacedFoldScene, type FoldPlacedScene } from '../../fold/engine/foldEngineWire';
import { foldSentenceStepOf } from '../../fold/sequence/foldSentenceStep';
import { createFoldSession, type FoldSession } from '../../fold/session/foldSession';
import {
  inProcessFoldRuntime,
  memoryFoldDocument,
  settle,
} from '../../fold/session/foldSession.fixtures';
import { FOLD_SCENE_QUERY } from '../../fold/session/foldStateQueries';
import { selectFoldNode } from '../../fold/session/foldSessionState';
import i18n from '../../i18n';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { folded3dSceneStyleKey } from '../../paper3d/folded3dScene';
import { folded3dWindowView } from '../../paper3d/folded3dWindow';
import {
  DEFAULT_DIAGRAM_STYLE,
  isStep,
  type DiagramFoldStepSource,
  type DiagramStep,
  type SentFoldStep,
} from '../document/diagramDocument';
import { readDiagram, writeDiagram } from '../document/diagramFile';
import { diagramPaperStyle } from '../pictures/diagramPaperStyle';
import { capturedStyleChange } from '../pictures/lighting';
import { stepDiagramStyle } from '../pictures/stepDiagramStyle';
import { storedScene } from '../pictures/storedScene';
import { folded3dSceneMesh } from '../../cp-workspace/folded/folded3dStoredScene';
import { foldDiagramSentence } from './foldDiagramSentence';
import { pullFoldTargets, type FoldPullTarget } from './foldPull';
import { foldStateDiagramCamera } from './foldStep3dCamera';
import { captureFoldStep } from './foldStepCapture';
import { readFoldStep3dView } from './foldStep3dView';

/**
 * A Fold sequence's 3D steps in the Diagram, over the real bridge
 * (`implementation-plans/fold-3d-folds.md`, "Downstream", Phase 4): the
 * fixture's steps (`tests/fixtures/fold-examples/raise-flap-3d.osf`: the
 * right half raised to 90°, then a corner raised beside it, the left half
 * folded up flat against it, or the standing half folded down flat) pulled as
 * the Diagram pulls them, and a pulled 3D step posed through the store.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const FIXTURE = resolve(ROOT, '../../tests/fixtures/fold-examples/raise-flap-3d.osf');
const available = existsSync(WASM) && existsSync(FIXTURE);
const t = i18n.t.bind(i18n);

const RAISE_ID = 'fstep-raise-flap-3d-1';
const LAY_LEFT_ID = 'fstep-raise-flap-3d-2';
const BOOK_ID = 'fstep-raise-flap-3d-3';
const CORNER_ID = 'fstep-raise-flap-3d-4';

/** The diagram's light, which a 3D picture records (`capture3dPicture`). */
const LIGHT = folded3dSceneStyleKey(diagramPaperStyle(DEFAULT_DIAGRAM_STYLE));

const held = vi.hoisted(() => ({ session: null as FoldSession | null }));
vi.mock('../../store/workspaceStore/foldSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => {
    if (!held.session) throw new Error('no test session');
    return held.session;
  },
}));

/** Every object under `value` frozen, so a write to one throws (modules run strict). Typed arrays cannot be, and are left. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !ArrayBuffer.isView(value) && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** The real bridge, in-process; with `frozen`, each scene it answers is frozen, as a check that no reader writes to one. */
async function bridge({ frozen = false }: { frozen?: boolean } = {}) {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return inProcessFoldRuntime(() => {
    const calls = createFoldEngineCalls(new wasm.FoldEngine());
    return frozen ? { ...calls, scene: (state: number) => deepFreeze(calls.scene(state)) } : calls;
  }, wasm.fold_engine_version());
}

function fixture(): FoldSequenceDocument {
  const project = parseNativeProjectFile(readFileSync(FIXTURE, 'utf8'));
  const [sequence] = readFoldSequences(project.workspace.foldSequences);
  if (!sequence) throw new Error('no sequence');
  return sequence.document;
}

let sessions: FoldSession[] = [];
afterEach(() => {
  for (const session of sessions) session.dispose();
  sessions = [];
});

/** A session showing `document`, its path through `cursor`: only the path is replayed. */
async function sessionAt(
  document: FoldSequenceDocument,
  cursor: string,
  frozen = false
): Promise<FoldSession> {
  const source = memoryFoldDocument({
    held: { document, readOnlyRaw: null },
    reader: withFoldCursor(initialFoldReaderState(document.id), document, cursor),
  });
  const session = createFoldSession({ document: source, runtime: await bridge({ frozen }) });
  sessions.push(session);
  session.retain();
  await settle();
  return session;
}

/** The 3D scene of a landed step's state, as the session holds it. */
async function placedOf(session: FoldSession, stepId: string): Promise<FoldPlacedScene> {
  const state = selectFoldNode(session.store.getState(), stepId)?.state;
  if (!state) throw new Error(`${stepId} has not landed`);
  const answer = await session.query(state, FOLD_SCENE_QUERY);
  if (answer.status !== 'answered' || !isPlacedFoldScene(answer.value))
    throw new Error(`${stepId} is not 3D`);
  return answer.value;
}

/** A step's valley or mountain fold, as the sequence stores it. */
function plainOpOf(document: FoldSequenceDocument, stepId: string): FoldPlainOp {
  const node: FoldStepNode | undefined = document.steps.find((each) => each.id === stepId);
  const op = node && 'op' in node ? node.op : undefined;
  if (op?.kind !== 'valley' && op?.kind !== 'mountain')
    throw new Error(`${stepId} is no plain fold`);
  return op;
}

/** Pull `targets` and give each step it sent, in order. */
async function pull(
  session: FoldSession,
  document: FoldSequenceDocument,
  targets: readonly FoldPullTarget[]
) {
  const pulled = await pullFoldTargets(session, document.id, targets, {
    t,
    style: DEFAULT_DIAGRAM_STYLE,
  });
  const steps = pulled.sent.filter((entry): entry is SentFoldStep => !('kind' in entry));
  return { pulled, steps, sources: steps.map((sent) => sent.source as DiagramFoldStepSource) };
}

describe.skipIf(!available)(
  'a Fold sequence’s 3D steps pulled into the Diagram, over the real bridge',
  () => {
    it('pictures a raise on the flat paper it folds from, with its line and arrow, and each 3D state in 3D at its card’s view', async () => {
      const document = fixture();
      const session = await sessionAt(document, CORNER_ID);
      const { pulled, steps, sources } = await pull(session, document, [
        { kind: 'step', step: RAISE_ID, moment: 'before' },
        { kind: 'step', step: CORNER_ID, moment: 'before' },
        { kind: 'step', step: CORNER_ID, moment: 'after' },
      ]);
      expect(pulled).toMatchObject({ failed: 0, placed: [] });
      expect(steps).toHaveLength(3);
      const [raise, corner, finished] = sources as [
        DiagramFoldStepSource,
        DiagramFoldStepSource,
        DiagramFoldStepSource,
      ];

      // The raise is pictured as it always was: flat, with its line and arrow; only its words say where it stops.
      expect(raise.render).toMatchObject({
        mode: 'folded-flat',
        side: 'front',
        rotationDeg: 0,
        foldCase: 1,
      });
      expect(steps[0]!.lifted.annotations.map((mark) => mark.kind)).toEqual([
        'valley-line',
        'valley-arrow',
      ]);
      expect(steps[0]!.text).toBe('Valley fold to 90°.');
      expect(steps[0]!.picture.styleKey).toBeNull();

      // The corner is raised from the standing state: pictured in 3D, at that state's default view, from the front.
      const standing = await placedOf(session, RAISE_ID);
      expect(corner.render).toMatchObject({
        mode: 'folded-3d',
        side: 'front',
        camera: foldStateDiagramCamera(standing),
      });
      expect(steps[1]!.text).toBe('Valley fold to 90°.');
      // In the diagram's light, with no marks: the engine pictures no fold of a 3D parent.
      expect(steps[1]!.picture).toMatchObject({ kind: 'scene', paperScale: null, styleKey: LIGHT });
      expect(steps[1]!.lifted.annotations).toEqual([]);
      const picture = steps[1]!.picture;
      if (picture.kind !== 'scene') throw new Error('not a drawing');
      expect(
        JSON.parse(picture.sceneJson).items.some((item: { kind: string }) => item.kind === 'face')
      ).toBe(true);
      expect(finished.render).toMatchObject({
        mode: 'folded-3d',
        side: 'front',
        camera: foldStateDiagramCamera(await placedOf(session, CORNER_ID)),
      });

      // The default view is the card's: the camera the strip's card of that state is drawn at turns the same way.
      const built = foldPlacedMesh(standing.spatial)!;
      const card = foldPlacedCardCamera(standing, built, built.mesh).rotation;
      const diagram = viewRotationFor(
        folded3dWindowView(corner.render.mode === 'folded-3d' ? corner.render.camera : null)
      );
      card.forEach((value, index) => expect(diagram[index]).toBeCloseTo(value, 9));
    }, 60_000);

    it.each([
      ['the left half folded up flat against the standing half', LAY_LEFT_ID],
      ['the standing half folded down flat onto the left', BOOK_ID],
    ])(
      'says %s by its hinge, as Fold’s strip does, pictured on the standing paper, and the flat state it leaves flat',
      async (_label, stepId) => {
        const document = fixture();
        const session = await sessionAt(document, stepId);
        const { pulled, steps, sources } = await pull(session, document, [
          { kind: 'step', step: stepId, moment: 'before' },
          { kind: 'step', step: stepId, moment: 'after' },
        ]);
        expect(pulled).toMatchObject({ failed: 0, placed: [] });
        // A fold that stands, laid flat: the engine's report of its hinge (90° to 180°) says so (#716).
        expect(steps[0]!.text).toBe('Fold the flap flat.');
        expect(sources[0]!.render).toMatchObject({ mode: 'folded-3d', side: 'front' });
        // Without the report it would read as a fold made new: what the capture said before it passed it.
        const op = plainOpOf(document, stepId);
        expect(
          foldDiagramSentence(
            t,
            foldSentenceStepOf(op, { parent: null, child: null, report: null })
          )
        ).toBe('Valley fold.');
        expect(sources[1]!.render).toMatchObject({
          mode: 'folded-flat',
          side: 'front',
          foldCase: 1,
        });
        expect(steps[1]!.picture.styleKey).toBeNull();
      },
      60_000
    );

    it.each([
      ['the corner raised beside the standing half', CORNER_ID],
      ['the left half folded up flat against it', LAY_LEFT_ID],
      ['the standing half folded down flat', BOOK_ID],
    ])(
      'draws every step of the path to %s, and Pose’s view of each 3D state, without writing to a scene Fold shares',
      async (_label, cursor) => {
        // Every scene the engine answers is frozen: the captures read the session's own answers, which Fold's
        // surfaces read too, and a capture that wrote to one would throw here.
        const document = fixture();
        const session = await sessionAt(document, cursor, true);
        const path = [RAISE_ID, cursor].filter((id, index, ids) => ids.indexOf(id) === index);
        const targets = path.flatMap((id) => [
          { kind: 'step' as const, step: id, moment: 'before' as const },
          { kind: 'step' as const, step: id, moment: 'after' as const },
        ]);
        const { pulled, sources } = await pull(session, document, targets);
        expect(pulled).toMatchObject({ failed: 0, placed: [] });
        expect(sources.some((source) => source.render.mode === 'folded-3d')).toBe(true);
        for (const source of sources) {
          if (source.render.mode !== 'folded-3d') continue;
          const view = await readFoldStep3dView(session, source, t);
          if (!view) throw new Error('no live view of a 3D state');
          expect(Object.isFrozen(view.view.model)).toBe(true);
          // Pose's skins mesh of it, and a capture at another camera: an orbit's.
          expect(folded3dSceneMesh(view.view.model, view.view.aux).kind).toBe('mesh');
          const orbited = await captureFoldStep(
            session,
            {
              ...source,
              render: { ...source.render, camera: { yaw: 0.4, pitch: -0.5, zoom: 1.2 } },
            },
            { t, style: DEFAULT_DIAGRAM_STYLE }
          );
          expect(orbited.status).toBe('captured');
        }
      },
      60_000
    );

    it('reads a 3D step’s letter as its picture shows the paper: a Mountain stored on a turned-over sheet reads Valley', async () => {
      const raise = (
        on: [number, number],
        through: [[number, number], [number, number]]
      ): FoldPlainOp => ({
        kind: 'mountain',
        line: { via: 'free', through },
        moving: on,
        seed: { scope: 'all' },
        landing: { kind: 'outer' },
        angle: 90,
        on,
      });
      // Turned over, the right half raised (a Mountain on the paper's front, a Valley as seen), then a corner of
      // the half on the table raised the same way: its parent is 3D, and its default view shows that half's back.
      const document = sequenceOf([
        step('turn', null, { kind: 'turn', axis: 'vertical' }),
        step(
          'half',
          'turn',
          raise(
            [0.75, 0.5],
            [
              [0.5, 0],
              [0.5, 1],
            ]
          )
        ),
        step(
          'corner',
          'half',
          raise(
            [0.05, 0.05],
            [
              [0, 0.25],
              [0.25, 0],
            ]
          )
        ),
      ]);
      const session = await sessionAt(document, 'corner');
      const { steps, sources } = await pull(session, document, [
        { kind: 'step', step: 'half', moment: 'before' },
        { kind: 'step', step: 'corner', moment: 'before' },
      ]);
      expect(sources.map((source) => source.render.mode)).toEqual(['folded-flat', 'folded-3d']);
      expect(steps.map((sent) => sent.text)).toEqual([
        'Valley fold to 90°.',
        'Valley fold to 90°.',
      ]);
      // The stored letter, which the words said before a 3D parent's sides reached them.
      const corner = plainOpOf(document, 'corner');
      expect(
        foldDiagramSentence(
          t,
          foldSentenceStepOf(corner, { parent: null, child: null, report: null })
        )
      ).toBe('Mountain fold to 90°.');
    }, 60_000);

    it('draws an imported 3D pattern’s one fold taken further as its crease pattern’s instruction, not the one left as it stood', async () => {
      const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
      wasm.initSync({ module: readFileSync(WASM) });
      const raw = new wasm.FoldEngine();
      const calls = { ...createFoldEngineCalls(raw), ...createFoldEngineIoCalls(raw) };
      const ok = <T extends { status: string }>(outcome: T) => {
        if (outcome.status !== 'ok') throw new Error(JSON.stringify(outcome));
        return outcome as Extract<T, { status: 'ok' }>;
      };
      /** The sheet in three strips, their two valley folds at the angles given, imported after `state`. */
      const strips = (state: number, angles: [number, number]) => {
        const text = JSON.stringify({
          vertices_coords: [
            [0, 0],
            [1 / 3, 0],
            [2 / 3, 0],
            [1, 0],
            [1, 1],
            [2 / 3, 1],
            [1 / 3, 1],
            [0, 1],
          ],
          edges_vertices: [
            [0, 1],
            [1, 2],
            [2, 3],
            [3, 4],
            [4, 5],
            [5, 6],
            [6, 7],
            [7, 0],
            [1, 6],
            [2, 5],
          ],
          edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'B', 'B', 'V', 'V'],
          edges_foldAngle: [0, 0, 0, 0, 0, 0, 0, 0, ...angles],
        });
        const opened = ok(calls.importCp({ format: 'fold', text }, { kind: 'after', state }));
        return ok(
          calls.importPick(
            opened.import,
            opened.components.map(() => 0)
          )
        );
      };
      const both = strips(ok(calls.sheet(SQUARE_PAPER)).state, [90, 90]);
      const further = strips(both.state, [90, 120]);
      const document = sequenceOf([
        step('both', null, both.op),
        step('further', 'both', further.op),
      ]);
      const session = await sessionAt(document, 'further');
      const foldsOf = async (stepId: string) => {
        const result = await captureFoldStep(
          session,
          {
            sequence: document.id,
            step: stepId,
            moment: 'before',
            render: { mode: 'crease-pattern', rotationDeg: 0 },
          },
          { t }
        );
        if (result.status !== 'captured') throw new Error(JSON.stringify(result));
        const { captured } = result;
        if (captured.kind !== 'picture' || captured.picture.kind !== 'scene')
          throw new Error('not a drawing');
        return storedScene(captured.picture)!
          .items.flatMap((item) => (item.kind === 'line' && item.role !== 'edge' ? [item] : []))
          .sort((left, right) => left.a[0] - right.a[0])
          .map((item) => item.role);
      };
      expect(await foldsOf('both')).toEqual(['diagram-valley', 'diagram-valley']);
      expect(await foldsOf('further')).toEqual(['valley', 'diagram-valley']);
    }, 60_000);
  }
);

const { useWorkspaceStore } = await import('../../store/workspaceStore/store');
const { foldSessionDocumentSource } = await import('../../store/workspaceStore/foldSession');
const { pullFromFold } = await import('./foldBrowserActions');
const {
  orbitDiagramFoldStep,
  poseDiagramFoldStep,
  poseDiagramFoldStep3d,
  refreshDiagramFoldStep,
  relightDiagramFoldStep,
  spreadDiagramFoldStep3d,
} = await import('./foldStepActions');
const { useFoldStep3dPose } = await import('./useFoldStep3dPose');
const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');

const state = () => useWorkspaceStore.getState();

function onlyStep(): DiagramStep {
  const steps = state().diagram?.steps.filter(isStep) ?? [];
  expect(steps).toHaveLength(1);
  return steps[0]!;
}

const renderOf = () => (onlyStep().source as DiagramFoldStepSource).render;

describe.skipIf(!available)(
  'a pulled 3D step posed in the Diagram (Pose), over the real bridge',
  () => {
    beforeAll(async () => {
      const { loadFold } = await import('../../workspaces/foldGateway');
      await loadFold();
    }, 30_000);

    beforeEach(async () => {
      useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
      held.session = createFoldSession({
        document: foldSessionDocumentSource(useWorkspaceStore),
        runtime: await bridge(),
      });
      held.session.retain();
      await settle();
      // The fixture's first step: the right half stood at 90°.
      const raise = fixture().steps[0]!;
      if (!('op' in raise) || !raise.op) throw new Error('locked');
      const committed = await held.session.commitStep(raise.op);
      if (committed.status !== 'committed') throw new Error(`commit: ${committed.status}`);
      await settle();
    });

    afterEach(() => {
      held.session?.dispose();
      held.session = null;
    });

    it('turns it to the other side, back to its default view, orbits, spreads, and keeps each pose in the file', async () => {
      const raise = state().foldSequences[0]!.document.steps[0]!;
      expect(
        await pullFromFold(
          [{ kind: 'step', step: raise.id, moment: 'after' }],
          { kind: 'end' },
          { via: 'fold' }
        )
      ).toBe(1);
      const id = onlyStep().id;
      const scene = await placedOf(held.session!, raise.id);
      const home = foldStateDiagramCamera(scene);
      expect(renderOf()).toMatchObject({ mode: 'folded-3d', side: 'front', camera: home });
      const pulled = state().diagramHistory.past.length;

      // The other side: the eye opposite, the side named the other.
      expect(await poseDiagramFoldStep3d(id, 'turn-over')).toBe(true);
      expect(renderOf()).toMatchObject({
        side: 'back',
        camera: foldStateDiagramCamera(scene, 'default', 'back'),
      });
      // An orbit the view rested at.
      const orbit = { yaw: 0.3, pitch: -0.4, zoom: 1.2 };
      expect(await orbitDiagramFoldStep(id, orbit)).toBe(true);
      expect(renderOf()).toMatchObject({ side: 'back', camera: orbit });
      // Spread Layers, then its Amount: a spread its solve fails for here (no worker) is drawn at rest and says so.
      expect(await poseDiagramFoldStep3d(id, 'spread-layers')).toBe(true);
      expect(await spreadDiagramFoldStep3d(id, 0.5)).toBe(false);
      // Reset Pose: the state's default view, from the front. A Fold step's pose verb routes a 3D one to the same.
      expect(await poseDiagramFoldStep(id, 'reset')).toBe(true);
      expect(renderOf()).toEqual({ mode: 'folded-3d', side: 'front', camera: home });
      // A quarter turn is no pose of a 3D picture: nothing changes.
      const before = state().diagramHistory.past.length;
      expect(await poseDiagramFoldStep(id, 'rotate-left')).toBe(false);
      expect(state().diagramHistory.past.length).toBe(before);
      // Each pose its own undo step — the other side, the orbit and Reset; Spread Layers, whose solve
      // fails here, left the step as it was — and the file reads the 3D step back as it is.
      expect(before).toBeGreaterThanOrEqual(pulled + 3);
      const loaded = readDiagram(JSON.parse(JSON.stringify(writeDiagram(state().diagram!))))!;
      expect(loaded.document.steps).toEqual(state().diagram!.steps);
      state().undoDiagram();
      expect(renderOf()).toMatchObject({ side: 'back' });
      // Refresh keeps the pose it has.
      state().redoDiagram();
      expect((await refreshDiagramFoldStep(id))?.status).toBe('captured');
      expect(renderOf()).toEqual({ mode: 'folded-3d', side: 'front', camera: home });
      expect(onlyStep().picture).toMatchObject({ styleKey: LIGHT });
      // The diagram's light moved: Refresh draws it in the light the diagram has now, as a linked pattern's is.
      const base = diagramPaperStyle(DEFAULT_DIAGRAM_STYLE);
      expect(
        state().setDiagramStyle({ style: { ...base, light: { ...base.light, azimuth: 200 } } })
      ).toBe(true);
      const relit = folded3dSceneStyleKey(diagramPaperStyle(state().diagram!.style));
      expect(relit).not.toBe(LIGHT);
      expect((await refreshDiagramFoldStep(id))?.status).toBe('captured');
      expect(onlyStep().picture).toMatchObject({ styleKey: relit });
    }, 60_000);

    it('gives it a light of its own, drawn in with its picture as one undo step, kept through a pose, Refresh and the file (diagram-step-light)', async () => {
      const raise = state().foldSequences[0]!.document.steps[0]!;
      expect(
        await pullFromFold(
          [{ kind: 'step', step: raise.id, moment: 'after' }],
          { kind: 'end' },
          { via: 'fold' }
        )
      ).toBe(1);
      const id = onlyStep().id;
      expect(onlyStep().picture).toMatchObject({ styleKey: LIGHT });
      const pulled = state().diagramHistory.past.length;
      const own = { enabled: true, azimuth: 0, elevation: 90, strength: 0.4 };
      const ownKey = folded3dSceneStyleKey(
        diagramPaperStyle(stepDiagramStyle(state().diagram!.style, { light: own }))
      );
      expect(ownKey).not.toBe(LIGHT);

      expect((await relightDiagramFoldStep(id, own))?.status).toBe('captured');
      expect(onlyStep()).toMatchObject({ light: own, picture: { styleKey: ownKey } });
      expect(state().diagramHistory.past.length).toBe(pulled + 1);
      expect(state().diagramHistory.past.at(-1)?.label).toBe('Change light');
      // Undo takes the light and its picture back together; redo gives both.
      state().undoDiagram();
      expect(onlyStep().light).toBeUndefined();
      expect(onlyStep().picture).toMatchObject({ styleKey: LIGHT });
      state().redoDiagram();
      expect(onlyStep()).toMatchObject({ light: own, picture: { styleKey: ownKey } });

      // A pose is drawn in it too.
      expect(await poseDiagramFoldStep3d(id, 'turn-over')).toBe(true);
      expect(onlyStep().picture).toMatchObject({ styleKey: ownKey });
      // The diagram's light moves: this step is not behind it, and Refresh keeps its own.
      const base = diagramPaperStyle(DEFAULT_DIAGRAM_STYLE);
      expect(
        state().setDiagramStyle({ style: { ...base, light: { ...base.light, azimuth: 200 } } })
      ).toBe(true);
      expect(capturedStyleChange(onlyStep(), state().diagram!.style)).toBeNull();
      expect((await refreshDiagramFoldStep(id))?.status).toBe('captured');
      expect(onlyStep()).toMatchObject({ light: own, picture: { styleKey: ownKey } });
      // The file reads it back as it is.
      const loaded = readDiagram(JSON.parse(JSON.stringify(writeDiagram(state().diagram!))))!;
      expect(loaded.document.steps).toEqual(state().diagram!.steps);

      // Back to the diagram's light: drawn in the one the diagram has now.
      expect((await relightDiagramFoldStep(id, null))?.status).toBe('captured');
      expect(onlyStep().light).toBeUndefined();
      expect(onlyStep().picture).toMatchObject({
        styleKey: folded3dSceneStyleKey(diagramPaperStyle(state().diagram!.style)),
      });
    }, 60_000);

    it('keeps one undo step for a drag of the live view that pauses, and none for a capture a press stopped', async () => {
      const raise = state().foldSequences[0]!.document.steps[0]!;
      expect(
        await pullFromFold(
          [{ kind: 'step', step: raise.id, moment: 'after' }],
          { kind: 'end' },
          { via: 'fold' }
        )
      ).toBe(1);
      const id = onlyStep().id;
      const pulled = state().diagramHistory.past.length;
      const source = onlyStep().source as DiagramFoldStepSource;

      // A capture stopped by its signal (a press on the view): nothing lands, and nothing is said.
      const stopped = new AbortController();
      stopped.abort();
      const posed = {
        ...renderOf(),
        camera: { yaw: 0.3, pitch: -0.4, zoom: 1.2 },
      } as DiagramFoldStepSource['render'];
      const outcome = await state().captureDiagramFoldStep(id, {
        sequence: source.sequence,
        step: source.step,
        moment: source.moment,
        render: posed,
        label: 'Adjust pose',
        signal: stopped.signal,
      });
      expect(outcome).toEqual({ status: 'discarded' });
      expect(state().diagramHistory.past.length).toBe(pulled);
      expect(state().diagramCaptures).toEqual({});

      // A drag of the live view, through Pose's own hook: it pauses longer than the rest twice with the button down.
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      let pose: ReturnType<typeof useFoldStep3dPose> = null;
      function Harness() {
        pose = useFoldStep3dPose(onlyStep(), true);
        return null;
      }
      const host = document.createElement('div');
      const root = createRoot(host);
      await act(async () => root.render(createElement(Harness)));
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const last = { yaw: 0.9, pitch: -0.5, zoom: 1.1 };
      try {
        await act(async () => {
          pose!.onOrbitGesture(true);
          pose!.onCamera({ yaw: 0.2, pitch: -0.3, zoom: 1 });
          await wait(600);
          pose!.onCamera({ yaw: 0.5, pitch: -0.4, zoom: 1 });
          await wait(600);
          pose!.onCamera(last);
        });
        expect(state().diagramHistory.past.length).toBe(pulled);
        await act(async () => {
          pose!.onOrbitGesture(false);
          await wait(450);
          for (
            let tries = 0;
            tries < 200 && state().diagramHistory.past.length === pulled;
            tries += 1
          )
            await wait(25);
          // Anything else the drag would have queued has had its chance to land.
          await wait(600);
        });
        expect(state().diagramHistory.past.length).toBe(pulled + 1);
        expect(renderOf()).toMatchObject({ mode: 'folded-3d', camera: last });
      } finally {
        await act(async () => root.unmount());
      }
    }, 60_000);
  }
);
