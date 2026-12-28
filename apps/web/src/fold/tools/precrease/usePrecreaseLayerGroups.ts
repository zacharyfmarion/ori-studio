import { useEffect, useMemo, useState } from 'react';
import { reportError } from '../../../monitoring';
import { canonicalJson } from '../../document/foldDigest';
import type { FoldLayerGroup } from '../../engine/foldEngineWire';
import { foldLayerGroupsQuery } from '../../session/foldStateQueries';
import type { FoldSessionSurface } from '../../session/useFoldSession';
import type { FoldStepBuild } from '../foldStepBuilder';

/**
 * The groups a precrease's Layers section offers as one pick each
 * (`precrease/precreaseLayers`): the layers a precrease through chosen layers
 * along the built step's line, on its moving side and within its extent, can
 * only crease together, with the creases that join each group. Asked once
 * per line, side and extent on the state on screen — whatever the seed, which
 * does not change the answer — and held while a pick's step is rebuilt, so
 * the rows never flicker between picks. Null for any other step, while the
 * first answer is asked, and when the engine refuses the line; and unless
 * the Layers section picks layers (`precreaseLayers`'s `picksLayers`, which
 * the caller asks of the tools): a precrease on a 3D state picks flaps, since
 * only flat paper chooses layers.
 */
export function usePrecreaseLayerGroups(
  session: FoldSessionSurface,
  build: FoldStepBuild,
  picksLayers: boolean
): readonly FoldLayerGroup[] | null {
  const { query, peek } = session;
  const state = session.cursor.state;
  const stateKey = state ? `${state.generation}:${state.id}` : null;
  const precrease =
    picksLayers && build.status === 'built' && build.op.kind === 'precrease' ? build : null;
  const key =
    precrease && stateKey
      ? `${stateKey}|${canonicalJson({
          line: precrease.sceneLine,
          side: precrease.movingSign,
          extent: precrease.op.kind === 'precrease' ? (precrease.op.extent ?? null) : null,
          root: precrease.choices?.root ?? null,
        })}`
      : null;
  // The first op asked under a key answers for it: a pick changes only the seed.
  const groupsQuery = useMemo(
    () => (precrease && key ? foldLayerGroupsQuery(key, precrease.op, precrease.choices) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  );
  const held = state && groupsQuery ? peek(state, groupsQuery) : null;
  const [answer, setAnswer] = useState<{
    key: string;
    groups: readonly FoldLayerGroup[] | null;
  } | null>(null);
  useEffect(() => {
    if (!state || !groupsQuery || key === null || answer?.key === key || held) return undefined;
    let current = true;
    void query(state, groupsQuery).then(
      (reply) => {
        if (!current || reply.status !== 'answered') return;
        setAnswer({ key, groups: reply.value.status === 'ok' ? reply.value.groups : null });
      },
      (error: unknown) => {
        reportError(error, { surface: 'fold:precrease-layer-groups' });
        if (current) setAnswer({ key, groups: null });
      }
    );
    return () => {
      current = false;
    };
    // The query is read through its key: an equal line, side and extent must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, key, answer?.key, held]);
  const heldValue = held?.value;
  return useMemo(() => {
    if (key === null) return null;
    if (heldValue) return heldValue.status === 'ok' ? heldValue.groups : null;
    return answer?.key === key ? answer.groups : null;
  }, [key, heldValue, answer]);
}
