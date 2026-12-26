import { useEffect, useRef, useState } from 'react';
import { loadFold, useLoadedFold, type Fold } from '../../workspaces/foldGateway';

/**
 * Fold's code for a surface that needs it, asked for as the surface mounts; whether the ask
 * failed. `reload` is whether a missing chunk may reload the page (`LazyModuleOptions`).
 */
export function useFoldCode({
  onFailed,
  reload,
}: { onFailed?: () => void; reload?: boolean } = {}): {
  fold: Fold | null;
  failed: boolean;
  retry: () => void;
} {
  const fold = useLoadedFold();
  const [attempt, setAttempt] = useState(0);
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null);
  const failedRef = useRef(onFailed);
  useEffect(() => {
    failedRef.current = onFailed;
  });
  useEffect(() => {
    if (fold) return;
    let live = true;
    loadFold({ reload }).catch(() => {
      if (!live) return;
      setFailedAttempt(attempt);
      failedRef.current?.();
    });
    return () => {
      live = false;
    };
  }, [fold, attempt, reload]);
  return { fold, failed: failedAttempt === attempt, retry: () => setAttempt((count) => count + 1) };
}
