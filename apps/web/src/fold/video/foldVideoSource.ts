/**
 * Reads the sequence on screen into a video's studio
 * (`implementation-plans/fold-video-export.md`): its steps, numbered and
 * worded as the strip has them, how long each plays, and how its paper moves,
 * as the Fold engine works it out.
 *
 * Pure but for what it is handed: no React, no store, no worker of its own.
 */
import type { TFunction } from 'i18next';
import { documentPaperStyleOf } from '../../lib/paper/documentPaperStyle';
import {
  foldStepLandsAtTurnView,
  foldStoredPaperStyle,
  type FoldStepNode,
} from '../document/foldSequenceDocument';
import { flatSceneOf, isPlacedFoldScene, type FoldStateScene } from '../engine/foldEngineWire';
import type { FoldHandOffBlock } from '../io/foldHandOffs';
import { foldPathReady, type FoldPathReady } from '../io/foldSessionWaits';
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
    const unlessStopped = waitUntil(signal);
    const release = session.retain();
    try {
      const path = await unlessStopped(foldPathReady(session));
      if (path.status !== 'ready')
        throw new FoldVideoReadError(path.reason === 'no-state' ? 'path-broken' : 'unavailable');
      const snapshot = session.store.getState();
      const entries = entriesOf(snapshot);
      const ask = askAlong(session, path);

      const [opening, sheet] = await unlessStopped(
        ask(null, (engine, state) => Promise.all([engine.still(state), engine.scene(state)]))
      );
      const motionOf = (step: number) => {
        const id = path.steps[step]?.id;
        if (id === undefined) return null;
        const asked = ask(id, (engine, state) =>
          Promise.all([engine.motion(state), engine.scene(state)])
        );
        // Should the reading end before its turn comes, nobody waits for it.
        asked.catch(() => undefined);
        return asked;
      };

      // The engine works on each step while the studio takes what came before it.
      let coming = motionOf(0);
      const script = scriptOf(snapshot, entries, path);
      const opened = unlessStopped(studio.open(script, opening)).then((draws) =>
        onOpen({ script, shown: shownOf(snapshot, entries), draws })
      );
      opened.catch(() => undefined);

      let before = pictureOf(sheet, null);
      for (let step = 0; coming; step += 1) {
        const [legs, scene] = await unlessStopped(coming);
        coming = motionOf(step + 1);
        const after = pictureOf(scene, entries[step + 1]?.node);
        const words = foldEntrySentenceStep(entries, step + 1, {
          parent: before.frame,
          child: after.frame,
          placedParent: before.sides,
        });
        const played = foldVideoFolds(path.steps[step]!.op, legs);
        const read = { legs: played.legs, words: sentence(t, words) };
        await unlessStopped(studio.addStep(step, read));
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

function scriptOf(
  { sequence }: FoldSessionSnapshot,
  entries: readonly FoldPathEntry[],
  path: FoldPathReady
): FoldVideoReading['script'] {
  return {
    style: documentPaperStyleOf(foldStoredPaperStyle(sequence)),
    steps: path.steps.map(({ op }, step) => ({
      number: entries[step + 1]?.number ?? null,
      folds: foldVideoPace(op),
    })),
  };
}

function shownOf(
  { cursor }: FoldSessionSnapshot,
  entries: readonly FoldPathEntry[]
): FoldVideoReading['shown'] {
  const index = cursorIndex(entries, cursor);
  return index === 0 ? null : index - 1;
}

/**
 * Waits for work, but only until `signal` aborts: whoever stops a reading ends
 * its studio too, and a call to a worker that was ended never comes back.
 */
function waitUntil(signal: AbortSignal): <T>(work: Promise<T>) => Promise<T> {
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('stopped')), { once: true });
  });
  stopped.catch(() => undefined);
  // First, so that work done already does not go on once it is stopped.
  return (work) => Promise.race([stopped, work]);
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

/** What a step's words read off the paper on either side of it. */
interface StatePicture {
  /** Where flat paper lies on the screen; null for paper in 3D. */
  frame: FoldStateFrame | null;
  /** Which side of paper in 3D is seen, from where its card is drawn; null for flat paper. */
  sides: FoldPlacedSides | null;
}

function pictureOf(scene: FoldStateScene, landedBy: FoldStepNode | null | undefined): StatePicture {
  const flat = flatSceneOf(scene);
  return {
    frame: flat && foldStateFrame(flat),
    sides: isPlacedFoldScene(scene)
      ? foldPlacedSides(scene, foldCardEye(foldStepLandsAtTurnView(landedBy)))
      : null,
  };
}
