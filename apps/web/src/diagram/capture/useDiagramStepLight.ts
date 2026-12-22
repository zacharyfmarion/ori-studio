/**
 * The Step pane's Light row (`implementation-plans/diagram-step-light.md`,
 * D6): a step shown Folded in 3D or Simulated, lit by the diagram's light, by
 * its own, or by none, and the verbs that set it.
 *
 * A drag — of the disc or of Strength — relights Pose's live view as it moves
 * (`previewStepLight`) and is captured once, where it is let go; an arrow key
 * once per press. Each lands as one undo step with its picture (D7), and the
 * view shows the light being given until it has landed, so it never flicks
 * back to the old one while the capture runs.
 */
import { useCallback, useMemo, useRef } from 'react';
import { documentPaperStyleOf } from '../../lib/paper/documentPaperStyle';
import { lightStrength, withLightStrength, type PaperLight } from '../../lib/paper/paperStyle';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { stepById, type DiagramStep } from '../document/diagramDocument';
import {
  commitStepLight,
  stepLightHost,
  trackStepLight,
  type StepLightChoice,
} from './stepLightActions';
import {
  endStepLightPreview,
  previewStepLight,
  stepLightPreviewOf,
  useStepLightPreview,
} from './stepLightPreview';

/** The row's three choices: the diagram's light, the step's own, or the step unlit. */
export type StepLightMode = 'diagram' | 'custom' | 'off';

/** A light's strength as the row states it: a percentage of the shading band. */
export const STEP_LIGHT_STRENGTH_PERCENT = 100;

export interface DiagramStepLightRow {
  mode: StepLightMode;
  /** The light the disc shows: the one being given, the step's own, or else the diagram's. */
  light: PaperLight;
  /** The strength of the light given (never a drag's still held), 0–100. */
  strengthPercent: number;
  /** Read-only, or nothing in Pose can capture the step in a light now. */
  disabled: boolean;
  choose: (mode: StepLightMode) => void;
  /** One move of a drag on the disc: shown now, captured where it is let go. */
  adjust: (light: PaperLight) => void;
  /** One arrow press on the disc: captured at once. */
  set: (light: PaperLight) => void;
  /** The disc let go. */
  release: () => void;
  /** Strength dragged to a percentage, or let go (null). */
  dragStrength: (percent: number | null) => void;
  /** Strength let go at, or stepped to, a percentage. */
  setStrength: (percent: number) => void;
}

/** What a light makes of the row: none of its own is Diagram, an unlit one Off. */
export function stepLightMode(light: PaperLight | null | undefined): StepLightMode {
  if (!light) return 'diagram';
  return light.enabled ? 'custom' : 'off';
}

/**
 * The light `mode` gives a step lit `own` (null: the diagram's) in a diagram
 * lit `diagram`: Custom and Off keep the direction and strength the step had,
 * or start from the diagram's (D1); Diagram is none.
 */
export function lightForMode(
  mode: StepLightMode,
  own: PaperLight | null,
  diagram: PaperLight
): PaperLight | null {
  if (mode === 'diagram') return null;
  return { ...(own ?? diagram), enabled: mode === 'custom' };
}

/** The Light row of `step`, while it is shown lit; null for any other step. */
export function useDiagramStepLight(step: DiagramStep): DiagramStepLightRow | null {
  const stepId = step.id;
  const host = stepLightHost(step);
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const diagramStyle = useWorkspaceStore((state) => state.diagram?.style ?? null);
  const diagramLight = useMemo(
    () => (diagramStyle ? documentPaperStyleOf(diagramStyle).light : null),
    [diagramStyle]
  );
  const preview = useStepLightPreview(stepId);
  // The disc's drag, between its moves and its release.
  const dragged = useRef<PaperLight | null>(null);

  /** The light shown on the step now, read when a verb runs rather than when it was made. */
  const currentLight = useCallback((): PaperLight | null => {
    const shown = stepLightPreviewOf(stepId);
    if (shown) return shown.light;
    const { diagram } = useWorkspaceStore.getState();
    return (diagram ? stepById(diagram, stepId)?.light : undefined) ?? null;
  }, [stepId]);

  const commit = useCallback(
    (light: PaperLight | null, choice: StepLightChoice) => {
      if (!host) return;
      const shown = previewStepLight(stepId, light);
      trackStepLight(choice, host);
      void commitStepLight(stepId, light).finally(() => endStepLightPreview(stepId, shown));
    },
    [stepId, host]
  );

  const choose = useCallback(
    (mode: StepLightMode) => {
      const own = currentLight();
      if (!diagramLight || mode === stepLightMode(own)) return;
      commit(lightForMode(mode, own, diagramLight), mode);
    },
    [commit, currentLight, diagramLight]
  );

  const adjust = useCallback(
    (light: PaperLight) => {
      dragged.current = light;
      previewStepLight(stepId, light, true);
    },
    [stepId]
  );

  const set = useCallback((light: PaperLight) => commit(light, 'custom'), [commit]);

  const release = useCallback(() => {
    const light = dragged.current;
    dragged.current = null;
    if (light) commit(light, 'custom');
  }, [commit]);

  const dragStrength = useCallback(
    (percent: number | null) => {
      const own = currentLight();
      if (percent !== null) {
        if (own) {
          const light = withLightStrength(own, percent / STEP_LIGHT_STRENGTH_PERCENT);
          previewStepLight(stepId, light, true);
        }
        return;
      }
      // Let go: a value moved is committed next, in the same task, as a preview of its own; one put back ends here.
      const shown = stepLightPreviewOf(stepId);
      if (shown) queueMicrotask(() => endStepLightPreview(stepId, shown));
    },
    [currentLight, stepId]
  );

  const setStrength = useCallback(
    (percent: number) => {
      const own = currentLight();
      if (own) commit(withLightStrength(own, percent / STEP_LIGHT_STRENGTH_PERCENT), 'custom');
    },
    [commit, currentLight]
  );

  if (!host || !diagramLight) return null;
  const own = preview ? preview.light : (step.light ?? null);
  const light = own ?? diagramLight;
  // Strength commits where it is let go, against the light given — never its own drag's.
  const given = preview && !preview.dragging ? preview.light : (step.light ?? null);
  return {
    mode: stepLightMode(own),
    light,
    strengthPercent: Math.round(lightStrength(given ?? diagramLight) * STEP_LIGHT_STRENGTH_PERCENT),
    disabled: readOnly,
    choose,
    adjust,
    set,
    release,
    dragStrength,
    setStrength,
  };
}
