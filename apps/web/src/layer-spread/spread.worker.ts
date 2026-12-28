/// <reference lib="webworker" />
import init, {
  solve_layer_spread,
} from '../generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm';
import type { SpreadInput, SpreadSolution } from '@oristudio/layer-spread';
import { answerSolve, validSolution, type SpreadRequest, type SpreadSolver } from './protocol';

const solver: SpreadSolver<SpreadInput, SpreadSolution> = {
  ready: init(),
  solve: (input) => solve_layer_spread(input) as SpreadSolution,
  valid: validSolution,
  // The flat QP keeps a solve its time limit stopped, so a solution that fails the check may not fail again.
  failedCheck: 'unavailable',
  failedCheckMessage: 'Invalid layer spread result',
};

self.onmessage = async ({ data }: MessageEvent<SpreadRequest>) => {
  self.postMessage(await answerSolve(data, solver));
};
