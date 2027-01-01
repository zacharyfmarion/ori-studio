/**
 * The crease patterns of a diagram's steps, as they are recorded. Most creases
 * of a step are in the pattern of the one before as well, so they all go from
 * one point to another of a list for the whole diagram. Written out for each
 * step, they would be most of what there is of a long one.
 */
import type { PaperFaceItem, PaperLineRole, PaperScene } from '../../lib/paper/paperScene';

export interface RecordedPatterns {
  /** x and y of each. */
  points: Float64Array;
  /** What a crease can be. */
  roles: readonly PaperLineRole[];
  /** One for each step; null for one without. */
  steps: readonly (RecordedPattern | null)[];
}

export interface RecordedPattern extends Pick<PaperScene, 'bounds' | 'sheet'> {
  /** The paper, under its creases. */
  faces: readonly PaperFaceItem[];
  /** Where among the points each crease starts, and where it ends. */
  ends: Uint32Array;
  /** Where among the roles each crease has its own. */
  roleOf: Uint8Array;
}

/** Null where no step has one. */
export function recordPatterns(
  scenes: readonly (PaperScene | undefined)[]
): RecordedPatterns | null {
  if (!scenes.some(Boolean)) return null;
  const points = pointList();
  const roles: PaperLineRole[] = [];
  const roleAt = (role: PaperLineRole) => {
    const at = roles.indexOf(role);
    return at < 0 ? roles.push(role) - 1 : at;
  };
  const steps = scenes.map((scene): RecordedPattern | null => {
    if (!scene) return null;
    const { bounds, sheet, items } = scene;
    const faces = items.filter((item) => item.kind === 'face');
    const creases = items.slice(faces.length).map((item) => {
      if (item.kind !== 'line') throw new Error(`A crease pattern with a ${item.kind} on it`);
      return item;
    });
    return {
      ...{ bounds, sheet, faces },
      ends: Uint32Array.from(creases.flatMap(({ a, b }) => [points.at(a), points.at(b)])),
      roleOf: Uint8Array.from(creases, ({ role }) => roleAt(role)),
    };
  });
  return { points: points.list(), roles, steps };
}

/** A step's pattern as it was. Nothing of one is hidden, and no end of its creases drawn back. */
export function patternScene(
  { points, roles, steps }: RecordedPatterns,
  step: number
): PaperScene | null {
  const pattern = steps[step];
  if (!pattern) return null;
  const { bounds, sheet, faces, ends, roleOf } = pattern;
  const end = (k: number): [number, number] => [points[2 * ends[k]!]!, points[2 * ends[k]! + 1]!];
  const creases = Array.from(roleOf, (role, k) => ({
    ...{ kind: 'line' as const, role: roles[role]!, a: end(2 * k), b: end(2 * k + 1) },
    onBoundary: [false, false] as [boolean, boolean],
    hidden: false,
  }));
  return { bounds, sheet, items: [...faces, ...creases] };
}

/** Points, each once, and where each is among them. */
function pointList() {
  const list: number[] = [];
  const placesAcross = new Map<number, Map<number, number>>();
  return {
    at([x, y]: readonly [number, number]): number {
      let places = placesAcross.get(x);
      if (!places) placesAcross.set(x, (places = new Map()));
      let place = places.get(y);
      if (place === undefined) {
        places.set(y, (place = list.length / 2));
        list.push(x, y);
      }
      return place;
    },
    list: () => Float64Array.from(list),
  };
}
