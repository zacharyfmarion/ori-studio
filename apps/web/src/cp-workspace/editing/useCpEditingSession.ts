/**
 * Editing one crease pattern with Edit's tools: the tool in hand, what it
 * measures, and what a press on the canvas does with it. The pattern is that of
 * the editor it is under.
 */
import {
  useCpCanvasInput,
  type CpCanvasInput,
  type CpCanvasSurroundings,
} from './useCpCanvasInput';
import { useCpMeasureSession, type CpMeasureSession } from './useCpMeasureSession';
import {
  useCpToolLifecycle,
  type CpToolLifecycle,
  type CpToolSurroundings,
} from './useCpToolLifecycle';

/** Take the fields one by one, and theirs: each of these objects is a new one at every render. */
export interface CpEditingSession {
  readonly tool: CpToolLifecycle;
  readonly measure: CpMeasureSession;
  readonly input: CpCanvasInput;
}

export function useCpEditingSession(
  surroundings: CpToolSurroundings & CpCanvasSurroundings
): CpEditingSession {
  const tool = useCpToolLifecycle(surroundings);
  const measure = useCpMeasureSession(tool);
  const input = useCpCanvasInput(tool, measure, surroundings);
  return { tool, measure, input };
}
