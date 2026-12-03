import type { DiagramTurnedBy } from '../../analytics';
import type { TurnMeasure } from './rotationStops';

/**
 * A step's turn as the Rotation slider sets it (`DiagramStepRotationRow`;
 * `implementation-plans/diagram-rotation-slider.md`): a linked pattern's
 * (`useDiagramLinkedPose`) or a Fold step's (`useDiagramFoldStepPose`), each
 * previewing a drag from what its pose already holds and committing the turn
 * once, as their spread sliders do.
 */
export interface DiagramStepTurn {
  /** Held from turning: a diagram that cannot change, or marks a newer build made. */
  held: boolean;
  /** Show the picture at a turn, degrees clockwise, before it is committed: each move of a drag, or a key. */
  preview: (degrees: number) => void;
  /** Commit a turn, degrees clockwise in [0°, 360°), as one undo step: settled once it has landed. */
  commit: (degrees: number, turnedBy: DiagramTurnedBy) => Promise<void>;
  /** A drag let go where it began: the preview comes down, and nothing is committed. */
  cancel: () => void;
  /** The turn previewed, as the slider shows it, while one is: a Default spread's live view turns itself to it. */
  previewed: number | null;
  /**
   * What the stops are read from when the step's picture cannot say — a
   * spread capture with no faces on the paper: the fold its Pose holds, once
   * held; null otherwise.
   */
  measured: TurnMeasure | null;
  /**
   * Get the stops ready where they need the fold Pose holds: called as the
   * pointer comes over the slider or it takes the focus, so the fold is held
   * before the drag begins; absent where there is nothing to get ready.
   */
  prepare?: () => void;
}

/**
 * A turn as a step stores it: [0°, 360°), to a thousandth of a degree — the
 * one wrap every turn verb and the Rotation slider share, so 15.2° is kept
 * 15.2, not the 15.1999… the wrap alone leaves.
 */
export function storedTurnOf(degrees: number): number {
  const turn = ((degrees % 360) + 360) % 360;
  return (Math.round(turn * 1000) / 1000) % 360;
}
