/**
 * What the Diagram draws of each step, read into the video's studio once it is
 * asked for (`foldVideoDrawingsSource.ts`), and again for another style.
 */
import { useCallback, useEffect, useState } from 'react';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { FoldVideoServices } from './foldVideoServices';
import type { FoldVideoSource } from './foldVideoSettings';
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
  /** Null once some of them may have made way for another style's. */
  style: PaperStyle | null;
  /** Whether each step has marks, by its place in the script. */
  marked: readonly boolean[];
}

export interface FoldVideoDrawingsBinding {
  /** Whether each step has marks, by its place in the script; null until every step has been asked for its own. */
  marked: readonly boolean[] | null;
  /** The drawings the video needs are not there: on their way, or they could not be read. */
  missing: 'coming' | 'failed' | null;
  /** They are there in some style, if not yet in the one asked for: there is a video to go on with. */
  drawn: boolean;
  /** Ask again for the ones that could not be read. */
  retry: () => void;
  /** Another studio takes over, with none. */
  reset: () => void;
}

export function useFoldVideoDrawings(
  source: FoldVideoSource,
  { status, session }: Pick<FoldVideoReadingBinding, 'status' | 'session'>,
  { readDrawings }: Pick<FoldVideoServices, 'readDrawings'>,
  { all, style }: FoldVideoDrawingsWanted,
  /** Hears of each one once the studio has it. */
  onDrawn: () => void
): FoldVideoDrawingsBinding {
  const [read, setRead] = useState<Read | null>(null);
  const [refused, setRefused] = useState<FoldVideoDrawingsWanted | null>(null);
  const drawn = all === null || (read !== null && (read.all || !all));
  const there = drawn && (all === null || read?.style === style);
  const failed = refused !== null && refused.all === all && refused.style === style;
  const asks = !there && !failed && status === 'ready';

  useEffect(() => {
    if (!asks || all === null || !session.current) return;
    const { studio } = session.current;
    const controller = new AbortController();
    const { signal } = controller;
    let whole = false;
    const marked: boolean[] = [];
    const onStep = (step: number, has: boolean) => {
      marked[step] = has;
      onDrawn();
    };
    readDrawings({ studio, signal, style, all, onStep }).then(
      () => {
        if (signal.aborted) return;
        whole = true;
        setRead({ all, style, marked });
        setRefused(null);
      },
      (cause) => {
        if (signal.aborted) return;
        setRefused({ all, style });
        reportFoldVideoFailure(source, 'diagrams', cause);
      }
    );
    return () => {
      controller.abort();
      if (whole) return;
      setRead((was) => (was === null || was.style === style ? was : { ...was, style: null }));
    };
  }, [asks, all, style, readDrawings, onDrawn, session, source]);

  const retry = useCallback(() => setRefused(null), []);
  const reset = useCallback(() => {
    setRead(null);
    setRefused(null);
  }, []);
  return {
    marked: read?.all ? read.marked : null,
    missing: there ? null : failed ? 'failed' : 'coming',
    drawn,
    retry,
    reset,
  };
}
