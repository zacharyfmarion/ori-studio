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

import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { valleyAt } from '../document/foldSequence.fixtures';
import { createFoldSession } from '../session/foldSession';
import { fakeFoldEngine, inProcessFoldRuntime, settle } from '../session/foldSession.fixtures';
import type { FoldInsertBlocked } from './foldInsertWindow';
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

let root: Root;
const render = (blocked: Blocked) => act(() => root.render(<Probe blocked={blocked} />));

beforeEach(async () => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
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
  it('sends `fold step blocked` once each time a step on screen and a kind of step meet', async () => {
    const [first] = useWorkspaceStore.getState().foldSequences[0]!.document.steps;
    act(() => {
      useWorkspaceStore.getState().moveFoldCursor(first!.id);
    });
    await act(async () => settle());
    render({ reason: 'not_insertable', kind: 'valley' });
    expect(shown).toEqual({ reason: 'not_insertable', kind: 'valley' });
    expect(tracked.blocked.mock.calls).toEqual([['valley']]);
    // Drawn again, or nothing blocked for a while, the same fold at the same step sends nothing more.
    render({ reason: 'not_insertable', kind: 'valley' });
    render(null);
    render({ reason: 'not_insertable', kind: 'valley' });
    expect(tracked.blocked).toHaveBeenCalledTimes(1);
    // Another kind there is another meeting; so is the same kind at another step.
    render({ reason: 'not_insertable', kind: 'turn' });
    expect(tracked.blocked.mock.calls.at(-1)).toEqual(['turn']);
    act(() => {
      useWorkspaceStore.getState().moveFoldCursor(null);
    });
    await act(async () => settle());
    expect(tracked.blocked.mock.calls.at(-1)).toEqual(['turn']);
    expect(tracked.blocked).toHaveBeenCalledTimes(3);
  });

  it('sends nothing for a step no one chose to make there: under a newer build’s step, or read-only', () => {
    render({ reason: 'locked', kind: 'precrease' });
    render({ reason: 'read_only', kind: 'valley' });
    render(null);
    expect(tracked.blocked).not.toHaveBeenCalled();
  });

  it('sends nothing for a step no event names, as `fold step added` names none', () => {
    render({ reason: 'not_insertable', kind: 'cp-jump' });
    expect(tracked.blocked).not.toHaveBeenCalled();
  });
});
