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
 * - Simulated: `simulatedPoseCarry.ts`, one model fitted onto the other. The
 *   simulator holds no face still and its paper bends all over, so two of its
 *   models share too little paper at one angle to vote by;
 * - the cards between the two steps: `stepCards.ts`.
 *
 * The source's layer spread goes with its view, copied as it is
 * (`withSpreadOf`, `implementation-plans/diagram-copy-view-spread.md`): a
 * choice about the picture, which every pose verb keeps as it is, so no paper
 * carries it.
 *
 * Pure: no React, no store, no engine.
 */
import type { TurnKind } from '../../lib/steps/turn';
import {
  creasePatternSide,
  creasesFlipped,
  drawnInPerspective,
  isLockedStep,
  posedRenderOf,
  withCreasePatternSide,
  withCreasesFlipped,
  type DiagramCpRender,
  type DiagramCreasePatternRender,
  type DiagramStep,
} from '../document/diagramDocument';
import { spreadAlike, withSpreadOf } from './applyView';
import {
  carriedFlatPoseFrom,
  foldOfPage,
  pagePoseWithCards,
  sameFlatPose,
  type PaperMap,
} from './poseCarry';
import { simulatedPaperRotation, type SimulatedPaperMap } from './simulatedPoseCarry';
import {
  carriedCamera,
  carriedSpatialCamera,
  sameSpatialView,
  spatialPaperRotation,
  type SpatialPaperMap,
} from './spatialPoseCarry';
import { storedTurnOf } from './stepTurn';

/** The ways a view is carried between two steps: a step takes a view only from a step shown its own way. */
export type StepViewMode = 'folded-3d' | 'folded-flat' | 'crease-pattern' | 'simulated';

/** Why a step has no view to give or take in this build. */
export type StepViewAbsence =
  /** A newer build's step: moved or deleted, never changed. */
  | 'locked'
  /** An upload, a References step, or a step not folded from creases. */
  | 'not-folded'
  /** A Defox picture. */
  | 'defox'
  /** A flat fold drawn in Perspective (`drawnInPerspective`): its page is not kept (a follow-up). */
  | 'perspective';

/** Whether a step shown so has a view to give and to take. */
export function isStepViewMode(mode: StepViewMode | StepViewAbsence): mode is StepViewMode {
  return (
    mode === 'folded-3d' ||
    mode === 'folded-flat' ||
    mode === 'crease-pattern' ||
    mode === 'simulated'
  );
}

/**
 * Whether each step takes a view shown `mode` straight from the step it is
 * copied from, rather than passed along the steps between the two: a crease
 * pattern is the paper itself, however far apart two steps are; and one
 * simulated model is fitted onto another by all of its paper, which says as
 * much of two steps far apart as of two neighbours, where passed along each
 * fit would add its own error.
 */
export function carriedStraight(mode: StepViewMode): boolean {
  return mode === 'crease-pattern' || mode === 'simulated';
}

/** How a render shows its paper, for a view carry, or why it has no view to carry. */
function viewModeOfRender(render: DiagramCpRender): StepViewMode | StepViewAbsence {
  switch (render.mode) {
    case 'defox':
      return 'defox';
    case 'folded-flat':
      return drawnInPerspective(render) ? 'perspective' : 'folded-flat';
    default:
      return render.mode;
  }
}

/** How a step shows its paper, for a view carry, or why it has no view to carry. */
export function stepViewModeOf(step: DiagramStep): StepViewMode | StepViewAbsence {
  if (isLockedStep(step)) return 'locked';
  const render = posedRenderOf(step.source);
  return render ? viewModeOfRender(render) : 'not-folded';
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
  /** Where the paper is in the simulator's model of it, as the step's picture shows it (`simulatedPaperOf`). */
  | { mode: 'simulated'; paper: SimulatedPaperMap }
  /** A crease pattern is the paper itself: the render says all. */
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
       * The target's render with the source's view and layer spread
       * (`withSpreadOf`): in 3D the camera's yaw, pitch and orient and the
       * spread (its zoom and side its own); flat, the side, the turn and the
       * spread (its layer solution and presentation its own); a crease
       * pattern's turn, side and Flip creases; a simulated step's camera, as
       * in 3D (its zoom, fold % and positions its own).
       */
      render: DiagramCpRender;
      /** The target already shows this view, its layers spread alike: applying it would change nothing. */
      same: boolean;
      /** The share of the paper the view keeps where the source shows it, 0–1. */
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
 * A crease pattern's view carried from `from` onto `to`, in closed form: the
 * pattern is the paper itself, drawn turned `rotationDeg` after it is
 * mirrored when Flip creases turns it over (`creasesFlipped`), so the cards
 * act on that pose exactly as on a flat page (`pagePoseWithCards`).
 *
 * Drawn mirrored, it is the back with Flip creases. Drawn as it lies, its
 * colour (Front | Back) is a choice about the picture: the source's when the
 * source lay as it does too. A source turned over chose no colour — Flip
 * creases draws only on the back — so the target keeps its own, or shows the
 * front, which turning the paper over brings up, when it is turned over too.
 * Flip creases is then off on the back, and the target's own on the front,
 * where it draws nothing.
 */
function carriedCreasePattern(
  from: DiagramCreasePatternRender,
  to: DiagramCreasePatternRender,
  cards: readonly TurnKind[]
): DiagramCreasePatternRender {
  const flipped = creasesFlipped(from);
  const { mirrored, degrees } = pagePoseWithCards(
    { mirrored: flipped, degrees: from.rotationDeg },
    cards
  );
  const side = mirrored
    ? 'back'
    : !flipped
      ? creasePatternSide(from)
      : creasesFlipped(to)
        ? 'front'
        : creasePatternSide(to);
  const shown = withCreasePatternSide(
    { mode: 'crease-pattern', rotationDeg: storedTurnOf(degrees) },
    side
  );
  return withCreasesFlipped(shown, mirrored || (side === 'front' && to.flipCreases === true));
}

/** Whether two crease patterns are drawn alike: one turn (`sameFlatPose`), one side, and Flip creases alike. */
function sameCreasePattern(a: DiagramCreasePatternRender, b: DiagramCreasePatternRender): boolean {
  return (
    sameFlatPose(
      { side: creasePatternSide(a), rotationDeg: a.rotationDeg },
      { side: creasePatternSide(b), rotationDeg: b.rotationDeg }
    ) && (a.flipCreases === true) === (b.flipCreases === true)
  );
}

/**
 * The view `source` shows, carried onto `target` by the paper they share,
 * with `cards` — the turn and rotate symbols from the source to the target,
 * in that order (`cardsBetween`) — applied as the reader turns the model;
 * and the layer spread `source` shows, as it is (`withSpreadOf`).
 */
export function carriedStepView(
  source: StepViewEnd,
  target: StepViewEnd,
  cards: readonly TurnKind[]
): CarriedStepView {
  const from = source.render;
  const to = target.render;
  const mode = viewModeOfRender(from);
  if (mode !== viewModeOfRender(to) || mode !== source.model.mode || mode !== target.model.mode) {
    return { status: 'not-carried', why: 'different-mode', kept: 0 };
  }
  if (
    from.mode === 'folded-3d' &&
    to.mode === 'folded-3d' &&
    source.model.mode === 'folded-3d' &&
    target.model.mode === 'folded-3d'
  ) {
    const carried = spatialPaperRotation(source.model.spatial, target.model.spatial);
    if (carried.status !== 'carried') {
      return { status: 'not-carried', why: carried.why, kept: carried.kept };
    }
    const camera = carriedSpatialCamera(from.camera, to.camera, carried.rotation, cards);
    const render = withSpreadOf({ ...to, camera }, from);
    return {
      status: 'carried',
      render,
      same: sameSpatialView(camera, to.camera) && spreadAlike(render, to),
      kept: carried.kept,
    };
  }
  if (
    from.mode === 'folded-flat' &&
    to.mode === 'folded-flat' &&
    source.model.mode === 'folded-flat' &&
    target.model.mode === 'folded-flat'
  ) {
    // The target's fold, held on its own side: its page with its turn taken off.
    const fold = foldOfPage(target.model.page, to.rotationDeg);
    const carried = carriedFlatPoseFrom(
      { page: source.model.page, turns: cards },
      from.rotationDeg,
      fold,
      to.side
    );
    if (carried.status !== 'carried') {
      return { status: 'not-carried', why: carried.why, kept: carried.kept };
    }
    const pose = { side: carried.side, rotationDeg: carried.rotationDeg };
    const render = withSpreadOf({ ...to, ...pose }, from);
    return {
      status: 'carried',
      render,
      same: sameFlatPose(pose, to) && spreadAlike(render, to),
      kept: carried.kept,
    };
  }
  if (from.mode === 'crease-pattern' && to.mode === 'crease-pattern') {
    const render = carriedCreasePattern(from, to, cards);
    return { status: 'carried', render, same: sameCreasePattern(render, to), kept: 1 };
  }
  if (
    from.mode === 'simulated' &&
    to.mode === 'simulated' &&
    source.model.mode === 'simulated' &&
    target.model.mode === 'simulated'
  ) {
    const carried = simulatedPaperRotation(source.model.paper, target.model.paper);
    if (carried.status !== 'carried') {
      return { status: 'not-carried', why: carried.why, kept: carried.kept };
    }
    const view = carriedCamera(from.view, to.view, carried.rotation, cards);
    return {
      status: 'carried',
      render: { ...to, view },
      same: sameSpatialView(view, to.view),
      kept: carried.kept,
    };
  }
  return { status: 'not-carried', why: 'different-mode', kept: 0 };
}
