import { describe, expect, it } from 'vitest';
import { folded3dSceneStyleKey } from '../../paper3d/folded3dScene';
import { createStep, type DiagramStep, type DiagramStyle } from '../document/diagramDocument';
import { cpSource, scenePicture } from '../document/diagramSteps.fixtures';
import { simulatorSceneStyleKey } from '../../simulator/simulatorExportTarget';
import { withLightStrength } from '../../lib/paper/paperStyle';
import { diagramPaperStyle, diagramStyleKey } from './diagramPaperStyle';
import { capturedStyleChange, lightingChanged } from './lighting';
import { stepDiagramStyle } from './stepDiagramStyle';

const DIAGRAM: DiagramStyle = { preset: 'diagram' };
const style = diagramPaperStyle(DIAGRAM);
const RELIT: DiagramStyle = {
  style: { ...style, light: { ...style.light, azimuth: style.light.azimuth + 60 } },
};
const REPENNED: DiagramStyle = {
  style: { ...style, edges: { ...style.edges, width: style.edges.width * 2 } },
};

const step = (picture: DiagramStep['picture']): DiagramStep => ({
  ...createStep(() => 'step-1'),
  picture,
});

describe('capturedStyleChange', () => {
  it('says a 3D scene’s light is not the diagram’s', () => {
    const lit = step({ ...scenePicture(), styleKey: folded3dSceneStyleKey(style) });
    expect(capturedStyleChange(lit, DIAGRAM)).toBeNull();
    expect(capturedStyleChange(lit, RELIT)).toBe('light');
    expect(lightingChanged(lit, RELIT)).toBe(true);
    // A flat scene keeps no light, and is re-inked whatever the style.
    expect(capturedStyleChange(step(scenePicture()), RELIT)).toBeNull();
  });

  it('keeps the key every picture was captured with before lights had a strength', () => {
    // Four parts, as always: on, azimuth, elevation and the widest pen.
    expect(folded3dSceneStyleKey(style).split('|')).toHaveLength(4);
    expect(simulatorSceneStyleKey(style).split('|')).toHaveLength(4);
    const full = { ...style, light: withLightStrength({ ...style.light, strength: 0.5 }, 1) };
    expect(folded3dSceneStyleKey(full)).toBe(folded3dSceneStyleKey(style));
    expect(simulatorSceneStyleKey(full)).toBe(simulatorSceneStyleKey(style));
  });

  it('says a change of strength is a change of light', () => {
    const softer: DiagramStyle = {
      style: { ...style, light: withLightStrength(style.light, 0.6) },
    };
    const lit = step({ ...scenePicture(), styleKey: folded3dSceneStyleKey(style) });
    expect(capturedStyleChange(lit, softer)).toBe('light');
    const soft = step({
      ...scenePicture(),
      styleKey: folded3dSceneStyleKey(diagramPaperStyle(softer)),
    });
    expect(capturedStyleChange(soft, softer)).toBeNull();
    expect(capturedStyleChange(soft, DIAGRAM)).toBe('light');
  });

  it('says nothing of a newer build’s step, which is never captured again here', () => {
    const lit = step({ ...scenePicture(), styleKey: folded3dSceneStyleKey(style) });
    expect(capturedStyleChange({ ...lit, unknown: { id: 'step-1' } }, RELIT)).toBeNull();
  });

  it('compares a simulated scene with the simulator’s light, not the folded figure’s', () => {
    const simulated: DiagramStep = {
      ...step({ ...scenePicture(), styleKey: simulatorSceneStyleKey(style) }),
      source: cpSource({ mode: 'simulated', foldPercent: 0, view: { yaw: 0, pitch: 0, zoom: 1 } }),
    };
    expect(capturedStyleChange(simulated, DIAGRAM)).toBeNull();
    expect(capturedStyleChange(simulated, RELIT)).toBe('light');
    const softer: DiagramStyle = {
      style: { ...style, light: withLightStrength(style.light, 0.6) },
    };
    expect(capturedStyleChange(simulated, softer)).toBe('light');
  });

  it('says a wider pen changes a 3D scene, which is built with it, and not a simulated one', () => {
    const solid = step({ ...scenePicture(), styleKey: folded3dSceneStyleKey(style) });
    expect(capturedStyleChange(solid, REPENNED)).toBe('light');
    const simulated: DiagramStep = {
      ...step({ ...scenePicture(), styleKey: simulatorSceneStyleKey(style) }),
      source: cpSource({ mode: 'simulated', foldPercent: 0, view: { yaw: 0, pitch: 0, zoom: 1 } }),
    };
    expect(simulatorSceneStyleKey(diagramPaperStyle(REPENNED))).not.toBe(
      simulatorSceneStyleKey(style)
    );
    expect(capturedStyleChange(simulated, REPENNED)).toBeNull();
  });

  it('says a capture kept as a bitmap was drawn in another style, pens and all', () => {
    const bitmap = step({
      kind: 'asset',
      assetId: 'asset-raster-1',
      paperScale: 2,
      styleKey: diagramStyleKey(DIAGRAM),
      key: 'raster-1',
    });
    expect(capturedStyleChange(bitmap, DIAGRAM)).toBeNull();
    expect(capturedStyleChange(bitmap, REPENNED)).toBe('style');
    // An upload is drawn as it came, whatever the style.
    const upload = step({
      kind: 'asset',
      assetId: 'asset-up',
      paperScale: null,
      key: 'asset:asset-up',
    });
    expect(capturedStyleChange(upload, REPENNED)).toBeNull();
  });
});

describe('a step with a light of its own (diagram-step-light D5)', () => {
  const OWN = { enabled: true, azimuth: 0, elevation: 90, strength: 0.4 };
  /** A 3D step's picture, captured in `drawnIn`, with `light` its own. */
  const captured = (drawnIn: DiagramStyle, light?: typeof OWN): DiagramStep => ({
    ...step({ ...scenePicture(), styleKey: folded3dSceneStyleKey(diagramPaperStyle(drawnIn)) }),
    ...(light ? { light } : {}),
  });

  it('is drawn in its own light, which a change of the diagram’s leaves alone', () => {
    const own = captured(stepDiagramStyle(DIAGRAM, { light: OWN }), OWN);
    expect(capturedStyleChange(own, DIAGRAM)).toBeNull();
    expect(capturedStyleChange(own, RELIT)).toBeNull();
    // A step that follows the diagram is marked by the same change.
    const follows = captured(DIAGRAM);
    expect(capturedStyleChange(follows, RELIT)).toBe('light');
  });

  it('says a picture drawn in another light than the step’s own, as one given its light alone would be', () => {
    // Drawn in the diagram's, then given its own: the picture is behind.
    expect(capturedStyleChange(captured(DIAGRAM, OWN), DIAGRAM)).toBe('light');
    // Given the diagram's back, a picture drawn in its own light is behind.
    expect(capturedStyleChange(captured(stepDiagramStyle(DIAGRAM, { light: OWN })), DIAGRAM)).toBe(
      'light'
    );
  });

  it('keeps a bitmap kept in its own light current against the diagram’s pens and light', () => {
    const drawn = stepDiagramStyle(DIAGRAM, { light: OWN });
    const bitmap: DiagramStep = {
      ...step({
        kind: 'asset',
        assetId: 'asset-raster-1',
        paperScale: 2,
        styleKey: diagramStyleKey(drawn),
        key: 'raster-1',
      }),
      light: OWN,
    };
    expect(capturedStyleChange(bitmap, DIAGRAM)).toBeNull();
    expect(capturedStyleChange(bitmap, RELIT)).toBeNull();
    // Its pens are still the diagram's.
    expect(capturedStyleChange(bitmap, REPENNED)).toBe('style');
  });
});
