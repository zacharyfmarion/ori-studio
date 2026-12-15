/**
 * The crease-pattern pane in Edit's vocabulary: each crease the pane shows as
 * the line Edit's document would hold for it, so the pane is drawn the way
 * Edit's canvas draws a crease pattern — its role inks, widths and dashes,
 * on the canvas's own ground, no paper — and reads the same as the pattern
 * Send to Edit lands.
 *
 * - The border is Edit's `Black0`, a fold its `Red1` or `Blue2` by the letter
 *   it has from the front. A crease of a 3D state that stands open, short of
 *   flat, carries its angle as Edit's lines do (`fold_magnitude`), so the
 *   pane shades it on Edit's fold-angle ramp and badges it with the number
 *   (`foldCreaseAngleBadgeInputs`), as Edit's canvas draws the same pattern
 *   (`implementation-plans/fold-3d-folds.md` §4).
 * - A flat crease — a precrease, or a fold undone — and a crease mark — a
 *   pinch, a segment (`foldPaneMark`) — are what Send to Edit lands them as
 *   (`foldEngineIoSendToEdit`): auxiliary lines, Edit's `Cyan3`, in the ink
 *   and line style Edit draws its auxiliary lines in.
 * - The instruction — the step's own creases and marks, or the ones a
 *   previewed fold would add — is the line a tool is drawing, kept apart for
 *   the pane to draw as Edit draws a tool's preview: in the colour of the line
 *   it makes, solid (`useFoldCreasePatternStrokes`). A fold's is its crease
 *   colour; a precrease's, left flat, is the auxiliary colour it has from the
 *   next step on, not the letter it was folded with.
 *
 * Which creases are shown, and which are the instruction, is the pane's one
 * rule (`foldPaneCrease`), shared with the paper picture of the same state
 * (`creasePatternPaperScene`). Coordinates are sheet units, y up: the pane's
 * model space, which it maps to user space itself (`foldUnitToUser`).
 *
 * Pure: no React, no store, no DOM.
 */
import type { CpLineSegmentInput } from '../../cp-workspace/adapters/cpSnapshotToScene';
import type { FoldAngleBadgeInput } from '../../cp-workspace/foldAngle/foldAngleBadges';
import { degreesToFoldMagnitude, foldAngleFromParts } from '../../lib/foldAngle';
import type { Point } from '../../lib/geometry';
import type { FoldSpatialScene } from '../engine/foldEngineSpatialWire';
import type { FoldLetter, FoldStateScene } from '../engine/foldEngineWire';
import { foldPaneCrease, foldPaneMark, type FoldPaneCreaseOptions } from './foldPaneScenes';

/** One line of the instruction: where it runs, and which way it folds. */
export interface FoldInstructionLine {
  a: Point;
  b: Point;
  letter: FoldLetter;
  /**
   * A crease left open (flat) — a precrease or crease mark the step made, or
   * one Collapse sets open: Edit's auxiliary line, at the instruction's width.
   */
  open?: true;
  /**
   * How far it is folded, in degrees, when it stands short of flat — a 3D
   * state's, or one Collapse sets short of flat: what its badge reads.
   */
  degrees?: number;
}

export interface FoldCreasePatternLines {
  /**
   * The creases, as Edit's document lines, in painter's order: the flat
   * creases under the folds, the border over both, so a crease that ends on
   * the edge never breaks the outline.
   */
  creases: CpLineSegmentInput[];
  /** The instruction, drawn over the pattern; empty when there is none. */
  instruction: FoldInstructionLine[];
}

/** Edit's line colour for a fold, by its letter from the front. */
export function foldLetterLineColor(letter: FoldLetter): 'Red1' | 'Blue2' {
  return letter === 'mountain' ? 'Red1' : 'Blue2';
}

/** Edit's line colour for an auxiliary line (Oriedita's `CYAN_3`): what a flat crease is drawn as. */
export const FOLD_AUX_LINE_COLOR = 'Cyan3';

/** Below this a crease is 0° or 180°: Edit's unit is 1e-7°, so anything this close is flat. */
const FLAT_DEGREES = 1e-6;

/**
 * The creases of a 3D state that stand open, short of flat, by Fold's crease
 * id: each one's angle in degrees, unsigned (its letter is the crease's own).
 * Read off the 3D picture's edges (`edge_fold_degrees`, by `edge_ids`). Empty
 * for a flat state, whose every fold is folded flat.
 */
export function foldOpenCreaseAngles(
  spatial: Pick<FoldSpatialScene, 'render' | 'edge_ids'> | undefined
): ReadonlyMap<number, number> {
  const open = new Map<number, number>();
  if (!spatial) return open;
  const { edge_fold_degrees: degrees } = spatial.render;
  spatial.edge_ids.forEach((id, edge) => {
    const angle = Math.abs(degrees[edge] ?? 0);
    if (angle > FLAT_DEGREES && angle < 180 - FLAT_DEGREES && !open.has(id)) open.set(id, angle);
  });
  return open;
}

/**
 * The pane's creases of a state, in Edit's vocabulary: flat or 3D, since a 3D
 * state's crease pattern is its sheet's as a flat one's is. A crease of a 3D
 * state that stands open carries its angle (`foldOpenCreaseAngles`): a fold
 * as Edit's `fold_magnitude`, the instruction as its `degrees`.
 */
export function creasePatternPaneLines(
  scene: Pick<FoldStateScene, 'creases' | 'crease_marks' | 'spatial'>,
  options: FoldPaneCreaseOptions
): FoldCreasePatternLines {
  const flat: CpLineSegmentInput[] = [];
  const folds: CpLineSegmentInput[] = [];
  const border: CpLineSegmentInput[] = [];
  const instruction: FoldInstructionLine[] = [];
  const open = foldOpenCreaseAngles(scene.spatial);
  for (const crease of scene.creases) {
    const shown = foldPaneCrease(crease, options);
    if (!shown) continue;
    const a = crease.from;
    const b = crease.to;
    const degrees = open.get(crease.id);
    switch (shown.as) {
      case 'edge':
        border.push({ a, b, color: 'Black0' });
        break;
      case 'fold': {
        const magnitude = degrees === undefined ? null : degreesToFoldMagnitude(degrees);
        folds.push({
          a,
          b,
          color: foldLetterLineColor(shown.letter),
          ...(magnitude === null ? {} : { fold_magnitude: magnitude }),
        });
        break;
      }
      case 'flat':
        flat.push({ a, b, color: FOLD_AUX_LINE_COLOR });
        break;
      case 'instruction':
        instruction.push({
          a,
          b,
          letter: shown.letter,
          ...(crease.kind === 'flat' ? { open: true as const } : {}),
          ...(degrees === undefined ? {} : { degrees }),
        });
        break;
    }
  }
  // A crease mark: an auxiliary line as a flat crease is, or the instruction it
  // is, drawn as the auxiliary line it stays: a mark is never folded.
  for (const mark of scene.crease_marks ?? []) {
    const shown = foldPaneMark(mark, options);
    if (!shown) continue;
    if (shown.as === 'instruction')
      instruction.push({ a: mark.from, b: mark.to, letter: shown.letter, open: true });
    else flat.push({ a: mark.from, b: mark.to, color: FOLD_AUX_LINE_COLOR });
  }
  return { creases: [...flat, ...folds, ...border], instruction };
}

/**
 * A crease of the pattern without its angle: drawn by its letter alone,
 * unshaded and unbadged. What Collapse's landing draws under the creases it
 * sets, whose angles their own lines carry (`useFoldCanvasPaint`).
 */
export function foldLineWithoutAngle(line: CpLineSegmentInput): CpLineSegmentInput {
  if (line.fold_magnitude === undefined) return line;
  const { fold_magnitude: _angle, ...rest } = line;
  return rest;
}

/**
 * What Edit's badge plan (`planFoldAngleBadges`) takes of the pane's lines:
 * every crease that stands short of flat, the pattern's and the
 * instruction's, at its ends on screen (`toScreen`, sheet units to CSS px)
 * with its signed angle, negative a mountain, as Edit's canvas badges it. A
 * flat state has none. The instruction's ids follow the pattern's, so every
 * badge has its own.
 */
export function foldCreaseAngleBadgeInputs(
  lines: FoldCreasePatternLines,
  toScreen: (point: Point) => Point
): FoldAngleBadgeInput[] {
  const inputs: FoldAngleBadgeInput[] = [];
  lines.creases.forEach((crease, k) => {
    if (crease.fold_magnitude === undefined) return;
    const degrees = foldAngleFromParts(crease.color, crease.fold_magnitude);
    if (degrees !== null)
      inputs.push({ lineId: k + 1, a: toScreen(crease.a), b: toScreen(crease.b), degrees });
  });
  lines.instruction.forEach((line, k) => {
    if (line.degrees === undefined || line.open) return;
    const degrees = line.letter === 'mountain' ? -line.degrees : line.degrees;
    inputs.push({
      lineId: lines.creases.length + k + 1,
      a: toScreen(line.a),
      b: toScreen(line.b),
      degrees,
    });
  });
  return inputs;
}
