/**
 * From what the tools picked to the step a document stores (plan D6): the op,
 * in the document's own form, and its choices — the same op the preview folds
 * and the commit appends, so the commit finds the preview's state and folds
 * nothing twice (`foldStepInputKey`).
 *
 * Everything an op stores is a sheet anchor, never a face or an index:
 *
 * - an **axiom**'s inputs are the picks' sheet points and edges, in the
 *   axiom's own slot order (`foldToolRegistry`), and the root chosen is the
 *   line it gave (`choices.root`);
 * - a **free line** is two sheet points on it, each the preimage of a point
 *   of the line inside the silhouette — found here, from the scene's
 *   subfaces and each top face's transform, since the line was clicked in the
 *   folded pane and may run off the paper at both ends;
 * - an **existing crease** is a sheet point inside its sheet segment: a fold
 *   to unfold, a precrease to refold;
 * - the **moving side**, when nothing else says it, is one sheet point whose
 *   image lies on it.
 *
 * Which side moves when nothing says: the side with less paper on it, as a
 * folder takes the smaller part to the larger — except along a fold being
 * unfolded, where the flap lies on the side with more. An equal split moves
 * the side to the right of the line as it was drawn, the book fold's half.
 * An axiom that carries a point says the side itself, and Swap turns any of
 * them round.
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../lib/geometry';
import {
  canonicalFoldAngle,
  type FoldChoices,
  type FoldDirection,
  type FoldLineInput,
  type FoldLineVia,
  type FoldModelLine,
  type FoldOp,
  type FoldPaperSide,
  type FoldPlainOp,
  type FoldPrecreaseExtent,
  type FoldSeed,
  type FoldSeedScope,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import type {
  FoldAxiomCandidate,
  FoldAxiomLine,
  FoldEngineRefused,
  FoldScene,
} from '../engine/foldEngineWire';
import {
  alongLine,
  applyIsometry,
  chordOfConvex,
  clipConvex,
  invertIsometry,
  lineThrough,
  pointOnLine,
  polygonArea,
  polygonCentroid,
  sceneLineOf,
  sideOf,
  toPair,
  toPoint,
} from '../canvas/foldCanvasGeometry';
import {
  pickRef,
  topSheetPointAt,
  type FoldPick,
  type FoldPickIndex,
  type FoldPointPick,
  type FoldSegmentPick,
} from '../canvas/foldPicking';
import {
  lineModeAxiom,
  type FoldKind,
  type FoldLineModeId,
  type FoldSecondLineModeId,
} from './foldToolCatalog';
import { inSlotOrder, lineModeInput } from './foldToolRegistry';
import type { FoldResolvedSeed } from './foldToolState';
import { choosesLayers } from './precrease/precreaseLayers';

/** What the tools have picked to locate a line, and every choice of what moves made since. */
export interface FoldLocateIntent {
  lineMode: FoldLineModeId;
  picks: readonly FoldPick[];
  /** The axiom root chosen; null until the engine has named the roots, or for another line mode. */
  candidate: FoldAxiomCandidate | null;
  swapped: boolean;
  /** The tools' seed with the top flap resolved (`tools/topFlapSeed`): a step is never built with `top`. */
  seed: FoldResolvedSeed;
}

/** What the tools have picked for a plain fold, and every choice made since. */
export interface FoldStepIntent extends FoldLocateIntent {
  kind: FoldKind;
  precreaseDirection: FoldDirection;
  /** A precrease of part of its line only: a segment, or a pinch. Absent for the whole line. */
  extent?: FoldPrecreaseExtent;
  /**
   * A valley's or mountain's fold angle, in degrees, as the Fold angle row set
   * it; null or absent for the default (`foldAngleDefault`).
   */
  angle?: number | null;
  /**
   * Along a crease, the angle it stands at now, as the reach says
   * (`FoldReached.standing`): what the row starts at for a crease that
   * stands. Absent until the reach is in.
   */
  standing?: number | null;
  /**
   * Whether the folder chose the side or the layers (Swap, a flap or layer
   * picked, a depth clicked): a folded crease of a 3D state picked with
   * neither turns the flap clicked (`foldThatStands`). Absent: neither.
   */
  chosen?: boolean;
}

/** A step ready to preview and commit, with what the canvas draws and analytics names of it. */
export interface FoldBuiltStep {
  status: 'built';
  op: FoldOp;
  choices?: FoldChoices;
  /** The fold line in the scene frame, as located (before the engine snaps it). */
  sceneLine: FoldModelLine;
  /** The side that moves, against `sceneLine`'s normal. */
  movingSign: 1 | -1;
  via: FoldLineVia;
  scope: FoldSeedScope;
  /** A valley's or mountain's: what it folds along, which its fold angle reads (`FoldAngleAlong`). */
  along?: FoldAngleAlong;
  /**
   * A free line drawn on the crease pattern across faces the folded form
   * puts apart: the fold runs through the two points as they lie folded, so
   * the creases it leaves are not the line drawn.
   */
  acrossLayers?: true;
}

export type FoldStepBuild =
  | FoldBuiltStep
  /** Not every click is in, or an axiom's roots are still being asked for. */
  | { status: 'unlocated' }
  /** Refused before the engine is asked: no paper lies on the side that would move. */
  | { status: 'refused'; refused: FoldEngineRefused };

/**
 * A refusal the tools can tell without the engine, under the engine's own
 * code: no paper on the side that would move, an axiom with no root here,
 * or a crimp's second line drawn off the paper, which misses its tip.
 */
export function clientRefusal(
  code: 'no_moving_side' | 'no_root' | 'crimp_misses_tip'
): FoldEngineRefused {
  return { status: 'refused', refusal: { code }, fixes: [], faces: [], vertices: [] };
}

// ---------------------------------------------------------------------------
// The paper on each side of a line

interface PaperPiece {
  /** The piece of a subface on one side, in the scene frame. */
  polygon: Point[];
  area: number;
  /** The subface's top face: whose transform takes a point of the piece to the sheet. */
  top: number;
}

/** The paper on the `sign` side of a scene line: each subface clipped to it. */
function paperOn(index: FoldPickIndex, line: FoldModelLine, sign: 1 | -1): PaperPiece[] {
  const pieces: PaperPiece[] = [];
  for (const subface of index.subfaces) {
    const top = subface.stack[0];
    if (top === undefined) continue;
    const polygon = clipConvex(subface.polygon, line, sign);
    if (polygon.length < 3) continue;
    const area = polygonArea(polygon);
    if (area > 1e-12) pieces.push({ polygon, area, top });
  }
  return pieces;
}

const areaOf = (pieces: readonly PaperPiece[]) =>
  pieces.reduce((sum, piece) => sum + piece.area, 0);

/** A sheet point under a point of the scene that lies on face `top`. */
function sheetOf(scene: FoldScene, top: number, at: Point): SheetPoint | null {
  const transform = scene.face_transforms[top];
  return transform ? toPair(applyIsometry(invertIsometry(transform), at)) : null;
}

/** A sheet point inside the largest piece of paper on the `sign` side: its image is on that side. */
export function movingPoint(
  index: FoldPickIndex,
  line: FoldModelLine,
  sign: 1 | -1
): { sheet: SheetPoint; scene: Point } | null {
  const pieces = paperOn(index, line, sign);
  const largest = pieces.reduce<PaperPiece | null>(
    (best, piece) => (best && best.area >= piece.area ? best : piece),
    null
  );
  if (!largest) return null;
  const scene = polygonCentroid(largest.polygon);
  const sheet = sheetOf(index.scene, largest.top, scene);
  return sheet ? { sheet, scene } : null;
}

/**
 * How unequal two sides may be and still count as an even split, as a share
 * of the paper: a line drawn by hand through the middle is never exactly
 * through it, and a book fold should not swap sides on a pixel.
 */
const EVEN_SPLIT = 0.02;

/**
 * The side that moves when nothing says: less paper, or along a fold being
 * unfolded more; an even split, the right of the line as drawn (its
 * negative side, the normal pointing left).
 */
export function defaultMovingSign(
  index: FoldPickIndex,
  line: FoldModelLine,
  unfolding: boolean
): 1 | -1 {
  const positive = areaOf(paperOn(index, line, 1));
  const negative = areaOf(paperOn(index, line, -1));
  if (Math.abs(positive - negative) <= EVEN_SPLIT * (positive + negative)) return -1;
  const smaller: 1 | -1 = positive < negative ? 1 : -1;
  return unfolding ? (-smaller as 1 | -1) : smaller;
}

/**
 * The scene line `line`'s two ends on the paper, as far apart along it as the
 * paper reaches, each a tenth in from the end of the subface it crosses there
 * (clear of its corners), with that subface's top face. Null when the line
 * misses the paper.
 */
function paperEnds(
  index: FoldPickIndex,
  line: FoldModelLine
): [{ at: Point; top: number }, { at: Point; top: number }] | null {
  let first: { from: number; to: number; top: number } | null = null;
  let last: { from: number; to: number; top: number } | null = null;
  for (const subface of index.subfaces) {
    const top = subface.stack[0];
    if (top === undefined) continue;
    const chord = chordOfConvex(subface.polygon, line);
    if (!chord) continue;
    const [from, to] = chord;
    if (!first || from < first.from) first = { from, to, top };
    if (!last || to > last.to) last = { from, to, top };
  }
  if (!first || !last) return null;
  return [
    { at: pointOnLine(line, first.from + (first.to - first.from) * 0.1), top: first.top },
    { at: pointOnLine(line, last.to - (last.to - last.from) * 0.1), top: last.top },
  ];
}

/**
 * The stretch of the scene line `line` across the paper, first paper to
 * last, in the scene frame: where a located line is drawn over the folded
 * pane. Null when the line misses the paper.
 */
export function lineAcrossPaper(index: FoldPickIndex, line: FoldModelLine): [Point, Point] | null {
  let from = Infinity;
  let to = -Infinity;
  for (const subface of index.subfaces) {
    const chord = chordOfConvex(subface.polygon, line);
    if (!chord) continue;
    from = Math.min(from, chord[0]);
    to = Math.max(to, chord[1]);
  }
  return to > from ? [pointOnLine(line, from), pointOnLine(line, to)] : null;
}

/**
 * A free line through the scene line `line`: two sheet points on it, as far
 * apart along it as the paper reaches, each just inside the stretch of a
 * subface it crosses. Null when the line misses the paper.
 */
export function freeLineThrough(
  index: FoldPickIndex,
  line: FoldModelLine
): [SheetPoint, SheetPoint] | null {
  const ends = paperEnds(index, line);
  if (!ends) return null;
  const a = sheetOf(index.scene, ends[0].top, ends[0].at);
  const b = sheetOf(index.scene, ends[1].top, ends[1].at);
  return a && b ? [a, b] : null;
}

/**
 * The scene line `line` located as a free line, as two clicks on the folded
 * pane would locate it: its two ends on the paper, in the order that draws it
 * with `line`'s own normal, so each side of the one is that side of the
 * other. Null when the line misses the paper.
 */
export function freePicksAlong(
  index: FoldPickIndex,
  line: FoldModelLine
): [FoldPick, FoldPick] | null {
  const ends = paperEnds(index, line);
  if (!ends) return null;
  const [p, q] = ends.map((end) => end.at) as [Point, Point];
  const drawn = lineThrough(p, q);
  if (!drawn) return null;
  const [from, to] = drawn.n[0] * line.n[0] + drawn.n[1] * line.n[1] < 0 ? [q, p] : [p, q];
  const free = (at: Point): FoldPick => ({
    kind: 'free',
    pane: 'folded',
    scene: at,
    sheet: topSheetPointAt(index, at),
  });
  return [free(from), free(to)];
}

/** How far, in sheet units, a stretch of the drawn line may land off the fold line and still be on it. */
const ON_LINE = 1e-7;

/**
 * Whether the straight sheet line from `p` to `q` is the crease a fold along
 * the scene line `line` leaves there: every stretch of it, on whichever face
 * it crosses, lands on the fold line through that face's transform. On one
 * face, or on faces the folded form keeps in line, it does; across faces it
 * puts apart, the fold runs through `p` and `q` as they lie folded and
 * creases the sheet along another path.
 */
export function freeLineAsDrawn(
  scene: FoldScene,
  line: FoldModelLine,
  p: SheetPoint,
  q: SheetPoint
): boolean {
  const drawn = lineThrough(toPoint(p), toPoint(q));
  if (!drawn) return true;
  const ends = [alongLine(drawn, toPoint(p)), alongLine(drawn, toPoint(q))];
  const [from, to] = [Math.min(...ends), Math.max(...ends)];
  for (const [face, { points }] of scene.faces.entries()) {
    const outline = points.map((vertex) => scene.sheet_points[vertex]);
    const transform = scene.face_transforms[face];
    if (!transform || outline.some((corner) => corner === undefined)) continue;
    const chord = chordOfConvex(outline as Point[], drawn);
    if (!chord) continue;
    const a = Math.max(chord[0], from);
    const b = Math.min(chord[1], to);
    if (!(b - a > ON_LINE)) continue;
    for (const t of [a, b]) {
      if (Math.abs(sideOf(line, applyIsometry(transform, pointOnLine(drawn, t)))) > ON_LINE)
        return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// The step

function seedOf(seed: FoldResolvedSeed): FoldSeed {
  switch (seed.scope) {
    case 'all':
      return { scope: 'all' };
    case 'flaps':
      return { scope: 'flaps', at: seed.flaps.map((flap) => flap.witness) };
    case 'depth':
      return { scope: 'depth', at: seed.at, layers: seed.choice };
    // A precrease's chosen layers, each by its row's witness: a flaps seed
    // whose points the op's `layers: 'chosen'` reads as layers.
    case 'layers':
      return { scope: 'flaps', at: seed.layers.map((layer) => layer.witness) };
  }
}

const isReference = (pick: FoldPick): pick is FoldPointPick | FoldSegmentPick =>
  pick.kind !== 'free';

/**
 * The axiom line the picks locate once every click is in — its inputs the
 * picks' sheet anchors in the axiom's own slot order — or null for another
 * line mode, or before then: what the engine is asked for the axiom's roots.
 */
export function axiomLineOfPicks(
  lineMode: FoldLineModeId,
  picks: readonly FoldPick[]
): FoldAxiomLine | null {
  const axiom = lineModeAxiom(lineMode);
  if (axiom === null) return null;
  // The line mode's own clicks: a crimp's second line's come after them.
  const model = lineModeInput(lineMode);
  const slots = inSlotOrder(model, picks.slice(0, model.steps.length));
  if (!slots || !slots.every(isReference)) return null;
  return { via: 'axiom', axiom, inputs: slots.map(pickRef) };
}

export interface Located {
  line: FoldLineInput;
  sceneLine: FoldModelLine;
  implied: 1 | -1 | null;
  choices?: FoldChoices;
  crease?: FoldSegmentPick;
  acrossLayers?: true;
  /**
   * A free line's clicks on the sheet, which `line` does not keep — it is
   * stored by its ends on the paper — and which name the layer it was drawn
   * on. Absent for every other line, which keeps its picks, and for clicks
   * off the paper.
   */
  picked?: readonly SheetPoint[];
}

/** The sheet points under a free line's clicks: none off the paper (`Located.picked`). */
export function freeLineClicks(picks: readonly FoldPick[]): SheetPoint[] {
  return picks.flatMap((pick) => (pick.kind === 'free' && pick.sheet ? [pick.sheet] : []));
}

/**
 * The line the picks locate, where it lies in the scene, and the side it says
 * moves, if it says one; null until it is located, or a refusal when it is
 * located and cannot be stored — a free line that misses the paper has no
 * sheet point to be stored by, and moves nothing or everything.
 */
export function locate(
  intent: FoldLocateIntent,
  index: FoldPickIndex
): Located | FoldEngineRefused | null {
  const model = lineModeInput(intent.lineMode);
  if (intent.picks.length < model.steps.length) return null;
  if (lineModeAxiom(intent.lineMode) !== null) {
    const line = axiomLineOfPicks(intent.lineMode, intent.picks);
    if (!line || !intent.candidate) return null;
    const { candidate } = intent;
    return {
      line,
      // The engine's line and side are the model frame's; the view turns
      // both alike, so the side is the same sign against the scene's line.
      sceneLine: sceneLineOf(index.scene.view_transform, candidate.line),
      implied: candidate.side === null ? null : candidate.side === 'positive' ? 1 : -1,
      choices: { root: candidate.line },
    };
  }
  if (intent.lineMode === 'free') {
    const [p, q] = intent.picks;
    if (p?.kind !== 'free' || q?.kind !== 'free') return null;
    const sceneLine = lineThrough(p.scene, q.scene);
    if (!sceneLine) return null;
    const through = freeLineThrough(index, sceneLine);
    if (!through) return clientRefusal('no_moving_side');
    // Drawn on the crease pattern, the line is where it was drawn only while
    // the faces under it lie in line in the folded form.
    const acrossLayers =
      p.pane === 'crease-pattern' &&
      q.pane === 'crease-pattern' &&
      p.sheet !== null &&
      q.sheet !== null &&
      !freeLineAsDrawn(index.scene, sceneLine, p.sheet, q.sheet);
    const picked = freeLineClicks([p, q]);
    return {
      line: { via: 'free', through },
      sceneLine,
      implied: null,
      ...(acrossLayers ? { acrossLayers: true } : {}),
      ...(picked.length > 0 ? { picked } : {}),
    };
  }
  const [crease] = intent.picks;
  if (crease?.kind !== 'segment') return null;
  const sceneLine = lineThrough(crease.scene[0], crease.scene[1]);
  if (!sceneLine) return null;
  if (crease.creaseMark) {
    return { line: { via: 'free', through: [...crease.sheet] }, sceneLine, implied: null, crease };
  }
  const at: SheetPoint = [
    (crease.sheet[0][0] + crease.sheet[1][0]) / 2,
    (crease.sheet[0][1] + crease.sheet[1][1]) / 2,
  ];
  return { line: { via: 'crease', at }, sceneLine, implied: null, crease };
}

/**
 * A crimp's second line, from the picks past its first line's (`picks`, the
 * second line mode's clicks): a free line through two sheet points, or an
 * existing crease by a sheet point on it, with where it lies in the scene.
 * It has no side of its own — the crimp's is its first line's — and no
 * axiom, since a step stores one root. Unlocated until its clicks are in;
 * refused when a free line misses the paper, so the tip too.
 */
export function locateSecondLine(
  mode: FoldSecondLineModeId,
  picks: readonly FoldPick[],
  index: FoldPickIndex
):
  | { line: FoldLineInput; sceneLine: FoldModelLine }
  | { status: 'unlocated' }
  | { status: 'refused'; refused: FoldEngineRefused } {
  const located = locate(
    { lineMode: mode, picks, candidate: null, swapped: false, seed: { scope: 'all' } },
    index
  );
  if (!located) return { status: 'unlocated' };
  if ('status' in located) return { status: 'refused', refused: clientRefusal('crimp_misses_tip') };
  return { line: located.line, sceneLine: located.sceneLine };
}

/**
 * How far beside an unfolded bend, in the scene frame, the seed of the flap
 * hinged on it is taken: inside the face along the bend — under half the
 * minimum feature, the thinnest a piece is let be — and well clear of the
 * tolerance, so it is off the bend itself.
 */
const BESIDE_BEND = 2e-4;

/** What every fold along a located line stores, beside its kind: the line, the moving side and the seed. */
export interface FoldAlongLocated {
  line: FoldLineInput;
  /** The axiom root's line: the step's choice. */
  choices?: FoldChoices;
  along: { moving?: SheetPoint; seed: FoldSeed };
  sceneLine: FoldModelLine;
  movingSign: 1 | -1;
  /** A bend picked in the existing-crease mode with the fold to unfold it: its flap is the seed. */
  unfolding: boolean;
  acrossLayers?: true;
}

/**
 * The line the picks locate, its moving side and what moves along with it,
 * from the state `index` was made for; or why there is none yet. A plain
 * fold and a compound one along a line both start here (`unfolds`: whether a
 * bend picked in the existing-crease mode is unfolded, as a valley or
 * mountain along it is, and its flap taken). `moves` is which side moves
 * when nothing says: the one with less paper, as a folder takes the smaller
 * part over — or, for an unsink, the one with more, where the sunk point lies
 * inside the paper round it.
 */
export function locateAlongLine(
  intent: FoldLocateIntent,
  index: FoldPickIndex,
  unfolds: boolean,
  moves: 'less' | 'more' = 'less'
): FoldAlongLocated | { status: 'unlocated' } | { status: 'refused'; refused: FoldEngineRefused } {
  const located = locate(intent, index);
  if (!located) return { status: 'unlocated' };
  if ('status' in located) return { status: 'refused', refused: located };
  const { line, sceneLine, implied, choices, crease, acrossLayers } = located;
  const unfolding = crease?.segment === 'bend' && unfolds;
  const base = implied ?? defaultMovingSign(index, sceneLine, unfolding || moves === 'more');
  const movingSign: 1 | -1 = intent.swapped ? (-base as 1 | -1) : base;

  // What moves. Unfolding takes the top flap on the moving side unless the
  // folder said otherwise (plan D3): the stack just beside the bend there, one
  // layer deep, whose top face is the flap hinged on the bend — never a cell
  // chosen by area, which ties between equal flaps and rounds differently
  // from one browser to the next.
  //
  // A point names the moving side where nothing else does — an axiom that
  // carries a point, or a seed's own point — and where a swap turns round the
  // side an axiom implies, whatever the seed: the engine takes a side the
  // step names over the axiom's.
  let seed = intent.seed;
  let moving: SheetPoint | undefined;
  const swappedAxiom = implied !== null && intent.swapped;
  const needsPoint =
    seed.scope === 'all' ? implied === null || intent.swapped || unfolding : swappedAxiom;
  if (needsPoint) {
    // Unfolding is along an existing crease, which implies no side: its seed
    // is `all` here, which the default top flap resolves to (`topFlapProbe`).
    const point =
      unfolding && crease
        ? besideBend(index, crease, sceneLine, movingSign)
        : movingPoint(index, sceneLine, movingSign);
    if (!point) return { status: 'refused', refused: clientRefusal('no_moving_side') };
    if (unfolding) seed = { scope: 'depth', at: point.sheet, scene: point.scene, choice: 1 };
    else moving = point.sheet;
  }
  return {
    line,
    ...(choices ? { choices } : {}),
    along: { ...(moving ? { moving } : {}), seed: seedOf(seed) },
    sceneLine,
    movingSign,
    unfolding,
    ...(acrossLayers ? { acrossLayers } : {}),
  };
}

/** A point just beside a bend's middle on the moving side, and the sheet point of the face on top there. */
export function besideBend(
  index: FoldPickIndex,
  bend: FoldSegmentPick,
  sceneLine: FoldModelLine,
  movingSign: 1 | -1
): { sheet: SheetPoint; scene: Point } | null {
  const [p, q] = bend.scene;
  const scene: Point = {
    x: (p.x + q.x) / 2 + movingSign * BESIDE_BEND * sceneLine.n[0],
    y: (p.y + q.y) / 2 + movingSign * BESIDE_BEND * sceneLine.n[1],
  };
  const sheet = topSheetPointAt(index, scene);
  return sheet ? { sheet, scene } : null;
}

/**
 * A letter as the eye sees it, read on the paper's front (D4,
 * `implementation-plans/fold-3d-folds.md`, "Valley means towards you"): the
 * same letter on a face seen from its front, the other on one seen from its
 * back. A 3D step stores this, with the face it is read on (`on`), so it
 * replays the same whatever the camera.
 */
export function frontRelativeLetter(letter: FoldDirection, seen: FoldPaperSide): FoldDirection {
  return seen === 'front' ? letter : letter === 'valley' ? 'mountain' : 'valley';
}

/**
 * The step the intent describes, from the state `index` was made for; or why
 * there is none yet. Pure, and cheap: the canvas asks it on every change of
 * the tools.
 */
export function buildFoldStep(intent: FoldStepIntent, index: FoldPickIndex): FoldStepBuild {
  const located = locateAlongLine(intent, index, intent.kind !== 'precrease');
  if ('status' in located) return located;
  const { line, choices, along, sceneLine, movingSign, acrossLayers } = located;
  // On a 3D state the step names its plane by the face of its first pick and
  // reads its letter on that face as the eye saw it then (D4).
  const placed = intent.picks[0]?.placed;
  const on = placed ? { on: placed.on } : {};
  const alongAngle = intent.kind === 'precrease' ? undefined : foldAlongOf(located);
  let op: FoldOp;
  if (intent.kind === 'precrease') {
    const direction = placed
      ? frontRelativeLetter(intent.precreaseDirection, placed.seen)
      : intent.precreaseDirection;
    op = {
      kind: 'precrease',
      direction,
      line,
      ...along,
      ...(intent.extent ? { extent: intent.extent } : {}),
      ...on,
      // Layers or a depth picked: only those layers (`precrease/precreaseLayers`),
      // which flat paper alone chooses; on a 3D state a pick is carried, as before.
      ...(choosesLayers({ tool: intent.kind, picks: intent.picks }, intent.seed)
        ? { layers: 'chosen' as const }
        : {}),
    };
  } else {
    const plain: FoldPlainOp = {
      kind: placed ? frontRelativeLetter(intent.kind, placed.seen) : intent.kind,
      line,
      ...along,
      landing: { kind: 'outer' },
      ...on,
    };
    const crease = intent.picks[0]?.kind === 'segment' ? intent.picks[0] : null;
    const angled = angledFoldOp(plain, intent.kind, foldAlongOf(located), intent, {
      index,
      sceneLine,
      movingSign,
      crease,
      placed: placed !== undefined,
      chosen: intent.chosen === true,
    });
    if (!angled) return { status: 'refused', refused: clientRefusal('no_moving_side') };
    op = angled;
  }
  return {
    status: 'built',
    op,
    ...(choices ? { choices } : {}),
    sceneLine,
    movingSign,
    via: line.via,
    scope: along.seed.scope,
    ...(alongAngle ? { along: alongAngle } : {}),
    ...(acrossLayers ? { acrossLayers } : {}),
  };
}

// ---------------------------------------------------------------------------
// The fold angle (`implementation-plans/fold-3d-folds.md`, "Setting the angle", D3, D4)

/**
 * What a valley or mountain folds along, as its fold angle reads it: a
 * located line (the angle is how far its paper turns), a bend folded flat or
 * a crease that is not (the angle is the one that crease is set to).
 */
export type FoldAngleAlong = 'line' | 'bend' | 'crease';

/** What a located valley or mountain folds along (`FoldAngleAlong`). */
export function foldAlongOf(located: Pick<FoldAlongLocated, 'line' | 'unfolding'>): FoldAngleAlong {
  if (located.line.via !== 'crease') return 'line';
  return located.unfolding ? 'bend' : 'crease';
}

/**
 * The Fold angle row's default, today's fold, so a flat-only folder's steps
 * are unchanged: for a crease that stands (`standing`, between flat and
 * folded flat) the angle it stands at — read first, since a hinge standing
 * on a 3D state locates as a bend; then 0° for a bend unfolded, and 180° for
 * a fold along a line and for a crease folded again.
 */
export function foldAngleDefault(along: FoldAngleAlong, standing: number | null = null): number {
  if (along !== 'line' && standing !== null && standing > 0 && standing < 180) return standing;
  if (along === 'bend') return 0;
  return 180;
}

/**
 * A valley or mountain as `buildFoldStep` stores it at the row's default,
 * from one at any angle: no angle, and on flat paper the letter as seen
 * (`seenKind`) and no reference face, which only an angle brings there. On a
 * 3D state (`placed`) its reference face and letter are the picks'.
 */
export function foldOpAtDefault(
  op: FoldPlainOp,
  seenKind: FoldDirection,
  placed: boolean
): FoldPlainOp {
  const { angle: _angle, ...rest } = op;
  if (placed || op.angle === undefined) return rest;
  const { on: _on, ...flat } = rest;
  return { ...flat, kind: seenKind };
}

/**
 * A valley or mountain along a line at the row's angle (`angle`, null for
 * the default), from the op as stored at the default (`foldOpAtDefault`):
 * what `buildFoldStep` stores for the picks' own line, for a line the tools
 * took from a fix instead (`FoldToolOverride.angled`). Null where no paper
 * moves to read its letter on.
 */
export function foldLineOpAtAngle(
  plain: FoldPlainOp,
  seenKind: FoldDirection,
  angle: number | null,
  at: { index: FoldPickIndex; sceneLine: FoldModelLine; movingSign: 1 | -1; placed: boolean }
): FoldPlainOp | null {
  return angledFoldOp(plain, seenKind, 'line', { angle }, { ...at, crease: null, chosen: true });
}

/** The angle at which a fold on flat paper is today's op, stored with no angle: refolding a crease flat, unfolding a bend. */
function flatDefault(along: FoldAngleAlong): number {
  return along === 'bend' ? 0 : 180;
}

/**
 * A fold that stands on a 3D state, as it is picked with no side or layers
 * chosen (`implementation-plans/fold-3d-folds.md`, "Changing a fold that
 * stands", "Swap and Layers along a crease"): a valley or mountain along a
 * crease folded flat or standing, at `angle`, the angle the crease is set to
 * (D3) — 0° to unfold a crease folded flat, any other to pose one that
 * stands. It turns the flap at its reference face (`on`, the flap clicked),
 * so the moving point it stores is that face's, inside that flap, and its
 * seed is that one flap: one step turns one flap where the flat tools would
 * unfold several at once, and its words say "the flap". The engine moves
 * the side and the layers an op along a crease names
 * (`FoldParent::crease_fold_moving`), so these are what turn it. An op that
 * names no face is returned as it is, with its angle.
 */
export function foldThatStands(plain: FoldPlainOp, angle: number): FoldPlainOp {
  if (!plain.on) return { ...plain, angle };
  const { moving: _moving, seed: _seed, ...rest } = plain;
  return { ...rest, moving: plain.on, seed: { scope: 'flaps', at: [plain.on] }, angle };
}

/** The top face under a point of a flat state's scene: the sheet point there, and which side of the face the viewer sees. */
function flatFaceAt(
  index: FoldPickIndex,
  scene: Point
): { sheet: SheetPoint; seen: FoldPaperSide } | null {
  const top = index.stacks.stackAt(scene, 1e-9)?.faces[0];
  const transform = top === undefined ? undefined : index.scene.face_transforms[top];
  if (!transform) return null;
  const [a, b, , d, e] = transform;
  return {
    sheet: toPair(applyIsometry(invertIsometry(transform), scene)),
    seen: a * e - b * d > 0 ? 'front' : 'back',
  };
}

/**
 * A valley or mountain at the row's angle (`intent.angle`, or the default):
 * the op as it is at today's default on flat paper, byte for byte; else with
 * its `angle` — the turn of the moving paper along a line, the angle the
 * crease is set to along one (D3) — and on flat paper its reference face,
 * the face at a point of the paper that moves, its letter read on that
 * face's front (D4). A 3D step names its face already. Null when no paper
 * moves to name one by.
 */
function angledFoldOp(
  plain: FoldPlainOp,
  seenKind: FoldDirection,
  along: FoldAngleAlong,
  intent: Pick<FoldStepIntent, 'angle' | 'standing'>,
  at: {
    index: FoldPickIndex;
    sceneLine: FoldModelLine;
    movingSign: 1 | -1;
    crease: FoldSegmentPick | null;
    placed: boolean;
    /** Whether the folder chose the side or the layers (`FoldStepIntent.chosen`). */
    chosen: boolean;
  }
): FoldPlainOp | null {
  const angle = canonicalFoldAngle(
    intent.angle ?? foldAngleDefault(along, intent.standing ?? null)
  );
  if (angle === null) return plain;
  // A full turn along a line is today's fold, flat paper or 3D.
  if (along === 'line' && angle === 180) return plain;
  if (!at.placed && angle === flatDefault(along)) return plain;
  // On a 3D state the side and the layers are the tools', as along a line
  // and on flat paper: a precrease's side is the one with less paper, its
  // layers the top flap. A crease folded flat or standing, picked with
  // neither chosen, turns the flap clicked (`foldThatStands`).
  if (at.placed && along === 'bend' && !at.chosen) return foldThatStands(plain, angle);
  if (at.placed) return { ...plain, angle };
  const point =
    along === 'line' || !at.crease
      ? movingPoint(at.index, at.sceneLine, at.movingSign)?.scene
      : besideBend(at.index, at.crease, at.sceneLine, at.movingSign)?.scene;
  const face = point ? flatFaceAt(at.index, point) : null;
  if (!face) return null;
  return {
    ...plain,
    kind: frontRelativeLetter(seenKind, face.seen),
    angle,
    on: face.sheet,
    // A fold that stands turns the flap at `on`: a stored point of the moving side must lie in it.
    ...(along !== 'line' && plain.moving ? { moving: face.sheet } : {}),
  };
}
