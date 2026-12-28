/**
 * The paper of a diagram's steps that are drawn from crease patterns, for its
 * video: how it lies in the picture of one, and what takes it on to the next
 * one's, as `diagram/recognise/` makes that out
 * (`implementation-plans/recognise-folds-between-patterns.md`).
 */
import type { FoldEngineStateHandle } from '../../fold/engine/foldEnginePort';
import type { FoldMotionLeg, FoldStill } from '../../fold/engine/foldEngineMotionWire';
import type { FoldView } from '../../fold/engine/foldEngineWire';
import type { FoldSessionWorker } from '../../fold/session/foldSession';
import { foldVideoFolds, type FoldVideoFolds } from '../../fold/video/foldVideoPace';
import type { FoldVideoPatternState } from '../../fold/video/foldVideoPattern';
import type { DiagramDocument } from '../document/diagramDocument';
import { changedCreases } from '../foldLines/changedCreases';
import { stepPatternOf } from '../foldLines/stepPattern';
import type { PictureOnPaper } from '../recognise/pictureOnPaper';
import { recognisedMoves, type RecognisedMove } from '../recognise/recognisedMoves';
import type { PatternStep } from '../recognise/stepPaper';
import type { RecognisedStep, StepRecogniser } from '../recognise/stepRecogniser';

/** The paper as the picture of a step shows it: the state that the step's crease pattern folds to. */
export interface DrawnState extends FoldVideoPatternState {
  at: PatternStep;
  /** The engine has it for as long as it is kept. */
  held: FoldEngineStateHandle;
  /** Where the picture lies on it. */
  picture: PictureOnPaper;
}

/** What takes the paper to where the next picture shows it. */
export interface RecognisedFolds {
  folds: readonly FoldVideoFolds[];
  state: DrawnState;
}

export interface DiagramVideoRecognised {
  /** Whether the paper of a step can go on to the picture of the next: not where their patterns are of two designs. */
  leadsTo: (step: PatternStep, next: PatternStep) => boolean;
  /** The paper of a step's picture, at rest; null where the engine cannot make that out. */
  still: (step: PatternStep) => Promise<{ state: DrawnState; opening: FoldStill } | null>;
  /**
   * What takes the paper from a state of the engine's to where the picture of
   * a step shows it, `last` being the step it is drawn in now, if it is one,
   * and `lying` how the diagram has it lying by then (`turnedView`). Null where
   * that cannot be made out, or it does not lead there.
   */
  folded: (
    from: FoldEngineStateHandle,
    last: PatternStep | null,
    step: PatternStep,
    lying: FoldView
  ) => Promise<RecognisedFolds | null>;
  /** What takes the paper from one state of the engine's to another, whatever was done to it; null where nothing the eye can follow does. */
  between: (
    from: FoldEngineStateHandle,
    to: FoldEngineStateHandle
  ) => Promise<FoldVideoFolds | null>;
  /** Lets go of every state but this one. */
  keepOnly: (state: DrawnState | null) => void;
}

export function diagramVideoRecognised(
  recogniser: StepRecogniser,
  assets: DiagramDocument['assets']
): DiagramVideoRecognised {
  /** Whether the pattern of one step grows out of the other's; null where one of them has none to compare. */
  const isOneDesign = (now: PatternStep, next: PatternStep) => {
    const [was, is] = [now, next].map(({ source }) => stepPatternOf(source, assets));
    return was && is ? changedCreases(was, is) !== null : null;
  };

  return {
    leadsTo: (step, next) => isOneDesign(step, next) !== false,
    still: async (step) => {
      const found = await recogniser.recognise(null, step);
      const opening =
        found && (await recogniser.ask([found.state], (engine) => engine.still(found.state.id)));
      return found && opening && { state: stateOf(step, found), opening };
    },
    folded: async (from, last, step, lying) => {
      // Told at a glance, where the engine can take long to fold a dense pattern.
      const isOne = last && isOneDesign(last, step);
      if (isOne === false) return null;
      const found = await recogniser.recognise(from, step, lying);
      if (!found) return null;
      const moves = recognisedMoves(from, found);
      const legs = await recogniser.ask(
        moves.flatMap((move) => [move.from, move.to]),
        (engine) => Promise.all(moves.map((move) => legsOf(engine, move)))
      );
      if (!legs) return null;
      // Paper that jumps for no known reason had better be the same paper.
      const jumps = found.done === 'unknown' && legs.flat().some(({ cut }) => cut);
      if (jumps && !isOne) return null;
      return {
        folds: moves.map(({ op }, k) => foldVideoFolds(op, legs[k]!)),
        state: stateOf(step, found),
      };
    },
    between: async (from, to) => {
      const leg = await recogniser.ask([from, to], (engine) =>
        engine.motionBetween(from.id, to.id)
      );
      return leg && !leg.cut ? foldVideoFolds(null, [leg]) : null;
    },
    keepOnly: (state) => recogniser.keepOnly(state ? [state.held] : []),
  };
}

const stateOf = (
  step: PatternStep,
  { state, scene, summary, picture }: RecognisedStep
): DrawnState => ({ at: step, held: state, scene, summary, picture });

/** A precrease goes there and back; anything else gets from the one state to the other. */
const legsOf = async (
  engine: FoldSessionWorker,
  { op, from, to }: RecognisedMove
): Promise<FoldMotionLeg[]> =>
  op?.kind === 'precrease' ? engine.motion(to.id) : [await engine.motionBetween(from.id, to.id)];
