/**
 * The crease patterns of a diagram's steps that are only pictures, as a video
 * draws them next to the model: each the one the step's link keeps, on paper,
 * as those read from Fold are (`foldVideoPatternOf`). A link does not say
 * which creases are the step's own: they are what its pattern has that the
 * last one did not.
 */
import type { Ends } from '../../fold/sequence/creaseStretches';
import type { Point } from '../../lib/geometry';
import type {
  PaperItem,
  PaperLineItem,
  PaperLineRole,
  PaperScene,
  ScenePoint,
} from '../../lib/paper/paperScene';
import type { DiagramStep } from '../document/diagramDocument';
import { changedCreases, lengthOf, SPECK, type ChangedCrease } from '../foldLines/changedCreases';
import { drawnPattern, type CreaseRole, type StepPattern } from '../foldLines/stepPattern';
import { givesPattern } from '../pages/titleBlockContent';
import { ringArea } from '../zoom/zoomImprint';

/** Draws the patterns of a video's steps, asked for one after the other; null for a step whose link keeps none. */
export function diagramVideoPatterns(): (step: DiagramStep) => PaperScene | null {
  let last: StepPattern | null = null;
  let own: readonly ChangedCrease[] = [];
  return (step) => {
    const pattern = givesPattern(step) ? drawnPattern(step.source.thumbnail) : null;
    if (!pattern) return null;
    const added = newIn(pattern, last);
    // While the steps go on showing one pattern, it is drawn as it was first.
    if (!last || added.length > 0 || newIn(last, pattern).length > 0) own = added;
    last = pattern;
    return sceneOf(pattern, own);
  };
}

/**
 * What it takes to get from `last` to `now`: the folds that were not there or
 * went the other way or, where nothing is folded, the creases made. All of
 * `now` is new after none, or one of another design.
 */
function newIn(now: StepPattern, last: StepPattern | null): readonly ChangedCrease[] {
  const change =
    (last && changedCreases(last, now)) ?? changedCreases({ ...now, creases: [] }, now)!;
  const lines = (creases: readonly ChangedCrease[]) =>
    creases.filter((crease) => lengthOf(crease) > SPECK);
  const folds = lines([...change.folds, ...change.turned]);
  return folds.length > 0 ? folds : lines(change.creases);
}

/** The pattern on paper, the creases a step made of it over the rest: one it left flat is a valley, folded and unfolded. */
function sceneOf(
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

/**
 * The way round the outside of the sheet, from its topmost corner: at every
 * corner on by the edge that lies furthest out, so past cuts and holes. Null
 * where the edges enclose nothing.
 */
function outlineOf(edges: readonly PaperLineItem[]): ScenePoint[] | null {
  const corners = new Map<string, Corner>();
  const cornerAt = (at: ScenePoint): Corner => {
    const known = corners.get(at.join());
    if (known) return known;
    const corner = { at, leadsTo: [] };
    corners.set(at.join(), corner);
    return corner;
  };
  let first: Corner | null = null;
  for (const { a, b } of edges) {
    const [from, to] = [cornerAt(a), cornerAt(b)];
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
