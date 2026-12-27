import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TFunction } from 'i18next';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { initCpWasm } from '../../engine/oristudioCpTestSupport';
import {
  document_snapshot,
  export_fold,
  free_document,
  load_cp,
  load_fold_file,
} from '../../generated/oristudio-cp-wasm/oristudio_cp_wasm';
import { foldMagnitudeToDegrees } from '../../lib/foldAngle';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { DEFAULT_PAPER_STYLE, setPaperStyleField } from '../../lib/paper/paperStyle';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import { FOLD_SAMPLES } from '../engine/foldEngineIoSamples';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import { updateFoldCollapse } from '../document/foldSequenceEdits';
import {
  readFoldSequence,
  readFoldSequences,
  writeFoldSequence,
} from '../document/foldSequenceFile';
import {
  createFoldSequence,
  type FoldPaperShape,
  type FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import { createFoldStartingSheetFlow } from './foldStartingSheet';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import { inProcessFoldRuntime, memoryFoldDocument, settle } from '../session/foldSession.fixtures';
import { selectFoldCursorNode } from '../session/foldSessionState';
import { foldImportFileSource } from './foldImportFiles';
import {
  createFoldImportFlow,
  type FoldImportFlow,
  type FoldImportFlowState,
} from './foldImportFlow';
import { foldHeldOnPaper } from './foldHeldSpot';
import type { FoldHeldOnPaper } from '../engine/foldEngineIoWire';
import { flatSceneOf, type FoldIsometry, type FoldScene } from '../engine/foldEngineWire';
import { foldFilePicture } from './foldFilePicture';
import {
  foldSequenceFile,
  foldStepsTarget,
  sendFoldSequenceToEdit,
  type FoldHandOffDeps,
} from './foldHandOffs';
import { foldStatePictureUrl } from '../canvas/foldStatePicture';
import { lookingFrom } from '../canvas/placed/foldPlacedPicks.fixtures';

/**
 * Import CP and the hand-offs over the real bridge, in-process: the flow and
 * the hand-offs exactly as the app runs them, over the session and the
 * engine the worker runs — samples and a fixture `.cp` imported into an
 * empty sequence and committed as they landed, a pattern with several orders
 * pictured and chosen, a refusal said, then the sequence sent to Edit (which
 * the CP kernel's own loader reads back), as FOLD and as pages; and a path
 * through 3D states as FOLD, its 3D states as 3D frames, with its picture.
 *
 * Skipped when either bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds them before the web tests run.
 */
const ROOT = process.cwd();
const FOLD_WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const CP_WASM = resolve(ROOT, 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');
const FIXTURES = resolve(ROOT, '../../tests/fixtures');
const available = existsSync(FOLD_WASM) && existsSync(CP_WASM);

const t = ((_key: string, english: string, values?: Record<string, unknown>) =>
  english.replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
    String(values?.[name] ?? '')
  )) as unknown as TFunction;

/** A square creased with a plus, neither crease's letter known: several orders. */
const PLUS = JSON.stringify({
  vertices_coords: [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [0.5, 0],
    [1, 0.5],
    [0.5, 1],
    [0, 0.5],
    [0.5, 0.5],
  ],
  edges_vertices: [
    [0, 4],
    [4, 1],
    [1, 5],
    [5, 2],
    [2, 6],
    [6, 3],
    [3, 7],
    [7, 0],
    [4, 8],
    [8, 6],
    [7, 8],
    [8, 5],
  ],
  edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'B', 'B', 'U', 'U', 'U', 'U'],
});

let sessions: FoldSession[] = [];
let flows: FoldImportFlow[] = [];
afterEach(() => {
  for (const flow of flows) flow.dispose();
  for (const session of sessions) session.dispose();
  flows = [];
  sessions = [];
});

async function setup() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(FOLD_WASM) });
  const runtime = inProcessFoldRuntime(() => {
    const engine = new wasm.FoldEngine();
    return { ...createFoldEngineCalls(engine), ...createFoldEngineIoCalls(engine) };
  }, wasm.fold_engine_version());
  const source = memoryFoldDocument();
  const session = createFoldSession({ document: source, runtime });
  sessions.push(session);
  const flow = createFoldImportFlow({ session, editFoldedFigure: async () => null });
  flows.push(flow);
  return { runtime, source, session, flow };
}

/** Wait for the flow to stop working. */
async function settled(flow: FoldImportFlow): Promise<FoldImportFlowState> {
  for (let round = 0; round < 200; round += 1) {
    const state = flow.store.getState();
    if (state.phase !== 'working') {
      if (
        state.phase !== 'choosing' ||
        [...state.previews.values()].every((p) => p.status !== 'working')
      ) {
        await settle();
        return flow.store.getState();
      }
    }
    await settle(1);
  }
  return flow.store.getState();
}

/** Whether sheet point `p` lies inside the convex polygon `ring`, either way round. */
function inside(
  ring: readonly { x: number; y: number }[],
  [x, y]: readonly [number, number]
): boolean {
  let sign = 0;
  for (const [index, a] of ring.entries()) {
    const b = ring[(index + 1) % ring.length]!;
    const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (Math.abs(cross) < 1e-12) return false;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return ring.length >= 3;
}

/**
 * Whether the face of `scene` under sheet point `at` is kept where the sheet
 * has it: its map from the sheet into the scene is the view's own, so it is
 * the face that holds still.
 */
function holdsStill(scene: FoldScene, at: readonly [number, number]): boolean {
  const face = scene.faces.findIndex((candidate) =>
    inside(
      candidate.points.map((k) => scene.sheet_points[k]!),
      at
    )
  );
  const same = (a: FoldIsometry, b: FoldIsometry) =>
    a.every((value, k) => Math.abs(value - b[k]!) < 1e-9);
  return face >= 0 && same(scene.face_transforms[face]!, scene.view_transform);
}

function handOffDeps(session: FoldSession) {
  const sent: string[] = [];
  const deps: FoldHandOffDeps = {
    session,
    t,
    title: () => 'Imported',
    blocked: vi.fn(),
    sendToEdit: async (payload) => {
      sent.push(payload.text);
      return true;
    },
    openSentFigure: vi.fn(async () => true),
    sentToEdit: vi.fn(),
  };
  return { deps, sent };
}

/** An SVG data URL's drawing. */
const drawingOf = (url: string | null) => decodeURIComponent(url?.split(',')[1] ?? '');

describe.skipIf(!available)('Import CP and the hand-offs over the built bridge', () => {
  beforeAll(async () => {
    await initCpWasm();
  });

  it('sends only the creases present at the selected step, including when revisiting an earlier step', async () => {
    const { source, session } = await setup();
    const document = sequenceOf([
      step('first', null, { ...valleyAt(0.5), kind: 'precrease', direction: 'valley' }),
      step('last', 'first', { ...valleyAt(0.25), kind: 'precrease', direction: 'mountain' }),
    ]);
    const reader = initialFoldReaderState(document.id);
    source.set({
      held: { document, readOnlyRaw: null },
      reader: withFoldCursor(reader, document, 'last'),
    });
    const { deps, sent } = handOffDeps(session);
    for (const [cursor, count] of [
      ['last', 2],
      ['first', 1],
    ] as const) {
      source.set({ reader: withFoldCursor(reader, document, cursor) });
      await expect(sendFoldSequenceToEdit(deps)).resolves.toBe(true);
      const fold = JSON.parse(sent.at(-1)!) as { edges_assignment: string[] };
      expect(fold.edges_assignment.filter((assignment) => assignment !== 'B')).toEqual(
        Array(count).fill('U')
      );
      // The CP kernel can read the exact payload handed to Edit.
      const handle = load_fold_file(sent.at(-1)!);
      try {
        const snapshot = document_snapshot(handle) as OristudioCpDocumentSnapshot;
        expect(snapshot.crease_pattern.line_segments).toHaveLength(4 + 3 * count);
      } finally {
        free_document(handle);
      }
    }
    expect(deps.blocked).not.toHaveBeenCalled();

    // The file has them, so its picture does, in a style that leaves them out of the model.
    const lines = async (visible: boolean) => {
      const style = setPaperStyleField(DEFAULT_PAPER_STYLE, 'auxCreases.visible', visible);
      const { pattern, model } = await foldFilePicture(session, style);
      return [pattern, model].map((url) => drawingOf(url).match(/<(path|line)/g)?.length);
    };
    const [shown, hidden] = [await lines(true), await lines(false)];
    expect(hidden[0]).toBe(shown[0]);
    expect(hidden[1]).toBeLessThan(shown[1]!);
  });

  it('imports each sample into an empty sequence, committed as it landed and replayed to the same state', async () => {
    for (const sample of FOLD_SAMPLES) {
      const { flow, source, session } = await setup();
      await flow.open({ kind: 'sample', sample: sample.id });
      const state = await settled(flow);
      expect(state, sample.id).toMatchObject({ phase: 'done', origin: 'sample' });
      const document = source.read().held?.document as FoldSequenceDocument;
      expect(document.paper.shape).toEqual({ kind: 'square' });
      expect(document.steps).toHaveLength(1);
      const [jump] = document.steps;
      expect(jump && 'op' in jump ? jump.op?.kind : null).toBe('cp-jump');
      const node = selectFoldCursorNode(session.store.getState());
      expect(node.status, sample.id).toBe('ok');
      expect(node.fingerprint).toBe(jump && 'expect' in jump ? jump.expect : null);
      // The step on screen is the state the import landed after a sheet of its
      // own, since let go: its summary is the pattern it brings, which needs none.
      const summarised = await session.withCursor((engine, state) => engine.stepSummary(state));
      expect(summarised, sample.id).toMatchObject({
        status: 'answered',
        value: {
          status: 'ok',
          summary: {
            counts: {
              mountain: node.summary?.creases.mountain,
              valley: node.summary?.creases.valley,
            },
            diff: { added: [], reversed: [], unfolded: [], refolded: [] },
            layers: null,
          },
        },
      });
    }
  });

  it.each([
    { eye: [-1, 0, 0], expected: 'front', edgeOn: false },
    { eye: [1, 0, 0], expected: 'back', edgeOn: false },
    { eye: [0, 0, 1], expected: 'back', edgeOn: true },
  ] as const)(
    'imports a linked square onto a raised panel viewed from $eye',
    async ({ eye, expected, edgeOn }) => {
      const { source, session } = await setup();
      // Stand the right half of a square up, then lift the left half towards it.
      // The right half now anchors the next import and its front faces left.
      const line = {
        via: 'free',
        through: [
          [0.5, 0],
          [0.5, 1],
        ],
      } as const;
      const fold = { ...valleyAt(0.5), line, landing: { kind: 'outer' } } as const;
      const document = sequenceOf([
        step('raise', null, { ...fold, moving: [0.75, 0.5], on: [0.75, 0.5], angle: 90 }),
        step('lift', 'raise', { ...fold, moving: [0.25, 0.5], on: [0.25, 0.5], angle: 45 }),
      ]);
      const reader = withFoldCursor(initialFoldReaderState(document.id), document, 'lift');
      source.set({ held: { document, readOnlyRaw: null }, reader });
      let editRevision = 'selected-square';
      const flow = createFoldImportFlow({
        session,
        orbitOf: () => lookingFrom(eye),
        editFoldedFigure: async () => null,
        projectCp: async () => ({
          source: {
            format: 'cp',
            text: '1 0 0 1 0\n1 1 0 1 1\n1 1 1 0 1\n1 0 1 0 0\n3 0 0.5 1 0.5\n',
          },
          link: { documentId: 'crease-pattern', revision: editRevision },
          current: () => true,
        }),
      });
      flows.push(flow);
      await flow.open({ kind: 'project-cp' });
      if (edgeOn) {
        expect(flow.store.getState()).toMatchObject({
          phase: 'refused',
          refusal: { refused: { refusal: { code: 'import_needs_up' } } },
        });
        expect(source.read().held!.document.steps).toHaveLength(2);
        // A later edit while choosing the side must not replace the pattern already picked.
        editRevision = 'later-edit';
        await flow.chooseUp(expected);
      }
      expect(await settled(flow)).toMatchObject({ phase: 'done' });
      const saved = source.read().held!;
      const jump = saved.document.steps[2]!;
      expect(jump).toMatchObject({
        parent: 'lift',
        op: {
          kind: 'cp-jump',
          origin: 'project_cp',
          up: expected,
          source: { revision: 'selected-square' },
        },
      });
      const committed = selectFoldCursorNode(session.store.getState()).fingerprint;
      source.set({ held: readFoldSequence(writeFoldSequence(saved))!, loadId: 2 });
      await settle(20);
      expect(selectFoldCursorNode(session.store.getState())).toMatchObject({
        status: 'ok',
        fingerprint: committed,
      });
    }
  );

  it('imports a crease pattern file from the fixtures', async () => {
    const { flow, source } = await setup();
    const bytes = new Uint8Array(readFileSync(resolve(FIXTURES, 'oriedita/solution_sample_1.cp')));
    await flow.open({
      kind: 'file',
      name: 'solution_sample_1.cp',
      source: foldImportFileSource('solution_sample_1.cp', bytes),
    });
    const state = await settled(flow);
    if (state.phase === 'choosing') {
      for (let guard = 0; guard < 64; guard++) {
        const next = await settled(flow);
        if (next.phase !== 'choosing') break;
        await flow.accept(next.component);
      }
      await settled(flow);
    }
    expect(flow.store.getState()).toMatchObject({ phase: 'done', origin: 'cp' });
    expect(source.read().held?.document.steps).toHaveLength(1);
  });

  it('pictures each of several orders and commits the one chosen, then hands the sequence off', async () => {
    const { flow, source, session } = await setup();
    await flow.open({ kind: 'file', name: 'plus.fold', source: { format: 'fold', text: PLUS } });
    const state = await settled(flow);
    if (state.phase !== 'choosing') throw new Error(`not choosing: ${state.phase}`);
    expect(state.opened.count.orders).toBeGreaterThan(1);
    const pictures = [...state.previews.values()];
    expect(pictures.length).toBe(1);
    for (const preview of pictures) {
      expect(preview.status).toBe('ready');
      if (preview.status === 'ready')
        expect(foldStatePictureUrl(preview.scene, DEFAULT_PAPER_STYLE)).toMatch(
          /^data:image\/svg\+xml/
        );
    }
    const last = state.opened.components.findIndex((component) => component.orders > 1);
    flow.choose(last, state.opened.components[last]!.orders - 1);
    await settled(flow);
    for (let guard = 0; guard < 64; guard++) {
      const next = await settled(flow);
      if (next.phase !== 'choosing') break;
      await flow.accept(next.component);
    }
    expect(await settled(flow)).toMatchObject({ phase: 'done', origin: 'fold' });
    expect(source.read().held?.document.steps).toHaveLength(1);

    const { deps, sent } = handOffDeps(session);
    await expect(sendFoldSequenceToEdit(deps)).resolves.toBe(true);
    const document = load_fold_file(sent[0]!);
    const snapshot = document_snapshot(document) as OristudioCpDocumentSnapshot;
    free_document(document);
    expect(snapshot.crease_pattern.line_segments.length).toBeGreaterThan(4);

    expect(deps.blocked).not.toHaveBeenCalled();

    const fold = JSON.parse(await foldSequenceFile(session, 'Imported')) as {
      file_title: string;
      file_frames: unknown[];
    };
    expect(fold.file_title).toBe('Imported');
    expect(fold.file_frames).toHaveLength(2);
    const { pattern, model } = await foldFilePicture(session, DEFAULT_PAPER_STYLE);
    for (const drawing of [pattern, model]) expect(drawingOf(drawing)).toContain('<path');

    const failed = vi.fn();
    const steps = foldStepsTarget({
      session,
      t,
      title: 'Imported',
      exportStyle: DEFAULT_PAPER_STYLE,
      failed,
    });
    expect(steps.pages?.list.map((page) => page.label)).toEqual(['Step 1']);
    const page = await steps.buildScene({
      page: 0,
      style: DEFAULT_PAPER_STYLE,
      markHidden: false,
      background: null,
      sheet: { mm: 60 },
    });
    expect(page?.items.length).toBeGreaterThan(4);
    expect(failed).not.toHaveBeenCalled();
  });

  it('exports a path through 3D states, each as a 3D frame, and Edit opens its root with the open angles (raise-flap-3d.osf)', async () => {
    const { source, session } = await setup();
    const project = parseNativeProjectFile(
      readFileSync(resolve(FIXTURES, 'fold-examples/raise-flap-3d.osf'), 'utf8')
    );
    const [held] = readFoldSequences(project.workspace.foldSequences);
    if (!held) throw new Error('the fixture holds no sequence');
    // The reader as the file opens: the newest branch, the right half raised and then the corner beside it.
    source.set({ held, reader: initialFoldReaderState(held.document.id) });
    const text = await foldSequenceFile(session, 'Raised');

    interface Frame {
      frame_attributes: string[];
      vertices_coords: number[][];
      faces_vertices: number[][];
      edges_foldAngle: number[];
      faceOrders?: number[][];
      'oristudio:fold-step': { schema: number; step: number };
      'oristudio:faces_matrix'?: number[][];
      'oristudio:faces_matrix3d'?: number[][];
    }
    const fold = JSON.parse(text) as { file_frames: Frame[] };
    const frames = fold.file_frames;
    expect(frames.map((frame) => frame['oristudio:fold-step'])).toMatchObject([
      { schema: 1, step: 0 },
      { schema: 2, step: 1 },
      { schema: 2, step: 2 },
    ]);
    const open = (frame: Frame) =>
      frame.edges_foldAngle.filter((angle) => angle !== 0 && Math.abs(angle) !== 180);
    expect(frames.map(open)).toEqual([[], [90], [90, 90]]);
    for (const frame of frames.slice(1)) {
      expect(frame.frame_attributes).toEqual(['3D', 'manifold', 'orientable', 'convexFaces']);
      expect(frame.vertices_coords.every((coords) => coords.length === 3)).toBe(true);
      // The raised paper leaves the table.
      expect(frame.vertices_coords.some((coords) => Math.abs(coords[2]!) > 0.1)).toBe(true);
      expect(frame['oristudio:faces_matrix']).toBeUndefined();
      expect(frame['oristudio:faces_matrix3d']).toHaveLength(frame.faces_vertices.length);
      expect(frame['oristudio:faces_matrix3d']!.every((matrix) => matrix.length === 12)).toBe(true);
      // Nothing stacks: no coplanar pair to order.
      expect(frame.faceOrders ?? []).toEqual([]);
    }
    expect(frames[0]!.frame_attributes).toContain('2D');
    expect(frames[0]!['oristudio:faces_matrix']).toHaveLength(frames[0]!.faces_vertices.length);

    // Edit's kernel opens the file's root: the last state's creases, the two open ones at 90°.
    const document = load_fold_file(text);
    const snapshot = document_snapshot(document) as OristudioCpDocumentSnapshot;
    free_document(document);
    const magnitudes = snapshot.crease_pattern.line_segments
      .map((segment) => segment.fold_magnitude)
      .filter((magnitude): magnitude is number => magnitude != null)
      .map(foldMagnitudeToDegrees);
    expect(magnitudes).toEqual([90, 90]);

    // The model as it stands in space, not flat, over the pattern.
    const { pattern, model } = await foldFilePicture(session, DEFAULT_PAPER_STYLE);
    for (const drawing of [pattern, model]) expect(drawingOf(drawing)).toContain('<path');
  });

  it('replays linked snapshots offline and marks affected descendants after an explicit update', async () => {
    const { source, session } = await setup();
    const half = JSON.stringify({
      vertices_coords: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0.5, 0],
        [0.5, 1],
      ],
      edges_vertices: [
        [0, 4],
        [4, 1],
        [1, 2],
        [2, 5],
        [5, 3],
        [3, 0],
        [4, 5],
      ],
      edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'V'],
    });
    const link = { documentId: 'crease-pattern', revision: 'saved' };
    const flow = createFoldImportFlow({
      session,
      editFoldedFigure: async () => null,
      projectCp: async () => ({
        source: { format: 'fold', text: half },
        link,
        current: () => true,
      }),
    });
    flows.push(flow);
    await flow.open({ kind: 'project-cp' });
    expect((await settled(flow)).phase).toBe('done');
    const held = source.read().held!;
    const collapse = held.document.steps[0]!;
    if (collapse.op?.kind !== 'cp-jump') throw new Error('Expected linked collapse');
    expect(collapse.op.source).toEqual(link);
    const before = selectFoldCursorNode(session.store.getState()).fingerprint;
    // Reopen with no live source adapter. Replay uses only the embedded CP/order.
    const saved = readFoldSequence(JSON.parse(JSON.stringify(writeFoldSequence(held))))!;
    source.set({ held: saved, loadId: 2 });
    await settle(20);
    expect(selectFoldCursorNode(session.store.getState()).fingerprint).toBe(before);
    const child = source.commit(
      { parent: collapse.id, op: { kind: 'turn', axis: 'vertical' } },
      2
    )!;
    await settle(20);
    const childFingerprint = selectFoldCursorNode(session.store.getState()).fingerprint!;
    const branch = source.commit(
      {
        parent: collapse.id,
        op: {
          kind: 'unfold',
          crease: [0.5, 0.25],
          direction: 'valley',
          seed: { scope: 'depth', at: [0.25, 0.25], layers: 1 },
        },
      },
      2
    )!;
    await settle(20);
    expect(session.store.getState().nodes.get(branch)?.status).toBe('ok');
    const doc = source.read().held!.document;
    const expectedDoc = {
      ...doc,
      steps: doc.steps.map((node) =>
        node.id === child ? { ...node, expect: childFingerprint } : node
      ),
    };
    source.set({ held: { document: expectedDoc, readOnlyRaw: null } });
    await settle(10);
    const simple = JSON.stringify({
      vertices_coords: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
      ],
      edges_assignment: ['B', 'B', 'B', 'B'],
    });
    const update = createFoldImportFlow({
      session,
      editFoldedFigure: async () => null,
      projectCp: async () => ({
        source: { format: 'fold', text: simple },
        link: { ...link, revision: 'new' },
        at: null,
        current: () => true,
        replace: (landed) => {
          const document = updateFoldCollapse(
            expectedDoc,
            collapse.id,
            collapse.op as import('../document/foldSequenceDocument').FoldCpJumpOp,
            landed.op,
            landed.fingerprint
          );
          source.set({ held: { document, readOnlyRaw: null } });
          return document !== expectedDoc;
        },
      }),
    });
    flows.push(update);
    await update.open({ kind: 'project-cp', stepId: collapse.id });
    expect(await settled(update)).toMatchObject({ phase: 'done', stepId: collapse.id });
    await settle(20);
    expect(source.read().held!.document.steps).toHaveLength(3);
    expect(source.read().held!.document.steps[1]).toMatchObject({ expect: childFingerprint });
    expect(session.store.getState().nodes.get(branch)).toMatchObject({ status: 'broken' });
    // The other branch remains in the document with its old expectation.
    source.set({
      reader: withFoldCursor(source.read().reader!, source.read().held!.document, child),
    });
    await settle(20);
    expect(session.store.getState().nodes.get(child)).toMatchObject({ status: 'changed' });
  });

  it('holds still the face under a spot picked in Edit on a first import, and the saved step holds it again', async () => {
    // The pleated strip as Edit hands a sheet to Fold: the CP kernel's FOLD of
    // it, which the kernel's reader moves and scales into its frame again.
    const handle = load_cp(
      readFileSync(resolve(FIXTURES, 'oristudio-cp/pleated-strip.cp'), 'utf8'),
      'strip'
    );
    const text = export_fold(handle);
    free_document(handle);
    const link = { documentId: 'crease-pattern', revision: 'saved' };
    /** The strip imported into an empty sequence holding `held`: its step, fingerprint and picture. */
    const importStrip = async (held?: FoldHeldOnPaper) => {
      const { source, session } = await setup();
      const flow = createFoldImportFlow({
        session,
        editFoldedFigure: async () => null,
        projectCp: async () => ({
          source: { format: 'fold', text },
          link,
          current: () => true,
          ...(held ? { held } : {}),
        }),
      });
      flows.push(flow);
      await flow.open({ kind: 'project-cp' });
      expect(await settled(flow)).toMatchObject({ phase: 'done', origin: 'project_cp' });
      const [jump] = source.read().held!.document.steps;
      if (jump?.op?.kind !== 'cp-jump') throw new Error('an import lands a cp-jump');
      const scene = await session.withCursor((engine, state) => engine.scene(state));
      if (scene.status !== 'answered') throw new Error('the step has a picture');
      // The strip folds flat: its picture is a flat scene.
      const flat = flatSceneOf(scene.value);
      if (!flat) throw new Error('the strip lands flat');
      return {
        source,
        session,
        op: jump.op,
        scene: flat,
        fingerprint: selectFoldCursorNode(session.store.getState()).fingerprint,
      };
    };

    const middle = await importStrip();
    expect(middle.op).not.toHaveProperty('heldAt');
    // Inside face 8 of Edit's fold of the strip, (−40, 40) on its paper
    // (−100..100 across, −160..160 down): across the paper from face 9, which
    // holds the middle (`tests/fixtures`' evidence, hold-still-face).
    const held = foldHeldOnPaper(
      { x: -40, y: 40 },
      { minX: -100, minY: -160, maxX: 100, maxY: 160 }
    )!;
    const picked = await importStrip(held);
    const heldAt = picked.op.heldAt;
    if (!heldAt) throw new Error('the step keeps the spot it held');
    expect(holdsStill(picked.scene, heldAt)).toBe(true);
    expect(holdsStill(middle.scene, heldAt)).toBe(false);
    // The paper shows its other side: another state.
    expect(picked.fingerprint).not.toBe(middle.fingerprint);

    // Saved and opened again, the step replays holding the same face.
    const written = JSON.parse(JSON.stringify(writeFoldSequence(picked.source.read().held!))) as {
      steps: { op: Record<string, unknown> }[];
    };
    expect(written.steps[0]!.op.heldAt).toEqual(heldAt);
    picked.source.set({ held: readFoldSequence(written)!, loadId: 2 });
    await settle(20);
    expect(selectFoldCursorNode(picked.session.store.getState())).toMatchObject({
      status: 'ok',
      fingerprint: picked.fingerprint,
    });

    // The same step from before held faces, no `heldAt`, replays as it always did: the middle held.
    delete written.steps[0]!.op.heldAt;
    picked.source.set({ held: readFoldSequence(written)!, loadId: 3 });
    await settle(20);
    expect(selectFoldCursorNode(picked.session.store.getState()).fingerprint).toBe(
      middle.fingerprint
    );
  });

  it('says why a pattern that does not fold flat was refused', async () => {
    const { flow, source } = await setup();
    const bytes = new Uint8Array(readFileSync(resolve(FIXTURES, 'precrease/divergence-1.cp')));
    await flow.open({
      kind: 'file',
      name: 'divergence-1.cp',
      source: foldImportFileSource('divergence-1.cp', bytes),
    });
    const state = await settled(flow);
    expect(state).toMatchObject({ phase: 'refused', refusal: { kind: 'engine' } });
    expect(source.commits).toEqual([]);
  });
});

describe.skipIf(!available)('Import starting sheet over the built bridge', () => {
  /** A FOLD file of `corners` as its border, with a crease across it no fold could make. */
  const outline = (corners: [number, number][]) =>
    JSON.stringify({
      vertices_coords: [...corners, [0.1, 0.1], [0.2, 0.9]],
      edges_vertices: [
        ...corners.map((_, i) => [i, (i + 1) % corners.length]),
        [corners.length, corners.length + 1],
      ],
      edges_assignment: [...corners.map(() => 'B'), 'M'],
    });

  it('takes a hexagon’s outline as a sheet the engine then starts a sequence on', async () => {
    const { session, source } = await setup();
    const adopted: FoldPaperShape[] = [];
    const flow = createFoldStartingSheetFlow({
      session,
      adopt: (shape) => (adopted.push(shape), true),
    });
    const h = Math.sqrt(3) / 2;
    await flow.open({
      kind: 'file',
      name: 'hexagon.fold',
      source: {
        format: 'fold',
        text: outline([
          [-1, 0],
          [-0.5, -h],
          [0.5, -h],
          [1, 0],
          [0.5, h],
          [-0.5, h],
        ]),
      },
    });
    await settle();
    expect(flow.store.getState()).toMatchObject({ phase: 'done', changed: true });
    const [shape] = adopted;
    expect(shape?.kind).toBe('polygon');
    if (shape?.kind !== 'polygon') throw new Error('a polygon sheet');
    expect(shape.points).toHaveLength(6);
    // The sheet replays: a sequence on it lands its flat sheet.
    const document = { ...createFoldSequence({ shape, startSide: 'front' }, 'Hexagon'), steps: [] };
    source.set({
      held: { document, readOnlyRaw: null },
      reader: withFoldCursor(initialFoldReaderState(document.id), document, null),
    });
    await settle(20);
    expect(session.store.getState().sheet.status).toBe('ok');
    flow.dispose();
  });

  it('refuses an L, which the engine folds no sheet of, before anything changes', async () => {
    const { session } = await setup();
    const adopt = vi.fn(() => true);
    const flow = createFoldStartingSheetFlow({ session, adopt });
    await flow.open({
      kind: 'file',
      name: 'ell.fold',
      source: {
        format: 'fold',
        text: outline([
          [0, 0],
          [2, 0],
          [2, 1],
          [1, 1],
          [1, 2],
          [0, 2],
        ]),
      },
    });
    await settle();
    expect(flow.store.getState()).toMatchObject({
      phase: 'refused',
      refusal: { code: 'sheet_not_convex' },
    });
    expect(adopt).not.toHaveBeenCalled();
    flow.dispose();
  });
});
