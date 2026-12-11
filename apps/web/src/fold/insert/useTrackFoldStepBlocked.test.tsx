import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The app's session is the worker-bound one; this hands it one over a fake engine. */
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

const tracked = vi.hoisted(() => ({ blocked: vi.fn() }));
vi.mock('../../analytics/trackFold', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics/trackFold')>()),
  trackFoldStepBlocked: tracked.blocked,
}));

import '../../i18n';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import type { FoldPointPick } from '../canvas/foldPicking';
import { valleyAt } from '../document/foldSequence.fixtures';
import { createFoldSession } from '../session/foldSession';
import { fakeFoldEngine, inProcessFoldRuntime, settle } from '../session/foldSession.fixtures';
import { FOLD_TOOL_INITIAL, foldTools } from '../tools/foldToolState';
import type { FoldInsertBlocked } from './foldInsertWindow';
import { useFoldInsert } from './useFoldInsert';
import { useTrackFoldStepBlocked } from './useTrackFoldStepBlocked';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Blocked = Pick<FoldInsertBlocked, 'reason' | 'kind'> | null;

let shown: Blocked = null;
function Probe({ blocked }: { blocked: Blocked }) {
  useTrackFoldStepBlocked(blocked);
  useEffect(() => {
    shown = blocked;
  });
  return null;
}

/** As the canvas composes them: the tool window's binding, and the event beside it. */
function Canvas() {
  useTrackFoldStepBlocked(useFoldInsert().blocked);
  return null;
}

let root: Root;
const render = (blocked: Blocked) => act(() => root.render(<Probe blocked={blocked} />));

const steps = () => useWorkspaceStore.getState().foldSequences[0]!.document.steps;

async function moveTo(id: string | null) {
  act(() => {
    useWorkspaceStore.getState().moveFoldCursor(id);
  });
  await act(async () => settle());
}

const point = (x: number, y: number): FoldPointPick => ({
  kind: 'point',
  provenance: 'crossing',
  sheet: [x, y],
  mark: null,
  scene: { x, y },
});

/**
 * A valley located at the step on screen: its two points picked, as the
 * default point-to-point line takes them, and the step folding from there.
 */
async function locateValley() {
  act(() => {
    foldTools().pick(point(0, 0));
    foldTools().pick(point(1, 1));
  });
  await act(async () => {
    await app.session!.preview(valleyAt(0.75));
    await settle();
  });
}

beforeEach(async () => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  foldTools().store.setState(FOLD_TOOL_INITIAL, true);
  tracked.blocked.mockClear();
  app.session = createFoldSession({
    document: foldSessionDocumentSource(useWorkspaceStore),
    runtime: inProcessFoldRuntime(() => fakeFoldEngine()),
  });
  app.session.retain();
  await act(async () => {
    await app.session!.commitStep(valleyAt(0.5));
    await app.session!.commitStep(valleyAt(0.25));
    await settle();
  });
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  app.session?.dispose();
  app.session = null;
  shown = null;
});

describe('useTrackFoldStepBlocked (fold-insert-step D7)', () => {
  it('sends nothing while the reader steps back with a tool in hand and nothing located; one event once a valley is located there', async () => {
    act(() => root.render(<Canvas />));
    const [first] = steps();
    // Back through the steps to the sheet, Valley in hand: the window says a valley cannot be
    // made at each, but no fold was reached for.
    await moveTo(first!.id);
    await moveTo(null);
    await moveTo(first!.id);
    expect(tracked.blocked).not.toHaveBeenCalled();

    await locateValley();
    expect(tracked.blocked.mock.calls).toEqual([['valley']]);
    // Drawn again, the same fold at the same step sends nothing more.
    act(() => root.render(<Canvas />));
    expect(tracked.blocked).toHaveBeenCalledTimes(1);
  });

  it('sends `fold step blocked` once each time a step on screen and a kind of step meet, a fold located there', async () => {
    const [first] = steps();
    await moveTo(first!.id);
    await locateValley();
    render({ reason: 'not_insertable', kind: 'valley' });
    expect(shown).toEqual({ reason: 'not_insertable', kind: 'valley' });
    expect(tracked.blocked.mock.calls).toEqual([['valley']]);
    // Drawn again, or nothing blocked for a while, the same fold at the same step sends nothing more.
    render({ reason: 'not_insertable', kind: 'valley' });
    render(null);
    render({ reason: 'not_insertable', kind: 'valley' });
    expect(tracked.blocked).toHaveBeenCalledTimes(1);
    // Another kind there is another meeting.
    render({ reason: 'not_insertable', kind: 'turn' });
    expect(tracked.blocked.mock.calls.at(-1)).toEqual(['turn']);
    // So is the same kind at another step, once a fold is located there: moving there alone sends nothing.
    await moveTo(null);
    expect(tracked.blocked).toHaveBeenCalledTimes(2);
    await locateValley();
    expect(tracked.blocked.mock.calls.at(-1)).toEqual(['turn']);
    expect(tracked.blocked).toHaveBeenCalledTimes(3);
  });

  it('sends nothing for a step no one chose to make there: under a newer build’s step, or read-only', async () => {
    const [first] = steps();
    await moveTo(first!.id);
    await locateValley();
    render({ reason: 'locked', kind: 'precrease' });
    render({ reason: 'read_only', kind: 'valley' });
    render(null);
    expect(tracked.blocked).not.toHaveBeenCalled();
  });

  it('sends nothing for a step no event names, as `fold step added` names none', async () => {
    const [first] = steps();
    await moveTo(first!.id);
    await locateValley();
    render({ reason: 'not_insertable', kind: 'cp-jump' });
    expect(tracked.blocked).not.toHaveBeenCalled();
  });
});
