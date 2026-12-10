import { useEffect, useRef } from 'react';
import { foldOpKindName, trackFoldStepBlocked } from '../../analytics/trackFold';
import { useFoldSessionState } from '../session/useFoldSession';
import { useFoldTools } from '../tools/foldToolState';
import { foldBuiltOp } from './foldInsertPlacement';
import type { FoldInsertBlocked } from './foldInsertWindow';

/**
 * `fold step blocked` (`implementation-plans/fold-insert-step.md`, D7): a
 * fold reached for at a step that is not the path's tip cannot go in part
 * way, and the tool window says so. Reached for, not passed by: its line
 * picked, and the session folding it from the step on screen. A tool in hand
 * while the reader steps back through the sequence has located nothing, and
 * sends nothing, though the window says the same; so does a tool whose step
 * stands from the moment it is in hand (Rotate), which locates nothing.
 *
 * Sent once each time a step on screen and a kind of step meet that way —
 * the same fold located again where it was, or the window drawn again, sends
 * nothing more — and never for a step blocked for another reason (a newer
 * build's), which no one chose.
 *
 * Called by the canvas alone, which shows the window: the strip and the
 * Step pane read the same binding (`useFoldInsert`) and count nothing.
 */
export function useTrackFoldStepBlocked(
  blocked: Pick<FoldInsertBlocked, 'reason' | 'kind'> | null
): void {
  const loadId = useFoldSessionState((snapshot) => snapshot.loadId);
  const cursor = useFoldSessionState((snapshot) => snapshot.cursor);
  // Both: the session lets its step go in the publish that moves the cursor, while the tools let
  // their picks go only once the canvas has drawn the step that publish put on screen.
  const folding = useFoldSessionState((snapshot) => foldBuiltOp(snapshot) !== null);
  const picked = useFoldTools((state) => state.picks.length > 0);
  const located = folding && picked;
  const kind =
    located && blocked?.reason === 'not_insertable' ? foldOpKindName(blocked.kind) : null;
  const key = kind === null ? null : `${loadId}|${cursor ?? ''}|${kind}`;
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (key === null || kind === null || sent.current === key) return;
    sent.current = key;
    trackFoldStepBlocked(kind);
  }, [key, kind]);
}
