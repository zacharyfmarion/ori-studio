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
 * Pure: no store, no kernel calls.
 */
import type {
  OristudioCpFoldedPaperFace,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import { turnRotationDegrees, type TurnKind } from '../../lib/steps/turn';
import {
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

/** A 2 × 2 matrix, row by row. */
type Mat2 = readonly [readonly [number, number], readonly [number, number]];

/** A point on the paper, centred on the paper's box. */
type PaperPoint = readonly [number, number];

/** One face: its outline on the paper, and the linear part of its map onto a picture; null when it has none. */
interface MappedFace {
  ring: readonly PaperPoint[];
  map: Mat2 | null;
}

/**
 * A step's paper, each face mapped onto a picture: the page a step was posed
 * on, or a fold before any turn.
 */
export interface PaperMap {
  faces: readonly MappedFace[];
  /** The paper's extent: its box is centred on the origin. */
  width: number;
  height: number;
}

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

/** How many samples across the paper, each way. */
const GRID = 48;
/** Two poses within this many degrees are one. */
const SAME_DEGREES = 1;
/** The least share of the paper a carried pose keeps where it was. */
const LEAST_KEPT = 0.3;
/** Two papers this close in size, relatively, are the same paper. */
const SAME_SIZE = 0.005;
/**
 * A turn kept to a hundredth of a degree: the noise of a stored picture's
 * rounded corners gone (a thousandth or so), and any angle a fold makes kept
 * closer than the eye can tell.
 */
const TURN_PRECISION = 100;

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
function orientationOf(m: Mat2): { degrees: number; mirrored: boolean } {
  const degrees = (Math.atan2(m[1][0], m[0][0]) * 180) / Math.PI;
  return { degrees: ((degrees % 360) + 360) % 360, mirrored: det(m) < 0 };
}

function sameOrientation(
  a: { degrees: number; mirrored: boolean },
  b: { degrees: number; mirrored: boolean }
): boolean {
  if (a.mirrored !== b.mirrored) return false;
  const apart = Math.abs(a.degrees - b.degrees) % 360;
  return Math.min(apart, 360 - apart) <= SAME_DEGREES;
}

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

/** The paper's extent from its points, which are centred on its box. */
function extentOf(points: Iterable<PaperPoint>): { width: number; height: number } {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return Number.isFinite(minX)
    ? { width: maxX - minX, height: maxY - minY }
    : { width: 0, height: 0 };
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

/** Even-odd: whether a point lies in a ring. */
function inside([x, y]: PaperPoint, ring: readonly PaperPoint[]): boolean {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

/** Each sample's face on a paper, or -1 off it: the faces bucketed by their boxes so a large fold is read fast. */
function facesUnder(map: PaperMap, samples: readonly PaperPoint[]): Int32Array {
  const cells = 32;
  const [x0, y0] = [-map.width / 2, -map.height / 2];
  const cellOf = (value: number, start: number, size: number) =>
    Math.min(cells - 1, Math.max(0, Math.floor(((value - start) / (size || 1)) * cells)));
  const buckets: number[][] = Array.from({ length: cells * cells }, () => []);
  map.faces.forEach(({ ring, map: faceMap }, face) => {
    if (!faceMap || ring.length < 3) return;
    const { width, height } = extentOf(ring);
    const [minX, minY] = [Math.min(...ring.map(([x]) => x)), Math.min(...ring.map(([, y]) => y))];
    for (let i = cellOf(minX, x0, map.width); i <= cellOf(minX + width, x0, map.width); i += 1) {
      for (
        let j = cellOf(minY, y0, map.height);
        j <= cellOf(minY + height, y0, map.height);
        j += 1
      ) {
        buckets[j * cells + i]!.push(face);
      }
    }
  });
  const found = new Int32Array(samples.length).fill(-1);
  samples.forEach((sample, index) => {
    const bucket =
      buckets[cellOf(sample[1], y0, map.height) * cells + cellOf(sample[0], x0, map.width)]!;
    for (const face of bucket) {
      if (inside(sample, map.faces[face]!.ring)) {
        found[index] = face;
        return;
      }
    }
  });
  return found;
}

/**
 * The pose that keeps the most paper where `page` showed it, for a fold read
 * on `heldSide` (`fold`'s maps): each sample of the paper, its page
 * orientation before — the cards applied — and its face's map in the new
 * fold, implies a pose; the one most samples agree on is carried, as a side
 * and a clockwise turn. The samples are nudged off round numbers, so none
 * sits on a crease of a 22.5° design.
 */
export function carriedFlatPose(
  source: PoseCarrySource,
  fold: PaperMap,
  heldSide: 'front' | 'back'
): CarriedFlatPose {
  const { page, turns } = source;
  const sameSize =
    Math.abs(page.width - fold.width) <= SAME_SIZE * Math.max(page.width, fold.width) &&
    Math.abs(page.height - fold.height) <= SAME_SIZE * Math.max(page.height, fold.height);
  if (!sameSize) return { status: 'not-carried', why: 'paper-size', kept: 0 };
  const cards = turns.reduce<Mat2>(
    (turned, turn) => mul(turnOf(turn), turned),
    [
      [1, 0],
      [0, 1],
    ]
  );
  const samples: PaperPoint[] = [];
  for (let row = 0; row < GRID; row += 1) {
    for (let column = 0; column < GRID; column += 1) {
      samples.push([
        -page.width / 2 + ((column + 0.5731) / GRID) * page.width,
        -page.height / 2 + ((row + 0.5413) / GRID) * page.height,
      ]);
    }
  }
  const before = facesUnder(page, samples);
  const now = facesUnder(fold, samples);
  // Each pose voted for, by its first sample's orientation, and the mean of its samples' turns.
  const votes: {
    orientation: ReturnType<typeof orientationOf>;
    count: number;
    cos: number;
    sin: number;
  }[] = [];
  let counted = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const was = before[index]!;
    const is = now[index]!;
    if (was < 0 || is < 0) continue;
    const shown = unit(page.faces[was]!.map!);
    const folded = unit(fold.faces[is]!.map!);
    if (!shown || !folded) continue;
    counted += 1;
    // The pose g with g · folded = cards · shown: what keeps this sample as it was.
    const orientation = orientationOf(mul(mul(cards, shown), transpose(folded)));
    const radians = (orientation.degrees * Math.PI) / 180;
    const vote = votes.find((each) => sameOrientation(each.orientation, orientation));
    if (vote) {
      vote.count += 1;
      vote.cos += Math.cos(radians);
      vote.sin += Math.sin(radians);
    } else votes.push({ orientation, count: 1, cos: Math.cos(radians), sin: Math.sin(radians) });
  }
  // The most samples, and among equals the first found: the same answer for the same folds.
  const best = votes.reduce<(typeof votes)[number] | null>(
    (top, vote) => (!top || vote.count > top.count ? vote : top),
    null
  );
  const kept = best && counted > 0 ? best.count / counted : 0;
  if (!best || kept < LEAST_KEPT) return { status: 'not-carried', why: 'too-little-kept', kept };
  // Its samples' mean turn: the paper's big faces, which most samples fall on, say it most.
  const degrees = (Math.atan2(best.sin, best.cos) * 180) / Math.PI;
  const { mirrored } = best.orientation;
  // A pose that mirrors is the fold's other side: the rear pass, turned to match (its first axis's image flips).
  const turn = (((mirrored ? degrees + 180 : degrees) % 360) + 360) % 360;
  const rounded = Math.round(turn * TURN_PRECISION) / TURN_PRECISION;
  const rotationDeg = rounded >= 360 ? 0 : rounded;
  return {
    status: 'carried',
    side: mirrored ? (heldSide === 'front' ? 'back' : 'front') : heldSide,
    rotationDeg,
    kept,
  };
}

/** A step's flat picture's faces on the paper, if it keeps them and is drawn flat on the page. */
export function flatPageOf(step: DiagramStep): PaperMap | PoseCarryAbsence {
  if (isLockedStep(step)) return 'not-flat';
  const source = step.source;
  if (source?.kind !== 'cp' && source?.kind !== 'fold-step') return 'not-flat';
  const { render } = source;
  if (render.mode !== 'folded-flat' || render.presentation?.kind === 'perspective')
    return 'not-flat';
  if (step.picture?.kind !== 'scene') return 'not-flat';
  const read = readPaperFaces(step.picture.paperFaces);
  if (!read || read === NEWER_PAPER_FACES) return 'no-faces';
  return pageOfPaperFaces(read.faces) ?? 'no-faces';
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
      if (entry.unknown) return { status: 'none', why: 'unknown-turn' };
      turns.unshift(
        entry.kind === 'turn-over'
          ? { kind: 'turn-over', axis: entry.axis }
          : { kind: 'rotate', rotate: entry.rotate }
      );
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
