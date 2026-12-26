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
 * - **On past its ends**, where two flaps only meet along it and the next step
 *   folds one onto the other over it (`foldedSheet.ts`): neither is creased
 *   there, but a page of the model turned over is one fold from end to end.
 * - **On the crease over it**, for one made under a layer, all along a crease
 *   it has already: the two are folded and unfolded together.
 *
 * Pure.
 */
import type { FoldLetter } from '../../fold/engine/foldEngineWire';
import { lineThrough, mirroredIn } from '../../fold/canvas/foldCanvasGeometry';
import {
  cutOf,
  uncoveredStretches,
  type Ends,
  type Stretch,
} from '../../fold/sequence/creaseStretches';
import { BoundsIndex } from '../../lib/boundsIndex';
import type { Point } from '../../lib/geometry';
import type { SceneBounds } from '../../lib/paper/paperScene';
import type { PicturePoint } from '../annotate/annotationModel';
import { boundsMeet, cutsAlong, partsBetween, ringBounds, runsOver } from '../zoom/faceStretches';
import {
  facePlacement,
  faceSpreadMove,
  faceSpreadPieces,
  pointToPicture,
  topUnspread,
  type StepFaces,
} from '../zoom/zoomImprint';
import { boundsOf, type ChangedCrease } from './changedCreases';
import type { FoldedSheet } from './foldedSheet';
import { besideRun, lengthOf, pointAlong, shownStretches, type Run } from './shownStretches';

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
/** The most two layers folded onto one another over a line may lie off each other: a share of the sheet. */
const ONTO = 3e-3;
/** Three places of a layer, from one of it, in shares of the sheet: where they lie says where it all does. */
const PLACES = [
  [0, 0],
  [0.25, 0],
  [0, 0.25],
] as const;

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
/** A point of the picture's paper as one of the sheet's. */
const onSheet = ([x, y]: Pt, unit: number): Point => ({ x: x / unit, y: y / unit });
/** A stretch of a stretch. */
const within = ([start, end]: Stretch, [s, e]: Stretch): Stretch => [
  start + (end - start) * s,
  start + (end - start) * e,
];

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
  /** For new folds, the sheet as the next step folds it: their lines run on where flaps turn over them. */
  folded?: FoldedSheet;
  /** For new creases, those that lie flat on the sheet already: a line goes on the one over it. */
  had?: readonly Ends[];
}

/** A face's ring, on the paper or in the picture, and the box it lies in. */
interface FaceRing {
  face: number;
  ring: readonly Pt[];
  bounds: SceneBounds;
}

const faceRings = (rings: readonly Pt[][]): FaceRing[] =>
  rings.flatMap((ring, face) =>
    ring.length < 3 ? [] : [{ face, ring, bounds: ringBounds(ring) }]
  );

/** What the picture is read by: its faces, and how near counts as at one place, in scene px. */
interface Reading {
  faces: StepFaces;
  /** The faces the kernel named, on the paper. */
  paper: readonly FaceRing[];
  unit: number;
  /** As in {@link CreasesOnPaper}. */
  folded: FoldedSheet | undefined;
  /** `LineOnLayer.beside`, for every line, and the farthest of them. */
  beside: readonly number[];
  reach: number;
  /** Farther than the picture is across. */
  across: number;
  /** Between two pieces of one line, and that as a share of the sheet. */
  together: number;
  togetherOnSheet: number;
  /** Off a straight line drawn for a whole fold, a piece of it; and between two that a spread parts. */
  off: number;
}

function readingOf(faces: StepFaces, { unit, rounding, folded }: CreasesOnPaper): Reading {
  const { bounds, epsilon } = faces;
  const [width, height] = [bounds.maxX - bounds.minX, bounds.maxY - bounds.minY];
  const paper = faceRings(faces.paper);
  const scale = (paper[0] && facePlacement(faces, paper[0].face)?.scale) ?? 0;
  const rounded = rounding * unit * scale;
  const together = 2 * (epsilon + rounded);
  return {
    faces,
    paper,
    unit,
    folded,
    beside: rounded > 0 ? [4 * epsilon, 4 * epsilon + rounded] : [4 * epsilon],
    reach: 4 * epsilon + rounded,
    across: width + height,
    together,
    togetherOnSheet: together / (unit * scale),
    off: ONE_LINE * Math.max(width, height),
  };
}

/** A crease where it lies on one of the picture's faces. */
interface OnFace {
  face: number;
  letter: FoldLetter;
  /** The stretch of the crease on it, and where that lies before the layers are spread. */
  on: Stretch;
  flat: Run;
}

/** The stretches of a segment that lie on faces, by their rings: longer than `rim`, and within it of the ring. */
function onRings(
  rings: readonly FaceRing[],
  [a, b]: Run,
  rim: number
): { face: number; on: Stretch }[] {
  const length = lengthOf([a, b]);
  if (!(length > rim)) return [];
  const way: Pt = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const box = ringBounds([a, b]);
  return rings.flatMap(({ face, ring, bounds }) => {
    if (!boundsMeet(bounds, box, rim)) return [];
    return runsOver(ring, a, way, rim)
      .map(([start, end]) => [Math.max(0, start / length), Math.min(1, end / length)] as const)
      .filter(([start, end]) => (end - start) * length > rim)
      .map((on) => ({ face, on }));
  });
}

/** A crease face by face, hidden or not. */
function onFaces({ faces, paper, unit }: Reading, crease: ChangedCrease): OnFace[] {
  const lies: Run = [
    [crease.from.x * unit, crease.from.y * unit],
    [crease.to.x * unit, crease.to.y * unit],
  ];
  return onRings(paper, lies, RIM * unit).flatMap(({ face, on }): OnFace[] => {
    const place = facePlacement(faces, face);
    if (!place) return [];
    const letter = seenLetter(crease.letter, place.reflected);
    const flat: Run = [place.apply(pointAlong(lies, on[0])), place.apply(pointAlong(lies, on[1]))];
    return [{ face, letter, on, flat }];
  });
}

/** The stretch of the sheet that lies along a run of the unspread picture, on one of its faces; null for one the kernel did not name. */
function sheetAlong({ faces, unit }: Reading, face: number, [a, b]: Run): Ends | null {
  const place = facePlacement(faces, face);
  return place && { from: onSheet(place.invert(a), unit), to: onSheet(place.invert(b), unit) };
}

/** The pieces the picture shows of a crease on one of its faces. */
function seenPieces(
  { faces, beside }: Reading,
  crease: ChangedCrease,
  { face, letter, on, flat: lies }: OnFace
): Line[] {
  return faceSpreadPieces(faces, face, ...lies).flatMap(({ from, to, start, end }) => {
    const run: Run = [from, to];
    const flat: Run = [pointAlong(lies, start), pointAlong(lies, end)];
    return shownStretches(faces, { face, drawn: run, flat, beside }).map(
      ({ start: s, end: e, is }): Line => {
        const shown: Run = [pointAlong(flat, s), pointAlong(flat, e)];
        const drawn: Run =
          typeof is === 'number'
            ? alongEdge(faces, is, shown)
            : [pointAlong(run, s), pointAlong(run, e)];
        return {
          letter,
          drawn,
          flat: shown,
          pieces: [drawn],
          paper: [cutOf(crease, within(on, within([start, end], [s, e])))],
          bared: is === 'bared',
        };
      }
    );
  });
}

/** A line where the edge of a layer that runs along it is drawn. */
const alongEdge = (faces: StepFaces, layer: number, [from, to]: Run): Run => [
  faceSpreadMove(faces, layer, from),
  faceSpreadMove(faces, layer, to),
];

/**
 * The creases of `had` that `made` lie over or under in the picture, on
 * whatever layers, from end to end: a line on part of one would stop in the
 * middle of its layer. They are looked for from the few that are new, along
 * the paper of each layer there. A sheet has thousands.
 */
function creasedWith(
  reading: Reading,
  made: readonly ChangedCrease[],
  had: readonly Ends[]
): ChangedCrease[] {
  if (made.length === 0 || had.length === 0) return [];
  const { faces, togetherOnSheet: near } = reading;
  const layers = faceRings(faces.unspread);
  const along = made
    .flatMap((crease) => onFaces(reading, crease))
    .flatMap(({ flat }) =>
      onRings(layers, flat, faces.epsilon).flatMap(({ face, on: [start, end] }) => {
        const run: Run = [pointAlong(flat, start), pointAlong(flat, end)];
        return sheetAlong(reading, face, run) ?? [];
      })
    );
  const index = new BoundsIndex(had.map((crease) => boundsOf(crease, near)));
  const beside = new Set(along.flatMap((stretch) => index.intersecting(boundsOf(stretch))));
  return [...beside]
    .map((id) => had[id]!)
    .filter((crease) => uncoveredStretches(crease, along, near).length === 0)
    .map((crease) => ({ ...crease, letter: null }));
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

/**
 * Creases as the lines the picture shows of them: whole on each layer, then
 * over the ones beside it. The strip a spread opens behind a layer, joined to
 * the half of it that is nearer, would keep the other half apart.
 */
function seenLines(reading: Reading, creases: readonly ChangedCrease[]): Line[] {
  const onLayers: Line[][] = [];
  for (const crease of creases)
    for (const on of onFaces(reading, crease))
      (onLayers[on.face] ??= []).push(...seenPieces(reading, crease, on));
  return wholeLines(
    reading,
    onLayers.flatMap((pieces) => wholeLines(reading, pieces))
  );
}

/** The layer on top `by` px to a side of a line, before the layers are spread, and the place of the sheet there. */
function topBeside({ faces, unit }: Reading, run: Run, share: number, by: number) {
  const at = besideRun(run, share, by);
  const face = topUnspread(faces, at);
  const place = face === null ? null : facePlacement(faces, face);
  if (face === null || !place) return null;
  return { face, place, on: onSheet(place.invert(at), unit) };
}

/**
 * The flap in front, of two that meet along a line where the next step folds
 * one onto the other over it. Null where none meet, one layer running on
 * across the line, and where the two do anything else.
 */
function flapTurnedOver(reading: Reading, run: Run, share: number): number | null {
  const { faces, unit, reach, folded } = reading;
  const held = topBeside(reading, run, share, reach);
  const moved = topBeside(reading, run, share, -reach);
  if (!held || !moved || held.face === moved.face) return null;
  const next = folded?.(held.on, moved.on);
  const { from, to } = endsOf(run);
  const line = lineThrough(from, to);
  if (!next || !line) return null;
  const isTurnedOver = PLACES.every(([dx, dy]) => {
    const place: Point = { x: moved.on.x + dx, y: moved.on.y + dy };
    const [x, y] = moved.place.apply([place.x * unit, place.y * unit]);
    const over = mirroredIn(line, { x, y });
    const on = onSheet(held.place.invert([over.x, over.y]), unit);
    const then = next(place);
    return Math.hypot(on.x - then.x, on.y - then.y) <= ONTO;
  });
  if (!isTurnedOver) return null;
  const isInFront = faces.order.indexOf(held.face) > faces.order.indexOf(moved.face);
  return isInFront ? held.face : moved.face;
}

/** How a fold's line goes on from its end, away from its start: along the flaps turned over it, up to the next of `lines`. */
function goingOn(
  reading: Reading,
  letter: FoldLetter,
  [start, end]: Run,
  lines: readonly Line[]
): Line[] {
  const { faces, reach, across, together } = reading;
  const ahead: Run = [end, pointAlong([start, end], 1 + across / lengthOf([start, end]))];
  const others = lines.map(({ flat }) => endsOf(flat));
  const [free] = uncoveredStretches(endsOf(ahead), others, together);
  if (!free || free[0] * across > together) return [];
  const run: Run = [end, pointAlong(ahead, free[1])];
  let goesOn = true;
  const flaps = partsBetween(
    cutsAlong(faces, ...run, 'unspread', reach),
    faces.epsilon / lengthOf(run),
    (share) => {
      const flap = goesOn ? flapTurnedOver(reading, run, share) : null;
      goesOn = flap !== null;
      return flap;
    }
  );
  return flaps.map((part): Line => {
    const flat: Run = [pointAlong(run, part.start), pointAlong(run, part.end)];
    const drawn = alongEdge(faces, part.is, flat);
    const paper = [sheetAlong(reading, part.is, flat)!];
    return { letter, drawn, flat, pieces: [drawn], paper, bared: false };
  });
}

/** Folds' lines from end to end, the longest first: where two would go on into one another it is that one. */
function toTheirEnds(reading: Reading, seen: readonly Line[]): Line[] {
  if (!reading.folded) return [...seen];
  const lines = [...seen];
  const folds = seen.filter(({ bared }) => !bared);
  for (const { letter, flat } of folds.sort((p, q) => lengthOf(q.flat) - lengthOf(p.flat))) {
    lines.push(...goingOn(reading, letter, flat, lines));
    lines.push(...goingOn(reading, letter, [flat[1], flat[0]], lines));
  }
  return wholeLines(reading, lines);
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
  const drawn = [...creases, ...creasedWith(reading, creases, onPaper.had ?? [])];
  const lines = toTheirEnds(reading, seenLines(reading, drawn));
  return apart(reading, lines).map(({ letter, drawn: [from, to], paper, bared }) => ({
    letter,
    from: pointToPicture(faces, from),
    to: pointToPicture(faces, to),
    paper,
    bared,
  }));
}
