import { LINE_TOOL, type AnnotateTool } from './annotateTools';

/**
 * Creation defaults only. Selected-mark properties belong in Layers. The Line
 * tool's is how it locates its line: freely, or by Axiom 2 (implementation-
 * plans/annotate-axiom-line-mode.md). The Push Arrow tool's is the shape it
 * draws in, as the Star tool's is its fill.
 */
export type AnnotateToolParameter =
  'text-style' | 'star-fill' | 'circle-mode' | 'line-mode' | 'shade-color' | 'push-shape';

/** Store-free catalog: adding a parameter does not add behavior to a panel or rail. */
const PARAMETERS: Partial<Record<NonNullable<AnnotateTool>, readonly AnnotateToolParameter[]>> = {
  [LINE_TOOL]: ['line-mode'],
  label: ['text-style'],
  star: ['star-fill'],
  circle: ['circle-mode'],
  'close-up': ['circle-mode'],
  enlarge: ['circle-mode'],
  'x-ray': ['circle-mode'],
  shade: ['shade-color'],
  'push-arrow': ['push-shape'],
};

export function annotateToolParameters(tool: AnnotateTool): readonly AnnotateToolParameter[] {
  return tool === null ? [] : (PARAMETERS[tool] ?? []);
}
