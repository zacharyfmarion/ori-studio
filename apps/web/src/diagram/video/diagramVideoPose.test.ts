import { describe, expect, it } from 'vitest';
import { face, SQUARE } from '../../lib/paper/paperScene.fixtures';
import { NO_ASSETS, sceneStep } from '../annotate/pictureSnap.fixtures';
import type { DiagramStep, DiagramStepZoom } from '../document/diagramDocument';
import { ZOOM_CASES } from '../zoom/zoom.cases';
import { diagramVideoPose, diagramVideoTurnPose } from './diagramVideoPose';

/** A sheet 100 px across, where a captured picture draws a unit of the sheet 588 px long. */
const SHEET = sceneStep([face([SQUARE])]);
const onSheet = (px: number) => expect.closeTo(px / 588, 9) as number;

/** An upload 400 px by 300. */
const { step: ENLARGED_UPLOAD, assets: UPLOADED } = ZOOM_CASES.find(({ id }) => id === 'upload')!;

const STRAIGHT_ON = { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], origin: [0, 0, 0], radius: null };

describe('the pose of a step the video has only the picture of', () => {
  it('is straight on, a captured picture as large as its paper and any other a unit long', () => {
    expect(diagramVideoPose(SHEET, NO_ASSETS, null)).toEqual({
      ...STRAIGHT_ON,
      box: { left: onSheet(0), right: onSheet(100), bottom: onSheet(-100), top: onSheet(0) },
      window: null,
    });
    // One kept as a bitmap says where the scene it was drawn from lay.
    const asBitmap: DiagramStep = {
      ...SHEET,
      picture: {
        kind: 'asset',
        assetId: ENLARGED_UPLOAD.picture!.key,
        paperScale: null,
        sceneFrame: [-30, 20, 80, 60],
        key: 'bitmap',
      },
    };
    expect(diagramVideoPose(asBitmap, UPLOADED, null)!.box).toEqual({
      left: onSheet(-30),
      right: onSheet(50),
      bottom: onSheet(-80),
      top: onSheet(-20),
    });
    const upload: DiagramStep = { ...ENLARGED_UPLOAD, zoom: undefined };
    expect(diagramVideoPose(upload, UPLOADED, null)).toEqual({
      ...STRAIGHT_ON,
      box: { left: -0.5, right: 0.5, bottom: -0.375, top: 0.375 },
      window: null,
    });
    expect(diagramVideoPose({ ...SHEET, picture: null }, NO_ASSETS, null)).toBeNull();
    expect(diagramVideoTurnPose()).toEqual({
      ...STRAIGHT_ON,
      box: { left: -0.5, right: 0.5, bottom: -0.5, top: 0.5 },
      window: null,
    });
  });

  it('has the outline of an enlarged step where it lies on the picture', () => {
    const outlined = (zoom: Omit<DiagramStepZoom, 'from'>) =>
      diagramVideoPose({ ...SHEET, zoom: { from: 'area', ...zoom } }, NO_ASSETS, null)!.window;
    expect(outlined({ shape: 'circle', frame: { centre: [0.25, 0.4], radius: 0.1 } })).toEqual({
      centre: [onSheet(25), onSheet(-40)],
      width: onSheet(20),
      height: onSheet(20),
      corner: onSheet(10),
      angle: expect.closeTo(0, 9),
      edge: 'cut',
    });
    expect(
      outlined({ shape: 'rounded', frame: { centre: [0.5, 0.2], size: [0.3, 0.2], angle: 30 } })
    ).toEqual({
      centre: [onSheet(50), onSheet(-20)],
      width: onSheet(30),
      height: onSheet(20),
      corner: onSheet(4.4),
      // Clockwise as the picture is seen.
      angle: expect.closeTo(-Math.PI / 6, 9),
      edge: 'whole',
    });
    // An upload says it is cut, and has no paper to be cut along.
    expect(ENLARGED_UPLOAD.zoom!.edge).toBe('cut');
    expect(diagramVideoPose(ENLARGED_UPLOAD, UPLOADED, null)!.window!.edge).toBe('whole');
  });
});
