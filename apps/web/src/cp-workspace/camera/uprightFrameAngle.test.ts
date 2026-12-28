import { afterEach, describe, expect, it } from 'vitest';
import { cpModelToSvg } from '../../lib/creasePatternViewport';
import { cpOverlayViewStore, type CpOverlayViews } from '../cpOverlayViewStore';
import { modelViewFromCamera, userCameraToView } from '../renderer/camera';
import { uprightFrameAngle } from './uprightFrameAngle';

const viewport = { width: 800, height: 600, dpr: 2 };
const turned = (rotation: number) => ({ centerX: 40, centerY: -10, zoom: 1.7, rotation });
const viewsOf = (camera: ReturnType<typeof turned>): CpOverlayViews => ({
  model: modelViewFromCamera(camera, viewport, cpModelToSvg),
  user: userCameraToView(camera, viewport),
});

type Shown = Parameters<typeof uprightFrameAngle>[1];
const recorded = (oristudioCpCamera: Shown['oristudioCpCamera'] = null): Shown => ({
  activeEditingContext: 'crease-pattern',
  oristudioCpCamera,
  oristudioCpDocument: null,
});

let up: CpOverlayViews | null = null;
const showCanvas = (rotation: number) => cpOverlayViewStore.set((up = viewsOf(turned(rotation))));
const takeCanvasAway = () => up && cpOverlayViewStore.clear(up);
afterEach(takeCanvasAway);

describe('the turn a new object on the canvas is given', () => {
  it.each(['model', 'user'] as const)(
    'is the same, in %s space, once the canvas it was looked at on is gone',
    (space) => {
      showCanvas(0.6);
      const live = uprightFrameAngle(space, recorded());
      expect(live).toBeCloseTo(-0.6);
      takeCanvasAway();
      expect(uprightFrameAngle(space, recorded(turned(0.6)))).toBeCloseTo(live);
    }
  );

  it('is the canvas’s while there is one, and none with nothing ever looked at', () => {
    showCanvas(0.6);
    expect(uprightFrameAngle('user', recorded(turned(1.2)))).toBeCloseTo(-0.6);
    takeCanvasAway();
    expect(uprightFrameAngle('user', recorded())).toBeCloseTo(0);
  });

  it('is not that of a canvas over the Diagram, which is another editor’s', () => {
    showCanvas(0.6);
    const away = { ...recorded(turned(1.2)), activeEditingContext: 'diagram' as const };
    expect(uprightFrameAngle('user', away)).toBeCloseTo(-1.2);
  });

  it('is the file’s own when the canvas recorded no camera for it', () => {
    const metadata = { 'oriedita:ori:creasePatternCamera': { cameraAngle: 30 } };
    const opened = { document: { metadata } } as unknown as Shown['oristudioCpDocument'];
    const file = { ...recorded(), oristudioCpDocument: opened };
    expect(uprightFrameAngle('user', file)).toBeCloseTo(Math.PI / 6);
    expect(uprightFrameAngle('user', { ...file, oristudioCpCamera: turned(0) })).toBeCloseTo(0);
  });
});
