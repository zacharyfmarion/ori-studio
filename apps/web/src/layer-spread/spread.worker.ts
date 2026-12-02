/// <reference lib="webworker" />
import init, { solve_layer_spread } from '../generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm';
import type { SpreadRequest, SpreadResponse } from './protocol';
import type { SpreadSolution } from '@oristudio/layer-spread';
import { isSolverRefusal, validSolution } from './protocol';

const ready = init();
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The solve's answer: its solution, the solver's refusal, or none (`SpreadResponse`). */
async function answer({ generation, input }: SpreadRequest): Promise<SpreadResponse> {
  try {
    await ready;
  } catch (error) {
    return { generation, kind: 'unavailable', message: messageOf(error) };
  }
  let solution: SpreadSolution;
  try {
    solution = solve_layer_spread(input) as SpreadSolution;
  } catch (error) {
    return { generation, kind: isSolverRefusal(error) ? 'refused' : 'unavailable', message: messageOf(error) };
  }
  if (!validSolution(solution, input)) return { generation, kind: 'refused', message: 'Invalid layer spread result' };
  return { generation, kind: 'ready', solution };
}

self.onmessage = async ({ data }: MessageEvent<SpreadRequest>) => {
  self.postMessage(await answer(data));
};
