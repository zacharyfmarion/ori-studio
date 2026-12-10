import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveFoldPick, type FoldPick } from '../canvas/foldPicking';
import { foldPlacedHitTest } from '../canvas/placed/foldPlacedPicking';
import { FOLD_TOP_VIEW } from '../canvas/placed/foldPlacedCamera';
import { picking, raised, RADII } from '../canvas/placed/foldPlacedPicks.fixtures';
import { canonicalJson } from '../document/foldDigest';
import { rebaseFoldSteps, type FoldRebaseNode } from '../document/foldRebase';
import { withFoldCursor, type FoldReaderState } from '../document/foldReaderState';
import { createFoldReplayer, type FoldReplayProgress } from '../document/foldReplay';
import type {
  FoldChoices,
  FoldOp,
  FoldSequenceDocument,
  SheetPoint,
} from '../document/foldSequenceDocument';
import { foldInsertTarget, insertFoldStep } from '../document/foldSequenceEdits';
import { buildFoldStep } from '../tools/foldStepBuilder';
import { FOLD_EVERY_LAYER } from '../tools/foldToolState';
import {
  flatPrecrease,
  FOLD_INSERT_AFTER_SHEET,
  FOLD_INSERT_CASES,
  foldInsertBridge,
  foldInsertMismatches,
  openedFoldFixture,
  type FoldInsertAt,
} from './foldRebase.fixtures';
import type { FoldRebaseInProcess } from './foldRebaseInProcess';

/**
 * Insert end to end over the real bridge (`implementation-plans/fold-insert-step.md`,
 * "Tests", lane D): each fixture replayed through the in-process port, a
 * precrease put in after the sheet and after a step part way along the path
 * on screen — built as the Precrease tool builds it — every step under it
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
  written: FoldSequenceDocument;
  now: FoldReplayProgress<number>;
  /** Every way the replay of the written document parts from the walk's word, or from the steps the insert leaves alone. */
  mismatches: string[];
}

/** Put X in after `after`, refold, write, and replay the written document afresh. */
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
  const written = insertFoldStep(document, result.draft, result.repins, () => X);
  if (!written) throw new Error('the write was refused');
  expect(canonicalJson(written.document)).toBe(canonicalJson(result.document));

  const replayer = createFoldReplayer(port);
  const now = await replayer.run({
    loadId: 2,
    sequence: written.document,
    activeChild: withFoldCursor(reader, written.document, X).activeChild,
  });
  if (!now?.done) throw new Error('the replay of the written document did not finish');

  const mismatches = foldInsertMismatches({
    engine: e.flat,
    old,
    walk: result,
    written: written.document,
    now,
    x: { id: X, fingerprint: landed.fingerprint },
  }).map((mismatch) => mismatch.text);

  replayer.clear();
  for (const state of result.owned) port.release(state);
  port.release(landed.state);
  return { nodes: result.nodes, written: written.document, now, mismatches };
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

describe.skipIf(!existsSync(WASM))('Insert end to end (the walk, the write, the replay)', () => {
  for (const { file, partWay } of FOLD_INSERT_CASES) {
    it(`predicts every step of ${file}, after the sheet and part way`, async () => {
      const e = await bridge();
      const { document, reader } = openedFoldFixture(file);
      const old = await replayed(e.port, document, reader);
      for (const where of [FOLD_INSERT_AFTER_SHEET, partWay(document)]) {
        const inserted = await insertedAt(e, document, reader, old, where);
        expect(inserted.mismatches, `${file}, after ${where.after ?? 'the sheet'}`).toEqual([]);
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
