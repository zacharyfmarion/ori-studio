/**
 * What the Fold engine says of the paper in a diagram's video: how it lies in a
 * state of the sequence, and how the folds of a step take it from one to
 * another (`implementation-plans/fold-video-export.md`, part 7).
 */
import type { FoldOp, FoldSequenceDocument } from '../../fold/document/foldSequenceDocument';
import type { FoldStill } from '../../fold/engine/foldEngineMotionWire';
import { foldCursorReady } from '../../fold/io/foldSessionWaits';
import type { FoldSession, FoldStateCall } from '../../fold/session/foldSession';
import { foldVideoFolds, foldVideoRun, type FoldVideoFolds } from '../../fold/video/foldVideoPace';
import type { FoldVideoPatternState } from '../../fold/video/foldVideoPattern';
import { FoldVideoReadError, readFoldVideoState } from '../../fold/video/foldVideoSource';
import type { DiagramVideoPaper } from './diagramVideoSteps';

/** The folds of a step, and the state they come to. None that only turn the model: the poses of a diagram's steps do that. */
export interface DiagramVideoMotion extends FoldVideoFolds {
  ops: readonly FoldOp[];
  state: FoldVideoPatternState;
}

/** States go by the step of the sequence that folds to them, the sheet by null. */
export interface DiagramVideoEngine {
  /** Which of some steps of the sequence fold, once each has been tried. */
  folded: (steps: readonly string[]) => Promise<ReadonlySet<string>>;
  /** A state, and its paper at rest. Null where the engine has no answer, and could go on to others. */
  still: (
    state: string | null
  ) => Promise<{ state: FoldVideoPatternState; opening: FoldStill } | null>;
  /** How a step's paper is folded. Null as for `still`. */
  motion: (paper: DiagramVideoPaper) => Promise<DiagramVideoMotion | null>;
  release: () => void;
}

/**
 * Holds the session's engine until it is released. `sequence` is the one the
 * session has. Every call rejects once the engine has given up; `onUnanswered`
 * hears of what it had no answer to.
 */
export function holdDiagramVideoEngine(
  session: FoldSession,
  sequence: FoldSequenceDocument,
  onUnanswered: (cause: unknown) => void
): DiagramVideoEngine {
  const release = session.retain();

  const goesOn = () => {
    const { live, error, sequence: shown } = session.store.getState();
    return live && error === null && shown === sequence;
  };

  /**
   * An engine that goes away takes its states with it, and the session lands
   * them again: that is waited for, and the question asked again, once.
   */
  const ask = async <T>(state: string | null, call: FoldStateCall<T>): Promise<T> => {
    for (let asked = 0; asked < 2; asked += 1) {
      await foldCursorReady(session, state, 'read');
      const answer = await session.withNode(state, call);
      if (answer.status === 'answered') return answer.value;
    }
    throw new FoldVideoReadError('unavailable');
  };

  const answered = async <T>(asking: Promise<T>): Promise<T | null> => {
    try {
      return await asking;
    } catch (cause) {
      if (!goesOn()) throw cause;
      onUnanswered(cause);
      return null;
    }
  };

  const motionOf = async ({ to, folds }: DiagramVideoPaper): Promise<DiagramVideoMotion> => {
    const played = folds.map(async ({ id, op }) => {
      const legs = await ask(id, (engine, state) => engine.motion(state));
      return withoutTurns(foldVideoFolds(op, legs));
    });
    const [made, state] = await Promise.all([Promise.all(played), ask(to, readFoldVideoState)]);
    return { ...foldVideoRun(made), ops: folds.map(({ op }) => op), state };
  };

  return {
    folded: async (steps) => {
      const folded = new Set<string>();
      for (const id of steps)
        if ((await foldCursorReady(session, id, 'read')).status === 'ready') folded.add(id);
      if (!goesOn()) throw new FoldVideoReadError('unavailable');
      return folded;
    },
    still: (state) => answered(ask(state, readStill)),
    motion: (paper) => answered(motionOf(paper)),
    release,
  };
}

const readStill: FoldStateCall<{ state: FoldVideoPatternState; opening: FoldStill }> = async (
  engine,
  id
) => {
  const [state, opening] = await Promise.all([readFoldVideoState(engine, id), engine.still(id)]);
  return { state, opening };
};

function withoutTurns({ legs, folds }: FoldVideoFolds): FoldVideoFolds {
  return {
    legs: legs.filter(({ paper }) => paper),
    folds: folds.filter((_, k) => legs[k]!.paper),
  };
}
