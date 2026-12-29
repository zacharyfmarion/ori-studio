/**
 * A step that starts a flat fold starts where the step before left the paper
 * (Zach, 2026-11-30; `implementation-plans/diagram-pose-carry.md`). Each step
 * is folded holding face 1 of its own crease pattern still, and face 1 is a
 * different piece of paper in each step's pattern, so each step would come
 * out turned its own way. Instead its pose is the one that keeps the most
 * paper where the step before showed it, the Turn Over and Rotate cards
 * between them applied: a run of steps is posed once.
 *
 * Both steps name their paper alike: centred on the paper's box, as a flat
 * capture keeps its faces on the paper (`flatPaperFaces`). The step before's
 * page is read from those faces, kept on its stored picture; the new fold
 * from the kernel's paper scene, before any turn.
 *
 * The same carry gives one step another's view, between any two flat steps
 * (`stepViewCarry.ts`, Copy view from): there it knows the source's own pose,
 * and where the paper did not move between the two folds it carries that
 * pose exactly (`carriedFlatPoseFrom`). The vote itself is shared with the
 * 3D carry (`paperVote.ts`).
 *
 * Pure: no store, no kernel calls.
 */
import type {
  OristudioCpFoldedPaperFace,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import { extentOf, type PaperPoint } from '../../lib/paperFaceLookup';
import { turnRotationDegrees, type TurnKind } from '../../lib/steps/turn';
import {
  drawnInPerspective,
  isLockedStep,
  isTurn,
  type DiagramDocument,
  type DiagramPaperFaces,
  type DiagramPosedSource,
  type DiagramShowAs,
  type DiagramStep,
} from '../document/diagramDocument';
import { NEWER_PAPER_FACES, readPaperFaces } from '../document/paperFacesFile';
import { paperBoxCentre } from './capturePaperFaces';
import { paperVote, type PaperVoteRule, type VotedPaper } from './paperVote';
import { cardOf } from './stepCards';
import { storedTurnOf } from './stepTurn';

/** A 2 × 2 matrix, row by row. */
type Mat2 = readonly [readonly [number, number], readonly [number, number]];

/** One face: its outline on the paper, and the linear part of its map onto a picture; null when it has none. */
interface MappedFace {
  ring: readonly PaperPoint[];
  map: Mat2 | null;
}

/**
 * A step's paper, each face mapped onto a picture: the page a step was posed
 * on, or a fold before any turn.
 */
export type PaperMap = VotedPaper<MappedFace>;

/** What a step that starts a flat fold is carried from: the step before's page, and the cards between, in order. */
export interface PoseCarrySource {
  page: PaperMap;
  turns: readonly TurnKind[];
}

/** Why a step has nothing to be carried from. */
export type PoseCarryAbsence =
  /** It is the first step. */
  | 'first'
  /** The step before is not a flat fold: a crease pattern, 3D, simulated, an upload, a References step, a 3D presentation. */
  | 'not-flat'
  /** The step before's picture keeps no faces on the paper: captured before they were kept, or over the file's budget. */
  | 'no-faces'
  /** A newer build's card sits between them, which this build cannot turn by. */
  | 'unknown-turn';

export type PoseCarryLookup =
  { status: 'source'; source: PoseCarrySource } | { status: 'none'; why: PoseCarryAbsence };

/** A carried flat pose, or why the step keeps the pose it was asked for. */
export type CarriedFlatPose =
  | {
      status: 'carried';
      side: 'front' | 'back';
      /** Clockwise, in [0, 360). */
      rotationDeg: number;
      /** The share of the paper the pose keeps where it was, 0–1. */
      kept: number;
    }
  | {
      status: 'not-carried';
      /** The papers differ in size, or too little of the paper stays where it was to say which way it went. */
      why: 'paper-size' | 'too-little-kept';
      kept: number;
    };

/** A flat step's pose as its render keeps it: the side its paper is read on, and its turn. */
export interface StoredFlatPose {
  side: 'front' | 'back';
  /** Clockwise, in [0, 360). */
  rotationDeg: number;
}

/** Two poses within this many degrees are one. */
const SAME_DEGREES = 1;
/**
 * A turn kept to a hundredth of a degree: the noise of a stored picture's
 * rounded corners gone (a thousandth or so), and any angle a fold makes kept
 * closer than the eye can tell.
 */
const TURN_PRECISION = 100;
/**
 * Two turns this close, in degrees, are one: half the vote's hundredth, so
 * a turn the vote would keep as it is reads as no turn, and a stored turn
 * (a thousandth) is never taken for its neighbour.
 */
const SAME_TURN = 0.005;

/**
 * The kernel's rear pass against its front one: the fold mirrored left to
 * right (`flipped` scenes, Oriedita's `Back1`). Checked on a real fold in
 * `poseCarry.wasm.test.ts`.
 */
const REAR_PASS: Mat2 = [
  [-1, 0],
  [0, 1],
];

const mul = (a: Mat2, b: Mat2): Mat2 => [
  [a[0][0] * b[0][0] + a[0][1] * b[1][0], a[0][0] * b[0][1] + a[0][1] * b[1][1]],
  [a[1][0] * b[0][0] + a[1][1] * b[1][0], a[1][0] * b[0][1] + a[1][1] * b[1][1]],
];
const det = (m: Mat2): number => m[0][0] * m[1][1] - m[0][1] * m[1][0];

/** `m` scaled to unit size: a map's turn and mirror, its zoom dropped. Null for a degenerate map. */
function unit(m: Mat2): Mat2 | null {
  const size = Math.sqrt(Math.abs(det(m)));
  if (!(size > 1e-12)) return null;
  return [
    [m[0][0] / size, m[0][1] / size],
    [m[1][0] / size, m[1][1] / size],
  ];
}

/** An orthogonal map's inverse: its transpose. */
const transpose = (m: Mat2): Mat2 => [
  [m[0][0], m[1][0]],
  [m[0][1], m[1][1]],
];

/** A clockwise turn on the page (y down), as `turnClockwise` turns. */
function turnMatrix(degrees: number): Mat2 {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [
    [cos, -sin],
    [sin, cos],
  ];
}

/** A map's turn and mirror: degrees clockwise in [0, 360) to the first axis's image, and whether it mirrors. */
interface Orientation {
  degrees: number;
  mirrored: boolean;
}

function orientationOf(m: Mat2): Orientation {
  const degrees = (Math.atan2(m[1][0], m[0][0]) * 180) / Math.PI;
  return { degrees: ((degrees % 360) + 360) % 360, mirrored: det(m) < 0 };
}

function sameOrientation(a: Orientation, b: Orientation): boolean {
  if (a.mirrored !== b.mirrored) return false;
  return turnsApart(a.degrees, b.degrees) <= SAME_DEGREES;
}

/** How far apart two turns are, in degrees, read round 360°: at most 180. */
function turnsApart(a: number, b: number): number {
  const apart = Math.abs(a - b) % 360;
  return Math.min(apart, 360 - apart);
}

const otherSide = (side: 'front' | 'back'): 'front' | 'back' =>
  side === 'front' ? 'back' : 'front';

/** What a card between two steps does to the page: over about its axis, or round its way. */
function turnOf(turn: TurnKind): Mat2 {
  if (turn.kind === 'turn-over') {
    return turn.axis === 'horizontal'
      ? [
          [1, 0],
          [0, -1],
        ]
      : REAR_PASS;
  }
  const degrees = turnRotationDegrees(turn.rotate);
  return turnMatrix(turn.rotate.direction === 'ccw' ? -degrees : degrees);
}

/**
 * The linear map that carries a face's corners on the paper onto its corners
 * on a picture, fitted by least squares about their centres; null for a face
 * too small or too thin to say.
 */
function fittedMap(
  paper: readonly PaperPoint[],
  picture: readonly (readonly [number, number])[]
): Mat2 | null {
  const n = paper.length;
  if (n < 3 || picture.length !== n) return null;
  let [px, py, qx, qy] = [0, 0, 0, 0];
  for (let i = 0; i < n; i += 1) {
    px += paper[i]![0];
    py += paper[i]![1];
    qx += picture[i]![0];
    qy += picture[i]![1];
  }
  [px, py, qx, qy] = [px / n, py / n, qx / n, qy / n];
  // L = (Q Pᵀ)(P Pᵀ)⁻¹, P the paper offsets and Q the picture's.
  let [a, b, c, d, e, f, g] = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i += 1) {
    const [x, y] = [paper[i]![0] - px, paper[i]![1] - py];
    const [u, v] = [picture[i]![0] - qx, picture[i]![1] - qy];
    a += u * x;
    b += u * y;
    c += v * x;
    d += v * y;
    e += x * x;
    f += x * y;
    g += y * y;
  }
  const h = e * g - f * f;
  if (!(Math.abs(h) > 1e-18)) return null;
  return mul(
    [
      [a, b],
      [c, d],
    ],
    [
      [g / h, -f / h],
      [-f / h, e / h],
    ]
  );
}

/**
 * A flat capture's page, from the faces its picture keeps on the paper: each
 * face's map from the paper onto the posed, unspread picture. Null for faces
 * naming no paper.
 */
export function pageOfPaperFaces(faces: DiagramPaperFaces): PaperMap | null {
  const paper = faces.points.map(([x, y]): PaperPoint => [x, y]);
  const mapped = faces.rings.map((ring): MappedFace => {
    const corners = ring.map((index) => paper[index]!);
    const drawn = ring.map((index): [number, number] => [
      faces.points[index]![2],
      faces.points[index]![3],
    ]);
    return { ring: corners, map: ring.length >= 3 ? fittedMap(corners, drawn) : null };
  });
  if (!mapped.some((face) => face.map)) return null;
  return { faces: mapped, ...extentOf(paper) };
}

/**
 * A fold before any turn, from the kernel's paper scene: each face's map from
 * the paper, centred on its box as a capture keeps it, onto the scene. Null
 * for a fold that names nothing on its paper.
 */
export function foldOfScene(scene: {
  faces: readonly Pick<OristudioCpFoldedPaperFace, 'points' | 'outline'>[];
  sheet_points: OristudioCpFoldedPaperScene['sheet_points'];
}): PaperMap | null {
  const { x: cx, y: cy } = paperBoxCentre(scene);
  const sheet = scene.sheet_points.map(({ x, y }): PaperPoint => [x - cx, y - cy]);
  const mapped = scene.faces.map(({ points, outline }): MappedFace => {
    const named =
      points.length >= 3 &&
      points.length === outline.length &&
      points.every((index) => Number.isInteger(index) && index >= 0 && index < sheet.length);
    if (!named) return { ring: [], map: null };
    const corners = points.map((index) => sheet[index]!);
    return {
      ring: corners,
      map: fittedMap(
        corners,
        outline.map(({ x, y }) => [x, y] as const)
      ),
    };
  });
  if (!mapped.some((face) => face.map)) return null;
  return { faces: mapped, ...extentOf(sheet) };
}

/** `paper` with every face's map moved by `by` on the page after it. */
function movedPaper(paper: PaperMap, by: Mat2): PaperMap {
  return {
    ...paper,
    copyOf: paper.copyOf ?? paper,
    faces: paper.faces.map(({ ring, map }) => ({ ring, map: map && mul(by, map) })),
  };
}

/** `paper` with every face's map turned `degrees` clockwise on the page after it. */
function turnedPaper(paper: PaperMap, degrees: number): PaperMap {
  return movedPaper(paper, turnMatrix(degrees));
}

/**
 * A page with its turn taken off: the fold it was posed from, on the side the
 * page shows (each face's map turned back `rotationDeg`, its page's clockwise
 * turn). The fold a flat step's view is carried onto (`stepViewCarry.ts`).
 */
export function foldOfPage(page: PaperMap, rotationDeg: number): PaperMap {
  return turnedPaper(page, -rotationDeg);
}

/** A fold posed at a clockwise turn: the page it shows (`foldOfPage`'s inverse), as a live fold is read. */
export function pageOfFold(fold: PaperMap, rotationDeg: number): PaperMap {
  return turnedPaper(fold, rotationDeg);
}

/**
 * The page a step shown at `was` would show at `pose`: its turn taken off,
 * the rear pass when the side changes, and turned to the new one.
 */
export function pageShownAt(page: PaperMap, was: StoredFlatPose, pose: StoredFlatPose): PaperMap {
  const fold = foldOfPage(page, was.rotationDeg);
  return pageOfFold(was.side === pose.side ? fold : movedPaper(fold, REAR_PASS), pose.rotationDeg);
}

/** Whether two flat poses show the paper alike: one side, and turns within {@link SAME_TURN}, read round 360°. */
export function sameFlatPose(a: StoredFlatPose, b: StoredFlatPose): boolean {
  return a.side === b.side && turnsApart(a.rotationDeg, b.rotationDeg) <= SAME_TURN;
}

/**
 * The flat carry's pose for one sample: on the page's face `was` and the
 * fold's face `is`, the turn and mirror `g` with `g · folded = cards · shown`,
 * what keeps the sample as it was. Two within {@link SAME_DEGREES} are one.
 */
function flatPoseRule(cards: Mat2): PaperVoteRule<MappedFace, Orientation> {
  return {
    reads: (face) => Boolean(face.map),
    poseOf: (was, is) => {
      const shown = unit(was.map!);
      const folded = unit(is.map!);
      if (!shown || !folded) return null;
      return orientationOf(mul(mul(cards, shown), transpose(folded)));
    },
    same: sameOrientation,
  };
}

/** A flat carry, its turn not yet rounded: clockwise, in [0, 360). */
type FlatVote =
  | { status: 'carried'; side: 'front' | 'back'; turn: number; kept: number }
  | Extract<CarriedFlatPose, { status: 'not-carried' }>;

function flatVote(source: PoseCarrySource, fold: PaperMap, heldSide: 'front' | 'back'): FlatVote {
  const { page, turns } = source;
  const cards = turns.reduce<Mat2>(
    (turned, turn) => mul(turnOf(turn), turned),
    [
      [1, 0],
      [0, 1],
    ]
  );
  const vote = paperVote(page, fold, flatPoseRule(cards));
  if (vote.status === 'not-voted') return { status: 'not-carried', why: vote.why, kept: vote.kept };
  // Its samples' mean turn: the paper's big faces, which most samples fall on, say it most.
  let [cos, sin] = [0, 0];
  for (const { degrees } of vote.poses) {
    const radians = (degrees * Math.PI) / 180;
    cos += Math.cos(radians);
    sin += Math.sin(radians);
  }
  const degrees = (Math.atan2(sin, cos) * 180) / Math.PI;
  const { mirrored } = vote.poses[0];
  // A pose that mirrors is the fold's other side: the rear pass, turned to match (its first axis's image flips).
  const turn = (((mirrored ? degrees + 180 : degrees) % 360) + 360) % 360;
  return {
    status: 'carried',
    side: mirrored ? otherSide(heldSide) : heldSide,
    turn,
    kept: vote.kept,
  };
}

/**
 * The pose that keeps the most paper where `page` showed it, for a fold read
 * on `heldSide` (`fold`'s maps): each sample of the paper, its page
 * orientation before — the cards applied — and its face's map in the new
 * fold, implies a pose; the one most samples agree on is carried, as a side
 * and a clockwise turn (`paperVote`).
 */
export function carriedFlatPose(
  source: PoseCarrySource,
  fold: PaperMap,
  heldSide: 'front' | 'back'
): CarriedFlatPose {
  const vote = flatVote(source, fold, heldSide);
  if (vote.status !== 'carried') return vote;
  const rounded = Math.round(vote.turn * TURN_PRECISION) / TURN_PRECISION;
  return {
    status: 'carried',
    side: vote.side,
    rotationDeg: rounded >= 360 ? 0 : rounded,
    kept: vote.kept,
  };
}

/** A pose on the page: a clockwise turn in degrees, after the paper is mirrored left to right when `mirrored`. */
export interface PagePose {
  mirrored: boolean;
  degrees: number;
}

/**
 * `pose` with `cards` applied in order, each as it acts on the page
 * (`turnOf`), in exact degrees: a rotation adds its turn, counterclockwise
 * taking it off; a turn-over side to side mirrors the page and runs its turn
 * the other way; one top to bottom is that and a half turn. Not wrapped:
 * 33.333° and a quarter turn make 123.333°, give or take the float.
 */
export function pagePoseWithCards(pose: PagePose, cards: readonly TurnKind[]): PagePose {
  let { mirrored, degrees } = pose;
  for (const card of cards) {
    if (card.kind === 'turn-over') {
      mirrored = !mirrored;
      degrees = card.axis === 'horizontal' ? 180 - degrees : -degrees;
    } else {
      const by = turnRotationDegrees(card.rotate);
      degrees += card.rotate.direction === 'ccw' ? -by : by;
    }
  }
  return { mirrored, degrees };
}

/**
 * The turns, in degrees, that the paper moves by between two folds exactly:
 * multiples of an eighth of a turn, Fold's smallest preset. A Fold state's
 * Turn Over and Rotate are kept in the next state's fold, and a linked
 * pattern's held face often lies a quarter or an eighth of a turn from the
 * step before's.
 */
const EXACT_MOVE = 45;

/**
 * `carriedFlatPose` from a step whose own turn is known, `rotationDeg`, its
 * page kept at it (`source.page`). First the source's page with its turn
 * taken off (`foldOfPage`) votes, with no cards, for how the paper moved
 * between the two folds. When that is no turn, or a multiple of
 * {@link EXACT_MOVE}, within {@link SAME_TURN}, on either side, the paper
 * moved by exactly that, and the carried pose is the source's turn moved by
 * it and the cards applied in exact degrees (`pagePoseWithCards`), kept to a
 * thousandth as a step stores a turn (`storedTurnOf`): 33.333° copies as
 * 33.333°, not the vote's 33.33°. Cards act on every sample alike, so the
 * vote with them picks the same paper, keeps the same share and says the
 * same pose, but rounded. Otherwise the pose is the vote's.
 */
export function carriedFlatPoseFrom(
  source: PoseCarrySource,
  rotationDeg: number,
  fold: PaperMap,
  heldSide: 'front' | 'back'
): CarriedFlatPose {
  const moved = flatVote({ page: foldOfPage(source.page, rotationDeg), turns: [] }, fold, heldSide);
  if (moved.status === 'carried') {
    const exact = Math.round(moved.turn / EXACT_MOVE) * EXACT_MOVE;
    if (turnsApart(moved.turn, exact) <= SAME_TURN) {
      // The move is R(exact), after the rear pass when it reads on the other side.
      const carried = pagePoseWithCards(
        { mirrored: moved.side !== heldSide, degrees: rotationDeg + exact },
        source.turns
      );
      return {
        status: 'carried',
        side: carried.mirrored ? otherSide(heldSide) : heldSide,
        rotationDeg: storedTurnOf(carried.degrees),
        kept: moved.kept,
      };
    }
  }
  return carriedFlatPose(source, fold, heldSide);
}

/**
 * Each stored picture's page, read once: a picture is a value the diagram
 * replaces, never changes in place, so it is its own key, and the list that
 * offers every step as a source reads each page once.
 */
const pageOfPicture = new WeakMap<object, PaperMap | 'no-faces'>();

/** A step's flat picture's faces on the paper, if it keeps them and is drawn flat on the page. */
export function flatPageOf(step: DiagramStep): PaperMap | PoseCarryAbsence {
  if (isLockedStep(step)) return 'not-flat';
  const source = step.source;
  if (source?.kind !== 'cp' && source?.kind !== 'fold-step') return 'not-flat';
  const { render } = source;
  if (render.mode !== 'folded-flat' || drawnInPerspective(render)) return 'not-flat';
  const picture = step.picture;
  if (picture?.kind !== 'scene') return 'not-flat';
  const known = pageOfPicture.get(picture);
  if (known !== undefined) return known;
  const read = readPaperFaces(picture.paperFaces);
  const page =
    !read || read === NEWER_PAPER_FACES ? 'no-faces' : (pageOfPaperFaces(read.faces) ?? 'no-faces');
  pageOfPicture.set(picture, page);
  return page;
}

/**
 * What a step at `index` in the diagram's order starts a flat fold from: the
 * step right before it, when that step's picture is a flat fold with its
 * faces on the paper, and the cards between them in order. Nothing for the
 * first step, or one after a step drawn any other way, or after a newer
 * build's card.
 */
export function poseCarryAt(document: DiagramDocument, index: number): PoseCarryLookup {
  const turns: TurnKind[] = [];
  for (let at = Math.min(index, document.steps.length) - 1; at >= 0; at -= 1) {
    const entry = document.steps[at]!;
    if (isTurn(entry)) {
      const card = cardOf(entry);
      if (!card) return { status: 'none', why: 'unknown-turn' };
      turns.unshift(card);
      continue;
    }
    const page = flatPageOf(entry);
    return typeof page === 'string'
      ? { status: 'none', why: page }
      : { status: 'source', source: { page, turns } };
  }
  return { status: 'none', why: 'first' };
}

/** What the step `stepId` starts a flat fold from (`poseCarryAt`). */
export function poseCarryFor(document: DiagramDocument, stepId: string): PoseCarryLookup {
  const index = document.steps.findIndex((entry) => entry.id === stepId);
  return index < 0 ? { status: 'none', why: 'first' } : poseCarryAt(document, index);
}

/** What the step right after `step`, with no card between, starts a flat fold from: an import's next step. */
export function poseCarryAfter(step: DiagramStep): PoseCarryLookup {
  const page = flatPageOf(step);
  return typeof page === 'string'
    ? { status: 'none', why: page }
    : { status: 'source', source: { page, turns: [] } };
}

/**
 * Whether showing a linked pattern as `way` starts its flat pose afresh: shown
 * Folded, with no folded pose of its own and none it remembers (D19). Only
 * then is its pose carried from the step before; every other capture keeps
 * the step's own.
 */
export function startsFoldedAfresh(
  source: Pick<DiagramPosedSource, 'render' | 'remembered'>,
  way: DiagramShowAs
): boolean {
  if (way !== 'folded') return false;
  const { mode } = source.render;
  return mode !== 'folded-flat' && mode !== 'folded-3d' && source.remembered?.folded === undefined;
}
