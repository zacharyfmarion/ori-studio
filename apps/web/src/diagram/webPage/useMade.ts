/**
 * Something that takes a while to make, made anew whenever what it is made of
 * is another. The last one stays until the next is there.
 */
import { useCallback, useEffect, useState } from 'react';
import { useEventCallback } from '../../hooks/useEventCallback';

/** Gives null once stopped. */
export type Make<T> = (
  signal: AbortSignal,
  onProgress: (share: number) => void
) => Promise<T | null>;

export interface Made<T> {
  /** Null before the first; the last one while the next is coming. */
  made: T | null;
  /** The one to be had now is not there: on its way, or what it is made of is. */
  isComing: boolean;
  /** How much of the one on its way is done, from 0 to 1. */
  share: number;
  hasFailed: boolean;
  again: () => void;
}

interface Going {
  make: Make<unknown>;
  attempt: number;
}

interface Progress<T> {
  /** What `share` and `hasFailed` are of. */
  going: Going | null;
  share: number;
  hasFailed: boolean;
  /** What `made` is of. */
  from: Going | null;
  made: T | null;
}

const NOTHING = { going: null, share: 0, hasFailed: false, from: null, made: null };

/** `make` keeps its identity for as long as it would make the same; null while there is nothing to make it of. */
export function useMade<T>(make: Make<T> | null, onFailed: (cause: unknown) => void): Made<T> {
  const [progress, setProgress] = useState<Progress<T>>(NOTHING);
  const [attempt, setAttempt] = useState(0);
  const failed = useEventCallback(onFailed);

  useEffect(() => {
    if (!make) return;
    const stop = new AbortController();
    const going: Going = { make, attempt };
    const tell = (next: Partial<Progress<T>>) => {
      if (stop.signal.aborted) return;
      setProgress((last) => ({
        ...last,
        ...(last.going === going ? {} : { going, share: 0, hasFailed: false }),
        ...next,
      }));
    };
    make(stop.signal, (share) => tell({ share })).then(
      (made) => made !== null && tell({ made, from: going }),
      (cause: unknown) => {
        if (stop.signal.aborted) return;
        tell({ hasFailed: true });
        failed(cause);
      }
    );
    return () => stop.abort();
  }, [make, attempt, failed]);

  const isOfNow = (one: Going | null) => one?.make === make && one?.attempt === attempt;
  const isGoing = isOfNow(progress.going);
  const hasFailed = isGoing && progress.hasFailed;
  return {
    made: progress.made,
    isComing: !isOfNow(progress.from) && !hasFailed,
    share: isGoing ? progress.share : 0,
    hasFailed,
    again: useCallback(() => setAttempt((count) => count + 1), []),
  };
}
