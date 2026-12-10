import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The app's session is the worker-bound one; the view's tests hand it one over a fake engine. */
const app = vi.hoisted(() => ({
  session: null as import('../session/foldSession').FoldSession | null,
}));
vi.mock('../../store/workspaceStore/foldSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => {
    if (!app.session) throw new Error('no session');
    return app.session;
  },
}));

import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { valleyAt } from '../document/foldSequence.fixtures';
import type { FoldPrecreaseOp } from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldSession } from '../session/foldSession';
import { fakeFoldEngine, inProcessFoldRuntime, settle } from '../session/foldSession.fixtures';
import type { FoldPendingStep } from '../session/foldSessionState';
import { FOLD_TOOL_INITIAL, foldTools } from '../tools/foldToolState';
import { diagonalHalfScene, squareScene } from './foldScene.fixtures';
import { clearFoldStateFrames } from './useFoldStateFrames';
import {
  useAnsweredPendingStep,
  useFoldSequenceView,
  type FoldSequenceView,
} from './useFoldSequenceView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PARENT = { generation: 1, id: 7 };
const valley = (flaps: number) => ({ op: { kind: 'valley', flaps } }) as never;
const landed = (flaps: number, parent = PARENT): FoldPendingStep =>
  ({
    status: 'landed',
    request: valley(flaps),
    parent,
    state: { generation: 1, id: 20 + flaps },
    summary: {},
    report: null,
  }) as never;
const working = (flaps: number, parent = PARENT): FoldPendingStep => ({
  status: 'working',
  request: valley(flaps),
  parent,
});

let shown: FoldPendingStep | null = null;
function Probe({ pending }: { pending: FoldPendingStep }) {
  const step = useAnsweredPendingStep(pending);
  useEffect(() => {
    shown = step;
  });
  return null;
}

let root: Root | null = null;
beforeEach(() => {
  root = createRoot(document.createElement('div'));
  shown = null;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});
const render = (pending: FoldPendingStep) => act(() => root?.render(<Probe pending={pending} />));

describe('the pending step the strip, the sentence and the Step pane show (owner report, 2026-10-21)', () => {
  it('stays the last one answered while a new seed’s folds from the same state, until it lands', () => {
    const first = landed(1);
    render(first);
    expect(shown).toBe(first);

    // Another flap picked: folding, from the same state. The card does not go.
    render(working(2));
    expect(shown).toBe(first);

    const second = landed(2);
    render(second);
    expect(shown).toBe(second);
  });

  it('lets it go once nothing is folding, or the fold is from another state', () => {
    render(landed(1));
    render({ status: 'idle' });
    expect(shown).toEqual({ status: 'idle' });

    render(landed(1));
    const elsewhere = working(2, { generation: 1, id: 8 });
    render(elsewhere);
    expect(shown).toBe(elsewhere);
  });
});

describe('where the step being folded goes (Insert)', () => {
  const PRECREASE: FoldPrecreaseOp = { ...valleyAt(0.75), kind: 'precrease', direction: 'valley' };

  /** The fake engine, with a scene for each state's picture. */
  function engine(): FoldEngineCalls {
    const fake = fakeFoldEngine();
    return {
      ...fake,
      scene: (state) => (fake.trail(state)?.length === 1 ? squareScene() : diagonalHalfScene()),
    };
  }

  let view: FoldSequenceView | null = null;
  function ViewProbe() {
    const current = useFoldSequenceView();
    useEffect(() => {
      view = current;
    });
    return null;
  }

  beforeEach(async () => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    foldTools().store.setState(FOLD_TOOL_INITIAL, true);
    clearFoldStateFrames();
    view = null;
    app.session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime: inProcessFoldRuntime(engine),
    });
    app.session.retain();
    await settle();
    act(() => root?.render(<ViewProbe />));
    // Two valleys: step 1, then step 2 at the path's tip.
    await act(async () => {
      await app.session!.commitStep(valleyAt(0.5));
      await app.session!.commitStep(valleyAt(0.25));
      await settle();
    });
  });

  afterEach(() => {
    act(() => root?.unmount());
    app.session?.dispose();
    app.session = null;
  });

  const steps = () => useWorkspaceStore.getState().foldSequences[0]!.document.steps;
  const preview = (op: Parameters<NonNullable<typeof app.session>['preview']>[0]) =>
    act(async () => {
      await app.session!.preview(op);
      await settle();
    });
  const atFirstStep = () =>
    act(async () => {
      useWorkspaceStore.getState().moveFoldCursor(steps()[0]!.id);
      await settle();
    });

  it('appends at the path’s tip, whatever is folded there', async () => {
    expect(view?.insert.placement.placement).toBe('append');
    // Nothing to choose at the tip: no Insert | New branch row.
    expect(view?.insert.choice).toBeNull();
    await preview(PRECREASE);
    expect(view?.pending?.placement).toBe('append');
  });

  it('goes in before the next step for a precrease, as the folder chose, and on a new branch for any other fold', async () => {
    await atFirstStep();
    // The row, Insert chosen; one step after the step on screen to fold again.
    expect(view?.insert.choice?.value).toBe('insert');
    expect(view?.insert.total).toBe(1);

    await preview(PRECREASE);
    expect(view?.pending?.placement).toBe('insert');
    act(() => foldTools().setInsertPlacement('branch'));
    expect(view?.pending?.placement).toBe('branch');
    act(() => foldTools().setInsertPlacement('insert'));

    await preview(valleyAt(0.75));
    expect(view?.pending?.placement).toBe('branch');
  });

  it('says no later step has been folded again while an insert waits to start, and none is while no insert runs', async () => {
    expect(view?.refolded).toBeNull();
    act(() => useWorkspaceStore.getState().setFoldInsertBusy(true));
    expect(view?.insert.busy).toBe(true);
    expect(view?.refolded).toEqual(new Map());
    act(() => useWorkspaceStore.getState().setFoldInsertBusy(false));
    expect(view?.refolded).toBeNull();
  });

  it('carries no placement for a step its tool rebuilds in place: it goes nowhere new', async () => {
    await atFirstStep();
    // The view compares the tool's kind with the op's alone: any rebuild of a precrease will do here.
    act(() => foldTools().store.setState({ rebuild: { tool: 'precrease' } as never }));
    await preview(PRECREASE);
    expect(view?.pending).not.toBeNull();
    expect(view?.pending?.placement).toBeNull();
  });
});
