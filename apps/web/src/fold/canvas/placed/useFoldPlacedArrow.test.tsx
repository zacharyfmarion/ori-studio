import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import type { FoldPickIndex } from '../foldPicking';
import type { FoldStateView } from '../useFoldStateView';
import type { FoldPlacedArrowPicture, FoldShownAction } from './foldPlacedArrow';
import { useFoldPlacedArrow } from './useFoldPlacedArrow';
import type { FoldPlacedSettled } from './useFoldPlacedPane';
import type { FoldPosedPicture } from './useFoldPosedPreview';

/**
 * Which arrow the folded pane draws on a 3D picture (`useFoldPlacedArrow`):
 * the flat layer's own while the pane is flat; on a 3D state the fold's
 * plane arrow placed by the plane's index; over a posed result the same
 * arrow placed through that result's own frame, only once it is on screen;
 * none over a flat state a preview keeps 3D, or with nothing located.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ARROW = { direction: 'valley' } as FoldPlacedArrowPicture;
const POSED_PLACE = () => null;
const planeArrow = vi.fn((..._args: unknown[]) => ARROW);
const posedPlace = vi.fn((..._args: unknown[]) => POSED_PLACE);
vi.mock('./foldPlacedArrow', () => ({
  foldPlacedPlaneArrow: (...args: unknown[]) => planeArrow(...args),
  foldPosedPlace: (...args: unknown[]) => posedPlace(...args),
}));
const PROJECT = () => null;
vi.mock('./foldPlacedMap', () => ({ foldPlacedModelProjector: () => PROJECT }));

const action = { kind: 'fold', direction: 'valley', grip: {} } as unknown as FoldShownAction;
const index = {} as FoldPickIndex;
const posedScene = { id: 'posed' } as unknown as FoldPlacedScene;
const settledOn = (scene: FoldPlacedScene) =>
  ({ scene, built: {} }) as unknown as FoldPlacedSettled;

const notPosed: FoldPosedPicture = { view: {} as FoldStateView, anchor: null, posed: false };
const posed: FoldPosedPicture = {
  view: { placed: true, placedScene: posedScene } as unknown as FoldStateView,
  anchor: null,
  posed: true,
};

let host: HTMLDivElement;
let root: Root;
const shown: { current: FoldPlacedArrowPicture | null | undefined } = { current: undefined };
type Input = Parameters<typeof useFoldPlacedArrow>[0];

function Probe(props: Input) {
  const arrow = useFoldPlacedArrow(props);
  useEffect(() => {
    shown.current = arrow;
  });
  return null;
}

function arrowOf(input: Partial<Input>) {
  const props: Input = {
    placed: true,
    posed: notPosed,
    action,
    index,
    settled: null,
    seen: 'front',
    ...input,
  };
  act(() => root.render(<Probe {...props} />));
  return shown.current;
}

beforeEach(() => {
  planeArrow.mockClear();
  posedPlace.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the fold’s arrow on a 3D picture', () => {
  it('leaves a flat pane’s arrow to the flat layer', () => {
    expect(arrowOf({ placed: false })).toBeUndefined();
    expect(planeArrow).not.toHaveBeenCalled();
  });

  it('draws a full fold’s arrow on its plane on a 3D state, placed by the plane’s index, read on the side the first pick saw', () => {
    expect(arrowOf({ seen: 'back' })).toBe(ARROW);
    expect(planeArrow).toHaveBeenLastCalledWith(action, index, 'back');
    expect(posedPlace).not.toHaveBeenCalled();
  });

  it('places a posed result’s arrow through that result’s own frame, once it is on screen', () => {
    // The frame on screen is still the state the tools pick on: nothing yet.
    expect(
      arrowOf({ posed, settled: settledOn({ id: 'parent' } as unknown as FoldPlacedScene) })
    ).toBeNull();
    expect(planeArrow).not.toHaveBeenCalled();
    expect(arrowOf({ posed, settled: settledOn(posedScene) })).toBe(ARROW);
    expect(posedPlace).toHaveBeenLastCalledWith(action, index, PROJECT);
    expect(planeArrow).toHaveBeenLastCalledWith(action, index, 'front', POSED_PLACE);
  });

  it('keeps a posed result’s arrow while a drag re-poses that answer, until the new frame places it, and no longer', () => {
    expect(arrowOf({ posed, settled: settledOn(posedScene) })).toBe(ARROW);
    // The row dragged: a re-pose of the same answer, its frame not on screen yet. The answer's frame keeps the
    // paper that stayed where it was drawn, so the arrow on it stays where it is.
    const reposed = { id: 'reposed' } as unknown as FoldPlacedScene;
    const dragged: FoldPosedPicture = {
      ...posed,
      view: { placed: true, placedScene: reposed } as unknown as FoldStateView,
      anchor: posedScene,
    };
    planeArrow.mockClear();
    expect(arrowOf({ posed: dragged, settled: settledOn(posedScene) })).toBe(ARROW);
    expect(planeArrow).not.toHaveBeenCalled();
    // That re-pose's frame on screen: placed through it again.
    const moved = { direction: 'valley' } as FoldPlacedArrowPicture;
    planeArrow.mockReturnValueOnce(moved);
    expect(arrowOf({ posed: dragged, settled: settledOn(reposed) })).toBe(moved);
    // Another re-pose of it, back to the answer's own scene: the last arrow stays.
    expect(
      arrowOf({
        posed: {
          ...dragged,
          view: { placed: true, placedScene: { id: 'again' } } as unknown as FoldStateView,
        },
        settled: settledOn(reposed),
      })
    ).toBe(moved);
    expect(arrowOf({ posed, settled: settledOn(reposed) })).toBe(moved);
    // Another answer, whose frame may be another: nothing until it is on screen.
    const other = { id: 'other' } as unknown as FoldPlacedScene;
    expect(
      arrowOf({
        posed: { ...posed, view: { placed: true, placedScene: other } as unknown as FoldStateView },
        settled: settledOn(reposed),
      })
    ).toBeNull();
  });

  it('keeps no arrow for another fold, another side seen, or once the result is let go', () => {
    expect(arrowOf({ posed, settled: settledOn(posedScene) })).toBe(ARROW);
    const reposed = { id: 'reposed' } as unknown as FoldPlacedScene;
    const dragged: FoldPosedPicture = {
      ...posed,
      view: { placed: true, placedScene: reposed } as unknown as FoldStateView,
      anchor: posedScene,
    };
    const stale = settledOn(posedScene);
    expect(arrowOf({ posed: dragged, settled: stale, action: { ...action } })).toBeNull();
    expect(arrowOf({ posed: dragged, settled: stale, seen: 'back' })).toBeNull();
    expect(arrowOf({ posed: dragged, settled: stale, index: {} as FoldPickIndex })).toBeNull();
    // Let go back to a flat angle on flat paper: the pane is flat, no posed result, and none kept for the next.
    expect(arrowOf({ placed: false, posed: notPosed })).toBeUndefined();
    expect(arrowOf({ posed: dragged, settled: stale })).toBeNull();
  });

  it('draws none with nothing located, or with no index to place it in', () => {
    expect(arrowOf({ action: null })).toBeNull();
    expect(arrowOf({ index: null })).toBeNull();
    expect(planeArrow).not.toHaveBeenCalled();
  });
});
