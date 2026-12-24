/**
 * Creases of the sheet as lines on a step's picture: each where the picture
 * shows the paper it is on, lettered as the viewer sees it.
 *
 * - **Where the paper lies** is read from the faces the picture keeps
 *   (`zoom/zoomImprint.ts`), so nothing is folded again. A face showing its
 *   back shows a fold's other letter; a crease folded and unfolded is a
 *   valley fold from either side.
 * - **Only what is seen**: a stretch another layer covers is not drawn. One
 *   along the edge of the layer over it is, since the paper shows beside it.
 * - **One fold is one line**, end to end, where the pattern or the layers cut
 *   it into pieces: put together where they lie before the layers are spread.
 *   Where the spread moves a piece out of line, the line steps with it.
 *
 * Pure.
 */
import type { FoldLetter } from '../../fold/engine/foldEngineWire';
import type { SceneBounds } from '../../lib/paper/paperScene';
import type { PicturePoint } from '../annotate/annotationModel';
import { cutOf, uncoveredStretches, type Ends } from '../fold/creaseStretches';
import { boundsMeet, partsOver, ringBounds, runsOver } from '../zoom/faceStretches';
import {
  facePlacement,
  faceSpreadPieces,
  pointToPicture,
  topDrawn,
  type StepFaces,
} from '../zoom/zoomImprint';
import type { ChangedCrease } from './changedCreases';

type Pt = PicturePoint;
/** A line, from one end to the other. */
type Run = readonly [Pt, Pt];

export interface PlacedFoldLine {
  letter: FoldLetter;
  /** Its ends, in the picture's units. */
  from: PicturePoint;
  to: PicturePoint;
  /** The stretches of the sheet it is drawn for. */
  paper: readonly Ends[];
}

/** How far past a face's rim, on the paper, a crease still lies on the face: a share of the sheet. */
const RIM = 1e-4;
/** The most a layer's piece of a fold may lie off one straight line drawn for the whole: a share of the picture. */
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
}

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
const lengthOf = ([a, b]: Run) => Math.hypot(b[0] - a[0], b[1] - a[1]);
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
  /** How far to either side of a line its paper is looked for: past the edge of a layer that runs along it. */
  beside: readonly number[];
  /** Between two pieces of one line. */
  together: number;
  /** Off a straight line drawn for a whole fold, a piece of it. */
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

/** The stretches of a drawn line a layer shows, as shares of it: where it is the top one beside the line. */
function shownBeside({ faces, beside }: Reading, face: number, from: Pt, to: Pt) {
  const length = lengthOf([from, to]) || 1;
  const across: Pt = [(from[1] - to[1]) / length, (to[0] - from[0]) / length];
  const isTop = ([x, y]: Pt, by: number) =>
    topDrawn(faces, [x + across[0] * by, y + across[1] * by]) === face;
  const shows = (middle: Pt) => beside.some((by) => isTop(middle, by) || isTop(middle, -by));
  return partsOver(faces, from, to, shows, Math.max(...beside));
}

/** The pieces of a crease the picture shows, face by face. */
function seenPieces(reading: Reading, crease: ChangedCrease): Line[] {
  const { faces, paper, unit } = reading;
  const [a, b]: Run = [
    [crease.from.x * unit, crease.from.y * unit],
    [crease.to.x * unit, crease.to.y * unit],
  ];
  const length = lengthOf([a, b]);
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
      const flat = (t: number) => place.apply(lerp(a, b, t));
      for (const piece of faceSpreadPieces(faces, face, flat(start), flat(end))) {
        const along = (share: number) =>
          start + (end - start) * (piece.start + (piece.end - piece.start) * share);
        for (const [s, e] of shownBeside(reading, face, piece.from, piece.to)) {
          const drawn: Run = [lerp(piece.from, piece.to, s), lerp(piece.from, piece.to, e)];
          pieces.push({
            letter,
            drawn,
            flat: [flat(along(s)), flat(along(e))],
            pieces: [drawn],
            paper: [cutOf(crease, [along(s), along(e)])],
          });
        }
      }
    }
  }
  return pieces;
}

/**
 * Two pieces that run on from one another before the layers are spread, as
 * one line from end to end; null for two that do not, or where that line
 * would leave one of its pieces.
 */
function joined({ together, off }: Reading, p: Line, q: Line): Line | null {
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
  if (Math.max(s, t) < -together || Math.min(s, t) > length + together) return null;
  let [first, last] = [
    { at: 0, flat: origin, drawn: longer.drawn[0] },
    { at: length, flat: tip, drawn: longer.drawn[1] },
  ];
  for (const end of [0, 1] as const) {
    const at = end === 0 ? s : t;
    if (at < first.at) first = { at, flat: other.flat[end], drawn: other.drawn[end] };
    if (at > last.at) last = { at, flat: other.flat[end], drawn: other.drawn[end] };
  }
  const drawn: Run = [first.drawn, last.drawn];
  const pieces = [...p.pieces, ...q.pieces];
  if (!pieces.every((piece) => isWithin(piece, drawn, off))) return null;
  return {
    letter: p.letter,
    drawn,
    flat: [first.flat, last.flat],
    pieces,
    paper: [...p.paper, ...q.paper],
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
  return apart(reading, wholeLines(reading, pieces)).map(({ letter, drawn, paper }) => ({
    letter,
    from: pointToPicture(faces, drawn[0]),
    to: pointToPicture(faces, drawn[1]),
    paper,
  }));
}
