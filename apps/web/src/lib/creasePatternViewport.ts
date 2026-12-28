// `lib/` -> `cp-workspace/` for a type only, the direction `nativeProjectFile.ts`
// and `supersetFeatures.ts` already take for the annotation kinds.
import type { CpCheckClass } from '../cp-workspace/annotations/suppressionRegion';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpGridMetadata,
  OristudioCpGridState,
  OristudioCpLineSegment,
  OristudioCpSnapCandidates,
} from '../engine/oristudioCpTypes';
import { cpSnapIndexFor } from './cpSnapIndex';
import type { Point, PlotRect } from './geometry';
import { cpPaletteEntryForColor } from './oristudioCpPalette';

export const CP_VIEWBOX_SIZE = 720;
export const CP_WORLD_RECT: PlotRect = {
  x: 0,
  y: 0,
  width: CP_VIEWBOX_SIZE,
  height: CP_VIEWBOX_SIZE,
};
export const CP_PAPER_RECT: PlotRect = { x: 66, y: 54, width: 588, height: 588 };
export const CP_PAPER_SHADOW_RECT: PlotRect = { x: 56, y: 44, width: 608, height: 608 };
export const CP_EDITABLE_CANVAS_RECT: PlotRect = {
  x: CP_PAPER_RECT.x + CP_PAPER_RECT.width / 2 - 3000,
  y: CP_PAPER_RECT.y + CP_PAPER_RECT.height / 2 - 3000,
  width: 6000,
  height: 6000,
};
export const CP_EDITABLE_FIT_RECT: PlotRect = {
  x: CP_PAPER_RECT.x - 32,
  y: CP_PAPER_RECT.y - 32,
  width: CP_PAPER_RECT.width + 64,
  height: CP_PAPER_RECT.height + 64,
};
export const ORIEDITA_PAPER_MIN = -200;
export const ORIEDITA_PAPER_MAX = 200;
export const ORIEDITA_PAPER_SIZE = ORIEDITA_PAPER_MAX - ORIEDITA_PAPER_MIN;
export const ORIEDITA_PAPER_BOUNDS: CpModelBounds = {
  minX: ORIEDITA_PAPER_MIN,
  minY: ORIEDITA_PAPER_MIN,
  maxX: ORIEDITA_PAPER_MAX,
  maxY: ORIEDITA_PAPER_MAX,
  spanX: ORIEDITA_PAPER_SIZE,
  spanY: ORIEDITA_PAPER_SIZE,
};
const ORIEDITA_PAPER_CORNERS: Array<{ point: Point; label: string }> = [
  { point: { x: ORIEDITA_PAPER_MIN, y: ORIEDITA_PAPER_MIN }, label: 'paper top left' },
  { point: { x: ORIEDITA_PAPER_MAX, y: ORIEDITA_PAPER_MIN }, label: 'paper top right' },
  { point: { x: ORIEDITA_PAPER_MIN, y: ORIEDITA_PAPER_MAX }, label: 'paper bottom left' },
  { point: { x: ORIEDITA_PAPER_MAX, y: ORIEDITA_PAPER_MAX }, label: 'paper bottom right' },
];

const MODEL_PADDING_RATIO = 0.04;
const DEFAULT_SPAN = 1;
const MAX_GRID_LINES = 80;
const MAX_ORIEDITA_GRID_LINES = 460;
const GRID_EPSILON = 1e-9;
/**
 * Vertices and bare points win from further away than grid points and line
 * interiors do, because they are the targets a user aims *at* rather than falls
 * back to.
 *
 * It multiplies the radius it is given, so the widest live reach on this surface
 * is 1.75x the snap radius, not the radius — worth remembering when reading the
 * user's setting as if it were the maximum. See `cp-workspace/snapRadius.ts`.
 */
export const POINT_SNAP_DISTANCE_MULTIPLIER = 1.75;

export interface OristudioCpSelection {
  lines: number[];
  points: number[];
  circles: number[];
  texts: number[];
  faces: number[];
}

// Oriedita's canvas LineStyle enum (oriedita.editor.canvas.LineStyle).
export type OristudioCpLineStyle =
  'color' | 'black-white' | 'color-and-shape' | 'black-one-dot' | 'black-two-dot';

export const ORISTUDIO_CP_LINE_STYLES: readonly OristudioCpLineStyle[] = [
  'color',
  'black-white',
  'color-and-shape',
  'black-one-dot',
  'black-two-dot',
];

/**
 * Which channel a non-180 crease spends to show its fold angle.
 *
 * The two are alternatives, not a spectrum. `color` ramps hue, which costs the
 * mountain/valley reading as the fold flattens — the ramp converges both to the
 * same anchor at 0. `opacity` leaves hue alone, so `Red1` stays red and `Blue2`
 * stays blue at every angle, and spends alpha instead. Composing them would give
 * up the one property that makes `opacity` worth having.
 *
 * There is deliberately no "off": every member still encodes the angle, so a
 * non-180 crease can never render as a full fold.
 */
export type OristudioCpFoldAngleDisplay = 'color' | 'opacity';

export const ORISTUDIO_CP_FOLD_ANGLE_DISPLAYS: readonly OristudioCpFoldAngleDisplay[] = [
  'color',
  'opacity',
];

export const ORISTUDIO_CP_MIN_LINE_WIDTH = 1;
export const ORISTUDIO_CP_MAX_LINE_WIDTH = 8;
export const ORISTUDIO_CP_MIN_POINT_SIZE = 0;
export const ORISTUDIO_CP_MAX_POINT_SIZE = 10;

export interface OristudioCpViewportOptions {
  gridVisible: boolean;
  snapToGrid: boolean;
  snapToVertices: boolean;
  snapToLines: boolean;
  camvIssuesVisible?: boolean;
  /**
   * The **document-wide** check-suppression rule: which foldability classes are
   * not reported anywhere in this document.
   *
   * The document default that suppression regions override —
   * `cp-workspace/diagnostics/checkSuppression.ts` composes the two and owns the
   * predicate. Absent or empty means everything is reported, so a file written
   * before this existed reads as it always did.
   *
   * Distinct from {@link camvIssuesVisible}, which is not a per-class rule but
   * the whole overlay's switch: with it off nothing is drawn regardless of what
   * is listed here, which is exactly what it meant before.
   */
  suppressedCheckClasses?: readonly CpCheckClass[];
  /**
   * Numeric fold-angle badges on the canvas. **Labels only** — crease colour
   * always distinguishes a non-180 crease and is not gated by this.
   */
  foldAngleLabelsVisible?: boolean;
  /** Which channel a non-180 crease spends on its angle. Never "off". */
  foldAngleDisplay?: OristudioCpFoldAngleDisplay;
  lineStyle?: OristudioCpLineStyle;
  lineWidth?: number;
  pointSize?: number;
}

/**
 * The mode every fold-angle surface opens in — the View panel, the export
 * dialog, and the share card all seed from here.
 *
 * `opacity`, for the reason it was added: it is the only mode that keeps
 * mountain and valley readable at every angle, and the only one that survives
 * the monochrome line styles without contradicting them. `color` spends hue on
 * magnitude, so direction and magnitude compete for one channel and direction
 * loses as the fold flattens.
 *
 * Whichever mode this names must also be the `default:` arm of `foldAngleInk`,
 * which is pinned by test — see `cp-workspace/foldAngle/foldAngleRamp.ts`.
 */
export const DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY: OristudioCpFoldAngleDisplay = 'opacity';
export const DEFAULT_ORISTUDIO_CP_LINE_STYLE: OristudioCpLineStyle = 'color';
export const DEFAULT_ORISTUDIO_CP_LINE_WIDTH = 1;
export const DEFAULT_ORISTUDIO_CP_POINT_SIZE = 1;

export type OristudioCpViewportOptionKey = keyof OristudioCpViewportOptions;

/**
 * Maps an Oriedita LineColor to the crease-kind used by line-style dash rules.
 *
 * `unassigned` is the one kind with no upstream behaviour behind it: `NONE(-1)`
 * is declared in Oriedita's `LineColor` enum and drawn by nothing in its source,
 * because a crease whose fold angle is not yet decided is an Ori Studio state.
 * It is split out from `other` — the extra palette colours, which stay solid
 * under every style — so it can carry a signal of its own.
 */
export function cpLineStyleColorKind(
  color: string
): 'mountain' | 'valley' | 'edge' | 'aux' | 'unassigned' | 'other' {
  switch (color) {
    case 'Red1':
      return 'mountain';
    case 'Blue2':
      return 'valley';
    case 'Black0':
      return 'edge';
    case 'Cyan3':
      return 'aux';
    case 'None':
      return 'unassigned';
    default:
      return 'other';
  }
}

export function advanceOristudioCpLineStyle(style: OristudioCpLineStyle): OristudioCpLineStyle {
  const index = ORISTUDIO_CP_LINE_STYLES.indexOf(style);
  return ORISTUDIO_CP_LINE_STYLES[(index + 1) % ORISTUDIO_CP_LINE_STYLES.length];
}

export function clampOristudioCpLineWidth(value: number): number {
  if (!Number.isFinite(value)) return ORISTUDIO_CP_MIN_LINE_WIDTH;
  return Math.min(
    ORISTUDIO_CP_MAX_LINE_WIDTH,
    Math.max(ORISTUDIO_CP_MIN_LINE_WIDTH, Math.round(value))
  );
}

/**
 * What a line width steps by where it goes finer than the canvas's whole
 * numbers: the export dialog's Line width, and the View pane's Aux line width.
 */
export const ORISTUDIO_CP_FINE_LINE_WIDTH_STEP = 0.25;

/**
 * The thinnest a fine line width goes: a quarter of the canvas's thinnest
 * crease. See `CREASE_EXPORT_MIN_LINE_WIDTH` for why a quarter.
 */
export const ORISTUDIO_CP_MIN_FINE_LINE_WIDTH = 0.25;

/** A fine line width: the nearest quarter, from {@link ORISTUDIO_CP_MIN_FINE_LINE_WIDTH} to the canvas's widest. */
export function clampOristudioCpFineLineWidth(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_ORISTUDIO_CP_LINE_WIDTH;
  return Math.min(
    ORISTUDIO_CP_MAX_LINE_WIDTH,
    Math.max(ORISTUDIO_CP_MIN_FINE_LINE_WIDTH, Math.round(value * 4) / 4)
  );
}

/**
 * How wide an aux line draws, as a share of Line width, until someone sets Aux
 * line width: a little thinner than the creases, so a dense aux grid recedes
 * behind the mountains and valleys it guides without fading out.
 */
export const ORISTUDIO_CP_AUX_LINE_WIDTH_RATIO = 0.75;

/**
 * The aux line width Edit draws at: the one someone set (the app-wide
 * preference, `settingsStore.cpAuxLineWidth`), or — while nobody has — Line
 * width's {@link ORISTUDIO_CP_AUX_LINE_WIDTH_RATIO}, to the nearest quarter, so
 * it stays a little thinner at any Line width.
 */
export function resolveOristudioCpAuxLineWidth(stored: number | null, lineWidth: number): number {
  return clampOristudioCpFineLineWidth(stored ?? lineWidth * ORISTUDIO_CP_AUX_LINE_WIDTH_RATIO);
}

export function clampOristudioCpPointSize(value: number): number {
  if (!Number.isFinite(value)) return ORISTUDIO_CP_MIN_POINT_SIZE;
  return Math.min(
    ORISTUDIO_CP_MAX_POINT_SIZE,
    Math.max(ORISTUDIO_CP_MIN_POINT_SIZE, Math.round(value))
  );
}

export const EMPTY_ORISTUDIO_CP_SELECTION: OristudioCpSelection = {
  lines: [],
  points: [],
  circles: [],
  texts: [],
  faces: [],
};

export const DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS: OristudioCpViewportOptions = {
  gridVisible: true,
  snapToGrid: true,
  snapToVertices: true,
  snapToLines: true,
  camvIssuesVisible: true,
  foldAngleDisplay: DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
  lineStyle: 'color',
  lineWidth: 1,
  pointSize: 1,
};

export interface CpModelBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  spanX: number;
  spanY: number;
}

export interface CpGridLine {
  id: string;
  a: Point;
  b: Point;
  major: boolean;
}

export interface CpSnapTarget {
  point: Point;
  /**
   * `crossing` is where two creases cross and neither stops — a junction the
   * document does not have a vertex for yet, as opposed to `vertex`, which is
   * one it does. Only {@link nearestCpJunctionTarget} produces it.
   */
  kind: 'grid' | 'vertex' | 'point' | 'line' | 'crossing';
  label: string;
  distance: number;
}

export interface CpGridRenderOptions {
  canvasRect?: PlotRect;
  paperRect?: PlotRect;
}

export type OrieditaGridBaseState = 'hidden' | 'within-paper' | 'full';

export interface OrieditaGridBasis {
  baseState: OrieditaGridBaseState;
  gridSize: number;
  gridWidth: number;
  origin: Point;
  a: Point;
  b: Point;
  c: Point;
  diagonalMax: number;
  diagonalMin: number;
}

export function emptyOristudioCpSelection(): OristudioCpSelection {
  return { ...EMPTY_ORISTUDIO_CP_SELECTION };
}

export function cpSelectionSize(selection: OristudioCpSelection): number {
  return (
    selection.lines.length +
    selection.points.length +
    selection.circles.length +
    selection.texts.length +
    selection.faces.length
  );
}

export function cpVertexId(point: Point): string {
  return `${quantizeCoordinate(point.x)}:${quantizeCoordinate(point.y)}`;
}

/**
 * Deduplicate crease-segment endpoints into unique vertex positions (for drawing
 * the vertex dots). Only the points are needed, so this deliberately skips the
 * per-vertex line-id bookkeeping and string keys the old `getCpVertices` computed
 * and threw away: a nested numeric map keyed by the quantized coordinates avoids
 * allocating a string per endpoint — a hot path on dense patterns (tens of
 * thousands of segments) that reruns on every edit.
 */
export function getCpVertexPoints(
  document: OristudioCpDocumentSnapshot | null | undefined
): Point[] {
  if (!document) return [];

  const seen = new Map<number, Set<number>>();
  const points: Point[] = [];
  for (const segment of document.crease_pattern.line_segments) {
    for (const point of [segment.a, segment.b]) {
      const qx = Math.round(point.x * 1e9);
      const qy = Math.round(point.y * 1e9);
      let column = seen.get(qx);
      if (!column) {
        column = new Set<number>();
        seen.set(qx, column);
      }
      if (!column.has(qy)) {
        column.add(qy);
        points.push(point);
      }
    }
  }

  return points;
}

export function toggleCpSelectionList<T extends number | string>(ids: T[], id: T): T[] {
  return ids.includes(id)
    ? ids.filter((selectedId) => selectedId !== id)
    : Array.from(new Set([...ids, id])).sort((a, b) =>
        typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b))
      );
}

export function orieditaGridBaseState(state: string): OrieditaGridBaseState {
  const normalized = state.replace(/[_\s-]/gu, '').toLowerCase();
  switch (normalized) {
    case 'hidden':
      return 'hidden';
    case 'full':
      return 'full';
    case 'withinpaper':
      return 'within-paper';
    default:
      return 'within-paper';
  }
}

export function getOrieditaGridBasis(grid: OristudioCpGridMetadata): OrieditaGridBasis {
  const gridSize = normalizeOrieditaGridSize(grid.grid_size);
  const gridWidth = ORIEDITA_PAPER_SIZE / gridSize;
  const gridXLength = grid.grid_xa + grid.grid_xb * Math.sqrt(Math.max(0, grid.grid_xc));
  const gridYLength = grid.grid_ya + grid.grid_yb * Math.sqrt(Math.max(0, grid.grid_yc));
  // Oriedita Grid#setGrid stores the configured angle negated before calculating vector b.
  const angleRadians = (-grid.grid_angle * Math.PI) / 180;
  const a = { x: gridWidth * gridXLength, y: 0 };
  const b = {
    x: gridWidth * gridYLength * Math.cos(angleRadians),
    y: gridWidth * gridYLength * Math.sin(angleRadians),
  };
  const c = { x: b.x - a.x, y: b.y - a.y };
  const diagonalA = distance({ x: 0, y: 0 }, addPoints(a, b));
  const diagonalB = distance(a, b);
  return {
    baseState: resolveOrieditaGridBaseState(grid, gridXLength, gridYLength),
    gridSize,
    gridWidth,
    origin: { x: ORIEDITA_PAPER_MIN, y: ORIEDITA_PAPER_MAX },
    a,
    b,
    c,
    diagonalMax: Math.max(diagonalA, diagonalB),
    diagonalMin: Math.min(diagonalA, diagonalB),
  };
}

export function normalizeOrieditaGridSize(gridSize: number): number {
  if (!Number.isFinite(gridSize)) return 1;
  return Math.max(1, Math.trunc(gridSize));
}

export function normalizeOrieditaIntervalGridSize(intervalGridSize: number): number {
  if (!Number.isFinite(intervalGridSize)) return 1;
  return Math.max(1, Math.trunc(intervalGridSize));
}

// Mirrors Oriedita's GridMetadata.set_grid_angle clamp
// (Epsilon.GRID_ANGLE_THRESHOLD = 1.0 degree).
export const ORIEDITA_GRID_ANGLE_MIN = 1;
export const ORIEDITA_GRID_ANGLE_MAX = 179;

export function clampOrieditaGridAngle(gridAngle: number): number {
  if (!Number.isFinite(gridAngle)) return 90;
  return Math.min(ORIEDITA_GRID_ANGLE_MAX, Math.max(ORIEDITA_GRID_ANGLE_MIN, gridAngle));
}

// Mirrors Oriedita's GridMetadata.validate_grid: the resolved axis length
// `a + b * sqrt(c)` must be non-negative and at least Epsilon.UNKNOWN_1EN4 (1e-6).
const ORIEDITA_GRID_SCALE_EPSILON = 1e-6;

export function isValidOrieditaGridScale(a: number, b: number, c: number): boolean {
  const gridLength = a + b * Math.sqrt(c);
  return gridLength >= 0 && Math.abs(gridLength) >= ORIEDITA_GRID_SCALE_EPSILON;
}

export const ORIEDITA_GRID_SCALE_DEFAULTS = { a: 1, b: 0, c: 1 } as const;

/**
 * The state a grid the viewport is *showing* snaps and draws at. Displaying the
 * grid overrides the document's own state, so what you see extends past the
 * paper even when the document says `WITHIN_PAPER` — and snapping has to follow
 * the drawing or the two disagree about points the user can see.
 */
const VISIBLE_GRID_STATE: OristudioCpGridState = 'Full';

export function visibleOrieditaGridMetadata(
  grid: OristudioCpGridMetadata
): OristudioCpGridMetadata {
  return {
    ...grid,
    base_state: VISIBLE_GRID_STATE,
  };
}

/**
 * The grid a snap may land on, or `null` when the grid is not a candidate.
 *
 * **You can snap to exactly the grid points you can see.** Upstream has no
 * separate visibility flag: `Grid` carries a single tri-state and
 * `CreasePattern_Worker.getClosestPoint` searches the lattice whenever that
 * state is not `HIDDEN`, so gating our grid snapping on the Grid toggle is
 * upstream's own rule rather than a departure from it. Ori Studio's extra
 * Snapping toggle joins it here.
 *
 * Every snapper asks this one question — the canvas ring, the draw-tool anchor,
 * and (through {@link cpKernelSnapCandidates}) the kernel-resolved endpoint —
 * so a hidden grid cannot go on capturing one of them.
 */
export function snappableOrieditaGrid(
  grid: OristudioCpGridMetadata,
  options: OristudioCpViewportOptions
): OristudioCpGridMetadata | null {
  if (!options.snapToGrid || !options.gridVisible) return null;
  return visibleOrieditaGridMetadata(grid);
}

/**
 * The snap policy for a tool whose endpoint the *kernel* resolves — Angle
 * Restricted Line, which must project onto the angle system before it can know
 * what to snap to. The same question {@link snappableOrieditaGrid} answers,
 * in the command payload's vocabulary.
 */
export function cpKernelSnapCandidates(
  grid: OristudioCpGridMetadata,
  options: OristudioCpViewportOptions
): OristudioCpSnapCandidates {
  return {
    grid: snappableOrieditaGrid(grid, options) ? VISIBLE_GRID_STATE : 'Hidden',
    vertices: options.snapToVertices,
  };
}

function resolveOrieditaGridBaseState(
  grid: OristudioCpGridMetadata,
  gridXLength: number,
  gridYLength: number
): OrieditaGridBaseState {
  const baseState = orieditaGridBaseState(grid.base_state);
  if (baseState !== 'within-paper') return baseState;
  if (
    !nearlyEqual(gridXLength, 1) ||
    !nearlyEqual(gridYLength, 1) ||
    !nearlyEqual(grid.grid_angle, 90)
  ) {
    return 'full';
  }
  return baseState;
}

export function getEditableCpModelBounds(
  document: OristudioCpDocumentSnapshot | null | undefined
): CpModelBounds {
  const points: Point[] = [];
  const includeOrieditaPaper =
    !!document && orieditaGridBaseState(document.crease_pattern.grid.base_state) !== 'hidden';
  if (document) {
    if (includeOrieditaPaper) {
      points.push(
        { x: ORIEDITA_PAPER_MIN, y: ORIEDITA_PAPER_MIN },
        { x: ORIEDITA_PAPER_MAX, y: ORIEDITA_PAPER_MAX }
      );
    }
    for (const segment of document.crease_pattern.line_segments) {
      points.push(segment.a, segment.b);
    }
    for (const segment of document.crease_pattern.aux_line_segments) {
      points.push(segment.a, segment.b);
    }
    // Not spread: a large document's points overflow the argument limit.
    for (const point of document.crease_pattern.points) {
      points.push(point);
    }
    for (const circle of document.crease_pattern.circles) {
      points.push(
        { x: circle.x - circle.r, y: circle.y - circle.r },
        { x: circle.x + circle.r, y: circle.y + circle.r }
      );
    }
    for (const text of document.crease_pattern.texts) {
      points.push({ x: textCoordinate(text.x), y: textCoordinate(text.y) });
    }
  }

  if (points.length === 0) {
    return boundsFromMinMax(0, 0, DEFAULT_SPAN, DEFAULT_SPAN);
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }

  if (includeOrieditaPaper && pointsWithinOrieditaPaper(points)) {
    return { ...ORIEDITA_PAPER_BOUNDS };
  }

  const span = Math.max(maxX - minX, maxY - minY, DEFAULT_SPAN);
  const padding = span * MODEL_PADDING_RATIO;
  return boundsFromMinMax(minX - padding, minY - padding, maxX + padding, maxY + padding);
}

export function modelPointToCpSvg(
  point: Point,
  bounds: CpModelBounds,
  rect: PlotRect = CP_PAPER_RECT
): Point {
  return {
    x: rect.x + ((point.x - bounds.minX) / bounds.spanX) * rect.width,
    y: rect.y + ((point.y - bounds.minY) / bounds.spanY) * rect.height,
  };
}

export function cpSvgPointToModel(
  point: Point,
  bounds: CpModelBounds,
  rect: PlotRect = CP_PAPER_RECT
): Point {
  return {
    x: bounds.minX + ((point.x - rect.x) / rect.width) * bounds.spanX,
    y: bounds.minY + ((point.y - rect.y) / rect.height) * bounds.spanY,
  };
}

/**
 * The crease-pattern canvas's model ↔ SVG-user mapping — the *only* one.
 *
 * Every kind of thing on the canvas goes through this pair: creases, images,
 * text boxes, inline-simulation windows, and folded figures. That is not a
 * stylistic preference. Placement code works in user coordinates while the
 * document works in model coordinates, so the moment two call sites disagree
 * about the affine between them, objects get parked at coordinates that are
 * arithmetically correct and hundreds of units from where they render.
 *
 * That is exactly what happened: an `.ori` file's saved Oriedita camera was
 * folded into the surface's `modelToSvg` while folded figures kept using the
 * paper affine, so folding a pattern in a camera-carrying file parked the figure
 * ~1580 user units left and ~6930 below it. A saved camera describes the view
 * its author last had, not where the paper is; it belongs to the surface's own
 * `UserCamera` (which fits content on open), never to this mapping. Keep this
 * a pure function of the point.
 */
export function cpModelToSvg(point: Point): Point {
  return modelPointToCpSvg(point, ORIEDITA_PAPER_BOUNDS);
}

/** Inverse of {@link cpModelToSvg}. */
export function cpSvgToModel(point: Point): Point {
  return cpSvgPointToModel(point, ORIEDITA_PAPER_BOUNDS);
}

export function cpLineColorClass(color: string, mode: 'mvf' | 'agrh'): string {
  if (mode === 'agrh') return 'crease crease--kind-axial';
  const paletteEntry = cpPaletteEntryForColor(color);
  if (paletteEntry) {
    const legacyClass = legacyFoldClassForLineColor(color);
    return ['crease', legacyClass, `crease--line-color-${paletteEntry.cssClass}`]
      .filter(Boolean)
      .join(' ');
  }
  switch (color) {
    case 'Red1':
      return 'crease crease--fold-mountain';
    case 'Blue2':
      return 'crease crease--fold-valley';
    case 'Black0':
      return 'crease crease--fold-border';
    default:
      return 'crease crease--fold-flat';
  }
}

function legacyFoldClassForLineColor(color: string): string | null {
  switch (color) {
    case 'Red1':
      return 'crease--fold-mountain';
    case 'Blue2':
      return 'crease--fold-valley';
    case 'Black0':
      return 'crease--fold-border';
    case 'Cyan3':
      return 'crease--fold-flat';
    default:
      return null;
  }
}

export function cpLineAssignmentLabel(color: string): string {
  const paletteEntry = cpPaletteEntryForColor(color);
  if (paletteEntry) return paletteEntry.label.toLowerCase();
  switch (color) {
    case 'Red1':
      return 'mountain';
    case 'Blue2':
      return 'valley';
    case 'Black0':
      return 'edge';
    default:
      return 'auxiliary';
  }
}

export function getCpGridLines(
  bounds: CpModelBounds,
  grid: OristudioCpGridMetadata | number,
  intervalSize = 1,
  renderOptions: CpGridRenderOptions = {}
): CpGridLine[] {
  if (typeof grid !== 'number') {
    return getOrieditaGridLines(bounds, grid, renderOptions);
  }

  const gridSize = grid;
  const divisions = Math.min(MAX_GRID_LINES, Math.max(1, gridSize));
  const interval = Math.max(1, intervalSize);
  const lines: CpGridLine[] = [];

  for (let index = 0; index <= divisions; index += 1) {
    const x = bounds.minX + (bounds.spanX * index) / divisions;
    const y = bounds.minY + (bounds.spanY * index) / divisions;
    const major = index % interval === 0;
    lines.push({
      id: `x-${index}`,
      a: { x, y: bounds.minY },
      b: { x, y: bounds.maxY },
      major,
    });
    lines.push({
      id: `y-${index}`,
      a: { x: bounds.minX, y },
      b: { x: bounds.maxX, y },
      major,
    });
  }

  return lines;
}

export function getOrieditaGridLines(
  bounds: CpModelBounds,
  grid: OristudioCpGridMetadata,
  renderOptions: CpGridRenderOptions = {}
): CpGridLine[] {
  const basis = getOrieditaGridBasis(grid);
  if (basis.baseState === 'hidden' || !hasValidGridBasis(basis)) return [];
  return orieditaGridLinesForDrawingBounds(
    gridDrawingBounds(bounds, basis, renderOptions),
    grid,
    basis
  );
}

/**
 * Generate Oriedita grid lines over an explicit model-space region.
 *
 * Unlike {@link getOrieditaGridLines}, this does not derive the drawing bounds
 * from a fixed canvas rect. The caller supplies the currently visible model
 * region (e.g. from the live pan/zoom transform), which lets the grid follow
 * the viewport and appear effectively infinite, matching Oriedita's behavior of
 * repainting the grid across the visible canvas on every frame.
 */
export function orieditaGridLinesForModelBounds(
  drawingBounds: CpModelBounds,
  grid: OristudioCpGridMetadata
): CpGridLine[] {
  const basis = getOrieditaGridBasis(grid);
  if (basis.baseState === 'hidden' || !hasValidGridBasis(basis)) return [];
  return orieditaGridLinesForDrawingBounds(drawingBounds, grid, basis);
}

/**
 * Build a model-space bounding box from viewport corner points, padded by a
 * margin so small pans do not immediately reveal an ungridded edge before the
 * grid is regenerated.
 */
export function expandedModelBoundsFromPoints(points: Point[], marginRatio = 0.5): CpModelBounds {
  const bounds = boundsFromPoints(points);
  const marginX = bounds.spanX * marginRatio;
  const marginY = bounds.spanY * marginRatio;
  return boundsFromMinMax(
    bounds.minX - marginX,
    bounds.minY - marginY,
    bounds.maxX + marginX,
    bounds.maxY + marginY
  );
}

function orieditaGridLinesForDrawingBounds(
  drawingBounds: CpModelBounds,
  grid: OristudioCpGridMetadata,
  basis: OrieditaGridBasis
): CpGridLine[] {
  let { minA, maxA, minB, maxB } = gridIndexRange(drawingBounds, basis);
  if (basis.baseState === 'within-paper') {
    minA = Math.max(0, minA);
    maxA = Math.min(basis.gridSize, maxA);
    minB = Math.max(0, minB);
    maxB = Math.min(basis.gridSize, maxB);
  }
  if (minA > maxA || minB > maxB) return [];

  const offsetA = positiveModulo(minA, basis.gridSize);
  const offsetB = positiveModulo(minB, basis.gridSize);
  const startA = minA - offsetA;
  const startB = minB - offsetB;
  const lineStep = gridLineStep(minA, maxA, minB, maxB, grid.draw_diagonal_gridlines);
  const lines: CpGridLine[] = [];

  for (let i = startA; i <= maxA; i += lineStep) {
    const a = gridPoint(basis, i, minB);
    const b = gridPoint(basis, i, maxB);
    lines.push({
      id: `oriedita-a-${i}`,
      a,
      b,
      major: isIntervalLine(i, grid.interval_grid_size, grid.vertical_scale_position),
    });
  }

  for (let i = startB; i <= maxB; i += lineStep) {
    const a = gridPoint(basis, minA, i);
    const b = gridPoint(basis, maxA, i);
    lines.push({
      id: `oriedita-b-${i}`,
      a,
      b,
      major: isIntervalLine(i, grid.interval_grid_size, grid.horizontal_scale_position),
    });
  }

  if (grid.draw_diagonal_gridlines) {
    for (let i = minA - (offsetA + offsetB); i <= maxA; i += lineStep) {
      const a = gridPoint(basis, i, minB);
      lines.push({
        id: `oriedita-diagonal-a-${i}`,
        a,
        b: addPoints(a, scalePoint(basis.c, i - minA)),
        major: isIntervalLine(i + minB, grid.interval_grid_size, 0),
      });
    }
    for (let i = minB - (offsetA + offsetB); i <= maxB; i += lineStep) {
      const a = gridPoint(basis, maxA, i);
      lines.push({
        id: `oriedita-diagonal-b-${i}`,
        a,
        b: addPoints(a, scalePoint(basis.c, maxB - i)),
        major: isIntervalLine(i + maxA, grid.interval_grid_size, 0),
      });
    }
  }

  return lines;
}

export function closestOrieditaGridPoint(
  point: Point,
  grid: OristudioCpGridMetadata
): Point | null {
  const basis = getOrieditaGridBasis(grid);
  if (basis.baseState === 'hidden' || !hasValidGridBasis(basis)) return null;

  const searchRadius = basis.diagonalMax;
  const bounds = boundsFromMinMax(
    point.x - searchRadius,
    point.y - searchRadius,
    point.x + searchRadius,
    point.y + searchRadius
  );
  const { minA, maxA, minB, maxB } = gridIndexRange(bounds, basis);
  let bestPoint: Point | null = null;
  let bestDistance = searchRadius;

  for (let i = minA; i <= maxA; i += 1) {
    for (let j = minB; j <= maxB; j += 1) {
      const candidate = gridPoint(basis, i, j);
      if (basis.baseState === 'within-paper' && !isWithinOrieditaPaper(candidate)) continue;
      const candidateDistance = distance(point, candidate);
      if (candidateDistance <= bestDistance) {
        bestDistance = candidateDistance;
        bestPoint = candidate;
      }
    }
  }

  return bestPoint;
}

export function nearestCpSnapTarget(
  document: OristudioCpDocumentSnapshot,
  point: Point,
  bounds: CpModelBounds,
  options: OristudioCpViewportOptions,
  maxDistance = Math.max(bounds.spanX, bounds.spanY) * 0.015
): CpSnapTarget | null {
  let best: CpSnapTarget | null = null;
  const pointSnapDistance = maxDistance * POINT_SNAP_DISTANCE_MULTIPLIER;
  const consider = (target: CpSnapTarget, targetMaxDistance = maxDistance) => {
    if (!withinSnapDistance(target, targetMaxDistance)) return;
    if (!best || target.distance < best.distance) best = target;
  };

  if (options.snapToVertices) {
    const end = nearestLineEndTarget(
      document.crease_pattern.line_segments,
      point,
      pointSnapDistance
    );
    if (end) consider(end, pointSnapDistance);
    document.crease_pattern.points.forEach((candidate, index) => {
      consider(pointTarget(candidate, point, 'point', `point ${index + 1}`), pointSnapDistance);
    });
    ORIEDITA_PAPER_CORNERS.forEach((corner) => {
      consider(pointTarget(corner.point, point, 'vertex', corner.label), pointSnapDistance);
    });
  }

  if (options.snapToLines) {
    const line = nearestLineTarget(document.crease_pattern.line_segments, point, maxDistance);
    if (line) consider(line);
  }

  const snapGrid = snappableOrieditaGrid(document.crease_pattern.grid, options);
  if (snapGrid) {
    const gridPoint = closestOrieditaGridPoint(point, snapGrid);
    if (gridPoint) {
      consider(pointTarget(gridPoint, point, 'grid', 'grid'));
    }
  }

  return best;
}

/**
 * The snap of whichever anchor lands nearest a target, and that anchor: what
 * asking {@link nearestCpSnapTarget} of each anchor in turn, and keeping the
 * first of the nearest, gives. Dragging a selection snaps this way, by its line
 * ends and the corners of its frame.
 *
 * A selection's lines share their ends, so most anchors repeat. An anchor equal
 * to one already asked about gets the same answer, which cannot replace it,
 * since a later answer wins only when strictly nearer, so it is not asked again.
 */
export function nearestCpSnapTargetOfAnchors(
  document: OristudioCpDocumentSnapshot,
  anchors: readonly Point[],
  bounds: CpModelBounds,
  options: OristudioCpViewportOptions,
  maxDistance?: number
): { target: CpSnapTarget; anchor: Point } | null {
  // Keyed by the coordinates as text, which tells every two numbers apart
  // except 0 and -0, and those snap alike.
  const asked = new Set<string>();
  let best: { target: CpSnapTarget; anchor: Point } | null = null;
  for (const anchor of anchors) {
    const key = `${anchor.x},${anchor.y}`;
    if (asked.has(key)) continue;
    asked.add(key);
    const target = nearestCpSnapTarget(document, anchor, bounds, options, maxDistance);
    if (target && (!best || target.distance < best.target.distance)) best = { target, anchor };
  }
  return best;
}

/**
 * The line end nearest `point` within `reach`, as the vertex target walking
 * every line's `a` then `b` would settle on: the nearest, and of equally near
 * ones the first met. Asked of {@link cpSnapIndexFor}, so only the ends near
 * `point` are measured, each the way the walk measures it.
 *
 * Splicing this answer into a walk is exact because the walk keeps a candidate
 * only when it is strictly nearer than the best so far: the first-met nearest
 * end is what the line ends would have left as best, whatever came before or
 * comes after them.
 */
function nearestLineEndTarget(
  segments: readonly OristudioCpLineSegment[],
  point: Point,
  reach: number
): CpSnapTarget | null {
  let best = -1;
  let bestDistance = 0;
  cpSnapIndexFor(segments).forEachEndNear(point.x, point.y, reach, (end) => {
    const segment = segments[end >> 1];
    const candidate = distance(end & 1 ? segment.b : segment.a, point);
    if (!(candidate <= reach)) return;
    if (best < 0 || candidate < bestDistance || (candidate === bestDistance && end < best)) {
      best = end;
      bestDistance = candidate;
    }
  });
  if (best < 0) return null;
  const segment = segments[best >> 1];
  const which = best & 1 ? 'end' : 'start';
  return pointTarget(
    best & 1 ? segment.b : segment.a,
    point,
    'vertex',
    `line ${(best >> 1) + 1} ${which}`
  );
}

/**
 * The point on a line nearest `point` within `reach`, as walking every line
 * would settle on it: the nearest, and of equally near ones the lowest line.
 * See {@link nearestLineEndTarget}.
 */
function nearestLineTarget(
  segments: readonly OristudioCpLineSegment[],
  point: Point,
  reach: number
): CpSnapTarget | null {
  const best: { line: number; distance: number; point: Point | null } = {
    line: -1,
    distance: 0,
    point: null,
  };
  cpSnapIndexFor(segments).forEachLineNear(point.x, point.y, reach, (line) => {
    const projected = closestPointOnSegment(point, segments[line]);
    const candidate = distance(projected, point);
    if (!(candidate <= reach)) return;
    if (
      best.line < 0 ||
      candidate < best.distance ||
      (candidate === best.distance && line < best.line)
    ) {
      best.line = line;
      best.distance = candidate;
      best.point = projected;
    }
  });
  if (best.line < 0 || !best.point) return null;
  return pointTarget(best.point, point, 'line', `line ${best.line + 1}`);
}

/**
 * The lines whose nearest point to `point` is within `reach`, and how far that
 * is, in document order: what filtering every line by that test would keep.
 */
function linesWithin(
  segments: readonly OristudioCpLineSegment[],
  point: Point,
  reach: number
): { line: number; away: number }[] {
  const found: { line: number; away: number }[] = [];
  cpSnapIndexFor(segments).forEachLineNear(point.x, point.y, reach, (line) => {
    const away = distance(closestPointOnSegment(point, segments[line]), point);
    if (away <= reach) found.push({ line, away });
  });
  return found.sort((first, second) => first.line - second.line);
}

export function nearestOrieditaDrawPointTarget(
  document: OristudioCpDocumentSnapshot,
  point: Point,
  bounds: CpModelBounds,
  options: OristudioCpViewportOptions,
  maxDistance = Math.max(bounds.spanX, bounds.spanY) * 0.015
): CpSnapTarget | null {
  let best: CpSnapTarget | null = null;
  const pointSnapDistance = maxDistance * POINT_SNAP_DISTANCE_MULTIPLIER;
  const consider = (target: CpSnapTarget, targetMaxDistance = maxDistance) => {
    if (!withinSnapDistance(target, targetMaxDistance)) return;
    if (!best || target.distance < best.distance) best = target;
  };

  if (options.snapToVertices) {
    const end = nearestLineEndTarget(
      document.crease_pattern.line_segments,
      point,
      pointSnapDistance
    );
    if (end) consider(end, pointSnapDistance);
    document.crease_pattern.points.forEach((candidate, index) => {
      consider(pointTarget(candidate, point, 'point', `point ${index + 1}`), pointSnapDistance);
    });
    document.crease_pattern.circles.forEach((circle, index) => {
      consider(
        pointTarget({ x: circle.x, y: circle.y }, point, 'point', `circle ${index + 1} center`),
        pointSnapDistance
      );
    });
    ORIEDITA_PAPER_CORNERS.forEach((corner) => {
      consider(pointTarget(corner.point, point, 'vertex', corner.label), pointSnapDistance);
    });
  }

  const snapGrid = snappableOrieditaGrid(document.crease_pattern.grid, options);
  if (snapGrid) {
    const gridPoint = closestOrieditaGridPoint(point, snapGrid);
    if (gridPoint) {
      consider(pointTarget(gridPoint, point, 'grid', 'grid'));
    }
  }

  return best;
}

/**
 * The nearest place a click could put a *junction*: an existing vertex, or a
 * point where two creases cross and the document has no vertex yet.
 *
 * {@link nearestOrieditaDrawPointTarget} cannot answer the second half. It knows
 * endpoints, bare points, circle centres, paper corners and grid points — every
 * position something is already *at* — and a crossing is by definition none of
 * those. Oriedita gets by with that because its lines are cut wherever they
 * cross; `snapsToCreaseCrossings` says how ours come not to be, and which tools
 * ask here. A line drawn to within a hair of such a crossing would miss it and
 * cut slivers off both lines, and `VertexInsertOnCreases`, which splits at the
 * point it is given, at 1e-4 model units, would split one and leave the other
 * whole.
 *
 * Crossings join the *vertex* class rather than outranking it: both compete at
 * `POINT_SNAP_DISTANCE_MULTIPLIER × maxDistance` and the nearer wins, so a
 * vertex one pixel away is not shouldered aside by a crossing eight away. Grid
 * and line targets stay where they were, behind both.
 *
 * A pair that merely *touches* — one crease ending on another's interior, or two
 * sharing an endpoint — is not a crossing: the meeting point is already an
 * endpoint, so the vertex snap owns it and reporting it twice would only make
 * the two answers race. {@link segmentCrossingPoint} tells the two apart.
 *
 * This runs on every pointer move, and trying every pair of lines near the
 * cursor is slow where they are many. A crossing is no nearer than either of its
 * lines, so a line further off than the best target so far is left out.
 */
export function nearestCpJunctionTarget(
  document: OristudioCpDocumentSnapshot,
  point: Point,
  bounds: CpModelBounds,
  options: OristudioCpViewportOptions,
  maxDistance = Math.max(bounds.spanX, bounds.spanY) * 0.015
): CpSnapTarget | null {
  const best = nearestOrieditaDrawPointTarget(document, point, bounds, options, maxDistance);
  if (!options.snapToVertices) return best;

  let reach = Math.min(
    maxDistance * POINT_SNAP_DISTANCE_MULTIPLIER,
    best ? best.distance : Infinity
  );
  const segments = document.crease_pattern.line_segments;
  const near = linesWithin(segments, point, reach);

  let nearest: CpSnapTarget | null = best;
  for (let i = 0; i < near.length; i += 1) {
    const first = near[i];
    if (first.away > reach) continue;
    for (let j = i + 1; j < near.length; j += 1) {
      const second = near[j];
      if (second.away > reach) continue;
      const at = segmentCrossingPoint(segments[first.line], segments[second.line]);
      if (!at) continue;
      const away = distance(at, point);
      if (away > reach || (nearest && away >= nearest.distance)) continue;
      nearest = pointTarget(
        at,
        point,
        'crossing',
        `line ${first.line + 1} x line ${second.line + 1}`
      );
      reach = away;
    }
  }

  return nearest;
}

/** The kernel welds two points this near into one (`Epsilon::POINT`). */
const WELD_DISTANCE = 2.5e-4;

/**
 * Where two segments cross, each having an end on either side of the other. An
 * end within the weld distance of the other line is on neither side: rounding
 * carries many an end a hair past the line it stops at, and sets two lines drawn
 * one along the other a hair apart, to cross anywhere.
 */
function segmentCrossingPoint(
  first: OristudioCpLineSegment,
  second: OristudioCpLineSegment
): Point | null {
  const r = { x: first.b.x - first.a.x, y: first.b.y - first.a.y };
  const s = { x: second.b.x - second.a.x, y: second.b.y - second.a.y };
  const denominator = r.x * s.y - r.y * s.x;
  if (denominator === 0) return null;

  const offset = { x: second.a.x - first.a.x, y: second.a.y - first.a.y };
  const t = (offset.x * s.y - offset.y * s.x) / denominator;
  const u = (offset.x * r.y - offset.y * r.x) / denominator;
  // The weld distance, square to the other line, as a part of each segment.
  const hairOfFirst = (WELD_DISTANCE * Math.hypot(s.x, s.y)) / Math.abs(denominator);
  const hairOfSecond = (WELD_DISTANCE * Math.hypot(r.x, r.y)) / Math.abs(denominator);
  if (t <= hairOfFirst || t >= 1 - hairOfFirst) return null;
  if (u <= hairOfSecond || u >= 1 - hairOfSecond) return null;

  return { x: first.a.x + r.x * t, y: first.a.y + r.y * t };
}

export function textCoordinate(value: number | { 0: number }): number {
  return typeof value === 'number' ? value : value[0];
}

function boundsFromMinMax(minX: number, minY: number, maxX: number, maxY: number): CpModelBounds {
  return {
    minX,
    minY,
    maxX,
    maxY,
    spanX: Math.max(DEFAULT_SPAN * 1e-6, maxX - minX),
    spanY: Math.max(DEFAULT_SPAN * 1e-6, maxY - minY),
  };
}

function pointsWithinOrieditaPaper(points: Point[]): boolean {
  return points.every(isWithinOrieditaPaper);
}

function isWithinOrieditaPaper(point: Point): boolean {
  return (
    point.x >= ORIEDITA_PAPER_MIN - GRID_EPSILON &&
    point.x <= ORIEDITA_PAPER_MAX + GRID_EPSILON &&
    point.y >= ORIEDITA_PAPER_MIN - GRID_EPSILON &&
    point.y <= ORIEDITA_PAPER_MAX + GRID_EPSILON
  );
}

function hasValidGridBasis(basis: OrieditaGridBasis): boolean {
  const determinant = basis.a.x * basis.b.y - basis.b.x * basis.a.y;
  return Math.abs(determinant) > GRID_EPSILON;
}

function gridDrawingBounds(
  bounds: CpModelBounds,
  basis: OrieditaGridBasis,
  renderOptions: CpGridRenderOptions
): CpModelBounds {
  if (basis.baseState !== 'full') return bounds;
  const canvasRect = renderOptions.canvasRect ?? CP_WORLD_RECT;
  const paperRect = renderOptions.paperRect ?? CP_PAPER_RECT;
  const points = [
    cpSvgPointToModel({ x: canvasRect.x, y: canvasRect.y }, bounds, paperRect),
    cpSvgPointToModel({ x: canvasRect.x + canvasRect.width, y: canvasRect.y }, bounds, paperRect),
    cpSvgPointToModel({ x: canvasRect.x, y: canvasRect.y + canvasRect.height }, bounds, paperRect),
    cpSvgPointToModel(
      { x: canvasRect.x + canvasRect.width, y: canvasRect.y + canvasRect.height },
      bounds,
      paperRect
    ),
  ];
  return boundsFromPoints(points);
}

function gridIndexRange(bounds: CpModelBounds, basis: OrieditaGridBasis) {
  const indices = [
    gridIndex({ x: bounds.minX, y: bounds.minY }, basis),
    gridIndex({ x: bounds.minX, y: bounds.maxY }, basis),
    gridIndex({ x: bounds.maxX, y: bounds.minY }, basis),
    gridIndex({ x: bounds.maxX, y: bounds.maxY }, basis),
  ];
  return {
    minA: floorGridIndex(Math.min(...indices.map((point) => point.x))),
    maxA: ceilGridIndex(Math.max(...indices.map((point) => point.x))),
    minB: floorGridIndex(Math.min(...indices.map((point) => point.y))),
    maxB: ceilGridIndex(Math.max(...indices.map((point) => point.y))),
  };
}

function boundsFromPoints(points: Point[]): CpModelBounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return boundsFromMinMax(minX, minY, maxX, maxY);
}

function gridIndex(point: Point, basis: OrieditaGridBasis): Point {
  const determinant = basis.a.x * basis.b.y - basis.b.x * basis.a.y;
  const x = point.x - basis.origin.x;
  const y = point.y - basis.origin.y;
  return {
    x: (basis.b.y / determinant) * x + (-basis.b.x / determinant) * y,
    y: (-basis.a.y / determinant) * x + (basis.a.x / determinant) * y,
  };
}

function gridPoint(basis: OrieditaGridBasis, aIndex: number, bIndex: number): Point {
  return addPoints(
    basis.origin,
    addPoints(scalePoint(basis.a, aIndex), scalePoint(basis.b, bIndex))
  );
}

function floorGridIndex(value: number): number {
  return Math.floor(value + GRID_EPSILON);
}

function ceilGridIndex(value: number): number {
  return Math.ceil(value - GRID_EPSILON);
}

function positiveModulo(value: number, modulo: number): number {
  const safeModulo = Math.max(1, Math.trunc(modulo));
  return ((value % safeModulo) + safeModulo) % safeModulo;
}

function quantizeCoordinate(value: number): string {
  return String(Math.round(value * 1e9));
}

function isIntervalLine(index: number, intervalSize: number, position: number): boolean {
  const interval = Math.max(1, Math.trunc(intervalSize));
  return positiveModulo(index, interval) === positiveModulo(position, interval);
}

function gridLineStep(
  minA: number,
  maxA: number,
  minB: number,
  maxB: number,
  includeDiagonals: boolean
): number {
  const baseCount = Math.max(0, maxA - minA + 1) + Math.max(0, maxB - minB + 1);
  const estimatedCount = includeDiagonals ? baseCount * 2 : baseCount;
  return Math.max(1, Math.ceil(estimatedCount / MAX_ORIEDITA_GRID_LINES));
}

function addPoints(a: Point, b: Point): Point {
  return { x: a.x + b.x, y: a.y + b.y };
}

function scalePoint(point: Point, scalar: number): Point {
  return { x: point.x * scalar, y: point.y * scalar };
}

function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= GRID_EPSILON;
}

/**
 * Written as `<=` rather than `!(> max)` on purpose: a candidate with a
 * non-finite coordinate has a NaN distance, which fails every comparison — it
 * would pass a `> max` rejection, become `best` whenever nothing valid came
 * before it, and then never be displaced, so every snap from there on would
 * resolve to `(NaN, NaN)`. A document with such an endpoint should not exist
 * (the kernel refuses the transform that produced one, and the project reader
 * drops any it finds), but the snap must not be the thing that amplifies it.
 */
function withinSnapDistance(target: CpSnapTarget, maxDistance: number): boolean {
  return target.distance <= maxDistance;
}

function pointTarget(
  candidate: Point,
  point: Point,
  kind: CpSnapTarget['kind'],
  label: string
): CpSnapTarget {
  return {
    point: candidate,
    kind,
    label,
    distance: distance(candidate, point),
  };
}

function closestPointOnSegment(point: Point, segment: OristudioCpLineSegment): Point {
  const dx = segment.b.x - segment.a.x;
  const dy = segment.b.y - segment.a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return segment.a;
  const t = Math.max(
    0,
    Math.min(1, ((point.x - segment.a.x) * dx + (point.y - segment.a.y) * dy) / lengthSquared)
  );
  return {
    x: segment.a.x + dx * t,
    y: segment.a.y + dy * t,
  };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
