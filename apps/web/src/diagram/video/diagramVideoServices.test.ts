/**
 * The open diagram as the video's window gets it: out of the workspace store,
 * its steps folded by a Fold session over that store. Only the engine is a
 * fake, and Edit has no crease pattern open.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initialFoldReaderState } from '../../fold/document/foldReaderState';
import { sequenceOf, step, valleyAt } from '../../fold/document/foldSequence.fixtures';
import type { FoldMotionLeg } from '../../fold/engine/foldEngineMotionWire';
import { squareScene } from '../../fold/sequence/foldScene.fixtures';
import { createFoldSession, type FoldSession } from '../../fold/session/foldSession';
import {
  fakeFoldEngine,
  fakeFoldFingerprintIn,
  inProcessFoldRuntime,
  type InProcessFoldRuntime,
} from '../../fold/session/foldSession.fixtures';
import type { FoldVideoReading, FoldVideoStepRead } from '../../fold/video/foldVideo';
import { FOLD_VIDEO_NO_MOTION } from '../../fold/video/foldVideoPace';
import { legOf, paperOf, stillOf } from '../../fold/video/foldVideoPaper.fixtures';
import i18n from '../../i18n';
import {
  createDiagram,
  type DiagramDocument,
  type DiagramEntry,
} from '../document/diagramDocument';
import { cpStep, foldStepStep, linkedNow } from '../document/diagramSteps.fixtures';
import { patternStep, sheetSource } from '../foldLines/foldLines.fixtures';
import { capturedDiagram } from '../recognise/patternSteps.fixtures';

const app = vi.hoisted(() => ({
  foldSession: vi.fn(),
  runtime: null as InProcessFoldRuntime | null,
}));
vi.mock('../../store/workspaceStore/foldSession', async (original) => ({
  ...(await original<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: app.foldSession,
  get foldSequenceSessionRuntime() {
    return app.runtime;
  },
}));
const monitoring = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock('../../monitoring', async (original) => ({
  ...(await original<typeof import('../../monitoring')>()),
  ...monitoring,
}));

const edit = vi.hoisted(() => ({ editLinkContext: vi.fn() }));
vi.mock('../../store/workspaceStore/diagramPatternSources', async (original) => ({
  ...(await original<typeof import('../../store/workspaceStore/diagramPatternSources')>()),
  ...edit,
}));

const { foldSessionDocumentSource } = await import('../../store/workspaceStore/foldSession');
const { useWorkspaceStore } = await import('../../store/workspaceStore');
const { diagramVideoServices } = await import('./diagramVideoServices');

const SEQUENCE = sequenceOf([step('a', null, valleyAt(0.1)), step('b', 'a', valleyAt(0.2))]);
const LEG = legOf({ paper: paperOf([[[0, 0, 0]]]) });
const SHEET = { mode: 'crease-pattern', rotationDeg: 0 } as const;
const before = (name: string) =>
  foldStepStep(`before ${name}`, { sequence: SEQUENCE.id, step: name, moment: 'before' });

let session: FoldSession;
let motion: () => FoldMotionLeg[];
const recognise = vi.fn();
beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  motion = () => [LEG];
  recognise.mockReset().mockReturnValue({ status: 'refused' });
  app.runtime = inProcessFoldRuntime(() => ({
    ...fakeFoldEngine(),
    scene: () => squareScene(),
    still: () => stillOf([]),
    motion: () => motion(),
    recognise,
  }));
  session = createFoldSession({
    document: foldSessionDocumentSource(useWorkspaceStore),
    runtime: app.runtime,
  });
  app.foldSession.mockReset().mockReturnValue(session);
  edit.editLinkContext
    .mockReset()
    .mockResolvedValue({ document: null, sheets: null, heldSpots: [] });
  monitoring.reportError.mockReset();
});
afterEach(() => session.dispose());

/** What a studio is given of the open diagram. */
async function readOpen(
  steps: DiagramEntry[],
  {
    selected = null,
    assets = {},
  }: { selected?: string | null; assets?: DiagramDocument['assets'] } = {}
) {
  const linked = linkedNow(steps, SEQUENCE, fakeFoldFingerprintIn(SEQUENCE));
  useWorkspaceStore.setState({
    diagram: { ...createDiagram(), steps: linked, assets },
    diagramSelectedStepId: selected,
    foldSequences: [{ document: SEQUENCE, readOnlyRaw: null }],
    foldReader: initialFoldReaderState(SEQUENCE.id),
  });
  const reads: FoldVideoStepRead[] = [];
  let reading: FoldVideoReading | null = null;
  await diagramVideoServices(i18n.t.bind(i18n)).read({
    studio: {
      open: async () => true,
      addStep: async (_step, read) => void reads.push(read),
      spans: async () => [],
      addDrawing: async () => undefined,
      canRecord: async () => true,
      draw: async () => null,
      record: async () => null,
      stop: async () => undefined,
    },
    signal: new AbortController().signal,
    onOpen: (opened) => {
      reading = opened;
    },
    onStep: () => undefined,
  });
  return { reads, reading };
}

describe('the services of the video’s window over a diagram', () => {
  it('read the open diagram, folded by the sequence Fold shows, and which step is selected', async () => {
    const { reads, reading } = await readOpen([before('a'), before('b')], {
      selected: 'before b',
    });
    expect(reads.map(({ legs }) => legs)).toEqual([[LEG], [LEG]]);
    expect(reading).toMatchObject({ shown: 1, script: { steps: [{ number: 1 }, { number: 2 }] } });
    expect(monitoring.reportError).not.toHaveBeenCalled();
  });

  it('leave Fold alone for a diagram with nothing from it', async () => {
    const { reads } = await readOpen([cpStep('picture')]);
    expect(reads).toHaveLength(1);
    expect(app.foldSession).not.toHaveBeenCalled();
  });

  it('ask that engine of pictures of crease patterns, and Edit for its own', async () => {
    const { steps, assets } = capturedDiagram(
      [patternStep('own', 'own'), patternStep('next', 'next')],
      { own: [], next: [['valley', [-0.5, 0], [0.5, 0]]] }
    );
    const { reads } = await readOpen(steps, { assets });
    expect(reads.map(({ opening }) => opening)).toEqual([null, null]);
    expect(recognise).toHaveBeenCalledTimes(1);
    expect(app.runtime!.holders()).toBe(0);
    expect(edit.editLinkContext).not.toHaveBeenCalled();

    await readOpen([{ ...patternStep('linked', 'own'), source: sheetSource(undefined, SHEET) }]);
    expect(edit.editLinkContext).toHaveBeenCalledWith({ get: useWorkspaceStore.getState });
  });

  it('report why a step does not fold, and go on', async () => {
    const error = { code: 'internal', message: 'no motion today' };
    motion = () => {
      throw error;
    };
    const { reads } = await readOpen([before('a')]);
    expect(reads.map(({ legs }) => legs)).toEqual([[FOLD_VIDEO_NO_MOTION]]);
    expect(monitoring.reportError.mock.calls).toEqual([
      [error, { surface: 'diagram:video-export', tags: { stage: 'step' } }],
    ]);
  });
});
