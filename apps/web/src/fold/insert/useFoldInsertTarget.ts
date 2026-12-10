import { useMemo } from 'react';
import type { FoldInsertTarget } from '../document/foldSequenceEdits';
import { useFoldSessionState } from '../session/useFoldSession';
import { foldPathInsertTarget } from './foldInsertPlacement';

const NO_PATH: readonly string[] = [];

/**
 * What a commit after the step on screen does with the next step on the
 * session's path (`foldPathInsertTarget`). It reads the sequence, the path
 * and the cursor, none of which a replay changes. While `active` is false it
 * reads nothing of the session, so a surface that needs it only while a tool
 * is in hand is not re-rendered for it; the target is then an append.
 */
export function useFoldInsertTarget(active = true): FoldInsertTarget {
  const sequence = useFoldSessionState((snapshot) => (active ? snapshot.sequence : null));
  const path = useFoldSessionState((snapshot) => (active ? snapshot.activePath : NO_PATH));
  const cursor = useFoldSessionState((snapshot) => (active ? snapshot.cursor : null));
  return useMemo(() => foldPathInsertTarget(sequence, path, cursor), [sequence, path, cursor]);
}
