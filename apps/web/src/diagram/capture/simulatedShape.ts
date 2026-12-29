/**
 * A simulated step's positions between the step and the simulator
 * (`implementation-plans/diagram-simulated-pose-save-on-done.md`), with what
 * the hands did to them in Pose
 * (`implementation-plans/diagram-pose-simulator-tools.md`, "What a step
 * stores"): what a step stores of the shape Pose read as it saved, and the
 * shape Pose opens on. All in the simulator's own encodings
 * (`simulator/simulatorShape.ts`), so a reopened step is the very mesh its
 * picture was drawn from, pinned and posed as it was.
 */
import type { SimulatorShapeRead } from '../../simulator/simulatorSession';
import {
  decodeSheetPoints,
  decodeSimulatorShapeState,
  encodeSheetPoints,
  encodeSimulatorShapeState,
  sheetPointCount,
  simulatorShapeFits,
  SIMULATOR_SHAPE_STATE_PREFIX,
  SIMULATOR_SHEET_KEY_PREFIX,
  type SimulatorShape,
} from '../../simulator/simulatorShape';
import type {
  DiagramCpRender,
  DiagramSavedShape,
  DiagramSimulatedRender,
  DiagramSimulatedShape,
} from '../document/diagramDocument';

/** The fields Pose saves positions with: a shape with any other is another build's (decision 5). */
const SAVED_SHAPE_KEYS: ReadonlySet<string> = new Set([
  'sheet',
  'state',
  'settled',
  'pins',
  'posed',
]);

/**
 * What a step stores of a shape Pose read: its sheet, its state encoded,
 * whether the solver had settled, and what the hands did: the faces pinned
 * and whether the paper holds a pull's pose, each written only when there is
 * one. So a step nobody pinned or pulled stores what it stored before Pose had
 * tools, byte for byte. None while a pull is in the hand, or for a model that
 * keeps no shape: its nodes' order cannot be decided, or it is past what a
 * shape may carry, pins included. Pose folds such a step from flat at its
 * fold % next time.
 */
export function storedSimulatedShape(
  read: SimulatorShapeRead,
  settled: boolean
): DiagramSavedShape | undefined {
  if (typeof read === 'string' || !simulatorShapeFits(read)) return undefined;
  const state = encodeSimulatorShapeState(read.state);
  if (!state) return undefined;
  return {
    sheet: read.sheet,
    state,
    settled,
    ...(read.pins.length > 0 ? { pins: encodeSheetPoints(read.pins) } : {}),
    ...(read.posed ? { posed: true as const } : {}),
  };
}

/**
 * A step's stored shape as Pose saved it, or null for none, or for another
 * build's, which Pose does not read: other fields, encodings this build has
 * no name for, pins that do not decode to whole and finite points, or a pose
 * said otherwise than `true`. `settled` unsaid is settled.
 */
export function savedShapeOf(shape: DiagramSimulatedShape | undefined): DiagramSavedShape | null {
  if (!shape || Object.keys(shape).some((key) => !SAVED_SHAPE_KEYS.has(key))) return null;
  const { sheet, state, settled, pins, posed } = shape;
  if (typeof sheet !== 'string' || !sheet.startsWith(SIMULATOR_SHEET_KEY_PREFIX)) return null;
  if (typeof state !== 'string' || !state.startsWith(SIMULATOR_SHAPE_STATE_PREFIX)) return null;
  if (settled !== undefined && typeof settled !== 'boolean') return null;
  if (pins !== undefined && (typeof pins !== 'string' || !decodeSheetPoints(pins))) return null;
  if (posed !== undefined && posed !== true) return null;
  return {
    sheet,
    state,
    settled: settled !== false,
    ...(typeof pins === 'string' ? { pins } : {}),
    ...(posed === true ? { posed } : {}),
  };
}

/**
 * A step's stored shape for the simulator to open on, its pins and pose
 * with it; null for none, another build's, or one whose state does not
 * decode or which is past what a shape may carry.
 */
export function simulatorShapeOf(shape: DiagramSimulatedShape | undefined): SimulatorShape | null {
  const saved = savedShapeOf(shape);
  if (!saved) return null;
  const state = decodeSimulatorShapeState(saved.state);
  const pins = saved.pins === undefined ? [] : decodeSheetPoints(saved.pins);
  if (!state || !pins) return null;
  const opened: SimulatorShape = { sheet: saved.sheet, pins, posed: saved.posed === true, state };
  return simulatorShapeFits(opened) ? opened : null;
}

/**
 * Whether a step's simulated picture can be drawn again, from another camera,
 * with no simulator open (`recaptureSimulated`): from the positions it keeps,
 * or, at 0% with none, from its flat sheet. Not one folded and saved without
 * them, as every step was before they were kept, nor one whose positions
 * another build saved: only Pose, folding it again, has those models.
 */
export function redrawnOutsidePose({ foldPercent, shape }: DiagramSimulatedRender): boolean {
  return shape === undefined ? foldPercent === 0 : savedShapeOf(shape) !== null;
}

/**
 * The positions a step's simulated picture is drawn again in
 * ({@link redrawnOutsidePose}): those it keeps, or null, at 0% with none, for
 * its flat sheet. `not-kept` for a model only Pose has.
 */
export function redrawnShapeOf({
  foldPercent,
  shape,
}: DiagramSimulatedRender): SimulatorShape | null | 'not-kept' {
  if (shape === undefined) return foldPercent === 0 ? null : 'not-kept';
  return simulatorShapeOf(shape) ?? 'not-kept';
}

/** Whether a step is shown Simulated and set to its finished fold's layer order. */
export function shownInFoldedOrder(
  render: DiagramCpRender | undefined
): render is DiagramSimulatedRender {
  return render?.mode === 'simulated' && render.foldedOrder === true;
}

/**
 * Whether a step's simulated picture is drawn again in its finished fold's
 * layer order, which has to be read for it: where the step is set to be, in
 * the positions it keeps. A flat sheet's layers lie beside each other.
 */
export function redrawnInFoldedOrder({ foldedOrder, shape }: DiagramSimulatedRender): boolean {
  return foldedOrder === true && savedShapeOf(shape) !== null;
}

/** What the hands did to a step's stored shape: how many faces it pins, and whether it holds a pull's pose. */
export interface SimulatedShapeHand {
  pins: number;
  posed: boolean;
}

/**
 * What the hands did to a step's stored shape, for the Step pane, Reset and
 * analytics: the pins counted from their text's length, the record read as
 * Pose reads it. Nothing for a step with no shape, or another build's, which
 * Pose does not put back.
 */
export function shapeHandOf(shape: DiagramSimulatedShape | undefined): SimulatedShapeHand {
  const saved = savedShapeOf(shape);
  return {
    pins: saved?.pins === undefined ? 0 : (sheetPointCount(saved.pins) ?? 0),
    posed: saved?.posed === true,
  };
}
