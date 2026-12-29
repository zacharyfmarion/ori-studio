/**
 * The crease pattern a step's picture was made from, laid on its sheet: what
 * it is compared with the next step's by (`changedCreases.ts`).
 *
 * A step that keeps its own pattern has its exact lines. One linked to Edit's
 * has the small drawing it kept of it; Edit's sheet as it is now is never
 * read, since it may have moved on.
 *
 * Every crease is in shares of the sheet's longer side about the sheet's
 * middle, so files drawn at different sizes compare.
 *
 * Pure but for the patterns it keeps.
 */
import { creaseRoleOf } from '../../cp-workspace/references/creaseRole';
import type { SheetStroke, SheetThumbnail } from '../../cp-workspace/sheets/sheetThumbnail';
import type { Ends } from '../../fold/sequence/creaseStretches';
import { partialFoldDegrees } from '../../lib/foldAngle';
import type { Point } from '../../lib/geometry';
import { cpDocumentOf } from '../document/cpDocumentAsset';
import {
  isCpDocumentAsset,
  ownsPattern,
  posedRenderOf,
  type DiagramAsset,
  type DiagramCpDocumentAsset,
  type DiagramStep,
} from '../document/diagramDocument';

/** What a crease is in a flat fold of its pattern: folded one way or the other, lying flat, or the paper's edge. */
export const CREASE_ROLES = ['mountain', 'valley', 'flat', 'edge'] as const;
export type CreaseRole = (typeof CREASE_ROLES)[number];
/** What it is where it is folded. */
export const FOLDED_ROLES: readonly CreaseRole[] = ['mountain', 'valley'];

export interface SheetCrease extends Ends {
  role: CreaseRole;
}

export interface StepPattern {
  creases: readonly SheetCrease[];
  /** The sheet's sides, the longer one 1. */
  width: number;
  height: number;
  /** The sheet's longer side in pattern units, the paper's own in a picture's faces (`StepFaces.paper`). */
  unit: number;
  /** The most an end lies off where it was drawn, for a drawing kept short in the file; 0 for exact lines. */
  rounding: number;
}

/**
 * Whether a step is shown as its crease pattern, which draws its folds rather
 * than having them made. One that its import has not folded yet is shown so for
 * want of a picture.
 */
export const isShownAsPattern = ({ source, importStatus }: DiagramStep): boolean =>
  posedRenderOf(source)?.mode === 'crease-pattern' && importStatus === undefined;

/** A box, by its middle and its sides. */
interface Box {
  middle: Point;
  width: number;
  height: number;
}

/** The sheet whose outline, or edges, end at these points; null where they span none. */
export function sheetBoxOf(points: readonly Point[]): Box | null {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const [width, height] = [maxX - minX, maxY - minY];
  if (!(Math.max(width, height) > 0) || !Number.isFinite(width + height)) return null;
  return { middle: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, width, height };
}

/** Where a point drawn on `sheet` is, as a {@link StepPattern} has its creases. */
export function inSharesOf({ middle, width, height }: Box): (point: Point) => Point {
  const unit = Math.max(width, height);
  return ({ x, y }) => ({ x: (x - middle.x) / unit, y: (y - middle.y) / unit });
}

/** Lines drawn on `box` as creases of the sheet it is. A crease folded by 0° lies flat. */
function onSheet(
  box: Box,
  lines: readonly Pick<SheetStroke, 'x1' | 'y1' | 'x2' | 'y2' | 'role' | 'foldDegrees'>[]
): SheetCrease[] {
  const inShares = inSharesOf(box);
  return lines.map(({ x1, y1, x2, y2, role, foldDegrees }) => ({
    from: inShares({ x: x1, y: y1 }),
    to: inShares({ x: x2, y: y2 }),
    role:
      role === 'edge'
        ? 'edge'
        : (role === 'mountain' || role === 'valley') && foldDegrees !== 0
          ? role
          : 'flat',
  }));
}

/** A pattern of `creases` on `sheet`. */
const patternOn = (sheet: Box, creases: SheetCrease[], rounding = 0): StepPattern => {
  const unit = Math.max(sheet.width, sheet.height);
  return { creases, width: sheet.width / unit, height: sheet.height / unit, unit, rounding };
};

/** The exact lines of a pattern a step keeps. */
function ownPattern(asset: DiagramCpDocumentAsset, sheet: Box): StepPattern | null {
  const document = cpDocumentOf(asset);
  if (!document) return null;
  const lines = document.crease_pattern.line_segments.map((line) => ({
    x1: line.a.x,
    y1: line.a.y,
    x2: line.b.x,
    y2: line.b.y,
    role: creaseRoleOf(line),
    foldDegrees: partialFoldDegrees(line.fold_magnitude),
  }));
  return patternOn(sheet, onSheet(sheet, lines));
}

/** What a linked step's drawing was rounded to before one was kept finer (`captureThumbnail.ts`), in its box's units. */
const ROUNDED_TO = 0.1;

const isRounded = ({ strokes }: SheetThumbnail) => {
  const rounded = (value: number) =>
    Math.abs(value / ROUNDED_TO - Math.round(value / ROUNDED_TO)) < 1e-6;
  return strokes.every(
    ({ x1, y1, x2, y2 }) => rounded(x1) && rounded(y1) && rounded(x2) && rounded(y2)
  );
};

/**
 * A linked step's drawing; null for one without an edge. It was fitted to all
 * its lines, an aux line that overhangs the paper among them, so the sheet in
 * it is the box of its edges. `sheet` is the sheet it was drawn from, for a
 * pattern in that one's units rather than the drawing's.
 */
export function drawnPattern(thumbnail: SheetThumbnail, sheet?: Box): StepPattern | null {
  const drawn = sheetBoxOf(
    thumbnail.strokes
      .filter(({ role }) => role === 'edge')
      .flatMap(({ x1, y1, x2, y2 }) => [
        { x: x1, y: y1 },
        { x: x2, y: y2 },
      ])
  );
  if (!drawn) return null;
  const off = (ROUNDED_TO / 2) * Math.SQRT2;
  const rounding = isRounded(thumbnail) ? off / Math.max(drawn.width, drawn.height) : 0;
  return patternOn(sheet ?? drawn, onSheet(drawn, thumbnail.strokes), rounding);
}

/** The patterns read last, the latest first. */
const latest: { lines: object; sheet: Box; pattern: StepPattern | null }[] = [];

/**
 * How many patterns are kept: enough to go through a diagram pair by pair
 * reading each once. All those of a long one would take some 80 MB.
 */
const KEPT = 4;

const sameBox = (a: Box, b: Box) =>
  a.middle.x === b.middle.x &&
  a.middle.y === b.middle.y &&
  a.width === b.width &&
  a.height === b.height;

/** `read`, unless what it reads — `lines`, on `sheet` — is among the latest read. */
function kept(lines: object, sheet: Box, read: () => StepPattern | null): StepPattern | null {
  const at = latest.findIndex((each) => each.lines === lines && sameBox(each.sheet, sheet));
  const [entry] = at < 0 ? [{ lines, sheet, pattern: read() }] : latest.splice(at, 1);
  latest.unshift(entry!);
  latest.length = Math.min(latest.length, KEPT);
  return entry!.pattern;
}

/**
 * The crease pattern a step was made from; null for one with none to compare:
 * an upload, a step from Fold or References, a pattern that is gone or does
 * not read.
 */
export function stepPatternOf(
  source: DiagramStep['source'],
  assets: Readonly<Record<string, DiagramAsset>>
): StepPattern | null {
  if (source?.kind !== 'cp') return null;
  const sheet = sheetBoxOf(source.scope.region.boundary.flat());
  if (!sheet) return null;
  if (!ownsPattern(source))
    return kept(source.thumbnail, sheet, () => drawnPattern(source.thumbnail, sheet));
  const asset = assets[source.pattern];
  return isCpDocumentAsset(asset) ? kept(asset, sheet, () => ownPattern(asset, sheet)) : null;
}
