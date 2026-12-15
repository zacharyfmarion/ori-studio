import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveFoldPick, type FoldPick } from '../canvas/foldPicking';
import { foldPlacedHitTest } from '../canvas/placed/foldPlacedPicking';
import { FOLD_TOP_VIEW } from '../canvas/placed/foldPlacedCamera';
import { picking, raised, RADII } from '../canvas/placed/foldPlacedPicks.fixtures';
import { canonicalJson, type FoldStateFingerprint } from '../document/foldDigest';
import { rebaseFoldSteps, type FoldRebaseNode } from '../document/foldRebase';
import {
  initialFoldReaderState,
  withFoldCursor,
  type FoldReaderState,
} from '../document/foldReaderState';
import { createFoldReplayer, type FoldReplayProgress } from '../document/foldReplay';
import { sequenceOf } from '../document/foldSequence.fixtures';
import {
  isLockedStep,
  SQUARE_PAPER,
  type FoldChoices,
  type FoldCollapseOp,
  type FoldOp,
  type FoldSequenceDocument,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import { canInsertFoldOp, foldInsertTarget, insertFoldStep } from '../document/foldSequenceEdits';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import { buildFoldStep } from '../tools/foldStepBuilder';
import { FOLD_EVERY_LAYER } from '../tools/foldToolState';
import {
  flatPrecrease,
  flatStep,
  FOLD_INSERT_AFTER_SHEET,
  FOLD_INSERT_CASES,
  foldInsertBridge,
  foldInsertCase,
  foldInsertDeleted,
  foldInsertKeptWrite,
  foldInsertMismatches,
  foldInsertViolations,
  openedFoldFixture,
  precreaseAcross,
  repeatOfPrecreases,
  type FoldInsertAcross,
  type FoldInsertAt,
} from './foldRebase.fixtures';
import type { FoldRebaseInProcess } from './foldRebaseInProcess';

/**
 * Insert end to end over the real bridge (`implementation-plans/fold-insert-step.md`,
 * "Tests", lane D): each fixture replayed through the in-process port, a
 * precrease put in after the sheet and after a step part way along the path
 * on screen — built as the Precrease tool builds it, and as a valley fold
 * through every layer along the same line (D8) — every step under it
 * folded again by the walk, the document written, and the written document
 * replayed from scratch. The walk says, before anything is written, what
 * that replay will say of each step: it must be exactly right, step by step,
 * so the review asks about what the folder will see and nothing else.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');

/** X's id: one no fixture holds. */
const X = 'fstep-inserted';

async function bridge() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return foldInsertBridge(new wasm.FoldEngine());
}
type Bridge = Awaited<ReturnType<typeof bridge>>;

/**
 * X as the Precrease tool builds it on raise-flap-3d's first step, the right
 * half raised to 90°: two clicks on the half on the table, seen from above,
 * on the fixture's own copy of that state (`foldPlacedPicks.fixtures.ts`),
 * which the caller checks is the same state.
 */
async function placedPrecrease(
  from: SheetPoint,
  to: SheetPoint
): Promise<{ op: FoldOp; fingerprint: string }> {
  const r = await raised();
  const map = r.mapAt(FOLD_TOP_VIEW);
  const picks = picking(r, map);
  const clickAt = (point: SheetPoint, earlier: readonly FoldPick[]): FoldPick => {
    const pointer = map.sheet(point);
    if (!pointer) throw new Error(`${point} is not drawn`);
    const hit = foldPlacedHitTest(picks, 'folded', pointer, earlier, RADII.point, (index) => ({
      pane: 'folded',
      at: pointer,
      pick: resolveFoldPick(index, 'folded', pointer, RADII, {
        snap: 'free',
        edges: false,
        free: false,
      }),
    }));
    if (!hit?.pick) throw new Error(`nothing picked at ${point}`);
    return hit.pick;
  };
  const first = clickAt(from, []);
  const second = clickAt(to, [first]);
  const index = picks.index(first.placed!.plane, first.placed);
  if (!index) throw new Error('no index for the plane');
  const built = buildFoldStep(
    {
      kind: 'precrease',
      precreaseDirection: 'valley',
      lineMode: 'free',
      picks: [first, second],
      candidate: null,
      swapped: false,
      seed: FOLD_EVERY_LAYER,
    },
    index
  );
  if (built.status !== 'built') throw new Error(`not built: ${JSON.stringify(built)}`);
  return { op: built.op, fingerprint: r.e.calls.fingerprint(r.state) };
}

interface Inserted {
  nodes: ReadonlyMap<string, FoldRebaseNode<number>>;
  /** The document with X in, every step kept as the walk folded it, the ones Insert anyway deletes too ({@link foldInsertKeptWrite}). */
  written: FoldSequenceDocument;
  /** Its replay from scratch. */
  now: FoldReplayProgress<number>;
  /** Every way that replay parts from the walk's word, or from the steps the insert leaves alone. */
  mismatches: string[];
  /** What Insert anyway writes (D9): the steps the walk deletes, the document, and its replay from scratch. */
  accepted: {
    deletes: readonly string[];
    written: FoldSequenceDocument;
    now: FoldReplayProgress<number>;
  };
  /** Every step OK before that the replay of what Insert anyway wrote finds otherwise, or deleted and still there (D9). */
  violations: string[];
}

/**
 * Put X in after `after`, refold, and write it twice — every step kept, and
 * as Insert anyway writes it — replaying each afresh.
 */
async function insert(
  e: Bridge,
  document: FoldSequenceDocument,
  reader: FoldReaderState,
  old: FoldReplayProgress<number>,
  after: string | null,
  x: { op: FoldOp; choices?: FoldChoices }
): Promise<Inserted> {
  const { port } = e;
  const target = foldInsertTarget(document, reader.activeChild, after);
  if (target.status !== 'insert') throw new Error(`no insert after ${after}: ${target.status}`);
  const parent = after === null ? old.sheet.state : (old.steps.get(after)?.state ?? null);
  if (parent === null) throw new Error(`${after} did not land`);
  const landed = await port.step(parent, x);
  if (!landed.landed) throw new Error(`X refused: ${landed.code}`);

  const result = await rebaseFoldSteps(port, {
    document,
    activeChild: reader.activeChild,
    after,
    before: target.before,
    inserted: { id: X, ...x, state: landed.state, fingerprint: landed.fingerprint },
    old,
    current: () => true,
  });
  if (result.status !== 'done') throw new Error(`the walk ended ${JSON.stringify(result)}`);
  const kept = foldInsertKeptWrite(document, result, X);
  if (!kept) throw new Error('the write was refused');
  const later = { repins: result.repins, deletes: result.deletes };
  const accepted = insertFoldStep(document, result.draft, later, () => X);
  if (!accepted) throw new Error('Insert anyway’s write was refused');
  expect(canonicalJson(accepted.document)).toBe(canonicalJson(result.document));

  const replayer = createFoldReplayer(port);
  const replay = async (written: FoldSequenceDocument, loadId: number) => {
    const now = await replayer.run({
      loadId,
      sequence: written,
      activeChild: withFoldCursor(reader, written, X).activeChild,
    });
    if (!now?.done) throw new Error('the replay of the written document did not finish');
    return now;
  };
  const now = await replay(kept.written, 2);
  const mismatches = foldInsertMismatches({
    engine: e.flat,
    old,
    walk: { nodes: kept.nodes, repins: result.repins },
    written: kept.written,
    now,
    x: { id: X, fingerprint: landed.fingerprint },
  }).map((mismatch) => mismatch.text);
  replayer.clear();
  const acceptedNow = await replay(accepted.document, 3);
  const violations = foldInsertViolations({
    old,
    deleted: foldInsertDeleted(document, result.deletes),
    written: accepted.document,
    now: acceptedNow,
  }).map((violation) => violation.text);

  replayer.clear();
  for (const state of result.owned) port.release(state);
  port.release(landed.state);
  return {
    nodes: result.nodes,
    written: kept.written,
    now,
    mismatches,
    accepted: { deletes: result.deletes, written: accepted.document, now: acceptedNow },
    violations,
  };
}

async function replayed(
  port: FoldRebaseInProcess,
  document: FoldSequenceDocument,
  reader: FoldReaderState
): Promise<FoldReplayProgress<number>> {
  const old = await createFoldReplayer(port).run({
    loadId: 1,
    sequence: document,
    activeChild: reader.activeChild,
  });
  if (!old?.done) throw new Error('the replay did not finish');
  return old;
}

/** Each insert, X built on its parent as the tool builds it. */
async function insertedAt(
  e: Bridge,
  document: FoldSequenceDocument,
  reader: FoldReaderState,
  old: FoldReplayProgress<number>,
  where: FoldInsertAt
): Promise<Inserted> {
  const parent = where.after === null ? old.sheet.state : old.steps.get(where.after)?.state;
  if (parent == null) throw new Error(`${where.after} did not land`);
  return insert(e, document, reader, old, where.after, flatPrecrease(e.flat, parent, where));
}

/** The states a port has landed so far: X's, the first fold an insert asks for, and the sheet's, which only a fresh replay asks for. */
interface Landed {
  x: number | null;
  sheet: number | null;
}

/**
 * The port, but with the first fold `misreports` picks answered at
 * `fingerprint`, as a broken engine call would leave it: the walk then
 * predicts what the written document will not replay, or the replay says
 * what the steps did not do. Asked of the state each fold starts from.
 */
function misreporting(
  port: FoldRebaseInProcess,
  fingerprint: FoldStateFingerprint,
  misreports: (parent: number, landed: Landed) => boolean
): FoldRebaseInProcess {
  const landed: Landed = { x: null, sheet: null };
  let told = false;
  return {
    ...port,
    sheet: async (paper) => {
      const outcome = await port.sheet(paper);
      if (outcome.landed) landed.sheet ??= outcome.state;
      return outcome;
    },
    step: async (parent, step) => {
      const outcome = await port.step(parent, step);
      if (!outcome.landed) return outcome;
      const lie = !told && misreports(parent, landed);
      landed.x ??= outcome.state;
      if (!lie) return outcome;
      told = true;
      return { ...outcome, fingerprint };
    },
  };
}

/** Releases reach the engine in a batch a microtask later (`createFoldEnginePort`), as the corpus check waits for them. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Whether the engine still holds `state`: a state it let go of it answers nothing for. */
function holds(e: Bridge, state: number): boolean {
  try {
    e.calls.summary(state);
    return true;
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === 'unknown_state') return false;
    throw error;
  }
}

describe.skipIf(!existsSync(WASM))('Insert end to end (the walk, the write, the replay)', () => {
  for (const { file, partWay } of FOLD_INSERT_CASES) {
    it(`predicts every step of ${file}, after the sheet and part way`, async () => {
      const e = await bridge();
      const { document, reader } = openedFoldFixture(file);
      const old = await replayed(e.port, document, reader);
      for (const where of [FOLD_INSERT_AFTER_SHEET, partWay(document)]) {
        const inserted = await insertedAt(e, document, reader, old, where);
        expect(inserted.mismatches, `${file}, after ${where.after ?? 'the sheet'}`).toEqual([]);
        expect(inserted.violations, `${file}, after ${where.after ?? 'the sheet'}`).toEqual([]);
      }
    }, 120_000);
  }

  for (const { file, partWay } of FOLD_INSERT_CASES) {
    it(`predicts every step of ${file} after a valley fold through every layer goes in, after the sheet and part way (D8)`, async () => {
      const e = await bridge();
      const { document, reader } = openedFoldFixture(file);
      const old = await replayed(e.port, document, reader);
      for (const where of [FOLD_INSERT_AFTER_SHEET, partWay(document)]) {
        const parent = where.after === null ? old.sheet.state : old.steps.get(where.after)?.state;
        if (parent == null) throw new Error(`${where.after} did not land`);
        const x = flatStep(e.flat, parent, { ...where, seed: 'every-layer' }, 'valley');
        expect(x.op.kind).toBe('valley');
        const inserted = await insert(e, document, reader, old, where.after, x);
        expect(inserted.mismatches, `${file}, after ${where.after ?? 'the sheet'}`).toEqual([]);
        expect(inserted.violations, `${file}, after ${where.after ?? 'the sheet'}`).toEqual([]);
      }
    }, 120_000);
  }

  it('rebuilds a Repeat whose range now holds X, and it lands (repeat-behind-diagonal)', async () => {
    const e = await bridge();
    const { document, reader } = openedFoldFixture('fold-regressions/repeat-behind-diagonal.osf');
    const old = await replayed(e.port, document, reader);
    const after = await insertedAt(e, document, reader, old, FOLD_INSERT_AFTER_SHEET);
    expect(after.mismatches, 'after the sheet').toEqual([]);
    // Inside the range, through every layer between the kite's two creases: it cuts the edges
    // the second one's axiom names, so that step is written with its points re-seated.
    const through = await insertedAt(e, document, reader, old, {
      after: 'fstep-rbd-6',
      through: [
        [0.3, 0.52],
        [0.3, 0.97],
      ],
      seed: 'top-flap',
    });
    // Here the Repeat cannot be built again, which is the preparation's limit, not the walk's:
    // it folds the first kite crease's mirror on paper X has already creased, where the edge
    // that crease is located from no longer lies on one face, and refuses it at its first
    // source step. The walk keeps the Repeat as saved, writes it no pins, and reports it
    // broken with that reason; the replay agrees.
    expect(through.nodes.get('fstep-rbd-9')).toMatchObject({
      outcome: 'broken',
      code: 'segment_not_on_a_face',
    });
    expect(through.mismatches, 'after fstep-rbd-6').toEqual([]);
    const kite = (steps: FoldSequenceDocument['steps']) =>
      canonicalJson(steps.find((step) => step.id === 'fstep-rbd-7'));
    expect(kite(through.written.steps)).not.toBe(kite(document.steps));
    // Inside the Repeat's range (steps 6 to 8), before the petal fold: a crease across the
    // front flap's tip, the top layer there clicked, which no layer is joined to across the
    // line. Its mirror behind crosses the back flap's tip.
    const inside = await insertedAt(e, document, reader, old, {
      after: 'fstep-rbd-7',
      through: [
        [0, 0.85],
        [0.15, 1],
      ],
      seed: { depth: [0.02, 0.97], layers: 1 },
    });
    expect(inside.mismatches, 'after fstep-rbd-7').toEqual([]);
    const repeat = inside.nodes.get('fstep-rbd-9');
    expect(repeat?.rebuilt).toBe(true);
    expect(repeat?.replay.status).toBe('ok');
    expect(inside.now.steps.get('fstep-rbd-9')?.status).toBe('ok');
  }, 120_000);

  it('predicts every step after a Repeat of precreases goes in part way, as Repeat builds one there (rabbit-ear-precreased, D7)', async () => {
    const e = await bridge();
    const { document, reader } = openedFoldFixture('fold-examples/rabbit-ear-precreased.osf');
    const old = await replayed(e.port, document, reader);
    for (const after of ['fstep-rabbit-ear-precreased-1', 'fstep-rabbit-ear-precreased-2']) {
      const x = repeatOfPrecreases(e.flat, { document, reader, old, after });
      if (x.status !== 'built') throw new Error(`no Repeat after ${after}: ${x.code}`);
      expect(canInsertFoldOp(x.op)).toBe(true);
      // The step on screen is the range: one precrease, its mirror the one crease X makes.
      expect(x.op.source).toMatchObject({ first: after, last: after });
      expect(x.op.steps.map((entry) => entry.op.kind)).toEqual(['precrease']);
      const parent = old.steps.get(after)?.state;
      if (parent == null) throw new Error(`${after} did not land`);
      const landed = await e.port.step(parent, { op: x.op });
      if (!landed.landed) throw new Error(`X refused: ${landed.code}`);
      const made = await e.port.inserted(landed.state, x.op);
      e.port.release(landed.state);
      expect(made.length, `the creases X makes after ${after}`).toBeGreaterThan(0);

      const inserted = await insert(e, document, reader, old, after, { op: x.op });
      expect(inserted.mismatches, `after ${after}`).toEqual([]);
      expect(inserted.now.steps.get(X)).toMatchObject({ status: 'ok' });
      expect(inserted.written.steps.find((step) => step.id === X)).toMatchObject({
        parent: after,
        op: x.op,
      });
    }
  }, 120_000);

  it('folds as stored a later Repeat whose range now holds a Repeat X, and the replay agrees it breaks (repeat-behind-diagonal, D4, D7)', async () => {
    const e = await bridge();
    const { document, reader } = openedFoldFixture('fold-regressions/repeat-behind-diagonal.osf');
    const old = await replayed(e.port, document, reader);
    // On the second kite crease, inside the range the Repeat behind repeats (steps 6 to 8).
    const after = 'fstep-rbd-7';
    const x = repeatOfPrecreases(e.flat, { document, reader, old, after });
    if (x.status !== 'built') throw new Error(`no Repeat after ${after}: ${x.code}`);
    expect(x.op.source).toMatchObject({ first: after, last: after });
    const inserted = await insert(e, document, reader, old, after, { op: x.op });
    expect(inserted.mismatches).toEqual([]);
    // It cannot be built again around X. Its preparation stops at the first kite crease's
    // mirror, which X's own crease, the second one's mirror, is already in the way of
    // (`repeat_creases`); past it, X itself is a Repeat, which Repeat never mirrors
    // (`repeat_unsupported`). It keeps the op it holds, which no longer lands where its pins
    // say: the walk reports it broken with that reason, and the replay agrees.
    const repeat = inserted.nodes.get('fstep-rbd-9');
    expect(repeat).toMatchObject({ outcome: 'broken', code: 'repeat_creases' });
    expect(repeat?.rebuilt).toBeUndefined();
    expect(inserted.now.steps.get('fstep-rbd-9')?.status).toBe('broken');
    // No longer folding, Insert anyway deletes it, and the steps after it (D9).
    expect(inserted.accepted.deletes).toEqual(['fstep-rbd-9']);
    expect(inserted.accepted.now.steps.has('fstep-rbd-9')).toBe(false);
    expect(inserted.violations).toEqual([]);
  }, 120_000);

  it('sees a Repeat that refuses the pins the walk wrote, which the replay names only repeat_failed', async () => {
    const e = await bridge();
    const { document, reader } = openedFoldFixture('fold-regressions/repeat-after-repeat.osf');
    const old = await replayed(e.port, document, reader);
    const sheet = old.sheet.fingerprint;
    if (sheet === null) throw new Error('the sheet did not land');
    // The Repeat recorded as if it folded from the sheet: the engine refuses its parent's pin.
    const misrecorded: FoldRebaseInProcess = {
      ...e.port,
      recordRepeat: async (input) => {
        const recorded = await e.port.recordRepeat(input);
        return recorded.status === 'ok'
          ? { ...recorded, op: { ...recorded.op, parentState: sheet } }
          : recorded;
      },
    };
    const inserted = await insertedAt(
      { ...e, port: misrecorded },
      document,
      reader,
      old,
      FOLD_INSERT_AFTER_SHEET
    );
    expect(inserted.mismatches).toEqual([
      expect.stringMatching(/refuses its pins: repeat_parent_changed$/),
    ]);
  }, 120_000);

  it('sees a replay that parts from the walk’s word: X itself, a step under X, a step the insert does not reach', async () => {
    const e = await bridge();
    const file = 'fold-regressions/repeat-after-repeat.osf';
    const { document, reader } = openedFoldFixture(file);
    const old = await replayed(e.port, document, reader);
    const sheet = old.sheet.fingerprint;
    if (sheet === null) throw new Error('the sheet did not land');
    // After the sheet, the step X goes in before is the path's first.
    const first = foldInsertTarget(document, reader.activeChild, null);
    if (first.status !== 'insert') throw new Error(`no insert after the sheet: ${first.status}`);
    const misreported = async (
      where: FoldInsertAt,
      misreports: (parent: number, landed: Landed) => boolean
    ) =>
      (
        await insertedAt(
          { ...e, port: misreporting(e.port, sheet, misreports) },
          document,
          reader,
          old,
          where
        )
      ).mismatches;

    // X said to land at the sheet's state: the replay lands it elsewhere.
    expect(await misreported(FOLD_INSERT_AFTER_SHEET, (_, { x }) => x === null)).toEqual([
      expect.stringMatching(/^X replays /),
    ]);
    // The walk told the step under X landed at the sheet's state: it predicts what the replay does not say.
    expect(await misreported(FOLD_INSERT_AFTER_SHEET, (parent, { x }) => parent === x)).toEqual([
      expect.stringMatching(new RegExp(`^${first.before} \\(.*\\): predicted `)),
    ]);
    // X part way, and the replay of the written document told the path's first step, above X, landed elsewhere.
    const partWay = foldInsertCase(file).partWay(document);
    expect(partWay.after).not.toBeNull();
    expect(await misreported(partWay, (parent, landed) => parent === landed.sheet)).toEqual([
      expect.stringMatching(new RegExp(`^${first.before} \\(.*\\), not under X: `)),
    ]);
  }, 120_000);

  it('sees an insert that holds on to a state, or lets go of one the old replay holds, as the corpus check counts them', async () => {
    const e = await bridge();
    const { document, reader } = openedFoldFixture('fold-regressions/repeat-after-repeat.osf');
    const old = await replayed(e.port, document, reader);
    const oldStates = [old.sheet.state, ...[...old.steps.values()].map(({ state }) => state)];
    const live = e.calls.live();
    await insertedAt(e, document, reader, old, FOLD_INSERT_AFTER_SHEET);
    await settled();
    expect(e.calls.live(), 'an insert lets go of every state it landed').toBe(live);
    expect(oldStates.every((state) => state === null || holds(e, state))).toBe(true);

    // One release forgotten: the engine holds one state more than before the insert.
    let forgot = false;
    const forgetful: FoldRebaseInProcess = {
      ...e.port,
      release: (state) => {
        if (forgot) e.port.release(state);
        else forgot = true;
      },
    };
    await insertedAt({ ...e, port: forgetful }, document, reader, old, FOLD_INSERT_AFTER_SHEET);
    await settled();
    expect(forgot).toBe(true);
    expect(e.calls.live() - live).toBe(1);

    // One release forgotten, and one of the old replay's states let go in its place — the path's
    // first step's: the live count comes back to where it was, and only asking for that state
    // shows it gone.
    const first = foldInsertTarget(document, reader.activeChild, null);
    if (first.status !== 'insert') throw new Error(`no insert after the sheet: ${first.status}`);
    const victim = old.steps.get(first.before)?.state;
    if (victim == null) throw new Error('the path’s first step did not land');
    let swapped = false;
    const careless: FoldRebaseInProcess = {
      ...e.port,
      release: (state) => {
        e.port.release(swapped ? state : victim);
        swapped = true;
      },
    };
    const before = e.calls.live();
    await insertedAt({ ...e, port: careless }, document, reader, old, FOLD_INSERT_AFTER_SHEET);
    await settled();
    expect(swapped).toBe(true);
    expect(e.calls.live()).toBe(before);
    expect(holds(e, victim)).toBe(false);
  }, 120_000);

  it('builds X across a folded model as the corpus check does: the segment creases part of the line, the top flap one layer of four (petal-fold)', async () => {
    const e = await bridge();
    const { document, reader } = openedFoldFixture('fold-examples/petal-fold.osf');
    const old = await replayed(e.port, document, reader);
    // The preliminary base: four layers, one flap each.
    const state = old.steps.get('fstep-d46193ff-f93d-409b-91ad-3b86d0387a0e')?.state;
    if (state == null) throw new Error('the preliminary base did not land');
    /** X along the 45° line through the model's middle, landed: its op, and the length of the creases it made, in all. */
    const creased = async (across: FoldInsertAcross) => {
      const built = precreaseAcross(e.flat, state, across);
      if (built.status !== 'built') throw new Error(`not built: ${built.code}`);
      const landed = await e.port.step(state, {
        op: built.op,
        ...(built.choices ? { choices: built.choices } : {}),
      });
      if (!landed.landed) throw new Error(`X refused: ${landed.code}`);
      const made = await e.port.inserted(landed.state, built.op);
      e.port.release(landed.state);
      const length = made.reduce((sum, { a, b }) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0);
      return { op: built.op, length };
    };
    const whole = await creased({ degrees: 45, extent: 'whole', seed: 'every-layer' });
    const segment = await creased({ degrees: 45, extent: 'segment', seed: 'every-layer' });
    const top = await creased({ degrees: 45, extent: 'whole', seed: 'top-flap' });
    const topSegment = await creased({ degrees: 45, extent: 'segment', seed: 'top-flap' });
    for (const { op } of [whole, top]) expect(op).not.toHaveProperty('extent');
    for (const { op } of [segment, topSegment]) {
      const extent = op.kind === 'precrease' ? op.extent : undefined;
      if (extent?.kind !== 'segment') throw new Error(`no segment: ${JSON.stringify(extent)}`);
      expect(canonicalJson(extent.from)).not.toBe(canonicalJson(extent.to));
    }
    expect(whole.length).toBeGreaterThan(0);
    // From where the line meets the paper's edge to the middle of its stretch: half of it.
    expect(segment.length).toBeCloseTo(whole.length / 2, 6);
    expect(topSegment.length).toBeCloseTo(top.length / 2, 6);
    // The top flap at the line is one layer of the four every layer creases.
    expect(top.length).toBeCloseTo(whole.length / 4, 6);
  }, 120_000);

  it('predicts every step of fold-examples/raise-flap-3d.osf, after the sheet and on the raised model', async () => {
    const e = await bridge();
    const { document, reader } = openedFoldFixture('fold-examples/raise-flap-3d.osf');
    const old = await replayed(e.port, document, reader);
    const first = await insertedAt(e, document, reader, old, FOLD_INSERT_AFTER_SHEET);
    expect(first.mismatches, 'after the sheet').toEqual([]);
    // On the 3D state: a line cutting off the top left corner of the half on the table, which
    // no other paper holds there.
    const raisedStep = 'fstep-raise-flap-3d-1';
    const x = await placedPrecrease([0.05, 0.75], [0.25, 0.95]);
    expect(x.fingerprint, 'the fixture’s raised state is this file’s').toBe(
      old.steps.get(raisedStep)?.fingerprint
    );
    const second = await insert(e, document, reader, old, raisedStep, { op: x.op });
    expect(second.mismatches, `after ${raisedStep}`).toEqual([]);
  }, 120_000);
});

/** X after the sheet through two points either side of the square's middle, every layer: as the corpus check draws its sheet lines. */
const atTheSheet = (dx: number, dy: number): FoldInsertAt => {
  const k = 0.25 / Math.hypot(dx, dy);
  return {
    after: null,
    through: [
      [0.5 - k * dx, 0.5 - k * dy],
      [0.5 + k * dx, 0.5 + k * dy],
    ],
    seed: 'every-layer',
  };
};
/** The square's vertical middle, its diagonal and its anti-diagonal (the corpus check's `midV`, `diag`, `anti`). */
const VERTICAL_MIDDLE = atTheSheet(0, 1);
const DIAGONAL = atTheSheet(1, 1);
const ANTI_DIAGONAL = atTheSheet(1, -1);

/** The stored opening of step `id` in `document`, as JSON: what the file holds. */
function openingJson(document: FoldSequenceDocument, id: string): string {
  const node = document.steps.find((step) => step.id === id);
  const opening = node && !isLockedStep(node) ? node.choices?.opening : undefined;
  if (!opening) throw new Error(`${id} stores no opening`);
  return canonicalJson(opening);
}

/** `document` with the stored openings of steps `ids` rounded to `digits` places. */
function withOpeningsRounded(
  document: FoldSequenceDocument,
  ids: readonly string[],
  digits: number
): FoldSequenceDocument {
  const round = (v: number) => Number(v.toFixed(digits));
  return {
    ...document,
    steps: document.steps.map((step) => {
      if (!ids.includes(step.id) || isLockedStep(step) || !step.choices?.opening) return step;
      const opening = step.choices.opening.map(({ upper }) => ({
        upper: upper.map(([x, y]): SheetPoint => [round(x), round(y)]),
      }));
      return { ...step, choices: { ...step.choices, opening } };
    }),
  };
}

describe.skipIf(!existsSync(WASM))(
  'Insert chooses a stored opening again where X cut its paper',
  () => {
    it('folds kite-outside-reverse’s outside reverse fold as it did with X along the vertical middle, and the step under it', async () => {
      const e = await bridge();
      const { document, reader } = openedFoldFixture('fold-examples/kite-outside-reverse.osf');
      const old = await replayed(e.port, document, reader);
      const inserted = await insertedAt(e, document, reader, old, VERTICAL_MIDDLE);
      expect(inserted.mismatches).toEqual([]);
      expect(inserted.nodes.get('fstep-kite-outside-reverse-5')).toMatchObject({
        outcome: 'same',
        placed: true,
      });
      expect(inserted.nodes.get('fstep-kite-outside-reverse-6')).toMatchObject({ outcome: 'same' });
      // X cut both faces it raised, (0,0)–(1,0)–(1,t) and (0,0)–(1,t)–(1,1), t = tan 22.5°, and
      // only their left pieces still move: it now stores those, by the engine's own witnesses,
      // their centroids.
      const t = Math.tan(Math.PI / 8);
      const centroids: SheetPoint[] = [
        [1 / 3, t / 6],
        [1 / 3, (t / 2 + 0.5) / 3],
      ];
      const stored = JSON.parse(
        openingJson(inserted.written, 'fstep-kite-outside-reverse-5')
      ) as readonly { upper: readonly SheetPoint[] }[];
      expect(stored).toHaveLength(1);
      expect(stored[0]?.upper).toHaveLength(2);
      stored[0]?.upper.forEach(([x, y], i) => {
        expect(x).toBeCloseTo(centroids[i]![0], 9);
        expect(y).toBeCloseTo(centroids[i]![1], 9);
      });
    }, 120_000);

    it('folds chain-fish-base-outside-reverse’s outside reverse fold as it did with X along the anti-diagonal, through a witness it stores', async () => {
      const e = await bridge();
      const { document, reader } = openedFoldFixture(
        'fold-examples/chain-fish-base-outside-reverse.osf'
      );
      const step = 'fstep-chain-fish-base-outside-reverse-9';
      // One of the faces it raised has its witness on X's line, x + y = 1.
      const before = JSON.parse(openingJson(document, step)) as readonly {
        upper: readonly SheetPoint[];
      }[];
      expect(before.some(({ upper }) => upper.some(([x, y]) => Math.abs(x + y - 1) < 1e-6))).toBe(
        true
      );
      const old = await replayed(e.port, document, reader);
      const inserted = await insertedAt(e, document, reader, old, ANTI_DIAGONAL);
      expect(inserted.mismatches).toEqual([]);
      expect(inserted.nodes.get(step)).toMatchObject({ outcome: 'same' });
      expect(openingJson(inserted.written, step)).not.toBe(openingJson(document, step));
      expect(inserted.now.steps.get(step)?.status).toBe('ok');
    }, 120_000);

    it('leaves the opening of a reverse fold whose paper X does not cut as the file holds it', async () => {
      const e = await bridge();
      const opened = openedFoldFixture('fold-examples/kite-outside-reverse.osf');
      const { reader } = opened;
      // Witnesses rounded to 6 places name the same faces, but no engine
      // gives them: chosen again, the opening would be written by the
      // engine's own, so only the rule that X must cut its paper keeps them.
      const steps = ['fstep-kite-outside-reverse-5', 'fstep-kite-outside-reverse-6'];
      const document = withOpeningsRounded(opened.document, steps, 6);
      for (const step of steps)
        expect(openingJson(document, step)).not.toBe(openingJson(opened.document, step));
      const old = await replayed(e.port, document, reader);
      for (const step of steps) expect(old.steps.get(step)?.status).toBe('ok');
      // The diagonal runs along the edge of the faces the outside reverse fold raises, and through neither.
      const inserted = await insertedAt(e, document, reader, old, DIAGONAL);
      expect(inserted.mismatches).toEqual([]);
      for (const step of steps) {
        expect(inserted.nodes.get(step)).toMatchObject({ outcome: 'same' });
        expect(openingJson(inserted.written, step)).toBe(openingJson(document, step));
      }
    }, 120_000);
  }
);

/**
 * The sheet collapsed along a new valley at x = 0.4, with a new flat line
 * across x = 0.7 near the foot, as Collapse commits it holding still what it
 * holds by default: the strip left of the valley folds over, and the rest,
 * the most paper, holds still.
 */
async function collapsedAlongLine(): Promise<FoldCollapseOp> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const raw = new wasm.FoldEngine();
  const calls = { ...createFoldEngineCalls(raw), ...createFoldEngineIoCalls(raw) };
  const sheet = calls.sheet(SQUARE_PAPER);
  if (sheet.status !== 'ok') throw new Error('no sheet');
  const opened = calls.collapseOpen(sheet.state, {
    creases: [],
    newCreases: [{ a: [0.4, 0], b: [0.4, 1], to: 'valley' }],
    newMarks: [{ a: [0.6, 0.1], b: [0.9, 0.1], letter: 'mountain' }],
  });
  if (opened.status !== 'ok') throw new Error(`refused: ${JSON.stringify(opened.refusal)}`);
  const made = calls.collapseOp(
    opened.import,
    opened.components.map(() => 0)
  );
  if (made.status !== 'ok') throw new Error(`refused: ${JSON.stringify(made.refusal)}`);
  return made.op;
}

/** The Collapse step's op as `document` stores it. */
function collapseIn(document: FoldSequenceDocument): FoldCollapseOp {
  const node = document.steps.find((step) => step.id === COLLAPSE);
  if (!node || isLockedStep(node) || node.op.kind !== 'collapse') throw new Error('no Collapse');
  return node.op;
}

const COLLAPSE = 'fstep-collapse';

/**
 * X along x = 0.7, its right side moving: the root is its left part now,
 * whose middle, (0.35, ½), lies on the strip the Collapse folds over. It runs
 * through the point the Collapse holds still, the middle of the rest.
 */
const ACROSS_THE_HELD_POINT: FoldOp = {
  kind: 'precrease',
  direction: 'valley',
  line: {
    via: 'free',
    through: [
      [0.7, 0],
      [0.7, 1],
    ],
  },
  moving: [0.9, 0.5],
  seed: { scope: 'all' },
};

describe.skipIf(!existsSync(WASM))(
  'Insert under a Collapse that holds paper still (fold-collapse-hold-still D6)',
  () => {
    async function insertedUnder(op: FoldCollapseOp): Promise<Inserted> {
      const e = await bridge();
      const document = sequenceOf([{ id: COLLAPSE, parent: null, op }]);
      const reader = initialFoldReaderState(document.id);
      const old = await replayed(e.port, document, reader);
      expect(old.steps.get(COLLAPSE)?.status).toBe('ok');
      return insert(e, document, reader, old, null, { op: ACROSS_THE_HELD_POINT });
    }

    it('lands a Collapse where it did when X changes the root under it, the point it holds moved off X', async () => {
      const collapse = await collapsedAlongLine();
      expect(collapse.heldAt?.[0]).toBeCloseTo(0.7, 9);
      expect(collapse.heldAt?.[1]).toBeCloseTo(0.5, 9);
      const inserted = await insertedUnder(collapse);
      expect(inserted.mismatches).toEqual([]);
      expect(inserted.violations).toEqual([]);
      expect(inserted.nodes.get(COLLAPSE)).toMatchObject({ outcome: 'same', placed: true });
      // Re-seated as paper: off X, still on the paper it held, right of the strip.
      const written = collapseIn(inserted.written);
      const heldAt = written.heldAt;
      expect(heldAt).toBeDefined();
      expect(Math.abs(heldAt![0] - 0.7)).toBeGreaterThan(0.1);
      expect(heldAt![0]).toBeGreaterThan(0.4);
      // Its new lines as drawn, the flat one X crosses too: lines, which no crease moves.
      expect(written.newCreases).toEqual(collapse.newCreases);
      expect(written.newMarks).toEqual(collapse.newMarks);
      expect(inserted.now.steps.get(COLLAPSE)?.status).toBe('ok');
    }, 120_000);

    it('moves one from before Hold still whole: the root it continues lies on the strip now', async () => {
      const { kind, creases, newCreases, newMarks, orderJson } = await collapsedAlongLine();
      const inserted = await insertedUnder({ kind, creases, newCreases, newMarks, orderJson });
      expect(inserted.mismatches).toEqual([]);
      expect(inserted.violations).toEqual([]);
      expect(inserted.nodes.get(COLLAPSE)).toMatchObject({ outcome: 'differs', placed: false });
    }, 120_000);
  }
);

/** The square folded in half along x = ½, its right half over its left. */
const BOOK: FoldOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0.1],
      [0.5, 0.9],
    ],
  },
  seed: { scope: 'all' },
  moving: [0.9, 0.5],
  landing: { kind: 'outer' },
};

/** The book folded in half again along y = ½ through both layers, its top half down over its bottom. */
const QUARTER: FoldOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.1, 0.5],
      [0.4, 0.5],
    ],
  },
  seed: { scope: 'all' },
  moving: [0.25, 0.9],
  landing: { kind: 'outer' },
};

/**
 * The quartered sheet's second fold opened to 90° on both halves, each half
 * keeping its letter (`implementation-plans/fold-collapse-fold-angles.md`):
 * the doubled paper's bottom half stays on the table and its top half
 * stands, two layers each, so the 3D order it stores holds a pair in each
 * plane. Made on an engine of its own, as Collapse commits it.
 */
async function quarteredOpenedToNinety(): Promise<FoldCollapseOp> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const raw = new wasm.FoldEngine();
  const calls = { ...createFoldEngineCalls(raw), ...createFoldEngineIoCalls(raw) };
  const sheet = calls.sheet(SQUARE_PAPER);
  if (sheet.status !== 'ok') throw new Error('no sheet');
  let state = sheet.state;
  for (const op of [BOOK, QUARTER]) {
    const next = calls.step(state, op);
    if (next.status !== 'ok') throw new Error(`refused: ${JSON.stringify(next)}`);
    state = next.state;
  }
  // The letter the second fold has on each half, read from the sheet.
  const letterAt = (x: number) => {
    const crease = calls
      .poses(state)
      .creases.find(
        ({ from, to }) =>
          from.y === 0.5 && to.y === 0.5 && Math.min(from.x, to.x) < x && Math.max(from.x, to.x) > x
      );
    if (!crease?.letter) throw new Error(`no fold along y = ½ at x = ${x}`);
    return crease.letter;
  };
  const opened = calls.collapseOpen(state, {
    creases: [
      { a: [0, 0.5], b: [0.5, 0.5], to: letterAt(0.25), angle: 90 },
      { a: [0.5, 0.5], b: [1, 0.5], to: letterAt(0.75), angle: 90 },
    ],
    newCreases: [],
    newMarks: [],
  });
  if (opened.status !== 'ok') throw new Error(`refused: ${JSON.stringify(opened.refusal)}`);
  expect(opened.import && opened.spatial).toBeTruthy();
  const made = calls.collapseOp(opened.import, []);
  if (made.status !== 'ok') throw new Error(`refused: ${JSON.stringify(made.refusal)}`);
  return made.op;
}

/** A stored order's witnesses and pairs. */
function orderOf(op: FoldCollapseOp): { faces: SheetPoint[]; orders: [number, number, 1 | -1][] } {
  return JSON.parse(op.orderJson) as { faces: SheetPoint[]; orders: [number, number, 1 | -1][] };
}

describe.skipIf(!existsSync(WASM))('Insert under a 3D Collapse (fold-collapse-fold-angles)', () => {
  it('keeps its angles and records its 3D order again on the faces X cuts, and it lands as it did', async () => {
    const collapse = await quarteredOpenedToNinety();
    // A pair on the table and a pair standing, the faces on the table named at y = ¼.
    const stored = orderOf(collapse);
    expect(stored.orders).toHaveLength(2);
    expect(stored.faces.filter(([, y]) => Math.abs(y - 0.25) < 1e-9)).toHaveLength(2);
    const e = await bridge();
    const document = sequenceOf([
      { id: 'fstep-book', parent: null, op: BOOK },
      { id: 'fstep-quarter', parent: 'fstep-book', op: QUARTER },
      { id: COLLAPSE, parent: 'fstep-quarter', op: collapse },
    ]);
    const reader = initialFoldReaderState(document.id);
    const old = await replayed(e.port, document, reader);
    const was = old.steps.get(COLLAPSE)?.state;
    expect(was != null && e.calls.summary(was).spatial).toBe(true);
    // X after the sheet along y = ¼: it cuts both faces on the table, through their witnesses.
    const inserted = await insertedAt(e, document, reader, old, {
      after: null,
      through: [
        [0.1, 0.25],
        [0.9, 0.25],
      ],
      seed: 'every-layer',
    });
    expect(inserted.mismatches).toEqual([]);
    expect(inserted.violations).toEqual([]);
    expect(inserted.nodes.get(COLLAPSE)).toMatchObject({ outcome: 'same' });
    const written = collapseIn(inserted.written);
    // Its creases as stored, each at its angle: lines, which no crease moves.
    expect(written.creases).toEqual(collapse.creases);
    expect(written.creases.map(({ angle }) => angle)).toEqual([90, 90]);
    // Each face on the table named by its two parts, each pair kept for the parts that
    // still overlap: a pair on each side of X, and the standing pair as it was.
    const refined = orderOf(written);
    expect(refined.orders).toHaveLength(3);
    expect(refined.faces).toHaveLength(6);
    expect(refined.faces.every(([, y]) => Math.abs(y - 0.25) > 0.1)).toBe(true);
    // It lands in 3D from the order as written, which the insert's own replay has let go of.
    expect(inserted.now.steps.get(COLLAPSE)?.status).toBe('ok');
    const again = await replayed(
      e.port,
      inserted.written,
      withFoldCursor(reader, inserted.written, X)
    );
    const now = again.steps.get(COLLAPSE)?.state;
    expect(now != null && e.calls.summary(now).spatial).toBe(true);
    // Left as stored, as an Import CP's own order is, it no longer lands: two of its
    // witnesses lie on X, and the parts X cuts off have no side.
    const left: FoldSequenceDocument = {
      ...inserted.written,
      steps: inserted.written.steps.map((step) =>
        step.id === COLLAPSE && !isLockedStep(step)
          ? { ...step, op: { ...written, orderJson: collapse.orderJson } }
          : step
      ),
    };
    const unrefined = await replayed(e.port, left, withFoldCursor(reader, left, X));
    expect(unrefined.steps.get(COLLAPSE)?.status).toBe('broken');
  }, 120_000);
});
