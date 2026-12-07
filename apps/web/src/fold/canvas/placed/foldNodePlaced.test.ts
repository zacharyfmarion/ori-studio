import { describe, expect, it } from 'vitest';
import { sequenceOf, step, valleyAt } from '../../document/foldSequence.fixtures';
import type { FoldOp } from '../../document/foldSequenceDocument';
import type { FoldStateSummary } from '../../engine/foldEngineWire';
import { FOLD_PENDING_NODE, type FoldSessionNode } from '../../session/foldSessionState';
import { foldCursorPlaced, foldNodePlaced } from './foldNodePlaced';

const RAISE: FoldOp = { ...valleyAt(0.5), angle: 90, on: [0.75, 0.5] };

function landed(spatial: boolean): FoldSessionNode {
  const summary = { step: 1, ...(spatial ? { spatial: true } : {}) } as unknown as FoldStateSummary;
  return { ...FOLD_PENDING_NODE, status: 'ok', state: { generation: 1, id: 1 }, summary };
}

describe('foldNodePlaced', () => {
  it('asks a landed step its summary, and a landing step its path, never a broken or locked one', () => {
    const never = () => {
      throw new Error('the path is asked only while the step has no summary');
    };
    expect(foldNodePlaced(landed(true), never)).toBe(true);
    expect(foldNodePlaced(landed(false), never)).toBe(false);
    expect(foldNodePlaced(FOLD_PENDING_NODE, () => true)).toBe(true);
    expect(foldNodePlaced(FOLD_PENDING_NODE, () => false)).toBe(false);
    expect(foldNodePlaced({ ...FOLD_PENDING_NODE, status: 'broken' }, () => true)).toBe(false);
    expect(foldNodePlaced({ ...FOLD_PENDING_NODE, status: 'locked' }, () => true)).toBe(false);
  });

  it('reads the step on screen: the sheet is flat, a landing step after a raise is 3D', () => {
    const sequence = sequenceOf([step('a', null, RAISE), step('b', 'a', valleyAt(0.25))]);
    const snapshot = {
      sequence,
      cursor: 'b' as string | null,
      sheet: landed(false),
      nodes: new Map<string, FoldSessionNode>(),
    };
    expect(foldCursorPlaced(snapshot)).toBe(true);
    snapshot.nodes.set('b', landed(false));
    expect(foldCursorPlaced(snapshot)).toBe(false);
    expect(foldCursorPlaced({ ...snapshot, cursor: null })).toBe(false);
  });
});
