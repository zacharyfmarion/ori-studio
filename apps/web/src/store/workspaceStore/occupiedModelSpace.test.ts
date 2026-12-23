import { describe, expect, it } from 'vitest';
import { createTextAnnotation } from '../../cp-workspace/annotations/textAnnotation';
import type { InlineSimulation } from '../../cp-workspace/inlineSimulation/inlineSimulation';
import {
  IDENTITY_FOLDED_PLACEMENT,
  type OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import { useWorkspaceStore } from '../workspaceStore';
import { occupiedModelSpace } from './occupiedModelSpace';

const QUARTER = Math.PI / 2;
const occupied = (
  state: Partial<ReturnType<typeof useWorkspaceStore.getState>>,
  frameAngle?: number
) => occupiedModelSpace({ ...useWorkspaceStore.getInitialState(), ...state }, frameAngle);

const simulation = (rotation: number): InlineSimulation => ({
  id: 'simulation',
  box: { center: { x: 1000, y: 0 }, width: 200, height: 400, rotation },
  z: 0,
  view: { yaw: 0, pitch: 0, zoom: 1 },
  sourceBoundary: null,
  sourceBounds: null,
  sourceFingerprint: null,
  segmentIdHint: null,
});

/** A figure drawn as one square, its corners at these model points. */
function figure(minX: number, minY: number, maxX: number, maxY: number) {
  const corners = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
  return {
    id: 'figure',
    renderSnapshot: {
      schema_version: 1,
      fixture: null,
      pass: null,
      primitives: [
        {
          sequence: 0,
          kind: 'fill_polygon',
          style: {
            paint: { kind: 'color', color: { red: 0, green: 0, blue: 0, alpha: 255 } },
            stroke: { kind: 'none' },
            antialias: 'default',
          },
          geometry: { kind: 'polygon', points: corners },
        },
      ],
    },
    placement: IDENTITY_FOLDED_PLACEMENT,
  } as unknown as OristudioCpFoldedFigureEntry;
}

function expectBox(
  box: ReturnType<typeof occupied>[number] | undefined,
  edges: [minX: number, minY: number, maxX: number, maxY: number]
) {
  expect(box).toBeDefined();
  const { minX, minY, maxX, maxY } = box!;
  [minX, minY, maxX, maxY].forEach((edge, index) => expect(edge).toBeCloseTo(edges[index]!, 6));
}

describe('what a new object on the canvas parks clear of', () => {
  it('is a simulation window as it stands, turned or not', () => {
    const turned = occupied({ oristudioCpInlineSimulations: [simulation(QUARTER)] });
    expect(turned).toHaveLength(1);
    expectBox(turned[0], [800, -100, 1200, 100]);
    const upright = occupied({ oristudioCpInlineSimulations: [simulation(0)] });
    expectBox(upright[0], [900, -200, 1100, 200]);
  });

  it('is an annotation that shows, and none that is hidden', () => {
    const note = { center: { x: 500, y: 0 }, width: 100, height: 40 };
    const boxes = occupied({
      oristudioCpAnnotations: [
        createTextAnnotation(note),
        createTextAnnotation({ ...note, hidden: true }),
      ],
    });
    expect(boxes).toHaveLength(1);
    expectBox(boxes[0], [450, -20, 550, 20]);
  });

  it('is a folded figure, in the pattern’s coordinates and not the drawing’s', () => {
    const boxes = occupied({ oristudioCpFoldedFigures: [figure(300, -50, 420, 90)] });
    expect(boxes).toHaveLength(1);
    expectBox(boxes[0], [300, -50, 420, 90]);
  });

  it('is measured along the axes of a turned canvas', () => {
    const boxes = occupied(
      {
        oristudioCpInlineSimulations: [simulation(QUARTER)],
        oristudioCpFoldedFigures: [figure(300, -50, 420, 90)],
      },
      QUARTER
    );
    expectBox(boxes[0], [-100, -1200, 100, -800]);
    expectBox(boxes[1], [-50, -420, 90, -300]);
  });
});
