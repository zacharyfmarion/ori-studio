import { useEffect, useMemo, useState } from 'react';
import { reportError } from '../../../monitoring';
import { canonicalJson } from '../../document/foldDigest';
import type { FoldSessionSurface } from '../../session/useFoldSession';
import type { FoldToolState } from '../../tools/foldToolState';
import {
  SWIVEL_REACH_ASKING,
  swivelReachAsk,
  swivelReachView,
  type FoldSwivelReach,
  type FoldSwivelReachView,
} from '../../tools/vertex/swivelReach';
import type { FoldPickIndex } from '../foldPicking';

/**
 * A swivel's reach from the line it moves (`tools/vertex/swivelReach`): once
 * that line is clicked, every line either pane offers is asked of the worker
 * in one call — or, for a target named by two points, the line through them
 * once both are clicked — and the answer kept for the state, the line, the
 * points and the folder's way: what the canvas lights and previews at the
 * next click, where the swivel the clicks name meets, and what the window
 * says when the line lands nowhere. Asked again only when one of those
 * changes, never as the pointer moves. It is asked open first: its kind is
 * chosen only once it is previewed.
 *
 * Null for any other tool and before the line that moves; asking until the
 * worker answers.
 */
export function useFoldSwivelReach(
  session: Pick<FoldSessionSurface, 'withCursor'>,
  stateKey: string | null,
  index: FoldPickIndex | null,
  tools: Pick<FoldToolState, 'tool' | 'swivelInput' | 'swivelTarget' | 'picks' | 'vertexDirection'>,
  enabled: boolean
): FoldSwivelReachView | null {
  const { withCursor } = session;
  const { tool, swivelInput, swivelTarget, picks, vertexDirection } = tools;
  // What the reach reads of the clicks: the line that moves, and a target's two points.
  const moving = picks[0];
  const first = swivelTarget === 'points' ? picks[1] : undefined;
  const second = swivelTarget === 'points' ? picks[2] : undefined;
  const ask = useMemo(() => {
    if (!enabled || !index || !moving) return null;
    const read = [moving, ...(first && second ? [first, second] : [])];
    return swivelReachAsk(index, { tool, swivelInput, swivelTarget, picks: read, vertexDirection });
  }, [enabled, index, tool, swivelInput, swivelTarget, moving, first, second, vertexDirection]);
  const through = ask?.targets.flatMap((target) => ('through' in target ? [target.through] : []));
  const key =
    ask && stateKey
      ? `${stateKey}|${canonicalJson([ask.line, ask.plane ?? null, through ?? null])}|${ask.direction}`
      : null;
  const [answer, setAnswer] = useState<{ key: string; reach: FoldSwivelReach } | null>(null);
  useEffect(() => {
    if (key === null || !ask || answer?.key === key) return undefined;
    let current = true;
    void withCursor((engine, at) => engine.swivelReach(at, ask)).then(
      (reply) => {
        if (current && reply.status === 'answered') setAnswer({ key, reach: reply.value });
      },
      (error: unknown) => reportError(error, { surface: 'fold:swivel-reach' })
    );
    return () => {
      current = false;
    };
    // The ask is read through its key: the same line on the same state is not asked again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withCursor, key, answer?.key]);
  const reach = answer && answer.key === key ? answer.reach : null;
  return useMemo(
    () => (key === null ? null : reach ? swivelReachView(reach) : SWIVEL_REACH_ASKING),
    [key, reach]
  );
}
