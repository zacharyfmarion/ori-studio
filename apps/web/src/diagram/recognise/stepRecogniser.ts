/**
 * Asks the Fold engine what the steps of a diagram did to the paper
 * (`implementation-plans/recognise-folds-between-patterns.md`): each step told
 * from the state the one before it was found to leave. The folds it answers
 * with are steps as a sequence has them, landed, so whatever is asked of one
 * of those can be asked of them: how the paper moves, its action, its scene.
 *
 * No React, no store: the engine and the steps' paper are handed in.
 */
import { isFoldEngineLoss, type FoldEngineStateHandle } from '../../fold/engine/foldEnginePort';
import type {
  FoldDrawnStep,
  FoldRecognised,
  FoldRecognisedFold,
} from '../../fold/engine/foldEngineRecogniseWire';
import type { FoldStateScene, FoldStateSummary, FoldView } from '../../fold/engine/foldEngineWire';
import type { FoldSessionRuntime, FoldSessionWorker } from '../../fold/session/foldSession';
import type { DiagramStep } from '../document/diagramDocument';
import { pictureOnPaper, type PictureOnPaper } from './pictureOnPaper';
import type { StepPaper } from './stepPaper';

/** One of the folds a step made: as {@link FoldRecognisedFold}, its state held. */
export interface RecognisedFold extends Omit<FoldRecognisedFold, 'state'> {
  state: FoldEngineStateHandle;
}

/** What a step did to the paper: as {@link FoldRecognised}, its states held. */
export interface RecognisedStep extends Pick<FoldRecognised, 'done'> {
  state: FoldEngineStateHandle;
  start: FoldEngineStateHandle | null;
  folds: readonly RecognisedFold[];
  /** The step's own paper, and where its picture lies on that. */
  scene: FoldStateScene;
  summary: FoldStateSummary;
  picture: PictureOnPaper;
}

export interface StepRecogniserOptions {
  runtime: FoldSessionRuntime;
  /** How the paper of a step lies, as its picture shows it; null where that is not known. */
  paperOf: (step: DiagramStep) => StepPaper | null;
}

export interface StepRecogniser {
  /**
   * What was done to the paper in `from` to make it a step's; for the first of
   * several steps, after null, only how that lies. `before` is how the diagram
   * has `from` lying by then (`turnedView`), if not as it is. Null where the
   * step's paper is not known, its pattern does not fold to what its picture
   * shows, or the engine stopped.
   */
  recognise: (
    from: FoldEngineStateHandle | null,
    step: DiagramStep,
    before?: FoldView | null
  ) => Promise<RecognisedStep | null>;
  /** Whether a step tells to make creases of its own (`foldLines/creasesToMake.ts`), which its paper is without. */
  tellsToCrease: (step: DiagramStep) => boolean;
  /** Its paper, `from`, once those are made: as {@link recognise}, null for a step that tells of none too. */
  creased: (from: FoldEngineStateHandle, step: DiagramStep) => Promise<RecognisedStep | null>;
  /** Asks the engine about these states; null once the engine that had them has stopped. */
  ask: <T>(
    states: readonly FoldEngineStateHandle[],
    call: (engine: FoldSessionWorker) => Promise<T>
  ) => Promise<T | null>;
  /** Lets go of every state it was answered with but these. */
  keepOnly: (states: readonly FoldEngineStateHandle[]) => void;
  /** Lets go of them all, and of the engine. */
  end: () => void;
}

/**
 * How often an engine may stop while steps are told before nobody asks it
 * about any more, this recogniser or one after it: it starts again each time,
 * but the Fold session that shares it bears with only so many.
 */
const MOST_STOPS = 2;
const stopsOf = new WeakMap<FoldSessionRuntime, number>();

/** Holds the engine until it is ended. */
export function createStepRecogniser({ runtime, paperOf }: StepRecogniserOptions): StepRecogniser {
  runtime.retain();
  let ended = false;
  let held: FoldEngineStateHandle[] = [];
  const stops = () => stopsOf.get(runtime) ?? 0;
  const unlisten = runtime.onLost((reason) => {
    held = [];
    if (reason === 'crashed') stopsOf.set(runtime, stops() + 1);
  });

  const isCurrent = ({ generation }: FoldEngineStateHandle) => generation === runtime.generation();

  const ask: StepRecogniser['ask'] = async (states, call) => {
    if (ended || stops() >= MOST_STOPS || !states.every(isCurrent)) return null;
    try {
      return await runtime.ask(call);
    } catch (error) {
      if (isFoldEngineLoss(error)) return null;
      throw error;
    }
  };

  const keepOnly: StepRecogniser['keepOnly'] = (states) => {
    const ids = held.filter((state) => isCurrent(state) && !states.includes(state));
    held = held.filter((state) => states.includes(state));
    // Nothing waits for it: should it fail, that engine is on its way out.
    if (ids.length > 0) runtime.source.release(ids.map(({ id }) => id)).catch(() => undefined);
  };

  const recognise = async (
    from: FoldEngineStateHandle | null,
    paper: StepPaper,
    drawn: FoldDrawnStep,
    before: FoldView | null
  ): Promise<RecognisedStep | null> => {
    const generation = runtime.generation();
    const answer = await ask(from ? [from] : [], (engine) =>
      engine.recognise(from && from.id, drawn, before)
    );
    if (answer?.status !== 'ok') return null;
    const handle = (id: number): FoldEngineStateHandle => ({ generation, id });
    const state = handle(answer.state);
    const start = answer.start === null ? null : handle(answer.start);
    const folds = answer.folds.map((fold) => ({ ...fold, state: handle(fold.state) }));
    held.push(state, ...(start ? [start] : []), ...folds.map((fold) => fold.state));
    // It was ended meanwhile, but the engine goes on for others.
    if (ended) keepOnly([]);
    const seen = await ask([state], (engine) =>
      Promise.all([engine.scene(state.id), engine.summary(state.id)])
    );
    if (!seen) return null;
    const [scene, summary] = seen;
    const picture = pictureOnPaper(paper, answer.laid, scene);
    return picture && { state, start, done: answer.done, folds, scene, summary, picture };
  };

  return {
    recognise: async (from, step, before = null) => {
      const paper = paperOf(step);
      return paper && recognise(from, paper, paper.drawn, before);
    },
    tellsToCrease: (step) => Boolean(paperOf(step)?.creased),
    creased: async (from, step) => {
      const paper = paperOf(step);
      return paper?.creased ? recognise(from, paper, paper.creased, null) : null;
    },
    ask,
    keepOnly,
    end: () => {
      if (ended) return;
      ended = true;
      keepOnly([]);
      unlisten();
      runtime.release();
    },
  };
}
