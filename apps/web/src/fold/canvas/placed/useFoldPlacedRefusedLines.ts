import { useEffect, useMemo, useRef, useState } from 'react';
import { reportError } from '../../../monitoring';
import { canonicalJson } from '../../document/foldDigest';
import { foldAnalyseQuery, foldPlaneCrossSectionQuery } from '../../session/foldStateQueries';
import type { FoldStateCall } from '../../session/foldSession';
import type { FoldSessionSurface } from '../../session/useFoldSession';
import type { FoldKind } from '../../tools/foldToolCatalog';
import type { FoldToolSeed } from '../../tools/foldToolState';
import type { FoldSegmentPick } from '../foldPicking';
import type { FoldPlacedPicking } from './foldPlacedPicking';
import {
  foldJudgeLine,
  foldJudgedLines,
  foldPlacedLineKey,
  type FoldLineJudgeAsks,
} from './foldPlacedRefusedLines';

/** What the lines are judged for: the tool in hand, while a click in Existing crease mode is its fold line. */
export interface FoldPlacedLineJudge {
  tool: FoldKind;
  seed: FoldToolSeed;
}

/** A line's verdict on a plane seen from one side (the section, so the default layers, is the side's). */
const verdictKey = (plane: number, up: boolean, line: FoldSegmentPick) =>
  `${plane}|${up ? 'up' : 'down'}|${foldPlacedLineKey(line)}`;

/**
 * The lines of a 3D state the engine refuses both ways, judged in Existing
 * crease mode (`foldPlacedRefusedLines.ts`): each plane's, as soon as its
 * index is in, from the side the eye sees it, once per state, tool and
 * layers. What it answers: whether a line picked on a plane is one of them.
 * Null while nothing is judged (another line mode, a flat state).
 */
export function useFoldPlacedRefusedLines(input: {
  session: FoldSessionSurface;
  picking: FoldPlacedPicking | null;
  judge: FoldPlacedLineJudge | null;
}): ((plane: number, line: FoldSegmentPick) => boolean) | null {
  const { session, picking, judge } = input;
  const { query, peek } = session;
  const state = session.cursor.state;
  const judgeKey =
    judge && state
      ? `${state.generation}:${state.id}|${judge.tool}|${canonicalJson(judge.seed)}`
      : null;
  const [refused, setRefused] = useState<{ key: string; lines: ReadonlySet<string> } | null>(null);
  // Lines asked already for this state, tool and layers: one judged is never asked again.
  const asked = useRef<{ key: string | null; lines: Set<string> }>({ key: null, lines: new Set() });

  useEffect(() => {
    if (!picking || !judge || !state || judgeKey === null) return undefined;
    if (asked.current.key !== judgeKey) asked.current = { key: judgeKey, lines: new Set() };
    const ask = <T>(call: FoldStateCall<T>): Promise<T | null> => {
      const held = peek(state, call);
      if (held) return Promise.resolve(held.value);
      return query(state, call).then((reply) => (reply.status === 'answered' ? reply.value : null));
    };
    const asks: FoldLineJudgeAsks = {
      section: (on, line, side, seen) =>
        ask(foldPlaneCrossSectionQuery(on, line, side, seen)).then((value) =>
          value ? { section: value.status === 'ok' ? value.section : null } : null
        ),
      analyse: (op, choices) => ask(foldAnalyseQuery(op, choices)),
    };
    const { map } = picking;
    for (let plane = 0; plane < map.planes; plane += 1) {
      const index = picking.index(plane);
      if (!index) continue;
      const up = map.seesUp(plane);
      for (const line of foldJudgedLines(index)) {
        const key = verdictKey(plane, up, line);
        if (asked.current.lines.has(key)) continue;
        asked.current.lines.add(key);
        void foldJudgeLine({
          line,
          index,
          map,
          plane,
          tool: judge.tool,
          seed: judge.seed,
          asks,
        }).then(
          (verdict) => {
            if (verdict === null) {
              // Not known: asked again the next time the lines are judged.
              if (asked.current.key === judgeKey) asked.current.lines.delete(key);
              return;
            }
            if (!verdict) return;
            setRefused((was) => {
              const base = was && was.key === judgeKey ? was.lines : new Set<string>();
              return { key: judgeKey, lines: new Set(base).add(key) };
            });
          },
          (error: unknown) => reportError(error, { surface: 'fold:refused-lines' })
        );
      }
    }
    return undefined;
    // `judge` is read through its key: equal tools and layers must not judge again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picking, judgeKey, state, query, peek]);

  const lines = refused && refused.key === judgeKey ? refused.lines : null;
  return useMemo(() => {
    if (judgeKey === null || !picking) return null;
    return (plane: number, line: FoldSegmentPick) =>
      lines !== null && lines.has(verdictKey(plane, picking.map.seesUp(plane), line));
  }, [judgeKey, picking, lines]);
}
