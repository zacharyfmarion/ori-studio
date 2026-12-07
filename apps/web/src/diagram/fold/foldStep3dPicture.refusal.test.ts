import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import type { FoldPlacedScene } from '../../fold/engine/foldEngineWire';
import { diagonalStandingScene } from '../../fold/sequence/foldScene.fixtures';
import { DEFAULT_DIAGRAM_STYLE } from '../document/diagramDocument';
import { foldStep3dPicture, type FoldStep3dRender } from './foldStep3dPicture';
import type { FoldStepPictureInput } from './foldStepPicture';

const monitoring = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock('../../monitoring', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../monitoring')>()),
  ...monitoring,
}));

/**
 * A spread the solver refuses, asked of the same state again (plan
 * `3d-view-performance.md`, item 6): through the app's own spatial spread
 * service, whose worker here answers as the real one does — a refusal of the
 * input, or no answer — the refusal is solved and reported once per state, and
 * each capture is drawn at rest all the same. A failure another try may get
 * past is asked and reported each time, as before.
 */
const HINGE = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      'paper3d',
      '__fixtures__',
      'material',
      'hinge_90.rendermodel.json'
    ),
    'utf8'
  )
) as OristudioCpFolded3dRenderModel;

function standing(render: OristudioCpFolded3dRenderModel = HINGE): FoldPlacedScene {
  const scene = diagonalStandingScene();
  return {
    ...scene,
    spatial: { ...scene.spatial, render, face_ids: [0, 1], edge_ids: [0, 1, 2, 3, 4] },
  };
}

const input = (shown: FoldPlacedScene): FoldStepPictureInput => ({
  shown,
  own: {
    scene: shown,
    step: 1,
    sheet: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  },
  moment: 'after',
  action: null,
});

const SPREAD: FoldStep3dRender = {
  mode: 'folded-3d',
  side: 'front',
  camera: { yaw: 0.2, pitch: -0.3, zoom: 1.4 },
  spread: { kind: 'spatial', version: 1, amount: 0.5 },
};
const { spread: _spread, ...AT_REST } = SPREAD;

/** The spread worker: every message it is posted, answered with `kind`, as the real worker answers. */
const posted: unknown[] = [];
let kind: 'refused' | 'unavailable' = 'refused';
class SpreadWorkerStub {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  postMessage(request: { generation: number }) {
    posted.push(request);
    setTimeout(() =>
      this.onmessage?.({
        data: {
          generation: request.generation,
          kind,
          message: 'Invalid spread geometry: non-convex spatial cell piece',
        },
      })
    );
  }
  terminate() {}
}

afterEach(() => vi.unstubAllGlobals());

describe('a Fold step’s 3D picture whose spread is refused, captured again', () => {
  it('asks the solver and reports the refusal once for a state, and draws each capture at rest', async () => {
    vi.stubGlobal('Worker', SpreadWorkerStub);
    monitoring.reportError.mockClear();
    posted.length = 0;
    kind = 'refused';
    // Two reads of the state, as two captures make them: equal content, other objects.
    const first = await foldStep3dPicture(
      input(standing(structuredClone(HINGE))),
      SPREAD,
      DEFAULT_DIAGRAM_STYLE
    );
    const again = await foldStep3dPicture(
      input(standing(structuredClone(HINGE))),
      SPREAD,
      DEFAULT_DIAGRAM_STYLE
    );
    expect(first.render).toEqual(AT_REST);
    expect(again.render).toEqual(AT_REST);
    expect(again.picture.captured).toEqual(first.picture.captured);
    expect(posted).toHaveLength(1);
    expect(monitoring.reportError).toHaveBeenCalledTimes(1);
    expect(monitoring.reportError.mock.calls[0]![1]).toEqual({ surface: 'diagram:fold-3d-spread' });
    // The Diagram's own error, the kept refusal its cause: another surface that reported the kept one first
    // has not made Sentry drop this.
    const [reported] = monitoring.reportError.mock.calls[0]! as [Error & { cause?: unknown }];
    expect(reported).toBeInstanceOf(Error);
    expect(reported.message).toBe('Invalid spread geometry: non-convex spatial cell piece');
    expect(reported.cause).toBeInstanceOf(Error);
    expect(reported.cause).not.toBe(reported);
    expect((reported.cause as Error).message).toBe(reported.message);
  });

  it('asks again, and reports again, a spread that got no answer', async () => {
    vi.stubGlobal('Worker', SpreadWorkerStub);
    monitoring.reportError.mockClear();
    posted.length = 0;
    kind = 'unavailable';
    // Another state's model, its paper turned a little: nothing kept of the first test's.
    const other = structuredClone(HINGE);
    other.material!.positions = other.material!.positions.map(([x, y, z]) => [y, x, z]);
    await foldStep3dPicture(input(standing(structuredClone(other))), SPREAD, DEFAULT_DIAGRAM_STYLE);
    await foldStep3dPicture(input(standing(structuredClone(other))), SPREAD, DEFAULT_DIAGRAM_STYLE);
    expect(posted).toHaveLength(2);
    expect(monitoring.reportError).toHaveBeenCalledTimes(2);
  });
});
