/**
 * What the Fold session says of its sequence for a diagram's video: how the
 * paper lies in a state of it, and how folds of it take it from one to another
 * (`implementation-plans/fold-video-export.md`, part 7).
 */
import type { FoldSequenceDocument, FoldStep } from '../../fold/document/foldSequenceDocument';
import type { FoldEngineStateHandle } from '../../fold/engine/foldEnginePort';
import { foldCursorReady } from '../../fold/io/foldSessionWaits';
import { isCollapse } from '../../fold/sequence/foldCreaseCoverage';
import type { FoldSession, FoldStateCall } from '../../fold/session/foldSession';
import { foldVideoFolds, type FoldVideoFolds } from '../../fold/video/foldVideoPace';
import type { FoldVideoPatternState } from '../../fold/video/foldVideoPattern';
import { FoldVideoReadError, readFoldVideoState } from '../../fold/video/foldVideoSource';
import type { DiagramVideoStates } from './diagramVideoSteps';

/** A state of the sequence. */
export interface SequenceState extends FoldVideoPatternState {
  /** The step that folds to it; null for the sheet. */
  at: string | null;
}

/** What some steps of the sequence do to the paper. */
export interface SequenceFolds {
  folds: readonly FoldVideoFolds[];
  /** What they come to. */
  state: SequenceState;
  /** The states the collapses among them fold, in order. */
  collapsed: readonly FoldVideoPatternState[];
}

/** States go by the step of the sequence that folds to them, the sheet by null. */
export interface DiagramVideoSequence {
  /** The sheet's state and those that some steps fold to, once each has been tried: all but of those that do not fold. */
  landed: (steps: readonly string[]) => Promise<DiagramVideoStates>;
  /** Asks the engine about a state. Rejects where it has no answer. */
  ask: <T>(state: string | null, call: FoldStateCall<T>) => Promise<T>;
  /** What the engine that has a state now knows it by. Rejects as `ask` does. */
  handleOf: (state: string | null) => Promise<FoldEngineStateHandle>;
  /** How `folds` take the paper from `start` to a state. Rejects as `ask` does. */
  folded: (
    start: SequenceState,
    folds: readonly FoldStep[],
    to: string | null
  ) => Promise<SequenceFolds>;
  /** Whether it can be asked about other states once it had no answer for one. */
  goesOn: () => boolean;
  release: () => void;
}

/** Holds the session's engine until it is released. `sequence` is the one the session has. */
export function holdDiagramVideoSequence(
  session: FoldSession,
  sequence: FoldSequenceDocument
): DiagramVideoSequence {
  const release = session.retain();

  const goesOn = () => {
    const { live, error, sequence: shown } = session.store.getState();
    return live && error === null && shown === sequence;
  };

  /**
   * An engine that goes away takes its states with it, and the session lands
   * them again: that is waited for, and the question asked again, once.
   */
  const ask: DiagramVideoSequence['ask'] = async (state, call) => {
    for (let asked = 0; asked < 2; asked += 1) {
      await foldCursorReady(session, state, 'read');
      const answer = await session.withNode(state, call);
      if (answer.status === 'answered') return answer.value;
    }
    throw new FoldVideoReadError('unavailable');
  };

  return {
    ask,
    handleOf: async (id) => {
      const ready = await foldCursorReady(session, id, 'read');
      if (ready.status !== 'ready') throw new FoldVideoReadError('unavailable');
      return ready.state;
    },
    goesOn,
    release,
    landed: async (steps) => {
      const landed = new Map<string | null, string>();
      for (const id of [null, ...steps]) {
        if ((await foldCursorReady(session, id, 'read')).status !== 'ready') continue;
        const { sheet, nodes } = session.store.getState();
        const fingerprint = (id === null ? sheet : nodes.get(id))?.fingerprint;
        if (fingerprint) landed.set(id, fingerprint);
      }
      if (!goesOn()) throw new FoldVideoReadError('unavailable');
      return landed;
    },
    folded: async (start, folds, to) => {
      const played = folds.map(async ({ id, op }) =>
        foldVideoFolds(op, await ask(id, (engine, state) => engine.motion(state)))
      );
      const collapsed = folds.flatMap(({ op, parent }) =>
        isCollapse(op) ? [parent === start.at ? start : ask(parent, readFoldVideoState)] : []
      );
      const [made, state, before] = await Promise.all([
        Promise.all(played),
        ask(to, readFoldVideoState),
        Promise.all(collapsed),
      ]);
      return { folds: made, state: { at: to, ...state }, collapsed: before };
    },
  };
}
