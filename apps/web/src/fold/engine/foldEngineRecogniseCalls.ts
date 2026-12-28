/**
 * What a drawn step did to the paper, on the Fold engine's bridge
 * (`oristudio-fold-wasm/src/recognise.rs`), beside the step calls
 * (`foldEngineCalls.ts`) over the same wasm `FoldEngine`: what
 * `workers/foldSequenceWorker.ts` exposes, kept apart from the worker so the
 * wasm test drives exactly these calls. The question and the answer are
 * `foldEngineRecogniseWire.ts`.
 *
 * Pure: no React, no store, no wasm import (the engine is handed in).
 */
import { invalidInput, requireHandle, requireObject } from './foldEngineCalls';
import type { FoldDrawnStep, FoldRecognised } from './foldEngineRecogniseWire';
import type { FoldEngineOutcome, FoldView } from './foldEngineWire';

/** The wasm class's recogniser, as the generated `FoldEngine` has it. */
export interface FoldWasmRecogniseEngine {
  recognise(
    from: number | undefined,
    lines: Float64Array,
    kinds: Uint8Array,
    faces: Float64Array,
    painted: Float64Array,
    painted_ends: Uint32Array,
    over: Uint32Array,
    open: boolean,
    before: Float64Array
  ): unknown;
}

export interface FoldEngineRecogniseCalls {
  /**
   * What takes the paper of a state to a drawn step. The first of several
   * comes after null, and is only folded. `before` is how that state would be
   * seen in the step's picture, had nothing been folded since: from another side
   * where the diagram says to turn the model over first. Null is as the state is
   * seen itself. Refused where the step's pattern does not fold flat.
   */
  recognise(
    from: number | null,
    step: FoldDrawnStep,
    before: FoldView | null
  ): FoldEngineOutcome<FoldRecognised>;
}

/** By tag rather than `instanceof`: a list made in another realm (a test's) is one all the same. */
function requireRows<Rows extends ArrayBufferView>(name: string, tag: string, rows: Rows): Rows {
  if (Object.prototype.toString.call(rows) !== `[object ${tag}]`) {
    throw invalidInput(`${name} must be a ${tag}`);
  }
  return rows;
}

export function createFoldEngineRecogniseCalls(
  engine: FoldWasmRecogniseEngine
): FoldEngineRecogniseCalls {
  return {
    recognise(from, step, before) {
      const { lines, kinds, faces, painted, paintedEnds, over, open } = requireObject('step', step);
      return engine.recognise(
        from === null ? undefined : requireHandle('from', from),
        requireRows('lines', 'Float64Array', lines),
        requireRows('kinds', 'Uint8Array', kinds),
        requireRows('faces', 'Float64Array', faces),
        requireRows('painted', 'Float64Array', painted),
        requireRows('paintedEnds', 'Uint32Array', paintedEnds),
        requireRows('over', 'Uint32Array', over),
        open === true,
        Float64Array.from(before ? [Number(before.flipped), before.rotation] : [])
      ) as FoldEngineOutcome<FoldRecognised>;
    },
  };
}
