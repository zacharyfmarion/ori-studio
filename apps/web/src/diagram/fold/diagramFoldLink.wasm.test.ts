import '../../layer-spread/captureWorker.testSupport';
// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FOLD_CONNECTED_SPREAD } from '../../fold/document/foldSpreadDefaults';
import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { createFoldSession, type FoldSession } from '../../fold/session/foldSession';
import { inProcessFoldRuntime, settle } from '../../fold/session/foldSession.fixtures';
import type { PaperScene } from '../../lib/paper/paperScene';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_LAYER_SPREAD,
  isStep,
  setTitleBlockContent,
  spreadFailedOf,
  type DiagramFoldStepSource,
  type DiagramStep,
} from '../document/diagramDocument';
import { readDiagram, writeDiagram } from '../document/diagramFile';
import { resolveTitleBlock } from '../pages/titleBlockContent';
import { paintScene, stepPictureSource } from '../pictures/paintDiagramStep';

/**
 * The Diagram link end to end (plan D17), over the real Fold bridge in-process
 * and the real store: a three-step sequence folded in Fold, its second step
 * sent to the Diagram, drawn there; an edit upstream — the sheet's start side
 * flipped, which keeps every step and mirrors what it folds — turns the link
 * stale, Refresh brings it back current, and Open in Fold goes to the step.
 *
 * The app's one session (`foldSession()`) is this test's, over the bridge.
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);

const held = vi.hoisted(() => ({ session: null as FoldSession | null }));
vi.mock('../../store/workspaceStore/foldSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => {
    if (!held.session) throw new Error('no test session');
    return held.session;
  },
}));

const { useWorkspaceStore } = await import('../../store/workspaceStore/store');
const { foldSessionDocumentSource } = await import('../../store/workspaceStore/foldSession');
const { useLayoutStore } = await import('../../store/layoutStore');
const { pullFromFold, sendFoldStepsToDiagram } = await import('./foldBrowserActions');
const { captureFoldTarget, foldPullRender, sentFoldStep } = await import('./foldPull');
const { sentStep } = await import('../document/diagramDocument');
const { default: i18n } = await import('../../i18n');
const {
  openDiagramStepInFold,
  refreshDiagramFoldStep,
  spreadDiagramFoldStep,
  presentDiagramFoldStep,
  setDiagramFoldPresentation,
} = await import('./foldStepActions');
const { foldLinkContextNow } = await import('./useFoldLinkContext');
const { foldStepLinkStatus } = await import('./foldStepLink');

const T = Math.tan(Math.PI / 8);

/** The kite base, as the tools store it: precrease the diagonal, then fold each lower edge to it. */
const KITE: FoldOp[] = [
  {
    kind: 'precrease',
    direction: 'valley',
    line: {
      via: 'free',
      through: [
        [0, 0],
        [1, 1],
      ],
    },
    moving: [0.75, 0.25],
    seed: { scope: 'all' },
  },
  {
    kind: 'valley',
    line: {
      via: 'free',
      through: [
        [0, 0],
        [1, T],
      ],
    },
    moving: [0.9, 0.1],
    seed: { scope: 'all' },
  },
  {
    kind: 'valley',
    line: {
      via: 'free',
      through: [
        [0, 0],
        [T, 1],
      ],
    },
    moving: [0.1, 0.9],
    seed: { scope: 'all' },
  },
];

async function bridge() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return inProcessFoldRuntime(
    () => createFoldEngineCalls(new wasm.FoldEngine()),
    wasm.fold_engine_version()
  );
}

const state = () => useWorkspaceStore.getState();

/** The diagram's only step. */
function onlyStep(): DiagramStep {
  const steps = state().diagram?.steps.filter(isStep) ?? [];
  expect(steps).toHaveLength(1);
  return steps[0]!;
}

const statusOf = (step: DiagramStep) =>
  foldStepLinkStatus(step.source as DiagramFoldStepSource, foldLinkContextNow());

describe.skipIf(!available)('a Fold step in the Diagram, over the real bridge (D17)', () => {
  beforeAll(async () => {
    // The first capture lazily loads the whole Fold workspace. In Vite tests
    // its cold TS transform can consume the capture test's five-second budget;
    // load the module graph as fixture setup, independent of capture timing.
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
    for (const op of KITE) {
      const committed = await held.session.commitStep(op);
      if (committed.status !== 'committed') throw new Error(`commit: ${committed.status}`);
      await settle();
    }
  });

  afterEach(() => {
    held.session?.dispose();
    held.session = null;
  });

  it('marks a spread-kind replacement as blocking, but not a live reveal capture', async () => {
    const [, second] = state().foldSequences[0]!.document.steps;
    expect(state().setFoldStepSpread(second!.id, DEFAULT_FOLD_CONNECTED_SPREAD)).toBe(true);
    await settle();
    await pullFromFold(
      [{ kind: 'step', step: second!.id, moment: 'after' }],
      { kind: 'end' },
      { via: 'fold' }
    );
    const id = onlyStep().id;
    await spreadDiagramFoldStep(id, { verb: 'spread-kind', kind: 'affine' });
    const captures: boolean[] = [];
    const unsubscribe = useWorkspaceStore.subscribe((value) => {
      const capture = value.diagramCaptures[id];
      if (capture) captures.push(capture.blocksPose === true);
    });
    try {
      await spreadDiagramFoldStep(id, { verb: 'spread-kind', kind: 'connected' });
      expect(captures.length).toBeGreaterThan(0);
      expect(captures.every(Boolean)).toBe(true);
      expect(state().diagramCaptures[id]).toBeUndefined();
      captures.length = 0;
      await spreadDiagramFoldStep(id, { verb: 'spread-reveal', reveal: [0.4, 0.9] });
      expect(captures.length).toBeGreaterThan(0);
      expect(captures.every((value) => !value)).toBe(true);
      expect(state().diagramCaptures[id]).toBeUndefined();
      await setDiagramFoldPresentation(id, 'perspective');
      captures.length = 0;
      await presentDiagramFoldStep(
        id,
        {
          kind: 'perspective',
          camera: { yaw: 0.4, pitch: -0.8, zoom: 1 },
          orderSide: 'front',
        },
        undefined,
        true
      );
      expect(captures.length).toBeGreaterThan(0);
      expect(captures.every((value) => !value)).toBe(true);
      expect(state().diagramCaptures[id]).toBeUndefined();
    } finally {
      unsubscribe();
    }
  });

  it('drops an obsolete camera capture without changing the Fold-derived step or history', async () => {
    const [, second] = state().foldSequences[0]!.document.steps;
    expect(state().setFoldStepSpread(second!.id, DEFAULT_FOLD_CONNECTED_SPREAD)).toBe(true);
    await settle();
    await pullFromFold(
      [{ kind: 'step', step: second!.id, moment: 'after' }],
      { kind: 'end' },
      { via: 'fold' }
    );
    const before = onlyStep();
    const history = state().diagramHistory;
    let current = true;
    const pending = presentDiagramFoldStep(
      before.id,
      {
        kind: 'perspective',
        camera: { yaw: 0.4, pitch: -0.8, zoom: 1 },
        orderSide: 'front',
      },
      () => current
    );
    current = false;
    expect(await pending).toBe(false);
    expect(onlyStep()).toBe(before);
    expect(state().diagramHistory).toBe(history);
    expect(state().diagramCaptures).toEqual({});
  });

  it('queues a presentation change behind capture, preserves its camera, and persists it with undo/redo', async () => {
    const [, second] = state().foldSequences[0]!.document.steps;
    expect(state().setFoldStepSpread(second!.id, DEFAULT_FOLD_CONNECTED_SPREAD)).toBe(true);
    await settle();
    await pullFromFold(
      [{ kind: 'step', step: second!.id, moment: 'after' }],
      { kind: 'end' },
      { via: 'fold' }
    );
    const id = onlyStep().id;
    const before = state().diagramHistory.past.length;
    useWorkspaceStore.setState({ diagramCaptures: { [id]: { runId: null } } });
    const pending = setDiagramFoldPresentation(id, 'perspective');
    await Promise.resolve();
    expect(state().diagramHistory.past.length).toBe(before);
    useWorkspaceStore.setState({ diagramCaptures: {} });
    await pending;
    const perspective = (onlyStep().source as DiagramFoldStepSource).render;
    expect(perspective).toMatchObject({
      mode: 'folded-flat',
      presentation: { kind: 'perspective' },
    });
    await setDiagramFoldPresentation(id, 'diagram');
    const diagram = (onlyStep().source as DiagramFoldStepSource).render;
    expect(diagram).toMatchObject({ presentation: { kind: 'diagram' } });
    expect(diagram.mode === 'folded-flat' && diagram.presentation?.camera).toEqual(
      perspective.mode === 'folded-flat' && perspective.presentation?.camera
    );
    state().undoDiagram();
    expect((onlyStep().source as DiagramFoldStepSource).render).toEqual(perspective);
    state().redoDiagram();
    const loaded = readDiagram(JSON.parse(JSON.stringify(writeDiagram(state().diagram!))))!;
    expect(loaded.document.steps).toEqual(state().diagram!.steps);
    expect(state().diagramHistory.past.length).toBe(before + 2);
    expect(state().diagramCaptures).toEqual({});
  });

  it('draws a step sent from Fold on a page, turns it stale after an edit upstream, and refreshes it', async () => {
    const [, second] = state().foldSequences[0]!.document.steps;
    expect(
      await pullFromFold(
        [{ kind: 'step', step: second!.id, moment: 'before' }],
        { kind: 'end' },
        { via: 'fold' }
      )
    ).toBe(1);

    // Linked, drawn folded, with the fold's line and arrow, in Fold's words.
    const sent = onlyStep();
    const source = sent.source as DiagramFoldStepSource;
    expect(source).toMatchObject({ kind: 'fold-step', step: second!.id, moment: 'before' });
    expect(source.path).toMatch(/^fh1:/);
    expect(source.state).toMatch(/^fs1:/);
    expect(sent.text.length).toBeGreaterThan(0);
    expect(sent.annotations.map((mark) => (mark.unknown ? 'unknown' : mark.kind))).toEqual(
      expect.arrayContaining(['valley-line', 'valley-arrow'])
    );
    expect(sent.annotations.every((mark) => !mark.unknown && mark.imported === 'untouched')).toBe(
      true
    );
    const picture = stepPictureSource(sent, state().diagram!.assets);
    expect(picture).toMatchObject({ kind: 'scene', pattern: false });
    const painted = picture?.kind === 'scene' ? paintScene(picture, DEFAULT_DIAGRAM_STYLE) : null;
    expect(painted?.svg).toContain('<path');
    // And it is a file's: written and read back as it is.
    const read = readDiagram(JSON.parse(JSON.stringify(writeDiagram(state().diagram!))));
    expect(read?.document.steps).toEqual(state().diagram!.steps);

    expect(statusOf(sent)).toBe('current');

    // Upstream: Back up keeps the steps and mirrors what each folds.
    expect(state().setFoldStartSide('back')).toBe(true);
    await settle(10);
    expect(statusOf(onlyStep())).toBe('stale');

    const refreshed = await refreshDiagramFoldStep(sent.id);
    expect(refreshed).toMatchObject({ status: 'captured', changed: true });
    expect(statusOf(onlyStep())).toBe('current');
    // Its marks came again with the new state, still Fold's.
    expect(
      onlyStep().annotations.every((mark) => !mark.unknown && mark.imported === 'untouched')
    ).toBe(true);
  });

  it('takes each state’s spread from Fold, and spreads a Fold step in the Diagram without leaving its link', async () => {
    const [, second, third] = state().foldSequences[0]!.document.steps;
    const depth = { kind: 'depth' as const, amount: 0.06, toward: 'down-right' as const };
    expect(state().setFoldStepSpread(second!.id, depth)).toBe(true);
    expect(state().setFoldStepSpread(third!.id, 'off')).toBe(true);
    await settle();
    const targets = [
      { kind: 'step' as const, step: third!.id, moment: 'before' as const },
      { kind: 'step' as const, step: third!.id, moment: 'after' as const },
    ];
    expect(await pullFromFold(targets, { kind: 'end' }, { via: 'fold' })).toBe(2);
    const [before, after] = state().diagram!.steps.filter(isStep);
    // The state before step 3 is step 2's picture, spread as step 2 is; the one after it, which Fold shows
    // unspread (step 3 turns it off), at the Diagram's default spread all the same.
    expect((before!.source as DiagramFoldStepSource).render).toEqual({
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 0,
      foldCase: 1,
      spread: depth,
    });
    expect((after!.source as DiagramFoldStepSource).render).toMatchObject({
      spread: DEFAULT_LAYER_SPREAD,
    });
    const marks = before!.annotations.length;
    expect(marks).toBeGreaterThan(0);

    // Posed in the Diagram: another kind, then off — each a capture, the link still current.
    expect(await spreadDiagramFoldStep(before!.id, { verb: 'spread-kind', kind: 'affine' })).toBe(
      true
    );
    let posed = state().diagram!.steps.filter(isStep)[0]!;
    expect((posed.source as DiagramFoldStepSource).render).toMatchObject({
      spread: { kind: 'affine' },
    });
    expect(statusOf(posed)).toBe('current');
    expect(posed.annotations).toHaveLength(marks);
    expect(await spreadDiagramFoldStep(before!.id, { verb: 'spread-layers' })).toBe(true);
    posed = state().diagram!.steps.filter(isStep)[0]!;
    expect((posed.source as DiagramFoldStepSource).render).not.toHaveProperty('spread');
    expect(statusOf(posed)).toBe('current');
    // Its marks went with the paper, and are still Fold's.
    expect(posed.annotations.every((mark) => !mark.unknown && mark.imported === 'untouched')).toBe(
      true
    );
  });

  it('pictures a From Fold… card as the step Add makes: spread at the default, its fold’s line and arrow on it', async () => {
    const sequence = state().foldSequences[0]!.document;
    const target = {
      kind: 'step' as const,
      step: sequence.steps[1]!.id,
      moment: 'before' as const,
    };
    const render = foldPullRender(sequence, sequence.id, target);
    // Fold shows the sequence unspread: the step comes at the Diagram's default.
    expect(render.spread).toEqual(DEFAULT_LAYER_SPREAD);
    const card = await captureFoldTarget(held.session!, sequence.id, target, render, {
      t: i18n.t.bind(i18n),
    });
    const shown = sentStep(sentFoldStep(card)!).step;
    // Its layers spread: not the unspread picture a spread they can't take is drawn as.
    expect(spreadFailedOf(shown.picture)).toBe(false);
    expect(await pullFromFold([target], { kind: 'end' }, { via: 'diagram_browser' })).toBe(1);
    const added = onlyStep();
    expect((shown.source as DiagramFoldStepSource).render).toEqual(render);
    expect((added.source as DiagramFoldStepSource).render).toEqual(render);
    expect(shown.picture?.key).toBe(added.picture?.key);
    const kinds = (step: DiagramStep) =>
      step.annotations.map((mark) => (mark.unknown ? 'unknown' : mark.kind));
    expect(kinds(shown)).toEqual(kinds(added));
    expect(kinds(shown)).toEqual(expect.arrayContaining(['valley-line', 'valley-arrow']));
  });

  it('gives the title block the crease pattern of the last step sent, every crease so far, and of a step chosen', async () => {
    const [, second, third] = state().foldSequences[0]!.document.steps;
    state().moveFoldCursor(third!.id);
    expect(await sendFoldStepsToDiagram('path')).toBe(true);
    const diagram = state().diagram!;
    const sent = diagram.steps.filter(isStep);
    const roles = (scene: PaperScene | null) =>
      (scene?.items ?? [])
        .flatMap((item) => (item.kind === 'line' ? [item.role] : []))
        .filter((role) => role !== 'edge');

    // Auto: the Finished step, the kite: both valleys folded; the diagonal, lying flat, is no final fold and is left out.
    const auto = resolveTitleBlock(diagram).pattern;
    expect([auto.from, auto.step?.id]).toEqual(['auto', sent.at(-1)!.id]);
    expect(roles(auto.scene).sort()).toEqual(['valley', 'valley']);

    // The kite's two flaps mirror each other on paper of their own: sent as one step, both lines and arrows on
    // the state before them, said once. Its crease pattern is the state its run lands: both valleys, and the
    // diagonal (left out).
    const step = sent.find((each) => (each.source as DiagramFoldStepSource).step === second!.id)!;
    expect((step.source as DiagramFoldStepSource).through).toBe(third!.id);
    const kinds = step.annotations.map((mark) => (mark.unknown ? 'unknown' : mark.kind));
    expect(kinds.filter((kind) => kind === 'valley-line')).toHaveLength(2);
    expect(kinds.filter((kind) => kind === 'valley-arrow')).toHaveLength(2);
    expect(step.text).toBe('Valley fold on both sides.');
    const chosen = resolveTitleBlock(
      setTitleBlockContent(diagram, { pattern: { kind: 'step', stepId: step.id } })
    ).pattern;
    expect(chosen.step?.id).toBe(step.id);
    expect(roles(chosen.scene).sort()).toEqual(['valley', 'valley']);
  });

  it('goes back to its step in Fold, and is missing once the step is deleted there', async () => {
    const [, second] = state().foldSequences[0]!.document.steps;
    await pullFromFold(
      [{ kind: 'step', step: second!.id, moment: 'before' }],
      { kind: 'end' },
      { via: 'fold' }
    );
    state().moveFoldCursor(null);
    openDiagramStepInFold(onlyStep().id);
    expect(state().foldReader?.cursor).toBe(second!.id);
    expect(useLayoutStore.getState().activeWorkspace).toBe('fold');

    expect(state().deleteFoldStep(second!.id)).toBe(true);
    await settle();
    expect(statusOf(onlyStep())).toBe('missing');
  });
});
