import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CaptureEngineLostError } from '../../diagram/capture/engineLoss';
import type { StepPaperFacesRequest } from '../../diagram/capture/stepPaperFaces';
import type { DiagramStep } from '../../diagram/document/diagramDocument';
import { cpStep } from '../../diagram/document/diagramSteps.fixtures';
import { BOOK, FLAT, foldedStep, sheetSource } from '../../diagram/foldLines/foldLines.fixtures';
import type { DiagramCaptureStore } from './diagramCapture';

const app = vi.hoisted(() => ({ editPattern: vi.fn(), stepWithPaperFaces: vi.fn() }));
vi.mock('./diagramPatternSources', async (original) => ({
  ...(await original<typeof import('./diagramPatternSources')>()),
  editPattern: app.editPattern,
}));
vi.mock('../../diagram/capture/stepPaperFaces', async (original) => ({
  ...(await original<typeof import('../../diagram/capture/stepPaperFaces')>()),
  stepWithPaperFaces: app.stepWithPaperFaces,
}));

const { storePaperFacesBackfill } = await import('./diagramPaperFaces');

const store = { get: () => ({ diagram: null }) } as unknown as DiagramCaptureStore;
const older = (id: string): DiagramStep => ({
  ...foldedStep(id, 'any', BOOK, { stored: false }),
  source: sheetSource(undefined, FLAT),
});
const faced = (id: string) => foldedStep(id, 'any', BOOK);
const asked = () =>
  app.stepWithPaperFaces.mock.calls.map(([, { step }]) => (step as DiagramStep).id);

beforeEach(() => {
  app.editPattern.mockReset().mockReturnValue({
    document: {},
    sheets: async () => ({}),
    heldSpots: () => [],
    runtime: () => ({}),
    whileAlive: <T>(work: Promise<T>) => work,
  });
  app.stepWithPaperFaces
    .mockReset()
    .mockImplementation(async (_runtime, { step }: StepPaperFacesRequest) => ({
      status: 'faces',
      step: faced(step.id),
    }));
});

describe('the faces of older steps’ paper', () => {
  it('are asked for the steps without them, and left out where they cannot be had', async () => {
    app.stepWithPaperFaces.mockResolvedValueOnce({ status: 'refresh', why: 'redrawn' });
    const steps = [older('one'), faced('kept'), cpStep('other'), older('two')];
    const got = await storePaperFacesBackfill(store)(steps);
    expect(asked()).toEqual(['one', 'two']);
    expect([...got.keys()]).toEqual(['two']);
  });

  it('are asked for the steps after one that does not fold, but not of an engine that is gone', async () => {
    const steps = [older('one'), older('two'), older('three')];
    app.stepWithPaperFaces.mockRejectedValueOnce(new Error('its layer order does not read'));
    expect([...(await storePaperFacesBackfill(store)(steps)).keys()]).toEqual(['two', 'three']);

    app.stepWithPaperFaces.mockClear().mockRejectedValueOnce(new CaptureEngineLostError());
    expect(await storePaperFacesBackfill(store)(steps)).toEqual(new Map());
    expect(asked()).toEqual(['one']);
  });

  it('are asked for one step after another, until nobody waits for them', async () => {
    const controller = new AbortController();
    app.stepWithPaperFaces.mockImplementationOnce(async () => {
      controller.abort();
      return { status: 'faces', step: faced('one') };
    });
    await storePaperFacesBackfill(store)([older('one'), older('two')], controller.signal);
    expect(asked()).toEqual(['one']);
  });

  it('are those of a picture drawn as it is, or only of its paper where that is all it takes', async () => {
    await storePaperFacesBackfill(store)([older('one')]);
    await storePaperFacesBackfill(store, { paperOnly: true })([older('one')]);
    const [picture, paper] = app.stepWithPaperFaces.mock.calls.map(([, request]) => request);
    expect(picture.paperOnly).toBeFalsy();
    expect(paper.paperOnly).toBe(true);
  });

  it('are none with no crease pattern open', async () => {
    app.editPattern.mockReturnValue(null);
    expect(await storePaperFacesBackfill(store)([older('one')])).toEqual(new Map());
    expect(asked()).toEqual([]);
  });
});
