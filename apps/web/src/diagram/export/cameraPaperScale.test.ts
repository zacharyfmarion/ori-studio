import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FoldDocument } from '@treemaker/origami-simulator';
import type { Point3, SpreadSolution } from '@oristudio/layer-spread';
import { connectedSpreadSource } from '../../cp-workspace/folded/connectedSpreadSource';
import { plainBook } from '../../cp-workspace/folded/foldedPrecrease.fixtures';
import type { Folded3dSceneFold } from '../../cp-workspace/folded/folded3dStoredScene';
import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import { antipodalCamera, type FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { createSimulatorSession } from '../../simulator/simulatorSession';
import {
  capture3dPicture,
  captureSimulated,
  flatScenePicture,
  type CapturedPicture,
} from '../capture/captureFolded';
import { CAPTURE_PX_PER_UNIT, sceneBoundsOf } from '../capture/captureGeometry';
import {
  createDiagram,
  createTurn,
  DEFAULT_DIAGRAM_STYLE,
  insertSteps,
  type DiagramCpRender,
  type DiagramScenePicture,
  type DiagramStep,
} from '../document/diagramDocument';
import { cpStep, fixedPicture, scenePicture } from '../document/diagramSteps.fixtures';
import { storedScene } from '../pictures/storedScene';
import { cameraPaperScale, withCameraPaperScales } from './cameraPaperScale';

/** Looking straight down on the paper, so what lies flat is drawn as wide as it is, times the scale. */
const overhead = (zoom: number): FoldedFigureCamera => ({ yaw: 0, pitch: 0, zoom });

function drawn(captured: CapturedPicture | null): DiagramScenePicture {
  if (captured?.kind !== 'picture' || captured.picture.kind !== 'scene')
    throw new Error('a scene drawn');
  // A camera's picture says no scale of its own, so a page fits it to its cell.
  expect(captured.picture.paperScale).toBeNull();
  return captured.picture;
}

/** How wide a picture's drawing is, scene px. */
function widthOf(picture: DiagramScenePicture): number {
  const { minX, maxX } = sceneBoundsOf(storedScene(picture)!.items);
  return maxX - minX;
}

/** A linked step on a sheet `width` pattern units wide, drawn as `picture`. */
function stepOn(
  width: number,
  render: DiagramCpRender,
  picture: DiagramStep['picture']
): DiagramStep {
  const step = cpStep('step-camera', render, picture);
  if (step.source?.kind !== 'cp') throw new Error('a linked step');
  const { scope } = step.source;
  const region = { ...scope.region, bounds: { minX: 0, minY: 0, maxX: width, maxY: width } };
  return { ...step, source: { ...step.source, scope: { ...scope, region } } };
}

describe('cameraPaperScale, measured on what each camera draws', () => {
  it.each([1, 0.6, 2.5])('is a 3D fold’s at the middle of the model (zoom %s)', async (zoom) => {
    // Two triangles at a right angle: one lying flat, 400 wide, and one straight down from it.
    const render: OristudioCpFolded3dRenderModel = JSON.parse(
      readFileSync(
        new URL('../../paper3d/__fixtures__/hinge_90.rendermodel.json', import.meta.url),
        'utf8'
      )
    );
    const snapshot: Folded3dSceneFold = {
      verdict: { verdict: 'folded' },
      diagnostics: {
        tolerances: {
          angle_radians: 1e-7,
          distance_relative: 1e-6,
          flat_snap_degrees: 1e-6,
          overlap_area_relative: 1e-9,
        },
      },
    };
    const from = async (camera: FoldedFigureCamera) =>
      drawn(await capture3dPicture({ snapshot, render }, camera, DEFAULT_DIAGRAM_STYLE, null));
    const above = await from(overhead(zoom));
    const below = await from(antipodalCamera(overhead(zoom)));
    // Seen from above, the flat one is as much nearer than the middle as it is farther from below.
    const [near, far] = [widthOf(above) / 400, widthOf(below) / 400];
    expect(near / far).toBeGreaterThan(1.1);
    const scale = cameraPaperScale(
      stepOn(400, { mode: 'folded-3d', side: 'front', camera: overhead(zoom) }, above)
    )!;
    expect(scale * ((1 / near + 1 / far) / 2)).toBeCloseTo(1, 2);
    // At zoom 1, the size the same paper is drawn at lying flat.
    expect(scale).toBeCloseTo(CAPTURE_PX_PER_UNIT * zoom, 6);
  });

  it.each([1, 1.8])('is a flat fold’s in Perspective 3D (zoom %s)', (zoom) => {
    // A 2 × 1 sheet folded in half, its leaves together: 1 wide, at the middle of what the camera looks at.
    const kernel = plainBook();
    const source = connectedSpreadSource(kernel);
    const reference = {
      plane: [0, 0, 0] as Point3,
      center: [0, 0, 0] as Point3,
      samples: 1,
      rms: 0,
    };
    const solution: SpreadSolution = {
      version: 'normalized-50-v1',
      heights: source.vertices.map(() => 0),
      references: [reference, reference],
      diagnostics: {
        status: 'solved',
        iterations: 1,
        qp_seconds: 0,
        variables: 6,
        constraints: 0,
        overlap_regions: 1,
        crossing_weight: 50,
        opening_scale: 1,
        max_relative_warp: 0,
        max_slope: 0,
        max_crossing: 0,
        rms_crossing: 0,
        mean_gap: 0,
      },
    };
    const presentation = {
      kind: 'perspective' as const,
      camera: overhead(zoom),
      orderSide: 'front' as const,
    };
    const picture = drawn(
      flatScenePicture(kernel, 0, DEFAULT_CONNECTED_SPREAD, {
        connected: { source, solution },
        presentation,
      })
    );
    const scale = cameraPaperScale(
      stepOn(
        2,
        {
          mode: 'folded-flat',
          side: 'front',
          rotationDeg: 0,
          foldCase: 1,
          spread: DEFAULT_CONNECTED_SPREAD,
          presentation,
        },
        picture
      )
    )!;
    expect(widthOf(picture) / scale).toBeCloseTo(1, 2);
  });

  it.each([1.4, 0.7])('is a simulated fold’s (zoom %s)', async (zoom) => {
    const fold: FoldDocument = {
      vertices_coords: [
        [0, 0],
        [400, 0],
        [400, 400],
        [0, 400],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
        [0, 2],
      ],
      edges_assignment: ['B', 'B', 'B', 'B', 'M'],
      edges_foldAngle: [null, null, null, null, -180],
      faces_vertices: [
        [0, 1, 2],
        [0, 2, 3],
      ],
    };
    // The simulator stands a sheet of this size up, so it is seen face on from there.
    const view = { yaw: 0, pitch: Math.PI / 2, zoom };
    const session = createSimulatorSession();
    const picture = drawn(
      await captureSimulated(
        async (from, style) =>
          session.flatScene(fold, { view: from, size: 512, style, markHidden: true }),
        view,
        DEFAULT_DIAGRAM_STYLE
      )
    );
    session.dispose();
    const render: DiagramCpRender = { mode: 'simulated', foldPercent: 0, view };
    const scale = cameraPaperScale(stepOn(400, render, picture))!;
    expect(widthOf(picture) / scale).toBeCloseTo(400, 1);
  });

  it('is none where the picture says its own scale, has no paper or was drawn by no camera', () => {
    const flat: DiagramCpRender = {
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 0,
      foldCase: 1,
    };
    const spatial: DiagramCpRender = { mode: 'folded-3d', side: 'front', camera: overhead(1) };
    const unscaled = { ...scenePicture(), paperScale: null };
    expect(cameraPaperScale(cpStep('step-flat', flat))).toBeNull();
    expect(cameraPaperScale(cpStep('step-unscaled', flat, unscaled))).toBeNull();
    expect(cameraPaperScale(cpStep('step-fixed', spatial, fixedPicture()))).toBeNull();
    expect(cameraPaperScale(cpStep('step-empty', spatial, null))).toBeNull();
    expect(
      cameraPaperScale({ ...cpStep('step-unlinked', spatial, unscaled), source: null })
    ).toBeNull();
  });
});

describe('withCameraPaperScales', () => {
  it('gives each camera’s picture its scale, the same picture each time, and leaves the rest as they are', () => {
    const spatial: DiagramCpRender = { mode: 'folded-3d', side: 'front', camera: overhead(2) };
    const flat = cpStep('step-flat');
    const step = cpStep('step-3d', spatial, { ...scenePicture('scene-3d'), paperScale: null });
    const turn = createTurn({ kind: 'turn-over', axis: 'vertical' });
    const document = insertSteps(
      createDiagram({ title: 'Crane', hanStyle: 'sc' }),
      [flat, turn, step],
      0
    );
    const scaled = withCameraPaperScales(document);
    expect(scaled.steps.slice(0, 2)).toEqual([flat, turn]);
    expect(scaled.steps[2]).toEqual({
      ...step,
      picture: { ...step.picture, paperScale: CAPTURE_PX_PER_UNIT * 2 },
    });
    // The diagram itself is as it was; and a picture's scene is read once, not once per export.
    expect(step.picture).toMatchObject({ paperScale: null });
    expect(withCameraPaperScales(document).steps[2]).toHaveProperty(
      'picture',
      (scaled.steps[2] as DiagramStep).picture
    );
  });
});
