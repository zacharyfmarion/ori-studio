// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { step, valleyAt } from '../../fold/document/foldSequence.fixtures';
import {
  createDiagram,
  createStep,
  DEFAULT_DIAGRAM_STYLE,
  insertSteps,
  type DiagramTurnKind,
  type SentDiagramEntry,
  type SentFoldStep,
} from '../document/diagramDocument';
import { foldStepSource, scenePicture } from '../document/diagramSteps.fixtures';
import type { FoldPullStepTarget } from './foldPull';

/**
 * A pull from Fold counted in the Diagram's own funnels (`diagram step
 * added`, `diagram turn added`), as a References pull is. The captures are
 * stubbed: what Fold's replay would send is given, so no engine runs.
 */
const sent = vi.hoisted(() => ({
  entries: [] as SentDiagramEntry[],
  spreadFailed: 0,
  failed: 0,
  placed: [] as FoldPullStepTarget[],
}));
vi.mock('./foldPull', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./foldPull')>()),
  pullFoldTargets: vi.fn(async () => ({
    sent: sent.entries,
    failed: sent.failed,
    spreadFailed: sent.spreadFailed,
    placed: sent.placed,
  })),
}));
vi.mock('../../store/workspaceStore/foldSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => ({}),
}));
const analytics = vi.hoisted(() => ({
  trackDiagramStepAdded: vi.fn(),
  trackDiagramTurnAdded: vi.fn(),
}));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));
const foldIo = vi.hoisted(() => ({ trackFoldStepSentToDiagram: vi.fn() }));
vi.mock('../../analytics/trackFoldIo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics/trackFoldIo')>()),
  ...foldIo,
}));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), message: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

const { useWorkspaceStore } = await import('../../store/workspaceStore');
const { useSettingsStore } = await import('../../store/settingsStore');
const { fillStepFromFold, openFoldBrowser, pullFromFold } = await import('./foldBrowserActions');

const state = () => useWorkspaceStore.getState();

function foldStep(step: string): SentFoldStep {
  const picture = scenePicture(`scene-${step}`);
  return {
    source: foldStepSource({ step }),
    picture,
    lifted: { picture, annotations: [] },
    text: `Fold ${step}.`,
  };
}
const TURN_OVER: DiagramTurnKind = { kind: 'turn-over', axis: 'vertical' };
const ROTATE: DiagramTurnKind = { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } };

/** Targets only say how many: the stubbed replay sends `entries` whatever is asked. */
const TARGETS = [{ kind: 'step', step: 'fstep-1', moment: 'before' }] as const;

// A pull lazily loads the whole Fold workspace: under a full run its cold transform alone can
// take a test's five seconds, and a pull still running then counts into the next test.
beforeAll(async () => {
  const { loadFold } = await import('../../workspaces/foldGateway');
  await loadFold();
}, 30_000);

beforeEach(() => {
  vi.clearAllMocks();
  sent.spreadFailed = 0;
  sent.failed = 0;
  sent.placed = [];
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  useWorkspaceStore.setState({
    foldSequences: [{ document: { id: 'fold-1', steps: [] } }] as never,
  });
});

describe('a pull from Fold, counted (plan D17)', () => {
  it('counts each step and each turn it adds, as a References pull does, the turn by its kind', async () => {
    sent.entries = [foldStep('fstep-1'), TURN_OVER, foldStep('fstep-2'), ROTATE];
    expect(await pullFromFold(TARGETS, { kind: 'end' }, { via: 'fold' })).toBe(4);
    // Merge symmetric precreases is on by default; these steps are not runs.
    expect(foldIo.trackFoldStepSentToDiagram).toHaveBeenCalledWith(
      'fold',
      'many',
      { option: 'on', merged: 'none', mergedFolds: 'none' },
      'none'
    );
    expect(analytics.trackDiagramStepAdded.mock.calls).toEqual([
      ['fold', 'fold'],
      ['fold', 'fold'],
    ]);
    expect(analytics.trackDiagramTurnAdded.mock.calls).toEqual([
      ['turn-over', 'fold'],
      ['rotate', 'fold'],
    ]);
  });

  it('adds steps whose layers couldn’t be spread, unspread, and says so', async () => {
    sent.entries = [foldStep('fstep-1'), foldStep('fstep-2')];
    sent.spreadFailed = 2;
    expect(await pullFromFold(TARGETS, { kind: 'end' }, { via: 'fold' })).toBe(2);
    expect(toasts.message).toHaveBeenCalledWith(
      '2 steps’ layers couldn’t be spread by Default, so they show them unspread. Try Affine or Depth instead.'
    );
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('says nothing of spreads when every step was spread', async () => {
    sent.entries = [foldStep('fstep-1')];
    await pullFromFold(TARGETS, { kind: 'end' }, { via: 'fold' });
    expect(toasts.message).not.toHaveBeenCalled();
  });

  it('does not count the empty step it fills: that step was there already', async () => {
    const empty = state().addDiagramStep()!;
    analytics.trackDiagramStepAdded.mockClear();
    sent.entries = [TURN_OVER, foldStep('fstep-1'), foldStep('fstep-2')];
    expect(
      await pullFromFold(TARGETS, { kind: 'fill', stepId: empty }, { via: 'diagram_browser' })
    ).toBe(3);
    expect(state().diagram!.steps.map((entry) => entry.id)).toContain(empty);
    expect(analytics.trackDiagramStepAdded).toHaveBeenCalledTimes(1);
    expect(analytics.trackDiagramTurnAdded).toHaveBeenCalledWith('turn-over', 'fold');
  });

  it('says whether the option was on, whether a run became one step, and whether that run folds paper', async () => {
    useSettingsStore.getState().setDiagramFoldMergePrecreases(false);
    sent.entries = [foldStep('fstep-1')];
    await pullFromFold(TARGETS, { kind: 'end' }, { via: 'diagram_browser' });
    expect(foldIo.trackFoldStepSentToDiagram).toHaveBeenLastCalledWith(
      'diagram_browser',
      'one',
      {
        option: 'off',
        merged: 'none',
        mergedFolds: 'none',
      },
      'none'
    );
    useSettingsStore.getState().setDiagramFoldMergePrecreases(true);
    const picture = scenePicture('scene-run');
    sent.entries = [
      {
        source: foldStepSource({ step: 'fstep-1', through: 'fstep-2' }),
        picture,
        lifted: { picture, annotations: [] },
        text: 'Both.',
      },
    ];
    await pullFromFold(TARGETS, { kind: 'end' }, { via: 'diagram_browser' });
    // The run's steps are not in the shown sequence: it merged, and nothing says it folds.
    expect(foldIo.trackFoldStepSentToDiagram).toHaveBeenLastCalledWith(
      'diagram_browser',
      'one',
      {
        option: 'on',
        merged: 'some',
        mergedFolds: 'none',
      },
      'none'
    );
    // Two valley folds, run together: a merge of folds.
    const steps = [
      step('fstep-1', null, valleyAt(0.25)),
      step('fstep-2', 'fstep-1', valleyAt(0.75)),
    ];
    useWorkspaceStore.setState({ foldSequences: [{ document: { id: 'fold-1', steps } }] as never });
    await pullFromFold(TARGETS, { kind: 'end' }, { via: 'diagram_browser' });
    expect(foldIo.trackFoldStepSentToDiagram).toHaveBeenLastCalledWith(
      'diagram_browser',
      'one',
      {
        option: 'on',
        merged: 'some',
        mergedFolds: 'some',
      },
      'none'
    );
  });

  it('says whether a step it added pictures a 3D state in 3D', async () => {
    const picture = scenePicture('scene-3d');
    const render = {
      mode: 'folded-3d',
      side: 'front',
      camera: { yaw: 0, pitch: 0, zoom: 1 },
    } as const;
    sent.entries = [
      foldStep('fstep-1'),
      {
        source: foldStepSource({ step: 'fstep-2', render }),
        picture,
        lifted: { picture, annotations: [] },
        text: 'Valley fold to 90°.',
      },
    ];
    await pullFromFold(TARGETS, { kind: 'end' }, { via: 'fold' });
    expect(foldIo.trackFoldStepSentToDiagram).toHaveBeenLastCalledWith(
      'fold',
      'many',
      expect.anything(),
      'some'
    );
  });

  it('captures in the diagram’s light, or a new diagram’s where there is none yet', async () => {
    const { pullFoldTargets } = await import('./foldPull');
    sent.entries = [foldStep('fstep-1')];
    await pullFromFold(TARGETS, { kind: 'end' }, { via: 'fold' });
    expect(vi.mocked(pullFoldTargets).mock.lastCall![3]).toMatchObject({
      style: DEFAULT_DIAGRAM_STYLE,
    });
    // The diagram's own style, whatever it is: the object it holds is the one handed on.
    const style = { ...DEFAULT_DIAGRAM_STYLE };
    useWorkspaceStore.setState({ diagram: { ...state().diagram!, style } });
    await pullFromFold(TARGETS, { kind: 'end' }, { via: 'fold' });
    expect(vi.mocked(pullFoldTargets).mock.lastCall![3].style).toBe(style);
  });

  it('names, by their numbers in Fold, the steps it left out because the Diagram cannot picture them, each run whole', async () => {
    // Fold numbers the steps that fold: the turn takes none.
    const steps = [
      step('fstep-1', null, valleyAt(0.25)),
      step('fstep-2', 'fstep-1', { kind: 'turn', axis: 'vertical' }),
      step('fstep-3', 'fstep-2', valleyAt(0.75)),
      step('fstep-4', 'fstep-3', valleyAt(0.5)),
      step('fstep-5', 'fstep-4', valleyAt(0.375)),
      step('fstep-6', 'fstep-5', valleyAt(0.625)),
    ];
    useWorkspaceStore.setState({ foldSequences: [{ document: { id: 'fold-1', steps } }] as never });
    sent.entries = [foldStep('fstep-1')];
    sent.failed = 3;
    // Two runs drawn as one: the first through Fold's steps 2 and 3, the second its step 5 alone.
    sent.placed = [
      { kind: 'step', step: 'fstep-3', through: 'fstep-4', moment: 'before' },
      { kind: 'step', step: 'fstep-6', moment: 'before' },
    ];
    await pullFromFold(TARGETS, { kind: 'end' }, { via: 'diagram_browser' });
    expect(toasts.error.mock.calls.map(([text]) => text)).toEqual([
      // One left out for another reason, counted apart from the two runs named.
      'A step couldn’t be captured from Fold, so it was left out.',
      'Steps 2–3 and 5 stand up out of flat, which a merged step can’t picture yet, so they were left out.',
    ]);
  });

  it('counts nothing when nothing lands', async () => {
    sent.entries = [];
    expect(await pullFromFold(TARGETS, { kind: 'end' }, { via: 'fold' })).toBe(0);
    expect(analytics.trackDiagramStepAdded).not.toHaveBeenCalled();
    expect(analytics.trackDiagramTurnAdded).not.toHaveBeenCalled();
    expect(foldIo.trackFoldStepSentToDiagram).not.toHaveBeenCalled();
  });
});

describe('From Fold… for the diagram', () => {
  it('fills one selected empty step, and with several selected adds after the last, filling none (D7)', () => {
    const diagram = insertSteps(
      createDiagram({ title: 'D' }),
      [createStep(() => 'step-a'), createStep(() => 'step-b')],
      0
    );
    useWorkspaceStore.setState({ diagram });
    state().selectDiagramStep('step-b');
    openFoldBrowser();
    expect(state().diagramFoldBrowser?.anchor).toEqual({ kind: 'fill', stepId: 'step-b' });
    state().closeDiagramFoldBrowser();
    state().selectDiagramStep('step-a');
    state().pressDiagramStep('step-b', { toggle: true, range: false });
    openFoldBrowser();
    expect(state().diagramFoldBrowser?.anchor).toEqual({ kind: 'after', stepId: 'step-b' });
  });

  it('fills the empty step it was asked from, and adds at the end from the extra step, selecting either', () => {
    const empty = createStep(() => 'step-empty');
    useWorkspaceStore.setState({ diagram: insertSteps(createDiagram({ title: 'D' }), [empty], 0) });
    fillStepFromFold('step-empty');
    expect(state().diagramFoldBrowser?.anchor).toEqual({ kind: 'fill', stepId: 'step-empty' });
    expect(state().diagramSelectedStepId).toBe('step-empty');
    state().closeDiagramFoldBrowser();
    state().setDiagramStepText('step-empty', 'Fold in half.');
    const { id } = state().diagramExtraStep;
    fillStepFromFold(id);
    expect(state().diagramFoldBrowser?.anchor).toEqual({ kind: 'end' });
    expect(state().diagramSelectedStepId).toBe(id);
  });
});
