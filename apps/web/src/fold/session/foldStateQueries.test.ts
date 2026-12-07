/**
 * The landmarks query a surface asks of a landed state
 * (`foldLandmarksQuery`): a 3D state has none a flat pane picks among, which
 * the engine says by throwing `placed_parent`, so that is the answer null;
 * any other failure is still a failure, for the asker to report.
 */
import { describe, expect, it } from 'vitest';
import type { FoldLandmarks } from '../engine/foldEngineWire';
import type { FoldSessionWorker } from './foldSession';
import { foldLandmarksQuery } from './foldStateQueries';

const FLAT: FoldLandmarks = { points: [], lines: [], segments: [] };

/** A worker whose only call is `landmarks`, answering as `answer` does. */
function worker(answer: () => Promise<FoldLandmarks>): FoldSessionWorker {
  return { landmarks: answer } as unknown as FoldSessionWorker;
}

describe('a state’s landmarks', () => {
  it('are the engine’s for a flat state', async () => {
    await expect(
      foldLandmarksQuery([])(
        worker(async () => FLAT),
        1
      )
    ).resolves.toBe(FLAT);
  });

  it('are none for a 3D state, which the engine throws as needing flat paper', async () => {
    const placed = worker(async () => {
      throw { code: 'placed_parent', message: 'state 2 is 3D, and landmarks needs flat paper' };
    });
    await expect(foldLandmarksQuery([])(placed, 2)).resolves.toBeNull();
  });

  it('still fail for any other reason, so the asker reports it', async () => {
    const broken = worker(async () => {
      throw { code: 'internal', message: 'a defect' };
    });
    await expect(foldLandmarksQuery([[0.5, 0.5]])(broken, 3)).rejects.toMatchObject({
      code: 'internal',
    });
  });
});
