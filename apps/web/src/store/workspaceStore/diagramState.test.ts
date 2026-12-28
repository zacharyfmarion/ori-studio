import { describe, expect, it } from 'vitest';

import { createDiagram, createStep, insertSteps } from '../../diagram/document/diagramDocument';
import {
  DEFAULT_SIMULATED_VIEW,
  type DiagramCpRender,
  type DiagramDocument,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { cpStep } from '../../diagram/document/diagramSteps.fixtures';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import {
  diagramDataBytes,
  isDiagramTurningModel,
  trimDiagramHistory,
  type DiagramHistory,
} from './diagramState';
import { snapshotEntry } from './snapshotHistory';

/**
 * A step carried verbatim from a newer build — the one heavy part a diagram can
 * hold before pictures exist. `size` characters of payload.
 */
function lockedStep(id: string, size: number): DiagramStep {
  return { ...createStep(() => id), unknown: { id, payload: 'x'.repeat(size) } };
}

function diagramWith(...steps: DiagramStep[]): DiagramDocument {
  const empty = createDiagram({ newId: () => 'diagram' });
  return insertSteps(empty, steps, 0);
}

function historyOf(...snapshots: (DiagramDocument | null)[]): DiagramHistory {
  return { past: snapshots.map((snapshot) => snapshotEntry(snapshot, 'edit')), future: [] };
}

describe('whether Turn Model is on for the step open in Pose', () => {
  const RENDERS: readonly { render: DiagramCpRender; turns: boolean }[] = [
    { render: { mode: 'folded-3d', camera: DEFAULT_FOLDED_3D_CAMERA, side: 'front' }, turns: true },
    { render: { mode: 'simulated', foldPercent: 40, view: DEFAULT_SIMULATED_VIEW }, turns: true },
    { render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 }, turns: false },
    { render: { mode: 'crease-pattern', rotationDeg: 0 }, turns: false },
  ];

  it.each(RENDERS)('$render.mode: $turns', ({ render, turns }) => {
    const open = {
      diagram: diagramWith(cpStep('step-1', render)),
      diagramDetail: 'pose' as const,
      diagramSelectedStepId: 'step-1',
      diagramPoseTurnModel: true,
      diagramReadOnly: false,
    };
    expect(isDiagramTurningModel(open)).toBe(turns);
    // Never while it is off, the step is closed, or the diagram cannot change.
    expect(isDiagramTurningModel({ ...open, diagramPoseTurnModel: false })).toBe(false);
    expect(isDiagramTurningModel({ ...open, diagramDetail: null })).toBe(false);
    expect(isDiagramTurningModel({ ...open, diagramReadOnly: true })).toBe(false);
  });
});

describe('the diagram history byte cap', () => {
  it('keeps every entry while what they hold fits', () => {
    const a = lockedStep('a', 100);
    const history = historyOf(null, diagramWith(a));
    expect(trimDiagramHistory(history, diagramWith(a), 1_000)).toBe(history);
  });

  it('drops the oldest entries once the data only they keep alive passes the cap', () => {
    const steps = ['a', 'b', 'c', 'd'].map((id) => lockedStep(id, 400));
    // Each entry held a different replaced step; the current diagram holds none.
    const history = historyOf(...steps.map((step) => diagramWith(step)));

    const trimmed = trimDiagramHistory(history, diagramWith(), 1_000);

    // The two newest fit in 1,000 bytes; the third would not.
    expect(trimmed.past).toEqual(history.past.slice(2));
  });

  it('keeps the newest entry however much it holds, so the last edit can be undone', () => {
    // One edit that replaced every picture there was.
    const pictures = ['a', 'b', 'c'].map((id) => lockedStep(id, 5_000));
    const history = historyOf(diagramWith(lockedStep('older', 5_000)), diagramWith(...pictures));
    expect(trimDiagramHistory(history, diagramWith(), 1_000).past).toEqual([history.past[1]]);
  });

  it('counts data the current diagram still holds as free, and shared data once', () => {
    const big = lockedStep('big', 5_000);
    // Every entry, and the current diagram, share the one large step.
    const history = historyOf(
      diagramWith(big),
      diagramWith(big),
      diagramWith(big, lockedStep('s', 10))
    );

    expect(trimDiagramHistory(history, diagramWith(big), 1_000)).toBe(history);
  });

  it('measures what a diagram puts in the file', () => {
    expect(diagramDataBytes(null)).toBe(0);
    expect(diagramDataBytes(diagramWith(createStep()))).toBe(0);
    const step = lockedStep('a', 2_000);
    expect(diagramDataBytes(diagramWith(step))).toBe(JSON.stringify(step.unknown).length);
  });
});
