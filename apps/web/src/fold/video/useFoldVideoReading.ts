/**
 * The shown sequence, read into a studio of the window's own
 * (`foldVideo.ts`): how far that has got, and a way to start over if it
 * failed. The studio lives as long as the window does.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { FoldVideoReading, FoldVideoStudio, FoldVideoStudioClient } from './foldVideo';
import type { FoldVideoServices } from './foldVideoServices';
import { reportFoldVideoFailure } from './reportFoldVideoFailure';

interface Progress {
  /** What the video is of; null until the studio has it. */
  reading: FoldVideoReading | null;
  /** How many of its steps are in. */
  stepsIn: number;
  /** The steps whose paper jumps, by their place in the script. */
  cuts: readonly number[];
  /** `ready` once every step is in: there are pictures to draw from then on. `undrawable`: never, here. */
  status: 'reading' | 'ready' | 'failed' | 'undrawable';
}

export interface FoldVideoReadingBinding extends Progress {
  /** The studio at work, and the signal that it has been ended. */
  session: RefObject<{ studio: FoldVideoStudio; signal: AbortSignal } | null>;
  retry: () => void;
}

const NOTHING_READ: Progress = { reading: null, stepsIn: 0, cuts: [], status: 'reading' };

export function useFoldVideoReading({
  startStudio,
  read,
}: Pick<FoldVideoServices, 'startStudio' | 'read'>): FoldVideoReadingBinding {
  const [progress, setProgress] = useState(NOTHING_READ);
  const [attempt, setAttempt] = useState(0);
  const session: FoldVideoReadingBinding['session'] = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const tell = (next: Partial<Progress>) => {
      if (!signal.aborted) setProgress((current) => ({ ...current, ...next }));
    };
    const failed = (cause: unknown) => {
      if (signal.aborted) return;
      tell({ status: 'failed' });
      reportFoldVideoFailure('read', cause);
    };

    let client: FoldVideoStudioClient;
    try {
      client = startStudio();
    } catch (cause) {
      failed(cause);
      return;
    }
    const { studio } = client;
    session.current = { studio, signal };
    let stepsIn = 0;
    let cuts: readonly number[] = [];
    read({
      studio,
      signal,
      onOpen: (reading) => {
        const { draws } = reading.means;
        tell({ reading, status: draws ? 'reading' : 'undrawable' });
        // Nobody will see how the paper moves, so there is no working it out.
        if (!draws) controller.abort();
      },
      onStep: (step, cut) => {
        stepsIn += 1;
        if (cut) cuts = [...cuts, step];
        tell({ stepsIn, cuts });
      },
    }).then(() => tell({ status: 'ready' }), failed);

    return () => {
      controller.abort();
      session.current = null;
      client.end();
    };
  }, [startStudio, read, attempt]);

  const retry = useCallback(() => {
    setProgress(NOTHING_READ);
    setAttempt((count) => count + 1);
  }, []);

  return { ...progress, session, retry };
}
