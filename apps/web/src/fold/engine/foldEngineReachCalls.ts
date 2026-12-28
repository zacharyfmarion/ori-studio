/**
 * The reach each way on the Fold engine's bridge
 * (`oristudio-fold-wasm/src/spatial/reach.rs`), beside the step calls
 * (`foldEngineCalls.ts`) over the same wasm `FoldEngine`: what
 * `workers/foldSequenceWorker.ts` exposes, kept apart from the worker so the
 * wasm test drives exactly this call. The answer's shape is
 * `foldEngineReachWire.ts`.
 *
 * Arguments are checked here as `foldEngineCalls.ts` checks its own: a
 * handle is a whole number, the op and the choices objects. A caller's
 * mistake throws a `{ code, message }` envelope (an op that is no valley or
 * mountain, a fold along a crease with no `on`, a stored `moving` off the
 * flap a fold that stands turns); a refusal is a value.
 *
 * Pure: no React, no store, no wasm import (the engine is handed in).
 */

import type { FoldChoices } from '../document/foldSequenceDocument';
import { requireHandle, requireObject } from './foldEngineCalls';
import type { FoldReached } from './foldEngineReachWire';
import type { FoldEngineOp, FoldEngineOutcome } from './foldEngineWire';

/** The wasm class's reach, as the generated `FoldEngine` has it. */
export interface FoldWasmReachEngine {
  reach(state: number, op: unknown, choices: unknown): unknown;
}

export interface FoldEngineReachCalls {
  /**
   * How far a valley or mountain op's located fold can turn each way from
   * `state`, flat or 3D: one run of the motion check per way, whatever angle
   * the op stores. `choices` carries an axiom op's root.
   */
  reach(state: number, op: FoldEngineOp, choices?: FoldChoices): FoldEngineOutcome<FoldReached>;
}

export function createFoldEngineReachCalls(engine: FoldWasmReachEngine): FoldEngineReachCalls {
  return {
    reach(state, op, choices) {
      const handle = requireHandle('state', state);
      requireObject('op', op);
      return engine.reach(
        handle,
        op,
        choices === undefined ? undefined : requireObject('choices', choices)
      ) as FoldEngineOutcome<FoldReached>;
    },
  };
}
