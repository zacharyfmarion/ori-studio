/**
 * Reads the sequence on screen into a video's studio
 * (`implementation-plans/fold-video-export.md`): its steps, numbered and
 * worded as the strip has them, the crease pattern of each, how long it plays,
 * and how its paper moves, as the Fold engine works it out.
 *
 * Pure but for what it is handed: no React, no store, no worker of its own.
 */
import type { TFunction } from 'i18next';
import {
  foldStepLandsAtTurnView,
  foldStoredPaperStyle,
  type FoldStepNode,
} from '../document/foldSequenceDocument';
import { flatSceneOf, isPlacedFoldScene } from '../engine/foldEngineWire';
import type { FoldHandOffBlock } from '../io/foldLandedPath';
import { foldPathReady, type FoldPathReady } from '../io/foldSessionWaits';
import { isCollapse } from '../sequence/foldCreaseCoverage';
import { foldCardEye, foldPlacedSides, type FoldPlacedSides } from '../sequence/foldSeenSides';
import { foldEntrySentenceStep } from '../sequence/foldSentenceStep';
import { cursorIndex, foldPathEntries, type FoldPathEntry } from '../sequence/foldSequencePath';
import { foldStateFrame, type FoldStateFrame } from '../sequence/foldStateFrame';
import type { FoldSession, FoldStateCall } from '../session/foldSession';
import {
  FOLD_BLANK_SEQUENCE,
  FOLD_PENDING_NODE,
  type FoldSessionSnapshot,
} from '../session/foldSessionState';
import type { FoldSentenceStep } from '../stepSentence';
import type { FoldVideoReading, ReadFoldVideo } from './foldVideo';
import { foldVideoFolds, foldVideoPace } from './foldVideoPace';
import { foldVideoPatternOf, type FoldVideoPatternState } from './foldVideoPattern';
import { unlessStopped } from './unlessStopped';

export interface FoldVideoReaderOptions {
  session: FoldSession;
  t: TFunction;
  /** What a step says. The Diagram's words, which name no letters: handed in, since Fold does not import the Diagram. */
  sentence: (t: TFunction, step: FoldSentenceStep) => string;
}

/** The sequence could not be read to its end, and why, as Fold's other exports name it. */
export class FoldVideoReadError extends Error {
  constructor(readonly why: Extract<FoldHandOffBlock, 'path-broken' | 'unavailable'>) {
    super(`The sequence could not be read for a video: ${why}`);
    this.name = 'FoldVideoReadError';
  }
}

export function foldVideoReader({ session, t, sentence }: FoldVideoReaderOptions): ReadFoldVideo {
  return async ({ studio, signal, onOpen, onStep }) => {
    if (signal.aborted) return;
    const wait = unlessStopped(signal);
    const release = session.retain();
    try {
      const path = await wait(foldPathReady(session));
      if (path.status !== 'ready')
        throw new FoldVideoReadError(path.reason === 'no-state' ? 'path-broken' : 'unavailable');
      const snapshot = session.store.getState();
      const entries = entriesOf(snapshot);
      const ask = askAlong(session, path);

      const [opening, sheet] = await wait(
        ask(null, (engine, state) =>
          Promise.all([engine.still(state), readFoldVideoState(engine, state)])
        )
      );
      const motionOf = (step: number) => {
        const id = path.steps[step]?.id;
        if (id === undefined) return null;
        const asked = ask(id, (engine, state) =>
          Promise.all([engine.motion(state), readFoldVideoState(engine, state)])
        );
        // Should the reading end before its turn comes, nobody waits for it.
        asked.catch(() => undefined);
        return asked;
      };

      // The engine works on each step while the studio takes what came before it.
      let coming = motionOf(0);
      const reading = readingOf(snapshot, entries, path);
      const opened = wait(studio.open(reading.script)).then((draws) =>
        onOpen({ ...reading, draws })
      );
      opened.catch(() => undefined);

      let before = pictureOf(sheet, null);
      for (let step = 0; coming; step += 1) {
        const [legs, state] = await wait(coming);
        coming = motionOf(step + 1);
        const { op } = path.steps[step]!;
        const after = pictureOf(state, entries[step + 1]?.node);
        const words = foldEntrySentenceStep(entries, step + 1, {
          parent: before.frame,
          child: after.frame,
          placedParent: before.sides,
        });
        const played = foldVideoFolds(op, legs);
        await wait(
          studio.addStep(step, {
            ...(step === 0 && { opening }),
            legs: played.legs,
            words: sentence(t, words),
            pattern: foldVideoPatternOf(
              before.state,
              after.state,
              isCollapse(op) ? [before.state] : []
            ),
          })
        );
        onStep(step, { folds: played.folds, cut: legs.find((leg) => leg.cut)?.cut ?? null });
        before = after;
      }
      await opened;
    } catch (error) {
      if (!signal.aborted) throw error;
    } finally {
      release();
    }
  };
}

/** The sheet and the steps of the path, as the strip numbers them: a step of the video is one further on. */
function entriesOf(snapshot: FoldSessionSnapshot): readonly FoldPathEntry[] {
  const { sequence, activePath, sheet, nodes } = snapshot;
  return foldPathEntries(
    sequence ?? FOLD_BLANK_SEQUENCE,
    activePath,
    sheet,
    nodes,
    FOLD_PENDING_NODE
  );
}

function readingOf(
  { sequence, cursor }: FoldSessionSnapshot,
  entries: readonly FoldPathEntry[],
  path: FoldPathReady
): Omit<FoldVideoReading, 'draws'> {
  const index = cursorIndex(entries, cursor);
  return {
    script: {
      steps: path.steps.map(({ op }, step) => ({
        number: entries[step + 1]?.number ?? null,
        folds: foldVideoPace(op),
      })),
    },
    style: foldStoredPaperStyle(sequence),
    shown: index === 0 ? null : index - 1,
    posed: false,
  };
}

/**
 * Asks the engine about the states of a path, the sheet's for null. An engine
 * that goes away takes its states with it, and the session lands them again:
 * that is waited for, and the question asked again, once.
 */
function askAlong(session: FoldSession, landed: FoldPathReady) {
  const { sequence } = session.store.getState();
  let path = landed;
  let waited = false;
  return async function ask<T>(id: string | null, call: FoldStateCall<T>): Promise<T> {
    const state = id === null ? path.sheet : path.steps.find((step) => step.id === id)?.state;
    const answer = state && (await session.withState(state, call));
    if (answer?.status === 'answered') return answer.value;
    const again = waited ? null : await foldPathReady(session);
    waited = true;
    if (again?.status !== 'ready' || session.store.getState().sequence !== sequence)
      throw new FoldVideoReadError('unavailable');
    path = again;
    return ask(id, call);
  };
}

/** A state as a video's words and crease patterns are made from it. */
export const readFoldVideoState: FoldStateCall<FoldVideoPatternState> = async (engine, id) => {
  const [scene, summary] = await Promise.all([engine.scene(id), engine.summary(id)]);
  return { scene, summary };
};

/** What a step's words and its crease pattern read off the paper on either side of it. */
interface StatePicture {
  state: FoldVideoPatternState;
  /** Where flat paper lies on the screen; null for paper in 3D. */
  frame: FoldStateFrame | null;
  /** Which side of paper in 3D is seen, from where its card is drawn; null for flat paper. */
  sides: FoldPlacedSides | null;
}

function pictureOf(
  state: FoldVideoPatternState,
  landedBy: FoldStepNode | null | undefined
): StatePicture {
  const { scene } = state;
  const flat = flatSceneOf(scene);
  return {
    state,
    frame: flat && foldStateFrame(flat),
    sides: isPlacedFoldScene(scene)
      ? foldPlacedSides(scene, foldCardEye(foldStepLandsAtTurnView(landedBy)))
      : null,
  };
}
