import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { lineThrough } from '../canvas/foldCanvasGeometry';
import { foldPickIndex, resolveFoldPick, sheetToScene, type FoldPick } from '../canvas/foldPicking';
import { foldPlacedHitTest } from '../canvas/placed/foldPlacedPicking';
import { FOLD_TOP_VIEW } from '../canvas/placed/foldPlacedCamera';
import { picking, raised, RADII } from '../canvas/placed/foldPlacedPicks.fixtures';
import { canonicalJson } from '../document/foldDigest';
import { rebaseFoldSteps, type FoldRebaseNode } from '../document/foldRebase';
import {
  initialFoldReaderState,
  readFoldReaderState,
  settleFoldReaderState,
  withFoldCursor,
  type FoldReaderState,
} from '../document/foldReaderState';
import { createFoldReplayer, type FoldReplayProgress } from '../document/foldReplay';
import {
  foldStepLandsAtTurnView,
  isLockedStep,
  type FoldChoices,
  type FoldOp,
  type FoldSequenceDocument,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import { foldInsertTarget, insertFoldStep } from '../document/foldSequenceEdits';
import { readFoldSequences } from '../document/foldSequenceFile';
import { foldStepTree, subtreeIds } from '../document/foldStepTree';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import { withFlatScenes } from '../engine/foldFlatScenes.fixtures';
import { foldDefaultEye } from '../sequence/foldSeenSides';
import { buildFoldStep, freePicksAlong, type FoldStepIntent } from '../tools/foldStepBuilder';
import { FOLD_EVERY_LAYER, type FoldResolvedSeed } from '../tools/foldToolState';
import { lineSectionProbe, topFlapSeed } from '../tools/topFlapSeed';
import { createFoldRebaseInProcess, type FoldRebaseInProcess } from './foldRebaseInProcess';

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
const FIXTURES = resolve(ROOT, '../../tests/fixtures');

/** X's id: one no fixture holds. */
const X = 'fstep-inserted';

async function bridge() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const raw = new wasm.FoldEngine();
  const calls = { ...createFoldEngineCalls(raw), ...createFoldEngineCompoundCalls(raw) };
  const flat = withFlatScenes(calls);
  // A Repeat rebuilt onto a 3D parent reads its eye from the parent's card camera, as the session does.
  const port = createFoldRebaseInProcess(flat, {
    eyeOf: (parent, node) =>
      foldDefaultEye(calls.scene(parent), foldStepLandsAtTurnView(node)) ?? undefined,
  });
  return { flat, port };
}
type Bridge = Awaited<ReturnType<typeof bridge>>;

function opened(file: string): { document: FoldSequenceDocument; reader: FoldReaderState } {
  const text = readFileSync(resolve(FIXTURES, file), 'utf8');
  const project = parseNativeProjectFile(text);
  const [held] = readFoldSequences(project.workspace.foldSequences);
  if (!held) throw new Error(`${file}: no sequence`);
  const { document } = held;
  const saved = readFoldReaderState(
    (JSON.parse(text) as { workspace?: { viewState?: { fold?: unknown } } }).workspace?.viewState
      ?.fold
  );
  const reader = saved
    ? settleFoldReaderState(saved, document)
    : initialFoldReaderState(document.id);
  return { document, reader };
}

/** Where X goes: after the sheet, or after a step, along a line through the paper. */
interface Insert {
  after: string | null;
  /** Two sheet points the line runs through where the folded pane shows them. */
  through: readonly [SheetPoint, SheetPoint];
  /**
   * Every layer; the tool's default, the top flap at the line; or a depth
   * clicked on the folded paper, the top layers at a sheet point.
   */
  seed: 'every-layer' | 'top-flap' | { depth: SheetPoint; layers: number };
}

/** X as the Precrease tool builds it on a flat state: two clicks along the line, a whole-line precrease. */
function flatPrecrease(
  e: Bridge,
  state: number,
  { through, seed: wanted }: Insert
): { op: FoldOp; choices?: FoldChoices } {
  const scene = e.flat.scene(state);
  const index = foldPickIndex(scene, e.flat.landmarks(state, []), []);
  const [p, q] = through.map((sheet) => sheetToScene(scene, sheet));
  const line = p && q && lineThrough(p, q);
  const picks = line && freePicksAlong(index, line);
  if (!picks) throw new Error('the line misses the paper');
  const intent = (seed: FoldResolvedSeed): FoldStepIntent => ({
    kind: 'precrease',
    precreaseDirection: 'valley',
    lineMode: 'free',
    picks,
    candidate: null,
    swapped: false,
    seed,
  });
  let seed = FOLD_EVERY_LAYER;
  if (wanted === 'top-flap') {
    // The top flap at the line, as the canvas resolves it (`useFoldLineSection`).
    const tools = {
      tool: 'precrease' as const,
      lineMode: 'free' as const,
      picks,
      swapped: false,
      override: null,
    };
    const probe = lineSectionProbe(tools, index, null);
    if (!probe) throw new Error('no line to section');
    const sectioned = e.flat.crossSection(state, probe.line, probe.side);
    if (sectioned.status !== 'ok') throw new Error(`no section: ${JSON.stringify(sectioned)}`);
    seed = topFlapSeed(sectioned.section);
  } else if (wanted !== 'every-layer') {
    const at = sheetToScene(scene, wanted.depth);
    if (!at) throw new Error(`${wanted.depth} is off the paper`);
    seed = { scope: 'depth', at: wanted.depth, scene: at, choice: wanted.layers };
  }
  const built = buildFoldStep(intent(seed), index);
  if (built.status !== 'built') throw new Error(`not built: ${JSON.stringify(built)}`);
  return { op: built.op, ...(built.choices ? { choices: built.choices } : {}) };
}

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

/** What a replay said of a step, as the test compares it. */
function said(
  replay:
    | { status: string; path: string; fingerprint: string | null; refusal: { code: string } | null }
    | undefined
) {
  return replay
    ? {
        status: replay.status,
        path: replay.path,
        fingerprint: replay.fingerprint,
        code: replay.refusal?.code ?? null,
      }
    : null;
}

/** The pins a replay refuses when the walk recorded them wrong: never one of these. */
const PIN_REFUSALS = new Set([
  'return_source_changed',
  'repeat_parent_changed',
  'repeat_step_changed',
]);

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

  const mismatches: string[] = [];
  const kindOf = (id: string) => {
    const step = written.document.steps.find((each) => each.id === id);
    return step && !isLockedStep(step) ? step.op.kind : 'locked';
  };
  const xNow = now.steps.get(X);
  if (xNow?.status !== 'ok' || xNow.fingerprint !== landed.fingerprint)
    mismatches.push(`X replays ${JSON.stringify(said(xNow))}`);
  for (const [id, node] of result.nodes) {
    const predicted = said(node.replay);
    const replayed = said(now.steps.get(id));
    if (canonicalJson(predicted) !== canonicalJson(replayed))
      mismatches.push(
        `${id} (${kindOf(id)}, ${node.outcome}${node.code ? ` ${node.code}` : ''}): predicted ${JSON.stringify(predicted)}, replayed ${JSON.stringify(replayed)}`
      );
  }
  // Steps the insert does not reach fold as they did: X goes in under `after` alone.
  const under = subtreeIds(foldStepTree(written.document.steps), X);
  for (const [id, before] of old.steps) {
    if (under.has(id)) continue;
    const was = said(before);
    const is = said(now.steps.get(id));
    if (canonicalJson(was) !== canonicalJson(is))
      mismatches.push(
        `${id} (${kindOf(id)}), not under X: was ${JSON.stringify(was)}, replayed ${JSON.stringify(is)}`
      );
  }
  for (const [id, replay] of now.steps) {
    if (replay.refusal && PIN_REFUSALS.has(replay.refusal.code))
      mismatches.push(`${id} (${kindOf(id)}) refuses its pins: ${replay.refusal.code}`);
  }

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

/** A whole-line precrease after the sheet, across the paper at three eighths. */
const AFTER_SHEET: Insert = {
  after: null,
  through: [
    [0, 0.375],
    [1, 0.375],
  ],
  seed: 'every-layer',
};

/** A petal fold's hinge, the line its two `ends` name: a precrease along it is the classic step before it. */
function petalEnds(document: FoldSequenceDocument, id: string): readonly [SheetPoint, SheetPoint] {
  const step = document.steps.find((each) => each.id === id);
  if (!step || isLockedStep(step) || step.op.kind !== 'petal' || !('ends' in step.op))
    throw new Error(`${id} is no petal fold through two ends`);
  return step.op.ends;
}

interface Case {
  file: string;
  /** The step part way along the path X goes in after, and the line it folds along there. */
  partWay: (document: FoldSequenceDocument) => Insert;
}

const CASES: readonly Case[] = [
  {
    // After the fold in half, before the import: X's crease stops at the import.
    file: 'fold-regressions/unfold-to-after-import.osf',
    partWay: () => ({
      after: 'fstep-unfold-after-import-2',
      through: [
        [0.25, 0.5],
        [0.25, 1],
      ],
      seed: 'top-flap',
    }),
  },
  {
    // Both diagonals precreased: a crease through the corner the Repeat's source folds.
    file: 'fold-regressions/repeat-after-repeat.osf',
    partWay: () => ({
      after: 'fstep-6111e1f1-a0f4-402e-acb1-4d1efb525794',
      through: [
        [0, 0.25],
        [1, 0.25],
      ],
      seed: 'top-flap',
    }),
  },
  {
    // Its path is one step, so X can go in after the sheet only: a second line there.
    file: 'fold-regressions/repeat-diagonal-precrease.osf',
    partWay: () => ({
      after: null,
      through: [
        [0.5, 0],
        [0.5, 1],
      ],
      seed: 'top-flap',
    }),
  },
  {
    file: 'fold-regressions/collapse-person-step-28.osf',
    partWay: () => ({
      after: 'fstep-person-14',
      through: [
        [0.3, 0.4],
        [0.7, 0.45],
      ],
      seed: 'top-flap',
    }),
  },
  {
    // The preliminary base: the first petal fold's hinge precreased on the front flap.
    file: 'fold-examples/petal-fold.osf',
    partWay: (document) => ({
      after: 'fstep-d46193ff-f93d-409b-91ad-3b86d0387a0e',
      through: petalEnds(document, 'fstep-028e5e48-b9d2-405d-84ba-45ce2411f470'),
      seed: 'top-flap',
    }),
  },
];

/** Each insert, X built on its parent as the tool builds it. */
async function insertedAt(
  e: Bridge,
  document: FoldSequenceDocument,
  reader: FoldReaderState,
  old: FoldReplayProgress<number>,
  where: Insert
): Promise<Inserted> {
  const parent = where.after === null ? old.sheet.state : old.steps.get(where.after)?.state;
  if (parent == null) throw new Error(`${where.after} did not land`);
  return insert(e, document, reader, old, where.after, flatPrecrease(e, parent, where));
}

describe.skipIf(!existsSync(WASM))('Insert end to end (the walk, the write, the replay)', () => {
  for (const { file, partWay } of CASES) {
    it(`predicts every step of ${file}, after the sheet and part way`, async () => {
      const e = await bridge();
      const { document, reader } = opened(file);
      const old = await replayed(e.port, document, reader);
      for (const where of [AFTER_SHEET, partWay(document)]) {
        const inserted = await insertedAt(e, document, reader, old, where);
        expect(inserted.mismatches, `${file}, after ${where.after ?? 'the sheet'}`).toEqual([]);
      }
    }, 120_000);
  }

  it('rebuilds a Repeat whose range now holds X, and it lands (repeat-behind-diagonal)', async () => {
    const e = await bridge();
    const { document, reader } = opened('fold-regressions/repeat-behind-diagonal.osf');
    const old = await replayed(e.port, document, reader);
    const after = await insertedAt(e, document, reader, old, AFTER_SHEET);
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

  it('predicts every step of fold-examples/raise-flap-3d.osf, after the sheet and on the raised model', async () => {
    const e = await bridge();
    const { document, reader } = opened('fold-examples/raise-flap-3d.osf');
    const old = await replayed(e.port, document, reader);
    const first = await insertedAt(e, document, reader, old, AFTER_SHEET);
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
