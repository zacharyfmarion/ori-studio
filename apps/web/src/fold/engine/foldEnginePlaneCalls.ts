/**
 * One plane of a 3D state, asked of the Fold engine
 * (`implementation-plans/fold-3d-folds.md`, "Bridge, wire, fingerprints":
 * "Precrease and Divide line need the plane view"; UX section 3, "Picking
 * the line"). Mirrors `crates/oristudio-fold-wasm/src/spatial/precrease.rs`
 * and the engine's `PlaneLandmarks`; the Rust side is the truth.
 *
 * A 3D state's paper lies in several planes, each read in its own 2D frame,
 * so its landmarks are a plane's: the plane of a reference face, named by a
 * sheet point inside it as a 3D step names its plane, seen from one side of
 * that face. The canvas does not ask yet: today's flat canvas answers no
 * landmarks for a 3D state (`foldLandmarksQuery`), and the 3D pane's
 * plane-scoped picks are Phase 2. What a plane's landmarks do not see is
 * paper of another plane in front of it, which depends on the camera.
 *
 * Every argument is checked here, at the boundary, as `foldEngineCalls.ts`
 * checks its own. A caller's mistake (a flat state, a point inside no face)
 * throws a `{ code, message }` envelope.
 *
 * Pure: no React, no store, no wasm import (the engine is handed in).
 */

import type { FoldPaperSide, SheetPoint } from '../document/foldSequenceDocument';
import { invalidInput, requireHandle, requirePoint } from './foldEngineCalls';
import type { FoldVec3 } from './foldEngineSpatialWire';
import type { FoldLandmarks } from './foldEngineWire';

/** A plane's frame in Fold's model frame: a plane point `[x, y]` lies at `origin + x·u + y·v`, and `up` is `u × v`. */
export interface FoldPlaneFrame {
  origin: FoldVec3;
  u: FoldVec3;
  v: FoldVec3;
  up: FoldVec3;
}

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

/** The wasm class's plane surface, as the generated `FoldEngine` has it. */
export interface FoldWasmPlaneEngine {
  plane_landmarks(state: number, on: unknown, seen: unknown, marks: unknown): unknown;
}

export interface FoldEnginePlaneCalls {
  /**
   * The landmarks of the plane of the face at the sheet point `on` on a 3D
   * state, seen from that face's `seen` side, with Divide-line `marks`
   * (sheet points) on the plane's paper among its points.
   */
  planeLandmarks(state: number, on: SheetPoint, seen: FoldPaperSide, marks: readonly SheetPoint[]): FoldPlaneLandmarks;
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
  };
}
