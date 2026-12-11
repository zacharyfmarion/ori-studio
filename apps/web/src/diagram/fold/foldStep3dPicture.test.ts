import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import { foldPlacedSpreadAmount } from '../../fold/canvas/placed/foldPlacedSpread';
import { step, valleyAt } from '../../fold/document/foldSequence.fixtures';
import type { FoldPlacedScene } from '../../fold/engine/foldEngineWire';
import { diagonalHalfScene, diagonalStandingScene } from '../../fold/sequence/foldScene.fixtures';
import { antipodalCamera } from '../../paper3d/folded3dCamera';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_LAYER_SPREAD,
  type DiagramCpRender,
} from '../document/diagramDocument';
import {
  foldStateDiagramCamera,
  foldStateHomeView,
  foldStateSeenFromAbove,
} from './foldStep3dCamera';
import { foldStep3dPicture, foldStepRenderFor, type FoldStep3dRender } from './foldStep3dPicture';
import type { FoldStepPictureInput } from './foldStepPicture';

const monitoring = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock('../../monitoring', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../monitoring')>()),
  ...monitoring,
}));

/**
 * The render a Fold step's capture draws in, by the state it shows
 * (`foldStepRenderFor`), and the 3D picture itself (`foldStep3dPicture`), over
 * the kernel's own two-face hinge payload (`paper3d/__fixtures__`).
 */
const HINGE = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      'paper3d',
      '__fixtures__',
      'hinge_90.rendermodel.json'
    ),
    'utf8'
  )
) as OristudioCpFolded3dRenderModel;

function standing(): FoldPlacedScene {
  const scene = diagonalStandingScene();
  return {
    ...scene,
    spatial: { ...scene.spatial, render: HINGE, face_ids: [0, 1], edge_ids: [0, 1, 2, 3, 4] },
  };
}

const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 90, foldCase: 1 };
const PATTERN: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };
const POSED: FoldStep3dRender = {
  mode: 'folded-3d',
  side: 'front',
  camera: { yaw: 0.2, pitch: -0.3, zoom: 1.4 },
};
const flatSpread = () => DEFAULT_LAYER_SPREAD;

describe('the render a Fold step is captured in, by the state it shows', () => {
  it('leaves a crease pattern as asked, of a flat state or a 3D one', () => {
    expect(foldStepRenderFor(PATTERN, standing(), { flatSpread })).toBe(PATTERN);
    expect(foldStepRenderFor(PATTERN, diagonalHalfScene(), { flatSpread })).toBe(PATTERN);
  });

  it('draws a flat fold of a 3D state in 3D at its default view, spread by the same share of the spatial control', () => {
    const scene = standing();
    expect(foldStepRenderFor(FLAT, scene, { flatSpread })).toEqual({
      mode: 'folded-3d',
      side: 'front',
      camera: foldStateDiagramCamera(scene),
    });
    const spread = DEFAULT_CONNECTED_SPREAD;
    const amount = foldPlacedSpreadAmount(spread);
    expect(amount).toBeGreaterThan(0);
    expect(foldStepRenderFor({ ...FLAT, spread }, scene, { flatSpread })).toEqual({
      mode: 'folded-3d',
      side: 'front',
      camera: foldStateDiagramCamera(scene),
      spread: { kind: 'spatial', version: 1, amount },
    });
    // Its back: the eye opposite the default view.
    expect(foldStepRenderFor({ ...FLAT, side: 'back' }, scene, { flatSpread })).toEqual({
      mode: 'folded-3d',
      side: 'back',
      camera: antipodalCamera(foldStateDiagramCamera(scene)),
    });
  });

  it('draws a 3D render of a state now flat flat, unturned, on its side, spread as a pull spreads it', () => {
    expect(
      foldStepRenderFor({ ...POSED, side: 'back' }, diagonalHalfScene(), { flatSpread })
    ).toEqual({
      mode: 'folded-flat',
      side: 'back',
      rotationDeg: 0,
      foldCase: 1,
      spread: DEFAULT_LAYER_SPREAD,
    });
    // A flat fold of a flat state is as asked.
    expect(foldStepRenderFor(FLAT, diagonalHalfScene(), { flatSpread })).toBe(FLAT);
  });

  it('keeps a 3D render’s own camera, or turns it to a view the state names, from its side', () => {
    const scene = standing();
    expect(foldStepRenderFor(POSED, scene, { flatSpread })).toBe(POSED);
    expect(
      foldStepRenderFor({ ...POSED, side: 'back' }, scene, { flatSpread, view: 'top' })
    ).toEqual({
      ...POSED,
      side: 'back',
      camera: foldStateDiagramCamera(scene, 'top', 'back'),
    });
    // The top view is the step's own view: no tilt, so the eye looks straight down the table's normal.
    const top = foldStateDiagramCamera(scene, 'top');
    expect(top.zoom).toBe(1);
    expect(foldStateDiagramCamera(scene, 'default')).not.toEqual(top);
  });

  it('draws a 3D turn’s state at the turn view where it names the default view: new, and Reset Pose (L28)', () => {
    const scene = standing();
    const turnView = foldStateDiagramCamera(scene, 'turn');
    expect(turnView.zoom).toBe(1);
    expect(turnView).not.toEqual(foldStateDiagramCamera(scene, 'top'));
    expect(foldStepRenderFor(FLAT, scene, { flatSpread, home: 'turn' })).toEqual({
      mode: 'folded-3d',
      side: 'front',
      camera: turnView,
    });
    expect(foldStepRenderFor(POSED, scene, { flatSpread, home: 'turn', view: 'default' })).toEqual({
      ...POSED,
      camera: turnView,
    });
    // The top view named is the top view still: `home` stands in for the default view alone.
    expect(foldStepRenderFor(POSED, scene, { flatSpread, home: 'turn', view: 'top' })).toEqual({
      ...POSED,
      camera: foldStateDiagramCamera(scene, 'top'),
    });
    // A camera of its own is kept, and the other side is still the other side.
    expect(foldStepRenderFor(POSED, scene, { flatSpread, home: 'turn' })).toBe(POSED);
    expect(
      foldStepRenderFor({ ...FLAT, side: 'back' }, scene, { flatSpread, home: 'turn' })
    ).toEqual({
      mode: 'folded-3d',
      side: 'back',
      camera: foldStateDiagramCamera(scene, 'turn', 'back'),
    });
  });
});

describe('the view a 3D state’s card starts at', () => {
  it('is the turn view for the state a 3D turn lands, its default view for any other (L28)', () => {
    // Stage 4's {20, 0, 30}, re-expressed in the table's axes (section 15): the same rotation.
    const turned = step('t', 'a', {
      kind: 'rotate-3d',
      turn: { frontBack: 20, leftRight: 30, spin: 0 },
    });
    expect(foldStateHomeView(turned)).toBe('turn');
    expect(foldStateHomeView(step('a', null, valleyAt(0.5)))).toBe('default');
    expect(foldStateHomeView(step('r', 'a', { kind: 'turn', axis: 'vertical' }))).toBe('default');
    expect(
      foldStateHomeView({ id: 'x', parent: 'a', unknown: { op: { kind: 'rotate-3d' } } })
    ).toBe('default');
    expect(foldStateHomeView(null)).toBe('default');
  });

  it('knows a camera from above from either side, at any zoom, and nothing else (L20)', () => {
    const scene = standing();
    const top = foldStateDiagramCamera(scene, 'top');
    expect(foldStateSeenFromAbove(scene, top, 'front')).toBe(true);
    expect(foldStateSeenFromAbove(scene, { ...top, zoom: 2.5 }, 'front')).toBe(true);
    expect(
      foldStateSeenFromAbove(scene, foldStateDiagramCamera(scene, 'top', 'back'), 'back')
    ).toBe(true);
    // From the back, the front's eye is the other way round.
    expect(foldStateSeenFromAbove(scene, top, 'back')).toBe(false);
    expect(foldStateSeenFromAbove(scene, foldStateDiagramCamera(scene), 'front')).toBe(false);
    expect(foldStateSeenFromAbove(scene, foldStateDiagramCamera(scene, 'turn'), 'front')).toBe(
      false
    );
    expect(foldStateSeenFromAbove(scene, POSED.camera, 'front')).toBe(false);
  });
});

describe('a Fold step’s 3D picture', () => {
  const input = (shown: FoldStepPictureInput['shown']): FoldStepPictureInput => ({
    shown,
    own: {
      scene: standing(),
      step: 1,
      sheet: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
    },
    moment: 'after',
    action: null,
  });

  it('draws a spread its layers cannot be solved for at rest, and says so by keeping no spread', async () => {
    monitoring.reportError.mockClear();
    const spread = { kind: 'spatial', version: 1, amount: 0.5 } as const;
    // No spread worker here: the solve fails, as one that is refused does.
    const drawn = await foldStep3dPicture(
      input(standing()),
      { ...POSED, spread },
      DEFAULT_DIAGRAM_STYLE
    );
    expect(drawn.render).toEqual(POSED);
    expect(drawn.picture.captured).toMatchObject({ kind: 'picture', picture: { kind: 'scene' } });
    expect(drawn.picture.marks).toEqual([]);
    expect(monitoring.reportError).toHaveBeenCalledTimes(1);
    // At rest it is the same picture as one asked unspread.
    const atRest = await foldStep3dPicture(input(standing()), POSED, DEFAULT_DIAGRAM_STYLE);
    expect(atRest.picture.captured).toEqual(drawn.picture.captured);
  });

  it('refuses a flat state: one is never drawn in 3D', async () => {
    await expect(
      foldStep3dPicture(input(diagonalHalfScene()), POSED, DEFAULT_DIAGRAM_STYLE)
    ).rejects.toThrow(/flat/);
  });
});
