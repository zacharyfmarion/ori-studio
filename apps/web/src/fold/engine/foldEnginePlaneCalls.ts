/**
 * One plane of a 3D state, asked of the Fold engine
 * (`implementation-plans/fold-3d-folds.md`, "Bridge, wire, fingerprints":
 * "Precrease and Divide line need the plane view"; the Phase 2 checklist's
 * "the Precrease tool's preview queries routed on 3D parents, with their
 * wire shapes" and "axiom lines on 3D parents"; UX section 3, "Picking the
 * line"). Mirrors `crates/oristudio-fold-wasm/src/spatial/precrease.rs`,
 * `crates/oristudio-fold-wasm/src/spatial/queries.rs` and the engine's
 * `PlaneLandmarks`; the Rust side is the truth.
 *
 * A 3D state's paper lies in several planes, each read in its own 2D frame,
 * so its landmarks, a fold's picture, a cross-section and an axiom's
 * candidates are a plane's: the plane of a reference face, named by a sheet
 * point inside it as a 3D step names its plane, seen from one side of that
 * face. What the flat calls answer of a 3D parent:
 *
 * - `analyse`, `action` and `depthChoices` answer on the plane of the op's
 *   reference face (`on`), their answers carrying that plane
 *   (`FoldAnalysed.spatial`, `FoldActed.spatial`); `action` sees it from the
 *   reference face's front, {@link FoldEnginePlaneCalls.planeAction} from
 *   either side;
 * - `crossSection` and `axiomCandidates` read a flat state's model frame
 *   and refuse a 3D one (`placed_parent`): theirs are
 *   {@link FoldEnginePlaneCalls.planeCrossSection} and
 *   {@link FoldEnginePlaneCalls.planeAxiomCandidates}, whose lines are in
 *   the plane's frame; a candidate's line is the `choices.root` a 3D axiom
 *   step stores.
 *
 * The canvas does not ask yet: today's flat canvas answers no landmarks for
 * a 3D state (`foldLandmarksQuery`), and the 3D pane's plane-scoped picks are
 * Phase 2. What a plane's answers do not see is paper of another plane in
 * front of it, which depends on the camera.
 *
 * Every argument is checked here, at the boundary, as `foldEngineCalls.ts`
 * checks its own. A caller's mistake (a flat state, a point inside no face)
 * throws a `{ code, message }` envelope; a refusal is a value.
 *
 * Pure: no React, no store, no wasm import (the engine is handed in).
 */

import type {
  FoldChoices,
  FoldModelLine,
  FoldPaperSide,
  SheetPoint,
} from '../document/foldSequenceDocument';
import {
  invalidInput,
  requireChoices,
  requireHandle,
  requireObject,
  requirePoint,
  requireSide,
} from './foldEngineCalls';
import type { FoldPlaneFrame, FoldPlaneSeen } from './foldEngineSpatialWire';
import type {
  FoldActed,
  FoldAxiomCandidate,
  FoldAxiomLine,
  FoldCrossSection,
  FoldEngineOp,
  FoldEngineOutcome,
  FoldLandmarks,
  FoldSide,
} from './foldEngineWire';

export type { FoldPlaneFrame } from './foldEngineSpatialWire';

/**
 * One plane's landmarks: a flat state's landmarks, in the plane's 2D frame
 * (every `at`), with the sheet anchors a step stores, seen from the side
 * asked and covered only by the plane's own paper.
 */
export interface FoldPlaneLandmarks extends FoldLandmarks {
  /** The plane, by its index among the state's planes. */
  plane: number;
  frame: FoldPlaneFrame;
}

/** One plane's cross-section: a flat state's, in the plane's frame as `spatial` says it is seen. */
export interface FoldPlaneSectioned {
  /**
   * A flat state's section with every frame read as the plane's: its `line` is in the plane's frame (not the
   * model frame), and its `from` and `to` in the plane's frame under the view `spatial` names (its points `[−x, y]`
   * when `spatial.flipped`), not the scene frame.
   */
  section: FoldCrossSection;
  spatial: FoldPlaneSeen;
}

/** An axiom's folds in one plane: each line in the plane's frame, which a 3D step stores as `choices.root`. */
export interface FoldPlaneCandidates {
  candidates: FoldAxiomCandidate[];
  plane: number;
  frame: FoldPlaneFrame;
}

/** The wasm class's plane surface, as the generated `FoldEngine` has it. */
export interface FoldWasmPlaneEngine {
  plane_landmarks(state: number, on: unknown, seen: unknown, marks: unknown): unknown;
  plane_action(state: number, op: unknown, choices: unknown, seen: unknown): unknown;
  plane_cross_section(
    state: number,
    on: unknown,
    line: unknown,
    side: unknown,
    seen: unknown
  ): unknown;
  plane_axiom_candidates(state: number, on: unknown, line: unknown): unknown;
}

export interface FoldEnginePlaneCalls {
  /**
   * The landmarks of the plane of the face at the sheet point `on` on a 3D
   * state, seen from that face's `seen` side, with Divide-line `marks`
   * (sheet points) on the plane's paper among its points.
   */
  planeLandmarks(
    state: number,
    on: SheetPoint,
    seen: FoldPaperSide,
    marks: readonly SheetPoint[]
  ): FoldPlaneLandmarks;
  /**
   * The picture of the fold `op` would make on a 3D state, in the plane of
   * its reference face, seen from that face's `seen` side: `action`'s answer
   * from the other side too. A flat state is the caller's mistake.
   */
  planeAction(
    state: number,
    op: FoldEngineOp,
    seen: FoldPaperSide,
    choices?: FoldChoices
  ): FoldEngineOutcome<FoldActed>;
  /**
   * The paper along `line` (in the plane's frame) on its `side`, in the
   * plane of the face at `on` of a 3D state, seen from that face's `seen`
   * side, with where bends join its rows.
   */
  planeCrossSection(
    state: number,
    on: SheetPoint,
    line: FoldModelLine,
    side: FoldSide,
    seen: FoldPaperSide
  ): FoldEngineOutcome<FoldPlaneSectioned>;
  /** An axiom line's folds in the plane of the face at `on` of a 3D state, for the candidate chooser. */
  planeAxiomCandidates(
    state: number,
    on: SheetPoint,
    line: FoldAxiomLine
  ): FoldEngineOutcome<FoldPlaneCandidates>;
}

function requirePaperSide(value: FoldPaperSide): FoldPaperSide {
  if (value !== 'front' && value !== 'back') {
    throw invalidInput(`seen must be 'front' or 'back', got ${String(value)}`);
  }
  return value;
}

export function createFoldEnginePlaneCalls(engine: FoldWasmPlaneEngine): FoldEnginePlaneCalls {
  return {
    planeLandmarks(state, on, seen, marks) {
      const handle = requireHandle('state', state);
      if (!Array.isArray(marks)) throw invalidInput('marks must be an array of sheet points');
      marks.forEach((mark, k) => requirePoint(`marks[${k}]`, mark));
      return engine.plane_landmarks(
        handle,
        requirePoint('on', on),
        requirePaperSide(seen),
        marks
      ) as FoldPlaneLandmarks;
    },

    planeAction(state, op, seen, choices) {
      const handle = requireHandle('state', state);
      requireObject('op', op);
      return engine.plane_action(
        handle,
        op,
        requireChoices(choices),
        requirePaperSide(seen)
      ) as FoldEngineOutcome<FoldActed>;
    },

    planeCrossSection(state, on, line, side, seen) {
      const handle = requireHandle('state', state);
      requireObject('line', line);
      return engine.plane_cross_section(
        handle,
        requirePoint('on', on),
        line,
        requireSide(side),
        requirePaperSide(seen)
      ) as FoldEngineOutcome<FoldPlaneSectioned>;
    },

    planeAxiomCandidates(state, on, line) {
      const handle = requireHandle('state', state);
      requireObject('line', line);
      return engine.plane_axiom_candidates(
        handle,
        requirePoint('on', on),
        line
      ) as FoldEngineOutcome<FoldPlaneCandidates>;
    },
  };
}
