/**
 * A crease pattern that a step's link keeps, as a video draws it next to the
 * model: on paper, as those read from Fold are (`foldVideoPatternOf`).
 */
import { HAIRLINE, type Ends } from '../../fold/sequence/creaseStretches';
import { BoundsIndex } from '../../lib/boundsIndex';
import type { Point } from '../../lib/geometry';
import type {
  PaperItem,
  PaperLineItem,
  PaperLineRole,
  PaperScene,
  ScenePoint,
} from '../../lib/paper/paperScene';
import type { ChangedCrease } from '../foldLines/changedCreases';
import type { CreaseRole, StepPattern } from '../foldLines/stepPattern';
import { ringArea } from '../zoom/zoomImprint';

/** The pattern on paper, the creases a step made of it over the rest: one it left flat is a valley, folded and unfolded. */
export function stepPatternScene(
  { creases, width, height }: StepPattern,
  own: readonly ChangedCrease[]
): PaperScene {
  const linesOf = (role: CreaseRole, pen: PaperLineRole) =>
    creases.flatMap((crease) => (crease.role === role ? [lineOf(pen, crease)] : []));
  const edges = linesOf('edge', 'edge');
  const outline = outlineOf(edges);
  const items: PaperItem[] = [
    ...linesOf('flat', 'aux'),
    ...linesOf('mountain', 'mountain'),
    ...linesOf('valley', 'valley'),
    ...own.map((crease) =>
      lineOf(crease.letter === 'mountain' ? 'diagram-mountain' : 'diagram-valley', crease)
    ),
    ...edges,
  ];
  if (outline)
    items.unshift({
      kind: 'face',
      face: 0,
      side: 'front',
      rings: [outline],
      shade: 1,
      hidden: false,
    });
  return {
    bounds: { minX: -width / 2, minY: -height / 2, maxX: width / 2, maxY: height / 2 },
    sheet: Math.max(width, height),
    items,
  };
}

const at = ({ x, y }: Point): ScenePoint => [x, y];

const lineOf = (role: PaperLineRole, { from, to }: Ends): PaperLineItem => ({
  kind: 'line',
  role,
  a: at(from),
  b: at(to),
  onBoundary: [false, false],
  hidden: false,
});

/** A place edges meet, and the places they lead to. */
interface Corner {
  at: ScenePoint;
  leadsTo: Corner[];
}

/** The corner that each of `ends` is at: those of exact lines can miss each other by a hair. */
function cornersAt(ends: readonly ScenePoint[]): Corner[] {
  const index = new BoundsIndex(ends.map(([x, y]) => ({ minX: x, minY: y, maxX: x, maxY: y })));
  const corners: Corner[] = [];
  for (const [k, [x, y]] of ends.entries()) {
    if (corners[k]) continue;
    const corner: Corner = { at: [x, y], leadsTo: [] };
    for (const near of index.at(x, y, HAIRLINE)) corners[near] ??= corner;
  }
  return corners;
}

/**
 * The way round the outside of the sheet, from its topmost corner: at every
 * corner on by the edge that lies furthest out, so past cuts and holes. Null
 * where the edges enclose nothing.
 */
function outlineOf(edges: readonly PaperLineItem[]): ScenePoint[] | null {
  const corners = cornersAt(edges.flatMap(({ a, b }) => [a, b]));
  let first: Corner | null = null;
  for (let k = 0; k < corners.length; k += 2) {
    const [from, to] = [corners[k]!, corners[k + 1]!];
    if (from === to) continue;
    from.leadsTo.push(to);
    to.leadsTo.push(from);
    for (const corner of [from, to]) {
      if (!first || isAbove(corner.at, first.at)) first = corner;
    }
  }
  if (!first) return null;

  const ring: ScenePoint[] = [];
  let corner = first;
  // From the left, where the topmost corner has nothing.
  let cameFrom = -Math.PI;
  // No edge is walked twice the same way, so this is as long as a way round can be.
  for (let left = 2 * edges.length; left > 0; left -= 1) {
    ring.push(corner.at);
    const next = furthestOut(corner, cameFrom);
    cameFrom = direction(next, corner);
    corner = next;
    if (corner === first) return Math.abs(ringArea(ring)) > 0 ? ring : null;
  }
  return null;
}

/** Where `corner` leads that is the first past `cameFrom`, turning clockwise as the picture shows it; back that way last. */
function furthestOut(corner: Corner, cameFrom: number): Corner {
  const turn = (to: Corner) => {
    const turned = (direction(corner, to) - cameFrom + 4 * Math.PI) % (2 * Math.PI);
    return turned > 1e-9 ? turned : 2 * Math.PI;
  };
  return corner.leadsTo.reduce((best, to) => (turn(to) < turn(best) ? to : best));
}

function direction(from: Corner, to: Corner): number {
  return Math.atan2(to.at[1] - from.at[1], to.at[0] - from.at[0]);
}

function isAbove(a: ScenePoint, b: ScenePoint): boolean {
  return a[1] < b[1] || (a[1] === b[1] && a[0] < b[0]);
}
