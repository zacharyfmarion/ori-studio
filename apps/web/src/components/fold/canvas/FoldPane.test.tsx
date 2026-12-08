import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaperScene } from '../../../lib/paper/paperScene';
import { DEFAULT_PAPER_STYLE } from '../../../lib/paper/paperStyle';
import { PAPER_STYLE_POLICIES } from '../../../lib/paper/paperStyleResolve';
import type { FoldPlacedLayer } from '../../../fold/canvas/placed/useFoldPlacedPane';
import type { FoldLiveRenderer } from '../../../fold/canvas/foldRenderProtocol';

/**
 * What the folded pane hands `PaperPane` for the paper it shows: the spread
 * worker's bitmap as part of its picture (so the hand-off from 3D turns it),
 * and a 3D state's main-thread picture where the worker cannot draw. The
 * pane's painter and the workers are stand-ins; their work is tested beside
 * them.
 */

const pane = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));
vi.mock('../../../cp-workspace/surface/PaperPane', () => ({
  PaperPane: (
    props: Record<string, unknown> & { externalPaper?: { layer: unknown }; status?: unknown }
  ) => {
    pane.props = props;
    return (
      <div data-testid="paper-pane">
        {props.externalPaper?.layer as never}
        {props.status as never}
      </div>
    );
  },
}));
const bitmap = vi.hoisted(() => ({ ref: { current: null as HTMLCanvasElement | null } }));
vi.mock('../../../fold/canvas/useFoldPaperRenderer', () => ({
  useFoldPaperRenderer: () => ({
    bitmapRef: bitmap.ref,
    onFrame: () => undefined,
    canPick: () => true,
    status: 'ready',
    presentedFrame: () => null,
  }),
}));
vi.mock('./FoldPlacedPaper', () => ({ FoldPlacedPaper: () => null }));

const { FoldPane } = await import('./FoldPane');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  bitmap.ref.current = null;
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  pane.props = null;
});

const NO_HIT = () => null;
const FLAT = { faces: ['flat'] } as unknown as PaperScene;
const CPU_SCENE = {
  items: [],
  bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
  sheet: 1,
} as unknown as PaperScene;

function mount(props: {
  scene: PaperScene | null;
  spreadRenderer?: FoldLiveRenderer | null;
  layer?: FoldPlacedLayer | null;
}) {
  act(() =>
    root?.render(
      <FoldPane
        pane="folded"
        scene={props.scene}
        style={DEFAULT_PAPER_STYLE}
        contentBounds={null}
        framingKey="k"
        wheelGesture="zoom"
        snapRadius={4}
        hitTest={NO_HIT}
        onPick={() => undefined}
        overlay={() => ({ points: null, strokes: null })}
        inkKey="light"
        ariaLabel="The folded form"
        spreadRenderer={props.spreadRenderer ?? null}
        placed={{
          layer: props.layer ?? null,
          orbit: () => null,
          onCanvas: () => undefined,
          picture: { onFrame: () => undefined, bind: () => undefined },
        }}
      />
    )
  );
  return pane.props!;
}

function cpuLayer(
  shown: { scene: PaperScene | null } | null,
  drawer: FoldPlacedLayer['drawer'] = 'cpu'
): FoldPlacedLayer {
  return {
    canvasRef: { current: null },
    onFrame: () => undefined,
    mesh: {} as FoldPlacedLayer['mesh'],
    settings: {} as FoldPlacedLayer['settings'],
    paint: () => undefined,
    attach: () => undefined,
    drawer,
    cpu: { subscribe: () => () => undefined, shown: () => shown },
    failed: () => undefined,
    fills: null,
    floor: { subscribe: () => () => undefined, shown: () => null },
  };
}

describe('FoldPane', () => {
  it('hands its spread paper to the pane as part of the picture, so the hand-off from 3D turns it too', () => {
    const props = mount({ scene: FLAT, spreadRenderer: {} as FoldLiveRenderer });
    const external = props.externalPaper as { picture?: () => unknown };
    expect(external.picture).toBeTypeOf('function');
    // The canvas the spread worker paints into, as mounted under the pane's tools.
    const painted = host!.querySelector('[data-fold-paper-bitmap]');
    expect(painted).not.toBeNull();
    expect(external.picture!()).toBe(painted);
  });

  it('paints a 3D state’s main-thread picture where the worker cannot draw, lit as the 3D figure, and says so on the pane', () => {
    const props = mount({ scene: null, layer: cpuLayer({ scene: CPU_SCENE }) });
    expect(props.scene).toBe(CPU_SCENE);
    expect((props.look as { policy: unknown }).policy).toBe(PAPER_STYLE_POLICIES['folded-3d']);
    expect((props.markers as Record<string, string>)['data-fold-3d-drawer']).toBe('cpu');
    // The 3D layer is not the picture's: a moved copy fades over it, never carrying it.
    expect((props.externalPaper as { picture?: unknown }).picture).toBeUndefined();
    expect(host!.textContent).not.toContain('cannot draw');
  });

  it('keeps the flat picture a preview keeps 3D, and the GPU’s own layer on the GPU drawer', () => {
    expect(mount({ scene: FLAT, layer: cpuLayer({ scene: CPU_SCENE }) }).scene).toBe(FLAT);
    const gpu = mount({ scene: null, layer: cpuLayer(null, 'gpu') });
    expect(gpu.scene).toBeNull();
    expect((gpu.look as { policy: unknown }).policy).toBe(PAPER_STYLE_POLICIES.fold);
    expect((gpu.markers as Record<string, string>)['data-fold-3d-drawer']).toBe('gpu');
  });

  it('lays the layer’s face fills over the main-thread picture, as the GPU lays them over its own', () => {
    const fills = [{ faces: [0, 2], color: [0.2, 0.4, 0.6] as const, mix: 0.5 }];
    const material = { spatial: { ranges: [{}, {}, {}] } } as unknown as FoldPlacedLayer['mesh'];
    const props = mount({
      scene: null,
      layer: { ...cpuLayer({ scene: CPU_SCENE }), mesh: material, fills },
    });
    const faces = (props.look as { faces?: ReadonlyMap<number, { tint?: readonly number[] }> })
      .faces!;
    expect([...faces.keys()]).toEqual([0, 2]);
    expect(faces.get(2)!.tint).toEqual([0.2, 0.4, 0.6, 0.5]);
    // On the GPU drawer the fills are the runtime's: the pane's own look lays none.
    const gpu = mount({ scene: null, layer: { ...cpuLayer(null, 'gpu'), mesh: material, fills } });
    expect((gpu.look as { faces?: unknown }).faces).toBeUndefined();
  });

  it('says 3D cannot be drawn here when the main-thread picture could not be built either', () => {
    const props = mount({ scene: null, layer: cpuLayer({ scene: null }) });
    expect(props.scene).toBeNull();
    expect(host!.textContent).toContain('This browser cannot draw the model in 3D');
  });
});
