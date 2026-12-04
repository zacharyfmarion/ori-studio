/**
 * For tests that fold flat paper only: the engine's scenes read as flat
 * ones. The engine answers a state's scene of either kind
 * (`FoldStateScene`); a test whose every state is flat narrows it here, and a
 * 3D scene where it expects a flat one is its failure, thrown, never a flat
 * picture of 3D paper.
 */
import type { FoldEngineCalls } from './foldEngineCalls';
import { isPlacedFoldScene, type FoldScene, type FoldStateScene } from './foldEngineWire';

/** A scene a test expects flat. */
export function flatScene(scene: FoldStateScene): FoldScene {
  if (isPlacedFoldScene(scene))
    throw new Error('a 3D state’s scene where the test reads a flat one');
  return scene;
}

/** Calls whose `scene` answers only flat scenes. */
export type FlatScenes<C> = Omit<C, 'scene'> & { scene(state: number): FoldScene };

/** The engine's calls over flat paper only. */
export type FlatFoldEngineCalls = FlatScenes<FoldEngineCalls>;

/** `calls`, its `scene` narrowed by {@link flatScene}. */
export function withFlatScenes<C extends { scene(state: number): FoldStateScene }>(
  calls: C
): FlatScenes<C> {
  return { ...calls, scene: (state: number) => flatScene(calls.scene(state)) };
}
