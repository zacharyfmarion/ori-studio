/**
 * What a line drawn with Collapse creases
 * (`implementation-plans/fold-collapse-new-creases.md`), worked out as it is
 * drawn, through the figure on screen, and kept as plain sheet stretches:
 *
 * |                     | Toggle off                                   | Crease through all layers                        |
 * | ------------------- | -------------------------------------------- | ------------------------------------------------ |
 * | On the folded pane  | The top layer where the line starts, as far as that layer lies flat along it | Every layer the line crosses |
 * | On the crease pattern | The line as drawn, clipped to the paper    | As drawn, and every layer lying on it in the folded figure |
 *
 * **Letters.** A layer facing the viewer takes the letter in hand, a layer
 * turned over the other one: every layer of a stack folded together bends
 * toward the viewer. On the crease pattern the letter in hand is the sheet's
 * front. An open (Auxiliary) line has no fold, but remembers a letter: valley
 * as seen, by the same rule. Every layer takes the angle in hand: a stack
 * folded part way together turns each layer as far
 * (`implementation-plans/fold-collapse-fold-angles.md`, D4).
 *
 * **Layers.** Each face the line crosses (the engine's test,
 * `crossedChord`) gives the line's chord inside it, mapped back to the sheet
 * through the face's map. Faces of one layer, which share their map, give one
 * stretch where their chords meet. This follows `fanGivenCreases`
 * (`fold/tools/vertex/fanGeometry.ts`).
 *
 * **Lines along lines.** A part of a stretch along a crease or crease mark
 * the paper has sets it (`sets`), a part along the paper's edge is dropped,
 * and a part along a new line already drawn re-letters it (`reletters`); only
 * the rest is new (`adds`). A line that would add and set nothing is refused,
 * as is one drawn on the crease pattern through all layers whose parts land
 * on one another in the folded figure needing opposite letters.
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../lib/geometry';
import type { FoldCollapseTo, FoldModelLine, SheetPoint } from '../document/foldSequenceDocument';
import type { FoldLetter } from '../engine/foldEngineWire';
import {
  alongLine,
  applyIsometry,
  chordOfConvex,
  lineThrough,
  pointOnLine,
  toPair,
  toPoint,
} from '../canvas/foldCanvasGeometry';
import {
  boxesMeet,
  collapseFacesOf,
  crossedChord,
  flatsInScene,
  flatsOnSheet,
  insideBeside,
  sameTransform,
  segmentBox,
  type CollapseFace,
  type CollapseFaces,
} from './creaseCollapseFaces';
import type { FoldCollapsePieceIndex } from './creaseCollapsePieces';
import { collapseLetterOnSheet, setPiece, type FoldCollapseHeld } from './creaseCollapsePicks';
import {
  MIN_FEATURE,
  SAME,
  intervalsJoined,
  intervalsLeft,
  mergeNewLines,
  newLinesRelettered,
  newLinesWith,
  overlapOn,
  partOf,
  sameFold,
  stretchAlong,
  stretchBoxesMeet,
  stretchLength,
  type FoldCollapseNewLine,
  type FoldCollapseStretch,
} from './creaseCollapseStretches';

/** Why a drawn line is refused. */
export type FoldCollapseLineRefusal = 'folds-onto-itself' | 'creases-nothing';

/** A crease the paper has that a drawn line sets, by its piece, and to what as the front reads it. */
export interface FoldCollapseLineSet {
  piece: number;
  to: FoldCollapseTo;
  /** How far, short of flat; absent folds it flat. */
  angle?: number;
}

/** What a drawn line does (see the module docs). Empty lists when it is refused. */
export interface FoldCollapseDrawn {
  /** The new stretches it adds, merged where they continue one another. */
  adds: readonly FoldCollapseNewLine[];
  /** The creases the paper has that it runs along, each set whole. */
  sets: readonly FoldCollapseLineSet[];
  /** The stretches of new lines already drawn that it runs along, as they become. */
  reletters: readonly FoldCollapseNewLine[];
  refused: FoldCollapseLineRefusal | null;
}

const refused = (reason: FoldCollapseLineRefusal): FoldCollapseDrawn => ({
  adds: [],
  sets: [],
  reletters: [],
  refused: reason,
});

/**
 * How a line is lettered: the letter as seen where it is drawn (the letter in
 * hand, or valley for an open line), whether it is open, and how far it folds
 * short of flat (absent: flat; an open line has none).
 */
interface Lettering {
  seen: FoldLetter;
  open: boolean;
  angle?: number;
}

const letteringOf = (to: FoldCollapseTo, angle: number | undefined): Lettering => ({
  seen: to === 'open' ? 'valley' : to,
  open: to === 'open',
  ...(to !== 'open' && angle !== undefined ? { angle } : {}),
});

/** A stretch on a layer that shows its front (`frontUp`) or its back, lettered as `lettering` is seen. */
function stretchOn(
  a: SheetPoint,
  b: SheetPoint,
  lettering: Lettering,
  frontUp: boolean
): FoldCollapseNewLine {
  const letter = collapseLetterOnSheet(lettering.seen, frontUp) as FoldLetter;
  if (lettering.open) return { a, b, to: 'open', letter };
  const { angle } = lettering;
  return { a, b, to: letter, letter, ...(angle !== undefined ? { angle } : {}) };
}

/** A line through two points, and where they lie along it; null when they are one point. */
function lineAlong(a: Point, b: Point): { line: FoldModelLine; t0: number; t1: number } | null {
  const line = lineThrough(a, b);
  return line ? { line, t0: alongLine(line, a), t1: alongLine(line, b) } : null;
}

/** One layer's chords along a line: faces that share a map, their intervals joined where they meet. */
interface LayerAlong {
  face: CollapseFace;
  intervals: [number, number][];
}

/** The chords along a line, gathered by layer and joined where they meet. */
function byLayer(chords: { face: CollapseFace; lo: number; hi: number }[]): LayerAlong[] {
  const layers: { face: CollapseFace; intervals: [number, number][] }[] = [];
  for (const { face, lo, hi } of chords) {
    const layer = layers.find((each) => sameTransform(each.face.transform, face.transform));
    if (layer) layer.intervals.push([lo, hi]);
    else layers.push({ face, intervals: [[lo, hi]] });
  }
  return layers.map(({ face, intervals }) => ({ face, intervals: intervalsJoined(intervals) }));
}

/** Each face's chord along a line of the folded pane within `[t0, t1]` (`crossedChord`). */
function chordsInScene(
  faces: CollapseFaces,
  line: FoldModelLine,
  t0: number,
  t1: number,
  box: readonly [number, number, number, number]
): { face: CollapseFace; lo: number; hi: number }[] {
  const chords: { face: CollapseFace; lo: number; hi: number }[] = [];
  for (const face of faces.faces) {
    if (!face?.box || !boxesMeet(box, face.box)) continue;
    const chord = crossedChord(face.outline, flatsInScene(face), line, t0, t1);
    if (chord) chords.push({ face, lo: chord[0], hi: chord[1] });
  }
  return chords;
}

/** The stretches every layer a segment of the folded pane crosses takes, lettered as `lettering` is seen. */
function everyLayer(faces: CollapseFaces, a: Point, b: Point, lettering: Lettering) {
  const along = lineAlong(a, b);
  if (!along) return [];
  const { line, t0, t1 } = along;
  return byLayer(chordsInScene(faces, line, t0, t1, segmentBox(a, b))).flatMap(
    ({ face, intervals }) =>
      intervals.map(([lo, hi]) =>
        stretchOn(
          toPair(applyIsometry(face.inverse, pointOnLine(line, lo))),
          toPair(applyIsometry(face.inverse, pointOnLine(line, hi))),
          lettering,
          face.frontUp
        )
      )
  );
}

/**
 * The face on top at a point of a line, and the line's chord in it. Where two
 * cells meet on the line, the top of the first whose paper the line runs
 * through rather than only along the side of: a line drawn along a flap's
 * edge creases the paper beside the flap, not the flap's edge.
 */
function topThere(
  faces: CollapseFaces,
  probe: Point,
  line: FoldModelLine,
  t0: number,
  t1: number
): { face: CollapseFace; chord: readonly [number, number] } | null {
  for (const cell of faces.stacks.cellsAt(probe, SAME)) {
    const top = faces.stacks.cells[cell]!.stack[0];
    const face = top === undefined ? null : faces.faces[top];
    const chord = face?.box ? crossedChord(face.outline, flatsInScene(face), line, t0, t1) : null;
    if (face && chord) return { face, chord };
  }
  return null;
}

/**
 * The stretch the top layer where a segment of the folded pane starts takes:
 * from the first point of the segment on the paper, along the face on top
 * there and the faces of its layer that continue it, to where that layer
 * ends — a folded edge, the paper's edge — or the segment does.
 */
function topLayer(faces: CollapseFaces, a: Point, b: Point, lettering: Lettering) {
  const along = lineAlong(a, b);
  if (!along) return [];
  const { line, t0, t1 } = along;
  const box = segmentBox(a, b);
  // Where the segment is on the paper: the scene's cells along it.
  let first = Infinity;
  const breaks: number[] = [];
  faces.stacks.cells.forEach((cell) => {
    if (!boxesMeet(box, [cell.box.minX, cell.box.minY, cell.box.maxX, cell.box.maxY])) return;
    const chord = chordOfConvex(cell.polygon, line, SAME);
    if (!chord) return;
    const lo = Math.max(chord[0], t0);
    const hi = Math.min(chord[1], t1);
    if (hi - lo <= SAME) return;
    first = Math.min(first, lo);
    breaks.push(lo, hi);
  });
  if (!Number.isFinite(first)) return [];
  const next = Math.min(t1, ...breaks.filter((t) => t > first + SAME));
  const probe = pointOnLine(line, (first + next) / 2);
  const start = topThere(faces, probe, line, t0, t1);
  if (!start) return [];
  const { face, chord } = start;
  const layer = chordsInScene(faces, line, t0, t1, box).filter((each) =>
    sameTransform(each.face.transform, face.transform)
  );
  const run = intervalsJoined(layer.map(({ lo, hi }) => [lo, hi] as const)).find(
    ([lo, hi]) => lo <= chord[1] && hi >= chord[0]
  );
  if (!run) return [];
  return [
    stretchOn(
      toPair(applyIsometry(face.inverse, pointOnLine(line, run[0]))),
      toPair(applyIsometry(face.inverse, pointOnLine(line, run[1]))),
      lettering,
      face.frontUp
    ),
  ];
}

/** A segment of the sheet clipped to the paper, as drawn, lettered from the front. */
function asDrawn(faces: CollapseFaces, a: Point, b: Point, lettering: Lettering) {
  const along = lineAlong(a, b);
  if (!along) return [];
  const { line, t0, t1 } = along;
  const box = segmentBox(a, b);
  const intervals: [number, number][] = [];
  for (const face of faces.faces) {
    if (!face?.ring || !face.sheetBox || !boxesMeet(box, face.sheetBox)) continue;
    const chord = chordOfConvex(face.ring, line, SAME);
    if (!chord) continue;
    const lo = Math.max(chord[0], t0);
    const hi = Math.min(chord[1], t1);
    if (hi - lo > SAME) intervals.push([lo, hi]);
  }
  return intervalsJoined(intervals).map(([lo, hi]) =>
    stretchOn(toPair(pointOnLine(line, lo)), toPair(pointOnLine(line, hi)), lettering, true)
  );
}

/**
 * The stretches every layer lying on a segment of the sheet takes in the
 * folded figure: each layer's part of the segment, seen there, creases every
 * layer its image crosses, lettered relative to the layer it was drawn on.
 */
function layersUnder(faces: CollapseFaces, a: Point, b: Point, lettering: Lettering) {
  const along = lineAlong(a, b);
  if (!along) return [];
  const { line, t0, t1 } = along;
  const box = segmentBox(a, b);
  const chords: { face: CollapseFace; lo: number; hi: number }[] = [];
  for (const face of faces.faces) {
    if (!face?.ring || !face.sheetBox || !boxesMeet(box, face.sheetBox)) continue;
    const chord = crossedChord(face.ring, flatsOnSheet(face), line, t0, t1);
    if (chord) chords.push({ face, lo: chord[0], hi: chord[1] });
  }
  return byLayer(chords).flatMap(({ face, intervals }) =>
    intervals.flatMap(([lo, hi]) =>
      everyLayer(
        faces,
        applyIsometry(face.transform, pointOnLine(line, lo)),
        applyIsometry(face.transform, pointOnLine(line, hi)),
        { ...lettering, seen: collapseLetterOnSheet(lettering.seen, face.frontUp) as FoldLetter }
      )
    )
  );
}

/** Whether two of the stretches lie on one another, needing different letters. */
function foldsOntoItself(stretches: readonly FoldCollapseNewLine[]): boolean {
  for (let i = 0; i < stretches.length; i += 1) {
    for (let j = i + 1; j < stretches.length; j += 1) {
      const p = stretches[i]!;
      const q = stretches[j]!;
      if ((sameFold(p, q) && p.letter === q.letter) || !stretchBoxesMeet(p, q)) continue;
      const along = stretchAlong(p, q);
      if (along && overlapOn(p, along) > MIN_FEATURE) return true;
    }
  }
  return false;
}

/** The parts of `stretch` along the stretches of `others` (`stretchAlong`), each as an interval of `stretch`. */
function alongEach<T extends FoldCollapseStretch>(
  stretch: FoldCollapseStretch,
  others: readonly T[],
  each: (other: T, interval: readonly [number, number], overlap: number) => void
) {
  for (const other of others) {
    if (!stretchBoxesMeet(stretch, other)) continue;
    const along = stretchAlong(stretch, other);
    if (!along) continue;
    const overlap = overlapOn(stretch, along);
    if (overlap > SAME) each(other, along, overlap);
  }
}

/** The stretches a line takes, split where they run along the paper's own lines and the new lines drawn (see the module docs). */
function alongLines(
  index: FoldCollapsePieceIndex,
  stretches: readonly FoldCollapseNewLine[]
): FoldCollapseDrawn {
  const own = index.pieces.flatMap((piece, k) =>
    piece.line === undefined ? [{ a: piece.sheet[0], b: piece.sheet[1], k }] : []
  );
  const edges = index.borders.map(([a, b]) => ({ a, b }));
  const adds: FoldCollapseNewLine[] = [];
  const sets = new Map<number, FoldCollapseLineSet>();
  const reletters: FoldCollapseNewLine[] = [];
  for (const stretch of mergeNewLines(stretches)) {
    const covered: (readonly [number, number])[] = [];
    alongEach(stretch, own, (piece, along, overlap) => {
      covered.push(along);
      if (overlap > MIN_FEATURE && !sets.has(piece.k))
        sets.set(piece.k, {
          piece: piece.k,
          to: stretch.to,
          ...(stretch.angle !== undefined ? { angle: stretch.angle } : {}),
        });
    });
    alongEach(stretch, edges, (_, along) => covered.push(along));
    alongEach(stretch, index.newLines, (_, along, overlap) => {
      covered.push(along);
      if (overlap <= MIN_FEATURE) return;
      const [a, b] = partOf(stretch, along[0], along[1]);
      reletters.push({ ...stretch, a, b });
    });
    for (const [lo, hi] of intervalsLeft(0, stretchLength(stretch), covered, MIN_FEATURE)) {
      const [a, b] = partOf(stretch, lo, hi);
      adds.push({ ...stretch, a, b });
    }
  }
  if (adds.length === 0 && sets.size === 0 && reletters.length === 0)
    return refused('creases-nothing');
  return {
    adds: mergeNewLines(adds),
    sets: [...sets.values()],
    reletters,
    refused: null,
  };
}

/**
 * What a line drawn from `a` to `b` on the folded pane (scene frame) with
 * `to` at `angle` in hand (absent: flat), as the viewer sees it, creases: the
 * top layer where it starts, or with `throughAll` every layer it crosses.
 * Ends off the paper are fine: the line is clipped to it.
 */
export function collapseLineOnFolded(
  index: FoldCollapsePieceIndex,
  a: Point,
  b: Point,
  to: FoldCollapseTo,
  throughAll: boolean,
  angle?: number
): FoldCollapseDrawn {
  const faces = collapseFacesOf(index.shown);
  const lettering = letteringOf(to, angle);
  const stretches = throughAll
    ? everyLayer(faces, a, b, lettering)
    : topLayer(faces, a, b, lettering);
  return alongLines(index, stretches);
}

/**
 * What a line drawn from `a` to `b` on the crease pattern (sheet frame) with
 * `to` at `angle` in hand (absent: flat), as the sheet's front reads it,
 * creases: the line as drawn, clipped to the paper, and with `throughAll`
 * every layer lying on it in the folded figure. Refused when, through all
 * layers, two parts land on one another needing different letters.
 */
export function collapseLineOnCreasePattern(
  index: FoldCollapsePieceIndex,
  a: Point,
  b: Point,
  to: FoldCollapseTo,
  throughAll: boolean,
  angle?: number
): FoldCollapseDrawn {
  const faces = collapseFacesOf(index.shown);
  const lettering = letteringOf(to, angle);
  const drawn = asDrawn(faces, a, b, lettering);
  if (!throughAll) return alongLines(index, drawn);
  const stretches = [...drawn, ...layersUnder(faces, a, b, lettering)];
  return foldsOntoItself(stretches) ? refused('folds-onto-itself') : alongLines(index, stretches);
}

/**
 * What Collapse holds after a drawn line (`collapseLineOnFolded`,
 * `collapseLineOnCreasePattern`) is taken: its sets set the creases it runs
 * along, its re-letters change the new lines it runs along, and its adds are
 * drawn. A refused line changes nothing. The same object when nothing changes.
 */
export function collapseApplyLine(
  held: FoldCollapseHeld,
  index: FoldCollapsePieceIndex,
  drawn: FoldCollapseDrawn
): FoldCollapseHeld {
  if (drawn.refused) return held;
  let picks = held.picks;
  for (const { piece, to, angle } of drawn.sets) {
    const set = index.pieces[piece];
    if (set) picks = setPiece(picks, set, to, angle);
  }
  let lines = held.lines;
  for (const stretch of drawn.reletters) lines = newLinesRelettered(lines, stretch);
  lines = newLinesWith(lines, drawn.adds);
  return picks === held.picks && lines === held.lines ? held : { picks, lines };
}

/** A stretch of the sheet where the folded pane draws it: through one face, and whether that face is on top there. */
export interface FoldCollapseStretchImage {
  scene: readonly [Point, Point];
  visible: boolean;
  frontUp: boolean;
}

/**
 * Where the folded pane draws a stretch of the sheet — a line being drawn on
 * the crease pattern, before it is a piece: its part in each face of the scene
 * on screen, through that face, seen where the face is on top.
 */
export function collapseStretchImages(
  index: FoldCollapsePieceIndex,
  a: SheetPoint,
  b: SheetPoint
): FoldCollapseStretchImage[] {
  const faces = collapseFacesOf(index.shown);
  const p = toPoint(a);
  const q = toPoint(b);
  const along = lineAlong(p, q);
  if (!along) return [];
  const { line, t0, t1 } = along;
  const box = segmentBox(p, q);
  const images: (FoldCollapseStretchImage & { lo: number; hi: number })[] = [];
  for (const face of faces.faces) {
    if (!face?.ring || !face.sheetBox || !boxesMeet(box, face.sheetBox)) continue;
    const chord = chordOfConvex(face.ring, line, SAME);
    if (!chord) continue;
    const lo = Math.max(chord[0], t0);
    const hi = Math.min(chord[1], t1);
    if (hi - lo <= SAME) continue;
    const middle = pointOnLine(line, (lo + hi) / 2);
    const map = (t: number) => applyIsometry(face.transform, pointOnLine(line, t));
    const seenAt = applyIsometry(face.transform, insideBeside(face.ring, middle));
    const image = {
      scene: [map(lo), map(hi)] as const,
      visible: faces.topAt(seenAt) === face.face,
      frontUp: face.frontUp,
      lo,
      hi,
    };
    // Along a crease two faces share, both give the same part of the sheet: one image, seen if either is.
    // Parts of different layers that only land in one place stay apart.
    const same = images.find(
      (other) => Math.abs(other.lo - lo) <= SAME && Math.abs(other.hi - hi) <= SAME
    );
    if (!same) images.push(image);
    else if (image.visible && !same.visible) Object.assign(same, image);
  }
  return images.map(({ scene, visible, frontUp }) => ({ scene, visible, frontUp }));
}
