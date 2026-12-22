/**
 * A step's own light, given in Pose (`implementation-plans/diagram-step-light.md`,
 * D6, D7): the step captured again in it by what shows it lit — Pose's 3D
 * fold of a linked pattern, a Fold step's 3D state, or the live simulator —
 * and the light committed with its picture as one undo step, "Change light".
 *
 * One at a time per step: a light asked while another commits waits, and only
 * the newest of those runs, as the Rotation slider's turns do. A light asked
 * while another capture holds the step (an orbit resting) waits for it.
 */
import { trackDiagramPicturePosed } from '../../analytics';
import type { PaperLight } from '../../lib/paper/paperStyle';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { DiagramCaptureOutcome } from '../../store/workspaceStore/diagramCapture';
import type { DiagramFoldCaptureOutcome } from '../../store/workspaceStore/diagramFoldCapture';
import {
  isEditLink,
  isLockedStep,
  stepById,
  withStepLight,
  type DiagramStep,
} from '../document/diagramDocument';
import { capturedStyleChange } from '../pictures/lighting';
import { relightDiagramFoldStep } from '../fold/foldStepActions';
import { openLinkedPoseOf, simulatedRelightNow } from './openLinkedPose';
import { stepCaptureOver } from './poseController';
import { sayCaptureOutcome } from './stepCaptureActions';

/** What shows a step lit in Pose, and captures it again in a new light. */
export type StepLightHost = 'linked-3d' | 'fold-3d' | 'simulated';

/** What can give `step` a light in Pose now; null for a step not shown lit, a newer build's, or one with no Pose. */
export function stepLightHost(step: DiagramStep | null | undefined): StepLightHost | null {
  if (!step || isLockedStep(step)) return null;
  const source = step.source;
  if (isEditLink(source)) {
    if (source.render.mode === 'folded-3d') return 'linked-3d';
    return source.render.mode === 'simulated' ? 'simulated' : null;
  }
  return source?.kind === 'fold-step' && source.render.mode === 'folded-3d' ? 'fold-3d' : null;
}

/** What a light's commit came to: landed (or nothing to land), held up by another capture, or not run. */
type Relit = 'done' | 'busy' | 'failed';

function relitLinked(outcome: DiagramCaptureOutcome | null): Relit {
  if (!outcome) return 'failed';
  if (outcome.status === 'busy') return 'busy';
  sayCaptureOutcome(outcome);
  return outcome.status === 'captured' ? 'done' : 'failed';
}

function relitFold(outcome: DiagramFoldCaptureOutcome | null): Relit {
  if (!outcome) return 'failed';
  if (outcome.status === 'busy') return 'busy';
  return outcome.status === 'captured' ? 'done' : 'failed';
}

/**
 * Capture `stepId` again in `light`, by what shows it, and commit the two
 * together; or, for a light its picture is drawn in already — Custom
 * copying the diagram's, say — commit the light alone (D3).
 */
async function relightOnce(stepId: string, light: PaperLight | null): Promise<Relit> {
  const state = useWorkspaceStore.getState();
  const step = state.diagram ? stepById(state.diagram, stepId) : null;
  if (!state.diagram || !step || !stepLightHost(step)) return 'failed';
  if (capturedStyleChange(withStepLight(step, light), state.diagram.style) === null) {
    state.setDiagramStepLight(stepId, light);
    return 'done';
  }
  switch (stepLightHost(step)) {
    case 'linked-3d': {
      const relight = openLinkedPoseOf(stepId)?.relight;
      return relight ? relitLinked(await relight(light)) : 'failed';
    }
    case 'fold-3d':
      // A Fold step's outcome is said by its own capture (`sayFoldCaptureOutcome`).
      return relitFold(await relightDiagramFoldStep(stepId, light));
    case 'simulated': {
      // The simulator's saves are one at a time already, the newest waiting (`PoseController.simulate`).
      const saved = simulatedRelightNow(stepId, light);
      if (!saved) return 'failed';
      await saved;
      return 'done';
    }
    default:
      return 'failed';
  }
}

/** The light waiting to be committed to each step, and the commit running for it. */
const waiting = new Map<string, PaperLight | null>();
const running = new Map<string, Promise<void>>();

/** Times a light waits for another capture of its step before it is let go. */
const MAX_WAITS = 8;

/**
 * Give `stepId` its own `light` — null for the diagram's again — captured in
 * it and committed with its picture as one undo step (D7). Resolves once no
 * light waits for the step: the newest asked has landed, or could not.
 */
export function commitStepLight(stepId: string, light: PaperLight | null): Promise<void> {
  waiting.set(stepId, light);
  const already = running.get(stepId);
  if (already) return already;
  const run = (async () => {
    let waits = 0;
    try {
      while (waiting.has(stepId)) {
        const next = waiting.get(stepId) ?? null;
        waiting.delete(stepId);
        const relit = await relightOnce(stepId, next);
        if (relit === 'busy' && waits < MAX_WAITS && !waiting.has(stepId)) {
          // Another capture holds the step: this light waits for it, unless a newer one comes.
          waits += 1;
          await stepCaptureOver(stepId);
          if (!waiting.has(stepId)) waiting.set(stepId, next);
        }
      }
    } finally {
      running.delete(stepId);
    }
  })();
  running.set(stepId, run);
  return run;
}

/** How a step's light was set, for `diagram picture posed` (D11): never its angles or strength. */
export type StepLightChoice = 'custom' | 'off' | 'diagram';

const LIGHT_ACTIONS = {
  custom: 'light_custom',
  off: 'light_off',
  diagram: 'light_diagram',
} as const;

/** Count a light given to a step shown in 3D or Simulated: once per drag, key press or choice. */
export function trackStepLight(choice: StepLightChoice, host: StepLightHost): void {
  trackDiagramPicturePosed(LIGHT_ACTIONS[choice], host === 'simulated' ? 'simulated' : '3d');
}
