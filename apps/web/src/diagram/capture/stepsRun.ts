/**
 * A run over several steps' pictures (`implementation-plans/
 * diagram-batch-copy-view.md`, "The run"): a Refresh, or a view given to the
 * selected steps. One at a time, whatever each does; how far it is is the
 * store's (`diagramStepsRun`), so its progress and its Stop outlive the
 * selection and the pane it was started from.
 *
 * - **One undo entry.** What it records joins the entry it recorded first,
 *   while that is the newest. An edit the user makes meanwhile is an entry of
 *   its own, and what the run records after it, another.
 * - **What ends it:** any Stop; its diagram replaced; and an Undo of what it
 *   did, which going on would give back to the steps after.
 */
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { DiagramStepsRun } from '../../store/workspaceStore/diagramCapture';

/** What a run's captures land under, as a capture's request takes it. */
export interface StepsRunLanding {
  /** The undo entry's name. */
  readonly label: string;
  /** The entry the run recorded, to be joined while it is the newest; absent before it has one. */
  readonly joinEntry?: object;
  /** Whether the run still wants what a capture made: one part way as it ended lands nothing. */
  readonly current: () => boolean;
}

export interface StepsRun {
  /** Aborted once it is to do nothing more. */
  readonly signal: AbortSignal;
  /** Whether what it did is there to be told of: not undone, and in the diagram that is open. */
  stands: () => boolean;
  /**
   * Say how many steps it has left to do: of the total it began with, or, with
   * none said then, of the first number said here.
   */
  left: (steps: number) => void;
  /** The step it is capturing, whose fold its Stop ends too; null once that is over. */
  capturing: (stepId: string | null) => void;
  /** What the next thing it captures lands under. */
  landing: () => StepsRunLanding;
  /** Said right after it recorded something: the newest undo entry is its. */
  recorded: () => void;
  end: () => void;
}

/** Stops the run that is going; null with none. */
let stop: (() => void) | null = null;

/** Whether a run is going, which another waits for. */
export function stepsRunIsGoing(): boolean {
  return stop !== null;
}

/**
 * Stop the run that is going: no step after the one it is on, and that
 * step's fold stopped as any is. A capture the user started meanwhile — a
 * Pose verb, a link — is theirs, and goes on.
 */
export function stopStepsRun(): void {
  stop?.();
}

/**
 * Begin a run over `total` steps, 0 where that is not known yet, its undo
 * entry named `label`; null while another is going, or with no diagram.
 * Whoever began it ends it, whatever happens.
 */
export function beginStepsRun(
  kind: DiagramStepsRun['kind'],
  label: string,
  total: number
): StepsRun | null {
  const { getState, setState, subscribe } = useWorkspaceStore;
  if (stop || !getState().diagram) return null;
  const loadId = getState().diagramLoadId;
  const stopping = new AbortController();
  let folding: string | null = null;
  let entry: object | undefined;
  let undone = false;
  let of = total;
  const inItsDiagram = () => getState().diagramLoadId === loadId;

  /** Stop the fold it is on, at once or as it begins: a step's creases are chosen first, on an engine that may be starting. */
  const stopFolding = () => {
    const stepId = folding;
    if (stepId === null) return;
    folding = null;
    if (!getState().stopDiagramCapture(stepId)) folding = stepId;
  };
  const stopThis = () => {
    stopping.abort();
    stopFolding();
  };

  const unsubscribe = subscribe(({ diagramHistory: { past, future } }, before) => {
    // An Undo takes the newest entry off and leaves it to be redone; any edit leaves nothing to redo.
    if (entry && before.diagramHistory.past.at(-1) === entry && past.at(-1) !== entry)
      undone = future.length > 0;
    if (stopping.signal.aborted || undone || !inItsDiagram()) stopThis();
  });
  stop = stopThis;
  setState({ diagramStepsRun: { kind, total, done: 0 } });

  return {
    signal: stopping.signal,
    stands: () => !undone && inItsDiagram(),
    left: (steps) => {
      of = Math.max(of, steps);
      if (!stopping.signal.aborted)
        setState({ diagramStepsRun: { kind, total: of, done: of - steps } });
    },
    capturing: (stepId) => {
      folding = stepId;
    },
    landing: () => ({
      label,
      // With something undone since to redo, an entry of its own, which leaves nothing to redo, as any
      // edit does: joined, a Redo would bring back the diagram without what the run did meanwhile.
      ...(entry && getState().diagramHistory.future.length === 0 ? { joinEntry: entry } : {}),
      current: () => !stopping.signal.aborted,
    }),
    recorded: () => {
      const newest = getState().diagramHistory.past.at(-1);
      if (newest?.label === label) entry = newest;
    },
    end: () => {
      unsubscribe();
      stop = null;
      if (inItsDiagram()) setState({ diagramStepsRun: null });
    },
  };
}
