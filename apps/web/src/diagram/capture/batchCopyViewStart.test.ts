import { describe, expect, it } from 'vitest';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import {
  createDiagram,
  createStep,
  type DiagramCpRender,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramStep,
} from '../document/diagramDocument';
import { cpStep, scenePicture } from '../document/diagramSteps.fixtures';
import { batchCopyViewStart } from './batchCopyViewStart';
import { copyViewSourcesOf } from './copyViewSources';
import { bookFold, posed, storedFaces } from './flatPaper.testSupport';
import { flatPageOf } from './poseCarry';
import { walkedAtOnce } from './passedStepViews';
import type { StepViewNow } from './stepViewModels';

/** A flat linked step showing a book fold turned `degrees`, its picture keeping its faces. */
const flat = (id: string, degrees: number): DiagramStep =>
  cpStep(
    id,
    { mode: 'folded-flat', side: 'front', rotationDeg: degrees, foldCase: 1 },
    {
      ...scenePicture(`scene-${id}-${degrees}`),
      paperFaces: JSON.stringify(storedFaces(bookFold('left'), posed('front', degrees))),
    }
  );

const spatial = (id: string, yaw: number): DiagramStep =>
  cpStep(id, {
    mode: 'folded-3d',
    camera: { ...DEFAULT_FOLDED_3D_CAMERA, yaw },
    side: 'front',
  });

const diagram = (...steps: DiagramEntry[]): DiagramDocument => ({
  ...createDiagram({ newId: () => 'diagram-1' }),
  steps,
});

/** `document` with the step `id` replaced: an edit of it alone. */
const edited = (document: DiagramDocument, step: DiagramStep): DiagramDocument => ({
  ...document,
  steps: document.steps.map((entry) => (entry.id === step.id ? step : entry)),
});

/** What the list starts on for the steps `ids` names, and which steps' pages it read. */
function start(before: DiagramDocument | null, now: DiagramDocument, ids: readonly string[]) {
  const read: string[] = [];
  const selected = now.steps.filter((entry): entry is DiagramStep => ids.includes(entry.id));
  const choice = walkedAtOnce(
    batchCopyViewStart(before, now, selected, copyViewSourcesOf(now, new Set(ids))),
    (step): StepViewNow => {
      read.push(step.id);
      const page = flatPageOf(step);
      if (typeof page === 'string') throw new Error(page);
      const { render } = step.source as { render: DiagramCpRender };
      return { status: 'read', end: { render, model: { mode: 'folded-flat', page } } };
    }
  );
  return { starts: choice.kind === 'step' ? choice.stepId : 'previous', read };
}

/** Six flat steps shown one way: a run just imported. */
const RUN = diagram(...['1', '2', '3', '4', '5', '6'].map((id) => flat(id, 0)));
const ALL = ['1', '2', '3', '4', '5', '6'];

describe('what the list of steps to copy from starts on', () => {
  it('starts on the step just turned, at the head of the run selected after it', () => {
    expect(start(RUN, edited(RUN, flat('3', 45)), ['3', '4', '5', '6'])).toEqual({
      starts: '3',
      read: [],
    });
  });

  it('starts on it with every step selected, not on the first, whose view would undo the turn', () => {
    expect(start(RUN, edited(RUN, flat('3', 45)), ALL).starts).toBe('3');
  });

  it('starts on it at the end of the run', () => {
    expect(start(RUN, edited(RUN, flat('6', 45)), ['3', '4', '5', '6']).starts).toBe('6');
  });

  it('starts on Previous step when the step just turned is the one before the run', () => {
    expect(start(RUN, edited(RUN, flat('2', 45)), ['3', '4', '5', '6']).starts).toBe('previous');
  });

  it('starts on Previous step when the run is one way and nothing was turned', () => {
    expect(start(null, RUN, ['3', '4', '5', '6']).starts).toBe('previous');
    // The last edit was a caption's: no view changed.
    const captioned = edited(RUN, { ...flat('4', 0), text: 'Turn over.' });
    expect(start(RUN, captioned, ['3', '4', '5', '6']).starts).toBe('previous');
  });

  it('starts on the first selected step when the run is not one way, read no further than that', () => {
    const turnedEarlier = edited(RUN, flat('3', 45));
    const captioned = edited(turnedEarlier, { ...flat('5', 0), text: 'Turn over.' });
    expect(start(turnedEarlier, captioned, ['3', '4', '5', '6'])).toEqual({
      starts: '3',
      read: ['3', '4'],
    });
    // One out of line, far along.
    expect(start(null, edited(RUN, flat('6', 45)), ['3', '4', '5', '6']).starts).toBe('3');
  });

  it('starts on the first step with none before it, or one that cannot give its view', () => {
    expect(start(null, RUN, ALL)).toEqual({ starts: '1', read: [] });
    const afterPattern = diagram(cpStep('p'), flat('1', 0), flat('2', 0));
    expect(start(null, afterPattern, ['1', '2'])).toEqual({ starts: '1', read: [] });
  });

  it('does not take an edit of several steps, or of one not selected, for a step just turned', () => {
    const both = edited(edited(RUN, flat('4', 45)), flat('5', 45));
    expect(start(RUN, both, ['3', '4', '5', '6']).starts).toBe('3');
    expect(start(RUN, edited(RUN, flat('1', 45)), ['3', '4', '5', '6']).starts).toBe('previous');
  });

  it('starts on the first step that has a view to give', () => {
    const upload = createStep(() => 'upload');
    const mixed = diagram(upload, flat('1', 45), flat('2', 0));
    expect(start(null, mixed, ['upload', '1', '2']).starts).toBe('1');
    // None of them is one: the step before is all there is.
    expect(start(null, diagram(flat('1', 0), flat('2', 0)), ['2']).starts).toBe('previous');
  });

  it('tells 3D steps by their cameras, and reads no model', () => {
    const run = diagram(spatial('1', 1), spatial('2', 1), spatial('3', 1));
    expect(start(null, run, ['2', '3'])).toEqual({ starts: 'previous', read: [] });
    const other = edited(run, spatial('3', 2));
    expect(start(null, other, ['2', '3'])).toEqual({ starts: '2', read: [] });
    expect(start(run, other, ['2', '3'])).toEqual({ starts: '3', read: [] });
  });
});
