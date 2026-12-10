import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  OristudioCpFoldedPaperScene,
  OristudioCpFoldSource,
} from '../../engine/oristudioCpTypes';
import { layerOrderSceneRelations } from '../../layer-order/engine/layerOrderSceneRelations';
import type {
  LayerCommitted,
  LayerOpenOutcome,
  LayerStacks,
} from '../../layer-order/engine/layerOrderWire';
import type { FoldOrbitAngles } from '../canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW } from '../canvas/placed/foldPlacedViews';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import {
  createFoldSequence,
  isLockedStep,
  type FoldCpJumpOp,
  type FoldPaperSide,
  type FoldPlainOp,
  type FoldRotate3dOp,
  type FoldSequenceDocument,
  type FoldStepNode,
} from '../document/foldSequenceDocument';
import { readFoldSequence, writeFoldSequence } from '../document/foldSequenceFile';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import type { FoldHeldOnPaper, FoldImportLayerOpening } from '../engine/foldEngineIoWire';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import { inProcessFoldRuntime, memoryFoldDocument, settle } from '../session/foldSession.fixtures';
import { selectFoldCursorNode } from '../session/foldSessionState';
import { foldImportFileSource } from './foldImportFiles';
import {
  createFoldImportFlow,
  type FoldImportFlow,
  type FoldImportFlowState,
  type FoldImportLayerOrderAnswer,
  type FoldImportLayerOrderAsk,
} from './foldImportFlow';
import { foldImportViewedSide } from './foldImportUp';
import { foldCursorReady } from './foldSessionWaits';

/**
 * Import CP choosing its order in the Layer order dialog over the built
 * bridge (`implementation-plans/layer-order-dialog.md`, row H10): the flow as
 * the app runs it, over the session and the engine Fold's worker runs, and a
 * second engine standing in for the dialog's own worker, which opens on what
 * the import hands it and commits a constraint, as a user's Add does.
 *
 * What holds, on kabuto and `solution_sample_1`: the dialog opens on the
 * import's default order, held whole; Apply lands one step whose state is
 * the one Fold's own chooser lands for the order the dialog shows, stack for
 * stack; an Apply that changed nothing lands the default pick; an Apply the
 * dialog's Rotate or Side moved stores the step itself turned or turned over
 * (`implementation-plans/fold-import-dialog-side.md`), and replays to it.
 *
 * And the Hold still pin (`implementation-plans/hold-still-face.md`,
 * P8–P11), from either start side: an Apply after it picked a face across
 * the paper lands the state a fresh import into an empty sequence holding
 * that spot lands for one of its orders, keeping the spot; after a step the
 * opening offers no pin.
 *
 * And the dialog's Side after 3D models and 3D turns
 * (`implementation-plans/fold-3d-hold-still.md`): after the sheet, a flat
 * fold, a 3D fold, a 3D turn, and a 3D turn that shows the eye the table's
 * underside, so that the import lays back face on from below (L13), an
 * Apply from the other side lands showing that side, after a 3D state
 * keeping the side of its root the folder sees (`foldImportViewedSide`, the
 * turned model's after a turn); and a sequence holding such an import after
 * either turn saves, reopens and replays to the same states.
 *
 * Skipped when the Fold bridge has not been built.
 */
const ROOT = process.cwd();
const FOLD_WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const FIXTURES = resolve(ROOT, '../../tests/fixtures');
const available = existsSync(FOLD_WASM);

type Wasm = typeof import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');

let sessions: FoldSession[] = [];
let flows: FoldImportFlow[] = [];
afterEach(() => {
  for (const flow of flows) flow.dispose();
  for (const session of sessions) session.dispose();
  flows = [];
  sessions = [];
});

async function bridge(): Promise<Wasm> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(FOLD_WASM) });
  return wasm;
}

function file(relative: string) {
  const name = relative.split('/').at(-1)!;
  const source = foldImportFileSource(
    name,
    new Uint8Array(readFileSync(resolve(FIXTURES, relative)))
  );
  if (!source) throw new Error(`${relative}: no format`);
  return { kind: 'file' as const, name, source };
}

/** Wait for the flow to stop working. */
async function settled(flow: FoldImportFlow): Promise<FoldImportFlowState> {
  for (let round = 0; round < 400; round += 1) {
    const phase = flow.store.getState().phase;
    if (phase !== 'working' && phase !== 'ordering') break;
    await settle(1);
  }
  await settle();
  return flow.store.getState();
}

/** Per spot, its faces from the top. */
function spots(stacks: LayerStacks): number[][] {
  return Array.from({ length: stacks.offsets.length - 1 }, (_, i) =>
    Array.from(stacks.faces.subarray(stacks.offsets[i]!, stacks.offsets[i + 1]!))
  );
}

function sceneSpots(scene: OristudioCpFoldedPaperScene): number[][] {
  return scene.subfaces.map((subface) => [...subface.faces_top_to_bottom]);
}

const otherSide = (side: FoldPaperSide): FoldPaperSide => (side === 'front' ? 'back' : 'front');

/**
 * The dialog's worker, in-process: opens on what the import hands it, and
 * either Applies untouched (turned `turnBy` by Rotate, and from the other
 * side when `turnOver`) or commits one constraint that turns over a pair the
 * creases leave open, as Add does, then Applies.
 */
function dialogOf(wasm: Wasm, touch: boolean, turnBy?: number, turnOver = false) {
  const engine = new wasm.FoldEngine();
  const seen: {
    opened?: LayerOpenOutcome;
    front?: number[][];
    look?: FoldImportLayerOpening['look'];
  } = {};
  const choose = async ({
    opening,
  }: FoldImportLayerOrderAsk): Promise<FoldImportLayerOrderAnswer> => {
    const shown = layerOrderSceneRelations(opening.shown);
    const opened = engine.layer_open_showing(opening.source, shown, undefined) as LayerOpenOutcome;
    seen.opened = opened;
    seen.look = opening.look;
    if (opened.status !== 'ok') return { kind: 'cancelled' };
    if (!touch) {
      seen.front = spots(engine.layer_stacks(opened.session, 'front') as LayerStacks);
      // Side pressed: the other side than the one the dialog opened on.
      const side = turnOver ? { side: otherSide(opening.look.side) } : {};
      // Rotate pressed: the host's turn, from the side the dialog opened on.
      return turnBy === undefined
        ? { kind: 'unchanged', ...side }
        : { kind: 'unchanged', turnDeg: (opening.look.turn_deg + turnBy + 360) % 360, ...side };
    }
    const upper = new Map<string, number>();
    for (let i = 0; i < shown.length; i += 2) {
      const [a, b] = [shown[i]!, shown[i + 1]!];
      upper.set(`${Math.min(a, b)},${Math.max(a, b)}`, a);
    }
    for (let i = 0; i < opened.open_pairs.length; i += 2) {
      const [lo, hi] = [opened.open_pairs[i]!, opened.open_pairs[i + 1]!];
      const above = upper.get(`${lo},${hi}`);
      if (above === undefined) continue;
      // "The face below now in front of the one above", from the front.
      const subject = above === lo ? hi : lo;
      const object = above;
      const sign = opened.front_up[object] === 1 ? 1 : -1;
      const committed = engine.layer_commit(
        opened.session,
        Int32Array.from([subject, object, sign]),
        undefined
      ) as LayerCommitted;
      if (committed.verdict !== 'committed') continue;
      seen.front = spots(committed.stacks.front);
      const relations = Uint32Array.from(
        engine.layer_oriedita_relations(opened.session) as Uint32Array
      );
      return { kind: 'applied', relations, digest: opening.source.digest };
    }
    throw new Error('no open pair could be turned over');
  };
  return { choose, seen };
}

function runtimeOf(wasm: Wasm) {
  return inProcessFoldRuntime(() => {
    const engine = new wasm.FoldEngine();
    return { ...createFoldEngineCalls(engine), ...createFoldEngineIoCalls(engine) };
  }, wasm.fold_engine_version());
}

async function importThroughDialog(
  wasm: Wasm,
  relative: string,
  touch: boolean,
  turnBy?: number,
  turnOver = false
) {
  const runtime = runtimeOf(wasm);
  const source = memoryFoldDocument();
  const session = createFoldSession({ document: source, runtime });
  sessions.push(session);
  const dialog = dialogOf(wasm, touch, turnBy, turnOver);
  const flow = createFoldImportFlow({
    session,
    editFoldedFigure: async () => null,
    chooseLayerOrder: dialog.choose,
  });
  flows.push(flow);
  await flow.open(file(relative));
  const state = await settled(flow);
  return { source, session, state, seen: dialog.seen };
}

/**
 * Fold's own chooser, on a fresh engine: the choice whose order the engine
 * draws over the dialog's faces as `front`, and the fingerprint its pick
 * lands. Every choice is looked at, so exactly one must draw it.
 */
function choosersPick(wasm: Wasm, relative: string, front: number[][]) {
  const io = createFoldEngineIoCalls(new wasm.FoldEngine());
  const opened = io.importCp(file(relative).source, { kind: 'empty' });
  if (opened.status !== 'ok') throw new Error(`${relative}: ${JSON.stringify(opened)}`);
  let choices: number[][] = [[]];
  for (const component of opened.components) {
    choices = choices.flatMap((choice) =>
      Array.from({ length: component.orders }, (_, k) => [...choice, k])
    );
  }
  const matching = choices.filter((choice) => {
    const opening = io.importLayerOpening(opened.import, choice);
    if (opening.status !== 'ok') throw new Error(JSON.stringify(opening));
    return (
      JSON.stringify(sceneSpots((opening as FoldImportLayerOpening & { status: 'ok' }).shown)) ===
      JSON.stringify(front)
    );
  });
  expect(matching, `${relative}: one of ${choices.length} orders draws the dialog's`).toHaveLength(
    1
  );
  const picked = io.importPick(opened.import, matching[0]!);
  if (picked.status !== 'ok') throw new Error(JSON.stringify(picked));
  return { choice: matching[0]!, fingerprint: picked.fingerprint, orders: choices.length };
}

function committedStep(source: ReturnType<typeof memoryFoldDocument>) {
  const document = source.read().held?.document as FoldSequenceDocument;
  expect(document.steps).toHaveLength(1);
  const [step] = document.steps;
  return step && 'expect' in step ? step : null;
}

describe.skipIf(!available)(
  'Import CP’s order chosen in the Layer order dialog, over the built bridge',
  () => {
    for (const relative of ['flat-folder/kabuto.fold', 'oriedita/solution_sample_1.cp']) {
      it(`${relative}: Apply lands one step in the order the dialog chose, stack for stack`, async () => {
        const wasm = await bridge();
        const { source, session, state, seen } = await importThroughDialog(wasm, relative, true);
        expect(seen.opened).toMatchObject({
          status: 'ok',
          opened_on: { kind: 'held', ignored: 0 },
        });
        expect(state).toMatchObject({
          phase: 'done',
          origin: relative.endsWith('.fold') ? 'fold' : 'cp',
        });
        // One step: the one undo entry the import makes.
        const step = committedStep(source);
        expect(step?.op).toMatchObject({ kind: 'cp-jump' });
        const node = selectFoldCursorNode(session.store.getState());
        expect(node.status).toBe('ok');

        const chooser = choosersPick(wasm, relative, seen.front!);
        expect(chooser.orders).toBeGreaterThan(1);
        expect(
          chooser.choice.some((k) => k > 0),
          'a constraint moved it off the default'
        ).toBe(true);
        expect(step?.expect).toBe(chooser.fingerprint);
        expect(node.fingerprint).toBe(chooser.fingerprint);
      });

      it(`${relative}: an Apply that changed nothing lands the default pick`, async () => {
        const wasm = await bridge();
        const { source, state, seen } = await importThroughDialog(wasm, relative, false);
        expect(state).toMatchObject({ phase: 'done' });
        const chooser = choosersPick(wasm, relative, seen.front!);
        expect(chooser.choice.every((k) => k === 0)).toBe(true);
        expect(committedStep(source)?.expect).toBe(chooser.fingerprint);
      });

      it(`${relative}: an Apply the dialog's Rotate turned stores the imported step itself at the turn`, async () => {
        const wasm = await bridge();
        // Rotate Left twice: 30° anticlockwise as seen.
        const { source, state, seen } = await importThroughDialog(wasm, relative, false, -30);
        expect(state).toMatchObject({ phase: 'done' });
        const step = committedStep(source);
        expect(step?.op).toMatchObject({ kind: 'cp-jump', turnDeg: -30 });
        // The same order as the untouched pick, seen turned: only the view's key differs.
        const chooser = choosersPick(wasm, relative, seen.front!);
        expect(chooser.choice.every((k) => k === 0)).toBe(true);
        expect(step?.expect).not.toBe(chooser.fingerprint);
        // Opened again, the stored step replays to the step as it landed, turned.
        const again = createFoldSession({ document: source, runtime: runtimeOf(wasm) });
        sessions.push(again);
        const release = again.retain();
        for (
          let round = 0;
          round < 200 && selectFoldCursorNode(again.store.getState()).status === 'pending';
          round += 1
        ) {
          await settle(1);
        }
        const node = selectFoldCursorNode(again.store.getState());
        expect(node).toMatchObject({ status: 'ok', fingerprint: step?.expect });
        release();
      });

      it(`${relative}: an Apply from the dialog's other side stores the imported step itself turned over`, async () => {
        const wasm = await bridge();
        const { source, session, state, seen } = await importThroughDialog(
          wasm,
          relative,
          false,
          undefined,
          true
        );
        expect(state).toMatchObject({ phase: 'done' });
        const step = committedStep(source);
        expect(step?.op).toMatchObject({ kind: 'cp-jump', turnedOver: true });
        expect(step?.op).not.toHaveProperty('turnDeg');
        // The same order as the untouched pick, seen from the other side: only the view's key differs.
        const chooser = choosersPick(wasm, relative, seen.front!);
        expect(chooser.choice.every((k) => k === 0)).toBe(true);
        expect(step?.expect).not.toBe(chooser.fingerprint);
        const landed = selectFoldCursorNode(session.store.getState());
        expect(landed).toMatchObject({ status: 'ok', fingerprint: step?.expect });
        // Opened again, the stored step replays to the step as it landed, turned over.
        const again = createFoldSession({ document: source, runtime: runtimeOf(wasm) });
        sessions.push(again);
        const release = again.retain();
        for (
          let round = 0;
          round < 200 && selectFoldCursorNode(again.store.getState()).status === 'pending';
          round += 1
        ) {
          await settle(1);
        }
        const node = selectFoldCursorNode(again.store.getState());
        expect(node).toMatchObject({ status: 'ok', fingerprint: step?.expect });
        release();
      });
    }
  }
);

/**
 * A face of the opening's fold across the paper from the face it starts
 * from (it shows its back in the front pass), and a spot inside it: the
 * mean of its corners on the sheet, in the source's coordinates.
 */
function faceAcross(opening: FoldImportLayerOpening): {
  face: number;
  spot: { x: number; y: number };
} {
  const face = opening.shown.faces.findIndex((candidate) => !candidate.front_up);
  const corners =
    opening.shown.faces[face]?.points.map((k) => opening.shown.sheet_points[k]!) ?? [];
  if (corners.length < 3) throw new Error('no face across the paper with corners on the sheet');
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  return { face, spot: { x: mean(corners.map((p) => p.x)), y: mean(corners.map((p) => p.y)) } };
}

/** `spot` as an import's target names one: fractions of the bounding box of the source's border. */
function onPaper(source: OristudioCpFoldSource, spot: { x: number; y: number }): FoldHeldOnPaper {
  const border = source.segments
    .filter((segment) => segment.color === 'Black0')
    .flatMap((segment) => [segment.a, segment.b]);
  const xs = border.map((p) => p.x);
  const ys = border.map((p) => p.y);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  return [(spot.x - x0) / (Math.max(...xs) - x0), (spot.y - y0) / (Math.max(...ys) - y0)];
}

/**
 * The dialog's worker, its Hold still pin pressed on a face across the paper
 * from the one the import holds: Apply hands back the order it opened on,
 * that face's spot, and the turn the pick started the pose over at.
 */
function heldDialogOf(wasm: Wasm) {
  const engine = new wasm.FoldEngine();
  const seen: { opening?: FoldImportLayerOpening; spot?: { x: number; y: number } } = {};
  const choose = async ({
    opening,
  }: FoldImportLayerOrderAsk): Promise<FoldImportLayerOrderAnswer> => {
    seen.opening = opening;
    if (!opening.held) return { kind: 'unchanged' };
    const opened = engine.layer_open_showing(
      opening.source,
      layerOrderSceneRelations(opening.shown),
      undefined
    ) as LayerOpenOutcome;
    if (opened.status !== 'ok') return { kind: 'cancelled' };
    const relations = Uint32Array.from(
      engine.layer_oriedita_relations(opened.session) as Uint32Array
    );
    const { face, spot } = faceAcross(opening);
    seen.spot = spot;
    return {
      kind: 'applied',
      relations,
      digest: opening.source.digest,
      turnDeg: opening.held.rest_turn_deg,
      held: { spot, startingFaceId: face + 1, sideChanged: true },
    };
  };
  return { choose, seen };
}

/** An empty sequence of a square started from `startSide`, as a session reads it. */
function emptySequence(startSide: 'front' | 'back') {
  let next = 0;
  const document = createFoldSequence(
    { shape: { kind: 'square' }, startSide },
    '',
    (prefix) => `${prefix}-${(next += 1)}`
  );
  return memoryFoldDocument({
    held: { document, readOnlyRaw: null },
    reader: withFoldCursor(initialFoldReaderState(document.id), document, null),
  });
}

/** Every order a fresh import of `relative` into an empty sequence holding `held` lands, by fingerprint. */
function freshHeldPicks(
  wasm: Wasm,
  relative: string,
  startSide: 'front' | 'back',
  held: FoldHeldOnPaper
) {
  const io = createFoldEngineIoCalls(new wasm.FoldEngine());
  const opened = io.importCp(file(relative).source, { kind: 'empty', startSide, held });
  if (opened.status !== 'ok') throw new Error(`${relative}: ${JSON.stringify(opened)}`);
  let choices: number[][] = [[]];
  for (const component of opened.components) {
    choices = choices.flatMap((choice) =>
      Array.from({ length: component.orders }, (_, k) => [...choice, k])
    );
  }
  return choices.map((choice) => {
    const picked = io.importPick(opened.import, choice);
    if (picked.status !== 'ok') throw new Error(JSON.stringify(picked));
    return picked;
  });
}

describe.skipIf(!available)('Import CP’s Hold still pin, over the built bridge', () => {
  for (const relative of ['flat-folder/kabuto.fold', 'oriedita/solution_sample_1.cp']) {
    for (const startSide of ['front', 'back'] as const) {
      it(`${relative} from the ${startSide}: a face picked across the paper lands as a fresh import holding its spot`, async () => {
        const wasm = await bridge();
        const source = emptySequence(startSide);
        const session = createFoldSession({ document: source, runtime: runtimeOf(wasm) });
        sessions.push(session);
        const dialog = heldDialogOf(wasm);
        const changed = vi.fn();
        const flow = createFoldImportFlow({
          session,
          editFoldedFigure: async () => null,
          chooseLayerOrder: dialog.choose,
          onHeldFaceChanged: changed,
        });
        flows.push(flow);
        await flow.open(file(relative));
        expect(await settled(flow)).toMatchObject({ phase: 'done' });

        // The import lands on the flat sheet: the pin is offered, holding the middle, from the side the sequence starts.
        const opening = dialog.seen.opening!;
        expect(opening.held).toMatchObject({ spot: null, rest_side: startSide });
        expect(changed).toHaveBeenCalledExactlyOnceWith(true);
        const step = committedStep(source);
        const op = step?.op;
        if (op?.kind !== 'cp-jump') throw new Error(`${relative}: an import lands a cp-jump`);
        // The pose started over: no turn on the step, which keeps the spot.
        expect(op).not.toHaveProperty('turnDeg');
        const [atX, atY] = op.heldAt ?? [NaN, NaN];

        // The same state as one order of a fresh import holding that spot, which keeps the same point.
        const picks = freshHeldPicks(
          wasm,
          relative,
          startSide,
          onPaper(opening.source, dialog.seen.spot!)
        );
        expect(picks.length, `${relative}: several orders to choose from`).toBeGreaterThan(1);
        const same = picks.filter((picked) => picked.fingerprint === step?.expect);
        expect(same, `${relative}: one of ${picks.length} orders`).toHaveLength(1);
        const [x, y] = same[0]!.op.heldAt ?? [NaN, NaN];
        expect(atX).toBeCloseTo(x, 9);
        expect(atY).toBeCloseTo(y, 9);
      });
    }

    it(`${relative}: after a step the opening offers no pin`, async () => {
      const wasm = await bridge();
      const source = emptySequence('front');
      const session = createFoldSession({ document: source, runtime: runtimeOf(wasm) });
      sessions.push(session);
      const dialog = heldDialogOf(wasm);
      const flow = createFoldImportFlow({
        session,
        editFoldedFigure: async () => null,
        chooseLayerOrder: dialog.choose,
      });
      flows.push(flow);
      // The first import lands on the sheet (the pin picked a face); the second goes after it.
      await flow.open(file(relative));
      expect(await settled(flow)).toMatchObject({ phase: 'done' });
      expect(dialog.seen.opening?.held).toBeDefined();
      await flow.open(file(relative));
      expect(await settled(flow)).toMatchObject({ phase: 'done' });
      expect(dialog.seen.opening).not.toHaveProperty('held');
      expect(source.read().held?.document.steps).toHaveLength(2);
    });
  }
});

/** The book fold's right half raised to stand at 90°: the left half stays on the table. */
const RAISE: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
  angle: 90,
  on: [0.75, 0.5],
};

/**
 * Then the left half folded part way up toward it: the half that stays, the
 * standing one, is off the table, so an import after it asks which side of
 * that root faces the folder (`import_needs_up`).
 */
const LIFT: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.25, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
  on: [0.25, 0.5],
  angle: 45,
};

/**
 * The model tilted `degrees` to the right, about the table's front-to-back
 * line: stage 1–4's spin about the display's vertical, re-expressed in the
 * table's angles (section 15), so the same turn of the model.
 */
const tilted = (degrees: number): FoldRotate3dOp => ({
  kind: 'rotate-3d',
  turn: { frontBack: 0, leftRight: degrees, spin: 0 },
});

const raised = step('fstep-1', null, RAISE);
const lifted = step('fstep-2', 'fstep-1', LIFT);
/**
 * A quarter tilt, one way or the other: seen at the turn view, as a turned
 * state is (L28), the standing root that was edge on to the eye then faces it
 * with one side or the other. The table is then edge on to the eye, so an
 * import after it lays back to the view the model had before the turn (L13's
 * tie), never turned over.
 */
const tiltedRight = step('fstep-3', 'fstep-2', tilted(90));
const tiltedLeft = step('fstep-3', 'fstep-2', tilted(-90));
/**
 * Tilted past a quarter, the model shows the eye the table's underside, so
 * an import after it lays back face on from below, turned over (L13): the
 * engine's own case (`after_a_state_turned_in_3d_the_import_is_seen_face_on`
 * in `spatial_return_import.rs`).
 */
const UNDERSIDE = 150;

/** What an import goes after, on screen at its last step (the sheet when there is none). */
const AFTER: readonly {
  readonly name: string;
  readonly steps: readonly FoldStepNode[];
  /** The model on screen shows the eye the table's underside: an import lays back from below. */
  readonly fromBelow?: boolean;
}[] = [
  { name: 'the sheet', steps: [] },
  { name: 'a flat fold', steps: [step('fstep-1', null, valleyAt(0.5))] },
  { name: 'a 3D fold, its root on the table', steps: [raised] },
  { name: 'a 3D fold, its root standing', steps: [raised, lifted] },
  { name: 'a 3D turn', steps: [raised, lifted, tiltedRight] },
  {
    name: 'a 3D turn showing the underside',
    steps: [raised, step('fstep-2', 'fstep-1', tilted(UNDERSIDE))],
    fromBelow: true,
  },
  {
    name: 'a 3D turn showing the underside, its root standing',
    steps: [raised, lifted, step('fstep-3', 'fstep-2', tilted(UNDERSIDE))],
    fromBelow: true,
  },
];

/** Whether `steps` hold a 3D turn. */
const turnsIn3d = (steps: readonly FoldStepNode[]) =>
  steps.some((node) => !isLockedStep(node) && node.op.kind === 'rotate-3d');

type MemoryDocument = ReturnType<typeof memoryFoldDocument>;

/** A session over the sequence `document`, on screen at `cursor` (the sheet for null). */
function sessionOver(
  wasm: Wasm,
  document: FoldSequenceDocument,
  cursor: string | null
): { source: MemoryDocument; session: FoldSession } {
  const source = memoryFoldDocument({
    held: { document, readOnlyRaw: null },
    reader: withFoldCursor(initialFoldReaderState(document.id), document, cursor),
  });
  const session = createFoldSession({ document: source, runtime: runtimeOf(wasm) });
  sessions.push(session);
  return { source, session };
}

/** A session over a square folded by `steps`, on screen at the last. */
const sessionAfter = (wasm: Wasm, steps: readonly FoldStepNode[]) =>
  sessionOver(wasm, sequenceOf(steps), steps.at(-1)?.id ?? null);

/**
 * Import kabuto after the step on screen through the dialog, its Apply
 * pressed with the Side showing the side `shows` picks from the one it
 * opened on: the Side is pressed when that is the other side, as the dialog
 * answers (`side` only then). Answers the look the dialog opened on.
 */
async function importAfter(
  session: FoldSession,
  shows: (opened: FoldPaperSide) => FoldPaperSide
): Promise<FoldImportLayerOpening['look']> {
  let look: FoldImportLayerOpening['look'] | undefined;
  const flow = createFoldImportFlow({
    session,
    editFoldedFigure: async () => null,
    chooseLayerOrder: async ({ opening }) => {
      look = opening.look;
      const side = shows(opening.look.side);
      return side === opening.look.side ? { kind: 'unchanged' } : { kind: 'unchanged', side };
    },
  });
  flows.push(flow);
  await flow.open(file('flat-folder/kabuto.fold'));
  const state = await settled(flow);
  if (state.phase !== 'done') {
    const why = 'refusal' in state ? state.refusal : 'error' in state ? state.error : state.phase;
    throw new Error(`not imported: ${JSON.stringify(why)}`);
  }
  if (!look) throw new Error('the dialog was not asked');
  return look;
}

/** The import a sequence of `steps` steps ends with, as it stores it. */
function importOp(source: MemoryDocument, steps: number): FoldCpJumpOp {
  const document = source.read().held?.document;
  expect(document?.steps).toHaveLength(steps);
  const last = document?.steps.at(-1);
  if (!last || isLockedStep(last) || last.op.kind !== 'cp-jump') throw new Error('no import last');
  return last.op;
}

/**
 * The side Fold shows the step on screen from, as the Layer order dialog
 * reads it: Adjust order's opening, which opens on a state's paper from the
 * side Fold shows it.
 */
async function sideOnScreen(session: FoldSession): Promise<FoldPaperSide> {
  const node = selectFoldCursorNode(session.store.getState());
  if (!node.state) throw new Error(`nothing on screen: ${node.status}`);
  const asked = await session.withState(node.state, (engine, state) =>
    engine.adjustOrderOpening(state)
  );
  if (asked.status !== 'answered' || asked.value.status !== 'ok') {
    throw new Error(`no opening: ${JSON.stringify(asked)}`);
  }
  return asked.value.look.side;
}

/** Whether Fold shows the step on screen turned over: seen from −z. */
function flippedOnScreen(session: FoldSession): boolean {
  const { summary, status } = selectFoldCursorNode(session.store.getState());
  if (!summary) throw new Error(`nothing on screen: ${status}`);
  return summary.view.flipped;
}

/**
 * The side of a standing root Import CP keeps after the step on screen, seen
 * at `orbit`; with none, before the first orbit, at the pane's default view.
 */
async function viewedSide(
  session: FoldSession,
  orbit?: FoldOrbitAngles
): Promise<FoldPaperSide | null> {
  const release = session.retain();
  try {
    const ready = await foldCursorReady(session);
    if (ready.status !== 'ready') throw new Error(ready.status);
    return await foldImportViewedSide(session, ready, orbit && (() => orbit));
  } finally {
    release();
  }
}

describe.skipIf(!available)(
  'Import CP’s dialog Side after 3D models and 3D turns, over the built bridge',
  () => {
    for (const { name, steps, fromBelow = false } of AFTER) {
      it(`after ${name}: the dialog showing the back lands showing the back, and the front the front`, async () => {
        const wasm = await bridge();
        const landed: { op: FoldCpJumpOp; opened: FoldPaperSide; flipped: boolean }[] = [];
        for (const shows of ['back', 'front'] as const) {
          const { source, session } = sessionAfter(wasm, steps);
          const look = await importAfter(session, () => shows);
          const op = importOp(source, steps.length + 1);
          expect(op).not.toHaveProperty('turnDeg');
          expect(await sideOnScreen(session), `showing the ${shows}`).toBe(shows);
          landed.push({ op, opened: look.side, flipped: flippedOnScreen(session) });
        }
        // The dialog opened on one side, so one of the two pressed its Side: that step alone is turned over.
        const [back, front] = landed;
        expect(back!.opened).toBe(front!.opened);
        expect(landed.map(({ op }) => op.turnedOver ?? false)).toEqual([
          back!.opened === 'front',
          back!.opened === 'back',
        ]);
        // Its Side undone, each is seen as the model it goes after lays back face on (L13): from
        // below exactly when that model shows the table's underside. That is the view its Side
        // composed with.
        expect(
          landed.map(({ op, flipped }) => flipped !== (op.turnedOver ?? false)),
          'laid back from below'
        ).toEqual([fromBelow, fromBelow]);
        // The side of a standing root kept up is chosen before the dialog opens: its Side leaves it.
        expect(back!.op.up).toBe(front!.op.up);
      });
    }

    it('after a standing root, keeps the side of it the folder sees facing it, the turned model’s after a 3D turn', async () => {
      const wasm = await bridge();
      // A root on the table asks no side.
      const onTable = AFTER[2]!.steps;
      const flat = sessionAfter(wasm, onTable);
      await importAfter(flat.session, otherSide);
      expect(importOp(flat.source, onTable.length + 1)).not.toHaveProperty('up');
      // At the turn view and not turned, the standing root is edge on to the eye: no side to keep.
      const standing = [raised, lifted];
      expect(await viewedSide(sessionAfter(wasm, standing).session, { ...FOLD_TURN_VIEW })).toBe(
        null
      );
      const ups: FoldPaperSide[] = [];
      for (const steps of [standing, [...standing, tiltedRight], [...standing, tiltedLeft]]) {
        const { source, session } = sessionAfter(wasm, steps);
        // Before the first orbit, the side the pane's own default view sees: L9's view of the
        // standing root, and the turn view at a turned model.
        const seen = await viewedSide(session);
        if (!seen) throw new Error(`after ${steps.length} steps: no side seen`);
        await importAfter(session, otherSide);
        expect(importOp(source, steps.length + 1)).toMatchObject({ up: seen, turnedOver: true });
        ups.push(seen);
      }
      // Tilted a quarter one way or the other, the model shows the eye the root's two sides.
      expect(ups[2]).toBe(otherSide(ups[1]!));
    });

    for (const { name, steps } of AFTER.filter(({ steps }) => turnsIn3d(steps))) {
      it(`after ${name}: a sequence holding an import turned over saves, reopens and replays to the same states`, async () => {
        const wasm = await bridge();
        const { source, session } = sessionAfter(wasm, steps);
        await importAfter(session, otherSide);
        expect(importOp(source, steps.length + 1)).toMatchObject({ turnedOver: true });
        const document = source.read().held!.document;
        const made = session.store.getState();
        const kinds = (nodes: readonly FoldStepNode[]) =>
          nodes.map((node) => (isLockedStep(node) ? 'locked' : node.op.kind));

        // Saved as a file and read back: the same sequence, written again byte for byte.
        const written = JSON.stringify(writeFoldSequence({ document, readOnlyRaw: null }));
        const read = readFoldSequence(JSON.parse(written));
        if (!read) throw new Error('the file did not read');
        expect(read.readOnlyRaw).toBeNull();
        expect(
          read.document.steps.map((node) => (isLockedStep(node) ? 'locked' : node.op))
        ).toEqual(document.steps.map((node) => (isLockedStep(node) ? 'locked' : node.op)));
        expect(kinds(read.document.steps)).toEqual([...kinds(steps), 'cp-jump']);
        expect(JSON.stringify(writeFoldSequence(read))).toBe(written);

        // Reopened: every step replays to the state it landed when it was made.
        const last = document.steps.at(-1)!;
        const reopened = sessionOver(wasm, read.document, last.id);
        const release = reopened.session.retain();
        try {
          for (
            let round = 0;
            round < 400 && !reopened.session.store.getState().progress.done;
            round += 1
          ) {
            await settle(1);
          }
          const replayed = reopened.session.store.getState();
          expect(replayed.progress.done).toBe(true);
          for (const { id } of document.steps) {
            const before = made.nodes.get(id);
            const after = replayed.nodes.get(id);
            expect(after?.status, id).toBe('ok');
            expect(after?.fingerprint, id).toBe(before?.fingerprint);
            expect(after?.path, id).toBe(before?.path);
          }
          expect('expect' in last && last.expect).toBe(replayed.nodes.get(last.id)?.fingerprint);
          expect(await sideOnScreen(reopened.session)).toBe(await sideOnScreen(session));
          expect(flippedOnScreen(reopened.session)).toBe(flippedOnScreen(session));
        } finally {
          release();
        }
      });
    }
  }
);
