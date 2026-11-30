import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldSpatialFoldReport } from '../../engine/foldEngineSpatialWire';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import type { FoldPickIndex } from '../foldPicking';
import type { FoldStateView } from '../useFoldStateView';
import type { FoldPlacedArrowPicture, FoldShownAction } from './foldPlacedArrow';
import { useFoldPlacedArrow } from './useFoldPlacedArrow';
import type { FoldPlacedSettled } from './useFoldPlacedPane';
import type { FoldPosedPicture } from './useFoldPosedPreview';

/**
 * Which arrow the folded pane draws on a 3D picture (`useFoldPlacedArrow`):
 * the flat layer's own while the pane is flat; on a 3D state a full fold's,
 * on its plane; over a posed result its grip's turn, only at that result's
 * own frame; none over a flat state a preview keeps 3D, or with nothing
 * located.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PLANE_ARROW = { direction: 'valley' } as FoldPlacedArrowPicture;
const POSED_ARROW = { direction: 'mountain' } as FoldPlacedArrowPicture;
const planeArrow = vi.fn((..._args: unknown[]) => PLANE_ARROW);
const posedArrow = vi.fn((..._args: unknown[]) => POSED_ARROW);
vi.mock('./foldPlacedArrow', () => ({
  foldPlacedPlaneArrow: (...args: unknown[]) => planeArrow(...args),
  foldPosedArrow: (...args: unknown[]) => posedArrow(...args),
  foldSeenDirection: (action: FoldShownAction) => action.direction,
}));
vi.mock('./foldPlacedMap', () => ({ foldPlacedModelProjector: () => () => null }));

const action = { kind: 'fold', direction: 'valley', grip: {} } as unknown as FoldShownAction;
const index = {} as FoldPickIndex;
const report = { hinges: [] } as unknown as FoldSpatialFoldReport;
const posedScene = { id: 'posed' } as unknown as FoldPlacedScene;
const settledOn = (scene: FoldPlacedScene) => ({ scene, built: {} }) as unknown as FoldPlacedSettled;

const notPosed: FoldPosedPicture = { view: {} as FoldStateView, anchor: null, posed: false, turned: false, turn: null };
const posed: FoldPosedPicture = {
  view: { placed: true, placedScene: posedScene, shown: { cursor: null, preview: null, report } } as unknown as FoldStateView,
  anchor: null,
  posed: true,
  turned: false,
  turn: 90,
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
  const props: Input = { placed: true, posed: notPosed, action, index, settled: null, seen: 'front', ...input };
  act(() => root.render(<Probe {...props} />));
  return shown.current;
}

beforeEach(() => {
  planeArrow.mockClear();
  posedArrow.mockClear();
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

  it('draws a full fold’s arrow on its plane on a 3D state, read on the side the first pick saw', () => {
    expect(arrowOf({ seen: 'back' })).toBe(PLANE_ARROW);
    expect(planeArrow).toHaveBeenLastCalledWith(action, index, 'back');
    expect(posedArrow).not.toHaveBeenCalled();
  });

  it('draws a posed result’s turn only at that result’s own frame, as far as it is turned', () => {
    // The frame on screen is still the state the tools pick on: nothing yet.
    expect(arrowOf({ posed, settled: settledOn({ id: 'parent' } as unknown as FoldPlacedScene) })).toBeNull();
    expect(posedArrow).not.toHaveBeenCalled();
    expect(arrowOf({ posed, settled: settledOn(posedScene) })).toBe(POSED_ARROW);
    expect(posedArrow).toHaveBeenLastCalledWith(expect.objectContaining({ action, index, report, turn: 90, direction: 'valley' }));
    expect(planeArrow).not.toHaveBeenCalled();
  });

  it('draws none over a flat state a preview keeps 3D, with nothing located, or with no index to place it in', () => {
    expect(arrowOf({ posed: { ...notPosed, turned: true } })).toBeNull();
    expect(arrowOf({ action: null })).toBeNull();
    expect(arrowOf({ index: null })).toBeNull();
    expect(planeArrow).not.toHaveBeenCalled();
  });
});
