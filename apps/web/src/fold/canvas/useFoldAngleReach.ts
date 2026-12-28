import { useEffect, useMemo, useState } from 'react';
import { reportError } from '../../monitoring';
import type { FoldChoices, FoldPlainOp } from '../document/foldSequenceDocument';
import type { FoldReached } from '../engine/foldEngineReachWire';
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import type { FoldEngineOutcome } from '../engine/foldEngineWire';
import type { FoldStateCall } from '../session/foldSession';
import { sameFoldState } from '../session/foldSessionState';
import { foldReachQuery } from '../session/foldStateQueries';
import type { FoldSessionSurface } from '../session/useFoldSession';

/** The reach each way of a located fold: the answer, or that the engine could not give one. */
export type FoldAngleReachAnswer =
  { status: 'reached'; reached: FoldReached } | { status: 'failed' };

/**
 * How far a located valley or mountain can turn each way from the state on
 * screen (`foldReachQuery`, `implementation-plans/fold-3d-folds.md`, "One run
 * per located line"): asked once per located line, since the query sets the
 * op's angle aside, so moving the Fold angle row asks nothing. Null while it
 * is asked, and with no fold located; `failed` when the engine threw, which
 * is reported, and leaves the row at its default.
 */
export function useFoldAngleReach(
  session: FoldSessionSurface,
  ask: { op: FoldPlainOp; choices?: FoldChoices } | null
): FoldAngleReachAnswer | null {
  const { query, peek } = session;
  const state = session.cursor.state;
  // An axiom's line is its root (`choices`): the reach is asked with it, as the step is.
  const call = useMemo<FoldStateCall<FoldEngineOutcome<FoldReached>> | null>(
    () => (ask ? foldReachQuery(ask.op, ask.choices) : null),
    // The query is one per located line: `foldReachQuery` keys it so.
    [ask]
  );
  const [answer, setAnswer] = useState<{
    call: FoldStateCall<FoldEngineOutcome<FoldReached>>;
    state: FoldEngineStateHandle;
    answer: FoldAngleReachAnswer;
  } | null>(null);
  const held = state && call ? peek(state, call) : null;
  useEffect(() => {
    if (!state || !call || peek(state, call)) return undefined;
    let current = true;
    void query(state, call).then(
      (result) => {
        if (current && result.status === 'answered')
          setAnswer({ call, state, answer: reachedOf(result.value) });
      },
      (error: unknown) => {
        if (!current) return;
        reportError(error, { surface: 'fold:reach' });
        setAnswer({ call, state, answer: { status: 'failed' } });
      }
    );
    return () => {
      current = false;
    };
  }, [query, peek, state, call]);
  if (!call || !state) return null;
  if (held) return reachedOf(held.value);
  return answer && answer.call === call && sameFoldState(answer.state, state)
    ? answer.answer
    : null;
}

/** The answer as the row reads it: the reach, or — a refusal of the whole query — none. */
function reachedOf(value: FoldEngineOutcome<FoldReached>): FoldAngleReachAnswer {
  return value.status === 'ok' ? { status: 'reached', reached: value } : { status: 'failed' };
}
