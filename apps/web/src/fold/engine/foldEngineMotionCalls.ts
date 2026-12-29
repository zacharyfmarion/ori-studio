/**
 * How a step's paper moves, on the Fold engine's bridge
 * (`oristudio-fold-wasm/src/motion.rs`), beside the step calls
 * (`foldEngineCalls.ts`) over the same wasm `FoldEngine`: what
 * `workers/foldSequenceWorker.ts` exposes, kept apart from the worker so the
 * wasm test drives exactly these calls. The answers' shape is
 * `foldEngineMotionWire.ts`.
 *
 * Pure: no React, no store, no wasm import (the engine is handed in).
 */
import { requireHandle, type FoldMade } from './foldEngineCalls';
import type { FoldMotionLeg, FoldStill } from './foldEngineMotionWire';

/** The wasm class's motion, as the generated `FoldEngine` has it. */
export interface FoldWasmMotionEngine {
  still(state: number): unknown;
  motion(from: number | undefined, to: number): unknown;
}

export interface FoldEngineMotionCalls {
  /** The paper as it lies in `state`. */
  still(state: number): FoldStill;
  /**
   * How the paper gets to `state` from the state before its step, one leg for
   * each fold the step makes. Always answers: a fold no motion was found for
   * says why, and is drawn as a jump.
   */
  motion(state: number): FoldMotionLeg[];
  /** How the paper gets from one state to another in one go, whatever lies between them. Answers as `motion` does. */
  motionBetween(from: number, to: number): FoldMotionLeg;
}

export function createFoldEngineMotionCalls(
  engine: FoldWasmMotionEngine,
  foldsMade: (state: number) => readonly FoldMade[]
): FoldEngineMotionCalls {
  return {
    still: (state) => engine.still(requireHandle('state', state)) as FoldStill,
    motion: (state) =>
      foldsMade(state).flatMap(({ from, to }) => engine.motion(from, to) as FoldMotionLeg[]),
    motionBetween: (from, to) => {
      const legs = engine.motion(requireHandle('from', from), requireHandle('to', to));
      return (legs as [FoldMotionLeg])[0];
    },
  };
}
