/**
 * The crease pattern of a step that is only a picture, as a video draws one
 * above the model: the pattern its link keeps, on paper, as those read from
 * Fold are (`foldVideoPatternOf`). A link does not say which creases are the
 * step's own, so each is in the pen of what it is.
 */
import type { PaperLineItem, PaperScene, ScenePoint } from '../../lib/paper/paperScene';
import {
  patternScene,
  type PatternRoles,
  type TitleBlockPatternThumbnail,
} from '../pages/titleBlockContent';
import { ringArea } from '../zoom/zoomImprint';
import { distanceToSegment } from '../zoom/zoomModel';

/** Every line, the creases that lie flat too: the patterns before it and after it show them. */
const ROLES: PatternRoles = {
  edge: 'edge',
  mountain: 'mountain',
  valley: 'valley',
  unassigned: 'aux',
  aux: 'aux',
};

/** How near a crease ends to the sheet's edge to end on it, as a share of the sheet: a link's lines are rounded to .001. */
const ON_EDGE = 0.002;

/** Null where the link keeps no line. */
export function diagramVideoPattern(source: TitleBlockPatternThumbnail): PaperScene | null {
  const scene = patternScene(source, ROLES);
  if (!scene) return null;
  const lines = scene.items.filter((item): item is PaperLineItem => item.kind === 'line');
  const edges = lines.filter(({ role }) => role === 'edge');
  const outline = outlineOf(edges);
  if (!outline) return scene;
  const onEdge = (at: ScenePoint) =>
    edges.some(({ a, b }) => distanceToSegment(at, a, b) <= ON_EDGE * scene.sheet);
  return {
    ...scene,
    items: [
      { kind: 'face', face: 0, side: 'front', rings: [outline], shade: 1, hidden: false },
      ...lines.map(
        (line): PaperLineItem =>
          line.role === 'aux' ? { ...line, onBoundary: [onEdge(line.a), onEdge(line.b)] } : line
      ),
    ],
  };
}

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
