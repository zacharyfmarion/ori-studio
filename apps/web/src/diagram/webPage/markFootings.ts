/**
 * What each point of a mark is on: the layer it goes with when a reader opens
 * the layers of the picture it was drawn on (`diagram/player/markShifts.ts`).
 * By the app's own rule (`diagram/annotate/pieceUnder.ts`), but for a fold
 * line, which goes with the line of the paper it is drawn along at each of its
 * ends, and where an end is past the paper, with what it meets there first.
 *
 * Pure.
 */
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import { insideRing, pieceUnder } from '../annotate/pieceUnder';
import { placeOnPanel } from '../player/layerWays';
import type { PlanePoint, RecordedFooting, SheetPlace } from '../player/recordedDiagram';
import type { PaperPiece } from './picturedPaper';

/** A mark as it lies on its picture. */
export interface PlacedMark {
  points: readonly PlanePoint[];
  /** Whether it is a line, which can lie along one of the paper's. */
  isLine: boolean;
  /** How near one of the paper's lines is to be under it. */
  near: number;
}

/** What the points of any mark on a picture are on; null for a point off the paper. */
export type MarkFootings = (mark: PlacedMark) => (RecordedFooting | null)[];

/** A mark snapped to a corner is on it to the grid that pictures are kept on, as a share of the picture. */
const SNAPPED = 3e-4;
/** How much of a line, from one of its ends, tells what it is drawn along there. */
const NEAR_END = 0.08;
/** And how much of it a line of the paper has to go along with. */
const GOES_ALONG = 0.12;

interface Found {
  piece: PaperPiece;
  at: PlanePoint;
}

/** `pieces` are the paper's, the one in front first, in a picture that is `unit` wide or high. */
export function footingsOnPieces(
  paper: FoldMovingPaper,
  pieces: readonly PaperPiece[],
  unit: number
): MarkFootings {
  const places = new Map<number, SheetPlace>();
  const placeOn = (panel: number) => {
    const at = places.get(panel) ?? placeOnPanel(paper, panel);
    places.set(panel, at);
    return at;
  };
  const under = ([x, y]: PlanePoint): Found | null => {
    const piece = pieceUnder(pieces, { x, y }, SNAPPED * unit);
    return piece && { piece, at: [x, y] };
  };
  return ({ points, isLine, near }) =>
    points.map((end, k) => {
      const other = isLine && points.length === 2 ? points[1 - k]! : null;
      const found =
        (other && lineAlong(pieces, end, other, near)) ??
        under(end) ??
        (other && metFirst(pieces, end, other, under));
      return found && { at: found.at, sheet: placeOn(found.piece.panel) };
    });
}

/** The edge of the paper in front that a line goes along at its end; null where there is none, or other paper is over it. */
function lineAlong(
  pieces: readonly PaperPiece[],
  end: PlanePoint,
  other: PlanePoint,
  near: number
): Found | null {
  const long = distance(end, other);
  if (long === 0) return null;
  const [dx, dy] = [(other[0] - end[0]) / long, (other[1] - end[1]) / long];
  const onLine = { x: end[0] + NEAR_END * long * dx, y: end[1] + NEAR_END * long * dy };
  /** How far along the line a place is, as a share of it, and how far from it. */
  const fromEnd = ([x, y]: PlanePoint) => {
    const [u, v] = [x - end[0], y - end[1]];
    return { along: (u * dx + v * dy) / long, off: Math.abs(u * dy - v * dx) };
  };
  for (const piece of pieces) {
    const edge = edgesOf(piece).find((ends) => {
      const [a, b] = [fromEnd(ends[0]), fromEnd(ends[1])];
      return (
        Math.max(a.off, b.off) <= near &&
        Math.min(a.along, b.along) <= NEAR_END &&
        Math.max(a.along, b.along) >= GOES_ALONG
      );
    });
    if (edge) return { piece, at: nearestOn(edge, end) };
    if (insideRing(piece.ring, onLine) && roomIn(piece, [onLine.x, onLine.y]) > near) return null;
  }
  return null;
}

/** What a line that starts off the paper comes to first. */
function metFirst(
  pieces: readonly PaperPiece[],
  end: PlanePoint,
  other: PlanePoint,
  under: (at: PlanePoint) => Found | null
): Found | null {
  const [dx, dy] = [other[0] - end[0], other[1] - end[1]];
  const crossings = pieces.flatMap((piece) =>
    edgesOf(piece).flatMap(([[ax, ay], [bx, by]]) => {
      const across = dx * (by - ay) - dy * (bx - ax);
      if (across === 0) return [];
      const along = ((ax - end[0]) * (by - ay) - (ay - end[1]) * (bx - ax)) / across;
      const on = ((ax - end[0]) * dy - (ay - end[1]) * dx) / across;
      return along >= 0 && along <= 1 && on >= 0 && on <= 1 ? [along] : [];
    })
  );
  if (crossings.length === 0) return null;
  const first = Math.min(...crossings);
  return under([end[0] + first * dx, end[1] + first * dy]);
}

const edgesOf = ({ ring }: PaperPiece): (readonly [PlanePoint, PlanePoint])[] =>
  ring.map((corner, k) => [ring.at(k - 1)!, corner]);

const roomIn = (piece: PaperPiece, at: PlanePoint) =>
  Math.min(...edgesOf(piece).map((edge) => distance(nearestOn(edge, at), at)));

function nearestOn([[ax, ay], [bx, by]]: readonly [PlanePoint, PlanePoint], [x, y]: PlanePoint) {
  const [dx, dy] = [bx - ax, by - ay];
  const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.min(1, Math.max(0, along));
  return [ax + t * dx, ay + t * dy] as const;
}

const distance = ([x, y]: PlanePoint, [u, v]: PlanePoint) => Math.hypot(u - x, v - y);
