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
import { batchCopyViewStart, stepTurnedLast } from './batchCopyViewStart';
import { copyViewSourcesOf } from './copyViewSources';
import { bookFold, posed, storedFaces } from './flatPaper.testSupport';
import { flatPageOf } from './poseCarry';
import type { StepViewNow } from './stepViewModels';
import { walkedAtOnce } from './stepViewWalk';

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

/**
 * What the list starts on for the steps `ids` names, after the edits that
 * found the diagram as `edits` has it, oldest first, and which steps' pages it
 * read.
 */
function start(edits: readonly DiagramDocument[], now: DiagramDocument, ids: readonly string[]) {
  const read: string[] = [];
  const selected = now.steps.filter((entry): entry is DiagramStep => ids.includes(entry.id));
  const choice = walkedAtOnce(
    batchCopyViewStart(
      stepTurnedLast(edits, now),
      now,
      selected,
      copyViewSourcesOf(now, new Set(ids))
    ),
    (step): StepViewNow => {
      read.push(step.id);
      const { render } = step.source as { render: DiagramCpRender };
      const page = flatPageOf(step);
      if (typeof page === 'string') throw new Error(page);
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
    expect(start([RUN], edited(RUN, flat('3', 45)), ['3', '4', '5', '6'])).toEqual({
      starts: '3',
      read: [],
    });
  });

  it('starts on it with every step selected, not on the first, whose view would undo the turn', () => {
    expect(start([RUN], edited(RUN, flat('3', 45)), ALL).starts).toBe('3');
  });

  it('starts on it at the end of the run', () => {
    expect(start([RUN], edited(RUN, flat('6', 45)), ['3', '4', '5', '6']).starts).toBe('6');
  });

  it('starts on it whatever was done since that changed no view', () => {
    const turned = edited(RUN, flat('5', 45));
    const captioned = edited(turned, { ...flat('5', 45), text: 'Turn over.' });
    const longer = diagram(...captioned.steps, flat('7', 0));
    expect(start([RUN, turned, captioned], longer, ['3', '4', '5', '6']).starts).toBe('5');
    // Another turned since, not one of these: that is the step just turned.
    const other = edited(longer, flat('1', 90));
    expect(start([RUN, turned, captioned, longer], other, ['3', '4', '5', '6']).starts).toBe('3');
  });

  it('starts on Previous step when the step just turned is the one before the run', () => {
    expect(start([RUN], edited(RUN, flat('2', 45)), ['3', '4', '5', '6']).starts).toBe('previous');
  });

  it('starts on Previous step when the run is one way and nothing was turned', () => {
    expect(start([], RUN, ['3', '4', '5', '6']).starts).toBe('previous');
    // The last edit was a caption's: no view changed.
    const captioned = edited(RUN, { ...flat('4', 0), text: 'Turn over.' });
    expect(start([RUN], captioned, ['3', '4', '5', '6']).starts).toBe('previous');
  });

  it('starts on the first selected step when the run is not one way, read no further than that', () => {
    // Turned before the file was opened: no edit to tell it by.
    expect(start([], edited(RUN, flat('3', 45)), ['3', '4', '5', '6'])).toEqual({
      starts: '3',
      read: ['3', '4'],
    });
    // One out of line, far along.
    expect(start([], edited(RUN, flat('6', 45)), ['3', '4', '5', '6']).starts).toBe('3');
  });

  it('starts on the first step with none before it, or one that cannot give its view', () => {
    expect(start([], RUN, ALL)).toEqual({ starts: '1', read: [] });
    const afterPattern = diagram(cpStep('p'), flat('1', 0), flat('2', 0));
    expect(start([], afterPattern, ['1', '2'])).toEqual({ starts: '1', read: [] });
  });

  it('does not take an edit of several steps, or of one not selected, for a step just turned', () => {
    const both = edited(edited(RUN, flat('4', 45)), flat('5', 45));
    expect(start([RUN], both, ['3', '4', '5', '6']).starts).toBe('3');
    // Nor one turned before it.
    const once = edited(RUN, flat('5', 90));
    expect(start([RUN, once], both, ['3', '4', '5', '6']).starts).toBe('3');
    expect(start([RUN], edited(RUN, flat('1', 45)), ['3', '4', '5', '6']).starts).toBe('previous');
  });

  it('starts on the first step that has a view to give', () => {
    const upload = createStep(() => 'upload');
    const mixed = diagram(upload, flat('1', 45), flat('2', 0));
    expect(start([], mixed, ['upload', '1', '2']).starts).toBe('1');
    // None of them is one: the step before is all there is.
    expect(start([], diagram(flat('1', 0), flat('2', 0)), ['2']).starts).toBe('previous');
  });

  it('tells 3D steps by their cameras, and reads no model', () => {
    const run = diagram(spatial('1', 1), spatial('2', 1), spatial('3', 1));
    expect(start([], run, ['2', '3'])).toEqual({ starts: 'previous', read: [] });
    const other = edited(run, spatial('3', 2));
    expect(start([], other, ['2', '3'])).toEqual({ starts: '2', read: [] });
    expect(start([run], other, ['2', '3'])).toEqual({ starts: '3', read: [] });
  });

  it('tells simulated steps by their cameras and lights, never by how far they are folded, and reads no model', () => {
    const shape = { sheet: 'sk1:sheet', state: 'ss1:AAAAAA==', settled: true };
    const simulated = (id: string, yaw: number, foldPercent: number): DiagramStep =>
      cpStep(id, {
        mode: 'simulated',
        foldPercent,
        view: { ...DEFAULT_FOLDED_3D_CAMERA, yaw },
        shape,
      });
    const run = diagram(simulated('1', 1, 0), simulated('2', 1, 30), simulated('3', 1, 60));
    expect(start([], run, ['2', '3'])).toEqual({ starts: 'previous', read: [] });
    const other = edited(run, simulated('3', 2, 60));
    expect(start([], other, ['2', '3'])).toEqual({ starts: '2', read: [] });
    expect(start([run], other, ['2', '3']).starts).toBe('3');
    // Folded further: no view changed, and no view is copied by it.
    expect(start([run], edited(run, simulated('3', 1, 90)), ['2', '3']).starts).toBe('previous');
    const light = { enabled: true, azimuth: 10, elevation: 45 };
    expect(start([run], edited(run, { ...simulated('3', 1, 60), light }), ['2', '3']).starts).toBe(
      '3'
    );
  });

  it('counts a light for a step in 3D, which is given with its view, and for no other', () => {
    const light = { enabled: true, azimuth: 10, elevation: 45 };
    const run = diagram(spatial('1', 1), spatial('2', 1), spatial('3', 1));
    expect(start([run], edited(run, { ...spatial('3', 1), light }), ['2', '3']).starts).toBe('3');
    // One shown flat keeps a light for when it is shown in 3D again: nothing on it changed.
    expect(start([RUN], edited(RUN, { ...flat('5', 0), light }), ['3', '4', '5']).starts).toBe(
      'previous'
    );
  });
});
