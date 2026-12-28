import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { createDiagram, stepById, type DiagramCpSource } from '../document/diagramDocument';
import { cpStep, scenePicture } from '../document/diagramSteps.fixtures';
import { beginStepsRun, stepsRunIsGoing, stopStepsRun, type StepsRun } from './stepsRun';

const state = () => useWorkspaceStore.getState();
const LABEL = 'Apply view';

function install(...ids: string[]) {
  const empty = createDiagram({ newId: () => 'diagram-1' });
  state().installDiagram({
    document: { ...empty, steps: ids.map((id) => cpStep(id)) },
    readOnly: false,
    raw: {},
  });
}

/** The labels of what can be undone, oldest first. */
const undoable = () => state().diagramHistory.past.map((entry) => entry.label);
const pictureOf = (id: string) => stepById(state().diagram!, id)!.picture?.key;

let run: StepsRun | null = null;
const begin = (total = 0) => {
  run = beginStepsRun('view', LABEL, total);
  return run!;
};

/** The run gives a step a picture, into its entry while that is the newest, as a capture lands one (`commitStepCapture`). */
function give(id: string, picture = `${id} turned`) {
  const { label, joinEntry } = run!.landing();
  const source = stepById(state().diagram!, id)!.source as DiagramCpSource;
  const { diagramHistory } = state();
  state().setDiagramStepPictures(
    new Map([[id, { source, picture: scenePicture(picture) }]]),
    label
  );
  if (joinEntry !== undefined && diagramHistory.past.at(-1) === joinEntry)
    useWorkspaceStore.setState({ diagramHistory });
  run!.recorded();
}

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  install('a', 'b', 'c');
});
afterEach(() => {
  run?.end();
  run = null;
  vi.restoreAllMocks();
});

describe('a run over several steps', () => {
  it('goes one at a time, and shows how far it is until it ends', () => {
    expect(stepsRunIsGoing()).toBe(false);
    const first = begin(3);
    expect(state().diagramStepsRun).toEqual({ kind: 'view', total: 3, done: 0 });
    expect(beginStepsRun('refresh', 'Refresh pictures', 1)).toBeNull();
    first.left(1);
    expect(state().diagramStepsRun).toEqual({ kind: 'view', total: 3, done: 2 });
    first.end();
    expect(state().diagramStepsRun).toBeNull();
    expect(stepsRunIsGoing()).toBe(false);
    expect(begin()).not.toBeNull();
  });

  it('counts to the total it began with, or the first number it is told', () => {
    // One of the three needed nothing: it is done with, and the total stays.
    const known = begin(3);
    known.left(2);
    expect(state().diagramStepsRun).toEqual({ kind: 'view', total: 3, done: 1 });
    known.end();
    const unknown = begin();
    expect(state().diagramStepsRun).toEqual({ kind: 'view', total: 0, done: 0 });
    unknown.left(2);
    expect(state().diagramStepsRun).toEqual({ kind: 'view', total: 2, done: 0 });
    unknown.left(1);
    expect(state().diagramStepsRun).toEqual({ kind: 'view', total: 2, done: 1 });
  });

  it('begins on nothing with no diagram', () => {
    state().installDiagram(null);
    expect(beginStepsRun('view', LABEL, 0)).toBeNull();
    expect(stepsRunIsGoing()).toBe(false);
  });

  it('records one undo entry, and another after an edit of the user’s', () => {
    begin();
    expect(run!.landing()).toMatchObject({ label: LABEL });
    expect(run!.landing().joinEntry).toBeUndefined();
    give('a');
    give('b');
    expect(undoable()).toEqual([LABEL]);
    state().setDiagramTitle('Cardinal');
    const [, titled] = undoable();
    give('c');
    give('a', 'a turned again');
    expect(undoable()).toEqual([LABEL, titled, LABEL]);
    // One Undo takes back what it did since, and no more.
    state().undoDiagram();
    expect([pictureOf('a'), pictureOf('b')]).toEqual(['a turned', 'b turned']);
    expect(pictureOf('c')).not.toBe('c turned');
  });

  it('joins nothing while something undone can be redone, which a Redo would bring back without it', () => {
    begin();
    give('a');
    state().setDiagramTitle('Cardinal');
    state().undoDiagram();
    expect(run!.stands()).toBe(true);
    expect(run!.landing().joinEntry).toBeUndefined();
    give('b');
    expect(state().diagramHistory.future).toHaveLength(0);
    expect(undoable()).toEqual([LABEL, LABEL]);
  });

  it('is ended by an Undo of what it did, and by no other', () => {
    state().setDiagramTitle('Cardinal');
    begin();
    // Before it has done anything, the user takes back an edit of their own.
    state().undoDiagram();
    expect(run!.signal.aborted).toBe(false);
    give('a');
    give('b');
    state().undoDiagram();
    expect(run!.stands()).toBe(false);
    expect(run!.signal.aborted).toBe(true);
    expect(run!.landing().current()).toBe(false);
    expect(pictureOf('a')).not.toBe('a turned');
    // And shows nothing more.
    run!.left(0);
    expect(state().diagramStepsRun).toEqual({ kind: 'view', total: 0, done: 0 });
  });

  it('is not undone by an older entry trimmed away', () => {
    begin();
    give('a');
    useWorkspaceStore.setState((now) => ({
      diagramHistory: { past: now.diagramHistory.past.slice(1), future: [] },
    }));
    expect(run!.stands()).toBe(true);
    expect(run!.signal.aborted).toBe(false);
  });

  it('is ended by another diagram taking the place of its own, where it shows nothing', () => {
    const mine = begin(3);
    give('a');
    install('x');
    expect(mine.signal.aborted).toBe(true);
    expect(mine.stands()).toBe(false);
    mine.left(1);
    expect(state().diagramStepsRun).toBeNull();
    // Another run may be shown there before this one has ended.
    const shown = { kind: 'refresh', total: 1, done: 0 } as const;
    useWorkspaceStore.setState({ diagramStepsRun: shown });
    mine.end();
    expect(state().diagramStepsRun).toBe(shown);
  });
});

describe('its Stop', () => {
  /** Whether a Stop reaches the fold of a step's capture: not before the fold has begun. */
  const folding = (...begun: string[]) => {
    const stopDiagramCapture = vi.fn((stepId: string) => begun.includes(stepId));
    useWorkspaceStore.setState({ stopDiagramCapture });
    return { stopDiagramCapture, begun };
  };

  it('does nothing with none going', () => {
    expect(() => stopStepsRun()).not.toThrow();
  });

  it('ends it, with the fold it is on and no other', () => {
    const { stopDiagramCapture } = folding('a', 'b');
    begin(2);
    run!.capturing('a');
    stopStepsRun();
    expect(run!.signal.aborted).toBe(true);
    expect(run!.stands()).toBe(true);
    // Reached, it is not asked again as the store goes on changing.
    state().setDiagramTitle('Cardinal');
    expect(stopDiagramCapture.mock.calls).toEqual([['a']]);
  });

  it('stops no fold once the step’s capture is over', () => {
    const { stopDiagramCapture } = folding('a');
    begin(2);
    run!.capturing('a');
    run!.capturing(null);
    stopStepsRun();
    expect(stopDiagramCapture).not.toHaveBeenCalled();
  });

  it('reaches a fold that begins after it: a capture chooses its creases first', () => {
    const { stopDiagramCapture, begun } = folding();
    begin(1);
    run!.capturing('a');
    stopStepsRun();
    expect(stopDiagramCapture.mock.results.at(-1)?.value).toBe(false);
    begun.push('a');
    // The fold beginning is a change of the store's.
    useWorkspaceStore.setState({ diagramCaptures: { a: { runId: 1 } } });
    expect(stopDiagramCapture.mock.results.at(-1)?.value).toBe(true);
    const asked = stopDiagramCapture.mock.calls.length;
    useWorkspaceStore.setState({ diagramCaptures: {} });
    expect(stopDiagramCapture).toHaveBeenCalledTimes(asked);
  });
});
