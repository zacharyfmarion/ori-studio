/**
 * Creases of the sheet as lines on a step's picture: each where the picture
 * shows the paper it is on, lettered as the viewer sees it.
 *
 * - **Where the paper lies** is read from the faces the picture keeps
 *   (`zoom/zoomImprint.ts`), so nothing is folded again. A face showing its
 *   back shows a fold's other letter; a crease folded and unfolded is a
 *   valley fold from either side.
 * - **Only what is seen** (`shownStretches.ts`): a stretch another layer
 *   covers is not drawn. One that runs along that layer's edge is, on the edge.
 *   A line that shows only on a strip the spread opened on a layer behind
 *   says so (`bared`): most are ticks beside the line on the layer in front.
 * - **One fold is one line**, end to end, where the pattern or the layers cut
 *   it into pieces: put together where they lie before the layers are spread,
 *   and over the little a layer's edge moves along the line as they are.
 *   Where the spread moves a piece out of line, the line steps with it.
 *
 * Pure.
 */
import type { FoldLetter } from '../../fold/engine/foldEngineWire';
import type { SceneBounds } from '../../lib/paper/paperScene';
import type { PicturePoint } from '../annotate/annotationModel';
import { cutOf, uncoveredStretches, type Ends } from '../fold/creaseStretches';
import { boundsMeet, ringBounds, runsOver } from '../zoom/faceStretches';
import {
  facePlacement,
  faceSpreadMove,
  faceSpreadPieces,
  pointToPicture,
  type StepFaces,
} from '../zoom/zoomImprint';
import type { ChangedCrease } from './changedCreases';
import { lengthOf, pointAlong, shownStretches, type Run } from './shownStretches';

type Pt = PicturePoint;

export interface PlacedFoldLine {
  letter: FoldLetter;
  /** Its ends, in the picture's units. */
  from: PicturePoint;
  to: PicturePoint;
  /** The stretches of the sheet it is drawn for. */
  paper: readonly Ends[];
  /** Whether it shows only where the spread moved another layer off it. */
  bared: boolean;
}

/** How far past a face's rim, on the paper, a crease still lies on the face: a share of the sheet. */
const RIM = 1e-4;
/** The most a layer's piece of a fold may lie off one straight line drawn for the whole, or short of the next: a share of the picture. */
const ONE_LINE = 0.01;

/** A fold's line, or a piece of one, in the stored scene's px. */
interface Line {
  letter: FoldLetter;
  /** Where the picture draws it, and where it lies before the layers are spread. */
  drawn: Run;
  flat: Run;
  /** The pieces it is made of, as drawn, and the stretches of the sheet they are of. */
  pieces: readonly Run[];
  paper: readonly Ends[];
  bared: boolean;
}

const endsOf = ([a, b]: Run): Ends => ({ from: { x: a[0], y: a[1] }, to: { x: b[0], y: b[1] } });

/** A crease's letter on a face as it is seen: its other one on the back; a valley, folded and unfolded, from either side. */
function seenLetter(letter: FoldLetter | null, reflected: boolean): FoldLetter {
  if (letter === null) return 'valley';
  if (!reflected) return letter;
  return letter === 'valley' ? 'mountain' : 'valley';
}

/** How the creases lie on the paper of the picture's faces. */
export interface CreasesOnPaper {
  /** The paper's units in one of the creases': the sheet's longer side. */
  unit: number;
  /** The most a crease's end lies off its place, as `StepPattern.rounding`. */
  rounding: number;
}

/** What the picture is read by: its faces, and how near counts as at one place, in scene px. */
interface Reading {
  faces: StepFaces;
  /** Each face the kernel named: its ring on the paper, and the box it lies in. */
  paper: { face: number; ring: Pt[]; bounds: SceneBounds }[];
  unit: number;
  /** `LineOnLayer.beside`, for every line. */
  beside: readonly number[];
  /** Between two pieces of one line. */
  together: number;
  /** Off a straight line drawn for a whole fold, a piece of it; and between two that a spread parts. */
  off: number;
}

function readingOf(faces: StepFaces, { unit, rounding }: CreasesOnPaper): Reading {
  const { bounds, epsilon } = faces;
  const paper = faces.paper.flatMap((ring, face) =>
    ring.length < 3 ? [] : [{ face, ring, bounds: ringBounds(ring) }]
  );
  const scale = (paper[0] && facePlacement(faces, paper[0].face)?.scale) ?? 0;
  const rounded = rounding * unit * scale;
  return {
    faces,
    paper,
    unit,
    beside: rounded > 0 ? [4 * epsilon, 4 * epsilon + rounded] : [4 * epsilon],
    together: 2 * (epsilon + rounded),
    off: ONE_LINE * Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY),
  };
}

/** The pieces of a crease the picture shows, face by face. */
function seenPieces(reading: Reading, crease: ChangedCrease): Line[] {
  const { faces, paper, unit, beside } = reading;
  const lies: Run = [
    [crease.from.x * unit, crease.from.y * unit],
    [crease.to.x * unit, crease.to.y * unit],
  ];
  const [a, b] = lies;
  const length = lengthOf(lies);
  const rim = RIM * unit;
  if (!(length > rim)) return [];
  const way: Pt = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const box = ringBounds([a, b]);
  const pieces: Line[] = [];
  for (const { face, ring, bounds } of paper) {
    if (!boundsMeet(bounds, box, rim)) continue;
    for (const run of runsOver(ring, a, way, rim)) {
      const [start, end] = [Math.max(0, run[0] / length), Math.min(1, run[1] / length)];
      const place = (end - start) * length > rim ? facePlacement(faces, face) : null;
      if (!place) continue;
      const letter = seenLetter(crease.letter, place.reflected);
      const placed = (t: number) => place.apply(pointAlong(lies, t));
      for (const { from, to, ...piece } of faceSpreadPieces(
        faces,
        face,
        placed(start),
        placed(end)
      )) {
        const along = (share: number) =>
          start + (end - start) * (piece.start + (piece.end - piece.start) * share);
        const line = {
          face,
          drawn: [from, to],
          flat: [placed(along(0)), placed(along(1))],
        } as const;
        for (const { start: s, end: e, is } of shownStretches(faces, { ...line, beside })) {
          const flat: Run = [pointAlong(line.flat, s), pointAlong(line.flat, e)];
          const drawn: Run =
            typeof is === 'number'
              ? [faceSpreadMove(faces, is, flat[0]), faceSpreadMove(faces, is, flat[1])]
              : [pointAlong(line.drawn, s), pointAlong(line.drawn, e)];
          pieces.push({
            letter,
            drawn,
            flat,
            pieces: [drawn],
            paper: [cutOf(crease, [along(s), along(e)])],
            bared: is === 'bared',
          });
        }
      }
    }
  }
  return pieces;
}

/** How far apart two runs' nearest ends are. */
const gapBetween = (p: Run, q: Run): number =>
  Math.min(...p.flatMap((a) => q.map((b) => lengthOf([a, b]))));

/** Onto the straight line nearest to a line's pieces, each by its length: spread, its layers are a little out of line. */
function ontoLineThrough(pieces: readonly Run[]): (point: Pt) => Pt {
  const total = pieces.reduce((sum, piece) => sum + lengthOf(piece), 0);
  const mean = (of: (piece: Run) => number) =>
    pieces.reduce((sum, piece) => sum + of(piece) * lengthOf(piece), 0) / total;
  const middle = ([a, b]: Run, axis: 0 | 1) => (a[axis] + b[axis]) / 2;
  const [x, y] = [mean((piece) => middle(piece, 0)), mean((piece) => middle(piece, 1))];
  const centre = [x, y] as const;
  const moment = (i: 0 | 1, j: 0 | 1) =>
    mean((piece) => {
      const [a, b] = piece;
      const off = (middle(piece, i) - centre[i]) * (middle(piece, j) - centre[j]);
      return off + ((b[i] - a[i]) * (b[j] - a[j])) / 12;
    });
  const angle = Math.atan2(2 * moment(0, 1), moment(0, 0) - moment(1, 1)) / 2;
  const way: Pt = [Math.cos(angle), Math.sin(angle)];
  return (point) => {
    const along = (point[0] - x) * way[0] + (point[1] - y) * way[1];
    return [x + along * way[0], y + along * way[1]];
  };
}

/**
 * Two pieces that run on from one another before the layers are spread, as
 * one straight line from end to end; null for two that do not, or where that
 * line would leave one of its pieces. Spread, the layers show a little more
 * or less of each, so two that nearly meet as drawn run on as well.
 */
function joined({ faces, together, off }: Reading, p: Line, q: Line): Line | null {
  if (p.letter !== q.letter) return null;
  const [longer, other] = lengthOf(p.flat) >= lengthOf(q.flat) ? [p, q] : [q, p];
  const [origin, tip] = longer.flat;
  const length = lengthOf(longer.flat);
  if (!(length > 0)) return null;
  const way: Pt = [(tip[0] - origin[0]) / length, (tip[1] - origin[1]) / length];
  const along = ([x, y]: Pt) => (x - origin[0]) * way[0] + (y - origin[1]) * way[1];
  const away = ([x, y]: Pt) => Math.abs((x - origin[0]) * way[1] - (y - origin[1]) * way[0]);
  if (other.flat.some((end) => away(end) > together)) return null;
  const [s, t] = [along(other.flat[0]), along(other.flat[1])];
  const meet = Math.max(s, t) >= -together && Math.min(s, t) <= length + together;
  if (!meet && !(faces.spread && gapBetween(p.drawn, q.drawn) <= off)) return null;
  let [first, last] = [
    { at: 0, flat: origin, drawn: longer.drawn[0] },
    { at: length, flat: tip, drawn: longer.drawn[1] },
  ];
  for (const end of [0, 1] as const) {
    const at = end === 0 ? s : t;
    if (at < first.at) first = { at, flat: other.flat[end], drawn: other.drawn[end] };
    if (at > last.at) last = { at, flat: other.flat[end], drawn: other.drawn[end] };
  }
  const pieces = [...p.pieces, ...q.pieces];
  const straight = faces.spread ? ontoLineThrough(pieces) : (end: Pt) => end;
  const drawn: Run = [straight(first.drawn), straight(last.drawn)];
  if (!pieces.every((piece) => isWithin(piece, drawn, off))) return null;
  return {
    letter: p.letter,
    drawn,
    flat: [first.flat, last.flat],
    pieces,
    paper: [...p.paper, ...q.paper],
    bared: p.bared && q.bared,
  };
}

/** Whether both ends of a piece lie within `off` of the line through a run. */
function isWithin(piece: Run, [a, b]: Run, off: number): boolean {
  const length = lengthOf([a, b]);
  if (!(length > 0)) return false;
  return piece.every(
    ([x, y]) => Math.abs((x - a[0]) * (b[1] - a[1]) - (y - a[1]) * (b[0] - a[0])) <= off * length
  );
}

/** Pieces as whole lines. */
function wholeLines(reading: Reading, pieces: readonly Line[]): Line[] {
  const lines: Line[] = [];
  for (const piece of pieces) {
    let line = piece;
    for (let index = 0; index < lines.length; index += 1) {
      const both = joined(reading, lines[index]!, line);
      if (!both) continue;
      lines.splice(index, 1);
      line = both;
      // Longer now, it may reach one it did not.
      index = -1;
    }
    lines.push(line);
  }
  return lines;
}

/** The lines, longest first, without one drawn all along another of the other letter, as the folds of two layers that end at one edge can be. */
function apart({ together }: Reading, lines: readonly Line[]): Line[] {
  const kept: Line[] = [];
  for (const line of [...lines].sort((p, q) => lengthOf(q.drawn) - lengthOf(p.drawn))) {
    const others = kept.filter(({ letter }) => letter !== line.letter);
    const left = uncoveredStretches(
      endsOf(line.drawn),
      others.map(({ drawn }) => endsOf(drawn)),
      together
    );
    if (left.length > 0) kept.push(line);
  }
  return kept;
}

/** Where a step's picture shows `creases`, as lines drawn on it, longest first. */
export function placeFoldLines(
  faces: StepFaces,
  creases: readonly ChangedCrease[],
  onPaper: CreasesOnPaper
): PlacedFoldLine[] {
  const reading = readingOf(faces, onPaper);
  const pieces = creases.flatMap((crease) => seenPieces(reading, crease));
  return apart(reading, wholeLines(reading, pieces)).map(({ letter, drawn, paper, bared }) => ({
    letter,
    from: pointToPicture(faces, drawn[0]),
    to: pointToPicture(faces, drawn[1]),
    paper,
    bared,
  }));
}
