import type { AnnotateTool } from './annotateTools';

/** Creation defaults only. Selected-mark properties belong in Layers. */
export type AnnotateToolParameter = 'text-style' | 'star-fill' | 'circle-mode' | 'shade-color';

/** Store-free catalog: adding a parameter does not add behavior to a panel or rail. */
const PARAMETERS: Partial<Record<NonNullable<AnnotateTool>, readonly AnnotateToolParameter[]>> = {
  label: ['text-style'],
  star: ['star-fill'],
  circle: ['circle-mode'],
  'close-up': ['circle-mode'],
  enlarge: ['circle-mode'],
  'x-ray': ['circle-mode'],
  shade: ['shade-color'],
};

export function annotateToolParameters(tool: AnnotateTool): readonly AnnotateToolParameter[] {
  return tool === null ? [] : (PARAMETERS[tool] ?? []);
}
