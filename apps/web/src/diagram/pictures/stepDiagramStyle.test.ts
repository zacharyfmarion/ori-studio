import { describe, expect, it } from 'vitest';
import { documentPaperStyleOf } from '../../lib/paper/documentPaperStyle';
import type { DiagramStyle } from '../document/diagramDocument';
import { diagramStyleInLight, stepDiagramStyle } from './stepDiagramStyle';

const DIAGRAM: DiagramStyle = { preset: 'diagram' };
const LIGHT = { enabled: true, azimuth: 0, elevation: 90 };

describe('stepDiagramStyle (diagram-step-light D5)', () => {
  it('is the diagram’s style object itself for a step that follows its light', () => {
    expect(stepDiagramStyle(DIAGRAM, {})).toBe(DIAGRAM);
  });

  it('is the diagram’s style in the step’s light, every other field the diagram’s', () => {
    const lit = stepDiagramStyle(DIAGRAM, { light: LIGHT });
    const diagram = documentPaperStyleOf(DIAGRAM);
    const drawn = documentPaperStyleOf(lit);
    expect(drawn.light).toEqual(LIGHT);
    expect({ ...drawn, light: diagram.light }).toEqual(diagram);
  });

  it('is one object per style and light, so caches kept by style object keep working', () => {
    const lit = stepDiagramStyle(DIAGRAM, { light: LIGHT });
    expect(stepDiagramStyle(DIAGRAM, { light: { ...LIGHT } })).toBe(lit);
    // Full strength is no strength: the same light.
    expect(diagramStyleInLight(DIAGRAM, { ...LIGHT, strength: 1 })).toBe(lit);
    expect(stepDiagramStyle(DIAGRAM, { light: { ...LIGHT, strength: 0.5 } })).not.toBe(lit);
    expect(stepDiagramStyle(DIAGRAM, { light: { ...LIGHT, enabled: false } })).not.toBe(lit);
    // Another diagram style is another object, in the same light.
    const other: DiagramStyle = { style: documentPaperStyleOf(DIAGRAM) };
    expect(stepDiagramStyle(other, { light: LIGHT })).not.toBe(lit);
  });
});
