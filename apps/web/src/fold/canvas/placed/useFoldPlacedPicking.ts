import { useEffect, useMemo, useState } from 'react';
import { reportError } from '../../../monitoring';
import { canonicalJson } from '../../document/foldDigest';
import type { FoldPaperSide, SheetPoint } from '../../document/foldSequenceDocument';
import type { FoldPlaneLandmarks } from '../../engine/foldEnginePlaneCalls';
import { foldPlaneLandmarksQuery } from '../../session/foldStateQueries';
import type { FoldSessionSurface } from '../../session/useFoldSession';
import type { FoldPaneSpreadMap } from '../foldPaneSpreadMap';
import type { FoldPick, FoldPickIndex, FoldPickPlaced } from '../foldPicking';
import type { FoldStateView } from '../useFoldStateView';
import { foldPlacedMap, type FoldPlacedMap } from './foldPlacedMap';
import {
  foldPlacedOpenPlanes,
  foldPlacedPlaneIndex,
  type FoldPlacedPicking,
} from './foldPlacedPicking';
import type { FoldPlacedSettled } from './useFoldPlacedPane';
import { useFoldPlacedRefusedLines, type FoldPlacedLineJudge } from './useFoldPlacedRefusedLines';

/** What the canvas reads of a 3D state's picks. */
export interface FoldPlacedPicks {
  /** The picks the panes hit-test through while a 3D state is shown and its frame has settled; null otherwise. */
  picking: FoldPlacedPicking | null;
  /** What the tools read on a 3D state: the index of the plane the first pick fixed, as the eye saw it then; null before it. */
  index: FoldPickIndex | null;
  /** Where the folded pane draws the picks, the hover and the echo: that plane's map, or the whole picture's before a pick. */
  map: FoldPaneSpreadMap | null;
  /**
   * The planes a pick may be made on now, the first pick's first: with the
   * line still located from points, every plane they all touch
   * (`foldPlacedOpenPlanes`); else the first pick's alone. Null before it.
   */
  planes: readonly number[] | null;
  /**
   * The planes the last pick may be made on again once the engine refuses
   * the line (`retakesLastPick`): as `planes` was before it — null when it
   * was the first, which any plane takes. `planes` while it may not be.
   */
  retakePlanes: readonly number[] | null;
}

const NONE: FoldPlacedPicks = {
  picking: null,
  index: null,
  map: null,
  planes: null,
  retakePlanes: null,
};

/**
 * What a plane's landmarks are asked from: a point inside one of its faces,
 * and the side of that face the eye sees; with which side of the plane that
 * is (its render frame's up or not), which is all the answer depends on.
 */
interface PlaneAsk {
  plane: number;
  on: SheetPoint;
  seen: FoldPaperSide;
  /** The eye sees the plane from its render frame's up: its cells' stacks read top first as they are. */
  up: boolean;
}

/** A plane seen from one side: one answer, whichever face of it the ask names. */
const askKey = ({ plane, up }: Pick<PlaneAsk, 'plane' | 'up'>) => `${plane}|${up ? 'up' : 'down'}`;

/** The ask a face of `plane` at `on`, seen from its `seen` side, makes; null where no face of the plane holds `on`. */
function askFrom(
  map: FoldPlacedMap,
  plane: number,
  on: SheetPoint,
  seen: FoldPaperSide
): PlaneAsk | null {
  const face = map.facesAt(on).find((each) => map.planeOf(each) === plane);
  return face === undefined
    ? null
    : { plane, on, seen, up: map.facesUp(face) === (seen === 'front') };
}

/** Each plane's ask from the side the eye sees it, by a face of it. */
function planeAsks(map: FoldPlacedMap): PlaneAsk[] {
  const asks: PlaneAsk[] = [];
  for (let plane = 0; plane < map.planes; plane += 1) {
    const [face] = map.planeFaces(plane);
    // A corner of it, taken toward its middle.
    const corner = face === undefined ? undefined : map.faceRing(face)[0];
    if (face === undefined || !corner) continue;
    const seen = map.seen(face);
    asks.push({
      plane,
      on: map.inside(face, corner),
      seen,
      up: map.facesUp(face) === (seen === 'front'),
    });
  }
  return asks;
}

/**
 * The 3D state's picks (`placed/foldPlacedPicking.ts`) for the folded pane
 * and the crease-pattern pane: the placed map at the frame the camera settled
 * on (`FoldPlacedSettled`), rebuilt when an orbit settles and never on pan or
 * zoom; each plane's landmarks asked of the engine once per state, side of
 * the plane seen and Divide-line marks (`plane_landmarks`); and, once the
 * first pick has fixed a plane, that plane's index as the eye saw it then,
 * which the tools build the step from — while the line is located from
 * points, the indices of every plane they all touch too, as the first pick
 * would have seen each, and once it is located, those the picks before the
 * last touch, which a refusal lets it be made on again. The state is the one
 * the picture shows (`FoldStateView.shownState`), as a flat state's
 * landmarks are. A landing kept on show while the next preview is on its way
 * is one the session has let go (`FoldStateView.shownLetGo`): what it
 * answered is read, and nothing more is asked of it.
 */
export function useFoldPlacedPicking(input: {
  session: FoldSessionSurface;
  view: FoldStateView;
  settled: FoldPlacedSettled | null;
  picks: readonly FoldPick[];
  /** A line is located from points after its first click (`locatesLineAfterFirst`): the next pick may be made on any plane they all touch. */
  opens?: boolean;
  /** A located line whose last pick a refusal lets be made again (`retakesLastPick`): on any plane the picks before it all touch. */
  retakes?: boolean;
  /** While a click takes its fold line as it is (Existing crease mode): the lines are judged, and those the engine refuses not offered. */
  judge?: FoldPlacedLineJudge | null;
}): FoldPlacedPicks {
  const { session, view, settled, picks, opens = false, retakes = false } = input;
  const { query, peek } = session;
  // The state the picture shows: a sequence tool's landed preview (Repeat's axis is drawn on its own preview), or the step on screen.
  const state = view.shownState ?? session.cursor.state;
  // The engine no longer holds a landing kept on show: an ask of it would be answered `unknown_state`, which the
  // session takes for a lost replay and folds the whole sequence again.
  const letGo = view.shownLetGo === true;
  const marks = view.markPoints;
  const markSheets = useMemo(() => marks.map(({ at }) => at), [marks]);
  // The answers are the state's with these marks: a mark made or cleared asks again, as a flat state's landmarks do.
  const answersKey = state ? `${state.generation}:${state.id}|${canonicalJson(markSheets)}` : null;
  // The picture on screen is the state on screen's own, at a settled frame.
  const scene =
    view.placedShown && settled && view.placedScene === settled.scene ? settled.scene : null;
  const map = useMemo(
    () => (scene && settled ? foldPlacedMap(scene.spatial, settled.built, settled) : null),
    [scene, settled]
  );
  const fixed: FoldPickPlaced | null = picks[0]?.placed ?? null;
  // The planes the next pick may be made on, while the line is located from points: each plane they all touch.
  const opened = useMemo(
    () => (map && opens ? { picks, planes: foldPlacedOpenPlanes(map, picks) } : null),
    [map, opens, picks]
  );
  const open = opened?.planes ?? null;
  const planesKey =
    open && open.length > 1
      ? open.map(({ plane }) => plane).join(',')
      : fixed
        ? `${fixed.plane}`
        : null;
  const planes = useMemo(
    () => (planesKey === null ? null : planesKey.split(',').map(Number)),
    [planesKey]
  );
  // Once it is located, the planes its last pick could have been made on: each plane the picks before it all touch.
  const kept = useMemo(() => picks.slice(0, -1), [picks]);
  const reopened = useMemo(
    () => (map && retakes ? { picks: kept, planes: foldPlacedOpenPlanes(map, kept) } : null),
    [map, retakes, kept]
  );
  const reopen = reopened?.planes ?? null;
  const reopenKey =
    picks.length < 2
      ? null
      : reopen && reopen.length > 1
        ? reopen.map(({ plane }) => plane).join(',')
        : fixed
          ? `${fixed.plane}`
          : null;
  const reopenPlanes = useMemo(
    () => (reopenKey === null ? null : reopenKey.split(',').map(Number)),
    [reopenKey]
  );
  const retakePlanes = retakes ? reopenPlanes : planes;

  // Every plane from the side the eye sees it, and each plane a pick may be made on from the side the first pick saw it.
  const own = useMemo(() => (map ? planeAsks(map) : []), [map]);
  const fixedAsks = useMemo(() => {
    if (!map || !fixed) return [];
    // The first pick's plane, and each other one a pick may be made on — or made on again — each asked once.
    const others = [...(open ?? []), ...(reopen ?? [])].filter(({ papers }) => papers !== null);
    const asks = [{ plane: fixed.plane, from: fixed }, ...others].flatMap(
      ({ plane, from }) => askFrom(map, plane, from.on, from.seen) ?? []
    );
    return asks.filter((ask, at) => asks.findIndex((each) => askKey(each) === askKey(ask)) === at);
  }, [map, fixed, open, reopen]);
  const asks = useMemo(() => [...own, ...fixedAsks], [own, fixedAsks]);
  const [answers, setAnswers] = useState<{
    key: string;
    landmarks: ReadonlyMap<string, FoldPlaneLandmarks>;
  } | null>(null);
  const known = answers && answers.key === answersKey ? answers.landmarks : null;
  useEffect(() => {
    if (!state || answersKey === null) return undefined;
    let current = true;
    for (const ask of asks) {
      const key = askKey(ask);
      if (known?.has(key)) continue;
      const call = foldPlaneLandmarksQuery(ask.on, ask.seen, markSheets);
      const put = (landmarks: FoldPlaneLandmarks) =>
        setAnswers((was) => {
          const base =
            was && was.key === answersKey ? was.landmarks : new Map<string, FoldPlaneLandmarks>();
          if (base.get(key) === landmarks) return was;
          return { key: answersKey, landmarks: new Map(base).set(key, landmarks) };
        });
      const held = peek(state, call);
      if (held) {
        put(held.value);
        continue;
      }
      if (letGo) continue;
      void query(state, call).then(
        (reply) => {
          if (current && reply.status === 'answered') put(reply.value);
        },
        (error: unknown) => reportError(error, { surface: 'fold:plane-landmarks' })
      );
    }
    return () => {
      current = false;
    };
    // The answers so far are read through `known`'s keys: one coming in must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asks, state, letGo, answersKey, markSheets, query, peek]);

  const picking = useMemo<FoldPlacedPicking | null>(() => {
    if (!map || !scene) return null;
    const asked = new Map(own.map((ask) => [ask.plane, ask]));
    const built = new Map<string, FoldPickIndex>();
    return {
      map,
      index: (plane, from) => {
        // From a pick, the plane is seen as the eye saw it then: the side of its face.
        const ask = from ? askFrom(map, plane, from.on, from.seen) : asked.get(plane);
        const key = ask ? askKey(ask) : null;
        const landmarks = key ? known?.get(key) : undefined;
        if (!ask || !key || !landmarks) return null;
        let index = built.get(key);
        if (!index) {
          index = foldPlacedPlaneIndex(scene, map, plane, landmarks, marks, ask.up);
          built.set(key, index);
        }
        return index;
      },
    };
  }, [map, scene, own, known, marks]);
  const refuses = useFoldPlacedRefusedLines({ session, picking, judge: input.judge ?? null });

  return useMemo(() => {
    if (!picking) return planes || retakePlanes ? { ...NONE, planes, retakePlanes } : NONE;
    const index = fixed ? picking.index(fixed.plane, fixed) : null;
    // A hit test asks for the planes open after the picks in hand, or those before the last: worked out once above.
    const openPlanes = (asked: readonly FoldPick[]) => {
      const known = [opened, reopened].find(
        (each) => each !== null && samePicks(each.picks, asked)
      );
      return known ? known.planes : foldPlacedOpenPlanes(picking.map, asked);
    };
    return {
      picking: { ...picking, ...(refuses ? { refuses } : {}), openPlanes },
      index,
      map: index?.spread ?? picking.map,
      planes,
      retakePlanes,
    };
  }, [picking, fixed, refuses, planes, retakePlanes, opened, reopened]);
}

/** The same picks, each the very one. */
function samePicks(a: readonly FoldPick[], b: readonly FoldPick[]): boolean {
  return a.length === b.length && a.every((pick, k) => pick === b[k]);
}
