/**
 * What the Fold engine says of the paper in a diagram's video: how it lies
 * where a picture shows it, and what takes it from there to where the next one
 * does (`implementation-plans/fold-video-export.md`, part 7). Of a state of the
 * sequence the Fold session knows, of any other picture the recogniser.
 */
import type { FoldMotionLeg, FoldStill } from '../../fold/engine/foldEngineMotionWire';
import type { FoldView } from '../../fold/engine/foldEngineWire';
import { foldVideoRun, type FoldVideoFolds } from '../../fold/video/foldVideoPace';
import type { FoldVideoPatternState } from '../../fold/video/foldVideoPattern';
import { readFoldVideoState } from '../../fold/video/foldVideoSource';
import type { BeforeDrawn, DiagramVideoRecognised, DrawnState } from './diagramVideoRecognised';
import type { DiagramVideoSequence, SequenceState } from './diagramVideoSequence';
import { isDrawn, type DiagramVideoPaper, type DiagramVideoPlace } from './diagramVideoSteps';

export type DiagramVideoState = SequenceState | DrawnState;

export const isDrawnState = (state: DiagramVideoState): state is DrawnState => isDrawn(state.at);

/** What a step plays. None of it only turns the model: the poses of a diagram's steps do that. */
export interface DiagramVideoMotion extends FoldVideoFolds {
  /** What the folds of the sequence among it come to; where it starts, if there are none. */
  state: DiagramVideoState;
  /** The states the collapses among those fold, in order. */
  collapsed: readonly FoldVideoPatternState[];
  /** Where all of it leaves the paper: short of where the step was to take it, if there is no telling how it got there. */
  left: DiagramVideoState;
}

export interface DiagramVideoEngine {
  /**
   * Whether a step may have its paper moved, as far as there is telling without
   * the engine: not from a picture of a crease pattern to one of another
   * design's, or to none, unless it tells to make creases.
   */
  goesOn: (paper: DiagramVideoPaper) => boolean;
  /** The paper in some place, at rest. Null where the engine has no answer, and could go on to others. */
  still: (
    place: DiagramVideoPlace
  ) => Promise<{ state: DiagramVideoState; opening: FoldStill } | null>;
  /**
   * How a step's paper is moved from `start`. `lyingAfter` says how the diagram
   * has it lying by the next picture, once some legs have moved it. Null as for
   * `still`.
   */
  motion: (
    paper: DiagramVideoPaper,
    start: DiagramVideoState,
    lyingAfter: (legs: readonly FoldMotionLeg[]) => FoldView
  ) => Promise<DiagramVideoMotion | null>;
}

export interface DiagramVideoEngineParts {
  /** Null where no step has paper of the sequence, as `recognised` is where none has any other. */
  sequence: DiagramVideoSequence | null;
  recognised: DiagramVideoRecognised | null;
  /** Hears of what the engine had no answer to. */
  onUnanswered: (cause: unknown) => void;
}

/** Every call rejects once the sequence's engine has given up. */
export function diagramVideoEngine({
  sequence,
  recognised,
  onUnanswered,
}: DiagramVideoEngineParts): DiagramVideoEngine {
  const answered = async <T>(asking: Promise<T>): Promise<T | null> => {
    try {
      return await asking;
    } catch (cause) {
      if (sequence && !sequence.goesOn()) throw cause;
      onUnanswered(cause);
      return null;
    }
  };

  /** `state`, the only one the recogniser is to hold on to. */
  const kept = <State extends DiagramVideoState>(state: State): State => {
    recognised?.keepOnly(isDrawnState(state) ? state : null);
    return state;
  };

  const stillOf = async (place: DiagramVideoPlace) => {
    if (isDrawn(place)) return recognised!.still(place);
    const [state, opening] = await sequence!.ask(place, (engine, id) =>
      Promise.all([readFoldVideoState(engine, id), engine.still(id)])
    );
    return { state: { at: place, ...state }, opening };
  };

  /** What the sequence says of a step's way: nothing, if that starts or ends outside it. */
  const toldFolds = async ({ to, folds }: DiagramVideoPaper, start: DiagramVideoState) =>
    isDrawnState(start) || isDrawn(to)
      ? { folds: [], state: start, collapsed: [] }
      : sequence!.folded(start, folds, to);

  /** What takes the paper on to a place the sequence says nothing of. */
  const foldsTo = async (
    place: DiagramVideoPlace,
    from: DiagramVideoState,
    before: Pick<BeforeDrawn, 'lying' | 'folded'>
  ): Promise<{ folds: readonly FoldVideoFolds[]; state: DiagramVideoState } | null> => {
    if (isDrawn(place)) {
      return isDrawnState(from)
        ? recognised!.folded(from.held, place, { last: from.at, ...before })
        : recognised!.folded(await sequence!.handleOf(from.at), place, { last: null, ...before });
    }
    if (!isDrawnState(from)) return null;
    const folds = await recognised!.between(from, await sequence!.handleOf(place));
    if (!folds) return null;
    return { folds, state: { at: place, ...(await sequence!.ask(place, readFoldVideoState)) } };
  };

  /** What is done to the paper where nothing takes it on to a next picture. */
  const foldsAlone = async (from: DiagramVideoState) =>
    isDrawnState(from) ? recognised!.creased(from) : null;

  return {
    goesOn: ({ from, then }) => {
      if (!isDrawn(from)) return true;
      const leadsOn = then !== undefined && (!isDrawn(then) || recognised!.leadsTo(from, then));
      return leadsOn || recognised!.tellsToCrease(from);
    },
    still: async (place) => {
      const still = await answered(stillOf(place));
      if (still) kept(still.state);
      return still;
    },
    motion: async (paper, start, lyingAfter) => {
      const told = await answered(toldFolds(paper, start));
      if (!told) return null;
      const { state, collapsed } = told;
      const folds = told.folds.map(withoutTurns);
      const legs = folds.flatMap((each) => each.legs);
      const before = { lying: lyingAfter(legs), folded: legs.length > 0 };
      const on =
        (paper.then === undefined ? null : await answered(foldsTo(paper.then, state, before))) ??
        (await answered(foldsAlone(state)));
      const further = (on?.folds ?? []).map(withoutTurns);
      return {
        ...foldVideoRun([...folds, ...further]),
        state,
        collapsed,
        left: kept(on?.state ?? state),
      };
    },
  };
}

function withoutTurns({ legs, folds }: FoldVideoFolds): FoldVideoFolds {
  return {
    legs: legs.filter(({ paper }) => paper),
    folds: folds.filter((_, k) => legs[k]!.paper),
  };
}
