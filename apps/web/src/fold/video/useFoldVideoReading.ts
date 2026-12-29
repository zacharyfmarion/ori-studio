/**
 * The shown sequence or the diagram, read into a studio of the window's own
 * (`foldVideo.ts`): how far that has got, and a way to start over if it
 * failed. The studio lives as long as the window does.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type {
  FoldVideoReading,
  FoldVideoStep,
  FoldVideoStepFound,
  FoldVideoStudio,
  FoldVideoStudioClient,
} from './foldVideo';
import type { FoldVideoServices } from './foldVideoServices';
import type { FoldVideoSource } from './foldVideoSettings';
import { reportFoldVideoFailure } from './reportFoldVideoFailure';

interface Progress {
  /** What the video is of; null until the studio has it. */
  reading: FoldVideoReading | null;
  /** What was learned of its steps, as far as they are in. */
  found: readonly FoldVideoStepFound[];
  /** `ready` once every step is in: there are pictures to draw from then on. `undrawable`: never, here. */
  status: 'reading' | 'ready' | 'failed' | 'undrawable';
}

export interface FoldVideoReadingBinding extends Omit<Progress, 'found'> {
  /** The script's steps, each with what was found of it once it is in. */
  steps: readonly FoldVideoStep[];
  /** How many of them are in. */
  stepsIn: number;
  /** The steps whose paper jumps, by their place in the script. */
  cuts: readonly number[];
  /** What was learned of each step that is in (`FoldVideoStepFound.recognised`), by the same. */
  recognised: readonly FoldVideoStepFound['recognised'][];
  /** The studio at work, and the signal that it has been ended. */
  session: RefObject<{ studio: FoldVideoStudio; signal: AbortSignal } | null>;
  retry: () => void;
}

const NOTHING_READ: Progress = { reading: null, found: [], status: 'reading' };

export function useFoldVideoReading(
  source: FoldVideoSource,
  { startStudio, read }: Pick<FoldVideoServices, 'startStudio' | 'read'>
): FoldVideoReadingBinding {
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
      reportFoldVideoFailure(source, 'read', cause);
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
    let found: readonly FoldVideoStepFound[] = [];
    read({
      studio,
      signal,
      onOpen: (reading) => {
        tell(reading.draws ? { reading } : { reading, status: 'undrawable' });
        // Nobody will see how the paper moves, so there is no working it out.
        if (!reading.draws) controller.abort();
      },
      onStep: (_step, learned) => {
        found = [...found, learned];
        tell({ found });
      },
    }).then(() => tell({ status: 'ready' }), failed);

    return () => {
      controller.abort();
      session.current = null;
      client.end();
    };
  }, [source, startStudio, read, attempt]);

  const retry = useCallback(() => {
    setProgress(NOTHING_READ);
    setAttempt((count) => count + 1);
  }, []);

  const { reading, found, status } = progress;
  const steps = useMemo(
    () =>
      (reading?.script.steps ?? []).map((step, k) => {
        const { folds = step.folds, apart } = found[k] ?? {};
        return { ...step, folds, ...(apart && { apart }) };
      }),
    [reading, found]
  );
  const cuts = useMemo(() => found.flatMap(({ cut }, step) => (cut ? [step] : [])), [found]);
  const recognised = useMemo(() => found.map((step) => step.recognised), [found]);
  return { reading, steps, stepsIn: found.length, cuts, recognised, status, session, retry };
}
