import '../../layer-spread/captureWorker.testSupport';
// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { foldNodeDigest } from '../../fold/document/foldDigest';
import {
  SQUARE_PAPER,
  type FoldModelLine,
  type FoldOp,
  type FoldStepNode,
  type SheetPoint,
} from '../../fold/document/foldSequenceDocument';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../../fold/engine/foldEngineCompoundCalls';
import { prepareRepeat, type RepeatSourceStep } from '../../fold/repeat/repeatPreparation';
import { createFoldSession, type FoldSession } from '../../fold/session/foldSession';
import { inProcessFoldRuntime, settle } from '../../fold/session/foldSession.fixtures';
import {
  isKnownAnnotation,
  isStep,
  type DiagramFoldStepSource,
  type DiagramStep,
} from '../document/diagramDocument';

/**
 * Repeat on 3D folded figures in the Diagram (`implementation-plans/fold-3d-repeat.md`,
 * §7 and Cases G1–G3), over the real Fold bridge in-process and the real
 * store, each on synthetic paper:
 *
 * - G1: a Repeat folded from a 3D state — the box's second wall Repeat (T2) —
 *   is pulled as a 3D picture with its words and no marks (R17).
 * - G2: a Repeat from flat paper that lands 3D — a wing stood along its
 *   precrease, laid flat, then Repeated onto the other wing — is pulled with
 *   its callout on the flat picture it folds from, pointed at the precrease
 *   it raises the other wing along, though that fold makes no crease.
 * - G3: a precrease on a 3D model and its Repeat are sent as separate steps,
 *   each pictured in 3D, none left out.
 *
 * Each Repeat is prepared in an engine of its own over the same steps, as
 * the worker prepares one, and committed through the session. The app's one
 * session (`foldSession()`) is this test's. Skipped when the bridge has not
 * been built.
 */
const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
const available = existsSync(WASM);

const held = vi.hoisted(() => ({ session: null as FoldSession | null }));
vi.mock('../../store/workspaceStore/foldSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => {
    if (!held.session) throw new Error('no test session');
    return held.session;
  },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

const { useWorkspaceStore } = await import('../../store/workspaceStore/store');
const { useSettingsStore } = await import('../../store/settingsStore');
const { foldSessionDocumentSource } = await import('../../store/workspaceStore/foldSession');
const { pullFromFold, sendFoldStepsToDiagram } = await import('./foldBrowserActions');
const { foldPathMerges, forgetFoldMergesForTest } = await import('./foldStepMergeSession');
// A pull loads Fold's lazy chunk cold the first time: loaded here, outside any one test's timeout.
await (await import('../../workspaces/foldGateway')).loadFold();

const S = Math.SQRT1_2;
const X_HALF: FoldModelLine = { n: [1, 0], d: 0.5 };
/** x + y = 1. */
const ANTI: FoldModelLine = { n: [S, S], d: S };

/** The plan's `raise(c, p, θ)`: a valley along the free line x = c, `moving = on = p`, seed all. */
const raise = (c: number, p: SheetPoint, angle: number): FoldOp => ({
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [c, 0],
      [c, 1],
    ],
  },
  moving: p,
  seed: { scope: 'all' },
  angle,
  on: p,
});
/** The plan's `wall(at, p)`: a valley along the crease at `at`, `moving = on = p`, seed the flap at `p`, to 90° (D19). */
const wall = (at: SheetPoint, p: SheetPoint): FoldOp => ({
  kind: 'valley',
  line: { via: 'crease', at },
  moving: p,
  seed: { scope: 'flaps', at: [p] },
  angle: 90,
  on: p,
});
const valley = (a: SheetPoint, b: SheetPoint, moving: SheetPoint): FoldOp => ({
  kind: 'valley',
  line: { via: 'free', through: [a, b] },
  moving,
  seed: { scope: 'all' },
});
const precrease = (a: SheetPoint, b: SheetPoint, moving: SheetPoint, on?: SheetPoint): FoldOp => ({
  kind: 'precrease',
  direction: 'valley',
  line: { via: 'free', through: [a, b] },
  moving,
  seed: { scope: 'all' },
  ...(on ? { on } : {}),
});
/** The blintz: each corner folded to the middle. */
const BLINTZ: readonly FoldOp[] = [
  valley([0.5, 1], [1, 0.5], [0.95, 0.95]),
  valley([0, 0.5], [0.5, 1], [0.05, 0.95]),
  valley([0, 0.5], [0.5, 0], [0.05, 0.05]),
  valley([0.5, 0], [1, 0.5], [0.95, 0.05]),
];

async function wasm() {
  const module = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  module.initSync({ module: readFileSync(WASM) });
  return module;
}

const state = () => useWorkspaceStore.getState();
const steps = () => state().foldSequences[0]!.document.steps;
const diagramSteps = () => state().diagram?.steps.filter(isStep) ?? [];
const sourceOf = (step: DiagramStep) => step.source as DiagramFoldStepSource;

/** A step to fold: an op, or a Repeat of the steps folded `first` through `last` (by index) across `axis`. */
type Planned = FoldOp | { repeat: { first: number; last: number; axis: FoldModelLine } };

/**
 * Commit `plan` through the session, one step after another, each after the
 * last; a Repeat prepared in an engine of its own that folds the same steps,
 * onto the state the step before it lands, as the worker prepares one.
 */
async function fold(plan: readonly Planned[]): Promise<FoldStepNode[]> {
  const module = await wasm();
  const raw = new module.FoldEngine();
  const engine = { ...createFoldEngineCalls(raw), ...createFoldEngineCompoundCalls(raw) };
  try {
    const sheet = engine.sheet(SQUARE_PAPER);
    if (sheet.status !== 'ok') throw new Error('sheet');
    let current = sheet.state;
    const folded: RepeatSourceStep[] = [];
    for (const planned of plan) {
      let op: FoldOp;
      if ('repeat' in planned) {
        const { first, last, axis } = planned.repeat;
        const range = folded.slice(first, last + 1);
        const revision = foldNodeDigest(state().foldSequences[0]!.document, range.at(-1)!.id)!;
        const recipe = prepareRepeat(engine, {
          parent: current,
          steps: range,
          axis,
          source: { first: range[0]!.id, last: range.at(-1)!.id, revision },
        });
        if (recipe.status !== 'ready') throw new Error(JSON.stringify(recipe));
        op = recipe.op;
      } else op = planned;
      const landed = engine.step(current, op);
      if (landed.status !== 'ok') throw new Error(JSON.stringify(landed));
      const committed = await held.session!.commitStep(op);
      if (committed.status !== 'committed') throw new Error(`commit: ${committed.status}`);
      await settle(10);
      const id = steps().at(-1)!.id;
      folded.push({
        id,
        before: current,
        after: landed.state,
        op,
        ...(landed.rebase ? { rebase: landed.rebase } : {}),
      });
      current = landed.state;
    }
  } finally {
    engine.clear();
    raw.free();
  }
  return [...steps()];
}

describe.skipIf(!available)(
  'Repeat on 3D folded figures in the Diagram (fold-3d-repeat G1–G3)',
  () => {
    beforeEach(async () => {
      forgetFoldMergesForTest();
      useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
      useSettingsStore.getState().setDiagramFoldMergePrecreases(true);
      const module = await wasm();
      held.session = createFoldSession({
        document: foldSessionDocumentSource(useWorkspaceStore),
        runtime: inProcessFoldRuntime(
          () => createFoldEngineCalls(new module.FoldEngine()),
          module.fold_engine_version()
        ),
      });
      held.session.retain();
      await settle();
    });

    afterEach(() => {
      held.session?.dispose();
      held.session = null;
    });

    it('G1: pulls a Repeat folded from a 3D state as a 3D picture with its words and no marks', async () => {
      // T2: the blintz, one wall stood, Repeated across x + y = 1, then across x = ½ onto the two walls standing.
      const path = await fold([
        ...BLINTZ,
        wall([0.75, 0.75], [0.9, 0.9]),
        { repeat: { first: 4, last: 4, axis: ANTI } },
        { repeat: { first: 4, last: 4, axis: X_HALF } },
      ]);
      const second = path.at(-1)!;
      expect(
        await pullFromFold(
          [{ kind: 'step', step: second.id, moment: 'before' }],
          { kind: 'end' },
          { via: 'diagram_browser' }
        )
      ).toBe(1);
      const [pulled] = diagramSteps();
      expect(sourceOf(pulled!).render).toMatchObject({ mode: 'folded-3d', side: 'front' });
      expect(pulled!.text).toBe('Repeat on the other side.');
      expect(pulled!.annotations).toEqual([]);
    }, 60_000);

    it('G2: pulls a Repeat from flat paper that lands 3D with its callout on the flat picture, at the precrease the other wing stands along', async () => {
      // Precreased at x = ¾ and x = ¼; the right wing stood along its precrease, then laid flat; that stand
      // Repeated across x = ½ onto the flat paper, standing the left wing along its precrease: no crease made.
      const path = await fold([
        precrease([0.75, 0], [0.75, 1], [0.9, 0.5]),
        precrease([0.25, 0], [0.25, 1], [0.1, 0.5]),
        wall([0.75, 0.5], [0.9, 0.5]),
        {
          kind: 'valley',
          line: { via: 'crease', at: [0.75, 0.5] },
          moving: [0.9, 0.5],
          seed: { scope: 'all' },
          angle: 180,
          on: [0.9, 0.5],
        },
        { repeat: { first: 2, last: 2, axis: X_HALF } },
      ]);
      const repeat = path.at(-1)!;
      expect(held.session!.store.getState().nodes.get(repeat.id)?.summary?.spatial).toBe(true);
      expect(
        held.session!.store.getState().nodes.get(path.at(-2)!.id)?.summary?.spatial
      ).toBeFalsy();
      const target = { kind: 'step' as const, step: repeat.id };
      expect(
        await pullFromFold(
          [
            { ...target, moment: 'before' },
            { ...target, moment: 'after' },
          ],
          { kind: 'end' },
          { via: 'diagram_browser' }
        )
      ).toBe(2);
      const [before, after] = diagramSteps();
      expect(sourceOf(before!).render).toMatchObject({ mode: 'folded-flat', side: 'front' });
      const marks = before!.annotations.filter(isKnownAnnotation);
      expect(marks.map((mark) => mark.kind)).toEqual(['callout']);
      expect(marks[0]).toMatchObject({ text: 'Repeat on the left', imported: 'untouched' });
      // At the middle of the left wing's precrease, x = ¼: the picture's longer side, the paper's height, is 1.
      expect(marks[0]!.from[0]).toBeCloseTo(0.25, 1);
      expect(marks[0]!.from[1]).toBeCloseTo(0.5, 1);
      expect(before!.text).toBe('Repeat on the other side.');
      // The state it lands is 3D: pictured in 3D, with no callout of its own (R17).
      expect(sourceOf(after!).render).toMatchObject({ mode: 'folded-3d' });
      expect(after!.annotations).toEqual([]);
    }, 60_000);

    it('G2 on the axis: points a Repeat that raises the crease on its axis at the paper it moves, on that side', async () => {
      // The right half raised about x = ½ to 60° and opened flat again; that raise Repeated across x = ½ onto the
      // flat paper raises the left half about the same crease, which is its own mirror image and says no side.
      const path = await fold([
        raise(0.5, [0.75, 0.5], 60),
        {
          kind: 'valley',
          line: { via: 'crease', at: [0.5, 0.5] },
          moving: [0.75, 0.5],
          seed: { scope: 'all' },
          angle: 0,
          on: [0.75, 0.5],
        },
        { repeat: { first: 0, last: 0, axis: X_HALF } },
      ]);
      const repeat = path.at(-1)!;
      expect(held.session!.store.getState().nodes.get(repeat.id)?.summary?.spatial).toBe(true);
      expect(
        held.session!.store.getState().nodes.get(path.at(-2)!.id)?.summary?.spatial
      ).toBeFalsy();
      expect(
        await pullFromFold(
          [{ kind: 'step', step: repeat.id, moment: 'before' }],
          { kind: 'end' },
          { via: 'diagram_browser' }
        )
      ).toBe(1);
      const [before] = diagramSteps();
      expect(sourceOf(before!).render).toMatchObject({ mode: 'folded-flat', side: 'front' });
      const marks = before!.annotations.filter(isKnownAnnotation);
      expect(marks.map((mark) => mark.kind)).toEqual(['callout']);
      // As a flat Repeat of a fold along x = ½, unfolded, says it: on the left, at the middle of the half that moves.
      expect(marks[0]).toMatchObject({ text: 'Repeat on the left', imported: 'untouched' });
      expect(marks[0]!.from[0]).toBeCloseTo(0.25, 1);
      expect(marks[0]!.from[1]).toBeCloseTo(0.5, 1);
    }, 60_000);

    it('G3: sends a precrease on a 3D model and its Repeat as separate steps, each pictured in 3D, none left out', async () => {
      // T7's L: the right half stood at 90°; a corner of the half on the table precreased, Repeated across x = ½ onto
      // the standing half, the mirror tilted. The document alone cannot tell this run from one on flat paper.
      const [half, corner, repeat] = await fold([
        raise(0.5, [0.75, 0.5], 90),
        precrease([0, 0.2], [0.2, 0], [0.05, 0.05], [0.05, 0.05]),
        { repeat: { first: 1, last: 1, axis: X_HALF } },
      ]);
      expect(
        await foldPathMerges(held.session!, state().foldSequences[0]!.document.id, steps())
      ).toEqual([]);
      state().moveFoldCursor(repeat!.id);
      expect(await sendFoldStepsToDiagram('path')).toBe(true);
      const sent = diagramSteps().map(sourceOf);
      expect(sent.map(({ step, through, moment }) => [step, through ?? null, moment])).toEqual([
        [half!.id, null, 'before'],
        [corner!.id, null, 'before'],
        [repeat!.id, null, 'before'],
        [repeat!.id, null, 'after'],
      ]);
      expect(sent.map((source) => source.render.mode)).toEqual([
        'folded-flat',
        'folded-3d',
        'folded-3d',
        'folded-3d',
      ]);
      // No callout on a 3D picture (R17).
      expect(diagramSteps()[2]!.annotations).toEqual([]);
    }, 60_000);
  }
);
