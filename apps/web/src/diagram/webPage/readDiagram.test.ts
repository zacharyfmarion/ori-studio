import { expect, it, onTestFinished, vi } from 'vitest';
import { legOf } from '../../fold/video/foldVideoPaper.fixtures';
import { createStep } from '../document/diagramDocument';
import { readDiagram } from './readDiagram';

it('reads on in a window that is hidden, where browsers slow every timer down', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const entries = [createStep(() => 'first'), createStep(() => 'second')];
  // Nothing here lets those timers run.
  const reading = await readDiagram({
    readerOf:
      (onSource) =>
      async ({ studio, onStep }) => {
        await studio.open({ steps: entries.map((_, k) => ({ number: k + 1, folds: [] })) });
        for (const [k, entry] of entries.entries()) {
          onSource!(k, { entry, states: null });
          await studio.addStep(k, { opening: null, legs: [legOf()], words: '' });
          onStep(k, { folds: [], cut: null });
        }
      },
    solve: () => Promise.reject(new Error('no paper lies flat here')),
    signal: new AbortController().signal,
    onProgress: () => undefined,
  });
  expect(reading!.steps.map(({ entry }) => entry)).toEqual(entries);
});
