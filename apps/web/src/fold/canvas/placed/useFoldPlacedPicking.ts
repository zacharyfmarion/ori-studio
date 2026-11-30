import { useEffect, useMemo, useState } from 'react';
import { reportError } from '../../../monitoring';
import type { FoldPaperSide, SheetPoint } from '../../document/foldSequenceDocument';
import type { FoldPlaneLandmarks } from '../../engine/foldEnginePlaneCalls';
import { foldPlaneLandmarksQuery } from '../../session/foldStateQueries';
import type { FoldSessionSurface } from '../../session/useFoldSession';
import type { FoldPaneSpreadMap } from '../foldPaneSpreadMap';
import type { FoldPick, FoldPickIndex, FoldPickPlaced } from '../foldPicking';
import type { FoldStateView } from '../useFoldStateView';
import { foldPlacedMap, type FoldPlacedMap } from './foldPlacedMap';
import { foldPlacedPlaneIndex, type FoldPlacedPicking } from './foldPlacedPicking';
import type { FoldPlacedSettled } from './useFoldPlacedPane';

/** What the canvas reads of a 3D state's picks. */
export interface FoldPlacedPicks {
  /** The picks the panes hit-test through while a 3D state is shown and its frame has settled; null otherwise. */
  picking: FoldPlacedPicking | null;
  /** What the tools read on a 3D state: the index of the plane the first pick fixed, as the eye saw it then; null before it. */
  index: FoldPickIndex | null;
  /** Where the folded pane draws the picks, the hover and the echo: that plane's map, or the whole picture's before a pick. */
  map: FoldPaneSpreadMap | null;
}

const NONE: FoldPlacedPicks = { picking: null, index: null, map: null };

/** What a plane's landmarks are asked from: a point inside one of its faces, and the side of that face the eye sees. */
interface PlaneAsk {
  plane: number;
  on: SheetPoint;
  seen: FoldPaperSide;
}

const askKey = ({ on, seen }: Pick<PlaneAsk, 'on' | 'seen'>) => `${on[0]},${on[1]}|${seen}`;

/** Each plane's ask from the side the eye sees it, by a face of it. */
function planeAsks(map: FoldPlacedMap): PlaneAsk[] {
  const asks: PlaneAsk[] = [];
  for (let plane = 0; plane < map.planes; plane += 1) {
    const [face] = map.planeFaces(plane);
    // A corner of it, taken toward its middle.
    const corner = face === undefined ? undefined : map.faceRing(face)[0];
    if (face === undefined || !corner) continue;
    asks.push({ plane, on: map.inside(face, corner), seen: map.seen(face) });
  }
  return asks;
}

/**
 * The 3D state's picks (`placed/foldPlacedPicking.ts`) for the folded pane
 * and the crease-pattern pane: the placed map at the frame the camera settled
 * on (`FoldPlacedSettled`), rebuilt when an orbit settles and never on pan or
 * zoom; each plane's landmarks asked of the engine once per state and side
 * seen (`plane_landmarks`); and, once the first pick has fixed a plane, that
 * plane's index as the eye saw it then, which the tools build the step from.
 */
export function useFoldPlacedPicking(input: {
  session: FoldSessionSurface;
  view: FoldStateView;
  settled: FoldPlacedSettled | null;
  picks: readonly FoldPick[];
}): FoldPlacedPicks {
  const { session, view, settled, picks } = input;
  const { query, peek } = session;
  const state = session.cursor.state;
  const stateKey = state ? `${state.generation}:${state.id}` : null;
  // The picture on screen is the state on screen's own, at a settled frame.
  const scene = view.placedShown && settled && view.placedScene === settled.scene ? settled.scene : null;
  const map = useMemo(() => (scene && settled ? foldPlacedMap(scene.spatial, settled.built, settled) : null), [scene, settled]);
  const marks = view.markPoints;
  const markSheets = useMemo(() => marks.map(({ at }) => at), [marks]);
  const fixed: FoldPickPlaced | null = picks[0]?.placed ?? null;

  // Every plane from the side the eye sees it, and the fixed plane from the side the first pick saw it.
  const asks = useMemo(() => {
    if (!map) return [];
    const each = planeAsks(map);
    return fixed ? [...each, { plane: fixed.plane, on: fixed.on, seen: fixed.seen }] : each;
  }, [map, fixed]);
  const [answers, setAnswers] = useState<{ state: string; landmarks: ReadonlyMap<string, FoldPlaneLandmarks> } | null>(null);
  const known = answers && answers.state === stateKey ? answers.landmarks : null;
  useEffect(() => {
    if (!state || stateKey === null) return undefined;
    let current = true;
    for (const ask of asks) {
      const key = askKey(ask);
      if (known?.has(key)) continue;
      const call = foldPlaneLandmarksQuery(ask.on, ask.seen, markSheets);
      const put = (landmarks: FoldPlaneLandmarks) =>
        setAnswers((was) => {
          const base = was && was.state === stateKey ? was.landmarks : new Map<string, FoldPlaneLandmarks>();
          if (base.get(key) === landmarks) return was;
          return { state: stateKey, landmarks: new Map(base).set(key, landmarks) };
        });
      const held = peek(state, call);
      if (held) {
        put(held.value);
        continue;
      }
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
  }, [asks, state, stateKey, markSheets, query, peek]);

  const picking = useMemo<FoldPlacedPicking | null>(() => {
    if (!map || !scene) return null;
    const asked = new Map(asks.map((ask) => [ask.plane, ask]));
    const built = new Map<string, FoldPickIndex>();
    return {
      map,
      index: (plane, from) => {
        const ask = from ?? asked.get(plane);
        const landmarks = ask ? known?.get(askKey(ask)) : undefined;
        if (!ask || !landmarks) return null;
        const key = `${plane}|${askKey(ask)}`;
        let index = built.get(key);
        if (!index) {
          // From a pick, the plane is seen as the eye saw it then: the side of its face.
          const seesUp = from ? map.facesUp(map.facesAt(from.on).find((face) => map.planeOf(face) === plane) ?? -1) === (from.seen === 'front') : undefined;
          index = foldPlacedPlaneIndex(scene, map, plane, landmarks, marks, seesUp);
          built.set(key, index);
        }
        return index;
      },
    };
  }, [map, scene, asks, known, marks]);

  return useMemo(() => {
    if (!picking) return NONE;
    const index = fixed ? picking.index(fixed.plane, fixed) : null;
    return { picking, index, map: index?.spread ?? picking.map };
  }, [picking, fixed]);
}
