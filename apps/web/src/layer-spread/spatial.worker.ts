/// <reference lib="webworker" />
import init, {
  solve_spatial_spread,
} from '../generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm';
import type {
  SpatialSpreadInput,
  SpatialSpreadSolution,
} from '../paper3d/folded3dMaterial';
import { isSolverRefusal } from './protocol';
import { validSpatialSolution } from './spatialProtocol';
const ready = init();
const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

type SpatialRequest = { generation: number; input: SpatialSpreadInput };
type SpatialResponse =
  | { generation: number; kind: 'ready'; solution: SpatialSpreadSolution }
  | { generation: number; kind: 'refused' | 'unavailable'; message: string };

/** The solve's answer: its solution, the solver's refusal, or none (`SpreadResponse`). */
async function answer({
  generation,
  input,
}: SpatialRequest): Promise<SpatialResponse> {
  try {
    await ready;
  } catch (error) {
    return { generation, kind: 'unavailable', message: messageOf(error) };
  }
  let solution: SpatialSpreadSolution;
  try {
    solution = solve_spatial_spread(input) as SpatialSpreadSolution;
  } catch (error) {
    return {
      generation,
      kind: isSolverRefusal(error) ? 'refused' : 'unavailable',
      message: messageOf(error),
    };
  }
  if (!validSpatialSolution(solution, input))
    return {
      generation,
      kind: 'refused',
      message: 'Invalid spatial spread result',
    };
  return { generation, kind: 'ready', solution };
}

self.onmessage = async ({ data }: MessageEvent<SpatialRequest>) => {
  self.postMessage(await answer(data));
};
