/**
 * What the Diagram draws on each step, read into the video's studio the first
 * time it is asked for (`foldVideoMarksSource.ts`), and kept from then on.
 */
import { useCallback, useEffect, useState } from 'react';
import type { FoldVideoServices } from './foldVideoServices';
import { reportFoldVideoFailure } from './reportFoldVideoFailure';
import type { FoldVideoReadingBinding } from './useFoldVideoReading';

interface Progress {
  /** Whether each step has any, by its place in the script; null until every step has been asked. */
  marked: readonly boolean[] | null;
  /** They could not be read. */
  failed: boolean;
}

export interface FoldVideoMarksBinding extends Progress {
  retry: () => void;
}

const NOTHING_READ: Progress = { marked: null, failed: false };

export function useFoldVideoMarks(
  { status, session }: Pick<FoldVideoReadingBinding, 'status' | 'session'>,
  { readMarks }: Pick<FoldVideoServices, 'readMarks'>,
  wanted: boolean
): FoldVideoMarksBinding {
  const [{ marked, failed }, setProgress] = useState(NOTHING_READ);
  const asked = wanted && status === 'ready' && marked === null && !failed;

  useEffect(() => {
    if (!asked || !session.current) return;
    const { studio } = session.current;
    const controller = new AbortController();
    const { signal } = controller;
    const found: boolean[] = [];
    const settle = (next: Progress) => {
      if (!signal.aborted) setProgress(next);
    };
    readMarks({ studio, signal, onStep: (step, has) => void (found[step] = has) }).then(
      () => settle({ marked: found, failed: false }),
      (cause) => {
        if (signal.aborted) return;
        settle({ marked: null, failed: true });
        reportFoldVideoFailure('diagrams', cause);
      }
    );
    return () => controller.abort();
  }, [asked, readMarks, session]);

  const retry = useCallback(() => setProgress(NOTHING_READ), []);
  return { marked, failed: wanted && failed, retry };
}
