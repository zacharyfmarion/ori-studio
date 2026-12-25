/**
 * What the Diagram draws of each step, read into the video's studio once it is
 * asked for (`foldVideoDrawingsSource.ts`), and again for another style.
 */
import { useCallback, useEffect, useState } from 'react';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { FoldVideoServices } from './foldVideoServices';
import { reportFoldVideoFailure } from './reportFoldVideoFailure';
import type { FoldVideoReadingBinding } from './useFoldVideoReading';

/** The drawings a video needs. */
interface FoldVideoDrawingsWanted {
  /** Whether it shows every step's; if not, those of steps with no other paper. Null for a video that needs none. */
  all: boolean | null;
  style: PaperStyle;
}

/** The drawings the studio has. */
interface Read {
  all: boolean;
  style: PaperStyle;
  /** Whether each step has marks, by its place in the script. */
  marked: readonly boolean[];
}

export interface FoldVideoDrawingsBinding {
  /** Whether each step has marks, by its place in the script; null until every step has been asked for its own. */
  marked: readonly boolean[] | null;
  /** The drawings the video needs are not there: on their way, or they could not be read. */
  missing: 'coming' | 'failed' | null;
  retry: () => void;
}

export function useFoldVideoDrawings(
  { status, session }: Pick<FoldVideoReadingBinding, 'status' | 'session'>,
  { readDrawings }: Pick<FoldVideoServices, 'readDrawings'>,
  { all, style }: FoldVideoDrawingsWanted
): FoldVideoDrawingsBinding {
  const [read, setRead] = useState<Read | null>(null);
  const [failed, setFailed] = useState(false);
  const there = all === null || (read?.style === style && (read.all || !all));
  const asks = !there && !failed && status === 'ready';

  useEffect(() => {
    if (!asks || all === null || !session.current) return;
    const { studio } = session.current;
    const controller = new AbortController();
    const { signal } = controller;
    const marked: boolean[] = [];
    const onStep = (step: number, has: boolean) => void (marked[step] = has);
    readDrawings({ studio, signal, style, all, onStep }).then(
      () => {
        if (!signal.aborted) setRead({ all, style, marked });
      },
      (cause) => {
        if (signal.aborted) return;
        setFailed(true);
        reportFoldVideoFailure('diagrams', cause);
      }
    );
    return () => controller.abort();
  }, [asks, all, style, readDrawings, session]);

  const retry = useCallback(() => {
    setRead(null);
    setFailed(false);
  }, []);
  return {
    marked: read?.all ? read.marked : null,
    missing: there ? null : failed ? 'failed' : 'coming',
    retry,
  };
}
