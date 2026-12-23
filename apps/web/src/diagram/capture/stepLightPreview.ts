/**
 * The light a step is being given in Pose, shown before it is committed
 * (`implementation-plans/diagram-step-light.md`, D6): the Step pane's Light
 * row sets it as its disc is dragged, and the live views beside it — the 3D
 * fold and the simulator — draw in it at once, while the picture is captured
 * in it once (D7). Up until the light it shows has landed on the step.
 *
 * One step at a time: the step open in Pose.
 */
import { useSyncExternalStore } from 'react';
import type { PaperLight } from '../../lib/paper/paperStyle';
import type { DiagramStep, DiagramStyle } from '../document/diagramDocument';
import { stepDiagramStyle } from '../pictures/stepDiagramStyle';

/** A light shown on a step: its own, or null for the diagram's. */
export interface StepLightPreview {
  stepId: string;
  light: PaperLight | null;
  /**
   * Under a drag still held, rather than given and being captured: a control
   * that commits where it is let go compares that with the light given, so
   * it never reads the drag's own light as where it started.
   */
  dragging: boolean;
}

let shown: StepLightPreview | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function publish(next: StepLightPreview | null): void {
  if (next === shown) return;
  shown = next;
  for (const listener of listeners) listener();
}

/**
 * Show `stepId` in `light` — null for the diagram's — until
 * {@link endStepLightPreview}, `dragging` while a drag holds it; the preview
 * shown.
 */
export function previewStepLight(
  stepId: string,
  light: PaperLight | null,
  dragging = false
): StepLightPreview {
  const preview = { stepId, light, dragging };
  publish(preview);
  return preview;
}

/** Stop showing a light on `stepId`, unless a newer one than `preview` has been shown since. */
export function endStepLightPreview(stepId: string, preview?: StepLightPreview | null): void {
  if (shown?.stepId !== stepId) return;
  if (preview !== undefined && shown !== preview) return;
  publish(null);
}

/** The light shown on `stepId` now, for a verb run outside React. */
export function stepLightPreviewOf(stepId: string): StepLightPreview | null {
  return shown?.stepId === stepId ? shown : null;
}

/** The light shown on `stepId`, while one is; null otherwise. */
export function useStepLightPreview(stepId: string): StepLightPreview | null {
  const current = useSyncExternalStore(subscribe, () => shown);
  return current?.stepId === stepId ? current : null;
}

/**
 * The style a live view of `step` draws in: the light being given it while
 * one is shown, else its own (`stepDiagramStyle`).
 */
export function useStepDrawnStyle(
  step: Pick<DiagramStep, 'id' | 'light'>,
  style: DiagramStyle
): DiagramStyle {
  const preview = useStepLightPreview(step.id);
  if (!preview) return stepDiagramStyle(style, step);
  return stepDiagramStyle(style, preview.light ? { light: preview.light } : {});
}
