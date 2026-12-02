/// <reference lib="webworker" />
import init, {
  solve_spatial_spread,
} from '../generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm';
import type {
  SpatialSpreadInput,
  SpatialSpreadSolution,
} from '../paper3d/folded3dMaterial';
import { answerSolve, type SolveRequest, type SpreadSolver } from './protocol';
import { validSpatialSolution } from './spatialProtocol';

const solver: SpreadSolver<SpatialSpreadInput, SpatialSpreadSolution> = {
  ready: init(),
  solve: (input) => solve_spatial_spread(input) as SpatialSpreadSolution,
  valid: validSpatialSolution,
  // The spatial QP returns a solution only once it converged, and then the same one on every try.
  failedCheck: 'refused',
  failedCheckMessage: 'Invalid spatial spread result',
};

self.onmessage = async ({ data }: MessageEvent<SolveRequest<SpatialSpreadInput>>) => {
  self.postMessage(await answerSolve(data, solver));
};
