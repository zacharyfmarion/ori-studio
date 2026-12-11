/**
 * Copy view from (`implementation-plans/diagram-copy-step-view.md`): one
 * step's view carried onto another by the paper the two share — the pose
 * that puts the most paper where the source step shows it, in 3D, folded
 * flat or as a crease pattern. Nothing is copied as numbers: two steps hold
 * different paper still (a linked pattern its own face, a Fold state its
 * table, re-based after a 3D state), so equal numbers can show the model two
 * different ways.
 *
 * This is the face the pose carries share, for any two steps:
 * - flat: `poseCarry.ts` (`carriedFlatPose`, the vote a new linked step's
 *   pose is carried by), from the source's page onto the target's fold;
 * - 3D: `spatialPoseCarry.ts`, the same vote over each face's 3D frame;
 * - the cards between the two steps: `stepCards.ts`.
 *
 * CONTRACT STUB: the signatures and the doc comments are the contract the
 * Copy view from build codes against; the bodies are built in its core lane.
 *
 * Pure: no React, no store, no engine.
 */
import type { TurnKind } from '../../lib/steps/turn';
import type { DiagramCpRender, DiagramStep } from '../document/diagramDocument';
import type { PaperMap } from './poseCarry';
import type { SpatialPaperMap } from './spatialPoseCarry';

/** The ways a view is carried between two steps: a step takes a view only from a step shown its own way. */
export type StepViewMode = 'folded-3d' | 'folded-flat' | 'crease-pattern';

/** Why a step has no view to give or take in this build. */
export type StepViewAbsence =
  /** A newer build's step: moved or deleted, never changed. */
  | 'locked'
  /** An upload, a References step, or a step not folded from creases. */
  | 'not-folded'
  /** Simulated: a new view means drawing it again from the simulator. */
  | 'simulated'
  /** A Defox picture. */
  | 'defox'
  /** A flat fold presented in Perspective: its page is not kept (a follow-up). */
  | 'perspective';

/** How a step shows its paper, for a view carry, or why it has no view to carry. */
export function stepViewModeOf(step: DiagramStep): StepViewMode | StepViewAbsence {
  void step;
  throw new Error('stepViewModeOf: contract stub, built in the core lane');
}

/** A step's paper, as its view is carried: where its picture shows each piece of the paper. */
export type StepViewModel =
  /** Each face's frame in the 3D model the step's camera looks at (`spatialPaperMapOf`). */
  | { mode: 'folded-3d'; spatial: SpatialPaperMap }
  /**
   * The page the step shows: each face mapped onto the picture, its side and
   * turn applied, as a stored picture keeps it (`flatPageOf`).
   */
  | { mode: 'folded-flat'; page: PaperMap }
  /** A crease pattern is the paper itself: its render says all. */
  | { mode: 'crease-pattern' };

/** One end of a carry: the step's render now, and its paper. */
export interface StepViewEnd {
  render: DiagramCpRender;
  model: StepViewModel;
}

/** The target's render with the source's view, or why it keeps its own. */
export type CarriedStepView =
  | {
      status: 'carried';
      /**
       * The target's render with only its view changed: in 3D the camera's
       * yaw, pitch and orient (its zoom, side and spread its own); flat, the
       * side and the turn (its layer solution, spread and presentation its
       * own); a crease pattern's turn, side and Flip creases.
       */
      render: DiagramCpRender;
      /** The target already shows this view: applying it would change nothing. */
      same: boolean;
      /** The share of the paper the view keeps where the source shows it, 0–1; 1 for a crease pattern. */
      kept: number;
    }
  | {
      status: 'not-carried';
      /**
       * The two are shown different ways; their papers differ in size; or too
       * little of the paper sits the same way in both to say which way it went.
       */
      why: 'different-mode' | 'paper-size' | 'too-little-kept';
      kept: number;
    };

/**
 * The view `source` shows, carried onto `target` by the paper they share,
 * with `cards` — the turn and rotate symbols from the source to the target,
 * in that order (`cardsBetween`) — applied as the reader turns the model.
 */
export function carriedStepView(
  source: StepViewEnd,
  target: StepViewEnd,
  cards: readonly TurnKind[]
): CarriedStepView {
  void source;
  void target;
  void cards;
  throw new Error('carriedStepView: contract stub, built in the core lane');
}
