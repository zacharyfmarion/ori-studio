/**
 * What Collapse picks (`implementation-plans/fold-collapse-existing-creases.md`,
 * `implementation-plans/fold-collapse-new-creases.md`): the stretches of
 * lines a click can set.
 *
 * A piece is part of a crease of the state (an edge of its face graph, a fold
 * or a flat crease), of a crease mark, or of a new line Collapse has drawn.
 * Each line is cut wherever another crosses it or ends on it: there the two
 * sides can fold differently (a diagonal valley on one side of where pinches
 * end, mountain on the other; a reverse fold changes a crease's letter where
 * the new line meets it). Two creases never cut one another, since the face
 * graph already ends them where they meet. The border is no piece. Every
 * piece is named by its sheet ends, which is what a Collapse step stores
 * (`FoldCollapseCrease`).
 *
 * Where a piece is on each pane:
 *
 * - **The crease pattern** draws it in sheet coordinates, every layer.
 * - **The folded pane** draws it through each face of the scene on screen
 *   it lies on (the step on screen, or the Collapse it previews: the same
 *   sheet, other faces); an image is clicked only where its face is on top,
 *   as the paper the viewer sees. On a 3D preview the scene is one plane's
 *   (`creaseCollapsePlaced.ts`), and each image is drawn, and clicked, where
 *   the picture shows it and the eye sees it ({@link FoldCollapsePlacing}).
 *
 * Pure: no React, no store, no engine.
 */
import { LineHitIndex } from '../../cp-workspace/picking/lineHitIndex';
import type { Point } from '../../lib/geometry';
import type { FoldCollapseTo, SheetPoint } from '../document/foldSequenceDocument';
import type { FoldLetter, FoldScene } from '../engine/foldEngineWire';
import { applyIsometry, insideConvex, toPair, toPoint } from '../canvas/foldCanvasGeometry';
import type { FoldPaneId } from '../canvas/foldPicking';
import { collapseFacesOf, insideBeside, segmentBox, boxesMeet } from './creaseCollapseFaces';
import {
  MIN_FEATURE,
  SAME,
  overlapOn,
  stretchAlong,
  type FoldCollapseNewLine,
} from './creaseCollapseStretches';

/** One stretch a click sets (see the module docs). */
export interface FoldCollapsePiece {
  /** Its sheet ends. */
  sheet: readonly [SheetPoint, SheetPoint];
  /** What it is now: folded with its letter, or open (a flat crease, or a crease mark). */
  now: FoldCollapseTo;
  /** The letter it has, folded, or remembers, flat. */
  letter: FoldLetter;
  /** A crease mark's, beside the face graph. */
  mark: boolean;
  /** Part of a new line Collapse has drawn: its index among them. Absent for the paper's own lines. */
  line?: number;
  /**
   * A new line's angle, when it folds short of flat. The paper's own creases
   * have none: a Collapse's step is flat (`implementation-plans/fold-collapse-fold-angles.md`, D13).
   */
  angle?: number;
}

interface Line {
  a: Point;
  b: Point;
  now: FoldCollapseTo;
  letter: FoldLetter;
  mark: boolean;
  line?: number;
  angle?: number;
  /** Beside the face graph (a crease mark, a new line): cut by every line, and cuts every line. */
  loose: boolean;
  box: readonly [number, number, number, number];
}

/** Where `p` lies along a–b as a fraction, when it lies on the segment strictly inside it; null otherwise. */
function strictlyOn(a: Point, b: Point, p: Point): number | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length <= SAME) return null;
  const off = Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / length;
  if (off > SAME) return null;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (length * length);
  return t * length > SAME && (1 - t) * length > SAME ? t : null;
}

/** Where two segments cross strictly inside both, as a fraction along the first; null for none. */
function crossing(a: Point, b: Point, c: Point, d: Point): number | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const denom = r.x * s.y - r.y * s.x;
  const scale = Math.hypot(r.x, r.y) * Math.hypot(s.x, s.y);
  if (scale === 0 || Math.abs(denom) <= 1e-12 * scale) return null;
  const q = { x: c.x - a.x, y: c.y - a.y };
  const t = (q.x * s.y - q.y * s.x) / denom;
  const u = (q.x * r.y - q.y * r.x) / denom;
  const lr = Math.hypot(r.x, r.y);
  const ls = Math.hypot(s.x, s.y);
  const inside = (v: number, length: number) => v * length > SAME && (1 - v) * length > SAME;
  return inside(t, lr) && inside(u, ls) ? t : null;
}

function lineOf(a: Point, b: Point, rest: Omit<Line, 'a' | 'b' | 'box'>): Line {
  return { a, b, ...rest, box: segmentBox(a, b) };
}

/**
 * The state's pieces with `newLines` drawn on it (see the module docs):
 * creases first in edge order, then the crease marks', then the new lines'.
 */
export function collapsePieces(
  scene: FoldScene,
  newLines: readonly FoldCollapseNewLine[] = []
): FoldCollapsePiece[] {
  const lines: Line[] = [];
  for (const crease of scene.creases) {
    if (crease.kind === 'border' || !crease.letter) continue;
    lines.push(
      lineOf(crease.from, crease.to, {
        now: crease.kind === 'fold' ? crease.letter : 'open',
        letter: crease.letter,
        mark: false,
        loose: false,
      })
    );
  }
  for (const mark of scene.crease_marks ?? []) {
    lines.push(
      lineOf(mark.from, mark.to, { now: 'open', letter: mark.letter, mark: true, loose: true })
    );
  }
  newLines.forEach((drawn, k) => {
    lines.push(
      lineOf(toPoint(drawn.a), toPoint(drawn.b), {
        now: drawn.to,
        letter: drawn.letter,
        mark: false,
        line: k,
        ...(drawn.angle === undefined ? {} : { angle: drawn.angle }),
        loose: true,
      })
    );
  });
  const loose = lines.filter((line) => line.loose);
  const pieces: FoldCollapsePiece[] = [];
  for (const line of lines) {
    const cuts = [0, 1];
    for (const other of line.loose ? lines : loose) {
      if (other === line || !boxesMeet(line.box, other.box)) continue;
      // Where the other ends on this line, and where the two cross.
      for (const end of [other.a, other.b]) {
        const t = strictlyOn(line.a, line.b, end);
        if (t !== null) cuts.push(t);
      }
      const t = crossing(line.a, line.b, other.a, other.b);
      if (t !== null) cuts.push(t);
    }
    cuts.sort((p, q) => p - q);
    const at = (t: number): SheetPoint => [
      line.a.x + (line.b.x - line.a.x) * t,
      line.a.y + (line.b.y - line.a.y) * t,
    ];
    const length = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
    for (let k = 1; k < cuts.length; k++) {
      if ((cuts[k]! - cuts[k - 1]!) * length <= SAME) continue;
      pieces.push({
        sheet: [at(cuts[k - 1]!), at(cuts[k]!)],
        now: line.now,
        letter: line.letter,
        mark: line.mark,
        ...(line.line === undefined ? {} : { line: line.line }),
        ...(line.angle === undefined ? {} : { angle: line.angle }),
      });
    }
  }
  return pieces;
}

/** One piece where the folded pane draws it: through a face it lies on, and whether that face is on top there. */
export interface FoldCollapseImage {
  piece: number;
  /** Where it lies in the scene's frame: the folded pane's, or on a 3D preview its plane's. */
  scene: readonly [Point, Point];
  visible: boolean;
  /** The face it is drawn through shows its front: to the viewer, on a 3D preview to the eye. */
  frontUp: boolean;
  /**
   * It lies on a folded edge: the faces on its two sides show opposite sides
   * of the paper, so no one letter is right for it as seen.
   */
  folded: boolean;
  /**
   * On a 3D preview, where the pane draws it: the stretches the eye sees, in
   * the pane's frame (`FoldCollapsePlacing.seen`). Absent where the pane
   * draws the scene's frame, and the image is `scene`.
   */
  drawn?: readonly (readonly [Point, Point])[];
}

/**
 * How the folded pane draws the scene the pieces are read through, when it
 * is not the scene's own frame: one plane of a 3D preview, which the picture
 * shows in perspective, among the other planes' paper
 * (`implementation-plans/fold-collapse-fold-angles.md`, D8).
 */
export interface FoldCollapsePlacing {
  /** The stretches of the sheet segment `a`–`b` of `face` the eye sees, in the pane's frame. */
  seen(face: number, a: Point, b: Point): (readonly [Point, Point])[];
  /** Whether `face` shows the eye its front. */
  frontUp(face: number): boolean;
}

/** The pieces, indexed where each pane finds them. */
export interface FoldCollapsePieceIndex {
  pieces: readonly FoldCollapsePiece[];
  /** Every image of every piece on the folded pane, through the scene on screen. */
  images: readonly FoldCollapseImage[];
  /** Each piece's images, by index into `images`. */
  imagesOf: readonly (readonly number[])[];
  creasePattern: LineHitIndex;
  /** The visible images where the pane draws them, a segment each (`drawn`, or `scene`): by index into `foldedImages` + 1. */
  folded: LineHitIndex;
  /** By segment of `folded`, the image it draws: its index into `images`. */
  foldedImages: readonly number[];
  /** The new lines the pieces were cut with: a piece's `line` indexes them. */
  newLines: readonly FoldCollapseNewLine[];
  /** The step before the Collapse, which the pieces are of. */
  parent: FoldScene;
  /** The scene on screen, which the folded pane draws. */
  shown: FoldScene;
  /** The paper's edge on the sheet, as the parent's border creases. */
  borders: readonly (readonly [SheetPoint, SheetPoint])[];
}

/**
 * The pieces of `parent` (the step on screen) with `newLines` drawn on it,
 * indexed on both panes, the folded pane's through `shown` — the step on
 * screen itself, or the Collapse it previews, whose sheet is the same. With
 * `placing`, `shown` is one plane of a 3D preview: each image is kept where
 * the eye sees it, where the picture draws it, and read from the side of its
 * face the eye sees (see {@link FoldCollapsePlacing}).
 */
export function collapsePieceIndex(
  parent: FoldScene,
  shown: FoldScene,
  newLines: readonly FoldCollapseNewLine[] = [],
  placing?: FoldCollapsePlacing
): FoldCollapsePieceIndex {
  const pieces = collapsePieces(parent, newLines);
  const faces = collapseFacesOf(shown);
  const images: FoldCollapseImage[] = [];
  const imagesOf: number[][] = [];
  pieces.forEach((piece, k) => {
    const a = toPoint(piece.sheet[0]);
    const b = toPoint(piece.sheet[1]);
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const seen: FoldCollapseImage[] = [];
    for (const f of faces.facesAtSheet(middle)) {
      const face = faces.faces[f];
      if (!face?.ring || !insideConvex(face.ring, middle, 1e-7)) continue;
      // On a 3D preview, what of it the eye sees, where the picture draws it.
      const drawn = placing?.seen(f, a, b);
      // A point just inside the face beside the piece's middle: whether that paper is on top.
      const inside = insideBeside(face.ring, middle);
      const image: FoldCollapseImage = {
        piece: k,
        scene: [applyIsometry(face.transform, a), applyIsometry(face.transform, b)],
        visible: drawn
          ? drawn.length > 0
          : faces.topAt(applyIsometry(face.transform, inside)) === f,
        frontUp: placing ? placing.frontUp(f) : face.frontUp,
        folded: false,
        ...(drawn ? { drawn } : {}),
      };
      // A crease's two faces draw it in one place: one image, seen if either face is.
      const same = seen.find((other) => sameSegment(other.scene, image.scene));
      if (same) {
        if (same.frontUp !== image.frontUp) same.folded = true;
        if (image.visible && !same.visible)
          Object.assign(same, {
            visible: true,
            frontUp: image.frontUp,
            ...(drawn ? { drawn } : {}),
          });
        continue;
      }
      seen.push(image);
    }
    imagesOf.push(seen.map((_, n) => images.length + n));
    images.push(...seen);
  });
  const creasePattern = new LineHitIndex(
    pieces.map((piece, k) => ({
      id: k + 1,
      a: toPoint(piece.sheet[0]),
      b: toPoint(piece.sheet[1]),
    }))
  );
  // Each visible image where the pane draws it: on a 3D preview, every stretch the eye sees.
  const drawnSegments = images.flatMap((image, k) =>
    image.visible ? (image.drawn ?? [image.scene]).map((segment) => ({ image: k, segment })) : []
  );
  const folded = new LineHitIndex(
    drawnSegments.map(({ segment: [a, b] }, n) => ({ id: n + 1, a, b }))
  );
  const borders = parent.creases.flatMap((crease) =>
    crease.kind === 'border' ? [[toPair(crease.from), toPair(crease.to)] as const] : []
  );
  return {
    pieces,
    images,
    imagesOf,
    creasePattern,
    folded,
    foldedImages: drawnSegments.map(({ image }) => image),
    newLines,
    parent,
    shown,
    borders,
  };
}

function sameSegment([a, b]: readonly [Point, Point], [c, d]: readonly [Point, Point]): boolean {
  const near = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y) <= SAME;
  return (near(a, c) && near(b, d)) || (near(a, d) && near(b, c));
}

/** A piece under the pointer (`collapsePieceAt`). */
export interface FoldCollapsePieceHit {
  piece: number;
  /** Its image on the folded pane: the one under the pointer there, or a visible one. */
  scene: readonly [Point, Point] | null;
  /**
   * The paper the click was on shows its front: the crease pattern always
   * does, the folded pane where the face is turned over does not. A letter
   * clicked reads from that side (`collapseLetterOnSheet`).
   */
  frontUp: boolean;
  /** The image clicked, by index into the index's `images`: on the folded pane only, null on the crease pattern. */
  image: number | null;
}

/** The piece a pointer on a pane is over, within `radius` of it (the pane's frame); null for none. */
export function collapsePieceAt(
  index: FoldCollapsePieceIndex,
  pane: FoldPaneId,
  at: Point,
  radius: number
): FoldCollapsePieceHit | null {
  if (pane === 'crease-pattern') {
    const hit = index.creasePattern.query(at.x, at.y, radius);
    if (hit < 1) return null;
    const mine = (index.imagesOf[hit - 1] ?? []).map((n) => index.images[n]!);
    const image = mine.find((each) => each.visible) ?? mine[0];
    return { piece: hit - 1, scene: image?.scene ?? null, frontUp: true, image: null };
  }
  const hit = index.folded.query(at.x, at.y, radius);
  const n = hit > 0 ? index.foldedImages[hit - 1] : undefined;
  const image = n === undefined ? undefined : index.images[n];
  return image && n !== undefined
    ? { piece: image.piece, scene: image.scene, frontUp: image.frontUp, image: n }
    : null;
}

/** A piece lying on the one clicked, in another layer: on the sheet it takes the other letter when `flip`. */
export interface FoldCollapseLying {
  piece: number;
  flip: boolean;
}

/**
 * The pieces lying on a clicked piece in the other layers, which Crease
 * through all layers sets with it: each other piece with an image on the
 * same line as one of the clicked piece's, overlapping it for longer than the
 * engine's smallest feature. On the folded pane that is the image clicked; on
 * the crease pattern, every image of the piece. A layer facing the other way
 * from the image it lies on takes the other letter on the sheet (`flip`), as
 * a stack folded together does. A piece on a folded edge is left out: its two
 * sides face opposite ways, and no letter is right for it.
 */
export function collapsePiecesLyingOn(
  index: FoldCollapsePieceIndex,
  hit: Pick<FoldCollapsePieceHit, 'piece' | 'image'>
): FoldCollapseLying[] {
  const references = hit.image === null ? (index.imagesOf[hit.piece] ?? []) : [hit.image];
  const found = new Map<number, boolean>();
  for (const r of references) {
    const reference = index.images[r];
    if (!reference) continue;
    const along = { a: toPair(reference.scene[0]), b: toPair(reference.scene[1]) };
    const box = segmentBox(reference.scene[0], reference.scene[1]);
    for (const image of index.images) {
      if (image.piece === hit.piece || image.folded || found.has(image.piece)) continue;
      if (!boxesMeet(box, segmentBox(image.scene[0], image.scene[1]))) continue;
      const on = stretchAlong(along, { a: toPair(image.scene[0]), b: toPair(image.scene[1]) });
      if (!on || overlapOn(along, on) <= MIN_FEATURE) continue;
      found.set(image.piece, image.frontUp !== reference.frontUp);
    }
  }
  return [...found].map(([piece, flip]) => ({ piece, flip }));
}
