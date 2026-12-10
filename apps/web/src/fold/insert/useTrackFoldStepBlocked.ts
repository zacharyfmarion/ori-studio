import { useEffect, useRef } from 'react';
import { foldOpKindName, trackFoldStepBlocked } from '../../analytics/trackFold';
import { useFoldSessionState } from '../session/useFoldSession';
import type { FoldInsertBlocked } from './foldInsertWindow';

/**
 * `fold step blocked` (`implementation-plans/fold-insert-step.md`, D7): a
 * step in hand at a step that is not the path's tip cannot go in part way,
 * and the tool window says so. Sent once each time a step on screen and a
 * kind of step meet — the same fold looked at again where it was, or the
 * window drawn again, sends nothing more — and never for a step blocked for
 * another reason (a newer build's), which no one chose.
 *
 * Called by the canvas alone, which shows the window: the strip and the
 * Step pane read the same binding (`useFoldInsert`) and count nothing.
 */
export function useTrackFoldStepBlocked(
  blocked: Pick<FoldInsertBlocked, 'reason' | 'kind'> | null
): void {
  const loadId = useFoldSessionState((snapshot) => snapshot.loadId);
  const cursor = useFoldSessionState((snapshot) => snapshot.cursor);
  const kind = blocked?.reason === 'not_insertable' ? foldOpKindName(blocked.kind) : null;
  const key = kind === null ? null : `${loadId}|${cursor ?? ''}|${kind}`;
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (key === null || kind === null || sent.current === key) return;
    sent.current = key;
    trackFoldStepBlocked(kind);
  }, [key, kind]);
}
