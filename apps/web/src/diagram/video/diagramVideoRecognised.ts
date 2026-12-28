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
import {
  foldVideoFolds,
  foldVideoUnmoved,
  type FoldVideoFolds,
} from '../../fold/video/foldVideoPace';
import type { FoldVideoPatternState } from '../../fold/video/foldVideoPattern';
import type { DiagramDocument } from '../document/diagramDocument';
import { isLaterStep } from '../foldLines/changedCreases';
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

/** The paper before a picture that the engine is to make out the way to. */
export interface BeforeDrawn {
  /** The step whose picture shows it; null where none does. */
  last: PatternStep | null;
  /** How the diagram has it lying by then (`turnedView`). */
  lying: FoldView;
  /**
   * It was folded on the way here, which is what the step is about: creases
   * that the picture adds come up then, and are not folded and unfolded.
   */
  folded: boolean;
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
   * a step shows it. Null where that cannot be made out, or it does not lead
   * there.
   */
  folded: (
    from: FoldEngineStateHandle,
    step: PatternStep,
    before: BeforeDrawn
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
    return was && is ? isLaterStep(was, is) : null;
  };

  const motionBetween = (from: FoldEngineStateHandle, to: FoldEngineStateHandle) =>
    recogniser.ask([from, to], (engine) => engine.motionBetween(from.id, to.id));

  return {
    leadsTo: (step, next) => isOneDesign(step, next) !== false,
    still: async (step) => {
      const found = await recogniser.recognise(null, step);
      const opening =
        found && (await recogniser.ask([found.state], (engine) => engine.still(found.state.id)));
      return found && opening && { state: stateOf(step, found), opening };
    },
    folded: async (from, step, { last, lying, folded }) => {
      // Told at a glance, where the engine can take long to fold a dense pattern.
      const isOne = last && isOneDesign(last, step);
      if (isOne === false) return null;
      const found = await recogniser.recognise(from, step, lying);
      if (!found) return null;
      const state = stateOf(step, found);
      if (found.done === 'nothing' && !found.start) return { folds: [], state };
      const moves = folded && found.done === 'creased' ? [] : recognisedMoves(from, found);
      if (moves.length === 0) {
        const leg = await motionBetween(found.start ?? from, found.state);
        return leg && { folds: [foldVideoUnmoved(leg)], state };
      }
      const legs = await recogniser.ask(
        moves.flatMap((move) => [move.from, move.to]),
        (engine) => Promise.all(moves.map((move) => legsOf(engine, move)))
      );
      if (!legs) return null;
      // Paper that jumps for no known reason had better be the same paper.
      const jumps = found.done === 'unknown' && legs.flat().some(({ cut }) => cut);
      if (jumps && !isOne) return null;
      return {
        folds: moves.map(({ fold }, k) => foldVideoFolds(fold && fold.op, legs[k]!)),
        state,
      };
    },
    between: async (from, to) => {
      const leg = await motionBetween(from, to);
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
async function legsOf(
  engine: FoldSessionWorker,
  { fold, from, to }: RecognisedMove
): Promise<FoldMotionLeg[]> {
  if (fold?.op.kind === 'precrease') return engine.motion(to.id);
  const leg = await engine.motionBetween(from.id, to.id);
  if (fold?.op.kind !== 'adjust-order') return [leg];
  // Nothing moves, so the engine finds nothing in the way. But the layers jump.
  const { paper } = await engine.still(to.id);
  return [{ ...leg, cut: 'order', paper }];
}
