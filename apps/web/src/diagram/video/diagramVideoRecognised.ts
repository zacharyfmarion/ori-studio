/**
 * The paper of a diagram's steps that are drawn from crease patterns, for its
 * video: how it lies in the picture of one, and what takes it on to the next
 * one's, as `diagram/recognise/` makes that out
 * (`implementation-plans/recognise-folds-between-patterns.md`).
 *
 * The creases that a step tells to make are left out of the paper it starts
 * with, whatever its picture shows. The step makes them, and what else it does
 * is told from the paper that has them. Where that is all, they are seen being
 * folded; where paper moves, it starts without them and lands with them.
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
  /** The step whose picture shows it, which first makes what creases it tells to make; null where none does. */
  last: PatternStep | null;
  /** How the diagram has it lying by then (`turnedView`). */
  lying: FoldView;
  /**
   * It was folded on the way here, which is what the step is about: creases
   * that the picture adds come up then, and are not folded and unfolded.
   */
  folded: boolean;
}

/** What takes the paper to where a picture shows it. */
export interface RecognisedFolds {
  folds: readonly FoldVideoFolds[];
  state: DrawnState;
}

export interface DiagramVideoRecognised {
  /** Whether a step tells to make creases, which is something to see whatever comes next. */
  tellsToCrease: (step: PatternStep) => boolean;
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
  /** What makes the creases that the step of a picture tells to make, and nothing else; null where it tells of none, or they cannot be made out. */
  creased: (state: DrawnState) => Promise<RecognisedFolds | null>;
  /**
   * What takes the paper from where a picture shows it to a state of the
   * sequence's, whatever was done to it; null where nothing the eye can follow
   * does.
   */
  between: (
    from: DrawnState,
    to: FoldEngineStateHandle
  ) => Promise<readonly FoldVideoFolds[] | null>;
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

  /** What takes the paper to where a step was found to have it; `isOne` where that is known to be the same paper. */
  const playedTo = async (
    from: FoldEngineStateHandle,
    step: PatternStep,
    found: RecognisedStep,
    { folded, isOne }: Pick<BeforeDrawn, 'folded'> & { isOne: boolean }
  ): Promise<RecognisedFolds | null> => {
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
  };

  /** What makes the creases that a step tells to make, `own` being its paper with them. */
  const making = (from: FoldEngineStateHandle, step: PatternStep, own: RecognisedStep) =>
    playedTo(from, step, own, { folded: false, isOne: true });

  return {
    tellsToCrease: recogniser.tellsToCrease,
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
      const own = last && (await recogniser.creased(from, last));
      const creased = own?.state ?? from;
      const found = await recogniser.recognise(creased, step, lying);
      if (!found) return null;
      const how = { folded, isOne: isOne === true };
      if (!isFoldedAsBefore(found)) return playedTo(own?.start ?? from, step, found, how);
      const made = own && (await making(from, last, own));
      const on = await playedTo(creased, step, found, how);
      if (!on || (own && !made)) return null;
      return { ...on, folds: [...(made?.folds ?? []), ...on.folds] };
    },
    creased: async ({ at, held }) => {
      const own = await recogniser.creased(held, at);
      return own && making(held, at, own);
    },
    between: async ({ at, held }, to) => {
      const leg = await motionBetween(held, to);
      if (!leg || leg.cut) return null;
      if (isMoved(leg)) return [foldVideoFolds(null, [leg])];
      // Only creases tell the two apart: the step makes its own, and the others come up.
      const own = await recogniser.creased(held, at);
      const made = own && (await making(held, at, own));
      const others = made && (await motionBetween(made.state.held, to));
      return [...(made?.folds ?? []), foldVideoUnmoved(others ?? leg)];
    },
    keepOnly: (state) => recogniser.keepOnly(state ? [state.held] : []),
  };
}

const stateOf = (
  step: PatternStep,
  { state, scene, summary, picture }: RecognisedStep
): DrawnState => ({ at: step, held: state, scene, summary, picture });

/** Whether a step only did something to the creases, if anything. */
const isFoldedAsBefore = ({ done }: RecognisedStep) => done === 'nothing' || done === 'creased';

/** The least a panel leans on its way, in radians, for the eye to see it move. */
const LEAST_LEAN = 0.001;

/** Whether some of the paper moves, rather than all of it lying still with other creases. */
const isMoved = ({ paper }: FoldMotionLeg) => paper !== null && paper.goal_lean[0]! > LEAST_LEAN;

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
