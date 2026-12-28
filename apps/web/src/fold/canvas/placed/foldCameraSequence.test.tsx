import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useWorkspaceStore } from '../../../store/workspaceStore/store';
import { initialFoldReaderState } from '../../document/foldReaderState';
import { createFoldSequence } from '../../document/foldSequenceDocument';
import { foldCameraSequence, useFoldCameraSequence } from './foldCameraSequence';

/**
 * The folded pane's camera is kept for one sequence through a load
 * (`implementation-plans/fold-3d-folds.md`, D9): a fresh sheet's first step
 * brings a sequence into being without re-aiming the camera; a file opened
 * starts it afresh.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const seen: { current: string | null } = { current: null };

function Probe() {
  const key = useFoldCameraSequence();
  useEffect(() => {
    seen.current = key;
  });
  return null;
}

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the camera’s sequence', () => {
  it('stays the blank sheet’s when its first step brings a sequence into being, and when an undo takes it back', () => {
    act(() => root.render(<Probe />));
    const blank = seen.current;
    expect(blank).toMatch(/^blank:/);
    // A commit on a blank sheet: the slice gives the project its sequence, a new id, in the same load.
    const loadId = useWorkspaceStore.getState().foldLoadId;
    act(() =>
      useWorkspaceStore.setState({
        foldSequences: [{ document: createFoldSequence(), readOnlyRaw: null }],
      })
    );
    expect(useWorkspaceStore.getState().foldLoadId).toBe(loadId);
    expect(seen.current).toBe(blank);
    act(() => useWorkspaceStore.setState({ foldSequences: [] }));
    expect(seen.current).toBe(blank);
  });

  it('starts afresh for a file opened: the opened sequence’s own', () => {
    act(() => root.render(<Probe />));
    const blank = seen.current;
    const document = createFoldSequence({ shape: { kind: 'square' }, startSide: 'front' });
    act(() =>
      useWorkspaceStore
        .getState()
        .installFoldSequences(
          [{ document, readOnlyRaw: null }],
          initialFoldReaderState(document.id)
        )
    );
    expect(seen.current).toBe(document.id);
    expect(seen.current).not.toBe(blank);
  });

  it('is a pure rule: the last one while the load is the same', () => {
    const first = foldCameraSequence(null, 3, null);
    expect(first).toEqual({ loadId: 3, key: 'blank:3' });
    expect(foldCameraSequence(first, 3, 'seq-1')).toBe(first);
    expect(foldCameraSequence(first, 4, 'seq-1')).toEqual({ loadId: 4, key: 'seq-1' });
    // Another blank load is another sheet: nothing of the last one's orbit is read.
    expect(foldCameraSequence(first, 5, null).key).toBe('blank:5');
  });
});
