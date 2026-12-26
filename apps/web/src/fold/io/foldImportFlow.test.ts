/**
 * Import CP's flow over the session and a fake engine with Import CP's
 * calls: one order commits at once, several wait for a choice and are
 * pictured, an empty sequence adopts the pattern's sheet, Edit's figure
 * commits as it lands, a refusal is said, and every import and preview the
 * engine held is let go.
 */
import type { TFunction } from 'i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type {
  FoldCpJumpOp,
  FoldPaperSide,
  FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import type {
  FoldCollapseRefusalBody,
  FoldImportHeldMove,
  FoldImportLayerOpening,
  FoldImportOpened,
  FoldImportRefusalCode,
  FoldImportSource,
  FoldImportTarget,
} from '../engine/foldEngineIoWire';
import type { FoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import type { FoldEngineOutcome, FoldEngineRefused, FoldScene } from '../engine/foldEngineWire';
import { FOLD_MAX_FACES } from '../foldFaceCap';
import { createFoldSession, type FoldLandedStep, type FoldSession } from '../session/foldSession';
import type { FoldInsertOutcome } from '../session/foldSessionInsert';
import {
  fakeFoldEngine,
  inProcessFoldRuntime,
  memoryFoldDocument,
  settle,
  type FakeFoldEngine,
} from '../session/foldSession.fixtures';
import {
  createFoldImportFlow,
  foldOrderChoiceKey,
  foldShapeOfOutline,
  type FoldEditFigureImport,
  type FoldImportFlow,
  type FoldImportLayerOrderAnswer,
  type FoldImportLayerOrderAsk,
  type FoldImportRequest,
  type FoldProjectCpImport,
} from './foldImportFlow';
import { foldImportNotice } from './foldImportRefusal';
import { createFoldImportQueue } from './foldImportQueue';
import type { PickedFile } from '../../platform/fileService';

/** Import CP's calls over the fake engine: each import lists `orders` per component. */
interface FakeIo {
  engine: FakeFoldEngine;
  /** Imports the engine holds now. */
  held: Set<number>;
  calls: string[];
  /** Every target an import was opened against, in order. */
  targets: FoldImportTarget[];
}

interface FakeIoOptions {
  orders?: number[];
  truncated?: boolean;
  /** An import's own refusal: a Collapse's carry fields an import never names. */
  refuse?: Exclude<FoldImportRefusalCode, FoldCollapseRefusalBody['code']>;
  /** The sheet an empty target adopts. */
  paper?: FoldImportOpened['paper'];
  /** The engine can't open an import onto the Layer order dialog's faces. */
  layerUnavailable?: boolean;
  /** The engine refuses the order the Layer order dialog chose, with this code. */
  layerRefuse?: string;
  /** The pattern lands in 3D with its one order, found as it opened. */
  spatial?: FoldImportOpened['spatial'];
}

/** The digest the fake engine's Layer order openings name their faces by. */
const DIGEST = '00c0ffee00c0ffee';

/**
 * The Hold still pin the fake engine's openings offer, as the engine does
 * only for an import landing on the flat sheet: holding the middle, seen as
 * its look is.
 */
const PIN: NonNullable<FoldImportLayerOpening['held']> = {
  spot: null,
  rest_turn_deg: 90,
  rest_side: 'back',
};

function fakeIo({
  orders = [],
  truncated = false,
  refuse,
  paper = { kind: 'square' },
  layerUnavailable = false,
  layerRefuse,
  spatial,
}: FakeIoOptions): () => FakeIo {
  return () => {
    const base = fakeFoldEngine();
    const held = new Set<number>();
    const opened = new Map<
      number,
      { parent: number; origin: FoldCpJumpOp['origin']; heldAt?: FoldCpJumpOp['heldAt'] }
    >();
    const calls: string[] = [];
    const targets: FoldImportTarget[] = [];
    let next = 100;
    // As the engine does, the op keeps the spot its target held (here as it came, not in the sheet frame).
    const jump = (
      origin: FoldCpJumpOp['origin'],
      order: string,
      heldAt?: FoldCpJumpOp['heldAt']
    ): FoldCpJumpOp => ({
      kind: 'cp-jump',
      cpJson: '{"vertices_coords":[]}',
      orderJson: order,
      origin,
      ...(heldAt ? { heldAt } : {}),
      ...(spatial ? { spatial: true as const } : {}),
    });
    const land = (parent: number, op: FoldCpJumpOp) => {
      const landed = base.apply(parent, op);
      if (landed.status !== 'ok') throw new Error('refused');
      return {
        status: 'ok' as const,
        state: landed.state,
        summary: landed.summary,
        op,
        fingerprint: base.fingerprint(landed.state),
      };
    };
    const parentOf = (target: FoldImportTarget) =>
      target.kind === 'after'
        ? target.state
        : (
            base.sheet({
              shape: paper ?? { kind: 'square' },
              startSide: target.startSide ?? 'front',
            }) as { state: number }
          ).state;
    /** Whether `state` is a flat sheet, the one state of step 0: an import after it lands on it. */
    const onSheet = (state: number) => base.trail(state)?.length === 1;
    const refusalAt = (target: FoldImportTarget): FoldEngineRefused | null => {
      if (!refuse || (refuse === 'import_needs_up' && target.kind === 'after' && target.up))
        return null;
      return { status: 'refused', refusal: { code: refuse }, fixes: [], faces: [], vertices: [] };
    };
    const engine = Object.assign(base, {
      importCp(
        source: FoldImportSource,
        target: FoldImportTarget
      ): FoldEngineOutcome<FoldImportOpened> {
        calls.push(`importCp:${target.kind}`);
        targets.push(target);
        const refused = refusalAt(target);
        if (refused) return refused;
        const handle = (next += 1);
        held.add(handle);
        opened.set(handle, {
          parent: parentOf(target),
          origin: source.sample ? 'sample' : source.format,
          ...(target.held ? { heldAt: target.held } : {}),
        });
        const listed = spatial ? [] : orders.filter((n) => n > 0);
        return {
          status: 'ok',
          import: handle,
          summary: {} as FoldImportOpened['summary'],
          paper: target.kind === 'empty' ? paper : null,
          count: { orders: listed.reduce((a, b) => a * b, 1), exact: spatial ? true : !truncated },
          components: listed.map((n) => ({ orders: n, truncated })),
          nodes: 7,
          ...(spatial ? { spatial } : {}),
        };
      },
      importPick(handle: number, choice: readonly number[]) {
        calls.push(`importPick:${choice.join(',')}`);
        const import_ = opened.get(handle);
        if (!import_ || !held.has(handle)) throw { code: 'unknown_import', message: 'gone' };
        return land(import_.parent, jump(import_.origin, JSON.stringify(choice), import_.heldAt));
      },
      importLayerOpening(
        handle: number,
        choice: readonly number[]
      ): FoldEngineOutcome<FoldImportLayerOpening> {
        calls.push(`importLayerOpening:${choice.join(',')}`);
        const import_ = opened.get(handle);
        if (!import_ || !held.has(handle)) throw { code: 'unknown_import', message: 'gone' };
        if (layerUnavailable) {
          const refusal = { code: 'import_layer_unavailable', reason: 'faces_differ' };
          return { status: 'refused', refusal, fixes: [], faces: [], vertices: [] } as never;
        }
        return {
          status: 'ok',
          source: { segments: [], starting_face_id: 1, aux_segments: [], digest: DIGEST },
          shown: { flipped: false, subfaces: [] } as unknown as OristudioCpFoldedPaperScene,
          look: { side: 'back', turn_deg: 90 },
          ...(onSheet(import_.parent) ? { held: PIN } : {}),
        };
      },
      importTurn(handle: number, turnDeg: number, side?: FoldPaperSide) {
        calls.push(`importTurn:${turnDeg}${side ? `:${side}` : ''}`);
        if (!held.has(handle)) throw { code: 'unknown_import', message: 'gone' };
        return { side: 'back' as const, turn_deg: turnDeg };
      },
      importPickLayerOrder(
        handle: number,
        digest: string,
        relations: Uint32Array,
        moved?: FoldImportHeldMove
      ) {
        const pin = moved
          ? `:held:${moved.spot.join(',')}:${moved.turnDeg}:${moved.startingFaceId}${moved.side ? `:${moved.side}` : ''}`
          : '';
        calls.push(`importPickLayerOrder:${digest}:${[...relations].join(',')}${pin}`);
        const import_ = opened.get(handle);
        if (!import_ || !held.has(handle) || digest !== DIGEST)
          throw { code: 'invalid_input', message: 'not opened' };
        // As the engine does: only an import on the flat sheet holds a face anew.
        if (moved && !onSheet(import_.parent))
          throw { code: 'invalid_input', message: 'no pin after a step' };
        if (layerRefuse)
          return {
            status: 'refused',
            refusal: { code: layerRefuse },
            fixes: [],
            faces: [],
            vertices: [],
          } as never;
        // The step keeps the spot the pin moved to (here as it came, not in the sheet frame).
        const heldAt = moved ? moved.spot : import_.heldAt;
        return land(
          import_.parent,
          jump(import_.origin, `layer:${[...relations].join(',')}`, heldAt)
        );
      },
      importEditFoldedFigure(_scene: OristudioCpFoldedPaperScene, target: FoldImportTarget) {
        calls.push(`importEditFoldedFigure:${target.kind}`);
        targets.push(target);
        return (
          refusalAt(target) ?? land(parentOf(target), jump('edit_folded_figure', '[]', target.held))
        );
      },
      releaseImports(handles: readonly number[]) {
        calls.push(`releaseImports:${handles.join(',')}`);
        return handles.filter((handle) => held.delete(handle)).length;
      },
      scene(state: number): FoldScene {
        calls.push(`scene:${state}`);
        return { scene: state } as unknown as FoldScene;
      },
    });
    return { engine, held, calls, targets };
  };
}

let flows: FoldImportFlow[] = [];
let sessions: FoldSession[] = [];

afterEach(() => {
  for (const flow of flows) flow.dispose();
  for (const session of sessions) session.dispose();
  flows = [];
  sessions = [];
});

function setup(
  document: FoldSequenceDocument | null,
  cursor: string | null,
  io: FakeIoOptions = {},
  editFoldedFigure: () => Promise<FoldEditFigureImport | null> = async () => null,
  projectCp?: () => Promise<FoldProjectCpImport | null>,
  chooseLayerOrder?: (
    ask: FoldImportLayerOrderAsk,
    signal: AbortSignal
  ) => Promise<FoldImportLayerOrderAnswer>,
  /** The insert a pattern landed part way goes in by; the session's own by default. */
  insertLanded?: (landed: FoldLandedStep) => Promise<FoldInsertOutcome>
) {
  const engines: FakeIo[] = [];
  const make = fakeIo(io);
  const runtime = inProcessFoldRuntime(() => {
    const made = make();
    engines.push(made);
    return made.engine;
  });
  let next = 0;
  const source = memoryFoldDocument(
    {
      held: document && { document, readOnlyRaw: null },
      reader: document && withFoldCursor(initialFoldReaderState(document.id), document, cursor),
    },
    (prefix) => `${prefix}-${(next += 1)}`
  );
  const session = createFoldSession({ document: source, runtime });
  sessions.push(session);
  const imported = vi.fn();
  const offered = vi.fn();
  const refused = vi.fn();
  const prefetched = vi.fn();
  const heldChanged = vi.fn();
  const flow = createFoldImportFlow({
    session,
    editFoldedFigure,
    projectCp,
    onImported: imported,
    onChoiceOffered: offered,
    onRefused: refused,
    onHeldFaceChanged: heldChanged,
    ...(chooseLayerOrder ? { chooseLayerOrder, prefetchLayerOrder: prefetched } : {}),
    ...(insertLanded ? { insertLanded } : {}),
  });
  flows.push(flow);
  return {
    session,
    source,
    runtime,
    flow,
    imported,
    offered,
    refused,
    prefetched,
    heldChanged,
    io: () => engines[engines.length - 1]!,
  };
}

const SAMPLE: FoldImportRequest = { kind: 'sample', sample: 'waterbomb-base' };
const FILE = {
  kind: 'file',
  name: 'crane.cp',
  source: { format: 'cp', text: '1 0 0 1 1' },
} as const satisfies FoldImportRequest;

/** An insert held until the test answers it: what it was handed, and the way to answer. */
function heldInsert() {
  const handed: FoldLandedStep[] = [];
  let answer: (outcome: FoldInsertOutcome) => void = () => undefined;
  const insertLanded = vi.fn(
    (landed: FoldLandedStep) =>
      new Promise<FoldInsertOutcome>((resolve) => {
        handed.push(landed);
        answer = resolve;
      })
  );
  return { insertLanded, handed, answer: (outcome: FoldInsertOutcome) => answer(outcome) };
}

/** An insert the session wrote, its refold clean. */
const insertedAs = (stepId: string): FoldInsertOutcome => ({
  status: 'inserted',
  stepId,
  fingerprint: 'fs1:x',
  report: {
    path: { broken: null, differs: [], unchecked: [], stopsAt: null },
    offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0 },
    total: 1,
  },
});

describe('Import CP’s flow', () => {
  it('puts a pattern in before the next step at a step that is not the tip, as it landed, stepping aside while it refolds (fold-insert-step D8)', async () => {
    const held = heldInsert();
    const { flow, source, io, imported, session } = setup(
      sequenceOf([step('a', null), step('b', 'a')]),
      'a',
      {},
      undefined,
      undefined,
      undefined,
      held.insertLanded
    );
    // The open ends with the insert, which waits on its refold and review.
    const opened = flow.open(FILE);
    await settle();
    expect(held.insertLanded).toHaveBeenCalledOnce();
    // Landed after the step on screen, as an appended one is: the session folds the steps after it again.
    const [landed] = held.handed;
    expect(landed).toMatchObject({
      parent: session.store.getState().nodes.get('a')!.state,
      op: { kind: 'cp-jump', origin: 'cp' },
    });
    expect(io().calls).toEqual(['importCp:after', 'importPick:']);
    expect(flow.store.getState()).toMatchObject({ phase: 'inserting', request: FILE });
    held.answer(insertedAs('x'));
    await opened;
    expect(flow.store.getState()).toMatchObject({ phase: 'done', stepId: 'x', origin: 'cp' });
    // Written: the import the engine held is let go.
    expect(io().calls).toEqual(['importCp:after', 'importPick:', 'releaseImports:101']);
    expect(imported).toHaveBeenCalledExactlyOnceWith('cp', 'insert', { state: 'flat' });
    // Nothing appended: the session's insert wrote the step.
    expect(source.commits).toEqual([]);
  });

  it('is done when the insert failed and Insert anyway made the pattern the last step (D9)', async () => {
    const held = heldInsert();
    const { flow, io, imported, source } = setup(
      sequenceOf([step('a', null), step('b', 'a')]),
      'a',
      {},
      undefined,
      undefined,
      undefined,
      held.insertLanded
    );
    const opened = flow.open(FILE);
    await settle();
    // The refold could not write the steps after it: nothing it found to report.
    held.answer({ status: 'inserted', stepId: 'x', fingerprint: 'fs1:x', report: null });
    await opened;
    expect(flow.store.getState()).toMatchObject({ phase: 'done', stepId: 'x', origin: 'cp' });
    expect(io().calls).toEqual(['importCp:after', 'importPick:', 'releaseImports:101']);
    expect(imported).toHaveBeenCalledExactlyOnceWith('cp', 'insert', { state: 'flat' });
    expect(source.commits).toEqual([]);
  });

  it('ends where the insert asked and was cancelled, and says why where it could not go in', async () => {
    const cancelled = heldInsert();
    const one = setup(
      sequenceOf([step('a', null), step('b', 'a')]),
      'a',
      {},
      undefined,
      undefined,
      undefined,
      cancelled.insertLanded
    );
    const first = one.flow.open(FILE);
    await settle();
    cancelled.answer({ status: 'cancelled', by: 'user', during: 'review' });
    await first;
    // Cancelled in the insert's own dialog: Import CP closes, nothing written.
    expect(one.flow.store.getState()).toEqual({ phase: 'idle' });
    expect(one.source.commits).toEqual([]);

    const locked = heldInsert();
    const two = setup(
      sequenceOf([step('a', null), step('b', 'a')]),
      'a',
      {},
      undefined,
      undefined,
      undefined,
      locked.insertLanded
    );
    const second = two.flow.open(FILE);
    await settle();
    locked.answer({ status: 'blocked', code: 'insert_locked_later' });
    await second;
    expect(two.flow.store.getState()).toMatchObject({
      phase: 'refused',
      refusal: { kind: 'local', code: 'locked' },
    });
    const state = two.flow.store.getState();
    if (state.phase !== 'refused') throw new Error('not refused');
    const t = ((_key: string, english: string) => english) as unknown as TFunction;
    expect(foldImportNotice(t, state.refusal, { searchLonger: vi.fn() })).toMatchObject({
      text: 'A later step is from a newer Ori Studio, so nothing can go in before it.',
      actions: [],
    });
  });

  it('updates a Collapse from its source pattern in place, wherever its step is', async () => {
    const replace = vi.fn(
      (_landed: import('../engine/foldEngineIoWire').FoldImportFingerprinted) => true
    );
    const link = { documentId: 'crease-pattern', revision: 'revision-1' };
    const { flow, source } = setup(
      sequenceOf([step('a', null), step('b', 'a'), step('c', 'b')]),
      'b',
      {},
      undefined,
      async () => ({
        source: { format: 'fold', text: '{}' },
        link,
        current: () => true,
        at: 'a',
        replace,
      })
    );
    await flow.open({ kind: 'project-cp', stepId: 'b' });
    await settle();
    expect(flow.store.getState()).toMatchObject({ phase: 'done', stepId: 'b' });
    expect(replace).toHaveBeenCalledOnce();
    expect(source.commits).toHaveLength(0);
  });

  it('holds the engine while it lives, and lets it go with every import it held', async () => {
    const { flow, runtime, io } = setup(sequenceOf([step('a', null)]), 'a', { orders: [2] });
    expect(runtime.holders()).toBe(1);
    await flow.open(FILE);
    await settle();
    expect(io().held.size).toBe(1);
    flow.dispose();
    await settle();
    expect(runtime.holders()).toBe(0);
  });

  it('commits a pattern with one order at once, after the step on screen, as it landed', async () => {
    const { flow, source, io, imported, offered, session } = setup(
      sequenceOf([step('a', null)]),
      'a'
    );
    await flow.open(SAMPLE);
    await settle();
    // Nothing to choose, so no choice offered.
    expect(offered).not.toHaveBeenCalled();

    expect(flow.store.getState()).toMatchObject({
      phase: 'done',
      origin: 'sample',
      stepId: 'fstep-1',
    });
    expect(source.commits).toEqual([
      {
        parent: 'a',
        op: expect.objectContaining({ kind: 'cp-jump', origin: 'sample' }),
        expect: expect.stringMatching(/^fs1:/),
      },
    ]);
    expect(io().calls).toEqual(['importCp:after', 'importPick:', `releaseImports:${101}`]);
    expect(io().held.size).toBe(0);
    expect(imported).toHaveBeenCalledExactlyOnceWith('sample', 'insert', { state: 'flat' });
    // The replay took the state the pick landed: no second fold of the jump.
    expect(io().engine.log.filter((call) => call === 'step:cp-jump')).toEqual([]);
    expect(session.store.getState().cursor).toBe('fstep-1');
  });

  it('commits a pattern that lands in 3D at once, with its one order, and says when the search had others', async () => {
    const FOLD_FILE: FoldImportRequest = {
      kind: 'file',
      name: 'raised.fold',
      source: { format: 'fold', text: '{}' },
    };
    for (const [spatial, landed] of [
      [
        { order: 'searched', others: true },
        { state: '3d', firstOfSeveral: true },
      ],
      [{ order: 'searched', others: false }, { state: '3d' }],
      // Several orders keep the layers of the paper that did not move: this is the first of them.
      [
        { order: 'kept', others: true },
        { state: '3d', firstOfSeveral: true },
      ],
      [{ order: 'kept', others: false }, { state: '3d' }],
      // A carried order is the source's: there is nothing to say of others.
      [{ order: 'carried', others: false }, { state: '3d' }],
      [{ order: 'unstacked', others: false }, { state: '3d' }],
    ] as const) {
      const { flow, source, io, imported, offered } = setup(sequenceOf([step('a', null)]), 'a', {
        spatial,
      });
      await flow.open(FOLD_FILE);
      await settle();
      expect(offered).not.toHaveBeenCalled();
      expect(flow.store.getState()).toMatchObject({ phase: 'done', origin: 'fold' });
      expect(source.commits).toEqual([
        {
          parent: 'a',
          op: expect.objectContaining({ kind: 'cp-jump', spatial: true }),
          expect: expect.stringMatching(/^fs1:/),
        },
      ]);
      expect(io().calls).toEqual(['importCp:after', 'importPick:', `releaseImports:${101}`]);
      expect(imported).toHaveBeenCalledExactlyOnceWith('fold', 'insert', landed);
    }
  });

  it('adopts the pattern’s sheet for an empty sequence', async () => {
    const rectangle = { kind: 'rectangle' as const, aspect: [1, 0.5] as [number, number] };
    const { flow, source, session } = setup(null, null, { paper: rectangle });
    await flow.open(FILE);
    await settle();

    expect(flow.store.getState()).toMatchObject({ phase: 'done', origin: 'cp' });
    expect(source.commits).toEqual([expect.objectContaining({ parent: null, adopt: rectangle })]);
    expect(session.store.getState().paper.shape).toEqual(rectangle);
  });

  it('adopts a polygon sheet for an empty sequence', async () => {
    const hexagon = {
      kind: 'polygon' as const,
      points: [
        [0.5, 0],
        [1, 0.25],
        [1, 0.75],
        [0.5, 1],
        [0, 0.75],
        [0, 0.25],
      ] as [number, number][],
    };
    const { flow, source, session } = setup(null, null, { paper: hexagon });
    await flow.open(FILE);
    await settle();

    expect(flow.store.getState()).toMatchObject({ phase: 'done', origin: 'cp' });
    expect(source.commits).toEqual([expect.objectContaining({ parent: null, adopt: hexagon })]);
    expect(session.store.getState().paper.shape).toEqual(hexagon);
  });

  it('refuses a polygon sheet of more corners than the document keeps, before any order is chosen', async () => {
    const nonagon = {
      kind: 'polygon' as const,
      points: Array.from({ length: 9 }, (_, k): [number, number] => [
        0.5 + 0.5 * Math.cos((2 * Math.PI * k) / 9),
        0.5 + 0.5 * Math.sin((2 * Math.PI * k) / 9),
      ]),
    };
    const { flow, source, io } = setup(null, null, { paper: nonagon, orders: [2] });
    await flow.open(FILE);
    await settle();

    expect(flow.store.getState()).toMatchObject({
      phase: 'refused',
      refusal: { kind: 'local', code: 'sheet_sides', sides: 9 },
    });
    expect(source.commits).toEqual([]);
    expect(io().held.size).toBe(0);
  });

  it('waits for a choice among several orders, pictures each, and commits the one chosen', async () => {
    const { flow, source, io, offered } = setup(sequenceOf([step('a', null)]), 'a', {
      orders: [3, 1, 2],
    });
    await flow.open(FILE);
    await settle(10);

    const choosing = flow.store.getState();
    expect(choosing).toMatchObject({ phase: 'choosing', choice: [0, 0, 0], committing: false });
    // The analytics' choice offered, once for each part the chooser asks about.
    expect(offered.mock.calls).toEqual([[3], [2]]);
    if (choosing.phase !== 'choosing') throw new Error('not choosing');
    // The chosen one first, then each component's orders with the others as
    // chosen; a component with one order has nothing to choose.
    expect([...choosing.previews.keys()]).toEqual(['0,0,0']);
    expect([...choosing.previews.values()].every((preview) => preview.status === 'ready')).toBe(
      true
    );
    // Every preview's state was let go once pictured: the engine holds the sheet and step a.
    expect(io().engine.live()).toBe(2);

    flow.choose(2, 1);
    flow.choose(0, 2);
    await settle(10);
    const chosen = flow.store.getState();
    if (chosen.phase !== 'choosing') throw new Error('not choosing');
    expect(chosen.choice).toEqual([2, 0, 1]);
    expect(chosen.previews.get(foldOrderChoiceKey([2, 0, 1]))?.status).toBe('ready');

    // Choices outside the listed orders change nothing.
    flow.choose(1, 1);
    flow.choose(2, 2);
    flow.choose(5, 0);
    expect(flow.store.getState()).toBe(chosen);

    await flow.commit();
    expect(source.commits).toHaveLength(0);
    await flow.accept(0);
    expect(source.commits).toHaveLength(0);
    await flow.accept(2);
    await settle();
    expect(flow.store.getState()).toMatchObject({ phase: 'done' });
    expect(source.commits).toEqual([
      expect.objectContaining({
        parent: 'a',
        op: expect.objectContaining({ orderJson: '[2,0,1]' }),
      }),
    ]);
    expect(io().held.size).toBe(0);
    // The sheet, step a and the imported step: the pick committed is the state the replay took.
    expect(io().engine.live()).toBe(3);
  });

  it('cancels an unresolved choice when the cursor changes and releases its import', async () => {
    const document = sequenceOf([step('a', null), step('b', 'a')]);
    const { flow, source, io } = setup(document, 'b', { orders: [2] });
    await flow.open(FILE);
    await settle(10);
    source.set({ reader: withFoldCursor(initialFoldReaderState(document.id), document, 'a') });
    await settle();
    expect(flow.store.getState().phase).toBe('idle');
    await flow.accept(0);
    expect(source.commits).toHaveLength(0);
    expect(io().held.size).toBe(0);
  });

  it('says why a pattern was refused, and asks again with a larger budget when the search ran out', async () => {
    const { flow, io } = setup(sequenceOf([step('a', null)]), 'a', {
      refuse: 'import_budget_exceeded',
    });
    await flow.open(FILE);
    expect(flow.store.getState()).toMatchObject({
      phase: 'refused',
      refusal: { kind: 'engine', refused: { refusal: { code: 'import_budget_exceeded' } } },
    });
    await flow.searchLonger();
    expect(io().calls).toEqual(['importCp:after', 'importCp:after']);
  });

  it('bounds repeated retries when no order is found within the search budget', async () => {
    const { flow, io } = setup(sequenceOf([step('a', null)]), 'a', {
      refuse: 'import_budget_exceeded',
    });
    await flow.open(FILE);
    for (let attempt = 0; attempt < 12; attempt += 1) await flow.searchLonger();
    expect(flow.store.getState()).toMatchObject({ phase: 'refused', searchLimited: true });
    const count = io().calls.length;
    await flow.searchLonger();
    expect(io().calls).toHaveLength(count);
  });

  it('searches with the limits a request comes with, and its step says where a pattern of the app’s came from', async () => {
    const { flow, io, source, imported } = setup(sequenceOf([step('a', null)]), 'a');
    await settle();
    const importCp = vi.spyOn(io().engine as unknown as FoldEngineIoCalls, 'importCp');
    await flow.open({ ...FILE, origin: 'project_cp' }, { limits: { maxNodes: 9 } });
    expect(importCp).toHaveBeenCalledExactlyOnceWith(FILE.source, expect.anything(), {
      maxNodes: 9,
    });
    expect(source.commits).toMatchObject([{ op: { kind: 'cp-jump', origin: 'project_cp' } }]);
    expect(imported).toHaveBeenCalledExactlyOnceWith('project_cp', 'insert', { state: 'flat' });
  });

  it('refuses a file it cannot read before the engine is asked', async () => {
    const { flow, io } = setup(sequenceOf([step('a', null)]), 'a');
    await flow.open({ kind: 'file', name: 'photo.png', source: null });
    expect(flow.store.getState()).toMatchObject({
      phase: 'refused',
      refusal: { kind: 'local', code: 'unsupported_file', name: 'photo.png' },
    });
    await flow.open({ kind: 'file', name: 'crane.cp', source: null, unreadable: true });
    expect(flow.store.getState()).toMatchObject({ refusal: { code: 'unreadable_file' } });
    expect(io().calls).toEqual([]);
  });

  it('starts from Edit’s folded figure, committing it as it landed', async () => {
    const figure = { faces: [] } as unknown as OristudioCpFoldedPaperScene;
    const { flow, source, imported } = setup(sequenceOf([step('a', null)]), 'a', {}, async () => ({
      scene: figure,
    }));
    await flow.open({ kind: 'edit-folded-figure' });
    await settle();
    expect(flow.store.getState()).toMatchObject({ phase: 'done', origin: 'edit_folded_figure' });
    expect(source.commits).toHaveLength(1);
    expect(imported).toHaveBeenCalledWith('edit_folded_figure', 'insert', { state: 'flat' });
  });

  it('keeps the selected Edit figure while the folder chooses its face-up side', async () => {
    const scene = { faces: [] } as unknown as OristudioCpFoldedPaperScene;
    const read = vi
      .fn<() => Promise<FoldEditFigureImport | null>>()
      .mockResolvedValueOnce({ scene })
      .mockResolvedValue(null);
    const { flow, io, source } = setup(
      sequenceOf([step('a', null)]),
      'a',
      { refuse: 'import_needs_up' },
      read
    );
    await flow.open({ kind: 'edit-folded-figure' });
    expect(flow.store.getState()).toMatchObject({
      phase: 'refused',
      refusal: { refused: { refusal: { code: 'import_needs_up' } } },
    });
    await flow.chooseUp('front');
    expect(flow.store.getState()).toMatchObject({ phase: 'done' });
    expect(read).toHaveBeenCalledTimes(1);
    expect(io().targets).toHaveLength(2);
    expect(io().targets[1]).toEqual({ ...io().targets[0], up: 'front' });
    expect(source.commits).toHaveLength(1);
  });

  it('cancels a raised import if its destination changed while choosing the side', async () => {
    let current = true;
    const read = vi.fn(async (): Promise<FoldProjectCpImport> => ({
      source: { format: 'cp', text: '' },
      link: { documentId: 'cp', revision: 'selected' },
      current: () => current,
    }));
    const { flow, io, source } = setup(
      sequenceOf([step('a', null)]),
      'a',
      { refuse: 'import_needs_up' },
      undefined,
      read
    );
    await flow.open({ kind: 'project-cp' });
    current = false;
    await flow.chooseUp('back');
    expect(flow.store.getState()).toMatchObject({
      phase: 'refused',
      refusal: { kind: 'local', code: 'changed' },
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(io().targets).toHaveLength(1);
    expect(source.commits).toHaveLength(0);
  });

  it('refuses Edit’s folded figure over the face cap before the engine is asked, as the engine would', async () => {
    const faces = Array.from({ length: FOLD_MAX_FACES + 1 }, () => ({}));
    const figure = { faces } as unknown as OristudioCpFoldedPaperScene;
    const { flow, io, refused } = setup(sequenceOf([step('a', null)]), 'a', {}, async () => ({
      scene: figure,
    }));
    await flow.open({ kind: 'edit-folded-figure' });
    const refusal = {
      code: 'import_too_many_faces',
      face_count: FOLD_MAX_FACES + 1,
      limit: FOLD_MAX_FACES,
    };
    expect(flow.store.getState()).toMatchObject({
      phase: 'refused',
      refusal: { kind: 'engine', refused: { refusal } },
    });
    expect(io().calls).toEqual([]);
    expect(refused).toHaveBeenCalledOnce();
    expect(refused).toHaveBeenCalledWith({ kind: 'engine', refused: { refusal } });

    // At the cap, it goes to the engine.
    const atCap = { faces: faces.slice(1) } as unknown as OristudioCpFoldedPaperScene;
    const second = setup(sequenceOf([step('a', null)]), 'a', {}, async () => ({ scene: atCap }));
    await second.flow.open({ kind: 'edit-folded-figure' });
    await settle();
    expect(second.io().calls).toContain('importEditFoldedFigure:after');
    expect(second.refused).not.toHaveBeenCalled();
  });

  it('hears every refusal once, the engine’s and its own', async () => {
    const { flow, refused } = setup(sequenceOf([step('a', null)]), 'a', {
      refuse: 'import_no_order',
    });
    await flow.open(FILE);
    await flow.open({ kind: 'file', name: 'photo.png', source: null });
    expect(refused.mock.calls).toEqual([
      [
        {
          kind: 'engine',
          refused: expect.objectContaining({ refusal: { code: 'import_no_order' } }),
        },
      ],
      [{ kind: 'local', code: 'unsupported_file', name: 'photo.png' }],
    ]);
  });

  it('says when Edit has no folded figure to start from', async () => {
    const { flow, io } = setup(sequenceOf([step('a', null)]), 'a');
    await flow.open({ kind: 'edit-folded-figure' });
    expect(flow.store.getState()).toMatchObject({
      refusal: { kind: 'local', code: 'no_folded_figure' },
    });
    expect(io().calls).toEqual([]);
  });

  it('refuses to add after a step that has no state', async () => {
    // A newer build's step: locked, so it lands nothing.
    const locked = {
      id: 'b',
      parent: 'a',
      unknown: { id: 'b', parent: 'a', op: { kind: 'sink' } },
    };
    const { flow } = setup(sequenceOf([step('a', null, valleyAt(0.5)), locked]), 'b');
    await flow.open(SAMPLE);
    expect(flow.store.getState()).toMatchObject({ refusal: { kind: 'local', code: 'no_state' } });
  });

  it('drops an import a newer request or a reset replaced, letting it go', async () => {
    const { flow, io } = setup(sequenceOf([step('a', null)]), 'a', { orders: [2] });
    await flow.open(FILE);
    await settle(10);
    expect(io().held.size).toBe(1);
    flow.reset();
    await settle();
    expect(flow.store.getState()).toEqual({ phase: 'idle' });
    expect(io().held.size).toBe(0);
  });
});

describe('foldShapeOfOutline', () => {
  it('reads a square, a rectangle normalised to longer side 1, and nothing from no area', () => {
    expect(
      foldShapeOfOutline([
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ])
    ).toEqual({ kind: 'square' });
    expect(
      foldShapeOfOutline([
        [0, 0],
        [1, 0],
        [1, 0.5],
        [0, 0.5],
      ])
    ).toEqual({ kind: 'rectangle', aspect: [1, 0.5] });
    expect(
      foldShapeOfOutline([
        [0, 0],
        [1, 0],
      ])
    ).toBeNull();
  });

  it('reads any other outline as a polygon of its points', () => {
    const hexagon: [number, number][] = [
      [0.5, 0],
      [1, 0.25],
      [1, 0.75],
      [0.5, 1],
      [0, 0.75],
      [0, 0.25],
    ];
    expect(foldShapeOfOutline(hexagon)).toEqual({ kind: 'polygon', points: hexagon });
    // Four corners, but a square on its corner is no axis-aligned rectangle.
    const diamond: [number, number][] = [
      [0.5, 0],
      [1, 0.5],
      [0.5, 1],
      [0, 0.5],
    ];
    expect(foldShapeOfOutline(diamond)).toEqual({ kind: 'polygon', points: diamond });
  });
});

describe('Linked Collapse transactions', () => {
  const link = { documentId: 'crease-pattern', revision: 'revision-1' };
  const cp: FoldProjectCpImport = {
    source: { format: 'fold', text: '{}' },
    link,
    current: () => true,
  };
  it('commits the captured source with the chosen order', async () => {
    const { flow, source, imported } = setup(
      null,
      null,
      { orders: [2] },
      undefined,
      async () => cp
    );
    await flow.open({ kind: 'project-cp' });
    expect(source.commits).toHaveLength(0);
    flow.choose(0, 1);
    await settle(10);
    await flow.accept(0);
    expect(source.commits[0]?.op).toMatchObject({
      source: link,
      orderJson: '[1]',
      origin: 'project_cp',
    });
    expect(imported).toHaveBeenCalledWith('project_cp', 'insert', { state: 'flat' });
  });
  it('cancels without replacing the saved step', async () => {
    const replace = vi.fn(
      (_landed: import('../engine/foldEngineIoWire').FoldImportFingerprinted) => true
    );
    const { flow, source } = setup(null, null, { orders: [2] }, undefined, async () => ({
      ...cp,
      replace,
    }));
    await flow.open({ kind: 'project-cp', stepId: 'collapse' });
    flow.reset();
    await flow.commit();
    expect(replace).not.toHaveBeenCalled();
    expect(source.commits).toHaveLength(0);
  });
  it('refuses a stale capture and does not replace or append', async () => {
    let current = true;
    const replace = vi.fn(
      (_landed: import('../engine/foldEngineIoWire').FoldImportFingerprinted) => true
    );
    const { flow, source } = setup(null, null, { orders: [2] }, undefined, async () => ({
      ...cp,
      replace,
      current: () => current,
    }));
    await flow.open({ kind: 'project-cp', stepId: 'collapse' });
    current = false;
    await settle(10);
    await flow.accept(0);
    expect(flow.store.getState()).toMatchObject({ phase: 'refused', refusal: { code: 'changed' } });
    expect(replace).not.toHaveBeenCalled();
    expect(source.commits).toHaveLength(0);
  });
  it('lands an explicit refresh against the target parent and replaces once', async () => {
    const replace = vi.fn(
      (_landed: import('../engine/foldEngineIoWire').FoldImportFingerprinted) => true
    );
    const { flow, source, imported } = setup(
      sequenceOf([step('a', null), step('b', 'a')]),
      'b',
      {},
      undefined,
      async () => ({ ...cp, at: 'a', replace })
    );
    await flow.open({ kind: 'project-cp', stepId: 'b' });
    expect(flow.store.getState()).toMatchObject({ phase: 'done', stepId: 'b' });
    expect(replace).toHaveBeenCalledOnce();
    expect(replace.mock.calls[0]?.[0]).toMatchObject({
      op: { source: link, origin: 'project_cp' },
    });
    expect(source.commits).toHaveLength(0);
    expect(imported).toHaveBeenCalledWith('project_cp', 'update', { state: 'flat' });
  });
});

describe('a spot picked in Edit, on Import CP (hold-still-face, build decision 12)', () => {
  const link = { documentId: 'crease-pattern', revision: 'revision-1' };
  const held = [0.3125, 0.625] as const;
  const cp: FoldProjectCpImport = {
    source: { format: 'fold', text: '{}' },
    link,
    current: () => true,
    held,
  };
  const figure = { faces: [] } as unknown as OristudioCpFoldedPaperScene;

  it('goes with the first import into an empty sequence, and the step keeps what the engine held', async () => {
    const { flow, source, io } = setup(null, null, {}, undefined, async () => cp);
    await flow.open({ kind: 'project-cp' });
    await settle();
    expect(io().targets).toEqual([{ kind: 'empty', startSide: 'front', held }]);
    expect(source.commits[0]?.op).toMatchObject({
      origin: 'project_cp',
      source: link,
      heldAt: held,
    });
  });

  it('goes with a pattern that lands in 3D the same way, its step keeping the spot beside `spatial`', async () => {
    const spatial = { order: 'unstacked', others: false } as const;
    const { flow, source, io, imported } = setup(
      null,
      null,
      { spatial },
      undefined,
      async () => cp
    );
    await flow.open({ kind: 'project-cp' });
    await settle();
    expect(io().targets).toEqual([{ kind: 'empty', startSide: 'front', held }]);
    expect(source.commits[0]?.op).toMatchObject({
      origin: 'project_cp',
      heldAt: held,
      spatial: true,
    });
    expect(imported).toHaveBeenCalledExactlyOnceWith('project_cp', 'insert', { state: '3d' });
  });

  it('goes with Edit’s folded figure the same way', async () => {
    const empty = setup(null, null, {}, async () => ({ scene: figure, held }));
    await empty.flow.open({ kind: 'edit-folded-figure' });
    await settle();
    expect(empty.io().targets).toEqual([{ kind: 'empty', startSide: 'front', held }]);
  });

  it('goes in before the first step from the sheet of a sequence with steps, holding the face: no step starts a branch (fold-insert-step D8)', async () => {
    const project = heldInsert();
    const branch = setup(
      sequenceOf([step('a', null)]),
      null,
      {},
      undefined,
      async () => cp,
      undefined,
      project.insertLanded
    );
    const linked = branch.flow.open({ kind: 'project-cp' });
    await settle();
    expect(branch.io().targets).toEqual([{ kind: 'after', state: expect.any(Number), held }]);
    expect(project.handed[0]?.op).toMatchObject({ origin: 'project_cp', heldAt: held });
    expect(branch.flow.store.getState()).toMatchObject({ phase: 'inserting' });
    project.answer(insertedAs('x'));
    await linked;
    expect(branch.flow.store.getState()).toMatchObject({ phase: 'done', stepId: 'x' });
    expect(branch.source.commits).toEqual([]);

    const figured = heldInsert();
    const figure_ = setup(
      sequenceOf([step('a', null)]),
      null,
      {},
      async () => ({ scene: figure, held }),
      undefined,
      undefined,
      figured.insertLanded
    );
    const fromEdit = figure_.flow.open({ kind: 'edit-folded-figure' });
    await settle();
    expect(figured.handed[0]?.op).toMatchObject({ origin: 'edit_folded_figure' });
    figured.answer(insertedAs('y'));
    await fromEdit;
    expect(figure_.flow.store.getState()).toMatchObject({ phase: 'done', stepId: 'y' });
    expect(figure_.source.commits).toEqual([]);
  });

  it('goes with an update of a sequence’s first step, in place, from the sheet', async () => {
    const replace = vi.fn(
      (_landed: import('../engine/foldEngineIoWire').FoldImportFingerprinted) => true
    );
    const update = setup(sequenceOf([step('a', null)]), 'a', {}, undefined, async () => ({
      ...cp,
      at: null,
      replace,
    }));
    await update.flow.open({ kind: 'project-cp', stepId: 'a' });
    await settle();
    expect(update.io().targets).toEqual([{ kind: 'after', state: expect.any(Number), held }]);
    expect(replace).toHaveBeenCalledOnce();
    expect(replace.mock.calls[0]?.[0].op).toMatchObject({
      origin: 'project_cp',
      source: link,
      heldAt: held,
    });
  });

  it('stays behind on a later import, which lands after the step before and keeps its view', async () => {
    const later = setup(sequenceOf([step('a', null)]), 'a', {}, undefined, async () => cp);
    await later.flow.open({ kind: 'project-cp' });
    await settle();
    expect(later.io().targets).toEqual([{ kind: 'after', state: expect.any(Number) }]);
    expect(later.source.commits[0]?.op).not.toHaveProperty('heldAt');

    const fromFigure = setup(sequenceOf([step('a', null)]), 'a', {}, async () => ({
      scene: figure,
      held,
    }));
    await fromFigure.flow.open({ kind: 'edit-folded-figure' });
    await settle();
    expect(fromFigure.io().targets).toEqual([{ kind: 'after', state: expect.any(Number) }]);
  });

  it('sends none when the sheet holds the middle of its paper', async () => {
    const { flow, source, io } = setup(null, null, {}, undefined, async () => ({
      ...cp,
      held: undefined,
    }));
    await flow.open({ kind: 'project-cp' });
    await settle();
    expect(io().targets).toEqual([{ kind: 'empty', startSide: 'front' }]);
    expect(source.commits[0]?.op).not.toHaveProperty('heldAt');
  });
});

describe('Import CP’s order chosen in the Layer order dialog (row H10)', () => {
  const PICKED = Uint32Array.from([3, 1, 4, 1]);

  /** A dialog that answers `answer`, and the asks it heard with their signals. */
  function dialog(
    answer: FoldImportLayerOrderAnswer | (() => Promise<FoldImportLayerOrderAnswer>)
  ) {
    const asks: FoldImportLayerOrderAsk[] = [];
    const signals: AbortSignal[] = [];
    const choose = vi.fn(async (ask: FoldImportLayerOrderAsk, signal: AbortSignal) => {
      asks.push(ask);
      signals.push(signal);
      return typeof answer === 'function' ? answer() : answer;
    });
    return { choose, asks, signals };
  }

  /** A dialog that stays open until its test answers it: the answer, as the dialog would give it. */
  function openDialog() {
    let answer: (value: FoldImportLayerOrderAnswer) => void = () => undefined;
    const made = dialog(() => new Promise((resolve) => (answer = resolve)));
    return { ...made, answer: (value: FoldImportLayerOrderAnswer) => answer(value) };
  }

  it('opens the dialog on the import’s default order, and Apply lands the order it chose as one step', async () => {
    const { choose, asks } = dialog({ kind: 'applied', relations: PICKED, digest: DIGEST });
    const { flow, source, io, imported, offered } = setup(
      sequenceOf([step('a', null)]),
      'a',
      { orders: [3, 2] },
      undefined,
      undefined,
      choose
    );
    await flow.open(FILE);
    await settle(10);

    expect(choose).toHaveBeenCalledOnce();
    expect(asks[0]).toMatchObject({
      request: FILE,
      opening: { source: { digest: DIGEST }, look: { side: 'back', turn_deg: 90 } },
    });
    expect(flow.store.getState()).toMatchObject({ phase: 'done', origin: 'cp' });
    expect(io().calls).toEqual([
      'importCp:after',
      'importLayerOpening:0,0',
      `importPickLayerOrder:${DIGEST}:3,1,4,1`,
      'releaseImports:101',
    ]);
    // One step, so one undo entry, of exactly the order the dialog chose.
    expect(source.commits).toEqual([
      expect.objectContaining({
        parent: 'a',
        op: expect.objectContaining({ kind: 'cp-jump', orderJson: 'layer:3,1,4,1' }),
      }),
    ]);
    expect(imported).toHaveBeenCalledExactlyOnceWith('cp', 'insert', { state: 'flat' });
    // The canvas's chooser never asked.
    expect(offered).not.toHaveBeenCalled();
    expect(io().held.size).toBe(0);
  });

  it('lands the default order on an Apply that changed nothing', async () => {
    const { choose } = dialog({ kind: 'unchanged' });
    const { flow, source, io } = setup(
      sequenceOf([step('a', null)]),
      'a',
      { orders: [3, 2] },
      undefined,
      undefined,
      choose
    );
    await flow.open(FILE);
    await settle(10);
    expect(flow.store.getState()).toMatchObject({ phase: 'done' });
    expect(io().calls).toEqual([
      'importCp:after',
      'importLayerOpening:0,0',
      'importPick:0,0',
      'releaseImports:101',
    ]);
    expect(source.commits).toEqual([
      expect.objectContaining({ op: expect.objectContaining({ orderJson: '[0,0]' }) }),
    ]);
  });

  it.each([
    [
      'an Apply',
      { kind: 'applied', relations: PICKED, digest: DIGEST, turnDeg: 120 },
      `importPickLayerOrder:${DIGEST}:3,1,4,1`,
    ],
    ['an Apply that only turned it', { kind: 'unchanged', turnDeg: 120 }, 'importPick:0,0'],
  ] as const)(
    'turns the import to the dialog’s Rotate before it lands, so the step itself is stored turned: %s',
    async (_what, answer, pick) => {
      const { choose } = dialog(answer);
      const { flow, source, io } = setup(
        sequenceOf([step('a', null)]),
        'a',
        { orders: [3, 2] },
        undefined,
        undefined,
        choose
      );
      await flow.open(FILE);
      await settle(10);
      expect(flow.store.getState()).toMatchObject({ phase: 'done' });
      expect(io().calls).toEqual([
        'importCp:after',
        'importLayerOpening:0,0',
        'importTurn:120',
        pick,
        'releaseImports:101',
      ]);
      // One step, as ever: no rotate step after it.
      expect(source.commits).toHaveLength(1);
    }
  );

  it.each([
    [
      'an Apply',
      { kind: 'applied', relations: PICKED, digest: DIGEST, side: 'front' },
      'importTurn:90:front',
      `importPickLayerOrder:${DIGEST}:3,1,4,1`,
    ],
    [
      'an Apply that only turned it over',
      { kind: 'unchanged', side: 'front' },
      'importTurn:90:front',
      'importPick:0,0',
    ],
    [
      'an Apply that turned it and turned it over',
      { kind: 'unchanged', turnDeg: 120, side: 'front' },
      'importTurn:120:front',
      'importPick:0,0',
    ],
  ] as const)(
    'turns the import over to the side the dialog showed before it lands, at the dialog’s turn or the look’s: %s',
    async (_what, answer, turn, pick) => {
      const { choose } = dialog(answer);
      const { flow, source, io } = setup(
        sequenceOf([step('a', null)]),
        'a',
        { orders: [3, 2] },
        undefined,
        undefined,
        choose
      );
      await flow.open(FILE);
      await settle(10);
      expect(flow.store.getState()).toMatchObject({ phase: 'done' });
      expect(io().calls).toEqual([
        'importCp:after',
        'importLayerOpening:0,0',
        turn,
        pick,
        'releaseImports:101',
      ]);
      // One step, as ever: no Turn over step after it.
      expect(source.commits).toHaveLength(1);
    }
  );

  it('cancels the import on Cancel: nothing committed, the import let go', async () => {
    const { choose } = dialog({ kind: 'cancelled' });
    const { flow, source, io, imported, session } = setup(
      sequenceOf([step('a', null)]),
      'a',
      { orders: [2] },
      undefined,
      undefined,
      choose
    );
    const before = session.store.getState().cursor;
    await flow.open(FILE);
    await settle(10);
    expect(flow.store.getState()).toEqual({ phase: 'idle' });
    expect(source.commits).toEqual([]);
    expect(imported).not.toHaveBeenCalled();
    expect(io().held.size).toBe(0);
    expect(session.store.getState().cursor).toBe(before);
  });

  it('steps aside while the dialog is open, and keeps its own chooser when there is no dialog to ask', async () => {
    const { choose, answer } = openDialog();
    const { flow, source, offered } = setup(
      sequenceOf([step('a', null)]),
      'a',
      { orders: [3, 1, 2] },
      undefined,
      undefined,
      choose
    );
    void flow.open(FILE);
    await settle(10);
    expect(flow.store.getState()).toEqual({ phase: 'ordering', request: FILE });

    // Busy or unavailable: the chooser asks, as without the dialog.
    answer({ kind: 'fallback' });
    await settle(10);
    expect(flow.store.getState()).toMatchObject({
      phase: 'choosing',
      choice: [0, 0, 0],
      committing: false,
    });
    expect(offered.mock.calls).toEqual([[3], [2]]);
    expect(source.commits).toEqual([]);
  });

  it('keeps its own chooser when the engine can’t open the import onto the dialog’s faces', async () => {
    const { choose } = dialog({ kind: 'cancelled' });
    const { flow, io } = setup(
      sequenceOf([step('a', null)]),
      'a',
      { orders: [2], layerUnavailable: true },
      undefined,
      undefined,
      choose
    );
    await flow.open(FILE);
    await settle(10);
    expect(choose).not.toHaveBeenCalled();
    expect(flow.store.getState()).toMatchObject({ phase: 'choosing', choice: [0] });
    expect(io().calls.slice(0, 2)).toEqual(['importCp:after', 'importLayerOpening:0']);
  });

  it('imports a pattern with one order straight through, never asking the dialog', async () => {
    const { choose } = dialog({ kind: 'cancelled' });
    const { flow, source, io } = setup(
      sequenceOf([step('a', null)]),
      'a',
      {},
      undefined,
      undefined,
      choose
    );
    await flow.open(SAMPLE);
    await settle();
    expect(choose).not.toHaveBeenCalled();
    expect(flow.store.getState()).toMatchObject({ phase: 'done', origin: 'sample' });
    expect(io().calls).toEqual(['importCp:after', 'importPick:', 'releaseImports:101']);
    expect(source.commits).toHaveLength(1);
  });

  it('withdraws the dialog on a reset, and drops its late answer', async () => {
    const { choose, signals, answer } = openDialog();
    const { flow, source, io } = setup(
      sequenceOf([step('a', null)]),
      'a',
      { orders: [2] },
      undefined,
      undefined,
      choose
    );
    void flow.open(FILE);
    await settle(10);
    expect(signals[0]?.aborted).toBe(false);
    flow.reset();
    expect(signals[0]?.aborted).toBe(true);
    answer({ kind: 'applied', relations: PICKED, digest: DIGEST });
    await settle(10);
    expect(flow.store.getState()).toEqual({ phase: 'idle' });
    expect(source.commits).toEqual([]);
    expect(io().calls.some((call) => call.startsWith('importPickLayerOrder'))).toBe(false);
    expect(io().held.size).toBe(0);
  });

  it('withdraws the dialog when Import CP goes (a dispose, as Back to another workspace does), landing nothing', async () => {
    const { choose, signals, answer } = openDialog();
    const { flow, source, io, imported, runtime } = setup(
      sequenceOf([step('a', null)]),
      'a',
      { orders: [2] },
      undefined,
      undefined,
      choose
    );
    void flow.open(FILE);
    await settle(10);
    expect(flow.store.getState()).toMatchObject({ phase: 'ordering' });
    flow.dispose();
    expect(signals[0]?.aborted).toBe(true);
    // The dialog closed answering `cancelled`; even an Apply racing it lands nothing.
    answer({ kind: 'applied', relations: PICKED, digest: DIGEST });
    await settle(10);
    expect(source.commits).toEqual([]);
    expect(imported).not.toHaveBeenCalled();
    expect(io().calls.some((call) => call.startsWith('importPickLayerOrder'))).toBe(false);
    expect(io().held.size).toBe(0);
    expect(runtime.holders()).toBe(0);
  });

  it('withdraws the dialog when the step it imports after moves under it (an undo), and lets the import go', async () => {
    const document = sequenceOf([step('a', null), step('b', 'a')]);
    const { choose, signals, answer } = openDialog();
    const { flow, source, io } = setup(
      document,
      'b',
      { orders: [2] },
      undefined,
      undefined,
      choose
    );
    void flow.open(FILE);
    await settle(10);
    expect(flow.store.getState()).toMatchObject({ phase: 'ordering' });
    source.set({ reader: withFoldCursor(initialFoldReaderState(document.id), document, 'a') });
    await settle();
    expect(signals[0]?.aborted).toBe(true);
    expect(flow.store.getState()).toEqual({ phase: 'idle' });
    answer({ kind: 'cancelled' });
    await settle(10);
    expect(source.commits).toEqual([]);
    expect(io().held.size).toBe(0);
  });

  it('says plainly when the engine refuses the order the dialog chose, with nothing to search again', async () => {
    for (const code of ['import_order_open', 'import_budget_exceeded']) {
      const { choose } = dialog({ kind: 'applied', relations: PICKED, digest: DIGEST });
      const { flow, source, io, refused } = setup(
        sequenceOf([step('a', null)]),
        'a',
        { orders: [2], layerRefuse: code },
        undefined,
        undefined,
        choose
      );
      await flow.open(FILE);
      await settle(10);
      const state = flow.store.getState();
      expect(state).toMatchObject({
        phase: 'refused',
        refusal: { kind: 'engine', via: 'layer_order', refused: { refusal: { code } } },
      });
      if (state.phase !== 'refused') throw new Error('not refused');
      const t = ((_key: string, english: string) => english) as unknown as TFunction;
      const searchLonger = vi.fn();
      const notice = foldImportNotice(t, state.refusal, { searchLonger });
      expect(notice).toMatchObject({
        code,
        text: 'Fold couldn’t land this layer order. Nothing was imported.',
        actions: [],
      });
      // Search longer is no fix for it, whoever asks.
      await flow.searchLonger();
      expect(io().calls.filter((call) => call.startsWith('importCp'))).toHaveLength(1);
      expect(source.commits).toEqual([]);
      // The analytics hear the engine's code.
      expect(refused).toHaveBeenCalledWith(
        expect.objectContaining({ refused: expect.objectContaining({ refusal: { code } }) })
      );
    }
  });

  it('asks for the dialog’s code only once an import reports several orders', async () => {
    const one = setup(
      sequenceOf([step('a', null)]),
      'a',
      {},
      undefined,
      undefined,
      dialog({ kind: 'cancelled' }).choose
    );
    await one.flow.open(SAMPLE);
    await settle();
    expect(one.prefetched).not.toHaveBeenCalled();
    const several = setup(
      sequenceOf([step('a', null)]),
      'a',
      { orders: [2] },
      undefined,
      undefined,
      dialog({ kind: 'cancelled' }).choose
    );
    await several.flow.open(FILE);
    await settle(10);
    expect(several.prefetched).toHaveBeenCalledOnce();
  });
});

describe('Import CP’s Hold still pin, in the Layer order dialog (hold-still-face, P8–P11)', () => {
  const PICKED = Uint32Array.from([3, 1, 4, 1]);
  const HELD = { spot: { x: 12.5, y: -40 }, startingFaceId: 4, sideChanged: true };

  /** A dialog that answers `answer`, and the asks it heard. */
  function dialog(answer: FoldImportLayerOrderAnswer) {
    const asks: FoldImportLayerOrderAsk[] = [];
    const choose = vi.fn(async (ask: FoldImportLayerOrderAsk) => {
      asks.push(ask);
      return answer;
    });
    return { choose, asks };
  }

  it('lands a face the pin picked in one engine call, its turn going with it, and says so once', async () => {
    const { choose, asks } = dialog({
      kind: 'applied',
      relations: PICKED,
      digest: DIGEST,
      turnDeg: 270,
      held: HELD,
    });
    const { flow, source, io, imported, heldChanged } = setup(
      null,
      null,
      { orders: [3, 2] },
      undefined,
      undefined,
      choose
    );
    await flow.open(FILE);
    await settle(10);

    // Into an empty sequence the import lands on the flat sheet: the engine offers the pin.
    expect(asks[0]?.opening.held).toEqual(PIN);
    expect(flow.store.getState()).toMatchObject({ phase: 'done', origin: 'cp' });
    // No turn ahead of the pick: the dialog's turn, in the new face's terms, travels inside it.
    expect(io().calls).toEqual([
      'importCp:empty',
      'importLayerOpening:0,0',
      `importPickLayerOrder:${DIGEST}:3,1,4,1:held:12.5,-40:270:4`,
      'releaseImports:101',
    ]);
    // One step, the order the dialog chose, keeping the spot the engine held.
    expect(source.commits).toEqual([
      expect.objectContaining({
        parent: null,
        op: expect.objectContaining({ orderJson: 'layer:3,1,4,1', heldAt: [12.5, -40] }),
      }),
    ]);
    expect(imported).toHaveBeenCalledExactlyOnceWith('cp', 'insert', { state: 'flat' });
    expect(heldChanged).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('hands the side the dialog showed to the pick with the turn, in the new face’s terms', async () => {
    const { choose } = dialog({
      kind: 'applied',
      relations: PICKED,
      digest: DIGEST,
      turnDeg: 270,
      side: 'back',
      held: HELD,
    });
    const { flow, io } = setup(null, null, { orders: [3, 2] }, undefined, undefined, choose);
    await flow.open(FILE);
    await settle(10);
    expect(flow.store.getState()).toMatchObject({ phase: 'done', origin: 'cp' });
    expect(io().calls).toEqual([
      'importCp:empty',
      'importLayerOpening:0,0',
      `importPickLayerOrder:${DIGEST}:3,1,4,1:held:12.5,-40:270:4:back`,
      'releaseImports:101',
    ]);
  });

  it('counts a face picked on the same side as no side change', async () => {
    const { choose, asks } = dialog({
      kind: 'applied',
      relations: PICKED,
      digest: DIGEST,
      turnDeg: 90,
      held: { ...HELD, sideChanged: false },
    });
    const { flow, source, heldChanged } = setup(
      null,
      null,
      { orders: [2] },
      undefined,
      undefined,
      choose
    );
    await flow.open(FILE);
    await settle(10);
    expect(asks[0]?.opening.held).toEqual(PIN);
    expect(source.commits).toHaveLength(1);
    expect(heldChanged).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('says plainly when the engine refuses the face picked, landing nothing and counting nothing', async () => {
    const { choose } = dialog({
      kind: 'applied',
      relations: PICKED,
      digest: DIGEST,
      turnDeg: 270,
      held: HELD,
    });
    const { flow, source, io, heldChanged } = setup(
      null,
      null,
      { orders: [2], layerRefuse: 'import_layer_unavailable' },
      undefined,
      undefined,
      choose
    );
    await flow.open(FILE);
    await settle(10);
    expect(flow.store.getState()).toMatchObject({
      phase: 'refused',
      refusal: {
        kind: 'engine',
        via: 'layer_order',
        refused: { refusal: { code: 'import_layer_unavailable' } },
      },
    });
    expect(source.commits).toEqual([]);
    expect(heldChanged).not.toHaveBeenCalled();
    expect(io().calls.filter((call) => call.startsWith('importTurn'))).toEqual([]);
  });

  it('offers no pin after a step, whose model the import continues, and lands an Apply as before', async () => {
    const { choose, asks } = dialog({
      kind: 'applied',
      relations: PICKED,
      digest: DIGEST,
      turnDeg: 120,
    });
    const { flow, io, heldChanged } = setup(
      sequenceOf([step('a', null)]),
      'a',
      { orders: [3, 2] },
      undefined,
      undefined,
      choose
    );
    await flow.open(FILE);
    await settle(10);
    expect(asks[0]?.opening).not.toHaveProperty('held');
    expect(io().calls).toEqual([
      'importCp:after',
      'importLayerOpening:0,0',
      'importTurn:120',
      `importPickLayerOrder:${DIGEST}:3,1,4,1`,
      'releaseImports:101',
    ]);
    expect(heldChanged).not.toHaveBeenCalled();
  });
});

it('requires explicit acceptance even when a bounded CP search lists only one order', async () => {
  const { flow, source } = setup(null, null, { orders: [1], truncated: true });
  await flow.open(FILE);
  await settle(10);
  expect(flow.store.getState()).toMatchObject({ phase: 'choosing', confirmed: [false] });
  await flow.commit();
  expect(source.commits).toHaveLength(0);
  await flow.accept(0);
  expect(source.commits).toHaveLength(1);
});

describe('Import CP of several files, through the flow (foldImportQueue)', () => {
  /** A dropped crease pattern. */
  const cp = (name: string): PickedFile => ({
    name,
    type: '',
    size: 9,
    read: async () => new TextEncoder().encode('1 0 0 1 1'),
  });
  /** Each committed step's parent, in commit order. */
  const parents = (source: { commits: { parent: string | null }[] }) =>
    source.commits.map((draft) => draft.parent);

  it('commits a step in the batch it was opened in, and one opened alone in none', async () => {
    const { flow, source } = setup(sequenceOf([step('a', null)]), 'a');
    await flow.open(FILE, { batch: 5 });
    await settle();
    await flow.open(SAMPLE);
    await settle();
    expect(source.batches).toEqual([5, undefined]);
  });

  it('imports no file of several at a step that is not the tip, pausing on the first with why: one step goes in at a time (fold-insert-step D5)', async () => {
    const insert = heldInsert();
    const { flow, source, io } = setup(
      sequenceOf([step('a', null), step('b', 'a')]),
      'a',
      {},
      undefined,
      undefined,
      undefined,
      insert.insertLanded
    );
    const queue = createFoldImportQueue({ flow });
    queue.start(['1.cp', '2.cp'].map(cp), 'drop');
    await settle(30);
    expect(queue.store.getState()).toMatchObject({ status: 'paused', index: 0, imported: 0 });
    expect(flow.store.getState()).toMatchObject({
      phase: 'refused',
      refusal: { kind: 'local', code: 'several_part_way' },
    });
    const state = flow.store.getState();
    if (state.phase !== 'refused') throw new Error('not refused');
    const t = ((_key: string, english: string) => english) as unknown as TFunction;
    expect(foldImportNotice(t, state.refusal, { searchLonger: vi.fn() })).toMatchObject({
      title: 'One file at a time here',
      text: 'Part way through the sequence, crease patterns go in one at a time. Import one file, or go to the last step to import several.',
    });
    // Nothing read into the engine, nothing put in.
    expect(io().calls).toEqual([]);
    expect(insert.insertLanded).not.toHaveBeenCalled();
    expect(source.commits).toEqual([]);
    queue.dispose();
  });

  it('puts one file in part way as one import, no batch (fold-insert-step D8)', async () => {
    const insert = heldInsert();
    const { flow } = setup(
      sequenceOf([step('a', null), step('b', 'a')]),
      'a',
      {},
      undefined,
      undefined,
      undefined,
      insert.insertLanded
    );
    const queue = createFoldImportQueue({ flow });
    queue.start(['1.cp'].map(cp), 'drop');
    await settle(30);
    expect(insert.insertLanded).toHaveBeenCalledOnce();
    expect(insert.handed[0]).not.toHaveProperty('batch');
    insert.answer(insertedAs('x'));
    await settle(30);
    expect(queue.store.getState()).toMatchObject({ status: 'finished', imported: 1 });
    queue.dispose();
  });

  it('imports each file as a step after the one before, all in one batch, the cursor on the last', async () => {
    const { flow, source, session } = setup(sequenceOf([step('a', null)]), 'a');
    const queue = createFoldImportQueue({ flow });
    queue.start(['2.cp', '10.cp', '1.cp'].map(cp), 'drop');
    await settle(30);

    expect(queue.store.getState()).toEqual({ status: 'finished', total: 3, imported: 3 });
    expect(parents(source)).toEqual(['a', 'fstep-1', 'fstep-2']);
    expect(source.batches).toEqual([source.batches[0], source.batches[0], source.batches[0]]);
    expect(source.batches[0]).toEqual(expect.any(Number));
    expect(session.store.getState().cursor).toBe('fstep-3');
    queue.dispose();
  });

  it('starts an empty sequence on the first file’s sheet and adds the rest after it', async () => {
    const { flow, source } = setup(null, null);
    const queue = createFoldImportQueue({ flow });
    queue.start(['1.cp', '2.cp'].map(cp), 'pick');
    await settle(30);

    const first = source.read().held?.document.steps[0]?.id;
    expect(parents(source)).toEqual([null, first]);
    expect(source.commits[0]).toHaveProperty('adopt');
    expect(source.commits[1]).not.toHaveProperty('adopt');
    queue.dispose();
  });

  it('waits for each file’s order in the Layer order dialog before opening the next', async () => {
    const asked: FoldImportLayerOrderAsk[] = [];
    const choose = async (ask: FoldImportLayerOrderAsk): Promise<FoldImportLayerOrderAnswer> => {
      asked.push(ask);
      return { kind: 'unchanged' };
    };
    const { flow, source } = setup(
      sequenceOf([step('a', null)]),
      'a',
      { orders: [2] },
      undefined,
      undefined,
      choose
    );
    const queue = createFoldImportQueue({ flow });
    queue.start(['1.cp', '2.cp'].map(cp), 'drop');
    await settle(40);

    expect(asked.map((ask) => (ask.request.kind === 'file' ? ask.request.name : null))).toEqual([
      '1.cp',
      '2.cp',
    ]);
    expect(parents(source)).toEqual(['a', 'fstep-1']);
    expect(source.batches[1]).toBe(source.batches[0]);
    queue.dispose();
  });

  it('waits for each file’s order on the canvas chooser, and goes on once it is accepted', async () => {
    const { flow, source } = setup(sequenceOf([step('a', null)]), 'a', { orders: [2] });
    const queue = createFoldImportQueue({ flow });
    queue.start(['1.cp', '2.cp'].map(cp), 'drop');
    await settle(20);
    expect(flow.store.getState()).toMatchObject({ phase: 'choosing', request: { name: '1.cp' } });
    expect(source.commits).toHaveLength(0);

    await flow.accept(0);
    await settle(20);
    expect(flow.store.getState()).toMatchObject({ phase: 'choosing', request: { name: '2.cp' } });
    await flow.accept(0);
    await settle(10);

    expect(parents(source)).toEqual(['a', 'fstep-1']);
    expect(queue.store.getState()).toEqual({ status: 'finished', total: 2, imported: 2 });
    queue.dispose();
  });
});
