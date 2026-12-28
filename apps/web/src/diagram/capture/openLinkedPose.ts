/**
 * The open step's linked Pose, passed on to the surfaces beside the step
 * detail that offer its verbs too — the Step pane in Pose (D13). With no
 * detail open, the Pages view's selected step's, for its Layers pane.
 *
 * There is one pose controller per open step, and it holds the fold between
 * verbs (`useDiagramLinkedPose`, owned by the Diagram panel, which draws the
 * live 3D view). A second surface calling that hook would open a second
 * capture session on the same step; this only shares the first.
 */
import { useSyncExternalStore } from 'react';
import type { PaperLight } from '../../lib/paper/paperStyle';
import type { DiagramSimulatedView } from '../document/diagramDocument';
import type { AppliedStepView } from './applyView';
import type { SimulatedPaperMap } from './simulatedPoseCarry';
import type { NoFoldedOrder } from './stepFoldedOrder';
import type { DiagramLinkedPose } from './useDiagramLinkedPose';

let open: { stepId: string; pose: DiagramLinkedPose } | null = null;
let orderSwitch: { stepId: string; control: SimulatedOrderSwitch } | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The pose of the step open in detail, or null when none is or it is not linked. */
export function publishOpenLinkedPose(stepId: string | null, pose: DiagramLinkedPose | null): void {
  const next = stepId !== null && pose !== null ? { stepId, pose } : null;
  if (next?.stepId === open?.stepId && next?.pose === open?.pose) return;
  open = next;
  for (const listener of listeners) listener();
}

/** The linked Pose of `stepId`, while it is the step open in detail; null otherwise. */
export function useOpenLinkedPose(stepId: string | null): DiagramLinkedPose | null {
  const current = useSyncExternalStore(subscribe, () => open);
  return current !== null && current.stepId === stepId ? current.pose : null;
}

/** The linked Pose of `stepId` while it is the step open in detail, for a verb run outside React. */
export function openLinkedPoseOf(stepId: string): DiagramLinkedPose | null {
  return open !== null && open.stepId === stepId ? open.pose : null;
}

/**
 * The Folded layer order switch of a step Pose shows Simulated, for the Step
 * pane beside it (`implementation-plans/simulated-folded-order.md`).
 */
export interface SimulatedOrderSwitch {
  /** On, from the press: the view and the step follow once its order is in. */
  on: boolean;
  /** Why the step has no layer order to draw in; null while it has one, or none was looked for. */
  why: NoFoldedOrder | null;
  set: (on: boolean) => void;
}

/** The switch of the open simulated view, while its simulator is up, until the returned function lets it go. */
export function publishSimulatedOrderSwitch(
  stepId: string,
  control: SimulatedOrderSwitch
): () => void {
  const entry = { stepId, control };
  orderSwitch = entry;
  for (const listener of listeners) listener();
  return () => {
    if (orderSwitch !== entry) return;
    orderSwitch = null;
    for (const listener of listeners) listener();
  };
}

/** `stepId`'s Folded layer order switch, while Pose has its simulator up; null otherwise. */
export function useSimulatedOrderSwitch(stepId: string): SimulatedOrderSwitch | null {
  const current = useSyncExternalStore(subscribe, () => orderSwitch);
  return current?.stepId === stepId ? current.control : null;
}

/**
 * The live simulator Pose shows for a step shown as Simulated, as far as a
 * surface beside it needs it: its "save now", which saves the model as it is
 * shown, as Done would, and stays in Pose — Refresh on a step already open
 * (D19) — or, given a light, saves it drawn in that light and gives the step
 * the light with its picture (`diagram-step-light.md`, D7). Registered by the
 * view while it is up.
 */
type SimulatedSaveNow = (light?: PaperLight | null) => Promise<unknown> | void;

let saveNow: { stepId: string; run: SimulatedSaveNow } | null = null;

/** The open simulated view's save now, until the returned function lets it go. */
export function registerSimulatedSaveNow(stepId: string, run: SimulatedSaveNow): () => void {
  const entry = { stepId, run };
  saveNow = entry;
  return () => {
    if (saveNow === entry) saveNow = null;
  };
}

/** Save `stepId`'s live simulator as it is shown now; false when Pose shows no simulator for it. */
export function simulatedSaveNow(stepId: string): boolean {
  if (saveNow === null || saveNow.stepId !== stepId) return false;
  saveNow.run();
  return true;
}

/**
 * Save `stepId`'s live simulator as it is shown now, drawn in `light` — null
 * for the diagram's — and give the step that light with its picture, as one
 * undo step (D7): settled once that save is committed. Null when Pose shows
 * no simulator for it.
 */
export function simulatedRelightNow(
  stepId: string,
  light: PaperLight | null
): Promise<unknown> | null {
  if (saveNow === null || saveNow.stepId !== stepId) return null;
  return saveNow.run(light) ?? Promise.resolve();
}

/** The live simulator Pose shows for a step, as Copy view from asks of it. */
export interface OpenSimulator {
  /** Its model is still loading, it is live, or it shows the step's picture until Fold Again (`outdated`). */
  readonly state: 'loading' | 'ready' | 'outdated';
  /** Its camera is turned away from where the step is saved: another step's view turns it even if the step has it. */
  readonly turned: boolean;
  /**
   * Where the paper is in the model it shows now, moved or not since the step
   * was saved: what another step's view is carried onto it by. Null with no
   * model up.
   */
  readonly readPaper: () => Promise<SimulatedPaperMap | null>;
  /**
   * Turn it to look the way `view` does, its zoom its own, and save what it
   * shows from there as one undo step "Apply view": the paper as it is, moved
   * or not since the step was saved, in `light`, given to the step with its
   * picture (null for the diagram's; undefined leaves the step's own).
   */
  readonly applyView: (
    view: DiagramSimulatedView,
    light?: PaperLight | null
  ) => Promise<AppliedStepView>;
}

let simulator: { stepId: string; view: OpenSimulator } | null = null;
const simulatorListeners = new Set<() => void>();

function subscribeSimulator(listener: () => void): () => void {
  simulatorListeners.add(listener);
  return () => simulatorListeners.delete(listener);
}

/** Say how `stepId`'s live simulator stands, until the returned function takes it back. */
export function publishOpenSimulator(stepId: string, view: OpenSimulator): () => void {
  const entry = { stepId, view };
  const set = (next: typeof simulator) => {
    simulator = next;
    for (const listener of simulatorListeners) listener();
  };
  set(entry);
  return () => {
    if (simulator === entry) set(null);
  };
}

/** The live simulator Pose shows for `stepId`; null while it shows none. */
export function useOpenSimulator(stepId: string): OpenSimulator | null {
  const current = useSyncExternalStore(subscribeSimulator, () => simulator);
  return current !== null && current.stepId === stepId ? current.view : null;
}

/** The live simulator Pose shows for `stepId`, for a verb run outside React. */
export function openSimulatorOf(stepId: string): OpenSimulator | null {
  return simulator !== null && simulator.stepId === stepId ? simulator.view : null;
}
